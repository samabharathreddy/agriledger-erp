/* AgriLedger ERP service worker — offline shell, never stale app.
 * v2: network-first for navigations AND JS/CSS so a new deploy is seen
 * immediately (v1 stale-while-revalidate served the old dashboard after
 * deploys). Cache is only an offline fallback.
 */
const CACHE = "agriledger-shell-v2";
const PRECACHE = [
  "/offline.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put("/", copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE);
          return (await cache.match("/")) || (await cache.match("/offline.html"));
        }),
    );
    return;
  }

  const isStatic =
    /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|ttf)$/i.test(url.pathname) ||
    url.pathname === "/manifest.webmanifest";
  if (!isStatic) return;

  const isCode = /\.(?:js|css)$/i.test(url.pathname);
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const network = fetch(request, isCode ? { cache: "no-store" } : undefined)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return isCode ? network.then((r) => r || cached) : cached || network;
    }),
  );
});
