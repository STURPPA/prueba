"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { searchAirports, toWaypoint } from "@/lib/airports";
import { bearingDeg, distanceNm, fmt3 } from "@/lib/geo";
import { routeShareUrl } from "@/lib/route-share";
import { loadAipPoints, searchAipPoints, type AipPoint } from "@/lib/aip";
import { useNav } from "./nav-provider";
import { useAirports } from "./use-airports";
import { useRouteZones } from "./overlays-provider";
import { Button } from "./sheet";
import { IconClose, IconDown, IconSearch, IconTrash, IconUp } from "./icons";

const fmtTime = (hours: number) => {
  const m = Math.round(hours * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

/** Editor de ruta: buscar y añadir puntos, tabla de tramos y compartir al celular. */
export function RouteEditor({ onNavigate }: { onNavigate?: () => void }) {
  const { route, target, settings, updateSettings, addToRoute, removeFromRoute, moveInRoute, clearRoute, replaceRoute, activateRoute, directTo } = useNav();
  const [q, setQ] = useState("");
  const { airports } = useAirports(q.trim().length >= 2);
  const [sharing, setSharing] = useState(false);
  const results = useMemo(() => (airports ? searchAirports(airports, q, 8) : []), [airports, q]);
  const [aipPts, setAipPts] = useState<AipPoint[]>([]);
  const searching = q.trim().length >= 2;
  // Los puntos del AIP se descargan recién cuando se empieza a escribir.
  useEffect(() => { if (searching) loadAipPoints().then(setAipPts).catch(() => {}); }, [searching]);
  const fixes = useMemo(() => searchAipPoints(aipPts, q, 6), [aipPts, q]);
  const tas = settings.plannedTas || 100;

  const legs = route.map((w, i) => {
    if (i === 0) return null;
    const prev = route[i - 1];
    return { dist: distanceNm(prev, w), course: bearingDeg(prev, w) };
  });
  const total = legs.reduce((s, l) => s + (l?.dist ?? 0), 0);
  const activeIdx = target ? route.findIndex((w) => w.id === target.id) : -1;

  return (
    <div className="space-y-3">
      <div className="relative">
        <label className="flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5">
          <IconSearch width={18} height={18} className="text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Añadir aeródromo o punto AIP (OACI, nombre, fijo)"
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted md:text-sm" />
        </label>
        {results.length + fixes.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-surface-2 shadow-2xl">
            {fixes.map(([name, lat, lon]) => (
              <li key={`fix-${name}-${lat}`}>
                <button onClick={() => { addToRoute({ lat, lon, name, ident: name }); setQ(""); }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-3 active:bg-surface-3">
                  <span className="w-16 shrink-0 font-mono text-sm font-bold">{name}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-muted">Punto significativo AIP</span>
                  <span className="text-xs text-muted">▲</span>
                </button>
              </li>
            ))}
            {results.map((a) => (
              <li key={a.ident}>
                <button onClick={() => { addToRoute(toWaypoint(a)); setQ(""); }}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-3 active:bg-surface-3">
                  <span className="w-16 shrink-0 font-mono text-sm font-bold">{a.ident}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{a.name}</span>
                  <span className="text-xs text-muted">{a.country}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {route.length === 0 ? (
        <p className="text-sm text-muted">Busca aeródromos arriba o toca el mapa y elige «Añadir a ruta».</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Total label="Distancia" value={`${total.toFixed(1)} nm`} />
            <Total label={`Tiempo a ${tas} kt`} value={fmtTime(total / tas)} />
            <label className="rounded-xl bg-surface-2 px-2 py-1.5">
              <span className="block text-[10px] tracking-wider text-muted uppercase">TAS (kt)</span>
              <input type="number" min={30} max={400} value={tas}
                onChange={(e) => updateSettings({ plannedTas: Math.max(1, Number(e.target.value) || 0) })}
                className="w-full bg-transparent text-center font-mono font-semibold outline-none" />
            </label>
          </div>

          <ol className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
            {route.map((w, i) => (
              <li key={w.id}>
                {legs[i] && (
                  <div className="flex items-center gap-3 bg-surface/60 px-3 py-1 pl-12 font-mono text-xs text-muted">
                    <span>↓ {fmt3(legs[i]!.course)}°T</span>
                    <span>{legs[i]!.dist.toFixed(1)} nm</span>
                    <span>{fmtTime(legs[i]!.dist / tas)}</span>
                  </div>
                )}
                <div className={`flex items-center gap-2 px-3 py-2 ${i === activeIdx ? "bg-route/15" : ""}`}>
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-route text-xs font-bold text-white">{i + 1}</span>
                  <button className="min-w-0 flex-1 text-left" onClick={() => { activateRoute(i); onNavigate?.(); }} title="Navegar desde aquí">
                    <span className="block truncate font-mono text-sm font-semibold">{w.ident ?? w.name}</span>
                    {w.ident && w.name !== w.ident && <span className="block truncate text-xs text-muted">{w.name}</span>}
                    {w.note && <span className="block truncate font-mono text-xs text-warn">{w.note}</span>}
                  </button>
                  <button className="p-1.5 text-muted disabled:opacity-30" disabled={i === 0} onClick={() => moveInRoute(w.id, -1)} aria-label="Subir"><IconUp width={18} height={18} /></button>
                  <button className="p-1.5 text-muted disabled:opacity-30" disabled={i === route.length - 1} onClick={() => moveInRoute(w.id, 1)} aria-label="Bajar"><IconDown width={18} height={18} /></button>
                  <button className="p-1.5 text-bad" onClick={() => removeFromRoute(w.id)} aria-label="Quitar"><IconTrash width={18} height={18} /></button>
                </div>
              </li>
            ))}
          </ol>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => { activateRoute(activeIdx > 0 ? activeIdx : 0); onNavigate?.(); }}>
              {activeIdx >= 0 ? "Seguir ruta" : "Navegar ruta"}
            </Button>
            <Button onClick={() => setSharing(true)}>Enviar al celular</Button>
            <Button variant="ghost" onClick={() => replaceRoute([...route].reverse())}>Invertir ruta</Button>
            <Button variant="danger" onClick={() => { if (activeIdx >= 0) directTo(null); clearRoute(); }}>Borrar ruta</Button>
          </div>
          <RouteZonesList />
          <p className="text-xs text-muted">Rumbos verdaderos (°T), sin viento. Al navegar, al llegar a 1 nm de un punto pasa al siguiente.</p>
        </>
      )}
      {sharing && <ShareRoute onClose={() => setSharing(false)} />}
    </div>
  );
}

/** Zonas de las capas KML que cruza la ruta o el Direct-To. */
function RouteZonesList() {
  const all = useRouteZones();
  const { settings, updateSettings } = useNav();
  // Una zona dibujada en varias partes (MultiGeometry) se lista una sola vez.
  const zones = all.filter((z, i) => all.findIndex((y) => y.overlayId === z.overlayId && y.props.name === z.props.name && y.props.folder === z.props.folder) === i);
  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">Zonas en la ruta ({zones.length})</h3>
        <button onClick={() => updateSettings({ zoneMode: settings.zoneMode === "todas" ? "ruta" : "todas" })}
          className="rounded-lg bg-surface-3 px-2 py-1 text-xs font-semibold text-accent">
          {settings.zoneMode === "todas" ? "Mostrar solo estas" : "Mostrar todas"}
        </button>
      </div>
      {zones.length === 0 ? (
        <p className="text-sm text-muted">La ruta no cruza ninguna zona de las capas activas.</p>
      ) : (
        <ul className="space-y-1.5">
          {zones.map((z) => (
            <li key={`${z.overlayId}:${z.fid}`} className="flex items-start gap-2 text-sm">
              <span className="mt-1.5 inline-block size-2.5 shrink-0 rounded-sm" style={{ background: z.props.fill || z.props.stroke }} />
              <span className="min-w-0">
                <span className="font-semibold">{z.props.name || "Sin nombre"}</span>
                <span className="text-muted"> · {z.props.folder}</span>
                {z.props.desc && z.props.desc !== z.props.name && (
                  <span className="block truncate text-xs text-muted">{z.props.desc.split("\n").join(" · ")}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-2 py-1.5">
      <div className="text-[10px] tracking-wider text-muted uppercase">{label}</div>
      <div className="font-mono font-semibold">{value}</div>
    </div>
  );
}

/** Enlace y código QR con la ruta codificada, para abrirla en el teléfono. */
function ShareRoute({ onClose }: { onClose: () => void }) {
  const { route } = useNav();
  const url = useMemo(() => routeShareUrl(route), [route]);
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 280, color: { dark: "#0a0e13", light: "#ffffff" } }).then(setQr).catch(() => setQr(null));
  }, [url]);
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Enviar ruta al celular</h2>
          <button onClick={onClose} className="rounded-full bg-surface-2 p-2 text-muted" aria-label="Cerrar"><IconClose width={18} height={18} /></button>
        </div>
        <p className="mb-3 text-sm text-muted">Escanea el código con la cámara del teléfono. La ruta se abre en Rumbo y queda guardada allí, también sin conexión.</p>
        <div className="mb-3 flex justify-center rounded-xl bg-white p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR generado como data URL */}
          {qr ? <img src={qr} alt="Código QR de la ruta" width={240} height={240} /> : <div className="size-60" />}
        </div>
        <div className="mb-3 truncate rounded-lg bg-surface-2 px-3 py-2 font-mono text-xs text-muted">{url}</div>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}>{copied ? "Copiado ✓" : "Copiar enlace"}</Button>
          {canShare ? (
            <Button variant="route" onClick={() => navigator.share({ title: "Ruta Rumbo", url }).catch(() => {})}>Compartir…</Button>
          ) : (
            <Button variant="route" onClick={onClose}>Listo</Button>
          )}
        </div>
      </div>
    </div>
  );
}
