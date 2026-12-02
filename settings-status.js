// @ts-check
/**
 * settings-status.js — IS THIS ACCOUNT AND THIS DEVICE SET UP, AND WHAT IS LEFT?
 *
 * Owns: what each Settings card's state MEANS — the chip it wears, whether it opens itself, and the one line
 * at the top of the page that answers the question people arrive with.
 * Does NOT own: any read. Nothing here touches Firestore, localStorage, the Notification API or the DOM; each
 * card reports its own state as its data lands.
 * Edit here for: a new card, a new state, or the words either wears.
 *
 * WHY IT RUNS NO READS: as `operations-attention.js` — an index that fetches its own copy of the data can
 * disagree with the card beside it. The card owns the read; this owns the meaning.
 *
 * **Silence is not success.** Three of the four states arrive asynchronously, so at first paint the page
 * knows nothing, and "You're all set" from an empty report set would be reassuring, instant and wrong ("an
 * unreported card is unknown, never zero"). So `unknown` is a named state that OUTRANKS every answer, and
 * while any card holds it the summary says it is still checking. A failed read is `error`, which never reads
 * as OK either: it opens the card.
 *
 * THE ORDER IS DECLARED, NOT OBSERVED: `CARD_ORDER` fixes the to-do list's sequence, so it does not reshuffle
 * between loads with whichever network answer came back first.
 *
 * Tested by settings-status.test.mjs.
 */

/**
 * @typedef {'ok'|'action'|'blocked'|'error'|'unknown'|'n/a'} CardState
 *   ok       — configured, nothing to do.
 *   action   — the member can fix this here, now.
 *   blocked  — the member cannot fix it here (notifications denied at the OS/browser level); it
 *              still needs saying, but "Turn on notifications" would be a lie about what happens.
 *   error    — the read failed. NOT ok, and not a to-do either: nothing was learnt.
 *   unknown  — not reported yet. Outranks everything.
 *   n/a      — this card cannot be in a good or bad state on this device (notifications are
 *              unsupported; pay data is informational). Excluded from the summary entirely.
 */

/**
 * The cards the summary speaks for, in the order their to-dos are listed.
 *
 * Password first (the security migration, with a deadline behind it), then the work email (what makes a
 * future self-service reset possible), then `install`, and notifications last — an inconvenience, not an
 * account problem. `pay-data` is deliberately ABSENT: it has no wrong state, so it can never be a to-do or
 * delay "all set".
 *
 * ── WHY `install` IS HERE, AND WHY IT IS ALMOST ALWAYS `n/a` ──────────────────────────────────
 *
 * Installing is normally an OFFER, not a to-do: naming it as one on every device would be a false alarm. On
 * an iPhone in a browser it is a real dependency: WebKit gives a page no push until it is on the Home Screen,
 * so notifications there report `n/a`, and "✓ You're all set" would hide the one instruction that changes the
 * answer. The card reports `action` in exactly that case and `n/a` everywhere else, so it is the DEPENDENCY
 * that is named, never the offer.
 */
export const CARD_ORDER = ['password', 'work-email', 'install', 'notifications'];

/**
 * What each card's `action` state asks the member to DO. Imperative, and short enough for a list of three on
 * a 360px phone.
 *  @type {Record<string, string>}
 */
const TODO_LABEL = {
    'password':      'Set your own password',
    'work-email':    'Save your work email',   // the button's own word
    'install':       'Add the roster to your Home Screen',
    'notifications': 'Turn on notifications',
};

/** The line a failed read adds to a list of to-dos (`summarise`). */
const UNCHECKED_LABEL = 'Some settings couldn’t be checked.';

/** What a `blocked` card says instead — the member cannot do the thing the to-do would name.
 *  @type {Record<string, string>} */
const BLOCKED_LABEL = {
    'notifications': 'Notifications are blocked on this device',
};

/**
 * Does this state mean the card should open itself?
 *
 * Anything the member has to look at: a to-do, a block, or a read that failed. `unknown` does NOT open — a
 * card that opens and then shuts as the answer lands is worse than one that opens once, late.
 * @param {CardState} state
 * @returns {boolean}
 */
export function shouldOpen(state) {
    return state === 'action' || state === 'blocked' || state === 'error';
}

/**
 * Is installing a thing to FINISH on this device, and where is the app added from?
 *
 * In exactly one case: an iPhone in a browser, where WebKit gives a page no push until it is on the Home
 * Screen (`CARD_ORDER` above). Everywhere else installing is an offer, and `n/a`.
 *
 * THE PAGES MIRROR: an iPhone there cannot receive a notification either, and the app is never installed FROM
 * the mirror (it would pin the member to the address being left). So it is a to-do there too (review
 * decision, 10 November 2026), and the steps start at the main address (`from: 'main-address'`) — or the
 * summary says "all set" to a phone that will never be told anything.
 *
 * THE CHIP IS DECIDED HERE TOO: its colour is its STATE (settings-app.js → reportSetting), amber exactly when
 * the summary lists the to-do and neutral on an offer, and its words come with the state, so no second rule
 * can disagree.
 * @param {{ ios: boolean, installed: boolean, onMirror: boolean }} device
 * @returns {{ state: CardState, from: null|'here'|'main-address', chip: string }} `from` is where the
 *   steps start, null when there are no steps to show; `chip` is the card header's words.
 */
export function installNeed({ ios, installed, onMirror }) {
    if (installed) return { state: 'n/a', from: null, chip: 'Installed' };
    if (!ios) return { state: 'n/a', from: null, chip: 'Not installed' };
    return { state: 'action', from: onMirror ? 'main-address' : 'here', chip: 'Not installed' };
}

/**
 * Where each to-do LEADS: the card that fixes it, by its element id in settings.html, so the strip's items
 * are links rather than a list that leads nowhere. settings-status.test.mjs holds every id to the page.
 *  @type {Record<string, string>}
 */
const TODO_CARD = {
    'password':      'passwordCard',
    'work-email':    'contactCard',
    'install':       'deviceCard',
    'notifications': 'notificationsCard',
};

/**
 * The summary line for the top of the page.
 *
 * @param {Record<string, CardState>} states card id → state. A card missing from this map is
 *   `unknown`, which is the whole point: nothing has to remember to report "not yet".
 * @returns {{ tone: 'checking'|'all-set'|'todo'|'error', headline: string, items: string[],
 *             ids: string[], cards: string[] }}
 *   `items` names what is outstanding, in `CARD_ORDER`, then — when a card's read failed — one
 *   `UNCHECKED_LABEL` line. Empty unless tone is 'todo'. `ids` is the card each item is about and
 *   `cards` that card's element id (`TODO_CARD`), item for item. The headline counts the to-dos only.
 */
export function summarise(states) {
    const at = /** @param {string} id */ id => states[id] ?? 'unknown';
    const none = { items: [], ids: [], cards: [] };

    // Unknown outranks every other answer. Not "optimistically all set until proven otherwise":
    // the reassurance is the thing being got wrong, so it has to be the thing that waits.
    if (CARD_ORDER.some(id => at(id) === 'unknown')) {
        return { tone: 'checking', headline: 'Checking your settings…', ...none };
    }

    const ids = CARD_ORDER.filter(id => at(id) === 'action' || at(id) === 'blocked');
    const items = ids.map(id => (at(id) === 'blocked' ? BLOCKED_LABEL[id] : TODO_LABEL[id]) || id);
    const failed = CARD_ORDER.find(id => at(id) === 'error');

    if (items.length) {
        // The headline counts the to-dos. A card whose read FAILED is not one, but leaving it out hid the
        // failure behind "1 thing to finish", so it joins the list as its own line, leading to the first such
        // card.
        const count = items.length;
        if (failed) { items.push(UNCHECKED_LABEL); ids.push(failed); }
        return {
            tone: 'todo',
            headline: count === 1 ? '1 thing to finish' : `${count} things to finish`,
            items, ids, cards: ids.map(id => TODO_CARD[id] || ''),
        };
    }

    // Nothing outstanding — but a card whose read FAILED has told us nothing. "All set" over that is the same
    // lie as over silence.
    if (failed) {
        return { tone: 'error', headline: 'Some settings couldn’t be checked — check your connection, then reopen Settings.', ...none };
    }

    return { tone: 'all-set', headline: '✓ You’re all set', ...none };
}
