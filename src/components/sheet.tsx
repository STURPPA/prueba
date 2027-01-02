"use client";

import { useRef, useState } from "react";
import { IconClose } from "./icons";

/** Cuánto hay que bajar el panel con el dedo para que se cierre. */
const CLOSE_PX = 90;

/**
 * Panel sobre el mapa. En el celular sube desde abajo y se cierra arrastrando el encabezado o con la ✕.
 * En iPad y PC, «full» ocupa todo el alto a la derecha del mapa (ficha de aeródromo), bajo la barra de instrumentos.
 */
export function Sheet({ title, onClose, children, tall, full, actions }: {
  title: React.ReactNode; onClose: () => void; children: React.ReactNode; tall?: boolean; full?: boolean; actions?: React.ReactNode;
}) {
  const startY = useRef<number | null>(null);
  const [dy, setDy] = useState(0);
  const end = (close: boolean) => {
    startY.current = null;
    if (close && dy > CLOSE_PX) onClose(); else setDy(0);
  };
  return (
    // Sin desenfoque de fondo a propósito: atraparía al visor de cartas, que va a pantalla completa desde adentro.
    <div style={dy ? { transform: `translateY(${dy}px)` } : undefined}
      className={`sheet-in pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex flex-col rounded-t-3xl border-t border-line bg-surface shadow-2xl md:inset-x-auto md:right-3 md:bottom-3 md:rounded-3xl md:border ${
      full ? "max-h-[calc(100%-var(--bar-h,110px)-6px)] md:top-[calc(var(--bar-h,110px)+12px)] md:max-h-none md:w-[480px]" : tall ? "max-h-[75%] md:w-[440px]" : "max-h-[60%] md:w-[440px]"}`}>
      <div className="touch-none md:touch-auto"
        onPointerDown={(e) => {
          if (window.matchMedia("(min-width: 768px)").matches || (e.target as HTMLElement).closest("button, a, input")) return;
          startY.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => { if (startY.current != null) setDy(Math.max(0, e.clientY - startY.current)); }}
        onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
        <div aria-hidden className="mx-auto mt-2 h-1 w-10 rounded-full bg-surface-3 md:hidden" />
        <div className="flex items-center justify-between gap-3 px-5 pt-2 pb-3 md:pt-4">
          <div className="min-w-0 flex-1">{typeof title === "string" ? <h2 className="truncate text-xl font-bold">{title}</h2> : title}</div>
          <button onClick={onClose} className="-mr-1 flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-muted active:bg-surface-3" aria-label="Cerrar">
            <IconClose width={20} height={20} />
          </button>
        </div>
      </div>
      {actions && <div className="px-4 pb-3">{actions}</div>}
      <div className="pb-safe min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
    </div>
  );
}

export function Button({ children, onClick, variant = "default", className = "", disabled }: {
  children: React.ReactNode; onClick?: () => void; variant?: "default" | "primary" | "route" | "danger" | "ghost"; className?: string; disabled?: boolean;
}) {
  const styles = {
    default: "bg-surface-2 active:bg-surface-3",
    primary: "bg-accent text-bg active:opacity-80",
    route: "bg-route text-on-route active:opacity-80",
    danger: "bg-bad/15 text-bad active:bg-bad/25",
    ghost: "text-muted active:bg-surface-2",
  }[variant];
  return (
    <button onClick={onClick} disabled={disabled}
      className={`flex items-center justify-center gap-2 min-h-11 rounded-xl px-4 py-2.5 text-[15px] font-semibold disabled:opacity-40 ${styles} ${className}`}>
      {children}
    </button>
  );
}
