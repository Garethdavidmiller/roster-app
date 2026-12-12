// @ts-check
/**
 * satin-dress-links-selector.js — Satin's DRESS for the Links Selector: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('selector')`); its rules are index-satin.css (the Calendar's month, which it shares) and links-selector-satin.css (design/satin/links-selector/screen.css).
 *
 * TRANSITIONAL: when the Links Selector moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { el, hide, watch, dressShared, dressMonthPanels, dressCells, daySheetKind, dressPageHead, satinTipWords } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the Calendar's month recipe (the Selector draws months), then its own. */
export const BODY = ['satinpage', 'satinsel', 'satinday', 'satinmast', 'satinnav', 'satinteam', 'spbar'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
// The Links Selector (owner, 9 Dec 2026: "Selector doesn't even have a heading"): today's names it in the masthead's
// badge, Satin's masthead carries only its tile. Its line is its own sign-in words' first clause, either way round.
const HEAD = /** @type {[string, string, string, string]} */ (['🗓️', 'selector', 'Links Selector', 'The new CEA link, month by month, as the Calendar shows your roster.']);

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
 * The Links Selector's ? panel in Satin's words. The page passes its own CARD_TIPS (the panel reads them each time it
 * opens), so this module never imports links-selector-tips.js: Admin loads it too, and must not reach a proposal.
 * @param {Record<string, { sections?: { items?: { html?: string }[] }[] }>} tips
 */
export function satinSelectorTipWords(tips) {
    satinTipWords(tips, SATIN_SELECTOR_TIPS, 'the Links Selector');
    satinTipWords(tips, SATIN_SELECTOR_TIPS_EITHER);
}

/** The width from which the Selector's controls are a row in the page, not the floating bar. */
export const SELECTOR_ROW_QUERY = '(min-width: 1024px)';

/**
 * THE SELECTOR'S CONTROLS IN THE PAGE ON A COMPUTER (owner, 10 Dec 2026: "Do it", approving the prototype). On a phone
 * Start and the four views are the floating bar, where a thumb is. From 1024px — where the Calendar's month and Admin's
 * panel take their computer layout (design/satin/shared/desk.css) — the bar is a row in the sheet, straight under the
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
export function start() {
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
        dressPageHead(HEAD, sheet);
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
