// @ts-check
/**
 * settings-status.js — IS THIS ACCOUNT AND THIS DEVICE SET UP, AND WHAT IS LEFT?
 *
 * Owns: what each Settings card's state MEANS — the chip it wears, whether it opens itself, and the one line at the
 * top of the page.
 * Does NOT own: any read. Nothing here touches Firestore, localStorage, the Notification API or the DOM. Each card
 * reports its own state as its data lands: an index with its own copy of the data can disagree with the card beside
 * it.
 * Edit here for: a new card, a new state, or the words either wears.
 *
 * **Silence is not success.** Three of the four states arrive asynchronously, so "You're all set" from an empty
 * report set would be instant and wrong. So `unknown` is a named state that OUTRANKS every answer, and while any card
 * holds it the summary says it is still checking. A failed read is `error`, which never reads as OK either: it opens
 * the card.
 *
 * THE ORDER IS DECLARED, NOT OBSERVED: `CARD_ORDER` fixes the to-do list's sequence, so it does not reshuffle with
 * whichever answer came back first.
 */

/**
 * @typedef {'ok'|'action'|'blocked'|'error'|'unknown'|'n/a'} CardState
 *   ok       — configured, nothing to do.
 *   action   — the member can fix this here, now.
 *   blocked  — the member cannot fix it here (notifications denied at the OS/browser level), so
 *              "Turn on notifications" would be a lie; it still needs saying.
 *   error    — the read failed. NOT ok, and not a to-do either: nothing was learnt.
 *   unknown  — not reported yet. Outranks everything.
 *   n/a      — cannot be in a good or bad state on this device. Excluded from the summary entirely.
 */

/**
 * The cards the summary speaks for, in the order their to-dos are listed: password first, then the work email (what
 * makes a future self-service reset possible; until then it is never `action`, settings-email-card.js), then `install`,
 * and notifications last, an inconvenience. `pay-data` is deliberately ABSENT: it has no wrong state, so it can never be a to-do or delay "all set".
 *
 * ── WHY `install` IS HERE, AND ALMOST ALWAYS `n/a` ──
 * Installing is normally an OFFER, and naming it as a to-do on every device would be a false alarm. On an iPhone in a
 * browser it is a real dependency: WebKit gives a page no push until it is on the Home Screen, so notifications there
 * report `n/a`, and "✓ You're all set" would hide the one instruction that changes the answer. The card reports
 * `action` in exactly that case.
 */
export const CARD_ORDER = ['password', 'work-email', 'install', 'notifications'];

/**
 * What each card's `action` state asks the member to DO: imperative, and short enough for a list of three on a 360px
 * phone.
 * @type {Record<string, string>}
 */
const TODO_LABEL = {
    'password':      'Set your own password',
    'work-email':    'Save your work email',   // the button's own word
    'install':       'Add the roster to your Home Screen',
    'notifications': 'Turn on notifications',
};

/** The line a failed read adds to a list of to-dos. */
const UNCHECKED_LABEL = 'Some settings couldn’t be checked.';

/** What a `blocked` card says instead. @type {Record<string, string>} */
const BLOCKED_LABEL = {
    'notifications': 'Notifications are blocked on this device',
};

/**
 * Does this state mean the card should open itself? Anything the member has to look at. `unknown` does NOT open: a
 * card that opens and then shuts as the answer lands is worse than one that opens once, late.
 * @param {CardState} state
 * @returns {boolean}
 */
export function shouldOpen(state) {
    return state === 'action' || state === 'blocked' || state === 'error';
}

/**
 * Is installing a thing to FINISH on this device? Only on an iPhone in a browser (`CARD_ORDER`). Everywhere else it
 * is an offer, and `n/a`.
 *
 * THE CHIP IS DECIDED HERE TOO: its words come with the state, which is also its colour (settings-app.js →
 * reportSetting), so no second rule can disagree.
 * @param {{ ios: boolean, installed: boolean }} device
 * @returns {{ state: CardState, steps: boolean, chip?: string }} `steps`: whether the card states the taps
 *   (there is no install button to press); `chip` is the card header's words. None once installed: there is no card.
 */
export function installNeed({ ios, installed }) {
    if (installed) return { state: 'n/a', steps: false };
    if (!ios) return { state: 'n/a', steps: false, chip: 'Not installed' };
    return { state: 'action', steps: true, chip: 'Not installed' };
}

/**
 * Where each to-do LEADS: its card's element id in settings.html. settings-status.test.mjs holds every id to the
 * page.
 * @type {Record<string, string>}
 */
const TODO_CARD = {
    'password':      'passwordCard',
    'work-email':    'contactCard',
    'install':       'deviceCard',
    'notifications': 'notificationsCard',
};

/**
 * The summary line for the top of the page.
 * @param {Record<string, CardState>} states card id → state. A card missing from this map is `unknown`: nothing has
 *   to remember to report "not yet".
 * @returns {{ tone: 'checking'|'all-set'|'todo'|'error', headline: string, items: string[],
 *             ids: string[], cards: string[] }}
 *   `items` names what is outstanding, in `CARD_ORDER`, then, when a card's read failed, one `UNCHECKED_LABEL` line.
 *   Empty unless tone is 'todo'. `ids` is the card each item is about and `cards` its element id, item for item. The
 *   headline counts the to-dos only.
 */
export function summarise(states) {
    const at = /** @param {string} id */ id => states[id] ?? 'unknown';
    const none = { items: [], ids: [], cards: [] };

    // Unknown outranks every other answer: the reassurance is the thing that must not be wrong, so it waits.
    if (CARD_ORDER.some(id => at(id) === 'unknown')) {
        return { tone: 'checking', headline: 'Checking your settings…', ...none };
    }

    const ids = CARD_ORDER.filter(id => at(id) === 'action' || at(id) === 'blocked');
    const items = ids.map(id => (at(id) === 'blocked' ? BLOCKED_LABEL[id] : TODO_LABEL[id]) || id);
    const failed = CARD_ORDER.find(id => at(id) === 'error');

    if (items.length) {
        // A card whose read FAILED is not a to-do, but leaving it out hides the failure, so it joins the list as its
        // own line, leading to the first such card.
        const count = items.length;
        if (failed) { items.push(UNCHECKED_LABEL); ids.push(failed); }
        return {
            tone: 'todo',
            headline: count === 1 ? '1 thing to finish' : `${count} things to finish`,
            items, ids, cards: ids.map(id => TODO_CARD[id] || ''),
        };
    }

    // A card whose read FAILED has told us nothing, so "all set" over it is a lie.
    if (failed) {
        return { tone: 'error', headline: 'Some settings couldn’t be checked — check your connection, then reopen Settings.', ...none };
    }

    return { tone: 'all-set', headline: '✓ You’re all set', ...none };
}
