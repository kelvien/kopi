// Shows order notifications even when Kopi isn't open.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() ?? {};
  } catch {
    // Show a generic notification for an unexpected payload.
  }
  const tag = typeof data.tag === 'string' && data.tag ? data.tag : undefined;
  event.waitUntil(self.registration.showNotification(data.title || 'Kopi', {
    body: data.body || 'Your order has an update.',
    icon: '/kopi-192.png',
    // A photo of the finished coffee; browsers that can't show large images ignore it.
    ...(typeof data.image === 'string' && /^https?:\/\//.test(data.image) && { image: data.image }),
    // renotify alerts again if the same status is sent twice, instead of replacing it silently.
    ...(tag && { tag, renotify: true }),
    data: { url: data.url || '/orders/', refresh: data.refresh === true },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/orders/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  // Open a fresh queue without discarding edits in an existing Manage tab.
  if (url.pathname === '/manage/') {
    event.waitUntil(self.clients.openWindow(url.href));
    return;
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (url.pathname === '/orders/' && event.notification.data?.refresh === true) {
      const queue = windows.find((client) => {
        const { origin, pathname } = new URL(client.url);
        return origin === url.origin && pathname === url.pathname;
      });
      if (queue) {
        const refreshed = await queue.navigate(url.href).catch(() => null);
        if (refreshed) return refreshed.focus();
      }
      return self.clients.openWindow(url.href);
    }
    const open = windows.find((client) => new URL(client.url).origin === url.origin);
    if (!open) return self.clients.openWindow(url.href);
    const focused = await open.focus();
    // A cancelled order sends the customer from the queue back to the ordering page.
    if (url.pathname === '/' && new URL(open.url).pathname === '/orders/') {
      return focused.navigate(url.href).catch(() => focused);
    }
    return focused;
  })());
});
