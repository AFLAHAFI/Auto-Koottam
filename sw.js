// Only shows ride notifications. It keeps no copy of the site, so an update is never held back.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (e) => {
  let d = {}; try { d = e.data.json(); } catch (x) { /* empty message */ }
  e.waitUntil(self.registration.showNotification("പുതിയ യാത്ര · New ride", {
    body: `${d.to || ""}${d.fare ? " · ₹" + d.fare : ""}`, icon: "assets/icon-192.png", badge: "assets/icon-192.png",
    tag: "ride", renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 400],
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((l) => (l[0] ? l[0].focus() : self.clients.openWindow("./"))));
});
