/* ============================================================
   firebase-config.js  —  FILL THIS IN to turn on cloud sync.
   ------------------------------------------------------------
   Where to get these values:
     1. https://console.firebase.google.com  → create (or open) a project
     2. Build → Firestore Database → Create database
     3. Project settings (gear icon) → General → "Your apps"
        → add a Web app (</>) → copy the firebaseConfig values here.

   Until you paste real values below, the dashboard automatically
   falls back to LOCAL (per-device) storage, so saving still works —
   it just won't sync across devices/users. Replace every "PASTE_…"
   value, redeploy, and it upgrades to cloud sync on its own.
   ============================================================ */
window.FIREBASE_CONFIG = {
  apiKey:            "PASTE_API_KEY",
  authDomain:        "PASTE_PROJECT_ID.firebaseapp.com",
  projectId:         "PASTE_PROJECT_ID",
  storageBucket:     "PASTE_PROJECT_ID.appspot.com",
  messagingSenderId: "PASTE_SENDER_ID",
  appId:             "PASTE_APP_ID"
};

// Firestore collection that holds all dashboard documents.
window.FIREBASE_COLLECTION = "spd_docs";
