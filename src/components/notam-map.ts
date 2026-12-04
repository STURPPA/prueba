// Marca en el mapa los rodajes y pistas cerrados o restringidos por NOTAM vigentes,
// para los aeródromos que se están mirando de cerca. Se actualiza solo cada 5 minutos.
import type { ExpressionSpecification, FilterSpecification, LayerSpecification, Map as MLMap } from "maplibre-gl";
import type { AeroData } from "@/app/api/aero/[icao]/route";
import { affectedFromNotams, rwyMatches, type Affected } from "@/lib/notam-parse";
import { AEROWAY_MINZOOM, LABEL_FONT_BOLD } from "@/lib/map-styles";
import { loadJSON, saveJSON } from "@/lib/storage";
import type { Airport } from "@/lib/airports";

export type NotamSite = { icao: string; lat: number; lon: number; affected: Affected[]; fetched: number };

const RADIUS_NM = 3;
export const NOTAM_REFRESH_MS = 5 * 60 * 1000;
const NONE: FilterSpecification = ["==", ["literal", 1], 0];

/** Polígono circular alrededor del aeródromo, para no confundir rodajes «A» de dos aeródromos. */
function circle(lat: number, lon: number, nm = RADIUS_NM): GeoJSON.Polygon {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * 2 * Math.PI;
    pts.push([lon + (nm / 60) * Math.sin(a) / Math.cos((lat * Math.PI) / 180), lat + (nm / 60) * Math.cos(a)]);
  }
  return { type: "Polygon", coordinates: [pts] };
}

const isLine: ExpressionSpecification = ["==", ["geometry-type"], "LineString"];

export function notamLayers(source: string): LayerSpecification[] {
  const z = AEROWAY_MINZOOM;
  return [
    {
      id: "nt-rwy-limited", type: "line", source, "source-layer": "aeroway", minzoom: z, filter: NONE,
      paint: { "line-color": "#ffb020", "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 5, 15, 20, 17, 60], "line-opacity": 0.55 },
    },
    {
      id: "nt-rwy-closed", type: "line", source, "source-layer": "aeroway", minzoom: z, filter: NONE,
      paint: { "line-color": "#ff3b4f", "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 5, 15, 20, 17, 60], "line-opacity": 0.6 },
    },
    {
      // Cruces blancas sobre la pista cerrada, como en la señalización real.
      id: "nt-rwy-closed-x", type: "symbol", source, "source-layer": "aeroway", minzoom: 13.5, filter: NONE,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 120, "text-field": "✕", "text-font": LABEL_FONT_BOLD,
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 14, 17, 34], "text-allow-overlap": true, "text-rotation-alignment": "map",
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "#ff3b4f", "text-halo-width": 1 },
    },
    {
      id: "nt-twy-limited", type: "line", source, "source-layer": "aeroway", minzoom: z, filter: NONE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ffb020", "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 3, 15, 7, 17, 14], "line-dasharray": [2, 1] },
    },
    {
      id: "nt-twy-closed", type: "line", source, "source-layer": "aeroway", minzoom: z, filter: NONE,
      layout: { "line-cap": "round", "line-join": "round" },
      paint: { "line-color": "#ff3b4f", "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 3, 15, 7, 17, 14] },
    },
    {
      id: "nt-label", type: "symbol", source, "source-layer": "aeroway", minzoom: 13.5, filter: NONE,
      layout: {
        "symbol-placement": "line", "symbol-spacing": 200, "text-field": ["concat", ["get", "ref"], " ✕"],
        "text-font": LABEL_FONT_BOLD, "text-size": 12, "text-rotation-alignment": "viewport", "text-keep-upright": true,
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "#ff3b4f", "text-halo-width": 3 },
    },
  ];
}
export const NOTAM_LAYER_IDS = ["nt-twy-closed", "nt-twy-limited", "nt-rwy-closed", "nt-rwy-limited"];

/** Referencias de pista del mapa (p. ej. «17L/35R») cerca del aeródromo. */
function osmRunwayRefs(map: MLMap, source: string): string[] {
  try {
    const feats = map.querySourceFeatures(source, { sourceLayer: "aeroway", filter: ["all", isLine, ["==", ["get", "class"], "runway"]] });
    return [...new Set(feats.map((f) => String(f.properties?.ref ?? "")).filter(Boolean))];
  } catch {
    return [];
  }
}

function filterFor(map: MLMap, source: string, sites: NotamSite[], kind: "twy" | "rwy", severity: "closed" | "limited"): FilterSpecification {
  const refsAll = kind === "rwy" ? osmRunwayRefs(map, source) : [];
  const parts: ExpressionSpecification[] = [];
  for (const s of sites) {
    const items = s.affected.filter((a) => a.kind === kind && a.severity === severity);
    if (!items.length) continue;
    const refs = kind === "twy" ? items.map((a) => a.ref) : refsAll.filter((r) => items.some((a) => rwyMatches(r, a.ref)));
    if (!refs.length) continue;
    parts.push(["all", ["within", circle(s.lat, s.lon)], ["in", ["get", "ref"], ["literal", refs]]] as ExpressionSpecification);
  }
  if (!parts.length) return NONE;
  return ["all", isLine, ["==", ["get", "class"], kind === "twy" ? "taxiway" : "runway"], ["any", ...parts]] as FilterSpecification;
}

const applied = new WeakMap<MLMap, Record<string, string>>();
function setFilterIfChanged(map: MLMap, id: string, f: FilterSpecification) {
  const prev = applied.get(map) ?? {};
  const json = JSON.stringify(f);
  if (prev[id] === json) return;
  prev[id] = json;
  applied.set(map, prev);
  map.setFilter(id, f);
}

/** Llamar al recrear las capas (cambio de estilo): olvida los filtros aplicados. */
export function resetNotamLayers(map: MLMap) {
  applied.delete(map);
}

export function syncNotamLayers(map: MLMap, source: string, sites: NotamSite[]) {
  if (!map.getLayer("nt-twy-closed")) return;

  const twyC = filterFor(map, source, sites, "twy", "closed");
  const rwyC = filterFor(map, source, sites, "rwy", "closed");
  setFilterIfChanged(map, "nt-twy-closed", twyC);
  setFilterIfChanged(map, "nt-label", twyC);
  setFilterIfChanged(map, "nt-twy-limited", filterFor(map, source, sites, "twy", "limited"));
  setFilterIfChanged(map, "nt-rwy-closed", rwyC);
  setFilterIfChanged(map, "nt-rwy-closed-x", rwyC);
  setFilterIfChanged(map, "nt-rwy-limited", filterFor(map, source, sites, "rwy", "limited"));
}

/** Aeródromos con OACI a menos de 4 NM del centro del mapa. */
export function nearbyAirports(list: Iterable<Airport>, lat: number, lon: number, max = 2): Airport[] {
  const out: [number, Airport][] = [];
  const k = Math.cos((lat * Math.PI) / 180);
  for (const a of list) {
    if (!/^[A-Z]{4}$/.test(a.ident) || a.type === "W") continue;
    const d = Math.hypot((a.lat - lat) * 60, (a.lon - lon) * 60 * k);
    if (d < 4) out.push([d, a]);
  }
  return out.sort((x, y) => x[0] - y[0]).slice(0, max).map(([, a]) => a);
}

/** NOTAM del aeródromo: de la red si se puede (y se guarda), si no, lo último guardado. */
export async function loadSite(a: Airport): Promise<NotamSite | null> {
  const key = `rumbo.aero.${a.ident}`;
  let data: AeroData | null = null;
  try {
    const r = await fetch(`/api/aero/${a.ident}?lat=${a.lat.toFixed(4)}&lon=${a.lon.toFixed(4)}`, { cache: "no-store" });
    if (r.ok) {
      data = (await r.json()) as AeroData;
      if (data.metar || data.notams) saveJSON(key, data);
    }
  } catch { /* sin conexión */ }
  data ??= loadJSON<AeroData | null>(key, null);
  if (!data?.notams) return null;
  return { icao: a.ident, lat: a.lat, lon: a.lon, affected: affectedFromNotams(data.notams), fetched: Date.now() };
}

/** Qué NOTAM explica el tramo tocado. */
export function notamAt(sites: NotamSite[], ref: string, cls: string, lat: number, lon: number) {
  const k = Math.cos((lat * Math.PI) / 180);
  const near = [...sites].sort((a, b) => Math.hypot(a.lat - lat, (a.lon - lon) * k) - Math.hypot(b.lat - lat, (b.lon - lon) * k));
  for (const s of near) {
    const hit = s.affected.find((a) => (cls === "runway" ? a.kind === "rwy" && rwyMatches(ref, a.ref) : a.kind === "twy" && a.ref === ref));
    if (hit) return { site: s, hit };
  }
  return null;
}
