'use strict';

/**
 * functions/account-rules.js — the ACCOUNT rules: which claims an account carries, which accounts are leaver
 * orphans, who is not properly set up, and how many accounts have signed in. Pure: no Admin SDK.
 * Importers require it directly: roster-parse-helpers.js cannot re-export it without a require cycle
 * (`nameToEmail` stays there — surname-parity.test.mjs reads that file).
 * Tests: roster-parse-helpers.test.mjs (the account block), auth-endpoints.test.mjs, account-lifecycle.test.mjs.
 */

const { nameToEmail } = require('./roster-parse-helpers');
const { claimedByAnotherMember, mustReclaim } = require('./member-identity');
const { jsonBodyOf } = require('./request-helpers');

// ── setupRosterAuth — pure decision helpers (B4) ──

/**
 * Parse a setupRosterAuth request's ACTION flags only: member and role lists are server-owned.
 * FAILS SAFE: a flag is on only for the boolean `true`. `confirmUids` is the dry run's `orphanUids` sent back
 * (`sweepAgainstPreview`): `null` when ABSENT (an older client), and a malformed one is an EMPTY list — disable
 * nobody, never everybody.
 * @param {any} reqBody  req.body, in any shape the runtime hands over
 * @param {any} rawBody  req.rawBody (Buffer/string)
 * @returns {{ removeOrphans: boolean, confirmOrphanRemoval: boolean, confirmUids: string[]|null }}
 */
function parseSetupActionFlags(reqBody, rawBody) {
    const body = jsonBodyOf(reqBody, rawBody);
    const sent = body.confirmUids;
    const confirmUids = sent === undefined ? null : [...new Set((Array.isArray(sent) ? sent : [])
        .filter((u) => typeof u === 'string' && u !== '' && u.length <= 128))];
    return { removeOrphans: body.removeOrphans === true, confirmOrphanRemoval: body.confirmOrphanRemoval === true, confirmUids };
}

/**
 * Resolve the SERVER-OWNED member and role lists, failing closed (`{ error }`) on an empty active list or an
 * empty admin list (which would strip the admin claim and lock provisioning out). Role names join the member
 * set, so every role-holder is provisioned and never an orphan.
 * @param {any} rosterMembers  the parsed roster-members.json
 * @returns {{ error: 'missing-active-members' } | { error: 'empty-admin' }
 *         | { error?: undefined, members: string[], admin: string[], manager: string[], designer: string[],
 *         processMembers: string[] }}
 *   One or the other, so a caller that has returned on `cfg.error` holds every list.
 */
function resolveRosterAuthConfig(rosterMembers) {
    const members  = Array.isArray(rosterMembers && rosterMembers.activeMembers) ? rosterMembers.activeMembers : [];
    const roles    = (rosterMembers && rosterMembers.roles) || {};
    const admin    = Array.isArray(roles.admin)    ? roles.admin    : [];
    const manager  = Array.isArray(roles.manager)  ? roles.manager  : [];
    const designer = Array.isArray(roles.designer) ? roles.designer : [];
    if (members.length === 0) return { error: 'missing-active-members' };
    if (admin.length === 0)   return { error: 'empty-admin' };
    const processMembers = [...new Set([...members, ...admin, ...manager, ...designer])];
    return { members, admin, manager, designer, processMembers };
}

/**
 * The custom claims for one member. admin outranks manager (a member in both gets `admin` only);
 * `linksDesigner` is additive. Every account gets `name` AND `member`, the roster name; `member` is a claim no
 * display name can produce — KNOWN_LIMITATIONS.md → "The member claim".
 * @param {string} name
 * @param {{ adminSet: Set<string>, managerSet: Set<string>, designerSet: Set<string> }} sets
 * @returns {Record<string, any>}
 */
function claimsForTier(name, { adminSet, managerSet, designerSet }) {
    /** @type {Record<string, any>} */
    const claims = { name, member: name };
    if (adminSet.has(name))        claims.admin = true;
    else if (managerSet.has(name)) claims.manager = true;   // the `else` IS the "admin outranks manager" rule
    if (designerSet.has(name))     claims.linksDesigner = true;
    return claims;
}

/**
 * How many DISTINCT accounts signed in, and were in use, inside each window. **No identity is stored,
 * transmitted or returned** — counts only. Windows are inclusive at the boundary.
 *  · **Only accounts on the CURRENT server-owned roster count** (`allowedEmails`, admins already left out):
 *    enabled leftovers would inflate `total` and `neverSignedIn`.
 *  · **Disabled accounts are ignored entirely**, total included.
 *  · **A missing or unparseable `lastSignInTime` means never signed in.**
 *  · **A FUTURE timestamp counts as recent**: clock skew must not make a member vanish.
 *
 * **`active7` / `active30` — EXACT ACTIVE PEOPLE**, from the later of `lastSignInTime` and `lastRefreshTime`. The
 * app refreshes its token on every open after an hour away (the installed app's session renewal needs one:
 * AUTH_AND_SESSIONS.md 2), so that is when the ACCOUNT was last in use, however many devices, from a record
 * Firebase already keeps. An open computer tab refreshes hourly, so it counts as active while open.
 * @param {Array<{ email?: string, disabled?: boolean, metadata?: { lastSignInTime?: string|null, lastRefreshTime?: string|null } }>} users
 * @param {number} nowMs
 * @param {Set<string>} allowedEmails  lowercase emails of the CURRENT roster, admins already removed
 * @returns {{ total: number, last7: number, last30: number, neverSignedIn: number, active7: number, active30: number }}
 */
function summariseSignIns(users, nowMs, allowedEmails) {
    const DAY = 24 * 60 * 60 * 1000;
    const out = { total: 0, last7: 0, last30: 0, neverSignedIn: 0, active7: 0, active30: 0 };
    // An empty or absent allowlist counts NOTHING: a zero that is visibly wrong beats a plausible number built
    // from an unknown population.
    for (const u of Array.isArray(users) ? users : []) {
        if (!u || u.disabled) continue;                       // leavers are not provisioned accounts
        const email = typeof u.email === 'string' ? u.email.toLowerCase() : '';
        if (!email || !allowedEmails || !allowedEmails.has(email)) continue;
        out.total++;
        const raw = u.metadata && u.metadata.lastSignInTime;
        const ms  = raw ? Date.parse(raw) : NaN;
        if (!Number.isFinite(ms)) { out.neverSignedIn++; continue; }
        const age = nowMs - ms;                                // negative (future clock) → counts as recent
        if (age <= 30 * DAY) out.last30++;
        if (age <= 7  * DAY) out.last7++;
        // A missing or unreadable refresh time must not hide a sign-in.
        const rawRefresh = u.metadata && u.metadata.lastRefreshTime;
        const refreshMs = rawRefresh ? Date.parse(rawRefresh) : NaN;
        const activeAge = nowMs - (Number.isFinite(refreshMs) ? Math.max(ms, refreshMs) : ms);
        if (activeAge <= 30 * DAY) out.active30++;
        if (activeAge <= 7  * DAY) out.active7++;
    }
    return out;
}

/**
 * How many devices will receive a notification: one `pushSubscriptions` record each. Two integers out — no
 * endpoint, key or owner. `apple` is the share on Apple's push service: on an iPhone or iPad that means the Home
 * Screen app (iOS gives web push only when installed); a Mac's Safari is the rest. An admin's own devices are
 * left out, as their opens are elsewhere on the Usage card, and so is a record with no readable endpoint.
 * @param {Array<{ endpoint?: unknown, owner?: unknown }>} subs
 * @param {Set<string>} adminUids
 * @returns {{ notifDevices: number, notifApple: number }}
 */
function summarisePushDevices(subs, adminUids) {
    const out = { notifDevices: 0, notifApple: 0 };
    for (const s of Array.isArray(subs) ? subs : []) {
        if (!s || typeof s.endpoint !== 'string') continue;
        if (typeof s.owner === 'string' && adminUids && adminUids.has(s.owner)) continue;
        let host;
        try { host = new URL(s.endpoint).hostname; } catch { continue; }
        out.notifDevices++;
        if (host === 'push.apple.com' || host.endsWith('.push.apple.com')) out.notifApple++;
    }
    return out;
}

/** The claims this app stamps on an account (claimsForTier) — the only ones the audit compares. */
const MANAGED_CLAIMS = ['name', 'member', 'admin', 'manager', 'linksDesigner'];

/**
 * Which accounts are leaver ORPHANS: not in the active set, not disabled, and either at a `@myb-roster.local`
 * address or carrying one of this app's claims.
 * THE CLAIM COUNTS WHATEVER THE ADDRESS: only the server sets claims, and they are what an account may do. One
 * holding them away from its roster address is one no reset, tier change or leaver step can reach
 * (`getUserByEmail` finds the account at the roster address instead). An account with no claim and another
 * address is nobody's here, and is left alone.
 * @template {{ uid?: string, email?: string, displayName?: string, disabled?: boolean, customClaims?: Record<string, any>|null }} User
 * @param {User[]} users  a real UserRecord always has a uid, and the answer keeps that
 * @param {Set<string>} activeEmails  emails of currently-provisioned members (never disabled)
 * @returns {Array<{ uid: User['uid'], label: string }>}
 */
function computeOrphanLabels(users, activeEmails) {
    const out = [];
    for (const user of users || []) {
        const email = ((user && user.email) || '').toLowerCase();
        const ours = email.endsWith('@myb-roster.local') || MANAGED_CLAIMS.some((k) => user?.customClaims?.[k]);
        if (user && ours && !activeEmails.has(email) && !user.disabled) {
            // Its display name only when the ADDRESS was made from it: the holder can set any name, so a leaver
            // could be listed as a current member.
            const shown = typeof user.displayName === 'string' ? user.displayName : '';
            const own = email !== '' && shown.trim() !== ''
                && nameToEmail(shown.trim()).toLowerCase() === email;
            // Away from its own address, the claim says whose it was — the holder cannot set that.
            const was = claimedByAnotherMember(user);
            const at = email || 'no email address';
            out.push({ uid: user.uid, label: own ? shown : was ? `${was} (now ${at})` : at });
        }
    }
    return out;
}

/**
 * Which active members are NOT properly set up, and which leavers still are. A skipped provisioning leaves no
 * other trace: the member finds out by failing to sign in, a manager by every on-behalf write being denied, and
 * an un-disabled leaver keeps a login.
 * GROUPED BY REMEDY: Set up accounts fixes every `setUp` state but one; an enabled leaver needs a confirmed action.
 * `unstamped` (NO claim) is apart from `claims` because the press TAKES such an account BACK (`mustReclaim`);
 * `other-member` (claims naming somebody else) is one the press REFUSES. Asked in the button's own order.
 * IT REFUSES RATHER THAN CRIES WOLF: no `@myb-roster.local` account visible means the list did not arrive, so it
 * answers `refused: 'no-accounts-visible'` and reports nothing — a full-volume false alarm gets the strip ignored.
 * ONLY `MANAGED_CLAIMS` ARE COMPARED, so a claim added by anything else is no gap.
 * @param {Array<{ uid?: string, email?: string, displayName?: string, disabled?: boolean, customClaims?: Record<string, any>|null }>} users
 *        every Firebase Auth user (all pages of listUsers)
 * @param {{ processMembers: string[], adminSet: Set<string>, managerSet: Set<string>, designerSet: Set<string> }} cfg
 *        the SERVER-owned roster, exactly as setupRosterAuth resolves it
 * @returns {{ refused?: string, setUp: Array<{ name: string, why: 'no-account'|'other-member'|'disabled'|'unstamped'|'claims' }>, leavers: string[] }}
 */
function summariseAccountGaps(users, { processMembers, adminSet, managerSet, designerSet }) {
    const list = Array.isArray(users) ? users : [];
    /** @type {Map<string, {uid?: string, email?: string, disabled?: boolean, customClaims?: Record<string, any>|null}>} */
    const byEmail = new Map();
    for (const u of list) {
        const email = u && typeof u.email === 'string' ? u.email.toLowerCase() : '';
        if (!email.endsWith('@myb-roster.local')) continue;
        byEmail.set(email, u);
    }
    // Not `list.length === 0`: a project holding only non-roster accounts must not report the whole roster missing.
    if (byEmail.size === 0) return { refused: 'no-accounts-visible', setUp: [], leavers: [] };

    /** @type {Array<{name: string, why: 'no-account'|'other-member'|'disabled'|'unstamped'|'claims'}>} */
    const setUp = [];
    /** @type {Set<string>} */
    const activeEmails = new Set();
    for (const name of processMembers || []) {
        const email = nameToEmail(name).toLowerCase();
        activeEmails.add(email);
        const user = byEmail.get(email);
        if (!user)         { setUp.push({ name, why: 'no-account' }); continue; }
        if (claimedByAnotherMember(user)) { setUp.push({ name, why: 'other-member' }); continue; }
        // The button's own test: the audit names what the press will take back.
        if (mustReclaim(user)) { setUp.push({ name, why: 'unstamped' }); continue; }
        if (user.disabled) { setUp.push({ name, why: 'disabled' });   continue; }
        const actual = user.customClaims || {};
        const expected = claimsForTier(name, { adminSet, managerSet, designerSet });
        for (const key of MANAGED_CLAIMS) {
            // `undefined` and absent must compare equal: setCustomUserClaims stores neither.
            if ((expected[key] ?? null) !== (actual[key] ?? null)) {
                setUp.push({ name, why: 'claims' });
                break;
            }
        }
    }

    // Asked of the sweep's own filter, never restated, so the preview and this list cannot disagree.
    const leavers = computeOrphanLabels(list, activeEmails).map(o => o.label);
    return { setUp, leavers };
}

module.exports = {
    parseSetupActionFlags,
    resolveRosterAuthConfig,
    claimsForTier,
    summariseSignIns,
    summarisePushDevices,
    computeOrphanLabels,
    summariseAccountGaps,
};
