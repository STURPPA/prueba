#!/usr/bin/env python3
"""
Puntos de notificación visual con coordenadas publicadas en el AIP Chile Vol. I (ENR 7.8, «Relación
de puntos geográficos», TMA Santiago) → public/data/aip-vfr-points.json.

Los demás puntos visuales del AIP salen solo dibujados en las cartas (VAC y ENR 7.9, que la app ya
muestra encima del mapa) o descritos por rumbo y distancia, sin coordenadas: no se inventan.

Uso: python3 scripts/aip-vfr-points.py "<AIP VOL I.pdf>"
"""
import json, re, subprocess, sys

PAGE = 549  # ENR 7.8
text = subprocess.run(["pdftotext", "-f", str(PAGE), "-l", str(PAGE), "-layout", sys.argv[1], "-"],
                      capture_output=True, text=True, errors="ignore").stdout
desc = dict(re.findall(r"^\s*[A-Z]:\s+([A-Z ]+?)\s{2,}(.+?)\s*$", text, re.M))
PT = re.compile(r"^\s*([A-Z][A-Z ]+?)\s+\(Punto ([A-Z])\):?\s+Lat (\d+)°(\d+)’(\d+)”\s*Sur Long 0?(\d+)°(\d+)’(\d+)”", re.M)
out = []
for m in PT.finditer(text):
    name = m[1].strip()
    key = name.replace(" ", "")
    out.append({"name": key, "point": m[2], "desc": desc.get(key) or desc.get(name),
                "lat": round(-(int(m[3]) + int(m[4]) / 60 + int(m[5]) / 3600), 5),
                "lon": round(-(int(m[6]) + int(m[7]) / 60 + int(m[8]) / 3600), 5), "src": "ENR 7.8"})
json.dump(out, open("public/data/aip-vfr-points.json", "w"), ensure_ascii=False, separators=(",", ":"))
for p in out: print(p)
print(len(out), "puntos")
