"use client";

import { useMemo, useState } from "react";
import { nearest, toWaypoint, type Airport } from "@/lib/airports";
import { bearingDeg, fmt3, formatCoord, type LatLon } from "@/lib/geo";
import { showCourse } from "@/lib/magnetic";
import { useNav } from "./nav-provider";
import { useAirports } from "./use-airports";
import { Button, Sheet } from "./sheet";

/** Centros coordinadores de salvamento de la FACh y sus límites (AIP Chile GEN 3.6). */
const RCC = [
  { name: "Iquique", from: 0, to: 21 + 26 / 60, tel: "+56572791225", telTxt: "(56) 57 279 1225", cel: "+56979667596" },
  { name: "Antofagasta", from: 21 + 26 / 60, to: 29 + 10 / 60, tel: "+56552885016", telTxt: "(56) 55 288 5016", cel: "+56992198746" },
  { name: "Santiago", from: 29 + 10 / 60, to: 37.5, tel: "+56229768701", telTxt: "(56) 2 2976 8701", cel: "+56998746155" },
  { name: "Puerto Montt", from: 37.5, to: 48.75, tel: "+56652580042", telTxt: "(56) 65 258 0042", cel: null },
  { name: "Punta Arenas", from: 48.75, to: 91, tel: "+56612272144", telTxt: "(56) 61 227 2144", cel: null },
];
const RCC_PASCUA = { name: "Isla de Pascua", from: 0, to: 91, tel: "+56229760109", telTxt: "(56) 2 2976 0109", cel: null };

function rccFor(p: LatLon) {
  if (p.lon < -90) return RCC_PASCUA;
  const s = -p.lat;
  return RCC.find((r) => s >= r.from && s < r.to) ?? RCC[2];
}

type Tab = "mayday" | "intercep" | "senales";

/**
 * Tarjeta de emergencia: códigos del transpondedor (ENR 1.6), 121,5 MHz y el centro de salvamento
 * de la zona (GEN 3.6), aeródromo más cercano con Direct-To, mensaje MAYDAY armado con tu posición,
 * interceptación (ENR 1.12) y señales tierra-aire para sobrevivientes. Funciona sin conexión.
 */
export function EmergencyPanel({ altFt, onClose, onDirect }: { /** Altitud estimada de altímetro, la que espera el ATC; null: se usa la del GPS. */ altFt: number | null; onClose: () => void; onDirect: () => void }) {
  const { fix, settings, directTo } = useNav();
  const { airports } = useAirports();
  const [tab, setTab] = useState<Tab>("mayday");
  const magnetic = settings.magnetic !== false;
  const near = useMemo(() => (airports && fix ? nearest(fix, 3) : []), [airports, fix]);
  const ref = near[0];
  const rcc = rccFor(fix ?? { lat: -33.4, lon: -70.6 });
  // Solo se usan los datos del plan de vuelo si el piloto ya lo llenó (con matrícula).
  const fpl = settings.fpl?.id?.trim() ? settings.fpl : null;
  const callsign = fpl?.id.trim() || "(matrícula), (tipo)";
  // Posición respecto del aeródromo más cercano: radial desde el aeródromo hacia el avión.
  const fromRef = ref && fix ? `${Math.round(ref.distNm)} millas ${dirWord(showCourse(bearingDeg(ref.airport, fix), ref.airport, magnetic))} de ${ref.airport.ident}` : null;
  const altNow = altFt ?? fix?.altFt ?? null;
  const alt = altNow != null ? `${Math.round(altNow / 100) * 100} pies` : "(altitud)";

  return (
    <Sheet full title={<h2 className="truncate text-lg font-semibold text-bad">Emergencia</h2>} onClose={onClose}>
      <div className="mb-3 grid grid-cols-3 gap-2 text-center">
        <Code code="7700" label="Emergencia" />
        <Code code="7600" label="Falla de radio" />
        <Code code="7500" label="Interferencia ilícita" />
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2">
        <div className="rounded-xl bg-bad/15 px-3 py-2">
          <p className="text-[10px] tracking-wider text-muted uppercase">Frecuencia de emergencia</p>
          <p className="font-mono text-2xl font-bold">121.5</p>
          <p className="text-[11px] text-muted">Escucha permanente de los centros de alerta.</p>
        </div>
        <div className="rounded-xl bg-surface-2 px-3 py-2">
          <p className="text-[10px] tracking-wider text-muted uppercase">Salvamento · RCC {rcc.name}</p>
          <a href="tel:138" className="block font-mono text-2xl font-bold text-accent">138</a>
          <a href={`tel:${rcc.tel}`} className="block font-mono text-[11px] text-accent">{rcc.telTxt}</a>
          {rcc.cel && <a href={`tel:${rcc.cel}`} className="block font-mono text-[11px] text-accent">{rcc.cel.replace(/^\+56(\d)(\d{4})(\d{4})$/, "+56 $1 $2 $3")}</a>}
        </div>
      </div>

      <section className="mb-3 rounded-xl bg-surface-2 p-3">
        <h3 className="mb-1 text-xs font-semibold tracking-wider text-muted uppercase">Tu posición</h3>
        {fix ? (
          <>
            <p className="font-mono text-lg font-semibold">{formatCoord(fix)}</p>
            {fromRef && <p className="text-sm">{fromRef}</p>}
          </>
        ) : <p className="text-sm text-muted">Sin GPS: informa tu última posición conocida.</p>}
        {near.length > 0 && (
          <ul className="mt-2 divide-y divide-line overflow-hidden rounded-lg bg-surface">
            {near.map(({ airport: a, distNm, brg }) => (
              <li key={a.ident} className="flex items-center gap-2 px-2.5 py-2">
                <span className="w-16 shrink-0 font-mono text-sm font-bold">{a.ident}</span>
                <span className="min-w-0 flex-1 truncate text-xs text-muted">{a.name}</span>
                <span className="shrink-0 text-right font-mono text-xs">{distNm.toFixed(1)} nm · {fmt3(showCourse(brg, fix!, magnetic))}{magnetic ? "°M" : "°T"}</span>
                <button onClick={() => { directTo(toWaypoint(a as Airport)); onDirect(); }}
                  className="min-h-10 shrink-0 rounded-lg bg-route px-3 text-sm font-bold text-white active:opacity-80">D→</button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mb-3 grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1 text-sm font-semibold">
        {([["mayday", "MAYDAY"], ["intercep", "Interceptación"], ["senales", "Señales"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-lg py-2 ${tab === id ? "bg-surface text-text shadow" : "text-muted"}`}>{label}</button>
        ))}
      </div>

      {tab === "mayday" && (
        <section className="space-y-2 text-sm">
          <p className="rounded-xl bg-surface-2 p-3 font-mono leading-relaxed">
            MAYDAY, MAYDAY, MAYDAY, (dependencia), {callsign}{fpl?.type ? `, ${fpl.type}` : ""}, (naturaleza de la emergencia), (intenciones),
            {" "}{fix ? `posición ${fromRef ?? formatCoord(fix)}` : "(posición)"}, {alt}{fpl?.persons ? `, ${fpl.persons} personas a bordo` : ", (personas a bordo)"}.
          </p>
          <p className="text-xs text-muted">
            Transmite primero en la frecuencia en uso; si no hay respuesta, en 121.5. Pon 7700 salvo que el ATC te haya asignado otro código (AIP ENR 1.6).
            La altitud es aproximada: di la de tu altímetro. La matrícula, el tipo y las personas a bordo salen del plan de vuelo de la ruta.
          </p>
          <div className="rounded-xl bg-surface-2 p-3">
            <p className="font-semibold">Falla de radio</p>
            <p className="text-xs">Pon 7600 y sigue los procedimientos establecidos (ENR 1.6). En VMC: sigue en VMC, aterriza en el aeródromo adecuado más cercano e informa tu llegada al ATS por el medio más rápido (Reglamento del Aire, OACI Anexo 2).</p>
          </div>
        </section>
      )}

      {tab === "intercep" && (
        <section className="space-y-3 text-sm">
          <ol className="list-decimal space-y-1 rounded-xl bg-surface-2 p-3 pl-7">
            <li>Sigue de inmediato las instrucciones de la aeronave interceptora y responde a sus señales.</li>
            <li>Avisa, si puedes, a la dependencia ATS.</li>
            <li>Llama en <b>121.5</b> indicando tu identidad y el tipo de vuelo (si no hay contacto, en 243 MHz).</li>
            <li>Pon <b>7700</b> en el transpondedor, salvo otra instrucción del ATS.</li>
          </ol>
          <table className="w-full overflow-hidden rounded-xl bg-surface-2 text-xs">
            <thead className="text-left text-muted"><tr><th className="p-2">Interceptor</th><th className="p-2">Significa</th><th className="p-2">Tú respondes</th></tr></thead>
            <tbody className="divide-y divide-line align-top">
              <tr><td className="p-2">Alabea delante (por la izquierda) y vira lento</td><td className="p-2 font-semibold">Interceptado. Sígame</td><td className="p-2">Alabear, destellar luces de navegación y seguirlo</td></tr>
              <tr><td className="p-2">Se aleja bruscamente con viraje ascendente de 90° o más</td><td className="p-2 font-semibold">Prosiga</td><td className="p-2">Alabear</td></tr>
              <tr><td className="p-2">Tren abajo, faros encendidos, sobrevuela la pista</td><td className="p-2 font-semibold">Aterrice aquí</td><td className="p-2">Tren abajo, faros encendidos, seguirlo y aterrizar si es seguro</td></tr>
            </tbody>
          </table>
          <div className="rounded-xl bg-surface-2 p-3 text-xs">
            <p className="mb-1 font-semibold">Frases (dilas dos veces)</p>
            <p className="font-mono">CALL SIGN (kol-sain) · WILCO (uil-co) · CAN NOT · REPEAT (ri-pit) · AM LOST · MAYDAY (meidei) · HIJACK (jai-chak) · LAND (lugar) · DESCEND (dissend)</p>
            <p className="mt-1 font-mono text-muted">Del interceptor: FOLLOW = sígame · DESCEND = descienda para aterrizar · PROCEED = puede proseguir</p>
          </div>
          <p className="text-[11px] text-muted">AIP Chile ENR 1.12, interceptación de aeronaves civiles.</p>
        </section>
      )}

      {tab === "senales" && (
        <section className="space-y-3 text-sm">
          <div className="rounded-xl bg-surface-2 p-3">
            <p className="mb-2 font-semibold">Señales tierra-aire para sobrevivientes</p>
            <div className="grid grid-cols-5 gap-2 text-center">
              {([["V", "Necesitamos ayuda"], ["X", "Ayuda médica"], ["N", "No"], ["Y", "Sí"], ["↑", "Vamos en esta dirección"]] as const).map(([s, m]) => (
                <div key={s} className="rounded-lg bg-surface p-2"><p className="font-mono text-2xl font-bold">{s}</p><p className="text-[10px] leading-tight text-muted">{m}</p></div>
              ))}
            </div>
            <p className="mt-2 text-[11px] text-muted">Hazlas de 2,5 m o más y que contrasten con el suelo (OACI Anexo 12). Código del AIP Chile GEN 3.6, apéndice A.</p>
          </div>
          <div className="rounded-xl bg-surface-2 p-3 text-xs">
            <p className="mb-2 text-sm font-semibold">Señales luminosas de la torre</p>
            <table className="w-full">
              <thead className="text-left text-muted"><tr><th className="pb-1">Luz</th><th className="pb-1">En vuelo</th><th className="pb-1">En tierra</th></tr></thead>
              <tbody className="divide-y divide-line align-top">
                <tr><td className="py-1 font-semibold text-good">Verde fija</td><td>Autorizado a aterrizar</td><td>Autorizado a despegar</td></tr>
                <tr><td className="py-1 font-semibold text-good">Verde a destellos</td><td>Regrese para aterrizar</td><td>Autorizado a rodar</td></tr>
                <tr><td className="py-1 font-semibold text-bad">Roja fija</td><td>Ceda el paso y siga en circuito</td><td>Alto</td></tr>
                <tr><td className="py-1 font-semibold text-bad">Roja a destellos</td><td>Aeródromo peligroso, no aterrice</td><td>Despeje el área de aterrizaje</td></tr>
                <tr><td className="py-1 font-semibold">Blanca a destellos</td><td>Aterrice aquí y vaya a la plataforma</td><td>Regrese al punto de partida</td></tr>
              </tbody>
            </table>
            <p className="mt-2 text-[11px] text-muted">Reglamento del Aire (OACI Anexo 2, apéndice 1). Acusa recibo alabeando de día o destellando luces de noche.</p>
          </div>
        </section>
      )}
      <Button className="mt-3 w-full" onClick={onClose}>Cerrar</Button>
    </Sheet>
  );
}

function Code({ code, label }: { code: string; label: string }) {
  return (
    <div className="rounded-xl bg-surface-2 px-1 py-2">
      <p className="font-mono text-2xl font-bold">{code}</p>
      <p className="text-[11px] leading-tight text-muted">{label}</p>
    </div>
  );
}

/** Punto cardinal (16) de un rumbo, para leer la posición por radio. */
function dirWord(deg: number): string {
  const n = ["al norte", "al nornoreste", "al noreste", "al estenoreste", "al este", "al estesureste", "al sureste", "al sursureste", "al sur", "al sursuroeste", "al suroeste", "al oestesuroeste", "al oeste", "al oestenoroeste", "al noroeste", "al nornoroeste"];
  return `${n[Math.round(deg / 22.5) % 16]} (${fmt3(deg)}°)`;
}
