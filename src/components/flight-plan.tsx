"use client";

import { useEffect, useMemo, useState } from "react";
import { loadAipTransition } from "@/lib/aip";
import { buildFpl, DEFAULT_FPL, type FplAircraft } from "@/lib/fpl";
import { useNav, type Waypoint } from "./nav-provider";
import { Button } from "./sheet";

/** Plan de vuelo OACI armado con la ruta, para copiar y presentar (AIP Chile ENR 1.10). */
export function FlightPlanPanel({ route, legAlt, vfr, eetHours, departInH }: { route: Waypoint[]; legAlt: number[]; vfr: boolean; eetHours: number; departInH: number }) {
  const { settings, updateSettings } = useNav();
  const ac = { ...DEFAULT_FPL, ...settings.fpl };
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [eobtLocal, setEobtLocal] = useState("");
  const [ta, setTa] = useState(10000);
  const depIcao = route[0]?.ident;
  useEffect(() => {
    if (!depIcao) return;
    let alive = true;
    loadAipTransition().then((all) => alive && all[depIcao] && setTa(all[depIcao])).catch(() => {});
    return () => { alive = false; };
  }, [depIcao]);
  const set = (patch: Partial<FplAircraft>) => updateSettings({ fpl: { ...ac, ...patch } });

  // EOBT: la hora elegida, o ahora + la salida del viento en ruta, redondeada a 5 min.
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (!open) return;
    setNow(Date.now()); // eslint-disable-line react-hooks/set-state-in-effect -- la hora solo existe en el navegador
    const t = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(t);
  }, [open]);
  const eobt = useMemo(() => {
    if (now == null) return null;
    if (eobtLocal) {
      const [h, m] = eobtLocal.split(":").map(Number);
      const d = new Date(now);
      d.setHours(h, m, 0, 0);
      if (d.getTime() < now - 3600000) d.setDate(d.getDate() + 1);
      return d;
    }
    const base = new Date(now + departInH * 3600000);
    base.setMinutes(Math.ceil(base.getMinutes() / 5) * 5, 0, 0);
    return base;
  }, [now, eobtLocal, departInH]);

  const fpl = eobt ? buildFpl({ ac, route, vfr, tasKt: settings.plannedTas || 100, altFt: settings.plannedAltFt || 4500, legAlt, taFt: ta, eobt, eetHours }) : null;
  const field = "mt-0.5 w-full rounded-md bg-surface px-2 py-1.5 font-mono text-sm uppercase outline-none";

  return (
    <section className="rounded-xl bg-surface-2 p-3">
      <button className="flex w-full items-center justify-between text-left" onClick={() => setOpen((o) => !o)}>
        <span className="text-xs font-semibold tracking-wider text-muted uppercase">Plan de vuelo (FPL)</span>
        <span className="text-sm font-semibold text-accent">{open ? "Ocultar" : "Armar"}</span>
      </button>
      {open && fpl && eobt && (
        <div className="mt-2 space-y-2 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <label><span className="text-muted">Matrícula</span><input className={field} value={ac.id} placeholder="CCABC" onChange={(e) => set({ id: e.target.value })} /></label>
            <label><span className="text-muted">Tipo OACI</span><input className={field} value={ac.type} onChange={(e) => set({ type: e.target.value })} /></label>
            <label><span className="text-muted">Estela</span>
              <select className={field} value={ac.wake} onChange={(e) => set({ wake: e.target.value as FplAircraft["wake"] })}>
                <option value="L">L</option><option value="M">M</option><option value="H">H</option>
              </select>
            </label>
            <label><span className="text-muted">Equipo</span><input className={field} value={ac.equip} onChange={(e) => set({ equip: e.target.value })} /></label>
            <label><span className="text-muted">Autonomía</span><input className={field} value={ac.endurance} inputMode="numeric" placeholder="HHMM" onChange={(e) => set({ endurance: e.target.value.replace(/\D/g, "").slice(0, 4) })} /></label>
            <label><span className="text-muted">Personas</span><input className={field} value={ac.persons} inputMode="numeric" onChange={(e) => set({ persons: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></label>
            <label><span className="text-muted">Salida (hora local)</span><input type="time" className={field} value={eobtLocal || `${String(eobt.getHours()).padStart(2, "0")}:${String(eobt.getMinutes()).padStart(2, "0")}`} onChange={(e) => setEobtLocal(e.target.value)} /></label>
            <label><span className="text-muted">Alternativo</span><input className={field} value={ac.altn} placeholder="OACI" onChange={(e) => set({ altn: e.target.value.slice(0, 4) })} /></label>
            <label><span className="text-muted">Piloto</span><input className={field} value={ac.pilot} onChange={(e) => set({ pilot: e.target.value })} /></label>
          </div>
          <label className="block"><span className="text-muted">Observaciones (RMK)</span><input className={field} value={ac.rmk} onChange={(e) => set({ rmk: e.target.value })} /></label>
          <pre className="overflow-x-auto rounded-lg bg-surface p-2.5 font-mono text-[12px] leading-relaxed whitespace-pre-wrap text-text">{fpl.text}</pre>
          {fpl.missing.length > 0 && <p className="text-warn">Falta: {fpl.missing.join(", ")}.</p>}
          <Button className="w-full" onClick={() => { navigator.clipboard?.writeText(fpl.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }).catch(() => {}); }}>
            {copied ? "Copiado ✓" : "Copiar plan de vuelo"}
          </Button>
          <p className="text-[11px] text-muted">
            {vfr ? "VFR" : "IFR"} · velocidad y nivel del plan de la ruta · EOBT {String(eobt.getUTCHours()).padStart(2, "0")}{String(eobt.getUTCMinutes()).padStart(2, "0")} UTC.
            AIP Chile ENR 1.10: preséntalo a la ARO al menos 30 min antes de salir; vale 2 h desde la EOBT. Revísalo antes de enviarlo.
          </p>
        </div>
      )}
    </section>
  );
}
