#!/usr/bin/env python3
"""
Zonas prohibidas, restringidas y peligrosas del AIP Chile (VOL I, ENR 5.1) → public/data/aip-zones.json.

La geometría se lee del PDF (columna 1: coordenadas, círculos); los límites verticales y las
observaciones se transcribieron a mano de las mismas páginas porque las columnas 2 y 3 vienen
mezcladas en el texto. Los arcos DME y los sectores entre radiales se dibujan con las coordenadas
del VOR del AIP (ENR 4.1) y, para radiales, la declinación WMM2025 en la estación.

Uso: python3 scripts/aip-zones.py "<AIP VOL I.pdf>"
"""
import json, math, re, sys
import pdfplumber

PDF = sys.argv[1]
OUT = "public/data/aip-zones.json"

def pages_enr51(pdf):
    for i, p in enumerate(pdf.pages):
        t = p.extract_text() or ""
        if re.search(r"ENR 5\.1-\d+", t) and re.search(r"ZONAS (PROHIBIDAS|PELIGROSAS|RESTRINGIDAS)", t):
            yield p

def column1_blocks(pdf):
    """Texto de la columna 1 agrupado por zona."""
    hdr = re.compile(r"^[^A-Za-z0-9]*SC\s?-\s?([PRD])\s?-?\s?(\d+)\b\s*(.*)$")
    blocks, cur = {}, None
    for p in pages_enr51(pdf):
        words = p.extract_words(x_tolerance=1.5)
        sup = [w for w in words if w["text"] == "superior"]
        c2 = min(w["x0"] for w in sup) - 25 if sup else 260
        lines = {}
        for w in words:
            lines.setdefault(round(w["top"] / 3), []).append(w)
        for k in sorted(lines):
            a = " ".join(w["text"] for w in sorted(lines[k], key=lambda w: w["x0"]) if w["x0"] < c2).strip()
            m = hdr.match(a)
            if m:
                cur = {"id": f"SC-{m.group(1)}{m.group(2)}", "fir": m.group(3), "a": []}
                blocks[cur["id"]] = cur
                continue
            if not cur or not a:
                continue
            if re.match(r"(Identification, name|ZONA PELIGROSA|DEJADA EN|INTENTIONALLY|AIP-CHILE|AIS)", a):
                cur = None
                continue
            cur["a"].append(a)
    return blocks

def dms(groups, joined, is_lon):
    ok = lambda v: (65 <= v <= 115) if is_lon else (17 <= v <= 60)
    try:
        if len(groups) == 3:
            v = float(groups[0]) + float(groups[1]) / 60 + float(groups[2]) / 3600
            if ok(v): return v
    except ValueError:
        pass
    ip, _, fp = joined.replace(",", ".").partition(".")
    if len(ip) not in (6, 7): return None
    n = 3 if is_lon and len(ip) == 7 else 2
    v = int(ip[:n]) + int(ip[n:n + 2]) / 60 + float(ip[n + 2:] + ("." + fp if fp else "")) / 3600
    return v if ok(v) else None

COORD = re.compile(r"(\d[\d ,.]*?)\s*S\s*[/–-]?\s*(\d[\d ,.]*?)\s*W")

def coords(text):
    out = []
    for m in COORD.finditer(text):
        la, lo = m.group(1).strip(), m.group(2).strip()
        lat = dms(la.replace(",", ".").split(), re.sub(r"\s", "", la), False)
        lon = dms(lo.replace(",", ".").split(), re.sub(r"\s", "", lo), True)
        if lat is None or lon is None:
            raise ValueError(f"coordenada ilegible: {m.group(0)}")
        out.append((round(-lon, 6), round(-lat, 6)))
    return out

R_NM = 3440.065
def dest(lon, lat, brg, d):
    p1, l1, t, dd = math.radians(lat), math.radians(lon), math.radians(brg), d / R_NM
    p2 = math.asin(math.sin(p1) * math.cos(dd) + math.cos(p1) * math.sin(dd) * math.cos(t))
    l2 = l1 + math.atan2(math.sin(t) * math.sin(dd) * math.cos(p1), math.cos(dd) - math.sin(p1) * math.sin(p2))
    return (round(math.degrees(l2), 6), round(math.degrees(p2), 6))

def bearing(a, b):
    p1, p2, dl = math.radians(a[1]), math.radians(b[1]), math.radians(b[0] - a[0])
    return (math.degrees(math.atan2(math.sin(dl) * math.cos(p2), math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl))) + 360) % 360

def circle(c, r_nm, n=48):
    pts = [dest(c[0], c[1], 360 * i / n, r_nm) for i in range(n)]
    return pts + [pts[0]]

def arc(c, r_nm, b1, b2, cw):
    """Arco de b1 a b2 (horario si cw)."""
    span = (b2 - b1) % 360 if cw else -((b1 - b2) % 360)
    n = max(2, int(abs(span) / 3))
    return [dest(c[0], c[1], b1 + span * i / n, r_nm) for i in range(n + 1)]

def sector(c, var, r1, r2, d1, d2):
    """Entre los radiales magnéticos r1→r2 (horario) y las distancias d1–d2 NM."""
    b1, b2 = r1 + var, r2 + var
    outer = arc(c, d2, b1, b2, True)
    inner = arc(c, d1, b2, b1, False)
    return outer + inner + [outer[0]]

def segs_intersect(p1, p2, p3, p4):
    d = lambda a, b, c: (c[0] - a[0]) * (b[1] - a[1]) - (b[0] - a[0]) * (c[1] - a[1])
    d1, d2, d3, d4 = d(p3, p4, p1), d(p3, p4, p2), d(p1, p2, p3), d(p1, p2, p4)
    return d1 * d2 < 0 and d3 * d4 < 0

def polygon(pts):
    if pts[0] == pts[-1]: pts = pts[:-1]
    n = len(pts)
    crossed = any(segs_intersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])
                  for i in range(n) for j in range(i + 2, n) if not (i == 0 and j == n - 1))
    if crossed:  # vértices listados fuera de orden en el PDF: ordenarlos alrededor del centro
        cx, cy = sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
        pts = sorted(pts, key=lambda p: math.atan2(p[1] - cy, p[0] - cx))
    return pts + [pts[0]]

# VOR del AIP (ENR 4.1) y declinación WMM2025 en NAS para los radiales de Punta Arenas.
NAS = (-(70 + 51 / 60 + 19 / 3600), -(53 + 15 / 3600)); NAS_VAR = 12.4
LOA = (-(68 + 52 / 60 + 32 / 3600), -(22 + 30 / 60 + 7 / 3600))
IQQ = (-(70 + 10 / 60 + 59 / 3600), -(20 + 34 / 60 + 15 / 3600))

# id: (nombre, superior, inferior, observaciones, solo RPAS)
META = {
    "SC-P3": ("Isla Dawson", "UNL", "GND", "H24.", False),
    "SC-P9": ("Sector Quidico", "1600 FT AGL", "GND", "Excepciones solo para operaciones de las FF.AA. y policiales.", True),
    "SC-P10": ("Arica – Iquique (FACh)", "UNL", "GND", "FACh. H24.", False),
    "SC-P14": ("Alto Jahuel, Buin", "5000 FT AGL", "GND", "", True),
    "SC-P15": ("Fundo Santa Marta, Puerto Varas", "5000 FT AGL", "GND", "", True),
    "SC-P23": ("Talcahuano", "VFR: FL 195 · IFR: 3000 FT ALT", "GND/MSL", "Sobrevuelo con autorización de Control Huáscar 126.8 MHz. Concepción TWR 118.6 MHz. QNH SCIE. H24.", False),
    "SC-P26": ("Ex Congreso Nacional, Santiago", "1000 FT AGL", "GND", "", True),
    "SC-P28": ("Palacio La Moneda", "3000 FT ALT", "GND", "H24.", False),
    "SC-P29": ("Congreso Nacional, Valparaíso", "1000 FT AGL", "GND", "", True),
    "SC-P30": ("Palacio Presidencial Viña del Mar", "IFR: 1200 FT ALT · VFR: FL 50", "GND/MSL", "Instrucciones: Viña del Mar TWR 118.9 MHz. H24.", False),
    "SC-P44": ("La Reina", "3300 FT ALT", "GND", "H24.", False),
    "SC-P50": ("Valparaíso (Armada)", "3000 FT ALT", "GND/MSL", "IFR: Viña del Mar TWR 118.9 MHz. VFR: Control Molo 126.8 MHz. H24.", False),
    "SC-P51": ("Santiago, 3 NM al E de SCLC", "3800 FT ALT", "GND", "H24.", False),
    "SC-P55": ("Iquique", "2000 FT ALT", "GND", "Prohibido el sobrevuelo de aeronaves.", False),
    "SC-P57": ("Santiago, Quinta Normal", "3000 FT ALT", "GND", "Prohibida para aeronaves y RPA/RPAS.", False),
    "SC-P59": ("Santiago", "3000 FT ALT", "GND", "H24.", False),
    "SC-P83": ("Campo Militar Coyhaique", "600 FT AGL", "GND", "", True),
    "SC-P84": ("Regimiento N° 8 Chiloé, Puerto Aysén", "600 FT AGL", "GND", "", True),
    "SC-P85": ("Compañía Andina N° 20, Cochrane", "600 FT AGL", "GND", "", True),
    "SC-P86": ("CIE Las Bandurrias, Coyhaique", "600 FT AGL", "GND", "", True),
    "SC-P87": ("Rucalhue, Santa Bárbara", "10000 FT AGL", "GND", "", True),
    **{f"SC-P{n}": (f"V División de Ejército ({n})", "1000 FT AGL", "GND", "", True) for n in range(90, 101)},
    "SC-R1": ("La Ligua", "FL 90", "3000 FT ALT", "Entrenamiento de la Armada. Viña del Mar APP 129.3 MHz. QNH SCVM. HJ.", False),
    "SC-R2": ("Rancagua", "FL 90", "3000 FT ALT", "Entrenamiento del Ejército, activada por NOTAM. Rancagua TWR 126.65 MHz. QNH SCRG.", False),
    "SC-R6": ("Rancagua", "7000 FT ALT", "3000 FT ALT", "Entrenamiento del Ejército, activada por NOTAM. Rancagua TWR 126.65 MHz. QNH SCRG. HJ.", False),
    "SC-R7": ("Peldehue", "3600 FT ALT", "GND", "Paracaidismo, activada por NOTAM. HJ.", False),
    "SC-R8": ("Santiago sur", "8500 FT ALT", "5000 FT ALT", "Instrucción militar. Santiago Radar 121.1/120.4 MHz o Información 122.4/123.8 MHz. Hasta FCCV.", False),
    "SC-R16": ("Antofagasta Oeste", "FL 450", "5000 FT ALT", "Entrenamiento militar H24. Ingreso: Iquique ACC/RDR 128.3 MHz (FL 250 o más) o Antofagasta Radar 120.9 MHz (bajo FL 250).", False),
    "SC-R17": ("Seno Otway", "1000 FT AGL", "GND", "Sobrevuelo restringido por peligro aviario. H24.", False),
    "SC-R18": ("Isla Magdalena", "1000 FT AGL", "GND", "Sobrevuelo restringido por peligro aviario. H24.", False),
    "SC-R19": ("Isla Marta", "1000 FT AGL", "GND", "Sobrevuelo restringido por peligro aviario. H24.", False),
    "SC-R21": ("Escuela de Aviación Weste", "9000 FT ALT", "6000 FT ALT", "Instrucción FACh. Coordinar con Santiago Radar 121.1/120.4 MHz o Información 122.4/123.8 MHz. HJ.", False),
    "SC-R22": ("Tocopilla Este", "FL 450", "GND", "VFR: presentar FPL con 1 h de antelación. Transpondedor obligatorio.", False),
    "SC-R25": ("Antofagasta Este", "FL 450", "GND", "VFR: presentar FPL con 1 h de antelación. Transpondedor obligatorio.", False),
    "SC-R27": ("Escuela de Aviación", "9000 FT ALT", "GND", "Instrucción. Para ingresar, pedir a El Bosque TWR 118.8 MHz.", False),
    "SC-R32": ("Iquique, mar", "FL 450", "MSL", "Ejercicios y tiro aire-aire, activada por NOTAM. Iquique ACC/RDR 128.7 o 122.7 MHz. HJ.", False),
    "SC-R35": ("Quillota", "FL 80", "3000 FT ALT", "Entrenamiento de la Armada. Viña del Mar APP 129.3 MHz. QNH SCVM.", False),
    "SC-R36": ("Embajada EE.UU.", "400 FT AGL", "GND", "", True),
    "SC-R37": ("Residencia diplomática 1, Embajada EE.UU.", "400 FT AGL", "GND", "", True),
    "SC-R38": ("Residencia diplomática 2, Embajada EE.UU.", "400 FT AGL", "GND", "", True),
    "SC-R41": ("Lo Aguirre", "3500 FT ALT", "GND", "Invierno 1200–SS, verano 1100–SS (UTC).", False),
    "SC-R45": ("Punta Arenas, radiales 192°–293° NAS", "UNL", "GND", "Entre 20 y 90 NM del VOR NAS. H24. Coordinación: Punta Arenas ACC.", False),
    "SC-R46": ("Punta Arenas, radiales 314°–357° NAS", "FL 245", "GND", "Entre 20 y 50 NM del VOR NAS. Activada por NOTAM. Punta Arenas ACC.", False),
    "SC-R47": ("Punta Arenas, radiales 025°–130° NAS", "UNL", "GND", "Límites por sectores: ver AIP ENR 5.1. H24. Punta Arenas ACC.", False),
    "SC-R48": ("Punta Arenas, radiales 148°–189° NAS", "UNL", "GND", "Entre 20 y 80 NM del VOR NAS, salvo SC-P3. Ejercicios de tiro, activada por NOTAM. Punta Arenas ACC.", False),
    "SC-R52": ("Antofagasta", "FL 245", "GND", "Activada por NOTAM. Antofagasta Radar 120.9/119.3 MHz.", False),
    "SC-R53": ("Iquique", "7500 FT ALT", "SFC", "Ejercicios de tiro. Activación coordinada con Iquique Radar 122.7 MHz / TWR 118.9 MHz.", False),
    "SC-R54": ("Iquique", "7500 FT ALT", "SFC", "Ejercicios de tiro. Activación coordinada con Iquique TWR/APP.", False),
    "SC-R58": ("Codegua", "8500 FT ALT", "5000 FT ALT", "Instrucción militar hasta FCCV. Santiago Radar 121.1/120.4 MHz o Información 122.4/123.8 MHz.", False),
    "SC-R60": ("Paine", "4500 FT ALT", "3000 FT ALT", "Instrucción militar hasta FCCV. Santiago Información 122.4/123.8 MHz o Radar 121.1/120.4 MHz.", False),
    "SC-R61": ("Santiago sur", "9000 FT ALT", "6500 FT ALT", "Instrucción militar hasta FCCV. Santiago Radar 120.4/121.1 MHz o Información 122.4 MHz.", False),
    "SC-R62": ("Santiago sur", "9000 FT ALT", "6500 FT ALT", "Instrucción militar hasta FCCV. Santiago Radar 120.4/121.1 MHz o Información 122.4 MHz. HJ.", False),
    "SC-R67": ("Casablanca", "5000 FT ALT", "GND", "Entrenamiento de la Armada. Viña del Mar APP 129.3 MHz. QNH SCVM.", False),
    "SC-R68": ("María Pinto", "FL 70", "GND", "Activada por NOTAM. Santiago ACC. H24.", False),
    "SC-R69": ("Antofagasta, mar", "FL 450", "MSL", "Tiro aire-aire, activada por NOTAM. Antofagasta Radar 119.3/120.9 MHz o Iquique Radar 128.3 MHz.", False),
    "SC-R71": ("Llano de San Rafael", "3000 FT ALT", "GND", "Ejercicios militares, activada por NOTAM. Rancagua TWR 126.65 MHz. HJ.", False),
    "SC-R72": ("Punta Gruesa", "2000 FT AMSL", "SFC", "Restricción para drones.", True),
    "SC-R73": ("Palacio Pereira", "3500 FT AMSL", "GND", "Restricción para RPAS.", True),
    "SC-R74": ("Instalaciones militares, Calama", "1000 FT AGL (8500 FT ALT)", "GND", "Restringida para aeronaves y RPA/RPAS.", False),
    "SC-D4": ("Talagante", "2500 FT ALT", "GND", "Planta química. H24.", False),
    "SC-D5": ("Helipuerto Los Cerrillos", "3000 FT ALT", "GND", "H24.", False),
    "SC-D11": ("Pirque", "5500 FT ALT", "1000 FT AGL", "Instrucción de clubes aéreos: escucha en 122.9 MHz e informar ingreso y salida. HJ.", False),
    "SC-D13": ("AD Cuatro Diablos", "FL 100", "GND", "Paracaidismo, sujeto a autorización de Santiago ACC. Santiago Radar 121.1 MHz, Información 122.4 MHz.", False),
    "SC-D22": ("Acrobacia, Santiago sur", "6000 FT ALT", "4000 FT ALT", "Acrobacia de aeronaves civiles. Ingreso y salida: Santiago Información 122.4 MHz (alt. 123.8).", False),
    "SC-D33": ("Pecket Harbour", "FL 245", "GND", "H24.", False),
    "SC-D34": ("Quintero", "1000 FT ALT", "GND", "Escape de gases inflamables.", False),
    "SC-D66": ("Calama", "3000 FT AGL", "GND", "H24.", False),
    "SC-D70": ("Torquemada", "1000 FT AGL", "GND", "Ejercicios de Infantería de Marina, activada por Viña del Mar TWR 118.9 MHz.", False),
}

def radius_nm(text):
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*NM\s*(?:de\s*)?radio|radio\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*NM", text, re.I)
    if m: return float((m.group(1) or m.group(2)).replace(",", "."))
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*m\s*(?:de\s*)?radio|radio\s*(?:de\s*)?(\d+)\s*m\b", text, re.I)
    if m: return float((m.group(1) or m.group(2)).replace(",", ".")) / 1852
    return None

def geometry(zid, text):
    if zid == "SC-R45": return sector(NAS, NAS_VAR, 192, 293, 20, 90)
    if zid == "SC-R46": return sector(NAS, NAS_VAR, 314, 357, 20, 50)
    if zid == "SC-R48": return sector(NAS, NAS_VAR, 148, 189, 20, 80)
    if zid == "SC-R47": return None  # varios sectores con límites distintos: solo en la lista
    if zid == "SC-R74": return circle(coords(text)[0], 500 / 1852)
    pts = coords(text)
    if re.search(r"c[ií]rculo|circle|radio", text, re.I):
        r = radius_nm(text)
        if r is None or len(pts) != 1: raise ValueError(f"{zid}: círculo sin radio o centro")
        return circle(pts[0], r)
    if zid in ("SC-R22", "SC-R25"):  # dos puntos, arco 25 DME LOA, resto de puntos
        a, b, *rest = pts
        c = rest[0]
        cw = ((bearing(LOA, c) - bearing(LOA, b)) % 360) < 180
        ring = [a] + arc(LOA, 25, bearing(LOA, b), bearing(LOA, c), cw) + rest
        return ring + [ring[0]]
    if zid == "SC-R32":  # tres puntos y arco 92 DME IQQ hasta el primero
        a, b, c = pts
        cw = ((bearing(IQQ, a) - bearing(IQQ, c)) % 360) < 180
        ring = [a, b] + arc(IQQ, 92, bearing(IQQ, c), bearing(IQQ, a), cw)
        return ring + [ring[0]]
    if zid == "SC-P10": return None  # arco 40 NM ARI: se usa el dibujo de la DGAC
    if re.search(r"arco|siguiendo", text, re.I): raise ValueError(f"{zid}: arco sin tratar")
    if len(pts) < 3: raise ValueError(f"{zid}: {len(pts)} puntos")
    return polygon(pts)

pdf = pdfplumber.open(PDF)
blocks = column1_blocks(pdf)
zones = []
for zid, (name, up, lo, rmk, rpas) in META.items():
    b = blocks.get(zid)
    if not b:
        print("falta en el PDF:", zid); continue
    text = " ".join(b["a"])
    geom = geometry(zid, text)
    fir = re.sub(r"\s*[-–].*$", "", b["fir"]).replace("FIR ", "").title()
    zones.append({"id": zid, "type": zid[3], "name": name, "fir": fir, "upper": up, "lower": lo, "remarks": rmk, "rpas": rpas,
                  "ring": geom})
missing = sorted(set(blocks) - set(META))
if missing: print("zonas del PDF sin datos:", missing)
json.dump(zones, open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print(OUT, len(zones), "zonas,", sum(1 for z in zones if z["ring"]), "con geometría")
