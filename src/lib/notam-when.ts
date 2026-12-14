// Cuándo aplica un NOTAM: «Hoy», «Mañana» u «Otro día» (con la fecha), y su horario en hora
// de Chile continental (America/Santiago, con su horario de verano) y en UTC.
// Entiende la vigencia (B/C), PERM, la fecha estimada (EST) y el horario del campo D
// (DLY 1200-1800, MON-FRI 1100-2000, 14 15 16 1000-1400, DEC 20-22 0900-1200, H24…).

export const CHILE_TZ = "America/Santiago";
const DAY = 86_400_000;

export type NotamTimes = { start: string | null; end: string | null; schedule?: string | null; endEst?: boolean };

export type NotamWhen = {
  /** hoy / mañana / otro día / ya vencido / sin fecha legible. */
  kind: "hoy" | "manana" | "otro" | "vencido" | "sin-fecha";
  /** Texto de la etiqueta: «Hoy», «Mañana», «Otro día · mié 17/12». */
  label: string;
  /** «Vigente ahora», «Desde las 14:00», «Vigente ahora · hasta las 18:00»… */
  status: string;
  /** Tramo que aplica (el de ahora o el próximo) en hora de Chile y en UTC. */
  local: string;
  utc: string;
  /** Vigencia completa (B → C) cuando el tramo es solo una parte de ella. */
  periodLocal?: string;
  periodUtc?: string;
  /** Horario del campo D tal como viene (en UTC). */
  schedule?: string;
};

// ---------- fechas ----------

/** ISO, «MM/DD/YYYY HHMM» (FAA), «YYMMDDHHMM» → ms. PERM → Infinity. */
export function notamTime(v: string | null | undefined): number {
  if (!v) return NaN;
  const s = v.trim().toUpperCase();
  if (/^PERM/.test(s)) return Infinity;
  if (/^\d{4}-\d\d-\d\dT/.test(s)) return Date.parse(s.endsWith("Z") || /[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`);
  let m = s.match(/^(\d\d)\/(\d\d)\/(\d{4})\s+(\d\d):?(\d\d)/);
  if (m) return Date.UTC(+m[3], +m[1] - 1, +m[2], +m[4], +m[5]);
  m = s.match(/^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/);
  if (m) return Date.UTC(2000 + +m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return NaN;
}

const partsFmt = new Map<string, Intl.DateTimeFormat>();
function parts(ms: number, tz: string) {
  let f = partsFmt.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
    partsFmt.set(tz, f);
  }
  const o: Record<string, string> = {};
  for (const p of f.formatToParts(ms)) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, hh: o.hour, mm: o.minute, wd: o.weekday };
}

const WD_ES: Record<string, string> = { Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb", Sun: "dom" };
const pad = (n: number) => String(n).padStart(2, "0");
/** Día calendario en una zona, como número de días (para comparar «hoy» y «mañana»). */
const dayKey = (ms: number, tz: string) => { const p = parts(ms, tz); return Date.UTC(p.y, p.mo - 1, p.d) / DAY; };
const dateStr = (ms: number, tz: string) => { const p = parts(ms, tz); return `${WD_ES[p.wd] ?? p.wd} ${pad(p.d)}/${pad(p.mo)}`; };
const timeStr = (ms: number, tz: string) => { const p = parts(ms, tz); return `${p.hh}:${p.mm}`; };

/** «14:00–18:00», o con fechas si el tramo cruza de día o no es de hoy. */
function range(a: number, b: number, tz: string, today: number, withDate: boolean, z: string) {
  if (b === Infinity) return `${withDate || dayKey(a, tz) !== today ? dateStr(a, tz) + " " : "desde las "}${timeStr(a, tz)}${z} → permanente`;
  const sameDay = dayKey(a, tz) === dayKey(b - 1, tz);
  const showA = withDate || dayKey(a, tz) !== today;
  if (sameDay) return `${showA ? dateStr(a, tz) + " " : ""}${timeStr(a, tz)}–${timeStr(b, tz) === "00:00" ? "24:00" : timeStr(b, tz)}${z}`;
  return `${showA ? dateStr(a, tz) + " " : ""}${timeStr(a, tz)}${z} → ${dateStr(b, tz)} ${timeStr(b, tz)}${z}`;
}

// ---------- campo D ----------

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const WEEKDAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
type Rule = { months: Set<number> | null; days: Set<number> | null; weekdays: Set<number> | null; times: [number, number][] };

/** Reglas del campo D, o null si trae algo que no se entiende (SR-SS, EXC…): se muestra tal cual. */
export function parseSchedule(d: string): Rule[] | null {
  const s = d.toUpperCase().replace(/\bDAILY\b/g, "DLY").replace(/[,;.]/g, " ").replace(/\s*-\s*/g, "-").trim();
  if (!s || /^H24$/.test(s)) return [];
  const rules: Rule[] = [];
  let cur: Rule = { months: null, days: null, weekdays: null, times: [] };
  let month: number | null = null;
  const flush = () => { if (cur.times.length) rules.push(cur); cur = { months: null, days: null, weekdays: null, times: [] }; };
  const add = <T,>(set: Set<T> | null, v: T) => (set ?? new Set<T>()).add(v);
  for (const t of s.split(/\s+/)) {
    let m: RegExpMatchArray | null;
    if ((m = t.match(/^(\d{4})-(\d{4})$/))) {
      const a = +m[1].slice(0, 2) * 60 + +m[1].slice(2), b = +m[2].slice(0, 2) * 60 + +m[2].slice(2);
      if (a > 1440 || b > 1440) return null;
      cur.times.push([a, b]);
      continue;
    }
    if (cur.times.length) flush(); // empieza otro grupo de días
    if (t === "DLY") continue;
    if (MONTHS.includes(t)) { month = MONTHS.indexOf(t); continue; }
    if ((m = t.match(/^(\d{1,2})$/)) && +m[1] >= 1 && +m[1] <= 31) {
      cur.days = add(cur.days, month == null ? +m[1] : month * 100 + +m[1]);
      continue;
    }
    if ((m = t.match(/^(?:([A-Z]{3})\s*)?(\d{1,2})-(?:([A-Z]{3}))?(\d{1,2})$/)) && (!m[1] || MONTHS.includes(m[1])) && (!m[3] || MONTHS.includes(m[3]))) {
      const m1: number | null = m[1] ? MONTHS.indexOf(m[1]) : month, m2: number | null = m[3] ? MONTHS.indexOf(m[3]) : m1;
      if (m1 == null || m1 === m2) {
        for (let x = +m[2]; x <= +m[4]; x++) cur.days = add(cur.days, m1 == null ? x : m1 * 100 + x);
      } else {
        for (let x = +m[2]; x <= 31; x++) cur.days = add(cur.days, m1 * 100 + x);
        for (let x = 1; x <= +m[4]; x++) cur.days = add(cur.days, m2! * 100 + x);
      }
      if (m[3]) month = m2;
      continue;
    }
    if (WEEKDAYS.includes(t)) { cur.weekdays = add(cur.weekdays, WEEKDAYS.indexOf(t)); continue; }
    if ((m = t.match(/^([A-Z]{3})-([A-Z]{3})$/)) && WEEKDAYS.includes(m[1]) && WEEKDAYS.includes(m[2])) {
      for (let x = WEEKDAYS.indexOf(m[1]); ; x = (x + 1) % 7) { cur.weekdays = add(cur.weekdays, x); if (x === WEEKDAYS.indexOf(m[2])) break; }
      continue;
    }
    return null;
  }
  flush();
  if (!rules.length) return null;
  return rules;
}

/** Tramos concretos (ms UTC) del horario dentro de la vigencia, desde ayer hasta 60 días adelante. */
function occurrences(rules: Rule[], start: number, end: number, now: number): [number, number][] {
  const from = Math.max(start, now - DAY), to = Math.min(end, now + 60 * DAY);
  const out: [number, number][] = [];
  for (let d = Math.floor(from / DAY) * DAY - DAY; d <= to; d += DAY) {
    const dt = new Date(d), mo = dt.getUTCMonth(), dd = dt.getUTCDate(), wd = dt.getUTCDay();
    for (const r of rules) {
      if (r.days && !r.days.has(dd) && !r.days.has(mo * 100 + dd)) continue;
      if (r.weekdays && !r.weekdays.has(wd)) continue;
      for (const [a, b] of r.times) {
        const s = d + a * 60_000, e = d + (b <= a ? b + 1440 : b) * 60_000;
        const cs = Math.max(s, start), ce = Math.min(e, end);
        if (ce > cs) out.push([cs, ce]);
      }
    }
  }
  return out.sort((x, y) => x[0] - y[0]);
}

// ---------- resultado ----------

export function notamWhen(n: NotamTimes, now = Date.now(), tz = CHILE_TZ): NotamWhen {
  const start = notamTime(n.start), end = notamTime(n.end);
  const s = Number.isFinite(start) ? start : -Infinity;
  const e = Number.isNaN(end) ? Infinity : end;
  const est = n.endEst || /EST/i.test(n.end ?? "") ? " (estimado)" : "";
  const schedule = n.schedule?.trim() || undefined;
  const today = dayKey(now, tz);
  if (Number.isNaN(start) && Number.isNaN(end)) {
    return { kind: "sin-fecha", label: "Sin fecha", status: "Vigencia no indicada", local: "", utc: "", schedule };
  }

  const rules = schedule ? parseSchedule(schedule) : [];
  const slots = rules && rules.length && Number.isFinite(s) ? occurrences(rules, s, e, now) : null;
  // Tramo que aplica: el que está en curso o el próximo.
  const slot: [number, number] | undefined = slots ? slots.find(([, b]) => b > now) : e > now ? [s, e] : undefined;

  const periodLocal = Number.isFinite(s) ? range(s, e, tz, today, true, "") + " hora Chile" + (e === Infinity ? "" : est) : undefined;
  const periodUtc = Number.isFinite(s) ? range(s, e, "UTC", dayKey(now, "UTC"), true, " UTC") : undefined;

  if (!slot) {
    return { kind: "vencido", label: "Vencido", status: Number.isFinite(e) ? `Terminó ${dateStr(e, tz)} ${timeStr(e, tz)}` : "Sin tramos próximos", local: periodLocal ?? "", utc: periodUtc ?? "", schedule };
  }
  const [a, b] = slot;
  const active = a <= now;
  const startDay = active ? today : dayKey(a, tz);
  const kind = startDay === today ? "hoy" : startDay === today + 1 ? "manana" : "otro";
  const label = kind === "hoy" ? "Hoy" : kind === "manana" ? "Mañana" : `Otro día · ${dateStr(a, tz)}`;

  let status: string;
  if (active) {
    status = b === Infinity ? "Vigente ahora · permanente"
      : `Vigente ahora · hasta ${dayKey(b, tz) === today ? "las " + timeStr(b, tz) : dayKey(b, tz) === today + 1 ? "mañana " + timeStr(b, tz) : dateStr(b, tz) + " " + timeStr(b, tz)}${b === e ? est : ""}`;
  } else {
    status = `Desde las ${timeStr(a, tz)} hora Chile`;
  }

  const isWhole = !slots;
  return {
    kind, label, status,
    local: range(a, b, tz, today, false, "") + (b === e && b !== Infinity ? est : ""),
    utc: range(a, b, "UTC", dayKey(now, "UTC"), dayKey(a, "UTC") !== dayKey(a, tz) || dayKey(now, "UTC") !== today, " UTC"),
    // Si el tramo es toda la vigencia, no se repite.
    periodLocal: isWhole ? undefined : periodLocal,
    periodUtc: isWhole ? undefined : periodUtc,
    schedule,
  };
}

/** Texto para el mapa: «Hoy · Vigente ahora · hasta las 18:00», luego hora Chile y UTC en líneas aparte. */
export function notamWhenText(n: NotamTimes, now = Date.now()): string {
  const w = notamWhen(n, now);
  if (w.kind === "sin-fecha") return w.status;
  return [`${w.label} · ${w.status}`, `Hora Chile: ${w.local}`, `UTC: ${w.utc}`, w.schedule ? `Horario (D): ${w.schedule} UTC` : "",
    w.periodLocal ? `Vigencia: ${w.periodLocal} / ${w.periodUtc}` : ""].filter(Boolean).join("\n");
}
