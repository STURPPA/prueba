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

/** Sin nombres de terceros en la app: nombres limpios de capa y carpetas. */
const clean = (s) => s.replace(/\s*@\w+(\.xlsx)?/gi, "").replace(/\.xlsx$/i, "").replace(/\s+Chile$/, "").trim();

/** De la ficha de cada aeródromo solo se guarda la información pedida. */
const KEEP = [
  ["REGIÓN", "Región"], ["CIUDAD", "Ciudad"], ["USO", "Uso"], ["COORDENADAS", "Coordenadas"],
  ["ELEVACIÓN FT", "Elevación (ft)"], ["ORIENTACIÓN", "Orientación"], ["DIMENSIÓN", "Dimensión (m)"],
  ["COMBUSTIBLE", "Combustible"], ["CONTACTO", "Contacto combustible"], ["TELÉFONO", "Teléfono"], ["CORREO", "Correo"],
];
function fields(desc) {
  const out = {};
  let key = null;
  for (const line of desc.split("\n")) {
    const m = line.match(/^([A-ZÁÉÍÓÚÑa-z][A-ZÁÉÍÓÚÑa-z @/()]+):\s?(.*)$/);
    if (m && !line.startsWith(" ")) { key = m[1].trim(); out[key] = m[2].trim(); }
    else if (key) out[key] += " " + line.trim();
  }
  return out;
}
function fuelTypes(ser = "") {
  const s = ser.toUpperCase();
  const t = [];
  const av = s.match(/AVGAS\s*(100\s*\/\s*130|100\s*LL|100)?/);
  if (av) t.push(`AVGAS${av[1] ? " " + av[1].replace(/\s+/g, "") : ""}`);
  if (/JET\s*A-?1/.test(s)) t.push("JET A1");
  else if (/\bJET\b/.test(s)) t.push("JET");
  if (/MOGAS/.test(s)) t.push("MOGAS");
  return t;
}
function airportDesc(desc) {
  const f = fields(desc);
  const lines = [];
  for (const [k, label] of KEEP) {
    let v = (f[k] ?? "").replace(/\s+/g, " ").trim();
    if (!v || v === "-" || v === "NIL") continue;
    if (k === "COMBUSTIBLE") {
      const types = fuelTypes(f.SER);
      if (types.length) v += ` (${types.join(", ")})`;
    }
    lines.push(`${label}: ${v}`);
  }
  return lines.join("\n");
}

for (const [src, out] of [["aerodromos-chile", "aerodromos-chile"]]) {
  const bytes = new Uint8Array(readFileSync(`scripts/capas/${src}.kmz`));
  const o = parseKmlFile(bytes, `${src}.kmz`);
  o.name = "Aeródromos de Chile";
  o.folders = o.folders.map(clean);
  const round = (c) => (Array.isArray(c[0]) ? c.map(round) : [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5]);
  for (const f of o.data.features) {
    f.geometry.coordinates = round(f.geometry.coordinates);
    const p = f.properties;
    p.folder = clean(p.folder);
    p.name = p.name.replace(/\s*@\w+/g, "").trim();
    p.desc = p.folder === "Aeródromos" && f.geometry.type === "Point"
      ? airportDesc(p.desc)
      : p.desc.split("\n").filter((l) => !/@\w|instagram|finalcorto/i.test(l)).join("\n");
  }
  writeFileSync(`public/data/capas/${out}.json`, JSON.stringify(o));
  console.log(out, o.data.features.length, "elementos", o.folders);
}
