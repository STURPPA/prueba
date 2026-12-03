// Genera public/data/airports.json desde los CSV de OurAirports (dominio público).
// Uso: node scripts/build-airports.mjs <carpeta-con-csv>
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("Falta la carpeta con airports.csv, runways.csv y airport-frequencies.csv");

function parseCSV(text) {
  const rows = [];
  let row = [], field = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
    else if (c !== "\r") field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...data] = rows;
  return data.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

const read = (f) => parseCSV(readFileSync(join(dir, f), "utf8"));
const TYPES = { large_airport: "L", medium_airport: "M", small_airport: "S", seaplane_base: "W" };

const runways = new Map();
for (const r of read("runways.csv")) {
  if (r.closed === "1") continue;
  const name = [r.le_ident, r.he_ident].filter(Boolean).join("/");
  if (!name) continue;
  const list = runways.get(r.airport_ref) ?? [];
  const hdg = r.le_heading_degT ? Math.round(Number(r.le_heading_degT)) : null;
  list.push([name, Number(r.length_ft) || 0, r.surface || "", hdg]);
  runways.set(r.airport_ref, list);
}

const freqs = new Map();
for (const f of read("airport-frequencies.csv")) {
  const mhz = Number(f.frequency_mhz);
  if (!mhz) continue;
  const list = freqs.get(f.airport_ref) ?? [];
  list.push([f.type || f.description || "?", Math.round(mhz * 1000) / 1000]);
  freqs.set(f.airport_ref, list);
}

const out = [];
for (const a of read("airports.csv")) {
  const t = TYPES[a.type];
  if (!t) continue;
  const lat = Number(a.latitude_deg), lon = Number(a.longitude_deg);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
  const ident = a.icao_code || a.gps_code || a.ident;
  out.push([
    ident,
    a.name,
    t,
    Math.round(lat * 1e5) / 1e5,
    Math.round(lon * 1e5) / 1e5,
    a.elevation_ft === "" ? null : Number(a.elevation_ft),
    a.iso_country,
    a.municipality,
    runways.get(a.id) ?? [],
    freqs.get(a.id) ?? [],
  ]);
}

// Archivo principal (se carga al abrir la app): aeródromos medianos y grandes de todo el mundo y
// todos los de Sudamérica y la Antártica. El resto (pistas pequeñas e hidrobases de otros
// continentes) va en un segundo archivo que solo se descarga al buscar.
const REGION = new Set(["AR", "BO", "BR", "CL", "CO", "EC", "FK", "GF", "GY", "PE", "PY", "SR", "UY", "VE", "AQ", "GS"]);
const main = out.filter((a) => a[2] === "L" || a[2] === "M" || REGION.has(a[6]));
const world = out.filter((a) => !(a[2] === "L" || a[2] === "M" || REGION.has(a[6])));
mkdirSync("public/data", { recursive: true });
writeFileSync("public/data/airports.json", JSON.stringify(main));
writeFileSync("public/data/airports-world.json", JSON.stringify(world));
console.log(`${main.length} aeródromos en airports.json y ${world.length} en airports-world.json`);
