# SOP — Supabase table inventory: snapshot & change detection

**Why:** a table was deleted and others added in the wrong projects (Team Check-In, Dec 10 2026). This keeps a dated list of every table/view per project so changes get spotted.

**Where it lives:** the **System Data** project (`byultsmaxrrsaypeoapc`), table `supabase_object_inventory` (one `snapshot_batch` per run) + views:
- `v_supabase_inventory_latest` — newest batch, all 3 projects
- `v_supabase_inventory_counts` — per-project table/view tallies per batch
- `v_supabase_inventory_changes` — **objects added/removed vs the previous batch** (this is the one to watch)

## How it stays up to date
`api/snapshot-supabase-inventory.js` runs daily (Vercel cron, 07:00 UTC). It reads each project's `public.v_object_inventory` view over REST using that project's service-role key (all three already in Vercel env) and writes one new batch into System Data. No new secrets.

## One-time deploy
1. ✅ Done 2026-12-16: `v_object_inventory` applied to all three projects, `v_supabase_inventory_changes` applied to System Data, and a fresh batch seeded (the SQL in `sql/inventory/` is the reproducible copy).
2. **Remaining:** merge this PR + redeploy so the daily cron registers.
3. After redeploy, confirm the cron works by hand:
   ```powershell
   $cron = '<CRON_SECRET from Vercel>'
   Invoke-RestMethod -Uri 'https://analytics-dashboard-beta-three.vercel.app/api/snapshot-supabase-inventory' -Headers @{ Authorization = "Bearer $cron" }
   ```
   Expect `ok:true`, a `perProject` count for each ref, and no `errors`. (A `read failed … apply sql/inventory/v_object_inventory.sql` error means that project is missing the view — do step 1 there.)

## How to spot a change
Query the System Data project:
```sql
select * from v_supabase_inventory_changes;   -- empty = nothing changed since the previous snapshot
```
Each row is an object `added` or `removed` in a project since the prior day's batch — including a table created in the wrong project. The first automated batch will show real changes since the 2026-12-14 manual baseline; that's expected.

## Notes
- The three projects are separate databases, so this can't be done with pg_cron/dblink — hence the Vercel runner holding the three keys.
- `v_object_inventory` is locked to the service-role (revoked from anon/authenticated); it exposes object names only, never table data.
