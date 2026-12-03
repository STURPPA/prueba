"use client";

import { useEffect, useMemo, useState } from "react";
import { loadAipGeo, type GeoChart } from "@/lib/aip";
import { useNav } from "./nav-provider";

/**
 * Carta del AIP para superponer en el mapa: la del aeródromo de salida (primer punto de la ruta)
 * o, sin ruta, la del destino del Direct-To. Por defecto se muestran las cartas visuales.
 */
export function useChartOverlay() {
  const { route, target, settings } = useNav();
  const origin = route[0] ?? target;
  const icao = (origin?.ident ?? "").toUpperCase();
  const [geo, setGeo] = useState<Record<string, GeoChart[]> | null>(null);
  const wanted = settings.chartOverlay && /^S[CH][A-Z]{2}$/.test(icao);
  useEffect(() => {
    if (!wanted || geo) return;
    let alive = true;
    loadAipGeo().then((g) => alive && setGeo(g)).catch(() => {});
    return () => { alive = false; };
  }, [wanted, geo]);
  const charts = useMemo(() => (geo && icao ? geo[icao] ?? [] : []), [geo, icao]);
  const active = useMemo(() => {
    if (!wanted || !charts.length) return [];
    const picked = charts.find((c) => c.url === settings.chartPick);
    if (picked) return [picked];
    // Automática: la carta visual cuyo centro está más cerca del aeródromo (si no hay, la primera).
    const visual = charts.filter((c) => c.type === "VAC");
    const pool = visual.length ? visual : charts;
    const dist = (c: GeoChart) => {
      const lon = (c.corners[0][0] + c.corners[2][0]) / 2, lat = (c.corners[0][1] + c.corners[2][1]) / 2;
      return origin ? Math.hypot(lat - origin.lat, (lon - origin.lon) * Math.cos((lat * Math.PI) / 180)) : 0;
    };
    return [pool.reduce((best, c) => (dist(c) < dist(best) ? c : best), pool[0])];
  }, [wanted, charts, settings.chartPick, origin]);
  return { icao, charts, active, opacity: settings.chartOpacity };
}
