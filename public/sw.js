self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// Having a fetch handler keeps the app installable. Requests still go to the
// network normally; nothing is cached.
self.addEventListener("fetch", () => {});

// Arrives from the server, even when Call Maa is closed.
self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data?.json() ?? {};
  } catch {
    // Show the general reminder below.
  }
  event.waitUntil(
    self.registration.showNotification(message.title || "Call Maa", {
      body: message.body || "Tap to hear what to ask Maa.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: message.url || "/?talk=latest" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever opens a page of this app.
  const asked = new URL(event.notification.data?.url ?? "/?talk=latest", self.location.origin);
  const target = asked.origin === self.location.origin ? asked.href : self.location.origin;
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
