const CACHE = "climatrix-v10";
const APP_SHELL = [
  "./",
  "./index.html",
  "./app.js?v=reference-zones-v3",
  "./engine.js",
  "./config.js",
  "./styles.css",
  "./manifest.webmanifest",
  "./assets/climatrix-mark.png",
  "./assets/climatrix-wordmark.png",
  "./assets/adaptation/flood-retention.jpg",
  "./assets/adaptation/permeable-paving.jpg",
  "./assets/adaptation/urban-trees.jpg",
  "./assets/adaptation/agriculture.jpg",
  "./data/zones.geojson",
  "./data/sebkha-ariana.geojson",
  "./i18n/fr.json",
  "./i18n/en.json",
  "./i18n/ar.json",
  "./vendor/leaflet.css",
  "./vendor/leaflet.js",
  "./vendor/chart.umd.min.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key.startsWith("climatrix-") && key !== CACHE)
      .map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(event.request);
      if (response.ok && response.type === "basic" && !requestUrl.pathname.includes("/api/")) {
        await cache.put(event.request, response.clone());
      }
      return response;
    } catch (error) {
      const cached = await cache.match(event.request);
      if (cached) return cached;
      if (event.request.mode === "navigate") {
        const appShell = await cache.match("./index.html");
        if (appShell) return appShell;
      }
      return Response.error();
    }
  })());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (error) {
    console.warn("Ignoring malformed push payload", error);
    return;
  }
  const title = String(payload.title || "Climatrix alert").slice(0, 100);
  const body = String(payload.body || "Open Climatrix to view the alert.").slice(0, 4000);
  const level = String(payload.level || "");
  const requestedUrl = String(payload.url || "./");
  let target = new URL("./", self.location.origin).href;
  try {
    const url = new URL(requestedUrl, self.location.origin);
    if (url.origin === self.location.origin) target = url.href;
  } catch (error) {
    console.warn("Ignoring invalid push target URL", error);
  }
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: "assets/climatrix-mark.png",
    badge: "assets/climatrix-mark.png",
    tag: "climatrix-simulation-push",
    renotify: true,
    requireInteraction: level === "Alerte Rouge",
    vibrate: level === "Alerte Rouge" ? [400, 120, 400, 120, 800] : [250, 120, 250],
    data: { url: target }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let target = new URL("./", self.location.origin).href;
  try {
    const url = new URL(event.notification.data && event.notification.data.url || "./", self.location.origin);
    if (url.origin === self.location.origin) target = url.href;
  } catch (error) {
    console.warn("Ignoring invalid notification target URL", error);
  }
  event.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const client of list) {
      if ("focus" in client) {
        client.navigate(target);
        return client.focus();
      }
    }
    return clients.openWindow(target);
  }));
});
