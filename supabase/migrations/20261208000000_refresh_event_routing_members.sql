-- Applied to the MAIN "Contact Matching System" project (kttzxjddtkgsitzehiid) via MCP on
-- 2026-12-08. Kept here for traceability.
--
-- WHY: the 11 GHL membership/guest-pass workflows each fired a premium "Custom webhook"
-- (Sync ... to Supabase -> sync-member-routing edge fn) on every run, purely to keep the
-- event_routing_members routing/gating table in step with each contact's membership status,
-- community flags and guest pass. Those same fields are already mirrored into public.contacts
-- by the contact sync. So instead of paying GHL per webhook execution, we derive
-- event_routing_members from contacts on a schedule (no GHL API calls, effectively free).
-- Companion to the "Remove webhook steps that workflows no longer need" cleanup.
--
-- NOTES:
--  * Phone is maintained in a separate pass because event_routing_members has a partial
--    UNIQUE index on phone; a single bulk upsert can only resolve one conflict target, and
--    ~13 phone numbers are shared across multiple contacts. One winner per phone (Active
--    members preferred); the others get a NULL phone but still get a row by ghl_contact_id.
--  * expiration_date is intentionally never written (the old webhook never set it either).
--  * Two orphan rows (ghl_contact_id not present in contacts) are left untouched.
--  * Nothing in the database reads event_routing_members (verified: no view/function); the
--    event-registration funnel is the only possible external reader and was confirmed OK
--    with a 15-minute refresh cadence.
--
-- Both statements below are idempotent: CREATE OR REPLACE FUNCTION, and cron.schedule()
-- upserts the job by name.

create or replace function public.refresh_event_routing_members()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  -- Pass 1: upsert everything EXCEPT phone, keyed on ghl_contact_id.
  insert into public.event_routing_members as e
    (ghl_contact_id, full_name, status, is_community_member, guest_pass_used, synced_at)
  select
    c.ghl_contact_id,
    c.full_name,
    c.ghl_membership_status,
    (coalesce(c.reia_community,false) or coalesce(c.reia_latino_community,false)
      or coalesce(c.reia_military_community,false) or coalesce(c.make_it_happen_community,false)),
    coalesce(c.free_guest_pass,false),
    now()
  from public.contacts c
  where c.ghl_contact_id is not null
  on conflict (ghl_contact_id) do update set
    full_name          = excluded.full_name,
    status             = excluded.status,
    is_community_member= excluded.is_community_member,
    guest_pass_used    = excluded.guest_pass_used,
    synced_at          = now();
  get diagnostics n = row_count;

  -- Pass 2a: clear phone from any row whose (phone, id) is not the winning pair, freeing
  -- the unique slot so a number can move to its winner.
  with src as (
    select distinct on (ph) ghl_contact_id, ph
    from (
      select c.ghl_contact_id,
             nullif(right(regexp_replace(coalesce(c.phone,''),'\D','','g'),10),'') as ph,
             case when c.ghl_membership_status = 'Active' then 0 else 1 end as rnk
      from public.contacts c
      where c.ghl_contact_id is not null
    ) q
    where ph is not null
    order by ph, rnk, ghl_contact_id
  )
  update public.event_routing_members e set phone = null
  where e.phone is not null
    and not exists (select 1 from src where src.ph = e.phone and src.ghl_contact_id = e.ghl_contact_id);

  -- Pass 2b: set phone for each winner.
  with src as (
    select distinct on (ph) ghl_contact_id, ph
    from (
      select c.ghl_contact_id,
             nullif(right(regexp_replace(coalesce(c.phone,''),'\D','','g'),10),'') as ph,
             case when c.ghl_membership_status = 'Active' then 0 else 1 end as rnk
      from public.contacts c
      where c.ghl_contact_id is not null
    ) q
    where ph is not null
    order by ph, rnk, ghl_contact_id
  )
  update public.event_routing_members e set phone = src.ph
  from src
  where src.ghl_contact_id = e.ghl_contact_id
    and coalesce(e.phone,'') <> src.ph;

  return n;
end $$;

select cron.schedule('refresh-event-routing-members', '*/15 * * * *',
  $$select public.refresh_event_routing_members();$$);
