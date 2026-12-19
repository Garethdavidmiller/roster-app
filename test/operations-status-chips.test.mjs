// @ts-check
// @lane hygiene
/**
 * operations-status-chips.test.mjs — Operations' folded rows say where each section stands (operations-status-chips.js,
 * owner, 10 Dec 2026: "Only do A and B"). The rule that matters most: a date chip shows only what THIS load heard from
 * the server, or what this page has just uploaded — never the device's older copy, never a cache-only answer.
 * Run: node scripts/run-tests.mjs test/operations-status-chips.test.mjs
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** @type {Map<string, string>} */ const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => (store.has(k) ? store.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { docChip, accountsChip, initStatusChips, circularWeekStart, DOC_CHIP_IDS, ACCOUNTS_CHIP_ID } = await import('../operations-status-chips.js');
const { recordDocDate, noteHuddleUploaded, noteCircularUploaded, docDate } = await import('../doc-dates.js');
const { recordLatestNewsletter, noteNewsletterUploaded } = await import('../newsletter-recency.js');

const NOW = new Date(Date.UTC(2026, 11, 10, 9, 0));   // Thu 10 Dec 2026, 09:00

beforeEach(() => { store.clear(); recordDocDate('huddle', null); recordDocDate('circular', null); recordLatestNewsletter(null); });

/** A document whose chips record what is painted on them. */
function fakeDoc() {
    /** @type {Record<string, { textContent: string, classes: Set<string>, classList: { toggle: (c: string, on: boolean) => void } }>} */
    const els = {};
    for (const id of [...Object.values(DOC_CHIP_IDS), ACCOUNTS_CHIP_ID]) {
        const classes = new Set();
        els[id] = { textContent: '', classes, classList: { toggle: (c, on) => { if (on) classes.add(c); else classes.delete(c); } } };
    }
    return { doc: /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => els[id] ?? null }), els };
}

test('a document\'s chip is blank until this page has heard its date', () => {
    recordDocDate('circular', '2026-12-04');   // what the device last heard, from the Calendar
    assert.deepEqual(docChip('circular', false, NOW), { text: '', tone: '' }, 'the device\'s copy alone says nothing');
    assert.deepEqual(docChip('circular', true, NOW), { text: 'Fri 4 Dec', tone: 'ok' }, 'last Friday\'s is this week\'s');
});

// THE CIRCULAR'S WEEK (owner, 10 Dec 2026: "The weekly retail circular comes out every Friday so the chip should read
// green until the following Friday when the next one is due").
test('the circular is green from its Friday until the next Friday, when the next one is due', () => {
    // The instants are built in UTC, which is London in December: CI runs at TZ=America/Los_Angeles, where a local
    // "23:30 Thursday" is already Friday morning in London — the very day the circular's week turns.
    assert.equal(circularWeekStart(new Date(Date.UTC(2026, 11, 10, 9, 0))), '2026-12-04', 'Thursday: the week began last Friday');
    assert.equal(circularWeekStart(new Date(Date.UTC(2026, 11, 11, 9, 0))), '2026-12-11', 'Friday: a new week');
    assert.equal(circularWeekStart(new Date(Date.UTC(2026, 11, 12, 9, 0))), '2026-12-11', 'Saturday');
    assert.equal(circularWeekStart(new Date(Date.UTC(2026, 11, 17, 23, 30))), '2026-12-11', 'Thursday night, the last of the week');
    recordDocDate('circular', '2026-12-04');
    assert.equal(docChip('circular', true, new Date(Date.UTC(2026, 11, 4, 8, 0))).tone, 'ok', 'its own Friday');
    assert.equal(docChip('circular', true, new Date(Date.UTC(2026, 11, 10, 23, 0))).tone, 'ok', 'the Thursday after');
    assert.equal(docChip('circular', true, new Date(Date.UTC(2026, 11, 11, 7, 0))).tone, '', 'the next Friday: due, so a plain date');
    recordDocDate('circular', '2026-12-11');
    assert.equal(docChip('circular', true, new Date(Date.UTC(2026, 11, 11, 7, 0))).tone, 'ok', 'until this week\'s is in');
    assert.equal(docChip('circular', true, new Date(Date.UTC(2026, 11, 10, 9, 0))).tone, 'ok', 'uploaded early, for Friday');
    recordDocDate('circular', '2026-11-27');
    assert.equal(docChip('circular', true, new Date(Date.UTC(2026, 11, 10, 9, 0))).tone, '', 'a fortnight old');
});

test('the Huddle is green for today or later, grey before; the Newsletter is always a plain date', () => {
    recordDocDate('huddle', '2026-12-10');
    assert.deepEqual(docChip('huddle', true, NOW), { text: 'for Thu 10 Dec', tone: 'ok' });
    recordDocDate('huddle', '2026-12-11');
    assert.deepEqual(docChip('huddle', true, NOW), { text: 'for Fri 11 Dec', tone: 'ok' }, 'tomorrow\'s, sent the evening before');
    recordDocDate('huddle', '2026-12-09');
    assert.deepEqual(docChip('huddle', true, NOW), { text: 'for Wed 9 Dec', tone: '' }, 'yesterday\'s is a fact, not a fault');
    recordLatestNewsletter('2026-12-10');
    assert.equal(docChip('newsletter', true, NOW).tone, '', 'the Newsletter has no rhythm, so never green');
});

test('the login accounts\' chip: blank unknown, green when clear, orange with what is outstanding', () => {
    assert.deepEqual(accountsChip(null), { text: '', tone: '' }, 'no answer is never "All set up"');
    assert.deepEqual(accountsChip({ setUp: 0, leavers: 0 }), { text: 'All set up', tone: 'ok' });
    assert.deepEqual(accountsChip({ setUp: 3, leavers: 0 }), { text: '3 not set up', tone: 'warn' });
    assert.deepEqual(accountsChip({ setUp: 0, leavers: 1 }), { text: '1 leaver active', tone: 'warn' });
    assert.deepEqual(accountsChip({ setUp: 2, leavers: 2 }), { text: '2 not set up · 2 leavers active', tone: 'warn' });
});

test('through the entry point: each read paints its chip, and keeps the date as the Calendar would', async () => {
    const { doc, els } = fakeDoc();
    const chips = initStatusChips({
        ready: Promise.resolve(true), doc, now: () => NOW,
        fetchLatest: {
            // The flow filed it under today, arriving at 13:00 — tomorrow's Huddle (doc-dates.js huddleForDate).
            huddle: async () => ({ date: '2026-12-10', uploadedAt: new Date(Date.UTC(2026, 11, 10, 13, 0)), uploadedBy: 'power-automate', storageUrl: 'x' }),
            circular: async () => ({ date: '2026-12-04', storageUrl: 'x' }),
            newsletter: async () => ({ date: '2026-12-01', storageUrl: 'x' }),
        },
    });
    await chips.settled;
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Fri 11 Dec');
    assert.ok(els[DOC_CHIP_IDS.huddle].classes.has('ops-chip--ok'));
    assert.equal(els[DOC_CHIP_IDS.circular].textContent, 'Fri 4 Dec');
    assert.equal(els[DOC_CHIP_IDS.newsletter].textContent, 'Tue 1 Dec');
    assert.equal(docDate('huddle'), '2026-12-11', 'the ☰ menu on this page hears the same date');
});

test('a cache-only answer, a failed read and "none uploaded" all leave the chip blank', async () => {
    recordDocDate('circular', '2026-11-20');   // an old copy on the device
    const { doc, els } = fakeDoc();
    const warn = console.warn; console.warn = () => {};
    try {
        const chips = initStatusChips({
            ready: Promise.resolve(true), doc, now: () => NOW,
            fetchLatest: {
                huddle: async () => ({ date: '2026-12-10', storageUrl: 'x', fromCache: true }),
                circular: async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); },
                newsletter: async () => null,
            },
        });
        await chips.settled;
    } finally { console.warn = warn; }
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, '', 'the device\'s cache is not the server');
    assert.equal(els[DOC_CHIP_IDS.circular].textContent, '', 'a failed read never shows the device\'s older date');
    assert.equal(els[DOC_CHIP_IDS.newsletter].textContent, '', 'none uploaded: nothing to say');
});

test('an upload on this page is heard at once, even where the read failed', async () => {
    const { doc, els } = fakeDoc();
    const warn = console.warn; console.warn = () => {};
    let chips;
    try {
        chips = initStatusChips({
            ready: Promise.resolve(true), doc, now: () => NOW,
            fetchLatest: { huddle: async () => { throw new Error('x'); }, circular: async () => { throw new Error('x'); }, newsletter: async () => { throw new Error('x'); } },
        });
        await chips.settled;
    } finally { console.warn = warn; }
    noteHuddleUploaded('2026-12-10');
    chips.uploaded('huddle');
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Thu 10 Dec');
    noteNewsletterUploaded('2026-12-08');
    chips.uploaded('newsletter');
    assert.equal(els[DOC_CHIP_IDS.newsletter].textContent, 'Tue 8 Dec');
    chips.accounts({ setUp: 0, leavers: 0 });
    assert.equal(els[ACCOUNTS_CHIP_ID].textContent, 'All set up');
    chips.accounts(null);
    assert.equal(els[ACCOUNTS_CHIP_ID].textContent, '', 'a withdrawn audit clears the chip');
    assert.ok(!els[ACCOUNTS_CHIP_ID].classes.has('ops-chip--ok'));
});

test('a hand upload of an older Huddle does not replace a later one the device knows', () => {
    recordDocDate('huddle', '2026-12-11');
    noteHuddleUploaded('2026-12-09');
    assert.equal(docDate('huddle'), '2026-12-11');
    noteHuddleUploaded('2026-12-12');
    assert.equal(docDate('huddle'), '2026-12-12');
});

// ── A CHIP IS TRUE OF NOW, NOT OF THE LOAD (an audit, 16 Dec 2026) ─────────────────────────────────
// The chips were painted once, as each read answered. An Operations page left open overnight — the installed app
// resumes it without a reload — went on calling yesterday's Huddle current the next morning, and never showed the one
// the flow delivered overnight. `refresh()`, which the page calls on a return to the tab, repaints against the clock
// at once and reads again.
test('refresh repaints against the clock at once — yesterday\'s Huddle is grey this morning, even if the read fails', async () => {
    const { doc, els } = fakeDoc();
    let now = new Date(Date.UTC(2026, 11, 15, 20, 0));   // Tue 15 Dec, 20:00
    let offline = false;
    /** @param {any} answer */
    const read = (answer) => async () => { if (offline) throw new Error('offline'); return answer; };
    const chips = initStatusChips({ ready: Promise.resolve(true), doc, now: () => now,
        fetchLatest: { huddle: read({ date: '2026-12-15', uploadedBy: 'G. X', storageUrl: 'x' }),
            circular: read({ date: '2026-12-11', storageUrl: 'x' }), newsletter: read(null) } });
    await chips.settled;
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Tue 15 Dec');
    assert.ok(els[DOC_CHIP_IDS.huddle].classes.has('ops-chip--ok'), 'premise: today\'s Huddle is green');
    now = new Date(Date.UTC(2026, 11, 16, 7, 0));       // the next morning, the page left open
    const warn = console.warn; console.warn = () => {};
    try {
        offline = true;                        // every re-read fails: only the repaint itself can change a chip
        await chips.refresh();
    } finally { console.warn = warn; }
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Tue 15 Dec', 'a failed re-read keeps the date it heard');
    assert.ok(!els[DOC_CHIP_IDS.huddle].classes.has('ops-chip--ok'), 'yesterday\'s Huddle was still green the next morning');
});

test('refresh reads again, and shows the Huddle delivered overnight; a cached answer is still refused', async () => {
    const { doc, els } = fakeDoc();
    let now = new Date(Date.UTC(2026, 11, 15, 20, 0));
    /** @type {any} */ let latest = { date: '2026-12-15', storageUrl: 'x' };
    let reads = 0;
    const chips = initStatusChips({ ready: Promise.resolve(true), doc, now: () => now,
        fetchLatest: { huddle: async () => { reads++; return latest; }, circular: async () => null, newsletter: async () => null } });
    await chips.settled;
    now = new Date(Date.UTC(2026, 11, 16, 7, 0));
    latest = { date: '2026-12-16', storageUrl: 'x', fromCache: true };
    await chips.refresh();
    assert.equal(reads, 2, 'refresh asked the server again');
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Tue 15 Dec', 'the device\'s copy is not the server\'s');
    latest = { date: '2026-12-16', storageUrl: 'x' };
    await chips.refresh();
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Wed 16 Dec');
    assert.ok(els[DOC_CHIP_IDS.huddle].classes.has('ops-chip--ok'));
});

test('only the read asked last records: an earlier answer landing late cannot step a date back', async () => {
    const { doc, els } = fakeDoc();
    const now = new Date(Date.UTC(2026, 11, 16, 7, 0));
    /** @type {Array<(v: any) => void>} */ const land = [];
    const chips = initStatusChips({ ready: Promise.resolve(true), doc, now: () => now,
        fetchLatest: { huddle: () => new Promise(r => { land.push(r); }), circular: async () => null, newsletter: async () => null } });
    const second = chips.refresh();
    for (let i = 0; i < 10; i++) await Promise.resolve();   // both reads are out
    assert.equal(land.length, 2, 'premise: two reads are out');
    land[1]({ date: '2026-12-16', storageUrl: 'x' });   // the later read answers first…
    await second;
    land[0]({ date: '2026-12-15', storageUrl: 'x' });   // …and the load's, from before the overnight upload, lands after
    await chips.settled;
    assert.equal(els[DOC_CHIP_IDS.huddle].textContent, 'for Wed 16 Dec', 'an older answer painted over the newer one');
    assert.equal(docDate('huddle'), '2026-12-16');
});

// The twin, with this page's own upload between the two: `uploaded` ordered nothing against a read already out, so the
// load's read — sent before the upload committed — landed after it and put last week's date back on the chip and in
// the ☰ menu (operations-2 audit, 18 Dec 2026).
test('a read sent before this page\'s upload, landing after it, cannot step the uploaded date back', async () => {
    const { doc, els } = fakeDoc();
    const now = new Date(Date.UTC(2026, 11, 18, 9, 0));   // Fri 18 Dec
    /** @type {Array<(v: any) => void>} */ const land = [];
    const chips = initStatusChips({ ready: Promise.resolve(true), doc, now: () => now,
        fetchLatest: { huddle: async () => null, circular: () => new Promise(r => { land.push(r); }), newsletter: async () => null } });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    assert.equal(land.length, 1, 'premise: the load\'s read is out');
    noteCircularUploaded('2026-12-18');   // what the card records on its own upload (doc-upload.js)
    chips.uploaded('circular');
    assert.equal(els[DOC_CHIP_IDS.circular].textContent, 'Fri 18 Dec');
    land[0]({ date: '2026-12-11', storageUrl: 'x' });   // last week's, read before the upload committed
    await chips.settled;
    assert.equal(els[DOC_CHIP_IDS.circular].textContent, 'Fri 18 Dec', 'the late read stepped the chip back');
    assert.equal(docDate('circular'), '2026-12-18', 'and the ☰ menu with it');
    assert.ok(els[DOC_CHIP_IDS.circular].classes.has('ops-chip--ok'));
});
