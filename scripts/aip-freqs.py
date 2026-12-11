#!/usr/bin/env python3
"""
Frecuencias oficiales de los aeródromos controlados y con AFIS (AIP Chile VOL I, ENR 4.1 punto 4)
→ public/data/aip-freqs.json. Solo servicios de comunicación (no radioayudas).

La tabla se lee con sus celdas; las pocas filas que el PDF fusiona o desplaza se transcribieron a
mano de la misma página (OVERRIDE).

Uso: python3 scripts/aip-freqs.py "<AIP VOL I.pdf>"
"""
import json, re, sys
import pdfplumber

OUT = "public/data/aip-freqs.json"
COMM = re.compile(r"^(APP|APP/RDR|RDR|ACC|ACC/RDR|TWR|GNDC|DLVRY|FSS|AFIS|ATIS|TIBA|INFO|G/A/G)$")
LABEL = {"APP": "Aproximación", "APP/RDR": "Aproximación radar", "RDR": "Radar", "ACC": "Control de área", "ACC/RDR": "Control de área radar", "TWR": "Torre",
         "GNDC": "Control terrestre", "DLVRY": "Autorizaciones", "FSS": "Radio", "AFIS": "Información de aeródromo (AFIS)",
         "ATIS": "ATIS", "TIBA": "TIBA", "INFO": "Información", "G/A/G": "Radio (HF)"}
FREQ = re.compile(r"(?:\b([EW])\s+)?(\d{3,5}[.,]?\d{0,3})\s*(MHz|KHz)", re.I)

# Filas que el PDF fusiona o desplaza: transcritas de ENR 4.1.
OVERRIDE = {
    "SCTB": [("TWR", "Tobalaba Torre", ["122.900"]), ("GNDC", "Tobalaba Control Terrestre", ["118.700"])],
    "SCGZ": [("APP", "Williams Aproximación", ["118.500"]), ("TWR", "Williams Torre", ["118.500"]),
             ("GNDC", "Williams Control Terrestre", ["120.900"]), ("G/A/G", "Williams Radio", ["6649 kHz"])],
    "SCCI": [("RDR", "Punta Arenas Centro", ["123.900", "128.100"]), ("TWR", "Punta Arenas Torre", ["118.700"]),
             ("GNDC", "Punta Arenas Control Terrestre", ["121.900"]), ("FSS", "Punta Arenas Radio", ["3446 kHz", "5481 kHz", "6649 kHz", "10024 kHz"])],
    "SCRM": [("APP", "Marsh Aproximación", ["119.700"]), ("TWR", "Marsh Torre", ["118.100", "121.500"]),
             ("FSS", "Marsh Radio", ["6649 kHz", "8867 kHz", "17907 kHz"]), ("TIBA", "", ["129.700"])],
    "SCON": [("AFIS", "Quellón Información", ["126.700"])],
}

def freqs(cell):
    out = []
    for side, num, unit in FREQ.findall(cell):
        num = num.replace(",", ".")
        if unit.lower() == "mhz":
            v = float(num)
            if not 108 <= v <= 137: continue
            s = f"{v:.3f}"
        else:
            s = f"{int(float(num))} kHz"
        out.append(f"{side} {s}" if side else s)
    return out

pdf = pdfplumber.open(sys.argv[1])
ads, cur = {}, None
for p in pdf.pages:
    t = p.extract_text() or ""
    if "AD CONTROLADOS Y AD CON AFIS" not in t: continue
    for table in p.extract_tables():
        for r in table:
            r = [(c or "").strip() for c in r]
            if len(r) == 8:  # primera página: una columna vacía extra junto a SER
                r = [r[0], r[1] or r[2], r[3], r[4], r[5], r[6], r[7]]
            if len(r) < 7 or (r[0].startswith("AD") and r[1] == "SER"): continue
            m = re.search(r"\b(SC[A-Z]{2})\s*$", r[0])
            if m and r[1]:
                cur = {"name": re.sub(r"\s+", " ", r[0][:m.start()]).strip(), "svc": [], "notes": []}
                ads[m.group(1)] = cur
            if not cur: continue
            ser = r[1].replace("\n", "").rstrip("*")
            if COMM.match(ser):
                f = freqs(r[3])
                if f: cur["svc"].append({"ser": ser, "label": LABEL[ser], "call": re.sub(r"\s+", " ", r[2]), "freqs": f, "hr": re.sub(r"\s+", " ", r[4])})
            elif r[0] and not any(r[1:]) and r[0].startswith("HR SER"):
                cur["notes"].append(re.sub(r"\s+", " ", r[0]))
HOURS = {"SCTB": "HR SER", "SCGZ": "HR SER", "SCCI": "H24", "SCRM": "HR SER", "SCON": "HR SER"}
for icao, rows in OVERRIDE.items():
    ads[icao]["svc"] = [{"ser": s, "label": LABEL[s], "call": c, "freqs": f, "hr": HOURS[icao]} for s, c, f in rows]
out = {k: {"svc": v["svc"], "notes": v["notes"]} for k, v in ads.items() if v["svc"] and k != "SCEZ"}
json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print(OUT, len(out), "aeródromos")
for k, v in out.items():
    print(k, " | ".join(f"{s['ser']} {', '.join(s['freqs'])}" for s in v["svc"]))
