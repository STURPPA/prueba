import { useSyncExternalStore } from "react";
import type { LatLon } from "./geo";

/**
 * Vista previa de procedimientos en el mapa mientras se elige una SID, STAR o IAC:
 * el mapa encuadra el aeródromo, oculta la ruta y dibuja solo estos procedimientos.
 */
export type PreviewPoint = LatLon & { ident: string; note?: string };
export type PreviewLine = { name: string; type: "SID" | "STAR" | "IAC"; points: PreviewPoint[]; selected: boolean };
export type ProcPreview = { icao: string; airport: LatLon | null; lines: PreviewLine[] };

let current: ProcPreview | null = null;
const listeners = new Set<() => void>();

export function setProcPreview(p: ProcPreview | null) {
  current = p;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useProcPreview = () => useSyncExternalStore(subscribe, () => current, () => null);
