export type AipChartType = "VAC" | "VFR" | "AD" | "IAC" | "SID" | "STAR" | "AD2";
export type AipChart = { type: AipChartType; label: string; pages: string[] };
export type AipAerodrome = { name: string; charts: AipChart[] };
export type AipIndex = { source: string; aerodromes: Record<string, AipAerodrome> };

export const AIP_TYPE_LABEL: Record<AipChartType, string> = {
  VAC: "VAC",
  VFR: "Rutas VFR",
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

/** Punto de un procedimiento codificado (SID, STAR o IAC), con restricciones. */
export type AipProcPoint = { id: string; lat: number; lon: number; note: string | null; role: string | null };
export type AipProc = {
  /** Carta de origen, p. ej. "SID 5" o "IAC 1". */
  chart: string;
  type: "SID" | "STAR" | "IAC";
  name: string;
  points: AipProcPoint[];
  /** Índice desde el que empiezan los puntos de la aproximación frustrada. */
  missedFrom: number | null;
};

let procsCache: Promise<Record<string, AipProc[]>> | null = null;

export function loadAipProcs(): Promise<Record<string, AipProc[]>> {
  procsCache ??= fetch("/data/aip-procs.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP procs: ${r.status}`);
      return r.json() as Promise<Record<string, AipProc[]>>;
    })
    .catch((e) => {
      procsCache = null;
      throw e;
    });
  return procsCache;
}

/** Puntos significativos del AIP: [nombre, lat, lon]. */
export type AipPoint = [name: string, lat: number, lon: number];
let pointsCache: Promise<AipPoint[]> | null = null;

export function loadAipPoints(): Promise<AipPoint[]> {
  pointsCache ??= fetch("/data/aip-points.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP points: ${r.status}`);
      return r.json() as Promise<AipPoint[]>;
    })
    .catch((e) => {
      pointsCache = null;
      throw e;
    });
  return pointsCache;
}

export function searchAipPoints(list: AipPoint[], query: string, limit = 6): AipPoint[] {
  const q = query.trim().toUpperCase();
  if (q.length < 2) return [];
  const starts = list.filter((p) => p[0].startsWith(q));
  return starts.sort((a, b) => a[0].length - b[0].length || a[0].localeCompare(b[0])).slice(0, limit);
}

/** Texto de restricción de un punto: función (IAF, FAF…) y altitud/velocidad. */
export const procNote = (p: AipProcPoint) => [p.role, p.note].filter(Boolean).join(" · ") || undefined;

/** Etiqueta corta de un procedimiento sin el prefijo de la carta. */
export const procShortName = (p: AipProc) => p.name.startsWith(p.chart) ? p.name.slice(p.chart.length).trim() || p.name : p.name;

/** Fijos con nombre de las cartas convencionales (sin tabla de codificación): OACI → carta → puntos. */
let fixesCache: Promise<Record<string, Record<string, AipPoint[]>>> | null = null;

export function loadAipChartFixes(): Promise<Record<string, Record<string, AipPoint[]>>> {
  fixesCache ??= fetch("/data/aip-chart-fixes.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP fixes: ${r.status}`);
      return r.json() as Promise<Record<string, Record<string, AipPoint[]>>>;
    })
    .catch((e) => {
      fixesCache = null;
      throw e;
    });
  return fixesCache;
}

/** Carta georreferenciada: imagen recortada con fondo transparente y sus 4 esquinas [lon, lat]. */
export type GeoChart = {
  label: string;
  type: AipChartType;
  url: string;
  corners: [[number, number], [number, number], [number, number], [number, number]];
};
let geoCache: Promise<Record<string, GeoChart[]>> | null = null;

export function loadAipGeo(): Promise<Record<string, GeoChart[]>> {
  geoCache ??= fetch("/data/aip-geo.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP geo: ${r.status}`);
      return r.json() as Promise<Record<string, GeoChart[]>>;
    })
    .catch((e) => {
      geoCache = null;
      throw e;
    });
  return geoCache;
}

/** Distancias declaradas por cabecera en metros: [TORA, TODA, ASDA, LDA] (scripts/aip-runways.py). */
export type AipRunways = Record<string, { src: string; rwy: Record<string, [number, number, number, number]> }>;
let rwyCache: Promise<AipRunways> | null = null;

export function loadAipRunways(): Promise<AipRunways> {
  rwyCache ??= fetch("/data/aip-runways.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP: ${r.status}`);
      return r.json() as Promise<AipRunways>;
    })
    .catch((e) => {
      rwyCache = null;
      throw e;
    });
  return rwyCache;
}

/** Busca la cabecera aunque una fuente escriba «7» y la otra «07». */
export function declaredFor(data: AipRunways[string] | undefined, end: string) {
  if (!data) return null;
  const norm = (s: string) => s.replace(/^0/, "");
  const k = Object.keys(data.rwy).find((x) => norm(x) === norm(end));
  return k ? data.rwy[k] : null;
}

let taCache: Promise<Record<string, number>> | null = null;

/** Altitud de transición (ft) de cada aeródromo según sus cartas (scripts/aip-transition.py). */
export function loadAipTransition(): Promise<Record<string, number>> {
  taCache ??= fetch("/data/aip-ta.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP: ${r.status}`);
      return r.json() as Promise<Record<string, number>>;
    })
    .catch((e) => {
      taCache = null;
      throw e;
    });
  return taCache;
}

export type AipFreqService = { ser: string; label: string; call: string; freqs: string[]; hr: string };
export type AipFreqs = Record<string, { svc: AipFreqService[]; notes: string[] }>;
let freqCache: Promise<AipFreqs> | null = null;

/** Frecuencias oficiales de los aeródromos controlados y con AFIS (ENR 4.1, scripts/aip-freqs.py). */
export function loadAipFreqs(): Promise<AipFreqs> {
  freqCache ??= fetch("/data/aip-freqs.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP: ${r.status}`);
      return r.json() as Promise<AipFreqs>;
    })
    .catch((e) => {
      freqCache = null;
      throw e;
    });
  return freqCache;
}

/** La frecuencia principal para llamar: torre, si no AFIS, si no la primera. */
export function mainFreq(d: AipFreqs[string] | undefined): AipFreqService | undefined {
  if (!d) return undefined;
  return d.svc.find((s) => s.ser === "TWR") ?? d.svc.find((s) => s.ser === "AFIS") ?? d.svc[0];
}

/** Aeródromo terrestre del AIP Vol. I, AD 3.1 (columnas 9 a 17 y observaciones). */
export type AipAd3 = {
  name: string; sfc: string | null; rstg: string | null; lgt: string | null; ser: string | null;
  hours: string | null; adm: string | null; remarks: string | null; page: number | null;
  /** Posición [lat, lon], elevación y pistas (largo × ancho en m) de la tabla AD 3.1. */
  pos?: [number, number] | null; elevFt?: number | null; rwys?: { rwy: string; len: number | null; wid: number | null }[];
  /** Solo combustible, de AD 2.4, para aeropuertos con capítulo AD 2. */
  src?: "AD 2.4";
};

let ad3Cache: Promise<Record<string, AipAd3>> | null = null;

export function loadAipAd3(): Promise<Record<string, AipAd3>> {
  ad3Cache ??= fetch("/data/aip-ad3.json")
    .then((r) => {
      if (!r.ok) throw new Error(`AIP AD 3: ${r.status}`);
      return r.json() as Promise<Record<string, AipAd3>>;
    })
    .catch((e) => {
      ad3Cache = null;
      throw e;
    });
  return ad3Cache;
}

/** Combustibles mencionados en la columna de servicios (AVGAS 100LL, JET A-1…). */
export function fuelsOf(ser: string | null): string[] {
  if (!ser || /no cuenta con AVGAS/i.test(ser)) return [];
  const s = ser.replace(/\s+/g, "").toUpperCase();
  const out: string[] = [];
  if (/100-?\/?LL/.test(s)) out.push("AVGAS 100LL");
  if (/100\/13/.test(s)) out.push("AVGAS 100/130");
  if (/JETA-?1|JP-?1/.test(s)) out.push("JET A-1");
  if (!out.length && /AVGAS/.test(s)) out.push("AVGAS");
  return out;
}
