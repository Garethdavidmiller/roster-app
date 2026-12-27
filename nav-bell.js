// @ts-check
/**
 * nav-bell.js — The drawer footer's notification bell (🔔/🔕): its paint, its refresh on every drawer open, and its tap.
 * Every line of push logic is notif.js's.
 *
 * nav-panel-markup.js draws the button (signed-in only, and only where `notifSupported()`); nav-panel.js calls
 * `wireNavBell` once per `initNavPanel` and the refresh it returns on every open. The decisions — a COMPACT icon beside
 * Sign out, never a labelled row (owner); `aria-pressed` the only state; a blocked bell's tap explaining itself — are
 * .claude/rules/nav-drawer.md's.
 */

import { peekNotifState, enableNotifications, disableNotifications, onPagesMirror } from './notif.js';
import { auth, currentUserAfterBoot, onAuthStateChanged } from './firebase-client.js';
import { menuStands, isNavRail } from './nav-rail.js';
import { noteOpened } from './overlay-tap.js';

/**
 * What a tap on a BLOCKED bell says (its title and icon are the bell's `data-info-*`). On Settings the card it sends the
 * reader to is on this page, so it says so.
 * @param {string} currentPage
 */
const blockedBellText = (currentPage) => 'Notifications are blocked for this app in your phone’s or browser’s settings, so the bell can’t switch '
    + 'them on. ' + (currentPage === 'settings'
        ? 'The Notifications card on this page says how to allow them.'
        : `${isNavRail() ? '' : '☰ →\u00a0'}Settings →\u00a0Notifications says how to allow them.`);   // a computer's menu has no ☰

/**
 * The info panel's heading when a tap to turn notifications ON ends 'off-lapsed' (owner decision): permission was given
 * and the subscription still failed, so falling back to 🔕 in silence reads as a tap that did not land. A stand-in
 * trigger carries the heading, because the bell's own `data-info-*` are the BLOCKED panel's. The words
 * (`ENABLE_FAILED_LINE`) are imported only when needed: notif-card-core.js brings settings-status.js, and every page
 * draws the bell.
 */
const ENABLE_FAILED_PANEL = Object.freeze({ dataset: Object.freeze({ infoTitle: 'Couldn’t turn notifications on', infoIcon: '🔕' }) });
/** …one whose question the browser is still asking (notif.js → `stillAsking`). */
const STILL_ASKING_PANEL = Object.freeze({ dataset: Object.freeze({ infoTitle: 'Look for your browser’s question', infoIcon: '🔕' }) });
/** …and one to turn them OFF that failed: the bell stays 🔔. */
const DISABLE_FAILED_PANEL = Object.freeze({ dataset: Object.freeze({ infoTitle: 'Couldn’t turn notifications off', infoIcon: '🔔' }) });

/**
 * The info panel's heading when an OFF bell is tapped on the GitHub Pages mirror (owner decision). Notifications are
 * never turned on there (notif.js says why), so the tap says where they ARE. An ON bell there still toggles: a device
 * subscribed earlier must be able to stop.
 */
const MIRROR_OFF_PANEL = Object.freeze({ dataset: Object.freeze({ infoTitle: 'Turn on at the app’s main address', infoIcon: '🔕' }) });

/**
 * An OFF bell on the Pages mirror, whose tap explains rather than toggles.
 * @param {string|undefined} state
 * @returns {boolean}
 */
const mirrorOff = (state) => state !== 'on' && state !== 'loading' && state !== 'denied' && onPagesMirror();


/**
 * Wire the bell, if the drawer drew one, and hand back its refresh. `_closePanelVisualOnly` closes the drawer but keeps
 * its history entry, for the info panel `_openInfo` then opens over it.
 * @param {{ currentPage: string, isPanelOpen: () => boolean, _closePanelVisualOnly: () => void, _openInfo: (triggerEl?: HTMLElement, overrideBody?: string) => void }} drawer
 * @returns {() => Promise<void>} re-read and repaint the bell — a no-op when it is not drawn
 */
export function wireNavBell({ currentPage, isPanelOpen, _closePanelVisualOnly, _openInfo }) {
    const bell      = /** @type {HTMLButtonElement|null} */ (document.getElementById('navNotifBell'));
    const bellIcon  = document.getElementById('navNotifIcon');
    let _bellBusy   = false;
    // A REFRESH ANSWERS ONLY IF NOTHING NEWER HAS STARTED: its read may have begun before a tap, and would paint the
    // old 🔕 over a device just subscribed. Every refresh and every tap takes the next number, and a refresh paints only
    // while its number is current.
    // …AND NEVER WHILE A TAP IS IN FLIGHT: a drawer reopened during a slow toggle starts a refresh with a HIGHER number
    // than the tap's, whose read still predates the answer. So a refresh that finds a tap in flight after its first
    // wait stands aside (`_bellBusy`).
    let _bellGen    = 0;
    let _tap        = 0;   // the newest tap to toggle

    /** Apply a state to the toggle's glyph and accessible name.
     * @param {any} state
     * @param {'on'|'off'|null} [turning] which way a tap in flight is going, so it is never called "checking", a first
     *   read's word alone (owner decision) */
    function _paintBell(state, turning = null) {
        if (!bell) return;
        const on = state === 'on';
        // While the state is still resolving, a neutral "working" glyph — never 🔔, which only ever means on.
        if (bellIcon)  bellIcon.textContent  = state === 'loading' ? '🔄' : on ? '🔔' : '🔕';
        bell.dataset.notifState = state;
        // A TOGGLE SAYS ITS STATE ONCE: `aria-pressed` is the state, so the name stays "Notifications". Checking,
        // blocked and an OFF bell on the Pages mirror are not on/off, so they say so without `aria-pressed`.
        const offHere = mirrorOff(state);
        const toggle = state !== 'loading' && state !== 'denied' && !offHere;
        if (toggle) bell.setAttribute('aria-pressed', on ? 'true' : 'false');
        else bell.removeAttribute('aria-pressed');
        bell.setAttribute('aria-label',
            state === 'loading' ? (turning ? `Notifications — turning ${turning}…` : 'Notifications — checking…')
          : state === 'denied' ? 'Notifications blocked — how to allow them'
          : offHere ? 'Notifications off — where to turn them on'
          : 'Notifications');
    }

    /**
     * The bell comes back with the account: a restore can still be running at 3s, and a page signs a returning member in
     * by itself after one that found nobody. A phone's menu asks again as it opens; a computer's never opens, so there
     * the bell stayed away for the whole visit (27 Dec 2026).
     */
    let _awaitingAccount = false;
    function _bringBackWithAccount() {
        if (_awaitingAccount) return;
        _awaitingAccount = true;
        let stop = () => {};
        stop = onAuthStateChanged(auth, (/** @type {import('firebase/auth').User|null} */ user) => {
            if (!user) return;
            stop();
            _awaitingAccount = false;
            void _refreshBell();
        });
    }

    /**
     * Re-read and repaint the bell. peekNotifState, not getNotifState: repainting on every open must not write to
     * Firestore (VAPID rotation and the record's re-save are getNotifState's).
     */
    async function _refreshBell() {
        if (!bell) return;
        const gen = ++_bellGen;
        // Hidden while the account behind the session is gone: the rules would refuse the save a tap makes. Asked after
        // the boot restore, so one in progress keeps it.
        const user = await currentUserAfterBoot(3000);
        if (gen !== _bellGen || _bellBusy) return;
        bell.hidden = !user;
        if (bell.hidden) { _bringBackWithAccount(); return; }
        const state = await peekNotifState();
        if (gen === _bellGen) _paintBell(state);
    }

    /**
     * Is the menu the bell sits in still what the reader is looking at? The info panel reuses the drawer's history
     * entry, which a closed drawer has given up. Asked after every wait, the import of notif-card-core.js included.
     */
    const drawerStillOpen = () => menuStands(isPanelOpen);

    /**
     * Say why in the drawer's info panel, while the drawer still stands. The words are imported at the tap; offline on a
     * first visit that import rejects, and the bell's glyph already says it.
     * @param {{ dataset: object }} panel @param {'ENABLE_FAILED_LINE'|'DISABLE_FAILED_LINE'|'STILL_ASKING_LINE'|'MIRROR_OFF_LINE'} line
     */
    async function explain(panel, line) {
        if (!drawerStillOpen()) return;
        try {
            const words = await import('./notif-card-core.js');
            if (!drawerStillOpen()) return;
            _closePanelVisualOnly();
            _openInfo(/** @type {HTMLElement} */ (/** @type {unknown} */ (panel)), words[line]);
        } catch (err) {
            console.warn('[Nav] The bell could not say why:', err);
        }
    }

    bell?.addEventListener('click', async () => {
        if (_bellBusy) return;
        const state = bell.dataset.notifState;
        // Browser-blocked: the browser will not ask again, and 🔕 looks exactly like "off", so the tap says where it is
        // fixed. 'loading' is a no-op: toggling then could re-subscribe a device that is already subscribed.
        if (state === 'denied') { _closePanelVisualOnly(); _openInfo(bell, blockedBellText(currentPage)); return; }
        if (state === 'loading') return;
        // OFF on the Pages mirror. Busy across the import, so a second tap waits.
        if (mirrorOff(state)) {
            _bellBusy = true;
            await explain(MIRROR_OFF_PANEL, 'MIRROR_OFF_LINE');
            _bellBusy = false;
            return;
        }
        _bellBusy = true;
        const mine = ++_tap;
        _bellGen++;   // a refresh still reading from before this tap must not paint over it
        bell.dataset.notifState = 'loading';
        const turning = state === 'on' ? 'off' : 'on';
        _paintBell('loading', turning);   // NOW, or the old glyph shows through a slow toggle
        const held = document.activeElement === bell;   // disabling it drops focus to the page behind the menu
        bell.disabled = true;
        let failed = false;
        /** @type {string|null} */ let answer = null;
        const release = () => {
            bell.disabled = false; _bellBusy = false;
            if (held && document.activeElement === document.body && drawerStillOpen()) bell.focus();   // unless the reader has moved on
        };
        const stillAsking = () => { release(); void _refreshBell(); void explain(STILL_ASKING_PANEL, 'STILL_ASKING_LINE'); };
        try {
            answer = turning === 'off' ? await disableNotifications() : await enableNotifications({ stillAsking });
            _bellGen++;   // a read begun while the browser was asking is older than this answer
            _paintBell(answer);
            noteOpened();   // the bell now does the opposite: a double tap is one answer (overlay-tap.js)
        } catch (err) {
            console.warn('[Nav] Bell toggle failed:', err);
            failed = true;
        } finally {
            release();
        }
        if (mine !== _tap) return;   // a later tap waited on the same answer, and speaks for both
        // Once the tap has let go, or the refresh stands aside.
        if (failed) await _refreshBell();
        // Permission given but no subscription made, or a turn-OFF the browser refused (still receiving): say so. A
        // dismissed prompt and a refusal are the member's own answers and need no telling.
        else if (answer === (turning === 'on' ? 'off-lapsed' : 'on')) {
            await (turning === 'on' ? explain(ENABLE_FAILED_PANEL, 'ENABLE_FAILED_LINE') : explain(DISABLE_FAILED_PANEL, 'DISABLE_FAILED_LINE'));
        }
    });

    return _refreshBell;
}
