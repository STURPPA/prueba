import { distanceNm } from "./geo";

type Pt = [lon: number, lat: number, altFt: number | null, time: number];

/** Velocidad por encima de la cual un salto entre dos puntos se considera error del GPS. */
const MAX_PLAUSIBLE_KT = 650;
/** Aceleración máxima creíble (un avión en carrera de despegue anda por 3–5 kt/s). */
const MAX_ACCEL_KT_S = 6;
/** Velocidad base desde la que se mide la aceleración, para no castigar el arranque. */
const BASE_KT = 40;
/** Ventana mínima para medir la velocidad máxima: suaviza el ruido punto a punto. */
const GS_WINDOW_MS = 10_000;

const d = (a: Pt, b: Pt) => distanceNm({ lon: a[0], lat: a[1] }, { lon: b[0], lat: b[1] });

/**
 * Quita los saltos del GPS: puntos a los que habría que llegar con una velocidad o aceleración imposibles
 * (más de 650 kt, o más de 6 kt/s sobre la velocidad anterior) desde el último bueno.
 * Si se descartan muchos seguidos, el malo era el anterior y se retoma desde el actual.
 */
export function cleanTrack<T extends Pt>(points: T[]): T[] {
  if (points.length < 2) return points;
  const kept: T[] = [points[0]];
  let rejected = 0, lastKt = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i], last = kept[kept.length - 1];
    const dtH = (p[3] - last[3]) / 3_600_000;
    if (dtH <= 0) continue;
    const kt = d(last, p) / dtH;
    const allowed = Math.min(MAX_PLAUSIBLE_KT, Math.max(lastKt, BASE_KT) + MAX_ACCEL_KT_S * dtH * 3600);
    if (kt <= allowed) {
      kept.push(p);
      lastKt = kt;
      rejected = 0;
    } else if (++rejected >= 5) {
      // Los últimos 5 puntos coinciden entre sí y no con el último "bueno": el raro era ese.
      if (kept.length === 1) kept[0] = p; else kept.pop();
      kept.push(p);
      lastKt = 0;
      rejected = 0;
    }
  }
  return kept;
}

export function flightStats(points: Pt[]) {
  const pts = cleanTrack(points);
  let distNm = 0, maxAltFt: number | null = null, maxGsKt: number | null = null;
  for (let i = 1; i < pts.length; i++) distNm += d(pts[i - 1], pts[i]);
  for (const p of pts) if (p[2] != null) maxAltFt = Math.max(maxAltFt ?? -Infinity, p[2]);
  let j = 0;
  for (let i = 0; i < pts.length; i++) {
    if (j < i) j = i;
    while (j < pts.length && pts[j][3] - pts[i][3] < GS_WINDOW_MS) j++;
    if (j >= pts.length) break;
    const dtH = (pts[j][3] - pts[i][3]) / 3_600_000;
    let dist = 0;
    for (let k = i + 1; k <= j; k++) dist += d(pts[k - 1], pts[k]);
    maxGsKt = Math.max(maxGsKt ?? 0, dist / dtH);
  }
  return { distNm, maxAltFt, maxGsKt, points: pts };
}
