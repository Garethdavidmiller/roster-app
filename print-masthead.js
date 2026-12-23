// @ts-check
/**
 * print-masthead.js — the masthead every app printout opens with (owner decision), so a roster, a team week and a pay
 * estimate laid side by side read as papers from the same app (SATIN_DESIGN_LANGUAGE.md §6.12; the end of
 * shared-cards.css draws it, in print only):
 *
 *     MARYLEBONE ROSTER · <the tool>                       Printed Fri 11 December 2026 · 09:00
 *     <whose / what it is>                                  ← the title
 *     <which month, week, period or proposal>               ← the context line
 *
 * IT SAYS NOTHING THE PAGE DOES NOT: every word is read from what the page already stamps for its own printout (the
 * Calendar's `data-member-name` and `data-print-date`, Team View's print header, the Selector's print line, Pay's
 * `data-print-line`) or from the page's own head. Only New CEA Link, which printed no time, gets one made here.
 *
 * BUILT AT LOAD AND KEPT CURRENT, NEVER ONLY AT `beforeprint`: Safari fires no `beforeprint` for AirPrint (CLAUDE.md, the
 * iOS hazards), so a masthead built only then would be missing from exactly the phones that print that way. It is
 * rebuilt whenever what it reads changes (one rebuild a frame), and again at `beforeprint` where that fires.
 *
 * `hidden` on screen; only the print block shows it. Started by page-shell.js on every app page.
 */
import { printedStamp, formatClock } from './date-format.js';

/** @param {Element|null|undefined} e */
const words = (e) => (e?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** "Printed Fri 11 December 2026 · 09:00", the app's own wording for the stamp. */
const stampNow = () => { const now = new Date(); return printedStamp(now, formatClock(now)); };

/** "…· Printed Wed 15 July 2026 · 09:00" → what comes before, and the stamp. @param {string} s */
function splitPrinted(s) {
    const i = s.indexOf('Printed ');
    return i < 0 ? { before: s, printed: '' } : { before: s.slice(0, i).replace(/[\s·]+$/, ''), printed: s.slice(i) };
}

/**
 * What this page's printout is, read from the page (e2e/print.spec.js and e2e/links-selector.spec.js read the result).
 * @param {Document} [doc]
 * @returns {{ tool: string, title: string, sub: string, printed: string } | null} null where no masthead prints
 */
function printDocument(doc = document) {
    const b = doc.body;
    if (b.classList.contains('satinsel')) {   // before the Calendar: the Selector wears .satinpage too
        const { before, printed } = splitPrinted(words(doc.getElementById('selectorPrintChoice')));
        // "Balanced V6 (MB-26-V6 · 1818a1c2), the year 2027 · …": the name, then the reference and the rest (leading
        // separators dropped). Compare names no proposal, so its first phrase is the title and the rest the line beneath.
        const m = before.match(/^([^(]+)\(([^)]*)\)[\s,·]*(.*)$/);
        if (m) return { tool: 'Links Selector', title: m[1].trim(), sub: [m[2], m[3]].filter(Boolean).join(' · '), printed };
        const [title, ...rest] = before.split(' · ');
        return { tool: 'Links Selector', title: title.trim(), sub: rest.join(' · '), printed };
    }
    if (b.classList.contains('satinpage')) {
        const header = doc.querySelector('.header');
        const printed = header?.getAttribute('data-print-date') || stampNow();
        if (b.classList.contains('team-view-active')) {
            const parts = words(doc.querySelector('.tv-print-header')).split('·').map(s => s.trim()).filter(Boolean);
            return { tool: 'Team week', title: parts[2] || 'Team week', sub: parts[1] || '', printed };
        }
        // A LOCKED page heads its sheet with nobody: the header carries the member last chosen on this device
        // (calendar-app.js, stampPrintDate), and `calendar-unlocked` is the grant's (calendar-access.js).
        const member = b.classList.contains('calendar-unlocked') ? header?.getAttribute('data-member-name') : '';
        return { tool: 'Roster', title: member || 'Calendar', sub: words(doc.querySelector('.week-info-text')), printed };
    }
    // Admin, Settings and Operations print a note, not the page (`.print-notice`; the end of shared-cards.css): the masthead
    // names the page, and the note says the rest.
    const notice = doc.querySelector('body > .print-notice');
    if (notice && b.classList.contains('satinadmin')) {
        return { tool: '', title: words(notice.querySelector('.print-notice-page')), sub: '', printed: stampNow() };
    }
    if (b.classList.contains('satinpay')) {
        const { before, printed } = splitPrinted(doc.querySelector('.app-header')?.getAttribute('data-print-line') || '');
        return { tool: 'Pay Calculator', title: 'Pay estimate', sub: before, printed: printed || stampNow() };
    }
    if (b.classList.contains('satinnewlink')) {
        const head = doc.querySelector('.sp-page-head'), tool = 'New CEA Link';
        return { tool, title: words(head?.querySelector('.sp-door-title')) || tool, sub: words(head?.querySelector('.sp-door-line')), printed: stampNow() };
    }
    return null;
}

/** @param {string} tag @param {string} cls @param {string} [text] */
function el(tag, cls, text) {
    const e = document.createElement(tag);
    e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
}

/** Build the masthead, or bring it up to date. Idempotent. */
function build() {
    const doc = printDocument();
    let mast = /** @type {HTMLElement|null} */ (document.querySelector('.pr-mast'));
    if (!doc) { mast?.remove(); return; }
    if (!mast) {
        mast = el('div', 'pr-mast');
        mast.hidden = true;
        mast.setAttribute('aria-hidden', 'true');   // the page already says every word of it
        const kicker = el('div', 'pr-kicker');
        const icon = /** @type {HTMLImageElement} */ (el('img', 'pr-icon'));
        icon.src = './icon-v2-192.png';
        icon.alt = '';
        kicker.append(icon, el('span', 'pr-app', 'Marylebone Roster'), el('span', 'pr-tool'));
        mast.append(kicker, el('div', 'pr-printed'), el('div', 'pr-title'), el('div', 'pr-sub'));
    }
    for (const [cls, v] of /** @type {[string, string][]} */ ([['pr-tool', doc.tool], ['pr-printed', doc.printed], ['pr-title', doc.title], ['pr-sub', doc.sub]])) {
        const part = /** @type {HTMLElement} */ (mast.querySelector('.' + cls));
        if (part.textContent !== v) part.textContent = v;
        // Only a CHANGE is written: setting `hidden` to what it already is still counts as one, and woke the pill check
        // (`chipsBesideTitlesOnResize`), whose class changes woke this. Admin, Settings and Operations, whose masthead has
        // empty parts, ran that circle every frame for as long as they stood open (whole-app audit, 22 Dec 2026).
        if (part.hidden !== !v) part.hidden = !v;
    }
    // First in the sheet's flow: a page's printed note, else the Calendar's and the Selector's print container, else the body.
    const host = document.querySelector('body > .print-notice') ?? document.querySelector('body > .container') ?? document.body;
    if (host.firstElementChild !== mast) host.prepend(mast);
}

/** Build it, and never let a printout's heading break the page. */
const rebuild = () => { try { build(); } catch (err) { console.error('[print-masthead] could not build:', err); } };

/**
 * Bring the printed masthead up to date NOW, where this page started one — for a page that has just written what it reads
 * (links-selector-app.js stamps the print time in its own `beforeprint`, which may run after the one below, and the
 * observer's rebuild waits a frame the print snapshot does not). A page with no masthead is left alone.
 */
export function refreshPrintMasthead() {
    if (!document.body.dataset.printMast) return;
    rebuild();
}

/** Start the printed masthead on this page: built now, kept current, and rebuilt at `beforeprint`. */
export function startPrintMasthead() {
    if (document.body.dataset.printMast) return;
    document.body.dataset.printMast = '1';
    let queued = false;
    const seen = new MutationObserver(() => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
            queued = false;
            seen.disconnect();   // its own writes are not news
            rebuild();
            observe();
        });
    });
    const observe = () => seen.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['class', 'data-print-date', 'data-member-name', 'data-print-line'] });
    rebuild();
    observe();
    window.addEventListener('beforeprint', () => { rebuild(); });
}
