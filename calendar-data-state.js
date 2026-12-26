// @ts-check
/**
 * calendar-data-state.js — what the Calendar KNOWS about a month's overrides, and so what it may show.
 *
 * ── THE INVARIANT ──
 *   Cache absence is not evidence that no override exists.
 *
 * The base roster is computed locally, so it can always be drawn at once — and it is WRONG for anybody with annual
 * leave, an absence, a changed shift or an RDW, which live only in Firestore. Drawn before the overrides are known,
 * it is a finished-looking page that shows a member on leave the shift they are not working. A shimmer does not fix
 * that (it reads as *loading*, not *this may be wrong*), and nor may a FAILED read leave the base roster up.
 *
 * ── FOUR STATES, NONE COLLAPSING INTO ANOTHER ──
 *   unknown        nobody has looked. NOT "no overrides" — conflating the two is the bug.
 *   cached         a previously known state. Usable, but LABELLED: it may have been superseded.
 *   authoritative  a server read settled. The only state shown as current, and it ends when a NEWER check fails
 *                  (`noteCheckFailed`): "current" is a claim about the latest check.
 *   error          a read failed. The user can act on it, so it earns a Retry; `unknown` only earns a wait.
 *
 * Collapsing `cached` into `authoritative` loses the staleness warning; `error` into `unknown` loses the Retry.
 *
 * DELIBERATELY PURE: no DOM, no Firebase, no imports, so a Node test reaches every branch. The two that READ record
 * here (`calendar-overrides.js` a month's read, `calendar-initial-fetch.js` the first load's three);
 * `calendar-renderer.js` draws from it.
 */

/** @typedef {'unknown'|'cached'|'authoritative'|'error'} Knowledge */

/** How `cached` is labelled once its check has failed: the month, the leave panel and the document viewers alike. */
export const SAVED_COPY_WORDS = 'Saved copy — couldn’t check for changes';

/**
 * What the card says in place of a month, or a week, whose shifts may not be shown yet (CALENDAR_DATA.md 1): one card, in one
 * voice. NEVER "YOUR": it stands over a colleague's roster as often as the reader's own. And a failure says WHY they are held back.
 * @param {string} display `decideDisplay`'s answer @param {'month'|'week'} what
 * @returns {string} the words' HTML, every one of them this file's own
 */
export function withheldWords(display, what) {
    const [emoji, heading, body] = display === 'unavailable'
        ? ['⚠️', `Couldn’t check this ${what}`, `Annual leave, absences and shift changes couldn’t be loaded, so this ${what} isn’t shown: `
            + 'without them it could show the wrong shifts. If it keeps happening, check the signal, or tell the admin.']
        : ['⏳', `Checking this ${what}`, 'Loading annual leave, absences and shift changes.'];
    return `<div class="calendar-pending-emoji" aria-hidden="true">${emoji}</div><h2>${heading}</h2><p>${body}</p>`;
}

/** A month's key wherever one is kept: what is known of it, its claims, the stored copy. @param {number} year
 *  @param {number} month 0-indexed @returns {string} 'YYYY-MM' */
export function monthKey(year, month) { return `${year}-${String(month + 1).padStart(2, '0')}`; }

/** How well each month's override state is known. Keyed by `monthKey(year, month)`. */
const _knowledge = new Map();

/**
 * Rank a knowledge state; higher is better known. `error` outranks `unknown` so that a later no-op cannot turn a
 * failed month back into "still waiting"; it stays below `cached`, because holding real data beats holding none.
 * @param {Knowledge} k
 * @returns {number}
 */
function rank(k) {
    return k === 'authoritative' ? 3 : k === 'cached' ? 2 : k === 'error' ? 1 : 0;
}

/**
 * Record what is now known about a month — but never FORGET something better.
 * Monotonic on purpose: the boot fetch, a navigation fetch and a retry can settle in any order, and a late `cached`
 * must not re-hide a grid the user is reading. Only `noteCheckFailed()` and `forget()` downgrade.
 * @param {string[]|string} keys one or more `monthKey` values
 * @param {Knowledge} k
 */
export function noteKnowledge(keys, k) {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
        const cur = /** @type {Knowledge} */ (_knowledge.get(key) || 'unknown');
        if (rank(k) >= rank(cur)) _knowledge.set(key, k);
    }
}

/**
 * The NEWEST check of a month failed: `authoritative` → `cached`, and nothing else moves. Without this, a month read
 * at 09:00 and re-checked at 14:00 with no signal stays drawn as current, "As rostered" included. The grid is KEPT;
 * the claim to be current goes. `unknown` has nothing to label and `error` must keep its Retry: a "saved copy" label
 * on either would draw a base roster as though somebody once checked it.
 * ORDERING IS THE CALLER'S JOB, and it is the whole risk: a failure OLDER than the success it would overrule must
 * not get here. `calendar-overrides.js` knows the order the reads landed in, so it decides (`ensureOverridesCached`).
 * @param {string[]|string} keys one or more `monthKey` values
 */
export function noteCheckFailed(keys) {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
        if (_knowledge.get(key) === 'authoritative') _knowledge.set(key, 'cached');
    }
}

/**
 * How old a month known current may get before it is read again, when the page comes back into view and on a timer
 * while it stays there (CALENDAR_DATA.md 18; `calendar-initial-fetch.js` runs both). Kept in a module with no
 * imports so the Team View tip can state the worst case from it (`calendar-tips.js`).
 */
export const STALE_MONTH_MS = 10 * 60_000;

/**
 * Drop what was known about a month, so the next navigation re-reads it. Also used when access is lost: showing a
 * roster the session may no longer read is worse than showing nothing.
 * @param {string[]|string} [keys] omit to forget everything
 */
export function forget(keys) {
    if (keys === undefined) { _knowledge.clear(); return; }
    for (const key of Array.isArray(keys) ? keys : [keys]) _knowledge.delete(key);
}

/**
 * What is known about this month?
 * @param {string} key
 * @returns {Knowledge}
 */
export function knowledgeOf(key) {
    return /** @type {Knowledge} */ (_knowledge.get(key) || 'unknown');
}

/**
 * The WORST knowledge across a set of months. A week straddling two months is one surface, so the best, or the
 * first, would show a half-known week as settled.
 * @param {string[]} keys
 * @returns {Knowledge}
 */
export function worstKnowledge(keys) {
    if (!keys.length) return 'unknown';
    /** @type {Knowledge} */
    let worst = 'authoritative';
    for (const key of keys) {
        const k = knowledgeOf(key);
        if (rank(k) < rank(worst)) worst = k;
    }
    return worst;
}

/**
 * What may the Calendar show, given what it knows?
 *   'render'      the grid, as current
 *   'stale'       the grid, labelled as possibly out of date, with a retry
 *   'loading'     no grid — we do not yet know enough to draw one
 *   'unavailable' no grid — a failure the user can retry
 * The no-grid outcomes are the point: an instant grid is worth nothing if it shows a shift somebody is not working.
 * @param {Knowledge} knowledge
 * @returns {'render'|'stale'|'loading'|'unavailable'}
 */
export function decideDisplay(knowledge) {
    if (knowledge === 'authoritative') return 'render';
    if (knowledge === 'cached')        return 'stale';
    if (knowledge === 'error')         return 'unavailable';
    return 'loading';
}

/**
 * Is an actual ROSTER on screen? The page-ready metric's question. A withheld grid (`loading`, `unavailable`) is not
 * usable, and timing it would flatter the slowest loads.
 * @param {'render'|'stale'|'loading'|'unavailable'} display
 * @returns {boolean}
 */
export function showsRoster(display) { return display === 'render' || display === 'stale'; }
