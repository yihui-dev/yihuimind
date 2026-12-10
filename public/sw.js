const VERSION = 'yihuimind-pwa-v1';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('yihuimind-pwa-') && key !== VERSION)
          .map((key) => caches.delete(key)),
      )),
    ]),
  );
});

self.addEventListener('fetch', () => {
  // Workspace content stays fresh on the network by default.
});
