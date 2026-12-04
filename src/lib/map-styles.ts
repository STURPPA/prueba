import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";
import type { MapStyleId } from "@/components/nav-provider";

const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
export const LABEL_FONT = ["Noto Sans Regular"];
export const LABEL_FONT_BOLD = ["Noto Sans Bold"];

function raster(tiles: string[], attribution: string, maxzoom: number): StyleSpecification {
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: { base: { type: "raster", tiles, tileSize: 256, maxzoom, attribution } },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#0a0e13" } },
      { id: "base", type: "raster", source: "base" },
    ],
  };
}

/** Imágenes satelitales de Esri con nombres de lugares encima, al estilo Google Earth. */
function satellite(): StyleSpecification {
  const esri = (service: string) => `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`;
  return {
    version: 8,
    glyphs: GLYPHS,
    sources: {
      base: { type: "raster", tiles: [esri("World_Imagery")], tileSize: 256, maxzoom: 18, attribution: "Imágenes © Esri, Maxar, Earthstar Geographics" },
      places: { type: "raster", tiles: [esri("Reference/World_Boundaries_and_Places")], tileSize: 256, maxzoom: 18 },
    },
    layers: [
      { id: "bg", type: "background", paint: { "background-color": "#0a0e13" } },
      { id: "base", type: "raster", source: "base" },
      { id: "places", type: "raster", source: "places", paint: { "raster-opacity": 0.85 } },
    ],
  };
}

/** Modelo de elevación global gratuito (Terrain Tiles de AWS, formato Terrarium). */
export const DEM_SOURCE = {
  type: "raster-dem" as const,
  tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
  encoding: "terrarium" as const,
  tileSize: 256,
  maxzoom: 14,
  attribution: "Relieve: Terrain Tiles (Mapzen, AWS)",
};

export const MAP_STYLES: Record<MapStyleId, { label: string; style: string | StyleSpecification }> = {
  oscuro: { label: "Oscuro", style: "https://tiles.openfreemap.org/styles/dark" },
  claro: { label: "Calles", style: "https://tiles.openfreemap.org/styles/liberty" },
  topo: {
    label: "Topográfico",
    style: raster(
      ["a", "b", "c"].map((s) => `https://${s}.tile.opentopomap.org/{z}/{x}/{y}.png`),
      '© <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA), © OpenStreetMap',
      17,
    ),
  },
  satelite: { label: "Satélite", style: satellite() },
};

/** Estilo mínimo sin teselas: si no hay conexión, al menos se ven aeródromos, ruta y avión. */
export const OFFLINE_STYLE: StyleSpecification = {
  version: 8,
  glyphs: GLYPHS,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": "#0d1218" } }],
};

/** Teselas vectoriales de OpenFreeMap (esquema OpenMapTiles): pistas, rodajes y plataformas de OSM. */
export const AEROWAY_TILEJSON = "https://tiles.openfreemap.org/planet";
export const AEROWAY_SOURCE = { type: "vector" as const, url: AEROWAY_TILEJSON, attribution: "Rodajes © OpenStreetMap" };
/** Zoom desde el que se ven las calles de rodaje. */
export const AEROWAY_MINZOOM = 12.5;

const isLine: ExpressionSpecification = ["==", ["geometry-type"], "LineString"];
const isPoly: ExpressionSpecification = ["==", ["geometry-type"], "Polygon"];

/** Capas de pistas, rodajes y plataformas al estilo de las cartas de aeródromo del AIP. */
export function aerowayLayers(source: string): LayerSpecification[] {
  const z = AEROWAY_MINZOOM;
  return [
    {
      id: "aw-apron", type: "fill", source, "source-layer": "aeroway", minzoom: z,
      filter: ["all", isPoly, ["==", ["get", "class"], "apron"]],
      paint: { "fill-color": "#9aa7b4", "fill-opacity": ["interpolate", ["linear"], ["zoom"], z, 0, 14, 0.35] },
    },
    {
      id: "aw-runway-area", type: "fill", source, "source-layer": "aeroway", minzoom: z,
      filter: ["all", isPoly, ["==", ["get", "class"], "runway"]],
      paint: { "fill-color": "#2b2f36", "fill-opacity": 0.85 },
    },
    {
      id: "aw-taxiway-casing", type: "line", source, "source-layer": "aeroway", minzoom: z,
      filter: ["all", isLine, ["==", ["get", "class"], "taxiway"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#1a1d22",
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 2.5, 15, 9, 17, 30],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], z, 0, 13.2, 0.75],
      },
    },
    {
      id: "aw-taxiway", type: "line", source, "source-layer": "aeroway", minzoom: z,
      filter: ["all", isLine, ["==", ["get", "class"], "taxiway"]],
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#ffd23f",
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 1, 15, 2.5, 17, 5],
        "line-opacity": ["interpolate", ["linear"], ["zoom"], z, 0, 13.2, 1],
      },
    },
    {
      id: "aw-runway-body", type: "line", source, "source-layer": "aeroway", minzoom: z,
      filter: ["all", isLine, ["==", ["get", "class"], "runway"]],
      layout: { "line-cap": "butt" },
      paint: {
        "line-color": "#3a3f47",
        "line-width": ["interpolate", ["exponential", 2], ["zoom"], z, 3, 15, 14, 17, 50],
        "line-opacity": 0.95,
      },
    },
    {
      id: "aw-runway", type: "line", source, "source-layer": "aeroway", minzoom: 13.5,
      filter: ["all", isLine, ["==", ["get", "class"], "runway"]],
      layout: { "line-cap": "butt" },
      paint: {
        "line-color": "#f2f4f7",
        "line-width": ["interpolate", ["linear"], ["zoom"], 13.5, 1, 17, 2.5],
        "line-dasharray": [4, 3],
      },
    },
    {
      id: "aw-taxiway-label", type: "symbol", source, "source-layer": "aeroway", minzoom: 13.5,
      filter: ["all", isLine, ["==", ["get", "class"], "taxiway"], ["has", "ref"]],
      layout: {
        "symbol-placement": "line",
        "symbol-spacing": 220,
        "text-field": ["get", "ref"],
        "text-font": LABEL_FONT_BOLD,
        "text-size": ["interpolate", ["linear"], ["zoom"], 13.5, 11, 17, 15],
        "text-rotation-alignment": "viewport",
        "text-keep-upright": true,
        "text-padding": 4,
      },
      // Letra negra sobre amarillo, como en las cartas de aeródromo.
      paint: { "text-color": "#111111", "text-halo-color": "#ffd23f", "text-halo-width": 3 },
    },
    {
      id: "aw-runway-label", type: "symbol", source, "source-layer": "aeroway", minzoom: 13,
      filter: ["all", isLine, ["==", ["get", "class"], "runway"], ["has", "ref"]],
      layout: {
        "symbol-placement": "line-center",
        "text-field": ["concat", "RWY ", ["get", "ref"]],
        "text-font": LABEL_FONT_BOLD,
        "text-size": 12,
        "text-rotation-alignment": "viewport",
      },
      paint: { "text-color": "#ffffff", "text-halo-color": "#111111", "text-halo-width": 2 },
    },
  ];
}
