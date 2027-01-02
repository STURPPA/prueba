/**
 * Seguimiento de la ruta en vuelo: por qué tramo se entra a la ruta y cuándo un punto queda volado.
 *
 * Un punto se da por volado, y el activo pasa a ser el siguiente, cuando:
 * 1. se pasa a menos de ARRIVE_NM de él; o
 * 2. en vuelo, se cruza su través: la bisectriz entre el tramo que llega y el que sale (en virajes de
 *    más de 90°, la perpendicular al tramo que llega), aunque se pase lejos; o
 * 3. en vuelo, se vira antes: el avión va rato apuntando al punto siguiente y ya no al activo.
 */
import { bearingDeg, distanceNm, norm360, type LatLon } from "./geo";
import { TAXI_MAX_KT } from "./flight-stats";

export type FollowFix = LatLon & { gsKt: number | null; trk: number | null; time: number; estimated?: boolean };
export type FollowPoint = LatLon & { id: string; name: string; ident?: string; proc?: string; here?: boolean };

export type FollowState = {
  /** Punto activo al que corresponde este estado. */
  id: string;
  /** Dónde estaba el avión cuando el punto pasó a ser el activo: de ahí sale el tramo que llega. */
  from: LatLon;
  /** El avión ya apuntó al punto activo (o se llegó a él en secuencia): basta poco tiempo para ver el viraje. */
  armed: boolean;
  /** Desde cuándo apunta al punto siguiente. */
  since: number | null;
};

const ARRIVE_NM = 1;
/** Apunta a un punto si su rumbo está a menos de esto del track. */
const TOWARD_DEG = 12;
/** Y dejó de ir al activo si este quedó al menos a esto del track. */
const AWAY_DEG = 30;
const TURN_MS = 10_000;
/** Recién elegido un punto a mano se da tiempo para virar hacia él antes de pasar al siguiente. */
const TURN_UNARMED_MS = 45_000;
/** Sin posiciones por más de esto (app cerrada, sin señal) se vuelve a buscar el tramo. */
const GAP_MS = 60_000;
/** Después de un corte solo se adelanta la ruta si el avión está así de cerca de ella. */
const REJOIN_NM = 5;
/** Un aeródromo a menos de esto, recién despegado, es la salida y no el destino. */
const DEPARTED_NM = 5;
/** Lo que pesa volar en otro sentido que el tramo al elegir por cuál entrar (NM por grado). */
const COURSE_NM_PER_DEG = 0.05;

export const isFlying = (f: { gsKt: number | null } | null | undefined): boolean => f?.gsKt != null && f.gsKt > TAXI_MAX_KT;

/** Los aeródromos llevan identificador y nombre aparte; los fijos del AIP se llaman igual que su identificador. */
const isAerodrome = (w: Omit<FollowPoint, "id">) => !w.proc && !!w.ident && w.ident !== w.name;

/** Diferencia con signo de a hacia b, en −180…180. */
const turn = (a: number, b: number) => ((b - a + 540) % 360) - 180;
const off = (a: number, b: number) => Math.abs(turn(a, b));

/** Al empezar una ruta en vuelo, parte de la posición actual, salvo que el primer punto sea de donde se acaba de despegar. */
export const startsHere = (fix: FollowFix | null, first: Omit<FollowPoint, "id">): boolean =>
  isFlying(fix) && !(isAerodrome(first) && distanceNm(fix!, first) < DEPARTED_NM);

const turnedTo = (fix: FollowFix, cur: LatLon, next: LatLon) =>
  fix.trk != null && off(fix.trk, bearingDeg(fix, next)) < TOWARD_DEG && off(fix.trk, bearingDeg(fix, cur)) > AWAY_DEG;

/** Tramo más cercano, prefiriendo los que van en el sentido del vuelo. */
function nearestLeg(fix: FollowFix, route: FollowPoint[]): { idx: number; distNm: number } {
  const kx = 60 * Math.cos((fix.lat * Math.PI) / 180);
  let best = { idx: 1, distNm: Infinity }, bestScore = Infinity;
  for (let i = 1; i < route.length; i++) {
    const a = route[i - 1], b = route[i];
    const ax = (a.lon - fix.lon) * kx, ay = (a.lat - fix.lat) * 60;
    const dx = (b.lon - a.lon) * kx, dy = (b.lat - a.lat) * 60;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? -(ax * dx + ay * dy) / len2 : 1;
    // Tramo ya pasado entero: se entra por uno de los que siguen.
    if (t >= 1 && i < route.length - 1) continue;
    const c = Math.max(0, Math.min(1, t));
    const distNm = Math.hypot(ax + c * dx, ay + c * dy);
    const score = distNm + (fix.trk != null ? off(fix.trk, bearingDeg(a, b)) * COURSE_NM_PER_DEG : 0);
    // Aún antes del primer tramo y el primer punto no es la salida: se va primero a él.
    const idx = i === 1 && t < 0 && !a.here && (!isAerodrome(a) || (fix.trk != null && off(fix.trk, bearingDeg(fix, a)) < TOWARD_DEG)) ? 0 : i;
    if (score < bestScore - 0.01) { best = { idx, distNm }; bestScore = score; }
  }
  return best;
}

/** Punto al que hay que ir al empezar a seguir la ruta desde donde está el avión. */
export function joinIndex(fix: FollowFix | null, route: FollowPoint[]): number {
  if (route.length < 2) return 0;
  const here = !!route[0].here;
  if (!fix || !isFlying(fix)) return here ? 1 : 0;
  // Ruta armada desde aquí mismo: se vuela en el orden en que se escribió.
  if (here && distanceNm(fix, route[0]) < REJOIN_NM) return 1;
  const { idx } = nearestLeg(fix, route);
  return idx > 0 && idx < route.length - 1 && turnedTo(fix, route[idx], route[idx + 1]) ? idx + 1 : idx;
}

/** ¿Se cruzó el través de `cur`, viniendo desde `from` y siguiendo a `next`? */
function passedAbeam(fix: LatLon, from: LatLon, cur: LatLon, next: LatLon): boolean {
  if (distanceNm(from, cur) < 0.1) return false;
  const inbound = norm360(bearingDeg(cur, from) + 180);
  const t = turn(inbound, bearingDeg(cur, next));
  const ahead = norm360(Math.abs(t) <= 90 ? inbound + t / 2 : inbound);
  return off(ahead, bearingDeg(cur, fix)) < 90;
}

/**
 * Procesa una posición. Devuelve el índice del punto activo (igual o más adelante) y el estado para la próxima.
 * `lastTime` es la hora de la posición anterior, o null si es la primera desde que se abrió la app.
 */
export function followRoute(prev: FollowState | null, lastTime: number | null, fix: FollowFix, route: FollowPoint[], idx: number): { idx: number; state: FollowState } {
  const last = route.length - 1;
  const fresh = (i: number, armed: boolean): FollowState => ({ id: route[i].id, from: { lat: fix.lat, lon: fix.lon }, armed, since: null });
  const flying = isFlying(fix) && !fix.estimated;
  let i = idx;
  let st = prev?.id === route[idx].id ? { ...prev } : fresh(idx, false);

  if (flying && i < last && (lastTime == null || fix.time - lastTime > GAP_MS)) {
    const near = nearestLeg(fix, route);
    if (near.idx > i && near.distNm <= REJOIN_NM) { i = near.idx; st = fresh(i, true); }
  }

  while (i < last && distanceNm(fix, route[i]) <= ARRIVE_NM) {
    i++;
    // Saliendo del primer punto el avión aún maniobra (despegue, circuito): se espera a que tome rumbo.
    st = fresh(i, i > 1);
  }

  if (flying && i < last) {
    const cur = route[i], next = route[i + 1];
    if (fix.trk != null && off(fix.trk, bearingDeg(fix, cur)) < AWAY_DEG) st.armed = true;
    if (turnedTo(fix, cur, next)) st.since ??= fix.time;
    else st.since = null;
    const turned = st.since != null && fix.time - st.since >= (st.armed ? TURN_MS : TURN_UNARMED_MS);
    if (turned || passedAbeam(fix, st.from, cur, next)) { i++; st = fresh(i, true); }
  }
  return { idx: i, state: st };
}

const samePoint = (a: Omit<FollowPoint, "id">, b: Omit<FollowPoint, "id">) => a.ident === b.ident && a.name === b.name && distanceNm(a, b) < 0.02;

/** Índice del punto de la ruta que es `wp`, prefiriendo los que aún no se vuelan. −1 si no está. */
export function findInRoute(route: FollowPoint[], wp: Omit<FollowPoint, "id">, fromIdx: number): number {
  const ahead = route.findIndex((w, i) => i >= fromIdx && samePoint(w, wp));
  return ahead >= 0 ? ahead : route.findIndex((w) => samePoint(w, wp));
}

/** Da id a los puntos de una ruta nueva; los que ya estaban conservan el suyo, para no perder el punto activo. */
export function keepIds<T extends Omit<FollowPoint, "id">>(old: FollowPoint[], wps: T[], newId: () => string): (T & { id: string })[] {
  const free = [...old];
  return wps.map((w) => {
    const k = free.findIndex((o) => samePoint(o, w));
    return { ...w, id: k >= 0 ? free.splice(k, 1)[0].id : newId() };
  });
}
