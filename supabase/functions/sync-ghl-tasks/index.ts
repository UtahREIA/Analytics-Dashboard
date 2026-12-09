import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2';

// sync-ghl-tasks
// Pulls OPEN (incomplete) tasks location-wide from GHL via
//   POST /locations/{locationId}/tasks/search   (the endpoint the July 2026 test missed;
//   the per-contact /contacts/{id}/tasks endpoint cannot do location-wide or by assignee).
// Stores the current open set in public.ghl_tasks (snapshot: upsert what's open, then
// delete rows not seen this run = tasks since completed/removed). Read-only vs GHL.
// Reuses GHL_API_KEY_CALL_LOGS (that private integration needs the Tasks/View scope).
//
// Pagination: this endpoint uses a searchAfter CURSOR (each task carries one); pass the
// last task's searchAfter back as body.searchAfter for the next page. (skip is ignored.)
//
// ?probe=1 -> POST first page only, return the raw response + keys (no writes).

const GHL_KEY = Deno.env.get('GHL_API_KEY_CALL_LOGS') ?? '';
const LOCATION_ID = 'DNirEjy0ejVwbHsaBYrn';
const BASE = 'https://services.leadconnectorhq.com';
const VERSION = '2021-07-28';
const PAGE = 100;
const MAX_PAGES = 100;
const TIME_BUDGET_MS = 100_000;

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function searchTasks(cursor: unknown, completed: boolean | null): Promise<any> {
  const body: Record<string, unknown> = { limit: PAGE };
  if (completed !== null) body.completed = completed;
  if (cursor != null) body.searchAfter = cursor;
  for (let attempt = 0; attempt < 5; attempt++) {
    const r = await fetch(`${BASE}/locations/${LOCATION_ID}/tasks/search`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${GHL_KEY}`,
        Version: VERSION,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    if (r.status === 429 || r.status >= 500) { await sleep(1500 * (attempt + 1)); continue; }
    const text = await r.text();
    if (!r.ok) throw new Error(`GHL ${r.status} on tasks/search: ${text.slice(0, 400)}`);
    return JSON.parse(text);
  }
  throw new Error('GHL retries exhausted on tasks/search');
}

function toIso(v: any): string | null {
  if (v == null) return null;
  if (typeof v === 'number') return new Date(v).toISOString();
  const s = String(v);
  if (/^\d+$/.test(s) && s.length >= 10) return new Date(Number(s)).toISOString();
  const d = Date.parse(s);
  return Number.isNaN(d) ? null : new Date(d).toISOString();
}

function mapRow(t: any, runTs: string) {
  return {
    ghl_task_id: t._id ?? t.id ?? t.taskId,
    title: t.title ?? t.name ?? null,
    body: t.body ?? t.description ?? null,
    due_date: toIso(t.dueDate ?? t.due_date ?? t.dueAt),
    completed: typeof t.completed === 'boolean' ? t.completed : (t.status === 'completed' || t.statusGroup === 'completed'),
    assigned_to: t.assignedTo ?? t.assigned_to ?? t.userId ?? null,
    contact_id: t.contactId ?? t.contact_id ?? null,
    date_added: toIso(t.dateAdded ?? t.createdAt ?? t.date_added),
    date_updated: toIso(t.dateUpdated ?? t.updatedAt ?? t.date_updated),
    last_synced_at: runTs,
  };
}

function pickTasks(d: any): any[] {
  return d?.tasks ?? d?.data ?? d?.results ?? (Array.isArray(d) ? d : []);
}

Deno.serve(async (req) => {
  const started = Date.now();
  const url = new URL(req.url);
  const probe = url.searchParams.get('probe') === '1';
  if (!GHL_KEY) return Response.json({ error: 'GHL_API_KEY_CALL_LOGS not set' }, { status: 500 });

  try {
    if (probe) {
      const d = await searchTasks(null, false);
      const tasks = pickTasks(d);
      return Response.json({
        probe: true,
        response_keys: Object.keys(d ?? {}),
        task_count_first_page: tasks.length,
        first_task_keys: tasks[0] ? Object.keys(tasks[0]) : [],
        last_task_searchAfter: tasks.length ? tasks[tasks.length - 1].searchAfter ?? null : null,
        first_task_mapped: tasks[0] ? mapRow(tasks[0], new Date().toISOString()) : null,
      });
    }

    const runTs = new Date().toISOString();
    const rows = new Map<string, any>();
    let pages = 0;
    let cursor: unknown = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      const d = await searchTasks(cursor, false);
      const tasks = pickTasks(d);
      pages++;
      for (const t of tasks) { const row = mapRow(t, runTs); if (row.ghl_task_id) rows.set(row.ghl_task_id, row); }
      if (tasks.length < PAGE) break;
      const next = tasks[tasks.length - 1]?.searchAfter;
      if (next == null) break;
      cursor = next;
    }

    const list = [...rows.values()];
    let upserted = 0;
    for (let i = 0; i < list.length; i += 500) {
      const chunk = list.slice(i, i + 500);
      const { error } = await sb.from('ghl_tasks').upsert(chunk, { onConflict: 'ghl_task_id' });
      if (error) throw new Error('upsert: ' + error.message);
      upserted += chunk.length;
    }

    // Snapshot cleanup: anything not re-seen this run is no longer an open task.
    const { error: delErr, count } = await sb
      .from('ghl_tasks')
      .delete({ count: 'exact' })
      .lt('last_synced_at', runTs);
    if (delErr) throw new Error('cleanup: ' + delErr.message);

    return Response.json({
      ok: true,
      pages,
      open_tasks: list.length,
      upserted,
      removed_stale: count ?? 0,
      seconds: Math.round((Date.now() - started) / 1000),
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e) }, { status: 500 });
  }
});
