"use client";

import type { Airport } from "@/lib/airports";
import { TYPE_LABEL } from "@/lib/airports";
import { bearingDeg, distanceNm, fmt3, formatCoord } from "@/lib/geo";
import { fmtVar, magVar, showCourse } from "@/lib/magnetic";
import { useState } from "react";
import { useNav } from "./nav-provider";
import { AipCharts } from "./aip-charts";
import { AeroInfo, CatBadge, flightCatOf, useAero } from "./aero-info";
import { AeroCams } from "./aero-cams";
import { useOverlays } from "./overlays-provider";
import { CtrVfrMinima, RunwayWind } from "./runway-wind";
import { SunInfo } from "./sun-info";
import { TransitionInfo } from "./transition-info";
import { useAipAd3, useAipFreqs, useAipRunways } from "./use-aip-runways";
import { AipAd3Info } from "./aip-ad3-info";
import { ServiceHours } from "./service-hours";
import { AIP_SUP } from "@/lib/aip-sup";
import { declaredFor, fuelsOf } from "@/lib/aip";
import type { Runway } from "@/lib/airports";

export function AirportTitle({ a }: { a: Airport }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-xl font-bold">{a.ident}</span>
        <span className="text-xs text-muted">{TYPE_LABEL[a.type]}</span>
      </div>
      <p className="truncate text-sm text-muted">{a.name}{a.city ? ` · ${a.city}` : ""} · {a.country}</p>
    </div>
  );
}

export type AirportTab = "info" | "clima" | "cartas" | "notam" | "camaras";

// La última pestaña usada se recuerda al abrir otro aeródromo (como en los EFB).
const readLastTab = (): AirportTab => {
  try { return (sessionStorage.getItem("rumbo.airportTab") as AirportTab | null) ?? "info"; } catch { return "info"; }
};
const saveLastTab = (t: AirportTab) => {
  try { sessionStorage.setItem("rumbo.airportTab", t); } catch { /* sin almacenamiento */ }
};

/** Ficha del aeródromo en pestañas: Info, Clima, Cartas, NOTAM y Cámaras. */
export function AirportInfo({ a, tab }: { a: Airport; tab?: AirportTab }) {
  const icaoLike = /^[A-Z]{4}$/.test(a.ident);
  const chile = /^SC[A-Z0-9]{2}$/.test(a.ident);
  const aero = useAero(icaoLike ? a.ident : null, a.lat, a.lon);
  const tabs: { id: AirportTab; label: string; badge?: React.ReactNode }[] = [
    { id: "info", label: "Info" },
    ...(icaoLike ? [{ id: "clima" as const, label: "Clima", badge: <CatBadge cat={flightCatOf(aero.data)} /> }] : []),
    ...(chile ? [{ id: "cartas" as const, label: "Cartas" }] : []),
    ...(icaoLike ? [{
      id: "notam" as const, label: "NOTAM",
      badge: aero.data?.notams?.length ? <span className="rounded bg-warn/20 px-1.5 py-0.5 text-[11px] font-bold text-warn">{aero.data.notams.length}</span> : undefined,
    }] : []),
    ...(chile ? [{ id: "camaras" as const, label: "Cámaras" }] : []),
  ];
  const [picked, setPicked] = useState<AirportTab>(() => tab ?? readLastTab());
  const current = tabs.some((t) => t.id === picked) ? picked : "info";
  const choose = (t: AirportTab) => { saveLastTab(t); setPicked(t); };

  return (
    <div className="text-sm">
      <div role="tablist" className="sticky top-[var(--tabs-top,0px)] z-10 -mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-line bg-surface px-4 py-2">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={current === t.id} onClick={() => choose(t.id)}
            className={`flex min-h-11 shrink-0 grow items-center justify-center gap-1.5 rounded-xl px-3 text-[15px] font-semibold ${current === t.id ? "bg-accent text-bg" : "bg-surface-2 text-muted active:bg-surface-3"}`}>
            {t.label}{t.badge && <span className={current === t.id ? "rounded bg-surface" : ""}>{t.badge}</span>}
          </button>
        ))}
      </div>
      {current === "info" && <InfoTab a={a} />}
      {current === "clima" && <div className="space-y-3"><CtrVfrMinima a={a} metarRaw={aero.data?.metar?.raw} /><AeroInfo icao={a.ident} part="wx" aero={aero} /><RunwayWind a={a} metarRaw={aero.data?.metar?.raw} /><TransitionInfo icao={a.ident} metarRaw={aero.data?.metar?.raw} /></div>}
      {current === "notam" && <AeroInfo icao={a.ident} part="notam" aero={aero} />}
      {current === "cartas" && <AipCharts icao={a.ident} />}
      {current === "camaras" && <AeroCams icao={a.ident} />}
      <p className="mt-4 text-xs text-muted">Datos de OurAirports{chile ? ", la DGAC y el AIP de Chile" : ""}. Verifica siempre con la publicación oficial (AIP) y los NOTAM antes de volar.</p>
    </div>
  );
}

function InfoTab({ a }: { a: Airport }) {
  const { fix, settings } = useNav();
  const { airportExtras } = useOverlays();
  const extras = airportExtras[a.ident] ?? [];
  const declared = useAipRunways(a.ident);
  const aipFreqs = useAipFreqs(a.ident);
  const ad3 = useAipAd3(a.ident);
  // Datos de la DGAC (capa «Aeródromos de Chile») que repiten lo de arriba: no se muestran dos veces.
  // Elevación y pistas de la DGAC mandan sobre las de OurAirports cuando calzan.
  const dgac = extras.find((x) => x.props.desc.trim());
  const dgacRows = dgac ? dgac.props.desc.split("\n").map((line) => {
    const i = line.indexOf(":");
    return i < 0 ? null : [line.slice(0, i).trim(), line.slice(i + 1).trim()] as const;
  }).filter((x): x is readonly [string, string] => !!x) : [];
  const dgacVal = (k: string) => dgacRows.find(([key]) => key === k)?.[1];
  // Manda el AIP (AD 3.1); si no lo trae, la DGAC (KMZ); si no, OurAirports.
  const dgacElev = Number(dgacVal("Elevación (ft)")?.replace(/\D/g, "") || NaN);
  const elevFt = ad3?.elevFt ?? (Number.isFinite(dgacElev) && dgacElev > 0 ? dgacElev : a.elevFt);
  const orient = dgacVal("Orientación")?.split(/\s+-\s+/) ?? [];
  const dims = dgacVal("Dimensión (m)")?.split(/\s+-\s+/) ?? [];
  const normRwy = (n: string) => n.replace(/\b0(\d)/g, "$1").replace(/\s/g, "").split("/").sort().join("/");
  const dgacDim = new Map<string, string>();
  if (orient.length && orient.length === dims.length) orient.forEach((o, i) => dgacDim.set(normRwy(o), dims[i].replace(/\s*X\s*/i, " × ")));
  const aipDim = new Map<string, string>();
  for (const r of ad3?.rwys ?? []) if (r.len && r.wid) aipDim.set(normRwy(r.rwy), `${r.len} × ${r.wid}`);
  const dimOf = (n: string) => aipDim.has(normRwy(n)) ? [aipDim.get(normRwy(n)), "AIP"] as const
    : dgacDim.has(normRwy(n)) ? [dgacDim.get(normRwy(n)), "DGAC"] as const : null;
  // Aeródromo sin pistas en OurAirports: las del AIP.
  const runways: Runway[] = a.runways.length ? a.runways
    : (ad3?.rwys ?? []).map((r) => ({ name: r.rwy, lengthFt: r.len ? Math.round(r.len / 0.3048) : 0, surface: ad3?.sfc ?? "", hdg: null }));
  const rwyMatched = runways.length > 0 && runways.every((r) => dimOf(r.name));
  // «Información adicional» solo muestra lo que no está ya arriba: lo del AIP (marcado «(AIP)») se ve en su sección.
  const hidden = new Set(["Coordenadas", "Elevación (ft)", "Fuente", ...(rwyMatched ? ["Orientación", "Dimensión (m)"] : [])]);
  for (const [k] of dgacRows) if (k.endsWith("(AIP)")) hidden.add(k);
  if (dgacVal("Ciudad")?.toLowerCase() === a.city.toLowerCase()) hidden.add("Ciudad");
  if (ad3 && fuelsOf(ad3.ser).length) hidden.add("Combustible"); // ya está, del AIP, más arriba
  return (
    <div className="space-y-4">
      {/CLSD/.test(dgacVal("Uso") ?? "") && (
        <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm font-semibold text-bad">Aeródromo cerrado según la DGAC (uso: {dgacVal("Uso")}).</p>
      )}
      {(AIP_SUP[a.ident] ?? []).map((sup) => (
        <p key={sup.id} className="rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-sm">
          <span className="font-semibold text-warn">{sup.id}:</span> {sup.text}
        </p>
      ))}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Elevación" value={elevFt != null ? `${elevFt} ft` : "—"} />
        <Stat label="Distancia" value={fix ? `${distanceNm(fix, a).toFixed(1)} nm` : "—"} />
        <Stat label="Rumbo" value={fix ? `${fmt3(showCourse(bearingDeg(fix, a), fix, settings.magnetic !== false))}${settings.magnetic !== false ? "°M" : "°T"}` : "—"} />
      </div>
      <p className="font-mono text-xs text-muted">{formatCoord(a)} · Declinación {fmtVar(magVar(a))}</p>
      <SunInfo at={a} />
      {runways.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Pistas{declared && <span className="ml-1 normal-case tracking-normal">· distancias declaradas en metros ({declared.src})</span>}</h3>
          <ul className="divide-y divide-line rounded-xl bg-surface-2">
            {runways.map((r, i) => (
              <li key={i} className="px-3 py-2.5">
                <div className="flex justify-between gap-2">
                <span className="font-mono font-semibold">{r.name}</span>
                <span className="text-right text-muted">
                  {dimOf(r.name) ? <>{dimOf(r.name)![0]} m <span className="text-[10px] font-semibold text-accent">{dimOf(r.name)![1]}</span></>
                    : r.lengthFt ? `${r.lengthFt.toLocaleString("es")} ft · ${Math.round(r.lengthFt * 0.3048)} m` : ""}
                  {r.surface ? ` · ${r.surface}` : ""}
                </span>
                </div>
                {declared && r.name.split("/").some((e) => declaredFor(declared, e)) && (
                  <table className="mt-1.5 w-full text-right font-mono text-xs">
                    <thead className="text-[10px] text-muted"><tr><th className="text-left font-normal">RWY</th><th className="font-normal">TORA</th><th className="font-normal">TODA</th><th className="font-normal">ASDA</th><th className="font-normal">LDA</th></tr></thead>
                    <tbody>
                      {r.name.split("/").map((e) => {
                        const d = declaredFor(declared, e);
                        return d && (
                          <tr key={e}><td className="text-left font-semibold">{e}</td>{d.map((v, k) => <td key={k} className={k === 3 && v < d[0] ? "text-warn" : ""}>{v}</td>)}</tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {aipFreqs ? (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Frecuencias <span className="normal-case tracking-normal">· oficiales del AIP (ENR 4.1)</span></h3>
          <p className="mb-1.5 text-sm"><ServiceHours data={aipFreqs} at={a} /></p>
          <ul className="divide-y divide-line rounded-xl bg-surface-2">
            {aipFreqs.svc.map((s, i) => (
              <li key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="min-w-0">
                  <span className="block">{s.label}</span>
                  {s.call && <span className="block truncate text-xs text-muted">{[s.call, /^(H24|HR SER)?$/.test(s.hr) ? "" : s.hr].filter(Boolean).join(" · ")}</span>}
                </span>
                <span className="shrink-0 text-right font-mono text-base leading-tight">
                  {s.freqs.map((f) => <span key={f} className={`block ${f.endsWith("121.500") ? "text-xs text-muted" : ""}`}>{f.endsWith("121.500") ? `${f} emerg.` : f}</span>)}
                </span>
              </li>
            ))}
          </ul>
          {aipFreqs.notes.length > 0 && <p className="mt-1 text-xs text-muted">{aipFreqs.notes.join(" ")} (UTC; IVNO invierno, VRNO verano)</p>}
        </section>
      ) : a.freqs.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Frecuencias</h3>
          <ul className="divide-y divide-line rounded-xl bg-surface-2">
            {a.freqs.map((f, i) => (
              <li key={i} className="flex justify-between px-3 py-2.5">
                <span>{f.type}</span>
                <span className="font-mono text-base">{f.mhz.toFixed(3)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {ad3 && <AipAd3Info d={ad3} at={a} />}
      {dgac && dgacRows.some(([k]) => !hidden.has(k)) && (
        <section key={`${dgac.overlayId}:${dgac.props.fid}`}>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Información adicional <span className="normal-case tracking-normal">· DGAC, no publicada en el AIP</span></h3>
          <dl className="divide-y divide-line rounded-xl bg-surface-2">
            {dgacRows.filter(([k]) => !hidden.has(k)).map(([k, v]) => {
              const value = k === "Teléfono" ? <a href={`tel:+${v.replace(/\D/g, "")}`} className="text-accent">{v}</a>
                : k === "Correo" ? <a href={`mailto:${v}`} className="break-all text-accent">{v}</a> : v;
              return (
                <div key={k} className="flex justify-between gap-3 px-3 py-2">
                  <dt className="shrink-0 text-muted">{k}</dt>
                  <dd className="text-right">{value}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-3 py-2">
      <div className="text-[10px] tracking-wider text-muted uppercase">{label}</div>
      <div className="font-mono font-semibold">{value}</div>
    </div>
  );
}
