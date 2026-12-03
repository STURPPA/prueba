import type { StyleSpecification } from "maplibre-gl";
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
