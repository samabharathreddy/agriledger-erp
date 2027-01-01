/**
 * Security headers applied to every Worker response. Import in app/src/server.ts
 * and wrap the final response: `return applySecurityHeaders(response)`.
 */
export function applySecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  // The deployment platform owns `frame-ancestors`; setting it here would add
  // a second, intersecting policy that can block the host preview.
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; " +
      "script-src 'self' 'unsafe-inline'; " +
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " +
      "font-src 'self' https://fonts.gstatic.com; " +
      "img-src 'self' data: blob:; media-src 'self' data: blob:; " +
      // Explicit outbound endpoints only; never permit arbitrary third-party trackers.
      "connect-src 'self' https://frljrnpeidnbhwruzowe.supabase.co https://api.open-meteo.com https://geocoding-api.open-meteo.com https://api.postalpincode.in https://nominatim.openstreetmap.org https://api.bigdatacloud.net https://auth.higgsfield.app https://auth.higgsfield-dev.app https://fnf-api-gw.higgsfield.ai https://dev-fnf-api-gw.higgsfield.ai https://dev-fnf.higgsfield.ai; " +
      "frame-src 'self' https://auth.higgsfield.app https://auth.higgsfield-dev.app https://www.openstreetmap.org; " +
      // PWA install: manifest + offline-shell service worker, same-origin only.
      "manifest-src 'self'; worker-src 'self'; " +
      "base-uri 'self'; object-src 'none'; form-action 'self'; upgrade-insecure-requests",
  );
  headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  headers.set("X-XSS-Protection", "0");
  // Cache-bust deploys: HTML must never be cached, or browsers keep loading
  // deleted hashed CSS/JS after a push. Hashed /assets/* stay immutable.
  if ((headers.get("content-type") ?? "").includes("text/html")) {
    headers.set("Cache-Control", "no-cache, no-store, must-revalidate");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
