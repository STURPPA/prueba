"use client";

import { useNav } from "./nav-provider";
import { IconClose, IconPause, IconPlay } from "./icons";
import { phaseLabel } from "@/lib/flight-stats";

const SPEEDS = [1, 5, 10, 30, 60];

const clock = (t: number) => new Date(t).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const dur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}` : `${m}:${String(ss).padStart(2, "0")}`;
};

/** Controles para repetir un vuelo grabado: play/pausa, velocidad y barra para avanzar o retroceder. */
export function ReplayBar() {
  const { replay, fix, updateReplay, stopReplay } = useNav();
  if (!replay) return null;
  const { start, end, t, playing, speed } = replay;
  return (
    <div className="pointer-events-auto mx-3 mb-3 rounded-2xl border border-accent/50 bg-surface/95 p-3 shadow-lg backdrop-blur md:mx-auto md:w-full md:max-w-[640px]">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold text-accent">
            Repitiendo vuelo del {new Date(start).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" })}
          </p>
          <p className="flex flex-wrap items-baseline gap-x-3 font-mono tabular-nums">
            <span className="text-xl font-bold">{clock(t)}</span>
            <span className="text-sm">{fix?.altFt != null ? `${Math.round(fix.altFt / 10) * 10} ft GPS` : "-- ft"}</span>
            <span className="text-sm">{fix?.gsKt != null ? `${Math.round(fix.gsKt)} kt` : "-- kt"}</span>
            {fix?.gsKt != null && <span className="font-sans text-xs text-muted">{phaseLabel(fix.gsKt)}</span>}
          </p>
        </div>
        <button onClick={stopReplay} aria-label="Salir de la repetición"
          className="flex min-h-11 items-center gap-1.5 rounded-xl bg-surface-2 px-3 text-sm font-semibold active:bg-surface-3">
          <IconClose width={18} height={18} /> Salir
        </button>
      </div>

      <input type="range" min={start} max={end} step={1000} value={t} aria-label="Momento del vuelo"
        onChange={(e) => updateReplay({ t: Number(e.target.value) })}
        className="my-3 h-2 w-full cursor-pointer" style={{ accentColor: "var(--color-accent)" }} />

      <div className="flex items-center gap-2">
        <button onClick={() => updateReplay({ playing: !playing })} aria-label={playing ? "Pausa" : "Reproducir"}
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-accent text-bg active:scale-95">
          {playing ? <IconPause width={22} height={22} /> : <IconPlay width={22} height={22} />}
        </button>
        <span className="w-24 shrink-0 font-mono text-xs text-muted tabular-nums">{dur(t - start)} / {dur(end - start)}</span>
        <div className="ml-auto flex gap-1">
          {SPEEDS.map((s) => (
            <button key={s} onClick={() => updateReplay({ speed: s })} aria-label={`Velocidad ${s} veces`}
              className={`min-h-10 min-w-10 rounded-lg px-2 text-sm font-semibold ${s === speed ? "bg-accent text-bg" : "bg-surface-2 active:bg-surface-3"}`}>
              {s}×
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
