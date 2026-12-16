// @ts-check
// @lane unit
/**
 * satin-dress-cards.test.mjs — ONE DRESS MODULE PER CARD PAGE, and nothing lost between them (12 Dec 2026).
 *
 * satin-dress-cards.js starts Satin on a card page and hands the page's own work to satin-dress-<page>.js, so that the
 * legacy design can leave one page at a time (docs/SATIN_ONLY_PLAN.md): a page's move deletes its module and its line
 * in the dispatcher. What that split can silently get wrong, and what this file holds:
 *
 *   1. a page module on disk that the dispatcher never imports — its page would wear none of its own dress;
 *   2. a page module missing the shape the dispatcher reads (BODY, PRINT_MAST, start) — `dress?.start()` then does
 *      nothing, and the page loses its rules without an error;
 *   3. the page names drifting apart: the dispatcher's keys, the early starter's (satin-boot.js → BOOT_PAGES) and the
 *      names each page's app module calls `startSatinPage` with must be one list, or a page boots as no page at all;
 *   4. two pages claiming the same body class of their own — each page's rules are keyed on it.
 *   5. a page still marked to wait behind the loading sheet (`data-satin-wait`) for a dress nothing starts.
 *
 * What each module then does to its page is driven through the DOM by e2e/satin-pages.spec.js.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, ROOT), 'utf8');
const DISPATCHER = read('satin-dress-cards.js');

/** The dispatcher's page modules, by the key the page starts Satin with. */
const IMPORTED = new Map([...DISPATCHER.matchAll(/^import \* as (\w+) from '\.\/(satin-dress-[\w-]+\.js)';$/gm)].map(m => [m[1], m[2]]));
/** The keys of its PAGES table. */
const KEYS = (() => {
    const body = /const PAGES = [\s\S]*?\*\/ \(\{([^}]*)\}\)/.exec(DISPATCHER)?.[1] ?? '';
    return body.split(',').map(s => s.trim()).filter(Boolean);
})();
/** The pages that have moved to Satin only (its MOVED table): no module of their own, but still STARTED by the dispatcher
 *  (the shared dress) until the shared layer moves (docs/SATIN_ONLY_PLAN.md, step 10). */
const MOVED = (() => {
    const body = /const MOVED = [\s\S]*?\(\{([\s\S]*?)\}\);/.exec(DISPATCHER)?.[1] ?? '';
    return [...body.matchAll(/^\s+([\w-]+):\s*\{/gm)].map(m => m[1]);
})();
/** Every name the dispatcher starts: a page it dresses, or one that has moved. */
const STARTED = [...KEYS, ...MOVED];
/** The pages the dispatcher starts that neither boot early nor wait behind the loading sheet: the Calendar, since its move
 *  to Satin only (docs/SATIN_ONLY_PLAN.md 2.11). Its coordinator imports the dispatcher STATICALLY and starts it before its
 *  first month is drawn, and its own splash covers the load, so it has nothing to wait for. */
const STARTS_ITSELF = ['calendar'];
/** The pages that boot early and wait: every other page the dispatcher starts. */
const WAITS = STARTED.filter(p => !STARTS_ITSELF.includes(p));
/** The modules that are not one card page's own: the dispatcher. */
const NOT_A_CARD_PAGE = new Set(['satin-dress-cards.js']);
/** The card pages still wearing both designs, by key. A page that moves to Satin only leaves this list in the same
 *  commit that deletes its module (docs/SATIN_ONLY_PLAN.md, Part 2) — the list is the plan's progress, written down. */
const CARD_PAGES = {
    // Empty since Admin, the last, moved (2.9, 15 Dec 2026): every card page draws itself in Satin.
};

test('the dispatcher imports every card page\'s dress module on disk, and every one it imports is in its table', () => {
    const onDisk = readdirSync(ROOT).filter(f => /^satin-dress-[\w-]+\.js$/.test(f) && !NOT_A_CARD_PAGE.has(f)).sort();
    assert.deepEqual(onDisk, Object.values(CARD_PAGES).sort(), 'the page modules on disk are the card pages still wearing both designs');
    assert.deepEqual(Object.fromEntries(IMPORTED), CARD_PAGES, 'a page module the dispatcher never imports, or imports under another key, dresses nothing');
    assert.deepEqual([...KEYS].sort(), [...IMPORTED.keys()].sort(), 'every imported page module is reachable by its key');
});

test('every page module has the shape the dispatcher reads: its body classes, whether paper heads it, and its start', async () => {
    for (const [key, file] of IMPORTED) {
        const m = await import(new URL(file, ROOT).href);
        assert.ok(Array.isArray(m.BODY) && m.BODY.length > 0 && m.BODY.every((/** @type {unknown} */ c) => typeof c === 'string'), `${file}: BODY lists the body classes (${key})`);
        assert.ok(m.BODY.includes('satinmast') && m.BODY.includes('satinnav'), `${file}: every card page wears the sub-page masthead and the menu`);
        assert.equal(typeof m.PRINT_MAST, 'boolean', `${file}: PRINT_MAST says whether Satin's paper heads its printouts`);
        assert.equal(typeof m.start, 'function', `${file}: start() is what the dispatcher calls`);
    }
});

test('no two card pages claim the same page class of their own', async () => {
    /** The classes the card recipe shares — every page but the Selector wears satinadmin (the class name is older than the split). */
    const SHARED = new Set(['satinadmin', 'satinmast', 'satinnav']);
    /** @type {Map<string, string>} */
    const owner = new Map();
    for (const [key, file] of IMPORTED) {
        const { BODY } = await import(new URL(file, ROOT).href);
        for (const c of BODY.filter((/** @type {string} */ c) => !SHARED.has(c))) {
            assert.ok(!owner.has(c), `${c} is claimed by both ${owner.get(c)} and ${key}`);
            owner.set(c, key);
        }
    }
});

test('a page that has moved has no module, and is not also in the dress table', () => {
    assert.ok(MOVED.includes('settings'), 'premise: Settings has moved (2.1)');
    for (const k of MOVED) assert.ok(!KEYS.includes(k), `${k} is both moved and dressed`);
});

test('the dispatcher\'s pages, the early starter\'s and the names the app modules start Satin with are one list', async () => {
    const { BOOT_PAGES } = await import(new URL('satin-boot.js', ROOT).href);
    assert.deepEqual([...BOOT_PAGES].sort(), [...WAITS].sort(), 'satin-boot.js must boot exactly the pages the dispatcher starts, but the Calendar');
    const called = new Set();
    for (const f of readdirSync(ROOT).filter(f => f.endsWith('-app.js'))) {
        const src = read(f);
        for (const m of src.matchAll(/import\('\.\/satin-dress-cards\.js'\)[^;]*?startSatinPage\('(\w+)'\)/g)) called.add(m[1]);
        // The Calendar's, imported statically (STARTS_ITSELF).
        if (/^import \{ startSatinPage \} from '\.\/satin-dress-cards\.js';$/m.test(src)) for (const m of src.matchAll(/startSatinPage\('(\w+)'\)/g)) called.add(m[1]);
    }
    assert.deepEqual([...called].sort(), [...STARTED].sort(), 'each page\'s app module starts Satin with a name the dispatcher knows');
    assert.match(read('calendar-app.js'), /startSatinPage\('calendar'\)/, 'premise: the Calendar starts itself');
});

// A page that still asks to WAIT (satin-early.js puts it behind Satin's loading sheet) for a dress nothing will start
// sits behind that sheet for its whole 3s limit on every load. So the pages that wait are exactly the pages dressed: when a
// page moves to Satin only, its `data-satin-wait` mark goes with its key (docs/SATIN_ONLY_PLAN.md, Part 2, step 2).
test('the pages that wait behind the loading sheet are exactly the pages the dispatcher dresses', () => {
    const waiting = readdirSync(ROOT).filter(f => f.endsWith('.html'))
        .flatMap(f => [...read(f).matchAll(/data-satin-wait="([^"]*)"/g)].map(m => m[1]));
    assert.deepEqual([...waiting].sort(), [...WAITS].sort(), 'a page waits for a dress, or is dressed without waiting');
});
