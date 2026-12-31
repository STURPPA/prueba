"use client";

import { useEffect, useRef, useState } from "react";
import { useNav, type Fix } from "./nav-provider";
import { useOnline } from "./offline-panel";
import { Button, Sheet } from "./sheet";
import { IconDirect } from "./icons";
import { loadJSON, saveJSON } from "@/lib/storage";
import { loadAirports, type Airport } from "@/lib/airports";
import { terrainArea } from "@/lib/terrain";
import { flatVector, glideRing, reachField, tasFromIas, type GlideParams, type GlideRing } from "@/lib/glide";
import { fmt3 } from "@/lib/geo";
import { showCourse } from "@/lib/magnetic";
import type { WindsResponse } from "@/app/api/winds/route";

export type GlideField = { airport: Airport; nm: number; brg: number; spareFt: number };

export type GlideState =
  | { status: "off" }
  | { status: "nofix" }
  | { status: "noalt" }
  | { status: "ok"; ring: GlideRing; fields: GlideField[]; wind: StoredWind | null; params: GlideParams };

type StoredWind = { dir: number; kt: number; lat: number; lon: number; altFt: number; fetched: number; source: string };

const WIND_KEY = "rumbo.glideWind";
/** Viento más viejo que esto no se usa (el pronóstico ya no representa la situación). */
const WIND_MAX_AGE = 6 * 3600e3;

/**
 * Último viento pronosticado en la posición y altitud del avión. Con señal se renueva cada 15 min,
 * al moverse 15 NM o al cambiar 2000 ft; sin señal queda el último descargado (hasta 6 h).
 */
function useGlideWind(fix: Fix | null, enabled: boolean): StoredWind | null {
  const online = useOnline();
  const [wind, setWind] = useState<StoredWind | null>(null);
  const busy = useRef(false);
  useEffect(() => { setWind(loadJSON<StoredWind | null>(WIND_KEY, null)); }, []); // eslint-disable-line react-hooks/set-state-in-effect
  useEffect(() => {
    if (!enabled || !online || !fix || fix.altFt == null || busy.current) return;
    const fresh = wind && Date.now() - wind.fetched < 15 * 60e3 && flatVector(wind, fix).nm < 15 && Math.abs(wind.altFt - fix.altFt) < 2000;
    if (fresh) return;
    busy.current = true;
    const altFt = Math.round(fix.altFt);
    fetch("/api/winds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ points: [{ lat: fix.lat, lon: fix.lon }], altFt, hour: 0 }) })
      .then((r) => r.json() as Promise<WindsResponse>)
      .then((j) => {
        const w = j.winds?.[0];
        if (!w) return;
        const s: StoredWind = { dir: w.dir, kt: w.kt, lat: fix.lat, lon: fix.lon, altFt, fetched: Date.now(), source: j.source };
        saveJSON(WIND_KEY, s);
        setWind(s);
      })
      .catch(() => {})
      // Si falla, no reintentar en cada posición: esperar un minuto.
      .finally(() => { setTimeout(() => { busy.current = false; }, 60e3); });
  }, [fix, enabled, online, wind]);
  // La hora de la última posición sirve de reloj (se actualiza cada segundo).
  if (!enabled || !wind || (fix?.time ?? wind.fetched) - wind.fetched > WIND_MAX_AGE) return null;
  return wind;
}

/** Calcula el anillo de planeo y los campos al alcance, sin red (relieve y aeródromos guardados). */
export function useGlide(): GlideState {
  const { fix, settings } = useNav();
  const on = settings.glideRing;
  const wind = useGlideWind(fix, on && settings.glideWind);
  const [state, setState] = useState<GlideState>({ status: "off" });
  const last = useRef<{ lat: number; lon: number; alt: number; t: number; key: string } | null>(null);
  const running = useRef(false);

  const ratio = Math.max(3, settings.glideRatio || 9);
  const kias = Math.max(30, settings.glideKias || 65);
  const reserveFt = Math.max(0, settings.glideReserveFt ?? 1000);
  const key = `${ratio}|${kias}|${reserveFt}|${wind ? `${wind.dir}/${wind.kt}` : "-"}|${settings.showAirstrips}`;

  useEffect(() => {
    if (!on) { last.current = null; setState({ status: "off" }); return; } // eslint-disable-line react-hooks/set-state-in-effect
    if (!fix) { setState({ status: "nofix" }); return; }
    if (fix.altFt == null) { setState({ status: "noalt" }); return; }
    const l = last.current;
    // Recalcular al moverse ~200 m, cambiar 50 ft, cambiar ajustes o cada 15 s.
    if (l && l.key === key && Date.now() - l.t < 15000 && flatVector(l, fix).nm < 0.1 && Math.abs(l.alt - fix.altFt) < 50) return;
    if (running.current) return;
    running.current = true;
    const o = { lat: fix.lat, lon: fix.lon };
    const params: GlideParams = { altFt: fix.altFt, ratio, kias, reserveFt, wind: wind ? { dir: wind.dir, kt: wind.kt } : null };
    last.current = { ...o, alt: fix.altFt, t: Date.now(), key };
    // Radio máximo posible (sin relieve, con el viento de cola completo) para cargar el relieve y los campos.
    const tas = tasFromIas(kias, fix.altFt);
    const maxNm = Math.min(60, ((Math.max(0, fix.altFt) * ratio) / 6076) * (1 + (wind?.kt ?? 0) / tas) + 1);
    const dLat = maxNm / 60, dLon = maxNm / (60 * Math.cos((o.lat * Math.PI) / 180));
    (async () => {
      try {
        const [area, airports] = await Promise.all([
          terrainArea({ west: o.lon - dLon, east: o.lon + dLon, south: o.lat - dLat, north: o.lat + dLat }).catch(() => null),
          loadAirports().catch(() => [] as Airport[]),
        ]);
        const sample = area?.sample ?? null;
        const ring = glideRing(o, params, sample);
        const fields: GlideField[] = [];
        for (const a of airports) {
          if (a.type === "W" || (!settings.showAirstrips && a.type === "S")) continue;
          if (Math.abs(a.lat - o.lat) > dLat || Math.abs(a.lon - o.lon) > dLon) continue;
          if (flatVector(o, a).nm > ring.maxNm + 0.5) continue;
          const r = reachField(o, a, params, sample);
          if (r.spareFt >= 0) fields.push({ airport: a, ...r });
        }
        fields.sort((x, y) => x.nm - y.nm);
        setState({ status: "ok", ring, fields, wind, params });
      } finally {
        running.current = false;
      }
    })();
  }, [on, fix, key, ratio, kias, reserveFt, wind, settings.showAirstrips]);

  return state;
}

/** GeoJSON del anillo y de los campos alcanzables, para el mapa. */
export function glideGeo(g: GlideState): { ring: GeoJSON.FeatureCollection; fields: GeoJSON.FeatureCollection } {
  if (g.status !== "ok") return { ring: { type: "FeatureCollection", features: [] }, fields: { type: "FeatureCollection", features: [] } };
  return {
    ring: { type: "FeatureCollection", features: g.ring.ring.length > 3 ? [{ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [g.ring.ring] } }] : [] },
    fields: {
      type: "FeatureCollection",
      features: g.fields.map((f) => ({
        type: "Feature",
        properties: { label: `+${Math.round(f.spareFt / 100) * 100} ft` },
        geometry: { type: "Point", coordinates: [f.airport.lon, f.airport.lat] },
      })),
    },
  };
}

const ago = (t: number, now: number) => {
  const m = Math.max(0, Math.round((now - t) / 60000));
  return m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Chip sobre el mapa: cuántos campos quedan al alcance y el más cercano. */
export function GlideChip({ g, onOpen }: { g: GlideState; onOpen: () => void }) {
  if (g.status === "off") return null;
  const text =
    g.status === "nofix" ? "Planeo: esperando posición"
    : g.status === "noalt" ? "Planeo: el GPS no da altitud"
    : g.ring.aglFt != null && g.ring.aglFt < g.params.reserveFt ? "Planeo: bajo la altura de reserva"
    : g.fields.length ? `Planeo: ${g.fields.length} ${g.fields.length === 1 ? "campo" : "campos"} · ${g.fields[0].airport.ident} ${g.fields[0].nm.toFixed(1)} NM`
    : "Planeo: ningún campo al alcance";
  const good = g.status === "ok" && g.fields.length > 0;
  return (
    <button onClick={onOpen}
      className={`pointer-events-auto flex max-w-[17rem] items-center gap-2 rounded-xl border bg-surface/90 px-3 py-2 text-left text-xs font-semibold shadow-lg backdrop-blur ${good ? "border-[#2dd4bf]" : "border-warn text-warn"}`}>
      <span className="size-2.5 shrink-0 rounded-full border-2 border-[#2dd4bf]" />
      <span className="truncate">{text}</span>
    </button>
  );
}

/** Ficha del planeo: campos al alcance con Direct-To y los datos usados en el cálculo. */
export function GlidePanel({ g, onClose, onDirect }: { g: GlideState; onClose: () => void; onDirect: (a: Airport) => void }) {
  const { settings, updateSettings, fix } = useNav();
  const magnetic = settings.magnetic !== false;
  return (
    <Sheet title="Anillo de planeo" onClose={onClose} tall>
      {g.status === "ok" ? (
        <>
          <p className="mb-3 text-sm text-muted">
            Desde {Math.round(g.params.altFt)} ft (GPS){g.ring.aglFt != null ? ` (${g.ring.aglFt} ft sobre el terreno)` : ""} llegas planeando entre {g.ring.minNm.toFixed(1)} y {g.ring.maxNm.toFixed(1)} NM
            {" "}con {g.params.reserveFt} ft de reserva sobre el terreno.
          </p>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Campos al alcance</h3>
          {g.fields.length ? (
            <ul className="mb-4 divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
              {g.fields.slice(0, 12).map((f) => (
                <li key={f.airport.ident} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{f.airport.ident} · {f.airport.name}</span>
                    <span className="block text-xs text-muted">{f.nm.toFixed(1)} NM · {fmt3(fix ? showCourse(f.brg, fix, magnetic) : f.brg)}°{magnetic && fix ? "M" : "T"} · llegas con +{f.spareFt} ft sobre la reserva</span>
                  </span>
                  <Button variant="route" className="!px-3 !py-2" onClick={() => onDirect(f.airport)}><IconDirect width={16} height={16} /> Ir</Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mb-4 rounded-xl bg-bad/15 px-3 py-2 text-sm text-bad">Ningún aeródromo queda dentro del anillo. Busca un terreno apto dentro del área marcada.</p>
          )}
          <div className="mb-4 space-y-1 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted">
            <p>Viento: {g.wind ? `${fmt3(g.wind.dir)}°T / ${g.wind.kt} kt a ${g.wind.altFt} ft · ${ago(g.wind.fetched, fix?.time ?? g.wind.fetched)}${(fix?.time ?? g.wind.fetched) - g.wind.fetched > 30 * 60e3 ? " (último descargado)" : ""}` : settings.glideWind ? "sin dato (se descarga con señal); el anillo se calcula sin viento" : "no se considera"}</p>
            <p>Relieve: {g.ring.terrainGaps ? <span className="text-warn">faltan datos de relieve en parte del área; ahí no se consideran los cerros. Descarga la zona en «Usar sin conexión» con relieve 3D.</span> : "considerado (modelo de ~120 m: las cumbres aisladas pueden ser algo más altas)"}</p>
          </div>
        </>
      ) : (
        <p className="mb-4 text-sm text-muted">{g.status === "noalt" ? "El GPS todavía no entrega altitud. El anillo aparece cuando la tenga." : "Esperando la posición del GPS."}</p>
      )}
      <GlideSettings />
      <label className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
        <span>Mostrar el anillo en el mapa</span>
        <input type="checkbox" checked={settings.glideRing} onChange={(e) => updateSettings({ glideRing: e.target.checked })} className="size-5 accent-accent" />
      </label>
      <p className="mt-3 text-xs text-muted">Es una estimación para decidir rápido, no reemplaza tu juicio: no considera virajes, corrientes descendentes ni la configuración del avión.</p>
    </Sheet>
  );
}

/** Ajustes del avión para el anillo (también en Ajustes). */
export function GlideSettings() {
  const { settings, updateSettings } = useNav();
  const num = (v: string, min: number, max: number, def: number) => { const n = parseFloat(v.replace(",", ".")); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  return (
    <section className="space-y-2 rounded-xl bg-surface-2 p-3">
      <p className="text-xs font-semibold tracking-wider text-muted uppercase">Planeo de tu avión</p>
      <div className="grid grid-cols-3 gap-2 text-xs">
        <label className="block">
          <span className="text-muted">Relación (x:1)</span>
          <input type="number" inputMode="decimal" min={3} max={40} step={0.5} defaultValue={settings.glideRatio}
            onBlur={(e) => updateSettings({ glideRatio: num(e.target.value, 3, 40, 9) })}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm outline-none focus:border-accent" />
        </label>
        <label className="block">
          <span className="text-muted">Mejor planeo (KIAS)</span>
          <input type="number" inputMode="numeric" min={30} max={200} defaultValue={settings.glideKias}
            onBlur={(e) => updateSettings({ glideKias: num(e.target.value, 30, 200, 65) })}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm outline-none focus:border-accent" />
        </label>
        <label className="block">
          <span className="text-muted">Reserva (ft AGL)</span>
          <input type="number" inputMode="numeric" min={0} max={3000} step={100} defaultValue={settings.glideReserveFt}
            onBlur={(e) => updateSettings({ glideReserveFt: num(e.target.value, 0, 3000, 1000) })}
            className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm outline-none focus:border-accent" />
        </label>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span>Considerar el viento pronosticado</span>
        <input type="checkbox" checked={settings.glideWind} onChange={(e) => updateSettings({ glideWind: e.target.checked })} className="size-5 accent-accent" />
      </label>
      <p className="text-xs text-muted">Por defecto, un Cessna 172: 9:1 a 65 KIAS. La reserva es la altura con la que quieres llegar sobre el terreno para el circuito; también se exige al cruzar cerros.</p>
    </section>
  );
}
