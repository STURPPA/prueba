"use client";

import { useEffect, useState } from "react";
import { mainFreq, type AipFreqs } from "@/lib/aip";
import { serviceStatus, tibaFreq } from "@/lib/atc-hours";
import type { LatLon } from "@/lib/geo";

const NAME: Record<string, string> = { TWR: "Torre", AFIS: "AFIS", APP: "Aproximación", FSS: "Radio" };
export const when = (d: Date) => {
  const sameDay = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("es-CL", { ...(sameDay ? {} : { weekday: "short" }), hour: "2-digit", minute: "2-digit", hour12: false });
};

/** Hora actual que se renueva cada minuto (el estado de la torre cambia solo). */
export function useNow() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date()); // eslint-disable-line react-hooks/set-state-in-effect
    const t = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** «Torre abierta hasta 21:14» / «Torre cerrada · abre 08:30 · fuera de horario TIBA 118.3». */
export function ServiceHours({ data, at, compact }: { data: AipFreqs[string] | undefined; at: LatLon; compact?: boolean }) {
  const now = useNow();
  const svc = mainFreq(data);
  if (!data || !svc || !now) return null;
  const st = serviceStatus(data.notes, svc.hr, at, now);
  if (!st) return null;
  const name = NAME[svc.ser] ?? svc.label;
  const tiba = tibaFreq(data.notes);
  const text = st.kind === "h24" ? `${name} H24`
    : st.kind === "open" ? `${name} abierta hasta ${when(st.until)}`
    : st.kind === "request" ? `${name} a pedido (O/R)`
    : `${name} cerrada${st.opens ? ` · abre ${when(st.opens)}` : ""}${tiba && !compact ? ` · fuera de horario TIBA ${tiba}` : ""}`;
  const color = st.kind === "open" || st.kind === "h24" ? "text-good" : "text-warn";
  return <span className={`${color} ${compact ? "" : "font-semibold"}`}>{text}</span>;
}
