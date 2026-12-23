// @ts-check
/**
 * al-leave-plan.js — what one Save of the Annual Leave sheet would write, person by person: the questions
 * each person's days raise and the writes their answers make (docs/DECISIONS.md → The annual leave uploader,
 * phase 2b). Pure. The log and Undo are al-leave-log.js's (`judgeUploads`, `logLists`, `landedWrites`,
 * `logFields`, `planUndo` live there); the writer is al-leave-save.js, the card operations-al-sheet.js.
 *
 * ── THE DAYS IT WRITES, AND THE ONES IT NEVER DOES ── From the comparison (al-leave-compare.js), adding only
 * what is specific to a Save:
 *   not-in-app    ADD leave, for a person the admin has confirmed
 *   rest-day      ASKED "was it a swapped working day?" where the swap rule asks it (`swapQuestion`, from
 *                 `swapDecisionDates`, al-swapped-days.js — the uploader keeps the question the range card
 *                 and the week grid do not put): "swapped" adds leave that costs a day, "free" writes
 *                 nothing and is named on the receipt, unanswered writes nothing
 *   free-in-app   asked by the same rule (`swapQuestion`): "swapped" rewrites the leave with the swap
 *                 recorded, so it costs a day; "free" leaves the leave as it is (`leftFreeHeld`); otherwise nothing
 *   differs/absence (`absenceQuestion`; owner decision) — ASKED "was it leave?": "leave" writes leave over the
 *                 absence ('add-over-absence') as Admin's card does — replacing it and its manual copies, carrying
 *                 `replacedType` from `nextReplacedType` (a swapped shift underneath is kept) — logged in `fromAbsence`
 *                 so Undo restores the absence; "absence" writes nothing (`keptAbsence`); unanswered nothing
 *   differs/shift (`shiftQuestion`; owner decision) — the same: "leave" writes 'add-over-shift' (`replacedType:
 *                 'shift'`, costs a day), logged in `fromShift` with the shift's value; "shift" → `keptShift`
 *                 Not asked: a roster shift in a week not yet worked, a record newer than the sheet (`newerRecord`),
 *                 or a day an earlier Save brought into line (`changedSince` — changed in the app since)
 *   anything else NOTHING: agreed leave needs nothing; other conflicts are Phase 3; RDW, an Other day or a
 *                 Spare turn is work and pay evidence, never overwritten (DECISIONS.md → The annual leave uploader)
 * For app-only leave (`appOnly`), by its verdict (al-leave-compare.js → "App-only leave"; owner decision):
 *   remove        DELETE every leave record of the person's on that day, checked like every other write
 *   replaced      ASKED per day: "remove" deletes it as `remove` does, carrying the winning row's `replacedType`
 *                 (`replacedFrom`) into the log's `removedReplaced` so Undo restores it WITH it; "keep" writes
 *                 nothing (`keptReplaced`); unanswered nothing
 *   anything else KEPT, as its verdict says
 * And the ALLOWANCE (owner decision): where it differs on the contract figure (`allowanceSet`), a
 * confirmed Save sets the sheet's figure in `alAllowances`, logging "Name|YYYY|<old>|<new>" (<old> empty if
 * none) so Undo restores it (al-allowance-figures.js → `allowanceEntry`, `undoAllowanceStep`). Never where
 * `blocked`; never without a totals row.
 * Nothing is written for an unconfirmed person: their answers wait.
 *
 * Two guards no comparison state stands in for (a mistake on either is silent):
 *   · NEVER ON A SUNDAY (`SUNDAY_FORBIDDEN_TYPES`): the Sunday rule's SEVENTH enforcement layer (CLAUDE.md
 *   numbers them; append, never renumber). A tagged Sunday is Phase 3's.
 *   · NEVER ON 25 OR 26 DECEMBER: from 2026 Christmas leave decides those days and a stored record counts for
 *   nothing (`writableDate`); and a REMOVAL never touches them in ANY year (`removableDate`) — the leave file
 *   refuses leave there (al-leave-file.js → `isChristmasIso`), so a sheet lacking it says nothing.
 *
 * ── LEAVE CANCELLED IN THE APP MUST NOT COME BACK ── A sheet day an earlier log called in line that the app
 * now holds nothing on was REMOVED IN THE APP SINCE: shown, never written; Admin's leave card restores it if
 * it should be there.
 *
 * ── EACH WRITE IS THE ADMIN LEAVE CARD'S OWN WRITE OF THE DAY ── A manual record at the fixed id
 * (`manualOverrideId`), as `recordRangeOverrides` writes one:
 *   · `replacedType` from `nextReplacedType`, or `replacedTypeForSwap` for an answered swap;
 *   · `leaveYear` from `nextLeaveYear` for a rewrite, or the file's own for a next-January day charged to
 *   this year;
 *   · the records it replaces deleted with it (`idsReplacedBy`'s rule), never the fixed id itself.
 * ── A JANUARY DAY CAN COME OUT OF THE YEAR BEFORE (owner, 22 Dec 2026) ── The sheet says who carries days over,
 * never which days they are (AL_WORKBOOK.md §9), so the card lets the admin say so on each January day a Save
 * would write (`januaryDays`). Unsaid, a day is the sheet's: its own year's, or last year's where only a comment
 * on a closed slot names it. The cap is Admin's (leave-year.js, decision 3): no day more than last year has left.
 * A day the app already holds is moved in Admin, where that choice lives.
 *
 * Every replaced or overwritten record travels as the ROW the check loaded: `commitChecked` compares rows,
 * and Operations has no Admin cache (an id alone must hold nothing).
 */

import { manualOverrideId } from './override-id.js';
import { nextReplacedType, isForbiddenOnSunday, isChristmasOrBoxingDay, chunkByWrites, winnersByDate } from './override-utils.js';
import { replacedTypeForSwap } from './al-swapped-days.js';
import { nextLeaveYear, isValidLeaveYear, canChooseLeaveYear, leaveYearChoiceEnabled } from './leave-year.js';
import { alPosition } from './al-entitlement.js';
import { isSunday } from './date-format.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { LEAVE_FILE_MAX_AGE_DAYS, leaveFileAgeDays } from './al-leave-file.js';

/**
 * The oldest year whose sheet may still be saved: last year's, whose sheet runs into this January. The logs
 * its check reads are kept by every Save (al-leave-log.js → `oldestKeptLogYear`). @param {string} todayStr
 */
export const oldestSaveableYear = todayStr => Number(todayStr.slice(0, 4)) - 1;

/** The two answers to "was it a swapped working day?". */
export const ANSWERS = Object.freeze(['swapped', 'free']);
/** The two answers to "was it leave?", asked of sheet leave over an absence (header). */
export const ABSENCE_ANSWERS = Object.freeze(['leave', 'absence']);
/** The two answers to "was it leave?", asked of sheet leave over a timed shift (header). */
export const SHIFT_ANSWERS = Object.freeze(['leave', 'shift']);
/** The two answers to "remove this leave?", asked of app-only leave recorded over a swapped or changed day (header). */
export const REPLACED_ANSWERS = Object.freeze(['remove', 'keep']);
/** The answers each KIND of question takes (`questionKinds`): an answer is only ever one of its own kind's. */
export const ANSWERS_BY_KIND = Object.freeze({ swap: ANSWERS, absence: ABSENCE_ANSWERS, shift: SHIFT_ANSWERS, replaced: REPLACED_ANSWERS });

/** The override type a Save writes: leave — a data value, shared with al-leave-log.js. */
export const LEAVE_TYPE = 'annual_leave';
/** A worked shift's override type, shared with al-leave-log.js. */
export const SHIFT_TYPE = 'shift';

/**
 * A day's key across the planner and in an upload log — the override cache key's form.
 * @param {string} name @param {string} date @returns {string}
 */
export const dayKey = (name, date) => `${name}|${date}`;

/**
 * The name and date in a key. Null for anything that is not one.
 * @param {string} key @returns {{ name: string, date: string }|null}
 */
export function parseDayKey(key) {
    const m = /^(.+)\|(\d{4}-\d{2}-\d{2})$/.exec(typeof key === 'string' ? key : '');
    return m ? { name: m[1], date: m[2] } : null;
}

/**
 * May a Save ever write leave on this date? Never on a Sunday (the seventh layer) or at Christmas.
 * @param {string} date @returns {boolean}
 */
export function writableDate(date) {
    return !(isSunday(date) && isForbiddenOnSunday(LEAVE_TYPE)) && !isChristmasClosureDate(date);
}

/**
 * May a Save ever REMOVE app-only leave on this date? Where it may write, and never on 25 or 26 December of
 * any year (header). `writableDate` stays as it is for the days a Save ADDS: before 2026 leave on 25 or 26
 * December is real leave that costs a day, and the leave file refuses leave on either day in every year, so
 * no sheet asks a Save to add one there. The two guards differ only where it matters — what a sheet that
 * could never hold a day may take away.
 * @param {string} date @returns {boolean}
 */
export const removableDate = date => writableDate(date) && !isChristmasOrBoxingDay(date);

/**
 * What a Save writes on a day — leave added (also on a rest day answered "Use a leave day", or over an
 * absence or shift answered "leave"), a stored day rewritten with the swap recorded, or leave the sheet lacks
 * removed — and what an Undo writes back: the absence (`reabsence`) or shift (`reshift`) the leave replaced.
 * @typedef {{ kind: 'add'|'add-swapped'|'add-over-absence'|'add-over-shift'|'swap'|'remove'|'reabsence'|'reshift', date: string, fixedId: string, shown: any|null,
 *             replaces: any[], fields: { memberName: string, date: string, type: string, value: string,
 *             note: string, source: string, changedBy: string, replacedType: string|null, leaveYear: number|null }|null,
 *             replacedFrom?: string|null, shiftValue?: string|null }} PlannedWrite
 *   `shown`: the record the check loaded at the fixed id, or else whatever won the day, or null —
 *   what the checked commit requires the day still to hold; `replaces`: the rows deleted with it;
 *   `fields`: the record written, null for a 'remove', which writes none. A 'reabsence' is an Undo's
 *   alone (`planUndo`): the absence put back over the Save's leave. `replacedFrom`, on a 'remove' only:
 *   the `replacedType` of the winning leave row it deletes, or null — what `removedReplaced` logs.
 *   `shiftValue`, on an 'add-over-shift' only: the value of the shift it replaces — what `fromShift` logs.
 *   A 'reshift' is an Undo's alone: the shift put back over the Save's leave
 * @typedef {{ name: string, confirmed: boolean, writes: PlannedWrite[], leftFree: string[], leftFreeHeld: string[], keptAbsence: string[],
 *             unanswered: string[], removedSince: string[], questions: string[], removing: string[],
 *             removingReplaced: string[], keptReplaced: string[], keptShift: string[], changedSince: string[],
 *             allowance: AllowanceWrite|null }} PersonPlan
 * @typedef {{ year: number, old: number|null, next: number, app: number, reason: 'lieu'|'joiner'|'other', lieu: number,
 *             fileDigest: string, setBy: string }} AllowanceWrite
 *   the allowance a confirmed Save sets (header): `old` the figure stored at the check (null: none), `next` the
 *   sheet's, `app` the app's contract figure at the check; null unless `confirmed`
 *   `writes` is empty unless `confirmed`; the date lists are the person's, confirmed or not —
 *   `leftFree` the days answered "free", and `leftFreeHeld` those of them that already hold leave, which
 *   stays; `keptAbsence` the days answered "absence"; `unanswered` every question not yet answered, of any
 *   kind; `removing` the app-only days a confirmed Save would remove, and `removingReplaced` those of
 *   them recorded over a swapped or changed day, answered "remove"; `keptReplaced` those answered "keep";
 *   `keptShift` the days answered "shift"; `changedSince` the sheet days an earlier Save brought into line
 *   that now hold a shift or an absence, so are not asked about (header)
 */

/**
 * The questions a person's days raise: every date the swap rule asks "was it a swapped working day?" of
 * (`swapQuestion`, header) and an answer could still change what is written — not a day removed in the app since — and
 * every sheet leave day over an absence the Calendar draws: "was it leave?" (header). One date, one
 * question: the day's own flags say which (`isAbsenceQuestion`). Then every day of app-only leave
 * recorded over a swapped or changed day: "remove this leave?" (`isReplacedQuestion`) — never one of
 * the sheet's dates, since app-only leave is leave on a date the sheet does not have.
 * @param {import('./al-leave-compare.js').PersonComparison} person
 * @param {Set<string>} [protectedKeys] the days earlier Saves brought into line (`judgeUploads`, al-leave-log.js)
 * @returns {string[]}
 */
export function questionsFor(person, protectedKeys = new Set()) {
    const inLineBefore = (/** @type {string} */ date) => protectedKeys.has(dayKey(person.name, date));
    return [...person.days.filter(d => writableDate(d.date) && (((isAbsenceQuestion(d) || isShiftQuestion(d)) && !inLineBefore(d.date))
        || (d.swapQuestion && (d.state === 'rest-day' || d.state === 'free-in-app') && !(d.state === 'rest-day' && inLineBefore(d.date)))))
        .map(d => d.date),
        ...(person.appOnly ?? []).filter(a => isReplacedQuestion(a) && removableDate(a.date)).map(a => a.date)];
}

/**
 * Each question a person's days raise (`questionsFor`), by date, with its KIND: 'swap' ("was it a swapped
 * working day?"), 'absence' or 'shift|<the shift's value>' ("was it leave?" — the shift's value is part of
 * it, since "Yes, leave" was said of THAT shift), or 'replaced' ("remove this leave?"). An answer is kept
 * across a new check only for the same kind (`carryAnswers`).
 * @param {import('./al-leave-compare.js').PersonComparison} person @param {Set<string>} [protectedKeys]
 * @returns {Map<string, string>}
 */
export function questionKinds(person, protectedKeys = new Set()) {
    const asked = new Set(questionsFor(person, protectedKeys));
    /** @type {Map<string, string>} */ const out = new Map();
    for (const d of person.days) {
        if (!asked.has(d.date)) continue;
        out.set(d.date, isAbsenceQuestion(d) ? 'absence' : isShiftQuestion(d) ? `shift|${d.app?.value ?? ''}` : 'swap');
    }
    for (const a of person.appOnly ?? []) if (asked.has(a.date) && isReplacedQuestion(a)) out.set(a.date, 'replaced');
    return out;
}

/**
 * The answers a new check keeps from the last: each one whose day is still asked the SAME kind of question
 * it was answered for — the same shift, for a shift — and whose value is one of that kind's answers. The
 * absence and the shift questions share "Yes, leave", so matched by date alone, an answer given to one
 * could carry to the other, a question the admin never saw.
 * @param {{ kinds: Map<string, string>, was: Map<string, string>, wasKinds?: Map<string, string> }} a
 *   `kinds`: this check's (`questionKinds`); `was` and `wasKinds`: the answers kept, with the kind each was given for
 * @returns {{ answers: Map<string, string>, kinds: Map<string, string> }}
 */
export function carryAnswers({ kinds, was, wasKinds = new Map() }) {
    /** @type {Map<string, string>} */ const answers = new Map();
    /** @type {Map<string, string>} */ const kept = new Map();
    for (const [date, value] of was) {
        const kind = kinds.get(date);
        if (!kind || wasKinds.get(date) !== kind) continue;
        if (!(/** @type {Record<string, readonly string[]>} */ (ANSWERS_BY_KIND)[kind.split('|')[0]] ?? []).includes(value)) continue;
        answers.set(date, value);
        kept.set(date, kind);
    }
    return { answers, kinds: kept };
}

/**
 * Is this app-only day's question "remove this leave?" — leave recorded over a swapped or changed day (header)?
 * @param {{ removal?: string }} a @returns {boolean}
 */
export const isReplacedQuestion = a => a.removal === 'replaced';

/**
 * Is this day's question "was it leave?" — sheet leave over an absence the Calendar draws (header)?
 * @param {{ kind?: string, state: string, absenceQuestion?: boolean }} d @returns {boolean}
 */
export const isAbsenceQuestion = d => d.kind === 'leave' && d.state === 'differs' && d.absenceQuestion === true;

/**
 * Is this day's question "was it leave?" — sheet leave over a timed shift the Calendar draws (header)?
 * @param {{ kind?: string, state: string, shiftQuestion?: boolean }} d @returns {boolean}
 */
export const isShiftQuestion = d => d.kind === 'leave' && d.state === 'differs' && d.shiftQuestion === true;

/** Which of a plan's lists a day joins, or the write it makes.
 *  @typedef {{ write?: Parameters<typeof writeFor>[0]['kind'], joins?: 'removedSince'|'changedSince'|'keptAbsence'|'keptShift'|'leftFree'|'unanswered' }} DayVerdict */

/**
 * What a Save does about one of the sheet's leave days. A question is asked, never defaulted (header): only "leave",
 * or "swapped", writes.
 * @param {import('./al-leave-compare.js').PersonComparison['days'][number]} d @param {string|undefined} answer
 * @param {boolean} inLineBefore did an earlier Save bring this day into line? @returns {DayVerdict}
 */
function leaveDayVerdict(d, answer, inLineBefore) {
    if (inLineBefore && (d.state === 'not-in-app' || d.state === 'rest-day')) return { joins: 'removedSince' };
    // Leave an earlier Save brought into line, changed in the app since to a shift or an absence (header).
    if (inLineBefore && (isAbsenceQuestion(d) || isShiftQuestion(d))) return { joins: 'changedSince' };
    if (d.state === 'not-in-app') return { write: 'add' };
    if (isAbsenceQuestion(d)) return answer === 'leave' ? { write: 'add-over-absence' } : { joins: answer === 'absence' ? 'keptAbsence' : 'unanswered' };
    if (isShiftQuestion(d)) return answer === 'leave' ? { write: 'add-over-shift' } : { joins: answer === 'shift' ? 'keptShift' : 'unanswered' };
    if (!d.swapQuestion || (d.state !== 'rest-day' && d.state !== 'free-in-app')) return {};
    if (answer === 'swapped') return { write: d.state === 'rest-day' ? 'add-swapped' : 'swap' };
    return { joins: answer === 'free' ? 'leftFree' : 'unanswered' };
}

/**
 * The lists a day of leave the sheet lacks joins: taken where the comparison says a Save may take it — or, over a
 * swapped or changed day, where the admin answers that it should go (header): asked, never defaulted, only "remove" writes.
 * @param {{ removal?: string }} a @param {string|undefined} answer
 * @returns {Array<'removing'|'removingReplaced'|'keptReplaced'|'unanswered'>}
 */
function appOnlyVerdict(a, answer) {
    if (!isReplacedQuestion(a)) return a.removal === 'remove' ? ['removing'] : [];
    return answer === 'remove' ? ['removingReplaced', 'removing'] : [answer === 'keep' ? 'keptReplaced' : 'unanswered'];
}

/**
 * One person's part of a Save.
 * @param {{ person: import('./al-leave-compare.js').PersonComparison, records: any[],
 *           answers?: Map<string, string>, confirmed?: boolean, protectedKeys?: Set<string>,
 *           leaveYears?: Map<string, number>, changedBy: string, fileDigest?: string }} a
 *   `records`: every record of the member's as the check read it, ids included; `leaveYears`: the
 *   file's own `leaveYear` for each of the person's days that carries one; `fileDigest`: the file's, which a
 *   stored allowance names
 * @returns {PersonPlan}
 */
export function planPerson({ person, records, answers = new Map(), confirmed = false, protectedKeys = new Set(),
    leaveYears = new Map(), changedBy, fileDigest = '' }) {
    const name = person.name;
    const mine = (records || []).filter(r => r && r.memberName === name && typeof r.date === 'string');
    /** @type {PersonPlan} */
    const plan = { name, confirmed, writes: [], leftFree: [], leftFreeHeld: [], keptAbsence: [], unanswered: [], removedSince: [], questions: questionsFor(person, protectedKeys),
        removing: [], removingReplaced: [], keptReplaced: [], keptShift: [], changedSince: [], allowance: null };
    // The allowance (header): set with the person's days, and only where the comparison says it can be.
    const a = person.allowanceSet;
    if (confirmed && a && !a.blocked) {
        plan.allowance = { year: a.year, old: a.stored, next: a.sheet, app: a.app, reason: a.reason, lieu: a.lieu, fileDigest, setBy: changedBy };
    }
    for (const d of person.days) {
        if (d.kind !== 'leave' || !writableDate(d.date)) continue;
        const { write, joins } = leaveDayVerdict(d, answers.get(d.date), protectedKeys.has(dayKey(name, d.date)));
        if (joins) plan[joins].push(d.date);
        // Answered "rest day" over leave already recorded: the leave stays, costing nothing (header).
        if (joins === 'leftFree' && d.state === 'free-in-app') plan.leftFreeHeld.push(d.date);
        if (write && confirmed) plan.writes.push(writeFor({ kind: write, name, date: d.date, mine, leaveYear: leaveYears.get(d.date) ?? null, changedBy }));
    }
    for (const { date, ...a } of person.appOnly ?? []) {
        // The two guards, as for every write (header). The comparison never lists such a day, so this is
        // the layer behind it, not a stand-in for it.
        const lists = removableDate(date) ? appOnlyVerdict(a, answers.get(date)) : [];
        for (const list of lists) plan[list].push(date);
        if (confirmed && lists.includes('removing')) plan.writes.push(removeFor({ name, date, mine }));
    }
    return plan;
}

/**
 * One day's removal: every leave record of the person's on it, as the check read them. The checked
 * commit compares those rows themselves, the ones it deletes, and nothing else on the day — so a change
 * to any of them since refuses it, and so does one already deleted by somebody else (`mustExistFirst`,
 * al-leave-save.js). `shown` names what won the day for the plan's own reading; a removal writes no
 * record, so the commit never asks it. `replacedFrom` is what the WINNER replaced, when it is leave —
 * the record the day showed, so the one an Undo puts back — even where a copy under it says otherwise.
 * A `remove` verdict's rows carry none (al-leave-compare.js → `removalVerdict`), so it is null there.
 * @param {{ name: string, date: string, mine: any[] }} a @returns {PlannedWrite}
 */
export function removeFor({ name, date, mine }) {
    const onDay = mine.filter(r => r.date === date);
    const winner = winnersByDate(onDay, name).get(date) ?? null;
    const replacedFrom = winner?.type === LEAVE_TYPE && typeof winner.replacedType === 'string' && winner.replacedType ? winner.replacedType : null;
    return { kind: 'remove', date, fixedId: manualOverrideId(name, date), shown: winner,
        replaces: onDay.filter(r => r.type === LEAVE_TYPE), fields: null, replacedFrom };
}

/**
 * One day's write, as the Admin leave card would make it (header). Leave over an absence or a shift is an
 * 'add' in every field: the absence or the shift is the winner it replaces, and `nextReplacedType` carries
 * what it replaced — 'shift' for a shift. Over a shift the write also keeps the shift's value (`shiftValue`).
 * @param {{ kind: 'add'|'add-swapped'|'add-over-absence'|'add-over-shift'|'swap', name: string, date: string, mine: any[], leaveYear: number|null, changedBy: string }} a
 * @returns {PlannedWrite}
 */
export function writeFor({ kind, name, date, mine, leaveYear, changedBy }) {
    const fixedId = manualOverrideId(name, date);
    const onDay = mine.filter(r => r.date === date);
    const winner = winnersByDate(onDay, name).get(date) ?? null;
    const atFixed = onDay.find(r => r.id === fixedId) ?? null;
    // Whatever won the day, and every manual copy of it, except the fixed id, which is overwritten.
    /** @type {Map<string, any>} */ const replaces = new Map();
    for (const r of onDay) {
        if (r.id === fixedId) continue;
        if (r === winner || (r.source ?? '') !== 'roster_import') replaces.set(r.id, r);
    }
    const replacedType = kind === 'add' || kind === 'add-over-absence' || kind === 'add-over-shift' ? nextReplacedType(winner, LEAVE_TYPE) : replacedTypeForSwap(winner, LEAVE_TYPE);
    const year = kind === 'swap' ? nextLeaveYear(winner, LEAVE_TYPE, date)
        : (isValidLeaveYear(date, leaveYear) ? leaveYear : nextLeaveYear(winner, LEAVE_TYPE, date));
    return { kind, date, fixedId, shown: atFixed ?? winner, replaces: [...replaces.values()],
        fields: { memberName: name, date, type: LEAVE_TYPE, value: 'AL', note: '', source: 'manual', changedBy,
            replacedType: replacedType ?? null, leaveYear: year ?? null },
        ...(kind === 'add-over-shift' ? { shiftValue: winner?.type === SHIFT_TYPE ? String(winner.value ?? '') : null } : {}) };
}

/**
 * How many Firestore writes one planned day costs: its record, and a delete per record it replaces.
 * @param {PlannedWrite} w @returns {number}
 */
export const writesFor = (w) => (w.kind === 'remove' ? 0 : 1) + w.replaces.length;

/**
 * One person's writes in the parts the Save commits, one transaction each (al-leave-save.js). Defined once,
 * because the read-back judges a refused part by them too (`landedWrites`, al-leave-log.js). @param {PlannedWrite[]} writes
 */
export const saveParts = (writes) => chunkByWrites(writes, writesFor);

/**
 * What the Save button names: the days it changes, the allowances it sets, and for how many people.
 * @param {PersonPlan[]} plans
 * @returns {{ days: number, people: number, added: number, swapped: number, overAbsence: number, overShift: number, rewritten: number,
 *             removed: number, allowances: number }}
 */
export function saveTotals(plans) {
    const writing = plans.filter(p => p.writes.length || p.allowance);
    const all = writing.flatMap(p => p.writes);
    return { days: all.length, people: writing.length, allowances: writing.filter(p => p.allowance).length,
        added: all.filter(w => w.kind === 'add').length,
        swapped: all.filter(w => w.kind === 'add-swapped').length,
        overAbsence: all.filter(w => w.kind === 'add-over-absence').length,
        overShift: all.filter(w => w.kind === 'add-over-shift').length,
        rewritten: all.filter(w => w.kind === 'swap').length,
        removed: all.filter(w => w.kind === 'remove').length };
}

/**
 * A member's records as they would be after this person's part of the Save — for the "after" figures. Every
 * field the write carries is kept, `replacedType` and `leaveYear` included — as `overridesAfterSave`
 * (admin-al-projection.js) keeps them (`writtenRecord`), so the two agree: dropped, a swapped rest day would
 * read as free. The new records are stamped with the device's clock, as the page's own copies are, which
 * `shouldReplaceOverride` ranks newest.
 * A REMOVAL TAKES ONLY ITS LEAVE ROWS (`replaces`): it writes nothing at its fixed id, so a record there that
 * is not leave stays, as it does in the Save (al-leave-save.js) — the "after" figures must not drop it.
 * @param {any[]} records @param {PersonPlan} plan @param {Date} [now]
 * @returns {any[]}
 */
export function recordsAfter(records, plan, now = new Date()) {
    const gone = new Set(plan.writes.flatMap(w => [...(w.kind === 'remove' ? [] : [w.fixedId]), ...w.replaces.map(r => r.id)]));
    return [...(records || []).filter(r => !gone.has(r?.id)),
        ...plan.writes.filter(w => w.fields).map(w => ({ id: w.fixedId, ...w.fields, createdAt: now }))];
}

/**
 * The January days of a plan whose allowance the admin may choose (header), and what last year is left with:
 * every day of the sheet's own January the plan ADDS leave on. Null when there is none, the choice is
 * switched off, or the app has no allowance on record for last year and no day is charged to it.
 * `open` is the cap, asked by TRYING one more day, as Admin's panel does (`movesBackWithin`): the Boxing
 * Day day in lieu a moved day can bring with it is counted that way.
 * @param {{ plan: PersonPlan, member: any, records: any[], year: number, todayStr: string }} a  `plan`: as if confirmed
 * @returns {{ prev: number, dates: string[], moved: string[], left: number|null, open: boolean }|null}
 */
export function januaryDays({ plan, member, records, year, todayStr }) {
    const prev = year - 1;
    const own = plan.writes.filter(w => w.fields && w.kind !== 'swap' && w.date.startsWith(`${year}-`) && canChooseLeaveYear(w.date));
    if (!own.length || !leaveYearChoiceEnabled()) return null;
    const moved = own.filter(w => w.fields?.leaveYear === prev).map(w => w.date);
    const leftWith = (/** @type {PersonPlan} */ p) => alPosition({ overrides: recordsAfter(records, p), member, year: prev, todayStr }).remaining;
    const left = leftWith(plan);
    if (left === null && !moved.length) return null;
    const next = own.find(w => w.fields?.leaveYear !== prev);
    const tried = next ? leftWith({ ...plan, writes: plan.writes.map(w => (w === next
        ? { ...w, fields: /** @type {NonNullable<typeof w.fields>} */ ({ ...w.fields, leaveYear: prev }) } : w)) }) : null;
    return { prev, dates: own.map(w => w.date), moved, left, open: tried !== null && tried >= 0 };
}

/**
 * Why a Save of this file is refused before anything is written, or null when it may go ahead. Each
 * is a code the card puts into words; none quotes the file.
 *   · 'old-year'    — a sheet for a year before last: the logs that protect its first January are no longer
 *     kept (al-leave-log.js → `oldestKeptLogYear`);
 *   · 'age-unknown' — the file cannot say when the clerks last saved the workbook, so it cannot be
 *     ordered against another copy or aged;
 *   · 'too-old'     — older than the limit (decision 4, LEAVE_FILE_MAX_AGE_DAYS): get a fresh copy;
 *   · 'older-copy'  — a newer copy of the workbook has already been saved (`judgeUploads`, al-leave-log.js).
 * @param {{ file: import('./al-leave-file.js').LeaveFile, todayStr: string, judged: ReturnType<typeof import('./al-leave-log.js').judgeUploads> }} a
 * @returns {null|'old-year'|'age-unknown'|'too-old'|'older-copy'}
 */
export function saveRefusal({ file, todayStr, judged }) {
    if (!(file?.year >= oldestSaveableYear(todayStr))) return 'old-year';
    const age = leaveFileAgeDays(file, todayStr);
    if (age === null) return 'age-unknown';
    if (age > LEAVE_FILE_MAX_AGE_DAYS) return 'too-old';
    if (judged.older) return 'older-copy';
    return null;
}
