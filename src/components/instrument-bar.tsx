"use client";

import { useEffect, useRef } from "react";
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

function Cell({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub?: string }) {
  return (
    <span className="flex min-w-0 flex-col items-center px-1 pt-1.5 pb-1">
      <span className="text-[11px] leading-tight font-semibold opacity-75">{label}</span>
      <span className="font-mono text-[25px] leading-[1.1] font-semibold whitespace-nowrap @xl:text-[28px]">
        {value}
        {unit && <span className="ml-0.5 text-[13px] font-medium opacity-75">{unit}</span>}
      </span>
      {sub && <span className="font-mono text-[11px] leading-tight whitespace-nowrap opacity-75">{sub}</span>}
    </span>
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
  const barRef = useRef<HTMLDivElement>(null);
  // El alto cambia con y sin destino: la ficha de aeródromo parte justo debajo (--bar-h).
  useEffect(() => {
    const el = barRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty("--bar-h", `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={barRef} className="pointer-events-auto @container md:px-3 md:pt-[max(0.75rem,env(safe-area-inset-top))]">
    <div className="float pt-safe overflow-hidden rounded-b-3xl border-x-0 border-t-0 md:rounded-3xl md:border md:pt-0">
      {/* Lo propio a la izquierda; lo que falta para el destino en magenta, y solo cuando hay destino. */}
      <div className={`grid ${target ? "@xl:grid-cols-2" : ""}`}>
        <div className="grid grid-cols-[1fr_1.3fr_1fr] items-start">
          <Cell label="GS" value={fix?.gsKt != null ? String(Math.round(fix.gsKt)) : "--"} unit="kt" />
          <button onClick={onAlt} aria-label="Altitud: detalle y referencia del altímetro" className="min-w-0 active:bg-surface-2">
            <Cell label={alt ? "ALT EST" : real ? "ALT GPS" : "ALT"} value={alt ? `≈${ft10(alt.ft)}` : gpsAlt} unit="ft"
              sub={alt ? `${alt.ref === "std" ? "1013" : "QNH"} · GPS ${gpsAlt}` : undefined} />
          </button>
          <Cell label="TRK" value={fmt3(course(fix?.trk))} unit={magnetic ? "°M" : "°T"} />
        </div>
        {target && (
          <div className="grid grid-cols-[1fr_1.3fr_1fr] items-start bg-route/15 text-route">
            <Cell label="BRG" value={fmt3(course(toTarget?.brg))} unit={magnetic ? "°M" : "°T"} />
            <Cell label="DIST" value={toTarget ? toTarget.distNm.toFixed(toTarget.distNm < 10 ? 1 : 0) : "--"} unit="nm" />
            <Cell label="ETE" value={toTarget ? formatEte(toTarget.distNm, fix?.gsKt ?? null) : "--:--"} />
          </div>
        )}
      </div>
      <div className={`flex items-center justify-between gap-2 px-4 py-1.5 text-[13px] ${stale ? "bg-warn/20" : ""}`}>
        <span className="flex items-center gap-1.5 text-muted">
          <span className={`inline-block size-2 rounded-full ${stale ? "bg-warn animate-pulse" : s.color}`} />
          {stale ? <span className="font-semibold text-warn">{waiting ? s.label : "Sin señal"} · {fix?.estimated ? "estimando desde hace" : "posición de hace"} {formatAge(age!)}</span> : s.label}
          {real && link?.role === "send" && link.state === "ok" && <span>· {linkText(link)}</span>}
          {!stale && fix?.accuracyM != null && status === "ok" && <span>±{Math.round(fix.accuracyM)} m</span>}
          {!stale && fix?.gsKt != null && <span className="font-semibold">· {phaseLabel(fix.gsKt)}</span>}
        </span>
        {target ? (
          <span className="truncate font-semibold text-route">A {target.ident ?? target.name}{target.note && <span className="ml-1.5 font-mono text-warn">{target.note}</span>}</span>
        ) : (
          <span className="text-muted">Sin destino</span>
        )}
      </div>
    </div>
    </div>
  );
}

/** «25 s», «3 min». */
function formatAge(sec: number) {
  return sec < 90 ? `${Math.round(sec)} s` : `${Math.round(sec / 60)} min`;
}
