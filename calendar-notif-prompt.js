// @ts-check
/**
 * calendar-notif-prompt.js — THE ONE-OFF NOTIFICATION PROMPT STRIP, AND THE SILENT RENEWAL. Two jobs, one guard:
 * - permission already GRANTED: renew or migrate the subscription silently (notif.js's VAPID-rotation self-heal);
 * - permission never ASKED: show `#notifPrompt` once per device, never again once answered either way.
 *
 * Both run for `named` access only: renewal re-stamps the subscription's `owner` with the current Firebase uid, and
 * the prompt is for a member's own phone. Both wait on AUTH: a lapsed subscription re-subscribes, which is a
 * Firestore write.
 *
 * ── TWO ORDERINGS THAT MUST SURVIVE AN EDIT ──
 * `notifSupported()` is checked FIRST: a plain iOS Safari tab has no Notification global, so reading
 * `Notification.permission` throws at module top level and takes the nav panel, error reporter and keyboard
 * navigation down with it.
 * `requestPermission()` runs INSIDE the tap, before any await: iOS/WebKit silently rejects a request outside a user
 * gesture and Chrome demotes it to the quiet UI. Only the subscription SAVE needs auth.
 *
 * The coordinator wires this BEFORE install-prompt.js, which hides this strip when it shows its own: one ask at a
 * time, install first.
 */
import { notifSupported, getNotifState, enableNotifications } from './notif.js';
import { lsGet, lsSet } from './ls.js';
import { installNoticeHasTheVisit } from './install-prompt.js';
import { NOTIF_PROMPT_DONE } from './storage-keys.js';
import { getSession } from './session.js';
import { teamMembers } from './roster-data.js';
import { sentPayReminder } from './pay-audience.js';

/**
 * Say what the strip will bring THIS member: the pay reminder goes to CEA and CES only (`sentPayReminder`, the
 * server's own rule). Asked when the strip is shown: before that, a member signing in on this page has no session.
 */
function sayWhatItBrings() {
    const pay = sentPayReminder(teamMembers.find(m => m.name === getSession()?.name) ?? null);
    const withPay = document.getElementById('notifPromptOfferPay');
    if (withPay) withPay.hidden = !pay;
}

/**
 * Speak through the Calendar's polite announcer, cleared first so the same words are spoken again.
 * @param {string} words
 */
function announce(words) {
    const announcer = document.getElementById('ariaAnnouncer');
    if (!announcer) return;
    announcer.textContent = '';
    requestAnimationFrame(() => { announcer.textContent = words; });
}

/**
 * @param {{ authReady: Promise<any>, getAccessType: () => string }} deps
 *   `authReady`: the Calendar's AUTH promise, not its access promise; `getAccessType` ('named' | 'none') is read
 *   when that settles, because access is decided asynchronously.
 */
export function initNotifPrompt({ authReady, getAccessType }) {
    // FIRST (see the header): do not reorder below the permission checks.
    if (!notifSupported()) return;

    if (Notification.permission === 'granted') {
        authReady
            .then(() => { if (getAccessType() === 'named') return getNotifState(); })
            .catch((/** @type {{ message?: string }} */ err) => console.warn('[Notifications] Renewal failed:', err.message));
        return;
    }

    if (Notification.permission === 'denied') return;
    if (lsGet(NOTIF_PROMPT_DONE)) return;

    const prompt     = document.getElementById('notifPrompt');
    const enableBtn  = document.getElementById('notifPromptEnable');
    const dismissBtn = document.getElementById('notifPromptDismiss');
    if (!prompt || !enableBtn || !dismissBtn) return;
    const _prompt = /** @type {HTMLElement} */ (prompt);

    authReady.then(() => {
        // And not once the install notice has taken this visit's ask: it hides this strip when it yields, and this
        // keeps the strip from landing AFTER that.
        if (getAccessType() !== 'named' || installNoticeHasTheVisit()) return;
        sayWhatItBrings();
        _prompt.style.display = 'flex';
    }).catch((/** @type {unknown} */ err) => console.warn('[Notifications] The offer could not be shown:', err));   // the strip simply stays down
    function hide() { _prompt.style.display = 'none'; }
    // TURNED ON ELSEWHERE IN THIS VISIT (owner decision), by the drawer's bell: notif.js announces every toggle and
    // has already set the done flag. Only an 'on' retires the strip.
    document.addEventListener?.('myb:notif-changed', (e) => {
        if (/** @type {CustomEvent} */ (e).detail?.state === 'on') hide();
    });

    /**
     * GRANTED, BUT NOT SWITCHED ON: the system said yes and the subscription still failed ('off-lapsed': no signal,
     * or a push service that would not register). With permission 'granted' the strip is never offered again, so
     * the member would believe they will be told. It comes back saying so, with Turn on to try again. Spoken too,
     * since it was off the page while the system asked. Access is asked again first: the Calendar may have
     * re-locked meanwhile.
     */
    function showFailed() {
        if (getAccessType() !== 'named') return;
        const offer = document.getElementById('notifPromptOffer');
        const failed = document.getElementById('notifPromptFailed');
        const line = document.getElementById('notifPromptFailedLine');
        if (!failed || !line) return;
        if (offer) offer.hidden = true;
        failed.hidden = false;
        _prompt.style.display = 'flex';
        announce((line.textContent || '').trim());
    }

    enableBtn.addEventListener('click', async () => {
        hide();
        try {
            // FIRST, inside the click's user activation (see the header).
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') {
                // Only a NO retires the offer. Closing the system's prompt unanswered resolves 'default', so the
                // strip is offered again on a later visit.
                if (perm === 'denied') lsSet(NOTIF_PROMPT_DONE, '1');
                return;
            }
            // GRANTED: the done flag is notif.js's to set, once the subscription is SAVED, so one that fails leaves
            // it unset and `showFailed` says so (.claude/rules/calendar.md). Already resolved here; kept so the
            // gesture/auth order stays explicit.
            await authReady;
            // Its answer is READ: 'off-lapsed' is a failed subscription. And 'on' is SAID (owner decision): the
            // strip has left the screen, so a screen reader would hear nothing come of the tap.
            const answer = await enableNotifications();
            if (answer === 'off-lapsed') showFailed();
            else if (answer === 'on') announce('Notifications are on.');
        } catch (err) {
            console.warn('[Notifications] Enable failed:', /** @type {{ message?: string }} */ (err).message);
        }
    });

    dismissBtn.addEventListener('click', () => {
        hide();
        lsSet(NOTIF_PROMPT_DONE, '1');
    });
}
