export type AipChartType = "VAC" | "AD" | "IAC" | "SID" | "STAR" | "AD2";
export type AipChart = { type: AipChartType; label: string; pages: string[] };
export type AipAerodrome = { name: string; charts: AipChart[] };
export type AipIndex = { source: string; aerodromes: Record<string, AipAerodrome> };

export const AIP_TYPE_LABEL: Record<AipChartType, string> = {
  VAC: "VAC",
  AD: "Aeródromo",
  IAC: "Aproximación (IAC)",
  SID: "Salidas (SID)",
  STAR: "Llegadas (STAR)",
  AD2: "AD 2",
};

let cache: Promise<AipIndex> | null = null;

export function loadAipIndex(): Promise<AipIndex> {
  cache ??= fetch("/data/aip-index.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP: ${r.status}`);
      return r.json() as Promise<AipIndex>;
    })
    .catch((e) => {
      cache = null;
      throw e;
    });
  return cache;
}

/** Enlaces oficiales de la DGAC para un aeródromo chileno. */
export function dgacLinks(icao: string) {
  return [
    { label: "METAR", href: `https://aipchile.dgac.gob.cl/metar/${icao}` },
    { label: "TAF", href: `https://aipchile.dgac.gob.cl/taf?designador=${icao}` },
    { label: "NOTAM", href: `https://aipchile.dgac.gob.cl/notam?designador=${icao}` },
  ];
}
