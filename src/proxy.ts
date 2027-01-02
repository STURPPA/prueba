import { NextResponse, type NextRequest } from "next/server";

// Puerta de acceso: toda la app pide usuario y contraseña (autenticación básica del navegador).
// Por defecto vale el usuario de abajo y la clave cuyo resumen SHA-256 está en CLAVE_SHA256
// (la clave en sí no está en el código). Para cambiarlos sin tocar código, crear en Vercel
// (Settings → Environment Variables) RUMBO_USUARIO y RUMBO_CLAVE: si existen, mandan ellas.
//
// Sin conexión sigue funcionando: el service worker sirve lo guardado sin pasar por aquí.
// El puente de MSFS reenvía el encabezado Authorization, así que el celular pide la clave
// una vez y luego navega normal.

const USUARIO = "fernando";
const CLAVE_SHA256 = "b39985fea3e116fdeb8ea252c7746203c3a173f96ddb405552ba4fb33a950156";

async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Comparación que tarda lo mismo acierte o no, para no dar pistas sobre la clave. */
function sameText(a: string, b: string) {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function decodeBasic(header: string | null): [string, string] | null {
  if (!header?.startsWith("Basic ")) return null;
  try {
    const bytes = Uint8Array.from(atob(header.slice(6).trim()), (c) => c.charCodeAt(0));
    const text = new TextDecoder().decode(bytes);
    const i = text.indexOf(":");
    return i < 0 ? null : [text.slice(0, i), text.slice(i + 1)];
  } catch {
    return null;
  }
}

const page = (title: string, body: string) =>
  `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FlyWithFer</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0e13;color:#e8eef5;font:16px system-ui,sans-serif">
<div style="max-width:340px;padding:24px;text-align:center"><h1 style="font-size:22px;margin:0 0 8px">${title}</h1>
<p style="color:#9aa8b8;line-height:1.5;margin:0">${body}</p></div></body></html>`;

async function valid(given: [string, string] | null) {
  if (!given) return false;
  const envUser = process.env.RUMBO_USUARIO;
  const envPass = process.env.RUMBO_CLAVE;
  if (envUser && envPass) return sameText(given[0], envUser) && sameText(given[1], envPass);
  return sameText(given[0], USUARIO) && sameText(await sha256(given[1]), CLAVE_SHA256);
}

export async function proxy(request: NextRequest) {
  if (await valid(decodeBasic(request.headers.get("authorization")))) return NextResponse.next();

  return new NextResponse(
    page("FlyWithFer es privado", "Necesitas usuario y contraseña para entrar. Recarga la página para intentarlo de nuevo."),
    {
      status: 401,
      headers: {
        // El nombre viejo se queda a propósito: si cambia, cada equipo vuelve a pedir la clave guardada.
        "www-authenticate": 'Basic realm="Rumbo", charset="UTF-8"',
        "content-type": "text/html; charset=utf-8",
        "x-robots-tag": "noindex",
        "cache-control": "no-store",
      },
    },
  );
}

export const config = {
  // Todo, menos lo que el navegador pide sin enviar la clave (manifiesto e íconos para instalar
  // la app) y el service worker, que no contienen nada del proyecto.
  matcher: ["/((?!manifest\\.webmanifest$|icon|apple-icon|sw\\.js$|favicon\\.ico$).*)"],
};
