# SOP — Monthly email stats capture

**Purpose:** Refresh the open/click/engagement numbers behind the monthly email
marketing performance report.

**Why this is manual:** GHL's v2 API exposes **no** open, click, reply, or unsubscribe
data — those figures exist only in the GHL UI. Send **volume/deliverability** is synced
automatically (`ghl_email_campaigns` → `v_email_campaign_stats` / `v_email_totals`), but
the engagement rates must be read from the UI once a month and typed into
`email_workflow_stats`. There is no way around this short of a UI scrape (rejected:
fragile, needs stored login, breaches GHL ToS).

**Owner / cadence:** Once a month, before the monthly company scorecard meeting.

**Related Asana task:** "Build monthly email marketing performance report pulling data
from GHL API, Google Postmaster, and Mailgenius" (gid 1216251771877215).

---

## What feeds the report

| Layer | Source | Refresh | Metrics |
|---|---|---|---|
| Broadcast sends | `ghl_email_campaigns` → `v_email_campaign_stats`, `v_email_totals` | Auto (daily sync) | targeted, delivered, failed, delivered % |
| Workflow engagement | `email_workflow_stats` → `email_stats_monthly_delta`, `v_email_workflow_latest_snapshot` | **Manual (this SOP)** | open %, click %, reply %, unsub %, delivery %, bounce/fail % |
| Deliverability | Google Postmaster, Mailgenius | **Not yet integrated** (needs creds) | domain/IP reputation, spam rate, template score |

`v_email_workflow_latest_snapshot.is_stale = true` once the newest snapshot is >45 days
old — that's the signal this SOP is overdue.

---

## Steps

1. **Pick the snapshot date.** Use the last day of the month you're reporting
   (e.g. `2027-01-31`). Every row in one capture shares the same `snapshot_date` — that
   is the batch key.

2. **Read the numbers in GHL.** For each **published** email workflow, open its email
   stats in the GHL UI and record: cumulative `delivered`, `open_rate`, `click_rate`,
   `reply_rate`, `unsub_rate`, `delivery_pct`, `bounce_fail_pct`. `delivered` is
   cumulative; `email_stats_monthly_delta` derives the per-month delta from consecutive
   snapshots, so always enter the running total as shown, not a monthly figure.

3. **Flag anomalies** (keep the conventions already in the June 2026 rows):
   - **100% open rate** → almost always a plain-text email or a tracking pixel that fires
     on delivery, not real engagement. Set `open_rate_flagged = true` and add a `notes`
     line.
   - **High failure rate** → note the failed + permanentFail counts and the likely cause
     (suppressed contacts / list quality).
   - Anything else that looks off → `notes`, don't silently "correct" it.

4. **Insert the batch** (template below). Enter real numbers; one row per published
   workflow.

5. **Verify** (queries below): confirm the new `snapshot_date`, that
   `v_email_workflow_latest_snapshot` now reads `is_stale = false`, and that
   `email_stats_monthly_delta` shows the new month.

6. **Deliverability (when unblocked):** once Postmaster and Mailgenius creds are in Vercel
   env, their domain/IP reputation, spam rate, and template score get added to the report
   separately — they are **not** part of this manual capture.

---

## Insert template

```sql
-- One capture = one snapshot_date across all rows. Replace values with the real
-- numbers read from the GHL UI. id and created_at fill in automatically.
insert into email_workflow_stats
  (snapshot_date, workflow_name, workflow_status, delivered,
   open_rate, click_rate, reply_rate, unsub_rate,
   delivery_pct, bounce_fail_pct, open_rate_flagged, notes)
values
  ('2027-01-31', 'Email Drip Sequence Ai Agent',  'published', 0,
   0.0, 0.0, 0.0, 0.0, 0.0, 0.0, false, null),
  ('2027-01-31', 'All Events Email Notification', 'published', 0,
   0.0, 0.0, 0.0, 0.0, 0.0, 0.0, false, 'example: high failure rate — check list quality'),
  ('2027-01-31', 'Ocassion Email / sms',          'published', 0,
   100.0, 0.0, 0.0, 0.0, 0.0, 0.0, true, 'anomaly: 100% open = pixel fires on delivery, not real engagement')
  -- ...one row per published email workflow...
;
```

## Verification

```sql
-- 1. New snapshot landed, and the report is no longer stale
select snapshot_date, days_old, is_stale, count(*) workflows
from v_email_workflow_latest_snapshot
group by snapshot_date, days_old, is_stale;

-- 2. Month-over-month deltas now include the new month
select month_label, workflow_name, delivered_this_month, open_rate, click_rate
from email_stats_monthly_delta
order by month_start desc, delivered_this_month desc nulls last
limit 20;
```

If a capture row is wrong, correct it in place for that `snapshot_date` (additive history —
don't delete prior months' snapshots).
