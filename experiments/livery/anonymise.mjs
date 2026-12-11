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
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (re.test(n.textContent ?? '')) { re.lastIndex = 0; n.textContent = (n.textContent ?? '').replace(re, m => map.get(m) ?? m); }
    for (const o of document.querySelectorAll('option')) if (map.has(o.textContent ?? '')) o.textContent = map.get(o.textContent ?? '') ?? '';
    for (const el of document.querySelectorAll('[aria-label], [title]')) for (const a of ['aria-label', 'title']) {
        const v = el.getAttribute(a); if (v && re.test(v)) { re.lastIndex = 0; el.setAttribute(a, v.replace(re, m => map.get(m) ?? m)); }
    }
}, NAMES);
