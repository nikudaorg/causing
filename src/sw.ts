/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { clientsClaim } from 'workbox-core';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Parameters<typeof precacheAndRoute>[0] };

// App shell: everything Vite emitted, served from cache first; updates apply on next load.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/ingest/] }));
self.skipWaiting();
clientsClaim();

type Payload = { title?: string; body?: string; tag?: string; url?: string };

self.addEventListener('push', (event) => {
  let payload: Payload = {};
  try {
    payload = (event.data?.json() as Payload) ?? {};
  } catch {
    payload = { body: event.data?.text() ?? '' };
  }
  const title = payload.title ?? 'Causing';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body ?? '',
      tag: payload.tag ?? 'causing',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: payload.url ?? '/' },
      renotify: true,
    } as NotificationOptions),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data as { url?: string } | undefined)?.url ?? '/';
  event.waitUntil(
    (async () => {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = all.find((c) => 'focus' in c);
      if (existing !== undefined) {
        await existing.focus();
        if ('navigate' in existing && !existing.url.endsWith(url)) await existing.navigate(url);
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
