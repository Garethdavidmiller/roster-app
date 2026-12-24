// @ts-check
/**
 * old-address.js — a member who reached the app THROUGH the closed GitHub Pages address (owner: people were using
 * “We’ve moved” as their way in, never installing the new app and never moving their pay figures).
 *
 * Owns: reading and remembering that arrival. `moved.html`'s button carries `from=old`, or `from=old-pay` while Pay
 *   Calculator figures there are not known to be saved (mirror-gate.js, a classic script, holds its own copy of both
 *   words; mirror-gate.test.mjs holds them equal). And noting, at that address, that a copy of them was made.
 * Does NOT own: what is said about it, which is the Calendar's install notice (install-notice.js) and moved.html.
 *
 * KEPT ON THE DEVICE UNTIL ANSWERED, because a first visit may reload for an update before the notice opens; and taken
 * out of the address at once, so no bookmark or Home Screen copy carries it. EVERY page reads it as it starts
 * (page-start.js; the Calendar's notice itself), because an old bookmark may be of the Pay page. A guide loads no
 * module, so its ‹ carries the word on (guide-back.js).
 */
import { lsGet, lsSet, lsDel } from './ls.js';
import { OLD_PAY_SAVED } from './storage-keys.js';

const ARRIVED_KEY = 'myb_from_old_address';

/**
 * Did this member come in through the old address, and are pay figures still there? Kept until `answeredOldAddress`.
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

/** Their pay figures were restored here from a backup, so the notice must not say they have not moved. */
export function payFiguresArrived() { if (lsGet(ARRIVED_KEY) === 'old-pay') lsSet(ARRIVED_KEY, 'old'); }

/** The notice was answered: say no more of it until the next arrival. */
export function answeredOldAddress() { lsDel(ARRIVED_KEY); }

/**
 * A pay backup was made. AT THE OLD ADDRESS that is what “We’ve moved” was asking for; anywhere else, nothing.
 * A DOWNLOAD ONLY STARTS, and text on the clipboard is gone at the next copy: the page never learns whether either was
 * kept, so both are `started`, which changes what that page asks. Only a copy known to have landed ('1') ends the
 * reminder at the new address. THE LATEST COPY SPEAKS: the note is the browser's, not a member's, so one colleague's
 * saved copy must not silence the reminder over the next one's.
 * @param {boolean} atOldAddress notif.js → onPagesMirror, handed in: importing it here would bring Firebase
 * @param {'1'|'started'} [how]
 */
export function notePayCopySaved(atOldAddress, how = '1') {
    if (atOldAddress) lsSet(OLD_PAY_SAVED, how);
}

/** Was a copy begun here, and nobody has said it was kept? @param {boolean} atOldAddress as above */
export const payCopyBegun = atOldAddress => atOldAddress && lsGet(OLD_PAY_SAVED) === 'started';
