// @ts-check
/**
 * admin-rangepicker.js — inline date-range picker calendar for admin.html.
 *
 * Owns: buildRangePicker(), a swipe-able month calendar wired to hidden <input type="date"> elements and chip labels.
 * Does NOT own: AL/absence save logic, the week grid, or any other admin section.
 */

import { CONFIG, DAY_NAMES, MONTH_NAMES, SWIPE_THRESHOLD, SWIPE_VELOCITY } from './roster-data.js';
import { formatWeekdayDate, formatISO, parseISODate } from './date-format.js';

/**
 * ISO dates from fromVal to toVal inclusive; null if to < from, [] if either is empty. The caller limits the length.
 * @param {string} fromVal  YYYY-MM-DD
 * @param {string} toVal    YYYY-MM-DD
 * @returns {string[]|null}
 */
export function getDateRange(fromVal, toVal) {
    if (!fromVal || !toVal) return [];
    const from = parseISODate(fromVal);
    const to   = parseISODate(toVal  );
    if (to < from) return null;
    const dates = [];
    for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
        dates.push(formatISO(new Date(d)));
    }
    return dates;
}

/** What a drawn month says about its days: the range so far (`hover`, the end being pointed at), today, the day
 *  holding the Tab stop, each day's kind. ISO dates, '' for none.
 *  @typedef {{ from: string, to: string, hover: string, today: string, stop: string, kinds: Map<string, string> }} RangeMarks */

/** @param {string} className @param {string} [text] */
function gridPart(className, text = '') {
    const el = document.createElement('div');
    el.className = className;
    if (text) el.textContent = text;
    return el;
}

/** One day of the month. @param {string} iso @param {RangeMarks} marks */
function dayCell(iso, { from, to, hover, today, stop, kinds }) {
    const date = parseISODate(iso);
    const inRange   = !!(from && to && iso > from && iso < to);
    const inPreview = !!from && !to && iso > from && iso <= hover;
    const el   = gridPart('rp-day', String(date.getDate()));
    const kind = kinds.get(iso);
    if (kind) el.dataset.kind = kind;
    el.dataset.iso = iso;
    el.tabIndex    = iso === stop ? 0 : -1;
    el.setAttribute('role', 'button');
    // The bare number gives a screen reader no month, weekday or year.
    const place = iso === from ? ', selected start' : iso === to ? ', selected end' : inRange ? ', in selected range' : '';
    el.setAttribute('aria-label', `${DAY_NAMES[date.getDay()]} ${date.getDate()} ${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}${place}${iso === today ? ', today' : ''}`);
    el.setAttribute('aria-pressed', String(iso === from || iso === to || inRange));
    for (const [cls, on] of /** @type {Array<[string, boolean]>} */ ([
        ['rp-today', iso === today], ['rp-from', iso === from], ['rp-to', iso === to],
        ['rp-in-range', inRange], ['rp-preview', inPreview], ['rp-preview-end', inPreview && iso === hover],
    ])) if (on) el.classList.add(cls);
    return el;
}

/**
 * Builds an inline date-range calendar inside #{prefix}RangePicker, wired to the hidden inputs #{prefix}From /
 * #{prefix}To. It moves between CONFIG.MIN_YEAR and MAX_YEAR only, like every other date control: outside them the
 * Calendar cannot show a day and there are no bank holidays to count leave against.
 * @param {string} prefix  'al' | 'sick'
 * @param {{ onViewYearChange?: (year:number) => void, dayKinds?: (isos: string[]) => Map<string, string> }} [opts]
 *   `onViewYearChange` fires when the DISPLAYED month crosses into another year (`notifyView`). `dayKinds` names each
 *     shown day's KIND ('early', 'rest', 'al'… — `dayKindOn`), asked once per month drawn, carried as `data-kind` for
 *     the design to colour. An unnamed day, or a throw, leaves none.
 * @returns {{ reset: (o?: { keepView?: boolean }) => void, refresh: () => void }}
 *   `reset` clears after a save; `refresh` redraws the month in view when what `dayKinds` answers has changed
 */
export function buildRangePicker(prefix, opts = {}) {

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const TRANSITION  = prefersReduced ? 'none' : 'transform 0.3s cubic-bezier(0.4,0,0.2,1)';
    const DURATION_MS = prefersReduced ? 0 : 300;

    const fromInput = /** @type {HTMLInputElement}  */ (document.getElementById(prefix + 'From'));
    const toInput   = /** @type {HTMLInputElement}  */ (document.getElementById(prefix + 'To'));
    const wrap      = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RangePicker'));

    let fromISO  = '', toISO = '', hoverISO = '';
    let yr = new Date().getFullYear(), mo = new Date().getMonth();
    /** The day holding the calendar's ONE Tab stop (`renderGrid`). */
    let focusISO = '';

    wrap.innerHTML = `
        <div class="rp-chips" role="group" aria-label="Selected date range" aria-live="polite">
            <div class="rp-chip" id="${prefix}RpFrom">Choose start</div>
            <span class="rp-sep">→</span>
            <div class="rp-chip" id="${prefix}RpTo">Choose end</div>
            <button class="rp-clear" id="${prefix}RpClear" aria-label="Clear dates">✕</button>
        </div>
        <div class="rp-nav">
            <button class="rp-nav-btn" id="${prefix}RpPrev" aria-label="Previous month">‹</button>
            <span class="rp-label" id="${prefix}RpLabel"></span>
            <button class="rp-nav-btn" id="${prefix}RpNext" aria-label="Next month">›</button>
        </div>
        <div class="rp-clip" id="${prefix}RpClip">
            <div class="rp-grid" id="${prefix}RpGrid"></div>
        </div>`;

    const chipFrom  = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RpFrom'));
    const chipTo    = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RpTo'));
    const clearBtn  = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RpClear'));
    const label     = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RpLabel'));
    const clip      = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RpClip'));
    const grid      = /** @type {HTMLElement} */ (document.getElementById(prefix + 'RpGrid'));

    /** May the view move one month this way? Never past CONFIG.MIN_YEAR's January or MAX_YEAR's December; on a device
     *  whose clock is already outside them, only back towards them. @param {number} delta -1 | +1 */
    const canMove = (delta) => delta < 0 ? yr * 12 + mo > CONFIG.MIN_YEAR * 12 : yr * 12 + mo < CONFIG.MAX_YEAR * 12 + 11;

    /** @param {number} delta -1 | +1 — a no-op at the bounds */
    function moveMonth(delta) {
        if (!canMove(delta)) return;
        mo += delta;
        if (mo > 11) { mo = 0; yr++; }
        if (mo < 0)  { mo = 11; yr--; }
    }

    /**
     * Tell the consumer the displayed YEAR changed: the only granularity an entitlement has.
     *
     * **NEVER called from `moveMonth`.** `buildAdjPanel` moves the month to draw an off-screen panel, then restores
     * `yr`/`mo` by assignment, so a hook there fires twice on every swipe START, naming a year nobody is looking at.
     * It is called where the view COMMITS: `render`, and the swipe's own commit branch. Seeded with the build-time
     * year, so it never fires on init.
     */
    let lastNotifiedYr = yr;
    let notifySuppressed = false;
    function notifyView() {
        if (notifySuppressed || yr === lastNotifiedYr) return;
        lastNotifiedYr = yr;
        opts.onViewYearChange?.(yr);
    }

    const prevBtn = /** @type {HTMLButtonElement} */ (document.getElementById(prefix + 'RpPrev'));
    const nextBtn = /** @type {HTMLButtonElement} */ (document.getElementById(prefix + 'RpNext'));
    /** At a bound an arrow is `aria-disabled` and faded, as the Calendar's (`updateNavButtonState`), never `disabled`,
     *  which would drop a keyboard user's focus. `moveMonth` refuses the click.
     *  @param {HTMLButtonElement} btn @param {boolean} ok */
    const paintArrow = (btn, ok) => { btn.setAttribute('aria-disabled', String(!ok)); btn.style.opacity = ok ? '' : '0.4'; };
    /** The month's name and its two arrows. A swipe's commit calls this too, as it does not call `render`. */
    function paintNav() {
        label.textContent = `${MONTH_NAMES[mo]} ${yr}`;
        paintArrow(prevBtn, canMove(-1));
        paintArrow(nextBtn, canMove(+1));
    }
    prevBtn.addEventListener('click', () => { moveMonth(-1); render(); });
    nextBtn.addEventListener('click', () => { moveMonth(+1); render(); });
    clearBtn.addEventListener('click', () => {
        // The ✕ hides itself once nothing is chosen, which would drop a keyboard user to <body>. So focus moves to
        // the calendar's Tab stop, only when it was on the ✕.
        const hadFocus = document.activeElement === clearBtn;
        fromISO = toISO = hoverISO = '';
        fromInput.value = toInput.value = '';
        toInput.dispatchEvent(new Event('change'));
        render();
        updateChips();
        if (hadFocus) /** @type {HTMLElement|null} */ (grid.querySelector('[tabindex="0"]'))?.focus({ preventScroll: true });
    });

    /** "Fri 18 Sep". @param {string} iso */
    function fmt(iso) {
        return formatWeekdayDate(parseISODate(iso));
    }

    /**
     * A chip's words: when narrow, "Sun" / "13 Dec", never "Sun 13" / "Dec". The day and month are one nowrap span
     * (`.rp-chip-date`), inside one wrapper, so the flex chip lays out one item.
     * @param {HTMLElement} chip @param {string} iso @param {string} empty
     */
    function setChip(chip, iso, empty) {
        if (!iso) { chip.textContent = empty; return; }
        const words = fmt(iso), at = words.indexOf(' ');
        const text = document.createElement('span'), day = document.createElement('span'), date = document.createElement('span');
        day.textContent = words.slice(0, at + 1);
        date.className = 'rp-chip-date';
        date.textContent = words.slice(at + 1);
        text.appendChild(day);
        text.appendChild(date);
        chip.textContent = '';
        chip.appendChild(text);
    }

    function updateChips() {
        setChip(chipFrom, fromISO, 'Choose start');
        chipFrom.classList.toggle('rp-chip-set', !!fromISO);
        setChip(chipTo, toISO, 'Choose end');
        chipTo.classList.toggle('rp-chip-set', !!toISO);
        clearBtn.classList.toggle('visible', !!(fromISO || toISO));
    }

    // Renders the current yr/mo into any target element.
    /** @param {HTMLElement} target */
    function renderGrid(target) {
        const month = `${yr}-${String(mo + 1).padStart(2, '0')}-`;
        const isos  = Array.from({ length: new Date(yr, mo + 1, 0).getDate() }, (_, i) => month + String(i + 1).padStart(2, '0'));
        const today = formatISO(new Date());
        // Every pick and hover rebuilds, which would drop keyboard focus to <body>; the same date gets it back below.
        const active     = /** @type {HTMLElement|null} */ (document.activeElement);
        const focusedIso = active && target.contains(active) ? active.dataset.iso || '' : '';
        // ONE TAB STOP PER CALENDAR, a roving tabindex as in calendar-keyboard.js; a stop per day costs ~62 Tab
        // presses to cross the two cards. It sits on the day the keyboard last reached, else the chosen start, else
        // today, else the 1st. A swipe's off-screen neighbour gets none.
        const stop = target === grid ? [focusISO, focusedIso, fromISO, today].find(iso => iso.startsWith(month)) || isos[0] : '';
        target.innerHTML = '';
        // SUNDAY-FIRST, as the week grid, the Calendar and date-picker.js: Sunday, the one day leave can never be
        // booked on, must not sit under a different column here.
        ['S','M','T','W','T','F','S'].forEach(d => target.appendChild(gridPart('rp-dow', d)));
        for (let i = new Date(yr, mo, 1).getDay(); i > 0; i--) target.appendChild(gridPart('rp-day rp-filler'));
        const marks = { from: fromISO, to: toISO, hover: hoverISO, today, stop, kinds: kindsOf(isos) };
        isos.forEach(iso => target.appendChild(dayCell(iso, marks)));
        if (focusedIso) /** @type {HTMLElement|null} */ (target.querySelector(`[data-iso="${focusedIso}"]`))?.focus({ preventScroll: true });
    }

    /** Each day's kind from the caller's `dayKinds`; none if absent or if it throws.
     *  @param {string[]} isos @returns {Map<string, string>} */
    function kindsOf(isos) {
        try { return opts.dayKinds?.(isos) ?? new Map(); }
        catch (e) { console.warn('[rangepicker] dayKinds failed:', e); return new Map(); }
    }

    function render() {
        paintNav();
        grid.style.transition = '';
        grid.style.transform  = '';
        renderGrid(grid);
        notifyView();
    }

    function commit() {
        fromInput.value = fromISO;
        toInput.value   = toISO;
        // Always notify, including when `to` is cleared by starting a new range, or the preview and Record button
        // stay on the previous range and the button silently no-ops.
        toInput.dispatchEvent(new Event('change'));
        updateChips();
        render();
    }

    // An adjacent month panel for the carousel: shifts yr/mo by delta, renders into a new div, restores.
    /** @param {number} delta */
    function buildAdjPanel(delta) {
        const savedMo = mo, savedYr = yr;
        // The month moves only to RENDER an off-screen neighbour, so nothing outside may hear of it: from January or
        // December the neighbour is in another year, and a listener told so is never corrected if the reader snaps
        // back. NOTHING HERE NOTIFIES TODAY, so removing this alone changes nothing a test can see; it keeps
        // notifying from `moveMonth` harmless.
        notifySuppressed = true;
        moveMonth(delta);
        const panel = document.createElement('div');
        panel.className = 'rp-grid rp-adj-panel';
        renderGrid(panel);
        mo = savedMo; yr = savedYr;
        notifySuppressed = false;
        clip.appendChild(panel);
        return panel;
    }

    // Carousel swipe, the week grid's pattern (admin-week-swipe.js).
    let swStartX = 0, swStartY = 0, swStartT = 0;
    let swListening = false, swDragging = false, swFired = false;
    let swHaptic = false, swCooldown = false;
    let swWidth = 0;
    /** @type {any} */ let swPanelPrev = null;
    /** @type {any} */ let swPanelNext = null;

    function discardAdj() {
        if (swPanelPrev?.parentNode) swPanelPrev.remove();
        if (swPanelNext?.parentNode) swPanelNext.remove();
        swPanelPrev = swPanelNext = null;
    }

    function snapBack() {
        grid.style.transition = TRANSITION;
        grid.style.transform  = '';
        if (swPanelPrev) { swPanelPrev.style.transition = TRANSITION; swPanelPrev.style.transform = `translate3d(${-swWidth}px,0,0)`; }
        if (swPanelNext) { swPanelNext.style.transition = TRANSITION; swPanelNext.style.transform = `translate3d(${swWidth}px,0,0)`;  }
        // `will-change` too, or the layer stays promoted.
        setTimeout(() => { discardAdj(); grid.style.transition = ''; grid.style.willChange = ''; swCooldown = false; }, DURATION_MS + 50);
    }

    grid.addEventListener('pointerdown', e => {
        // A right or middle press is not a swipe, and its context menu can take the release, leaving the month
        // following the mouse.
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (!e.isPrimary || swCooldown) return;
        navigator.vibrate?.(0);
        swStartX = e.clientX; swStartY = e.clientY; swStartT = e.timeStamp;
        swListening = true; swDragging = false; swFired = false; swHaptic = false;
    });

    // A RELEASE THE GRID NEVER HEARD ENDS THE PRESS HERE. Nothing is captured until the swipe is sure of itself, so a
    // press released off the grid reaches only the document; the grid would go on listening, slide with no button
    // held, and take the next click as a swipe's end. Bubble phase: a release on the grid is already handled.
    /** @param {PointerEvent} e */
    function abandonUncaptured(e) {
        if (e.isPrimary && swListening && !swDragging) swListening = false;
    }
    document.addEventListener('pointerup', abandonUncaptured);
    document.addEventListener('pointercancel', abandonUncaptured);

    grid.addEventListener('pointermove', e => {
        if (!e.isPrimary || !swListening) return;
        const dx = e.clientX - swStartX, dy = e.clientY - swStartY;

        if (!swDragging) {
            if (Math.abs(dx) <= 5 && Math.abs(dy) <= 5) return;
            if (Math.abs(dy) >= Math.abs(dx)) { swListening = false; return; } // vertical: let the browser scroll
            swWidth = Math.ceil(clip.getBoundingClientRect().width);
            // On `grid`, never `clip`: a capture target's events don't reach its children. It THROWS when the pointer
            // has already gone, which would leave the swipe listening with no panels, so it abandons.
            try { grid.setPointerCapture(e.pointerId); } catch { swListening = false; return; }
            grid.style.transition = 'none';
            grid.style.willChange = 'transform';
            // No neighbour past a bound.
            swPanelPrev = canMove(-1) ? buildAdjPanel(-1) : null;
            swPanelNext = canMove(+1) ? buildAdjPanel(+1) : null;
            if (swPanelPrev) swPanelPrev.style.transform = `translate3d(${-swWidth}px,0,0)`;
            if (swPanelNext) swPanelNext.style.transform = `translate3d(${swWidth}px,0,0)`;
            swCooldown = true;
            swDragging = true;
        }

        grid.style.transform = `translate3d(${dx}px,0,0)`;
        if (swPanelPrev) swPanelPrev.style.transform = `translate3d(${-swWidth + dx}px,0,0)`;
        if (swPanelNext) swPanelNext.style.transform = `translate3d(${swWidth  + dx}px,0,0)`;

        if (!swHaptic && Math.abs(dx) >= SWIPE_THRESHOLD) {
            navigator.vibrate?.(6);
            swHaptic = true;
        }
    });

    grid.addEventListener('pointerup', e => {
        if (!e.isPrimary || !swListening) return;
        swListening = false;
        if (!swDragging) return; // was a tap
        swDragging = false;
        try { grid.releasePointerCapture(e.pointerId); } catch (_) { /* a pointer already gone throws; the capture ends anyway */ }

        const dx  = e.clientX - swStartX;
        const vel = e.timeStamp > swStartT ? Math.abs(dx) / (e.timeStamp - swStartT) : 0;
        const goLeft  = dx < 0 && (Math.abs(dx) >= SWIPE_THRESHOLD || vel >= SWIPE_VELOCITY) && !!swPanelNext;
        const goRight = dx > 0 && (Math.abs(dx) >= SWIPE_THRESHOLD || vel >= SWIPE_VELOCITY) && !!swPanelPrev;

        if (goLeft || goRight) {
            if (!swHaptic) navigator.vibrate?.(6);
            const incoming = goLeft ? swPanelNext : swPanelPrev;
            const discard  = goLeft ? swPanelPrev : swPanelNext;
            moveMonth(goLeft ? +1 : -1);
            paintNav();
            notifyView();   // this branch does not call `render`
            grid.style.transition     = TRANSITION;
            grid.style.transform      = `translate3d(${goLeft ? -swWidth : swWidth}px,0,0)`;
            incoming.style.transition = TRANSITION;
            incoming.style.transform  = '';
            setTimeout(() => {
                renderGrid(grid);
                grid.style.transition = '';
                grid.style.transform  = '';
                grid.style.willChange = '';
                if (discard?.parentNode)  discard.remove();
                if (incoming?.parentNode) incoming.remove();
                swPanelPrev = swPanelNext = null;
                swCooldown = false;
            }, DURATION_MS + 50);
            swFired = true;
        } else {
            snapBack();
        }
    });

    grid.addEventListener('pointercancel', e => {
        if (!e.isPrimary || !swListening) return;
        swListening = false;
        try { grid.releasePointerCapture(e.pointerId); } catch (_) { /* never captured, or the pointer has gone */ }
        if (swDragging) {
            swDragging = false;
            snapBack();
        } else {
            swCooldown = false;
        }
    });

    grid.addEventListener('click', e => {
        if (swFired) { swFired = false; return; }
        const cell = /** @type {Element} */ (e.target).closest('[data-iso]');
        if (!cell) return;
        const iso = /** @type {HTMLElement} */ (cell).dataset.iso ?? '';
        if (!fromISO || toISO)  { fromISO = iso; toISO = ''; }
        else if (iso < fromISO) { fromISO = iso; toISO = ''; }
        else                    { toISO   = iso; }
        hoverISO = '';
        focusISO = iso;   // the Tab stop follows the last day picked
        commit();
    });

    /** Arrow keys move a day (±1) or a week (±7); Home/End to the row's Sunday/Saturday; Page Up/Down a month.
     *  Crossing a month edge turns the page. */
    const KEY_STEP = /** @type {Record<string, number>} */ ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 });
    grid.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); /** @type {HTMLElement} */ (e.target).click(); return; }
        const from = /** @type {HTMLElement} */ (e.target).dataset?.iso;
        if (!from || !(e.key in KEY_STEP || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key))) return;
        e.preventDefault();
        const d = parseISODate(from);
        if (e.key in KEY_STEP) d.setDate(d.getDate() + KEY_STEP[e.key]);
        else if (e.key === 'Home' || e.key === 'End') d.setDate(d.getDate() + (e.key === 'Home' ? -d.getDay() : 6 - d.getDay()));
        else {   // the same day a month away, or that month's last
            const delta = e.key === 'PageUp' ? -1 : 1;
            d.setDate(Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + delta + 1, 0).getDate()));
            d.setMonth(d.getMonth() + delta);
        }
        if (d.getFullYear() < CONFIG.MIN_YEAR || d.getFullYear() > CONFIG.MAX_YEAR) return;   // the bounds, as the arrows
        focusISO = formatISO(d);
        yr = d.getFullYear(); mo = d.getMonth();
        // The keyboard previews a half-drawn range as the pointer does.
        if (fromISO && !toISO) hoverISO = focusISO > fromISO ? focusISO : '';
        render();
        /** @type {HTMLElement|null} */ (grid.querySelector(`[data-iso="${focusISO}"]`))?.focus();
    });

    // Only with a real cursor: iOS fires mouseover on touch, which would show a stale preview range.
    const _supportsHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (_supportsHover) {
        grid.addEventListener('mouseover', e => {
            if (swDragging || !fromISO || toISO) return;
            const iso = (/** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-iso]')))?.dataset.iso || '';
            if (iso === hoverISO) return;
            hoverISO = iso;
            renderGrid(grid);
        });

        grid.addEventListener('mouseleave', () => {
            if (!hoverISO) return;
            hoverISO = '';
            renderGrid(grid);
        });
    }

    render();
    updateChips();

    return {
        /**
         * Clear the range. `keepView` leaves the month on screen, as a save wants: moving back to today would switch
         * the banner's year under "✓ Recorded" (owner decision).
         * @param {{ keepView?: boolean }} [o]
         */
        reset({ keepView = false } = {}) {
            fromISO = toISO = hoverISO = focusISO = '';
            if (!keepView) {
                yr = new Date().getFullYear();
                mo = new Date().getMonth();
            }
            fromInput.value = toInput.value = '';
            toInput.dispatchEvent(new Event('change'));
            render();
            updateChips();
        },
        /** Redraw the month in view, its range and view kept. */
        refresh() { renderGrid(grid); },
    };
}
