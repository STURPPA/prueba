"use client";

import { useEffect, useState } from "react";
import { useNav } from "./nav-provider";
import { bearingDeg } from "@/lib/geo";
import { cruiseOptions, toMagnetic } from "@/lib/magnetic";
import { legTerrain, minSafeAlt, terrainRule, type LegTerrain } from "@/lib/terrain";
import { parseRestriction, routeProfile } from "@/lib/route-profile";
import { isProcLeg, pointCruise, routeIsVfr } from "@/lib/leg-alt";
import { loadAirports } from "@/lib/airports";
import { airwayLimit, loadAirwayLimits } from "@/lib/airways";

/**
 * Altitud automática de cada tramo (se guarda en el punto donde termina el tramo, como autoAltFt):
 * - En aerovía: entre los límites publicados del tramo (ENR 3): nunca bajo la MEA (límite inferior) ni
 *   sobre el techo; dentro de eso, el primer nivel de la tabla según el rumbo.
 * - Fuera de aerovía: el primer nivel de crucero de la tabla del AIP (ENR 1.7-3, según la derrota magnética,
 *   VFR o IFR) que libra el terreno con el margen del AIP, y que respeta la altitud mínima del último
 *   punto de la SID y del primero de la llegada.
 * - Dentro de SID, STAR e IAC: la altitud publicada del fijo de salida del tramo (y al menos la del
 *   fijo de llegada); sin restricciones, la del perfil del procedimiento.
 * La altitud puesta a mano en la casilla ALT siempre manda.
 */
export function LegAltAuto() {
  const { route, settings, updateWaypoint, hydrated } = useNav();
  const on = settings.autoAlt !== false;
  const vfr = routeIsVfr(route);
  const geoKey = `${vfr}|${route.map((w) => `${w.lat.toFixed(4)},${w.lon.toFixed(4)}`).join(";")}`;
  const [terrain, setTerrain] = useState<{ key: string; legs: (LegTerrain | null)[] }>({ key: "", legs: [] });
  const [elev, setElev] = useState<Map<string, number> | null>(null);
  const [awyLim, setAwyLim] = useState<Awaited<ReturnType<typeof loadAirwayLimits>> | null>(null);
  const hasAwy = route.some((w) => w.proc === "AWY");
  useEffect(() => {
    if (!hasAwy || awyLim) return;
    let alive = true;
    loadAirwayLimits().then((m) => alive && setAwyLim(m)).catch(() => {});
    return () => { alive = false; };
  }, [hasAwy, awyLim]);

  useEffect(() => {
    if (!on || route.length < 2) return;
    let alive = true;
    const { halfWidthNm } = terrainRule(vfr);
    // Pequeña espera para no descargar relieve mientras se arma la ruta punto a punto.
    const t = setTimeout(() => {
      Promise.all(route.map((w, i) => (i === 0 ? null : legTerrain(route[i - 1], w, halfWidthNm).catch(() => null))))
        .then((legs) => { if (alive) setTerrain({ key: geoKey, legs }); });
    }, 700);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geoKey, on]);

  useEffect(() => {
    let alive = true;
    loadAirports().then((l) => {
      if (alive) setElev(new Map(l.filter((a) => a.elevFt != null).map((a) => [a.ident, a.elevFt as number])));
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    if (!on) {
      // Apagada: quitar lo calculado para que mande la altitud de crucero.
      route.forEach((w) => { if (w.autoAltFt != null) updateWaypoint(w.id, { autoAltFt: undefined }); });
      return;
    }
    if (terrain.key !== geoKey || route.length < 2) return;
    const { marginFt } = terrainRule(vfr);
    const minOf = (note?: string) => parseRestriction(note)?.min ?? 0;
    // 1) Tramos en ruta: terreno + margen, mínimos de los procedimientos y nivel según el rumbo.
    const auto: (number | undefined)[] = route.map((w, i) => {
      if (i === 0 || isProcLeg(route, i)) return undefined;
      const prev = route[i - 1];
      const mag = toMagnetic(bearingDeg(prev, w), prev);
      // Tramo de aerovía: mandan sus límites publicados (la MEA ya incluye el margen sobre obstáculos).
      // La aerovía del tramo es la anotada en el punto de llegada (o en el de salida, al dejar la aerovía).
      const awyName = w.proc === "AWY" ? w.note : prev.proc === "AWY" ? prev.note : undefined;
      const lim = prev.ident && w.ident && awyLim ? airwayLimit(awyLim, prev.ident, w.ident, awyName) : undefined;
      if (lim) {
        let lo = lim.lo;
        if (prev.proc === "SID") lo = Math.max(lo, minOf(prev.note));
        if (w.proc === "STAR" || w.proc === "IAC") lo = Math.max(lo, minOf(w.note));
        const up = cruiseOptions(lo, mag, vfr);
        const level = up.ok ? lo : up.above;
        if (level != null && level <= lim.hi) return level;
        // Sin nivel de la tabla dentro de los límites: el más alto permitido, o la mínima publicada.
        const dn = cruiseOptions(lim.hi, mag, vfr);
        const below = dn.ok ? lim.hi : dn.below;
        return below != null && below >= lo ? below : lo;
      }
      const t = terrain.legs[i];
      if (!t) return undefined;
      let floor = minSafeAlt(t.maxFt, marginFt);
      if (prev.proc === "SID") floor = Math.max(floor, minOf(prev.note));
      if (w.proc === "STAR" || w.proc === "IAC") floor = Math.max(floor, minOf(w.note));
      const o = cruiseOptions(floor, mag, vfr);
      return o.ok ? floor : o.above ?? floor;
    });
    // 2) Tramos de procedimiento: promedio del perfil con las restricciones de la carta.
    if (route.some((_, i) => isProcLeg(route, i))) {
      const cruise = settings.plannedAltFt || 4500;
      // Dentro de los procedimientos se sube hasta el nivel en ruta (las restricciones de la carta acotan el perfil).
      const top = Math.max(cruise, ...auto.filter((a): a is number => a != null));
      const withAuto = route.map((w, i) => ({ ...w, autoAltFt: isProcLeg(route, i) ? top : auto[i] }));
      const prof = routeProfile(withAuto, {
        cruiseFt: cruise, cruiseAt: pointCruise(withAuto, cruise),
        elevOf: (p) => (p.ident && !p.proc ? elev?.get(p.ident) ?? null : null),
      });
      route.forEach((w, i) => {
        if (!isProcLeg(route, i)) return;
        // Se mantiene la altitud publicada del fijo de salida hasta pasarlo (y nunca bajo la del fijo
        // de llegada): con «10000 FT+» en ARUNI y «5000 FT+» en IE593, el tramo ARUNI→IE593 va a 10000.
        const a = parseRestriction(route[i - 1].note), b = parseRestriction(w.note);
        const mins = [a?.min, b?.min].filter((x): x is number => x != null);
        if (mins.length) {
          let v = Math.max(...mins);
          // «A o por debajo» en el fijo de salida limita el tramo.
          if (a?.max != null && a.max >= (b?.min ?? 0)) v = Math.min(v, a.max);
          auto[i] = v;
          return;
        }
        // Sin restricciones: el perfil del procedimiento, redondeado a los 500 ft superiores.
        auto[i] = Math.ceil(Math.max(prof[i - 1], prof[i]) / 500) * 500;
      });
    }
    route.forEach((w, i) => { if (w.autoAltFt !== auto[i]) updateWaypoint(w.id, { autoAltFt: auto[i] }); });
  }, [hydrated, on, route, terrain, geoKey, vfr, elev, awyLim, settings.plannedAltFt, updateWaypoint]);

  return null;
}
