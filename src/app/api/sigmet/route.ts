import { parseSigmets, type Sigmet } from "@/lib/sigmet";

/** SIGMET vigentes de Chile y Argentina, vía NOAA (aviationweather.gov): MeteoChile los emite y la red OACI los reparte. */
export type SigmetResponse = { sigmets: Sigmet[] | null; error?: string };

export async function GET() {
  try {
    const r = await fetch("https://aviationweather.gov/api/data/isigmet?format=json", { headers: { "User-Agent": "FlyWithFer/1.0" }, cache: "no-store", signal: AbortSignal.timeout(9000) });
    if (r.status !== 204 && !r.ok) throw new Error(`SIGMET ${r.status}`);
    const sigmets = r.status === 204 ? [] : parseSigmets(await r.json());
    return Response.json({ sigmets } satisfies SigmetResponse, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=300" } });
  } catch (e) {
    return Response.json({ sigmets: null, error: e instanceof Error ? e.message : "error" } satisfies SigmetResponse, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
