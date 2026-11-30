// @ts-check
/**
 * al-leave-plan.js — what one Save of the Annual Leave sheet would write, person by person; what its
 * upload log says; and what an Undo of it may take back. Phase 2b of the annual leave uploader
 * (docs/DECISIONS.md → The annual leave uploader). Pure: no DOM, no Firebase. The writer is al-leave-save.js and
 * the card is operations-al-sheet.js.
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
 * ── EVERY RECORD A SAVE WRITES CARRIES THAT SAVE'S ID (external review, 15 Nov 2026) ────────────
 *
 * The upload log's id is minted before anything is sent, and every write carries it (`uploadId`,
 * buildOverrideWrite's third argument; firestore.rules takes it only on manual annual leave written by
 * the admin). Every other writer builds its record without it, so the mark goes with the first rewrite
 * of the day by anybody — a colleague, the same admin in Admin or in another tab, a leave-year move —
 * and a record still carrying it is that Save's write, unchanged. That is how a day is known to be the
 * Save's everywhere below: what landed (`landedWrites`), what the log calls added (`logLists`) and what
 * an Undo may take back (`planUndo`).
 *
 * It replaced a judgement by date. The log is written last, after the records and a read of them, and
 * the first rule took any record its author wrote no later than the log for the Save's own — so a change
 * the same admin made in the gap between the Save and its log was undone with it. A log written before
 * the mark (no `writesMarked`: a Save before v26.15, 15 Nov 2026) has no marked records, so nothing can
 * tell its days from a change made since. ITS UNDO IS NOT OFFERED, and `planUndo` takes nothing back for
 * it (review, 18 Nov 2026): judged by date, as it was until then, it took back the very change the mark
 * exists to protect. Its days are removed by hand in Admin instead — the side to be wrong on (below).
 * Such logs go with their year (al-leave-save.js → `pruneUploadLogs`).
 *
 * ── THE LOG IS WRITTEN FROM WHAT THE SERVER SAYS, NOT FROM WHAT WAS SENT ────────────────────────
 *
 * After a Save the app reads every compared person again, and `logLists` builds the upload log from
 * that read: `inLine` is every sheet leave day the app then holds as leave, and `added` only the days
 * the read shows this Save created, still carrying its id. A part that ended with no answer from the
 * server may still have landed, so nothing about it is assumed either way.
 *
 * A DAY THE SAVE WAS REFUSED ON IS NEVER ITS OWN (review, 15 Nov 2026). The admin's own booking of the
 * same day, made by hand after the check, is the Save's record field for field but for the id it lacks.
 * The refusal names the days that had changed, and those are `exclude`d from what landed too, so a
 * receipt never counts a day for a person it says was refused. (A part refused on a re-run, after an
 * attempt whose answer was lost, can leave the Save's own record on such a day. It is not claimed, so an
 * Undo keeps it: the side to be wrong on, since a day kept can be removed by hand and one undone is gone.)
 * A refused part's other REMOVALS are claimed only where a record of that part shows it committed (`landedWrites`).
 *
 * ── PROTECTION REACHES ACROSS THE NEW YEAR ──────────────────────────────────────────────────────
 *
 * Each year's sheet runs into the first days of the next January, so last year's log can call a day
 * of this file in line. `judgeUploads` takes every log it is given for protection, and the card reads
 * last year's with this year's; which copy is newer is still this year's logs' question alone. And a
 * sheet for a year before last is a check only: its logs are deleted by every Save (`pruneUploadLogs`),
 * so its own log would go the moment it was written, and with it the protection.
 */

import { manualOverrideId } from './override-id.js';
import { nextReplacedType, isForbiddenOnSunday, shouldReplaceOverride, tsToMillis, isChristmasOrBoxingDay, chunkByWrites } from './override-utils.js';
import { replacedTypeForSwap } from './al-swapped-days.js';
import { nextLeaveYear, isValidLeaveYear } from './leave-year.js';
import { isSunday } from './roster-data.js';
import { isChristmasClosureDate } from './christmas-leave.js';
import { LEAVE_FILE_MAX_AGE_DAYS, leaveFileAgeDays } from './al-leave-file.js';
import { TIMED_SHIFT } from './al-leave-compare.js';
import { allowanceEntry } from './al-allowance-figures.js';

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
/** The most days one upload log may list — firestore.rules caps `inLine` at the same figure, and
 *  al-leave-plan.test.mjs reads the rules to hold the two together. */
export const LOG_MAX_DAYS = 4000;
/** The most allowances one upload log may list — firestore.rules caps `allowances` at the same figure. */
export const LOG_MAX_ALLOWANCES = 400;
/** The comparison states where the app holds the sheet's day as leave: the days a log calls in line. */
export const HELD_STATES = Object.freeze(['match', 'carried', 'other-year', 'free-in-app', 'spare-week']);
/** What a Save writes on a day: leave added, leave added on a rest day answered "swapped", leave written
 *  over an absence answered "leave", a stored day of leave rewritten with the swap recorded, or leave the
 *  sheet lacks removed. Undo takes back the first two, puts the absence back under the third, and puts
 *  back the last. */
export const WRITE_KINDS = Object.freeze(['add', 'add-swapped', 'add-over-absence', 'add-over-shift', 'swap', 'remove']);

const LEAVE = 'annual_leave';
/** An absence's override type — a data value; staff copy says "absence" (CLAUDE.md). */
const ABSENCE = 'sick';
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
 * because the read-back judges a refused part by them too (`landedWrites`). @param {PlannedWrite[]} writes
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
 * @typedef {{ year: number, fileDigest: string, workbookSha256: string, clerksLastSaved: string,
 *             lastSavedByClerk: boolean|null, savedAt?: any, savedBy: string, appVersion: string,
 *             inLine: string[], added: string[], writesMarked?: true, removed?: string[], fromAbsence?: string[],
 *             removedReplaced?: string[], fromShift?: string[], allowances?: string[], undoneAt?: any, undoneBy?: string, undone?: string[],
 *             restored?: string[], id?: string }} UploadLog
 *   `removed`: the days this Save took out (absent on a log from before removals); `restored`: what its Undo put back;
 *   `fromAbsence`: the days of `added` it wrote over an absence (header; absent on a log from before them);
 *   `removedReplaced`: the days of `removed` whose leave was recorded over a swapped or changed day, each
 *   "Name|YYYY-MM-DD|<the type it replaced>" (`planUndo`; absent on a log from before them);
 *   `fromShift`: the days of `added` it wrote over a shift, each "Name|YYYY-MM-DD|<the shift's value>"
 *   (header; absent on a log from before them)
 *   `writesMarked`: every record of this Save carries its id (header); absent on a log from v26.13;
 *   `allowances`: each allowance it set, "Name|YYYY|<old>|<new>" (header; absent on a log from before them)
 */

/**
 * What the logs already written say about a new file (header): whether it may be saved at all, and
 * which days earlier Saves brought into line. `logs` are this year's and last year's (header).
 *   · A copy saved BEFORE the newest one logged for its year is refused by name. The same copy again
 *     is allowed: what its last Save wrote shows as already right, so a Save that stopped half way is
 *     finished by uploading it again.
 *   · `protectedKeys`: every day any log calls in line, less what an undo took back AFTER that log was
 *     written — its own, or a later one's — and less what a LATER Save removed (both below).
 *   · `undoable`: the Save whose Undo is offered, or null (below).
 *
 * ── THE UNDO ON OFFER IS THE LATEST SAVE THAT ADDED LEAVE (review of v26.22) ─────────────────────
 *
 * A Save where only rewrites landed (swaps) is logged, for its days in line and its copy of the
 * workbook, with nothing `added` — so it has no Undo of its own, and as the newest log it took the
 * earlier Save's Undo off the screen. A log that added nothing is now passed over; nothing further
 * back is: one Undo, of the latest Save that added leave, and none once that is undone (the rules let
 * a log be undone once). Taking it back past a later Save is safe because an Undo removes only a record
 * still carrying its Save's mark (`planUndo`), and a later swap rewrites the record without it. A Save
 * from before the mark is that Save all the same, but its Undo is withheld (header): it comes back as
 * `unmarked`, so the card can name it and say why there is no Undo, rather than show nothing.
 *
 * And the later log still calls the undone days in line, which protected them as "removed in the app
 * since" — so an undo takes a day out of every log written BEFORE it, as it always took it out of its
 * own: the Undo removed the day, not somebody in the app. A log written after the undo keeps its claim.
 *
 * THE SAME FOR A LATER SAVE'S REMOVAL. A day a log called in line that a later Save then REMOVED (it
 * lists the day in `removed`) was taken out by the uploader, because the sheet had lost it — not by
 * somebody in the app. Protected, a later copy of the sheet that has the day again could never add it
 * back: it would be shown as "removed in the app since" for good. So such a day leaves every log saved
 * before that Save — unless that Save's own Undo put it back (`restored`), which withdrew the removal and
 * leaves the earlier claim standing.
 * @param {{ logs: UploadLog[], file: any }} a
 * @returns {{ newest: UploadLog|null, undoable: UploadLog|null, unmarked: UploadLog|null, older: boolean, sameFile: boolean,
 *             protectedKeys: Set<string> }}
 */
export function judgeUploads({ logs, file }) {
    const all = (logs || []).filter(l => l && typeof l.clerksLastSaved === 'string');
    /** Newest first: by the workbook copy, then by when it was saved here. @param {UploadLog} a @param {UploadLog} b */
    const newerFirst = (a, b) => (a.clerksLastSaved === b.clerksLastSaved ? tsToMillis(b.savedAt) - tsToMillis(a.savedAt)
        : a.clerksLastSaved > b.clerksLastSaved ? -1 : 1);
    const ofYear = all.filter(l => l.year === file.year).sort(newerFirst);
    const newest = ofYear[0] ?? null;
    // A Save that removed leave has an Undo too: it puts those days back (owner, 29 Nov 2026).
    const lastAdding = ofYear.find(l => changedDays(l) > 0) ?? null;
    const saved = file?.source?.clerksLastSaved;
    const older = !!newest && typeof saved === 'string' && saved < newest.clerksLastSaved;
    const undos = all.filter(l => Array.isArray(l.undone) && l.undone.length)
        .map(u => ({ log: u, at: tsToMillis(u.undoneAt), keys: new Set(u.undone) }));
    // Each Save's removals that still stand: what its Undo put back is no removal any more (above).
    const removals = all.filter(l => Array.isArray(l.removed) && l.removed.length)
        .map(r => ({ at: tsToMillis(r.savedAt), keys: new Set(/** @type {string[]} */ (r.removed)
            .filter(k => !(Array.isArray(r.restored) && r.restored.includes(k)))) }));
    /** @type {Set<string>} */ const protectedKeys = new Set();
    // Every log given, last year's included (header): its next-January days are this file's first ones.
    for (const l of all) {
        const savedAt = tsToMillis(l.savedAt);
        /** @param {string} k */
        const undoneSince = k => undos.some(u => u.keys.has(k) && (u.log === l || (u.at > 0 && savedAt > 0 && u.at > savedAt)));
        /** A later Save removed it (above). @param {string} k */
        const removedLater = k => removals.some(r => r.keys.has(k) && r.at > 0 && savedAt > 0 && r.at > savedAt);
        for (const k of Array.isArray(l.inLine) ? l.inLine : []) if (!undoneSince(k) && !removedLater(k)) protectedKeys.add(k);
    }
    const offered = lastAdding && !('undoneAt' in lastAdding) ? lastAdding : null;
    const marked = offered?.writesMarked === true;
    return { newest, undoable: marked ? offered : null, unmarked: marked ? null : offered,
        older, sameFile: ofYear.some(l => l.fileDigest === file?.digest), protectedKeys };
}

/**
 * How many days a logged Save added or removed, and allowances it set — what its Undo would take back or put
 * back. A Save that only set an allowance has an Undo too.
 * @param {{ added?: unknown, removed?: unknown, allowances?: unknown }|null|undefined} l a log, or the lists `logLists` makes for one
 * @returns {number}
 */
export const changedDays = (l) => (Array.isArray(l?.added) ? l.added.length : 0) + (Array.isArray(l?.removed) ? l.removed.length : 0)
    + (Array.isArray(l?.allowances) ? l.allowances.length : 0);

/**
 * Why a Save of this file is refused before anything is written, or null when it may go ahead. Each
 * is a code the card puts into words; none quotes the file.
 *   · 'old-year'    — a sheet for a year before last (header: its log would not outlive its Save);
 *   · 'age-unknown' — the file cannot say when the clerks last saved the workbook, so it cannot be
 *     ordered against another copy or aged;
 *   · 'too-old'     — older than the limit (decision 4, LEAVE_FILE_MAX_AGE_DAYS): get a fresh copy;
 *   · 'older-copy'  — a newer copy of the workbook has already been saved (`judgeUploads`).
 * @param {{ file: any, todayStr: string, judged: ReturnType<typeof judgeUploads> }} a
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

/**
 * The two lists of an upload log, built from the comparison of what the app holds AFTER the Save
 * (header): `inLine`, every sheet leave day of every compared person the app now holds as leave; and
 * `added`, the days of `plans` this Save created that the read shows are still its own record — at
 * the fixed id, annual leave, written by `savedBy`, carrying the Save's `uploadId`. Sorted, each once.
 * @param {{ after: import('./al-leave-compare.js').PersonComparison[], plans: PersonPlan[],
 *           recordsByName: Map<string, any[]>, savedBy: string, uploadId: string, exclude?: Map<string, string[]>,
 *           attempted?: Map<string, string[]>, allowanceRows?: any[] }} a
 *   `uploadId`: the Save's own id, the log's (`landedWrites`); `exclude`: each person's days the Save was refused on;
 *   `attempted`: each person's days the Save sent or tried (`landedWrites`); `allowanceRows`: the stored allowances
 *   as read after the Save (`landedAllowances`)
 * @returns {{ inLine: string[], added: string[], removed: string[], fromAbsence: string[], removedReplaced: string[], fromShift: string[],
 *             allowances: string[] }}
 *   `removed`: the days a removal of this Save left with no leave record of the ones it read;
 *   `fromAbsence`: the days of `added` it wrote over an absence, so its Undo puts the absence back;
 *   `removedReplaced`: each day of `removed` whose winning leave row carried a `replacedType`, as
 *   "Name|YYYY-MM-DD|<that type>", so its Undo puts the leave back with it; `fromShift`: each day of
 *   `added` it wrote over a shift, as "Name|YYYY-MM-DD|<the shift's value>", so its Undo puts the shift back;
 *   `allowances`: each allowance it set that the read shows landed, as "Name|YYYY|<old>|<new>" (`allowanceEntry`)
 */
export function logLists({ after, plans, recordsByName, savedBy, uploadId, exclude, attempted, allowanceRows = [] }) {
    const inLine = new Set();
    for (const p of after) {
        for (const d of p.days) if (d.kind === 'leave' && HELD_STATES.includes(d.state)) inLine.add(dayKey(p.name, d.date));
    }
    const added = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ADDING, exclude, attempted })) {
        for (const date of dates) added.add(dayKey(name, date));
    }
    // Only a day that is in line can have been added: the rules hold `added` to no more than `inLine`.
    for (const k of added) inLine.add(k);
    const removed = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ['remove'], exclude, attempted })) {
        for (const date of dates) removed.add(dayKey(name, date));
    }
    // Of `removed`, by the same test, so the rules' "no longer than `removed`" holds by construction.
    const removedReplaced = new Set();
    for (const plan of plans) {
        for (const w of plan.writes) {
            const key = dayKey(plan.name, w.date);
            if (w.kind === 'remove' && w.replacedFrom && removed.has(key)) removedReplaced.add(`${key}|${w.replacedFrom}`);
        }
    }
    // Of `added`, by the same test, so the rules' "no more than `added`" holds by construction.
    const fromAbsence = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ['add-over-absence'], exclude, attempted })) {
        for (const date of dates) fromAbsence.add(dayKey(name, date));
    }
    // And by the same test again, with the shift's value from the write that replaced it.
    const fromShift = new Set();
    for (const [name, dates] of landedWrites({ plans, recordsByName, savedBy, uploadId, kinds: ['add-over-shift'], exclude, attempted })) {
        const plan = plans.find(p => p.name === name);
        for (const date of dates) {
            const value = plan?.writes.find(w => w.kind === 'add-over-shift' && w.date === date)?.shiftValue;
            // Always a timed value: only a timed shift is asked about (al-leave-compare.js → `shiftQuestion`).
            if (value) fromShift.add(`${dayKey(name, date)}|${value}`);
        }
    }
    const allowances = landedAllowances({ plans, allowanceRows, savedBy, attempted })
        .map(name => allowanceEntry(name, /** @type {AllowanceWrite} */ (plans.find(p => p.name === name)?.allowance)));
    return { inLine: [...inLine].sort(), added: [...added].sort(), removed: [...removed].sort(), fromAbsence: [...fromAbsence].sort(),
        removedReplaced: [...removedReplaced].sort(), fromShift: [...fromShift].sort(), allowances: allowances.sort() };
}

/**
 * The people whose allowance this Save set, as a read after it shows: their document holds the Save's figure,
 * from this file, set by `savedBy` — and the Save tried it (`attempted` carries the person). A stored figure
 * carries no mark of its Save (the rules take none), so it is known by what it holds; a figure set the same
 * way since, by the same admin from the same file, could only be this one again.
 * @param {{ plans: PersonPlan[], allowanceRows: any[], savedBy: string, attempted?: Map<string, string[]> }} a
 * @returns {string[]}
 */
export function landedAllowances({ plans, allowanceRows, savedBy, attempted }) {
    return plans.filter(p => {
        const a = p.allowance;
        if (!a || !attempted?.has(p.name)) return false;
        const row = (allowanceRows || []).find(r => r?.memberName === p.name && r?.year === a.year);
        return !!row && row.allowance === a.next && row.fileDigest === a.fileDigest && row.setBy === savedBy && row.source === 'leave_sheet';
    }).map(p => p.name);
}

/** The kinds of write that create a record, which an Undo may take back — or, over an absence, put the
 *  absence back under; a 'swap' rewrites one. */
const ADDING = ['add', 'add-swapped', 'add-over-absence', 'add-over-shift'];

/**
 * The writes of `plans` that a read made after the Save shows landed as written, by person: the
 * record at the write's fixed id is annual leave for that person and day, written by `savedBy` as
 * Admin's leave card writes it, with the write's own swap answer, and still carries the Save's
 * `uploadId` (header). It is what the receipt counts once the server has been read, because a Save
 * whose answer was lost on the way back may have landed whole, and "Nothing was saved" would then be
 * untrue (14 Nov 2026). `kinds` narrows it to the writes that create a record (`logLists`); `exclude`
 * takes out the days the Save was refused on, whatever the read finds there (header).
 *
 * A REMOVAL LANDED ONLY IF IT WAS SENT (30 Nov 2026). A removal writes no record to carry the Save's mark,
 * so it is known only by its rows being gone — and a part never sent (after a refusal stopped its person,
 * or a stop ended the Save) has rows that can be gone too: deleted in Admin meanwhile, by a manager who
 * cancelled the leave. Logged as the Save's, its Undo would put the cancelled leave back. So a removal counts
 * only on a day in `attempted`, the days the Save sent or tried (al-leave-save.js → `attempted`); with no
 * `attempted`, none does — the side to be wrong on, since a day left out of the log stays removed, as the sheet says.
 *
 * NOR, IN A REFUSED PART, ONE THE READ CANNOT TELL WAS THE SAVE'S (review, 30 Nov 2026). The part is in `attempted`
 * whole, `exclude` only the days its refusal named, so an unnamed removal whose leave a manager cancelled before
 * the read was logged, and its Undo put the leave back. A part commits whole (one transaction) and a removal
 * leaves nothing to mark, so the evidence is a record of the SAME part (`saveParts`) still carrying this Save's
 * `uploadId`: the part committed on an attempt whose answer was lost. Without one the removal is left out — it
 * stays removed, only the Undo loses it: the header's trade-off for the days a re-run's refusal names.
 * @param {{ plans: PersonPlan[], recordsByName: Map<string, any[]>, savedBy: string, uploadId: string,
 *           kinds?: string[], exclude?: Map<string, string[]>, attempted?: Map<string, string[]> }} a  `uploadId`: with none, nothing landed
 * @returns {Map<string, string[]>}
 */
export function landedWrites({ plans, recordsByName, savedBy, uploadId, kinds, exclude, attempted }) {
    /** @type {Map<string, string[]>} */ const out = new Map();
    for (const plan of plans) {
        const byId = new Map((recordsByName.get(plan.name) ?? []).map(r => [r.id, r]));
        const refused = new Set(exclude?.get(plan.name) ?? []);
        const sent = new Set(attempted?.get(plan.name) ?? []);
        // The refused part, and whether a record of it shows it committed all the same (above).
        const refusedPart = refused.size ? saveParts(plan.writes).find(part => part.some(w => refused.has(w.date))) ?? [] : [];
        const partLanded = refusedPart.some(w => markedBy(byId.get(w.fixedId), uploadId));
        const unproven = new Set(partLanded ? [] : refusedPart.map(w => w.date));
        const dates = plan.writes.filter(w => (!kinds || kinds.includes(w.kind)) && !refused.has(w.date)
            && (w.kind === 'remove' ? sent.has(w.date) && !unproven.has(w.date) && w.replaces.every(r => !byId.has(r.id))
                : landedAs(w, byId.get(w.fixedId), plan.name, savedBy, uploadId)))
            .map(w => w.date);
        if (dates.length) out.set(plan.name, dates);
    }
    return out;
}

/** @param {PlannedWrite} w @param {any} r the record read at its fixed id @param {string} name @param {string} savedBy @param {string} uploadId */
const landedAs = (w, r, name, savedBy, uploadId) => markedBy(r, uploadId) && r.type === LEAVE && r.memberName === name
    && r.date === w.date && r.changedBy === savedBy && (r.source ?? '') === 'manual'
    && (r.replacedType ?? null) === (w.fields?.replacedType ?? null);

/**
 * Does `r` still carry the mark of the Save whose id is `id` (header)? Never with no id to look for:
 * a record without a mark must not pass for the mark of a Save that had none.
 * @param {any} r @param {unknown} id @returns {boolean}
 */
const markedBy = (r, id) => typeof id === 'string' && id !== '' && !!r && r.uploadId === id;

/**
 * The upload log's fields, all but the server's `savedAt`. Null when there is nothing in line to
 * record, or more than a log may hold — the rules would refuse it, and the receipt says so instead.
 * `removed`, `fromAbsence`, `removedReplaced`, `fromShift` and `allowances` go on every log, `[]` when there are none.
 * @param {{ file: any, inLine: string[], added: string[], removed?: string[], fromAbsence?: string[], removedReplaced?: string[],
 *           fromShift?: string[], allowances?: string[], savedBy: string, appVersion: string }} a
 * @returns {Omit<UploadLog, 'savedAt'>|null}
 */
export function logFields({ file, inLine, added, removed = [], fromAbsence = [], removedReplaced = [], fromShift = [], allowances = [],
    savedBy, appVersion }) {
    if (!inLine.length || inLine.length > LOG_MAX_DAYS || removed.length > LOG_MAX_DAYS || allowances.length > LOG_MAX_ALLOWANCES) return null;
    const saved = file?.source?.clerksLastSaved;
    if (typeof saved !== 'string') return null;
    return { year: file.year, fileDigest: file.digest, workbookSha256: file.source.sha256, clerksLastSaved: saved,
        lastSavedByClerk: typeof file.source.lastSavedByClerk === 'boolean' ? file.source.lastSavedByClerk : null,
        savedBy, appVersion, inLine, added, writesMarked: true, removed, fromAbsence, removedReplaced, fromShift, allowances };
}

/**
 * What an Undo of `log` may take back (header): each day the Save ADDED whose record is still
 * the Save's own — at the fixed id, annual leave, written by the log's author, and still carrying the
 * log's id (header). A day rewritten since, by anybody, has lost the mark and is kept; a day already
 * gone is neither. So a log written before the mark (no `writesMarked`) takes NOTHING back: its
 * records carry no id, so none is still its own, and every day it added that is still there is kept
 * (header: its Undo is not offered either — this is the second lock behind that one). A rewrite of a
 * stored day ('swap') is never undone: the rules stamp every write afresh, so a "restored" record
 * would be a new one claiming to be the old.
 *
 * AND IT PUTS BACK WHAT THE SAVE REMOVED (owner, 29 Nov 2026), each day that nobody has written since
 * (below): a day anybody has written since — leave booked again, a shift — is theirs, and kept.
 * A removed day comes back as leave, as Admin's leave card writes it. The Save only ever removed leave
 * with no `leaveYear` other than the sheet's own year (al-leave-compare.js → "App-only leave"). That one
 * is a next-January day charged to the sheet's year, so it comes back charged there too: restored on its
 * own year, the Undo would move a day of allowance into the next. What is lost is who wrote it and when,
 * and its note.
 *
 * LEAVE RECORDED OVER A SWAPPED OR CHANGED DAY COMES BACK WITH WHAT IT REPLACED (owner, 29 Nov 2026). A
 * day the log lists in `removedReplaced` ("Name|YYYY-MM-DD|<type>") is restored carrying that
 * `replacedType`, so a day put back over a swap still costs a day; every other removed day comes back
 * plain, as before. An entry that does not parse, or names a day not in `removed`, is IGNORED: its day,
 * if it was removed, comes back as plain leave, exactly as from a log written before the list. So the
 * list can only say what a removed day replaced; it can never put back a day the Save did not remove.
 *
 * "WRITTEN SINCE" MEANS SINCE THE SAVE. The Save removed only the day's leave, so an older record under
 * it — a roster-upload shift, say — can surface once the leave goes. That record was there before the
 * Save, and nobody wrote it since: it must not keep the day from coming back. So a record blocks the
 * restore only when it was stamped after the log's `savedAt`, or when its stamp cannot be read (a record
 * still being written): the safe side. The restore itself is checked as before, so one sitting at the
 * fixed id still refuses it.
 *
 * A RESTORE CARRIES THE LOG'S OWN MARK (`uploadId`, al-leave-save.js), so an Undo cut short after it put
 * days back and before it marked the log is finished by pressing it again: a removed day whose record at
 * the fixed id is that plain leave, still carrying the mark, with nothing written beside it since, is
 * ALREADY back (`already`). Nothing is written for it, and it counts as put back. Unmarked, it read as
 * "changed since", the second press kept it, and an Undo of a Save that only removed could never finish.
 *
 * LEAVE WRITTEN OVER AN ABSENCE GOES BACK TO THE ABSENCE (owner, 29 Nov 2026). An added day the log lists
 * in `fromAbsence`, whose record is still the Save's own, is REWRITTEN at its fixed id as an absence, as
 * Admin's absence card writes one (admin-overrides.js → `recordRangeOverrides`): manual, by whoever
 * undoes it, no note, no `leaveYear`, and NO mark — the rules take `uploadId` on annual leave alone. Its
 * `replacedType` is the leave's, which `nextReplacedType` carried through the absence, so a swapped shift
 * underneath survives the round trip; the leave's 'sick' is the absence itself, and goes. Deleted instead,
 * the day would read as the pattern, and the absence would be lost. What is lost is who first recorded the
 * absence, when, and its note. A log with no `fromAbsence` (a Save before them) takes every day back as
 * before. Since the absence carries no mark, a press after one cut short knows its own rewrite by SHAPE
 * (`alreadyAbsent`): a manual absence at the fixed id written since the Save by whoever presses now, with
 * nothing else written on the day since. Somebody else's absence there is kept, as a change since.
 *
 * LEAVE WRITTEN OVER A SHIFT GOES BACK TO THE SHIFT (owner, 29 Nov 2026), the same way. An added day the
 * log lists in `fromShift` ("Name|YYYY-MM-DD|HH:MM-HH:MM"), whose record is still the Save's own, is
 * REWRITTEN at its fixed id as that shift: manual, by whoever undoes it, no note, no `replacedType`, no
 * `leaveYear`, and NO mark. A SHIFT THE ROSTER UPLOAD WROTE COMES BACK AS A MANUAL ONE: the Save deleted the
 * upload's record, and an Undo writes at the fixed id as Admin does, so the day now outranks the next
 * upload of its week. What is lost is who first recorded the shift, when, and its note. An entry that does
 * not parse, or whose value is not a timed shift, is as no entry: that day is deleted, as before. A press
 * after one cut short knows its own rewrite by shape (`alreadyShift`), as for an absence.
 * @param {{ log: UploadLog, recordsByName: Map<string, any[]>, undoneBy?: string }} a
 * @returns {{ remove: any[], kept: string[], gone: string[], restore: PlannedWrite[], already: string[],
 *             reabsence: PlannedWrite[], alreadyAbsent: string[], reshift: PlannedWrite[], alreadyShift: string[] }}
 *   `remove`: the rows to delete, as read; `restore`: the removed days to write back; `already`: the removed
 *   days an earlier press of this Undo put back; `reabsence`: the added days to rewrite as the absence they
 *   replaced; `alreadyAbsent`: those an earlier press rewrote; `reshift` and `alreadyShift`: the same for a shift
 */
export function planUndo({ log, recordsByName, undoneBy = '' }) {
    /** @type {any[]} */ const remove = [];
    /** @type {string[]} */ const kept = [];
    /** @type {string[]} */ const gone = [];
    /** @type {PlannedWrite[]} */ const restore = [];
    /** @type {string[]} */ const already = [];
    /** @type {PlannedWrite[]} */ const reabsence = [];
    /** @type {string[]} */ const alreadyAbsent = [];
    /** @type {PlannedWrite[]} */ const reshift = [];
    /** @type {string[]} */ const alreadyShift = [];
    const fromAbsence = new Set(Array.isArray(log.fromAbsence) ? log.fromAbsence : []);
    // Each added day's shift (above): only an entry that parses with a timed value; anything else is no entry.
    /** @type {Map<string, string>} */ const shiftOf = new Map();
    for (const entry of Array.isArray(log.fromShift) ? log.fromShift : []) {
        // Bounded as firestore.rules bounds a shift's value (`TIMED_SHIFT`): an entry the rules would refuse to
        // write back is as no entry, so its day is deleted, as before, rather than sent to a refusal.
        const m = /^(.+\|\d{4}-\d{2}-\d{2})\|(.+)$/.exec(typeof entry === 'string' ? entry : '');
        if (m && TIMED_SHIFT.test(m[2])) shiftOf.set(m[1], m[2]);
    }
    // What each removed day's leave replaced (above): only an entry that parses. One naming a day not in
    // `removed` is never read — the restore below asks this only of `removed`'s own
    // keys — so it can never put back a day the Save did not remove (mutation check, 29 Nov 2026: a
    // filter on `removed` here decided nothing, and went).
    /** @type {Map<string, string>} */ const replacedOf = new Map();
    for (const entry of Array.isArray(log.removedReplaced) ? log.removedReplaced : []) {
        const m = /^(.+\|\d{4}-\d{2}-\d{2})\|([a-z_]+)$/.exec(typeof entry === 'string' ? entry : '');
        if (m) replacedOf.set(m[1], m[2]);
    }
    const savedAt = tsToMillis(log.savedAt);
    /** Stamped after the Save, or with no stamp to tell (above). @param {any} r */
    const writtenSince = r => !(tsToMillis(r?.createdAt) > 0) || !(savedAt > 0) || tsToMillis(r.createdAt) > savedAt;
    for (const key of log.removed ?? []) {
        const day = parseDayKey(key);
        if (!day || !writableDate(day.date)) continue;
        const fixedId = manualOverrideId(day.name, day.date);
        const onDay = (recordsByName.get(day.name) ?? []).filter(x => x?.date === day.date && x?.memberName === day.name);
        // This Undo's own restore, from a press cut short (above): plain manual leave carrying the log's mark.
        const back = onDay.find(r => r.id === fixedId && r.type === LEAVE && (r.source ?? '') === 'manual' && markedBy(r, log.id));
        if (back && onDay.every(r => r === back || !writtenSince(r))) { already.push(key); continue; }
        if (onDay.some(writtenSince)) { kept.push(key); continue; }
        restore.push({ kind: 'add', date: day.date, fixedId, shown: null, replaces: [],
            fields: { memberName: day.name, date: day.date, type: LEAVE, value: 'AL', note: '', source: 'manual',
                changedBy: undoneBy, replacedType: replacedOf.get(key) ?? null, leaveYear: isValidLeaveYear(day.date, log.year) ? log.year : null } });
    }
    for (const key of log.added ?? []) {
        const day = parseDayKey(key);
        if (!day) continue;
        const fixedId = manualOverrideId(day.name, day.date);
        const onDay = (recordsByName.get(day.name) ?? []).filter(x => x?.date === day.date && x?.memberName === day.name);
        const r = onDay.find(x => x?.id === fixedId);
        if (!r) { gone.push(key); continue; }
        const own = r.type === LEAVE && r.memberName === day.name && r.date === day.date && (r.source ?? '') === 'manual'
            && r.changedBy === log.savedBy && markedBy(r, log.id);
        if (own && fromAbsence.has(key)) {
            // The absence the Save's leave replaced, put back at the fixed id (above). `shown` is the leave
            // row, which the checked commit requires to be there still, unchanged.
            reabsence.push({ kind: 'reabsence', date: day.date, fixedId, shown: r, replaces: [],
                fields: { memberName: day.name, date: day.date, type: ABSENCE, value: 'SICK', note: '', source: 'manual',
                    changedBy: undoneBy, replacedType: r.replacedType && r.replacedType !== ABSENCE ? r.replacedType : null, leaveYear: null } });
        } else if (own && shiftOf.has(key)) {
            // The shift the Save's leave replaced, put back at the fixed id (above), checked against the leave row.
            reshift.push({ kind: 'reshift', date: day.date, fixedId, shown: r, replaces: [],
                fields: { memberName: day.name, date: day.date, type: SHIFT, value: /** @type {string} */ (shiftOf.get(key)), note: '',
                    source: 'manual', changedBy: undoneBy, replacedType: null, leaveYear: null } });
        } else if (own) remove.push(r);
        else if (shiftOf.has(key) && r.type === SHIFT && r.value === shiftOf.get(key) && (r.source ?? '') === 'manual' && r.changedBy === undoneBy
            && savedAt > 0 && tsToMillis(r.createdAt) > savedAt && onDay.every(x => x === r || !writtenSince(x))) alreadyShift.push(key);
        else if (fromAbsence.has(key) && r.type === ABSENCE && (r.source ?? '') === 'manual' && r.changedBy === undoneBy
            && savedAt > 0 && tsToMillis(r.createdAt) > savedAt && onDay.every(x => x === r || !writtenSince(x))) alreadyAbsent.push(key);
        else kept.push(key);
    }
    return { remove, kept, gone, restore, already, reabsence, alreadyAbsent, reshift, alreadyShift };
}
