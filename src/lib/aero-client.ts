// Pide METAR/TAF/NOTAM al servidor de FlyWithFer. Si el servidor no logró traer los NOTAM de un
// aeródromo chileno, los pide a IFIS desde el propio equipo (que normalmente está en Chile).
import type { AeroData } from "@/app/api/aero/[icao]/route";
import { ifisUrl, parseIfis } from "@/lib/notam-ifis";

type Cap = { isNativePlatform?: () => boolean; nativePromise?: (plugin: string, method: string, opts?: object) => Promise<unknown> };

/** En la app de iPad/iPhone: GET por la red nativa (plugin CapacitorHttp), sin la restricción CORS del navegador. */
export function nativeGet(): ((url: string) => Promise<{ status: number; data: unknown }>) | null {
  const c = (window as unknown as { Capacitor?: Cap }).Capacitor;
  if (!c?.isNativePlatform?.() || !c.nativePromise) return null;
  return (url) => c.nativePromise!("CapacitorHttp", "request", { url, method: "GET", responseType: "text", connectTimeout: 10000, readTimeout: 10000 }) as Promise<{ status: number; data: unknown }>;
}

async function ifisFromDevice(icao: string): Promise<AeroData["notams"]> {
  const nat = nativeGet();
  if (nat) {
    const r = await nat(ifisUrl(icao));
    if (r.status >= 400) throw new Error(String(r.status));
    return parseIfis(String(r.data ?? ""));
  }
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    const r = await fetch(ifisUrl(icao), { cache: "no-store", signal: ctl.signal });
    if (!r.ok) throw new Error(String(r.status));
    return parseIfis(await r.text());
  } finally {
    clearTimeout(t);
  }
}

export async function fetchAero(icao: string, query = ""): Promise<AeroData> {
  const r = await fetch(`/api/aero/${icao}${query}`, { cache: "no-store" });
  if (!r.ok) throw new Error(String(r.status));
  const d = (await r.json()) as AeroData;
  if (!d.notams && icao.startsWith("SC")) {
    try {
      d.notams = await ifisFromDevice(icao);
      d.notamSource = "IFIS DGAC";
      d.errors = d.errors.filter((e) => !e.startsWith("NOTAM"));
    } catch { /* sin respaldo: queda el aviso de NOTAM no disponibles */ }
  }
  return d;
}
