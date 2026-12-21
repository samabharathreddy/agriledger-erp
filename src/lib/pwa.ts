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
 * Register the offline-shell service worker and set the browser chrome
 * colour. Production only, secure contexts only; failures are silent —
 * the app must work exactly as before if registration is refused.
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
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;

  // When a new service worker takes over (new deploy), reload once so the
  // user never stays on the old dashboard. Guarded against reload loops.
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  });

  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => {
        // Offline shell is a bonus; never break the shop app over it.
      });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
