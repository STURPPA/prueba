"use client";

import { IconClose } from "./icons";

/** Panel inferior deslizable simple, sobre el mapa y sobre la barra de pestañas. */
export function Sheet({ title, onClose, children, tall }: { title: React.ReactNode; onClose: () => void; children: React.ReactNode; tall?: boolean }) {
  return (
    <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-30 flex flex-col rounded-t-2xl border-t border-line bg-surface shadow-2xl md:inset-x-auto md:right-4 md:bottom-4 md:w-[420px] md:rounded-2xl md:border"
      style={{ maxHeight: tall ? "75%" : "60%" }}>
      <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-2">
        <div className="min-w-0 flex-1">{typeof title === "string" ? <h2 className="truncate text-lg font-semibold">{title}</h2> : title}</div>
        <button onClick={onClose} className="rounded-full bg-surface-2 p-2 text-muted active:bg-surface-3" aria-label="Cerrar">
          <IconClose width={18} height={18} />
        </button>
      </div>
      <div className="pb-safe min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
    </div>
  );
}

export function Button({ children, onClick, variant = "default", className = "", disabled }: {
  children: React.ReactNode; onClick?: () => void; variant?: "default" | "route" | "danger" | "ghost"; className?: string; disabled?: boolean;
}) {
  const styles = {
    default: "bg-surface-2 active:bg-surface-3",
    route: "bg-route text-white active:opacity-80",
    danger: "bg-bad/15 text-bad active:bg-bad/25",
    ghost: "text-muted active:bg-surface-2",
  }[variant];
  return (
    <button onClick={onClick} disabled={disabled}
      className={`flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-40 ${styles} ${className}`}>
      {children}
    </button>
  );
}
