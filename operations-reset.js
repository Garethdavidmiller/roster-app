// @ts-check
/**
 * operations-reset.js — what Operations → Account status → Reset ASKS, and every sentence it says about the answer.
 * Pure. This is the break-glass Reset on each member's row (`resetMemberPassword`, functions/auth-endpoints.js), not
 * the Password Reset Requests card; operations-accounts.js owns the button, the request and the re-read.
 *
 * ── THE LOST PHONE ──
 * A reset tells the member on their own devices (notifications.md). For a lost or stolen phone that notice lands on
 * the lock screen of the very phone, while the sign-in card's hint says the default password is the surname. So the
 * dialog asks, with a box that starts UNTICKED (`LOST_PHONE`) unless the last question about this person was answered
 * with it ticked, and a ticked box sends `lostDevice: true`: no notice, and every push record the member owns deleted. An answer WITHOUT `lostDevice: true` after the box was ticked came
 * from a server too old to know the step: the reset happened, the lost-phone step did not, and the admin is told to
 * reset again. No notice means the member was not told, so the admin always is.
 *
 * ── A REPORT BUILT FROM WHAT HAPPENED ──
 * Once the password change lands the account IS on the surname default, whatever else failed. So every message is
 * assembled from the stages the answer reports, never asserted: a sign-out that failed (the member's sign-ins still
 * end within the hour, and another reset ends them now), an account taken back from outside the app, a member no
 * notice reached (`notified` is what HAPPENED).
 *
 * ── WHAT A FAILURE MAY CLAIM ──
 * - A TIMEOUT IS NOT A FAILURE: the abort stopped the waiting, not the server. Nothing may say it failed, and no
 *   Retry.
 * - A REFUSAL (a 4xx, never a 408) comes before anything changes, names its reason, and offers no Retry: retrying cannot change it.
 * - A 503 says it changed nothing (it could not record the reset; no stamp, no reset); a 500's sentence says it is
 *   not known, or that nothing did. Each is shown as written, under a title that claims neither, beside Retry.
 * - A body that is MARKUP is never shown as a reason.
 * - A failure BEFORE ANYTHING WAS SENT (`RESET_NOT_SENT`) is the one that knows nothing changed, so it says so beside
 *   Retry.
 * - EVERY OTHER FAILURE IS AN ANSWER NOBODY HAS (owner decision): a dropped connection, a 408, 502 or 504 from in front
 *   of the function, a 5xx with no sentence. It says what the timeout says — it may have gone through — but keeps Retry,
 *   because resetting again is harmless. A bare "Try again" would imply nothing had happened.
 *
 * ── A SENTENCE, OR MARKUP ──
 * `endpointSentence` and `isMarkup` are the page's ONE reading of an error body, and `answeredLine` its one sentence of
 * why, for Set up accounts and Document links too: the endpoint's own `{ error }` sentence is shown as written, an error
 * page from in front of the function never is, nor is "Forbidden — admin claim required".
 */
import { isFetchTimeout, serverRefusal, serverAnswer } from './fetch-timeout.js';
import { RESET_NOT_SENT } from './account-calls.js';

/** @typedef {{ title: string, message: string }} ResetNote  a dialog's title and message; the coordinator adds "OK" */

/**
 * The option on the Reset dialog (overlay.js `confirmWithOption`): what ticking it changes, in the order it happens.
 */
export const LOST_PHONE = Object.freeze({
    label: 'Their phone is lost or stolen',
    hint: 'No reset notice is sent, their notifications stop on every device, and you tell them yourself.',
});

/**
 * The Reset dialog for one member. It says what the server does, in order: the old password stops working at once,
 * every device is signed out, and then, unless the box is ticked or the account is taken back, a notice goes to the
 * member's own devices. So it never tells the admin to "tell them"; `resetOutcome` says when a notice did not arrive.
 * The message tracks `CONFIG.FORCE_PASSWORD_SET`: a reset member is made to choose a new password at their next
 * sign-in.
 * @param {string} name @param {boolean} [lostDevice]  the box starts ticked: the last question's own answer
 */
export function resetQuestion(name, lostDevice = false) {
    return {
        title: 'Reset password?',
        message: `Reset ${name}’s password to their surname and sign them out on every device? Their current password stops working straight away. Unless you tick the box below, a notice goes to their devices, and when they sign in with their surname the app asks them to choose a new password.`,
        confirmLabel: 'Reset password',
        danger: true,
        option: lostDevice ? { ...LOST_PHONE, checked: true } : LOST_PHONE,
    };
}

/** An error page, not a sentence (header). @param {string} text @returns {boolean} */
export const isMarkup = (text) => /<[a-z!/]/i.test(text);

/**
 * The endpoint's own sentence, or '' when the body is not one (no JSON, no `error`, markup).
 * @param {string} body @returns {string}
 */
export function endpointSentence(body) {
    let line;
    try { const parsed = JSON.parse(String(body ?? '').trim()); line = typeof parsed?.error === 'string' ? parsed.error.trim() : ''; } catch { line = ''; }
    return line && !isMarkup(line) ? line : '';
}

/** The server refuses anybody it does not see as the admin (401, 403), in words for a programmer. @param {{ status: number }|null} refused */
export const isSignInRefusal = (refused) => !!refused && (refused.status === 401 || refused.status === 403);

/**
 * Why a request the server ANSWERED failed, to follow "Couldn’t …: ", its full stop included; '' when nothing answered,
 * so the caller speaks of the connection.
 * @param {unknown} err  what the request threw @returns {string}
 */
export function answeredLine(err) {
    const answered = serverAnswer(err);
    if (!answered) return '';
    if (isSignInRefusal(answered)) return 'this page is no longer signed in as the admin. Sign out, sign back in, then try again.';
    const line = endpointSentence(answered.body).replace(/[.\s]+$/, '');
    return line ? `${line}.` : `the server answered ${answered.status}. Try again in a few minutes.`;
}

const MAY_HAVE_LANDED = 'It may still have gone through — their password may already be their surname, and they may already be signed out on every device.';

/**
 * The note for a reset whose outcome is not known (header). A reload forgets the box, so for a lost phone it says to tick it.
 * @param {string} name @param {string} lead  what is known of the request @param {boolean} lostDevice @returns {ResetNote}
 */
const unconfirmed = (name, lead, lostDevice) => ({
    title: 'Couldn’t confirm the reset',
    message: `${lead} ${MAY_HAVE_LANDED}\n\nReload this page and check ${name}’s row before resetting again. Resetting again is safe${
        lostDevice ? ', with the box ticked so that no notice goes to the lost phone' : ''}.`,
});

/**
 * What the admin is told when the request THREW, and whether the row's button may offer Retry (header).
 * @param {string} name
 * @param {any} err  what `resetMemberPassword` threw
 * @param {{ lostDevice?: boolean }} [asked]  what the dialog asked for
 * @returns {{ retry: boolean, note: ResetNote }}
 */
export function resetFailure(name, err, { lostDevice = false } = {}) {
    // Another tab signed out: no signal is not the cause, and Retry would fail the same way.
    if (err?.code === RESET_NOT_SENT && err?.signedOut) {
        return { retry: false, note: {
            title: 'The reset wasn’t sent',
            message: `This page is no longer signed in as the admin, so nothing was sent and ${name}’s password has not changed.\n\nReload the page, sign in again, then reset ${name}’s password.`,
        } };
    }
    if (err?.code === RESET_NOT_SENT) {
        return { retry: true, note: {
            title: 'The reset wasn’t sent',
            message: `This device couldn’t renew your admin sign-in — usually because there is no signal — so nothing was sent and ${name}’s password has not changed.\n\nCheck the connection, then select Try again.`,
        } };
    }
    if (isFetchTimeout(err?.cause)) {
        return { retry: false, note: unconfirmed(name, `The reset for ${name} was sent, but the server didn’t answer in time.`, lostDevice) };
    }
    const refused = serverRefusal(err);
    if (isSignInRefusal(refused)) {
        return { retry: false, note: { title: 'The reset was refused',
            message: `This page is no longer signed in as the admin, so ${name}’s password has not changed.\n\nSign out, sign back in, then reset ${name}’s password.` } };
    }
    if (refused) {
        return { retry: false, note: { title: 'The reset was refused', message: isMarkup(refused.reason)
            ? `The server answered ${refused.status} without a reason this page can show. Nothing was reset.` : refused.reason } };
    }
    const answered = serverAnswer(err);
    // 500 and 503 are the endpoint's own words; any other failure is the platform's, and settles nothing.
    const line = answered && [500, 503].includes(answered.status) ? endpointSentence(answered.body) : '';
    if (answered && line) {
        return { retry: true, note: { title: answered.status === 503 ? 'The reset didn’t go through' : 'The reset ran into a problem', message: line } };
    }
    // Nobody knows; Retry, because resetting again is harmless (header; owner decision).
    return { retry: true, note: unconfirmed(name,
        `The reset for ${name} may have reached the server, but no answer came back that this page can read — the connection may have dropped, or the server ran into a problem.`, lostDevice) };
}

/**
 * What the admin is told after a reset the server ANSWERED, or null when the row's "Reset ✓" says it all.
 *
 * The title takes the most pressing stage first: a sign-in that may still be live; a lost phone still being sent
 * notices; an account that waits on Set up accounts; then a member to tell.
 * @param {string} name
 * @param {any} result  the endpoint's JSON
 * @param {{ lostDevice?: boolean }} [asked]  what the dialog asked for
 * @returns {ResetNote|null}
 */
export function resetOutcome(name, result, { lostDevice: askedLost = false } = {}) {
    const r = result ?? {};
    const revokeFailed = r.revokeFailed === true;
    const takenBack = r.takenBack === true;
    const lost = r.lostDevice === true;
    const lostSkipped = askedLost && !lost;
    const releaseFailed = lost && r.pushReleaseFailed === true;
    // A lost-phone reset sends no notice by design, and says so in its own words.
    const untold = !takenBack && !lost && r.notified === false;
    if (!revokeFailed && !takenBack && !lost && !lostSkipped && !untold) return null;

    const signedOut = !revokeFailed;
    const parts = [`${name}’s password was reset to their surname.`];
    if (revokeFailed) {
        // NOT "other devices": it is the member's whole sign-out failing, and the admin's device was never one of
        // theirs.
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
        // The sign-in card's hint names the surname, so whoever holds the phone can type it there too until the
        // member chooses a new password.
        parts.push(`Until ${name} chooses a new password, their surname signs in to their account — on the lost phone too — so ask them to sign in on another device and choose one as soon as they can.`);
    }
    if (lostSkipped) {
        parts.push(r.notified === true
            ? 'The lost-phone step didn’t run, so their notifications are still on, and the usual reset notice went to their devices — the lost phone may show it. Reset again with the box ticked.'
            : 'The lost-phone step didn’t run. Reset again with the box ticked.');
    }
    if (untold) {
        // WHAT HAPPENED, NOT WHY: `notified: false` covers a member with no notifications, a send that failed, and
        // one no push service accepted.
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
