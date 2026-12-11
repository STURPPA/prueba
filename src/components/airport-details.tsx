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
      {current === "clima" && <AeroInfo icao={a.ident} part="wx" aero={aero} />}
      {current === "notam" && <AeroInfo icao={a.ident} part="notam" aero={aero} />}
      {current === "cartas" && <AipCharts icao={a.ident} />}
      {current === "camaras" && <AeroCams icao={a.ident} />}
      <p className="mt-4 text-xs text-muted">Datos de OurAirports. Verifica siempre con la publicación oficial (AIP) antes de volar.</p>
    </div>
  );
}

function InfoTab({ a }: { a: Airport }) {
  const { fix, settings } = useNav();
  const { airportExtras } = useOverlays();
  const extras = airportExtras[a.ident] ?? [];
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Elevación" value={a.elevFt != null ? `${a.elevFt} ft` : "—"} />
        <Stat label="Distancia" value={fix ? `${distanceNm(fix, a).toFixed(1)} nm` : "—"} />
        <Stat label="Rumbo" value={fix ? `${fmt3(showCourse(bearingDeg(fix, a), fix, settings.magnetic !== false))}${settings.magnetic !== false ? "°M" : "°T"}` : "—"} />
      </div>
      <p className="font-mono text-xs text-muted">{formatCoord(a)} · Declinación {fmtVar(magVar(a))}</p>
      {a.runways.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Pistas</h3>
          <ul className="divide-y divide-line rounded-xl bg-surface-2">
            {a.runways.map((r, i) => (
              <li key={i} className="flex justify-between px-3 py-2.5">
                <span className="font-mono font-semibold">{r.name}</span>
                <span className="text-muted">
                  {r.lengthFt ? `${r.lengthFt.toLocaleString("es")} ft · ${Math.round(r.lengthFt * 0.3048)} m` : ""}
                  {r.surface ? ` · ${r.surface}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {a.freqs.length > 0 && (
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
      {extras.filter((x) => x.props.desc.trim()).slice(0, 1).map((x) => (
        <section key={`${x.overlayId}:${x.props.fid}`}>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Información adicional</h3>
          <dl className="divide-y divide-line rounded-xl bg-surface-2">
            {x.props.desc.split("\n").map((line) => {
              const i = line.indexOf(":");
              if (i < 0) return null;
              const k = line.slice(0, i).trim(), v = line.slice(i + 1).trim();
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
      ))}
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
