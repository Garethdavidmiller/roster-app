/**
 * functions/documents.js — the DOCUMENT-AND-NOTIFICATION domain of the Cloud Functions: ingestHuddle (Power
 * Automate; ./huddle-ingest.js), getDocumentUrl, rotateDocumentLinks (./doc-link-rotation.js), the three
 * onDocumentCreated triggers, the scheduled pay reminder (./pay-reminder.js), the one-off timetable reminder
 * (sendTimetableReminder), the admin's Error Log notification (./error-log-notify.js), and their helpers (the
 * Huddle prune is ./huddle-retention.js).
 *
 * A FACTORY: `buildDocumentEndpoints(deps)` takes the shared infrastructure (secrets, VAPID public key,
 * STAFF_SITE_URL, readRawBody, size caps) as ARGUMENTS, so index.js stays the COMPOSITION ROOT
 * (sw-asset-check reads the VAPID literal there) and a Node test can pass a FAKE admin SDK. Its own tools it
 * requires directly (the module cache shares index.js's `admin`).
 *
 * Deploy surface: index.js re-exports the handlers under the SAME names. Never export from here directly — a
 * handler not re-exported from index.js does not exist to Firebase.
 */

const { onRequest }         = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule }        = require('firebase-functions/v2/scheduler');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const crypto = require('crypto');
const { getAuth } = require('firebase-admin/auth');
const { isPayCutoffDay } = require('./roster-parse-helpers');
const { buildPushPayload } = require('./push-notices');
const { mayReceiveDocumentUrl, resolveKind, kindFromBody, signedUrlExpiry, SIGNED_URL_TTL_MS,
    isSignablePathForKind } = require('./doc-url-core');
const { setupWebPush, fanOutPush } = require('./push');
const { bearerToken, requireAdmin, readJsonBody } = require('./request-helpers');
const { sendPayReminder } = require('./pay-reminder');
const { notifyAdminOfErrorLog } = require('./error-log-notify');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');
const { rotateDocumentLinks: rotateLinks } = require('./doc-link-rotation');
const { buildIngestHuddle } = require('./huddle-ingest');

/**
 * Build the document-domain endpoints. Called once from index.js with the shared infra.
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.HUDDLE_SECRET
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {string}   deps.VAPID_PUBLIC_KEY
 * @param {string}   deps.STAFF_SITE_URL
 * @param {(req: any, res: any, logTag: string) => Promise<string|null>} deps.readRawBody
 *        shared streaming body reader (also used by parseRosterPDF)
 * @param {() => { year: number, month: number, day: number }} deps.nowInLondon  TZ-independent London calendar date
 * @param {(err: unknown) => boolean} deps.isRetriableFirestoreError  commit-ambiguous classifier
 * @param {number}   deps.MAX_FILE_BYTES
 * @param {number}   deps.MAX_HUDDLE_HTML_CHARS
 * @param {string[]} deps.ADMIN_FUNCTION_ORIGINS  the CORS allowlist for the endpoints the browser calls here
 * @param {Record<string, any>} deps.rosterMembers  the server-owned roster (roster-members.json) — the pay reminder's audience, and the admin the Error Log notification goes to
 */
function buildDocumentEndpoints({
    HUDDLE_SECRET, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL,
    readRawBody, nowInLondon, isRetriableFirestoreError,
    MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS, ADMIN_FUNCTION_ORIGINS, rosterMembers,
}) {

    // Set to true to silence all Huddle push notifications (e.g. while the staff site is genuinely
    // down), then redeploy. Check STAFF_SITE_URL first: taps that 404 have meant a wrong path, not a down site.
    const HUDDLE_PUSH_PAUSED = false;

    /**
     * Is the document just written under `date` the LATEST of its kind (what a tap opens)? A back-filled
     * older document announced as "Latest …" sends staff to one they had read. Asked with the viewer's own
     * query. A FAILED read answers true: a missed arrival is invisible, a wrong buzz is one extra buzz.
     * @param {string} collectionName  'huddles' | 'circulars' | 'newsletters'
     * @param {string} date            YYYY-MM-DD — the document just written
     * @returns {Promise<boolean>}
     */
    async function isLatestOfKind(collectionName, date) {
        try {
            const snap = await getFirestore().collection(collectionName).orderBy('date', 'desc').limit(1).get();
            if (snap.empty) return true;
            const newest = (snap.docs[0].data() || {}).date;
            return !(typeof newest === 'string' && newest > date);
        } catch (err) {
            console.warn(`[${collectionName}] could not read the latest document — announcing ${date} anyway:`, fieldsOf(err).message);
            return true;
        }
    }

    // POST /ingestHuddle — the Power Automate upload (./huddle-ingest.js). It shares this domain's
    // latest-of-kind question and the Huddle send, so HUDDLE_PUSH_PAUSED governs both doors.
    const ingestHuddle = buildIngestHuddle({
        HUDDLE_SECRET, VAPID_PRIVATE_KEY, readRawBody, nowInLondon, isRetriableFirestoreError,
        MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS, isLatestOfKind, sendHuddlePushNotifications,
    });

// ============================================================================
// onHuddleCreated — Firestore trigger
// ============================================================================
/**
 * Fires whenever a new document is created in the `huddles` collection —
 * i.e. the first upload for a given date, whether from Power Automate or
 * from the manual upload card on operations.html. It announces only a hand
 * upload, and only when that date is now the latest Huddle (isLatestOfKind).
 *
 * Re-uploads for the same date (setDoc overwrite) are UPDATE events, not
 * CREATE events, so a hand correction never re-notifies.
 */
const onHuddleCreated = onDocumentCreated(
    {
        document: 'huddles/{date}',
        secrets:  [VAPID_PRIVATE_KEY],
        region:   REGION,
    },
    async event => {
        const date       = event.params.date;
        // event.data is DocumentSnapshot | undefined in Functions v2 (e.g. the doc was
        // deleted before the trigger read it) — guard so a missing snapshot cleanly no-ops
        // instead of throwing a TypeError and forcing a retry with no push sent.
        const snap = event.data;
        if (!snap) {
            console.warn(`[onHuddleCreated] No snapshot for ${date} — skipping`);
            return;
        }
        const uploadedBy = snap.data().uploadedBy || '';

        // Power Automate uploads are handled directly inside ingestHuddle (before the
        // HTTP response, so the container is guaranteed to be alive). This guard is
        // essential — without it, both ingestHuddle and this trigger would fan out push
        // notifications for the same date, double-notifying all staff.
        if (uploadedBy === 'power-automate') {
            console.log(`[onHuddleCreated] Skipping — Power Automate upload already notified via ingestHuddle`);
            return;
        }

        // Manual admin upload — fire push from here (ingestHuddle is not involved), unless it is a
        // back-fill: an older date announced as "Latest Daily Huddle" would open the newer one.
        if (!(await isLatestOfKind('huddles', date))) {
            console.log(`[onHuddleCreated] ${date} is older than the latest Huddle — not announced as "Latest"`);
            return;
        }
        console.log(`[onHuddleCreated] Manual upload by "${uploadedBy}" for ${date} — fanning out push`);
        try {
            await sendHuddlePushNotifications(date, VAPID_PRIVATE_KEY);
        } catch (err) {
            console.warn('[onHuddleCreated] Push fan-out error:', fieldsOf(err).message);
        }
    }
);

// ============================================================================
// onCircularCreated / onNewsletterCreated — Firestore triggers
// ============================================================================
// The create trigger is the single notification source for these two. CREATE only, so a correction
// re-uploaded to the same date (an UPDATE) does not re-notify; a back-filled OLDER date is not announced
// (isLatestOfKind). It fires for Admin SDK writes too, so a future ingestCircular/ingestNewsletter only
// WRITES the doc — and must NOT also fan out push inline, as ingestHuddle does, or it double-notifies.

/**
 * Fan out a document-arrival push for a circular/newsletter, to the design language.
 * @param {'circular'|'newsletter'} feature
 * @param {string} body
 * @param {import('firebase-functions/params').SecretParam} vapidPrivate
 */
async function sendDocPushNotifications(feature, body, vapidPrivate) {
    setupWebPush(vapidPrivate, VAPID_PUBLIC_KEY);
    const accepted = await fanOutPush(buildPushPayload({ feature, body, baseUrl: STAFF_SITE_URL }), `[${feature}]`);
    logAccepted(`[${feature}] Notification`, accepted);
}

/**
 * The sender's line after a broadcast: how many subscriptions TOOK it, never an unconditional "sent"
 * (which a send that reached nobody also printed). The "N of M" beside it is fanOutPush's own line.
 * @param {string} what  e.g. "[push] Huddle notification for 2026-08-30"
 * @param {number} accepted
 */
function logAccepted(what, accepted) {
    if (accepted > 0) console.log(`${what} — ${accepted} subscription(s) accepted`);
    else console.warn(`${what} — no subscription accepted it`);
}

const onCircularCreated = onDocumentCreated(
    { document: 'circulars/{date}', secrets: [VAPID_PRIVATE_KEY], region: REGION },
    async event => {
        const date = event.params.date;
        if (!(await isLatestOfKind('circulars', date))) {
            console.log(`[onCircularCreated] ${date} is older than the latest Circular — not announced as "Latest"`);
            return;
        }
        console.log(`[onCircularCreated] ${date} — fanning out push`);
        try {
            // No "this week's": a document's words never say WHEN (the Huddle's comment below says why).
            await sendDocPushNotifications('circular', 'The latest retail update. Tap to read it.', VAPID_PRIVATE_KEY);
        } catch (err) {
            console.warn('[onCircularCreated] Push fan-out error:', fieldsOf(err).message);
        }
    }
);

const onNewsletterCreated = onDocumentCreated(
    { document: 'newsletters/{date}', secrets: [VAPID_PRIVATE_KEY], region: REGION },
    async event => {
        const date = event.params.date;
        if (!(await isLatestOfKind('newsletters', date))) {
            console.log(`[onNewsletterCreated] ${date} is older than the latest Newsletter — not announced as "Latest"`);
            return;
        }
        console.log(`[onNewsletterCreated] ${date} — fanning out push`);
        try {
            await sendDocPushNotifications('newsletter', 'News from around Marylebone. Tap to read it.', VAPID_PRIVATE_KEY);
        } catch (err) {
            console.warn('[onNewsletterCreated] Push fan-out error:', fieldsOf(err).message);
        }
    }
);

// The web-push TRANSPORT is ./push.js. What stays here is the DECISION to send and what to say,
// which is domain knowledge; how a payload reaches a phone is not.

/**
 * Fan out Huddle push notifications: "📋 Latest Daily Huddle", via buildPushPayload
 * (.claude/rules/notifications.md). Never "Today's"/"Tomorrow's": a Huddle is the next day's plan,
 * sent the evening before, so a day-relative label is wrong by the time it is read. `huddleDate` is
 * logging context only. Shared by ingestHuddle and onHuddleCreated, so the pause above stops both.
 *
 * @param {string}       huddleDate    YYYY-MM-DD — the date the huddle is FOR
 * @param {import('firebase-functions/params').SecretParam}  vapidPrivate  Firebase secret param for VAPID private key
 */
async function sendHuddlePushNotifications(huddleDate, vapidPrivate) {
    if (HUDDLE_PUSH_PAUSED) {
        console.log(`[push] HUDDLE_PUSH_PAUSED=true — skipping notifications for ${huddleDate}.`);
        return;
    }
    setupWebPush(vapidPrivate, VAPID_PUBLIC_KEY);
    // Every body is ONE pattern (owner, 26 Nov 2026): a plain sentence of fact, then a "Tap to …" action.
    const accepted = await fanOutPush(buildPushPayload({
        feature: 'huddle',
        body:    'The plan for the day ahead. Tap to read it.',
        baseUrl: STAFF_SITE_URL,
    }), '[push]');
    logAccepted(`[push] Huddle notification for ${huddleDate}`, accepted);
}

// ============================================================================
// sendPayReminderNotification — scheduled pay cutoff reminder
// ============================================================================
/**
 * Runs daily at 08:00 London time; on a pay cut-off Saturday it reminds CEA and CES members to enter
 * their hours. This decides WHEN; who it reaches, and why, is ./pay-reminder.js.
 *
 * Cutoff date logic mirrors isCutoffDate() in roster-data.js:
 *   - First payday: 13 Feb 2026 (Friday). Cycle: every 28 days.
 *   - Cutoff = Saturday 6 days before payday.
 *   - A bank holiday that moves a payday back is NOT replicated here, so the reminder would name the
 *     Friday. No payday the app covers is moved today, and payday-cutoff-parity.test.mjs fails the
 *     day one is (a one-off bank holiday on a payday, a wider year range): replicate it then.
 */
const sendPayReminderNotification = onSchedule(
    {
        schedule:  '0 8 * * *',
        timeZone:  'Europe/London',
        region:    REGION,
        secrets:   [VAPID_PRIVATE_KEY],
    },
    async () => {
        try {
            const { year, month, day } = nowInLondon();
            const today = new Date(year, month, day);

            if (!isPayCutoffDay(today)) {
                console.log('[payReminder] Not a cutoff date — skipping');
                return;
            }

            // The payday at NOON UTC from the London calendar parts, never local midnight: the ?payday= link
            // comes from toISOString(), and this domain does not depend on Cloud Run's TZ=UTC.
            const payday = new Date(Date.UTC(year, month, day, 12));
            payday.setUTCDate(payday.getUTCDate() + 6);
            console.log(`[payReminder] Cutoff day — sending pay reminder`);
            await sendPayReminder({ payday, roster: rosterMembers, vapidPrivate: VAPID_PRIVATE_KEY,
                vapidPublic: VAPID_PUBLIC_KEY, STAFF_SITE_URL });
        } catch (err) {
            console.error('[payReminder] Unhandled error:', err);
            throw err;
        }
    }
);

// ============================================================================
// sendTimetableReminder — the evening before Chiltern's timetable change
// ============================================================================
/**
 * Runs daily at 18:00 London time and sends on ONE evening: the day before TIMETABLE_CHANGE, when
 * every subscribed device is told that the times change from Sunday and the tap lands on the Trains
 * page. Daily with a date guard rather than a yearly cron, so a forgotten function cannot fire on
 * the same calendar day of some later year; the next timetable change moves the one constant.
 * A broadcast by design — the question in .claude/rules/notifications.md ("would I be happy for all
 * 50 staff to read this?") answers itself for a timetable every member will be asked about.
 */
const TIMETABLE_CHANGE = Object.freeze({ year: 2026, month: 11, day: 13 });   // Sunday 13 December 2026 (month 0-based)
// The push's words come from the constant, so moving it moves the guard AND the sentence. documents-endpoints.test.mjs
// also holds this date equal to trains-data.js's CHANGE_DATE, and to a Sunday (the headline says so). The Settings
// Notifications card keeps a client copy (notif-card-core.js, listing "Timetable changes" only until this send),
// held to this one and to the 18:00 schedule below by notif-card-core.test.mjs — move all three together.
const MONTH_WORDS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TIMETABLE_CHANGE_WORDS = `${TIMETABLE_CHANGE.day} ${MONTH_WORDS[TIMETABLE_CHANGE.month]}`;
const sendTimetableReminder = onSchedule(
    {
        schedule:  '0 18 * * *',
        timeZone:  'Europe/London',
        region:    REGION,
        secrets:   [VAPID_PRIVATE_KEY],
    },
    async () => {
        try {
            const { year, month, day } = nowInLondon();
            const eve = new Date(Date.UTC(TIMETABLE_CHANGE.year, TIMETABLE_CHANGE.month, TIMETABLE_CHANGE.day - 1));
            if (year !== eve.getUTCFullYear() || month !== eve.getUTCMonth() || day !== eve.getUTCDate()) {
                console.log('[timetable] Not the evening before the change — skipping');
                return;
            }
            setupWebPush(VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY);
            const accepted = await fanOutPush(buildPushPayload({
                feature: 'timetable',
                body:    `Chiltern’s times change on ${TIMETABLE_CHANGE_WORDS}. Tap to see what changes at Marylebone.`,
                baseUrl: STAFF_SITE_URL,
                url:     `${STAFF_SITE_URL}/trains.html`,
            }), '[timetable]');
            logAccepted('[timetable] Timetable reminder', accepted);
        } catch (err) {
            console.error('[timetable] Unhandled error:', err);
            throw err;
        }
    }
);

// ============================================================================
// sendErrorLogNotification — the admin's Error Log notification
// ============================================================================
/**
 * Every fifteen minutes: when new entries have reached the Error Log, tell the ADMIN's devices, at most
 * once an hour. A schedule rather than a trigger on each entry, because every signed-in member can write
 * an entry; the reasons, the audience and the record are ./error-log-notify.js,
 * and the rules ./error-log-notice.js. One instance at a time, so two checks never overlap.
 */
const sendErrorLogNotification = onSchedule(
    {
        schedule:       '*/15 * * * *',
        timeZone:       'Europe/London',
        region:         REGION,
        secrets:        [VAPID_PRIVATE_KEY],
        maxInstances:   1,
        timeoutSeconds: 60,
    },
    async () => {
        try {
            await notifyAdminOfErrorLog({ vapidPrivate: VAPID_PRIVATE_KEY, vapidPublic: VAPID_PUBLIC_KEY,
                STAFF_SITE_URL, roster: rosterMembers });
        } catch (err) {
            console.error('[errorLog] Unhandled error:', err);
            throw err;
        }
    }
);

    /**
     * POST /getDocumentUrl — a SHORT-LIVED URL for the latest document of one kind (owner, 19 Sep 2026; the
     * options costed in `AUTH_AND_SESSIONS.md` → "The document files (E6)").
     * FIVE PROPERTIES, EACH LOAD-BEARING:
     * 1. THE CALLER NAMES A KIND, NEVER A PATH (`resolveKind`, a frozen allowlist) — a signer that signs what
     *    it is told is an arbitrary-read hole.
     * 2. THE DOOR MIRRORS `firestore.rules` (`mayReceiveDocumentUrl`, pinned to the rules text by
     *    `doc-url-core.test.mjs`).
     * 3. `checkRevoked: true` — a disabled member must not mint URLs for an hour on a cached token.
     * 4. IT SIGNS THE LATEST, as the viewer opens the latest — no id to tamper with.
     * 5. THE PATH IS BOUND TO THE KIND: the signer bypasses `storage.rules`, so `firestore.rules` refuses a
     *    foreign path and `isSignablePathForKind` refuses to act on one (for documents written before the
     *    rule).
     * ⚠️ DEPLOY PREREQUISITE: `getSignedUrl` signs as the runtime service account, which must hold
     * `roles/iam.serviceAccountTokenCreator` ON ITSELF, or every call fails at signing and the client falls
     * back to the stored URL. RECOVERY_RUNBOOK.md records the grant.
     * Request:  POST { "kind": "huddle" | "circular" | "newsletter" }, Authorization: Bearer <ID token>
     * Success:  200 { url, expiresAt, fileType, storagePath }   (storagePath: the file signed — see below)
     * Refusals: 405 method · 401 no/!valid token · 403 no door · 400 unknown kind
     *           404 nothing published yet · 503 signing unavailable (the IAM case above)
     */
    const getDocumentUrl = onRequest(
        {
            region:         REGION,
            timeoutSeconds: 30,
            cors:           ADMIN_FUNCTION_ORIGINS,
        },
        async (req, res) => {
            if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }

            const bearer = bearerToken(req);
            let claims;
            try {
                // checkRevoked — property 3 above.
                claims = await getAuth().verifyIdToken(bearer, true);
            } catch (_) {
                res.status(401).json({ error: 'Unauthorised' });
                return;
            }
            if (!mayReceiveDocumentUrl(claims)) {
                res.status(403).json({ error: 'Forbidden' });
                return;
            }

            // kindFromBody, not `req.body.kind` — an unparsed body (no JSON Content-Type) would
            // otherwise be refused as an unknown kind, which is the one thing it is not.
            const kind = resolveKind(kindFromBody(req.body, req.rawBody));
            if (!kind.ok) { res.status(400).json({ error: 'Unknown document kind' }); return; }

            // The LATEST of that kind — the same query, on the `date` field, the viewer opens with.
            let snap;
            try {
                snap = await getFirestore().collection(kind.collection)
                    .orderBy('date', 'desc').limit(1).get();
            } catch (err) {
                console.error(`[getDocumentUrl] ${kind.kind} lookup failed:`, err);
                res.status(503).json({ error: 'Could not look up the document' });
                return;
            }
            if (snap.empty) { res.status(404).json({ error: `No ${kind.label} has been published yet` }); return; }

            const data = snap.docs[0].data() || {};
            // FOR THIS KIND — not merely well-formed. The signer bypasses storage.rules, so a
            // circulars document carrying a huddles path (or any other) must not be signed: see
            // doc-url-core.js for why the kind is an argument rather than an assumption.
            if (!isSignablePathForKind(kind.kind, data.storagePath)) {
                // The server wrote this path; a bad one is our defect, not the caller's. Say so in
                // the log and refuse — never hand an unchecked path to the signer.
                console.error(`[getDocumentUrl] ${kind.kind} ${snap.docs[0].id} storagePath is missing or not a ${kind.collection}/ path`);
                res.status(503).json({ error: 'That document cannot be opened right now' });
                return;
            }

            const expiresAt = signedUrlExpiry(Date.now());
            let url;
            try {
                [url] = await getStorage().bucket().file(data.storagePath)
                    .getSignedUrl({ action: 'read', expires: expiresAt });
            } catch (err) {
                // Overwhelmingly the IAM grant in the prerequisite above. 503 (not 500) so the
                // client reads it as "try the old way", which is what its fallback is for.
                console.error('[getDocumentUrl] signing failed — is serviceAccountTokenCreator granted?', err);
                res.status(503).json({ error: 'Document signing unavailable' });
                return;
            }

            // ── THE DOOR, NEVER THE PERSON: naming the member would make every document open a NAMED
            // server-side access trail, where `recordOpen` keeps who opened what on the device. Which door,
            // and whether signing works, need no identity; named auditing would be a decision, not a log line.
            const door = claims.admin === true ? 'admin' : 'member';
            console.log(`[getDocumentUrl] signed ${kind.kind} for a ${door} `
                + `(${SIGNED_URL_TTL_MS / 60000} min)`);
            // ── THE FILE IT SIGNED TRAVELS WITH THE URL: an upload between the client's read of "the latest"
            // and this one would hand document A a url for document B. `storagePath` is versioned per upload
            // (`<kind>/<date>-<uploadId>`), so it names the exact FILE (a same-day re-upload keeps the doc id);
            // the client uses the url only when it matches the document it holds.
            res.status(200).json({ url, expiresAt, fileType: data.fileType || null, storagePath: data.storagePath });
            return;
        },
    );

    /**
     * POST /rotateDocumentLinks — a NEW key for every stored document file's permanent link (owner, 12 Nov
     * 2026 — ARCHITECTURE.md EXC-007). Admin only; the work is ./doc-link-rotation.js, this is the door and
     * the log line. A PREVIEW unless the body says exactly `rotate: true`.
     * Request:  POST { "rotate": true } to change anything, Authorization: Bearer <ID token>
     * Success:  200 RotationReport (doc-link-rotation.js)
     * Refusals: 405 method · 401 no/invalid/revoked token · 403 not admin
     *           503 { changed: false } the records or files could not be read — and then NOTHING
     *           changed, because the read is finished before the first write and every write is
     *           caught per file. A 503 WITHOUT `changed: false` is the platform's, and proves nothing
     */
    const rotateDocumentLinks = onRequest(
        {
            region:         REGION,
            // A few hundred files at four at a time is well under a minute; the margin is for a slow
            // Storage day, so a run is never cut off by the platform halfway through a file.
            timeoutSeconds: 300,
            cors:           ADMIN_FUNCTION_ORIGINS,
        },
        async (req, res) => {
            if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
            if (!(await requireAdmin(req, res, 'rotateDocumentLinks'))) return;
            const rotate = readJsonBody(req).rotate === true;
            let report;
            try {
                report = await rotateLinks({
                    bucket: getStorage().bucket(), db: getFirestore(), rotate,
                    newKey: () => crypto.randomUUID(),
                });
            } catch (err) {
                console.error('[rotateDocumentLinks] could not read the documents — nothing was changed:', err);
                // `changed: false` is the card's to read. The platform answers a 503 of its own when an
                // instance dies, which may be halfway through the writes, so only this body may say so.
                res.status(503).json({ error: 'Couldn’t read the documents, so nothing was changed', changed: false });
                return;
            }
            // Counts only: the admin who pressed it is the only possible caller, and the paths of any
            // failures travel back in the answer, where the admin can act on them.
            console.log(`[rotateDocumentLinks] ${rotate ? 'rotated' : 'previewed'}: ${report.files} files, `
                + `${report.linked} linked (${report.recordsDeadLink} dead stored links), ${report.unlinkedWithKey} unlinked with a key, `
                + `${report.unlinkedTooNew} too new to clear, ${report.held} held; `
                + `rotated ${report.rotated} (${report.recordsMended} dead stored links mended), cleared ${report.cleared}, changed ${report.changedDuringRun}, `
                + `failed ${report.failed.length}`);
            res.status(200).json(report);
            return;
        },
    );

    return { ingestHuddle, getDocumentUrl, rotateDocumentLinks, onHuddleCreated, onCircularCreated, onNewsletterCreated, sendPayReminderNotification, sendTimetableReminder, sendErrorLogNotification };
}

module.exports = { buildDocumentEndpoints };
