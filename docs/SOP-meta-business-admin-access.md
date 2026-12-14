# SOP — Promote David to Full-Control Admin of Utah REIA's Meta Business Portfolio

**For:** Chris
**Requested by:** David (Analytics Dashboard project)
**Time needed:** ~5 minutes, one time
**Goal:** Give David **Full control of Utah REIA's Meta Business portfolio** (business-level admin), not just admin on the Facebook Page. This lets David create the developer app, system user, and reporting token the analytics dashboard needs — without routing every step through you or Kingsley.

---

## The difference (why "Page admin" isn't enough)

There are two separate levels in Meta, and they're easy to confuse:

| Level | What it is | What David has now | What David needs |
|---|---|---|---|
| **Page role** ("admin in the profile") | Admin of the **Facebook Page** itself — can post, reply, see Page insights | ✅ Yes | — |
| **Business portfolio role** (business admin) | **Full control of the whole Business portfolio** — can manage apps, system users, asset permissions, and tokens | ❌ No | ✅ This is the ask |

Generating the dashboard's API token (apps, system users, asset assignment) is a **Business portfolio** action. Being a Page admin doesn't grant it — that's why it's currently blocked. This SOP fixes that at the portfolio level.

---

## Before you start (checklist)

- [ ] You have **Full control** of the Utah REIA **Meta Business portfolio** (Business Manager). If you're the person who originally set it up, you do.
- [ ] You know the **email address on David's personal Facebook account** — the one he logs into Facebook with. Ask David for it; it may differ from his work email. _(Meta invites the person by the email tied to their Facebook login.)_
- [ ] Use your **normal internet connection** — don't flip a VPN on/off mid-session (that trips Meta's security checks).

> If a "confirm it's you" security prompt appears, just approve it. That's routine.

---

## Part A — Add David to the Business portfolio with Full control

1. Go to **[business.facebook.com](https://business.facebook.com)** → click the **gear icon (Business Settings)**.
2. Confirm the **Utah REIA** portfolio is selected (top-left business switcher).
3. Left menu: **Users → People**.
4. Click **Add** (or **Invite People**).
5. Enter **David's Facebook login email** (from the checklist above) → **Next**.
6. On the access screen, choose **Full control**.
   - It's the toggle/option labeled **"Full control — Manage everything in the business portfolio, including admin settings, people, accounts, and tools."**
   - Do **not** pick "Partial access / Employee" — that's the limited level that leaves David stuck where he is now.
7. Click **Next** to go to asset assignment (Part B), or **Invite** if your version assigns assets automatically.

---

## Part B — Give David Full control of the assets

On the asset step (or afterward, via **Users → People → David → Assign assets**):

1. **Pages** → select **Utah Real Estate Investors Association** → turn on **Full control** → Save.
2. **Instagram accounts** → select **@utah.reia** → turn on **Full control** → Save.
3. **Apps** → if a `Utah REIA Analytics` app already exists, select it → turn on **Full control** → Save. _(If it doesn't exist yet, David will create it once he's a Full-control admin — skip this line.)_
4. Click **Invite** / **Save Changes**.

---

## Part C — David accepts the invite

- David gets an email from Meta: **"You've been invited to [Utah REIA]."**
- He clicks **Accept**, signs into his Facebook account, and he's in.
- Tell David once you've sent it so he can watch for the email (check spam too).

---

## What this does and doesn't change

- ✅ David can now manage apps, system users, and tokens for Utah REIA's own Facebook + Instagram reporting.
- ✅ You stay the portfolio owner — Full control admins are peers, not a replacement for the owner. You can remove David's access any time under **Users → People**.
- ❌ It does **not** change billing, ad accounts, or anything about how the Page looks or posts publicly.
- ❌ It's not public — nobody outside the Business portfolio sees this.

> **Note:** Full control is intentionally broad because Meta ties token creation to it. If you'd rather keep it tighter, the alternative is to leave David as-is and have whoever already has Full control (you or Kingsley) run the token SOP instead — see `SOP-meta-access-token.md`. The trade-off is David stays dependent on that person for every future token or app change.

---

## Reference — the assets this covers

| Asset | Name | ID |
|---|---|---|
| Facebook Page | Utah Real Estate Investors Association | `186123311580369` |
| Instagram (Business) | @utah.reia | `17841444000419929` |

Questions about any step → reach David.
