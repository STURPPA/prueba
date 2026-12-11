import type { Waypoint } from "@/components/nav-provider";

type Packed = [ident: string, name: string, lat: number, lon: number, note?: string, legAltFt?: number];

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** Codifica la ruta en un texto corto apto para URL (base64url de JSON compacto). */
export function encodeRoute(route: Omit<Waypoint, "id">[]): string {
  const packed: Packed[] = route.map((w) => {
    const p: Packed = [w.ident ?? "", w.ident ? "" : w.name, r5(w.lat), r5(w.lon)];
    if (w.note || w.legAltFt) p.push(w.note ?? "");
    if (w.legAltFt) p.push(w.legAltFt);
    return p;
  });
  const bytes = new TextEncoder().encode(JSON.stringify(packed));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeRoute(text: string): Omit<Waypoint, "id">[] | null {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "===".slice((b64.length + 3) % 4));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const packed = JSON.parse(json) as Packed[];
    if (!Array.isArray(packed)) return null;
    const out = packed
      .filter((p) => Array.isArray(p) && Number.isFinite(p[2]) && Number.isFinite(p[3]) && Math.abs(p[2]) <= 90 && Math.abs(p[3]) <= 180)
      .slice(0, 100)
      .map(([ident, name, lat, lon, note, alt]) => ({
        lat, lon,
        ident: ident ? String(ident).slice(0, 12) : undefined,
        name: String(ident || name || "WP").slice(0, 60),
        ...(note ? { note: String(note).slice(0, 60) } : {}),
        ...(Number.isFinite(alt) && alt! >= 500 && alt! <= 30000 ? { legAltFt: Math.round(alt!) } : {}),
      }));
    return out.length ? out : null;
  } catch {
    return null;
  }
}

export function routeShareUrl(route: Omit<Waypoint, "id">[]): string {
  return `${window.location.origin}/?ruta=${encodeRoute(route)}`;
}
