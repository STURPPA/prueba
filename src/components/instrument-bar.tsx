"use client";

import { useNav, useFixAge, FIX_STALE_MS, type GpsStatus } from "./nav-provider";
import { fmt3, formatEte } from "@/lib/geo";
import { showCourse } from "@/lib/magnetic";
import type { AltEstimate } from "@/lib/altimetry";
import { linkText } from "@/lib/phone-link";
import { phaseLabel } from "@/lib/flight-stats";

const STATUS: Record<GpsStatus, { label: string; color: string }> = {
  off: { label: "GPS", color: "bg-muted" },
  searching: { label: "Buscando", color: "bg-warn animate-pulse" },
  ok: { label: "GPS", color: "bg-good" },
  denied: { label: "Sin permiso", color: "bg-bad" },
  error: { label: "Sin GPS", color: "bg-bad" },
  demo: { label: "Demo", color: "bg-accent" },
  sim: { label: "MSFS", color: "bg-good" },
  simwait: { label: "Esperando MSFS", color: "bg-warn animate-pulse" },
  replay: { label: "Repetición", color: "bg-accent" },
};

function Cell({ label, value, unit, accent }: { label: string; value: string; unit?: string; accent?: boolean }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col items-center px-1 py-1.5">
      <span className="text-[10px] font-medium tracking-wider text-muted">{label}</span>
      <span className={`font-mono text-base leading-tight font-semibold whitespace-nowrap tabular-nums sm:text-lg ${accent ? "text-route" : ""}`}>
        {value}
        {unit && <span className="ml-0.5 text-[10px] font-normal text-muted">{unit}</span>}
      </span>
    </div>
  );
}

const ft10 = (v: number) => String(Math.round(v / 10) * 10);

/** alt: lo que marcaría el altímetro (estimado). Sin estimación se muestra la altitud del GPS, rotulada como tal. */
export function InstrumentBar({ alt, onAlt }: { alt: AltEstimate | null; onAlt: () => void }) {
  const { fix, status, toTarget, target, settings, link } = useNav();
  const gpsAlt = fix?.altFt != null ? ft10(fix.altFt) : "----";
  const real = !settings.sim && !settings.demo;
  const magnetic = settings.magnetic !== false;
  const course = (d: number | null | undefined) => (d == null || !fix ? d : showCourse(d, fix, magnetic));
  // Recibiendo el GPS del iPhone, la barra dice de dónde viene la posición o qué falta para recibirla.
  const phone = real && status !== "replay" && link?.role === "receive" ? link : null;
  const waiting = phone != null && phone.state !== "ok";
  const s = phone ? { label: linkText(phone), color: waiting ? "bg-warn animate-pulse" : status === "ok" ? "bg-good" : STATUS[status].color } : STATUS[status];
  const age = useFixAge();
  const stale = age != null && age * 1000 > FIX_STALE_MS;
  return (
    <div className="pt-safe pointer-events-auto bg-bg/90 backdrop-blur border-b border-line">
      <div className="flex items-stretch divide-x divide-line">
        <Cell label="GS" value={fix?.gsKt != null ? String(Math.round(fix.gsKt)) : "--"} unit="kt" />
        <button onClick={onAlt} aria-label="Altitud: detalle y referencia del altímetro" className="flex min-w-0 flex-[1.5] flex-col items-center active:bg-surface-2">
          <Cell label={alt ? "ALT EST" : real ? "ALT GPS" : "ALT"} value={alt ? `≈${ft10(alt.ft)}` : gpsAlt} unit="ft" />
          {alt && <span className="-mt-1.5 pb-1 font-mono text-[9px] whitespace-nowrap text-muted sm:text-[10px]">{alt.ref === "std" ? "1013" : "QNH"}·GPS {gpsAlt}</span>}
        </button>
        <Cell label="TRK" value={fmt3(course(fix?.trk))} unit={magnetic ? "°M" : "°T"} />
        <Cell label="BRG" value={fmt3(course(toTarget?.brg))} unit={magnetic ? "°M" : "°T"} accent={!!target} />
        <Cell label="DIST" value={toTarget ? toTarget.distNm.toFixed(toTarget.distNm < 10 ? 1 : 0) : "--"} unit="nm" accent={!!target} />
        <Cell label="ETE" value={toTarget ? formatEte(toTarget.distNm, fix?.gsKt ?? null) : "--:--"} accent={!!target} />
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-3 py-1 text-xs">
        <span className="flex items-center gap-1.5 text-muted">
          <span className={`inline-block size-2 rounded-full ${stale ? "bg-warn animate-pulse" : s.color}`} />
          {stale ? <span className="font-semibold text-warn">{waiting ? s.label : "Sin señal"} · {fix?.estimated ? "estimando desde hace" : "posición de hace"} {formatAge(age!)}</span> : s.label}
          {real && link?.role === "send" && link.state === "ok" && <span>· {linkText(link)}</span>}
          {!stale && fix?.accuracyM != null && status === "ok" && <span>±{Math.round(fix.accuracyM)} m</span>}
          {!stale && fix?.gsKt != null && <span className="font-semibold">· {phaseLabel(fix.gsKt)}</span>}
        </span>
        {target ? (
          <span className="truncate font-medium text-route">→ {target.ident ?? target.name}{target.note && <span className="ml-1.5 font-mono text-warn">{target.note}</span>}</span>
        ) : (
          <span className="text-muted">Sin destino</span>
        )}
      </div>
    </div>
  );
}

/** «25 s», «3 min». */
function formatAge(sec: number) {
  return sec < 90 ? `${Math.round(sec)} s` : `${Math.round(sec / 60)} min`;
}
