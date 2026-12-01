# DATA_MODEL.md — the Firestore collections

*Not version-stamped; not a runtime asset.*

**What it is, and what it is NOT.** It records what each collection HOLDS and what its fields MEAN —
the part no other artefact can express. It also summarises who may read and write each one, and that
half is a **convenience copy**: `firestore.rules` is the authority, `npm run test:rules` proves the
rules behave as written, and `firestore-contract-parity.test.mjs` proves they were written to match
the client. When this document and the rules disagree, **the rules are right and this is a bug**.

### Firestore collections

**overrides**
```
(doc id)     MANUAL records: `m_<date>_<encodeURIComponent(memberName)>` — ONE document per member
             and date (`manualOverrideId` in override-id.js), so two editors saving the same day land
             on one document. The second is refused, naming the day, whenever it can check the
             server (offline the later save still wins: KNOWN_LIMITATIONS.md → "Two editors on one
             day"). A save also deletes any older manual record for that day, so earlier duplicates
             clear as days are re-saved. ROSTER IMPORTS keep random ids on purpose — an import and a
             manual record for one day coexist by design, the manual one winning
             (shouldReplaceOverride). Records written before the fixed ids keep their random ids
             until next saved.
             THE RULES HOLD AN `m_` ID TO ITS BODY: the id must equal `m_` + `date` + `_` + the
             memberName with spaces as `%20` — otherwise one member could create a colleague's id
             under their own name and lock the colleague out of saving that day. Rules have no
             encoder, so a roster name with any other encoded character would be refused on every
             manual save; override-utils.test.mjs fails first.
date         "YYYY-MM-DD"
memberName   Must match teamMembers[n].name exactly — one char mismatch = silent failure
type         "spare_shift" | "shift" | "rdw" | "annual_leave" | "correction" | "sick" | "other"
             Retired: "allocated" | "overtime" | "swap". No document is of these types since the
             4 Nov 2026 conversion (Allocated shift and Swap → shift; Overtime → rdw on a base rest
             day, shift on a working day; any on a Sunday → rdw). The names survive in `replacedType`
value        "HH:MM-HH:MM" for shift/rdw; "SPARE" for spare_shift; "AL" for annual_leave; "RD" for correction; "SICK" for sick;
             an Other day uses the grammar FLAVOUR[" RDW"][" HH:MM-HH:MM"] — the flavours are the keys
             of `OTHER_FLAVOURS` (other-day.js, the grammar's single source), then an optional
             rest-day marker and optional actual times (see OTHER_DAYS.md)
note         WRITE-ONLY, and always `""`. The rules require the field present and a string, so every
             write still sends it — but nothing in the app can produce a value for it and nothing
             displays one. Its read paths were removed on the owner's decision: nobody used it, and
             free text about a named colleague is a GDPR exposure with no purpose. Dropping the field
             itself is a THREE-PUSH backend-first sequence, because `hasOnly` and the `is string`
             check fail in opposite directions: (1) rules drop the `is string`/`size()` requirement
             while keeping `note` in `hasOnly`; (2) the client stops writing it; (3) rules drop it
             from `hasOnly`. Doing (2) or (3) first permission-denies every override write.
source       "manual" | "roster_import" — required by Firestore rules; written by all override save paths.
             The rules let ONLY the admin write "roster_import" (the import runs on the admin-only
             Operations page); a member or manager may write "manual" only
changedBy    Optional — display name of who last changed the override. The rules require it to EQUAL
             the writer's own bound name (`memberName()`), so "Last saved by" cannot be forged (a
             manager writing on behalf stamps their own name, which is what the field means)
replacedType Optional — the `type` of the override this document REPLACED, or absent when it
             replaced nothing. A write is delete-then-set, so recording annual leave DESTROYS the
             override that said what the day was; on a SWAPPED-IN day (a `shift` on a base rest day)
             that was the only evidence the member was contracted to work it, and without it
             `consumesEntitlement` sees a rest day and charges nothing. Stamped by
             `nextReplacedType` (override-utils.js), which INHERITS when the type is unchanged so a
             re-save cannot erase the context, and CHAINS THROUGH an absence on a type change —
             swap → sick → AL keeps `shift`, because an absence carries no contract information.
             Absent on documents written before the field existed; readers treat absence as "ask
             the base roster", so no migration is needed.
             Its values are the `type` vocabulary plus the three retired names, which leave or an
             absence written over one of those days before the conversion still carries:
             `swap`/`allocated` read as contracted, `overtime` as voluntary (`LEGACY_OVERRIDE_TYPES`,
             override-utils.js). They decide whether that leave cost a day, so they stay readable,
             and the rules still accept them because a re-save carries the name forward.
leaveYear    Optional — on ANNUAL LEAVE DATED IN JANUARY only: the year whose allowance the day
             comes out of, when that is the PREVIOUS year (owner, 3 Nov 2026; every January from
             2026 on, owner, 15 Nov 2026). Absent means the day counts against its own year — the
             default, so no migration. The rules hold the shape: `annual_leave`, a January date, and
             exactly the date's year minus one, as an integer. Who may set it is the ordinary
             isolation — a member on their own leave, a manager or the admin on anyone's. "No more
             than last year has left" is a count across documents, which rules cannot take, so the
             app refuses it (`leaveYearChoices`, al-entitlement.js). Read by `leaveYearOf`
             (leave-year.js); `countedAlDates` (al-entitlement.js) counts a day towards that year,
             which is why it reads the next January as well as its own year. Carried forward by
             `nextLeaveYear` on every rewrite that keeps the day annual leave — a write is
             delete-then-set, so without that an edit would quietly move it back. Dropped when the
             day stops being annual leave. The depot workbook records carried days as one number
             added to the next year (AL_WORKBOOK.md §9), so the two agree on next year's remaining
             and differ on last year's by exactly the carried days.
uploadId     Optional — on leave written by a Save on Operations → Annual Leave sheet only: the id of
             that Save's log (`alUploads/{id}`), so its Undo can tell its own writes from a later
             change. Judging by who wrote a record and when cannot: the same admin changing a day in
             another tab while the Save ran leaves a record exactly like the Save's. Every other save
             replaces the whole record and never writes the field, so a record still carrying the id
             is the Save's own write and nothing since — or that Save's Undo putting back a day the
             Save removed, so a second press after one cut short knows it. The rules allow it to the admin only, on
             manual annual leave only, in the shape of a Firestore auto-id; `buildOverrideWrite`
             writes it from its own third argument alone, never from the fields it is given, so a save
             that copies a record it read cannot carry the mark forward. Absent on records written
             before the Save wrote it, whose logs offer no undo (`writesMarked`, alUploads below).
             Read by the Save's read-back and its Undo, and by the checked commit's re-run, which takes
             a record for a save's own landed write only with that save's mark (`commitChecked`).
createdAt    Firestore server timestamp — the rules require it to BE the server's clock at the write
             (`== request.time`), on create and on the fixed-id update alike, so the newest-wins
             ordering cannot be gamed. firestore.rules.test.mjs writes the real
             `buildOverrideWrite` output against all three pins
```
Override cache key: `"memberName|YYYY-MM-DD"`

**huddles**
```
date         "YYYY-MM-DD" — also the document ID
storageUrl   Permanent tokenised download URL (both manual upload and Cloud Function ingest — the ingest path uses a download token, NOT a signed URL: GCS caps v4 signed-URL expiry at 7 days, too short for the 3-month retention window). The app opens a short-lived URL from `getDocumentUrl` first and falls back to this one (ARCHITECTURE.md EXC-007). `rotateDocumentLinks` (Operations → Document links) replaces its key, never its path, and only it may: the rules refuse a browser write that keeps `storagePath` and changes this (`linkChangesOnlyWithFile`), so a re-sent upload write cannot put an old link back
storagePath  Firebase Storage object path, e.g. "huddles/2026-06-25-lv9kab12.pdf" — versioned suffix
             prevents overwriting the old file before Firestore commits; absent on the oldest docs —
             uploadHuddle's cleanup falls back to "huddles/{date}.{fileType}";
             pruneOldHuddles deletes this exact path, and reclaims other "huddles/<date>" objects
             (legacy paths, orphans) only when a day old and named by no live document.
             The rules bind it to its own collection (`huddles/<name>.pdf|docx`), because
             `getDocumentUrl` hands this path to the Admin Storage API, which would sign any object
fileType     "pdf" | "docx" — the short form on both paths: browser writes are rule-constrained to
             ['pdf','docx'], and the Cloud Function ingest writes the same (`functions/huddle-ingest.js`)
uploadedAt   Firestore server timestamp — the rules require `== request.time` of a client write
uploadedBy   Member name string (manual upload) or "power-automate" (Cloud Function ingest)
htmlContent  Converted HTML string — present when a DOCX was uploaded/ingested; absent for PDFs. At most 250 KB (the rules cap it)
```
Reads: a bound member identity (`isMember()` — AUTH_AND_SESSIONS.md invariant 19) or `admin`. The client also refuses the read at source while the Calendar is locked (CALENDAR_DATA.md 15; Huddle notification tap behaviour in OPERATIONS_REFERENCE.md).
Writes: require auth + admin claim. Cloud Function writes via Admin SDK (bypasses rules).
Auto-prunes: docs older than **3 months** (Firestore doc + Storage file) are deleted by `pruneOldHuddles()` in `functions/huddle-retention.js`, awaited at the end of every `ingestHuddle` run (the daily path). Shorter than the circulars' and newsletters' 6 months because Huddles are higher-volume and rarely referenced after the day. Storage delete on `/huddles` requires the admin-delete rule.

**staffContact**
```
memberName  Must match teamMembers[n].name exactly — used as the document ID
workEmail   Work email address (5–200 chars; must be the `@chilternrailways.co.uk` domain — case-insensitive, anchored so look-alikes/subdomains are rejected, and no whitespace in the local part). Enforced by firestore.rules AND the client `isChilternWorkEmail()` (roster-data.js, single source `CONFIG.WORK_EMAIL_DOMAIN`); keep the two in sync
updatedAt   Firestore server timestamp
```
Read/write restricted: owner can read/write/delete their own doc; admin can read, write and delete any.
The owner test is a bound member identity (`memberName()` — AUTH_AND_SESSIONS.md invariant 19) — anonymous sessions, and the retired PIN's, cannot write.
Purpose: account recovery. Self-service recovery by email is not built — `SECURITY_RELEASE_PLAN.md` track C2.
Read/written/deleted by: `getStaffContact` / `saveStaffContact` / `deleteStaffContact` in `firebase-client.js`, called from `settings-app.js` (own email) and from `operations-app.js`'s **Account status** card (admin set/edit/remove on a member's behalf, and `getAllStaffContacts` to read every doc).

**passwordStatus** (`AUTH_AND_SESSIONS.md` → "Password migration status")
```
memberName   Must match teamMembers[n].name exactly — used as the document ID
passwordSetAt  Firestore server timestamp — the LAST time the member set their own password (Settings → Password). Written by the client (owner only).
resetAt        Firestore server timestamp — the last time this member's account was put back on their surname default: an admin reset (resetMemberPassword), or Set up accounts creating a new account, taking back an account registered outside the app or re-enabling a disabled one (setupRosterAuth). Written only by those Cloud Functions (Admin SDK, bypasses rules), and always BEFORE the password changes.
```
"Migrated" (has set their own password) = `passwordSetAt` present AND `passwordSetAt >= resetAt` (a later admin reset re-flags the account as surname-default). No password material is ever stored — only these two timestamps, which drive the Operations **Account status** table and the Settings status chip/nudge.
Read: owner or admin. Create/update (client): only the owner, only the `passwordSetAt` key, and it must equal `request.time` (so a client can only stamp "I just set my password now" on its own doc). `resetAt` is un-writable by any client. Delete: denied for everyone.
Written/read by: `savePasswordSetAt` / `getPasswordStatus` (owner) in `firebase-client.js` — the stamp is called by `changeOwnPassword` (`own-password.js`) once the password itself has changed, from Settings' card and the forced change (`password-force.js`) alike; `getAllPasswordStatus` (admin, reads all) from `operations-app.js` (Account status card); and the `resetMemberPassword` and `setupRosterAuth` Cloud Functions (write `resetAt`).

**resetRequests** (`AUTH_AND_SESSIONS.md` → "The reset-request queue")
```
memberName   Must match teamMembers[n].name exactly — used as the document ID
requestedAt  Firestore server timestamp — when they last asked
count        int — asks since the admin last cleared the row (so "asked 3 times" is visible)
provisioned  boolean — whether a Firebase account exists at all. false ⇒ the remedy is Set up
             accounts, NOT Reset. The login overlay must never distinguish these two (it would leak
             which names are provisioned); the admin's own card has no such constraint.
disabled     boolean — the account exists but is disabled (a leaver's, or one brought back since the
             last Set up accounts). A reset is refused for it; the remedy is Set up accounts, which
             re-enables it. Written beside `provisioned`, and absent with it when the lookup failed.
notifiedAt   Firestore server timestamp — when a push about this row was last ACCEPTED by at least
             one of the admin's subscriptions. Written only after `sendTargetedPush` reports a
             non-zero count, and read only by the global coalescing decision, which asks "was the
             admin actually reached inside the window?" — never "did another request arrive?",
             which would let a first push that failed silence a second member's real request for
             the rest of the window. Absence fails OPEN (notify).
notifyClaimedAt Firestore server timestamp — this row's request is SENDING the admin push now. Set in
             the same transaction that reads every row's `notifiedAt`, so one request in a burst
             claims and the rest coalesce; deleted when the send ends, and ignored once older than
             `ADMIN_NOTIFY_CLAIM_MS`, so a sender that died cannot hold the queue.
```
**Doc ID = the member name, deliberately:** the collection can never exceed the roster size, so
flooding a public endpoint is impossible BY CONSTRUCTION rather than by rate limiting.
Read: admin only. **Create/update: DENIED to every client, including the admin** — the only writer is
the `requestPasswordReset` Cloud Function via the Admin SDK, because the member who needs this has
forgotten their password and so has no Firebase identity to write with. Delete: admin only (clearing
an actioned row).
No free text is ever stored — an unauthenticated endpoint writing caller-controlled strings into an admin
UI is an injection surface for no benefit; the name comes from the server-owned `activeMembers` list,
never the request body, which is what makes it safe for the card to render.
Written by: the `requestPasswordReset` function. Read/cleared by: `getResetRequests` / `clearResetRequest`
in `firebase-client.js`, called from `operations-app.js`'s **Password Reset Requests** card. The member's
end is the login overlay's "Can't get in?" link (`requestPasswordReset` in `firebase-client.js` — the one
caller there that sends NO auth token).
**Admin notification:** a genuinely-RECORDED request (never a throttled repeat — the throttle is the
notification's rate limit too) pushes `🙋 Reset requests — N waiting` to the admin, deep-linking to
`operations.html#reset-requests`. It goes through `sendTargetedPush`, **not** `fanOutPush` (a lockout
broadcast to all staff would be a leak): filtered by the `owner` uid, failing closed at every step, with
deliberately **no fall-back-to-everyone branch** (`functions/push.js` header). Accepted cost: an admin
subscription record with no `owner` gets no push until it is re-saved (toggling the bell off and on
does it). The push can never fail the request — the row is the doorbell, the push a courtesy on top.
`.claude/rules/notifications.md` owns the payload rules.

**pushSubscriptions**
```
endpoint     Browser push endpoint URL — also used (hashed) as the document ID
keys.p256dh  base64url-encoded p256dh public key
keys.auth    base64url-encoded auth secret
subscribedAt Firestore server timestamp — required by the rules
owner        Optional — the writer's Firebase Auth uid, stamped by `savePushSubscription`
```
Written by `savePushSubscription`, deleted by `deletePushSubscription` in `firebase-client.js`.
Each document ID is a SHA-256 hash of the endpoint URL (first 20 hex chars). One doc per subscribed browser/device.
Read by the push senders in `functions/push.js` (Admin SDK) — `fanOutPush` for the broadcasts, `sendTargetedPush` for a notice addressed to named members (one person, the Overtime participants, or the pay reminder's CEA and CES members); a send that meets a 410/404 deletes that record server-side.
Client read: denied (`allow read: if false`) — no client may enumerate endpoints/keys.
Create/update: a signed-in member or the admin (never an anonymous token or the retired PIN viewer),
never from a member's sign-in older than their last `resetAt` (`signedInSinceLastReset`: a reset's
revocation reaches a token only when it renews, up to an hour later), shape-validated (`endpoint`,
`keys.p256dh`, `keys.auth`, `subscribedAt`, and the optional `owner`). When `owner` is present the rules
require it to equal `request.auth.uid`, and an update to a doc that already carries an `owner` must come
from that same uid — or from the SAME BROWSER, proved by an unchanged `endpoint` AND `keys`, because a
session that ends without a sign-out leaves the record owned by the last member and the next one on that
phone must be able to re-save it. A session can only ever claim a subscription its own browser holds. A
legacy doc with NO `owner` may be claimed only with its `endpoint` unchanged, or anybody could repoint a
colleague's record at another URL and silently end their notifications.
**Delete (per-owner, A5 / F-SEC-5):** a signed-in member or the admin (`isKnownIdentity` — never an
anonymous token, and never the PIN viewer) may delete a doc **only if `resource.data.owner ==
request.auth.uid`**, OR the doc carries **no `owner`** (legacy docs — kept deletable so VAPID-rotation
cleanup can't be locked out; orphans left by a uid change are swept server-side by `fanOutPush`'s 410/404
cleanup), OR the doc is **already gone** — a no-op, so a second sign-out is not read as a refusal that
drops the browser subscription. An identity that merely knows a doc id cannot delete somebody else's
subscription.
Also deleted: on the drawer's Sign out (`releaseDevicePush`, `notif.js`), and for a confirmed leaver by
`setupRosterAuth`'s sweep (`releasePushForOwner`, `functions/push.js`). Why each exists:
`.claude/rules/notifications.md`.

**viewerAttempts** (the RETIRED staff PIN's throttle — leftover data, awaiting the owner's purge)

Its only writer, `unlockCalendarViewer`, was deleted in the PIN's server release, and so was its rules
block: no rule matches the collection, so every client is refused it, the admin included. What is left
in it — throttle rows keyed by a hashed source, never a member or a raw address, and one
`_lockout-record` of times and counts — is purged by hand (OPERATIONS_REFERENCE.md → "The staff PIN
(retired)", step 3); **delete this entry then.**

**clientErrors**
```
memberName   Display name of the member whose session caught the error (≤ 100 chars)
page         Filename where the error occurred (e.g. "admin.html") (≤ 100 chars)
message      Error message string — capped at 300 chars
stack        Stack trace string — capped at 800 chars
appVersion   APP_VERSION string at time of capture
userAgent    navigator.userAgent — capped at 150 chars
timestamp    Firestore server timestamp (when the error occurred) — the rules require `== request.time`
resolved     boolean — false on create (the rules require it); set to true by admin to dismiss
resolvedAt   Firestore server timestamp — set when an admin resolves; retention is measured from this, not from `timestamp`
```
Write: a signed-in member or the admin (`isKnownIdentity`); shape-validated by Firestore rules.
Read/update/delete: admin only (`request.auth.token.admin == true`).
Written by: `logClientError` (built in `analytics-client.js`, re-exported by `firebase-client.js`), called fire-and-forget from `error-reporter.js`.
Also read by: the admin's Error Log notification (`functions/error-log-notify.js`), every fifteen minutes — the entries after its line (`timestamp >`, ordered, at most 101), for COUNTS only; it never copies a name, page or message anywhere. Its record is **errorLogNotice**, below.
Read/resolved by: `getClientErrors` / `resolveClientError` (same home), called from the Error Log card (`operations-errors.js`). `getClientErrors` queries unresolved and resolved separately (single-field equality, no composite index, so **no `orderBy`**: above 100 unresolved, the 100 shown are arbitrary, not the newest), and fetches one more than each cap (100, and 200 resolved) so `truncated` / `resolvedTruncated` put up a "showing the first 100" banner rather than hiding the rest silently — its JSDoc has the reasoning. The prune is a third read: records whose `resolvedAt` is past `CLIENT_ERROR_RETENTION_MS` (`client-errors.js`) — a single-field range, auto-indexed — at most 200 per Error Log open, deleted. The cut-off is the server's time as far as the client can prove it (the admin's ID token's issue time), never the device's clock; with no such time nothing is deleted.

**errorLogNotice** (the admin's Error Log notification record) — one document, `state`
```
announcedThrough  the timestamp of the last Error Log entry a notice that REACHED a device covered —
                  that entry's own Timestamp, never one rebuilt from milliseconds (Firestore keeps
                  microseconds, and a line rounded down would announce the same entry every hour)
lastAttemptAt     when a notice was last attempted, sent or not — the hour between notices runs from it
```
**Server-only: `allow read, write: if false`**, the admin included. The only writer is the scheduled
`sendErrorLogNotification` (`functions/error-log-notify.js`) via the Admin SDK: a client that could
write it could move the line past entries nobody has been told about, or hold the hourly gap shut.
Holds no entry, name or message — two timestamps. The first check after a deploy creates it with the
line at that moment, so the existing backlog is never announced. The rules: `functions/error-log-notice.js`.

**oneOffPushes** (a dated one-off notification's send record) — one document per one-off push; the first is
`newlink-vote-2026`
```
claimedAt   when a run claimed the send — created in a transaction that refuses when the document exists,
            BEFORE the send, so a schedule delivered twice sends once
outcome     'claimed' (the send has not finished, or its run died) · 'sent' · 'reached no device' · 'failed'
addressed   names on the audience list; resolved — accounts found for them; accepted — devices that took it
finishedAt  when the send finished, beside the counts
```
**Server-only: `allow read, write: if false`**, the admin included. Its one writer, the New link push
(`functions/newlink-reminder.js`), was removed on 27 Nov 2026 once it had sent, so nothing writes it now; its one
document, `newlink-vote-2026`, is that send's record. Holds no name — counts and two timestamps. Delete it in the
Firebase console when it is no longer wanted; the rule stays for the next one-off push.

**alUploads** (the annual leave uploader's log) — one document per Save on Operations → Annual Leave sheet
```
year              int — the leave file's year (2020–2100, the bounds its format holds)
fileDigest        "sha256:<64 hex>" — the leave file's seal, so the same file uploaded again is recognised
workbookSha256    "<64 hex>" — the workbook's own SHA-256 (the file's `source.sha256`): which copy of the
                  clerks' sheet, exactly
clerksLastSaved   "YYYY-MM-DDTHH:MM:SSZ" — when the workbook was last saved, as the file states it. Never
                  null here: a copy of unknown age cannot be ordered against another, so the Save refuses one
lastSavedByClerk  boolean, or null where the file cannot tell — whether that save was a clerk's
savedAt           Firestore server timestamp — when the Save wrote this log. It is written LAST, from a
                  re-read of what landed
savedBy           the admin's own name (`memberName()`), never anybody else's
appVersion        the release that wrote it (APP_VERSION)
inLine            list of "Name|YYYY-MM-DD" — every sheet leave day the app held as leave once the Save was
                  done: the days it added and the days that were already right. Up to 4,000; empty only
                  where `removed` or `allowances` is not
added             list of "Name|YYYY-MM-DD" — the days this Save CREATED, the only days an undo may remove.
                  Never longer than inLine
writesMarked      Optional, and only ever `true` — every leave record this Save wrote carries this log's id
                  as `uploadId` (overrides above), so its undo asks for the id instead of judging by who
                  wrote the day and when. A log without it is older than the mark: its records carry no
                  id, so it offers no undo — the card names the Save and says why, and the undo takes
                  nothing back for it (al-leave-log.js header)
removed           Optional list of "Name|YYYY-MM-DD" — the days this Save REMOVED: leave the app held that the
                  clerks' sheet did not (owner, 29 Nov 2026: "the workbook is the highest authority"). At most
                  4,000. Absent on a log written before removals; every Save since writes it, `[]` when it
                  removed nothing
fromAbsence       Optional list of "Name|YYYY-MM-DD" — the days among `added` where the Save wrote leave over an
                  ABSENCE the admin answered was leave (owner, 29 Nov 2026), so its undo puts the absence back
                  rather than leave the day empty. Never longer than added. Accepted by the rules from v27.53;
                  written on every log by the release after, `[]` when there are none (absent on an older
                  log, whose undo deletes every day it added)
removedReplaced   Optional list of "Name|YYYY-MM-DD|<type>" — the days among `removed` whose leave had been recorded
                  over a swapped or changed day, with the type it replaced (owner, 29 Nov 2026), so the undo puts
                  the leave back with it. Never longer than removed. Accepted by the rules from v27.56; written
                  on every log by the release after, `[]` when there are none (absent on an older log, whose
                  undo puts every removed day back as plain leave). `<type>` is the replacedType of the leave
                  record that won the day; an entry the undo cannot parse is ignored
fromShift         Optional list of "Name|YYYY-MM-DD|<value>" — the days among `added` where the Save wrote leave over a
                  SHIFT the admin answered was leave, with the shift's value (owner, 29 Nov 2026), so the undo puts
                  the shift back. Never longer than added. Accepted by the rules from v27.56; written on every
                  log by the release after, `[]` when there are none (absent on an older log, whose undo deletes
                  every day it added). The undo treats an entry that does not parse, or whose value is not
                  HH:MM-HH:MM, as no entry
allowances        Optional list of "Name|YYYY|<old>|<new>" — each allowance the Save set from the sheet (owner,
                  30 Nov 2026; `alAllowances` below), <old> empty where the app had no stored figure, so the undo
                  puts the old one back. At most 400. Accepted by the rules from v27.62
startedAt         Optional timestamp, when the Save began; the undo goes from it where earlier than savedAt
undoneAt          Firestore server timestamp — set once, by an undo; absent until then
undoneBy          the admin's own name, set with undoneAt
undone            list of "Name|YYYY-MM-DD" — what the undo took back: every added day gone by its end, whether
                  that press removed it, an earlier press cut short did, or somebody removed it since — so an
                  undo stopped part way is finished by pressing it again. Never longer than added
restored          Optional list of "Name|YYYY-MM-DD" — set with undoneAt: the removed days the undo PUT BACK.
                  Never longer than removed, and never on a log that has no removed
```
**What it is for**: the Save reads it three ways (al-leave-log.js header). A check reads the
logs of the file's year AND the year before, because last year's sheet ran into this January. A sheet
day a log says was brought into line, and the app no longer holds, was removed in the app since: it is
shown, never ticked, so leave cancelled in the app does not come back. A copy of the workbook saved
before the newest one logged is refused by name. An undo removes only `added` days nobody has written
since the Save — a day still holding the log's id — and only a log whose records carry it
(`writesMarked`) has an undo at all. The id is the one field the log needs on the leave record itself,
because no timestamp can tell the Save's own write from the same admin's change made between the Save
and its log. The entries take the override cache key's form, `memberName|YYYY-MM-DD`.
**Admin only, both ways** (`firestore.rules` → alUploads), because it names colleagues against their
leave days. Create: every field and nothing else, `savedAt` the server's clock, `savedBy` the writer's
own bound name, so the admin must be signed in as themselves. Update: the undo only, once, and nothing
the Save wrote may move. A create sent again after its answer was lost arrives as an update and is
refused, so the Save writes its log in a transaction that reads first. Delete: the admin. The rules
cannot check the entries or that `added` lies inside `inLine` (a rule has no loop); the Save must.
**Written by the Save on Operations → Annual Leave sheet** (`al-leave-save.js`, header → "The log is
written last, once"): one log per Save, LAST, from a re-read of what the server then holds, so `added`
names only days the read shows are the Save's own and a Save whose answer was lost is still recorded.
Where that read or the log write fails, the next check of the same file in the same visit writes it; a
closed page loses it (KNOWN_LIMITATIONS.md). A Save that landed nothing writes no log, so the last Save
keeps its Undo. A Save where only rewrites (swaps) landed IS logged, with nothing `added`; the Undo on
offer passes over it to the latest Save that added leave, and an undo takes its days out of every
earlier log as well as its own (`judgeUploads`, al-leave-log.js). A day the Save was refused on is
never in `added`, even when it holds leave exactly like the Save's: that is the admin's own booking. An
Undo sets the three undo fields once; it records nothing only when every added day was changed since.
**Retention:** each Save deletes the logs from before last year (`pruneUploadLogs`), without waiting. A
log is needed only while its year's sheet can still be uploaded — its own year and the January after.
Losing one costs only memory: the next upload of that year behaves like the first.

**alAllowances** (a year's leave allowance, from the clerks' sheet) — one document per member per year, id
`<year>_<memberName>` (owner, 30 Nov 2026)
```
memberName        the member, exactly as teamMembers names them
year              the leave year (2025–2035)
allowance         the year's allowance in whole days (0–60): the sheet's figure less a joiner's reduction,
                  BEFORE days carried forward and before a worked Boxing Day's day in lieu, which the app
                  adds itself (al-entitlement.js → entitlementFor)
source            'leave_sheet'
fileDigest        the leave file the figure came from; '' on a figure an Undo put back, whose file the log does not keep
setAt             Firestore server timestamp
setBy             the admin's own name
```
**What it is for**: the one place a member's allowance for a year can differ from the code's grade
figure — a Dispatcher's days in lieu, a joiner's first year, or any allowance the clerks set otherwise.
Every surface that shows an allowance reads it ahead of `proRatedAL`/`lieuDays` in the member table.
**Read**: every named member and the admin (as `overrides`, so a colleague's leave panel agrees with
the member's own). **Write and delete**: the admin alone, `setBy` the writer's own bound name.
**Written by the leave sheet's Save** (Operations → Annual Leave sheet), for the people ticked, where
the sheet's figure differs; its Undo puts back the figure each log's `allowances` records.
**Accepted by the rules from v27.62; written by the page from the release after.**

**analytics** — anonymous usage counters; **no member identity is ever stored**
```
Document  analytics/pv_<YYYY-MM>   { month: "YYYY-MM", counts: { <pageId>: <int> } }  — page popularity per month
Document  analytics/activeAccounts { months: { "YYYY-MM": <int> }, daily: { "YYYY-MM-DD": <int> } } — member-device counts: per month, and each member-device's ONE count on its latest active day
Document  analytics/origins       { daily: { "<YYYY-MM-DD>|<origin>[|pwa]": <int> } } — WHICH ADDRESS each account is on (migration tracking)
Document  analytics/perf_<YYYY-MM> { month: "YYYY-MM", samples: { "<ver>|<page>|<metric>|<bucket>|<mode>|<conn>": <int> } } — page-load latency. Metrics (`perf-reporter.js` is the list): fcp ("first appears") · domReady ("code loaded") · **ready** ("usable" — the page's own content on screen, from `markPageReady`) · readyUpdate (the wait after a release reload) · rosterSnapshot (the member's own stored roster painted before the sign-in check) · loginTotal (sign-in, page id `login`). **Only time somebody spent waiting**: a load nobody watched records nothing, and `ready` is dropped once the page asked somebody to type. Older months also hold retired metrics: ttfb, the boot phases swBoot/sdkLoad/appBoot, the ladder rungs authBoot/access/rosterCached/rosterLive, readyCached/readyFetched, readyProvisional, swrCount/readyHeavySwr. The `samples` map is exempt from indexing (`firestore.indexes.json`) — every release adds keys, and a full record refuses every later write silently, so the card states how full it is. Admin loads excluded
```
**Page ids and open ids.** `counts` takes one page id per app page and the **document/guide OPEN
counters** — `huddle`, `circular`, `newsletter` and one `guide-*` id per `NAV_GUIDES` entry. The
authoritative list is `pvCountIds()` in `firestore.rules`, judged against the ids a write adds or
changes — so an id can come off it as soon as no client writes it (the month's document keeps the old
key, untouched). Extend it when adding a page or a guide: `firestore-contract-parity.test.mjs` checks it
against the app both ways, so a missing id is a test failure rather than a silently dropped counter. A
page id also needs an entry in `PAGE_META` (`operations-reports.js`), or BOTH reporting cards print the
bare id and a generic 📄; `page-contract-parity.test.mjs` fails on either omission. Opens are
incremented by `recordOpen(itemId, signedIn)` in `usage-reporter.js` at the real "opened" moments
(Huddle viewer auto-open in `calendar-huddle-viewer.js`; the nav-drawer Circular/Newsletter open and the
guide-link taps in `nav-panel.js` — the static guides have no Firebase, so their only in-app route is
where the open is counted; the notification-tap doc viewer's Open button in `calendar-doc-viewer.js`).
Same write-time admin exclusion as page views; no dedup — every open counts. **The guide id lives on its
`NAV_GUIDES` entry and is stamped onto the link as `data-open-id`** — never matched from the href,
because `'./paycalc-guide.html'.includes('guide.html')` is TRUE and a substring test would count every
Pay Calculator Guide open as a Staff Guide open; `firestore-contract-parity.test.mjs` fails if a
`NAV_GUIDES` entry has no `openId`. The Operations Usage card renders them as a separate "Documents &
guides — opens" bar group under Page popularity.

**Active accounts.** Uniqueness is deduped **client-side** (localStorage flags keyed by member name,
which never leave the device), so the server stores *how many* accounts were active, never *which*.
"Last 30 days" = the sum of the `daily` buckets over the rolling window, and **each member-device holds
ONE count there, on its latest active day** (`rollingMove`, usage-stats.js, whose header has the
reasoning): an open on a new day writes `+1` on today and `-1` on the day the count sat on, in one merged
write. The window sum and each address row are clamped at zero, because a lost `+1` leaves its `-1`
behind until that day leaves the window. Counts are per member-device — a usage trend, not an exact
headcount. **The EXACT unique count sits beside it**, from the `getSignInStats` Cloud Function, which
reads Firebase Auth's own `lastSignInTime` — nothing new is stored and no identity returned. It
measures **sign-ins, not activity**: sessions last 60 days and renew on each open in the installed app, so
most page opens are session RESTORES, and the 30-day sign-in window misses anyone who signed in earlier and
uses the app daily, as well as
including anyone who signed in once and stopped. Do not describe it as bounding active people unless
its window is derived from `SESSION_MS`. There is no month-over-month history either (only the LAST
sign-in is stored). Both figures are shown, each labelled with what it measures. `neverSignedIn` is the
actionable number: accounts provisioned by Set up accounts that have never been used.
Write: a signed-in member or the admin (`isKnownIdentity`) — an ANONYMOUS token is refused, because the anonymous provider is still enabled on the project and anyone holding the public API key could mint one. A `pv_`/`perf_` document is accepted only for the present month or one either side, by the server's UTC clock, so no session can create documents for months nobody is in. Nothing in the app signs in anonymously. The same identity is required to write `clientErrors` and `pushSubscriptions`. Values aren't individually validatable (Firestore can't restrict to increment-only) — App Check is the eventual integrity control; the data is non-sensitive aggregate counts. On UPDATE a non-admin write may not remove an existing key (the anti-wipe guard); the moved count's `-1` is an ordinary write the guard allows, because it removes no key (`firestore.rules.test.mjs` writes the real payload as a member, and is refused it as a leftover PIN session). No client delete.
Read: admin only (`request.auth.token.admin == true`).
Written by: `recordPageView` / `recordActiveAccount` in `analytics-client.js`, called from `usage-reporter.js` (`recordUsage`) on every page. Read by: `getUsageStats` in `analytics-client.js`, which also prunes daily buckets older than `DAILY_RETENTION_DAYS` (usage-stats.js) by the same server-proved clock, never the device's, called from the Usage card in `operations-usage.js`. The aggregation maths is the pure `usage-stats.js`.
The `perf_<YYYY-MM>` doc: `recordPageLatency(page, identity?)` in `perf-reporter.js` records the metrics above and calls `recordPerfSample` (analytics-client.js), batched into one merged write per open; the key dimensions are non-identifying — no member, no raw ms. The Operations "App speed" card (`getPerfStats` → `initPageSpeedCard`, `operations-speed.js`) reads THIS month + LAST month (what it shows: its own header). The maths is the pure `perf-stats.js`: `THIN_SAMPLE` governs the whole card, a value that is not a whole-number count is refused when read (any signed-in session writes the values), and the three percentages always add to 100. Versions roll up into ranges (`v20.10–v20.19`) for the reason in `perf-stats.js`'s header, and no range crosses v24.98, where the way of timing changed.

**Per-address migration counters (`analytics/origins`).** While the app is served from BOTH `myb-roster.web.app` and the GitHub Pages mirror, this is the only record of how far the move has got. Keys are `YYYY-MM-DD|<origin>` and `YYYY-MM-DD|<origin>|pwa`; `<origin>` is a closed label set (`web`/`pages`/`fb`/`other`, from `originLabel` — never a raw hostname, whose dots would nest the map key). Deduped client-side per member, and each count MOVES to its member-device's latest day on that address like the account count: `+1` on today, `-1` on the day it left, never anything that names who.

**Two INDEPENDENT dedup flags** (`myb_origin_seen_<member>` and `myb_origin_pwa_<member>`), not one, or whichever mode an account used first would freeze and an install would never be counted; `recordOriginUse({ countVisit, installed, fromDay, fromPwaDay })` takes the two gates separately (why: `usage-reporter.js`). **Deduped on the acting identity** — the signed-in member, or with nobody signed in the Calendar's selected member, so calendar-only staff appear; a signed-in admin records nothing, and an admin SELECTION records the page view but no member-device and no address. The identity never leaves the device. **A SEPARATE doc from `activeAccounts`, deliberately**: that doc's `hasOnly(['months','daily'])` would deny every later write if a client wrote a key ahead of the rules (`recordOriginUse`'s JSDoc in `analytics-client.js`).

**What it cannot see:** it counts OPENS, so an install nobody has opened in 30 days is invisible; someone using both addresses counts on each (which is what half-migrated looks like); and admin loads are excluded like every other metric. The Operations Usage card states all of this under the bars. Written by `recordOriginUse` (built in `analytics-client.js`, re-exported by `firebase-client.js`) ← `_recordOrigin` in `usage-reporter.js`; read by `getUsageStats` → `summariseOrigins`; rendered by `_appendOriginSection` in `operations-usage.js`.

**Admin-exclusion (usage + speed):** both `recordUsage` and `recordPageLatency` drop a session whose SIGNED-IN member is in `CONFIG.ADMIN_NAMES`, so the figures reflect real staff. **Only the signed-in member excludes**: the Calendar's selected member is whose roster is on screen, not who is looking, and on the station PC a selection left on the admin's row would otherwise drop every staff open there. **A release reload records nothing** in the usage counts — the reload the app does itself after an update is not somebody opening a page (about one Calendar open in seven, measured in September 2026). App Speed and the usage counter read the same once-per-load answer (`perf-reporter.loadFollowedRelease`). It is a WRITE-time filter (no identity is stored, so it can't be filtered on read); data from before the filter existed stays polluted. The Operations cards also offer a **This month / Last month** window; active accounts keep their "Last 30 days" rolling figure.

**circulars**
```
date         "YYYY-MM-DD" — also used as the document ID; re-uploading the same date overwrites
storageUrl   Permanent tokenised download URL; as for huddles, only Document links moves it to a new key
storagePath  Firebase Storage object path, e.g. "circulars/2026-06-25-lv9kab12.pdf"
             (versioned suffix prevents overwriting the old file before Firestore commits);
             absent on the oldest docs — pruneOldDocs falls back to "{collection}/{date}.{fileType}".
             Bound by the rules to its own collection, as for huddles
fileType     "pdf" | "docx" (no inline HTML conversion — a PDF opens directly, a Word doc opens via Microsoft's Office Online viewer (`officeViewerUrl`, storage-utils.js) so it renders with images instead of downloading; rule-constrained to [pdf,docx])
uploadedAt   Firestore server timestamp — the rules require `== request.time`; the retention sweep (`pruneOldDocs`) trusts it as its clock
uploadedBy   Member name string
```
Read: a bound member identity (`isMember()` — AUTH_AND_SESSIONS.md invariant 19) or `admin` (matches the Huddle model). Write: admin only (Storage rules also enforce PDF-or-DOCX, ≤20 MB).
Written by: `uploadCircular(date, file, uploadedBy)` in `firebase-client.js`, called from `operations-doc-uploads.js` (the card's settings for `doc-upload.js`).
Read by: `getLatestCircular()` in `firebase-client.js`, called from **`nav-panel.js`** (☰ → Weekly Retail Circular — opens **directly** in a new tab, one tap: a PDF by its URL, a Word doc via the Office Online viewer; the URL is a short-lived one from `getDocumentUrl` when the server grants it, else the stored `storageUrl`) and from **`calendar-doc-viewer.js`** (the `#circular` in-app viewer used by **notification taps only**, which have no user gesture to open the file directly).
Auto-prunes: documents older than 6 months are deleted (Firestore doc + Storage file) fire-and-forget on every upload via `pruneOldDocs()` in `doc-retention.js`.

**newsletters** — the same fields, rules and retention as **circulars**, under `newsletters/`
```
date         "YYYY-MM-DD" — also used as the document ID; re-uploading the same date overwrites
storageUrl   Permanent tokenised download URL; as for huddles, only Document links moves it to a new key
storagePath  Firebase Storage object path, e.g. "newsletters/2026-06-25-lv9kab12.pdf";
             absent on the oldest docs — pruneOldDocs falls back to "{collection}/{date}.{fileType}".
             Bound by the rules to its own collection, as for huddles
fileType     "pdf" | "docx" — opened as for circulars
uploadedAt   Firestore server timestamp — the rules require `== request.time`; the retention sweep (`pruneOldDocs`) trusts it as its clock
uploadedBy   Member name string
```
Written by: `uploadNewsletter(date, file, uploadedBy)` in `firebase-client.js`, called from `operations-doc-uploads.js`.
Read by: `getLatestNewsletter()` in `firebase-client.js`, called from **`nav-panel.js`** (☰ → Marylebone Newsletter, opened as the Circular is) and from **`calendar-doc-viewer.js`** (the `#newsletter` in-app viewer, **notification taps only**).
Also read once per Calendar load, for the latest issue's `date` only (`checkLatestNewsletter`, `newsletter-recency.js`): the ☰ button shows while it is under six weeks old, and the date is kept on the device (localStorage `myb_newsletter_latest`, `''` once the server has said there is none) for every page's drawer to read.

**linkDesigns**
```
name        Design name
patterns    Full-rotation pattern data, one entry per line (`ROTATING_LINES`)
window      The design's own OPERATING WINDOW (when the station is staffed) — `normaliseWindow`,
            link-designer-window.js. Stored PER DESIGN so a proposal can test a moved boundary. Every path
            that rebuilds a design must carry it (`link-designer-design-doc.js`): a design restored without
            it comes back wearing the app default, and the next save writes that default over the
            boundary the design existed to test.
updatedAt   Firestore server timestamp
updatedBy   Member name string — the last to SAVE. A rename on a baseline it could not verify does
            not write it (link-designer-design-store.js), because the content is still that person's.
revision    Optional int >= 1 (absent on designs last written before it existed) — the co-editing
            CONCURRENCY IDENTITY a save compares against, for equality only. A
            transaction writes the value it read + 1; a QUEUED (offline) write stamps the clock in
            ms instead, so it can never equal a colleague's online revision (link-designer-design-store.js).
deletedAt   Optional — Firestore server timestamp. PRESENT = in the "Recently deleted" bin (hidden
            from the picker, restorable until somebody removes it by hand — the bin is permanent and
            nothing expires a design, link-designer-deletion.js); ABSENT = live. Restore clears it with
            deleteField(), so absence is unambiguous.
deletedBy   Optional — display name of whoever deleted it
```
Read: a **named** session — a bound member identity (`isMember()`) or `admin`. Deliberately NOT narrowed to `linksDesigner`: a designer whose token predates that claim must still be able to LOAD the workspace so their first write can permission-deny and self-heal through `writeWithClaimRetry`.
Write: requires the `linksDesigner` claim OR `admin` (H2), and create/update is **shape-validated** — the authoritative key list is the `hasOnly([…])` in `firestore.rules` and the payload builder `docPayload` in `link-designer-design-doc.js`; **do not restate it here** (a copy here once omitted `window` while the rules and the payload carried it). `name` is a 1–100 char string, `patterns` a map, `updatedAt` a timestamp, `updatedBy` a ≤100 char string; `window`, `revision`, `deletedAt` and `deletedBy` are optional and type-checked when present (a live design carries neither delete field). **Each stamp pair is the writer's own**: a write that changes `updatedBy`/`updatedAt`, or `deletedBy`/`deletedAt`, must carry the writer's bound name and the server's time (`request.time`, i.e. `serverTimestamp()`), or leave the pair exactly as it was — a soft delete carries the saver's pair through, and a rename on a stale baseline writes neither — because the store's fallback conflict check trusts `updatedBy` and the bin moves read `updatedAt`. An admin token may stamp without a bound name, never another time. **A hard delete is allowed only on a design already in the bin** (`deletedAt` present), so a client that deletes from a stale list can only fail, never destroy a live design. `linksDesigner` is set by `setupRosterAuth` from `CONFIG.LINKS_DESIGNERS`; every write goes through the design store with `writeWithClaimRetry`, so a stale token self-heals, and saves atomically via `runTransaction`. Designs are **not** member-owned (no per-member isolation — any designer edits, deletes or restores any design).
Written by: `link-designer-design-store.js` — every design write, through `createDesignStore`. Read by: the same store's
`loadAll`, for the load and the refresh alike, which says whether the cache answered (`link-designer-design-load.js` reads it).

**linkTargetSets**
```
name         Set name, 1–60 chars (e.g. "Set A")
slots        The generator target table: [{time: "HH:MM-HH:MM", weekday, sat, sun}], 1–60 rows
spareLines   int, 0–29 — whole cover-week lines
createdBy    The CREATOR's member name — the ownership key. Pinned by the rules to the writer's own
             bound member identity (`memberName()`) on create, and IMMUTABLE on update (ownership is not transferable by editing)
updatedBy    Whoever last wrote (the admin can overwrite anyone's set; createdBy still never moves)
updatedAt    Firestore server timestamp
```
Named snapshots of the generator's target table, shared between the designers, so "others can mess
about but not lose my set" (owner, Aug 2026) holds across devices. Read: named session or admin
(matches linkDesigns, same self-heal reasoning). Create: `linksDesigner` or admin, shape-validated,
`createdBy == memberName()`. Update/delete: only the creator or the admin. The client's
Save button asks the same question (`canOverwriteTargetSet`) but that copy only decides what is
OFFERED — the rules are the protection. Read, overwritten and deleted through `link-designer-target-sets-store.js`
(`list`, `writeIfUnchanged`); a NEW set is created directly by `link-designer-generator-targets.js` (`addDoc`),
which also wires the generator card's Saved sets row; rules covered case-for-case by
`firestore.rules.test.mjs`. There is no bin behind a set: deleting one is final, which is why the
confirm names it and is marked destructive.

**overtimeWindows** — a TREE, not a flat collection, and the only one no client may write
*Overtime is paused (`OVERTIME_AVAILABILITY.md` → Paused): no new window is made, and the purge below goes on removing the ones that exist.*
```
overtimeWindows/{weekEnding}                       the window. Doc id = the week-ending Saturday,
                                                   so a duplicate is impossible BY CONSTRUCTION
  weekEnding / weekStart      "YYYY-MM-DD"
  initialDeadlineAt           Timestamp — 18 days before the Saturday, 12:00 London
  finalDeadlineAt             Timestamp — 11 days before, 12:00 London
  draftRosterDate / finalRosterDate   "YYYY-MM-DD" — calendar dates; "Thursday" has no clock time
  retentionUntil              Timestamp — 91 days after the Saturday, 00:00 London
  policyVersion               int — which milestone rules produced the dates above
  audience                    "restricted" | "all" — resolved SERVER-side at creation, never sent
  createdAt / createdByName / createdByUid
  reminderSentAt              Timestamp — CLAIMED by the scheduler, in a transaction, BEFORE the
                              deadline-morning reminder is sent (stamped after the send, two
                              overlapping runs could both send). Idempotency stamp: it protects the
                              ONE morning against a re-run, and once noon passes the phase moves and
                              the question is closed. Server-written
  reminderOutstanding         int — written AFTER that reminder's send: the participants it was for
                              (not withdrawn, nothing submitted, and not sent the asked notice in
                              the same run); 0 = nobody needed reminding. Absent = outcome not recorded
  reminderAccepted            int — push subscriptions that accepted that reminder (`sendTargetedPush`'s
                              count; 0 = it reached nobody: no account, no subscribed device, or the
                              push failed). Absent = outcome not recorded

  /participants/{memberName}  the FROZEN population. Written once, at creation, never rewritten
    memberName · grade · rosterOrder · createdAt
    uid                       null until that member's first submission, then stamped. Nothing
                              reads it — it is the recovery route if a member is ever renamed
    withdrawn / withdrawnAt / withdrawnBy   present ONLY on a withdrawal — the freeze's one
                              exception, for a LEAVER, who would otherwise stay a permanent
                              non-responder. They come out of `expected`, every panel and the chip;
                              nothing is deleted, and the page names who withdrew them. The member's
                              own state drops the window and a submission is refused
                              (OVERTIME_AVAILABILITY.md invariants 5, 12). Written by
                              `withdrawOvertimeParticipant`, refused on a CLOSED week (that week is
                              the record). Restoring REMOVES the three fields, never writes
                              `withdrawn: false`, so the counts subtract the withdrawn rather than
                              filter for the rest

  /submissions/{memberName}   the HEAD — current answer only
    memberName · uid · currentRevision · days · firstAcceptedAt · updatedAt · lastMutationId
    lastMutationSeenAt · schemaVersion

    /revisions/{rev}          APPEND-ONLY history: weekEnding · memberName · uid · revision · days
                              acceptedAt · mutationId · schemaVersion
                              `acceptedAt` (and the head's updatedAt / firstAcceptedAt) is the instant
                              the server DECIDED the phase, not the later commit, so an answer
                              judged in time is never stamped late
```
**Deadlines are stored, never recomputed** — a window keeps the timetable it ran under even if the
offsets change later, which is what `policyVersion` records. `initialRevision` and `lateInitial` are
**derived** from the revisions (`deriveHistory`), never stored: a stored summary is a second answer
that can disagree with the history it summarises.
Read: reviewer only — `admin` or `manager`. Ordinary members get **nothing** from Firestore; their
whole world arrives through `getMyOvertimeState`, which resolves participation server-side.
Write: **`if false` for every client**, including admin. The only writer is the Admin SDK, through
the one transactional endpoint — so a head can never point at a revision that does not exist.
Retention: enforced in BOTH read endpoints (`getMyOvertimeState`, `getOvertimeManagerOverview`), each
querying with a `retentionUntil` inequality, never in the rules — rules are not filters
(OVERTIME_AVAILABILITY.md invariant 9). `purgeExpiredOvertimeWindows` (daily, 04:00 London) then removes
expired windows bottom-up — revisions → heads → participants → parent, **parent last** (invariant 10).
It **arms itself on a date** (`PURGE_ARMS_AT` / `purgeArmedAt` in `functions/overtime-core.js` —
1 Dec 2026): until then it logs what it would remove and deletes nothing; expired windows are already
invisible and inert.
Written by: `functions/overtime.js`. Read by: `getMyOvertimeState` (members) and `loadWeekDetail` in
`overtime-data.js` (the reviewer's one direct read). Full design: `OVERTIME_AVAILABILITY.md`.

### Authentication — what the rules above depend on

Not a collection. One fact the collections lean on is stated here; everything else about sign-in
lives in its own home and is linked, not restated.

- **Every member rule above keys on a bound identity** — `isMember()` / `memberName()` in
  `firestore.rules`, `AUTH_AND_SESSIONS.md` invariant 19. The `admin`, `manager` and `linksDesigner`
  claims come from `CONFIG.ADMIN_NAMES`, `CONFIG.MANAGER_NAMES` and `CONFIG.LINKS_DESIGNERS` in
  `roster-data.js`, stamped by `setupRosterAuth` from the generated `functions/roster-members.json`.

**Linked, not restated:** session lifetime, claim tiers and what a member may write — `AUTH_AND_SESSIONS.md` (invariants 2, 3, 18, 20); passwords, the surname
default, the admin reset and the forced migration — `AUTH_AND_SESSIONS.md` → "Why it is this way" and `ARCHITECTURE.md`
EXC-005; the retired staff PIN, what its server release removed and the owner's steps after it — OPERATIONS_REFERENCE.md → "The staff PIN (retired)"; the Firebase SDK version and
its service-worker twin — `CLAUDE.md` → Change impact; the sign-in list's grade groups (`CONFIG.GRADE_ORDER`
in `roster-data.js`) and the login-only `managerOnly` rows — `.claude/rules/roster-data.md`.

---
