/**
 * functions/documents.js — the DOCUMENT-AND-NOTIFICATION domain: ingestHuddle (./huddle-ingest.js), getDocumentUrl,
 * rotateDocumentLinks (./doc-link-rotation.js), the three onDocumentCreated triggers, the scheduled pay reminder
 * (./pay-reminder.js), the master admin's two notices — the Error Log (./error-log-notify.js) and the website
 * (./site-watch.js) — and their helpers. A function no longer exported is deleted by the deploy's `--force`.
 *
 * A FACTORY: `buildDocumentEndpoints(deps)` takes the shared infrastructure as ARGUMENTS, so index.js stays the
 * COMPOSITION ROOT (sw-asset-check reads the VAPID literal there) and a Node test can pass a FAKE admin SDK. Its own
 * tools it requires directly (the module cache shares index.js's `admin`).
 *
 * Deploy surface: index.js re-exports the handlers under the SAME names. A handler not re-exported from index.js does
 * not exist to Firebase.
 */

const { onRequest }         = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule }        = require('firebase-functions/v2/scheduler');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const crypto = require('crypto');
const { getAuth } = require('firebase-admin/auth');
const { isPayCutoffDay } = require('./pay-cycle');
const { buildPushPayload } = require('./push-notices');
const { mayReceiveDocumentUrl, resolveKind, kindFromBody, signedUrlExpiry, SIGNED_URL_TTL_MS,
    isSignablePathForKind } = require('./doc-url-core');
const { setupWebPush, fanOutPush } = require('./push');
const { bearerToken, requireAdmin, readJsonBody } = require('./request-helpers');
const { sendPayReminder } = require('./pay-reminder');
const { notifyAdminOfErrorLog } = require('./error-log-notify');
const { checkSite } = require('./site-watch');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');
const { rotateDocumentLinks: rotateLinks } = require('./doc-link-rotation');
const { buildIngestHuddle, FLOW_UPLOADER } = require('./huddle-ingest');

/**
 * Build the document-domain endpoints. Called once from index.js with the shared infra.
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.HUDDLE_SECRET
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {string}   deps.VAPID_PUBLIC_KEY
 * @param {string}   deps.STAFF_SITE_URL
 * @param {(req: any, res: any, logTag: string) => Promise<string|null>} deps.readRawBody
 * @param {() => { year: number, month: number, day: number }} deps.nowInLondon  TZ-independent London calendar date
 * @param {number}   deps.MAX_FILE_BYTES
 * @param {number}   deps.MAX_HUDDLE_HTML_CHARS
 * @param {string[]} deps.ADMIN_FUNCTION_ORIGINS  the CORS allowlist for the endpoints the browser calls here
 * @param {Record<string, any>} deps.rosterMembers  roster-members.json: the pay reminder's audience, and the admin
 */
function buildDocumentEndpoints({
    HUDDLE_SECRET, VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL,
    readRawBody, nowInLondon,
    MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS, ADMIN_FUNCTION_ORIGINS, rosterMembers,
}) {

    // Set to true and redeploy to silence every Huddle notification (e.g. while the staff site is down). Check
    // STAFF_SITE_URL first: taps that 404 have meant a wrong path, not a down site.
    const HUDDLE_PUSH_PAUSED = false;

    /**
     * Is the document just written under `date` the LATEST of its kind (what a tap opens)? A back-filled older one
     * announced as "Latest …" sends staff to one they had read. A FAILED read answers true: a missed arrival is
     * invisible, a wrong buzz is one extra buzz.
     * @param {string} collectionName  'huddles' | 'circulars' | 'newsletters'
     * @param {string} date            YYYY-MM-DD — the document just written
     * @returns {Promise<boolean>}
     */
    async function isLatestOfKind(collectionName, date) {
        try {
            const snap = await getFirestore().collection(collectionName).orderBy('date', 'desc').limit(1).select('date').get();
            if (snap.empty) return true;
            const newest = (snap.docs[0].data() || {}).date;
            return !(typeof newest === 'string' && newest > date);
        } catch (err) {
            console.warn(`[${collectionName}] could not read the latest document — announcing ${date} anyway:`, fieldsOf(err).message);
            return true;
        }
    }

    /**
     * Is this delivery of a "created" event the one that announces the document? Events are delivered AT LEAST once, so
     * the same one can arrive twice, and each would ring every phone. The first leaves `announceClaim` on the record (a
     * corrected file replaces the record and the mark with it, so a repeat after that can ring again), a value of its
     * own: Firestore runs a transaction again after a commit whose answer was lost, and that attempt must know its own
     * claim from another delivery's. A record that is gone, or cannot be claimed, is announced with no mark, for
     * `isLatestOfKind`'s reason.
     * @param {string} collectionName @param {string} date @returns {Promise<{ mine: boolean, mark?: string }>}
     */
    async function claimAnnouncement(collectionName, date) {
        const ref  = getFirestore().collection(collectionName).doc(date);
        const mark = crypto.randomUUID();
        try {
            return await getFirestore().runTransaction(async tx => {
                const snap = await tx.get(ref);
                if (!snap.exists) return { mine: true };
                const holder = (snap.data() || {}).announceClaim;
                if (holder && holder !== mark) return { mine: false };
                if (!holder) tx.update(ref, { announceClaim: mark });
                return { mine: true, mark };
            });
        } catch (err) {
            console.warn(`[${collectionName}] could not claim the notice for ${date} — announcing it anyway:`, fieldsOf(err).message);
            return { mine: true };
        }
    }

    /** A broadcast that reached nobody is tried ONCE more, as nothing need ask again: the flow has its 200, and a repeat of
     * an event may have stood aside for this one. A push that fails is logged, never thrown.
     * @param {string} label  for the log @param {() => Promise<number>} send @returns {Promise<number>} how many took it */
    async function sendTwiceIfUnheard(label, send) {
        const once = async () => {
            try {
                return await send();
            } catch (err) {
                console.warn(`[${label}] Push fan-out error:`, fieldsOf(err).message);
                return 0;
            }
        };
        return await once() || once();
    }

    /**
     * What every create trigger does: announce the document, once, if it is the latest of its kind. Where nobody was
     * reached its own mark goes, so a later repeat of the event is one more chance.
     * @param {string} collectionName @param {string} date
     * @param {string} label  the trigger's name, for the log
     * @param {() => Promise<number>} send  how many subscriptions took it
     */
    async function announceCreated(collectionName, date, label, send) {
        if (!(await isLatestOfKind(collectionName, date))) {
            console.log(`[${label}] ${date} is older than the latest of its kind — not announced as "Latest"`);
            return;
        }
        const { mine, mark } = await claimAnnouncement(collectionName, date);
        if (!mine) {
            console.log(`[${label}] ${date} was already announced — this event is a repeat`);
            return;
        }
        console.log(`[${label}] ${date} — fanning out push`);
        if (await sendTwiceIfUnheard(label, send) || !mark) return;
        await getFirestore().collection(collectionName).doc(date).update({ announceClaim: FieldValue.delete() }).catch(() => {});
    }

    // It shares this domain's latest-of-kind question and the Huddle send, so HUDDLE_PUSH_PAUSED governs both doors.
    const ingestHuddle = buildIngestHuddle({
        HUDDLE_SECRET, VAPID_PRIVATE_KEY, readRawBody, nowInLondon,
        MAX_FILE_BYTES, MAX_HUDDLE_HTML_CHARS, isLatestOfKind, announceHuddle,
    });

/**
 * onHuddleCreated — fires on the first upload for a date, from Power Automate or the Operations card. It announces only
 * a hand upload, and only when that date is now the latest Huddle. A re-upload for the same date is an UPDATE, not a
 * CREATE, so a hand correction never re-notifies.
 */
const onHuddleCreated = onDocumentCreated(
    {
        document: 'huddles/{date}',
        secrets:  [VAPID_PRIVATE_KEY],
        region:   REGION,
    },
    async event => {
        const date       = event.params.date;
        // event.data can be undefined (the doc deleted before the trigger read it): throwing would force a retry.
        const snap = event.data;
        if (!snap) {
            console.warn(`[onHuddleCreated] No snapshot for ${date} — skipping`);
            return;
        }
        const uploadedBy = snap.data().uploadedBy || '';

        // ingestHuddle notifies for its own uploads, so without this guard all staff are notified twice.
        if (uploadedBy === FLOW_UPLOADER) {
            console.log(`[onHuddleCreated] Skipping — Power Automate upload already notified via ingestHuddle`);
            return;
        }
        console.log(`[onHuddleCreated] Manual upload by "${uploadedBy}" for ${date}`);
        await announceCreated('huddles', date, 'onHuddleCreated', () => sendHuddlePushNotifications(date, VAPID_PRIVATE_KEY));
    }
);

// ── onCircularCreated / onNewsletterCreated ──
// The create trigger is the single notification source for these two. CREATE only, so a correction re-uploaded to the
// same date does not re-notify. It fires for Admin SDK writes too, so a future ingestCircular/ingestNewsletter must
// only WRITE the doc, never also fan out push inline as ingestHuddle does.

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
    return accepted;
}

/**
 * The sender's line after a broadcast: how many subscriptions TOOK it, never an unconditional "sent".
 * @param {string} what  e.g. "[push] Huddle notification for 2026-08-30"
 * @param {number} accepted
 */
function logAccepted(what, accepted) {
    if (accepted > 0) console.log(`${what} — ${accepted} subscription(s) accepted`);
    else console.warn(`${what} — no subscription accepted it`);
}

const onCircularCreated = onDocumentCreated(
    { document: 'circulars/{date}', secrets: [VAPID_PRIVATE_KEY], region: REGION },
    // No "this week's": a document's words never say WHEN (`sendHuddlePushNotifications` says why).
    event => announceCreated('circulars', event.params.date, 'onCircularCreated',
        () => sendDocPushNotifications('circular', 'The latest retail update. Tap to read it.', VAPID_PRIVATE_KEY))
);

const onNewsletterCreated = onDocumentCreated(
    { document: 'newsletters/{date}', secrets: [VAPID_PRIVATE_KEY], region: REGION },
    event => announceCreated('newsletters', event.params.date, 'onNewsletterCreated',
        () => sendDocPushNotifications('newsletter', 'News from around Marylebone. Tap to read it.', VAPID_PRIVATE_KEY))
);


/**
 * Fan out the Huddle notification. Never "Today's"/"Tomorrow's": a Huddle is the next day's plan, sent the evening
 * before, so a day-relative label is wrong by the time it is read (.claude/rules/notifications.md). Shared by
 * ingestHuddle and onHuddleCreated, so the pause above stops both.
 * @param {string} huddleDate  YYYY-MM-DD, for the log only
 * @param {import('firebase-functions/params').SecretParam}  vapidPrivate
 */
async function sendHuddlePushNotifications(huddleDate, vapidPrivate) {
    if (HUDDLE_PUSH_PAUSED) {
        console.log(`[push] HUDDLE_PUSH_PAUSED=true — skipping notifications for ${huddleDate}.`);
        return 0;
    }
    setupWebPush(vapidPrivate, VAPID_PUBLIC_KEY);
    // Every body is ONE pattern (owner decision): a plain sentence of fact, then a "Tap to …" action.
    const accepted = await fanOutPush(buildPushPayload({
        feature: 'huddle',
        body:    'The plan for the day ahead. Tap to read it.',
        baseUrl: STAFF_SITE_URL,
    }), '[push]');
    logAccepted(`[push] Huddle notification for ${huddleDate}`, accepted);
    return accepted;
}

/** ingestHuddle's own announcement. @param {string} date YYYY-MM-DD */
function announceHuddle(date) {
    return sendTwiceIfUnheard('ingestHuddle', () => sendHuddlePushNotifications(date, VAPID_PRIVATE_KEY));
}

/**
 * sendPayReminderNotification — daily at 08:00 London time; on a pay cut-off Saturday it reminds CEA and CES members to
 * enter their hours. This decides WHEN; who it reaches, and why, is ./pay-reminder.js.
 *
 * The cut-off mirrors isCutoffDate() in special-days.js (the cycle is roster-members.json's `payCycle`; cut-off = the
 * Saturday 6 days before payday). A bank holiday that moves a payday back is NOT replicated, so the reminder would name
 * the Friday. No payday the app covers is moved today; payday-cutoff-parity.test.mjs fails the day one is — replicate
 * it then.
 *
 * A RUN THAT REACHED NOBODY FAILS, so Cloud Scheduler tries again: this is the one send of the four weeks, and without
 * a retry a minute's fault in Auth or Firestore lost it in silence. Only then, so no phone is sent it twice.
 */
const sendPayReminderNotification = onSchedule(
    {
        schedule:          '0 8 * * *',
        timeZone:          'Europe/London',
        region:            REGION,
        secrets:           [VAPID_PRIVATE_KEY],
        retryCount:        3,
        minBackoffSeconds: 120,   // so the tries are spread over about a quarter of an hour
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
            const accepted = await sendPayReminder({ payday, roster: rosterMembers, vapidPrivate: VAPID_PRIVATE_KEY,
                vapidPublic: VAPID_PUBLIC_KEY, STAFF_SITE_URL });
            if (accepted === 0) throw new Error('the pay reminder reached no device');
        } catch (err) {
            console.error('[payReminder] Unhandled error:', err);
            throw err;
        }
    }
);

/**
 * sendErrorLogNotification — every fifteen minutes: when new entries have reached the Error Log, tell the ADMIN's
 * devices, at most once an hour. Why a schedule, who is told and the record: ./error-log-notify.js; the rules:
 * ./error-log-notice.js. One copy, one run at a time in it (a copy takes eighty by default), so two checks never overlap.
 */
const sendErrorLogNotification = onSchedule(
    {
        schedule:       '*/15 * * * *',
        timeZone:       'Europe/London',
        region:         REGION,
        secrets:        [VAPID_PRIVATE_KEY],
        maxInstances:   1,
        concurrency:    1,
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

/** watchSite — every half hour: does the app's website load? The rules: ./site-watch.js. Never beside the check above. */
const watchSite = onSchedule(
    {
        schedule:       '7,37 * * * *',
        timeZone:       'Europe/London',
        region:         REGION,
        secrets:        [VAPID_PRIVATE_KEY],
        maxInstances:   1,
        concurrency:    1,
        timeoutSeconds: 120,   // two looks and the half minute between them
    },
    async () => {
        try {
            await checkSite({ vapidPrivate: VAPID_PRIVATE_KEY, vapidPublic: VAPID_PUBLIC_KEY, STAFF_SITE_URL, roster: rosterMembers });
        } catch (err) {
            console.error('[siteWatch] Unhandled error:', err);
            throw err;
        }
    }
);

    /**
     * POST /getDocumentUrl — a SHORT-LIVED URL for the latest document of one kind (owner decision;
     * `AUTH_AND_SESSIONS.md` → "The document files (E6)").
     * FIVE PROPERTIES, EACH LOAD-BEARING (1, 2 and 5 are argued in doc-url-core.js):
     * 1. THE CALLER NAMES A KIND, NEVER A PATH (`resolveKind`).
     * 2. THE DOOR MIRRORS `firestore.rules` (`mayReceiveDocumentUrl`).
     * 3. `checkRevoked: true` — a disabled member must not mint URLs for an hour on a cached token.
     * 4. IT SIGNS THE LATEST, as the viewer opens the latest — no id to tamper with.
     * 5. THE PATH IS BOUND TO THE KIND (`isSignablePathForKind`), as `firestore.rules` also does — asked here for
     *    documents written before that rule.
     * ⚠️ DEPLOY PREREQUISITE: `getSignedUrl` signs as the runtime service account, which must hold
     * `roles/iam.serviceAccountTokenCreator` ON ITSELF, or every call fails at signing and the client falls back to the
     * stored URL. RECOVERY_RUNBOOK.md records the grant.
     * Request:  POST { "kind": "huddle" | "circular" | "newsletter" }, Authorization: Bearer <ID token>
     * Success:  200 { url, expiresAt, fileType, storagePath }   (storagePath: the file signed — see below)
     * Refusals: 405 method · 401 no/invalid token · 403 no door · 400 unknown kind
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

            const kind = resolveKind(kindFromBody(req.body, req.rawBody));
            if (!kind.ok) { res.status(400).json({ error: 'Unknown document kind' }); return; }

            let snap;
            try {
                snap = await getFirestore().collection(kind.collection)
                    .orderBy('date', 'desc').limit(1).select('storagePath', 'fileType').get();
            } catch (err) {
                console.error(`[getDocumentUrl] ${kind.kind} lookup failed:`, err);
                res.status(503).json({ error: 'Could not look up the document' });
                return;
            }
            if (snap.empty) { res.status(404).json({ error: `No ${kind.label} has been published yet` }); return; }

            const data = snap.docs[0].data() || {};
            if (!isSignablePathForKind(kind.kind, data.storagePath)) {
                // The server wrote this path, so a bad one is our defect, not the caller's: log it and refuse.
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
                // Almost always the IAM grant above. 503 (not 500) so the client falls back to the stored URL.
                console.error('[getDocumentUrl] signing failed — is serviceAccountTokenCreator granted?', err);
                res.status(503).json({ error: 'Document signing unavailable' });
                return;
            }

            // THE DOOR, NEVER THE PERSON: naming the member would make every document open a NAMED server-side access
            // trail, where `recordOpen` keeps who opened what on the device.
            const door = claims.admin === true ? 'admin' : 'member';
            console.log(`[getDocumentUrl] signed ${kind.kind} for a ${door} `
                + `(${SIGNED_URL_TTL_MS / 60000} min)`);
            // THE FILE IT SIGNED TRAVELS WITH THE URL: an upload between the client's read of "the latest" and this one
            // would hand document A a url for document B. `storagePath` is versioned per upload, so the client uses the
            // url only when it matches the document it holds.
            res.status(200).json({ url, expiresAt, fileType: data.fileType || null, storagePath: data.storagePath });
            return;
        },
    );

    /**
     * POST /rotateDocumentLinks — a NEW key for every stored document file's permanent link (owner decision —
     * ARCHITECTURE.md EXC-007). Admin only; the work is ./doc-link-rotation.js. A PREVIEW unless the body says exactly
     * `rotate: true`.
     * Request:  POST { "rotate": true } to change anything, Authorization: Bearer <ID token>
     * Success:  200 RotationReport (doc-link-rotation.js)
     * Refusals: 405 method · 401 no/invalid/revoked token · 403 not admin
     *           503 { changed: false } the records or files could not be read — and then NOTHING changed.
     *           A 503 WITHOUT `changed: false` is the platform's (an instance dying, perhaps halfway through
     *           the writes), and proves nothing
     */
    const rotateDocumentLinks = onRequest(
        {
            region:         REGION,
            // Well under a minute in practice; the margin keeps a slow Storage day from being cut off mid-file.
            timeoutSeconds: 300,
            cors:           ADMIN_FUNCTION_ORIGINS,
        },
        async (req, res) => {
            if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
            const admin = await requireAdmin(req, res, 'rotateDocumentLinks');
            if (!admin) return;
            const rotate = readJsonBody(req).rotate === true;
            let report;
            try {
                report = await rotateLinks({
                    bucket: getStorage().bucket(), db: getFirestore(), rotate,
                    newKey: () => crypto.randomUUID(),
                });
            } catch (err) {
                console.error('[rotateDocumentLinks] could not read the documents — nothing was changed:', err);
                // `changed: false` is the card's to read: only this body may say so (above).
                res.status(503).json({ error: 'Couldn’t read the documents, so nothing was changed', changed: false });
                return;
            }
            // Counts, and which admin: the paths of any failures travel back in the answer, where the admin can act on them.
            console.log(`[rotateDocumentLinks] ${rotate ? 'rotated' : 'previewed'} by ${admin.email}: ${report.files} files, `
                + `${report.linked} linked (${report.recordsDeadLink} dead stored links), ${report.unlinkedWithKey} unlinked with a key, `
                + `${report.unlinkedTooNew} too new to clear, ${report.held} held; `
                + `rotated ${report.rotated} (${report.recordsMended} dead stored links mended), cleared ${report.cleared}, changed ${report.changedDuringRun}, `
                + `failed ${report.failed.length}`);
            res.status(200).json(report);
            return;
        },
    );

    return { ingestHuddle, getDocumentUrl, rotateDocumentLinks, onHuddleCreated, onCircularCreated, onNewsletterCreated, sendPayReminderNotification, sendErrorLogNotification, watchSite };
}

module.exports = { buildDocumentEndpoints };
