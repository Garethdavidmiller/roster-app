// @ts-check
/**
 * calendar-notif-prompt.js — THE ONE-OFF NOTIFICATION PROMPT STRIP, AND THE SILENT RENEWAL.
 *
 * `initNotifPrompt({ authReady, getAccessType })`. Two jobs that share one guard:
 *   · permission already GRANTED → renew/migrate the subscription silently (the VAPID-rotation
 *     self-heal in notif.js), and show nothing;
 *   · permission never ASKED → show the one-off `#notifPrompt` strip on the Calendar, once per
 *     device, and never again once it has been answered either way.
 * Kept out of calendar-app.js: it closes over nothing the coordinator owns — notif.js, ls.js, the auth
 * promise and the access type, the last two passed in, the shape install-prompt.js takes.
 *
 * ── THE TWO ACCESS RULES ─────────────────────────────────────────────────────────────────────────
 * Both halves run for `named` access only:
 *   1. RENEWAL re-stamps the subscription's `owner` with the current Firebase uid, so it runs only
 *      as a member whose own subscription it is.
 *   2. THE PROMPT is offered to a member signed in by name: somebody who wants notifications wants
 *      them on their own phone, where they are signed in.
 * Both are gated on AUTH rather than access: a lapsed subscription re-subscribes, which is a Firestore write.
 *
 * ── TWO ORDERINGS THAT MUST SURVIVE AN EDIT ─────────────────────────────────────────────────────
 * `notifSupported()` is checked FIRST: it folds in the `'Notification' in window` test, so in a plain iOS
 * Safari tab (no Notification global) we return before touching `Notification.permission`, which threw
 * unguarded at module top level and took the nav panel, error reporter and keyboard navigation down with it.
 * And `requestPermission()` runs INSIDE the tap, before any await: iOS/WebKit silently rejects a request
 * outside a user gesture and Chrome demotes it to the quiet UI. Only the Firestore subscription SAVE needs
 * auth, and that comes after.
 *
 * The coordinator wires this BEFORE install-prompt.js, which hides this strip when it shows its own — one ask
 * at a time, install first. That precedence is install-prompt.js's to argue.
 */
import { notifSupported, getNotifState, enableNotifications, onPagesMirror } from './notif.js';
import { lsGet, lsSet } from './ls.js';
import { installNoticeHasTheVisit } from './install-prompt.js';
import { NOTIF_PROMPT_DONE } from './storage-keys.js';
import { getSession } from './session.js';
import { teamMembers } from './roster-data.js';
import { sentPayReminder } from './pay-audience.js';

/**
 * Say what the strip will bring THIS member: the pay reminder goes to CEA and CES only (`sentPayReminder`,
 * pay-audience.js — the server's own rule, which Settings asks too). Its ending is index.html's; this shows
 * it or not. Asked when the strip is shown, because a member signing in at the front door has no session before then.
 */
function sayWhatItBrings() {
    const pay = sentPayReminder(teamMembers.find(m => m.name === getSession()?.name) ?? null);
    const withPay = document.getElementById('notifPromptOfferPay');
    if (withPay) withPay.hidden = !pay;
}

/**
 * Say something through the Calendar's polite announcer: cleared first, so the same words are spoken
 * again (announceMonthChange's pattern).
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
 *   `authReady` — the Calendar's AUTH promise (persistence configured, session resolved), not its
 *   access promise; `getAccessType` — 'named' | 'none' ('viewer' went with the staff PIN, retired
 *   23 Nov 2026), read when each promise settles rather than at init, because access is decided
 *   asynchronously.
 */
export function initNotifPrompt({ authReady, getAccessType }) {
    // Guard support FIRST (the header): in a plain iOS Safari tab `Notification.permission` read unguarded
    // throws at module top level, aborting the nav panel, error reporter and keyboard nav. Do not reorder
    // this below the permission checks.
    if (!notifSupported()) return;

    // Already granted — getNotifState() handles VAPID rotation and keeps the
    // subscription fresh. Early-return avoids showing the prompt.
    if (Notification.permission === 'granted') {
        // NAMED sessions only: this renews the subscription and re-stamps its `owner` with
        // the current Firebase uid (the header says why).
        authReady
            // Gated on AUTH rather than access: a lapsed subscription re-subscribes, which is a
            // Firestore write.
            .then(() => { if (getAccessType() === 'named') return getNotifState(); })
            .catch((/** @type {{ message?: string }} */ err) => console.warn('[Notifications] Renewal failed:', err.message));
        return;
    }

    if (Notification.permission === 'denied') return;
    if (lsGet(NOTIF_PROMPT_DONE)) return;
    // NOT ON THE PAGES MIRROR (owner, 26 Nov 2026). A subscription made there belongs to an address that will
    // close; the move notice sends the member to the main address, where this strip asks instead (another
    // origin, with its own storage, so nothing is flagged here). The renewal above still runs on the mirror:
    // a device already subscribed there keeps working until the member turns it off.
    if (onPagesMirror()) return;

    const prompt     = document.getElementById('notifPrompt');
    const enableBtn  = document.getElementById('notifPromptEnable');
    const dismissBtn = document.getElementById('notifPromptDismiss');
    if (!prompt || !enableBtn || !dismissBtn) return;
    const _prompt = /** @type {HTMLElement} */ (prompt);

    // Offered to NAMED sessions only, and only once access is settled: a staff member who
    // wants notifications wants them on their own phone, where they are signed in.
    authReady.then(() => {
        // A named member only, as for the renewal — and not once the install notice has taken this visit's
        // ask (it hides this strip when it yields; this keeps the strip from landing AFTER that).
        if (getAccessType() !== 'named' || installNoticeHasTheVisit()) return;
        sayWhatItBrings();
        _prompt.style.display = 'flex';
    }).catch((/** @type {unknown} */ err) => console.warn('[Notifications] The offer could not be shown:', err));   // never an unhandled rejection: the strip simply stays down
    function hide() { _prompt.style.display = 'none'; }
    // TURNED ON ELSEWHERE IN THIS VISIT (owner, 26 Nov 2026) — the drawer's bell: the strip still offered
    // Turn on for something already on. notif.js announces every toggle; only an 'on' retires the strip
    // here (notif.js has already set the done flag, once the subscription was saved).
    document.addEventListener?.('myb:notif-changed', (e) => {
        if (/** @type {CustomEvent} */ (e).detail?.state === 'on') hide();
    });

    /**
     * GRANTED, BUT NOT SWITCHED ON. The system said yes and the subscription still failed — no signal (the
     * Calendar works offline), or a push service that would not register — and `enableNotifications` answers
     * 'off-lapsed'. With permission 'granted' the strip is never offered again (the granted branch only
     * renews), so the member would believe they will be told about the Huddle and the pay cut-off. It comes
     * back saying so: its second line (index.html), with Turn on to try again and where to try later. Spoken
     * as well as shown, through the polite announcer, since it was off the page while the system asked.
     * Access is asked again first — a Calendar re-locked meanwhile is no longer a member's.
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
        // Cleared first, so a second failure is spoken again.
        announce((line.textContent || '').trim());
    }

    enableBtn.addEventListener('click', async () => {
        hide();
        try {
            // Request the permission FIRST, inside the click's transient user activation: run after an auth
            // round trip, iOS/WebKit silently rejects it and Chrome demotes it to the quiet UI, so the tap does nothing.
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') {
                // Only a NO retires the offer. Closing the system's prompt without answering resolves
                // 'default': the member has not said no, so the strip is offered again on a later visit.
                if (perm === 'denied') lsSet(NOTIF_PROMPT_DONE, '1');   // asked and declined — don't re-prompt
                return;
            }
            // GRANTED: the done flag is notif.js's to set, once the subscription is SAVED (`subscribe`), so a
            // subscription that fails leaves it unset and the strip comes back saying so (`showFailed`) —
            // both halves of "Enable answers it" (.claude/rules/calendar.md). Already resolved (the prompt is
            // shown only from inside an `authReady` callback), but kept so the gesture/auth ordering stays
            // explicit where it matters.
            await authReady;
            // Permission already granted → straight to subscribe. Its answer is READ: 'off-lapsed' is a
            // subscription that failed, and the strip says so rather than vanishing. And 'on' is SAID (owner,
            // 26 Nov 2026): the strip left the screen as the system asked, so a screen reader heard nothing
            // come of the tap.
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
