// @ts-check
/**
 * date-picker.js — brand-styled single-date picker for the Operations date fields, Admin's week jump and Team View's
 * week jump. Its CSS (`.dp-*`, `.date-trigger`) is in shared-overlays.css because three pages use it.
 *
 * WHY: a native `<input type="date">`'s glyph and popup are drawn by the browser and can't be themed. This puts a
 * styled trigger button in its place that opens a modal month calendar, built on `createLightbox`.
 *
 * PROGRESSIVE ENHANCEMENT, NOT a rewrite of the fields: the native input stays in the DOM (hidden) as the value holder,
 * so every consumer keeps working unchanged (doc-upload.js reads `.value` and sets `.max`; the roster card snaps a
 * non-Saturday forward on `change`). The picker only SETS `input.value` and dispatches `input`+`change`; a per-input
 * `change` listener then re-reads the (possibly consumer-normalised) value into the trigger label.
 *
 * ON A PHONE THE CALENDAR RISES FROM THE BOTTOM EDGE (owner decision), by the shared `.lb-sheet`, under a
 * pointer-only handle whose drag closes it through the lightbox's own close (sheet-drag.js): a dismissal, so no date is
 * written. Wider, a centred dialog.
 *
 * DOM access is confined to functions, so the pure `monthCells` is testable in Node (date-picker.test.mjs).
 */

import { DAY_NAMES, MONTH_NAMES } from './roster-data.js';
import { formatWeekdayDate, formatISO, parseISODate, sundayOf, londonNow } from './date-format.js';
import { createLightbox } from './overlay.js';
import { wireSheetDrag } from './sheet-drag.js';

/**
 * Pure: the day cells of a month as a flat grid. Leading blanks are `null`; each real day is its ISO string.
 *
 * SUNDAY IS THE FIRST COLUMN, as on the Calendar, Team Week View and the leave picker: the roster's week runs
 * Sunday–Saturday, so a "week ending" is the end of its row.
 * @param {number} year
 * @param {number} month 0-based month (0 = January)
 * @returns {(string|null)[]}
 */
export function monthCells(year, month) {
    const startOff    = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells = /** @type {(string|null)[]} */ ([]);
    for (let i = 0; i < startOff; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
        cells.push(formatISO(new Date(year, month, d)));
    }
    return cells;
}

/**
 * The trigger's words for a chosen date: "Fri 17 July 2026", in full (owner decision: a date with its year always is).
 * The default; a field that shares its line with a button takes `shortLabel`.
 * @param {string} iso YYYY-MM-DD
 * @returns {string}
 */
function formatLabel(iso) {
    return formatWeekdayDate(parseISODate(iso), true);
}

/**
 * "Tue 24 Nov 2026" — the SHORT trigger words, for a field that must share its line with a button on a phone (owner
 * decision). The spoken name uses the same words: WCAG 2.5.3 asks that it contain what the button shows.
 * @param {string} iso YYYY-MM-DD
 * @returns {string}
 */
function shortLabel(iso) {
    const d = parseISODate(iso);
    return `${formatWeekdayDate(d)} ${d.getFullYear()}`;
}

/** The one overlay every field on a page shares. Built on first use, never at import.
 *  @type {{ open: (input: HTMLInputElement, title?: string, week?: boolean) => void }|null} */
let _picker = null;

/**
 * Open the shared calendar for `input`, building it on first call. Exported for a page that ALREADY has its own trigger
 * (Admin's week jump, whose control is the week label).
 *
 * `title` is passed rather than read off the input, because a caller with its own trigger has moved the `aria-label`
 * there.
 *
 * `week: true` makes it a WEEK picker for a Sunday–Saturday week: the chosen day's week is banded, and hovering or
 * focusing a day bands ITS week. Picking still sets a single day; the page reads the week that contains it.
 * @param {HTMLInputElement|null} input
 * @param {{ title?: string, week?: boolean }} [opts]
 */
export function openDatePicker(input, opts = {}) {
    // A DISABLED field is not changed, whoever asks: the roster read locks its week this way.
    if (!input || input.disabled) return;
    const picker = _ensurePicker();
    if (!picker) return;
    // Ask the consumer to refresh `min`/`max` FIRST: `onOpen` reads them off the input, and a tab left open past
    // midnight would hold a `max` of yesterday. Synchronous and BEFORE the open, so a consumer that re-defaults the
    // value emits its own `date-refreshed` in time. HERE, not in `initDatePickers`'s click handler, so EVERY caller
    // gets it.
    input.dispatchEvent(new CustomEvent('date-picker-opening'));
    picker.open(input, opts.title || '', opts.week === true);
}

/** @returns {{ open: (input: HTMLInputElement, title?: string, week?: boolean) => void }|null} */
function _ensurePicker() {
    if (_picker) return _picker;
    if (typeof document === 'undefined') return null;

    // ── One shared overlay for every field ──
    const overlay = document.createElement('div');
    overlay.className = 'lb-overlay dp-overlay lb-sheet';
    overlay.id = 'datePickerLightbox';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    // Labelled by the live #dpTitle, so the dialog announces which date it's for.
    overlay.setAttribute('aria-labelledby', 'dpTitle');
    overlay.innerHTML = `
        <div class="lb-content dp-content">
            <button class="lb-close dp-close" type="button" aria-label="Close">✕</button>
            <button class="lb-sheet-grab" type="button" tabindex="-1" aria-hidden="true"></button>
            <div class="dp-title" id="dpTitle">Choose a date</div>
            <div class="dp-nav">
                <button class="dp-nav-btn" id="dpPrev" type="button" aria-label="Previous month">‹</button>
                <span class="dp-month" id="dpMonth" aria-live="polite"></span>
                <button class="dp-nav-btn" id="dpNext" type="button" aria-label="Next month">›</button>
            </div>
            <div class="dp-quick" id="dpQuick" hidden></div>
            <div class="dp-grid" id="dpGrid"></div>
        </div>`;
    document.body.appendChild(overlay);

    const content  = /** @type {HTMLElement} */ (overlay.querySelector('.dp-content'));
    const closeBtn = /** @type {HTMLElement} */ (overlay.querySelector('.dp-close'));
    const titleEl  = /** @type {HTMLElement} */ (overlay.querySelector('#dpTitle'));
    const monthEl  = /** @type {HTMLElement} */ (overlay.querySelector('#dpMonth'));
    const gridEl   = /** @type {HTMLElement} */ (overlay.querySelector('#dpGrid'));
    const quickEl  = /** @type {HTMLElement} */ (overlay.querySelector('#dpQuick'));

    // ── Per-open state ──
    /** @type {HTMLInputElement|null} */ let _input = null;
    /** The input a trigger click is opening for: open() takes no args. */
    /** @type {HTMLInputElement|null} */ let _pendingInput = null;
    /** The heading for that open, when the caller supplied one. */
    let _pendingTitle = '';
    /** Week mode for the pending open, and for the open in progress (see openDatePicker). */
    let _pendingWeek = false;
    let _week = false;
    let _yr = londonNow().getFullYear();
    let _mo = londonNow().getMonth();
    let _min = '';   // ISO lower bound (inclusive) or '' for none
    let _max = '';   // ISO upper bound (inclusive) or '' for none
    let _focusIso = '';   // the day holding the grid's one Tab stop, once the arrow keys have moved it

    /** @param {string} iso @returns {boolean} */
    function _outOfBounds(iso) {
        return (!!_min && iso < _min) || (!!_max && iso > _max);
    }

    function _render() {
        monthEl.textContent = `${MONTH_NAMES[_mo]} ${_yr}`;
        const selISO   = _input && _input.value ? _input.value : '';
        const todayISO = formatISO(londonNow());
        const selWeek  = _week && selISO ? sundayOf(selISO) : '';
        const lastDay  = new Date(_yr, _mo + 1, 0).getDate();
        gridEl.classList.toggle('dp-week', _week);
        let html = '';
        for (const d of ['S', 'M', 'T', 'W', 'T', 'F', 'S']) html += `<div class="dp-dow" aria-hidden="true">${d}</div>`;
        // ONE TAB STOP FOR THE WHOLE MONTH (a roving tabindex): the day the arrows last reached, else the chosen day,
        // else today, else the first pickable day.
        const cells = monthCells(_yr, _mo);
        const live  = (/** @type {string|null} */ iso) => !!iso && !_outOfBounds(iso);
        const stop  = [_focusIso, selISO, todayISO].find(i => live(i) && cells.includes(i)) ?? cells.find(live);
        for (const iso of cells) {
            if (!iso) { html += '<div class="dp-filler"></div>'; continue; }
            const dd    = parseISODate(iso);
            const day   = dd.getDate();
            const off   = _outOfBounds(iso);
            const sel   = iso === selISO;
            const today = iso === todayISO;
            const cls = ['dp-day'];
            if (sel)   cls.push('dp-sel');
            if (today) cls.push('dp-today');
            if (off)   cls.push('dp-off');
            // Week mode: the band runs across a grid ROW, its ends rounded at the week's ends or the month's.
            const wk = _week ? sundayOf(iso) : '';
            if (_week) {
                if (wk === selWeek) cls.push('dp-inweek');
                if (dd.getDay() === 0 || day === 1)       cls.push('dp-wk-first');
                if (dd.getDay() === 6 || day === lastDay) cls.push('dp-wk-last');
            }
            let aria = `${DAY_NAMES[dd.getDay()]} ${day} ${MONTH_NAMES[_mo]} ${_yr}`;
            if (sel)   aria += ', selected';
            if (today) aria += ', today';
            // Plain accessible buttons, not role=gridcell: an ARIA grid needs row owners we don't have.
            html += `<button type="button" class="${cls.join(' ')}" data-iso="${iso}"${wk ? ` data-week="${wk}"` : ''}`
                 + ` aria-label="${aria}" aria-pressed="${sel}"`
                 + (off ? ' aria-disabled="true"' : '') + (iso === stop ? '' : ' tabindex="-1"') + `>${day}</button>`;
        }
        gridEl.innerHTML = html;
    }

    /**
     * THE QUICK CHOICES (owner decision): the day or week most people want, one tap away. A field whose own rule
     * decides its date opts out with `data-dp-quick="none"`: the roster's week ending, whose default follows the
     * Thursday release (roster-alignment.js), which "This week" would contradict. A choice past the field's `max` is
     * disabled, never hidden. TOMORROW, not yesterday, where the field stops there: the Huddle, for the day ahead (owner, 26 Dec 2026).
     */
    function _renderQuick() {
        const kind = !_input || _input.dataset.dpQuick === 'none' ? '' : (_week ? 'week' : 'day');
        quickEl.hidden = !kind;
        if (!kind) { quickEl.replaceChildren(); return; }
        const from = (/** @type {number} */ days) => { const d = londonNow(); d.setDate(d.getDate() + days); return formatISO(d); };
        /** @type {Array<[string, string]>} */
        const choices = kind === 'week' ? [['This week', from(0)], ['Next week', from(7)]]
            : [['Today', from(0)], _max && !_outOfBounds(from(1)) ? ['Tomorrow', from(1)] : ['Yesterday', from(-1)]];
        quickEl.innerHTML = choices.map(([words, iso], i) =>
            `<button type="button" class="dp-quick-btn${i === 0 ? ' dp-quick-now' : ''}" data-iso="${iso}"${_outOfBounds(iso) ? ' disabled' : ''}>${words}</button>`).join('');
    }
    quickEl.addEventListener('click', e => {
        const btn = /** @type {HTMLButtonElement|null} */ (/** @type {Element} */ (e.target).closest('.dp-quick-btn'));
        if (btn && !btn.disabled) _select(btn.dataset.iso || '');
    });

    /** @param {number} delta */
    function _moveMonth(delta) {
        _mo += delta;
        if (_mo > 11) { _mo = 0; _yr++; }
        if (_mo < 0)  { _mo = 11; _yr--; }
        _render();
    }

    /** @param {string} iso */
    function _select(iso) {
        if (!_input || _outOfBounds(iso)) return;
        const input = _input;
        input.value = iso;
        // CLOSE FIRST, THEN ANNOUNCE, both inside the tap. The close retires the dialog's focus guard, so a consumer
        // that moves focus in its `change` handler keeps it; announced first, the guard pulls that focus back into the
        // closing picker and it falls to <body>.
        lb.close();
        // input THEN change: doc-upload's "touched" guard listens to both; the roster card's Saturday-snap listens to
        // change and may REWRITE the value, which the per-input listener below re-reads.
        input.dispatchEvent(new Event('input',  { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    /** Week mode: band the week the pointer or focus is on. '' clears it. @param {string} wk */
    function _hoverWeek(wk) {
        gridEl.querySelectorAll('.dp-day').forEach(c =>
            c.classList.toggle('dp-hoverweek', !!wk && /** @type {HTMLElement} */ (c).dataset.week === wk));
    }
    /** @param {Event} e */
    const _onEnter = e => {
        if (!_week) return;
        const cell = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.dp-day'));
        _hoverWeek(cell && !cell.classList.contains('dp-off') ? (cell.dataset.week || '') : '');
    };
    gridEl.addEventListener('pointerover', _onEnter);
    gridEl.addEventListener('focusin', _onEnter);
    gridEl.addEventListener('pointerleave', () => { if (_week) _hoverWeek(''); });
    gridEl.addEventListener('focusout', () => { if (_week) _hoverWeek(''); });

    gridEl.addEventListener('click', e => {
        const cell = /** @type {Element} */ (e.target).closest('.dp-day');
        if (!cell || cell.classList.contains('dp-off')) return;
        _select(/** @type {HTMLElement} */ (cell).dataset.iso || '');
    });
    /** Arrows move a day or a week, Home/End to the row's ends, Page Up/Down a month. A day that cannot be picked is
     *  never landed on: the key does nothing. */
    const STEP = /** @type {Record<string, number>} */ ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 });
    gridEl.addEventListener('keydown', e => {
        const from = /** @type {HTMLElement} */ (e.target).dataset?.iso;
        if (!from || !(e.key in STEP || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key))) return;
        e.preventDefault();
        const d = parseISODate(from);
        const col = d.getDay();   // its column
        if (e.key in STEP) d.setDate(d.getDate() + STEP[e.key]);
        else if (e.key === 'Home' || e.key === 'End') d.setDate(d.getDate() + (e.key === 'Home' ? -col : 6 - col));
        else {   // the same day a month away — or that month's last, when it is shorter
            const delta = e.key === 'PageUp' ? -1 : 1;
            d.setDate(Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + delta + 1, 0).getDate()));
            d.setMonth(d.getMonth() + delta);
        }
        const to = formatISO(d);
        if (_outOfBounds(to)) return;
        _focusIso = to; _yr = d.getFullYear(); _mo = d.getMonth();
        _render();
        /** @type {HTMLElement|null} */ (gridEl.querySelector(`[data-iso="${to}"]`))?.focus();
    });
    /** @type {HTMLElement} */ (overlay.querySelector('#dpPrev')).addEventListener('click', () => _moveMonth(-1));
    /** @type {HTMLElement} */ (overlay.querySelector('#dpNext')).addEventListener('click', () => _moveMonth(+1));

    const lb = createLightbox({
        overlay, content, closeBtn,
        // Runs BEFORE the overlay is shown.
        onOpen: () => {
            const input = _pendingInput;
            if (!input) return;
            _input = input;
            _week = _pendingWeek;
            _min = input.min || '';
            _max = input.max || '';
            _focusIso = '';   // each open starts on the chosen day, not where the arrows last left off
            const cur = input.value ? parseISODate(input.value) : londonNow();
            _yr = cur.getFullYear();
            _mo = cur.getMonth();
            titleEl.textContent = _pendingTitle || _nameOf(input) || 'Choose a date';
            _render();
            _renderQuick();
        },
        // The grid's one Tab stop (`_render` places it), else close.
        initialFocus: () => /** @type {HTMLElement} */ (
            gridEl.querySelector('.dp-day:not([tabindex="-1"])') || closeBtn),
    });

    // The phone sheet's handle (header).
    wireSheetDrag({ handle: /** @type {HTMLElement} */ (overlay.querySelector('.lb-sheet-grab')), panel: content, close: () => lb.close() });

    _picker = {
        open: (/** @type {HTMLInputElement} */ input, /** @type {string} */ title = '', week = false) => {
            _pendingInput = input; _pendingTitle = title; _pendingWeek = week; lb.open();
        },
    };
    return _picker;
}

/** What a date field is called: its own `aria-label`, or the words of the `<label>` over it.
 *  @param {HTMLInputElement} input @returns {string} */
const _nameOf = (input) => input.getAttribute('aria-label') || input.labels?.[0]?.textContent?.trim() || '';

/**
 * Progressively enhance each `<input type="date">` named in `inputIds` (header). Call once, after the owning cards have
 * set their defaults, so the first label is right; missing ids are skipped. `shortMonth`: `shortLabel`.
 * @param {string[]} inputIds
 * @param {{ shortMonth?: boolean }} [opts]
 */
export function initDatePickers(inputIds, { shortMonth = false } = {}) {
    if (!Array.isArray(inputIds) || !inputIds.length) return;
    if (!_ensurePicker()) return;

    for (const id of inputIds) {
        const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
        if (!el) continue;
        const input = el;   // narrowed non-null for the closures below

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'date-trigger';
        const label = _nameOf(input) || 'Date';

        /** Reflect the input's CURRENT value, and whether it may be changed, into the trigger. */
        const _sync = () => {
            const v = input.value;
            const words = v ? (shortMonth ? shortLabel(v) : formatLabel(v)) : '';
            trigger.textContent = words || 'Choose date';
            trigger.classList.toggle('date-trigger--empty', !v);
            // The spoken name carries the SAME words as the button (WCAG 2.5.3): a voice-control user says what they
            // see.
            trigger.setAttribute('aria-label', `${label}: ${words || 'no date chosen'}. Change.`);
            trigger.disabled = input.disabled;
        };

        input.style.display = 'none';
        input.insertAdjacentElement('afterend', trigger);
        _sync();

        trigger.addEventListener('click', () => openDatePicker(input));
        // Registered AFTER the cards' own listeners, so it reads the final, snapped value.
        input.addEventListener('change', _sync);
        // Fired by doc-upload.js when it re-defaults an untouched date, which emits no 'change'.
        input.addEventListener('date-refreshed', _sync);
        // A lock on the hidden field (the roster read disables its week) fires no event, and must reach the trigger.
        if (typeof MutationObserver === 'function') {
            new MutationObserver(_sync).observe(input, { attributes: true, attributeFilter: ['disabled'] });
        }
    }
}
