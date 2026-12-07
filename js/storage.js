/* ============================================================
   storage.js — persistence backend
   Replaces the Claude-artifact-only  claude.use('db')  with:
     • Firebase Firestore  (when js/firebase-config.js is filled in)
     • localStorage        (automatic fallback — always works)

   Both expose the SAME tiny interface the rest of the app already
   uses, so NOTHING in dashboard.js / app.js's save/load logic had
   to change:

       _db.doc(path).get()     -> { exists, data() }
       _db.doc(path).set(obj)
       _db.doc(path).delete()

   Whole documents are stored as one JSON blob per path, so there
   are no Firestore type limits (nested arrays etc. are fine).
   ============================================================ */
'use strict';

/* shared module-globals (app.js reads these — classic scripts
   share one global lexical scope, so a single declaration here
   is visible everywhere). */
let _db = null;
let _dbInitPromise = null;
let _autoSaveDeb;                 // used by autoSave() in app.js
window._storageMode = 'local';    // 'cloud' | 'local' — for the DB-test panel
window._storageDetail = '';

/* ── localStorage-backed document store ───────────────────── */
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
      async set(obj) {
        localStorage.setItem(key, JSON.stringify(obj));
      },
      async delete() {
        localStorage.removeItem(key);
      }
    };
  }
  return { doc: ref, _kind: 'local' };
}

/* ── Firestore-backed document store ──────────────────────── */
/* Logical paths such as "projects/<id>/inputs" are not valid
   Firestore document paths (odd segment count), so we flatten
   each path into a single doc id inside one collection, and keep
   the payload as a JSON string to avoid every Firestore type
   restriction. The data() shape returned is identical to local. */
function makeFirestoreDb(fs, collection) {
  const coll = collection || 'spd_docs';
  const toId = p => p.replace(/\//g, '~');
  function ref(path) {
    const d = fs.collection(coll).doc(toId(path));
    return {
      async get() {
        const snap = await d.get();
        if (!snap || !snap.exists) return { exists: false, data: () => null };
        const raw = snap.data();
        let val = null;
        if (raw && typeof raw.__json === 'string') {
          try { val = JSON.parse(raw.__json); } catch (e) { val = null; }
        } else {
          val = raw || null; // tolerate docs written another way
        }
        return { exists: val != null, data: () => val };
      },
      async set(obj) {
        return d.set({ __json: JSON.stringify(obj), ts: (obj && obj.ts) || Date.now() });
      },
      async delete() {
        return d.delete();
      }
    };
  }
  return { doc: ref, _kind: 'cloud' };
}

/* ── Is a real Firebase config present? ───────────────────── */
function firebaseConfigReady() {
  const c = window.FIREBASE_CONFIG;
  if (!c) return false;
  const required = ['apiKey', 'projectId', 'appId'];
  return required.every(k => typeof c[k] === 'string' && c[k] && !/^PASTE/i.test(c[k]));
}

/* Dynamically load the Firebase compat SDK, but ONLY when a real
   config is present. Unconfigured deploys never touch any CDN. */
const FIREBASE_SDK_VERSION = '10.12.2';
function _loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = false; // keep execution order (app before firestore)
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('failed to load ' + src));
    document.head.appendChild(s);
    setTimeout(() => reject(new Error('timeout loading ' + src)), 15000);
  });
}
function loadFirebaseSdk() {
  if (window._fbSdkPromise) return window._fbSdkPromise;
  const base = 'https://www.gstatic.com/firebasejs/' + FIREBASE_SDK_VERSION + '/';
  window._fbSdkPromise = (async () => {
    if (typeof firebase === 'undefined' || !firebase.firestore) {
      await _loadScript(base + 'firebase-app-compat.js');
      await _loadScript(base + 'firebase-firestore-compat.js');
    }
  })();
  return window._fbSdkPromise;
}

/* ── init: pick a backend once, cache the promise ─────────── */
function initDb() {
  if (_dbInitPromise) return _dbInitPromise;
  _dbInitPromise = (async () => {
    // Try Firebase first when a real config is present.
    if (firebaseConfigReady()) {
      try {
        _setInd('⏳ Connecting to cloud…', '#888');
        await loadFirebaseSdk();
        if (typeof firebase !== 'undefined' && firebase.firestore) {
          if (!firebase.apps || !firebase.apps.length) {
            firebase.initializeApp(window.FIREBASE_CONFIG);
          }
          const fs = firebase.firestore();
          _db = makeFirestoreDb(fs, window.FIREBASE_COLLECTION);
          window._storageMode = 'cloud';
          window._storageDetail = 'Firebase · project ' + window.FIREBASE_CONFIG.projectId;
          _setInd('☁️ Cloud sync ready', '#276749');
          return _db;
        }
      } catch (e) {
        console.warn('[storage] Firebase init failed, using local storage:', e);
      }
    }
    // Fallback: localStorage (per-device, offline, always available).
    _db = makeLocalDb();
    window._storageMode = 'local';
    window._storageDetail = firebaseConfigReady()
      ? 'Local (device) — cloud unreachable'
      : 'Local (device) — Firebase not configured';
    _setInd('💾 Local storage (this device)', '#276749');
    return _db;
  })();
  return _dbInitPromise;
}

/* setSaveIndicator lives in app.js; guard in case init races it. */
function _setInd(msg, color) {
  if (typeof setSaveIndicator === 'function') setSaveIndicator(msg, color);
}

// Kick off backend selection shortly after load (same timing as before).
setTimeout(initDb, 500);
