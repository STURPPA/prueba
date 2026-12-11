import { distanceNm, type LatLon } from "./geo";

/** Restricción de altitud leída de la nota de un punto («7000 FT+», «IAF · 4000 FT+», «FL120», «5000 FT-»). */
export type AltRestriction = { min?: number; max?: number };

export function parseRestriction(note?: string): AltRestriction | null {
  if (!note) return null;
  const r: AltRestriction = {};
  const re = /\b(?:FL\s?(\d{2,3})|(\d{3,5})\s*(?:FT|')?)\s*([+-])?(?=\s|$|·|,|\/)/gi;
  let m: RegExpExecArray | null;
  let found = false;
  while ((m = re.exec(note))) {
    const ft = m[1] ? Number(m[1]) * 100 : Number(m[2]);
    // Sin «FT» ni «FL», un número suelto no es una altitud (p. ej. «RWY 17»).
    if (!m[1] && !/FT|'/i.test(m[0])) continue;
    if (!ft || ft > 60000) continue;
    found = true;
    if (m[3] === "+") r.min = Math.max(r.min ?? 0, ft);
    else if (m[3] === "-") r.max = Math.min(r.max ?? Infinity, ft);
    else { r.min = ft; r.max = ft; }
  }
  return found ? r : null;
}

type ProfilePoint = LatLon & { note?: string; proc?: string; ident?: string };

export type ProfileOpts = {
  cruiseFt: number;
  /** Crucero en cada punto (altitud por tramo); si falta, cruiseFt en todos. */
  cruiseAt?: number[];
  /** Elevación (ft) del punto si es un aeródromo; null si no lo es. */
  elevOf: (p: ProfilePoint) => number | null;
  /** Gradiente de ascenso y descenso, en ft por NM. */
  climbFtNm?: number;
  descentFtNm?: number;
};

/**
 * Altitud prevista (ft) en cada punto de la ruta: ascenso desde el aeródromo de salida,
 * crucero en ruta y descenso hacia el destino, respetando las restricciones de cada punto.
 */
export function routeProfile(route: ProfilePoint[], o: ProfileOpts): number[] {
  const n = route.length;
  if (!n) return [];
  const climb = o.climbFtNm ?? 400;
  const desc = o.descentFtNm ?? 320; // ~3°
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + distanceNm(route[i - 1], route[i]));
  const total = cum[n - 1];
  const depElev = o.elevOf(route[0]);
  const arrElev = n > 1 ? o.elevOf(route[n - 1]) : null;
  const lim = route.map((p) => parseRestriction(p.note));
  const cr = (i: number) => o.cruiseAt?.[i] ?? o.cruiseFt;

  // Llegada (STAR/aproximación): se planifica a la altitud publicada de cada punto, como
  // se vuela normalmente, y se interpola entre puntos sin restricción.
  let arr = route.findIndex((p, i) => i > 0 && (p.proc === "STAR" || p.proc === "IAC"));
  if (arr < 0) arr = n;
  const arrAlt: (number | null)[] = route.map((_, i) => {
    if (i < arr) return null;
    if (i === n - 1 && arrElev != null) return arrElev;
    const l = lim[i];
    return l?.min ?? (l?.max != null ? Math.min(l.max, cr(i)) : null);
  });
  for (let i = arr; i < n; i++) {
    if (arrAlt[i] != null) continue;
    let j = i + 1;
    while (j < n && arrAlt[j] == null) j++;
    const prev = i > arr ? arrAlt[i - 1]! : Math.min(cr(i), arrAlt[j] ?? cr(i));
    if (j >= n) { arrAlt[i] = prev; continue; }
    const next = arrAlt[j]!;
    const span = cum[j] - cum[i - 1] || 1;
    arrAlt[i] = prev + (next - prev) * ((cum[i] - cum[i - 1]) / span);
  }
  // Antes de la llegada, el descenso apunta a la altitud del primer punto de la llegada.
  const tgtAlt = arr < n ? arrAlt[arr]! : arrElev;
  const tgtDist = arr < n ? cum[arr] : total;

  const alt = route.map((_, i) => {
    if (i >= arr) return arrAlt[i]!;
    let a = cr(i);
    if (depElev != null) a = Math.min(a, depElev + climb * cum[i]);
    if (tgtAlt != null) a = Math.min(a, tgtAlt + desc * (tgtDist - cum[i]));
    return a;
  });
  if (depElev != null) alt[0] = depElev;
  if (arrElev != null) alt[n - 1] = arrElev;

  const clamp = (i: number, a: number) => {
    const l = lim[i];
    if (!l) return a;
    if (l.max != null) a = Math.min(a, l.max);
    if (l.min != null) a = Math.max(a, l.min);
    return a;
  };
  for (let i = 0; i < n; i++) if (!(i === 0 && depElev != null) && !(i === n - 1 && arrElev != null)) alt[i] = clamp(i, alt[i]);

  // Sin «serrucho»: desde el punto más alto, no bajar antes de una restricción «a o por encima»
  // que viene después, ni subir de nuevo en el ascenso.
  let peak = 0;
  for (let i = 1; i < n; i++) if (alt[i] > alt[peak]) peak = i;
  for (let i = n - 2; i >= peak; i--) {
    const upper = lim[i]?.max ?? Infinity;
    alt[i] = Math.max(alt[i], Math.min(alt[i + 1], upper));
  }
  for (let i = 1; i <= peak; i++) {
    const upper = lim[i]?.max ?? Infinity;
    alt[i] = Math.max(alt[i], Math.min(alt[i - 1], upper));
  }
  return alt.map((a) => Math.round(a));
}
