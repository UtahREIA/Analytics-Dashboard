# Meta (Facebook + Instagram) Data — Fallback Options

**For:** David (decide, and show Chris)
**Context:** the dashboard needs Utah REIA's FB Page + Instagram stats (followers, reach, impressions, views, engagement) landing in `meta_account_daily` (Social project). The primary path is a non-expiring **System User token** (see `SOP-meta-access-token-chris.md` / `SOP-meta-business-admin-access.md`), which needs **Business-portfolio admin**. This doc is the plan if that admin access genuinely can't be granted.

---

## Recommendation (in order)

1. **Try a long-lived User token first** — you already have Page admin, which may be enough. No Business-admin needed.
2. If that fails, **pull from GHL's social planner** — GHL is already connected to the accounts, so it may already hold the stats.
3. **Metricool as a stopgap** — only if neither works; it's the tool we're migrating off.
4. **Manual monthly export** — last resort, keeps the number alive with zero API access.

Do **not** scrape Meta or use unofficial endpoints — it breaks Meta's terms and will get the account flagged.

---

## Option 1 — Long-lived User token (likely the real "other way")

The System User token needs Business-admin. A **User access token** only needs you to be an **admin of the Page** (which you already are) plus any app in development mode.

- **How:** in Graph API Explorer, generate a user token with `pages_show_list`, `pages_read_engagement`, `read_insights`, `instagram_basic`, `instagram_manage_insights`; exchange it for a **long-lived** token (~60 days) via the token-exchange endpoint.
- **Pro:** unblocks you today with the access you already have; same endpoints as the System User path, so no dashboard code changes.
- **Con:** expires ~every 60 days — needs a refresh reminder (or a small scheduled re-exchange). Not "never expires" like the System User token.
- **Verdict:** best first move. If it returns Page + IG insights in Graph API Explorer, we're done — just add a 60-day refresh.

---

## Option 2 — Pull from GHL's social planner

GHL is already authenticated to the FB Page and Instagram (it posts to them). If its API exposes account/post stats, we can read Meta numbers **through GHL** with no new Meta token at all.

- **How:** evaluate GHL's social stats endpoints for the connected FB/IG accounts; map whatever it returns into `meta_account_daily`.
- **Pro:** reuses an auth that already exists and is maintained; nothing new for Chris/Kingsley to grant.
- **Con:** GHL typically exposes **less** than the Meta API (often post-level planner metrics, limited account insights like reach/impressions by day). Coverage has to be checked before relying on it.
- **Verdict:** strong second choice; confirm exactly which metrics it returns before committing.

---

## Option 3 — Metricool stopgap

Metricool holds its own Meta connection, so reconnecting it for Meta would restore numbers without a Utah REIA token.

- **Pro:** fastest to "some data" since the integration already existed.
- **Con:** it's the tool we're deliberately replacing (cost, data gaps, the pull is currently broken). Reintroducing a dependency we're removing is a step backward, and still needs its Meta connection re-authed by someone with access.
- **Verdict:** only as a temporary bridge while Option 1 or 2 is set up.

---

## Option 4 — Manual monthly export

Someone with Page access opens **Meta Business Suite → Insights**, exports the monthly numbers, and we load them into `meta_account_daily` by hand (or a tiny upload form).

- **Pro:** zero API access required; keeps the monthly KPI alive no matter what.
- **Con:** manual, monthly-granularity only, easy to forget, no per-post detail.
- **Verdict:** acceptable floor so the dashboard never goes fully dark on Meta — not a long-term answer.

---

## What each option costs us

| Option | New access needed | Freshness | Effort to build | Longevity |
|---|---|---|---|---|
| 1. Long-lived User token | None beyond your Page admin | Daily | Low (same endpoints) | ~60-day refresh |
| 2. GHL social planner | None | Daily-ish | Medium (map fields) | Stable |
| 3. Metricool | Re-auth Metricool's Meta | Daily | Low | Fragile / being retired |
| 4. Manual export | None (Page access) | Monthly | Low | Manual forever |

**Bottom line:** try Option 1 today — your existing Page admin may be all it takes, and it needs no code changes. Keep Option 2 (GHL) as the no-new-access backup, and Option 4 as the floor. Only touch Metricool if you must bridge a gap.
