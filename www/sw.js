// Service worker: makes the app open instantly and work with no signal
// (gyms are often in basements).
//
// Strategy: serve from the cache straight away, fetch a fresh copy in the
// background for next time. Bump VERSION when shipping to clear old files.

const VERSION = 'gym-time-v13';

const FILES = [
  './',
  'index.html',
  'privacy.html',
  'manifest.webmanifest',
  'css/styles.css',
  'fonts/big-shoulders-display.woff2',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'js/app.js',
  'js/clips.js',
  'js/cloud.js',
  'js/confetti.js',
  'js/config.js',
  'js/dom.js',
  'js/format.js',
  'js/install.js',
  'js/library.js',
  'js/native.js',
  'js/lock.js',
  'js/nav.js',
  'js/pace.js',
  'js/planner.js',
  'js/progress.js',
  'js/reminders.js',
  'js/session.js',
  'js/sharecard.js',
  'js/store.js',
  'js/sync.js',
  'js/views/account.js',
  'js/views/arrange.js',
  'js/views/done.js',
  'js/views/edit.js',
  'js/views/friends.js',
  'js/views/gym.js',
  'js/views/home.js',
  'js/views/lockui.js',
  'js/views/plan.js',
  'js/views/presets.js',
  'js/views/profile.js',
  'js/views/recorder.js',
  'js/views/settings.js',
  'js/views/workout.js',
  'vendor/supabase.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const cached = await cache.match(request, { ignoreSearch: true });
      const fresh = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return cached || fresh;
    }),
  );
});
