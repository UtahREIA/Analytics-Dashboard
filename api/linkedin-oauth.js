// api/linkedin-oauth.js
//
// ONE-TIME setup endpoint that mints the LinkedIn refresh token the daily
// api/sync-linkedin.js cron needs. This is the redirect URL registered on the
// LinkedIn app (SOP-linkedin-api-access.md, Part C):
//   https://analytics-dashboard-beta-three.vercel.app/api/linkedin-oauth
//
// LinkedIn (unlike Google) has no OAuth "playground", so the authorization-code
// flow has to run against a real registered redirect. This endpoint IS that
// redirect. It has two modes on GET:
//   1. No ?code  -> 302 to LinkedIn's authorization screen. Gated by ?key=<secret>
//      so a random visitor can't start the flow. The gate secret is passed through
//      as the OAuth `state`, and re-checked on the way back (doubles as CSRF guard).
//   2. ?code=... -> exchange the code for tokens and render them ONCE in the
//      browser, with copy-to-LastPass / Vercel-env instructions. David stores
//      LINKEDIN_REFRESH_TOKEN (and LINKEDIN_ACCESS_TOKEN) and the sync takes over.
//
// SECURITY (public repo + public URL):
//   - No secrets are hardcoded; all come from Vercel env vars.
//   - Tokens are rendered to the authorized browser only and are NEVER logged
//     (not to console, not to Vercel logs). The `key` gate + `state` check keep
//     unauthorized callers out.
//   - Set LINKEDIN_OAUTH_SETUP_SECRET to a long random string. After setup is done
//     you can unset it to disable the endpoint entirely.

const CLIENT_ID = process.env.LINKEDIN_CLIENT_ID;
const CLIENT_SECRET = process.env.LINKEDIN_CLIENT_SECRET;
const SETUP_SECRET = process.env.LINKEDIN_OAUTH_SETUP_SECRET;
const REDIRECT_URI = process.env.LINKEDIN_REDIRECT_URI
  || 'https://analytics-dashboard-beta-three.vercel.app/api/linkedin-oauth';

// Scopes applied for in the SOP: Community Management API (org analytics, read)
// + Sign In with OpenID Connect. Read-only reporting; never posts.
const SCOPES = process.env.LINKEDIN_SCOPES
  || 'r_organization_social rw_organization_admin openid profile email';

const AUTH_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function page(title, bodyHtml) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width, initial-scale=1">`
    + `<title>${esc(title)}</title>`
    + `<style>body{font:15px/1.5 system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#111}`
    + `code,pre{background:#f4f4f5;border:1px solid #e4e4e7;border-radius:6px}`
    + `code{padding:2px 6px}pre{padding:12px;overflow:auto;white-space:pre-wrap;word-break:break-all}`
    + `h1{font-size:20px}h2{font-size:16px;margin-top:28px}.k{color:#6b7280}.ok{color:#15803d}.err{color:#b91c1c}`
    + `a.btn{display:inline-block;background:#0a66c2;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none}</style>`
    + `</head><body>${bodyHtml}</body></html>`;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Never let this page be cached (it may render a secret once).
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (!CLIENT_ID || !CLIENT_SECRET || !SETUP_SECRET) {
    return res.status(500).send(page('LinkedIn OAuth — not configured',
      `<h1>Not configured</h1><p class="err">Set <code>LINKEDIN_CLIENT_ID</code>, `
      + `<code>LINKEDIN_CLIENT_SECRET</code>, and <code>LINKEDIN_OAUTH_SETUP_SECRET</code> `
      + `in Vercel env first.</p>`));
  }

  const { code, state, error, error_description, key } = req.query || {};

  // LinkedIn bounced with an error (e.g. user denied).
  if (error) {
    return res.status(400).send(page('LinkedIn OAuth — error',
      `<h1>Authorization failed</h1><p class="err">${esc(error)}: ${esc(error_description || '')}</p>`
      + `<p><a class="btn" href="?key=${encodeURIComponent(SETUP_SECRET)}">Try again</a></p>`));
  }

  // Mode 2: the callback with an authorization code.
  if (code) {
    if (state !== SETUP_SECRET) {
      return res.status(403).send(page('LinkedIn OAuth — bad state',
        `<h1 class="err">State mismatch</h1><p>Start the flow from the gated link, not a stale tab.</p>`));
    }
    try {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: REDIRECT_URI,
        client_id: CLIENT_ID,
        client_secret: CLIENT_SECRET,
      });
      const tr = await fetch(TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      const tok = await tr.json().catch(() => ({}));
      if (!tr.ok || !tok.access_token) {
        // tok may contain an error description but not a token; safe to show the error text.
        return res.status(502).send(page('LinkedIn OAuth — token exchange failed',
          `<h1 class="err">Token exchange failed (${tr.status})</h1>`
          + `<pre>${esc(JSON.stringify({ error: tok.error, error_description: tok.error_description }, null, 2))}</pre>`
          + `<p>Common cause: the redirect URL on the app's Auth tab must match <code>${esc(REDIRECT_URI)}</code> exactly.</p>`));
      }
      const hasRefresh = Boolean(tok.refresh_token);
      const accessDays = tok.expires_in ? Math.round(tok.expires_in / 86400) : '?';
      const refreshDays = tok.refresh_token_expires_in ? Math.round(tok.refresh_token_expires_in / 86400) : null;

      return res.status(200).send(page('LinkedIn OAuth — connected', `
        <h1 class="ok">✓ Connected to LinkedIn</h1>
        <p>Copy these into <strong>Vercel env vars</strong> (project: analytics-dashboard) and <strong>LastPass</strong>.
        This page is shown once and is not logged — if you lose it, just re-run the gated link.</p>

        ${hasRefresh ? `
        <h2><code>LINKEDIN_REFRESH_TOKEN</code> <span class="k">(preferred — renews behind the scenes${refreshDays ? `, ~${refreshDays} days` : ''})</span></h2>
        <pre>${esc(tok.refresh_token)}</pre>` : `
        <h2 class="err">No refresh token returned</h2>
        <p class="k">LinkedIn only issues refresh tokens once the Community Management API is granted and
        the app is approved for them. Until then, use the access token below (valid ~${accessDays} days)
        and re-run this flow before it lapses.</p>`}

        <h2><code>LINKEDIN_ACCESS_TOKEN</code> <span class="k">(fallback — ~${accessDays} days)</span></h2>
        <pre>${esc(tok.access_token)}</pre>

        <h2>Next</h2>
        <ol>
          <li>Set <code>${hasRefresh ? 'LINKEDIN_REFRESH_TOKEN' : 'LINKEDIN_ACCESS_TOKEN'}</code> in Vercel env (Production).</li>
          <li>Set <code>LINKEDIN_ORG_ID</code> (Utah REIA = <code>3763836</code>) if not already.</li>
          <li>Redeploy, then hit <code>/api/sync-linkedin?full=1</code> once (with the cron Authorization header) to backfill.</li>
          <li>Unset <code>LINKEDIN_OAUTH_SETUP_SECRET</code> to disable this setup page.</li>
        </ol>`));
    } catch (e) {
      return res.status(500).send(page('LinkedIn OAuth — error',
        `<h1 class="err">Unexpected error</h1><pre>${esc(String(e && e.message || e))}</pre>`));
    }
  }

  // Mode 1: start the flow. Require the gate secret.
  if (key !== SETUP_SECRET) {
    return res.status(403).send(page('LinkedIn OAuth',
      `<h1>Setup link required</h1><p class="k">Append <code>?key=&lt;LINKEDIN_OAUTH_SETUP_SECRET&gt;</code> to start.</p>`));
  }
  const authUrl = `${AUTH_URL}?` + new URLSearchParams({
    response_type: 'code',
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    state: SETUP_SECRET,
    scope: SCOPES,
  }).toString();
  return res.status(200).send(page('LinkedIn OAuth — start', `
    <h1>Connect Utah REIA LinkedIn</h1>
    <p>Sign in as the account that admins the <strong>Utah Real Estate Investors Association</strong> Page,
    then click Allow. Read-only reporting; nothing is posted.</p>
    <p>Scopes: <code>${esc(SCOPES)}</code></p>
    <p><a class="btn" href="${esc(authUrl)}">Authorize with LinkedIn →</a></p>`));
}
