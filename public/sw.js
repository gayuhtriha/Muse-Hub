const CACHE_NAME = "musehub-shell-v5.3.2";
const SHELL_ASSETS = ["/", "/manifest.webmanifest", "/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Strictly bypass API routes and isolated Muse container gateway traffic
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/muse-web/") ||
    url.pathname.startsWith("/_next/") ||
    url.pathname.startsWith("/images/") ||
    url.pathname.startsWith("/videos/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname.startsWith("/i18n/")
  ) {
    return;
  }

  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (
          networkRes &&
          networkRes.status === 200 &&
          (url.pathname === "/" ||
            url.pathname.startsWith("/assets/") ||
            url.pathname === "/icon.svg" ||
            url.pathname === "/manifest.webmanifest")
        ) {
          const clone = networkRes.clone();
          caches
            .open(CACHE_NAME)
            .then((c) => c.put(req, clone))
            .catch(() => {});
        }
        return networkRes;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match("/")))
  );
});
