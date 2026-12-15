// NOTAM de IFIS (DGAC, aipchile.dgac.gob.cl): dirección y lectura de la página.
// Se usa en el servidor y también en el equipo del piloto, porque IFIS no responde
// a servidores fuera de Chile (Vercel está en EE.UU./Brasil) pero sí a un celular en Chile.
import type { AeroNotam } from "@/app/api/aero/[icao]/route";

export const ifisUrl = (icao: string) => `https://aipchile.dgac.gob.cl/notam?designador=${icao}&nop=100`;

/** Campo D) (horario) de un NOTAM en formato OACI. */
export const fieldD = (s: string | undefined) => s?.match(/\bD\)\s*([\s\S]*?)\s*(?=\bE\))/)?.[1].replace(/\s+/g, " ").trim() || null;
export const isEst = (s: string | undefined) => !!s && /\bC\)\s*\d{10}\s*EST\b|T.rmino validez\s*:?[^\n]*\bEST\b/i.test(s);

export const decodeHtml = (s: string) => s
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr|h\d)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/&([a-z])acute;/gi, "$1").replace(/&ntilde;/gi, "ñ");

/** «03/12/26 20:55» (UTC) → ISO. */
function dgacDate(s: string | undefined): string | null {
  const m = s?.match(/(\d\d)\/(\d\d)\/(\d\d)\s+(\d\d):(\d\d)/);
  return m ? `20${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00Z` : s?.trim() || null;
}

/** Lee la página de IFIS. Lanza un error si no parece la página de NOTAM. */
export function parseIfis(html: string): AeroNotam[] {
  const text = decodeHtml(html).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n");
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
