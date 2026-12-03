"use client";

import { useNav } from "./nav-provider";

export function ProfileSettings() {
  const { settings, updateSettings, status } = useNav();
  return (
    <div className="space-y-4 p-4">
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
        <p>En iPhone: botón Compartir → «Añadir a pantalla de inicio». En Android: menú ⋮ → «Instalar app». Los datos de aeródromos quedan disponibles sin conexión.</p>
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
