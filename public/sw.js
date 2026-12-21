self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

const sameOriginUrl = (value) => {
  try {
    const url = new URL(value || '/', self.location.origin);
    return url.origin === self.location.origin ? url.href : self.location.origin + '/';
  } catch {
    return self.location.origin + '/';
  }
};

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }

  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const options = {
    body: payload.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { ...data, url: sameOriginUrl(payload.url) },
    requireInteraction: payload.urgency === 'high',
  };
  if (payload.tag) {
    options.tag = String(payload.tag);
    options.renotify = true;
  }
  if (payload.image) options.image = payload.image;

  event.waitUntil(self.registration.showNotification(payload.title || 'Баня Море', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = sameOriginUrl(event.notification.data && event.notification.data.url);

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const exact = windows.find((client) => client.url === target);
    const any = exact || windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (any) {
      await any.focus();
      if (exact) return;
      const navigated = 'navigate' in any ? await any.navigate(target).catch(() => null) : null;
      if (navigated) return;
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  const options = event.oldSubscription && event.oldSubscription.options;
  if (!options) return;
  event.waitUntil(self.registration.pushManager.subscribe(options).catch(() => undefined));
});
