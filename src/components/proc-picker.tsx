"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { loadAipProcs, procNote, procShortName, type AipProc } from "@/lib/aip";
import { loadAirports, type Airport } from "@/lib/airports";
import { buildRoute, procPoints, stripProcs } from "@/lib/proc-route";
import { setProcPreview, type PreviewLine } from "@/lib/proc-preview";
import { useNav } from "./nav-provider";
import { Button } from "./sheet";
import { IconClose } from "./icons";

type Role = "dep" | "arr";
type Ask = { icao: string; role: Role };
const EVENT = "rumbo:proc-picker";

/** Abre el selector de procedimientos (desde el editor de ruta, para elegir o cambiar). */
export const openProcPicker = (icao: string, role: Role) => window.dispatchEvent(new CustomEvent<Ask>(EVENT, { detail: { icao, role } }));

const isIcao = (s?: string) => !!s && /^S[CH][A-Z]{2}$/.test(s);
const rwyOf = (p: AipProc) => /RWY\s*(\d{2}[LRC]?)/i.exec(p.name)?.[1]?.toUpperCase() ?? null;

/** Procedimientos codificados de un aeródromo (se descargan solo si la ruta toca uno chileno). */
export function useAerodromeProcs(icao: string | undefined) {
  const [all, setAll] = useState<Record<string, AipProc[]> | null>(null);
  const want = isIcao(icao);
  useEffect(() => {
    if (!want || all) return;
    let alive = true;
    loadAipProcs().then((p) => alive && setAll(p)).catch(() => {});
    return () => { alive = false; };
  }, [want, all]);
  return useMemo(() => {
    const list = (icao && all?.[icao]) || [];
    return { sid: list.filter((p) => p.type === "SID"), star: list.filter((p) => p.type === "STAR"), iac: list.filter((p) => p.type === "IAC") };
  }, [all, icao]);
}

/**
 * Pregunta por la SID al poner un aeródromo como salida de la ruta, y por la STAR y/o
 * aproximación al poner el destino. Solo si el aeródromo tiene procedimientos codificados.
 */
export function ProcedurePrompt() {
  const { route, replaceRoute } = useNav();
  const [ask, setAsk] = useState<Ask | null>(null);
  const first = route[0], last = route[route.length - 1];
  const dep = useAerodromeProcs(first?.ident);
  const arr = useAerodromeProcs(route.length > 1 ? last?.ident : undefined);
  const prev = useRef<{ first?: string; last?: string } | null>(null);
  const mountedAt = useRef(0);
  const dismissed = useRef(new Set<string>());

  useEffect(() => {
    mountedAt.current = Date.now();
    const onAsk = (e: Event) => setAsk((e as CustomEvent<Ask>).detail);
    window.addEventListener(EVENT, onAsk);
    return () => window.removeEventListener(EVENT, onAsk);
  }, []);

  // Detectar un aeródromo nuevo al inicio o al final de la ruta (no al abrir la app con una ruta guardada).
  // Queda como «pendiente» hasta que estén descargados los procedimientos de ese aeródromo.
  const pending = useRef<{ dep?: string; arr?: string }>({});
  useEffect(() => {
    const now = { first: first?.id, last: route.length > 1 ? last?.id : undefined };
    const before = prev.current;
    prev.current = now;
    if (before && Date.now() - mountedAt.current > 1500) {
      if (now.first && now.first !== before.first) pending.current.dep = now.first;
      if (now.last && now.last !== before.last) pending.current.arr = now.last;
    }
    const p = pending.current;
    if (p.dep && p.dep === first?.id) {
      if (!isIcao(first.ident) || first.proc || route.some((w) => w.proc === "SID") || dismissed.current.has(`dep:${first.id}`)) p.dep = undefined;
      else if (dep.sid.length) {
        p.dep = undefined;
        setAsk({ icao: first.ident!, role: "dep" }); // eslint-disable-line react-hooks/set-state-in-effect
        return;
      }
    } else p.dep = undefined;
    if (p.arr && route.length > 1 && p.arr === last?.id) {
      if (!isIcao(last.ident) || last.proc || route.some((w) => w.proc === "STAR" || w.proc === "IAC") || dismissed.current.has(`arr:${last.id}`)) p.arr = undefined;
      else if (arr.star.length || arr.iac.length) {
        p.arr = undefined;
        setAsk({ icao: last.ident!, role: "arr" });
      }
    } else p.arr = undefined;
  }, [route, first, last, dep.sid.length, arr.star.length, arr.iac.length]);

  if (!ask) return null;
  const close = () => {
    const key = ask.role === "dep" ? `dep:${first?.id}` : `arr:${last?.id}`;
    dismissed.current.add(key);
    setAsk(null);
  };
  return <PickerModal ask={ask} onClose={close} route={route} replaceRoute={replaceRoute} />;
}

function PickerModal({ ask, onClose, route, replaceRoute }: {
  ask: Ask; onClose: () => void; route: ReturnType<typeof useNav>["route"]; replaceRoute: ReturnType<typeof useNav>["replaceRoute"];
}) {
  const procs = useAerodromeProcs(ask.icao);
  const [airport, setAirport] = useState<Airport | null>(null);
  const [rwy, setRwy] = useState<string | null>(null);
  const [sid, setSid] = useState<AipProc | null>(null);
  const [star, setStar] = useState<AipProc | null>(null);
  const [iac, setIac] = useState<AipProc | null>(null);
  useEffect(() => {
    let alive = true;
    loadAirports().then((l) => alive && setAirport(l.find((a) => a.ident === ask.icao) ?? null)).catch(() => {});
    return () => { alive = false; };
  }, [ask.icao]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const pool = ask.role === "dep" ? procs.sid : [...procs.star, ...procs.iac];
  const runways = [...new Set(pool.map(rwyOf).filter(Boolean) as string[])].sort();
  const byRwy = (l: AipProc[]) => (rwy ? l.filter((p) => !rwyOf(p) || rwyOf(p) === rwy) : l);

  // Vista previa en el mapa: las opciones de la pista elegida y, destacada, la seleccionada.
  const shown = ask.role === "dep" ? byRwy(procs.sid) : [...byRwy(procs.star), ...byRwy(procs.iac)];
  const previewKey = `${ask.icao}|${ask.role}|${rwy}|${shown.length}|${[sid, star, iac].map((p) => (p ? pool.indexOf(p) : -1)).join(",")}|${airport ? 1 : 0}`;
  useEffect(() => {
    const apt = airport ? { lat: airport.lat, lon: airport.lon } : null;
    const lines: PreviewLine[] = shown.map((p) => {
      const pts = procPoints(p).map((w) => ({ lat: w.lat, lon: w.lon, ident: w.ident ?? w.name, note: w.note }));
      const withApt = apt && airport ? (p.type === "SID" ? [{ ...apt, ident: airport.ident }, ...pts] : p.type === "STAR" ? [...pts, { ...apt, ident: airport.ident }] : pts) : pts;
      return { name: procShortName(p), type: p.type, points: withApt, selected: p === sid || p === star || p === iac };
    });
    setProcPreview({ icao: ask.icao, airport: apt, lines });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewKey]);
  // Al elegir o cancelar, el mapa vuelve a la ruta.
  useEffect(() => () => setProcPreview(null), []);

  const apply = () => {
    let r = route.map(({ id: _id, ...w }) => w); // eslint-disable-line @typescript-eslint/no-unused-vars
    if (ask.role === "dep" && sid) r = buildRoute(sid, airport, stripProcs(r, ["SID"]), "append");
    if (ask.role === "arr") {
      r = stripProcs(r, ["STAR", "IAC"]);
      if (star) r = buildRoute(star, airport, r, "append");
      if (iac) r = buildRoute(iac, airport, r, "append");
    }
    replaceRoute(r);
    onClose();
  };
  const chosen = ask.role === "dep" ? !!sid : !!(star || iac);

  return (
    // Sin fondo oscuro: el mapa queda a la vista (y se puede mover) para comparar los procedimientos.
    <div className="pointer-events-none fixed inset-0 z-[55] flex items-end justify-center md:items-stretch md:justify-end md:p-3">
      <div className="pb-safe pointer-events-auto flex max-h-[50%] w-full flex-col rounded-t-2xl border border-line bg-surface shadow-2xl md:max-h-none md:w-[380px] md:rounded-2xl"
        role="dialog" aria-label={ask.role === "dep" ? `Elegir SID de ${ask.icao}` : `Elegir llegada a ${ask.icao}`}>
        <div className="flex shrink-0 items-start gap-3 px-4 pt-4 pb-2">
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">{ask.role === "dep" ? `Salida de ${ask.icao}: elige una SID` : `Llegada a ${ask.icao}: STAR y aproximación`}</h2>
            <p className="text-xs text-muted">{airport?.name ?? ""} · Toca una opción para verla en el mapa y compárala con las demás antes de cargarla.</p>
          </div>
          <button onClick={onClose} className="rounded-full bg-surface-2 p-2 text-muted" aria-label="Cerrar"><IconClose width={18} height={18} /></button>
        </div>
        {runways.length > 1 && (
          <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2">
            <Chip on={!rwy} onClick={() => setRwy(null)}>Todas las pistas</Chip>
            {runways.map((r) => <Chip key={r} on={rwy === r} onClick={() => setRwy(r)}>RWY {r}</Chip>)}
          </div>
        )}
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 pb-3">
          {ask.role === "dep" ? (
            <ProcList list={byRwy(procs.sid)} value={sid} onChange={setSid} />
          ) : (
            <>
              {procs.star.length > 0 && <ProcList title="Llegada (STAR)" list={byRwy(procs.star)} value={star} onChange={setStar} none />}
              {procs.iac.length > 0 && <ProcList title="Aproximación (IAC)" list={byRwy(procs.iac)} value={iac} onChange={setIac} none />}
            </>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 border-t border-line px-4 py-3">
          <Button variant="ghost" onClick={onClose}>Omitir</Button>
          <Button variant="route" onClick={apply} disabled={!chosen}>{ask.role === "dep" ? "Cargar SID" : "Cargar llegada"}</Button>
        </div>
      </div>
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${on ? "bg-accent text-bg" : "bg-surface-2 text-muted"}`}>{children}</button>
  );
}

function ProcList({ title, list, value, onChange, none }: {
  title?: string; list: AipProc[]; value: AipProc | null; onChange: (p: AipProc | null) => void; none?: boolean;
}) {
  return (
    <section>
      {title && <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">{title}</h3>}
      <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface-2">
        {none && (
          <li>
            <button onClick={() => onChange(null)} className={`flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm ${!value ? "bg-route/15" : ""}`}>
              <Radio on={!value} /> <span className="text-muted">Ninguna</span>
            </button>
          </li>
        )}
        {list.map((p, i) => {
          const pts = p.missedFrom != null ? p.points.slice(0, p.missedFrom) : p.points;
          const on = value === p;
          return (
            <li key={`${p.name}-${i}`}>
              <button onClick={() => onChange(on && none ? null : p)} className={`flex w-full items-start gap-2 px-3 py-2.5 text-left ${on ? "bg-route/15" : ""}`}>
                <Radio on={on} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{procShortName(p)}</span>
                  <span className="block truncate font-mono text-[11px] text-muted">
                    {pts.map((x) => x.id).join(" → ")}
                  </span>
                  {on && pts.some((x) => procNote(x)) && (
                    <span className="mt-1 block font-mono text-[11px] text-warn">
                      {pts.filter((x) => procNote(x)).slice(0, 4).map((x) => `${x.id} ${procNote(x)}`).join(" · ")}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Radio({ on }: { on: boolean }) {
  return <span className={`mt-0.5 inline-block size-4 shrink-0 rounded-full border-2 ${on ? "border-route bg-route" : "border-muted"}`} />;
}
