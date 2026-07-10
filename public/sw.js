/* HarmonAI offline shell. Keep this file dependency-free so it can be
 * registered directly from Next.js without a separate service-worker build. */

// The registering client adds a fingerprint of the built application. Keeping
// it in the script URL reliably triggers the browser's service-worker update
// lifecycle for each release without making a development timestamp cache-bust.
const VERSION = new URL(self.location.href).searchParams.get("revision") || "v3";
const CACHE_PREFIX = "harmonic-desk";
const SHELL_CACHE = `${CACHE_PREFIX}-shell-${VERSION}`;
const RUNTIME_CACHE = `${CACHE_PREFIX}-runtime-${VERSION}`;
const AUDIO_CACHE = `${CACHE_PREFIX}-audio-${VERSION}`;
const SHELL_URLS = ["/"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.allSettled(SHELL_URLS.map((url) => cache.add(new Request(url, { cache: "reload" }))));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const expected = new Set([SHELL_CACHE, RUNTIME_CACHE, AUDIO_CACHE]);
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith(CACHE_PREFIX) && !expected.has(name))
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

const offlinePage = () => new Response(
  "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width\"><title>HarmonAI — Offline</title><style>body{margin:0;background:#f4f2ec;color:#151515;font:16px system-ui;display:grid;min-height:100vh;place-items:center}main{max-width:34rem;padding:2rem}h1{font-size:2rem}p{line-height:1.55}</style><main><h1>HarmonAI is offline</h1><p>The local studio will be available after the app shell has been opened online once. Your browser-stored projects remain on this device.</p></main></html>",
  { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
);

const networkFirstNavigation = async (request) => {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch {
    return (await cache.match(request)) || (await cache.match("/")) || offlinePage();
  }
};

const cacheFirstAudio = async (request) => {
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type !== "opaque") await cache.put(request, response.clone());
  return response;
};

const staleWhileRevalidate = async (request) => {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request).then(async (response) => {
    if (response.ok && response.type !== "opaque") await cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  return cached || (await network) || new Response("Offline", { status: 503 });
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (request.destination === "audio" || /\.(?:mp3|m4a|aac|ogg|opus|wav|webm)$/i.test(url.pathname)) {
    event.respondWith(cacheFirstAudio(request));
    return;
  }

  if (["script", "style", "font", "image", "worker"].includes(request.destination)
    || url.pathname.startsWith("/_next/static/")) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") {
    void self.skipWaiting();
    return;
  }
  if (event.data?.type === "CLEAR_RUNTIME_CACHE") {
    event.waitUntil(Promise.all([caches.delete(RUNTIME_CACHE), caches.delete(AUDIO_CACHE)]));
  }
});
