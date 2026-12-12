# Extrae las aerovías (ENR 3.1 a 3.3) del AIP Chile Vol. I: designador, puntos, coordenadas y
# límites verticales de cada tramo (superior / inferior = altitud mínima en ruta publicada).
import json, re, sys
pages = json.load(open('/root/v1_pages.json'))
HDR = re.compile(r"^\s{10,}([A-Z]{1,2}\s?\d{1,4}[A-Z]?)\s*(\(\d+\))?\s*$")
WPT = re.compile(r"^\s*(?:Ⓜ\s+)?([A-Z]{2,5}(?:\s(?:VOR/DME|VOR|NDB|DME|VORTAC))?)\s+(\d+)°(\d+)'([\d.]+)''\s*([NS])\s+(\d+)°(\d+)'([\d.]+)''\s*([EW])")
NAV = re.compile(r"^\s*(CONV|RNAV\s*\d+|RNP\s*\d+)\b")
# Límite vertical en su columna; la línea puede empezar con la navegación («RNAV 5 /», «RNP 2*»).
LIM = re.compile(r"^(?:\s*(?:RNAV|RNP)\s*[\d.]*\s*/?\*?)?\s{10,}(?:(FL)\s?(\d{2,3})|(\d{3,5})\s?FT|(UNL))\b")
routes = {}
cur = None
lims = []
def dd(d, m, s, h): v = int(d) + int(m) / 60 + float(s) / 3600; return -v if h in "SW" else v
for i, p in enumerate(pages):
    head = p[:300]
    if not re.search(r"ENR\s*3\.[1-3]", head): continue
    for line in p.split("\n"):
        h = HDR.match(line)
        if h and not re.match(r"^\s*(FL|\d)", h.group(1)):
            name = re.sub(r"\s+", " ", h.group(1)).strip()
            name = re.sub(r"^([A-Z]+)(\d)", r"\1 \2", name)
            key = name.replace(" ", "")
            cur = routes.setdefault(key, {"name": name, "nav": None, "segs": [[]]})
            if cur["segs"][-1]: cur["segs"].append([])
            lims = []
            continue
        l = LIM.match(line)
        if l and cur is not None:
            ft = 60000 if l.group(4) else int(l.group(2)) * 100 if l.group(1) else int(l.group(3))
            lims.append(ft)
        n = NAV.match(line)
        if n and cur and not cur["nav"]: cur["nav"] = re.sub(r"\s+", " ", n.group(1))
        w = WPT.match(line)
        if w and cur is not None:
            ident = w.group(1).split(" ")[0]
            kind = w.group(1)[len(ident):].strip() or None
            pt = {"id": ident, "lat": round(dd(*w.group(2, 3, 4, 5)), 5), "lon": round(dd(*w.group(6, 7, 8, 9)), 5)}
            if kind: pt["kind"] = kind
            seg = cur["segs"][-1]
            # Límites del tramo que llega a este punto: el primero leído es el superior y el último el inferior.
            if seg and len(lims) >= 2: pt["lim"] = [min(lims[0], lims[-1]), max(lims[0], lims[-1])]
            lims = []
            if not seg or seg[-1]["id"] != ident: seg.append(pt)
out = {}
for k, r in routes.items():
    segs = [s for s in r["segs"] if len(s) >= 2]
    if segs: out[k] = {"name": r["name"], "nav": r["nav"], "segs": segs}
json.dump({"source": "AIP Chile Vol. I ENR 3 (AMDT 68)", "routes": out}, open(sys.argv[1], "w"), separators=(",", ":"))
print(len(out), "aerovías", sum(len(s) for r in out.values() for s in r["segs"]), "puntos")
for k in list(out)[:8]: print(k, out[k]["nav"], [[p["id"] for p in s] for s in out[k]["segs"]])
