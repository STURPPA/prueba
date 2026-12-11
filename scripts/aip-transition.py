#!/usr/bin/env python3
"""Altitud de transición de cada aeródromo, leída de sus cartas SID, STAR, IAC y VAC del AIP de Chile
(«Altitud de Transición 10000FT» / «Transition Altitude 10000FT»; ENR 1.7: se indica en las cartas).

Uso: python3 scripts/aip-transition.py <AIP VOL I.pdf> <AIP VOL II.pdf>
Escribe public/data/aip-ta.json: { "SCEL": 10000, ... }. Necesita pdftotext (poppler).
"""
import collections, json, re, subprocess, sys

pdfs = {"v1": sys.argv[1], "v2": sys.argv[2]}
index = json.load(open("public/data/aip-index.json"))["aerodromes"]
TA = re.compile(r"(?:Altitud de Transici[oó]n|Transition Al+titude|TRANSITION ALTITUDE|ALTITUD DE TRANSICI[OÓ]N)\s*:?\s*(\d{1,2}[.,]?\d{3})\s*(?:FT|ft|PIES|')")
out = {}
for icao, ad in index.items():
    votes = collections.Counter()
    for c in ad["charts"]:
        if c["type"] not in ("SID", "STAR", "IAC", "VAC"):
            continue
        for p in c["pages"]:
            m = re.search(r"(v[12])-(\d+)", p)
            if not m:
                continue
            t = subprocess.run(["pdftotext", "-f", m.group(2), "-l", m.group(2), "-layout", pdfs[m.group(1)], "-"], capture_output=True, text=True, errors="ignore").stdout
            for x in TA.findall(t):
                votes[int(re.sub(r"[.,]", "", x))] += 1
    if votes:
        out[icao] = votes.most_common(1)[0][0]
json.dump(out, open("public/data/aip-ta.json", "w"), separators=(",", ":"))
print(len(out), "aeródromos con altitud de transición")
