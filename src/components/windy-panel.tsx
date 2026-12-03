"use client";

import { useState } from "react";
import type { LatLon } from "@/lib/geo";
import { IconClose } from "./icons";

const LAYERS = [
  { id: "wind", label: "Viento" },
  { id: "rain", label: "Lluvia" },
  { id: "clouds", label: "Nubes" },
  { id: "temp", label: "Temperatura" },
] as const;

/** Alturas aproximadas de cada nivel de presión (atmósfera estándar). */
const LEVELS = [
  { id: "surface", label: "Superficie" },
  { id: "925h", label: "2.500 ft" },
  { id: "850h", label: "5.000 ft" },
  { id: "700h", label: "10.000 ft" },
  { id: "600h", label: "14.000 ft" },
  { id: "500h", label: "FL180" },
] as const;

/**
 * Mapa de Windy incrustado (widget gratuito para uso no comercial, con su logo).
 * Solo se carga al abrir el panel, para no afectar el arranque de la app.
 */
export function WindyPanel({ center, onClose }: { center: LatLon; onClose: () => void }) {
  const [layer, setLayer] = useState<(typeof LAYERS)[number]["id"]>("wind");
  const [level, setLevel] = useState<(typeof LEVELS)[number]["id"]>("850h");
  const lat = center.lat.toFixed(3), lon = center.lon.toFixed(3);
  const src = `https://embed.windy.com/embed2.html?lat=${lat}&lon=${lon}&detailLat=${lat}&detailLon=${lon}&zoom=7&level=${level}&overlay=${layer}&product=ecmwf&menu=&message=true&marker=true&calendar=now&pressure=&type=map&location=coordinates&detail=&metricWind=kt&metricTemp=%C2%B0C&radarRange=-1`;
  return (
    <div className="pointer-events-auto fixed inset-0 z-[60] flex flex-col bg-bg md:inset-6 md:rounded-2xl md:border md:border-line">
      <div className="pt-safe flex items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="flex-1 text-base font-semibold">Pronóstico Windy</h2>
        <a href={`https://www.windy.com/?${layer},${level},${lat},${lon},7`} target="_blank" rel="noopener noreferrer"
          className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs font-semibold text-accent">Abrir en Windy ↗</a>
        <button onClick={onClose} className="rounded-full bg-surface-2 p-2 text-muted" aria-label="Cerrar Windy"><IconClose width={18} height={18} /></button>
      </div>
      <div className="flex gap-1.5 overflow-x-auto border-b border-line px-3 py-2">
        {LAYERS.map((l) => (
          <button key={l.id} onClick={() => setLayer(l.id)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${layer === l.id ? "bg-accent text-bg" : "bg-surface-2 text-muted"}`}>{l.label}</button>
        ))}
        <span className="mx-1 w-px shrink-0 bg-line" />
        {LEVELS.map((l) => (
          <button key={l.id} onClick={() => setLevel(l.id)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${level === l.id ? "bg-route text-white" : "bg-surface-2 text-muted"}`}>{l.label}</button>
        ))}
      </div>
      <iframe key={src} src={src} title="Mapa de pronóstico de Windy" className="min-h-0 w-full flex-1 border-0" loading="lazy" allowFullScreen />
      <p className="pb-safe px-3 py-1.5 text-[11px] text-muted">Mapa de Windy.com (uso personal, no comercial). Las alturas por nivel son aproximadas.</p>
    </div>
  );
}
