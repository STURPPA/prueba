"""Actividades aéreas deportivas, de recreo e índole peligrosa del AIP Chile Vol. I (ENR 5.5):
parapentes, alas delta, emisión láser y globos cautivos.

Uso: python3 scripts/aip-enr55.py /ruta/AIP-VOL-I.pdf  →  public/data/aip-enr55.json
"""
import json, os, re, sys
import pdfplumber
sys.path.insert(0, os.path.dirname(__file__))
from aip_geo import coords, circle, arc, polygon

PDF = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "public", "data", "aip-enr55.json")

def clean(s):
    return re.sub(r"\s+", " ", (s or "").replace("\n", " ")).strip()

# Nombre de cada fila de la tabla (en orden) y cómo dibujarla. None = sin geometría publicada utilizable.
ROWS = [
    ("Parapentes y alas delta · Cerro Pochoco (Flypark)", "poly"),
    ("Emisión láser · Cerro Pachón", ("circle", 4)),
    ("Parapentes · 1,5 NM NW de Colina", "poly"),
    ("Parapentes · Cerro Grande, La Serena", ("semi", 1, 225)),
    ("Alas delta · Batuco", "poly"),
    ("Parapentes · Huechuraba (Black's Park)", "poly"),
    ("Parapentes · La Pirámide (Flypiramide)", "poly"),
    ("Parapentes · Chancón, Rancagua", "poly"),
    ("Parapentes · Las Vizcachas", "poly"),
    ("Parapentes · Maitencillo", "poly"),
    ("Parapentes · Iquique, zona 1", "poly"),
    ("Parapentes · Caleta San Marcos a Iquique, zona 2", None),
    ("Parapentes · Caleta San Marcos, zona 3", None),
    ("Parapentes · Palo Buque, zona 4", ("point", 1)),
    ("Parapentes · Pisagua, zona 5", ("point", 1)),
    ("Emisión láser · Observatorio Paranal", ("circle", 1.8)),
    ("Parapentes · Arica, La Escuela", "poly"),
    ("Parapentes · Arica, Alfredo Gardilcic", "poly"),
    ("Parapentes · Arica, Corazones", "poly"),
    ("Parapentes · Rinconada, Antofagasta", "poly"),
    ("Parapentes · Llacolén, Antofagasta Sur", "poly"),
    ("Parapentes · Paposo, Taltal", ("point", 1)),
    ("Parapentes · Hornitos", ("circle", 2000 / 1852)),
    ("Parapentes · Pimpineles, Antofagasta Norte", "poly"),
    ("Parapentes · Las Arañas, Antofagasta", "poly"),
    ("Parapentes · Cerro Mariposa, Temuco", ("point", 1)),
    ("Parapentes · Cerro Challupen, Licán Ray (verano)", ("point", 1)),
    ("Parapentes · Mirador Maule, Puerto Saavedra (verano)", ("point", 1)),
    None,  # nota del club Vuelo Sur: va a las tres anteriores
    ("Parapentes · Coyhaique, Cerro Negro", "poly"),
    ("Parapentes · Coyhaique, Mackay", "poly"),
    ("Parapentes · Coyhaique, Villa Jara", "poly"),
    ("Parapentes · Coyhaique, El Fraile", "poly"),
    ("Parapentes · Coñaripe, Cerro Mili Mili", "poly"),
]

def limits(v):
    parts = [clean(x) for x in (v or "").split("\n") if clean(x)]
    if not parts: return None, None
    return parts[0], (parts[1] if len(parts) > 1 else "GND")

rows = []
with pdfplumber.open(PDF) as pdf:
    for n in range(529, 537):
        for t in pdf.pages[n - 1].extract_tables():
            for r in t:
                if len(r) >= 6 and r[0] and r[0].strip() and not r[0].startswith(("DESIGNA", "1")):
                    rows.append(r)
assert len(rows) == len(ROWS), f"ENR 5.5 cambió: {len(rows)} filas"

out = []
group = {}
note = clean(rows[28][0])
for i, (r, spec) in enumerate(zip(rows, ROWS)):
    if spec is None: continue
    name, how = spec
    text = r[0]
    up, lo = limits(r[1])
    if r[0].startswith("FIR"):  # primera fila de un grupo: explotador y observaciones valen para las siguientes
        u = re.sub(r"\s+NO$", "", clean(r[2]))
        group = {"user": u if u not in ("", "NO") else None, "obs": clean(r[-1]) or None, "up": up, "lo": lo}
    up, lo = up or group["up"], lo or group["lo"]
    pts = coords(text)
    approx = None
    if how == "poly":
        ring = polygon(pts)
    elif how is None:
        ring = None
    elif how[0] == "circle":
        ring = circle(pts[0], how[1])
    elif how[0] == "semi":  # semicírculo hacia la ladera indicada
        a = arc(pts[0], how[1], how[2] - 90, how[2] + 90, True)
        ring = [pts[0]] + a + [pts[0]]
    else:  # solo un punto publicado
        ring = circle(pts[0], how[1])
        approx = "El AIP publica solo un punto: se dibuja un círculo de 1 NM como referencia."
    remarks = [x for x in [group["obs"], approx] if x]
    if i in (25, 26, 27): remarks.append(note)
    if i == 15:
        group["user"] = None
        remarks.append("Activa DLY SS-SR.")
        remarks.insert(0, "Radios: GND–FL150 1,8 NM; FL150–FL300 6,1 NM; FL300–FL450 10,4 NM (se dibuja el de niveles bajos).")
    if i == 1: remarks.insert(0, "Afecta AWY U/W-204, U/T-106 y T-114.")
    out.append({"name": name, "upper": up, "lower": lo, "user": group["user"], "remarks": " ".join(remarks) or None,
                "ring": ring, "detail": clean(text) if ring is None else None})

# Globos cautivos (ENR 5.5, págs. 537-538): sector, centro, techo y radio («Zona D»).
BALLOONS = [
    ("La Reina (Astrid, Hermanos Cabot y Pdte. Riesco)", (-70.556111, -33.394444), "500 FT AGL", None),
    ("Las Condes (Manquehue y Apoquindo)", (-70.566944, -33.409444), "500 FT AGL", None),
    ("Las Condes (San José de la Sierra)", (-70.493611, -33.378889), "500 FT AGL", None),
    ("Lo Barnechea (Camino La Laguna)", (-70.501389, -33.344444), "500 FT AGL", 1),
    ("Lo Barnechea", (-70.521111, -33.337222), "500 FT AGL", 1),
    ("Lo Barnechea (Cerro Pan de Azúcar)", (-70.545556, -33.361944), "500 FT AGL", 1),
    ("Chepiquilla, Andacollo", (-71.088611, -30.249167), "700 FT AGL", 0.5),
    ("El Toro, Andacollo", (-71.105278, -30.253889), "700 FT AGL", 0.5),
    ("Hacienda Santa Rosa de Tabalí, Ovalle", (-71.4125, -30.711667), "1000 FT AGL", 0.03),
]
for name, c, up, r in BALLOONS:
    rem = "Globo cautivo." + ("" if r else " El AIP no publica radio: se dibuja 0,5 NM como referencia.")
    out.append({"name": f"Globo cautivo · {name}", "upper": up, "lower": "SFC", "user": None, "remarks": rem,
                "ring": circle(c, max(r or 0.5, 0.1), 32), "detail": None})

# Globos sonda meteorológicos (ENR 5.3.1): punto de lanzamiento y hora; se dibuja 1 NM como referencia.
RADIOSONDES = [
    ("Antofagasta", (-(70 + 26 / 60 + 44 / 3600), -(23 + 27 / 60 + 19 / 3600)), "DLY 1130 UTC", "90.000 FT"),
    ("Isla de Pascua", (-(109 + 26 / 60), -(27 + 10 / 60)), "DLY 2330 UTC", "90.000 FT"),
    ("Puerto Montt", (-(73 + 5 / 60), -(41 + 25 / 60)), "DLY 1130-1145 UTC", "90.000 FT AGL"),
    ("Punta Arenas", (-(70 + 50 / 60 + 35 / 3600), -(53 + 0 / 60 + 22 / 3600)), "DLY 1130 UTC", "100.000 FT"),
    ("Santo Domingo", (-(71 + 36 / 60 + 54 / 3600), -(33 + 39 / 60 + 25 / 3600)), "DLY 1130 y 2330 UTC (lanzamiento 80 m NW THR 23)", "90.000 FT"),
]
for name, c, hr, up in RADIOSONDES:
    out.append({"name": f"Globo sonda · {name}", "upper": up, "lower": "GND", "user": None,
                "remarks": f"Lanzamiento de globo sonda meteorológico {hr}. Punto de lanzamiento; se dibuja 1 NM como referencia.", "src": "ENR 5.3.1",
                "ring": circle(c, 1, 32), "detail": None})

json.dump(out, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "zonas,", sum(1 for z in out if z["ring"]), "con geometría")
