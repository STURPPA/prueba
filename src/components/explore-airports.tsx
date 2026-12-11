"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { nearest, searchAirports, type Airport } from "@/lib/airports";
import { distanceNm } from "@/lib/geo";
import { useAirports } from "./use-airports";
import { useNav } from "./nav-provider";
import { SearchBox, toWaypoint } from "./panels";
import { AirportInfo, AirportTitle } from "./airport-details";
import { Button } from "./sheet";

export function ExploreAirports() {
  const { fix, directTo, addToRoute } = useNav();
  const router = useRouter();
  const [q, setQ] = useState("");
  const { airports, error } = useAirports(q.trim().length >= 2);
  const [open, setOpen] = useState<Airport | null>(null);

  const results = useMemo(() => {
    if (!airports) return [];
    if (q.trim().length >= 2) return searchAirports(airports, q, 50);
    return fix ? nearest(fix, 30).map((n) => n.airport) : [];
  }, [airports, q, fix]);

  if (open) {
    return (
      <div className="mx-auto max-w-2xl bg-surface p-4 [--tabs-top:4.5rem] md:my-4 md:rounded-2xl md:border md:border-line">
        <button onClick={() => setOpen(null)} className="mb-3 min-h-11 text-base font-semibold text-accent">‹ Volver a la lista</button>
        <AirportTitle a={open} />
        <div className="my-4 grid grid-cols-2 gap-2">
          <Button variant="route" onClick={() => { directTo(toWaypoint(open)); router.push("/"); }}>Direct-To</Button>
          <Button onClick={() => { addToRoute(toWaypoint(open)); router.push("/"); }}>Añadir a ruta</Button>
        </div>
        <AirportInfo a={open} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl p-4">
      <SearchBox value={q} onChange={setQ} />
      {error && <p className="text-sm text-bad">{error}</p>}
      {!airports && !error && <p className="text-sm text-muted">Cargando aeródromos…</p>}
      {airports && q.trim().length < 2 && (
        <h2 className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">
          {fix ? "Cerca de ti" : "Escribe al menos 2 letras para buscar"}
        </h2>
      )}
      {results.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
          {results.map((a) => (
            <li key={a.ident}>
              <button onClick={() => setOpen(a)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left active:bg-surface-3">
                <span className="w-[4.5rem] shrink-0 truncate font-mono text-sm font-bold whitespace-nowrap">{a.ident}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{a.name}</span>
                  <span className="block truncate text-xs text-muted">{[a.city, a.country].filter(Boolean).join(" · ")}</span>
                </span>
                {fix && <span className="font-mono text-xs text-muted">{distanceNm(fix, a).toFixed(0)} nm</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
