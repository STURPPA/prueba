// Aerovías del AIP Chile (ENR 3) y búsqueda de la ruta por aerovías entre el fin de la SID
// y el inicio de la STAR/aproximación (o los aeródromos, si no hay procedimiento).
import { distanceNm, type LatLon } from "./geo";

/** lim: límites verticales [inferior, superior] en ft del tramo de la aerovía que llega a este punto. */
export type AwyPoint = LatLon & { id: string; kind?: string; lim?: [number, number] };
export type Airway = { name: string; nav: string | null; segs: AwyPoint[][] };
type AirwaysFile = { source: string; routes: Record<string, Airway> };

let cache: Promise<AirwaysFile> | null = null;
export function loadAirways(): Promise<AirwaysFile> {
  cache ??= fetch("/data/aip-airways.json").then((r) => r.json() as Promise<AirwaysFile>).catch((e) => { cache = null; throw e; });
  return cache;
}

/**
 * Límites verticales publicados (ENR 3) de cada tramo de aerovía, por par de puntos en cualquier sentido:
 * el inferior es la altitud mínima en ruta (MEA) y el superior el techo de la aerovía.
 */
/** Límites de un tramo: por su aerovía si se conoce, o el de cualquier aerovía que lo una. */
export const airwayLimit = (m: Map<string, { awy: string; lo: number; hi: number }>, a: string, b: string, awy?: string) =>
  (awy ? m.get(`${awy.replace(/\s+/g, "")}|${a}>${b}`) : undefined) ?? m.get(`${a}>${b}`);

export async function loadAirwayLimits(): Promise<Map<string, { awy: string; lo: number; hi: number }>> {
  const file = await loadAirways();
  const m = new Map<string, { awy: string; lo: number; hi: number }>();
  for (const r of Object.values(file.routes)) for (const seg of r.segs) for (let i = 1; i < seg.length; i++) {
    const l = seg[i].lim;
    if (!l) continue;
    const awy = r.name.replace(/\s+/g, "");
    const v = { awy, lo: l[0], hi: l[1] };
    // Por aerovía («A307|AMB>VISEK») y, sin aerovía, la de límite inferior más bajo (una baja y una alta
    // pueden compartir el tramo con límites distintos).
    for (const [a, b] of [[seg[i - 1].id, seg[i].id], [seg[i].id, seg[i - 1].id]]) {
      m.set(`${awy}|${a}>${b}`, v);
      const o = m.get(`${a}>${b}`);
      if (!o || v.lo < o.lo) m.set(`${a}>${b}`, v);
    }
  }
  return m;
}

/** Bajas (V, W, A, B, G, L, M, N, Q, R, T: hasta FL245) o altas (las que empiezan con U). */
export type AwyLevel = "low" | "high";
export const levelFor = (altFt: number): AwyLevel => (altFt >= 24500 ? "high" : "low");

export type AwyLeg = { awy: string; pts: AwyPoint[] };
export type AwyOption = {
  /** Tramos por aerovía, en orden. */
  legs: AwyLeg[];
  /** Todos los puntos a insertar (sin repetir el de entrada si coincide con el fin de la SID). */
  points: (AwyPoint & { awy: string })[];
  distNm: number;
  /** «ANGOD V551 AMB UL797 OPLES» */
  label: string;
};

type Edge = { to: string; awy: string; w: number };

/** Grafo de aerovías: un nodo por punto (identificador); cada arista guarda su aerovía. */
function buildGraph(file: AirwaysFile, level: AwyLevel) {
  const nodes = new Map<string, AwyPoint>();
  const adj = new Map<string, Edge[]>();
  const add = (a: AwyPoint, b: AwyPoint, awy: string) => {
    const w = distanceNm(a, b);
    (adj.get(a.id) ?? adj.set(a.id, []).get(a.id)!).push({ to: b.id, awy, w });
    (adj.get(b.id) ?? adj.set(b.id, []).get(b.id)!).push({ to: a.id, awy, w });
  };
  for (const r of Object.values(file.routes)) {
    const high = r.name.startsWith("U");
    if ((level === "high") !== high) continue;
    for (const seg of r.segs) {
      for (const p of seg) if (!nodes.has(p.id)) nodes.set(p.id, p);
      for (let i = 1; i < seg.length; i++) add(seg[i - 1], seg[i], r.name);
    }
  }
  return { nodes, adj };
}

/** Puntos de la red cercanos (para entrar o salir de la red con un tramo directo). */
/** El propio punto si está en la red, y además los cercanos (un fin de SID puede estar en una aerovía que no sirve). */
function entries(nodes: Map<string, AwyPoint>, p: LatLon & { ident?: string }, maxNm: number, n = 6) {
  return [...nodes.values()]
    .map((x) => ({ id: x.id, d: x.id === p.ident ? 0 : distanceNm(p, x) }))
    .filter((x) => x.d <= maxNm)
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

const CHANGE_PENALTY = 8; // NM: preferir seguir por la misma aerovía
const DCT_FACTOR = 1.3; // entrar o salir de la red con directo cuesta algo más

/** Camino más corto con estado (punto, aerovía) para penalizar los cambios de aerovía. */
function shortest(
  g: ReturnType<typeof buildGraph>, starts: { id: string; d: number }[], ends: Map<string, number>,
  extra: Map<string, number>,
): { path: { id: string; awy: string }[]; cost: number } | null {
  type St = { id: string; awy: string };
  const key = (s: St) => `${s.id}|${s.awy}`;
  const dist = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const states = new Map<string, St>();
  const open: [number, string][] = [];
  const push = (s: St, c: number, from: string | null) => {
    const k = key(s);
    if (c >= (dist.get(k) ?? Infinity)) return;
    dist.set(k, c); prev.set(k, from); states.set(k, s);
    open.push([c, k]);
  };
  for (const s of starts) push({ id: s.id, awy: "" }, s.d * DCT_FACTOR, null);
  let best: { k: string; cost: number } | null = null;
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [c, k] = open.shift()!;
    if (c > (dist.get(k) ?? Infinity)) continue;
    if (best && c >= best.cost) break;
    const s = states.get(k)!;
    const endD = ends.get(s.id);
    if (endD != null && s.awy) {
      const total = c + endD * DCT_FACTOR;
      if (!best || total < best.cost) best = { k, cost: total };
    }
    for (const e of g.adj.get(s.id) ?? []) {
      const pen = s.awy && s.awy !== e.awy ? CHANGE_PENALTY : 0;
      push({ id: e.to, awy: e.awy }, c + e.w * (extra.get(`${s.id}>${e.to}`) ?? 1) + pen, k);
    }
  }
  if (!best) return null;
  const path: St[] = [];
  for (let k: string | null = best.k; k; k = prev.get(k) ?? null) path.unshift(states.get(k)!);
  return { path, cost: best.cost };
}

/**
 * Hasta `max` opciones de ruta por aerovías entre dos puntos. Las alternativas salen de
 * encarecer los tramos ya usados, así que difieren de verdad entre sí.
 */
export async function findAirwayRoutes(
  from: LatLon & { ident?: string }, to: LatLon & { ident?: string }, level: AwyLevel, max = 3,
): Promise<AwyOption[]> {
  const g = buildGraph(await loadAirways(), level);
  const direct = distanceNm(from, to);
  if (direct < 25) return [];
  const starts = entries(g.nodes, from, 40);
  const endList = entries(g.nodes, to, 40);
  if (!starts.length || !endList.length) return [];
  const ends = new Map(endList.map((e) => [e.id, e.d]));
  const extra = new Map<string, number>();
  const out: AwyOption[] = [];
  for (let attempt = 0; attempt < max * 3 && out.length < max; attempt++) {
    const r = shortest(g, starts, ends, extra);
    if (!r) break;
    const ids = r.path.map((s) => s.id);
    // Penalizar los tramos usados para la próxima búsqueda.
    for (let i = 1; i < ids.length; i++) {
      for (const k of [`${ids[i - 1]}>${ids[i]}`, `${ids[i]}>${ids[i - 1]}`]) extra.set(k, (extra.get(k) ?? 1) * 1.8);
    }
    const opt = toOption(g, r.path, from, to);
    if (!opt || opt.distNm > direct * 1.4) continue;
    if (out.some((o) => o.label === opt.label)) continue;
    out.push(opt);
  }
  // Primero las más simples: distancia más una penalización por cada cambio de aerovía.
  return out.sort((a, b) => a.distNm + a.legs.length * CHANGE_PENALTY - (b.distNm + b.legs.length * CHANGE_PENALTY));
}

function toOption(g: ReturnType<typeof buildGraph>, path: { id: string; awy: string }[], from: LatLon, to: LatLon): AwyOption | null {
  if (path.length < 2) return null;
  const legs: AwyLeg[] = [];
  const first = g.nodes.get(path[0].id)!;
  for (let i = 1; i < path.length; i++) {
    const p = g.nodes.get(path[i].id)!;
    const awy = path[i].awy;
    const last = legs[legs.length - 1];
    if (last && last.awy === awy) last.pts.push(p);
    else legs.push({ awy, pts: [i === 1 ? first : g.nodes.get(path[i - 1].id)!, p] });
  }
  const points: AwyOption["points"] = [];
  for (const l of legs) for (const p of l.pts) if (points[points.length - 1]?.id !== p.id) points.push({ ...p, awy: l.awy });
  let distNm = distanceNm(from, points[0]) + distanceNm(points[points.length - 1], to);
  for (let i = 1; i < points.length; i++) distNm += distanceNm(points[i - 1], points[i]);
  const label = [legs[0].pts[0].id, ...legs.flatMap((l) => [l.awy.replace(" ", ""), l.pts[l.pts.length - 1].id])].join(" ");
  return { legs, points, distNm: Math.round(distNm), label };
}
