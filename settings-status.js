// @ts-check
/**
 * settings-status.js — IS THIS ACCOUNT AND THIS DEVICE SET UP, AND WHAT IS LEFT?
 *
 * Owns: what each Settings card's state MEANS — the chip it wears, whether it opens itself, and
 *   the one line at the top of the page that answers the question people actually arrive with.
 * Does NOT own: any read. Nothing here touches Firestore, localStorage, the Notification API or
 *   the DOM. Each card reports its own state as its own data lands.
 * Edit here for: a new card, a new state, or the words either wears.
 *
 * ── WHY IT RUNS NO READS ──────────────────────────────────────────────────────────────────────
 *
 * Same discipline as `operations-attention.js`, and for the same reason: an index that fetches its
 * own copy of the data can disagree with the card beside it, and then two things on one screen
 * state different facts about the same setting. The card owns the read; this owns the meaning.
 *
 * ── THE RULE THAT MAKES THE SUMMARY WORTH ANYTHING ────────────────────────────────────────────
 *
 * **Silence is not success.** Three of the four states arrive asynchronously — the work email and
 * the password status from Firestore, the notification permission from the browser — so at first
 * paint the page knows nothing, and a summary that says "You're all set" from an empty report set
 * would be reassuring, instant and wrong. It is the exact failure `operations-attention.js` was
 * written to avoid ("an unreported card is unknown, never zero"), arriving on a different page.
 *
 * So `unknown` is a state with a name, it OUTRANKS every answer, and while any card holds it the
 * summary says it is still checking. A failed read is `error`, which also never reads as OK: it
 * opens the card, because a member who cannot be told whether their password is set should be
 * looking at the form rather than at a tick.
 *
 * ── THE ORDER IS DECLARED, NOT OBSERVED ───────────────────────────────────────────────────────
 *
 * `CARD_ORDER` fixes the sequence of the to-do list. It would be easier to list them as they
 * report, and that would reorder the line between page loads depending on which network answer
 * came back first — a list that shuffles reads as a list that is describing something changing.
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
 * Password first: it is the security migration, and the one with a deadline behind it. Then the
 * work email, which is what makes a future self-service reset possible. Then `install`, and
 * notifications last — a missing notification is an inconvenience, not an account problem.
 * `pay-data` is deliberately ABSENT: it has no wrong state, so it can never be a to-do and can
 * never delay "all set".
 *
 * ── WHY `install` IS HERE, AND WHY IT IS ALMOST ALWAYS `n/a` ──────────────────────────────────
 *
 * Installing is normally an OFFER, not a to-do: an Android member who never installs loses
 * nothing this page speaks for. Naming it as a thing to finish on every device would be the false
 * alarm this module's tests are organised around.
 *
 * On an iPhone in a browser it is different, and the difference is a real dependency rather than
 * a preference: WebKit gives a web page no push at all until it is on the Home Screen. So
 * notifications there report `n/a` — correctly, this device cannot do it — and the summary used
 * to close over that with "✓ You're all set", hiding the one instruction that would change the
 * answer (v22.39 external review). The card reports `action` in exactly that case and `n/a`
 * everywhere else, so it is the DEPENDENCY that is named, never the offer.
 */
export const CARD_ORDER = ['password', 'work-email', 'install', 'notifications'];

/** What each card's `action` state asks the member to DO. Imperative, and short enough to sit in a
 *  list of three on a 360px phone.
 *  @type {Record<string, string>} */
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
 * Anything the member has to look at: a to-do, a block, or a read that failed. `unknown` does NOT
 * open — the page is still deciding, and a card that opens and then shuts again as the answer
 * lands is worse than one that opens once, late.
 *
 * @param {CardState} state
 * @returns {boolean}
 */
export function shouldOpen(state) {
    return state === 'action' || state === 'blocked' || state === 'error';
}

/**
 * Is installing a thing to FINISH on this device, and where is the app added from?
 *
 * In exactly one case: an iPhone in a browser, where WebKit gives a page no push until it is on the
 * Home Screen (`CARD_ORDER` above). Everywhere else installing is an offer, and `n/a`.
 *
 * ── THE PAGES MIRROR (Nov 2026 review) ────────────────────────────────────────────────────────
 *
 * An iPhone on the GitHub Pages mirror reported `n/a` too, because the app is never installed FROM
 * the mirror — it would pin the member to the address staff are moving off. But it cannot receive a
 * notification there either, so with nothing else outstanding the summary said "✓ You're all set"
 * to a phone that will never be told anything: the outcome this module was written to remove, on
 * the address about half the staff still use. It is a to-do there too (review decision, 10 November 2026), and
 * the steps start at the main address instead (`from: 'main-address'`).
 *
 * ── THE CHIP IS DECIDED HERE TOO (settings review, Nov 2026) ─────────────────────────────────
 *
 * The card gained the status chip its siblings wear, and the chip's colour is its STATE
 * (settings-app.js → reportSetting), so it is amber exactly when the summary lists the to-do and
 * neutral on an offer. Its words come with the state, from here, so no second rule can disagree.
 *
 * @param {{ ios: boolean, installed: boolean, onMirror: boolean }} device
 * @returns {{ state: CardState, from: null|'here'|'main-address', chip: string }} `from` is where the
 *   steps start, null when there are no steps to show; `chip` is the card header's words.
 */
export function installNeed({ ios, installed, onMirror }) {
    if (installed) return { state: 'n/a', from: null, chip: 'Installed' };
    if (!ios) return { state: 'n/a', from: null, chip: 'Not installed' };
    return { state: 'action', from: onMirror ? 'main-address' : 'here', chip: 'Not installed' };
}

/** Where each to-do LEADS: the card that fixes it, by its element id in settings.html (desktop audit,
 *  7 Nov 2026). The strip's items are links to these — a list of things to finish that leads nowhere
 *  leaves the member to go and find each card. settings-status.test.mjs holds every id to the page.
 *  @type {Record<string, string>} */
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
        // The headline counts the to-dos. A card whose read FAILED is not one of them, but returning
        // the list without it hid the failure behind "1 thing to finish" — the same reassurance by
        // silence as below, so it joins the list as its own line, leading to the first such card.
        const count = items.length;
        if (failed) { items.push(UNCHECKED_LABEL); ids.push(failed); }
        return {
            tone: 'todo',
            headline: count === 1 ? '1 thing to finish' : `${count} things to finish`,
            items, ids, cards: ids.map(id => TODO_CARD[id] || ''),
        };
    }

    // Everything reported, nothing outstanding — but a card whose read FAILED has not told us it is
    // fine, it has told us nothing. Saying "all set" over the top of that is the same lie as saying
    // it over silence, arriving one step later.
    if (failed) {
        return { tone: 'error', headline: 'Some settings couldn’t be checked — check your connection, then reopen Settings.', ...none };
    }

    return { tone: 'all-set', headline: '✓ You’re all set', ...none };
}
