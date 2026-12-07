# School Projection Dashboard — Rails edition

The Malpani Group 30-Year School Financial Projection Dashboard, rebuilt on the
**same tech stack as TSOI-Project-Tracker** so it deploys to Railway the same way.

- **Ruby on Rails 8.1** / Ruby 3.3.6
- **PostgreSQL** (Active Record) — real server-side, multi-user persistence
- **Hotwire** (Turbo + Stimulus), **importmap**, **Propshaft**
- Rails 8 **session authentication** (same pattern as TSOI; no self-service signup)
- **Puma + Thruster**, multi-stage **Dockerfile**, deployed on **Railway** (`railway.toml`), health check at `/up`

The interactive dashboard itself (all the fields, formulas, tabs, tables and
charts) is **unchanged** — it's the same client-side engine, served from
`public/dashboard/`. Only the shell changed: persistence moved from the
browser to **Postgres**, behind a login.

---

## How it fits together

| Piece | What it does |
|-------|--------------|
| `public/dashboard/dashboard.js` | The projection engine (compute, tables, charts) — **verbatim**, unchanged |
| `public/dashboard/app.js` | Projects, save/load, PDF/Word download, bootstrap |
| `public/dashboard/storage.js` | Talks to the Rails `/db` API (Postgres), with a localStorage fallback when offline |
| `public/dashboard/styles.css`, `chart.umd.js` | Styles + vendored Chart.js |
| `app/controllers/dashboard_controller.rb` | Serves the dashboard page (root, auth-required) |
| `app/controllers/documents_controller.rb` | JSON key/value API at `/db/<path>` backing the dashboard's storage |
| `app/models/document.rb` | One row per logical doc (`projects/<id>/inputs`, …), payload in a `jsonb` column |
| Rails 8 auth (`User`, `Session`, `Current`, `Authentication`) | Login / logout |

Project data is stored in the `documents` table (shared across signed-in
users), exactly mirroring the structure the dashboard already used.

---

## Local development

```bash
# 1. Postgres running locally (any way you like), then:
bin/rails db:prepare           # create, migrate, seed the dev DB

# 2. Seed creates a login (override with env):
OWNER_EMAIL=you@example.com OWNER_PASSWORD=secret123 bin/rails db:seed

# 3. Run it
bin/rails server               # http://localhost:3000
```

Default seed login (dev only): `admin@example.com` / `changeme123`.

Create or reset users anytime:

```bash
bin/rails "user:create[alice@example.com,password123,Alice]"
bin/rails "user:reset_password[alice@example.com,newpassword]"
```

---

## Deploy to Railway

1. Push this repo to GitHub.
2. Railway → **New Project → Deploy from GitHub repo** → pick this repo.
   It builds the **Dockerfile** (per `railway.toml`).
3. Add Postgres: **New → Database → PostgreSQL**. Railway injects `DATABASE_URL`
   into the web service automatically.
4. On the web service, set **Variables**:
   - `SECRET_KEY_BASE` — run `bin/rails secret` locally and paste the value
   - `OWNER_EMAIL` — email for the first login
   - `OWNER_PASSWORD` — password for the first login
   - *(optional)* `OWNER_NAME`
5. Deploy. On first boot the container runs `rails db:prepare`, which creates the
   schema and seeds the `OWNER_*` login. Later deploys just run migrations.
6. **Settings → Networking → Generate Domain** for a public HTTPS URL. (HTTPS is
   required — the app forces SSL and is PWA-installable. Railway provides it.)

Add more users later from the Railway shell:

```bash
railway run bin/rails "user:create[email,password,name]"
```

> Secrets live in Railway's Variables, never in the repo. `config/master.key`
> is git-ignored; this app uses `SECRET_KEY_BASE` at runtime and stores nothing
> in encrypted credentials, so you don't need the master key to deploy.

---

## Downloads

- **PDF** — browser print dialog → *Save as PDF* (A3-landscape layout, all tabs expanded).
- **Word** — downloads a `<SchoolName>_Projection_Dashboard.doc` file directly.

## PWA

Installable (manifest + service worker at the site root). The service worker
caches the static dashboard assets; the data API (`/db/*`) and page navigations
always use the network (auth + live data).
