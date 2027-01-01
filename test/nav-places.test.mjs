// @ts-check
// @lane hygiene
/**
 * nav-places.test.mjs — every place the menu's search offers is REAL: on its page, under the name the search gives it, and
 * offered only to somebody the page admits. A card renamed or removed would leave the search sending people to nothing,
 * and no page would look wrong.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom } from './fake-dom.mjs';
import { NAV_PAGES, visiblePills } from '../nav-destinations.js';
import { NAV_PLACES, PAGE_WORDS, MENU_ROWS, MENU_BUTTONS, placesFor } from '../nav-places.js';
import { FILLER } from '../nav-search-match.js';
import { stem } from '../glossary.js';

const FILES = /** @type {Record<string, string>} */ (Object.fromEntries(NAV_PAGES.map(p => [p.id, p.url === './' ? 'index.html' : p.url.replace('./', '')])));
/** @type {Map<string, any>} */ const pages = new Map();
const pageOf = (/** @type {string} */ id) => { if (!pages.has(id)) pages.set(id, domFrom(readFileSync(new URL(`../${FILES[id]}`, import.meta.url), 'utf8')).document); return pages.get(id); };
const ALL = { isAdmin: true, canOpenNewlink: true, canOpenSelector: true, isNotOtherStaff: true };
const squeeze = (/** @type {string|null|undefined} */ s) => (s ?? '').replace(/\s+/g, ' ').trim();

test('every place is on its page, under the name and the emoji the search gives it', () => {
    assert.ok(NAV_PLACES.length > 25, `premise: ${NAV_PLACES.length} places`);
    for (const p of NAV_PLACES) {
        const doc = pageOf(p.page), button = doc.querySelector(`[data-place="${p.card}"]`), card = doc.getElementById(p.card);
        assert.ok(button || card, `${p.page}: nothing is called "${p.card}"`);
        if (button) continue;   // the Calendar's two buttons say one short word; what each opens is e2e's (menu-search.spec.js)
        const heading = squeeze(card.querySelector('h2, h3')?.textContent);
        assert.ok(heading.includes(p.title), `${p.page}#${p.card}: the card says "${heading}", the search says "${p.title}"`);
        assert.ok(heading.includes(p.icon), `${p.page}#${p.card}: the card wears "${heading.split(' ')[0]}", the search ${p.icon}`);
    }
});

test('every page, and every card on one that folds, can be found by name — a new one joins the list or is left out here', () => {
    // Names that say nothing away from their page. Listed, "The weeks" came above the Calendar for "week", and "How the
    // figures are worked out" above Pay for "how is my pay worked out" (measured, 28 Dec 2026): the page has their words.
    const LEFT_OUT = new Set(['The weeks', 'What changes for you', 'What it means if you…', 'The files', 'How the figures are worked out'].map(t => `newlink: ${t}`));
    let seen = 0;
    for (const { id } of NAV_PAGES) {
        assert.ok(PAGE_WORDS[id], `${id}: a page nobody can ask for in their own words`);
        const listed = new Set(NAV_PLACES.filter(p => p.page === id).map(p => p.card));
        for (const h of pageOf(id).querySelectorAll('.card-header-toggle h2')) {
            seen++;
            let e = h; while (e && !listed.has(e.id)) e = e.parentElement;
            assert.ok(e || LEFT_OUT.has(`${id}: ${squeeze(h.textContent).replace(/^\S+ /, '')}`), `${FILES[id]}: "${squeeze(h.textContent)}" has no NAV_PLACES entry, so the menu's search cannot find it`);
        }
    }
    assert.ok(seen > 25, `premise: ${seen} folding cards`);
});

test('no place twice, and the menu\'s own rows are ones the menu can have', () => {
    const ids = NAV_PLACES.map(p => `${p.page}#${p.card}`);
    assert.equal(new Set(ids).size, ids.length);
    const markup = readFileSync(new URL('../nav-panel-markup.js', import.meta.url), 'utf8') + readFileSync(new URL('../nav-destinations.js', import.meta.url), 'utf8');
    for (const { press } of MENU_ROWS) {
        const name = press.startsWith('.') ? press.slice(1) : /"(.+)"/.exec(press)?.[1] ?? '';
        assert.ok(markup.includes(name) || markup.includes(name.replace('nav-panel-link--', '')), `the menu has no ${press}`);
    }
});

test('a place is offered only where its page is: every gate, shut, takes its pages\' places with it', () => {
    for (const gate of /** @type {const} */ (['isAdmin', 'canOpenNewlink', 'canOpenSelector', 'isNotOtherStaff'])) {
        const gates = { ...ALL, [gate]: false };
        const open = new Set(visiblePills(NAV_PAGES, gates, 'settings').map(p => p.url));
        assert.ok(open.size < NAV_PAGES.length, `premise: ${gate} shuts a page`);
        const offered = placesFor(gates, 'settings').map(p => p.href.split('#')[0]);
        assert.deepEqual([...new Set(offered)].filter(u => !open.has(u)), [], `${gate} shut, and the search still leads there`);
    }
    assert.ok(placesFor(ALL, 'calendar').some(p => p.href.startsWith('./operations.html#')), 'an admin is not led to Operations');
});

test('pay figures only for somebody with the Pay Calculator; installing only where there is an install to offer', () => {
    const has = (/** @type {any} */ gates, /** @type {string} */ card, device = {}) => placesFor(gates, 'calendar', device).some(p => p.card === card);
    assert.deepEqual([has(ALL, 'payDataCard'), has({ ...ALL, isNotOtherStaff: false }, 'payDataCard')], [true, false]);
    assert.deepEqual([has(ALL, 'deviceCard'), has(ALL, 'deviceCard', { canInstall: false })], [true, false]);
});

test('the page being looked at is said to be, and its cards are known to be on it', () => {
    const here = placesFor(ALL, 'paycalc');
    assert.deepEqual(here.filter(p => p.current).map(p => p.href), ['./paycalc.html']);
    assert.ok(here.filter(p => p.here).length > 5 && here.filter(p => p.here).every(p => p.href.startsWith('./paycalc.html#')));
});

test('no everyday word is one the search throws away', () => {
    const lists = [...NAV_PLACES.map(p => [p.card, p.words]), ...Object.entries(PAGE_WORDS), ...[...MENU_ROWS, ...MENU_BUTTONS].map(r => [r.press, r.words])];
    for (const [name, words] of lists) assert.deepEqual(String(words).split(' ').filter(w => FILLER.has(w) || !stem(w)), [], `${name}: written for nothing`);
});
