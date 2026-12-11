"use client";

import { fuelsOf, type AipAd3 } from "@/lib/aip";
import { aerodromeStatus } from "@/lib/atc-hours";
import type { LatLon } from "@/lib/geo";
import { useNow, when } from "./service-hours";

/** Convierte teléfonos y correos del texto del AIP en enlaces tocables. */
function Linkified({ text }: { text: string }) {
  const parts = text.split(/(\+\s?56[\d\s]{8,13}\d|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return p;
        if (p.includes("@")) return <a key={i} href={`mailto:${p}`} className="break-all text-accent">{p}</a>;
        return <a key={i} href={`tel:+${p.replace(/\D/g, "")}`} className="whitespace-nowrap text-accent">{p}</a>;
      })}
    </>
  );
}

/** Datos del aeródromo publicados en el AIP Chile Vol. I, AD 3.1: combustible, horario, luces y contacto. */
export function AipAd3Info({ d, at }: { d: AipAd3; at: LatLon }) {
  const fuels = fuelsOf(d.ser);
  const now = useNow();
  const st = now && d.hours ? aerodromeStatus(d.hours, at, now) : null;
  const status = !st ? null
    : st.kind === "h24" ? "Aeródromo operativo H24"
    : st.kind === "open" ? `Aeródromo en horario hasta ${when(st.until)}`
    : st.kind === "request" ? "Aeródromo a pedido (O/R)"
    : `Aeródromo fuera de horario${st.opens ? ` · abre ${when(st.opens)}` : ""}`;
  const rows: [string, string | null][] = [
    ["Servicios", d.ser],
    ["Horario", d.hours ? `${d.hours} (UTC)` : null],
    ["Superficie", [d.sfc, d.rstg].filter(Boolean).join(" · ") || null],
    ["Luces", d.lgt],
  ];
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Datos del AIP <span className="normal-case tracking-normal">· {d.src ?? "AD 3.1"}{d.page ? `, pág. ${d.page}` : ""}</span></h3>
      {status && (
        <p className={`mb-1.5 text-sm font-semibold ${st?.kind === "open" || st?.kind === "h24" ? "text-good" : "text-warn"}`}>
          {status}{/HJ/.test(d.hours ?? "") ? " (HJ: de salida a puesta del sol)" : ""}
        </p>
      )}
      <p className={`${d.src ? "" : "mb-1.5 "}rounded-xl px-3 py-2 text-sm ${fuels.length ? "bg-good/10 text-good" : "bg-surface-2 text-muted"}`}>
        {fuels.length ? <><span className="font-semibold">Combustible:</span> {fuels.join(" · ")}{/\*|COOR|previa|TEL|Celular/i.test(d.ser ?? "") ? (d.src ? " (coordinar antes)" : " (coordinar antes, ver servicios)") : ""}</> : "Sin combustible publicado en el AIP."}
      </p>
      {d.src && d.ser && <p className="mt-1 text-xs text-muted"><Linkified text={d.ser} /></p>}
      {!d.src && <dl className="divide-y divide-line rounded-xl bg-surface-2">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 px-3 py-2">
            <dt className="shrink-0 text-muted">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
        {d.adm && (
          <div className="px-3 py-2">
            <dt className="text-muted">Administrador, uso y contacto</dt>
            <dd className="mt-0.5 text-sm"><Linkified text={d.adm} /></dd>
          </div>
        )}
      </dl>}
      {d.remarks && (
        <details className="mt-1.5 rounded-xl bg-surface-2 px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">Observaciones del AIP (obstáculos, horarios de servicios)</summary>
          <p className="mt-1.5 whitespace-pre-line text-muted"><Linkified text={d.remarks.replace(/ - /g, "\n- ")} /></p>
        </details>
      )}
    </section>
  );
}
