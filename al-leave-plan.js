// @ts-check
/**
 * al-leave-plan.js — what one Save of the Annual Leave sheet would write, person by person: the questions each
 * person's days raise and the writes their answers make (docs/DECISIONS.md → The annual leave uploader, phase 2b).
 * Pure. The log and Undo are al-leave-log.js's; the writer is al-leave-save.js, the card operations-al-sheet.js.
 *
 * ── THE DAYS IT WRITES, AND THE ONES IT NEVER DOES ── From the comparison (al-leave-compare.js):
 *   not-in-app    ADD leave, for a person the admin has confirmed
 *   rest-day      ASKED "was it a swapped working day?" where the swap rule asks it (`swapQuestion`; only the
 *                 uploader keeps the question): "swapped" adds leave that costs a day, "free" writes nothing and is
 *                 named on the receipt, unanswered writes nothing
 *   free-in-app   asked by the same rule: "swapped" rewrites the leave with the swap recorded, so it costs a day;
 *                 "free" leaves the leave as it is (`leftFreeHeld`); otherwise nothing
 *   differs/absence (`absenceQuestion`; owner decision): ASKED "was it leave?". "leave" writes leave over the
 *                 absence ('add-over-absence') as Admin's card does, carrying `replacedType` (a swapped shift
 *                 underneath is kept) and logged in `fromAbsence` so Undo restores the absence. The answer says it uses
 *                 a leave day, so it ALWAYS does (owner, 25 Dec 2026): where the absence had replaced a rest day, or
 *                 work the member was not contracted for, 'shift' is carried instead of it, and the log keeps what the
 *                 absence had. "absence" writes nothing (`keptAbsence`); unanswered nothing
 *   differs/shift (`shiftQuestion`; owner decision): the same. "leave" writes 'add-over-shift' (`replacedType:
 *                 'shift'`, costs a day), logged in `fromShift` with the shift's value; "shift" → `keptShift`
 *                 Not asked: a roster shift in a week not yet worked, a record newer than the sheet (`newerRecord`),
 *                 or a day an earlier Save brought into line (`changedSince`: changed in the app since)
 *   anything else NOTHING: RDW, an Other day or a Spare turn is work and pay evidence, never overwritten
 * For app-only leave (`appOnly`), by its verdict (al-leave-compare.js → "App-only leave"; owner decision):
 *   remove        DELETE every leave record of the person's on that day, checked like every other write
 *   replaced      ASKED per day: "remove" deletes it, carrying the winning row's `replacedType` (`replacedFrom`) into
 *                 the log's `removedReplaced` so Undo restores it WITH it; "keep" writes nothing (`keptReplaced`);
 *                 unanswered nothing
 *   anything else KEPT, as its verdict says
 * And the ALLOWANCE (owner decision): where it differs on the contract figure (`allowanceSet`), a confirmed Save sets
 * the sheet's figure in `alAllowances`, logged so Undo restores it (al-allowance-figures.js → `allowanceEntry`,
 * `undoAllowanceStep`). Never where `blocked`; never without a totals row.
 * Nothing is written for an unconfirmed person: their answers wait.
 *
 * Two guards no comparison state stands in for (a mistake on either is silent):
 *   · NEVER ON A SUNDAY (`SUNDAY_FORBIDDEN_TYPES`): the Sunday rule's SEVENTH enforcement layer (CLAUDE.md numbers
 *   them; append, never renumber).
 *   · NEVER ON 25 OR 26 DECEMBER: from 2026 Christmas leave decides those days and a stored record counts for nothing
 *   (`writableDate`); and a REMOVAL never touches them in ANY year (`removableDate`): the leave file refuses leave
 *   there (al-leave-file.js → `isChristmasIso`), so a sheet lacking it says nothing.
 *
 * ── LEAVE CANCELLED IN THE APP MUST NOT COME BACK ── A sheet day an earlier log called in line that the app now
 * holds nothing on was REMOVED IN THE APP SINCE: shown, never written. Admin's leave card restores it if it should
 * be there.
 *
 * ── EACH WRITE IS THE ADMIN LEAVE CARD'S OWN WRITE OF THE DAY ── A manual record at the fixed id
 * (`manualOverrideId`), as `recordRangeOverrides` writes one:
 *   · `replacedType` from `nextReplacedType`, or `replacedTypeForSwap` for an answered swap;
 *   · `leaveYear` from `nextLeaveYear` for a rewrite, or the file's own for a next-January day charged to this year;
 *   · the records it replaces deleted with it (`idsReplacedBy`'s rule), never the fixed id itself.
 * ── A JANUARY DAY CAN COME OUT OF THE YEAR BEFORE (owner, 22 Dec 2026) ── The sheet says who carries days over,
 * never which days they are (AL_WORKBOOK.md §9), so the card lets the admin say so on each January day a Save would
 * write (`januaryDays`). Unsaid, a day is the sheet's: its own year's, or last year's where only a comment on a
 * closed slot names it. The cap is Admin's (leave-year.js, decision 3): no day more than last year has left, WHOEVER
 * chose it and however long ago (`withinLastYear`). A day the app already holds is moved in Admin.
 *
 * Every replaced or overwritten record travels as the ROW the check loaded: `commitChecked` compares rows, and
 * Operations has no Admin cache (an id alone must hold nothing).
 */

import { manualOverrideId } from './override-id.js';
import { nextReplacedType, isContractedWorkOverride, isForbiddenOnSunday, isChristmasOrBoxingDay, isRosterImport, chunkByWrites, winnersByDate } from './override-utils.js';
import { replacedTypeForSwap } from './al-swapped-days.js';
import { nextLeaveYear, isValidLeaveYear, canChooseLeaveYear, leaveYearChoiceEnabled } from './leave-year.js';
import { alPosition } from './al-entitlement.js';
import { isSunday } from './date-format.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { LEAVE_FILE_MAX_AGE_DAYS, leaveFileAgeDays } from './al-leave-file.js';

/**
 * The oldest year whose sheet may still be saved: last year's, whose sheet runs into this January.
 * @param {string} todayStr
 */
export const oldestSaveableYear = todayStr => Number(todayStr.slice(0, 4)) - 1;

/** The two answers to "was it a swapped working day?". */
export const ANSWERS = Object.freeze(['swapped', 'free']);
/** The two answers to "was it leave?", asked over an absence (header). */
export const ABSENCE_ANSWERS = Object.freeze(['leave', 'absence']);
/** The two answers to "was it leave?", asked over a timed shift (header). */
export const SHIFT_ANSWERS = Object.freeze(['leave', 'shift']);
/** The two answers to "remove this leave?", asked of leave recorded over a swapped or changed day (header). */
export const REPLACED_ANSWERS = Object.freeze(['remove', 'keep']);
/** Those of them that make a Save write. An answer left out of here would be written with no "unsaved" question. */
export const WRITING_ANSWERS = Object.freeze(['swapped', 'leave', 'remove']);
/** The answers each KIND of question takes (`questionKinds`). */
export const ANSWERS_BY_KIND = Object.freeze({ swap: ANSWERS, absence: ABSENCE_ANSWERS, shift: SHIFT_ANSWERS, replaced: REPLACED_ANSWERS });

/** The override type a Save writes, shared with al-leave-log.js. */
export const LEAVE_TYPE = 'annual_leave';
/** A worked shift's override type, shared with al-leave-log.js. */
export const SHIFT_TYPE = 'shift';

/** A day's key across the planner and in an upload log: the override cache key's form.
 * @param {string} name @param {string} date @returns {string} */
export const dayKey = (name, date) => `${name}|${date}`;

/** The name and date in a key, or null. @param {string} key @returns {{ name: string, date: string }|null} */
export function parseDayKey(key) {
    const m = /^(.+)\|(\d{4}-\d{2}-\d{2})$/.exec(typeof key === 'string' ? key : '');
    return m ? { name: m[1], date: m[2] } : null;
}

/** May a Save ever write leave on this date? Never on a Sunday (the seventh layer) or at Christmas.
 * @param {string} date @returns {boolean} */
export function writableDate(date) {
    return !(isSunday(date) && isForbiddenOnSunday(LEAVE_TYPE)) && !isChristmasClosureDate(date);
}

/**
 * May a Save ever REMOVE app-only leave on this date? Where it may write, and never on 25 or 26 December of any year
 * (header). `writableDate` stays narrower: before 2026 leave on those days is real leave that costs a day.
 * @param {string} date @returns {boolean}
 */
export const removableDate = date => writableDate(date) && !isChristmasOrBoxingDay(date);

/**
 * What a Save writes on a day, or removes from it, and what an Undo writes back: the absence (`reabsence`) or shift
 * (`reshift`) the leave replaced.
 * @typedef {{ kind: 'add'|'add-swapped'|'add-over-absence'|'add-over-shift'|'swap'|'remove'|'reabsence'|'reshift', date: string, fixedId: string, shown: any|null,
 *             replaces: any[], fields: { memberName: string, date: string, type: string, value: string,
 *             note: string, source: string, changedBy: string, replacedType: string|null, leaveYear: number|null
 *             }|null, replacedFrom?: string|null, shiftValue?: string|null, absenceReplaced?: string|null }} PlannedWrite
 *   `shown`: the record the check loaded at the fixed id, or else whatever won the day, or null: what the checked
 *   commit requires the day still to hold; `replaces`: the rows deleted with it; `fields`: the record written, null
 *   for a 'remove'. `replacedFrom`, on a 'remove' only: the winning leave row's `replacedType`, or null (logged in
 *   `removedReplaced`). `shiftValue`, on an 'add-over-shift' only: the shift it replaces (logged in `fromShift`).
 *   `absenceReplaced`, on an 'add-over-absence' that carries 'shift' INSTEAD of what the absence had replaced: that, for
 *   the Undo (logged in `fromAbsence`)
 * @typedef {{ name: string, confirmed: boolean, writes: PlannedWrite[], leftFree: string[], leftFreeHeld: string[], keptAbsence: string[],
 *             unanswered: string[], removedSince: string[], questions: string[], removing: string[],
 *             removingReplaced: string[], keptReplaced: string[], keptShift: string[], changedSince: string[],
 *             allowance: AllowanceWrite|null }} PersonPlan
 * @typedef {{ year: number, old: number|null, next: number, app: number, reason: 'lieu'|'joiner'|'other', lieu: number,
 *             fileDigest: string, setBy: string }} AllowanceWrite
 *   the allowance a confirmed Save sets: `old` the figure stored at the check (null: none), `next` the sheet's, `app`
 *   the app's contract figure at the check
 *   A plan's `writes` is empty and its `allowance` null unless `confirmed`; the date lists are filled either way:
 *   `leftFree` answered "free", `leftFreeHeld` those of them that already hold leave, which stays; `keptAbsence`
 *   answered "absence"; `keptShift` answered "shift"; `keptReplaced` answered "keep"; `unanswered` every question not
 *   yet answered; `removing` the app-only days a confirmed Save would remove, `removingReplaced` those of them
 *   answered "remove"; `changedSince` the days an earlier Save brought into line that now hold a shift or an absence
 */

/**
 * The questions a person's days raise (header), where an answer could still change what is written: not a day removed
 * in the app since. One date, one question: an app-only day is never one of the sheet's dates.
 * @param {import('./al-leave-compare.js').PersonComparison} person
 * @param {Set<string>} [protectedKeys] the days earlier Saves brought into line (`judgeUploads`)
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
 * Each question a person's days raise, by date, with its KIND: 'swap', 'absence', 'shift|<the shift's value>' ("Yes,
 * leave" was said of THAT shift), or 'replaced'. An answer is kept across a new check only for the same kind.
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
 * The answers a new check keeps from the last: only those whose day is still asked the SAME kind of question. The
 * absence and shift questions share "Yes, leave", so matched by date alone, an answer given to one could carry to
 * the other, a question the admin never saw.
 * @param {{ kinds: Map<string, string>, was: Map<string, string>, wasKinds?: Map<string, string> }} a
 *   `kinds`: this check's; `was` and `wasKinds`: the answers kept, with the kind each was given for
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

/** Is this app-only day's question "remove this leave?" (header)? @param {{ removal?: string }} a @returns {boolean} */
export const isReplacedQuestion = a => a.removal === 'replaced';

/** Is this day's question "was it leave?", over an absence the Calendar draws?
 * @param {{ kind?: string, state: string, absenceQuestion?: boolean }} d @returns {boolean} */
export const isAbsenceQuestion = d => d.kind === 'leave' && d.state === 'differs' && d.absenceQuestion === true;

/** Is this day's question "was it leave?", over a timed shift the Calendar draws?
 * @param {{ kind?: string, state: string, shiftQuestion?: boolean }} d @returns {boolean} */
export const isShiftQuestion = d => d.kind === 'leave' && d.state === 'differs' && d.shiftQuestion === true;

/** Which of a plan's lists a day joins, or the write it makes.
 *  @typedef {{ write?: Parameters<typeof writeFor>[0]['kind'], joins?: 'removedSince'|'changedSince'|'keptAbsence'|'keptShift'|'leftFree'|'unanswered' }} DayVerdict */

/**
 * What a Save does about one of the sheet's leave days. A question is asked, never defaulted: only "leave", or
 * "swapped", writes.
 * @param {import('./al-leave-compare.js').PersonComparison['days'][number]} d @param {string|undefined} answer
 * @param {boolean} inLineBefore did an earlier Save bring this day into line? @returns {DayVerdict}
 */
function leaveDayVerdict(d, answer, inLineBefore) {
    if (inLineBefore && (d.state === 'not-in-app' || d.state === 'rest-day')) return { joins: 'removedSince' };
    // Leave an earlier Save brought into line, changed in the app since.
    if (inLineBefore && (isAbsenceQuestion(d) || isShiftQuestion(d))) return { joins: 'changedSince' };
    if (d.state === 'not-in-app') return { write: 'add' };
    if (isAbsenceQuestion(d)) return answer === 'leave' ? { write: 'add-over-absence' } : { joins: answer === 'absence' ? 'keptAbsence' : 'unanswered' };
    if (isShiftQuestion(d)) return answer === 'leave' ? { write: 'add-over-shift' } : { joins: answer === 'shift' ? 'keptShift' : 'unanswered' };
    if (!d.swapQuestion || (d.state !== 'rest-day' && d.state !== 'free-in-app')) return {};
    if (answer === 'swapped') return { write: d.state === 'rest-day' ? 'add-swapped' : 'swap' };
    return { joins: answer === 'free' ? 'leftFree' : 'unanswered' };
}

/**
 * The lists a day of leave the sheet lacks joins. Over a swapped or changed day it is asked, never defaulted: only
 * "remove" writes.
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
 *   `records`: every record of the member's as the check read it, ids included; `leaveYears`: the file's own
 *   `leaveYear` for each day that carries one; `fileDigest`: which a stored allowance names
 * @returns {PersonPlan}
 */
export function planPerson({ person, records, answers = new Map(), confirmed = false, protectedKeys = new Set(),
    leaveYears = new Map(), changedBy, fileDigest = '' }) {
    const name = person.name;
    const mine = (records || []).filter(r => r && r.memberName === name && typeof r.date === 'string');
    /** @type {PersonPlan} */
    const plan = { name, confirmed, writes: [], leftFree: [], leftFreeHeld: [], keptAbsence: [], unanswered: [], removedSince: [], questions: questionsFor(person, protectedKeys),
        removing: [], removingReplaced: [], keptReplaced: [], keptShift: [], changedSince: [], allowance: null };
    // Only where the comparison says it can be set.
    const a = person.allowanceSet;
    if (confirmed && a && !a.blocked) {
        plan.allowance = { year: a.year, old: a.stored, next: a.sheet, app: a.app, reason: a.reason, lieu: a.lieu, fileDigest, setBy: changedBy };
    }
    for (const d of person.days) {
        if (d.kind !== 'leave' || !writableDate(d.date)) continue;
        const { write, joins } = leaveDayVerdict(d, answers.get(d.date), protectedKeys.has(dayKey(name, d.date)));
        if (joins) plan[joins].push(d.date);
        // Answered "rest day" over leave already recorded: the leave stays, costing nothing.
        if (joins === 'leftFree' && d.state === 'free-in-app') plan.leftFreeHeld.push(d.date);
        if (write && confirmed) plan.writes.push(writeFor({ kind: write, name, date: d.date, pattern: d.pattern, mine, leaveYear: leaveYears.get(d.date) ?? null, changedBy }));
    }
    for (const { date, ...a } of person.appOnly ?? []) {
        // The two guards (header). The comparison never lists such a day, so this is a layer behind it.
        const lists = removableDate(date) ? appOnlyVerdict(a, answers.get(date)) : [];
        for (const list of lists) plan[list].push(date);
        if (confirmed && lists.includes('removing')) plan.writes.push(removeFor({ name, date, mine }));
    }
    return plan;
}

/**
 * One day's removal: every leave record of the person's on it, as the check read them. The checked commit compares
 * those rows and nothing else on the day, so it refuses a change to any of them since, or one already deleted by
 * somebody else (`mustExistFirst`, al-leave-save.js). `replacedFrom` is what the WINNER replaced, when it is leave:
 * the record the day showed is the one an Undo puts back, even where a copy under it says otherwise.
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
 * One day's write, as the Admin leave card would make it (header). Leave over an absence or a shift is an 'add' in
 * every field: `nextReplacedType` carries what the winner replaced ('shift' for a shift), except over an absence where
 * that would leave the day free (header).
 * @param {{ kind: 'add'|'add-swapped'|'add-over-absence'|'add-over-shift'|'swap', name: string, date: string, pattern?: string, mine: any[], leaveYear: number|null, changedBy: string }} a
 *   `pattern`: the day's base shift
 * @returns {PlannedWrite}
 */
export function writeFor({ kind, name, date, pattern, mine, leaveYear, changedBy }) {
    const fixedId = manualOverrideId(name, date);
    const onDay = mine.filter(r => r.date === date);
    const winner = winnersByDate(onDay, name).get(date) ?? null;
    const atFixed = onDay.find(r => r.id === fixedId) ?? null;
    // Every hand-made record of the day except the fixed id, which is overwritten. A roster PDF's entry stands under it.
    /** @type {Map<string, any>} */ const replaces = new Map();
    for (const r of onDay) {
        if (r.id === fixedId) continue;
        if (!isRosterImport(r)) replaces.set(r.id, r);
    }
    const swap = kind === 'add-swapped' || kind === 'swap', carried = nextReplacedType(winner, LEAVE_TYPE);
    const free = kind === 'add-over-absence' && isContractedWorkOverride(carried ? { type: carried } : null, pattern) === false;
    const replacedType = swap ? replacedTypeForSwap(winner, LEAVE_TYPE) : free ? 'shift' : carried;
    const year = kind === 'swap' ? nextLeaveYear(winner, LEAVE_TYPE, date)
        : (isValidLeaveYear(date, leaveYear) ? leaveYear : nextLeaveYear(winner, LEAVE_TYPE, date));
    return { kind, date, fixedId, shown: atFixed ?? winner, replaces: [...replaces.values()],
        fields: { memberName: name, date, type: LEAVE_TYPE, value: 'AL', note: '', source: 'manual', changedBy,
            replacedType: replacedType ?? null, leaveYear: year ?? null },
        ...(kind === 'add-over-shift' ? { shiftValue: winner?.type === SHIFT_TYPE ? String(winner.value ?? '') : null } : {}),
        ...(free ? { absenceReplaced: carried } : {}) };
}

/** How many Firestore writes one planned day costs: its record, and a delete per record it replaces.
 * @param {PlannedWrite} w @returns {number} */
export const writesFor = (w) => (w.kind === 'remove' ? 0 : 1) + w.replaces.length;

/** One person's writes in the parts the Save commits, one transaction each. Defined once, because the read-back judges
 * a refused part by them too (`landedWrites`, al-leave-log.js). @param {PlannedWrite[]} writes */
export const saveParts = (writes) => chunkByWrites(writes, writesFor);

/**
 * What the Save button names.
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
 * A member's records as they would be after this person's part of the Save, for the "after" figures. Every field the
 * write carries is kept, `replacedType` and `leaveYear` included (as `overridesAfterSave`, admin-al-projection.js):
 * dropped, a swapped rest day would read as free. Stamped with the device's clock, which `shouldReplaceOverride`
 * ranks newest.
 * A REMOVAL TAKES ONLY ITS LEAVE ROWS (`replaces`): a record at its fixed id that is not leave stays.
 * @param {any[]} records @param {PersonPlan} plan @param {Date} [now]
 * @returns {any[]}
 */
export function recordsAfter(records, plan, now = new Date()) {
    const gone = new Set(plan.writes.flatMap(w => [...(w.kind === 'remove' ? [] : [w.fixedId]), ...w.replaces.map(r => r.id)]));
    return [...(records || []).filter(r => !gone.has(r?.id)),
        ...plan.writes.filter(w => w.fields).map(w => ({ id: w.fixedId, ...w.fields, createdAt: now }))];
}

/** Whose January, over which records (`januaryDays`, `withinLastYear`).
 *  @typedef {{ plan: PersonPlan, member: any, records: any[], year: number, todayStr: string }} JanuaryOf  `plan`: as if confirmed */

/** The days of the sheet's own January the plan adds leave on. @param {PersonPlan} plan @param {number} year */
const januaryAdds = (plan, year) => plan.writes.filter(w => w.fields && w.kind !== 'swap' && w.date.startsWith(`${year}-`) && canChooseLeaveYear(w.date));
/** What last year is left with once `plan` is saved. @param {JanuaryOf} a */
const lastYearLeft = ({ plan, member, records, year, todayStr }) => alPosition({ overrides: recordsAfter(records, plan), member, year: year - 1, todayStr }).remaining;
/** The plan with one of its writes paid from `leaveYear`. @param {PersonPlan} plan @param {PlannedWrite} write @param {number|null} leaveYear @returns {PersonPlan} */
const paidFrom = (plan, write, leaveYear) => ({ ...plan, writes: plan.writes.map(w => (w === write
    ? { ...w, fields: /** @type {NonNullable<typeof w.fields>} */ ({ ...w.fields, leaveYear }) } : w)) });

/**
 * The plan with no more January days charged to last year than it has left (header): past that, the latest goes back to
 * its own year first, as al-line-move.js settles them. A day chosen while last year had room, or one the sheet itself
 * charges there, is judged as any other. With no allowance on record for last year there is nothing to judge by.
 * @param {JanuaryOf} a @returns {PersonPlan}
 */
export function withinLastYear(a) {
    let { plan } = a;
    const moved = januaryAdds(plan, a.year).filter(w => w.fields?.leaveYear === a.year - 1).sort((x, y) => x.date.localeCompare(y.date));
    for (let w = moved.pop(); w && (lastYearLeft({ ...a, plan }) ?? 0) < 0; w = moved.pop()) plan = paidFrom(plan, w, null);
    return plan;
}

/**
 * The January days of a plan whose allowance the admin may choose (header), and what last year is left with: every
 * day of the sheet's own January the plan ADDS leave on. Null when there is none, the choice is switched off, or
 * the app has no allowance on record for last year and no day is charged to it.
 * `open` is the cap, asked by TRYING one more day, as Admin's panel does (`movesBackWithin`), so the Boxing Day day
 * in lieu a moved day can bring with it is counted.
 * @param {JanuaryOf} a
 * @returns {{ prev: number, dates: string[], moved: string[], left: number|null, open: boolean }|null}
 */
export function januaryDays(a) {
    const prev = a.year - 1, own = januaryAdds(a.plan, a.year);
    if (!own.length || !leaveYearChoiceEnabled()) return null;
    const moved = own.filter(w => w.fields?.leaveYear === prev).map(w => w.date);
    const left = lastYearLeft(a);
    if (left === null && !moved.length) return null;
    const next = own.find(w => w.fields?.leaveYear !== prev);
    const tried = next ? lastYearLeft({ ...a, plan: paidFrom(a.plan, next, prev) }) : null;
    return { prev, dates: own.map(w => w.date), moved, left, open: tried !== null && tried >= 0 };
}

/**
 * Why a Save of this file is refused before anything is written, or null. Codes the card puts into words:
 *   · 'old-year'    — a sheet for a year before last: the logs that protect its first January are no longer kept
 *     (al-leave-log.js → `oldestKeptLogYear`);
 *   · 'age-unknown' — the file cannot say when the clerks last saved, so it cannot be ordered or aged;
 *   · 'too-old'     — older than the limit (decision 4, LEAVE_FILE_MAX_AGE_DAYS): get a fresh copy;
 *   · 'older-copy'  — a newer copy of the workbook has already been saved (`judgeUploads`).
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
