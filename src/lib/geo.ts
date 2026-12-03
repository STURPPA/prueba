export type LatLon = { lat: number; lon: number };

/** Posición por defecto: aeródromo de Tobalaba (SCTB), Santiago de Chile. */
export const DEFAULT_POSITION: LatLon = { lat: -33.4566, lon: -70.5476 };

const R_NM = 3440.065; // radio terrestre medio en millas náuticas
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export const norm360 = (d: number) => ((d % 360) + 360) % 360;

/** Distancia ortodrómica en NM. */
export function distanceNm(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Rumbo verdadero inicial de a hacia b, en grados 0–360. */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const φ1 = rad(a.lat), φ2 = rad(b.lat), Δλ = rad(b.lon - a.lon);
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return norm360(deg(Math.atan2(y, x)));
}

/** Punto a cierta distancia (NM) y rumbo desde un origen. */
export function destination(from: LatLon, brg: number, distNm: number): LatLon {
  const δ = distNm / R_NM, θ = rad(brg), φ1 = rad(from.lat), λ1 = rad(from.lon);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
  const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: deg(φ2), lon: ((deg(λ2) + 540) % 360) - 180 };
}

/** Puntos intermedios de la ortodrómica, para dibujar líneas largas curvas. */
export function greatCircle(a: LatLon, b: LatLon, steps = 32): [number, number][] {
  const d = distanceNm(a, b);
  if (d < 50) return [[a.lon, a.lat], [b.lon, b.lat]];
  const pts: [number, number][] = [];
  let p = a;
  pts.push([a.lon, a.lat]);
  for (let i = 1; i < steps; i++) {
    const remaining = distanceNm(p, b);
    p = destination(p, bearingDeg(p, b), remaining / (steps - i + 1));
    pts.push([p.lon, p.lat]);
  }
  pts.push([b.lon, b.lat]);
  return pts;
}

export const M_TO_FT = 3.28084;
export const MS_TO_KT = 1.943844;

export function formatEte(distNm: number, gsKt: number | null): string {
  if (!gsKt || gsKt < 5) return "--:--";
  const mins = Math.round((distNm / gsKt) * 60);
  const h = Math.floor(mins / 60);
  return `${h}:${String(mins % 60).padStart(2, "0")}`;
}

export const fmt3 = (d: number | null | undefined) =>
  d == null ? "---" : String(Math.round(norm360(d)) % 360).padStart(3, "0");

export function formatCoord(p: LatLon): string {
  const f = (v: number, pos: string, neg: string, w: number) => {
    const a = Math.abs(v);
    const d = Math.floor(a);
    const m = (a - d) * 60;
    return `${String(d).padStart(w, "0")}°${m.toFixed(2).padStart(5, "0")}'${v >= 0 ? pos : neg}`;
  };
  return `${f(p.lat, "N", "S", 2)} ${f(p.lon, "E", "W", 3)}`;
}
