import test from "node:test";
import assert from "node:assert/strict";
import { adviseAltitude, legWind, routeWind, type AdviceInput } from "../src/lib/alt-advice";
import { legBounds, legLevel } from "../src/lib/leg-levels";
import { parseSigmets, sigmetAt, sigmetsOnLeg } from "../src/lib/sigmet";
import { atLevel, openMeteoWindUrl, parseOpenMeteoWind, uv, windAt, windPoints, type Aloft, type WindProfile } from "../src/lib/winds-aloft";
import { distanceNm } from "../src/lib/geo";

const T0 = Date.UTC(2027, 0, 2, 12);
const SCTB = { lat: -33.4566, lon: -70.5476, name: "SCTB", ident: "SCTB" }, SCTE = { lat: -41.4389, lon: -73.094, name: "SCTE", ident: "SCTE" };
/** Niveles cada 2500 ft con viento (kt, desde) y nubosidad según la altura. */
const col = (f: (ft: number) => { kt: number; dir: number; cc?: number; t?: number }): Aloft[] =>
  [500, 2500, 5000, 7500, 10000, 14000, 18000].map((hFt) => { const w = f(hFt); return { hFt, ...uv(w.kt, w.dir), t: w.t ?? 10, cc: w.cc ?? 0 }; });
const prof = (p: { lat: number; lon: number }, f: Parameters<typeof col>[0]): WindProfile => ({ lat: p.lat, lon: p.lon, times: [0, 1, 2, 3, 4, 5, 6].map((h) => T0 + h * 3600e3), lv: Array(7).fill(col(f)) });
const input = (f: Parameters<typeof col>[0], over: Partial<AdviceInput> = {}): AdviceInput => {
  const route = [SCTB, SCTE], terrain = { maxFt: 2500, at: SCTB, complete: true };
  return {
    profiles: [prof(SCTB, f), prof(SCTE, f)], route, alt: [4500, 5500], bounds: [null, legBounds(route, 1, terrain, null, 1000)], terrainFt: [null, 2500],
    tas: 100, depart: T0, depElevFt: 2100, destElevFt: 294, vfr: true, maxFt: 10000, zones: [[], []], sigmets: [[], []], ...over,
  };
};
// SCTB→SCTE va al sur: el viento del norte (360) ayuda y el del sur (180) frena.

test("sin viento, el tiempo es distancia/TAS más el ascenso", () => {
  const x = input(() => ({ kt: 0, dir: 0 }));
  const r = routeWind(x.profiles, x.route, [0, 5500], 100, T0, 5500);
  assert.ok(Math.abs(r.hours! - distanceNm(SCTB, SCTE) / 100) < 0.01);
  assert.ok(routeWind(x.profiles, x.route, [0, 5500], 100, T0, 0).hours! > r.hours!);
});
test("viento de frente y de cola cambian la GS; de lado, el rumbo", () => {
  const go = (dir: number) => legWind([prof(SCTB, () => ({ kt: 20, dir }))], { ...SCTB }, { ...SCTB, lat: -35 }, 5500, 100, T0)!;
  assert.equal(Math.round(go(180).gs), 80);
  assert.equal(Math.round(go(0).gs), 120);
  const w = go(270); // desde el oeste, yendo al sur: hay que apuntar a la derecha (oeste)
  assert.ok(w.hdg > 190 && w.hdg < 193, String(w.hdg));
  assert.ok(w.gs < 100);
  assert.equal(w.w.dir, 270);
});
test("viento mayor que la TAS: no hay tiempo", () => assert.equal(legWind([prof(SCTB, () => ({ kt: 120, dir: 180 }))], SCTB, SCTE, 5500, 100, T0), null));
test("cola arriba: sube; frente arriba: se queda abajo", () => {
  const up = adviseAltitude(input((ft) => ({ kt: ft / 300, dir: 0 })))!;
  assert.equal(up.options[up.best].hi, 9500);
  const dn = adviseAltitude(input((ft) => ({ kt: ft / 300, dir: 180 })))!;
  assert.equal(dn.options[dn.best].hi, Math.min(...dn.options.map((o) => o.hi)));
});
test("nunca pasa la máxima ni baja de la mínima del terreno, y usa niveles de la tabla", () => {
  for (const maxFt of [6000, 10000, 13000]) for (const o of adviseAltitude(input((ft) => ({ kt: ft / 300, dir: 0 }), { maxFt }))!.options) {
    assert.ok(o.hi <= maxFt && o.lo >= 3500);
    assert.equal(o.hi % 1000, 500);
  }
});
test("terreno sobre la máxima: manda el terreno y avisa", () => {
  const route = [SCTB, SCTE];
  const a = adviseAltitude(input(() => ({ kt: 5, dir: 0 }), { bounds: [null, legBounds(route, 1, { maxFt: 12000, at: SCTB, complete: true }, null, 1000)] }))!;
  assert.ok(a.options.every((o) => o.lo >= 13000 && o.overMax));
});
test("evita nubes y hielo aunque arriba sea más rápido", () => {
  const a = adviseAltitude(input((ft) => ({ kt: ft / 300, dir: 0, cc: ft >= 7500 ? 90 : 0, t: ft >= 7500 ? -5 : 10 })))!;
  const top = a.options.at(-1)!;
  assert.ok(top.iceNm > 100 && top.cloudNm > 100);
  assert.ok(a.options[a.best].hi < 7500);
});
test("evita una zona restringida a esa altitud", () => {
  const z = { name: "SC-R1", limits: { upper: "FL 120", lower: "9000 FT ALT", rest: [] } };
  const poco = adviseAltitude(input((ft) => ({ kt: ft / 1500, dir: 0 }), { zones: [[], [z]] }))!;
  assert.ok(poco.options[poco.best].hi < 9000);
  // Si arriba se ahorra mucho más de 5 minutos, conviene igual (con el aviso de la zona).
  const mucho = adviseAltitude(input((ft) => ({ kt: ft / 200, dir: 0 }), { zones: [[], [z]] }))!;
  assert.deepEqual(mucho.options[mucho.best].zones, ["SC-R1"]);
});
test("el viento se interpola en altura, lugar y hora", () => {
  assert.equal(Math.round(atLevel(col((ft) => ({ kt: ft / 100, dir: 180 })), 3750)!.v), 38);
  const a = prof({ lat: -33, lon: -71 }, () => ({ kt: 0, dir: 0 })), b = prof({ lat: -34, lon: -71 }, () => ({ kt: 20, dir: 180 }));
  b.lv = b.lv.map((l, i) => l.map((x) => ({ ...x, v: 20 + i * 10 })));
  assert.equal(Math.round(windAt([a, b], { lat: -33.5, lon: -71 }, 5000, T0)!.v), 10);
  assert.equal(Math.round(windAt([a, b], { lat: -34, lon: -71 }, 5000, T0 + 1.5 * 3600e3)!.v), 35);
});
test("puntos de pronóstico: pocos, con los extremos", () => {
  const p = windPoints([SCTB, { lat: -36, lon: -72 }, SCTE]);
  assert.ok(p.length >= 10 && p.length <= 16);
  assert.ok(distanceNm(p[0], SCTB) < 0.1 && distanceNm(p.at(-1)!, SCTE) < 0.1);
  for (let i = 1; i < p.length; i++) assert.ok(distanceNm(p[i - 1], p[i]) < 50);
});
test("lectura de Open-Meteo desde la hora de salida", () => {
  const u = new URL(openMeteoWindUrl([SCTB], 2, 3));
  assert.equal(u.searchParams.get("forecast_hours"), "6");
  const hourly: Record<string, unknown> = { time: [0, 1, 2, 3].map((h) => `2027-01-02T0${h}:00`) };
  for (const k of u.searchParams.get("hourly")!.split(",")) hourly[k] = [1, 2, 3, 4].map((n) => (k.startsWith("geopotential") ? 1500 : n * 10));
  const [p] = parseOpenMeteoWind({ hourly }, [SCTB], 2);
  assert.equal(p.times[0], Date.UTC(2027, 0, 2, 2));
  assert.equal(p.times.length, 2);
  assert.equal(p.lv[0][0].hFt, 4921);
});
test("nivel en aerovía: entre la MEA y el techo", () => {
  const b = { lo: 6000, hi: 9000, awy: true, mag: 180 };
  assert.equal(legLevel(b, false), 7000);
  assert.equal(legLevel(b, false, 12000), 9000);
  assert.equal(legLevel(b, false, 9000, 8000), 7000);
});
test("SIGMET: solo los que tocan el tramo, a esa hora y altitud", () => {
  const coords = [[-71.3, -36.8], [-71.0, -36.9], [-70.8, -37.4], [-71.4, -37.0]].map(([lon, lat]) => ({ lon, lat }));
  const row = { firId: "SCEZ", seriesId: "03", hazard: "VA", validTimeFrom: T0 / 1000, validTimeTo: T0 / 1000 + 21600, base: 0, top: 13000, coords, rawSigmet: "SCEZ SIGMET 03" };
  const list = parseSigmets([row, row, { ...row, firId: "KZAK" }]);
  assert.equal(list.length, 1);
  const chillan = { lat: -36.58, lon: -72.03 }, este = { lat: -37.1, lon: -70.9 };
  assert.equal(sigmetsOnLeg(list, chillan, este, T0, T0 + 3600e3).length, 1);
  assert.equal(sigmetsOnLeg(list, chillan, este, T0 + 7 * 3600e3, T0 + 8 * 3600e3).length, 0);
  assert.equal(sigmetsOnLeg(list, SCTB, { lat: -34, lon: -71 }, T0, T0 + 3600e3).length, 0);
  assert.equal(sigmetAt(list[0], 9500), true);
  assert.equal(sigmetAt(list[0], 15500), false);
});
