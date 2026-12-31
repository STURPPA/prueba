/**
 * Estimación de lo que marca el altímetro del avión a partir de la altitud del GPS.
 *
 * El GPS da la altura real sobre el nivel del mar. El altímetro mide presión y la convierte a pies con la
 * atmósfera estándar (ISA): con aire más cálido que ISA marca MENOS que la altura real, y la diferencia
 * crece con la altura (unos 4 ft por cada 1000 ft y °C). En tierra casi no se nota; a 14 000 ft en verano
 * son varios cientos de pies.
 *
 * Con la altura pronosticada de cada nivel de presión se obtiene la altitud de presión (con 1013,2) a la
 * altura del GPS. Para pasar a QNH se usa que, por definición, un altímetro con el QNH de un aeródromo
 * marca la elevación de ese aeródromo cuando está en su pista.
 *
 * No se corrige con el QNH de los METAR: comparado con 24 aeródromos (31-12-2026, 8 horas), el pronóstico
 * ya queda a unos 24 ft (menos que el redondeo de 1 hPa, 27 ft), e interpolar los METAR vecinos lo empeora.
 *
 * Es una ayuda: no reemplaza al altímetro.
 */
import { distanceNm, M_TO_FT, type LatLon } from "./geo";

export const LEVELS_HPA = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400];

/** Altura (ft) de cada nivel de LEVELS_HPA, para cada hora desde `start` (ms). */
export type AltProfile = LatLon & { start: number; hFt: (number | null)[][] };
export type AltStation = LatLon & { ident: string; elevFt: number; taFt: number };
/** Referencia del altímetro. "auto": QNH hasta la altitud de transición y 1013 más arriba. "gps": sin estimar. */
export type AltRef = "auto" | "qnh" | "std" | "gps";
export type AltEstimate = { ft: number; ref: "qnh" | "std"; station: AltStation; qnhHpa: number };

const HOUR = 3600e3;
const FORECAST_HOURS = 13;

/** Consulta a Open-Meteo (GFS/ECMWF) con la altura de cada nivel de presión en varios puntos. */
export function openMeteoUrl(points: LatLon[]): string {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", points.map((p) => p.lat.toFixed(3)).join(","));
  url.searchParams.set("longitude", points.map((p) => p.lon.toFixed(3)).join(","));
  url.searchParams.set("hourly", LEVELS_HPA.map((l) => `geopotential_height_${l}hPa`).join(","));
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("forecast_hours", String(FORECAST_HOURS));
  return url.toString();
}

export function parseOpenMeteo(j: unknown, points: LatLon[]): AltProfile[] {
  const list = (Array.isArray(j) ? j : [j]) as { hourly: Record<string, (number | null)[]> & { time: string[] } }[];
  return list.map(({ hourly: h }, k) => ({
    lat: points[k].lat,
    lon: points[k].lon,
    start: Date.parse(`${h.time[0]}Z`),
    hFt: h.time.map((_, i) => LEVELS_HPA.map((l) => {
      const m = h[`geopotential_height_${l}hPa`]?.[i];
      return m == null ? null : Math.round(m * M_TO_FT);
    })),
  }));
}
/** Más lejos que esto del punto pronosticado (o del aeródromo de referencia) no se estima. */
export const PROFILE_MAX_NM = 100;
const STATION_MAX_NM = 200;

/** Altitud de presión (ft) en la atmósfera estándar. */
export const pressureAltFt = (hPa: number) => 145366.45 * (1 - Math.pow(hPa / 1013.25, 0.190284));
const pressureAt = (paFt: number) => 1013.25 * Math.pow(1 - paFt / 145366.45, 1 / 0.190284);
const LEVEL_PA = LEVELS_HPA.map(pressureAltFt);

function paInHour(levels: (number | null)[] | undefined, altFt: number): number | null {
  if (!levels) return null;
  const s = levels.flatMap((h, i) => (h == null ? [] : [{ h, pa: LEVEL_PA[i] }])).sort((a, b) => a.h - b.h);
  if (s.length < 2 || altFt > s[s.length - 1].h) return null;
  // Bajo el primer nivel (cerca del mar) se prolonga el tramo más bajo.
  let i = 0;
  while (i < s.length - 2 && altFt > s[i + 1].h) i++;
  const a = s[i], b = s[i + 1];
  return b.h === a.h ? null : a.pa + ((b.pa - a.pa) * (altFt - a.h)) / (b.h - a.h);
}

const covers = (p: AltProfile, time: number) => time >= p.start - HOUR && time <= p.start + p.hFt.length * HOUR;

function paInProfile(p: AltProfile, altFt: number, time: number): number | null {
  if (!covers(p, time)) return null;
  const x = Math.min(p.hFt.length - 1, Math.max(0, (time - p.start) / HOUR));
  const i = Math.floor(x), f = x - i;
  const a = paInHour(p.hFt[i], altFt);
  if (a == null || f === 0) return a;
  const b = paInHour(p.hFt[i + 1], altFt);
  return b == null ? a : a + (b - a) * f;
}

/** Altitud de presión a una altura real, ponderando los puntos pronosticados por cercanía. */
export function pressureAltAt(profiles: AltProfile[], pos: LatLon, altFt: number, time: number): number | null {
  let sum = 0, w = 0;
  for (const p of profiles) {
    const d = distanceNm(p, pos);
    if (d > PROFILE_MAX_NM) continue;
    const pa = paInProfile(p, altFt, time);
    if (pa == null) continue;
    const k = 1 / (d * d + 1);
    sum += pa * k;
    w += k;
  }
  return w > 0 ? sum / w : null;
}

export function nearestStation(stations: AltStation[], pos: LatLon): AltStation | null {
  let best: AltStation | null = null, bestNm = STATION_MAX_NM;
  for (const s of stations) {
    const d = distanceNm(s, pos);
    if (d < bestNm) { best = s; bestNm = d; }
  }
  return best;
}

export function estimateAltimeter(
  profiles: AltProfile[], stations: AltStation[], pos: LatLon, gpsAltFt: number, time: number, ref: AltRef = "auto",
): AltEstimate | null {
  if (ref === "gps") return null;
  const station = nearestStation(stations, pos);
  if (!station) return null;
  const pa = pressureAltAt(profiles, pos, gpsAltFt, time);
  const paField = pressureAltAt(profiles, station, station.elevFt, time);
  if (pa == null || paField == null) return null;
  const qnhOffset = paField - station.elevFt; // altitud de presión que corresponde al QNH
  const onQnh = pa - qnhOffset;
  const use = ref === "auto" ? (onQnh > station.taFt ? "std" : "qnh") : ref;
  return { ft: use === "std" ? pa : onQnh, ref: use, station, qnhHpa: Math.round(pressureAt(qnhOffset)) };
}

/**
 * Puntos donde pedir el pronóstico: la posición, sus alrededores al norte y al sur (Chile es largo), la
 * ruta cada 60 NM y el aeródromo de referencia de cada uno. Se pide en tierra para tenerlo sin señal.
 */
export function profilePoints(pos: LatLon, route: LatLon[], stations: AltStation[], max = 24): LatLon[] {
  const base: LatLon[] = [pos];
  route.forEach((b, i) => {
    const a = route[i - 1];
    if (a) {
      const n = Math.floor(distanceNm(a, b) / 60);
      for (let k = 1; k <= n; k++) base.push({ lat: a.lat + ((b.lat - a.lat) * k) / (n + 1), lon: a.lon + ((b.lon - a.lon) * k) / (n + 1) });
    }
    base.push(b);
  });
  for (const d of [1.2, -1.2, 2.4, -2.4]) if (Math.abs(pos.lat + d) < 90) base.push({ lat: pos.lat + d, lon: pos.lon });
  const out: LatLon[] = [];
  const add = (p: LatLon, minNm: number) => {
    if (out.length < max && out.every((q) => distanceNm(p, q) >= minNm)) out.push({ lat: p.lat, lon: p.lon });
  };
  for (const p of base) {
    const s = nearestStation(stations, p);
    if (s) add(s, 1);
    add(p, 30);
  }
  return out;
}

/** Falta pronóstico: no hay, tiene más de una hora o no cubre alguno de los puntos de profilePoints. */
export function needsProfiles(profiles: AltProfile[], fetched: number, wanted: LatLon[], time: number): boolean {
  if (!profiles.length || time - fetched > HOUR) return true;
  return wanted.some((p) => !profiles.some((q) => covers(q, time) && distanceNm(p, q) < 60));
}
