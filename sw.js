const CACHE = "climatrix-v9";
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
  "./vendor/leaflet.css",
  "./vendor/leaflet.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys
      .filter((key) => key !== CACHE)
      .map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  event.respondWith(fetch(event.request).catch(async () => {
    const cached = await caches.match(event.request);
    return cached || caches.match("./index.html");
  }));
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
