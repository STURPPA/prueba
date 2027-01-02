"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./app-icon";
import { IconBook, IconCompass, IconGear, IconMap } from "./icons";

// Nombres como en los EFB. «Comunidad» (aún sin contenido) quedó dentro de Ajustes.
const TABS = [
  { href: "/", label: "Mapa", Icon: IconMap, also: [] },
  { href: "/explorar", label: "Aeródromos", Icon: IconCompass, also: [] },
  { href: "/vuelo", label: "Bitácora", Icon: IconBook, also: [] },
  { href: "/perfil", label: "Ajustes", Icon: IconGear, also: ["/comunidad"] },
] as const;

export function TabBar() {
  const path = usePathname();
  return (
    <nav className="pb-safe relative z-40 shrink-0 border-t border-line bg-bg md:order-first md:w-[92px] md:border-t-0 md:border-r md:pt-[max(1rem,env(safe-area-inset-top))] md:pb-0">
      <div className="mx-auto mb-5 hidden size-12 overflow-hidden rounded-[22%] md:block"><Logo size={48} gradientId="fwf-cielo-barra" /></div>
      <ul className="flex md:flex-col md:gap-2">
        {TABS.map(({ href, label, Icon, also }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href) || also.some((h) => path.startsWith(h));
          return (
            <li key={href} className="flex-1">
              <Link href={href} className={`flex flex-col items-center gap-0.5 pt-1.5 pb-1 text-xs font-semibold md:gap-1 md:py-1.5 ${active ? "text-text" : "text-muted"}`}>
                <span className={`flex h-8 w-15 items-center justify-center rounded-full transition-colors ${active ? "bg-accent text-bg" : ""}`}><Icon width={23} height={23} /></span>
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
