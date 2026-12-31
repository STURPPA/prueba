import type { NextRequest } from "next/server";
import { LEVELS_HPA, type AltProfile } from "@/lib/altimetry";

/**
 * Altura real (geopotencial) de cada nivel de presión, por hora, en varios puntos. Con eso el equipo
 * del piloto estima qué marca un altímetro a partir de la altitud del GPS (ver src/lib/altimetry.ts).
 * Fuente: Open-Meteo (GFS/ECMWF), igual que el viento.
 */
export type AltimetryResponse = { source: string; profiles: AltProfile[]; error?: string };

const FT_PER_M = 3.28084;
const HOURS = 13;

export async function POST(req: NextRequest) {
  let body: { points?: { lat: number; lon: number }[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "JSON no válido" }, { status: 400 });
  }
  const points = (Array.isArray(body?.points) ? body.points : [])
    .filter((p) => Math.abs(p?.lat) <= 90 && Math.abs(p?.lon) <= 180)
    .slice(0, 24);
  if (!points.length) return Response.json({ error: "Sin puntos" }, { status: 400 });
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", points.map((p) => p.lat.toFixed(3)).join(","));
  url.searchParams.set("longitude", points.map((p) => p.lon.toFixed(3)).join(","));
  url.searchParams.set("hourly", LEVELS_HPA.map((l) => `geopotential_height_${l}hPa`).join(","));
  url.searchParams.set("timezone", "GMT");
  url.searchParams.set("forecast_hours", String(HOURS));
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
    const j = await r.json();
    const list = (Array.isArray(j) ? j : [j]) as { hourly: Record<string, (number | null)[]> & { time: string[] } }[];
    const profiles = list.map(({ hourly: h }, k): AltProfile => ({
      lat: points[k].lat,
      lon: points[k].lon,
      start: Date.parse(`${h.time[0]}Z`),
      hFt: h.time.map((_, i) => LEVELS_HPA.map((l) => {
        const m = h[`geopotential_height_${l}hPa`]?.[i];
        return m == null ? null : Math.round(m * FT_PER_M);
      })),
    }));
    return Response.json({ source: "Open-Meteo (GFS/ECMWF)", profiles } satisfies AltimetryResponse);
  } catch (e) {
    return Response.json({ source: "Open-Meteo", profiles: [], error: e instanceof Error ? e.message : "error" } satisfies AltimetryResponse, { status: 502 });
  }
}
