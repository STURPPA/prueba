// Exporta la ruta de FlyWithFer como plan de vuelo .PLN de Microsoft Flight Simulator 2020.
import type { Waypoint } from "@/components/nav-provider";
import { loadAllAirports } from "./airports";
import { pointCruise } from "./leg-alt";

const ICAO = /^[A-Z0-9]{4}$/;

function dms(v: number, pos: string, neg: string) {
  const a = Math.abs(v);
  const d = Math.floor(a);
  const mFull = (a - d) * 60;
  const m = Math.floor(mFull);
  const s = (mFull - m) * 60;
  return `${v >= 0 ? pos : neg}${d}° ${m}' ${s.toFixed(2)}"`;
}
/** Formato de posición del .PLN: N33° 27' 22.68",W70° 32' 48.12",+004500.00 */
export function lla(lat: number, lon: number, altFt: number) {
  const alt = `${altFt < 0 ? "-" : "+"}${Math.abs(altFt).toFixed(2).padStart(9, "0")}`;
  return `${dms(lat, "N", "S")},${dms(lon, "E", "W")},${alt}`;
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function buildPln(route: Waypoint[], cruiseFt: number): Promise<{ name: string; text: string }> {
  if (route.length < 2) throw new Error("La ruta necesita al menos dos puntos.");
  const airports = await loadAllAirports();
  const byIdent = new Map(airports.map((a) => [a.ident, a]));
  const apt = (w: Waypoint) => (w.ident && ICAO.test(w.ident) && !w.proc ? byIdent.get(w.ident) : undefined);

  const first = route[0], last = route[route.length - 1];
  const dep = apt(first), dest = apt(last);
  const depId = dep?.ident ?? "CUSTD";
  const destId = dest?.ident ?? "CUSTA";
  const used = new Set<string>();
  const idOf = (w: Waypoint, i: number) => {
    const base = (w.ident || w.name || `WP${i}`).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10) || `WP${i}`;
    let id = base, n = 2;
    while (used.has(id)) id = `${base.slice(0, 8)}${n++}`;
    used.add(id);
    return id;
  };

  // Con altitud por tramo, cada punto lleva la altitud del tramo más alto que lo toca.
  const at = pointCruise(route, cruiseFt);
  const wps = route.map((w, i) => {
    const a = (i === 0 && dep) || (i === route.length - 1 && dest) ? apt(w) : undefined;
    const id = a ? a.ident : idOf(w, i);
    if (a) used.add(a.ident);
    const alt = a ? (a.elevFt ?? 0) : at[i];
    const lines = [
      `        <ATCWaypoint id="${xml(id)}">`,
      `            <ATCWaypointType>${a ? "Airport" : "User"}</ATCWaypointType>`,
      `            <WorldPosition>${lla(w.lat, w.lon, alt)}</WorldPosition>`,
    ];
    if (a) lines.push(`            <ICAO>`, `                <ICAOIdent>${xml(a.ident)}</ICAOIdent>`, `            </ICAO>`);
    lines.push(`        </ATCWaypoint>`);
    return lines.join("\n");
  });

  const depName = dep?.name ?? first.name;
  const destName = dest?.name ?? last.name;
  const text = `<?xml version="1.0" encoding="UTF-8"?>
<SimBase.Document Type="AceXML" version="1,0">
    <Descr>AceXML Document</Descr>
    <FlightPlan.FlightPlan>
        <Title>${xml(depId)} to ${xml(destId)}</Title>
        <FPType>VFR</FPType>
        <RouteType>Direct</RouteType>
        <CruisingAlt>${Math.round(Math.max(...at))}.000</CruisingAlt>
        <DepartureID>${xml(depId)}</DepartureID>
        <DepartureLLA>${lla(first.lat, first.lon, dep?.elevFt ?? 0)}</DepartureLLA>
        <DestinationID>${xml(destId)}</DestinationID>
        <DestinationLLA>${lla(last.lat, last.lon, dest?.elevFt ?? 0)}</DestinationLLA>
        <Descr>${xml(depId)}, ${xml(destId)} · FlyWithFer</Descr>
        <DepartureName>${xml(depName)}</DepartureName>
        <DestinationName>${xml(destName)}</DestinationName>
        <AppVersion>
            <AppVersionMajor>11</AppVersionMajor>
            <AppVersionBuild>282174</AppVersionBuild>
        </AppVersion>
${wps.join("\n")}
    </FlightPlan.FlightPlan>
</SimBase.Document>
`;
  return { name: `${depId}${destId}.pln`, text };
}

export async function downloadPln(route: Waypoint[], cruiseFt: number) {
  const { name, text } = await buildPln(route, cruiseFt);
  const url = URL.createObjectURL(new Blob([text], { type: "application/xml" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
