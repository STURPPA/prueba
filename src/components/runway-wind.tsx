"use client";

import type { Airport } from "@/lib/airports";
import { fmt3 } from "@/lib/geo";
import { parseMetarWind, rankRunways, runwayEnds } from "@/lib/runway-wind";
import { decodeMetar } from "@/lib/metar";
import { useNav } from "./nav-provider";
import { useAipRunways } from "./use-aip-runways";
import { declaredFor } from "@/lib/aip";

const r = (x: number) => Math.round(Math.abs(x));

/**
 * Viento en cada cabecera con el METAR: de frente o de cola y cruzado (con ráfaga), la cabecera
 * mejor alineada y un aviso si el cruzado pasa el máximo de tu avión.
 */
export function RunwayWind({ a, metarRaw }: { a: Airport; metarRaw: string | null | undefined }) {
  const { settings, updateSettings } = useNav();
  const declared = useAipRunways(a.ident);
  const max = settings.xwindMaxKt || 15;
  const wind = metarRaw ? parseMetarWind(metarRaw) : null;
  const ends = runwayEnds(a.runways, a);
  if (!wind || ends.length === 0) return null;
  const ranked = rankRunways(ends, wind);
  const best = ranked[0];
  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Viento en pista</h3>
        <label className="flex items-center gap-1 text-xs text-muted">
          Cruzado máx.
          <input type="number" min={5} max={40} value={max} onChange={(e) => updateSettings({ xwindMaxKt: Math.max(1, Number(e.target.value) || 0) })}
            className="w-12 rounded-md bg-surface px-1.5 py-1 text-center font-mono font-semibold text-text outline-none" />
          kt
        </label>
      </div>
      {wind.calm ? <p className="text-sm">Viento calma: cualquier cabecera sirve.</p> : (
        <>
          <ul className="space-y-1">
            {ranked.map(({ end, c }, i) => {
              const tail = c.head < -0.5;
              const peakCross = Math.max(c.cross, c.gustCross ?? 0, c.worstCross ?? 0);
              const over = peakCross > max;
              return (
                <li key={end.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-2 ${i === 0 && !tail ? "bg-good/10 ring-1 ring-good/40" : "bg-surface"}`}>
                  <span className="w-[4.25rem] shrink-0">
                    <span className="block font-mono text-base leading-tight font-bold">{end.id}</span>
                    {declaredFor(declared, end.id) && <span className="block font-mono text-[10px] leading-tight whitespace-nowrap text-muted" title="TORA / LDA en metros (AIP)">{declaredFor(declared, end.id)![0]}/{declaredFor(declared, end.id)![3]}</span>}
                  </span>
                  <span className="min-w-0 flex-1 text-xs leading-snug">
                    {wind.dir == null ? (
                      <span>Variable {wind.kt} kt{wind.gust ? ` G${wind.gust}` : ""}: el cruzado puede ser de hasta {r(c.worstCross ?? wind.kt)} kt</span>
                    ) : (
                      <>
                        <span className={tail ? "font-semibold text-bad" : ""}>{tail ? "↓ Cola" : "↑ Frente"} {r(c.head)} kt{c.gustHead != null ? ` (G${r(c.gustHead)})` : ""}</span>
                        <span className="text-muted"> · </span>
                        <span className={over ? "font-semibold text-warn" : ""}>
                          {c.side === "izq" ? "← " : c.side === "der" ? "→ " : ""}Cruzado {r(c.cross)} kt{c.gustCross != null ? ` (G${r(c.gustCross)})` : ""}
                          {c.side ? ` desde la ${c.side === "izq" ? "izquierda" : "derecha"}` : ""}
                        </span>
                        {c.worstCross != null && c.worstCross > c.cross + 1 && <span className="text-muted"> · hasta {r(c.worstCross)} kt con la variación</span>}
                      </>
                    )}
                  </span>
                  {i === 0 && !tail && wind.dir != null && <span className="shrink-0 rounded bg-good/20 px-1.5 py-0.5 text-[10px] font-bold text-good">MEJOR</span>}
                  {over && <span className="shrink-0 rounded bg-warn/20 px-1.5 py-0.5 text-[10px] font-bold text-warn">&gt; {max} kt</span>}
                </li>
              );
            })}
          </ul>
          {best && Math.max(best.c.cross, best.c.gustCross ?? 0, best.c.worstCross ?? 0) > max && (
            <p className="mt-2 text-xs text-warn">Aun en la pista mejor alineada el viento cruzado supera tus {max} kt. Considera un alternativo.</p>
          )}
          <p className="mt-2 text-[11px] text-muted">
            Viento del METAR {wind.dir != null ? `${fmt3(wind.dir)}° verdadero` : "variable"} {wind.kt} kt{wind.gust ? ` ráfagas ${wind.gust}` : ""}{wind.range ? `, variando ${fmt3(wind.range[0])}°–${fmt3(wind.range[1])}°` : ""}.
            {" "}{declared && "Bajo cada cabecera: TORA/LDA en metros (AIP). "}La pista en uso la asigna la torre o el AFIS; esto es una ayuda para prepararte.
          </p>
        </>
      )}
    </section>
  );
}

/** Una línea con la cabecera mejor alineada, para las tarjetas de salida y destino de la ruta. */
export function BestRunwayLine({ a, metarRaw }: { a: Airport | undefined; metarRaw: string | null | undefined }) {
  const { settings } = useNav();
  const wind = metarRaw ? parseMetarWind(metarRaw) : null;
  if (!a || !wind) return null;
  const ends = runwayEnds(a.runways, a);
  if (!ends.length) return null;
  if (wind.calm) return <p className="mt-1 truncate text-[11px] text-muted">Viento calma</p>;
  if (wind.dir == null) return <p className="mt-1 truncate text-[11px] text-muted">Viento variable {wind.kt} kt</p>;
  const { end, c } = rankRunways(ends, wind)[0];
  const peak = Math.max(c.cross, c.gustCross ?? 0, c.worstCross ?? 0);
  const over = peak > (settings.xwindMaxKt || 15);
  return (
    <p className={`mt-1 truncate text-[11px] ${over ? "font-semibold text-warn" : "text-muted"}`} title="Cabecera mejor alineada con el viento del METAR">
      RWY {end.id} · {c.head >= 0 ? "↑" : "↓"}{r(c.head)} · {c.side === "izq" ? "←" : c.side === "der" ? "→" : ""}{r(peak)} kt
    </p>
  );
}

/**
 * AIP Chile ENR 1.2, punto 2: sin autorización del control, no se despega ni aterriza VFR en un
 * aeródromo dentro de una CTR (ni se entra a su ATZ o circuito) con techo bajo 1500 ft o
 * visibilidad bajo 5 km. Solo avisa cuando el METAR no lo cumple.
 */
export function CtrVfrMinima({ a, metarRaw }: { a: Airport; metarRaw: string | null | undefined }) {
  if (!metarRaw) return null;
  const towered = a.freqs.some((f) => /TWR/i.test(f.type));
  const m = decodeMetar(metarRaw);
  const lowCeil = m.ceilingFt != null && m.ceilingFt < 1500;
  const lowVis = m.visM != null && m.visM < 5000;
  if (!lowCeil && !lowVis) return null;
  // VFR especial (ENR 1.2, punto 9): aviones con visibilidad ≥ 2000 m y techo ≥ 1150 ft.
  const svfr = (m.visM == null || m.visM >= 2000) && (m.ceilingFt == null || m.ceilingFt >= 1150);
  return (
    <p className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-xs">
      <span className="font-semibold text-warn">Bajo mínimos VFR de CTR: </span>
      {[lowCeil && `techo ${m.ceilingFt} ft (mín. 1500)`, lowVis && `visibilidad ${m.vis} (mín. 5 km)`].filter(Boolean).join(" y ")}.
      {" "}{towered ? "Este aeródromo tiene torre: " : "Si está dentro de una CTR, "}para despegar, aterrizar o entrar al circuito en VFR se necesita autorización del control (AIP Chile ENR 1.2, punto 2).
      {" "}{svfr
        ? "Las condiciones alcanzan para VFR especial (visibilidad 2000 m y techo 1150 ft para aviones), solo para entrar o salir de la CTR, de día y con autorización (ENR 1.2, punto 9)."
        : "Tampoco alcanza para VFR especial (aviones: visibilidad 2000 m y techo 1150 ft, ENR 1.2 punto 9)."}
    </p>
  );
}
