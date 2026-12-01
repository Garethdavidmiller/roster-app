> **ARCHIVE — settled history, not kept current.** This is sections of `docs/OPERATIONS_REFERENCE.md` whose work is done, moved on 1 Dec 2026. It is never the authority for how
> the app behaves today: the live document is. See `docs/archive/README.md`.

# OPERATIONS_REFERENCE.md — archived sections

## The staff PIN (retired)

**Retired 23 Nov 2026 (owner).** The shared four-digit staff PIN no longer opens anything: the Calendar
and Trains open only to somebody signed in under their own name. Why, and the three releases that remove
it: DECISIONS.md → "The staff PIN retired".

**A phone still holding a PIN session** is signed out the next time it opens the Calendar or Trains, and
its sign-in card says the PIN has been retired and to sign in with their own name (asking the admin if
they have no login). Nothing needs doing on the phone.

**Somebody who used the PIN and has no login:**

- **On the roster** — they already have an account (password their surname until they set their own).
  If they have never signed in, check Operations → Staff Login Accounts; a new starter follows
  `/new-starter`.
- **Not on the roster, but needs to read it** (another team, a manager with no shifts) — an Other Staff
  login: "Adding an Other Staff login", above.
- **Forgotten password** — "Can't get in?" on the sign-in card ("Locked-out member → reset request
  queue", above).

### The server release — what it removed

The rules accept the `calendarViewer` claim nowhere (a token still carrying it is refused everywhere,
like an anonymous one, and `viewerAttempts` has no rule, so every client is refused it); the
`unlockCalendarViewer` function, its throttle and lockout notice, the `CALENDAR_VIEWER_PIN` binding, the
viewer door in `getDocumentUrl` and the Operations PIN-lockout card are deleted. The Functions workflow's
`firebase deploy --only functions --force` deletes a function `index.js` no longer exports, so nothing is
deleted by hand; `firebase functions:list --project myb-roster` confirms `unlockCalendarViewer` is gone.

**Kept until the cleanup release:** `functions/retired-viewer-account.js`, so Set up accounts, the leaver
sweep, a reset and the notices never adopted the shared account while it existed, and the client's
teardown of a leftover PIN session. Both went in the cleanup release (27 Nov 2026).

### After the server release — the manual steps (DONE, 26 Nov 2026)

The owner's, once **Deploy Firebase Functions** and **Deploy Firestore/Storage rules** had both finished
for the server release, in this order. Steps 1–3 were done on 26 Nov 2026 — the secret through Google
Cloud → Secret Manager, destroying its versions; step 4 is still the owner's choice:

1. **Delete the `calendar-viewer` account** — Firebase console → Authentication → Users → the account
   with uid `calendar-viewer` → Delete. Any session still open on it ends at its next token refresh.
2. **Destroy the secret** — `firebase functions:secrets:destroy CALENDAR_VIEWER_PIN --project myb-roster`.
   That destroys the latest version; `firebase functions:secrets:get CALENDAR_VIEWER_PIN --project myb-roster`
   lists any left, or delete the whole secret in Google Cloud → Secret Manager.
3. **Purge `viewerAttempts`** — Firebase console → Firestore → `viewerAttempts` → Delete collection (or
   `firebase firestore:delete viewerAttempts --recursive --project myb-roster`). Nothing reads it any more.
4. **Consider turning off Anonymous sign-in** — Authentication → Sign-in method → Anonymous. Nothing signs
   in anonymously and the rules refuse it, so this only removes it at source; check in a private window
   afterwards that the Calendar still loads (KNOWN_LIMITATIONS.md → "The member claim").
5. **Keep** `roles/iam.serviceAccountTokenCreator` on the runtime service account: `getDocumentUrl` needs
   it (RECOVERY_RUNBOOK.md project facts).

Then the **cleanup release** (27 Nov 2026) removed the client's transition code and
`functions/retired-viewer-account.js` — after step 1, because until the account was gone a session on it
could still exist. `calendar-viewer-parity.test.mjs` keeps every piece of it from coming back.

**Never write the PIN's value anywhere** — not in a doc, a commit, a ticket or a test.

### The one-off New link push, before the vote — sent, and removed

**Sent at 18:00 on Thursday 26 November 2026** to the people the New link page lets in ("🔁 New link — vote coming
soon"), and removed in the next release once it had gone (27 Nov 2026): the function, its push type, its tag's
time-to-live and the server's `newlinkAudience` list. The Functions deploy deleted the function (`--force`). What it
reached is in its send record, `oneOffPushes/newlink-vote-2026` (DATA_MODEL.md), which the console can delete when
it is no longer wanted. The New link page stays a page a notification may open (`SAFE_NOTIFICATION_PAGES`), so a tap
on that notification still lands there. The way it was built — targeted, date-guarded, claimed once — is in git
history for the next one-off push.
