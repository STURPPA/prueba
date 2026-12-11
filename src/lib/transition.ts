// Nivel de transición según la tabla del AIP de Chile ENR 1.7-4 («Tabla para la determinación del
// nivel de transición con capa de transición de 1.000 pies»): depende de la altitud de transición
// (TA) del aeródromo y del QNH.

// Límite inferior de QNH (hPa) de cada columna, según la posición de la TA dentro de su fila
// (TA terminada en 000/500, 100/600, 200/700, 300/800 o 400/900). Última cifra: límite superior.
const QNH_COLS: number[][] = [
  [942.2, 959.5, 977.2, 995.1, 1013.3, 1031.7, 1050.3],
  [945.6, 963.1, 980.8, 998.7, 1016.9, 1035.4, 1054.1],
  [949.1, 966.6, 984.3, 1002.3, 1020.6, 1039.2, 1057.9],
  [952.6, 970.1, 987.9, 1006.0, 1024.3, 1042.9, 1061.7],
  [956.1, 973.6, 991.5, 1009.6, 1028.0, 1046.7, 1065.5],
];

/** Nivel de transición (FL) o null si la TA o el QNH quedan fuera de la tabla. */
export function transitionLevel(taFt: number, qnhHpa: number): number | null {
  const inTable = (taFt >= 1500 && taFt <= 11900) || (taFt >= 17000 && taFt <= 18400);
  if (!inTable || taFt % 100 !== 0) return null;
  const rowTa = Math.floor(taFt / 500) * 500;
  const sub = (taFt - rowTa) / 100; // 0–4
  const first = 45 + (rowTa - 1500) / 100; // FL de la primera columna (QNH más bajo)
  const cols = QNH_COLS[sub];
  for (let i = 0; i < 6; i++) {
    if (qnhHpa >= cols[i] && qnhHpa < cols[i + 1] + 0.05) return first - 5 * i;
  }
  return null;
}

/** QNH en hPa desde un METAR (Q1015 o A2992). */
export function qnhFromMetar(raw: string): number | null {
  const q = / Q(\d{4})\b/.exec(` ${raw}`);
  if (q) return Number(q[1]);
  const a = / A(\d{4})\b/.exec(` ${raw}`);
  return a ? Math.round((Number(a[1]) / 100) * 33.8639) : null;
}
