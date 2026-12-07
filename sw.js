/* ============================================================
   sw.js — service worker (offline app shell)
   • Precaches the app shell so the dashboard opens offline.
   • Google Fonts: stale-while-revalidate.
   • Firebase / Firestore traffic is never intercepted or cached
     (cloud sync must always hit the network).
   Bump CACHE when you change any shell file to force an update.
   ============================================================ */
'use strict';

const CACHE = 'spd-v1';
const SHELL = [
  './',
  'index.html',
  'css/styles.css',
  'js/firebase-config.js',
  'js/storage.js',
  'js/dashboard.js',
  'js/app.js',
  'vendor/chart.umd.js',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(err => console.warn('[sw] precache failed:', err))
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never touch Firebase / Firestore / auth traffic.
  if (/firestore\.googleapis\.com|firebaseio\.com|identitytoolkit|gstatic\.com\/firebasejs/.test(url.href)) {
    return;
  }

  // Same-origin: cache-first, fall back to network; offline navigations -> index.html
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(req).then(hit => {
        if (hit) return hit;
        return fetch(req).then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
          return res;
        }).catch(() => (req.mode === 'navigate' ? caches.match('index.html') : undefined));
      })
    );
    return;
  }

  // Google Fonts: stale-while-revalidate.
  if (/fonts\.(googleapis|gstatic)\.com/.test(url.hostname)) {
    e.respondWith(
      caches.open(CACHE).then(async c => {
        const hit = await c.match(req);
        const net = fetch(req).then(res => { c.put(req, res.clone()); return res; }).catch(() => hit);
        return hit || net;
      })
    );
  }
});
