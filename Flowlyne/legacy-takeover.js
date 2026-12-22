/* Imported by the service worker. The 1.0 release cannot ask for an update, so a
 * waiting worker would stay hidden until every tab is closed. When (and only when)
 * its cache is found, activate at once: 1.0 is a single bundle, so a running game
 * is not reloaded or broken, and the next visit opens the new version.
 * Later releases keep the in-app update prompt. */
self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (!name.includes('-precache-') || !name.endsWith(self.registration.scope)) continue;
      const cache = await caches.open(name);
      // Only the 1.0 build shipped registerSW.js.
      const legacy = (await cache.keys()).some((request) => new URL(request.url).pathname.endsWith('/registerSW.js'));
      if (legacy) await self.skipWaiting();
    }
  })());
});
