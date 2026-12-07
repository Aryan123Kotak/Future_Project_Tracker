# School Projection Dashboard — PWA

A Progressive Web App version of the Malpani Group 30-Year School Financial
Projection Dashboard. Installable, works offline, and deployable to
[Railway](https://railway.app).

The dashboard's fields, formulas, tabs and layout are **unchanged** from the
original artifact. Only three things were rebuilt so it works as a normal
hosted web app instead of a Claude artifact:

1. **Data saving** — the old `claude.use('db')` storage was replaced with a
   storage layer that uses **Firebase Firestore** (when configured) and
   **falls back to the browser's localStorage** automatically. This fixes
   "data not saving" even before you add Firebase keys.
2. **Word download** — now produces a real `.doc` file download (works on any
   host) instead of relying on the Claude downloads API.
3. **DB Test button** — now reports the real storage backend in use.

---

## Project structure

```
index.html              markup + PWA tags
css/styles.css          all styles (moved out, unchanged)
js/firebase-config.js   ← fill this in for cloud sync
js/storage.js           Firestore adapter + localStorage fallback
js/dashboard.js         the projection engine (unchanged)
js/app.js               projects, persistence, downloads, bootstrap
vendor/chart.umd.js     Chart.js 4.4.1 (vendored — no CDN needed)
manifest.webmanifest    PWA manifest
sw.js                   service worker (offline app shell)
icons/                  PWA icons
server.js               zero-dependency static server (for Railway)
package.json / Procfile Railway start config
```

---

## Deploy to Railway

1. Push this repo to GitHub (already done if you're reading this there).
2. On [railway.app](https://railway.app): **New Project → Deploy from GitHub
   repo** → pick this repo.
3. Railway auto-detects Node, runs `npm install` then `npm start`
   (`node server.js`). No build step, no extra config needed.
4. Open **Settings → Networking → Generate Domain** to get a public HTTPS URL.
   HTTPS is required for the PWA to install and for the service worker — Railway
   provides it automatically.

The server listens on the port Railway injects via `PORT`, on `0.0.0.0`.

### Run locally

```bash
npm start
# → http://localhost:3000
```

---

## Turn on cloud sync (Firebase)

Without Firebase the app saves to **local device storage** — fully working, but
not shared across devices/users. To sync projects across devices:

1. Go to <https://console.firebase.google.com> and create a project.
2. **Build → Firestore Database → Create database** (Production or Test mode).
3. **Project settings (gear) → General → Your apps → Web app (`</>`)** and copy
   the config values.
4. Paste them into `js/firebase-config.js` (replace every `PASTE_…` value).
5. Redeploy. The header indicator will switch to **☁️ Cloud sync ready**. Use the
   **🔍 DB Test** button to confirm the backend and a read/write round-trip.

### Firestore security rules

Test mode leaves the database open. For an internal tool that may be fine
temporarily, but for anything public tighten the rules. All data is stored in
one collection (default `spd_docs`). A simple starting point:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /spd_docs/{doc} {
      allow read, write: if true;   // ← replace with auth checks for production
    }
  }
}
```

> Note: with open rules and no login, everyone who opens the site shares the same
> projects. Add Firebase Authentication later if you need per-user separation.

---

## Downloads

- **PDF** — opens the browser print dialog; choose *Save as PDF* (the page sets
  an A3-landscape print layout and expands all tabs first).
- **Word** — downloads a `<SchoolName>_Projection_Dashboard.doc` file directly.

---

## Updating the app

The service worker caches the app shell for offline use. When you change any
file in `sw.js`'s `SHELL` list, bump the `CACHE` version string in `sw.js`
(e.g. `spd-v1` → `spd-v2`) so clients pick up the new version.
