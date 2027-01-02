import { GAMET_FILE, parseGametFile, type Gamet } from "@/lib/gamet";

/** GAMET vigentes y recientes de las FIR chilenas, del archivo público de MeteoChile. */
export type GametResponse = { gamets: Gamet[] | null; error?: string };

export async function GET() {
  try {
    const r = await fetch(GAMET_FILE, { headers: { "User-Agent": "FlyWithFer/1.0" }, cache: "no-store", signal: AbortSignal.timeout(7000) });
    if (!r.ok) throw new Error(`MeteoChile ${r.status}`);
    const gamets = parseGametFile(await r.text(), Date.now());
    if (!gamets.length) throw new Error("MeteoChile sin GAMET");
    return Response.json({ gamets } satisfies GametResponse, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=300" } });
  } catch (e) {
    const error = e instanceof Error ? e.message : "error";
    console.warn(`[gamet] ${error}`);
    return Response.json({ gamets: null, error } satisfies GametResponse, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
