// @ts-check
/**
 * admin-week-editor.js — the seven-day grid, its pills, and everything staged but not yet saved.
 *
 * The grid, its per-row pills and the Save button's read of what is staged: deciding what a week SHOULD
 * say, up to `executeSave`. The bulk bar is admin-bulk-bar.js; the preview's words, admin-day-change.js.
 *
 * ── STAGED IS NOT SAVED, AND THE DIFFERENCE IS LOAD-BEARING ─────────────────────────────────────
 *
 * `hasStagedEdits` (with the bulk bar's ticks and type, `bulkWorkOnScreen`) keeps a background refresh off an admin
 * mid-edit, and it counts BOTH directions: a row given a type that is not an unchanged prefill (a staged change)
 * and a prefilled row with its type taken away (a staged REMOVAL). Counting only the first lets a
 * refresh discard staged removals while the page still believes it has unsaved changes.
 *
 * ── AN UNREAD MEMBER IS NOT A MEMBER WITH NO CHANGES ────────────────────────────────────────────
 *
 * The load is staged per member, so the grid can be asked to draw somebody never fetched: seven
 * base-roster days would look like a clear week. It draws a loading state, and a distinct FAILED one —
 * "Loading…" over a stopped load is the same false claim in the patient direction.
 *
 * Permissions, feedback and the dirty-state marker arrive through `initWeekEditor`, which is what
 * keeps this out of a cycle with the coordinator that wires it.
 */

import { teamMembers, getBaseShift, getShiftBadge, getSpecialDayBadges, DAY_NAMES, MONTH_ABB, isWorkedShift } from './roster-data.js';
import { escapeHtml } from './html-utils.js';
import { restDayLeaveDates } from './al-swapped-days.js';
import { USE_A_LEAVE_DAY, restDayWarning } from './admin-week-collect.js';
import { isRestShift, isBeforeMemberStart, OTHER_FLAVOURS, isChristmasOrBoxingDay, christmasDayName, contractEvidence, isContractedWorkOverride } from './override-utils.js';
import { formatDisplay, retryButtonHtml } from './admin-period-dates.js';
import { formatDayMonth, formatISO, isSunday, parseISODate } from './date-format.js';
import { isChristmasLeaveDay, resolveDayShift } from './christmas-leave.js';
import { TYPES, PILL_TYPES, typePillHtml } from './admin-shift-types.js';
import { weekStepAllowed, weekSunday } from './admin-shift-rules.js';
import { restrictDayPills } from './admin-day-pills.js';
import { hasOverrideAuthorityFor, loadFailedFor, loadOverrides } from './admin-override-store.js';
// The row's own appearance rules (admin-week-row-state.js), under the same names.
import { _syncOtherRdwWarn, _syncOtherSpareMode, _activateRow, _syncOverwriteBadge, _deactivateRow, isStagedRow, prefillRow,
         rosteredWords } from './admin-week-row-state.js';
// The bulk bar (admin-bulk-bar.js), recounted here with the rows.
import { initBulkBar, updateBulkSelCount, resetBulkPills } from './admin-bulk-bar.js';
// The grid's time boxes — typed formatting and the HH:MM check, by clock-input.js's rule.
import { initTimeInputs } from './admin-time-inputs.js';
import { previewChanges, gridPreviewHtml, stagedCountWords, nowShows } from './admin-day-change.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {Parameters<typeof prefillRow>[1]} OverrideRow  a saved change, as the store keeps it */

/** What a member still signed in after leaving the roster is told, on every card (admin-app.js). */
export const NOT_ON_ROSTER_LINE = 'Your account is no longer on the roster — please contact the admin.';

// ── INJECTED ──────────────────────────────────────────────────────────────────
let _canPickMember = false;   // admin or manager: the member field is theirs to change
/** @type {() => void} */              let _markChanged  = () => {};
/** @type {(m: string) => Map<string, any>} */ let buildMemberDateMap = () => new Map();

/** Delegated listeners are attached once per page life — see the note inside initWeekEditor. */
let _wired = false;


/**
 * @param {object} deps
 * @param {boolean} deps.canPickMember  admin or manager
 * @param {() => void} deps.markChanged
 * @param {(m: string) => Map<string, any>} deps.memberDateMap
 * @returns {void}
 */
export function initWeekEditor(deps) {
    _canPickMember    = deps.canPickMember;
    _markChanged      = deps.markChanged;
    buildMemberDateMap = deps.memberDateMap;
    // DEPS ABOVE EVERY TIME; WIRING ONCE: `initOverrides` can run twice (the in-place login), and a second
    // attach of these DELEGATED listeners double-fires every click — one tap both arms AND runs Delete.
    if (_wired) return;
    _wired = true;
    // The bar reads the live deps above through these, so wiring it once is enough.
    initBulkBar({ memberDateMap: m => buildMemberDateMap(m), markChanged: () => _markChanged(), recount: updateSaveBtn });
    initTimeInputs();
}

/** True when the week grid holds STAGED work, BOTH directions (the header): it stops a re-render over edits
 *  (loadOverrides; the page's own writes then redraw only their days, admin-own-write.js) and feeds the
 *  unsaved-changes guard. The row test is `isStagedRow` (admin-week-row-state.js), as a kept draft's is. */
export function _hasStagedEdits() {
    const weekGrid = document.getElementById('weekGrid');
    if (!weekGrid) return false;
    return [...weekGrid.querySelectorAll('.day-row')].some(r => isStagedRow(/** @type {HTMLElement} */ (r)));
}

/** Return every row in the week grid to its unstaged state, after a save — here, with the row lifecycle. @returns {void} */
export function resetStagedRows() {
    document.getElementById('weekGrid')?.querySelectorAll('.day-row').forEach(rowEl => {
        const row      = /** @type {HTMLElement} */ (rowEl);
        const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
        const pills    = row.querySelectorAll('.type-pill-btn');
        const s        = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-start'));
        const e        = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-end'));
        if (checkbox) _deactivateRow(row, checkbox, pills, s, e);
    });
}

/** The week grid's line on a Boxing Day worked when due at work: where its day in lieu goes (owner decision — it
 *  can be taken from 27 December, and is spent where it is needed: boxingDayLieuYear, al-entitlement.js). Every grade
 *  alike, a Dispatcher included (owner decision). @param {number} boxingYear */
function boxingLieuNote(boxingYear) {
    return `Boxing Day worked when due at work: one extra day of annual leave, in place of this one, can be taken from 27 December. If leave later in December ${boxingYear} runs past that year’s allowance, it covers that; otherwise it is added to the ${boxingYear + 1} allowance`;
}

/**
 * Bring a row's Other choices into view once its Other pill is picked. They open BELOW the row's time boxes, so on a
 * phone, on a lower row, the flavour chips — the decision the pill has just asked for — can open under the Unsaved
 * bar with nothing to say they are there. `nearest` moves the page no further than it must;
 * the root's scroll padding (admin.css → `#stagedBar`) keeps them clear of the bar. Two frames late, because the pick
 * may be the change that raises the bar, and the bar's height (`--staged-bar-h`, admin-app.js) is only measured at the
 * next frame's layout: scrolled at once, the padding would still read a hidden bar's. Instant under reduced motion.
 * Only on the pill's own click: bulk apply and a restored draft never move the page.
 * @param {HTMLElement} row
 */
function revealOtherChoices(row) {
    const opts = /** @type {HTMLElement|null} */ (row.querySelector('.other-opts'));
    if (!opts || opts.hidden || typeof requestAnimationFrame !== 'function') return;
    const motion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!opts.hidden && opts.isConnected) opts.scrollIntoView({ block: 'nearest', behavior: motion });
    }));
}

/** The Sunday of the week containing dateStr, as a new Date — through `weekSunday` (admin-shift-rules.js), the
 *  grid's ONE week start, which `sameWeek` reads too — or null for anything that is not a real day.
 *  @param {string} dateStr @returns {Date|null} */
function getSundayOfWeek(dateStr) {
    const iso = weekSunday(dateStr);
    return iso ? parseISODate(iso) : null;
}

/**
 * The week navigator's words — "19–25 Jul 2026", "30 Aug–5 Sep 2026", "27 Dec 2026–2 Jan".
 *
 * A DELIBERATE SHORT HELPER, the one surface date-format.js → `formatDayMonthYear` names as unable to fit the
 * full month (owner decision): the full form ellipsises almost every week at 320px and many at 375px. The short
 * form fits every week at 375px, and takes a second line at 320px rather than an ellipsis (owner decision —
 * admin.css `.week-nav-label`; `e2e/responsive.spec.js`).
 *
 * Same-month ranges collapse and the en-dash is tight (a few pixels more cut the 📅 at 375px). Across New
 * Year it names the year it STARTS in, "27 Dec 2026–2 Jan" ("…2 Jan 2027" would put 27 December in 2027).
 *
 * EVERY WEEK NAMES ITS YEAR (owner decision): "6–12 Dec 2026", as Pay's payslip and the picker it opens name
 * theirs; the week across New Year keeps the year it starts in, as above.
 * @param {Date} sunday @param {Date} saturday
 */
export function shortWeekLabel(sunday, saturday) {
    // THE RANGE STAYS WHOLE (owner decision): no-break spaces and word joiners, so a second line takes the
    // YEAR ("29 Nov–5 Dec" over "2026"), never half a date; across New Year the break is after the dash.
    const whole = (/** @type {string} */ s) => s.replace(/ /g, '\u00a0');
    const to = '\u2060–\u2060';
    const year = ` ${saturday.getFullYear()}`;
    if (sunday.getMonth() === saturday.getMonth()) return `${sunday.getDate()}${to}${whole(formatDayMonth(saturday))}${year}`;
    return sunday.getFullYear() !== saturday.getFullYear()
        ? `${whole(`${formatDayMonth(sunday)} ${sunday.getFullYear()}`)}–${whole(formatDayMonth(saturday))}`
        : `${whole(formatDayMonth(sunday))}${to}${whole(formatDayMonth(saturday))}${year}`;
}

/**
 * The week nav label: the Sun–Sat range containing dateStr, highlighted when it is this week.
 * @param {string} dateStr  YYYY-MM-DD
 */
export function updateWeekNavLabel(dateStr) {
    if (!dateStr) return;
    const sunday   = getSundayOfWeek(dateStr);
    if (!sunday) return;
    const saturday = new Date(sunday);
    saturday.setDate(sunday.getDate() + 6);
    const label = document.getElementById('weekNavLabel');
    if (label) {
        label.textContent = shortWeekLabel(sunday, saturday);
        // The NAME leads with the week it shows (WCAG 2.5.3 Label in Name), written beside the text so
        // the two cannot describe different weeks.
        label.setAttribute('aria-label', `${label.textContent} — pick a date to jump to the week it falls in`);
        const todaySun = new Date();
        todaySun.setDate(todaySun.getDate() - todaySun.getDay());
        label.classList.toggle('is-current-week', sunday.toDateString() === todaySun.toDateString());
    }
    // NO ARROW INTO A WEEK OUTSIDE THE CONFIGURED YEARS — `weekStepAllowed`.
    for (const [id, n] of /** @type {Array<[string, number]>} */ ([['prevWeekBtn', -7], ['nextWeekBtn', 7]])) { const b = /** @type {HTMLButtonElement|null} */ (document.getElementById(id)); if (b) b.disabled = !weekStepAllowed(dateStr, n); }
}

/** What one day's row is drawn from. @param {TeamMember} member @param {Date} date @param {OverrideRow|undefined} existing the record that wins the day */
function gridDay(member, date, existing) {
    const dateISO = formatISO(date), baseShift = getBaseShift(member, date), sunday = isSunday(dateISO), xmasDue = isChristmasLeaveDay(member, date);
    // CHRISTMAS LEAVE — the Base roster column shows AL, as the Calendar does (christmas-leave.js, the
    // SAME resolver), never the REST `getBaseShift` makes it (owner decision). Only the badge
    // changes: every rule below reads `baseShift` (work there is RDW).
    const drawn = (/** @type {OverrideRow|null} */ ov) => resolveDayShift(ov, baseShift, sunday, true, isChristmasOrBoxingDay(dateISO)).shift;
    return { member, date, dateISO, existing, baseShift, sunday, baseIsRest: isRestShift(baseShift), xmasDue, xmasDay: christmasDayName(dateISO),
        xmasShows: xmasDue ? drawn(existing ?? null) : '', baseShown: xmasDue ? drawn(null) : baseShift };
}
/** @typedef {ReturnType<typeof gridDay>} GridDay */

/** What a row says about 25 or 26 December: an old entry the Calendar hides, leave there that is never counted, or a
 *  worked Boxing Day's day in lieu. @param {GridDay} day */
function christmasNote({ date, existing, xmasDue, xmasDay, xmasShows }) {
    // A Spare or an Other day saved on such a day is not drawn on the Calendar
    // (`isOverrideDisplaySuppressed`), so the row says so, and how it goes: its pill is on for that one act.
    const hiddenKind = !xmasDay ? '' : existing?.type === 'spare_shift' ? 'Spare' : existing?.type === 'other' ? 'Other day' : '';
    if (hiddenKind) return `${xmasDay}: an old ${hiddenKind} entry is saved here but doesn’t show on the Calendar — select Other to remove it`;
    if (!xmasDue) return '';
    if (xmasShows === 'AL') return `${xmasDay}: due at work, so on annual leave that is never counted — nothing to record`;
    return date.getDate() === 26 && isWorkedShift(xmasShows) ? boxingLieuNote(date.getFullYear()) : '';
}

/** LEAVE SAVED OVER A REST DAY THE PATTERN DOES NOT HAVE (owner decision): the Base roster column
 *  shows the PATTERN, so such leave would read as leave on that shift, contradicting the leave sheet's
 *  "costs nothing". The record's own evidence (`contractEvidence`) is what `consumesEntitlement`
 *  reads, so the row says so too. The pattern day is named as the Base roster column names it (`rosteredWords`):
 *  a time, Spare, or an Other day such as the training pattern's — never "Spare day" for every non-time day.
 *  @param {GridDay} day */
function freeLeaveNote({ existing, baseShift, baseIsRest, xmasDue, sunday }) {
    if (existing?.type !== 'annual_leave' || baseIsRest || xmasDue || sunday
        || isContractedWorkOverride(contractEvidence(existing), baseShift) !== false) return '';
    const words = rosteredWords(baseShift).replace('-', '–');
    return `This leave was saved over a rest day, not the ${/\d\d:\d\d| day$/i.test(words) ? words : `${words} day`} on the pattern, so it uses none of the allowance`;
}

/** The lines under a row's pills: what the day cannot take, and what its record means. @param {GridDay} day */
function rowNotesHtml(day) {
    const { member, date, sunday, xmasDay } = day;
    const note = (/** @type {string} */ cls, /** @type {string} */ html) => html ? `<span class="${cls}">${html}</span>` : '';
    return [
        note('sunday-note', sunday ? `Sunday isn’t a contracted day — work is recorded as Rest Day Working (RDW); leave, absence and Other days can’t be recorded${xmasDay ? `, nor a Spare turn on ${xmasDay}` : ', but a Spare turn can'}` : ''),
        note('christmas-note', escapeHtml(christmasNote(day))),
        note('free-leave-note', escapeHtml(freeLeaveNote(day))),
        // TWO DAYS THAT TAKE NO CHANGE, refused at the pills with the reason in the row (backstop: checkDayRules):
        // before the start date, and an Other day or Spare turn on 25 or 26 December (owner; admin-day-pills.js).
        isBeforeMemberStart(member, date)
            ? note('start-note', `Before the start date (${formatDisplay(formatISO(/** @type {Date} */ (member.startDate)))}) — the Calendar doesn’t show changes here, so none can be recorded`)
            : note('christmas-note', xmasDay && !sunday ? `${xmasDay} can’t be an Other day — training, meetings and the rest — or a Spare turn` : ''),
    ].join('\n                ');
}

/** The Other pill's own choices, under the row until it is picked. @param {GridDay} day @param {string} their */
function otherChoicesHtml({ baseShift, baseIsRest, xmasDue, xmasDay }, their) {
    return `
                <span class="other-flavour-group" role="group" aria-label="Type of day">
                    ${Object.entries(OTHER_FLAVOURS).map(([k, f]) =>
                        `<button type="button" class="other-flavour-btn" data-flavour="${k}" aria-pressed="false">${f.full}</button>`
                    ).join('\n                    ')}
                    <button type="button" class="other-flavour-btn other-flavour-spare" data-flavour="SPARE" aria-pressed="false"><span aria-hidden="true">📋</span> Spare</button>
                </span>
                <label class="other-rdw-label"><input type="checkbox" class="other-rdw-cb"${baseIsRest ? ' checked disabled' : ''}> Pay as Rest Day Working (RDW)</label>
                ${baseIsRest ? `<span class="other-rdw-auto">Always ticked here: ${xmasDue ? `the station is closed on ${xmasDay}` : `it’s a rest day on ${their} base roster`}, so this day is paid as Rest Day Working</span>` : ''}
                <span class="other-rdw-warn" hidden>Originally rostered ${escapeHtml(rosteredWords(baseShift))} this day — RDW pays it as Rest Day Working instead</span>
                <span class="other-opts-hint">Pick a type above. The times are optional: leave them blank to pay the rostered shift, or eight hours on a rest day.</span>`;
}

/** A row's markup. @param {GridDay} day @param {boolean} isToday @param {string} badgeHTML the day's markers */
function rowHtml(day, isToday, badgeHTML) {
    const { member, date, dateISO, existing, baseShown, baseIsRest, xmasDue, xmasDay } = day;
    // Whose roster the row talks about: a member booking for themselves reads "your", a manager "their".
    const [their, they] = _canPickMember ? ['their', 'they'] : ['your', 'you'];
    const name = DAY_NAMES[date.getDay()], number = date.getDate(), month = MONTH_ABB[date.getMonth()];
    // A per-row id links the time inputs to their inline error message (aria-describedby).
    const timeErrId = `timeErr-${dateISO}`;
    const timeBox = (/** @type {string} */ cls, /** @type {string} */ label) => `<input type="text" class="time-input ${cls}" inputmode="numeric" placeholder="HH:MM" maxlength="5" tabindex="-1" aria-label="${label} time (HH:MM)" aria-describedby="${timeErrId}">`;
    // TODAY'S DATE: its number in the navy pill, as the month's cell and Team's day head draw it (admin.css,
    // `.sp-today-num`); the words read "3 Nov" all the same.
    // The overwrite badge is drawn empty: `prefillRow` writes its words before the row is painted.
    return `
            <div class="col-check">
                <input type="checkbox" class="day-cb" id="day-cb-${dateISO}" aria-label="${name} ${number} ${month}">
            </div>
            <label class="col-day" for="day-cb-${dateISO}">
                <span class="day-name">${name}</span>
                <span class="day-date">${isToday ? `<span class="sp-today-num">${number}</span>` : number} ${month}${isToday ? '<span class="day-today-tag">Today</span>' : ''}${badgeHTML}${existing ? ' <span class="overwrite-badge"></span>' : ''}</span>
            </label>
            <div class="col-base">${getShiftBadge(baseShown, { showTime: true, member })}</div>
            <div class="col-pills">
                ${PILL_TYPES.map(t => typePillHtml(t)).join('\n                ')}
                ${rowNotesHtml(day)}
            </div>
            <div class="col-time">
                ${timeBox('day-start', 'Start')}
                <span class="time-sep">–</span>
                ${timeBox('day-end', 'End')}
                <span class="time-note">No time needed</span>
                <span class="time-hint">24-hour clock · up to 12 hours</span>
                <span class="time-error-msg" id="${timeErrId}" role="alert">That isn’t a time — use 00:00 to 23:59, e.g. 07:00</span>
            </div>
            <div class="col-rd-hint" hidden>${xmasDue ? `The station is closed on ${xmasDay} — use <strong>RDW</strong> if this day was worked`
                : `On ${their} roster this is a rest day — if ${they} worked it, choose <strong>RDW</strong> (Rest Day Working)`}</div>
            <!-- Rest-day warning (owner, 30 Nov 2026): never pre-pressed, and Save refuses the day until it is accepted. -->
            <div class="col-al-swap" role="group" aria-label="Leave on a rest day" hidden>
                <span class="al-swap-q">${restDayWarning(existing?.type === 'correction' && !baseIsRest, their)}</span>
                <span class="al-swap-opts"><button type="button" class="al-swap-btn" data-swap="yes" aria-pressed="false">${USE_A_LEAVE_DAY}</button></span>
            </div>
            <div class="other-opts" hidden>${otherChoicesHtml(day, their)}
            </div>`;
}

/** Everything a row answers to: its pills, tick, time boxes, rest-day warning and Other choices. @param {HTMLElement} row @param {GridDay} day */
function wireRow(row, { existing, baseShift }) {
    const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
    const pills    = /** @type {NodeListOf<HTMLButtonElement>} */ (row.querySelectorAll('.type-pill-btn'));
    const [startEl, endEl] = ['.day-start', '.day-end'].map(q => /** @type {HTMLInputElement} */ (row.querySelector(q)));
    /** The row is no longer an untouched prefill; `also`, what follows the edit. @param {() => void} [also] */
    const edited = (also) => { row.classList.remove('prefilled-existing'); also?.(); _markChanged(); updateSaveBtn(); };

    /** @param {HTMLButtonElement} pill @param {string} type */
    const pick = (pill, type) => {
        // The rest-day Shift hint and the rest-day leave warning follow the row from _activateRow /
        // _deactivateRow, on this path and every other (bulk apply, a kept draft, unticking).
        if (pill.classList.contains('active')) {
            _deactivateRow(row, checkbox, pills, startEl, endEl);
            // Time inputs return to tabindex=-1, so focus stays on the pill — unless it was on only
            // to remove a record the day no longer takes, and is off again (admin-week-row-state.js).
            if (pill.disabled) checkbox?.focus(); else pill.focus();
            return;
        }
        _activateRow(row, checkbox, pills, startEl, endEl, type);
        if (TYPES[type]?.fixed) return;
        // Shift or RDW pre-fill the base shift's times, unless something is already entered.
        if ((type === 'shift' || type === 'rdw') && !startEl.value && !endEl.value && baseShift.includes('-')) [startEl.value, endEl.value] = baseShift.split('-');
        // timesOptional (Other): no focus on the time input, whose keyboard covers the flavour controls.
        if (!TYPES[type]?.timesOptional) startEl.focus();
    };
    pills.forEach(pill => pill.addEventListener('click', () => {
        const type = pill.dataset.type ?? '', turnsOn = !pill.classList.contains('active');
        edited(() => pick(pill, type));
        if (type === 'other' && turnsOn) revealOtherChoices(row);
    }));

    checkbox?.addEventListener('change', () => {
        // Ticking stages nothing (the collector keys off dataset.type), so it is not a change.
        if (checkbox.checked) { if (!row.dataset.type) row.classList.add('selected'); }
        else {
            // UNTICKING NEVER DELETES A SAVED CHANGE (owner decision): a saved day goes back to its
            // record; any other is cleared. Removal is its type selected again, or ✕ in Saved Changes.
            const hadStaged = isStagedRow(row);
            if (existing) prefillRow(row, existing); else _deactivateRow(row, checkbox, pills, startEl, endEl);
            if (hadStaged) _markChanged();
        }
        updateSaveBtn();   // …which recounts the bulk bar too
    });

    // 'input' as well: the auto-format sets .value per keystroke, so WebKit never fires 'change' on leaving.
    for (const box of [startEl, endEl]) for (const ev of ['input', 'change']) box?.addEventListener(ev, () => edited());

    // The rest-day warning's ONE answer, a toggle: pressed accepts (the leave uses a leave day), pressed
    // again takes it back, and the day is refused at Save once more. There is no "no" — an unaccepted
    // warning is the day not saved (owner decision).
    row.querySelectorAll('.al-swap-btn').forEach(btn => btn.addEventListener('click', () => {
        const accepted = row.dataset.alSwap !== 'yes';
        if (accepted) row.dataset.alSwap = 'yes'; else delete row.dataset.alSwap;
        btn.setAttribute('aria-pressed', String(accepted));
        _markChanged(); updateSaveBtn();
    }));

    // Other-family sub-controls (the flavour toggle, the RDW tick) mark the grid changed like any edit.
    const flavours = row.querySelectorAll('.other-flavour-btn');
    flavours.forEach(btn => btn.addEventListener('click', () => {
        flavours.forEach(b => { b.classList.toggle('active', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
        edited(() => _syncOtherSpareMode(row));   // Spare hides RDW/times; Other-family flavours restore them
    }));
    row.querySelector('.other-rdw-cb')?.addEventListener('change', () => edited(() => _syncOtherRdwWarn(row)));
}

/**
 * Build the 7-day grid into container for dateStr's week (renderWeekGrid, and the swipe carousel's
 * neighbours). Reads fieldMember.value and _allOverrides; no side-effects on other state.
 * @param {HTMLElement} container
 * @param {string}      dateStr  YYYY-MM-DD
 */
export function buildWeekGridInto(container, dateStr) {
    const memberName = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value;
    const member     = teamMembers.find(m => m.name === memberName);
    const sunday     = member && dateStr ? getSundayOfWeek(dateStr) : null;
    if (!member || !sunday) return;

    const header = document.createElement('div');
    header.className = 'week-grid-header';
    header.innerHTML = `
        <div class="hdr-check"></div>
        <div class="hdr-day">Day</div>
        <div class="hdr-base">Base roster</div>`;
    container.appendChild(header);

    // Compute once for the whole 7-row loop instead of allocating a Date per row.
    const todayISO      = formatISO(new Date());
    const memberDateMap = buildMemberDateMap(member.name);   // priority-correct: manual beats roster_import
    /** Icon → meaning, for the legend below the grid; a Map, so a repeat lists once.
     *  @type {Map<string, string>} */
    const weekBadges = new Map();

    for (let i = 0; i < 7; i++) {
        const date = new Date(sunday);
        date.setDate(sunday.getDate() + i);
        const day = gridDay(member, date, memberDateMap.get(formatISO(date)));
        const { dateISO, existing, baseShift } = day, isToday = dateISO === todayISO;
        const badges = getSpecialDayBadges(date);
        badges.forEach(b => weekBadges.set(b.icon, b.title));

        const row = document.createElement('div');
        row.className = 'day-row' + (existing ? ' has-override' : '') + (isToday ? ' today' : '');
        // LEAVE ON A DAY THE CALENDAR SHOWS AS REST IS WARNED ABOUT (owner decision, `alSwapAsk`): a base rest day with
        // nothing settling it, or a rest day recorded on the day. Accepted, it uses a leave day (al-swapped-days.js).
        // `nowShows`: what the day shows NOW, for the before → after line (`stagedDayChanges`), from the Calendar's resolver.
        Object.assign(row.dataset, { date: dateISO, baseShift, baseIsRd: day.baseIsRest ? '1' : '', xmasDue: day.xmasDue ? '1' : '',
            alSwapAsk: restDayLeaveDates({ dates: [dateISO], memberObj: member, ovByDate: memberDateMap }).length ? '1' : '',
            nowShows: nowShows(existing, baseShift, dateISO, day.xmasDue), ...(existing ? { existingId: existing.id } : {}) });
        row.innerHTML = rowHtml(day, isToday, badges.map(b => `<span class="day-badge" role="img" aria-label="${b.title}">${b.icon}</span>`).join(''));
        container.appendChild(row);

        // What this day cannot take is off at its pills, with the reason — the Sunday rule's layer 1, 25 and 26
        // December, before the start date; Other offers Spare alone on an ordinary Sunday.
        restrictDayPills(row, { dateISO, member });
        // Pre-fill with existing override — mark as prefilled so Save button stays disabled until user edits
        if (existing) prefillRow(row, existing);
        wireRow(row, day);
    }

    // The day markers' meaning, for everybody (not only an `aria-label`): THIS week's icons only. admin.css.
    if (weekBadges.size) {
        container.insertAdjacentHTML('beforeend', `<div class="week-badge-legend">${[...weekBadges].map(([icon, title]) =>
            `<span class="wbl-item"><span class="wbl-icon" aria-hidden="true">${icon}</span>${escapeHtml(title)}</span>`).join('')}</div>`);
    }
}

/** Re-render the week grid for the selected member and date (or no member, loading, failed), and the bulk
 *  bar and Save button on every branch: a bar counting the previous week's rows has a Save that does nothing. */
export function renderWeekGrid() {
    const fieldMember = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'));
    const fieldDate   = /** @type {HTMLInputElement|null} */ (document.getElementById('fieldDate'));
    const weekGrid    = document.getElementById('weekGrid');
    const bulkBar     = document.getElementById('bulkBar');
    const memberName  = fieldMember?.value;
    const dateStr     = fieldDate?.value;

    updateWeekNavLabel(dateStr ?? '');

    if (!memberName || !dateStr) {
        // Somebody who cannot pick a member has their own — unless they left the roster while signed in and
        // admin-app.js cleared the selects, where "Select a date above" would be untrue with a date showing.
        const why = _canPickMember ? 'Select a staff member and date above to load the week.'
            : !memberName ? NOT_ON_ROSTER_LINE : 'Select a date above to load the week.';
        if (weekGrid) weekGrid.innerHTML = `<div class="week-empty">${why}</div>`;
        if (bulkBar)  { bulkBar.style.display = 'none'; bulkBar.inert = false; }
        updateSaveBtn();
        return;
    }

    // AN UNREAD MEMBER IS NOT A MEMBER WITH NO CHANGES (the header). Saving is refused here anyway;
    // this stops the week being MISREAD. Cleared by the re-render `loadOverrides` runs on arrival.
    if (!hasOverrideAuthorityFor(memberName)) {
        // WAITING AND STUCK ARE DIFFERENT STATES. The retry is here as well as in Saved Changes,
        // because this is the card the admin is looking at.
        if (weekGrid) {
            if (loadFailedFor(memberName)) {
                weekGrid.innerHTML = '<div class="week-empty" role="alert">' + (globalThis.navigator?.onLine === false
                    ? 'You’re offline — this member’s saved changes can’t be checked until you reconnect.'
                    : 'Couldn’t load this member’s saved changes.')
                    + `<br>${retryButtonHtml('id="retryWeekLink"')}</div>`;
                const r = document.getElementById('retryWeekLink');
                const again = () => { loadOverrides({ everyone: false, member: memberName }); };   // this member: a capped re-read never covers them
                r?.addEventListener('click', again);   // a <button>: Enter and Space click it
            } else {
                weekGrid.innerHTML = '<div class="week-empty" role="status">Loading this member’s saved changes…</div>';
            }
        }
        // THE MANY-DAYS PANEL KEEPS ITS PLACE WHILE THE WEEK LOADS: hidden while loading and shown on arrival, it
        // would push the week and everything under it down by its own height (~320px on a phone) as the admin
        // reaches for it — a large layout shift. So while this
        // member is being read it is there but INERT: on screen, unreachable by tap, Tab or a screen reader, as a
        // panel that cannot act yet. A load that FAILED hides it: there is no week to act on.
        if (bulkBar) {
            const waiting = !loadFailedFor(memberName);
            bulkBar.style.display = waiting ? 'block' : 'none';
            bulkBar.inert = waiting;
        }
        updateSaveBtn();
        return;
    }

    if (weekGrid) weekGrid.innerHTML = '';

    // A name the roster no longer has (unreachable from the select as filled today): said, as the branch above
    // says it, never an empty card with no words.
    if (!teamMembers.find(m => m.name === memberName)) {
        if (weekGrid) weekGrid.innerHTML = `<div class="week-empty">${_canPickMember
            ? 'This staff member isn’t on the roster any more — choose another above.' : NOT_ON_ROSTER_LINE}</div>`;
        if (bulkBar) { bulkBar.style.display = 'none'; bulkBar.inert = false; }
        updateSaveBtn();
        return;
    }

    const panel = document.createElement('div');
    panel.className = 'week-panel';
    buildWeekGridInto(panel, dateStr);
    if (weekGrid) weekGrid.appendChild(panel);
    if (bulkBar)  { bulkBar.style.display = 'block'; bulkBar.inert = false; }
    resetBulkPills();
    updateSaveBtn();
}

// A save awaiting the server, set around the commit: Save and both sticky-bar buttons stay disabled,
// or a keystroke re-arms Save and a "discarded" save lands anyway.
let _saveInFlight = false;
/** Is the week itself held still for its own save? @type {boolean} */
let _weekHeld = false;
/** What the week's save in flight sends, for a draft kept mid-save. @type {null|import('./admin-week-row-state.js').SendingDay[]} */ let _sending = null;
/**
 * @param {boolean} on
 * @param {{ grid?: boolean, sending?: null|import('./admin-week-row-state.js').SendingDay[] }} [opts] `grid`: the write is this WEEK's own save, which resets and redraws
 *   every row when it lands, so a change made in the wait would be thrown away: the grid and bulk bar are
 *   `inert` until it settles. A range booking leaves them live (it never redraws over staged rows).
 *   `sending`: what it sends (`sendingEntries`), held until it settles, for `sendingDays`.
 */
export function setSaveInFlight(on, { grid = false, sending = null } = {}) {
    _saveInFlight = !!on;
    _weekHeld = _saveInFlight && grid;
    _sending = _saveInFlight ? sending : null;
    for (const id of ['weekGrid', 'bulkBar']) { const el = document.getElementById(id); if (el) el.inert = _weekHeld; }
    updateSaveBtn();
}
/** Is any override write on this page still sending? One lock for the grid AND the range cards. @returns {boolean} */
export function isSaveInFlight() { return _saveInFlight; }
/** What the week's save in flight is sending, or null between saves: kept with a draft taken mid-save (unsaved-draft.js rule 6). @returns {null|import('./admin-week-row-state.js').SendingDay[]} */
export function sendingDays() { return _sending; }

/** The staged bar — the save state as a fixed bottom affordance, so nobody scrolls back up to save. @param {number} total @param {string} words */
function syncStagedBar(total, words) {
    const stagedBar   = document.getElementById('stagedBar');
    const stagedCount = document.getElementById('stagedCount');
    if (!stagedBar) return;
    // THE BAR GOING DOES NOT TAKE THE KEYBOARD WITH IT: focus goes to the receipt, else the week's date button.
    const leaving = total === 0 && !stagedBar.hidden && !!stagedBar.contains?.(globalThis.document?.activeElement ?? null);
    stagedBar.hidden = total === 0;
    if (leaving) {
        const receipt = document.getElementById('formFeedback');
        (receipt?.textContent?.trim() ? receipt : document.getElementById('weekNavLabel'))?.focus({ preventScroll: true });
    }
    if (stagedCount) stagedCount.textContent = words;
}

/** The change preview — what you are about to do, and what each day becomes (admin-day-change.js); a live region, asked on every
 *  keystroke: rewritten (re-announced) only on a change. @param {ReturnType<typeof gridPreviewHtml>|null} preview @returns {boolean} is it shown? */
function syncPreview(preview) {
    const gridPreview = document.getElementById('gridPreview');
    if (!gridPreview) return false;
    gridPreview.hidden = !preview;
    if (!preview) { gridPreview.textContent = ''; delete gridPreview.dataset.sig; }
    else if (gridPreview.dataset.sig !== preview.sig) { gridPreview.innerHTML = preview.html; gridPreview.dataset.sig = preview.sig; }
    return !!preview;
}

/** Everything that says what is staged: Save, both sticky bars' buttons, the staged bar, the preview and Save's hint. */
export function updateSaveBtn() {
    const weekGrid = document.getElementById('weekGrid');
    const saveBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('saveBtn'));
    if (!weekGrid || !saveBtn) return;
    const rows       = /** @type {HTMLElement[]} */ ([...weekGrid.querySelectorAll('.day-row')]);
    rows.forEach(_syncOverwriteBadge); updateBulkSelCount(); // every overwrite badge, and the bulk bar, in step with the rows
    const saveCount  = rows.filter(r => r.dataset.type && !r.classList.contains('prefilled-existing')).length;
    const delCount   = rows.filter(r => !r.dataset.type && r.dataset.existingId).length;
    const total = saveCount + delCount;
    saveBtn.disabled = total === 0 || _saveInFlight;
    // The unsaved banner's "Discard and continue" too: a landing save would reset the NEW view's rows.
    for (const id of ['stagedSaveBtn', 'stagedDiscardBtn', 'unsavedDiscardBtn']) { const b = /** @type {HTMLButtonElement|null} */ (document.getElementById(id)); if (b) b.disabled = _saveInFlight; }

    // The save's own plan, asked ONCE for the bar and the preview, so the two count from one answer.
    const memberName = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value ?? '';
    const planned = total > 0 && memberName ? previewChanges(rows, memberName, weekGrid, buildMemberDateMap(memberName)) : null;
    const { changes, leftAlone, waiting = [] } = planned ?? { changes: new Map(), leftAlone: [] };
    const counts = { saveCount, delCount, leftAlone: leftAlone.length, waiting: waiting.length };
    syncStagedBar(total, stagedCountWords(counts));
    // The plan runs for every save, so the count says what it writes; the day lines only for a few days.
    const lines = saveCount <= 4 || counts.leftAlone + counts.waiting === saveCount ? changes : new Map();
    const previewShown = syncPreview(planned && gridPreviewHtml({ ...counts, memberName, changes: lines }));

    // Blank only while the preview carries the summary: never an enabled Save with no explanation.
    // While the week is held for its own save, a tap on it does nothing, and this says why.
    const hint = document.getElementById('saveBtnHint');
    if (hint) hint.textContent = _weekHeld ? 'You can change this week again once the save has finished.'
        : previewShown ? '' : 'Select a type on at least one day, then save your changes';
}
