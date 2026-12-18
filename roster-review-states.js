// @ts-check
/**
 * roster-review-states.js — what state every cell of the roster review is in, and whether it is TICKED.
 *
 * Owns: `computeCellStates` (MATCH · DIFF · CONFLICT · COVERED · REMOVE_IMPORT · UNREADABLE · GUARDED), the
 * `chosen` default, what each review control does to it (`pressTick`, `skipRow` and their siblings), what one
 * Save writes and says (`collectRosterWrites`, `reviewOutcome`), which answers survive a refused Save
 * (`carryReviewAnswers`), which days get a row (`personSummary`), and whether leaving loses work (`unsavedWork`). The `UNKNOWN|` /
 * `RDW|` encodings are roster-cell-rules.js's, re-exported. Not the parse, the table's DOM
 * (roster-review-rows.js), the entry control, or any write. Pure and Firebase-free. Read first:
 * `.claude/rules/roster-import.md`.
 *
 * ── THE FIVE THINGS AN EDIT CAN SILENTLY BREAK (each argued beside its branch) ──
 *   1. THE DEFAULT IS NEVER "WRITE IT" where anything is in doubt: a drifted member's rows, and every row of
 *      a read the breaker refused, start `chosen: false`; CONFLICT and UNREADABLE start `null`. Only DIFF and
 *      REMOVE_IMPORT are pre-ticked, never on 25/26 December (owner, 10 Nov 2026; `isChristmasClosureDate`).
 *   2. THE ALIGNMENT VERDICT IS TAKEN ONCE, HERE, because `chosen` is decided here. The page draws its banner
 *      from the same verdict (`alignmentOf`), never a second assessment.
 *   3. AN UNREADABLE CELL NEVER WRITES ITS SENTINEL, and every offered reading passes the same
 *      `normaliseCellValue` guards — picking must not bypass them (a Sunday AL, say).
 *   4. RDW-PARITY IS PART OF "COVERED", AND OF "MATCH": stored `shift 14:30-22:00` and incoming
 *      `RDW|14:30-22:00` are equal on the bare time, so without the type check the overtime reclassification
 *      is silently dropped (and a weekday RDW at the base hours is a change). Sundays excluded on purpose.
 *   5. A PREVIOUS IMPORT AND A MANUAL ENTRY ARE DIFFERENT THINGS (`isManual`): REMOVE_IMPORT DELETES a stale
 *      import that now matches the base, rather than writing a base-matching override that would mask a later
 *      base change.
 */

import { getBaseShift } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { shouldReplaceOverride, isContractedWorkOverride, contractEvidence, isBeforeMemberStart, isRestShift } from './override-utils.js';
import { normaliseCellValue, RDW_PREFIX, isRdwEncoded, stripRdw, UNKNOWN_PREFIX, isUnknownEncoded, stripUnknown,
    normRest, isTimeRange, findTimeRange } from './roster-cell-rules.js';
import { assessRosterAlignment, memberOnReview } from './roster-alignment.js';
import { isChristmasClosureDate } from './christmas-leave.js';

/** Why the app's own rules rewrote what the roster printed (`normaliseCellValue`), or null.
 *  @typedef {ReturnType<typeof normaliseCellValue>['guarded']} CellGuard */
/** One reading of a cell after the guards (`normaliseCellValue`): an offered pick, or what the admin entered —
 *  `swapped` when it is an absence answered as covering a swapped-in working day (roster-entry-control.js).
 *  @typedef {ReturnType<typeof normaliseCellValue> & { swapped?: boolean }} CellReading */
/**
 * The admin's in-progress entry on an UNREADABLE row (roster-entry-control.js): which pill is down, the time
 * boxes as typed, an Other day's flavour and Rest Day Working tick, whether the editor is open, and the answer to
 * "was it a swapped working day?". Kept on the row so a redraw cannot lose a half-typed shift. Every field is
 * optional: a row starts with none, and the control reads an absent one as empty.
 * @typedef {{ type?: string|null, from?: string, to?: string, open?: boolean, flavour?: string|null,
 *             rdw?: boolean, swap?: 'yes'|'no' }} EntryDraft
 */
/**
 * One review row — `computeCellStates`'s answer for a member's day (the states are argued above it). The
 * `manual*` fields are the day's saved record, null when it holds none. `date` is carried by an UNREADABLE row
 * (for its entry control) and a before-start one. `chosen` is the row's answer: true or
 * false (DIFF, REMOVE_IMPORT), 'manual' or 'pdf' (CONFLICT), a reading's index or 'entered' (UNREADABLE),
 * 'swapped' or 'free' (a GUARDED rest-day absence), null while unanswered. `preSkip`: the tick a person's Skip
 * all took away, so it can be handed back.
 * @typedef {{
 *   state: 'MATCH'|'GUARDED'|'DIFF'|'CONFLICT'|'COVERED'|'REMOVE_IMPORT'|'UNREADABLE',
 *   guarded?: CellGuard|'before-start', date?: string, christmas: boolean,
 *   parsedShift: string, displayShift?: string, baseShift: string,
 *   manualValue: string|null, manualId: string|null, manualType: string|null, manualReplacedType: string|null,
 *   manualSource: string|null, manualLeaveYear: number|null, otherRecordIds: string[], isManual?: boolean,
 *   chosen: boolean|number|'manual'|'pdf'|'entered'|'swapped'|'free'|null, preSkip?: boolean,
 *   options?: CellReading[]|null, entered?: CellReading|null, draft?: EntryDraft,
 *   drift: import('./roster-alignment.js').Drift|null, rosterBlocked: boolean,
 * }} CellState
 */

/** Why a Christmas Day or Boxing Day row starts unticked (owner, 10 Nov 2026) — the row's note. */
export const CHRISTMAS_NOTE = 'Not selected — the app’s Christmas leave decides 25 and 26 December.';

/**
 * The `RDW|` / `UNKNOWN|` review encodings are defined ONCE, in roster-cell-rules.js, and re-exported here
 * for the renderer and the tests.
 */
export { RDW_PREFIX, isRdwEncoded, stripRdw, UNKNOWN_PREFIX, isUnknownEncoded, stripUnknown };

/** The read's alignment verdict, kept beside the states it decided (rule 2) — see `alignmentOf`.
 *  @type {WeakMap<Map<string, CellState>, ReturnType<typeof assessRosterAlignment>>} */
const VERDICTS = new WeakMap();

/**
 * The alignment verdict `computeCellStates` took for these states — the one the page's stop banner and drift
 * warnings are drawn from, so the words and the ticks cannot come from two assessments (rule 2). A Map that
 * did not come from `computeCellStates` has none, and asking is a programming error.
 * @param {Map<string, CellState>} states @returns {ReturnType<typeof assessRosterAlignment>}
 */
export function alignmentOf(states) {
    const verdict = VERDICTS.get(states);
    if (!verdict) throw new TypeError('alignmentOf: these states were not made by computeCellStates');
    return verdict;
}

/**
 * The state of every (member, date) cell: a Map keyed "memberName|date" →
 *   { state: 'MATCH'|'GUARDED'|'DIFF'|'CONFLICT'|'COVERED'|'REMOVE_IMPORT'|'UNREADABLE',
 *     parsedShift, baseShift, manualValue?, manualId?, chosen }
 *   MATCH    — PDF matches base roster, no override → nothing to do
 *   GUARDED  — PDF said something the app's rules refuse on that day (an absence on a base rest day; leave or an
 *              absence on a rest Sunday or rest 25/26 December — leave on other base rest days IS recorded, owner
 *              30 Nov 2026; a training or meeting day on ANY Sunday, owner 7 Nov 2026; anything but rest before the
 *              start date). Writes nothing unless a rest-day absence is answered "swapped" (`guardedWrites`);
 *              shown and explained, because the app decided rather than agreed
 *   DIFF     — PDF differs from base roster, no manual override → propose change
 *   CONFLICT — A manually entered override exists that differs from the PDF → flag it
 *   COVERED  — A manual override exists and already matches the PDF → nothing to do
 *   REMOVE_IMPORT — the PDF matches the base roster again over a previous import → delete it
 *   UNREADABLE — the `UNKNOWN|` sentinel → written only once the admin answers it
 * @param {any} parsedResult  - Response from parseRosterPDF
 * @param {Array<any>}  existingOverrides - Overrides already in Firestore for this week
 * @returns {Map<string, CellState>}
 */
export function computeCellStates(parsedResult, existingOverrides) {
    /** @type {Map<string, CellState>} */
    const states = new Map();
    // Candidate readings for cells the server's cross-check flagged. Absent on an older function
    // response — the rows are then skip-only.
    const choices = parsedResult.choices;

    // Build a quick lookup: "memberName|date" → best override doc.
    // Use shouldReplaceOverride so manual entries always beat roster imports,
    // and newer docs beat older ones within the same source class.
    const overrideMap = new Map();
    for (const o of existingOverrides) {
        const key = `${o.memberName}|${o.date}`;
        if (shouldReplaceOverride(overrideMap.get(key), o)) {
            overrideMap.set(key, o);
        }
    }
    // Every OTHER record of a day, beside the one the review shows — an older manual duplicate or an
    // older import copy would resurface over the new roster once the winner was replaced. The save
    // deletes them all.
    /** @param {string} key @returns {string[]} */
    const otherRecordIds = (key) => existingOverrides
        .filter(o => `${o.memberName}|${o.date}` === key && o.id !== overrideMap.get(key)?.id)
        .map(o => o.id);

    // The alignment verdict is taken ONCE, here (rule 2). Rules and reasoning: roster-alignment.js.
    const alignment = assessRosterAlignment(parsedResult);
    VERDICTS.set(states, alignment);

    for (const entry of parsedResult.parsed) {
        // Only names on the review: known to the roster, and not hidden.
        const member = memberOnReview(entry.memberName);
        if (!member) continue;
        const drift = alignment.byMember.get(entry.memberName) || null;
        // A ROW NOBODY READ (a decided default): when every Monday-to-Saturday cell is a question, the
        // Sunday is one too — a blank Sunday must not pre-tick a rest day over a rostered or worked one.
        // A ROW PARTLY READ (owner, 16 Dec 2026 — O1): when SOME weekday is a question, a Sunday rest day
        // that would REMOVE WORK — a worked base Sunday, or worked Sunday a saved record holds — is a
        // question too. It is the second-roster person the blank-cell rule was written for: one Saturday
        // read, the rest blank, and the main sheet's import of their worked Sunday must not be pre-ticked
        // away by a blank on a sheet that was never about them.
        const unread = (/** @type {string|undefined} */ v) => !v || v === 'RDW' || isUnknownEncoded(v);
        const weekdays = parsedResult.dates.filter((/** @type {string} */ d) => !isSunday(d));
        const unreadDays = weekdays.filter((/** @type {string} */ d) => unread(entry.shifts?.[d])).length;
        const rowUnread = weekdays.length > 0 && unreadDays === weekdays.length;
        const rowPartlyUnread = unreadDays > 0 && !rowUnread;

        for (const date of parsedResult.dates) {
            // A day the response does not carry is a QUESTION, not a rest day (the blank-cell rule); today's
            // server always sends all seven days.
            let parsedShift  = entry.shifts?.[date] || `${UNKNOWN_PREFIX}no value for this day in the read — check the PDF`;
            // Bare 'RDW' = the AI omitted the shift time. As a DIFF it would save {type:'rdw', value:'RDW'},
            // which firestore.rules rejects, failing the WHOLE chunk — so it is an UNREADABLE row instead,
            // never written.
            if (parsedShift === 'RDW') parsedShift = 'UNKNOWN|RDW (no time on roster)';
            const baseShift    = getBaseShift(member, parseISODate(date));
            const key          = `${entry.memberName}|${date}`;
            const existing     = overrideMap.get(key);
            // CHRISTMAS DAY AND BOXING DAY ARE THE APP'S CHRISTMAS LEAVE'S TO DECIDE (owner, 10 Nov 2026):
            // nothing is pre-ticked and nothing is asked; a manager can still tick a day on purpose.
            const christmas    = isChristmasClosureDate(date);

            // A DAY BEFORE THE MEMBER STARTED IS NOT THEIRS TO RECORD — checked BEFORE the Sunday questions
            // below, so a starter's blank week does not turn into seven notices. Anything the sheet printed
            // there is SHOWN, as a GUARDED row naming the reason, and writes nothing. With nothing saved there,
            // a rest day — and a cell nobody read (O4, 16 Dec 2026: "⚠ check the PDF" above "so nothing is
            // recorded" contradicted itself on one row) — is nothing to say (MATCH, not drawn).
            if (isBeforeMemberStart(member, parseISODate(date))) {
                const nothingToSay = (isRestShift(parsedShift) || isUnknownEncoded(parsedShift)) && !existing;
                states.set(key, {
                    state: nothingToSay ? 'MATCH' : 'GUARDED', guarded: 'before-start',
                    date, christmas, parsedShift, displayShift: parsedShift, baseShift,
                    manualValue: existing?.value ?? null, manualId: existing?.id ?? null,
                    manualType: existing?.type ?? null, manualReplacedType: existing?.replacedType ?? null, manualSource: existing?.source ?? null,
                    manualLeaveYear: existing?.leaveYear ?? null, otherRecordIds: otherRecordIds(key),
                    chosen: null, drift, rosterBlocked: alignment.blocked,
                });
                continue;
            }

            if (isSunday(date) && !isUnknownEncoded(parsedShift)) {
                // A worked Sunday the rest day would take away: the base's, or one a saved record holds.
                const removesWork = !isRestShift(baseShift) || (!!existing && !isRestShift(normRest(existing.value)));
                if (rowUnread) {
                    const read = /** @type {Record<string, string>} */ ({ RD: 'rest day', OFF: 'rest day', SICK: 'Absent' })[parsedShift]
                        ?? (isRdwEncoded(parsedShift) ? `RDW ${stripRdw(parsedShift)}` : parsedShift);
                    parsedShift = `${UNKNOWN_PREFIX}Sunday (${read}) — nothing else on this row was read; check the PDF`;
                } else if (rowPartlyUnread && isRestShift(parsedShift) && removesWork) {
                    parsedShift = `${UNKNOWN_PREFIX}Sunday (rest day) — part of this row wasn’t read; check the PDF`;
                }
            }

            // Unreadable PDF value (see UNKNOWN_PREFIX): an UNREADABLE row, so a garbled real shift isn't
            // silently dropped, but NEVER write the sentinel — chosen stays null, and the save writes only
            // what the admin answers in place (`entered`) or a reading they pick (`options`) — rule 3.
            if (isUnknownEncoded(parsedShift)) {
                // …EXCEPT when the server told us which two readings disagreed: then the row offers
                // them as a pick. Each goes through the SAME normalisation as a parsed value (rule 3).
                // `chosen` stays null = skip, so the DEFAULT is still "write nothing".
                const cand = choices?.[key];
                // A BARE 'RDW' IS NOT A READING ANYTHING CAN WRITE (firestore.rules refuses it, above).
                // Beside a reading that carries a time it is "rest day worked, at that time"; with no
                // time anywhere it is dropped.
                const pairedTime = Array.isArray(cand) ? cand.map(findTimeRange).find(Boolean) ?? null : null;
                const readings = Array.isArray(cand)
                    ? cand.map(v => (v === 'RDW' ? (pairedTime ? `${RDW_PREFIX}${pairedTime}` : null) : v))
                          .filter(v => v != null)
                    : [];
                const normalised = readings.map(v => normaliseCellValue(v, baseShift, date));
                // LEAVE OR AN ABSENCE ON A BASE REST DAY IS NOT A "REST" BUTTON: such a cell offers no
                // readings; the row shows both as the server wrote them, and the entry below asks the
                // swapped-day question if the answer is the absence.
                const restGuarded = normalised.some(o => o.guarded === 'rest-day');
                const opts = normalised
                    // A Sunday training or meeting day is not a reading anything may write (owner,
                    // 7 Nov 2026).
                    .filter(o => o.guarded !== 'sunday-other')
                    // Nor is a spare day on 25 or 26 December (owner, 19 Nov 2026), or an Other day there.
                    .filter(o => o.guarded !== 'christmas-spare' && o.guarded !== 'christmas-other')
                    // A pair that would WRITE the same thing is not a question worth asking. Compared
                    // on `display`, which is what the save writes (`value` strips the RDW marker).
                    .filter((o, i, all) => all.findIndex(x => x.display === o.display) === i);
                // …BUT TWO READINGS OF THE SAME HOURS ARE ONE ANSWER, so it is offered ("MEET
                // 10:00-14:00" beside "10:00-14:00" on a Sunday). A lone rest day is not offered:
                // written on a rostered Sunday it would take the shift away.
                const offered = !restGuarded && (opts.length > 1 || (readings.length > 1 && opts.length === 1 && opts[0].value !== 'RD'));
                states.set(key, {
                    state: 'UNREADABLE',
                    // The DATE is carried on the state, for the in-place entry's Sunday guard — never
                    // re-derived from the Map key at the call site.
                    date, christmas,
                    parsedShift, baseShift,
                    manualValue: existing?.value ?? null,
                    manualId:    existing?.id    ?? null,
                    otherRecordIds: otherRecordIds(key),
                    manualType:  existing?.type  ?? null,
                    manualReplacedType: existing?.replacedType ?? null,
                    manualSource: existing?.source ?? null,   // see replacedFromState
                    manualLeaveYear: existing?.leaveYear ?? null,   // see replacedFromState
                    // Whether a MANUAL entry is at stake: a pick replaces whatever is stored, so the
                    // row shows a hand-recorded entry, as a CONFLICT row would.
                    isManual:    existing ? (existing.source !== 'roster_import') : false,
                    chosen:      null,
                    options:     offered ? opts : null,
                    /**
                     * What the admin typed in, once they have. `chosen === 'entered'` selects it; until then
                     * it is a draft and writes nothing, exactly like an unpicked reading.
                     */
                    entered:     null,
                    /**
                     * The in-progress entry: which pill is down and what is in the time boxes, kept on the
                     * state rather than the DOM so a re-render (a tick elsewhere refreshes the whole list)
                     * cannot lose a half-typed shift.
                     */
                    draft:       { type: null, from: '', to: '' },
                    // The read's verdict, as every other state carries it — the collector's hard gate
                    // must see an answered unreadable cell on a refused read.
                    drift,
                    rosterBlocked: alignment.blocked,
                });
                continue;
            }

            // Determine whether the existing override is manual or a previous import
            const isManual = existing
                ? (existing.source !== 'roster_import')   // no source field → treat as manual
                : false;

            // Per-cell normalisation — the Sunday + base-rest-day guards, and the RDW| display
            // marker — in normaliseCellValue, so a CHOSEN value goes through the identical guards (rule 3).
            const { value: normParsed, display: normDisplay, guarded: normGuarded } = normaliseCellValue(parsedShift, baseShift, date);
            let displayValue = normDisplay;
            let guarded = normGuarded;
            const normBase = normRest(baseShift);
            const isSun    = isSunday(date);   // still needed by the RDW-parity check below

            /** @type {CellState['state']} */
            let state;
            // RDW-ness of the existing override vs the incoming value must MATCH for a timed value to
            // count as COVERED (rule 4). Sundays are EXCLUDED: a worked Sunday is stored as rdw but
            // arrives as a plain time, so requiring flag equality would false-CONFLICT every Sunday.
            const rdwMatches = isSun
                || !isTimeRange(normParsed)
                || ((existing?.type === 'rdw') === isRdwEncoded(parsedShift));
            // …AND THE SAME HOLDS AGAINST THE BASE ROSTER: a base shift is never rest-day working, so a
            // weekday marked RDW at the base's own hours is a change. Sundays are exempt, as above.
            const matchesBase = normParsed === normBase && (isSun || !isRdwEncoded(parsedShift));
            // A spare week's 25 or 26 December is a REST DAY (owner, 19 Nov 2026), so a printed SPARE
            // there over an EARLIER IMPORT is read as a printed rest day is: the row offers to clear the
            // stale import (unticked, below). Over nothing or a hand-made record it stays GUARDED. An
            // Other day printed on either is held the same way (`christmas-other`).
            const christmasSpareGuarded = (guarded === 'christmas-spare' || guarded === 'christmas-other') && (!existing || isManual);
            if (guarded === 'sunday-other' || christmasSpareGuarded) {
                // A TRAINING OR MEETING DAY CANNOT BE ON A SUNDAY (owner, 7 Nov 2026), so a roster
                // saying one is not a change to make — over the base, a saved record or an earlier
                // import. NOR CAN 25 OR 26 DECEMBER BE A SPARE DAY (owner, 19 Nov 2026). (Over an
                // earlier IMPORT that one is a "Back to normal" row instead — above.)
                state = 'GUARDED';
            } else if (!existing || !isManual) {
                // No override, or only a previous import.
                if (existing && !isManual && normRest(existing.value) === normParsed && rdwMatches) {
                    state = 'COVERED';  // previous import already equals the PDF — nothing to re-approve
                } else if (matchesBase) {
                    // PDF now matches the base roster.
                    //  • No override to clean up → genuinely nothing to do (MATCH)…
                    //  • …UNLESS it only matches because a guard REWROTE it (an AL or absence on a base
                    //    rest day, anything on a Sunday): MATCH rows are not rendered, so the day would
                    //    vanish. GUARDED writes nothing either, but it SAYS so — the app may not answer
                    //    the swapped-day question in silence just because the fact arrived by PDF.
                    //  • A stale previous import still exists (and can't equal the PDF, or it would
                    //    be COVERED above) → REMOVE_IMPORT: delete the stale doc and write NOTHING
                    //    (rule 5) — a fresh base-matching override would MASK a later base change.
                    //  • …EXCEPT A REST DAY THE ROSTER MARKS AS LEAVE OR ABSENCE: that import is the
                    //    ANSWER to the swap question ("Swapped — record it"), not stale. The same import
                    //    again → COVERED; a different one → the question is asked again, never defaulted.
                    //  • On Christmas Day and Boxing Day nothing is asked, so a different import there
                    //    is a "Back to normal" row — unticked, as every row on those two days starts.
                    const leaveOnRest = guarded === 'rest-day' && (parsedShift === 'AL' || parsedShift === 'SICK');
                    if (existing && leaveOnRest && normRest(existing.value) === parsedShift) state = 'COVERED';
                    else if (existing && leaveOnRest && !christmas) state = 'GUARDED';
                    else state = existing ? 'REMOVE_IMPORT' : (guarded ? 'GUARDED' : 'MATCH');
                } else {
                    // PDF differs from base (a genuine change), OR a stale differing import must be
                    // replaced with a new value. Approving deletes the old import (replaceId) and
                    // writes the corrected value.
                    state = 'DIFF';
                }
            } else {
                // A HAND-RECORDED SWAP MAKES THE ROSTER'S LEAVE REAL: a shift recorded on a base rest
                // day says the member was contracted to work it, so leave or an absence the PDF marks
                // there is shown and written as the roster's own value, carrying the swap forward as
                // `replacedType` (nextReplacedType at the save). The day's BASE goes with the question:
                // an Other day or a Spare turn on a base rest day is not contracted work (owner: leave
                // over one is free, like plain RDW), so it is not a swap.
                const swappedIn = guarded === 'rest-day' && (parsedShift === 'AL' || parsedShift === 'SICK')
                    && isContractedWorkOverride(contractEvidence(existing), baseShift) === true;
                if (swappedIn) { displayValue = parsedShift; guarded = null; }
                const incoming = swappedIn ? parsedShift : normParsed;
                // A manual override exists — check if it already matches the PDF
                if (normRest(existing.value) === incoming && rdwMatches) {
                    // …INCLUDING HAND-BOOKED LEAVE ON A BASE REST DAY THAT COSTS NOTHING (decided, 30 Nov
                    // 2026). The roster's own leave on a rest day with nothing saved is written as leave that
                    // counts (`importReplacedType`), while a hand-made `annual_leave` there with no
                    // `replacedType` stays free — reached only by legacy records (before the week grid's
                    // warning) or a `rosterChanges` move that made a booked working day a rest day.
                    // Not a CONFLICT: both sides would read "AL", nothing on the row saying the difference is
                    // the COST. Not a ticked rewrite: a hand-made record outranks an import, and the review
                    // never replaces one by default. The cost question is ASKED in two other homes: the leave
                    // sheet's comparison (`swapDecisionDates`, al-swapped-days.js) and the week grid, where
                    // picking AL on the day again warns, and "Use a leave day" makes it count. Pinned by
                    // operations-roster-upload.test.mjs (D2 block).
                    state = 'COVERED';   // manual is already correct — nothing to do
                } else if (!swappedIn && (existing.value === 'SICK' || existing.value === 'AL') && normBase === 'RD' && normParsed === 'RD') {
                    // Absence OR annual leave on a base rest day AND the PDF also shows rest — not a
                    // real conflict; leave the manual override untouched (a CONFLICT's "Use new
                    // roster" would delete the AL). A worked shift in the PDF falls through to CONFLICT.
                    state = 'COVERED';
                } else {
                    state = 'CONFLICT';  // manual differs from PDF — flag it
                }
            }

            states.set(key, {
                state,
                /** Which guard rewrote the parsed value, or null — whatever the state (a Sunday AL on
                 *  a rostered Sunday is a DIFF that carries 'sunday'). A GUARDED row is worded from it. */
                guarded,
                parsedShift,
                // What the row DISPLAYS and SAVES as the incoming value. Keeps the RDW| marker
                // (see displayValue above); differs from parsedShift only where a value was
                // normalised to RD (Sunday AL/SICK/Other, or absence on a base rest day).
                displayShift: displayValue,
                baseShift,
                manualValue: existing?.value ?? null,
                // Carry the override TYPE so the review table can render the 💼 RDW badge: a saved
                // RDW's value is the bare time — the RDW-ness lives in `type`.
                manualType:  existing?.type  ?? null,
                manualReplacedType: existing?.replacedType ?? null,
                manualSource: existing?.source ?? null,   // see replacedFromState
                manualLeaveYear: existing?.leaveYear ?? null,   // see replacedFromState
                manualId:    existing?.id    ?? null,
                otherRecordIds: otherRecordIds(key),
                // FAIL CLOSED ON A SUSPECT ROW (rule 1): a member whose week looks a day out — or
                // anyone at all once the breaker has tripped — starts UNTICKED, so the default
                // action on a misread week stops being "save it". So does a Christmas day (above).
                chosen:      (drift || alignment.blocked) ? false
                    : ((state === 'DIFF' || state === 'REMOVE_IMPORT')
                        ? !christmas && guarded !== 'christmas-spare' && guarded !== 'christmas-other' : null),
                /** 25 or 26 December from 2026: unticked, asked nothing, and the row says why. */
                christmas,
                // 'chosen' for DIFF / REMOVE_IMPORT = true (approved) or false (skipped); a CONFLICT starts on
                // null, which keeps what is saved, exactly as 'manual' does — only 'pdf' writes (rule 1).
                /** 'left'/'right' when THIS member's row looks a day out; null otherwise. */
                drift,
                /** True on every cell of a read the circuit breaker has refused. Per-cell on
                 *  purpose: the save path reads cell states, so it cannot write past this. */
                rosterBlocked: alignment.blocked,
            });
        }
    }

    return states;
}

/**
 * Why a GUARDED row recorded nothing, in the admin's own words. Here, not in the coordinator, so it
 * can be unit-tested in Node.
 *
 * WORDING RULES: what the ROSTER said, then what the app DID; "Absent", never "sick" (GDPR); the
 * rest day stated as the REASON, not a verdict; and never read like an error — a rule has been
 * applied, and the row lets the admin decide whether it fits this day.
 *
 * @param {'sunday'|'sunday-other'|'rest-day'|'before-start'|'christmas-spare'|'christmas-other'|null} guard
 * @param {boolean} [asks] the row asks the swapped-day question
 * @param {boolean} [christmas] 25 or 26 December from 2026, which the app's Christmas leave decides
 * @returns {string}
 */
export function guardCopy(guard, asks = false, christmas = false) {
    // The row's own tag already says "Not recorded", so this is the REASON alone.
    if (guard === 'sunday') {
        return 'Sundays aren\u2019t contracted, so nothing is recorded on them.';
    }
    // Not "a rest day on the base roster": by pattern most of the roster is due at work on these two
    // days, and the app shows them on leave there without anything being recorded (owner, 10 Nov 2026).
    if (guard === 'rest-day' && christmas) {
        return 'The app’s Christmas leave decides 25 and 26 December, so nothing is recorded.';
    }
    // A day before the member's start date: the reason, whatever the roster printed.
    if (guard === 'before-start') {
        return 'Before this member\u2019s start date, so nothing is recorded.';
    }
    if (guard === 'christmas-spare') {
        // Owner, 19 Nov 2026: "Christmas days and Boxing days cannot be spare days even if they fall
        // in a usually spare week."
        return 'Christmas Day and Boxing Day can\u2019t be spare days, so nothing is recorded and the day stays as it is.';
    }
    if (guard === 'christmas-other') {
        // Owner, 21 Nov 2026: "There cannot be training or meeting on December 25th or 26th".
        return 'Training and meetings can\u2019t be on Christmas Day or Boxing Day, so nothing is recorded and the day stays as it is.';
    }
    if (guard === 'sunday-other') {
        // Owner, 7 Nov 2026. "Stays as it is" covers all three cases: a rest Sunday, a rostered
        // Sunday, and one that already holds a saved record.
        return 'Training and meetings can\u2019t be on a Sunday, so nothing is recorded and the day stays as it is.';
    }
    // 'rest-day' (and any future guard, which should add its own line rather than inherit this one).
    // Never point the admin at Change a Shift: there, a bare absence on a base rest day is HIDDEN.
    // The row asks the question itself (owner).
    return asks
        ? 'A rest day on the base roster. Was it a swapped working day? Only then is it recorded.'
        : 'A rest day on the base roster, so nothing is recorded.';
}

/**
 * Does this GUARDED row ask "was this a swapped working day?" (owner). Only the roster reader knows a SWAPPED
 * week, so it is ASKED, never defaulted (unanswered or "rest day" writes nothing). ONLY AN ABSENCE from 30
 * Nov 2026 — leave on a base rest day is recorded unasked (owner), except 25/26 December. Never on a Sunday,
 * never on a breaker-refused read, never on 25/26 December (al-swapped-days.js; owner, 10 Nov 2026).
 * @param {CellState} s a cell state
 * @returns {boolean}
 */
export function swapQuestionApplies(s) {
    return !!s && s.state === 'GUARDED' && s.guarded === 'rest-day' && !s.rosterBlocked && !s.christmas
        && s.parsedShift === 'SICK';
}

/**
 * The value a GUARDED row writes — the roster's own absence or leave, and only when answered
 * "swapped" — or null. The save marks it as covering a swapped-in working day (`replacedType`).
 * @param {CellState} s a cell state
 * @returns {string|null}
 */
export function guardedWriteValue(s) {
    return swapQuestionApplies(s) && s.chosen === 'swapped' ? s.parsedShift : null;
}

/**
 * What a write over this row's saved record must carry forward from it — its type, what IT replaced,
 * and which year's allowance it came out of — or null when nothing is saved there. A write
 * is delete-then-set, so these are the only surviving record of what the day said. ONE builder for
 * every save site: five copies of the object literal are how a field reaches four of them.
 * `source` goes with them, and only when an earlier UPLOAD wrote the record: a later upload supersedes
 * it, so the save does not read it as evidence of what the day was (owner, 30 Nov 2026;
 * `importReplacedType`, roster-import-save.js). A record with no source is a hand-made one.
 * @param {CellState} s a cell state
 * @returns {{type?: string|null, replacedType?: string|null, leaveYear?: number, source?: string}|null}
 */
export function replacedFromState(s) {
    if (!s?.manualId) return null;
    return { type: s.manualType, replacedType: s.manualReplacedType,
             ...(Number.isInteger(s.manualLeaveYear) ? { leaveYear: /** @type {number} */ (s.manualLeaveYear) } : {}),
             ...(s.manualSource === 'roster_import' ? { source: 'roster_import' } : {}) };
}

/**
 * What saving a GUARDED row writes (pure, so the save path is tested, not just the question).
 * "Swapped" records the roster's leave or absence, REPLACING any previous import on the
 * day; "rest day" writes nothing, except that a previous import there is REMOVED — the PDF now says
 * this is not a working day. Unanswered writes nothing at all.
 * @param {CellState} s a cell state @param {string} memberName @param {string} date
 * @returns {Array<{memberName: string, date: string, value: string|null, baseShift: string, swapped?: boolean, replaceId?: string, replacedFrom?: any, deleteOnly?: boolean}>}
 */
export function guardedWrites(s, memberName, date) {
    // ONE gate: the question's own (`swapQuestionApplies`), so a row can write only what it asked
    // about, and never on a read the breaker refused.
    if (!swapQuestionApplies(s)) return [];
    if (s.chosen === 'swapped') return [{ memberName, date, value: s.parsedShift, baseShift: s.baseShift, swapped: true,
        replaceId: s.manualId ?? undefined,
        replacedFrom: replacedFromState(s) }];
    if (s.manualId && s.chosen === 'free') {
        return [{ memberName, date, value: null, baseShift: s.baseShift, replaceId: s.manualId, deleteOnly: true }];
    }
    return [];
}

/**
 * Is this answer a rest day on a day the base roster already rests? Then it is no record at all —
 * the collector writes nothing new there, and the entry control says so in those words.
 * @param {string|null|undefined} value the value an answer would write @param {string} baseShift
 * @returns {boolean}
 */
export function restOverRest(value, baseShift) {
    return typeof value === 'string' && isRestShift(value) && isRestShift(baseShift);
}

/**
 * IS THIS ANSWER THE BASE ROSTER'S OWN DAY? Then it is no record at all (rule 5, owner 16 Dec 2026 — O2): a
 * record equal to the base hides a later base change, and on every later upload it equals the PDF, so it is
 * COVERED and never cleaned up. The same comparison as the MATCH state's — the rest day either way, the bare
 * time, and a weekday Rest Day Working marker still counting as a change (rule 4) — and a rest day over a
 * base rest day (`restOverRest`) is one case of it. Asked of every ANSWER: a picked or entered unreadable
 * cell, and a conflict's "Use new roster".
 * @param {string|null|undefined} value the value the answer would write (`display`, RDW marker kept)
 * @param {string} baseShift @param {string} date ISO
 * @returns {boolean}
 */
export function answerIsBase(value, baseShift, date) {
    if (typeof value !== 'string') return false;
    if (restOverRest(value, baseShift)) return true;
    return normRest(isRdwEncoded(value) ? stripRdw(value) : value) === normRest(baseShift)
        && (isSunday(date) || !isRdwEncoded(value));
}

/**
 * Everything one Save writes — pure, pinned by tests. A ticked DIFF, or a CONFLICT answered "Use new roster",
 * writes the value the row DISPLAYED (`displayShift`) — what was approved lands, and a raw SICK on a base
 * rest day cannot slip past the guard. A ticked REMOVE_IMPORT deletes the stale import. An UNREADABLE row
 * writes only once answered or a reading picked. An answer equal to the base roster only clears what the day
 * held (`answerIsBase`). GUARDED writes `guardedWrites`.
 * THE HARD GATE comes first: a breaker-refused cell writes nothing whatever `chosen` says. Unreachable from
 * today's UI (deleting it leaves the browser suite green); it guards a future renderer, "select all" or
 * Skip-all path.
 * Every write takes the day's OTHER records with it (`alsoDelete`, `otherRecordIds`): an older manual
 * duplicate would outrank the write.
 * @param {Map<string, CellState>} cellStates `computeCellStates` output, keyed "memberName|date"
 * @returns {Array<{memberName: string, date: string, value: string|null, baseShift: string, replaceId?: string, alsoDelete: string[], deleteOnly?: boolean, swapped?: boolean, replacedFrom?: any}>}
 */
export function collectRosterWrites(cellStates) {
    /** @type {any[]} */ const toWrite = [];
    for (const [key, state] of cellStates) {
        const [memberName, date] = key.split('|');
        if (state.rosterBlocked) continue;
        if (state.state === 'DIFF' && state.chosen !== false) {
            toWrite.push({ memberName, date, value: state.displayShift ?? state.parsedShift, baseShift: state.baseShift, replaceId: state.manualId, replacedFrom: replacedFromState(state) });
        }
        if (state.state === 'REMOVE_IMPORT' && state.chosen !== false) {
            toWrite.push({ memberName, date, value: null, baseShift: state.baseShift, replaceId: state.manualId, deleteOnly: true });
        }
        // AN ANSWER EQUAL TO THE BASE IS NO RECORD (`answerIsBase`, rule 5): what the day held before is
        // cleared instead, if anything, and nothing is written in its place.
        const clearsInstead = (/** @type {string} */ value) => answerIsBase(value, state.baseShift, date);
        const clear = () => (state.manualId
            ? [{ memberName, date, value: null, baseShift: state.baseShift, replaceId: state.manualId, deleteOnly: true }] : []);
        // Only an UNREADABLE row holds a reading's index or 'entered' in `chosen` — the state test is belt and
        // braces (an equivalent mutant today), kept so a future state reusing either value cannot write here.
        const answer = state.state !== 'UNREADABLE' ? null
            : (state.chosen === 'entered' && state.entered) ? state.entered
            : (typeof state.chosen === 'number' && state.options?.[state.chosen]) || null;
        if (answer && clearsInstead(answer.display)) {
            toWrite.push(...clear());
        } else if (answer) {
            // `swapped`: leave or an absence on a base rest day, answered "Swapped" in the entry control.
            toWrite.push({ memberName, date, value: answer.display, baseShift: state.baseShift, replaceId: state.manualId, swapped: !!answer.swapped, replacedFrom: replacedFromState(state) });
        }
        toWrite.push(...guardedWrites(state, memberName, date));
        if (state.state === 'CONFLICT' && state.chosen === 'pdf') {
            const value = state.displayShift ?? state.parsedShift;
            if (clearsInstead(value)) toWrite.push(...clear());
            else toWrite.push({ memberName, date, value, baseShift: state.baseShift, replaceId: state.manualId, replacedFrom: replacedFromState(state) });
        }
    }
    for (const w of toWrite) w.alsoDelete = cellStates.get(`${w.memberName}|${w.date}`)?.otherRecordIds ?? [];
    return toWrite;
}

/**
 * What the review's summary and its Save button say — COUNTED FROM THE WRITES `collectRosterWrites`
 * RETURNS, so the button cannot promise one number while Save writes another.
 *
 * `answeredWithNothing` is the entry control's `entryLeftAsRest`, PASSED IN rather than imported:
 * that module imports this one, and the state machine must not import the widget
 * (roster-cell-rules.js header). An unreadable row answered "a rest day — nothing to record" writes
 * nothing and is not a cell nobody could read.
 * @param {Map<string, CellState>} cellStates
 * @param {(st: CellState) => boolean} [answeredWithNothing]
 * @returns {{ blocked: boolean, updates: number, clears: number, conflictsTotal: number,
 *             conflictsSwitched: number, unreadable: number, heldBack: number, christmasHeld: number,
 *             anySuspect: boolean }}
 */
export function reviewOutcome(cellStates, answeredWithNothing = () => false) {
    const all = [...cellStates.values()];
    const writes = collectRosterWrites(cellStates);
    const clears = writes.filter(w => w.deleteOnly).length;
    const conflicts = all.filter(st => st.state === 'CONFLICT');
    const answered = (/** @type {CellState} */ st) => (typeof st.chosen === 'number' && !!st.options?.[st.chosen])
        || (st.chosen === 'entered' && !!st.entered) || answeredWithNothing(st);
    return {
        blocked: all.some(st => st.rosterBlocked),
        updates: writes.length - clears,
        clears,
        conflictsTotal: conflicts.length,
        conflictsSwitched: conflicts.filter(st => st.chosen === 'pdf').length,
        unreadable: all.filter(st => st.state === 'UNREADABLE' && !answered(st)).length,
        // SAY WHAT IS BEING WITHHELD: a suspect member's unticked rows reach no count above. Only
        // rows STILL unticked: one the admin has checked and ticked is counted as a write.
        heldBack: all.filter(st => st.drift && (st.state === 'DIFF' || st.state === 'REMOVE_IMPORT') && st.chosen === false).length,
        // A Christmas day withheld for its own reason (owner, 10 Nov 2026) — counted once, so a
        // drifted row is never both "held back" and "not selected".
        christmasHeld: all.filter(st => st.christmas && !st.drift
            && (st.state === 'DIFF' || st.state === 'REMOVE_IMPORT') && st.chosen === false).length,
        anySuspect: all.some(st => st.drift),
    };
}

/**
 * The summary above the review list, as HTML — '' when there is nothing to say. Every value in it
 * is a count, so nothing here needs escaping.
 * @param {ReturnType<typeof reviewOutcome>} o
 * @returns {string}
 */
export function outcomeHtml(o) {
    const line = (/** @type {string} */ cls, /** @type {string} */ k, /** @type {number} */ n, /** @type {string} */ words) =>
        `<div class="ro-line ${cls}"><span class="ro-k">${k}</span><span><strong>${n}</strong> ${words}</span></div>`;
    const lines = [];
    if (o.updates > 0) lines.push(line('ro-up', '✓', o.updates, `day${o.updates !== 1 ? 's' : ''} will be updated`));
    if (o.clears > 0) lines.push(line('ro-clear', '✓', o.clears, `old ${o.clears !== 1 ? 'entries' : 'entry'} will be cleared`));
    if (o.conflictsTotal > 0) {
        const kept = o.conflictsTotal - o.conflictsSwitched;
        const detail = o.conflictsSwitched > 0
            ? `${o.conflictsSwitched} switched to the new roster, ${kept} kept as you saved`
            : 'kept as you saved — change below if needed';
        lines.push(line('ro-choice', '?', o.conflictsTotal, `${o.conflictsTotal !== 1 ? 'days need' : 'day needs'} your choice — ${detail}`));
    }
    if (o.unreadable > 0) lines.push(line('ro-read', '⚠', o.unreadable, `cell${o.unreadable !== 1 ? 's' : ''} couldn’t be read — nothing saved`));
    if (o.heldBack > 0) {
        lines.push(line('ro-read', '⚠', o.heldBack,
            `day${o.heldBack !== 1 ? 's' : ''} held back — the week may be a day out, so nothing there is selected`));
    }
    if (o.christmasHeld > 0) {
        lines.push(line('ro-read', '⚠', o.christmasHeld,
            `day${o.christmasHeld !== 1 ? 's' : ''} not selected — the app’s Christmas leave decides 25 and 26 December`));
    }
    if (!lines.length) return '';
    const hint = (o.updates > 0 || o.clears > 0)
        ? `<p class="ro-hint">Ticked rows will save — tap a ✓ to skip that row.${
            o.anySuspect ? ' Rows flagged as possibly a day out start unticked; tick only what you have checked against the PDF.' : ''}</p>`
        : '';
    // An h3: it sits straight under the card's h2 (axe heading-order; drawing audit B8 — it was an h4).
    return `<h3 class="ro-h">When you tap “Save changes”</h3>${lines.join('')}${hint}`;
}

/** The states that get a row in the review: a change, a question, or a day the app declined to record.
 *  Asked of a day the review may not hold, so it takes undefined. @type {Set<string|undefined>} */
const ROW_STATES = new Set(['DIFF', 'REMOVE_IMPORT', 'CONFLICT', 'UNREADABLE', 'GUARDED']);

/**
 * One person's review section: which days get a row, the badge count, whether Skip all is offered. A GUARDED
 * row is a notice, not counted. SKIP ALL IS OFFERED WHEREVER A ROW CAN WRITE (an answered rest-day question
 * writes too, so all-guarded keeps the way back).
 * @param {string} memberName
 * @param {string[]} dates the week's dates, in order
 * @param {Map<string, CellState>} cellStates keyed `member|date`
 * @returns {{ changedDates: string[], pendingCount: number, canWrite: boolean }}
 *   no `changedDates` means the person gets no section at all
 */
export function personSummary(memberName, dates, cellStates) {
    const stateOf = (/** @type {string} */ d) => cellStates.get(`${memberName}|${d}`);
    const changedDates = dates.filter(d => ROW_STATES.has(stateOf(d)?.state));
    const pendingCount = changedDates.filter(d => stateOf(d)?.state !== 'GUARDED').length;
    const canWrite = pendingCount > 0 || changedDates.some(d => {
        const s = stateOf(d);
        return s?.state === 'GUARDED' && swapQuestionApplies(s);
    });
    return { changedDates, pendingCount, canWrite };
}

/**
 * The inner HTML of a GUARDED review row. Pure, so the markup the admin answers is tested beside the
 * rule it asks about.
 *
 * THE TAG RIDES IN THE DAY LINE, AND WHAT THE ROSTER SAID GETS A LINE OF ITS OWN (the "Your choice"
 * card's shape) — a three-column row overlapped on a phone with large text.
 *
 * WHAT IS SAVED NOW WEARS ITS BADGE (5 Dec 2026): `heldDisplay` is the review's `manualShiftDisplay`, which
 * restores the 💼 RDW badge a stored rest-day-working shift loses (its value is the bare time), so "Saved
 * now" no longer shows a saved RDW as a plain shift, or a code such as `RD` or `TRG`. Without it, the
 * escaped value is shown.
 * @param {{ key: string, s: any, dayName: string, dateStr: string, badgeHtml: string,
 *           esc: (v: string) => string, heldDisplay?: (s: any) => string }} a
 * @returns {string}
 */
export function guardedRowHtml({ key, s, dayName, dateStr, badgeHtml, esc, heldDisplay }) {
    const asks = swapQuestionApplies(s);
    const recording = guardedWriteValue(s) !== null;
    // WHAT IS SAVED NOW, AND WHAT THE ANSWER DOES TO IT: "Rest day — leave it" DELETES an old import
    // (guardedWrites → deleteOnly), and leaving the row unanswered keeps it — so both are shown.
    const held = s.manualId && s.manualValue != null ? String(s.manualValue) : null;
    const clearing = !recording && !!held && s.chosen === 'free';
    const btn = (/** @type {string} */ v, /** @type {boolean} */ on, /** @type {string} */ label) =>
        `<button type="button" class="roster-choice-btn${on ? ' is-chosen' : ''}" data-key="${esc(key)}" data-swap="${v}" aria-pressed="${on}">${label}</button>`;
    return `
        <div class="roster-cb-day">
            <div class="roster-chg-day"><span class="roster-day-abbr">${dayName}</span><span class="roster-day-date">${dateStr}</span></div>
            <span class="roster-act ${recording ? 'act-update' : clearing ? 'act-clear' : 'act-none'}">${recording ? 'Will record' : clearing ? 'Will clear' : held ? 'Kept as saved' : 'Not recorded'}</span>
        </div>
        <div class="roster-guard-said"><span class="roster-guard-lab">Roster</span><span class="roster-guard-val${recording ? ' is-recorded' : ''}">${badgeHtml}</span></div>
        ${held ? `<div class="roster-guard-said roster-guard-held"><span class="roster-guard-lab">Saved now</span><span class="roster-guard-val">${heldDisplay ? heldDisplay(s) : esc(held === 'SICK' ? 'Absent' : held)}</span></div>` : ''}
        <p class="roster-guard-note">${guardCopy(s.guarded, asks, !!s.christmas)}</p>
        ${asks ? `<div class="roster-pick roster-guard-pick" role="group" aria-label="Was this a swapped working day?">
            ${btn('yes', s.chosen === 'swapped', 'Swapped \u2014 record it')}${btn('no', s.chosen === 'free', 'Rest day \u2014 leave it')}
        </div>` : ''}`;
}


/**
 * The action tag's STYLE on an UNREADABLE row: `act-read` until the admin has answered it,
 * `act-choice` once something WILL be written (owner-approved). Both unreadable row shapes look alike
 * while unanswered. PRESENTATION ONLY — it reads `chosen`, never decides it.
 *
 * @param {CellState|null|undefined} s an UNREADABLE cell state
 * @returns {'act-read'|'act-choice'}
 */
export function unreadableTagClass(s) {
    const picked  = typeof s?.chosen === 'number' && !!s.options?.[s.chosen];
    const entered = s?.chosen === 'entered' && !!s.entered;
    return picked || entered ? 'act-choice' : 'act-read';
}

/** The fields a review row's CONTROLS write — the admin's answers. Every other field on a row is
 *  `computeCellStates`'s, so a fresh read recomputes it. */
const ANSWER_FIELDS = /** @type {const} */ (['chosen', 'preSkip', 'entered', 'draft']);

/** One computed row as text, its keys in a fixed order, so two rows compare whatever order they were
 *  built in. Every value a row holds is plain data (strings, numbers, nulls, arrays, small objects).
 *  @param {unknown} v @returns {string} */
function rowText(v) {
    if (Array.isArray(v)) return `[${v.map(rowText).join(',')}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${rowText(/** @type {Record<string, unknown>} */ (v)[k])}`).join(',')}}`;
    return JSON.stringify(v) ?? 'undefined';
}

/**
 * The admin's answers carried onto the review redrawn after a refused Save (`saveRosterWrites`): recomputed
 * alone, every row returns to its DEFAULT and a second Save writes what was left out. A row keeps its answers
 * only when the fresh read gives it EXACTLY what the first did (every field, compared whole).
 * SKIP ALL IS A PERSON'S: handed back, not carried — each skipped person's rows get their pre-skip ticks
 * (`preSkip`) and the page presses Skip all again once drawn. CONFLICT, GUARDED and UNREADABLE need nothing
 * undone.
 * @param {Map<string, CellState>} answered  the review as the admin left it
 * @param {Map<string, CellState>} before    `computeCellStates` on what that review LOADED — its defaults
 * @param {Map<string, CellState>} fresh     `computeCellStates` on the week read again; answers are copied INTO it
 * @param {string[]} [skipped]         the people whose section was skipped
 * @returns {{ states: Map<string, CellState>, changed: string[] }}  `changed`: the rows started again from their default
 */
export function carryReviewAnswers(answered, before, fresh, skipped = []) {
    const skippedPeople = new Set(skipped);
    /** @type {string[]} */
    const changed = [];
    for (const [key, row] of fresh) {
        const was = answered.get(key), base = before.get(key);
        if (!was || !base) continue;
        if (rowText(base) !== rowText(row)) { changed.push(key); continue; }
        // Each field onto the same field of a row of the same shape; the checker cannot follow a union key.
        for (const field of ANSWER_FIELDS) if (field in was) /** @type {Record<string, unknown>} */ (row)[field] = was[field];
        if (skippedPeople.has(key.slice(0, key.lastIndexOf('|'))) && (row.state === 'DIFF' || row.state === 'REMOVE_IMPORT')) {
            row.chosen = was.preSkip ?? true;
        }
    }
    return { states: fresh, changed };
}

// ── WHAT EACH REVIEW CONTROL DOES TO ITS ROW (ops audit D6, 16 Dec 2026) ─────────────────────────────
// Rules, not painting — what Skip all takes back, what Restore hands back, that a refused read's tick is
// inert — so they sit beside the state they change, where Node can test them. The page only paints.

/** An empty, closed entry draft: what Skip, a picked reading and Skip all leave behind. @returns {EntryDraft} */
const closedDraft = () => ({ type: null, from: '', to: '', open: false });

/**
 * A DIFF or REMOVE_IMPORT row's tick pressed. A REFUSED READ HAS NO PER-ROW OVERRIDE (a live tick is the escape
 * hatch the breaker exists to close), so there the press changes nothing.
 * @param {CellState} s @returns {boolean|null} whether the row is now ticked; null when nothing changed
 */
export function pressTick(s) {
    if (s.rosterBlocked || (s.state !== 'DIFF' && s.state !== 'REMOVE_IMPORT')) return null;
    s.chosen = s.chosen === false;
    return s.chosen;
}

/**
 * Skip all (`nowSkipped`) or Restore on one of a person's rows; returns the part of the row to repaint, or null.
 *  · DIFF / REMOVE_IMPORT: Skip all keeps the tick the row HAD (`preSkip`), and Restore hands it back — a
 *    drift-suspect row starts unticked and one the admin unticked stays so; re-ticking either is a silent save.
 *  · CONFLICT: both cancel "Use new roster"; Restore does not re-pick it (O5, 16 Dec 2026: the safe direction).
 *  · GUARDED: an ANSWERED rest day writes, so Skip all clears the answer, or the inert section would still be
 *    written. Restore does not re-answer.
 *  · UNREADABLE: SKIP ALL MUST SKIP THE ROW THE ADMIN WAS LEAST SURE ABOUT — the pick, the entry and its editor
 *    go. Restore does not re-pick: there is no safe default, which is why the row starts on neither.
 * @param {CellState} s @param {boolean} nowSkipped @returns {'tick'|'conflict'|'guarded'|'unreadable'|null}
 */
export function skipRow(s, nowSkipped) {
    if (s.state === 'DIFF' || s.state === 'REMOVE_IMPORT') {
        if (nowSkipped) s.preSkip = s.chosen !== false;
        s.chosen = nowSkipped ? false : (s.preSkip ?? true);
        return 'tick';
    }
    if (s.state === 'CONFLICT') { s.chosen = 'manual'; return 'conflict'; }
    if (s.state === 'GUARDED' && nowSkipped && s.chosen != null) { s.chosen = null; return 'guarded'; }
    if (s.state === 'UNREADABLE' && nowSkipped) { s.chosen = null; s.entered = null; s.draft = closedDraft(); return 'unreadable'; }
    return null;
}

/** The rest-day question answered — only on a row that ASKS it (`swapQuestionApplies`).
 *  @param {CellState} s @param {boolean} swapped @returns {boolean} whether the answer was taken */
export function answerSwap(s, swapped) {
    if (!swapQuestionApplies(s)) return false;
    s.chosen = swapped ? 'swapped' : 'free';
    return true;
}

/** A reading picked on an UNREADABLE row, or Skip. EITHER IS THE ANSWER, so the entry and its editor go: left
 *  open, the editor said "this day will be saved" of a value Save no longer wrote.
 *  @param {CellState} s @param {string} opt a reading's index, or 'skip' */
export function pickReading(s, opt) {
    s.chosen = opt === 'skip' ? null : Number(opt);
    s.entered = null;
    s.draft = closedDraft();
}

/** The entry editor opened or shut. SHUTTING IT KEEPS THE ENTRY — a disclosure must never discard a committed
 *  value; only Skip or a reading un-chooses it. @param {CellState} s @returns {boolean} whether it is now open */
export function toggleEntryOpen(s) {
    const open = !s.draft?.open;
    s.draft = { ...(s.draft || { type: null, from: '', to: '' }), open };
    return open;
}

/** A CONFLICT answered; anything but 'pdf' keeps what is saved.
 *  @param {CellState} s @param {string|undefined} pick the button's `data-pick` @returns {boolean} the new roster is used */
export function pickConflict(s, pick) {
    s.chosen = pick === 'pdf' ? 'pdf' : 'manual';
    return s.chosen === 'pdf';
}

/**
 * DOES LEAVING THIS REVIEW LOSE WORK? While Save would write anything, or an unreadable row holds an entry the
 * admin has started — the page's sign-out, logo, drawer and unload questions (`rosterUploadBusy`). A refused
 * read writes nothing and takes no entry, so it holds none.
 * @param {Map<string, CellState>} states @returns {boolean}
 */
export function unsavedWork(states) {
    if (collectRosterWrites(states).length) return true;
    for (const st of states.values()) if (st.state === 'UNREADABLE' && !st.rosterBlocked && st.draft?.type) return true;
    return false;
}
