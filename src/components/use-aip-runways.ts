"use client";

import { useEffect, useState } from "react";
import { loadAipAd3, loadAipFreqs, loadAipRunways, type AipAd3, type AipFreqs, type AipRunways } from "@/lib/aip";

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

/** Frecuencias oficiales del AIP para un aeródromo chileno controlado o con AFIS (o undefined). */
export function useAipFreqs(icao: string | null | undefined) {
  const [data, setData] = useState<AipFreqs[string] | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!icao || !/^SC[A-Z0-9]{2}$/.test(icao)) return;
    loadAipFreqs().then((all) => alive && setData(all[icao])).catch(() => {});
    return () => { alive = false; };
  }, [icao]);
  return icao ? data : undefined;
}

/** Datos de AD 3.1 del AIP (aeródromos terrestres sin capítulo AD 2), o undefined. */
export function useAipAd3(icao: string | null | undefined) {
  const [data, setData] = useState<AipAd3 | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (!icao || !/^SC[A-Z0-9]{2}$/.test(icao)) return;
    loadAipAd3().then((all) => alive && setData(all[icao])).catch(() => {});
    return () => { alive = false; };
  }, [icao]);
  return icao ? data : undefined;
}
