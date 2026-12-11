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
  return { distNm, maxAltFt, maxGsKt, points: pts, ...phaseStats(pts) };
}

/** Bajo esta velocidad se considera rodaje; sobre ella, vuelo. */
export const TAXI_MAX_KT = 45;
/** Tiempo sobre 45 kt para dar por iniciado el vuelo (evita que un salto suelto cuente como despegue). */
const TO_HOLD_MS = 10_000;
/** Tiempo bajo 45 kt para dar por terminado el vuelo (la carrera de aterrizaje y el rodaje de salida). */
const LDG_HOLD_MS = 30_000;

/** Puntos seguidos que hacen falta para cambiar de fase. */
const MIN_PHASE_POINTS = 5;

export type Phase = "taxi" | "air";

/** Estado en vivo según la velocidad sobre el suelo. */
export const phaseLabel = (gsKt: number) => (gsKt < 3 ? "Detenido" : gsKt <= TAXI_MAX_KT ? "Rodando" : "En vuelo");

/** Velocidad suavizada de cada punto: distancia recorrida en una ventana de ±5 s. */
function smoothSpeeds(pts: Pt[]): number[] {
  return pts.map((p, i) => {
    let a = i, b = i;
    while (a > 0 && p[3] - pts[a - 1][3] <= 5000) a--;
    while (b < pts.length - 1 && pts[b + 1][3] - p[3] <= 5000) b++;
    if (a === b) {
      // Punto aislado: se usa el tramo con el vecino más cercano.
      const j = i > 0 ? i - 1 : i + 1;
      if (j < 0 || j >= pts.length) return 0;
      const dtH = Math.abs(pts[i][3] - pts[j][3]) / 3_600_000;
      return dtH > 0 ? d(pts[i], pts[j]) / dtH : 0;
    }
    let dist = 0;
    for (let k = a + 1; k <= b; k++) dist += d(pts[k - 1], pts[k]);
    return dist / ((pts[b][3] - pts[a][3]) / 3_600_000);
  });
}

/** Fase (rodaje o vuelo) de cada punto, con histéresis para no saltar de una a otra por ruido. */
export function phasesOf(pts: Pt[]): Phase[] {
  const v = smoothSpeeds(pts);
  const out: Phase[] = [];
  let phase: Phase = "taxi";
  let since: number | null = null; // desde cuándo la velocidad contradice la fase actual
  let count = 0; // cuántos puntos seguidos la contradicen
  for (let i = 0; i < pts.length; i++) {
    const t = pts[i][3];
    const wantsAir = v[i] > TAXI_MAX_KT;
    const contradicts = phase === "taxi" ? wantsAir : !wantsAir;
    if (!contradicts) { since = null; count = 0; }
    else {
      since ??= t;
      count++;
      // Además del tiempo, se piden varios puntos: dos posiciones malas y separadas no hacen un despegue.
      if (count >= MIN_PHASE_POINTS && t - since >= (phase === "taxi" ? TO_HOLD_MS : LDG_HOLD_MS)) {
        phase = phase === "taxi" ? "air" : "taxi";
        // El cambio empezó cuando la velocidad cruzó los 45 kt: se corrigen los puntos ya marcados.
        for (let k = out.length - 1; k >= 0 && pts[k][3] >= since; k--) out[k] = phase;
        since = null;
        count = 0;
      }
    }
    out.push(phase);
  }
  return out;
}

/** Tiempos y distancias de rodaje y vuelo, y horas de despegue y aterrizaje. */
export function phaseStats(pts: Pt[]) {
  const ph = phasesOf(pts);
  let taxiMs = 0, airMs = 0, taxiNm = 0, airNm = 0;
  let takeoff: number | null = null, landing: number | null = null;
  for (let i = 1; i < pts.length; i++) {
    const dt = pts[i][3] - pts[i - 1][3], dist = d(pts[i - 1], pts[i]);
    // Un tramo es de vuelo si cualquiera de sus extremos lo es.
    if (ph[i] === "air" || ph[i - 1] === "air") { airMs += dt; airNm += dist; } else { taxiMs += dt; taxiNm += dist; }
    if (ph[i] === "air" && ph[i - 1] === "taxi" && takeoff == null) takeoff = pts[i][3];
    if (ph[i] === "taxi" && ph[i - 1] === "air") landing = pts[i][3];
  }
  if (takeoff == null && ph[0] === "air") takeoff = pts[0][3];
  return { taxiMs, airMs, taxiNm, airNm, takeoff, landing, phases: ph };
}
