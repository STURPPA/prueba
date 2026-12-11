#!/usr/bin/env python3
"""Distancias declaradas (TORA, TODA, ASDA, LDA) de cada cabecera, sacadas del AIP de Chile.

- Vol. II: página «INFO RWY» de cada aeródromo (tabla «Información adicional de la pista»).
- Vol. I: tabla AD 2.13 «Distancias declaradas» de los aeropuertos internacionales.

Uso: python3 scripts/aip-runways.py <AIP VOL I.pdf> <AIP VOL II.pdf>
Escribe public/data/aip-runways.json: { "SCSE": { "src": "INFO RWY", "rwy": { "12": [1938, 1938, 1938, 1938] } } }
Necesita pdftotext (poppler).
"""
import json, re, subprocess, sys

vol1, vol2 = sys.argv[1], sys.argv[2]
index = json.load(open("public/data/aip-index.json"))["aerodromes"]

def page_text(pdf, n):
    return subprocess.run(["pdftotext", "-f", str(n), "-l", str(n), "-layout", pdf, "-"], capture_output=True, text=True, errors="ignore").stdout

RWY = re.compile(r"^\s{0,4}(\d{2}[LRC]?)\b(?!\s*(?:m|M|ft|FT|%|°|º))")
QUAD = re.compile(r"(\d{3,5}) ?m\s+(\d{3,5}) ?m\s+(\d{3,5}) ?m\s+(\d{3,5}) ?m")

def parse_info_rwy(text):
    if "TORA" not in text:
        return None
    body = text[text.index("TORA"):]
    end = re.search(r"SERVICIOS|MINIMOS|MÍNIMOS", body)
    if end:
        body = body[: end.start()]
    ids, quads = [], []
    for line in body.splitlines()[1:]:
        m = RWY.match(line)
        if m and 1 <= int(m.group(1)[:2]) <= 36:
            ids.append(m.group(1))
        q = QUAD.search(line)
        if q:
            quads.append([int(x) for x in q.groups()])
    # Celda combinada: una sola fila de distancias para las dos cabeceras de la pista.
    if len(ids) == 2 and len(quads) == 1:
        quads = quads * 2
    if not ids or len(ids) != len(quads):
        return None
    return dict(zip(ids, quads))

out = {}
for icao, ad in index.items():
    for c in ad["charts"]:
        if not c["label"].startswith("Información de pista"):
            continue
        m = re.search(r"v2-(\d+)", c["pages"][0])
        if not m:
            continue
        rw = parse_info_rwy(page_text(vol2, int(m.group(1))))
        if rw:
            out[icao] = {"src": "AIP Vol. II, INFO RWY", "rwy": rw}

# Vol. I, AD 2.13 (manda sobre la INFO RWY: es la tabla oficial de distancias declaradas).
text1 = subprocess.run(["pdftotext", "-layout", vol1, "-"], capture_output=True, text=True, errors="ignore").stdout
for m in re.finditer(r"(SC[A-Z]{2}) AD 2\.13", text1):
    icao = m.group(1)
    chunk = text1[m.end(): m.end() + 2500]
    stop = re.search(r"AD 2\.14", chunk)
    if stop:
        chunk = chunk[: stop.start()]
    rw = {}
    for line in chunk.splitlines():
        r = re.match(r"^\s*(\d{2}[LRC]?)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\b", line)
        if r:
            vals = [int(v.replace(".", "")) for v in r.groups()[1:]]
            if all(300 <= v <= 6000 for v in vals):
                rw[r.group(1)] = vals
    if rw:
        out[icao] = {"src": "AIP Vol. I, AD 2.13", "rwy": rw}

json.dump(out, open("public/data/aip-runways.json", "w"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "aeródromos con distancias declaradas")
