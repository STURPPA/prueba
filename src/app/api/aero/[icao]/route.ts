import type { NextRequest } from "next/server";

/**
 * Información aeronáutica en vivo de un aeródromo: METAR y TAF (NOAA, aviationweather.gov)
 * y NOTAM (búsqueda pública de NOTAM de la FAA, que incluye los NOTAM internacionales).
 * Se consulta desde el servidor para evitar problemas de CORS y se guarda 5 minutos en la CDN.
 */
export type AeroNotam = { id: string; text: string; start: string | null; end: string | null };
export type AeroData = {
  icao: string;
  fetchedAt: string;
  metar: { raw: string; time: string | null; cat: string | null } | null;
  taf: { raw: string; time: string | null } | null;
  notams: AeroNotam[] | null;
  errors: string[];
};

const UA = { "User-Agent": "Rumbo/1.0 (navegacion VFR)" };

async function withTimeout<T>(p: (signal: AbortSignal) => Promise<T>, ms = 9000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await p(ctl.signal);
  } finally {
    clearTimeout(t);
  }
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const when = (v: unknown) => (typeof v === "number" ? new Date(v * 1000).toISOString() : str(v));

async function metar(icao: string, signal: AbortSignal) {
  const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${icao}&format=json&hours=3`, { headers: UA, signal });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`METAR ${r.status}`);
  const rows = (await r.json()) as Row[];
  const m = rows[0];
  if (!m) return null;
  return { raw: str(m.rawOb) ?? "", time: when(m.reportTime ?? m.obsTime), cat: str(m.fltCat) };
}

async function taf(icao: string, signal: AbortSignal) {
  const r = await fetch(`https://aviationweather.gov/api/data/taf?ids=${icao}&format=json`, { headers: UA, signal });
  if (r.status === 204) return null;
  if (!r.ok) throw new Error(`TAF ${r.status}`);
  const rows = (await r.json()) as Row[];
  const t = rows[0];
  if (!t) return null;
  return { raw: str(t.rawTAF) ?? "", time: when(t.issueTime) };
}

async function notams(icao: string, signal: AbortSignal): Promise<AeroNotam[]> {
  const body = new URLSearchParams({
    searchType: "0", designatorsForLocation: icao, designatorForAccountable: "", latDegrees: "", latMinutes: "0", latSeconds: "0",
    longDegrees: "", longMinutes: "0", longSeconds: "0", radius: "10", sortColumns: "5 false", sortDirection: "true",
    designatorForNotamNumberSearch: "", notamNumber: "", radiusSearchOnDesignator: "false", radiusSearchDesignator: "",
    latitudeDirection: "N", longitudeDirection: "W", freeFormText: "", flightPathText: "", flightPathDivertAirfields: "",
    flightPathBuffer: "4", flightPathIncludeNavaids: "true", flightPathIncludeArtcc: "false", flightPathIncludeTfr: "true",
    flightPathIncludeRegulatory: "false", flightPathResultsType: "All NOTAMs", archiveDate: "", archiveDesignator: "",
    offset: "0", notamsOnly: "false", filters: "", minRunwayLength: "", minRunwayWidth: "", runwaySurfaceTypes: "",
    predefinedAbraka: "", predefinedDabra: "", flightPathAddlBuffer: "", recaptchaToken: "",
  });
  const r = await fetch("https://notams.aim.faa.gov/notamSearch/search", {
    method: "POST",
    headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" },
    body,
    signal,
  });
  if (!r.ok) throw new Error(`NOTAM ${r.status}`);
  const j = (await r.json()) as { notamList?: Row[] };
  return (j.notamList ?? []).slice(0, 60).map((n) => ({
    id: str(n.notamNumber) ?? "",
    text: str(n.icaoMessage) ?? str(n.traditionalMessage) ?? "",
    start: str(n.startDate),
    end: str(n.endDate),
  })).filter((n) => n.text);
}

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/aero/[icao]">) {
  const { icao: raw } = await ctx.params;
  const icao = raw.toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(icao)) return Response.json({ error: "OACI no válido" }, { status: 400 });
  const errors: string[] = [];
  const settle = async <T,>(label: string, f: (s: AbortSignal) => Promise<T>): Promise<T | null> => {
    try {
      return await withTimeout(f);
    } catch (e) {
      errors.push(`${label}: ${e instanceof Error ? e.message : "error"}`);
      return null;
    }
  };
  const [m, t, n] = await Promise.all([
    settle("METAR", (s) => metar(icao, s)),
    settle("TAF", (s) => taf(icao, s)),
    settle("NOTAM", (s) => notams(icao, s)),
  ]);
  const data: AeroData = { icao, fetchedAt: new Date().toISOString(), metar: m, taf: t, notams: n, errors };
  return Response.json(data, {
    headers: { "Cache-Control": errors.length ? "no-store" : "public, s-maxage=300, stale-while-revalidate=600" },
  });
}
