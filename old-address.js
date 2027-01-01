// @ts-check
/**
 * old-address.js — a member who reached the app THROUGH the closed GitHub Pages address (owner: people were using
 * “We’ve moved” as their way in, never installing the new app and never moving their pay figures).
 *
 * THE ADDRESS IS OFF (January 2027) AND THEY STILL ARRIVE: a phone that has the old app keeps its own copy, whose “We’ve
 * moved” goes on opening there, Pay figures and all (OPERATIONS_RARE.md → "The Pages mirror — closed"). So this stays
 * until the Calendar's install notice goes, and goes with it.
 *
 * Owns: reading and remembering that arrival. That page's button carries `from=old`, or `from=old-pay` while Pay
 *   Calculator figures there are not known to be saved.
 * Does NOT own: what is said about it, which is the install notice (install-notice.js).
 *
 * KEPT ON THE DEVICE UNTIL ANSWERED, because a first visit may reload for an update before the notice opens; and taken
 * out of the address at once, so no bookmark or Home Screen copy carries it. EVERY page reads it as it starts
 * (page-start.js; the Calendar's notice itself), because an old bookmark may be of the Pay page. A guide loads no
 * module, so its ‹ carries the word on (guide-back.js).
 */
import { lsGet, lsSet, lsDel } from './ls.js';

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
