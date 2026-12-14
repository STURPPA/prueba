import type { NextRequest } from "next/server";

/**
 * Información aeronáutica en vivo de un aeródromo: METAR y TAF (NOAA, aviationweather.gov;
 * si el aeródromo no tiene TAF, el más cercano) y NOTAM vigentes: primero IFIS de la DGAC
 * (aipchile.dgac.gob.cl, público), y si no responde, la FAA (DINS y NOTAM Search).
 * Se consulta desde el servidor para evitar problemas de CORS y se guarda 5 minutos en la CDN.
 */
/** schedule: horario del campo D (en UTC), si lo trae. endEst: el fin (C) es estimado (EST). */
export type AeroNotam = { id: string; text: string; start: string | null; end: string | null; schedule?: string | null; endEst?: boolean };

/** Campo D) (horario) de un NOTAM en formato OACI. */
const fieldD = (s: string | undefined) => s?.match(/\bD\)\s*([\s\S]*?)\s*(?=\bE\))/)?.[1].replace(/\s+/g, " ").trim() || null;
const isEst = (s: string | undefined) => !!s && /\bC\)\s*\d{10}\s*EST\b|T.rmino validez\s*:?[^\n]*\bEST\b/i.test(s);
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

const decode = (s: string) => s
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&([a-z])acute;/gi, "$1").replace(/&ntilde;/gi, "ñ");

/** «03/12/26 20:55» (UTC) → ISO. */
function dgacDate(s: string | undefined): string | null {
  const m = s?.match(/(\d\d)\/(\d\d)\/(\d\d)\s+(\d\d):(\d\d)/);
  return m ? `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00Z` : s?.trim() || null;
}

/** NOTAM vigentes publicados por la DGAC en IFIS (página pública, sin cuenta). */
async function ifisNotams(icao: string, signal: AbortSignal): Promise<AeroNotam[]> {
  const r = await fetch(`https://aipchile.dgac.gob.cl/notam?designador=${icao}&nop=100`, {
    headers: { ...UA, Accept: "text/html", "Accept-Language": "es-CL,es" }, signal,
  });
  if (!r.ok) throw new Error(`IFIS ${r.status}`);
  const text = decode(await r.text()).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n");
  if (!/NOTAM/i.test(text)) throw new Error("IFIS sin datos");
  const idRe = /\b([A-Z]\d{4}\/\d{2})\s+NOTAM([NRC])(?:\s+([A-Z]\d{4}\/\d{2}))?/g;
  const marks = [...text.matchAll(idRe)];
  const out = new Map<string, AeroNotam>();
  marks.forEach((m, i) => {
    const chunk = text.slice(m.index!, i + 1 < marks.length ? marks[i + 1].index : undefined);
    const e = chunk.match(/\bE\)\s*([\s\S]*?)(?=\s(?:F\)|G\)|-?\s*Fecha|-?\s*Tipo\b|-?\s*Comienzo|Se encontraron)|$)/);
    const body = (e?.[1] ?? chunk.slice(m[0].length, m[0].length + 400)).trim().replace(/\s*\n\s*/g, " ");
    const start = dgacDate(chunk.match(/Comienzo validez\s*:?\s*([^\n-]+)/i)?.[1]);
    const end = dgacDate(chunk.match(/T.rmino validez\s*:?\s*([^\n-]+)/i)?.[1]);
    const id = m[1];
    if (body && !out.has(id)) out.set(id, { id: m[3] ? `${id} (reemplaza ${m[3]})` : id, text: body, start, end, schedule: fieldD(chunk), endEst: isEst(chunk) });
  });
  if (!out.size && !/0 resultados|No se encontraron/i.test(text)) throw new Error("IFIS formato desconocido");
  return [...out.values()];
}

/** Respaldo: Defense Internet NOTAM Service de la FAA (incluye NOTAM internacionales). */
async function dinsNotams(icao: string, signal: AbortSignal): Promise<AeroNotam[]> {
  const url = `https://www.notams.faa.gov/dinsQueryWeb/queryRetrievalMapAction.do?reportType=Raw&retrieveLocId=${icao}&actionType=notamRetrievalByICAOs&submit=View+NOTAMs`;
  const r = await fetch(url, { headers: UA, signal });
  if (!r.ok) throw new Error(`DINS ${r.status}`);
  const html = await r.text();
  const blocks = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)].map((m) => decode(m[1]).trim()).filter(Boolean);
  if (!blocks.length && !/No active NOTAMs|NOTAMs retrieved/i.test(html)) throw new Error("DINS sin datos");
  return blocks.map((b) => {
    const id = b.match(/\b([A-Z]\d{4}\/\d{2})\b/)?.[1] ?? "";
    const e = b.match(/\bE\)\s*([\s\S]*?)(?=\s(?:F\)|G\)|CREATED:|SOURCE:)|$)/);
    const start = b.match(/\bB\)\s*(\d{10})/)?.[1], end = b.match(/\bC\)\s*(\d{10}|PERM)/)?.[1];
    const iso = (v?: string) => v && /^\d{10}$/.test(v) ? `20${v.slice(0, 2)}-${v.slice(2, 4)}-${v.slice(4, 6)}T${v.slice(6, 8)}:${v.slice(8, 10)}:00Z` : v ?? null;
    return { id, text: (e?.[1] ?? b).trim().replace(/\s*\n\s*/g, " "), start: iso(start), end: iso(end), schedule: fieldD(b), endEst: isEst(b) };
  });
}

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
  if (!r.ok) throw new Error(`NOTAM ${r.status}`);
  const j = (await r.json()) as { notamList?: Row[] };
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
  if (icao.startsWith("SC")) {
    try { return { list: await withTimeout((s) => ifisNotams(icao, s), 8000), source: "IFIS DGAC" }; } catch { /* respaldo FAA */ }
  }
  try { return { list: await withTimeout((s) => dinsNotams(icao, s), 6000), source: "FAA" }; } catch { /* siguiente */ }
  return { list: await withTimeout((s) => faaSearchNotams(icao, s), 5000), source: "FAA" };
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
    settle("NOTAM", () => notams(icao), 20000),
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
