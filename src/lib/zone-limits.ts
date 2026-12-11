/**
 * Límites verticales de las zonas del AIP (ENR 5.1), tal como quedan en la descripción de la capa:
 * «Límite superior: FL 90» / «Límite inferior: 3000 FT ALT».
 */
export type ZoneLimits = { upper: string; lower: string; rest: string[] };

export function zoneLimits(desc: string | undefined): ZoneLimits | null {
  if (!desc) return null;
  const lines = desc.split("\n");
  const up = lines.find((l) => l.startsWith("Límite superior: "));
  const lo = lines.find((l) => l.startsWith("Límite inferior: "));
  if (!up || !lo) return null;
  return {
    upper: up.slice(17), lower: lo.slice(17),
    rest: lines.filter((l) => l !== up && l !== lo && !l.startsWith("FIR: ") && !l.startsWith("Fuente: ")),
  };
}

/** Pies sobre el nivel del mar de un límite; null si depende del terreno (AGL) o no se entiende. */
export function limitFt(text: string, vfr: boolean): number | null {
  let s = text.toUpperCase();
  // «VFR: FL 195 · IFR: 3000 FT ALT»: el que corresponde al vuelo.
  const part = s.split("·").map((x) => x.trim()).find((x) => x.startsWith(vfr ? "VFR:" : "IFR:"));
  if (part) s = part.slice(4).trim();
  const alt = /(\d[\d .]*)\s*FT\s*(ALT|AMSL|MSL)/.exec(s);
  if (alt) return Number(alt[1].replace(/[ .]/g, ""));
  if (/AGL/.test(s)) return null;
  if (/^UNL/.test(s)) return Infinity;
  const fl = /FL\s?(\d{2,3})/.exec(s);
  if (fl) return Number(fl[1]) * 100;
  if (/^(GND|MSL|SFC)/.test(s)) return 0;
  const ft = /^(\d[\d .]*)\s*FT$/.exec(s);
  if (ft) return Number(ft[1].replace(/[ .]/g, ""));
  return null;
}

/** ¿La altitud planificada cae dentro de los límites? null si no se puede saber (AGL). */
export function altInside(l: ZoneLimits, altFt: number, vfr: boolean): boolean | null {
  const lo = limitFt(l.lower, vfr), up = limitFt(l.upper, vfr);
  if (lo == null && up == null) return null;
  if (up != null && altFt > up) return false;
  if (lo != null && altFt < lo) return false;
  if (lo == null || up == null) return null;
  return true;
}
