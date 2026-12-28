// @ts-check
/**
 * settings-install-card.js — the Settings page's "Install on this device" card, and the hold on the browser's install
 * offer that feeds it.
 *
 * Two exports at two moments: `captureInstallOffer` runs at page START, before the sign-in wait, because Chromium
 * fires `beforeinstallprompt` once and early; `initDeviceCard` runs once the cards are wired, and adopts whatever was
 * caught. WHEN installing is a to-do rather than an offer is `installNeed` (settings-status.js).
 */

import { getSession } from './session.js';
import { isIOS, isStandalone } from './display-mode.js';
import { installNeed } from './settings-status.js';
import { landOnPlace } from './card-collapse.js';

/**
 * Hold the browser's install offer until the Device card can use it.
 * @returns {{ event: any, onChange: null | (() => void) }}
 */
export function captureInstallOffer() {
    /** @type {{ event: any, onChange: null | (() => void) }} */
    const offer = { event: null, onChange: null };
    window.addEventListener('beforeinstallprompt', (e) => {
        // Chrome's own mini-infobar is suppressed only for a member ALREADY signed in, for whom the card is about to
        // offer the install; for a signed-out visitor that would take Chrome's offer away and put nothing in its
        // place. The event is KEPT either way: an in-place sign-in still gets its install row, and `prompt()` works
        // on an event whose default was not prevented.
        if (getSession()) e.preventDefault();
        offer.event = e;
        offer.onChange?.();
    });
    return offer;
}

/**
 * The conditional "Install on this device" card (owner). It appears only while there is an install to offer. On
 * Android the offer is Chromium's `beforeinstallprompt` (never on WebKit, never inside an installed PWA), single-use,
 * so the card goes when it is spent or on `appinstalled`. On an iPhone the card states the taps and, since the Home
 * Screen app keeps storage of its own, what does NOT come with the install: the sign-in, and the pay figures.
 * @param {(state: import('./settings-status.js').CardState, chip?: string) => void} report
 * @param {{ event: any, onChange: null | (() => void) }} offer
 * @param {{ shown: boolean, held: boolean }} payFigures whether this member has the Pay Calculator, and figures in it here
 */
export function initDeviceCard(report, offer, payFigures) {
    const row   = document.getElementById('deviceCard');
    const btn   = /** @type {HTMLElement|null} */ (document.getElementById('installBtn'));
    const steps = /** @type {HTMLElement|null} */ (document.getElementById('installSteps'));
    // A card whose markup is missing must still report, or the summary says "Checking…" for ever.
    if (!row || !btn || !steps) { report('n/a'); return; }

    const installed = isStandalone();

    // **The report is synchronous and definite, and that is load-bearing.** The summary waits on every card, so a
    // state that only arrived with `beforeinstallprompt` would leave a browser that never fires it on "Checking your
    // settings…" for ever.
    const need = installNeed({ ios: isIOS(), installed });
    report(need.state, need.chip);

    if (need.steps) {
        btn.hidden   = true;         // WebKit fires no event, so there is nothing to press
        const iosLine = document.getElementById('installNoteIos');   // …and here installing is what notifications need
        if (iosLine) iosLine.hidden = false;
        steps.hidden = false;        // say what to tap instead
        // …starting with the figures, where there are any: the Home Screen app keeps its own storage.
        const payStep = document.getElementById('installStepPay');
        if (payStep) payStep.hidden = !payFigures.held;
        row.hidden   = false;
    }

    const payLine = document.getElementById('installNotePay');   // nothing about pay to somebody it does not price
    if (payLine) payLine.hidden = !payFigures.shown;

    /** The card has nothing left to offer: it goes, and the keyboard's place in it goes to the card above. */
    const leave = () => {
        const here = row.contains(document.activeElement);
        row.hidden = true;
        if (here) document.getElementById('notifChevron')?.focus();
    };

    /** @type {any} */
    let deferred = null;
    // It may already have fired.
    const adopt = () => {
        if (installed || !offer.event) return;
        deferred = offer.event;
        offer.event = null;          // single-use, like the prompt it holds
        row.hidden = false;          // …but still 'n/a': an offer, not a to-do
    };
    offer.onChange = () => { adopt(); landOnPlace(); };   // somebody sent here by the menu's search is waiting for it
    adopt();
    window.addEventListener('appinstalled', () => { deferred = null; leave(); });
    btn.addEventListener('click', () => {
        const p = deferred;
        deferred = null;             // a spent prompt cannot be shown again
        leave();
        if (!p) return;
        // A throw or a rejection (Chromium's prompt() returns a promise), which uncaught would reach the error log as
        // an app fault.
        try { Promise.resolve(p.prompt()).catch(() => {}); } catch { /* the browser withdrew it */ }
    });
}
