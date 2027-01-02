"use client";

import { useEffect, useMemo, useState } from "react";
import type { WindProfilesResponse } from "@/app/api/winds/route";
import type { SigmetResponse } from "@/app/api/sigmet/route";
import type { GametResponse } from "@/app/api/gamet/route";
import { nativeGet } from "@/lib/aero-client";
import { GAMET_FILE, gametProfiles, parseGametFile, zoneName, type Gamet, type GametWind } from "@/lib/gamet";
import { adviseAltitude, evaluate, type AdviceInput, type AltOption } from "@/lib/alt-advice";
import { loadAirwayLimits } from "@/lib/airways";
import { distanceNm, type LatLon } from "@/lib/geo";
import { isProcLeg } from "@/lib/leg-alt";
import { legBounds, type AwyLimits } from "@/lib/leg-levels";
import { zonesOnPath } from "@/lib/route-zones";
import { sigmetsOnLeg, type Sigmet } from "@/lib/sigmet";
import { terrainRule, type LegTerrain } from "@/lib/terrain";
import { departureMs, hoursFor, openMeteoWindUrl, parseOpenMeteoWind, WIND_SOURCE, windPoints, type WindProfile } from "@/lib/winds-aloft";
import { zoneLimits } from "@/lib/zone-limits";
import { useNav, type Waypoint } from "./nav-provider";
import { useOverlays } from "./overlays-provider";

/** Página de meteorología aeronáutica de MeteoChile. */
export const GAMET_URL = "https://www.meteochile.gob.cl/PortalDMC-web/metaer/home.xhtml";
const AVOID = new Set(["Zonas Prohibidas", "Zonas Restringidas", "Zonas Peligrosas"]);

export type WindSource = "gamet" | "modelo";
type Loaded = {
  key: string; sigmets: Sigmet[] | null; depart: number;
  model: WindProfile[]; modelSource: string;
  /** Viento del GAMET donde vale (y del modelo en lo demás); null si no cubre la ruta. */
  gamet: GametWind | null;
  /** MeteoChile respondió (aunque no cubra la ruta). */
  gametOk: boolean;
};
export type RouteWinds = {
  data: (Loaded & { profiles: WindProfile[] }) | null;
  /** Con qué viento se calcula. */
  using: WindSource; setUsing: (s: WindSource) => void; loading: boolean; error: string | null;
  hour: number; setHour: (h: number) => void; load: () => void;
};

/** Pide al servidor y, si no responde (cupo compartido agotado), directo a Open-Meteo desde el equipo. */
async function fetchWind(points: LatLon[], hour: number, hours: number): Promise<{ source: string; profiles: WindProfile[] }> {
  try {
    const r = await fetch("/api/winds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ points, hour, hours }) });
    const j = (await r.json()) as WindProfilesResponse;
    if (j.profiles?.length) return j;
  } catch { /* se prueba directo */ }
  const r = await fetch(openMeteoWindUrl(points, hour, hours), { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const profiles = parseOpenMeteoWind(await r.json(), points, hour);
  if (!profiles.length) throw new Error("sin datos");
  return { source: WIND_SOURCE, profiles };
}

/** GAMET por el servidor; si MeteoChile no le responde, la app de iPad/iPhone lo pide directo. */
async function fetchGamet(): Promise<Gamet[] | null> {
  try {
    const j = (await (await fetch("/api/gamet")).json()) as GametResponse;
    if (j.gamets?.length) return j.gamets;
  } catch { /* se prueba directo */ }
  try {
    const r = await nativeGet()?.(GAMET_FILE);
    if (r && r.status < 400) return parseGametFile(String(r.data ?? ""), Date.now());
  } catch { /* sin GAMET: queda el modelo */ }
  return null;
}

/** Viento por altura a lo largo de la ruta (GAMET y modelo) y SIGMET vigentes. Se pide solo al tocar el botón. */
export function useRouteWinds(route: Waypoint[], tas: number): RouteWinds {
  const [data, setData] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hour, setHour] = useState(0);
  const [pick, setPick] = useState<WindSource>("gamet");
  // La altitud no entra en la clave: el pronóstico trae todas.
  const key = `${route.map((w) => `${w.lat.toFixed(3)},${w.lon.toFixed(3)}`).join(";")}|${hour}|${tas}`;
  const load = async () => {
    if (route.length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const total = route.reduce((s, w, i) => s + (i ? distanceNm(route[i - 1], w) : 0), 0);
      const points = windPoints(route), eetH = total / tas;
      const [wind, gamets, sig] = await Promise.all([
        fetchWind(points, hour, hoursFor(eetH)).catch(() => null),
        fetchGamet(),
        fetch("/api/sigmet").then((r) => r.json() as Promise<SigmetResponse>).catch(() => ({ sigmets: null })),
      ]);
      const depart = departureMs(Date.now(), hour);
      const g = gametProfiles(gamets ?? [], wind?.profiles ?? [], points, depart, eetH);
      // Sin modelo, el GAMET solo sirve si hay viento en toda la ruta.
      const gamet = g.cover > 0 && (wind || g.profiles.length === points.length) ? g : null;
      if (!wind && !gamet) throw new Error("sin viento");
      setData({ key, model: wind?.profiles ?? [], modelSource: wind?.source ?? "", gamet, gametOk: !!gamets, sigmets: sig.sigmets, depart });
    } catch {
      setError("No se pudo obtener el viento: ni el GAMET cubre todo el vuelo ni respondió Open-Meteo (sin conexión o sin cupo diario).");
    } finally {
      setLoading(false);
    }
  };
  // Si cambia la ruta, la TAS o la hora, el pronóstico deja de valer.
  const cur = data?.key === key ? data : null;
  const using: WindSource = cur && (!cur.gamet || (pick === "modelo" && cur.model.length)) ? "modelo" : "gamet";
  return {
    data: useMemo(() => (cur ? { ...cur, profiles: using === "gamet" ? cur.gamet!.profiles : cur.model } : null), [cur, using]),
    using, setUsing: setPick, loading, error, hour, setHour, load,
  };
}

const fmtH = (hours: number) => { const m = Math.round(hours * 60); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`; };
const range = (o: AltOption) => (o.lo === o.hi ? `${o.lo} ft` : `${o.lo}–${o.hi} ft`);
const windText = (tail: number) => (Math.abs(tail) < 1 ? "sin efecto del viento" : `${Math.round(Math.abs(tail))} kt ${tail > 0 ? "a favor" : "en contra"}`);

function Flags({ o, vfr, maxFt }: { o: AltOption; vfr: boolean; maxFt: number }) {
  const bad = [
    ...o.sigmets.map((s) => `SIGMET: ${s.toLowerCase()}`),
    o.iceNm >= 1 && `hielo posible en ${Math.round(o.iceNm)} NM`,
    vfr && o.cloudNm >= 1 && `nubes en ${Math.round(o.cloudNm)} NM`,
    o.zones.length > 0 && `entra en ${o.zones.map((z) => z.split(" - ")[0]).join(", ")}`,
  ].filter(Boolean);
  const warn = [
    o.mountain && "turbulencia u onda de montaña posible",
    vfr && o.topNm >= 1 && `sobre capa de nubes en ${Math.round(o.topNm)} NM`,
    o.overMax && `el terreno o la aerovía obligan a pasar de ${maxFt} ft`,
  ].filter(Boolean);
  return (
    <>
      {bad.length > 0 && <span className="block text-bad">{bad.join(" · ")}</span>}
      {warn.length > 0 && <span className="block text-warn">{warn.join(" · ")}</span>}
    </>
  );
}

/** Compara las altitudes de crucero posibles con el pronóstico y recomienda una. */
export function AltAdvice({ wind, legAlt, terrain, vfr, tas, depElevFt, destElevFt }: {
  wind: RouteWinds; legAlt: number[]; terrain: (LegTerrain | null)[]; vfr: boolean; tas: number; depElevFt: number; destElevFt: number;
}) {
  const { route, settings, updateWaypoint } = useNav();
  const { overlays } = useOverlays();
  const maxFt = settings.maxAltFt || 10000;
  const hasAwy = route.some((w) => w.proc === "AWY");
  const [awyLim, setAwyLim] = useState<AwyLimits | null>(null);
  useEffect(() => {
    if (!hasAwy || awyLim) return;
    let alive = true;
    loadAirwayLimits().then((m) => alive && setAwyLim(m)).catch(() => {});
    return () => { alive = false; };
  }, [hasAwy, awyLim]);

  const data = wind.data;
  const zones = useMemo(() => (data ? route.map((w, i) => (i === 0 ? [] : zonesOnPath(overlays, [route[i - 1], w], []).flatMap((z) => {
    const limits = AVOID.has(z.props.folder) ? zoneLimits(z.props.desc) : null;
    return limits ? [{ name: z.props.name, limits }] : [];
  }))) : []), [data, route, overlays]);
  const input = useMemo((): AdviceInput | null => {
    if (!data || terrain.length !== route.length || (hasAwy && !awyLim)) return null;
    const total = route.reduce((s, w, i) => s + (i ? distanceNm(route[i - 1], w) : 0), 0);
    const end = data.depart + (total / tas) * 1.3 * 3600e3;
    const { marginFt } = terrainRule(vfr);
    return {
      profiles: data.profiles, route, alt: legAlt, tas, depart: data.depart, depElevFt, destElevFt, vfr, maxFt, zones,
      bounds: route.map((_, i) => (i === 0 || isProcLeg(route, i) ? null : legBounds(route, i, terrain[i], awyLim, marginFt))),
      terrainFt: route.map((_, i) => terrain[i]?.maxFt ?? null),
      sigmets: route.map((w, i) => (i === 0 ? [] : sigmetsOnLeg(data.sigmets ?? [], route[i - 1], w, data.depart, end))),
    };
  }, [data, terrain, route, hasAwy, awyLim, tas, vfr, legAlt, depElevFt, destElevFt, maxFt, zones]);
  const advice = useMemo(() => (input ? adviseAltitude(input) : null), [input]);
  const now = useMemo(() => (input ? evaluate(input, legAlt) : null), [input, legAlt]);
  // Lo mismo con la otra fuente, para comparar GAMET y modelo altitud por altitud.
  const both = !!data?.gamet && data.model.length > 0;
  const other = useMemo((): AdviceInput | null => (input && data?.gamet && data.model.length
    ? { ...input, profiles: input.profiles === data.model ? data.gamet.profiles : data.model } : null), [input, data]);
  const otherAdvice = useMemo(() => (other ? adviseAltitude(other) : null), [other]);

  if (!data) return null;
  if (!input) return <p className="mt-2 text-xs text-muted">Calculando el terreno para comparar altitudes…</p>;
  if (!advice) return <p className="mt-2 text-xs text-warn">No se pudieron comparar altitudes: falta el relieve de la ruta, el viento supera tu TAS o toda la ruta va por procedimientos.</p>;

  const same = (o: AltOption) => o.alt.every((a, i) => i === 0 || a === legAlt[i]);
  const best = advice.options[advice.best];
  const saved = now ? Math.round((now.hours - best.hours) * 60) : 0;
  const use = (o: AltOption) => route.forEach((w, i) => {
    if (i > 0 && input.bounds[i] && w.legAltFt !== o.alt[i]) updateWaypoint(w.id, { legAltFt: o.alt[i] === w.autoAltFt ? undefined : o.alt[i] });
  });
  const sigmets = [...new Map(input.sigmets.flat().map((s) => [`${s.id}${s.from}`, s])).values()];
  const hhmm = (t: number) => `${new Date(t).toISOString().slice(11, 16)}Z`;
  const NAME = { gamet: "GAMET", modelo: "modelo" } as const;
  const otherName = NAME[wind.using === "gamet" ? "modelo" : "gamet"];
  const otherBest = otherAdvice?.options[otherAdvice.best];
  const agree = otherBest && otherBest.alt.join() === best.alt.join();
  const gamets = data.gamet?.used ?? [];

  return (
    <div className="mt-3 space-y-2" data-testid="alt-advice">
      {both && (
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-surface p-1 text-xs font-semibold" role="group" aria-label="Viento para calcular">
          {(["gamet", "modelo"] as const).map((k) => (
            <button key={k} onClick={() => wind.setUsing(k)} aria-pressed={wind.using === k}
              className={`min-h-10 rounded-md px-1 ${wind.using === k ? "bg-surface-2 text-text shadow" : "text-muted"}`}>{k === "gamet" ? "Viento del GAMET" : "Viento del modelo"}</button>
          ))}
        </div>
      )}
      <div className="rounded-lg bg-good/10 px-2.5 py-2">
        <p className="text-xs text-muted">Altitud recomendada con el {wind.using === "gamet" ? "GAMET" : "modelo"}</p>
        <p className="font-mono text-lg leading-tight font-bold">{range(best)}</p>
        <p className="text-xs">
          {fmtH(best.hours)} de vuelo, {windText(best.tail)}.
          {same(best) ? " Es la que ya tienes."
            : now && saved >= 1 ? ` Ahorras ${saved} min frente a tu altitud actual.`
            : now && best.badNm < now.badNm - 5 ? " Evita los avisos de tu altitud actual."
            : now && best.zones.length < now.zones.length ? ` Entra en menos zonas que tu altitud actual${saved <= -1 ? ` y toma ${-saved} min más` : ""}.`
            : now && saved <= -1 ? ` Toma ${-saved} min más que tu altitud actual.` : " Prácticamente el mismo tiempo que tu altitud actual."}
        </p>
        <p className="text-xs"><Flags o={best} vfr={vfr} maxFt={maxFt} /></p>
        {otherBest && (agree
          ? <p className="mt-1 text-xs text-good">El {otherName} recomienda la misma altitud.</p>
          : <p className="mt-1 text-xs text-warn">El {otherName} recomienda {range(otherBest)}: compara los tiempos abajo.</p>)}
        {best.sigmets.length > 0 && <p className="mt-1 text-xs font-semibold text-bad">Ninguna altitud hasta tu máxima evita el SIGMET: revisa otra ruta u otra hora.</p>}
      </div>
      <ul className="space-y-1">
        {[...advice.options].reverse().map((o) => {
          const cur = same(o), rec = o === best;
          const diff = Math.round((o.hours - best.hours) * 60);
          const alt = other ? evaluate(other, o.alt) : null;
          return (
            <li key={o.alt.join()} className={`flex items-center gap-2 rounded-lg bg-surface px-2.5 py-2 text-xs ${rec ? "ring-1 ring-good" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-mono text-sm font-semibold">{range(o)}</span>
                  <span className="font-mono">{fmtH(o.hours)}</span>
                  <span className="text-muted">{rec ? "recomendada" : diff === 0 ? "mismo tiempo" : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} min`}</span>
                </span>
                <span className="block text-muted">{windText(o.tail)}{alt ? ` · con el ${otherName}: ${fmtH(alt.hours)}, ${windText(alt.tail)}` : ""}</span>
                <Flags o={o} vfr={vfr} maxFt={maxFt} />
              </span>
              {cur ? <span className="px-2 font-semibold text-good">En uso</span>
                : <button onClick={() => use(o)} className="min-h-10 shrink-0 rounded-lg bg-surface-2 px-3 font-semibold text-accent active:bg-surface-3">Usar</button>}
            </li>
          );
        })}
      </ul>
      {now && !advice.options.some(same) && <p className="text-xs text-muted">Con tus altitudes actuales: {fmtH(now.hours)}, {windText(now.tail)}.</p>}
      {sigmets.length > 0 && (
        <details className="rounded-lg bg-warn/15 px-2.5 py-2 text-xs">
          <summary className="cursor-pointer font-semibold">SIGMET en la ruta ({sigmets.length})</summary>
          {sigmets.map((s) => (
            <div key={`${s.id}${s.from}`} className="mt-2">
              <p className="font-semibold">{s.label} · {hhmm(s.from)}–{hhmm(s.to)}{s.topFt != null ? ` · hasta ${s.topFt} ft` : ""}</p>
              <p className="font-mono whitespace-pre-wrap text-muted">{s.raw}</p>
            </div>
          ))}
        </details>
      )}
      {gamets.length > 0 && (
        <details className="rounded-lg bg-surface px-2.5 py-2 text-xs">
          <summary className="cursor-pointer font-semibold">GAMET en la ruta: {gamets.map((g) => `${g.fir} (hasta ${hhmm(g.to)})`).join(", ")}</summary>
          {gamets.map((g) => (
            <div key={`${g.office}${g.from}`} className="mt-2">
              <p className="font-semibold">FIR {g.fir} · {hhmm(g.from)}–{hhmm(g.to)}</p>
              <p><span className="text-muted">{data.gamet!.zones.filter((x) => x.g === g).length > 1 ? "Zonas usadas" : "Zona usada"} en tu ruta (de {g.zones.length}):</span> <span className="font-mono">{data.gamet!.zones.filter((x) => x.g === g).map((x) => zoneName(x.z)).join("; ")}</span></p>
              {g.hazards.map((h, i) => <p key={i}><span className="text-muted">{h.label}:</span> <span className="font-mono">{h.text}</span></p>)}
              {g.fzlvl && <p><span className="text-muted">Nivel de 0 °C:</span> <span className="font-mono">{g.fzlvl}</span></p>}
              <details className="mt-1">
                <summary className="cursor-pointer text-accent">Texto completo</summary>
                <p className="font-mono break-words text-muted">{g.raw}</p>
              </details>
            </div>
          ))}
        </details>
      )}
      {!data.gamet && <p className="text-xs text-warn">{data.gametOk ? "El GAMET vigente no cubre este vuelo (vale unas 6 horas): se usó solo el modelo." : "MeteoChile no respondió: se usó solo el modelo."}</p>}
      {data.gamet && data.gamet.cover < 1 && wind.using === "gamet" && <p className="text-xs text-warn">El GAMET cubre cerca del {Math.round(data.gamet.cover * 100)} % del vuelo; {both ? "lo demás (otra hora o lugar) va con el modelo." : "vence antes de que llegues, y para el resto se usó el mismo viento. Vuelve a calcular cuando salga el próximo."}</p>}
      {data.gamet && !both && <p className="text-xs text-warn">Open-Meteo no respondió: solo hay GAMET, sin nubes ni hielo por altitud.</p>}
      {data.sigmets == null && <p className="text-xs text-warn">No se pudieron consultar los SIGMET: revísalos aparte.</p>}
      <p className="text-xs text-muted">
        {data.gamet ? "La app elige sola la zona del GAMET más cercana a cada parte de la ruta. " : ""}Supone la misma TAS a toda altitud e incluye el ascenso.
        {" "}Fuentes: {data.gamet ? "GAMET de MeteoChile" : ""}{both ? ", " : ""}{data.model.length ? `modelo ${data.modelSource} (también hielo y nubes)` : ""}, SIGMET vía NOAA. Los peligros del GAMET se muestran, pero no cambian la recomendación: léelos.
        {" "}<a href={GAMET_URL} target="_blank" rel="noreferrer" className="font-semibold text-accent">Ver en MeteoChile</a>.
      </p>
    </div>
  );
}
