"use client";

import { useNav, type Flight } from "./nav-provider";
import { Button } from "./sheet";

const fmtDur = (ms: number) => {
  const m = Math.round(ms / 60000);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

function toGpx(f: Flight) {
  const pts = f.points
    .map(([lon, lat, alt, t]) =>
      `<trkpt lat="${lat}" lon="${lon}">${alt != null ? `<ele>${(alt / 3.28084).toFixed(1)}</ele>` : ""}<time>${new Date(t).toISOString()}</time></trkpt>`)
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Rumbo" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Vuelo ${new Date(f.start).toLocaleString("es")}</name><trkseg>${pts}</trkseg></trk></gpx>`;
}

function download(f: Flight) {
  const blob = new Blob([toGpx(f)], { type: "application/gpx+xml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `vuelo-${new Date(f.start).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.gpx`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function FlightLog() {
  const { flights, recording, recordingStart, startRecording, stopRecording, deleteFlight } = useNav();
  const totalMs = flights.reduce((s, f) => s + (f.end - f.start), 0);

  return (
    <div className="space-y-4 p-4">
      <div className="rounded-xl bg-surface-2 p-4">
        {recording && recordingStart ? (
          <>
            <p className="font-semibold text-bad">● Grabando desde las {new Date(recordingStart).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</p>
            <p className="mb-3 text-sm text-muted">{recording.length} puntos registrados</p>
            <Button variant="danger" className="w-full" onClick={stopRecording}>Detener y guardar</Button>
          </>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">Graba tu traza GPS durante el vuelo. Se guarda solo en este dispositivo y puedes exportarla en GPX.</p>
            <Button variant="route" className="w-full" onClick={startRecording}>Empezar a grabar</Button>
          </>
        )}
      </div>

      {flights.length > 0 && (
        <p className="text-sm text-muted">{flights.length} vuelos · {fmtDur(totalMs)} en total</p>
      )}

      <ul className="space-y-2">
        {flights.map((f) => (
          <li key={f.id} className="rounded-xl bg-surface-2 p-3">
            <div className="flex items-baseline justify-between">
              <span className="font-semibold">{new Date(f.start).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" })}</span>
              <span className="text-sm text-muted">
                {new Date(f.start).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}–
                {new Date(f.end).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2 font-mono text-sm">
              <span><span className="block text-[10px] text-muted">TIEMPO</span>{fmtDur(f.end - f.start)}</span>
              <span><span className="block text-[10px] text-muted">DIST</span>{f.distNm.toFixed(1)} nm</span>
              <span><span className="block text-[10px] text-muted">ALT MÁX</span>{f.maxAltFt != null ? `${Math.round(f.maxAltFt)} ft` : "—"}</span>
              <span><span className="block text-[10px] text-muted">GS MÁX</span>{f.maxGsKt != null ? `${Math.round(f.maxGsKt)} kt` : "—"}</span>
            </div>
            <div className="mt-3 flex gap-2">
              <Button className="flex-1 py-2" onClick={() => download(f)}>Exportar GPX</Button>
              <Button variant="danger" className="py-2" onClick={() => deleteFlight(f.id)}>Borrar</Button>
            </div>
          </li>
        ))}
      </ul>
      {flights.length === 0 && !recording && <p className="text-center text-sm text-muted">Aún no hay vuelos grabados.</p>}
    </div>
  );
}
