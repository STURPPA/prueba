import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gametProfiles, gametZoneAt, parseGametFile } from "../src/lib/gamet";
import { atLevel, dirKt, windAt, windPoints, type WindProfile } from "../src/lib/winds-aloft";

// Archivo real de MeteoChile del 2 de enero de 2027, 20:50 UTC.
const NOW = Date.UTC(2027, 0, 2, 20, 50);
const list = parseGametFile(readFileSync(new URL("./fixtures/gamet-2027-01-02.txt", import.meta.url), "latin1"), NOW);
const at = (office: string) => list.find((g) => g.office === office && g.from <= NOW && g.to >= NOW)!;

test("lee los GAMET vigentes de las FIR continentales con sus 6 niveles", () => {
  for (const o of ["SCFA", "SCEL", "SCTE", "SCCI"]) {
    assert.ok(at(o), o);
    assert.ok(at(o).zones.length >= 2, o);
    for (const z of at(o).zones) assert.deepEqual(z.levels.map((l) => l.ft), [2000, 5000, 7000, 10000, 12000, 15000]);
  }
  assert.equal(at("SCEL").to, Date.UTC(2027, 0, 3)); // «022400»
  assert.equal(at("SCEL").fir, "SANTIAGO");
  assert.equal(at("SCTE").fir, "PUERTO MONTT");
  assert.ok(at("SCEL").hazards.some((h) => h.label === "Turbulencia" && h.text.startsWith("S OF S3430")));
  assert.ok(at("SCCI").hazards.some((h) => h.label === "Onda de montaña"));
  assert.match(at("SCEL").fzlvl!, /^N OF S34 14500FT/);
});
test("asigna a cada zona su columna de viento", () => {
  const z = at("SCEL").zones[1]; // S34 W071–S38 W072
  const l = z.levels.find((x) => x.ft === 10000)!;
  assert.deepEqual({ ...dirKt(l.u, l.v), t: l.t }, { dir: 10, kt: 20, t: 7 });
  const vrb = at("SCTE").zones[1].levels[0];
  assert.equal(Math.hypot(vrb.u, vrb.v), 0);
  const p = gametZoneAt(list, { lat: -36.58, lon: -72.03 }, NOW)!;
  assert.equal(p.g.office, "SCEL");
  assert.equal(p.z, z);
  assert.equal(gametZoneAt(list, { lat: -41.44, lon: -73.1 }, NOW)!.g.office, "SCTE");
  assert.equal(gametZoneAt(list, { lat: 4.7, lon: -74 }, NOW), null);
  assert.equal(gametZoneAt(list, { lat: -36.58, lon: -72.03 }, NOW + 12 * 3600e3), null);
});
test("elige la zona según la ruta: tierra, costa, interior y mar afuera", () => {
  const n = (lat: number, lon: number) => { const r = gametZoneAt(list, { lat, lon }, NOW)!; return `${r.g.office}${r.g.zones.indexOf(r.z)}`; };
  assert.equal(n(-33.0, -71.48), "SCEL0"); // Viña del Mar, a la latitud de la zona marina
  assert.equal(n(-33.46, -70.55), "SCEL0"); // Tobalaba
  assert.equal(n(-33.2, -76), "SCEL2"); // mar afuera
  assert.equal(n(-37, -72.4), "SCEL1"); // Los Ángeles
  assert.equal(n(-22.5, -68.9), "SCFA2"); // Calama
  assert.equal(n(-20.5, -70.2), "SCFA0"); // Iquique
  assert.equal(n(-45.9, -71.7), "SCTE1"); // Balmaceda
  const r = gametProfiles(list, [], windPoints([{ lat: -33.46, lon: -70.55 }, { lat: -36.58, lon: -72.03 }, { lat: -41.44, lon: -73.1 }]), NOW, 3);
  assert.deepEqual(r.zones.map((x) => `${x.g.office}${x.g.zones.indexOf(x.z)}`), ["SCEL0", "SCEL1", "SCTE0"]);
});
test("perfil: GAMET mientras está vigente, modelo después y sobre FL150", () => {
  const p = { lat: -36.58, lon: -72.03 };
  const model: WindProfile[] = [{ ...p, times: [0, 1, 2, 3, 4, 5, 6].map((h) => Date.UTC(2027, 0, 2, 20 + h)), lv: Array(7).fill([1000, 9000, 20000].map((hFt) => ({ hFt, u: 50, v: 0, t: 5, cc: 30 }))) }];
  const r = gametProfiles(list, model, [p], NOW, 2);
  assert.equal(r.cover, 1);
  const w = windAt(r.profiles, p, 10000, NOW)!;
  assert.deepEqual(dirKt(w.u, w.v), { dir: 10, kt: 20 });
  assert.equal(Math.round(w.cc!), 30);
  assert.equal(Math.round(windAt(r.profiles, p, 10000, Date.UTC(2027, 0, 3, 2))!.u), 50);
  assert.equal(Math.round(atLevel(r.profiles[0].lv[0], 20000)!.u), 50);
});
test("sin modelo igual entrega viento dentro de la vigencia", () => {
  const r = gametProfiles(list, [], [{ lat: -36.58, lon: -72.03 }, { lat: -41.44, lon: -73.1 }], NOW, 3);
  assert.equal(r.used.length, 2);
  assert.ok(windAt(r.profiles, { lat: -38, lon: -72.3 }, 7500, NOW));
});
test("sin modelo y venciendo en vuelo: sigue hasta 3 horas más, no para siempre", () => {
  const pts = [{ lat: -33.46, lon: -70.55 }, { lat: -37, lon: -72.4 }, { lat: -41.44, lon: -73.1 }];
  const r = gametProfiles(list, [], pts, NOW, 5);
  assert.equal(r.profiles.length, 3);
  assert.ok(r.cover > 0 && r.cover < 1);
  assert.equal(r.zones.length, 3);
  assert.equal(gametProfiles(list, [], pts, NOW + 24 * 3600e3, 5).profiles.length, 0);
});
test("no ejecuta ni acepta textos raros", () => {
  assert.deepEqual(parseGametFile("FIRFAMSJ['SCEL'] += 'hola';", NOW), []);
  const g = parseGametFile("FIRFAMSJ['SCEL'] += 'SCEZ GAMET VALID 021800/022400 SCEL- SANTIAGO FIR SECN II WIND/T: S28 W071-S34 W071 S34 W071-S38 W072 2000FT AMSL 270/05KT PS29 5000FT AMSL 260/05KT PS21 010/15KT PS18 CLD:NIL';", NOW);
  assert.equal(g[0].zones.length, 0); // un nivel incompleto y solo uno completo: no alcanza
});
