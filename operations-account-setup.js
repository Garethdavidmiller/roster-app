// @ts-check
/**
 * operations-account-setup.js — Staff Firebase Auth account setup, on operations.html (an admin-only page,
 * which guards itself — so the card is wired unconditionally).
 *
 * Owns: Staff Login Accounts card — creates/disables Firebase Auth accounts for
 *   all roster members by calling the setupRosterAuth Cloud Function.
 * Does NOT own: login flow (login-overlay.js, session.js), Firestore auth rules (firestore.rules),
 *   account credential derivation (auth-identity.js nameToEmail / surnamePassword).
 * Edit here for: account setup UI.
 *
 * Auth: Firebase ID token with admin custom claim (set by setupRosterAuth on first run).
 * No hardcoded secret — the request uses a short-lived signed JWT from Firebase Auth.
 */

import { escapeHtml } from './html-utils.js';
import { auth, getAccountSetupGaps } from './firebase-client.js';
import { sessionReady, getFirebaseAuthError, restoreFirstAuthUser } from './session.js';
import { fetchWithTimeout, isFetchTimeout, serverRefusal } from './fetch-timeout.js';
import { endpointSentence, isMarkup } from './operations-reset.js';
import { functionUrl } from './function-url.js';
import { reportWork } from './unsaved-work.js';

const SETUP_AUTH_URL = functionUrl('setupRosterAuth');

/**
 * The sentence for a run the server ANSWERED with an error: the endpoint writes its refusal
 * for the admin as `{ error }`, so that sentence is shown, as Reset's and Document links' failures show
 * theirs; a body with no such sentence, or markup from a proxy, gets the status and a next step instead
 * of the raw body. @param {number} status @param {string} body @returns {string}
 */
function setupFailureLine(status, body) {
    // The page's one reading of an error body (operations-reset.js → "A sentence, or markup").
    const line = endpointSentence(body);
    if (line) return `Couldn’t set up the accounts: ${line.replace(/[.\s]+$/, '')}.`;
    return `Couldn’t set up the accounts: the server answered ${status}. Try again in a few minutes.`;
}

/** No Firebase user on this device, even after the restore: the sign-in is the cause, never the connection. */
const SIGN_IN_UNCONFIRMED = 'Your admin sign-in could not be confirmed on this device. Sign out, sign back in, then try again.';
/** What `loadGaps` throws when there is nobody to ask as — the endpoint is not called, and the sign-in, not the
 *  connection, is named as the cause. */
const NO_ADMIN_HERE = new Error('No Firebase user on this device');

/**
 * Why the AUDIT could not answer, in words that name the cause — never "check your connection" for a 403 from a lost
 * admin claim or a 500. A refusal gives the server's reason, as Document links' check does (`checkFailure`,
 * operations-doc-links.js); a 5xx its own sentence, or its status; only a request with no answer at all points at the
 * connection.
 * @param {{ message?: string }|null|undefined} err  what `getAccountSetupGaps` (account-calls.js) threw @returns {string}
 */
function gapsFailureLine(err) {
    if (err === NO_ADMIN_HERE) return 'Couldn’t check the accounts — your admin sign-in could not be confirmed on this device. Sign out, sign back in, then try again.';
    const refused = serverRefusal(err);
    if (refused) return `Couldn’t check the accounts: ${isMarkup(refused.reason) ? `the server answered ${refused.status}` : refused.reason.trim().replace(/[.\s]+$/, '')}.`;
    const answered = /^Server responded (5\d\d): ([\s\S]*)$/.exec(String(err?.message ?? ''));
    if (answered) {
        const line = endpointSentence(answered[2]);
        return line ? `Couldn’t check the accounts: ${line.replace(/[.\s]+$/, '')}.`
            : `Couldn’t check the accounts: the server answered ${answered[1]}. Try again in a few minutes.`;
    }
    return 'Couldn’t check the accounts — check your connection.';
}

/** An error's message as one sentence, ending in a full stop, so a next step can follow it. @param {unknown} err */
const sentenceOf = (err) => `${String(/** @type {{ message?: unknown }|null} */ (err)?.message ?? err).trim().replace(/[.\s]+$/, '')}.`;

/**
 * The result lines about leavers' notifications: how many devices of leavers disabled on an EARLIER run were
 * switched off (their phones had saved their records again), and any that could not be.
 * @param {{ disabledLeaverPushRemoved?: number, leaverPushFailed?: number }} data
 * @returns {string[]}
 */
function leaverPushLines({ disabledLeaverPushRemoved: n = 0, leaverPushFailed = 0 }) {
    const lines = n > 0 ? [`🔕 Notifications switched off on ${n} device${n !== 1 ? 's' : ''} of leavers disabled earlier`] : [];
    if (leaverPushFailed > 0) lines.push('⚠️ A leaver’s notifications could not be switched off. Run Set up accounts again with the leavers box ticked.');
    return lines;
}

/** Runs of Set up accounts waiting for their answer. Its report is on this card and nowhere else (who was reset, who was
 *  demoted, what failed), so an update's reload waits for it, as Document links' does (operations-doc-links.js). */
let _running = 0;
/** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
async function whileRunning(job) {
    _running++;
    try { return await job(); } finally { _running--; }
}

/** What Set up accounts says when no answer it can read came back: the run may have happened (owner decision). */
const RUN_UNKNOWN = Object.freeze({
    timeout: 'Timed out waiting for the server — account setup may still be running.',
    dropped: 'The connection dropped — account setup may still have run.',
    gateway: 'The server didn’t say whether it finished — account setup may still have run.',
    unread: 'The server’s answer couldn’t be read — account setup may still have run.',
    next: 'Reload the page and read the check at the top of this card before you run it again.',
});

/**
 * Initialises the Staff Login Accounts setup card (admin only). Call once after
 * authentication resolves.
 * @param {{ onAttention?: (counts: { setUp: number, leavers: number }) => void,
 *           onWithdraw?: () => void, onRun?: () => void }} cfg
 *        `onAttention` is called ONLY when the audit actually answered — a failed or refused check
 *        reports nothing, because the strip it feeds treats an unreported item as UNKNOWN and an
 *        absent one as "nothing to do". Those must not be the same thing here.
 *        `onWithdraw` is called whenever a check could NOT answer, so that what an earlier one
 *        reported goes back to unknown with it — the re-audit after a run, or a Retry, that fails.
 *        Reporting nothing is not enough: the strip would keep "Leavers still active 2" beside a card
 *        saying it could not tell. As the Error Log's (`operations-errors.js`).
 *        `onRun` is called after a run the server answered: a run can take an account back to the
 *        surname default, so the page reads Account status again, or its rows go on saying "Own"
 *        until a reload.
 * @returns {{ refresh: () => Promise<void> }}  `refresh` asks the audit again — for the page to call
 *        when a deep link to the card lands on a page already open, and on a return to the tab, as
 *        the reset queue and the Error Log do — else a tap opens the card on an answer from before it.
 *        A no-op where the card is not wired.
 */
export function initAuthSetup({ onAttention, onWithdraw, onRun } = {}) {
    reportWork('account setup', () => (_running ? 'saving' : null));
    const unwired = { refresh: async () => {} };

    const card      = document.getElementById('authSetupCard');
    const btn       = document.getElementById('authSetupBtn');
    const orphansCb = document.getElementById('authSetupOrphans');
    const resultEl  = document.getElementById('authSetupResult');
    const gapsEl    = document.getElementById('authSetupGaps');
    if (!card || !btn || !orphansCb || !resultEl) return unwired;

    // Collapse is wired centrally in operations-app.js via initCardCollapse.

    // The member + role lists are SERVER-OWNED (setupRosterAuth reads them from roster-members.json,
    // generated from roster-data.js). The client only asks the server to provision and, optionally, to sweep
    // leavers (dry-run first).

    // ── What is actually wrong right now ───────────────────────────────────────────────
    //
    // Provisioning is the one part of joining and leaving that leaves no trace when it is skipped: a member
    // whose "Set up accounts" run never happened appears correct everywhere until they try to sign in; a new
    // manager without their claim signs in fine and then permission-denies on every write for somebody else;
    // a leaver whose disable step was missed keeps a working login. This block states it on load, rather than
    // waiting for somebody to suspect it and press the button.
    //
    // It is a READ (getAccountSetupGaps changes nothing), and deliberately NOT a repair: an audit that
    // quietly fixed what it found would make the gap invisible again. The button stays the only thing that
    // changes anything.
    //
    // The three states are three DIFFERENT sentences and none may be collapsed into another: gaps found ·
    // none found · could not tell. The last is why `refused` exists on the response — an empty account list
    // means the audit could not see the roster, not that it is clean, and a tick there would be a false
    // all-clear on the one surface written to prevent one.
    //
    // TWO OF THE FOUR REASONS ARE MENDED BY A RESET, AND THE ADMIN IS TOLD BEFORE PRESSING. Set up accounts
    // takes back an account with NO permissions at all — registered from outside the app — and re-enables a
    // DISABLED one, each on the surname default with every device signed out (functions/auth-endpoints.js,
    // `mustReclaim` and the re-enable); the admin must not learn from the result that colleagues were put
    // back on their surname. A wrong tier ('claims') only has its permissions corrected. 'unstamped' is the
    // server's word for no permissions at all; an older server sent 'claims' for it, so during a deploy that
    // one still reads as wrong permissions.
    //
    // AND ONE IT REFUSES. An account at a member's address whose permissions name another member
    // ('other-member') says what Set up accounts says when it refuses it, and the press is offered only when
    // some gap on the line is one it mends.
    const WHY_TEXT = /** @type {Record<string, string>} */ ({
        'no-account':    'no account',
        'claims':        'wrong permissions',
        'unstamped':     'no permissions',
        'disabled':      'account disabled',
        'other-member':  'account claimed for another member',
    });
    /** The reasons Set up accounts answers by resetting the account to the surname default and signing it out. */
    const RESET_BY_SETUP = new Set(['unstamped', 'disabled']);
    /** The reasons Set up accounts REFUSES, each with its remedy — the server's own (functions/auth-endpoints.js). */
    const REFUSED_BY_SETUP = /** @type {Record<string, (names: string) => string>} */ ({
        'other-member':  (names) => `${names}: the account at that address is claimed for another member, so Set up accounts will not adopt it. Check it in the Firebase console.`,
    });

    /** "A", "A and B", "A, B and C". @param {string[]} names */
    const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

    /** What pressing Set up accounts will do to the members it resets, by name. @param {string[]} names */
    const resetWarning = (names) => (names.length === 1
        ? `It will reset ${names[0]}’s password to their surname and sign them out — tell them afterwards.`
        : `It will reset the passwords of ${listed(names)} to their surnames and sign them out — tell them afterwards.`);

    /** One line: a count, the names behind it, and the button that fixes them — each remedy on a line of its own.
     *  `cls` is the whole class list — a modifier only where operations.css styles one (the leaver line's red). */
    function gapLine(/** @type {string} */ cls, /** @type {string} */ lead,
                     /** @type {string[]} */ names, /** @type {string[]} */ fixes) {
        const p = document.createElement('p');
        p.className = cls;
        const strong = document.createElement('strong');
        strong.textContent = String(names.length);
        p.append(strong, ` ${lead} — ${names.join(', ')}`);
        for (const fix of fixes) {
            const fixEl = document.createElement('span');
            fixEl.className = 'auth-gap-fix';
            fixEl.textContent = fix;
            p.append(fixEl);
        }
        return p;
    }

    // ── ONLY THE ANSWER ASKED LAST MAY DRAW ──────────────────────────────────────────────────────────
    // The audit is asked again — after a run, on a Retry, on a deep link, on a return to the tab — so two can
    // be out at once, and only the one asked LAST may draw: an earlier answer landing after it would paint
    // the roster as it was before the run.
    let asked = 0;

    async function loadGaps() {
        if (!gapsEl) return;
        const mine = ++asked;
        gapsEl.setAttribute('aria-busy', 'true');
        /** @type {any} */ let gaps;
        try {
            // sessionReady resolving means the app has a session; auth.currentUser can still be null for a
            // moment while Firebase restores it from IndexedDB, and the first load would report "couldn't
            // check" on a healthy device — the same restore race, and shared helper, as the Set up accounts
            // button.
            if (!auth.currentUser && !(await restoreFirstAuthUser())) throw NO_ADMIN_HERE;
            gaps = await getAccountSetupGaps();
        } catch (err) {
            if (mine !== asked) return;               // a later check is on its way: it has the last word
            console.warn('[authSetup] account check failed', err);
            gapsEl.removeAttribute('aria-busy');
            renderUnknown(gapsFailureLine(/** @type {{ message?: string }|null|undefined} */ (err)));
            return;                                   // report NOTHING: unknown is not "nothing to do"
        }
        if (mine !== asked) return;
        gapsEl.removeAttribute('aria-busy');
        if (gaps && gaps.refused) {
            // The server could see no roster accounts at all and declined to name the whole roster
            // as missing. Say what happened rather than inventing either answer.
            renderUnknown('Couldn’t check the accounts — the account list didn’t load.');
            return;
        }
        // BOTH LISTS, OR NO ANSWER. A missing list defaulted to empty would render a garbled or cut-short
        // reply (`{}`) as "Everyone on the roster has a login, and no leaver still has one" — exactly the
        // line /leaver step 6 reads as proof that a leaver's login is off. The endpoint sends both arrays on
        // every answer, a refusal included, so a reply without them is one nobody can read.
        if (!gaps || !Array.isArray(gaps.setUp) || !Array.isArray(gaps.leavers)) {
            renderUnknown('Couldn’t check the accounts — the answer couldn’t be read.');
            return;                                   // report NOTHING: unknown is not "nothing to do"
        }
        const { setUp, leavers } = gaps;
        gapsEl.textContent = '';
        if (!setUp.length && !leavers.length) {
            const ok = document.createElement('p');
            ok.className = 'auth-gap-ok';
            const tick = document.createElement('span');
            tick.setAttribute('aria-hidden', 'true');
            tick.textContent = '✓';
            ok.append(tick, ' Everyone on the roster has a login, and no leaver still has one.');
            gapsEl.append(ok);
        } else {
            if (setUp.length) {
                /** @param {(g: any) => boolean} pick */
                const namesWhere = (pick) => setUp.filter(pick).map(/** @param {any} g */ g => g.name);
                const resets = namesWhere(g => RESET_BY_SETUP.has(g.why));
                const pressMends = namesWhere(g => !(g.why in REFUSED_BY_SETUP)).length > 0;
                const refusals = Object.entries(REFUSED_BY_SETUP)
                    .map(([why, remedy]) => ({ names: namesWhere(g => g.why === why), remedy }))
                    .filter(r => r.names.length).map(r => r.remedy(listed(r.names)));
                gapsEl.append(gapLine('auth-gap-line',
                    setUp.length === 1 ? 'member is not set up' : 'members are not set up',
                    setUp.map(/** @param {any} g */ g => `${g.name} (${WHY_TEXT[g.why] || g.why})`),
                    [...(pressMends ? ['Press Set up accounts below.'] : []), ...(resets.length ? [resetWarning(resets)] : []), ...refusals]));
            }
            if (leavers.length) {
                gapsEl.append(gapLine('auth-gap-line auth-gap-line--leaver',
                    leavers.length === 1 ? 'leaver can still sign in' : 'leavers can still sign in',
                    leavers,
                    ['Tick the leavers box below, then press Set up accounts.']));
            }
        }
        gapsEl.hidden = false;
        onAttention?.({ setUp: setUp.length, leavers: leavers.length });
    }

    /** Neither "gaps" nor "clean" — and it must not be mistaken for either, here or on the strip. */
    function renderUnknown(/** @type {string} */ message) {
        onWithdraw?.();   // what an earlier answer reported is unknown again (see the JSDoc above)
        if (!gapsEl) return;
        gapsEl.textContent = '';
        const p = document.createElement('p');
        p.className = 'auth-gap-unknown';
        p.textContent = message;
        // The page's other cards' way back, word and button alike (`card-retry-btn`, operations-reports.js).
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn-action btn-secondary card-retry-btn';
        retryBtn.textContent = '↻ Try again';
        retryBtn.addEventListener('click', () => { retryBtn.disabled = true; loadGaps(); });
        gapsEl.append(p, retryBtn);
        gapsEl.hidden = false;
    }

    sessionReady.then(loadGaps).catch(() => {});   // loadGaps shows its own failures; this only stops an unhandled rejection

    btn.addEventListener('click', async () => {
        /** @type {HTMLButtonElement} */ (btn).disabled    = true;
        btn.textContent = 'Working…';
        resultEl.classList.remove('visible');

        try {
            // sessionReady resolves once operations-app.js confirms the Firebase Auth
            // session. Awaiting it ensures the session is live even if the admin clicks
            // "Set up accounts" before the background sign-in completes.
            await sessionReady;
            // Wait for Firebase Auth to restore its session from IndexedDB before checking currentUser — null
            // until the async restore completes, even when a valid session exists. Shared helper
            // (session.js), in lockstep with ensureFirebaseSession's.
            const currentUser = auth.currentUser || await restoreFirstAuthUser();
            if (!currentUser) {
                const authErr = getFirebaseAuthError();
                const code = authErr ? ` (Firebase error: ${authErr})` : '';
                console.warn(`[authSetup] Firebase Auth session not found${code}`);
                throw new Error(SIGN_IN_UNCONFIRMED);
            }
            // forceRefresh:true fetches a fresh token from Firebase so any recent
            // claim changes are included. The token is short-lived and signed by Firebase.
            // A renewal that fails sent NOTHING, so it says so in words, not Firebase's (as a Reset's does —
            // `RESET_NOT_SENT`, account-calls.js); every later call renews through here too.
            const renew = async () => {
                try { return await currentUser.getIdTokenResult(/* forceRefresh */ true); }
                catch (err) { throw new Error('This device couldn’t renew your admin sign-in — usually because there is no signal — so nothing was sent. Check the connection.', { cause: err }); }
            };
            const tokenResult = await renew();
            // The server (setupRosterAuth) requires the admin custom claim on the caller's token — there is
            // NO unauthenticated bootstrap path. If the claim is missing (e.g. accounts were rebuilt) this
            // call WILL be rejected (403); the Firebase console CANNOT set a custom claim — only the Admin
            // SDK can, so the procedure is RECOVERY_RUNBOOK.md → "Restoring a lost admin claim". Surface that
            // honestly rather than implying a bootstrap is in progress.
            if (!tokenResult.claims.admin) {
                resultEl.innerHTML = '<p class="auth-result-info"><span aria-hidden="true">⚠️</span> Your account is missing the admin claim, which this setup requires — the server will reject this call. The Firebase console cannot restore it: follow “Restoring a lost admin claim” in RECOVERY_RUNBOOK.md, then sign out and back in.</p>';
                resultEl.classList.add('visible');
                return;   // without this, the fetch below 403s and the catch overwrites this guidance with a raw error
            }

            // Body carries ACTION flags only (the server owns the member/role lists). Every LATER call
            // fetches a FRESH ID token: the orphan dry-run may be CONFIRMED >1h later, past the ID-token
            // lifetime, and a captured token could never recover without a reload. The FIRST call reuses the
            // token minted just above with forceRefresh — a second forced refresh in series buys nothing.
            /** @type {string|null} */
            let justMinted = tokenResult.token;
            const doSetup = (/** @type {Record<string, any>} */ extraBody) => whileRunning(async () => {
                const fresh = justMinted
                    ? { token: justMinted }
                    : await renew();
                justMinted = null;
                // 130s: above the endpoint's own 120s ceiling (fetch-timeout.js). Provisioning walks
                // the whole roster, so this is legitimately the app's slowest call — the bound is
                // here to end an INFINITE wait, not to make it feel quick.
                let r;
                try {
                    r = await fetchWithTimeout(SETUP_AUTH_URL, {
                        method:  'POST',
                        headers: { 'Authorization': `Bearer ${fresh.token}`, 'Content-Type': 'application/json' },
                        body:    JSON.stringify(extraBody),
                    }, 130_000);
                    // Read INSIDE the try: the body shares the deadline, and a body cut off by it is a timeout too.
                    // A gateway's 5xx (no sentence of the endpoint's own) answers for the wait, not the work: the run may have
                    // finished behind it.
                    if (!r.ok) {
                        const e = await r.text();
                        const ours = r.status < 500 || !!endpointSentence(e);
                        throw Object.assign(new Error(ours ? setupFailureLine(r.status, e) : `${RUN_UNKNOWN.gateway} ${RUN_UNKNOWN.next}`),
                            ours ? { answered: true } : { answered: true, unknown: true });
                    }
                    return await r.json();
                } catch (err) {
                    // A WRITE, and a broad one — it creates, disables and re-claims accounts. The abort stopped us
                    // waiting, not the server working, so this must not read as "nothing happened". Re-running is safe
                    // (the endpoint is idempotent), but the admin should look first, so the copy says look. NOT ONLY A
                    // TIMEOUT: a connection that drops after the request has gone ("Failed to fetch", Safari's "Load
                    // failed" — a TypeError) and a 200 whose body cannot be read are the same nobody-knows, never the
                    // browser's words as a failure. Only the server's own answered failure, above, knows it did not
                    // run.
                    if (/** @type {{ answered?: boolean }} */ (err)?.answered) throw err;
                    const lead = isFetchTimeout(err) ? RUN_UNKNOWN.timeout
                        : err instanceof SyntaxError ? RUN_UNKNOWN.unread : RUN_UNKNOWN.dropped;
                    throw Object.assign(new Error(`${lead} ${RUN_UNKNOWN.next}`, { cause: err }), { unknown: true });
                }
            });

            /** The last preview's labels by uid — what a confirm's `confirmSkipped` uids are named by. @type {Map<string, string>} */
            const previewLabels = new Map();

            /**
             * Render a setupRosterAuth response, wiring the dry-run → confirm step for leaver removal.
             * `afterConfirm` APPENDS beneath the first run's report rather than replacing it, keeping the
             * "reset — tell them" names the admin is the only person able to act on. The re-run's "already
             * existed" list is the whole roster again, so it is left out of the appended part.
             * @param {any} data @param {HTMLElement|null} [afterConfirm]  the Confirm that was pressed, which goes —
             *        THAT one, never "the" Confirm by id: a confirm still out when the admin runs Set up accounts again
             *        lands under the newer preview, and removing by id would take the newer preview's Confirm
             */
            const renderResult = (data, afterConfirm = null) => {
                const { created = [], skipped = [], reclaimed = [], disabled = [], failed = [], demoted = [],
                        orphanSweepFailed = false, orphanDryRun = false, orphansToDisable = [], orphanUids = [],
                        confirmSkipped = [], notPreviewed = [] } = data;
                const lines = [];
                if (created.length)  lines.push(`✅ Created (${created.length}): ${created.join(', ')}`);
                if (skipped.length && !afterConfirm) lines.push(`⏭️ Already existed (${skipped.length}): ${skipped.join(', ')}`);
                // An account the server reset to the member's default password and signed out of every
                // session: one it never stamped, taken back from whoever registered it, or a DISABLED one it
                // re-enabled — a returning leaver, from whom nothing was taken back. So the line says what
                // happened to the account, true of both, never "taken back". The admin is the only person who
                // can tell the member, so the names are the point of the line.
                if (reclaimed.length) lines.push(`🔁 Reset to the default password and signed out (${reclaimed.length}): ${reclaimed.join(', ')} — tell them their password is their surname`);
                // A tier taken away (off the admin or manager list) is signed out of every
                // device at once, so its old access stops now rather than when the sign-in renews. Their
                // password is untouched, so they sign back in as usual — said, because a member signed out
                // unasked will ask why.
                if (demoted.length)  lines.push(`🔒 Access reduced and signed out of every device (${demoted.length}): ${demoted.join(', ')} — they sign back in with the password they already use`);
                if (disabled.length) lines.push(`🚫 Disabled leavers (${disabled.length}): ${disabled.join(', ')}`);
                // A confirm disables only what the preview named AND is still a leaver
                // (`sweepAgainstPreview`, functions/account-lifecycle.js). The two it left alone are named.
                // An older server sends neither, and disables every leaver it finds.
                if (confirmSkipped.length) {
                    const named = confirmSkipped.map(/** @param {string} uid */ uid => previewLabels.get(uid) || uid);
                    lines.push(`⏭️ Not disabled — no longer found as a leaver since the preview (${named.length}): ${named.join(', ')}`);
                }
                if (notPreviewed.length) lines.push(`⚠️ Not disabled — not in the preview you confirmed (${notPreviewed.length}): ${notPreviewed.join(', ')} — press Set up accounts again with the leavers box ticked to preview them.`);
                lines.push(...leaverPushLines(data));
                if (failed.length)   lines.push(`❌ Failed (${failed.length}): ${failed.join(', ')}`);
                // Leaver-sweep failure is a FLAG on an otherwise-200 response — surface it.
                if (orphanSweepFailed) lines.push('⚠️ The leaver check failed — leavers were not disabled. Run Set up accounts again.');
                if (!lines.length && !orphanDryRun) lines.push('Nothing to do — all accounts already up to date.');

                const html = lines.map(l => `<p class="auth-result-line">${escapeHtml(l)}</p>`).join('');
                if (afterConfirm) { afterConfirm.remove(); resultEl.insertAdjacentHTML('beforeend', html); }
                else resultEl.innerHTML = html;

                // Dry-run: the server previewed which accounts WOULD be disabled — require an
                // explicit confirm before any account is disabled (no accidental leaver sweeps).
                if (orphanDryRun) {
                    // The uids the confirm sends back, so it disables what is listed here and nothing else. Sent
                    // ALWAYS: a server older than them ignores the field and disables as before, and a preview
                    // from that server confirmed by a newer one sends none — so it disables nobody and says
                    // to preview again, rather than every leaver it finds. Misaligned is treated as none.
                    const aligned = Array.isArray(orphanUids) && orphanUids.length === orphansToDisable.length;
                    previewLabels.clear();
                    if (aligned) orphanUids.forEach(/** @param {any} uid @param {number} i */ (uid, i) => {
                        if (typeof uid === 'string' && uid) previewLabels.set(uid, orphansToDisable[i]);
                    });
                    const previewedUids = [...previewLabels.keys()];
                    if (orphansToDisable.length) {
                        const n = orphansToDisable.length;
                        resultEl.insertAdjacentHTML('beforeend',
                            `<p class="auth-result-line">🔍 <strong>${n}</strong> account${n !== 1 ? 's' : ''} would be disabled as leaver${n !== 1 ? 's' : ''}: ${escapeHtml(orphansToDisable.join(', '))}</p>`);
                        // Built, not written as HTML and then looked up by id: the handler holds THIS button, so no
                        // lookup can reach another preview's.
                        const confirmBtn = document.createElement('button');
                        confirmBtn.type = 'button';
                        confirmBtn.className = 'btn-action';
                        const confirmLabel = `Confirm — disable ${n} leaver${n !== 1 ? 's' : ''}`;
                        confirmBtn.textContent = confirmLabel;
                        resultEl.append(confirmBtn);
                        confirmBtn.addEventListener('click', async () => {
                            confirmBtn.disabled = true;
                            confirmBtn.textContent = 'Disabling…';
                            try {
                                renderResult(await doSetup({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: previewedUids }), confirmBtn);
                                // The confirm provisions too — the server walks the roster on EVERY call, before the
                                // sweep — so it can reset somebody, and Account status must read again as after the
                                // first run, or their row goes on saying "Own".
                                onRun?.();
                                loadGaps().catch(() => {});   // the leavers line above should now clear (loadGaps shows its own failures)
                            } catch (e) {
                                // Re-enable so a transient/expired-token failure (the dry-run may be
                                // confirmed >1h later) is retryable — never strand the button on
                                // "Disabling…". Pressing it again is offered only when nothing ran: after a run
                                // nobody knows the end of, the line's own next step is to look first, and a
                                // second instruction to press at once would contradict it.
                                const again = /** @type {{ unknown?: boolean }} */ (e)?.unknown ? '' : ' Press Confirm to try again.';
                                resultEl.insertAdjacentHTML('beforeend', `<p class="auth-result-error">❌ ${escapeHtml(sentenceOf(e))}${again}</p>`);
                                confirmBtn.disabled = false;
                                confirmBtn.textContent = confirmLabel;
                            }
                        });
                    } else if (!orphanSweepFailed) {
                        // Not after a FAILED check: "none" is not known then, and the two lines side
                        // by side would contradict each other.
                        resultEl.insertAdjacentHTML('beforeend', '<p class="auth-result-line">✓ No leaver accounts to disable.</p>');
                    }
                }
                resultEl.classList.add('visible');
            };

            // First call: provision + (if the checkbox is set) a DRY-RUN leaver preview.
            renderResult(await doSetup({ removeOrphans: /** @type {HTMLInputElement} */ (orphansCb).checked }));
            onRun?.();   // Account status reads its rows again: a reset member's no longer reads "Own"
            // Re-audit, so the block above states what is true AFTER the run rather than what was
            // true when the page loaded. Best-effort: the run itself already reported what it did.
            loadGaps().catch(() => {});   // loadGaps shows its own failures; this only stops an unhandled rejection
        } catch (err) {
            resultEl.innerHTML = `<p class="auth-result-error">❌ ${escapeHtml(sentenceOf(err))}</p>`;
            resultEl.classList.add('visible');
            console.error('[authSetup]', err);
        } finally {
            /** @type {HTMLButtonElement} */ (btn).disabled    = false;
            btn.textContent = 'Set up accounts';
        }
    });

    return { refresh: () => loadGaps().catch(() => {}) };   // loadGaps shows its own failures; this only stops an unhandled rejection
}
