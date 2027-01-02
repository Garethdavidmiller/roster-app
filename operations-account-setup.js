// @ts-check
/**
 * operations-account-setup.js — the Staff Login Accounts card on operations.html (an admin-only page, which guards
 * itself): it calls setupRosterAuth to create and disable Firebase Auth accounts, and states what is wrong now.
 *
 * Does NOT own: the login flow (login-overlay.js, session.js), Firestore auth rules (firestore.rules), or how a
 * credential is derived (auth-identity.js).
 *
 * The request carries a Firebase ID token with the admin claim, never a hardcoded secret.
 */

import { CONFIG } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { auth, getAccountSetupGaps } from './firebase-client.js';
import { sessionReady, getFirebaseAuthError, restoreFirstAuthUser } from './session.js';
import { fetchWithTimeout, isFetchTimeout, serverError } from './fetch-timeout.js';
import { endpointSentence, answeredLine } from './operations-reset.js';
import { functionUrl } from './function-url.js';
import { reportWork } from './unsaved-work.js';
import { asksReload, offerReload, setStatus, andList } from './status-text.js';
import { focusStillWith } from './two-tap.js';

const SETUP_AUTH_URL = functionUrl('setupRosterAuth');

/** No Firebase user even after the restore: the sign-in is the cause, never the connection. */
const SIGN_IN_UNCONFIRMED = 'Your admin sign-in couldn’t be confirmed on this device. Sign out, sign back in, then try again.';
/** What `loadGaps` throws when there is nobody to ask as; the endpoint is not called. */
const NO_ADMIN_HERE = new Error('No Firebase user on this device');

/**
 * Why the AUDIT could not answer, naming the cause — never "check your connection" for a 403 or a 500. A refusal
 * gives the server's reason, a 5xx its own sentence or status; only a request with no answer at all points at the
 * connection.
 * @param {{ message?: string }|null|undefined} err what `getAccountSetupGaps` (account-calls.js) threw
 *   @returns {string}
 */
function gapsFailureLine(err) {
    if (err === NO_ADMIN_HERE) return 'Couldn’t check the accounts — your admin sign-in couldn’t be confirmed on this device. Sign out, sign back in, then try again.';
    const answered = answeredLine(err);
    return answered ? `Couldn’t check the accounts: ${answered}` : 'Couldn’t check the accounts — check your connection.';
}

/** An error's message as one sentence, so a next step can follow it. @param {unknown} err */
const sentenceOf = (err) => `${String(/** @type {{ message?: unknown }|null} */ (err)?.message ?? err).trim().replace(/[.\s]+$/, '')}.`;

/**
 * Leavers' notifications: devices of leavers disabled on an EARLIER run that were switched off (their phones had
 * saved their records again), and any that could not be.
 * @param {{ disabledLeaverPushRemoved?: number, leaverPushFailed?: number }} data
 * @returns {string[]}
 */
function leaverPushLines({ disabledLeaverPushRemoved: n = 0, leaverPushFailed = 0 }) {
    const lines = n > 0 ? [`🔕 Notifications switched off on ${n} device${n !== 1 ? 's' : ''} of leavers disabled earlier`] : [];
    if (leaverPushFailed > 0) lines.push('⚠ A leaver’s notifications couldn’t be switched off. Run Set up accounts again with the leavers box ticked.');
    return lines;
}

/**
 * What a run did, a line for each kind of account it touched.
 * @param {Record<string, any>} data  setupRosterAuth's answer @param {boolean} appended  this goes beneath an earlier run's report
 * @param {Map<string, string>} previewLabels  the last preview's labels by uid — what `confirmSkipped`'s uids are named by
 * @returns {string[]}
 */
function runLines(data, appended, previewLabels) {
    const { created = [], skipped = [], reclaimed = [], disabled = [], failed = [], demoted = [],
            confirmSkipped = [], notPreviewed = [] } = data;
    /** @type {[string[], string, string?][]}  the names, the line's opening, and what follows them */
    const named = [
        [created, '✓ Created'],
        // A re-run's "already existed" list is the whole roster again, so an appended part leaves it out.
        [appended ? [] : skipped, '⏭️ Already existed'],
        // Reset to the default password and signed out everywhere: an account the server never stamped, or a
        // returning leaver's DISABLED one re-enabled. Never "taken back", which is untrue of the second. The admin is
        // the only person who can tell the member, so the names are the point.
        [reclaimed, '🔁 Reset to the default password and signed out', ' — tell them their password is their surname'],
        // A tier taken away signs the member out of every device at once, so the old access stops now. Their password
        // is untouched — said, because a member signed out unasked will ask why.
        [demoted, '🔒 Access reduced and signed out of every device', ' — they sign back in with the password they already use'],
        [disabled, '🚫 Disabled leavers'],
        // A confirm disables only what the preview named AND is still a leaver (`sweepAgainstPreview`,
        // functions/account-lifecycle.js). The two it left alone are named. An older server sends neither.
        [confirmSkipped.map(/** @param {string} uid */ uid => previewLabels.get(uid) || uid),
            '⏭️ Not disabled — no longer found as a leaver since the preview'],
        [notPreviewed, '⚠ Not disabled — not in the preview you confirmed',
            ' — select Set up accounts again with the leavers box ticked to preview them.'],
    ];
    const lines = named.filter(([names]) => names.length)
        .map(([names, opening, after = '']) => `${opening} (${names.length}): ${names.join(', ')}${after}`);
    lines.push(...leaverPushLines(data));
    if (failed.length) lines.push(`❌ Failed (${failed.length}): ${failed.join(', ')}`);
    // A FLAG on an otherwise-200 response — surface it.
    if (data.orphanSweepFailed) lines.push('⚠ The leaver check failed — leavers were not disabled. Run Set up accounts again.');
    if (!lines.length && !data.orphanDryRun) lines.push('Nothing to do — all accounts already up to date.');
    return lines;
}

/** What a result line's opening mark means, for its colour (Satin §3.4). The other lines say what happened, and stay plain.
 *  @type {Record<string, string>} */
const LINE_TONES = { '✓': 'done', '⚠': 'todo', '❌': 'failed' };

/** One line of the result, in the colour of what it says. @param {string} text */
const resultLine = (text) => {
    const tone = LINE_TONES[text.split(' ')[0]];
    return `<p class="auth-result-line"${tone ? ` data-tone="${tone}"` : ''}>${escapeHtml(text)}</p>`;
};

/**
 * A preview's leavers by uid. The confirm sends the uids back, so it disables what is listed here and nothing else.
 * Sent ALWAYS: a server older than them ignores the field, and a preview with none, confirmed by a newer server,
 * disables nobody and says to preview again. Misaligned is treated as none.
 * @param {unknown} uids @param {string[]} labels @returns {Map<string, string>}
 */
function labelsByUid(uids, labels) {
    /** @type {Map<string, string>} */
    const byUid = new Map();
    if (Array.isArray(uids) && uids.length === labels.length) uids.forEach((uid, i) => {
        if (typeof uid === 'string' && uid) byUid.set(uid, labels[i]);
    });
    return byUid;
}

/** Runs waiting for their answer. The report is on this card and nowhere else, so an update's reload waits for it. */
let _running = 0;
/** @template T @param {() => Promise<T>} job @returns {Promise<T>} */
async function whileRunning(job) {
    _running++;
    try { return await job(); } finally { _running--; }
}

/** When no answer it can read came back, the run may have happened (owner decision). */
const RUN_UNKNOWN = Object.freeze({
    timeout: 'Timed out waiting for the server — account setup may still be running.',
    dropped: 'The connection dropped — account setup may still have run.',
    gateway: 'The server didn’t say whether it finished — account setup may still have run.',
    unread: 'The server’s answer couldn’t be read — account setup may still have run.',
    next: asksReload('Reload the page and read the check at the top of this card before you run it again.'),
});

/**
 * Wire the card. Call once, after authentication resolves.
 * @param {{ onAttention?: (counts: { setUp: number, leavers: number }) => void,
 *           onWithdraw?: () => void, onRun?: () => void, onAccounts?: (setUp: Array<{ name: string, why: string }>|null) => void }} cfg
 *        `onAttention` is called ONLY when the audit actually answered: an unreported item is UNKNOWN to the strip,
 *        which must not read as "nothing to do".
 *        `onWithdraw` is called whenever a check could NOT answer, so what an earlier one reported goes back to
 *        unknown, or the strip keeps "Leavers still active 2" beside a card saying it could not tell.
 *        `onRun` is called after a run the server answered: it can take an account back to the surname default, so
 *        the page must read Account status again.
 *        `onAccounts` is given who is not properly set up each time the check answers, and null when it cannot: what a password
 *        request tells the admin to do is taken from it.
 * @returns {{ refresh: () => Promise<void> }} `refresh` asks the audit again, for a deep link to an open page and a
 *   return to the tab; a no-op where the card is not wired
 */
export function initAuthSetup({ onAttention, onWithdraw, onRun, onAccounts } = {}) {
    reportWork('account setup', () => (_running ? 'server' : null));
    const unwired = { refresh: async () => {} };

    const card      = document.getElementById('authSetupCard');
    const btn       = document.getElementById('authSetupBtn');
    const orphansCb = document.getElementById('authSetupOrphans');
    const resultEl  = document.getElementById('authSetupResult');
    const gapsEl    = document.getElementById('authSetupGaps');
    if (!card || !btn || !orphansCb || !resultEl) return unwired;


    // The member and role lists are SERVER-OWNED (roster-members.json); the client only asks.

    /**
     * A disabled button lets go of the keyboard, and a removed one takes it: so a press inside a box that will hold the
     * answer hands the focus to the box first.
     * @param {HTMLElement} box @param {HTMLElement} pressed
     */
    const holdFocus = (box, pressed) => {
        if (document.activeElement !== pressed) return;
        box.tabIndex = -1;
        box.focus({ preventScroll: true });
    };
    /** While a run is out the card starts no other: a second would clear the first one's report as it landed. @param {boolean} on */
    const holdCard = (on) => { /** @type {HTMLButtonElement} */ (btn).disabled = on; /** @type {HTMLInputElement} */ (orphansCb).disabled = on; };

    // ── What is actually wrong right now ──
    // A skipped run of Set up accounts leaves no trace: a member looks correct everywhere until they try to sign in,
    // a new manager without the claim fails on every write for somebody else, and a missed leaver keeps a working
    // login. So this block says it on load.
    //
    // It is a READ, and deliberately NOT a repair: an audit that quietly fixed what it found would hide the gap
    // again.
    //
    // Three states, three DIFFERENT sentences, none collapsed into another: gaps found · none found · could not tell.
    // The last is why the response has `refused`: an empty account list means the audit could not see the roster, not
    // that it is clean.
    //
    // TWO OF THE FOUR REASONS ARE MENDED BY A RESET, AND THE ADMIN IS TOLD BEFORE PRESSING: Set up accounts takes
    // back an account with NO permissions at all ('unstamped', registered from outside the app) and re-enables a
    // DISABLED one, each on the surname default with every device signed out (functions/auth-endpoints.js,
    // `mustReclaim`). A wrong tier ('claims') only has its permissions corrected. An older server sent 'claims' for
    // 'unstamped' too.
    //
    // AND ONE IT REFUSES: an account whose permissions name another member ('other-member'). The press is offered
    // only when some gap on the line is one it mends.
    const WHY_TEXT = /** @type {Record<string, string>} */ ({
        'no-account':    'no account',
        'claims':        'wrong permissions',
        'unstamped':     'no permissions',
        'disabled':      'account disabled',
        'other-member':  'the login belongs to somebody else',
    });
    /** Mended by a reset to the surname default and a sign-out. */
    const RESET_BY_SETUP = new Set(['unstamped', 'disabled']);
    /** REFUSED by Set up accounts, each with the server's own remedy (functions/auth-endpoints.js). */
    const REFUSED_BY_SETUP = /** @type {Record<string, (names: string) => string>} */ ({
        'other-member':  (names) => `${names}: the login at that address belongs to somebody else, so Set up accounts leaves it alone. Tell whoever looks after the app’s code to check it in the Firebase console.`,
    });

    /** @param {string[]} names */
    const resetWarning = (names) => (names.length === 1
        ? `It will reset ${names[0]}’s password to their surname and sign them out — tell them afterwards.`
        : `It will reset the passwords of ${andList(names)} to their surnames and sign them out — tell them afterwards.`);

    /** One line: a count, the names behind it, and each remedy on a line of its own. `cls` is the whole class list. */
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

    // ── ONLY THE ANSWER ASKED LAST MAY DRAW ──
    // The audit is asked again after a run, a Retry, a deep link or a return to the tab, so two can be out at once.
    // An earlier answer landing last would paint the roster as it was before the run.
    let asked = 0;

    async function loadGaps() {
        if (!gapsEl) return;
        const mine = ++asked;
        gapsEl.setAttribute('aria-busy', 'true');
        /** @type {any} */ let gaps;
        try {
            // auth.currentUser can still be null for a moment while Firebase restores it from IndexedDB, and the
            // first load would report "couldn't check" on a healthy device.
            if (!auth.currentUser && !(await restoreFirstAuthUser())) throw NO_ADMIN_HERE;
            gaps = await getAccountSetupGaps();
        } catch (err) {
            if (mine !== asked) return;               // a later check is on its way
            console.warn('[authSetup] account check failed', err);
            gapsEl.removeAttribute('aria-busy');
            renderUnknown(gapsFailureLine(/** @type {{ message?: string }|null|undefined} */ (err)));
            return;                                   // report NOTHING: unknown is not "nothing to do"
        }
        if (mine !== asked) return;
        gapsEl.removeAttribute('aria-busy');
        if (gaps && gaps.refused) {
            // The server saw no accounts at all and declined to name the whole roster as missing.
            renderUnknown('Couldn’t check the accounts — the account list didn’t load.');
            return;
        }
        // BOTH LISTS, OR NO ANSWER. A missing list defaulted to empty would draw a cut-short reply as "Everyone on
        // the roster has a login, and no leaver still has one" — the line /leaver reads as proof that a leaver's
        // login is off. The endpoint always sends both arrays.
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
                    .filter(r => r.names.length).map(r => r.remedy(andList(r.names)));
                gapsEl.append(gapLine('auth-gap-line',
                    setUp.length === 1 ? 'member is not set up' : 'members are not set up',
                    setUp.map(/** @param {any} g */ g => `${g.name} (${WHY_TEXT[g.why] || g.why})`),
                    [...(pressMends ? ['Select Set up accounts below.'] : []), ...(resets.length ? [resetWarning(resets)] : []), ...refusals]));
            }
            if (leavers.length) {
                gapsEl.append(gapLine('auth-gap-line auth-gap-line--leaver',
                    leavers.length === 1 ? 'leaver can still sign in' : 'leavers can still sign in',
                    leavers,
                    ['Tick the leavers box below and select Set up accounts. It names who would be switched off: check the names, then select Confirm.']));
            }
        }
        gapsEl.hidden = false;
        onAttention?.({ setUp: setUp.length, leavers: leavers.length });
        onAccounts?.(setUp);
    }

    /** Neither "gaps" nor "clean", and must not be mistaken for either, here or on the strip. */
    function renderUnknown(/** @type {string} */ message) {
        onWithdraw?.();
        onAccounts?.(null);
        if (!gapsEl) return;
        gapsEl.textContent = '';
        const p = document.createElement('p');
        p.className = 'auth-gap-unknown';
        p.textContent = message;
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn-action btn-secondary card-retry-btn';
        retryBtn.textContent = 'Try again';
        retryBtn.addEventListener('click', () => { holdFocus(gapsEl, retryBtn); retryBtn.disabled = true; loadGaps(); });
        gapsEl.append(p, retryBtn);
        gapsEl.hidden = false;
    }

    sessionReady.then(loadGaps).catch(() => {});   // loadGaps shows its own failures

    btn.addEventListener('click', async () => {
        const hadFocus = document.activeElement === btn;
        holdCard(true);
        btn.textContent = 'Working…';
        resultEl.textContent = '';   // the box itself stays, so the answer is heard (operations-accounts.css)

        try {
            // An admin may press before the background sign-in completes.
            await sessionReady;
            // Wait for Firebase Auth to restore its session: currentUser is null until then, even when a valid one
            // exists.
            const currentUser = auth.currentUser || await restoreFirstAuthUser();
            if (!currentUser) {
                const authErr = getFirebaseAuthError();
                const code = authErr ? ` (Firebase error: ${authErr})` : '';
                console.warn(`[authSetup] Firebase Auth session not found${code}`);
                throw new Error(SIGN_IN_UNCONFIRMED);
            }
            // forceRefresh picks up a recent claim change. A renewal that fails sent NOTHING, and says so in our
            // words, not Firebase's (as `RESET_NOT_SENT`, account-calls.js).
            const renew = async () => {
                try { return await currentUser.getIdTokenResult(/* forceRefresh */ true); }
                catch (err) { throw new Error('This device couldn’t renew your admin sign-in — usually because there is no signal — so nothing was sent. Check the connection.', { cause: err }); }
            };
            const tokenResult = await renew();
            // There is NO unauthenticated bootstrap path: without the claim this call is refused (403), and the
            // Firebase console CANNOT set one — RECOVERY_RUNBOOK.md → "Restoring a lost admin claim". Say so plainly.
            if (!tokenResult.claims.admin) {
                resultEl.innerHTML = `<p class="auth-result-line" data-tone="todo"><span aria-hidden="true">⚠</span> Your sign-in on this device doesn’t have admin access, so nothing was sent. Sign out, sign back in and try again. If it still says this, tell ${CONFIG.MASTER_ADMIN}: the way back is “Restoring a lost admin claim” in RECOVERY_RUNBOOK.md.</p>`;
                return;   // or the fetch below 403s and the catch overwrites this guidance
            }

            // The body carries ACTION flags only. Every LATER call fetches a FRESH ID token: the dry run may be
            // CONFIRMED over an hour later, past the token's lifetime. The FIRST reuses the token just minted.
            /** @type {string|null} */
            let justMinted = tokenResult.token;
            const doSetup = (/** @type {Record<string, any>} */ extraBody) => whileRunning(async () => {
                const fresh = justMinted
                    ? { token: justMinted }
                    : await renew();
                justMinted = null;
                // 130s: above the endpoint's own 120s ceiling (fetch-timeout.js). It walks the whole roster, the
                // app's slowest call.
                let r;
                try {
                    r = await fetchWithTimeout(SETUP_AUTH_URL, {
                        method:  'POST',
                        headers: { 'Authorization': `Bearer ${fresh.token}`, 'Content-Type': 'application/json' },
                        body:    JSON.stringify(extraBody),
                    }, 130_000);
                    // Read INSIDE the try: a body cut off by the deadline is a timeout too. A gateway's 5xx (no
                    // sentence of the endpoint's own) answers for the wait, not the work: the run may have finished
                    // behind it.
                    if (!r.ok) {
                        const e = await r.text();
                        const ours = r.status < 500 || !!endpointSentence(e);
                        throw Object.assign(new Error(ours ? `Couldn’t set up the accounts: ${answeredLine(serverError(r.status, e))}` : `${RUN_UNKNOWN.gateway} ${RUN_UNKNOWN.next}`),
                            ours ? { answered: true } : { answered: true, unknown: true });
                    }
                    return await r.json();
                } catch (err) {
                    // A broad WRITE, and an abort stops us waiting, not the server working, so this must not read as
                    // "nothing happened": the copy says to look first. A dropped connection (a TypeError) and a 200
                    // whose body cannot be read are the same nobody-knows. Only the server's own answered failure,
                    // above, knows it did not run.
                    if (/** @type {{ answered?: boolean }} */ (err)?.answered) throw err;
                    const lead = isFetchTimeout(err) ? RUN_UNKNOWN.timeout
                        : err instanceof SyntaxError ? RUN_UNKNOWN.unread : RUN_UNKNOWN.dropped;
                    throw Object.assign(new Error(`${lead} ${RUN_UNKNOWN.next}`, { cause: err }), { unknown: true });
                }
            });

            /** The last preview's labels by uid. @type {Map<string, string>} */
            let previewLabels = new Map();

            /**
             * The dry run's second step: only an explicit confirm disables anybody.
             * @param {string[]} leavers  their labels, as previewed
             */
            const offerConfirm = (leavers) => {
                const n = leavers.length;
                const previewedUids = [...previewLabels.keys()];
                resultEl.insertAdjacentHTML('beforeend',
                    `<p class="auth-result-line">🔍 <strong>${n}</strong> account${n !== 1 ? 's' : ''} would be disabled as leaver${n !== 1 ? 's' : ''}: ${escapeHtml(leavers.join(', '))}</p>`);
                // Built rather than looked up by id, so the handler can never reach another preview's button.
                const confirmBtn = document.createElement('button');
                confirmBtn.type = 'button';
                confirmBtn.className = 'btn-action btn-secondary btn-destroys';
                const confirmLabel = `Confirm — disable ${n} leaver${n !== 1 ? 's' : ''}`;
                confirmBtn.textContent = confirmLabel;
                resultEl.append(confirmBtn);
                /** @type {HTMLElement|null} */ let lastFailure = null;
                confirmBtn.addEventListener('click', async () => {
                    holdFocus(resultEl, confirmBtn);
                    holdCard(true);
                    confirmBtn.disabled = true;
                    confirmBtn.textContent = 'Disabling…';
                    lastFailure?.remove();
                    try {
                        renderResult(await doSetup({ removeOrphans: true, confirmOrphanRemoval: true, confirmUids: previewedUids }), confirmBtn);
                        // The confirm provisions too, before the sweep, so it can reset somebody: Account status must
                        // read again.
                        onRun?.();
                        loadGaps().catch(() => {});   // the leavers line above should now clear
                    } catch (e) {
                        // Re-enable, so a transient or expired-token failure can be retried. "Press again" is offered
                        // only when nothing ran: after a run nobody knows the end of, the line's own next step is to
                        // look first.
                        const again = /** @type {{ unknown?: boolean }} */ (e)?.unknown ? '' : ' Select Confirm to try again.';
                        lastFailure = Object.assign(document.createElement('p'), { className: 'auth-result-error' });
                        setStatus(lastFailure, `⚠ ${sentenceOf(e)}${again}`);
                        offerReload(lastFailure);
                        resultEl.append(lastFailure);
                        confirmBtn.disabled = false;
                        confirmBtn.textContent = confirmLabel;
                        if (document.activeElement === resultEl) confirmBtn.focus({ preventScroll: true });
                    } finally {
                        holdCard(false);
                    }
                });
            };

            /**
             * Render a setupRosterAuth response, wiring the dry-run → confirm step. `afterConfirm` APPENDS beneath
             * the first run's report, keeping the "reset — tell them" names only the admin can act on.
             * @param {any} data @param {HTMLElement|null} [afterConfirm] the Confirm that was pressed, which goes —
             *   THAT one, never "the" Confirm by id, which could be a newer preview's
             */
            const renderResult = (data, afterConfirm = null) => {
                const { orphanSweepFailed = false, orphanDryRun = false, orphansToDisable = [], orphanUids = [] } = data;
                const lines = runLines(data, !!afterConfirm, previewLabels);
                const html = lines.map(resultLine).join('');
                if (afterConfirm) { afterConfirm.remove(); resultEl.insertAdjacentHTML('beforeend', html); }
                else resultEl.innerHTML = html;

                if (orphanDryRun) {
                    previewLabels = labelsByUid(orphanUids, orphansToDisable);
                    if (orphansToDisable.length) {
                        offerConfirm(orphansToDisable);
                    } else if (!orphanSweepFailed) {
                        // Not after a FAILED check: "none" is not known then.
                        resultEl.insertAdjacentHTML('beforeend', resultLine('✓ No leaver accounts to disable.'));
                    }
                }
            };

            // The leavers box makes this a DRY-RUN preview.
            renderResult(await doSetup({ removeOrphans: /** @type {HTMLInputElement} */ (orphansCb).checked }));
            onRun?.();   // a reset member's row no longer reads "Own"
            // Re-audit, so the block above states what is true AFTER the run.
            loadGaps().catch(() => {});
        } catch (err) {
            resultEl.innerHTML = `<p class="auth-result-error"><span aria-hidden="true">⚠</span> ${escapeHtml(sentenceOf(err))}</p>`;
            offerReload(resultEl.lastElementChild);
            console.error('[authSetup]', err);
        } finally {
            holdCard(false);
            btn.textContent = 'Set up accounts';
            if (hadFocus && focusStillWith(btn)) btn.focus({ preventScroll: true });
        }
    });

    return { refresh: () => loadGaps().catch(() => {}) };
}
