"""Rutas visuales y procedimientos VFR locales del AIP Chile Vol. I (ENR 7).

Renderiza las páginas a WebP en public/aip/<OACI>/ y las añade a public/data/aip-index.json
con tipo "VFR". Uso: python3 scripts/aip-enr7.py /ruta/AIP-VOL-I.pdf
"""
import io, json, os, subprocess, sys
from PIL import Image

PDF = sys.argv[1]
ROOT = os.path.join(os.path.dirname(__file__), "..", "public")

# (etiqueta, páginas del PDF, dpi). Las cartas (mapas) se renderizan con más resolución.
SALIDAS = ("Rutas visuales de salida · TMA Santiago (ENR 7.1)", [543, 544, 545], 125)
LLEGADAS = ("Rutas visuales de llegada · TMA Santiago (ENR 7.5)", [547, 548, 549, 550], 125)
CARTA = ("Carta de rutas visuales · TMA Santiago (ENR 7.9)", [551, 552], 190)
TOBALABA = ("Encaminamiento VFR a Tobalaba: puntos de llamada y esperas (ENR 7.11)", [553, 554, 555, 556], 125)
VICHUQUEN = ("Rutas visuales Santiago–Vichuquén (ENR 7.15)", [557, 558], 190)
PELDEHUE = ("Procedimientos Peldehue (SCPD) (ENR 7.17)", [559, 560, 561, 562], 125)
CHACABUCO = ("Procedimientos La Victoria de Chacabuco (SCVH) (ENR 7.21)", [563, 564, 565], 125)

ASSIGN = {
    "SCTB": [TOBALABA, SALIDAS, LLEGADAS, CARTA, VICHUQUEN],
    "SCLC": [SALIDAS, LLEGADAS, CARTA, VICHUQUEN],
    "SCPD": [PELDEHUE, CHACABUCO],
    "SCVH": [CHACABUCO, PELDEHUE],
    "SCSD": [VICHUQUEN],
}

rendered = {}
def render(page, dpi):
    if page not in rendered:
        png = subprocess.run(["pdftoppm", "-r", str(dpi), "-f", str(page), "-l", str(page), "-png", PDF],
                             capture_output=True, check=True).stdout
        buf = io.BytesIO()
        Image.open(io.BytesIO(png)).convert("RGB").save(buf, "WEBP", quality=72, method=6)
        rendered[page] = buf.getvalue()
    return rendered[page]

idx_path = os.path.join(ROOT, "data", "aip-index.json")
idx = json.load(open(idx_path))
for icao, charts in ASSIGN.items():
    ad = idx["aerodromes"].get(icao)
    if not ad:
        print("sin entrada", icao); continue
    ad["charts"] = [c for c in ad["charts"] if c["type"] != "VFR"]
    os.makedirs(os.path.join(ROOT, "aip", icao), exist_ok=True)
    for label, pages, dpi in charts:
        urls = []
        for p in pages:
            name = f"v1-{p}.webp"
            with open(os.path.join(ROOT, "aip", icao, name), "wb") as f:
                f.write(render(p, dpi))
            urls.append(f"/aip/{icao}/{name}")
        ad["charts"].append({"type": "VFR", "label": label, "pages": urls})
    print(icao, len(charts), "cartas VFR")
json.dump(idx, open(idx_path, "w"), ensure_ascii=False, separators=(",", ":"))
