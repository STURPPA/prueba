import type { LatLon } from "./geo";

// Salida y puesta del sol y crepúsculo civil (sol 6° bajo el horizonte) con el algoritmo de la
// NOAA. El AIP de Chile (GEN 2.7) publica las tablas CCCM/FCCV: comienzo del crepúsculo civil
// matutino y fin del crepúsculo civil vespertino. Entre FCCV y CCCM el vuelo VFR es nocturno y
// solo se hace en las condiciones que fija la autoridad (ENR 1.2, punto 3).

const rad = Math.PI / 180;

/** Hora UTC (Date) en que el sol cruza cierta altura, para la fecha UTC dada. null = no ocurre (sol de medianoche, etc.). */
function solarEvent(day: Date, p: LatLon, altitudeDeg: number, rising: boolean): Date | null {
  const y = day.getUTCFullYear(), m = day.getUTCMonth(), d = day.getUTCDate();
  const jd = Date.UTC(y, m, d, 12) / 86400000 + 2440587.5; // día juliano al mediodía UTC
  // Iteramos dos veces para afinar la hora del evento.
  let t = 12 - p.lon / 15; // hora UTC aproximada del mediodía solar
  for (let i = 0; i < 3; i++) {
    const n = jd - 2451545 + (t - 12) / 24;
    const L = (280.46 + 0.9856474 * n) % 360;
    const g = ((357.528 + 0.9856003 * n) % 360) * rad;
    const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
    const eps = (23.439 - 0.0000004 * n) * rad;
    const dec = Math.asin(Math.sin(eps) * Math.sin(lambda));
    const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) / rad;
    let eqt = (L - ((ra + 360) % 360)); // ecuación del tiempo en grados
    if (eqt > 180) eqt -= 360;
    if (eqt < -180) eqt += 360;
    const noon = 12 - p.lon / 15 - eqt / 15;
    const cosH = (Math.sin(altitudeDeg * rad) - Math.sin(p.lat * rad) * Math.sin(dec)) / (Math.cos(p.lat * rad) * Math.cos(dec));
    if (cosH < -1 || cosH > 1) return null;
    const H = Math.acos(cosH) / rad / 15;
    t = rising ? noon - H : noon + H;
  }
  return new Date(Date.UTC(y, m, d) + t * 3600000);
}

export type SunTimes = { cccm: Date | null; sunrise: Date | null; sunset: Date | null; fccv: Date | null };

/** Horas del sol del día (fecha local del lugar aproximada por la longitud). */
export function sunTimes(when: Date, p: LatLon): SunTimes {
  // Fecha del lugar: corremos la fecha UTC según la longitud para no tomar el día equivocado.
  const local = new Date(when.getTime() + (p.lon / 15) * 3600000);
  const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  return {
    cccm: solarEvent(day, p, -6, true),
    sunrise: solarEvent(day, p, -0.833, true),
    sunset: solarEvent(day, p, -0.833, false),
    fccv: solarEvent(day, p, -6, false),
  };
}

/** ¿Es de día para VFR (entre CCCM y FCCV) en ese momento y lugar? */
export function isCivilDay(when: Date, p: LatLon): boolean | null {
  const s = sunTimes(when, p);
  if (!s.cccm || !s.fccv) return null;
  return when >= s.cccm && when <= s.fccv;
}

/** «21:18» en la hora del dispositivo. */
export const hhmm = (d: Date | null) => (d ? d.toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false }) : "—");
/** «00:18Z» */
export const hhmmZ = (d: Date | null) => (d ? `${d.toISOString().slice(11, 16)}Z` : "—");
