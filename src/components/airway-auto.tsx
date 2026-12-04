"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useNav, type Waypoint } from "./nav-provider";
import { findAirwayRoutes, levelFor, type AwyLevel, type AwyOption } from "@/lib/airways";
import { stripProcs } from "@/lib/proc-route";

type Wp = Omit<Waypoint, "id">;

/** Estado compartido: opciones de aerovía para los extremos actuales y la elegida. */
type AwyState = { sig: string; level: AwyLevel; options: AwyOption[]; chosen: number; loading: boolean; dismissed?: boolean };
let state: AwyState | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const set = (s: AwyState | null) => { state = s; emit(); };
export function useAirwayState() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state, () => null);
}

/** Dónde empieza y termina el tramo en ruta: fin de la SID → inicio de la STAR (o IAC), o los aeródromos. */
export function routeEnds(route: Wp[]) {
  const core = route.filter((w) => w.proc !== "AWY");
  if (core.length < 2) return null;
  const hasProc = core.some((w) => w.proc === "SID" || w.proc === "STAR" || w.proc === "IAC");
  if (!hasProc) return null;
  let fromIdx = -1;
  core.forEach((w, i) => { if (w.proc === "SID") fromIdx = i; });
  if (fromIdx < 0) fromIdx = 0;
  let toIdx = core.findIndex((w, i) => i > fromIdx && (w.proc === "STAR" || w.proc === "IAC"));
  if (toIdx < 0) toIdx = core.length - 1;
  if (toIdx <= fromIdx) return null;
  return { core, fromIdx, toIdx, from: core[fromIdx], to: core[toIdx] };
}

const sigOf = (from: Wp, to: Wp, level: AwyLevel) =>
  `${from.ident ?? `${from.lat.toFixed(3)},${from.lon.toFixed(3)}`}>${to.ident ?? `${to.lat.toFixed(3)},${to.lon.toFixed(3)}`}|${level}`;

/** Ruta con los puntos de la aerovía elegida entre el fin de la SID y el inicio de la llegada. */
export function applyAirway(route: Wp[], opt: AwyOption | null): Wp[] {
  const ends = routeEnds(route);
  if (!ends) return stripProcs(route, ["AWY"]);
  const { core, fromIdx, from, to } = ends;
  const pts: Wp[] = (opt?.points ?? [])
    .filter((p) => p.id !== from.ident && p.id !== to.ident)
    .map((p) => ({ lat: p.lat, lon: p.lon, ident: p.id, name: p.id, note: p.awy.replace(" ", ""), proc: "AWY" as const }));
  return [...core.slice(0, fromIdx + 1), ...pts, ...core.slice(fromIdx + 1)];
}

/**
 * Al armar una ruta con SID y/o STAR/IAC, busca la ruta por aerovías entre ambos y carga la mejor.
 * Si los extremos cambian (otra SID u otra llegada), la vuelve a calcular.
 */
export function AirwayAuto() {
  const { route, replaceRoute, settings, hydrated } = useNav();
  const st = useAirwayState(); // volver a calcular al cambiar entre bajas y altas
  const ends = routeEnds(route);
  const level: AwyLevel = st?.level ?? levelFor(settings.plannedAltFt || 4500);
  const sig = ends ? sigOf(ends.from, ends.to, level) : null;

  useEffect(() => {
    if (!hydrated || !sig || !ends) return;
    if (state?.sig === sig) return;
    const hasAwy = route.some((w) => w.proc === "AWY");
    // Ruta guardada que ya trae aerovía: mostrar las opciones sin cambiarla.
    const keep = hasAwy && !state;
    set({ sig, level, options: [], chosen: 0, loading: true });
    findAirwayRoutes(ends.from, ends.to, level).then((options) => {
      if (state?.sig !== sig) return;
      const current = route.filter((w) => w.proc === "AWY").map((w) => w.ident).join(" ");
      const chosen = keep ? Math.max(0, options.findIndex((o) => o.points.filter((p) => p.id !== ends.from.ident && p.id !== ends.to.ident).map((p) => p.id).join(" ") === current)) : 0;
      set({ sig, level, options, chosen: options.length ? chosen : -1, loading: false });
      if (!keep) replaceRoute(applyAirway(route, options[0] ?? null));
    }).catch(() => set({ sig, level, options: [], chosen: -1, loading: false }));
  }, [hydrated, sig, st?.sig]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (!sig && state) set(null); }, [sig]);
  return null;
}

/** Cambiar la opción elegida (−1 = directo, sin aerovía). */
export function chooseAirway(route: Wp[], replaceRoute: (w: Wp[]) => void, idx: number) {
  if (!state) return;
  set({ ...state, chosen: idx });
  replaceRoute(applyAirway(route, idx >= 0 ? state.options[idx] : null));
}

/** Cambiar entre aerovías bajas y altas: se recalcula. */
export function setAirwayLevel(level: AwyLevel) {
  if (!state || state.level === level) return;
  set({ ...state, level, sig: "" });
}
