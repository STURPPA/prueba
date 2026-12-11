"use client";

import { useRef, useState } from "react";
import { MAP_STYLES } from "@/lib/map-styles";
import { useNav, type MapStyleId } from "./nav-provider";
import { useOverlays } from "./overlays-provider";
import { Sheet } from "./sheet";
import { IconTrash } from "./icons";
import { ChartOverlaySettings } from "./chart-overlay-controls";

export function LayersPanel({ onClose }: { onClose: () => void }) {
  const { settings, updateSettings } = useNav();
  const { overlays, importFile, remove } = useOverlays();
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const hidden = new Set(settings.hiddenLayers ?? []);

  const toggle = (key: string, show: boolean) => {
    const next = new Set(hidden);
    if (show) next.delete(key); else next.add(key);
    updateSettings({ hiddenLayers: [...next] });
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    try {
      const o = await importFile(f);
      setMsg({ ok: true, text: `«${o.name}» importada: ${o.data.features.length} elementos en ${o.folders.length} carpetas.` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message || "No se pudo leer el archivo" });
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <Sheet title="Capas" onClose={onClose} tall>
      <h3 className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Mapa base</h3>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {(Object.keys(MAP_STYLES) as MapStyleId[]).map((id) => (
          <button key={id} onClick={() => updateSettings({ mapStyle: id })}
            className={`rounded-xl border px-3 py-2.5 text-sm font-semibold ${settings.mapStyle === id ? "border-accent bg-accent/10 text-accent" : "border-line bg-surface-2"}`}>
            {MAP_STYLES[id].label}
          </button>
        ))}
      </div>
      <Check label="Aeródromos pequeños e hidrobases (OurAirports)" checked={settings.showAirstrips} onChange={(v) => updateSettings({ showAirstrips: v })} />
      <Check label="Puntos significativos del AIP Chile (fijos y waypoints)" checked={settings.showAipPoints} onChange={(v) => updateSettings({ showAipPoints: v })} />
      <Check label="Anillo de planeo: hasta dónde llegas sin motor y qué campos quedan dentro" checked={settings.glideRing} onChange={(v) => updateSettings({ glideRing: v })} />
      <ChartOverlaySettings />

      <h3 className="mt-5 mb-2 text-xs font-semibold tracking-wider text-muted uppercase">Capas de Google Earth (KML/KMZ)</h3>
      <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1 text-sm font-semibold">
        {([["ruta", "Zonas de mi ruta"], ["todas", "Todas las zonas"]] as const).map(([v, label]) => (
          <button key={v} onClick={() => updateSettings({ zoneMode: v })}
            className={`rounded-lg px-2 py-2 ${settings.zoneMode === v ? "bg-accent text-bg" : "text-muted"}`}>{label}</button>
        ))}
      </div>
      <p className="mb-3 text-xs text-muted">
        {settings.zoneMode === "ruta"
          ? "Las zonas aparecen solas cuando tu ruta o tu Direct-To pasa por ellas (o a menos de 1 nm). Los puntos se ven siempre."
          : "Se muestran todas las zonas de las carpetas activas."}
      </p>
      <div className="space-y-3">
        {overlays.map((o) => (
          <div key={o.id} className="overflow-hidden rounded-xl bg-surface-2">
            <div className="flex items-center gap-2 border-b border-line px-3 py-2.5">
              <input type="checkbox" className="size-5 accent-[var(--color-accent)]" checked={!hidden.has(o.id)} onChange={(e) => toggle(o.id, e.target.checked)} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{o.name}</span>
                <span className="block text-xs text-muted">{o.data.features.length} elementos{o.builtin ? " · incluida" : ""}</span>
              </span>
              {!o.builtin && (
                <button onClick={() => remove(o.id)} className="p-1.5 text-bad" aria-label={`Quitar ${o.name}`}><IconTrash width={18} height={18} /></button>
              )}
            </div>
            {!hidden.has(o.id) && (
              <ul className="divide-y divide-line">
                {o.folders.map((f) => (
                  <li key={f}>
                    <label className="flex items-center gap-3 px-3 py-2 pl-10 text-sm">
                      <input type="checkbox" className="size-4 accent-[var(--color-accent)]" checked={!hidden.has(`${o.id}::${f}`)} onChange={(e) => toggle(`${o.id}::${f}`, e.target.checked)} />
                      <span className="inline-block size-2.5 shrink-0 rounded-full" style={{ background: folderColor(o.data, f) }} />
                      <span className="min-w-0 flex-1 truncate">{f}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
        {overlays.length === 0 && <p className="text-sm text-muted">Cargando capas…</p>}
      </div>

      <input ref={fileRef} type="file" accept=".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz" className="hidden"
        onChange={(e) => onFile(e.target.files?.[0])} />
      <button onClick={() => fileRef.current?.click()}
        className="mt-3 w-full rounded-xl border border-dashed border-line px-4 py-3 text-sm font-semibold text-accent active:bg-surface-2">
        + Importar archivo KML o KMZ
      </button>
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</p>}
      <p className="mt-2 text-xs text-muted">Las capas importadas se guardan solo en este dispositivo.</p>
    </Sheet>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-3 text-sm">
      {label}
      <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function folderColor(fc: GeoJSON.FeatureCollection, folder: string): string {
  const f = fc.features.find((x) => x.properties?.folder === folder);
  const p = f?.properties as { color?: string; fill?: string } | undefined;
  return (f?.geometry.type === "Polygon" ? p?.fill : p?.color) ?? "#ffb020";
}
