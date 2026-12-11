import type { Runway } from "./airports";
import { norm360, type LatLon } from "./geo";
import { toTrue } from "./magnetic";

/** Viento de un METAR. La dirección del METAR es verdadera (la de la torre/ATIS es magnética). */
export type MetarWind = {
  calm: boolean;
  /** Dirección verdadera de donde viene; null = variable (VRB). */
  dir: number | null;
  kt: number;
  gust: number | null;
  /** Variación de dirección «dddVddd». */
  range: [number, number] | null;
};

export function parseMetarWind(raw: string): MetarWind | null {
  const t = ` ${raw} `;
  const w = t.match(/\s(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\s/);
  if (!w) return null;
  const k = w[4] === "MPS" ? 1.944 : 1;
  const kt = Math.round(Number(w[2]) * k);
  const gust = w[3] ? Math.round(Number(w[3]) * k) : null;
  const v = t.match(/\s(\d{3})V(\d{3})\s/);
  return {
    calm: kt === 0,
    dir: w[1] === "VRB" ? null : Number(w[1]),
    kt,
    gust,
    range: v ? [Number(v[1]), Number(v[2])] : null,
  };
}

export type RunwayEnd = { id: string; trueHdg: number; magHdg: number; lengthFt: number; surface: string };

/** Cabeceras de cada pista con su rumbo. Usa el rumbo verdadero de la base si lo hay; si no, el número de la pista (magnético). */
export function runwayEnds(runways: Runway[], at: LatLon): RunwayEnd[] {
  const out: RunwayEnd[] = [];
  for (const r of runways) {
    const ids = r.name.split("/").map((s) => s.trim());
    const nums = ids.map((id) => Number(/^(\d{1,2})[LRC]?$/.exec(id)?.[1] ?? NaN));
    if (nums.some((n) => !Number.isFinite(n) || n < 1 || n > 36)) continue;
    ids.forEach((id, i) => {
      const fromNumber = toTrue(nums[i] * 10, at);
      const trueHdg = r.hdg != null ? norm360(r.hdg + (i === 0 ? 0 : 180)) : fromNumber;
      // Si el rumbo de la base no calza con el número (dato malo), manda el número.
      const ok = Math.abs(((trueHdg - fromNumber + 540) % 360) - 180) <= 25;
      const hdg = ok ? trueHdg : fromNumber;
      out.push({ id, trueHdg: hdg, magHdg: nums[i] * 10, lengthFt: r.lengthFt, surface: r.surface });
    });
  }
  return out;
}

export type Components = {
  /** + de frente, − de cola (kt). */
  head: number;
  /** Viento cruzado (kt, siempre ≥ 0) y de qué lado viene. */
  cross: number;
  side: "izq" | "der" | null;
  /** Con la ráfaga. */
  gustHead: number | null;
  gustCross: number | null;
  /** Peor viento cruzado posible si la dirección es variable. */
  worstCross: number | null;
};

const comp = (dir: number, kt: number, hdg: number) => {
  const d = ((dir - hdg) * Math.PI) / 180;
  return { head: kt * Math.cos(d), cross: kt * Math.sin(d) };
};

export function windComponents(w: MetarWind, rwyTrueHdg: number): Components {
  if (w.calm) return { head: 0, cross: 0, side: null, gustHead: null, gustCross: null, worstCross: null };
  if (w.dir == null) {
    const peak = w.gust ?? w.kt;
    return { head: 0, cross: 0, side: null, gustHead: null, gustCross: null, worstCross: peak };
  }
  const c = comp(w.dir, w.kt, rwyTrueHdg);
  const g = w.gust != null ? comp(w.dir, w.gust, rwyTrueHdg) : null;
  let worst: number | null = null;
  if (w.range) {
    // Recorre la variación de dirección de 10 en 10° y toma el peor cruzado (viento medio; la ráfaga va aparte).
    const [a, b] = w.range;
    const span = norm360(b - a);
    worst = 0;
    for (let x = 0; x <= span; x += 10) worst = Math.max(worst, Math.abs(comp(a + x, w.kt, rwyTrueHdg).cross));
  }
  return {
    head: c.head,
    cross: Math.abs(c.cross),
    side: Math.abs(c.cross) < 0.5 ? null : c.cross > 0 ? "der" : "izq",
    gustHead: g ? g.head : null,
    gustCross: g ? Math.abs(g.cross) : null,
    worstCross: worst,
  };
}

/** Cabeceras ordenadas: primero la de más viento de frente (la que conviene si no hay otra razón). */
export function rankRunways(ends: RunwayEnd[], w: MetarWind) {
  return ends
    .map((e) => ({ end: e, c: windComponents(w, e.trueHdg) }))
    .sort((x, y) => y.c.head - x.c.head || x.c.cross - y.c.cross || y.end.lengthFt - x.end.lengthFt);
}
