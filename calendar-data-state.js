// @ts-check
/**
 * calendar-data-state.js — what the Calendar KNOWS about a month's overrides, and what it is therefore
 * allowed to show.
 *
 * ── THE INVARIANT ──────────────────────────────────────────────────────────────────────────────
 *
 *   Cache absence is not evidence that no override exists.
 *
 * That sentence is the whole module. The base roster is a rotating pattern computed locally, so it can always
 * be drawn instantly — and it is WRONG for anybody with annual leave, an absence, a changed shift or an RDW,
 * which live only in Firestore. Drawn before the override state is known, it is a page that looks finished
 * and is lying: a member on leave sees the shift they are not working, in the app's own house style, with
 * nothing outstanding. A device with no cache has nothing for phase 1 to paint, and a shimmer
 * (`.calendar-fetching`) reads as *loading*, not as *this may be wrong*; nor may a FAILED read leave the base
 * roster up beside a "Couldn't update" chip.
 *
 * ── FOUR STATES, AND WHY NOT THREE ─────────────────────────────────────────────────────────────
 *
 *   unknown        nobody has looked. NOT the same as "no overrides" — conflating the two is the bug.
 *   cached         we hold a previously-known effective state for this month. Usable, but it may
 *                  have been superseded, so it must be LABELLED rather than presented as current.
 *   authoritative  a server read settled for this month. The only state shown as current — and it
 *                  stops being true when a NEWER check of the month fails (`noteCheckFailed`),
 *                  because "current" is a claim about the latest check, not a read that once worked.
 *   error          a read was attempted and failed. Distinct from `unknown` because the user can
 *                  act on it: it earns a Retry, where `unknown` only earns a wait.
 *
 * Collapsing `cached` into `authoritative` loses the staleness warning; collapsing `error` into `unknown`
 * loses the Retry. Both look harmless and remove the two things a person at a barrier or reading their shift
 * on a phone actually needs.
 *
 * ── DELIBERATELY PURE ──────────────────────────────────────────────────────────────────────────
 * No DOM, no Firebase, no imports: the decision is the part worth testing exhaustively and the part that must
 * not drift, so a Node test reaches every branch. The wiring stays with the modules that own those jobs
 * (`calendar-overrides.js` records, `calendar-app.js` paints), so the coordinator does not grow.
 */

/** @typedef {'unknown'|'cached'|'authoritative'|'error'} Knowledge */

/** How well each month's override state is known. Keyed by `monthKey(year, month)`. */
const _knowledge = new Map();

/**
 * Rank a knowledge state. Higher is better-known.
 * `error` outranks `unknown` deliberately: both mean "not current", but an error is one the user can DO
 * something about, and a failed month must not be downgraded to "still waiting" by a later no-op. It stays
 * below `cached`, because holding real data beats holding none.
 * @param {Knowledge} k
 * @returns {number}
 */
function rank(k) {
    return k === 'authoritative' ? 3 : k === 'cached' ? 2 : k === 'error' ? 1 : 0;
}

/**
 * Record what is now known about a month — but never FORGET something better.
 * Monotonic on purpose: the three-month boot fetch, a per-month navigation fetch and a manual retry can all
 * be outstanding and settle in any order, and a late `cached` after an `authoritative` must not walk the
 * month backwards and re-hide a grid the user is reading. Downgrading is only ever explicit, by the two
 * functions below: `noteCheckFailed()` (a newer check failed) and `forget()` (access went, or a retry starts again).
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
 * The NEWEST check of a month failed, so what was current is now only the last-known copy (10 Nov 2026,
 * external review F1).
 * `authoritative` → `cached`, and nothing else moves. `noteKnowledge` is monotonic, so without this a month
 * read at 09:00 and re-checked at 14:00 with no signal stayed drawn as current — "As rostered" included — and
 * the "Saved copy — couldn't check for changes" label was never reached. The grid is KEPT (that is what
 * `cached` is for); the claim to be current goes.
 * Only `authoritative` is touched: `cached` is already this answer, `unknown` has nothing to label, and
 * `error` must keep its Retry — a "saved copy" label on either would draw a base roster as though somebody
 * once checked it.
 * ORDERING IS THE CALLER'S JOB, and it is the whole risk: a failure OLDER than the success it would overrule
 * must not get here, or a slow, superseded read un-confirms a month the server has just answered for.
 * `calendar-overrides.js` owns the order the reads were issued and landed in, so it decides
 * (`ensureOverridesCached`); this module only records the verdict.
 * @param {string[]|string} keys one or more `monthKey` values
 */
export function noteCheckFailed(keys) {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
        if (_knowledge.get(key) === 'authoritative') _knowledge.set(key, 'cached');
    }
}

/**
 * How old a month known current may get before it is read again — when the page comes back into view, and on a
 * timer while it stays in view (CALENDAR_DATA.md 18; `calendar-initial-fetch.js` runs both). Here, in a module that
 * imports nothing, so the Team View tip can state the worst case from it (`calendar-tips.js`).
 */
export const STALE_MONTH_MS = 10 * 60_000;

/**
 * Drop what was known about a month, so the next navigation re-reads it — the other legitimate downgrade,
 * used when access is lost: showing a roster the session may no longer read would be worse than showing nothing.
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
 * The WORST knowledge across a set of months: a view is only as trustworthy as its least-known month. A week
 * straddling two months is one surface, and if either month is unknown the whole week is; the best, or the
 * first, would render a half-known week as settled.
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
 *
 *   'render'      the grid, as current
 *   'stale'       the grid, explicitly labelled as possibly out of date, with a retry
 *   'loading'     no grid — a wait state, because we do not yet know enough to draw one
 *   'unavailable' no grid — a failure the user can retry
 *
 * The two no-grid outcomes are the point of the module, and the ones under pressure from every instinct about
 * perceived performance: an instant grid is worth nothing if it shows a shift somebody is not working.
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
 * Is this display state one in which an actual ROSTER is on screen? The page-ready metric's question, kept
 * here because it is a statement about the four states, not about any page: `render` and `stale` are real
 * grids a member can read; `loading` and `unavailable` are a withheld grid — the module working correctly,
 * and the opposite of usable. Getting it wrong flatters the metric: it timed the moment the Calendar decided
 * it had nothing to show, most often on the slowest loads.
 * @param {'render'|'stale'|'loading'|'unavailable'} display
 * @returns {boolean}
 */
export function showsRoster(display) { return display === 'render' || display === 'stale'; }
