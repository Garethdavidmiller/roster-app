# Operations Reference — Marylebone Roster

*Last updated: December 2026 — v30.80 · Updated every 0.10 version*

How the app is run day to day: the steps and facts an operator or an editor needs. What changed at which
version is in git, not here.

---

## Huddle ingest — full detail

### Firebase Storage

Files are stored at a **versioned** path, `huddles/YYYY-MM-DD-{uploadId}.pdf` (or `.docx`), recorded in the
document's `storagePath`. The random suffix lets a re-upload for the same date write the new object before the
old one is deleted, so nothing is orphaned or raced. Documents with no `storagePath` used the fixed
`huddles/{date}.{fileType}`; the cleanup falls back to it.

**Storage URL strategy:** `storageUrl` holds a permanent `firebaseStorageDownloadTokens` URL, never a signed
one — GCS caps v4 signed URLs at 7 days, short of the 3-month retention. Members open a 15-minute signed link
from `getDocumentUrl` when one can be minted, else the stored URL (AUTH_AND_SESSIONS.md → "The document files (E6)"):
```
https://firebasestorage.googleapis.com/v0/b/{bucket}/o/huddles%2FYYYY-MM-DD-{uploadId}.pdf?alt=media&token={uuid}
```

**Auto-prune:** after every successful `ingestHuddle` run, `pruneOldHuddles()` (`functions/huddle-retention.js`)
deletes Huddles older than 3 months (`HUDDLE_RETENTION_MONTHS`; Circulars and Newsletters keep 6, below). It
re-reads each document in a transaction, leaves it alone if its `storagePath` has moved, and deletes only that
version's object. `sweepHuddleOrphans` reclaims other objects only when over a day old and named by no live
document. A failure never blocks the upload.

### Firestore — `huddles` collection

Document ID = `YYYY-MM-DD` (the London date). Fields: **`docs/DATA_MODEL.md` → huddles**. `uploadedBy` is
`"power-automate"` for the flow and a member name for an upload by hand. `htmlContent` (the DOCX as HTML,
mammoth.js) is absent for a PDF, for a conversion over `MAX_HUDDLE_HTML_CHARS` (200,000 characters), for a Word
file over 2 MB (`MAX_DOCX_CONVERT_BYTES`, `functions/huddle-ingest.js`) and for a failed conversion; the viewer
then offers the file.

### Cloud Function — `ingestHuddle` request format

```
Headers:
  Authorization:      Bearer <HUDDLE_SECRET>
  Content-Type:       text/plain
  X-Huddle-Date:      YYYY-MM-DD
  X-Huddle-Filename:  original-name.pdf   (or .docx)

Body:
  Raw base64-encoded file content — plain text, no JSON wrapper
```

- **Why a plain-text body:** Power Automate silently truncates a large base64 string substituted into JSON.
- **Body reading:** `req.rawBody` first, then streaming. Never add an Express body-parser — it consumes the
  stream.
- **File type** comes from the `X-Huddle-Filename` extension, never `Content-Type` (`text/plain` for both).
- **A 500 does not always mean nothing was stored.** The function reads back a record whose write lost its
  answer and, finding its own upload, finishes as usual. Only if Firestore stays unreachable does it answer 500
  with the Huddle possibly in the app — and nobody told, because Power Automate's retry finds the record and
  stays silent as a re-send.

### Secret setup (one-time, requires firebase-tools)

```bash
firebase login
firebase use myb-roster
node -e "console.log(require('crypto').randomUUID())"   # make a secret
firebase functions:secrets:set HUDDLE_SECRET            # paste it
cd functions && npm install
```

To find it later: Google Cloud Console → Security → Secret Manager, project `myb-roster`.

### Power Automate flow — "huddle ingest"

Uses the **HTTP** (Premium) connector — not "Send an HTTP request (Office 365)". **Trigger:** "When a new email
arrives (V3)" on the Huddle mailbox, filtered to emails with attachments. **DOCX is preferred** — it converts to
HTML and draws inline in the app (a Huddle uploaded by hand is converted in the browser, under the same two
caps); PDF is the fallback. The choice is an attachment-type check, never a time of day.

```
Trigger: new email with attachment
│
├── Compose: London_time
│   convertTimeZone(triggerOutputs()?['body/receivedDateTime'],
│                   'UTC', 'GMT Standard Time', 'yyyy-MM-dd')
│
├── Set variable: huddleDate  ← outputs('London_time')
│
├── Filter array: find_docx
│   From: triggerOutputs()?['body/attachments']    (expression tab)
│   Condition: item()?['contentType']              (expression tab)
│              is equal to
│              application/vnd.openxmlformats-officedocument.wordprocessingml.document
│                                                  (value tab)
│
└── Condition: DOCX found?
    greater(length(body('find_docx')), 0)          (expression tab)
    │
    ├── YES branch — send the DOCX:
    │   ├── Compose: huddle_bytes
    │   │   body('find_docx')[0]?['contentBytes']  (expression tab)
    │   │
    │   └── HTTP action (Premium)
    │       Method: POST
    │       URI: https://europe-west2-myb-roster.cloudfunctions.net/ingestHuddle
    │         (value tab)
    │       Headers:
    │         Authorization     →  Bearer <paste secret here>              (value tab)
    │         Content-Type      →  text/plain                              (value tab)
    │         X-Huddle-Date     →  @{variables('huddleDate')}             (value tab)
    │         X-Huddle-Filename →  @{body('find_docx')[0]?['name']}       (value tab)
    │       Body: @{outputs('huddle_bytes')}                               (value tab)
    │
    └── NO branch — try PDF fallback:
        ├── Filter array: find_pdf
        │   From: triggerOutputs()?['body/attachments']  (expression tab)
        │   Condition: item()?['contentType']            (expression tab)
        │              is equal to
        │              application/pdf                   (value tab)
        │
        └── Condition: PDF found?
            greater(length(body('find_pdf')), 0)         (expression tab)
            │
            ├── YES branch — send the PDF:
            │   ├── Compose: huddle_bytes_pdf
            │   │   body('find_pdf')[0]?['contentBytes'] (expression tab)
            │   │
            │   └── HTTP action (Premium)
            │       (same structure as DOCX branch)
            │       X-Huddle-Filename → @{body('find_pdf')[0]?['name']}   (value tab)
            │       Body: @{outputs('huddle_bytes_pdf')}                   (value tab)
            │
            └── NO branch — no suitable attachment, do nothing
```

### Critical Power Automate gotchas

1. **Expression tab or value tab** — the wrong one silently breaks the flow. The tree above marks every field.
   In a value-tab field, a dynamic value is written `@{expression}`; do not switch tabs for it.
2. **A filter array returning nothing — the most common failure.** `body('find_docx')[0]` on an empty result
   throws "array index 0 cannot be selected from empty array", so never reference `[0]` outside a condition that
   guards it. Check that the condition's left side is on the **expression** tab, that the 71-character DOCX type
   is copied exactly, and that "From" is `triggerOutputs()?['body/attachments']` directly.
3. **London timezone.** The Compose action must be named `London_time` (a space causes `InvalidTemplate`),
   `'GMT Standard Time'` keeps its spaces, and the expression **must include `'yyyy-MM-dd'`**: without it every
   request fails `ingestHuddle`'s date check with a 400, silently.
4. **The HTTP body** cannot reference a Compose action by name inside its own inputs: prepare the value in a
   separate Compose action first.

### Huddle notification tap behaviour

**The route.** The service worker's `notificationclick` **re-bases the payload's page and hash onto its OWN
scope** (`registration.scope`), then uses `focusedClient.navigate()` or `clients.openWindow()`. The function sends
one `STAFF_SITE_URL`. **Never fall back to the bare origin** — a 404 for an install under a path. On load, or on
`hashchange`, `calendar-huddle-viewer.js` runs `_triggerAutoOpen(huddle)`. The drawer's **Daily Huddle** row uses
the same `#huddle` hash, **except for a Huddle that opens as a file** (a PDF, or a Word document the app could not
convert): the drawer opens that in one tap (owner, 11 Dec 2026), because a drawer tap IS a gesture. It decides from
what this device last heard (`huddleOpensAsFile`, doc-dates.js); a read that finds a converted Huddle after all
closes the tab and opens the viewer (nav-latest-doc.js).

**Two render paths inside `_triggerAutoOpen` — do not unify:**

| `htmlContent` | A notification tap (and the drawer's row, except as above) |
|---------------|--------------------------------------------------------------------|
| Present | Sanitised HTML inline in the viewer |
| Absent | A "📄 Open Huddle" button (`#huddleOpenFileBtn`), which calls `window.open(url, '_blank', 'noopener')` with the signed URL minted when the button was drawn — or the stored `storageUrl` if none has arrived, or if the signed one names a different file than this Huddle's `storagePath` |

**Why the button.** A notification tap gives the page no user activation, so `window.open` is pop-up-blocked, and
`location.href` would take the installed app's window to another origin. The button IS a gesture, and Back returns
to the app. **Never a direct `window.open`/`location.href` at open time.**

**Behind a sign-in (owner decision, 7 Sep 2026).** The notification carries no document content; the viewers
consult `calendar-doc-access.js`. A tap on a locked device waits for the Calendar's access decision, then lands on
the sign-in card with the tap HELD ("Sign in to read the Daily Huddle"), and signing in opens the Huddle; no read,
cached or live, is issued while locked. A read-tightening like this ships client-first, then the rules.

**The Huddle is not printed (owner decision, 7 Sep 2026).** Printing with the viewer open gives a short notice: the
viewer is `position: fixed`, so a long plan would reach paper cut short with nothing saying so. A PDF Huddle in the
browser's own viewer prints like any file.

**Push notifications paused?** If `HUDDLE_PUSH_PAUSED` is `true` in `functions/documents.js`, ingestion succeeds
but no push is sent. To re-enable: set it to `false`, redeploy Functions, and check `STAFF_SITE_URL`
(`functions/index.js`) is the bare `https://myb-roster.web.app`.

**Did a broadcast reach anyone?** Cloud Logging, for the sending function (`ingestHuddle` or `onHuddleCreated`,
`onCircularCreated`, `onNewsletterCreated`): `Fan-out complete — N of M subscription(s) accepted`, then
`… — N subscription(s) accepted`, or the warning `… — no subscription accepted it`. Accepted means the push service
took it, not that a phone showed it.

---

## Weekly Roster Upload — full detail

**The contract — every defence against a week on the wrong days, what a blank cell means, each review state with its
reason — is `.claude/rules/roster-import.md`. Read it before changing anything in the import.** This section is the
request/response reference and the pipeline in outline.

### Cloud Function — `parseRosterPDF`

- **Region:** `europe-west2`.
- **Auth:** `Authorization: Bearer <idToken>` from `auth.currentUser.getIdToken()`, with the admin claim. There is
  no shared roster secret.
- **CORS:** `cors: ADMIN_FUNCTION_ORIGINS` (`functions/index.js`), defence-in-depth on top of the token; add any new
  hosting domain there. (`ingestHuddle` keeps `cors: false` — server-to-server.)
- **Usually no AI at all:** where the grid places every member, the cells are read by fixed rules
  (`functions/roster-grid-read.js`). One unplaced name, a day header not read Sunday to Saturday, or one row
  matched by two members (`buildCellTable`) sends the whole document to the AI, which is given the PDF itself
  because extracted text loses the columns.
- **AI model and settings:** `MODEL_REQUEST` in `functions/roster-prompt.js`, whose header holds the reasoning
  (why thinking stays off, why the model ID is complete as written, why a newer API version is a migration). One
  non-streaming `messages.create`, `timeoutSeconds: 120`; `index-endpoints.test.mjs` pins the shape; a refusal is
  reported as a decline (`DECLINED_ERROR`). **Thinking through streaming failed in production** (v16.27): do not
  re-enable it.

**Request format:**

```
Headers:
  Authorization:   Bearer <Firebase ID token>
  Content-Type:    text/plain
  X-Week-Ending:   YYYY-MM-DD  (must be a Saturday — validated server-side)
  X-Roster-Type:   cea | ces | dispatcher

Body:
  Raw base64-encoded PDF content (same pattern as ingestHuddle)
```

**Response format:**

```json
{
  "weekEnding": "2026-04-04",
  "rosterType": "cea",
  "dates": ["2026-03-29", "2026-03-30", "2026-03-31", "2026-04-01", "2026-04-02", "2026-04-03", "2026-04-04"],
  "crossCheck": "complete",
  "missingMembers": [],
  "duplicateMembers": [],
  "choices": {},
  "geometry": { "status": "complete", "checked": 28, "total": 28, "pagesRead": 2, "pagesRejected": 0 },
  "geometryRefused": [],
  "parsed": [
    {
      "memberName": "G. Miller",
      "shifts": {
        "2026-03-29": "RD",
        "2026-03-30": "RD",
        "2026-03-31": "06:00-14:00",
        "2026-04-01": "RDW|14:30-22:00"
      }
    }
  ]
}
```

- **`crossCheck`** — `"complete"` (every member re-verified against the AI's second, column-by-column reading; the
  same model, PDF and call, so **not** an independent witness), `"partial"`, `"unavailable"` (no usable
  `columnScan`), or `"not-applicable"` where the grid's own cells were read. The review shows a note for the middle
  two.
- **`missingMembers`** — members of this `rosterType` with NO row (a dropped row OR a genuine absence), listed on
  the review.
- **`duplicateMembers`** — members with MORE THAN ONE row (`repeatedMembers`, `functions/roster-prompt.js`). The
  first non-empty row is used and the review asks the admin to check each. Absent from an older response = none.
- **`choices`** — the two candidate readings for each cell the cross-check flagged, keyed `"memberName|date"`.
- **`geometry`** — the grid witness, which IS independent (the file's coordinates, not the model): `"complete"`,
  `"partial"` (the unmatched are named in the Functions log) or `"unavailable"` (no grid, no text layer,
  `pdfjs-dist` absent, or nobody matched).
- **`geometryRefused`** — names whose rows the witness refused (a claim in an empty cell). Such a row starts
  unticked and counts toward the three-member breaker; its cells are already `UNKNOWN|…` in `parsed`.
- **A sheet for another week** — `409 { "error": "This roster is for the week ending Saturday 12 September 2026, but you chose the week ending Saturday 5 September 2026. Choose the week this roster is for and upload it again.", "sheetWeekEnding": "2026-09-12" }`,
  shown after "Couldn't read the roster:". A PDF printing two different weeks is refused with "Upload one week's
  roster at a time." No heading read refuses nothing; the log says "the sheet's own week was not checked: …".

### What the roster codes mean (do not weaken without testing)

`normaliseShift` (`functions/roster-parse-helpers.js`) reads every cell. The AI's table, `SHIFT_VOCABULARY` in
`functions/roster-prompt.js`, is held to it in both directions by `roster-prompt-parity.test.mjs`. What each code
becomes, and why: `.claude/rules/roster-import.md`.

### Review pipeline

1. **`computeCellStates`** (`roster-review-states.js`) classifies each day. A member whose rows look a day out
   starts UNTICKED; three drifting the same way refuse the whole read.

   | State | The day | What Save does |
   |---|---|---|
   | MATCH / COVERED | the PDF matches the base roster / the saved record | nothing; not a change |
   | DIFF | differs from the base (a weekday RDW at the base hours included) | writes it — pre-ticked, except on 25 and 26 December from 2026 |
   | CONFLICT | a manual record differs from the PDF | "Keep saved" (the default) writes nothing; "Use new roster" replaces it |
   | REMOVE_IMPORT | an earlier import whose day now matches the base | DELETES it ("Back to normal") and writes nothing, so a later base change is not masked |
   | GUARDED | the app's rules refuse to record what is printed | shown, never written. An absence on a base rest day ASKS "Was it a swapped working day?": only "Swapped — record it" writes; "Rest day — leave it" clears an earlier upload's record; unanswered writes nothing |
   | UNREADABLE | the cell could not be read (`UNKNOWN\|`) | nothing until the admin picks one of two readings, or enters the shift (`roster-entry-control.js`) under the same guards as a parsed value |

2. **`renderReviewTable`** draws a card per person under a plain-language summary of what Save will do. **The
   original PDF is offered as a DOWNLOAD, not a new tab**: a blob: document inherits the page's CSP, whose
   `object-src 'none'` blocks Chrome's PDF viewer. Its object URL is made at CLICK time and revoked on a timer (an
   immediate revoke cancels the download on Android).
3. **`saveRosterWrites`** (`roster-import-save.js`) writes in parts of up to 450, each with
   `source: 'roster_import'`, the type from `shiftValueToOverrideType` (`roster-cell-rules.js`) and `RDW|` stripped
   to the plain time. A part that only adds is a plain batch. A part that DELETES a record is one transaction,
   refused — writing nothing, naming the days — when that record changed after the roster was read; the review then
   reads the week again and unchanged rows keep their answers (KNOWN_LIMITATIONS.md → "Two editors on one day").

---

## Weekly Retail Circular and Marylebone Newsletter — full detail

Two document flows with identical mechanics: the admin uploads a PDF or Word (.docx) file on Operations, and staff
open the latest from the drawer. One upload engine: `documents-client.js`. Fields, access and paths:
`docs/DATA_MODEL.md` → circulars.

**The Newsletter's ☰ button shows only while its latest issue is under six weeks old** (owner, 14 Nov 2026;
`newsletter-recency.js`; DECISIONS.md → "The Newsletter button follows its latest issue"). **Set the date to the
issue date**: the six weeks count from it. A recent upload appears on the uploading device at once and on others at
their next Calendar open; an older issue is filed but never offered, and the receipt says so. Its notification opens
it whatever its age (`#newsletter`).

### Upload flow (admin, Operations page)

1. Operations → expand **Weekly Retail Circular** or **Marylebone Newsletter**.
2. Choose the date (capped to today; only the Huddle's card allows tomorrow — `maxDateOffsetDays`, `doc-upload.js`).
3. Choose a PDF or Word (.docx) file and press **Upload**.
4. `uploadCircular` / `uploadNewsletter` write the file to a versioned path (`circulars/{date}-{uploadId}.{ext}`,
   `newsletters/…`), upsert `circulars/{date}` / `newsletters/{date}` with `{ date, storageUrl, storagePath,
   fileType, uploadedAt, uploadedBy }`, delete the previous file only after that commit, and start the prune
   without waiting for it.

A re-upload for the same date replaces both. The **Huddle's** card asks first when one is already filed for the
chosen date: the flow files the evening's Huddle, the next day's plan, under the day it ARRIVED
(`huddleReplaceQuestion`, `doc-dates.js`). Documents with no `storagePath` are found through `legacyDocPath`, using
the OLD document's own `fileType`.

### 6-month auto-prune

`pruneOldDocs` in **`doc-retention.js`** is the browser's only destructive operation on shared data — read its header
first:

- **It needs SERVER time** (the just-written document's `uploadedAt`) and skips the sweep without it. Never a client
  clock: a device running months fast would delete current documents.
- It deletes documents dated before `sixMonthCutoffISO` (`storage-utils.js`), never the date just uploaded, and
  **only what it read**: each delete re-reads in a transaction and stands down if the `storagePath` has moved. The
  Storage object goes only after that commit. A failure never blocks an upload.
- It is not scheduled: if uploads stop, nothing prunes (KNOWN_LIMITATIONS.md → "The document FILES are protected by a
  bearer URL, not by auth").

### Staff access flow

1. A visitor without access (`canReadDocuments()`) is asked to sign in, and no tab opens.
2. A blank tab is opened **synchronously** in the click (`window.open('', '_blank')`) — required on Safari/iOS.
3. The latest document is read, and a signed URL requested from `getDocumentUrl` in parallel, against an 8 s budget
   (`DOC_FETCH_BUDGET_MS`). The tab goes to the signed URL, or to the stored `storageUrl` when none came or it names
   a different file (`resolveDocumentOpenUrl`); a `.docx` through Microsoft's Office Online viewer
   (`officeViewerUrl`). With no document, or a failed read, the tab closes and a lightbox says so.
4. Repeat taps are ignored while a fetch is in flight (`_docFetching`).

## Document links — replacing every old copy

Every Huddle, Circular and Newsletter file has a permanent download link (`storageUrl`) carrying a key: whoever holds
a copy — a browser's history, a forwarded message, Microsoft's Word viewer — opens the file with no sign-in
(ARCHITECTURE.md EXC-007). **Operations → Document links** gives every file a new key, and every old copy stops
working at once. Staff notice nothing. Last run by the owner on 27 Nov 2026.

**When:** a document link has been shared somewhere it should not be.

**How:**
1. Operations → **Document links** → **Check the links**. This only counts. An unused file from the last day keeps
   its link (its document may still be saving).
2. **Replace the links**, then confirm.

| The card says | It means | Do |
|---|---|---|
| Done. N files have new links | every old copy of those links is dead | nothing |
| N files couldn't be changed, and their old links still work | a write failed | press Replace again — safe |
| N files changed while this ran | an upload, or a run in another tab, landed mid-run; those files were left alone | Check again, and Replace if it is offered |
| N documents' links no longer open their files | each names a key its file no longer carries (saved after a run took it away). Staff still open the document through the 15-minute link; only the fallback is broken | press Replace |
| N documents whose links no longer opened their files now have working links | the run mended them | nothing |
| N files from the last day aren't used by the app, so their links were left working | an upload may still be saving the document that names them | Check again tomorrow, and Replace if it is offered |
| N files are left as they are, old links and all | a stored link this cannot read may open them | the unreadable links need looking at in a session; the card cannot fix them |
| N files couldn't be checked, so it isn't known yet whether there is anything to replace | the check could not read those files' keys | Check again in a minute |
| It isn't known whether it finished | the answer was lost | press Replace again — safe |
| Couldn't read the documents, so nothing was changed | the records or the file listing could not be read | try again in a minute |
| Couldn't replace the links: the request was never sent | the page could not get the admin's sign-in token | check the connection, then press Replace again |
| Couldn't check the links: the server answered 404 | `rotateDocumentLinks` is not deployed | check the latest "Deploy Firebase Functions" run, then Check again |

**Why pressing it twice is safe:** `functions/doc-link-rotation.js`. **Logs:** one counts-only line per run in the
`rotateDocumentLinks` function log.

---

## Firebase Auth — full detail

### Email and password convention

| Display name | Firebase email | Firebase password |
|---|---|---|
| G. Miller | g.miller@myb-roster.local | miller |
| C. Francisco-Charles | c.franciscocharles@myb-roster.local | franciscocharles |
| L. Atrakimaviciene | l.atrakimaviciene@myb-roster.local | atrakimaviciene |

The `@myb-roster.local` domain is synthetic: nothing receives mail there.

**Three copies of the email rule, kept equal:** `nameToEmail` / `normaliseSurname` in `auth-identity.js`, the CommonJS
twin in `functions/roster-parse-helpers.js`, and `memberEmailFor` in `firestore.rules` — a mismatch with the rules
copy locks that member out. `surname-parity.test.mjs` pins the first two, the whole-roster test in
`firestore.rules.test.mjs` the third. The rules engine's `lower()` lowers A–Z only, so `memberEmailFor` maps İ
(U+0130) and the Kelvin sign (U+212A) by hand.

**The default password:** the surname, lowercase, letters only, **padded to at least 6 characters by repeating it**
(`"tuck"` → `"tucktu"`): `surnamePassword` in `auth-identity.js`. The client never CREATES a missing account: only
Operations → Set up accounts does.

**Chosen passwords:** a member can set their own in Settings → Password, after which the surname no longer works for
them. How sign-in tries the two, and the migration stamps: AUTH_AND_SESSIONS.md → "The gated dual-attempt" and
"Password migration status".

**Admin break-glass — Operations → Account status → Reset** (`resetMemberPassword`) sets the password back to the
surname and signs the member out everywhere. There is no self-service reset by email.

- **A DISABLED account is refused**: its request row says "Account disabled — run Set up accounts", which re-enables
  it on the surname default.
- **The member is told** on their own devices — `🔑 Password reset — set a new one`, never the password — unless the
  phone is lost (step 5 below). If no notice reaches them, the reset still stands and Operations says so: **tell them
  yourself**, because they have been signed out everywhere with no idea why.
- **Signed out means signed out:** every device must then type a password (AUTH_AND_SESSIONS.md 23).

### Locked-out member → reset request queue

Design and accepted risks: `AUTH_AND_SESSIONS.md` → "The reset-request queue".

1. **Member** taps "Can't get in?" under Sign in → `requestPasswordReset`, the only public unauthenticated endpoint.
2. **Function** upserts `resetRequests/{memberName}` — `requestedAt`, `count`, `provisioned`, `disabled`. The name
   must be on the server-owned roster, and **no free text is ever stored**.
3. **Admin push** — a recorded request (never a throttled repeat) sends `🙋 Reset requests — N waiting` to the
   **admin's devices only**, opening `operations.html#reset-requests`. A burst within five minutes rings once. The
   push is a courtesy; the row is the doorbell.
4. **Admin** acts in Operations → Password Reset Requests (Reset, or **Set up accounts** where the row says *No
   account yet* or *Account disabled*), then clears the row. **A request proves nothing about who sent it** — confirm
   with the member first.
5. **The member is told, on their own devices** (above), opening `settings.html` at the Password card. In the
   response, read **`notified`** beside `revoked` and `stamped`: the password has already changed, so a push failure
   never means the reset failed.

   **A lost or stolen phone: tick the box.** "Their phone is lost or stolen" (unticked by default) sends no notice —
   it would land on that phone's lock screen — and deletes every push record the account owns; the result says so, or
   says the records could not be removed and to reset again with the box ticked. **Tell the member yourself**, and
   ask them to sign in on another device and choose a new password promptly: until then the password is the surname,
   which the sign-in card names, so whoever holds the phone could type it too.

### Sign-in statistics

Operations → Usage → **People using the app** is an **exact** count of people, from `getSignInStats` (admin-only),
which reads Firebase Auth's own records and returns integers only. It covers the current server-owned roster minus the
admins. **Active in the last 7 / 30 days** is the later of an account's last sign-in and its last token refresh, so a
member who stays signed in still counts. `neverSignedIn` is the actionable figure. **Notifications on** counts
`pushSubscriptions` records (devices, not people; the admin's left out) and how many are Apple devices.

---

## The Error Log card — one row a fault (v28.80)

The same page and message are **one row**, saying how often and by how many people, with the devices and where it ran
(the record's `context`). **Resolve on the row resolves every report of it**; a resolved fault that comes back is a
new row. Details folds each report's time, person, device and version, and the stack (line numbers are the published
file's: `strip-comments.mjs --line`). Copy details never carries a name. Grouping: `groupClientErrors`
(`client-errors.js`); card: `operations-errors.js`.

## The Error Log notification (the admin's phone only)

When new entries reach the Error Log, the admin's phone is told once — `🐛 Error Log — 3 new`, "1 error and 2 slow
saves. Tap to open the Error Log." — opening `operations.html#error-log`. Owner's request, 13 November 2026 ("only for
my login the master admin").

- **Who gets it:** the name in `roles.admin` of `roster-members.json`, on an enabled account with the `admin` claim,
  on each device where that login turned notifications on (on an iPhone, only in the installed app). Sent with
  `sendTargetedPush`, never `fanOutPush`.
- **What it never says:** a name, page, version or message. Counts only — it shows on a lock screen.
- **When:** `sendErrorLogNotification` (Cloud Scheduler) checks every 15 minutes and sends **at most one notice an
  hour**, counting everything unresolved since the last notice a device took; it says "N+ new" past the first hundred.
  **The first check after deployment sends nothing** — it sets the starting line.

**If a notice never comes:**
- Check notifications are on for the admin login on that phone (Settings → Notifications).
- Cloud Logging, function `sendErrorLogNotification`: each notice logs `[errorLog] N error(s), N slow save(s); N
  device(s) accepted`. `not an enabled admin account, so not told` means the account or claim is wrong — run
  Operations → Staff Login Accounts → Set up accounts. `the notice reached no device` means no subscription took it;
  the entries are counted again an hour later.

**To stop it:** turn notifications off on that phone. Pausing its job (GCP console → Cloud Scheduler → Pause) stops it
everywhere, but only until the next Functions deploy re-creates it. For good: remove `sendErrorLogNotification` from the
builder's return in `documents.js` and from `functions-surface.test.mjs`, and deploy.

**It costs nothing:** one of two Cloud Scheduler jobs, and three are free per billing account. Rules:
`functions/error-log-notice.js`; sender: `functions/error-log-notify.js`; record: DATA_MODEL.md → `errorLogNotice`.

---

## When "Deploy Firebase Functions" fails at "Audit production dependencies"

The deploy refuses to ship while `npm audit --omit=dev` in `functions/` reports a high or critical advisory
(`scripts/audit-functions-deps.sh`). It can fail on a day nothing changed, because advisories are PUBLISHED against
packages already installed. The live functions stay on the previous release; Hosting is unaffected.

**The fix:** in `functions/`, `npm audit fix --omit=dev` (never `--force`, which can downgrade a major), check the
lockfile diff is patch or minor releases only, run `npm run test:functions`, bump the version (CI counts
`functions/package-lock.json` as served) and merge. The deploy re-runs on the merge.

## Merging to `main` — what gates a release

**`main` requires no checks before a merge** (`ARCHITECTURE.md` → EXC-008): each deploy runs its own gate, but a merge
can skip what only the pull request's CI checks.

**The owner's GitHub settings — none can be made from the repository.** Steps 2 and 3 were made on 10 November 2026;
step 1 is still open.

1. **Require the checks on `main` — still open.** GitHub → the repo → Settings → Rules → Rulesets → New branch
   ruleset. Target the default branch. Turn on **Require status checks to pass** and **Require branches to be up to
   date before merging**, and add the checks from a recent pull request run: `version`, `unit`, `nodeps`,
   `functions`, `rules`, `csp`, `signed-in` and every `smoke` entry (five: `smoke (chromium, 1/3)` to `3/3`, and
   `smoke (mobile-chrome, 1/2)` and `2/2`). Leave out `guard` (it decides whether the others run) and `visual` /
   `visual-webkit` (report-only by design). Whether the iPhone's `webkit (mobile-safari…)` entries gate merging is
   your call: the deploy runs a few Safari tests, not that lane (DECISIONS.md → "A few Safari tests gate the
   release"). **Never add the desktop `webkit (webkit, n/5)` checks**, which run only nightly on `main`, so a
   required one would block every merge; nor `webkit-changed`.
2. **Require approval for outside contributors — made.** Settings → Actions → General → "Approval for running fork
   pull request workflows from contributors" → **Require approval for all external contributors**.
3. **Switch the Pages source — made.** Settings → Pages → Build and deployment → Source: **GitHub Actions**.

**What it means for a release.** The deploy's gate jobs are `check`, the five `smoke` shards, `csp`, `signed-in`
(Android Chrome) and `safari` (the iPhone's engine); the slowest is a `smoke` shard, about 7 minutes. When the pull
request's own run passed the first four on the identical tree, they stand aside and the deploy waits for `safari`
alone, about 4 minutes; `safari` never stands aside. The `tested` job says which way it went. A docs- or tests-only
push releases nothing; a failed gate leaves the previous release live, and the `deploy-failure` issue says so.

## The Pages mirror — closed, and what it still serves

**Closed after Thursday 17 December 2026** (owner). `mirror-gate.js`, first in the head of every app page and guide,
sends every device at `https://garethdavidmiller.github.io/roster-app/` to `moved.html` (“We’ve moved”), whose button
opens the same page at `myb-roster.web.app`, with the steps for that device. The rules: `mirror-gate.js`'s header.

**No notifications** (owner, 19 Dec 2026): a device subscribed there is unsubscribed by the mirror's own service worker
at its next update. `.claude/rules/notifications.md` → "The Pages mirror takes no notifications".

**What it still serves:**

- **The Pay Calculator's one way through.** A browser holding Pay figures at the mirror is told so on `moved.html` and
  offered `paycalc.html?keep=pay` there, to save a backup (💾 Move Your Pay Data): storage belongs to an address, so
  those figures would otherwise be stranded.
- **Who still comes in this way** (owner, 23 Dec 2026). The page's button adds `from=old` (`from=old-pay` while no copy
  of the figures is known to be saved), and the Calendar's install notice then opens again, naming what is left behind
  (`old-address.js`).
- **Every committed file, `docs/` included** — which nothing in the app reads.

**How it is published.** `deploy-mirror.yml` publishes only the commit a SUCCESSFUL "Deploy Firebase Hosting" run
released, proves the live mirror serves that version, and reports a failure on the `deploy-failure` issue. It stands
down if Pages is switched back to building from the branch, which is what the root `.nojekyll` is for. By hand: Actions
→ "Deploy GitHub Pages mirror" → Run workflow, from `main`.

**Turning Pages off — on 31 January 2027** (owner, 23 Dec 2026). In one change, in this order:

1. **Turn off Pages** (Settings → Pages) and delete `.github/workflows/deploy-mirror.yml` and `.nojekyll` in the same
   change (the workflow fails, by design, when it cannot read the Pages setting).
2. **Remove the address** from the API-key referrer allowlist (`garethdavidmiller.github.io/*`) and from
   `ADMIN_FUNCTION_ORIGINS` (`functions/index.js`). The CSP does not name it. **Leave `myb-roster.firebaseapp.com` in
   the CSP**: the New CEA Link PDFs are read from there.
3. **Delete who came in that way**: `old-address.js` and its callers, `OLD_PAY_SAVED`, and the install notice's words
   for somebody who did (`old`, `install-notice.js`).

**Silent if forgotten:** Pay Calculator figures still at the mirror go with it, so remind anyone who has some first.

## Adding an Other Staff login

For somebody who needs the roster but has none of their own and no manager rights (owner, 23 Nov 2026). They sign in
under their own name and see everyone's roster read-only, the Travel links, the three documents and their own Settings.
No Admin, Pay Calculator, New CEA Link or Links Selector: the drawer hides those pills, and Admin and the Pay Calculator
each say why if reached another way.

1. **One row** in `teamMembers` (`roster-member-data.js`), in the shape at the foot of the array:
   `{ name: 'A. Surname', currentWeek: 1, rosterType: 'main', role: 'Other Staff', hidden: true, otherStaff: true }`.
   `currentWeek` and `rosterType` are placeholders. Never put the name on a `CONFIG` role list: `validateTeamMembers`
   refuses it, because a role list carries that role's claim.
2. **`npm run generate:copies`** in the same commit, bump, push, merge. It writes their login, and their name into
   `otherStaffNames()` in `firestore.rules`: an Other Staff login alone may save an email on a domain other than
   Chiltern's (owner, 12 Dec 2026), and without it their own address is refused.
3. **Once Deploy Firebase Functions has finished,** Operations → Staff Login Accounts → **Set up accounts**. A plain
   member login, password their surname.
4. They sign in from the Calendar, choosing **Other Staff** in the grade list. Operations → Account status lists them.
5. Tell them with `.claude/skills/new-starter/welcome-email-other-staff.html` (the new-starter skill → Step 7).

Leaving: remove the row (`/leaver` — the managers' exception applies).

**What the server sees:** a plain member (`{ name, member }`). The grade narrows the PAGES on the client
(`auth-policy.js`, `otherStaff`) — UX, not the boundary (AUTH_AND_SESSIONS 6).

## Removing a staff member

**Use `/leaver`** (`.claude/skills/leaver/SKILL.md`), the only home of the steps and their reasons. The order matters:
**step 1, uploading their final roster PDF, comes before `hidden: true`** (which drops them from the parser's name
lists, so a later import reports them as `missingMembers`, reading exactly like an absence), and steps 5 and 6 read only
what step 3 has DEPLOYED.

**What the Set up accounts result lines mean:**

- **"Reset to the default password and signed out"** — an account at a roster email with no custom claim (registered
  from outside), or a DISABLED account it re-enables (a returning leaver's). Tell the member their password is their
  surname. The card names who a run will reset before you press it.
- **"Access reduced and signed out of every device"** — anyone a run took admin, manager or link designer from; their
  password is untouched.
- **Failures:** `reclaim-failed` or `re-enable-failed` (the latter stays disabled), `lookup-failed` or `stamp-failed` —
  nothing was done or no claims stamped for that name. Run Set up accounts again.
- **"A. Name (now another@address)"** in the leavers preview, or in "can still sign in" — an account that carries that
  person's permissions but is no longer at their roster address. Confirm disables it; the person signs in on the account
  Set up accounts makes at the roster address.
- A run with the leavers box ticked, the preview included, also switches off notifications that leavers disabled on an
  earlier run had saved again, and counts them. It says so when it could not.

## A member changes grade

**Their line has a date; their grade, for most purposes, does not.** A move to another line is a `rosterChanges` entry
with a `from` date (`.claude/rules/roster-data.md` → rosterChanges). Their grade is `role`, the grade NOW, and from the
release these treat them as the new grade on every date, past ones included: the roster import's name lists; where they
are listed (the member list, Team Week's tabs, the sign-in grade step); and the New CEA Link page.

**Record the old grade with its last day**, as `roleHistory: [{ role: 'CEA', until: new Date(2026, 10, 21) }]` — the day
BEFORE the change, midnight local, inclusive — and set `role` to the new grade. `roleOn(member, date)`
(`roster-roles.js`) reads the two together. **The leave allowance** follows it (owner, 16 Nov 2026, "role at the time":
the grade held on 31 December, or where that has no leave figure — Management — the latest graded post that year;
`allowanceRole`, `al-contract.js`; a `proRatedAL` figure wins). **The Pay Calculator** prices each payslip at the grade
held on its days (`.claude/rules/paycalc.md` invariant 17): nothing needs doing in it. **Never delete a `roleHistory`
entry**: without it the member reads as the new grade on every date worked, and every payslip is re-priced.

**One date the tests refuse:** a change of grade inside a pay award's backdated months (April to the payslip the award
is paid on). `paycalc-grade-wiring.test.mjs` fails; decide how that lump splits, with the payslip in hand, before dating
it.

**So release it between two uploads**: after the last week under the old grade is uploaded and before the first week
under the new one. Out of that order their row is skipped on one roster and reported missing on the other — and a
missing member reads exactly like an absence.

**Into management.** Give the row `role: 'Management'`, `hidden: true` and `managerOnly: true`, move it into the
Management block, add the name to `CONFIG.MANAGER_NAMES`, and run `npm run generate:copies` in the same commit. Keep the
row's `rosterType` and `currentWeek`: a test compares the successor's line against them. Then:

1. **From the release** their own shifts and leave are no longer shown (the records stay). Staff Login Accounts lists
   them with *wrong permissions* until step 2.
2. **Their manager access starts when Set up accounts is next pressed** — any press, for any reason — so leave the
   button alone until the day access should start. They then sign out and back in.

Their login keeps working throughout, and the leaver sweep never touches a manager.

**The worked example:** the three moves of 22 November 2026, in `roster-member-data.js`, checked day by day by the
"22 Nov 2026" tests in `roster-data.test.mjs`.

## Changing a member's roster name

There is no rename procedure. A member's Pay Calculator figures are stored on each device under their name, so after the
change they stay under the old one, and a backup made under the old name is refused. **Ask them to note their figures
before the change** (KNOWN_LIMITATIONS.md → "A backup made under a member's old name does not restore under the new
one").

---

## Which year's allowance a January leave day comes out of

Some staff may take a few of one year's days in early January of the next (owner, 3 Nov 2026). By default a January day
counts against its own year; the **"Which year's allowance"** panel on Admin's Annual Leave card, beneath the Record
button for anybody with leave booked in January, lets it count against the year before. A member moves their own days, a
manager or the admin anyone's. Design and switch (`LEAVE_YEAR_CHOICE`): `leave-year.js`; field: `leaveYear`
(docs/DATA_MODEL.md).

- **Every January, from January 2026** (owner, 15 Nov 2026). The panel lists this year's January and next year's.
- **A day cannot move to a year with no days left, on the app's own figures.** For January 2026 that is only as good as
  the 2025 leave recorded: **check the panel's 2025 figure against the depot workbook before moving a day.** The rules
  cannot count across records, so a request sent around the app is not checked.
- **Against the depot workbook:** the app counts moved days in the earlier year, the workbook carries them forward as
  c/f. Next year's remaining agrees; last year's differs by exactly the moved days (AL_WORKBOOK.md §9).
- Switching the panel off hides it; moved days keep counting against the year they were moved to.

## Checking the clerks' leave sheet against the app

Operations → **Annual Leave sheet** (admin only) shows where the clerks' annual-leave workbook and the app disagree,
person by person, and why. For the people you confirm it:

- **adds the leave the app is missing**;
- counts leave the app already holds on a rest day you answer *Use a leave day*;
- writes leave over an absence or a timed shift you answer *Yes, leave — uses a leave day*;
- **removes leave the app holds that the sheet lacks**, where the sheet could have held it — the sheet is the highest
  authority (owner, 29 Nov 2026) — asking first where that leave was recorded over a swapped or changed day;
- sets an allowance that differs.

**That is all it ever writes**: any other difference is changed in Admin, with Change a Shift. Why it is built this way:
`docs/DECISIONS.md` → The annual leave uploader.

**Step 1, in a Claude session.** Upload the workbook and ask for a **leave file**. The session runs
`scripts/make-leave-file.mjs`, which reads the workbook by the `AL_WORKBOOK.md` method:

- It **asks** about anything it cannot settle mechanically — a name that does not match, a duplicate row, a January
  date, an unreadable comment date, dates beside a blank count with words (`NOT TAKEN`) — and writes nothing until
  answered. Names match only within their own grade block, and a one-word Sunday tag never by itself.
- It refuses a workbook not shaped as the method knows, and a row whose Used is blank while it still holds a name or a
  column-E figure or comment.
- Name answers travel inside the file, so the next copy does not ask again — unless the roster now says otherwise. Every
  other answer is asked again on every copy, because rows move.

**The file names colleagues against their leave**, so it is kept outside the repository and never committed (the four
locks: KNOWN_LIMITATIONS.md → "Named colleagues' leave figures remain in git history"). It is **sealed**: the card
refuses a hand-edited file, and a correction goes back through the session.

**Step 2, on Operations.** Open the card and choose the file, or paste its text. The card shows:

- **A summary:** how many need a look, how many agree, and who was not compared and why — leavers, managers (except for
  a year in which they held a graded post), anybody with no allowance on record, and anybody the app does not hold.
- **One fold per person:** chips name each kind of difference, and each day says what the SHEET has, then what the APP
  SHOWS (what the Calendar draws). **A person is under "Agree" only when the two figures agree.**
- **Leave only the app has**, and **January leave**: in the fold of anybody the Save would add January days for, tick
  each day last year's allowance is paying for, up to what last year has left. A day named only in a comment on a closed
  slot comes ticked. A January day the app already holds is moved in Admin, under "Which year's allowance".

The workbook is a quota grid and the app a leave record, so both can be right (AL_WORKBOOK.md §9).

| Chip | What it means | What to check |
|---|---|---|
| not in the app | the sheet has leave on a day the pattern has them working, and the app has nothing | whether the leave was booked |
| rest day to ask about | the sheet has leave on a rest day, and the app has nothing | whether it was a swapped working day, which only whoever booked it knows |
| costs nothing in the app | the app holds the leave on a rest day, so it costs nothing | where the day carries "Was it a swapped working day?", answer it. Without it, the record already says the day was a rest day |
| from another year's allowance | the app charges it to a different year's allowance | "Which year's allowance", above |
| differs | the app shows a shift, an absence or a rest day there instead | which of the two is right |
| with work recorded | the app shows RDW, an Other day or a Spare turn there | with care: recorded work is pay evidence |
| before their start date | the sheet has leave before the member's start date in the app, where the app shows and counts nothing | whether the start date in the app is right |
| only in the app | the app holds leave on a date the sheet does not have; the row says which year's allowance it costs, and whether a Save removes it | with the clerks, before confirming a person whose day the Save would remove |
| after the sheet ends | the app takes leave from this year's allowance on a date after the sheet's last one — a January day moved back | nothing, usually: the sheet will carry the day forward instead (AL_WORKBOOK.md §9) |
| undated over quota | the sheet deducts days over quota with no date | the dates, with the clerks, if the app is to hold them |
| allowance differs | the sheet's allowance and the app's disagree; the row gives each side's parts | `proRatedAL` and the joiner rows (AL_WORKBOOK.md §5 and §9); from the 2027 sheet, also a day in lieu for the Boxing Day before (§10, question 13); a 2027 Dispatcher at 24: question 19 first |
| figures differ | the two figures differ and nothing on the sheet says why — it should never show | report it: the card has met a case it does not know |

Never counted as a difference, and listed in a fold of their own: a day that agrees; a Sunday the clerks have tagged; a
**carried** day (the sheet and the app reach the same figure by different routes); and leave on a Spare day past that
week's first four (the app charges at most 4; the summary names those days for the clerks). Not counted as "only in the
app": leave on a Sunday, before a start date, or on 25/26 December of any year, and next January's days taken from next
year's allowance.

**Age.** Past **14 days** since the clerks last saved the sheet, or with no save date, the comparison still shows but
the file **cannot be saved** and its rows ask nothing: get a fresh copy. **Offline, it stops**: this device's copy could
call leave missing that is not.

**Your answers survive** a re-check, a new copy and the paste box, wherever the new check still asks **the same
question**; only Clear forgets them, and it asks first. An app update waits while a check runs, its answer is on screen,
or answers are unsaved — **Clear the check** when done to let it in.

**Step 3, the Save.** Under each person who needs a look, nothing is pre-chosen and an unanswered day is not saved:

- **Sheet leave on a rest day:** "Was it a swapped working day?" — *Use a leave day* or *Rest day — nothing recorded*.
- **Sheet leave on a day the app shows as an absence or a timed shift** (owner, 29 Nov 2026): "Was it leave?" — *Yes,
  leave — uses a leave day* writes leave over it, as Admin's leave card would; *No, keep the absence* / *No, keep the
  shift* writes nothing. Never asked of RDW, an Other day or a Spare turn.
- **Not asked, and the row says so** — change it with Change a Shift: a shift or absence recorded or changed after the
  clerks saved this copy, or when either time is unknown (the sheet could not know of it); a day an earlier Save brought
  into line that has since been changed; and a shift the weekly roster put in a week not yet worked (the next upload
  would put it back).
- **Leave only the app has** carries a line saying what the Save does with it. **Kept:** when a record of the day was
  written after the clerks saved this copy, when it comes out of another year's allowance, and — every day of theirs —
  when the person's sheet has over-quota days with no dates (or no totals row). **Not removed yet:** when the weekly
  roster put it in a week not yet worked. **Asked first** ("Remove this leave?", owner, 29 Nov 2026) when it was
  recorded over a swapped or changed day: *Yes, remove it* returns the day to the base roster; *No, keep it* removes
  nothing. Otherwise the Save removes it, with every leave record of that day.
- **Confirm the person.** The box says what it does ("Add 2 days of leave for …, and remove 1 day of leave the sheet
  doesn't have"), beside that person's figures **after** the Save and whatever would still differ. There is no "accept
  all". When every answer keeps its day there is no box, and the button says **Nothing to save**.
- **Press Save.** Each day is checked as it is written: a day changed since the check is **refused, by name**, nothing
  of that person is written, and your answers stay. **Offline, nothing is written.** If the receipt says the Save
  **never started**, reload, check again and save.
- **The receipt** is read back from the server and names every *No* answer. If it says the Save **stopped part way**,
  check and save again: only the rest is sent.

**What it will not do.** Write a day that differs any other way, a Sunday, or 25/26 December; put back a day **removed in
the app since** this sheet was last saved here (shown, with "add it in Admin"); or save at all when the file is over 14
days old or undated, when a **newer copy has already been saved**, when the record of earlier Saves cannot be read, or
when you are not signed in as yourself.

**The log and the Undo.** Each Save is recorded (`alUploads`, admin only — DATA_MODEL.md). If the record cannot be
written or read back, the receipt says so and the **next check of the same file** records it. The latest Save of the
year that changed leave or an allowance has an **Undo**:

- It takes back only days nobody has changed since, naming the rest, and **puts back each day it removed** that still
  holds nothing — as leave, over the swap it had been recorded over, where it had one.
- Leave written over an absence or a shift goes **back to that absence or shift**, written by you — so a shift the weekly
  roster had put there comes back as a **manual** one, which the next roster upload of that week will not replace, and
  that day is not asked about on the next check.
- A counted swap is never taken back.
- It works once. One that **stops part way** is finished by pressing it again; one pressed after the Save was undone
  elsewhere writes nothing and says so.
- Saves made with v26.13 or v26.14 have **no Undo**: take their days back in Admin. Records are kept for this year's
  sheet and last year's; an earlier year's sheet is a check only.

**Unsaved answers ask before they go** — on Clear, a drawer link, the header logo, signing out and closing the tab. They
are never stored: they name colleagues against their leave.

## The staff PIN (retired)

**Retired 23 Nov 2026 (owner)**; everything is done (DECISIONS.md → "The staff PIN retired"; the manual steps:
`git show 7823f9953:docs/archive/OPERATIONS_REFERENCE.md`). **Keep** `roles/iam.serviceAccountTokenCreator` on the runtime
service account: `getDocumentUrl` needs it. Turning off Anonymous sign-in is the one optional step left:
KNOWN_LIMITATIONS.md → "The member claim". **Never write the PIN's value anywhere** — not in a doc, a commit, a ticket or
a test.

---

## "The app looks different" — the new design

The design (Satin) is on **every device** and cannot be turned off (owner, 13 December 2026). Nothing anybody has recorded
changed with it. The previous design is kept at the tag `legacy-design-final`; what bringing it back would take is in
`docs/archive/README.md`.

## The new link page

`newlink.html` is the guide to the new CEA link — **Balanced V6**, chosen by the vote (DECISIONS.md → "The vote's result")
— with the other two shortlisted proposals folded away as the record. What changes from today is `newlink-guide.js`. The
link **starts in January 2027, not with the timetable** (owner, 2 Nov 2026; the day not yet set, owner, 8 Nov 2026).

**Every setting is one line in `newlink-config.js`** — `CHOSEN`, `START_DAY` and `START_DAY_CONFIRMED` (`STARTS` follows
them), `TIMETABLE_STARTS`, `CONTACT`, `CONTACT_ROLE`, `PREFERENCE_TO`, `PREFERENCE_LAST_DAY`, `AUDIENCE` and `PACK_BASE` —
each an owner decision recorded beside its line. The two preference settings are who a preferred start week goes to and
the last day for one: moving the day moves the Calendar's notice too (its row in `calendar-notice-list.js`;
`notice-words.test.mjs` holds them equal). **`CHOSEN`** is spelt as the page shows it and read by both pages through
`chosenProposal`; `newlink-config.test.mjs` fails on a name off the shortlist.

**Who is in charge is part of the wording.** The contact leads the change (`CONTACT_ROLE`, owner, 4 Nov 2026); the admin
built the page and the tooling and decides neither, so **no line may name the admin as deciding, recommending or
collecting views**, and how the choice is made stays deliberately vague (`newlink-config.test.mjs`,
`e2e/newlink.spec.js`). The process is recorded in DECISIONS.md → The new CEA link, not in anything colleagues read.

**Who it is for: everyone on the normal CEA contract, and the managers; a CEA bilingual contract keeps its own links**
(owner, 8 and 9 Nov 2026) — by contract, not line. CES and Dispatchers are not on it. **The gate is the `newlinkAudience`
role in `auth-policy.js`**, read by the `newlink` policy and the drawer's pill. It follows the roster: a new starter gets
the page once on it, and a leaver loses it when `hidden` is set. `newlink-config.test.mjs` fails unless the role and
`audienceNames()` agree, so **setting `AUDIENCE` to the 26 means changing the role in the same commit**; closing the page
is the policy line alone: `'newlinkAudience'` out of the `newlink` policy.

**Letting somebody outside the audience in is one line**: their name, spelt as the roster spells it, in
`CONFIG.NEWLINK_PREVIEW` (`roster-data.js`), then bump and release. It is page access only.

**Its PDFs are served by Firebase from `newlink-pack/`**, on the project's SECOND address, `myb-roster.firebaseapp.com`
(`PACK_BASE`): outside the scope of an app installed from `myb-roster.web.app`, so "Open the PDF on its own" gives a phone
its own viewer, with Done. The folder holds byte-for-byte copies of the eight originals under `docs/links-26/` (Firebase
serves nothing under `docs/`), and `newlink-config.test.mjs` fails while any copy differs — so **a changed pack PDF is
copied into `newlink-pack/` too** (`git add -f`: PDFs are git-ignored), then bumped and released. It also fails on any
other tracked PDF outside `docs/`, because Firebase deploys PDFs.

### When the new link starts — bringing it into the roster

**Never edit `weeklyRoster` in place, and never change `MAIN_ROSTER_WEEKS` or `MAIN_ROSTER_REFERENCE_DATE`.** A pattern has
no start date — `getBaseShift` reads one table for every date — so an in-place edit redraws every day already worked,
re-judges leave already taken and moves "Fill from calendar" on past payslips. Nothing errors; `roster-data.test.mjs` ("a
pattern in force is never edited in place") fails instead.

**Bring the link in as its own roster type, and move each colleague onto it with a dated `rosterChanges` entry**, in one
release:

1. **The table.** Add the chosen design's weeks to `roster-cycle-data.js` as a NEW export, copied cell for cell from
   `newlink-proposals.js`. Add it to `validateRosterPatterns`' default list (`roster-data.js`), or nothing checks it; every
   cell must pass (RD, OFF, SPARE, a real `HH:MM-HH:MM` whose ends differ, or a bare Other flavour Monday to Saturday).
   Classify it in `public-data-classification.test.mjs` (a shift pattern, public).
2. **Its length and reference Sunday** in `CONFIG` (`roster-data.js`): a `…_ROSTER_WEEKS` equal to the design's number of
   lines, and a `…_ROSTER_REFERENCE_DATE` at noon on a Sunday — the start Sunday is simplest — each classified in
   `public-data-classification.test.mjs`.
3. **The type, everywhere the five are named today:** `getWeekNumberForDate` (length and reference Sunday) and
   `getRosterForMember` (table, length, week prefix) in `roster-data.js`, and the member check in `calendar-member.js` (its
   "Unknown rosterType" list). **An unknown type falls through to `main` silently**, drawing today's link under the new
   name.
4. **The moves.** For each colleague on the owner's list (by CONTRACT, not line: a normal CEA contract on the bilingual link
   moves too; the `fixed` rows are the owner's call), ADD a `rosterChanges` entry
   `{ from: <start Sunday>, rosterType: '<new type>', currentWeek: <their line> }` after any existing ones. With the
   reference Sunday set to the start Sunday, `currentWeek` is simply their starting line (it is REFERENCE-ANCHORED:
   `.claude/rules/roster-data.md`).
5. **Leave `weeklyRoster` and each member's base fields untouched.** They draw every day before the start.
6. **Before releasing:** check every member's base shift on every date before the start Sunday is unchanged (snapshot and
   compare), that each mover's first week reads their line, and that the new type is in the `ROTATING` set of
   `roster-data.test.mjs`'s "no two rows hold one rotating line" test; then the suite must pass. No
   `npm run generate:copies`: the server copy carries no `rosterChanges` and no pattern.
7. **Booked leave, the same day the moves are released** (owner, 22 Dec 2026): the section below. The moment the move ships,
   a stored leave day now on a rest day costs nothing, and a working day now inside a holiday shows as a shift. Have
   Resources' agreement to the extra days first.

### Booked leave on a new line

The card on Operations (`operations-line-move.js`). It is on the page only while somebody has a `rosterChanges` move ahead,
or one in the last four weeks. The app can compare the two lines only once the move is in the code, so the moves are
released first and the leave put right straight after.

1. Press **Check booked leave**. Nothing is read before that, and nothing is saved by it.
2. Open each person. **To add**: a rest day inside a holiday that is now a shift; untick one they mean to work. **To give
   back**: a booked day that is now rest. **To ask about**: leave over a swapped or changed shift; unticked, it stays leave.
   A day unticked is saved as **left as it is**, and not asked about again. **To mention**: a day the card never changes.
   Tell the person.
3. Press their button. It saves everything for that one person or nothing: a day changed since the check refuses it, by date.
   **Undo** puts their leave back, and leaves alone a day somebody has changed since.
4. **Copy the list** for the clerks. Until their workbook is changed, the Annual Leave sheet card reads a day given back as
   leave on a rest day and asks whether it was swapped: answer no. A day **added** reads as leave their sheet lacks, and its
   confirm would take that leave off again: have them write it in first, or don’t confirm that person.

### Who can open the Links Selector

`links-selector.html` admits exactly whom New CEA Link admits (owner, 28 Nov 2026), through `PAGE_POLICIES.selector.role` in
`auth-policy.js`. Narrowing it is a change to that role, with the "who it admits" tests in `nav-gates.test.mjs` and
`e2e/links-selector.spec.js`. When the start day is agreed: `MAINTENANCE_CALENDAR.md`'s start-day row. Once the link is in
the roster the page still draws it from `newlink-proposals.js`, and With mine leaves the coming move out until the start day
(`rosterDayOn`). Once the link has started, everyone's Calendar shows it, so retire the page then.
