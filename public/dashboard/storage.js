/* ============================================================
   storage.js — persistence backend (Rails edition)
   The dashboard talks to one small interface:
       _db.doc(path).get()     -> { exists, data() }
       _db.doc(path).set(obj)
       _db.doc(path).delete()
   Here it is backed by the Rails JSON key/value API at /db/<path>
   (stored in Postgres, shared across signed-in users), with an
   automatic localStorage fallback when the server is unreachable
   (e.g. offline). Nothing in dashboard.js / app.js changed.
   ============================================================ */
'use strict';

/* shared module-globals (app.js reads these — classic scripts share
   one global lexical scope, so one declaration here is visible everywhere) */
let _db = null;
let _dbInitPromise = null;
let _autoSaveDeb;                 // used by autoSave() in app.js
window._storageMode = 'local';    // 'cloud' | 'local' — for the DB-test panel
window._storageDetail = '';

function _csrfToken() {
  const m = document.querySelector('meta[name="csrf-token"]');
  return m ? m.content : '';
}

/* ── localStorage-backed document store (offline fallback) ── */
function makeLocalDb() {
  const PREFIX = 'spd:';
  function ref(path) {
    const key = PREFIX + path;
    return {
      async get() {
        let raw = null;
        try { raw = localStorage.getItem(key); } catch (e) {}
        if (raw == null) return { exists: false, data: () => null };
        let val = null;
        try { val = JSON.parse(raw); } catch (e) { val = null; }
        return { exists: val != null, data: () => val };
      },
      async set(obj) { localStorage.setItem(key, JSON.stringify(obj)); },
      async delete() { localStorage.removeItem(key); }
    };
  }
  return { doc: ref, _kind: 'local' };
}

/* ── Rails/Postgres-backed document store ─────────────────── */
function makeRailsDb() {
  function url(path) { return '/db/' + path.split('/').map(encodeURIComponent).join('/'); }
  function ref(path) {
    return {
      async get() {
        const res = await fetch(url(path), {
          headers: { 'Accept': 'application/json' },
          credentials: 'same-origin'
        });
        if (!res.ok) throw new Error('GET ' + path + ' -> ' + res.status);
        const body = await res.json();
        return { exists: !!body.exists, data: () => body.data };
      },
      async set(obj) {
        const res = await fetch(url(path), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'X-CSRF-Token': _csrfToken()
          },
          credentials: 'same-origin',
          body: JSON.stringify(obj)
        });
        if (!res.ok) throw new Error('PUT ' + path + ' -> ' + res.status);
        return res.json();
      },
      async delete() {
        const res = await fetch(url(path), {
          method: 'DELETE',
          headers: { 'Accept': 'application/json', 'X-CSRF-Token': _csrfToken() },
          credentials: 'same-origin'
        });
        if (!res.ok) throw new Error('DELETE ' + path + ' -> ' + res.status);
        return res.json();
      }
    };
  }
  return { doc: ref, _kind: 'cloud' };
}

/* stub so app.js's testDbStatus (written for the static PWA) keeps working */
function firebaseConfigReady() { return false; }

/* ── init: probe the server once, pick a backend ──────────── */
function initDb() {
  if (_dbInitPromise) return _dbInitPromise;
  _dbInitPromise = (async () => {
    try {
      _setInd('⏳ Connecting…', '#888');
      // probe the API with a cheap read; if it answers we're authenticated + online
      const res = await fetch('/db/_probe/ping', {
        headers: { 'Accept': 'application/json' },
        credentials: 'same-origin'
      });
      if (res.ok) {
        _db = makeRailsDb();
        window._storageMode = 'cloud';
        window._storageDetail = 'Rails · Postgres (shared)';
        _setInd('☁️ Cloud sync ready', 'var(--ink-m)');
        return _db;
      }
      throw new Error('probe status ' + res.status);
    } catch (e) {
      console.warn('[storage] server unreachable, using local storage:', e);
    }
    _db = makeLocalDb();
    window._storageMode = 'local';
    window._storageDetail = 'Local (device) — server unreachable';
    _setInd('💾 Local storage (offline)', 'var(--ink-m)');
    return _db;
  })();
  return _dbInitPromise;
}

function _setInd(msg, color) {
  if (typeof setSaveIndicator === 'function') setSaveIndicator(msg, color);
}

setTimeout(initDb, 500);
