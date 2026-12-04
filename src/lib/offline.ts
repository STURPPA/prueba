// Modo sin conexión: descarga la app, los datos, las cartas y el mapa de fondo al teléfono
// (Cache API). El service worker (public/sw.js) los sirve cuando no hay señal.
import type { MapStyleId } from "@/components/nav-provider";
import { AEROWAY_TILEJSON, DEM_SOURCE, MAP_STYLES } from "./map-styles";

export type PackKind = "app" | "charts" | "map";
export type OfflinePack = {
  id: string;
  kind: PackKind;
  label: string;
  detail?: string;
  bytes: number;
  files: number;
  failed: number;
  date: number;
  icaos?: string[];
};
export type Progress = { done: number; total: number; bytes: number; failed: number };
type OnProgress = (p: Progress) => void;

export type Bounds = { west: number; south: number; east: number; north: number };
export type LatLon = { lat: number; lon: number };

const META_KEY = "rumbo.offline";
const CHANGED = "rumbo:offline-changed";
export const cacheName = (id: string) => `rumbo-offline-${id}`;
const PAGES = ["/", "/explorar", "/vuelo", "/comunidad", "/perfil"];
const GLYPH_RANGES = ["0-255", "256-511", "8192-8447"];
/** Máximo de teselas por paquete, para no llenar el teléfono por error. */
export const MAX_TILES = 15000;

// ---------- Registro de paquetes ----------

export function listPacks(): OfflinePack[] {
  try { return JSON.parse(localStorage.getItem(META_KEY) || "[]") as OfflinePack[]; } catch { return []; }
}
function savePacks(packs: OfflinePack[]) {
  localStorage.setItem(META_KEY, JSON.stringify(packs));
  window.dispatchEvent(new Event(CHANGED));
}
function upsertPack(p: OfflinePack) {
  savePacks([...listPacks().filter((x) => x.id !== p.id), p]);
}
export async function deletePack(id: string) {
  await caches.delete(cacheName(id));
  const rest = listPacks().filter((x) => x.id !== id);
  // Sin mapas descargados, las fuentes y estilos guardados ya no hacen falta.
  if (!rest.some((p) => p.kind === "map")) await caches.delete(cacheName("base"));
  savePacks(rest);
}
export function onPacksChanged(cb: () => void) {
  window.addEventListener(CHANGED, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(CHANGED, cb); window.removeEventListener("storage", cb); };
}

export async function storageInfo(): Promise<{ usage: number; quota: number; persisted: boolean } | null> {
  if (!navigator.storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  const persisted = (await navigator.storage.persisted?.()) ?? false;
  return { usage, quota, persisted };
}

export function formatBytes(b: number): string {
  if (b < 1e6) return `${Math.max(1, Math.round(b / 1e3))} KB`;
  if (b < 1e9) return `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} MB`;
  return `${(b / 1e9).toFixed(1)} GB`;
}

// ---------- Descarga genérica ----------

/** Misma clave que usa el service worker para encontrar una tesela. */
export function tileKey(url: string): string {
  return url
    .replace(/^https:\/\/[abc]\.tile\.opentopomap\.org\//, "https://a.tile.opentopomap.org/")
    .replace(/^(https:\/\/tiles\.openfreemap\.org\/[a-z]+)\/[^/]+\/(\d+\/\d+\/\d+\.pbf)$/, "$1/$2");
}

type Job = { url: string; key?: string; skipIfCached?: boolean };

async function runJobs(cache: Cache, jobs: Job[], signal: AbortSignal, onProgress?: OnProgress, concurrency = 6) {
  const p: Progress = { done: 0, total: jobs.length, bytes: 0, failed: 0 };
  let next = 0;
  let lastReport = 0;
  const report = (force = false) => {
    const now = performance.now();
    if (force || now - lastReport > 150) { lastReport = now; onProgress?.({ ...p }); }
  };
  async function one(job: Job) {
    const key = new URL(job.key ?? job.url, location.origin).href;
    if (job.skipIfCached) {
      const hit = await cache.match(key);
      if (hit) { p.bytes += (await hit.clone().blob()).size; return; }
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(job.url, { signal, cache: "no-cache", mode: "cors" });
        if (!res.ok) { if (res.status === 404) break; throw new Error(String(res.status)); }
        const blob = await res.blob();
        const headers = new Headers();
        const type = res.headers.get("content-type");
        if (type) headers.set("content-type", type);
        await cache.put(key, new Response(blob, { status: 200, headers }));
        p.bytes += blob.size;
        return;
      } catch (e) {
        if (signal.aborted) throw e;
      }
    }
    p.failed++;
  }
  async function worker() {
    while (next < jobs.length) {
      if (signal.aborted) throw new DOMException("Cancelado", "AbortError");
      const job = jobs[next++];
      await one(job);
      p.done++;
      report();
    }
  }
  report(true);
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
  report(true);
  return p;
}

async function askPersist() {
  try { await navigator.storage?.persist?.(); } catch { /* el navegador decide */ }
}

// ---------- Manifiesto de archivos propios ----------

type Manifest = { data: [string, number][]; app: [string, number][]; aip: Record<string, [string, number][]> };
let manifest: Promise<Manifest> | null = null;
export function loadManifest(): Promise<Manifest> {
  manifest ??= fetch("/data/offline-manifest.json").then((r) => r.json() as Promise<Manifest>).catch((e) => { manifest = null; throw e; });
  return manifest;
}
const sum = (l: [string, number][]) => l.reduce((s, [, b]) => s + b, 0);

export async function appEstimate() {
  const m = await loadManifest();
  return sum(m.data) + sum(m.app) + 2.5e6; // + páginas y código de la app (aprox.)
}
export async function chartsEstimate(icaos: string[] | "all") {
  const m = await loadManifest();
  const list = icaos === "all" ? Object.keys(m.aip) : icaos.filter((i) => m.aip[i]);
  return { icaos: list, bytes: list.reduce((s, i) => s + sum(m.aip[i]), 0) };
}

// ---------- Paquete 1: app y datos ----------

/** Páginas, código, aeródromos, zonas, procedimientos, puntos y cartas georreferenciadas. */
export async function downloadApp(signal: AbortSignal, onProgress?: OnProgress) {
  await askPersist();
  const cache = await caches.open(cacheName("app"));
  const m = await loadManifest();
  const statics = new Set<string>();
  for (const e of performance.getEntriesByType("resource")) {
    const u = new URL(e.name);
    if (u.origin === location.origin && u.pathname.startsWith("/_next/static/")) statics.add(u.pathname);
  }
  // Cada página trae su HTML con la lista de su código; se guarda bajo su ruta.
  for (const path of PAGES) {
    try {
      const res = await fetch(path, { signal, cache: "no-cache" });
      const html = await res.text();
      await cache.put(new URL(path, location.origin).href, new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
      for (const match of html.matchAll(/\/_next\/static\/[^"'\\\s)]+/g)) statics.add(match[0]);
    } catch (e) {
      if (signal.aborted) throw e;
    }
  }
  const jobs: Job[] = [
    ...[...statics].map((url) => ({ url })),
    ...m.data.map(([url]) => ({ url })),
    ...m.app.map(([url]) => ({ url, skipIfCached: true })),
  ];
  const p = await runJobs(cache, jobs, signal, onProgress);
  const pack: OfflinePack = {
    id: "app", kind: "app", label: "App y datos",
    detail: "Aeródromos, zonas, procedimientos SID/STAR/IAC, puntos y cartas sobre el mapa",
    bytes: p.bytes, files: p.done - p.failed, failed: p.failed, date: Date.now(),
  };
  upsertPack(pack);
  return pack;
}

// ---------- Paquete 2: cartas del AIP ----------

export async function downloadCharts(icaos: string[] | "all", signal: AbortSignal, onProgress?: OnProgress) {
  await askPersist();
  const m = await loadManifest();
  const prev = listPacks().find((p) => p.id === "charts");
  const want = icaos === "all" ? Object.keys(m.aip) : icaos.filter((i) => m.aip[i]);
  const all = [...new Set([...(prev?.icaos ?? []), ...want])].sort();
  const cache = await caches.open(cacheName("charts"));
  const jobs: Job[] = all.flatMap((i) => m.aip[i]?.map(([url]) => ({ url, skipIfCached: true })) ?? []);
  const p = await runJobs(cache, jobs, signal, onProgress);
  const pack: OfflinePack = {
    id: "charts", kind: "charts", label: "Cartas AIP",
    detail: all.length === Object.keys(m.aip).length ? `Todos los aeródromos (${all.length})` : all.join(", "),
    bytes: p.bytes, files: p.done - p.failed, failed: p.failed, date: Date.now(), icaos: all,
  };
  upsertPack(pack);
  return pack;
}

// ---------- Paquete 3: mapa de fondo y relieve ----------

const lon2x = (lon: number, z: number) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat: number, z: number) => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

export type MapArea = { kind: "route"; points: LatLon[]; bufferNm: number } | { kind: "bounds"; bounds: Bounds };

/** Teselas que cubren el área en cada zoom. */
export function tilesFor(area: MapArea, minZ: number, maxZ: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let z = minZ; z <= maxZ; z++) {
    const seen = new Set<number>();
    const n = 2 ** z;
    const addBox = (w: number, s: number, e: number, nn: number) => {
      const x0 = lon2x(w, z), x1 = lon2x(e, z), y0 = lat2y(nn, z), y1 = lat2y(s, z);
      for (let x = Math.max(0, x0); x <= Math.min(n - 1, x1); x++)
        for (let y = Math.max(0, y0); y <= Math.min(n - 1, y1); y++) seen.add(x * n + y);
    };
    if (area.kind === "bounds") {
      const b = area.bounds;
      addBox(b.west, b.south, b.east, b.north);
    } else {
      const pts = area.points;
      const dLat = area.bufferNm / 60;
      // Muestrear cada tramo a intervalos menores que el ancho del corredor.
      const stepDeg = Math.max(dLat / 2, 1e-3);
      const sample = (p: LatLon) => {
        const dLon = dLat / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180));
        addBox(p.lon - dLon, p.lat - dLat, p.lon + dLon, p.lat + dLat);
      };
      if (pts.length === 1) sample(pts[0]);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(b.lat - a.lat, b.lon - a.lon) / stepDeg));
        for (let k = 0; k <= steps; k++) sample({ lat: a.lat + ((b.lat - a.lat) * k) / steps, lon: a.lon + ((b.lon - a.lon) * k) / steps });
      }
    }
    for (const v of seen) out.push([z, Math.floor(v / n), v % n]);
  }
  return out;
}

/** Peso medio aproximado de una tesela, para estimar antes de bajar. */
const AVG_TILE: Record<MapStyleId | "dem", number> = { satelite: 22e3, topo: 28e3, oscuro: 25e3, claro: 30e3, dem: 55e3 };
const MAX_SOURCE_Z: Record<MapStyleId, number> = { satelite: 18, topo: 17, oscuro: 14, claro: 14 };
export const MIN_Z = 5;
export const demMaxZ = (maxZ: number) => Math.min(maxZ - 1, 12);

export function mapEstimate(area: MapArea, style: MapStyleId, maxZ: number, terrain: boolean) {
  const baseTiles = tilesFor(area, MIN_Z, Math.min(maxZ, MAX_SOURCE_Z[style])).length;
  const places = style === "satelite" ? baseTiles : 0;
  const dem = terrain ? tilesFor(area, MIN_Z, demMaxZ(maxZ)).length : 0;
  const tiles = baseTiles + places + dem;
  const bytes = baseTiles * AVG_TILE[style] + places * 8e3 + dem * AVG_TILE.dem;
  return { tiles, bytes };
}

type Resolved = { templates: string[]; extra: string[]; fonts: string[]; glyphs?: string };

/** Plantillas de teselas, estilo, íconos y fuentes del mapa base elegido. */
async function resolveStyle(style: MapStyleId, signal: AbortSignal): Promise<Resolved> {
  const def = MAP_STYLES[style].style;
  const extra: string[] = [];
  let json: { sources: Record<string, { url?: string; tiles?: string[] }>; sprite?: string | { url: string }[]; glyphs?: string; layers: { layout?: Record<string, unknown> }[] };
  if (typeof def === "string") {
    extra.push(def);
    json = await (await fetch(def, { signal })).json();
  } else {
    json = def as unknown as typeof json;
  }
  const templates: string[] = [];
  for (const src of Object.values(json.sources)) {
    if (src.tiles?.length) templates.push(src.tiles[0]);
    else if (src.url) {
      extra.push(src.url);
      const tj = await (await fetch(src.url, { signal })).json() as { tiles: string[] };
      if (tj.tiles?.[0]) templates.push(tj.tiles[0]);
    }
  }
  const sprites = typeof json.sprite === "string" ? [json.sprite] : (json.sprite ?? []).map((s) => s.url);
  for (const s of sprites) extra.push(`${s}.json`, `${s}.png`, `${s}@2x.json`, `${s}@2x.png`);
  const fonts = new Set<string>(["Noto Sans Regular", "Noto Sans Bold"]);
  for (const l of json.layers) {
    const f = l.layout?.["text-font"];
    if (Array.isArray(f) && f.every((x) => typeof x === "string")) fonts.add(f.join(","));
  }
  return { templates, extra, fonts: [...fonts], glyphs: json.glyphs };
}

/** Teselas de rodajes: alrededor de cada aeródromo, o toda la zona si es chica. */
export function aerowayTiles(area: MapArea, airports: LatLon[]): [number, number, number][] {
  const out = airports.flatMap((p) => tilesFor({ kind: "route", points: [p], bufferNm: 2.5 }, 12, 14));
  if (area.kind === "bounds") {
    const all = tilesFor(area, 12, 14);
    if (all.length <= 400) out.push(...all);
  }
  return out;
}

function tileUrl(template: string, [z, x, y]: [number, number, number]) {
  // Mismo reparto de subdominios que MapLibre (si la plantilla trae varios).
  return template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}

export async function downloadMap(
  opts: { area: MapArea; style: MapStyleId; maxZ: number; terrain: boolean; label: string; airports?: LatLon[] },
  signal: AbortSignal, onProgress?: OnProgress,
) {
  await askPersist();
  const { area, style, maxZ, terrain } = opts;
  const r = await resolveStyle(style, signal);

  // Estilo, íconos y fuentes: comunes a todos los mapas.
  const base = await caches.open(cacheName("base"));
  const glyphJobs: Job[] = r.glyphs
    ? r.fonts.flatMap((f) => GLYPH_RANGES.map((range) => ({ url: r.glyphs!.replace("{fontstack}", f).replace("{range}", range) })))
    : [];
  await runJobs(base, [...r.extra.map((url) => ({ url })), ...glyphJobs], signal);

  const baseTiles = tilesFor(area, MIN_Z, Math.min(maxZ, MAX_SOURCE_Z[style]));
  const jobs: Job[] = [];
  for (const t of r.templates) {
    for (const tile of baseTiles) {
      let tpl = t;
      // OpenTopoMap: subdominio repartido; se guarda con la clave estable.
      if (/\/\/[abc]\.tile\.opentopomap/.test(t)) tpl = t.replace(/\/\/[abc]\./, `//${"abc"[(tile[1] + tile[2]) % 3]}.`);
      const url = tileUrl(tpl, tile);
      jobs.push({ url, key: tileKey(url) });
    }
  }
  if (terrain) {
    for (const tile of tilesFor(area, MIN_Z, demMaxZ(maxZ))) jobs.push({ url: tileUrl(DEM_SOURCE.tiles[0], tile), skipIfCached: false });
  }
  // Calles de rodaje y pistas (zoom 12–14) alrededor de los aeródromos del área.
  try {
    const tj = await (await fetch(AEROWAY_TILEJSON, { signal })).json() as { tiles?: string[] };
    await runJobs(base, [{ url: AEROWAY_TILEJSON }], signal);
    if (tj.tiles?.[0]) {
      const seen = new Set<string>();
      const tiles = aerowayTiles(area, opts.airports ?? []);
      for (const t of tiles) {
        const url = tileUrl(tj.tiles[0], t);
        const key = tileKey(url);
        if (!seen.has(key)) { seen.add(key); jobs.push({ url, key }); }
      }
    }
  } catch (e) {
    if (signal.aborted) throw e;
  }
  if (jobs.length > MAX_TILES) throw new Error(`Son ${jobs.length} teselas; el máximo es ${MAX_TILES}. Baja el zoom o achica el área.`);

  const id = `map-${Date.now().toString(36)}`;
  const cache = await caches.open(cacheName(id));
  try {
    const p = await runJobs(cache, jobs, signal, onProgress, 6);
    const pack: OfflinePack = {
      id, kind: "map", label: opts.label,
      detail: `${MAP_STYLES[style].label} · zoom hasta ${maxZ}${terrain ? " · relieve 3D" : ""}`,
      bytes: p.bytes, files: p.done - p.failed, failed: p.failed, date: Date.now(),
    };
    upsertPack(pack);
    return pack;
  } catch (e) {
    await caches.delete(cacheName(id));
    throw e;
  }
}
