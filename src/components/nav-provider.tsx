"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { bearingDeg, destination, distanceNm, norm360, DEFAULT_POSITION, MS_TO_KT, M_TO_FT, type LatLon } from "@/lib/geo";
import { loadJSON, saveJSON } from "@/lib/storage";
import { cleanTrack, flightStats } from "@/lib/flight-stats";
import { sampleAt, skipGap } from "@/lib/replay";
import { sameFlight } from "@/lib/gpx";
import { nativeTrack, type NativePoint } from "@/lib/native-track";
import { phoneLink, type LinkInfo, type LinkRole } from "@/lib/phone-link";
import { filterFix, newFilter } from "@/lib/gps-filter";
import { findInRoute, followRoute, isFlying, joinIndex, keepIds, startsHere, type FollowState } from "@/lib/route-follow";
import type { AltRef } from "@/lib/altimetry";
import { DEFAULT_FPL, type FplAircraft } from "@/lib/fpl";

export type GpsStatus = "off" | "searching" | "ok" | "denied" | "error" | "demo" | "sim" | "simwait" | "replay";

export type Fix = LatLon & {
  altFt: number | null;
  gsKt: number | null;
  trk: number | null;
  accuracyM: number | null;
  time: number;
  /** Solo con Flight Simulator: velocidad vertical y velocidad indicada. */
  vsFpm?: number;
  iasKt?: number;
  /** Posición estimada con la última velocidad y rumbo, mientras el GPS no entrega una nueva. */
  estimated?: boolean;
};

export type Waypoint = LatLon & {
  id: string;
  name: string;
  ident?: string;
  /** Restricción o función del punto en un procedimiento (p. ej. «IAF · 6900 FT+»). */
  note?: string;
  /** Procedimiento del AIP del que viene el punto. */
  proc?: "SID" | "STAR" | "IAC" | "AWY";
  /** Punto de comienzo tomado de la posición del avión («Mi posición»). */
  here?: boolean;
  /** Altitud (ft) del tramo que llega a este punto, puesta a mano; manda sobre la automática. */
  legAltFt?: number;
  /** Altitud (ft) calculada para ese tramo (terreno + nivel de crucero, o el perfil del procedimiento). */
  autoAltFt?: number;
};

export type TrackPoint = [lon: number, lat: number, altFt: number | null, time: number];

export type Flight = {
  id: string;
  start: number;
  end: number;
  distNm: number;
  maxAltFt: number | null;
  maxGsKt: number | null;
  points: TrackPoint[];
};

/** Repetición de un vuelo grabado sobre el mapa. */
export type Replay = {
  flightId: string;
  /** Traza limpia (sin saltos del GPS) que se reproduce. */
  points: TrackPoint[];
  start: number;
  end: number;
  /** Hora del vuelo que se está mostrando. */
  t: number;
  playing: boolean;
  /** Veces más rápido que el vuelo real. */
  speed: number;
};

export type MapStyleId = "oscuro" | "claro" | "topo" | "satelite";

export type Settings = {
  demo: boolean;
  mapStyle: MapStyleId;
  showAirstrips: boolean;
  terrain3d: boolean;
  /** Velocidad verdadera planificada, en nudos, para calcular tiempos de ruta. */
  plannedTas: number;
  /** Altitud de crucero planificada, en pies, para el viento en ruta. */
  plannedAltFt: number;
  /** Capas o carpetas de capas ocultas: "idCapa" o "idCapa::carpeta". */
  hiddenLayers: string[];
  /** Versión de las capas ocultas por omisión ya aplicadas a este dispositivo. */
  layerDefaults?: number;
  /** Superponer en el mapa la carta del aeródromo de salida. */
  chartOverlay: boolean;
  /** Opacidad de la carta superpuesta (0–1). */
  chartOpacity: number;
  /** Carta elegida a mano (url); null = automática (las visuales del aeródromo de salida). */
  chartPick: string | null;
  /** Mostrar los puntos significativos del AIP de Chile en el mapa. */
  showAipPoints: boolean;
  /** "ruta": solo las zonas que cruza la ruta o el Direct-To; "todas": todas las zonas. */
  zoneMode: "ruta" | "todas";
  /** Tomar la posición de Microsoft Flight Simulator (puente en el PC) en vez del GPS. */
  sim: boolean;
  /** Dirección del puente; vacía = automática. */
  simUrl: string;
  /** Modo de uso elegido en la bienvenida: vuelo real o Flight Simulator. null = aún no elegido. */
  mode: AppMode | null;
  /** Mostrar la bienvenida (elegir modo) cada vez que se abre la app. */
  askMode: boolean;
  /** Colores de la app: "noche" (oscuro, por defecto) o "dia" (claro, para leer al sol). */
  theme: "noche" | "dia";
  /** En iPad y PC: panel de la ruta abierto a la izquierda del mapa. */
  routePanel: boolean;
  /** Rumbos magnéticos (°M, por defecto) o verdaderos (°T). */
  magnetic: boolean;
  /** Viento cruzado máximo de tu avión (kt), para avisar en «Viento en pista». */
  xwindMaxKt: number;
  /** Datos de la aeronave para el plan de vuelo (FPL). */
  fpl: FplAircraft;
  /** Mostrar en el mapa el anillo de planeo (hasta dónde se llega sin motor). */
  glideRing: boolean;
  /** Relación de planeo del avión (9 = 9:1). */
  glideRatio: number;
  /** Velocidad indicada de mejor planeo (kt). */
  glideKias: number;
  /** Altura sobre el terreno con la que hay que llegar (circuito/aproximación), en ft. */
  glideReserveFt: number;
  /** Considerar el viento pronosticado en el anillo. */
  glideWind: boolean;
  /** Altitud de cada tramo calculada sola según terreno, rumbo y procedimientos. */
  autoAlt: boolean;
  /** Altitud máxima (ft) que se recomienda según el viento. */
  maxAltFt: number;
  /** Referencia de la altitud estimada de altímetro, o "gps" para ver solo la del GPS. */
  altRef: AltRef;
};

export type AppMode = "nav" | "sim";

type NavState = {
  /** Ya se leyó lo guardado en el dispositivo. */
  hydrated: boolean;
  /** Cambia entre vuelo real y simulador (y la fuente de posición). */
  setMode: (mode: AppMode) => void;
  fix: Fix | null;
  status: GpsStatus;
  target: Waypoint | null;
  route: Waypoint[];
  recording: TrackPoint[] | null;
  recordingStart: number | null;
  flights: Flight[];
  settings: Settings;
  /** Distancia y rumbo al objetivo activo, si hay posición. */
  toTarget: { distNm: number; brg: number } | null;
  directTo: (wp: Omit<Waypoint, "id"> | null) => void;
  addToRoute: (wp: Omit<Waypoint, "id">) => void;
  removeFromRoute: (id: string) => void;
  moveInRoute: (id: string, delta: -1 | 1) => void;
  clearRoute: () => void;
  /** Sigue la ruta hacia ese punto; sin índice, elige el tramo que corresponde a la posición del avión. */
  activateRoute: (index?: number) => void;
  /** Pone la posición actual del avión como comienzo de la ruta. */
  startFromHere: () => void;
  /** Índice del punto activo en la ruta (los anteriores ya se volaron), o −1 si no se está siguiendo. */
  activeIdx: number;
  /** Cambia la ruta entera. Si se estaba siguiendo, se sigue desde donde va el avión. */
  replaceRoute: (wps: Omit<Waypoint, "id">[], opts?: { rejoin?: boolean }) => void;
  /** Cambia datos de un punto de la ruta sin cambiar su id (p. ej. la altitud de su tramo). */
  updateWaypoint: (id: string, patch: Partial<Omit<Waypoint, "id">>) => void;
  startRecording: () => void;
  stopRecording: () => Promise<void>;
  deleteFlight: (id: string) => void;
  /** Agrega vuelos de un GPX. Devuelve cuántos eran nuevos (los que ya estaban no se repiten). */
  importFlights: (list: Omit<Flight, "id">[]) => number;
  /** Vuelo grabado que se está repitiendo en el mapa (la posición sale de él, no del GPS). */
  replay: Replay | null;
  startReplay: (flightId: string) => void;
  stopReplay: () => void;
  /** Cambia hora, pausa o velocidad de la repetición. */
  updateReplay: (patch: Partial<Pick<Replay, "t" | "playing" | "speed">>) => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** Enlace con el GPS del iPhone; null si esta app no lo trae (navegador o versión anterior). */
  link: LinkInfo | null;
  setLinkRole: (role: LinkRole) => void;
};

const NavContext = createContext<NavState | null>(null);

export function useNav() {
  const ctx = useContext(NavContext);
  if (!ctx) throw new Error("useNav debe usarse dentro de NavProvider");
  return ctx;
}

/** Última posición, si es reciente (la guardada de otro día no sirve para partir una ruta). */
const recent = (f: Fix | null) => (f && Math.abs(Date.now() - f.time) < 60000 ? f : null);

/** Punto de comienzo en la posición del avión, con la hora en que se tomó. */
function herePoint(f: Fix): Waypoint {
  const hhmm = new Date().toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false });
  return { id: uid(), lat: f.lat, lon: f.lon, name: `Mi posición ${hhmm}`, here: true };
}

const uid = () => Math.random().toString(36).slice(2, 10);
const DEFAULT_SETTINGS: Settings = { demo: false, mapStyle: "satelite", showAirstrips: true, terrain3d: true, plannedTas: 100, plannedAltFt: 4500, hiddenLayers: [], showAipPoints: false, chartOverlay: true, chartOpacity: 0.55, chartPick: null, zoneMode: "ruta", sim: false, simUrl: "", mode: null, askMode: false, theme: "noche", routePanel: true, magnetic: true, xwindMaxKt: 15, fpl: DEFAULT_FPL, glideRing: false, glideRatio: 9, glideKias: 65, glideReserveFt: 1000, glideWind: true, autoAlt: true, maxAltFt: 10000, altRef: "auto" };

export function NavProvider({ children }: { children: React.ReactNode }) {
  const [hydrated, setHydrated] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [status, setStatus] = useState<GpsStatus>("off");
  const [target, setTarget] = useState<Waypoint | null>(null);
  const [route, setRoute] = useState<Waypoint[]>([]);
  const [recording, setRecording] = useState<TrackPoint[] | null>(null);
  const [recordingStart, setRecordingStart] = useState<number | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [replay, setReplay] = useState<Replay | null>(null);
  const replaying = !!replay;
  const lastFix = useRef<Fix | null>(null);
  const nativeOn = useRef(false);

  // Cargar estado persistido una vez montado en el navegador.
  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- lectura única de localStorage tras montar */
    setTarget(loadJSON("rumbo.target", null));
    setRoute(loadJSON("rumbo.route", []));
    setFlights(loadJSON("rumbo.flights", []));
    const saved = { ...DEFAULT_SETTINGS, ...loadJSON<Partial<Settings>>("rumbo.settings", {}) };
    // La capa de aeródromos cambió de identificador: conservar las carpetas ocultas.
    saved.hiddenLayers = saved.hiddenLayers.map((h) => h.replace(/^finalcorto(?=::|$)/, "aerodromos-chile").replace(/::Aeródromos Chile @finalcorto\.xlsx$/, "::Aeródromos"));
    // Las zonas que solo prohíben drones (AIP ENR 5.1) empiezan ocultas, también para quien ya usaba la app.
    if ((saved.layerDefaults ?? 0) < 1) {
      saved.hiddenLayers = [...new Set([...saved.hiddenLayers, "aerodromos-chile::Zonas solo drones (RPAS)"])];
      saved.layerDefaults = 1;
    }
    // Abierto desde el puente del simulador (…/?sim=1): activar Flight Simulator.
    if (new URLSearchParams(location.search).get("sim") === "1") Object.assign(saved, { sim: true, demo: false, mode: "sim" });
    // El modo manda sobre la fuente de posición.
    if (saved.mode) saved.sim = saved.mode === "sim";
    setSettings(saved);
    const rec = loadJSON<{ start: number; points: TrackPoint[] } | null>("rumbo.recording", null);
    if (rec) {
      setRecording(rec.points);
      setRecordingStart(rec.start);
    }
    lastFix.current = loadJSON("rumbo.lastFix", null);
    setHydrated(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => { if (hydrated) saveJSON("rumbo.target", target); }, [hydrated, target]);
  useEffect(() => { if (hydrated) saveJSON("rumbo.route", route); }, [hydrated, route]);
  useEffect(() => { if (hydrated) saveJSON("rumbo.flights", flights); }, [hydrated, flights]);
  useEffect(() => { if (hydrated) saveJSON("rumbo.settings", settings); }, [hydrated, settings]);
  useEffect(() => { document.documentElement.dataset.theme = settings.theme; }, [settings.theme]);
  useEffect(() => {
    if (!hydrated) return;
    saveJSON("rumbo.recording", recording && recordingStart ? { start: recordingStart, points: recording } : null);
  }, [hydrated, recording, recordingStart]);

  const gpsFilter = useRef(newFilter());
  const acceptFix = useCallback((raw: Fix, opts?: { filter?: boolean }) => {
    // GPS real: se descartan los saltos y se suaviza (ver gps-filter). Simulador y demo ya vienen limpios.
    const filtered = opts?.filter ? filterFix(gpsFilter.current, raw) : raw;
    if (!filtered) return;
    const next: Fix = { ...raw, ...filtered };
    const prev = lastFix.current;
    // Si el simulador no entrega velocidad o rumbo, los derivamos del fix anterior.
    if (!opts?.filter && prev && (next.gsKt == null || next.trk == null)) {
      const dt = (next.time - prev.time) / 3600000;
      const d = distanceNm(prev, next);
      if (dt > 0 && dt < 0.01) {
        if (next.gsKt == null) next.gsKt = d / dt;
        if (next.trk == null && d > 0.005) next.trk = bearingDeg(prev, next);
      }
    }
    if (next.trk == null && next.gsKt != null && next.gsKt > 3 && prev?.trk != null) next.trk = prev.trk;
    lastFix.current = next;
    setFix(next);
    // Con la grabación nativa activa, los puntos los entrega la app (también con la pantalla bloqueada).
    if (!nativeOn.current) setRecording((rec) => (rec ? addPoint(rec, next.lon, next.lat, next.altFt, next.time, next.accuracyM) : rec));
  }, []);

  // Persistir la última posición cada cierto tiempo, para centrar el mapa al abrir.
  useEffect(() => {
    const t = setInterval(() => lastFix.current && saveJSON("rumbo.lastFix", lastFix.current), 15000);
    return () => clearInterval(t);
  }, []);

  // GPS real del navegador (o de la app de iPad/iPhone). La posición tiene que ser continua:
  // - un error pasajero (sin señal un momento) no borra la última posición ni pinta "Sin GPS";
  // - si pasan GPS_RESTART_MS sin posiciones, o al volver a la app, se vuelve a pedir el GPS, porque
  //   iOS a veces deja el seguimiento muerto sin avisar (pantalla bloqueada, otra app, túnel o hangar).
  useEffect(() => {
    if (!hydrated || settings.demo || settings.sim || replaying) return;
    if (!("geolocation" in navigator)) {
      setStatus("error"); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    setStatus((s) => (lastFix.current && s === "ok" ? s : "searching"));
    let id: number | null = null;
    let lastSeen = Date.now();
    let denied = false;
    const onPos = (p: GeolocationPosition) => {
      lastSeen = Date.now();
      denied = false;
      const c = p.coords;
      acceptFix({
        lat: c.latitude,
        lon: c.longitude,
        altFt: c.altitude == null ? null : c.altitude * M_TO_FT,
        // iOS entrega -1 cuando no sabe la velocidad o el rumbo.
        gsKt: c.speed == null || Number.isNaN(c.speed) || c.speed < 0 ? null : c.speed * MS_TO_KT,
        trk: c.heading == null || Number.isNaN(c.heading) || c.heading < 0 ? null : c.heading,
        accuracyM: c.accuracy,
        time: p.timestamp,
      }, { filter: true });
      setStatus("ok");
    };
    const onErr = (err: GeolocationPositionError) => {
      if (err.code === err.PERMISSION_DENIED) {
        denied = true;
        setStatus("denied");
        return;
      }
      // Sin posición por ahora: se mantiene la última (el mapa la marca como vieja) y se sigue intentando.
      setStatus((s) => (s === "ok" || lastFix.current ? s : "error"));
    };
    const start = () => {
      if (id != null) navigator.geolocation.clearWatch(id);
      lastSeen = Date.now();
      // timeout largo: los cortes los maneja el reinicio de abajo, no el navegador.
      id = navigator.geolocation.watchPosition(onPos, onErr, { enableHighAccuracy: true, maximumAge: 0, timeout: 60000 });
    };
    start();
    const check = setInterval(() => {
      if (!denied && document.visibilityState === "visible" && Date.now() - lastSeen > GPS_RESTART_MS) start();
    }, 5000);
    // Dentro del avión el GPS del celular llega a tirones (techo, parabrisas, pocos satélites). Entre una
    // posición y otra, el avión sigue avanzando en el mapa con su última velocidad y rumbo, hasta DR_MAX_MS.
    const dr = setInterval(() => {
      const f = lastFix.current;
      if (!f || f.gsKt == null || f.trk == null || f.gsKt < DR_MIN_KT) return;
      const age = Date.now() - f.time;
      if (age < DR_AFTER_MS || age > DR_MAX_MS) return;
      setFix({ ...f, ...destination(f, f.trk, (f.gsKt * age) / 3600000), estimated: true });
    }, 500);
    const onVisible = () => { if (document.visibilityState === "visible" && !denied) start(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(check);
      clearInterval(dr);
      document.removeEventListener("visibilitychange", onVisible);
      if (id != null) navigator.geolocation.clearWatch(id);
    };
  }, [hydrated, settings.demo, settings.sim, replaying, acceptFix]);

  // Microsoft Flight Simulator: datos del puente por WebSocket, con reconexión.
  useEffect(() => {
    if (!hydrated || !settings.sim || replaying) return;
    setStatus("simwait"); // eslint-disable-line react-hooks/set-state-in-effect
    let ws: WebSocket | null = null;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let stale: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    const url = simBridgeUrl(settings.simUrl);
    const connect = () => {
      try { ws = new WebSocket(url); } catch { retry = setTimeout(connect, 3000); return; }
      ws.onmessage = (e) => {
        try {
          const d = JSON.parse(String(e.data)) as { lat: number; lon: number; altFt: number; gsKt: number; trk: number; vsFpm?: number; iasKt?: number };
          if (!Number.isFinite(d.lat) || !Number.isFinite(d.lon)) return;
          acceptFix({ lat: d.lat, lon: d.lon, altFt: d.altFt, gsKt: d.gsKt, trk: norm360(d.trk), accuracyM: null, time: Date.now(), vsFpm: d.vsFpm, iasKt: d.iasKt });
          setStatus("sim");
          clearTimeout(stale);
          stale = setTimeout(() => setStatus("simwait"), 5000);
        } catch { /* mensaje inválido */ }
      };
      ws.onclose = () => {
        setStatus("simwait");
        if (!closed) retry = setTimeout(connect, 3000);
      };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); clearTimeout(stale); ws?.close(); };
  }, [hydrated, settings.sim, settings.simUrl, replaying, acceptFix]);

  // Enlace con el GPS del iPhone (app instalada): la app recuerda la elección; aquí se lee su estado.
  const [link, setLink] = useState<LinkInfo | null>(null);
  useEffect(() => {
    if (!hydrated || !phoneLink.available()) return;
    const read = () => { if (document.visibilityState === "visible") phoneLink.status().then(setLink, () => {}); };
    read();
    const t = setInterval(read, 2000);
    return () => clearInterval(t);
  }, [hydrated]);
  const setLinkRole = useCallback((role: LinkRole) => { phoneLink.setRole(role).then(setLink, () => {}); }, []);

  // Modo demo: un avión simulado a 105 kt que vira hacia el objetivo activo.
  const targetRef = useRef(target);
  useEffect(() => { targetRef.current = target; }, [target]);
  useEffect(() => {
    if (!hydrated || !settings.demo || settings.sim || replaying) return;
    setStatus("demo"); // eslint-disable-line react-hooks/set-state-in-effect
    const start = lastFix.current ?? DEFAULT_POSITION;
    let pos: LatLon = { lat: start.lat, lon: start.lon };
    let trk = lastFix.current?.trk ?? 90;
    let alt = 3500;
    const gs = 105;
    const tick = 1000;
    const t = setInterval(() => {
      const tgt = targetRef.current;
      if (tgt) {
        const want = bearingDeg(pos, tgt);
        const diff = ((want - trk + 540) % 360) - 180;
        trk = norm360(trk + Math.max(-3, Math.min(3, diff))); // viraje estándar 3°/s
      }
      pos = destination(pos, trk, (gs * tick) / 3600000);
      alt += Math.sin(Date.now() / 20000) * 2;
      acceptFix({ ...pos, altFt: alt, gsKt: gs, trk, accuracyM: 5, time: Date.now() });
    }, tick);
    return () => clearInterval(t);
  }, [hydrated, settings.demo, settings.sim, replaying, acceptFix]);

  // Repetición de un vuelo grabado: avanza la hora y pone el avión donde estaba en ese momento.
  const playing = !!replay?.playing, speed = replay?.speed ?? 1;
  useEffect(() => {
    if (!playing) return;
    // Se avanza según el tiempo real transcurrido: el intervalo puede atrasarse si el mapa está ocupado.
    let last = performance.now();
    const t = setInterval(() => {
      const now = performance.now(), dt = Math.min(now - last, 1000);
      last = now;
      setReplay((r) => {
        if (!r || !r.playing) return r;
        const next = skipGap(r.points, r.t + dt * r.speed);
        return next >= r.end ? { ...r, t: r.end, playing: false } : { ...r, t: next };
      });
    }, 200);
    return () => clearInterval(t);
  }, [playing, speed]);
  const replayPts = replay?.points, replayT = replay?.t;
  useEffect(() => {
    if (!replayPts || replayT == null) return;
    const s = sampleAt(replayPts, replayT);
    /* eslint-disable react-hooks/set-state-in-effect -- la posición sale de la repetición */
    setFix({ lon: s.lon, lat: s.lat, altFt: s.altFt, gsKt: s.gsKt, trk: s.trk, accuracyM: null, time: replayT });
    setStatus("replay");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [replayPts, replayT]);

  const startReplay = useCallback((flightId: string) => {
    const f = flights.find((x) => x.id === flightId);
    if (!f) return;
    const points = cleanTrack(f.points);
    if (points.length < 2) return;
    const start = points[0][3], end = points[points.length - 1][3];
    setReplay({ flightId, points, start, end, t: start, playing: true, speed: 10 });
  }, [flights]);
  const stopReplay = useCallback(() => {
    setReplay(null);
    // Vuelve la última posición real mientras el GPS (o el demo) responde.
    setFix(lastFix.current);
  }, []);
  const updateReplay = useCallback((patch: Partial<Pick<Replay, "t" | "playing" | "speed">>) => {
    setReplay((r) => {
      if (!r) return r;
      const next = { ...r, ...patch };
      next.t = Math.min(r.end, Math.max(r.start, next.t));
      // Play al final: parte de nuevo desde el inicio.
      if (patch.playing && !("t" in patch) && r.t >= r.end) next.t = r.start;
      return next;
    });
  }, []);

  const activeIdx = useMemo(() => (target ? route.findIndex((w) => w.id === target.id) : -1), [route, target]);

  const directTo = useCallback((wp: Omit<Waypoint, "id"> | null) => {
    // Directo a un punto de la ruta que se va siguiendo: se salta hasta él y después sigue la ruta.
    const k = wp && activeIdx >= 0 ? findInRoute(route, wp, activeIdx) : -1;
    setTarget(k >= 0 ? route[k] : wp ? { ...wp, id: uid() } : null);
  }, [route, activeIdx]);

  const addToRoute = useCallback((wp: Omit<Waypoint, "id">) => {
    const f = recent(lastFix.current);
    const here = f && startsHere(f, wp) ? herePoint(f) : null;
    const next = { ...wp, id: uid() };
    // En vuelo la ruta nueva parte de donde va el avión, como un Direct-To.
    setRoute((r) => (r.length === 0 && here ? [here, next] : [...r, next]));
  }, []);

  const startFromHere = useCallback(() => {
    const f = recent(lastFix.current);
    if (!f) return;
    const here = herePoint(f);
    setRoute((r) => [here, ...(r[0]?.here ? r.slice(1) : r)]);
  }, []);

  const removeFromRoute = useCallback((id: string) => {
    // Al quitar el punto activo, se sigue con el que venía después.
    const i = route.findIndex((w) => w.id === id);
    if (i >= 0 && target?.id === id) setTarget(route[i + 1] ?? null);
    setRoute((r) => r.filter((w) => w.id !== id));
  }, [route, target]);
  const moveInRoute = useCallback((id: string, delta: -1 | 1) => {
    setRoute((r) => {
      const i = r.findIndex((w) => w.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= r.length) return r;
      const copy = [...r];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }, []);
  const clearRoute = useCallback(() => setRoute([]), []);
  const replaceRoute = useCallback((wps: Omit<Waypoint, "id">[], opts?: { rejoin?: boolean }) => {
    const next = keepIds(route, wps, uid);
    setRoute(next);
    // Cambiar la aerovía, la llegada o una escala en vuelo no debe cortar el seguimiento.
    if (activeIdx >= 0 && next.length && (opts?.rejoin || !next.some((w) => w.id === target?.id))) {
      setTarget(next[joinIndex(recent(lastFix.current), next)]);
    }
  }, [route, activeIdx, target]);

  const updateWaypoint = useCallback((id: string, patch: Partial<Omit<Waypoint, "id">>) => {
    setRoute((r) => r.map((w) => {
      if (w.id !== id) return w;
      const next = { ...w, ...patch };
      for (const k of Object.keys(patch) as (keyof typeof patch)[]) if (patch[k] === undefined) delete next[k];
      return next;
    }));
  }, []);

  /** Navegar la ruta: el objetivo pasa a ser un punto de la ruta (mismo id). */
  const activateRoute = useCallback(
    (index?: number) => {
      const f = recent(lastFix.current);
      const i = index ?? joinIndex(f, route);
      if (!route[i]) return;
      setTarget(route[i]);
      // «Mi posición» se actualiza al partir, para que la línea salga de donde está el avión ahora. Con
      // procedimientos no, porque se volvería a buscar la aerovía.
      if (index == null && i === 1 && f && isFlying(f) && route[0].here && !route.some((w) => w.proc)) {
        const { lat, lon, name } = herePoint(f);
        setRoute((r) => (r[0]?.here ? [{ ...r[0], lat, lon, name }, ...r.slice(1)] : r));
      }
    },
    [route],
  );

  // Mientras FlyWithFer está abierto con GPS o simulador, la pantalla no se apaga: con la pantalla bloqueada
  // el navegador deja de dar posiciones y al volver el GPS tarda en recuperarse.
  const keepAwake = hydrated && !replaying && !settings.demo;
  useEffect(() => {
    if (!keepAwake || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let alive = true;
    let asking = false;
    const acquire = async () => {
      if (!alive || lock || asking || document.visibilityState !== "visible") return;
      asking = true;
      try {
        const l = await navigator.wakeLock.request("screen");
        if (!alive) { l.release(); return; }
        lock = l;
        l.addEventListener("release", () => { if (lock === l) lock = null; });
      } catch { /* sin permiso o no soportado: seguimos */ }
      asking = false;
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    // Safari a veces suelta el bloqueo sin avisar o lo niega antes del primer toque: se reintenta.
    const t = setInterval(acquire, 15000);
    document.addEventListener("pointerdown", acquire);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", acquire);
      document.removeEventListener("pointerdown", acquire);
      lock?.release();
    };
  }, [keepAwake]);

  // App de iPad/iPhone: grabación nativa, que sigue con la pantalla bloqueada. Los puntos se recogen cada
  // 3 s mientras FlyWithFer está a la vista y apenas vuelve a estarlo.
  useEffect(() => {
    if (!recordingStart || settings.sim || settings.demo || !nativeTrack.available()) return;
    let alive = true;
    const merge = (pts: NativePoint[]) => {
      if (!alive || !pts.length) return;
      setRecording((rec) => (rec ? pts.reduce((r, p) => addPoint(r, p[0], p[1], p[2], p[3], p[4]), rec) : rec));
    };
    nativeTrack.start().then(() => { if (alive) nativeOn.current = true; }, () => { nativeOn.current = false; });
    const pull = () => { if (document.visibilityState === "visible" && nativeOn.current) nativeTrack.drain().then(merge, () => {}); };
    const t = setInterval(pull, 3000);
    document.addEventListener("visibilitychange", pull);
    return () => {
      alive = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", pull);
    };
  }, [recordingStart, settings.sim, settings.demo]);

  const startRecording = useCallback(() => {
    // Grabar necesita el GPS de verdad: se cierra la repetición si estaba abierta.
    setReplay(null);
    setRecordingStart(Date.now());
    const f = lastFix.current;
    setRecording(f ? [[round5(f.lon), round5(f.lat), f.altFt == null ? null : Math.round(f.altFt), Date.now()]] : []);
  }, []);

  const stopRecording = useCallback(async () => {
    let points = recording;
    if (nativeOn.current) {
      nativeOn.current = false;
      const last = await nativeTrack.stop().catch(() => [] as NativePoint[]);
      if (points) points = last.reduce((r, p) => addPoint(r, p[0], p[1], p[2], p[3], p[4]), points);
    }
    if (points && recordingStart && points.length > 1) {
      const { distNm: dist, maxAltFt: maxAlt, maxGsKt: maxGs } = flightStats(points);
      const flight: Flight = {
        id: uid(),
        start: recordingStart,
        end: Date.now(),
        distNm: dist,
        maxAltFt: maxAlt,
        maxGsKt: maxGs,
        points,
      };
      setFlights((f) => [flight, ...f]);
    }
    setRecording(null);
    setRecordingStart(null);
  }, [recording, recordingStart]);

  const deleteFlight = useCallback((id: string) => {
    setFlights((f) => f.filter((x) => x.id !== id));
    setReplay((r) => (r?.flightId === id ? null : r));
  }, []);
  const flightsRef = useRef(flights);
  useEffect(() => { flightsRef.current = flights; }, [flights]);
  const importFlights = useCallback((list: Omit<Flight, "id">[]) => {
    const added: Flight[] = [];
    for (const f of list) {
      if ([...flightsRef.current, ...added].some((x) => sameFlight(x, f))) continue;
      added.push({ ...f, id: uid() });
    }
    if (added.length) setFlights((cur) => [...cur, ...added].sort((a, b) => b.start - a.start));
    return added.length;
  }, []);
  const updateSettings = useCallback((patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch })), []);
  const setMode = useCallback((mode: AppMode) => {
    setSettings((s) => ({ ...s, mode, sim: mode === "sim", demo: mode === "sim" ? false : s.demo }));
    try { sessionStorage.setItem("rumbo.modeChosen", "1"); } catch { /* sin almacenamiento */ }
  }, []);

  const toTarget = useMemo(
    () => (fix && target ? { distNm: distanceNm(fix, target), brg: bearingDeg(fix, target) } : null),
    [fix, target],
  );

  // Secuenciado automático: cuándo un punto queda volado y el activo pasa a ser el siguiente (ver route-follow).
  const follow = useRef<FollowState | null>(null);
  const followTime = useRef<number | null>(null);
  useEffect(() => {
    // Durante la repetición la ruta guardada no se toca.
    if (replaying || !fix) return;
    const before = followTime.current;
    if (!fix.estimated) followTime.current = fix.time;
    if (activeIdx < 0) { follow.current = null; return; }
    const r = followRoute(follow.current, before, fix, route, activeIdx);
    follow.current = r.state;
    if (r.idx !== activeIdx) setTarget(route[r.idx]);
  }, [fix, activeIdx, route, replaying]);

  const value: NavState = {
    hydrated, setMode, fix, status, target, route, recording, recordingStart, flights, settings, toTarget,
    directTo, addToRoute, removeFromRoute, moveInRoute, clearRoute, activateRoute, startFromHere, activeIdx, replaceRoute, updateWaypoint,
    startRecording, stopRecording, deleteFlight, importFlights, replay, startReplay, stopReplay, updateReplay, updateSettings,
    link, setLinkRole,
  };

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>;
}

/** Sin posiciones durante este tiempo, se vuelve a pedir el GPS. */
const GPS_RESTART_MS = 15000;
/** Estimación entre posiciones: desde cuándo, hasta cuándo y desde qué velocidad (en tierra no). */
const DR_AFTER_MS = 1500;
const DR_MAX_MS = 30000;
const DR_MIN_KT = 30;
/** Desde esta antigüedad la posición se muestra como vieja. */
export const FIX_STALE_MS = 10000;

/** Segundos desde la última posición (se actualiza cada segundo). null si no hay posición o es una repetición. */
export function useFixAge(): number | null {
  const { fix, status } = useNav();
  const [now, setNow] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!fix || status === "replay" || now === 0) return null;
  return Math.max(0, (now - fix.time) / 1000);
}

/** Precisión mínima para guardar un punto en la traza. */
const RECORD_ACCURACY_M = 50;

/** Agrega un punto a la traza si es preciso y se movió lo suficiente (1 s y 5 m desde el anterior). */
function addPoint(rec: TrackPoint[], lon: number, lat: number, altFt: number | null, time: number, accuracyM: number | null): TrackPoint[] {
  const last = rec[rec.length - 1];
  if (last && time - last[3] < 1000) return rec;
  // A la traza solo entran posiciones de GPS precisas.
  if (accuracyM != null && accuracyM > RECORD_ACCURACY_M) return rec;
  if (last && distanceNm({ lon: last[0], lat: last[1] }, { lon, lat }) < 0.003) return rec;
  return [...rec, [round5(lon), round5(lat), altFt == null ? null : Math.round(altFt), time]];
}

const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** Dirección del puente de Flight Simulator: la escrita, la del propio puente si la app se abrió desde él, o este PC. */
export function simBridgeUrl(custom: string): string {
  const c = custom.trim();
  if (c) {
    const host = c.replace(/^(wss?|https?):\/\//, "").replace(/\/.*$/, "");
    return `ws://${host.includes(":") ? host : `${host}:8765`}/sim`;
  }
  if (location.protocol === "http:" && location.port === "8765") return `ws://${location.host}/sim`;
  return "ws://localhost:8765/sim";
}
