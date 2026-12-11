import type { Waypoint } from "@/components/nav-provider";

type Wp = Omit<Waypoint, "id">;

/**
 * Altitud de cada tramo: legAlt[i] es la del tramo que llega al punto i (el índice 0 no es un tramo).
 * Un tramo sin altitud propia vuela a la altitud de crucero de la ruta.
 */
export function legAlts(route: Pick<Wp, "legAltFt">[], cruiseFt: number): number[] {
  return route.map((w, i) => (i > 0 && w.legAltFt ? w.legAltFt : cruiseFt));
}

/**
 * Altitud de crucero en cada punto para el perfil: la mayor de los dos tramos que lo tocan.
 * Así se llega a un tramo más alto ya a su altitud (lo prudente por el terreno) y se baja
 * después de terminarlo.
 */
export function pointCruise(route: Pick<Wp, "legAltFt">[], cruiseFt: number): number[] {
  const leg = legAlts(route, cruiseFt);
  const n = route.length;
  return route.map((_, i) => {
    const a = i > 0 ? leg[i] : null, b = i < n - 1 ? leg[i + 1] : null;
    return Math.max(a ?? b ?? cruiseFt, b ?? a ?? cruiseFt);
  });
}

/** Ruta al revés, con la altitud de cada tramo en el mismo tramo (ahora recorrido en sentido contrario). */
export function reverseRoute<T extends Pick<Wp, "legAltFt">>(route: T[]): T[] {
  const n = route.length;
  return route.map((_, j) => {
    const { legAltFt: _drop, ...w } = route[n - 1 - j]; // eslint-disable-line @typescript-eslint/no-unused-vars
    const alt = j > 0 ? route[n - j].legAltFt : undefined;
    return (alt ? { ...w, legAltFt: alt } : w) as T;
  });
}
