// Shows the "order ready" notification even when Kopi isn't open.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // Show a generic notification for an unexpected payload.
  }
  event.waitUntil(self.registration.showNotification(data.title || 'Kopi', {
    body: data.body || 'Your order has an update.',
    icon: '/favicon.png',
    tag: data.tag,
    data: { url: data.url || '/order/' },
  }));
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
