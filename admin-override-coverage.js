// @ts-check
/**
 * admin-override-coverage.js — WHAT THE ADMIN OVERRIDE CACHE ACTUALLY KNOWS.
 *
 * Admin fetches the SELECTED MEMBER first and the rest only when asked, so "did the load succeed?" is the wrong
 * question: the cache can be loaded and know nothing about the member on screen. Data that has not arrived looks
 * exactly like no data, and none of the results throw: an older hand-made copy not deleted because the date looked free,
 * so two for one day; a worked Sunday erased by an RD correction; a short rest gap missed; "AL left: 32"
 * over a member who has taken 26 days. So every WRITE, and every surface that states a FIGURE, asks about the member
 * (`hasAuthorityFor`).
 *
 * ── EMPTY IS NOT THE SAME AS UNKNOWN ──
 * A member with no overrides and a member never fetched give the same empty slice, so the array is never asked.
 * `hasAuthorityFor` is answered from what was REQUESTED, not from what came back.
 *
 * ── WHY `all` IS A SEPARATE FLAG AND NOT "every member is in the set" ──
 * Reading every member one at a time is not reading the collection: a member added since, or a document under a name
 * nobody has selected, belongs to the second only. "All staff" asks the second question; collapsing them would make
 * its list quietly short.
 *
 * ── WHY THE SCOPE IS A MEMBER AND NOT A DATE WINDOW ──
 * Every consumer a partial read can make WRONG is per-MEMBER and spans dates unpredictably (the week grid, the ±1-day
 * rest gap, the year's entitlement, the range writer), and a window too narrow fails invisibly. One member, every
 * date, answers them all, by a single-field equality that needs no index deploy.
 *
 * Pure: no DOM, no Firebase, no imports. Tests: admin-override-coverage.test.mjs.
 */

/**
 * @typedef {object} Coverage
 * @property {boolean} all The WHOLE collection has been read, completely.
 * @property {boolean} allPartial The collection was read but hit the query CAP: enough to list, NOT to decide a write
 *   (`withAll`).
 * @property {string[]} members Members individually read authoritatively, in insertion order.
 */

/** A cache that knows nothing. @returns {Coverage} */
export function emptyCoverage() {
    return { all: false, allPartial: false, members: [] };
}

/**
 * Record that one member has been read authoritatively.
 * @param {Coverage} cov
 * @param {string} member
 * @returns {Coverage} a NEW coverage — never mutated in place, so a caller cannot widen a record it merely holds
 */
export function withMember(cov, member) {
    if (!member) return cov;
    if (cov.members.includes(member)) return cov;
    return { ...cov, members: [...cov.members, member] };
}

/**
 * Record that the collection has been read.
 *
 * A CAPPED READ IS NOT A COMPLETE ONE: the OLDEST documents are not returned. Fine for the list, which carries a
 * banner, and not for a WRITE: the range writer would miss an older hand-made copy and write a duplicate, and a past
 * year's leave would be under-counted. So it grants only `allPartial`. `members` is untouched: a member read
 * individually has no cap and stays authoritative.
 * @param {Coverage} cov
 * @param {{ complete?: boolean }} [opts] `complete: false` when the read hit its cap
 * @returns {Coverage}
 */
export function withAll(cov, { complete = true } = {}) {
    return complete
        ? { ...cov, all: true, allPartial: false }
        : { ...cov, all: false, allPartial: true };   // the capped read REPLACED the cache
}

/**
 * May a decision about this member be built from the cache? The question every write gate asks. False for no member
 * name, or the gate opens where the member field is not yet filled.
 * @param {Coverage} cov
 * @param {string|null|undefined} member
 * @returns {boolean}
 */
export function hasAuthorityFor(cov, member) {
    // Asked FIRST: full coverage answers every question, a missing name included.
    if (cov.all) return true;
    if (!member) return false;
    return cov.members.includes(member);
}

/**
 * May a list claiming to show EVERY member be rendered from the cache? True for a CAPPED read as well, since the list
 * has a banner for that.
 * @param {Coverage} cov
 * @returns {boolean}
 */
export function coversEveryone(cov) {
    return cov.all || cov.allPartial;
}

/**
 * Replace one member's slice of the cache with a freshly-read one. A replace, not a merge: a document the fresh read
 * does NOT contain has been deleted, and merging would resurrect it.
 * @param {Array<{memberName?: string}>} docs the whole cache
 * @param {string} member
 * @param {Array<{memberName?: string}>} fresh that member's documents, as just read
 * @returns {Array<{memberName?: string}>} a new array
 */
export function replaceMemberSlice(docs, member, fresh) {
    return [...docs.filter(d => d.memberName !== member), ...fresh];
}

/**
 * The cache after a CAPPED collection read. Members read individually stay vouched for, so their documents from
 * BEYOND the cap must stay in the cache. Only those dated on or before the read's oldest date are kept (the cap can
 * cut through that date); one inside the window that the read did not return has been deleted.
 * @param {Array<{id?: string, memberName?: string, date?: string}>} docs the cache before the read
 * @param {Array<{id?: string, memberName?: string, date?: string}>} fresh the capped read, newest first
 * @param {string[]} members the members `Coverage.members` vouches for
 * @returns {Array<{id?: string, memberName?: string, date?: string}>} a new array
 */
export function mergeCappedRead(docs, fresh, members) {
    const oldest = fresh.length ? String(fresh[fresh.length - 1].date ?? '') : '';
    const ids = new Set(fresh.map(d => d.id));
    const kept = docs.filter(d => members.includes(d.memberName ?? '') && !ids.has(d.id)
        && String(d.date ?? '') <= oldest);
    return [...fresh, ...kept];
}

/** @typedef {''|'offline'|'error'} LoadFailure how a load ended badly (`loadFailedFor`, admin-override-store.js) */

/**
 * Why nothing can be saved, or said, about a member whose records have not been read: offline, a failed read, or one
 * still out. ONE set of words for the week grid and both range cards.
 * @param {LoadFailure} failed did their last load fail, and how
 * @param {{ act?: string, preview?: boolean, whose?: 'their'|'your' }} [o] `act`: what to do again once connected.
 *   `preview`: a line that redraws itself when the read lands, so it asks nothing of the reader. `whose`: to the reader.
 * @returns {string}
 */
export function unreadLine(failed, { act = 'try again', preview = false, whose = 'their' } = {}) {
    const saved = `${whose === 'your' ? 'your' : 'this person’s'} saved changes`;
    if (failed === 'offline') return `You’re offline, so ${saved} can’t be checked — reconnect, then ${act}.`;
    // The way back is Saved Changes' Try again, never a reload, which throws away what is staged in the week grid.
    if (failed) return `Couldn’t load ${saved} — open Saved Changes and select Try again.`;
    return preview ? `Loading ${saved}…` : `Still loading ${saved} — try again in a moment.`;
}
