"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Button, Sheet } from "./sheet";
import { IconTrash } from "./icons";
import { useNav, type MapStyleId } from "./nav-provider";
import { MAP_STYLES } from "@/lib/map-styles";
import {
  appEstimate, chartsEstimate, deletePack, downloadApp, downloadCharts, downloadMap, formatBytes, listPacks,
  mapEstimate, MAX_TILES, onPacksChanged, storageInfo, type Bounds, type MapArea, type OfflinePack, type Progress,
} from "@/lib/offline";

// ---------- Estado de conexión ----------

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => { window.removeEventListener("online", cb); window.removeEventListener("offline", cb); };
}
export function useOnline() {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

const EMPTY: OfflinePack[] = [];
let packsSnapshot: OfflinePack[] = EMPTY;
let packsRaw = "";
function getPacks() {
  const raw = typeof localStorage === "undefined" ? "" : localStorage.getItem("rumbo.offline") ?? "";
  if (raw !== packsRaw) { packsRaw = raw; packsSnapshot = listPacks(); }
  return packsSnapshot;
}
export function useOfflinePacks() {
  return useSyncExternalStore(onPacksChanged, getPacks, () => EMPTY);
}

// ---------- Panel ----------

type Task = { label: string; progress: Progress | null; abort: AbortController };
const ZOOMS = [
  { z: 10, label: "Básico" },
  { z: 11, label: "Medio" },
  { z: 12, label: "Detallado" },
  { z: 13, label: "Máximo" },
];

export function OfflinePanel({ onClose, getBounds }: { onClose: () => void; getBounds?: () => Bounds | null }) {
  const { route, target, fix, settings } = useNav();
  const online = useOnline();
  const packs = useOfflinePacks();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [storage, setStorage] = useState<Awaited<ReturnType<typeof storageInfo>>>(null);

  // Área del mapa: la ruta (o el destino), o lo que se ve en pantalla.
  const routePts = useMemo(() => {
    if (route.length) return route;
    if (target) return fix ? [fix, target] : [target];
    return [];
  }, [route, target, fix]);
  const [areaKind, setAreaKind] = useState<"route" | "bounds">(routePts.length ? "route" : "bounds");
  const [bounds] = useState<Bounds | null>(() => getBounds?.() ?? null);
  const [bufferNm, setBufferNm] = useState(10);
  const [style, setStyle] = useState<MapStyleId>(settings.mapStyle);
  const [maxZ, setMaxZ] = useState(12);
  const [terrain, setTerrain] = useState(true);

  const area: MapArea | null = areaKind === "route"
    ? (routePts.length ? { kind: "route", points: routePts, bufferNm } : null)
    : (bounds ? { kind: "bounds", bounds } : null);
  const est = area ? mapEstimate(area, style, maxZ, terrain) : null;

  const routeIcaos = useMemo(
    () => [...new Set(routePts.map((w) => ("ident" in w ? w.ident : undefined)).filter((i): i is string => !!i && /^[A-Z]{4}$/.test(i)))],
    [routePts],
  );
  const [appMB, setAppMB] = useState<number | null>(null);
  const [routeCharts, setRouteCharts] = useState<{ icaos: string[]; bytes: number } | null>(null);
  const [allCharts, setAllCharts] = useState<{ icaos: string[]; bytes: number } | null>(null);
  useEffect(() => {
    appEstimate().then(setAppMB).catch(() => {});
    chartsEstimate("all").then(setAllCharts).catch(() => {});
  }, []);
  useEffect(() => { chartsEstimate(routeIcaos).then(setRouteCharts).catch(() => {}); }, [routeIcaos]);
  useEffect(() => { storageInfo().then(setStorage); }, [packs]);

  const running = useRef(false);
  async function run(steps: { label: string; fn: (s: AbortSignal, p: (x: Progress) => void) => Promise<OfflinePack> }[]) {
    if (running.current) return;
    running.current = true;
    setError(null);
    setDone(null);
    const abort = new AbortController();
    const results: OfflinePack[] = [];
    try {
      for (const [i, step] of steps.entries()) {
        setTask({ label: steps.length > 1 ? `${step.label} (${i + 1} de ${steps.length})` : step.label, progress: null, abort });
        results.push(await step.fn(abort.signal, (progress) => setTask((t) => t && { ...t, progress })));
      }
      const failed = results.reduce((s, r) => s + r.failed, 0);
      const bytes = results.reduce((s, r) => s + r.bytes, 0);
      setDone(`Listo: ${formatBytes(bytes)} guardados en el teléfono.${failed ? ` ${failed} archivos no se pudieron bajar; vuelve a intentarlo con mejor señal.` : ""}`);
    } catch (e) {
      setError(abort.signal.aborted ? "Descarga cancelada." : e instanceof Error ? e.message : "No se pudo descargar. Revisa la conexión.");
    } finally {
      running.current = false;
      setTask(null);
    }
  }

  const mapLabel = () => {
    if (areaKind === "bounds") return "Zona del mapa";
    const ids = routePts.map((w) => ("ident" in w && w.ident) || ("name" in w ? w.name : "")).filter(Boolean);
    return ids.length > 1 ? `Ruta ${ids[0]} → ${ids[ids.length - 1]}` : `Alrededor de ${ids[0] ?? "destino"}`;
  };
  const mapStep = (a: MapArea) => ({
    label: "mapa", fn: (s: AbortSignal, p: (x: Progress) => void) => downloadMap({ area: a, style, maxZ, terrain, label: mapLabel(), airports: routePts.filter((w) => "ident" in w && !!w.ident && /^[A-Z]{4}$/.test(w.ident) && !("proc" in w && w.proc)) }, s, p),
  });
  const appStep = { label: "app y datos", fn: downloadApp };
  const chartsStep = (icaos: string[] | "all") => ({ label: "cartas", fn: (s: AbortSignal, p: (x: Progress) => void) => downloadCharts(icaos, s, p) });

  const routeArea: MapArea | null = routePts.length ? { kind: "route", points: routePts, bufferNm } : null;
  const routeEst = routeArea ? mapEstimate(routeArea, style, maxZ, terrain) : null;
  const tooMany = !!est && est.tiles > MAX_TILES;

  const downloaded = (
    <section className="space-y-2">
      <p className="font-semibold">Descargado en este teléfono</p>
      {packs.length === 0 ? (
        <p className="text-muted">Nada todavía. Sin descargas, sin señal solo se ven las pantallas que ya abriste.</p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
          {[...packs].sort((a, b) => b.date - a.date).map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.label} <span className="font-normal text-muted">· {formatBytes(p.bytes)}</span></p>
                {p.detail && <p className="truncate text-xs text-muted">{p.detail}</p>}
                <p className="text-xs text-muted">
                  {new Date(p.date).toLocaleDateString("es-CL", { day: "numeric", month: "short" })}
                  {p.failed ? <span className="text-warn"> · faltaron {p.failed} archivos</span> : null}
                </p>
              </div>
              <button aria-label={`Borrar ${p.label}`} disabled={!!task} onClick={() => deletePack(p.id)}
                className="rounded-full p-2 text-muted active:bg-surface-3 disabled:opacity-40">
                <IconTrash width={18} height={18} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <Sheet title="Sin conexión" onClose={onClose} tall>
      <div className="space-y-4 text-sm">
        <div className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 ${online ? "bg-good/10" : "bg-warn/15"}`}>
          <span className="flex items-center gap-2 font-medium">
            <span className={`size-2.5 rounded-full ${online ? "bg-good" : "bg-warn"}`} />
            {online ? "Con señal" : "Sin señal: usando lo descargado"}
          </span>
          {storage && <span className="text-xs text-muted">Usado: {formatBytes(storage.usage)}</span>}
        </div>

        {!online && downloaded}

        {task ? (
          <div className="space-y-2 rounded-xl bg-surface-2 p-3">
            <p className="font-semibold">Descargando {task.label}…</p>
            <div className="h-2 overflow-hidden rounded-full bg-surface-3">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${task.progress?.total ? (100 * task.progress.done) / task.progress.total : 2}%` }} />
            </div>
            <p className="text-xs text-muted">
              {task.progress ? `${task.progress.done} de ${task.progress.total} archivos · ${formatBytes(task.progress.bytes)}` : "Preparando…"}
            </p>
            <Button variant="danger" className="w-full" onClick={() => task.abort.abort()}>Cancelar</Button>
          </div>
        ) : (
          <>
            {error && <p className="rounded-xl bg-bad/10 px-3 py-2 text-bad">{error}</p>}
            {done && <p className="rounded-xl bg-good/10 px-3 py-2 text-good">{done}</p>}

            {routeArea && (
              <section className="space-y-2 rounded-xl border border-route/40 bg-route/10 p-3">
                <p className="font-semibold">Preparar el vuelo</p>
                <p className="text-muted">
                  Baja todo lo de la ruta: la app y los datos, {routeCharts?.icaos.length ? `las cartas de ${routeCharts.icaos.join(", ")}, ` : ""}
                  y el mapa del corredor (±{bufferNm} NM) con relieve.
                </p>
                <Button variant="route" className="w-full" disabled={!online}
                  onClick={() => run([appStep, ...(routeCharts?.icaos.length ? [chartsStep(routeCharts.icaos)] : []), mapStep(routeArea)])}>
                  Descargar para la ruta · ≈ {formatBytes((appMB ?? 0) + (routeCharts?.bytes ?? 0) + (routeEst?.bytes ?? 0))}
                </Button>
              </section>
            )}

            <section className="space-y-3 rounded-xl bg-surface-2 p-3">
              <p className="font-semibold">Mapa de fondo</p>
              <Chips value={areaKind} onChange={setAreaKind}
                options={[
                  ...(routePts.length ? [{ v: "route" as const, label: route.length > 1 ? "Corredor de la ruta" : "Alrededor del destino" }] : []),
                  ...(bounds ? [{ v: "bounds" as const, label: "Lo que se ve en el mapa" }] : []),
                ]} />
              {areaKind === "route" && (
                <Chips value={bufferNm} onChange={setBufferNm} options={[5, 10, 20, 40].map((n) => ({ v: n, label: `±${n} NM` }))} />
              )}
              <Chips value={style} onChange={setStyle}
                options={(Object.keys(MAP_STYLES) as MapStyleId[]).map((id) => ({ v: id, label: MAP_STYLES[id].label }))} />
              <Chips value={maxZ} onChange={setMaxZ} options={ZOOMS.map((z) => ({ v: z.z, label: z.label }))} />
              <label className="flex items-center justify-between gap-3">
                <span>Relieve y vista 3D</span>
                <input type="checkbox" className="size-5 accent-[var(--color-accent)]" checked={terrain} onChange={(e) => setTerrain(e.target.checked)} />
              </label>
              {!area && <p className="text-muted">Arma una ruta o abre este panel desde el mapa para elegir la zona.</p>}
              {est && (
                <p className={tooMany ? "text-bad" : "text-muted"}>
                  ≈ {est.tiles.toLocaleString("es-CL")} teselas · {formatBytes(est.bytes)}
                  {tooMany && ` · demasiado: el máximo es ${MAX_TILES.toLocaleString("es-CL")}. Baja el detalle o achica la zona.`}
                </p>
              )}
              <Button className="w-full" disabled={!online || !area || tooMany} onClick={() => area && run([mapStep(area)])}>
                Descargar mapa
              </Button>
            </section>

            <section className="space-y-2 rounded-xl bg-surface-2 p-3">
              <p className="font-semibold">Cartas AIP (VAC, SID, STAR, IAC…)</p>
              <div className="grid grid-cols-2 gap-2">
                <Button disabled={!online || !routeCharts?.icaos.length} onClick={() => routeCharts && run([chartsStep(routeCharts.icaos)])}>
                  <span className="text-center">De la ruta<span className="block text-xs font-normal text-muted">
                    {routeCharts?.icaos.length ? `${routeCharts.icaos.join(", ")} · ${formatBytes(routeCharts.bytes)}` : "Sin aeródromos con cartas"}
                  </span></span>
                </Button>
                <Button disabled={!online || !allCharts} onClick={() => run([chartsStep("all")])}>
                  <span className="text-center">Todas<span className="block text-xs font-normal text-muted">
                    {allCharts ? `${allCharts.icaos.length} aeródromos · ${formatBytes(allCharts.bytes)}` : "…"}
                  </span></span>
                </Button>
              </div>
            </section>

            <section className="space-y-2 rounded-xl bg-surface-2 p-3">
              <p className="font-semibold">App y datos</p>
              <p className="text-muted">Pantallas de la app, aeródromos de todo el mundo, zonas, procedimientos, puntos y las cartas que se ponen sobre el mapa.</p>
              <Button className="w-full" disabled={!online} onClick={() => run([appStep])}>
                {packs.some((p) => p.id === "app") ? "Actualizar" : "Descargar"}{appMB ? ` · ≈ ${formatBytes(appMB)}` : ""}
              </Button>
            </section>
          </>
        )}

        {online && downloaded}

        <p className="text-xs text-muted">
          METAR, TAF, NOTAM, viento en ruta y Windy necesitan internet; sin señal se muestra la última consulta guardada.
          El GPS del teléfono funciona sin datos móviles. Abre la app al menos una vez con señal después de cada actualización.
        </p>
      </div>
    </Sheet>
  );
}

function Chips<T extends string | number>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={String(o.v)} onClick={() => onChange(o.v)}
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${value === o.v ? "bg-accent text-bg" : "bg-surface-3 text-muted"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
