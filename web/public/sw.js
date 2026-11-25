// SolarRadar service worker: shows aurora alerts (Web Push) and opens the
// right place when one is tapped. No caching, no tracking.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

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
