"use client";

import { useEffect, useState } from "react";
import { loadAipRunways, type AipRunways } from "@/lib/aip";

/** Distancias declaradas del AIP para un aeródromo chileno (o undefined). */
export function useAipRunways(icao: string) {
  const [data, setData] = useState<AipRunways[string] | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!/^SC[A-Z0-9]{2}$/.test(icao)) return;
    loadAipRunways().then((all) => alive && setData(all[icao])).catch(() => {});
    return () => { alive = false; };
  }, [icao]);
  return data;
}
