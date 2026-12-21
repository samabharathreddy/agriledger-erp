/**
 * PWA wiring for AgriLedger ERP: theme colour + service worker registration.
 * Kept in src/lib so the exact brand hex can live here (check:ui bans raw
 * colour literals in route/feature files).
 */

export const PWA_THEME_COLOR = "#0b3d23";

/** True when already running as the installed app (PC window / Android / iOS). */
export function isStandaloneApp(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    nav.standalone === true
  );
}

let registered = false;

/**
 * Set the browser chrome colour and remove any service worker.
 * The offline-shell SW served stale HTML pointing at deleted hashed
 * CSS/JS after deploys (plain URL unstyled), so for now the app runs
 * with NO service worker: unregister every registration, delete every
 * cache, and reload once if this page was SW-controlled so HTML/CSS/JS
 * reload fresh from the network. /sw.js is a matching kill switch for
 * browsers that update the SW before loading new page code.
 * Failures are silent — never break the shop app over cleanup.
 */
export function registerPwa(): void {
  if (registered || typeof window === "undefined") return;
  registered = true;

  if (!document.querySelector('meta[name="theme-color"]')) {
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = PWA_THEME_COLOR;
    document.head.appendChild(meta);
  }

  if (!import.meta.env.PROD) return;

  const cleanup = async () => {
    try {
      const wasControlled =
        "serviceWorker" in navigator && !!navigator.serviceWorker.controller;
      if ("serviceWorker" in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        await Promise.all(registrations.map((r) => r.unregister()));
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((key) => caches.delete(key)));
      }
      if (wasControlled && !sessionStorage.getItem("agri-sw-removed")) {
        sessionStorage.setItem("agri-sw-removed", "1");
        window.location.reload();
      }
    } catch {
      // Cleanup is best-effort; the kill-switch /sw.js does the same.
    }
  };
  if (document.readyState === "complete") void cleanup();
  else window.addEventListener("load", () => void cleanup(), { once: true });
}
