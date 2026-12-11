/* Minimal PWA service worker for the Rails-hosted dashboard.
   Caches static dashboard assets for fast loads / installability.
   Navigations and /db API calls always go to the network (auth + live data). */
'use strict';
const CACHE = 'spd-rails-v3';
const ASSETS = [
  '/dashboard/styles.css',
  '/dashboard/chart.umd.js',
  '/dashboard/storage.js',
  '/dashboard/dashboard.js',
  '/dashboard/app.js',
  '/dashboard/icon-192.png',
  '/dashboard/icon-512.png',
  '/dashboard/icon-maskable-512.png',
  '/dashboard/apple-touch-icon.png',
  '/manifest.webmanifest'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()).catch(()=>{}));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // let fonts etc. pass through
  if (url.pathname.startsWith('/db/')) return;              // never cache the data API
  if (url.pathname.startsWith('/dashboard/') || url.pathname === '/manifest.webmanifest') {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)).catch(()=>{}); return res;
    })));
  }
});
