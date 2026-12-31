import type { NextRequest } from "next/server";
import { openMeteoUrl, parseOpenMeteo, type AltProfile } from "@/lib/altimetry";

/**
 * Altura real (geopotencial) de cada nivel de presión, por hora, en varios puntos. Con eso el equipo
 * del piloto estima qué marca un altímetro a partir de la altitud del GPS (ver src/lib/altimetry.ts).
 * Fuente: Open-Meteo (GFS/ECMWF), igual que el viento.
 */
export type AltimetryResponse = { source: string; profiles: AltProfile[]; error?: string };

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
  try {
    const r = await fetch(openMeteoUrl(points), { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
    const profiles = parseOpenMeteo(await r.json(), points);
    return Response.json({ source: "Open-Meteo (GFS/ECMWF)", profiles } satisfies AltimetryResponse);
  } catch (e) {
    return Response.json({ source: "Open-Meteo", profiles: [], error: e instanceof Error ? e.message : "error" } satisfies AltimetryResponse, { status: 502 });
  }
}
