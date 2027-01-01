// @ts-check
/**
 * links-selector-app.js — coordinator for links-selector.html, the Links Selector.
 *
 * Choose a starting week and see the new CEA link month by month as the Calendar shows your roster (Month), as twelve
 * small months (Year), or beside the reader's own roster (With mine). The page never opens by itself on the last
 * two (owner decision: "not as the default view"): only their button or an address asking for one (`?view=year|mine`),
 * and this device never keeps one. The rules are links-selector-core.js, the months links-selector-render.js; this file
 * wires the page.
 *
 * ── WHO IT IS FOR ──
 * The New CEA Link page's audience (owner: "Same as new link page"): auth-policy.js → `PAGE_POLICIES.selector`, read
 * for the page and its drawer pill together.
 *
 * ── THE NEW LINK ALONE ──
 * The vote chose the design (newlink-config.js → CHOSEN, read through `chosenProposal`), so the page shows that one
 * alone (owner decision: "Winner only"), and every sentence says the new link is not on the roster yet. An address
 * naming another proposal opens the new link and says so (links-selector-core.js → `initialChoice`, `ignoredWords`).
 *
 * ── WHAT IT NEVER DOES ──
 * Read or write Firestore for the roster, or draw anybody's leave, absences or changed shifts (owner: "Leave out"). It
 * signs in only so the error reporter and usage count work.
 */

import { SHARED_SCREEN } from './login-core.js';
import { MONTH_NAMES, shiftBadgeParts, teamMembers, isOtherStaff } from './roster-data.js';
import { computeEaster } from './special-days.js';
import { roleCard } from './role-card.js';
import { createLegend } from './calendar-legend.js';
import { initNavPanel } from './nav-panel.js';
import { sessionReady, reconcileExpiredIdentity } from './session.js';
import { signOutAndLeave, onReturnToPage, onNewDay } from './page-session.js';
import { startPage } from './page-start.js';
import { refreshPrintMasthead } from './print-masthead.js';
import { navGatesFor, rolesFor } from './auth-policy.js';
import { createLightbox, openNoticeIfClear, whenHistorySettled, confirmDialog } from './overlay.js';
import { printOrExplain, explainNoPrint } from './print-guard.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { registerServiceWorker } from './sw-register.js';
import { markPageReady, clearLoginStart } from './perf-reporter.js';
import { enhanceSelect } from './select-sheet.js';
import { SELECTOR_CHOICE, SELECTOR_WELCOME_SEEN } from './storage-keys.js';
import { wireSheetDrag } from './sheet-drag.js';
import { liftDayAboveSheet, daySheetKind, sayToday } from './calendar-day-sheet.js';
import { TWO_TAP_MIN_MS } from './two-tap.js';
import { initSwipeHandler, isSwipeCooldown, isSwipeGestureActive, abandonPendingGesture } from './calendar-swipe.js';
import { rovingCellFor } from './calendar-renderer.js';
import { paintEndButton } from './calendar-month-nav.js';
import { initCalendarTooltip, initCalendarKeyboard, initCalendarShortcuts } from './calendar-keyboard.js';
import { initMonthJump } from './calendar-month-jump.js';
import { initMonthHeads } from './calendar-month-head.js';
import { lsGet, lsSet, lsAvailable } from './ls.js';
import { christmasDueLine } from './christmas-leave.js';
import { COVER_WEEK_WORDS, SUNDAY_OVERTIME_WORDS } from './shift-words.js';
import { CARD_TIPS } from './links-selector-tips.js';
import { formatISO, formatDayMonth, formatDayMonthYear, printedNow, londonNow } from './date-format.js';
import { proposalDisplayName } from './newlink-proposals.js';
import { STARTS, linkStarted, chosenProposal, startQualifier, refusalWords, weekToStart, weeksDecided } from './newlink-config.js';
import { buildSelectorMonth, buildSelectorTable, buildSelectorYear } from './links-selector-render.js';
import { FIRST_MONTH, LAST_MONTH, inRange, openingMonth, stepMonth, shiftTypesInMonth, hasBlankDays, initialChoice, choiceQuery, lineOptions, startDate,
    lineOn, ignoredWords, rosterDayOn, mineName, movedOn, isCoverLine, dayOn, shiftTypesInYear, countedDates, MONTH_VIEW, YEAR_VIEW, MINE_VIEW, WEEK_WHY, preferenceAsk } from './links-selector-core.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** New CEA Link, opened on one proposal's weeks (newlink-app.js → WEEKS_PARAM). */
const NEWLINK_WEEKS = './newlink.html?weeks=';

/** The notices' own delay (/new-notice → "Show delay"). */
const WELCOME_DELAY_MS = 1500;

const WINNER = chosenProposal();

/** Asked each time words are written, never kept: the page can be left open across the day the new link starts. */
const startedNow = () => linkStarted(STARTS, formatISO(londonNow()));

/** What the page is and who it is for, on the sign-in card (the one a lost session brings back too), and its first line on
 *  the card a colleague it is not for is shown. Read as each is drawn. */
const ABOUT = {
    get lines() {
        return [`The new CEA link, ${proposalDisplayName(WINNER)}, shown month by month as the Calendar shows your roster.`,
            ...(startedNow() ? ['Choose any week to see its months.', 'The new link has started. Your own shifts are on the Calendar.']
                : weeksDecided() ? ['Choose any week to see its months.', 'Your own roster carries on as it is until the new link starts.']
                    : ['Choose the week you would start on.', 'Not on your roster yet: your own roster carries on as it is until the new link starts.'])];
    },
    footnote: SHARED_SCREEN,
};

/** Coordinator body, invoked by links-selector-boot.js. */
export function init() {
    registerServiceWorker();   // BEFORE the sign-in gate: a signed-out view must still take an update
    reconcileExpiredIdentity().catch(() => {});   // it logs its own failures
    startPage({ page: 'selector', label: 'Links Selector', about: ABOUT, refusalKeepsSession: true,
        run: (member) => start(member, true),
        refuse: (_decision, { member }) => start(/** @type {string} */ (member), false) });
}

/** @param {string} member @param {boolean} admitted */
function start(member, admitted) {
    /** @type {(() => void)|null} */
    let openAbout = null;
    initNavPanel({
        authReady: sessionReady,
        currentPage: 'selector',
        memberName: member,
        ...navGatesFor(member),
        onLogoClick: () => openAbout?.(),
        onSignOut: () => signOutAndLeave({ to: './' }),
    });
    openAbout = initAboutLightbox({ appLabel: 'Marylebone Roster — Links Selector', getUserName: () => member })?.open ?? null;
    wireHeaderLogo();
    // The drawer's Glossary shares the ? panel, so it is set up for a refusal too.
    const tips = initTipsLightbox(CARD_TIPS);
    if (!admitted) {
        showNotForYou(member);
        markPageReady();
        clearLoginStart();
        return;
    }
    runSelector(member, tips);
    markPageReady();
}

/** The app's refusal card, for a signed-in colleague the page is not for. @param {string} member */
function showNotForYou(member) {
    const { title, why, help } = refusalWords({ page: 'The Links Selector', does: 'It shows', otherStaff: rolesFor(member).otherStaff });
    // Whoever is refused here is refused on New CEA Link too, so About's link there goes.
    document.getElementById('selectorNewlinkLink')?.remove();
    const card = roleCard('selectorNotForYou', { icon: '🗓️', title, why, help, about: ABOUT.lines.slice(0, 1) });   // what the page is; the rest is for whoever it is for
    document.querySelector('nav.controls')?.remove();
    document.getElementById('selectorNoteBox')?.remove();
    document.getElementById('calendarLegend')?.remove();
    document.getElementById('selectorPrintHead')?.remove();
    const display = document.getElementById('calendarDisplay');
    display?.replaceChildren(card);
    display?.setAttribute('aria-label', title);   // the landmark holds the card, not a month
    // The card alone, as a refusal page is everywhere.
    const sheet = document.querySelector('.container > .sp-sheet');
    if (sheet) sheet.replaceWith(...[...sheet.children].filter(c => c.id === 'calendarDisplay'));
    document.getElementById('selectorBar')?.remove();
}

/** The width from which the Selector's controls are a row in the page, not the floating bar. */
const SELECTOR_ROW_QUERY = '(min-width: 1024px)';

/**
 * THE SELECTOR'S CONTROLS IN THE PAGE ON A COMPUTER (owner decision). On a phone Start and the three views are a
 * floating bar, where a thumb is. From 1024px, where the bar would cover a week, it is a row in the sheet beside the
 * week picker. The same element moves, so every listener, name and state goes with it, and it moves back if the window
 * narrows.
 * @param {HTMLElement} bar the bar (`#selectorBar`)
 * @param {HTMLElement} controls the pickers' block, `#selectorControls`
 * @param {Window} [win]
 */
function placeSelectorBar(bar, controls, win = window) {
    const wide = win.matchMedia?.(SELECTOR_ROW_QUERY);
    const place = () => {
        const inPage = !!wide?.matches;
        bar.classList.toggle('sp-selbar--inpage', inPage);
        if (inPage) { if (bar.parentElement !== controls) controls.append(bar); }
        else if (bar.parentElement !== win.document.body) win.document.body.append(bar);
    };
    place();
    wide?.addEventListener?.('change', place);
}

/** Show the bar, hidden in the markup until the first month: never behind the sign-in screen, nor on a refusal. */
function showSelectorBar() {
    const bar = document.getElementById('selectorBar'), controls = document.getElementById('selectorControls');
    if (bar && controls) { placeSelectorBar(bar, controls); bar.hidden = false; }
}

/**
 * THE DAY PANEL — the Calendar's, with what a day of the new link has. On a phone a bottom sheet, as the Calendar's
 * (owner decision). Every word is read from the cell (links-selector-render.js writes them).
 * @param {(id: string) => HTMLElement} el
 * @param {() => string} itsPlace what the new link is to this reader, after its name
 * @returns {(cell: HTMLElement) => void} opens the panel for a day cell; a day before the start opens nothing
 */
function wireDayPanel(el, itsPlace) {
    /** @type {HTMLElement|null} */
    let openCell = null;
    const dayLb = createLightbox({
        overlay: el('dayDetailLightbox'), content: el('dayDetailContent'), closeBtn: el('dayDetailClose'),
        onClose() { openCell?.classList.remove('dd-open-day'); openCell = null; },
    });
    wireSheetDrag({ handle: el('dayDetailGrab'), panel: el('dayDetailContent'), close: dayLb.close });
    return function openDayDetail(cell) {
        const d = cell.dataset;
        if (!d.detailDay) return;   // a day before the start opens nothing
        el('dayDetailDate').textContent = (d.detailDay || '').replace(/(\d) /, '$1\u00a0');
        const week = el('dayDetailWeek'); week.textContent = d.detailWeek || ''; week.hidden = !d.detailWeek;
        const who = el('dayDetailWho'); who.textContent = d.detailWho || ''; who.hidden = !d.detailWho;
        el('dayDetailLightbox').setAttribute('aria-label', d.detailWho ? `Day details, ${d.detailWho}` : 'Day details');
        el('dayDetailShiftWords').textContent = d.detailShiftWords || '';
        const time = el('dayDetailShiftTime'); time.textContent = d.detailShiftTime || ''; time.hidden = !d.detailShiftTime;
        const glyph = el('dayDetailShiftGlyph');
        glyph.textContent = d.detailShiftValue ? shiftBadgeParts(d.detailShiftValue).emoji : '';
        glyph.hidden = !glyph.textContent;
        const xmas = el('dayDetailChristmas');
        const xmasDay = d.detailChristmas;
        xmas.textContent = xmasDay ? christmasDueLine(xmasDay) : '';
        xmas.hidden = !xmasDay;
        const cover = el('selectorCoverLine');
        cover.textContent = d.detailCover === 'sunday' ? 'The Sunday of a cover week. Its four shifts fall between Monday and Saturday.'
            : d.detailCover === 'week' ? `A cover week: ${COVER_WEEK_WORDS}`
            : '';
        cover.hidden = !cover.textContent;
        const sunday = el('selectorSundayLine');
        sunday.textContent = d.detailSunday === 'overtime' ? SUNDAY_OVERTIME_WORDS : '';
        sunday.hidden = !sunday.textContent;
        const extras = el('dayDetailExtras');
        /** @type {Array<{ icon: string, label: string }>} */
        let markers;
        try { markers = d.detailMarkers ? JSON.parse(d.detailMarkers) : []; } catch { markers = []; }
        markers = sayToday(el('dayDetailNow'), markers);
        extras.replaceChildren(...markers.map(m => {
            const chip = document.createElement('span');
            chip.className = 'ddm-chip';
            const ic = Object.assign(document.createElement('span'), { className: 'ddm-icon', textContent: m.icon || '' });
            ic.setAttribute('aria-hidden', 'true');
            chip.append(ic, Object.assign(document.createElement('span'), { textContent: m.label || '' }));
            return chip;
        }));
        extras.hidden = !markers.length;
        liftDayAboveSheet(cell, el('dayDetailLightbox'), el('dayDetailContent'));
        el('selectorDayNote').textContent = `The new link${itsPlace()}.`;
        openCell?.classList.remove('dd-open-day');
        openCell = cell;
        cell.classList.add('dd-open-day');
        el('dayDetailContent').dataset.kind = daySheetKind(cell);
        dayLb.open();
    };
}

/**
 * THE PAGE HEAD'S LINE, for the view: which link this is, the day it starts, and the one thing the page could mislead
 * about: it is not on anybody's roster yet, or the reader's own is the pattern without anything recorded. ONE LINE
 * AND A BIT, every one (owner decision: a long top looks "messy", and the calendar comes first); the rest is the ?
 * panel's. "Date not final" while the day is provisional (`startQualifier`).
 * @param {Date} startDay the Sunday the new link starts
 * @param {boolean} started from `startedNow`
 * @param {string} mine from `mineName`
 * @param {number|null} own from `weekToStart`
 * @returns {Record<string, [string, string]>} the view → its bold lead and the rest
 */
function notesFor(startDay, started, mine, own) {
    const name = proposalDisplayName(WINNER);
    const about = started ? `, from ${formatDayMonthYear(startDay)}.` : own ? `, on your roster from ${formatDayMonthYear(startDay)}. You start on week ${own}.` : `, from ${formatDayMonthYear(startDay)}${startQualifier()}. Not on your roster yet.`;
    return {
        [MONTH_VIEW]: [name, about],
        [YEAR_VIEW]: [name, about],
        [MINE_VIEW]: [mine, `, without leave or changed shifts, beside ${name}.`],
    };
}

/**
 * The kinds of day the reader's own roster has in a month, in the key's words ('SPARE', 'AL'), by `rosterDayOn` as the
 * column draws it, so the key never names a day the column does not show.
 * @param {TeamMember|null|undefined} member @param {number} y @param {number} m
 */
function rosterTypesInMonth(member, y, m) {
    const types = new Set();
    // Only the days the table draws: the days before the new link fold into one row, so a spare day there has no cell.
    for (const date of countedDates(y, m)) {
        const { shift } = rosterDayOn(member, date);
        if (shift === 'SPARE' || shift === 'AL') types.add(shift);
    }
    return types;
}

/** The stored choice, or null — never throws on a value another version wrote. @returns {any} */
function storedChoice() {
    try { return JSON.parse(lsGet(SELECTOR_CHOICE) || 'null'); } catch { return null; }
}

/**
 * The page proper, for somebody it admits.
 * @param {string} member the name signed in
 * @param {ReturnType<typeof initTipsLightbox>} tips the ? panel, for the first visit's orientation
 */
function runSelector(member, tips) {
    const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    const lineSel = /** @type {HTMLSelectElement} */ (document.getElementById('selectorLine'));
    const display = el('calendarDisplay');
    const announcer = document.getElementById('ariaAnnouncer');

    // The real arrows in the month on screen, copies beside it (calendar-month-head.js).
    initMonthHeads({ prev: document.getElementById('prevMonth'), next: document.getElementById('nextMonth') });

    // The reader's own roster line, for With mine; without one the button is not offered. A MANAGER'S ROW IS NOT A
    // ROSTER: a `managerOnly` row's pattern fields are placeholders (roster-member-data.js), and would draw a manager
    // the main link's first week as theirs.
    const myRow = teamMembers.find(m => m.name === member && !isOtherStaff(m) && !m.hidden && !m.managerOnly) ?? null;
    const ownWeek = () => weekToStart(myRow);
    const choice = initialChoice(location.search, storedChoice(), WINNER, ownWeek());
    const proposal = WINNER;
    let line = choice.line;
    const ignored = [...choice.ignored];
    if (choice.view === MINE_VIEW && !myRow) ignored.push('view');
    /** @type {string} */
    let view = choice.view === MINE_VIEW && !myRow ? MONTH_VIEW : choice.view;
    // The month the address names, else today's.
    let { year, month } = choice.month ?? openingMonth();

    // Selected as the option is made, so the picker is never told one value and shown another.
    lineSel.replaceChildren(...lineOptions(proposal).map(o => new Option(o.label, o.value, false, o.value === String(line))));
    const paintLine = enhanceSelect(lineSel, { title: 'Which week do you start on?', placeholder: 'Choose a week', searchLabel: 'Search weeks', createLightbox,
        get subtitle() { const own = ownWeek(); return own ? `You start on week ${own}. Any week shows its own months.` : startedNow() || weeksDecided() ? 'Any week shows its own months.' : 'Who starts on which week is decided later, so try a few.'; },   // read as the sheet opens
        // "Week 21 · cover" holds one line; the list and the spoken name keep the whole words.
        face: (label) => ({ shown: label.replace(/ week$/, ''), spoken: label }) });

    const startDay = startDate();
    const note = el('selectorNote');
    const writeNote = () => {
        const NOTES = notesFor(startDay, startedNow(), mineName(myRow), ownWeek());
        const [lead, rest] = NOTES[view] ?? NOTES[MONTH_VIEW] ?? ['', ''];
        note.replaceChildren(Object.assign(document.createElement('strong'), { textContent: lead }), rest);
        // The ask goes once its last day is over: on a page left open too.
        el('selectorWhy').textContent = [WEEK_WHY, preferenceAsk()].filter(Boolean).join(' ');
        const tip = document.querySelector('#selectorTipMine > span');   // About's own line for the view
        if (tip) tip.textContent = `With mine puts ${mineName(myRow).toLowerCase()} beside the new link`;
    };
    // An address that named something this page cannot show says so — never a quiet swap.
    const linkNote = el('selectorLinkNote');
    linkNote.textContent = ignoredWords(ignored, proposalDisplayName(proposal), line);
    linkNote.hidden = !linkNote.textContent;
    el('selectorStartDate').textContent = formatDayMonth(startDay);
    // Named for what it does: it goes to the MONTH the new link starts.
    el('selectorStartBtn').setAttribute('aria-label', `${formatDayMonth(startDay)}: go to the month the new link starts`);

    const openPanel = wireDayPanel(el, () => (startedNow() ? '' : ownWeek() ? `, on your roster from ${formatDayMonthYear(startDay)}` : ', not on your roster yet'));
    let monthJustOpened = false;   // from the Year view: a double tap's second tap lands on the day now under it
    const openDayDetail = (/** @type {HTMLElement} */ cell) => { if (!monthJustOpened) openPanel(cell); };

    // ── the month ──
    /** WHAT THE VIEW SHOWS: the table's caption, the printout's title and the announcement all read it, so they cannot
     *  drift. */
    const caption = () => view === MINE_VIEW ? `${mineName(myRow)} beside ${proposalDisplayName(proposal)}` : proposalDisplayName(proposal);
    const build = (/** @type {number} */ y, /** @type {number} */ m) => {
        if (view === MINE_VIEW && myRow) return buildSelectorTable([
            { name: mineName(myRow), kind: 'mine', now: !movedOn(myRow), dayAt: (d) => rosterDayOn(myRow, d) },
            { name: proposalDisplayName(proposal), kind: 'proposal', chosen: true, dayAt: (d) => dayOn(proposal, line, d), isCover: (n) => isCoverLine(proposal, n) },
        ], line, y, m, { caption: caption(), weeksOf: proposalDisplayName(proposal) });
        if (view === YEAR_VIEW) return buildSelectorYear(proposal, line, y,
            { firstMonth: y === FIRST_MONTH.year ? FIRST_MONTH.month : 0, lastMonth: y === LAST_MONTH.year ? LAST_MONTH.month : 11 });
        return buildSelectorMonth(proposal, proposalDisplayName(proposal), line, y, m, { onDayDetail: openDayDetail, mine: myRow });
    };
    // A step is a month, or in the Year view a year, for every control (`stepMonth`).
    const shift = (/** @type {number} */ delta) => stepMonth({ year, month }, delta, view === YEAR_VIEW);
    const title = () => `${view === YEAR_VIEW ? year : `${MONTH_NAMES[month]} ${year}`} — Links Selector — Marylebone Roster`;
    const prevBtn = /** @type {HTMLButtonElement} */ (el('prevMonth'));
    const nextBtn = /** @type {HTMLButtonElement} */ (el('nextMonth'));
    // THE CALENDAR'S WAY AT THE ENDS (`paintEndButton`): `aria-disabled` and faded, never `disabled`, which would drop
    // the focus to <body>. The press is refused in `step`.
    function updateNav() {
        for (const [btn, delta] of /** @type {Array<[HTMLButtonElement, number]>} */ ([[prevBtn, -1], [nextBtn, 1]])) {
            const to = shift(delta);
            paintEndButton(btn, !inRange(to.year, to.month));
            btn.setAttribute('aria-label', `${delta < 0 ? 'Previous' : 'Next'} ${view === YEAR_VIEW ? 'year' : 'month'}`);
        }
    }
    /** The printed masthead's words (links-selector.html → #selectorPrintChoice). */
    function stampPrint() {
        const what = view === YEAR_VIEW ? `${caption()} (${proposal.ref}), the year ${year}` : `${caption()} (${proposal.ref})`;
        const not = startedNow() ? 'the new link' : ownWeek() ? 'the new link, on your roster from then' : view === MINE_VIEW ? 'the new link is not on your roster yet' : 'the new link, not on your roster yet';
        el('selectorPrintChoice').textContent = `${what} · starting in week ${line}${startedNow() ? '' : `, from ${formatDayMonthYear(startDay)}${startQualifier()}`} · ${not} · ${printedNow()}`;
        refreshPrintMasthead();   // told now, not a frame later
    }
    // THE CALENDAR'S KEY RULE (calendar-legend.js), handed this page's month. No member is drawn, so "member" is an
    // empty one (never Dispatcher, so no Night key) and the month is always 'render'. The two items below are this
    // page's own.
    const legend = createLegend({
        getCurrentMember: () => ({}),
        getShiftTypesInMonth: (_m, y, mo) => view === YEAR_VIEW ? shiftTypesInYear(proposal, line, y)
            : view === MINE_VIEW && myRow ? new Set([...shiftTypesInMonth(proposal, line, y, mo), ...rosterTypesInMonth(myRow, y, mo)])
            : shiftTypesInMonth(proposal, line, y, mo),
        getDisplayYear: () => year,
        getDisplayMonth: () => month,
        computeEaster,
        displayVerdict: () => 'render',
        isTeamViewMode: () => false,
    });
    const blankKey = document.getElementById('selectorLegendBlank');
    const blankWords = blankKey?.querySelector('.legend-text');
    function updateLegend() {
        legend.update();
        // The days before the start: in the Year, asked of the first month it draws, never January by itself.
        const blanks = view === YEAR_VIEW ? hasBlankDays(year, year === FIRST_MONTH.year ? FIRST_MONTH.month : 0) : hasBlankDays(year, month);
        if (blankKey) blankKey.style.display = blanks ? '' : 'none';
        // Only the MONTH draws the reader's own roster in those days.
        if (blankWords) blankWords.textContent = view === MONTH_VIEW && myRow ? 'Your roster, before the new link' : 'Before the new link';
        const todayKey = document.getElementById('selectorLegendToday');
        const now = londonNow();
        // In the Year view today is on whichever small month holds it.
        const todayShown = now.getFullYear() === year && (view === YEAR_VIEW || now.getMonth() === month) && lineOn(1, now) !== null;
        if (todayKey) todayKey.style.display = todayShown ? '' : 'none';
    }
    /**
     * Draw the shown month. @param {{ keepDay?: boolean }} [opts] `keepDay`: a redraw of the SAME month (a return to
     * the app, or the date turning) gives the keyboard back to the same day, a day before the start included
     * (`blankDay`); a press that changes the month gives it to the new grid's entry day.
     */
    function render({ keepDay = false } = {}) {
        // A finger still resting on the old month must not slide its panels in afterwards (calendar-swipe.js).
        abandonPendingGesture();
        writeNote();   // its words follow the date, on a page left open too
        // KEEP THE KEYBOARD ON THE GRID: replacing the month drops a focused day to <body>, where ← → change the month.
        const active = document.activeElement;
        const onCell = active instanceof HTMLElement && active.classList.contains('calendar-day');
        // …and a Year month's name keeps it in the new year.
        const onMonthName = active instanceof HTMLElement && active.classList.contains('yr-open') ? active.dataset.month ?? null : null;
        const day = onCell && keepDay ? /** @type {HTMLElement} */ (active).dataset.detailDay ?? null : null;
        const blankDay = onCell && keepDay ? /** @type {HTMLElement} */ (active).dataset.blankDay ?? null : null;
        const container = build(year, month);
        display.replaceChildren(container);
        if (onCell) {
            const keptBlank = blankDay ? /** @type {HTMLElement|null} */ (container.querySelector(`.selector-blank[data-blank-day="${blankDay}"]`)) : null;
            (keptBlank ?? rovingCellFor(container, day))?.focus({ preventScroll: true });
        }
        if (onMonthName !== null) /** @type {HTMLElement|null} */ (container.querySelector(`.yr-open[data-month="${onMonthName}"]`))?.focus({ preventScroll: true });
        document.title = title();
        writeAddress();
        updateNav();
        updateLegend();
        stampPrint();
    }
    /**
     * THE ONE WRITER OF THE ADDRESS: proposal, week, view and month on screen, so a link copied at any moment opens
     * what is shown. Every draw writes it, and so does a swipe's commit. Replaced, never pushed: a month is not a page
     * to go Back to.
     * WRITTEN ONCE THE HISTORY HAS SETTLED: the month picker's closing `history.back()` lands AFTER its draw, so an
     * address written at once would go onto the picker's own Back entry and be thrown away with it.
     */
    function writeAddress() {
        whenHistorySettled(() => {
            try { history.replaceState(history.state, '', choiceQuery(proposal, line, view, { year, month }) + location.hash); } catch { /* a sandboxed frame */ }
        });
    }
    const monthWords = () => (view === YEAR_VIEW ? `The year ${year}` : `${MONTH_NAMES[month]} ${year}`);
    const announce = () => { if (announcer) announcer.textContent = monthWords(); };
    /** Move the shown month, inside the range; reports whether it moved. @param {number} delta */
    function changeMonth(delta) {
        const to = shift(delta);
        if (!inRange(to.year, to.month)) return false;
        ({ year, month } = to);
        return true;
    }
    /**
     * A press of Prev or Next, or their keys. Refused mid-swipe: a month drawn under a finger would be overtaken by the
     * swipe's commit. At the faded end button a true no-op. @param {number} delta
     */
    function step(delta) {
        if (isSwipeCooldown()) return;
        if (changeMonth(delta)) { render(); announce(); }
    }

    // The link's name is read in a visually-hidden span after the words. A screen reader reads a gap before that span,
    // so it starts with a dash, never a comma or a colon. The visible words stay first in the name (axe's
    // label-content-name-mismatch).
    /** @type {HTMLAnchorElement} */ (el('selectorOnward')).href = `${NEWLINK_WEEKS}${encodeURIComponent(proposal.code)}`;
    el('selectorOnwardFrom').textContent = `— ${proposalDisplayName(proposal)}`;

    // ── the three views: Month | Year | With mine ──
    // The shown one is pressed. With mine only for a reader with a roster line.
    const viewBtns = /** @type {Array<[HTMLElement, string]>} */ ([[el('selectorViewMonth'), MONTH_VIEW], [el('selectorViewYear'), YEAR_VIEW],
        [el('selectorViewMine'), MINE_VIEW]]);
    el('selectorViewMine').hidden = !myRow;
    if (!myRow) document.getElementById('selectorTipMine')?.remove();   // About offers only what is here
    function paintView() {
        for (const [btn, v] of viewBtns) btn.setAttribute('aria-pressed', v === view ? 'true' : 'false');
        document.body.classList.toggle('selector-compare-active', view === MINE_VIEW);
        document.body.classList.toggle('selector-year-active', view === YEAR_VIEW);
    }
    /** This device keeps the week — never the view or the month (the address carries those). */
    const remember = () => lsSet(SELECTOR_CHOICE, JSON.stringify({ line }));
    /**
     * A NEW VIEW of the same choice. A note about the address followed stays: it is still true (`chosen` is for a new
     * week).
     * @param {string} v
     */
    function showView(v) {
        view = v;
        paintView();
        remember();
        render();
    }
    for (const [btn, v] of viewBtns) btn.addEventListener('click', () => {
        if (isSwipeCooldown() || view === v) return;
        showView(v);
        if (announcer) announcer.textContent = view === YEAR_VIEW ? monthWords() : `${caption()}, ${monthWords()}`;
    });

    // A month's name in the Year view opens that month, and the keyboard goes to its entry day.
    display.addEventListener('click', (e) => {
        const open = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.yr-open'));
        if (!open || isSwipeCooldown()) return;
        year = Number(open.dataset.year); month = Number(open.dataset.month);
        monthJustOpened = true;
        setTimeout(() => { monthJustOpened = false; }, TWO_TAP_MIN_MS);
        showView(MONTH_VIEW);
        announce();
        rovingCellFor(display, null)?.focus({ preventScroll: true });
    });

    /** A new week: kept on this device and, by the redraw, in the address. What the address followed named is behind
     *  the reader now. */
    function chosen() {
        remember();
        linkNote.hidden = true;
        render();
    }

    lineSel.addEventListener('change', () => {
        const n = Number(lineSel.value);
        if (!Number.isInteger(n)) return;
        line = n;
        chosen();
    });
    prevBtn.addEventListener('click', () => step(-1));
    nextBtn.addEventListener('click', () => step(1));
    el('selectorStartBtn').addEventListener('click', () => {
        if (isSwipeCooldown()) return;
        year = FIRST_MONTH.year; month = FIRST_MONTH.month;
        render(); announce();
    });
    // THE CALENDAR'S OWN KEYS AND HOVER LINE (calendar-keyboard.js), not a copy, registered in its order. The one
    // LOCKED state here is the lost-session sign-in card (page-session.js), behind which the keys must not move the
    // month.
    initCalendarShortcuts({
        getAccessType: () => (document.getElementById('loginOverlay') ? 'none' : 'named'),
        isTeamViewMode: () => false, isFirstRun: () => false,
        jumpToCurrentWeek: () => {},
        goToToday: () => { ({ year, month } = openingMonth()); render(); announce(); },
        // Through the print guard: in a home-screen app on iPhone or iPad `window.print()` does nothing.
        print: () => printOrExplain({ print: () => { stampPrint(); window.print(); }, explain: () => explainNoPrint(confirmDialog) }),
    });
    initCalendarKeyboard({ openDayDetail });
    // THE CALENDAR'S MONTH PICKER (owner decision), handed this page's month and its two years.
    initMonthJump({
        renderCalendar: render, announceMonthChange: announce,
        getAccessType: () => (document.getElementById('loginOverlay') ? 'none' : 'named'),
        month: {
            get: () => ({ year, month }),
            set: (y, m) => { if (inRange(y, m)) ({ year, month } = { year: y, month: m }); },
            firstYear: FIRST_MONTH.year, lastYear: LAST_MONTH.year, covers: inRange,
        },
    });
    initCalendarTooltip();

    // With `months` given, the swipe works through this page's own months; two Calendar-only deps are never called.
    initSwipeHandler({
        isTeamViewMode: () => false,
        changeMonth,
        renderCalendar: render,
        // A swipe's commit never calls render(), so the key, the printed heading (Safari's AirPrint fires no
        // `beforeprint`) and the address are brought up to date here.
        updateLegend: () => { updateLegend(); stampPrint(); writeAddress(); },
        updateNavButtonState: updateNav,
        openDayDetail: null,
        announceMonthChange: announce,
        months: {
            buildPanel: (delta) => { const to = shift(delta); return build(to.year, to.month); },
            canNavigate: (direction) => { const to = shift(direction === 'prev' ? -1 : 1); return inRange(to.year, to.month); },
            title,
            settled: () => {},
        },
    });

    // Stamped again as the browser prints. The masthead's own `beforeprint` runs FIRST and builds from the last
    // redraw's words, so `stampPrint` refreshes it itself.
    window.addEventListener('beforeprint', stampPrint);
    /** Redraw the shown month once nothing is in the way: NOT under an open panel (its day would be removed, leaving
     *  the keyboard on <body>), and NOT mid-swipe (its panels live in the grid a redraw replaces). Asked again until
     *  then, or a panel open over midnight leaves yesterday ringed as today: ONE wait, however many returns ask for it. */
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let waiting;
    const redrawInPlace = () => {
        clearTimeout(waiting);
        if (document.body.classList.contains('lb-open') || isSwipeGestureActive()) { waiting = setTimeout(redrawInPlace, 1000); return; }
        render({ keepDay: true });
    };
    // An installed app is reopened, not reloaded: today's ring and the Today key move with the date.
    onReturnToPage(0, redrawInPlace);
    onNewDay(redrawInPlace);

    paintLine();
    paintView();
    render();
    showSelectorBar();

    // THE FIRST-VISIT ORIENTATION is the ? panel opened by itself (owner decision), not a dated notice. Flagged as it
    // opens, so leaving without closing it does not reshow it; never stacked on another overlay (`openNoticeIfClear`
    // leaves it, unflagged, for the next visit); not where storage keeps no flag, or it would open every visit.
    // AFTER THE SESSION HAS SETTLED, plus the notices' delay: a colleague asked for a new password (password-force.js)
    // then would otherwise have this panel UNDER that card, closing on its Escape.
    if (tips && !lsGet(SELECTOR_WELCOME_SEEN) && lsAvailable()) {
        sessionReady.catch(() => {}).finally(() => setTimeout(() => {
            if (openNoticeIfClear({ open: () => tips.open('selector') })) lsSet(SELECTOR_WELCOME_SEEN, '1');
        }, WELCOME_DELAY_MS));
    }
}
