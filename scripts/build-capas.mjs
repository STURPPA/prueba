// Arma la capa incluida «AIP Chile» (GeoJSON listo para usar) solo con datos del AIP Chile Vol. I y II,
// sacados por los scripts aip-*.py a public/data/. Ya no usa ningún KMZ.
// Uso: node scripts/build-capas.mjs
import { readFileSync, writeFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(`public/data/${f}`, "utf8"));
const r5 = (v) => Math.round(v * 1e5) / 1e5;
const ringOf = (ring) => ({ type: "Polygon", coordinates: [ring.map(([x, y]) => [r5(x), r5(y)])] });
const pointOf = (lon, lat) => ({ type: "Point", coordinates: [r5(lon), r5(lat)] });
const style = (color, fillOpacity, strokeWidth = 1) => ({ stroke: color, strokeWidth, fill: color, fillOpacity, color });

const F = {
  navaids: "Radioayudas",
  vfr: "Puntos visuales (TMA Santiago)",
  D: "Zonas Peligrosas",
  enr55: "Parapentes, láser y globos",
  volc: "Volcanes (3 NM)",
  R: "Zonas Restringidas",
  P: "Zonas Prohibidas",
  rpas: "Zonas solo drones (RPAS)",
  ctr: "CTR (clase D)",
  atz: "ATZ",
  ad: "Aeródromos",
};
const STYLE = {
  [F.navaids]: style("#757575", 0.25, 2),
  [F.vfr]: style("#0288D1", 0.25, 2),
  [F.D]: style("#55aaff", 0.5),
  [F.enr55]: style("#ff8a3d", 0.22),
  [F.volc]: style("#e0457b", 0.15),
  [F.R]: style("#ffff00", 0.25),
  [F.P]: style("#fc0711", 0.4),
  [F.rpas]: style("#b06cff", 0.25),
  [F.ctr]: style("#4f8cff", 0.07, 2),
  [F.atz]: style("#7cb342", 0.5),
  [F.ad]: style("#FFD600", 0.25, 2),
};
const features = [];
const add = (folder, geometry, name, desc) => features.push({ type: "Feature", geometry, properties: { name, desc, folder, ...STYLE[folder] } });

/** Torre o AFIS del aeródromo (ENR 4.1), para las ATZ y CTR. */
const freqs = read("aip-freqs.json");
const twr = (icao) => {
  const svc = freqs[icao]?.svc ?? [];
  const s = svc.find((x) => x.ser === "TWR") ?? svc.find((x) => x.ser === "AFIS") ?? svc[0];
  return s ? `${s.call || s.label}: ${s.freqs.filter((f) => !f.endsWith("121.500")).join(" / ")} MHz` : null;
};

// Radioayudas (GEN 2.5 y ENR 4.1).
for (const n of read("aip-navaids.json")) {
  add(F.navaids, pointOf(n.lon, n.lat), n.id, [
    `Radioayuda: ${n.type}`,
    `Frecuencia: ${n.freq}${n.ch ? ` (CH ${n.ch})` : ""}`,
    n.ad ? `Aeródromo: ${n.ad}` : n.name ? `Estación: ${n.name}` : null,
    n.scope ? `Alcance: ${n.scope === "AE" ? "aproximación y en ruta" : n.scope === "A" ? "aproximación" : "en ruta"}` : null,
    `Fuente: AIP Chile ${n.src}.`,
  ].filter(Boolean).join("\n"));
}

// Puntos de notificación visual con coordenadas publicadas (ENR 7.8).
for (const p of read("aip-vfr-points.json")) {
  add(F.vfr, pointOf(p.lon, p.lat), p.name, [`Punto ${p.point}: ${p.desc}`, `Fuente: AIP Chile ${p.src}.`].join("\n"));
}

// Zonas P/R/D (ENR 5.1). Las que solo prohíben drones van en su propia carpeta (oculta por omisión).
for (const z of read("aip-zones.json")) {
  if (!z.ring) continue;
  add(z.rpas ? F.rpas : F[z.type], ringOf(z.ring), `${z.id} - ${z.name}`, [
    `Límite superior: ${z.upper}`, `Límite inferior: ${z.lower}`, `FIR: ${z.fir}`,
    ...(z.remarks ? [z.remarks] : []), ...(z.rpas ? ["Solo para drones (RPA/RPAS)."] : []), "Fuente: AIP Chile ENR 5.1.",
  ].join("\n"));
}

// Parapentes, alas delta, láser y globos (ENR 5.5).
for (const z of read("aip-enr55.json")) {
  if (!z.ring) continue;
  add(F.enr55, ringOf(z.ring), z.name, [
    `Límite superior: ${z.upper}`, `Límite inferior: ${z.lower}`,
    ...(z.user ? [`Explotador: ${z.user}`] : []), ...(z.remarks ? [z.remarks] : []), `Fuente: AIP Chile ${z.src ?? "ENR 5.5"}.`,
  ].join("\n"));
}

// Volcanes activos (ENR 5.3.2): área de actividad volcánica de 3 NM.
{
  const R = 3440.065, rad = Math.PI / 180;
  const circle = (lat, lon, nm) => Array.from({ length: 33 }, (_, i) => {
    const b = (i % 32) * 360 / 32 * rad, d = nm / R, p1 = lat * rad, l1 = lon * rad;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
    const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [l2 / rad, p2 / rad];
  });
  for (const v of read("aip-volcanes.json")) {
    const elev = v.elevM ? `${v.elevM} m (${Math.round(v.elevM * 3.28084)} ft)` : "sin dato";
    add(F.volc, ringOf(circle(v.lat, v.lon, 3)), `Volcán ${v.name.replace(/^Volcán\s+/, "")}`,
      `Elevación: ${elev}\nÁrea de actividad volcánica: círculo de 3 NM alrededor del volcán.\nCeniza y actividad: ${v.cmr} (FIR ${v.fir}) y NOTAM/ASHTAM.\nFuente: AIP Chile ENR 5.3.2.`);
  }
}

// CTR clase D y ATZ (ENR 4.1 y AD 2.17).
{
  const { ctr, atz } = read("aip-ctr.json");
  for (const z of ctr) {
    add(F.ctr, ringOf(z.ring), `CTR ${z.icao} - ${z.name}`, [`Límite superior: ${z.upper}`, "Límite inferior: GND",
      "Clase D: para entrar se necesita autorización de la torre.", twr(z.icao), "Fuente: AIP Chile (ENR 4.1 y AD 2.17)."].filter(Boolean).join("\n"));
  }
  for (const z of atz) {
    add(F.atz, ringOf(z.ring), `ATZ ${z.icao}`, [`Límite superior: ${z.upper}`, "Límite inferior: GND", twr(z.icao),
      "Fuente: AIP Chile (ENR 4.1 y AD 2.17)."].filter(Boolean).join("\n"));
  }
}

// Aeródromos de AD 3.1 (Vol. I). Los que ya están en la base se unen a ella en la app y no se dibujan dos veces.
for (const [icao, a] of Object.entries(read("aip-ad3.json"))) {
  if (!a.pos) continue;
  const [city, ...rest] = a.name.split("/");
  const name = rest.length ? rest.join("/").trim() : a.name;
  add(F.ad, pointOf(a.pos[1], a.pos[0]), `${icao} - ${name}`, [
    rest.length ? `Ciudad: ${city.trim().replace(/\b\p{L}+/gu, (w) => w[0] + w.slice(1).toLowerCase())}` : null,
    a.elevFt != null ? `Elevación: ${a.elevFt} ft` : null,
    ...a.rwys.map((r) => `Pista ${r.rwy}: ${r.len} × ${r.wid} m${a.sfc ? ` (${a.sfc})` : ""}`),
    a.ser ? `Servicios: ${a.ser}` : null,
    a.hours ? `Horario: ${a.hours} (UTC)` : null,
    a.adm ? `Administrador y contacto: ${a.adm}` : null,
    `Fuente: AIP Chile AD 3.1${a.page ? `, pág. ${a.page}` : ""}.`,
  ].filter(Boolean).join("\n"));
}

features.forEach((f, i) => (f.properties.fid = i));
const folders = Object.values(F).filter((f) => features.some((x) => x.properties.folder === f));
const out = { name: "AIP Chile", folders, data: { type: "FeatureCollection", features } };
writeFileSync("public/data/capas/aerodromos-chile.json", JSON.stringify(out));
const count = Object.fromEntries(folders.map((f) => [f, features.filter((x) => x.properties.folder === f).length]));
console.log("aerodromos-chile", features.length, "elementos", count);
