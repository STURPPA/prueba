/**
 * Viento, temperatura y nubosidad por altura a lo largo de una ruta. De una sola consulta salen todas las
 * altitudes y todas las horas del vuelo, así que comparar altitudes o cambiarlas no gasta más cupo.
 * Lo usan el servidor (/api/winds) y, si el servidor falla, el propio equipo (sin clave, directo a Open-Meteo).
 */
import { destination, bearingDeg, distanceNm, M_TO_FT, type LatLon } from "./geo";

export const WIND_LEVELS = [1000, 925, 850, 800, 700, 600, 500, 400];
export const WIND_SOURCE = "Open-Meteo (GFS/ECMWF)";
const HOUR = 3600e3;

/** u/v: hacia el este y el norte (kt). t: °C. cc: nubosidad en ese nivel (%). */
export type Aloft = { hFt: number; u: number; v: number; t: number | null; cc: number | null };
/** lv[i]: niveles a la hora times[i], de abajo hacia arriba. */
export type WindProfile = LatLon & { times: number[]; lv: Aloft[][] };
export type WindAt = { u: number; v: number; t: number | null; cc: number | null };

/** Componentes u/v desde velocidad y dirección «desde». */
export const uv = (kt: number, fromDeg: number) => {
  const r = (fromDeg * Math.PI) / 180;
  return { u: -kt * Math.sin(r), v: -kt * Math.cos(r) };
};
/** Dirección meteorológica (desde dónde sopla, °T) y velocidad. */
export const dirKt = (u: number, v: number) => ({ dir: Math.round((Math.atan2(-u, -v) * 180) / Math.PI + 360) % 360, kt: Math.round(Math.hypot(u, v)) });

/** Horas de pronóstico [hour, hour + hours] contadas desde la hora actual. */
export function openMeteoWindUrl(points: LatLon[], hour: number, hours: number): string {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  const vars = ["wind_speed", "wind_direction", "geopotential_height", "temperature", "cloud_cover"];
  url.searchParams.set("latitude", points.map((p) => p.lat.toFixed(3)).join(","));
  url.searchParams.set("longitude", points.map((p) => p.lon.toFixed(3)).join(","));
  url.searchParams.set("hourly", WIND_LEVELS.flatMap((l) => vars.map((v) => `${v}_${l}hPa`)).join(","));
  url.searchParams.set("wind_speed_unit", "kn");
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("forecast_hours", String(hour + hours + 1));
  return url.toString();
}

export function parseOpenMeteoWind(j: unknown, points: LatLon[], hour: number): WindProfile[] {
  const list = (Array.isArray(j) ? j : [j]) as { hourly: Record<string, (number | null)[]> & { time: string[] } }[];
  return list.map(({ hourly: h }, k) => {
    const times: number[] = [], lv: Aloft[][] = [];
    for (let i = hour; i < h.time.length; i++) {
      const row = WIND_LEVELS.flatMap((l) => {
        const kt = h[`wind_speed_${l}hPa`]?.[i], dir = h[`wind_direction_${l}hPa`]?.[i], m = h[`geopotential_height_${l}hPa`]?.[i];
        if (kt == null || dir == null || m == null) return [];
        const { u, v } = uv(kt, dir);
        return [{ hFt: Math.round(m * M_TO_FT), u: +u.toFixed(1), v: +v.toFixed(1), t: h[`temperature_${l}hPa`]?.[i] ?? null, cc: h[`cloud_cover_${l}hPa`]?.[i] ?? null }];
      }).sort((a, b) => a.hFt - b.hFt);
      if (!row.length) continue;
      times.push(Date.parse(`${h.time[i]}Z`));
      lv.push(row);
    }
    return { lat: points[k].lat, lon: points[k].lon, times, lv };
  }).filter((p) => p.times.length > 0);
}

const mix = (a: number | null, b: number | null, f: number) => (a == null || b == null ? null : a + (b - a) * f);
const mixAt = (a: WindAt, b: WindAt, f: number): WindAt => ({ u: a.u + (b.u - a.u) * f, v: a.v + (b.v - a.v) * f, t: mix(a.t, b.t, f), cc: mix(a.cc, b.cc, f) });

/** Interpola u/v (no dirección) entre los dos niveles que rodean la altitud; fuera de ellos, el más cercano. */
export function atLevel(s: Aloft[], altFt: number): WindAt | null {
  if (!s.length) return null;
  if (altFt <= s[0].hFt) return s[0];
  for (let i = 1; i < s.length; i++) if (altFt <= s[i].hFt) return mixAt(s[i - 1], s[i], (altFt - s[i - 1].hFt) / (s[i].hFt - s[i - 1].hFt || 1));
  return s[s.length - 1];
}

function inTime(p: WindProfile, time: number, read: (s: Aloft[]) => WindAt | null): WindAt | null {
  const n = p.times.length;
  let i = 0;
  while (i < n - 1 && p.times[i + 1] <= time) i++;
  const a = read(p.lv[i]);
  if (!a || i === n - 1 || time <= p.times[i]) return a;
  const b = read(p.lv[i + 1]);
  return b ? mixAt(a, b, (time - p.times[i]) / (p.times[i + 1] - p.times[i])) : a;
}

/** Pronóstico en un lugar, altitud y hora: los dos puntos más cercanos, ponderados por distancia. */
export function windAt(profiles: WindProfile[], pos: LatLon, altFt: number, time: number): WindAt | null {
  const near = profiles.map((p) => ({ p, d: distanceNm(p, pos) })).sort((a, b) => a.d - b.d).slice(0, 2)
    .flatMap(({ p, d }) => { const w = inTime(p, time, (s) => atLevel(s, altFt)); return w ? [{ w, d }] : []; });
  if (!near.length) return null;
  if (near.length === 1 || near[0].d + near[1].d === 0) return near[0].w;
  return mixAt(near[0].w, near[1].w, near[0].d / (near[0].d + near[1].d));
}

/** Mayor nubosidad (%) por debajo de una altitud, en el punto pronosticado más cercano. */
export function cloudBelow(profiles: WindProfile[], pos: LatLon, altFt: number, time: number): number {
  const p = profiles.reduce<WindProfile | null>((m, q) => (!m || distanceNm(q, pos) < distanceNm(m, pos) ? q : m), null);
  if (!p) return 0;
  const i = p.times.reduce((b, t, k) => (Math.abs(t - time) < Math.abs(p.times[b] - time) ? k : b), 0);
  return Math.max(0, ...p.lv[i].filter((l) => l.hFt < altFt).map((l) => l.cc ?? 0));
}

/** Puntos donde pedir el pronóstico: extremos de la ruta y cada ~40 NM (más separados si es muy larga). */
export function windPoints(route: LatLon[], max = 16): LatLon[] {
  const d = route.map((w, i) => (i ? distanceNm(route[i - 1], w) : 0));
  const total = d.reduce((s, x) => s + x, 0);
  const n = Math.min(max - 1, Math.max(1, Math.round(total / 40)));
  const out: LatLon[] = [];
  let i = 1, before = 0;
  for (let k = 0; k <= n; k++) {
    const s = (total * k) / n;
    while (i < route.length - 1 && before + d[i] < s) before += d[i++];
    const p = s - before <= 0 ? route[i - 1] : s - before >= d[i] ? route[i] : destination(route[i - 1], bearingDeg(route[i - 1], route[i]), s - before);
    out.push({ lat: p.lat, lon: p.lon });
  }
  return out;
}

/** Horas de pronóstico que hay que pedir para un vuelo de cierta duración sin viento (con holgura). */
export const hoursFor = (eetH: number) => Math.min(24, Math.ceil(eetH * 1.5) + 1);
export const departureMs = (now: number, hour: number) => now + hour * HOUR;
