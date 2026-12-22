// @ts-check
/**
 * links-selector-app.js — coordinator for links-selector.html, the Links Selector.
 *
 * Choose a starting week and see the new CEA link month by month as the Calendar shows your roster, with its swipe
 * (Month) — or Year (twelve small months, buildSelectorYear) or With mine (the reader's own roster today beside the new
 * link, buildSelectorTable). Neither is ever where the page opens by itself (owner decision: "not as the default
 * view"): only its button or an address asking for it (`?view=year|mine`), and this device never keeps one. The rules
 * are links-selector-core.js, the month links-selector-render.js; this file wires the page: the sign-in gate, the week
 * picker, the views, the month buttons and swipe, and the day panel.
 *
 * ── WHO IT IS FOR ──────────────────────────────────────────────────────────────────────────────
 *
 * The New CEA Link page's audience (owner: "Same as new link page"): auth-policy.js → `PAGE_POLICIES.selector`, read
 * for the page and its drawer pill together.
 *
 * ── THE NEW LINK ALONE ─────────────────────────────────────────────────────────────────────────
 *
 * The vote chose the design (newlink-config.js → CHOSEN, read through `chosenProposal`), so the page shows that one
 * alone (owner decision: "Winner only"): its name where a proposal picker stood before the vote, no Compare all, and
 * every sentence saying the new link is not on the roster yet — the note, the day panel, the printout, About, the ?
 * panel and the sign-in card. An address naming another proposal opens the new link and says so
 * (links-selector-core.js → `initialChoice`, `ignoredWords`).
 *
 * ── WHAT IT NEVER DOES ─────────────────────────────────────────────────────────────────────────
 *
 * Read or write Firestore for the roster, or draw anybody's leave, absences or changed shifts (owner: "Leave out"). It
 * signs in like every page, so the error reporter and usage count work; nothing else is sent.
 */

import { SHARED_SCREEN } from './login-core.js';
import { MONTH_NAMES, shiftBadgeParts, computeEaster, teamMembers, isOtherStaff } from './roster-data.js';
import { roleCard } from './role-card.js';
import { createLegend } from './calendar-legend.js';
import { initNavPanel } from './nav-panel.js';
import { sessionReady, reconcileExpiredIdentity } from './session.js';
import { signOutAndLeave, onReturnToPage } from './page-session.js';
import { startPage } from './page-start.js';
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
import { liftDayAboveSheet, daySheetKind } from './calendar-day-sheet.js';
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
import { formatISO, formatDayMonth, formatDayMonthYear, formatClock, printedStamp, DAY_NAMES_FULL } from './date-format.js';
import { proposalDisplayName } from './link-designer-proposals.js';
import { STARTS as LINK_STARTS, linkStarted, chosenProposal, startQualifier } from './newlink-config.js';
import { buildSelectorMonth, buildSelectorTable, buildSelectorYear } from './links-selector-render.js';
import { FIRST_MONTH, LAST_MONTH, inRange, openingMonth, shiftTypesInMonth, hasBlankDays, initialChoice, choiceQuery, lineOptions, startDate,
    lineOn, ignoredWords, refusalWords, rosterDayOn, isCoverLine, dayOn, shiftTypesInYear, countedDates, MONTH_VIEW, YEAR_VIEW, MINE_VIEW } from './links-selector-core.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** New CEA Link, opened on one proposal's weeks: its `weeks` word (newlink-app.js → WEEKS_PARAM), then a sheet code. */
const NEWLINK_WEEKS = './newlink.html?weeks=';

/** How long after the session settles the first-visit panel waits: the notices' own delay (/new-notice → "Show delay"). */
const WELCOME_DELAY_MS = 1500;

/** The proposal chosen as the new link (the header, THE NEW LINK ALONE). */
const WINNER = chosenProposal();

/** Has the new link started, today? Asked each time words are written, never kept: the page can be left open across the day. */
const startedNow = () => linkStarted(LINK_STARTS, formatISO(new Date()));

/** What the page is and who it is for, on the sign-in card and on the card a colleague it is not for is shown. */
const ABOUT = Object.freeze({
    lines: Object.freeze([
        `The new CEA link, ${proposalDisplayName(WINNER)}, shown month by month as the Calendar shows your roster.`,
        ...(startedNow() ? ['Choose any week to see its months.', 'The new link has started. Your own shifts are on the Calendar.']
            : ['Choose the week you would start on.', 'Not on your roster yet: your own roster carries on as it is until the new link starts.']),
    ]),
});

/**
 * Satin's start: what every page shares (satin-dress-cards.js) at once, and its watcher (satin-common.js) handed on, for
 * `dressSelector` once a month is drawn. Started in `init`, read in `runSelector`.
 * @type {Promise<typeof import('./satin-common.js')>|null}
 */
let satinReady = null;

/** Satin's printed masthead, brought up to date at once (satin-common.js → refreshPrintMast); a no-op until Satin's
 *  month dressing has started, or where an older Satin module lacks it. */
let refreshPrintMast = () => {};

/** Coordinator body, invoked by links-selector-boot.js. */
export function init() {
    // THE NEW DESIGN IS THIS PAGE'S OWN (docs/SATIN_ONLY_PLAN.md 2.2): its markup carries the body classes, the head,
    // the sheet, the labelled choices and the bar; links-selector.css its rules; its words are written in Satin's; and
    // the month is drawn in Satin's shape by the Calendar's own render code (2.11). What every page shares at run time —
    // the menu as a rail, Satin's paper — is still started by satin-dress-cards.js until Part 3; where satin-early.js has
    // already started it, the first call does nothing.
    satinReady = Promise.all([import('./satin-dress-cards.js'), import('./satin-common.js')])
        .then(([cards, common]) => { cards.startSatinPage('selector'); return common; });

    registerServiceWorker();   // BEFORE the sign-in gate, as every page: a signed-out view must still take an update
    reconcileExpiredIdentity().catch(() => {});   // it handles and logs its own failures
    startPage({ page: 'selector', label: 'Links Selector', about: { ...ABOUT, footnote: SHARED_SCREEN }, refusalKeepsSession: true,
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
    // The ? panel's words, and the drawer's Glossary, which shares the panel: one set-up for both paths (a refusal
    // removes the ? button, so only the Glossary opens it there).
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

/** The one card a signed-in colleague the page is not for is shown — the app's refusal card. @param {string} member */
function showNotForYou(member) {
    const { title, why } = refusalWords({ otherStaff: rolesFor(member).otherStaff === true });
    // The page admits exactly New CEA Link's audience, so whoever is refused here is refused there too: About's link
    // there goes, as it would lead to a second refusal.
    document.getElementById('selectorNewlinkLink')?.remove();
    const card = roleCard('selectorNotForYou', { icon: '🗓️', title, why, about: ABOUT.lines });
    document.querySelector('nav.controls')?.remove();
    document.getElementById('selectorNoteBox')?.remove();   // the note and its ?: nothing here to explain
    document.getElementById('calendarLegend')?.remove();
    document.getElementById('selectorPrintHead')?.remove();   // nothing chosen to print
    const display = document.getElementById('calendarDisplay');
    display?.replaceChildren(card);
    display?.setAttribute('aria-label', title);   // the landmark holds the card, not a month
    // The card alone, as a refusal page is everywhere: no sheet round it, no page head over it (New CEA Link keeps its
    // head hidden, for its spacing — the same on screen), no note about a shared address, and no views to choose.
    const sheet = document.querySelector('.container > .sp-sheet');
    if (sheet) sheet.replaceWith(...[...sheet.children].filter(c => c.id === 'calendarDisplay'));
    document.getElementById('selectorBar')?.remove();
}

/** The width from which the Selector's controls are a row in the page, not the floating bar. */
const SELECTOR_ROW_QUERY = '(min-width: 1024px)';

/**
 * THE SELECTOR'S CONTROLS IN THE PAGE ON A COMPUTER (owner decision). On a phone
 * Start and the three views are the floating bar, where a thumb is. From 1024px — where the Calendar's month and Admin's
 * panel take their computer layout (the end of shared-cards.css) — the bar is a row in the sheet, straight under the
 * new link's name and the week picker and above the grid: Start the quiet act on its own, the views one segmented track. Laid
 * over the grid, the bar would cover a week; in the page, the duties get the screen to themselves. The same element moves, so every listener, name and state goes with it; the window can be
 * narrowed or widened, so it moves back.
 * @param {HTMLElement} bar the bar (`#selectorBar`)
 * @param {HTMLElement} controls the pickers' block, `#selectorControls`
 * @param {Window} [win]
 */
function placeSelectorBar(bar, controls, win = window) {
    const wide = win.matchMedia?.(SELECTOR_ROW_QUERY);
    const place = () => {
        const inPage = !!wide?.matches;
        bar.classList.toggle('sp-selbar--inpage', inPage);
        if (inPage) { if (controls.nextElementSibling !== bar) controls.after(bar); }
        else if (bar.parentElement !== win.document.body) win.document.body.append(bar);
    };
    place();
    wide?.addEventListener?.('change', place);
}

/**
 * What the page still does at run time, on every change to it (satin-common.js → watch). Started only for a reader the
 * page admits (`runSelector`), so a refused page watches nothing. The bar waits, hidden, until the first month is drawn
 * — never behind the sign-in screen — and then takes its place for the screen's width. (The month's arrows are the
 * Calendar's month heading's to place, calendar-month-head.js, and the day sheet's tint is set as it opens.)
 * @param {typeof import('./satin-common.js')} common
 */
function dressSelector(common) {
    refreshPrintMast = () => common.refreshPrintMast?.();
    const bar = document.getElementById('selectorBar'), controls = document.getElementById('selectorControls');
    const display = document.getElementById('calendarDisplay');
    let placed = false;
    common.watch(() => {
        if (placed || !controls?.isConnected || !display?.childElementCount) return;
        if (bar && bar.isConnected) {
            placed = true;
            placeSelectorBar(bar, controls);
            bar.hidden = false;
        }
    });
}

/**
 * IF SATIN CANNOT START, THE PAGE STILL WORKS. The bar is hidden until Satin's watcher places it (`dressSelector`): with
 * Satin failed to load, a colleague would be left a month with no Start or views. So it is shown in its place, and the
 * failure is thrown on (`runSelector`), so the error reporter records it rather than the console alone. The arrows are
 * the Calendar's month heading's (calendar-month-head.js), which needs nothing of Satin's.
 */
function showBareControls() {
    const bar = document.getElementById('selectorBar'), controls = document.getElementById('selectorControls');
    if (bar && controls) { placeSelectorBar(bar, controls); bar.hidden = false; }
}

/**
 * THE DAY PANEL — the Calendar's, with what a day of the new link has. On a phone a bottom sheet, as the Calendar's (owner
 * decision): same handle and drag, the tapped day ringed and kept in view above it (calendar-day-sheet.js), the ring
 * removed as it closes. Every word is read from the cell (links-selector-render.js writes them).
 * @param {(id: string) => HTMLElement} el
 * @returns {(cell: HTMLElement) => void} opens the panel for a day cell; a day before the start opens nothing
 */
function wireDayPanel(el) {
    /** @type {HTMLElement|null} */
    let openCell = null;
    const dayLb = createLightbox({
        overlay: el('dayDetailLightbox'), content: el('dayDetailContent'), closeBtn: el('dayDetailClose'),
        onClose() { openCell?.classList.remove('dd-open-day'); openCell = null; },
    });
    wireSheetDrag({ handle: el('dayDetailGrab'), panel: el('dayDetailContent'), close: dayLb.close });
    return function openDayDetail(cell) {
        const d = cell.dataset;
        if (!d.detailDay) return;   // a day before the start: nothing to show, and Enter on one opens nothing
        el('dayDetailDate').textContent = d.detailDay || '';
        const week = el('dayDetailWeek'); week.textContent = d.detailWeek || ''; week.hidden = !d.detailWeek;
        const who = el('dayDetailWho'); who.textContent = d.detailWho || ''; who.hidden = !d.detailWho;
        el('dayDetailLightbox').setAttribute('aria-label', d.detailWho ? `Day details, ${d.detailWho}` : 'Day details');
        el('dayDetailShiftWords').textContent = d.detailShiftWords || '';
        const time = el('dayDetailShiftTime'); time.textContent = d.detailShiftTime || ''; time.hidden = !d.detailShiftTime;
        const glyph = el('dayDetailShiftGlyph');
        glyph.textContent = d.detailShiftValue ? shiftBadgeParts(d.detailShiftValue).emoji : '';
        glyph.hidden = !glyph.textContent;
        const xmas = el('dayDetailChristmas');
        const xmasDay = d.detailChristmas === '25' ? 'Christmas Day' : d.detailChristmas === '26' ? 'Boxing Day' : '';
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
        el('selectorDayNote').textContent = startedNow() ? 'The new link.' : 'The new link, not on your roster yet.';
        openCell?.classList.remove('dd-open-day');
        openCell = cell;
        cell.classList.add('dd-open-day');
        el('dayDetailContent').dataset.kind = daySheetKind(cell, d.detailShiftWords || '');   // the tint of the day tapped
        dayLb.open();
    };
}

/**
 * WHAT EACH VIEW IS, the note above it: what you are looking at, then the one thing it could mislead about — the new
 * link is not on anybody's roster yet (until it starts), and "your roster today" is the pattern without anything recorded. SHORT, every
 * one (owner decision: a long top looks "messy"); how the weeks turn over, and why the first fortnight is your own,
 * are the ? panel's. "Date not final" while the day is provisional (`startQualifier`).
 * @param {Date} startDay the Sunday the new link starts
 * @param {boolean} started from `startedNow`
 * @returns {Record<string, [string, string]>} the view → its bold lead and the rest
 */
function notesFor(startDay, started) {
    if (started) {
        return {
            [MONTH_VIEW]: ['The new link.', ` Choose the week you started on, on ${DAY_NAMES_FULL[startDay.getDay()]} ${formatDayMonthYear(startDay)}, or any other to see it.`],
            [YEAR_VIEW]: ['The new link.', ' The whole year, each day coloured by what it is. Select a month to see it day by day.'],
            [MINE_VIEW]: ['Your roster beside the new link.', ' Left, your roster in this app, without leave or changed shifts. Right, the new link, from the week you chose.'],
        };
    }
    const from = `${DAY_NAMES_FULL[startDay.getDay()]} ${formatDayMonthYear(startDay)}${startQualifier()}`;
    return {
        [MONTH_VIEW]: ['The new link, not on your roster yet.', ` Choose the week you’d start on, from ${from}. Who starts on which week is decided later.`],
        [YEAR_VIEW]: ['The new link, not on your roster yet.', ' The whole year, each day coloured by what it is. Select a month to see it day by day.'],
        [MINE_VIEW]: ['Your roster beside the new link.', ' Left, your roster today, without leave or changed shifts. Right, the new link, '
            + 'from the week you chose. Who starts on which week is decided later, so try a few.'],
    };
}

/**
 * The kinds of day the reader's own roster has in a month, in the key's words ('SPARE', 'AL'), by `rosterDayOn` as the
 * column draws it — so the key never names a day the column does not show. @param {TeamMember|null|undefined} member @param {number} y @param {number} m
 */
function rosterTypesInMonth(member, y, m) {
    const types = new Set();
    // Only the days the table draws: 1–16 January 2027 fold into one "before the new link" row, so a
    // spare day there would name Spare in a key no column shows.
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

    // THE MONTH'S HEADING: the real arrows in the month on screen, copies beside it (calendar-month-head.js), from the
    // first month drawn. Then Satin's watcher, for the bar (`dressSelector`) — or, if Satin could not start, the bar in its
    // place, with the failure thrown on to the error reporter (`showBareControls`).
    initMonthHeads({ prev: document.getElementById('prevMonth'), next: document.getElementById('nextMonth') });
    satinReady?.then(dressSelector).catch(err => { showBareControls(); throw err; });

    const choice = initialChoice(location.search, storedChoice(), WINNER);
    const proposal = WINNER;
    let line = choice.line;
    // The reader's own roster line, for With mine: a teamMembers row that is not an Other Staff login; without one the
    // button is not offered, and an address asking for that view opens the month and says so. A MANAGER'S ROW IS NOT A
    // ROSTER: a `managerOnly` row's pattern fields are placeholders (roster-member-data.js), so it drew a manager the
    // main link's first week as theirs. Left out as the rest of the app does (pay-audience.js, calendar-own-copy.js),
    // with a `hidden` leaver.
    const myRow = teamMembers.find(m => m.name === member && !isOtherStaff(m) && !m.hidden && !m.managerOnly) ?? null;
    const ignored = [...choice.ignored];
    if (choice.view === MINE_VIEW && !myRow) ignored.push('view');
    /** @type {string} */
    let view = choice.view === MINE_VIEW && !myRow ? MONTH_VIEW : choice.view;
    // The month the address names (a shared link, or a reload of one), else today's: an address with no month, or one
    // the page cannot show, opens where it always has (links-selector-core.js → initialChoice).
    let { year, month } = choice.month ?? openingMonth();

    // The new link's name, from the one setting (newlink-config.js → CHOSEN), where the markup labels it.
    el('selectorChosenName').textContent = proposalDisplayName(proposal);
    // Chosen as the option is made, so the picker is never told one value and shown another.
    lineSel.replaceChildren(...lineOptions(proposal).map(o => new Option(o.label, o.value, false, o.value === String(line))));
    const paintLine = enhanceSelect(lineSel, { title: 'Which week do you start on?', placeholder: 'Choose a week', searchLabel: 'Search weeks', createLightbox });

    const startDay = startDate();
    const note = el('selectorNote');
    const writeNote = () => {
        const NOTES = notesFor(startDay, startedNow());
        const [lead, rest] = NOTES[view] ?? NOTES[MONTH_VIEW] ?? ['', ''];
        note.replaceChildren(Object.assign(document.createElement('strong'), { textContent: lead }), rest);
    };
    // An address that named something this page cannot show says so, and what it shows instead — never a quiet swap.
    const linkNote = el('selectorLinkNote');
    linkNote.textContent = ignoredWords(ignored, proposalDisplayName(proposal), line);
    linkNote.hidden = !linkNote.textContent;
    el('selectorStartDate').textContent = formatDayMonth(startDay);
    // It goes to the MONTH the new link starts (in the Year view, its year): said as what it does.
    el('selectorStartBtn').setAttribute('aria-label', `${formatDayMonth(startDay)}: go to the month the new link starts`);

    const openDayDetail = wireDayPanel(el);

    // ── the month ───────────────────────────────────────────────────────────────────────────────
    /**
     * WHAT THE VIEW SHOWS, in one place: the table's caption, the printout's title and what is said on a change of view
     * all read it, so the three cannot drift. The month and the Year are the new link by name.
     */
    const caption = () => view === MINE_VIEW ? `Your roster today beside ${proposalDisplayName(proposal)}` : proposalDisplayName(proposal);
    const build = (/** @type {number} */ y, /** @type {number} */ m) => {
        if (view === MINE_VIEW && myRow) return buildSelectorTable([
            { name: 'Your roster today', kind: 'mine', member: myRow, dayAt: (d) => rosterDayOn(myRow, d) },
            { name: proposalDisplayName(proposal), kind: 'proposal', chosen: true, dayAt: (d) => dayOn(proposal, line, d), isCover: (n) => isCoverLine(proposal, n) },
        ], line, y, m, { caption: caption(), weeksOf: proposalDisplayName(proposal) });
        if (view === YEAR_VIEW) return buildSelectorYear(proposal, line, y,
            { firstMonth: y === FIRST_MONTH.year ? FIRST_MONTH.month : 0, lastMonth: y === LAST_MONTH.year ? LAST_MONTH.month : 11 });
        return buildSelectorMonth(proposal, proposalDisplayName(proposal), line, y, m, { onDayDetail: openDayDetail, mine: myRow });
    };
    // A step is a month, or in the Year view a year — so Prev and Next, ← →, PgUp/PgDn and the swipe all move by what is
    // shown, and the range check needs nothing new (a year on from December 2027 is December 2028, the last month).
    const shift = (/** @type {number} */ delta) => {
        const n = year * 12 + month + delta * (view === YEAR_VIEW ? 12 : 1);
        return { year: Math.floor(n / 12), month: n % 12 };
    };
    const title = () => `${view === YEAR_VIEW ? year : `${MONTH_NAMES[month]} ${year}`} — Links Selector — Marylebone Roster`;
    const prevBtn = /** @type {HTMLButtonElement} */ (el('prevMonth'));
    const nextBtn = /** @type {HTMLButtonElement} */ (el('nextMonth'));
    // THE CALENDAR'S WAY AT THE ENDS (calendar-month-nav.js → paintEndButton, which its updateNavButtonState uses too):
    // `aria-disabled` and faded, never `disabled` — a disabled button drops its focus, leaving the keyboard on <body>.
    // The press is refused in `step`.
    function updateNav() {
        for (const [btn, delta] of /** @type {Array<[HTMLButtonElement, number]>} */ ([[prevBtn, -1], [nextBtn, 1]])) {
            const to = shift(delta);
            paintEndButton(btn, !inRange(to.year, to.month));
            // Said as what it moves: a month, or in the Year view a year.
            btn.setAttribute('aria-label', `${delta < 0 ? 'Prev' : 'Next'} ${view === YEAR_VIEW ? 'year' : 'month'}`);
        }
    }
    /** The printed masthead's words (links-selector.html → #selectorPrintChoice): the choice, and when it was printed. */
    function stampPrint() {
        const now = new Date();
        const what = view === YEAR_VIEW ? `${caption()} (${proposal.ref}), the year ${year}` : `${caption()} (${proposal.ref})`;
        const not = startedNow() ? 'the new link' : view === MINE_VIEW ? 'the new link is not on your roster yet' : 'the new link, not on your roster yet';
        el('selectorPrintChoice').textContent = `${what} · starting in week ${line} · ${not} · ${printedStamp(now, formatClock(now))}`;
        refreshPrintMast();   // the masthead reads these words; it is told now, not a frame later
    }
    // THE CALENDAR'S KEY RULE (calendar-legend.js), handed this page's month: an item shows only in a month that has
    // it. No member is drawn, so "member" is an empty one (never Dispatcher, so no Night key) and the month is always a
    // drawn grid ('render'). This page's own two follow its month too: the days before the start, and Today, drawn only
    // where today has a line — not before the link starts.
    const legend = createLegend({
        getCurrentMember: () => ({}),
        // With mine: what either column has. Year: what any month has.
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
        // The days before the start: the Year's first month drawn (its first is the start's month, `build`), else the
        // month shown — never January by itself, which the Year does not draw for a start later in the year.
        const blanks = view === YEAR_VIEW ? hasBlankDays(year, year === FIRST_MONTH.year ? FIRST_MONTH.month : 0) : hasBlankDays(year, month);
        if (blankKey) blankKey.style.display = blanks ? '' : 'none';
        // The dashed swatch names what those days show: the reader's own roster, which only the MONTH draws in them (the
        // Year's squares carry the date alone; the table folds them into "Before the new link starts").
        if (blankWords) blankWords.textContent = view === MONTH_VIEW && myRow ? 'Your roster, before the new link' : 'Before the new link';
        const todayKey = document.getElementById('selectorLegendToday');
        const now = new Date();
        // In the Year view today is on whichever small month holds it, not the month the page last showed.
        const todayShown = now.getFullYear() === year && (view === YEAR_VIEW || now.getMonth() === month) && lineOn(1, now) !== null;
        if (todayKey) todayKey.style.display = todayShown ? '' : 'none';
    }
    /**
     * Draw the shown month. @param {{ keepDay?: boolean }} [opts] `keepDay`: a redraw of the SAME month (a return to
     * the app, or the date turning) gives the keyboard back to the same day, as the Calendar's background repaint does
     * (`focusDay`) — a day before the start included, by its `blankDay`; a press that changes the month gives it to the
     * new grid's entry day.
     */
    function render({ keepDay = false } = {}) {
        // A finger still resting on the month this replaces must not slide the old panels in afterwards (calendar-swipe.js).
        abandonPendingGesture();
        writeNote();   // its words follow the date (`startedNow`), so a page left open says so too
        // KEEP THE KEYBOARD ON THE GRID, as the Calendar's renderCalendar does: replacing the month drops a focused day to
        // <body>, and then ← → change the month instead of moving between days.
        const active = document.activeElement;
        const onCell = active instanceof HTMLElement && active.classList.contains('calendar-day');
        // …and a Year month's name, which ← → step past by a year: the same month's name in the new year keeps it.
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
     * what is shown. Every draw writes it, and so does a swipe's commit (which moves the month without a draw).
     * Replaced, never pushed: a month is not a page to go Back to. WRITTEN ONCE THE HISTORY HAS SETTLED
     * (`whenHistorySettled`): the month picker's close `history.back()` lands AFTER its draw, so an address written at
     * once would go onto the picker's own Back entry and be thrown away with it. Read as it lands, so it is the choice on
     * screen then.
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
     * A press of Prev or Next (and PgUp/PgDn and ← →). Refused mid-swipe, as the Calendar's are: a month drawn under a
     * finger would be overtaken by the swipe's commit. At the faded end button a true no-op. @param {number} delta
     */
    function step(delta) {
        if (isSwipeCooldown()) return;
        if (changeMonth(delta)) { render(); announce(); }
    }

    // The way to New CEA Link opens on the new link's weeks (newlink-app.js reads `weeks`). Its name is read in a
    // visually-hidden span after the words. A screen reader reads a gap before that span, so it starts with a word or a
    // dash, never a comma or a colon (else "proposal , starting with"). The visible words stay first and in order in the name, as axe's label-content-name-mismatch asks.
    /** @type {HTMLAnchorElement} */ (el('selectorOnward')).href = `${NEWLINK_WEEKS}${encodeURIComponent(proposal.code)}`;
    el('selectorOnwardFrom').textContent = `— ${proposalDisplayName(proposal)}`;

    // ── the three views: Month | Year | With mine ──────────────────────────────────────────────────
    // Every one always named, the shown one pressed (Team Week View's grade tabs). A press on the shown one does
    // nothing. With mine only for a reader with a roster line.
    const viewBtns = /** @type {Array<[HTMLElement, string]>} */ ([[el('selectorViewMonth'), MONTH_VIEW], [el('selectorViewYear'), YEAR_VIEW],
        [el('selectorViewMine'), MINE_VIEW]]);
    el('selectorViewMine').hidden = !myRow;
    if (!myRow) document.getElementById('selectorTipMine')?.remove();   // About offers only what is here
    function paintView() {
        for (const [btn, v] of viewBtns) btn.setAttribute('aria-pressed', v === view ? 'true' : 'false');
        // The table's class (links-selector.css), named when the table was Compare all's too.
        document.body.classList.toggle('selector-compare-active', view === MINE_VIEW);
        document.body.classList.toggle('selector-year-active', view === YEAR_VIEW);
    }
    /** This device keeps the week on screen — never the view or the month (the address carries those). */
    const remember = () => lsSet(SELECTOR_CHOICE, JSON.stringify({ line }));
    /**
     * A NEW VIEW of the same choice: drawn, and said. The week is kept as a choice's is, but a note about the address
     * followed stays: it is still true of what is shown (`chosen` is for a new week).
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

    // A month's name in the Year view opens that month, day by day, where the day panel has what a small cell cannot say.
    // The keyboard goes into the new grid, on its entry day, as the Calendar's month picker leaves it on the month.
    display.addEventListener('click', (e) => {
        const open = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.yr-open'));
        if (!open || isSwipeCooldown()) return;
        year = Number(open.dataset.year); month = Number(open.dataset.month);
        showView(MONTH_VIEW);
        announce();
        rovingCellFor(display, null)?.focus({ preventScroll: true });
    });

    /** A new week: kept in the address (the redraw writes it) and on this device, then drawn. The view and the month
     *  stay in the ADDRESS only. What the address followed named is behind the reader now. */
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
    // THE CALENDAR'S OWN KEYS AND HOVER LINE (calendar-keyboard.js), not a copy: ← → change the month until a day has
    // focus, then walk the days; PgUp/PgDn change the month; Enter opens a day; T goes to this month; P prints — with
    // the Calendar's guards (an open overlay, the drawer, a swipe in flight), registered in its order. No team view or
    // first run here; the one LOCKED state is the lost-session sign-in card (page-session.js), behind which the keys
    // must not move the month. Enter on a payday opens the day like any other.
    initCalendarShortcuts({
        getAccessType: () => (document.getElementById('loginOverlay') ? 'none' : 'named'),
        isTeamViewMode: () => false, isFirstRun: () => false,
        jumpToCurrentWeek: () => {},
        goToToday: () => { ({ year, month } = openingMonth()); render(); announce(); },
        // Through the print guard, as the Calendar's `p` is: in a home-screen app on iPhone or iPad `window.print()` does
        // nothing, so the key explains and offers Safari (docs-notifs-10).
        print: () => printOrExplain({ print: () => { stampPrint(); window.print(); }, explain: () => explainNoPrint(confirmDialog) }),
    });
    initCalendarKeyboard({ navigateToPaycalc: () => false, openDayDetail });
    // THE CALENDAR'S MONTH PICKER (owner decision), opened by the
    // month's name, handed this page's month and its two years; every month of both is in range.
    initMonthJump({
        renderCalendar: render, announceMonthChange: announce,
        getAccessType: () => (document.getElementById('loginOverlay') ? 'none' : 'named'),
        month: {
            get: () => ({ year, month }),
            set: (y, m) => { if (inRange(y, m)) ({ year, month } = { year: y, month: m }); },
            firstYear: FIRST_MONTH.year, lastYear: LAST_MONTH.year,
        },
    });
    initCalendarTooltip();

    // With `months` given, the swipe builds, bounds, titles and settles through the page's own months, so two
    // Calendar-only deps are never called here — passed because the signature is the Calendar's. The key IS updated on
    // a commit.
    initSwipeHandler({
        isTeamViewMode: () => false,
        changeMonth,
        renderCalendar: render,
        // A swipe's commit never calls render(), so it updates the key, stamps the printed heading (or Safari's
        // AirPrint, with no `beforeprint`, printed the year swiped away from) and keeps the address on the month swiped
        // to.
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

    // The print time is stamped again as the browser prints, where it says it is printing (Safari's AirPrint does not —
    // CLAUDE.md, the iOS hazards — and keeps the time of the last redraw or the P key). Satin's own `beforeprint`
    // (satin-common.js → startPrintMast) runs FIRST, whatever the phase asked for, and builds the
    // masthead from the last redraw's words; so `stampPrint` brings the masthead up to date itself, at once.
    window.addEventListener('beforeprint', stampPrint);
    /** Redraw the shown month where nothing is in the way: NOT under an open panel (it returns focus to its day on close,
     *  and a redraw would remove that day, leaving the keyboard on <body>), and NOT mid-swipe (its panels live in the
     *  grid a redraw replaces — calendar-redraw.js). The next press draws afresh. */
    const redrawInPlace = () => {
        if (document.body.classList.contains('lb-open') || isSwipeGestureActive()) return;
        render({ keepDay: true });
    };
    // An installed app is reopened, not reloaded: the shown month is redrawn, so today's ring and the Today key move
    // with the date; the month stays where it was left.
    onReturnToPage(0, redrawInPlace);
    // …and a page LEFT OPEN past midnight (a station computer) moves its ring and key with the date too, as the
    // Calendar's does (calendar-state.js → watchLocalDate). One second past midnight, so the date has turned; re-aimed
    // each night, and the return above covers a timer a backgrounded tab held back.
    const armMidnight = () => {
        const n = new Date();
        const next = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 1);
        setTimeout(() => { redrawInPlace(); armMidnight(); }, Math.max(1000, next.getTime() - n.getTime()));
    };
    armMidnight();

    paintLine();
    paintView();
    // The address says what is shown, from the first paint (render writes it) — a link copied straight away is the view
    // on screen, its month included.
    render();

    // ── what it is and how to read it ─────────────────────────────────────────────────────────
    // The app's own ? and Tips panel (tips-lightbox.js); the FIRST-VISIT ORIENTATION is that panel opened by itself
    // (owner decision) — the Link Designer's welcome, not a dated
    // notice, which expires and is then marked seen unshown. Flagged as it opens, so leaving without closing it does
    // not reshow it; never stacked on another overlay (`openNoticeIfClear` defers it, unflagged, to the next visit);
    // not where storage keeps no flag, where it would open every visit.
    // AFTER THE SESSION HAS SETTLED, plus the notices' 1500ms (/new-notice): a colleague whose password was just reset
    // is asked for a new one (password-force.js) then, and the panel opened at once would sit UNDER that card, closing
    // on its Escape. Asked then, `openNoticeIfClear` sees the card and waits a visit.
    if (tips && !lsGet(SELECTOR_WELCOME_SEEN) && lsAvailable()) {
        sessionReady.catch(() => {}).finally(() => setTimeout(() => {
            if (openNoticeIfClear({ open: () => tips.open('selector') })) lsSet(SELECTOR_WELCOME_SEEN, '1');
        }, WELCOME_DELAY_MS));
    }
}
