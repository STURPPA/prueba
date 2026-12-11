"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
    <nav className="pb-safe relative z-40 shrink-0 border-t border-line bg-bg md:order-first md:w-[88px] md:border-t-0 md:border-r md:pt-3 md:pb-0">
      <ul className="flex md:flex-col md:gap-1">
        {TABS.map(({ href, label, Icon, also }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href) || also.some((h) => path.startsWith(h));
          return (
            <li key={href} className="flex-1">
              <Link href={href} className={`flex flex-col items-center gap-1 py-2 text-[11px] font-semibold md:mx-1.5 md:rounded-xl md:py-3 md:text-xs ${active ? "text-accent md:bg-accent/15" : "text-muted"}`}>
                <Icon width={24} height={24} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
