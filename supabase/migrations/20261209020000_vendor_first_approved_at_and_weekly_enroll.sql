-- Reliable vendor "enrolled" date, captured DB-side so no change to the
-- Voice-Agent-AI sync is needed. The nightly mirror upsert already writes
-- approval_status; this trigger stamps first_approved_at the first time a
-- record becomes Approved, and never clears it afterward. Additive only.

alter table ghl_vendor_resources
  add column if not exists first_approved_at timestamptz;

create or replace function set_vendor_first_approved_at()
returns trigger language plpgsql as $$
begin
  -- stamp on the transition into Approved (insert-as-approved, or update null/other -> Approved)
  if NEW.approval_status = 'Approved' then
    if TG_OP = 'INSERT' then
      NEW.first_approved_at := coalesce(NEW.first_approved_at, now());
    elsif TG_OP = 'UPDATE' and OLD.approval_status is distinct from 'Approved' then
      NEW.first_approved_at := coalesce(NEW.first_approved_at, now());
    end if;
  end if;
  -- never let a payload that omits the column (REST upsert) wipe an existing stamp
  if TG_OP = 'UPDATE' and NEW.first_approved_at is null and OLD.first_approved_at is not null then
    NEW.first_approved_at := OLD.first_approved_at;
  end if;
  return NEW;
end $$;

drop trigger if exists trg_vendor_first_approved_at on ghl_vendor_resources;
create trigger trg_vendor_first_approved_at
  before insert or update on ghl_vendor_resources
  for each row execute function set_vendor_first_approved_at();

-- Weekly "vendors enrolled" count, backed by the stamped approval date.
-- Existing pre-trigger Approved vendors have a null stamp (true date unknown)
-- and are simply not counted until a fresh approval happens. TESTING seeds excluded.
create or replace view v_vendor_enrolled_weekly as
select date_trunc('week', first_approved_at)::date as week,
       count(*) as vendors_enrolled
from ghl_vendor_resources
where first_approved_at is not null
  and (company_name is null or company_name !~* 'TESTING\s*$')
group by 1
order by 1 desc;

comment on view v_vendor_enrolled_weekly is
  'Vendors newly enrolled per week, from first_approved_at (stamped by trigger on approval_status -> Approved). Reliable going forward; pre-trigger approvals are null/uncounted. TESTING seeds excluded.';
