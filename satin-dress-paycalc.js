// @ts-check
/**
 * satin-dress-paycalc.js — Satin's DRESS for the Pay Calculator: what the new design does to this page's own markup once it is drawn
 * (moves and annotations, never a replaced control: satin-dress-cards.js says why). Started by satin-dress-cards.js
 * (`startSatinPage('pay')`); its rules are paycalc-satin.css (design/satin/paycalc/screen.css), over the card recipe.
 *
 * TRANSITIONAL: when the Pay Calculator moves to Satin only (docs/SATIN_ONLY_PLAN.md, Part 2), what this file does becomes the
 * page's own markup, and the file is deleted with its line in satin-dress-cards.js.
 */
import { el, hide, watch, chipsIntoHints, dressShared, dressPageHead } from './satin-common.js';

/** The body classes that switch this page's Satin rules on: the card pages' shared recipe's, then its own. */
export const BODY = ['satinadmin', 'satinpay', 'satinmast', 'satinnav'];

/** Whether Satin's paper heads this page's printouts (satin-common.js → startPrintMast). */
export const PRINT_MAST = true;

/** The page's head (satin-common.js → dressPageHead): its tile, its kind, its name and its quiet line. */
const HEAD = /** @type {[string, string, string, string]} */ (['💷', 'pay', 'Pay Calculator', 'Works out your take-home pay from the hours you work.']);

/**
 * PAY (owner, 9 Dec 2026: "Do all your recommendations"): a card page, Admin's recipe (paycalc-satin.css for what only it
 * has). Here: the page's head; each folded section's datum on its hint; and the payslip's title without its number,
 * its month short (`shortMonth`) —
 * "● Paid 20 November 2026 · P36" took two lines between the arrows at 375px, and the grey chip under it already says
 * "P36". Only the shown face changes: the options, which the list and a screen reader read, keep their whole words.
 */
export function start() {
    watch(() => {
        dressPageHead(HEAD);
        chipsIntoHints();
        const face = document.querySelector('#periodSelectTrigger .fieldpick-face');
        const text = face?.textContent ?? '';
        if (face && / · P\d+$/.test(text)) face.textContent = text.replace(/ · P\d+$/, '');
        // No ● in the title (owner, 10 Dec 2026: "The date reads differently in admin to pay"): Admin's week says "now" on
        // the line beneath it — "● This week" — so the payslip does too, "● This pay period" (design/satin/paycalc/screen.css). The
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
    // the pin (design/satin/paycalc/screen.css), where today's design shows 📍 alone and names it "Jump to today's payslip".
    pin.setAttribute('aria-label', 'Back to this pay period');
    const line = el('div', 'sp-sub');
    hint.before(line);
    line.append(hint, pin);
}
