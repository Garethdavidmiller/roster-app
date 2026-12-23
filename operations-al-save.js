// @ts-check
/**
 * operations-al-save.js — the Annual Leave sheet's Save on Operations: the rest-day answers, a confirmation
 * per person, the "after" figures, the Save button, the receipt and the Undo. Phase 2b of the uploader
 * (docs/DECISIONS.md → The annual leave uploader). The card (operations-al-sheet.js) draws the check and
 * hands each person here; WHAT a Save writes is al-leave-plan.js's, and sending it al-leave-save.js's.
 *
 * ── NOTHING IS SAVED FOR A PERSON NOBODY CONFIRMED ──────────────────────────────────────────────
 *
 * Each person's additions are confirmed on their own row, never by one "accept all" (the uploader's third
 * defence against cancelled leave coming back; al-leave-plan.js header), with what the Save would leave them
 * on beside the box: the figures AFTER it, from the same comparison run over the records the Save would leave
 * (`recordsAfter`), and whatever would still differ in the chips' own words. A rest day is asked about in
 * Admin's own words and never defaulted; unanswered, it is not saved. A file the plan refuses (a year before
 * last, too old, of unknown age, older than one saved already — or a record of earlier Saves that could not
 * be read) is drawn as a check only.
 *
 * ── THE ANSWERS ARE THE ADMIN'S, AND OUTLIVE ANY NEW CHECK ─────────────────────────────────────
 *
 * They are kept for the visit (`_memory`), beyond any one check. Every check draws a new review — after a
 * Save or an Undo, "Check again", a new copy of the file, the paste box — and each takes the answers for the
 * days IT still asks the SAME question of (`carryAnswers`, al-leave-plan.js): each answer is kept with the
 * kind of question it was given for — and, for a shift, that shift's value — so "Yes, leave" said of an
 * absence never carries to a shift recorded on the day since, nor to a different shift. A check that cannot
 * read draws nothing and changes nothing, so the answers wait for the next one (a failed offline check must
 * not take every one away). A TICK goes across only to a review whose box would say exactly the same — the
 * same writes, the same figures after, the same differences left — because a tick is a decision about what
 * the box said (`boxSays`). So after a Save the people it saved have nothing left to tick, a person a
 * colleague's change stopped is ticked again by somebody looking at it, and a person the Save never reached
 * keeps their tick, so saving again finishes it. Clear asks, and forgets them; so does leaving the page.
 *
 * ONLY WHAT A SAVE WOULD WRITE IS UNSAVED: a tick, or a day answered "Use a leave day", "Yes, leave — uses a
 * leave day" or "Yes, remove it". "Rest day — nothing recorded", "No, keep the absence" and "No, keep it"
 * write nothing, so they hold nothing back — or every way off the page would ask about "unsaved changes" no
 * Save could make. The Save names those days instead — and so does the person's panel, before any Save, when
 * those answers leave them nothing to confirm (`answeredNoWords`): with no box, nothing else on the screen
 * says what became of those days.
 *
 * SHEET LEAVE OVER AN ABSENCE IS ASKED LIKE A REST DAY (owner decision): the same radiogroup under the
 * day, "was it leave?" in its own words, never defaulted, and an unanswered one holds the person back exactly
 * as an unanswered rest day does (al-leave-plan.js → `isAbsenceQuestion`). So is sheet leave over a timed
 * shift, "was it leave?" with "No, keep the shift" (al-leave-plan.js → `isShiftQuestion`; owner
 * decision). So is leave only the app holds, recorded over a swapped or changed day (owner decision): "remove
 * this leave?" under its row in the app-only list, the same radiogroup, never defaulted, and unanswered it
 * removes nothing (`isReplacedQuestion`).
 *
 * ── A SAVE THAT SENT NOTHING CHANGES NOTHING ────────────────────────────────────────────────────
 *
 * Offline from the start, a store that could not load, a write refused before it began: nothing was sent, so
 * nothing is checked again and the review stays as it was (offline, the check would only be refused, and take
 * the review off the screen). An Undo is the same: one whose records could not be read, or whose store could
 * not load, took nothing back, so its review and its Undo stay — never "stopped part way" pointing at a
 * button the failed check had removed.
 *
 * ── A SAVE THAT COULD NOT BE RECORDED IS FINISHED BY THE NEXT CHECK ─────────────────────────────
 *
 * The upload log is written from a read AFTER the Save (al-leave-save.js). When that read cannot be made, or
 * the log cannot be written, the Save's plans are held in memory (`_pending`, every such Save, oldest first),
 * and the next check of the same file in this visit writes the log from its own fresh read
 * (`finishPendingLog`) — so the Undo, and the protection against leave cancelled since, are not lost to a
 * moment's lost signal. The Save's records carry its id, so the later log calls added only what is still the
 * Save's own (al-leave-log.js). A closed page loses it: the next Save's log still names every day in line. A
 * Save of which nothing landed is recorded by nobody: a log with nothing added would become the newest and
 * take the earlier Save's Undo off the screen. A Save where only swaps landed IS recorded — its days in line
 * and its copy of the workbook protect what comes later — and the Undo on offer passes over it to the latest
 * Save that added leave (`judgeUploads`'s `undoable`).
 *
 * ── AN ALLOWANCE RIDES WITH ITS PERSON (owner decision) ──────────────────────────────────────────
 *
 * Where a person's allowance differs from the sheet's on the contract figure (al-leave-compare.js →
 * `allowanceSet`), setting it is part of their confirmation, never a box of its own: the box counts it ("set
 * the allowance to 24 (the app has 22)"), the figures after it are drawn as if it were set
 * (`withStoredAllowance`), the Save button names it, and the receipt, the log and the Undo each say what was
 * set and put back. A person whose only difference is the allowance has a box for it alone.
 *
 * ── WHICH YEAR PAYS FOR A JANUARY DAY (owner, 22 Dec 2026) ───────────────────────────────────────
 *
 * The January days a person's Save would add sit in one fold above their box, a tick each for "last year pays
 * for this" (al-leave-plan.js → `januaryDays`). It is open where the sheet itself points at last year — days
 * carried forward, or a day named on a closed slot — and closed otherwise, because most January leave is this
 * year's. A choice is kept across checks as an answer is, and is unsaved while it differs from the sheet's.
 *
 * ── NOTHING IS KEPT ─────────────────────────────────────────────────────────────────────────────
 *
 * The answers name colleagues against their leave, so they live in this module's memory alone, and the page
 * asks before it is left while any are unsaved (operations-app.js asks `alSheetUnsaved`, operations-al-sheet.js).
 */
import { planPerson, saveTotals, recordsAfter, saveRefusal, parseDayKey, isAbsenceQuestion, isShiftQuestion,
    isReplacedQuestion, questionKinds, carryAnswers, januaryDays, ANSWERS_BY_KIND } from './al-leave-plan.js';
import { judgeUploads, logLists, logFields, landedWrites, changedDays, logCounts, landedAllowances, oldestKeptLogYear } from './al-leave-log.js';
import { readAllowanceRows } from './al-allowance-read.js';
import { withStoredAllowance } from './al-allowance-figures.js';
import { saveLeavePlans, readMemberRecords, newUploadLogId, writeUploadLog, pruneUploadLogs, undoUpload, preloadSaveStore,
    STORE_UNLOADED, CACHED_READ, LOG_UNREAD } from './al-leave-save.js';
import { comparePerson } from './al-leave-compare.js';
import { chipsFor, CARD_WORDS, SAVE_WORDS, questionWords, confirmWords, afterWords, stillDiffersWords, unansweredWords,
    saveButtonWords, savingWords, refusalWords, saveReceipt, lastSaveWords, undoConfirmWords, undoneWords,
    absenceQuestionWords, replacedQuestionWords, shiftQuestionWords, answeredNoWords, januaryWords, dayLabel } from './al-leave-words.js';
import { teamMembers, APP_VERSION } from './roster-data.js';
import { LEAVE_FILE_MAX_AGE_DAYS } from './al-leave-file.js';
import { tsToMillis } from './override-utils.js';
import { confirmDialog } from './overlay.js';
import { unconfirmedWriteLine } from './claim-retry.js';

/**
 * What the card lends the review: its status line, a lock on every control while a Save or an Undo
 * runs, a fresh check of the file on screen — given the records already read again, when there are — and
 * London's day now, which the Save asks again when it is pressed (`runSave`).
 * @typedef {{ say: (lines: string[], tone: 'ok'|'err'|'working', action?: HTMLElement|null) => void,
 *             lock: (on: boolean) => void,
 *             recheck: (o: { receipt: string[], tone: 'ok'|'err', records?: Map<string, any[]>|null }) => Promise<void>,
 *             today: () => string }} CardHooks
 * @typedef {{ digest: string, id: string, plans: any[], me: string, exclude: Map<string, string[]>, attempted: Map<string, string[]>,
 *             unconfirmed: Map<string, string[]>, startedAt: Date }} PendingLog
 *   `attempted`: the days the Save sent or tried — only a removal among them can be logged (al-leave-log.js → `landedWrites`);
 *   a person whose allowance the Save tried is in it too, with no days of its own (`landedAllowances`)
 * @typedef {import('./al-leave-plan.js').PersonPlan} PersonPlan
 * @typedef {{ file: import('./al-leave-file.js').LeaveFile, people: Map<string, any>, todayStr: string, me: string|null, hooks: CardHooks,
 *             judged: ReturnType<typeof judgeUploads>|null, refusal: null|'no-name'|'logs'|'old-year'|'age-unknown'|'too-old'|'older-copy',
 *             plans: () => PersonPlan[] }} ReviewCtx
 *   What one review's Save, record and Undo work from: the check it was drawn from, the day it was drawn on,
 *   the card's hooks, and the confirmed people's plans as they stand (`createReview`)
 */

/** A Save or an Undo is running. */
let _working = false;
/** Saves not yet recorded, oldest first (header). @type {PendingLog[]} */
let _pending = [];
/** `years`: each January day whose year the admin changed from the sheet's, with the year chosen (header).
 *  @returns {{ answers: Map<string, Map<string, string>>, kinds: Map<string, Map<string, string>>, ticks: Map<string, string>, years: Map<string, Map<string, number>> }} */
const emptyMemory = () => ({ answers: new Map(), kinds: new Map(), ticks: new Map(), years: new Map() });
/** The admin's answers, the kind of question each was given for (`questionKinds`), and each tick with what its
 *  box said, for the visit (header). */
let _memory = emptyMemory();
let _seq = 0;

/** True while a Save or an Undo runs. */
export const alSaveWorking = () => _working;
/** Sheet states with nothing left to add, so no January day of theirs is ever chosen here (`januaryFold`). */
const JANUARY_SETTLED = Object.freeze(['match', 'carried', 'other-year', 'sunday']);
/** The answers that make a Save write: "Use a leave day", "Yes, leave" and "Yes, remove it" (header). */
const WRITING_ANSWERS = new Set(['swapped', 'leave', 'remove']);
/** An answer still valid for the question it was given for (`carryAnswers`), and one that writes. @param {string} name @param {string} date @param {string} v */
const writesStill = (name, date, v) => WRITING_ANSWERS.has(v)
    && ((/** @type {Record<string, readonly string[]>} */ (ANSWERS_BY_KIND))[(_memory.kinds.get(name)?.get(date) ?? '').split('|')[0]] ?? []).includes(v);
/** True while a Save or an Undo runs, or a tick or a still-valid answer that writes is unsaved (header). */
export const alSaveUnsaved = () => _working || _memory.ticks.size > 0 || [..._memory.years.values()].some(m => m.size > 0)
    || [..._memory.answers].some(([name, m]) => [...m].some(([date, v]) => writesStill(name, date, v)));
/** Clear, answered: everything the admin gave the review goes. Taking an answer off the screen alone
 *  forgets nothing — the next check takes what it still asks about (header). */
export function forgetReview() { _memory = emptyMemory(); }

/**
 * An element with a class and its text — the one builder the Annual Leave card and its Save share. Text
 * goes in through `textContent` only: every name and date on the card is the file's.
 * @param {string} tag @param {string} [cls] @param {string} [text]
 */
export function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
}

/**
 * Write the log of every Save of this file that could not be recorded, from this check's fresh read
 * (header). Null when nothing was recorded; otherwise the line to add to the status.
 * @param {{ file: import('./al-leave-file.js').LeaveFile, comparison: ReturnType<typeof import('./al-leave-compare.js').compareLeaveFile>, records: Map<string, any[]>, allowanceRows?: any[] }} a
 *   `allowanceRows`: the stored allowances this check read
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
 * One person compared with the sheet over `records` — the figures "after" a Save, before it (over the
 * records it would leave) and after it (over the records read back).
 * @param {Pick<ReviewCtx, 'file'|'todayStr'>} ctx @param {string} name @param {any[]} records
 */
function compareOver({ file, todayStr }, name, records) {
    return comparePerson({ person: /** @type {import('./al-leave-file.js').LeavePerson} */ (file.people.find(p => p.name === name)), days: file.days.filter(d => d.name === name),
        member: teamMembers.find(m => m.name === name), records, year: file.year, todayStr,
        firstDate: file.source.firstDate, lastDate: file.source.lastDate, clerksLastSaved: file.source.clerksLastSaved });
}

/**
 * The review of one check: what may be saved, and the controls that say so. The Save, its record and the
 * Undo are module functions given this review's context (`ReviewCtx`); this draws and remembers.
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
    /** Each person's panel, redrawn in place so focus and the open folds stay where they are. @type {Map<string, () => void>} */
    const redraw = new Map();
    /** @type {(() => void)|null} */ let redrawBar = null;
    const seq = ++_seq;

    // EACH PERSON IS PLANNED ONCE PER ANSWER, NOT ONCE PER ROW: a plan depends on this check (fixed for the
    // review) and on the person's answers alone, so it is kept until an answer of theirs changes (`answer`).
    // Unkept, every drawn day and every redraw of the Save button would plan every person again.
    /** @type {Map<string, PersonPlan>} */ const planned = new Map();
    /** One person's part, as it stands or as if confirmed. @param {string} name @param {boolean} asConfirmed @returns {PersonPlan} */
    const planOf = (name, asConfirmed) => {
        const key = `${asConfirmed}|${name}`;
        const kept = planned.get(key);
        if (kept) return kept;
        const plan = planPerson({ person: people.get(name), records: records.get(name) ?? [],
            answers: answers.get(name) ?? new Map(), confirmed: asConfirmed, protectedKeys,
            // The sheet charges every day it lists to its own year; the planner keeps that only for a
            // next-January day, the one place it differs from the date's (leave-year.js).
            // The admin's choice on a January day comes first (header).
            leaveYears: new Map(daysOf(name).map((/** @type {import('./al-leave-file.js').LeaveDay} */ d) => [d.date, years.get(name)?.get(d.date) ?? d.leaveYear ?? file.year])), changedBy: me ?? '',
            fileDigest: file.digest });
        planned.set(key, plan);
        return plan;
    };
    /** Forget a person's plans, so an answer or a choice is planned again. @param {string} name */
    const replan = name => { planned.delete(`true|${name}`); planned.delete(`false|${name}`); };
    /** The person's January days as the plan stands (al-leave-plan.js → `januaryDays`). @param {string} name */
    const januaryOf = name => januaryDays({ plan: planOf(name, true), member: teamMembers.find(m => m.name === name),
        records: records.get(name) ?? [], year: file.year, todayStr });
    /** Keep the year chosen for a January day — or forget it, where it is the sheet's own again. @param {string} name @param {string} date @param {number} year */
    const chooseYear = (name, date, year) => {
        const mine = new Map(years.get(name) ?? []);
        if (year === (daysOf(name).find(d => d.date === date)?.leaveYear ?? file.year)) mine.delete(date); else mine.set(date, year);
        years.set(name, mine);
        replan(name);
    };
    /** Keep an answer, with the question it answers, and let the person be planned again (above).
     *  @param {string} name @param {string} date @param {string} value @param {string} kind */
    const answer = (name, date, value, kind) => {
        answers.set(name, new Map([...(answers.get(name) ?? []), [date, value]]));
        kinds.set(name, new Map([...(kinds.get(name) ?? []), [date, kind]]));
        replan(name);
    };
    /**
     * What a person's box says, as it stands: its words, the figures after, what would still differ —
     * and the writes themselves. Null when nothing is for the Save. A tick is a decision about this.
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
        // The figures after it, with the allowance as the Save would set it (header).
        const after = () => compareOver({ file, todayStr }, name, recordsAfter(records.get(name) ?? [], would));
        const january = would.writes.filter(w => w.fields?.leaveYear === file.year - 1).length;
        const a = would.allowance ? withStoredAllowance(name, would.allowance.year, would.allowance.next, after) : after();
        const left = a.needsALook ? chipsFor(a.counts, a.allowanceDiffers) : [];
        return { would, words: confirmWords({ name, add: would.writes.length - swap - remove, swap, remove, overAbsence, overShift, overSwap,
            allowance: would.allowance, fromLast: january ? { days: january, year: file.year - 1 } : null }), after: afterWords(a), still: left.length ? stillDiffersWords(left) : '' };
    };
    /** @param {ReturnType<typeof boxOf>} box */
    const boxSays = box => (box ? JSON.stringify([box.words, box.after, box.still,
        box.would.writes.map(w => [w.kind, w.date, w.fixedId, w.replaces.map(r => r.id), w.fields?.leaveYear ?? null]), box.would.allowance]) : null);

    // What this check takes from the memory (header): the answers to the days it still asks the same question
    // of, and each tick whose box says exactly what it said. What it does not ask, it does not keep.
    for (const [name, was] of _memory.answers) {
        if (!people.has(name)) continue;
        const kept = carryAnswers({ kinds: questionKinds(people.get(name), protectedKeys), was, wasKinds: _memory.kinds.get(name) });
        if (kept.answers.size) { answers.set(name, kept.answers); kinds.set(name, kept.kinds); }
    }
    // And the year chosen for each January day this check would still add (header).
    for (const [name, was] of _memory.years) {
        if (!people.has(name)) continue;
        const still = new Set(januaryOf(name)?.dates ?? []);
        for (const [date, y] of was) if (still.has(date)) chooseYear(name, date, y);
    }
    // A check that cannot be saved shows no box, so it keeps the ticks as they were for the next one:
    // a record of earlier Saves that could not be read is a moment's lost signal, not a decision.
    /** @type {Map<string, string>} */ const ticks = refusal ? new Map(_memory.ticks) : new Map();
    if (!refusal) {
        for (const [name, said] of _memory.ticks) {
            const now = people.has(name) ? boxSays(boxOf(name)) : null;
            if (now !== null && now === said) { confirmed.add(name); ticks.set(name, said); }
        }
    }
    _memory = { answers, kinds, ticks, years };
    const plans = () => [...confirmed].map(n => planOf(n, true)).filter(p => p.writes.length || p.allowance);
    /** @type {ReviewCtx} */
    const ctx = { file, people, todayStr, me, hooks, judged, refusal, plans };

    /**
     * One day's question under its row: a radiogroup of `choices`, its answer kept with the person's others
     * by date, and every answer redrawing the person's box and the Save button.
     * @param {import('./al-leave-compare.js').PersonComparison} p @param {string} date @param {string} question @param {string[][]} choices @param {HTMLElement} li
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
                // With the question it answers, so a new check keeps it only for the same one (header).
                answer(p.name, date, value, questionKinds(p, protectedKeys).get(date) ?? '');
                redraw.get(p.name)?.(); redrawBar?.();
            });
            label.append(radio, document.createTextNode(words));
            group.append(label);
        }
        li.append(group);
    };

    /**
     * A person's January days (header): a fold with a tick for each, redrawn in place — a box is made once
     * per date, so a tick keeps its focus while the words and the other boxes change around it.
     * @param {import('./al-leave-compare.js').PersonComparison} p
     */
    const januaryFold = p => {
        if (!p.days.some(d => d.kind === 'leave' && d.date.startsWith(`${file.year}-01-`) && !JANUARY_SETTLED.includes(d.state))) return null;
        const fold = /** @type {HTMLDetailsElement} */ (el('details', 'al-sheet-more al-sheet-january'));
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
                // "Mon 4": the fold's own title says January. The month and year are still read out.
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
         * Whether a day's question is put to the admin here: 'asked' when the Save asks it, with its answers under
         * the row; 'check-only' when a Save would ask it but this copy cannot be saved; null when it is not asked
         * at all (removed in the app since, say). The row's words end with the question only when 'asked'.
         * @param {any} p @param {string} date @returns {'asked'|'check-only'|null}
         */
        asks(p, date) {
            if (!planOf(p.name, false).questions.includes(date)) return null;
            return refusal ? 'check-only' : 'asked';
        },

        /** The summary's Save lines: why this file cannot be saved, and the last Save with its Undo. @param {HTMLElement} root */
        summary(root) {
            if (refusal) {
                const line = refusal === 'no-name' ? SAVE_WORDS.noName : refusal === 'logs' ? SAVE_WORDS.logsUnreadable
                    : refusalWords(refusal, { maxAge: LEAVE_FILE_MAX_AGE_DAYS, year: file.year, newest: judged?.newest
                        ? { clerksLastSaved: judged.newest.clerksLastSaved, savedAt: stampDate(judged.newest.savedAt) } : null });
                root.append(el('p', 'al-sheet-warn note-box note-box--amber', line));
            }
            // The latest Save that changed days or allowances — a later one where only swaps landed has no Undo of
            // its own (al-leave-log.js → `judgeUploads`). One made before the app marked its days is named with no
            // Undo, and the line says why (al-leave-log.js header).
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
            const undo = /** @type {HTMLButtonElement} */ (el('button', 'roster-cancel-btn al-sheet-undo', SAVE_WORDS.undo));
            undo.type = 'button';
            // Caught here: the confirm before its own try, or the fresh check after it, could still reject,
            // and a click has nobody else to hand that to. A code only, as everywhere in this card.
            undo.addEventListener('click', () => {
                runUndo(ctx, /** @type {import('./al-leave-log.js').UploadLog & { id: string }} */ (last)).catch((err) =>
                    console.error('[AL sheet] the Undo could not run:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown'));
            });
            row.append(el('p', '', lastSaveWords({ savedAt: stampDate(last.savedAt), savedBy: last.savedBy, ...logCounts(last),
                latest: last === judged?.newest })), undo);
            root.append(row);
        },

        /** A day's row: its question — a rest day's, or leave over an absence's — or why a day is not put back.
         *  @param {import('./al-leave-compare.js').PersonComparison} p @param {import('./al-leave-compare.js').DayComparison} d @param {HTMLElement} li */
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

        /** A row of leave only the app holds: "remove this leave?" where it was recorded over a swapped or
         *  changed day (header). Its line above says the question; this draws the answers.
         *  @param {import('./al-leave-compare.js').PersonComparison} p @param {string} date @param {HTMLElement} li */
        appOnlyDay(p, date, li) {
            if (refusal) return;
            const a = (p.appOnly ?? []).find((/** @type {{ date: string }} */ x) => x.date === date);
            if (!a || !isReplacedQuestion(a) || !planOf(p.name, false).questions.includes(date)) return;
            ask(p, date, replacedQuestionWords(date), [['remove', SAVE_WORDS.removeReplaced], ['keep', SAVE_WORDS.keepReplaced]], li);
        },

        /** A person's confirmation and their figures after the Save, at the foot of their fold. @param {import('./al-leave-compare.js').PersonComparison} p @param {HTMLElement} body */
        person(p, body) {
            if (refusal) return;
            const panel = el('div', 'al-sheet-save-person');
            const unanswered = el('p', 'al-sheet-explain');
            const nothing = el('p', 'al-sheet-note', SAVE_WORDS.nothingForSave);
            // The days answered "No" when nothing is left to confirm: named here, since nothing else names them (header).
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
                january?.draw();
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
                // The name one piece, never "…leave for A." / "Surname" at 320px. Same words.
                const at = said.words.lastIndexOf(p.name);
                if (at < 0) words.textContent = said.words;
                else words.replaceChildren(said.words.slice(0, at), el('span', 'al-sheet-whole', p.name), said.words.slice(at + p.name.length));
                box.checked = confirmed.has(p.name);
                // The tick is remembered with what its box says now (header).
                if (confirmed.has(p.name)) ticks.set(p.name, /** @type {string} */ (boxSays(said))); else ticks.delete(p.name);
                after.textContent = said.after;
                still.textContent = said.still;
                still.hidden = !said.still;
            };
            redraw.set(p.name, draw);
            draw();
            body.append(panel);
        },

        /** The Save itself, under the people who need a look — or null when nothing here can be saved. */
        bar() {
            if (refusal || ![...people.keys()].some(n => { const w = planOf(n, true); return w.writes.length || w.allowance || w.questions.length; })) return null;
            // The checked commit is loaded now, from the release this page came from (al-leave-save.js).
            void preloadSaveStore();
            const bar = el('div', 'al-sheet-save');
            const button = /** @type {HTMLButtonElement} */ (el('button', 'huddle-upload-btn'));
            button.type = 'button';
            button.id = 'alSheetSaveBtn';
            bar.append(el('p', 'al-sheet-save-intro', SAVE_WORDS.intro), button);
            redrawBar = () => {
                const t = saveTotals(plans());
                // Nothing left to confirm or answer for anybody: every answer kept its day (header).
                const settled = [...people.keys()].every(n => { const w = planOf(n, true); return !w.writes.length && !w.allowance && !w.unanswered.length; });
                button.textContent = saveButtonWords(t, settled);
                button.disabled = t.days === 0 && t.allowances === 0;   // while a Save runs the whole result is inert (operations-al-sheet.js)
            };
            redrawBar();
            // runSave catches every failure it expects. A fault past those must not escape as an unhandled
            // rejection, whose message the Error Log would keep: it could quote the file, so its type only.
            button.addEventListener('click', () => {
                runSave(ctx).catch(err => console.error('[AL sheet] the Save failed past its own checks:', /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown'));
            });
            return bar;
        },

        /** The card's closing line: what pressing Save does, or that this is a check only. */
        note: () => (refusal ? CARD_WORDS.checkOnly : SAVE_WORDS.saveable),
    };
    return review;
}

/**
 * The Save: the confirmed people's plans sent, read back, recorded, and the receipt drawn over a fresh check.
 * THE COPY'S AGE IS ASKED AGAIN WHEN SAVE IS PRESSED: the review keeps the day it was
 * drawn, and an answer on screen holds an update's reload, so the card can sit open overnight. A copy that
 * has since passed the age limit (decision 4), or a sheet whose year has since gone out of reach, is not
 * saved: the card is checked again, and the fresh review says why it cannot be.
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
    let tone = /** @type {'ok'|'err'} */ ('err');
    let sentNothing = false;
    try {
        // The log's id, before anything is sent: every record of this Save carries it (al-leave-log.js).
        const id = newUploadLogId();
        // When it began: a log written late, from a later check, still says when (al-leave-log.js → `logBegan`).
        const startedAt = new Date();
        // A Save that sets only allowances says so, not "0 of 0 days" (al-leave-words.js → `savingWords`).
        const { days: total, allowances: setting } = saveTotals(chosen);
        hooks.say([savingWords(0, total, setting)], 'working');
        /** @type {Awaited<ReturnType<typeof saveLeavePlans>>} */ let out;
        try {
            out = await saveLeavePlans(chosen, { uploadId: id,
                onProgress: (done, n) => hooks.say([savingWords(done, n, setting)], 'working') });
        } catch (err) {
            console.error('[AL sheet] the Save failed:', /** @type {{ code?: string }|null|undefined} */ (err)?.code ?? /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown');
            out = { saved: new Map(), refused: new Map(), attempted: new Map(), unconfirmed: new Map(), stopped: 'failed', code: null, partial: true,
                allowancesSet: [], allowancesRefused: [] };
        }
        // Nothing reached the server: nothing to read back or record, and nothing to check again (header).
        sentNothing = !!out.stopped && !out.saved.size && !out.refused.size && !out.partial
            && !out.allowancesSet.length && !out.allowancesRefused.length;
        /** @type {string[]} */ const logLines = [];
        /** The stored allowances as read after the Save, for what landed (al-leave-log.js → `landedAllowances`). @type {any[]|null} */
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
        // What was saved is what the server holds, once it has been read: a Save whose answer was lost
        // on the way back may have landed whole. Unread, it is what the Save saw confirmed — and where
        // more may have landed, the receipt does not say "nothing". A day it was refused on is never its own.
        const saved = reread ? landedWrites({ plans: chosen, recordsByName: reread, savedBy: me, uploadId: id, exclude: out.refused,
            attempted: out.attempted, unconfirmed: out.unconfirmed })
            : out.saved;
        // The allowances set, as the read shows them — or, unread, as the Save saw them confirmed.
        const setNames = allowanceRows ? landedAllowances({ plans: chosen, allowanceRows, savedBy: me, attempted: out.attempted })
            : out.allowancesSet;
        // Every line of the receipt, and its tone (al-leave-words.js → `saveReceipt`).
        ({ lines: receipt, tone } = saveReceipt({ plans: chosen, saved, setNames, refused: out.refused, allowancesRefused: out.allowancesRefused,
            stopped: out.stopped, partial: out.partial, readBack: !!reread, sentNothing,
            unconfirmedLine: unconfirmedWriteLine({ code: out.code }, 'this Save', 'the Calendar'), logLines }));
    } catch (err) {
        // A fault, not a refusal: every failure the Save expects is caught where it happens. It must
        // not leave "Saving…" on screen and the card locked for good, and what landed is unknown, so
        // the line says neither "saved" nor "nothing": the fresh check below shows what landed.
        console.error('[AL sheet] the Save’s answer failed:', /** @type {{ name?: string }|null|undefined} */ (err)?.name ?? 'unknown');
        receipt = [SAVE_WORDS.failed];
    }
    if (sentNothing) {
        hooks.say(receipt, tone);
        _working = false;
        hooks.lock(false);
        return;
    }
    // Locked until the fresh check has drawn the new answer: the old controls were planned from a
    // check this Save has just made wrong.
    try { await hooks.recheck({ receipt, tone, records: reread }); }
    finally { _working = false; hooks.lock(false); }
}

/**
 * The upload log, from the records read after the Save — when anything of it landed (header) — and
 * then the old logs pruned, without waiting (al-leave-save.js). The lines to add.
 * @param {ReviewCtx} ctx
 * @param {{ id: string, startedAt: Date, chosen: PersonPlan[], reread: Map<string, any[]>, exclude: Map<string, string[]>,
 *           attempted: Map<string, string[]>, unconfirmed: Map<string, string[]>, allowanceRows: any[] }} a
 *   `startedAt`: when the Save began; `exclude`: the days refused; `attempted`: the days the Save sent or tried and
 *   `unconfirmed`: the days of a part a stop cut off (al-leave-save.js); `allowanceRows`: the stored allowances as read after the Save
 * @returns {Promise<string[]>}
 */
async function recordSave(ctx, { id, startedAt, chosen, reread, exclude, attempted, unconfirmed, allowanceRows }) {
    const { file, people, hooks } = ctx;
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
    // Every log the oldest saveable sheet's check still reads is kept (al-leave-log.js → `oldestKeptLogYear`),
    // judged on today's date: a later day keeps no less than the check's.
    void pruneUploadLogs(oldestKeptLogYear(hooks.today()));
    return changedDays(lists) ? [SAVE_WORDS.recorded] : [];
}

/**
 * Undo one logged Save, after asking: its records read, sent through al-leave-save.js, and the receipt drawn
 * over a fresh check — or, when nothing was sent, over the review as it stands (header).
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
    /** @type {string[]} */ let receipt = [];
    let tone = /** @type {'ok'|'err'} */ ('ok');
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
            // Undone already, from another tab or by another admin, since this page's check: it wrote nothing,
            // so the receipt claims nothing (al-leave-save.js → header).
            const wrote = res.removed.length + res.restored.length + res.reabsent.length + res.reshifted.length + res.kept.length + res.gone.length
                + res.allowancesBack.length + res.allowancesKept.length;
            receipt = res.logged === 'already' && !wrote ? [SAVE_WORDS.undoAlreadyDone]
                : undoneWords({ ...res, did: added && removed ? 'both' : removed ? 'removed' : added ? 'added' : 'allowances' });
            if (res.kept.length || res.allowancesKept.length) tone = 'err';
        }
    } catch (err) {
        const code = /** @type {{ code?: string }|null|undefined} */ (err)?.code;
        console.error('[AL sheet] the Undo stopped:', code ?? 'unknown');
        // Neither the store nor a fresh read of the log: nothing was sent (al-leave-save.js → header).
        sentNothing = code === STORE_UNLOADED || code === LOG_UNREAD;
        receipt = [code === STORE_UNLOADED ? SAVE_WORDS.undoNotStarted : code === LOG_UNREAD ? SAVE_WORDS.undoUnread : SAVE_WORDS.undoStopped];
        tone = 'err';
    }
    // Nothing was sent, as for a Save that sent nothing (header): the review stays as it is, and its
    // Undo with it. Offline, the check after it would only have been refused, and taken both away.
    if (sentNothing) {
        hooks.say(receipt, tone);
        _working = false;
        hooks.lock(false);
        return;
    }
    try { await hooks.recheck({ receipt, tone }); }
    finally { _working = false; hooks.lock(false); }
}

/** A server stamp as a Date, or null. @param {any} t @returns {Date|null} */
function stampDate(t) {
    const ms = tsToMillis(t);
    return ms > 0 ? new Date(ms) : null;
}
