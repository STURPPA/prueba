"use client";

import { useNav } from "./nav-provider";
import { linkText, type LinkRole } from "@/lib/phone-link";

const ROLES: [LinkRole, string][] = [["off", "No usar"], ["send", "Enviar (iPhone)"], ["receive", "Recibir (iPad)"]];

/** Ajustes: pasar el GPS del iPhone a un iPad sin GPS. Solo en la app instalada. */
export function PhoneLinkSettings() {
  const { link, setLinkRole } = useNav();
  if (!link) return null;
  return (
    <section className="space-y-2 rounded-xl bg-surface-2 p-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold tracking-wider text-muted uppercase">GPS del iPhone en el iPad</p>
        {link.role !== "off" && (
          <span role="status" className={`text-right text-xs font-semibold ${link.state === "ok" ? "text-good" : "text-warn"}`}>{linkText(link)}</span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface p-1">
        {ROLES.map(([role, label]) => (
          <button key={role} onClick={() => setLinkRole(role)} aria-pressed={link.role === role}
            className={`min-h-11 rounded-lg px-1 text-sm font-semibold ${link.role === role ? "bg-accent text-bg" : "text-muted"}`}>
            {label}
          </button>
        ))}
      </div>
      <p className="text-xs text-muted">
        {link.role === "send"
          ? "Este equipo manda su GPS al iPad, también con la pantalla bloqueada. No cierres FlyWithFer deslizándola hacia arriba. Gasta más batería."
          : link.role === "receive"
            ? "El mapa usa solo el GPS del iPhone. En el iPhone, abre FlyWithFer y elige «Enviar»."
            : "Para un iPad sin GPS: elige «Enviar» en el iPhone y «Recibir» en el iPad. Ambos necesitan la app instalada."}
        {" "}Va por Bluetooth, así que no usa internet y puedes compartir el Wi‑Fi del iPhone a la vez.
      </p>
    </section>
  );
}
