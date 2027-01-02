import type { Overlay } from "./kml";
import type { LatLon } from "./geo";
import { zonesOnPath } from "./route-zones";

/** SIGMET vigente de una FIR (los de Chile los emite MeteoChile). Altitudes en ft; null = sin publicar. */
export type Sigmet = { id: string; fir: string; hazard: string; label: string; from: number; to: number; baseFt: number | null; topFt: number | null; area: LatLon[]; raw: string };

const HAZARD: Record<string, string> = { TS: "Tormentas", TURB: "Turbulencia fuerte", ICE: "Engelamiento fuerte", MTW: "Onda de montaña fuerte", VA: "Ceniza volcánica", TC: "Ciclón tropical", DS: "Tormenta de polvo", SS: "Tormenta de arena" };

type Row = Record<string, unknown>;
/** Lee la lista «isigmet» de aviationweather.gov, solo para FIR chilenas y argentinas. */
export function parseSigmets(rows: Row[]): Sigmet[] {
  const out = new Map<string, Sigmet>();
  for (const r of rows) {
    const fir = String(r.firId ?? ""), raw = String(r.rawSigmet ?? "");
    const from = Number(r.validTimeFrom) * 1000, to = Number(r.validTimeTo) * 1000;
    if (!/^S[CA]/.test(fir) || !raw || !from || !to) continue;
    const area = (Array.isArray(r.coords) ? (r.coords as Row[]) : []).flatMap((c) => (typeof c.lat === "number" && typeof c.lon === "number" ? [{ lat: c.lat, lon: c.lon }] : []));
    const hazard = String(r.hazard ?? "");
    const id = `${fir} ${String(r.seriesId ?? "")}`;
    out.set(`${id}|${from}`, {
      id, fir, hazard, label: HAZARD[hazard] ?? (hazard || "SIGMET"), from, to, area, raw,
      baseFt: typeof r.base === "number" ? r.base : null, topFt: typeof r.top === "number" ? r.top : null,
    });
  }
  return [...out.values()];
}

/** SIGMET cuya área toca el tramo (o pasa a menos de 10 NM) durante esas horas. */
export function sigmetsOnLeg(list: Sigmet[], a: LatLon, b: LatLon, from: number, to: number): Sigmet[] {
  const live = list.filter((s) => s.area.length > 2 && s.from <= to && s.to >= from);
  if (!live.length) return [];
  const overlay = {
    id: "sigmet", name: "SIGMET", folders: [],
    data: { type: "FeatureCollection", features: live.map((s, fid) => ({
      type: "Feature", properties: { fid, folder: "" },
      geometry: { type: "Polygon", coordinates: [[...s.area, s.area[0]].map((p) => [p.lon, p.lat])] },
    })) },
  } as unknown as Overlay;
  return zonesOnPath([overlay], [a, b], [], 10).map((z) => live[z.fid]);
}

/** ¿Esa altitud queda dentro de la capa del SIGMET? Sin base o tope publicados se asume que sí. */
export const sigmetAt = (s: Sigmet, altFt: number) => altFt >= (s.baseFt ?? 0) && altFt <= (s.topFt ?? Infinity);
