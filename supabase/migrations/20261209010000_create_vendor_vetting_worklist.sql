-- Reviewer worklist for vetting the vendor custom object.
-- Mirror is read-only; the vetting DECISION and removal happen in GHL
-- (GHL custom objects reject writes from outside servers).
-- enroll_vendor_match = the live gate (true => shown in member matching).
-- Intentional "... TESTING" category-seed fixtures are excluded on purpose.
create or replace view v_vendor_vetting_worklist as
with real_rows as (
  select *
  from ghl_vendor_resources
  where company_name is null
     or company_name !~* 'TESTING\s*$'
)
select
  ghl_record_id,
  company_name,
  coalesce(approval_status, 'Unreviewed')                       as review_state,
  enroll_vendor_match                                           as in_matching,
  company_email,
  company_phone,
  company_website,
  -- data-quality flags to help the reviewer triage
  (approval_status is null)                                     as needs_review,
  ((company_email is null or btrim(company_email) = '')
    and (company_phone is null or btrim(company_phone) = ''))   as no_contact_method,
  (company_website is null or btrim(company_website) = '')      as missing_website,
  (business_description is null or btrim(business_description) = '') as missing_description,
  (count(*) over (partition by lower(btrim(company_name))) > 1) as possible_duplicate,
  -- "live" means approved for member matching; "rejected but still live" is the leak to watch
  (enroll_vendor_match and approval_status is distinct from 'Approved') as gate_mismatch,
  ghl_created_at::date                                         as submitted_on
from real_rows
order by needs_review desc, submitted_on desc nulls last, company_name;

comment on view v_vendor_vetting_worklist is
  'Vendor custom-object vetting worklist. Real submissions only (TESTING seeds excluded). needs_review=Unreviewed backlog; gate_mismatch=in matching but not Approved; possible_duplicate=same company name >1 row. Decisions and removal are made in GHL (custom objects reject outside writes).';
