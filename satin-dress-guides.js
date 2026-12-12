// @ts-check
/**
 * satin-dress-guides.js — THE NEW DESIGN (Satin) on the five guides, on every device that has not turned it off (satin-flag.js).
 * Loaded as a module by every guide page, first among its scripts; where the design is off it does nothing at all.
 *
 * Owns: the `satinguide` body class that switches guide-satin.css on (its rules re-point guide-shell.css's own
 * colour names, and match nothing without the class), and the masthead and door the design gives a guide, as the
 * prototype photographed them (experiments/livery/guidessatin.spec.mjs):
 *   · the pinned bar becomes the app's masthead — back as ‹, the app's tile and name, and the guide's own tile;
 *   · the guide's title moves into the sheet as its head — its tile, the title, the question it answers (the menu's own
 *     line for it, `NAV_GUIDES` `sub` in nav-destinations.js, so the two never say different things), and PDF.
 *
 * THE RULE THAT KEEPS IT SAFE, as on every Satin page: it MOVES the guide's own back link, title and PDF button, never
 * replaces one, so guide-back.js's rewritten href, guide-print.js's handler and each control's label all survive. What
 * it adds is `aria-hidden`, but for the door's question line and its landmark, which are read. PRINT keeps the guide's
 * own banner: guide-satin.css is screen-only, and a copy of the title block as authored stays in the header for paper
 * (`.sp-gprint`, guide-shell.css → Print) — the Railcard, Rangers and FIP guides print the header as their title
 * banner, and without it they printed "Marylebone Roster" over a full-size icon.
 */
import { satinWanted, emojiOnWindows } from './satin-flag.js';
import { NAV_GUIDES } from './nav-destinations.js';

/**
 * Dress this guide in Satin, if this device wants it. Exported so a test can call it on a stub document.
 * @param {Document} doc
 * @param {boolean} [wanted]
 * @returns {boolean} whether the guide was dressed
 */
export function startSatinGuide(doc = document, wanted = satinWanted()) {
    if (!wanted || doc.body.classList.contains('satinguide')) return false;
    const hdr = doc.querySelector('.page-header');
    const back = hdr?.querySelector('.btn-back');
    const h1 = hdr?.querySelector('h1');
    const pdf = hdr?.querySelector('.btn-pdf');
    doc.body.classList.add('satinguide');
    emojiOnWindows(doc);
    if (!hdr || !back || !h1 || !pdf) return true;   // the colours alone; a guide without this shape keeps its header

    // PAPER KEEPS THE GUIDE'S OWN BANNER (the Satin check, 11 Dec 2026): copied before the title moves, with its emoji and
    // its sub-line, ids removed and hidden from screen readers; guide-shell.css shows it in print only, where it takes
    // the masthead's place.
    const titleBlock = h1.parentElement && h1.parentElement !== hdr ? h1.parentElement : h1;
    const printCopy = /** @type {HTMLElement} */ (titleBlock.cloneNode(true));
    printCopy.classList.add('sp-gprint');
    printCopy.setAttribute('aria-hidden', 'true');
    for (const e of [printCopy, ...printCopy.querySelectorAll('[id]')]) e.removeAttribute('id');

    const file = (doc.location?.pathname ?? '').split('/').pop() ?? '';
    const guide = NAV_GUIDES.find(g => g.url === `./${file}`);
    const mark = h1.querySelector('[aria-hidden]');
    const glyph = (mark?.textContent ?? '').trim() || guide?.icon || '📘';
    mark?.remove();
    h1.textContent = (h1.textContent ?? '').trim();

    const make = (/** @type {string} */ tag, /** @type {string} */ cls, /** @type {string} */ text = '') => {
        const e = doc.createElement(tag);
        e.className = cls;
        if (text) e.textContent = text;
        return e;
    };
    const quiet = (/** @type {HTMLElement} */ e) => { e.setAttribute('aria-hidden', 'true'); return e; };

    // The back link keeps its own label ("Back to calendar"), which guide-back.js may have rewritten; only its arrow changes.
    back.textContent = '‹';
    const brand = quiet(make('div', 'sp-gbrand'));
    const icon = doc.createElement('img');
    icon.src = './icon-v2-192.png';
    icon.alt = '';
    const name = make('span', 'sp-gname');
    name.append(make('span', 'sp-w1', 'Marylebone'), ' ', make('span', 'sp-w2', 'Roster'));   // a real space: two words, spoken and copied
    brand.append(icon, name);
    // No tile of the guide's own at the right (owner, 10 Dec 2026: "We have the page icon twice here, guessing the top
    // right ones are now superfluous"): the door below opens on the guide's tile, so the masthead's was the same picture
    // twice. The masthead is every page's: back, the app's icon and name.
    hdr.replaceChildren(back, brand, printCopy);

    // A NAMED SECTION, by the guide's own title (the audit of 8 Dec 2026): moved out of the header, the title sat in no
    // landmark at all, so a screen reader moving by landmark skipped the guide's name. It cannot go into <main> — the
    // chip bar comes between — so it is a region of its own, named by its heading.
    const door = make('section', 'sp-gdoor');
    if (!h1.id) h1.id = 'spGuideTitle';
    door.setAttribute('aria-labelledby', h1.id);
    const words = doc.createElement('div');
    words.append(h1);
    if (guide?.sub) words.append(make('p', 'sp-gq', guide.sub));
    // PDF keeps its aria-label ("PDF — save or print this guide"); the circle shows the glyph alone.
    pdf.textContent = '⤓';
    door.append(quiet(make('span', 'sp-gtile', glyph)), words, pdf);
    hdr.after(door);
    const bar = /** @type {HTMLElement|null} */ (doc.querySelector('.chip-bar'));
    if (bar) bar.style.top = `${/** @type {HTMLElement} */ (hdr).offsetHeight}px`;
    return true;
}

if (typeof document !== 'undefined') {
    try { startSatinGuide(); } catch (err) { console.error('[satin] guide:', err); }
}
