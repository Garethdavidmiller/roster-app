---
paths:
  - "functions/push.js"
  - "functions/push-notices.js"
  - "functions/push-guards.js"
  - "functions/reset-request-rules.js"
  - "functions/error-log-*.js"
  - "functions/site-watch.js"
  - "functions/documents.js"
  - "functions/huddle-ingest.js"
  - "functions/pay-reminder.js"
  - "functions/pay-cycle.js"
  - "functions/auth-endpoints.js"
  - "functions/reset-request.js"
  - "functions/recovery-codes.js"
  - "functions/admin-recipients.js"
  - "functions/index.js"
  - "service-worker.js"
  - "notif.js"
  - "notif-card.js"
  - "notif-card-core.js"
  - "test/notif-card*.test.mjs"
  - "firebase-client.js"
  - "test/push-transport.test.mjs"
  - "test/notif.test.mjs"
  - "test/sw-notification-tap.test.mjs"
  - "test/sw-asset-check.test.mjs"
  - "test/push-notices.test.mjs"
  - "test/error-log-*.test.mjs"
---


# Push notification design language

The one app surface rendered by the **OS**, not by our CSS — so it cannot inherit the design system
and needs its own explicit rules, which every Web Push notification staff receive must follow. They
are enforced by a single builder, `buildPushPayload` in `functions/push-notices.js`, which every sender
imports (they are in this file's `paths:`); the service worker renders the result.

## The core principle (what ties a notification to the app)

**A notification's leading emoji is the SAME emoji the app already uses for that feature** in the
nav drawer and on its card — so it visibly belongs to its part of the app, at no asset cost, no CSP
change, and reliably on Android and iOS (emoji render inline). The icon is always the app icon
(brand identity); the **emoji carries feature identity**.

| Feature | Emoji | Matches in-app | `tag` | Sub-type |
|---------|-------|----------------|-------|----------|
| Daily Huddle | 📋 | Operations "Daily Huddle" card + nav | `huddle` | document |
| Weekly Retail Circular | 📰 | Operations card + nav "Weekly Retail Circular" | `circular` | document |
| Marylebone Newsletter | 🗞️ | Operations card + nav "Marylebone Newsletter" | `newsletter` | document |
| Pay reminder | 💷 | Pay nav pill / paycalc | `pay-reminder` | event |
| Password reset request | 🙋 | Operations "Password Reset Requests" card | `reset-request` | event |
| Password was reset, or changed with a one-time code | 🔑 | Settings "Password" card | `password-reset` | event |
| New Error Log entries (master admin only) | 🐛 | Operations "Needs attention" strip → Error Log | `error-log` | event |
| The website stopped loading, or loads again (master admin only) | 🔧 | Operations nav pill | `site-watch` | event |

A new notifying feature: the checklist at the end.

## Two sub-types, two grammars

**1. Document arrival** (huddle / circular / newsletter). A document is republished regularly and
the Huddle is sent the **evening before** for the next day's plan, so **never** use day-relative words
("Today's", "Tomorrow's") — they are wrong by the time it is read. Use **"Latest"**:

- Title: **`<emoji> Latest <Document Name>`** — the document's full name, as the Operations card spells it.
- Body: one plain sentence of what the document is, then "Tap to read it." — never a day-relative word.

| | Title | Body |
|---|-------|------|
| Huddle | `📋 Latest Daily Huddle` | `The plan for the day ahead. Tap to read it.` |
| Circular | `📰 Latest Weekly Retail Circular` | `The latest retail update. Tap to read it.` |
| Newsletter | `🗞️ Latest Marylebone Newsletter` | `News from around Marylebone. Tap to read it.` |

**2. Event reminder** (pay, the reset queue, a member's password, the Error Log, the website) — a
time-sensitive event. "Latest" does not apply; lead with the event and its urgency:

- Title: **`<emoji> <Event> — <urgency>`**
- Body: one plain sentence of fact, then a "Tap to …" action (owner, 26 Nov 2026) — but the reset
  queue's and the two password notices' words carry none.

| | Title | Body |
|---|-------|------|
| Pay | `💷 Pay cut-off today — payday Friday` | `Shifts up to today are paid on 18 December. Tap to open the Pay Calculator.` |
| Reset request | `🙋 Reset requests — 2 waiting` | `N. Surname asked for a password reset. 1 other waiting.` |
| Password was reset | `🔑 Password reset — set a new one` | `The admin reset your password. Sign in again, then choose your own.` |
| A one-time code was used | `🔑 Password changed — was it you?` | `It was changed with a one-time code. If that wasn’t you, tell the admin.` |
| Error Log | `🐛 Error Log — 3 new` | `1 error and 2 slow saves. Tap to open the Error Log.` |
| Error Log, a flood | `🐛 Error Log — 100+ new` | `At least 100 new entries. Tap to open the Error Log.` — the count is the UNRESOLVED entries among the first 100, so it can be 1 ("At least 1 new entry"); all resolved sends nothing |
| Website stopped | `🔧 App website — not loading` | `Pages not loading since Sat 14:30. Tap to open your phone’s saved copy.` |
| Website back | `🔧 App website — loading again` | `Pages did not load from Sat 14:30 to Sat 16:00. Tap to open the app.` |

## Who receives it — broadcast or targeted

**Broadcasts** (`fanOutPush`, every subscribed device): the three documents. **Everything else is targeted** (`sendTargetedPush`, to named uids only) — the pay reminder
to CEA and CES members only, the grades the Pay Calculator prices (owner, 10 Nov 2026;
`functions/pay-reminder.js`; a run that reached no device fails, so Cloud Scheduler tries again), and the rest
because of what it SAYS:

- **The reset request goes to the admin's devices only** — "N. Surname is locked out" sent to
  everybody is a leak, not a notification.
- **The Error Log notice goes to the master admin's devices only** (owner, 13 Nov 2026: "only for my login
  the master admin") — `roles.master`, and only an account that is enabled and carries the `admin`
  claim; never another admin or a manager. COUNTS and nothing else — no name, page or
  message, because a push renders on a lock screen. Checked every fifteen minutes, sent at most once
  an hour (`sendErrorLogNotification`, documents.js); the rules are `functions/error-log-notice.js`,
  the sender and its record `functions/error-log-notify.js`.
- **The website notice goes to the master admin's devices only** (owner, 26 Dec 2026) — only they can put it right. Two
  failed looks half a minute apart send one, another each six hours it lasts, and one more (tried for six hours) when it is back; no address,
  page or file. `functions/site-watch.js`.
  All three admin-only notices resolve the admin's accounts by one rule, `enabledAdminUids`
  (`functions/admin-recipients.js`).
- **`password-reset` goes to the member whose password was reset, on their own devices** — otherwise
  the one person it concerns is the only one not told, and finds out by failing to sign in (their
  credential became the surname default and their other devices were signed out). **Except for a
  lost or stolen phone**: the admin ticks a box on Reset or on Give a code (`lostDevice: true`), because the notice
  would land on THAT phone's lock screen and its record would go on receiving the member's targeted
  notices. So none is sent, every record the account owns is deleted (`releasePushForOwner`), and
  Operations tells the admin to tell the member themselves. In the hour its token outlives the reset
  the phone cannot save its record again: the rules refuse a push record from a sign-in older than
  the member's last `resetAt` (`signedInSinceLastReset`, `firestore.rules`); the member's own devices
  save theirs at their next sign-in.

**`sendTargetedPush` fails closed at every step**: no target uids → send nothing; a subscription
doc with no `owner` → skipped, never assumed; no matches → log
and stop. There is deliberately **no "no targets → fall back to everyone" branch**. Any new
addressed-to-one-person notification uses `sendTargetedPush` and keeps that shape.

**The `owner` must never outlive the member's hold on the device:**

- **Sign-out.** The drawer's Sign out — once the page has committed to it (a `beforeSignOut` cancel
  keeps the record) — calls `releaseDevicePush` (`notif.js`), which deletes this device's record, so a
  targeted notice never follows a member onto a shared device they have left. `getNotifState`
  re-saves it, on a signed-in CALENDAR load and once each time SETTINGS opens signed in
  (`notif-card.js`, owner, 22 Nov 2026 — so the card's "✓ On" has a record behind it). **Where the
  delete cannot run as the owner**, the browser subscription is dropped instead and the next send's
  410 deletes the record. The cases, and the time box's cost, are `releaseDevicePush`'s JSDoc.
- **A hold that ends without a sign-out** — an expired session's lingering identity
  (`reconcileExpiredIdentity`), a session the last password reset refuses, a write page whose identity
  is lost mid-visit (`relogin`, `page-session.js`), a failed typed sign-in that clears ANOTHER member's
  held session (`login-overlay.js`) — releases the record before the session is cleared, through
  `releasePushForEndingHold` (`session.js`, which says why).
- **A leaver.** `fanOutPush` consults no owner, so the confirmed leaver sweep in `setupRosterAuth`
  deletes the records the disabled account owns (`releasePushForOwner`, `functions/push.js`) — **and
  every run with the leavers box ticked, the preview included, does it again for the leavers disabled on EARLIER runs** (`disabledLeaverUids`;
  why: `functions/account-lifecycle.js` header, audit D2). The `resetAt` rule does not reach a leaver —
  the sweep stamps none — so this re-release is what covers the hour a token outlives the sweep.
- **A session that simply ENDED.** The rules let the SAME browser take its record over — same
  endpoint AND same keys, which exist only in that browser and in a record no client can read — and
  `notif.js` re-saves at once, without waiting for its 24-hour re-save throttle, when the signed-in
  uid differs from the one it last saved under (`myb_push_saved_owner`).

**Two properties of `password-reset` are load-bearing and easy to undo:**

- **The new password is NEVER in the payload.** A push renders on a LOCK SCREEN, so naming it would
  show it to whoever picks the phone up — and the default is derived from a surname that is on the
  roster. The body says that it changed, that the member must sign in again (a reset signs every
  device out — AUTH_AND_SESSIONS 23) and that they then choose their own — never WHAT to sign in
  with: "your surname" is the derivation rule, as much a leak as the credential itself.
- **Nor is a one-time code**, in any push: whoever holds the phone could use it. When a code is USED the member's devices are told
  so (`PASSWORD_CHANGED`), because it may not have been them.
- **The uid is the one the endpoint already resolved** to write the password, not a fresh
  name→address→uid lookup (the reset-request notice needs one; this is addressed to the account the
  handler is already holding), so there is no resolution step to widen or miss.

`resetMemberPassword` reports the send as `notified`, a stage reported independently of `revoked`
and `stamped`: the credential has already changed by then, so a push failure must never report the
reset as failed. No subscription is a legitimate `false`, and Operations turns every reset nobody was
told about into the admin's cue to tell them another way (`resetOutcome`, `operations-reset.js`). A
lost-phone reset reports `lostDevice` and `pushReleased` or `pushReleaseFailed`, never `notified`;
an answer without `lostDevice` after the box was ticked came from an older server, and Operations
says to reset again with the box ticked.

**Why the queue depth is in the reset-request title.** One stable tag per feature means a second
request *replaces* the first on the lock screen, so the headline states the current total
(`2 waiting`) and the body names whoever just asked: the newest notification summarises the whole
queue. A one-time code that stopped rings the same bell in its own words. Built by the pure `buildResetRequestNotice` (`functions/reset-request-rules.js`), never inline.

## Only to a push service

A subscription's `endpoint` is written by a browser and the rules can check only its type and
length, so a signed-in account could make every later fan-out POST to a URL of its choosing. Both
senders therefore pass every endpoint through `isAllowedPushEndpoint`
(`functions/push-guards.js`) first: HTTPS, default port, no credentials, and a host in
`PUSH_SERVICE_HOSTS` (Google, Mozilla, Apple, Microsoft). A refused endpoint is **skipped and logged,
never deleted** — an unknown host may be a real provider — and **a new browser's push service must be
added to that list**, or its users silently stop receiving notifications. The guard is at the SEND,
so it also covers records stored before it existed.

## When the push service rotates a subscription

iOS retires a push endpoint on its own schedule and tells the SERVICE WORKER alone, through
`pushsubscriptionchange`. Unanswered, the next send gets a 410 and deletes the record, and the bell
reads "off" with nobody having turned anything off. So the worker re-subscribes with the key the old
subscription carried (it holds no copy of the VAPID key — `notif.js` and `functions/index.js` stay
the two that must agree), and `notif.js` remembers the endpoint it last saved
(`myb_push_saved_endpoint`) and re-saves at once when the live one differs, without waiting for its
24-hour throttle. A browser that hands over neither a renewal nor the old key is left alone: the next
check reads the lapse.

## The Pages mirror takes no notifications

Owner, 19 Dec 2026: off on the GitHub Pages mirror, on at the main address. A push record holds an
endpoint and keys and nothing about the address it was made at, so the SERVER cannot pick the mirror's
out. The mirror's own worker gives its subscription up instead (`retireMirrorPush`, `service-worker.js`,
on activate), and refuses a renewal in `pushsubscriptionchange`; the next send meets 410 and the record
is deleted as any dead one is. Nothing runs at the main address. Tested in `sw-lifecycle.test.mjs`.
Both go once Pages is switched off.

## Voice & tone

- **Calm and factual.** A roster tool earns trust by being quiet and reliable, not by shouting.
  **No exclamation marks** by default; no ALL-CAPS; no marketing voice.
- **Exactly one emoji**, leading the title (the feature signature). Never emoji in the body, never
  emoji mid-sentence.
- **Sentence case** for the headline, with the app's proper nouns capitalised ("Daily Huddle",
  "Error Log", "New CEA Link", "Pay Calculator") — owner, 26 Nov 2026; second person where natural
  ("your password", "tap to read").
- **Curly apostrophes** (’), never a straight one, as in all staff copy.
- **One table holds every kind to these rules** — the push-copy block in
  `test/documents-endpoints.test.mjs` builds each notification from its real sender or builder, at
  its worst case, and checks the budgets, no clipping, no "!", no body emoji, no straight apostrophe
  and a TTL for its tag. A new notification joins that table.

## Length budgets (truncation-safe)

- **Title** ≤ ~40 characters *including the emoji* (collapsed notifications truncate hard).
- **Body** ≤ ~80 characters (≈ two lines collapsed).

`buildPushPayload` clips anything longer at a word boundary, so these are a guarantee rather than a
hope — but write to fit; a clipped deadline is worse than none.

## How long a notice may wait (TTL)

A push service holds a notice for a phone that is off, and web-push's default is FOUR WEEKS — long
enough for "Pay cut-off today" to arrive days late. Every send passes its feature's TTL —
`ttlSeconds` on its row of `NOTIFICATION_FEATURES` (`functions/push-notices.js`), read by tag through
`pushSendOptions` (`functions/push.js`): documents 36–72 h, pay 12 h, the reset queue 6 h,
password-reset 7 days, the Error Log notice 24 h, the website notice 6 h, an unknown tag one day — each value's reason is its
comment there. **A row without one cannot load**: the module refuses it, so every suite and the deploy fail.

## Icon, badge, tag

- **`icon`** — always the app icon (`icon-v2-192.png`), resolved against `registration.scope` (not the
  bare origin — the GitHub Pages sub-path install would 404).
- **`badge`** — MUST be a **monochrome silhouette** (`icon-v2-badge.png`, white-on-transparent,
  ~96×96). Android masks the badge to a single colour in the status bar; feeding it the full-colour
  app icon produces a muddy blob. **Never use `icon-v2-192.png` as the badge.**
- **`tag`** — one stable string per feature (table above). Same tag ⇒ a repeat replaces the previous
  one in the Notification Centre instead of stacking. `renotify: true` so a replacement still alerts.

**The first two are ENFORCED**, because the OS draws the notification and neither failure shows anywhere else:
`sw-notification-tap.test.mjs` runs the push and reads both addresses, and `sw-asset-check.test.mjs` holds
both files precached and the badge a different FILE from the icon.

## Deep link

Every notification deep-links to **its feature's surface within scope**. The Cloud Function hardcodes
one absolute URL; the service worker takes only the page + query + hash and **re-bases it onto the
local install's scope** (`SAFE_NOTIFICATION_PAGES` in `service-worker.js`) — never trusting the
payload's origin (multi-origin: `web.app` vs the `/roster-app/` Pages mirror). Full rationale:
UPLOADS_REFERENCE.md → "Huddle notification tap behaviour".

**This list and `SAFE_NOTIFICATION_PAGES` must match, entry for entry.** A security allowlist is
audited against its documentation, so an allowlisted page this list does not explain is the wrong way
round.

- Huddle → `#huddle` (opens the in-app Huddle viewer overlay).
- Pay → `paycalc.html?payday=YYYY-MM-DD` (the calculator opens on the right period).
- Circular / Newsletter → `#circular` / `#newsletter` (opens the in-app document viewer,
  `calendar-doc-viewer.js`).
- Password was reset → `settings.html` (no hash: a reset stamps the state in which the Password card
  opens ITSELF — `shouldOpen`, `settings-status.js` — so the member lands on it open, nudge showing).
- Reset request → `operations.html#reset-requests` (opens the queue card and scrolls to it, on a page
  of collapsed cards). A tap while Operations is ALREADY open re-reads the queue, and the hash is
  stripped once followed, so the next tap is a hash change rather than a repeat that fires nothing —
  `DEEP_LINK_CARDS` in `operations-app.js`.
- New CEA Link → `newlink.html`. No sender today; the page stays allowed, so a tap on a notification already sent still lands
  there, and the next push to it needs no change here.
- Error Log → `operations.html#error-log` (opens and scrolls to the Error Log card, through the same
  `DEEP_LINK_CARDS`). A tap while Operations is ALREADY open re-reads the log — `operations-errors.js`,
  from the hash the event carried, because the page strips the hash in the same event.
- Website → the Calendar, no hash: no page is about it, and the phone's saved copy opens there.

## The builder (single source of truth)

All payloads go through `buildPushPayload({ feature, body, baseUrl, headline?, url? })`
(`functions/push-notices.js`), backed by the `NOTIFICATION_FEATURES` map (emoji + tag + default headline + default path).
Hand-writing a `{ title, body, tag, url }` literal is **not allowed** — that is how the design
drifted. The builder guarantees the leading emoji, the tag, and the scope-relative URL.

## Adding a new notification type — checklist

1. Add a row to the feature table above and an entry to `NOTIFICATION_FEATURES` (emoji = the in-app
   icon for that feature; a stable `tag` of its own; `ttlSeconds` — how long its words stay true;
   default headline; default path).
2. Choose the sub-type (document vs event) and write the title/body to that grammar.
3. If it deep-links to a new page/hash, add it to `SAFE_NOTIFICATION_PAGES` in the SW, and to the
   deep-link list above.
4. Build the payload with `buildPushPayload` — never a raw literal — and pick the right sender:
   **`fanOutPush`** if every member should see it, **`sendTargetedPush`** if it names or concerns one
   person, or applies only to some members (the pay reminder: CEA and CES). Ask "would I be happy for
   every member of staff to read this?" — if not, it is targeted.
5. Confirm against the length budgets and the no-exclamation tone rule. `sw-asset-check.test.mjs`
   checks the deep link's page is allowlisted, for both `hashPath` features and `url:`-at-call-time
   ones — but only when the url is written as a `${STAFF_SITE_URL}/…` template literal. Add it to the
   push-copy table (Voice & tone, above).
6. Add it to what the member is told they will get — the Settings card's list and its ? tips (held
   together by tips-content.test.mjs), the Calendar strip and the Staff Guide line if it goes to
   everyone; an admin-only kind is shown only to the admin.

## VAPID fingerprint migration

`notif.js` stores the first 12 characters of the VAPID public key in `localStorage('myb_vapid_ver')`
(`VAPID_VER_KEY`). On a genuine key change — a NON-NULL stored fingerprint that differs — it silently
unsubscribes and re-subscribes; an absent or unreadable fingerprint is simply re-recorded. **It is
also the device's memory of ever having subscribed** (owner, 26 Nov 2026): granted permission with no
subscription reads as a LAPSE (`off-lapsed`, "have stopped") only when a fingerprint is stored and the
member did not turn them off here (`notifOffByChoice`), and as plain off (`off-default`) otherwise — so nothing may
clear the key (`noSubState`).
`fanOutPush` deletes a subscription ONLY on 410/404 (genuinely dead); a 401 is a VAPID-auth failure
(server misconfiguration) and is logged, NOT deleted — deleting on 401 would wipe the whole
collection on any VAPID key error (`shouldDeleteSubscription`, `functions/push-guards.js`).
