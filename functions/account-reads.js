'use strict';

/**
 * functions/account-reads.js — the account domain's two admin READS: getSignInStats and getAccountSetupGaps.
 * Neither creates, changes or re-claims anything; auth-endpoints.js, which does, builds these beside its own.
 *
 * `listAllUsers` is exported for setupRosterAuth's leaver sweep.
 *
 * `firebase-admin/auth` is required at CALL time, and the server-owned roster is HANDED IN, so a test's fakes
 * are the ones asked.
 */

const { onRequest } = require('firebase-functions/v2/https');
const { nameToEmail } = require('./roster-parse-helpers');
const { resolveRosterAuthConfig, summariseSignIns, summarisePushDevices, summariseAccountGaps } = require('./account-rules');
const { requireAdmin } = require('./request-helpers');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');

/**
 * Every account in the project, all pages (`listUsers` caps one at 1000).
 * @returns {Promise<import('firebase-admin/auth').UserRecord[]>}
 */
async function listAllUsers() {
    const { getAuth } = require('firebase-admin/auth');
    /** @type {import('firebase-admin/auth').UserRecord[]} */
    const users = [];
    /** @type {string|undefined} */
    let pageToken;
    do {
        const page = await getAuth().listUsers(1000, pageToken);
        users.push(...page.users);
        pageToken = page.pageToken;
    } while (pageToken);
    return users;
}

/**
 * Build the two read endpoints. Called once, by buildAuthEndpoints (auth-endpoints.js).
 * @param {{ ADMIN_FUNCTION_ORIGINS: string[], rosterMembers: any, now?: () => number }} deps
 */
function buildAccountReadEndpoints({ ADMIN_FUNCTION_ORIGINS, rosterMembers, now = Date.now }) {

/**
 * getSignInStats — how many DISTINCT accounts have signed in, and how many people use the app (admin-only).
 *
 * The Usage card's own figure is deduped on the DEVICE (usage-reporter.js), so a phone and a laptop count twice.
 * Recording who opened the app and when would be attendance-adjacent data in a workplace; Firebase Auth already
 * stores `lastSignInTime` per account, so reading it adds no privacy surface. Nothing is written or cached, and
 * **no identity leaves this function**: the response is integers only.
 *
 * `last7`/`last30` are SIGN-INS, NOT ACTIVITY: sessions last 60 days (`SESSION_MS`, session.js), so most opens
 * are restores. They miss a daily user who signed in 40 days ago and count somebody who signed in once and
 * stopped. The card shows `active7`/`active30` as its people instead (`summariseSignIns` says why those are
 * activity). It is a snapshot with no history, so it sits ALONGSIDE the trend and does not replace it.
 * `neverSignedIn` is the actionable one: accounts set up and never used.
 *
 * `notifDevices`/`notifApple` count the `pushSubscriptions` records (`summarisePushDevices`), best-effort: a
 * failed read leaves them OUT of the reply rather than failing the sign-in figures, and the card shows that
 * section only when both are there.
 */
const getSignInStats = onRequest(
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS },
    async (req, res) => {
        if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }

        if (!(await requireAdmin(req, res))) return;

        // An ALLOWLIST of the current roster, not a denylist: a denylist counts a leaver the sweep has
        // not reached, on a card that calls itself exact. The master admin alone is left out: another admin uses the app as staff do (owner decision; `leftOutOfCounts`).
        // From the SERVER-owned roster, never a client payload.
        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { res.status(500).json({ error: 'Server roster config invalid' }); return; }

        try {
            // Inside the try: `nameToEmail` throws on an entry that is not a name, and the card needs a JSON answer.
            const masterSet = new Set(cfg.master);
            const allowedEmails = new Set(
                cfg.processMembers.filter(n => !masterSet.has(n)).map(n => nameToEmail(n).toLowerCase()));
            const users = await listAllUsers();
            const stats = summariseSignIns(users, now(), allowedEmails);
            // The master admin's own devices are left out, by account (`owner`).
            const masterEmails = new Set(cfg.master.map(n => nameToEmail(n).toLowerCase()));
            const masterUids = new Set(users
                .filter(u => typeof u.email === 'string' && masterEmails.has(u.email.toLowerCase()))
                .map(u => u.uid));
            try {
                const { getFirestore } = require('firebase-admin/firestore');
                const snap = await getFirestore().collection('pushSubscriptions').select('endpoint', 'owner').get();
                Object.assign(stats, summarisePushDevices(snap.docs.map(d => d.data()), masterUids));
            } catch (e) {
                console.error('[getSignInStats] notification count failed', fieldsOf(e).code, e);
            }
            console.log('[getSignInStats]', JSON.stringify(stats));
            res.json(stats);
            return;
        } catch (e) {
            console.error('[getSignInStats] failed', fieldsOf(e).code, e);
            res.status(500).json({ error: 'Could not read sign-in stats' });
            return;
        }
    }
);

/**
 * getAccountSetupGaps — who on the roster is not properly provisioned, and who has left but still is.
 *
 * SEPARATE FROM getSignInStats, whose promise (the Usage card's privacy note) is "integers only; no identity".
 * This one must return NAMES: a count of gaps the admin cannot act on is worse than none.
 *
 * A PURE READ: only "Set up accounts" changes anything. A check that silently repaired what it found would hide
 * the gap again. It compares with the SERVER-owned roster, resolved as setupRosterAuth does, so what it reports
 * missing is what that button would create. `summariseAccountGaps` owns every judgement, including the refusal
 * when no roster account is visible.
 */
const getAccountSetupGaps = onRequest(
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS },
    async (req, res) => {
        if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }

        if (!(await requireAdmin(req, res))) return;

        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { res.status(500).json({ error: 'Server roster config invalid' }); return; }

        try {
            // Admins are INCLUDED, unlike getSignInStats: an admin whose claim was never applied is a gap.
            const gaps = summariseAccountGaps(await listAllUsers(), {
                processMembers: cfg.processMembers,
                adminSet:    new Set(cfg.admin),
                managerSet:  new Set(cfg.manager),
            });
            // Counts only: the names are for the admin's screen, never the project's logs.
            console.log('[getAccountSetupGaps]', JSON.stringify({
                refused: gaps.refused || null, setUp: gaps.setUp.length, leavers: gaps.leavers.length,
            }));
            res.json(gaps);
            return;
        } catch (e) {
            console.error('[getAccountSetupGaps] failed', fieldsOf(e).code, e);
            res.status(500).json({ error: 'Could not read account setup state' });
            return;
        }
    }
);

    return { getSignInStats, getAccountSetupGaps };
}

module.exports = { buildAccountReadEndpoints, listAllUsers };
