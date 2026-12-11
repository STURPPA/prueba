"use client";

import { useEffect, useMemo, useState } from "react";
import { fuelsOf, loadAipAd3, type AipAd3 } from "@/lib/aip";
import { toWaypoint } from "@/lib/airports";
import { distanceNm, type LatLon } from "@/lib/geo";
import { aerodromeStatus } from "@/lib/atc-hours";
import { useAirports } from "./use-airports";
import { useNav, type Waypoint } from "./nav-provider";
import { useNow } from "./service-hours";

const MAX_OFF_NM = 10;

/** Distancia de p al tramo a–b (aprox. plana, buena para tramos de algunos cientos de millas) y avance sobre el tramo. */
function offLeg(p: LatLon, a: LatLon, b: LatLon) {
  const k = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
  const bx = (b.lon - a.lon) * k * 60, by = (b.lat - a.lat) * 60;
  const px = (p.lon - a.lon) * k * 60, py = (p.lat - a.lat) * 60;
  const len2 = bx * bx + by * by;
  const t = len2 ? Math.max(0, Math.min(1, (px * bx + py * by) / len2)) : 0;
  return { off: Math.hypot(px - t * bx, py - t * by), t };
}

type Stop = { icao: string; name: string; p: LatLon; fuels: string[]; along: number; off: number; leg: number; d: AipAd3 };

/** Aeródromos con combustible publicado en el AIP (AD 3.1) a menos de 10 NM de la ruta. */
export function RouteFuelList({ route }: { route: Waypoint[] }) {
  const { airports } = useAirports();
  const { replaceRoute } = useNav();
  const [ad3, setAd3] = useState<Record<string, AipAd3> | null>(null);
  const now = useNow();
  useEffect(() => { loadAipAd3().then(setAd3).catch(() => {}); }, []);

  const stops = useMemo(() => {
    if (!ad3 || !airports || route.length < 2) return [];
    const byIcao = new Map(airports.map((a) => [a.ident, a]));
    const cum = [0];
    for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + distanceNm(route[i - 1], route[i]));
    const out: Stop[] = [];
    for (const [icao, d] of Object.entries(ad3)) {
      const fuels = fuelsOf(d.ser);
      const a = byIcao.get(icao);
      if (!fuels.length || !a) continue;
      let best: Stop | null = null;
      for (let i = 1; i < route.length; i++) {
        const { off, t } = offLeg(a, route[i - 1], route[i]);
        if (off <= MAX_OFF_NM && (!best || off < best.off)) {
          best = { icao, name: a.name, p: a, fuels, off, leg: i, along: cum[i - 1] + t * (cum[i] - cum[i - 1]), d };
        }
      }
      if (best) out.push(best);
    }
    return out.sort((x, y) => x.along - y.along);
  }, [ad3, airports, route]);

  if (route.length < 2 || !ad3) return null;
  const inRoute = new Set(route.map((w) => w.ident));
  const insert = (s: Stop) => {
    const a = airports?.find((x) => x.ident === s.icao);
    if (!a) return;
    const wps = route.map(({ id: _id, ...w }) => w); // eslint-disable-line @typescript-eslint/no-unused-vars
    wps.splice(s.leg, 0, toWaypoint(a));
    replaceRoute(wps);
  };

  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <h3 className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Combustible en la ruta ({stops.length})</h3>
      {stops.length === 0 ? (
        <p className="text-sm text-muted">Ningún aeródromo con combustible publicado en el AIP a menos de {MAX_OFF_NM} NM de la ruta.</p>
      ) : (
        <ul className="space-y-2">
          {stops.map((s) => {
            const st = now && s.d.hours ? aerodromeStatus(s.d.hours, s.p, now) : null;
            return (
              <li key={s.icao} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0">
                  <span className="font-mono font-semibold">{s.icao}</span> <span className="truncate">{s.name}</span>
                  <span className="block text-xs text-muted">
                    {s.fuels.join(" · ")} · a {Math.round(s.along)} NM{s.off >= 0.5 ? `, ${s.off.toFixed(0)} NM al costado` : ""}
                    {st && st.kind === "closed" && <span className="text-warn"> · fuera de horario</span>}
                    {/\*|COOR|previa|TEL|Celular/i.test(s.d.ser ?? "") && " · coordinar antes"}
                  </span>
                </span>
                {!inRoute.has(s.icao) && (
                  <button onClick={() => insert(s)} className="shrink-0 rounded-lg bg-surface-3 px-2 py-1 text-xs font-semibold text-accent">+ Escala</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-muted">Según AD 3.1 del AIP (aeródromos sin capítulo AD 2). Confirma disponibilidad y horario por teléfono en la ficha.</p>
    </section>
  );
}
