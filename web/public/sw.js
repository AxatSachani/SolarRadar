// SolarRadar service worker: aurora alerts (Web Push) and offline resilience
// for people checking from remote, dark places with weak signal. Cached data
// is only ever the last REAL response; the page shows every value's own
// timestamp, so an offline view is honestly labeled as old. No tracking.

const VERSION = "sr-v2";
const SHELL = `${VERSION}-shell`;
const DATA = `${VERSION}-data`;
// API responses worth keeping for offline use (small, timestamped).
const DATA_PATHS = [/^\/api\/v1\/now$/, /^\/api\/v1\/kp$/, /^\/api\/v1\/aurora\/(point|outlook|grid)/, /^\/api\/v1\/sky\/nearby/];

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return; // never touch push subscribe/unsubscribe
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") {
    event.respondWith(networkFirst(req, SHELL));
  } else if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/geo/") || url.pathname.startsWith("/pwa-icon/")) {
    event.respondWith(cacheFirst(req)); // content-hashed / versioned: safe forever
  } else if (DATA_PATHS.some((re) => re.test(url.pathname))) {
    event.respondWith(networkFirst(req, DATA));
  }
});

self.addEventListener("push", (event) => {
  let m = { title: "SolarRadar", body: "Aurora alert", url: "/", tag: "aurora" };
  try {
    m = { ...m, ...event.data.json() };
  } catch {
    /* malformed payload: show the generic alert */
  }
  event.waitUntil(
    self.registration.showNotification(m.title, {
      body: m.body,
      tag: m.tag, // a newer alert replaces the older one
      renotify: true,
      icon: "/pwa-icon/192",
      badge: "/pwa-icon/96",
      data: { url: m.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin);
  // Only ever open our own site.
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url.startsWith(self.location.origin) && "focus" in w) {
          w.navigate(url);
          return w.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
