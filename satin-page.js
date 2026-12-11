// @ts-check
/**
 * satin-page.js — THE NEW DESIGN (Satin) on Admin, Settings, the Links Selector, New CEA Link, Trains, Pay, Operations and
 * the Link Designer,
 * on every device that has not turned it off (satin-flag.js). Each page's coordinator imports it only then; a device
 * that has turned it off never loads it.
 * The Calendar is satin-calendar.js; the menu, pop-ups and sign-in cards every page shares are satin-common.js.
 *
 * Owns: the body classes that switch each page's Satin rules on (shared-satin.css, which holds Admin's, and the page's
 * own satin part — settings-, links-selector-, newlink-, trains-, paycalc-, operations- and link-designer-satin.css — all
 * inert until then), and the moves the design
 * makes to the page's own elements, as the prototype photographed them (experiments/livery/*.spec.mjs).
 *
 * THE RULE THAT KEEPS IT SAFE, as on the Calendar: it MOVES and ANNOTATES the page's real controls, never replaces one,
 * so every id, handler and label is kept; what it adds is `aria-hidden`, but for the page's head (its name, a heading,
 * and its line, which are read as the page's own); it writes no data. Where the design changes
 * WORDS, only words the owner has approved are used (Admin's three Tips lines, 6 Dec 2026).
 */
import { el, hide, watch, dressShared, dressSubMasthead, chipsIntoHints, chipsBesideTitlesOnResize, railWhenWide, dressMonthPanels, dressCells, daySheetKind, startPrintMast } from './satin-common.js';

/** Each page's body classes: the shared recipe's, then its own. */
const BODY = /** @type {Record<string, string[]>} */ ({
    admin: ['satinadmin', 'satinmast', 'satinnav'],
    settings: ['satinadmin', 'satinsettings', 'satinmast', 'satinnav'],
    selector: ['satinpage', 'satinsel', 'satinday', 'satinmast', 'satinnav', 'satinteam', 'spbar'],
    newlink: ['satinadmin', 'satinnewlink', 'satinmast', 'satinnav'],
    trains: ['satinadmin', 'satintrains', 'satinmast', 'satinnav'],
    pay: ['satinadmin', 'satinpay', 'satinmast', 'satinnav'],
    ops: ['satinadmin', 'satinops', 'satinmast', 'satinnav'],
    links: ['satinadmin', 'satinlinks', 'satinmast', 'satinnav'],
});

/**
 * THE PAGE'S HEAD (owner, 9 Dec 2026: "There is no actual title saying pay calculator"). Satin's masthead carries only the
 * page's tile, so on a card page the page's NAME was nowhere. The sheet opens on the head every Satin thing about a page
 * wears — the sign-in door's and a guide's (SATIN_DESIGN_LANGUAGE.md §6.1): the page's tile, its name, one quiet line
 * (40px and 18px on a card page: livery-admin-satin.css). Each line is the first clause of that page's own sign-in
 * words, so no new words. Admin too since the owner's "Do your suggestions" (9 Dec 2026): it had kept its name in the
 * masthead (approved 6 Dec), the one card page that did not open on it; its line is its own "What it does". The Links
 * Selector is the Calendar's sister and has its month for a heading.
 */
const PAGE_HEADS = /** @type {Record<string, [string, string, string, string]>} */ ({
    pay: ['💷', 'pay', 'Pay Calculator', 'Works out your take-home pay from the hours you work.'],
    settings: ['⚙️', 'settings', 'Settings', 'Your password, work email and notifications on this device.'],
    trains: ['🚆', 'trains', 'Trains', 'By station, by time, and where each train stops.'],
    newlink: ['🔁', 'newlink', 'New CEA Link', 'The three shortlisted proposals for the new CEA link, to read and compare.'],
    admin: ['📝', 'admin', 'Admin', 'Record annual leave, absences and shift changes.'],
    // Operations: "The admin's tools." and no more (owner, 10 Dec 2026, "Only do A and B"): its line listed the sections —
    // the Daily Huddle and circulars, the weekly roster upload, staff sign-in accounts — that the page names, in group
    // labels, straight under it.
    ops: ['🔧', 'ops', 'Operations', 'The admin’s tools.'],
    // The Links Selector (owner, 9 Dec 2026: "Selector doesn't even have a heading"): today's names it in the masthead's
    // badge, Satin's masthead carries only its tile. Its line is its own sign-in words' first clause, either way round.
    selector: ['🗓️', 'selector', 'Links Selector', 'The new CEA link, month by month, as the Calendar shows your roster.'],
    // The Link Designer (owner, 9 Dec 2026: "apply the highly designed, highly polished satin design to the links
    // designer"): its line is the first sentence of its own "How the Link Designer works", shortened to the clause.
    links: ['📐', 'links', 'Link Designer', 'Design a link: the rota everyone works through in turn, one line a week.'],
});

/**
 * Open the page's sheet on its head, once. The tile says nothing a screen reader needs (the title does), so it is hidden.
 * @param {string} page a key of PAGE_HEADS
 * @param {Element|null} [into] where it leads — a card page's <main>; the Links Selector's sheet
 */
export function dressPageHead(page, into = document.querySelector('main')) {
    const main = into;
    const words = PAGE_HEADS[page];
    if (!main || !words) return;
    const [emoji, kind, name, fixedLine] = words;
    // A page whose line changes hands it over on <main> (New CEA Link, once a proposal is chosen: newlink-config.js →
    // pageLine); every other page's line is the fixed one above. A head already drawn follows it: Satin can draw the
    // head before the page's own script has said which proposal was chosen (satin-boot.js). The watcher observes no
    // attributes: the head follows on the page's next drawing, which comes with the line (newlink-app.js draws as it
    // sets it).
    const line = main.getAttribute('data-sp-line') || fixedLine;
    const drawn = main.querySelector(':scope > .sp-page-head .sp-door-line');
    if (drawn) {
        const want = line.replace(/ (\S+)$/, '\u00a0$1');
        if (drawn.textContent !== want) drawn.textContent = want;   // only on a change: the watch would see its own write
        return;
    }
    if (main.querySelector(':scope > .sp-page-head')) return;
    const tile = hide(el('span', 'sp-ptile', emoji));
    tile.dataset.page = kind;
    const head = el('div', 'sp-door-head sp-page-head');
    // The last two words held together: the line wraps plainly (as full as each line will go, in every engine), and
    // this keeps its last word from standing alone.
    head.append(tile, el('h2', 'sp-door-title', name), el('div', 'sp-door-line', line.replace(/ (\S+)$/, '\u00a0$1')));
    main.prepend(head);
}

/**
 * ADMIN'S TIPS IN SATIN'S WORDS (owner, 6 Dec 2026: "Approve the Tips wording changes"). Today's three lines describe
 * today's colours — a gold row, a gold edge, cream rows — which Satin does not draw; each is replaced only where the
 * design is worn. A line that is no longer there is left alone and said, never guessed at.
 */
export const SATIN_ADMIN_TIPS = /** @type {[string, string][]} */ ([
    ['The row turns <strong>gold</strong>, with a gold edge, to show it is ready to save;',
        'The row takes the colour of what it will become — teal for leave, and so on — to show it is ready to save;'],
    ['A ticked day with no type yet has the gold edge only, and saves nothing until it has one.',
        'A ticked day with no type yet is shaded lightly, and saves nothing until it has one.'],
    ['A row already carrying a change is <strong>cream</strong>. Saving over one replaces what was there, so check the cream rows before you save.',
        'A row already carrying a change shows <strong>Saved</strong> beside its date. Saving over one replaces what was there, so check those rows before you save.'],
]);

/**
 * Switch a page to Satin. Safe to call more than once; only the first does anything.
 * @param {'admin'|'settings'|'selector'|'newlink'|'trains'|'pay'|'ops'|'links'} page
 */
export function startSatinPage(page) {
    if (document.body.dataset.satinPage) return;
    document.body.classList.add(...(BODY[page] ?? []));
    document.body.dataset.satinPage = page;
    dressSubMasthead();
    chipsBesideTitlesOnResize();
    railWhenWide();
    if (['selector', 'pay', 'trains', 'newlink', 'admin', 'settings', 'ops'].includes(page)) startPrintMast();   // the pages Satin's paper heads
    if (page === 'admin') startAdmin();
    if (page === 'settings') startSettings();
    if (page === 'selector') startSelector();
    if (page === 'newlink') startNewlink();
    if (page === 'trains') startTrains();
    if (page === 'pay') startPay();
    if (page === 'ops') startOps();
    if (page === 'links') startLinks();
}

/**
 * THE LINKS SELECTOR'S TIPS IN SATIN'S WORDS (owner, 8 Dec 2026: "Make all three word changes"). Today's line names
 * "← Prev and Next →"; Satin's month arrows carry no words, so it names what the reader sees.
 */
export const SATIN_SELECTOR_TIPS = /** @type {[string, string][]} */ ([
    ['Swipe, or use ← Prev and Next →, or tap', 'Swipe, or use the ‹ › arrows beside the month, or tap'],
    ['<strong>With my roster</strong>', '<strong>With mine</strong>'],
]);

/**
 * The panel's other mentions of the bar's two renamed views (SELECTOR_BAR_WORDS), so it names each button as the bar
 * shows it. Only one of the panel's two versions is live — once a proposal is chosen there is no Compare all — so a
 * line not found here is expected and not reported.
 */
const SATIN_SELECTOR_TIPS_EITHER = /** @type {[string, string][]} */ ([
    ['<strong>Compare all</strong>', '<strong>Compare</strong>'],
    ['In Compare all and With my roster they are', 'In Compare and With mine they are'],
    ['In With my roster they are', 'In With mine they are'],
]);

/**
 * Replace today's words with Satin's, in a Tips object, wherever today's are still found.
 * @param {Record<string, { sections?: { items?: { html?: string }[] }[] }>} tips
 * @param {[string, string][]} [swaps] today's words and Satin's, in pairs
 * @param {string} [page] the page, named in the warning; empty where a line may rightly be absent
 */
export function satinTipWords(tips, swaps = SATIN_ADMIN_TIPS, page = 'Admin') {
    let missing = 0;
    for (const [was, now] of swaps) {
        let found = false;
        for (const card of Object.values(tips)) for (const section of card.sections ?? []) for (const item of section.items ?? []) {
            if (typeof item.html === 'string' && item.html.includes(was)) { item.html = item.html.replace(was, now); found = true; }
        }
        if (!found) missing++;
    }
    if (missing && page) console.warn(`[satin] ${missing} of ${page}'s Tips lines were not found; they keep today's words`);
}

/**
 * The Links Selector's ? panel in Satin's words. The page passes its own CARD_TIPS (the panel reads them each time it
 * opens), so this module never imports links-selector-tips.js: Admin loads it too, and must not reach a proposal.
 * @param {Record<string, { sections?: { items?: { html?: string }[] }[] }>} tips
 */
export function satinSelectorTipWords(tips) {
    satinTipWords(tips, SATIN_SELECTOR_TIPS, 'the Links Selector');
    satinTipWords(tips, SATIN_SELECTOR_TIPS_EITHER, '');
}

/**
 * NEW CEA LINK (owner, 8 Dec 2026: "Do your suggestions"): a card page, Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2,
 * newlink-satin.css for what only it has). Here, only what the stylesheet cannot do: the way to the Links Selector leads
 * with THAT page's tile, as the Selector's own note leads with this page's — on every draw, since the weeks' panel is
 * drawn again whenever another proposal is chosen.
 */
function startNewlink() {
    watch(() => {
        for (const icon of document.querySelectorAll('.nl-onward .nl-file-icon')) {
            icon.className = 'sp-ptile';
            /** @type {HTMLElement} */ (icon).dataset.page = 'selector';
        }
        dressPageHead('newlink');
        dressShared();
    });
}

/**
 * OPERATIONS (owner, 9 Dec 2026: "start satin design work in operations… highly designed. Cohesive. Consistent and
 * polished"): a card page, Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2; operations-satin.css for what only it has).
 * Here: the page's head, and each folded section's datum on its hint, as Pay and Settings.
 */
function startOps() {
    watch(() => { dressPageHead('ops'); chipsIntoHints(); dressShared(); });
}

/**
 * THE LINK DESIGNER (owner, 9 Dec 2026: "It must be an obvious improvement on the legacy links designer"): a card page,
 * Admin's recipe (SATIN_DESIGN_LANGUAGE.md §6.2; link-designer-satin.css for what only it has). Here: the page's head.
 */
function startLinks() {
    watch(() => { dressPageHead('links'); dressShared(); });
}

/**
 * TRAINS: a card page (trains-satin.css for what only it has). Only the shared dressing here — the countdown chip is
 * NOT moved into its hint, as Admin's datum is: trains-cards.js rewrites that hint's words on every redraw, which would
 * take a moved chip with them, so the stylesheet places it beside the hint instead.
 */
function startTrains() {
    watch(() => { dressPageHead('trains'); dressShared(); });
}

/**
 * PAY (owner, 9 Dec 2026: "Do all your recommendations"): a card page, Admin's recipe (paycalc-satin.css for what only it
 * has). Here: the page's head; each folded section's datum on its hint; and the payslip's title without its number,
 * its month short (`shortMonth`) —
 * "● Paid 20 November 2026 · P36" took two lines between the arrows at 375px, and the grey chip under it already says
 * "P36". Only the shown face changes: the options, which the list and a screen reader read, keep their whole words.
 */
function startPay() {
    watch(() => {
        dressPageHead('pay');
        chipsIntoHints();
        const face = document.querySelector('#periodSelectTrigger .fieldpick-face');
        const text = face?.textContent ?? '';
        if (face && / · P\d+$/.test(text)) face.textContent = text.replace(/ · P\d+$/, '');
        // No ● in the title (owner, 10 Dec 2026: "The date reads differently in admin to pay"): Admin's week says "now" on
        // the line beneath it — "● This week" — so the payslip does too, "● This pay period" (livery-pay-satin.css). The
        // list keeps its ●, where it picks one payslip out of thirteen.
        if (face && (face.textContent ?? '').startsWith('● ')) face.textContent = (face.textContent ?? '').slice(2);
        if (face) shortMonth(face);
        // ITS SPOKEN NAME FOLLOWS ITS FACE (WCAG 2.5.3, the review of 10 Dec 2026): select-sheet.js names the trigger by the
        // option's whole words, so a voice-control user saying "Paid 20 Nov 2026" matched nothing. The period's number
        // follows, as the chip under it shows.
        const trigger = face?.closest('button');
        if (face && trigger) {
            const said = trigger.getAttribute('aria-label') ?? '';
            const title = said.includes('. ') ? said.slice(0, said.indexOf('. ')) : 'Pay period';
            const sel = /** @type {HTMLSelectElement|null} */ (document.getElementById('periodSelect'));
            const num = (sel?.selectedOptions[0]?.textContent ?? '').match(/· (P\d+)$/)?.[1];
            const want = `${title}. ${face.textContent}${num ? `, ${num}` : ''}`;
            if (said !== want) trigger.setAttribute('aria-label', want);
        }
        // The payslip's hours, under it, the same: "Hours worked 15 November – 12 December 2026" left "2026" alone on a line.
        const range = document.getElementById('pmRange');
        if (range) shortMonth(range);
        // The ● marks the payslip being paid now in the picker's list: gold's ink, a span of its own, never ::first-letter
        // — that turned the P of "Paid" gold on every other payslip.
        for (const n of document.querySelectorAll('.picker-opt-name')) nowDot(n);
        dressPayPeriodLine();
        dressShared();
    });
}

const MONTH_SHORT = /\b(January|February|March|April|June|July|August|September|October|November|December)\b/g;
/**
 * The payslip's title with its month short — "Paid 18 Dec 2026" — as every Satin heading between arrows has it
 * ("7–13 Feb", "6–12 Dec 2026"). In full, "● Paid 18 December 2026" took two lines between the arrows on a 352px phone,
 * where today's one line held it (owner's screenshot, 9 Dec 2026). Only the face: the list keeps the whole date.
 * Text nodes only, so the ●'s own span is never rewritten. @param {Element} face
 */
function shortMonth(face) {
    for (const t of face.childNodes) {
        if (t.nodeType !== 3) continue;
        const short = (t.textContent ?? '').replace(MONTH_SHORT, m => m.slice(0, 3));
        if (short !== t.textContent) t.textContent = short;   // only on a change: the watch would see its own write
    }
}

/** Wrap a leading "● " in its own span, once. @param {Element} n */
function nowDot(n) {
    const first = n.firstChild;
    if (!first || first.nodeType !== 3 || !(first.textContent ?? '').startsWith('● ')) return;
    first.textContent = (first.textContent ?? '').slice(1);   // keeps the space: the words still read "● Paid …"
    n.prepend(hide(el('span', 'sp-now-dot', '●')));
}

/**
 * The payslip's quiet line: how often Chiltern pays, then — once you have paged away from today's payslip — the pin
 * back to it, as Admin's week has "This week" beneath its arrows. Today the pin stood alone under the right arrow.
 */
function dressPayPeriodLine() {
    const box = document.querySelector('.period-controls');
    const hint = box?.querySelector('.period-hint');
    const pin = document.getElementById('todayPeriodBtn');
    if (!box || !hint || !pin || hint.parentElement?.classList.contains('sp-sub')) return;
    // ITS NAME SAYS WHAT IT SHOWS (WCAG 2.5.3, the Satin check of 11 Dec 2026): Satin writes "Back to this pay period" on
    // the pin (livery-pay-satin.css), where today's design shows 📍 alone and names it "Jump to today's payslip".
    pin.setAttribute('aria-label', 'Back to this pay period');
    const line = el('div', 'sp-sub');
    hint.before(line);
    line.append(hint, pin);
}

/** ADMIN: who joins the week's quiet line; today's date in the navy pill; each folded section's datum on its hint. */
function startAdmin() {
    // The same module instance Admin's Tips panel reads (admin-app.js imports it), so the words change where they show.
    import('./admin-tips.js').then(m => satinTipWords(m.CARD_TIPS)).catch(err => console.warn('[satin] Admin Tips words:', err));
    // The heading sticks for a manager; a hairline marks it only while it is stuck.
    const sel = document.querySelector('.selectors');
    if (sel) {
        const mark = el('div', 'sp-stick-mark');
        sel.before(mark);
        new IntersectionObserver(([e]) => sel.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(mark);
    }
    foldBulkBar();
    watch(() => { dressPageHead('admin'); dressWeekNav(); dressToday(); chipsIntoHints(); dressShared(); });
}

/**
 * MANY DAYS AT ONCE FOLDS ON A COMPUTER (owner, 10 Dec 2026, the laptop audit: at 1280×650 the panel filled most of the
 * first screen and two days of the week showed under it — "Fold on computers"). Its title becomes a button that folds
 * and opens it, folded when the page opens 1024px wide or more, open on a phone. Satin only: today's design keeps the
 * open panel, as do its tests. The panel's own controls are untouched — folded, they are only out of sight, and
 * admin-week-editor.js still shows and hides the whole panel as it always has.
 * @param {Window} [win]
 */
export function foldBulkBar(win = window) {
    const bar = win.document.getElementById('bulkBar');
    const label = bar?.querySelector(':scope > .bulk-bar-label');
    if (!bar || !label || label.tagName === 'BUTTON') return;
    const btn = win.document.createElement('button');
    btn.type = 'button';
    btn.id = 'bulkBarToggle';
    btn.className = 'bulk-bar-label sp-bulk-toggle';
    btn.textContent = label.textContent ?? '';
    label.replaceWith(btn);
    const set = (/** @type {boolean} */ folded) => {
        bar.classList.toggle('sp-folded', folded);
        btn.setAttribute('aria-expanded', String(!folded));
    };
    set(!!win.matchMedia?.('(min-width: 1024px)').matches);
    btn.addEventListener('click', () => set(!bar.classList.contains('sp-folded')));
}

/**
 * Who joins the week's quiet line, under the arrows: the name's picker, its select and Today. Asked on every pass, not
 * once, because the picker's button is drawn after the page signs in (select-sheet.js), and Satin starts before that
 * so the sign-in screen wears it too. Only moved when the line is not already in order, so a focused control stays put.
 */
function dressWeekNav() {
    const nav = document.querySelector('.week-nav');
    if (!nav) return;
    let sub = nav.querySelector(':scope > .sp-sub');
    if (!sub) { sub = el('div', 'sp-sub'); nav.append(sub); }
    // ITS NAME SAYS WHAT IT SHOWS (WCAG 2.5.3, the Satin check of 11 Dec 2026): Satin writes "Back to this week", or
    // "This week" while it is, where today's design writes "Today" (livery-admin-satin.css); both are in this name.
    const today = document.getElementById('thisWeekBtn');
    if (today && today.getAttribute('aria-label') !== 'Back to this week') today.setAttribute('aria-label', 'Back to this week');
    const want = [document.getElementById('fieldMemberTrigger'), document.getElementById('fieldMember'), today].filter(e => !!e);
    const have = [...sub.children];
    if (want.length !== have.length || want.some((e, i) => e !== have[i])) sub.append(...want);
}

/** Today's date in the week grid: its number in the navy pill, as the month's cell and Team's day head draw it. */
function dressToday() {
    const date = document.querySelector('.day-row.today .day-date');
    if (!date || date.querySelector('.sp-today-num')) return;
    const txt = [...date.childNodes].find(n => n.nodeType === 3 && /\d/.test(n.textContent ?? ''));
    if (!txt) return;
    const [num, ...rest] = (txt.textContent ?? '').trim().split(' ');
    txt.replaceWith(el('span', 'sp-today-num', num), ' ' + rest.join(' '));
}

/** SETTINGS: each folded section's datum on its hint; the page one sheet; Your data under Your account. */
function startSettings() {
    document.querySelector('main.app')?.classList.add('sp-sheet');
    watch(() => { dressPageHead('settings'); chipsIntoHints(); dressShared(); yourDataUnderAccount(); });
}

/**
 * YOUR DATA STANDS UNDER YOUR ACCOUNT (owner, 10 Dec 2026, option A). On a computer Settings is two equal columns
 * (livery-settings-satin.css); with Your data in the right-hand one, under This device, a set-up account — its
 * sections folded — had 163px on the left and 344px on the right. Under Your account the two stand 263 / 186. On a
 * phone the order becomes Your account, Your data, This device: the member's own things, then this phone's. Today's
 * design keeps its order, so the move is the dress's, not the page's. Moved only when not already there, so a focused
 * control is never moved under the reader.
 */
function yourDataUnderAccount() {
    const main = document.querySelector('.col-main');
    const label = document.getElementById('payDataLabel'), card = document.getElementById('payDataCard');
    if (!main || !label || !card) return;
    if (label.parentElement === main && label.nextElementSibling === card && main.lastElementChild === card) return;
    main.append(label, card);
}

/** The width from which the Selector's controls are a row in the page, not the floating bar. */
export const SELECTOR_ROW_QUERY = '(min-width: 1024px)';

/**
 * THE SELECTOR'S CONTROLS IN THE PAGE ON A COMPUTER (owner, 10 Dec 2026: "Do it", approving the prototype). On a phone
 * Start and the four views are the floating bar, where a thumb is. From 1024px — where the Calendar's month and Admin's
 * panel take their computer layout (livery-desk-satin.css) — the bar is a row in the sheet, straight under the
 * proposal and week pickers and above the grid: Start the quiet act on its own, the views one segmented track. Laid
 * over the grid, the bar covered the week under it (17–23 January at 1366 × 768); in the page, the duties get the
 * screen to themselves. The same element moves, so every listener, name and state goes with it; the window can be
 * narrowed or widened, so it moves back.
 * @param {HTMLElement} bar the bar Satin built (`.sp-selbar`)
 * @param {HTMLElement} controls the pickers' block, `#selectorControls`
 * @param {Window} [win]
 */
export function placeSelectorBar(bar, controls, win = window) {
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
 * THE LINKS SELECTOR (SATIN_DESIGN_LANGUAGE.md §6.4): one sheet between the masthead and a bar; the note's way onward a
 * row with its page's tile; the proposal and the week as two labelled rows (today's labels, shown); the arrows beside
 * the month; Start and the four views in the bar. A refusal page has no controls, and only its card is dressed.
 */
function startSelector() {
    const $ = (/** @type {string} */ id) => document.getElementById(id);
    const controls = $('selectorControls');
    const prev = $('prevMonth'), next = $('nextMonth'), start = $('selectorStartBtn');
    const lastFocus = { el: /** @type {Element|null} */ (null) };
    /** The page's controls, dressed once, the first pass they are on screen: the sign-in screen comes first. */
    const dressControls = () => {
        // `isConnected`: a refusal (links-selector-app.js → showNotForYou) removes the controls after Satin has found them,
        // and puts its card where the month goes — moved against a node no longer in the page, the dress threw and never
        // ran again (the Satin check, 11 Dec 2026).
        if (!controls?.isConnected || controls.hidden || !prev || !next || !start || controls.dataset.satin) return;
        // Not before the page has drawn its first month. Satin can now start before the page's own script
        // (satin-boot.js), and the Selector finds its arrows and Start by id as it wires them: taken out of the page
        // here first, they were not there to be found, and the Selector stopped. It draws the month only once all are
        // wired (runSelector → render), so a drawn month means they have been.
        if (!document.getElementById('calendarDisplay')?.childElementCount) return;
        controls.dataset.satin = '1';
        const container = /** @type {HTMLElement} */ (document.querySelector('.container'));
        const note = $('selectorNoteBox'), linkNote = $('selectorLinkNote');
        if (note) container.insertBefore(note, controls);
        if (linkNote) container.insertBefore(linkNote, controls);
        prev.textContent = '‹';
        next.textContent = '›';
        const pair = el('div', 'sp-choice');
        for (const g of controls.querySelectorAll('.control-group--stacked')) {
            const label = g.querySelector('label');
            label?.classList.remove('visually-hidden');
            const shorter = label && SELECTOR_LABEL_WORDS[(label.textContent ?? '').trim()];
            if (label && shorter) label.textContent = shorter;
            pair.append(g);
        }
        const views = ['selectorViewMonth', 'selectorViewYear', 'selectorViewCompare', 'selectorViewMine'].map(id => $(id));
        controls.replaceChildren(pair);
        const onward = $('selectorOnward')?.querySelector('.selector-onward-icon');
        if (onward instanceof HTMLElement && !onward.classList.contains('sp-ptile')) { onward.classList.add('sp-ptile'); onward.dataset.page = 'newlink'; }
        // The bar: Start (an act), a hairline, then the four views (a choice). Start leaves the gold Today class.
        const bar = el('nav', 'sp-bar sp-selbar');
        bar.setAttribute('aria-label', 'Links Selector views');
        const flag = start.firstElementChild;
        if (flag) { flag.textContent = '🚩'; flag.className = 'btn-ico'; }
        start.classList.replace('today-btn', 'sp-start');
        bar.append(start);
        const ICONS = ['📅', '🗓️', '⚖️', '👤'];
        // The four views are ONE choice, so they are one group ("View"). On a phone the group draws nothing of its own
        // (`display: contents`): its buttons stand in the bar as before. On a computer it is the segmented track.
        const group = el('div', 'sp-selviews');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', 'View');
        views.forEach((b, i) => {
            if (!b) return;
            const word = (b.textContent ?? '').trim();
            const [shown, spoken] = SELECTOR_BAR_WORDS[word] ?? [word, word];
            b.replaceChildren(hide(el('span', 'btn-ico', ICONS[i])), el('span', '', shown));
            if (spoken !== shown) b.setAttribute('aria-label', spoken);
            group.append(b);
        });
        bar.append(group);
        const sheet = el('div', 'sp-sheet');
        container.insertBefore(sheet, note ?? controls);
        for (const part of [note, linkNote, controls, $('calendarDisplay'), $('calendarLegend')]) if (part) sheet.append(part);
        // PAPER'S HEADING STAYS FIRST (the Satin check, 11 Dec 2026): the printed "Marylebone Roster — Links Selector"
        // and the chosen proposal sat after the controls in the page; left where it was, the sheet's move put it after
        // the month and the key, and a printout ended with its own heading. It goes in first; the screen's head
        // (dressPageHead, hidden on paper) goes in front of it.
        const printHead = $('selectorPrintHead');
        if (printHead) sheet.prepend(printHead);
        dressPageHead('selector', sheet);
        // Placed once the sheet holds the pickers: on a computer the bar goes straight under them, inside it.
        placeSelectorBar(bar, controls);
        document.addEventListener('focusin', e => { lastFocus.el = /** @type {Element} */ (e.target); });
    };
    watch(() => {
        dressControls();
        if (controls?.dataset.satin) {
            dressMonthPanels({ prev, next, lastFocus });
            dressCells(document.getElementById('calendarDisplay'));
            dressTotals();
            dressCompareTimes();
        }
        dressSelectorDaySheet();
        dressAboutTips();
        dressShared();
    });
}

/** About's Tips name the two renamed views as the bar shows them (its words are set late once a link is chosen). */
function dressAboutTips() {
    for (const [id, was] of /** @type {[string, string][]} */ ([['selectorTipCompare', 'Compare all '], ['selectorTipMine', 'With my roster ']])) {
        const words = document.getElementById(id)?.firstElementChild;
        const text = words?.textContent ?? '';
        if (words && text.startsWith(was)) words.textContent = SELECTOR_BAR_WORDS[was.trim()][0] + text.slice(was.length - 1);
    }
}

/**
 * The bar's words, shorter for its narrow columns so every one keeps to one line (owner, 8 Dec 2026: "Make all three
 * word changes"): [shown, spoken]. What is spoken STARTS with what is shown (WCAG 2.5.3, Label in Name), so a reader
 * who says "Compare" or "With mine" to voice control presses the button, and a screen reader still hears the whole idea.
 */
const SELECTOR_BAR_WORDS = /** @type {Record<string, [string, string]>} */ ({
    'Compare all': ['Compare', 'Compare all'],
    'With my roster': ['With mine', 'With mine: my roster beside the proposal'],
});

/** The choice's labels, shown in Satin (today's are hidden), in the owner's shorter words (8 Dec 2026). */
const SELECTOR_LABEL_WORDS = /** @type {Record<string, string>} */ ({
    'The week you start on': 'You start on',
});

/**
 * Compare all and With my roster: a time too wide for its column stands START OVER END, as a day in the month draws it —
 * never broken at its dash (links-selector-render.js keeps it whole). Its parts are spans here; whether they stack is a
 * container query in em (links-selector-satin.css), so a time that fits stays on one line, as today's does. The cell
 * names its day in its own label, so nothing is lost to a screen reader. (The Links Selector pass, 8 Dec 2026: at
 * 1.3x text, and with three columns on a 320px phone, "15:15-23:25" ran out of its cell into the next.)
 */
function dressCompareTimes() {
    for (const t of document.querySelectorAll('.cmp-table .cmp-time:not(.sp-split)')) {
        const m = (t.textContent ?? '').trim().match(/^(\d\d:\d\d)-(\d\d:\d\d)$/);
        if (!m) continue;
        t.classList.add('sp-split');
        t.replaceChildren(el('span', 'sp-t1', m[1]), el('span', 'sp-dash', '-'), el('span', 'sp-t2', m[2]));
    }
}

/** What a month adds up to: each count a figure over its word ("9" / "earlies"). */
function dressTotals() {
    for (const t of document.querySelectorAll('.sel-total > span:last-child:not(.sp-split)')) {
        const m = (t.textContent ?? '').trim().match(/^(\d+)\s+(.*)$/);
        if (!m) continue;
        t.classList.add('sp-split');
        t.replaceChildren(el('b', 'sp-n', m[1]), ' ', el('span', 'sp-l', m[2]));
    }
}

/** The day sheet: the tapped day's kind (daySheetKind: the cell's class, or the sheet's words with no cell open). */
function dressSelectorDaySheet() {
    const sheet = document.getElementById('dayDetailContent');
    if (!sheet) return;
    const kind = daySheetKind(document.querySelector('.dd-open-day'), document.getElementById('dayDetailShiftWords')?.textContent ?? '');
    if (sheet.dataset.kind !== kind) sheet.dataset.kind = kind;
}
