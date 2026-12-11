"use client";

import { useState, useSyncExternalStore } from "react";
import { useNav, type AppMode } from "./nav-provider";
import { IconPlane } from "./icons";

const chosenThisSession = () => {
  try { return sessionStorage.getItem("rumbo.modeChosen") === "1"; } catch { return false; }
};
const noop = () => () => {};

/** Bienvenida: elegir entre vuelo real (GPS) y Microsoft Flight Simulator. */
export function Welcome() {
  const { hydrated, settings, setMode, updateSettings } = useNav();
  const chosen = useSyncExternalStore(noop, chosenThisSession, () => true);
  const [dismissed, setDismissed] = useState(false);
  const [ask, setAsk] = useState(settings.askMode);
  const show = hydrated && !dismissed && (!settings.mode || (settings.askMode && !chosen));
  if (!show) return null;

  const pick = (m: AppMode) => {
    updateSettings({ askMode: ask });
    setMode(m);
    setDismissed(true);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-bg/95 p-5 backdrop-blur">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <div className="mx-auto mb-3 flex size-16 items-center justify-center rounded-2xl border border-accent/40 bg-surface">
            <IconPlane width={34} height={34} className="text-[#ffd60a]" />
          </div>
          <h1 className="text-2xl font-bold">Bienvenido a Rumbo</h1>
          <p className="mt-1 text-sm text-muted">¿Cómo vas a volar hoy?</p>
        </div>

        <ModeCard
          title="Navegación"
          subtitle="Vuelo real"
          points={["Posición con el GPS del teléfono", "Mapas, cartas y datos sin conexión", "METAR, TAF, NOTAM y cámaras", "Grabar el vuelo"]}
          accent="border-route/50 bg-route/10"
          active={settings.mode === "nav"}
          onClick={() => pick("nav")}
        />
        <ModeCard
          title="Simulador"
          subtitle="Microsoft Flight Simulator 2020"
          points={["Posición desde el simulador (puente en el PC)", "Plan de vuelo .PLN para cargar en el simulador", "Mismas cartas, procedimientos y meteorología"]}
          accent="border-accent/50 bg-accent/10"
          active={settings.mode === "sim"}
          onClick={() => pick("sim")}
        />

        <label className="flex items-center justify-center gap-2 text-sm text-muted">
          <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
          Preguntar cada vez que abra la app
        </label>
        <p className="text-center text-xs text-muted">Puedes cambiar de modo cuando quieras en Ajustes.</p>
      </div>
    </div>
  );
}

function ModeCard({ title, subtitle, points, accent, active, onClick }: {
  title: string; subtitle: string; points: string[]; accent: string; active: boolean; onClick: () => void;
}) {
  return (
    <button onClick={onClick} className={`w-full rounded-2xl border p-4 text-left active:scale-[0.99] ${accent} ${active ? "ring-2 ring-accent" : ""}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-lg font-bold">{title}</span>
        <span className="text-xs text-muted">{subtitle}</span>
      </div>
      <ul className="mt-2 space-y-1 text-sm text-muted">
        {points.map((p) => <li key={p}>· {p}</li>)}
      </ul>
    </button>
  );
}

/** Selector de modo para Ajustes. */
export function ModeSwitch() {
  const { settings, setMode, updateSettings } = useNav();
  return (
    <section className="space-y-2 rounded-xl bg-surface-2 p-3">
      <p className="text-xs font-semibold tracking-wider text-muted uppercase">Modo</p>
      <div className="grid grid-cols-2 gap-1 rounded-xl bg-surface p-1">
        {([["nav", "Navegación"], ["sim", "Simulador"]] as const).map(([m, label]) => (
          <button key={m} onClick={() => setMode(m)}
            className={`rounded-lg py-2 text-sm font-semibold ${settings.mode === m ? "bg-accent text-bg" : "text-muted"}`}>
            {label}
          </button>
        ))}
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted">Preguntar el modo al abrir la app</span>
        <input type="checkbox" className="size-5 accent-[var(--color-accent)]" checked={settings.askMode} onChange={(e) => updateSettings({ askMode: e.target.checked })} />
      </label>
    </section>
  );
}
