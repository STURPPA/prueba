import { NextResponse, type NextRequest } from "next/server";

// Puerta de acceso: toda la app pide usuario y contraseña (autenticación básica del navegador).
// Las credenciales vienen de las variables de entorno RUMBO_USUARIO y RUMBO_CLAVE (en Vercel,
// Settings → Environment Variables); nunca van en el código.
// Si faltan, la app queda cerrada con un aviso, para que nunca quede abierta por error.
//
// Sin conexión sigue funcionando: el service worker sirve lo guardado sin pasar por aquí.
// El puente de MSFS reenvía el encabezado Authorization, así que el celular pide la clave
// una vez y luego navega normal.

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
<title>Rumbo</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0e13;color:#e8eef5;font:16px system-ui,sans-serif">
<div style="max-width:340px;padding:24px;text-align:center"><h1 style="font-size:22px;margin:0 0 8px">${title}</h1>
<p style="color:#9aa8b8;line-height:1.5;margin:0">${body}</p></div></body></html>`;

export function proxy(request: NextRequest) {
  const user = process.env.RUMBO_USUARIO;
  const pass = process.env.RUMBO_CLAVE;

  if (!user || !pass) {
    return new NextResponse(
      page("Rumbo está cerrado", "Falta configurar el usuario y la contraseña de acceso."),
      { status: 503, headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "cache-control": "no-store" } },
    );
  }

  const given = decodeBasic(request.headers.get("authorization"));
  if (given && sameText(given[0], user) && sameText(given[1], pass)) return NextResponse.next();

  return new NextResponse(
    page("Rumbo es privado", "Necesitas usuario y contraseña para entrar. Recarga la página para intentarlo de nuevo."),
    {
      status: 401,
      headers: {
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
