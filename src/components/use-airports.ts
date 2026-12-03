"use client";

import { useEffect, useState } from "react";
import { loadAirports, type Airport } from "@/lib/airports";

export function useAirports() {
  const [list, setList] = useState<Airport[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadAirports().then((l) => alive && setList(l)).catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);
  return { airports: list, error };
}
