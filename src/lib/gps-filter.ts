/**
 * Filtro de posiciones del GPS del celular: quita los saltos sin atrasar el avión en el mapa.
 *
 * 1. Descarta lecturas malas: muy imprecisas (antenas o Wi-Fi) o que implican una velocidad imposible
 *    respecto de la última buena. Si varias seguidas "saltan" al mismo lugar, se aceptan (la mala era la
 *    anterior, o el avión de verdad está ahí).
 * 2. Suaviza con un filtro de Kalman simple: predice dónde debería estar el avión con su velocidad y rumbo,
 *    y mezcla esa predicción con la lectura según su precisión. Con buena señal (±5 m) manda la lectura
 *    y casi no hay retraso; con señal mala (±30 m) manda la predicción y el avión no salta.
 * 3. El rumbo con poca velocidad (carreteo, detenido) es ruido: se mantiene el anterior.
 */
import { bearingDeg, destination, distanceNm, type LatLon } from "./geo";

export type RawFix = LatLon & {
  altFt: number | null;
  gsKt: number | null;
  trk: number | null;
  accuracyM: number | null;
  time: number;
};

const NM_M = 1852;
const KT_MS = 0.514444;
/** Peor que esto, la posición viene de antenas o Wi-Fi y no se usa si hay GPS reciente. */
export const BAD_ACCURACY_M = 100;
/** Velocidad máxima creíble (avión liviano, con margen). */
const MAX_SPEED_MS = 300 * KT_MS;
/** Aceleración típica que se permite al predecir (m/s²): virajes y cambios de velocidad. */
const ACCEL_MS2 = 3;
/** Bajo esta velocidad el rumbo del GPS no sirve. */
const MIN_TRK_KT = 5;
/** Desvío mínimo que se tolera antes de considerar una lectura un salto (m). */
const GATE_MIN_M = 50;
/** Lecturas rechazadas seguidas que coinciden entre sí: se acepta el salto. */
const JUMP_CONFIRM = 3;

export type FilterState = {
  last: RawFix | null;
  /** Varianza de la posición filtrada (m²). */
  varM2: number;
  /** Lecturas rechazadas por salto, para confirmar si siguen en el mismo lugar. */
  rejected: RawFix[];
};

export const newFilter = (): FilterState => ({ last: null, varM2: 0, rejected: [] });

const acc = (f: RawFix) => Math.max(3, f.accuracyM ?? 10);

/** Devuelve la posición filtrada, o null si la lectura se descarta. Modifica el estado. */
export function filterFix(st: FilterState, next: RawFix): RawFix | null {
  const prev = st.last;
  const reset = (f: RawFix) => {
    st.last = f;
    st.varM2 = acc(f) ** 2;
    st.rejected = [];
    return f;
  };
  // Sin una anterior reciente (o con la hora hacia atrás), se parte de cero.
  if (!prev || next.time - prev.time > 60000 || next.time < prev.time) return reset({ ...next });
  const dt = (next.time - prev.time) / 1000;
  if (dt <= 0) return null; // repetida

  // Imprecisa justo después de una buena: es un salto por antenas o Wi-Fi.
  if (next.accuracyM != null && next.accuracyM > BAD_ACCURACY_M && (prev.accuracyM ?? 0) <= BAD_ACCURACY_M && dt < 30) return null;

  // Predicción con la velocidad y rumbo anteriores.
  const moving = prev.gsKt != null && prev.trk != null && prev.gsKt >= MIN_TRK_KT;
  const pred: LatLon = moving ? destination(prev, prev.trk!, (prev.gsKt! * dt) / 3600) : prev;
  const predVar = st.varM2 + (0.5 * ACCEL_MS2 * dt * dt) ** 2 + (ACCEL_MS2 * dt) ** 2;

  // Salto: lejos de donde el avión pudo estar. En movimiento se compara con la predicción (un avión no
  // se desvía 100 m en un segundo); detenido, con lo que alcanza a acelerar; sin velocidad, con la máxima.
  const spread = 4 * Math.sqrt(predVar + acc(next) ** 2);
  const reach = moving
    ? Math.max(GATE_MIN_M, spread)
    : prev.gsKt != null
      ? Math.max(GATE_MIN_M, (prev.gsKt * KT_MS + ACCEL_MS2 * dt) * dt + spread)
      : MAX_SPEED_MS * dt + 2 * (Math.sqrt(st.varM2) + acc(next)) + GATE_MIN_M;
  if (distanceNm(pred, next) * NM_M > reach) {
    st.rejected.push(next);
    const r = st.rejected;
    // Varias seguidas en el mismo lugar (entre ellas creíbles): el salto es real o la mala era la anterior.
    const consistent = r.length >= JUMP_CONFIRM && r.slice(1).every((f, i) => {
      const t = Math.max(0.5, (f.time - r[i].time) / 1000);
      return distanceNm(r[i], f) * NM_M <= MAX_SPEED_MS * t + 2 * (acc(f) + acc(r[i])) + GATE_MIN_M;
    });
    if (consistent) return reset({ ...next });
    if (r.length > 10) r.shift();
    return null;
  }
  st.rejected = [];

  const measVar = acc(next) ** 2;
  const k = predVar / (predVar + measVar);
  // Mezcla: punto entre la predicción y la lectura, a la fracción k de la distancia.
  const gap = distanceNm(pred, next);
  const pos = gap > 0 ? destination(pred, bearingDeg(pred, next), gap * k) : { lat: next.lat, lon: next.lon };
  st.varM2 = (1 - k) * predVar;

  const out: RawFix = { ...next, lat: pos.lat, lon: pos.lon };
  // Velocidad: si el GPS no la da, se deriva del movimiento filtrado.
  const movedNm = distanceNm(prev, out);
  if (out.gsKt == null && dt < 30) out.gsKt = movedNm / (dt / 3600);
  // Rumbo: el del GPS si hay velocidad; si no, el anterior.
  if (out.gsKt != null && out.gsKt < MIN_TRK_KT) out.trk = prev.trk;
  else if (out.trk == null) out.trk = movedNm * NM_M > 15 ? bearingDeg(prev, out) : prev.trk;
  st.last = out;
  return out;
}
