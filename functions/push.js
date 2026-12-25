/**
 * functions/push.js — how this app puts a notification on a phone: the web-push transport, the two senders
 * (`fanOutPush` to everyone, `sendTargetedPush` to named uids) and their shared loop. Not what a notification SAYS or
 * when: payloads come from `buildPushPayload` (push-notices.js) under `.claude/rules/notifications.md`.
 *
 * THE TWO SENDERS ARE NOT INTERCHANGEABLE: `sendTargetedPush` **fails closed at every step** (no uids, no owner stamp,
 * no matches → send nothing), with deliberately no fall-back-to-everyone — the reset-request notice names a member who
 * cannot get in. If not every member should read a notification, it is targeted.
 */

const { getFirestore } = require('firebase-admin/firestore');
const { shouldDeleteSubscription, isAllowedPushEndpoint } = require('./push-guards');
const { NOTIFICATION_FEATURES } = require('./push-notices');
const { fieldsOf } = require('./caught');

// setVapidDetails() once per warm instance, on first call: secrets are not available at module init.
let _vapidConfigured = false;

// A bound on every send (ms). `sendNotification` has none of its own, so one push service that never answers would hold
// the function until the platform killed it.
const SEND_TIMEOUT_MS = 10000;

/**
 * Each feature's `ttlSeconds` (push-notices.js), keyed by TAG, because the tag is what a payload carries to the
 * senders. An unknown tag gets a day, never web-push's four weeks.
 * @type {Readonly<Record<string, number>>} seconds
 */
const PUSH_TTL_BY_TAG = Object.freeze(Object.fromEntries(Object.values(NOTIFICATION_FEATURES).map(f => [f.tag, f.ttlSeconds])));
const PUSH_TTL_DEFAULT = 24 * 3600;

/**
 * The `web-push` send options for a payload: the timeout plus that notice's TTL.
 * @param {{ tag?: string }} payload
 * @param {number} timeoutMs
 * @returns {{ timeout: number, TTL: number }}
 */
function pushSendOptions(payload, timeoutMs) {
    const ttl = PUSH_TTL_BY_TAG[/** @type {string} */ (payload && payload.tag)];
    return { timeout: timeoutMs, TTL: Number.isFinite(ttl) ? ttl : PUSH_TTL_DEFAULT };
}

// M8: web-push loaded on first push only.
/** @type {typeof import('web-push')|null} */
let _webpush = null;
/** @returns {typeof import('web-push')} the web-push module, required lazily on first use. */
function getWebPush() {
    if (!_webpush) _webpush = require('web-push');
    return _webpush;
}

/**
 * Configure web-push VAPID credentials once per process. The PUBLIC key is a parameter because it lives in
 * `functions/index.js`, where `sw-asset-check.test.mjs` asserts it matches `notif.js` — a mismatch is silent AND
 * permanent.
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
 * Send one payload to each given record and count the ones the push service ACCEPTED — not attempted, and not a read
 * receipt either, so 0 is the trustworthy direction: nobody was reached. Only to a real push service (others skipped
 * and logged, never deleted). Deletes ONLY a genuinely dead subscription (404/410); a 401 is our own
 * VAPID fault, and deleting on it would wipe the collection (push-guards.js).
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
                await docSnap.ref.delete().then(
                    () => console.log(`${logTag} Removed dead subscription ${docSnap.id}`),
                    (e) => console.warn(`${logTag} Could not remove dead subscription ${docSnap.id}: ${fieldsOf(e).message}`));
            } else {
                console.warn(`${logTag} Failed for ${docSnap.id}: HTTP ${fieldsOf(err).statusCode} — ${fieldsOf(err).message}`);
            }
        }
    }));
    return accepted;
}

/**
 * Send a payload to the devices of SPECIFIC identities only — e.g. "N. Surname asked for a password reset" for the
 * admin.
 * **It FAILS CLOSED in three places**, each guarding against telling 50 people something meant for one:
 *   1. Empty/absent `ownerUids` sends NOTHING — no fallback to everyone.
 *   2. A record with NO `owner` (an old one) is SKIPPED, never assumed. Accepted cost: such a device gets nothing until
 *      its bell is toggled off and on.
 *   3. Zero matches logs and returns: a notice that cannot go privately does not go.
 * @param {object} payload            JSON-stringified for the push body — title, body, url, tag
 * @param {string[]} ownerUids        Firebase Auth uids allowed to receive this
 * @param {string} logTag             Short string for console log lines
 * @param {{ timeoutMs?: number }} [opts]  a per-send bound SHORTER than SEND_TIMEOUT_MS, for a caller
 *                                    whose own answer waits on this send
 * @returns {Promise<number>}         How many subscriptions ACCEPTED the push (`sendToRecords`)
 */
async function sendTargetedPush(payload, ownerUids, logTag, opts = {}) {
    const uids = Array.from(new Set((ownerUids || []).filter(u => typeof u === 'string' && u)));
    if (uids.length === 0) {
        console.warn(`${logTag} No target uids — sending nothing (never fans out)`);
        return 0;
    }

    // One equality query per uid: `in` caps at 30 values. Settled one by one, so a failed lookup costs THAT owner their
    // notice and nobody else's. Never widened: it contributes no devices, it does not become "everyone".
    const lookups = await Promise.allSettled(uids.map(uid =>
        getFirestore().collection('pushSubscriptions').where('owner', '==', uid).get()));
    const failed = lookups.filter(r => r.status === 'rejected');
    if (failed.length === uids.length) {
        // An error, not a warning: a scheduled notice has no other trace that it went to no one.
        console.error(`${logTag} Every subscription lookup failed (${failed.length}) — nothing sent`,
            failed[0].reason && failed[0].reason.code);
        return 0;
    }
    if (failed.length) console.warn(`${logTag} ${failed.length} of ${uids.length} subscription lookup(s) failed — those targets are skipped`);
    const docs = lookups.flatMap(r => (r.status === 'fulfilled' ? r.value.docs : []));
    if (docs.length === 0) {
        // A warning, not a silent return: the admin has never subscribed, OR their subscription predates the owner
        // stamp (2 above), and both look identical from here.
        console.warn(`${logTag} No owner-stamped subscriptions for ${uids.length} target(s) — nothing sent`);
        return 0;
    }

    // A caller's own bound may only be SHORTER.
    const asked = opts && opts.timeoutMs;
    const timeoutMs = typeof asked === 'number' && Number.isFinite(asked) && asked > 0 && asked < SEND_TIMEOUT_MS ? asked : SEND_TIMEOUT_MS;
    const accepted = await sendToRecords(docs, payload, pushSendOptions(payload, timeoutMs), logTag);
    console.log(`${logTag} Targeted send complete — ${accepted} of ${docs.length} subscription(s) accepted`);
    return accepted;
}

/**
 * Delete every push record this account OWNS: a leaver who never signed out keeps one, and `fanOutPush` (which consults
 * no owner) would broadcast to an ex-colleague's phone for ever. A record with no owner is left to the push service's
 * 410. Also used when Set up accounts re-enables an account, and by a lost-phone reset.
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
 * Fan out a payload to every subscribed device.
 * @param {object} payload   Object that will be JSON.stringify'd — must include title, body, url, tag
 * @param {string} logTag    Short string for console log lines, e.g. '[push]'
 * @returns {Promise<number>} How many subscriptions ACCEPTED the push (`sendToRecords`)
 */
async function fanOutPush(payload, logTag) {
    const snapshot = await getFirestore().collection('pushSubscriptions').get();
    if (snapshot.empty) {
        console.log(`${logTag} No subscriptions — skipping`);
        return 0;
    }

    const accepted = await sendToRecords(snapshot.docs, payload, pushSendOptions(payload, SEND_TIMEOUT_MS), logTag);
    console.log(`${logTag} Fan-out complete — ${accepted} of ${snapshot.size} subscription(s) accepted`);
    return accepted;
}


module.exports = { getWebPush, setupWebPush, sendTargetedPush, fanOutPush, releasePushForOwner, pushSendOptions };
