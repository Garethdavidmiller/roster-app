// @ts-check
/**
 * operations-reset.js — what Operations → Account status → Reset ASKS, and every sentence it says about the
 * answer.
 *
 * Not the Password Reset Requests card (the queue members file from the sign-in screen): this is the
 * break-glass Reset on each member's row, which puts their password back to the surname default through the
 * `resetMemberPassword` endpoint (functions/auth-endpoints.js). The Account status card (operations-accounts.js) owns the
 * row's button, the request and the re-read after a reset; this owns the words, and is pure — it imports only
 * fetch-timeout.js and one constant of account-calls.js — so a reader can check every outcome without a page.
 * The outcomes are driven on the real page by e2e/operations.spec.js.
 *
 * ── THE LOST PHONE ──────────────────────────────────────────────────────────────────────────────────────────────────
 *
 * A reset tells the member on their own devices — "🔑 Password reset — set a new one" (notifications.md). For
 * a lost or stolen phone that notice lands on the lock screen of the very phone, while the sign-in card's
 * hint says the default password is the surname; and the phone goes on receiving the member's notices. So the
 * dialog asks, with a box that starts UNTICKED (`LOST_PHONE`), and a ticked box asks the server for
 * `lostDevice: true`: no notice, and every push record the member owns deleted. The answer says
 * `lostDevice: true` when that ran, with `pushReleased` or `pushReleaseFailed`. An answer WITHOUT it after
 * the box was ticked came from a server that does not know the step yet — minutes, while a deploy lands: the
 * reset happened, the lost-phone step did not, and the admin is told to reset again with the box ticked. No
 * notice sent means the member was not told, so the admin always is.
 *
 * ── A REPORT BUILT FROM WHAT HAPPENED ─────────────────────────────────────────────────────────────────────
 *
 * The endpoint reports each stage on its own, because the password change is the irreversible one: once it
 * lands the account IS on the surname default, whatever else failed, and telling the admin otherwise invites
 * them to reset again or to tell the member their old password still works. So every message is assembled
 * from the stages the answer reports, never asserted: a sign-out that failed, an account taken back from
 * outside the app, a member no notice reached (`notified` is what HAPPENED, so a member with no notifications
 * lands there too). A failed sign-out still ends the member's sign-ins when they next renew, within the hour,
 * so the line says that and offers the reset that ends them now — and does not hide that the member was not
 * told.
 *
 * ── WHAT A FAILURE MAY CLAIM ───────────────────────────────────────────────────────────────────────────────────────
 *
 *  - A TIMEOUT IS NOT A FAILURE, and fetch-timeout.js's header names this endpoint: the abort stopped the waiting, not
 *    the server. The reset may have landed a second later, so nothing may say it failed, and the button may not offer
 *    Retry — it would describe an outcome nobody knows.
 *  - A REFUSAL (4xx) comes before anything changes, names its reason, and offers no Retry: retrying cannot change it.
 *  - A 503 is the server saying, before it changed anything, that it could not record the reset (no stamp, no reset —
 *    functions-core-2), and its sentence says nothing changed. A 500 carries a sentence too: that it is not known
 *    whether the password changed, or that nothing did. Each is shown as written, under a title that claims neither,
 *    beside Retry.
 *  - A body that is MARKUP — an HTML error page from in front of the function — is never shown as a reason.
 *  - A failure BEFORE ANYTHING WAS SENT — the admin's own sign-in could not be renewed (`RESET_NOT_SENT`) — is the one
 *    that knows nothing changed, so it says so beside Retry, never a bare Retry with no reason.
 *  - EVERY OTHER FAILURE IS AN ANSWER NOBODY HAS (owner, 16 Dec 2026): a connection that dropped ("Failed to fetch",
 *    Safari's "Load failed"), a 502 or 504 from in front of the function, a 5xx with no sentence. The request may have
 *    landed, exactly as with the timeout, so it says what the timeout says — it may have gone through — and keeps Retry
 *    beside it, because resetting again is harmless (operations-doc-links.js argues the same rule for its runs). A bare
 *    "Try again" with no words implied nothing had happened, and an admin who did not try again was never told the
 *    member's password might already be the surname.
 *
 * ── A SENTENCE, OR MARKUP ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * `endpointSentence` and `isMarkup` are the page's ONE reading of an error body: the endpoint's own `{ error }`
 * sentence is shown as written, and a body that is markup — an error page from in front of the function — never is.
 * Set up accounts (operations-account-setup.js) and Document links (operations-doc-links.js) read their bodies with
 * them too: three hand-written copies had drifted into two different tests for markup (an audit, 16 Dec 2026).
 */
import { isFetchTimeout, serverRefusal } from './fetch-timeout.js';
import { RESET_NOT_SENT } from './account-calls.js';

/** @typedef {{ title: string, message: string }} ResetNote  a dialog's title and message; the coordinator adds "OK" */

/**
 * The option on the Reset dialog (overlay.js `confirmWithOption`). One line on what ticking it changes, in the order
 * it happens: nothing is sent, notifications stop everywhere, and so the member is told by the admin.
 */
export const LOST_PHONE = Object.freeze({
    label: 'Their phone is lost or stolen',
    hint: 'No reset notice is sent, their notifications stop on every device, and you tell them yourself.',
});

/**
 * The Reset dialog for one member — `confirmWithOption`'s options, the lost-phone box included. The message
 * tracks the FORCED overlay: `CONFIG.FORCE_PASSWORD_SET` is on, so a reset member is made to choose a new
 * password at their next sign-in.
 *
 * WHAT THE SERVER DOES, IN THE ORDER IT DOES IT (`resetMemberPassword`, functions/auth-endpoints.js): the
 * password is written first, so the old one stops working at once; then every device is signed out; then,
 * unless the box is ticked or the account is taken back, a notice goes to the member's own devices. So it
 * never tells the admin to "tell them", which the default path already does — the outcome (`resetOutcome`)
 * says when a notice did not reach them.
 * @param {string} name
 */
export function resetQuestion(name) {
    return {
        title: 'Reset password?',
        message: `Reset ${name}’s password to their surname default and sign them out on every device? Their current password stops working straight away. Unless you tick the box below, a notice goes to their devices, and when they sign in with their surname the app asks them to choose a new password.`,
        confirmLabel: 'Reset password',
        danger: true,
        option: LOST_PHONE,
    };
}

/**
 * Markup, not a sentence: an error page from in front of the function (the header, "A sentence, or markup").
 * @param {string} text @returns {boolean}
 */
export const isMarkup = (text) => /<[a-z!/]/i.test(text);

/**
 * The endpoint's own sentence from an answer it gave, or '' when the body is not one (no JSON, no `error`, markup).
 * @param {string} body @returns {string}
 */
export function endpointSentence(body) {
    let line;
    try { const parsed = JSON.parse(String(body ?? '').trim()); line = typeof parsed?.error === 'string' ? parsed.error.trim() : ''; } catch { line = ''; }
    return line && !isMarkup(line) ? line : '';
}

/** What a reset whose answer nobody has may already have done: the timeout's words, and every other unknown's. */
const MAY_HAVE_LANDED = 'It may still have gone through — their password may already be their surname, and they may already be signed out on every device.';

/**
 * The note for a reset whose outcome is not known (the header, "What a failure may claim").
 * @param {string} name @param {string} lead  what is known of the request @returns {ResetNote}
 */
const unconfirmed = (name, lead) => ({
    title: 'Couldn’t confirm the reset',
    message: `${lead} ${MAY_HAVE_LANDED}\n\nReload this page and check ${name}’s row before resetting again. Resetting again is safe.`,
});

/**
 * What the admin is told when the request THREW, and whether the row's button may offer Retry.
 * @param {string} name
 * @param {any} err  what `resetMemberPassword` (firebase-client.js) threw
 * @returns {{ retry: boolean, note: ResetNote }}  every failure says something: a bare Retry implied nothing had happened
 */
export function resetFailure(name, err) {
    // Nobody is signed in on this page any more (another tab signed out): no signal is not the cause, and
    // Retry would fail the same way, so the admin is told to sign in again.
    if (err?.code === RESET_NOT_SENT && err?.signedOut) {
        return { retry: false, note: {
            title: 'The reset wasn’t sent',
            message: `This page is no longer signed in as the admin, so nothing was sent and ${name}’s password has not changed.\n\nReload the page, sign in again, then reset ${name}’s password.`,
        } };
    }
    if (err?.code === RESET_NOT_SENT) {
        return { retry: true, note: {
            title: 'The reset wasn’t sent',
            message: `This device couldn’t renew your admin sign-in — usually because there is no signal — so nothing was sent and ${name}’s password has not changed.\n\nCheck the connection, then press Try again.`,
        } };
    }
    if (isFetchTimeout(err?.cause)) {
        return { retry: false, note: unconfirmed(name, `The reset for ${name} was sent, but the server didn’t answer in time.`) };
    }
    const refused = serverRefusal(err);
    if (refused) {
        return { retry: false, note: { title: 'The reset was refused', message: isMarkup(refused.reason)
            ? `The server answered ${refused.status} without a reason this page can show. Nothing was reset.` : refused.reason } };
    }
    const answered = /^Server responded (50[03]): ([\s\S]*)$/.exec(String(err?.message ?? ''));
    const line = answered ? endpointSentence(answered[2]) : '';
    if (answered && line) {
        return { retry: true, note: { title: answered[1] === '503' ? 'The reset didn’t go through' : 'The reset ran into a problem', message: line } };
    }
    // Nobody knows: a dropped connection, a 502 or 504 from in front of the function, a 5xx with no sentence. Said as
    // the timeout is, but beside Retry, because resetting again is harmless (the header; owner, 16 Dec 2026).
    return { retry: true, note: unconfirmed(name,
        `The reset for ${name} may have reached the server, but no answer came back that this page can read — the connection may have dropped, or the server ran into a problem.`) };
}

/**
 * What the admin is told after a reset the server ANSWERED, or null when the row's "Reset ✓" says it all: the password
 * is the surname, they were signed out on every device, and the member was told on their own.
 *
 * The title takes the most pressing stage first: a sign-in that may still be live somewhere; then a lost phone that is
 * still being sent notices; then an account that waits on Set up accounts; then a member to tell.
 * @param {string} name
 * @param {any} result  the endpoint's JSON
 * @param {{ lostDevice?: boolean }} [asked]  what the dialog asked for — `lostDevice` when its box was ticked
 * @returns {ResetNote|null}
 */
export function resetOutcome(name, result, { lostDevice: askedLost = false } = {}) {
    const r = result ?? {};
    const revokeFailed = r.revokeFailed === true;
    const takenBack = r.takenBack === true;
    const lost = r.lostDevice === true;
    const lostSkipped = askedLost && !lost;
    const releaseFailed = lost && r.pushReleaseFailed === true;
    // Nobody told them: no notice reached a device. A lost-phone reset sends none by design and says so in its own words.
    const untold = !takenBack && !lost && r.notified === false;
    if (!revokeFailed && !takenBack && !lost && !lostSkipped && !untold) return null;

    const signedOut = !revokeFailed;
    const parts = [`${name}’s password was reset to their surname.`];
    if (revokeFailed) {
        // NOT "other devices": `revokeFailed` is the member's whole sign-out failing, and the admin's device
        // was never one of theirs.
        parts.push('They couldn’t be signed out of their devices straight away. The password change still ends every sign-in when it next renews, within the hour — reset again to sign them out now.');
    } else {
        parts.push(lost ? 'They are signed out on every device, the lost phone included.' : 'They are signed out on every device.');
    }
    if (takenBack) {
        parts.push(`This account had been registered outside the app, so it was taken back: anyone signed in on it was signed out. Run Set up accounts next — until then ${name} cannot use the app on it. Then let them know their password is their surname.`);
    }
    if (lost) {
        parts.push(releaseFailed
            ? 'Their notifications couldn’t be switched off, so the lost phone may still show them. Reset again with the box ticked to switch them off.'
            : 'Their notifications are now off on every device, so the lost phone shows nothing more from this app.');
        parts.push(`No reset notice was sent. Tell ${name} yourself: their password is now their surname${signedOut ? ', they are signed out,' : ''} and the app asks for a new one when they sign in.`);
        // A reset puts the account on the surname, which the sign-in card's hint names, so until the member chooses a new
        // password whoever holds the phone can type it there too. Said, so the admin asks them to sign in promptly.
        parts.push(`Until ${name} chooses a new password, their surname signs in to their account — on the lost phone too — so ask them to sign in on another device and choose one as soon as they can.`);
    }
    if (lostSkipped) {
        parts.push(r.notified === true
            ? 'The lost-phone step didn’t run, so their notifications are still on, and the usual reset notice went to their devices — the lost phone may show it. Reset again with the box ticked.'
            : 'The lost-phone step didn’t run. Reset again with the box ticked.');
    }
    if (untold) {
        // WHAT HAPPENED, NOT WHY. `notified: false` comes back for a member with no notifications on this
        // app, and just as much for a send that failed or that no push service accepted. The admin's errand
        // is the same either way.
        parts.push(`No reset notice reached ${name}’s devices, so they have not been told. Let them know their password is now their surname${signedOut ? ' and they are signed out' : ''}.`);
    }
    parts.push('Resetting again is safe.');
    return {
        title: revokeFailed ? 'Password reset — not signed out yet'
             : lostSkipped  ? 'Password reset — the lost-phone step didn’t run'
             : releaseFailed ? 'Password reset — notifications still on'
             : takenBack    ? 'Account taken back — run Set up accounts'
             :                'Password reset — tell them yourself',
        message: parts.join('\n\n'),
    };
}
