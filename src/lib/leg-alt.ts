import type { Waypoint } from "@/components/nav-provider";

type Wp = Omit<Waypoint, "id">;

/**
 * Altitud de cada tramo: legAlt[i] es la del tramo que llega al punto i (el índice 0 no es un tramo).
 * Manda la puesta a mano; si no, la automática (terreno y rumbo); si no hay, la de crucero.
 */
export function legAlts(route: Pick<Wp, "legAltFt" | "autoAltFt">[], cruiseFt: number): number[] {
  return route.map((w, i) => (i > 0 ? w.legAltFt || w.autoAltFt || cruiseFt : cruiseFt));
}

const PROC = new Set(["SID", "STAR", "IAC"]);
export const isProcWp = (w?: Pick<Wp, "proc">) => !!w?.proc && PROC.has(w.proc);
/** Con SID, STAR o IAC en la ruta se asume vuelo IFR. */
export const routeIsVfr = (route: Pick<Wp, "proc">[]) => !route.some(isProcWp);
/** Tramo dentro de un procedimiento: sus altitudes las da la carta, no la tabla de niveles. */
export const isProcLeg = (route: Pick<Wp, "proc">[], i: number) =>
  i > 0 && ((isProcWp(route[i - 1]) && isProcWp(route[i])) ||
  // Del aeródromo de salida al primer punto de la SID, y del último de la llegada al de destino.
  (i === 1 && route[1].proc === "SID") || (i === route.length - 1 && (route[i - 1].proc === "STAR" || route[i - 1].proc === "IAC")));

/**
 * Altitud de crucero en cada punto para el perfil: la mayor de los dos tramos que lo tocan.
 * Así se llega a un tramo más alto ya a su altitud (lo prudente por el terreno) y se baja
 * después de terminarlo.
 */
export function pointCruise(route: Pick<Wp, "legAltFt" | "autoAltFt">[], cruiseFt: number): number[] {
  const leg = legAlts(route, cruiseFt);
  const n = route.length;
  return route.map((_, i) => {
    const a = i > 0 ? leg[i] : null, b = i < n - 1 ? leg[i + 1] : null;
    return Math.max(a ?? b ?? cruiseFt, b ?? a ?? cruiseFt);
  });
}

/** Ruta al revés, con la altitud de cada tramo en el mismo tramo (ahora recorrido en sentido contrario). */
export function reverseRoute<T extends Pick<Wp, "legAltFt" | "autoAltFt">>(route: T[]): T[] {
  const n = route.length;
  return route.map((_, j) => {
    const { legAltFt: _drop, autoAltFt: _auto, ...w } = route[n - 1 - j]; // eslint-disable-line @typescript-eslint/no-unused-vars
    const alt = j > 0 ? route[n - j].legAltFt : undefined;
    return (alt ? { ...w, legAltFt: alt } : w) as T;
  });
}
