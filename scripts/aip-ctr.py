#!/usr/bin/env python3
"""
Zonas de control (CTR, clase D) y zonas de tránsito de aeródromo (ATZ) del AIP Chile
→ public/data/aip-ctr.json.

Transcritas a mano de ENR 4.1 (punto 4) y de AD 2.17 de cada aeródromo, porque los límites vienen
en prosa ("desde … siguiendo arco de 15 NM centrado en … hasta …"). Cada límite se arma con tramos
rectos y arcos. Quedan fuera las que siguen la frontera o una zona sin publicar (SCAR, SCDA, SCNT,
SCGZ, SCTE): esas se muestran solo en la ficha.

Uso: python3 scripts/aip-ctr.py
"""
import json, math, re

R_NM = 3440.065

def ll(s):
    """'325123S 711211W', '33°03’10” S 70°39’56” W' o '341023,59S/704632,50W' → (lon, lat)."""
    s = s.replace(",", ".")
    m = re.match(r"\s*(\d{2})(\d{2})(\d{2}(?:\.\d+)?)\s*S\s*/?\s*0?(\d{2,3})(\d{2})(\d{2}(?:\.\d+)?)\s*W", s)
    if not m: raise ValueError(s)
    lat = int(m[1]) + int(m[2]) / 60 + float(m[3]) / 3600
    lon = int(m[4]) + int(m[5]) / 60 + float(m[6]) / 3600
    return (-lon, -lat)

def dest(p, brg, d):
    p1, l1, t, dd = math.radians(p[1]), math.radians(p[0]), math.radians(brg), d / R_NM
    p2 = math.asin(math.sin(p1) * math.cos(dd) + math.cos(p1) * math.sin(dd) * math.cos(t))
    l2 = l1 + math.atan2(math.sin(t) * math.sin(dd) * math.cos(p1), math.cos(dd) - math.sin(p1) * math.sin(p2))
    return (round(math.degrees(l2), 6), round(math.degrees(p2), 6))

def bearing(a, b):
    p1, p2, dl = math.radians(a[1]), math.radians(b[1]), math.radians(b[0] - a[0])
    return (math.degrees(math.atan2(math.sin(dl) * math.cos(p2), math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl))) + 360) % 360

def dist(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(b[0] - a[0]) / 2) ** 2
    return 2 * R_NM * math.asin(math.sqrt(h))

def arc(c, r, b1, b2, cw=True):
    span = (b2 - b1) % 360 if cw else -((b1 - b2) % 360)
    n = max(2, int(abs(span) / 4))
    return [dest(c, b1 + span * i / n, r) for i in range(n + 1)]

def circle(c, r):
    pts = arc(c, r, 0, 359.999)
    return pts[:-1] + [pts[0]]

def path(start, *ops):
    """ops: ('to', p) | ('arc', centro, radio, hasta, horario)."""
    ring = [start]
    for op in ops:
        if op[0] == "to":
            ring.append(op[1])
        else:
            _, c, r, end, cw = op
            ring += arc(c, r, bearing(c, ring[-1]), bearing(c, end), cw)[1:]
            ring.append(end)
    if ring[-1] != ring[0]: ring.append(ring[0])
    return ring

def tangent_from(p, c, r, side):
    """Punto de tangencia desde p al círculo (c, r): side=+1 gira en sentido horario desde la dirección centro→p, −1 al revés."""
    d, b = dist(c, p), bearing(c, p)
    return dest(c, b + side * math.degrees(math.acos(r / d)), r)

def scel_ctr():
    """AD 2.17 SCEL: polígono unido tangencialmente a dos semicírculos de 4 NM."""
    A, B, C, D = ll("331915S 704208W"), ll("331915S 703008W"), ll("333015S 703008W"), ll("333015S 704008W")
    c1, c2, r = ll("334059S 705558W"), ll("331015S 704732W"), 4
    t1 = tangent_from(D, c1, r, +1)                           # D → tangente al círculo sur por el este
    b12 = bearing(c1, c2)
    w1, w2 = dest(c1, b12 - 90, r), dest(c2, b12 - 90, r)       # recta hacia el N por el lado oeste
    t2 = tangent_from(A, c2, r, -1)                           # semicírculo norte hasta la recta a A
    ring = [A, B, C, D, t1] + arc(c1, r, bearing(c1, t1), bearing(c1, w1), True)[1:] + [w2] \
        + arc(c2, r, bearing(c2, w2), bearing(c2, t2), True)[1:] + [A]
    return ring

CTR = {
    "SCEL": ("Santiago", "5000 FT ALT", scel_ctr()),
    "SCFA": ("Antofagasta", "3000 FT ALT", circle(ll("232640S 702642W"), 15)),
    "SCIE": ("Concepción", "4500 FT AGL", circle(ll("364617S 730345W"), 10)),
    "SCIP": ("Isla de Pascua", "4500 FT", circle((-(109 + 25 / 60 + 18 / 3600), -(27 + 9 / 60 + 53 / 3600)), 10)),
    "SCCI": ("Punta Arenas", "3500 FT ALT", circle(ll("530013S 705113W"), 15)),
    "SCBA": ("Balmaceda", "6000 FT ALT", circle(ll("455459S 714113W"), 20)),
    "SCCF": ("Calama", "11500 FT", circle(ll("222954S 685413W"), 15)),
    "SCSE": ("La Serena", "7500 FT ALT", circle(ll("295459S 711158W"), 15)),
    "SCJO": ("Osorno", "5000 FT", circle(ll("403641S 730338W"), 15)),
    "SCRG": ("Rancagua", "3000 FT", circle(ll("341023.59S 704632.50W"), 5)),
    "SCSN": ("Santo Domingo", "3500 FT AMSL", circle(ll("333924S 713657W"), 5)),
    "SCRM": ("Teniente R. Marsh (Antártica)", "FL 105", circle(ll("621127S 585912W"), 25)),
    "SCAT": ("Atacama (Caldera)", "5000 FT AMSL", path(ll("270120S 703105W"), ("to", ll("272748S 702851W")),
                                                        ("arc", ll("271541S 704645W"), 20, ll("270120S 703105W"), True))),
    "SCPQ": ("Mocopulli (Chiloé)", "4000 FT AMSL", path(ll("420739S 0735331W"),
              ("arc", ll("422025S 0734257W"), 15, ll("420754S 0733151W"), True), ("to", ll("423308S 0733215W")),
              ("arc", ll("422025S 0734257W"), 15, ll("423506S 0734659W"), True),
              ("to", ll("422840S 0734540W")), ("to", ll("422839S 0735531W")))),
    "SCQP": ("La Araucanía (Temuco)", "5000 FT ALT", path(ll("384335S 722731W"),
              ("arc", ll("385533S 723906W"), 15, ll("385336S 725809W"), True))),
    "SCVD": ("Valdivia", "5000 FT", path(ll("392156S 731845W"),
              ("arc", ll("393858S 730511W"), 20, ll("392122S 725252W"), True), ("to", ll("395559S 725136W")),
              ("arc", ll("393858S 730511W"), 20, ll("395633S 731729W"), True), ("to", ll("394923S 731745W")),
              ("arc", ll("394745S 731429W"), 3, ll("394616S 731752W"), False))),  # deja fuera Las Marías (SCVL)
    "SCVM": ("Viña del Mar", "5500 FT ALT", path(ll("325123S 711211W"), ("to", ll("331009S 712015W")), ("to", ll("330311S 713243W")),
              ("arc", ll("330406S 713327W"), 1.1, ll("330352S 713443W"), False), ("to", ll("331029S 713628W")),
              ("arc", ll("325659S 712843W"), 15, ll("324225S 713251W"), True), ("to", ll("324736S 713331W")),
              ("arc", ll("324749S 713109W"), 2, ll("324831S 712856W"), False), ("to", ll("324213S 712549W")),
              ("arc", ll("325659S 712843W"), 15, ll("325123S 711211W"), True))),
}

# ATZ circulares: (centro, radio NM, límite superior).
ATZ = {
    "SCFA": (ll("232640S 702642W"), 10, "2500 FT AGL"), "SCBA": (ll("455459S 714113W"), 5, "2000 FT AGL"),
    "SCCF": (ll("222954S 685413W"), 5, "2000 FT AGL"), "SCSE": (ll("295459S 711158W"), 5, "2000 FT AGL"),
    "SCJO": (ll("403641S 730338W"), 5, "2000 FT AGL"), "SCQP": (ll("385533S 723906W"), 5, "2000 FT AGL"),
    "SCPQ": (ll("422025S 0734257W"), 5, "2000 FT AGL"), "SCAT": (ll("271541S 704645W"), 5, "2000 FT AGL"),
    "SCVD": (ll("393858S 730511W"), 5, "2000 FT AGL"), "SCIP": ((-(109 + 25 / 60 + 18 / 3600), -(27 + 9 / 60 + 53 / 3600)), 5, "2000 FT AGL"),
    "SCCI": (ll("530013S 705113W"), 5, "2000 FT AGL"), "SCTE": (ll("412620S 730536W"), 5, "2000 FT AGL"),
    "SCDA": (ll("203207S 701053W"), 10, "2000 FT AGL"), "SCIE": (ll("364617S 730345W"), 5, "2000 FT AGL"),
    "SCRM": (ll("621127S 585912W"), 5, "2000 FT MSL"),
}

# ATZ con forma propia (ENR 4.1 y AD 2.17): (límite superior, anillo).
ATZ_SHAPES = {
    "SCEL": ("2000 FT AGL", circle(ll("332340S 704738W"), 5)),
    "SCTB": ("2000 FT AGL", path(ll("332534S 702854W"), ("to", ll("332211S 703106W")), ("to", ll("332609S 703706W")),
                                 ("arc", ll("332725S 703250W"), 3.8, ll("332534S 702854W"), False))),
    # Semicírculo de 4,3 NM limitado por la secante entre los dos puntos (lado SE, el del aeródromo).
    "SCBQ": ("Sin dato en el AIP", path(ll("332949S 703833W"), ("arc", ll("333334S 704109W"), 4.3, ll("333559S 704525W"), True))),
    "SCRG": ("Sin dato en el AIP", circle(ll("341023.59S 704632.50W"), 5)),
    "SCSN": ("2000 FT AGL", circle(ll("333924S 713657W"), 5)),
    "SCVM": ("2000 FT AGL", circle(ll("325659S 712843W"), 5)),
    "SCPD": ("1500 FT AGL", path(ll("330310S 703956W"), ("arc", ll("330703S 704102W"), 4, ll("331046S 704243W"), True),
                                 ("to", ll("330956S 704246W")), ("arc", ll("331015S 704732W"), 4, ll("330705S 704438W"), False),
                                 ("to", ll("330549S 704435W")))),
}

out = {"ctr": [{"icao": k, "name": n, "upper": up, "ring": [[round(x, 5), round(y, 5)] for x, y in ring]} for k, (n, up, ring) in CTR.items()],
       "atz": [{"icao": k, "upper": up, "ring": [[round(x, 5), round(y, 5)] for x, y in circle(c, r)]} for k, (c, r, up) in ATZ.items()]
              + [{"icao": k, "upper": up, "ring": [[round(x, 5), round(y, 5)] for x, y in ring]} for k, (up, ring) in ATZ_SHAPES.items()]}
json.dump(out, open("public/data/aip-ctr.json", "w"), separators=(",", ":"))
print(len(out["ctr"]), "CTR,", len(out["atz"]), "ATZ")
