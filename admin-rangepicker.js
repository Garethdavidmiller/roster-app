// @ts-check
/**
 * admin-rangepicker.js — Inline date-range picker calendar for admin.html.
 *
 * Owns: buildRangePicker() — creates an inline swipe-able month calendar
 *   wired to hidden <input type="date"> elements and chip labels.
 * Does NOT own: AL/sick save logic, week grid, or any other admin section.
 */

import { CONFIG, DAY_NAMES, MONTH_NAMES, formatISO, parseISODate, SWIPE_THRESHOLD, SWIPE_VELOCITY } from './roster-data.js';
import { formatWeekdayDate } from './date-format.js';

/**
 * Returns an array of ISO date strings from fromVal to toVal inclusive,
 * or null if the range is invalid (to < from), or [] if either input is empty.
 * Max-day validation is the caller's responsibility.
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

/**
 * Builds an inline date-range calendar inside #{prefix}RangePicker and wires it to the hidden <input
 * type="date"> elements #{prefix}From / #{prefix}To. It moves between CONFIG.MIN_YEAR and MAX_YEAR only, as
 * every other date control does: outside them the Calendar cannot show a day and there are no bank holidays
 * to count leave against.
 * @param {string} prefix  'al' | 'sick'
 * @param {{ onViewYearChange?: (year:number) => void, dayKinds?: (isos: string[]) => Map<string, string> }} [opts]
 *   `onViewYearChange` fires when the DISPLAYED month crosses into a different year — see
 *   `notifyView` for why it is the year and not the month, and why it never fires on build.
 *   `dayKinds` names each shown day's KIND ('early', 'rest', 'al'… — `dayKindOn`), asked once per month drawn; each
 *   day carries it as `data-kind`, for a design to colour (Satin). A day it does not name, or a throw, leaves none.
 * @returns {{ reset: (o?: { keepView?: boolean }) => void, refresh: () => void }} `reset` for post-save clearing;
 *   `refresh` redraws the month in view, as it stands, when what `dayKinds` answers has changed (another member, a
 *   record saved or read)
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
    /** The day holding the calendar's ONE Tab stop — where the keyboard last was (see `renderGrid`). */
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

    /** May the view move one month this way? Never past CONFIG.MIN_YEAR's January or MAX_YEAR's December —
     *  and, on a device whose clock is already outside them, only back towards them.
     *  @param {number} delta -1 | +1 */
    const canMove = (delta) => delta < 0 ? yr * 12 + mo > CONFIG.MIN_YEAR * 12 : yr * 12 + mo < CONFIG.MAX_YEAR * 12 + 11;

    /** @param {number} delta -1 | +1 — a no-op at the bounds */
    function moveMonth(delta) {
        if (!canMove(delta)) return;
        mo += delta;
        if (mo > 11) { mo = 0; yr++; }
        if (mo < 0)  { mo = 11; yr--; }
    }

    /**
     * Tell the consumer the displayed YEAR changed.
     *
     * **NOT called from `moveMonth`, which is the obvious place and the wrong one.** `buildAdjPanel` moves
     * the month, renders an off-screen panel and then restores `yr`/`mo` by direct assignment — so a hook
     * inside `moveMonth` fires twice on every swipe START, naming a year nobody is looking at, and the
     * restore never corrects it. It is called from the two places the view genuinely COMMITS: `render`, and
     * the swipe's own commit branch, which sets the label itself rather than calling `render`.
     *
     * Seeded with the build-time year so it never fires on init. Year rather than month because that is the
     * only granularity an entitlement has.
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
    /** An arrow at a bound is `aria-disabled` and faded, as the Calendar's own (`updateNavButtonState`),
     *  never `disabled`: that would drop a keyboard user's focus from the arrow they had just pressed.
     *  Its click is already a no-op there — `moveMonth` refuses.
     *  @param {HTMLButtonElement} btn @param {boolean} ok */
    const paintArrow = (btn, ok) => { btn.setAttribute('aria-disabled', String(!ok)); btn.style.opacity = ok ? '' : '0.4'; };
    /** The month's name and its two arrows: `render` paints them, and so does a swipe's commit, which
     *  does not call `render` — leaving the arrows as they were for the month it had left. */
    function paintNav() {
        label.textContent = `${MONTH_NAMES[mo]} ${yr}`;
        paintArrow(prevBtn, canMove(-1));
        paintArrow(nextBtn, canMove(+1));
    }
    prevBtn.addEventListener('click', () => { moveMonth(-1); render(); });
    nextBtn.addEventListener('click', () => { moveMonth(+1); render(); });
    clearBtn.addEventListener('click', () => {
        // The ✕ hides itself once nothing is chosen (`updateChips`), and a hidden button that held focus
        // drops a keyboard user to <body>. So focus moves to the calendar's one Tab stop — the day a new
        // start is picked from — and only when it was on the ✕.
        const hadFocus = document.activeElement === clearBtn;
        fromISO = toISO = hoverISO = '';
        fromInput.value = toInput.value = '';
        toInput.dispatchEvent(new Event('change'));
        render();
        updateChips();
        if (hadFocus) /** @type {HTMLElement|null} */ (grid.querySelector('[tabindex="0"]'))?.focus({ preventScroll: true });
    });

    /** "Fri 18 Sep" — date-format.js owns the words. @param {string} iso */
    function fmt(iso) {
        return formatWeekdayDate(parseISODate(iso));
    }

    /**
     * A chip's words: on a narrow chip "Sun" / "13 Dec", never "Sun 13" / "Dec" — the day and month are one
     * span (`.rp-chip-date`, nowrap), inside one wrapper, so the flex chip lays out one item.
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

    // Renders a month grid into any target element for the current yr/mo state.
    /** @param {any} target */
    function renderGrid(target) {
        // SUNDAY-FIRST. This picker books leave beside a week grid and a Calendar that run Sunday–Saturday;
        // Monday-first put Sunday, the one day leave can never be booked on, under a different column than
        // every other view of the same week. Operations' plain date fields stay Monday-first (date-picker.js)
        // — they pick a day, not a stretch of a roster week.
        const startOff    = new Date(yr, mo, 1).getDay(); // Sun = 0
        const daysInMonth = new Date(yr, mo + 1, 0).getDate();
        const todayISO    = formatISO(new Date());
        const previewEnd  = !toISO && fromISO && hoverISO > fromISO ? hoverISO : toISO;
        // Every pick and every hover rebuilds, which would take a keyboard user's focus to <body>; the same
        // date gets it back, below.
        const active      = /** @type {HTMLElement|null} */ (document.activeElement);
        const focusedIso  = active && target.contains(active) ? active.dataset.iso || '' : '';
        // ONE TAB STOP PER CALENDAR — a roving tabindex, as the Calendar's own grid (calendar-keyboard.js); a
        // stop per day cost ~62 Tab presses to cross the two open cards. The stop sits on the day the
        // keyboard last reached, else the chosen start, else today, else the 1st; arrows move it (the keydown
        // handler below). A swipe's off-screen neighbour (`buildAdjPanel`) gets no stop at all.
        const inView      = (/** @type {string} */ iso) => !!iso && iso.startsWith(`${yr}-${String(mo + 1).padStart(2, '0')}-`);
        const stop        = target === grid
            ? [focusISO, focusedIso, fromISO, todayISO].find(inView) || `${yr}-${String(mo + 1).padStart(2, '0')}-01` : '';
        target.innerHTML  = '';
        ['S','M','T','W','T','F','S'].forEach(d => {
            const el = document.createElement('div');
            el.className = 'rp-dow';
            el.textContent = d;
            target.appendChild(el);
        });
        for (let i = 0; i < startOff; i++) {
            const el = document.createElement('div');
            el.className = 'rp-day rp-filler';
            target.appendChild(el);
        }
        /** @type {Map<string, string>} */ let kinds = new Map();
        if (opts.dayKinds) {
            const isos = Array.from({ length: daysInMonth }, (_, i) => `${yr}-${String(mo + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`);
            try { kinds = opts.dayKinds(isos) ?? kinds; } catch (e) { console.warn('[rangepicker] dayKinds failed:', e); }
        }
        for (let d = 1; d <= daysInMonth; d++) {
            const iso = `${yr}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
            const el  = document.createElement('div');
            el.className  = 'rp-day';
            const kind = kinds.get(iso);
            if (kind) el.dataset.kind = kind;
            el.textContent = String(d);
            el.dataset.iso = iso;
            el.tabIndex    = iso === stop ? 0 : -1;
            el.setAttribute('role', 'button');
            // Full-date accessible name — the bare day number alone gives a screen
            // reader no month/weekday/year context.
            const isSel = iso === fromISO || iso === toISO;
            const inRange = !!(fromISO && toISO && iso > fromISO && iso < toISO);
            const dow = parseISODate(iso).getDay();
            let aria = `${DAY_NAMES[dow]} ${d} ${MONTH_NAMES[mo]} ${yr}`;
            if (iso === fromISO) aria += ', selected start';
            else if (iso === toISO) aria += ', selected end';
            else if (inRange) aria += ', in selected range';
            if (iso === todayISO) aria += ', today';
            el.setAttribute('aria-label', aria);
            el.setAttribute('aria-pressed', String(isSel || inRange));
            if (iso === todayISO) el.classList.add('rp-today');
            if (iso === fromISO)  el.classList.add('rp-from');
            if (iso === toISO)    el.classList.add('rp-to');
            if (fromISO && previewEnd && iso > fromISO && iso < previewEnd)
                el.classList.add(toISO ? 'rp-in-range' : 'rp-preview');
            if (!toISO && fromISO && iso === hoverISO && iso > fromISO)
                el.classList.add('rp-preview', 'rp-preview-end');
            target.appendChild(el);
        }
        if (focusedIso) /** @type {HTMLElement|null} */ (target.querySelector(`[data-iso="${focusedIso}"]`))?.focus({ preventScroll: true });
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
        // Always notify listeners — including when `to` is cleared (restarting a range by tapping a new start
        // after a complete range) — or the consumer's preview and Record button stay on the previous range
        // and the button silently no-ops. The consumer's handler treats an empty range as zero working days
        // (button disabled, preview cleared).
        toInput.dispatchEvent(new Event('change'));
        updateChips();
        render();
    }

    // Build an adjacent month panel for carousel animation.
    // Temporarily shifts yr/mo by delta, renders into a new div, then restores state.
    /** @param {number} delta */
    function buildAdjPanel(delta) {
        const savedMo = mo, savedYr = yr;
        // The month is moved here only to RENDER an off-screen neighbour, and moved straight back. Nothing
        // outside may hear about it: on a swipe that starts in January or December the neighbour is in
        // another year, and a listener told so is never corrected if the reader snaps back. The suppression
        // is here rather than at the call site because it belongs to this function's trick — and it is what
        // keeps the obvious simplification, notifying from `moveMonth`, harmless. TODAY NOTHING HERE NOTIFIES, so
        // deleting the suppression alone changes nothing a test can see (Admin audit, 16 Dec 2026, which found the
        // old "mutation-checked" claim untrue); what IS held is the behaviour — a swipe from January that snaps
        // back announces no year (test/admin-rangepicker.test.mjs) — which fails once both are changed.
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

    // Carousel swipe — same pattern as the week grid's, in admin-week-swipe.js.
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
        // `will-change` too, as the commit branch resets it: a layer kept promoted after every snap-back.
        setTimeout(() => { discardAdj(); grid.style.transition = ''; grid.style.willChange = ''; swCooldown = false; }, DURATION_MS + 50);
    }

    grid.addEventListener('pointerdown', e => {
        // A right or middle press is not a swipe — and the context menu it opens can take the release
        // that would have ended one, leaving the month to follow the mouse (calendar-swipe.js's guard).
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (!e.isPrimary || swCooldown) return;
        navigator.vibrate?.(0);
        swStartX = e.clientX; swStartY = e.clientY; swStartT = e.timeStamp;
        swListening = true; swDragging = false; swFired = false; swHaptic = false;
    });

    // A RELEASE THE GRID NEVER HEARD ENDS THE PRESS HERE. Before the swipe is sure of itself nothing is
    // captured, so a press released off the grid reaches only the document — and the grid would keep
    // listening, slide after the mouse with no button held, and take the next click as the end of a swipe.
    // Bubble phase: a release on the grid has already been handled.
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
            if (Math.abs(dy) >= Math.abs(dx)) { swListening = false; return; } // vertical — let browser scroll
            // Horizontal intent confirmed — build carousel
            swWidth = Math.ceil(clip.getBoundingClientRect().width);
            // On `grid`, never `clip`: a capture target's events don't reach its children. It THROWS when the
            // pointer has already gone, which would leave the swipe listening with no panels built — so it
            // abandons, as the week swipe does (admin-week-swipe.js).
            try { grid.setPointerCapture(e.pointerId); } catch { swListening = false; return; }
            grid.style.transition = 'none';
            grid.style.willChange = 'transform';
            // No neighbour past a bound: there is no month there to swipe to.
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
        try { grid.releasePointerCapture(e.pointerId); } catch (_) { /* a pointer already gone throws; the capture ends with this pointerup anyway */ }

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
            notifyView();   // this branch paints its own nav rather than calling `render`
            // Slide both panels to their committed positions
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
        try { grid.releasePointerCapture(e.pointerId); } catch (_) { /* never captured (capture waits for a sideways move), or the pointer has gone */ }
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

    /** Arrow keys move a day (±1) or a week (±7); Home/End go to the row's Sunday/Saturday;
     *  Page Up/Down a month. Crossing a month edge turns the page, as a swipe would. */
    const KEY_STEP = /** @type {Record<string, number>} */ ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 });
    grid.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); /** @type {HTMLElement} */ (e.target).click(); return; }
        const from = /** @type {HTMLElement} */ (e.target).dataset?.iso;
        if (!from || !(e.key in KEY_STEP || ['Home', 'End', 'PageUp', 'PageDown'].includes(e.key))) return;
        e.preventDefault();
        const d = parseISODate(from);
        if (e.key in KEY_STEP) d.setDate(d.getDate() + KEY_STEP[e.key]);
        else if (e.key === 'Home' || e.key === 'End') d.setDate(d.getDate() + (e.key === 'Home' ? -d.getDay() : 6 - d.getDay()));
        else {   // the same day a month away — or that month's last, when it is shorter
            const delta = e.key === 'PageUp' ? -1 : 1;
            d.setDate(Math.min(d.getDate(), new Date(d.getFullYear(), d.getMonth() + delta + 1, 0).getDate()));
            d.setMonth(d.getMonth() + delta);
        }
        if (d.getFullYear() < CONFIG.MIN_YEAR || d.getFullYear() > CONFIG.MAX_YEAR) return;   // the bounds, as the arrows
        focusISO = formatISO(d);
        yr = d.getFullYear(); mo = d.getMonth();
        // While a range is half-drawn, the keyboard previews it as the pointer does.
        if (fromISO && !toISO) hoverISO = focusISO > fromISO ? focusISO : '';
        render();
        /** @type {HTMLElement|null} */ (grid.querySelector(`[data-iso="${focusISO}"]`))?.focus();
    });

    // Hover preview only on devices with a real cursor — guards iOS from firing
    // mouseover on touch and showing a stale preview range.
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
         * Clear the range. `keepView` leaves the month on screen where it is — what a save wants: the reader
         * is still looking at the year they just booked in, and moving the picker back to today would switch
         * the banner's year under "✓ Recorded" (owner's decided default, 10 Nov 2026).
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
        /** Redraw the month in view as it stands — its range and its view kept. */
        refresh() { renderGrid(grid); },
    };
}
