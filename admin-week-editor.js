// @ts-check
/**
 * admin-week-editor.js — the seven-day grid, its pills, and everything staged but not yet saved: deciding what a week
 * SHOULD say, up to `executeSave`. The bulk bar is admin-bulk-bar.js; the preview's words, admin-day-change.js.
 *
 * ── STAGED IS NOT SAVED, AND THE DIFFERENCE IS LOAD-BEARING ──
 * `_hasStagedEdits` (with the bulk bar's ticks and type, `bulkWorkOnScreen`) keeps a background refresh off an admin
 * mid-edit. It counts BOTH directions: a row given a type that is not an unchanged prefill, and a prefilled row with
 * its type taken away (a staged REMOVAL). Counting only the first lets a refresh discard removals.
 *
 * ── AN UNREAD MEMBER IS NOT A MEMBER WITH NO CHANGES ──
 * The load is per member, so the grid can be asked to draw somebody never fetched: seven base-roster days would look
 * like a clear week. It draws a loading state, and a distinct FAILED one, as "Loading…" over a stopped load is also
 * false.
 *
 * Permissions, feedback and the dirty-state marker arrive through `initWeekEditor`, or there is a cycle.
 */

import { teamMembers, getBaseShift, getShiftBadge, DAY_NAMES, MONTH_ABB, isWorkedShift } from './roster-data.js';
import { getSpecialDayBadges } from './special-days.js';
import { escapeHtml } from './html-utils.js';
import { restDayLeaveDates } from './al-swapped-days.js';
import { USE_A_LEAVE_DAY, restDayWarning } from './admin-week-collect.js';
import { isRestShift, isBeforeMemberStart, OTHER_FLAVOURS, isChristmasOrBoxingDay, christmasDayName, contractEvidence, isContractedWorkOverride } from './override-utils.js';
import { formatDisplay, retryButtonHtml } from './admin-period-dates.js';
import { formatDayMonth, formatISO, isSunday, parseISODate, londonNow } from './date-format.js';
import { isChristmasLeaveDay, resolveDayShift, boxingDayWorkedLine } from './christmas-leave.js';
import { TYPES, PILL_TYPES, typePillHtml } from './admin-shift-types.js';
import { weekStepAllowed, weekSunday, LIMIT_WORDS } from './admin-shift-rules.js';
import { restrictDayPills } from './admin-day-pills.js';
import { hasOverrideAuthorityFor, loadFailedFor, loadOverrides, getAllOverrides, withManualDuplicates } from './admin-override-store.js';
// Appearance rules, in admin-week-row-state.js.
import { _syncOtherRdwWarn, _syncOtherSpareMode, _activateRow, _syncOverwriteBadge, _deactivateRow, isStagedRow, prefillRow, rosteredWords, askRow, warnRestDay } from './admin-week-row-state.js';
import { initBulkBar, updateBulkSelCount, resetBulkPills } from './admin-bulk-bar.js';
import { initTimeInputs } from './admin-time-inputs.js';
import { previewChanges, stagedWords, nowShows } from './admin-day-change.js';
import { scrollMotion, redrawInPlace } from './card-collapse.js';
import { STILL_SAVING_LINE } from './slow-save.js';
import { noteOpened } from './overlay-tap.js';

/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {Parameters<typeof prefillRow>[1]} OverrideRow  a saved change, as the store keeps it */

/** What a member still signed in after leaving the roster is told, once, in place of their week. */
const NOT_ON_ROSTER_LINE = 'Your account is no longer on the roster — please contact the admin.';

let _canPickMember = false;   // admin or manager
/** May the reader save past a broken rule? @type {() => boolean} */ let _mayOverride = () => false;
/** Whose day it is, to the reader: their colleague's, or their own. */ const whose = () => (_canPickMember ? 'their' : 'your');
/** @type {() => void} */              let _markChanged  = () => {};
/** @type {() => void} */              let _clearRefusal = () => {};
/** The days that held up a save when it was last worked out. @type {string[]} */ let _holds = [];
/** …and whether a day was red then. */ let _red = false;
/** @type {(sending: import('./admin-discard-question.js').Sending) => void} */ let _onSending = () => {};
/** @type {(m: string) => Map<string, any>} */ let buildMemberDateMap = () => new Map();

/** Delegated listeners are attached once per page life. */ let _wired = false;


/**
 * @param {object} deps
 * @param {boolean} deps.canPickMember  admin or manager
 * @param {() => void} deps.markChanged
 * @param {() => void} [deps.clearRefusal] take down the line that said why a save was refused
 * @param {(sending: import('./admin-discard-question.js').Sending) => void} [deps.onSending] a save has gone out or come back
 * @param {(m: string) => Map<string, any>} deps.memberDateMap
 * @param {() => boolean} [deps.mayOverride] is the reader the one who may save past a broken rule, asked live
 * @returns {void}
 */
export function initWeekEditor(deps) {
    _canPickMember    = deps.canPickMember;
    _markChanged      = deps.markChanged;
    _clearRefusal     = deps.clearRefusal ?? (() => {});
    _onSending        = deps.onSending ?? (() => {});
    buildMemberDateMap = deps.memberDateMap;
    _mayOverride      = deps.mayOverride ?? (() => false);
    // DEPS EVERY TIME; WIRING ONCE: `initOverrides` can run twice (the in-place login), and a second attach
    // double-fires every click, so one tap both arms AND runs Delete.
    if (_wired) return;
    _wired = true;
    // The bar reads the live deps above through these.
    initBulkBar({ memberDateMap: m => buildMemberDateMap(m), markChanged: () => _markChanged(), recount: updateSaveBtn, whose });
    initTimeInputs();
}

/** True when the grid holds STAGED work, in BOTH directions (header). It stops a re-render over edits and feeds the
 *  unsaved-changes guard. The row test is `isStagedRow`, as a kept draft's is. */
export function _hasStagedEdits() {
    const weekGrid = document.getElementById('weekGrid');
    if (!weekGrid) return false;
    return [...weekGrid.querySelectorAll('.day-row')].some(r => isStagedRow(/** @type {HTMLElement} */ (r)));
}

/**
 * Bring what a type asks for into view once its pill is picked: the time boxes, or Other's choices, open BELOW the
 * pills, so low on the screen they open under the Unsaved bar with nothing to say they are there. `nearest` moves the
 * page no further than it must, and the root's scroll padding (admin-staged.css → `#stagedBar`) clears the bar. Two frames
 * late: the pick may raise the bar and open the row, and both are laid out by then.
 * Instant under reduced motion. Only on the pill's own click: bulk apply and a restored draft never move the page.
 * @param {HTMLElement} row
 */
function revealPicked(row) {
    if (typeof requestAnimationFrame !== 'function') return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
        const opts = /** @type {HTMLElement|null} */ (row.querySelector('.other-opts'));
        const part = opts && !opts.hidden ? opts : row;
        if (part.isConnected) part.scrollIntoView?.({ block: 'nearest', behavior: scrollMotion() });
    }));
}

/**
 * Open the day a link asked for, and bring it to the middle of the screen, the week's other days round it.
 * @param {HTMLElement} row
 */
export function openAskedDay(row) {
    askRow(row);
    updateSaveBtn();
    requestAnimationFrame(() => requestAnimationFrame(() => row.scrollIntoView({ block: 'center', behavior: scrollMotion() })));
}

/** The Sunday of dateStr's week, by `weekSunday`, the grid's ONE week start; null for anything that is not a real day.
 *  @param {string} dateStr @returns {Date|null} */
function getSundayOfWeek(dateStr) {
    const iso = weekSunday(dateStr);
    return iso ? parseISODate(iso) : null;
}

/**
 * The week navigator's words: "19–25 Jul 2026", "30 Aug–5 Sep 2026", "27 Dec 2026–2 Jan".
 *
 * DELIBERATELY SHORT, the one surface date-format.js → `formatDayMonthYear` names as unable to fit the full month
 * (owner decision): the full form ellipsises almost every week at 320px and many at 375px. This fits every week at
 * 375px, and at 320px takes a second line rather than an ellipsis (owner decision; admin.css `.week-nav-label`;
 * `e2e/responsive.spec.js`). The en-dash is tight: a few more pixels cut the 📅 at 375px.
 *
 * EVERY WEEK NAMES ITS YEAR (owner decision). Across New Year it is the year it STARTS in, as "…2 Jan 2027" would put
 * 27 December in 2027.
 * @param {Date} sunday @param {Date} saturday
 */
export function shortWeekLabel(sunday, saturday) {
    // THE RANGE STAYS WHOLE (owner decision): no-break spaces and word joiners, so a second line takes the YEAR,
    // never half a date; across New Year the break is after the dash.
    const whole = (/** @type {string} */ s) => s.replace(/ /g, '\u00a0');
    const to = '\u2060–\u2060';
    const year = ` ${saturday.getFullYear()}`;
    if (sunday.getMonth() === saturday.getMonth()) return `${sunday.getDate()}${to}${whole(formatDayMonth(saturday))}${year}`;
    return sunday.getFullYear() !== saturday.getFullYear()
        ? `${whole(`${formatDayMonth(sunday)} ${sunday.getFullYear()}`)}–${whole(formatDayMonth(saturday))}`
        : `${whole(formatDayMonth(sunday))}${to}${whole(formatDayMonth(saturday))}${year}`;
}

/** The week nav label, highlighted when it is this week. @param {string} dateStr  YYYY-MM-DD */
export function updateWeekNavLabel(dateStr) {
    if (!dateStr) return;
    const sunday   = getSundayOfWeek(dateStr);
    if (!sunday) return;
    const saturday = new Date(sunday);
    saturday.setDate(sunday.getDate() + 6);
    const label = document.getElementById('weekNavLabel');
    if (label) {
        const was = label.textContent?.trim(), now = label.textContent = shortWeekLabel(sunday, saturday), say = document.getElementById('weekSay');
        if (say && was && was !== now) say.textContent = `Week of ${now}`;   // the arrows keep the focus: nothing else says it
        // The NAME leads with the week it shows (WCAG 2.5.3), written beside the text so the two cannot differ.
        label.setAttribute('aria-label', `${label.textContent} — pick a date to jump to the week it falls in`);
        const todaySun = londonNow();
        todaySun.setDate(todaySun.getDate() - todaySun.getDay());
        label.classList.toggle('is-current-week', sunday.toDateString() === todaySun.toDateString());
    }
    // No arrow into a week outside the configured years.
    for (const [id, n] of /** @type {Array<[string, number]>} */ ([['prevWeekBtn', -7], ['nextWeekBtn', 7]])) { const b = /** @type {HTMLButtonElement|null} */ (document.getElementById(id)); if (b) b.disabled = !weekStepAllowed(dateStr, n); }
}

/** What one day's row is drawn from. @param {TeamMember} member @param {Date} date @param {OverrideRow|undefined} existing the record that wins the day */
function gridDay(member, date, existing) {
    const dateISO = formatISO(date), baseShift = getBaseShift(member, date), sunday = isSunday(dateISO), xmasDue = isChristmasLeaveDay(member, date);
    // CHRISTMAS LEAVE: the Base roster column shows AL, as the Calendar does, by the SAME resolver, never the REST
    // `getBaseShift` makes it (owner decision). Only the badge changes: every rule below reads `baseShift` (work
    // there is RDW).
    const drawn = (/** @type {OverrideRow|null} */ ov) => resolveDayShift(ov, baseShift, sunday, true, isChristmasOrBoxingDay(dateISO)).shift;
    return { member, date, dateISO, existing, baseShift, sunday, baseIsRest: isRestShift(baseShift), xmasDue, xmasDay: christmasDayName(dateISO),
        xmasShows: xmasDue ? drawn(existing ?? null) : '', baseShown: xmasDue ? drawn(null) : baseShift };
}
/** @typedef {ReturnType<typeof gridDay>} GridDay */

/** What a row says about 25 or 26 December: an old entry the Calendar hides, leave that is never counted, or a worked
 *  Boxing Day's day in lieu. @param {GridDay} day */
function christmasNote({ date, existing, xmasDue, xmasDay, xmasShows }) {
    // The Calendar does not draw a Spare or Other day saved here (`isOverrideDisplaySuppressed`), so the row says so,
    // and how to remove it: its pill is on for that one act.
    const hiddenKind = !xmasDay ? '' : existing?.type === 'spare_shift' ? 'Spare' : existing?.type === 'other' ? 'Other day' : '';
    if (hiddenKind) return `${xmasDay}: an old ${hiddenKind} entry is saved here but doesn’t show on the Calendar — select Other to remove it`;
    if (!xmasDue) return '';
    if (xmasShows === 'AL') return `${xmasDay}: due at work, so on annual leave that is never counted — nothing to record`;
    return date.getDate() === 26 && isWorkedShift(xmasShows) ? boxingDayWorkedLine(date.getFullYear()) : '';
}

/** LEAVE SAVED OVER A REST DAY THE PATTERN DOES NOT HAVE (owner decision): the Base roster column shows the PATTERN,
 *  so it would read as leave on that shift, contradicting the leave sheet's "costs nothing". Decided on the record's
 *  own evidence (`contractEvidence`), as `consumesEntitlement` does. The pattern day is named by `rosteredWords`,
 *  never "Spare day" for every non-time day. @param {GridDay} day */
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
        // before the start date, and an Other day or Spare turn on 25 or 26 December (owner decision).
        isBeforeMemberStart(member, date)
            ? note('start-note', `Before ${whose()} start date (${formatDisplay(formatISO(/** @type {Date} */ (member.startDate)))}) — the Calendar doesn’t show changes here, so none can be recorded`)
            : note('christmas-note', xmasDay && !sunday ? `${xmasDay} can’t be an Other day — training, meetings and the rest — or a Spare turn` : ''),
    ].join('\n                ');
}

/** The Other pill's own choices, hidden until it is picked. @param {GridDay} day @param {string} their */
function otherChoicesHtml({ baseShift, baseIsRest, xmasDue, xmasDay }, their) {
    return `
                <span class="other-flavour-group" role="group" aria-label="Type of day">
                    ${Object.entries(OTHER_FLAVOURS).map(([k, f]) =>
                        `<button type="button" class="other-flavour-btn" data-flavour="${k}" aria-pressed="false">${f.full}</button>`
                    ).join('\n                    ')}
                    <button type="button" class="other-flavour-btn other-flavour-spare" data-flavour="SPARE" aria-pressed="false"><span aria-hidden="true">📋</span> Spare</button>
                </span>
                <label class="other-rdw-label"><input type="checkbox" autocomplete="off" class="other-rdw-cb"${baseIsRest ? ' checked disabled' : ''}> Pay as Rest Day Working (RDW)</label>
                ${baseIsRest ? `<span class="other-rdw-auto">Always ticked here: ${xmasDue ? `the station is closed on ${xmasDay}` : `it’s a rest day on ${their} base roster`}, so this day is paid as Rest Day Working</span>` : ''}
                <span class="other-rdw-warn" hidden>Originally rostered ${escapeHtml(rosteredWords(baseShift))} this day — RDW pays it as Rest Day Working instead</span>
                <span class="other-opts-hint">Pick a type above. The times are optional: leave them blank to pay the rostered shift, or eight hours on a rest day.</span>`;
}

/** A row's markup. @param {GridDay} day @param {boolean} isToday @param {string} badgeHTML the day's markers */
function rowHtml(day, isToday, badgeHTML) {
    const { date, dateISO, existing, baseShown, baseIsRest, xmasDue, xmasDay } = day;
    // A member booking for themselves reads "your", a manager "their".
    const their = whose(), they = _canPickMember ? 'they' : 'you';
    const name = DAY_NAMES[date.getDay()], number = date.getDate(), month = MONTH_ABB[date.getMonth()];
    // Links the time inputs to their error message (aria-describedby).
    const timeErrId = `timeErr-${dateISO}`;
    const timeBox = (/** @type {string} */ cls, /** @type {string} */ label) => `<input type="text" autocomplete="off" class="time-input ${cls}" inputmode="numeric" placeholder="HH:MM" maxlength="5" tabindex="-1" aria-label="${label} time (HH:MM)" aria-describedby="${timeErrId}">`;
    // Today is a navy pill round its number, as on the Calendar (admin.css, `.sp-today-num`), and the word for a screen reader. The badge is
    // drawn empty: `prefillRow` writes its words before the row is painted.
    // The rest-day warning (`col-al-swap`) is never pre-pressed, and Save refuses the week until it is accepted (owner).
    return `
            <div class="col-check">
                <input type="checkbox" autocomplete="off" class="day-cb" id="day-cb-${dateISO}" aria-label="${name} ${number} ${month}">
            </div>
            <label class="col-day" for="day-cb-${dateISO}">
                <span class="day-name">${name}</span>
                <span class="day-date">${isToday ? `<span class="sp-today-num">${number}</span>` : number} ${month}${isToday ? '<span class="visually-hidden">Today</span>' : ''}${badgeHTML}${existing ? ' <span class="overwrite-badge"></span>' : ''}</span>
            </label>
            <div class="col-base">${getShiftBadge(baseShown, { showTime: true })}</div>
            <div class="col-pills">
                ${PILL_TYPES.map(t => typePillHtml(t)).join('\n                ')}
                ${day.sunday ? '' : '<span class="pill-key" aria-hidden="true"><span class="keep-whole">AL is Annual Leave ·</span> <span class="keep-whole">RDW is Rest Day Working</span></span>'}
                ${existing ? `<span class="undo-key">To undo this change, select ${TYPES[existing.type === 'spare_shift' ? 'other' : existing.type]?.pill ?? 'its type'} again, then save</span>` : ''}
                ${rowNotesHtml(day)}
            </div>
            <div class="col-time">
                ${timeBox('day-start', 'Start')}
                <span class="time-sep">–</span>
                ${timeBox('day-end', 'End')}
                <span class="time-note">No time needed</span>
                <span class="time-hint">24-hour clock · up to ${LIMIT_WORDS.shift}</span>
                <span class="time-error-msg" id="${timeErrId}" role="alert">That isn’t a time — use 00:00 to 23:59, e.g. 07:00</span>
            </div>
            <div class="col-rd-hint" hidden>${xmasDue ? `The station is closed on ${xmasDay} — use <strong>RDW</strong> if this day was worked`
                : `On ${their} roster this is a rest day — if ${they} worked it, choose <strong>RDW</strong> (Rest Day Working)`}</div>
            <div class="col-al-swap" role="group" aria-label="Leave on a rest day" hidden>
                <span class="al-swap-q">${restDayWarning(existing?.type === 'correction' && !baseIsRest, their)}</span>
                <span class="al-swap-opts"><button type="button" class="al-swap-btn" data-swap="yes" aria-pressed="false">${USE_A_LEAVE_DAY}</button></span>
            </div>
            <div class="other-opts" hidden>${otherChoicesHtml(day, their)}
            </div>`;
}

/** Wires a row's pills, tick, time boxes, rest-day warning and Other choices.
 *  @param {HTMLElement} row @param {GridDay} day */
function wireRow(row, { existing, baseShift }) {
    const checkbox = /** @type {HTMLInputElement|null} */ (row.querySelector('.day-cb'));
    const pills    = /** @type {NodeListOf<HTMLButtonElement>} */ (row.querySelectorAll('.type-pill-btn'));
    const [startEl, endEl] = ['.day-start', '.day-end'].map(q => /** @type {HTMLInputElement} */ (row.querySelector(q)));
    /** The row is no longer an untouched prefill; `also`, what follows the edit. @param {() => void} [also] */
    const edited = (also) => { row.classList.remove('prefilled-existing'); row.classList.remove('row-error'); also?.(); _markChanged(); updateSaveBtn(); };

    /** @param {HTMLButtonElement} pill @param {string} type */
    const pick = (pill, type) => {
        // The rest-day hint and warning follow the row from _activateRow / _deactivateRow, on every path.
        if (pill.classList.contains('active')) {
            _deactivateRow(row, checkbox, pills, startEl, endEl);
            // Focus goes to the day's own tick: the row has closed over its pills, and a hidden one takes no focus.
            checkbox?.focus();
            return;
        }
        _activateRow(row, checkbox, pills, startEl, endEl, type);
        if (TYPES[type]?.fixed) return;
        // Shift and RDW pre-fill the base shift's times, unless something is already entered.
        if ((type === 'shift' || type === 'rdw') && !startEl.value && !endEl.value && baseShift.includes('-')) {
            [startEl.value, endEl.value] = baseShift.split('-');
            row.dataset.timesFromBase = '1';
        }
        // Other: no focus on the time input, whose keyboard covers the flavour controls. Times nobody typed do not follow
        // onto it: a Meeting would be saved at the shift's hours (OTHER_DAYS.md: no time shows unless one is entered).
        if (TYPES[type]?.timesOptional) {
            if (row.dataset.timesFromBase) { startEl.value = endEl.value = ''; delete row.dataset.timesFromBase; }
            return;
        }
        startEl.focus();
        // SELECTED, as Tab leaves a box: the pre-filled time is the usual hours, and a full box takes no digit, so typing the
        // new ones did nothing at all.
        startEl.select();
    };
    // A DOUBLE TAP IS ONE GESTURE (overlay-tap.js, which hears the pills itself): the second half took the day's tick off again.
    row.addEventListener('click', e => { if (/** @type {Element} */ (e.target).closest('input[type="checkbox"]')) noteOpened(); });
    pills.forEach(pill => pill.addEventListener('click', () => {
        const type = pill.dataset.type ?? '', turnsOn = !pill.classList.contains('active');
        edited(() => pick(pill, type));
        if (turnsOn) revealPicked(row);
    }));

    checkbox?.addEventListener('change', () => {
        // Ticking stages nothing: the collector keys off dataset.type.
        if (checkbox.checked) { if (!row.dataset.type) row.classList.add('selected'); }
        else {
            // UNTICKING NEVER DELETES A SAVED CHANGE (owner decision): a saved day goes back to its record; any other
            // is cleared. Removal is its type selected again, or ✕ in Saved Changes.
            const hadStaged = isStagedRow(row);
            row.classList.remove('row-error');   // let go of, it is refused no longer
            if (existing) prefillRow(row, existing); else _deactivateRow(row, checkbox, pills, startEl, endEl);
            if (hadStaged) _markChanged();
        }
        updateSaveBtn();   // recounts the bulk bar too
    });

    // 'input' as well: the auto-format sets .value per keystroke, so WebKit never fires 'change' on leaving.
    for (const box of [startEl, endEl]) for (const ev of ['input', 'change']) box?.addEventListener(ev, () => { delete row.dataset.timesFromBase; edited(); });

    // The rest-day warning's ONE answer, a toggle: pressed accepts, pressed again takes it back. There is no "no": an
    // unaccepted warning is the week not saved (owner decision).
    row.querySelectorAll('.al-swap-btn').forEach(btn => btn.addEventListener('click', () => {
        const accepted = row.dataset.alSwap !== 'yes';
        if (accepted) row.dataset.alSwap = 'yes'; else delete row.dataset.alSwap;
        btn.setAttribute('aria-pressed', String(accepted));
        row.classList.remove('row-error'); _markChanged(); updateSaveBtn();
    }));

    // Other's sub-controls mark the grid changed like any edit.
    const flavours = row.querySelectorAll('.other-flavour-btn');
    flavours.forEach(btn => btn.addEventListener('click', () => {
        flavours.forEach(b => { b.classList.toggle('active', b === btn); b.setAttribute('aria-pressed', String(b === btn)); });
        edited(() => _syncOtherSpareMode(row));   // Spare hides RDW and times; other flavours restore them
    }));
    row.querySelector('.other-rdw-cb')?.addEventListener('change', () => edited(() => _syncOtherRdwWarn(row)));
}

/**
 * Build the 7-day grid for dateStr's week into container (renderWeekGrid, and the swipe carousel's neighbours), for
 * the member in #fieldMember. Changes no other state.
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
        <div class="hdr-day">Tick a day to change it</div>
        <div class="hdr-base">Base roster</div>`;
    container.appendChild(header);

    const todayISO      = formatISO(londonNow());
    const memberDateMap = buildMemberDateMap(member.name);   // priority-correct: manual beats roster_import
    /** Icon → meaning, for the legend; a Map, so a repeat lists once. @type {Map<string, string>} */
    const weekBadges = new Map();

    for (let i = 0; i < 7; i++) {
        const date = new Date(sunday);
        date.setDate(sunday.getDate() + i);
        const day = gridDay(member, date, memberDateMap.get(formatISO(date)));
        const { dateISO, existing, baseShift } = day, isToday = dateISO === todayISO;
        const badges = getSpecialDayBadges(date);
        // "Pay cut-off" is payroll's word, so the key says what it is, as the Calendar's day panel does.
        badges.forEach(b => weekBadges.set(b.icon, b.title === 'Pay cut-off' ? 'Pay cut-off: the last day the next payday covers' : b.title));

        const row = document.createElement('div');
        row.className = 'day-row' + (existing ? ' has-override' : '') + (isToday ? ' today' : '');
        // LEAVE ON A DAY THE CALENDAR SHOWS AS REST IS WARNED ABOUT (owner decision, `alSwapAsk`): a base rest day
        // with nothing settling it, or a rest day recorded on the day. Accepted, it uses a leave day
        // (al-swapped-days.js). `nowShows`: what the day shows NOW, for the before → after line, from the Calendar's
        // resolver.
        Object.assign(row.dataset, { date: dateISO, baseShift, baseIsRd: day.baseIsRest ? '1' : '', xmasDue: day.xmasDue ? '1' : '',
            alSwapAsk: restDayLeaveDates({ dates: [dateISO], memberObj: member, ovByDate: memberDateMap }).length ? '1' : '',
            nowShows: nowShows(existing, baseShift, dateISO, day.xmasDue), ...(existing ? { existingId: existing.id } : {}) });
        row.innerHTML = rowHtml(day, isToday, badges.map(b => `<span class="day-badge" role="img" aria-label="${b.title}">${b.icon}</span>`).join(''));
        row.setAttribute('role', 'group');   // whose pills these are: “Absent”, “Start” and the rest read alike on all seven days
        container.appendChild(row).setAttribute('aria-label', row.querySelector('.day-cb')?.getAttribute('aria-label') ?? '');
        // What this day cannot take is off at its pills, with the reason: the Sunday rule's layer 1, 25 and 26
        // December, before the start date. Other offers Spare alone on an ordinary Sunday.
        restrictDayPills(row, { dateISO, member, whose: whose() });
        // Marked as an untouched prefill, so Save stays off until it is edited.
        if (existing) prefillRow(row, existing);
        wireRow(row, day);
    }

    // The day markers' meaning, for everybody, not only in an `aria-label`: THIS week's icons only.
    if (weekBadges.size) {
        container.insertAdjacentHTML('beforeend', `<div class="week-badge-legend">${[...weekBadges].map(([icon, title]) =>
            `<span class="wbl-item"><span class="wbl-icon" aria-hidden="true">${icon}</span>${escapeHtml(title)}</span>`).join('')}</div>`);
    }
}

/** Has the week on screen its seven days, or a sentence in their place? */
let _weekDrawn = false;

/** Re-render the week for the selected member and date (or no member, loading, failed), and the bulk bar and Save on
 *  every branch: a bar counting the previous week's rows has a Save that does nothing. */
export function renderWeekGrid() {
    const weekGrid   = document.getElementById('weekGrid');
    const bulkBar    = document.getElementById('bulkBar');
    const memberName = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value ?? '';
    const dateStr    = /** @type {HTMLInputElement|null} */ (document.getElementById('fieldDate'))?.value ?? '';

    updateWeekNavLabel(dateStr);

    const loading = !!memberName && !!dateStr && !hasOverrideAuthorityFor(memberName) && !loadFailedFor(memberName);
    const instead = loading ? `<div class="week-empty" role="status">Loading ${_canPickMember ? 'this person’s' : 'your'} saved changes…</div>`
        : _noWeekHtml(memberName, dateStr);
    _weekDrawn = !instead;
    if (weekGrid) {
        redrawInPlace(weekGrid, () => {
            weekGrid.innerHTML = instead;
            if (!_weekDrawn) return;
            const panel = document.createElement('div');
            panel.className = 'week-panel';
            buildWeekGridInto(panel, dateStr);
            weekGrid.appendChild(panel);
        });
        if (instead) document.getElementById('retryWeekLink')?.addEventListener('click',
            () => { weekGrid.tabIndex = -1; weekGrid.focus({ preventScroll: true }); loadOverrides({ everyone: false, member: memberName }); });   // this member: a capped re-read never covers them
    }
    // THE MANY-DAYS PANEL KEEPS ITS PLACE WHILE THE WEEK LOADS: shown only on arrival, it would push the week down by
    // its own height (~320px on a phone) as the admin reaches for it. So it is there but inert (`_syncInert`). With no
    // week coming it is hidden.
    if (bulkBar) bulkBar.style.display = _weekDrawn || loading ? 'block' : 'none';
    _syncInert();
    resetBulkPills();
    updateSaveBtn();
}

/** Why there is no week to draw, as the card's one sentence, or '' when there is one.
 *  @param {string} memberName @param {string} dateStr @returns {string} */
function _noWeekHtml(memberName, dateStr) {
    // Somebody who cannot pick a member has their own, unless they left the roster while signed in and
    // admin-app.js cleared the selects; "Select a date above" would then be untrue.
    if (!memberName || !dateStr) return `<div class="week-empty">${_canPickMember ? 'Choose a name and a week above to see their days.'
        : !memberName ? NOT_ON_ROSTER_LINE : 'Select a date above to load the week.'}</div>`;
    // AN UNREAD MEMBER IS NOT A MEMBER WITH NO CHANGES (header), and a read that failed is not one still waiting. The
    // retry is here as well as in Saved Changes: this is the card being read. `loadOverrides` re-renders on arrival.
    if (!hasOverrideAuthorityFor(memberName)) return `<div class="week-empty" role="alert">${loadFailedFor(memberName) === 'offline'
        ? `You’re offline — ${_canPickMember ? 'this person’s' : 'your'} saved changes can’t be checked until you reconnect.`
        : `Couldn’t load ${_canPickMember ? 'this person’s' : 'your'} saved changes.`}<br>${retryButtonHtml('id="retryWeekLink"')}</div>`;
    // A name the roster no longer has (unreachable from the select today): said, never an empty card.
    return teamMembers.some(m => m.name === memberName) ? '' : `<div class="week-empty">${_canPickMember
        ? 'This person isn’t on the roster any more. Choose another name above.' : NOT_ON_ROSTER_LINE}</div>`;
}

// A save awaiting the server: Save and both sticky-bar buttons stay disabled, or a keystroke re-arms Save and a
// "discarded" save lands anyway.
let _saveInFlight = false;
/** Is the week itself held still for its own save? @type {boolean} */ let _weekHeld = false;
/** What the week's save in flight sends, for a draft kept mid-save.
 *  @type {null|import('./admin-week-row-state.js').SendingDay[]} */ let _sending = null;
/**
 * @param {boolean} on
 * @param {{ grid?: boolean, sending?: null|import('./admin-week-row-state.js').SendingDay[] }} [opts]
 *   `grid`: the write is this WEEK's own save, which redraws every row when it lands, so a change made in the wait
 *   would be thrown away: the grid and bulk bar are `inert` until it settles. A range booking leaves them live, as it
 *   never redraws over staged rows.
 *   `sending`: what it sends (`sendingEntries`), held until it settles, for `sendingDays`.
 */
export function setSaveInFlight(on, { grid = false, sending = null } = {}) {
    _saveInFlight = !!on;
    _weekHeld = _saveInFlight && grid;
    if (!_outcomeUnknown) _sending = _saveInFlight ? sending : null;
    _syncInert();
    updateSaveBtn();
}
/** The save stopped with its OUTCOME UNKNOWN (signed out mid-save): what it sent may still land, so a draft kept now must
 *  say so, or the next load offers the member their own saved change back as a colleague's. For good: no later save here can start (write-gate.js). */
export function keepSending() { _outcomeUnknown = true; }
let _outcomeUnknown = false;
/** Neither the week nor its many-days panel can be used while the week's own save sends, nor the panel with no week. */
function _syncInert() {
    const weekGrid = document.getElementById('weekGrid'), bulkBar = document.getElementById('bulkBar');
    if (weekGrid) weekGrid.inert = _weekHeld;
    if (bulkBar)  bulkBar.inert  = _weekHeld || !_weekDrawn;
}
/** Is any override write on this page still sending? One lock for the grid, the range cards and `sendAlone`. @returns {boolean} */
export function isSaveInFlight() { return _saveInFlight; }
/**
 * ONE WRITE AT A TIME ON THIS PAGE, for the writes a tap makes at once: a delete, or a leave day moved to another year.
 * Two together are each checked without the other, so a delete could go under the save replacing the same day, and a move
 * and a booking take a year past its allowance unasked. Refused while one is out: `line` is what to show.
 * @template T @param {() => Promise<T>} write @returns {Promise<T>}
 */
export async function sendAlone(write) {
    if (_saveInFlight) throw Object.assign(new Error('another write is out'), { line: STILL_SAVING_LINE });
    setSaveInFlight(true);
    try { return await write(); } finally { setSaveInFlight(false); }
}
/** What the week's save in flight is sending, or null: kept with a draft taken mid-save (unsaved-draft.js rule 6).
 *  @returns {null|import('./admin-week-row-state.js').SendingDay[]} */
export function sendingDays() { return _sending; }

/** The staged bar: the save state at the foot of the screen, so nobody scrolls back up to save.
 *  @param {number} total @param {string} words */
function syncStagedBar(total, words) {
    const stagedBar   = document.getElementById('stagedBar');
    const stagedCount = document.getElementById('stagedCount');
    if (!stagedBar) return;
    // THE BAR GOING DOES NOT TAKE THE KEYBOARD WITH IT: focus goes to the receipt, else the week's date button.
    const leaving = total === 0 && !stagedBar.hidden && !!stagedBar.contains?.(globalThis.document?.activeElement ?? null);
    const rises = stagedBar.hidden && total > 0;
    // A new change takes the foot: the last one's Undo goes, rather than ride up over the bar and the days (admin-undo.js).
    if (rises) document.querySelector?.('#saveToast.has-act')?.classList.remove('visible');
    stagedBar.hidden = total === 0;
    if (leaving) {
        const receipt = document.getElementById('formFeedback');
        (receipt?.textContent?.trim() ? receipt : document.getElementById('weekNavLabel'))?.focus({ preventScroll: true });
    }
    if (stagedCount && stagedCount.textContent !== words) stagedCount.textContent = words;   // a live region
    // MEASURED AS IT RISES, not when the observer (admin-app.js) gets to it: a slow Safari had the bar at 0px when the picked day
    // was brought into view, and left its time boxes 36px under it (28 Dec 2026).
    const height = rises ? stagedBar.getBoundingClientRect?.().height : 0;
    if (height) document.documentElement.style.setProperty('--staged-bar-h', `${height}px`);
}

/** What the line was last given: a browser hands its own HTML back written its own way. @type {WeakMap<HTMLElement, string|undefined>} */ const _said = new WeakMap();
/** The change preview: what you are about to do, and what each day becomes (admin-day-change.js). A live region asked
 *  on every keystroke, so it is rewritten (and re-announced) only on a change.
 *  @param {ReturnType<typeof stagedWords>['preview']} preview @returns {boolean} is it shown? */
function syncPreview(preview) {
    const gridPreview = document.getElementById('gridPreview');
    if (!gridPreview) return false;
    gridPreview.hidden = !preview;
    gridPreview.classList.toggle('needs-you', !!preview?.needsYou);
    if (_said.get(gridPreview) !== preview?.html) { gridPreview.innerHTML = preview?.html ?? ''; _said.set(gridPreview, preview?.html); }
    return !!preview;
}

/** Everything that says what is staged: Save, the sticky bars' buttons, the staged bar, the preview and Save's hint. `recordsOnly`: the saved records changed, not
 *  the rows, so the bulk bar's note stays; a week held for its own save is counted when that ends. @param {{ recordsOnly?: boolean }} [why] */
export function updateSaveBtn({ recordsOnly = false } = {}) {
    const weekGrid = document.getElementById('weekGrid');
    const saveBtn  = /** @type {HTMLButtonElement|null} */ (document.getElementById('saveBtn'));
    if (!weekGrid || !saveBtn || (recordsOnly && _weekHeld)) return;
    const rows       = /** @type {HTMLElement[]} */ ([...weekGrid.querySelectorAll('.day-row')]);
    rows.forEach(_syncOverwriteBadge); if (!recordsOnly) updateBulkSelCount();
    const staged     = rows.filter(isStagedRow), total = staged.length;
    const saveCount  = staged.filter(r => r.dataset.type).length, delCount = total - saveCount;   // a staged row with no type is a removal
    saveBtn.disabled = total === 0 || _saveInFlight;
    // The words are written ONLY WHEN THEY CHANGE: leaving a time box runs this mid-press on Save, and Safari drops a tap whose words were replaced.
    const [barSave, barDiscard] = ['stagedSaveBtn', 'stagedDiscardBtn'].map(id => /** @type {HTMLButtonElement|null} */ (document.getElementById(id))), says = _weekHeld ? 'Saving…' : 'Save changes';
    if (barDiscard) barDiscard.disabled = _saveInFlight;
    if (barSave) { barSave.disabled = _saveInFlight; if (barSave.textContent !== says) barSave.textContent = says; }
    // The discard question holds its Discard too (a landing save would reset the NEW view's rows). Only this WEEK's save leaves nothing staged, and moves on.
    _onSending({ saving: _saveInFlight, week: _weekHeld });

    const memberName = /** @type {HTMLSelectElement|null} */ (document.getElementById('fieldMember'))?.value ?? '';
    const plan = total && memberName ? previewChanges(rows, memberName, weekGrid, buildMemberDateMap(memberName),
        { overrides: getAllOverrides(), withCopies: withManualDuplicates, whose: whose(), mayOverride: _mayOverride() }) : null;
    rows.filter(r => plan?.waiting.includes(r.dataset.date ?? '')).forEach(warnRestDay);
    const holds = plan ? [...plan.stops, ...plan.waiting, ...plan.asks] : [], freed = _holds.filter(d => !holds.includes(d)); _holds = holds;
    rows.filter(r => freed.includes(r.dataset.date ?? '')).forEach(r => r.classList.remove('row-error'));   // never one only the commit refused, over a change this page has not read
    // THE SENTENCE THAT SAID WHY GOES WITH THE LAST RED DAY, however that went: edited, put right in Saved Changes, or drawn afresh by the page's own write.
    const was = _red; _red = rows.some(r => r.classList.contains('row-error'));
    if (was && !_red) _clearRefusal();   // or "Can’t save…" stands beside "You’re about to change 1 day"
    const said = stagedWords({ saveCount, delCount, memberName }, plan);
    for (const id of ['gridPreview', 'stagedBar']) document.getElementById(id)?.setAttribute('aria-live', said.filling ? 'off' : 'polite');
    syncStagedBar(total, said.bar);
    const previewShown = syncPreview(said.preview);

    // Never an enabled Save with no explanation: blank only while the preview carries it. While the week is held, it says why a tap does nothing.
    const hint = document.getElementById('saveBtnHint');
    if (hint) hint.textContent = _weekHeld ? 'You can change this week again once the save has finished.'
        : previewShown || !_weekDrawn ? ''   // no days, nothing to tick
        : `${rows.some(r => r.classList.contains('selected')) ? 'Choose a type for the ticked day' : 'Tick a day and choose its type'}, then save`;
}
