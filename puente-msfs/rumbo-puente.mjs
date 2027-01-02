// Puente FlyWithFer ↔ Microsoft Flight Simulator 2020.
// Lee por SimConnect la posición, altitud, rumbo y velocidad del avión y los envía a FlyWithFer
// por WebSocket (ws://<este PC>:8765/sim). Además sirve FlyWithFer en http://<este PC>:8765
// para abrirlo desde el celular en la misma wifi.
//
//   node rumbo-puente.mjs              conecta con el simulador
//   node rumbo-puente.mjs --simular    datos de prueba, sin simulador (vuelo en círculo sobre Santiago)
import http from "node:http";
import os from "node:os";
import { readFileSync, existsSync, writeFileSync, appendFileSync } from "node:fs";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { WebSocketServer } from "ws";

const here = dirname(fileURLToPath(import.meta.url));

// Todo lo que se muestra queda también en puente.log, para poder enviarlo si algo falla.
const LOG = join(here, "puente.log");
for (const k of ["log", "error"]) {
  const orig = console[k].bind(console);
  console[k] = (...a) => {
    orig(...a);
    try { appendFileSync(LOG, `[${new Date().toLocaleString()}] ${a.join(" ")}\n`); } catch { /* sin permiso de escritura */ }
  };
}
process.on("uncaughtException", (e) => {
  console.error("  Error:", e?.code === "EADDRINUSE" ? "el puerto ya está en uso (¿el puente ya está abierto en otra ventana?)" : e?.stack || e);
  process.exit(1);
});
const config = existsSync(join(here, "config.json")) ? JSON.parse(readFileSync(join(here, "config.json"), "utf8")) : {};
const PORT = Number(process.env.PORT || config.puerto || 8765);
let RUMBO_URL = String(process.env.RUMBO_URL || config.rumboUrl || "").replace(/\/+$/, "");
// La primera vez, preguntar la dirección de FlyWithFer (para abrirlo desde el celular) y guardarla.
if (!RUMBO_URL && !config.preguntado && process.stdin.isTTY) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question("\n  Dirección de tu FlyWithFer (ej. https://rumbo.vercel.app), o Enter para omitir: ")).trim();
  rl.close();
  RUMBO_URL = ans && !/^https?:\/\//.test(ans) ? `https://${ans}` : ans.replace(/\/+$/, "");
  writeFileSync(join(here, "config.json"), JSON.stringify({ ...config, rumboUrl: RUMBO_URL, preguntado: true }, null, 2));
}
const SIMULAR = process.argv.includes("--simular");

let last = null; // último dato del simulador
let simState = "esperando"; // esperando | conectado | sin-simulador

// ---------- Servidor web: WebSocket + FlyWithFer para el celular ----------

const HOP = new Set(["connection", "keep-alive", "transfer-encoding", "content-encoding", "content-length", "upgrade", "host", "strict-transport-security"]);

const server = http.createServer(async (req, res) => {
  if (req.url === "/estado") {
    res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" });
    res.end(JSON.stringify({ simulador: simState, dato: last }));
    return;
  }
  if (!RUMBO_URL) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<meta name=viewport content="width=device-width"><body style="font:16px system-ui;background:#0a0e13;color:#e8eef5;padding:24px">
      <h2>Puente FlyWithFer · MSFS</h2><p>Simulador: <b>${simState}</b></p>
      <p>Para abrir FlyWithFer desde el celular, escribe la dirección de tu FlyWithFer (la de Vercel) en <code>config.json</code> como <code>"rumboUrl"</code> y reinicia el puente.</p></body>`);
    return;
  }
  // Atajo: /simulador abre FlyWithFer con el simulador ya activado.
  if (req.url === "/simulador") { res.writeHead(302, { location: "/?sim=1" }); res.end(); return; }
  try {
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : await new Promise((ok) => {
      const parts = []; req.on("data", (c) => parts.push(c)); req.on("end", () => ok(Buffer.concat(parts)));
    });
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k) && typeof v === "string") headers[k] = v;
    headers["accept-encoding"] = "identity";
    const up = await fetch(RUMBO_URL + req.url, { method: req.method, headers, body, redirect: "manual" });
    const out = {};
    up.headers.forEach((v, k) => { if (!HOP.has(k)) out[k] = v; });
    if (out.location?.startsWith(RUMBO_URL)) out.location = out.location.slice(RUMBO_URL.length) || "/";
    res.writeHead(up.status, out);
    res.end(Buffer.from(await up.arrayBuffer()));
  } catch (e) {
    res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
    res.end("No se pudo abrir FlyWithFer desde este PC: " + e.message);
  }
});

const wss = new WebSocketServer({ server, path: "/sim" });
wss.on("connection", (ws, req) => {
  console.log(`  FlyWithFer conectado desde ${req.socket.remoteAddress?.replace("::ffff:", "")}`);
  if (last) ws.send(JSON.stringify(last));
  ws.on("close", () => console.log("  FlyWithFer desconectado"));
});
function broadcast(d) {
  last = d;
  const msg = JSON.stringify(d);
  for (const c of wss.clients) if (c.readyState === 1) c.send(msg);
}

server.listen(PORT, "0.0.0.0", () => {
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal).map((i) => i.address);
  console.log("\n  Puente FlyWithFer · Microsoft Flight Simulator\n");
  console.log("  En este PC, en FlyWithFer → Perfil → Flight Simulator: activar (se conecta solo).");
  if (RUMBO_URL) {
    console.log("  En el celular (misma wifi), abre:");
    for (const ip of ips) console.log(`     http://${ip}:${PORT}/simulador`);
  } else {
    console.log("  (Para usarlo en el celular, pon la dirección de tu FlyWithFer en config.json)");
  }
  console.log("");
});

// ---------- SimConnect ----------

const DEF = 1, REQ = 1, REQ_ONCE = 2;
const EV_SIMSTART = 1, EV_FLIGHT = 2, EV_AIRCRAFT = 3, EV_PAUSE = 4;
async function connectSim() {
  const { open, Protocol, SimConnectDataType, SimConnectPeriod, SimConnectConstants } = await import("node-simconnect");
  for (;;) {
    let timers = [];
    try {
      const { recvOpen, handle } = await open("FlyWithFer", Protocol.KittyHawk);
      console.log(`  Conectado a ${recvOpen.applicationName}. Enviando datos a FlyWithFer.`);
      simState = "conectado";
      const vars = [
        ["PLANE LATITUDE", "degrees"],
        ["PLANE LONGITUDE", "degrees"],
        ["PLANE ALTITUDE", "feet"],
        ["GROUND VELOCITY", "knots"],
        ["GPS GROUND TRUE TRACK", "degrees"],
        ["PLANE HEADING DEGREES TRUE", "degrees"],
        ["VERTICAL SPEED", "feet per minute"],
        ["AIRSPEED INDICATED", "knots"],
      ];
      for (const [name, unit] of vars) handle.addToDataDefinition(DEF, name, unit, SimConnectDataType.FLOAT64);
      handle.addToDataDefinition(DEF, "SIM ON GROUND", "bool", SimConnectDataType.INT32);

      // Pedir los datos en cada cuadro de simulación. Se vuelve a pedir al cargar un vuelo
      // o un avión, porque el simulador puede cortar la suscripción al pasar del menú al vuelo.
      const request = (why) => {
        handle.requestDataOnSimObject(REQ, DEF, SimConnectConstants.OBJECT_ID_USER, SimConnectPeriod.SIM_FRAME, 0, 0, 0, 0);
        if (why) console.log(`  Pidiendo datos al simulador (${why}).`);
      };
      request("inicio");
      handle.subscribeToSystemEvent(EV_SIMSTART, "SimStart");
      handle.subscribeToSystemEvent(EV_FLIGHT, "FlightLoaded");
      handle.subscribeToSystemEvent(EV_AIRCRAFT, "AircraftLoaded");
      handle.subscribeToSystemEvent(EV_PAUSE, "Pause");
      handle.on("event", (e) => {
        if (e.clientEventId === EV_SIMSTART) request("comenzó el vuelo");
        else if (e.clientEventId === EV_FLIGHT) request("vuelo cargado");
        else if (e.clientEventId === EV_AIRCRAFT) request("avión cargado");
        else if (e.clientEventId === EV_PAUSE) console.log(e.data ? "  Simulador en pausa." : "  Simulador en marcha.");
      });
      handle.on("exception", (e) => console.log(`  Aviso de SimConnect: ${e.exceptionName} (dato ${e.index})`));

      let lastData = 0, count = 0, lastSent = 0, readError = false;
      handle.on("simObjectData", (r) => {
        if (r.requestID !== REQ && r.requestID !== REQ_ONCE) return;
        try {
          const d = r.data;
          const lat = d.readFloat64(), lon = d.readFloat64(), altFt = d.readFloat64(), gsKt = d.readFloat64();
          const trk = d.readFloat64(), hdg = d.readFloat64(), vsFpm = d.readFloat64(), iasKt = d.readFloat64();
          const onGround = d.readInt32() === 1;
          const now = Date.now();
          lastData = now;
          count++;
          last = { lat, lon, altFt, gsKt, trk: gsKt > 3 ? trk : hdg, hdg, vsFpm, iasKt, onGround, t: now };
          // A FlyWithFer, 5 veces por segundo como máximo.
          if (now - lastSent >= 200) { lastSent = now; broadcast(last); }
        } catch (e) {
          if (!readError) console.log("  No se pudieron leer los datos del simulador:", e.message);
          readError = true;
        }
      });

      // Si dejan de llegar datos, volver a pedirlos (una vez y la suscripción completa).
      timers.push(setInterval(() => {
        if (Date.now() - lastData > 2000) {
          handle.requestDataOnSimObject(REQ_ONCE, DEF, SimConnectConstants.OBJECT_ID_USER, SimConnectPeriod.ONCE, 0, 0, 0, 0);
          request();
        }
      }, 2000));
      // Resumen cada 10 s en la ventana y en puente.log.
      timers.push(setInterval(() => {
        const l = last;
        console.log(`  ${count} datos en 10 s · ${l ? `${l.lat.toFixed(4)}, ${l.lon.toFixed(4)} · ${Math.round(l.altFt)} ft · ${Math.round(l.gsKt)} kt · ${l.onGround ? "en tierra" : "en vuelo"}` : "sin posición"} · ${wss.clients.size} FlyWithFer conectado(s)`);
        count = 0;
      }, 10000));

      await new Promise((resolve) => {
        handle.on("quit", resolve);
        handle.on("close", resolve);
        handle.on("error", (e) => { console.log("  Error de conexión con el simulador:", e?.message ?? e); resolve(); });
      });
      console.log("  Se perdió la conexión con el simulador. Reintentando…");
    } catch {
      if (simState !== "sin-simulador") console.log("  Esperando a Microsoft Flight Simulator… (ábrelo y entra a un vuelo)");
      simState = "sin-simulador";
    } finally {
      timers.forEach(clearInterval);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}

function fakeSim() {
  console.log("  Modo de prueba: avión simulado volando en círculos sobre Santiago.");
  simState = "conectado";
  let a = 0;
  setInterval(() => {
    a += 0.004;
    const lat = -33.45 + 0.15 * Math.sin(a), lon = -70.6 + 0.18 * Math.cos(a);
    const trk = (((Math.atan2(-Math.sin(a) * 0.18 * Math.cos(lat * Math.PI / 180), Math.cos(a) * 0.15) * 180) / Math.PI) + 360) % 360;
    broadcast({ lat, lon, altFt: 4500 + 300 * Math.sin(a * 3), gsKt: 110, trk, hdg: trk, vsFpm: 0, iasKt: 105, onGround: false, t: Date.now() });
  }, 250);
}

if (SIMULAR) fakeSim(); else connectSim();
