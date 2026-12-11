"use client";

import { useEffect, useState } from "react";
import type { LatLon } from "@/lib/geo";
import { hhmm, hhmmZ, sunTimes } from "@/lib/sun";

/** Crepúsculo civil y sol del día en un aeródromo (AIP GEN 2.7, tablas CCCM/FCCV). */
export function SunInfo({ at }: { at: LatLon }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date()); // eslint-disable-line react-hooks/set-state-in-effect -- la hora solo existe en el navegador
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  const s = sunTimes(now, at);
  const night = s.cccm && s.fccv ? now < s.cccm || now > s.fccv : false;
  const toFccv = s.fccv && !night ? Math.round((s.fccv.getTime() - now.getTime()) / 60000) : null;
  return (
    <section>
      <h3 className="mb-1.5 flex items-center justify-between text-xs font-semibold tracking-wider text-muted uppercase">
        <span>Sol hoy · hora local</span>
        {night ? <span className="normal-case tracking-normal text-warn">Ahora es de noche (VFR nocturno)</span>
          : toFccv != null && toFccv < 90 ? <span className="normal-case tracking-normal text-warn">Quedan {toFccv} min de luz civil</span> : null}
      </h3>
      <div className="grid grid-cols-4 gap-2 text-center">
        {([["CCCM", s.cccm], ["Salida", s.sunrise], ["Puesta", s.sunset], ["FCCV", s.fccv]] as const).map(([k, d]) => (
          <div key={k} className="rounded-xl bg-surface-2 px-1 py-2">
            <div className="text-[10px] tracking-wider text-muted uppercase">{k}</div>
            <div className="font-mono font-semibold">{hhmm(d)}</div>
            <div className="font-mono text-[10px] text-muted">{hhmmZ(d)}</div>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[11px] text-muted">
        CCCM y FCCV: comienzo y fin del crepúsculo civil (AIP Chile GEN 2.7). Entre FCCV y CCCM el vuelo VFR es nocturno y requiere las condiciones de la autoridad (ENR 1.2).
        {!s.cccm && " En esta fecha el crepúsculo civil no termina."}
      </p>
    </section>
  );
}

const dur = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")} min` : `${min} min`);

/** Hora de llegada estimada contra el fin del crepúsculo civil en el destino (y el comienzo en la salida). */
export function DaylightCheck({ dep, dest, destName, hours, departInH }: { dep: LatLon; dest: LatLon; destName: string; hours: number; departInH: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now()); // eslint-disable-line react-hooks/set-state-in-effect -- la hora solo existe en el navegador
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, []);
  if (now == null || !Number.isFinite(hours) || hours <= 0) return null;
  const off = new Date(now + departInH * 3600000);
  const eta = new Date(off.getTime() + hours * 3600000);
  const sDep = sunTimes(off, dep), sDest = sunTimes(eta, dest);
  const darkDep = sDep.cccm && sDep.fccv ? off < sDep.cccm || off > sDep.fccv : false;
  const darkArr = sDest.cccm && sDest.fccv ? eta < sDest.cccm || eta > sDest.fccv : false;
  const margin = sDest.fccv && !darkArr ? Math.round((sDest.fccv.getTime() - eta.getTime()) / 60000) : null;
  const bad = darkDep || darkArr;
  const tight = !bad && margin != null && margin < 30;
  return (
    <div className={`rounded-xl px-3 py-2 text-xs ${bad ? "bg-bad/15" : tight ? "bg-warn/15" : "bg-surface-2"}`}>
      <p>
        <span className="font-semibold">{departInH ? `Saliendo en ${departInH} h` : "Saliendo ahora"}</span>, llegada a {destName} ~<span className="font-mono font-semibold">{hhmm(eta)}</span>
        <span className="text-muted"> ({hhmmZ(eta)})</span> · FCCV allá <span className="font-mono">{hhmm(sDest.fccv)}</span>
      </p>
      {bad && (
        <p className="mt-0.5 font-semibold text-bad">
          {darkDep && darkArr ? "Salida y llegada de noche" : darkDep ? `La salida sería de noche (luz civil de ${hhmm(sDep.cccm)} a ${hhmm(sDep.fccv)})` : "Llegarías de noche, después del fin del crepúsculo civil"}.
          {" "}VFR nocturno solo con las condiciones de la DGAC (AIP ENR 1.2).
        </p>
      )}
      {!bad && margin != null && <p className={`mt-0.5 ${tight ? "font-semibold text-warn" : "text-good"}`}>{dur(margin)} de luz civil de margen al llegar.</p>}
    </div>
  );
}
