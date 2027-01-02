import test from "node:test";
import assert from "node:assert/strict";
import { bearingDeg, destination, distanceNm, norm360, type LatLon } from "../src/lib/geo";
import { findInRoute, followRoute, joinIndex, keepIds, startsHere, type FollowFix, type FollowPoint, type FollowState } from "../src/lib/route-follow";

const O: LatLon = { lat: -33.4566, lon: -70.5476 };
/** Punto a x NM al este e y NM al norte del origen. */
const at = (x: number, y: number): LatLon => destination(destination(O, 90, x), 0, y);
const fixPt = (id: string, x: number, y: number): FollowPoint => ({ id, name: id, ident: id, ...at(x, y) });
const apt = (id: string, x: number, y: number): FollowPoint => ({ ...fixPt(id, x, y), name: `Aeródromo ${id}` });
const here = (x: number, y: number): FollowPoint => ({ id: "here", name: "Mi posición", here: true, ...at(x, y) });
const fix = (p: LatLon, trk: number, gsKt = 105, time = 0): FollowFix => ({ ...p, trk, gsKt, time });

/** Vuela pasando por esos lugares (viraje de 3°/s) y devuelve en qué lugar se activó cada punto. */
function fly(route: FollowPoint[], idx: number, start: LatLon, path: LatLon[], trk0 = bearingDeg(start, path[0])) {
  let pos = start, trk = trk0, st: FollowState | null = null, last: number | null = 0, t = 0;
  const changes: { idx: number; pos: LatLon; leg: number }[] = [];
  path.forEach((to, leg) => {
    for (let n = 0; n < 5000 && distanceNm(pos, to) > 0.15; n++) {
      const d = ((bearingDeg(pos, to) - trk + 540) % 360) - 180;
      trk = norm360(trk + Math.max(-3, Math.min(3, d)));
      pos = destination(pos, trk, 105 / 3600);
      t += 1000;
      const r = followRoute(st, last, fix(pos, trk, 105, t), route, idx);
      last = t; st = r.state;
      if (r.idx !== idx) { idx = r.idx; changes.push({ idx, pos, leg }); }
    }
  });
  return { idx, changes };
}

const L = [apt("SCAA", 0, 0), fixPt("BRAVO", 20, 0), fixPt("CHARL", 20, 20), apt("SCDD", 40, 20)];

test("vuelo normal por los puntos", () => {
  const r = fly(L, 0, at(0, 0), [at(20, 0), at(20, 20), at(40, 20)]);
  assert.deepEqual(r.changes.map((c) => c.idx), [1, 2, 3]);
});
test("virar 8 NM antes: el punto queda volado a los segundos", () => {
  const r = fly(L, 1, at(2, 0), [at(12, 0), at(20, 20)]);
  assert.equal(r.changes[0].idx, 2);
  assert.ok(distanceNm(r.changes[0].pos, at(12, 0)) < 1.5, `a ${distanceNm(r.changes[0].pos, at(12, 0))} NM del viraje`);
});
test("pasar lejos del punto: queda volado a más tardar al través", () => {
  const S = [apt("SCAA", 0, 0), fixPt("BRAVO", 20, 0), apt("SCDD", 40, 0)];
  const lejos = fly(S, 1, at(5, 8), [at(38, 8)]);
  assert.equal(lejos.changes[0].idx, 2);
  assert.ok(distanceNm(lejos.changes[0].pos, at(20, 8)) < 2.5, "al través");
  // Más cerca y apuntando ya al siguiente, un poco antes.
  const cerca = fly(S, 1, at(5, 3), [at(38, 3)]);
  assert.equal(cerca.changes[0].idx, 2);
  assert.ok(distanceNm(cerca.changes[0].pos, at(20, 3)) < 6);
});
test("un desvío corto que no apunta al siguiente no salta el punto", () => {
  const r = fly(L, 1, at(2, 0), [at(8, 0), at(10, -5), at(17, -1)]);
  assert.equal(r.idx, 1);
});
test("dar una vuelta de 360° antes del punto no lo salta", () => {
  const r = fly(L, 1, at(2, 0), [at(8, 0), at(8, 2), at(6, 2), at(6, 0), at(17, 0)]);
  assert.equal(r.idx, 1);
});
test("ida y vuelta: no salta el punto lejano mientras se va hacia él, aunque sea volando al costado", () => {
  const R = [apt("SCAA", 0, 0), fixPt("BRAVO", 30, 0), apt("SCAA", 0, 0)].map((w, i) => ({ ...w, id: String(i) }));
  assert.equal(fly(R, 1, at(2, 0), [at(10, 1), at(25, 1)]).idx, 1);
  assert.equal(fly(R, 1, at(2, 0), [at(22, 1), at(5, 0)]).idx, 2, "al volver antes, queda volado");
});
test("elegir a mano un punto anterior da tiempo de virar hacia él", () => {
  const r = fly(L, 1, at(18, 12), [at(20, 0)], 10);
  assert.equal(r.changes[0].idx, 2);
  assert.ok(distanceNm(r.changes[0].pos, at(20, 0)) <= 1.01);
});
test("despegar hacia el otro lado no salta el primer punto", () => {
  const r = fly(L, 1, at(0, 0), [at(0, 1.5), at(-1.5, 1.5), at(-1.5, 0), at(10, 0)], 0);
  assert.equal(r.idx, 1);
});

test("navegar en vuelo entra por el tramo donde va el avión", () => {
  assert.equal(joinIndex(fix(at(10, 1), 90), L), 1, "no vuelve a la salida");
  assert.equal(joinIndex(fix(at(21, 10), 0), L), 2);
  assert.equal(joinIndex(fix(at(30, 21), 90), L), 3);
  assert.equal(joinIndex(fix(at(-6, 3), 270), L), 1, "recién despegado en sentido contrario");
  assert.equal(joinIndex(fix(at(12, 5), bearingDeg(at(12, 5), at(20, 20))), L), 2, "ya virando al segundo");
});
test("en tierra parte por el primer punto; con «Mi posición», por el que sigue", () => {
  assert.equal(joinIndex(fix(at(0, 0), 90, 0), L), 0);
  assert.equal(joinIndex(null, L), 0);
  assert.equal(joinIndex(fix(at(5, 5), 200), [here(5, 5), ...L.slice(1)]), 1);
  assert.equal(joinIndex(fix(at(5, 5), 200), [L[3]]), 0);
});
test("si el primer punto es un fijo y aún no se llega, va primero a él", () => {
  assert.equal(joinIndex(fix(at(10, 0), 90), [fixPt("BRAVO", 20, 0), fixPt("CHARL", 40, 0)]), 0);
});
test("la ruta parte de la posición solo en vuelo y si no es de donde se despegó", () => {
  assert.equal(startsHere(fix(at(10, 0), 90), L[3]), true);
  assert.equal(startsHere(fix(at(2, 0), 90), L[0]), false);
  assert.equal(startsHere(fix(at(2, 0), 90), fixPt("BRAVO", 4, 0)), true);
  assert.equal(startsHere(fix(at(10, 0), 90, 10), L[3]), false);
  assert.equal(startsHere(null, L[3]), false);
});

test("al volver después de un corte se pone al día, y nunca retrocede", () => {
  const f = fix(at(30, 20), 90, 105, 600_000);
  assert.equal(followRoute(null, null, f, L, 1).idx, 3);
  assert.equal(followRoute(null, 1000, f, L, 1).idx, 3);
  assert.equal(followRoute(null, 599_000, f, L, 1).idx, 1, "sin corte se respeta el punto elegido");
  assert.equal(followRoute(null, null, fix(at(10, 0), 90), L, 2).idx, 2);
  assert.equal(followRoute(null, null, fix(at(30, 20), 90, 0), L, 1).idx, 1, "en tierra no");
});

test("cambiar la ruta conserva los puntos que siguen", () => {
  let n = 0;
  const wps = [L[0], L[1], { ...fixPt("", 20, 10), name: "NUEVO", ident: "NUEVO" }, L[3]].map((w) => { const { id, ...rest } = w; void id; return rest; });
  assert.deepEqual(keepIds(L, wps, () => `n${n++}`).map((w) => w.id), ["SCAA", "BRAVO", "n0", "SCDD"]);
  const round = keepIds([L[0]], [L[0], L[0]], () => "n");
  assert.notEqual(round[0].id, round[1].id);
});
test("Direct-To a un punto repetido elige el que falta por volar", () => {
  const R = [L[0], L[1], { ...L[0], id: "vuelta" }];
  assert.equal(findInRoute(R, L[0], 1), 2);
  assert.equal(findInRoute(R, L[3], 1), -1);
});
