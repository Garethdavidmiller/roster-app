// @ts-check
/**
 * nav-bell.js — The drawer footer's notification bell (🔔/🔕): its paint, its refresh on every drawer open,
 * and its tap. Every line of push logic is notif.js's; this only renders, refreshes and toggles.
 *
 * nav-panel-markup.js draws the button (signed-in only, and only where `notifSupported()`); nav-panel.js
 * calls `wireNavBell` once per `initNavPanel` and the refresh it returns on every open. The decisions — a
 * COMPACT icon beside Sign out, never a labelled row (owner, reverted twice); `aria-pressed` the only state;
 * a blocked bell's tap explaining itself in the drawer's info panel, as an OFF bell's does on the GitHub
 * Pages mirror (`MIRROR_OFF_PANEL`) — are .claude/rules/nav-drawer.md's. Why a refresh never paints over a
 * tap (`_bellGen`, `_bellBusy`) is argued beside the two counters below.
 */

import { peekNotifState, enableNotifications, disableNotifications, onPagesMirror } from './notif.js';
import { currentUserAfterBoot } from './firebase-client.js';

/**
 * What a tap on a BLOCKED bell says (its title and icon are the bell's `data-cs-*`). On Settings the card it sends
 * the reader to is on the page under the drawer, so it says so rather than giving the menu route to the page they
 * are already reading.
 * @param {string} currentPage
 */
const blockedBellText = (currentPage) => 'Notifications are blocked for this app in your phone’s or browser’s settings, so the bell can’t switch '
    + 'them on. ' + (currentPage === 'settings'
        ? 'The Notifications card on this page says how to allow them.'
        : '☰ → Settings → Notifications says how to allow them.');

/**
 * What the info panel is headed when a tap to turn notifications ON ends 'off-lapsed' (owner decision):
 * the permission was given and the subscription still failed, so falling back to 🔕 with nothing said reads
 * as a tap that did not land. The bell says the Settings card's `ENABLE_FAILED_LINE`, in the panel its
 * blocked tap uses. A stand-in trigger carries the heading, because the bell's own `data-cs-*` are the
 * BLOCKED panel's. The line is imported only when needed: notif-card-core.js is the Settings card's module
 * (it brings settings-status.js), and every page draws the bell.
 */
const ENABLE_FAILED_PANEL = Object.freeze({ dataset: Object.freeze({ csTitle: 'Couldn’t turn notifications on', csIcon: '🔕' }) });
/** …and one to turn them OFF that failed: the bell stays 🔔. */
const DISABLE_FAILED_PANEL = Object.freeze({ dataset: Object.freeze({ csTitle: 'Couldn’t turn notifications off', csIcon: '🔔' }) });

/**
 * What the info panel is headed when an OFF bell is tapped on the GitHub Pages mirror (owner decision).
 * Notifications are never turned on there (`enableNotifications` refuses; notif.js says why), so the tap does
 * not toggle: it says where they ARE turned on (`MIRROR_OFF_LINE`, notif-card-core.js),
 * imported when needed as `ENABLE_FAILED_LINE` is. An ON bell there still toggles: a device subscribed there
 * earlier must be able to stop.
 */
const MIRROR_OFF_PANEL = Object.freeze({ dataset: Object.freeze({ csTitle: 'Turn on at the app’s main address', csIcon: '🔕' }) });

/**
 * Whether this state, here, is an OFF bell on the Pages mirror — one whose tap explains rather than toggles.
 * @param {string|undefined} state
 * @returns {boolean}
 */
const mirrorOff = (state) => state !== 'on' && state !== 'loading' && state !== 'denied' && onPagesMirror();


/**
 * Wire the bell, if the drawer drew one, and hand back its refresh. The drawer's two collaborators keep the
 * names nav-panel.js gives them: a BLOCKED bell's tap closes the drawer visually (keeping its history entry)
 * and opens the info panel over it.
 * @param {{ currentPage: string, _closePanelVisualOnly: () => void, _openComingSoon: (triggerEl?: HTMLElement, overrideBody?: string) => void }} drawer
 * @returns {() => Promise<void>} re-read and repaint the bell — a no-op when it is not drawn
 */
export function wireNavBell({ currentPage, _closePanelVisualOnly, _openComingSoon }) {
    // Notification toggle — an in-panel action, so the panel stays open (a BLOCKED bell is the exception:
    // its tap explains itself in the info panel, nav-drawer-lightboxes.js).
    const bell      = /** @type {HTMLButtonElement|null} */ (document.getElementById('navNotifBell'));
    const bellIcon  = document.getElementById('navNotifIcon');
    let _bellBusy   = false;
    // A REFRESH ANSWERS ONLY IF NOTHING NEWER HAS STARTED. Each open starts a refresh it does not wait for,
    // and a tap during its read would be repainted, when it answered, with the state read BEFORE the tap (🔕
    // on a device just subscribed). Every refresh and every tap takes the next number, and a refresh paints
    // only while its number is current.
    // …AND NEVER WHILE A TAP IS IN FLIGHT, NOR AFTER ITS ANSWER: the drawer closed and reopened during a slow
    // toggle (up to ~8 s) starts a refresh with a HIGHER number than the tap's, whose read — begun before the
    // toggle settled — would paint the old 🔕 over the tap's 🔔. So a refresh that finds a tap in flight
    // after its first wait stands aside (`_bellBusy`): one that gets past it reads only once the tap has let
    // go, so it reads the tap's answer — and a tap that starts after that still makes it stale through the number.
    let _bellGen    = 0;

    /** Apply a state string to the toggle glyph and accessible name.
     * @param {any} state
     * @param {'on'|'off'|null} [turning] while a tap is in flight, which way it is going — from the state
     *   BEFORE the tap. "Checking…" is the name for both a tap and a first read (owner decision). */
    function _paintBell(state, turning = null) {
        if (!bell) return;
        const on = state === 'on';
        // While the real state is still resolving (up to ~8s for swReady), a neutral "working" glyph —
        // never 🔔, which only ever means genuinely on. Compact icon: the aria-label carries the state.
        if (bellIcon)  bellIcon.textContent  = state === 'loading' ? '🔄' : on ? '🔔' : '🔕';
        bell.dataset.notifState = state;
        // A TOGGLE SAYS ITS STATE ONCE: `aria-pressed` is the state, so the name stays "Notifications" (not
        // "on — tap to turn off, toggle button, pressed"). Checking and blocked are not on/off, so they drop
        // `aria-pressed` and say what they are; a blocked bell's name says its tap explains how to allow
        // them. An OFF bell on the Pages mirror is not a toggle either: its tap says where to turn them on.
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
     * Re-read and repaint the bell; a no-op when it is not rendered. peekNotifState (no side effects),
     * because repainting on every panel open must not write to Firestore: VAPID rotation and the record's
     * re-save run from getNotifState, which calendar-notif-prompt.js calls on a signed-in Calendar load and
     * notif-card.js once as Settings opens.
     */
    async function _refreshBell() {
        if (!bell) return;
        const gen = ++_bellGen;
        // NOT WHILE THE ACCOUNT BEHIND THE SESSION IS GONE: a tap then subscribed, the rules refused
        // the save and the bell flipped back to off unexplained. After the boot restore, so one in progress keeps it.
        const user = await currentUserAfterBoot(3000);
        if (gen !== _bellGen || _bellBusy) return;
        bell.hidden = !user;
        // A restore still running at 3s is not an account gone (48-hour review): bring it back when it lands.
        if (bell.hidden) { void currentUserAfterBoot().then(u => { if (u) void _refreshBell(); }); return; }
        const state = await peekNotifState();
        if (gen === _bellGen) _paintBell(state);
    }

    /**
     * Is the drawer the bell sits in still open? The info panel reuses the drawer's history entry, which a drawer
     * closed meanwhile has given up, so a panel opened then would stack on whatever is open now. Asked after every
     * wait: a toggle's answer, and the import of notif-card-core.js, which on a first visit is a network fetch.
     * @returns {boolean}
     */
    const drawerStillOpen = () => !bell?.closest?.('[aria-hidden="true"]');

    bell?.addEventListener('click', async () => {
        if (_bellBusy) return;
        const state = bell.dataset.notifState;
        // Browser-blocked: the browser will not ask again, so the tap SAYS where it is fixed, in the drawer's
        // info panel, as a document that cannot open does — under a 🔕 that looks exactly like "off", doing
        // nothing would leave "blocked" told to a screen reader only. Settings' card has each phone's own
        // steps. 'loading' is a no-op: toggling then would re-subscribe a device that may already be subscribed.
        if (state === 'denied') { _closePanelVisualOnly(); _openComingSoon(bell, blockedBellText(currentPage)); return; }
        if (state === 'loading') return;
        // OFF on the Pages mirror: say where they are turned on, rather than ask the
        // browser for a subscription notif.js would refuse anyway. Busy across the import, so a second tap waits.
        if (mirrorOff(state)) {
            _bellBusy = true;
            try {
                const { MIRROR_OFF_LINE } = await import('./notif-card-core.js');
                // The import is the first visit's network fetch, and the drawer can be closed while it lands.
                if (!drawerStillOpen()) return;
                _closePanelVisualOnly();
                _openComingSoon(/** @type {HTMLElement} */ (/** @type {unknown} */ (MIRROR_OFF_PANEL)), MIRROR_OFF_LINE);
            } catch (err) {
                console.warn('[Nav] Bell mirror panel failed:', err);
            } finally {
                _bellBusy = false;
            }
            return;
        }
        _bellBusy = true;
        _bellGen++;   // a refresh still reading from before this tap must not paint over it
        bell.dataset.notifState = 'loading';
        const turning = state === 'on' ? 'off' : 'on';
        _paintBell('loading', turning);   // repaint NOW — otherwise the old 🔔/"On" glyph shows through a slow toggle (up to 8s)
        bell.disabled = true;
        let failed = false;
        /** @type {string|null} */ let answer = null;
        try {
            answer = turning === 'off' ? await disableNotifications() : await enableNotifications();
            _paintBell(answer);
        } catch (err) {
            console.warn('[Nav] Bell toggle failed:', err);
            failed = true;
        } finally {
            bell.disabled = false;
            _bellBusy = false;
        }
        // Restore the real state if the toggle errored — once the tap has let go, or the refresh stands aside.
        if (failed) await _refreshBell();
        // Permission given, subscription not made: say so, as the blocked tap does (ENABLE_FAILED_PANEL,
        // above). A dismissed prompt ('off-default') and a refusal ('denied') are the member's own answers
        // and need no telling. Only while the drawer is still open: the panel reuses the drawer's history
        // entry, which a drawer closed during a slow toggle has given up — the bell's 🔕 says the rest when
        // it is next opened.
        // …and a turn-OFF the browser refused: still on, so still receiving.
        else if (answer === (turning === 'on' ? 'off-lapsed' : 'on') && drawerStillOpen()) {
            // Caught as the mirror panel's import is: offline on a first visit the fetch rejects, and an
            // uncaught rejection here would reach the error log as an app fault — the 🔕 already says it.
            try {
                const { ENABLE_FAILED_LINE, DISABLE_FAILED_LINE } = await import('./notif-card-core.js');
                if (!drawerStillOpen()) return;   // …and asked again once the import has landed
                _closePanelVisualOnly();
                _openComingSoon(/** @type {HTMLElement} */ (/** @type {unknown} */ (turning === 'on' ? ENABLE_FAILED_PANEL : DISABLE_FAILED_PANEL)), turning === 'on' ? ENABLE_FAILED_LINE : DISABLE_FAILED_LINE);
            } catch (err) {
                console.warn('[Nav] Bell enable-failed panel failed:', err);
            }
        }
    });

    return _refreshBell;
}
