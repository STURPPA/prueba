import type { NextRequest } from "next/server";
import { fieldD, ifisUrl, isEst, parseIfis } from "@/lib/notam-ifis";

/**
 * Información aeronáutica en vivo de un aeródromo: METAR y TAF (NOAA, aviationweather.gov;
 * si el aeródromo no tiene TAF, el más cercano) y NOTAM vigentes: primero IFIS de la DGAC
 * (aipchile.dgac.gob.cl, público), y si no responde, NOTAM Search de la FAA. IFIS suele no
 * responder a servidores fuera de Chile; en ese caso el equipo del piloto lo pide directo
 * (ver src/lib/aero-client.ts).
 * Se consulta desde el servidor para evitar problemas de CORS y se guarda 5 minutos en la CDN.
 */
/** schedule: horario del campo D (en UTC), si lo trae. endEst: el fin (C) es estimado (EST). */
export type AeroNotam = { id: string; text: string; start: string | null; end: string | null; schedule?: string | null; endEst?: boolean };

export type AeroData = {
  icao: string;
  fetchedAt: string;
  metar: { raw: string; time: string | null; cat: string | null } | null;
  taf: { raw: string; time: string | null; station?: string; distNm?: number } | null;
  notams: AeroNotam[] | null;
  notamSource?: "IFIS DGAC" | "FAA";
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
  return {
    raw: str(m.rawOb) ?? "", time: when(m.reportTime ?? m.obsTime), cat: str(m.fltCat),
    lat: typeof m.lat === "number" ? m.lat : null, lon: typeof m.lon === "number" ? m.lon : null,
  };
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

/** TAF más cercano (hasta ~45 NM) para aeródromos que no emiten TAF propio. */
async function nearestTaf(lat: number, lon: number, signal: AbortSignal) {
  const d = 0.75;
  const bbox = [lat - d, lon - d, lat + d, lon + d].map((v) => v.toFixed(3)).join(",");
  const r = await fetch(`https://aviationweather.gov/api/data/taf?bbox=${bbox}&format=json`, { headers: UA, signal });
  if (r.status === 204 || !r.ok) return null;
  const rows = (await r.json()) as Row[];
  let best: { raw: string; time: string | null; station: string; distNm: number } | null = null;
  for (const t of rows) {
    if (typeof t.lat !== "number" || typeof t.lon !== "number") continue;
    const dLat = (t.lat - lat) * 60, dLon = (t.lon - lon) * 60 * Math.cos((lat * Math.PI) / 180);
    const distNm = Math.hypot(dLat, dLon);
    if (distNm <= 45 && (!best || distNm < best.distNm)) {
      best = { raw: str(t.rawTAF) ?? "", time: when(t.issueTime), station: str(t.icaoId) ?? "", distNm: Math.round(distNm) };
    }
  }
  return best;
}

// ---------- NOTAM ----------

/** NOTAM vigentes publicados por la DGAC en IFIS (página pública, sin cuenta). */
async function ifisNotams(icao: string, signal: AbortSignal): Promise<AeroNotam[]> {
  const r = await fetch(ifisUrl(icao), { headers: { ...UA, Accept: "text/html", "Accept-Language": "es-CL,es" }, signal });
  if (!r.ok) throw new Error(`IFIS ${r.status}`);
  return parseIfis(await r.text());
}

/** NOTAM Search de la FAA (incluye NOTAM internacionales). */
async function faaSearchNotams(icao: string, signal: AbortSignal): Promise<AeroNotam[]> {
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
  if (!r.ok) throw new Error(`FAA ${r.status}`);
  const j = (await r.json().catch(() => { throw new Error("FAA respuesta no válida"); })) as { notamList?: Row[] };
  if (!Array.isArray(j.notamList)) throw new Error("FAA sin lista");
  return (j.notamList ?? []).slice(0, 60).map((n) => ({
    id: str(n.notamNumber) ?? "",
    text: str(n.icaoMessage) ?? str(n.traditionalMessage) ?? "",
    start: str(n.startDate),
    end: str(n.endDate),
    schedule: fieldD(str(n.icaoMessage) ?? undefined),
    endEst: isEst(str(n.icaoMessage) ?? undefined) || /EST/i.test(str(n.endDate) ?? ""),
  })).filter((n) => n.text);
}

/** Cada fuente con su propio plazo, para que una caída no deje sin tiempo a la siguiente. */
async function notams(icao: string): Promise<{ list: AeroNotam[]; source: "IFIS DGAC" | "FAA" }> {
  const fails: string[] = [];
  const msg = (e: unknown) => (e instanceof Error ? (e.name === "AbortError" ? "sin respuesta" : e.message) : "error");
  if (icao.startsWith("SC")) {
    try { return { list: await withTimeout((s) => ifisNotams(icao, s), 6000), source: "IFIS DGAC" }; } catch (e) { fails.push(`IFIS: ${msg(e)}`); }
  }
  try { return { list: await withTimeout((s) => faaSearchNotams(icao, s), 6000), source: "FAA" }; } catch (e) { fails.push(`FAA: ${msg(e)}`); }
  console.warn(`[notam] ${icao} sin fuente: ${fails.join("; ")}`);
  throw new Error(fails.join("; "));
}

export async function GET(req: NextRequest, ctx: RouteContext<"/api/aero/[icao]">) {
  const { icao: raw } = await ctx.params;
  const icao = raw.toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(icao)) return Response.json({ error: "OACI no válido" }, { status: 400 });
  const errors: string[] = [];
  const settle = async <T,>(label: string, f: (s: AbortSignal) => Promise<T>, ms = 9000): Promise<T | null> => {
    try {
      return await withTimeout(f, ms);
    } catch (e) {
      errors.push(`${label}: ${e instanceof Error ? e.message : "error"}`);
      return null;
    }
  };
  const [m, t, n] = await Promise.all([
    settle("METAR", (s) => metar(icao, s)),
    settle("TAF", (s) => taf(icao, s)),
    settle("NOTAM", () => notams(icao), 14000),
  ]);
  // Sin TAF propio: el más cercano.
  let tafOut: AeroData["taf"] = t;
  if (!t) {
    const qLat = Number(req.nextUrl.searchParams.get("lat")), qLon = Number(req.nextUrl.searchParams.get("lon"));
    const lat = Number.isFinite(qLat) && req.nextUrl.searchParams.has("lat") ? qLat : m?.lat ?? null;
    const lon = Number.isFinite(qLon) && req.nextUrl.searchParams.has("lon") ? qLon : m?.lon ?? null;
    if (lat != null && lon != null) tafOut = await settle("TAF", (s) => nearestTaf(lat, lon, s));
  }
  const metarOut = m ? { raw: m.raw, time: m.time, cat: m.cat } : null;
  const data: AeroData = {
    icao, fetchedAt: new Date().toISOString(), metar: metarOut, taf: tafOut,
    notams: n?.list ?? null, notamSource: n?.source, errors,
  };
  return Response.json(data, {
    headers: { "Cache-Control": errors.length ? "no-store" : "public, s-maxage=300, stale-while-revalidate=600" },
  });
}
