// @ts-check
/**
 * install-prompt.js — the one-off "add the roster to your home screen" strip on the calendar.
 *
 * ── WHY IT IS ON THE CALENDAR ──────────────────────────────────
 *
 * The owner chose it: the people this helps most are the ones who have never been to Settings. It is a second
 * instance of the calendar's one existing dismissable strip (the notification prompt), sharing its markup,
 * styling and slot so the two can never drift apart or appear together. The Settings row STAYS — the
 * permanent, findable place; this catches somebody who would never look.
 *
 * ── ONE ASK AT A TIME, AND INSTALL OUTRANKS NOTIFICATIONS ─────────────────────────
 *   1. On iOS, `notifSupported()` is FALSE until the app is installed — Web Push does not exist in a Safari
 *      tab — so install is a prerequisite for the other strip's offer.
 *   2. On Chromium both can fire, and two dismissable bars stacked above the roster is the harm (as with the
 *      one-time notices: hence `openNoticeIfClear`).
 *   3. Installing makes push more reliable everywhere.
 *
 * When this strip is shown it hides `#notifPrompt` WITHOUT setting its done flag, so the notification ask
 * returns on a later visit. Suppressing it permanently would trade one prompt for the other.
 *
 * ── WHO IS NEVER ASKED ────────────────────────────────────────────────────────────────────────
 *
 * · **Anyone already inside the installed app** — `beforeinstallprompt` never fires there, and the iOS branch
 * checks `display-mode: standalone`.
 * · **Anyone on the GitHub Pages mirror.** `myb-roster.web.app` is the primary install target; many staff
 * still open the mirror (CLAUDE.md → Project identity), but an install there would create NEW installs on the
 * origin the app is moving off, so the mirror's answer is to install from the main address.
 *
 * ── THE TWO PLATFORMS ARE DIFFERENT THINGS ────────────────────────────────────────────────────
 *
 * Chromium fires `beforeinstallprompt`, which must be `preventDefault()`ed to stay usable and is SINGLE-USE —
 * after `prompt()` it is spent. So that branch offers a real button and disappears whichever way the member
 * answers.
 *
 * WebKit fires nothing: the only route is Share → Add to Home Screen (Share sits under ••• in iOS 26's
 * default Safari layout; an email or chat app's browser has no Add to Home Screen at all). So that branch
 * offers INSTRUCTIONS and no button (copy in index.html), shown on the app's own judgement — hence the extra
 * guards above.
 *
 * ── MOBILE-ONLY, WHICH IS A BEHAVIOUR AND NOT JUST A LAYOUT ─────────────────────────
 *
 * `.top-prompt` is hidden at desktop widths (index.css, "Mobile-only UI: hide on desktop"). But
 * `preventDefault()` on `beforeinstallprompt` SUPPRESSES CHROME'S OWN install promotion, so doing it where
 * the strip is invisible leaves a desktop member with no offer from anyone. So the width test happens BEFORE
 * the event is captured, read off the stylesheet (`--prompt-available`) rather than a second copy of the
 * breakpoint.
 *
 * **The width is read ONCE, at init.** A tablet rotated mid-session gets no strip, which is right: that
 * session's event already went to the browser, and re-arming on resize would put up a button with nothing
 * behind it.
 *
 * ── AND THE NOTICE THAT MAKES THE SAME ASK IN FULL ───────────────────────────────────
 *
 * `install-app-2026` (calendar-notices.js) asks the same thing with the reasons; `installRoute()` is the
 * detection above, read for a notice. Three rules keep the two from asking twice:
 *   · **One held offer, module-wide.** Chromium's event is single-use, so the strip and the notice spend the
 *   SAME one (`promptInstall`). It is captured only where the strip would have captured it; a member who
 *   dismissed the strip long ago is told the browser menu route instead.
 *   · **The notice takes the visit.** Once it is decided (`yieldToInstallNotice`), the strip and the
 *   notification ask leave the screen for the rest of the visit, unflagged.
 *   · **An answered notice retires the strip** (`retireInstallStrip`): a member who said "Not now" to the
 *   whole case is not asked again by a one-line version; Settings keeps the install card.
 */
import { lsGet, lsSet } from './ls.js';
import { isIOS, isStandalonePWA, onPagesMirror } from './notif.js';
// Handed on for the Calendar's "move to the main address" notice (calendar-notices.js, 26 Nov 2026), which asks it on
// EVERY device — a desk and the installed app too, where `installRoute()` is null.
export { onPagesMirror };

/** One-off per device, like the notification prompt beside it. */
const DISMISSED_KEY = 'myb_install_prompt_done';

/** Chromium's install offer, held from the moment it fires until something spends it — the strip
 *  or the install notice, never both (see the header). @type {any} */
let _offer = null;

/** Set once the install notice has taken this visit's ask: the strip then stays off screen. */
let _yielded = false;
/** What that yield took off the screen, each with the display it had — given back if the notice
 *  cannot open after all (`releaseInstallNoticeYield`). @type {Array<[HTMLElement, string]>} */
let _yieldTook = [];
/** The strip's own show, asked for while the notice held the visit — run if it gives the visit back.
 *  @type {(() => void)|null} */
let _showOnRelease = null;

// The installed app (`isStandalonePWA`) and the GitHub Pages mirror, which must never offer an install
// (`onPagesMirror` — see the header), are read through notif.js, the app's one copy of each.

/**
 * Can this strip be seen at this width at all? Read from the stylesheet's own `--prompt-available`, so the
 * breakpoint is declared once, in CSS.
 *
 * **Requires the flag to be exactly `'1'`, and fails CLOSED otherwise.** An unreadable property returns `''`,
 * and `'' !== '0'` is true, so a browser that fired `beforeinstallprompt` but could not report a custom
 * property would have its own offer suppressed while our strip stayed CSS-hidden: no offer from anyone, the
 * one outcome this check exists to prevent. Failing closed costs at most our strip, and the browser keeps
 * its.
 * @param {HTMLElement} strip
 */
function canBeSeen(strip) {
    return getComputedStyle(strip).getPropertyValue('--prompt-available').trim() === '1';
}

/**
 * How this device would install the roster — for the install notice, which asks only where there is something
 * to install. `null` for a desktop, and for the installed app itself.
 *
 * A phone or tablet is read off `(pointer: coarse)`, as the app's other touch-only UI; the strip's width flag
 * would count a narrowed desktop window as a phone. `how` is what to do in THIS browser: 'prompt' (Chromium
 * handed over its offer, spent through `promptInstall`), 'ios' (Share, then Add to Home Screen) or 'menu'
 * (any other browser's menu). `mirror` is the Pages mirror, where the answer is to install from the main
 * address and `how` is never 'prompt', because no offer is captured there.
 * @returns {{ how: 'prompt'|'ios'|'menu', mirror: boolean } | null}
 */
export function installRoute() {
    if (isStandalonePWA() || !window.matchMedia?.('(pointer: coarse)').matches) return null;
    const mirror = onPagesMirror();
    return { how: !mirror && _offer ? 'prompt' : isIOS() ? 'ios' : 'menu', mirror };
}

/**
 * Spend the held offer: the browser's own install dialog. Call it first thing in a click handler — the
 * browser wants the member's gesture behind it.
 * @returns {boolean} false when there was none to spend
 */
export function promptInstall() {
    const p = _offer;
    _offer = null;                   // single-use: a spent prompt cannot be shown again
    if (!p) return false;
    // Withdrawn either way it can be: a throw, or — Chromium's prompt() returns a promise — a rejection, which
    // uncaught would reach the error log as an app fault. Nothing to recover in either.
    try { Promise.resolve(p.prompt()).catch(() => {}); } catch { /* the browser withdrew it */ }
    return true;
}

/** The install notice is about to ask in full: the strip, and the notification ask it outranks,
 *  leave the screen for this visit — unflagged, so neither is lost. */
export function yieldToInstallNotice() {
    _yielded = true;
    _yieldTook = [];
    for (const id of ['installPrompt', 'notifPrompt']) {
        const el = /** @type {HTMLElement|null} */ (document.getElementById(id));
        if (!el) continue;
        _yieldTook.push([el, el.style.display]);
        el.style.display = 'none';
    }
}

/**
 * The install notice could not open after all (`openNoticeIfClear` refused it, or access went in the wait),
 * so the visit's ask is given back: what the yield took down returns, and a strip that asked to show
 * meanwhile shows now. Without it a visit could end with no ask at all — another notice wired first takes the
 * screen, and the strip and notification ask have already gone. A no-op unless the notice yielded.
 */
export function releaseInstallNoticeYield() {
    if (!_yielded) return;
    _yielded = false;
    for (const [el, display] of _yieldTook) el.style.display = display;
    _yieldTook = [];
    const show = _showOnRelease;
    _showOnRelease = null;
    show?.();
}

/** The member has answered the install notice, so the strip does not ask again on this device. */
export function retireInstallStrip() { lsSet(DISMISSED_KEY, '1'); }

/**
 * Whether the install notice has taken this visit's one ask (yieldToInstallNotice). The strip's show() and
 * the Calendar's notification ask both check it, so neither lands beside the notice. @returns {boolean}
 */
export function installNoticeHasTheVisit() { return _yielded; }

/**
 * Show the install strip when it is both possible and appropriate.
 *
 * @param {object} deps
 * @param {Promise<any>} deps.accessReady   resolves once the calendar's access decision is made
 * @param {() => string} deps.getAccessType 'named' | 'none' ('viewer' went with the staff PIN, retired 23 Nov 2026;
 *   an anonymous 'open' mode existed until v24.34)
 * @returns {void}
 */
export function initInstallPrompt({ accessReady, getAccessType }) {
    const strip = document.getElementById('installPrompt');
    if (!strip) return;
    if (lsGet(DISMISSED_KEY)) return;
    if (isStandalonePWA() || onPagesMirror()) return;
    if (!canBeSeen(/** @type {HTMLElement} */ (strip))) return;   // desktop — leave Chrome's own offer alone

    const actionBtn  = document.getElementById('installPromptAction');
    const dismissBtn = document.getElementById('installPromptDismiss');
    const stepsEl    = document.getElementById('installPromptSteps');
    if (!actionBtn || !dismissBtn || !stepsEl) return;

    // ANSWERED IS ANSWERED, FOR THE REST OF THE VISIT. Chromium fires `beforeinstallprompt` AGAIN when the
    // member cancels the Install dialog (web.dev, "Customize install"), which would show the strip again at
    // once. Held in memory, because `lsSet` forgives a storage that throws (iOS private mode); the flag on
    // disk answers for LATER visits. The re-fired offer is still HELD (`preventDefault` runs first), so the
    // browser's promotion stays quiet and the install notice may still spend it.
    let _answered = false;

    /** Hide the notification ask for THIS visit only — it returns next time. See the header. */
    function show() {
        if (_yielded) { _showOnRelease = show; return; }   // the install notice has this visit's ask — unless it gives it back
        if (_answered) return;       // the member has answered the strip — above
        const notif = document.getElementById('notifPrompt');
        if (notif) /** @type {HTMLElement} */ (notif).style.display = 'none';
        /** @type {HTMLElement} */ (strip).style.display = 'flex';
    }
    function hide() { /** @type {HTMLElement} */ (strip).style.display = 'none'; }
    function dismiss() { _answered = true; hide(); lsSet(DISMISSED_KEY, '1'); }

    // Chromium. The event can arrive before OR after the access decision, so both are awaited
    // together rather than assuming an order.
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();          // without this Chrome shows its own mini-infobar instead
        _offer = e;
        accessReady.then(() => {
            const t = getAccessType();
            if (t !== 'named') return;    // a member signed in by name only
            actionBtn.hidden = false;      // there is a real prompt to fire
            stepsEl.hidden   = true;       // …so the manual instructions are not the answer
            show();
        }).catch(() => { /* access never settled — offer nothing */ });
    });

    // Installed from the browser's own menu while this page is open.
    window.addEventListener('appinstalled', () => { _offer = null; dismiss(); });

    // WebKit. No event exists, so the app decides — hence the guards above.
    if (isIOS()) {
        accessReady.then(() => {
            const t = getAccessType();
            if (t !== 'named') return;
            if (_offer) return;                            // Chromium branch already handled it
            actionBtn.hidden = true;                       // there is nothing to press
            stepsEl.hidden   = false;                      // so say what to tap instead
            show();
        }).catch(() => { /* access never settled — offer nothing */ });
    }

    actionBtn.addEventListener('click', () => {
        promptInstall();             // first, inside the member's gesture
        dismiss();
    });
    dismissBtn.addEventListener('click', dismiss);
}
