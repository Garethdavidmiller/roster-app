/**
 * functions/auth-endpoints.js — the ACCOUNT-AND-CREDENTIAL domain: setupRosterAuth (accounts and claim tiers from
 * the server-owned roster) and resetMemberPassword (the admin break-glass). It also BUILDS requestPasswordReset
 * (./reset-request.js), the one-time codes issueRecoveryCode and redeemRecoveryCode (./recovery-codes.js), and the admin
 * reads getSignInStats and getAccountSetupGaps (./account-reads.js).
 *
 * A factory (documents.js's header says why). This is the ORCHESTRATION; the pure DECISIONS are in
 * account-rules.js, member-identity.js and account-lifecycle.js. index.js re-exports the handlers under the SAME
 * names (the deploy surface).
 *
 * WHO DID IT: a run of Set up accounts, each leaver it disables and each reset are logged with the admin's own sign-in
 * address (`requireAdmin`'s token), so one of several admins can be told from another afterwards.
 */

const { onRequest } = require('firebase-functions/v2/https');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { nameToEmail, nameToPassword } = require('./auth-identity');
const { buildPushPayload } = require('./push-notices');
const { PASSWORD_RESET_BODY } = require('./push-notices');
const {
    parseSetupActionFlags,
    resolveRosterAuthConfig,
    claimsForTier,
    computeOrphanLabels,
} = require('./account-rules');
const { setupWebPush, sendTargetedPush, releasePushForOwner } = require('./push');
const { requireAdmin, readJsonBody, refuseBrokenRoster } = require('./request-helpers');
const { mustReclaim, claimedByAnotherMember, unlinkOtherProviders } = require('./member-identity');
const { buildResetRequestEndpoint } = require('./reset-request');
const { buildRecoveryCodeEndpoints } = require('./recovery-codes');
const { buildAccountReadEndpoints, listAllUsers } = require('./account-reads');
const { passwordWriteRefused, unwrittenResetAnswer, elevatedClaimsLost, disabledLeaverUids, sweepAgainstPreview } = require('./account-lifecycle');
const { fieldsOf } = require('./caught');
const { REGION } = require('./region');

/**
 * Stamp `passwordStatus/{member}.resetAt`, against which a device's SILENT sign-in is refused
 * (AUTH_AND_SESSIONS.md 23). Every path putting an account on the surname default calls it FIRST and stops if it
 * throws: a late stamp lets the very phone it targets sign back in, while a stamp for a reset that then fails
 * costs one typed sign-in. `remember` (the admin reset) also reads the stamp being replaced, so a REFUSED
 * password write can restore it (`restoreResetAt`).
 * @param {string} member
 * @param {{ remember?: boolean }} [opts]
 * @returns {Promise<{ previous: any, writeTime: any }>}  `previous` undefined when there was none or not asked
 */
async function stampResetAt(member, { remember = false } = {}) {
    const ref = getFirestore().collection('passwordStatus').doc(member);
    const previous = remember ? (await ref.get()).get('resetAt') : undefined;
    const { writeTime } = await ref.set({ resetAt: FieldValue.serverTimestamp() }, { merge: true });
    return { previous, writeTime };
}
/**
 * Put back the `resetAt` a REFUSED password write was stamped over (or remove the field, where there was none),
 * but only while the document is exactly as that stamp left it (`lastUpdateTime`): a second reset, or a password
 * set since, keeps the newer state.
 * @param {string} member  @param {{ previous: any, writeTime: any }} stamp  stampResetAt's answer
 */
async function restoreResetAt(member, { previous, writeTime }) {
    await getFirestore().collection('passwordStatus').doc(member).update(
        { resetAt: previous === undefined ? FieldValue.delete() : previous }, { lastUpdateTime: writeTime });
}

/**
 * Give an account a password its member did not choose — the admin reset's, or one nobody knows — with `resetAt` stamped
 * FIRST. THE STAMP MUST LAND: it keeps the other devices out once the old password has gone (AUTH_AND_SESSIONS.md 23);
 * after a failed one nothing is changed. A write that throws was REFUSED (nothing changed, so the stamp goes back) or is
 * UNKNOWN (it stays): account-lifecycle.js.
 * @param {import('firebase-admin/auth').UserRecord} user @param {string} member
 * @param {import('firebase-admin/auth').UpdateRequest} patch
 * @param {{ tag: string, by: string|undefined }} log
 * @returns {Promise<{ status: number, error: string }|null>}  what to answer, or null once the password has changed
 */
async function writeStampedPassword(user, member, patch, { tag, by }) {
    let stamp;
    try {
        stamp = await stampResetAt(member, { remember: true });
    } catch (stampErr) {
        console.error(`${tag} resetAt stamp failed — nothing was changed for`, member, fieldsOf(stampErr).code, stampErr);
        return { status: 503, error: 'Could not record the reset, so nothing was changed — try again' };
    }
    try {
        await getAuth().updateUser(user.uid, patch);
        return null;
    } catch (writeErr) {
        let restored = false;
        if (passwordWriteRefused(writeErr)) try { await restoreResetAt(member, stamp); restored = true; } catch (restoreErr) {
            console.error(`${tag} the refused reset stays stamped for`, member, fieldsOf(restoreErr).code, restoreErr);
        }
        console.error(`${tag} password write failed for`, member, fieldsOf(writeErr).code, { restored, by }, writeErr);
        return unwrittenResetAnswer(member, writeErr, { restored });
    }
}
const rosterMembers = require('./roster-members.json');

// ── Set up accounts, a member at a time ──

/** What a run did, by name — the response's lists. `demoted`: lost admin or manager this run, and
 *  signed out.
 *  @typedef {{ created: string[], skipped: string[], reclaimed: string[], disabled: string[], failed: string[], demoted: string[] }} SetupReport */
/** An account ready for its claims. `previousClaims`: what the new stamp may take away — null for one just made or reset.
 *  `heldDisabled`: still disabled, to be enabled once its claims are on (`stampClaims`).
 *  @typedef {{ uid: string, justCreated: boolean, previousClaims: Record<string, any>|null|undefined, heldDisabled?: boolean }} OpenAccount */

/**
 * One roster name's sign-in address and default password, or why it has none: `failed` for the report, `log` for
 * the function log.
 * @param {string} name
 * @param {Map<string, string>} seenEmails  address → the first member that produced it. Two entries normalising to
 *   the SAME address must be caught: setCustomUserClaims REPLACES all claims, so the second would wipe the first's
 *   tier (an admin could silently lose admin). The FIRST keeps its account; the duplicate is a failure.
 * @returns {{ email: string, password: string } | { failed: string, log: string }}
 */
function loginFor(name, seenEmails) {
    if (typeof name !== 'string' || !name.trim()) return { failed: String(name), log: `Skipping invalid member entry: ${JSON.stringify(name)}` };
    let email, password;
    try {
        email    = nameToEmail(name);
        password = nameToPassword(name);
    } catch (err) {
        const why = fieldsOf(err).message;
        return { failed: `${name} (invalid: ${why})`, log: `Name derivation failed for "${name}": ${why}` };
    }
    const first = seenEmails.get(email);
    if (first !== undefined) return {
        failed: `${name} (duplicate login ${email}, already used by "${first}" — fix the roster list)`,
        log: `Email collision: "${name}" derives ${email}, already claimed by "${first}"`,
    };
    return { email, password };
}

/**
 * Put an existing account back on the member's surname default, signed out of every session. resetAt FIRST: a
 * failed stamp leaves the account untouched.
 * @param {import('firebase-admin/auth').UserRecord} existing @param {string} name @param {string} password
 * @param {{ disabled?: boolean }} [also]
 */
async function putBackOnDefault(existing, name, password, also = {}) {
    await stampResetAt(name);
    await getAuth().updateUser(existing.uid, { password, displayName: name, ...also, ...unlinkOtherProviders(existing) });
    await getAuth().revokeRefreshTokens(existing.uid);
}

/**
 * Take on the account already at a member's address: as it stands, or — where the server cannot vouch for who
 * holds it — reset first. Null where it may not be touched or the attempt failed (reported here), and then it gets
 * NO claims: stamping after a failed take-back would give an outsider the member's claims for good.
 * @param {string} name @param {string} email @param {string} password @param {SetupReport} report
 * @param {import('firebase-admin/auth').UserRecord} [found]  the account, when it has just been looked up
 * @returns {Promise<OpenAccount|null>}
 */
async function takeOnExisting(name, email, password, report, found) {
    let doing = 'lookup';
    try {
        const existing = found ?? await getAuth().getUserByEmail(email);
        // Never adopt an account whose claims belong to ANOTHER member: stamping this name's claims on it would
        // hand that member this one's identity and tier.
        const other = claimedByAnotherMember(existing);
        if (other) {
            report.failed.push(`${name} (${email} holds a login that belongs to "${other}" — tell whoever looks after the app’s code to check it in the Firebase console)`);
            console.error(`[setupRosterAuth] ${email} holds an account claimed for another member — not adopted`);
            return null;
        }
        const { uid } = existing;
        if (mustReclaim(existing)) {
            doing = 'reclaim';
            // AN ACCOUNT THIS SERVER NEVER STAMPED. The server claims every account it creates in the same run, so
            // one with no claim was registered from outside — a stranger signing up a new starter's derived email
            // first. Adopted as found, it would hand that stranger the member's claims. So take it back first:
            // default password, roster display name, every session revoked. Reported by name, so the admin can
            // tell the member.
            await putBackOnDefault(existing, name, password, { disabled: false });
            report.reclaimed.push(name);
            console.warn(`[setupRosterAuth] Reclaimed an account with no server claims: ${email}`);
        } else if (existing.disabled) {
            doing = 're-enable';
            // A DISABLED ACCOUNT IS NEVER HANDED BACK AS IT WAS: it is a leaver's, still on the password and the
            // TIER they had, and whoever joins under the same initial and surname derives the same email. So it is
            // reset as an admin reset is — stamp, surname default, sessions revoked, the previous holder's push
            // records released — then given its own claims, and ONLY THEN enabled (`stampClaims`). A failure leaves
            // it disabled for the next run.
            // The release is NOT best-effort: nothing would retry it for an enabled member, and the previous
            // holder's phones would go on receiving this member's notices.
            await putBackOnDefault(existing, name, password);
            const n = await releasePushForOwner(uid).catch((pushErr) => { throw new Error(
                `the previous holder's notification records could not be removed (${pushErr.message}), so it stays disabled — run Set up accounts again`); });
            if (n) console.log(`[setupRosterAuth] Removed ${n} push record(s) left on a re-enabled account: ${email}`);
            return { uid, justCreated: false, previousClaims: null, heldDisabled: true };
        } else {
            report.skipped.push(name);
            return { uid, justCreated: false, previousClaims: existing.customClaims };
        }
        return { uid, justCreated: false, previousClaims: null };
    } catch (err) {
        report.failed.push(`${name} (${doing}-failed: ${fieldsOf(err).message})`);
        console.error(`[setupRosterAuth] ${doing}-failed for ${name}: ${fieldsOf(err).message}`);
        return null;
    }
}

/**
 * One member's account, made or taken on, ready for its claims — or null, with the failure reported.
 *
 * A NEW ACCOUNT IS STAMPED FIRST too: one deleted in the console and made again would inherit an old
 * passwordSetAt — shown "Own", no forced change, an old device's silent sign-in let back in. Only an account the
 * list does NOT hold is stamped (a stamp on an existing one would sign its member out); with no answer, or no
 * stamp, nothing is created for that name.
 * @param {string} name @param {string} email @param {string} password @param {SetupReport} report
 * @returns {Promise<OpenAccount|null>}
 */
async function openAccount(name, email, password, report) {
    let found;
    try { [found] = (await getAuth().getUsers([{ email }])).users; } catch (lookupErr) {
        report.failed.push(`${name} (lookup-failed: ${fieldsOf(lookupErr).message})`);
        console.error(`[setupRosterAuth] lookup-failed for ${name}: ${fieldsOf(lookupErr).message}`);
        return null;
    }
    if (found) return takeOnExisting(name, email, password, report, found);
    try { await stampResetAt(name); } catch (stampErr) {
        report.failed.push(`${name} (stamp-failed: ${fieldsOf(stampErr).message} — no account was created)`);
        console.error(`[setupRosterAuth] resetAt stamp failed, so ${email} was not created: ${fieldsOf(stampErr).message}`);
        return null;
    }
    try {
        const { uid } = await getAuth().createUser({ email, password, displayName: name });
        report.created.push(name);
        console.log(`[setupRosterAuth] Created: ${email}`);
        return { uid, justCreated: true, previousClaims: null };
    } catch (err) {
        // Made by somebody else since the look-up.
        if (fieldsOf(err).code === 'auth/email-already-exists') return takeOnExisting(name, email, password, report);
        const reason = fieldsOf(err).code || fieldsOf(err).message || 'unknown';
        report.failed.push(`${name} (${reason})`);
        console.error(`[setupRosterAuth] Failed for ${name}: ${reason}`);
        return null;
    }
}

/**
 * Put a member's tier on their account, enable one held disabled for it, and sign them out everywhere if it takes a
 * higher tier away.
 * @param {OpenAccount} account @param {string} name @param {string} email
 * @param {Record<string, any>} claims  from claimsForTier @param {SetupReport} report
 */
async function stampClaims({ uid, justCreated, previousClaims, heldDisabled }, name, email, claims, report) {
    try {
        // A just-created account left claimless is one the NEXT run takes back (`mustReclaim`: password reset and
        // sign-out), so its first stamp gets one immediate retry.
        await getAuth().setCustomUserClaims(uid, claims).catch((e) => {
            if (!justCreated) throw e;
            return getAuth().setCustomUserClaims(uid, claims);
        });
        const tier = (claims.admin ? 'admin+name' : claims.manager ? 'manager+name' : 'name');
        console.log(`[setupRosterAuth] Set ${tier} claim: ${email}`);
    } catch (claimErr) {
        const why = fieldsOf(claimErr).message;
        report.failed.push(heldDisabled
            ? `${name} (re-enable-failed: its permissions could not be set (${why}), so it stays disabled — run Set up accounts again)`
            : `${name} (claim-failed: ${why})`);
        console.error(`[setupRosterAuth] Failed to set claim for ${name}: ${why}`);
        return;
    }
    // Enabled any earlier, a stamp that failed would leave the account usable at the previous holder's tier.
    if (heldDisabled) try {
        await getAuth().updateUser(uid, { disabled: false });
        report.reclaimed.push(name);
        console.warn(`[setupRosterAuth] Re-enabled a disabled account on the default password, signed out: ${email}`);
    } catch (enableErr) {
        report.failed.push(`${name} (re-enable-failed: ${fieldsOf(enableErr).message})`);
        console.error(`[setupRosterAuth] re-enable-failed for ${name}: ${fieldsOf(enableErr).message}`);
    }
    // A TIER TAKEN AWAY STOPS AT ONCE (account-lifecycle.js, D3).
    const lost = elevatedClaimsLost(previousClaims, claims);
    if (lost.length) try {
        await getAuth().revokeRefreshTokens(uid);
        report.demoted.push(name);
        console.warn(`[setupRosterAuth] ${email} lost ${lost.join(' and ')} — signed out of every device`);
    } catch (revokeErr) {
        report.failed.push(`${name} (lost ${lost.join(' and ')} but could not be signed out, so the old access lasts until their sign-in renews: ${fieldsOf(revokeErr).message})`);
        console.error(`[setupRosterAuth] revoke after a lost tier failed for ${name}: ${fieldsOf(revokeErr).message}`);
    }
}

// ── Set up accounts, the leavers ──

/** A push release that failed is counted and logged, never thrown: the account is disabled either way.
 *  @param {string} uid @param {string} whose  for the log @returns {Promise<{ removed: number, failed: number }>} */
async function releaseLeaverPush(uid, whose) {
    try { return { removed: await releasePushForOwner(uid), failed: 0 }; } catch (pushErr) {
        console.warn(`[setupRosterAuth] Could not remove push records ${whose}: ${fieldsOf(pushErr).message}`);
        return { removed: 0, failed: 1 };
    }
}

/** Disable one leaver and sign them out. @param {string} uid @param {string} label @param {SetupReport} report
 *  @param {string} by  the admin's sign-in address, for the log
 *  @returns {Promise<number>} push releases that failed (0 or 1) */
async function disableLeaver(uid, label, report, by) {
    try {
        await getAuth().updateUser(uid, { disabled: true });
        // Revoke, so a token already issued is rejected at its next refresh. Best-effort.
        try { await getAuth().revokeRefreshTokens(uid); } catch (_) { /* non-fatal */ }
        // A leaver who never signed out keeps an owner-stamped push record, and every broadcast would reach it.
        const push = await releaseLeaverPush(uid, `for ${label}`);
        if (push.removed) console.log(`[setupRosterAuth] Removed ${push.removed} push record(s) for leaver: ${label}`);
        report.disabled.push(label);
        console.log(`[setupRosterAuth] Disabled + revoked leaver: ${label}, by ${by}`);
        return push.failed;
    } catch (err) {
        report.failed.push(label);
        console.error(`[setupRosterAuth] Failed to disable ${label}: ${fieldsOf(err).message}`);
        return 0;
    }
}

/**
 * Leavers — accounts outside the validated active set. DRY-RUN by default (B4): unconfirmed, it answers what
 * WOULD be disabled; confirmed, it disables + REVOKES. Never throws: a listUsers failure must not 500 the
 * request and throw away the report of what WAS provisioned — it is a partial report and `failed`.
 * @param {{ confirmOrphanRemoval: boolean, confirmUids: string[] }} flags
 * @param {Set<string>} activeEmails @param {SetupReport} report
 * @param {string} by  the admin's sign-in address, for the log
 */
async function sweepLeavers({ confirmOrphanRemoval, confirmUids }, activeEmails, report, by) {
    const sweep = {
        failed: false, pushRemoved: 0, pushFailed: 0,
        /** The dry run: labels that WOULD be disabled, and their uids, aligned — sent back with the confirm. */
        toDisable: /** @type {string[]} */ ([]), uids: /** @type {string[]} */ ([]),
        /** A confirm's sweepAgainstPreview answer, null on a dry run. */
        preview: /** @type {{ toDisable: Array<{ uid: string, label: string }>, skipped: string[], notPreviewed: string[] }|null} */ (null),
    };
    try {
        // Every account first, so a page that fails to load stops the sweep before it has disabled anybody.
        const users = await listAllUsers();
        const found = computeOrphanLabels(users, activeEmails);
        // A confirm disables only what the admin previewed AND is still a leaver (account-lifecycle.js, D1).
        if (confirmOrphanRemoval) sweep.preview = sweepAgainstPreview(found, confirmUids);
        for (const { uid, label } of sweep.preview ? sweep.preview.toDisable : found) {
            if (!confirmOrphanRemoval) {
                sweep.toDisable.push(label);   // DRY RUN — preview only, disable nothing
                sweep.uids.push(uid || '');
                continue;
            }
            sweep.pushFailed += await disableLeaver(uid, label, report, by);
        }
        // Release the leavers ALREADY disabled on every run, the preview too: a phone whose token outlives the
        // sweep can save its push record again (account-lifecycle.js, D2). Idempotent, never listed as disabled.
        for (const uid of disabledLeaverUids(users, activeEmails)) {
            const push = await releaseLeaverPush(uid, 'of a disabled leaver');
            sweep.pushRemoved += push.removed;
            sweep.pushFailed += push.failed;
        }
        console.log(`[setupRosterAuth] Removed ${sweep.pushRemoved} push record(s) of leavers already disabled`);
    } catch (err) {
        sweep.failed = true;
        console.error(`[setupRosterAuth] Leaver sweep failed (accounts above were still processed): ${fieldsOf(err).message}`);
    }
    return sweep;
}

/**
 * Build the account-domain endpoints. Called once from index.js with the shared infra.
 * @param {object} deps
 * @param {import('firebase-functions/params').SecretParam} deps.VAPID_PRIVATE_KEY
 * @param {string}   deps.VAPID_PUBLIC_KEY
 * @param {string}   deps.STAFF_SITE_URL
 * @param {string[]} deps.ADMIN_FUNCTION_ORIGINS
 * @param {number}   [deps.resetRequestAnswerFloorMs]  the test seam for RESET_REQUEST_ANSWER_FLOOR_MS;
 *                                                   index.js passes nothing, so production keeps it
 * @param {number}   [deps.recoveryRefusalFloorMs]     the same seam for recovery-codes.js's REFUSAL_FLOOR_MS
 */
function buildAuthEndpoints({ VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL, ADMIN_FUNCTION_ORIGINS,
    resetRequestAnswerFloorMs, recoveryRefusalFloorMs }) {

/**
 * POST /setupRosterAuth — create Firebase Auth accounts for every active member and optionally disable leavers.
 * Idempotent: an enabled account with claims is re-claimed as it stands; one without (registered from outside, or
 * a disabled leaver's) is first reset to the member's default. Re-run when a name joins or leaves the admin or
 * manager list.
 * B4: member and role lists are SERVER-OWNED (roster-members.json, generated from roster-data.js), never the
 * request body, so a tampered payload cannot self-promote or keep a rogue account.
 * Body (JSON) — ACTION flags only:
 *   {
 *     "removeOrphans": true,          // optional — preview which leaver accounts WOULD be disabled
 *     "confirmOrphanRemoval": true,   // optional — actually disable them (dry-run without it)
 *     "confirmUids": ["…"]            // with the confirm — the preview's `orphanUids`
 *   }
 * Disabled, never deleted.
 * Auth: Authorization: Bearer <Firebase ID token with admin custom claim>
 * Response:
 *   { created, skipped, reclaimed, disabled, failed, demoted: string[],
 *     orphanSweepFailed?: true,
 *     orphanDryRun?: true, orphansToDisable?: string[], orphanUids?: string[],   // dry-run preview only
 *     confirmSkipped?: string[], notPreviewed?: string[],   // a confirm WITH confirmUids: uids / labels
 *     disabledLeaverPushRemoved?: number,   // any removeOrphans call: push records of leavers ALREADY disabled
 *     leaverPushFailed?: number }           // and how many could not be removed
 * `reclaimed` names each member put back on the surname default and signed out (only the admin can tell them).
 */
const setupRosterAuth = onRequest(
    {
        region:        REGION,
        timeoutSeconds: 120,
        cors:          ADMIN_FUNCTION_ORIGINS,
    },
    async (req, res) => {
        if (req.method !== 'POST') {
            res.status(405).json({ error: 'Method not allowed' });
            return;
        }

        const admin = await requireAdmin(req, res);
        if (!admin) return;

        // B4: only ACTION flags come from the body.
        const flags = parseSetupActionFlags(req.body, req.rawBody);

        // B4: the server-owned lists. Fails closed on a broken config, and unions the role names into
        // `processMembers` so a leaver sweep can never disable an admin or manager.
        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { refuseBrokenRoster(res, cfg.error); return; }   // with no admin on it, a run would lock the admins out
        console.log(`[setupRosterAuth] Run by ${admin.email}: ${!flags.removeOrphans ? 'accounts only' : flags.confirmOrphanRemoval ? 'accounts, and disabling leavers' : 'accounts, and previewing leavers'}`);
        const adminMembers    = new Set(cfg.admin);
        const managerMembers  = new Set(cfg.manager);
        /** @type {SetupReport} */
        const report = { created: [], skipped: [], reclaimed: [], disabled: [], failed: [], demoted: [] };
        // Address → member, for each derivation that succeeded. Its keys are the leaver sweep's "active" set, built
        // here so a single bad entry cannot throw during the sweep and abort it.
        /** @type {Map<string, string>} */
        const seenEmails = new Map();

        for (const name of cfg.processMembers) {
            const login = loginFor(name, seenEmails);
            if ('failed' in login) {
                report.failed.push(login.failed);
                console.error(`[setupRosterAuth] ${login.log}`);
                continue;
            }
            const { email, password } = login;
            seenEmails.set(email, name);
            const account = await openAccount(name, email, password, report);
            if (!account?.uid) continue;
            // New and existing accounts alike. Every account gets `name` (the rules' per-member isolation, B2).
            // setCustomUserClaims REPLACES all claims, so a member taken off a list loses that claim this run.
            const claims = claimsForTier(name, { adminSet: adminMembers, managerSet: managerMembers });
            await stampClaims(account, name, email, claims, report);
        }

        const sweep = flags.removeOrphans ? await sweepLeavers(flags, new Set(seenEmails.keys()), report, admin.email) : null;

        res.json({
            ...report,
            ...(sweep?.failed ? { orphanSweepFailed: true } : {}),
            // Only without the confirm: the admin previews these, then re-submits to disable them.
            ...(sweep && !flags.confirmOrphanRemoval ? { orphanDryRun: true, orphansToDisable: sweep.toDisable, orphanUids: sweep.uids } : {}),
            ...(sweep?.preview ? { confirmSkipped: sweep.preview.skipped, notPreviewed: sweep.preview.notPreviewed } : {}),
            ...(sweep ? { disabledLeaverPushRemoved: sweep.pushRemoved, leaverPushFailed: sweep.pushFailed } : {}),
        });
    }
);

/**
 * resetMemberPassword — admin break-glass (AUTH_AND_SESSIONS.md → "The admin reset (break-glass)"). Stamps
 * `resetAt` FIRST (no stamp, no reset), then sets ONE member's password to the surname default and revokes every
 * session; the forced overlay (CONFIG.FORCE_PASSWORD_SET) has them choose their own at next sign-in. Self-service
 * changes go through the client's `changeOwnPassword`, never the server.
 * The target must be a SERVER-OWNED provisioned account, never a raw client name.
 * Body: { member: string, lostDevice?: true }. A reset ALWAYS signs other devices out (`revoke: false` is
 * ignored). `lostDevice: true` is the LOST OR STOLEN PHONE reset (below).
 */
const resetMemberPassword = onRequest(
    // The VAPID secret is for the push below: undeclared, the key reads '' in production.
    { region: REGION, timeoutSeconds: 60, cors: ADMIN_FUNCTION_ORIGINS, secrets: [VAPID_PRIVATE_KEY] },
    async (req, res) => {
        if (req.method !== 'POST') { res.status(405).json({ error: 'Method not allowed' }); return; }

        const admin = await requireAdmin(req, res);   // a revoked admin's cached token must not reset accounts
        if (!admin) return;

        const body = readJsonBody(req);   // the member's name, in whatever shape the body arrived
        const member = typeof body.member === 'string' ? body.member.trim() : '';
        if (!member) { res.status(400).json({ error: 'Missing member' }); return; }
        const lostDevice = body.lostDevice === true;   // strictly the boolean — anything else is an ordinary reset

        // Server-owned accounts only (B4).
        const cfg = resolveRosterAuthConfig(rosterMembers);
        if (cfg.error) { refuseBrokenRoster(res, cfg.error); return; }
        if (!cfg.processMembers.includes(member)) {
            // Set up accounts reads the same deployed file, so it cannot help: the remedy is a roster deploy.
            res.status(404).json({ error: `${member} is not on the staff list the server has. If they were only just added, wait for the release to finish and try again. If it still says this, tell whoever looks after the app’s code.` });
            return;
        }

        try {
            // Inside the try: nameToPassword throws for an unusable (e.g. single-token) name.
            const email    = nameToEmail(member);
            const password = nameToPassword(member);   // surname default (reuses the parity-guarded helper)
            const user = await getAuth().getUserByEmail(email);
            // An account claimed for ANOTHER member is not this member's to reset: it would put that member on
            // this one's default.
            const other = claimedByAnotherMember(user);
            if (other) {
                res.status(409).json({ error: `${email} holds a login that belongs to "${other}", so nothing was reset. Tell whoever looks after the app’s code to check it in the Firebase console.` });
                return;
            }
            // AN ACCOUNT THIS SERVER NEVER STAMPED is TAKEN BACK, not just re-passworded: its display name and any
            // other sign-in method are the outsider's.
            const takeBack = mustReclaim(user);
            // A DISABLED account is refused: an ok would send the member to an account that cannot be used.
            if (user.disabled && !takeBack) {
                res.status(409).json({ error: `${member}’s account is disabled, so a reset would not let them in. Run Set up accounts: it re-enables the account on their surname default.` });
                return;
            }
            const failed = await writeStampedPassword(user, member, takeBack
                ? { password, displayName: member, disabled: false, ...unlinkOtherProviders(user) }
                : { password }, { tag: '[resetMemberPassword]', by: admin.email });
            if (failed) { res.status(failed.status).json({ error: failed.error }); return; }
            // ── PAST THIS LINE THE CREDENTIAL HAS CHANGED, AND NOTHING MAY SAY OTHERWISE ──
            // "The reset failed" would have the admin retry, or tell the member their old password still works. So
            // each later stage is attempted, and REPORTED, on its own.
            console.log(`[resetMemberPassword] ${member} put back on the surname default by ${admin.email}${lostDevice ? ' (lost or stolen phone)' : ''}`);
            let revoked = false;
            try {
                await getAuth().revokeRefreshTokens(user.uid);
                revoked = true;
            } catch (revokeErr) {
                // The member's OTHER devices may still hold working sessions: a security-relevant partial state, so
                // it is logged as an error and returned to the admin.
                console.error('[resetMemberPassword] revoke failed (password WAS reset) for', member,
                              fieldsOf(revokeErr).code, revokeErr);
            }
            // TELL THE MEMBER (owner request). `sendTargetedPush`, never `fanOutPush`: the CONTENT names a
            // credential change (`.claude/rules/notifications.md`). The uid is the one the password was written to,
            // so no lookup can widen the audience. `notified` is what HAPPENED — subscriptions that ACCEPTED, and 0
            // is legitimate — the admin's cue to tell them another way.
            let notified = false;
            // NOT for a taken-back account: its subscriptions are the OUTSIDER's devices. Nor for a lost phone.
            if (!takeBack && !lostDevice) try {
                setupWebPush(VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY);
                const accepted = await sendTargetedPush(
                    buildPushPayload({
                        feature: 'passwordReset',
                        // THE CREDENTIAL IS NEVER IN THE PAYLOAD — PASSWORD_RESET_BODY (push-notices.js) says why.
                        body: PASSWORD_RESET_BODY,
                        baseUrl: STAFF_SITE_URL,
                    }),
                    [user.uid],
                    '[resetMemberPassword]',
                );
                notified = accepted > 0;
            } catch (pushErr) {
                console.error('[resetMemberPassword] notify failed (password WAS reset) for', member,
                              fieldsOf(pushErr).code, pushErr);
            }
            // A LOST OR STOLEN PHONE. The notice would land on THAT phone's lock screen, and its push record would
            // go on receiving every notice addressed to this member. So no notice, and every record the account owns
            // is deleted; the member's own devices save theirs again at their next signed-in Calendar load.
            let pushReleased = null;
            if (lostDevice) try { pushReleased = await releasePushForOwner(user.uid); } catch (releaseErr) {
                console.error('[resetMemberPassword] push release failed (password WAS reset) for', member,
                              fieldsOf(releaseErr).code, releaseErr);
            }
            // THEIR REQUEST HAS BEEN ANSWERED, as a one-time code answers it (recovery-codes.js), so it leaves the queue.
            // Not a taken-back account's: Set up accounts has still to run before they can use it.
            if (!takeBack) try { await getFirestore().collection('resetRequests').doc(member).delete(); } catch (clearErr) {
                console.error('[resetMemberPassword] the request could not be cleared (password WAS reset) for', member,
                              fieldsOf(clearErr).code, clearErr);
            }
            res.json({
                ok: true, member, revoked, notified,
                ...(!revoked ? { revokeFailed: true } : {}),
                // The account carries NO claim until Set up accounts stamps one, so the member cannot use the app on
                // it yet — Operations says so.
                ...(takeBack ? { takenBack: true } : {}),
                ...(lostDevice ? { lostDevice: true, ...(pushReleased === null ? { pushReleaseFailed: true } : { pushReleased }) } : {}),
            });
            return;
        } catch (e) {
            if (fieldsOf(e).code === 'auth/user-not-found') {
                res.status(404).json({ error: `There’s no sign-in account for ${member} yet. Run Set up accounts first.` });
                return;
            }
            console.error('[resetMemberPassword] failed for', member, fieldsOf(e).code, e);
            res.status(500).json({ error: 'Reset failed' });
            return;
        }
    }
);

// requestPasswordReset, the public doorbell, is built by ./reset-request.js. Its SERVER-SIDE kill switch stays
// here: CONFIG.PASSWORD_RESET_REQUESTS hides only the client LINK, and the endpoint can be called directly. Flip to
// false and deploy functions to reject every caller. A constant, not a Firestore flag: an incident switch must not
// depend on a read the incident might be affecting.
const RESET_REQUESTS_ENABLED = true;
const { requestPasswordReset, reportStoppedCode } = buildResetRequestEndpoint({ VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL,
    ADMIN_FUNCTION_ORIGINS, enabled: RESET_REQUESTS_ENABLED, resetRequestAnswerFloorMs });

// One-time codes, by ./recovery-codes.js. The same kind of switch: `false` stops codes being given AND used. The admin
// reset above still works, and is the way in while this is off.
const RECOVERY_CODES_ENABLED = true;
const { issueRecoveryCode, redeemRecoveryCode } = buildRecoveryCodeEndpoints({ VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY, STAFF_SITE_URL,
    ADMIN_FUNCTION_ORIGINS, enabled: RECOVERY_CODES_ENABLED, writeStampedPassword, reportStoppedCode, refusalFloorMs: recoveryRefusalFloorMs });

const { getSignInStats, getAccountSetupGaps } = buildAccountReadEndpoints({ ADMIN_FUNCTION_ORIGINS, rosterMembers });

    return { setupRosterAuth, resetMemberPassword, requestPasswordReset, issueRecoveryCode, redeemRecoveryCode, getSignInStats, getAccountSetupGaps };
}

module.exports = { buildAuthEndpoints };
