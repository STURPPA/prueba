/**
 * Comparación de altitudes de crucero para toda la ruta: tiempo con el viento pronosticado a la hora en que
 * se pasa por cada tramo, y lo que conviene evitar a esa altitud (hielo, nubes en VFR, zonas y SIGMET).
 * Recomienda la más rápida entre las que menos hielo, nubes y SIGMET tienen, contando 5 min por cada zona
 * que cruza; a igualdad práctica, la más baja.
 */
import type { Waypoint } from "@/components/nav-provider";
import { bearingDeg, destination, distanceNm } from "./geo";
import { isProcLeg } from "./leg-alt";
import { legLevel, type LegBounds } from "./leg-levels";
import { cloudBelow, dirKt, windAt, type WindProfile } from "./winds-aloft";
import { sigmetAt, type Sigmet } from "./sigmet";
import { altInside, type ZoneLimits } from "./zone-limits";

type Wp = Omit<Waypoint, "id">;
const HOUR = 3600e3;
/** Lo que se acepta tardar más para no entrar en una zona prohibida, restringida o peligrosa. */
const ZONE_HOURS = 5 / 60;
/** Ascenso: 500 ft/min a ~75 % de la TAS de crucero; por eso subir cuesta tiempo. */
const climbHours = (ft: number) => (Math.max(0, ft) / 500 / 60) * 0.25;

export type LegWind = {
  /** Viento medio del tramo. */
  w: { dir: number; kt: number };
  hdg: number; gs: number; hours: number;
  /** Componente a favor (+) o en contra (−), kt. */
  tail: number;
  iceNm: number; cloudNm: number; topNm: number;
};

/** Vuela el tramo por trozos de ~25 NM con el viento de cada lugar y hora. null si falta viento o supera la TAS. */
export function legWind(profiles: WindProfile[], a: Wp, b: Wp, altFt: number, tas: number, start: number): LegWind | null {
  const dist = distanceNm(a, b), n = Math.max(1, Math.ceil(dist / 25)), step = dist / n;
  let pos: { lat: number; lon: number } = a, h = 0, su = 0, sv = 0, iceNm = 0, cloudNm = 0, topNm = 0;
  for (let i = 0; i < n; i++) {
    const brg = bearingDeg(pos, b), mid = destination(pos, brg, step / 2), at = start + h * HOUR;
    const w = windAt(profiles, mid, altFt, at);
    if (!w) return null;
    const r = (brg * Math.PI) / 180;
    const tail = w.u * Math.sin(r) + w.v * Math.cos(r), cross = w.u * Math.cos(r) - w.v * Math.sin(r);
    if (Math.abs(cross) >= tas) return null;
    const gs = Math.sqrt(tas * tas - cross * cross) + tail;
    if (gs <= 5) return null;
    h += step / gs;
    su += w.u / n; sv += w.v / n;
    const cc = w.cc ?? 0;
    if (cc >= 50) cloudNm += step;
    else if (cloudBelow(profiles, mid, altFt, at) >= 70) topNm += step;
    if (cc >= 40 && w.t != null && w.t <= 0 && w.t >= -20) iceNm += step;
    pos = destination(pos, brg, step);
  }
  const course = bearingDeg(a, b), r = (course * Math.PI) / 180;
  const cross = su * Math.cos(r) - sv * Math.sin(r);
  const wca = -Math.asin(Math.max(-1, Math.min(1, cross / tas))) * (180 / Math.PI);
  return { w: dirKt(su, sv), hdg: (course + wca + 360) % 360, gs: dist > 0 && h > 0 ? dist / h : tas, hours: h, tail: su * Math.sin(r) + sv * Math.cos(r), iceNm, cloudNm, topNm };
}

export type RouteWind = { legs: (LegWind | null)[]; hours: number | null };

/** Toda la ruta a las altitudes dadas (alt[i]: tramo que llega al punto i), con el ascenso incluido. */
export function routeWind(profiles: WindProfile[], route: Wp[], alt: number[], tas: number, depart: number, depElevFt: number): RouteWind {
  let h = 0, prevAlt = depElevFt, ok = true;
  const legs = route.map((w, i) => {
    if (i === 0) return null;
    h += climbHours(alt[i] - prevAlt);
    prevAlt = alt[i];
    const l = legWind(profiles, route[i - 1], w, alt[i], tas, depart + h * HOUR);
    if (l) h += l.hours; else { ok = false; h += distanceNm(route[i - 1], w) / tas; }
    return l;
  });
  return { legs, hours: ok && route.length > 1 ? h : null };
}

export type LegZone = { name: string; limits: ZoneLimits };
export type AltOption = {
  alt: number[];
  /** Menor y mayor altitud de los tramos en ruta. */
  lo: number; hi: number;
  hours: number; tail: number;
  iceNm: number; cloudNm: number; topNm: number;
  zones: string[]; sigmets: string[];
  /** Viento fuerte cerca de la altura de los cerros: turbulencia u onda posible. */
  mountain: boolean;
  /** El terreno o la aerovía obligan a pasar la altitud máxima elegida. */
  overMax: boolean;
  /** Millas con SIGMET, hielo o (en VFR) nubes. */
  badNm: number;
};

export type AdviceInput = {
  profiles: WindProfile[]; route: Wp[]; alt: number[]; bounds: (LegBounds | null)[]; terrainFt: (number | null)[];
  tas: number; depart: number; depElevFt: number; destElevFt: number; vfr: boolean; maxFt: number;
  zones: LegZone[][];
  /** SIGMET que tocan cada tramo a las horas del vuelo. */
  sigmets: Sigmet[][];
};

export function evaluate(x: AdviceInput, alt: number[]): AltOption | null {
  const r = routeWind(x.profiles, x.route, alt, x.tas, x.depart, x.depElevFt);
  if (r.hours == null) return null;
  let dist = 0, tail = 0, iceNm = 0, cloudNm = 0, topNm = 0, badNm = 0, mountain = false, overMax = false, lo = Infinity, hi = 0;
  const zones = new Set<string>(), sigmets = new Set<string>();
  r.legs.forEach((l, i) => {
    if (!l) return;
    const d = distanceNm(x.route[i - 1], x.route[i]);
    dist += d; tail += l.tail * d;
    // En SID, STAR e IAC la altitud la da la carta: no cambia entre opciones.
    if (isProcLeg(x.route, i)) return;
    lo = Math.min(lo, alt[i]); hi = Math.max(hi, alt[i]);
    iceNm += l.iceNm; cloudNm += l.cloudNm; topNm += l.topNm;
    const z = x.zones[i]?.filter((q) => altInside(q.limits, alt[i], x.vfr)) ?? [];
    const s = x.sigmets[i]?.filter((q) => sigmetAt(q, alt[i])) ?? [];
    z.forEach((q) => zones.add(q.name));
    s.forEach((q) => sigmets.add(q.label));
    badNm += (s.length ? d : 0) + Math.max(l.iceNm, x.vfr ? l.cloudNm : 0);
    const t = x.terrainFt[i];
    if (t != null && t >= 5000 && l.w.kt >= 25 && alt[i] < t + 3000) mountain = true;
    if (alt[i] > x.maxFt) overMax = true;
  });
  if (!Number.isFinite(lo)) return null;
  return { alt, lo, hi, hours: r.hours, tail: dist ? tail / dist : 0, iceNm, cloudNm, topNm, zones: [...zones], sigmets: [...sigmets], mountain, overMax, badNm };
}

/** Altitudes posibles, de abajo hacia arriba, y cuál se recomienda. null si no hay nada que comparar. */
export function adviseAltitude(x: AdviceInput): { options: AltOption[]; best: number } | null {
  const free = x.bounds.flatMap((b, i) => (i > 0 && b && !isProcLeg(x.route, i) ? [b] : []));
  if (!free.length) return null;
  const total = x.route.reduce((s, w, i) => s + (i ? distanceNm(x.route[i - 1], w) : 0), 0);
  // Subir y bajar debe caber en la ruta (400 ft/NM al subir, 3 NM por cada 1000 ft al bajar).
  const fits = (ft: number) => Math.max(0, ft - x.depElevFt) / 400 + (Math.max(0, ft - x.destElevFt) * 3) / 1000 <= total * 0.6;
  const options: AltOption[] = [], seen = new Set<string>();
  const from = Math.floor(Math.min(...free.map((b) => b.lo)) / 1000) * 1000;
  for (let want = from; want === from || want <= x.maxFt; want += 1000) {
    const alt = x.route.map((_, i) => {
      const b = x.bounds[i];
      return i > 0 && b && !isProcLeg(x.route, i) ? legLevel(b, x.vfr, want, x.maxFt) : x.alt[i];
    });
    const key = alt.slice(1).join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    const o = evaluate(x, alt);
    if (o && (!options.length || fits(o.hi))) options.push(o);
  }
  if (!options.length) return null;
  const least = Math.min(...options.map((o) => o.badNm));
  const clean = options.filter((o) => o.badNm <= least + 5);
  // Una zona restringida se puede rodear o pedir autorización: pesa como unos minutos, no como el hielo.
  const cost = (o: AltOption) => o.hours + o.zones.length * ZONE_HOURS;
  const fastest = Math.min(...clean.map(cost));
  // Menos de 2 minutos (o 1 %) no justifica subir más.
  const good = clean.find((o) => cost(o) <= fastest + Math.max(2 / 60, fastest * 0.01))!;
  return { options, best: options.indexOf(good) };
}
