import type { Waypoint } from "@/components/nav-provider";
import { bearingDeg } from "./geo";
import { cruiseOptions, toMagnetic } from "./magnetic";
import { parseRestriction } from "./route-profile";
import { minSafeAlt, type LegTerrain } from "./terrain";
import { airwayLimit, type loadAirwayLimits } from "./airways";

type Wp = Omit<Waypoint, "id">;
export type AwyLimits = Awaited<ReturnType<typeof loadAirwayLimits>>;
/** Mínimo y máximo de un tramo en ruta. awy: límites publicados de la aerovía. mag: derrota magnética. */
export type LegBounds = { lo: number; hi: number; awy: boolean; mag: number };

const minOf = (note?: string) => parseRestriction(note)?.min ?? 0;

/**
 * Entre qué altitudes puede ir un tramo en ruta: en aerovía, sus límites publicados (la MEA ya incluye el
 * margen sobre obstáculos); fuera de ella, el terreno más el margen del AIP. Respeta la altitud mínima del
 * último punto de la SID y del primero de la llegada. null si falta el relieve.
 */
export function legBounds(route: Wp[], i: number, terrain: LegTerrain | null | undefined, awyLim: AwyLimits | null, marginFt: number): LegBounds | null {
  const prev = route[i - 1], w = route[i];
  const mag = toMagnetic(bearingDeg(prev, w), prev);
  // La aerovía del tramo es la anotada en el punto de llegada (o en el de salida, al dejar la aerovía).
  const awyName = w.proc === "AWY" ? w.note : prev.proc === "AWY" ? prev.note : undefined;
  const lim = prev.ident && w.ident && awyLim ? airwayLimit(awyLim, prev.ident, w.ident, awyName) : undefined;
  if (!lim && !terrain) return null;
  let lo = lim ? lim.lo : minSafeAlt(terrain!.maxFt, marginFt);
  if (prev.proc === "SID") lo = Math.max(lo, minOf(prev.note));
  if (w.proc === "STAR" || w.proc === "IAC") lo = Math.max(lo, minOf(w.note));
  return { lo, hi: lim ? lim.hi : Infinity, awy: !!lim, mag };
}

/**
 * Nivel del tramo: el primero de la tabla (ENR 1.7-3) desde `wantFt`, sin salir de los límites del tramo ni
 * pasar de `maxFt` mientras el terreno lo permita.
 */
export function legLevel(b: LegBounds, vfr: boolean, wantFt = 0, maxFt = Infinity): number {
  const first = (ft: number) => { const o = cruiseOptions(ft, b.mag, vfr); return o.ok ? ft : o.above; };
  const want = Math.max(b.lo, wantFt), top = Math.min(b.hi, maxFt);
  const level = first(want);
  if (level != null && level <= top) return level;
  // Sin nivel de la tabla ahí: el más alto permitido que siga sobre la mínima.
  if (Number.isFinite(top)) {
    const dn = cruiseOptions(top, b.mag, vfr);
    const below = dn.ok ? top : dn.below;
    if (below != null && below >= b.lo) return below;
  }
  const min = first(b.lo);
  return min != null && min <= b.hi ? min : b.lo;
}
