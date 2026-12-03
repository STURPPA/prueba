import type { Overlay, OverlayProps } from "./kml";
import type { LatLon } from "./geo";

export type RouteZone = { overlayId: string; fid: number; props: OverlayProps };

type XY = [number, number];

/**
 * Zonas (polígonos y líneas) que la ruta cruza o roza a menos de `bufferNm`.
 * Trabaja en una proyección plana local (NM), suficiente para rutas VFR.
 */
export function zonesOnPath(overlays: Overlay[], path: LatLon[], hidden: string[], bufferNm = 1): RouteZone[] {
  if (path.length < 2) return [];
  const lat0 = path.reduce((s, p) => s + p.lat, 0) / path.length;
  const kx = 60 * Math.cos((lat0 * Math.PI) / 180);
  const proj = (lon: number, lat: number): XY => [lon * kx, lat * 60];
  const segs = path.slice(1).map((p, i) => [proj(path[i].lon, path[i].lat), proj(p.lon, p.lat)] as [XY, XY]);
  const pathBox = bbox(segs.flat(), bufferNm);

  const out: RouteZone[] = [];
  for (const o of overlays) {
    if (hidden.includes(o.id)) continue;
    o.data.features.forEach((f, fid) => {
      const g = f.geometry;
      const props = f.properties as OverlayProps;
      if (hidden.includes(`${o.id}::${props.folder}`)) return;
      let rings: XY[][] = [];
      let closed = false;
      if (g.type === "Polygon") { rings = g.coordinates.map((r) => r.map(([x, y]) => proj(x, y))); closed = true; }
      else if (g.type === "LineString") rings = [g.coordinates.map(([x, y]) => proj(x, y))];
      else return;
      const box = bbox(rings[0], 0);
      if (box[0] > pathBox[2] || box[2] < pathBox[0] || box[1] > pathBox[3] || box[3] < pathBox[1]) return;
      const hit =
        (closed && segs.some(([a]) => pointInRing(a, rings[0]))) ||
        (closed && segs.some(([, b]) => pointInRing(b, rings[0]))) ||
        rings.some((ring) => ring.slice(1).some((q, i) => segs.some(([a, b]) => segDist(a, b, ring[i], q) <= bufferNm)));
      if (hit) out.push({ overlayId: o.id, fid: (props as OverlayProps & { fid?: number }).fid ?? fid, props });
    });
  }
  return out;
}

function bbox(pts: XY[], pad: number): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}

function pointInRing([x, y]: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function segIntersect(a: XY, b: XY, c: XY, d: XY): boolean {
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

function ptSegDist(p: XY, a: XY, b: XY): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

function segDist(a: XY, b: XY, c: XY, d: XY): number {
  if (segIntersect(a, b, c, d)) return 0;
  return Math.min(ptSegDist(a, c, d), ptSegDist(b, c, d), ptSegDist(c, a, b), ptSegDist(d, a, b));
}
