// @lane hygiene
/**
 * one-layer-parity.test.mjs — a thing the pages share is drawn in ONE place, and nothing Admin's alone is drawn there.
 * Run: node scripts/run-tests.mjs test/one-layer-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * From 2.10 to v31.71 the shared styles held every card, button and pop-up twice: the older look, then a section at the end
 * of shared-cards.css that painted Satin over it; Operations', Admin's and Pay's own files did the same. Changing one meant
 * finding both. A second layer shows as PARTS DRAWN IN MORE THAN ONE FILE (of the shared parts 74 then, 22 now; Operations
 * 58 and 17, Admin 51 and 16, Pay 87 and 32), so that is what is counted. A list of four parts or more is a look they
 * share, written once, and is not a second home; nor is a page's paper file. What is left is mostly each page's larger
 * screens. (One setting said twice, on any page or guide: stylesheet-ratchet.test.mjs → SAID_TWICE.)
 *
 * "Only Admin draws it" is worked out, not listed: a class or id is Admin's when every served page and module that
 * mentions it is Admin's own (admin.html, admin-*.js). A name that nothing mentions (built at run time) is no evidence
 * either way; nor is one another page also uses (the shift badges), which the shared files may style.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { STYLESHEET_PARTS } from '../scripts/app-pages.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');

/** A stylesheet's rules, each as its selectors: comments and at-rules left out. @param {string} css @returns {string[][]} */
function rulesOf(css) {
    return [...css.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{};]+)\{[^{}]*\}/g)].map(m => m[1].trim().replace(/\s+/g, ' '))
        .filter(list => !/^(@|from\b|to\b|\d)/.test(list)).map(splitList);
}

/** Split a selector list at its top-level commas. @param {string} list */
function splitList(list) {
    const out = ['']; let depth = 0;
    for (const ch of list) {
        if ('(['.includes(ch)) depth++;
        if (')]'.includes(ch)) depth--;
        if (ch === ',' && depth === 0) out.push(''); else out[out.length - 1] += ch;
    }
    return out.map(s => s.trim());
}

/** The part a selector is ABOUT: the first class or id of its last step. @param {string} sel */
function part(sel) {
    let depth = 0, at = 0;
    for (let i = 0; i < sel.length; i++) {
        if ('(['.includes(sel[i])) depth++;
        if (')]'.includes(sel[i])) depth--;
        if (depth === 0 && /[\s>+~]/.test(sel[i])) at = i + 1;
    }
    return /^[^(]*?([.#][A-Za-z_][\w-]*)/.exec(sel.slice(at))?.[1];
}

/** Each part drawn in more than one of these files, with the files. @param {Record<string, string>} sheets name → text */
function drawnTwice(sheets) {
    /** @type {Map<string, Set<string>>} */ const homes = new Map();
    for (const [f, css] of Object.entries(sheets)) for (const sels of rulesOf(css)) {
        const parts = new Set(sels.map(part).filter(p => p !== undefined));
        if (parts.size < 4) for (const p of parts) homes.set(p, (homes.get(p) ?? new Set()).add(f));
    }
    return [...homes].filter(([, files]) => files.size > 1).map(([p, files]) => `${p}: ${[...files].join(', ')}`);
}

/** How many parts each sheet's files may share between them. It only comes down. */
const MAX = { 'shared.css': 22, 'index.css': 37, 'admin.css': 16, 'operations.css': 17, 'paycalc.css': 32 };

for (const [sheet, max] of Object.entries(MAX)) test(`${sheet}: no second layer — a part's look, states, larger screens and paper stand in the file named for it`, () => {
    const twice = drawnTwice(Object.fromEntries(STYLESHEET_PARTS[sheet].filter(f => !/-(print|paper)\.css$/.test(f)).map(f => [f, read(f)])));
    assert.ok(twice.length <= max, `${twice.length} parts are drawn in more than one file, ${max} at most. Change the rule that is there, `
        + `in the part's own file; a look several parts share is one list.\n  ${twice.join('\n  ')}`);
    assert.equal(twice.length, max, 'fewer now: bring MAX down to match');
});

test('…and the count sees a second layer, and not a shared list', () => {
    assert.deepEqual(drawnTwice({ a: '.x { color: red; } @media print { .y { color: red; } }', b: 'body.card-page .x:hover { color: blue; }' }), ['.x: a, b']);
    assert.deepEqual(drawnTwice({ a: '.x { color: red; }', b: '.x, .p, .q, .r { color: blue; }' }), []);
});

/** Every served page and module at the root, with its text. */
const served = readdirSync(ROOT).filter(f => /\.(html|js)$/.test(f) && f !== 'service-worker.js').map(f => ({ f, text: read(f) }));

/** @type {Map<string, boolean|null>} */
const verdicts = new Map();
/** Is this name Admin's alone? `null` when nothing mentions it. @param {string} name */
function adminOnly(name) {
    if (!verdicts.has(name)) {
        const word = new RegExp(`(?<![\\w-])${name.slice(1)}(?![\\w-])`);
        const users = served.filter(({ text }) => word.test(text)).map(({ f }) => f);
        verdicts.set(name, users.length ? users.every(f => f === 'admin.html' || f.startsWith('admin-')) : null);
    }
    return verdicts.get(name);
}

/** The class and id names a selector names, the two page classes left out. @param {string} sel */
const names = sel => [...sel.matchAll(/(?<![\w-])([.#][A-Za-z_][\w-]*)/g)].map(m => m[1]).filter(n => n !== '.card-page' && n !== '.roster-page');

/** Does this selector reach only what Admin draws? An `:is(a, b)` is a choice, so it is Admin's only when every choice is. @param {string} sel */
const isAdmins = sel => names(sel.replace(/:is\([^()]*\)/g, '')).some(n => adminOnly(n) === true)
    || [...sel.matchAll(/:is\(([^()]*)\)/g)].some(m => splitList(m[1]).every(s => names(s).some(n => adminOnly(n) === true)));

test('the shared files hold no rule that styles only what Admin draws', () => {
    const rules = STYLESHEET_PARTS['shared.css'].flatMap(f => rulesOf(read(f)));
    assert.ok(rules.length > 700, `premise: the shared rules are read (${rules.length})`);
    assert.deepEqual(rules.filter(sels => sels.every(isAdmins)), [], 'move these to Admin\'s own sheet');
});

test('premise: the check can tell Admin\'s names from shared ones', () => {
    assert.equal(adminOnly('.day-row'), true, 'the week grid\'s rows are Admin\'s');
    assert.equal(adminOnly('#thisWeekBtn'), true);
    assert.equal(adminOnly('.card-header'), false, 'every card page draws a section header');
    assert.equal(isAdmins('.card-header:is(.day-row, .shift-badge)'), false, 'one choice another page uses');
    assert.equal(isAdmins('.card-header:is(.day-row, #thisWeekBtn)'), true);
});
