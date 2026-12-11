"use client";

import { useEffect, useState } from "react";
import { loadAipTransition } from "@/lib/aip";
import { qnhFromMetar, transitionLevel } from "@/lib/transition";

/** Altitud de transición del aeródromo (cartas del AIP) y nivel de transición con el QNH del METAR (ENR 1.7-4). */
export function TransitionInfo({ icao, metarRaw }: { icao: string; metarRaw: string | null | undefined }) {
  const [ta, setTa] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    if (!/^SC[A-Z0-9]{2}$/.test(icao)) return;
    loadAipTransition().then((all) => alive && setTa(all[icao] ?? null)).catch(() => {});
    return () => { alive = false; };
  }, [icao]);
  if (ta == null) return null;
  const qnh = metarRaw ? qnhFromMetar(metarRaw) : null;
  const tl = qnh != null ? transitionLevel(ta, qnh) : null;
  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <h3 className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Altímetro: transición</h3>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-lg bg-surface px-2 py-1.5">
          <div className="text-[10px] tracking-wider text-muted uppercase">Altitud (TA)</div>
          <div className="font-mono font-semibold">{ta} ft</div>
        </div>
        <div className="rounded-lg bg-surface px-2 py-1.5">
          <div className="text-[10px] tracking-wider text-muted uppercase">QNH</div>
          <div className="font-mono font-semibold">{qnh ?? "—"}</div>
        </div>
        <div className="rounded-lg bg-surface px-2 py-1.5">
          <div className="text-[10px] tracking-wider text-muted uppercase">Nivel (TL)</div>
          <div className="font-mono font-semibold">{tl != null ? `FL${String(tl).padStart(3, "0")}` : "—"}</div>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-muted">
        Hasta la TA, altitudes con QNH; desde el TL, niveles de vuelo con 1013,2. TA según las cartas SID/STAR del AIP; TL de la tabla ENR 1.7-4 con el QNH del METAR. Confírmalo con el ATIS o el control.
      </p>
    </section>
  );
}
