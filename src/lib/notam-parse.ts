// Lee de los NOTAM qué calles de rodaje y pistas están cerradas o con restricciones,
// para marcarlas en el mapa. Entiende el formato OACI en inglés y textos en español.
import type { AeroNotam } from "@/app/api/aero/[icao]/route";

export type Severity = "closed" | "limited";
export type Affected = { kind: "twy" | "rwy"; ref: string; severity: Severity; partial: boolean; notam: AeroNotam };

const CLOSED = /\b(CLSD|CLOSED|CERRAD[OA]S?|NO DISPONIBLES?|NOT AVBL|U\/S PARA (EL )?USO)\b/;
const LIMITED = /\b(WIP|WORK IN PROGRESS|TRABAJOS?|OBST|OBSTACULOS?|LTD|LIMITED|RESTRINGID[OA]S?|CTN|CAUTION|PRECAUCION|MAX\s+(WINGSPAN|WEIGHT)|ENVERGADURA|SOLO|ONLY|U\/S|INOP|FUERA DE SERVICIO|DESNIVEL|BIRD|AVES)\b/;
const EQUIPMENT = /\b(ILS|LOC|GP|GS|PAPI|VASIS?|REIL|ALS|LGT|LIGHTS?|LIGHTING|BALIZAS?|LUCES|DME|VOR|NDB|RVR|WDI|ANEMOMETRO)\b/;
const PARTIAL = /\b(BTN|BETWEEN|ENTRE|FM|FROM|DESDE|PARTE|PORTION|SECT(OR)?|PORCION|TRAMO|PARTIAL)\b/;

/** «A, B AND C» / «A Y B» / «A1-A3» → ["A","B","C"] */
function refList(s: string): string[] {
  return s
    .split(/\s*(?:,|\bAND\b|\bY\b|\bE\b|\/(?![LRC]?\d)|\s)\s*/)
    .map((x) => x.replace(/[^A-Z0-9]/g, ""))
    .filter((x) => /^[A-Z]{1,2}\d{0,2}$/.test(x) && !["TWY", "RWY", "CLSD", "AND", "BTN", "FM", "TO", "DUE", "WIP", "DE", "LA", "EL", "LAS", "LOS"].includes(x));
}

const rwyNorm = (r: string) => r.replace(/\s+/g, "").replace(/^0(\d)/, "$1");

/** Normaliza el número de pista para compararlo con el «ref» del mapa (p. ej. «17L/35R»). */
export function rwyMatches(osmRef: string, notamRef: string): boolean {
  const ends = osmRef.split("/").map(rwyNorm);
  return notamRef.split("/").map(rwyNorm).some((e) => ends.includes(e));
}

function isActive(n: AeroNotam, now: number) {
  const t = (v: string | null) => (v && /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : NaN);
  const s = t(n.start), e = t(n.end);
  return !(s > now) && !(e < now);
}

export function affectedFromNotams(list: AeroNotam[], now = Date.now()): Affected[] {
  const out: Affected[] = [];
  for (const n of list) {
    if (!isActive(n, now)) continue;
    const text = ` ${n.text.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "")} `;
    const severity: Severity | null = CLOSED.test(text) ? "closed" : LIMITED.test(text) ? "limited" : null;
    if (!severity) continue;
    const partial = PARTIAL.test(text);

    // Pistas: «RWY 17L/35R», «PISTA 11/29», «RWY 01»
    const num = "(?:[12]\\d|3[0-6]|0?[1-9])[LRC]?";
    const rwyRe = new RegExp(`\\b(?:RWY|PISTA|THR)\\s+(${num}(?:\\s*\\/\\s*${num})?)(?![\\dA-Z])`, "g");
    const rwys = [...text.matchAll(rwyRe)].map((m) => m[1].replace(/\s+/g, ""));
    // Una pista se marca cerrada solo si la frase la cierra a ella, no a un rodaje que la cruza.
    const twyMention = /\b(TWY|TWYS|TAXIWAY|RODAJES?|CALLES? DE RODAJE)\b/.test(text);
    // Solo equipos (ILS, luces, PAPI…) fuera de servicio: no cambia la pista en sí.
    const equipmentOnly = severity === "limited" && EQUIPMENT.test(text) && !/\b(CTN|CAUTION|PRECAUCION|WIP|TRABAJOS?|OBST|DESNIVEL|BIRD|AVES|LTD|LIMITED|RESTRINGID[OA])\b/.test(text);
    for (const r of equipmentOnly ? [] : new Set(rwys)) {
      const rwyClosed = new RegExp(`(RWY|PISTA)\\s+${r.replace("/", "\\s*/\\s*")}\\s+(CLSD|CLOSED|CERRADA)`).test(text);
      const sev: Severity = rwyClosed || (severity === "closed" && !twyMention) ? "closed" : "limited";
      if (twyMention && !rwyClosed && severity === "closed") continue; // p. ej. «TWY B BTN RWY 17L AND ... CLSD»
      out.push({ kind: "rwy", ref: r, severity: sev, partial: partial && !rwyClosed, notam: n });
    }

    // Rodajes: «TWY A, B AND C CLSD», «TWY K BTN TWY B AND TWY C», «CALLE DE RODAJE A CERRADA»
    const twyRe = /\b(?:TWYS?|TAXIWAYS?|RODAJES?|CALLES? DE RODAJE)\s+([A-Z]{1,2}\d{0,2}(?:\s*(?:,|AND|Y|\/)\s*[A-Z]{1,2}\d{0,2})*)/g;
    const seen = new Set<string>();
    for (const m of text.matchAll(twyRe)) {
      // Lo que sigue a BTN/ENTRE son los límites del tramo, no rodajes afectados.
      const before = text.slice(Math.max(0, m.index! - 12), m.index!);
      const isBound = /\b(BTN|BETWEEN|ENTRE|AND|Y|FM|TO|HASTA|DESDE)\s*$/.test(before);
      for (const ref of refList(m[1])) {
        if (seen.has(ref)) continue;
        seen.add(ref);
        if (isBound && seen.size > 1) continue;
        out.push({ kind: "twy", ref, severity, partial, notam: n });
      }
    }
  }
  // La marca más grave por elemento.
  const best = new Map<string, Affected>();
  for (const a of out) {
    const k = `${a.kind}:${a.ref}`;
    const prev = best.get(k);
    if (!prev || (prev.severity === "limited" && a.severity === "closed")) best.set(k, a);
  }
  return [...best.values()];
}
