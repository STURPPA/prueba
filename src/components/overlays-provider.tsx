"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { parseKmlFile, type Overlay } from "@/lib/kml";
import { deleteOverlay, listOverlays, saveOverlay } from "@/lib/overlay-store";

/** Capas incluidas con la app. */
const BUILTIN = [{ id: "finalcorto", url: "/data/capas/finalcorto.kmz", file: "finalcorto.kmz" }];

type OverlaysState = {
  overlays: Overlay[];
  importFile: (file: File) => Promise<Overlay>;
  remove: (id: string) => void;
};

const Ctx = createContext<OverlaysState | null>(null);

export function useOverlays() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useOverlays debe usarse dentro de OverlaysProvider");
  return c;
}

export function OverlaysProvider({ children }: { children: React.ReactNode }) {
  const [builtin, setBuiltin] = useState<Overlay[]>([]);
  const [user, setUser] = useState<Overlay[]>([]);

  useEffect(() => {
    let alive = true;
    Promise.all(
      BUILTIN.map(async (b) => {
        const res = await fetch(b.url);
        if (!res.ok) throw new Error(`${b.url}: ${res.status}`);
        const parsed = parseKmlFile(new Uint8Array(await res.arrayBuffer()), b.file);
        return { ...parsed, id: b.id, builtin: true } satisfies Overlay;
      }),
    ).then((l) => alive && setBuiltin(l)).catch((e) => console.error("Capas incluidas:", e));
    listOverlays().then((l) => alive && setUser(l)).catch(() => {});
    return () => { alive = false; };
  }, []);

  const importFile = useCallback(async (file: File) => {
    const parsed = parseKmlFile(new Uint8Array(await file.arrayBuffer()), file.name);
    if (!parsed.data.features.length) throw new Error("El archivo no tiene puntos, líneas ni zonas");
    const overlay: Overlay = { ...parsed, id: `u${Date.now().toString(36)}` };
    await saveOverlay(overlay).catch(() => {});
    setUser((u) => [...u, overlay]);
    return overlay;
  }, []);

  const remove = useCallback((id: string) => {
    deleteOverlay(id).catch(() => {});
    setUser((u) => u.filter((o) => o.id !== id));
  }, []);

  return <Ctx.Provider value={{ overlays: [...builtin, ...user], importFile, remove }}>{children}</Ctx.Provider>;
}
