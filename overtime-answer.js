// @ts-check
// overtime-answer.js — the ONE place a day's answer is edited on the Overtime form.
//
// ── WHY THIS IS ITS OWN MODULE ─────────────────────────────────────────────────────────────────
//
// A day's answer carries up to three independent statements: the overtime MODE (when the member can do extra work), the
// WILLINGNESS tick (`fullTwelve` — a full twelve hours) and the SUNDAY-RELEASE REQUEST (`releaseRequested`). Edited in
// three places, each edit knew about only some of the others — a transition forgetting a field it did not set out to
// touch. So every transition is here, pure, and tested against every other.
//
// ── THE RULES ──────────────────────────────────────────────────────────────────────────────────
//
//   1. THE REQUEST IS NOT AN ANSWER. Ticking "Ask to be taken off this Sunday" on a day with no availability answer
//      leaves it UNANSWERED — `{ releaseRequested: true }` with no mode. Writing `{ mode: 'unavailable' }` underneath
//      invents the one answer this feature must never invent (OVERTIME_AVAILABILITY.md invariants 1 and 2), and stops
//      the completeness check counting the day, so a clerk reads a "Not available" never given. A mode-less answer
//      lives only in the WORKING COPY: `dayUnfinished` reads it as unfinished, so Submit refuses it until a mode is
//      chosen, keeping the server's schema (mode required) as it is.
//
//   2. A MODE CHANGE KEEPS THE REQUEST. The request is about CONTRACTED work, the mode about overtime (invariant 14),
//      so no mode choice speaks to it — "Not available" included, and the bulk "Mark all seven days Not available", a
//      mode change on every day at once.
//
//   3. THE WILLINGNESS TICK DIES WITH "NOT AVAILABLE" — deliberately; the server refuses the pairing
//      (`OPTIONAL_DAY_FIELDS`, functions/overtime-core.js). Unlike the request it QUALIFIES the overtime answer, and
//      "none" leaves nothing to qualify.
//
//   4. A FLAG OFF IS AN ABSENCE, NOT A STORED `false`. The server writes these fields only when true; a client `false`
//      makes an answer structurally different from the saved one, and `sameAnswer` reports a saved form as changed for
//      ever. So a flag is DELETED, and an empty answer is `undefined` — exactly unanswered.
//
//   5. NOTHING HERE MUTATES. Every function returns a new object (or the same one when nothing changed), so the form
//      can compare before and after and a stale reference is never edited behind a repaint.

/**
 * Choose an availability MODE for a day, carrying forward whatever the member said that the new mode does not
 * contradict.
 * @param {import('./overtime-format.js').OvertimeDay|undefined} previous     the day's current working answer, or undefined
 * @param {string} mode      one of the AVAILABILITY modes
 * @param {{start?: string, end?: string}|null|undefined} shift  the day's roster context — the
 *        `before`/`after` boundaries are seeded from it
 * @returns {import('./overtime-format.js').OvertimeDay} the new answer (the SAME object when the mode is unchanged)
 */
export function withMode(previous, mode, shift) {
    if (previous?.mode === mode) return previous;
    // The two riders. The request survives EVERY mode (rule 2); the willingness tick survives every
    // mode but `unavailable` (rule 3).
    const keep = {
        ...(mode !== 'unavailable' && previous?.fullTwelve === true ? { fullTwelve: true } : {}),
        ...(previous?.releaseRequested === true ? { releaseRequested: true } : {}),
    };
    switch (mode) {
        case 'unavailable':
        case 'all_day':
        case 'twelve_hours':
            return { mode, ...keep };
        case 'before':
            return { mode, until: shift?.start || '', ...keep };
        case 'after':
            return { mode, from: shift?.end || '', ...keep };
        case 'before_after':
            return { mode, until: shift?.start || '', from: shift?.end || '', ...keep };
        case 'custom':
            return { mode, start: '', end: '', nextDay: false, ...keep };
        default:
            return { mode, ...keep };
    }
}

/**
 * Tick or untick "I'd work up to a full 12-hour day". It refines an AVAILABLE answer, so with no mode or `unavailable`
 * it changes nothing — the form does not render it there, and the server would refuse the pairing.
 * @param {import('./overtime-format.js').OvertimeDay|undefined} previous @param {boolean} on
 * @returns {import('./overtime-format.js').OvertimeDay|undefined}
 */
export function withFullTwelve(previous, on) {
    if (!previous?.mode || previous.mode === 'unavailable') return previous;
    if (on) return previous.fullTwelve === true ? previous : { ...previous, fullTwelve: true };
    if (previous.fullTwelve !== true) return previous;
    const { fullTwelve: _drop, ...rest } = previous;
    return rest;
}

/**
 * Tick or untick "Ask to be taken off this Sunday". Stands alone (rule 1): on a day with no answer
 * it creates a mode-less `{ releaseRequested: true }`, and unticking on such a day returns
 * `undefined` — the day is exactly unanswered again, not answered "unavailable".
 * @param {import('./overtime-format.js').OvertimeDay|undefined} previous @param {boolean} on
 * @returns {import('./overtime-format.js').OvertimeDay|undefined} the new answer, or `undefined` when nothing is left of it
 */
export function withRelease(previous, on) {
    if (on) return previous?.releaseRequested === true ? previous : { ...(previous || {}), releaseRequested: true };
    if (previous?.releaseRequested !== true) return previous;
    const { releaseRequested: _drop, ...rest } = previous;
    return Object.keys(rest).length ? rest : undefined;
}
