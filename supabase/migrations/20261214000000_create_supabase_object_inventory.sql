-- Supabase object inventory: point-in-time snapshot of public tables/views
-- across all three Utah REIA Supabase projects.
-- Lives in the System Data project (byultsmaxrrsaypeoapc).
-- One snapshot_batch per capture run; diff batches to see schema drift.
-- Backs the Asana task "Take a snapshot of the Supabase table names and keep it up to date."

create table if not exists supabase_object_inventory (
  id bigint generated always as identity primary key,
  snapshot_batch timestamptz not null,
  captured_at timestamptz not null default now(),
  project_ref text not null,
  project_label text not null,
  object_schema text not null default 'public',
  object_name text not null,
  object_type text not null check (object_type in ('table','view')),
  column_count int
);

create index if not exists idx_soi_batch on supabase_object_inventory(snapshot_batch);
create index if not exists idx_soi_proj_name on supabase_object_inventory(project_ref, object_name);

comment on table supabase_object_inventory is
  'Point-in-time snapshot of public tables/views across all Utah REIA Supabase projects. One batch (snapshot_batch) per capture run; keep up to date by re-running the inventory insert. Diff batches to see schema drift.';

create or replace view v_supabase_inventory_latest as
select project_label, project_ref, object_type, object_name, column_count, snapshot_batch
from supabase_object_inventory
where snapshot_batch = (select max(snapshot_batch) from supabase_object_inventory)
order by project_label, object_type, object_name;

create or replace view v_supabase_inventory_counts as
select snapshot_batch, project_label,
       count(*) filter (where object_type='table') as tables,
       count(*) filter (where object_type='view')  as views,
       count(*) as total
from supabase_object_inventory
group by snapshot_batch, project_label
order by snapshot_batch desc, project_label;

-- NOTE: the first snapshot batch (2026-12-14) is populated operationally, not in this
-- migration: System Data rows via a self-query on information_schema, Main + Social rows
-- as literal VALUES (separate databases can't be reached cross-project). Re-run that insert
-- with a new snapshot_batch to refresh. Full automation needs an external runner
-- (edge fn / Vercel cron) holding all three service keys.
