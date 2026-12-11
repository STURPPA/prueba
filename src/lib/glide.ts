import type { LatLon } from "./geo";
import type { TerrainSampler } from "./terrain";

/**
 * Anillo de planeo: hasta dónde llega el avión planeando sin motor desde la posición y altitud
 * actuales, con la relación de planeo del avión, el viento y el relieve.
 *
 * Modelo: en la masa de aire el avión baja 1 ft por cada «planeo» ft que avanza (a la velocidad de
 * mejor planeo). El viento cambia la distancia sobre el suelo: para mantener cada rumbo se corrige
 * la deriva y la velocidad sobre el suelo es √(TAS² − cruzado²) + componente de cola.
 * En cada dirección se avanza en pasos cortos y se corta donde la altura sobre el terreno queda
 * por debajo de la reserva (altura para llegar al campo y hacer el circuito o la aproximación).
 */
export type GlideParams = {
  altFt: number;
  /** Relación de planeo (p. ej. 9 = 9:1). */
  ratio: number;
  /** Velocidad indicada de mejor planeo, en nudos. */
  kias: number;
  /** Altura sobre el terreno con la que hay que llegar. */
  reserveFt: number;
  /** Viento: desde dónde sopla (°T) y su intensidad. */
  wind: { dir: number; kt: number } | null;
};

export type GlideRing = {
  /** Contorno del área alcanzable (lon, lat), cerrado. */
  ring: [number, number][];
  /** Alcance sin viento ni relieve, en NM (referencia). */
  stillAirNm: number;
  /** Alcance mínimo y máximo del contorno, en NM. */
  minNm: number;
  maxNm: number;
  /** Altura de la posición sobre el terreno (ft), si se conoce. */
  aglFt: number | null;
  /** Algún tramo del cálculo cayó en zona sin relieve descargado. */
  terrainGaps: boolean;
};

const FT_PER_NM = 6076.12;
const STEP_NM = 0.1;
const RADIALS = 72;

/** TAS aproximada: +2 % por cada 1000 ft. */
export const tasFromIas = (kias: number, altFt: number) => kias * (1 + 0.02 * Math.max(0, altFt) / 1000);

/** Velocidad sobre el suelo para mantener la derrota trk (°T); 0 si el viento no deja avanzar. */
export function groundSpeed(tas: number, trk: number, wind: GlideParams["wind"]): number {
  if (!wind || wind.kt <= 0) return tas;
  const toward = ((wind.dir + 180) * Math.PI) / 180; // hacia dónde va el aire
  const a = toward - (trk * Math.PI) / 180;
  const tail = wind.kt * Math.cos(a), cross = wind.kt * Math.sin(a);
  if (Math.abs(cross) >= tas) return 0;
  return Math.max(0, Math.sqrt(tas * tas - cross * cross) + tail);
}

/** Desplazamiento plano local (válido para las pocas decenas de NM de un planeo). */
function offset(o: LatLon, brg: number, nm: number): LatLon {
  const r = (brg * Math.PI) / 180;
  return { lat: o.lat + (nm * Math.cos(r)) / 60, lon: o.lon + (nm * Math.sin(r)) / (60 * Math.cos((o.lat * Math.PI) / 180)) };
}

/**
 * Marcha en línea recta hacia trk desde o: devuelve la distancia máxima que se alcanza con
 * la reserva sobre el terreno, o (si se da toNm) la altura que sobra al llegar a esa distancia.
 */
function march(o: LatLon, trk: number, p: GlideParams, terrain: TerrainSampler | null, toNm?: number): { nm: number; altAt: number; gaps: boolean } {
  // ft que se pierden por NM sobre el suelo.
  const lossPerNm = lossPerNmFor(trk, p);
  const limitNm = toNm ?? (Number.isFinite(lossPerNm) ? p.altFt / lossPerNm : 0);
  let gaps = false;
  let d = 0;
  while (d < limitNm) {
    const next = Math.min(limitNm, d + STEP_NM);
    const alt = p.altFt - next * lossPerNm;
    const pt = offset(o, trk, next);
    const ground = terrain ? terrain(pt) : null;
    if (ground == null) gaps = true;
    const floor = (ground ?? 0) + p.reserveFt;
    if (alt < floor) {
      if (toNm != null) return { nm: next, altAt: alt - floor, gaps };
      // Interpolar el corte dentro del paso.
      const prevAlt = p.altFt - d * lossPerNm;
      const f = prevAlt - floor > 0 ? (prevAlt - floor) / (prevAlt - alt) : 0;
      return { nm: d + (next - d) * f, altAt: floor, gaps };
    }
    d = next;
  }
  return { nm: limitNm, altAt: p.altFt - limitNm * lossPerNm, gaps };
}

export function glideRing(o: LatLon, p: GlideParams, terrain: TerrainSampler | null): GlideRing {
  const ground = terrain?.(o) ?? null;
  const ring: [number, number][] = [];
  let min = Infinity, max = 0, gaps = false;
  for (let i = 0; i < RADIALS; i++) {
    const trk = (i * 360) / RADIALS;
    const r = march(o, trk, p, terrain);
    gaps ||= r.gaps;
    min = Math.min(min, r.nm);
    max = Math.max(max, r.nm);
    const pt = offset(o, trk, r.nm);
    ring.push([pt.lon, pt.lat]);
  }
  ring.push(ring[0]);
  return {
    ring,
    stillAirNm: (p.altFt * p.ratio) / FT_PER_NM,
    minNm: min === Infinity ? 0 : min,
    maxNm: max,
    aglFt: ground == null ? null : Math.round(p.altFt - ground),
    terrainGaps: gaps || terrain == null,
  };
}

/** Distancia (NM) y rumbo verdadero planos, coherentes con offset(). */
export function flatVector(o: LatLon, t: LatLon): { nm: number; brg: number } {
  const dy = (t.lat - o.lat) * 60;
  const dx = (t.lon - o.lon) * 60 * Math.cos((o.lat * Math.PI) / 180);
  return { nm: Math.hypot(dx, dy), brg: ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360 };
}

/**
 * ¿Se llega planeando a un campo? Devuelve la altura que sobra sobre la reserva al llegar
 * (≥ 0 = alcanzable), revisando el relieve de todo el camino recto.
 */
export function reachField(o: LatLon, field: LatLon & { elevFt: number | null }, p: GlideParams, terrain: TerrainSampler | null): { nm: number; brg: number; spareFt: number } {
  const { nm, brg } = flatVector(o, field);
  // Se revisa el camino hasta un poco antes del campo: el último tramo es el propio campo.
  const r = march(o, brg, p, terrain, Math.max(0, nm - 0.3));
  const blocked = r.nm < Math.max(0, nm - 0.3) - 1e-6;
  if (blocked) return { nm, brg, spareFt: Math.round(r.altAt) };
  // Al llegar manda la elevación publicada del campo (el relieve a ~120 m puede variar).
  const elev = field.elevFt ?? terrain?.(field) ?? 0;
  const arrive = p.altFt - nm * lossPerNmFor(brg, p);
  return { nm, brg, spareFt: Math.round(arrive - elev - p.reserveFt) };
}

function lossPerNmFor(trk: number, p: GlideParams): number {
  const tas = tasFromIas(p.kias, p.altFt);
  const gs = groundSpeed(tas, trk, p.wind);
  return gs > 0 ? (FT_PER_NM / p.ratio) * (tas / gs) : Infinity;
}
