// @ts-check
/**
 * links-selector-app.js — coordinator for links-selector.html, the Links Selector.
 *
 * Choose a shortlisted proposal and a starting week and see your months as the Calendar shows them, with its swipe
 * (Month) — or Year (twelve small months, buildSelectorYear), Compare (every proposal side by side, same month, same
 * week) or With mine (the reader's own roster today beside the chosen proposal, buildSelectorTable). None of the three
 * is ever where the page opens by itself (owner, 28 Nov 2026: "not as the default view"): only its button or an address
 * asking for it (`?view=year|compare|mine`), and this device never keeps one. The rules are links-selector-core.js,
 * the month links-selector-render.js; this file wires the page: the sign-in gate, the two pickers, the views, the
 * month buttons and swipe, and the day panel.
 *
 * ── WHO IT IS FOR ──────────────────────────────────────────────────────────────────────────────
 *
 * The New CEA Link page's audience (owner: "Same as new link page"), behind one switch, `CONFIG.LINKS_SELECTOR_OPEN`,
 * read by auth-policy.js for the page and its drawer pill together.
 *
 * ── ONCE ONE IS CHOSEN ─────────────────────────────────────────────────────────────────────────
 *
 * Naming the chosen design (newlink-config.js → CHOSEN, read through `chosenProposal`) turns the page from "a proposal"
 * to "the new link" (owner, 6 Dec 2026: "Winner only"): its name stands where the proposal picker was, Compare
 * goes, and every sentence that said "a proposal, not your roster" says the new link is not on the roster yet — the
 * note, the day panel, the printout, About, the ? panel and the sign-in card. The rules are links-selector-core.js's
 * (`selectorProposals`, `initialChoice`); this file only words and hides.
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
import { navGatesFor, rolesFor, selectorRoles } from './auth-policy.js';
import { createLightbox, openNoticeIfClear, whenHistorySettled } from './overlay.js';
import { initAboutLightbox, wireHeaderLogo } from './about-lightbox.js';
import { initTipsLightbox } from './tips-lightbox.js';
import { registerServiceWorker } from './sw-register.js';
import { markPageReady, clearLoginStart } from './perf-reporter.js';
import { enhanceSelect } from './select-sheet.js';
import { wireSheetDrag } from './sheet-drag.js';
import { liftDayAboveSheet } from './calendar-day-sheet.js';
import { initSwipeHandler, isSwipeCooldown, isSwipeGestureActive } from './calendar-swipe.js';
import { rovingCellFor } from './calendar-renderer.js';
import { paintEndButton } from './calendar-month-nav.js';
import { initCalendarTooltip, initCalendarKeyboard, initCalendarShortcuts } from './calendar-keyboard.js';
import { initMonthJump } from './calendar-month-jump.js';
import { lsGet, lsSet, lsAvailable } from './ls.js';
import { CARD_TIPS } from './links-selector-tips.js';
import { formatDayMonth, formatDayMonthYear, formatClock, printedStamp, DAY_NAMES_FULL } from './date-format.js';
import { proposalById, proposalDisplayName } from './link-designer-proposals.js';
import { chosenProposal } from './newlink-config.js';
import { buildSelectorMonth, buildSelectorTable, buildSelectorYear } from './links-selector-render.js';
import { FIRST_MONTH, LAST_MONTH, inRange, openingMonth, shiftTypesInMonth, shiftTypesInMonthAll, hasBlankDays, initialChoice, choiceQuery, lineOptions, proposalsAtoZ, selectorProposals, startDate,
    lineOn, ignoredWords, refusalWords, rosterDayOn, isCoverLine, dayOn, shiftTypesInYear, countedDates, MONTH_VIEW, YEAR_VIEW, COMPARE_VIEW, MINE_VIEW } from './links-selector-core.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** New CEA Link, opened on one proposal's weeks: its `weeks` word (newlink-app.js → WEEKS_PARAM), then a sheet code. */
const NEWLINK_WEEKS = './newlink.html?weeks=';

/** Where this device keeps the last choice — a proposal code and a line, nothing about the person. */
const STORE_KEY = 'myb_links_selector_choice';

/** Set once the ? panel has opened by itself on a first visit, so it does not open by itself again. Two browser specs
 *  spell it out (this module cannot be imported outside a page); they fail if the three part. */
const WELCOME_KEY = 'myb_links_selector_welcome_seen';

/** How long after the session settles the first-visit panel waits: the notices' own delay (/new-notice → "Show delay"). */
const WELCOME_DELAY_MS = 1500;

/** The proposal chosen as the new link, or null while nothing is chosen (the header, ONCE ONE IS CHOSEN). */
const WINNER = chosenProposal();

/** What the page is and who it is for, on the sign-in card and on the card a colleague it is not for is shown. */
const ABOUT = Object.freeze({
    lines: Object.freeze(WINNER ? [
        `The new CEA link, ${proposalDisplayName(WINNER)}, shown month by month as the Calendar shows your roster.`,
        'Choose the week you would start on.',
        'Not on your roster yet: your own roster carries on as it is until the new link starts.',
    ] : [
        'A shortlisted proposal for the new CEA link, shown month by month as the Calendar shows your roster.',
        'Choose a proposal and the week you would start on.',
        'A proposal, not your roster: your own roster carries on as it is.',
    ]),
});

/**
 * The page's fixed words that name proposals, once one is chosen: About's tips and its way to New CEA Link, the With
 * mine button's spoken name, and what the month is to a screen reader. Changed where they stand, before anything is
 * drawn, for a reader the page admits and one it refuses alike (About is open to both). Nothing changes while nothing
 * is chosen.
 */
function wordDecided() {
    if (!WINNER) return;
    document.getElementById('selectorTipCompare')?.remove();   // Compare is not offered
    const onward = document.getElementById('selectorOnwardWords');
    if (onward) onward.textContent = 'Read about the new link';
    const mine = document.getElementById('selectorTipMine')?.firstElementChild;
    if (mine) mine.textContent = 'With mine puts your roster today beside the new link';
    document.getElementById('selectorViewMine')?.setAttribute('aria-label', 'With mine: my roster beside the new link');
    const toNewlink = document.getElementById('selectorNewlinkWords');
    if (toNewlink) toNewlink.textContent = NEWLINK_WORDS;
    document.getElementById('calendarDisplay')?.setAttribute('aria-label', 'The new link, month by month');
}

/** The way to New CEA Link, in About and on the refusal card: what is there for this reader to read. */
const NEWLINK_WORDS = WINNER ? 'Read about the new link on New CEA Link' : 'Compare the proposals on New CEA Link';

/**
 * Satin's start: what every page shares (satin-dress-cards.js) at once, and the Calendar's month dressing
 * (satin-common.js) handed on, for `dressSelector` once a month is drawn. Started in `init`, read in `runSelector`.
 * @type {Promise<typeof import('./satin-common.js')>|null}
 */
let satinReady = null;

/** Satin's printed masthead, brought up to date at once (satin-common.js → refreshPrintMast); a no-op until Satin's
 *  month dressing has started, or where an older Satin module lacks it. */
let refreshPrintMast = () => {};

/** Coordinator body, invoked by links-selector-boot.js. */
export function init() {
    // THE NEW DESIGN IS THIS PAGE'S OWN (docs/SATIN_ONLY_PLAN.md 2.2): its markup carries the body classes, the head,
    // the sheet, the labelled choices and the bar; links-selector.css its rules; its words are written in Satin's. What
    // every page shares is still started by satin-dress-cards.js until the shared layer moves (step 10), and the
    // Calendar's month dressing it borrows until the Calendar moves (step 11); where satin-early.js has already started
    // it, the first call does nothing.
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
    wordDecided();
    if (!admitted) {
        showNotForYou(member);
        markPageReady();
        clearLoginStart();
        return;
    }
    runSelector(member, tips);
    markPageReady();
}

/** The one card a signed-in colleague the page is not (yet) for is shown — the app's refusal card. @param {string} member */
function showNotForYou(member) {
    // WHICH ANSWER IS TRUE is asked of the reader, not the switch: would the page admit them once open
    // (`selectorRoles(true)`)? Asked of `CONFIG.LINKS_SELECTOR_OPEN`, a bilingual-contract colleague was told it "isn't
    // open to you yet" — a promise it will never keep.
    const roles = /** @type {Record<string, boolean>} */ (rolesFor(member));
    const { title, why, newlink } = refusalWords({ otherStaff: roles.otherStaff === true, inAudience: selectorRoles(true).some(r => roles[r] === true), decided: !!WINNER });
    // The way to New CEA Link, worded as the About panel's own (#selectorNewlinkLink), for the one reader who may open
    // that page. Its own line, so it never sits beside the way back. Everybody else is refused there too, so About's
    // link goes: it would lead to a second refusal (newlink-app.js keeps its way here to those who may follow it).
    const toNewlink = newlink
        ? `<div><a href="./newlink.html" class="role-card-back" id="selectorNotForYouNewlink"><span aria-hidden="true">🔁</span> ${NEWLINK_WORDS}</a></div>`
        : '';
    if (!newlink) document.getElementById('selectorNewlinkLink')?.remove();
    const card = roleCard('selectorNotForYou', { icon: '🗓️', title, why, about: ABOUT.lines, extra: toNewlink });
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
 * THE SELECTOR'S CONTROLS IN THE PAGE ON A COMPUTER (owner, 10 Dec 2026: "Do it", approving the prototype). On a phone
 * Start and the four views are the floating bar, where a thumb is. From 1024px — where the Calendar's month and Admin's
 * panel take their computer layout (design/satin/shared/desk.css) — the bar is a row in the sheet, straight under the
 * proposal and week pickers and above the grid: Start the quiet act on its own, the views one segmented track. Laid
 * over the grid, the bar covered the week under it (17–23 January at 1366 × 768); in the page, the duties get the
 * screen to themselves. The same element moves, so every listener, name and state goes with it; the window can be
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
 * — never behind the sign-in screen — and then takes its place for the screen's width. The month's heading takes the arrows beside its name, and each day its cell's dress, by the Calendar's
 * own month dressing, which the Selector borrows until the Calendar moves to Satin only (step 11). The day sheet takes
 * the tapped day's kind.
 * @param {typeof import('./satin-common.js')} common
 */
function dressSelector(common) {
    refreshPrintMast = () => common.refreshPrintMast?.();
    const prev = document.getElementById('prevMonth'), next = document.getElementById('nextMonth');
    const bar = document.getElementById('selectorBar'), controls = document.getElementById('selectorControls');
    const display = document.getElementById('calendarDisplay');
    const lastFocus = { el: /** @type {Element|null} */ (null) };
    document.addEventListener('focusin', e => { lastFocus.el = /** @type {Element} */ (e.target); });
    let placed = false;
    common.watch(() => {
        if (!controls?.isConnected || !display?.childElementCount) return;
        if (!placed && bar && bar.isConnected) {
            placed = true;
            placeSelectorBar(bar, controls);
            bar.hidden = false;
        }
        common.dressMonthPanels({ prev, next, lastFocus });
        common.dressCells(display);
        const sheet = document.getElementById('dayDetailContent');
        if (sheet) {
            const kind = common.daySheetKind(document.querySelector('.dd-open-day'), document.getElementById('dayDetailShiftWords')?.textContent ?? '');
            if (sheet.dataset.kind !== kind) sheet.dataset.kind = kind;
        }
    });
}

/**
 * IF SATIN CANNOT START, THE PAGE STILL WORKS. The arrows wait unseen in their park and the bar is hidden until Satin's
 * month dressing places them (`dressSelector`): with Satin failed to load, a colleague would be left a month with no
 * Prev, Next, Start or views. So they are shown where they stand — the arrows under the pickers, the bar in its place —
 * and the failure is thrown on (`runSelector`), so the error reporter records it rather than the console alone.
 */
function showBareControls() {
    const bar = document.getElementById('selectorBar'), controls = document.getElementById('selectorControls');
    const park = document.querySelector('.sp-arrow-park');
    if (park instanceof HTMLElement) park.hidden = false;
    if (bar && controls) { placeSelectorBar(bar, controls); bar.hidden = false; }
}

/**
 * THE DAY PANEL — the Calendar's, with what a proposal day has. On a phone a bottom sheet, as the Calendar's (owner, 29
 * Nov 2026): same handle and drag, the tapped day ringed and kept in view above it (calendar-day-sheet.js), the ring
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
    if (WINNER) el('selectorDayNote').textContent = 'The new link, not on your roster yet.';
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
        xmas.textContent = xmasDay ? `${xmasDay}: due at work, so this is annual leave. It does not come off the allowance.` : '';
        xmas.hidden = !xmasDay;
        const cover = el('selectorCoverLine');
        cover.textContent = d.detailCover === 'sunday' ? 'The Sunday of a cover week. Its four shifts fall between Monday and Saturday.'
            : d.detailCover === 'week' ? 'A cover week: four shifts between Monday and Saturday, set nearer the time, to cover leave and absence.'
            : '';
        cover.hidden = !cover.textContent;
        const sunday = el('selectorSundayLine');
        sunday.textContent = d.detailSunday === 'overtime' ? 'Sunday shifts are overtime.' : '';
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
        openCell?.classList.remove('dd-open-day');
        openCell = cell;
        cell.classList.add('dd-open-day');
        dayLb.open();
    };
}

/**
 * WHAT EACH VIEW IS, the note above it: what you are looking at, then the one thing it could mislead about — the same
 * week number is not a promise of the same start in each proposal, and "your roster today" is the pattern without
 * anything recorded. SHORT, every one (owner, 28 Nov 2026: the top looked "messy"); how the weeks turn over, and why the
 * first fortnight is your own, are the ? panel's. "Date not final", not "provisional", the word nobody says aloud. Once
 * one is chosen it is "the new link", not yet on anybody's roster, and there is no Compare to word.
 * @param {Date} startDay the Sunday the new link starts
 * @returns {Partial<Record<string, [string, string]>>} the view → its bold lead and the rest
 */
function notesFor(startDay) {
    const from = `${DAY_NAMES_FULL[startDay.getDay()]} ${formatDayMonthYear(startDay)} (date not final)`;
    return WINNER ? {
        [MONTH_VIEW]: ['The new link, not on your roster yet.', ` Choose the week you’d start on, from ${from}. Who starts on which week is decided later.`],
        [YEAR_VIEW]: ['The new link, not on your roster yet.', ' The whole year, each day coloured by what it is. Select a month to see it day by day.'],
        [MINE_VIEW]: ['Your roster beside the new link.', ' Left, your roster today, without leave or changed shifts. Right, the new link, '
            + 'from the week you chose. Who starts on which week is decided later, so try a few.'],
    } : {
        [MONTH_VIEW]: ['A proposal, not your roster.', ` Choose a proposal and the week you’d start on, from ${from}. Who starts on which week is decided later.`],
        [YEAR_VIEW]: ['A proposal, not your roster.', ' The whole year, each day coloured by what it is. Select a month to see it day by day.'],
        [COMPARE_VIEW]: ['Proposals, not your roster.', ' A column for each proposal, all from the week you chose. '
            + 'Who starts on which week is decided later, and it may differ in each, so try a few.'],
        [MINE_VIEW]: ['Your roster beside a proposal.', ' Left, your roster today, without leave or changed shifts. Right, the proposal, '
            + 'from the week you chose. Who starts on which week is decided later, so try a few.'],
    };
}

/**
 * The kinds of day the reader's own roster has in a month, in the key's words ('SPARE', 'AL'), by `rosterDayOn` as the
 * column draws it — so the key never names a day the column does not show. @param {TeamMember|null|undefined} member @param {number} y @param {number} m
 */
function rosterTypesInMonth(member, y, m) {
    const types = new Set();
    // Only the days the table draws (review, 28 Nov 2026): 1–16 January 2027 fold into one "before the new link" row, so a
    // spare day there would name Spare in a key no column shows.
    for (const date of countedDates(y, m)) {
        const { shift } = rosterDayOn(member, date);
        if (shift === 'SPARE' || shift === 'AL') types.add(shift);
    }
    return types;
}

/** The stored choice, or null — never throws on a value another version wrote. @returns {any} */
function storedChoice() {
    try { return JSON.parse(lsGet(STORE_KEY) || 'null'); } catch { return null; }
}

/**
 * The page proper, for somebody it admits.
 * @param {string} member the name signed in
 * @param {ReturnType<typeof initTipsLightbox>} tips the ? panel, for the first visit's orientation
 */
function runSelector(member, tips) {
    const el = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
    const proposalSel = /** @type {HTMLSelectElement} */ (document.getElementById('selectorProposal'));
    const lineSel = /** @type {HTMLSelectElement} */ (document.getElementById('selectorLine'));
    const display = el('calendarDisplay');
    const announcer = document.getElementById('ariaAnnouncer');

    // SATIN'S MONTH DRESSING, once a month is here to dress (`dressSelector`) — or, if Satin could not start, the bare
    // controls, with the failure thrown on to the error reporter (`showBareControls`).
    satinReady?.then(dressSelector).catch(err => { showBareControls(); throw err; });

    const choice = initialChoice(location.search, storedChoice(), WINNER);
    let proposal = /** @type {NonNullable<ReturnType<typeof proposalById>>} */ (proposalById(choice.proposalId));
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

    // Chosen as the option is made, so the picker is never told one value and shown another.
    for (const p of selectorProposals(WINNER)) proposalSel.add(new Option(proposalDisplayName(p), p.id, false, p.id === proposal.id));
    const fillLines = () => {
        lineSel.replaceChildren(...lineOptions(proposal).map(o => new Option(o.label, o.value)));
        lineSel.value = String(line);
    };
    fillLines();
    // ONCE ONE IS CHOSEN there is nothing to pick: the row says what it is ("The new link") where the picker's label was,
    // and its name stands where the picker was — words, not a field, right-aligned as the week below it, so the two
    // rows read alike. The label leaves its select (kept only as the value the page reads, never offered), so it names
    // nothing hidden.
    const paintProposal = WINNER ? () => {} : enhanceSelect(proposalSel, { title: 'Which proposal?', placeholder: 'Choose a proposal', createLightbox });
    if (WINNER) {
        proposalSel.hidden = true;
        const label = proposalSel.labels?.[0];
        if (label) { label.textContent = 'The new link'; label.htmlFor = ''; label.id = 'selectorChosenLabel'; }
        const named = Object.assign(document.createElement('p'), { id: 'selectorChosenName', className: 'selector-chosen-name', textContent: proposalDisplayName(WINNER) });
        proposalSel.after(Object.assign(document.createElement('div'), { className: 'selector-chosen' }));
        /** @type {HTMLElement} */ (proposalSel.nextElementSibling).append(named);
    }
    const paintLine = enhanceSelect(lineSel, { title: 'Which week do you start on?', placeholder: 'Choose a week', searchLabel: 'Search weeks', createLightbox });

    const startDay = startDate();
    const note = el('selectorNote');
    const NOTES = notesFor(startDay);
    const writeNote = () => {
        const [lead, rest] = NOTES[view] ?? NOTES[MONTH_VIEW] ?? ['', ''];
        note.replaceChildren(Object.assign(document.createElement('strong'), { textContent: lead }), rest);
    };
    // An address that named something this page cannot show says so, and what it shows instead — never a quiet swap.
    const linkNote = el('selectorLinkNote');
    linkNote.textContent = ignoredWords(ignored, proposalDisplayName(proposal), line, !!WINNER);
    linkNote.hidden = !linkNote.textContent;
    el('selectorStartDate').textContent = formatDayMonth(startDay);
    // It goes to the MONTH the new link starts (in the Year view, its year): said as what it does.
    el('selectorStartBtn').setAttribute('aria-label', `${formatDayMonth(startDay)}: go to the month the new link starts`);
    // The key's dashed swatch names what those days show: the reader's own roster, where they have a roster line.
    if (myRow) {
        const blankWords = document.querySelector('#selectorLegendBlank .legend-text');
        if (blankWords) blankWords.textContent = 'Your roster, before the new link';
    }

    const openDayDetail = wireDayPanel(el);

    // ── the month ───────────────────────────────────────────────────────────────────────────────
    /** A proposal as a side-by-side column, from the chosen week. @param {import('./link-designer-proposals.js').Proposal} p @returns {import('./links-selector-render.js').TableColumn} */
    const proposalColumn = (p) => ({ name: proposalDisplayName(p), kind: 'proposal', chosen: p.id === proposal.id,
        dayAt: (d) => dayOn(p, line, d), isCover: (n) => isCoverLine(p, n) });
    /**
     * WHAT THE VIEW SHOWS, in one place: the table's caption, the printout's title and what is said on a change of view
     * all read it, so the three cannot drift. The month and the Year are the proposal by name.
     */
    const caption = () => view === COMPARE_VIEW ? 'Every proposal side by side'
        : view === MINE_VIEW ? `Your roster today beside ${proposalDisplayName(proposal)}`
        : proposalDisplayName(proposal);
    const build = (/** @type {number} */ y, /** @type {number} */ m) => {
        if (view === COMPARE_VIEW) return buildSelectorTable(proposalsAtoZ().map(proposalColumn), line, y, m, { caption: caption() });
        if (view === MINE_VIEW && myRow) return buildSelectorTable([
            { name: 'Your roster today', kind: 'mine', member: myRow, dayAt: (d) => rosterDayOn(myRow, d) },
            { ...proposalColumn(proposal), chosen: true },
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
        const what = view === COMPARE_VIEW ? caption()
            : view === YEAR_VIEW ? `${caption()} (${proposal.ref}), the year ${year}`
            : `${caption()} (${proposal.ref})`;
        const not = WINNER ? (view === MINE_VIEW ? 'the new link is not on your roster yet' : 'the new link, not on your roster yet')
            : view === COMPARE_VIEW ? 'proposals are not rosters' : view === MINE_VIEW ? 'the proposal is not a roster' : 'a proposal, not a roster';
        el('selectorPrintChoice').textContent = `${what} · starting in week ${line} · ${not} · ${printedStamp(now, formatClock(now))}`;
        refreshPrintMast();   // the masthead reads these words; it is told now, not a frame later
    }
    // THE CALENDAR'S KEY RULE (calendar-legend.js), handed this page's month: an item shows only in a month that has
    // it. No member is drawn, so "member" is an empty one (never Dispatcher, so no Night key) and the month is always a
    // drawn grid ('render'). This page's own two follow its month too: the days before the start, and Today, drawn only
    // where today has a line — not before the link starts.
    const legend = createLegend({
        getCurrentMember: () => ({}),
        // Compare: what ANY column has. With mine: what either column has. Year: what any month has.
        getShiftTypesInMonth: (_m, y, mo) => view === YEAR_VIEW ? shiftTypesInYear(proposal, line, y)
            : view === COMPARE_VIEW ? shiftTypesInMonthAll(proposalsAtoZ(), line, y, mo)
            : view === MINE_VIEW && myRow ? new Set([...shiftTypesInMonth(proposal, line, y, mo), ...rosterTypesInMonth(myRow, y, mo)])
            : shiftTypesInMonth(proposal, line, y, mo),
        getDisplayYear: () => year,
        getDisplayMonth: () => month,
        computeEaster,
        displayVerdict: () => 'render',
        isTeamViewMode: () => false,
    });
    function updateLegend() {
        legend.update();
        const blankKey = document.getElementById('selectorLegendBlank');
        if (blankKey) blankKey.style.display = (view === YEAR_VIEW ? hasBlankDays(year, 0) : hasBlankDays(year, month)) ? '' : 'none';
        const todayKey = document.getElementById('selectorLegendToday');
        const now = new Date();
        // In the Year view today is on whichever small month holds it, not the month the page last showed (review, 28 Nov 2026).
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
     * once went onto the picker's own Back entry and was thrown away with it. Read as it lands, so it is the choice on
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

    /** The way to New CEA Link opens on the weeks of the proposal shown (newlink-app.js reads `weeks`). */
    function aimOnward() {
        const onward = /** @type {HTMLAnchorElement|null} */ (document.getElementById('selectorOnward'));
        if (onward) onward.href = `${NEWLINK_WEEKS}${encodeURIComponent(proposal.code)}`;
        const from = document.getElementById('selectorOnwardFrom');
        if (from) from.textContent = WINNER ? `: ${proposalDisplayName(proposal)}` : `, starting with ${proposalDisplayName(proposal)}`;
    }

    // ── the four views: Month | Year | Compare | With mine ─────────────────────────────────────────
    // Every one always named, the shown one pressed (Team Week View's grade tabs). A press on the shown one does
    // nothing. With mine only for a reader with a roster line; Compare only while there is more than one to compare.
    const viewBtns = /** @type {Array<[HTMLElement, string]>} */ ([[el('selectorViewMonth'), MONTH_VIEW], [el('selectorViewYear'), YEAR_VIEW],
        [el('selectorViewCompare'), COMPARE_VIEW], [el('selectorViewMine'), MINE_VIEW]]);
    el('selectorViewMine').hidden = !myRow;
    el('selectorViewCompare').hidden = !!WINNER;   // one design: nothing to set beside it
    function paintView() {
        for (const [btn, v] of viewBtns) btn.setAttribute('aria-pressed', v === view ? 'true' : 'false');
        document.body.classList.toggle('selector-compare-active', view === COMPARE_VIEW || view === MINE_VIEW);
        document.body.classList.toggle('selector-year-active', view === YEAR_VIEW);
        writeNote();
    }
    /** This device keeps the proposal and week on screen — never the view or the month (the address carries those). */
    const remember = () => lsSet(STORE_KEY, JSON.stringify({ proposal: proposal.code, line }));
    /**
     * A NEW VIEW of the same choice: drawn, and said. The proposal and week are kept as a choice's are, but a note about
     * the address followed stays: it is still true of what is shown (`chosen` is for a new proposal or week).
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

    /** A new proposal or week: kept in the address (the redraw writes it) and on this device, then drawn. Compare, and
     *  the month, stay in the ADDRESS only. What the address followed named is behind the reader now. */
    function chosen() {
        remember();
        linkNote.hidden = true;
        aimOnward();
        render();
    }

    proposalSel.addEventListener('change', () => {
        const p = proposalById(proposalSel.value);
        if (!p) return;
        proposal = p;
        fillLines();   // the cover-week labels are the proposal's own
        paintLine();
        chosen();
    });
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
        print: () => { stampPrint(); window.print(); },
    });
    initCalendarKeyboard({ navigateToPaycalc: () => false, openDayDetail });
    // THE CALENDAR'S MONTH PICKER (owner, 28 Nov 2026: "The month doesn't have the drop down selector"), opened by the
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
    // (satin-common.js → startPrintMast) runs FIRST, whatever the phase asked for (measured, 15 Dec 2026), and builds the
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

    paintProposal();
    paintLine();
    paintView();
    aimOnward();
    // The address says what is shown, from the first paint (render writes it) — a link copied straight away is the view
    // on screen, its month included.
    render();
    if (!satinReady) showBareControls();

    // ── what it is and how to read it ─────────────────────────────────────────────────────────
    // The app's own ? and Tips panel (tips-lightbox.js); the FIRST-VISIT ORIENTATION is that panel opened by itself
    // (owner, 28 Nov 2026: "nothing to say what it is and how to use it") — the Link Designer's welcome, not a dated
    // notice, which expires and is then marked seen unshown. Flagged as it opens, so leaving without closing it does
    // not reshow it; never stacked on another overlay (`openNoticeIfClear` defers it, unflagged, to the next visit);
    // not where storage keeps no flag, where it would open every visit.
    // AFTER THE SESSION HAS SETTLED, plus the notices' 1500ms (/new-notice): a colleague whose password was just reset
    // is asked for a new one (password-force.js) then, and the panel opened at once would sit UNDER that card, closing
    // on its Escape. Asked then, `openNoticeIfClear` sees the card and waits a visit.
    if (tips && !lsGet(WELCOME_KEY) && lsAvailable()) {
        sessionReady.catch(() => {}).finally(() => setTimeout(() => {
            if (openNoticeIfClear({ open: () => tips.open('selector') })) lsSet(WELCOME_KEY, '1');
        }, WELCOME_DELAY_MS));
    }
}
