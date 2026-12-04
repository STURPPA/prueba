import type { NextRequest } from "next/server";

/**
 * Cámaras de la DGAC de un aeródromo (aipchile.dgac.gob.cl/camara_ubicacion): lee la página
 * pública y devuelve la última foto de cada cámara. Las fotos se sirven por /api/cams/img.
 */
export type AeroCam = { name: string; img: string; time: string | null };

const decode = (s: string) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");

export async function GET(_req: NextRequest, ctx: RouteContext<"/api/cams/[icao]">) {
  const { icao: raw } = await ctx.params;
  const icao = raw.toUpperCase();
  if (!/^SC[A-Z0-9]{2}$/.test(icao)) return Response.json({ cams: [], page: null });
  const page = `https://aipchile.dgac.gob.cl/camara_ubicacion/show/designador/${icao}`;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(page, { headers: { "User-Agent": "Rumbo/1.0 (navegacion VFR)", Accept: "text/html" }, signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error(String(r.status));
    const html = await r.text();
    const cams: AeroCam[] = [];
    const re = /(?:src|href)=["']([^"']*\/camara\/ftp\/[^"']+\.(?:jpe?g|png))["']/gi;
    for (const m of html.matchAll(re)) {
      const url = new URL(decode(m[1]), page).href;
      if (cams.some((c) => c.img.endsWith(encodeURIComponent(url)))) continue;
      // Nombre: carpeta de la foto de referencia que sigue («/uploads/camara/sctb/N-Este/…»), o la carpeta de la foto.
      const after = html.slice(m.index!, m.index! + 2500);
      const ref = after.match(/\/uploads\/camara\/[^/]+\/([^/"']+)\//i)?.[1];
      const folder = url.split("/").slice(-2, -1)[0];
      const time = after.replace(/<[^>]+>/g, " ").match(/(\d{2}:\d{2}(?::\d{2})?)\s*(?:UTC|Z)\b/i)?.[1] ?? null;
      cams.push({ name: decodeURIComponent(ref ?? folder ?? `Cámara ${cams.length + 1}`), img: `/api/cams/img?u=${encodeURIComponent(url)}`, time });
    }
    return Response.json({ cams, page }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch (e) {
    return Response.json({ cams: [], page, error: e instanceof Error ? e.message : "error" }, { headers: { "Cache-Control": "no-store" } });
  }
}
