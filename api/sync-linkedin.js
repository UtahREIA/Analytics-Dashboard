// api/sync-linkedin.js
//
// Daily Vercel cron that PULLS first-party LinkedIn organization (Page) stats from the
// Community Management API and upserts one row per (date, organization_id) into
// `linkedin_org_daily` in the SOCIAL-analytics Supabase project (alongside YouTube and
// Meta). Replaces the inaccurate/stale Metricool feed for LinkedIn.
//
// Modeled on api/sync-meta.js. Three sources of data:
//   1. SNAPSHOT (total followers) — networkSizes edge. Written onto today's row.
//   2. FOLLOWER GAINS (daily) — organizationalEntityFollowerStatistics, time-bound,
//      per-day organic + paid follower gain.
//   3. SHARE STATS (daily) — organizationalEntityShareStatistics, time-bound, per-day
//      impressions / clicks / likes / comments / shares / engagement (ORGANIC only).
//
// Each fetch is independent and NON-FATAL: LinkedIn renames fields across versioned
// APIs, so one call failing (or a version dropping a field) is recorded in `errors`
// and never fails the whole run. Anything not promoted to a column lands in `extra`.
//
// Auth: a LinkedIn access token approved for the Community Management API product,
// scope `rw_organization_admin`, where the authorizing member is an ADMINISTRATOR of
// the Utah REIA Page. Stored in LINKEDIN_ACCESS_TOKEN (Vercel env). Public repo: never
// hardcode it.
//
// NOTE: this script is STAGED ahead of app approval and has NOT been run against a live
// token. Confirm the exact LinkedIn-Version value and the response field names on the
// approved app's Auth/Version tab before first production use; the non-fatal design
// means mismatches degrade to empty columns rather than a failed run.

const TOKEN = process.env.LINKEDIN_ACCESS_TOKEN;
const ORG_ID = process.env.LINKEDIN_ORG_ID || ''; // numeric org id, e.g. 12345678
const VERSION = process.env.LINKEDIN_API_VERSION || '202605'; // YYYYMM, must be a live version
const BASE = 'https://api.linkedin.com/rest';
const ORG_URN = `urn:li:organization:${ORG_ID}`;

// Social-analytics project (same as sync-youtube / sync-meta). Writes need the SERVICE-ROLE key.
const SOCIAL_URL = process.env.SOCIAL_SUPABASE_URL || 'https://oeraqcuithvmeyljuzbd.supabase.co';
const SOCIAL_KEY = process.env.SOCIAL_SUPABASE_SERVICE_ROLE_KEY
  || process.env.SUPABASE_SOCIAL_SERVICE_ROLE_KEY
  || process.env.SOCIAL_SERVICE_ROLE_KEY
  || process.env.SOCIAL_SUPABASE_KEY
  || '';

const LOOKBACK_DAYS = Number(process.env.LINKEDIN_LOOKBACK_DAYS || 30);
const FULL_DAYS = Number(process.env.LINKEDIN_FULL_DAYS || 365); // LinkedIn time-bound stats reach ~12 months

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const todayISO = () => new Date().toISOString().slice(0, 10);
function startOfDayMs(iso) { return Date.parse(iso + 'T00:00:00Z'); }
function isoDaysAgo(n) { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); }
function msToISO(ms) { return new Date(Number(ms)).toISOString().slice(0, 10); }
function num(v) { return v == null ? null : Number(v); }

function headers() {
  return {
    Authorization: `Bearer ${TOKEN}`,
    'LinkedIn-Version': VERSION,
    'X-Restli-Protocol-Version': '2.0.0',
  };
}

async function fetchRetry(url, options, attempts = 4) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, options);
    if (res.status !== 429 && res.status < 500) return res;
    if (attempt >= attempts) return res;
    await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000) + Math.floor(Math.random() * 250));
  }
}

async function get(path, rawQuery) {
  const url = `${BASE}/${path}?${rawQuery}`;
  const res = await fetchRetry(url, { method: 'GET', headers: headers() });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json && json.message ? `${res.status} ${json.message}` : `${res.status}`;
    const e = new Error(msg); e.status = res.status; throw e;
  }
  return json;
}

// LinkedIn time-bound interval: (timeRange:(start:<ms>,end:<ms>),timeGranularityType:DAY)
function timeIntervals(sinceISO, untilISO) {
  const start = startOfDayMs(sinceISO);
  const end = startOfDayMs(untilISO);
  const raw = `(timeRange:(start:${start},end:${end}),timeGranularityType:DAY)`;
  return encodeURIComponent(raw);
}

const orgParam = () => `organizationalEntity=${encodeURIComponent(ORG_URN)}`;

// Total followers (snapshot). Best-effort; returns a number or null.
async function totalFollowers() {
  try {
    const j = await get(`networkSizes/${encodeURIComponent(ORG_URN)}`, 'q=viewer&edgeType=COMPANY_FOLLOWED_BY_MEMBER');
    return num(j.firstDegreeSize);
  } catch { return null; }
}

// Organization display name (snapshot). Best-effort.
async function orgName() {
  try {
    const j = await get(`organizations/${encodeURIComponent(ORG_ID)}`, 'projection=(id,localizedName)');
    return j.localizedName || null;
  } catch { return null; }
}

// Daily follower gains -> { date: {followers_gained_organic, followers_gained_paid} }
async function followerGains(sinceISO, untilISO) {
  const out = {};
  const j = await get('organizationalEntityFollowerStatistics', `q=organizationalEntity&${orgParam()}&timeIntervals=${timeIntervals(sinceISO, untilISO)}`);
  for (const el of (j.elements || [])) {
    const start = el.timeRange && el.timeRange.start;
    if (start == null) continue;
    const d = msToISO(start);
    const g = el.followerGains || {};
    out[d] = {
      followers_gained_organic: num(g.organicFollowerGain),
      followers_gained_paid: num(g.paidFollowerGain),
    };
  }
  return out;
}

// Daily share stats -> { date: {impressions, clicks, likes, comments, shares, engagement_rate} }
async function shareStats(sinceISO, untilISO) {
  const out = {};
  const j = await get('organizationalEntityShareStatistics', `q=organizationalEntity&${orgParam()}&timeIntervals=${timeIntervals(sinceISO, untilISO)}`);
  for (const el of (j.elements || [])) {
    const start = el.timeRange && el.timeRange.start;
    if (start == null) continue;
    const d = msToISO(start);
    const s = el.totalShareStatistics || {};
    out[d] = {
      impressions: num(s.impressionCount),
      clicks: num(s.clickCount),
      likes: num(s.likeCount),
      comments: num(s.commentCount),
      shares: num(s.shareCount),
      engagement_rate: num(s.engagement),
    };
  }
  return out;
}

async function upsert(rows) {
  if (!rows.length) return 0;
  const res = await fetchRetry(
    `${SOCIAL_URL}/rest/v1/linkedin_org_daily?on_conflict=date,organization_id`,
    {
      method: 'POST',
      headers: {
        apikey: SOCIAL_KEY, Authorization: `Bearer ${SOCIAL_KEY}`,
        'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(rows),
    },
  );
  if (!res.ok) throw new Error(`linkedin_org_daily upsert failed: ${res.status} ${await res.text()}`);
  return rows.length;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!TOKEN) return res.status(500).json({ error: 'linkedin not configured (set LINKEDIN_ACCESS_TOKEN)' });
  if (!ORG_ID) return res.status(500).json({ error: 'linkedin org not configured (set LINKEDIN_ORG_ID)' });
  if (!SOCIAL_URL || !SOCIAL_KEY) {
    return res.status(500).json({ error: 'social supabase not configured (set SOCIAL_SUPABASE_SERVICE_ROLE_KEY)' });
  }

  const full = req.query && req.query.full === '1';
  const days = full ? FULL_DAYS : LOOKBACK_DAYS;
  const sinceISO = isoDaysAgo(days);
  const untilISO = todayISO();

  const out = { ok: true, full, days, dailyWritten: 0, snapWritten: 0, errors: [] };
  const name = await orgName();

  // Daily: merge follower gains + share stats into one row per date, with a consistent column set.
  const byDate = {};
  for (const [label, fn] of [['followerGains', followerGains], ['shareStats', shareStats]]) {
    try {
      const series = await fn(sinceISO, untilISO);
      for (const d in series) {
        const row = byDate[d] || (byDate[d] = {});
        Object.assign(row, series[d]);
      }
    } catch (e) { out.errors.push(`${label}: ${String(e.message || e)}`); }
  }

  const now = new Date().toISOString();
  const COLS = ['followers_gained_organic', 'followers_gained_paid', 'impressions', 'clicks', 'likes', 'comments', 'shares', 'engagement_rate'];
  const dailyRows = Object.keys(byDate).map((d) => {
    const r = { date: d, organization_id: ORG_ID, organization_name: name, updated_at: now };
    for (const c of COLS) r[c] = byDate[d][c] != null ? byDate[d][c] : null;
    return r;
  });
  try { out.dailyWritten = await upsert(dailyRows); } catch (e) { out.errors.push(`daily upsert: ${String(e.message || e)}`); }

  // Snapshot: total followers onto today's row (disjoint columns from the daily upsert).
  try {
    const followers = await totalFollowers();
    out.snapWritten = await upsert([{
      date: todayISO(), organization_id: ORG_ID, organization_name: name, followers, updated_at: now,
    }]);
  } catch (e) { out.errors.push(`snapshot: ${String(e.message || e)}`); }

  if (!out.errors.length) delete out.errors;
  console.log(`[sync-linkedin] ${JSON.stringify(out)}`);
  return res.status(200).json(out);
}
