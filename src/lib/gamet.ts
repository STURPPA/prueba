/**
 * GAMET de MeteoChile: pronóstico oficial para vuelo bajo FL150, uno por FIR y cada 6 horas. Trae viento y
 * temperatura a 2000, 5000, 7000, 10000, 12000 y 15000 ft para varias zonas, dadas como una línea entre dos
 * puntos. El texto lo escriben personas: lo que no se entiende con seguridad se deja fuera (y se muestra tal cual).
 */
import { distanceNm, type LatLon } from "./geo";
import { atLevel, uv, type Aloft, type WindProfile } from "./winds-aloft";

/** Archivo público que usa la página de meteorología aeronáutica de MeteoChile. */
export const GAMET_FILE = "https://archivos.meteochile.gob.cl/portaldmc/meteochile/scripts/gamet.js";

export type GametZone = { a: LatLon; b: LatLon; levels: { ft: number; u: number; v: number; t: number }[] };
export type Gamet = { office: string; fir: string; from: number; to: number; zones: GametZone[]; hazards: { label: string; text: string }[]; fzlvl: string | null; raw: string };

/** Sin modelo, hasta cuánto después de vencer se sigue usando el último GAMET (con aviso). */
const LATE_MS = 3 * 3600e3;
const HOUR = 3600e3, DAY = 24 * HOUR;
/** Sobre esta altitud el GAMET no dice nada. */
const TOP_FT = 15500;
/** Más lejos que esto de todas sus líneas, el GAMET no se usa. */
const MAX_NM = 150;

/** «021800» (día, hora y minuto UTC) → ms, en el mes que lo deja más cerca de `now`. 2400 es la medianoche siguiente. */
function dayTime(s: string, now: number): number {
  const d = new Date(now), day = Number(s.slice(0, 2)), h = Number(s.slice(2, 4)), m = Number(s.slice(4, 6));
  const at = [-1, 0, 1].map((k) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + k, day, h, m));
  return at.reduce((x, y) => (Math.abs(y - now) < Math.abs(x - now) ? y : x));
}

/** «S3515» → −35,25; «W07040» → −70,67. */
const deg = (s: string, whole: number) => -(Number(s.slice(0, whole)) + Number(s.slice(whole) || 0) / 60);

function zonesOf(text: string): GametZone[] {
  const block = /WIND\/T\s*:([\s\S]*?)(?=\bCLD\s*:|\bFZLVL\b|\bMNM\b|$)/.exec(text)?.[1];
  if (!block) return [];
  const first = block.search(/\b2000\s*FT\b/);
  if (first < 0) return [];
  const pts = [...block.slice(0, first).matchAll(/S(\d{4}|\d{2})\s*W(\d{5}|\d{3})\b/g)].map((m) => ({ lat: deg(m[1], 2), lon: deg(m[2], 3) }));
  const n = pts.length / 2;
  if (!n || !Number.isInteger(n)) return [];
  const zones: GametZone[] = Array.from({ length: n }, (_, k) => ({ a: pts[2 * k], b: pts[2 * k + 1], levels: [] }));
  const marks = [...block.slice(first).matchAll(/\b(\d{4,5})\s*FT\b(?:\s*AMSL)?([\s\S]*?)(?=\b\d{4,5}\s*FT\b|$)/g)];
  for (const [, ft, body] of marks) {
    const v = [...body.matchAll(/\b(\d{3}|VRB)\/(\d{2,3})\s*KT\s*(PS|MS)\s*(\d{2})\b/g)];
    // Un nivel con más o menos grupos que zonas no se puede repartir: se omite.
    if (v.length !== n) continue;
    v.forEach((m, k) => zones[k].levels.push({
      ft: Number(ft), ...(m[1] === "VRB" ? { u: 0, v: 0 } : uv(Number(m[2]), Number(m[1]))), t: m[3] === "MS" ? -Number(m[4]) : Number(m[4]),
    }));
  }
  return zones.filter((z) => z.levels.length >= 2);
}

const HAZARDS: [string, string][] = [
  ["SFC WIND", "Viento en superficie"], ["SFC VIS", "Visibilidad"], ["SIGWX", "Tiempo significativo"], ["MT OBSC", "Montañas oscurecidas"],
  ["SIG CLD", "Nubes significativas"], ["ICE", "Engelamiento"], ["TURB", "Turbulencia"], ["MTW", "Onda de montaña"], ["SIGMET APP?LICABLE", "SIGMET aplicable"],
];

function hazardsOf(text: string) {
  const s1 = /SECN I\b([\s\S]*?)(?=SECN II\b|$)/.exec(text)?.[1] ?? "";
  const any = HAZARDS.map(([k]) => k).join("|");
  return [...s1.matchAll(new RegExp(`\\b(${any})\\s*:\\s*([\\s\\S]*?)(?=\\b(?:${any})\\s*:|$)`, "g"))].flatMap((m) => {
    const label = HAZARDS.find(([k]) => new RegExp(`^${k}$`).test(m[1]))?.[1];
    return label && m[2].trim() ? [{ label, text: m[2].trim() }] : [];
  });
}

/** Lee el archivo sin ejecutarlo: solo los textos de cada mensaje. */
export function parseGametFile(js: string, now: number): Gamet[] {
  const out = new Map<string, Gamet>();
  for (const m of js.matchAll(/FIRFAMSJ\['(\w{4})'\]\s*\+=\s*'([^']*)'/g)) {
    const raw = m[2].replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    const v = /\bGAMET(?: AMD| COR)?\s+VALID\s+(\d{6})\/(\d{6})/.exec(raw);
    if (!v) continue;
    const from = dayTime(v[1], now), to = dayTime(v[2], now);
    if (to <= from || to - from > DAY) continue;
    const key = `${m[1]}|${from}`;
    // El archivo va del más nuevo al más antiguo: una enmienda queda antes que el original.
    if (out.has(key)) continue;
    out.set(key, {
      office: m[1], fir: /([A-ZÑ ]+?) FIR\b/.exec(raw.slice(v.index + v[0].length))?.[1].replace(/^.*\bSC[A-Z]{2}\b/, "").trim() || m[1], from, to,
      zones: zonesOf(raw), hazards: hazardsOf(raw), fzlvl: /FZLVL\s*:\s*([\s\S]*?)(?=\bMNM\b|$)/.exec(raw)?.[1].trim() || null, raw,
    });
  }
  return [...out.values()];
}

/** Distancia (NM) de un punto a la línea de una zona. */
function zoneNm(z: GametZone, p: LatLon): number {
  const kx = Math.cos((p.lat * Math.PI) / 180);
  const ax = (z.a.lon - p.lon) * kx, ay = z.a.lat - p.lat, dx = (z.b.lon - z.a.lon) * kx, dy = z.b.lat - z.a.lat;
  const f = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + f * dx, ay + f * dy) * 60;
}

/**
 * Zona de mar afuera: línea de este a oeste que parte en la costa («S33 W071-S33 W080»). Solo vale bien adentro
 * del mar; si no, le ganaría por cercanía a la zona de tierra en los lugares a su misma latitud.
 */
const offshore = (z: GametZone) => Math.min(z.a.lon, z.b.lon) < -75 && Math.abs(z.a.lon - z.b.lon) > 3 * Math.abs(z.a.lat - z.b.lat);
const fits = (z: GametZone, p: LatLon) => !offshore(z) || p.lon < Math.max(z.a.lon, z.b.lon) - 1;

const ll = (p: LatLon) => `S${Math.round(-p.lat * 10) / 10} W${Math.round(-p.lon * 10) / 10}`.replaceAll(".", ",");
/** «S34 W71 – S38 W72» */
export const zoneName = (z: GametZone) => `${ll(z.a)} – ${ll(z.b)}`;

/** GAMET vigente y zona que corresponden a un lugar y hora: la línea más cercana. lateMs: tolerancia tras vencer el último de cada FIR. */
export function gametZoneAt(list: Gamet[], p: LatLon, time: number, lateMs = 0): { g: Gamet; z: GametZone } | null {
  let best: { g: Gamet; z: GametZone } | null = null, nm = MAX_NM;
  for (const g of list) if (time >= g.from && time <= g.to + (lateMs && list.every((o) => o.office !== g.office || o.to <= g.to) ? lateMs : 0)) for (const z of g.zones) if (fits(z, p)) {
    const d = zoneNm(z, p);
    if (d < nm) { nm = d; best = { g, z }; }
  }
  return best;
}

export type GametWind = {
  profiles: WindProfile[];
  /** GAMET que tocan la ruta a esas horas. */
  used: Gamet[];
  /** Zonas de cada GAMET usadas en la ruta, en el orden en que se cruzan. */
  zones: { g: Gamet; z: GametZone }[];
  /** Parte del vuelo cubierta (0 a 1). El resto va con el modelo. */
  cover: number;
};

/**
 * Perfiles de viento con el GAMET donde vale (zona más cercana y hora vigente) y el modelo en lo demás: otras
 * horas, sobre FL150 y la nubosidad por nivel. Sin modelo, el último GAMET se usa hasta 3 horas después de vencer.
 */
export function gametProfiles(list: Gamet[], model: WindProfile[], points: LatLon[], depart: number, eetH: number): GametWind {
  const used = new Set<Gamet>();
  const zones: GametWind["zones"] = [];
  let hit = 0;
  const hours = Array.from({ length: Math.ceil(eetH) + 2 }, (_, i) => depart + i * HOUR);
  const profiles = points.map((p, k): WindProfile => {
    // Cada punto se cubre a la hora en que se pasa por él.
    const pass = depart + (points.length > 1 ? k / (points.length - 1) : 0) * eetH * HOUR;
    const here = gametZoneAt(list, p, pass);
    if (here) hit++;
    const use = here ?? (model.length ? null : gametZoneAt(list, p, pass, LATE_MS));
    if (use) { used.add(use.g); if (!zones.some((x) => x.z === use.z)) zones.push(use); }
    const m = model.length ? model.reduce((a, b) => (distanceNm(b, p) < distanceNm(a, p) ? b : a)) : null;
    const times: number[] = [], lv: Aloft[][] = [];
    for (const t of m ? m.times : hours) {
      const base = m ? m.lv[m.times.indexOf(t)] : null, z = gametZoneAt(list, p, t, m ? 0 : LATE_MS)?.z;
      if (!z && !base) continue;
      times.push(t);
      if (!z) { lv.push(base!); continue; }
      const g: Aloft[] = z.levels.map((l) => ({ hFt: l.ft, u: l.u, v: l.v, t: l.t, cc: null }));
      const hs = [...new Set([...g.map((l) => l.hFt), ...(base ?? []).map((l) => l.hFt)])].sort((a, b) => a - b);
      lv.push(hs.map((hFt) => {
        const b = base ? atLevel(base, hFt) : null, w = hFt <= TOP_FT || !b ? atLevel(g, hFt)! : b;
        return { hFt, u: w.u, v: w.v, t: w.t, cc: b?.cc ?? null };
      }));
    }
    return { lat: p.lat, lon: p.lon, times, lv };
  }).filter((p) => p.times.length);
  return { profiles, used: [...used], zones, cover: points.length ? hit / points.length : 0 };
}
