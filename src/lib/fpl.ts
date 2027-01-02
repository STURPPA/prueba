import type { Waypoint } from "@/components/nav-provider";

// Plan de vuelo OACI (formulario FPL, casillas 7 a 19) armado desde la ruta de FlyWithFer.
// AIP Chile ENR 1.10: se presenta a la ARO al menos 30 min antes de la salida y vale 2 h desde la
// hora estimada de salida (EOBT).

export type FplAircraft = {
  /** Casilla 7: matrícula sin guion (CCABC). */
  id: string;
  /** Casilla 9: tipo OACI (C172) y estela (L/M/H). */
  type: string;
  wake: "L" | "M" | "H";
  /** Casilla 10: equipo COM/NAV y vigilancia (S/C). */
  equip: string;
  /** Casilla 19: autonomía HHMM y personas a bordo. */
  endurance: string;
  persons: string;
  /** Casilla 16: alternativo (opcional). */
  altn: string;
  /** Casilla 19: piloto al mando. */
  pilot: string;
  /** Casilla 18: observaciones libres. */
  rmk: string;
};

export const DEFAULT_FPL: FplAircraft = { id: "", type: "C172", wake: "L", equip: "S/C", endurance: "0400", persons: "2", altn: "", pilot: "", rmk: "" };

const isIcaoAd = (w: Waypoint) => !w.proc && !!w.ident && /^[A-Z]{4}$/.test(w.ident);
const named = (w: Waypoint) => !!w.ident && /^[A-Z0-9]{2,5}$/.test(w.ident) && w.ident === w.name;

/** Punto en formato OACI: nombre del fijo o coordenadas «3327S07032W». */
export function fplPoint(w: Waypoint): string {
  if (named(w)) return w.ident!;
  const lat = Math.abs(w.lat), lon = Math.abs(w.lon);
  const dm = (v: number, d: number) => {
    let deg = Math.floor(v), min = Math.round((v - deg) * 60);
    if (min === 60) { deg += 1; min = 0; }
    return String(deg).padStart(d, "0") + String(min).padStart(2, "0");
  };
  return `${dm(lat, 2)}${w.lat < 0 ? "S" : "N"}${dm(lon, 3)}${w.lon < 0 ? "W" : "E"}`;
}

/** Nivel en formato OACI: A045 (altitud) o F095 (nivel de vuelo, sobre la altitud de transición). */
export const fplLevel = (altFt: number, taFt: number) => `${altFt > taFt ? "F" : "A"}${String(Math.round(altFt / 100)).padStart(3, "0")}`;

/**
 * Casilla 15 (ruta): sin los puntos internos de SID/STAR/IAC, con las aerovías agrupadas.
 * Con altitud por tramo, cada cambio de nivel va en el punto donde empieza («FIJO/N0100A085»).
 */
export function fplRoute(route: Waypoint[], change?: { legAlt: number[]; speed: string; taFt: number }): string {
  const inner = route.filter((w, i) => !((i === 0 || i === route.length - 1) && isIcaoAd(w)));
  const hasStar = inner.some((w) => w.proc === "STAR");
  const keep = inner.filter((w, i) => {
    if (w.proc === "SID") return inner[i + 1]?.proc !== "SID"; // fin de la SID
    if (w.proc === "STAR") return inner[i - 1]?.proc !== "STAR"; // inicio de la STAR
    if (w.proc === "IAC") return !hasStar && inner[i - 1]?.proc !== "IAC"; // IAF si no hay STAR
    return true;
  });
  // Nivel con que se sale de cada punto: el del tramo siguiente en la ruta completa.
  let level = change ? fplLevel(change.legAlt[1] ?? change.legAlt[0], change.taFt) : "";
  const levelFrom = (w: Waypoint) => {
    if (!change) return null;
    const k = route.indexOf(w);
    if (k < 0 || k >= route.length - 1) return null;
    const l = fplLevel(change.legAlt[k + 1], change.taFt);
    return l !== level ? l : null;
  };
  const pt = (w: Waypoint) => {
    const l = levelFrom(w);
    if (!l) return fplPoint(w);
    level = l;
    return `${fplPoint(w)}/${change!.speed}${l}`;
  };
  const out: string[] = [];
  for (let i = 0; i < keep.length; i++) {
    const w = keep[i];
    if (w.proc === "AWY" && w.note && out.length) {
      // Seguir por la misma aerovía hasta el último punto de ella (o hasta un cambio de nivel).
      let j = i;
      while (keep[j + 1]?.proc === "AWY" && keep[j + 1].note === w.note && !levelFrom(keep[j])) j++;
      out.push(w.note, pt(keep[j]));
      i = j;
    } else {
      out.push("DCT", pt(w));
    }
  }
  return out.length ? out.join(" ") : "DCT";
}

const hhmm = (hours: number) => {
  const m = Math.round(hours * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}${String(m % 60).padStart(2, "0")}`;
};

export type FplInput = {
  ac: FplAircraft;
  route: Waypoint[];
  vfr: boolean;
  tasKt: number;
  altFt: number;
  /** Altitud de cada tramo (legAlt[i] = tramo que llega al punto i). */
  legAlt?: number[];
  /** Altitud de transición: sobre ella el nivel va como FL. */
  taFt: number;
  eobt: Date;
  eetHours: number;
};

/** Mensaje FPL OACI listo para copiar. */
export function buildFpl({ ac, route, vfr, tasKt, altFt, legAlt, taFt, eobt, eetHours }: FplInput): { text: string; missing: string[] } {
  const dep = route[0], dest = route[route.length - 1];
  const missing: string[] = [];
  if (!ac.id.trim()) missing.push("matrícula");
  if (!ac.type.trim()) missing.push("tipo de aeronave");
  const depId = dep && isIcaoAd(dep) ? dep.ident! : "ZZZZ";
  const destId = dest && isIcaoAd(dest) ? dest.ident! : "ZZZZ";
  // El nivel inicial es el del primer tramo; los cambios van en la ruta.
  const level = fplLevel(legAlt?.[1] ?? altFt, taFt);
  const speed = `N${String(Math.round(tasKt)).padStart(4, "0")}`;
  const eobtZ = `${String(eobt.getUTCHours()).padStart(2, "0")}${String(eobt.getUTCMinutes()).padStart(2, "0")}`;
  const dof = `${String(eobt.getUTCFullYear()).slice(2)}${String(eobt.getUTCMonth() + 1).padStart(2, "0")}${String(eobt.getUTCDate()).padStart(2, "0")}`;
  const f18 = [
    depId === "ZZZZ" && dep ? `DEP/${fplPoint(dep)}` : "",
    destId === "ZZZZ" && dest ? `DEST/${fplPoint(dest)}` : "",
    `DOF/${dof}`,
    ac.rmk.trim() ? `RMK/${ac.rmk.trim().toUpperCase()}` : "",
  ].filter(Boolean).join(" ");
  const f19 = [`E/${ac.endurance || "0000"}`, `P/${ac.persons || "1"}`, ac.pilot.trim() ? `C/${ac.pilot.trim().toUpperCase()}` : ""].filter(Boolean).join(" ");
  const text = [
    `(FPL-${ac.id.replace(/[^A-Z0-9]/gi, "").toUpperCase() || "MATRICULA"}-${vfr ? "V" : "I"}G`,
    `-${ac.type.toUpperCase() || "ZZZZ"}/${ac.wake}`,
    `-${ac.equip.toUpperCase() || "S/C"}`,
    `-${depId}${eobtZ}`,
    `-${speed}${level} ${fplRoute(route, legAlt ? { legAlt, speed, taFt } : undefined)}`,
    `-${destId}${hhmm(eetHours)}${ac.altn.trim() ? ` ${ac.altn.trim().toUpperCase()}` : ""}`,
    `-${f18}`,
    `-${f19})`,
  ].join("\n");
  return { text, missing };
}
