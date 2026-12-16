// api/snapshot-supabase-inventory.js
//
// Daily Vercel cron that snapshots the TABLE + VIEW names of all three Supabase
// projects into one history table, so a table deleted or added (or added in the
// wrong project) can be spotted. Extends the manual inventory built 2026-12-14.
//
// Writes one new `snapshot_batch` (per run) into `supabase_object_inventory` in the
// SYSTEM DATA project (byultsmaxrrsaypeoapc), where the inventory lives. Reads each
// project's object list over REST from a small `public.v_object_inventory` view
// (PostgREST can't read information_schema directly; see sql/inventory/).
//
// No new secrets: reuses the three service-role keys already in this project's
// Vercel env (Main, System Data, Social) + CRON_SECRET. Public repo -> never hardcode.
//
// Change detection is a view in the System Data project:
//   v_supabase_inventory_changes  -> objects added/removed vs the previous batch.
//   v_supabase_inventory_latest / _counts -> newest batch + per-project tallies.

// Each project: REST base url + its own service-role key. Writes land in System Data.
const PROJECTS = [
  {
    ref: 'kttzxjddtkgsitzehiid',
    label: 'Main (Contact Matching System)',
    url: process.env.SUPABASE_URL || 'https://kttzxjddtkgsitzehiid.supabase.co',
    key: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  },
  {
    ref: 'byultsmaxrrsaypeoapc',
    label: 'System Data',
    url: process.env.SYSTEMDATA_SUPABASE_URL || 'https://byultsmaxrrsaypeoapc.supabase.co',
    key: process.env.SYSTEMDATA_SUPABASE_SERVICE_ROLE_KEY || '',
  },
  {
    ref: 'oeraqcuithvmeyljuzbd',
    label: 'Social Media Analytics',
    url: process.env.SOCIAL_SUPABASE_URL || 'https://oeraqcuithvmeyljuzbd.supabase.co',
    key: process.env.SOCIAL_SUPABASE_SERVICE_ROLE_KEY
      || process.env.SUPABASE_SOCIAL_SERVICE_ROLE_KEY
      || process.env.SOCIAL_SERVICE_ROLE_KEY
      || '',
  },
];

// The inventory table lives in System Data.
const DEST = PROJECTS.find((p) => p.ref === 'byultsmaxrrsaypeoapc');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchRetry(url, options, attempts = 4) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, options);
    if (res.status !== 429 && res.status < 500) return res;
    if (attempt >= attempts) return res;
    await sleep(Math.min(1000 * 2 ** (attempt - 1), 8000) + Math.floor(Math.random() * 250));
  }
}

// Pull one project's public tables + views from its v_object_inventory view.
async function readInventory(project) {
  const res = await fetchRetry(
    `${project.url}/rest/v1/v_object_inventory?select=object_name,object_type,column_count`,
    { headers: { apikey: project.key, Authorization: `Bearer ${project.key}` } },
  );
  if (!res.ok) {
    const body = await res.text();
    // Make the common "view not deployed yet" case obvious and actionable.
    const hint = /v_object_inventory|PGRST205|42P01|does not exist/i.test(body)
      ? ' (apply sql/inventory/v_object_inventory.sql to this project)'
      : '';
    throw new Error(`${project.label}: read failed ${res.status}${hint}`);
  }
  return res.json();
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  if (!DEST || !DEST.url || !DEST.key) {
    return res.status(500).json({ error: 'system data project not configured (set SYSTEMDATA_SUPABASE_SERVICE_ROLE_KEY)' });
  }

  const snapshotBatch = new Date().toISOString();
  const rows = [];
  const perProject = {};
  const errors = [];

  for (const p of PROJECTS) {
    if (!p.key) { errors.push(`${p.label}: missing service-role key`); perProject[p.ref] = null; continue; }
    try {
      const objs = await readInventory(p);
      for (const o of objs) {
        rows.push({
          snapshot_batch: snapshotBatch,
          project_ref: p.ref,
          project_label: p.label,
          object_name: o.object_name,
          object_type: o.object_type,
          column_count: o.column_count,
        });
      }
      perProject[p.ref] = objs.length;
    } catch (e) {
      errors.push(String(e.message || e));
      perProject[p.ref] = null;
    }
  }

  // Don't write a partial/empty batch if every project failed — surface the errors instead.
  if (rows.length === 0) {
    return res.status(502).json({ ok: false, snapshot_batch: snapshotBatch, written: 0, errors });
  }

  const ins = await fetchRetry(`${DEST.url}/rest/v1/supabase_object_inventory`, {
    method: 'POST',
    headers: {
      apikey: DEST.key,
      Authorization: `Bearer ${DEST.key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(rows),
  });
  if (!ins.ok) {
    return res.status(500).json({ ok: false, error: `inventory insert failed: ${ins.status} ${await ins.text()}` });
  }

  const out = { ok: true, snapshot_batch: snapshotBatch, written: rows.length, perProject };
  if (errors.length) out.errors = errors;
  console.log(`[snapshot-supabase-inventory] ${JSON.stringify(out)}`);
  return res.status(200).json(out);
}
