"use client";

import type { Airport } from "@/lib/airports";
import { TYPE_LABEL } from "@/lib/airports";
import { bearingDeg, distanceNm, fmt3, formatCoord } from "@/lib/geo";
import { useNav } from "./nav-provider";
import { AipCharts } from "./aip-charts";
import { AeroInfo } from "./aero-info";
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

export function AirportInfo({ a }: { a: Airport }) {
  const { fix } = useNav();
  const { airportExtras } = useOverlays();
  const extras = airportExtras[a.ident] ?? [];
  return (
    <div className="space-y-4 text-sm">
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Elevación" value={a.elevFt != null ? `${a.elevFt} ft` : "—"} />
        <Stat label="Distancia" value={fix ? `${distanceNm(fix, a).toFixed(1)} nm` : "—"} />
        <Stat label="Rumbo" value={fix ? `${fmt3(bearingDeg(fix, a))}°` : "—"} />
      </div>
      <p className="font-mono text-xs text-muted">{formatCoord(a)}</p>
      {a.runways.length > 0 && (
        <section>
          <h3 className="mb-1.5 text-xs font-semibold tracking-wider text-muted uppercase">Pistas</h3>
          <ul className="divide-y divide-line rounded-xl bg-surface-2">
            {a.runways.map((r, i) => (
              <li key={i} className="flex justify-between px-3 py-2">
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
              <li key={i} className="flex justify-between px-3 py-2">
                <span>{f.type}</span>
                <span className="font-mono">{f.mhz.toFixed(3)}</span>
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
      {/^[A-Z]{4}$/.test(a.ident) && <AeroInfo icao={a.ident} lat={a.lat} lon={a.lon} />}
      {/^SC[A-Z0-9]{2}$/.test(a.ident) && <AeroCams icao={a.ident} />}
      <AipCharts icao={a.ident} />
      <p className="text-xs text-muted">Datos de OurAirports. Verifica siempre con la publicación oficial (AIP) antes de volar.</p>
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
