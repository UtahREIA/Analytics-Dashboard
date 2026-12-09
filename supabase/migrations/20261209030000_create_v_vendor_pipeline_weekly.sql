-- Weekly vendor-partner pipeline trend, sourced from linkedin_outreach (the
-- recruitment pipeline that actually carries dated stage events). Backs the
-- vendor onboarding scorecard with real, historical weekly numbers and
-- separates the two stages that were being conflated:
--   approved  = outreach approval (approved_at)         -- "we said yes, send them the form"
--   form_sent = vendor form link sent (form_link_sent_at)
--   enrolled  = completed the vendor onboarding form (assessment_submitted_at) -> becomes a live vendor
create or replace view v_vendor_pipeline_weekly as
with weeks as (
  select generate_series(
           date_trunc('week', now()) - interval '25 weeks',
           date_trunc('week', now()),
           interval '1 week')::date as week
),
appr as (select date_trunc('week', approved_at)::date wk, count(*) n
         from linkedin_outreach where approved_at is not null group by 1),
form as (select date_trunc('week', form_link_sent_at)::date wk, count(*) n
         from linkedin_outreach where form_link_sent_at is not null group by 1),
enr  as (select date_trunc('week', assessment_submitted_at)::date wk, count(*) n
         from linkedin_outreach where assessment_submitted_at is not null group by 1)
select w.week,
       coalesce(appr.n, 0) as approved,
       coalesce(form.n, 0) as form_sent,
       coalesce(enr.n, 0)  as enrolled
from weeks w
left join appr on appr.wk = w.week
left join form on form.wk = w.week
left join enr  on enr.wk  = w.week
order by w.week desc;

comment on view v_vendor_pipeline_weekly is
  'Weekly vendor-partner pipeline from linkedin_outreach. approved=approved_at (outreach yes), form_sent=form_link_sent_at, enrolled=assessment_submitted_at (completed onboarding -> live vendor). Separates approved vs enrolled, which the scorecard was conflating.';
