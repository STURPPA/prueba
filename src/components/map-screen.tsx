"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import type { NavMapHandle } from "./nav-map";
import { InstrumentBar } from "./instrument-bar";
import { AltimeterPanel, useAltimeter } from "./altimeter";
import { ReplayBar } from "./replay-bar";
import { ChartOverlayChip } from "./chart-overlay-controls";
import { useNav } from "./nav-provider";
import { Button, Sheet } from "./sheet";
import { AirportInfo, AirportTitle, type AirportTab } from "./airport-details";
import { DirectToPanel, NearestPanel, RoutePanel, toWaypoint } from "./panels";
import { RouteEditor } from "./route-editor";
import { AipCharts } from "./aip-charts";
import { AeroInfo } from "./aero-info";
import { LayersPanel } from "./layers-panel";
import type { OverlayProps } from "@/lib/kml";
import { decodeRoute } from "@/lib/route-share";
import type { Waypoint } from "./nav-provider";
import { DEFAULT_POSITION, formatCoord, type LatLon } from "@/lib/geo";
import { loadAirports, type Airport } from "@/lib/airports";
import {
  IconClose, IconCrosshair, IconDirect, IconLayers, IconMinus, IconNearest, IconNorth, IconPlane, IconPlus, IconRecord, IconRoute, IconStop, IconWind, IconDownload,
  IconSun, IconMoon, IconPanelLeft, IconGlide, IconMore, IconUp,
} from "./icons";

import { OfflinePanel, useOnline } from "./offline-panel";
import { EmergencyPanel } from "./emergency-panel";
import { GlideChip, GlidePanel, glideGeo, useGlide } from "./glide";
import { useProcPreview } from "@/lib/proc-preview";
const WindyPanel = dynamic(() => import("./windy-panel").then((m) => m.WindyPanel), { ssr: false });
const NavMap = dynamic(() => import("./nav-map").then((m) => m.NavMap), { ssr: false });

type Panel =
  | { kind: "airport"; airport: Airport; tab?: AirportTab }
  | { kind: "point"; point: LatLon; name?: string }
  | { kind: "import"; wps: Omit<Waypoint, "id">[] }
  | { kind: "feature"; props: OverlayProps; point: LatLon | null }
  | { kind: "direct" | "nearest" | "route" | "layers" | "sos" | "glide" | "alt" }
  | { kind: "windy"; center: LatLon }
  | { kind: "offline" }
  | null;

export function MapScreen({ visible }: { visible: boolean }) {
  const nav = useNav();
  const { fix, recording, recordingStart, settings, updateSettings, directTo, addToRoute, startRecording, stopRecording } = nav;
  const online = useOnline();
  const mapRef = useRef<NavMapHandle>(null);
  const [follow, setFollow] = useState(true);
  const [trackUp, setTrackUp] = useState(false);
  const [panel, setPanel] = useState<Panel>(null);
  const [moreTools, setMoreTools] = useState(false);
  const [gpsHintClosed, setGpsHintClosed] = useState(false);
  const glide = useGlide();
  const alt = useAltimeter();
  const glideMap = useMemo(() => glideGeo(glide), [glide]);
  // Mientras se mira la vista previa de una SID/STAR/IAC, el mapa no sigue al avión y el panel de ruta del celular se esconde.
  const previewing = !!useProcPreview();

  // Al empezar a repetir un vuelo, el mapa sigue al avión de la repetición.
  const replayId = nav.replay?.flightId;
  useEffect(() => {
    if (replayId) setFollow(true); // eslint-disable-line react-hooks/set-state-in-effect
  }, [replayId]);

  // Ruta recibida por enlace o código QR (/?ruta=...).
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get("ruta");
    if (!code) return;
    const wps = decodeRoute(code);
    window.history.replaceState(null, "", "/");
    if (wps) setPanel({ kind: "import", wps }); // eslint-disable-line react-hooks/set-state-in-effect
  }, []);

  // Al añadir puntos a la ruta sin estar siguiendo al avión, encuadrar la ruta completa.
  const routeLen = nav.route.length;
  // Empieza en 0: al abrir la app con una ruta guardada, también se encuadra.
  const prevLen = useRef(0);
  const firstId = nav.route[0]?.id;
  const prevFirst = useRef(firstId);
  useEffect(() => {
    // También al reemplazar la ruta entera (p. ej. al cargar un procedimiento del AIP).
    const grew = routeLen > prevLen.current;
    const replaced = !!firstId && !!prevFirst.current && firstId !== prevFirst.current && routeLen > 1;
    prevLen.current = routeLen;
    prevFirst.current = firstId;
    // Durante la vista previa de un procedimiento manda su encuadre; al cerrarla el mapa vuelve a la ruta.
    if ((grew || replaced) && (!fix || !follow) && !previewing) mapRef.current?.fitTo(nav.route);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeLen, firstId, nav.route, fix, follow]);

  const importRoute = async (wps: Omit<Waypoint, "id">[]) => {
    // Recuperar el nombre completo de cada aeródromo, que no viaja en el enlace.
    const list = await loadAirports().catch(() => [] as Airport[]);
    const byId = new Map(list.map((a) => [a.ident, a]));
    const named = wps.map((w) => (w.ident && byId.has(w.ident) ? { ...w, name: byId.get(w.ident)!.name } : w));
    nav.replaceRoute(named);
    setFollow(false);
    mapRef.current?.fitTo(named);
    setPanel(null);
  };

  /** Abre la ficha de un aeródromo por su OACI, en una pestaña (atajos de Clima y Cartas del panel de ruta). */
  const openAirport = async (ident: string, tab?: AirportTab) => {
    const list = await loadAirports().catch(() => [] as Airport[]);
    const a = list.find((x) => x.ident === ident);
    if (a) setPanel({ kind: "airport", airport: a, tab });
  };

  const pickAirport = (a: Airport) => {
    setPanel({ kind: "airport", airport: a });
    setFollow(false);
    mapRef.current?.flyTo(a);
  };

  return (
    <div className={`absolute inset-0 flex ${nav.replay ? "[--dock-h:176px]" : ""} ${visible ? "" : "invisible"}`}>
      {settings.routePanel && (
        <aside className="pt-safe hidden w-[380px] shrink-0 flex-col border-r border-line bg-bg md:flex lg:w-[400px]">
          <div className="flex items-center gap-3 pt-4 pr-3 pb-1 pl-5">
            <h1 className="flex-1 text-2xl font-bold tracking-tight">Ruta</h1>
            <button onClick={() => updateSettings({ routePanel: false })} aria-label="Ocultar el panel de ruta" title="Ocultar el panel (mapa a pantalla completa)"
              className="flex min-h-11 items-center gap-2 rounded-xl bg-surface-2 px-3 text-sm font-semibold text-muted active:bg-surface-3">
              <IconPanelLeft width={20} height={20} /> Ocultar
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <RouteEditor onNavigate={() => setFollow(true)} onOpenAirport={openAirport} />
          </div>
        </aside>
      )}
      <div className="relative min-w-0 flex-1">
      <NavMap
        ref={mapRef}
        follow={follow && !previewing}
        trackUp={trackUp}
        onUserPan={() => setFollow(false)}
        onSelectAirport={(a) => setPanel({ kind: "airport", airport: a })}
        onSelectPoint={(p, name) => setPanel({ kind: "point", point: p, name })}
        onSelectFeature={(f) => setPanel({ kind: "feature", ...f })}
        glide={glideMap}
      />

      <div className="pointer-events-none absolute inset-0 flex flex-col">
        <InstrumentBar alt={alt} onAlt={() => setPanel({ kind: "alt" })} />

        {recording && recordingStart && <RecordingBadge start={recordingStart} />}

        <div className="flex min-h-0 flex-1 items-stretch justify-between gap-2 p-3">
          <div className="flex min-w-0 flex-col items-start gap-2">
            {!settings.routePanel && (
              <button onClick={() => updateSettings({ routePanel: true })}
                className="float pointer-events-auto hidden min-h-13 items-center gap-2 rounded-2xl px-4 text-[15px] font-semibold active:bg-surface-3 md:flex">
                <IconPanelLeft width={20} height={20} /> Ruta
                {nav.route.length > 0 && <span className="rounded-full bg-route px-2 text-xs text-on-route">{nav.route.length}</span>}
              </button>
            )}
            <ChartOverlayChip />
            <GlideChip g={glide} onOpen={() => setPanel({ kind: "glide" })} />
          </div>
          {/* Vista y capas arriba; zoom y centrar abajo, cerca del pulgar. */}
          <div className="pointer-events-auto -my-3 -mr-3 ml-auto flex shrink-0 flex-col justify-between gap-3 overflow-y-auto p-3 [scrollbar-width:none]">
            <div className="float flex shrink-0 flex-col rounded-2xl p-1">
              <MapButton label={trackUp ? "Track arriba (toca para norte arriba)" : "Norte arriba (toca para track arriba)"} caption={trackUp ? "Track" : "Norte"} onClick={() => setTrackUp((v) => !v)}>
                {trackUp ? <span className="text-[13px] font-bold">TRK</span> : <IconNorth width={22} height={22} className="text-bad" />}
              </MapButton>
              <MapButton label={settings.terrain3d ? "Pasar a vista 2D" : "Pasar a vista 3D"} caption="Vista" active={settings.terrain3d}
                onClick={() => updateSettings({ terrain3d: !settings.terrain3d })}>
                <span className="text-[14px] font-bold">{settings.terrain3d ? "3D" : "2D"}</span>
              </MapButton>
              <MapButton label="Capas del mapa" caption="Capas" onClick={() => setPanel({ kind: "layers" })}><IconLayers width={22} height={22} /></MapButton>
              {/* En el celular no cabe todo: lo menos usado se abre con «Más». Lo que está encendido o avisa algo se ve siempre. */}
              <MapButton more={!moreTools} label="Viento (Windy)" caption="Viento" onClick={() => setPanel({ kind: "windy", center: mapRef.current?.getCenter() ?? fix ?? DEFAULT_POSITION })}><IconWind width={22} height={22} /></MapButton>
              {settings.mode !== "sim" && <MapButton more={!moreTools && online} label={online ? "Usar sin conexión" : "Sin señal"} caption={online ? "Offline" : "Sin señal"} warn={!online} onClick={() => setPanel({ kind: "offline" })}><IconDownload width={22} height={22} /></MapButton>}
              <MapButton more={!moreTools && !settings.glideRing} label={settings.glideRing ? "Ocultar el anillo de planeo" : "Mostrar el anillo de planeo (hasta dónde llegas sin motor)"} caption="Planeo" active={settings.glideRing}
                onClick={() => updateSettings({ glideRing: !settings.glideRing })}>
                <IconGlide width={22} height={22} />
              </MapButton>
              <MapButton more={!moreTools} label={settings.theme === "dia" ? "Pasar a modo noche" : "Pasar a modo día"} caption={settings.theme === "dia" ? "Noche" : "Día"}
                onClick={() => updateSettings({ theme: settings.theme === "dia" ? "noche" : "dia" })}>
                {settings.theme === "dia" ? <IconMoon width={22} height={22} /> : <IconSun width={22} height={22} />}
              </MapButton>
              <button aria-label={moreTools ? "Mostrar menos botones" : "Más botones: viento, offline, planeo y día/noche"} aria-expanded={moreTools} onClick={() => setMoreTools((v) => !v)}
                className="flex size-11 items-center justify-center rounded-xl text-muted active:bg-surface-3 md:hidden">
                {moreTools ? <IconUp width={22} height={22} /> : <IconMore width={22} height={22} />}
              </button>
              <MapButton label="Emergencia: códigos, 121.5, salvamento y aeródromo más cercano" onClick={() => setPanel({ kind: "sos" })}>
                <span className="text-[14px] font-extrabold text-bad">SOS</span>
              </MapButton>
            </div>
            <div className="float flex shrink-0 flex-col rounded-2xl p-1">
              {/* Con «Más» abierto en un celular no caben; para el zoom están los dos dedos. */}
              <MapButton more={moreTools} label="Acercar" onClick={() => mapRef.current?.zoomIn()}><IconPlus width={24} height={24} /></MapButton>
              <MapButton more={moreTools} label="Alejar" onClick={() => mapRef.current?.zoomOut()}><IconMinus width={24} height={24} /></MapButton>
              <MapButton label="Centrar en el avión" active={follow} disabled={!fix}
                onClick={() => { setFollow(true); if (fix) mapRef.current?.flyTo(fix); }}>
                <IconCrosshair width={24} height={24} />
              </MapButton>
            </div>
          </div>
        </div>

        {nav.replay ? <ReplayBar /> : (
        <div className="float pointer-events-auto mx-3 mb-3 grid grid-cols-4 gap-1 rounded-3xl p-1.5 md:mx-auto md:w-[min(500px,calc(100%-24px))] md:grid-cols-3">
          <Action label="Direct-To" onClick={() => setPanel({ kind: "direct" })} highlight={!!nav.target}><IconDirect /></Action>
          <Action label="Cercanos" onClick={() => setPanel({ kind: "nearest" })}><IconNearest /></Action>
          <Action label="Ruta" className="md:hidden" onClick={() => setPanel({ kind: "route" })} badge={nav.route.length || undefined}><IconRoute /></Action>
          {recording ? (
            <Action label="Detener" onClick={stopRecording} danger><IconStop /></Action>
          ) : (
            <Action label="Grabar" onClick={startRecording}><IconRecord /></Action>
          )}
        </div>
        )}
      </div>

      {panel?.kind === "airport" && (
        <Sheet full title={<AirportTitle a={panel.airport} />} onClose={() => setPanel(null)} actions={
          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => { directTo(toWaypoint(panel.airport)); setPanel(null); setFollow(true); }}>
              <IconDirect width={18} height={18} /> Direct-To
            </Button>
            <Button onClick={() => { addToRoute(toWaypoint(panel.airport)); setPanel(null); }}>
              <IconRoute width={18} height={18} /> Añadir a ruta
            </Button>
          </div>
        }>
          <AirportInfo key={`${panel.airport.ident}:${panel.tab ?? ""}`} a={panel.airport} tab={panel.tab} />
        </Sheet>
      )}

      {panel?.kind === "point" && (
        <Sheet title={panel.name ? `${panel.name} · punto AIP` : "Punto en el mapa"} onClose={() => setPanel(null)}>
          <p className="mb-4 font-mono text-sm text-muted">{formatCoord(panel.point)}</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => { directTo(panel.name ? { ...panel.point, name: panel.name, ident: panel.name } : { ...panel.point, name: shortCoord(panel.point) }); setPanel(null); setFollow(true); }}>
              <IconDirect width={18} height={18} /> Direct-To
            </Button>
            <Button onClick={() => { addToRoute(panel.name ? { ...panel.point, name: panel.name, ident: panel.name } : { ...panel.point, name: `WP${nav.route.length + 1}` }); setPanel(null); }}>
              <IconRoute width={18} height={18} /> Añadir a ruta
            </Button>
          </div>
        </Sheet>
      )}

      {panel?.kind === "feature" && (
        <Sheet title={
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{panel.props.name || "Sin nombre"}</h2>
            <p className="flex items-center gap-1.5 truncate text-xs text-muted">
              <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: panel.props.color }} />
              {panel.props.folder}
            </p>
          </div>
        } onClose={() => setPanel(null)}>
          {panel.point && (
            <div className="mb-4 grid grid-cols-2 gap-2">
              <Button variant="route" onClick={() => { directTo({ ...panel.point!, name: panel.props.name || "Punto" }); setPanel(null); setFollow(true); }}>
                <IconDirect width={18} height={18} /> Direct-To
              </Button>
              <Button onClick={() => { addToRoute({ ...panel.point!, name: panel.props.name || `WP${nav.route.length + 1}` }); setPanel(null); }}>
                <IconRoute width={18} height={18} /> Añadir a ruta
              </Button>
            </div>
          )}
          {panel.point && <p className="mb-3 font-mono text-xs text-muted">{formatCoord(panel.point)}</p>}
          {/^SC[A-Z]{2}\b/.test(panel.props.name) && (
            <div className="mb-4 space-y-4"><AeroInfo icao={panel.props.name.slice(0, 4)} /><AipCharts icao={panel.props.name.slice(0, 4)} /></div>
          )}
          <FeatureDescription text={panel.props.desc} />
        </Sheet>
      )}

      {panel?.kind === "import" && (
        <Sheet title="Ruta recibida" onClose={() => setPanel(null)}>
          <p className="mb-3 text-sm text-muted">
            {panel.wps.length} puntos: <span className="font-mono text-text">{panel.wps.map((w) => w.ident ?? w.name).join(" → ")}</span>
          </p>
          {nav.route.length > 0 && <p className="mb-3 text-xs text-warn">Reemplazará la ruta que tienes ahora ({nav.route.length} puntos).</p>}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => importRoute(panel.wps)}>Guardar ruta</Button>
            <Button onClick={() => setPanel(null)}>Descartar</Button>
          </div>
        </Sheet>
      )}

      {panel?.kind === "direct" && <DirectToPanel onClose={() => { setPanel(null); setFollow(true); }} onPick={pickAirport} />}
      {panel?.kind === "nearest" && <NearestPanel onClose={() => setPanel(null)} onPick={pickAirport} />}
      {panel?.kind === "route" && <div className={previewing ? "hidden" : "contents"}><RoutePanel onClose={() => setPanel(null)} onOpenAirport={openAirport} /></div>}
      {panel?.kind === "sos" && <EmergencyPanel altFt={alt?.ft ?? null} onClose={() => setPanel(null)} onDirect={() => { setPanel(null); setFollow(true); }} />}
      {panel?.kind === "alt" && <AltimeterPanel est={alt} onClose={() => setPanel(null)} />}
      {panel?.kind === "glide" && <GlidePanel g={glide} onClose={() => setPanel(null)} onDirect={(a) => { directTo(toWaypoint(a)); setPanel(null); setFollow(true); }} />}
      {panel?.kind === "layers" && <LayersPanel onClose={() => setPanel(null)} />}
      {panel?.kind === "offline" && <OfflinePanel onClose={() => setPanel(null)} getBounds={() => mapRef.current?.getBounds() ?? null} />}
      {panel?.kind === "windy" && <WindyPanel center={panel.center} onClose={() => setPanel(null)} />}

      {!fix && visible && (nav.status === "denied" || nav.status === "error") && !panel && !gpsHintClosed && (
        <div className="pointer-events-auto absolute inset-x-3 bottom-24 rounded-2xl md:left-auto md:w-96 border border-line bg-surface p-4 shadow-2xl text-sm">
          <p className="flex items-center gap-2 font-semibold">
            <IconPlane width={18} height={18} /> Sin posición
            <button onClick={() => setGpsHintClosed(true)} className="ml-auto text-muted" aria-label="Cerrar aviso"><IconClose width={18} height={18} /></button>
          </p>
          <p className="mt-1 text-muted">
            {nav.status === "denied" ? "Permite la ubicación en tu navegador para ver tu avión." : "No se pudo obtener el GPS."}{" "}
            Puedes probar la app con el modo demo.
          </p>
          <Button className="mt-2 w-full" onClick={() => updateSettings({ demo: true })}>Activar modo demo</Button>
        </div>
      )}
      {!fix && visible && nav.status === "simwait" && !panel && !gpsHintClosed && (
        <div className="pointer-events-auto absolute inset-x-3 bottom-24 rounded-2xl md:left-auto md:w-96 border border-line bg-surface p-4 shadow-2xl text-sm">
          <p className="flex items-center gap-2 font-semibold">
            <IconPlane width={18} height={18} /> Esperando el simulador
            <button onClick={() => setGpsHintClosed(true)} className="ml-auto text-muted" aria-label="Cerrar aviso"><IconClose width={18} height={18} /></button>
          </p>
          <p className="mt-1 text-muted">Abre el puente (iniciar.bat) en el PC del simulador y entra a un vuelo. Las instrucciones y la descarga están en <a href="/perfil" className="text-accent">Ajustes</a>.</p>
        </div>
      )}
      </div>
    </div>
  );
}

/** Texto de la descripción con los enlaces clicables (el texto siempre se muestra escapado). */
function FeatureDescription({ text }: { text: string }) {
  if (!text) return null;
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <p className="text-sm leading-relaxed whitespace-pre-line text-text/90 break-words">
      {parts.map((p, i) =>
        /^https?:\/\//.test(p) ? (
          <a key={i} href={p} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">{p.replace(/^https?:\/\/(www\.)?/, "").slice(0, 40)}</a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  );
}

const shortCoord = (p: LatLon) => `${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}`;

/** Botón dentro de un grupo flotante. «more»: escondido en el celular mientras no se abra «Más». */
function MapButton({ children, label, caption, onClick, active, disabled, warn, more }: { children: React.ReactNode; label: string; caption?: string; onClick: () => void; active?: boolean; disabled?: boolean; warn?: boolean; more?: boolean }) {
  return (
    <button aria-label={label} title={label} onClick={onClick} disabled={disabled}
      className={`${more ? "hidden md:flex" : "flex"} size-11 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl disabled:opacity-40 md:w-14 ${caption ? "md:h-[50px]" : ""} ${
        active ? "bg-accent text-bg" : warn ? "bg-warn text-bg" : "active:bg-surface-3"}`}>
      {children}
      {caption && <span className="hidden text-[11px] leading-none font-semibold md:block">{caption}</span>}
    </button>
  );
}

function Action({ children, label, onClick, highlight, danger, badge, className = "" }: { children: React.ReactNode; label: string; onClick: () => void; highlight?: boolean; danger?: boolean; badge?: number; className?: string }) {
  return (
    <button onClick={onClick}
      className={`${className} relative flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-[18px] text-xs font-semibold transition-transform active:scale-95 lg:flex-row lg:gap-2.5 lg:text-[15px] ${
        danger ? "bg-bad/20 text-bad" : highlight ? "bg-route text-on-route" : "active:bg-surface-3"}`}>
      {children}
      {label}
      {badge != null && <span className="absolute top-1 right-[calc(50%-1.6rem)] min-w-5 rounded-full bg-route px-1 text-center text-[11px] leading-5 font-bold text-on-route">{badge}</span>}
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
    <div className="mx-auto mt-2 flex items-center gap-2 rounded-full bg-[#c9183a] px-3.5 py-1.5 font-mono text-sm font-semibold text-white shadow-lg">
      <span className="size-2 animate-pulse rounded-full bg-white" />
      Grabando {hh}:{String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}
    </div>
  );
}
