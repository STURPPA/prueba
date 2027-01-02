/**
 * GPS del iPhone en el iPad por Bluetooth (plugin RumboLink en ios/App/App/PhoneLink.swift).
 * Solo existe en la app instalada: un navegador no puede hacer de emisor Bluetooth.
 * La posición recibida llega por navigator.geolocation, igual que la del GPS propio; aquí solo van
 * la elección (enviar o recibir) y el estado.
 */
export type LinkRole = "off" | "send" | "receive";
export type LinkState = "off" | "searching" | "nofix" | "ok" | "btoff" | "denied" | "unsupported";
export type LinkInfo = { role: LinkRole; state: LinkState; receivers: number };

type Native = {
  RumboNative?: { link?: number };
  Capacitor?: { nativePromise?: (plugin: string, method: string, opts?: object) => Promise<unknown> };
};
const native = () => (typeof window === "undefined" ? null : (window as unknown as Native));

const call = (method: string, opts: object = {}) =>
  native()!.Capacitor!.nativePromise!("RumboLink", method, opts) as Promise<LinkInfo>;

export const phoneLink = {
  /** La app instalada trae el enlace (las versiones anteriores al 2 de enero de 2027 no). */
  available: () => !!native()?.RumboNative?.link && !!native()?.Capacitor?.nativePromise,
  status: () => call("status"),
  setRole: (role: LinkRole) => call("setRole", { role }),
};

/** Qué pasa con el enlace, en palabras. */
export function linkText({ role, state, receivers }: LinkInfo): string {
  if (role === "off") return "Apagado";
  if (state === "btoff") return "Enciende el Bluetooth";
  if (state === "denied") return "Falta el permiso de Bluetooth";
  if (state === "unsupported") return "Este equipo no tiene Bluetooth compatible";
  if (role === "send") {
    if (state === "ok") return receivers > 1 ? `Enviando a ${receivers} equipos` : "Enviando al iPad";
    return state === "nofix" ? "iPad conectado, esperando GPS" : "Esperando al iPad";
  }
  if (state === "ok") return "GPS del iPhone";
  return state === "nofix" ? "iPhone conectado, sin GPS" : "Buscando el iPhone";
}
