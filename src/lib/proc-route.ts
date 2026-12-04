import type { Waypoint } from "@/components/nav-provider";
import { procNote, type AipProc } from "./aip";
import { toWaypoint, type Airport } from "./airports";

type Wp = Omit<Waypoint, "id">;
const sameWp = (a: Wp, b: Wp) => (a.ident && a.ident === b.ident) || (Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4);

/** Puntos que se cargan de un procedimiento. La aproximación frustrada no entra en la ruta. */
export function procPoints(p: AipProc): Wp[] {
  const pts = p.missedFrom != null ? p.points.slice(0, p.missedFrom) : p.points;
  return pts.map((x) => ({ lat: x.lat, lon: x.lon, ident: x.id, name: x.id, note: procNote(x), proc: p.type }));
}

/** Quita de la ruta los puntos que vinieron de procedimientos de esos tipos (para cambiarlos). */
export const stripProcs = (route: Wp[], types: NonNullable<Wp["proc"]>[]) => route.filter((w) => !w.proc || !types.includes(w.proc));

/**
 * Inserta un procedimiento en la ruta. SID: sale del aeródromo; STAR: termina en él;
 * IAC: termina en el punto de aproximación frustrada. Al añadir, se respeta un aeródromo
 * que ya esté al inicio (SID) o al final (STAR/IAC) de la ruta.
 */
export function buildRoute(p: AipProc, airport: Airport | null, route: Wp[], mode: "replace" | "append"): Wp[] {
  const pts = procPoints(p);
  const apt = airport ? toWaypoint(airport) : null;
  const isApt = (w: Wp | undefined) => !!w && !!apt && w.ident === apt.ident;
  let out: Wp[];
  if (p.type === "SID") {
    const sid = apt ? [apt, ...pts] : pts;
    if (mode === "replace") out = sid;
    else if (isApt(route[0])) out = [...sid, ...route.slice(1)];
    else out = [...route, ...sid];
  } else {
    const tail = p.type === "STAR" && apt ? [...pts, apt] : pts;
    if (mode === "replace") out = tail;
    else {
      const base = isApt(route[route.length - 1]) ? route.slice(0, -1) : route;
      out = [...base, ...tail];
      if (p.type === "IAC" && apt && isApt(route[route.length - 1])) out.push(apt);
    }
  }
  // Un punto repetido al unir tramos (fin de STAR = IAF) se deja una vez, con la restricción más reciente.
  return out.reduce<Wp[]>((acc, w) => {
    const prev = acc[acc.length - 1];
    if (prev && sameWp(prev, w)) acc[acc.length - 1] = { ...prev, note: w.note ?? prev.note };
    else acc.push(w);
    return acc;
  }, []);
}
