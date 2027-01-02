"use client";

import { useNav, type Flight } from "./nav-provider";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { nativeTrack } from "@/lib/native-track";
import { Button } from "./sheet";
import { flightStats, phaseLabel, TAXI_MAX_KT } from "@/lib/flight-stats";
import { parseGpx, toGpx } from "@/lib/gpx";

const fmtDur = (ms: number) => {
  const m = Math.round(ms / 60000);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

const hhmm = (t: number) => new Date(t).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });

const fileName = (f: Flight) => `vuelo-${new Date(f.start).toISOString().slice(0, 16).replace(/[:T]/g, "-")}.gpx`;

/**
 * Comparte el vuelo con el menú del sistema (AirDrop, Archivos, Mail, WhatsApp…).
 * En la app del iPad las descargas no funcionan, así que se prueba en orden:
 * compartir archivo → compartir texto → copiar al portapapeles → descarga clásica (computador).
 */
async function shareFlight(f: Flight): Promise<string | null> {
  const gpx = toGpx(f);
  const name = fileName(f);
  const title = `Vuelo FlyWithFer ${new Date(f.start).toLocaleString("es")}`;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share) {
    try {
      const file = new File([gpx], name, { type: "application/gpx+xml" });
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title });
        return null;
      }
      await nav.share({ title, text: gpx });
      return null;
    } catch (e) {
      if ((e as Error).name === "AbortError") return null; // el usuario cerró el menú
    }
  }
  const touch = window.matchMedia("(pointer: coarse)").matches;
  if (touch && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(gpx);
      return "Vuelo copiado. Pégalo en un mensaje o en una nota para enviarlo.";
    } catch { /* sigue con la descarga */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([gpx], { type: "application/gpx+xml" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return null;
}

function FlightCard({ f, onDelete, onReplay }: { f: Flight; onDelete: () => void; onReplay?: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  // Se recalcula desde la traza, sin los saltos del GPS (arregla también vuelos ya guardados).
  const s = flightStats(f.points);
  return (
    <li className="rounded-xl bg-surface-2 p-3">
      <div className="flex items-baseline justify-between">
        <span className="font-semibold">{new Date(f.start).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" })}</span>
        <span className="text-sm text-muted">
          {new Date(f.start).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}–
          {new Date(f.end).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2 font-mono text-lg leading-tight font-semibold">
        <span><span className="block font-sans text-xs font-normal text-muted">En vuelo</span>{s.airMs > 0 ? fmtDur(s.airMs) : "—"}</span>
        <span><span className="block font-sans text-xs font-normal text-muted">Distancia</span>{s.airMs > 0 ? `${s.airNm.toFixed(1)} nm` : "—"}</span>
        <span><span className="block font-sans text-xs font-normal text-muted">Alt. máx. GPS</span>{s.maxAltFt != null ? `${Math.round(s.maxAltFt)} ft` : "—"}</span>
        <span><span className="block font-sans text-xs font-normal text-muted">GS máx.</span>{s.maxGsKt != null ? `${Math.round(s.maxGsKt)} kt` : "—"}</span>
      </div>
      <p className="mt-2 text-sm text-muted">
        Rodaje {fmtDur(s.taxiMs)} · {s.taxiNm.toFixed(1)} nm
        {s.takeoff != null && <> · Despegue {hhmm(s.takeoff)}</>}
        {s.landing != null && <> · Aterrizaje {hhmm(s.landing)}</>}
        {s.airMs === 0 && <> · Sin vuelo (nunca pasó de {TAXI_MAX_KT} kt)</>}
      </p>
      <div className="mt-3 flex gap-2">
        <Button className="grow border border-accent/50 !px-3 text-sm whitespace-nowrap text-accent" disabled={!onReplay || s.points.length < 2} onClick={onReplay}>Repetir vuelo</Button>
        <Button variant="primary" className="grow !px-3 text-sm" onClick={async () => setMsg(await shareFlight(f))}>Compartir</Button>
        <Button variant="danger" className="!px-3 text-sm" onClick={onDelete}>Borrar</Button>
      </div>
      {msg && <p className="mt-2 text-sm text-muted">{msg}</p>}
    </li>
  );
}

/** Traer a este aparato un vuelo grabado en otro: el archivo GPX que mandaste con «Compartir», o su texto pegado. */
function ImportGpx() {
  const { importFlights } = useNav();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = (texts: string[]) => {
    let found = 0, added = 0;
    const errors: string[] = [];
    for (const t of texts) {
      try {
        const list = parseGpx(t);
        found += list.length;
        added += importFlights(list);
      } catch (e) {
        errors.push((e as Error).message);
      }
    }
    if (!found) return setMsg({ ok: false, text: errors[0] ?? "No encontré vuelos." });
    const dup = found - added;
    setMsg({
      ok: true,
      text: added === 0
        ? (found === 1 ? "Ese vuelo ya estaba en tu bitácora." : "Esos vuelos ya estaban en tu bitácora.")
        : `${added === 1 ? "Vuelo agregado" : `${added} vuelos agregados`} a la bitácora.${dup ? ` ${dup} ya estaba${dup > 1 ? "n" : ""}.` : ""}`,
    });
    setPasting(false);
    setText("");
  };

  return (
    <div className="rounded-xl bg-surface-2 p-4">
      <p className="mb-3 text-sm text-muted">¿Grabaste el vuelo en otro aparato? Ahí toca «Compartir», mándate el archivo y ábrelo aquí.</p>
      <div className="flex gap-2">
        <Button className="flex-1 border border-accent/50 py-2 text-accent" onClick={() => { setMsg(null); fileRef.current?.click(); }}>Importar GPX</Button>
        <Button className="flex-1 border border-line py-2" onClick={() => { setMsg(null); setPasting((v) => !v); }}>{pasting ? "Cancelar" : "Pegar texto"}</Button>
      </div>
      <input ref={fileRef} type="file" multiple accept=".gpx,application/gpx+xml,application/xml,text/xml" className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) load(await Promise.all(files.map((f) => f.text())));
        }} />
      {pasting && (
        <div className="mt-3 space-y-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} autoFocus
            placeholder="Pega aquí el vuelo que copiaste (empieza con <?xml o <gpx)"
            className="w-full rounded-lg border border-line bg-surface p-2 font-mono text-xs" />
          <Button variant="primary" className="w-full py-2" disabled={!text.trim()} onClick={() => load([text])}>Agregar a la bitácora</Button>
        </div>
      )}
      {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-good" : "text-bad"}`}>{msg.text}</p>}
    </div>
  );
}

export function FlightLog() {
  const { fix, flights, recording, recordingStart, startRecording, stopRecording, deleteFlight, startReplay } = useNav();
  const router = useRouter();
  const [native, setNative] = useState(false);
  useEffect(() => setNative(nativeTrack.available()), []); // eslint-disable-line react-hooks/set-state-in-effect
  const totalMs = flights.reduce((s, f) => s + (f.end - f.start), 0);

  return (
    <div className="mx-auto max-w-2xl space-y-4 p-4">
      <div className="rounded-xl bg-surface-2 p-4">
        {recording && recordingStart ? (
          <>
            <p className="font-semibold text-bad">● Grabando desde las {new Date(recordingStart).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}</p>
            <p className="text-sm text-muted">{recording.length} puntos registrados{fix?.gsKt != null && <> · <span className="font-semibold">{phaseLabel(fix.gsKt)}</span></>}</p>
            <p className="mb-3 text-sm text-muted">
              {native
                ? "Puedes bloquear la pantalla o cambiar de app: sigue grabando (verás el indicador azul de ubicación)."
                : "Deja FlyWithFer abierta y la pantalla encendida: si la bloqueas o cambias de app, la grabación se pausa."}
            </p>
            <Button variant="danger" className="w-full" onClick={stopRecording}>Detener y guardar</Button>
          </>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted">Graba tu traza GPS durante el vuelo. Se guarda solo en este aparato; para verla en otro, compártela en GPX.</p>
            <Button variant="primary" className="w-full" onClick={startRecording}>Empezar a grabar</Button>
          </>
        )}
      </div>

      {!recording && <ImportGpx />}

      {flights.length > 0 && (
        <p className="text-sm text-muted">{flights.length} {flights.length === 1 ? "vuelo" : "vuelos"} · {fmtDur(totalMs)} en total</p>
      )}

      <ul className="space-y-2">
        {flights.map((f) => (
          <FlightCard key={f.id} f={f} onDelete={() => deleteFlight(f.id)}
            // Mientras se graba, la posición tiene que seguir saliendo del GPS.
            onReplay={recording ? undefined : () => { startReplay(f.id); router.push("/"); }} />
        ))}
      </ul>
      {recording && flights.length > 0 && <p className="text-center text-xs text-muted">Para repetir un vuelo en el mapa, primero detén la grabación.</p>}
      {flights.length === 0 && !recording && <p className="text-center text-sm text-muted">Aún no hay vuelos grabados.</p>}
    </div>
  );
}
