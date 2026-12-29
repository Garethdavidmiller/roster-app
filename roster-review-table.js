// @ts-check
/**
 * roster-review-table.js — the roster review as it stands on the Operations page: drawn, answered, and what Save says.
 *
 * Owns: the list itself (the notes above it, a card for each person, every press and typed time in it), the badges a
 * review value wears, and the words and state of Save and of the button under it (`refresh`).
 * Does NOT own: reading the PDF, the safety read or the Save (operations-roster-upload.js); a cell's state, what a
 * control does to it, or what Save writes (roster-review-states.js); a row's markup (roster-review-rows.js); the entry
 * control (roster-entry-control.js); the day-drift verdict and its words (roster-alignment.js).
 *
 * READ FIRST: `.claude/rules/roster-import.md`. Every rule in it is there because a week was written onto the wrong days,
 * or nearly was.
 *
 * Tests: operations-roster-upload.test.mjs (the badges), operations-roster-upload-wiring.test.mjs and
 * e2e/operations-roster.spec.js (the review, pressed).
 */

import { getShiftBadge } from './roster-data.js';
import { DAY_NAMES, formatDayMonth, isSunday, parseISODate } from './date-format.js';
import { escapeHtml } from './html-utils.js';
import { parseOtherValue } from './override-utils.js';
import { shapeClockBoxInPlace, readClockBox, noteClockBoxBefore } from './clock-input.js';
import { paintUnreadableRow, commitEntry, redrawEntry, toggleEntry, entryClick, entryLeftAsRest } from './roster-entry-control.js';
import { isTimeRange, cellOf } from './roster-cell-rules.js';
import { RDW_PREFIX, isRdwEncoded, stripRdw, isUnknownEncoded, stripUnknown, reviewOutcome, outcomeHtml, personSummary, alignmentOf,
    pressTick, skipRow, answerSwap, pickReading, toggleEntryOpen, pickConflict } from './roster-review-states.js';
import { reviewRow } from './roster-review-rows.js';
import { formatDisplay } from './admin-period-dates.js';
import { driftCopy, stopCopy, geometryCopy, memberOnReview } from './roster-alignment.js';

/** @typedef {import('./roster-review-states.js').CellState} CellState */

/**
 * How a review row names its day: "Mon" and "2 Nov".
 * @param {string} date ISO @returns {{ dayName: string, dateStr: string }}
 */
function dayLabel(date) {
    const d = parseISODate(date);
    return { dayName: DAY_NAMES[d.getDay()], dateStr: formatDayMonth(d) };
}

/**
 * A DIFF or REMOVE_IMPORT row's tick, and its skipped dimming.
 * @param {Element} rowEl the `.roster-change-row` @param {boolean} on ticked
 */
function paintTick(rowEl, on) {
    const tick = rowEl.querySelector('.roster-tick');
    if (tick) {
        tick.classList.toggle('off', !on);
        tick.setAttribute('aria-pressed', String(on));
        tick.textContent = on ? '✓' : '';
    }
    rowEl.classList.toggle('is-skipped', !on);
}

/**
 * A CONFLICT row: the pressed button, and the value that will NOT be written dimmed.
 * @param {Element} rowEl the `.roster-change-row` @param {boolean} usesPDF "Use new roster" is the answer
 */
function paintConflict(rowEl, usesPDF) {
    rowEl.querySelectorAll('.roster-choice-btn[data-pick]').forEach(b => {
        const on = (/** @type {HTMLElement} */ (b).dataset.pick === 'pdf') === usesPDF;
        b.classList.toggle('is-chosen', on);
        b.setAttribute('aria-pressed', String(on));
    });
    rowEl.querySelector('.roster-cv-manual')?.classList.toggle('cv-dim', usesPDF);
    rowEl.querySelector('.roster-cv-pdf')?.classList.toggle('cv-dim', !usesPDF);
}

/**
 * Badge HTML (and the time, for worked shifts) for one shift value in the review. A worked shift on a Sunday renders
 * as RDW: Sundays are uncontracted, so it is overtime.
 * @param {string} shiftStr
 * @param {string|null} date       ISO date — detects a Sunday worked shift
 * @returns {string} HTML
 */
export function shiftDisplay(shiftStr, date = null) {
    if (isUnknownEncoded(shiftStr)) {
        // WHOSE WORDS. The server upper-cases a cell it cannot read before quoting it (`normaliseShift`), so a value
        // with a lower-case letter is a sentence the import wrote; quoted, it would read as text printed on the
        // roster.
        const said = stripUnknown(shiftStr);
        const words = /[a-z]/.test(said) ? escapeHtml(said) : `Read as “${escapeHtml(said)}”, which isn’t a shift the app knows`;
        return `<span class="review-shift-unreadable">⚠ ${words}</span>`;
    }
    if (isRdwEncoded(shiftStr)) {
        const time = stripRdw(shiftStr);
        return `${getShiftBadge('RDW')}<span class="review-shift-time">${escapeHtml(time)}</span>`;
    }
    // Other-family values show the RDW marker and any times: TRG against TRG RDW decides between "nothing to pay" and
    // the 8h RDW default.
    const _o = parseOtherValue(shiftStr);
    if (_o && (_o.rdw || _o.time)) {
        const detail = [_o.rdw ? 'RDW' : '', _o.time ?? ''].filter(Boolean).join(' ');
        return `${getShiftBadge(shiftStr)}<span class="review-shift-time">${escapeHtml(detail)}</span>`;
    }
    const isTime = isTimeRange(shiftStr);
    const sundayWorked = isTime && date !== null && isSunday(date);
    const badge = getShiftBadge(sundayWorked ? 'RDW' : shiftStr);
    return isTime
        ? `${badge}<span class="review-shift-time">${escapeHtml(shiftStr)}</span>`
        : badge;
}

/**
 * A stored MANUAL override value. A stored rdw's value is the bare time (the RDW-ness is in `type`), so it is
 * re-encoded, or a CONFLICT shows a saved RDW as a normal shift. DATED like every other value on the row, so a Sunday
 * time reads as RDW.
 * @param {{savedValue: string|null, savedType?: string|null}} s
 * @param {string|null} [date] ISO date of the row
 * @returns {string} HTML
 */
export function savedShiftDisplay(s, date = null) {
    const v = s.savedValue;
    if (s.savedType === 'rdw' && v && isTimeRange(v)) {
        return shiftDisplay(`${RDW_PREFIX}${v}`, date);
    }
    return shiftDisplay(/** @type {string} */ (v), date);
}

/** Did the PDF's own table place every day (functions/index.js, `gridRead`)? Then a second read would say the same.
 *  @param {{ crossCheck?: string }|null} parsed */
export const placedByTable = (parsed) => parsed?.crossCheck === 'not-applicable';

/**
 * The review's list and the two buttons under it. Nothing here reads or writes a record.
 * @param {object} page
 * @param {HTMLElement} page.changeList        where the review is drawn
 * @param {HTMLElement} page.outcomeEl         the line that sums up what Save will do
 * @param {HTMLButtonElement} page.applyBtn    Save
 * @param {HTMLButtonElement} page.cancelBtn   "Upload a different file", or on a refused read "Read the roster again"
 * @param {() => boolean} page.isSaving        a Save is sending: nothing here may hand Save back
 */
export function createReviewTable({ changeList, outcomeEl, applyBtn, cancelBtn, isSaving }) {
    let saveRefused = false;   // an earlier write is unconfirmed: the gate refuses this review's Save until a reload
    let refresh = () => {};    // the drawn review's own `refreshOutcome`, replaced by every draw

    /**
     * Draw the review: a card for each person with a row to show — a change, a question, or a day the app declined to
     * record.
     * @param {any} parsedResult
     * @param {Map<string, CellState>} cellStates  `computeCellStates`'s, which carries the read's verdict
     * @param {File|null} pdfFile  the file this review was READ from, not whatever is picked now
     */
    function draw(parsedResult, cellStates, pdfFile) {
        const { dates, parsed, weekEnding } = parsedResult;
        /**
         * A guarded row's inner HTML, through the SAME `reviewRow` as the first draw, so a redraw cannot lose what
         * the first one showed.
         * @param {string} key @param {CellState} s
         */
        const guardedInner = (key, s) => {
            const { date } = cellOf(key);
            return reviewRow({ key, s, date, ...dayLabel(date), shiftDisplay, savedShiftDisplay }).html;
        };

        // What "Save changes" will actually do, on the button and in the summary above the list, taken from the
        // Save's own writes (`reviewOutcome`, `outcomeHtml`).
        function refreshOutcome() {
            if (isSaving()) return;   // never re-arm Save while one is sending (lockForSave)
            const o = reviewOutcome(cellStates, entryLeftAsRest);
            // A refused read has no outcome to summarise: "Save 41 changes" would make a safety gate read as a
            // suggestion.
            if (o.blocked) {
                // REMOVED, not relabelled: "Read the roster again" on a disabled control looks like the way forward,
                // above the button that actually does it.
                applyBtn.hidden = true;
                applyBtn.disabled = true;
                cancelBtn.classList.add('roster-cancel-btn--primary');
                cancelBtn.textContent = placedByTable(parsedResult) ? 'Upload a different file' : 'Read the roster again';
                outcomeEl.hidden = true;
                outcomeEl.innerHTML = '';
                return;
            }
            applyBtn.hidden = false;
            cancelBtn.classList.remove('roster-cancel-btn--primary');
            cancelBtn.textContent = 'Upload a different file';
            const writes = o.updates + o.clears;
            applyBtn.disabled    = writes === 0 || saveRefused;
            applyBtn.textContent = saveRefused ? 'Save changes'
                : writes === 0 ? 'Nothing to save' : `Save ${writes} change${writes !== 1 ? 's' : ''}`;
            const html = outcomeHtml(o);
            outcomeEl.hidden = !html;
            outcomeEl.innerHTML = html;
        }
        refresh = refreshOutcome;
        saveRefused = false;

        changeList.innerHTML = '';

        // ── The original roster ──
        // Two silent traps. (1) The button is DELEGATED: its own listener would not survive the clone at the foot of
        // this function (`cloneNode` copies no listeners). (2) It DOWNLOADS: a `blob:` document inherits this page's
        // `object-src 'none'`, which blocks Chrome's PDF embed, so a tab opened on it paints blank. Admitting `blob:`
        // to `object-src` was declined (owner decision): a permanent relaxation on every page for one button.
        if (pdfFile) {
            // In parts, so Satin can draw it as a file's row (owner decision). The 📄 is not read aloud.
            changeList.insertAdjacentHTML('beforeend', `<button type="button" class="roster-download-pdf">`
                + `<span class="rdp-icon" aria-hidden="true">📄</span> <span class="rdp-name">Download the original roster</span> `
                + `<span class="rdp-file">${escapeHtml(pdfFile.name)}</span></button>`);
        }

        // ── What the admin must check by eye ── one amber line each, above the list. The server sends a field only once
        // its deployed copy knows it, so one it did not send says nothing.
        /** @param {string} html */
        const warn = (html) => {
            const note = document.createElement('div');
            note.className = 'roster-crosscheck-note note-box note-box--amber';
            note.setAttribute('role', 'status');
            note.innerHTML = `<span aria-hidden="true">⚠</span> ${html}`;
            changeList.appendChild(note);
        };
        // THE SHEET'S OWN WEEK COULD NOT BE READ (functions/roster-week-heading.js; owner, 25 Dec 2026). Every date below
        // comes from the week chosen on the form, and a whole week out looks right on every row.
        if (parsedResult.sheetWeek === 'unread') warn(`The week printed on this roster couldn’t be read. Check the PDF is for the week ending ${formatDisplay(weekEnding)}.`);
        // The server's column cross-check FAILS OPEN when the AI omits columnScan, and the reduced confidence must not be
        // invisible. 'not-applicable': the grid placed every day, so there is nothing to double-check.
        // NEVER NAME THE MECHANISM: the column check is not independent (the same model, PDF and call; it agrees with the
        // row read precisely when the row read is wrong). Say what the ADMIN must do.
        if (parsedResult.crossCheck && parsedResult.crossCheck !== 'complete' && parsedResult.crossCheck !== 'not-applicable') {
            warn(parsedResult.crossCheck === 'unavailable'
                ? 'These days couldn’t be double-checked automatically — compare each one with the PDF before saving, or read the roster again.'
                : 'Some days couldn’t be double-checked automatically, and the app can’t say which — compare every day below with the PDF before saving.');
        }
        // ── Missing-member note ──
        // Every member of this roster type the server found no row for: a dropped row is invisible in the list below.
        // Advisory; it could be a genuine absence.
        if (Array.isArray(parsedResult.missingMembers) && parsedResult.missingMembers.length) {
            const names = parsedResult.missingMembers.map(/** @param {string} n */ n => escapeHtml(n)).join(', ');
            warn(`<strong>Not found in this read:</strong> ${names}. If they should be on this roster, check the PDF — the read may have skipped a row — or read the roster again.`);
        }
        // ── A member the read listed more than once ──
        // The server keeps ONE row per name, the first that is not empty (a Dispatch sheet prints an empty
        // placeholder row above the real one), and names each member it skipped a row for.
        for (const name of Array.isArray(parsedResult.duplicateMembers) ? parsedResult.duplicateMembers : []) {
            warn(`${escapeHtml(name)} appeared more than once in the read; the first row that was not empty was used. Check it against the PDF.`);
        }
        // ── THE CIRCUIT BREAKER ──
        // Several same-direction drifts are a parser failure (roster-alignment.js). The verdict is the one the states
        // were decided with (`alignmentOf`), never a second assessment.
        const alignment = alignmentOf(cellStates);
        const fromGrid = placedByTable(parsedResult);
        if (alignment.blocked) {
            const stop = document.createElement('div');
            stop.className = 'roster-alignment-stop';
            stop.setAttribute('role', 'alert');
            // NAME THEM, BUT CAP THE LIST: four lines of names bury the sentence that matters.
            const shown = alignment.suspects.slice(0, 4).map(/** @param {string} n */ n => escapeHtml(n)).join(', ');
            const more  = alignment.suspects.length - 4;
            const who   = more > 0 ? `${shown} and ${more} more` : shown;
            // Words live beside the verdict (roster-alignment.js): a geometry refusal has no direction.
            stop.innerHTML = stopCopy(alignment, who, fromGrid);
            changeList.appendChild(stop);
        }

        // ── DID THE SECOND WITNESS RUN? ──
        // The one thing no row can say for itself: that some rows, or all, were never asked about. Silence means it
        // ran on everyone (roster-alignment.js).
        const geoNote = geometryCopy(parsedResult?.geometry);
        if (geoNote) {
            const g = document.createElement('div');
            g.className = 'roster-crosscheck-note note-box note-box--amber';
            g.setAttribute('role', 'status');
            g.innerHTML = geoNote;
            changeList.appendChild(g);
        }

        // ── Per-person sections ──
        let sectionsShown = 0;

        for (const entry of parsed) {
            if (!memberOnReview(entry.memberName)) continue;

            const { changedDates, pendingCount, canWrite } = personSummary(entry.memberName, dates, cellStates);
            if (changedDates.length === 0) continue;

            const section = document.createElement('div');
            section.className = 'roster-person-section' + (alignment.blocked ? ' roster-blocked' : '');
            section.dataset.member = entry.memberName;

            // No count and no Skip all where every row is a notice: a "0" badge reads as an alert.
            section.innerHTML = `
                <div class="roster-person-header">
                    <span class="roster-person-name">${escapeHtml(entry.memberName)}</span>
                    ${pendingCount ? `<span class="roster-change-badge">${pendingCount}</span>` : ''}
                    ${canWrite ? `<button type="button" class="roster-skip-all-btn" data-member="${escapeHtml(entry.memberName)}" aria-pressed="false" aria-label="Skip all for ${escapeHtml(entry.memberName)}">Skip all</button>` : ''}
                </div>`;

            // Day-drift: the one check that does NOT come from the model (roster-alignment.js). Its rows start
            // unticked, which computeCellStates decides.
            const drift = alignment.byMember.get(entry.memberName) || null;
            if (drift && !alignment.blocked) {
                section.classList.add('roster-person-suspect');
                const warn = document.createElement('div');
                warn.className = 'roster-shift-warning';
                warn.setAttribute('role', 'alert');
                warn.innerHTML = driftCopy(drift, escapeHtml(entry.memberName), fromGrid);
                section.appendChild(warn);
            }

            for (const date of changedDates) {
                const key = `${entry.memberName}|${date}`;
                const s   = /** @type {CellState} */ (cellStates.get(key));   // `changedDates` holds only days with a state

                const row = document.createElement('div');
                const drawn = reviewRow({ key, s, date, ...dayLabel(date), shiftDisplay, savedShiftDisplay });
                row.className   = drawn.className;
                row.dataset.key = key;
                // Every control in a row says only what it does ("Save this change"): the row says whose day it is.
                row.setAttribute('role', 'group');
                row.setAttribute('aria-label', `${entry.memberName}, ${dayLabel(date).dayName} ${dayLabel(date).dateStr}`);
                row.innerHTML   = drawn.html;
                section.appendChild(row);
            }
            // A refused read's controls do nothing, so they SAY so: disabled, and off the Tab order.
            if (alignment.blocked) section.querySelectorAll('button').forEach(b => { b.disabled = true; });

            changeList.appendChild(section);
            sectionsShown++;
        }

        // ── Event delegation ──
        // The list is replaced by its clone, so listeners do not accumulate over re-renders.
        const newList = /** @type {HTMLElement} */ (changeList.cloneNode(true));
        /** @type {Node} */ (changeList.parentNode).replaceChild(newList, changeList);
        changeList = newList;

        changeList.addEventListener('click', /** @param {MouseEvent} e */ e => {
            const target = /** @type {Element} */ (e.target);
            if (target.closest('.roster-download-pdf')) {
                if (!pdfFile) return;
                const url = URL.createObjectURL(pdfFile);
                const a = Object.assign(document.createElement('a'), { href: url, download: pdfFile.name });
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 60_000);  // immediate revoke cancels it on Android
                return;
            }
            // WHAT A CONTROL DOES TO ITS ROW is roster-review-states.js's, where Node tests it; this only paints. A
            // tick (DIFF + REMOVE_IMPORT) changes nothing on a refused read (`pressTick`).
            const tickBtn = /** @type {HTMLElement|null} */ (target.closest('.roster-tick'));
            if (tickBtn) {
                const s = cellStates.get(tickBtn.dataset.key ?? '');
                const on = s ? pressTick(s) : null;
                if (on === null) return;
                paintTick(/** @type {Element} */ (tickBtn.closest('.roster-change-row')), on);
                refreshOutcome();
                return;
            }

            // A refused read's conflict choices and Skip all are as inert as its ticks. Placed here so a control
            // added later inherits it.
            if (target.closest('.roster-blocked')) return;

            // Skip all / Restore for a person.
            const skipAllBtn = /** @type {HTMLElement|null} */ (target.closest('.roster-skip-all-btn'));
            if (skipAllBtn) {
                const memberName = skipAllBtn.dataset.member ?? '';
                const sec = changeList.querySelector(`.roster-person-section[data-member="${CSS.escape(memberName)}"]`);
                if (!sec) return;
                const nowSkipped = !sec.classList.contains('section-skipped');
                sec.classList.toggle('section-skipped', nowSkipped);
                skipAllBtn.textContent = nowSkipped ? 'Restore' : 'Skip all';
                skipAllBtn.setAttribute('aria-label', `${skipAllBtn.textContent}${nowSkipped ? '' : ' for'} ${memberName}`);
                skipAllBtn.setAttribute('aria-pressed', String(nowSkipped));
                sec.querySelectorAll('.roster-change-row').forEach(/** @param {Element} rowEl */ rowEl => {
                    const rowHtml = /** @type {HTMLElement} */ (rowEl);
                    const key = rowHtml.dataset.key ?? '';
                    const s = cellStates.get(key);
                    if (!s) return;
                    // Keeps a skipped row's controls out of the tab order.
                    rowHtml.inert = nowSkipped;
                    const repaint = skipRow(s, nowSkipped);
                    if (repaint === 'tick') paintTick(rowEl, s.chosen !== false);
                    else if (repaint === 'conflict') paintConflict(rowEl, false);
                    else if (repaint === 'guarded') rowHtml.innerHTML = guardedInner(key, s);
                    else if (repaint === 'unreadable') paintUnreadableRow(rowEl, s);
                });
                refreshOutcome();
                return;
            }

            // ── The in-place entry for an unreadable cell ──
            // Any control INSIDE the editor. `entryClick` owns what each does to the draft; this redraws the control
            // only, never the list (`redrawEntry`'s header says why).
            const entryHit = /** @type {HTMLElement|null} */ (
                target.closest('.roster-entry-pill, .roster-entry-flavour, .roster-entry-rdw-cb, .roster-entry-swap-btn'));
            if (entryHit) {
                const s = cellStates.get(entryHit.dataset.key ?? '');
                if (!s || !entryClick(entryHit, s)) return;
                const pillRow = /** @type {HTMLElement} */ (entryHit.closest('.roster-change-row'));
                redrawEntry(pillRow, entryHit.dataset.key ?? '', s);
                paintUnreadableRow(pillRow, s);
                refreshOutcome();
                return;
            }

            // The row's answer buttons: the rest-day question (`data-swap`), an unreadable row's readings, Skip and
            // entry (`data-opt`), and a CONFLICT's Keep saved / Use new roster (`data-pick`).
            const choiceBtn = /** @type {HTMLElement|null} */ (target.closest('.roster-choice-btn'));
            if (choiceBtn) {
                const key = choiceBtn.dataset.key ?? '';
                const s = cellStates.get(key);
                if (!s) return;
                const rowEl = /** @type {HTMLElement} */ (choiceBtn.closest('.roster-change-row'));
                if (choiceBtn.dataset.swap !== undefined) {
                    // Redrawn whole, focus back on the pressed button.
                    if (!answerSwap(s, choiceBtn.dataset.swap === 'yes')) return;
                    rowEl.innerHTML = guardedInner(key, s);
                    /** @type {HTMLElement|null} */ (rowEl.querySelector(`[data-swap="${choiceBtn.dataset.swap}"]`))?.focus();
                } else if (choiceBtn.dataset.opt === 'enter') {
                    // In place, never a re-render (`redrawEntry`).
                    toggleEntry(rowEl, choiceBtn, key, s, toggleEntryOpen(s));
                    return;
                } else if (choiceBtn.dataset.opt !== undefined) {
                    pickReading(s, choiceBtn.dataset.opt);
                    paintUnreadableRow(rowEl, s);
                } else {
                    paintConflict(rowEl, pickConflict(s, choiceBtn.dataset.pick));
                }
                refreshOutcome();
            }
        });

        // A time box changes the draft on every keystroke, not on blur: an admin who types a time and presses Save
        // without leaving the field would otherwise save nothing, with the value on screen. `shape` is the keystroke
        // rule while typing and the settled one when the box is LEFT: "240" may be the start of "2400", and only
        // leaving it says it is 02:40 (clock-input.js).
        const entryTime = (/** @type {Event} */ e, /** @type {(el: HTMLInputElement) => string} */ shape) => {
            const el = /** @type {HTMLInputElement} */ (e.target);
            if (!el.classList?.contains('roster-entry-time')) return;
            const s = cellStates.get(el.dataset.key ?? '');
            if (!s) return;
            const shaped = shape(el);   // a phone keypad has no colon: "0730" → "07:30" as typed
            if (e.type === 'focusout' && shaped === el.value) return;
            el.value = shaped;
            s.draft = { ...s.draft, [el.dataset.part === 'to' ? 'to' : 'from']: el.value };
            commitEntry(s);
            // PATCH THE ROW, do not re-render it: a full render would destroy the input being typed into, and leaving
            // the row alone would leave it reading "couldn't read" over a counted entry.
            paintUnreadableRow(el.closest('.roster-change-row'), s);
            refreshOutcome();
        };
        // What the box held before each change (clock-input.js rule 7).
        changeList.addEventListener('beforeinput', e => {
            const el = /** @type {HTMLInputElement} */ (e.target);
            if (el.classList?.contains('roster-entry-time')) noteClockBoxBefore(el);
        });
        changeList.addEventListener('input', /** @param {InputEvent} e */ e => entryTime(e, /** @param {HTMLInputElement} el */ el => shapeClockBoxInPlace(el, e)));
        changeList.addEventListener('focusout', /** @param {FocusEvent} e */ e => entryTime(e, /** @param {HTMLInputElement} el */ el => readClockBox(el).shown));

        if (sectionsShown === 0) {
            // APPENDED, not assigned: the notes above and the PDF download still apply when nothing changed.
            changeList.insertAdjacentHTML('beforeend', `<div class="roster-no-changes"><span aria-hidden="true">✓</span> The roster matches what’s already saved — no changes needed.</div>`);
        }
        refreshOutcome();
    }

    return {
        draw,
        /** Say again what Save will do: for a Save that failed and left the review up. */
        refresh: () => refresh(),
        /** Keep Save off for as long as this review is up. */
        refuseSave() { saveRefused = true; refresh(); },
        /** @param {boolean} on nothing in the list answers a press or takes the keyboard */
        setInert(on) { changeList.inert = on; },
        /** Whose Skip all is on. */
        skipped: () => [...changeList.querySelectorAll('.roster-person-section.section-skipped')]
            .map(sec => /** @type {HTMLElement} */ (sec).dataset.member ?? ''),
        /** Press Skip all for somebody. @param {string} member */
        skipAll(member) {
            /** @type {HTMLElement|null} */ (changeList.querySelector(`.roster-skip-all-btn[data-member="${CSS.escape(member)}"]`))?.click();
        },
    };
}
