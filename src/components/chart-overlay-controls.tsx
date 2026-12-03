"use client";

import { AIP_TYPE_LABEL } from "@/lib/aip";
import { useNav } from "./nav-provider";
import { useChartOverlay } from "./use-chart-overlay";
import { IconClose } from "./icons";

/** Chip flotante sobre el mapa: qué carta está superpuesta, su opacidad y botón para quitarla. */
export function ChartOverlayChip() {
  const { updateSettings } = useNav();
  const { icao, active, opacity } = useChartOverlay();
  if (!active.length) return null;
  return (
    <div className="pointer-events-auto flex max-w-[16rem] items-center gap-2 rounded-xl border border-line bg-surface/90 py-1.5 pr-1.5 pl-3 text-xs shadow-lg backdrop-blur">
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{icao} · {active.length > 1 ? `${active.length} cartas` : active[0].label}</p>
        <input type="range" min={0.15} max={1} step={0.05} value={opacity} aria-label="Opacidad de la carta"
          onChange={(e) => updateSettings({ chartOpacity: Number(e.target.value) })} className="w-full accent-accent" />
      </div>
      <button onClick={() => updateSettings({ chartOverlay: false })} className="rounded-lg bg-surface-2 p-1.5 text-muted" aria-label="Quitar carta del mapa">
        <IconClose width={14} height={14} />
      </button>
    </div>
  );
}

/** Sección del panel de capas: activar, elegir carta y opacidad. */
export function ChartOverlaySettings() {
  const { settings, updateSettings } = useNav();
  const { icao, charts, active } = useChartOverlay();
  return (
    <section>
      <h3 className="mt-5 mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Carta del AIP sobre el mapa</h3>
      <label className="mb-2 flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
        <span>Mostrar la carta del aeródromo de salida, desvanecida</span>
        <input type="checkbox" checked={settings.chartOverlay} onChange={(e) => updateSettings({ chartOverlay: e.target.checked })} className="size-5 accent-accent" />
      </label>
      {settings.chartOverlay && (
        !icao ? (
          <p className="text-xs text-muted">Arma una ruta que salga de un aeródromo chileno (o haz Direct-To a uno) y su carta aparecerá sobre el mapa.</p>
        ) : !charts.length ? (
          <p className="text-xs text-muted">{icao} no tiene cartas a escala que se puedan ubicar en el mapa.</p>
        ) : (
          <>
            <select value={active.length === 1 && settings.chartPick ? active[0].url : ""} onChange={(e) => updateSettings({ chartPick: e.target.value || null })}
              className="mb-2 w-full rounded-xl bg-surface-2 px-3 py-2.5 text-sm outline-none">
              <option value="">Automática ({icao}: cartas visuales)</option>
              {charts.map((c) => <option key={c.url} value={c.url}>{AIP_TYPE_LABEL[c.type]} · {c.label}</option>)}
            </select>
            <label className="block text-xs text-muted">
              Opacidad {Math.round(settings.chartOpacity * 100)} %
              <input type="range" min={0.15} max={1} step={0.05} value={settings.chartOpacity}
                onChange={(e) => updateSettings({ chartOpacity: Number(e.target.value) })} className="w-full accent-accent" />
            </label>
            <p className="mt-1 text-[11px] text-muted">Ubicada con la cuadrícula de la carta: puede desplazarse algunos cientos de metros. Es una ayuda visual, no reemplaza la carta.</p>
          </>
        )
      )}
    </section>
  );
}
