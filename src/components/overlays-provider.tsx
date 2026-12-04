"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useNav } from "./nav-provider";
import { zonesOnPath, type RouteZone } from "@/lib/route-zones";
import { parseKmlFile, type Overlay, type OverlayProps } from "@/lib/kml";
import { loadAirports } from "@/lib/airports";
import { distanceNm } from "@/lib/geo";
import { deleteOverlay, listOverlays, saveOverlay } from "@/lib/overlay-store";

/** Capas incluidas con la app, ya convertidas a GeoJSON (scripts/build-capas.mjs). */
const BUILTIN = [{ id: "aerodromos-chile", url: "/data/capas/aerodromos-chile.json" }];

/** Datos de una capa sobre un aeródromo que ya está en la base (se muestran en su ficha). */
export type AirportExtra = { overlayId: string; overlayName: string; props: OverlayProps };

type OverlaysState = {
  overlays: Overlay[];
  /** Puntos de capas que son un aeródromo de la base: no se dibujan aparte (evita duplicados). */
  mergedFids: Record<string, number[]>;
  airportExtras: Record<string, AirportExtra[]>;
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
        const parsed = (await res.json()) as Omit<Overlay, "id">;
        return { ...parsed, id: b.id, builtin: true } satisfies Overlay;
      }),
    ).then((l) => alive && setBuiltin(l)).catch((e) => console.error("Capas incluidas:", e));
    listOverlays()
      .then((l) => alive && setUser(l.map((o) => ({ ...o, data: { ...o.data, features: o.data.features.map((f, i) => ({ ...f, properties: { ...f.properties, fid: i } })) } }))))
      .catch(() => {});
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

  const overlays = useMemo(() => [...builtin, ...user], [builtin, user]);

  // Unir los aeródromos de las capas con los de la base: mismo OACI en el nombre
  // («SCTB - AD Tobalaba») o un punto a menos de ~0,8 NM de un aeródromo.
  const [merge, setMerge] = useState<{ mergedFids: Record<string, number[]>; airportExtras: Record<string, AirportExtra[]> }>({ mergedFids: {}, airportExtras: {} });
  useEffect(() => {
    let alive = true;
    if (!overlays.length) return;
    loadAirports().then((list) => {
      if (!alive) return;
      const byId = new Map(list.map((a) => [a.ident, a]));
      const mergedFids: Record<string, number[]> = {};
      const airportExtras: Record<string, AirportExtra[]> = {};
      for (const o of overlays) {
        for (const f of o.data.features as GeoJSON.Feature<GeoJSON.Geometry, OverlayProps>[]) {
          if (f.geometry.type !== "Point" || !f.properties) continue;
          const m = /^([A-Z]{4})\b/.exec(f.properties.name ?? "");
          const apt = m ? byId.get(m[1]) : undefined;
          if (!apt) continue;
          const [lon, lat] = f.geometry.coordinates as [number, number];
          if (distanceNm({ lat, lon }, apt) > 3) continue; // mismo OACI pero lejos: no es el mismo
          (mergedFids[o.id] ??= []).push(f.properties.fid);
          (airportExtras[apt.ident] ??= []).push({ overlayId: o.id, overlayName: o.name, props: f.properties });
        }
      }
      setMerge({ mergedFids, airportExtras });
    }).catch(() => {});
    return () => { alive = false; };
  }, [overlays]);

  const value = useMemo(() => ({ overlays, importFile, remove, ...merge }), [overlays, importFile, remove, merge]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Zonas que cruza la ruta planificada o el tramo Direct-To activo (sin repetir). */
export function useRouteZones(): RouteZone[] {
  const { overlays } = useOverlays();
  const { route, fix, target, settings } = useNav();
  const hidden = settings.hiddenLayers;
  // Recalcular el tramo Direct-To solo cuando el avión se mueve ~0,5 NM, no en cada fix.
  const fixKey = fix ? `${fix.lat.toFixed(2)},${fix.lon.toFixed(2)}` : "";
  return useMemo(() => {
    const seen = new Set<string>();
    const out: RouteZone[] = [];
    const add = (zs: RouteZone[]) => zs.forEach((z) => {
      const k = `${z.overlayId}:${z.fid}`;
      if (!seen.has(k)) { seen.add(k); out.push(z); }
    });
    add(zonesOnPath(overlays, route, hidden));
    if (fixKey && target) {
      const [lat, lon] = fixKey.split(",").map(Number);
      add(zonesOnPath(overlays, [{ lat, lon }, target], hidden));
    }
    return out;
  }, [overlays, route, hidden, fixKey, target]);
}
