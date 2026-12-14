# Runbook — Lani Launch Day (test-data cleanup + referral log)

**For:** David (operator, run this the day Lani goes live)
**Status:** prepared pre-launch. **Do NOT run any delete until Lani is actually launched** — testing is still active and these records are in use.
**Covers two Asana tasks:** "Turn off and delete Lani test records at launch" and "Make sure the Lani referral log runs from launch day."

---

## Why this exists

Before launch, **every** Lani call is a test. If we leave that data in place, the dashboard's first "real" numbers (calls, voice leads, referrals, match rate) start polluted. This runbook purges the pre-launch test data in the right order and confirms the referral log is capturing cleanly from day one.

> House-rule note: our "deactivate, don't delete" rule is about **schema** (tables/columns). Deleting **test data rows** at launch is the intended action here. Still, capture counts first (Step 0) so the purge is reversible-by-reimport if needed.

---

## Step 0 — Pre-flight (before any delete)

- [ ] Confirm **TESTING MODE is OFF** — the Voice Agent task "TESTING MODE ACTIVE: Vapi writes and analysis disabled" must be cleared and Vapi writes re-enabled, or real calls won't record.
- [ ] Record current counts so you know what you're removing (and can tell afterward it worked):
  ```sql
  select 'voice_agent_calls' t, count(*) from voice_agent_calls
  union all select 'lead_events vapi', count(*) from lead_events where source_system='vapi'
  union all select 'leads voice', count(*) from leads where entry_point='voice'
  union all select 'vendor_referrals', count(*) from vendor_referrals;
  ```
  **Scope as of 2026-12-14 (pre-launch):** voice_agent_calls **84**, lead_events(vapi) **78**, leads(entry_point=voice) **277**, vendor_referrals **22**. (Re-count at launch — these grow with more testing.)

---

## Step 1 — Purge pre-launch test data (in FK order)

Run in this order so foreign keys don't block the delete. **Main project** (`kttzxjddtkgsitzehiid`).

```sql
-- 1a. vapi events tied to pre-launch voice leads (child of leads)
delete from lead_events
where source_system='vapi' and occurred_at < '<LAUNCH_TIMESTAMP>';

-- 1b. pre-launch voice leads (the orphan-lead inflation, ~277)
delete from leads
where entry_point='voice' and created_at < '<LAUNCH_TIMESTAMP>';

-- 1c. pre-launch Lani call rows
delete from voice_agent_calls
where created_at < '<LAUNCH_TIMESTAMP>';

-- 1d. pre-launch (test) referrals
delete from vendor_referrals
where created_at < '<LAUNCH_TIMESTAMP>';
```

Replace `<LAUNCH_TIMESTAMP>` with the go-live moment. Using "everything before launch" is cleaner than matching on name="test", because not every test call was named.

**Do NOT delete:**
- `voice_agent_tracker_log` (1,008 rows) — that's the dev/change log, not call data. Keep it.
- `contacts` — Lani test calls may have touched real GHL contacts. Don't blanket-delete contacts; if specific pure-test contacts need removing, review them by name/phone individually (and remember GHL is the source of truth for contacts).

---

## Step 2 — Referral log: confirm it's running clean

The `vendor_referrals` table **is already capturing** Lani referrals (vapi_call_id, delivery channel, billing fields). At launch:

- [ ] After Step 1d, confirm `vendor_referrals` is empty (or holds only post-launch rows).
- [ ] Make a **real** test referral on the first live call and confirm a row appears with `source='vapi'`, a `vapi_call_id`, and `referral_delivered_at` set.
- [ ] Confirm no pre-launch rows are left marked `billable=true` (there were 2 test-billable rows) — partners must not be billed for test referrals.
- [ ] Confirm `partner_report_sends` has no pre-launch sends queued.

If a live referral logs correctly, the referral log is "running from launch day."

---

## Step 3 — Verify the dashboard starts clean

- [ ] Dashboard voice panels (Lani calls, voice leads, match rate) read **0 / empty** immediately after the purge.
- [ ] After the first real call, the count ticks up by exactly 1 (no orphan-lead inflation — see the keyless-voice-dedup fix).

---

## One-step option

When Lani is live, tell me "Lani is launched" with the go-live timestamp and I'll run Steps 1–3 against the live DB (counts first, then the purge, then verification) in one pass.
