// @ts-check
/**
 * tips-render.js — what a `?` panel is made of, as HTML: a section is one white card, a tip one row of it. Pure: the panel
 * itself, its opening and its buttons are tips-lightbox.js's.
 *
 * ── HOW A TIP IS WRITTEN, AND WHAT IT BECOMES (SATIN_DESIGN_LANGUAGE.md §6.1) ──
 * A tip stays ONE string (`html`), so whatever reads the words (a test, the glossary's link) reads all of them:
 * 1. one that opens on a bold name (`<strong>Shift</strong> — …`, `<strong>Tax code:</strong> …`) or a bold question or
 *    short sentence is drawn with that on a line of its own, the rest beneath. One that merely starts bold is a sentence;
 * 2. a `<ul>` in it is the detail as points, for anything over about forty words (tips-content.test.mjs caps a run);
 * 3. a keycap emoji (1️⃣) is a STEP, drawn as a number;
 * 4. `kind` — the kind of day or pay it is about (`.pn-k--<kind>`, shared-header.css) — colours its tile and its name, and
 *    ⚠️ wears amber. Every other tile is quiet: colour here means something, or it is not there.
 */
import { escapeHtml } from './html-utils.js';

/** @typedef {{ icon: string, html: string, kind?: string, adminOnly?: boolean, staffOnly?: boolean }} Tip */
/** @typedef {{ heading?: string, adminOnly?: boolean, staffOnly?: boolean, items: Tip[] }} TipSection */

const NAMED = /^(<strong>[^<]+<\/strong>(?:, or <strong>[^<]+<\/strong>)?) — ([^]+)$/;
const LABELLED = /^<strong>([^<]+?)(?::<\/strong>|<\/strong>:) ([^]+)$/;
const SAID = /^<strong>([^<]+?(?:\?|(?=\.<)))\.?<\/strong> ([^]+)$/;

/**
 * A tip's name, where it opens on one, and the words after it. @param {string} html
 * @returns {{ name: string, text: string }} name '' for a tip that is a sentence
 */
export function nameOfTip(html) {
    const [, name, text] = NAMED.exec(html) ?? LABELLED.exec(html) ?? SAID.exec(html) ?? [];
    return name ? { name: name.replace(/<\/?strong>/g, ''), text: text.replace(/^\p{Ll}/u, c => c.toUpperCase()) } : { name: '', text: html };
}

/** @param {Tip} tip */
function tipHtml({ icon, html, kind }) {
    const { name, text } = nameOfTip(html);
    const step = /^(\d)\uFE0F?\u20E3$/.exec(icon)?.[1];
    const tone = kind ? ` pn-k--${kind}` : icon.startsWith('⚠') ? ' tips-lb-item--warn' : '';
    // Words after a list stand clear of it, as the words before it do.
    const said = text.replace(/<\/ul>([^]+)$/, '</ul><div class="tips-lb-after">$1</div>');
    return `<li class="tips-lb-item${tone}"><span class="tips-lb-icon${step ? ' tips-lb-step' : ''}" aria-hidden="true">${step ?? icon}</span>`
        + `<div class="tips-lb-words">${name && `<div class="tips-lb-name">${name}</div> `}${said.replaceAll('<ul>', '<ul role="list">')}</div></li>`;
}

/**
 * The sections a reader sees, each a heading over its card. @param {ReadonlyArray<TipSection>} sections
 * @param {boolean} isAdmin  drops the `staffOnly` ones; false drops the `adminOnly` ones
 */
export function tipsHtml(sections, isAdmin) {
    const theirs = (/** @type {{ adminOnly?: boolean, staffOnly?: boolean }} */ x) => !(isAdmin ? x.staffOnly : x.adminOnly);
    return sections.filter(theirs).map(({ heading, items }) => ({ heading, items: items.filter(theirs) })).filter(s => s.items.length)
        .map(({ heading, items }) => (heading ? `<div class="tips-lb-section" role="heading" aria-level="3">${escapeHtml(heading)}</div>` : '')
            // The role again: a list drawn with no bullets is not announced as one on an iPhone.
            + `<ul class="tips-lb-list" role="list">${items.map(tipHtml).join('')}</ul>`).join('');
}
