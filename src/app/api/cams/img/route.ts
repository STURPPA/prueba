import type { NextRequest } from "next/server";

/** Intermediario para las fotos de las cámaras de la DGAC (solo ese servidor y esa carpeta). */
export async function GET(req: NextRequest) {
  const u = req.nextUrl.searchParams.get("u") ?? "";
  let url: URL;
  try { url = new URL(u); } catch { return new Response("URL no válida", { status: 400 }); }
  if (url.protocol !== "https:" || url.hostname !== "aipchile.dgac.gob.cl" || !url.pathname.startsWith("/camara/ftp/")) {
    return new Response("No permitido", { status: 403 });
  }
  const r = await fetch(url, { headers: { "User-Agent": "Rumbo/1.0 (navegacion VFR)", Referer: "https://aipchile.dgac.gob.cl/" } }).catch(() => null);
  if (!r?.ok) return new Response("Sin imagen", { status: 502 });
  return new Response(r.body, {
    headers: { "Content-Type": r.headers.get("content-type") ?? "image/jpeg", "Cache-Control": "public, max-age=60, s-maxage=60" },
  });
}
