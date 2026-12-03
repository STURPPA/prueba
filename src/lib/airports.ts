import { distanceNm, bearingDeg, type LatLon } from "./geo";

export type AirportType = "L" | "M" | "S" | "W";
export type Runway = { name: string; lengthFt: number; surface: string; hdg: number | null };
export type Frequency = { type: string; mhz: number };

export type Airport = {
  ident: string;
  name: string;
  type: AirportType;
  lat: number;
  lon: number;
  elevFt: number | null;
  country: string;
  city: string;
  runways: Runway[];
  freqs: Frequency[];
};

export const TYPE_LABEL: Record<AirportType, string> = {
  L: "Aeropuerto grande",
  M: "Aeropuerto mediano",
  S: "Aeródromo",
  W: "Hidrobase",
};

type Raw = [string, string, AirportType, number, number, number | null, string, string, [string, number, string, number | null][], [string, number][]];

let cache: Promise<Airport[]> | null = null;
let grid: Map<string, Airport[]> | null = null;
const CELL = 1; // celdas de 1° para búsquedas cercanas

const key = (lat: number, lon: number) => `${Math.floor(lat / CELL)}:${Math.floor(lon / CELL)}`;

const parse = (rows: Raw[]) =>
  rows.map(
    ([ident, name, type, lat, lon, elevFt, country, city, rw, fq]): Airport => ({
      ident, name, type, lat, lon, elevFt, country, city,
      runways: rw.map(([n, l, s, h]) => ({ name: n, lengthFt: l, surface: s, hdg: h })),
      freqs: fq.map(([t, m]) => ({ type: t, mhz: m })),
    }),
  );

function addToGrid(list: Airport[]) {
  grid ??= new Map();
  for (const a of list) {
    const k = key(a.lat, a.lon);
    const cell = grid.get(k);
    if (cell) cell.push(a);
    else grid.set(k, [a]);
  }
}

const getRows = (url: string) =>
  fetch(url).then((r) => {
    if (!r.ok) throw new Error(`No se pudieron cargar los aeródromos (${r.status})`);
    return r.json() as Promise<Raw[]>;
  });

/**
 * Aeródromos principales: medianos y grandes de todo el mundo y todos los de Sudamérica.
 * Es lo que usa el mapa; se descarga al abrir la app.
 */
export function loadAirports(): Promise<Airport[]> {
  cache ??= getRows("/data/airports.json")
    .then((rows) => {
      const list = parse(rows);
      addToGrid(list);
      return list;
    })
    .catch((e) => {
      cache = null;
      throw e;
    });
  return cache;
}

let allCache: Promise<Airport[]> | null = null;

/** Todos los aeródromos (suma las pistas pequeñas de otros continentes). Solo se pide al buscar. */
export function loadAllAirports(): Promise<Airport[]> {
  allCache ??= Promise.all([loadAirports(), getRows("/data/airports-world.json")])
    .then(([main, rows]) => {
      const extra = parse(rows);
      addToGrid(extra);
      return main.concat(extra);
    })
    .catch((e) => {
      allCache = null;
      throw e;
    });
  return allCache;
}

export const toWaypoint = (a: Airport) => ({ lat: a.lat, lon: a.lon, name: a.name, ident: a.ident });

export type Nearby = { airport: Airport; distNm: number; brg: number };

/** Aeródromos más cercanos, buscando en anillos de celdas crecientes. */
export function nearest(pos: LatLon, count = 15, opts: { includeWater?: boolean } = {}): Nearby[] {
  if (!grid) return [];
  const cy = Math.floor(pos.lat / CELL), cx = Math.floor(pos.lon / CELL);
  const found: Nearby[] = [];
  for (let r = 0; r <= 12; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        if (Math.max(Math.abs(y - cy), Math.abs(x - cx)) !== r) continue;
        const wx = ((x + 180) % 360 + 360) % 360 - 180;
        for (const a of grid.get(`${y}:${wx}`) ?? []) {
          if (a.type === "W" && !opts.includeWater) continue;
          found.push({ airport: a, distNm: distanceNm(pos, a), brg: bearingDeg(pos, a) });
        }
      }
    }
    // Con r anillos ya cubrimos al menos r*60 NM en latitud; paramos si basta.
    if (found.length >= count && r >= 1) {
      found.sort((a, b) => a.distNm - b.distNm);
      if (found[count - 1].distNm < r * 60 * Math.cos((pos.lat * Math.PI) / 180)) break;
    }
  }
  return found.sort((a, b) => a.distNm - b.distNm).slice(0, count);
}

const strip = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Textos de búsqueda normalizados, calculados una sola vez por aeródromo (no en cada tecla).
const searchKeys = new WeakMap<Airport, { id: string; n: string; c: string }>();
const keys = (a: Airport) => {
  let k = searchKeys.get(a);
  if (!k) searchKeys.set(a, (k = { id: a.ident.toLowerCase(), n: strip(a.name), c: strip(a.city) }));
  return k;
};

export function searchAirports(list: Airport[], query: string, limit = 30): Airport[] {
  const q = strip(query.trim());
  if (q.length < 2) return [];
  const rank = (a: Airport) => {
    const k = keys(a);
    const id = k.id;
    if (id === q) return 0;
    if (id.startsWith(q)) return 1;
    const n = k.n, c = k.c;
    if (n.startsWith(q) || c.startsWith(q)) return 2;
    if (n.includes(q) || c.includes(q)) return 3;
    return -1;
  };
  const typeOrder = { L: 0, M: 1, S: 2, W: 3 };
  return list
    .map((a) => ({ a, r: rank(a) }))
    .filter((x) => x.r >= 0)
    .sort((x, y) => x.r - y.r || typeOrder[x.a.type] - typeOrder[y.a.type])
    .slice(0, limit)
    .map((x) => x.a);
}
