/**
 * Grabación nativa de la app de iPad/iPhone (plugin RumboTrack en ios/App/App/CapacitorView.swift).
 * Sigue grabando con la pantalla bloqueada; la web recoge los puntos cuando vuelve a estar visible.
 * En el navegador (o en una versión vieja de la app) no existe y se usa el GPS de la página.
 */
export type NativePoint = [lon: number, lat: number, altFt: number | null, time: number, accuracyM: number];

type Cap = {
  isNativePlatform?: () => boolean;
  nativePromise?: (plugin: string, method: string, opts?: object) => Promise<unknown>;
};

const cap = (): Cap | null => {
  if (typeof window === "undefined") return null;
  const c = (window as unknown as { Capacitor?: Cap }).Capacitor;
  return c?.isNativePlatform?.() && c.nativePromise ? c : null;
};

const call = async (method: string): Promise<NativePoint[]> => {
  const c = cap();
  if (!c) throw new Error("sin app nativa");
  const r = (await c.nativePromise!("RumboTrack", method, {})) as { points?: NativePoint[] } | undefined;
  return (r?.points ?? []).slice().sort((a, b) => a[3] - b[3]);
};

export const nativeTrack = {
  available: () => cap() != null,
  start: () => call("start"),
  drain: () => call("drain"),
  stop: () => call("stop"),
};
