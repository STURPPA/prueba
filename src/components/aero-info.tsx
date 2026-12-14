"use client";

import { useCallback, useEffect, useState } from "react";
import type { AeroData } from "@/app/api/aero/[icao]/route";
import { decodeMetar, formatTaf, type FlightCat } from "@/lib/metar";
import { loadJSON, saveJSON } from "@/lib/storage";
import { notamWhen, type NotamWhen } from "@/lib/notam-when";

const CAT_STYLE: Record<FlightCat, string> = {
  VFR: "bg-good/20 text-good",
  MVFR: "bg-accent/20 text-accent",
  IFR: "bg-bad/20 text-bad",
  LIFR: "bg-route/25 text-route",
};

const ago = (iso: string | null, now: number) => {
  if (!iso) return "";
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (!Number.isFinite(m)) return "";
  return m < 1 ? "recién" : m < 60 ? `hace ${m} min` : m < 48 * 60 ? `hace ${Math.floor(m / 60)} h ${m % 60} min` : `hace ${Math.floor(m / 1440)} días`;
};

const fmtUtc = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}Z` : "");

export type AeroState = { data: AeroData | null; state: "loading" | "ok" | "offline"; now: number; load: () => void };

/** METAR, TAF y NOTAM en vivo de un aeródromo, con la última consulta guardada para usar sin conexión. null = no consultar. */
export function useAero(icao: string | null, lat?: number, lon?: number): AeroState {
  const key = `rumbo.aero.${icao}`;
  const [data, setData] = useState<AeroData | null>(null);
  const [state, setState] = useState<"loading" | "ok" | "offline">("loading");
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    if (!icao) return;
    setState("loading");
    try {
      const q = lat != null && lon != null ? `?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}` : "";
      const r = await fetch(`/api/aero/${icao}${q}`, { cache: "no-store" });
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as AeroData;
      setData(d);
      setState("ok");
      if (!d.errors.length || d.metar || d.notams) saveJSON(key, d);
    } catch {
      setState("offline");
    }
    setNow(Date.now());
  }, [icao, key, lat, lon]);

  useEffect(() => {
    if (!icao) return;
    setData(loadJSON<AeroData | null>(key, null)); // eslint-disable-line react-hooks/set-state-in-effect
    setNow(Date.now());
    load();
  }, [icao, key, load]);

  return { data, state, now, load };
}

/** Categoría de vuelo (VFR, MVFR, IFR, LIFR) del último METAR, si hay. */
export function flightCatOf(data: AeroData | null): FlightCat | null {
  if (!data?.metar?.raw) return null;
  return (data.metar.cat as FlightCat | null) ?? decodeMetar(data.metar.raw)?.cat ?? null;
}

export function CatBadge({ cat, className = "" }: { cat: FlightCat | null; className?: string }) {
  if (!cat) return null;
  return <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${CAT_STYLE[cat]} ${className}`}>{cat}</span>;
}

/** METAR, TAF y NOTAM del aeródromo. «part» muestra solo la meteorología o solo los NOTAM (pestañas de la ficha). */
export function AeroInfo({ icao, lat, lon, part = "all", aero }: { icao: string; lat?: number; lon?: number; part?: "all" | "wx" | "notam"; aero?: AeroState }) {
  const own = useAero(aero ? null : icao, lat, lon);
  const { data, state, now, load } = aero ?? own;
  const [showNotams, setShowNotams] = useState(part === "notam");
  const showWx = part !== "notam", showNotam = part !== "wx";

  const metar = data?.metar?.raw ? decodeMetar(data.metar.raw) : null;
  const cat = (data?.metar?.cat as FlightCat | null) ?? metar?.cat ?? null;
  const failed = (what: string) => data?.errors.some((e) => e.startsWith(what));

  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wider text-muted uppercase">{part === "wx" ? "Meteorología" : part === "notam" ? "NOTAM" : "Meteorología y NOTAM"}</h3>
        <button onClick={load} disabled={state === "loading"} className="rounded-lg bg-surface-2 px-3 py-2 text-sm font-semibold text-accent disabled:opacity-60">
          {state === "loading" ? "Consultando…" : "Actualizar"}
        </button>
      </div>
      {state === "offline" && (
        <p className="mb-2 text-xs text-warn">
          Sin conexión con el servicio. {data ? `Mostrando la última consulta (${ago(data.fetchedAt, now)}).` : ""}
        </p>
      )}
      {!data && state === "loading" && <p className="text-sm text-muted">Consultando METAR, TAF y NOTAM…</p>}
      {data && (
        <div className="space-y-2">
          {showWx && <>
          <div className="rounded-xl bg-surface-2 p-3">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-xs font-semibold text-muted">METAR</span>
              {cat && <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${CAT_STYLE[cat]}`}>{cat}</span>}
              <span className="ml-auto text-[11px] text-muted">{data.metar ? `${fmtUtc(data.metar.time)} · ${ago(data.metar.time, now)}` : ""}</span>
            </div>
            {data.metar && metar ? (
              <>
                <dl className="mb-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                  {metar.wind && <Item k="Viento" v={metar.wind} />}
                  {metar.vis && <Item k="Visibilidad" v={metar.vis} />}
                  {metar.temp && <Item k="Temp / rocío" v={metar.temp} />}
                  {metar.qnh && <Item k="QNH" v={metar.qnh} />}
                  {metar.clouds.length > 0 && <Item k="Nubes" v={metar.clouds.join(", ")} wide />}
                </dl>
                <p className="font-mono text-xs break-words text-text/90">{data.metar.raw}</p>
              </>
            ) : (
              <p className="text-sm text-muted">{failed("METAR") ? "No se pudo consultar el METAR." : "Este aeródromo no emite METAR (o no hay uno reciente)."}</p>
            )}
          </div>

          <div className="rounded-xl bg-surface-2 p-3">
            <div className="mb-1.5 flex items-center gap-2">
              <span className="text-xs font-semibold text-muted">TAF</span>
              {data.taf?.station && data.taf.station !== icao && (
                <span className="rounded bg-surface-3 px-1.5 py-0.5 text-[11px] font-semibold">más cercano: {data.taf.station} · {data.taf.distNm} NM</span>
              )}
              <span className="ml-auto text-[11px] text-muted">{data.taf ? `emitido ${fmtUtc(data.taf.time)}` : ""}</span>
            </div>
            {data.taf ? (
              <pre className="font-mono text-xs whitespace-pre-wrap text-text/90">{formatTaf(data.taf.raw)}</pre>
            ) : (
              <p className="text-sm text-muted">{failed("TAF") ? "No se pudo consultar el TAF." : "No hay TAF de este aeródromo ni de uno cercano (45 NM)."}</p>
            )}
          </div>
          </>}
          {showNotam && (

          <div className="rounded-xl bg-surface-2 p-3">
            <button className="flex w-full items-center gap-2 text-left" onClick={() => setShowNotams(!showNotams)} aria-expanded={showNotams}>
              <span className="text-xs font-semibold text-muted">NOTAM</span>
              {data.notams && (
                <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${data.notams.length ? "bg-warn/20 text-warn" : "bg-good/20 text-good"}`}>
                  {data.notams.length ? `${data.notams.length} publicados` : "Ninguno"}
                </span>
              )}
              {data.notams && data.notams.length > 0 && <span className="ml-auto text-xs text-accent">{showNotams ? "Ocultar ▴" : "Ver ▾"}</span>}
            </button>
            {!data.notams && <p className="mt-1 text-sm text-muted">No se pudieron consultar los NOTAM. Revisa IFIS de la DGAC (aipchile.dgac.gob.cl) antes de volar.</p>}
            {showNotams && data.notams && (
              <ul className="mt-2 space-y-2">
                {data.notams.map((n, i) => (
                  <li key={`${n.id}-${i}`} className="rounded-lg bg-surface p-2">
                    <div className="mb-1 font-mono text-[11px] font-semibold">{n.id}</div>
                    {now > 0 && <NotamWhenBox w={notamWhen(n, now)} />}
                    <p className="font-mono text-xs break-words whitespace-pre-wrap">
                      {n.text.split(/(\bCLSD\b|\bCLOSED\b|\bU\/S\b|\bCERRAD[OA]\b)/).map((part, j) =>
                        j % 2 ? <mark key={j} className="rounded bg-bad/25 px-0.5 text-bad">{part}</mark> : part)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          )}
          <p className="text-[11px] text-muted">
            METAR y TAF: NOAA Aviation Weather Center. NOTAM: {data.notamSource ?? "IFIS DGAC / FAA"}. Información de apoyo: confirma con la DGAC antes de volar.
            {data.fetchedAt && ` Consultado ${ago(data.fetchedAt, now)}.`}
          </p>
        </div>
      )}
    </section>
  );
}

const WHEN_STYLE: Record<NotamWhen["kind"], string> = {
  hoy: "bg-warn/20 text-warn",
  manana: "bg-accent/20 text-accent",
  otro: "bg-surface-3 text-text",
  vencido: "bg-surface-3 text-muted",
  "sin-fecha": "bg-surface-3 text-muted",
};

/** Cuándo aplica el NOTAM: Hoy / Mañana / Otro día, con el horario en hora de Chile y en UTC. */
function NotamWhenBox({ w }: { w: NotamWhen }) {
  return (
    <div className="mb-1.5 rounded-md border border-surface-3 px-2 py-1.5 text-[11px]">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`rounded px-1.5 py-0.5 text-xs font-bold ${WHEN_STYLE[w.kind]}`}>{w.label}</span>
        <span className="font-semibold">{w.status}</span>
      </div>
      {w.local && (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5">
          <dt className="text-muted">Hora Chile</dt><dd className="font-mono">{w.local}</dd>
          <dt className="text-muted">UTC</dt><dd className="font-mono">{w.utc}</dd>
          {w.schedule && <><dt className="text-muted">Horario (D)</dt><dd className="font-mono">{w.schedule} UTC</dd></>}
          {w.periodLocal && <><dt className="text-muted">Vigencia</dt><dd className="font-mono">{w.periodLocal}<br />{w.periodUtc}</dd></>}
        </dl>
      )}
    </div>
  );
}

function Item({ k, v, wide }: { k: string; v: string; wide?: boolean }) {
  return (
    <div className={wide ? "col-span-2" : ""}>
      <dt className="text-[10px] tracking-wider text-muted uppercase">{k}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
}
