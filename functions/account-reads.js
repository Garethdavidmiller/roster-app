'use strict';

/**
 * functions/account-reads.js — the account domain's two admin READS: getSignInStats and
 * getAccountSetupGaps. Neither creates, changes or re-claims anything.
 *
 * Apart from auth-endpoints.js, which CHANGES accounts and still BUILDS these beside its own: the two
 * that only LOOK share nothing with it but the roster, the admin gate and the account list.
 *
 * `listAllUsers` is exported for setupRosterAuth's leaver sweep, which pages through every account too.
 *
 * `firebase-admin/auth` is required at CALL time, so a test's fake in `require.cache` is the one asked;
 * the server-owned roster is HANDED IN, for the same reason (auth-endpoints.test.mjs stands a stub
 * roster in front of the module that requires it).
 */

const { onRequest } = require('firebase-functions/v2/https');
const { nameToEmail } = require('./roster-parse-helpers');
const { resolveRosterAuthConfig, summariseSignIns, summarisePushDevices, summariseAccountGaps } = require('./account-rules');
const { requireAdmin } = require('./request-helpers');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');

/**
 * Every account in the project. `listUsers` caps a page at 1000 and the roster is ~50, so this is one
 * page in practice — the loop is here so it stays correct if that ever stops being true.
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
 * getSignInStats — how many DISTINCT accounts have actually signed in (admin-only).
 *
 * WHY THIS EXISTS. The Operations Usage card's "active accounts" figure is deduped on the DEVICE
 * (usage-reporter.js), which keeps it anonymous — the server only receives `increment(1)` — at the
 * price that a phone AND a laptop count twice: a TREND, not a headcount. A true unique count would
 * mean recording who opened the app and when — attendance-adjacent data in a workplace. **Firebase
 * Auth already stores `lastSignInTime` per account**, so reading it adds no privacy surface that did
 * not already exist. Nothing is written or cached, and **no identity leaves this function**: the
 * response is integers only.
 *
 * WHAT ITS SIGN-IN FIGURES DO NOT MEASURE. `last7`/`last30` are sign-ins, not activity. Sessions last 60
 * days (`SESSION_MS`, session.js), so most page opens are session RESTORES. Two consequences — which is why
 * the card shows `active7`/`active30` (below) as its people, and keeps these only as the server's record:
 *   · "Signed in within 30 days" is NOT a count of active people, in either direction: it misses
 *     anyone whose one sign-in was 31–60 days ago and who has used the app daily since, and includes
 *     anyone who signed in once and stopped.
 *   · There is no history: `lastSignInTime` is only the LAST one, so this is a snapshot, ALONGSIDE the
 *     existing trend rather than replacing it.
 *
 * The one genuinely actionable number here is `neverSignedIn`: accounts provisioned by Set up
 * accounts that have never been used — staff who quite possibly do not know the app exists.
 *
 * SINCE 19 DEC 2026 IT ALSO ANSWERS "HOW MANY PEOPLE USE IT": `active7` / `active30` read `lastRefreshTime`
 * beside `lastSignInTime` (`summariseSignIns` says why that is activity), and `notifDevices` / `notifApple`
 * count the `pushSubscriptions` records (`summarisePushDevices`). Still integers only. The two notification
 * figures are best-effort: a failed read of that collection leaves them OUT of the reply rather than failing
 * the sign-in figures, and the card shows that section only when both are there.
 *
 * Auth: a fresh admin ID token as a Bearer header, `checkRevoked` — same shape as
 * resetMemberPassword. GET (it is a pure read), and CORS-restricted like the other admin functions.
 */
const getSignInStats = onRequest(
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS },
    async (req, res) => {
        if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }

        if (!(await requireAdmin(req, res))) return;

        // An ALLOWLIST of the current roster, not a denylist of admins: a denylist counts a leaver the
        // sweep has not reached, inflating both the total and the never-signed-in figure on a card that
        // calls itself exact. Admins are left out, mirroring recordUsage's CONFIG.ADMIN_NAMES filter.
        // From the SERVER-owned roster (roster-members.json), never a client payload.
        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { res.status(500).json({ error: 'Server roster config invalid' }); return; }

        try {
            // Inside the try: `nameToEmail` throws on a roster entry that is not a name, and outside it
            // that is the platform's bare 500 in place of the JSON answer the Usage card reads.
            const adminSet = new Set(cfg.admin);
            const allowedEmails = new Set(
                cfg.processMembers.filter(n => !adminSet.has(n)).map(n => nameToEmail(n).toLowerCase()));
            const users = await listAllUsers();
            const stats = summariseSignIns(users, now(), allowedEmails);
            // The admins' own devices are left out of the notification count, by account (`owner`).
            const adminEmails = new Set(cfg.admin.map(n => nameToEmail(n).toLowerCase()));
            const adminUids = new Set(users
                .filter(u => typeof u.email === 'string' && adminEmails.has(u.email.toLowerCase()))
                .map(u => u.uid));
            try {
                const { getFirestore } = require('firebase-admin/firestore');
                const snap = await getFirestore().collection('pushSubscriptions').select('endpoint', 'owner').get();
                Object.assign(stats, summarisePushDevices(snap.docs.map(d => d.data()), adminUids));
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
 * WHY A SEPARATE ENDPOINT FROM getSignInStats. That one's contract, relied on by the Usage card's
 * privacy note, is "integers only; no identity". This one has to return NAMES — a count of gaps the
 * admin cannot act on is worse than none — so folding it in would break the other's promise.
 *
 * It is a PURE READ: "Set up accounts" is still the only thing that changes anything. A check that
 * silently repaired what it found would make the gap invisible again — the state this exists to end.
 *
 * The comparison is against the SERVER-owned roster (`roster-members.json`), never a client
 * payload, exactly as setupRosterAuth resolves it — so what this reports missing is precisely what
 * that button would create. `summariseAccountGaps` (unit-tested) owns every judgement, including
 * the refusal when no roster account is visible at all.
 *
 * Auth: a fresh admin ID token as a Bearer header, `checkRevoked`. GET, CORS-restricted like the
 * other admin functions.
 */
const getAccountSetupGaps = onRequest(
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS },
    async (req, res) => {
        if (req.method !== 'GET') { res.status(405).json({ error: 'Method not allowed' }); return; }

        if (!(await requireAdmin(req, res))) return;

        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { res.status(500).json({ error: 'Server roster config invalid' }); return; }

        try {
            // Admins are INCLUDED here, unlike getSignInStats. There they are excluded because the
            // figure is about staff usage; here a second admin whose claim was never applied is
            // exactly the kind of gap being looked for.
            const gaps = summariseAccountGaps(await listAllUsers(), {
                processMembers: cfg.processMembers,
                adminSet:    new Set(cfg.admin),
                managerSet:  new Set(cfg.manager),
                designerSet: new Set(cfg.designer),
            });
            // Counts only in the log — the names are for the admin's screen, not the project's logs.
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
