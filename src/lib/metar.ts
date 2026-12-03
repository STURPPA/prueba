/** Decodificación básica de un METAR para mostrarlo de un vistazo. */
export type FlightCat = "VFR" | "MVFR" | "IFR" | "LIFR";
export type MetarDecoded = {
  wind: string | null;
  visM: number | null;
  vis: string | null;
  clouds: string[];
  ceilingFt: number | null;
  temp: string | null;
  qnh: string | null;
  cat: FlightCat | null;
};

const COVER: Record<string, string> = { FEW: "Pocas", SCT: "Dispersas", BKN: "Fragmentadas", OVC: "Cubierto", VV: "Cielo invisible" };

export function decodeMetar(raw: string): MetarDecoded {
  const t = ` ${raw} `;
  const w = t.match(/\s(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\s/);
  let wind: string | null = null;
  if (w) {
    const unit = w[4] === "MPS" ? " m/s" : " kt";
    wind = w[1] === "000" && w[2] === "00" ? "Calma" : `${w[1] === "VRB" ? "Variable" : `${w[1]}°`} ${Number(w[2])}${w[3] ? ` G${Number(w[3])}` : ""}${unit}`;
  }
  let visM: number | null = null;
  if (/\sCAVOK\s/.test(t)) visM = 10000;
  else {
    const v = t.match(/\s(\d{4})(?:NDV)?\s/);
    if (v) visM = Number(v[1]) === 9999 ? 10000 : Number(v[1]);
    const sm = t.match(/\s(?:(\d+)\s)?(\d+)(?:\/(\d+))?SM\s/);
    if (visM == null && sm) visM = Math.round(((sm[1] ? Number(sm[1]) : 0) + (sm[3] ? Number(sm[2]) / Number(sm[3]) : Number(sm[2]))) * 1609);
  }
  const vis = visM == null ? null : visM >= 10000 ? "10 km o más" : visM >= 5000 ? `${(visM / 1000).toFixed(0)} km` : `${visM} m`;
  const clouds: string[] = [];
  let ceilingFt: number | null = null;
  for (const c of t.matchAll(/\s(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?(?=\s)/g)) {
    const ft = Number(c[2]) * 100;
    clouds.push(`${COVER[c[1]]} ${ft} ft${c[3] ? ` ${c[3]}` : ""}`);
    if ((c[1] === "BKN" || c[1] === "OVC" || c[1] === "VV") && ceilingFt == null) ceilingFt = ft;
  }
  if (/\s(CAVOK|NSC|SKC|CLR|NCD)\s/.test(t) && clouds.length === 0) clouds.push(/CAVOK/.test(t) ? "CAVOK" : "Sin nubes significativas");
  const tm = t.match(/\s(M?\d{2})\/(M?\d{2})?\s/);
  const temp = tm ? `${tm[1].replace("M", "-")}°C / ${tm[2] ? tm[2].replace("M", "-") + "°C" : "--"}` : null;
  const q = t.match(/\sQ(\d{4})\s/) ?? null;
  const a = t.match(/\sA(\d{4})\s/);
  const qnh = q ? `${Number(q[1])} hPa` : a ? `${(Number(a[1]) / 100).toFixed(2)} inHg` : null;
  let cat: FlightCat | null = null;
  if (visM != null || ceilingFt != null || /CAVOK/.test(t)) {
    const ce = ceilingFt ?? 99999, vi = visM ?? 99999;
    cat = ce < 500 || vi < 1600 ? "LIFR" : ce < 1000 || vi < 4800 ? "IFR" : ce <= 3000 || vi <= 8000 ? "MVFR" : "VFR";
  }
  return { wind, visM, vis, clouds, ceilingFt, temp, qnh, cat };
}

/** Separa un TAF en líneas por grupos de cambio, para leerlo mejor. */
export const formatTaf = (raw: string) => raw.replace(/\s+(FM\d{6}|BECMG|TEMPO|PROB\d{2}(?:\s+TEMPO)?)\s/g, "\n  $1 ");
