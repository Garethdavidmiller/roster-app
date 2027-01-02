// @ts-check
/**
 * operations-al-save.js — the Annual Leave sheet's Save on Operations: the rest-day answers, a confirmation per
 * person, the "after" figures, the Save button, the receipt and the Undo (docs/DECISIONS.md → The annual leave
 * uploader). The card (operations-al-sheet.js) draws the check and hands each person here; WHAT a Save writes is
 * al-leave-plan.js's, and sending it al-leave-save.js's.
 *
 * ── NOTHING IS SAVED FOR A PERSON NOBODY CONFIRMED ──
 * Each person is confirmed on their own row, never by one "accept all" (a defence against cancelled leave coming
 * back; al-leave-plan.js header). Beside the box are the figures AFTER the Save, from the same comparison over the
 * records it would leave (`recordsAfter`), and whatever would still differ. A rest day is asked about in Admin's own
 * words and never defaulted; unanswered, it is not saved. A file the plan refuses is drawn as a check only.
 *
 * ── THE ANSWERS ARE THE ADMIN'S, AND OUTLIVE ANY NEW CHECK ──
 * They are kept for the visit (`_memory`). Every check draws a new review, which takes the answers for the days IT
 * still asks the SAME question of (`carryAnswers`, al-leave-plan.js): each answer is kept with its kind of question —
 * and, for a shift, the shift's value — so "Yes, leave" said of an absence never carries to a shift recorded since. A
 * check that cannot read changes nothing, so the answers wait for the next one. A TICK goes across only to a review
 * whose box would say exactly the same (`boxSays`), because a tick is a decision about what the box said: so a person
 * a colleague's change stopped is looked at again, and one the Save never reached keeps their tick. Clear asks, and
 * forgets them; so does leaving the page.
 *
 * ONLY WHAT A SAVE WOULD WRITE IS UNSAVED: a tick, or an answer that writes ("Use a leave day", "Yes, leave", "Yes,
 * remove it"). The others write nothing, so they must not make every way off the page ask about "unsaved changes" no
 * Save could make. The Save names those days instead, and so does the person's panel when those answers leave nothing
 * to confirm (`answeredNoWords`).
 *
 * Three more questions are asked like a rest day — the same radiogroup, never defaulted, and unanswered it writes
 * nothing (owner decisions): SHEET LEAVE OVER AN ABSENCE, "was it leave?" (`isAbsenceQuestion`); sheet leave over a
 * timed shift, the same (`isShiftQuestion`); and leave only the app holds, recorded over a swapped or changed day,
 * "remove this leave?" (`isReplacedQuestion`).
 *
 * ── A SAVE THAT SENT NOTHING CHANGES NOTHING ──
 * Offline from the start, a store that could not load, a write refused before it began: nothing is checked again and
 * the review stays (offline, a check would only be refused, and take the review off the screen). An Undo is the same:
 * its review and its button stay, never "stopped part way" pointing at a button that has gone.
 *
 * ── A SAVE THAT COULD NOT BE RECORDED IS FINISHED BY THE NEXT CHECK ──
 * The upload log is written from a read AFTER the Save (al-leave-save.js). When that read or the log fails, the plans
 * are held in memory (`_pending`, oldest first) and the next check of the same file writes the log from its own read
 * (`finishPendingLog`), so the Undo, and the protection against leave cancelled since, survive a moment's lost
 * signal. The records carry the Save's id, so the late log calls added only what is still the Save's own. A closed
 * page loses it; the next Save's log still names every day in line. A Save of which nothing landed is recorded by
 * nobody: its empty log would become the newest and take the earlier Save's Undo off the screen. One where only swaps
 * landed IS recorded, and the Undo on offer passes over it (`judgeUploads`'s `undoable`).
 *
 * ── AN ALLOWANCE RIDES WITH ITS PERSON (owner decision) ──
 * Where a person's allowance differs from the sheet's on the contract figure (al-leave-compare.js → `allowanceSet`),
 * setting it is part of their confirmation, never a box of its own: the box counts it, the figures after are drawn as
 * if it were set (`withStoredAllowance`), and the Save button, receipt, log and Undo each say it. A person whose only
 * difference is the allowance has a box for it alone.
 *
 * ── WHICH YEAR PAYS FOR A JANUARY DAY (owner) ──
 * The January days a person's Save would add sit in one fold above their box, a tick each for "last year pays for
 * this" (al-leave-plan.js → `januaryDays`). It is open where the sheet itself points at last year — days carried
 * forward, or a day named on a closed slot — and closed otherwise, because most January leave is this year's. A
 * choice is kept across checks, and is unsaved while it differs from the sheet's. One last year can no longer pay for
 * is dropped (`withinLastYear`): the fold shows it unticked, and says what is left.
 *
 * ── NOTHING IS KEPT ──
 * The answers name colleagues against their leave, so they live in this module's memory alone, never in storage, and
 * the page asks before it is left while any are unsaved (`alSheetUnsaved`, operations-al-sheet.js).
 */
import { planPerson, saveTotals, recordsAfter, saveRefusal, parseDayKey, isAbsenceQuestion, isShiftQuestion,
    isReplacedQuestion, questionKinds, carryAnswers, januaryDays, withinLastYear, ANSWERS_BY_KIND, WRITING_ANSWERS } from './al-leave-plan.js';
import { judgeUploads, logLists, logFields, landedWrites, changedDays, logCounts, landedAllowances, saveStart } from './al-leave-log.js';
import { readAllowanceRows } from './al-allowance-read.js';
import { withStoredAllowance } from './al-allowance-figures.js';
import { saveLeavePlans, readMemberRecords, newUploadLogId, writeUploadLog, pruneUploadLogs, undoUpload, preloadSaveStore,
    STORE_UNLOADED, CACHED_READ, LOG_UNREAD } from './al-leave-save.js';
import { comparePerson } from './al-leave-compare.js';
import { chipsFor, CARD_WORDS, SAVE_WORDS, questionWords, confirmWords, afterWords, stillDiffersWords, unansweredWords,
    saveButtonWords, savingWords, refusalWords, saveReceipt, lastSaveWords, undoConfirmWords, undoneWords,
    absenceQuestionWords, replacedQuestionWords, shiftQuestionWords, answeredNoWords, januaryWords, dayLabel } from './al-leave-words.js';
import { APP_VERSION } from './app-version.js';
import { teamMembers } from './roster-data.js';
import { LEAVE_FILE_MAX_AGE_DAYS } from './al-leave-file.js';
import { tsToMillis } from './override-utils.js';
import { confirmDialog } from './overlay.js';
import { unconfirmedWriteLine } from './claim-retry.js';

/**
 * What the card lends the review: its status line, the way to it (`toLine`: the Save button is below forty people), a lock
 * on every control while a Save or Undo runs, a fresh check of the file on screen (given the records already read again,
 * when there are), and London's day now.
 * @typedef {{ say: (lines: string[], tone: 'ok'|'warn'|'note'|'err'|'working') => void,
 *             toLine: () => void,
 *             lock: (on: boolean) => void,
 *             recheck: (o: { receipt: string[], tone: 'ok'|'warn'|'note'|'err', records?: Map<string, any[]>|null }) => Promise<void>,
 *             today: () => string }} CardHooks
 * @typedef {{ digest: string, id: string, plans: any[], me: string, exclude: Map<string, string[]>, attempted: Map<string, string[]>,
 *             unconfirmed: Map<string, string[]>, startedAt: Date }} PendingLog
 *   `attempted`: the days the Save sent or tried — only a removal among them can be logged (al-leave-log.js →
 *   `landedWrites`); a person whose allowance it tried is in it too, with no days (`landedAllowances`)
 * @typedef {import('./al-leave-plan.js').PersonPlan} PersonPlan
 * @typedef {{ file: import('./al-leave-file.js').LeaveFile, people: Map<string, any>, todayStr: string, me: string|null, hooks: CardHooks,
 *             logs: any[], judged: ReturnType<typeof judgeUploads>|null, refusal: null|'no-name'|'logs'|'old-year'|'age-unknown'|'too-old'|'older-copy',
 *             plans: () => PersonPlan[] }} ReviewCtx
 *   What one review's Save, record and Undo work from; `plans` gives the confirmed people's as they stand
 */

let _working = false;
/** Saves not yet recorded, oldest first (header). @type {PendingLog[]} */
let _pending = [];
/**
 * `years`: each January day whose year the admin changed from the sheet's.
 * @returns {{ answers: Map<string, Map<string, string>>, kinds: Map<string, Map<string, string>>,
 *             ticks: Map<string, string>, years: Map<string, Map<string, number>> }}
 */
const emptyMemory = () => ({ answers: new Map(), kinds: new Map(), ticks: new Map(), years: new Map() });
/** The visit's answers, the kind of question each was given for, and each tick with what its box said (header). */
let _memory = emptyMemory();
let _seq = 0;
let _lastStart = 0;   // when this page's last Save began (`saveStart`)

export const alSaveWorking = () => _working;
/** Sheet states with nothing left to add, so none of their January days is chosen here (`januaryFold`). */
const JANUARY_SETTLED = Object.freeze(['match', 'carried', 'other-year', 'sunday']);
/**
 * An answer that writes, and is still valid for the question it was given for.
 * @param {string} name @param {string} date @param {string} v
 */
const writesStill = (name, date, v) => WRITING_ANSWERS.includes(v)
    && ((/** @type {Record<string, readonly string[]>} */ (ANSWERS_BY_KIND))[(_memory.kinds.get(name)?.get(date) ?? '').split('|')[0]] ?? []).includes(v);
/** True while a Save or an Undo runs, or a tick or a still-valid answer that writes is unsaved (header). */
export const alSaveUnsaved = () => _working || _memory.ticks.size > 0 || [..._memory.years.values()].some(m => m.size > 0)
    || [..._memory.answers].some(([name, m]) => [...m].some(([date, v]) => writesStill(name, date, v)));
/** Clear, answered. Taking an answer off the screen alone forgets nothing (header). */
export function forgetReview() { _memory = emptyMemory(); }

/**
 * The one element builder the card and its Save share. Text goes in through `textContent` only: every name and date
 * is the file's.
 * @param {string} tag @param {string} [cls] @param {string} [text]
 */
export function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (tag === 'ul') n.setAttribute('role', 'list');   // drawn with no bullets, and an iPhone reads it as a list only by its role
    if (text !== undefined) n.textContent = text;
    return n;
}

/**
 * Log every Save of this file that could not be recorded, from this check's fresh read (header). Null when nothing
 * was recorded; otherwise the line to add to the status.
 * @param {{ file: import('./al-leave-file.js').LeaveFile, comparison: ReturnType<typeof import('./al-leave-compare.js').compareLeaveFile>, records: Map<string, any[]>, allowanceRows?: any[] }}
 *   a
 * @returns {Promise<string|null>}
 */
export async function finishPendingLog({ file, comparison, records, allowanceRows = [] }) {
    let recorded = false;
    for (const p of _pending.filter(x => x.digest === file.digest)) {
        const drop = () => { _pending = _pending.filter(x => x !== p); };
        const mine = { plans: p.plans, recordsByName: records, savedBy: p.me, uploadId: p.id, exclude: p.exclude, attempted: p.attempted, unconfirmed: p.unconfirmed, allowanceRows };
        if (!landedWrites(mine).size && !landedAllowances(mine).length) { drop(); continue; }
        const lists = logLists({ after: comparison.people, ...mine });
        const fields = logFields({ file, ...lists, savedBy: p.me, appVersion: APP_VERSION, startedAt: p.startedAt });
        if (!fields) { drop(); continue; }
        try {
            await writeUploadLog(p.id, fields);
            drop();
            if (changedDays(lists)) recorded = true;
        } catch (err) {
            console.error('[AL sheet] an earlier Save is still not recorded:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? 'unknown');
        }
    }
    return recorded ? SAVE_WORDS.nowRecorded : null;
}

/**
 * One person compared with the sheet over `records`: those a Save would leave, or those read back after it.
 * @param {Pick<ReviewCtx, 'file'|'todayStr'>} ctx @param {string} name @param {any[]} records
 */
function compareOver({ file, todayStr }, name, records) {
    return comparePerson({ person: /** @type {import('./al-leave-file.js').LeavePerson} */ (file.people.find(p => p.name === name)), days: file.days.filter(d => d.name === name),
        member: teamMembers.find(m => m.name === name), records, year: file.year, todayStr,
        firstDate: file.source.firstDate, lastDate: file.source.lastDate, clerksLastSaved: file.source.clerksLastSaved });
}

/**
 * The review of one check: it draws and remembers; the Save, its record and the Undo are module functions given its
 * context (`ReviewCtx`).
 * @param {{ file: import('./al-leave-file.js').LeaveFile, comparison: ReturnType<typeof import('./al-leave-compare.js').compareLeaveFile>, records: Map<string, any[]>, logs: any[]|null, todayStr: string,
 *           me: string|null, hooks: CardHooks }} a  `logs` null: they could not be read
 */
export function createReview({ file, comparison, records, logs, todayStr, me, hooks }) {
    const judged = logs ? judgeUploads({ logs, file }) : null;
    /** @type {null|'no-name'|'logs'|'old-year'|'age-unknown'|'too-old'|'older-copy'} */
    const refusal = !me ? 'no-name' : !judged ? 'logs' : saveRefusal({ file, todayStr, judged });
    const protectedKeys = judged?.protectedKeys ?? new Set();
    const people = new Map(comparison.people.map((/** @type {any} */ p) => [p.name, p]));
    /** @param {string} name */
    const daysOf = name => file.days.filter((/** @type {import('./al-leave-file.js').LeaveDay} */ d) => d.name === name);
    /** @type {Map<string, Map<string, string>>} */ const answers = new Map();
    /** The kind of question each answer was given for (`questionKinds`). @type {Map<string, Map<string, string>>} */ const kinds = new Map();
    /** @type {Map<string, Map<string, number>>} */ const years = new Map();
    /** @type {Set<string>} */ const confirmed = new Set();
    /** Redrawn in place, so focus and the open folds stay where they are. @type {Map<string, () => void>} */
    const redraw = new Map();
    /** @type {(() => void)|null} */ let redrawBar = null;
    const seq = ++_seq;

    // EACH PERSON IS PLANNED ONCE PER ANSWER, NOT ONCE PER ROW: a plan depends only on this check and their answers,
    // and unkept, every drawn day would plan every person again.
    /** @type {Map<string, PersonPlan>} */ const planned = new Map();
    /** @param {string} name */
    const whose = name => ({ member: teamMembers.find(m => m.name === name), records: records.get(name) ?? [], year: file.year, todayStr });
    /** One person's part, as it stands or as if confirmed. @param {string} name @param {boolean} asConfirmed @returns {PersonPlan} */
    const planOf = (name, asConfirmed) => {
        const key = `${asConfirmed}|${name}`;
        const kept = planned.get(key);
        if (kept) return kept;
        const plan = withinLastYear({ ...whose(name), plan: planPerson({ person: people.get(name), records: records.get(name) ?? [],
            answers: answers.get(name) ?? new Map(), confirmed: asConfirmed, protectedKeys,
            // The admin's choice on a January day comes first (header). Otherwise the sheet charges every day it
            // lists to its own year; the planner keeps that only for a next-January day (leave-year.js).
            leaveYears: new Map(daysOf(name).map((/** @type {import('./al-leave-file.js').LeaveDay} */ d) => [d.date, years.get(name)?.get(d.date) ?? d.leaveYear ?? file.year])), changedBy: me ?? '',
            fileDigest: file.digest }) });
        planned.set(key, plan);
        return plan;
    };
    /** @param {string} name */
    const replan = name => { planned.delete(`true|${name}`); planned.delete(`false|${name}`); };
    /** @param {string} name */
    const januaryOf = name => januaryDays({ ...whose(name), plan: planOf(name, true) });
    /**
     * Keep the year chosen for a January day, or forget it where it is the sheet's own again.
     * @param {string} name @param {string} date @param {number} year
     */
    const chooseYear = (name, date, year) => {
        const mine = new Map(years.get(name) ?? []);
        if (year === (daysOf(name).find(d => d.date === date)?.leaveYear ?? file.year)) mine.delete(date); else mine.set(date, year);
        years.set(name, mine);
        replan(name);
    };
    /** @param {string} name @param {string} date @param {string} value @param {string} kind */
    const answer = (name, date, value, kind) => {
        answers.set(name, new Map([...(answers.get(name) ?? []), [date, value]]));
        kinds.set(name, new Map([...(kinds.get(name) ?? []), [date, kind]]));
        replan(name);
    };
    /** Of a person's rest days: whose question still stands in a plan, and which it adds as leave.
     *  @param {{ days: Array<{ state: string, date: string }> }} p @param {{ unanswered: string[], writes: Array<{ date: string }> }} plan */
    const restDays = (p, plan) => {
        const rest = p.days.filter(d => d.state === 'rest-day'), added = new Set(plan.writes.map(w => w.date));
        return { toAsk: rest.filter(d => plan.unanswered.includes(d.date)).length, toAdd: rest.filter(d => added.has(d.date)).length };
    };
    /**
     * What a person's box says as it stands: its words, the figures after, what would still differ, and the writes.
     * Null when nothing is for the Save.
     * @param {string} name
     */
    const boxOf = name => {
        const would = planOf(name, true);
        if (!would.writes.length && !would.allowance) return null;
        const swap = would.writes.filter(w => w.kind === 'swap').length;
        const remove = would.writes.filter(w => w.kind === 'remove').length;
        const overAbsence = would.writes.filter(w => w.kind === 'add-over-absence').length;
        const overShift = would.writes.filter(w => w.kind === 'add-over-shift').length;
        const overSwap = would.removingReplaced.length;
        const after = () => compareOver({ file, todayStr }, name, recordsAfter(records.get(name) ?? [], would));
        const january = would.writes.filter(w => w.fields?.leaveYear === file.year - 1).length;
        const a = would.allowance ? withStoredAllowance(name, would.allowance.year, would.allowance.next, after) : after();
        const left = a.needsALook ? chipsFor(a.counts, a.allowanceDiffers, restDays(a, would)) : [];
        return { would, words: confirmWords({ name, add: would.writes.length - swap - remove, swap, remove, overAbsence, overShift, overSwap,
            allowance: would.allowance, fromLast: january ? { days: january, year: file.year - 1 } : null }), after: afterWords(a), still: left.length ? stillDiffersWords(left) : '' };
    };
    /**
     * What a tick was given for: change any of it and the tick goes. What last year has LEFT is part of it, or a day kept on
     * last year's allowance would still be saved after somebody else had used that allowance up.
     * @param {string} name @param {ReturnType<typeof boxOf>} box
     */
    const boxSays = (name, box) => (box ? JSON.stringify([box.words, box.after, box.still, januaryOf(name)?.left ?? null,
        box.would.writes.map(w => [w.kind, w.date, w.fixedId, w.replaces.map(r => r.id), w.fields?.leaveYear ?? null]), box.would.allowance]) : null);

    for (const [name, was] of _memory.answers) {
        if (!people.has(name)) continue;
        const kept = carryAnswers({ kinds: questionKinds(people.get(name), protectedKeys), was, wasKinds: _memory.kinds.get(name) });
        if (kept.answers.size) { answers.set(name, kept.answers); kinds.set(name, kept.kinds); }
    }
    for (const [name, was] of _memory.years) {
        if (!people.has(name)) continue;
        const still = new Set(januaryOf(name)?.dates ?? []);
        for (const [date, y] of was) if (still.has(date)) chooseYear(name, date, y);
        const paid = new Set(januaryOf(name)?.moved);
        for (const [date, y] of years.get(name) ?? []) if (y !== file.year && !paid.has(date)) chooseYear(name, date, file.year);
    }
    // A check that cannot be saved shows no box, so it keeps the ticks as they were: an unreadable record of earlier
    // Saves is a moment's lost signal, not a decision.
    /** @type {Map<string, string>} */ const ticks = refusal ? new Map(_memory.ticks) : new Map();
    if (!refusal) {
        for (const [name, said] of _memory.ticks) {
            const now = people.has(name) ? boxSays(name, boxOf(name)) : null;
            if (now !== null && now === said) { confirmed.add(name); ticks.set(name, said); }
        }
    }
    _memory = { answers, kinds, ticks, years };
    const plans = () => [...confirmed].map(n => planOf(n, true)).filter(p => p.writes.length || p.allowance);
    /** @type {ReviewCtx} */
    const ctx = { file, people, todayStr, me, hooks, logs: logs ?? [], judged, refusal, plans };

    /**
     * One day's question under its row; every answer redraws the person's box and the Save button.
     * @param {import('./al-leave-compare.js').PersonComparison} p
     * @param {string} date
     * @param {string} question
     * @param {string[][]} choices
     * @param {HTMLElement} li
     */
    const ask = (p, date, question, choices, li) => {
        const group = el('div', 'al-sheet-answer');
        group.setAttribute('role', 'radiogroup');
        group.setAttribute('aria-label', question);
        const name = `alSheetQ${seq}-${[...people.keys()].indexOf(p.name)}-${date}`;
        for (const [value, words] of choices) {
            const label = el('label');
            const radio = /** @type {HTMLInputElement} */ (el('input'));
            radio.type = 'radio'; radio.name = name; radio.value = value;
            radio.checked = answers.get(p.name)?.get(date) === value;
            radio.addEventListener('change', () => {
                if (!radio.checked) return;
                answer(p.name, date, value, questionKinds(p, protectedKeys).get(date) ?? '');
                redraw.get(p.name)?.(); redrawBar?.();
            });
            label.append(radio, document.createTextNode(words));
            group.append(label);
        }
        li.append(group);
    };

    /**
     * A person's January days (header). A box is made once per date, so a tick keeps its focus as the rest changes.
     * @param {import('./al-leave-compare.js').PersonComparison} p
     */
    const januaryFold = p => {
        if (!p.days.some(d => d.kind === 'leave' && d.date.startsWith(`${file.year}-01-`) && !JANUARY_SETTLED.includes(d.state))) return null;
        const fold = /** @type {HTMLDetailsElement} */ (el('details', 'al-sheet-more al-sheet-january fold'));
        const head = el('summary'), how = el('p', 'al-sheet-note'), group = el('div', 'al-sheet-answer al-sheet-january-days'), left = el('p', 'al-sheet-note');
        group.setAttribute('role', 'group');
        fold.append(head, how, group, left);
        fold.open = (p.sheet?.carriedForward ?? 0) > 0 || p.days.some(d => d.kind === 'leave' && d.sheetYear === file.year - 1) || !!years.get(p.name)?.size;
        /** @type {Map<string, { label: HTMLElement, box: HTMLInputElement }>} */ const boxes = new Map();
        const draw = () => {
            const j = januaryOf(p.name);
            fold.hidden = !j;
            if (!j) return;
            const words = januaryWords(j);
            head.textContent = words.head; how.textContent = words.how; left.textContent = words.left;
            group.setAttribute('aria-label', words.how);
            for (const date of j.dates) {
                if (boxes.has(date)) continue;
                const label = el('label');
                const box = /** @type {HTMLInputElement} */ (el('input'));
                box.type = 'checkbox';
                box.addEventListener('change', () => {
                    chooseYear(p.name, date, box.checked ? file.year - 1 : file.year);
                    redraw.get(p.name)?.(); redrawBar?.();
                });
                // "Mon 4": the fold's title says January. The rest is still read out.
                const said = dayLabel(date), at = said.indexOf(' January');
                label.append(box, said.slice(0, at), el('span', 'visually-hidden', said.slice(at)));
                boxes.set(date, { label, box });
            }
            for (const [date, { label, box }] of boxes) {
                label.hidden = !j.dates.includes(date);
                box.checked = j.moved.includes(date);
                box.disabled = !box.checked && !j.open;
            }
            const inOrder = [...boxes].sort(([a], [b]) => a.localeCompare(b)).map(([, b]) => b.label);
            if (inOrder.some((n, i) => group.children[i] !== n)) group.replaceChildren(...inOrder);
        };
        return { fold, draw };
    };

    const review = {
        refusal,

        /**
         * 'asked' when the Save asks this day's question; 'check-only' when it would, but this copy cannot be saved;
         * null when it is not asked at all. The row's words end with the question only when 'asked'.
         * @param {any} p @param {string} date @returns {'asked'|'check-only'|null}
         */
        asks(p, date) {
            if (!planOf(p.name, false).questions.includes(date)) return null;
            return refusal ? 'check-only' : 'asked';
        },

        /** A person's rest days, as answered so far (`restDays`): what the Save would do, whether or not they are ticked yet. @param {import('./al-leave-compare.js').PersonComparison} p */
        restDays: p => restDays(p, planOf(p.name, true)),

        /** Is there a January day whose allowance the admin can still choose here? @param {{ name: string }} p */
        januaryOpen(p) { const j = refusal ? null : januaryOf(p.name); return !!j && (j.open || j.moved.length > 0); },

        /** Why this file cannot be saved, and the last Save with its Undo. @param {HTMLElement} root */
        summary(root) {
            if (refusal) {
                const line = refusal === 'no-name' ? SAVE_WORDS.noName : refusal === 'logs' ? SAVE_WORDS.logsUnreadable
                    : refusalWords(refusal, { maxAge: LEAVE_FILE_MAX_AGE_DAYS, year: file.year, newest: judged?.newest
                        ? { clerksLastSaved: judged.newest.clerksLastSaved, savedAt: stampDate(judged.newest.savedAt) } : null });
                root.append(el('p', 'al-sheet-warn note-box note-box--amber', line));
            }
            // The latest Save that changed days or allowances. One made before the app marked its days is named with
            // no Undo, and the line says why (al-leave-log.js header).
            const unmarked = judged?.unmarked;
            if (unmarked && me && changedDays(unmarked)) {
                const row = el('div', 'al-sheet-last');
                row.append(el('p', '', lastSaveWords({ savedAt: stampDate(unmarked.savedAt), savedBy: unmarked.savedBy,
                    ...logCounts(unmarked), latest: unmarked === judged?.newest })), el('p', 'al-sheet-unmarked', SAVE_WORDS.undoUnmarked));
                root.append(row);
                return;
            }
            const last = judged?.undoable;
            if (!last || !me || !changedDays(last) || 'undoneAt' in last) return;
            const row = el('div', 'al-sheet-last');
            const undo = /** @type {HTMLButtonElement} */ (el('button', 'btn-action btn-secondary btn-small al-sheet-undo', SAVE_WORDS.undo));
            undo.type = 'button';
            // A click has nobody else to hand a rejection to. A code only, as everywhere in this card.
            undo.addEventListener('click', () => {
                runUndo(ctx, /** @type {import('./al-leave-log.js').UploadLog & { id: string }} */ (last)).catch((err) =>
                    console.error('[AL sheet] the Undo could not run:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown'));
            });
            row.append(el('p', '', lastSaveWords({ savedAt: stampDate(last.savedAt), savedBy: last.savedBy, ...logCounts(last),
                latest: last === judged?.newest })), undo);
            root.append(row);
        },

        /**
         * A day's row: its question, or why a day is not put back.
         * @param {import('./al-leave-compare.js').PersonComparison} p
         * @param {import('./al-leave-compare.js').DayComparison} d
         * @param {HTMLElement} li
         */
        day(p, d, li) {
            if (refusal) return;
            const plan = planOf(p.name, false);
            if (plan.removedSince.includes(d.date)) li.append(el('p', 'al-sheet-removed', SAVE_WORDS.removedSince));
            if (plan.changedSince.includes(d.date)) li.append(el('p', 'al-sheet-removed', SAVE_WORDS.changedSince));
            if (!plan.questions.includes(d.date)) return;
            if (isAbsenceQuestion(d)) ask(p, d.date, absenceQuestionWords(d.date), [['leave', SAVE_WORDS.leave], ['absence', SAVE_WORDS.absence]], li);
            else if (isShiftQuestion(d)) ask(p, d.date, shiftQuestionWords(d.date), [['leave', SAVE_WORDS.leave], ['shift', SAVE_WORDS.keepShift]], li);
            else ask(p, d.date, questionWords(d.date), [['swapped', SAVE_WORDS.swapped], ['free', SAVE_WORDS.free]], li);
        },

        /**
         * "Remove this leave?", where only the app holds it (header). The line above says the question; this draws
         * the answers.
         * @param {import('./al-leave-compare.js').PersonComparison} p @param {string} date @param {HTMLElement} li
         */
        appOnlyDay(p, date, li) {
            if (refusal) return;
            const a = (p.appOnly ?? []).find((/** @type {{ date: string }} */ x) => x.date === date);
            if (!a || !isReplacedQuestion(a) || !planOf(p.name, false).questions.includes(date)) return;
            ask(p, date, replacedQuestionWords(date), [['remove', SAVE_WORDS.removeReplaced], ['keep', SAVE_WORDS.keepReplaced]], li);
        },

        /**
         * A person's confirmation and their figures after, at the foot of their fold.
         * @param {import('./al-leave-compare.js').PersonComparison} p @param {HTMLElement} body @param {() => void} [drawHead] their row's chips, which an answer changes
         */
        person(p, body, drawHead) {
            if (refusal) return;
            const panel = el('div', 'al-sheet-save-person');
            const unanswered = el('p', 'al-sheet-explain');
            const nothing = el('p', 'al-sheet-note', SAVE_WORDS.nothingForSave);
            const answeredNo = el('p', 'al-sheet-note al-sheet-answered-no');
            const label = el('label', 'al-sheet-confirm');
            const box = /** @type {HTMLInputElement} */ (el('input'));
            box.type = 'checkbox';
            const words = el('span');
            label.append(box, words);
            const after = el('p', 'al-sheet-figures al-sheet-after');
            const still = el('p', 'al-sheet-explain');
            const january = januaryFold(p);
            panel.append(unanswered, answeredNo, nothing, ...(january ? [january.fold] : []), label, after, still);
            box.addEventListener('change', () => {
                if (box.checked) confirmed.add(p.name); else confirmed.delete(p.name);
                draw(); redrawBar?.();
            });
            const draw = () => {
                january?.draw(); drawHead?.();
                const said = boxOf(p.name);
                const would = said?.would ?? planOf(p.name, true);
                const overAbsence = new Set(p.days.filter(isAbsenceQuestion).map((/** @type {import('./al-leave-compare.js').DayComparison} */ d) => d.date));
                const overShift = new Set(p.days.filter(isShiftQuestion).map((/** @type {import('./al-leave-compare.js').DayComparison} */ d) => d.date));
                const overSwap = new Set((p.appOnly ?? []).filter(isReplacedQuestion).map((/** @type {{ date: string }} */ a) => a.date));
                unanswered.textContent = unansweredWords(would.unanswered.length, would.unanswered.filter(d => overAbsence.has(d)).length,
                    would.unanswered.filter(d => overSwap.has(d)).length, would.unanswered.filter(d => overShift.has(d)).length);
                unanswered.hidden = !would.unanswered.length;
                nothing.hidden = !!said || would.questions.length > 0;
                answeredNo.textContent = said ? '' : answeredNoWords(would);
                answeredNo.hidden = !answeredNo.textContent;
                for (const n of [label, after, still]) n.hidden = !said;
                if (!said) { confirmed.delete(p.name); ticks.delete(p.name); box.checked = false; return; }
                // The name one piece, never "…leave for A." / "Surname" at 320px.
                const at = said.words.lastIndexOf(p.name);
                if (at < 0) words.textContent = said.words;
                else words.replaceChildren(said.words.slice(0, at), el('span', 'al-sheet-whole', p.name), said.words.slice(at + p.name.length));
                box.checked = confirmed.has(p.name);
                if (confirmed.has(p.name)) ticks.set(p.name, /** @type {string} */ (boxSays(p.name, said))); else ticks.delete(p.name);
                after.textContent = said.after;
                still.textContent = said.still;
                still.hidden = !said.still;
            };
            redraw.set(p.name, draw);
            draw();
            body.append(panel);
        },

        /** The Save button, or null when nothing here can be saved. */
        bar() {
            if (refusal || ![...people.keys()].some(n => { const w = planOf(n, true); return w.writes.length || w.allowance || w.questions.length; })) return null;
            // Loaded now, from the release this page came from (al-leave-save.js).
            void preloadSaveStore();
            const bar = el('div', 'al-sheet-save');
            const button = /** @type {HTMLButtonElement} */ (el('button', 'huddle-upload-btn'));
            button.type = 'button';
            button.id = 'alSheetSaveBtn';
            bar.append(el('p', 'al-sheet-save-intro', SAVE_WORDS.intro), button);
            redrawBar = () => {
                const t = saveTotals(plans());
                const settled = [...people.keys()].every(n => { const w = planOf(n, true); return !w.writes.length && !w.allowance && !w.unanswered.length; });
                button.textContent = saveButtonWords(t, settled);
                button.disabled = t.days === 0 && t.allowances === 0;   // while a Save runs the whole result is inert
            };
            redrawBar();
            // A fault past runSave's own checks: log its type only, because its message could quote the file.
            button.addEventListener('click', () => {
                runSave(ctx).catch(err => console.error('[AL sheet] the Save failed past its own checks:', /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown'));
            });
            return bar;
        },

        note: () => (refusal ? CARD_WORDS.checkOnly : SAVE_WORDS.saveable),
    };
    return review;
}

/**
 * The Save: the confirmed people's plans sent, read back, recorded, and the receipt drawn over a fresh check. THE
 * COPY'S AGE IS ASKED AGAIN WHEN SAVE IS PRESSED: the card can sit open overnight, and a copy that has since passed
 * the age limit, or whose year has gone out of reach, is not saved.
 * @param {ReviewCtx} ctx
 */
async function runSave(ctx) {
    const { file, people, me, hooks, judged, refusal } = ctx;
    const chosen = ctx.plans();
    if (_working || refusal || !judged || !chosen.length || !me) return;
    _working = true;
    hooks.lock(true);
    if (saveRefusal({ file, todayStr: hooks.today(), judged })) {
        try { await hooks.recheck({ receipt: [SAVE_WORDS.dayChanged], tone: 'err' }); }
        finally { _working = false; hooks.lock(false); }
        return;
    }
    /** @type {Map<string, any[]>|null} */ let reread = null;
    /** @type {string[]} */ let receipt;
    let tone = /** @type {'ok'|'warn'|'err'} */ ('err');
    let sentNothing = false;
    try {
        // Before anything is sent: every record of this Save carries it (al-leave-log.js).
        const id = newUploadLogId();
        const startedAt = saveStart(ctx.logs, _lastStart);
        _lastStart = startedAt.getTime();
        const { days: total, allowances: setting } = saveTotals(chosen);
        hooks.say([savingWords(0, total, setting)], 'working');
        hooks.toLine();
        /** @type {Awaited<ReturnType<typeof saveLeavePlans>>} */ let out;
        try {
            out = await saveLeavePlans(chosen, { uploadId: id,
                onProgress: (done, n) => hooks.say([savingWords(done, n, setting)], 'working') });
        } catch (err) {
            console.error('[AL sheet] the Save failed:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown');
            out = { saved: new Map(), refused: new Map(), attempted: new Map(), unconfirmed: new Map(), stopped: 'failed', code: null, partial: true,
                allowancesSet: [], allowancesRefused: [] };
        }
        sentNothing = !!out.stopped && !out.saved.size && !out.refused.size && !out.partial
            && !out.allowancesSet.length && !out.allowancesRefused.length;
        /** @type {string[]} */ const logLines = [];
        /** @type {any[]|null} */
        let allowanceRows = null;
        if (!sentNothing) {
            try {
                reread = await readMemberRecords([...people.keys()]);
                const years = [...new Set(chosen.flatMap(p => (p.allowance ? [p.allowance.year] : [])))];
                allowanceRows = years.length ? await readAllowanceRows({ years }) : [];
            } catch (err) {
                console.error('[AL sheet] the records were not read after the Save:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? 'unknown');
                _pending.push({ digest: file.digest, id, plans: chosen, me, exclude: out.refused, attempted: out.attempted, unconfirmed: out.unconfirmed, startedAt });
                logLines.push(SAVE_WORDS.unreadAfter);
                reread = null;
            }
            if (reread && allowanceRows) {
                logLines.push(...await recordSave(ctx, { id, startedAt, chosen, reread, exclude: out.refused, attempted: out.attempted,
                    unconfirmed: out.unconfirmed, allowanceRows }));
            }
        }
        // What was saved is what the server holds, once read: a Save whose answer was lost may have landed whole.
        // Unread, it is what the Save saw confirmed, and where more may have landed the receipt does not say
        // "nothing". A day it was refused on is never its own.
        const saved = reread ? landedWrites({ plans: chosen, recordsByName: reread, savedBy: me, uploadId: id, exclude: out.refused,
            attempted: out.attempted, unconfirmed: out.unconfirmed })
            : out.saved;
        const setNames = allowanceRows ? landedAllowances({ plans: chosen, allowanceRows, savedBy: me, attempted: out.attempted })
            : out.allowancesSet;
        ({ lines: receipt, tone } = saveReceipt({ plans: chosen, saved, setNames, refused: out.refused, allowancesRefused: out.allowancesRefused,
            stopped: out.stopped, partial: out.partial, readBack: !!reread, sentNothing,
            unconfirmedLine: unconfirmedWriteLine({ code: out.code }, 'this Save', 'the Calendar'), logLines }));
    } catch (err) {
        // A fault, not a refusal. It must not leave "Saving…" on screen and the card locked for good; what landed is
        // unknown, so the line says neither "saved" nor "nothing".
        console.error('[AL sheet] the Save’s answer failed:', /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown');
        receipt = [SAVE_WORDS.failed];
    }
    if (sentNothing) {
        hooks.say(receipt, tone);
        _working = false;
        hooks.lock(false);
        hooks.toLine();   // last: Safari drops the glide begun above when the line and the card change under it
        return;
    }
    // Locked until the fresh check has drawn: the old controls were planned from a check this Save made wrong.
    try { await hooks.recheck({ receipt, tone, records: reread }); }
    finally { _working = false; hooks.lock(false); }
}

/**
 * Write the upload log when anything landed (header), then prune the old ones without waiting. Returns the lines to
 * add.
 * @param {ReviewCtx} ctx
 * @param {{ id: string, startedAt: Date, chosen: PersonPlan[], reread: Map<string, any[]>, exclude: Map<string, string[]>,
 *           attempted: Map<string, string[]>, unconfirmed: Map<string, string[]>, allowanceRows: any[] }} a
 *   `exclude`: the days refused; `attempted`: the days sent or tried; `unconfirmed`: the days of a part a stop cut
 *   off (al-leave-save.js)
 * @returns {Promise<string[]>}
 */
async function recordSave(ctx, { id, startedAt, chosen, reread, exclude, attempted, unconfirmed, allowanceRows }) {
    const { file, people } = ctx;
    const savedBy = /** @type {string} */ (ctx.me);
    const mine = { plans: chosen, recordsByName: reread, savedBy, uploadId: id, exclude, attempted, unconfirmed, allowanceRows };
    if (!landedWrites(mine).size && !landedAllowances(mine).length) return [];
    const after = [...people.keys()].map(name => compareOver(ctx, name, reread.get(name) ?? []));
    const lists = logLists({ after, ...mine });
    const fields = logFields({ file, ...lists, savedBy, appVersion: APP_VERSION, startedAt });
    if (!fields) return changedDays(lists) ? [SAVE_WORDS.notRecorded] : [];
    try {
        await writeUploadLog(id, fields);
    } catch (err) {
        console.error('[AL sheet] the Save was not recorded:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? 'unknown');
        _pending.push({ digest: file.digest, id, plans: chosen, me: savedBy, exclude, attempted, unconfirmed, startedAt });
        return changedDays(lists) ? [SAVE_WORDS.notRecordedYet] : [];
    }
    void pruneUploadLogs();
    return changedDays(lists) ? [SAVE_WORDS.recorded] : [];
}

/**
 * Undo one logged Save, after asking, and draw the receipt over a fresh check — or, when nothing was sent, over the
 * review as it stands (header).
 * @param {ReviewCtx} ctx @param {import('./al-leave-log.js').UploadLog & { id: string }} log
 */
async function runUndo({ me, hooks }, log) {
    if (_working || !me) return;
    const counts = logCounts(log);
    const ok = await confirmDialog({ title: 'Undo this Save?', message: undoConfirmWords(counts.added, counts.removed,
        Array.isArray(log.fromAbsence) ? log.fromAbsence.length : 0, Array.isArray(log.fromShift) ? log.fromShift.length : 0,
        counts.allowances),
        confirmLabel: 'Undo the Save', danger: true });
    if (!ok || _working) return;
    _working = true;
    hooks.lock(true);
    hooks.say([SAVE_WORDS.undoing], 'working');
    hooks.toLine();
    /** @type {string[]} */ let receipt = [];
    let tone = /** @type {'ok'|'warn'|'note'|'err'} */ ('ok');
    let sentNothing = false;
    try {
        const keys = [...(Array.isArray(log.added) ? log.added : []), ...(Array.isArray(log.removed) ? log.removed : [])];
        const names = [...new Set(keys.map((/** @type {string} */ k) => parseDayKey(k)?.name).filter(Boolean))];
        /** @type {Map<string, any[]>|null} */ let records = null;
        try {
            records = await readMemberRecords(/** @type {string[]} */ (names));
        } catch (err) {
            const code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
            console.error('[AL sheet] the records were not read for the Undo:', code ?? 'unknown');
            receipt = [code === CACHED_READ ? SAVE_WORDS.undoOffline : SAVE_WORDS.undoUnread];
            tone = 'err';
            sentNothing = true;
        }
        if (records) {
            const res = await undoUpload(log, { recordsByName: records, undoneBy: me });
            const added = counts.added > 0, removed = counts.removed > 0;
            // Undone already, from another tab or by another admin: it wrote nothing, so the receipt claims nothing.
            const wrote = res.removed.length + res.restored.length + res.reabsent.length + res.reshifted.length + res.kept.length + res.gone.length
                + res.allowancesBack.length + res.allowancesKept.length;
            const already = res.logged === 'already' && !wrote;
            tone = already ? 'note' : res.kept.length + res.allowancesKept.length ? 'warn' : 'ok';
            receipt = already ? [SAVE_WORDS.undoAlreadyDone]
                : undoneWords({ ...res, did: added && removed ? 'both' : removed ? 'removed' : added ? 'added' : 'allowances' });
        }
    } catch (err) {
        const code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
        console.error('[AL sheet] the Undo stopped:', code ?? 'unknown');
        // Neither the store nor a fresh read of the log: nothing was sent.
        sentNothing = code === STORE_UNLOADED || code === LOG_UNREAD;
        receipt = [code === STORE_UNLOADED ? SAVE_WORDS.undoNotStarted : code === LOG_UNREAD ? SAVE_WORDS.undoUnread : SAVE_WORDS.undoStopped];
        tone = 'err';
    }
    if (sentNothing) {
        hooks.say(receipt, tone);
        _working = false;
        hooks.lock(false);
        hooks.toLine();
        return;
    }
    try { await hooks.recheck({ receipt, tone }); }
    finally { _working = false; hooks.lock(false); }
}

/** @param {any} t @returns {Date|null} */
function stampDate(t) {
    const ms = tsToMillis(t);
    return ms > 0 ? new Date(ms) : null;
}
