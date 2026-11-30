// @ts-check
/**
 * al-leave-plan.js — what one Save of the Annual Leave sheet would write, person by person: the questions
 * each person's days raise, and the writes their answers make. Phase 2b of the annual leave uploader
 * (docs/DECISIONS.md → The annual leave uploader). Pure: no DOM, no Firebase. Its upload log and the Undo are
 * al-leave-log.js; the writer is al-leave-save.js and the card is operations-al-sheet.js.
 *
 * ── THE DAYS IT WRITES, AND THE ONES IT NEVER DOES ──────────────────────────────────────────────
 *
 * It starts from the comparison (al-leave-compare.js), which has already asked the app's own rules
 * what each day is, and adds only what is specific to a Save:
 *
 *   not-in-app    ADD leave, for a person the admin has confirmed
 *   rest-day      ASKED, as the Admin leave card asks: "swapped" adds leave that costs a day,
 *                 "free" writes nothing and is named on the receipt, unanswered writes nothing
 *   free-in-app   asked only where Admin asks (`swapQuestion`): "swapped" rewrites the leave with the
 *                 swap recorded, so it costs a day; otherwise nothing
 *   differs, over an absence the Calendar draws (`absenceQuestion`; owner, 29 Nov 2026) — ASKED "was it
 *                 leave?": "leave" writes leave over the absence ('add-over-absence'), exactly as an 'add'
 *                 and as Admin's leave card writes it over an absence — it replaces the absence and its
 *                 manual copies, and carries `replacedType` from `nextReplacedType` ('sick', or what the
 *                 absence itself replaced: a swapped shift underneath is kept), so it costs a day as
 *                 Admin's would; "absence" writes nothing and is named on the receipt (`keptAbsence`);
 *                 unanswered writes nothing. Its log lists the day in `fromAbsence`, so the Undo puts the
 *                 absence back rather than leave the day empty (`planUndo`). Never "removed in the app
 *                 since": an absence there means the app holds the day, so nobody has cancelled anything
 *   differs, over a timed shift the Calendar draws (`shiftQuestion`; owner, 29 Nov 2026) — ASKED "was it
 *                 leave?" in the same way: "leave" writes leave over the shift ('add-over-shift'), as an 'add'
 *                 and as Admin's leave card writes it over a shift (`replacedTypeOnWrite` → `nextReplacedType`:
 *                 `replacedType: 'shift'`, so it costs a day); "shift" writes nothing and is named on the
 *                 receipt (`keptShift`); unanswered writes nothing. Its log lists the day in `fromShift` with
 *                 the shift's value, so the Undo puts the shift back (`planUndo`). A roster upload's shift in
 *                 a week not yet worked is not asked (al-leave-compare.js): the next upload would put it back.
 *                 Nor is a shift or an absence recorded after the clerks saved their copy (al-leave-compare.js →
 *                 `newerRecord`), nor one on a day an earlier Save brought into line (`changedSince`): that day
 *                 held leave after the Save, so somebody changed it in the app since — the same reasoning as a day
 *                 "removed in the app since" (below). Either is changed in Admin, with Change a Shift
 *   anything else NOTHING. Leave that already agrees needs nothing; a shift in a roster week not yet
 *                 worked, an absence drawn as a rest day or a correction there is a conflict, which is Phase 3;
 *                 and RDW, an Other day or a Spare
 *                 turn is work and pay evidence, which an upload never overwrites (DECISIONS.md → The annual leave uploader)
 *
 * And for leave the app holds that the sheet does not (`appOnly`), by its verdict
 * (al-leave-compare.js → "App-only leave"; owner, 29 Nov 2026: "the workbook is the highest authority"):
 *
 *   remove        DELETE every leave record of the person's on that day, checked like every other write
 *   replaced      ASKED, per day (owner, 29 Nov 2026): leave recorded over a swapped or changed day is the
 *                 only record of the swap, so only the admin can say it should go. "remove" deletes it
 *                 exactly as a `remove` day ('remove', `removeFor`), and the write carries the winning leave
 *                 row's `replacedType` (`replacedFrom`), which the log keeps in `removedReplaced` so the
 *                 Undo puts the leave back WITH it; "keep" writes nothing and is named on the receipt
 *                 (`keptReplaced`); unanswered writes nothing
 *   anything else KEPT, as its verdict says
 *
 * And one figure that is not a day (owner, 30 Nov 2026): where the person's ALLOWANCE differs on the
 * contract figure (al-leave-compare.js → `allowanceSet`), a confirmed Save sets it — the sheet's figure, in
 * Firestore `alAllowances` (al-contract.js) — and its log keeps the figure it replaced ("Name|YYYY|<old>|<new>",
 * <old> empty where none was stored), so the Undo puts that back (al-allowance-figures.js → `allowanceEntry`, `undoAllowanceStep`).
 * Never where the comparison says it cannot be (`blocked`): a Boxing Day's day the sheet may already hold,
 * or a figure the rules would refuse. A person with no totals row has no `allowanceSet`, so is never set.
 *
 * Nothing at all is written for a person whose row is not confirmed: their answers wait with them.
 *
 * Two guards that no comparison state stands in for, because a mistake on either is silent:
 *   · NEVER ON A SUNDAY. Annual Leave cannot be recorded on a Sunday (`SUNDAY_FORBIDDEN_TYPES`,
 *     override-utils.js). This is that rule's SEVENTH enforcement layer (CLAUDE.md numbers them, and
 *     says to append rather than renumber). A Sunday the sheet tags is Phase 3's, never leave.
 *   · NEVER ON 25 OR 26 DECEMBER. From 2026 the app's own Christmas leave decides those days
 *     (christmas-leave.js), and a stored record there is one nothing counts (`writableDate`). And a
 *     REMOVAL never touches 25 or 26 December in ANY year (`removableDate`): the leave file refuses leave
 *     on either day in every year (al-leave-file.js → `isChristmasIso`), so no sheet could have held a
 *     day there, and its lacking one says nothing (al-leave-compare.js → "App-only leave").
 *
 * ── LEAVE CANCELLED IN THE APP MUST NOT COME BACK ────────────────────────────────────────────────
 *
 * The workbook is always older than the upload, and a deletion leaves no trace. So a sheet day that
 * an earlier Save's log says was in line, and that the app now holds nothing on, was REMOVED IN THE
 * APP SINCE: it is shown and never written, and Admin's leave card puts it back if it should be there.
 * That is narrower than the plan of record (now in git), which left such a day unticked for the admin to tick: this release
 * has no tick on a single day, and never writing one is the safe half of that choice.
 *
 * ── EACH WRITE IS THE ADMIN LEAVE CARD'S OWN WRITE OF THE DAY ───────────────────────────────────
 *
 * A manual record at the day's fixed id (`manualOverrideId`), exactly as `recordRangeOverrides` writes
 * one (admin-overrides.js):
 *   · `replacedType` from `nextReplacedType`, or from `replacedTypeForSwap` for an answered swap;
 *   · `leaveYear` from `nextLeaveYear` for a rewrite, or the file's own for a next-January day the
 *     sheet charges to this year;
 *   · the records it replaces deleted with it: whatever won the day, and every other manual copy of
 *     it, never the fixed id itself (`idsReplacedBy`'s rule).
 * Every record a write replaces, and the one it overwrites, travels as the ROW the check loaded. The
 * checked commit compares rows (`commitChecked`, admin-override-store.js), and Operations has no Admin
 * cache to look an id up in: there, an id given without its row must hold nothing at all.
 *
 * ── THE UPLOAD LOG AND THE UNDO ARE al-leave-log.js's ──────────────────────────────────────────────
 *
 * Every record a Save writes carries that Save's id; the log is written from what the server says, not
 * from what was sent; and the protection reaches across the New Year. Those sections, and the code they
 * argue — `judgeUploads`, `logLists`, `landedWrites`, `logFields` and `planUndo` — are al-leave-log.js's
 * (moved there verbatim, 30 Nov 2026). Where this header names `planUndo` or `landedWrites`, it is there.
 */

import { manualOverrideId } from './override-id.js';
import { nextReplacedType, isForbiddenOnSunday, shouldReplaceOverride, isChristmasOrBoxingDay, chunkByWrites } from './override-utils.js';
import { replacedTypeForSwap } from './al-swapped-days.js';
import { nextLeaveYear, isValidLeaveYear } from './leave-year.js';
import { isSunday } from './roster-data.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { LEAVE_FILE_MAX_AGE_DAYS, leaveFileAgeDays } from './al-leave-file.js';

/**
 * The oldest year whose sheet may still be saved: last year's — the year whose logs every Save keeps
 * (al-leave-save.js → `pruneUploadLogs`). @param {string} todayStr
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
/** What a Save writes on a day: leave added, leave added on a rest day answered "swapped", leave written
 *  over an absence answered "leave", a stored day of leave rewritten with the swap recorded, or leave the
 *  sheet lacks removed. Undo takes back the first two, puts the absence back under the third, and puts
 *  back the last. */
export const WRITE_KINDS = Object.freeze(['add', 'add-swapped', 'add-over-absence', 'add-over-shift', 'swap', 'remove']);

const LEAVE = 'annual_leave';
/** A worked shift's override type. */
const SHIFT = 'shift';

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
    return !(isSunday(date) && isForbiddenOnSunday(LEAVE)) && !isChristmasClosureDate(date);
}

/**
 * May a Save ever REMOVE app-only leave on this date? Where it may write, and never on 25 or 26 December
 * of any year (header). `writableDate` stays as it is for the days a Save ADDS: before 2026 leave on 25 or 26
 * December is real leave that costs a day, so nothing about adding it changed, and the leave file refuses
 * leave on either day in every year, so no sheet ever asks a Save to add one there. The two guards differ
 * only where it matters — what a sheet that could never hold a day may take away.
 * @param {string} date @returns {boolean}
 */
export const removableDate = date => writableDate(date) && !isChristmasOrBoxingDay(date);

/**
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
 * @typedef {{ name: string, confirmed: boolean, writes: PlannedWrite[], leftFree: string[], keptAbsence: string[],
 *             unanswered: string[], removedSince: string[], questions: string[], removing: string[],
 *             removingReplaced: string[], keptReplaced: string[], keptShift: string[], changedSince: string[],
 *             allowance: AllowanceWrite|null }} PersonPlan
 * @typedef {{ year: number, old: number|null, next: number, app: number, reason: 'lieu'|'joiner'|'other', lieu: number,
 *             fileDigest: string, setBy: string }} AllowanceWrite
 *   the allowance a confirmed Save sets (header): `old` the figure stored at the check (null: none), `next` the
 *   sheet's, `app` the app's contract figure at the check; null unless `confirmed`
 *   `writes` is empty unless `confirmed`; the date lists are the person's, confirmed or not —
 *   `keptAbsence` the days answered "absence"; `unanswered` every question not yet answered, of any
 *   kind; `removing` the app-only days a confirmed Save would remove, and `removingReplaced` those of
 *   them recorded over a swapped or changed day, answered "remove"; `keptReplaced` those answered "keep";
 *   `keptShift` the days answered "shift"; `changedSince` the sheet days an earlier Save brought into line
 *   that now hold a shift or an absence, so are not asked about (header)
 */

/**
 * The questions a person's days raise: every date where Admin would ask "was it a swapped working
 * day?" and an answer could still change what is written — not a day removed in the app since — and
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
 * could carry to the other, a question the admin never saw (30 Nov 2026).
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
    const plan = { name, confirmed, writes: [], leftFree: [], keptAbsence: [], unanswered: [], removedSince: [], questions: questionsFor(person, protectedKeys),
        removing: [], removingReplaced: [], keptReplaced: [], keptShift: [], changedSince: [], allowance: null };
    // The allowance (header): set with the person's days, and only where the comparison says it can be.
    const a = person.allowanceSet;
    if (confirmed && a && !a.blocked) {
        plan.allowance = { year: a.year, old: a.stored, next: a.sheet, app: a.app, reason: a.reason, lieu: a.lieu, fileDigest, setBy: changedBy };
    }
    for (const d of person.days) {
        if (d.kind !== 'leave' || !writableDate(d.date)) continue;
        const nothingThere = d.state === 'not-in-app' || d.state === 'rest-day';
        const inLineBefore = protectedKeys.has(dayKey(name, d.date));
        if (nothingThere && inLineBefore) { plan.removedSince.push(d.date); continue; }
        // Leave an earlier Save brought into line, changed in the app since to a shift or an absence (header).
        if ((isAbsenceQuestion(d) || isShiftQuestion(d)) && inLineBefore) { plan.changedSince.push(d.date); continue; }
        /** @type {'add'|'add-swapped'|'add-over-absence'|'add-over-shift'|'swap'|null} */ let kind = null;
        if (d.state === 'not-in-app') kind = 'add';
        else if (isAbsenceQuestion(d)) {
            // Asked, never defaulted (header): only "leave" writes.
            const answer = answers.get(d.date);
            if (answer === 'leave') kind = 'add-over-absence';
            else if (answer === 'absence') plan.keptAbsence.push(d.date);
            else plan.unanswered.push(d.date);
        } else if (isShiftQuestion(d)) {
            // Asked, never defaulted (header): only "leave" writes.
            const answer = answers.get(d.date);
            if (answer === 'leave') kind = 'add-over-shift';
            else if (answer === 'shift') plan.keptShift.push(d.date);
            else plan.unanswered.push(d.date);
        } else if ((d.state === 'rest-day' || d.state === 'free-in-app') && d.swapQuestion) {
            const answer = answers.get(d.date);
            if (answer === 'swapped') kind = d.state === 'rest-day' ? 'add-swapped' : 'swap';
            else if (answer === 'free') plan.leftFree.push(d.date);
            else plan.unanswered.push(d.date);
        }
        if (kind && confirmed) plan.writes.push(writeFor({ kind, name, date: d.date, mine, leaveYear: leaveYears.get(d.date) ?? null, changedBy }));
    }
    // Leave the sheet lacks, where the comparison says a Save may take it — or, over a swapped or changed
    // day, where the admin answers that it should go (header).
    for (const a of person.appOnly ?? []) {
        // The two guards, as for every write (header). The comparison never lists such a day, so this is
        // the layer behind it, not a stand-in for it.
        if (!removableDate(a.date)) continue;
        if (isReplacedQuestion(a)) {
            // Asked, never defaulted: only "remove" writes.
            const answer = answers.get(a.date);
            if (answer === 'keep') { plan.keptReplaced.push(a.date); continue; }
            if (answer !== 'remove') { plan.unanswered.push(a.date); continue; }
            plan.removingReplaced.push(a.date);
        } else if (a.removal !== 'remove') continue;
        plan.removing.push(a.date);
        if (confirmed) plan.writes.push(removeFor({ name, date: a.date, mine }));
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
function removeFor({ name, date, mine }) {
    const onDay = mine.filter(r => r.date === date);
    /** @type {any} */ let winner = null;
    for (const r of onDay) if (shouldReplaceOverride(winner ?? undefined, r)) winner = r;
    const replacedFrom = winner?.type === LEAVE && typeof winner.replacedType === 'string' && winner.replacedType ? winner.replacedType : null;
    return { kind: 'remove', date, fixedId: manualOverrideId(name, date), shown: winner,
        replaces: onDay.filter(r => r.type === LEAVE), fields: null, replacedFrom };
}

/**
 * One day's write, as the Admin leave card would make it (header). Leave over an absence or a shift is an
 * 'add' in every field: the absence or the shift is the winner it replaces, and `nextReplacedType` carries
 * what it replaced — 'shift' for a shift. Over a shift the write also keeps the shift's value (`shiftValue`).
 * @param {{ kind: 'add'|'add-swapped'|'add-over-absence'|'add-over-shift'|'swap', name: string, date: string, mine: any[], leaveYear: number|null, changedBy: string }} a
 * @returns {PlannedWrite}
 */
function writeFor({ kind, name, date, mine, leaveYear, changedBy }) {
    const fixedId = manualOverrideId(name, date);
    const onDay = mine.filter(r => r.date === date);
    /** @type {any} */ let winner = null;
    for (const r of onDay) if (shouldReplaceOverride(winner ?? undefined, r)) winner = r;
    const atFixed = onDay.find(r => r.id === fixedId) ?? null;
    // Whatever won the day, and every manual copy of it, except the fixed id, which is overwritten.
    /** @type {Map<string, any>} */ const replaces = new Map();
    for (const r of onDay) {
        if (r.id === fixedId) continue;
        if (r === winner || (r.source ?? '') !== 'roster_import') replaces.set(r.id, r);
    }
    const replacedType = kind === 'add' || kind === 'add-over-absence' || kind === 'add-over-shift' ? nextReplacedType(winner, LEAVE) : replacedTypeForSwap(winner, LEAVE);
    const year = kind === 'swap' ? nextLeaveYear(winner, LEAVE, date)
        : (isValidLeaveYear(date, leaveYear) ? leaveYear : nextLeaveYear(winner, LEAVE, date));
    return { kind, date, fixedId, shown: atFixed ?? winner, replaces: [...replaces.values()],
        fields: { memberName: name, date, type: LEAVE, value: 'AL', note: '', source: 'manual', changedBy,
            replacedType: replacedType ?? null, leaveYear: year ?? null },
        ...(kind === 'add-over-shift' ? { shiftValue: winner?.type === SHIFT ? String(winner.value ?? '') : null } : {}) };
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
 * A member's records as they would be after this person's part of the Save — for the "after"
 * figures. Every field the write carries is kept, `replacedType` and `leaveYear`
 * included — as `overridesAfterSave` (admin-al-projection.js) now keeps them too (`writtenRecord`,
 * 21 Nov 2026), so the two agree: dropped, a swapped rest day would read as free. The new records are stamped with the device's clock, as the page's own copies are,
 * which `shouldReplaceOverride` ranks newest.
 * @param {any[]} records @param {PersonPlan} plan @param {Date} [now]
 * @returns {any[]}
 */
export function recordsAfter(records, plan, now = new Date()) {
    const gone = new Set(plan.writes.flatMap(w => [w.fixedId, ...w.replaces.map(r => r.id)]));
    return [...(records || []).filter(r => !gone.has(r?.id)),
        ...plan.writes.filter(w => w.fields).map(w => ({ id: w.fixedId, ...w.fields, createdAt: now }))];
}

/**
 * Why a Save of this file is refused before anything is written, or null when it may go ahead. Each
 * is a code the card puts into words; none quotes the file.
 *   · 'old-year'    — a sheet for a year before last (al-leave-log.js header: its log would not outlive its Save);
 *   · 'age-unknown' — the file cannot say when the clerks last saved the workbook, so it cannot be
 *     ordered against another copy or aged;
 *   · 'too-old'     — older than the limit (decision 4, LEAVE_FILE_MAX_AGE_DAYS): get a fresh copy;
 *   · 'older-copy'  — a newer copy of the workbook has already been saved (`judgeUploads`, al-leave-log.js).
 * @param {{ file: any, todayStr: string, judged: ReturnType<typeof import('./al-leave-log.js').judgeUploads> }} a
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
