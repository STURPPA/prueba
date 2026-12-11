"""Aeródromos terrestres del AIP Chile Vol. I (AD 3.1): superficie, resistencia, luces,
servicios (combustible, SSEI), horario, administrador/uso/teléfonos y observaciones.

Uso: python3 scripts/aip-ad3.py /ruta/AIP-VOL-I.pdf  →  public/data/aip-ad3.json
"""
import json, os, re, sys
import pdfplumber

PDF = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "data", "aip-ad3.json")

def clean(s):
    s = re.sub(r"[\ue000-\uf8ff]", "", (s or "").replace("\n", " "))
    return re.sub(r"\s+", " ", s).strip()

out = {}
last = None
with pdfplumber.open(PDF) as pdf:
    for n in range(801, 895):
        page = pdf.pages[n - 1]
        for tb in page.extract_tables():
            for row in tb:
                if len(row) < 17:
                    continue
                first = clean(row[0])
                m = re.search(r"\b(SC[A-Z0-9]{2})$", first)
                cells = [clean(c) for c in row]
                if m and cells[1] and not cells[1].startswith("Ver AD 2"):
                    icao = m.group(1)
                    lgt = " ".join(x for x in cells[10:14] if x and x not in ("x", "NIL"))
                    out[icao] = {
                        "name": first[: m.start()].strip(),
                        "sfc": cells[8] or None,
                        "rstg": cells[9] or None,
                        "lgt": lgt or None,
                        "ser": cells[14] if cells[14] not in ("", "NIL", "NIL NIL") else None,
                        "hours": cells[15] or None,
                        "adm": cells[16] or None,
                        "remarks": [],
                        "page": n,
                    }
                    last = icao
                elif m and cells[1].startswith("Ver AD 2"):
                    last = None
                else:
                    # Fila de observaciones: el texto largo cae en alguna celda, el nombre en la primera.
                    text = " ".join(c for c in cells[1:] if c)
                    if text and last and first and (first == "" or out[last]["name"].split("/")[0] in first or text.startswith("-")):
                        out[last]["remarks"].append(text)
# Aeropuertos con capítulo AD 2 (no están en AD 3.1): combustible de AD 2.4, fila 2.
AD2_FUEL = {
    "SCEL": "JET A-1 (ENEX) y AVGAS 100LL por camión reabastecedor, coordinar a CEL +56 921160138",
    "SCFA": "Jet A1, AVGAS 100LL por camión reabastecedor",
    "SCAR": "Jet A1, AVGAS 100 LL, lubricante 100 EE, AVOIL Turbo",
    "SCIE": "Jet A1, AVGAS 100-LL Copec Aviation H24 TEL/FAX +56 572415585 CEL +56950217699",
    "SCDA": "JET A-1, AVGAS 100/130 O/R",
    "SCIP": "Jet A1, AVGAS 100/130 *",
    "SCTE": "Enex Jet A-1, AVGAS 100LL camión reabastecedor, coordinar TEL +56944219527",
    "SCCI": "Jet A1",
}
for icao, ser in AD2_FUEL.items():
    out.setdefault(icao, {"name": "", "sfc": None, "rstg": None, "lgt": None, "ser": ser, "hours": None,
                          "adm": None, "remarks": [], "page": None, "src": "AD 2.4"})
for v in out.values():
    v["remarks"] = re.sub(r"\s+", " ", " ".join(v["remarks"])).strip() or None
json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "aeródromos")
