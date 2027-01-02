import type { NextRequest } from "next/server";
import { M_TO_FT, type LatLon } from "@/lib/geo";
import { atLevel, dirKt, openMeteoWindUrl, parseOpenMeteoWind, WIND_SOURCE, type WindProfile } from "@/lib/winds-aloft";

/**
 * Viento pronosticado en varios puntos. Con «hours» devuelve el perfil completo (todas las altitudes, para
 * esas horas de vuelo), con el que la ruta compara altitudes; sin él, el viento a una altitud («altFt»).
 * Fuente por defecto: Open-Meteo (GFS/ECMWF, gratis para uso no comercial, sin clave).
 * Si existe WINDY_POINT_FORECAST_KEY (plan Professional de Windy), se usa Windy (sin nubosidad por nivel).
 */
export type WindPoint = { dir: number; kt: number; tempC: number | null } | null;
export type WindsResponse = { source: string; time: string | null; winds: WindPoint[]; error?: string };
export type WindProfilesResponse = { source: string; profiles: WindProfile[]; error?: string };

const MS_TO_KT = 1.943844;

async function openMeteo(points: LatLon[], hour: number, hours: number): Promise<WindProfile[]> {
  const r = await fetch(openMeteoWindUrl(points, hour, hours), { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  return parseOpenMeteoWind(await r.json(), points, hour);
}

async function windy(key: string, points: LatLon[], hour: number, hours: number): Promise<WindProfile[]> {
  const levels = ["1000h", "925h", "850h", "800h", "700h", "600h", "500h", "400h"];
  const from = Date.now() + hour * 3600e3, to = from + hours * 3600e3;
  return Promise.all(points.map(async (p) => {
    const r = await fetch("https://api.windy.com/api/point-forecast/v2", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2), model: "gfs", parameters: ["wind", "gh", "temp"], levels, key }),
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok) throw new Error(`Windy ${r.status}`);
    const j = (await r.json()) as Record<string, number[] | null> & { ts: number[] };
    let a = 0;
    while (a < j.ts.length - 1 && j.ts[a + 1] <= from) a++;
    let b = a;
    while (b < j.ts.length - 1 && j.ts[b] < to) b++;
    const idx = j.ts.map((_, i) => i).slice(a, b + 1);
    return {
      lat: p.lat, lon: p.lon, times: idx.map((i) => j.ts[i]),
      lv: idx.map((i) => levels.flatMap((l) => {
        const h = j[`gh-${l}`]?.[i], u = j[`wind_u-${l}`]?.[i], v = j[`wind_v-${l}`]?.[i], t = j[`temp-${l}`]?.[i];
        return h == null || u == null || v == null ? [] : [{ hFt: h * M_TO_FT, u: u * MS_TO_KT, v: v * MS_TO_KT, t: t == null ? null : t - 273.15, cc: null }];
      }).sort((x, y) => x.hFt - y.hFt)),
    };
  }));
}

export async function POST(req: NextRequest) {
  let body: { points?: { lat: number; lon: number; altFt?: number }[]; altFt?: number; hour?: number; hours?: number };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "JSON no válido" }, { status: 400 });
  }
  const clampAlt = (v: unknown, def: number) => Math.min(30000, Math.max(0, Number(v) || def));
  const altFt = clampAlt(body.altFt, 4500);
  const points = (body.points ?? []).filter((p) => Math.abs(p?.lat) <= 90 && Math.abs(p?.lon) <= 180).slice(0, 24);
  const clampH = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.round(Number(v) || 0)));
  const hour = clampH(body.hour, 48), hours = clampH(body.hours, 24);
  const wantProfiles = body.hours != null;
  if (!points.length) return Response.json({ error: "Sin puntos" }, { status: 400 });
  const key = process.env.WINDY_POINT_FORECAST_KEY;
  const source = key ? "Windy (GFS)" : WIND_SOURCE;
  try {
    const profiles = key ? await windy(key, points, hour, hours) : await openMeteo(points, hour, hours);
    if (wantProfiles) return Response.json({ source, profiles } satisfies WindProfilesResponse);
    const winds = profiles.map((p, k): WindPoint => {
      const w = atLevel(p.lv[0] ?? [], clampAlt(points[k].altFt, altFt));
      return w ? { ...dirKt(w.u, w.v), tempC: w.t == null ? null : Math.round(w.t) } : null;
    });
    const t = profiles[0]?.times[0];
    return Response.json({ source, time: t ? `${new Date(t).toISOString().slice(0, 16)}Z` : null, winds } satisfies WindsResponse);
  } catch (e) {
    const error = e instanceof Error ? e.message : "error";
    return Response.json(wantProfiles ? { source, profiles: [], error } : { source, time: null, winds: [], error }, { status: 502 });
  }
}
