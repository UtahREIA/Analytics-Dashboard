# SOP — Creating a Supabase Table (Safely)

**For:** Utah REIA technical collaborators (David + anyone given Supabase access)
**Applies to:** all three projects — Main / Contact Matching (`kttzxjddtkgsitzehiid`), System Data (`byultsmaxrrsaypeoapc`), Social Media Analytics (`oeraqcuithvmeyljuzbd`)
**Why:** the repo is public and the data is member PII. A wrong table (no RLS, a secret in a migration, a destructive change to a live table) is hard to undo. Follow these steps every time.

---

## 0. Before you touch anything

- [ ] **Verify against live data first.** Confirm the columns/values you're about to depend on actually exist — query the live table, don't assume from memory or old docs.
- [ ] **Pick the right project** (see §1). Getting this wrong means data you can't join later.
- [ ] **Additive only on existing tables.** Never `DROP`/rename a column or table that's live. To retire something, deactivate it (a flag, or stop writing to it) — don't delete.

---

## 1. Which project does the table go in?

| If the data… | Project | Why |
|---|---|---|
| Is tied to a person/contact (leads, calls, opportunities, surveys, vendor records) | **Main** `kttzxjddtkgsitzehiid` | Everything contact-linked must live together — you can't JOIN across projects |
| Is standalone analytics not keyed to a contact (GA4, workflow docs, membership counts, inventories) | **System Data** `byultsmaxrrsaypeoapc` | Keeps the Main project uncluttered |
| Is social media metrics (posts, followers, reels, YouTube) | **Social** `oeraqcuithvmeyljuzbd` | Social pulls land here |

> Cross-project JOINs are impossible (separate databases). If a new table will ever need to join to `contacts`, it goes in **Main**.

---

## 2. Naming

- `snake_case` for tables and columns.
- Views get a `v_` prefix (e.g. `v_member_roster`). Dashboard-facing summaries especially.
- Sync/mirror tables that pull from GHL/Airtable: prefix with the source (`ghl_`, `ga4_`, etc.).
- Include a `created_at timestamptz default now()` on every table, and `updated_at` if rows change.

---

## 3. Write it as a migration + PR — never ad-hoc

1. Add a file under `supabase/migrations/` named `YYYYMMDDHHMMSS_short_description.sql`.
2. Use `create table if not exists` and `create index if not exists` so re-runs are safe.
3. Open a PR. The repo is public, so **the migration is reviewed before it's live**.
4. Apply with the migration tool (`apply_migration`), not by pasting DDL into the SQL editor, so the change is tracked.

> Exception: pure `create or replace view` and data `insert`s can be applied directly, but still commit the SQL to the repo so the state is reproducible.

---

## 4. Row-Level Security (RLS) — mandatory on new tables

- [ ] `alter table <t> enable row level security;` on every new table holding any real data.
- [ ] Server-side writes (edge functions, Vercel) use the **service-role key**, which bypasses RLS — that's expected.
- [ ] Do **not** add a permissive `anon`/`public` read policy unless the table is genuinely public, non-PII data. When in doubt, no anon policy = no public exposure.
- [ ] The dashboard reads through the server (`dashboard-data.mjs`) with the service role, so tables don't need an anon policy to appear on the dashboard.

---

## 5. Secrets — never in the database layer

- ❌ No API keys, tokens, or passwords in migrations, seed data, column values, comments, or logs. The repo is public.
- ✅ Keys live in **Vercel env vars** and **LastPass** only. `.env.example` lists names with empty values.
- If a table must reference a credential, store a **name/pointer** (e.g. the env var name), never the secret.

---

## 6. Sync / mirror tables (pulling from GHL, Airtable, GA4, etc.)

- Give them a natural **unique key** from the source system and upsert on it, so a sync can run twice without double-counting.
- Supabase upsert needs **both** the `Prefer: resolution=merge-duplicates` header **and** the `?on_conflict=<column>` URL parameter.
- Record a `*_synced_at` / `last_captured_at` so you can tell staleness and retry failures.
- Exclude test fixtures: records named `TESTING`/`Testing` are intentional and must be filtered out of any counts.

---

## 7. After creating it

- [ ] Query it once to confirm columns, types, and RLS behave as expected.
- [ ] If it feeds the dashboard, wire it in `api/dashboard-data.mjs` (watch the `Promise.all` destructuring-order gotcha) and `public/dashboard.html`.
- [ ] If it's a snapshot/inventory meant to stay current, document the refresh method (and whether it needs a cron).
- [ ] Note anything non-obvious for the next person.

---

## Quick checklist

- [ ] Verified live data first
- [ ] Right project chosen (contact-linked → Main)
- [ ] snake_case, `created_at`, `v_` on views
- [ ] Migration file + PR, `if not exists`
- [ ] RLS enabled, no accidental anon policy
- [ ] No secrets anywhere in SQL/data/logs
- [ ] Upsert key + `synced_at` for sync tables
- [ ] TESTING records excluded from counts
- [ ] Verified after creating; dashboard wired if needed
