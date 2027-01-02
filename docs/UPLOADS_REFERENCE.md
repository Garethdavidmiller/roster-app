# Uploads Reference — how the Huddle, the roster and the documents get in

*Not version-stamped; not a runtime asset.*

For when an upload has gone wrong, or its code is changing: the Power Automate flow, the Cloud Functions' requests and
answers, and what happens to a file after it. Uploading one is each card's own steps on Operations.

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
firebase functions:secrets:set HUDDLE_SECRET            # paste it, and say yes to re-deploying
```

Then paste it into both HTTP actions of the flow. To change it later: RECOVERY_RUNBOOK.md, playbook K.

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
`hashchange`, `calendar-doc-tap.js` hands the tap to `calendar-huddle-viewer.js`, which runs `_triggerAutoOpen(huddle)`. The drawer's **Daily Huddle** row uses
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

**Behind a sign-in (owner decision, 7 Sep 2026).** The notification carries no document content; a tap
asks `calendar-doc-access.js`. On a locked device it waits for the Calendar's access decision (without a word, where
it opened the app), then lands on the sign-in card with the tap HELD ("Sign in to read the Daily Huddle"), and
signing in opens the Huddle; no read, cached or live, is issued while locked. A read-tightening like this ships client-first, then the rules.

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
  (`functions/roster-grid-read.js`). A name printed on the sheet that no row could be given, a day header not read Sunday to Saturday, or one row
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
  "sheetWeek": "match",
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

- **`sheetWeek`** — `"match"`, or `"unread"` where the sheet's own printed week could not be read: the review then asks the
  admin to check the PDF is for the week chosen (owner, 25 Dec 2026). Absent from an older response = nothing said.
- **`crossCheck`** — `"complete"` (every member re-verified against the AI's second, column-by-column reading; the
  same model, PDF and call, so **not** an independent witness), `"partial"`, `"unavailable"` (no usable
  `columnScan`), or `"not-applicable"` where the grid's own cells were read. The review shows a note for the middle
  two.
- **`missingMembers`** — members of this `rosterType` with NO row (a dropped row OR a genuine absence), listed on
  the review.
- **`duplicateMembers`** — members with MORE THAN ONE row (`repeatedMembers`, `functions/roster-prompt.js`). The
  first non-empty row is used and the review asks the admin to check each. Absent from an older response = none.
- **`choices`** — the two candidate readings for each cell the cross-check flagged, or the AI read otherwise than the PDF
  prints it, keyed `"memberName|date"`.
- **`geometry`** — the grid witness, which IS independent (the file's coordinates, not the model): `"complete"`,
  `"partial"` (the unmatched are named in the Functions log) or `"unavailable"` (no grid, no text layer,
  `pdfjs-dist` absent, or nobody matched).
- **`geometryRefused`** — names whose rows the witness refused (a claim in an empty cell). Such a row starts
  unticked and counts toward the three-member breaker; its cells are already `UNKNOWN|…` in `parsed`.
- **A sheet for another week** — `409 { "error": "This roster is for the week ending Saturday 12 September 2026, but you chose the week ending Saturday 5 September 2026. Choose the week this roster is for, then select Read roster again.", "sheetWeekEnding": "2026-09-12" }`,
  shown after "Couldn't read the roster:". A PDF printing two different weeks is refused with "Upload one week's
  roster at a time." No heading read refuses nothing: `sheetWeek` is `"unread"`, and the log says "the sheet's own week was not
  checked: …".
- **A sheet for another grade** — `409 { "error": "This looks like the roster for CES, but you chose CEA / Bilingual. Change the roster type to CES, then select Read roster." }`,
  before any AI is asked (`functions/roster-sheet-grade.js`).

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
   | UNREADABLE | the cell could not be read (`UNKNOWN\|`) | nothing until the admin picks one of two readings, or enters the shift (`roster-entry-control.js`) under the same guards as a parsed value; "Rest day — leave it" there clears an earlier upload's record too |

2. **`roster-review-table.js`** draws a card per person under a plain-language summary of what Save will do. **The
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
   (`officeViewerUrl`). With no document, or a failed read, the tab closes and a lightbox says so. A phone that gives no
   tab back (the installed iPhone app, or a pop-up blocker) is handed to the Calendar's own viewer instead, by its hash.
4. Repeat taps on a row are ignored while its own fetch is in flight; the other rows stay live.
