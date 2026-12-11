import type { NextRequest } from "next/server";

/**
 * Viento pronosticado para varios puntos (centro de cada tramo de la ruta), cada uno a su altitud
 * (la del tramo, o la general «altFt» si el punto no trae una).
 * Fuente por defecto: Open-Meteo (GFS/ECMWF, gratis para uso no comercial, sin clave).
 * Si existe WINDY_POINT_FORECAST_KEY (plan Professional de Windy), se usa Windy.
 * Interpola entre niveles de presión según la altura geopotencial de cada nivel.
 */
export type WindPoint = { dir: number; kt: number; tempC: number | null } | null;
export type WindsResponse = { source: string; time: string | null; winds: WindPoint[]; error?: string };

const LEVELS = [1000, 925, 850, 700, 600, 500, 400];
const FT_PER_M = 3.28084;
const MS_TO_KT = 1.943844;

type Sample = { hFt: number; u: number; v: number; t: number | null };

/** Interpola u/v (no dirección) entre los dos niveles que rodean la altitud pedida. */
function interpolate(samples: Sample[], altFt: number): WindPoint {
  const s = samples.filter((x) => Number.isFinite(x.hFt) && Number.isFinite(x.u) && Number.isFinite(x.v)).sort((a, b) => a.hFt - b.hFt);
  if (!s.length) return null;
  let lo = s[0], hi = s[s.length - 1];
  for (let i = 0; i < s.length - 1; i++) if (altFt >= s[i].hFt && altFt <= s[i + 1].hFt) { lo = s[i]; hi = s[i + 1]; break; }
  if (altFt < s[0].hFt) hi = lo;
  if (altFt > s[s.length - 1].hFt) lo = hi;
  const f = hi.hFt === lo.hFt ? 0 : (altFt - lo.hFt) / (hi.hFt - lo.hFt);
  const u = lo.u + (hi.u - lo.u) * f, v = lo.v + (hi.v - lo.v) * f;
  const t = lo.t != null && hi.t != null ? lo.t + (hi.t - lo.t) * f : null;
  const kt = Math.hypot(u, v);
  // Dirección meteorológica: desde dónde sopla, en grados verdaderos.
  const dir = (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360;
  return { dir: Math.round(dir), kt: Math.round(kt), tempC: t == null ? null : Math.round(t) };
}

/** Componentes u/v (hacia el este / norte) desde velocidad y dirección «desde». */
const uv = (kt: number, fromDeg: number) => {
  const r = (fromDeg * Math.PI) / 180;
  return { u: -kt * Math.sin(r), v: -kt * Math.cos(r) };
};

type Pt = { lat: number; lon: number; altFt: number };

async function openMeteo(points: Pt[], hour: number) {
  const vars = LEVELS.flatMap((l) => [`wind_speed_${l}hPa`, `wind_direction_${l}hPa`, `geopotential_height_${l}hPa`, `temperature_${l}hPa`]);
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", points.map((p) => p.lat.toFixed(3)).join(","));
  url.searchParams.set("longitude", points.map((p) => p.lon.toFixed(3)).join(","));
  url.searchParams.set("hourly", vars.join(","));
  url.searchParams.set("wind_speed_unit", "kn");
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("forecast_hours", String(hour + 1));
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  const list = (Array.isArray(j) ? j : [j]) as { hourly: Record<string, (number | null)[]> & { time: string[] } }[];
  const time = list[0]?.hourly?.time?.[hour] ?? null;
  const winds = list.map(({ hourly: h }, k) =>
    interpolate(LEVELS.map((l) => {
      const kt = h[`wind_speed_${l}hPa`]?.[hour], dir = h[`wind_direction_${l}hPa`]?.[hour];
      const { u, v } = kt != null && dir != null ? uv(kt, dir) : { u: NaN, v: NaN };
      return { hFt: (h[`geopotential_height_${l}hPa`]?.[hour] ?? NaN) * FT_PER_M, u, v, t: h[`temperature_${l}hPa`]?.[hour] ?? null };
    }), points[k].altFt));
  return { source: "Open-Meteo (GFS/ECMWF)", time: time ? `${time}Z` : null, winds };
}

async function windy(key: string, points: Pt[], hour: number) {
  const levels = ["1000h", "925h", "850h", "700h", "600h", "500h", "400h"];
  const target = Date.now() + hour * 3600e3;
  let time: string | null = null;
  const winds = await Promise.all(points.map(async (p) => {
    const r = await fetch("https://api.windy.com/api/point-forecast/v2", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2), model: "gfs", parameters: ["wind", "gh", "temp"], levels, key }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Windy ${r.status}`);
    const j = (await r.json()) as Record<string, number[] | null> & { ts: number[] };
    let i = 0;
    while (i < j.ts.length - 1 && j.ts[i + 1] <= target) i++;
    time ??= new Date(j.ts[i]).toISOString().slice(0, 16) + "Z";
    return interpolate(levels.map((l) => ({
      hFt: (j[`gh-${l}`]?.[i] ?? NaN) * FT_PER_M,
      u: (j[`wind_u-${l}`]?.[i] ?? NaN) * MS_TO_KT,
      v: (j[`wind_v-${l}`]?.[i] ?? NaN) * MS_TO_KT,
      t: j[`temp-${l}`]?.[i] != null ? j[`temp-${l}`]![i] - 273.15 : null,
    })), p.altFt);
  }));
  return { source: "Windy (GFS)", time, winds };
}

export async function POST(req: NextRequest) {
  let body: { points?: { lat: number; lon: number; altFt?: number }[]; altFt?: number; hour?: number };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "JSON no válido" }, { status: 400 });
  }
  const clampAlt = (v: unknown, def: number) => Math.min(30000, Math.max(0, Number(v) || def));
  const altFt = clampAlt(body.altFt, 4500);
  const points: Pt[] = (body.points ?? [])
    .filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon))
    .slice(0, 40)
    .map((p) => ({ lat: p.lat, lon: p.lon, altFt: clampAlt(p.altFt, altFt) }));
  const hour = Math.min(48, Math.max(0, Math.round(Number(body.hour) || 0)));
  if (!points.length) return Response.json({ error: "Sin puntos" }, { status: 400 });
  const key = process.env.WINDY_POINT_FORECAST_KEY;
  try {
    const data: WindsResponse = key ? await windy(key, points, hour) : await openMeteo(points, hour);
    return Response.json(data);
  } catch (e) {
    return Response.json({ source: key ? "Windy" : "Open-Meteo", time: null, winds: [], error: e instanceof Error ? e.message : "error" } satisfies WindsResponse, { status: 502 });
  }
}
