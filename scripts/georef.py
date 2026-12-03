# Georreferencia cartas del AIP a partir de los rótulos de la cuadrícula (lat/lon) y genera
# imágenes recortadas con fondo transparente para superponer en el mapa.
# Uso: python3 -I georef.py <dir_aip> <dir_salida_public>
import json, re, sys, os, subprocess, tempfile, math
from PIL import Image
d, pub = sys.argv[1], sys.argv[2]
idx = json.load(open(f'{pub}/data/aip-index.json'))['aerodromes']
pages_txt = {v: json.load(open(f'{d}/{v}_pages.json')) for v in ('v1', 'v2')}
DPI = 150
LBL = re.compile(r"^(\d{2,3})\s*[°º]\s*(\d{2})\s*['’´]?\s*([NSEW])?$")

def words(vol, page):
    out = subprocess.run(['pdftotext', '-f', str(page), '-l', str(page), '-bbox', f'{d}/{vol}.pdf', '-'], capture_output=True, text=True).stdout
    m = re.search(r'<page width="([\d.]+)" height="([\d.]+)">', out)
    ws = [(float(a), float(b), float(c), float(e), t) for a, b, c, e, t in
          re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*?)</word>', out)]
    return (float(m.group(1)), float(m.group(2))) if m else (612, 792), ws

MIN = re.compile(r"^(\d{2})\s*['’´]$")
AP = {r[0]: (r[3], r[4]) for r in json.load(open(f'{pub}/data/airports.json')) if r[0].startswith(('SC', 'SH'))}

def lsq(pts):
    n = len(pts); sx = sum(p[0] for p in pts); sy = sum(p[1] for p in pts)
    sxx = sum(p[0] ** 2 for p in pts); sxy = sum(p[0] * p[1] for p in pts)
    den = n * sxx - sx * sx
    if n < 2 or abs(den) < 1e-12: return None
    b = (n * sxy - sx * sy) / den
    return (sy - b * sx) / n, b

def robust(pts, tol=6):
    """Ajuste lineal quitando de a uno los rótulos que no calzan."""
    pts = list(pts)
    while len(pts) >= 2:
        f = lsq(pts)
        if not f: return None, pts
        r = [abs(f[0] + f[1] * x - y) for x, y in pts]
        worst = max(range(len(pts)), key=lambda i: r[i])
        if r[worst] <= tol: return f, pts
        pts.pop(worst)
    return None, pts

def fit(vol, page, icao):
    (W, H), ws = words(vol, page)
    ap = AP.get(icao)
    lat, lon, mins = [], [], []
    for x0, y0, x1, y1, t in ws:
        t = t.strip().replace('&apos;', "'")
        cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
        m = LBL.match(t)
        if m:
            deg, mn, h = int(m.group(1)), int(m.group(2)), m.group(3)
            if mn >= 60: continue
            v = -(deg + mn / 60)
            if h in ('W', 'E') or (h is None and 66 <= deg <= 110): lon.append((v, cx, cy, x0, y0, x1, y1))
            elif h in ('S', 'N') or (h is None and 17 <= deg <= 56): lat.append((v, cx, cy, x0, y0, x1, y1))
            continue
        m = MIN.match(t)
        if m and ap and int(m.group(1)) < 60: mins.append((int(m.group(1)), cx, cy, x0, y0, x1, y1))
    # Rótulos de solo minutos: columna (misma x) = latitud; fila (misma y) = longitud.
    def deg_for(mn, ref):
        base = math.floor(abs(ref))
        return -min((base - 1 + mn / 60, base + mn / 60, base + 1 + mn / 60), key=lambda v: abs(v - abs(ref)))
    for m in mins:
        col = sum(1 for o in mins if abs(o[1] - m[1]) < 4)
        row = sum(1 for o in mins if abs(o[2] - m[2]) < 4)
        if col >= 3 and col >= row: lat.append((deg_for(m[0], ap[0]), *m[1:]))
        elif row >= 3: lon.append((deg_for(m[0], ap[1]), *m[1:]))
    fx, lon_ok = robust([(p[0], p[1]) for p in lon])
    fy, lat_ok = robust([(p[0], p[2]) for p in lat])
    if not fx or not fy or len(lon_ok) < 2 or len(lat_ok) < 2: return None
    a, b = fx; c, e = fy
    if b <= 0 or e >= 0: return None
    mlat = sum(p[0] for p in lat_ok) / len(lat_ok)
    ratio = (-e / b) * math.cos(math.radians(mlat))
    if not 0.92 < ratio < 1.08: return None
    inv = lambda x, y: ((x - a) / b, (y - c) / e)
    if ap:  # el aeródromo debe quedar dentro de la carta
        x, y = a + b * ap[1], c + e * ap[0]
        if not (0 <= x <= W and 0 <= y <= H): return None
    keep_lat = [p for p in lat if any(abs(p[0] - q[0]) < 1e-9 and abs(p[2] - q[1]) < 1e-6 for q in lat_ok)]
    keep_lon = [p for p in lon if any(abs(p[0] - q[0]) < 1e-9 and abs(p[1] - q[1]) < 1e-6 for q in lon_ok)]
    mx, my = W * 0.04, H * 0.04
    lx = [p[5] for p in keep_lat if p[1] < W / 2]; rx = [p[3] for p in keep_lat if p[1] > W / 2]
    ty = [p[6] for p in keep_lon if p[2] < H / 2]; by = [p[4] for p in keep_lon if p[2] > H / 2]
    left = max(lx) + 2 if lx else mx; right = min(rx) - 2 if rx else W - mx
    top = max(ty) + 2 if ty else my * 2; bottom = min(by) - 2 if by else H - my * 2
    if right - left < W * 0.3 or bottom - top < H * 0.25: return None
    corners = [inv(left, top), inv(right, top), inv(right, bottom), inv(left, bottom)]
    return {'box': (left, top, right, bottom), 'W': W, 'H': H, 'corners': corners, 'res': 0, 'ratio': round(ratio, 3)}

def render(vol, page, box, W, H, out):
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(['pdftoppm', '-f', str(page), '-l', str(page), '-r', str(DPI), '-png', f'{d}/{vol}.pdf', f'{td}/p'], check=True)
        f = [x for x in os.listdir(td) if x.endswith('.png')][0]
        im = Image.open(f'{td}/{f}').convert('RGB')
    s = im.width / W
    im = im.crop(tuple(int(v * s) for v in box))
    if max(im.size) > 1800: im.thumbnail((1800, 1800))
    # Blanco -> transparente, para que se vea el mapa debajo.
    g = im.convert('L')
    alpha = g.point(lambda v: 0 if v > 235 else 255 if v < 150 else int((235 - v) * 3))
    im.putalpha(alpha)
    im.save(out, 'WEBP', quality=60, method=6)

EXTRA = {('v1', 551): ['SCTB', 'SCLC', 'SCEL', 'SCBQ', 'SCVH', 'SCKL'], ('v1', 552): ['SCTB', 'SCLC', 'SCEL', 'SCBQ']}
EXTRA_LABEL = {('v1', 551): 'Rutas visuales TMA Santiago (norte)', ('v1', 552): 'Rutas visuales TMA Santiago (sur)'}
jobs = {}
for ic, ad in idx.items():
    for c in ad['charts']:
        if c['type'] not in ('VAC', 'IAC', 'AD', 'SID', 'STAR'): continue
        for pg in c['pages']:
            m = re.search(r'(v[12])-(\d+)', pg)
            vol, n = m.group(1), int(m.group(2))
            if re.search(r'No se ajusta a escala|Not to scale', pages_txt[vol][n - 1], re.I): continue
            jobs.setdefault((vol, n), {'label': c['label'], 'type': c['type'], 'icaos': []})['icaos'].append(ic)
for k, v in EXTRA.items(): jobs[k] = {'label': EXTRA_LABEL[k], 'type': 'VAC', 'icaos': v}

os.makedirs(f'{pub}/aip-geo', exist_ok=True)
out = {}; ok = 0
for (vol, n), j in sorted(jobs.items()):
    r = fit(vol, n, j['icaos'][0])
    if not r: continue
    fn = f'/aip-geo/{vol}-{n}.webp'
    render(vol, n, r['box'], r['W'], r['H'], pub + fn)
    ok += 1
    for ic in dict.fromkeys(j['icaos']):
        out.setdefault(ic, []).append({'label': j['label'], 'type': j['type'], 'url': fn,
                                       'corners': [[round(lo, 5), round(la, 5)] for lo, la in r['corners']]})
    print(vol, n, j['type'], j['label'], j['icaos'][:3], 'res', r['res'], 'ratio', r['ratio'])
json.dump(out, open(f'{pub}/data/aip-geo.json', 'w'), ensure_ascii=False, separators=(',', ':'))
print('cartas georreferenciadas', ok, 'aeródromos', len(out))
