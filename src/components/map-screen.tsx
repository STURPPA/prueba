"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { NavMapHandle } from "./nav-map";
import { InstrumentBar } from "./instrument-bar";
import { useNav, type MapStyleId } from "./nav-provider";
import { Button, Sheet } from "./sheet";
import { AirportInfo, AirportTitle } from "./airport-details";
import { DirectToPanel, NearestPanel, RoutePanel, toWaypoint } from "./panels";
import { MAP_STYLES } from "@/lib/map-styles";
import { formatCoord, type LatLon } from "@/lib/geo";
import type { Airport } from "@/lib/airports";
import {
  IconCrosshair, IconDirect, IconLayers, IconMinus, IconNearest, IconNorth, IconPlane, IconPlus, IconRecord, IconRoute, IconStop,
} from "./icons";

const NavMap = dynamic(() => import("./nav-map").then((m) => m.NavMap), { ssr: false });

type Panel =
  | { kind: "airport"; airport: Airport }
  | { kind: "point"; point: LatLon }
  | { kind: "direct" | "nearest" | "route" | "layers" }
  | null;

export function MapScreen({ visible }: { visible: boolean }) {
  const nav = useNav();
  const { fix, recording, recordingStart, settings, updateSettings, directTo, addToRoute, startRecording, stopRecording } = nav;
  const mapRef = useRef<NavMapHandle>(null);
  const [follow, setFollow] = useState(true);
  const [trackUp, setTrackUp] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);

  const pickAirport = (a: Airport) => {
    setPanel({ kind: "airport", airport: a });
    setFollow(false);
    mapRef.current?.flyTo(a);
  };

  return (
    <div className={`absolute inset-0 ${visible ? "" : "invisible"}`}>
      <NavMap
        ref={mapRef}
        follow={follow}
        trackUp={trackUp}
        onUserPan={() => setFollow(false)}
        onSelectAirport={(a) => setPanel({ kind: "airport", airport: a })}
        onSelectPoint={(p) => setPanel({ kind: "point", point: p })}
      />

      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <InstrumentBar />

        {recording && recordingStart && <RecordingBadge start={recordingStart} />}

        <div className="flex flex-1 items-start justify-end p-3">
          <div className="pointer-events-auto flex flex-col gap-2">
            <MapButton label={trackUp ? "Track arriba" : "Norte arriba"} onClick={() => setTrackUp((v) => !v)}>
              {trackUp ? <span className="text-[11px] font-bold">TRK</span> : <IconNorth width={20} height={20} className="text-bad" />}
            </MapButton>
            <MapButton label={settings.terrain3d ? "Vista 2D" : "Vista 3D"} active={settings.terrain3d}
              onClick={() => updateSettings({ terrain3d: !settings.terrain3d })}>
              <span className="text-[12px] font-bold">3D</span>
            </MapButton>
            <MapButton label="Capas" onClick={() => setPanel({ kind: "layers" })}><IconLayers width={20} height={20} /></MapButton>
            <MapButton label="Acercar" onClick={() => mapRef.current?.zoomIn()}><IconPlus width={20} height={20} /></MapButton>
            <MapButton label="Alejar" onClick={() => mapRef.current?.zoomOut()}><IconMinus width={20} height={20} /></MapButton>
            <MapButton label="Centrar en el avión" active={follow} disabled={!fix}
              onClick={() => { setFollow(true); if (fix) mapRef.current?.flyTo(fix); }}>
              <IconCrosshair width={20} height={20} />
            </MapButton>
          </div>
        </div>

        <div className="pointer-events-auto grid grid-cols-4 gap-2 px-3 pb-3">
          <Action label="Direct-To" onClick={() => setPanel({ kind: "direct" })} highlight={!!nav.target}><IconDirect /></Action>
          <Action label="Cercanos" onClick={() => setPanel({ kind: "nearest" })}><IconNearest /></Action>
          <Action label="Ruta" onClick={() => setPanel({ kind: "route" })} badge={nav.route.length || undefined}><IconRoute /></Action>
          {recording ? (
            <Action label="Detener" onClick={stopRecording} danger><IconStop /></Action>
          ) : (
            <Action label="Grabar" onClick={startRecording}><IconRecord /></Action>
          )}
        </div>
      </div>

      {panel?.kind === "airport" && (
        <Sheet title={<AirportTitle a={panel.airport} />} onClose={() => setPanel(null)}>
          <div className="mb-4 grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => { directTo(toWaypoint(panel.airport)); setPanel(null); setFollow(true); }}>
              <IconDirect width={18} height={18} /> Direct-To
            </Button>
            <Button onClick={() => { addToRoute(toWaypoint(panel.airport)); setPanel(null); }}>
              <IconRoute width={18} height={18} /> Añadir a ruta
            </Button>
          </div>
          <AirportInfo a={panel.airport} />
        </Sheet>
      )}

      {panel?.kind === "point" && (
        <Sheet title="Punto en el mapa" onClose={() => setPanel(null)}>
          <p className="mb-4 font-mono text-sm text-muted">{formatCoord(panel.point)}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => { directTo({ ...panel.point, name: shortCoord(panel.point) }); setPanel(null); setFollow(true); }}>
              <IconDirect width={18} height={18} /> Direct-To
            </Button>
            <Button onClick={() => { addToRoute({ ...panel.point, name: `WP${nav.route.length + 1}` }); setPanel(null); }}>
              <IconRoute width={18} height={18} /> Añadir a ruta
            </Button>
          </div>
        </Sheet>
      )}

      {panel?.kind === "direct" && <DirectToPanel onClose={() => setPanel(null)} onPick={pickAirport} />}
      {panel?.kind === "nearest" && <NearestPanel onClose={() => setPanel(null)} onPick={pickAirport} />}
      {panel?.kind === "route" && <RoutePanel onClose={() => setPanel(null)} />}
      {panel?.kind === "layers" && (
        <Sheet title="Capas" onClose={() => setPanel(null)}>
          <div className="mb-4 grid grid-cols-2 gap-2">
            {(Object.keys(MAP_STYLES) as MapStyleId[]).map((id) => (
              <button key={id} onClick={() => updateSettings({ mapStyle: id })}
                className={`rounded-xl border px-3 py-3 text-sm font-semibold ${settings.mapStyle === id ? "border-accent bg-accent/10 text-accent" : "border-line bg-surface-2"}`}>
                {MAP_STYLES[id].label}
              </button>
            ))}
          </div>
          <label className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-3 text-sm">
            Mostrar aeródromos pequeños e hidrobases
            <input type="checkbox" className="size-5 accent-[var(--color-accent)]" checked={settings.showAirstrips}
              onChange={(e) => updateSettings({ showAirstrips: e.target.checked })} />
          </label>
        </Sheet>
      )}

      {!fix && visible && (nav.status === "denied" || nav.status === "error") && !panel && (
        <div className="pointer-events-auto absolute inset-x-3 bottom-24 rounded-xl border border-line bg-surface/95 p-3 text-sm">
          <p className="flex items-center gap-2 font-semibold"><IconPlane width={18} height={18} /> Sin posición</p>
          <p className="mt-1 text-muted">
            {nav.status === "denied" ? "Permite la ubicación en tu navegador para ver tu avión." : "No se pudo obtener el GPS."}{" "}
            Puedes probar la app con el modo demo.
          </p>
          <Button className="mt-2 w-full" onClick={() => updateSettings({ demo: true })}>Activar modo demo</Button>
        </div>
      )}
    </div>
  );
}

const shortCoord = (p: LatLon) => `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;

function MapButton({ children, label, onClick, active, disabled }: { children: React.ReactNode; label: string; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={`flex size-11 items-center justify-center rounded-xl border border-line shadow-lg backdrop-blur disabled:opacity-40 ${active ? "bg-accent text-bg" : "bg-surface/90 active:bg-surface-3"}`}>
      {children}
    </button>
  );
}

function Action({ children, label, onClick, highlight, danger, badge }: { children: React.ReactNode; label: string; onClick: () => void; highlight?: boolean; danger?: boolean; badge?: number }) {
  return (
    <button onClick={onClick}
      className={`relative flex flex-col items-center gap-1 rounded-xl border py-2 text-xs font-semibold shadow-lg backdrop-blur active:scale-95 ${
        danger ? "border-bad bg-bad/20 text-bad" : highlight ? "border-route bg-route/20 text-route" : "border-line bg-surface/90"}`}>
      {children}
      {label}
      {badge != null && <span className="absolute top-1 right-2 rounded-full bg-route px-1.5 text-[10px] text-white">{badge}</span>}
    </button>
  );
}

function RecordingBadge({ start }: { start: number }) {
  const [now, setNow] = useState(start);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - start) / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  return (
    <div className="mx-auto mt-2 flex items-center gap-2 rounded-full bg-bad/90 px-3 py-1 text-xs font-bold text-white">
      <span className="size-2 animate-pulse rounded-full bg-white" />
      GRABANDO {hh}:{String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}
    </div>
  );
}
