'use strict';

/**
 * functions/recovery-codes.js — ONE-TIME CODES (AUTH_AND_SESSIONS.md → "One-time codes"): `issueRecoveryCode`, where the
 * admin gives a locked-out member a code, and `redeemRecoveryCode`, where the member uses it to set their OWN password.
 * So getting somebody back in no longer puts their account on a password anybody could guess. Built by
 * auth-endpoints.js, which holds the kill switch (`enabled`: only `true` opens). The rules are recovery-code-rules.js.
 *
 * ── redeemRecoveryCode IS THE ONE PUBLIC ENDPOINT THAT CHANGES A PASSWORD ──
 * Whoever calls it has no sign-in: that is who needs it. The code is the whole proof, so:
 *  · A TRY IS COUNTED BEFORE THE CODE IS CHECKED, so guesses made together cannot outrun the count. Five wrong ones stop
 *    the code and tell the admin. There is no limit across everybody's codes: it would guard nothing five tries at fifty
 *    bits do not, and anybody could use it up to keep everybody out.
 *  · THE CODE IS SPENT BEFORE THE PASSWORD IS WRITTEN. If the write then fails, the member asks for another. The other
 *    way round, a second use of one code could overwrite the password just chosen.
 *  · NO CODE, A WRONG CODE, A USED ONE and one past its time get the same answer, no sooner than the same moment: the
 *    names are public, and "this person has a live code" is a pretext for a phone call.
 *  · The code and the password are never logged, stored in the clear, or put in a push.
 *
 * ── GIVING A CODE CHANGES NOTHING UNTIL IT IS USED, EXCEPT FOR A LOST OR STOLEN PHONE ──
 * A request to get in is unproven, so an ordinary code leaves the current password working: a code given by mistake
 * harms nobody. For a lost phone the account must stop opening NOW, so its password becomes one nobody knows, every
 * device is signed out and its push records go, all before the code exists.
 */

const { randomUUID } = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { nameToEmail } = require('./auth-identity');
const { buildPushPayload, PASSWORD_CHANGED } = require('./push-notices');
const { resolveRosterAuthConfig } = require('./account-rules');
const { passwordWriteRefused } = require('./account-lifecycle');
const { mustReclaim, claimedByAnotherMember } = require('./member-identity');
const { CODE_LIFE_MS, CODE_TRIES, newCode, groupCode, unknownPassword, readCode, sealCode, codeMatches,
    overtaken, liveCode, newPasswordProblem } = require('./recovery-code-rules');
const { setupWebPush, sendTargetedPush, releasePushForOwner } = require('./push');
const { requireAdmin, readJsonBody, refuseBrokenRoster } = require('./request-helpers');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');
const rosterMembers = require('./roster-members.json');

/** No refusal of a code sooner than this: a name with no live code takes fewer steps, and the timing would say so. */
const REFUSAL_FLOOR_MS = 2_000;
/** The member is waiting to sign in: their other devices' notice may not hold them up for the transport's default. */
const NOTICE_TIMEOUT_MS = 4_000;
/** A service that never answers is a stage that failed: unbounded, it would take the answer with it. */
const STAGE_TIMEOUT_MS = 8_000;

/** One stage whose failure may not change the answer: tried and logged on its own.
 *  @param {string} what @param {string} member @param {() => Promise<unknown>} run @returns {Promise<boolean>} did it land */
async function stage(what, member, run) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    try {
        await Promise.race([run(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('no answer')), STAGE_TIMEOUT_MS); })]);
        return true;
    } catch (e) {
        console.error(`[recovery-codes] ${what} failed for`, member, fieldsOf(e).code, fieldsOf(e).message);
        return false;
    } finally { clearTimeout(timer); }
}

/**
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {string}   deps.VAPID_PUBLIC_KEY
 * @param {string}   deps.STAFF_SITE_URL
 * @param {string[]} deps.ADMIN_FUNCTION_ORIGINS
 * @param {boolean}  deps.enabled  the kill switch; only `true` opens
 * @param {(user: import('firebase-admin/auth').UserRecord, member: string, patch: import('firebase-admin/auth').UpdateRequest, log: { tag: string, by: string|undefined }) => Promise<{ status: number, error: string }|null>} deps.writeStampedPassword
 * @param {(member: string, adminNames: string[]) => Promise<void>} deps.reportStoppedCode
 * @param {number}   [deps.refusalFloorMs]  the test seam for REFUSAL_FLOOR_MS; index.js passes nothing
 */
function buildRecoveryCodeEndpoints({ VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL, ADMIN_FUNCTION_ORIGINS,
    enabled, writeStampedPassword, reportStoppedCode, refusalFloorMs = REFUSAL_FLOOR_MS }) {

const codes = () => getFirestore().collection('recoveryCodes');
/** When the member's password was last set, and by whom: what ends a code given before it. @param {string} member */
const statusOf = (member) => getFirestore().collection('passwordStatus').doc(member);

/**
 * issueRecoveryCode — admin only. Answers with the code ONCE; the server keeps only its hash, so a code that was not
 * noted down is replaced, never looked up. A second code for the same member replaces the first, which is how one is
 * withdrawn.
 * Body: { member: string, lostDevice?: true }.
 */
const issueRecoveryCode = onRequest(
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS },
    async (req, res) => {
        if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
        const admin = await requireAdmin(req, res);
        if (!admin) return;
        if (enabled !== true) { res.status(503).json({ error: 'One-time codes are switched off for now, so nothing was changed.' }); return; }

        const body = readJsonBody(req);
        const member = typeof body.member === 'string' ? body.member.trim() : '';
        if (!member) { res.status(400).json({ error: 'Missing member' }); return; }
        const lostDevice = body.lostDevice === true;   // strictly the boolean

        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { refuseBrokenRoster(res, cfg.error); return; }
        if (!cfg.processMembers.includes(member)) {
            res.status(404).json({ error: `${member} is not on the staff list the server has. If they were only just added, wait for the release to finish and try again. If it still says this, tell whoever looks after the app’s code.` });
            return;
        }

        let user;
        try { user = await getAuth().getUserByEmail(nameToEmail(member)); } catch (e) {
            if (fieldsOf(e).code === 'auth/user-not-found') {
                res.status(404).json({ error: `There’s no sign-in account for ${member} yet. Run Set up accounts first.` });
                return;
            }
            console.error('[issueRecoveryCode] account lookup failed for', member, fieldsOf(e).code, e);
            res.status(503).json({ error: 'Could not look up the account, so nothing was changed — try again' });
            return;
        }
        const other = claimedByAnotherMember(user);
        if (other) {
            res.status(409).json({ error: `${user.email} holds a login that belongs to "${other}", so no code was given. Tell whoever looks after the app’s code to check it in the Firebase console.` });
            return;
        }
        // Neither account could use the app on the password the code sets. Set up accounts takes back the one, and
        // switches on the other.
        if (mustReclaim(user) || user.disabled) {
            res.status(409).json({ error: `${member}’s account ${mustReclaim(user) ? 'was not set up by the app' : 'is disabled'}, so a code would not let them in. Run Set up accounts, then give them a code.` });
            return;
        }

        /** What a lost phone's code did, for the answer. @type {Record<string, unknown>} */
        let cutOff = {};
        if (lostDevice) {
            const failed = await writeStampedPassword(user, member, { password: unknownPassword() }, { tag: '[issueRecoveryCode]', by: admin.email });
            if (failed) { res.status(failed.status).json({ error: failed.error }); return; }
            const revoked = await stage('sign-out', member, () => getAuth().revokeRefreshTokens(user.uid));
            let pushReleased = 0;
            const released = await stage('push release', member, async () => { pushReleased = await releasePushForOwner(user.uid); });
            cutOff = { lostDevice: true, revoked, ...(released ? { pushReleased } : { pushReleaseFailed: true }) };
        }

        const code = newCode();
        const expiresAt = Date.now() + CODE_LIFE_MS;
        try {
            // Not a merge: a new code takes nothing from the last one, its tries included.
            await codes().doc(member).set({ ...(await sealCode(code)), attempts: 0, issuedBy: admin.email ?? '',
                issuedAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(expiresAt) });
        } catch (e) {
            console.error('[issueRecoveryCode] the code could not be kept for', member, fieldsOf(e).code, e);
            res.status(503).json({ error: lostDevice
                ? `${member}’s phone is signed out and their old password no longer works, but the code could not be saved. Try again to give them one.`
                : `The code could not be saved, so there is none to give yet. ${member}’s password has not changed. Try again.` });
            return;
        }
        console.log(`[issueRecoveryCode] a code for ${member} by ${admin.email}${lostDevice ? ' (lost or stolen phone)' : ''}`);
        // Their request, if they made one, has been answered. If the code stops, they go back in the queue.
        await stage('clearing the request', member, () => getFirestore().collection('resetRequests').doc(member).delete());
        res.set('Cache-Control', 'no-store');
        res.json({ ok: true, member, code: groupCode(code), expiresAt: new Date(expiresAt).toISOString(), ...cutOff });
    }
);

/**
 * The account a code for this member may change, or null where it may not: none, disabled, not set up by the app, or
 * another member's.
 * @param {string} member @returns {Promise<import('firebase-admin/auth').UserRecord|null>}
 */
async function accountFor(member) {
    try {
        const user = await getAuth().getUserByEmail(nameToEmail(member));
        return user.disabled || mustReclaim(user) || claimedByAnotherMember(user) ? null : user;
    } catch (e) {
        if (fieldsOf(e).code === 'auth/user-not-found') return null;
        throw e;
    }
}

/**
 * Count one try at this member's code, and hand back what to check it against, or null where there is nothing to check.
 * COUNTED, THEN READ BACK: guesses made at one moment each read a count with their own try in it, so no more than five
 * are ever checked. Not a transaction: two at once would collide and wait a second or more to try again, and only where
 * there IS a live code, so the wait would say so.
 * @param {string} member
 * @returns {Promise<{ salt: string, hash: string, tries: number }|null>}  `tries` can be past the limit: do not check it then
 */
async function takeATry(member) {
    const mine = codes().doc(member);
    /** @param {boolean} counted */
    const live = async (counted) => {
        const [code, status] = await Promise.all([mine.get(), statusOf(member).get()]);
        return liveCode(code.data(), status.data(), Date.now(), { counted });
    };
    if (!(await live(false))) return null;
    await mine.update({ attempts: FieldValue.increment(1), lastAttemptAt: FieldValue.serverTimestamp() });
    return live(true);
}

/**
 * Spend the code that was just checked. False when another request spent it first, a newer code replaced it, or the
 * password was set another way meanwhile. Its hash goes with it. `use` is this request's own mark: when the answer to
 * the save is lost, the transaction runs again and must not take its own use for somebody else's.
 * @param {string} member @param {string} hash @returns {Promise<boolean>}
 */
function spendCode(member, hash) {
    const use = randomUUID();
    return getFirestore().runTransaction(async (tx) => {
        const mine = codes().doc(member);
        const now = (await tx.get(mine)).data(), status = (await tx.get(statusOf(member))).data();
        if (now?.use === use) return true;
        if (now?.hash !== hash || overtaken(now, status)) return false;   // a used one has no hash
        tx.update(mine, { use, usedAt: FieldValue.serverTimestamp(), hash: FieldValue.delete(), salt: FieldValue.delete() });
        return true;
    });
}

/** What each refusal says. `reason` is for the sign-in card, which has words of its own. */
const REFUSALS = Object.freeze({
    code:        { status: 403, error: 'That code did not work' },
    account:     { status: 409, error: 'This account cannot be used just now — ask the admin' },
    spent:       { status: 409, error: 'The password was not changed, and the code is used up — ask the admin for another' },
    unconfirmed: { status: 500, error: 'It is not known whether the password changed — try the new one, and ask the admin for another code if it does not work' },
    trouble:     { status: 503, error: 'Something went wrong and the password was not changed — try again' },
});

/**
 * redeemRecoveryCode — PUBLIC (this file's header). On success the member signs in with the password they chose, by the
 * ordinary route; nothing here signs anybody in.
 * Body: { member: string, code: string, password: string }. A refusal carries a `reason` for the sign-in card.
 */
const redeemRecoveryCode = onRequest(
    // `maxInstances` caps what a flood can cost. The VAPID secret is for the notice.
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS, maxInstances: 3, secrets: [VAPID_PRIVATE_KEY] },
    async (req, res) => {
        const answerNotBefore = Date.now() + refusalFloorMs;
        /** @param {keyof typeof REFUSALS} reason */
        const refuse = (reason) => { res.status(REFUSALS[reason].status).json({ error: REFUSALS[reason].error, reason }); };
        const held = () => new Promise((resolve) => setTimeout(resolve, Math.max(0, answerNotBefore - Date.now())));
        const refuseCode = async () => { await held(); refuse('code'); };
        if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }
        if (enabled !== true) { res.status(503).json({ error: 'One-time codes are switched off for now', reason: 'closed' }); return; }

        const body = readJsonBody(req);
        const member = typeof body.member === 'string' ? body.member.trim() : '';
        if (!member) { res.status(400).json({ error: 'Missing member' }); return; }
        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { refuseBrokenRoster(res, cfg.error); return; }
        if (!cfg.processMembers.includes(member)) { res.status(404).json({ error: 'Unknown member' }); return; }

        // Neither of these costs a try: they are slips, and neither says anything about the code.
        const password = typeof body.password === 'string' ? body.password.trim() : '';
        const problem = newPasswordProblem(member, password);
        if (problem) { res.status(400).json({ error: problem, reason: 'password' }); return; }
        const code = readCode(body.code);
        if (!code) { res.status(400).json({ error: 'That is not a one-time code', reason: 'shape' }); return; }

        let user;
        try {
            // Looked up BEFORE the try is counted: if Auth is down, the member's code is untouched.
            user = await accountFor(member);
            const tried = await takeATry(member);
            if (!tried) { await refuseCode(); return; }
            if (tried.tries > CODE_TRIES || !(await codeMatches(code, tried))) {
                console.warn(`[redeemRecoveryCode] a wrong code for ${member} (${tried.tries} of ${CODE_TRIES})`);
                // Not for an account no reset could open: the row would tell the admin to reset it. No longer than the
                // floor, or a slow push would say that this name had a code. The row is written first.
                if (user && tried.tries >= CODE_TRIES) await Promise.race([held(), stage('telling the admin', member, () => reportStoppedCode(member, cfg.admin))]);
                await refuseCode();
                return;
            }
            if (!user) { refuse('account'); return; }
            if (!(await spendCode(member, tried.hash))) { await refuseCode(); return; }
        } catch (e) {
            console.error('[redeemRecoveryCode] failed before the password for', member, fieldsOf(e).code, fieldsOf(e).message);
            refuse('trouble');
            return;
        }

        const { uid } = user;
        try { await getAuth().updateUser(uid, { password }); } catch (e) {
            console.error('[redeemRecoveryCode] password write failed for', member, fieldsOf(e).code, fieldsOf(e).message);
            refuse(passwordWriteRefused(e) ? 'spent' : 'unconfirmed');
            return;
        }
        // ── PAST THIS LINE THE PASSWORD HAS CHANGED, AND NOTHING MAY SAY OTHERWISE ──
        console.log(`[redeemRecoveryCode] ${member} chose their own password with a one-time code`);
        const [revoked, stamped] = await Promise.all([
            stage('sign-out', member, () => getAuth().revokeRefreshTokens(uid)),
            // Else the member is shown as on their surname, and asked to choose a password they have just chosen.
            stage('passwordSetAt stamp', member, () => statusOf(member).set({ passwordSetAt: FieldValue.serverTimestamp() }, { merge: true })),
            stage('clearing the request', member, () => getFirestore().collection('resetRequests').doc(member).delete()),
            // To the devices the account already has, the uid the password was written to: if somebody else used the
            // code, this is how the member hears. A lost phone's records went when its code was given.
            stage('notice', member, async () => {
                setupWebPush(VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY);
                await sendTargetedPush(buildPushPayload({ feature: 'passwordReset', ...PASSWORD_CHANGED, baseUrl: STAFF_SITE_URL }),
                    [uid], '[redeemRecoveryCode]', { timeoutMs: NOTICE_TIMEOUT_MS });
            }),
        ]);
        res.json({ ok: true, member, revoked, stamped });
    }
);

    return { issueRecoveryCode, redeemRecoveryCode };
}

module.exports = { buildRecoveryCodeEndpoints };
