"use client";

import { useMemo, useState } from "react";
import { nearest, searchAirports, type Airport } from "@/lib/airports";
import { distanceNm, fmt3, formatEte } from "@/lib/geo";
import { useNav } from "./nav-provider";
import { useAirports } from "./use-airports";
import { Button, Sheet } from "./sheet";
import { IconDown, IconSearch, IconTrash, IconUp } from "./icons";

export const toWaypoint = (a: Airport) => ({ lat: a.lat, lon: a.lon, name: a.name, ident: a.ident });

function AirportRow({ a, right, onClick }: { a: Airport; right?: React.ReactNode; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex w-full items-center gap-3 px-3 py-2.5 text-left active:bg-surface-3">
        <span className="w-[4.5rem] shrink-0 truncate font-mono text-sm font-bold whitespace-nowrap">{a.ident}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{a.name}</span>
          <span className="block truncate text-xs text-muted">{[a.city, a.country].filter(Boolean).join(" · ")}</span>
        </span>
        {right}
      </button>
    </li>
  );
}

export function SearchBox({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="mb-3 flex items-center gap-2 rounded-xl bg-surface-2 px-3 py-2.5">
      <IconSearch width={18} height={18} className="text-muted" />
      <input autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)}
        placeholder="OACI, nombre o ciudad" className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted" />
    </label>
  );
}

export function DirectToPanel({ onClose, onPick }: { onClose: () => void; onPick: (a: Airport) => void }) {
  const { airports } = useAirports();
  const { fix, target, directTo } = useNav();
  const [q, setQ] = useState("");
  const results = useMemo(() => (airports ? searchAirports(airports, q) : []), [airports, q]);
  return (
    <Sheet title="Direct-To" onClose={onClose} tall>
      <SearchBox value={q} onChange={setQ} autoFocus />
      {target && (
        <Button variant="danger" className="mb-3 w-full" onClick={() => { directTo(null); onClose(); }}>
          Cancelar Direct-To a {target.ident ?? target.name}
        </Button>
      )}
      {!airports && <p className="text-sm text-muted">Cargando aeródromos…</p>}
      {q.length >= 2 && airports && results.length === 0 && <p className="text-sm text-muted">Sin resultados.</p>}
      {results.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
          {results.map((a) => (
            <AirportRow key={a.ident} a={a} onClick={() => onPick(a)}
              right={fix && <span className="font-mono text-xs text-muted">{distanceNm(fix, a).toFixed(0)} nm</span>} />
          ))}
        </ul>
      )}
    </Sheet>
  );
}

export function NearestPanel({ onClose, onPick }: { onClose: () => void; onPick: (a: Airport) => void }) {
  const { airports } = useAirports();
  const { fix, directTo } = useNav();
  const list = useMemo(() => (airports && fix ? nearest(fix, 20) : []), [airports, fix]);
  return (
    <Sheet title="Aeródromos cercanos" onClose={onClose} tall>
      {!fix && <p className="text-sm text-muted">Esperando posición GPS. Activa la ubicación o usa el modo demo en Perfil.</p>}
      {fix && !airports && <p className="text-sm text-muted">Cargando aeródromos…</p>}
      {list.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
          {list.map(({ airport: a, distNm, brg }) => (
            <AirportRow key={a.ident} a={a} onClick={() => onPick(a)}
              right={
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-right font-mono text-xs leading-tight">
                    <span className="block font-semibold">{distNm.toFixed(1)} nm</span>
                    <span className="block text-muted">{fmt3(brg)}°</span>
                  </span>
                  <span role="button" tabIndex={0}
                    onClick={(e) => { e.stopPropagation(); directTo(toWaypoint(a)); onClose(); }}
                    className="rounded-lg bg-route px-2.5 py-1.5 text-xs font-bold text-white">D→</span>
                </span>
              } />
          ))}
        </ul>
      )}
    </Sheet>
  );
}

export function RoutePanel({ onClose }: { onClose: () => void }) {
  const { route, fix, target, removeFromRoute, moveInRoute, clearRoute, activateRoute, directTo } = useNav();
  const legs = route.map((w, i) => (i === 0 ? null : { dist: distanceNm(route[i - 1], w) }));
  const total = legs.reduce((s, l) => s + (l?.dist ?? 0), 0);
  const activeIdx = target ? route.findIndex((w) => w.id === target.id) : -1;
  return (
    <Sheet title="Ruta" onClose={onClose} tall>
      {route.length === 0 ? (
        <p className="text-sm text-muted">
          Toca el mapa o un aeródromo y elige «Añadir a ruta» para construir tu ruta.
        </p>
      ) : (
        <>
          <div className="mb-3 flex items-center justify-between text-sm">
            <span className="text-muted">{route.length} puntos</span>
            <span className="font-mono font-semibold">{total.toFixed(1)} nm · {formatEte(total, fix?.gsKt ?? null)}</span>
          </div>
          <ol className="mb-3 divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
            {route.map((w, i) => (
              <li key={w.id} className={`flex items-center gap-2 px-3 py-2 ${i === activeIdx ? "bg-route/15" : ""}`}>
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-route text-xs font-bold text-white">{i + 1}</span>
                <button className="min-w-0 flex-1 text-left" onClick={() => { activateRoute(i); onClose(); }}>
                  <span className="block truncate font-mono text-sm font-semibold">{w.ident ?? w.name}</span>
                  {legs[i] && <span className="block text-xs text-muted">+{legs[i]!.dist.toFixed(1)} nm</span>}
                </button>
                <button className="p-1.5 text-muted disabled:opacity-30" disabled={i === 0} onClick={() => moveInRoute(w.id, -1)} aria-label="Subir"><IconUp width={18} height={18} /></button>
                <button className="p-1.5 text-muted disabled:opacity-30" disabled={i === route.length - 1} onClick={() => moveInRoute(w.id, 1)} aria-label="Bajar"><IconDown width={18} height={18} /></button>
                <button className="p-1.5 text-bad" onClick={() => removeFromRoute(w.id)} aria-label="Quitar"><IconTrash width={18} height={18} /></button>
              </li>
            ))}
          </ol>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" onClick={() => { activateRoute(activeIdx > 0 ? activeIdx : 0); onClose(); }}>
              {activeIdx >= 0 ? "Seguir ruta" : "Navegar ruta"}
            </Button>
            <Button variant="danger" onClick={() => { if (activeIdx >= 0) directTo(null); clearRoute(); }}>Borrar ruta</Button>
          </div>
          <p className="mt-3 text-xs text-muted">Al llegar a 1 nm de un punto, el destino pasa al siguiente.</p>
        </>
      )}
    </Sheet>
  );
}
