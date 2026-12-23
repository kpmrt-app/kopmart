// Jaringan lebih dulu agar versi terbaru selalu dipakai; cache hanya cadangan untuk tampilan.
const CACHE = "kopmart-v3";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(
  caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith("kopmart-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim())
));
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== location.origin) return;
  event.respondWith(fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {}));
    }
    return response;
  }).catch(async () => (await caches.match(request)) || new Response(
    "Aplikasi belum dapat dihubungi. Periksa koneksi internet, lalu muat ulang halaman.",
    { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })));
});
