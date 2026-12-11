"""Volcanes de Chile del AIP Vol. I (ENR 5.3.2): área de actividad volcánica = círculo de 3 NM.

Las coordenadas de la tabla vienen en grados y centésimas («17 72 S» = 17,72° S).
Uso: python3 scripts/aip-volcanes.py /ruta/AIP-VOL-I.txt (texto de pdftotext -layout)  →  public/data/aip-volcanes.json
"""
import json, os, re, sys

OUT = os.path.join(os.path.dirname(__file__), "..", "public", "data", "aip-volcanes.json")
ROW = re.compile(r"\s*(.+?)\s{2,}(\d{3,4}|Sin dato)\s+(\d{6}|S/N)\s+(\d{2,3}) (\d{2}) S\s+(\d{2,3}) (\d{2}) W\s+(CMR \w+) \(FIR (\w+)\)")
text = open(sys.argv[1], encoding="utf-8").read()
start = text.index("VOLCANES DE CHILE - VOLCANOS OF CHILE")
end = text.index("CONTACTOS VULCANOLÓGICOS", start)
out = []
for line in text[start:end].splitlines():
    m = ROW.match(line)
    if not m: continue
    name, elev, _, la, lac, lo, loc, cmr, fir = m.groups()
    out.append({"name": name.strip(), "elevM": None if elev == "Sin dato" else int(elev),
                "lat": -round(int(la) + int(lac) / 100, 2), "lon": -round(int(lo) + int(loc) / 100, 2), "cmr": cmr, "fir": fir})
json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "volcanes")
