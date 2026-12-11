import type { LatLon } from "./geo";
import { sunTimes } from "./sun";

/**
 * Horario de la torre o AFIS según las notas «HR SER» del AIP (ENR 4.1), en UTC:
 * «HR SER IVNO MON-FRI 1230-FCCV SAT/SUN/HOL 1300-FCCV. HR SER VRNO MON-FRI 1130-FCCV …».
 * IVNO/VRNO es el horario de invierno/verano de Chile continental. Los festivos (HOL) no se
 * conocen aquí: se usa el horario del día de la semana.
 */
type Range = { from: string; to: string }; // «HHMM», o «SR» (salida del sol) / «SS» / «FCCV»
type Day = { ranges: Range[]; closed: boolean; onRequest: boolean };
export type Schedule = Day[]; // 0 = domingo … 6 = sábado (día UTC)

const DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
const DAY_TOKEN = /^(MON|TUE|WED|THU|FRI|SAT|SUN|HOL|DLY)([-/](MON|TUE|WED|THU|FRI|SAT|SUN|HOL))*$/;
const RANGE = /^(\d{3,4})-(\d{4}|FCCV|SS)$/;

function daysOf(token: string): number[] {
  if (token === "DLY") return [0, 1, 2, 3, 4, 5, 6];
  const parts = token.split(/([-/])/);
  const out = new Set<number>();
  for (let i = 0; i < parts.length; i += 2) {
    const d = DAYS.indexOf(parts[i]);
    if (d < 0) continue; // HOL
    out.add(d);
    // «MON-FRI»: rango; «SAT/SUN»: lista.
    if (parts[i + 1] === "-" && DAYS.includes(parts[i + 2] ?? "")) {
      const to = DAYS.indexOf(parts[i + 2]);
      for (let k = d; k !== to; k = (k + 1) % 7) out.add(k);
    }
  }
  return [...out];
}

/** Toma el tramo de las notas que corresponde a la temporada; null si no se entiende. */
export function parseSchedule(notes: string[], summer: boolean): Schedule | null {
  const text = notes.join(" ").replace(/\s+/g, " ");
  const segs = text.split(/HR SER/).map((s) => s.trim()).filter(Boolean);
  // Tramos de otros servicios (ARO/AIS/COM) no cuentan.
  const usable = segs.filter((s) => !/^ARO\/AIS\/COM/.test(s));
  const season = usable.filter((s) => (summer ? /VRNO/.test(s) : /IVNO/.test(s)));
  const seg = season[0] ?? usable.find((s) => !/IVNO|VRNO/.test(s));
  if (!seg) return null;
  const body = seg.split(/FUERA DE|FUERA HR|OTHR|Además/)[0];
  const tokens = body.replace(/[.,]/g, " ").replace(/\s*\/\s*(?=\d)/g, " ").split(" ").filter(Boolean);
  const sched: Schedule = Array.from({ length: 7 }, () => ({ ranges: [], closed: false, onRequest: false }));
  let current = [0, 1, 2, 3, 4, 5, 6];
  let fresh = true; // aún no se asignó horario al grupo de días actual
  let any = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (DAY_TOKEN.test(t)) { current = daysOf(t); fresh = true; continue; }
    const m = RANGE.exec(t);
    if (m) {
      for (const d of current) {
        if (fresh) sched[d].ranges = [];
        sched[d].ranges.push({ from: m[1].padStart(4, "0"), to: m[2] });
      }
      fresh = false;
      any = true;
      continue;
    }
    if (t === "HJ" || t === "HJ/OR") {
      // HJ: de salida a puesta del sol.
      for (const d of current) {
        if (fresh) sched[d].ranges = [];
        sched[d].ranges.push({ from: "SR", to: "SS" });
      }
      fresh = false;
      any = true;
      continue;
    }
    if (t === "WO" && tokens[i + 1] === "ATTN") { for (const d of current) sched[d].closed = true; any = true; i++; continue; }
    if (t === "O/R") { for (const d of current) sched[d].onRequest = true; any = true; continue; }
  }
  if (!any) return null;
  // Días que no aparecen (p. ej. solo «MON-FRI …»): sin servicio.
  return sched.map((d) => (d.ranges.length || d.onRequest ? d : { ...d, closed: true }));
}

/** ¿Horario de verano en Chile continental en ese momento? */
export function chileSummer(at: Date): boolean {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", timeZoneName: "shortOffset" }).format(at);
  return /GMT-3/.test(s);
}

export type ServiceStatus =
  | { kind: "h24" }
  | { kind: "open"; until: Date }
  | { kind: "closed"; opens: Date | null }
  | { kind: "request" };

function windows(sched: Schedule, dayStart: Date, p: LatLon): { start: Date; end: Date }[] {
  const day = sched[dayStart.getUTCDay()];
  if (day.closed) return [];
  return day.ranges.map((r) => {
    const at = (hhmm: string) => new Date(dayStart.getTime() + (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(2))) * 60000);
    const start = r.from === "SR" ? (sunTimes(new Date(dayStart.getTime() + 15 * 3600000), p).sunrise ?? at("1200")) : at(r.from);
    let end: Date;
    if (r.to === "FCCV" || r.to === "SS") {
      const s = sunTimes(new Date(start.getTime() + 3 * 3600000), p);
      end = (r.to === "FCCV" ? s.fccv : s.sunset) ?? at("2359");
    } else end = r.to === "2359" ? new Date(at("2359").getTime() + 60000) : at(r.to);
    if (end <= start) end = new Date(end.getTime() + 86400000);
    return { start, end };
  });
}

/** Estado del servicio ahora: abierto hasta…, cerrado (abre…), a pedido, o H24. */
export function serviceStatus(notes: string[], hr: string, p: LatLon, now = new Date()): ServiceStatus | null {
  if (/H24/.test(hr)) return { kind: "h24" };
  if (!notes.some((n) => n.startsWith("HR SER"))) return null;
  const sched = parseSchedule(notes, chileSummer(now));
  if (!sched) return null;
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  // Ventanas de ayer (las que cruzan medianoche UTC) a 7 días.
  const all: { start: Date; end: Date }[] = [];
  for (let k = -1; k <= 7; k++) all.push(...windows(sched, new Date(today.getTime() + k * 86400000), p));
  all.sort((a, b) => +a.start - +b.start);
  // Ventanas pegadas (2359 → 0000) se juntan.
  const merged: { start: Date; end: Date }[] = [];
  for (const w of all) {
    const last = merged[merged.length - 1];
    if (last && +w.start <= +last.end + 60000) last.end = new Date(Math.max(+last.end, +w.end));
    else merged.push({ ...w });
  }
  const cur = merged.find((w) => now >= w.start && now < w.end);
  if (cur) return { kind: "open", until: cur.end };
  if (sched[now.getUTCDay()].onRequest && !sched[now.getUTCDay()].ranges.length) return { kind: "request" };
  return { kind: "closed", opens: merged.find((w) => w.start > now)?.start ?? null };
}

/** Estado del aeródromo según la columna «horario de funcionamiento» de AD 3.1 («HJ», «MON-FRI BTN 1100-2000…»). */
export function aerodromeStatus(hours: string, p: LatLon, now = new Date()): ServiceStatus | null {
  if (/^H24\b/.test(hours)) return { kind: "h24" };
  const text = hours.replace(/\bBTN\s*/g, "").replace(/(\d{3,4})-\s+(\d{4}|FCCV)/g, "$1-$2").replace(/\s+ó\s.*$/, "").replace(/\b(IVNO|VRNO)\b/g, "HR SER $1");
  return serviceStatus([`HR SER ${text}`], "", p, now);
}

/** Frecuencia TIBA para usar fuera de horario, si las notas la dan. */
export function tibaFreq(notes: string[]): string | null {
  const m = /TIBA(?: FREQ| FCIA)? (\d{3}[.,]\d{1,3})/i.exec(notes.join(" "));
  return m ? m[1].replace(",", ".") : null;
}
