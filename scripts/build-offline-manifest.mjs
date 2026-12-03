// Lista los archivos que el modo sin conexión descarga, con su peso, para mostrar
// cuánto ocupa cada paquete antes de bajarlo. Correr después de cambiar datos o cartas.
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const PUB = "public";
function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    return d.isDirectory() ? walk(p) : [p];
  });
}
const entry = (p) => ["/" + relative(PUB, p).split("\\").join("/"), statSync(p).size];

const data = walk(join(PUB, "data")).filter((p) => p.endsWith(".json") && !p.endsWith("offline-manifest.json")).map(entry);
const app = [...walk(join(PUB, "maplibre")), ...walk(join(PUB, "aip-geo"))].map(entry);
const aip = {};
for (const icao of readdirSync(join(PUB, "aip"))) {
  const dir = join(PUB, "aip", icao);
  if (!statSync(dir).isDirectory()) continue;
  aip[icao] = walk(dir).map(entry);
}
writeFileSync(join(PUB, "data", "offline-manifest.json"), JSON.stringify({ data, app, aip }));
const sum = (l) => l.reduce((s, [, b]) => s + b, 0);
console.log("datos", (sum(data) / 1e6).toFixed(1), "MB · app", (sum(app) / 1e6).toFixed(1), "MB · cartas", (Object.values(aip).reduce((s, l) => s + sum(l), 0) / 1e6).toFixed(1), "MB");
