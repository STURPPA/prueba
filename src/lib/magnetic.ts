import { magvar } from "magvar";
import { norm360, type LatLon } from "./geo";

// Declinación magnética con el Modelo Magnético Mundial WMM2025 (válido 2025–2030), calculada en
// el dispositivo, sin conexión. Coincide con la «MAG VAR» de los AD 2.2 del AIP de Chile corregida
// por el cambio anual (p. ej. SCCI 12,9° E en 2022 → 12,4° E a fines de 2026).

const cache = new Map<string, number>();

/** Declinación en grados: positiva = este (el norte magnético está al este del verdadero). */
export function magVar(p: LatLon): number {
  // Celdas de 0,25°: la declinación cambia muy poco en ~15 NM y así se calcula una vez.
  const k = `${Math.round(p.lat * 4)}:${Math.round(p.lon * 4)}:${new Date().getUTCFullYear()}`;
  const hit = cache.get(k);
  if (hit != null) return hit;
  let v = 0;
  try {
    v = magvar(Math.round(p.lat * 4) / 4, Math.round(p.lon * 4) / 4, 0, new Date());
  } catch {
    // Fuera del período del modelo: se usa 0 (rumbos verdaderos).
  }
  cache.set(k, v);
  return v;
}

/** Rumbo magnético a partir del verdadero en un lugar. */
export const toMagnetic = (trueDeg: number, at: LatLon) => norm360(trueDeg - magVar(at));

/** Rumbo verdadero a partir del magnético en un lugar. */
export const toTrue = (magDeg: number, at: LatLon) => norm360(magDeg + magVar(at));

/** «12.4° E» */
export const fmtVar = (v: number) => `${Math.abs(v).toFixed(1)}° ${v >= 0 ? "E" : "W"}`;

/** Rumbo para mostrar según la referencia elegida (magnético por defecto). */
export function showCourse(trueDeg: number, at: LatLon, magnetic: boolean) {
  return magnetic ? toMagnetic(trueDeg, at) : norm360(trueDeg);
}

/**
 * Niveles de crucero del AIP de Chile (ENR 1.7-3), según la derrota magnética. Ojo: en Chile el
 * semicírculo va de 030° a 209° (impares) y de 210° a 029° (pares), no 000–179 como en otros países.
 * VFR: miles impares o pares + 500 ft (3500, 5500… / 4500, 6500…).
 */
export function cruiseParity(magTrack: number): "impar" | "par" {
  const t = norm360(magTrack);
  return t >= 30 && t < 210 ? "impar" : "par";
}

/** Altitudes de crucero correctas (ft) más cercanas por debajo y por encima de una altitud dada. */
export function cruiseOptions(altFt: number, magTrack: number, vfr: boolean): { ok: boolean; below: number | null; above: number | null } {
  const odd = cruiseParity(magTrack) === "impar";
  const valid = (ft: number) => {
    const base = vfr ? ft - 500 : ft;
    if (base % 1000 !== 0 || base < 0) return false;
    const thousands = base / 1000;
    if (vfr && (ft > 24500 || ft < 3500)) return false; // la tabla VFR va de 3500 a FL245
    return odd ? thousands % 2 === 1 : thousands % 2 === 0 && (vfr || thousands > 0);
  };
  if (valid(altFt)) return { ok: true, below: altFt, above: altFt };
  let below: number | null = null;
  for (let ft = Math.floor(altFt / 500) * 500; ft >= 1000; ft -= 500) if (valid(ft)) { below = ft; break; }
  let above: number | null = null;
  for (let ft = Math.ceil(altFt / 500) * 500; ft <= 60000; ft += 500) if (valid(ft)) { above = ft; break; }
  return { ok: false, below, above };
}
