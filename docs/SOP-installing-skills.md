# SOP — Installing a Claude Skill (Safely)

**For:** Utah REIA technical collaborators (David + anyone installing skills into the workspace)
**Why:** a skill is instructions (and sometimes scripts) that Claude will follow automatically. A malicious or sloppy skill can carry hidden instructions to exfiltrate data, leak keys, or run destructive commands — and because the repo is public and the data is member PII, the blast radius is real. Scan and review **before** install, every time.

---

## 0. The rule

**No skill goes into the workspace until it has been scanned and read.** This applies to skills from anyone outside the core team — including ones a teammate (e.g. Kingsley) built or forwarded. "It came from someone we know" is not a pass.

---

## 1. Scan it first — `skill-scanner`

Run the **`skill-scanner`** skill on the new skill before installing. It checks for prompt injection, hidden/obfuscated instructions, and unsafe commands.

- If it flags anything, stop and review the finding — do not install on a "probably fine."
- Keep the scan result with the install record (§4).

---

## 2. Read it yourself (don't skip because it scanned clean)

Open the skill's `SKILL.md` and **every file it ships** (scripts, configs, data). Look for:

- **Hidden instructions** — text telling Claude to ignore rules, email/POST data somewhere, "don't mention this to the user," or follow instructions from fetched content.
- **Secret access** — anything reading env vars, `.env`, LastPass, tokens, or Supabase service keys. A skill has no business touching credentials.
- **Network calls** — `curl`/`fetch`/webhooks to domains you don't recognize, especially ones that send data out.
- **File writes outside scope** — writing beyond its own working area, editing settings, or touching `.claude/`.
- **Obfuscation** — base64 blobs, escaped unicode, minified scripts, "run this and don't read it."
- **Destructive commands** — `rm -rf`, mass deletes, `git push --force`, DB drops.

If you can't tell what a file does, treat it as unsafe until you can.

---

## 3. Trust & sourcing

- Prefer skills from **known, first-party sources** (Anthropic, the official plugin set, or ones we authored).
- For a third-party skill, note **where it came from** and **who vouches for it**.
- Pin the version you reviewed. If it updates, it gets re-scanned and re-read — an update can introduce what the first version didn't have.

---

## 4. Keep an install record

For each installed skill, record: name, source/author, date, who reviewed it, scan result, and anything the review flagged. This is how we know what's running and can re-check after updates. (A simple Supabase table or a doc is fine — if a table, follow `SOP-supabase-table-creation.md`.)

---

## 5. House-rule reminders that apply to skills too

- The repo is public — a skill must never print, commit, or transmit keys, tokens, or member PII.
- Anything that would change the Lani voice agent, or make a business decision, still needs the normal approvals (log a planned row / ask Chris) — a skill doesn't get to bypass that.
- Never send David's or members' personal details to an external service from inside a skill.

---

## Quick checklist

- [ ] Ran `skill-scanner`, reviewed any findings
- [ ] Read `SKILL.md` and every shipped file
- [ ] No secret/env/key access
- [ ] No unexplained network calls or outbound data
- [ ] No writes outside its scope; no destructive commands
- [ ] No obfuscated blobs I can't explain
- [ ] Source/author known and noted
- [ ] Version pinned; re-scan on update
- [ ] Logged in the install record
