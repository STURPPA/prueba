// Service worker de FlyWithFer: la app, los datos, las cartas y los mapas descargados
// funcionan sin conexión (en vuelo no hay señal).
const VERSION = "rumbo-v7";
const STATIC = `${VERSION}-static`;
const PAGES = `${VERSION}-pages`;
// Cachés que sobreviven a una nueva versión de la app: los paquetes descargados por el piloto
// y los recursos pequeños del mapa (estilos, fuentes, íconos).
const KEEP = ["rumbo-offline-", "rumbo-runtime"];
const RUNTIME = "rumbo-runtime";
const SHELL = ["/", "/explorar", "/vuelo", "/comunidad", "/perfil", "/data/airports.json"];

// Servidores de mapas. Las teselas se leen de lo descargado (o de la red);
// estilos, fuentes e íconos se guardan solos al usarlos.
const TILE_HOSTS = /^(server\.arcgisonline\.com|s3\.amazonaws\.com|[abc]\.tile\.opentopomap\.org|tiles\.openfreemap\.org)$/;

/** Clave estable de una tesela: sin subdominio a/b/c ni versión del planeta de OpenFreeMap. */
function tileKey(url) {
  return url
    .replace(/^https:\/\/[abc]\.tile\.opentopomap\.org\//, "https://a.tile.opentopomap.org/")
    .replace(/^(https:\/\/tiles\.openfreemap\.org\/[a-z]+)\/[^/]+\/(\d+\/\d+\/\d+\.pbf)$/, "$1/$2");
}
const isTile = (url) => /\/\d+\/\d+\/\d+(\.(png|jpg|jpeg|pbf|webp))?$/.test(url.pathname);

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(PAGES).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => !k.startsWith(VERSION) && !KEEP.some((p) => k.startsWith(p)))
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin !== self.location.origin) {
    if (!TILE_HOSTS.test(url.hostname)) return;
    if (isTile(url)) {
      // Teselas: primero lo descargado para volar; si no está, la red.
      e.respondWith(caches.match(tileKey(req.url), { ignoreVary: true }).then((hit) => hit || fetch(req)));
      return;
    }
    // Estilo, fuentes, íconos y descripción de teselas: red con plazo corto y copia de respaldo.
    e.respondWith(
      withTimeout(fetch(req), 4000)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(RUNTIME).then((c) => c.put(req.url, copy)); }
          return res;
        })
        .catch(() => caches.match(req.url, { ignoreVary: true }).then((hit) => hit || Response.error())),
    );
    return;
  }

  // Recursos con hash de compilación, datos, cartas y worker del mapa: primero caché.
  if (/^\/(_next\/static|data|aip|aip-geo|maplibre)\//.test(url.pathname) || url.pathname.startsWith("/icon")) {
    e.respondWith(
      caches.match(req, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(STATIC).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // Páginas: primero red (con plazo, por si la señal es mala), y si no, la copia guardada.
  if (req.mode === "navigate") {
    e.respondWith(
      withTimeout(fetch(req), 5000)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(PAGES).then((c) => c.put(url.pathname, copy)); }
          return res;
        })
        .catch(() => caches.match(url.pathname, { ignoreVary: true }).then((hit) => hit || caches.match("/"))),
    );
  }
});
