const CACHE = "novellathai-shell-v1";
const SHELL = ["/", "/manifest.webmanifest"];
const PRIVATE_OR_API_PREFIXES = ["/v1", "/api", "/account", "/history", "/admin"];

function isBypassedPath(pathname) {
  return PRIVATE_OR_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (isBypassedPath(url.pathname)) return;
  if (event.request.headers && event.request.headers.get("authorization")) return;

  const isNavigate = event.request.mode === "navigate";
  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname === "/manifest.webmanifest";

  if (!isNavigate && !isStaticAsset) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (
          isStaticAsset &&
          response.ok &&
          !response.headers.get("set-cookie") &&
          !/no-store|private/i.test(response.headers.get("cache-control") || "")
        ) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy)).catch(() => undefined);
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => {
          if (cached) return cached;
          return isNavigate ? caches.match("/") : undefined;
        })
      )
  );
});
