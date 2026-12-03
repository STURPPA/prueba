"use client";

import { useEffect, useState } from "react";
import { loadAirports, loadAllAirports, type Airport } from "@/lib/airports";

/**
 * Lista de aeródromos. Con `all`, suma las pistas pequeñas de otros continentes
 * (archivo aparte que solo se descarga cuando se empieza a buscar).
 */
export function useAirports(all = false) {
  const [list, setList] = useState<Airport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    (all ? loadAllAirports() : loadAirports()).then((l) => alive && setList(l)).catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [all]);
  return { airports: list, error };
}
