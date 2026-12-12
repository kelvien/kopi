// Shows order notifications (being prepared, ready) even when Kopi isn't open.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // Show a generic notification for an unexpected payload.
  }
  event.waitUntil((async () => {
    const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
    // A notification with the same tag would otherwise be replaced silently, so "ready" wouldn't alert
    // while "being prepared" is still showing. Close the earlier one and alert again.
    if (tag) {
      for (const earlier of await self.registration.getNotifications({ tag })) earlier.close();
    }
    await self.registration.showNotification(data.title || 'Kopi', {
      body: data.body || 'Your order has an update.',
      icon: '/favicon.png',
      ...(tag && { tag, renotify: true }),
      data: { url: data.url || '/order/' },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/order/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const open = windows.find((client) => new URL(client.url).origin === url.origin);
    if (open) return open.focus();
    return self.clients.openWindow(url.href);
  })());
});
