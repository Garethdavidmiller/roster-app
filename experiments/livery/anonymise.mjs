// anonymise.mjs — every colleague's name on the page replaced by "Colleague N" before a photograph, so a review pack
// can be shared (owner, 9 Dec 2026: "an anonymised screenshot zip of every page/state"). The owner's own name stays;
// option text is rewritten too, so a picker's face and its list agree. Moved here from desk.spec.mjs, which had it alone.
import { CONFIG, teamMembers } from '../../roster-data.js';

const OWNER = CONFIG.ADMIN_NAMES[0];
const NAMES = teamMembers.map(m => m.name).filter(n => n !== OWNER);

/** @param {import('@playwright/test').Page} page */
export const anonymise = page => page.evaluate(names => {
    const map = new Map(names.map((n, i) => [n, `Colleague ${i + 1}`]));
    const re = new RegExp(names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|'), 'g');
    const swap = (/** @type {string} */ v) => v.replace(re, m => map.get(m) ?? m);
    const scrub = () => {
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) if (re.test(n.textContent ?? '')) { re.lastIndex = 0; n.textContent = swap(n.textContent ?? ''); }
        for (const o of document.querySelectorAll('option')) if (map.has(o.textContent ?? '')) o.textContent = map.get(o.textContent ?? '') ?? '';
        // Every attribute, not only aria-label and title: a printout reads some names from one (the Calendar's paper
        // header is CSS `content: attr(data-member-name)`), and a review pack of printouts must not carry them.
        for (const el of document.querySelectorAll('*')) for (const { name: a, value: v } of [...el.attributes]) {
            if (re.test(v)) { re.lastIndex = 0; el.setAttribute(a, swap(v)); }
        }
    };
    scrub();
    // And again whenever the page writes a name back: the Calendar re-stamps its paper header on `beforeprint`, which
    // Chromium fires inside page.pdf(), after this has run. A mutation observer's callback runs before the print's
    // layout, so the PDF gets the replaced name. Installed once; a scrub that changes nothing ends the loop.
    const w = /** @type {any} */ (window);
    if (!w.__anonymiseWatch) {
        w.__anonymiseWatch = new MutationObserver(scrub);
        w.__anonymiseWatch.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    }
}, NAMES);
