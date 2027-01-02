// @ts-check
/**
 * admin-day-change.js — what each staged day of Change a Shift becomes, before → after, beside Save and in the
 * receipt, in the same words (owner decision).
 *
 * Both halves are asked of the Calendar's own resolver (`resolveDayShift`), so the line says what a member would see;
 * the words are `changeWords` (admin-save-receipt.js). The week editor stamps each row with what it shows
 * (`data-now-shows`, `data-base-shift`, `data-xmas-due`) as it draws it. Tests: admin-day-change.test.mjs; e2e/admin-saves.spec.js.
 *
 * ── THE PREVIEW IS THE SAVE'S OWN PLAN ──
 * It asks what Save asks (`weekPlan`, admin-week-plan.js) and decides nothing itself: what would be written, what is left
 * alone, and each day that stops the save. An absence the Calendar will not draw is said as what the Calendar shows
 * (`hiddenAbsenceWords`), never "Absent".
 */
import { escapeHtml } from './html-utils.js';
import { isSunday } from './date-format.js';
import { isChristmasOrBoxingDay, parseOtherValue, isTimeRange } from './override-utils.js';
import { resolveDayShift } from './christmas-leave.js';
import { replacedTypeOnWrite } from './al-swapped-days.js';
import { CONFIG } from './roster-data.js';
import { ifItIsRight } from './admin-shift-rules.js';
import { weekPlan } from './admin-week-plan.js';
import { collectWeekRows, REST_DAY_WAITING, USE_A_LEAVE_DAY } from './admin-week-collect.js';
import { changeWords, hiddenAbsenceWords, leftAloneWords, leaveYearsSaid } from './admin-save-receipt.js';
import { formatDisplay, keepWholeHtml, tuckStops } from './admin-period-dates.js';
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

/** A staged day whose record is no longer the one its row was drawn from (the plan's `changed`), in `refusedLine`'s words (admin-overrides.js): Save will
 *  refuse it. */
const CHANGED_SINCE = 'Changed since the page loaded — reload the page to see the latest, then try again';

/** The start of a line of its own. @param {string} s */
const _sentence = s => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * What the staged days come to, for the PREVIEW: the rows' own answer, read through stand-ins so a row still being typed
 * into is never marked as an error before Save, then the plan Save goes by (`weekPlan`).
 * @param {HTMLElement[]} rows @param {string} memberName @param {Element|null} grid
 * @param {Map<string, any>|null} [ovByDate] the member's records in play (`buildMemberDateMap`)
 * @param {object} [o]
 * @param {any[]} [o.overrides] every record the page holds
 * @param {(ids: string[]) => Iterable<string>} [o.withCopies] the ids a delete takes, older copies of the day with them (`withManualDuplicates`)
 * @param {'their'|'your'} [o.whose] they are to the reader
 * @param {boolean} [o.mayOverride] is the reader the one who may save past a broken rule?
 * @returns {{ changes: Map<string, string>, leftAlone: string[], waiting: string[], stops: string[], asks: string[], askAdmin: boolean, needsYou: boolean, years: string }}
 *   `changes` — a line for each day; `leftAlone` — nothing is written there, and the rest is; `waiting` — for “Use a leave
 *   day”; `stops` — Save will refuse the week because of it; `asks` — Save will ask the reader to override a rule for it;
 *   `askAdmin` — all that stops it is a rule the master admin may save past;
 *   `needsYou` — something is to be put right or answered, which a day still being filled in is not; `years` — as `weekPlan`
 */
export function previewChanges(rows, memberName, grid, ovByDate = null, { overrides = [], withCopies = ids => ids, whose = 'their', mayOverride = false } = {}) {
    const quiet = rows.map(r => ({ dataset: r.dataset, querySelector: (/** @type {string} */ q) => r.querySelector(q),
        querySelectorAll: (/** @type {string} */ q) => r.querySelectorAll(q),
        classList: { contains: (/** @type {string} */ c) => r.classList.contains(c), add() {}, remove() {} } }));
    // Never in the way of Save: a row it cannot read gives no lines, and the count still says what is staged.
    try {
        const asked = collectWeekRows({ rows: /** @type {any} */ (quiet), memberName, formatDate: formatDisplay });
        const plan = weekPlan({ asked, memberName, formatDate: formatDisplay, ovByDate: ovByDate ?? new Map(), overrides, drawn: drawnDays(/** @type {HTMLElement} */ (grid)),
            removed: [...withCopies(asked.toDelete)], whose, mayOverride });
        const { skipped, keptLeave } = plan.leave, out = stagedDayChanges(grid, asked.toSave);
        for (const d of skipped) out.set(d, leftAloneWords(d, keptLeave.includes(d)));
        for (const [d, why] of plan.asks) out.set(d, out.has(d) ? `${out.get(d)}; ${why}` : _sentence(why));   // overridden, it is written
        for (const [d, why] of plan.stops) out.set(d, _sentence(why));
        for (const d of plan.changed) out.set(d, CHANGED_SINCE);
        for (const d of plan.waiting) out.set(d, _sentence(REST_DAY_WAITING));
        const stops = [...new Set([...plan.stops.keys(), ...plan.changed])], { waiting, unfinished } = plan, asks = [...plan.asks.keys()];
        return { changes: out, leftAlone: skipped, waiting, stops, asks, askAdmin: plan.theAdminMay, years: plan.years,
            needsYou: stops.length + waiting.length + asks.length > unfinished.length };
    } catch (err) {
        console.error('[Admin] The change preview could not read the week grid:', err);
        return { changes: new Map(), leftAlone: [], waiting: [], stops: [], asks: [], askAdmin: false, needsYou: false, years: '' };
    }
}

/**
 * The Unsaved bar's count: "3 days", "2 days, 1 to remove". It counts every STAGED day, because Save or Discard
 * settles each one, but may not contradict the preview, which counts only what is WRITTEN (`gridPreviewHtml`). So
 * where they differ it says so: "3 days (2 to record)", "1 day (nothing to record)". A day held for an ANSWER is said by
 * that alone, "1 day / needs an answer", "3 days, / 1 to answer": the day itself says which, and beside two buttons a
 * phone leaves it 100px (owner, 29 Dec 2026: it ran to five lines). ONE DAY THAT STOPS THE SAVE stops it all, so then
 * it says only that: "3 days / not ready". Each clause is a line of its own on
 * a phone (admin-staged.css) and follows on where there is room.
 * @param {{ saveCount: number, delCount: number, leftAlone?: number, waiting?: number, stops?: number }} args the staged rows, the
 *   removals, how many of the staged rows the save's plan leaves alone, how many wait for “Use a leave day”, and how many stop it
 * @returns {string}
 */
export function stagedCountWords({ saveCount, delCount, leftAlone = 0, waiting = 0, stops = 0 }) {
    const parts = [];
    if (saveCount) {
        const days = `${saveCount} day${saveCount > 1 ? 's' : ''}`, writes = Math.max(0, saveCount - leftAlone);
        if (stops) parts.push(`${days}\nnot ready`);
        else if (waiting === saveCount) parts.push(`${days}\n${waiting > 1 ? 'need answers' : 'needs an answer'}`);
        else if (waiting) parts.push(`${days},\n${waiting} to answer`);
        else parts.push(writes === saveCount ? days : `${days}\n(${writes ? `${writes} to record` : 'nothing to record'})`);
    }
    if (delCount) parts.push(`${delCount}\u00a0to\u00a0remove${stops && !saveCount ? '\nnot ready' : ''}`);   // one piece: the narrow bar broke it after the figure
    return parts.join(',\n').replace(/ (?=days?\b)/, '\u00a0');
}

/**
 * The preview beside Save as HTML, naming the member so a wrong person or count is caught before saving. THE VERB
 * BELONGS TO EACH CLAUSE, so every combination is a sentence. It is a live region asked on every keystroke, so the
 * caller rewrites it only when it says something else.
 *
 * THE COUNT IS WHAT THE SAVE WRITES, not what is staged: a day left alone must not read as "change 1 day" over a
 * receipt saying "Nothing to record", and a day WAITING for “Use a leave day” is said as waiting.
 *
 * NOTHING IS PROMISED WHILE A DAY STOPS THE SAVE, or waits for an answer: Save refuses the whole week for one day, and that
 * day's line says why. The one person who may save past a broken rule is told they will be asked.
 * @param {{ saveCount: number, delCount: number, memberName: string, changes: Map<string, string>, leftAlone?: number, waiting?: number,
 *   stops?: number, asks?: number, askAdmin?: boolean, needsYou?: boolean, years?: string }} args `saveCount` the staged rows; `leftAlone` how many of them the save's plan leaves alone;
 *   `waiting` how many wait; `stops` how many stop it; `asks` how many Save will ask about a rule for; `askAdmin`, `needsYou`, `years` as `previewChanges`
 * @returns {{ html: string, needsYou: boolean }}
 */
export function gridPreviewHtml({ saveCount, delCount, memberName, changes, leftAlone = 0, waiting = 0, stops = 0, asks = 0, askAdmin = false, needsYou = false, years = '' }) {
    const writes = Math.max(0, saveCount - leftAlone - waiting);
    const bits = [];
    /** In one piece while it fits, and never wider than the box: a long name in large text pushed the reasons off the screen. */
    const bold = (/** @type {string} */ s) => `<strong>${escapeHtml(s).replace(/ /g, '\u00a0')}</strong>`;
    if (writes)   bits.push(`change ${bold(`${writes} day${writes > 1 ? 's' : ''}`)}`);
    if (delCount) bits.push(`remove ${bold(`${delCount} change${delCount > 1 ? 's' : ''}`)}`);
    const dayLines = [...changes].sort(([a], [b]) => a.localeCompare(b))
        .map(([d, words]) => `<li>${tuckStops(keepWholeHtml(`${formatDisplay(d)}: ${words}`))}</li>`).join('');
    const who = bold(memberName);
    const held = waiting ? ` (${waiting} waiting for “${USE_A_LEAVE_DAY}”)` : '';
    const lead = stops ? `Not ready to save for ${who}${dayLines ? ':' : '.'}`
        : bits.length && !waiting ? `You’re about to ${bits.join(' and ')} for ${who}.${asks ? ' Save will ask if you want to override.' : ''}`
        : `Nothing will be recorded for ${who}${held}${dayLines ? ':' : '.'}`;
    // The wrapper is a <div>: a list inside a <span> is invalid HTML.
    return { needsYou, html: `<span aria-hidden="true">${needsYou ? '⚠️' : '🗓️'}</span> <div>${lead}`
            + (dayLines ? `<ul class="grid-preview-days" role="list">${dayLines}</ul>` : '') + (askAdmin ? `<p>${escapeHtml(ifItIsRight(CONFIG.MASTER_ADMIN))}</p>` : '')
            + (years ? `<p>${leaveYearsSaid(years)}.</p>` : '') + '</div>' };
}

/**
 * What the staged week is said to be, in both places that say it: the Unsaved bar and the preview beside Save, from ONE reading of the plan.
 * @param {{ saveCount: number, delCount: number, memberName: string }} staged
 * @param {ReturnType<typeof previewChanges>|null} plan none with nothing staged, or nobody chosen: there is then no preview
 * @returns {{ bar: string, preview: ReturnType<typeof gridPreviewHtml>|null, filling?: boolean }} `filling`: all that holds it up is a day still being filled
 *   in (`hushWhileTyping`)
 */
export function stagedWords({ saveCount, delCount, memberName }, plan) {
    if (!plan) return { bar: stagedCountWords({ saveCount, delCount }), preview: null };
    const { changes, leftAlone, waiting, stops, asks, askAdmin, needsYou, years } = plan;
    const counts = { saveCount, delCount, leftAlone: leftAlone.length, waiting: waiting.length, stops: stops.length };
    // While something holds it up, only what does; else a line for every day of a few, and of more, the days it is not simply writing.
    const holds = [...stops, ...waiting], told = new Set(holds.length ? holds : [...asks, ...leftAlone]);
    const lines = !holds.length && saveCount <= 4 ? changes : new Map([...changes].filter(([d]) => told.has(d)));
    return { bar: stagedCountWords(counts), filling: stops.length > 0 && !needsYou, preview: gridPreviewHtml({ ...counts, asks: asks.length, askAdmin, needsYou, years, memberName, changes: lines }) };
}

/**
 * The line beside Save and the Unsaved bar are read aloud as they change, but not while a time is being typed: each digit was “Not ready to save”, twice
 * over. Once it is whole they speak, and for another day changed meanwhile.
 * @param {boolean} [filling] as `stagedWords`
 */
export function hushWhileTyping(filling = false) {
    const quiet = filling && !!document.activeElement?.matches?.('.day-start, .day-end');
    for (const id of ['gridPreview', 'stagedBar']) document.getElementById(id)?.setAttribute('aria-live', quiet ? 'off' : 'polite');
}
