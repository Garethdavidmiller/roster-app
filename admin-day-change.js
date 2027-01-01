// @ts-check
/**
 * admin-day-change.js — what each staged day of Change a Shift becomes, before → after, beside Save and in the
 * receipt, in the same words (owner decision).
 *
 * Both halves are asked of the Calendar's own resolver (`resolveDayShift`), so the line says what a member would see;
 * the words are `changeWords` (admin-save-receipt.js). The week editor stamps each row with what it shows
 * (`data-now-shows`, `data-base-shift`, `data-xmas-due`) as it draws it. Tests: e2e/admin-saves.spec.js.
 *
 * ── THE PREVIEW IS THE SAVE'S OWN PLAN ──
 * Leave staged on a day the plan leaves alone (Christmas Day or Boxing Day) is not written (`planAlLeave`), so a
 * preview reading the collector alone would promise it. The preview runs the same planner on the same answers —
 * .claude/rules/admin.md: the answer must reach every layer. An absence the Calendar will not draw is said as what
 * the Calendar shows (`hiddenAbsenceWords`), never "Absent".
 */
import { teamMembers } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { isSunday } from './date-format.js';
import { isChristmasOrBoxingDay, parseOtherValue, isTimeRange } from './override-utils.js';
import { resolveDayShift } from './christmas-leave.js';
import { replacedTypeOnWrite } from './al-swapped-days.js';
import { checkDayRules } from './admin-shift-rules.js';
import { collectWeekRows, REST_DAY_WAITING, USE_A_LEAVE_DAY } from './admin-week-collect.js';
import { changeWords, hiddenAbsenceWords, leftAloneWords } from './admin-save-receipt.js';
import { planAlLeave } from './admin-al-week-save.js';
import { formatDisplay, keepWholeHtml } from './admin-period-dates.js';
import { drawnDays } from './admin-week-row-state.js';

/**
 * A day as the Calendar draws it, as ONE value the receipt's words read (`dayWords`): the resolver's `shift` WITH its
 * hours slot (`rdwTime`). Rest Day Working resolves to the bare `'RDW'` with its hours apart, so `.shift` alone would
 * drop them. An Other day with no hours of its own shows the slot too, so it is put back into the Other grammar
 * (`FLAVOUR[" RDW"][" HH:MM-HH:MM"]`).
 * @param {{ shift: string, rdwTime?: string }} resolved what `resolveDayShift` answers @returns {string}
 */
export function shownValue({ shift, rdwTime = '' }) {
    const time = isTimeRange(rdwTime) ? rdwTime : '';
    if (shift === 'RDW') return time ? `RDW ${time}` : 'RDW';
    const other = parseOtherValue(shift);
    if (!other || other.time) return shift;
    if (rdwTime === 'RDW') return other.rdw ? shift : `${shift} RDW`;
    return time ? `${shift} ${time}` : shift;
}

/**
 * What a row's day shows NOW, stamped on the row as the week editor draws it (`data-now-shows`).
 * @param {any} existing the record the row is drawn from, or null @param {string} baseShift @param {string} dateISO
 * @param {boolean} xmasDue @returns {string}
 */
export function nowShows(existing, baseShift, dateISO, xmasDue) {
    return shownValue(resolveDayShift(existing ?? null, baseShift, isSunday(dateISO), xmasDue, isChristmasOrBoxingDay(dateISO)));
}

/**
 * Each staged day's before → after, by date. A day whose change leaves it looking the same, or a row the grid did not
 * draw, has none — except an absence the Calendar hides, which is written and so is said as what the day will show.
 *
 * THE AFTER IS THE RECORD THE SAVE WRITES, `replacedType` included: an absence on a rest day shows only when it
 * replaced contracted work, so its type and value alone would resolve it to "Rest day".
 * @param {Element|null} grid
 * @param {Array<{date: string, type: string, value: string, swapped?: boolean}>} toSave
 * @param {Map<string, any>} [drawn] date → the record each row was drawn from (`drawnDays`), what the save replaces
 * @returns {Map<string, string>}
 */
export function stagedDayChanges(grid, toSave, drawn) {
    /** @type {Map<string, string>} */ const out = new Map();
    // Never a reason a save fails: with a grid it cannot read, the receipt uses its own description of each day.
    if (typeof grid?.querySelector !== 'function') return out;
    const under = drawn ?? (typeof grid.querySelectorAll === 'function' ? drawnDays(/** @type {HTMLElement} */ (grid)) : new Map());
    for (const e of toSave) {
        const row = /** @type {HTMLElement|null} */ (grid?.querySelector(`.day-row[data-date="${e.date}"]`) ?? null);
        const before = row?.dataset.nowShows;
        if (!row || before == null) continue;
        const written = { type: e.type, value: e.value, replacedType: replacedTypeOnWrite(under.get(e.date) ?? null, e.type, e.swapped) };
        const after = nowShows(written, row.dataset.baseShift ?? '', e.date, row.dataset.xmasDue === '1');
        if (!after) continue;
        if (e.type === 'sick' && after !== 'SICK') out.set(e.date, hiddenAbsenceWords(before, after, e.date));
        else if (after !== before) out.set(e.date, changeWords(before, after));
    }
    return out;
}

/** A staged day whose answered rest-day warning a read has since settled (`changedUnder`), in `refusedLine`'s words
 *  (admin-overrides.js): Save will refuse it. */
const CHANGED_SINCE = 'Changed since the page loaded — reload the page to see the latest, then try again';

/**
 * The staged days' changes for the PREVIEW: the collector run on read-only stand-ins for the rows, so a row still
 * being typed into is never marked as an error before Save, then the save's own leave plan.
 * Two kinds of staged day are left out of the preview's count: `leftAlone` (the plan writes nothing there, or its
 * answer has since been settled and Save refuses it), and `waiting` (leave on a rest day whose warning is not
 * accepted yet, which Save refuses too).
 * @param {HTMLElement[]} rows @param {string} memberName @param {Element|null} grid
 * @param {Map<string, any>|null} [ovByDate] the member's records in play (`buildMemberDateMap`)
 * @param {'their'|'your'} [whose] they are to the reader
 * @returns {{ changes: Map<string, string>, leftAlone: string[], waiting: string[] }}
 */
export function previewChanges(rows, memberName, grid, ovByDate = null, whose = 'their') {
    const quiet = rows.map(r => ({ dataset: r.dataset, querySelector: (/** @type {string} */ q) => r.querySelector(q),
        querySelectorAll: (/** @type {string} */ q) => r.querySelectorAll(q),
        classList: { contains: (/** @type {string} */ c) => r.classList.contains(c), add() {}, remove() {} } }));
    // Never in the way of Save: a row it cannot read gives no lines, and the count still says what is staged.
    try {
        const { toSave, toDelete, swapAnswers } = collectWeekRows({ rows: /** @type {any} */ (quiet), memberName, formatDate: formatDisplay });
        const member = teamMembers.find(m => m.name === memberName);
        const plan = member ? planAlLeave({ member, toSave, toDelete, ovByDate, swapAnswers }) : null;
        const free = new Set(plan?.skipped ?? []), kept = new Set(plan?.keptLeave ?? []);
        const changed = plan?.changedUnder ?? [];
        const out = stagedDayChanges(grid, toSave);
        for (const d of free) out.set(d, leftAloneWords(d, kept.has(d)));   // the save writes no leave there
        for (const d of changed) out.set(d, CHANGED_SINCE);                  // nor here: Save refuses the day
        // …nor on a day Save refuses outright: an absence on Christmas Day was “about to change”, then refused.
        const refused = checkDayRules({ toSave, member, formatDate: () => '', ovByDate: ovByDate ?? new Map(), whose });
        refused.failedDates.forEach((d, i) => out.set(d, refused.errors[i].replace(/^: (.)/, (_, c) => c.toUpperCase())));
        // A rest day whose warning is not accepted (owner decision) is said now, in the refusal's words: the
        // collector leaves it out of `toSave`.
        const waiting = [];
        for (const r of rows) {
            if (r.dataset.type === 'annual_leave' && r.dataset.alSwapAsk === '1' && r.dataset.alSwap !== 'yes' && r.dataset.date) {
                out.set(r.dataset.date, REST_DAY_WAITING.charAt(0).toUpperCase() + REST_DAY_WAITING.slice(1));
                waiting.push(r.dataset.date);
            }
        }
        return { changes: out, leftAlone: [...new Set([...free, ...changed, ...refused.failedDates])], waiting };
    } catch (err) {
        console.error('[Admin] The change preview could not read the week grid:', err);
        return { changes: new Map(), leftAlone: [], waiting: [] };
    }
}

/**
 * The Unsaved bar's count: "3 days", "2 days, 1 to remove". It counts every STAGED day, because Save or Discard
 * settles each one, but may not contradict the preview, which counts only what is WRITTEN (`gridPreviewHtml`). So
 * where they differ it says so: "3 days (2 to record)", "1 day (nothing to record)". A day held for an ANSWER is said by
 * that alone, "1 day / needs an answer", "3 days, / 1 to answer": the day itself says which, and beside two buttons a
 * phone leaves it 100px (owner, 29 Dec 2026: it ran to five lines). Each clause is a line of its own on
 * a phone (admin-staged.css) and follows on where there is room.
 * @param {{ saveCount: number, delCount: number, leftAlone?: number, waiting?: number }} args the staged rows, the
 *   removals, how many of the staged rows the save's plan leaves alone, and how many wait for “Use a leave day”
 * @returns {string}
 */
export function stagedCountWords({ saveCount, delCount, leftAlone = 0, waiting = 0 }) {
    const parts = [];
    if (saveCount) {
        const days = `${saveCount} day${saveCount > 1 ? 's' : ''}`, writes = Math.max(0, saveCount - leftAlone);
        if (waiting === saveCount) parts.push(`${days}\n${waiting > 1 ? 'need answers' : 'needs an answer'}`);
        else if (waiting) parts.push(`${days},\n${waiting} to answer`);
        else parts.push(writes === saveCount ? days : `${days}\n(${writes ? `${writes} to record` : 'nothing to record'})`);
    }
    if (delCount) parts.push(`${delCount}\u00a0to\u00a0remove`);   // one piece: the narrow bar broke it after the figure
    return parts.join(',\n').replace(/ (?=days?\b)/, '\u00a0');
}

/**
 * The preview beside Save as HTML, naming the member so a wrong person or count is caught before saving. THE VERB
 * BELONGS TO EACH CLAUSE, so every combination is a sentence. It is a live region asked on every keystroke, so the
 * caller rewrites it only when `sig` changes.
 *
 * THE COUNT IS WHAT THE SAVE WRITES, not what is staged: a day left alone must not read as "change 1 day" over a
 * receipt saying "Nothing to record", and a day WAITING for “Use a leave day” is said as waiting.
 * @param {{ saveCount: number, delCount: number, memberName: string, changes: Map<string, string>, leftAlone?: number, waiting?: number }} args
 *   `saveCount` the staged rows; `leftAlone` how many of them the save's plan leaves alone; `waiting` how many wait
 * @returns {{ html: string, sig: string }}
 */
export function gridPreviewHtml({ saveCount, delCount, memberName, changes, leftAlone = 0, waiting = 0 }) {
    const writes = Math.max(0, saveCount - leftAlone - waiting);
    const bits = [];
    if (writes)   bits.push(`change <strong>${writes} day${writes > 1 ? 's' : ''}</strong>`);
    if (delCount) bits.push(`remove <strong>${delCount} change${delCount > 1 ? 's' : ''}</strong>`);
    const dayLines = [...changes].sort(([a], [b]) => a.localeCompare(b))
        .map(([d, words]) => `<li>${keepWholeHtml(`${formatDisplay(d)}: ${words}`)}</li>`).join('');
    const who = `<strong>${escapeHtml(memberName)}</strong>`;
    const held = waiting ? ` (${waiting} waiting for “${USE_A_LEAVE_DAY}”)` : '';
    const lead = bits.length ? `You’re about to ${bits.join(' and ')} for ${who}${held}.`
        : `Nothing will be recorded for ${who}${held}${dayLines ? ':' : '.'}`;
    // The wrapper is a <div>: a list inside a <span> is invalid HTML.
    return { sig: `${writes}|${delCount}|${waiting}|${memberName}|${dayLines}`,
        html: `<span aria-hidden="true">🗓️</span> <div>${lead}`
            + (dayLines ? `<ul class="grid-preview-days" role="list">${dayLines}</ul>` : '') + '</div>' };
}
