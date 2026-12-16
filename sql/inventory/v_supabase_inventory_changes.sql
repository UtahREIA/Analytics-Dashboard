-- APPLY TO THE SYSTEM DATA PROJECT ONLY (byultsmaxrrsaypeoapc), where
-- supabase_object_inventory lives.
--
-- Objects ADDED or REMOVED between the two most recent snapshot batches, per project.
-- This is the "spot the change" view: a dropped table, a new table, or a table created
-- in the wrong project shows up here after the next daily snapshot. Empty = no change
-- since the previous batch. Projects with only one batch so far are skipped (nothing to
-- compare against), so a first snapshot never floods this with false "added" rows.
create or replace view public.v_supabase_inventory_changes as
with batch_rank as (
  select project_ref, snapshot_batch,
         dense_rank() over (partition by project_ref order by snapshot_batch desc) as rk
  from (select distinct project_ref, snapshot_batch from public.supabase_object_inventory) s
),
latest as (select project_ref, snapshot_batch from batch_rank where rk = 1),
prev   as (select project_ref, snapshot_batch from batch_rank where rk = 2),
cur_obj as (
  select i.project_ref, i.project_label, i.object_name, i.object_type
  from public.supabase_object_inventory i
  join latest l on l.project_ref = i.project_ref and l.snapshot_batch = i.snapshot_batch
),
prev_obj as (
  select i.project_ref, i.object_name
  from public.supabase_object_inventory i
  join prev p on p.project_ref = i.project_ref and p.snapshot_batch = i.snapshot_batch
),
labels as (select distinct project_ref, project_label from public.supabase_object_inventory)
-- Added: in the latest batch, not in the previous one (only for projects that HAVE a previous batch).
select c.project_ref, c.project_label, c.object_name, c.object_type, 'added'::text as change
from cur_obj c
left join prev_obj p on p.project_ref = c.project_ref and p.object_name = c.object_name
where p.object_name is null
  and exists (select 1 from prev pp where pp.project_ref = c.project_ref)
union all
-- Removed: in the previous batch, gone from the latest.
select pr.project_ref, lb.project_label, pr.object_name, null::text as object_type, 'removed'::text as change
from prev_obj pr
left join cur_obj c on c.project_ref = pr.project_ref and c.object_name = pr.object_name
left join labels lb on lb.project_ref = pr.project_ref
where c.object_name is null
order by 1, 5, 3;
