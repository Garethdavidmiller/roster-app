// @ts-check
/**
 * roster-review-rows.js — one roster review row's markup, per cell state: what the admin sees for a day of
 * the imported week, and the controls they answer it with.
 *
 * Owns: `reviewRow` — the row's classes and inner HTML for a DIFF, REMOVE_IMPORT, GUARDED,
 *   UNREADABLE (with or without readings to offer) or CONFLICT cell — and `guardedRowHtml`, the GUARDED one's own.
 * Does NOT own: which state a cell is in or what is ticked (`computeCellStates`, roster-review-states.js),
 *   why a GUARDED row recorded nothing (`guardCopy`, there), the entry control
 *   (roster-entry-control.js), the badges (`shiftDisplay` / `manualShiftDisplay`, operations-roster-upload.js,
 *   handed in), or any click — operations-roster-upload.js draws the row and wires it.
 * Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 * Tested by operations-roster-upload.test.mjs (`reviewRow`).
 *
 * Pure — a cell state in, markup out — and the reasoning for each row's
 * controls sits on the function that draws it.
 *
 * ── WHAT A ROW MAY NEVER DO ─────────────────────────────────────────────────────────────────────
 *
 * Show a default it does not have. A DIFF or REMOVE_IMPORT row's tick reads `chosen !== false`, so an
 * unticked row (a drifted member, an admin's skip, Christmas) is drawn unticked; a CONFLICT starts on "Keep
 * saved"; an UNREADABLE row with readings starts on NEITHER, because there is no safe default. The row draws
 * `chosen` — it never decides it.
 */

import { escapeHtml as esc } from './html-utils.js';
import { entryControlHtml, entryLeftAsRest, unreadableTag } from './roster-entry-control.js';
import { CHRISTMAS_NOTE, guardCopy, guardedWriteValue, heldByHand, swapQuestionApplies } from './roster-review-states.js';

/**
 * What a row is drawn from. `key` is `member|date`; `s` that cell's state; `dayName` / `dateStr` how the day is
 * named ("Mon", "2 Nov"); the two displays draw a value's badge (operations-roster-upload.js).
 * @typedef {{ key: string, s: import('./roster-review-states.js').CellState, date: string, dayName: string, dateStr: string,
 *           shiftDisplay: (shift: string, date?: string|null) => string,
 *           manualShiftDisplay: (s: { manualValue: string|null, manualType?: string|null }, date?: string|null) => string }} RowArgs
 */
/** One state's row: the classes it adds, and its inner HTML. @typedef {{ cls: string[], html: string }} RowDrawn */

/**
 * One review row: its classes and its inner HTML.
 * @param {RowArgs} a
 * @returns {{ className: string, html: string }}
 */
export function reviewRow(a) {
    const { cls, html } = drawRow(a);
    return { className: ['roster-change-row', ...cls].join(' '), html };
}

/** The row for the cell's state. @param {RowArgs} a @returns {RowDrawn} */
function drawRow(a) {
    const { key, s, date, dayName, dateStr, shiftDisplay } = a;
    if (s.state === 'DIFF') return diffRow(a);
    if (s.state === 'REMOVE_IMPORT') return removeImportRow(a);
    // Said / did / why, plus the rest-day swap question.
    if (s.state === 'GUARDED') return { cls: ['roster-change-guarded'],
        html: guardedRowHtml({ key, s, dayName, dateStr, badgeHtml: shiftDisplay(s.parsedShift, date), esc, heldDisplay: () => heldNow(a) }) };
    if (s.state === 'UNREADABLE') return s.options ? readingsRow(a, s.options) : unreadRow(a);
    return conflictRow(a);
}

/** WHAT THE DAY HOLDS NOW, wearing its badge, dated so a Sunday time reads as RDW on every row. @param {RowArgs} a */
const heldNow = ({ s, date, manualShiftDisplay }) => manualShiftDisplay(s, date);

/** Is a record saved on the day — one an answer would replace? @param {RowArgs['s']} s */
const holdsRecord = (s) => !!s.manualId && s.manualValue != null;

/** The day a row is about. @param {RowArgs} a */
const dayHtml = ({ dayName, dateStr }) => `<div class="roster-chg-day">
                <span class="roster-day-abbr">${dayName}</span>
                <span class="roster-day-date">${dateStr}</span>
            </div>`;

/**
 * A ticked row, DIFF or REMOVE_IMPORT: the tick, the day, from → to with an optional note, and what Save does.
 * @param {RowArgs} a
 * @param {{ tickLabel: string, from: string, to: string, note: string, act: string }} row  `note` '' for none; the rest is markup
 * @returns {RowDrawn}
 */
function tickedRow(a, { tickLabel, from, to, note, act }) {
    const approved = a.s.chosen !== false;
    return { cls: ['roster-change-diff', ...(approved ? [] : ['is-skipped'])], html: `
            <button type="button" class="roster-tick${approved ? '' : ' off'}" data-key="${esc(a.key)}" aria-pressed="${approved}" aria-label="${tickLabel}">${approved ? '✓' : ''}</button>
            ${dayHtml(a)}
            <div class="roster-chg-vals">
                <span class="roster-from-val">${from}</span>
                <span class="roster-to-val"><span class="roster-arrow" aria-hidden="true">→</span>${to}</span>
                ${note && `<span class="roster-remove-note">${note}</span>`}
            </div>
            ${act}` };
}

/** @param {RowArgs} a */
function diffRow(a) {
    const { s, date, shiftDisplay } = a;
    // FROM IS WHAT THE DAY HOLDS NOW: an earlier upload's entry when there is one — the row then says
    // so, as "Back to normal" does — else the base roster's day.
    const replacesUpload = holdsRecord(s);
    return tickedRow(a, {
        tickLabel: 'Save this change',
        from: replacesUpload ? heldNow(a) : shiftDisplay(s.baseShift, date),
        to: shiftDisplay(s.displayShift ?? s.parsedShift, date),
        note: s.christmas ? CHRISTMAS_NOTE : replacesUpload ? 'Replaces an earlier upload’s entry' : '',
        act: '<span class="roster-act act-update">Update</span>',
    });
}

/** A stale previous PDF import whose day now matches the base roster. Approving DELETES the stale override (writes
 *  nothing) so it can't mask a future base change. From = the currently-saved import value, to = the base it now
 *  matches. @param {RowArgs} a */
function removeImportRow(a) {
    return tickedRow(a, {
        tickLabel: 'Remove the earlier upload’s entry',
        from: heldNow(a),
        to: a.shiftDisplay(a.s.baseShift, a.date),
        note: a.s.christmas ? CHRISTMAS_NOTE : 'Earlier upload’s entry — this roster shows the normal day',
        act: '<span class="roster-act act-clear">Back to normal</span>',
    });
}

/**
 * What both UNREADABLE rows share.
 * @param {RowArgs} a @param {string} enterIdle  the entry button's words until a shift is entered
 */
function unreadableParts(a, enterIdle) {
    const { key, s, date } = a;
    const entered = s.chosen === 'entered';
    // The tag, and the "couldn't read" tint only while the tag says so: one rule with the patch that follows
    // every keystroke (`unreadableTag`), so a row redrawn after a refused Save keeps its answer.
    const tag = unreadableTag(s);
    return {
        cls: tag.cls === 'act-read' ? ['roster-change-unreadable'] : [],
        tag: `<span class="roster-act ${tag.cls}">${tag.text}</span>`,
        // THE SAVED RECORD AN ANSWER REPLACES IS SHOWN, whoever wrote it: an earlier upload's entry is what
        // the Calendar shows today, and Save deletes it — it is not only a hand-made one at stake.
        saved: holdsRecord(s) ? `<div class="roster-cb-opt">
                    <span class="roster-cb-lab">Saved</span>
                    <span class="roster-cv-manual">${heldNow(a)}</span>
                </div>` : '',
        enterBtn: `<button type="button" class="roster-choice-btn roster-choice-btn--enter ${entered ? 'is-chosen' : ''}${s.draft?.open ? ' is-open' : ''}" data-key="${esc(key)}" data-opt="enter" data-idle="${enterIdle}" data-done="Entered — change it" aria-pressed="${entered}">${entered && s.entered ? 'Entered — change it' : enterIdle}</button>`,
        control: s.draft?.open ? entryControlHtml(key, s, date) : '',
    };
}

/**
 * UNREADABLE, WITH READINGS: the two reads disagreed and we know BOTH — offer them rather than a dead end (owner
 * decision: "there is no way to choose the correct option from the results screen"). Same control as a CONFLICT
 * row, with one difference that matters: there is no safe default here, so it starts on NEITHER. `chosen` stays
 * null until the admin picks, and null writes nothing.
 * @param {RowArgs} a @param {NonNullable<RowArgs['s']['options']>} options @returns {RowDrawn}
 */
function readingsRow(a, options) {
    const { key, s, date, shiftDisplay } = a;
    const parts = unreadableParts(a, 'Neither — enter it');
    const picked = typeof s.chosen === 'number' ? s.chosen : -1;
    const skipping = picked < 0 && s.chosen !== 'entered';
    return { cls: parts.cls, html: `
            <div class="roster-choicebox">
                <div class="roster-cb-day">
                    ${dayHtml(a)}
                    ${parts.tag}
                </div>
                ${parts.saved}
                <div class="roster-pick" role="group" aria-label="Choose the correct value">
                    ${options.map((o, i) => `<button type="button" class="roster-choice-btn ${picked === i ? 'is-chosen' : ''}" data-key="${esc(key)}" data-opt="${i}" aria-pressed="${picked === i}">${shiftDisplay(o.display, date)}</button>`).join('')}
                    <button type="button" class="roster-choice-btn roster-choice-btn--skip ${skipping ? 'is-chosen' : ''}" data-key="${esc(key)}" data-opt="skip" aria-pressed="${skipping}">Skip</button>
                    ${parts.enterBtn}
                </div>
                ${parts.control}
            </div>` };
}

/** What an unread cell's note says: how it was answered, or what to do. @param {RowArgs['s']} s */
function unreadNote(s) {
    if (s.chosen === 'entered' && s.entered) return '\u2713 you entered the shift below';
    return entryLeftAsRest(s) ? 'a rest day \u2014 nothing is recorded' : 'check the paper roster, or enter it below';
}

/**
 * UNREADABLE, WITH NO READINGS TO OFFER: the cell couldn't be parsed. No tick, and nothing is written unless the
 * admin enters the day below (roster-entry-control.js).
 *
 * The head keeps the ordinary day/value pairing side by side; the ROW becomes a column so the entry control sits
 * underneath at full width. Without the wrapper the row's own flex made the pills a ~90px vertical column (measured
 * on a screenshot; the source reads fine).
 * @param {RowArgs} a @returns {RowDrawn}
 */
function unreadRow(a) {
    const parts = unreadableParts(a, 'Enter the shift');
    return { cls: [...parts.cls, 'roster-change-row--stacked'], html: `
            <div class="roster-unread-head">
                ${dayHtml(a)}
                ${parts.tag}
                <div class="roster-chg-vals">
                    ${a.shiftDisplay(a.s.parsedShift)}
                    <span class="roster-remove-note">${unreadNote(a.s)}</span>
                </div>
            </div>
            ${parts.saved}
            ${parts.enterBtn}
            ${parts.control}` };
}

/**
 * CONFLICT — you already recorded something that differs from the new roster. Defaults to keeping yours
 * (chosen='manual', writes nothing); "Use new roster" switches to chosen='pdf'. The labels are plain words, but the
 * data-pick values stay 'manual'/'pdf', which the save path reads.
 * @param {RowArgs} a @returns {RowDrawn}
 */
function conflictRow(a) {
    const { key, s, date, shiftDisplay } = a;
    const usesPDF = s.chosen === 'pdf';
    const pick = (/** @type {string} */ value, /** @type {boolean} */ on, /** @type {string} */ label) =>
        `<button type="button" class="roster-choice-btn ${on ? 'is-chosen' : ''}" data-key="${esc(key)}" data-pick="${value}" aria-pressed="${on}">${label}</button>`;
    return { cls: ['roster-change-conflict'], html: `
            <div class="roster-choicebox">
                <div class="roster-cb-day">
                    ${dayHtml(a)}
                    <span class="roster-act act-choice">Your choice</span>
                </div>
                <div class="roster-cb-opt">
                    <span class="roster-cb-lab">Saved</span>
                    <span class="roster-cv-manual${usesPDF ? ' cv-dim' : ''}">${heldNow(a)}</span>
                </div>
                <div class="roster-cb-opt">
                    <span class="roster-cb-lab">New roster</span>
                    <span class="roster-cv-pdf${usesPDF ? '' : ' cv-dim'}">${shiftDisplay(s.displayShift ?? s.parsedShift, date)}</span>
                </div>
                <div class="roster-pick" role="group" aria-label="Resolve conflict">
                    ${pick('manual', !usesPDF, 'Keep saved')}
                    ${pick('pdf', usesPDF, 'Use new roster')}
                </div>
            </div>` };
}

/**
 * The inner HTML of a GUARDED review row. Pure, so the markup the admin answers is tested beside the
 * rule it asks about.
 *
 * THE TAG RIDES IN THE DAY LINE, AND WHAT THE ROSTER SAID GETS A LINE OF ITS OWN (the "Your choice"
 * card's shape) — a three-column row overlapped on a phone with large text.
 *
 * WHAT IS SAVED NOW WEARS ITS BADGE: `heldDisplay` is the review's `manualShiftDisplay`, which
 * restores the 💼 RDW badge a stored rest-day-working shift loses (its value is the bare time), so "Saved
 * now" never shows a saved RDW as a plain shift, or a code such as `RD` or `TRG`. Without it, the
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
    const clearing = !recording && !!held && s.chosen === 'free' && !heldByHand(s);
    const btn = (/** @type {string} */ v, /** @type {boolean} */ on, /** @type {string} */ label) =>
        `<button type="button" class="roster-choice-btn${on ? ' is-chosen' : ''}" data-key="${esc(key)}" data-swap="${v}" aria-pressed="${on}">${label}</button>`;
    return `
        <div class="roster-cb-day">
            <div class="roster-chg-day"><span class="roster-day-abbr">${dayName}</span><span class="roster-day-date">${dateStr}</span></div>
            <span class="roster-act ${recording ? 'act-update' : clearing ? 'act-clear' : 'act-none'}">${recording ? 'Will record' : clearing ? 'Will clear' : held ? 'Kept as saved' : 'Not recorded'}</span>
        </div>
        <div class="roster-guard-said"><span class="roster-guard-lab">Roster</span><span class="roster-guard-val${recording ? ' is-recorded' : ''}">${badgeHtml}</span></div>
        ${held ? `<div class="roster-guard-said roster-guard-held"><span class="roster-guard-lab">Saved now</span><span class="roster-guard-val">${heldDisplay ? heldDisplay(s) : esc(held === 'SICK' ? 'Absent' : held)}</span></div>` : ''}
        <p class="roster-guard-note">${guardCopy(s.guarded, asks, !!s.christmas, heldByHand(s))}</p>
        ${asks ? `<div class="roster-pick roster-guard-pick" role="group" aria-label="Was this a swapped working day?">
            ${btn('yes', s.chosen === 'swapped', 'Swapped \u2014 record it')}${btn('no', s.chosen === 'free', 'Rest day \u2014 leave it')}
        </div>` : ''}`;
}
