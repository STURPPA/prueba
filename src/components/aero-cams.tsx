"use client";

import { useCallback, useEffect, useState } from "react";
import type { AeroCam } from "@/app/api/cams/[icao]/route";

/** Cámaras de la DGAC del aeródromo, dentro de la ficha. Se actualizan cada minuto mientras está abierta. */
export function AeroCams({ icao }: { icao: string }) {
  const [cams, setCams] = useState<AeroCam[] | null>(null);
  const [page, setPage] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [big, setBig] = useState<AeroCam | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/cams/${icao}`, { cache: "no-store" });
      const d = (await r.json()) as { cams: AeroCam[]; page: string | null };
      setCams(d.cams);
      setPage(d.page);
    } catch {
      setCams([]);
    }
    setTick(Date.now());
  }, [icao]);

  useEffect(() => {
    load(); // eslint-disable-line react-hooks/set-state-in-effect -- consulta inicial a la red
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  if (!/^SC/.test(icao) || (cams && !cams.length && !page)) return null;
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Cámaras DGAC</h3>
      {!cams ? (
        <p className="text-sm text-muted">Buscando cámaras…</p>
      ) : cams.length === 0 ? (
        <p className="text-sm text-muted">
          Este aeródromo no tiene cámaras publicadas{page && <> o no se pudieron cargar. <a href={page} target="_blank" rel="noreferrer" className="text-accent">Ver en IFIS ↗</a></>}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {cams.map((c) => (
            <button key={c.img} onClick={() => setBig(c)} className="overflow-hidden rounded-xl bg-surface-2 text-left">
              {/* eslint-disable-next-line @next/next/no-img-element -- foto en vivo de otro servidor */}
              <img src={`${c.img}&t=${tick}`} alt={`Cámara ${c.name}`} className="aspect-video w-full object-cover" loading="lazy" />
              <span className="flex justify-between px-2 py-1 text-xs"><span className="font-semibold">{c.name}</span><span className="text-muted">{c.time ? `${c.time} UTC` : ""}</span></span>
            </button>
          ))}
        </div>
      )}
      {big && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3" onClick={() => setBig(null)}>
          <div className="flex items-center justify-between pb-2 text-sm text-white">
            <span className="font-semibold">{icao} · {big.name}{big.time ? ` · ${big.time} UTC` : ""}</span>
            <span className="rounded-full bg-white/15 px-3 py-1">Cerrar ✕</span>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto en vivo de otro servidor */}
          <img src={`${big.img}&t=${tick}`} alt={`Cámara ${big.name}`} className="min-h-0 flex-1 object-contain" />
        </div>
      )}
    </section>
  );
}
