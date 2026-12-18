// @ts-check
/**
 * roster-alignment.js — is a roster read trustworthy, or is it a day out?
 *
 * Owns: the ONE question "does this parsed week belong to the days it claims?", per member and across the
 * read, and the week the upload form offers before anybody picks one (`defaultWeekEnding` — the only way a
 * read lands a whole WEEK out). Not the parse (functions/roster-parse-helpers.js), the review states
 * (roster-review-states.js) or the markup (operations-roster-upload.js). Read first:
 * `.claude/rules/roster-import.md`.
 *
 * The import's only AI-INDEPENDENT evidence: the row read, the Sunday scan and the column scan all come from
 * ONE model call on ONE PDF, and a collapsed blank Sunday repeated across all three makes every server check
 * agree with the wrong answer — a whole week on the wrong days, nothing erroring. This compares against the
 * member's own base pattern, which the PDF cannot influence. Firebase-free, so a test builds a shifted-week
 * fixture from the real roster.
 */

import { teamMembers, getBaseShift } from './roster-data.js';
import { londonDate, parseISODate, formatISO } from './date-format.js';
import { isRdwEncoded, stripRdw, isUnknownEncoded, normRest } from './roster-cell-rules.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/**
 * The member a review row belongs to — known to the roster and not hidden — or undefined. ONE test of
 * "on the review", read by the verdict below, the review states and the page: a name it refuses gets no
 * row and no say in the breaker (`assessRosterAlignment` says why that matters).
 * @param {string} name @returns {TeamMember|undefined}
 */
export function memberOnReview(name) {
    return teamMembers.find(m => m.name === name && !m.hidden);
}

/**
 * The week ending the upload form offers before anybody picks one (owner, 10 Nov 2026).
 *
 * The roster is normally uploaded on a Thursday or a Friday for the FOLLOWING week — the final roster for the
 * week ending Sat 21 Nov is released on Thu 12 Nov. So from Thursday the default is the Saturday after next,
 * Sunday to Wednesday it is the week in progress, and a Saturday keeps the next Saturday: Thursday to the
 * following Wednesday all offer the same week. A whole week out is not one of the ±1 offsets `detectShiftedRow`
 * compares: the server refuses a week whose printed heading disagrees, but a PDF with no text layer has no heading
 * to read, and next week's sheet read against this week's dates would land every row seven days early. So the
 * page asks this again while the week is untouched (operations-roster-upload.js). The day of the week is LONDON's, whatever the device's own
 * zone says.
 * @param {number|Date} now
 * @returns {string} ISO `YYYY-MM-DD`, always a Saturday
 */
export function defaultWeekEnding(now) {
    const d = londonDate(now);                    // London's calendar day, as a local date at noon
    const ahead = (6 - d.getDay() + 7) % 7;       // to the coming Saturday — 0 on a Saturday
    d.setDate(d.getDate() + (ahead < 3 ? ahead + 7 : ahead));
    return formatISO(d);
}

/** 'left' | 'right' from the base-roster detector; 'geometry' when the PDF's own grid refused a cell on the row. */
/** @typedef {'left'|'right'|'geometry'} Drift */

/**
 * Detect a parsed row shifted ONE DAY against the member's base roster — the signal independent of the AI.
 * Correlates at offsets −1 / 0 / +1: a ±1 alignment matching ≥ 3 MORE days than 0 (and ≥ 5 of 7) means the
 * row very probably drifted. Rotating rosters differ day to day, so a sparse override week does not correlate
 * at ±1; fixed-pattern members score alike at every offset, so the ≥3 bar keeps them silent. Pure; 'left'
 * (values belong a day LATER), 'right', or null.
 * @param {TeamMember|null|undefined} member       teamMembers entry
 * @param {Record<string,string>} shifts   parsed { date: value }
 * @param {string[]} dates   the week's 7 ISO dates
 * @returns {'left'|'right'|null}
 */
export function detectShiftedRow(member, shifts, dates) {
    if (!member || !shifts || !Array.isArray(dates) || dates.length < 7) return null;
    const parsedAt = (/** @type {string} */ date) => {
        const v = shifts[date];
        if (typeof v !== 'string' || v === '' ) return null;
        if (isUnknownEncoded(v)) return null;            // already flagged — no signal
        return normRest(isRdwEncoded(v) ? stripRdw(v) : v);
    };
    const baseAt = (/** @type {string} */ date, /** @type {number} */ offset) => {
        const d = parseISODate(date);
        d.setDate(d.getDate() + offset);
        return normRest(getBaseShift(member, d));
    };
    const score = (/** @type {number} */ offset) => dates.reduce((n, date) => {
        const p = parsedAt(date);
        return (p !== null && p === baseAt(date, offset)) ? n + 1 : n;
    }, 0);
    const s0 = score(0);
    // Row slid LEFT → each parsed value is really the NEXT day's → matches base at offset +1.
    const sLeft  = score(1);
    const sRight = score(-1);
    // A tie between the two goes LEFT: the slide a skipped blank Sunday produces (assessRosterAlignment).
    if (sLeft  - s0 >= 3 && sLeft  >= 5 && sLeft  >= sRight) return 'left';
    if (sRight - s0 >= 3 && sRight >= 5) return 'right';
    return null;
}

/**
 * How many members must share the SAME one-day drift before the whole read is refused.
 *
 * Three. One member can genuinely have an unusual week. Two is a coincidence. Three separate
 * employees whose weeks all correlate with their own base pattern shifted one day in the SAME
 * direction, in one upload, is not something that happens on a real roster — it is a parser
 * failure with a batch signature. And the per-member bar is already high (`detectShiftedRow`
 * needs ≥5 of 7 matching at ±1 and ≥3 better than the correct alignment), so three of those
 * together is not a near-miss.
 */
export const ALIGNMENT_BLOCK_THRESHOLD = 3;

/**
 * The roster-level verdict — the CIRCUIT BREAKER. `detectShiftedRow` was warn-only with every change still
 * ticked, asking a tired admin to notice. A systematic one-day displacement across several people is
 * overwhelmingly a parser failure, so the software refuses.
 * Deliberately NO per-row override and NO "save anyway" when blocked: a systematic misread makes the WHOLE
 * read untrustworthy, and the rows that agree with the base are exactly the ones a shift leaves looking
 * unremarkable.
 * It fails OPEN on absent evidence (no `parsed` rows, no `geometryRefused`): `geometryCopy` says when a
 * witness did not run.
 * @param {{parsed: {memberName: string, shifts: Record<string,string>}[], dates: string[], geometryRefused?: string[]}} parsedResult
 * @returns {{ byMember: Map<string, Drift>, blocked: boolean,
 *             direction: 'left'|'right'|null, suspects: string[], geometryRefused: string[] }}
 */
export function assessRosterAlignment(parsedResult) {
    /** @type {Map<string, Drift>} */
    const byMember = new Map();
    const dates = parsedResult?.dates || [];
    for (const entry of (parsedResult?.parsed || [])) {
        const member = memberOnReview(entry.memberName);
        if (!member) continue;
        const drift = detectShiftedRow(member, entry.shifts, dates);
        if (drift) byMember.set(entry.memberName, drift);
    }
    // THE PDF'S OWN GRID (functions/roster-geometry.js). A row the server refused holds a claim in a
    // physically EMPTY cell — misaligned as a matter of fact, not of correlation, and measured at zero false
    // refusals. It is folded in HERE, not wired separately, so the coordinator keeps ONE reading of "this row
    // is a day out": `byMember` unticks the row and `suspects` feeds the breaker, for either origin. A
    // base-roster verdict keeps its direction (it knows one); geometry does not, and must not borrow one.
    // Only names actually ON this review count: the server filters unknown names AFTER its witness runs, so a
    // refused name can arrive that no row carries, and a phantom must not trip the breaker. "On the review"
    // is the test the base-roster verdict above applies — known and not hidden — so a leaver the server still
    // prints, refused by the grid, cannot make two real refusals into three and block the read under a name
    // the admin is never shown.
    const onReview = new Set((parsedResult?.parsed || []).map(e => e.memberName)
        .filter(name => !!memberOnReview(name)));
    const geometryRefused = new Set((Array.isArray(parsedResult?.geometryRefused) ? parsedResult.geometryRefused : [])
        .filter(name => onReview.has(name)));
    for (const name of geometryRefused) if (!byMember.has(name)) byMember.set(name, 'geometry');
    // Count by DIRECTION, not by total. A parser that drops a leading blank moves every row the
    // same way; two members drifting in opposite directions is noise, not a systematic misread.
    // A geometry refusal is not noise — it counts whichever way the others lean. An even split is
    // read as the LEFT slide, the one a skipped blank Sunday column produces — the failure this
    // breaker was built for — so a tie joins that side, and the banner names its likely cause.
    /** @type {Record<string, string[]>} */
    const byDirection = { left: [], right: [], geometry: [] };
    for (const [name, dir] of byMember) byDirection[dir].push(name);
    const worst = byDirection.left.length >= byDirection.right.length ? 'left' : 'right';
    const suspects = [...new Set([...byDirection[worst], ...geometryRefused])];
    const blocked = suspects.length >= ALIGNMENT_BLOCK_THRESHOLD;
    // `direction` is what the stop banner phrases its cause from — null when nothing directional
    // contributed, so the copy cannot claim a direction it does not have.
    const direction = blocked && byDirection[worst].length ? /** @type {'left'|'right'} */ (worst) : null;
    return { byMember, blocked, direction, suspects, geometryRefused: [...geometryRefused] };
}

/**
 * Did the PDF's own grid get consulted, and what must the admin know if not? **A fail-open check nobody can
 * see is indistinguishable from one that passed.**
 * · `complete` says NOTHING — a "✓ layout checked" badge would break the surface's rule that no warnings is
 * the good state.
 * · `partial` names the arithmetic: the rows never asked about, which no row can say for itself.
 * · `unavailable`, **including a response with no `geometry` field**, says the check did not happen.
 * It does NOT untick anything: whether a missing witness should fail the read closed is an owner decision,
 * and the base-roster detector still runs.
 * @param {{ status?: string, checked?: number, total?: number }} [geometry]
 * @returns {string} HTML, or '' when there is nothing to say
 */
export function geometryCopy(geometry) {
    const status = geometry?.status;
    if (status === 'complete') return '';
    const lead = '<span aria-hidden="true">⚠</span> ';
    if (status === 'partial') {
        const checked = Number(geometry?.checked) || 0;
        const total   = Number(geometry?.total) || 0;
        return `${lead}<strong>The PDF layout check read ${checked} of ${total} staff rows.</strong> `
            + 'The rest were not checked against the PDF\u2019s own table — compare those against the roster before saving.';
    }
    return `${lead}<strong>The extra PDF layout check couldn\u2019t run for this file.</strong> `
        + 'The days below were read by one method only, so compare the changes against the original roster before saving.';
}

/**
 * Per-member warning for a row that starts unticked. Returns HTML; `escapedName` is already escaped by the
 * caller. Lives beside the verdict so a third kind of drift cannot silently wear the wording of the first
 * two.
 * @param {Drift} drift @param {string} escapedName
 */
export function driftCopy(drift, escapedName) {
    const lead = '<span aria-hidden="true">⚠️</span> <strong>These days may be one day out — nothing here is selected.</strong> ';
    const tail = ' Check each day against the PDF and tick only what you have confirmed, or read the roster again.';
    if (drift === 'geometry') {
        return `${lead}A day was read for ${escapedName} where the PDF’s own table has an empty cell, which usually means the row was read a column out.${tail}`;
    }
    // 'left' = each parsed value really belongs to the NEXT day (parsed[d] matches base[d+1]) — i.e. the
    // usual pattern appears a day EARLIER than it should.
    return `${lead}${escapedName}’s week lines up better with their usual pattern shifted a day ${drift === 'left' ? 'earlier' : 'later'}, which usually means a column was skipped when the roster was read.${tail}`;
}

/**
 * The whole-read refusal banner. `who` is the escaped, capped name list the caller built.
 * The CAUSE is stated as a possibility, not a diagnosis: a left shift is usually the blank Sunday
 * column being skipped, and saying so helps — but on a right shift that explanation is simply
 * wrong, and when the evidence is the PDF's own grid the cause is a different sentence again. A
 * confident wrong cause sends the admin looking in the wrong place, which is worse than none.
 * @param {{ direction: 'left'|'right'|null, suspects: string[], geometryRefused?: string[], byMember?: Map<string, Drift> }} alignment @param {string} who
 */
export function stopCopy(alignment, who) {
    const n = alignment.suspects.length;
    const lead = '<span aria-hidden="true">⛔</span> <strong>This read looks one day out and has not been saved.</strong>';
    const close = ' <strong>Nothing has been selected for saving.</strong> Read the roster again; if it happens twice, check the PDF against this week by hand.';
    const refused = new Set(alignment.geometryRefused || []);
    // ONLY ROWS THAT LINE UP SHIFTED ARE CALLED SHIFTED: one drifting row and two the grid refused must not
    // read "3 staff line up with their usual pattern shifted a day earlier" — the confident wrong cause the
    // header warns against.
    const shifted = alignment.direction === null ? [] : alignment.suspects.filter(name => (alignment.byMember
        ? alignment.byMember.get(name) === alignment.direction : !refused.has(name)));
    if (!shifted.length) {
        return `${lead} On ${n} staff rows a day was read where the PDF’s own table has an empty cell — ${who}. That is a sign the roster was read a column out — not everyone changing their week at once.${close}`;
    }
    const likely = alignment.direction === 'left'
        ? 'usually the blank Sunday column being skipped when the roster is read'
        : 'a sign a cell was misread when the roster was read';
    const s = shifted.length, g = n - s, both = shifted.filter(name => refused.has(name)).length;
    const more = g ? `, and on ${g} more ${g === 1 ? 'row' : 'rows'} a day was read where the PDF’s own table has an empty cell` : '';
    const also = both ? ` On ${both} of the shifted rows the PDF’s own table also shows an empty cell where a day was read.` : '';
    return `${lead} ${s} ${s === 1 ? 'person’s week lines up' : 'staff line up'} with their usual pattern shifted a day ${alignment.direction === 'left' ? 'earlier' : 'later'}${more} — ${who}.${also} That is ${likely} — not everyone changing their week at once.${close}`;
}

