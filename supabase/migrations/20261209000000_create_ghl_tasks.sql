-- Applied to the main Contact Matching System project (kttzxjddtkgsitzehiid) via MCP on
-- 2026-12-09. Supports the sync-ghl-tasks edge function (open GHL tasks, location-wide, by
-- assignee), which was the answer to "Fix GHL open tasks reporting". GHL v2 DOES support a
-- location-wide task pull via POST /locations/{id}/tasks/search (the July test wrongly used
-- the per-contact endpoint).
--
-- NOTE: the daily pg_cron 'sync-ghl-tasks-daily' (22 11 * * *) that calls the edge function
-- via net.http_post is created directly in the DB (it carries the anon JWT, kept out of the
-- repo), matching the other sync-ghl-* cron jobs.

create table if not exists public.ghl_tasks (
  ghl_task_id   text primary key,
  title         text,
  body          text,
  due_date      timestamptz,
  completed     boolean,
  assigned_to   text,
  contact_id    text,
  date_added    timestamptz,
  date_updated  timestamptz,
  last_synced_at timestamptz not null default now()
);
create index if not exists ghl_tasks_assigned_to_idx on public.ghl_tasks (assigned_to);
create index if not exists ghl_tasks_due_date_idx on public.ghl_tasks (due_date);
alter table public.ghl_tasks enable row level security;

-- GHL sub-account users, so the report shows a name instead of a user id. Seeded from the
-- GHL users API; refresh if the team changes.
create table if not exists public.ghl_users (
  ghl_user_id text primary key,
  name  text,
  email text,
  role  text,
  updated_at timestamptz not null default now()
);
alter table public.ghl_users enable row level security;

-- Open GHL tasks grouped by assignee, for the weekly workload report (parallels Asana).
create or replace view public.v_ghl_open_tasks_by_person as
select coalesce(u.name, t.assigned_to, '(unassigned)') as assignee,
       t.assigned_to as ghl_user_id,
       count(*) as open_tasks,
       count(*) filter (where t.due_date is not null and t.due_date < now()) as overdue,
       min(t.due_date) as next_due
from public.ghl_tasks t
left join public.ghl_users u on u.ghl_user_id = t.assigned_to
where coalesce(t.completed, false) = false
group by 1, 2
order by open_tasks desc;
