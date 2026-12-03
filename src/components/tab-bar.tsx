"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconCompass, IconMap, IconPlane, IconUser, IconUsers } from "./icons";

const TABS = [
  { href: "/", label: "Mapa", Icon: IconMap },
  { href: "/explorar", label: "Explorar", Icon: IconCompass },
  { href: "/vuelo", label: "Vuelos", Icon: IconPlane },
  { href: "/comunidad", label: "Comunidad", Icon: IconUsers },
  { href: "/perfil", label: "Perfil", Icon: IconUser },
] as const;

export function TabBar() {
  const path = usePathname();
  return (
    <nav className="pb-safe relative z-40 shrink-0 border-t border-line bg-bg md:order-first md:w-20 md:border-t-0 md:border-r md:pt-3 md:pb-0">
      <ul className="flex md:flex-col md:gap-1">
        {TABS.map(({ href, label, Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <li key={href} className="flex-1">
              <Link href={href} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium md:py-3 ${active ? "text-accent" : "text-muted"}`}>
                <Icon width={22} height={22} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
