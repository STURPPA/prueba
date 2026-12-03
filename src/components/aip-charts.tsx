"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AIP_TYPE_LABEL, dgacLinks, loadAipChartFixes, loadAipIndex, loadAipProcs, procNote, procShortName, type AipPoint,
  type AipAerodrome, type AipChart, type AipChartType, type AipProc,
} from "@/lib/aip";
import { loadAirports, toWaypoint, type Airport } from "@/lib/airports";
import { useNav, type Waypoint } from "./nav-provider";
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

function useAipProcs(icao: string) {
  const [procs, setProcs] = useState<AipProc[]>([]);
  const [airport, setAirport] = useState<Airport | null>(null);
  const [fixes, setFixes] = useState<Record<string, AipPoint[]>>({});
  useEffect(() => {
    let alive = true;
    loadAipProcs().then((all) => alive && setProcs(all[icao] ?? [])).catch(() => {});
    loadAipChartFixes().then((all) => alive && setFixes(all[icao] ?? {})).catch(() => {});
    loadAirports().then((l) => alive && setAirport(l.find((a) => a.ident === icao) ?? null)).catch(() => {});
    return () => { alive = false; };
  }, [icao]);
  return { procs, airport, fixes };
}

/** La carta a la que pertenece un procedimiento: «SID 5» casa con «SID 5» o «SID 5 RWY 17». */
const chartOf = (p: AipProc, charts: AipChart[]) =>
  charts.find((c) => c.type === p.type && (c.label === p.chart || c.label.startsWith(p.chart + " ")));

type Wp = Omit<Waypoint, "id">;
const sameWp = (a: Wp, b: Wp) => (a.ident && a.ident === b.ident) || (Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lon - b.lon) < 1e-4);

/** Puntos que se cargan de un procedimiento. La aproximación frustrada no entra en la ruta. */
function procPoints(p: AipProc): Wp[] {
  const pts = p.missedFrom != null ? p.points.slice(0, p.missedFrom) : p.points;
  return pts.map((x) => ({ lat: x.lat, lon: x.lon, ident: x.id, name: x.id, note: procNote(x) }));
}

/**
 * Inserta un procedimiento en la ruta. SID: sale del aeródromo; STAR: termina en él;
 * IAC: termina en el punto de aproximación frustrada. Al añadir, se respeta un aeródromo
 * que ya esté al inicio (SID) o al final (STAR/IAC) de la ruta.
 */
function buildRoute(p: AipProc, airport: Airport | null, route: Wp[], mode: "replace" | "append"): Wp[] {
  const pts = procPoints(p);
  const apt = airport ? toWaypoint(airport) : null;
  const isApt = (w: Wp | undefined) => !!w && !!apt && w.ident === apt.ident;
  let out: Wp[];
  if (p.type === "SID") {
    const sid = apt ? [apt, ...pts] : pts;
    if (mode === "replace") out = sid;
    else if (isApt(route[0])) out = [...sid, ...route.slice(1)];
    else out = [...route, ...sid];
  } else {
    const tail = p.type === "STAR" && apt ? [...pts, apt] : pts;
    if (mode === "replace") out = tail;
    else {
      const base = isApt(route[route.length - 1]) ? route.slice(0, -1) : route;
      out = [...base, ...tail];
      if (p.type === "IAC" && apt && isApt(route[route.length - 1])) out.push(apt);
    }
  }
  // Un punto repetido al unir tramos (fin de STAR = IAF) se deja una vez, con la restricción más reciente.
  return out.reduce<Wp[]>((acc, w) => {
    const prev = acc[acc.length - 1];
    if (prev && sameWp(prev, w)) acc[acc.length - 1] = { ...prev, note: w.note ?? prev.note };
    else acc.push(w);
    return acc;
  }, []);
}

/** Cartas del AIP de Chile para un aeródromo, agrupadas por tipo, con visor a pantalla completa. */
export function AipCharts({ icao }: { icao: string }) {
  const ad = useAipAerodrome(icao);
  const { procs, airport, fixes } = useAipProcs(icao);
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
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-muted">Fuente oficial DGAC:</span>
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
            {ad.charts.filter((c) => c.type === current).map((c, i) => {
              const mine = procs.filter((p) => chartOf(p, ad.charts) === c);
              return (
                <li key={`${c.type}:${c.label}:${i}`}>
                  <button onClick={() => setOpen(c)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-surface-3 active:bg-surface-3">
                    <span className="min-w-0 truncate text-sm font-medium">{c.label}</span>
                    <span className="shrink-0 text-xs text-muted">{c.pages.length > 1 ? `${c.pages.length} págs.` : "Ver carta"} ›</span>
                  </button>
                  {mine.length > 0 && <ProcList procs={mine} airport={airport} />}
                  {mine.length === 0 && fixes[c.label] && <ChartFixes fixes={fixes[c.label]} />}
                </li>
              );
            })}
            {(() => {
              const orphan = procs.filter((p) => p.type === current && !chartOf(p, ad.charts));
              return orphan.length > 0 && (
                <li>
                  <p className="px-3 pt-2.5 pb-1 text-sm font-medium">Otros procedimientos</p>
                  <ProcList procs={orphan} airport={airport} />
                </li>
              );
            })()}
          </ul>
          {current && ["SID", "STAR", "IAC"].includes(current) && (
            <p className="mt-1.5 text-[11px] text-muted">
              Toca un procedimiento (morado) para cargar todos sus puntos con altitudes y velocidades; los arcos (RF) se dibujan rectos.
              Las cartas convencionales (VOR, ILS) no traen tabla de puntos: de ellas se listan los fijos con nombre para que los sumes a la ruta en el orden de la carta.
            </p>
          )}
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

/** Fijos con nombre de una carta convencional: cada uno se puede añadir a la ruta. */
function ChartFixes({ fixes }: { fixes: AipPoint[] }) {
  const { addToRoute } = useNav();
  const [added, setAdded] = useState<string[]>([]);
  return (
    <div className="px-3 pb-2.5">
      <p className="mb-1 text-[11px] text-muted">Convencional · fijos de la carta (toca para añadir a la ruta):</p>
      <div className="flex flex-wrap gap-1.5">
        {fixes.map(([id, lat, lon]) => (
          <button key={id} onClick={() => { addToRoute({ lat, lon, ident: id, name: id }); setAdded((a) => [...a, id]); }}
            className={`rounded-md px-2 py-1 font-mono text-xs font-semibold ${added.includes(id) ? "bg-good/20 text-good" : "bg-surface text-text"}`}>
            {added.includes(id) ? "✓ " : "+ "}{id}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Procedimientos codificados de una carta, con carga directa en la ruta. */
function ProcList({ procs, airport }: { procs: AipProc[]; airport: Airport | null }) {
  const [openIdx, setOpenIdx] = useState<number | null>(null);
  return (
    <ul className="space-y-1 px-2 pb-2">
      {procs.map((p, i) => (
        <li key={i} className="rounded-lg bg-surface">
          <button onClick={() => setOpenIdx(openIdx === i ? null : i)} aria-expanded={openIdx === i}
            className="flex w-full items-center gap-2 px-2.5 py-2 text-left">
            <span className="rounded bg-route/20 px-1.5 py-0.5 text-[10px] font-bold text-route">{p.type}</span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{procShortName(p)}</span>
            <span className="shrink-0 text-xs text-muted">{(p.missedFrom ?? p.points.length)} pts {openIdx === i ? "▴" : "▾"}</span>
          </button>
          {openIdx === i && <ProcDetail proc={p} airport={airport} />}
        </li>
      ))}
    </ul>
  );
}

function ProcDetail({ proc, airport }: { proc: AipProc; airport: Airport | null }) {
  const { route, replaceRoute } = useNav();
  const [done, setDone] = useState<string | null>(null);
  const main = proc.missedFrom != null ? proc.points.slice(0, proc.missedFrom) : proc.points;
  const missed = proc.missedFrom != null ? proc.points.slice(proc.missedFrom) : [];
  const load = (mode: "replace" | "append") => {
    const next = buildRoute(proc, airport, route, mode);
    replaceRoute(next);
    setDone(mode === "replace" ? `Ruta cargada: ${next.length} puntos` : `Añadido a tu ruta: ahora tiene ${next.length} puntos`);
  };
  return (
    <div className="border-t border-line px-2.5 pt-2 pb-2.5">
      <ol className="mb-2 space-y-0.5 font-mono text-xs">
        {proc.type === "SID" && airport && <li className="text-muted">{airport.ident} · despegue</li>}
        {main.map((x, j) => (
          <li key={j} className="flex gap-2">
            <span className="w-14 shrink-0 font-semibold">{x.id}</span>
            <span className="text-muted">{procNote(x) ?? ""}</span>
          </li>
        ))}
        {proc.type === "STAR" && airport && <li className="text-muted">{airport.ident} · llegada</li>}
      </ol>
      {missed.length > 0 && (
        <p className="mb-2 rounded-md bg-warn/10 px-2 py-1.5 text-xs text-warn">
          Frustrada (no se carga): {missed.map((x) => [x.id, procNote(x)].filter(Boolean).join(" ")).join(" → ")}
        </p>
      )}
      <div className="grid grid-cols-2 gap-1.5">
        <button onClick={() => load("replace")} className="rounded-lg bg-route px-2 py-2 text-xs font-semibold text-white">
          {route.length ? "Reemplazar ruta" : "Cargar en el mapa"}
        </button>
        <button onClick={() => load("append")} disabled={!route.length}
          className="rounded-lg bg-surface-3 px-2 py-2 text-xs font-semibold text-text disabled:opacity-40">Añadir a mi ruta</button>
      </div>
      {done && <p className="mt-1.5 text-xs text-good" role="status">{done} ✓</p>}
    </div>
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
