# SOP — Updating Schema (JSON-LD) on Web Pages

**For:** Utah REIA technical collaborators (David + marketing/web)
**Why:** structured data (JSON-LD) is how Google and AI answer-engines understand our pages — it drives rich results and GEO/AEO visibility. We already *detect* schema gaps in the SEO audit; this is the repeatable process to *fix* them. Pages live in GoHighLevel (website + funnel pages), so updates happen in GHL, not the repo.

---

## Tools this process uses

- **`utah-reia-seo-audit` skill** → writes `seo_audit_runs` + `seo_audit_findings` (Main project). Schema is one of its checks; findings carry `page_url`, `check_id`, `severity`, `current_value`, `expected`, `detail`.
- **`schema-markup` skill** → generates correct JSON-LD for a page type.
- **GHL** → where the JSON-LD is pasted (page/site Custom Code → Head).
- **Google Rich Results Test** → confirms the markup is valid and detected.

---

## Step 1 — Find the gaps (audit)

1. Run the `utah-reia-seo-audit` skill (it crawls every web + funnel page and writes to Supabase).
2. Pull the schema findings:
   ```sql
   select page_url, check_id, severity, current_value, expected, detail
   from seo_audit_findings
   where scan_date = (select max(scan_date) from seo_audit_findings)
     and (check_id ilike '%schema%' or detail ilike '%schema%' or detail ilike '%JSON-LD%')
   order by severity, page_url;
   ```
3. Work highest-severity first. A page can be: **missing** schema, has **invalid** schema, or has the **wrong type** for what the page is.

---

## Step 2 — Pick the right schema type per page

Match the schema to what the page actually is:

| Page | Schema type(s) |
|---|---|
| Home / about / any page | `Organization` (name, logo, URL, sameAs socials) — usually site-wide |
| Local presence | `LocalBusiness` / `RealEstateAgent` (address, area served, hours) |
| Event / meeting pages | `Event` (name, start/end, location, offers) |
| Blog posts / articles | `Article` / `BlogPosting` (headline, author, datePublished) |
| Calculator / tool pages | `WebApplication` or `SoftwareApplication` |
| FAQ sections | `FAQPage` (question/answer pairs) |

> Use **one** `Organization` block site-wide (in the global header), then **page-specific** types per page. Don't duplicate Organization on every page.

---

## Step 3 — Generate the JSON-LD

Use the `schema-markup` skill to produce the block for the chosen type. Requirements:

- Valid JSON-LD inside `<script type="application/ld+json"> … </script>`.
- Real values only — correct URL, logo URL, address, socials. No placeholders.
- No secrets (public pages, public repo rules still apply).

---

## Step 4 — Apply it in GHL

- **Site-wide (Organization):** GHL → Sites → (funnel/website) → Settings → **Tracking Code → Head**. Paste once; it applies to all pages in that funnel/site.
- **Per page:** open the page in the builder → page **Settings → Custom Code / Head Tracking Code** → paste that page's block.
- Save and **publish** the page.

> Reminder (known gotcha): live calculator/listing pages are GHL funnel pages, not files in this repo — so schema edits are made in GHL, and there's nothing to commit for them.

---

## Step 5 — Verify

1. Open the live page in **Google Rich Results Test** (search.google.com/test/rich-results) → confirm the type is detected with **no errors**.
2. Re-run the `utah-reia-seo-audit` skill.
3. Confirm the finding is gone:
   ```sql
   select page_url, check_id, severity
   from seo_audit_findings
   where scan_date = (select max(scan_date) from seo_audit_findings)
     and page_url = '<the page>'
     and (check_id ilike '%schema%' or detail ilike '%schema%');
   ```
   No rows = resolved.

---

## Step 6 — Cadence

- Run the full audit **monthly** (alongside the existing GHL content audit), and after any new page launches.
- Because the audit writes to Supabase each run, you can diff `seo_audit_runs` over time to confirm schema coverage is trending up, not regressing.

---

## Quick checklist (per page)

- [ ] Appears in latest schema findings
- [ ] Correct schema type chosen for the page
- [ ] JSON-LD generated with real values, no placeholders/secrets
- [ ] Pasted into GHL Head (site-wide for Organization, per-page otherwise) and published
- [ ] Rich Results Test: detected, no errors
- [ ] Re-audit shows the finding cleared
