import { distanceNm } from "./geo";
import { cleanTrack, flightStats } from "./flight-stats";

type Pt = [lon: number, lat: number, altFt: number | null, time: number];

export type GpxFlight = { start: number; end: number; distNm: number; maxAltFt: number | null; maxGsKt: number | null; points: Pt[] };

const FT_PER_M = 3.28084;
const round5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** GPX de un vuelo grabado (lo que sale con «Compartir»). */
export function toGpx(f: { start: number; points: Pt[] }) {
  const pts = cleanTrack(f.points)
    .map(([lon, lat, alt, t]) =>
      `<trkpt lat="${lat}" lon="${lon}">${alt != null ? `<ele>${(alt / FT_PER_M).toFixed(1)}</ele>` : ""}<time>${new Date(t).toISOString()}</time></trkpt>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="FlyWithFer" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Vuelo ${new Date(f.start).toLocaleString("es")}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}

/**
 * Lee los vuelos de un GPX (de FlyWithFer o de otras apps: Garmin, ForeFlight, SkyDemon…).
 * Cada <trk> es un vuelo; los puntos sin hora se ignoran porque sin hora no hay vuelo que repetir.
 * Acepta también el GPX pegado dentro de un mensaje (texto antes o después).
 */
export function parseGpx(text: string): GpxFlight[] {
  const a = text.indexOf("<gpx"), b = text.lastIndexOf("</gpx>");
  if (a < 0 || b < a) throw new Error("No encontré un GPX en ese texto.");
  const doc = new DOMParser().parseFromString(text.slice(a, b + 6), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("El GPX está incompleto o dañado.");

  const groups: Element[][] = [];
  for (const trk of Array.from(doc.getElementsByTagNameNS("*", "trk"))) groups.push(Array.from(trk.getElementsByTagNameNS("*", "trkpt")));
  // Sin trazas, una ruta con horas también sirve.
  if (!groups.length) for (const rte of Array.from(doc.getElementsByTagNameNS("*", "rte"))) groups.push(Array.from(rte.getElementsByTagNameNS("*", "rtept")));

  let sinHora = false;
  const flights: GpxFlight[] = [];
  for (const els of groups) {
    const raw: Pt[] = [];
    for (const el of els) {
      const lat = Number(el.getAttribute("lat")), lon = Number(el.getAttribute("lon"));
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      const time = Date.parse(child(el, "time"));
      if (!Number.isFinite(time)) { sinHora = true; continue; }
      const ele = parseFloat(child(el, "ele"));
      raw.push([round5(lon), round5(lat), Number.isFinite(ele) ? Math.round(ele * FT_PER_M) : null, time]);
    }
    raw.sort((p, q) => p[3] - q[3]);
    // Mismo filtro que al grabar: como mucho un punto por segundo y solo si el avión se movió.
    const points: Pt[] = [];
    for (const p of raw) {
      const last = points[points.length - 1];
      if (last && (p[3] - last[3] < 1000 || distanceNm({ lon: last[0], lat: last[1] }, { lon: p[0], lat: p[1] }) < 0.003)) continue;
      points.push(p);
    }
    if (points.length < 2) continue;
    const { distNm, maxAltFt, maxGsKt } = flightStats(points);
    flights.push({ start: points[0][3], end: points[points.length - 1][3], distNm, maxAltFt, maxGsKt, points });
  }
  if (!flights.length) {
    throw new Error(sinHora ? "Ese GPX no trae la hora de cada punto, así que no se puede usar como vuelo." : "Ese GPX no trae ninguna traza de vuelo.");
  }
  return flights;
}

function child(el: Element, name: string): string {
  for (const c of Array.from(el.children)) if (c.localName === name) return c.textContent?.trim() ?? "";
  return "";
}

/** ¿Es el mismo vuelo? Dos vuelos que ocurren a la misma hora son el mismo, aunque uno venga limpio de saltos. */
export function sameFlight(a: { start: number; end: number }, b: { start: number; end: number }) {
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return overlap > 0.5 * Math.min(a.end - a.start, b.end - b.start);
}
