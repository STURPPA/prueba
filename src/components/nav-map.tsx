"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Map as MLMap, Marker, setWorkerUrl, type GeoJSONSource, type MapMouseEvent } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useNav, useFixAge, FIX_STALE_MS } from "./nav-provider";
import { useOverlays, useRouteZones } from "./overlays-provider";
import type { Overlay, OverlayProps } from "@/lib/kml";
import type { RouteZone } from "@/lib/route-zones";
import type { ExpressionSpecification } from "@maplibre/maplibre-gl-style-spec";
import { loadAirports, type Airport } from "@/lib/airports";
import { loadAipPoints, type GeoChart } from "@/lib/aip";
import { useChartOverlay } from "./use-chart-overlay";
import { loadSite, nearbyAirports, notamAt, notamLayers, resetNotamLayers, syncNotamLayers, NOTAM_LAYER_IDS, NOTAM_REFRESH_MS, type NotamSite } from "./notam-map";
import { MAP_STYLES, OFFLINE_STYLE, DEM_SOURCE, LABEL_FONT, LABEL_FONT_BOLD, AEROWAY_SOURCE, aerowayLayers } from "@/lib/map-styles";
import { greatCircle, DEFAULT_POSITION, type LatLon } from "@/lib/geo";
import { routeProfile } from "@/lib/route-profile";
import { pointCruise } from "@/lib/leg-alt";
import { useProcPreview, type ProcPreview } from "@/lib/proc-preview";
import { FLOWN_COLOR, addRoute3dLayers, resetRoute3d, syncRoute3d } from "./route-3d";
import { notamWhenText } from "@/lib/notam-when";

export type NavMapHandle = {
  zoomIn: () => void;
  zoomOut: () => void;
  flyTo: (p: LatLon, zoom?: number) => void;
  fitTo: (pts: LatLon[]) => void;
  getCenter: () => LatLon | null;
  getBounds: () => { west: number; south: number; east: number; north: number } | null;
};

type Props = {
  follow: boolean;
  trackUp: boolean;
  onUserPan: () => void;
  onSelectAirport: (a: Airport) => void;
  onSelectPoint: (p: LatLon, name?: string) => void;
  onSelectFeature: (f: { props: OverlayProps; point: LatLon | null }) => void;
  /** Anillo de planeo y campos al alcance (vacíos si está apagado). */
  glide: { ring: GeoJSON.FeatureCollection; fields: GeoJSON.FeatureCollection };
};

/** [tipo, zoom mínimo del punto, zoom mínimo de la etiqueta] */
const APT_TYPES = [["L", 0, 6], ["M", 5.5, 7.5], ["S", 7.5, 9], ["W", 9, 10]] as const;
const AIRPORT_LAYERS = APT_TYPES.flatMap(([t]) => [`apt-circle-${t}`, `apt-label-${t}`]);
setWorkerUrl(new URL("/maplibre/maplibre-gl-worker.mjs", window.location.origin).href);

const empty: GeoJSON.FeatureCollection = { type: "FeatureCollection", features: [] };

export const NavMap = forwardRef<NavMapHandle, Props>(function NavMap(
  { follow, trackUp, onUserPan, onSelectAirport, onSelectPoint, onSelectFeature, glide },
  ref,
) {
  const { fix, target, route, activeIdx, recording, settings, replay, status } = useNav();
  const replayPts = replay?.points ?? null;
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const markerRef = useRef<Marker | null>(null);
  /** El evento «load» ya ocurrió (map.loaded() sigue en falso mientras cargan teselas). */
  const ready = useRef(false);
  const airportsById = useRef(new Map<string, Airport>());
  const airportsGeo = useRef<GeoJSON.FeatureCollection>(empty);
  const notamSites = useRef<NotamSite[]>([]);
  const handlers = useRef({ onUserPan, onSelectAirport, onSelectPoint, onSelectFeature });
  const { overlays, mergedFids } = useOverlays();
  const routeZones = useRouteZones();
  const zoneFilter = settings.zoneMode === "todas" ? null : routeZones;
  const overlayState = useRef({ overlays, hidden: settings.hiddenLayers, zones: zoneFilter, merged: mergedFids });
  const data = useRef<OverlayData>({ fix, target, route, activeIdx, recording, replay: replayPts, showAirstrips: settings.showAirstrips, showAipPoints: settings.showAipPoints, cruiseFt: settings.plannedAltFt || 4500, show3d: settings.terrain3d, elevOf: () => null });
  const aipGeo = useRef<GeoJSON.FeatureCollection | null>(null);
  const chartOv = useChartOverlay();
  const chartState = useRef({ charts: chartOv.active, opacity: chartOv.opacity });
  const styleId = useRef(settings.mapStyle);
  const terrain3d = useRef(settings.terrain3d);
  const glideRef = useRef(glide);
  const preview = useProcPreview();
  const previewRef = useRef<ProcPreview | null>(null);
  /** Cámara y ruta de antes de la vista previa, para volver al cerrarla. */
  const beforePreview = useRef<{ center: [number, number]; zoom: number; bearing: number; pitch: number; route: unknown } | null>(null);

  useEffect(() => { handlers.current = { onUserPan, onSelectAirport, onSelectPoint, onSelectFeature }; });

  useImperativeHandle(ref, () => ({
    zoomIn: () => mapRef.current?.zoomIn(),
    zoomOut: () => mapRef.current?.zoomOut(),
    fitTo: (pts) => {
      const map = mapRef.current;
      if (map) fitPoints(map, pts, ready.current);
    },
    getCenter: () => {
      const c = mapRef.current?.getCenter();
      return c ? { lat: c.lat, lon: c.lng } : null;
    },
    getBounds: () => {
      const b = mapRef.current?.getBounds();
      return b ? { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() } : null;
    },
    flyTo: (p, zoom) => mapRef.current?.flyTo({ center: [p.lon, p.lat], zoom: zoom ?? Math.max(mapRef.current.getZoom(), 10) }),
  }));

  // Crear el mapa una sola vez.
  useEffect(() => {
    if (!container.current) return;
    const known = lastKnown();
    const start = data.current.fix ?? known ?? DEFAULT_POSITION;
    const map = new MLMap({
      container: container.current,
      style: MAP_STYLES[styleId.current].style,
      center: [start.lon, start.lat],
      zoom: 10,
      maxPitch: 75,
      attributionControl: { compact: true },
      // En pantallas 3x, dibujar a 2x: casi igual de nítido y ~45 % menos trabajo de GPU.
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
      fadeDuration: 150,
    });
    map.touchZoomRotate.disableRotation();
    mapRef.current = map;

    const el = document.createElement("div");
    el.innerHTML = AIRCRAFT_SVG;
    el.style.display = "none";
    markerRef.current = new Marker({ element: el, rotationAlignment: "map", pitchAlignment: "map" })
      .setLngLat([start.lon, start.lat])
      .addTo(map);

    // Si el estilo base no carga (sin conexión), usar uno mínimo para no perder las capas propias.
    map.on("error", (e) => {
      if (!map.isStyleLoaded() && !map.getSource("route") && /styles\//.test(String(e.error?.message))) {
        map.setStyle(OFFLINE_STYLE);
      }
    });

    // Empezar con la atribución plegada (botón «i»), para no tapar los controles.
    map.once("load", () => {
      ready.current = true;
      // Al abrir la app con una ruta guardada y sin posición GPS, mostrar la ruta completa.
      const d = data.current;
      if (!d.fix && d.route.length > 1) fitPoints(map, d.route, true);
    });
    // MapLibre vuelve a desplegarla cuando cambian las fuentes (relieve, estilo sin conexión) y en el
    // celular tapaba los botones de abajo: se pliega sola salvo que la persona toque la «i».
    const attrib = container.current?.querySelector(".maplibregl-ctrl-attrib");
    let userTap = 0;
    attrib?.addEventListener("click", () => { userTap = Date.now(); });
    if (attrib) {
      const obs = new MutationObserver(() => {
        if (attrib.classList.contains("maplibregl-compact-show") && Date.now() - userTap > 1000) attrib.classList.remove("maplibregl-compact-show");
      });
      obs.observe(attrib, { attributes: true, attributeFilter: ["class"] });
      map.once("remove", () => obs.disconnect());
    }
    map.once("load", () => container.current?.querySelector(".maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"));

    map.on("style.load", () => {
      addOverlays(map, styleId.current === "satelite");
      apply3d(map, terrain3d.current, false);
      refreshOverlays(map, data.current, airportsGeo.current);
      if (aipGeo.current) (map.getSource("aip-pts") as GeoJSONSource | undefined)?.setData(aipGeo.current);
      syncChartLayers(map, chartState.current.charts, chartState.current.opacity);
      const o = overlayState.current;
      syncKmlLayers(map, o.overlays, o.hidden, o.zones, o.merged);
      setGlide(map, glideRef.current);
      showPreview(map, previewRef.current);
      resetNotamLayers(map);
      syncNotamLayers(map, "aw", notamSites.current);
    });
    // La ruta en 3D depende del relieve cargado y del zoom: se ajusta cuando el mapa queda quieto.
    // No basta con «idle»: con teselas que fallan (sin conexión) el mapa puede no quedar nunca quieto.
    let r3dTimer: ReturnType<typeof setTimeout> | undefined;
    const sync3d = () => {
      clearTimeout(r3dTimer);
      r3dTimer = setTimeout(() => {
        const d = data.current;
        if (d.show3d && d.route.length > 1) syncRoute3d(map, d.route, d.profile ?? [], true, d.activeIdx);
      }, 250);
    };
    map.on("idle", sync3d);
    map.on("moveend", sync3d);
    map.on("sourcedata", (e: { sourceId?: string }) => { if (e.sourceId === "dem") sync3d(); });

    // NOTAM de los aeródromos que se miran de cerca: rodajes y pistas cerrados en rojo.
    let notamBusy = false;
    const updateNotams = async (force = false) => {
      if (notamBusy) return;
      if (map.getZoom() < 12) return;
      const c = map.getCenter();
      const near = nearbyAirports(airportsById.current.values(), c.lat, c.lng);
      const now = Date.now();
      const keep = notamSites.current.filter((s) => near.some((a) => a.ident === s.icao) && (!force && now - s.fetched < NOTAM_REFRESH_MS));
      const missing = near.filter((a) => !keep.some((s) => s.icao === a.ident));
      if (!missing.length && keep.length === notamSites.current.length) return;
      notamBusy = true;
      try {
        const loaded = (await Promise.all(missing.map(loadSite))).filter((s): s is NotamSite => !!s);
        notamSites.current = [...keep, ...loaded];
        syncNotamLayers(map, "aw", notamSites.current);
      } finally {
        notamBusy = false;
      }
    };
    map.on("moveend", () => { updateNotams(); });
    // Las pistas se reconocen cuando llegan sus teselas.
    map.on("idle", () => { if (notamSites.current.some((s) => s.affected.some((a) => a.kind === "rwy"))) syncNotamLayers(map, "aw", notamSites.current); });
    const notamTimer = setInterval(() => { updateNotams(true); }, NOTAM_REFRESH_MS);

    map.on("dragstart", (e: { originalEvent?: Event }) => {
      if (e.originalEvent) handlers.current.onUserPan();
    });

    map.on("click", (e: MapMouseEvent) => {
      const pad = 12;
      const feats = map.queryRenderedFeatures(
        [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]],
        { layers: AIRPORT_LAYERS.filter((l) => map.getLayer(l)) },
      );
      const ident = feats[0]?.properties?.ident as string | undefined;
      const apt = ident ? airportsById.current.get(ident) : undefined;
      if (apt) return handlers.current.onSelectAirport(apt);
      const ntLayers = NOTAM_LAYER_IDS.filter((l) => map.getLayer(l));
      const nt = ntLayers.length ? map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: ntLayers })[0] : undefined;
      if (nt) {
        const ref = String(nt.properties?.ref ?? ""), cls = String(nt.properties?.class ?? "");
        const found = notamAt(notamSites.current, ref, cls, e.lngLat.lat, e.lngLat.lng);
        if (found) {
          const { site, hit } = found;
          const what = `${cls === "runway" ? "Pista" : "Rodaje"} ${ref}`;
          const state = hit.severity === "closed" ? (hit.partial ? "cerrado en parte" : "cerrado") : "con restricciones";
          return handlers.current.onSelectFeature({
            props: {
              name: `${what} ${state}`, folder: `NOTAM ${site.icao}`, color: hit.severity === "closed" ? "#ff3b4f" : "#ffb020",
              desc: `NOTAM ${hit.notam.id}\n${notamWhenText(hit.notam)}\n\n${hit.notam.text}`,
              stroke: "", strokeWidth: 0, fill: "", fillOpacity: 0, fid: -1,
            },
            point: null,
          });
        }
      }
      const fixHit = map.getLayer("aip-pt") && map.getLayoutProperty("aip-pt", "visibility") !== "none"
        ? map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: ["aip-pt"] })[0]
        : undefined;
      if (fixHit?.geometry.type === "Point") {
        const [lon, lat] = fixHit.geometry.coordinates;
        return handlers.current.onSelectPoint({ lat, lon }, String(fixHit.properties?.name ?? ""));
      }
      // Capas KML: primero puntos, luego líneas y zonas.
      const kmlLayers = map.getStyle().layers.map((l) => l.id).filter((id) => id.startsWith("kml-") && !id.endsWith("-label"));
      const hits = kmlLayers.length
        ? map.queryRenderedFeatures([[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]], { layers: kmlLayers })
        : [];
      const rank = (t: string) => (t === "Point" ? 0 : t === "LineString" ? 1 : 2);
      const hit = hits.sort((a, b) => rank(a.geometry.type) - rank(b.geometry.type))[0];
      if (hit) {
        const pt = hit.geometry.type === "Point" ? { lon: hit.geometry.coordinates[0], lat: hit.geometry.coordinates[1] } : null;
        return handlers.current.onSelectFeature({ props: hit.properties as OverlayProps, point: pt });
      }
      handlers.current.onSelectPoint({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    });

    for (const [t] of APT_TYPES) {
      map.on("mouseenter", `apt-circle-${t}`, () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", `apt-circle-${t}`, () => (map.getCanvas().style.cursor = ""));
    }

    loadAirports()
      .then((list) => {
        for (const a of list) airportsById.current.set(a.ident, a);
        data.current.elevOf = (p) => (p.ident ? airportsById.current.get(p.ident)?.elevFt ?? null : null);
        if (map.getSource("route")) refreshOverlays(map, data.current, null);
        airportsGeo.current = {
          type: "FeatureCollection",
          features: list.map((a) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: [a.lon, a.lat] },
            properties: { ident: a.ident, t: a.type },
          })),
        };
        (map.getSource("airports") as GeoJSONSource | undefined)?.setData(airportsGeo.current);
        updateNotams();
      })
      .catch((e) => console.error(e));

    return () => {
      clearInterval(notamTimer);
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Cambio de estilo de mapa base.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleId.current === settings.mapStyle) return;
    styleId.current = settings.mapStyle;
    map.setStyle(MAP_STYLES[settings.mapStyle].style);
  }, [settings.mapStyle]);

  // Actualizar capas propias cuando cambian los datos.
  useEffect(() => {
    data.current = { ...data.current, fix, target, route, activeIdx, recording, replay: replayPts, showAirstrips: settings.showAirstrips, showAipPoints: settings.showAipPoints, cruiseFt: settings.plannedAltFt || 4500, show3d: settings.terrain3d };
    const map = mapRef.current;
    if (map?.getSource("route")) {
      refreshOverlays(map, data.current, null);
      if (previewRef.current) showPreview(map, previewRef.current);
    }
  }, [fix, target, route, activeIdx, recording, replayPts, settings.showAirstrips, settings.showAipPoints, settings.plannedAltFt, settings.terrain3d]);

  // Vista previa de SID/STAR/IAC: solo el procedimiento, encuadrado sobre el aeródromo.
  useEffect(() => {
    previewRef.current = preview;
    const map = mapRef.current;
    if (!map || !map.getSource("route")) return;
    showPreview(map, preview);
    if (!preview) refreshOverlays(map, data.current, null);
    if (preview) {
      if (!beforePreview.current) {
        const c = map.getCenter();
        beforePreview.current = { center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), route: data.current.route };
      }
      const sel = preview.lines.filter((l) => l.selected).flatMap((l) => l.points);
      const pts: LatLon[] = sel.length ? sel : preview.lines.flatMap((l) => l.points);
      if (preview.airport) pts.push(preview.airport);
      if (!pts.length) return;
      const lons = pts.map((p) => p.lon), lats = pts.map((p) => p.lat);
      const wide = window.innerWidth >= 768;
      const padding = wide ? { top: 90, bottom: 60, left: 50, right: 450 } : { top: 90, bottom: Math.round(window.innerHeight * 0.5) + 20, left: 40, right: 70 };
      map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding, maxZoom: 12, duration: 700, bearing: 0 });
    } else if (beforePreview.current) {
      const b = beforePreview.current;
      beforePreview.current = null;
      // Si se cargó el procedimiento, mostrar la ruta nueva entera; si se canceló, volver a donde estaba.
      if (b.route !== data.current.route && data.current.route.length > 1) fitPoints(map, data.current.route, true);
      else map.easeTo({ center: b.center, zoom: b.zoom, bearing: b.bearing, pitch: b.pitch, duration: 600 });
    }
  }, [preview]);

  // Anillo de planeo.
  useEffect(() => {
    glideRef.current = glide;
    const map = mapRef.current;
    if (map?.getSource("glide")) setGlide(map, glide);
  }, [glide]);

  // Carta del AIP superpuesta (desvanecida) del aeródromo de salida.
  useEffect(() => {
    chartState.current = { charts: chartOv.active, opacity: chartOv.opacity };
    const map = mapRef.current;
    if (map?.getSource("route")) syncChartLayers(map, chartOv.active, chartOv.opacity);
  }, [chartOv.active, chartOv.opacity]);

  // Puntos significativos del AIP: se descargan la primera vez que se activan.
  useEffect(() => {
    if (!settings.showAipPoints || aipGeo.current) return;
    let alive = true;
    loadAipPoints().then((pts) => {
      if (!alive) return;
      aipGeo.current = {
        type: "FeatureCollection",
        features: pts.map(([name, lat, lon]) => ({ type: "Feature", properties: { name }, geometry: { type: "Point", coordinates: [lon, lat] } })),
      };
      (mapRef.current?.getSource("aip-pts") as GeoJSONSource | undefined)?.setData(aipGeo.current);
    }).catch(() => {});
    return () => { alive = false; };
  }, [settings.showAipPoints]);

  // Capas KML importadas.
  useEffect(() => {
    overlayState.current = { overlays, hidden: settings.hiddenLayers, zones: zoneFilter, merged: mergedFids };
    const map = mapRef.current;
    if (map?.getSource("route")) syncKmlLayers(map, overlays, settings.hiddenLayers, zoneFilter, mergedFids);
  }, [overlays, settings.hiddenLayers, zoneFilter, mergedFids]);

  // Relieve 3D e inclinación, tipo Google Earth.
  useEffect(() => {
    terrain3d.current = settings.terrain3d;
    const map = mapRef.current;
    if (map?.getSource("dem")) apply3d(map, settings.terrain3d, true);
  }, [settings.terrain3d]);

  const replaying = status === "replay";
  // Posición vieja (sin señal): el avión queda donde estaba, pero transparente.
  const fixAge = useFixAge();
  const staleFix = fixAge != null && fixAge * 1000 > FIX_STALE_MS;
  useEffect(() => {
    const inner = markerRef.current?.getElement().firstElementChild as HTMLElement | null | undefined;
    if (inner) inner.style.opacity = staleFix ? "0.4" : "";
  }, [staleFix]);
  // Avión y modo seguimiento.
  useEffect(() => {
    const map = mapRef.current, marker = markerRef.current;
    if (!map || !marker || !fix) return;
    const el = marker.getElement();
    el.style.display = "";
    marker.setLngLat([fix.lon, fix.lat]).setRotation(fix.trk ?? 0);
    if (follow) {
      map.easeTo({
        center: [fix.lon, fix.lat],
        bearing: trackUp && fix.trk != null ? fix.trk : map.getBearing(),
        pitch: settings.terrain3d ? map.getPitch() : 0,
        // En la repetición la posición cambia 5 veces por segundo: se sigue sin frenar entre una y otra.
        duration: replaying ? 200 : 800,
        ...(replaying ? { easing: (x: number) => x } : {}),
        essential: true,
      });
    }
  }, [fix, follow, trackUp, settings.terrain3d, replaying]);

  // Al volver a norte arriba sin seguimiento, enderezar el mapa.
  useEffect(() => {
    if (!trackUp) mapRef.current?.easeTo({ bearing: 0, duration: 400 });
  }, [trackUp]);

  return (
    <div className="absolute inset-0">
      <div ref={container} className="h-full w-full" />
    </div>
  );
});

/** Encuadra unos puntos; si el mapa aún no terminó de cargar, lo hace al terminar. */
function fitPoints(map: MLMap, pts: LatLon[], ready: boolean) {
  if (pts.length === 0) return;
  const lons = pts.map((p) => p.lon), lats = pts.map((p) => p.lat);
  const fit = () => map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], {
    padding: { top: 110, bottom: 150, left: 50, right: 90 }, maxZoom: 11, duration: ready ? 800 : 0,
  });
  if (ready) fit();
  else map.once("load", fit);
}

function lastKnown(): LatLon | null {
  try {
    const f = JSON.parse(localStorage.getItem("rumbo.lastFix") ?? "null");
    if (f?.lat != null) return f;
  } catch {}
  return null;
}

function apply3d(map: MLMap, on: boolean, animate: boolean) {
  if (on) {
    map.setTerrain({ source: "dem", exaggeration: 1.4 });
    map.setSky({ "sky-color": "#6fa8dc", "horizon-color": "#cfe2f3", "fog-color": "#a9c4de", "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.5, "fog-ground-blend": 0.3 });
    map.dragRotate.enable();
    map.touchZoomRotate.enableRotation();
    map.touchPitch.enable();
    if (animate || map.getPitch() < 10) map.easeTo({ pitch: 62, duration: animate ? 1000 : 0 });
  } else {
    map.setTerrain(null);
    map.dragRotate.disable();
    map.touchZoomRotate.disableRotation();
    map.touchPitch.disable();
    map.easeTo({ pitch: 0, bearing: 0, duration: animate ? 800 : 0 });
  }
}

function addOverlays(map: MLMap, satellite: boolean) {
  map.addSource("dem", DEM_SOURCE);
  // El relieve sombreado sobra en satélite (la imagen ya lo muestra) y duplica la descarga
  // de teselas de elevación; solo se agrega en los mapas dibujados.
  if (!satellite) {
    map.addSource("dem-hs", DEM_SOURCE);
    map.addLayer({
      id: "hillshade", type: "hillshade", source: "dem-hs",
      paint: {
        "hillshade-exaggeration": 0.5,
        "hillshade-shadow-color": "#000000",
        "hillshade-highlight-color": "#ffffff",
        "hillshade-accent-color": "#3a4a5c",
      },
    });
  }
  // Pistas, rodajes y plataformas (OpenStreetMap) al acercarse a un aeródromo.
  map.addSource("aw", AEROWAY_SOURCE);
  for (const l of aerowayLayers("aw")) map.addLayer(l);
  for (const l of notamLayers("aw")) map.addLayer(l);
  map.addSource("airports", { type: "geojson", data: empty });
  map.addSource("route", { type: "geojson", data: empty });
  map.addSource("route-pts", { type: "geojson", data: empty });
  map.addSource("direct", { type: "geojson", data: empty });
  map.addSource("track", { type: "geojson", data: empty });
  map.addSource("replay-full", { type: "geojson", data: empty });
  map.addSource("aip-pts", { type: "geojson", data: empty });
  map.addSource("proc-prev", { type: "geojson", data: empty });
  map.addSource("proc-prev-pts", { type: "geojson", data: empty });

  map.addSource("glide", { type: "geojson", data: empty });
  map.addSource("glide-fields", { type: "geojson", data: empty });
  map.addLayer({ id: "glide-fill", type: "fill", source: "glide", paint: { "fill-color": "#2dd4bf", "fill-opacity": 0.1 } });
  map.addLayer({
    id: "glide-line", type: "line", source: "glide",
    paint: { "line-color": "#2dd4bf", "line-width": 2.5, "line-opacity": 0.95, "line-dasharray": [3, 1.5] },
    layout: { "line-join": "round" },
  });

  // Vuelo que se está repitiendo: completo y tenue; lo ya recorrido va encima en verde.
  map.addLayer({
    id: "replay-full-line", type: "line", source: "replay-full",
    paint: { "line-color": "#ffffff", "line-width": 3, "line-opacity": 0.45, "line-dasharray": [1.5, 1.5] },
    layout: { "line-cap": "round", "line-join": "round" },
  });
  map.addLayer({
    id: "track-line", type: "line", source: "track",
    paint: { "line-color": "#3ddc84", "line-width": 3, "line-opacity": 0.8 },
    layout: { "line-cap": "round", "line-join": "round" },
  });
  addRoute3dLayers(map);
  resetRoute3d();
  map.addLayer({
    id: "route-line", type: "line", source: "route",
    paint: { "line-color": ["case", ["get", "flown"], FLOWN_COLOR, "#e040fb"], "line-width": 3, "line-opacity": 0.55, "line-dasharray": [2, 1.5] },
    layout: { "line-cap": "round", "line-join": "round" },
  });
  map.addLayer({
    id: "direct-line", type: "line", source: "direct",
    paint: { "line-color": "#e040fb", "line-width": 4 },
    layout: { "line-cap": "round", "line-join": "round" },
  });

  for (const [t, minzoom] of APT_TYPES) {
    map.addLayer({
      id: `apt-circle-${t}`, type: "circle", source: "airports", minzoom,
      filter: ["==", ["get", "t"], t],
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, t === "L" ? 4 : 2.5, 10, t === "L" ? 8 : t === "M" ? 7 : 5.5],
        "circle-color": t === "W" ? "#4f7cff" : t === "S" ? "#9fb3c8" : "#3ec7ff",
        "circle-stroke-color": "#0a0e13",
        "circle-stroke-width": 1.5,
      },
    });
  }
  for (const [t, , labelZoom] of APT_TYPES) {
    map.addLayer({
      id: `apt-label-${t}`, type: "symbol", source: "airports", minzoom: labelZoom,
      filter: ["==", ["get", "t"], t],
      layout: {
        "text-field": ["get", "ident"],
        "text-font": t === "L" ? LABEL_FONT_BOLD : LABEL_FONT,
        "text-size": 12,
        "text-offset": [0, 1.1],
        "text-anchor": "top",
        "text-optional": true,
      },
      paint: { "text-color": "#e8eef5", "text-halo-color": "#0a0e13", "text-halo-width": 1.5 },
    });
  }

  // Campos al alcance planeando: aro turquesa alrededor del aeródromo y la altura que sobra.
  map.addLayer({
    id: "glide-field", type: "circle", source: "glide-fields",
    paint: { "circle-radius": 13, "circle-color": "rgba(0,0,0,0)", "circle-stroke-color": "#2dd4bf", "circle-stroke-width": 3 },
  });
  map.addLayer({
    id: "glide-field-label", type: "symbol", source: "glide-fields",
    layout: { "text-field": ["get", "label"], "text-font": LABEL_FONT_BOLD, "text-size": 11, "text-anchor": "bottom", "text-offset": [0, -1.4], "text-optional": true },
    paint: { "text-color": "#5eead4", "text-halo-color": "#0a0e13", "text-halo-width": 1.5 },
  });

  map.addLayer({
    id: "aip-pt", type: "circle", source: "aip-pts", minzoom: 6,
    layout: { visibility: "none" },
    paint: { "circle-radius": 3.5, "circle-color": "#ffd60a", "circle-stroke-color": "#0a0e13", "circle-stroke-width": 1 },
  });
  map.addLayer({
    id: "aip-pt-label", type: "symbol", source: "aip-pts", minzoom: 8,
    layout: { visibility: "none", "text-field": ["get", "name"], "text-font": LABEL_FONT, "text-size": 10, "text-offset": [0, 0.9], "text-anchor": "top", "text-optional": true },
    paint: { "text-color": "#ffe680", "text-halo-color": "#0a0e13", "text-halo-width": 1.5 },
  });
  map.addLayer({
    id: "route-pt", type: "circle", source: "route-pts",
    paint: { "circle-radius": 9, "circle-color": ["case", ["get", "flown"], FLOWN_COLOR, "#e040fb"], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 },
  });
  map.addLayer({
    id: "route-pt-num", type: "symbol", source: "route-pts",
    layout: { "text-field": ["get", "n"], "text-font": LABEL_FONT_BOLD, "text-size": 11, "text-allow-overlap": true },
    paint: { "text-color": "#fff" },
  });
  map.addLayer({
    id: "route-pt-label", type: "symbol", source: "route-pts", minzoom: 7,
    layout: {
      "text-field": ["get", "label"], "text-font": LABEL_FONT_BOLD, "text-size": 11,
      "text-anchor": "left", "text-offset": [1.1, 0], "text-optional": true,
    },
    paint: { "text-color": "#f6c8ff", "text-halo-color": "#0a0e13", "text-halo-width": 1.5 },
  });

  // Vista previa de procedimientos: las opciones en gris y la elegida en magenta, con sus puntos.
  map.addLayer({
    id: "proc-prev-other", type: "line", source: "proc-prev", filter: ["!", ["get", "sel"]],
    paint: { "line-color": "#cbd5e1", "line-width": 2, "line-opacity": 0.55, "line-dasharray": [2, 1.5] },
    layout: { "line-cap": "round", "line-join": "round" },
  });
  map.addLayer({
    id: "proc-prev-sel", type: "line", source: "proc-prev", filter: ["get", "sel"],
    paint: { "line-color": "#e040fb", "line-width": 4.5 },
    layout: { "line-cap": "round", "line-join": "round" },
  });
  map.addLayer({
    id: "proc-prev-name", type: "symbol", source: "proc-prev",
    layout: { "symbol-placement": "line", "text-field": ["get", "name"], "text-font": LABEL_FONT_BOLD, "text-size": 11, "text-optional": true },
    paint: { "text-color": ["case", ["get", "sel"], "#f6c8ff", "#e2e8f0"], "text-halo-color": "#0a0e13", "text-halo-width": 1.5 },
  });
  map.addLayer({
    id: "proc-prev-pt", type: "circle", source: "proc-prev-pts",
    paint: {
      "circle-radius": ["case", ["get", "sel"], 6, 3.5],
      "circle-color": ["case", ["get", "sel"], "#e040fb", "#cbd5e1"],
      "circle-stroke-color": "#0a0e13", "circle-stroke-width": 1.5,
    },
  });
  map.addLayer({
    id: "proc-prev-label", type: "symbol", source: "proc-prev-pts",
    filter: ["get", "sel"],
    layout: {
      "text-field": ["get", "label"], "text-font": LABEL_FONT_BOLD, "text-size": 11,
      "text-anchor": "left", "text-offset": [0.9, 0], "text-allow-overlap": false, "text-optional": true,
    },
    paint: { "text-color": "#ffffff", "text-halo-color": "#0a0e13", "text-halo-width": 1.8 },
  });
}

const ROUTE_LAYERS = ["route-line", "route-pt", "route-pt-num", "route-pt-label", "route-3d-wall", "route-3d-ribbon", "aip-pt", "aip-pt-label"];

/** Muestra u oculta la vista previa de procedimientos; mientras está, la ruta y los puntos del AIP se esconden. */
function showPreview(map: MLMap, p: ProcPreview | null) {
  const set = (id: string, fc: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(fc);
  for (const id of ROUTE_LAYERS) {
    if (!map.getLayer(id)) continue;
    // Los puntos del AIP tienen su propio interruptor: al salir, refreshOverlays los deja como estaban.
    if (id.startsWith("aip-pt") && !p) continue;
    map.setLayoutProperty(id, "visibility", p ? "none" : "visible");
  }
  if (!p) {
    set("proc-prev", empty);
    set("proc-prev-pts", empty);
    return;
  }
  // La elegida se dibuja encima de las demás; con una elegida, solo ella lleva nombre.
  const lines = [...p.lines].sort((a, b) => Number(a.selected) - Number(b.selected));
  const anySel = lines.some((l) => l.selected);
  set("proc-prev", {
    type: "FeatureCollection",
    features: lines.filter((l) => l.points.length > 1).map((l) => ({
      type: "Feature", properties: { sel: l.selected, name: anySel && !l.selected ? "" : l.name },
      geometry: { type: "LineString", coordinates: l.points.map((q) => [q.lon, q.lat]) },
    })),
  });
  set("proc-prev-pts", {
    type: "FeatureCollection",
    features: lines.flatMap((l) => l.points.map((q) => ({
      type: "Feature" as const, properties: { sel: l.selected, label: [q.ident, q.note].filter(Boolean).join("\n") },
      geometry: { type: "Point" as const, coordinates: [q.lon, q.lat] },
    }))),
  });
}

function setGlide(map: MLMap, g: Props["glide"]) {
  (map.getSource("glide") as GeoJSONSource | undefined)?.setData(g.ring);
  (map.getSource("glide-fields") as GeoJSONSource | undefined)?.setData(g.fields);
}

/** Cartas georreferenciadas como imágenes bajo las zonas, la ruta y los aeródromos. */
function syncChartLayers(map: MLMap, charts: GeoChart[], opacity: number) {
  const want = new Map(charts.map((c, i) => [`chart-ov-${i}`, c]));
  const style = map.getStyle();
  for (const l of style.layers) if (l.id.startsWith("chart-ov-")) {
    const c = want.get(l.id);
    const src = map.getSource(l.id) as { url?: string } | undefined;
    if (!c || src?.url !== c.url) { map.removeLayer(l.id); map.removeSource(l.id); }
  }
  const firstKml = map.getStyle().layers.find((l) => l.id.startsWith("kml-"))?.id;
  const before = firstKml ?? (map.getLayer("track-line") ? "track-line" : undefined);
  for (const [id, c] of want) {
    if (!map.getSource(id)) {
      map.addSource(id, { type: "image", url: c.url, coordinates: c.corners });
      map.addLayer({ id, type: "raster", source: id, paint: { "raster-opacity": opacity, "raster-fade-duration": 0 } }, before);
    } else {
      map.setPaintProperty(id, "raster-opacity", opacity);
    }
  }
}

/**
 * Capas KML: una fuente por capa y cuatro estilos. Las fuentes solo se crean cuando cambia
 * el conjunto de capas; al cambiar la ruta, carpetas o zonas solo se actualizan los filtros
 * (mucho más barato que volver a cargar los datos en el mapa).
 */
function syncKmlLayers(map: MLMap, overlays: Overlay[], hidden: string[], zones: RouteZone[] | null, merged: Record<string, number[]>) {
  const style = map.getStyle();
  const want = new Set(overlays.map((o) => `kml-${o.id}`));
  for (const l of style.layers) if (l.id.startsWith("kml-") && !want.has(l.id.replace(/-(fill|line|pt|label)$/, ""))) map.removeLayer(l.id);
  for (const id of Object.keys(style.sources)) if (id.startsWith("kml-") && !want.has(id)) map.removeSource(id);
  const before = map.getLayer("track-line") ? "track-line" : undefined;
  const labelsBefore = map.getLayer("route-pt") ? "route-pt" : undefined;
  const isType = (t: "Point" | "LineString" | "Polygon"): ExpressionSpecification => ["==", ["geometry-type"], t];
  for (const o of overlays) {
    const src = `kml-${o.id}`;
    const off = hidden.includes(o.id);
    const shown = off ? [] : o.folders.filter((f) => !hidden.includes(`${o.id}::${f}`));
    const inFolders: ExpressionSpecification = ["in", ["get", "folder"], ["literal", shown]];
    // Modo «solo mi ruta»: zonas y líneas filtradas a las que cruza la ruta; los puntos siempre se ven.
    const zoneIds = zones ? zones.filter((z) => z.overlayId === o.id).map((z) => z.fid) : null;
    const zoneOk: ExpressionSpecification = zoneIds ? ["in", ["get", "fid"], ["literal", zoneIds]] : ["literal", true];
    // Puntos que son un aeródromo de la base: se muestran como aeródromo, no dos veces.
    const notMerged: ExpressionSpecification = ["!", ["in", ["get", "fid"], ["literal", merged[o.id] ?? []]]];
    const filters: Record<string, ExpressionSpecification> = {
      fill: ["all", isType("Polygon"), inFolders, zoneOk],
      line: ["all", ["any", isType("Polygon"), isType("LineString")], inFolders, zoneOk],
      pt: ["all", isType("Point"), inFolders, notMerged],
      label: ["all", inFolders, ["any", ["all", isType("Point"), notMerged], zoneOk]],
    };
    if (map.getSource(src)) {
      for (const [k, f] of Object.entries(filters)) if (map.getLayer(`${src}-${k}`)) map.setFilter(`${src}-${k}`, f);
      continue;
    }
    map.addSource(src, { type: "geojson", data: o.data });
    map.addLayer({
      id: `${src}-fill`, type: "fill", source: src, filter: filters.fill,
      paint: { "fill-color": ["get", "fill"], "fill-opacity": ["get", "fillOpacity"] },
    }, before);
    map.addLayer({
      id: `${src}-line`, type: "line", source: src, filter: filters.line,
      paint: { "line-color": ["get", "stroke"], "line-width": ["get", "strokeWidth"], "line-opacity": 0.9 },
    }, before);
    map.addLayer({
      id: `${src}-pt`, type: "circle", source: src, filter: filters.pt,
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 5, 3, 10, 6],
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#0a0e13",
        "circle-stroke-width": 1.5,
      },
    }, before);
    map.addLayer({
      id: `${src}-label`, type: "symbol", source: src, minzoom: 8, filter: filters.label,
      layout: {
        "text-field": ["get", "name"],
        "text-font": LABEL_FONT,
        "text-size": 11,
        "text-offset": [0, 1],
        "text-anchor": "top",
        "text-optional": true,
        "text-max-width": 10,
      },
      paint: { "text-color": "#fff3c4", "text-halo-color": "#0a0e13", "text-halo-width": 1.5 },
    }, labelsBefore);
  }
}

type OverlayData = {
  fix: (LatLon & { time?: number }) | null;
  target: LatLon | null;
  route: RoutePt[];
  /** Punto activo de la ruta (−1 si no se sigue): lo anterior ya se voló y va en gris. */
  activeIdx: number;
  recording: [number, number, number | null, number][] | null;
  /** Traza del vuelo que se está repitiendo. */
  replay: [number, number, number | null, number][] | null;
  showAirstrips: boolean;
  showAipPoints: boolean;
  cruiseFt: number;
  show3d: boolean;
  elevOf: (p: RoutePt) => number | null;
  /** Altitud prevista en cada punto (ft), calculada en refreshOverlays. */
  profile?: number[];
};

type RoutePt = LatLon & { name?: string; ident?: string; note?: string; proc?: string; legAltFt?: number; autoAltFt?: number };

function refreshOverlays(map: MLMap, d: OverlayData, airports: GeoJSON.FeatureCollection | null) {
  const set = (id: string, fc: GeoJSON.FeatureCollection) => (map.getSource(id) as GeoJSONSource | undefined)?.setData(fc);
  if (airports) set("airports", airports);

  const line = (coords: [number, number][]): GeoJSON.FeatureCollection => ({
    type: "FeatureCollection",
    features: coords.length > 1 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }] : [],
  });

  const legsLine = (from: number, to: number, flown: boolean) => {
    const coords: [number, number][] = [];
    for (let i = from; i <= to; i++) coords.push(...(i === from ? [[d.route[i].lon, d.route[i].lat] as [number, number]] : greatCircle(d.route[i - 1], d.route[i]).slice(1)));
    return line(coords).features.map((f) => ({ ...f, properties: { flown } }));
  };
  const split = Math.max(0, d.activeIdx - 1);
  set("route", { type: "FeatureCollection", features: d.route.length > 1 ? [...legsLine(0, split, true), ...legsLine(split, d.route.length - 1, false)] : [] });
  const profile = d.route.length > 1 ? routeProfile(d.route, { cruiseFt: d.cruiseFt, cruiseAt: pointCruise(d.route, d.cruiseFt), elevOf: d.elevOf }) : [];
  d.profile = profile;
  set("route-pts", {
    type: "FeatureCollection",
    features: d.route.map((p, i) => {
      const alt = d.show3d && profile[i] != null ? `▲ ${profile[i]} ft` : null;
      return { type: "Feature", properties: { flown: i < d.activeIdx, n: String(i + 1), label: [p.ident ?? p.name, p.note, alt].filter(Boolean).join("\n") }, geometry: { type: "Point", coordinates: [p.lon, p.lat] } };
    }),
  });
  syncRoute3d(map, d.route, profile, d.show3d, d.activeIdx);
  set("direct", line(d.fix && d.target ? greatCircle(d.fix, d.target) : []));
  if (d.replay && d.fix) {
    const t = d.fix.time ?? 0;
    const flown: [number, number][] = [];
    for (const p of d.replay) { if (p[3] > t) break; flown.push([p[0], p[1]]); }
    flown.push([d.fix.lon, d.fix.lat]);
    set("track", line(flown));
    set("replay-full", line(d.replay.map((p) => [p[0], p[1]])));
  } else {
    set("track", line((d.recording ?? []).map((p) => [p[0], p[1]])));
    set("replay-full", line([]));
  }

  const vis = d.showAirstrips ? "visible" : "none";
  for (const id of ["apt-circle-S", "apt-label-S", "apt-circle-W", "apt-label-W"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
  const aipVis = d.showAipPoints ? "visible" : "none";
  for (const id of ["aip-pt", "aip-pt-label"]) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", aipVis);
}

const AIRCRAFT_SVG = `<svg width="44" height="44" viewBox="0 0 24 24" style="filter: drop-shadow(0 1px 2px rgba(0,0,0,.8))">
  <path d="M12 1.5c.9 0 1.4 1 1.4 2.2v5.2l7.6 4.5v2.2l-7.6-2.3v4.4l2.3 1.8v1.7L12 20.3l-3.7.9v-1.7l2.3-1.8v-4.4L3 15.6v-2.2l7.6-4.5V3.7c0-1.2.5-2.2 1.4-2.2Z"
    fill="#ffd60a" stroke="#0a0e13" stroke-width="0.9" stroke-linejoin="round"/>
</svg>`;
