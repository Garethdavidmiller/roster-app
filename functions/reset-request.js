'use strict';

/**
 * functions/reset-request.js — `requestPasswordReset`, the doorbell a locked-out member rings for the admin, and the
 * one push that rings it. Built by auth-endpoints.js; its pure decisions are reset-request-rules.js.
 *
 * A ONE-TIME CODE STOPPED BY WRONG TRIES RINGS THE SAME BELL (`reportStoppedCode`, for recovery-codes.js): the member
 * is locked out again, so they go back in the same queue, marked, under the same one-push-per-burst rule.
 *
 * THE KILL SWITCH STAYS IN auth-endpoints.js, ON PURPOSE: `RESET_REQUESTS_ENABLED` is where the break-glass
 * instructions say it is (AUTH_AND_SESSIONS.md → "The reset-request queue"), handed in here as `enabled`. Only `true`
 * opens the door, so a builder that forgets to pass it closes it — the visible failure.
 */

const { onRequest } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { nameToEmail } = require('./auth-identity');
const { buildPushPayload } = require('./push-notices');
const { resolveRosterAuthConfig } = require('./account-rules');
const { shouldRecordResetRequest, buildResetRequestNotice, shouldNotifyAdmin } = require('./reset-request-rules');
const { setupWebPush, sendTargetedPush } = require('./push');
const { enabledAdminUids } = require('./admin-recipients');
const { readJsonBody, refuseBrokenRoster } = require('./request-helpers');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');
const rosterMembers = require('./roster-members.json');

/**
 * Build the reset-request endpoint. Called once, by buildAuthEndpoints (auth-endpoints.js).
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {string}   deps.VAPID_PUBLIC_KEY
 * @param {string}   deps.STAFF_SITE_URL
 * @param {string[]} deps.ADMIN_FUNCTION_ORIGINS
 * @param {boolean}  deps.enabled  the kill switch; only `true` opens
 * @param {number}   [deps.resetRequestAnswerFloorMs]  the test seam for RESET_REQUEST_ANSWER_FLOOR_MS;
 *                                                   index.js passes nothing, so production keeps it
 */
function buildResetRequestEndpoint({ VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL, ADMIN_FUNCTION_ORIGINS,
    enabled, resetRequestAnswerFloorMs }) {

/**
 * requestPasswordReset — a locked-out member asks the admin to reset their password.
 *
 * A PUBLIC, UNAUTHENTICATED ENDPOINT, deliberately (redeemRecoveryCode is the other): a member who has forgotten their password has no
 * Firebase identity, so a direct Firestore write is impossible for exactly the person who needs this (an anonymous
 * session is refused outright: AUTH_AND_SESSIONS.md 9). `resetRequests` stays CLOSED to clients (`allow write: if
 * false`), and every validation is server-side.
 *
 * It records a request and NOTHING ELSE. It never resets a password: an unauthenticated caller who could force a member
 * back to the guessable surname default, and sign them out, must not exist. The human in the loop IS the authentication
 * — a doorbell, not a recovery mechanism.
 *
 * How the abuse surface is bounded:
 *  · **The doc ID is the member name**, so the collection can never exceed the roster: flooding is impossible BY
 *    CONSTRUCTION, not by rate limiting.
 *  · **The name must be on the server-owned roster**, so the name the admin card renders came from OUR list, never the
 *    request body.
 *  · **No free text of any kind is stored**: caller-controlled strings in an admin UI are an injection surface.
 *  · **Throttled** per member (shouldRecordResetRequest) so repeat taps don't inflate the count.
 *  · **maxInstances** caps the cost of a flood. (The eventual real control is App Check — Track D.)
 *  · **No enumeration**: it answers the same way for any roster name whether or not an account exists; the names are
 *    already public in the login dropdown.
 *  · **No "who is locked out" oracle**: a recorded request and a throttled repeat get the same body, neither before
 *    RESET_REQUEST_ANSWER_FLOOR_MS, so their timing matches too.
 *
 * Body: { member: string }. Always 200 for a valid roster name.
 */
const RESET_REQUEST_THROTTLE_MS = 10 * 60 * 1000;   // 10 minutes
// No answer to a valid name before this long after the request began. A throttled repeat takes far fewer round trips
// than a recorded request and its push, so the TIMING would name who is locked out right now, which the identical body
// exists to hide. Sized above the recorded path's ordinary time AND one backoff of its two-attempt claim (2 s was not
// enough). A slow push or a large deliberate burst still shows: the price of not making a locked-out member wait
// longer, and every name such a burst probes is recorded where the admin sees it.
const RESET_REQUEST_ANSWER_FLOOR_MS = 3_000;
const answerFloorMs = typeof resetRequestAnswerFloorMs === 'number' && Number.isFinite(resetRequestAnswerFloorMs) ? resetRequestAnswerFloorMs : RESET_REQUEST_ANSWER_FLOOR_MS;
// How long the admin notification may take before the member is answered anyway, well inside the 30s timeout: the
// request is the product, the push a courtesy.
const ADMIN_NOTIFY_BUDGET_MS = 10_000;
// Each admin push's own bound. A send nobody accepted is tried once more, so TWO must end inside that budget with the
// claim and its release beside them; the transport's default 10 s would outlast it alone.
const ADMIN_NOTIFY_SEND_TIMEOUT_MS = 4_000;
// One admin push per this window, however many DIFFERENT members ask (shouldNotifyAdmin). Long enough to absorb a
// scripted burst, short enough that a genuine second request later in a shift still rings.
const ADMIN_NOTIFY_COALESCE_MS = 5 * 60 * 1000;   // 5 minutes
// How long one request's claim to be the sender holds the others back: the whole notify budget and a margin. A claim
// whose sender died is ignored after this, so a crash costs one window, not the queue.
const ADMIN_NOTIFY_CLAIM_MS = ADMIN_NOTIFY_BUDGET_MS + 5_000;

/**
 * Push the "someone asked for a password reset" notice to the ADMIN's devices only. It names a locked-out colleague, so
 * both lookups fail closed rather than widening the audience: admin name → their own ENABLED account carrying the
 * `admin` claim (`enabledAdminUids`), and uid → their own push subscriptions (sendTargetedPush).
 * @param {string} member                  who asked (from the server-owned roster)
 * @param {string[]} adminNames            roster-members.json roles.admin
 * @param {import('firebase-functions/params').SecretParam} vapidPrivate
 * @param {boolean} codeStopped            they did not ask: their one-time code stopped
 * @returns {Promise<void>}
 */
async function notifyAdminOfResetRequest(member, adminNames, vapidPrivate, codeStopped) {
    const uids = await enabledAdminUids(adminNames, '[requestPasswordReset]');
    if (uids.length === 0) return;   // sendTargetedPush would refuse anyway; skip the VAPID setup

    // ONE PUSH PER BURST, DECIDED BY A CLAIM TAKEN IN A TRANSACTION. With read → send → stamp, every request in a
    // parallel burst reads the rows before any push is stamped: fifty names, fifty pushes. So one transaction reads
    // every row and marks THIS one as the sender, unless a push was ACCEPTED inside the window (`notifiedAt`) or
    // another request is sending now (`notifyClaimedAt`). Transactions over the same rows commit one at a time, so one
    // wins and the rest find its claim. The queue depth is read there too, after the write.
    //  · TWO attempts, not the SDK's five: each retry backs off 0.5–3.4 s, which would hold recorded requests past the
    //    answer floor (RESET_REQUEST_ANSWER_FLOOR_MS).
    //  · A push that reached nobody is tried ONCE more: the requests that stood aside for its claim would otherwise
    //    wait for the next request.
    const rows = getFirestore().collection('resetRequests');
    const ms = (/** @type {any} */ t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : NaN);
    for (let round = 0; round < 2; round++) {
        let pending = 1;
        try {
            const claimed = await getFirestore().runTransaction(async (tx) => {
                const snap = await tx.get(rows.select('notifiedAt', 'notifyClaimedAt'));
                pending = snap.size || 1;
                const others = snap.docs.filter(d => d.id !== member).map(d => d.data());
                const now = Date.now();
                if (!shouldNotifyAdmin(others.map(o => ms(o.notifiedAt)), now, ADMIN_NOTIFY_COALESCE_MS)) return false;
                // |Δ|: a claim stamped a moment AHEAD of this clock still holds (unlike a future `notifiedAt`), and one
                // far ahead cannot hold the queue for ever.
                if (others.some(o => Math.abs(now - ms(o.notifyClaimedAt)) < ADMIN_NOTIFY_CLAIM_MS)) return false;
                tx.update(rows.doc(member), { notifyClaimedAt: FieldValue.serverTimestamp() });
                return true;
            }, { maxAttempts: 2 });
            if (!claimed) {
                console.log('[requestPasswordReset] notification coalesced — another push covers it; pending:', pending);
                return;
            }
        } catch (e) {
            // ABORTED (10): one of the burst's requests claimed. NOT_FOUND (5): the admin cleared this row first. Stand
            // aside for both. Anything else is a read that failed: notify with a count of 1, a possibly-low count still
            // doing its job.
            if (fieldsOf(e).code === 10 || fieldsOf(e).code === 5) {
                console.log('[requestPasswordReset] notification left to the burst for', member, fieldsOf(e).code);
                return;
            }
            console.warn('[requestPasswordReset] coalescing read failed — notifying with 1', fieldsOf(e).code);
            pending = 1;
        }
        let accepted = 0;
        try {
            // Inside the try: a VAPID key that will not load must still release the claim.
            setupWebPush(vapidPrivate, VAPID_PUBLIC_KEY);
            const { headline, body } = buildResetRequestNotice(member, pending, { codeStopped });
            accepted = await sendTargetedPush(
                buildPushPayload({
                    feature: 'resetRequest',
                    headline,
                    body,
                    url: `${STAFF_SITE_URL}/operations.html#reset-requests`,
                }),
                uids,
                '[reset-request]',
                { timeoutMs: ADMIN_NOTIFY_SEND_TIMEOUT_MS },
            );
        } catch (e) {
            console.warn('[requestPasswordReset] the admin push failed for', member, fieldsOf(e).message);
        }
        // Release the claim however the send ended, and stamp `notifiedAt` only when a subscription accepted, so the
        // next member in the window rings the phone instead of inheriting a silence. A lost write costs a duplicate
        // notification at worst. update(), never a merge-set: this can run after the admin has cleared the row, and a
        // merge would bring it back as a request nobody made.
        try {
            await rows.doc(member).update(accepted > 0
                ? { notifiedAt: FieldValue.serverTimestamp(), notifyClaimedAt: FieldValue.delete() }
                : { notifyClaimedAt: FieldValue.delete() });
        } catch (e) {
            console.warn('[requestPasswordReset] could not record the push for', member, fieldsOf(e).code);
        }
        if (accepted > 0) return;
        console.warn('[requestPasswordReset] nothing accepted the push for', member, '— not stamping notifiedAt');
    }
}

/**
 * Tell the admin, and never fail or hold up the caller for it. TIME-BOXED, and that is the load-bearing part: a try/catch
 * survives only a REJECTION, and none of these network calls is guaranteed to settle. Unbounded, a hung push service
 * would eat the function's time and answer an error to a member whose request WAS recorded. The race stops the WAITING,
 * not the work, hence each send's own bound and the `update()` above.
 * @param {string} member @param {string[]} adminNames @param {{ codeStopped?: boolean }} [why]
 * @returns {Promise<void>}
 */
async function ringAdmin(member, adminNames, { codeStopped = false } = {}) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let notifyTimer;
    try {
        await Promise.race([
            notifyAdminOfResetRequest(member, adminNames, VAPID_PRIVATE_KEY, codeStopped),
            new Promise((_, rej) => {
                notifyTimer = setTimeout(() => rej(new Error('notify timed out')), ADMIN_NOTIFY_BUDGET_MS);
            }),
        ]);
    } catch (e) {
        console.warn('[requestPasswordReset] admin notify failed for', member, fieldsOf(e).message);
    } finally {
        // Or the losing timer runs on for its full 10s after the answer has gone.
        clearTimeout(notifyTimer);
    }
}

/**
 * A member's one-time code has stopped: put them in the queue, marked, and tell the admin. Called only for an account
 * the caller has just found usable, so the row may say so.
 * @param {string} member @param {string[]} adminNames
 * @returns {Promise<void>}
 */
async function reportStoppedCode(member, adminNames) {
    await getFirestore().collection('resetRequests').doc(member).set({ memberName: member, codeStopped: true,
        requestedAt: FieldValue.serverTimestamp(), provisioned: true, disabled: false }, { merge: true });
    await ringAdmin(member, adminNames, { codeStopped: true });
}

const requestPasswordReset = onRequest(
    {
        region: REGION, timeoutSeconds: 30, cors: ADMIN_FUNCTION_ORIGINS, maxInstances: 3,
        // For the admin notification only: with a missing key the row is still there, the phone stays quiet.
        secrets: [VAPID_PRIVATE_KEY],
    },
    async (req, res) => {
        // Measured from the top, so the floor covers every round trip either path makes.
        const answerNotBefore = Date.now() + answerFloorMs;
        if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
        // The kill switch. 503 rather than 404: it exists but is closed, and says nothing about the roster.
        if (enabled !== true) { res.status(503).json({ error: 'Reset requests are temporarily unavailable' }); return; }

        const body = readJsonBody(req);   // a Buffer body used to answer 400 "Missing member"
        const member = typeof body.member === 'string' ? body.member.trim() : '';
        if (!member) { res.status(400).json({ error: 'Missing member' }); return; }

        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { refuseBrokenRoster(res, cfg.error); return; }
        // The roster IS public (login dropdown), so this reveals nothing; it stops junk names creating rows.
        if (!cfg.processMembers.includes(member)) {
            res.status(404).json({ error: 'Unknown member' });
            return;
        }

        try {
            const docRef = getFirestore().collection('resetRequests').doc(member);

            // Whether an account exists, and is enabled, decides the admin's remedy: Reset, or Set up accounts. Only
            // the admin's card may say which; the login overlay must not (it would leak which names are provisioned). A
            // FAILURE HERE MUST NOT LOSE THE REQUEST. `provisioned` is then CLEARED, with `disabled` (an older row's
            // answer must not stand in), and the card treats unknown as "check yourself".
            /** @type {boolean|null} */
            let provisioned = true;
            let disabled = false;
            try {
                disabled = !!(await getAuth().getUserByEmail(nameToEmail(member)))?.disabled;
            } catch (e) {
                if (fieldsOf(e).code === 'auth/user-not-found') provisioned = false;
                else {
                    provisioned = null;
                    console.warn('[requestPasswordReset] provisioned lookup failed for', member, fieldsOf(e).code);
                }
            }

            // TRANSACTION, not read-then-write: concurrent taps would each record inside the window the throttle exists
            // to collapse to 1, and the admin reads the count as "how stuck is this person".
            const recorded = await getFirestore().runTransaction(async tx => {
                const snap   = await tx.get(docRef);
                const stamp  = snap.exists ? snap.data()?.requestedAt : null;
                const lastMs = stamp && typeof stamp.toMillis === 'function' ? stamp.toMillis() : null;
                if (!shouldRecordResetRequest(lastMs, Date.now(), RESET_REQUEST_THROTTLE_MS)) return false;
                /** @type {any} */
                const data = {
                    memberName:  member,
                    requestedAt: FieldValue.serverTimestamp(),
                    count:       FieldValue.increment(1),
                    codeStopped: FieldValue.delete(),   // this time they asked
                };
                Object.assign(data, provisioned === null
                    ? { provisioned: FieldValue.delete(), disabled: FieldValue.delete() } : { provisioned, disabled });
                tx.set(docRef, data, { merge: true });
                return true;
            });

            console.log('[requestPasswordReset]', recorded ? 'recorded' : 'throttled', 'for', member,
                        'provisioned:', provisioned);

            // Tell the admin ONLY on a recorded request. It can NEVER fail the request: a push outage turned into a 500
            // would send the member away thinking nobody heard.
            if (recorded) await ringAdmin(member, cfg.admin);
            // IDENTICAL body either way: a `throttled: true` is an oracle — anyone could poll the 50 public names and
            // learn who is locked out RIGHT NOW, a ready-made pretext for a "hi, it's IT about your password reset"
            // call. AND NO SOONER than the floor, or the timing says it instead.
            const holdMs = answerNotBefore - Date.now();
            if (holdMs > 0) await new Promise((resolve) => setTimeout(resolve, holdMs));
            res.json({ ok: true });
            return;
        } catch (e) {
            console.error('[requestPasswordReset] failed for', member, fieldsOf(e).code, e);
            res.status(500).json({ error: 'Could not record the request' });
            return;
        }
    }
);

    return { requestPasswordReset, reportStoppedCode };
}

module.exports = { buildResetRequestEndpoint };
