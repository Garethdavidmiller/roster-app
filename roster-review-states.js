// @ts-check
/**
 * roster-review-states.js — what state every cell of the roster review is in, and whether it is TICKED.
 *
 * Owns: `computeCellStates`, the `chosen` default, what each review control does to it (`pressTick`, `skipRow` and
 * their siblings), what one Save writes and says (`collectRosterWrites`, `reviewOutcome`), which answers survive a
 * refused Save (`carryReviewAnswers`), which days get a row (`personSummary`), and whether leaving loses work
 * (`unsavedWork`). Not the parse, the table's DOM (roster-review-rows.js), the entry control, or any write. Pure and
 * Firebase-free. Read first: `.claude/rules/roster-import.md`.
 *
 * ── THE FIVE THINGS AN EDIT CAN SILENTLY BREAK ──
 *   1. THE DEFAULT IS NEVER "WRITE IT" where anything is in doubt. A DIFF or REMOVE_IMPORT starts ticked (`chosen:
 *      true`), but `false` for a drifted member, on a read the breaker refused and on 25/26 December (owner decision;
 *      `isChristmasClosureDate`). Every other state starts `null`, which writes nothing.
 *   2. THE ALIGNMENT VERDICT IS TAKEN ONCE, HERE, because `chosen` is decided here. The page draws its banner from the
 *      same verdict (`alignmentOf`), never a second assessment.
 *   3. AN UNREADABLE CELL NEVER WRITES ITS SENTINEL, and every offered reading passes the same `normaliseCellValue`
 *      guards: picking must not bypass them (a Sunday AL, say).
 *   4. RDW-PARITY IS PART OF "COVERED", AND OF "MATCH": stored `shift 14:30-22:00` and incoming `RDW|14:30-22:00` are
 *      equal on the bare time, so without the type check the overtime reclassification is silently dropped (and a
 *      weekday RDW at the base hours is a change). Sundays excluded on purpose.
 *   5. A PREVIOUS IMPORT AND A MANUAL ENTRY ARE DIFFERENT THINGS (`heldByHand`): REMOVE_IMPORT DELETES a stale import
 *      that now matches the base, rather than writing a base-matching override that would mask a later base change.
 */

import { getBaseShift } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { ROSTER_IMPORT, isRosterImport, shouldReplaceOverride, isContractedWorkOverride, contractEvidence, isBeforeMemberStart, isRestShift } from './override-utils.js';
import { normaliseCellValue, RDW_PREFIX, isRdwEncoded, stripRdw, UNKNOWN_PREFIX, isUnknownEncoded, stripUnknown,
    normRest, isTimeRange, findTimeRange, cellOf } from './roster-cell-rules.js';
import { assessRosterAlignment, memberOnReview } from './roster-alignment.js';
import { isChristmasClosureDate } from './christmas-leave.js';

/** Why the app's own rules rewrote what the roster printed, or null.
 *  @typedef {ReturnType<typeof normaliseCellValue>['guarded']} CellGuard */
/** One reading of a cell after the guards: an offered pick, or what the admin entered — `swapped` when it is an absence
 *  answered as covering a swapped-in working day (roster-entry-control.js).
 *  @typedef {ReturnType<typeof normaliseCellValue> & { swapped?: boolean }} CellReading */
/**
 * The admin's in-progress entry on an UNREADABLE row (roster-entry-control.js): which pill is down, the time boxes as
 * typed, and `swap`, the answer to "was it a swapped working day?". An absent field reads as empty.
 * @typedef {{ type?: string|null, from?: string, to?: string, open?: boolean, flavour?: string|null,
 *             rdw?: boolean, swap?: 'yes'|'no' }} EntryDraft
 */
/**
 * One review row — `computeCellStates`'s answer for a member's day. The `saved*` fields are the day's record, whoever wrote
 * it (`heldByHand` says which), null when it holds none. `date` is carried by an UNREADABLE row (for its entry control) and a before-start one.
 * `chosen` is the row's answer: true or false (DIFF, REMOVE_IMPORT), 'manual' or 'pdf' (CONFLICT), a reading's index or
 * 'entered' (UNREADABLE), 'swapped' or 'free' (a GUARDED rest-day absence), null while unanswered. `preSkip`: the tick
 * a person's Skip all took away, so it can be handed back; `skipped`: the person is skipped. `outdatedIds`: see `outdatedUnder`.
 * @typedef {{
 *   state: 'MATCH'|'GUARDED'|'DIFF'|'CONFLICT'|'COVERED'|'REMOVE_IMPORT'|'UNREADABLE',
 *   guarded?: CellGuard|'before-start', date?: string, christmas: boolean,
 *   parsedShift: string, displayShift?: string, baseShift: string,
 *   savedValue: string|null, savedId: string|null, savedType: string|null, savedReplacedType: string|null,
 *   savedSource: string|null, savedLeaveYear: number|null, otherRecordIds: string[], outdatedIds?: string[], skipped?: boolean,
 *   chosen: boolean|number|'manual'|'pdf'|'entered'|'swapped'|'free'|null, preSkip?: boolean,
 *   options?: CellReading[]|null, entered?: CellReading|null, draft?: EntryDraft,
 *   drift: import('./roster-alignment.js').Drift|null, rosterBlocked: boolean,
 * }} CellState
 */

/** Who decides Christmas Day and Boxing Day (owner decision), as every line about them says it, after "the". */
export const CHRISTMAS_DECIDES = 'app’s Christmas leave decides 25 and 26 December';
/** Why a Christmas Day or Boxing Day row starts unticked — the row's note. */
export const CHRISTMAS_NOTE = `Not selected — the ${CHRISTMAS_DECIDES}.`;

// Defined once, in roster-cell-rules.js; re-exported for the renderer and the tests.
export { RDW_PREFIX, isRdwEncoded, stripRdw, UNKNOWN_PREFIX, isUnknownEncoded, stripUnknown };

/** The verdict beside the states it decided (rule 2).
 *  @type {WeakMap<Map<string, CellState>, ReturnType<typeof assessRosterAlignment>>} */
const VERDICTS = new WeakMap();

/**
 * The alignment verdict `computeCellStates` took for these states, which the page's stop banner and drift warnings are
 * drawn from, so the words and the ticks cannot come from two assessments (rule 2). Throws for any other Map.
 * @param {Map<string, CellState>} states @returns {ReturnType<typeof assessRosterAlignment>}
 */
export function alignmentOf(states) {
    const verdict = VERDICTS.get(states);
    if (!verdict) throw new TypeError('alignmentOf: these states were not made by computeCellStates');
    return verdict;
}

/**
 * The state of a day that already holds an entry made BY HAND: it stands unless the admin says otherwise, so this
 * decides only whether they are told the roster disagrees.
 * @param {{ held: string, guarded: CellGuard, parsedShift: string, christmas: boolean, normParsed: string,
 *           normBase: string, swappedIn: boolean, matches: boolean }} d
 *   `held` the entry's value; `parsedShift` what the roster printed; `matches` the two already say the same
 * @returns {'GUARDED'|'COVERED'|'CONFLICT'}
 */
function stateOverHandEntry({ held, guarded, parsedShift, christmas, normParsed, normBase, swappedIn, matches }) {
    // AN ABSENCE THE ROSTER MARKS ON A REST DAY, OVER LEAVE OR A REST DAY (owner, 23 Dec 2026): the guard has turned it
    // into a rest day, so both would read as "already right" below and nobody would be told. The row asks what it asks
    // over an empty day; the entry stays unless the answer is "swapped" (`guardedWrites`).
    if (guarded === 'rest-day' && parsedShift === 'SICK' && !christmas && (held === 'AL' || isRestShift(held))) return 'GUARDED';
    // ALREADY RIGHT INCLUDES HAND-BOOKED LEAVE ON A BASE REST DAY THAT COSTS NOTHING (owner decision): a legacy record,
    // or a `rosterChanges` move that made a booked working day a rest day. The roster's own leave there counts
    // (`importReplacedType`), so the two differ in COST alone.
    // Not a CONFLICT: both sides would read "AL". Not a ticked rewrite: the review never replaces a hand-made record by
    // default. The cost question is ASKED in two other homes: the leave sheet's comparison (`swapDecisionDates`,
    // al-swapped-days.js) and the week grid, where picking AL on the day again warns. Pinned by
    // operations-roster-upload.test.mjs (D2 block).
    if (matches) return 'COVERED';
    // Absence OR leave on a base rest day AND the PDF also shows rest: not a real conflict, and "Use new roster" would
    // delete the AL. A worked shift in the PDF falls through.
    if (!swappedIn && (held === 'SICK' || held === 'AL') && normBase === 'RD' && normParsed === 'RD') return 'COVERED';
    return 'CONFLICT';
}

/** A saved record, as the review reads one. @typedef {{ id: string, memberName: string, date: string, value: string, type?: string,
 *   replacedType?: string, source?: string, leaveYear?: number }} SavedRecord */

/**
 * What each day already holds: the record the review shows, and every OTHER one of that day.
 * @param {SavedRecord[]} existingOverrides
 */
function savedRecords(existingOverrides) {
    // `shouldReplaceOverride`: manual beats import, and newer beats older within a source class.
    /** @type {Map<string, SavedRecord>} */ const shown = new Map();
    for (const o of existingOverrides) {
        const key = `${o.memberName}|${o.date}`;
        if (shouldReplaceOverride(shown.get(key), o)) shown.set(key, o);
    }
    return {
        /** @param {string} key */ shown: key => shown.get(key),
        // The save deletes them all: an older copy would resurface over the new roster once the winner was replaced.
        /** @param {string} key @returns {string[]} */
        others: key => existingOverrides.filter(o => `${o.memberName}|${o.date}` === key && o.id !== shown.get(key)?.id).map(o => o.id),
    };
}

/**
 * THE LATER UPLOAD WINS UNDER A HAND CHANGE TOO: the earlier uploads' entries under one that is kept, where this roster
 * prints something else. Left there, one would show as the roster's own once the change was deleted, so the Save clears it.
 * @param {SavedRecord[]} ofDay @param {string|undefined} printed `displayShift` @param {string} date @returns {string[]}
 */
function outdatedUnder(ofDay, printed = '', date) {
    const rdw = isRdwEncoded(printed), now = normRest(stripRdw(printed));
    return ofDay.filter(o => isRosterImport(o) && (normRest(o.value) !== now
        || (!isSunday(date) && isTimeRange(now) && (o.type === 'rdw') !== rdw))).map(o => o.id);
}

/**
 * The day's saved record as a row carries it. The TYPE, because a saved RDW's value is the bare time; the source and
 * leave year: see `replacedFromState`.
 * @param {SavedRecord|undefined} existing
 */
const savedFields = existing => /** @type {Pick<CellState, 'savedValue'|'savedId'|'savedType'|'savedReplacedType'|'savedSource'|'savedLeaveYear'>} */ ({
    savedValue: existing?.value ?? null, savedId: existing?.id ?? null, savedType: existing?.type ?? null,
    savedReplacedType: existing?.replacedType ?? null, savedSource: existing?.source ?? null, savedLeaveYear: existing?.leaveYear ?? null,
});

/**
 * How much of a person's Monday to Saturday was read, which decides what a rest-day Sunday may be trusted to say.
 *  · 'none' (a decided default): every weekday is a question, so the Sunday is one too: a blank Sunday must not
 *    pre-tick a rest day over a rostered or worked one.
 *  · 'some' (owner decision): a Sunday rest day that would REMOVE WORK is a question. It is the second-roster person
 *    (one Saturday read, the rest blank): the main sheet's import of their worked Sunday must not be pre-ticked away by
 *    a blank on a sheet that was never about them.
 * @param {Record<string, string>|undefined} shifts @param {string[]} dates @returns {'none'|'some'|'all'}
 */
function weekdaysRead(shifts, dates) {
    const unread = (/** @type {string|undefined} */ v) => !v || v === 'RDW' || isUnknownEncoded(v);
    const weekdays = dates.filter(d => !isSunday(d));
    const missing = weekdays.filter(d => unread(shifts?.[d])).length;
    if (!missing) return 'all';
    return missing === weekdays.length ? 'none' : 'some';
}

/** What the roster printed for a day, or the question it leaves. @param {string|undefined} read */
function printedShift(read) {
    // A day the response does not carry is a QUESTION, not a rest day (the blank-cell rule).
    if (!read) return `${UNKNOWN_PREFIX}no value for this day in the read — check the PDF`;
    // Bare 'RDW' = the AI omitted the shift time. Saved as {type:'rdw', value:'RDW'} firestore.rules would reject it,
    // failing the WHOLE chunk, so it is an UNREADABLE row instead.
    return read === 'RDW' ? `${UNKNOWN_PREFIX}RDW (no time on roster)` : read;
}

/**
 * A Sunday on a row not wholly read: kept, or turned into the question `weekdaysRead` says it is.
 * @param {string} printed @param {'none'|'some'|'all'} weekdays @param {string} baseShift @param {SavedRecord|undefined} existing
 */
function sundayAsRead(printed, weekdays, baseShift, existing) {
    if (weekdays === 'none') {
        const read = /** @type {Record<string, string>} */ ({ RD: 'rest day', OFF: 'rest day', SICK: 'Absent' })[printed]
            ?? (isRdwEncoded(printed) ? `RDW ${stripRdw(printed)}` : printed);
        return `${UNKNOWN_PREFIX}Sunday (${read}) — nothing else on this row was read; check the PDF`;
    }
    // Work the rest day would take away: the base's, or a saved record's.
    const removesWork = !isRestShift(baseShift) || (!!existing && !isRestShift(normRest(existing.value)));
    return weekdays === 'some' && isRestShift(printed) && removesWork
        ? `${UNKNOWN_PREFIX}Sunday (rest day) — part of this row wasn’t read; check the PDF` : printed;
}

/** @param {CellGuard} guarded @param {string} printed */
const isLeaveOnRest = (guarded, printed) => guarded === 'rest-day' && (printed === 'AL' || printed === 'SICK');
/** Printed on 25 or 26 December, and nothing the app may write there (owner decision). @param {CellGuard} guarded */
const isChristmasRefusal = guarded => guarded === 'christmas-spare' || guarded === 'christmas-other';

/**
 * The readings an UNREADABLE cell offers as a pick, when the server said which two disagreed, else null. Each goes
 * through the SAME normalisation as a parsed value (rule 3).
 * @param {unknown} candidates @param {string} baseShift @param {string} date @returns {CellReading[]|null}
 */
function offeredReadings(candidates, baseShift, date) {
    if (!Array.isArray(candidates)) return null;
    // A BARE 'RDW' IS NOT A READING ANYTHING CAN WRITE (firestore.rules refuses it). Beside a reading that carries a
    // time it is "rest day worked, at that time"; else it is dropped.
    const pairedTime = candidates.map(findTimeRange).find(Boolean) ?? null;
    const readings = candidates.map(v => (v === 'RDW' ? (pairedTime ? `${RDW_PREFIX}${pairedTime}` : null) : v)).filter(v => v != null);
    const normalised = readings.map(v => normaliseCellValue(v, baseShift, date));
    // AN ABSENCE ON A BASE REST DAY (OR LEAVE ON 25/26 DECEMBER) IS NOT A "REST" BUTTON: such a cell offers no
    // readings. The row shows both as the server wrote them, and the entry below asks the swapped-day question of an
    // absence.
    if (normalised.some(o => o.guarded === 'rest-day')) return null;
    const options = normalised
        // Readings nothing may write (owner decisions): a Sunday training or meeting day; a spare or Other day on 25 or
        // 26 December.
        .filter(o => o.guarded !== 'sunday-other' && !isChristmasRefusal(o.guarded))
        // A pair that would WRITE the same thing is one answer. Compared on `display`, which the save writes (`value`
        // strips the RDW marker).
        .filter((o, i, all) => all.findIndex(x => x.display === o.display) === i);
    // …SO TWO READINGS OF THE SAME HOURS ARE OFFERED AS ONE ("MEET 10:00-14:00" beside "10:00-14:00" on a Sunday). A
    // lone rest day is not: written on a rostered Sunday it would take the shift away.
    const oneAnswer = readings.length > 1 && options.length === 1 && options[0].value !== 'RD';
    return options.length > 1 || oneAnswer ? options : null;
}

/**
 * The state of a day that holds nothing, or only an earlier IMPORT.
 * @param {{ existing: SavedRecord|undefined, printed: string, normParsed: string, guarded: CellGuard, christmas: boolean,
 *           rdwMatches: boolean, matchesBase: boolean }} d
 * @returns {CellState['state']}
 */
function stateOverImport({ existing, printed, normParsed, guarded, christmas, rdwMatches, matchesBase }) {
    // An absence the guard made a rest day is still a question, over an earlier upload's rest day too (last branch).
    const asks = isLeaveOnRest(guarded, printed) && !christmas;
    if (existing && normRest(existing.value) === normParsed && rdwMatches && !asks) return 'COVERED';
    // A genuine change, or a stale import to replace: approving deletes it (replaceId) and writes the new value.
    if (!matchesBase) return 'DIFF';
    // PDF now matches the base roster.
    //  • No override to clean up → MATCH, UNLESS it only matches because a guard REWROTE it: MATCH rows are not
    //    rendered, so the day would vanish. GUARDED writes nothing either, but SAYS so: the app may not answer the
    //    swapped-day question in silence just because the fact arrived by PDF.
    if (!existing) return guarded ? 'GUARDED' : 'MATCH';
    //  • A stale previous import still exists → REMOVE_IMPORT: delete it and write NOTHING (rule 5).
    //  • …EXCEPT A REST DAY THE ROSTER MARKS AS AN ABSENCE: that import is the ANSWER to the swap question
    //    ("Swapped — record it"), not stale. The same import again → COVERED; a different one → the question is asked
    //    again.
    //  • On Christmas Day and Boxing Day (leave comes here too) nothing is asked, so a different import there is a
    //    "Back to normal" row, unticked as every row on those two days starts.
    if (isLeaveOnRest(guarded, printed)) {
        if (normRest(existing.value) === printed) return 'COVERED';
        if (asks) return 'GUARDED';
    }
    return 'REMOVE_IMPORT';
}

/**
 * The state of a day the roster was READ on, with the incoming value the row shows and saves (`displayShift`: it keeps
 * the RDW| marker, and differs from what was printed only where a guard made it RD) and which guard rewrote it,
 * whatever the state (a Sunday AL on a rostered Sunday is a DIFF that carries 'sunday').
 * @param {string} printed @param {string} baseShift @param {string} date @param {boolean} christmas @param {SavedRecord|undefined} existing
 * @returns {Pick<CellState, 'state'|'displayShift'> & { guarded: CellGuard }}
 */
function readDayState(printed, baseShift, date, christmas, existing) {
    const { value: normParsed, display: displayShift, guarded } = normaliseCellValue(printed, baseShift, date);
    const normBase = normRest(baseShift), isSun = isSunday(date);
    const byHand = existing && !isRosterImport(existing) ? existing : null;   // no source field → treat as manual

    // A TRAINING OR MEETING DAY CANNOT BE ON A SUNDAY (owner decision), so a roster saying one is not a change to make,
    // whatever the day holds. NOR CAN 25 OR 26 DECEMBER BE A SPARE OR OTHER DAY (owner decision): over nothing or a
    // hand-made record it is GUARDED; over an EARLIER IMPORT it is read as a printed rest day is, and the row offers to
    // clear the stale import (unticked).
    if (guarded === 'sunday-other' || (isChristmasRefusal(guarded) && (!existing || byHand))) return { state: 'GUARDED', displayShift, guarded };

    // The RDW-ness of the existing override and the incoming value must MATCH for a timed value to be COVERED (rule 4).
    // Sundays are EXCLUDED: a worked Sunday is stored as rdw but arrives as a plain time, so every one would
    // false-CONFLICT.
    const rdwMatches = isSun || !isTimeRange(normParsed) || ((existing?.type === 'rdw') === isRdwEncoded(printed));
    if (!byHand) {
        // …AND AGAINST THE BASE ROSTER: a base shift is never rest-day working, so a weekday marked RDW at the base's
        // own hours is a change.
        const matchesBase = normParsed === normBase && (isSun || !isRdwEncoded(printed));
        return { state: stateOverImport({ existing, printed, normParsed, guarded, christmas, rdwMatches, matchesBase }), displayShift, guarded };
    }

    // A HAND-RECORDED SWAP MAKES THE ROSTER'S LEAVE REAL: a shift recorded on a base rest day says the member was
    // contracted to work it, so leave or an absence the PDF marks there is shown and written as the roster's own value,
    // carrying the swap forward as `replacedType`. The day's BASE goes with the question: an Other day or a Spare turn
    // on a base rest day is not contracted work (owner: leave over one is free, like plain RDW), so it is not a swap.
    const swappedIn = isLeaveOnRest(guarded, printed) && isContractedWorkOverride(contractEvidence(byHand), baseShift) === true;
    const after = swappedIn ? { displayShift: printed, guarded: null } : { displayShift, guarded };
    const state = stateOverHandEntry({ held: byHand.value, guarded: after.guarded, parsedShift: printed, christmas, normParsed, normBase,
        swappedIn, matches: normRest(byHand.value) === (swappedIn ? printed : normParsed) && rdwMatches });
    return { state, ...after };
}

/**
 * The state of every (member, date) cell: a Map keyed "memberName|date".
 *   MATCH    — PDF matches base roster, no override → nothing to do
 *   GUARDED  — PDF said something the app's rules refuse on that day (an absence on a base rest day; leave or an
 *              absence on a rest Sunday or rest 25/26 December — leave on other base rest days IS recorded, owner
 *              decision; a training or meeting day on ANY Sunday; that or a spare day on 25/26 December; anything but
 *              rest before the start date). Writes nothing unless a rest-day absence is answered "swapped"
 *              (`guardedWrites`); shown and explained, because the app decided rather than agreed
 *   DIFF     — PDF differs from base roster, no manual override → propose change
 *   CONFLICT — a manual override differs from the PDF → flag it
 *   COVERED  — an override already matches the PDF → nothing to do
 *   REMOVE_IMPORT — the PDF matches the base roster again over a previous import → delete it
 *   UNREADABLE — the `UNKNOWN|` sentinel → written only once the admin answers it
 * @param {any} parsedResult  - Response from parseRosterPDF
 * @param {Array<any>}  existingOverrides - Overrides already in Firestore for this week
 * @returns {Map<string, CellState>}
 */
export function computeCellStates(parsedResult, existingOverrides) {
    /** @type {Map<string, CellState>} */
    const states = new Map();
    const saved = savedRecords(existingOverrides);

    // Taken ONCE, here (rule 2).
    const alignment = assessRosterAlignment(parsedResult);
    VERDICTS.set(states, alignment);

    for (const entry of parsedResult.parsed) {
        const member = memberOnReview(entry.memberName);
        if (!member) continue;
        const weekdays = weekdaysRead(entry.shifts, parsedResult.dates);
        /** On EVERY cell on purpose: the save path reads cell states, so it cannot write past a refusal. */
        const verdict = { drift: alignment.byMember.get(entry.memberName) || null, rosterBlocked: alignment.blocked };

        for (const date of parsedResult.dates) {
            const key       = `${entry.memberName}|${date}`;
            const existing  = saved.shown(key);
            const baseShift = getBaseShift(member, parseISODate(date));
            // CHRISTMAS DAY AND BOXING DAY ARE THE APP'S CHRISTMAS LEAVE'S TO DECIDE (owner decision): nothing is
            // pre-ticked or asked, and the row says why; a manager can still tick a day on purpose.
            const christmas = isChristmasClosureDate(date);
            const always    = { christmas, baseShift, ...savedFields(existing), otherRecordIds: saved.others(key), ...verdict };
            let parsedShift = printedShift(entry.shifts?.[date]);

            // A DAY BEFORE THE MEMBER STARTED IS NOT THEIRS TO RECORD — checked BEFORE the Sunday questions below, so a
            // starter's blank week does not turn into seven notices. Anything printed there is SHOWN, as a GUARDED row,
            // and writes nothing. With nothing saved, a rest day or a cell nobody read is nothing to say (MATCH, not
            // drawn).
            if (isBeforeMemberStart(member, parseISODate(date))) {
                const nothingToSay = (isRestShift(parsedShift) || isUnknownEncoded(parsedShift)) && !existing;
                states.set(key, { ...always, state: nothingToSay ? 'MATCH' : 'GUARDED', guarded: 'before-start', date, parsedShift,
                    displayShift: parsedShift, chosen: null });
                continue;
            }

            if (isSunday(date) && !isUnknownEncoded(parsedShift)) parsedShift = sundayAsRead(parsedShift, weekdays, baseShift, existing);

            // NEVER write the sentinel: chosen stays null, and the save writes only what the admin answers in place
            // (`entered`) or a reading they pick (`options`) — rule 3.
            if (isUnknownEncoded(parsedShift)) {
                states.set(key, { ...always, state: 'UNREADABLE', parsedShift, chosen: null,
                    date,   // for the in-place entry's Sunday guard
                    // Readings for a cell the server's cross-check flagged; absent otherwise, and the row is then
                    // skip-only.
                    options: offeredReadings(parsedResult.choices?.[key], baseShift, date),
                    // What the admin typed in. `chosen === 'entered'` selects it; until then it writes nothing.
                    entered: null,
                    // On the state rather than the DOM, so a re-render cannot lose a half-typed shift.
                    draft: closedDraft() });
                continue;
            }

            const day = readDayState(parsedShift, baseShift, date, christmas, existing);
            const keepsHand = !!existing && !isRosterImport(existing) && (day.state === 'CONFLICT' || day.state === 'COVERED')
                && !christmas && !verdict.drift && !verdict.rosterBlocked;   // never on a read in doubt, nor on days it does not decide
            const outdated = keepsHand ? outdatedUnder(existingOverrides.filter(o => `${o.memberName}|${o.date}` === key), day.displayShift, date) : [];
            states.set(key, { ...always, ...day, parsedShift, chosen: startsTicked(day, christmas, verdict), ...(outdated.length ? { outdatedIds: outdated } : {}) });
        }
    }

    return states;
}

/**
 * What a row starts on (rule 1), failing CLOSED on a suspect one. A CONFLICT's null keeps what is saved, as 'manual' does.
 * @param {{ state: CellState['state'], guarded: CellGuard }} day @param {boolean} christmas @param {Pick<CellState, 'drift'|'rosterBlocked'>} verdict
 */
function startsTicked({ state, guarded }, christmas, { drift, rosterBlocked }) {
    if (state !== 'DIFF' && state !== 'REMOVE_IMPORT') return null;
    if (drift || rosterBlocked) return false;
    return !christmas && !isChristmasRefusal(guarded);
}

/**
 * Why a GUARDED row recorded nothing, in the admin's own words.
 *
 * WORDING RULES: what the ROSTER said, then what the app DID; "Absent", never "sick" (GDPR); the rest day stated as the
 * REASON, not a verdict; and never read like an error: a rule has been applied, and the row lets the admin decide
 * whether it fits this day.
 *
 * @param {'sunday'|'sunday-other'|'rest-day'|'before-start'|'christmas-spare'|'christmas-other'|null} guard
 * @param {boolean} [asks] the row asks the swapped-day question
 * @param {boolean} [christmas] 25 or 26 December from 2026, which the app's Christmas leave decides
 * @param {boolean} [handMade] the day holds an entry made by hand, which only "swapped" replaces
 * @returns {string}
 */
export function guardCopy(guard, asks = false, christmas = false, handMade = false) {
    // The row's own tag already says "Not recorded", so this is the REASON alone.
    if (guard === 'sunday') {
        return 'Sundays aren\u2019t contracted, so nothing is recorded on them.';
    }
    // Not "a rest day on the base roster": by pattern most of the roster is due at work on these two days, and the app
    // shows them on leave there without anything being recorded (owner decision).
    if (guard === 'rest-day' && christmas) {
        return `The ${CHRISTMAS_DECIDES}, so nothing is recorded.`;
    }
    if (guard === 'before-start') {
        return 'Before this person\u2019s start date, so nothing is recorded.';
    }
    if (guard === 'christmas-spare') {
        // Owner decision: "Christmas days and Boxing days cannot be spare days even if they fall in a usually spare
        // week."
        return 'Christmas Day and Boxing Day can\u2019t be spare days, so nothing is recorded and the day stays as it is.';
    }
    if (guard === 'christmas-other') {
        // Owner decision: "There cannot be training or meeting on December 25th or 26th".
        return 'Training and meetings can\u2019t be on Christmas Day or Boxing Day, so nothing is recorded and the day stays as it is.';
    }
    if (guard === 'sunday-other') {
        // Owner decision. "Stays as it is" covers a rest Sunday, a rostered one, and one that holds a saved record.
        return 'Training and meetings can\u2019t be on a Sunday, so nothing is recorded and the day stays as it is.';
    }
    // 'rest-day' (a future guard should add its own line rather than inherit this one). Never point the admin at Change
    // a Shift: there, a bare absence on a base rest day is HIDDEN. The row asks the question itself (owner).
    if (asks && handMade) {
        return 'Entered by hand, so it\u2019s kept. A rest day on the base roster: was it a swapped working day? '
            + 'Only then does the absence replace it.';
    }
    return asks
        ? 'A rest day on the base roster. Was it a swapped working day? Only then is it recorded.'
        : 'A rest day on the base roster, so nothing is recorded.';
}

/**
 * Does this GUARDED row ask "was this a swapped working day?" (owner). Only the roster reader knows a SWAPPED week, so
 * it is ASKED, never defaulted. ONLY AN ABSENCE: leave on a base rest day is recorded unasked (owner decision). Never
 * on a Sunday, on a breaker-refused read, or on 25/26 December (owner decision).
 * @param {CellState} s a cell state
 * @returns {boolean}
 */
export function swapQuestionApplies(s) {
    return !!s && s.state === 'GUARDED' && s.guarded === 'rest-day' && !s.rosterBlocked && !s.christmas
        && s.parsedShift === 'SICK';
}

/**
 * The value a GUARDED row writes — the roster's own absence, and only when answered "swapped" — or null.
 * @param {CellState} s a cell state
 * @returns {string|null}
 */
export function guardedWriteValue(s) {
    return swapQuestionApplies(s) && s.chosen === 'swapped' ? s.parsedShift : null;
}

/**
 * What a write over this row's saved record must carry forward from it — its type, what IT replaced, and which year's
 * allowance it came out of — or null when nothing is saved there. A write is delete-then-set, so these are the only
 * surviving record of what the day said. ONE builder for every save site, or a field reaches only some of them.
 * `source` goes with them only when an earlier UPLOAD wrote the record: a later upload supersedes it, so the save does
 * not read it as evidence (owner decision; `importReplacedType`, roster-import-save.js).
 * @param {CellState} s a cell state
 * @returns {{type?: string|null, replacedType?: string|null, leaveYear?: number, source?: string}|null}
 */
export function replacedFromState(s) {
    if (!s?.savedId) return null;
    return { type: s.savedType, replacedType: s.savedReplacedType,
             ...(Number.isInteger(s.savedLeaveYear) ? { leaveYear: /** @type {number} */ (s.savedLeaveYear) } : {}),
             ...(s.savedSource === ROSTER_IMPORT ? { source: ROSTER_IMPORT } : {}) };
}

/** Does this row's day hold a record somebody made by hand, rather than an earlier upload's?
 *  @param {CellState} s @returns {boolean} */
export function heldByHand(s) {
    return !!s.savedId && s.savedSource !== ROSTER_IMPORT;
}

/**
 * What saving a GUARDED row writes. "Swapped" records the roster's absence, REPLACING what the day holds; "rest day"
 * writes nothing, but REMOVES a previous import there, because the PDF now says this is not a working day. A HAND-MADE
 * record is never removed by it. Unanswered writes nothing at all.
 * @param {CellState} s a cell state @param {string} memberName @param {string} date
 * @returns {Array<{memberName: string, date: string, value: string|null, baseShift: string, swapped?: boolean, replaceId?: string, replacedFrom?: any, deleteOnly?: boolean}>}
 */
export function guardedWrites(s, memberName, date) {
    // The question's own gate, so a row can write only what it asked about, and never on a read the breaker refused.
    if (!swapQuestionApplies(s)) return [];
    if (s.chosen === 'swapped') return [{ memberName, date, value: s.parsedShift, baseShift: s.baseShift, swapped: true,
        replaceId: s.savedId ?? undefined,
        replacedFrom: replacedFromState(s) }];
    if (s.savedId && s.chosen === 'free' && !heldByHand(s)) {
        return [{ memberName, date, value: null, baseShift: s.baseShift, replaceId: s.savedId, deleteOnly: true }];
    }
    return [];
}

/**
 * Is this answer a rest day on a day the base roster already rests? Then it is no record at all.
 * @param {string|null|undefined} value the value an answer would write @param {string} baseShift
 * @returns {boolean}
 */
export function restOverRest(value, baseShift) {
    return typeof value === 'string' && isRestShift(value) && isRestShift(baseShift);
}

/**
 * IS THIS ANSWER THE BASE ROSTER'S OWN DAY? Then it is no record at all (rule 5, owner decision): a record equal to the
 * base hides a later base change, and on every later upload it equals the PDF, so it is COVERED and never cleaned up.
 * The MATCH state's comparison, a weekday Rest Day Working marker still counting as a change (rule 4). Asked of every
 * ANSWER: a picked or entered unreadable cell, and a conflict's "Use new roster".
 * @param {string|null|undefined} value the value the answer would write (`display`, RDW marker kept)
 * @param {string} baseShift @param {string} date ISO
 * @returns {boolean}
 */
export function answerIsBase(value, baseShift, date) {
    if (typeof value !== 'string') return false;
    if (restOverRest(value, baseShift)) return true;
    return normRest(stripRdw(value)) === normRest(baseShift)
        && (isSunday(date) || !isRdwEncoded(value));
}

/**
 * Everything one Save writes. A ticked DIFF, or a CONFLICT answered "Use new roster", writes the value the row
 * DISPLAYED (`displayShift`): what was approved lands, and a raw SICK on a base rest day cannot slip past the guard. A
 * ticked REMOVE_IMPORT deletes the stale import. An UNREADABLE row writes only once answered or a reading picked. An
 * answer equal to the base roster only clears what the day held (`answerIsBase`). GUARDED writes `guardedWrites`.
 * THE HARD GATE comes first: a breaker-refused cell writes nothing whatever `chosen` says. Unreachable from today's UI
 * (no browser test sees it go); it guards a future renderer, "select all" or Skip-all path.
 * Every write takes the day's OTHER records with it (`alsoDelete`): an older manual duplicate would outrank the write. A
 * hand change that is KEPT loses only the outdated uploads under it (`outdatedUnder`).
 * @param {Map<string, CellState>} cellStates `computeCellStates` output, keyed "memberName|date"
 * @returns {Array<{memberName: string, date: string, value: string|null, baseShift: string, replaceId?: string, alsoDelete: string[], deleteOnly?: boolean, swapped?: boolean, replacedFrom?: any}>}
 */
export function collectRosterWrites(cellStates) {
    /** @type {any[]} */ const toWrite = [];
    for (const [key, state] of cellStates) {
        const { memberName, date } = cellOf(key);
        if (state.rosterBlocked) continue;
        if (state.state === 'DIFF' && state.chosen !== false) {
            toWrite.push({ memberName, date, value: state.displayShift ?? state.parsedShift, baseShift: state.baseShift, replaceId: state.savedId, replacedFrom: replacedFromState(state) });
        }
        if (state.state === 'REMOVE_IMPORT' && state.chosen !== false) {
            toWrite.push({ memberName, date, value: null, baseShift: state.baseShift, replaceId: state.savedId, deleteOnly: true });
        }
        // An answer equal to the base clears what the day held, if anything, and writes nothing in its place.
        const clearsInstead = (/** @type {string} */ value) => answerIsBase(value, state.baseShift, date);
        const clear = () => (state.savedId
            ? [{ memberName, date, value: null, baseShift: state.baseShift, replaceId: state.savedId, deleteOnly: true }] : []);
        // Only an UNREADABLE row holds a reading's index or 'entered' today; the state test is kept so a future state
        // reusing either value cannot write here.
        const answer = state.state !== 'UNREADABLE' ? null
            : (state.chosen === 'entered' && state.entered) ? state.entered
            : (typeof state.chosen === 'number' && state.options?.[state.chosen]) || null;
        if (answer && clearsInstead(answer.display)) {
            toWrite.push(...clear());
        } else if (answer) {
            // `swapped`: an absence on a base rest day, answered "Swapped" in the entry control.
            toWrite.push({ memberName, date, value: answer.display, baseShift: state.baseShift, replaceId: state.savedId, swapped: !!answer.swapped, replacedFrom: replacedFromState(state) });
        }
        toWrite.push(...guardedWrites(state, memberName, date));
        if (state.state === 'CONFLICT' && state.chosen === 'pdf') {
            const value = state.displayShift ?? state.parsedShift;
            if (clearsInstead(value)) toWrite.push(...clear());
            else toWrite.push({ memberName, date, value, baseShift: state.baseShift, replaceId: state.savedId, replacedFrom: replacedFromState(state) });
        } else if (state.outdatedIds && !state.skipped) {
            const [replaceId, ...alsoDelete] = state.outdatedIds;
            toWrite.push({ memberName, date, value: null, baseShift: state.baseShift, replaceId, alsoDelete, deleteOnly: true });
        }
    }
    for (const w of toWrite) w.alsoDelete ??= cellStates.get(`${w.memberName}|${w.date}`)?.otherRecordIds ?? [];
    return toWrite;
}

/**
 * What the review's summary and its Save button say — COUNTED FROM THE WRITES `collectRosterWrites` RETURNS, so the
 * button cannot promise one number while Save writes another.
 *
 * `answeredWithNothing` is the entry control's `entryLeftAsRest`, PASSED IN because that module imports this one: such
 * a row writes nothing and is not a cell nobody could read.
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
        // SAY WHAT IS BEING WITHHELD: a suspect member's rows still unticked reach no count above.
        heldBack: all.filter(st => st.drift && (st.state === 'DIFF' || st.state === 'REMOVE_IMPORT') && st.chosen === false).length,
        // Withheld for its own reason (owner decision), counted once: a drifted row is never in both.
        christmasHeld: all.filter(st => st.christmas && !st.drift
            && (st.state === 'DIFF' || st.state === 'REMOVE_IMPORT') && st.chosen === false).length,
        anySuspect: all.some(st => st.drift),
    };
}

/**
 * The summary above the review list, as HTML, or ''. Every value in it is a count, so nothing here needs escaping.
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
            ? `${o.conflictsSwitched} switched to the new roster, ${kept} kept as saved`
            : `${o.conflictsTotal !== 1 ? 'each' : 'it'} stays as saved unless you change it below`;
        lines.push(line('ro-choice', '?', o.conflictsTotal, `${o.conflictsTotal !== 1 ? 'days need' : 'day needs'} your choice — ${detail}`));
    }
    if (o.unreadable > 0) lines.push(line('ro-read', '⚠', o.unreadable, `day${o.unreadable !== 1 ? 's' : ''} couldn’t be read — nothing is saved for ${o.unreadable !== 1 ? 'them' : 'it'} unless you enter ${o.unreadable !== 1 ? 'them' : 'it'} below`));
    if (o.heldBack > 0) {
        lines.push(line('ro-read', '⚠', o.heldBack,
            `day${o.heldBack !== 1 ? 's' : ''} held back — the week may be a day out, so nothing there is selected`));
    }
    if (o.christmasHeld > 0) {
        lines.push(line('ro-read', '⚠', o.christmasHeld,
            `day${o.christmasHeld !== 1 ? 's' : ''} not selected — the ${CHRISTMAS_DECIDES}`));
    }
    if (!lines.length) return '';
    const hint = (o.updates > 0 || o.clears > 0)
        ? `<p class="ro-hint">Ticked rows will save — select a ✓ to skip that row.${
            o.anySuspect ? ' Rows flagged as possibly a day out start unticked; tick only what you have checked against the PDF.' : ''}</p>`
        : '';
    // An h3: it sits straight under the card's h2 (axe heading-order).
    return `<h3 class="ro-h">When you save</h3>${lines.join('')}${hint}`;
}

/** The states that get a row: a change, a question, or a day the app declined to record.
 *  @type {Set<string|undefined>} */
const ROW_STATES = new Set(['DIFF', 'REMOVE_IMPORT', 'CONFLICT', 'UNREADABLE', 'GUARDED']);

/**
 * One person's review section: which days get a row, the badge count, whether Skip all is offered. A GUARDED row is a
 * notice, not counted, but SKIP ALL IS OFFERED WHEREVER A ROW CAN WRITE, and an answered rest-day question writes too.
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

/** The fields a review row's CONTROLS write: the admin's answers. A fresh read recomputes every other. */
const ANSWER_FIELDS = /** @type {const} */ (['chosen', 'preSkip', 'entered', 'draft']);

/** One computed row as text, its keys in a fixed order, so two rows compare whatever order they were built in.
 *  @param {unknown} v @returns {string} */
function rowText(v) {
    if (Array.isArray(v)) return `[${v.map(rowText).join(',')}]`;
    if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${rowText(/** @type {Record<string, unknown>} */ (v)[k])}`).join(',')}}`;
    return JSON.stringify(v) ?? 'undefined';
}

/**
 * The admin's answers carried onto the review redrawn after a refused Save (`saveRosterWrites`): recomputed alone,
 * every row returns to its DEFAULT and a second Save writes what was left out. A row keeps its answers only when the
 * fresh read gives it EXACTLY what the first did (every field, compared whole).
 * SKIP ALL IS A PERSON'S: handed back, not carried. Each skipped person's rows get their pre-skip ticks (`preSkip`) and
 * the page presses Skip all again once drawn; the other states need nothing undone.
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
        // The checker cannot follow a union key onto the same field of a row of the same shape.
        for (const field of ANSWER_FIELDS) if (field in was) /** @type {Record<string, unknown>} */ (row)[field] = was[field];
        if (skippedPeople.has(cellOf(key).memberName) && (row.state === 'DIFF' || row.state === 'REMOVE_IMPORT')) {
            row.chosen = was.preSkip ?? true;
        }
    }
    return { states: fresh, changed };
}

// ── WHAT EACH REVIEW CONTROL DOES TO ITS ROW ── Rules, not painting, so they sit beside the state they change, where
// Node can test them. The page only paints.

/** The entry editor shut and empty: how an UNREADABLE row starts, and what a skip or a pick leaves. @returns {EntryDraft} */
const closedDraft = () => ({ type: null, from: '', to: '', open: false });

/**
 * A DIFF or REMOVE_IMPORT row's tick pressed. A REFUSED READ HAS NO PER-ROW OVERRIDE (a live tick is the escape hatch
 * the breaker exists to close), so there the press changes nothing.
 * @param {CellState} s @returns {boolean|null} whether the row is now ticked; null when nothing changed
 */
export function pressTick(s) {
    if (s.rosterBlocked || (s.state !== 'DIFF' && s.state !== 'REMOVE_IMPORT')) return null;
    s.chosen = s.chosen === false;
    return s.chosen;
}

/**
 * Skip all (`nowSkipped`) or Restore on one of a person's rows; returns the part of the row to repaint, or null.
 * Restore leaves no trace of the skip: a row back on its default is not an answer (`reviewAnswered`).
 *  · DIFF / REMOVE_IMPORT: Skip all keeps the tick the row HAD (`preSkip`), and Restore hands it back: a drift-suspect
 *    row starts unticked and one the admin unticked stays so; re-ticking either is a silent save.
 *  · CONFLICT: Skip all cancels "Use new roster"; Restore does not re-pick it (the safe direction).
 *  · GUARDED: an ANSWERED rest day writes, so Skip all clears the answer. Restore does not re-answer.
 *  · UNREADABLE: SKIP ALL MUST SKIP THE ROW THE ADMIN WAS LEAST SURE ABOUT: the pick, the entry and its editor go.
 *    Restore does not re-pick: there is no safe default.
 * @param {CellState} s @param {boolean} nowSkipped @returns {'tick'|'conflict'|'guarded'|'unreadable'|null}
 */
export function skipRow(s, nowSkipped) {
    if (s.state === 'DIFF' || s.state === 'REMOVE_IMPORT') {
        if (nowSkipped) { s.preSkip = s.chosen !== false; s.chosen = false; }
        else { s.chosen = s.preSkip ?? true; delete s.preSkip; }
        return 'tick';
    }
    if (s.state === 'CONFLICT') { s.chosen = nowSkipped ? 'manual' : null; return 'conflict'; }
    if (s.state === 'GUARDED' && nowSkipped && s.chosen != null) { s.chosen = null; return 'guarded'; }
    if (s.state === 'UNREADABLE' && nowSkipped) { s.chosen = null; s.entered = null; s.draft = closedDraft(); return 'unreadable'; }
    return null;
}

/** Skip all or Restore, on EVERY day of theirs, drawn or not. @param {Map<string, CellState>} states @param {string} memberName @param {boolean} nowSkipped */
export function skipPerson(states, memberName, nowSkipped) {
    for (const [key, s] of states) if (cellOf(key).memberName === memberName) s.skipped = nowSkipped;
}

/** The rest-day question answered — only on a row that ASKS it (`swapQuestionApplies`).
 *  @param {CellState} s @param {boolean} swapped @returns {boolean} whether the answer was taken */
export function answerSwap(s, swapped) {
    if (!swapQuestionApplies(s)) return false;
    s.chosen = swapped ? 'swapped' : 'free';
    return true;
}

/** A reading picked on an UNREADABLE row, or Skip. EITHER IS THE ANSWER, so the entry and its editor go: left open, the
 *  editor would say "this day will be saved" of a value Save no longer writes.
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
 * HAS THE ADMIN ANSWERED ANYTHING? Any tick, pick, skip or entry that is not the row's default: what reading another
 * roster would throw away and the same PDF read again would not bring back.
 * @param {Map<string, CellState>} states @param {Map<string, CellState>} defaults `computeCellStates` on what the review loaded
 * @returns {boolean}
 */
export function reviewAnswered(states, defaults) {
    const answersOf = (/** @type {CellState|undefined} */ s) => rowText(ANSWER_FIELDS.map(f => /** @type {Record<string, unknown>|undefined} */ (s)?.[f] ?? null));
    return [...states].some(([key, s]) => answersOf(s) !== answersOf(defaults.get(key)));
}

/**
 * DOES LEAVING THIS REVIEW LOSE WORK? While Save would write anything, or an unreadable row holds an entry the admin
 * has started. Asked by the page's sign-out, logo, drawer and unload questions (`rosterUploadWork`). A refused read
 * holds none.
 * @param {Map<string, CellState>} states @returns {boolean}
 */
export function unsavedWork(states) {
    if (collectRosterWrites(states).length) return true;
    for (const st of states.values()) if (st.state === 'UNREADABLE' && !st.rosterBlocked && st.draft?.type) return true;
    return false;
}
