/*
 * Service worker for the Sripad K catalogue — makes the page installable and
 * usable offline (browse the catalogue, your watch-progress, continue-watching
 * and copy-links all work with no network; YouTube playback still needs one).
 *
 * Strategy: network-first for everything on this origin, falling back to the
 * cache when offline. Network-first (not cache-first) means an update to the
 * page or the catalogue is picked up as soon as you are online again, so a
 * cached version never pins you to an old build — the cache is purely an
 * offline safety net. Cross-origin requests (YouTube, etc.) are left alone.
 */
const CACHE = 'sripad-streams-v2';

// Precached so the very first offline visit works even for assets not yet
// fetched. Paths are relative to the service worker's scope.
const SHELL = [
  'search.html',
  'search.js',
  'm16-settings.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'output/sequences.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // Individual add() so one missing asset does not fail the whole install.
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never touch YouTube etc.

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => {
        if (hit) return hit;
        // An uncached navigation offline still gets the app shell.
        if (request.mode === 'navigate') return caches.match('search.html');
        return Response.error();
      }))
  );
});
