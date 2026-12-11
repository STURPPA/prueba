#!/usr/bin/env python3
"""
Radioayudas (VOR/DME, DVOR, TVOR y NDB) del AIP Chile Vol. I, GEN 2.5, con frecuencia, canal DME y
alcance → public/data/aip-navaids.json. Se dejan fuera ILS (LOC/GP/LMM), que se ven en las cartas IAC.

GEN 2.5 se lee con pdftotext -layout: cada radioayuda es la fila con coordenadas; el tipo, la
frecuencia y el canal caen en esa fila o en la de arriba/abajo. El VOR de El Bosque (BQE) solo está
en ENR 4.1 y se añade a mano.

Uso: python3 scripts/aip-navaids.py "<AIP VOL I.pdf>"
"""
import json, re, subprocess, sys

PDF = sys.argv[1]
PAGES = (113, 115)  # GEN 2.5-1 a 2.5-3
OUT = "public/data/aip-navaids.json"

text = subprocess.run(["pdftotext", "-f", str(PAGES[0]), "-l", str(PAGES[1]), "-layout", PDF, "-"],
                      capture_output=True, text=True, errors="ignore").stdout
L = text.split("\n")
CO = re.compile(r"(\d{2}) (\d{2}) (\d{2}(?:\.\d+)?) ?S ?(\d{2,3}) (\d{2}) (\d{2}(?:\.\d+)?) ?[WS]")
ID = re.compile(r"^[A-Z]{2,4}$")
FREQ = re.compile(r"(\d{2,3}(?:\.\d{1,2})?)\s*(MHz|KHz)?", re.I)
ICAO = re.compile(r"\b(SC[A-Z]{2})\b")
NAMES = {"TBN": "Tabón", "TOY": "Tongoy", "VTN": "Ventanas"}

def dms(d, m, s): return int(d) + int(m) / 60 + float(s) / 3600

# Aeródromo de la estación: el OACI del texto cuyo aeródromo (base de aeródromos) está más cerca.
APTS = {a[0]: (a[3], a[4]) for a in json.load(open("public/data/airports.json")) if a[6] in ("CL", "AQ")}
CODES = sorted(set(ICAO.findall(text)) & APTS.keys())

def station(lat, lon):
    best = min(CODES, key=lambda c: (APTS[c][0] - lat) ** 2 + ((APTS[c][1] - lon) * 0.85) ** 2)
    d = ((APTS[best][0] - lat) ** 2 + ((APTS[best][1] - lon) * 0.85) ** 2) ** 0.5 * 60
    return best if d < 8 else None

out = []
for i, line in enumerate(L):
    m = CO.search(line)
    if not m: continue
    s = m.start()
    seg = lambda j: L[j][24:s] if 0 <= j < len(L) and len(L[j]) > 24 else ""
    cur = seg(i).split()
    if not cur:
        continue
    ident = cur[0] if ID.match(cur[0]) else None
    if not ident: continue  # "-": senda de planeo o radiobaliza del ILS
    near = " ".join([seg(i - 1), seg(i), seg(i + 1)])
    TY = r"\b(T?D?VOR/?|DME|ILS|LOC|L)\b"
    typ = re.sub(r"\s+", "", " ".join(re.findall(TY, seg(i)) if re.search(r"\b(L|ILS|LOC)\b", seg(i)) else re.findall(TY, near)))
    if "ILS" in typ or "LOC" in typ: continue
    typ = "NDB" if typ == "L" else re.sub(r"/?DME.*", "/DME", typ).replace("//", "/")
    freq = None
    for j in (i, i - 1, i + 1):
        f = re.search(r"(\d{2,3}\.\d{1,2}|\d{3})\s*(MHz|KHz)?", seg(j)[len(ident) + 2:] if j == i else seg(j))
        if f and not re.search(r"CH\s*$", seg(j)[:f.start()]):
            v = float(f[1])
            unit = "kHz" if (f[2] or "").lower() == "khz" or v < 108 or v > 1000 else "MHz"
            if unit == "kHz" and v >= 108 and v < 200 and "VOR" in typ: unit = "MHz"
            freq = f"{v:.1f} MHz" if unit == "MHz" else f"{int(v)} kHz"
            break
    ch = re.search(r"CH\s*(\d{2,3}[XY])", near)
    scope = line[m.end():].split()
    lat, lon = -dms(m[1], m[2], m[3]), -dms(m[4], m[5], m[6])
    icao = station(lat, lon) if ident not in NAMES else None
    out.append({"id": ident, "type": typ, "freq": freq, "ch": ch[1] if ch else None,
                "lat": round(lat, 5), "lon": round(lon, 5), "ad": icao, "name": NAMES.get(ident),
                "scope": scope[0] if scope and re.match(r"^A?E?$", scope[0]) else None, "src": "GEN 2.5"})

# Solo en ENR 4.1 (AD El Bosque).
out.append({"id": "BQE", "type": "VOR/DME", "freq": "117.5 MHz", "ch": "122X", "lat": round(-dms(33, 33, 50), 5),
            "lon": round(-dms(70, 41, 27), 5), "ad": "SCBQ", "name": None, "scope": None, "src": "ENR 4.1"})
json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
for n in out: print(n)
print(len(out), "radioayudas")
