"use client";

import { usePathname } from "next/navigation";
import { MapScreen } from "./map-screen";
import { TabBar } from "./tab-bar";
import { ProcedurePrompt } from "./proc-picker";
import { Welcome } from "./welcome";
import { AirwayAuto } from "./airway-auto";
import { LegAltAuto } from "./leg-alt-auto";

/** El mapa vive en el layout para no recrearse al cambiar de pestaña. */
export function AppShell({ children }: { children: React.ReactNode }) {
  const onMap = usePathname() === "/";
  return (
    <div className="flex h-full flex-col md:flex-row">
      <div className="relative min-h-0 flex-1">
        <MapScreen visible={onMap} />
        {!onMap && <div className="absolute inset-0 overflow-y-auto bg-bg">{children}</div>}
      </div>
      <TabBar />
      <ProcedurePrompt />
      <Welcome />
      <AirwayAuto />
      <LegAltAuto />
    </div>
  );
}
