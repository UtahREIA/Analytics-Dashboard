-- APPLY TO ALL THREE PROJECTS:
--   Main / Contact Matching   kttzxjddtkgsitzehiid
--   System Data               byultsmaxrrsaypeoapc
--   Social                     oeraqcuithvmeyljuzbd
--
-- Read-only metadata view the daily snapshot cron (api/snapshot-supabase-inventory.js)
-- pulls over REST — PostgREST can't query information_schema directly. It exposes only
-- object NAMES, TYPES, and column counts for the public schema; no table data.
-- Excludes itself so the snapshot stays comparable to the 2026-12-14 manual baseline.
create or replace view public.v_object_inventory as
select
  c.relname as object_name,
  case c.relkind when 'r' then 'table' when 'v' then 'view' end as object_type,
  (select count(*)::int
     from information_schema.columns col
    where col.table_schema = 'public' and col.table_name = c.relname) as column_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind in ('r', 'v')          -- ordinary tables + views only
  and c.relname <> 'v_object_inventory';

-- Only the snapshot cron (service-role) should read this; keep it off the public API.
revoke all on public.v_object_inventory from anon, authenticated;
