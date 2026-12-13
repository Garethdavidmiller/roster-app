// @ts-check
/**
 * satin-dress-admin.js — Satin's DRESS for Admin: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('admin')`); its rules are shared-satin.css, which carries the card pages' recipe (design/satin/shared/cards.css) and, joined after
 * it, Admin's own (design/satin/admin/screen.css).
 *
 * TRANSITIONAL: when Admin moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { el, watch, chipsIntoHints, dressShared, dressPageHead, satinTipWords } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
const HEAD = /** @type {[string, string, string, string]} */ (['📝', 'admin', 'Admin', 'Record annual leave, absences and shift changes.']);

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
    // Satin names the button by what it does (design/satin/admin/screen.css → #thisWeekBtn): the tip names it the same.
    ['<strong>📍 Today</strong> brings you back to this week.',
        '<strong>📍 Back to this week</strong> returns you to the current week.'],
]);

/** ADMIN: who joins the week's quiet line; today's date in the navy pill; each folded section's datum on its hint. */
export function start() {
    // The same module instance Admin's Tips panel reads (admin-app.js imports it), so the words change where they show.
    import('./admin-tips.js').then(m => satinTipWords(m.CARD_TIPS, SATIN_ADMIN_TIPS, 'Admin')).catch(err => console.warn('[satin] Admin Tips words:', err));
    // The heading sticks for a manager; a hairline marks it only while it is stuck.
    const sel = document.querySelector('.selectors');
    if (sel) {
        const mark = el('div', 'sp-stick-mark');
        sel.before(mark);
        new IntersectionObserver(([e]) => sel.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0)).observe(mark);
    }
    foldBulkBar();
    watch(() => { dressPageHead(HEAD); dressWeekNav(); dressToday(); chipsIntoHints(); dressShared(); });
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
    const nav = /** @type {HTMLElement|null} */ (document.querySelector('.week-nav'));
    if (!nav) return;
    let sub = /** @type {HTMLElement|null} */ (nav.querySelector(':scope > .sp-sub'));
    if (!sub) { sub = el('div', 'sp-sub'); nav.append(sub); }
    // ITS NAME SAYS WHAT IT SHOWS (WCAG 2.5.3, the Satin check of 11 Dec 2026): Satin writes "Back to this week", or
    // "This week" while it is, where today's design writes "Today" (design/satin/admin/screen.css); both are in this name.
    const today = document.getElementById('thisWeekBtn');
    if (today && today.getAttribute('aria-label') !== 'Back to this week') today.setAttribute('aria-label', 'Back to this week');
    const want = [document.getElementById('fieldMemberTrigger'), document.getElementById('fieldMember'), today].filter(e => !!e);
    const have = [...sub.children];
    if (want.length !== have.length || want.some((e, i) => e !== have[i])) sub.append(...want);
    fitWeekLine(nav, sub);
    if (!nav.dataset.spFit) {
        nav.dataset.spFit = '1';
        // A rotation, the window, or larger text changes the room; a name or "Back to this week" changes the need, and
        // reaches here through `watch` (its text is a DOM change).
        new ResizeObserver(() => fitWeekLine(nav, /** @type {HTMLElement} */ (nav.querySelector(':scope > .sp-sub')))).observe(nav);
    }
}

/**
 * THE NAME AND "THIS WEEK" SHARE ONE LINE (owner, 12 Dec 2026: "Other names in admin sit on the same line as this week.
 * It looks better"). Between the arrows a long name and its "● This week" did not fit (measured: a 23-letter name needs
 * ~306px where a 412px phone leaves ~286), so the line wrapped. When they will not fit there, the line takes the card's
 * whole width UNDER the arrows (`sp-sub--wide`; the arrows then stand beside the date alone), where they do. Only if
 * even that is too narrow does the line wrap (design/satin/admin/screen.css, "never squeezed").
 *
 * The NEED is measured in one line whatever the mode (`sp-measuring` unwraps it for one read), so the two modes cannot
 * flip each other: the answer depends on the name, the words and the room between the arrows, never on the layout it
 * chooses.
 * @param {HTMLElement} nav @param {HTMLElement|null} sub
 */
function fitWeekLine(nav, sub) {
    if (!sub) return;
    const prev = document.getElementById('prevWeekBtn'), next = document.getElementById('nextWeekBtn');
    if (!prev || !next || !nav.clientWidth) return;
    nav.classList.add('sp-measuring');
    const shown = [...sub.children].filter(c => c instanceof HTMLElement && c.offsetParent !== null);
    const gap = parseFloat(getComputedStyle(sub).columnGap) || 0;
    const need = shown.reduce((w, c) => w + c.getBoundingClientRect().width, 0) + gap * Math.max(0, shown.length - 1);
    nav.classList.remove('sp-measuring');
    const colGap = parseFloat(getComputedStyle(nav).columnGap) || 0;
    const room = nav.clientWidth - prev.offsetWidth - next.offsetWidth - 2 * colGap;
    nav.classList.toggle('sp-sub--wide', need > room + 0.5);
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
