/* AgriLedger ERP service worker v5 — kill switch.
 * The offline-shell SW kept serving stale HTML that pointed at deleted
 * hashed CSS/JS after deploys (plain URL unstyled, cache-busted URL fine).
 * For now: no service worker at all. This version deletes every cache,
 * unregisters itself, and reloads open tabs once so they load fresh
 * HTML/CSS/JS straight from the network. The app no longer registers a
 * service worker (see src/lib/pwa.ts); reintroduce one only with
 * network-first no-store HTML/CSS/JS and a versioned cache.
 */
const CACHE = "agriledger-shell-v5";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
      await self.registration.unregister();
      const clients = await self.clients.matchAll({ type: "window" });
      await Promise.all(
        clients.map((client) => client.navigate(client.url).catch(() => {})),
      );
    })(),
  );
});

// No fetch handler: every request (HTML, CSS, JS, images) goes straight
// to the network, so a new deploy is seen immediately.
void CACHE;
