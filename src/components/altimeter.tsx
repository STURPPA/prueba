"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useNav } from "./nav-provider";
import { useOnline } from "./offline-panel";
import { Sheet } from "./sheet";
import { loadJSON, saveJSON } from "@/lib/storage";
import { loadAirports } from "@/lib/airports";
import { loadAipTransition } from "@/lib/aip";
import type { LatLon } from "@/lib/geo";
import { estimateAltimeter, needsProfiles, openMeteoUrl, parseOpenMeteo, profilePoints, type AltEstimate, type AltProfile, type AltRef, type AltStation } from "@/lib/altimetry";
import type { AltimetryResponse } from "@/app/api/altimetry/route";

type Stored = { profiles: AltProfile[]; fetched: number };
const KEY = "rumbo.altimetry";

/** Aeródromos chilenos con altitud de transición publicada: referencia del QNH. */
async function loadStations(): Promise<AltStation[]> {
  const [ta, airports] = await Promise.all([loadAipTransition(), loadAirports()]);
  return airports.flatMap((a) => (ta[a.ident] && a.elevFt != null ? [{ ident: a.ident, lat: a.lat, lon: a.lon, elevFt: a.elevFt, taFt: ta[a.ident] }] : []));
}

/**
 * Pide el pronóstico al servidor de FlyWithFer y, si no lo consigue, directo a Open-Meteo desde el equipo: el
 * cupo gratis es por dirección IP y la del servidor es compartida, así que puede agotarse por uso ajeno.
 */
async function fetchProfiles(points: LatLon[]): Promise<AltProfile[]> {
  try {
    const r = await fetch("/api/altimetry", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ points }) });
    const j = (await r.json()) as AltimetryResponse;
    if (j.profiles?.length) return j.profiles;
  } catch { /* se prueba directo */ }
  const r = await fetch(openMeteoUrl(points), { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  return parseOpenMeteo(await r.json(), points);
}

/**
 * Altitud estimada de altímetro con el GPS real. El pronóstico se baja solo con señal (cada hora, o si la
 * ruta sale de lo cubierto) y sirve unas 12 h sin conexión. null si no se puede estimar: queda la del GPS.
 */
export function useAltimeter(): AltEstimate | null {
  const { fix, route, settings, replay } = useNav();
  const online = useOnline();
  const [data, setData] = useState<Stored | null>(null);
  const [stations, setStations] = useState<AltStation[]>([]);
  const busy = useRef(false);
  const on = !settings.sim && !settings.demo && !replay && settings.altRef !== "gps";

  useEffect(() => { setData(loadJSON<Stored | null>(KEY, null)); }, []); // eslint-disable-line react-hooks/set-state-in-effect
  useEffect(() => {
    let alive = true;
    loadStations().then((s) => { if (alive) setStations(s); }, () => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    if (!on || !online || !fix || !stations.length || busy.current) return;
    const points = profilePoints(fix, route, stations);
    if (!needsProfiles(data?.profiles ?? [], data?.fetched ?? 0, points, Date.now())) return;
    busy.current = true;
    fetchProfiles(points)
      .then((profiles) => {
        const s: Stored = { profiles, fetched: Date.now() };
        saveJSON(KEY, s);
        setData(s);
      })
      .catch(() => {})
      // Haya resultado o no, esperar un minuto antes de volver a pedir.
      .finally(() => { setTimeout(() => { busy.current = false; }, 60e3); });
  }, [on, online, fix, route, stations, data]);

  return useMemo(
    () => (on && fix?.altFt != null && data ? estimateAltimeter(data.profiles, stations, fix, fix.altFt, fix.time, settings.altRef) : null),
    [on, fix, data, stations, settings.altRef],
  );
}

const REFS: [AltRef, string][] = [["auto", "Auto"], ["qnh", "QNH"], ["std", "1013"], ["gps", "Solo GPS"]];
const ft = (v: number) => `${Math.round(v / 10) * 10} ft`;

export function AltimeterPanel({ est, onClose }: { est: AltEstimate | null; onClose: () => void }) {
  const { fix, settings, updateSettings } = useNav();
  const gps = fix?.altFt ?? null;
  const diff = est && gps != null ? Math.round((gps - est.ft) / 10) * 10 : null;
  const real = !settings.sim && !settings.demo;
  return (
    <Sheet title="Altitud" onClose={onClose}>
      <p className="mb-3 rounded-xl bg-warn/15 p-3 text-sm font-semibold">La altitud que vale para volar es la del altímetro del avión. Esta es solo una referencia.</p>
      <div className="mb-3 grid grid-cols-2 gap-2 text-center">
        <div className="rounded-xl bg-surface-2 p-2">
          <p className="text-[10px] tracking-wider text-muted uppercase">Altímetro (estimada)</p>
          <p className="font-mono text-xl font-bold">{est ? ft(est.ft) : "—"}</p>
          <p className="text-[11px] text-muted">{est ? (est.ref === "std" ? "con 1013" : `con QNH ≈${est.qnhHpa}, ${est.station.ident}`) : "sin estimación"}</p>
        </div>
        <div className="rounded-xl bg-surface-2 p-2">
          <p className="text-[10px] tracking-wider text-muted uppercase">GPS (altura real)</p>
          <p className="font-mono text-xl font-bold">{gps != null ? ft(gps) : "—"}</p>
          <p className="text-[11px] text-muted">{diff == null ? "sobre el nivel del mar" : diff === 0 ? "igual a la estimada" : `${Math.abs(diff)} ft ${diff > 0 ? "más" : "menos"} que la estimada`}</p>
        </div>
      </div>
      {real && (
        <>
          <p className="mb-1 text-xs font-semibold text-muted">¿Qué tienes puesto en el altímetro?</p>
          <div className="mb-3 grid grid-cols-4 gap-1 rounded-xl bg-surface-2 p-1 text-sm font-semibold">
            {REFS.map(([id, label]) => (
              <button key={id} onClick={() => updateSettings({ altRef: id })} aria-pressed={settings.altRef === id}
                className={`min-h-11 rounded-lg px-1 ${settings.altRef === id ? "bg-surface text-text shadow" : "text-muted"}`}>{label}</button>
            ))}
          </div>
          {!est && settings.altRef !== "gps" && (
            <p className="mb-3 text-sm text-warn">Falta el pronóstico de presión para esta zona. Abre FlyWithFer con señal y GPS antes de despegar: se baja solo y sirve unas 12 horas sin conexión. Mientras, se muestra la altitud del GPS.</p>
          )}
        </>
      )}
      <div className="space-y-2 text-sm text-muted">
        <p>El altímetro mide presión y supone aire estándar. Con aire más cálido marca menos que la altura real, y la diferencia crece al subir: en verano, a 14.000 ft puede pasar de 700 ft. En tierra casi no se nota.</p>
        <p>«Auto» usa QNH hasta la altitud de transición{est ? ` (${est.station.taFt} ft en ${est.station.ident})` : ""} y 1013 más arriba. La estimación sale de un pronóstico y del GPS, así que puede diferir unos 100 ft o más.</p>
        <p>El anillo de planeo y la grabación usan la altitud del GPS, que es la altura real.</p>
      </div>
    </Sheet>
  );
}
