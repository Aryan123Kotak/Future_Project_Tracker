/* ============================================================
   server.js — tiny zero-dependency static server for Railway.
   Serves the PWA over the port Railway injects (process.env.PORT).
   No external packages, so `npm install` is instant.
   ============================================================ */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8'
};

function safeJoin(base, target) {
  const p = path.normalize(path.join(base, target));
  if (!p.startsWith(base)) return null; // block path traversal
  return p;
}

function send(res, status, headers, stream) {
  res.writeHead(status, headers);
  if (stream && stream.pipe) stream.pipe(res);
  else res.end(stream);
}

function serveFile(res, filePath, { navigate } = {}) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      // SPA-style fallback for navigations only
      if (navigate) {
        return serveFile(res, path.join(ROOT, 'index.html'), {});
      }
      return send(res, 404, { 'Content-Type': 'text/plain' }, 'Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': type };
    const base = path.basename(filePath);

    if (base === 'sw.js') {
      // never cache the service worker; allow root scope
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
      headers['Service-Worker-Allowed'] = '/';
    } else if (base === 'index.html' || ext === '.html' || base === 'manifest.webmanifest') {
      headers['Cache-Control'] = 'no-cache';
    } else if (ext === '.png' || ext === '.woff2' || ext === '.woff') {
      headers['Cache-Control'] = 'public, max-age=86400';
    } else {
      headers['Cache-Control'] = 'public, max-age=3600';
    }
    send(res, 200, headers, fs.createReadStream(filePath));
  });
}

const server = http.createServer((req, res) => {
  try {
    let urlPath = decodeURIComponent((req.url || '/').split('?')[0].split('#')[0]);
    if (urlPath === '/' || urlPath === '') urlPath = '/index.html';

    const filePath = safeJoin(ROOT, urlPath);
    if (!filePath) return send(res, 400, { 'Content-Type': 'text/plain' }, 'Bad request');

    const accept = req.headers['accept'] || '';
    const navigate = req.method === 'GET' && accept.includes('text/html');
    serveFile(res, filePath, { navigate });
  } catch (e) {
    send(res, 500, { 'Content-Type': 'text/plain' }, 'Server error');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`School Projection Dashboard listening on http://${HOST}:${PORT}`);
});
