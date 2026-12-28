// @lane hygiene
// @ts-check
/**
 * THE GUIDE'S DOOR SAYS WHAT THE MENU SAYS .
 *
 * The door is the tile the menu shows, the title it names, and the question it answers (`NAV_GUIDES`,
 * nav-destinations.js), copied into each guide's HTML, and a copy drifts. This holds each
 * guide's door to the menu's own row, and holds the masthead, and the printed one, to the shape guide-shell.css styles.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NAV_GUIDES } from '../nav-destinations.js';

const decode = (/** @type {string} */ s) => s.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').trim();

const guides = NAV_GUIDES.filter(g => /^\.\/[^/]+-guide\.html$/.test(g.url));

test('every guide in the menu is read here', () => {
    assert.equal(guides.length, 5, `expected the five guides in NAV_GUIDES, read ${guides.length}`);
});

for (const g of guides) {
    const file = g.url.slice(2);
    const html = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

    test(`${file}: its door shows the menu's tile, title and question`, () => {
        const door = html.match(/<section class="sp-gdoor" aria-labelledby="spGuideTitle">([\s\S]*?)<\/section>/);
        assert.ok(door, `${file} has no .sp-gdoor section named by its title`);
        const tile = door[1].match(/<span class="sp-gtile" aria-hidden="true">([^<]+)<\/span>/);
        assert.equal(tile?.[1], g.icon, `${file}: the door's tile is the menu's`);
        const h1 = door[1].match(/<h1 id="spGuideTitle">([^<]+)<\/h1>/);
        assert.equal(decode(h1?.[1] ?? ''), g.label, `${file}: the door's title is the menu's`);
        const q = door[1].match(/<p class="sp-gq">([^<]+)<\/p>/);
        assert.equal(decode(q?.[1] ?? ''), g.sub, `${file}: the door's question is the menu's line for it`);
        assert.match(door[1], /<button id="savePdfBtn" class="btn-print btn-pdf"[^>]*aria-label="[^"]+">⤓<\/button>/,
            `${file}: PDF is the door's circle, keeping its spoken label`);
    });

    test(`${file}: the masthead is the app's, on screen and on paper`, () => {
        const hdr = html.match(/<header class="page-header">([\s\S]*?)<\/header>/);
        assert.ok(hdr, `${file} has no page header`);
        assert.match(hdr[1], /class="btn-back" aria-label="[^"]+">‹<\/a>/, `${file}: back keeps its label`);
        assert.match(hdr[1], /<div class="sp-gbrand" aria-hidden="true"><img src="\.\/icon-v2-192\.png" alt=""><span class="sp-gname"><span class="sp-w1">Marylebone<\/span> <span class="sp-w2">Roster<\/span><\/span><\/div>/,
            `${file}: the app's icon and its name in two words`);
        // Its words are markup, so the heading prints with no script; only the time is guide-print.js's.
        const masts = [...html.matchAll(/<div class="pr-mast" hidden aria-hidden="true">\s*<div class="pr-kicker"><img class="pr-icon" src="\.\/icon-v2-192\.png" alt=""><span class="pr-app">Marylebone Roster<\/span>(?:<span class="pr-tool">[^<]+<\/span>)?<\/div><div class="pr-printed"><\/div>\s*<div class="pr-title">([^<]+)<\/div><div class="pr-sub">[^<]+<\/div>\s*<\/div>/g)];
        // The Staff & Admin Guide is two sheets, each with a heading of its own.
        assert.deepEqual(masts.map(m => decode(m[1])), g.label === 'Staff & Admin Guide' ? ['Staff Guide', 'Admin Guide'] : [g.label],
            `${file}: the printed heading names the guide as the menu does`);
    });

    // The guides' reset takes a list's indent away, so a bare one hangs its numbers off the page's left edge.
    test(`${file}: every list wears one of the guides' own recipes`, () => {
        assert.deepEqual(html.match(/<[ou]l(?![^>]*\sclass=")[^>]*>/g) ?? [], [], 'give it class="steps", or the list class its neighbours wear');
    });
}

// EVERY PRINTOUT HAS ONE HEADING (owner, 28 Dec 2026). A guide loads no app stylesheet, so guide-shell.css copies the app's rules for it.
test('the guides\' printed masthead is the app\'s, rule for rule', () => {
    const masthead = (/** @type {string} */ file) => {
        const css = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        const of = (/** @type {string} */ part) => css.match(new RegExp(`\\.pr-mast${part} \\{([^}]*(?:display: grid|font|content|width)[^}]*)\\}`))?.[1].replace(/\s+/g, ' ').trim();
        return Object.fromEntries(['', ' .pr-kicker', ' .pr-kicker img', ' .pr-tool', ' .pr-tool::before', ' .pr-printed', ' .pr-title', ' .pr-sub'].map(p => [p || 'the masthead', of(p)]));
    };
    const app = masthead('shared-cards.css');
    assert.equal(Object.values(app).filter(Boolean).length, 8, `premise: every part of the app's masthead was read: ${JSON.stringify(app)}`);
    assert.deepEqual(masthead('guide-shell.css'), app);
});

// A SMOOTH SLIDE OF THE CHIP BAR CANCELS THE PAGE'S OWN JUMP (24 Dec 2026): in Chromium, a link to a section left the reader
// at the top of the guide 64 times in 130 with the two made to meet, and about once in 80 on a busy machine without.
test('the chip bar is moved at once, never by a scroll that can still be running when a link jumps', () => {
    const src = readFileSync(new URL('../guide-chips.js', import.meta.url), 'utf8');
    assert.match(src, /chipBar\.scrollLeft = /, 'premise: the bar still brings its current chip into view');
    assert.doesNotMatch(src, /chipBar\.scroll(?:To|By|IntoView)?\(/);
    assert.doesNotMatch(src, /\bchip\.scrollIntoView\(/);
});
