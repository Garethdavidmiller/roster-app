// @ts-check
/**
 * install-prompt.js — the one-off "add the roster to your home screen" strip on the calendar.
 *
 * ── WHY IT IS ON THE CALENDAR ──
 * The owner chose it: the people this helps most have never been to Settings. It shares its markup, styling and slot
 * with the notification prompt, so the two cannot drift apart or appear together. The Settings row STAYS as the
 * permanent, findable place.
 *
 * ── ONE ASK AT A TIME, AND INSTALL OUTRANKS NOTIFICATIONS ──
 *   1. On iOS there is no Web Push until the app is installed, so install comes first.
 *   2. On Chromium both can fire, and two stacked bars above the roster is the harm.
 *   3. Installing makes push more reliable everywhere.
 * Showing this strip hides `#notifPrompt` WITHOUT setting its done flag, so that ask returns on a later visit.
 *
 * ── WHO IS NEVER ASKED ──
 * **Anyone already inside the installed app** — `beforeinstallprompt` never fires there, and the iOS branch checks
 * `display-mode: standalone`.
 *
 * ── THE TWO PLATFORMS ARE DIFFERENT THINGS ──
 * Chromium fires `beforeinstallprompt`, which must be `preventDefault()`ed to stay usable and is SINGLE-USE: that
 * branch has a real button. WebKit fires nothing; the only route is Share → Add to Home Screen, so that branch has
 * INSTRUCTIONS and no button (copy in index.html), shown on the app's own judgement.
 *
 * ── MOBILE-ONLY, WHICH IS A BEHAVIOUR AND NOT JUST A LAYOUT ──
 * `.top-prompt` is hidden at desktop widths (index.css), but `preventDefault()` SUPPRESSES CHROME'S OWN install
 * promotion, so doing it where the strip is invisible leaves the member with no offer from anyone. So the width test
 * (`--prompt-available`, off the stylesheet) comes BEFORE the event is captured. **It is read ONCE, at init**:
 * re-arming on resize would put up a button with nothing behind it.
 *
 * ── AND THE NOTICE THAT MAKES THE SAME ASK IN FULL ──
 * `install-app-2026` (install-notice.js) asks the same thing with the reasons. Three rules keep the two from asking
 * twice:
 *   · **One held offer, module-wide.** The strip and the notice spend the SAME one (`promptInstall`). It is captured
 *     only where the strip would have captured it; otherwise the notice gives the browser menu route.
 *   · **The notice takes the visit.** Once it is decided (`yieldToInstallNotice`), the strip and the notification ask
 *     leave the screen for the rest of the visit, unflagged.
 *   · **An answered notice retires the strip** (`retireInstallStrip`): "Not now" to the whole case is not asked again
 *     by a one-line version.
 */
import { lsGet, lsSet } from './ls.js';
import { isIOS, isStandalonePWA } from './notif.js';

/** One-off per device, like the notification prompt beside it. */
const DISMISSED_KEY = 'myb_install_prompt_done';

/** Chromium's install offer, held until the strip or the install notice spends it, never both. @type {any} */
let _offer = null;

/** Set once the install notice has taken this visit's ask: the strip then stays off screen. */
let _yielded = false;
/**
 * What that yield took off the screen, each with the display it had, to give back. @type {Array<[HTMLElement,
 * string]>}
 */
let _yieldTook = [];
/** The strip's own show, asked for while the notice held the visit. @type {(() => void)|null} */
let _showOnRelease = null;


/**
 * Can this strip be seen at this width at all? The breakpoint is declared once, in CSS.
 *
 * **Exactly `'1'`, failing CLOSED otherwise.** An unreadable property returns `''`; treating that as visible would
 * suppress the browser's own offer while our strip stayed CSS-hidden. Closed costs at most our strip.
 * @param {HTMLElement} strip
 */
function canBeSeen(strip) {
    return getComputedStyle(strip).getPropertyValue('--prompt-available').trim() === '1';
}

/**
 * How this device would install the roster, for the install notice. `null` for a desktop, and for the installed app
 * itself. Read off `(pointer: coarse)`: the strip's width flag would count a narrowed desktop window as a phone.
 * 'prompt' = Chromium handed over its offer; 'ios' = Share, then Add to Home Screen; 'menu' = any other browser's
 * menu.
 * @returns {{ how: 'prompt'|'ios'|'menu' } | null}
 */
export function installRoute() {
    if (isStandalonePWA() || !window.matchMedia?.('(pointer: coarse)').matches) return null;
    return { how: _offer ? 'prompt' : isIOS() ? 'ios' : 'menu' };
}

/**
 * Spend the held offer: the browser's own install dialog. Call it first in a click handler, which must carry the
 * member's gesture.
 * @returns {boolean} false when there was none to spend
 */
export function promptInstall() {
    const p = _offer;
    _offer = null;                   // single-use: a spent prompt cannot be shown again
    if (!p) return false;
    // Chromium can throw or, as prompt() returns a promise, reject; uncaught, that would reach the error log.
    try { Promise.resolve(p.prompt()).catch(() => {}); } catch { /* the browser withdrew it */ }
    return true;
}

/**
 * The install notice is about to ask in full: the strip, and the notification ask it outranks, leave the screen for
 * this visit — unflagged, so neither is lost.
 */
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
 * The install notice could not open after all, so the visit's ask is given back: what the yield took down returns,
 * and a strip that asked to show meanwhile shows now. Without it a visit could end with no ask at all. A no-op unless
 * the notice yielded.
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
 * Has the install notice taken this visit's one ask? The Calendar's notification ask checks it too. @returns
 * {boolean}
 */
export function installNoticeHasTheVisit() { return _yielded; }

/**
 * Show the install strip when it is both possible and appropriate.
 * @param {object} deps
 * @param {Promise<any>} deps.accessReady   resolves once the calendar's access decision is made
 * @param {() => string} deps.getAccessType 'named' | 'none'
 * @returns {void}
 */
export function initInstallPrompt({ accessReady, getAccessType }) {
    const strip = document.getElementById('installPrompt');
    if (!strip) return;
    if (lsGet(DISMISSED_KEY)) return;
    if (isStandalonePWA()) return;
    if (!canBeSeen(/** @type {HTMLElement} */ (strip))) return;   // desktop — leave Chrome's own offer alone

    const actionBtn  = document.getElementById('installPromptAction');
    const dismissBtn = document.getElementById('installPromptDismiss');
    const stepsEl    = document.getElementById('installPromptSteps');
    if (!actionBtn || !dismissBtn || !stepsEl) return;

    // ANSWERED IS ANSWERED, FOR THE REST OF THE VISIT: Chromium fires `beforeinstallprompt` AGAIN when the member
    // cancels the Install dialog. Held in memory because `lsSet` forgives a storage that throws (iOS private mode);
    // the flag on disk answers for LATER visits. The re-fired offer is still HELD, so the browser stays quiet and the
    // install notice may spend it.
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

    // Chromium. The event can arrive before OR after the access decision.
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

    // WebKit. No event exists, so the app decides.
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
