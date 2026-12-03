"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AIP_TYPE_LABEL, dgacLinks, loadAipIndex, type AipAerodrome, type AipChart, type AipChartType } from "@/lib/aip";
import { IconClose, IconMinus, IconPlus } from "./icons";

const TYPE_ORDER: AipChartType[] = ["VAC", "AD", "IAC", "SID", "STAR", "AD2"];

export function useAipAerodrome(icao: string | undefined) {
  const [ad, setAd] = useState<AipAerodrome | null>(null);
  useEffect(() => {
    let alive = true;
    if (!icao) return;
    loadAipIndex().then((i) => alive && setAd(i.aerodromes[icao] ?? null)).catch(() => {});
    return () => { alive = false; };
  }, [icao]);
  return icao ? ad : null;
}

/** Cartas del AIP de Chile para un aeródromo, agrupadas por tipo, con visor a pantalla completa. */
export function AipCharts({ icao }: { icao: string }) {
  const ad = useAipAerodrome(icao);
  const isChile = /^SC[A-Z]{2}$/.test(icao);
  const available = useMemo(() => TYPE_ORDER.filter((t) => ad?.charts.some((c) => c.type === t)), [ad]);
  const [type, setType] = useState<AipChartType | null>(null);
  const [open, setOpen] = useState<AipChart | null>(null);
  const [offline, setOffline] = useState<"idle" | "loading" | "done">("idle");
  const current = type && available.includes(type) ? type : available[0];

  if (!isChile) return null;

  const saveOffline = async () => {
    if (!ad) return;
    setOffline("loading");
    const urls = ad.charts.flatMap((c) => c.pages);
    // El service worker guarda cada imagen al pedirla; así quedan disponibles sin conexión.
    for (let i = 0; i < urls.length; i += 6) await Promise.all(urls.slice(i, i + 6).map((u) => fetch(u).catch(() => null)));
    setOffline("done");
  };

  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">AIP Chile</h3>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {dgacLinks(icao).map((l) => (
          <a key={l.label} href={l.href} target="_blank" rel="noopener noreferrer"
            className="rounded-lg bg-surface-2 px-2.5 py-1.5 text-xs font-semibold text-accent">{l.label} ↗</a>
        ))}
      </div>
      {!ad ? (
        <p className="text-xs text-muted">Este aeródromo no tiene cartas publicadas en el AIP.</p>
      ) : (
        <>
          <div className="-mx-1 mb-2 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {available.map((t) => (
              <button key={t} onClick={() => setType(t)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${current === t ? "bg-accent text-bg" : "bg-surface-2 text-muted"}`}>
                {AIP_TYPE_LABEL[t]} <span className="opacity-70">{ad.charts.filter((c) => c.type === t).length}</span>
              </button>
            ))}
          </div>
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
            {ad.charts.filter((c) => c.type === current).map((c, i) => (
              <li key={i}>
                <button onClick={() => setOpen(c)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface-3 active:bg-surface-3">
                  <span className="min-w-0 truncate text-sm font-medium">{c.label}</span>
                  <span className="shrink-0 text-xs text-muted">{c.pages.length > 1 ? `${c.pages.length} págs.` : "Ver"} ›</span>
                </button>
              </li>
            ))}
          </ul>
          <button onClick={saveOffline} disabled={offline !== "idle"}
            className="mt-2 w-full rounded-xl border border-line px-3 py-2 text-xs font-semibold text-muted disabled:opacity-70">
            {offline === "idle" ? `Guardar las ${ad.charts.length} cartas para usar sin conexión` : offline === "loading" ? "Guardando cartas…" : "Cartas guardadas en este dispositivo ✓"}
          </button>
          <p className="mt-1.5 text-[11px] text-muted">AIP Chile (DGAC): Vol. I AMDT 68 · Vol. II AMDT 104 (26 NOV 2026). Verifica la vigencia y los NOTAM antes de volar.</p>
        </>
      )}
      {open && <ChartViewer chart={open} icao={icao} onClose={() => setOpen(null)} />}
    </section>
  );
}

/** Visor de cartas: zoom con pellizco, rueda, doble toque o botones. */
export function ChartViewer({ chart, icao, onClose }: { chart: AipChart; icao: string; onClose: () => void }) {
  const [page, setPage] = useState(0);
  const [scale, setScale] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const pinch = useRef<{ d: number; s: number } | null>(null);

  const zoomTo = (next: number, cx?: number, cy?: number) => {
    const el = box.current;
    const s = Math.min(5, Math.max(1, next));
    if (!el) return setScale(s);
    const rect = el.getBoundingClientRect();
    const px = (cx ?? rect.left + rect.width / 2) - rect.left, py = (cy ?? rect.top + rect.height / 2) - rect.top;
    const fx = (el.scrollLeft + px) / scale, fy = (el.scrollTop + py) / scale;
    setScale(s);
    requestAnimationFrame(() => { el.scrollLeft = fx * s - px; el.scrollTop = fy * s - py; });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const dist = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black/95">
      <div className="pt-safe flex items-center gap-2 border-b border-white/10 px-3 py-2 text-white">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{icao} · {chart.label}</p>
          {chart.pages.length > 1 && <p className="text-xs text-white/60">Página {page + 1} de {chart.pages.length}</p>}
        </div>
        {chart.pages.length > 1 && (
          <>
            <button className="rounded-lg bg-white/10 px-3 py-2 text-sm disabled:opacity-30" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
            <button className="rounded-lg bg-white/10 px-3 py-2 text-sm disabled:opacity-30" disabled={page === chart.pages.length - 1} onClick={() => setPage(page + 1)}>›</button>
          </>
        )}
        <button className="rounded-lg bg-white/10 p-2" onClick={() => zoomTo(scale / 1.5)} aria-label="Alejar"><IconMinus width={18} height={18} /></button>
        <button className="rounded-lg bg-white/10 p-2" onClick={() => zoomTo(scale * 1.5)} aria-label="Acercar"><IconPlus width={18} height={18} /></button>
        <button className="rounded-lg bg-white/10 p-2" onClick={onClose} aria-label="Cerrar carta"><IconClose width={18} height={18} /></button>
      </div>
      <div ref={box} className="min-h-0 flex-1 touch-pan-x touch-pan-y overflow-auto"
        onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomTo(scale * (e.deltaY < 0 ? 1.15 : 0.87), e.clientX, e.clientY); } }}
        onDoubleClick={(e) => zoomTo(scale > 1.5 ? 1 : 2.5, e.clientX, e.clientY)}
        onTouchStart={(e) => { if (e.touches.length === 2) pinch.current = { d: dist(e.touches), s: scale }; }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinch.current) {
            const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
            zoomTo(pinch.current.s * (dist(e.touches) / pinch.current.d), cx, cy);
          }
        }}
        onTouchEnd={() => { pinch.current = null; }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- imágenes estáticas pre-renderizadas del AIP */}
        <img key={chart.pages[page]} src={chart.pages[page]} alt={`${icao} ${chart.label}`} draggable={false}
          className="mx-auto block max-w-none select-none bg-white"
          style={{ width: `${scale * 100}%`, maxWidth: scale === 1 ? "900px" : undefined }} />
      </div>
    </div>
  );
}
