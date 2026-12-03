// Empaqueta puente-msfs/ en public/puente-msfs.zip para descargarlo desde Perfil.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";
const files = {};
for (const f of readdirSync("puente-msfs")) {
  if (f === "node_modules" || f === "package-lock.json") continue;
  let data = readFileSync(`puente-msfs/${f}`);
  if (f.endsWith(".bat")) data = Buffer.from(data.toString().replace(/\r?\n/g, "\r\n"));
  files[`rumbo-puente/${f}`] = new Uint8Array(data);
}
writeFileSync("public/puente-msfs.zip", zipSync(files, { level: 9 }));
console.log("public/puente-msfs.zip", Object.keys(files).length, "archivos");
