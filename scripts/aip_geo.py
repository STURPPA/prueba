"""Utilidades de coordenadas y geometría para los scripts del AIP (zonas ENR 5.1 y 5.5)."""
import math, re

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

