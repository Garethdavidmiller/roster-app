/**
 * functions/push.js — how this app puts a notification on a phone: the web-push transport (lazy `web-push`,
 * one VAPID setup per instance), the two senders (`fanOutPush` to everyone, `sendTargetedPush` to named uids)
 * and their shared loop (`sendToRecords`: endpoint guard, accepted count, dead-subscription cleanup). Not
 * what a notification SAYS or when: payloads come from `buildPushPayload` (push-notices.js) under
 * `.claude/rules/notifications.md`, which names every sender.
 *
 * THE TWO SENDERS ARE NOT INTERCHANGEABLE: `sendTargetedPush` **fails closed at every step** (no uids, no
 * owner stamp, no matches → send nothing), with deliberately no fall-back-to-everyone — the reset-request
 * notice names a member who cannot get in. Adding a notification: if not every member should read it, it is
 * targeted (`.claude/rules/notifications.md` → the checklist).
 *
 * `getFirestore()` resolves the default app index.js initialised — no second app, no init-order coupling.
 */

const { getFirestore } = require('firebase-admin/firestore');
const { shouldDeleteSubscription, isAllowedPushEndpoint } = require('./push-guards');
const { fieldsOf } = require('./caught');

// Module-level flag so setVapidDetails() is only called once per warm instance.
// Secrets are not available at module init, so we defer to first call.
let _vapidConfigured = false;

// A bound on every send (ms). `sendNotification` has no timeout of its own, so one push service that
// never answers held the whole `allSettled` — and the function with it — until the platform killed
// the request. With it, a stalled endpoint is one failed send.
const SEND_TIMEOUT_MS = 10000;

/**
 * HOW LONG A PUSH SERVICE MAY HOLD EACH NOTICE FOR A PHONE THAT IS OFF.
 *
 * web-push's default is FOUR WEEKS, and nothing here set one — so a phone switched off over a
 * deadline showed "hours cut-off today" or "answers due today" days later, about a day long gone.
 * Each feature now says how long its words stay true. Keyed by TAG, because the tag is what a
 * payload already carries to the senders; an unknown tag gets a day, never four weeks.
 * @type {Readonly<Record<string, number>>} seconds
 */
const PUSH_TTL_BY_TAG = Object.freeze({
    'huddle':         36 * 3600,   // "Latest Daily Huddle": the next day's plan, sent the evening before
    'circular':       72 * 3600,   // weekly documents: still the latest for days
    'newsletter':     72 * 3600,
    'pay-reminder':   12 * 3600,   // "Pay cut-off today"
    'overtime':       12 * 3600,   // "answers due today" / "form open — answer by …"
    'reset-request':   6 * 3600,   // "N waiting" — a queue depth that is stale within hours
    'password-reset':  7 * 24 * 3600,   // tells the member something lasting about their account
    'timetable':      30 * 3600,   // "from Sunday": sent at 18:00 on the Saturday — 30 h reaches a phone that is off until Sunday night (24 h expired at 18:00 Sunday)
    'error-log':      24 * 3600,   // "N new" in the admin's Error Log: still worth reading tomorrow, and the next notice counts what came after
});
const PUSH_TTL_DEFAULT = 24 * 3600;

/**
 * The `web-push` send options for a payload: the transport's timeout plus that notice's TTL.
 * @param {{ tag?: string }} payload
 * @param {number} timeoutMs
 * @returns {{ timeout: number, TTL: number }}
 */
function pushSendOptions(payload, timeoutMs) {
    const ttl = PUSH_TTL_BY_TAG[/** @type {string} */ (payload && payload.tag)];
    return { timeout: timeoutMs, TTL: Number.isFinite(ttl) ? ttl : PUSH_TTL_DEFAULT };
}

// M8: web-push loaded on first push only (see the require note at the top). Cached after first use.
/** @type {typeof import('web-push')|null} */
let _webpush = null;
/** @returns {typeof import('web-push')} the web-push module, required lazily on first use. */
function getWebPush() {
    if (!_webpush) _webpush = require('web-push');
    return _webpush;
}

/**
 * Configure web-push VAPID credentials once per process. The PUBLIC key is a parameter because it lives in
 * `functions/index.js`, where `sw-asset-check.test.mjs` asserts it matches `notif.js` — a mismatch is silent
 * AND permanent.
 * @param {{ value: () => string }} vapidPrivate  the defineSecret handle, read at call time
 * @param {string} vapidPublic                    VAPID_PUBLIC_KEY from index.js
 */
function setupWebPush(vapidPrivate, vapidPublic) {
    if (_vapidConfigured) return;
    getWebPush().setVapidDetails(
        'mailto:noreply@myb-roster.web.app',
        vapidPublic,
        vapidPrivate.value(),
    );
    _vapidConfigured = true;
}

/**
 * Send one payload to each given record and count the ones the push service ACCEPTED — not attempted (a 500
 * or rotated keys would count). Not a read receipt either, so 0 is the trustworthy direction: nobody was
 * reached.
 * Only to a real push service (`isAllowedPushEndpoint`; others skipped and logged, never deleted). Delete
 * ONLY a genuinely dead subscription (410/404): a 401 is a VAPID misconfiguration, and deleting on it would
 * wipe the collection (`shouldDeleteSubscription`, push-guards.js).
 * @param {Array<{ id: string, ref: { delete: () => Promise<unknown> }, data: () => any }>} docs
 * @param {object} payload  JSON-stringified for the push body
 * @param {object} sendOptions  pushSendOptions' answer: the timeout and the TTL
 * @param {string} logTag
 * @returns {Promise<number>} how many records accepted it
 */
async function sendToRecords(docs, payload, sendOptions, logTag) {
    const payloadStr = JSON.stringify(payload);
    let accepted = 0;
    await Promise.allSettled(docs.map(async docSnap => {
        const { endpoint, keys } = docSnap.data();
        if (!isAllowedPushEndpoint(endpoint)) { console.warn(`${logTag} Skipped ${docSnap.id}: not a push-service endpoint`); return; }
        try {
            await getWebPush().sendNotification({ endpoint, keys }, payloadStr, sendOptions);
            accepted += 1;
        } catch (err) {
            if (shouldDeleteSubscription(fieldsOf(err).statusCode)) {
                await docSnap.ref.delete();
                console.log(`${logTag} Removed dead subscription ${docSnap.id}`);
            } else {
                console.warn(`${logTag} Failed for ${docSnap.id}: HTTP ${fieldsOf(err).statusCode} — ${fieldsOf(err).message}`);
            }
        }
    }));
    return accepted;
}

/**
 * Send a payload to the devices of SPECIFIC identities only — e.g. "N. Surname asked for a password reset"
 * for the admin; sent to ~50 staff it would leak who is locked out.
 * **It FAILS CLOSED in three places**, each guarding against telling 50 people something meant for one:
 *   1. Empty/absent `ownerUids` sends NOTHING — no fallback to everyone; that is the bug this shape makes
 *      unwritable.
 *   2. A record with NO `owner` (written before v17.76) is SKIPPED, never assumed. Accepted cost: such a
 *      device gets nothing until its bell is toggled off and on.
 *   3. Zero matches logs and returns: a notice that cannot go privately does not go.
 * Dead-subscription cleanup as fanOutPush (410/404 delete, 401 log-only).
 * @param {object} payload            JSON-stringified for the push body — title, body, url, tag
 * @param {string[]} ownerUids        Firebase Auth uids allowed to receive this
 * @param {string} logTag             Short string for console log lines
 * @param {{ timeoutMs?: number }} [opts]  a per-send bound SHORTER than SEND_TIMEOUT_MS, for a caller
 *                                    whose own answer waits on this send and must end inside its budget
 * @returns {Promise<number>}         How many subscriptions ACCEPTED the push. Zero is the reliable
 *                                    direction: it means nobody was reached, and a caller may act on
 *                                    that. A non-zero count means the push service took the message,
 *                                    not that a phone displayed it.
 */
async function sendTargetedPush(payload, ownerUids, logTag, opts = {}) {
    const uids = Array.from(new Set((ownerUids || []).filter(u => typeof u === 'string' && u)));
    if (uids.length === 0) {
        console.warn(`${logTag} No target uids — sending nothing (never fans out)`);
        return 0;
    }

    // One equality query per uid rather than a single `in` query: `in` caps at 30 values, and the
    // targets run from one member (a password reset) to the CEA and CES members (the pay reminder).
    // Settled one by one, so a lookup that fails costs THAT owner their notice and nobody else's
    // — with `Promise.all`, one transient error lost every target. Never widened: a failed lookup
    // contributes no devices, it does not become "everyone".
    const lookups = await Promise.allSettled(uids.map(uid =>
        getFirestore().collection('pushSubscriptions').where('owner', '==', uid).get()));
    const failed = lookups.filter(r => r.status === 'rejected');
    if (failed.length === uids.length) {
        // Every lookup failed: nobody can be reached. An error, not a warning — a scheduled notice
        // (the pay reminder) has no other trace that it went to no one.
        console.error(`${logTag} Every subscription lookup failed (${failed.length}) — nothing sent`,
            failed[0].reason && failed[0].reason.code);
        return 0;
    }
    if (failed.length) console.warn(`${logTag} ${failed.length} of ${uids.length} subscription lookup(s) failed — those targets are skipped`);
    const docs = lookups.flatMap(r => (r.status === 'fulfilled' ? r.value.docs : []));
    if (docs.length === 0) {
        // Worth a warning, not a silent return: on a fresh project this means the admin has never
        // subscribed, but it ALSO means their subscription predates the owner stamp (see #2 above) —
        // and both look identical from here. Either way the queue still shows on the card.
        console.warn(`${logTag} No owner-stamped subscriptions for ${uids.length} target(s) — nothing sent`);
        return 0;
    }

    // Timeout AND how long the push service may hold it (pushSendOptions — never the 4-week default).
    // A caller's own bound may only be SHORTER: anything else falls back to the transport's.
    const asked = opts && opts.timeoutMs;
    const timeoutMs = typeof asked === 'number' && Number.isFinite(asked) && asked > 0 && asked < SEND_TIMEOUT_MS ? asked : SEND_TIMEOUT_MS;
    const accepted = await sendToRecords(docs, payload, pushSendOptions(payload, timeoutMs), logTag);
    console.log(`${logTag} Targeted send complete — ${accepted} of ${docs.length} subscription(s) accepted`);
    return accepted;
}

/**
 * Delete every push record this account OWNS — the leaver sweep's last step: a member who never signed out
 * keeps an owned record, and `fanOutPush` (which consults no owner) would broadcast to an ex-colleague's
 * phone for ever. A record with no owner is left to the push service's 410. Also called when Set up accounts
 * re-enables an account, and by a lost-phone reset (`lostDevice`). An empty uid touches nothing.
 * @param {string} uid
 * @returns {Promise<number>} how many records were deleted
 */
async function releasePushForOwner(uid) {
    if (typeof uid !== 'string' || !uid) return 0;
    const snap = await getFirestore().collection('pushSubscriptions').where('owner', '==', uid).get();
    await Promise.all(snap.docs.map(d => d.ref.delete()));
    return snap.docs.length;
}

/**
 * Fan out a payload to every subscribed device. 410/404 subscriptions are deleted; a 401 (VAPID
 * misconfiguration) is logged, NEVER deleted (`sendToRecords`).
 * @param {object} payload   Object that will be JSON.stringify'd — must include title, body, url, tag
 * @param {string} logTag    Short string for console log lines, e.g. '[push]'
 * @returns {Promise<number>} How many subscriptions ACCEPTED the push — the same count, with the same
 *                            meaning, as sendTargetedPush returns: 0 means nobody was reached; more
 *                            means the push service took it, not that a phone showed it. The senders
 *                            log it, so "sent" is never printed for a broadcast that reached nobody.
 */
async function fanOutPush(payload, logTag) {
    const snapshot = await getFirestore().collection('pushSubscriptions').get();
    if (snapshot.empty) {
        console.log(`${logTag} No subscriptions — skipping`);
        return 0;
    }

    // Timeout AND how long the push service may hold it (pushSendOptions — never the 4-week default).
    const accepted = await sendToRecords(snapshot.docs, payload, pushSendOptions(payload, SEND_TIMEOUT_MS), logTag);
    console.log(`${logTag} Fan-out complete — ${accepted} of ${snapshot.size} subscription(s) accepted`);
    return accepted;
}


module.exports = { getWebPush, setupWebPush, sendTargetedPush, fanOutPush, releasePushForOwner, pushSendOptions, PUSH_TTL_BY_TAG };
