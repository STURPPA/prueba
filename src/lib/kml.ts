import { unzipSync, strFromU8 } from "fflate";

/** Capa importada de Google Earth / My Maps (KML o KMZ) convertida a GeoJSON. */
export type Overlay = {
  id: string;
  name: string;
  folders: string[];
  data: GeoJSON.FeatureCollection;
  builtin?: boolean;
};

export type OverlayProps = {
  name: string;
  desc: string;
  folder: string;
  stroke: string;
  strokeWidth: number;
  fill: string;
  fillOpacity: number;
  color: string;
  /** Índice del elemento dentro de la capa. */
  fid: number;
};

type Style = { stroke?: string; strokeOpacity?: number; width?: number; fill?: string; fillOpacity?: number; noFill?: boolean; icon?: string };

const DEFAULT_COLOR = "#ffb020";

/** KML usa aabbggrr; devuelve color #rrggbb y opacidad 0–1. */
function kmlColor(text: string | null | undefined): { hex: string; alpha: number } | null {
  const t = text?.trim();
  if (!t || !/^[0-9a-f]{8}$/i.test(t)) return null;
  return { hex: `#${t.slice(6, 8)}${t.slice(4, 6)}${t.slice(2, 4)}`, alpha: parseInt(t.slice(0, 2), 16) / 255 };
}

const child = (el: Element, tag: string) => Array.from(el.children).find((c) => c.localName === tag) ?? null;
const childText = (el: Element, tag: string) => child(el, tag)?.textContent?.trim() ?? "";
const all = (el: Element | Document, tag: string) => Array.from(el.getElementsByTagNameNS("*", tag));

function parseStyles(doc: Document): Map<string, Style> {
  const styles = new Map<string, Style>();
  for (const s of all(doc, "Style")) {
    const id = s.getAttribute("id");
    if (!id) continue;
    const st: Style = {};
    const line = all(s, "LineStyle")[0];
    if (line) {
      const c = kmlColor(childText(line, "color"));
      if (c) { st.stroke = c.hex; st.strokeOpacity = c.alpha; }
      const w = Number(childText(line, "width"));
      if (w) st.width = w;
    }
    const poly = all(s, "PolyStyle")[0];
    if (poly) {
      const c = kmlColor(childText(poly, "color"));
      if (c) { st.fill = c.hex; st.fillOpacity = c.alpha; }
      if (childText(poly, "fill") === "0") st.noFill = true;
    }
    const icon = all(s, "IconStyle")[0];
    if (icon) {
      const c = kmlColor(childText(icon, "color"));
      // Google My Maps codifica el color en el id: icon-1504-FFD600-...
      const fromId = id.match(/^icon-\d+-([0-9A-F]{6})/i)?.[1];
      st.icon = c && c.hex !== "#ffffff" ? c.hex : fromId ? `#${fromId}` : undefined;
    }
    styles.set(id, st);
  }
  for (const m of all(doc, "StyleMap")) {
    const id = m.getAttribute("id");
    const normal = all(m, "Pair").find((p) => childText(p, "key") === "normal");
    const ref = normal ? childText(normal, "styleUrl").replace(/^#/, "") : "";
    if (id && styles.has(ref)) styles.set(id, styles.get(ref)!);
  }
  return styles;
}

function coords(text: string): [number, number][] {
  return text.trim().split(/\s+/).map((t) => t.split(",").map(Number)).filter((c) => c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])).map((c) => [c[0], c[1]]);
}

function geometries(el: Element): GeoJSON.Geometry[] {
  const out: GeoJSON.Geometry[] = [];
  for (const g of Array.from(el.children)) {
    switch (g.localName) {
      case "Point": {
        const c = coords(childText(g, "coordinates"));
        if (c[0]) out.push({ type: "Point", coordinates: c[0] });
        break;
      }
      case "LineString": {
        const c = coords(childText(g, "coordinates"));
        if (c.length > 1) out.push({ type: "LineString", coordinates: c });
        break;
      }
      case "Polygon": {
        const rings = ["outerBoundaryIs", "innerBoundaryIs"].flatMap((b) =>
          all(g, b).map((r) => coords(all(r, "coordinates")[0]?.textContent ?? "")),
        ).filter((r) => r.length > 3);
        if (rings.length) out.push({ type: "Polygon", coordinates: rings });
        break;
      }
      case "MultiGeometry":
        out.push(...geometries(g));
        break;
    }
  }
  return out;
}

/** Coordenadas escritas como texto: grados «33 27 05 S 70 32 49 W» o decimales «-33.45,-70.54». */
function coordsFromText(text: string): [number, number] | null {
  // Primero la línea «COORDENADAS:» en grados (la más confiable en las fichas de la DGAC).
  const line = text.match(/COORDENADAS:\s*([^\n]+)/i)?.[1];
  const fromLine = line ? dmsFromText(line) : null;
  if (fromLine) return fromLine;
  // Decimales con punto («-30.62,-71.27») o con coma decimal («-30,62,-71,27»).
  const dec = text.match(/COORDENADAS DECIMALES:\s*(-?\d+)[.,](\d+)\s*,\s*(-?\d+)[.,](\d+)/i);
  if (dec) {
    const lat = Number(`${dec[1]}.${dec[2]}`), lon = Number(`${dec[3]}.${dec[4]}`);
    if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return [lon, lat];
  }
  return dmsFromText(text);
}

function dmsFromText(text: string): [number, number] | null {
  const n = "(\\d+(?:[.,]\\d+)?)";
  const dms = text.match(new RegExp(`${n}\\D+?${n}\\D+?${n}\\D*?([NS])\\W+${n}\\D+?${n}\\D+?${n}\\D*?([EWO])`, "i"));
  if (!dms) return null;
  const v = (d: string, m: string, s: string) => Number(d) + Number(m) / 60 + Number(s.replace(",", ".")) / 3600;
  const lat = v(dms[1], dms[2], dms[3]) * (dms[4].toUpperCase() === "S" ? -1 : 1);
  const lon = v(dms[5], dms[6], dms[7]) * (/[WO]/i.test(dms[8]) ? -1 : 1);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lon, lat] : null;
}

function htmlToText(html: string): string {
  const withBreaks = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|h\d|li)>/gi, "\n");
  const doc = new DOMParser().parseFromString(withBreaks, "text/html");
  return (doc.body.textContent ?? "").replace(/\n{3,}/g, "\n\n").trim();
}

export function parseKml(text: string, fallbackName: string): Omit<Overlay, "id"> {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("El archivo no es un KML válido");
  const styles = parseStyles(doc);
  const features: GeoJSON.Feature<GeoJSON.Geometry, OverlayProps>[] = [];
  const folders = new Set<string>();

  for (const pm of all(doc, "Placemark")) {
    let folderEl = pm.parentElement;
    while (folderEl && folderEl.localName !== "Folder" && folderEl.localName !== "Document") folderEl = folderEl.parentElement;
    const folder = (folderEl?.localName === "Folder" && childText(folderEl, "name")) || "General";
    const name = childText(pm, "name");
    const descHtml = childText(pm, "description");
    const desc = descHtml ? htmlToText(descHtml) : "";
    const st = styles.get(childText(pm, "styleUrl").replace(/^#/, "")) ?? {};
    let geoms = geometries(pm);
    if (!geoms.length) {
      const c = coordsFromText(desc) ?? coordsFromText(childText(pm, "address"));
      if (c) geoms = [{ type: "Point", coordinates: c }];
    }
    const base = {
      name, desc, folder,
      stroke: st.stroke ?? DEFAULT_COLOR,
      strokeWidth: Math.min(6, Math.max(1, st.width ?? 2)),
      fill: st.fill ?? st.stroke ?? DEFAULT_COLOR,
      fillOpacity: st.noFill ? 0 : Math.min(0.5, st.fillOpacity ?? 0.25),
      color: st.icon ?? st.stroke ?? DEFAULT_COLOR,
    };
    for (const geometry of geoms) {
      folders.add(folder);
      features.push({ type: "Feature", geometry, properties: { ...base, fid: features.length } });
    }
  }
  const docName = all(doc, "Document")[0] ? childText(all(doc, "Document")[0], "name") : "";
  return { name: docName || fallbackName, folders: [...folders], data: { type: "FeatureCollection", features } };
}

/** Acepta .kml o .kmz (zip con un .kml dentro). */
export function parseKmlFile(bytes: Uint8Array, fileName: string): Omit<Overlay, "id"> {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  let text: string;
  if (isZip) {
    const files = unzipSync(bytes, { filter: (f) => f.name.toLowerCase().endsWith(".kml") });
    const entry = files["doc.kml"] ? "doc.kml" : Object.keys(files)[0];
    if (!entry) throw new Error("El KMZ no contiene ningún archivo .kml");
    text = strFromU8(files[entry]);
  } else {
    text = new TextDecoder().decode(bytes);
  }
  return parseKml(text, fileName.replace(/\.(kmz|kml)$/i, ""));
}
