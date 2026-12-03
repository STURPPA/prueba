"use client";

import { useState } from "react";
import { useNav } from "./nav-provider";
import { OfflinePanel, useOfflinePacks, useOnline } from "./offline-panel";
import { formatBytes } from "@/lib/offline";

export function ProfileSettings() {
  const { settings, updateSettings, status } = useNav();
  const [offline, setOffline] = useState(false);
  const packs = useOfflinePacks();
  const online = useOnline();
  const total = packs.reduce((s, p) => s + p.bytes, 0);
  return (
    <div className="space-y-4 p-4">
      <button onClick={() => setOffline(true)} className="flex w-full items-center justify-between gap-4 rounded-xl bg-surface-2 px-4 py-3 text-left active:bg-surface-3">
        <span>
          <span className="block font-medium">Usar sin conexión</span>
          <span className="block text-xs text-muted">
            {packs.length ? `${packs.length} descargas · ${formatBytes(total)}` : "Baja mapas, cartas y datos para volar sin señal."}
            {!online && " · Ahora sin señal"}
          </span>
        </span>
        <span className="text-muted">›</span>
      </button>
      {offline && <div className="fixed inset-0 z-40 bg-black/40"><OfflinePanel onClose={() => setOffline(false)} /></div>}
      <section className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
        <label className="flex items-center justify-between gap-4 px-4 py-3">
          <span>
            <span className="block font-medium">Modo demo</span>
            <span className="block text-xs text-muted">Simula un avión a 105 kt que vuela hacia el destino activo. Útil para probar en tierra.</span>
          </span>
          <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-accent)]" checked={settings.demo}
            onChange={(e) => updateSettings({ demo: e.target.checked })} />
        </label>
        <div className="flex items-center justify-between px-4 py-3 text-sm">
          <span>Estado del GPS</span>
          <span className="text-muted">{({ off: "Apagado", searching: "Buscando", ok: "Activo", denied: "Sin permiso", error: "No disponible", demo: "Simulado" } as const)[status]}</span>
        </div>
      </section>

      <section className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
        <p className="mb-2 font-medium text-text">Instalar en el teléfono</p>
        <p>En iPhone: botón Compartir → «Añadir a pantalla de inicio». En Android: menú ⋮ → «Instalar app». Para volar sin señal, descarga antes lo que necesites en «Usar sin conexión».</p>
      </section>

      <section className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
        <p className="font-semibold text-warn">Aviso importante</p>
        <p className="mt-1 text-muted">
          Rumbo es una ayuda de conciencia situacional, no un instrumento certificado. Los rumbos se muestran como verdaderos (°T).
          Planifica siempre con cartas y publicaciones oficiales.
        </p>
      </section>

      <p className="text-center text-xs text-muted">Datos de aeródromos: OurAirports (dominio público). Mapas: OpenFreeMap, OpenStreetMap, OpenTopoMap, Esri.</p>
    </div>
  );
}
