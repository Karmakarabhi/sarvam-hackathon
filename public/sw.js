self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Having a fetch handler keeps the app installable. Requests still go to the
// network normally; nothing is cached.
self.addEventListener("fetch", () => {});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL("/?play=latest", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin) {
          await client.focus();
          try {
            await client.navigate(target);
          } catch {
            // If navigation is not allowed, focus is still useful.
          }
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
