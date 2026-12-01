// @ts-check
/**
 * calendar-notif-prompt.js — THE ONE-OFF NOTIFICATION PROMPT STRIP, AND THE SILENT RENEWAL.
 *
 * `initNotifPrompt({ authReady, getAccessType })`. Two jobs that share one guard:
 *   · permission already GRANTED → renew/migrate the subscription silently (the VAPID-rotation
 *     self-heal in notif.js), and show nothing;
 *   · permission never ASKED → show the one-off `#notifPrompt` strip on the Calendar, once per
 *     device, and never again once it has been answered either way.
 *
 * ── WHY IT LEFT THE COORDINATOR (v23.16) ────────────────────────────────────────────────────────
 *
 * Because calendar-app.js stood four lines under its ratchet and this was the largest self-contained
 * thing in it: an IIFE that closed over nothing the coordinator owns — it needed notif.js, ls.js,
 * the auth promise and the access type, and the last two now arrive as arguments, exactly the shape
 * install-prompt.js already takes. Moving it BEFORE the next Calendar rule arrives is the ratchet
 * working as designed; moving it under the pressure of that rule would have been the alternative.
 *
 * ── THE TWO ACCESS RULES ─────────────────────────────────────────────────────────────────────────
 *
 * Both halves run for `named` access only (v20.12):
 *   1. RENEWAL re-stamps the subscription's `owner` with the current Firebase uid, so it runs only
 *      as a member whose own subscription it is.
 *   2. THE PROMPT is offered to a member signed in by name: somebody who wants notifications wants
 *      them on their own phone, where they are signed in.
 * Both are gated on AUTH rather than access: a lapsed subscription re-subscribes, which is a
 * Firestore write. (The rule was written for the retired staff PIN's shared viewer, whose uid was
 * the same on every office PC; an anonymous `open` mode went at v24.34.)
 *
 * ── TWO ORDERINGS THAT MUST SURVIVE AN EDIT ─────────────────────────────────────────────────────
 *
 * `notifSupported()` is checked FIRST. It folds in the `'Notification' in window` test, so in a
 * plain iOS Safari tab (no Notification global) we return before touching `Notification.permission`
 * — reading it unguarded threw at module top level and took the nav panel, error reporter and
 * keyboard navigation down with it. And `requestPermission()` runs INSIDE the tap, before any await:
 * iOS/WebKit silently rejects a request outside a user gesture and Chrome demotes it to the quiet
 * UI (v16.23). Only the Firestore subscription SAVE needs auth, and that comes after.
 *
 * The coordinator wires this BEFORE install-prompt.js, which hides this strip when it shows its
 * own — one ask at a time, install first. That precedence is install-prompt.js's to argue.
 */
import { notifSupported, getNotifState, enableNotifications, onPagesMirror } from './notif.js';
import { lsGet, lsSet } from './ls.js';
import { installNoticeHasTheVisit } from './install-prompt.js';
import { NOTIF_PROMPT_DONE } from './storage-keys.js';
import { getSession } from './session.js';
import { teamMembers } from './roster-data.js';
import { sentPayReminder } from './pay-audience.js';

/**
 * Say what the strip will bring THIS member: the pay reminder goes to CEA and CES only
 * (`sentPayReminder`, pay-audience.js — the server's own rule, which Settings asks too), and the offer
 * promised it to everybody (whole-app check, 17 Nov 2026). Its ending is index.html's; this shows it or
 * not. Asked when the strip is shown, because a member signing in at the front door has no session before then.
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
    // Guard support FIRST. notifSupported() folds in the `'Notification' in window` check and the
    // iOS-standalone rule, so in a plain iOS Safari tab (where the Notification global is absent)
    // we return before ever touching `Notification.permission` — reading it unguarded threw a
    // ReferenceError at module top level, aborting the rest of the module (nav panel, error
    // reporter, keyboard nav). Do not reorder this below the permission checks.
    if (!notifSupported()) return;

    // Already granted — getNotifState() handles VAPID rotation and keeps the
    // subscription fresh. Early-return avoids showing the prompt.
    if (Notification.permission === 'granted') {
        // NAMED sessions only (v20.12): this renews the subscription and re-stamps its `owner` with
        // the current Firebase uid (the header says why).
        authReady
            // Gated on AUTH rather than access: a lapsed subscription re-subscribes, which is a
            // Firestore write.
            .then(() => { if (getAccessType() === 'named') return getNotifState(); })
            .catch((/** @type {any} */ err) => console.warn('[Notifications] Renewal failed:', err.message));
        return;
    }

    if (Notification.permission === 'denied') return;
    if (lsGet(NOTIF_PROMPT_DONE)) return;
    // NOT ON THE PAGES MIRROR (owner, 26 Nov 2026). A subscription made there belongs to an address that
    // will close; the move notice sends the member to the main address, where this strip asks instead
    // (another origin, with its own storage, so nothing is flagged here). The renewal above still runs
    // on the mirror: a device already subscribed there keeps working until the member turns it off.
    if (onPagesMirror()) return;

    const prompt     = document.getElementById('notifPrompt');
    const enableBtn  = document.getElementById('notifPromptEnable');
    const dismissBtn = document.getElementById('notifPromptDismiss');
    if (!prompt || !enableBtn || !dismissBtn) return;
    const _prompt = /** @type {HTMLElement} */ (prompt);

    // Offered to NAMED sessions only, and only once access is settled (v20.12): a staff member who
    // wants notifications wants them on their own phone, where they are signed in.
    authReady.then(() => {
        // Same rule as the renewal above: a named member only — and not once the install notice has
        // taken this visit's ask (it hides this strip when it yields; this keeps the strip from
        // landing AFTER that, v24.96).
        if (getAccessType() !== 'named' || installNoticeHasTheVisit()) return;
        sayWhatItBrings();
        _prompt.style.display = 'flex';
    });
    function hide() { _prompt.style.display = 'none'; }
    // TURNED ON ELSEWHERE IN THIS VISIT (owner, 26 Nov 2026) — the drawer's bell: the strip still offered
    // Turn on for something already on. notif.js announces every toggle; only an 'on' retires the strip
    // here (notif.js has already set the done flag, once the subscription was saved).
    document.addEventListener?.('myb:notif-changed', (e) => {
        if (/** @type {CustomEvent} */ (e).detail?.state === 'on') hide();
    });

    /**
     * GRANTED, BUT NOT SWITCHED ON (whole-app review, 10 Nov 2026). The system said yes and the
     * subscription still failed — no signal (the Calendar works offline), or a push service that
     * would not register — and `enableNotifications` answers 'off-lapsed'. The strip had already
     * gone, and with permission now 'granted' it is never offered again (the granted branch above
     * only renews), so the member believed they would be told about the Huddle and the pay cut-off
     * and were not. It comes back saying so instead: its second line (index.html), with Turn on to try
     * again and where to try later. Spoken as well as shown, through the Calendar's polite announcer:
     * the strip was off the page while the system asked, so a screen reader has nothing to notice it
     * coming back by. Access is asked again first — a Calendar re-locked while the system asked is no
     * longer a member's, and the strip's first showing asks the same.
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
            // Request the permission FIRST, inside the click's transient user activation (v16.23).
            // Awaiting an auth round-trip first ran requestPermission outside the gesture:
            // iOS/WebKit silently rejects a no-gesture request and Chrome demotes it to the quiet
            // UI, so the tap did nothing. Only the Firestore subscription SAVE needs auth.
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') {
                lsSet(NOTIF_PROMPT_DONE, '1');   // asked and declined — don't re-prompt
                return;
            }
            // GRANTED: the done flag is notif.js's to set, once the subscription is SAVED (`subscribe`).
            // So a subscription that fails leaves it unset and the strip comes back saying so
            // (`showFailed`) — both halves of "Enable answers it" (.claude/rules/calendar.md).
            // Already resolved — the prompt is only shown from inside a `authReady`
            // callback — but kept so the gesture/auth ordering above stays explicit at the one
            // place it matters.
            await authReady;
            // Permission already granted → straight to subscribe. Its answer is READ: 'off-lapsed'
            // is a subscription that failed, and the strip says so rather than vanishing.
            // And 'on' is SAID (owner, 26 Nov 2026): the strip leaves the screen as the system asks, so a
            // screen reader heard nothing come of the tap.
            const answer = await enableNotifications();
            if (answer === 'off-lapsed') showFailed();
            else if (answer === 'on') announce('Notifications are on.');
        } catch (err) {
            console.warn('[Notifications] Enable failed:', /** @type {any} */ (err).message);
        }
    });

    dismissBtn.addEventListener('click', () => {
        hide();
        lsSet(NOTIF_PROMPT_DONE, '1');
    });
}
