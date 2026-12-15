// api/sync-linkedin.js
//
// Daily Vercel cron that PULLS first-party LinkedIn Company Page stats from the
// LinkedIn Community Management API (read-only) and upserts one row per
// (date, org_id) into `linkedin_org_daily` in the SOCIAL-analytics Supabase
// project (alongside youtube_channel_daily and meta_account_daily). Replaces the
// inaccurate Metricool feed for LinkedIn.
//
// Two kinds of data, mirroring sync-youtube / sync-meta:
//   1. SNAPSHOT (current total) -> onto today's row only:
//        followers  via GET /rest/networkSizes/{orgUrn}?edgeType=CompanyFollowedByMember
//                   -> firstDegreeSize
//   2. DAILY MOVEMENT (per calendar day), from the time-bounded statistics finders,
//      each fetched independently and NON-FATAL (one that a LinkedIn-Version has
//      renamed/dropped is skipped and reported in `statErrors`, never failing the run):
//        - organizationalEntityFollowerStatistics -> followerGains (organic/paid)
//        - organizationPageStatistics             -> allPageViews (page/unique views)
//        - organizationalEntityShareStatistics     -> impressions, clicks, likes,
//                                                     comments, shares, engagement
//
// Auth: an OAuth token for the Page-admin account with the Community Management
// scopes. Preferred: LINKEDIN_REFRESH_TOKEN (swapped for a short-lived access token
// each run, same self-renewing pattern as sync-youtube). Fallback: a directly
// stored LINKEDIN_ACCESS_TOKEN (LinkedIn access tokens last ~60 days). Mint either
// with api/linkedin-oauth.js. Secrets come from Vercel env; public repo -> never hardcode.
//
// Snapshot and daily are upserted in SEPARATE requests with DISJOINT column sets so
// each merge only updates its own columns and never nulls the other's.

const CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;
const REFRESH_TOKEN = process.env.LINKEDIN_REFRESH_TOKEN;   // preferred, self-renewing
const ACCESS_TOKEN = process.env.LINKEDIN_ACCESS_TOKEN;     // ~60-day fallback
const ORG_ID = process.env.LINKEDIN_ORG_ID || '3763836';   // Utah REIA Company Page
// LinkedIn versions the REST API by YYYYMM. Keep this current (bump the default as
// LinkedIn sunsets old versions); override with env without a redeploy of logic.
const API_VERSION = process.env.LINKEDIN_API_VERSION || '202411';

// SOCIAL-analytics project (same as sync-youtube/sync-meta). Writes need the
// SERVICE-ROLE key; anon/publishable keys can't write through RLS -> fail loudly.
const SOCIAL_URL = process.env.SOCIAL_SUPABASE_URL || 'https://oeraqcuithvmeyljuzbd.supabase.co';
const SOCIAL_KEY = process.env.SOCIAL_SUPABASE_SERVICE_ROLE_KEY
  || process.env.SUPABASE_SOCIAL_SERVICE_ROLE_KEY
  || process.env.SOCIAL_SERVICE_ROLE_KEY
  || process.env.SOCIAL_SUPABASE_KEY
  || '';

const LOOKBACK_DAYS = Number(process.env.LINKEDIN_LOOKBACK_DAYS || 30);
const FULL_DAYS = Number(process.env.LINKEDIN_FULL_DAYS || 400);

const REST = 'https://api.linkedin.com/rest';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const ORG_URN = `urn:li:organization:${ORG_ID}`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const todayISO = () => new Date().toISOString().slice(0, 10);
function isoDaysAgo(n) { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); }
// Midnight-UTC epoch ms for an ISO date (LinkedIn time ranges are epoch-ms).
function msAtUTCMidnight(iso) { return Date.parse(iso + 'T00:00:00Z'); }
// ISO date for an epoch-ms bucket start.
function isoFromMs(ms) { return new Date(Number(ms)).toISOString().slice(0, 10); }
function num(v) { return v == null ? null : Number(v); }

async function fetchRetry(url, options, attempts = 4) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, options);
    if (res.status !== 429 && res.status < 500) return res;
    if (attempt >= attempts) return res;
    await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000) + Math.floor(Math.random() * 250));
  }
}

// Preferred: swap refresh token for a short-lived access token. Fallback: use a
// directly-stored access token. Throws if neither is usable.
async function getAccessToken() {
  if (REFRESH_TOKEN) {
    if (!CLIENT_ID || !CLIENT_SECRET) throw new Error('LINKEDIN_REFRESH_TOKEN set but CLIENT_ID/SECRET missing');
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: REFRESH_TOKEN,
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
    });
    const res = await fetchRetry(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.access_token) {
      throw new Error(`refresh_token exchange failed: ${res.status} ${json.error || ''} ${json.error_description || ''}`.trim());
    }
    return json.access_token;
  }
  if (ACCESS_TOKEN) return ACCESS_TOKEN;
  throw new Error('no LinkedIn token (set LINKEDIN_REFRESH_TOKEN or LINKEDIN_ACCESS_TOKEN)');
}

// LinkedIn REST GET. `rawQuery` is appended verbatim (rest.li uses parens/colons
// that must NOT be percent-encoded), so callers build it carefully.
async function liGet(accessToken, path, rawQuery) {
  const url = `${REST}/${path}${rawQuery ? `?${rawQuery}` : ''}`;
  const res = await fetchRetry(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'LinkedIn-Version': API_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json && json.message ? json.message : `HTTP ${res.status}`;
    const e = new Error(`${res.status} ${msg}`); e.status = res.status; throw e;
  }
  return json;
}

// A rest.li time-interval clause (daily buckets) over [sinceISO, untilISO).
function timeIntervals(sinceISO, untilISO) {
  const start = msAtUTCMidnight(sinceISO);
  const end = msAtUTCMidnight(untilISO);
  return `timeIntervals=(timeRange:(start:${start},end:${end}),timeGranularityType:DAY)`;
}

// Snapshot: current total followers. Non-time-bound; always attempted first.
async function getFollowerCount(accessToken) {
  const j = await liGet(accessToken, `networkSizes/${encodeURIComponent(ORG_URN)}`, 'edgeType=CompanyFollowedByMember');
  return num(j.firstDegreeSize);
}

// Daily follower gains -> { [date]: {organic, paid} }.
async function getFollowerGains(accessToken, sinceISO, untilISO) {
  const q = `q=organizationalEntity&organizationalEntity=${encodeURIComponent(ORG_URN)}&${timeIntervals(sinceISO, untilISO)}`;
  const j = await liGet(accessToken, 'organizationalEntityFollowerStatistics', q);
  const out = {};
  for (const el of (j.elements || [])) {
    const startMs = el.timeRange && el.timeRange.start;
    if (startMs == null) continue; // skip the lifetime/segmented element (no timeRange)
    const g = el.followerGains || {};
    out[isoFromMs(startMs)] = { organic: num(g.organicFollowerGain), paid: num(g.paidFollowerGain) };
  }
  return out;
}

// Daily page views -> { [date]: {page_views, unique_page_views} }.
async function getPageViews(accessToken, sinceISO, untilISO) {
  const q = `q=organization&organization=${encodeURIComponent(ORG_URN)}&${timeIntervals(sinceISO, untilISO)}`;
  const j = await liGet(accessToken, 'organizationPageStatistics', q);
  const out = {};
  for (const el of (j.elements || [])) {
    const startMs = el.timeRange && el.timeRange.start;
    if (startMs == null) continue;
    const all = el.totalPageStatistics && el.totalPageStatistics.views && el.totalPageStatistics.views.allPageViews;
    out[isoFromMs(startMs)] = {
      page_views: all ? num(all.pageViews) : null,
      unique_page_views: all ? num(all.uniquePageViews) : null,
    };
  }
  return out;
}

// Daily share/post statistics -> { [date]: {impressions, clicks, likes, comments, shares, engagement} }.
async function getShareStats(accessToken, sinceISO, untilISO) {
  const q = `q=organizationalEntity&organizationalEntity=${encodeURIComponent(ORG_URN)}&${timeIntervals(sinceISO, untilISO)}`;
  const j = await liGet(accessToken, 'organizationalEntityShareStatistics', q);
  const out = {};
  for (const el of (j.elements || [])) {
    const startMs = el.timeRange && el.timeRange.start;
    if (startMs == null) continue;
    const s = el.totalShareStatistics || {};
    out[isoFromMs(startMs)] = {
      impressions: num(s.impressionCount),
      clicks: num(s.clickCount),
      likes: num(s.likeCount),
      comments: num(s.commentCount),
      shares: num(s.shareCount),
      engagement: num(s.engagement),
    };
  }
  return out;
}

// Upsert on (date, org_id). Both the merge-duplicates header and ?on_conflict are
// required (house rule). Each call carries only its own columns, so merging never
// nulls columns written by the other call.
async function upsert(rows) {
  if (!rows.length) return 0;
  const res = await fetchRetry(
    `${SOCIAL_URL}/rest/v1/linkedin_org_daily?on_conflict=date,org_id`,
    {
      method: 'POST',
      headers: {
        apikey: SOCIAL_KEY,
        Authorization: `Bearer ${SOCIAL_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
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
  if (!REFRESH_TOKEN && !ACCESS_TOKEN) {
    return res.status(500).json({ error: 'linkedin not configured (set LINKEDIN_REFRESH_TOKEN or LINKEDIN_ACCESS_TOKEN)' });
  }
  if (!SOCIAL_URL || !SOCIAL_KEY) {
    return res.status(500).json({ error: 'social supabase not configured (set SOCIAL_SUPABASE_SERVICE_ROLE_KEY)' });
  }

  const full = req.query?.full === '1';
  const days = full ? FULL_DAYS : LOOKBACK_DAYS;
  const sinceISO = isoDaysAgo(days);
  const untilISO = todayISO();
  const now = new Date().toISOString();

  const out = { ok: true, full, days, org_id: ORG_ID, snapWritten: 0, dailyWritten: 0, statErrors: [] };
  try {
    const accessToken = await getAccessToken();

    // Snapshot: current follower total onto today's row. Let a failure here fail the
    // run (it signals a bad token / missing scope, which breaks everything below).
    const followers = await getFollowerCount(accessToken);
    out.snapWritten = await upsert([{
      date: untilISO, org_id: ORG_ID, followers, updated_at: now,
    }]);

    // Daily movement: three independent finders, each best-effort. Merge by date.
    const byDate = {};
    const merge = (map, keys) => {
      for (const d in map) {
        const row = byDate[d] || (byDate[d] = {});
        for (const k of keys) if (map[d][k] != null) row[k] = map[d][k];
      }
    };

    try {
      const g = await getFollowerGains(accessToken, sinceISO, untilISO);
      for (const d in g) {
        const row = byDate[d] || (byDate[d] = {});
        if (g[d].organic != null) row.follower_gains_organic = g[d].organic;
        if (g[d].paid != null) row.follower_gains_paid = g[d].paid;
      }
    } catch (e) { out.statErrors.push(`followerStatistics: ${String(e.message || e)}`); }

    try {
      merge(await getPageViews(accessToken, sinceISO, untilISO), ['page_views', 'unique_page_views']);
    } catch (e) { out.statErrors.push(`pageStatistics: ${String(e.message || e)}`); }

    try {
      merge(await getShareStats(accessToken, sinceISO, untilISO),
        ['impressions', 'clicks', 'likes', 'comments', 'shares', 'engagement']);
    } catch (e) { out.statErrors.push(`shareStatistics: ${String(e.message || e)}`); }

    const dailyRows = Object.keys(byDate).map((d) => ({
      date: d, org_id: ORG_ID, updated_at: now, ...byDate[d],
    }));
    out.dailyWritten = await upsert(dailyRows);

    if (!out.statErrors.length) delete out.statErrors;
    console.log(`[sync-linkedin] ${JSON.stringify(out)}`);
    return res.status(200).json(out);
  } catch (err) {
    console.error(`[sync-linkedin] error ${String(err)}`);
    return res.status(500).json({ ok: false, error: String(err && err.message || err) });
  }
}
