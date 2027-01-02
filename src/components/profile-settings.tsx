"use client";

import { useState } from "react";
import { simBridgeUrl, useNav } from "./nav-provider";
import { OfflinePanel, useOfflinePacks, useOnline } from "./offline-panel";
import { formatBytes } from "@/lib/offline";
import { ModeSwitch } from "./welcome";
import Link from "next/link";
import { GlideSettings } from "./glide";
import { PhoneLinkSettings } from "./phone-link";

export function ProfileSettings() {
  const { settings, updateSettings, status } = useNav();
  const [offline, setOffline] = useState(false);
  const packs = useOfflinePacks();
  const online = useOnline();
  const total = packs.reduce((s, p) => s + p.bytes, 0);
  const simMode = settings.mode === "sim";
  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <ModeSwitch />
      <section className="space-y-2 rounded-xl bg-surface-2 p-3">
        <p className="text-xs font-semibold tracking-wider text-muted uppercase">Pantalla</p>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
          {([["noche", "Noche (oscuro)"], ["dia", "Día (claro, al sol)"]] as const).map(([t, label]) => (
            <button key={t} onClick={() => updateSettings({ theme: t })}
              className={`min-h-11 rounded-lg text-sm font-semibold ${settings.theme === t ? "bg-accent text-bg" : "text-muted"}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">También se cambia con el botón Día/Noche del mapa.</p>
      </section>
      <section className="space-y-2 rounded-xl bg-surface-2 p-3">
        <p className="text-xs font-semibold tracking-wider text-muted uppercase">Rumbos</p>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
          {([[true, "Magnéticos (°M)"], [false, "Verdaderos (°T)"]] as const).map(([m, label]) => (
            <button key={label} onClick={() => updateSettings({ magnetic: m })}
              className={`min-h-11 rounded-lg text-sm font-semibold ${(settings.magnetic !== false) === m ? "bg-accent text-bg" : "text-muted"}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted">Magnéticos como en las cartas y la brújula: la declinación se calcula en el teléfono con el modelo WMM2025 (por ejemplo 0,2° E en Santiago y 12,4° E en Punta Arenas). Se usa en la ruta, el TRK/BRG y los cercanos.</p>
      </section>
      <GlideSettings />
      {!simMode && <>
      <PhoneLinkSettings />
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
          <span className="text-muted">{({ off: "Apagado", searching: "Buscando", ok: "Activo", denied: "Sin permiso", error: "No disponible", demo: "Simulado", sim: "Flight Simulator", simwait: "Esperando el simulador", replay: "Repitiendo un vuelo grabado" } as const)[status]}</span>
        </div>
      </section>
      </>}

      {simMode && (
      <section className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
        <div className="flex items-center justify-between gap-4 px-4 py-3">
          <span>
            <span className="block font-medium">Microsoft Flight Simulator</span>
            <span className="block text-xs text-muted">La posición, altitud, rumbo y velocidad vienen del simulador a través del puente en el PC.</span>
          </span>
          <span className={`shrink-0 text-sm font-semibold ${status === "sim" ? "text-good" : "text-warn"}`}>{status === "sim" ? "Conectado" : "Esperando"}</span>
        </div>
        <div className="space-y-2 px-4 py-3 text-sm">
            <label className="block">
              <span className="text-xs text-muted">Dirección del PC del simulador (vacío = automático)</span>
              <input value={settings.simUrl} onChange={(e) => updateSettings({ simUrl: e.target.value })} placeholder="automático"
                inputMode="url" autoCapitalize="off" autoCorrect="off"
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 outline-none focus:border-accent" />
            </label>
            <p className="text-xs text-muted">Conectando a <span className="font-mono">{simBridgeUrl(settings.simUrl)}</span></p>
            {settings.simUrl.trim() && !/localhost|127\.0\.0\.1/.test(settings.simUrl) && typeof location !== "undefined" && location.protocol === "https:" && (
              <p className="text-xs text-warn">El navegador no deja que una página segura (https) se conecte a otro equipo de la wifi. En el celular, abre la dirección que muestra el puente (…:8765/simulador).</p>
            )}
          </div>
        <div className="space-y-1 px-4 py-3 text-xs text-muted">
          <p><a href="/puente-msfs.zip" download className="font-semibold text-accent">Descargar el puente para el PC (.zip)</a></p>
          <p>1. Instala Node.js (versión LTS) desde nodejs.org. 2. Descomprime el .zip y abre <b>iniciar.bat</b>. 3. Abre el simulador y entra a un vuelo.</p>
          <p>En el mismo PC no hay que hacer nada más. En el celular, abre la dirección que muestra el puente (por ejemplo http://192.168.1.20:8765/simulador), con el celular en la misma wifi.</p>
          <p>Para cargar tu ruta en el simulador: Ruta → «Plan para Flight Simulator (.PLN)» (al final del panel de ruta) y ábrelo en el planificador del simulador (Cargar/Load).</p>
        </div>
      </section>
      )}

      {!simMode && <section className="rounded-xl bg-surface-2 px-4 py-3 text-sm text-muted">
        <p className="mb-2 font-medium text-text">Instalar en el teléfono</p>
        <p>En iPhone: botón Compartir → «Añadir a pantalla de inicio». En Android: menú ⋮ → «Instalar app». Para volar sin señal, descarga antes lo que necesites en «Usar sin conexión».</p>
      </section>}

      <Link href="/comunidad" className="flex w-full items-center justify-between gap-4 rounded-xl bg-surface-2 px-4 py-3 text-left active:bg-surface-3">
        <span>
          <span className="block font-medium">Comunidad</span>
          <span className="block text-xs text-muted">Próximamente: compartir vuelos y reportes de otros pilotos.</span>
        </span>
        <span className="text-muted">›</span>
      </Link>

      <section className="rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-sm">
        <p className="font-semibold text-warn">Aviso importante</p>
        <p className="mt-1 text-muted">
          FlyWithFer es una ayuda de conciencia situacional, no un instrumento certificado. {settings.magnetic !== false ? "Los rumbos se muestran magnéticos (°M) con la declinación del modelo WMM2025." : "Los rumbos se muestran como verdaderos (°T)."}
          Planifica siempre con cartas y publicaciones oficiales.
        </p>
      </section>

      <p className="text-center text-xs text-muted">Datos de aeródromos: OurAirports (dominio público). Mapas: OpenFreeMap, OpenStreetMap, OpenTopoMap, Esri.</p>
    </div>
  );
}
