"use client";

import { useState, useSyncExternalStore } from "react";
import { useNav, type AppMode } from "./nav-provider";
import { Logo } from "./app-icon";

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
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-[linear-gradient(#071544,#0a1f5c_30%,#1550cf)] text-white">
      <div className="flex min-h-full items-center justify-center p-5 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))]">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center">
          <Logo size={104} className="mx-auto mb-4 rounded-[22%] shadow-[0_12px_40px_rgb(53_208_255/0.35)]" />
          <h1 className="text-4xl font-bold tracking-tight">FlyWithFer</h1>
          <p className="mt-1.5 text-lg text-white/85">¿Cómo vas a volar hoy?</p>
        </div>

        <ModeCard
          title="Navegación"
          subtitle="Vuelo real"
          points={["Posición con el GPS del teléfono", "Mapas, cartas y datos sin conexión", "METAR, TAF, NOTAM y cámaras", "Grabar el vuelo"]}
          primary
          active={settings.mode === "nav"}
          onClick={() => pick("nav")}
        />
        <ModeCard
          title="Simulador"
          subtitle="Microsoft Flight Simulator 2020"
          points={["Posición desde el simulador (puente en el PC)", "Plan de vuelo .PLN para cargar en el simulador", "Mismas cartas, procedimientos y meteorología"]}
          active={settings.mode === "sim"}
          onClick={() => pick("sim")}
        />

        <label className="flex items-center justify-center gap-3 pt-2 text-[15px] text-white">
          <input type="checkbox" className="switch" checked={ask} onChange={(e) => setAsk(e.target.checked)} />
          Preguntar cada vez que abra la app
        </label>
        <p className="text-center text-sm text-white/80">Puedes cambiar de modo cuando quieras en Ajustes.</p>
      </div>
      </div>
    </div>
  );
}

function ModeCard({ title, subtitle, points, primary, active, onClick }: {
  title: string; subtitle: string; points: string[]; primary?: boolean; active: boolean; onClick: () => void;
}) {
  return (
    <button onClick={onClick} className={`w-full rounded-3xl p-5 text-left transition-transform active:scale-[0.98] ${
      primary ? "bg-white text-[#08132f] shadow-2xl" : "border border-white/30 bg-[#071544]/45"}`}>
      <span className="flex items-baseline justify-between gap-3">
        <span className="text-2xl font-bold tracking-tight">{title}</span>
        {active && <span className="text-sm font-semibold">La última vez</span>}
      </span>
      <span className="block text-[15px] font-medium opacity-80">{subtitle}</span>
      <ul className="mt-2.5 space-y-0.5 text-sm opacity-80">
        {points.map((p) => <li key={p}>{p}</li>)}
      </ul>
    </button>
  );
}

/** Selector de modo para Ajustes. */
export function ModeSwitch() {
  const { settings, setMode, updateSettings } = useNav();
  return (
    <section className="space-y-2 rounded-xl bg-surface-2 p-3">
      <p className="text-sm font-semibold">Modo</p>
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
        <input type="checkbox" className="switch" checked={settings.askMode} onChange={(e) => updateSettings({ askMode: e.target.checked })} />
      </label>
    </section>
  );
}
