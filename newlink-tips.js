// @ts-check
/**
 * newlink-tips.js — CARD_TIPS for newlink.html's `?` panels (owner decision). Pure data, no DOM, in the shape
 * `tips-lightbox.js` renders and `tips-content.test.mjs` pins.
 *
 * The page's cards already teach in place, so a panel answers what a colleague meeting the page cold asks NEXT, and
 * never restates a figure: a copy here would be the one that went stale.
 *
 * ── RULES AN EDIT CAN BREAK ──
 * 1. **Nothing here says who decides, beyond who LEADS**: `CONTACT`, `CONTACT_ROLE`, imported, never a name typed
 *    again.
 * 2. **Nothing here has a tense.** The status line follows the date (`renderStatus`); a panel cannot, so it says
 *    only what stays true.
 * 3. **The roster words link to the glossary by themselves** (glossary.js): a panel that says "Spare" or "RDW" ends
 *    with "What these words mean", so no tip needs to define them again.
 * 4. **The status panel names the chosen design**: a fact that stays true, so rule 2 still holds.
 */

import { CONTACT, CONTACT_ROLE, chosenProposal } from './newlink-config.js';
import { proposalDisplayName } from './newlink-proposals.js';
import { COVER_WEEK_WORDS } from './shift-words.js';

/** By name (rule 4). */
const WON = proposalDisplayName(chosenProposal());

export const CARD_TIPS = Object.freeze({
    status: {
        title: `The new link: ${WON}`,
        sections: [
            { heading: 'What this page is', items: [
                { icon: '🔁', html: 'A <strong>link</strong> is the set of weeks everyone works through in turn, one week each, then on to the next. The new link takes the place of the one before it, for colleagues on a normal CEA contract (not the bilingual contract).' },
                { icon: '📋', html: `<strong>${WON}</strong> was chosen as the new link. The other two proposals on the shortlist are kept in a folded card, near the foot of the page.` },
                { icon: '💬', html: `This page decides nothing: it shows the new link and what it changes. ${CONTACT}, ${CONTACT_ROLE}, is leading the change.` },
                { icon: '🎬', html: 'The film’s voice is made by computer, from a recording in the <a href="https://datashare.ed.ac.uk/handle/10283/3443" target="_blank" rel="noopener noreferrer">VCTK Corpus</a>, University of Edinburgh (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>), changed to say these words.' },
            ] },
            { heading: 'Your own roster', items: [
                { icon: '🗓️', html: 'Nothing here changes your roster or your calendar. Until the new link starts, you work the one you are on.' },
            ] },
        ],
    },
    means: {
        title: 'What it means if you…',
        sections: [
            { items: [
                { icon: '👆', html: 'Pick the tile most like you. The table then puts today’s link (the one the new link replaces) beside the new one, for the things that matter to someone like you.' },
                { icon: '📋', kind: 'spare', html: '“<strong>Up to</strong>” is when a cover week falls in the worst place: its four shifts land as badly as they can, and its Sunday is worked as overtime too.' },
            ] },
        ],
    },
    weeks: {
        title: 'The weeks',
        sections: [
            { items: [
                { icon: '➡️', html: 'Each row is one week. Next week you move to the row below, and from the last row back to the first.' },
                { icon: '🎨', html: 'The colours are in the key above the weeks: Early, Late, RD (a rest day) and Cover week.' },
                { icon: '📋', kind: 'spare', html: `A <strong>cover week</strong> is a Spare week: ${COVER_WEEK_WORDS}` },
                { icon: '💼', kind: 'rdw', html: 'A Sunday shift is overtime, worked as RDW, because Sundays are not part of the contract.' },
                { icon: '🔢', html: 'The weeks are numbered, not dated.' },
            ] },
        ],
    },
});
