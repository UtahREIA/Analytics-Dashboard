-- Monthly email report: latest workflow-stats snapshot + staleness flag.
--
-- email_workflow_stats holds workflow-level open_rate / click_rate / reply_rate /
-- unsub_rate. GHL's v2 API exposes none of these (they live only in the GHL UI),
-- so the table is refreshed by a MONTHLY MANUAL CAPTURE — see
-- docs/SOP-monthly-email-stats-capture.md.
--
-- This view returns the most recent snapshot per workflow and how old it is, so
-- the monthly report / dashboard can show current open/click rates AND flag when
-- the capture is overdue (is_stale = more than 45 days since the last snapshot).

create or replace view v_email_workflow_latest_snapshot as
with latest as (
  select max(snapshot_date) as snap from email_workflow_stats
)
select s.snapshot_date,
       (current_date - s.snapshot_date)      as days_old,
       (current_date - s.snapshot_date) > 45  as is_stale,
       s.workflow_name,
       s.workflow_status,
       s.delivered,
       s.open_rate,
       s.click_rate,
       s.reply_rate,
       s.unsub_rate,
       s.delivery_pct,
       s.bounce_fail_pct,
       s.open_rate_flagged,
       s.notes
from email_workflow_stats s
cross join latest
where s.snapshot_date = latest.snap
order by s.delivered desc nulls last;
