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
 * controls sits beside the branch that draws it.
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
 * One review row: its classes and its inner HTML.
 * @param {{ key: string, s: import('./roster-review-states.js').CellState, date: string, dayName: string, dateStr: string,
 *           shiftDisplay: (shift: string, date?: string|null) => string,
 *           manualShiftDisplay: (s: { manualValue: string|null, manualType?: string|null }, date?: string|null) => string }} a
 *   `key` is `member|date`; `s` that cell's state; `dayName` / `dateStr` how the day is named ("Mon",
 *   "2 Nov"); the two displays draw a value's badge (operations-roster-upload.js).
 * @returns {{ className: string, html: string }}
 */
export function reviewRow({ key, s, date, dayName, dateStr, shiftDisplay, manualShiftDisplay }) {
    /** @type {string[]} */
    const cls = ['roster-change-row'];
    // WHAT THE DAY HOLDS NOW, wearing its badge, dated so a Sunday time reads as RDW on every row.
    const heldNow = (/** @type {typeof s} */ st) => manualShiftDisplay(st, date);
    // An UNREADABLE row's tag, and its "couldn't read" tint only while the tag says so: one rule with the
    // patch that follows every keystroke (`unreadableTag`), so a row redrawn after a refused Save keeps its answer.
    const tag = unreadableTag(s);
    const tagHtml = `<span class="roster-act ${tag.cls}">${tag.text}</span>`;
    // THE SAVED RECORD AN ANSWER REPLACES IS SHOWN, whoever wrote it: an earlier upload's
    // entry is what the Calendar shows today, and Save deletes it — it is not only a hand-made one at stake.
    const savedLine = s.manualId && s.manualValue != null ? `<div class="roster-cb-opt">
                    <span class="roster-cb-lab">Saved</span>
                    <span class="roster-cv-manual">${heldNow(s)}</span>
                </div>` : '';
    if (s.state === 'CONFLICT') cls.push('roster-change-conflict');
    else if (s.state === 'DIFF' || s.state === 'REMOVE_IMPORT') cls.push('roster-change-diff');
    /** @type {string} */ let html;   // every branch below draws one
    if (s.state === 'DIFF') {
        const approved = s.chosen !== false;
        if (!approved) cls.push('is-skipped');
        // FROM IS WHAT THE DAY HOLDS NOW: an earlier upload's entry when there is one — the row then says
        // so, as "Back to normal" does — else the base roster's day.
        const replacesUpload = !!s.manualId && s.manualValue != null;
        html = `
            <button type="button" class="roster-tick${approved ? '' : ' off'}" data-key="${esc(key)}" aria-pressed="${approved}" aria-label="Save this change">${approved ? '✓' : ''}</button>
            <div class="roster-chg-day">
                <span class="roster-day-abbr">${dayName}</span>
                <span class="roster-day-date">${dateStr}</span>
            </div>
            <div class="roster-chg-vals">
                <span class="roster-from-val">${replacesUpload ? heldNow(s) : shiftDisplay(s.baseShift, date)}</span>
                <span class="roster-to-val"><span class="roster-arrow" aria-hidden="true">→</span>${shiftDisplay(s.displayShift ?? s.parsedShift, date)}</span>
                ${s.christmas ? `<span class="roster-remove-note">${CHRISTMAS_NOTE}</span>`
                    : replacesUpload ? '<span class="roster-remove-note">Replaces an earlier upload’s entry</span>' : ''}
            </div>
            <span class="roster-act act-update">Update</span>`;
    } else if (s.state === 'REMOVE_IMPORT') {
        // A stale previous PDF import whose day now matches the base roster. Approving
        // DELETES the stale override (writes nothing) so it can't mask a future base change.
        // from = the currently-saved import value, to = the base it now matches.
        const approved = s.chosen !== false;
        if (!approved) cls.push('is-skipped');
        html = `
            <button type="button" class="roster-tick${approved ? '' : ' off'}" data-key="${esc(key)}" aria-pressed="${approved}" aria-label="Remove the earlier upload’s entry">${approved ? '✓' : ''}</button>
            <div class="roster-chg-day">
                <span class="roster-day-abbr">${dayName}</span>
                <span class="roster-day-date">${dateStr}</span>
            </div>
            <div class="roster-chg-vals">
                <span class="roster-from-val">${heldNow(s)}</span>
                <span class="roster-to-val"><span class="roster-arrow" aria-hidden="true">→</span>${shiftDisplay(s.baseShift, date)}</span>
                <span class="roster-remove-note">${s.christmas ? CHRISTMAS_NOTE : 'Earlier upload’s entry — this roster shows the normal day'}</span>
            </div>
            <span class="roster-act act-clear">Back to normal</span>`;
    } else if (s.state === 'GUARDED') {
        // Said / did / why, plus the rest-day swap question.
        cls.push('roster-change-guarded');
        html = guardedRowHtml({ key, s, dayName, dateStr, badgeHtml: shiftDisplay(s.parsedShift, date), esc, heldDisplay: heldNow });
    } else if (s.state === 'UNREADABLE' && s.options) {
        // The two reads disagreed and we know BOTH readings — offer them rather than a dead end (owner
        // decision: "there is no way to choose the correct option from the results screen"). Same control as a
        // CONFLICT row, with one difference that matters: there is no safe default here, so it starts on
        // NEITHER. `chosen` stays null until the admin picks, and null writes nothing.
        const picked = typeof s.chosen === 'number' ? s.chosen : -1;
        if (tag.cls === 'act-read') cls.push('roster-change-unreadable');
        html = `
            <div class="roster-choicebox">
                <div class="roster-cb-day">
                    <div class="roster-chg-day">
                        <span class="roster-day-abbr">${dayName}</span>
                        <span class="roster-day-date">${dateStr}</span>
                    </div>
                    ${tagHtml}
                </div>
                ${savedLine}
                <div class="roster-pick" role="group" aria-label="Choose the correct value">
                    ${s.options.map(/** @param {any} o @param {number} i */ (o, i) => `<button type="button" class="roster-choice-btn ${picked === i ? 'is-chosen' : ''}" data-key="${esc(key)}" data-opt="${i}" aria-pressed="${picked === i}">${shiftDisplay(o.display, date)}</button>`).join('')}
                    <button type="button" class="roster-choice-btn roster-choice-btn--skip ${picked < 0 && s.chosen !== 'entered' ? 'is-chosen' : ''}" data-key="${esc(key)}" data-opt="skip" aria-pressed="${picked < 0 && s.chosen !== 'entered'}">Skip</button>
                    <button type="button" class="roster-choice-btn roster-choice-btn--enter ${s.chosen === 'entered' ? 'is-chosen' : ''}${s.draft?.open ? ' is-open' : ''}" data-key="${esc(key)}" data-opt="enter" data-idle="Neither — enter it" data-done="Entered — change it" aria-pressed="${s.chosen === 'entered'}">${s.chosen === 'entered' && s.entered ? 'Entered — change it' : 'Neither — enter it'}</button>
                </div>
                ${s.draft?.open ? entryControlHtml(key, s, date) : ''}
            </div>`;
    } else if (s.state === 'UNREADABLE') {
        // No readings to offer: the cell couldn't be parsed. No tick, and nothing is written
        // unless the admin enters the day below (roster-entry-control.js).
        if (tag.cls === 'act-read') cls.push('roster-change-unreadable');
        cls.push('roster-change-row--stacked');
        // The head keeps the ordinary day/value pairing side by side; the ROW becomes a column so the entry
        // control sits underneath at full width. Without the wrapper the row's own flex made the pills a
        // ~90px vertical column (measured on a screenshot; the source reads fine).
        html = `
            <div class="roster-unread-head">
                <div class="roster-chg-day">
                    <span class="roster-day-abbr">${dayName}</span>
                    <span class="roster-day-date">${dateStr}</span>
                </div>
                ${tagHtml}
                <div class="roster-chg-vals">
                    ${shiftDisplay(s.parsedShift)}
                    <span class="roster-remove-note">${s.chosen === 'entered' && s.entered
                        ? '\u2713 you entered the shift below'
                        : entryLeftAsRest(s) ? 'a rest day \u2014 nothing is recorded' : 'check the paper roster, or enter it below'}</span>
                </div>
            </div>
            ${savedLine}
            <button type="button" class="roster-choice-btn roster-choice-btn--enter ${s.chosen === 'entered' ? 'is-chosen' : ''}${s.draft?.open ? ' is-open' : ''}" data-key="${esc(key)}" data-opt="enter" data-idle="Enter the shift" data-done="Entered — change it" aria-pressed="${s.chosen === 'entered'}">${s.chosen === 'entered' && s.entered ? 'Entered — change it' : 'Enter the shift'}</button>
            ${s.draft?.open ? entryControlHtml(key, s, date) : ''}`;
    } else {
        // CONFLICT — you already recorded something that differs from the new roster. Defaults to keeping
        // yours (chosen='manual', writes nothing); "Use new roster" switches to chosen='pdf'. The labels are
        // plain words, but the data-pick values stay 'manual'/'pdf', which the save path reads.
        const usesPDF = s.chosen === 'pdf';
        html = `
            <div class="roster-choicebox">
                <div class="roster-cb-day">
                    <div class="roster-chg-day">
                        <span class="roster-day-abbr">${dayName}</span>
                        <span class="roster-day-date">${dateStr}</span>
                    </div>
                    <span class="roster-act act-choice">Your choice</span>
                </div>
                <div class="roster-cb-opt">
                    <span class="roster-cb-lab">Saved</span>
                    <span class="roster-cv-manual${usesPDF ? ' cv-dim' : ''}">${heldNow(s)}</span>
                </div>
                <div class="roster-cb-opt">
                    <span class="roster-cb-lab">New roster</span>
                    <span class="roster-cv-pdf${usesPDF ? '' : ' cv-dim'}">${shiftDisplay(s.displayShift ?? s.parsedShift, date)}</span>
                </div>
                <div class="roster-pick" role="group" aria-label="Resolve conflict">
                    <button type="button" class="roster-choice-btn ${!usesPDF ? 'is-chosen' : ''}" data-key="${esc(key)}" data-pick="manual" aria-pressed="${!usesPDF}">Keep saved</button>
                    <button type="button" class="roster-choice-btn ${usesPDF ? 'is-chosen' : ''}" data-key="${esc(key)}" data-pick="pdf" aria-pressed="${usesPDF}">Use new roster</button>
                </div>
            </div>`;
    }
    return { className: cls.join(' '), html };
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
