import { bearingDeg, destination, distanceNm, M_TO_FT, type LatLon } from "./geo";
import { DEM_SOURCE } from "./map-styles";

/**
 * Terreno a lo largo de la ruta con el mismo modelo de elevación del relieve del mapa
 * (Terrain Tiles, formato Terrarium). Zoom 10: un píxel son ~120 m en Chile central; las cumbres
 * aisladas pueden quedar algo más bajas que en la carta, por eso se informa como referencia.
 */
const Z = 10;
const SIZE = 256;

type Tile = Float32Array | null;
const tiles = new Map<string, Promise<Tile>>();

async function loadTile(x: number, y: number): Promise<Tile> {
  const url = DEM_SOURCE.tiles[0].replace("{z}", String(Z)).replace("{x}", String(x)).replace("{y}", String(y));
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(SIZE, SIZE) : Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0);
    const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
    const out = new Float32Array(SIZE * SIZE);
    for (let i = 0; i < out.length; i++) out[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
    return out;
  } catch {
    return null;
  }
}

function tileOf(x: number, y: number): Promise<Tile> {
  const k = `${x}/${y}`;
  let p = tiles.get(k);
  if (!p) {
    p = loadTile(x, y);
    // Una tesela que falló (sin red) se vuelve a intentar la próxima vez.
    p.then((t) => { if (!t) tiles.delete(k); });
    tiles.set(k, p);
  }
  return p;
}

/** Coordenada de píxel global (zoom Z) de un punto. */
function pixel(p: LatLon): [number, number] {
  const n = SIZE * 2 ** Z;
  const x = ((p.lon + 180) / 360) * n;
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  return [Math.floor(x), Math.floor(y)];
}

export type LegTerrain = { maxFt: number; at: LatLon; complete: boolean };

/** Puntos de muestreo de un tramo: eje y paralelas hasta ±halfWidthNm. */
function samples(a: LatLon, b: LatLon, halfWidthNm: number): LatLon[] {
  const d = distanceNm(a, b);
  // Paso de ~0,1 NM; en tramos muy largos se abre para no pasar de ~150 000 muestras.
  const step = Math.max(0.1, Math.sqrt((d * 2 * halfWidthNm) / 150000));
  const steps = Math.max(1, Math.ceil(d / step));
  const across = Math.max(1, Math.ceil(halfWidthNm / step));
  const out: LatLon[] = [];
  let p = a;
  for (let i = 0; i <= steps; i++) {
    const brg = i < steps ? bearingDeg(p, b) : bearingDeg(a, b);
    for (let j = -across; j <= across; j++) out.push(j === 0 ? p : destination(p, brg + 90, (j * halfWidthNm) / across));
    if (i < steps) p = destination(p, brg, distanceNm(p, b) / (steps - i));
  }
  return out;
}

/** Máximo del terreno en un corredor de ±halfWidthNm alrededor del tramo a→b. */
export async function legTerrain(a: LatLon, b: LatLon, halfWidthNm: number): Promise<LegTerrain | null> {
  const pts = samples(a, b, halfWidthNm).map((p) => ({ p, px: pixel(p) }));
  const need = new Set(pts.map(({ px }) => `${px[0] >> 8}/${px[1] >> 8}`));
  if (need.size > 400) return null; // tramo demasiado largo para revisarlo en el teléfono
  const loaded = new Map<string, Tile>();
  await Promise.all([...need].map(async (k) => {
    const [x, y] = k.split("/").map(Number);
    loaded.set(k, await tileOf(x, y));
  }));
  let max = -Infinity, at = a, complete = true;
  for (const { p, px } of pts) {
    const t = loaded.get(`${px[0] >> 8}/${px[1] >> 8}`);
    if (!t) { complete = false; continue; }
    const h = t[(px[1] & 255) * SIZE + (px[0] & 255)];
    if (h > max) { max = h; at = p; }
  }
  if (max === -Infinity) return null;
  return { maxFt: Math.max(0, Math.round(max * M_TO_FT)), at, complete };
}

/**
 * Margen sobre el terreno según el AIP Chile: IFR 2000 ft sobre el obstáculo más alto a 5 NM
 * (ENR 1.2-3, 2.1.1). VFR: el mínimo legal es 500 ft sobre el terreno (1000 ft sobre poblados,
 * ENR 1.2 punto 6); aquí se pide 1000 ft sobre lo más alto a ±2 NM como margen práctico.
 */
export const terrainRule = (vfr: boolean) => (vfr ? { halfWidthNm: 2, marginFt: 1000 } : { halfWidthNm: 5, marginFt: 2000 });

/** Altitud mínima sugerida: terreno + margen, redondeada a los 100 ft superiores. */
export const minSafeAlt = (maxFt: number, marginFt: number) => Math.ceil((maxFt + marginFt) / 100) * 100;

/** Elevación del terreno (ft) en un punto, o null si esa zona no tiene relieve cargado. */
export type TerrainSampler = (p: LatLon) => number | null;

/**
 * Carga el relieve de un rectángulo (sin red sale de lo descargado en «Usar sin conexión») y
 * devuelve una función que lee la elevación al instante. null si el área es demasiado grande.
 */
export async function terrainArea(b: { west: number; south: number; east: number; north: number }): Promise<{ sample: TerrainSampler; complete: boolean } | null> {
  const [x0, y0] = pixel({ lat: b.north, lon: b.west }).map((v) => v >> 8);
  const [x1, y1] = pixel({ lat: b.south, lon: b.east }).map((v) => v >> 8);
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > 120) return null;
  const loaded = new Map<string, Tile>();
  const jobs: Promise<void>[] = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) jobs.push(tileOf(x, y).then((t) => { loaded.set(`${x}/${y}`, t); }));
  await Promise.all(jobs);
  const complete = [...loaded.values()].every(Boolean);
  const sample: TerrainSampler = (p) => {
    const [px, py] = pixel(p);
    const t = loaded.get(`${px >> 8}/${py >> 8}`);
    return t ? Math.max(0, t[(py & 255) * SIZE + (px & 255)] * M_TO_FT) : null;
  };
  return { sample, complete };
}
