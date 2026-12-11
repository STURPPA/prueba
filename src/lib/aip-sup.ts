/**
 * Suplementos AIP vigentes que cambian datos de un aeródromo (AIP Chile, GEN 0.3 y páginas SUP).
 * Se revisan con cada enmienda del AIP.
 */
export type AipSup = { id: string; from: string; text: string };

export const AIP_SUP: Record<string, AipSup[]> = {
  SCBA: [{
    id: "SUP S02/2026",
    from: "2026-02-19",
    text: "THR 27 desplazado 320 m al W: la cabecera pasa a llamarse RWY 28 (09/28, TORA y LDA 2181 m). Aproximaciones a RWY 27 suspendidas; las SID de RWY 27 valen desde RWY 28. Vigente desde el 19 FEB 2026 por un año aprox.; cambios por NOTAM.",
  }],
};
