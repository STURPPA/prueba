// Convierte las capas KMZ incluidas a GeoJSON listo para usar, para no procesar el KML en el teléfono.
// Uso: node --experimental-strip-types scripts/build-capas.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { DOMParser } from "linkedom";
globalThis.DOMParser = class extends DOMParser {
  parseFromString(text, type) {
    return super.parseFromString(type === "text/html" ? `<!doctype html><html><body>${text}</body></html>` : text, type);
  }
};
const { parseKmlFile } = await import("../src/lib/kml.ts");
for (const name of ["finalcorto"]) {
  const bytes = new Uint8Array(readFileSync(`scripts/capas/${name}.kmz`));
  const o = parseKmlFile(bytes, `${name}.kmz`);
  const round = (c) => (Array.isArray(c[0]) ? c.map(round) : [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5]);
  for (const f of o.data.features) f.geometry.coordinates = round(f.geometry.coordinates);
  writeFileSync(`public/data/capas/${name}.json`, JSON.stringify(o));
  console.log(name, o.data.features.length, "elementos", o.folders);
}
