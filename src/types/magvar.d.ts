declare module "magvar" {
  /** Declinación magnética en grados (positiva = este), modelo WMM2025. Altitud en km. */
  export function magvar(latitude: number, longitude: number, altitude?: number, when?: number | Date): number;
}
