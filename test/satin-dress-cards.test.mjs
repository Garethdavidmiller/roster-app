// @ts-check
// @lane unit
/**
 * satin-dress-cards.test.mjs — ONE DRESS MODULE PER CARD PAGE, and nothing lost between them (12 Dec 2026).
 *
 * satin-dress-cards.js starts Satin on a card page and hands the page's own work to satin-dress-<page>.js, so that the
 * legacy design can leave one page at a time (docs/SATIN_ONLY_PLAN.md): a page's move deletes its module and its line
 * in the dispatcher. EVERY PAGE HAS MOVED (Admin, the last, on 15 Dec 2026), so no page module is left and the
 * dispatcher's table is empty; the machinery stays until Part 3, for a page that is reverted. What this file holds:
 *
 *   1. a page module on disk that the dispatcher never imports — its page would wear none of its own dress. Today
 *      that is "no page module, no import and no key at all": a module that comes back joins CARD_PAGES, below;
 *   2. the page names drifting apart: the dispatcher's names, the early starter's (satin-boot.js → BOOT_PAGES) and the
 *      names each page's app module calls `startSatinPage` with must be one list, or a page boots as no page at all;
 *   3. a page still marked to wait behind the loading sheet (`data-satin-wait`) for a dress nothing starts.
 *
 * Two tests left with the last page module (test audit, 22 Dec 2026), because they looped over the dispatcher's
 * imports and so finished without asserting anything: the shape each module must have (BODY, PRINT_MAST, start) and
 * that no two claim one body class. A reverted page needs them again; they are in this file's git history.
 *
 * What starting Satin then does to a page is driven through the DOM by e2e/satin-pages.spec.js.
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
const PAGES_TABLE = /const PAGES = [\s\S]*?\*\/ \(\{([^}]*)\}\)/.exec(DISPATCHER);
const KEYS = (PAGES_TABLE?.[1] ?? '').split(',').map(s => s.trim()).filter(Boolean);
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
    assert.ok(PAGES_TABLE, 'premise: the dispatcher\'s PAGES table is where this file reads its keys — a table it cannot find reads as an empty one');
    const onDisk = readdirSync(ROOT).filter(f => /^satin-dress-[\w-]+\.js$/.test(f) && !NOT_A_CARD_PAGE.has(f)).sort();
    assert.deepEqual(onDisk, Object.values(CARD_PAGES).sort(), 'the page modules on disk are the card pages still wearing both designs');
    assert.deepEqual(Object.fromEntries(IMPORTED), CARD_PAGES, 'a page module the dispatcher never imports, or imports under another key, dresses nothing');
    assert.deepEqual([...KEYS].sort(), [...IMPORTED.keys()].sort(), 'every imported page module is reachable by its key');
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
