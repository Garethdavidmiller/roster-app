// @ts-check
/**
 * roster-entry-control.js — answering an unreadable roster cell where the question is asked.
 *
 * Owns: the type-pill + times editor under an UNREADABLE review row, and the one rule about when a half-finished entry
 *   becomes a value.
 * Does NOT own: what an unreadable cell IS (roster-review-states.js), the value grammar (`manualCellValue`,
 *   override-utils.js) or the guards (`normaliseCellValue`, roster-cell-rules.js).
 * Read first: `.claude/rules/roster-import.md` — the import's whole contract.
 *
 * ── WHY IT EXISTS ── Real rosters hold cells like `SEE MANAGER`, which no parser will ever read as a shift. Without
 * this such a cell is a DEAD END: finish the review, go to Admin, and remember the person and the day.
 *
 * ── THE THREE RULES ──
 * 1. **The pills are generated from `PILL_TYPES`**, so this control and Change a Shift cannot drift apart. That
 *    includes `other`: its `FLAVOUR[" RDW"][" HH:MM-HH:MM"]` grammar arrives with the week editor's sub-controls,
 *    generated from `OTHER_FLAVOURS` and composed by `composeOtherValue`. Spare is the one flavour not offered here: it
 *    is its own override type, not an Other flavour (owner decision).
 * 2. **Sunday exclusions are consulted, never restated.** `isForbiddenOnSunday` is the list; it has seven numbered
 *    enforcement layers already and an eighth copy is how one of them goes stale.
 * 3. **An entry passes the guards a parsed value passes.** `commitEntry` composes through `manualCellValue` and then
 *    `normaliseCellValue`, so entering a value can never be a route to write something the parsed path would have
 *    refused.
 *
 * ── WHY THE TIMES ARE TEXT AND NOT `<input type="time">` ── Chromium renders `type="time"` from the OS format
 * settings, not the page (measured: `06:00 AM` even with `navigator.language` forced to `en-GB`). Every other time here
 * is 24-hour, so a 12-hour box where the admin TYPES is ambiguous.
 *
 * Text does not weaken the guard: `manualCellValue` requires a REAL clock time in both boxes, so a half-typed or
 * impossible time writes nothing. It must SAY so instead: the hint under the boxes, which `patchEntryRow` keeps true as
 * the admin types, because a re-render would destroy the field being typed into.
 */

import { isChristmasRD } from './roster-data.js';
import { isSunday, parseISODate } from './date-format.js';
import { escapeHtml as esc } from './html-utils.js';
import { TYPES, PILL_TYPES } from './admin-shift-types.js';
import { manualCellValue, isForbiddenOnSunday, composeOtherValue, isRestShift, OTHER_FLAVOURS } from './override-utils.js';
import { normaliseCellValue, isZeroLengthRange } from './roster-cell-rules.js';
import { unreadableTagClass, restOverRest, answerIsBase } from './roster-review-states.js';

/** @typedef {import('./roster-review-states.js').CellState} CellState */
/** @typedef {import('./roster-review-states.js').EntryDraft} EntryDraft */

/** What the hint under the time boxes says, in both of its states. */
const HINT_DONE = '\u2713 this day will be saved';
const HINT_TODO = 'Enter both times in 24-hour form, e.g. 06:20';
/** An Other day with no flavour yet. (Its times are optional.) */
const HINT_FLAVOUR = 'Choose the kind of Other day above.';
/**
 * The two questions, STATED on screen, not only in an `aria-label`: the second group must read as a narrowing of the
 * first, not a competing row of equals.
 */
const Q_TYPE = 'What kind of day was it?';
const Q_OTHER = 'Which kind of Other day?';
/**
 * AN ABSENCE ENTERED ON A BASE REST DAY IS ASKED ABOUT, never rewritten. The rest-day guard turns it into RD: right for
 * a real rest day, wrong for a swapped week, where Save would write a Rest Day over any record already on the day. The
 * same question and answers as a GUARDED row: only "Swapped" writes, as covering a swapped-in working day. LEAVE there
 * is not guarded (owner decision: it is leave, and counts), so it asks nothing (.claude/rules/roster-import.md → the
 * `GUARDED` row).
 */
const Q_SWAP = 'A rest day on the base roster. Was it a swapped working day?';
const HINT_SWAP_ASK = 'Answer the question above \u2014 nothing is saved for this day until you do.';
const HINT_SWAP_YES = '\u2713 this day will be saved, as a swapped working day';
const HINT_SWAP_NO  = 'A rest day \u2014 nothing will be recorded for this day.';
/** Leave or an absence on 25 or 26 December from 2026 is never asked about and never recorded: the app's Christmas
 *  leave decides those days (owner decision). */
const HINT_CHRISTMAS = 'The app\u2019s Christmas leave decides 25 and 26 December \u2014 nothing is recorded for this day.';
/** A rest day entered where the base roster already rests is no record at all (`restOverRest`). */
const HINT_REST_AS_BASE = '\u2713 A rest day on the base roster too \u2014 nothing new is recorded for this day.';
/** …and so is any entry equal to the base roster's own day (`answerIsBase`). */
const HINT_SAME_AS_BASE = '\u2713 The same as the base roster \u2014 nothing new is recorded for this day.';

/**
 * An UNREADABLE row's tag — its words and style — from its state. ONE rule for the first draw (roster-review-rows.js)
 * and every patch after it (`patchEntryRow`), so a row redrawn after a refused Save keeps its answer. "Couldn’t read"
 * is the only one the row is TINTED for.
 * @param {CellState|undefined} st @returns {{ text: string, cls: 'act-choice'|'act-read'|'act-none' }}
 */
export function unreadableTag(st) {
    if (st?.chosen === 'entered' && st.entered) return { text: 'Your entry', cls: 'act-choice' };
    if (entryLeftAsRest(st)) return { text: 'Not recorded', cls: 'act-none' };
    return unreadableTagClass(st) === 'act-choice' ? { text: 'Your choice', cls: 'act-choice' } : { text: 'Couldn’t read', cls: 'act-read' };
}

/**
 * The in-place "enter it myself" control for an unreadable cell. Both groups state their question on screen, and so are
 * the reasons a control is locked (a Sunday, a rest day): never in `title`, which a phone never shows.
 * @param {string} key @param {CellState} s @param {string} date
 */
export function entryControlHtml(key, s, date) {
    const d = s.draft || { type: null, from: '', to: '' };
    const sun = isSunday(date);
    // 25 and 26 December can never be Other days (owner decision), so the pill is not offered.
    const xmas = isChristmasRD(parseISODate(date));
    const pills = PILL_TYPES.map(t => {
        const off = (sun && isForbiddenOnSunday(t)) || (xmas && t === 'other');
        return `<button type="button" class="roster-entry-pill${d.type === t ? ' is-on' : ''}"
            data-key="${esc(key)}" data-entry-type="${t}" aria-pressed="${d.type === t}"
            ${off ? 'disabled' : ''}>${esc(TYPES[t].pill)}</button>`;
    }).join('');
    // The note names what is LEFT on a Sunday, read from `isForbiddenOnSunday` (rule 2): naming what is refused would
    // be one more copy of the list.
    const sunNote = !sun ? '' : `<p class="roster-entry-sunday">Only ${
        esc(PILL_TYPES.filter(t => !isForbiddenOnSunday(t)).map(t => TYPES[t].pill).join(' and '))
    } can be recorded on a Sunday — Sunday work is always Rest Day Working (RDW).</p>`;
    const isOther   = d.type === 'other';
    const needsTime = d.type === 'shift' || d.type === 'rdw' || isOther;
    const baseIsRd  = isRestShift(s.baseShift);
    // An Other day's value is a GRAMMAR, so it needs the week editor's sub-controls (rule 1).
    const otherOpts = !isOther ? '' : `<div class="roster-entry-other">
            <p class="roster-entry-q roster-entry-q--sub">${Q_OTHER}</p>
            <div class="roster-entry-flavours" role="group" aria-label="Type of day">
                ${Object.entries(OTHER_FLAVOURS).map(([k, f]) =>
                    `<button type="button" class="roster-entry-flavour${d.flavour === k ? ' is-on' : ''}"
                        data-key="${esc(key)}" data-entry-flavour="${k}" aria-pressed="${d.flavour === k}">${esc(f.full)}</button>`).join('')}
            </div>
            <label class="roster-entry-rdw"><input type="checkbox" class="roster-entry-rdw-cb" data-key="${esc(key)}"
                ${(d.rdw || baseIsRd) ? 'checked' : ''}${baseIsRd ? ' disabled' : ''}> Rest Day Working${
                baseIsRd ? '<span class="roster-entry-lock">(automatic on a rest day)</span>' : ''}</label>
        </div>`;
    // Only while the draft is an absence on a base rest day, which the guard would otherwise rewrite to RD.
    const asksSwap = !!d.type && draftAsksSwap(d, s);
    const swapBtn = (/** @type {string} */ v, /** @type {string} */ label) =>
        `<button type="button" class="roster-entry-swap-btn${d.swap === v ? ' is-on' : ''}"
            data-key="${esc(key)}" data-entry-swap="${v}" aria-pressed="${d.swap === v}">${label}</button>`;
    const swapQ = !asksSwap ? '' : `<div class="roster-entry-swap">
            <p class="roster-entry-q roster-entry-q--sub">${Q_SWAP}</p>
            <div class="roster-entry-swap-btns" role="group" aria-label="Was it a swapped working day?">
                ${swapBtn('yes', 'Swapped \u2014 record it')}${swapBtn('no', 'Rest day \u2014 leave it')}
            </div>
        </div>`;
    return `<div class="roster-entry" data-key="${esc(key)}">
        <p class="roster-entry-q">${Q_TYPE}</p>
        <div class="roster-entry-pills" role="group" aria-label="Choose the shift type">${pills}</div>
        ${sunNote}
        ${otherOpts}
        ${swapQ}
        ${needsTime ? `<div class="roster-entry-times">
            <input type="text" class="roster-entry-time" data-key="${esc(key)}" data-part="from"
                   value="${esc(d.from)}" inputmode="numeric" maxlength="5" placeholder="HH:MM"
                   autocomplete="off" aria-label="Start time (24-hour, HH:MM)">
            <span class="roster-entry-dash" aria-hidden="true">–</span>
            <input type="text" class="roster-entry-time" data-key="${esc(key)}" data-part="to"
                   value="${esc(d.to)}" inputmode="numeric" maxlength="5" placeholder="HH:MM"
                   autocomplete="off" aria-label="End time (24-hour, HH:MM)">
        </div>` : ''}
        ${d.type ? `<p class="roster-entry-hint">${esc(entryHint(d, s))}</p>` : ''}
    </div>`;
}


/**
 * The cell key is `member|YYYY-MM-DD`, and a roster name can hold no `|`, so the date is the tail.
 * @param {string} key @returns {string} ISO date
 */
function isoFromKey(key) {
    return key.slice(key.lastIndexOf('|') + 1);
}

/**
 * Re-draw ONE row's entry control, leaving the rest of the review alone: `renderReviewTable` replaces the list
 * outright, so the scroll position clamps and one tap throws the reader back to the top of a long review.
 * @param {Element} rowEl the `.roster-change-row` @param {string} key @param {CellState} st its cell state
 */
export function redrawEntry(rowEl, key, st) {
    const el = rowEl?.querySelector('.roster-entry');
    if (!el) return;
    // FOCUS SURVIVES THE REDRAW. The pressed control is one of the elements replaced, so a keyboard or switch user's
    // focus would fall to the body on every press. The same control is found again by what it IS: its type, flavour or
    // answer.
    const active = /** @type {HTMLElement|null} */ (el.ownerDocument?.activeElement ?? null);
    const was = active && el.contains(active) ? active : null;
    const same = !was ? '' : ['data-entry-type', 'data-entry-flavour', 'data-entry-swap']
        .filter(a => was.hasAttribute(a)).map(a => `[${a}="${was.getAttribute(a)}"]`).join('')
        || (was.classList.contains('roster-entry-rdw-cb') ? '.roster-entry-rdw-cb' : '');
    el.outerHTML = entryControlHtml(key, st, isoFromKey(key));
    if (was) /** @type {HTMLElement|null} */ ((same && rowEl.querySelector(`.roster-entry ${same}`))
        || rowEl.querySelector('.roster-choice-btn--enter'))?.focus();
}

/**
 * Open or close a row's entry control, in place: after the whole pick GROUP on a row that offers readings, else after
 * the button, matching where the review's own render puts it.
 *
 * @param {Element} rowEl the `.roster-change-row` @param {Element} btn the pressed button
 * @param {string} key @param {CellState} st its cell state @param {boolean} open
 */
export function toggleEntry(rowEl, btn, key, st, open) {
    const already = rowEl?.querySelector('.roster-entry');
    if (!open) { already?.remove(); }
    else if (!already) {
        const group  = btn.closest('.roster-pick');
        const anchor = (group && rowEl?.contains(group)) ? group : btn;
        anchor.insertAdjacentHTML('afterend', entryControlHtml(key, st, isoFromKey(key)));
    }
    btn.classList.toggle('is-open', open);
}

/**
 * Keep a row honest while the admin types. The keystroke path does NOT re-render, which would destroy the input being
 * typed into, so without this the row would read "couldn't read" after the summary above had counted the entry.
 * @param {Element|null|undefined} rowEl @param {boolean} done
 * @param {CellState} [st] the cell state — pass it and the hint speaks for ANY draft, not just a timed one
 */
export function patchEntryRow(rowEl, done, st) {
    if (!rowEl) return;
    // One rule for both row shapes (`unreadableTagClass`, owner-approved). A row whose READING is picked stays a
    // decision while a half-finished entry is open beside it, so its words must say so too.
    const tag = st ? unreadableTag(st) : (done ? { text: 'Your entry', cls: 'act-choice' } : { text: 'Couldn’t read', cls: 'act-read' });
    const left = entryLeftAsRest(st);
    const act = rowEl.querySelector('.roster-act');
    if (act) {
        act.textContent = tag.text;
        for (const c of /** @type {const} */ (['act-choice', 'act-read', 'act-none'])) act.classList.toggle(c, tag.cls === c);
    }
    const note = rowEl.querySelector('.roster-remove-note');
    if (note) note.textContent = done
        ? '\u2713 you entered the shift below'
        : left ? 'a rest day \u2014 nothing is recorded' : 'check the paper roster, or enter it below';
    // The button's own words, authored beside the row that owns them: an options row's says "Neither — enter it" and
    // must not rename itself while the admin has it open.
    const btn = /** @type {HTMLElement|null} */ (rowEl.querySelector('.roster-choice-btn--enter'));
    if (btn) {
        btn.textContent = done
            ? (btn.dataset.done || 'Entered — change it')
            : (btn.dataset.idle || 'Enter the shift');
        btn.classList.toggle('is-chosen', done);
        btn.setAttribute('aria-pressed', String(done));
    }
    // ONE function decides this line, from the state: this runs AFTER `redrawEntry`, and a constant would overwrite its
    // "choose the kind of Other day".
    const hint = rowEl.querySelector('.roster-entry-hint');
    if (hint) hint.textContent = st ? entryHint(st.draft || {}, st) : (done ? HINT_DONE : HINT_TODO);
    rowEl.classList.toggle('roster-change-unreadable', tag.cls === 'act-read');
}

/**
 * Paint an UNREADABLE row's controls from its state — every one of them, by the render's own rules. All four paths that
 * change the row (a press in the editor, a keystroke, a picked reading, Skip) call it, so the lit buttons never fall
 * out of step with what Save writes.
 *
 * A reading is lit when it is the answer; Skip when nothing is; the enter button when the entry is, and marked open
 * while its editor is. A closed editor leaves the row.
 * @param {Element|null|undefined} rowEl the `.roster-change-row` @param {CellState|undefined} st its cell state
 */
export function paintUnreadableRow(rowEl, st) {
    if (!rowEl || !st) return;
    const picked = typeof st.chosen === 'number' && !!st.options?.[st.chosen];
    const entered = st.chosen === 'entered' && !!st.entered;
    rowEl.querySelectorAll('.roster-pick .roster-choice-btn[data-opt]').forEach(b => {
        const opt = /** @type {HTMLElement} */ (b).dataset.opt;
        if (opt === 'enter') return;   // patchEntryRow's, below
        const on = opt === 'skip' ? !picked && !entered : picked && Number(opt) === st.chosen;
        b.classList.toggle('is-chosen', on);
        b.setAttribute('aria-pressed', String(on));
    });
    if (!st.draft?.open) rowEl.querySelector('.roster-entry')?.remove();
    rowEl.querySelector('.roster-choice-btn--enter')?.classList.toggle('is-open', !!st.draft?.open);
    patchEntryRow(rowEl, entered, st);
}

/**
 * What a draft AMOUNTS TO: the parsed-roster value, or null with the reason it is not one. Neither grammar is written
 * here.
 * @param {EntryDraft} d the draft @param {CellState} st the cell state @returns {{ value: string|null, error: string }}
 */
function draftValue(d, st) {
    if (d.type !== 'other') {
        const value = d.type ? manualCellValue(d.type, d.from, d.to) : null;
        // Equal times read as 24 hours everywhere downstream and the save path drops them silently, so refuse here,
        // where the admin can see why. (composeOtherValue does so for the Other branch.)
        if (value && isZeroLengthRange(value)) return { value: null, error: 'start and end times are the same' };
        return { value, error: '' };
    }
    const r = composeOtherValue({
        flavour: d.flavour, rdwTicked: d.rdw, baseIsRd: isRestShift(st.baseShift), start: d.from, end: d.to,
    });
    return { value: r.value ?? null, error: r.error ?? '' };
}

/**
 * The line under the boxes. It must never say "will be saved" over a draft that would not be. PLAIN text: the markup
 * site escapes it, and `patchEntryRow` writes it as text.
 *  @param {EntryDraft} d @param {CellState} st @returns {string}
 */
function entryHint(d, st) {
    const { value, error } = draftValue(d, st);
    if (value && st?.christmas && draftRestGuarded(d, st)) return HINT_CHRISTMAS;
    if (value && draftAsksSwap(d, st)) return d.swap === 'yes' ? HINT_SWAP_YES : d.swap === 'no' ? HINT_SWAP_NO : HINT_SWAP_ASK;
    if (value && restOverRest(value, st?.baseShift)) return HINT_REST_AS_BASE;
    if (value && answerIsBase(normaliseCellValue(value, st.baseShift, /** @type {string} */ (st.date)).display, st.baseShift, /** @type {string} */ (st.date))) return HINT_SAME_AS_BASE;
    if (value) return HINT_DONE;
    // `composeOtherValue`'s own "no flavour yet" message names Spare, which the week editor offers and this does not.
    if (!d.flavour && d.type === 'other') return HINT_FLAVOUR;
    if (error) return error.charAt(0).toUpperCase() + error.slice(1);
    return HINT_TODO;   // never an Other day: that always composes or names its error
}

/**
 * Apply a click inside the control to the draft, then commit it. Here because which sub-controls exist is this module's
 * business.
 * @param {HTMLElement} el the clicked element @param {CellState} st the cell state @returns {boolean} handled
 */
export function entryClick(el, st) {
    const d = { ...(st.draft || {}), open: true };
    const type = el.dataset?.entryType;
    const flav = el.dataset?.entryFlavour;
    const swap = el.dataset?.entrySwap;
    // A new type or flavour is a new question, so an earlier swap answer does not carry over.
    if (type !== undefined)      { d.type = d.type === type ? null : type; delete d.swap; }
    else if (flav !== undefined) { d.flavour = d.flavour === flav ? null : flav; delete d.swap; }
    else if (swap !== undefined) d.swap = swap === 'yes' ? 'yes' : 'no';
    else if (el.classList?.contains('roster-entry-rdw-cb')) d.rdw = !!/** @type {HTMLInputElement} */ (el).checked;
    else return false;
    st.draft = d;
    commitEntry(st);
    return true;
}

/**
 * Turn the in-progress draft into a committed entry, or into nothing, through the guards a parsed value gets (rule 3).
 * @param {CellState} s a cell state
 */
export function commitEntry(s) {
    const d = s.draft || {};
    const raw = draftValue(d, s).value;
    if (!raw) { s.entered = null; if (s.chosen === 'entered') s.chosen = null; return; }
    // An UNREADABLE row always carries its date (computeCellStates).
    const n = normaliseCellValue(raw, s.baseShift, /** @type {string} */ (s.date));
    // An absence on a base rest day: written only when answered "swapped", as covering a swapped-in working day
    // (`swapped` → replacedType at the save, as a GUARDED row's answer is). Unanswered or "rest day" writes nothing,
    // and nor does Christmas Day or Boxing Day (owner decision).
    if (n.guarded === 'rest-day') {
        if (d.swap === 'yes' && !s.christmas) { s.entered = { value: raw, display: raw, guarded: null, swapped: true }; s.chosen = 'entered'; }
        else { s.entered = null; if (s.chosen === 'entered') s.chosen = null; }
        return;
    }
    s.entered = n;
    s.chosen  = 'entered';
}

/** Would the rest-day guard rewrite this draft's value — an absence on a base rest day?
 *  @param {EntryDraft} d the draft @param {CellState} st the cell state @returns {boolean} */
function draftRestGuarded(d, st) {
    const { value } = draftValue(d, st);
    return !!value && normaliseCellValue(value, st.baseShift, /** @type {string} */ (st.date)).guarded === 'rest-day';
}

/** …and is the swapped-day question asked about it? Never on Christmas Day or Boxing Day.
 *  @param {EntryDraft} d the draft @param {CellState} st the cell state @returns {boolean} */
function draftAsksSwap(d, st) {
    return draftRestGuarded(d, st) && !st.christmas;
}

/**
 * Has the admin answered "Rest day — leave it" for this cell's entry, or entered leave or an absence on Christmas Day
 * or Boxing Day, which records nothing either? That is an answer ("Not recorded"), not a cell nobody could read, and
 * the summary stops counting it as one.
 * @param {CellState|undefined} st an UNREADABLE cell state @returns {boolean}
 */
export function entryLeftAsRest(st) {
    return !!st?.draft && draftRestGuarded(st.draft, st) && (!!st.christmas || st.draft.swap === 'no');
}
