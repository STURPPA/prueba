"use client";

import { useMemo, useState } from "react";
import { nearest, searchAirports, toWaypoint, type Airport } from "@/lib/airports";
import { distanceNm, fmt3 } from "@/lib/geo";
import { showCourse } from "@/lib/magnetic";
import { useNav } from "./nav-provider";
import { useAirports } from "./use-airports";
import { Button, Sheet } from "./sheet";
import { IconSearch } from "./icons";
import { RouteEditor } from "./route-editor";

export { toWaypoint };

function AirportRow({ a, right, onClick }: { a: Airport; right?: React.ReactNode; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left active:bg-surface-3">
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
  const { fix, target, directTo } = useNav();
  const [q, setQ] = useState("");
  const { airports } = useAirports(q.trim().length >= 2);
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
      {q.trim().length < 2 && <p className="text-sm text-muted">Escribe el OACI o el nombre. Toca <b className="text-route">D→</b> para ir directo, o el nombre para ver la ficha.</p>}
      {q.length >= 2 && airports && results.length === 0 && <p className="text-sm text-muted">Sin resultados.</p>}
      {results.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
          {results.map((a) => (
            <AirportRow key={a.ident} a={a} onClick={() => onPick(a)}
              right={
                <span className="flex shrink-0 items-center gap-2">
                  {fix && <span className="font-mono text-xs text-muted">{distanceNm(fix, a).toFixed(0)} nm</span>}
                  <DirectButton onClick={() => { directTo(toWaypoint(a)); onClose(); }} />
                </span>
              } />
          ))}
        </ul>
      )}
    </Sheet>
  );
}

export function NearestPanel({ onClose, onPick }: { onClose: () => void; onPick: (a: Airport) => void }) {
  const { airports } = useAirports();
  const { fix, directTo, settings } = useNav();
  const list = useMemo(() => (airports && fix ? nearest(fix, 20) : []), [airports, fix]);
  return (
    <Sheet title="Aeródromos cercanos" onClose={onClose} tall>
      {!fix && <p className="text-sm text-muted">Esperando posición GPS. Activa la ubicación o usa el modo demo en Ajustes.</p>}
      {fix && !airports && <p className="text-sm text-muted">Cargando aeródromos…</p>}
      {list.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
          {list.map(({ airport: a, distNm, brg }) => (
            <AirportRow key={a.ident} a={a} onClick={() => onPick(a)}
              right={
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-right font-mono text-xs leading-tight">
                    <span className="block font-semibold">{distNm.toFixed(1)} nm</span>
                    <span className="block text-muted">{fmt3(showCourse(brg, fix!, settings.magnetic !== false))}{settings.magnetic !== false ? "°M" : "°T"}</span>
                  </span>
                  <DirectButton onClick={() => { directTo(toWaypoint(a)); onClose(); }} />
                </span>
              } />
          ))}
        </ul>
      )}
    </Sheet>
  );
}

/** Botón «D→» dentro de una fila: va directo sin abrir la ficha. */
function DirectButton({ onClick }: { onClick: () => void }) {
  return (
    <span role="button" tabIndex={0} aria-label="Direct-To"
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className="flex min-h-10 items-center rounded-lg bg-route px-3.5 text-sm font-bold text-on-route active:opacity-80">D→</span>
  );
}

export function RoutePanel({ onClose, onOpenAirport }: { onClose: () => void; onOpenAirport?: (ident: string, tab?: "clima" | "cartas") => void }) {
  return (
    <Sheet title="Ruta" onClose={onClose} tall>
      <RouteEditor onNavigate={onClose} onOpenAirport={onOpenAirport} />
    </Sheet>
  );
}
