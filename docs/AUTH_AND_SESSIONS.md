# Authentication and sessions — the contract

*Not version-stamped; not a runtime asset. Who the app thinks you are, and what that entitles you to.*

Identity in this app is assembled from three things that can each be true without the others: a **local session**
(localStorage — who you told us you are), a **Firebase identity** (an account, in IndexedDB), and a **claim** (what the server
will let that identity write). Most defects in this area have been a moment where two of the three disagreed.

**This is the authoritative contract for authentication and sessions.** Other documents link here rather than restating
participant, claim, session-lifetime or persistence rules; a copy found elsewhere is the defect.

**The invariants state WHAT must hold; the module header beside the code says WHY.** The decisions that span several modules
are **"Why it is this way"**, below the architecture. **What is still to do is `SECURITY_RELEASE_PLAN.md`**: the status of
every security track, and what follows recovery codes (C6), email recovery (C2), retiring the surname (C5), App
Check (Track D) and the rest of Track E.

**Invariants 15 and 16 describe things that are not built.** They are here because both are rules an implementation could
skip and still appear to work.

**Numbers are permanent.** Documents and code comments cite these rows by number, so a new invariant is appended and a
retired one is struck through in place, never renumbered.

---

## Invariants

| # | Invariant | Where it lives |
|---|---|---|
| 1 | **The local session is committed only AFTER auth resolves.** Never before, never optimistically — a timeout, a throw or a sign-in that resolves with no named identity commits nothing. A failed attempt clears a session this device holds for ANOTHER member, and leaves one it already holds for the SAME member as it was. | `login-core.js` (`runNamedSignIn`, its `keepsLocalSession` dependency; `SIGN_IN_GIVE_UP_MS`, when a typed attempt is ended) · `login-overlay.js` (`awaitLateSignIn`, which opens the page if an ended attempt's answer arrives late — for a member whose session this device already holds; a first sign-in's is signed back out) |
| 2 | **A session expires 60 days after SIGN-IN — or, in the app INSTALLED on a phone or tablet, 60 days after it was last opened** (owner, 26 Nov 2026; an app installed on a computer keeps the fixed lifetime: `installedApp` asks for touch, `(pointer: coarse)`). Inactivity never ends it early, and `getSession()` is a pure read: the one thing that extends a session is `renewInstalledSession`, only in the installed app, only once the member's OWN account is restored and the server has issued it a token within the hour (`renewWhenServerVouches`), at most once a day, never reviving one that has ended, and never moving its start (`createdAt`, which a reset is compared with — 23). **An `expiry` that cannot be read is treated as EXPIRED, never as absent**, or a corrupt session would never expire. | `session.js` |
| 3 | **Three claim tiers, and admin outranks manager.** `{admin, name, member}` · `{manager, name, member}` · `{name, member}` (an "Other Staff" login is the third tier, its narrower page set a CLIENT policy, `otherStaff` in `auth-policy.js`) — all stamped by `setupRosterAuth` from the **server-owned** `roster-members.json`, never from the client payload. **A tier taken away stops at once**: a run that removes admin or manager revokes that account's sessions, so the Cloud Functions refuse the old tier immediately (`checkRevoked`), and the rules, which read the token itself, follow when it renews within the hour. Never for the same tier or a higher one: a revocation signs the member out of every device. | `functions/auth-endpoints.js` · `functions/account-lifecycle.js` (`elevatedClaimsLost`) |
| 4 | **Override writes are STRICT.** Your own verified name (`memberName()`, which is null unless `isMember()` — invariant 19), or `admin`/`manager` writing on behalf. The old "no `name` claim ⇒ allow" escape is gone and must not come back. | `firestore.rules` |
| 5 | **A stale claim self-heals; it never fails silently.** Force a token refresh, retry ONCE, and preserve the original error if it still fails. Every write path uses it. | `claim-retry.js` |
| 6 | **Client page-authorisation is UX only.** `requirePageAuth` decides what to SHOW. The rules are the boundary. A decision here is never a security control. | `auth-policy.js` |
| 7 | ~~**The Calendar viewer holds no identity claims.**~~ Retired with the staff PIN (Nov 2026): the shared account is deleted, and its claim grants nothing (20). | — |
| 8 | ~~**A calendar-viewer session left on a device by the retired staff PIN is signed out, never granted — and boot must not migrate it.**~~ Retired with the PIN's account (27 Nov 2026): no such session can renew. The number is kept, not reused. | — |
| 9 | **Anonymous grants nothing.** A rule written `request.auth != null` admits every visitor, because anybody can make an anonymous session. Ask for a claim, never for a session — true of every read rule, and direct Storage reads are admin-only (members open a document by its stored or signed URL). | `firestore.rules` · `storage.rules` · `rules-claim-gate.test.mjs` (every rule and rules function that tests for a session must also ask a claim, on every path) |
| 10 | ~~**The PIN is never compared on the client, and never enters the repository.**~~ Retired with the staff PIN (23 Nov 2026). Its value still never enters the repository (`OPERATIONS_RARE.md` → "The staff PIN (retired)"). | `calendar-viewer-parity.test.mjs` (Contract B) |
| 11 | **The forced-password overlay fails OPEN, both before and after showing.** A mandatory overlay that cannot be satisfied is a lockout. | `password-force.js` |
| 12 | **Identity derivation exists three times and may not drift.** The surname rule is spelled once on each side of the ESM/CommonJS boundary — `lettersOnly` in `auth-identity.js`, `surnameCore` in `functions/auth-identity.js` — and `firestore.rules` carries a third copy of `nameToEmail` (`memberEmailFor`), which `storage.rules` repeats word for word. A drifted email provisions an account that does not exist while "Set up accounts" reports success, and a drifted rules copy locks that member out. | `auth-identity.js` · `functions/auth-identity.js` · `firestore.rules` (`memberEmailFor`) · `storage.rules` · `surname-parity.test.mjs` · `firestore.rules.test.mjs` (whole-roster test) · `rules-claim-gate.test.mjs` (the two rules files) |
| 13 | **`initErrorReporter()` needs an auth context.** Called bare, every write is silently rejected by the rules — so the error log looks healthy because it is broken. Three canonical call sites (the Calendar, the `sessionReady` pages, and the Pay Calculator), and they differ because the pages establish identity differently. | `error-reporter.js` (header) |
| 14 | ~~**Overtime has two audiences, and reviewing is not participating.**~~ Retired with the Overtime page (4 Dec 2026). The rule stands for its return: `git show 01ec1a5be2:docs/archive/OVERTIME_AVAILABILITY.md`. The number is kept, not reused. | — |
| 15 | **A saved work email is an ADDRESS, not a credential.** `staffContact.workEmail` is what somebody typed; nothing has shown that anyone can receive mail there. It may recover an account only after possession is proven and recorded server-side. Wiring "send a reset here" to an unverified address is account takeover by mistyping. | `SECURITY_RELEASE_PLAN.md` → C2 (design) · not yet built |
| 16 | **A step-up check is the SERVER reading `auth_time`.** A client that remembers when it last asked is an affordance, not a control — invariant 6, arriving by a second route. Fails closed: no `auth_time`, no elevated operation. | `SECURITY_RELEASE_PLAN.md` → F · declined (owner, 27 Nov 2026), so not built: the rule for a reopening |
| 17 | **A local session is not an identity.** It is a localStorage record this device wrote for itself; it buys nothing on the Calendar until Firebase has restored the identity behind it (`decideAccess` requires both). One scoped exception, governed by `CALENDAR_DATA.md` 17: the member's OWN stored roster (`calendar-snapshot.js`), shown labelled before the grant and deleted on any disagreement. It grants no read, no write and no action. | `calendar-access-core.js` (`decideAccess`) · `CALENDAR_DATA.md` 17 · `DECISIONS.md` → "The provisional paint" |
| 18 | ~~**The staff PIN is a BARRIER, not authentication — and no surface may describe it as more.**~~ Retired with the staff PIN (23 Nov 2026): `DECISIONS.md` → "The staff PIN retired". | — |
| 19 | **A `name` is believed only from the member's own account.** Firebase fills a token's `name` from the account's DISPLAY NAME, which any session may set for itself — so a bare `name` proves nothing. It counts only on a PASSWORD sign-in whose email is the one that name derives to (`nameToEmail`), and only alongside `member`, a custom claim only the server sets (stamped by Set up accounts, which also takes back any account at a roster email it never stamped). An account registered from outside at any derived address passes the email binding and still believes nothing (KNOWN_LIMITATIONS.md → "The member claim"). | `firestore.rules` (`isMember`/`memberName`) · `functions/member-identity.js` · `member-identity.test.mjs` · the rules suite's whole-roster test |
| 20 | **`calendarViewer` is believed on no session at all.** The rules and `getDocumentUrl` grant the retired staff PIN's claim nothing, however the session signed in. | `firestore.rules` · `functions/doc-url-core.js` · `firestore.rules.test.mjs` · `doc-url-core.test.mjs` · `calendar-viewer-parity.test.mjs` |
| 21 | **No write waits on an account that has gone.** A refused token refresh (after an admin reset, a password change on another device, or an account taken back) makes Firebase Auth sign the account out, and Firestore then never settles that account's pending batched commit: it keeps it for when the same member signs in again. (A transaction — every online save — is never kept: it commits or fails, but its answer can be lost just the same, so it is reported the same way.) So every `withClaimRetry` request stops waiting when the signed-in account changes while an attempt is on its way, and rejects with `SIGNED_OUT_CODE`. **Only then**: the refresh between two attempts sends nothing, so a write the rules have already REFUSED stays that refusal when the refresh signs the account out — and when ANOTHER account signed in during the refresh, no retry is sent as it. Every write surface reports `SIGNED_OUT_CODE` UNCONFIRMED, never failed or lost, because it may still send (`signedOutLine`). Admin, Settings, Operations, New link and the Links Selector then offer their sign-in (`watchIdentityLoss`, through `page-session.js`'s `guardNamedSession`) — only when NOBODY is signed in and it has lasted, never because another account arrived: Firebase shares one account across a browser's tabs. | `claim-retry.js` (`abandonOnSignOut`, `runWatchedClaimRetry`, `watchIdentityLoss`) · `page-session.js` · `firebase-client.js` (`withClaimRetry`) · `claim-retry.test.mjs` · `firebase-client.test.mjs` · `e2e/admin-saves.spec.js` (revoked mid-save) · `e2e/signed-in.spec.js` (a renewal the real Auth emulator refuses, mid-save) |
| 22 | **A write whose outcome is unknown is never treated as a write that failed.** Ending the wait does not cancel the write. So every write surface reports it UNCONFIRMED; after one, the page refuses any new write until reload (`runGatedWrite`), because a retry that mints fresh ids writes a second copy; the roster import closes its review on it even on the first batch; a document upload goes through the same gate, keeps the sign-out as its own code (worded by `unconfirmedWriteLine`, never as a dropped connection) and keeps the new file; and the service worker does not reload the page while it stands — every page whose busy check guards work counts it, Admin, Settings and Operations through `writesInFlight`. **A Cloud Function still at work is not unsaved work** (`'server'`, `unsaved-work.js`): it finishes whoever leaves, so the question says only its answer is missed. | `write-gate.js` (`runGatedWrite`) · `firebase-client.js` (`writeWithClaimRetry`, `guardCommit`, `savePushSubscription`) · `documents-client.js` · `doc-upload.js` · `slow-save.js` · `doc-upload.test.mjs` · `claim-retry.test.mjs` · `page-contract-parity.test.mjs` (the wiring, on every page) · `e2e/admin-saves.spec.js` |
| 23 | **An admin reset signs every device OUT, and they stay out.** A reset puts the password back to the surname default and revokes refresh tokens — and a device still holding the 60-day local session would re-sign itself in with that same surname. So a silent sign-in is refused, and the local session ended, when the session began before the server's `resetAt`. **The stamp lands first**: every path that puts an account on its surname default — a reset, a take-back, a re-enable, and a NEW account — writes `resetAt` before the password changes, and changes nothing if it cannot. **On an admin reset, a password write the service REFUSED puts the stamp back** (only while the record is as that stamp left it); one whose outcome is UNKNOWN keeps it, the safe direction — a stale stamp costs one typed sign-in, a missing one would let an old device back in. Set up accounts never puts its stamp back. **The check runs BEFORE the sign-in**: the SDK announces and stores a user the instant it signs in, so a check made afterwards lets the Calendar's late-identity watcher grant the device first, and a reload mid-check skips it. An unknown `resetAt` holds the silent sign-in but destroys nothing — it ends `TRANSIENT` (`terminalAuthEvent`), not `NONE`, so a write page keeps the 60-day session. A TYPED sign-in is never refused by it. A token from before the stamp may still be inside its hour, so the rules refuse it a push record and a `passwordSetAt`. | `firestore.rules` (`signedInSince`) · `auth-identity.js` (`sessionPredatesReset`, `resetAtFromRestDoc`) · `session.js` (`ensureFirebaseSession`) · `firebase-client.js` (`probeResetAtMs`) · `functions/auth-endpoints.js` (`stampResetAt`, `restoreResetAt`) · `functions/account-lifecycle.js` (`passwordWriteRefused`) · `session.test.mjs` · `e2e/signed-in.spec.js` (a real reset, the phone opened again) · `e2e/calendar*.spec.js` (the Calendar's access spec) |
| 24 | ~~**The staff PIN is kept only where the policy admits it: the Calendar, and Trains.**~~ Retired with the staff PIN (23 Nov 2026): every page that needs a sign-in asks for a named one. | — |
| 25 | **An account carrying this app's claims is in the leaver sweep and the account check whatever its address.** What an account may do is its claims, and only the server sets those. | `functions/account-rules.js` (`computeOrphanLabels`) · `auth-endpoints.test.mjs` |
| 26 | **A tier counts only at the account's own roster sign-in address** (owner, 21 Dec 2026). `admin` and `manager` are honoured on a `@myb-roster.local` address, and on the one their `member` claim derives to when it names somebody; an admin claim set by hand (RECOVERY_RUNBOOK.md → J) may name nobody. Rules ask `isAdmin()` / `isManager()`, never the claim. Storage asks the same, by copies of the same helpers that a test holds equal. | `firestore.rules` (`atRosterAddress`) · `storage.rules` · `functions/member-identity.js` (`holdsRole`) · `rules-claim-gate.test.mjs` · `member-identity.test.mjs` |
| 27 | **A one-time code is counted before it is checked, spent before the password is written, and never kept.** Only its salted hash is stored, in a collection closed to every client, the admin included. A refusal never says whether the name has a live code. | `functions/recovery-codes.js` · `functions/recovery-code-rules.js` · `firestore.rules` (`recoveryCodes`) · `auth-endpoints.test.mjs` |

---

## The three states, and what each one is for

```
local session        localStorage   who you said you are, and until when
  └─ session.js          getSession / saveSession / clearSession

Firebase identity    IndexedDB      an account the server recognises
  └─ session.js          ensureFirebaseSession / ensureNamedSession
  └─ firebase-client.js  authReady — the persistence chain

claim                the JWT        what that identity may write
  └─ functions/auth-endpoints.js   setupRosterAuth stamps it
  └─ claim-retry.js                refresh-and-retry when it is stale
```

**A member can hold the first without the second two.** That is not an error state — it happens on a slow restore, and on
iPhones when the identity's IndexedDB read fails. (Safari's seven-day rule is different: it deletes the session too —
KNOWN_LIMITATIONS → "One interaction to expect on iOS".) The Calendar's access gate handles it with a silent re-establishment
behind the boot skeleton, a sign-in card only when silence fails, and a late-identity watcher: `CALENDAR_DATA.md` invariant
11, and the boot path in `calendar-access.js`.

---

## Architecture — two pure layers over one thin shell

**The client decides what to ATTEMPT and what to RENDER; the server decides what is ALLOWED** (invariant 6). Everything below
is UX and optimisation. A stale client token that claims `admin` after the server revoked it yields `permission-denied` (→
refresh and retry once, invariant 5), never access, which is why optimistic reads are safe.

### Layer 1 — the identity state machine (authentication) — pure

`reduceAuthState(prev, event) → next` in `auth-state-core.js`: no DOM, no Firebase, no localStorage, no redirects. Every result
is a new frozen object; an unknown event is inert. States are **identity facts only**:

| State | Meaning |
|-------|---------|
| `initialising` | nothing checked yet |
| `resolving` | local session present; Firebase identity being restored or established |
| `named` | the correct named Firebase user confirmed |
| `signedOut` | no valid local session, no identity |
| `degraded` | a sign-in that never reached an answer (retryable) |

`login` and `forbidden` are deliberately **not** identity states — the same `named` user is forbidden on Operations and
allowed on Admin. They are policy outcomes, Layer 2.

### Layer 2 — the page-auth policy (authorisation) — pure

`requirePageAuth(snapshot, policy, roles) → { decision, reason }` in `auth-policy.js`, driven by the declarative
`PAGE_POLICIES` map, the single home for each page's rule (who may open it, whether it is soft, whether an Other Staff login
may read it). **Read the map, not a copy of it.** Decisions are `allow` / `soft-allow` / `login` / `forbidden` / `pending`;
`requirePage(snapshot, page)` fails closed on an unknown page. Do not build action-level policy (`page → page.action`) until
something needs it.

The Pay Calculator is **soft** and its no-local-session → sign-in gate sits deliberately OUTSIDE the policy: it needs a local
member identity to namespace localStorage (`.claude/rules/paycalc.md` invariant 3).

### The store — `auth-state.js`, fed by `session.js`

`getAuthSnapshot` / `dispatchAuth` over the reducer, importing only `auth-state-core.js` (acyclic: `session.js →
auth-state.js → auth-state-core.js`). `session.js` is the adapter and FEEDS it: `ensureNamedSession` dispatches `RESOLVE_START
→ (TRANSIENT/RETRY) → NAMED/NONE`, `clearSession` dispatches `SIGN_OUT`. A page reads the snapshot when its own session
settles; nothing subscribes. **`sessionReady` is driven by the same `ensureNamedSession` resolution**, so the two cannot
diverge; re-routing it through the machine was declined. **Not a state framework:** the machine owns identity only — never
page, form, roster or Pay Calculator state.

### Degraded never grants authority

**Degraded may only preserve local or cached read-only UX**, never "Firebase is degraded, so carry on because the local
session says admin". A sign-in that never reached an answer is `TRANSIENT`, so the store stays `degraded` and the policy
answers `pending`; the page keeps the 60-day local session and shows the sign-in over it (`guardNamedSession`,
`page-session.js`). If the identity lands late the page reloads into it — at most once per `LATE_RELOAD_GAP_MS`, and never on
a tab with no storage to remember the last one (`lateReloadAllowed` → `'no-memory'`), where the card offers Try again. The
store does not collapse to `signedOut` here, which would clear the session of a member whose network merely stalled.

| Page / action | Degraded behaviour |
|---------------|--------------------|
| Calendar read | the cached display, once access is granted |
| Pay Calculator | local calculator use |
| Settings read | the local view; **cloud save blocked** |
| Admin / Operations | a clear degraded or blocked state |
| Override write or delete, roster upload, document upload, account setup | **blocked** |

### Reads hydrate optimistically; writes authorise strictly

- **Reads** may proceed once there is a Firebase user, even while `resolving`. **Operations' and Settings' reads** put a
  `permission-denied` through `withClaimRetry` (`firebase-client.js`): one forced token refresh, one retry. **The Calendar's
  and the Pay Calculator's do not**, so a read rule cannot be tightened on the word of a retry there
  (`SECURITY_RELEASE_PLAN.md` → E5).
- **Writes** wait for a confirmed `named` identity with fresh-enough claims.
- **A local session alone is never sufficient for a privileged cloud write** (invariant 17).

### The page shell — an exported `init()` and a two-line boot

Every protected page's body is an exported `init()` in its `*-app.js`, called by a two-line `*-boot.js`. CSP `script-src
'self'` forbids an inline script, and a call kept out of the coordinator lets a test `import { init }` without running the
page. No boot file holds logic.

### In-place sign-in — no reload after a confirmed sign-in

The shared login overlay signs a member in over the page, and the coordinator then initialises in place (`onSuccess`, the
continuation inside `startPage`, `page-start.js`). **The safety net is a reload**: if `init()`/`initAuthorised()` throws, or
the session save failed, the page reloads rather than running half-initialised (`e2e/auth.spec.js`, the no-reload tests).
Removing the duplicate post-login `ensureNamedSession` was refused (`DECISIONS.md` → "What ROADMAP_HISTORY.md held that still
binds").

### Guardrails for an auth change

- Do not combine an auth refactor with a rules cutover: refactor first, behaviour change later.
- Do not change who may open which page inside a refactor.
- Do not build a general app-wide state store; the machine owns identity only.
- Keep `sessionReady`, and keep the server as the security boundary.

---

## Why it is this way — the design decisions

Shipped decisions that span several modules, each with the reason that stops it being undone. Code comments cite these by
heading. Work not yet built is `SECURITY_RELEASE_PLAN.md`, never here.

### The gated dual-attempt

The typed password is the real credential. `credentialCandidatesFor` (`auth-identity.js`) writes the candidate rule once, for
sign-in (`ensureNamedSession(name, { password })` → `ensureFirebaseSession`) and for the Settings reauthentication alike:

1. **The raw typed value**, trimmed of outer whitespace and otherwise un-normalised — a chosen password has case, digits and
   symbols.
2. **The derived padded surname — ONLY IF the typed value normalises to the member's surname.** The gate is load-bearing: an
   ungated fallback would sign anybody typing anything into an un-migrated account. Gated, it covers only capitals ("Example")
   and the padding of a surname under six letters ("exam" → "examex"). When the two are the same string they are one attempt.
3. **When the gate opens, the surname goes FIRST**: `validateNewPassword` refuses a chosen password that spells the surname,
   so raw-first would log a wrong password at Google on every such sign-in (`auth-identity.test.mjs` ties the order to the
   refusal).
4. **Both fail → the wrong-password error**, never anything weaker.

The second attempt fires only after a fast, definitive rejection of the first — never after a timeout — so the ladder stays
inside `runNamedSignIn`'s 30-second budget (`SIGN_IN_GIVE_UP_MS`, `login-core.js`).

### A credential rejection never falls back

Every failure — a definitive `auth/wrong-password` / `auth/invalid-credential`, or anything else — resolves to identity
`'none'` and a sign-in prompt. **Never add an anonymous fallback**: the member would hold a silent session whose every write
the strict rules deny. Rollback is reverting a release.

### Re-establishing on page load

`ensureFirebaseSession` also runs on every load for a returning member, with no typed password:

- **Firebase restores its own session** (the common case) — no password is needed.
- **Evicted, un-migrated** — the automatic surname attempt runs, except: REFUSED when this device's session began before the
  account's last `resetAt` (invariant 23), HELD when that time cannot be confirmed — and for 15 minutes after Google rate-limits
  the question, so a throttled station address is left alone — and SKIPPED after a definitive rejection on this device. A
  skipped device still asks the reset check (`probeResetAtMs`) every six hours (`RESET_RECHECK_MS`,
  `silent-sign-in.js`).
- **Evicted, migrated** — cannot be re-authenticated silently, ever, so the sign-in shows again: the honest cost of a real
  password, not a bug. On the Pay Calculator (soft) the roster pre-fill quietly does not load.

### Sign-in error copy

With email-enumeration protection a wrong password arrives as `auth/invalid-credential`, indistinguishable from "no account",
so one message covers both and promises neither a reset nor set-up — "ask the admin" (`login-core.js` holds the words).
`auth/too-many-requests` has its own message and is never retried; the client's three-strikes, 30-second lockout counts
wrong-password answers only — never a rate limit, a timeout or a lost connection. **The hint is static**: a per-member hint
would need a Firestore read on the sign-in path, which the login freeze forbids.

### The login freeze

The sign-in contract behind invariant 1: a bounded `withTimeout` (`SIGN_IN_GIVE_UP_MS`, 30 seconds; at 8 the card only says
the attempt is taking longer); `saveSession` only after auth resolves; a visible, disabled "Signing in…" button; the
`_attempting` mutex, the `_signingIn` back-guard and the `_authGen` stale-attempt guard. **No Firestore read, and no slow
await, on the critical path from sign-in to a usable page** — the must-set-password check runs fire-and-forget after sign-in
with a short cap, the pattern `password-force.js` follows.

### Chosen passwords

**No new custom claim, so no `CLAIM_EPOCH` bump**: migration state lives in Firestore, not in tokens.

- **The Settings Password card**: current password, new password twice, reauthenticate, `updatePassword` — through
  `reauthenticateWithPassword` and `changeOwnPassword` (`own-password.js`; re-exported by `firebase-client.js`). Both refuse
  before anything is sent unless the signed-in account is the page member's own (`myb/account-mismatch`).
- **`validateNewPassword`** (`auth-identity.js`): at least 8 characters (`MIN_PASSWORD_LENGTH`; Firebase's floor is 6); **a
  password that normalises to the surname is refused**, or "migrated" would be a lie; typed twice; outer whitespace trimmed on
  set AND on sign-in (an iOS keyboard's trailing space is a real lockout); `autocomplete="current-password"` /
  `"new-password"`.
- **`passwordSetAt` is written only after `updatePassword` resolves.**
- **A timed-out password write is INDETERMINATE, not failed.** A state-changing call never uses a timeout that reports
  failure: `settleOrTimeout` (`own-password.js`) answers `ok` / `failed` / `pending`, and on `pending` the page says the
  result is unconfirmed and to try the new password first, and keeps Save disabled until an answer comes. **Sent again, the
  same new password is tried first as the CURRENT one** (`unanswered`), because the change may have landed. A revealed
  password is re-masked after a save.
- **Not verified** (no live Firebase): whether a change on one device signs the member's other devices out. The copy is right
  either way; confirm it before writing anything more specific.

### The forced password overlay

`password-force.js` compels a member still on the surname default to choose a password at their **next sign-in or open of the
app**, on every page with a sign-in, behind the `CONFIG.FORCE_PASSWORD_SET` kill switch: the owner's condition for the installed
app staying signed in (invariant 2; 26 Nov 2026).

- **On an ordinary open the current password is asked for from the start**, since Firebase changes a password only after a
  recent sign-in. A member this device has seen the server confirm on their own password is not asked again; a sign-in
  forgets that note before it reads, so a reset ends with the member asked again.
- **Until the record says the password is set the step comes up on every open of every page that runs it.** "Continue for now" appears at once
  on a failure no typing can fix — a rate limit, a network failure, a timeout, a save whose outcome is unknown, or another
  account signed in (`passwordChangeFailure`'s `escape`) — and otherwise after three failed saves (`ESCAPE_AFTER_FAILURES`);
  it stamps nothing. **Nobody is signed out to hurry it** (owner, 25 Jul 2026).
- It shows only for a `named` identity whose status is not migrated (`isPasswordMigrated`, never `resetAt` alone: a reset does
  not compel by itself), and **fails open before and after showing** (invariant 11).
- **A sign-in on the surname is asked whatever the record says** (28 Dec 2026; `PW_FORCE_ASK`): a phone that never heard its
  "I chose my own" note land sends it again at its next sign-in, dated then, so after a reset the record can say "own" of an
  account on its surname. Choosing one puts the record right.
- Accepted: the compel marker is consumed before the identity is known, so a member whose session does not settle in time
  loses that sign-in's cycle; their next open asks again, unless the record wrongly says "own" (above): then the next
  sign-in does.

### The admin reset (break-glass)

> **Being replaced by one-time codes** (below): the quieter choice under Operations' "Give a code", kept while they are tested.
> Its flaw: it makes the surname a valid credential again, at the moment the account is least attended.

`resetMemberPassword` (`functions/auth-endpoints.js`):

- **Admin-only** — managers cannot reset. The target is checked against the server-owned roster (`processMembers`), never
  taken from the request.
- **Stamps `passwordStatus.resetAt` FIRST**, and a stamp it cannot write stops the reset — 503, nothing changed (invariant
  23).
- **A password write that throws is REFUSED or UNKNOWN** (`passwordWriteRefused`, `functions/account-lifecycle.js`). Only a
  short allowlist of codes proves nothing changed: then the stamp is put back (`restoreResetAt`) and the answer is a 4xx.
  Anything else may have landed, so the stamp stays and the answer is a 500 saying so, and that trying again is safe.
- **Every reset signs every device out** and tells the member on their own devices, never naming the password — **except when
  the admin ticks "Their phone is lost or stolen"**: then nothing is sent, because it would land on that phone, and every push
  record the account owns is deleted. The password is still the surname afterwards, so Operations asks the admin to have them
  sign in elsewhere promptly. Every word the Reset says is `operations-reset.js`.
- **Which admin did it is in the Functions log**, by sign-in address: every reset, one-time code given, Set up accounts run,
  leaver disabled and link rotation.
- **Nothing else overwrites a chosen password.** `setupRosterAuth` sets one only when it creates an account (stamping
  `resetAt` first, so a recreated account never inherits an old `passwordSetAt`) and otherwise only enables and disables —
  with two take-backs, each stamped first: an account at a roster email carrying no custom claims (registered from outside) is
  reset, renamed, enabled and signed out (`mustReclaim`, `functions/member-identity.js`); and a disabled leaver's account is
  reset, then given its own claims, before it is re-enabled, so a returning name never inherits an old password or tier.
- **It is a one-way door.** Members have chosen passwords, so a hosting revert to code that derives the surname would lock
  them out: the passwords are forward-fix only. The fallback is to reset a migrated member back to the surname; the reset is
  on the server so that it survives a hosting revert.

### One-time codes

`issueRecoveryCode` and `redeemRecoveryCode` (`functions/recovery-codes.js`; the rules, `functions/recovery-code-rules.js`). The
admin gives a locked-out member a code and the member sets their OWN password with it, so nobody is put back on a surname and
the admin never learns a working password. Operations' words are `operations-code.js`; the sign-in card's half is `login-code.js`.

- **The code** is ten characters from a CSPRNG (fifty bits), read aloud in groups, good for 24 hours and once. The admin sees it
  once; the server keeps a salted scrypt hash, so it needs no secret of its own. A second code replaces the first, which is how
  one is withdrawn. **It also ends when the password is set any other way after it was given** (`overtaken`): a reset, a lost
  phone's shut-out or the member's own change. The old code may be in a message on the phone that was lost.
- **Giving one changes nothing else**: the current password works until the code is used, because a request proves nothing about
  who sent it. **The exception is a lost or stolen phone** (`lostDevice`): the account's password becomes one nobody knows,
  stamped, signed out and its push records deleted, BEFORE the code exists.
- **`redeemRecoveryCode` is public, and the only public endpoint that changes a password.** It is bounded by five tries a code
  and `maxInstances: 3`. **There is no limit across everybody's codes**: five tries at fifty bits need none, and anybody could
  use one up to keep every locked-out member out. A try is counted by an increment, not a transaction, whose retries were slow
  enough to say which names had a live code.
- **Accepted:** names are public, so anybody can stop a live code with five wrong tries, and go on doing it. They gain nothing
  by it and the admin is told, but it becomes a way to keep somebody out once the old reset goes. And a reset that
  lands in the instant between a code being spent and its password being written can be overwritten by it.
- **A stopped code puts the member back in the reset queue**, marked `codeStopped`, and rings the admin's bell
  (`reportStoppedCode`). A mistyped code or a password the app would refuse costs no try.
- **It signs nobody in.** The member then signs in with their new password: the rules believe a `name` only on a password
  sign-in (19). Other devices are signed out, and told it was changed with a code, in case it was not them.
- **The switch is `RECOVERY_CODES_ENABLED`** in `functions/auth-endpoints.js`: `false` stops codes being given and used.

### Password migration status

`passwordStatus/{memberName}` (its fields: `DATA_MODEL.md`). `resetAt` is written by the Admin SDK alone; `passwordSetAt` by
the member's own client, and by the server when a one-time code is used.

- **Migrated** ⇔ `passwordSetAt` present AND not older than `resetAt` (`isPasswordMigrated`, `auth-identity.js`, the one tested
  source); no document means not migrated.
- **The rules**: read by the owner or the admin; a member may touch only `passwordSetAt`, pinned to `request.time`, so a wrong
  device clock cannot fake the order against the server's `resetAt`; never deleted.
- **Accepted**: `passwordSetAt` is client-written, so a member could mark themselves migrated while staying on the surname — a
  compliance gap rather than an escalation.
- Operations' **Account status** card (each member's work email, and their password as "✓ Own" or "Default"; "N/M own password"
  for the grade chosen) is the rollout's dashboard and C5's metric. **Read the C5 figure off `passwordStatus`**, never off a
  `staffContact.verified` field — none exists.

### The reset-request queue

"Can't get in?" on the sign-in card → `requestPasswordReset` → the admin's **Password Reset Requests** card and a targeted
push. A doorbell, not a recovery mechanism.

- **A Cloud Function**, because the person who needs it has no Firebase identity. In `resetRequests` no client may create or
  change a row; the admin alone may read and clear one.
- **It never resets a password.** An unauthenticated caller who could put a member back on the surname would undo their
  migration and sign them out everywhere. The admin acts on it: the human authenticates the ACTION.
- **How a public endpoint is bounded** (each reason is in `functions/reset-request.js`): the document id is the member name,
  so the collection can never exceed the roster; the name must be on the server-owned roster; no free text is stored; repeats
  within ten minutes are absorbed (`shouldRecordResetRequest`, which fails OPEN on a junk timestamp); `maxInstances: 3`; every
  roster name gets the same answer, no sooner than three seconds. What it needs first (a code, or Set up accounts) is the
  login check's answer as the admin reads it (`requestRemedy`), never kept on the row.
- **The link is always visible** under Sign in: a spurious request costs a row the admin clears, while a hidden link costs a
  member their access.
- **Accepted, not fixed: a request proves nothing about who sent it.** Anybody can file valid requests for every member, and
  acting on one with the older reset puts a member back on the surname and signs them out — the admin as an attacker's proxy.
  The card and its Tips say requests are unverified and to confirm with the member first. **Treat the queue as a notification, never as
  evidence** — `count` included — and a request is not proof of urgency. The real fix is App Check (Track D), or a server
  token only a genuine credential failure can obtain.
- **`CONFIG.PASSWORD_RESET_REQUESTS` only hides the link.** The endpoint's own switch is `RESET_REQUESTS_ENABLED` in
  `functions/auth-endpoints.js` (a 503) — a constant, because an incident switch must not depend on a read the incident might
  affect.
- **`maxInstances: 3` bounds cost, not rate**: about 240 requests can be in flight, so a flood can make Cloud Run refuse real
  ones — the only in-app recovery route. Accepted.
- **CORS is not a boundary here**: `cors: ADMIN_FUNCTION_ORIGINS` sets headers and calls `next()` whatever the Origin, and a
  non-browser caller sends none.
- **The admin's push is targeted, never a broadcast** (`sendTargetedPush`): it names who is locked out. It fails closed — no
  resolved target, an unowned subscription, no owner-stamped match: send nothing, with no fall-back-to-everyone branch. It can
  never fail the request (wrapped, swallowed, time-boxed); it fires only on a RECORDED request, at most one per five minutes
  (`shouldNotifyAdmin`); its headline states the queue depth, because one stable tag replaces the last
  (`buildResetRequestNotice`); its deep link (`operations.html#reset-requests`) only ever opens the card.
- **Rules the reviews left**: every network wait inside a request handler is time-boxed (a try/catch survives only a
  rejection); a page stylesheet never reaches into the shared login overlay (`e2e/auth.spec.js` holds its geometry equal on
  every page); sign-in statistics count only accounts on the roster (`summariseSignIns` takes an allowlist, and an empty one
  counts nothing); queue-card refreshes are queued, never dropped. Firebase's own `sendPasswordResetEmail` cannot stand in:
  the accounts are synthetic `@myb-roster.local` addresses that receive no mail.

### The claim tiers

Invariant 3 states the tiers; this is what each may write, and why. Any rule that thinks only in "owner versus admin" silently
locks out the middle tier.

| Tier | Source list | What they legitimately write |
|---|---|---|
| Admin | `CONFIG.ADMIN_NAMES` | Everything — overrides for any member, the three documents, the roster upload, account set-up. `CONFIG.MASTER_ADMIN` is one of them, not a claim: only they may save past the rest and days-in-a-row rules, or get the Error Log notice |
| Management | `CONFIG.MANAGER_NAMES` | Overrides (leave, absence, shifts) **on behalf of any member** — not the admin uploads or set-up |
| Staff | everyone else | Only their **own** overrides (`memberName()`, invariant 19) |

- **The `manager` bypass is load-bearing** — managers book leave, absence and shifts on behalf every day — and so is `admin`
  (on-behalf bookings, every `source: 'roster_import'` row). **Never grant managers `admin: true`**: it reaches the
  admin-only collections the tier exists to deny. A manager's token carries `manager` only after Set up accounts and a
  token refresh.
- **The server-owned lists carry all three tiers** (`functions/roster-members.json`, generated from `roster-data.js` — B4), so
  a tampered client payload cannot promote itself. Count tiers from that file: a manager's row is `hidden`, so no list of staff
  shows it, though the sign-in list does.
- **The risk sits in the privileged accounts**: a guessed staff password reaches only that member's own overrides; an admin's
  or a manager's reaches everybody's.

### Write isolation (B0–B3)

- **B0** — `ensureFirebaseSession` reports whether it established the member's NAMED account (`getFirebaseIdentity()` →
  `'named' | 'none'`, `firebaseSessionIsNamed()`, `getFirebaseAuthError()`; `session.test.mjs`). The pages read the store
  through `requirePage`.
- **B1** — the write pages refuse a claim-less session, and the client never creates an account itself. **Enforcement matches
  what a page writes** (`PAGE_POLICIES`): the Pay Calculator is soft because it writes only non-isolated counters and must
  work offline. Every active member needs a server account from Operations → Set up accounts, before their first sign-in
  (`/new-starter`). A session that cannot be re-established branches on `getFirebaseAuthError()`: a transient failure retries,
  then offers Retry and keeps the local session; a persistent one (`invalid-credential`, `user-not-found`) sends the member to
  the admin.
- **B2** — per-member `overrides` isolation, and the `manager` claim.
- **B3** — the strict cutover: no `!('name' in token)` escape on `overrides` create, update or delete.
  - **`writeWithClaimRetry`** (`firebase-client.js`) retries exactly once, only on `permission-denied` with a live
    `auth.currentUser`, after a forced `getIdToken(true)`; any other error, or a second denial, is re-thrown. Writes are
    re-runnable thunks, because a `WriteBatch` cannot be committed twice. Invariants 5, 21 and 22 govern it.
  - **`CLAIM_EPOCH` is armed to 3**: `refreshClaimsIfStale()` in `session.js`, gated by `myb_claim_epoch`, refreshes every
    device's token once. **Do not bump it unless deliberately forcing a fresh sweep.**
  - **Rollback: never re-add the `!('name' in request.auth.token)` escape, and never revert `overrides` to `request.auth !=
    null`** — Anonymous sign-in is still enabled in the project, so either re-admits anonymous writes to every member's
    record. A lockout after a claims change is a CLAIM problem: run Set up accounts, then let tokens refresh. A bad rules
    deploy rolls back only to the immediately previous version — **never past v24.23**, the member-claim binding (19).
- **No switch turns enforcement off, on purpose.** Once the rules refuse the sessions it would restore, flipping one produces
  silently failing saves. Rollback is reverting a release.
- **A5 — push subscriptions are per owner**: `savePushSubscription` stamps `owner = auth.currentUser.uid`; delete needs a
  matching `owner` or none at all (legacy documents stay deletable so a VAPID rotation can clean up; `fanOutPush`'s 410/404
  sweep removes orphans); create and update need `owner == request.auth.uid` when present, and update re-checks the EXISTING
  owner, so a session cannot take over another device's subscription by stamping its own uid.

### Shipping a rule that needs a claim

Almost every security change here shares one failure: **a write silently fails because the session is not the identity the rule
expects.** It is invisible from an installed phone.

1. **Migrate, don't cut over.** A rule that newly requires a claim ships permissive, accepting old and new sessions, and
   tightens after a forced token sweep.
2. **Deploy order**: the function first → re-provision (Set up accounts) → then the strict rule. `writeWithClaimRetry` can
   heal only a claim that already exists on the server.
3. **Never two silent-failure cutovers at once.** An isolation rollout and App Check enforcement both fail as "writes silently
   rejected"; overlap them and nobody can tell which locked a member out.
4. **Keep infrastructure out of an authorisation release** (the deploy identity, the Functions dependencies): bundling only
   widens the blast radius.
5. **A tightened READ rule ships client-first** (`RECOVERY_RUNBOOK.md` → "Tightening a read rule"); a rule that accepts a new
   field ships rules-first (CLAUDE.md → Workflows).
6. **Verify on the live URLs in a fresh private window**, across every role and a deliberately unprovisioned account — never
   from an installed phone.

### What "behind authentication" can mean

The phrase bundles three problems, and only one of them is enforcement:

| Layer | Can it go behind a sign-in? | What does it |
|---|---|---|
| **Data** — Firestore reads | **Yes, server-enforced** — the only real control | the read rules (`isMember()` or `admin`) |
| **Files** — Storage documents | **Not by any rules change** — members open a stored bearer URL or a short-lived signed one, neither of which the rules see | the delivery model ("The document files (E6)") |
| **Shell** — HTML, CSS, JS | **No** — static files on public hosting; a client gate is UX, never security | `auth-policy.js` (invariant 6) |

- **"The entire app behind authentication" is not achievable** on static hosting: say "all data behind a named session, plus a
  client gate so the UI matches". Without the read rule every byte would still be fetchable over REST.
- **No read rule may admit an anonymous session** (invariant 9), and today none is open (`allow read;`).
- **Firestore ORs every matching `allow`.** A tightening is not done while any broader rule still matches.
- **The exposure closed is outsider-with-URL, not colleague-to-colleague.** The member selector lets any member see any
  colleague's roster and leave, by design.

### Public by decision: the base roster

**The shipped JavaScript carries the base roster, and that is a deliberate classification** (owner, 4 Sep 2026). With no
session, anyone can read `roster-member-data.js` — every named member with their roster type and cycle position, plus join
dates, pro-rated leave entitlements, scheduled roster moves and bilingual contracts, where a member carries them — and
`roster-cycle-data.js`: enough to compute any named member's shift for any date. **The owner's decision is that this is not
confidential**: shift patterns are printed on the station's own rosters and shared freely.

- **The read closure protects the CHANGES to the roster, not the roster.** `overrides` (leave, absence, shift changes) is
  closed; the base shift beneath every unchanged day is public.
- **A field added to `teamMembers` is published the moment it ships.** `public-data-classification.test.mjs` holds an allowlist
  with a reason per field; anything that should not be public belongs in Firestore behind a claim, as `staffContact` is. A
  pattern is public; a payslip is not (`payroll-anonymity.test.mjs`).

### Search engines excluded (E0)

`X-Robots-Tag: noindex, nofollow` on Firebase Hosting, and a mirrored `<meta name="robots">` in every served page, so the page
says it wherever it is served from. `robots.txt` deliberately
**permits** crawling: a crawler blocked from fetching can never read the noindex. Guarded by `sw-asset-check.test.mjs`.

### The two-phase load (E1)

**Client preparation, NOT a security boundary** — it changed no rule and must never be cited as protection.

- **No user-facing path may await auth without a deadline, and every failure state needs a control, not just text.** Each path
  waits a bounded moment, then reads anyway and fails into something retryable.
- **Once access is granted the Calendar paints from its cache at once**, and never puts a sign-in round trip in front of data
  the device already holds.
  1. `reconcileRangeIntoCache` takes an `authoritative` flag (`override-utils.js`). A cache snapshot is a possibly stale
     subset, so it merges additively and evicts nothing — **the load-bearing detail**.
  2. `fetchOverridesForRangeFromCache` (`calendar-overrides.js`) reads with `getDocsFromCache`, is itself gated on Calendar
     access (a cache hit never consults the rules), and never sets the error chip: a cache miss is normal.
  3. `initInitialFetch`, which runs only after the grant, fires the cache read at once and awaits `authReady` for the server
     read.
  4. A generation guard (the first load's attempt tickets, `standing` in `calendar-initial-fetch.js`) stops a slow cache read
     overwriting a server read that already landed.
  5. The sync chip tracks the server read only.
- **The tap paths**: the Huddle subscription attaches only once a session exists, with its 8-second safety timeout started on
  invocation, because an `onSnapshot` that hits `permission-denied` is terminated, not retried; the document viewer awaits
  auth inside `openDoc()`; the drawer takes an `authReady` option (`calendarAuthReady` on the Calendar, `sessionReady`
  elsewhere). The viewers also wait on `calendar-doc-access.js` (`CALENDAR_DATA.md` 15).
- **Guarded by** `calendar-initial-fetch.test.mjs` (auth never resolves, and the cache read still paints) and
  `override-utils.test.mjs` (additive or authoritative).

### The local cache does not ask the rules

**Demonstrated on the emulator, not on production** (`git show 01ec1a5be2:experiments/firestore-offline-proof/README.md`):
cached `overrides` survive a reload, a browser restart, a rules tightening and the loss of the network, while the server read
of the same query is refused. A listener under denied rules emits the cached snapshot first and only then errors, and **a
denied listen does not evict the cache**. After a browser restart a cache read can return nothing, with no error, for two to
three seconds. Measured on SDK 12.16.0: re-run it from git before resting a new design on it.

So **closing a read rule protects the devices that had not already cached the data, and nothing else** — which is what
`calendar-overrides.js`'s own access gate exists for. And the 60-day expiry is this app's own construct (`SESSION_MS`), not
Firebase's: an offline member with a lapsed session is locked out by our overlay, a design problem and not a constraint
(`SECURITY_RELEASE_PLAN.md` → E4).

### The document files (E6)

`storage.rules` admits only the admin to direct Storage reads. Members open the permanent tokenised `storageUrl` stored in
Firestore, or a short-lived signed URL from `getDocumentUrl`, and **both bypass the rules entirely**: anyone who ever held a
permanent one keeps access until the object is deleted or rewritten.

- **The documents are behind the sign-in** (owner, 7 Sep 2026: the Daily Huddle, the Weekly Retail Circular and the Marylebone
  Newsletter must not be visible without signing in). The viewers open on the full grant only and refuse the read at source,
  so the local cache cannot answer it (`calendar-doc-access.js`); a tap made while locked is HELD and finished when access
  arrives. Gating the document READS alone protects nothing, because the bearer URL is the control.
- **Retention bounds a leak**: both sweeps DELETE the Storage object — Huddles at 3 months (`pruneOldHuddles`,
  `functions/huddle-retention.js`), Circulars and Newsletters at 6 months (`pruneOldDocs`, `doc-retention.js`). Three gaps
  remain: the Circular and Newsletter sweep runs after an UPLOAD, not on a schedule; it refuses to run with no server time;
  and a partial prune ORPHANS the object (Firestore first, then Storage, because the reverse leaves a broken link), still
  serving its bearer URL.
- **A third party fetches these documents.** A Word document opens through Microsoft's Office Online viewer
  (`officeViewerUrl`, `storage-utils.js`), which fetches it server-side: an authenticated `getBlob` would break `.docx`
  viewing outright, and nobody can claim "the documents are behind authentication".
- **Decided 19 Sep 2026 (owner): the Office viewer stays and is handed a 15-minute signed link.** `getDocumentUrl`
  (`functions/documents.js`; the rules in `functions/doc-url-core.js`) signs a read URL for the latest document of a named
  KIND. **Converting `.docx` to HTML was refused** (it degrades a designed Circular) **and so was requiring PDF** (a manual
  export on every weekly issue, for ever). **This does NOT remove Microsoft** — the window bounds this app's leak, not any
  copy Microsoft keeps. The stored permanent link stays as the fallback (owner, 7 Oct 2026 — `DECISIONS.md`).
- **Deploy prerequisite**: signing needs `roles/iam.serviceAccountTokenCreator` on the runtime service account, granted to
  ITSELF (`RECOVERY_RUNBOOK.md` → 5b). Without it every call answers 503, which the client treats as "use the stored URL" — a
  silent degrade, not a dead button.
- **Rotation** (Operations → Document links, `rotateDocumentLinks`, rules in `functions/doc-link-rotation.js`): rewriting the
  objects turns "whoever ever held a URL" into "whoever held one since", and it is the only thing that reaches an orphaned
  object. Last run by the owner on 27 Nov 2026 (`ARCHITECTURE.md` EXC-007).
- **A notification cannot be broken by any rule change**: `fanOutPush` builds it with the Admin SDK, and nothing on the way to
  the lock screen reads Firestore or asks for auth.

---

## Dependencies

```
Any protected page
 ├─ login-overlay.js     the sign-in surface and its core
 ├─ session.js           local session + the Firebase identity chain
 ├─ auth-state.js        the observable identity store (auth-state-core.js holds the reducer)
 ├─ auth-policy.js       page × status × role → what to SHOW
 ├─ password-force.js    the one post-login overlay
 └─ claim-retry.js       every write, wrapped
```

Changing any of these changes **every page at once**, the Calendar included — see CLAUDE.md → *Change impact*.
