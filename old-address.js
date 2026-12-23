// @ts-check
/**
 * old-address.js — a member who reached the app THROUGH the closed GitHub Pages address (owner, 23 Dec 2026: people were
 * using “We’ve moved” as their way in, never installing the new app and never moving their pay figures).
 *
 * Owns: reading and remembering that arrival. `moved.html`'s button carries `from=old`, or `from=old-pay` while Pay
 *   Calculator figures at that address are not known to be saved (mirror-gate.js, a classic script, holds its own copy of
 *   both words; mirror-gate.test.mjs holds them equal), and noting, at that address, that a copy of them was made.
 * Does NOT own: what is said about it — the Calendar's install notice (calendar-notices.js), which has every phone's
 *   steps already and shows again for each such arrival — nor the page at the old address (moved.html).
 *
 * KEPT ON THE DEVICE UNTIL ANSWERED, because a first visit may reload for an update before the notice opens; and taken
 * out of the address at once, so no bookmark or home-screen copy carries it. EVERY page reads it as it starts
 * (page-start.js; the Calendar's notice reads it itself), because an old bookmark may be of the Pay page. A guide loads no module, so its ‹ carries the word on
 * (guide-back.js).
 */
import { lsGet, lsSet, lsDel } from './ls.js';
import { OLD_PAY_SAVED } from './storage-keys.js';

const ARRIVED_KEY = 'myb_from_old_address';

/**
 * Did this member come in through the old address, and are pay figures still there? Reads the address once and keeps the
 * answer until `answeredOldAddress`.
 * @returns {{ pay: boolean } | null}
 */
export function cameFromOldAddress() {
    const url = new URL(window.location.href);
    const from = url.searchParams.get('from');
    if (from === 'old' || from === 'old-pay') {
        lsSet(ARRIVED_KEY, from);
        url.searchParams.delete('from');
        window.history.replaceState(window.history.state, '', url);
    }
    const kept = lsGet(ARRIVED_KEY);
    return kept ? { pay: kept === 'old-pay' } : null;
}

/** The notice was answered: say no more of it until the next arrival. */
export function answeredOldAddress() { lsDel(ARRIVED_KEY); }

/**
 * A pay backup was made. AT THE OLD ADDRESS that is what “We’ve moved” was asking for; anywhere else, nothing.
 * A DOWNLOAD ONLY STARTS (outside review of v30.70): the page never learns whether the file arrived, and one refused was
 * counted as a copy, so the reminder stopped with the figures saved nowhere. `started` changes what that page asks; only a
 * copy known to have landed ends the reminder at the new address.
 * @param {boolean} atOldAddress notif.js → onPagesMirror, handed in: importing it here would bring Firebase
 * @param {'1'|'started'} [how]
 */
export function notePayCopySaved(atOldAddress, how = '1') {
    if (atOldAddress && lsGet(OLD_PAY_SAVED) !== '1') lsSet(OLD_PAY_SAVED, how);
}
