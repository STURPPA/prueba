"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { searchAirports, toWaypoint } from "@/lib/airports";
import { bearingDeg, distanceNm, fmt3 } from "@/lib/geo";
import { cruiseOptions, cruiseParity, showCourse, toMagnetic } from "@/lib/magnetic";
import { routeShareUrl } from "@/lib/route-share";
import { altInside, zoneLimits } from "@/lib/zone-limits";
import { zonesOnPath } from "@/lib/route-zones";
import { legAlts, reverseRoute } from "@/lib/leg-alt";
import { legTerrain, minSafeAlt, terrainRule, type LegTerrain } from "@/lib/terrain";
import { loadAipPoints, mainFreq, searchAipPoints, type AipPoint } from "@/lib/aip";
import { useAipFreqs } from "./use-aip-runways";
import { ServiceHours } from "./service-hours";
import type { WindsResponse } from "@/app/api/winds/route";
import { useNav } from "./nav-provider";
import { useAirports } from "./use-airports";
import { useOverlays, useRouteZones } from "./overlays-provider";
import { openProcPicker, useAerodromeProcs } from "./proc-picker";
import { Button } from "./sheet";
import { chooseAirway, setAirwayLevel, useAirwayState } from "./airway-auto";
import { IconChart, IconClose, IconCloud, IconCrosshair, IconDown, IconSearch, IconTrash, IconUp } from "./icons";
import { CatBadge, flightCatOf, useAero } from "./aero-info";
import { BestRunwayLine } from "./runway-wind";
import { DaylightCheck } from "./sun-info";
import { FlightPlanPanel } from "./flight-plan";
import { RouteFuelList } from "./route-fuel";
import { isFlying } from "@/lib/route-follow";
import type { Waypoint } from "./nav-provider";

const fmtTime = (hours: number) => {
  const m = Math.round(hours * 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
};

/** Editor de ruta: buscar y añadir puntos, tabla de tramos y compartir al celular. */
export function RouteEditor({ onNavigate, onOpenAirport }: { onNavigate?: () => void; onOpenAirport?: (ident: string, tab?: "clima" | "cartas") => void }) {
  const { route, fix, activeIdx, startFromHere, settings, updateSettings, addToRoute, removeFromRoute, moveInRoute, clearRoute, replaceRoute, activateRoute, directTo, updateWaypoint } = useNav();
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
    const course = bearingDeg(prev, w);
    return { dist: distanceNm(prev, w), course, magCourse: toMagnetic(course, prev) };
  });
  const magnetic = settings.magnetic !== false;
  const unit = magnetic ? "°M" : "°T";
  const show = (trueDeg: number, at: { lat: number; lon: number }) => fmt3(showCourse(trueDeg, at, magnetic));
  // Nivel de crucero (AIP ENR 1.7-3) solo en los tramos en ruta: en SID, STAR e IAC mandan las
  // altitudes del procedimiento. Con procedimientos en la ruta se asume vuelo IFR.
  const plannedAlt = settings.plannedAltFt || 4500;
  // Cada tramo puede tener su propia altitud; sin ella vuela a la de crucero.
  const legAlt = legAlts(route, plannedAlt);
  const perLeg = route.some((w, i) => i > 0 && !!w.legAltFt);
  const varied = new Set(legAlt.slice(1)).size > 1;
  const vfr = !route.some((w) => w.proc === "SID" || w.proc === "STAR" || w.proc === "IAC");
  const isProc = (w?: Waypoint) => w?.proc === "SID" || w?.proc === "STAR" || w?.proc === "IAC";
  const levelWarn = legs.map((l, i) => {
    if (!l || l.dist < 5 || (isProc(route[i - 1]) && isProc(route[i]))) return null;
    if (isProc(route[i - 1]) && route[i - 1].proc !== "SID") return null;
    if (isProc(route[i]) && route[i].proc !== "STAR") return null;
    const o = cruiseOptions(legAlt[i], l.magCourse, vfr);
    return o.ok ? null : o;
  });
  // Con un solo tramo a la altitud de crucero el aviso ya está en «Altitud y viento»: no repetirlo en la lista.
  if (legs.filter(Boolean).length < 2 && !perLeg && settings.autoAlt === false) levelWarn.fill(null);
  const total = legs.reduce((s, l) => s + (l?.dist ?? 0), 0);
  const terrain = useRouteTerrain(route, vfr);
  const rule = terrainRule(vfr);
  // Aviso de terreno solo fuera de los procedimientos (SID, STAR e IAC traen sus propias altitudes).
  const terrainLow = legs.map((l, i) => {
    const t = terrain[i];
    if (!l || !t || (isProc(route[i - 1]) && isProc(route[i]))) return null;
    const min = minSafeAlt(t.maxFt, rule.marginFt);
    // En aerovía, la altitud automática ya sale de su MEA publicada: el modelo de terreno no la corrige.
    if (!route[i].legAltFt && route[i].autoAltFt && (route[i].proc === "AWY" || route[i - 1].proc === "AWY")) return null;
    return legAlt[i] < min ? min : null;
  });
  const terrainMax = terrain.reduce<{ t: LegTerrain; i: number } | null>((m, t, i) => (t && (!m || t.maxFt > m.t.maxFt) ? { t, i } : m), null);
  const wind = useRouteWinds(route, legAlt);
  // Triángulo de velocidades por tramo: corrección de deriva, rumbo a mantener y velocidad sobre tierra.
  const windLegs = legs.map((l, i) => {
    const w = wind.data?.winds[i - 1];
    if (!l || !w) return null;
    const rel = ((w.dir - l.course) * Math.PI) / 180;
    const x = (w.kt * Math.sin(rel)) / tas;
    if (Math.abs(x) >= 1) return { w, hdg: null, gs: null };
    const wca = Math.asin(x);
    const gs = tas * Math.cos(wca) - w.kt * Math.cos(rel);
    return { w, hdg: (l.course + (wca * 180) / Math.PI + 360) % 360, gs: gs > 0 ? gs : null };
  });
  const windTime = wind.data && windLegs.every((x, i) => i === 0 || x?.gs)
    ? legs.reduce((s, l, i) => s + (l ? l.dist / windLegs[i]!.gs! : 0), 0)
    : null;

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
        <div className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">
          <p className="mb-1 font-semibold text-text">Arma tu ruta en 3 pasos</p>
          <p>1. Escribe arriba el aeródromo de salida (por ejemplo SCTB).</p>
          <p>2. Añade el destino. También puedes tocar el mapa y elegir «Añadir a ruta».</p>
          <p>3. Elige SID, llegada y aerovía si quieres, y toca «Navegar ruta».</p>
          {fix && (isFlying(fix)
            ? <p className="mt-2 text-text">Vas en vuelo: pon solo el destino y la ruta parte desde tu posición.</p>
            : <Button className="mt-3 w-full" onClick={startFromHere}><IconCrosshair width={18} height={18} /> Partir desde mi posición</Button>)}
        </div>
      ) : (
        <>
          <EndpointCards route={route} onOpenAirport={onOpenAirport} />
          <div className="grid grid-cols-3 gap-2 text-center">
            <Total label="Distancia" value={`${total.toFixed(1)} nm`} />
            <Total label={windTime != null ? "Tiempo con viento" : `Tiempo a ${tas} kt`} value={fmtTime(windTime ?? total / tas)} />
            <label className="rounded-xl bg-surface-2 px-2 py-1.5">
              <span className="block text-[11px] text-muted">TAS (kt)</span>
              <input type="number" min={30} max={400} value={tas}
                onChange={(e) => updateSettings({ plannedTas: Math.max(1, Number(e.target.value) || 0) })}
                className="w-full bg-transparent text-center font-mono font-semibold outline-none" />
            </label>
          </div>

          {route.length > 1 && (
            <DaylightCheck dep={route[0]} dest={route[route.length - 1]} destName={route[route.length - 1].ident ?? route[route.length - 1].name}
              hours={windTime ?? total / tas} departInH={wind.hour} />
          )}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="route" className="min-h-12 text-base" onClick={() => { activateRoute(activeIdx > 0 ? activeIdx : undefined); onNavigate?.(); }}>
              {activeIdx >= 0 ? "Seguir ruta" : "Navegar ruta"}
            </Button>
            <Button className="min-h-12" onClick={() => setSharing(true)}>Enviar al celular</Button>
            {fix && !route[0].here && activeIdx < 0 && (
              <Button className="col-span-2" onClick={startFromHere}><IconCrosshair width={18} height={18} /> Partir desde mi posición</Button>
            )}
          </div>

          <ol className="overflow-hidden rounded-2xl bg-surface-2">
            {route.map((w, i) => (
              // La línea magenta une los puntos como en el mapa; parte en el primero y termina en el último.
              <li key={w.id} className={`relative before:absolute before:left-[23px] before:w-[3px] ${i < activeIdx ? "before:bg-muted/40" : "before:bg-route/45"} ${
                route.length < 2 ? "before:hidden" : i === 0 ? "before:top-7 before:bottom-0" : i === route.length - 1 ? "before:top-0 before:bottom-7" : "before:inset-y-0"}`}>
                {legs[i] && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 pt-0.5 pb-1 pl-12 font-mono text-[13px] text-muted">
                    <span>{show(legs[i]!.course, route[i - 1])}{unit}</span>
                    <span>{legs[i]!.dist.toFixed(1)} nm</span>
                    <span>{fmtTime(legs[i]!.dist / (windLegs[i]?.gs ?? tas))}</span>
                    <LegAltInput value={w.legAltFt} auto={w.autoAltFt ?? plannedAlt} isAuto={w.autoAltFt != null} onChange={(ft) => updateWaypoint(w.id, { legAltFt: ft })} />
                    {windLegs[i] && (
                      <span className="w-full text-accent" title="Viento, rumbo a mantener y velocidad sobre tierra">
                        {fmt3(windLegs[i]!.w.dir)}°/{windLegs[i]!.w.kt} kt
                        {windLegs[i]!.hdg != null ? ` · HDG ${show(windLegs[i]!.hdg!, route[i - 1])}${unit} · GS ${Math.round(windLegs[i]!.gs!)}` : " · viento > TAS"}
                      </span>
                    )}
                    {terrain[i] && (
                      <span className={terrainLow[i] ? "font-semibold text-bad" : ""} title={`Terreno más alto a ±${rule.halfWidthNm} NM del tramo (modelo de elevación)`}>
                        ▲ {terrain[i]!.maxFt} ft
                      </span>
                    )}
                    {terrainLow[i] && (
                      <span className="w-full font-sans text-bad">
                        {legAlt[i]} ft queda a menos de {rule.marginFt} ft del terreno ({terrain[i]!.maxFt} ft a ±{rule.halfWidthNm} NM): mínimo sugerido {terrainLow[i]} ft
                      </span>
                    )}
                    {levelWarn[i] && (
                      <span className="w-full font-sans text-warn" title="Tabla de niveles de crucero, AIP Chile ENR 1.7-3">
                        {legAlt[i]} ft no va con {fmt3(legs[i]!.magCourse)}°M ({vfr ? "VFR" : "IFR"}): usa {[levelWarn[i]!.below, levelWarn[i]!.above].filter((x) => x != null).join(" o ")} ft
                      </span>
                    )}
                  </div>
                )}
                <div className={`flex min-h-14 items-center gap-1 px-3 py-1.5 ${i === activeIdx ? "bg-route/15" : ""}`}>
                  <span className={`relative mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${i < activeIdx ? "bg-surface-3 text-good" : "bg-route text-on-route"}`}>{i < activeIdx ? "✓" : i + 1}</span>
                  <button className={`min-w-0 flex-1 text-left ${i < activeIdx ? "opacity-60" : ""}`} onClick={() => { activateRoute(i); onNavigate?.(); }} title="Navegar desde aquí">
                    <span className="block truncate font-mono text-[17px] leading-tight font-semibold">{w.ident ?? w.name}</span>
                    {w.ident && w.name !== w.ident && <span className="block truncate text-xs text-muted">{w.name}</span>}
                    {w.note && <span className="block truncate font-mono text-xs text-warn">{w.note}</span>}
                    {activeIdx >= 0 && i <= activeIdx && <span className={`block text-xs ${i === activeIdx ? "font-semibold text-route" : "text-muted"}`}>{i === activeIdx ? "Activo" : i === 0 ? "Salida" : "Volado"}</span>}
                  </button>
                  <button className="flex size-10 items-center justify-center rounded-lg text-muted active:bg-surface-3 disabled:opacity-30" disabled={i === 0} onClick={() => moveInRoute(w.id, -1)} aria-label="Subir"><IconUp width={20} height={20} /></button>
                  <button className="flex size-10 items-center justify-center rounded-lg text-muted active:bg-surface-3 disabled:opacity-30" disabled={i === route.length - 1} onClick={() => moveInRoute(w.id, 1)} aria-label="Bajar"><IconDown width={20} height={20} /></button>
                  <button className="flex size-10 items-center justify-center rounded-lg text-muted active:bg-bad/15 active:text-bad" onClick={() => removeFromRoute(w.id)} aria-label="Quitar"><IconTrash width={20} height={20} /></button>
                </div>
              </li>
            ))}
          </ol>

          <ProcButtons />
          <AirwayPicker />
          <WindPanel wind={wind} magnetic={magnetic} cruise={route.length > 1 ? { magTrack: toMagnetic(bearingDeg(route[0], route[route.length - 1]), route[0]), vfr } : null}
            perLeg={perLeg} varied={varied} onClearLegs={() => route.forEach((w) => { if (w.legAltFt) updateWaypoint(w.id, { legAltFt: undefined }); })}
            terrain={terrainMax ? {
              maxFt: terrainMax.t.maxFt, leg: `${route[terrainMax.i - 1].ident ?? route[terrainMax.i - 1].name}–${route[terrainMax.i].ident ?? route[terrainMax.i].name}`,
              complete: terrain.every((t, i) => i === 0 || t?.complete), vfr, alt: legAlt[terrainMax.i],
              // Si ese tramo tiene altitud propia, el botón «Usar» cambia ese tramo; si no, la de crucero.
              use: route[terrainMax.i].legAltFt ? (ft) => updateWaypoint(route[terrainMax.i].id, { legAltFt: ft }) : (ft) => updateSettings({ plannedAltFt: ft }),
            } : null} />
          {route.length > 1 && <FlightPlanPanel route={route} legAlt={legAlt} vfr={vfr} eetHours={windTime ?? total / tas} departInH={wind.hour} />}
          <RouteZonesList vfr={vfr} legAlt={legAlt} />
          <RouteFuelList route={route} />
          <div className="grid grid-cols-2 gap-2">
            {route.length > 1 && settings.mode === "sim" && (
              <Button className="col-span-2" onClick={() => import("@/lib/pln").then((m) => m.downloadPln(route, settings.plannedAltFt || 4500)).catch(() => {})}>Plan para Flight Simulator (.PLN)</Button>
            )}
            <Button onClick={() => replaceRoute(reverseRoute(route), { rejoin: true })}>Invertir ruta</Button>
            <Button variant="danger" onClick={() => { if (activeIdx >= 0) directTo(null); clearRoute(); }}>Borrar ruta</Button>
          </div>
          <p className="text-xs text-muted">
            {magnetic ? "Rumbos magnéticos (°M, declinación WMM2025)" : "Rumbos verdaderos (°T)"}{wind.data ? ", con el viento pronosticado" : ", sin viento"}.
            {settings.autoAlt !== false
              ? " AUTO = altitud calculada para cada tramo; escribe otra en la casilla para fijarla a mano."
              : ` ALT de cada tramo: vacío = altitud de crucero (${plannedAlt} ft).`} Al navegar, pasa al punto siguiente cuando llegas a 1 nm, cuando lo dejas al través o cuando viras antes hacia el que sigue. Toca un punto para ir directo a él.
          </p>
        </>
      )}
      {sharing && <ShareRoute onClose={() => setSharing(false)} />}
    </div>
  );
}

/** Salida y destino con su categoría de vuelo y atajos a Clima y Cartas (un toque desde la ruta). */
function EndpointCards({ route, onOpenAirport }: { route: Waypoint[]; onOpenAirport?: (ident: string, tab?: "clima" | "cartas") => void }) {
  const dep = route[0].here ? route[0] : route.find((w) => w.ident && !w.proc) ?? route[0];
  const dest = route.length > 1 ? [...route].reverse().find((w) => w.ident && !w.proc) ?? route[route.length - 1] : undefined;
  return (
    <div className="grid grid-cols-2 gap-2">
      <Endpoint label="Salida" w={dep} onOpenAirport={onOpenAirport} />
      {dest && dest !== dep ? <Endpoint label="Destino" w={dest} onOpenAirport={onOpenAirport} /> : (
        <div className="flex items-center rounded-xl border border-dashed border-line p-3 text-xs text-muted">Añade el destino con el buscador.</div>
      )}
    </div>
  );
}

function Endpoint({ label, w, onOpenAirport }: { label: string; w: Waypoint; onOpenAirport?: (ident: string, tab?: "clima" | "cartas") => void }) {
  const icao = w.ident && /^[A-Z]{4}$/.test(w.ident) ? w.ident : null;
  const aero = useAero(icao, w.lat, w.lon);
  const { airports } = useAirports();
  const airport = useMemo(() => (icao ? airports?.find((x) => x.ident === icao) : undefined), [airports, icao]);
  const chile = !!icao && /^SC[A-Z0-9]{2}$/.test(icao);
  const freqData = useAipFreqs(icao);
  const freq = mainFreq(freqData);
  return (
    <div className="rounded-2xl bg-surface-2 p-3">
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] font-semibold text-muted">{label}</span>
        <CatBadge cat={flightCatOf(aero.data)} className="ml-auto" />
      </div>
      <p className="truncate font-mono text-2xl leading-tight font-bold">{w.here ? "Mi posición" : w.ident ?? w.name}</p>
      {w.here && <p className="truncate text-xs text-muted">a las {w.name.split(" ").pop()}</p>}
      {w.ident && w.name !== w.ident && <p className="truncate text-xs text-muted">{w.name}</p>}
      <BestRunwayLine a={airport} metarRaw={aero.data?.metar?.raw} />
      {freq && <p className="mt-0.5 truncate text-xs text-muted">{freq.ser} <span className="font-mono text-text">{freq.freqs[0]}</span></p>}
      {freq && <p className="truncate text-xs"><ServiceHours data={freqData} at={w} compact /></p>}
      {icao && onOpenAirport && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <button onClick={() => onOpenAirport(icao, "clima")} className="flex min-h-10 items-center justify-center gap-1 rounded-lg bg-surface text-xs font-semibold text-accent active:bg-surface-3">
            <IconCloud width={16} height={16} /> Clima
          </button>
          <button onClick={() => onOpenAirport(icao, chile ? "cartas" : undefined)} className="flex min-h-10 items-center justify-center gap-1 rounded-lg bg-surface text-xs font-semibold text-accent active:bg-surface-3">
            <IconChart width={16} height={16} /> {chile ? "Cartas" : "Ficha"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Aerovía entre la SID y la llegada: la elegida y las alternativas. */
function AirwayPicker() {
  const { route, replaceRoute } = useNav();
  const st = useAirwayState();
  if (!st) return null;
  return (
    <section className="space-y-2 rounded-xl bg-surface-2 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold">Aerovía</span>
        <div className="flex gap-1 rounded-lg bg-surface p-0.5 text-xs">
          {(["low", "high"] as const).map((l) => (
            <button key={l} onClick={() => setAirwayLevel(l)}
              className={`rounded-md px-2 py-1 font-semibold ${st.level === l ? "bg-accent text-bg" : "text-muted"}`}>
              {l === "low" ? "Bajas" : "Altas (FL245+)"}
            </button>
          ))}
        </div>
      </div>
      {st.loading ? <p className="text-muted">Buscando aerovías…</p> : st.options.length === 0 ? (
        <p className="text-muted">No hay aerovías que unan estos puntos; la ruta va directa.</p>
      ) : (
        <ul className="space-y-1">
          {st.options.map((o, i) => (
            <li key={o.label}>
              <button onClick={() => chooseAirway(route, replaceRoute, i)}
                className={`flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left ${st.chosen === i ? "bg-route/15 ring-1 ring-route" : "bg-surface active:bg-surface-3"}`}>
                <span className={`mt-1 size-3 shrink-0 rounded-full border-2 ${st.chosen === i ? "border-route bg-route" : "border-muted"}`} />
                <span className="min-w-0 flex-1">
                  <span className="block font-mono text-xs break-words">{o.label}</span>
                  <span className="text-xs text-muted">{o.distNm} NM · {o.legs.map((l) => l.awy.replace(" ", "")).join(", ")}{i === 0 ? " · recomendada" : ""}</span>
                </span>
              </button>
            </li>
          ))}
          <li>
            <button onClick={() => chooseAirway(route, replaceRoute, -1)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left ${st.chosen === -1 ? "bg-route/15 ring-1 ring-route" : "bg-surface active:bg-surface-3"}`}>
              <span className={`size-3 shrink-0 rounded-full border-2 ${st.chosen === -1 ? "border-route bg-route" : "border-muted"}`} />
              <span className="text-xs">Sin aerovía (directo)</span>
            </button>
          </li>
        </ul>
      )}
      <p className="text-xs text-muted">Aerovías del AIP Chile (ENR 3). Revisa sentido, niveles y restricciones en la carta en ruta.</p>
    </section>
  );
}

/** Botones para elegir o cambiar la SID de salida y la llegada (STAR/IAC) del destino. */
function ProcButtons() {
  const { route } = useNav();
  const first = route[0], last = route.length > 1 ? route[route.length - 1] : undefined;
  const dep = useAerodromeProcs(first?.ident);
  const arr = useAerodromeProcs(last?.ident);
  const destIcao = last?.ident && !last.proc ? last.ident : undefined;
  const showDep = !!first?.ident && dep.sid.length > 0;
  const showArr = !!destIcao && (arr.star.length > 0 || arr.iac.length > 0);
  if (!showDep && !showArr) return null;
  const hasSid = route.some((w) => w.proc === "SID"), hasArr = route.some((w) => w.proc === "STAR" || w.proc === "IAC");
  return (
    <div className="grid grid-cols-2 gap-2">
      {showDep && (
        <Button className={showArr ? "" : "col-span-2"} onClick={() => openProcPicker(first!.ident!, "dep")}>{hasSid ? "Cambiar SID" : "Elegir SID"} · {first!.ident}</Button>
      )}
      {showArr && (
        <Button className={showDep ? "" : "col-span-2"} onClick={() => openProcPicker(destIcao!, "arr")}>{hasArr ? "Cambiar llegada" : "Elegir STAR/IAC"} · {destIcao}</Button>
      )}
    </div>
  );
}

type WindState = {
  data: WindsResponse | null;
  loading: boolean;
  error: string | null;
  hour: number;
  setHour: (h: number) => void;
  load: () => void;
};

/** Viento pronosticado en el punto medio de cada tramo, a la altitud de ese tramo. Se pide solo al tocar el botón. */
function useRouteWinds(route: { lat: number; lon: number; id: string }[], legAlt: number[]): WindState {
  const [data, setData] = useState<WindsResponse | null>(null);
  const [forKey, setForKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hour, setHour] = useState(0);
  const key = `${route.map((w) => w.id).join(",")}|${legAlt.join(",")}|${hour}`;
  const load = async () => {
    if (route.length < 2) return;
    setLoading(true);
    setError(null);
    try {
      const points = route.slice(1).map((w, i) => ({ lat: (route[i].lat + w.lat) / 2, lon: (route[i].lon + w.lon) / 2, altFt: legAlt[i + 1] }));
      const r = await fetch("/api/winds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ points, altFt: legAlt[0], hour }) });
      const j = (await r.json()) as WindsResponse;
      if (!r.ok || j.error) throw new Error(j.error ?? String(r.status));
      setData(j);
      setForKey(key);
    } catch {
      setError("No se pudo obtener el pronóstico de viento (¿sin conexión?).");
    } finally {
      setLoading(false);
    }
  };
  // Si cambia la ruta, la altitud o la hora, el viento calculado deja de valer.
  return { data: forKey === key ? data : null, loading, error, hour, setHour, load };
}

/** Terreno más alto de cada tramo (null en el primer punto o mientras se calcula). */
function useRouteTerrain(route: Waypoint[], vfr: boolean): (LegTerrain | null)[] {
  const key = `${vfr}|${route.map((w) => `${w.lat.toFixed(4)},${w.lon.toFixed(4)}`).join(";")}`;
  const [state, setState] = useState<{ key: string; legs: (LegTerrain | null)[] }>({ key: "", legs: [] });
  useEffect(() => {
    let alive = true;
    const { halfWidthNm } = terrainRule(vfr);
    // Pequeña espera para no descargar relieve mientras se arma la ruta punto a punto.
    const t = setTimeout(() => {
      Promise.all(route.map((w, i) => (i === 0 ? null : legTerrain(route[i - 1], w, halfWidthNm))))
        .then((legs) => { if (alive) setState({ key, legs }); })
        .catch(() => {});
    }, 600);
    return () => { alive = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state.legs : [];
}

type TerrainSummary = { maxFt: number; leg: string; complete: boolean; vfr: boolean; alt: number; use: (ft: number) => void };

function TerrainBox({ t, magTrack }: { t: TerrainSummary; magTrack: number | null }) {
  const alt = t.alt, onUse = t.use;
  const rule = terrainRule(t.vfr);
  const min = minSafeAlt(t.maxFt, rule.marginFt);
  // Primer nivel de crucero de la tabla que además libra el terreno.
  const level = magTrack != null ? (() => { const o = cruiseOptions(min, magTrack, t.vfr); return o.ok ? min : o.above; })() : null;
  const ok = alt >= min;
  return (
    <div className={`mb-2 rounded-lg px-2.5 py-2 text-xs ${ok ? "bg-good/10" : "bg-bad/15"}`}>
      <p>
        <span className="font-semibold">Terreno:</span> lo más alto es {t.maxFt} ft ({t.leg}), a ±{rule.halfWidthNm} NM de la ruta.
        {" "}Altitud mínima sugerida <span className="font-mono font-semibold">{min} ft</span>.
      </p>
      {ok ? <p className="mt-0.5 text-good">{alt} ft libra el terreno con {alt - t.maxFt} ft.</p> : (
        <p className="mt-1 flex flex-wrap items-center gap-1.5">
          <span className="text-bad">{alt} ft no libra el terreno con margen.</span>
          {level != null && level !== alt && (
            <button onClick={() => onUse(level)} className="rounded-md bg-surface px-2 py-1 font-mono font-semibold text-accent active:bg-surface-3">Usar {level}</button>
          )}
        </p>
      )}
      {!t.complete && <p className="mt-0.5 text-warn">Faltó relieve de una parte de la ruta (sin conexión): el máximo puede ser mayor.</p>}
      <p className="mt-1 text-[11px] text-muted">
        {t.vfr
          ? "Margen práctico de 1000 ft. Mínimo legal VFR: 500 ft sobre el terreno y 1000 ft sobre poblados (AIP ENR 1.2, punto 6)."
          : "IFR: 2000 ft sobre el obstáculo más alto a 5 NM (AIP ENR 1.2-3, 2.1.1)."}
        {" "}Modelo de elevación de ~120 m: no incluye antenas ni edificios y puede rebajar cumbres aisladas. Verifica con la carta.
      </p>
    </div>
  );
}

function WindPanel({ wind, magnetic, cruise, terrain, perLeg, varied, onClearLegs }: {
  wind: WindState; magnetic: boolean; cruise: { magTrack: number; vfr: boolean } | null; terrain: TerrainSummary | null; perLeg: boolean; varied: boolean; onClearLegs: () => void;
}) {
  const { settings, updateSettings } = useNav();
  const alt = settings.plannedAltFt || 4500;
  // Con altitud automática, los avisos generales sobran: cada tramo ya libra el terreno y va a su nivel.
  const auto = settings.autoAlt !== false;
  const opt = cruise ? cruiseOptions(alt, cruise.magTrack, cruise.vfr) : null;
  const odd = cruise ? cruiseParity(cruise.magTrack) === "impar" : false;
  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <h3 className="mb-2 text-sm font-semibold">Altitud y viento en ruta</h3>
      {terrain && !auto && <TerrainBox t={terrain} magTrack={cruise?.magTrack ?? null} />}
      {cruise && opt && !auto && (
        <div className={`mb-2 rounded-lg px-2.5 py-2 text-xs ${opt.ok ? "bg-good/10 text-text" : "bg-warn/15 text-text"}`}>
          <p>
            <span className="font-semibold">Nivel de crucero:</span> derrota {fmt3(cruise.magTrack)}°M → {cruise.vfr ? "VFR" : "IFR"} en miles {odd ? "impares" : "pares"}{cruise.vfr ? " + 500" : ""}
            {" "}({cruise.vfr ? (odd ? "3500, 5500, 7500…" : "4500, 6500, 8500…") : (odd ? "FL050, 070, 090…" : "FL060, 080, 100…")}).
          </p>
          {opt.ok ? <p className="mt-0.5 text-good">{alt} ft es correcto.</p> : (
            <p className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-warn">{alt} ft no corresponde.</span>
              {[opt.below, opt.above].filter((x): x is number => x != null).map((ft) => (
                <button key={ft} onClick={() => updateSettings({ plannedAltFt: ft })} className="rounded-md bg-surface px-2 py-1 font-mono font-semibold text-accent active:bg-surface-3">Usar {ft}</button>
              ))}
            </p>
          )}
          <p className="mt-1 text-[11px] text-muted">AIP Chile ENR 1.7-3: de 030° a 209° impares, de 210° a 029° pares (derrota magnética).{cruise.vfr ? " En VFR rige sobre 3000 ft del terreno (ENR 1.2, punto 7)." : ""}</p>
        </div>
      )}
      <div className="mb-2 grid grid-cols-2 gap-2">
        <label className="rounded-lg bg-surface px-2 py-1.5">
          <span className="block text-[11px] text-muted">{auto ? "Crucero sin relieve (ft)" : "Altitud de crucero (ft)"}</span>
          <input type="number" min={500} max={25000} step={500} value={settings.plannedAltFt || 4500}
            onChange={(e) => updateSettings({ plannedAltFt: Math.max(0, Number(e.target.value) || 0) })}
            className="w-full bg-transparent font-mono font-semibold outline-none" />
        </label>
        <label className="rounded-lg bg-surface px-2 py-1.5">
          <span className="block text-[11px] text-muted">Salida</span>
          <select value={wind.hour} onChange={(e) => wind.setHour(Number(e.target.value))} className="w-full bg-transparent font-semibold outline-none">
            {[0, 1, 2, 3, 6, 12, 24].map((h) => <option key={h} value={h} className="bg-surface">{h === 0 ? "Ahora" : `En ${h} h`}</option>)}
          </select>
        </label>
      </div>
      <label className="mb-2 flex items-start gap-2 rounded-lg bg-surface px-2.5 py-2 text-xs">
        <input type="checkbox" className="switch" checked={settings.autoAlt !== false} onChange={(e) => updateSettings({ autoAlt: e.target.checked })} />
        <span>
          <span className="font-semibold">Altitud automática por tramo</span>
          <span className="block text-xs text-muted">
            Cada tramo va al primer nivel de la tabla (ENR 1.7-3, según su rumbo, {cruise?.vfr === false ? "IFR" : "VFR"}) que libra el terreno con margen
            ({cruise?.vfr === false ? "2000 ft a ±5 NM" : "1000 ft a ±2 NM"}) y respeta las altitudes mínimas de la SID y la llegada. En aerovía, entre la MEA y el techo publicados (ENR 3). Dentro de SID, STAR e IAC usa las altitudes de la carta.
            La altitud de crucero solo se usa si falta el relieve{settings.autoAlt === false ? " (apagada: todos los tramos van a la de crucero)" : ""}.
          </span>
        </span>
      </label>
      {perLeg && (
        <p className="mb-2 text-xs text-muted">
          Hay tramos con altitud puesta a mano.
          <button onClick={onClearLegs} className="ml-1 font-semibold text-accent">{settings.autoAlt !== false ? "Volver todos a automática" : `Usar ${alt} ft en todos`}</button>
        </p>
      )}
      <Button onClick={wind.load} disabled={wind.loading} className="w-full">
        {wind.loading ? "Consultando pronóstico…" : wind.data ? "Actualizar viento" : "Calcular con viento pronosticado"}
      </Button>
      {wind.error && <p className="mt-2 text-xs text-warn">{wind.error}</p>}
      {wind.data && (
        <p className="mt-2 text-xs text-muted">
          Viento {varied ? "a la altitud de cada tramo" : `a ${alt} ft`}{wind.data.time ? ` para ${wind.data.time.replace("T", " ")}` : ""}, en el centro de cada tramo. HDG = rumbo {magnetic ? "magnético" : "verdadero"} a mantener; GS = velocidad sobre tierra.
          Fuente: {wind.data.source}.
        </p>
      )}
    </section>
  );
}

/** Zonas de las capas KML que cruza la ruta o el Direct-To. */
function RouteZonesList({ vfr, legAlt }: { vfr: boolean; legAlt: number[] }) {
  const all = useRouteZones();
  const { route, settings, updateSettings } = useNav();
  const { overlays } = useOverlays();
  // Altitudes con que la ruta cruza cada zona: las de los tramos que la tocan.
  const altKey = legAlt.join(",");
  const zoneAlts = useMemo(() => {
    const m = new Map<string, number[]>();
    if (new Set(legAlt.slice(1)).size < 2) return m;
    for (let i = 1; i < route.length; i++) {
      for (const z of zonesOnPath(overlays, [route[i - 1], route[i]], settings.hiddenLayers)) {
        const k = `${z.overlayId}:${z.props.name}:${z.props.folder}`;
        const l = m.get(k) ?? [];
        if (!l.includes(legAlt[i])) l.push(legAlt[i]);
        m.set(k, l);
      }
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlays, route, settings.hiddenLayers, altKey]);
  const fallback = legAlt[0] ?? (settings.plannedAltFt || 4500);
  // Una zona dibujada en varias partes (MultiGeometry) se lista una sola vez.
  const zones = all.filter((z, i) => all.findIndex((y) => y.overlayId === z.overlayId && y.props.name === z.props.name && y.props.folder === z.props.folder) === i);
  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Zonas en la ruta ({zones.length})</h3>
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
                {(() => {
                  const l = zoneLimits(z.props.desc);
                  if (!l) return z.props.desc && z.props.desc !== z.props.name && (
                    <span className="block truncate text-xs text-muted">{z.props.desc.split("\n").join(" · ")}</span>
                  );
                  const alts = zoneAlts.get(`${z.overlayId}:${z.props.name}:${z.props.folder}`) ?? [fallback];
                  return (
                    <>
                      <span className="block text-xs">
                        <span className="font-mono">{l.upper} / {l.lower}</span>
                        {alts.map((alt) => {
                          const inside = altInside(l, alt, vfr);
                          return inside === true ? <span key={alt} className="ml-1.5 font-semibold text-bad">· {alt} ft queda dentro</span>
                            : inside === false ? <span key={alt} className="ml-1.5 text-good">· {alt} ft queda fuera</span> : null;
                        })}
                      </span>
                      {l.rest.length > 0 && <span className="line-clamp-2 block text-xs text-muted">{l.rest.join(" ")}</span>}
                    </>
                  );
                })()}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Altitud propia de un tramo. Vacía = altitud de crucero. Se aplica al salir de la casilla o con Enter. */
function LegAltInput({ value, auto, isAuto, onChange }: { value?: number; auto: number; isAuto: boolean; onChange: (ft: number | undefined) => void }) {
  const cruise = auto;
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft == null) return;
    const n = Math.round(Number(draft));
    setDraft(null);
    onChange(draft.trim() && Number.isFinite(n) && n >= 500 && n <= 30000 && n !== cruise ? n : undefined);
  };
  return (
    <label className={`flex items-center gap-1 rounded-md px-1.5 py-0.5 ${value ? "bg-accent/15 text-accent" : "bg-surface-2"}`}
      title={value ? "Altitud puesta a mano (× para volver a la automática)" : isAuto ? "Altitud automática: terreno, rumbo y procedimientos. Escribe otra para cambiarla." : "Altitud de crucero. Escribe otra para este tramo."}>
      <span className="font-sans text-[11px] font-semibold">{value ? "ALT" : isAuto ? "AUTO" : "ALT"}</span>
      <input type="number" inputMode="numeric" min={500} max={30000} step={500} placeholder={String(cruise)}
        value={draft ?? (value ? String(value) : "")}
        onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        className={`w-14 bg-transparent font-mono text-xs font-semibold outline-none ${isAuto ? "placeholder:text-text" : "placeholder:text-muted"}`} aria-label="Altitud del tramo (ft)" />
      {value ? <button onClick={() => onChange(undefined)} className="text-muted" aria-label="Volver a la altitud de crucero">×</button> : null}
    </label>
  );
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-2 py-1.5">
      <div className="text-[11px] text-muted">{label}</div>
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
        <p className="mb-3 text-sm text-muted">Escanea el código con la cámara del teléfono. La ruta se abre en FlyWithFer y queda guardada allí, también sin conexión.</p>
        <div className="mb-3 flex justify-center rounded-xl bg-white p-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- QR generado como data URL */}
          {qr ? <img src={qr} alt="Código QR de la ruta" width={240} height={240} /> : <div className="size-60" />}
        </div>
        <div className="mb-3 truncate rounded-lg bg-surface-2 px-3 py-2 font-mono text-xs text-muted">{url}</div>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true))}>{copied ? "Copiado ✓" : "Copiar enlace"}</Button>
          {canShare ? (
            <Button variant="route" onClick={() => navigator.share({ title: "Ruta FlyWithFer", url }).catch(() => {})}>Compartir…</Button>
          ) : (
            <Button variant="route" onClick={onClose}>Listo</Button>
          )}
        </div>
      </div>
    </div>
  );
}
