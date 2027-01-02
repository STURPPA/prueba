import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
import { distanceNm, type LatLon } from "@/lib/geo";

/**
 * Ruta en 3D a su altitud prevista: una cinta elevada sobre el relieve con una cortina
 * semitransparente hasta el suelo y un poste en cada punto.
 *
 * MapLibre no eleva líneas, así que se dibujan franjas finas con `fill-extrusion`. Con relieve,
 * la extrusión se mide desde el suelo en el centro de cada franja; por eso se resta la elevación
 * del terreno (consultada al mapa) para que la cinta quede a su altitud sobre el nivel del mar.
 */

const FT_M = 0.3048;
const MAX_PIECES = 700;

/** Color de lo ya volado de la ruta. */
export const FLOWN_COLOR = "#8b98a8";

export const ROUTE3D_SOURCE = "route-3d";

export const PHASE_COLOR: Record<string, string> = {
  SID: "#3ddc84",
  AWY: "#e040fb",
  ROUTE: "#e040fb",
  STAR: "#ffb300",
  IAC: "#ff5252",
};

export function addRoute3dLayers(map: MLMap) {
  map.addSource(ROUTE3D_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: "route-3d-wall", type: "fill-extrusion", source: ROUTE3D_SOURCE,
    filter: ["==", ["get", "k"], "wall"],
    paint: {
      "fill-extrusion-color": ["get", "c"],
      "fill-extrusion-base": 0,
      "fill-extrusion-height": ["get", "h"],
      "fill-extrusion-opacity": 0.35,
      "fill-extrusion-vertical-gradient": false,
    },
  });
  map.addLayer({
    id: "route-3d-ribbon", type: "fill-extrusion", source: ROUTE3D_SOURCE,
    filter: ["!=", ["get", "k"], "wall"],
    paint: {
      "fill-extrusion-color": ["get", "c"],
      "fill-extrusion-base": ["get", "b"],
      "fill-extrusion-height": ["get", "h"],
      "fill-extrusion-opacity": 0.95,
      "fill-extrusion-vertical-gradient": false,
    },
  });
}

type Pt = LatLon & { proc?: string };

/** Rectángulo de `w` metros de ancho alrededor del tramo a→b (en grados). */
function strip(a: [number, number], b: [number, number], w: number): [number, number][] {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const mx = 111320 * Math.cos(lat);
  const my = 110540;
  const dx = (b[0] - a[0]) * mx;
  const dy = (b[1] - a[1]) * my;
  const len = Math.hypot(dx, dy) || 1;
  const ox = (-dy / len) * (w / 2) / mx;
  const oy = (dx / len) * (w / 2) / my;
  return [[a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy], [b[0] - ox, b[1] - oy], [a[0] - ox, a[1] - oy], [a[0] + ox, a[1] + oy]];
}

function square(c: [number, number], w: number): [number, number][] {
  const lat = c[1] * (Math.PI / 180);
  const hx = w / 2 / (111320 * Math.cos(lat));
  const hy = w / 2 / 110540;
  return [[c[0] - hx, c[1] - hy], [c[0] + hx, c[1] - hy], [c[0] + hx, c[1] + hy], [c[0] - hx, c[1] + hy], [c[0] - hx, c[1] - hy]];
}

let lastKey = "";

/** Recalcula la geometría. Devuelve sin tocar el mapa si nada cambió (se llama en cada «idle»). */
export function syncRoute3d(map: MLMap, route: Pt[], altFt: number[], on: boolean, activeIdx = -1) {
  const src = map.getSource(ROUTE3D_SOURCE) as GeoJSONSource | undefined;
  if (!src) return;
  const terrain = map.getTerrain();
  if (!on || !terrain || route.length < 2 || altFt.length !== route.length) {
    if (lastKey !== "off") src.setData({ type: "FeatureCollection", features: [] });
    lastKey = "off";
    return;
  }
  const exag = terrain.exaggeration ?? 1;
  // Ancho en pantalla constante (~5 px) según el zoom y la latitud del centro.
  const z = map.getZoom();
  const mpp = (156543.03 * Math.cos((map.getCenter().lat * Math.PI) / 180)) / 2 ** (z + 1);
  const w = Math.min(3000, Math.max(20, mpp * 5));
  const thick = Math.max(15, mpp * 3);

  const legs = route.slice(1).map((p, i) => distanceNm(route[i], p));
  const total = legs.reduce((s, d) => s + d, 0) || 1;
  const step = Math.max(0.3, total / MAX_PIECES);

  const features: GeoJSON.Feature[] = [];
  const ground = (lon: number, lat: number) => map.queryTerrainElevation([lon, lat]) ?? 0;
  let groundSum = 0;
  const push = (k: string, ring: [number, number][], c: string, base: number, h: number) => {
    features.push({ type: "Feature", properties: { k, c, b: Math.max(0, Math.round(base)), h: Math.max(1, Math.round(h)) }, geometry: { type: "Polygon", coordinates: [ring] } });
  };

  for (let i = 0; i < legs.length; i++) {
    const a = route[i], b = route[i + 1];
    const phase = b.proc ?? (a.proc === "IAC" || a.proc === "STAR" ? a.proc : "ROUTE");
    const color = i + 1 < activeIdx ? FLOWN_COLOR : PHASE_COLOR[phase] ?? PHASE_COLOR.ROUTE;
    const pieces = Math.max(1, Math.ceil(legs[i] / step));
    for (let j = 0; j < pieces; j++) {
      const t0 = j / pieces, t1 = (j + 1) / pieces, tm = (t0 + t1) / 2;
      const p0: [number, number] = [a.lon + (b.lon - a.lon) * t0, a.lat + (b.lat - a.lat) * t0];
      const p1: [number, number] = [a.lon + (b.lon - a.lon) * t1, a.lat + (b.lat - a.lat) * t1];
      const altM = (altFt[i] + (altFt[i + 1] - altFt[i]) * tm) * FT_M * exag;
      const g = ground((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
      groundSum += g;
      const top = altM - g;
      const ring = strip(p0, p1, w);
      push("wall", ring, color, 0, top - thick);
      push("ribbon", ring, color, top - thick, top);
    }
  }
  // Postes en cada punto, del suelo a su altitud.
  route.forEach((p, i) => {
    const g = ground(p.lon, p.lat);
    groundSum += g;
    const top = altFt[i] * FT_M * exag - g;
    if (top > 5) push("pole", square([p.lon, p.lat], w * 0.9), "#ffffff", 0, top);
  });

  const key = `${route.length}|${activeIdx}|${altFt.join(",")}|${Math.round(w)}|${Math.round(groundSum / 50)}|${exag}`;
  if (key === lastKey) return;
  lastKey = key;
  src.setData({ type: "FeatureCollection", features });
}

/** Fuerza a recalcular en la próxima llamada (al cambiar de estilo, la fuente se crea de nuevo). */
export function resetRoute3d() {
  lastKey = "";
}
