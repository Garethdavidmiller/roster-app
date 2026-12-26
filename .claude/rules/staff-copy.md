---
paths:
  - "*.html"
  - "*-words.js"
  - "*-tips.js"
  - "*-render.js"
  - "*-notices.js"
  - "paycalc-lightboxes.js"
  - "test/paycalc-copy-parity.test.mjs"
  - "functions/push-notices.js"
  - "functions/documents.js"
  - "functions/pay-reminder.js"
  - "functions/reset-request-rules.js"
  - "functions/error-log-notice.js"
  - "functions/auth-endpoints.js"
---
# Staff-facing words that teach — the owner's standard

It binds every surface a colleague reads.
CLAUDE.md keeps a summary ("Plain English that TEACHES") and the canonical terms on one line; this file
is the ONE home of the wording conventions and their reasons (the last section).

**A NOTICE IS LOOKED AT BEFORE IT SHIPS (owner, 20 Dec 2026).** A change to a notice card's words or layout runs
`npm run notice:photos` and does not merge until its picture (`e2e/notice-photos/`) is looked at and sent to the owner.
Tests check what a notice says, not how it reads: one passed them all and went live messy. Look for bold only on what
the reader must do or find, a title that does not repeat the body, a menu route kept whole (`.nav-path`), nothing left
alone on a line, and "fits on the screen".

**Plain English that TEACHES — write for the colleague who has never heard the term** (owner, 3 Sep 2026).
Many colleagues do not know what HPP is, how back pay works, or how to use a FIP card or coupon. The
app's job is to let them use and discover these things without asking anyone — and without being
overwhelmed. "For dummies" is the standard, not an insult. The rules:
- **Audience first.** Every staff-facing surface must work for someone who does not yet know the
  word. Expand a term on first sight within a surface (HPP → "Holiday Pay Premium"); never assume
  the abbreviation is understood because it is on the payslip.
- **Educate in place, at the point of use.** The guides are for depth; the row, card header or `?`
  panel is where the learning happens. The pattern that works is already in the app: *name → one
  sentence on what it is → where you see it in the real world* — "Extra pay each January …
  look for the green note on that payslip"; "Shows as 'RDW Sun 1.5' on your payslip".
- **A folded section says its name, its state AND what it is for** (owner, 22 Dec 2026: "Folded sections
  shouldn't hide their descriptions"; SATIN_DESIGN_LANGUAGE.md §6.2). Only its `?` waits for it to open. Hiding the
  line makes a tidier list that teaches nobody, and two of Pay's lines are how a colleague learns what they are OWED. This
  nearly went wrong once: DECISIONS.md → "More pay tools" … DECLINED, and `.claude/rules/paycalc.md` → invariant 16.
- **Discovery must not depend on data the member has not supplied yet.** A contextual prompt gated
  on a stored figure reaches only people who already know. Before relying on one, check the
  "new member, nothing entered" cohort still has a route — that cohort is who the education is for.
- **Not overwhelming means fewer DECISIONS at once, not fewer words or pixels.** Simplify by
  reducing what the reader must decide, and by sequencing; never by removing the explanation. Page
  height is not a UX metric. The question is where staff spend effort for little value.
- **Educational is not chatty.** The calm tone below still applies; one idea per line.
- **Test it on the reader, not the owner.** The check for a new surface is a colleague who does not
  know the term using it from the app alone. And score two things separately, because they are not
  the same: **usability** (can somebody who understands the subject work the screen?) and
  **learnability** (can somebody who does not yet understand it learn enough here to act correctly?).
  A colleague can be a fluent phone user and still have no idea how a FIP coupon works.

**The four things a surface owes a member, in order.** This is not an imported UX model — it is the
app's own best pattern, named. Every Hours row already does all four:
**Discover** it exists (*"Rest Day Working"*) → **Understand** it in one sentence (*"Came in on a
rest day as extra work — a Saturday off included"*) → **Act** (*"Shows as 'RDW 1.25' on your
payslip"*) → **Deep dive** on demand (the card body, the `?` panel, the guide).
**Progressive disclosure may hide the fourth. It may never hide the first.** That single line is what
separates good hiding (*"Holiday Pay Premium — extra pay each January"* with the
calculation fields collapsed beneath it) from bad (*"More pay tools ▾"*, where the member cannot know
a premium is in there).

**One question decides any hiding proposal: *what knowledge disappears if this is hidden?*** If the
answer is "none, it is depth" — hide it. If a member could stop knowing the thing exists, do not.

**Searchability is not discoverability.** The cross-guide search is genuinely good and does not solve
this: a member who has never heard of an International Coupon cannot search for one, and a member who
does not know they receive a Holiday Pay Premium cannot search "HPP". Orientation, headings and
signposting come first; search serves the member who already knows what they are looking for. Do not
answer a discovery gap with "it is findable".

**Challenge both extremes.** *"This is too complicated, hide it"* and *"the information is technically
present somewhere, so discovery is solved"* are the same failure from opposite ends. Neither is good enough, because there is frequently **nobody to ask**: a
colleague on a late turn wondering about January's payslip has no manager, no colleague and no
helpdesk at 22:00. The app is the source. See ROADMAP.md → "Plain-English education pass".

---

## The wording conventions, with their reasons

Applies to **all user-visible copy** (cards, hints, tips, lightboxes, error banners, notifications) — not to code identifiers, data values, or comments.

**"the admin" vs "your manager" — who a staff member is told to contact:**
- **App / account matters → "the admin".** Anything about the app itself or a staff member's account: password reset, who can read a saved work email, a technical failure (roster won't display, a Huddle link is broken, data won't load).
- **Work / operational matters → "your manager".** Anything about the roster as work: annual leave, shift changes, general rota queries.
- In doubt, ask: *"is this a broken-app problem or a work problem?"*
- **Recording is not asking.** The app records leave already agreed and an absence already reported; it does neither. Say so where
  it is met: "once it’s agreed", "Tell the absence line or your manager first". Being unwell, domestic and emergency leave go to the
  absence line; a hospital appointment is granted by a manager (owner, 26 Dec 2026).
- Note on data access: only the **owner of it and the admins** (two since v31.00) can read a `staffContact` work email (Firestore rules) — a manager cannot — so "only you and the admins can see this email" is the correct phrasing.

**KEEP THE RAILWAY WORD, AND EXPLAIN IT BESIDE IT; NEVER DROP A FACT TO SHORTEN** (owner, 26 Dec 2026). The rule and its
command, `npm run wording:lost`, are CLAUDE.md's ("A plain-English pass"). A reworded line can also keep its words and
lose its meaning ("before the member's start date" became "before the start date", read as the date just picked): read
old beside new.

**Canonical terms (use these exact forms in visible copy):**
- **"Base roster"** (owner) — the usual pattern, before any change. Explain it where it is first met; never rename it.
- **"Change a Shift"** — never "override", "Recording a Shift Change", or "shift override" (the word "override" stays in code/data only).
- **"Absent" / "record an absence"** — never "sick"/"sickness" in UI copy (the reason is never stored — GDPR). The internal data value `SICK` and ids are fine.
- **"Year to Date"** — always spelled out, never bare "YTD". The two payslip figures are exactly **"Taxable Pay"** and **"Tax Paid"** (never "Gross Pay" for the YTD figure). See `.claude/rules/paycalc.md` → payslip line names.
- **"Fill from calendar" / "From your calendar" / "Replace with calendar values"** — the paycalc pre-fill reads the *calendar* function, not the base roster; do not reword to "roster".
- **"account recovery"** is the term for what a saved work email is FOR (owner decision; "self-service password reset (in a future update)" read like a product roadmap). **Why you are giving us this:** "Save your Chiltern work email for account recovery if you forget your password." **What works today:** "Self-service recovery isn't available yet. For now, ask the admin if you forget your password." Never "coming soon". The email route is SECURITY_RELEASE_PLAN.md track C2. A *reset* exists **today** (the admin's, in Operations), so never say a reset is "not available". The sign-in card's words are "Ask the admin to reset your password".
- **App name "Marylebone Roster"** — the on-screen name everywhere (incl. bug-report `appLabel` as "Marylebone Roster — <Page>"). **Never "MYB" for the APP or one of its tools** — not "MYB Roster", not "MYB Pay Calculator", not "MYB member". As the app name it survives only in the iOS home-screen `apple-mobile-web-app-title` meta, the manifest's `short_name` (exempt by key in `app-name-parity.test.mjs`) and comments.
  **But MYB as the STATION CODE is correct and stays** — it is Marylebone's three-letter code, staff use it daily, and the guides carry "Chiltern Railways · MYB Station" and "MYB mornings" correctly. The test is what the letters NAME: the station, fine; the software, never. Enforced by `app-name-parity.test.mjs`.
- **Documents:** "Daily Huddle" (proper noun), "Weekly Retail Circular", "Marylebone Newsletter".
- **Never name an internal document in staff-facing copy.** "The draft roster has been planned" read as untrue: "the roster" to staff is the one released on the Thursday. Describe the reader's own position instead.
- **Tone:** calm and factual — no exclamation marks, no marketing voice (mirrors `.claude/rules/notifications.md`).
