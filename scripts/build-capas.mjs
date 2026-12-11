// Arma la capa incluida «Aeródromos de Chile» (GeoJSON listo para usar). Manda el AIP Chile Vol. I y II
// (JSON de los scripts aip-*.py): todo lo que el AIP publica sale de ahí y su copia en el KMZ se borra.
// Del KMZ quedan solo los elementos y datos que el AIP no trae (puntos visuales sin coordenadas en el AIP,
// ATZ sin límites publicados, aeródromos que no figuran, región, uso y contactos).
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

/**
 * Zonas P/R/D del AIP (ENR 5.1, ver scripts/aip-zones.py): mandan sobre el dibujo del KML, que
 * tenía 33 de las 78 zonas, sin límites verticales y algunos círculos con otro radio. Las zonas que
 * solo prohíben drones van en su propia carpeta (oculta por omisión).
 */
const RPAS_FOLDER = "Zonas solo drones (RPAS)";
function addAipZones(o) {
  const zones = JSON.parse(readFileSync("public/data/aip-zones.json", "utf8"));
  const FOLDER = { P: "Zonas Prohibidas", R: "Zonas Restringidas", D: "Zonas Peligrosas" };
  const style = (folder) => {
    const f = o.data.features.find((x) => x.properties.folder === folder);
    const { stroke, strokeWidth, fill, fillOpacity, color } = f.properties;
    return { stroke, strokeWidth, fill, fillOpacity, color };
  };
  const styles = Object.fromEntries(Object.values(FOLDER).map((f) => [f, style(f)]));
  styles[RPAS_FOLDER] = { stroke: "#b06cff", strokeWidth: 1, fill: "#b06cff", fillOpacity: 0.25, color: "#b06cff" };
  const idOf = (name) => /^SC-[PRD]\d+/.exec(name)?.[0];
  const byId = new Map(zones.map((z) => [z.id, z]));
  const desc = (z) => [
    `Límite superior: ${z.upper}`, `Límite inferior: ${z.lower}`, `FIR: ${z.fir}`,
    ...(z.remarks ? [z.remarks] : []), ...(z.rpas ? ["Solo para drones (RPA/RPAS)."] : []), "Fuente: AIP Chile ENR 5.1.",
  ].join("\n");
  // Zonas del KML: se quitan las que el AIP dibuja; las demás quedan con los datos del AIP.
  o.data.features = o.data.features.filter((f) => {
    const id = Object.values(FOLDER).includes(f.properties.folder) && idOf(f.properties.name);
    const z = id && byId.get(id);
    if (!z) return true;
    if (z.ring) return false;
    f.properties.name = `${z.id} - ${z.name}`;
    f.properties.desc = desc(z);
    return true;
  });
  for (const z of zones) {
    if (!z.ring) continue;
    const folder = z.rpas ? RPAS_FOLDER : FOLDER[z.type];
    o.data.features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [z.ring.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5])] },
      properties: { name: `${z.id} - ${z.name}`, desc: desc(z), folder, ...styles[folder] },
    });
  }
  const i = o.folders.indexOf("Zonas Prohibidas");
  if (!o.folders.includes(RPAS_FOLDER)) o.folders.splice(i + 1, 0, RPAS_FOLDER);
}

/** Parapentes, alas delta, láser y globos cautivos del AIP ENR 5.5 (scripts/aip-enr55.py). */
const ENR55_FOLDER = "Parapentes, láser y globos";
function addAipEnr55(o) {
  const zones = JSON.parse(readFileSync("public/data/aip-enr55.json", "utf8"));
  const style = { stroke: "#ff8a3d", strokeWidth: 1, fill: "#ff8a3d", fillOpacity: 0.22, color: "#ff8a3d" };
  for (const z of zones) {
    if (!z.ring) continue;
    const desc = [
      `Límite superior: ${z.upper}`, `Límite inferior: ${z.lower}`,
      ...(z.user ? [`Explotador: ${z.user}`] : []), ...(z.remarks ? [z.remarks] : []), `Fuente: AIP Chile ${z.src ?? "ENR 5.5"}.`,
    ].join("\n");
    o.data.features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [z.ring.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5])] },
      properties: { name: z.name, desc, folder: ENR55_FOLDER, ...style },
    });
  }
  if (!o.folders.includes(ENR55_FOLDER)) o.folders.splice(o.folders.indexOf("Zonas Peligrosas") + 1, 0, ENR55_FOLDER);
}

/** Volcanes activos del AIP ENR 5.3.2: área de actividad volcánica de 3 NM (scripts/aip-volcanes.py). */
const VOLC_FOLDER = "Volcanes (3 NM)";
function addAipVolcanoes(o) {
  const list = JSON.parse(readFileSync("public/data/aip-volcanes.json", "utf8"));
  const style = { stroke: "#e0457b", strokeWidth: 1, fill: "#e0457b", fillOpacity: 0.15, color: "#e0457b" };
  const R = 3440.065, rad = Math.PI / 180;
  const ring = (lat, lon, nm) => Array.from({ length: 33 }, (_, i) => {
    const b = (i % 32) * 360 / 32 * rad, d = nm / R, p1 = lat * rad, l1 = lon * rad;
    const p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
    const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
    return [Math.round(l2 / rad * 1e5) / 1e5, Math.round(p2 / rad * 1e5) / 1e5];
  });
  for (const v of list) {
    const elev = v.elevM ? `${v.elevM} m (${Math.round(v.elevM * 3.28084)} ft)` : "sin dato";
    o.data.features.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [ring(v.lat, v.lon, 3)] },
      properties: {
        name: `Volcán ${v.name.replace(/^Volcán\s+/, "")}`,
        desc: `Elevación: ${elev}\nÁrea de actividad volcánica: círculo de 3 NM alrededor del volcán.\nCeniza y actividad: ${v.cmr} (FIR ${v.fir}) y NOTAM/ASHTAM.\nFuente: AIP Chile ENR 5.3.2.`,
        folder: VOLC_FOLDER, ...style,
      },
    });
  }
  if (!o.folders.includes(VOLC_FOLDER)) o.folders.splice(o.folders.indexOf(ENR55_FOLDER) + 1, 0, VOLC_FOLDER);
}

/** CTR clase D y ATZ transcritas del AIP (scripts/aip-ctr.py), con la frecuencia de la torre. */
function addAipCtr(o) {
  const { ctr, atz } = JSON.parse(readFileSync("public/data/aip-ctr.json", "utf8"));
  const freqs = JSON.parse(readFileSync("public/data/aip-freqs.json", "utf8"));
  const twr = (icao) => {
    const svc = freqs[icao]?.svc ?? [];
    const s = svc.find((x) => x.ser === "TWR") ?? svc.find((x) => x.ser === "AFIS") ?? svc[0];
    return s ? `${s.call || s.label}: ${s.freqs.filter((f) => !f.endsWith("121.500")).join(" / ")} MHz` : null;
  };
  const ring = (r) => ({ type: "Polygon", coordinates: [r] });
  const CTR = "CTR (clase D)";
  for (const z of ctr) {
    o.data.features.push({
      type: "Feature", geometry: ring(z.ring),
      properties: {
        name: `CTR ${z.icao} - ${z.name}`, folder: CTR,
        desc: [`Límite superior: ${z.upper}`, "Límite inferior: GND", "Clase D: para entrar se necesita autorización de la torre.", twr(z.icao), "Fuente: AIP Chile (ENR 4.1 y AD 2.17)."].filter(Boolean).join("\n"),
        stroke: "#4f8cff", strokeWidth: 2, fill: "#4f8cff", fillOpacity: 0.07, color: "#4f8cff",
      },
    });
  }
  // ATZ: las que el AIP publica reemplazan a las del KMZ. Quedan del KMZ las que el AIP no limita
  // (SCLC, SCCV, FIZ SCSN), con la frecuencia de la torre o AFIS del AIP si la hay.
  const atzStyle = o.data.features.find((f) => f.properties.folder === "ATZ").properties;
  const aipAtz = new Set(atz.map((z) => z.icao));
  o.data.features = o.data.features.filter((f) => f.properties.folder !== "ATZ" || !(f.properties.name.startsWith("ATZ ") && aipAtz.has(f.properties.name.split(" ").pop())));
  for (const f of o.data.features) {
    if (f.properties.folder !== "ATZ") continue;
    const icao = f.properties.name.split(" ").pop();
    const t = twr(icao) ?? (icao === "SCLC" ? "Vitacura: TIBA 133.1 MHz (AIP ENR 4.1)" : null);
    f.properties.desc = [t ?? f.properties.desc, "Límites no publicados en el AIP: dibujo de la DGAC (KMZ)."].join("\n");
  }
  for (const z of atz) {
    o.data.features.push({
      type: "Feature", geometry: ring(z.ring),
      properties: {
        name: `ATZ ${z.icao}`, folder: "ATZ",
        desc: [`Límite superior: ${z.upper}`, "Límite inferior: GND", twr(z.icao), "Fuente: AIP Chile (ENR 4.1 y AD 2.17)."].filter(Boolean).join("\n"),
        stroke: atzStyle.stroke, strokeWidth: atzStyle.strokeWidth, fill: atzStyle.fill, fillOpacity: atzStyle.fillOpacity, color: atzStyle.color,
      },
    });
  }
  if (!o.folders.includes(CTR)) o.folders.splice(o.folders.indexOf("ATZ"), 0, CTR);
}

/** Radioayudas del AIP (GEN 2.5 y ENR 4.1). Del KMZ quedan solo las que el AIP vigente no lista. */
function addAipNavaids(o) {
  const list = JSON.parse(readFileSync("public/data/aip-navaids.json", "utf8"));
  const kind = (t) => (/NDB|^L$/.test(t) ? "NDB" : "VOR");
  const have = new Set(list.map((n) => `${n.id}|${kind(n.type)}`));
  const st = o.data.features.find((f) => f.properties.folder === "Radioayudas").properties;
  o.data.features = o.data.features.filter((f) => {
    if (f.properties.folder !== "Radioayudas") return true;
    const t = /RADIOAYUDA: (.*)/.exec(f.properties.desc)?.[1] ?? "";
    if (have.has(`${f.properties.name}|${kind(t.trim())}`)) return false;
    f.properties.desc += "\nNo figura en el AIP vigente (GEN 2.5 / ENR 4.1): dato de la DGAC (KMZ), verificar.";
    return true;
  });
  for (const n of list) {
    o.data.features.push({
      type: "Feature", geometry: { type: "Point", coordinates: [n.lon, n.lat] },
      properties: {
        name: n.id, folder: "Radioayudas", stroke: st.stroke, strokeWidth: st.strokeWidth, fill: st.fill, fillOpacity: st.fillOpacity, color: st.color,
        desc: [`Radioayuda: ${n.type}`, `Frecuencia: ${n.freq}${n.ch ? ` (CH ${n.ch})` : ""}`,
          n.ad ? `Aeródromo: ${n.ad}` : n.name ? `Estación: ${n.name}` : null,
          n.scope ? `Alcance: ${n.scope === "AE" ? "aproximación y en ruta" : n.scope === "A" ? "aproximación" : "en ruta"}` : null,
          `Fuente: AIP Chile ${n.src}.`].filter(Boolean).join("\n"),
      },
    });
  }
}

/** Puntos visuales con coordenadas en el AIP (ENR 7.8) reemplazan a los del KMZ con el mismo nombre. */
function addAipVfrPoints(o) {
  const list = JSON.parse(readFileSync("public/data/aip-vfr-points.json", "utf8"));
  const norm = (s) => s.toUpperCase().replace(/[^A-Z]/g, "");
  const have = new Set(list.map((p) => norm(p.name)));
  const FOLDER = "WPT Visuales Santiago";
  const st = o.data.features.find((f) => f.properties.folder === FOLDER).properties;
  o.data.features = o.data.features.filter((f) => !(f.properties.folder.startsWith("WPT Visuales") && have.has(norm(f.properties.name))));
  for (const p of list) {
    o.data.features.push({
      type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] },
      properties: { name: p.name, folder: FOLDER, desc: `Punto ${p.point}: ${p.desc}\nFuente: AIP Chile ${p.src}.`,
        stroke: st.stroke, strokeWidth: st.strokeWidth, fill: st.fill, fillOpacity: st.fillOpacity, color: st.color },
    });
  }
}

/**
 * Aeródromos de AD 3.1 (AIP Vol. I): posición, elevación, pistas, servicios y contacto del AIP. Si el KMZ
 * tenía el mismo aeródromo, de su ficha solo se agregan los datos que el AIP no trae (región, uso,
 * contacto de combustible, teléfono, correo). Los aeródromos que el AIP no lista quedan como venían.
 */
const KMZ_ONLY = ["Región", "Uso", "Contacto combustible", "Teléfono", "Correo"];
function addAipAerodromes(o) {
  const ad3 = JSON.parse(readFileSync("public/data/aip-ad3.json", "utf8"));
  const st = o.data.features.find((f) => f.properties.folder === "Aeródromos").properties;
  const kmz = new Map();
  o.data.features = o.data.features.filter((f) => {
    if (f.properties.folder !== "Aeródromos" || f.geometry.type !== "Point") return true;
    const icao = /^(SC[A-Z0-9]{2})\b/.exec(f.properties.name)?.[1];
    if (!icao || !ad3[icao]?.pos) return true;
    kmz.set(icao, f.properties.desc);
    return false;
  });
  const title = (w) => w.replace(/\p{L}+/gu, (x) => x[0] + x.slice(1).toLowerCase());
  for (const [icao, a] of Object.entries(ad3)) {
    if (!a.pos) continue;
    const [city, ...rest] = a.name.split("/");
    const name = rest.length ? rest.join("/").trim() : a.name;
    const extra = (kmz.get(icao) ?? "").split("\n").filter((l) => KMZ_ONLY.includes(l.split(":")[0].trim()));
    o.data.features.push({
      type: "Feature", geometry: { type: "Point", coordinates: [a.pos[1], a.pos[0]] },
      properties: {
        name: `${icao} - ${name}`, folder: "Aeródromos", stroke: st.stroke, strokeWidth: st.strokeWidth, fill: st.fill, fillOpacity: st.fillOpacity, color: st.color,
        desc: [
          rest.length ? `Ciudad (AIP): ${title(city.trim())}` : null,
          a.elevFt != null ? `Elevación (AIP): ${a.elevFt} ft` : null,
          ...a.rwys.map((r) => `Pista ${r.rwy} (AIP): ${r.len} × ${r.wid} m${a.sfc ? ` (${a.sfc})` : ""}`),
          a.ser ? `Servicios (AIP): ${a.ser}` : null,
          a.hours ? `Horario (AIP): ${a.hours} (UTC)` : null,
          a.adm ? `Administrador y contacto (AIP): ${a.adm}` : null,
          `Fuente: AIP Chile AD 3.1${a.page ? `, pág. ${a.page}` : ""}${extra.length ? "; región, uso y contactos de la DGAC (KMZ)" : ""}.`,
          ...extra,
        ].filter(Boolean).join("\n"),
      },
    });
  }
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
  // Limpieza: en el KML cada zona viene como 4-6 tramos de borde más dos polígonos idénticos, y
  // algunos puntos se repiten. Se dejan los polígonos (sin repetir) y los puntos únicos.
  const polyNames = new Set(o.data.features.filter((f) => f.geometry.type === "Polygon").map((f) => `${f.properties.folder}|${f.properties.name}`));
  const seen = new Set();
  o.data.features = o.data.features.filter((f) => {
    const p = f.properties;
    if (f.geometry.type === "LineString" && polyNames.has(`${p.folder}|${p.name}`)) return false;
    const k = `${p.folder}|${p.name}|${JSON.stringify(f.geometry)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  // Aeródromos cuyo punto no calza con las coordenadas escritas en su ficha (p. ej. Mataveri):
  // manda la ficha.
  for (const f of o.data.features) {
    if (f.properties.folder !== "Aeródromos" || f.geometry.type !== "Point") continue;
    const m = /Coordenadas: (\d+)º (\d+)' (\d+)'' ([NS]), (\d+)º (\d+)' (\d+)'' ([WE])/.exec(f.properties.desc);
    if (!m) continue;
    const lat = (+m[1] + m[2] / 60 + m[3] / 3600) * (m[4] === "S" ? -1 : 1);
    const lon = (+m[5] + m[6] / 60 + m[7] / 3600) * (m[8] === "W" ? -1 : 1);
    const [x, y] = f.geometry.coordinates;
    if (Math.abs(x - lon) > 0.05 || Math.abs(y - lat) > 0.05) f.geometry.coordinates = round([lon, lat]);
  }
  // Radioayudas: el VOR/DME IQQ venía 12 NM al norte; posición del AIP ENR 4.1 (20 34 15 S 70 10 59 W).
  for (const f of o.data.features) {
    if (f.properties.folder === "Radioayudas" && f.properties.name === "IQQ" && /VOR/.test(f.properties.desc)) f.geometry.coordinates = round([-(70 + 10 / 60 + 59 / 3600), -(20 + 34 / 60 + 15 / 3600)]);
  }
  // ATZ El Bosque: 188,8 MHz es una errata; la TWR de SCBQ es 118.8 MHz (AIP ENR 2.1).
  for (const f of o.data.features) if (f.properties.folder === "ATZ") f.properties.desc = f.properties.desc.replace("188,8 MHz", "118,8 MHz");
  addAipZones(o);
  addAipCtr(o);
  addAipEnr55(o);
  addAipVolcanoes(o);
  addAipNavaids(o);
  addAipVfrPoints(o);
  addAipAerodromes(o);
  o.data.features.forEach((f, i) => (f.properties.fid = i));
  writeFileSync(`public/data/capas/${out}.json`, JSON.stringify(o));
  console.log(out, o.data.features.length, "elementos", o.folders);
}
