import { bearingDeg, distanceNm } from "./geo";

type Pt = [lon: number, lat: number, altFt: number | null, time: number];

/** Pausa en la traza (pantalla bloqueada sin grabación nativa, GPS perdido…) que la reproducción se salta. */
export const REPLAY_GAP_MS = 60_000;

/** Índice del último punto con hora ≤ t (búsqueda binaria). */
export function indexAt(pts: Pt[], t: number): number {
  let lo = 0, hi = pts.length - 1;
  if (t <= pts[0][3]) return 0;
  if (t >= pts[hi][3]) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid][3] <= t) lo = mid; else hi = mid;
  }
  return lo;
}

/** Si t cae en una pausa larga de la traza, la hora del punto siguiente; si no, t. */
export function skipGap(pts: Pt[], t: number): number {
  const i = indexAt(pts, t);
  const next = pts[i + 1];
  return next && next[3] - pts[i][3] > REPLAY_GAP_MS && t > pts[i][3] ? next[3] : t;
}

const ll = (p: Pt) => ({ lon: p[0], lat: p[1] });

/**
 * Posición del avión a la hora t, interpolada entre los dos puntos grabados que la rodean.
 * La velocidad sobre el suelo se mide en una ventana de ±5 s para que no salte con el ruido del GPS.
 */
export function sampleAt(pts: Pt[], t: number) {
  const i = indexAt(pts, t);
  const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
  const span = b[3] - a[3];
  const f = span > 0 ? Math.min(1, Math.max(0, (t - a[3]) / span)) : 0;
  const lon = a[0] + (b[0] - a[0]) * f, lat = a[1] + (b[1] - a[1]) * f;
  const altFt = a[2] != null && b[2] != null ? a[2] + (b[2] - a[2]) * f : a[2] ?? b[2];

  let lo = i, hi = Math.min(i + 1, pts.length - 1);
  while (lo > 0 && t - pts[lo - 1][3] <= 5000 && pts[lo][3] - pts[lo - 1][3] < REPLAY_GAP_MS) lo--;
  while (hi < pts.length - 1 && pts[hi + 1][3] - t <= 5000 && pts[hi + 1][3] - pts[hi][3] < REPLAY_GAP_MS) hi++;
  let dist = 0;
  for (let k = lo + 1; k <= hi; k++) dist += distanceNm(ll(pts[k - 1]), ll(pts[k]));
  const dtH = (pts[hi][3] - pts[lo][3]) / 3_600_000;
  const gsKt = dtH > 0 && dtH < 0.05 ? dist / dtH : 0;

  // Rumbo: del tramo actual, o del primero hacia atrás/adelante en que el avión se movió.
  let trk: number | null = null;
  for (let k = i; k >= 0 && trk == null; k--) {
    const p = pts[k], q = pts[Math.min(k + 1, pts.length - 1)];
    if (distanceNm(ll(p), ll(q)) > 0.002) trk = bearingDeg(ll(p), ll(q));
  }
  for (let k = i + 1; k < pts.length - 1 && trk == null; k++) {
    if (distanceNm(ll(pts[k]), ll(pts[k + 1])) > 0.002) trk = bearingDeg(ll(pts[k]), ll(pts[k + 1]));
  }
  return { lon, lat, altFt, gsKt, trk, index: i };
}
