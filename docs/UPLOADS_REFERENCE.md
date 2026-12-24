# Uploads Reference — how the Huddle, the roster and the documents get in

*Not version-stamped; not a runtime asset.*

For when an upload has gone wrong, or its code is changing: the Power Automate flow, the Cloud Functions' requests and
answers, and what happens to a file after it. Uploading one is each card's own steps on Operations.

---

## Huddle ingest — full detail

### Firebase Storage

Files are stored at a **versioned** path, `huddles/YYYY-MM-DD-{uploadId}.pdf` (or `.docx`), recorded in
the document's `storagePath`. The random suffix lets a re-upload for the same date (a PDF↔DOCX swap
included) write the new object before the old one is deleted, so nothing is orphaned and nothing races
the Firestore commit. Older documents with no `storagePath` used the fixed `huddles/{date}.{fileType}`;
the cleanup falls back to it and the prune reclaims those as orphans.

**Storage URL strategy:** `ingestHuddle` stores a permanent `firebaseStorageDownloadTokens` URL in
`storageUrl`, never a signed URL — GCS caps v4 signed URLs at 7 days, far short of the 3-month Huddle
retention. Members open the file through a 15-minute signed link from `getDocumentUrl` when one can be
minted, with the stored URL as the fallback (AUTH_AND_SESSIONS.md → "The document files (E6)"). The stored form:
```
https://firebasestorage.googleapis.com/v0/b/{bucket}/o/huddles%2FYYYY-MM-DD-{uploadId}.pdf?alt=media&token={uuid}
```

**Auto-prune (3 months):** at the end of every successful `ingestHuddle` run, `pruneOldHuddles()`
(`functions/huddle-retention.js`) deletes Huddle documents and their Storage objects older than
`HUDDLE_RETENTION_MONTHS`. It re-reads each document in a transaction and leaves it alone if a
replacement has moved its `storagePath`, then deletes only that version's object. Other objects under
`huddles/<date>` are reclaimed by `sweepHuddleOrphans` only when over a day old and named by no live
document (that module's header has the race). It is awaited but best-effort: a failure never blocks the
upload response. Huddles keep 3 months, Circulars and Newsletters 6 — Huddles are higher-volume and
rarely read after the day.

### Firestore — `huddles` collection

Document ID = `YYYY-MM-DD` (the London date). The fields are **`docs/DATA_MODEL.md` → huddles**, their
one home. Two operational points: `uploadedBy` is `"power-automate"` for the Cloud Function and a member
name for a manual admin upload; and `htmlContent` (the DOCX converted to HTML by mammoth.js at upload)
is absent for a PDF, for a conversion over `MAX_HUDDLE_HTML_CHARS` (200,000 characters), and for a Word
file over 2 MB (`MAX_DOCX_CONVERT_BYTES`, `functions/huddle-ingest.js`) or one whose conversion failed.
The viewer then falls back to the file.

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

- **Why a plain-text body:** Power Automate's `@{body('...')?['contentBytes']}` substitution inside a
  JSON body silently truncates large base64 strings. The file goes in the raw body; metadata in headers.
- **Body reading:** `req.rawBody` first, then streaming. Never add an Express body-parser — it consumes
  the stream.
- **File type** comes from the `X-Huddle-Filename` extension, never `Content-Type` (Power Automate sends
  `text/plain` for both).
- **A 500 does not always mean nothing was stored.** A record write can land and its answer be lost; the
  function reads the record back and, finding its own upload, finishes as usual (stored, announced, 200).
  Only if Firestore stays unreachable through the retries and that read does it answer 500 with the
  Huddle possibly in the app — and nobody told, because Power Automate's retry finds the record and
  stays silent as a re-send (`functions/huddle-ingest.js`).

### Secret setup (one-time, requires firebase-tools)

```bash
firebase login
firebase use myb-roster
firebase functions:secrets:set HUDDLE_SECRET   # paste a strong random UUID
cd functions && npm install
```

Generate a secret: `node -e "console.log(require('crypto').randomUUID())"`

Find it in Firebase Console: Build → Functions → Secret Manager (or Google Cloud Console → Security →
Secret Manager, project `myb-roster`).

### Power Automate flow — "huddle ingest"

Uses the **HTTP** (Premium) connector — not "Send an HTTP request (Office 365)".

**Trigger:** "When a new email arrives (V3)" on the Huddle mailbox, filtered to emails with attachments.

**Priority:** DOCX is preferred — it converts to HTML server-side (a Huddle uploaded by hand on Operations is
converted in the browser instead, under the same two caps) and renders inline in the app. PDF is
the fallback if no DOCX is attached. The choice is an attachment-type check, never a time-of-day
condition.

**Overall structure:**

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

**1. Expression tab vs value tab** — getting this wrong silently breaks the flow:

| What you're entering | Which tab |
|---------------------|-----------|
| `item()?['contentType']` — left side of filter condition | Expression |
| `application/pdf` — right side of filter condition | Value |
| `application/vnd.openxmlformats-officedocument.wordprocessingml.document` — DOCX filter | Value |
| `greater(length(body('find_docx')), 0)` — condition expression | Expression |
| `body('find_docx')[0]?['contentBytes']` — Compose source | Expression |
| The Cloud Function URL | Value |
| `Bearer <secret>` — Authorization header value | Value |
| `text/plain` — Content-Type header value | Value |
| `@{variables('huddleDate')}` — X-Huddle-Date header value | Value (the @{} syntax works in value tab) |
| `@{body('find_docx')[0]?['name']}` — X-Huddle-Filename | Value |
| `@{outputs('huddle_bytes')}` — HTTP body | Value |

**2. Filter array returning empty — the most common failure.** `body('find_docx')[0]` on an empty
result throws "array index 0 cannot be selected from empty array"; the nested length checks prevent it —
never reference `[0]` outside a condition that guards it.
- The left side of the filter condition must be on the **expression** tab (the value tab compares a
  literal string).
- The DOCX MIME type is 71 characters and easy to mistype — copy it exactly:
  `application/vnd.openxmlformats-officedocument.wordprocessingml.document`
- "From" must reference `triggerOutputs()?['body/attachments']` directly.

**3. London timezone.** The Compose action must be named `London_time` (underscore — a space causes
`InvalidTemplate`). The expression **must include the `'yyyy-MM-dd'` format argument**: without it the
full ISO datetime fails `ingestHuddle`'s `^\d{4}-\d{2}-\d{2}$` check with HTTP 400, on every request,
silently.

```
convertTimeZone(triggerOutputs()?['body/receivedDateTime'], 'UTC', 'GMT Standard Time', 'yyyy-MM-dd')
```
Note: `'GMT Standard Time'` has spaces — `'GMTStandardTime'` is invalid.

**4. `@{}` syntax in the value tab** — use `@{expression}` for dynamic values in header and body fields;
do not switch to the expression tab.

**5. HTTP action body** — it cannot reference a Compose action by name inside its own inputs; always
prepare the value in a separate Compose action first.

### Huddle notification tap behaviour

**The route.** On a notification tap the service worker's `notificationclick` **re-bases the payload's
route onto its OWN scope** (`registration.scope`) and opens it with `focusedClient.navigate()` or
`clients.openWindow()` — `https://myb-roster.web.app/#huddle` on a Hosting install (an install from the
closed mirror lands on its own scope, where `mirror-gate.js` sends it on). The Cloud Function sets one
`STAFF_SITE_URL` (the canonical origin), so only the payload's trailing page and hash are used. **Never
fall back to the bare origin** — that caused the 16 Jun 2026 notification 404. On load, or on
`hashchange` if the page is open, `calendar-huddle-viewer.js` runs `_triggerAutoOpen(huddle)`. The
drawer's **Daily Huddle** link uses the same `#huddle` hash and the same path — **except for a Huddle that opens as a file**
(a PDF, or a Word document the app could not convert): since v28.85 the drawer opens that in one tap, as it does the
Circular (owner, 11 Dec 2026), because the drawer tap IS a gesture. It decides on the tap from what this device last
heard (`huddleOpensAsFile`, doc-dates.js); a read that finds a converted Huddle after all closes the tab and opens the
viewer (nav-latest-doc.js). A notification tap is unchanged: it always goes through the viewer and its button.

**Two render paths inside `_triggerAutoOpen` — do not unify:**

| `htmlContent` | Behaviour (a notification tap; the drawer's row too, except as above) |
|---------------|--------------------------------------------------------------------|
| Present (DOCX converted server-side) | Renders sanitised HTML inline in the viewer overlay |
| Absent (PDF, or DOCX conversion failed) | Shows an in-overlay "📄 Open Huddle" button (`#huddleOpenFileBtn`); tapping it calls `window.open(url, '_blank', 'noopener')` with the short-lived `getDocumentUrl` URL minted when the button was drawn — or the stored `storageUrl` if none has arrived by the tap, or if the signed one names a different file than this Huddle's `storagePath` |

**Why the button.** A notification tap gives the page no user activation, so `window.open` is
pop-up-blocked, and `window.location.href = storageUrl` would navigate the standalone PWA to a
cross-origin URL (Android wraps it in browser chrome and the app window is lost). Tapping the button IS
a gesture: the file opens as an Android Custom Tab over the intact app, and Back returns to it. So both
triggers always open a file through the button — **never a direct `window.open`/`location.href` at open
time**.

**Behind a sign-in (owner decision, 7 Sep 2026).** The notification carries no document content, but
the tap-through needs access: the viewers consult `calendar-doc-access.js`. A tap on a locked device
lands on the sign-in card with the tap HELD and the viewer saying so — "Sign in to read the Daily Huddle",
once the Calendar has decided access (a cold tap waits for that decision, as the Circular's does) — and
signing in opens the Huddle; no read, cached or live, is issued while locked. A read-tightening like this ships client-first, then the rules.

**The Huddle is not printed (owner decision, 7 Sep 2026).** Printing with the viewer open gives a short
notice: the viewer is `position: fixed` over a scrolling body, so a long plan would reach paper
truncated with nothing saying so. Closing the viewer prints the calendar as normal. A PDF Huddle opened
in the browser's own viewer prints like any file.

**Push notifications paused?** If `HUDDLE_PUSH_PAUSED` is `true` in `functions/documents.js`, ingestion
succeeds but no push is sent. To re-enable: set it to `false`, redeploy Functions, and check
`STAFF_SITE_URL` (`functions/index.js`) is the bare `https://myb-roster.web.app` origin — no
`/roster-app` sub-path is needed, because the service worker re-bases onto its own scope.

**Did a broadcast reach anyone?** Cloud Logging, for the sending function (`ingestHuddle` or
`onHuddleCreated`, `onCircularCreated`, `onNewsletterCreated`): the transport
logs `Fan-out complete — N of M subscription(s) accepted`, and the sender `… — N subscription(s)
accepted`, or the warning `… — no subscription accepted it` when N is 0. Accepted means the push service
took it, not that a phone showed it.

## Weekly Roster Upload — full detail

### Cloud Function — `parseRosterPDF`

**The parse's contract — every defence against a week written onto the wrong days, what a blank cell
means, the review's states and controls — is `.claude/rules/roster-import.md`. Read it before changing
anything in the import.** This section is the request/response reference and the review pipeline.

- **Region:** `europe-west2` (London).
- **Auth:** a Firebase ID token (`Authorization: Bearer <idToken>` from `auth.currentUser.getIdToken()`),
  validated by the Admin SDK, with the admin custom claim required. There is no shared roster secret.
- **CORS:** `cors: ADMIN_FUNCTION_ORIGINS` (`functions/index.js`) — `https://garethdavidmiller.github.io`,
  `https://myb-roster.web.app`, `https://myb-roster.firebaseapp.com`. Defence-in-depth on top of the
  token; add any new hosting domain there. (`ingestHuddle` keeps `cors: false` — server-to-server.)
- **AI model and settings:** `MODEL_REQUEST` in `functions/roster-prompt.js` (model, thinking,
  `max_tokens`), sent as one non-streaming `messages.create` through `@anthropic-ai/sdk`,
  `timeoutSeconds: 120`. Its header holds the reasoning (why thinking stays off as far as the model
  allows, why the model ID is complete as written, why a newer API version is a migration).
  `index-endpoints.test.mjs` pins the request shape; a refusal is reported as a decline
  (`DECLINED_ERROR`), not an unreadable answer. **Re-enabling thinking through streaming failed in
  production** (v16.27, rolled back at v16.28); day-column accuracy rests on the server-side defences.
- **The defences, one line each** (the contract is `.claude/rules/roster-import.md`): the sheet's own
  printed week (`functions/roster-week-heading.js` — a `Week Ending` heading naming another Saturday
  than `X-Week-Ending` refuses the PDF whole); `applySundayScanCorrections` and
  `applyColumnScanCrossCheck` on the server; `assessRosterAlignment` (`roster-alignment.js`) on the
  client, which refuses the whole read when three or more members drift the same way; and the PDF's own
  grid (`functions/roster-geometry.js`), which refuses an AI day in a physically EMPTY cell. **The row
  read and `columnScan` are not independent witnesses** (one model, one PDF, one call); the grid is the
  strong witness. When the grid places every member, cells are extracted by coordinate and the model
  only normalises them (`buildCellTable`) — it is sent no PDF; one unplaced name, a day header not read
  Sunday to Saturday, or one row matched by two members falls the whole document back to the PDF path.
- **Why direct PDF input on the fallback path:** text extraction destroys the table's columns; the model
  reads the visual layout.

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

- **`crossCheck`** — `"complete"` (every member re-verified against a second, column-by-column reading —
  same model, same PDF, same call, so **not** an independent witness), `"partial"`, `"unavailable"` (the
  AI omitted or garbled `columnScan`), or `"not-applicable"` on the geometry path. The review shows an
  advisory note unless it is `"complete"` or `"not-applicable"`.
- **`missingMembers`** — members of this `rosterType` with NO row returned (a dropped row OR a genuine
  absence); listed on the review so a dropped member is visible.
- **`duplicateMembers`** — members with MORE THAN ONE row (`repeatedMembers`, `functions/roster-prompt.js`).
  Only the first non-empty row is used (`memberRows`; a real Dispatch sheet prints an empty placeholder
  above the real row), and the review asks the admin to check each against the PDF. Absent from an older
  Function's response = none.
- **`choices`** — the two candidate readings for each cell the cross-check flagged, keyed
  `"memberName|date"`, so the review offers a pick instead of a dead "couldn't read" row.
- **`geometry`** — `{ status, checked, total, pagesRead, pagesRejected }` for the grid witness:
  `"complete"`, `"partial"` (the rest are named in the Functions log as unmatched) or `"unavailable"` (no
  grid, no text layer, `pdfjs-dist` absent, or nobody matched). This IS an independent witness — the
  file's coordinates, not the model — counted over the rows the admin will see.
- **`geometryRefused`** — names whose rows the witness refused (a claim in an empty cell), filtered to
  names on the review. `assessRosterAlignment` starts such a row unticked with its own wording and counts
  it toward the three-member breaker; the refused cells are already `UNKNOWN|…` in `parsed`.
- **A sheet for another week** — `409 { "error": "This roster is for the week ending Saturday 12 September 2026, but you chose the week ending Saturday 5 September 2026. Choose the week this roster is for and upload it again.", "sheetWeekEnding": "2026-09-12" }`,
  shown after "Couldn't read the roster:". A PDF printing two different weeks is refused with "Upload one
  week's roster at a time." No heading read (no text layer, another layout, a non-Saturday date) refuses
  nothing; the Functions log says "the sheet's own week was not checked: …".

### What the roster codes mean (do not weaken without testing)

The code table the model is given is `SHIFT_VOCABULARY` in `functions/roster-prompt.js` — the ONE copy
both prompts interpolate, held to `normaliseShift` in both directions by `roster-prompt-parity.test.mjs`.
What each code becomes, and every rule about blank cells, Sundays and GUARDED rows, with its reason:
`.claude/rules/roster-import.md`.

### Review pipeline

```
parsedResult (from Cloud Function)
        ↓
computeCellStates(parsedResult, existingOverrides)
  — roster-review-states.js (re-exported by operations-roster-upload.js). Classifies each day:
    MATCH         = PDF matches base roster, nothing to do (not shown)
    DIFF          = PDF differs from base roster (a weekday RDW at the base shift's own hours included)
                    — pre-ticked to save, except on 25 and 26 December from 2026, which start unticked
                    with a note that the app's Christmas leave decides them
    CONFLICT      = a manual override already exists but differs from PDF — "Keep saved" (the default,
                    writes nothing) or "Use new roster"
    COVERED       = an override already matches PDF, nothing to do
    REMOVE_IMPORT = a stale previous PDF import whose day now matches base — approving DELETES the
                    stale doc and writes nothing (a fresh base-matching override would be redundant
                    and mask a future base-roster change)
    GUARDED       = the PDF said something the app's rules refuse to record on that day — an absence
                    on a base REST day (leave there is a ticked DIFF from 30 Nov 2026), anything on a Sunday, a training or meeting day on a
                    Sunday, a SPARE or an Other day on Christmas Day or Boxing Day, or anything but a rest day before
                    the member's start date. Shown and explained, never silently dropped. An absence on a rest
                    day ASKS "Was it a swapped working day?": only "Swapped — record it" writes (stamped
                    `replacedType`); "Rest day — leave it" writes nothing and clears an earlier
                    upload's record on that day; unanswered writes nothing. It asks over leave or a rest
                    day entered BY HAND too, and that entry is kept unless the answer is "Swapped". "Skip all" takes an answer back. On 25 and
                    26 December from 2026 nothing is asked: the app's Christmas leave decides those
                    days, and an earlier import there is offered as an unticked "Back to normal"
    UNREADABLE    = normaliseShift couldn't parse the cell (UNKNOWN| sentinel). Answered on the row:
                    (a) pick one of the server's two candidate readings (`choices`), offered only when
                    they survive normalisation as DIFFERENT values and neither is leave or an absence
                    on a base rest day (such a cell offers no picks; its entry asks the swapped-day
                    question); a rest day picked or entered over a base rest day writes nothing new,
                    only clearing what the day held; (b) ENTER the shift — type pills
                    generated from `PILL_TYPES` (Other included, with the week editor's flavour chips)
                    plus 24-hour HH:MM boxes (`roster-entry-control.js`), composed through
                    `manualCellValue` and then the SAME `normaliseCellValue` guards every parsed value
                    passes; (c) leave it, which is the default and writes nothing. Real rosters carry
                    cells like `SEE NATHAN`, which no parser will ever resolve — that is what (b) is for
    A member whose rows look a day out starts UNTICKED; three drifting the same way refuse the whole read.
        ↓
renderReviewTable() — per-person card list:
  • plain-language OUTCOME SUMMARY above the list ("what Save will do")
  • each change row = a Save tick + an action tag saying what Save will do with it
  • the ORIGINAL PDF stays reachable from the review as a DOWNLOAD, not a new tab: a blob: document
    inherits the page's CSP, and `object-src 'none'` blocks Chrome's PDF viewer. The object URL is
    created at CLICK time and revoked on a timer (an immediate revoke cancels the download on Android)
  shiftDisplay(shiftStr, date)
    — "RDW|" prefix → 💼 RDW badge + time; a timed Sunday → RDW (Sundays are uncontracted)
    — an Other day shows its RDW marker and times beside the badge
    — an UNKNOWN| value → "couldn't read …"
        ↓
Apply approved changes — saveRosterWrites (roster-import-save.js), in parts of up to 450 writes:
  shiftValueToOverrideType(value, date) → Firestore type field (roster-cell-rules.js)
    — date detects Sunday: worked times → 'rdw'; AL/SICK → 'correction' (RD) backstop
  Strip "RDW|" prefix → save plain time as value
  source: 'roster_import' on all saved docs
  A part that only adds records is a plain batch. A part that DELETES one ("Use new roster", a stale
  import cleared, an older copy of a day) is one transaction, refused — writing nothing, naming the
  days — when a record it deletes changed after the roster was read. The review then reads the week
  again; every other row keeps its answer (KNOWN_LIMITATIONS.md → "Two editors on one day").
```

## Weekly Retail Circular and Marylebone Newsletter — full detail

### Overview

Two document flows with identical mechanics: the admin uploads a PDF or Word (.docx) file on the
Operations page, and staff open the latest from the drawer. One upload engine, `documents-client.js`
(`firebase-client.js` re-exports the entry points).

**The Newsletter's ☰ button shows only while its latest issue is under six weeks old** (owner,
14 Nov 2026; `newsletter-recency.js`). **Set the date to the issue date**: the six weeks count from it,
and the latest is the one with the latest date. A recent upload appears on the uploading device at once
and on others at their next Calendar open; an older issue is filed but never offered, and the receipt
says so. Its notification opens it whatever its age (`#newsletter`). Why: DECISIONS.md → "The
Newsletter button follows its latest issue".

### Upload flow (admin, Operations page)

1. Operations → expand **Weekly Retail Circular** or **Marylebone Newsletter**.
2. Choose the date (capped to today; only the Huddle's card allows tomorrow, through `doc-upload.js`'s
   `maxDateOffsetDays`).
3. Choose a PDF or Word (.docx) file and press **Upload**.
4. `uploadCircular` / `uploadNewsletter` (`documents-client.js`) write the file to a versioned path
   (`circulars/{date}-{uploadId}.{ext}`, `newsletters/{date}-{uploadId}.{ext}`), upsert
   `circulars/{date}` / `newsletters/{date}` with `{ date, storageUrl, storagePath, fileType, uploadedAt,
   uploadedBy }`, delete the previous file at the old `storagePath` only after that commit, and start the
   6-month prune without waiting for it.

A re-upload for the same date replaces both, the old file going after the new document commits. The
**Huddle's** card asks first when a Huddle is already filed for the chosen date — the flow files the
evening's Huddle, the next day's plan, under the day it ARRIVED, which is the date the card offers
(`huddleReplaceQuestion`, `doc-dates.js`); Cancel sends nothing.
Documents from before `storagePath` existed are found through `legacyDocPath`
(`{collection}/{date}.{fileType}`, using the OLD document's own `fileType`, so a PDF↔DOCX swap still
finds the previous file).

### 6-month auto-prune

`pruneOldDocs` in **`doc-retention.js`** is the browser's only destructive operation on shared data —
read its header before relying on this summary:

- **It needs SERVER time** (read back from the just-written document's `uploadedAt`) and skips the whole
  sweep without it. Never a client clock: a device running months fast would delete months of current
  documents. The next upload runs it again.
- It deletes documents dated before `sixMonthCutoffISO` (`storage-utils.js`), never the date just
  uploaded, and **only what it read**: each delete re-reads in a transaction and stands down if the
  `storagePath` has moved ("changed since the query — left alone").
- The Storage object goes only after that commit. Failures are logged per document and never thrown, so
  a failed prune never blocks an upload. `doc-retention.test.mjs` drives the race with a competing
  writer.
- It is not scheduled: if uploads stop, nothing prunes (KNOWN_LIMITATIONS.md → "The document FILES are
  protected by a bearer URL, not by auth").

### Staff access flow

1. Staff tap ☰ → **Weekly Retail Circular** or **Marylebone Newsletter** (the Newsletter only while its
   latest issue is under six weeks old).
2. A visitor without access (`canReadDocuments()`) is asked to sign in, and no tab opens. The Calendar
   and Pay pass their own check; every other page takes `initNavPanel`'s default, a
   named member.
3. A blank tab is opened **synchronously** in the click (`window.open('', '_blank')`) — required for
   Safari/iOS to allow it.
4. The latest document is read, and a short-lived URL requested from `getDocumentUrl` in parallel,
   against an 8 s budget (`DOC_FETCH_BUDGET_MS`). The tab is sent to the short-lived URL, or to the stored
   `storageUrl` when none came or it names a different file (`resolveDocumentOpenUrl`). A `.docx` goes
   through Microsoft's Office Online viewer (`officeViewerUrl`). With no document, or a failed read, the
   blank tab closes and a lightbox says so (with a retry message on a failure).
5. Rapid repeat taps are ignored while a fetch is in flight (`_docFetching`).

**Fields, access and paths:** `docs/DATA_MODEL.md` → circulars.
