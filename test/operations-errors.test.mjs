// @ts-check
// @lane unit
/**
 * operations-errors.js — the Error Log card: two reads that overlap paint only the NEWEST; a cut list with no
 * counted error shown leaves the header chip BLANK, never "0+"; and one row's Resolve says what it resolved in
 * the row's own words and hands the keyboard's focus on rather than dropping it.
 *
 * A notification tap, the retry button and the refresh after "Resolve all shown" each start a read,
 * and nothing stopped an older one landing last and repainting the card, its header chip and the
 * Needs-attention strip with entries since resolved (whole-app review, 24 Nov 2026). The chip and the Resolve
 * tests are the Operations audit's (16 Dec 2026): "0+" on a folded card, "Error from unknown", a slow-save
 * diagnostic announced as an "Error", and focus left on <body> after a keyboard Resolve. The stack is a named,
 * focusable region, because it scrolls in its own box (drawing audit B7).
 *
 * Driven through a small fake DOM, with the Firebase boundary mocked: the read is a promise the test
 * resolves by hand, in the order it chooses.
 *
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/operations-errors.test.mjs
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

/** @type {Array<{ resolve: (v: any) => void, reject: (e: any) => void }>} */
const reads = [];
mock.module('../session.js', { namedExports: { sessionReady: Promise.resolve() } });
mock.module('../firebase-client.js', { namedExports: {
    withClaimRetry: (/** @type {() => any} */ fn) => fn(),
    getClientErrors: () => new Promise((resolve, reject) => { reads.push({ resolve, reject }); }),
    resolveClientError: async (/** @type {string} */ id) => {
        const refused = refuse.has(id);
        sent.push(id);
        await holdRow;
        if (refused) throw new Error('denied');
    },
} });
/** Every id sent, in order; and what a resolve waits on before it answers. @type {string[]} */
const sent = [];
/** @type {Promise<any>|null} */ let holdRow = null;
/** Ids whose resolve the fake server refuses. @type {Set<string>} */
const refuse = new Set();
const PAGE_META = { admin: { emoji: '🛠️', label: 'Admin' } };
/** Each redraw: the rows the card held when it asked, and when it put the reader back. @type {number[][]} */
const _place = [];
mock.module('../operations-reports.js', { namedExports: {
    cardLoadError: (/** @type {any} */ content, /** @type {string} */ message) => {
        content.innerHTML = '';
        content.appendChild(Object.assign(fakeEl('p'), { textContent: message }));
    },
    relativeTime: () => 'just now',
    PAGE_META,
    // The real one is operations-reports.test.mjs's; what this card must do is ask before it empties and put back after.
    keepPlace: (/** @type {any} */ list) => { const rows = list.children.length; return () => { _place.push([rows, list.children.length]); }; },
    metaFor: (/** @type {any} */ t, /** @type {any} */ id) => (typeof id === 'string' && Object.hasOwn(t, id) ? t[id] : null),
} });
mock.module('../slow-save.js', { namedExports: { withSlowSaveNotice: (/** @type {any} */ p) => p } });

/** A stand-in element: enough of the DOM for the card to render into, click and move focus through.
 *  A disabled control that holds the focus drops it to <body>, as a browser's focus fix-up does.
 *  @param {string} tag */
function fakeEl(tag) {
    /** @type {any} */
    const el = {
        tagName: tag.toUpperCase(), children: /** @type {any[]} */ ([]), attrs: /** @type {Record<string,string>} */ ({}),
        className: '', textContent: '', parent: null,
        // A browser's own default: a control is in the Tab order, anything else is not until code puts it there.
        tabIndex: /^(BUTTON|A|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(tag.toUpperCase()) ? 0 : -1, get ownerDocument() { return doc; }, listeners: /** @type {Record<string, Function[]>} */ ({}),
        _disabled: false,
        get disabled() { return el._disabled; },
        set disabled(/** @type {boolean} */ v) { el._disabled = v; if (v && doc.activeElement === el) doc.activeElement = doc.body; },
        set innerHTML(/** @type {string} */ _v) { el.children.forEach((/** @type {any} */ c) => { c.parent = null; }); el.children = []; },
        appendChild(/** @type {any} */ c) { if (typeof c === 'object' && c) c.parent = el; el.children.push(c); return c; },
        append(/** @type {any[]} */ ...cs) { cs.forEach(c => el.appendChild(c)); },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { el.attrs[k] = String(v); },
        removeAttribute(/** @type {string} */ k) { delete el.attrs[k]; },
        addEventListener(/** @type {string} */ type, /** @type {Function} */ fn) { (el.listeners[type] ||= []).push(fn); },
        click() { return Promise.all((el.listeners.click || []).map((/** @type {Function} */ fn) => fn())); },
        focus() { doc.activeElement = el; },
        get nextElementSibling() {
            const sibs = el.parent?.children.filter((/** @type {any} */ c) => typeof c === 'object') ?? [];
            return sibs[sibs.indexOf(el) + 1] ?? null;
        },
        querySelector(/** @type {string} */ sel) {
            // Only the selector the card asks of a row: a Resolve button that is not disabled.
            if (sel !== '.error-resolve-btn:not(:disabled)') return null;
            return all(el).find(c => c !== el && /\berror-resolve-btn\b/.test(c.className) && !c.disabled) ?? null;
        },
        remove() {
            if (doc.activeElement === el) doc.activeElement = doc.body;
            if (el.parent) el.parent.children = el.parent.children.filter((/** @type {any} */ c) => c !== el);
            el.parent = null;
        },
        classList: { add(/** @type {string} */ c) { el.className += ` ${c}`; }, remove() {} },
    };
    return el;
}
/** Every element in a subtree. @param {any} el @returns {any[]} */
const all = (el) => [el, ...el.children.filter((/** @type {any} */ c) => typeof c === 'object').flatMap(all)];
/** Every text in a subtree, flattened. @param {any} el @returns {string[]} */
const texts = (el) => [el.textContent, ...el.children.flatMap(texts)].filter(Boolean);

/** @type {any} */
const doc = {
    body: { tagName: 'BODY' },
    activeElement: null,
    getElementById: (/** @type {string} */ id) => ({ errorLogContent: content, errorLogCountChip: chip })[id] ?? null,
    createElement: fakeEl,
    createTextNode: (/** @type {string} */ text) => text,
};
doc.activeElement = doc.body;
const content = fakeEl('div');
const chip = fakeEl('span');
/** @type {any} */ (globalThis).document = doc;
/** @type {any} */ (globalThis).window = { addEventListener() {} };

const { initErrorLog, errorChipText, resolvedLine } = await import('../operations-errors.js');
const { UNCONFIRMED_CODE } = await import('../claim-retry.js');

const flush = () => new Promise((r) => setTimeout(r, 0));
const entry = (/** @type {string} */ id, /** @type {string} */ message) => ({ id, message, resolved: false, memberName: 'A. Member', page: 'admin.html' });

// Read again on every return to the tab, and the admin goes to paste a row's details into Claude and comes back.
test('a second read keeps the reader\'s place: asked before the card is emptied, put back once it is drawn', async () => {
    const first = initErrorLog({}); await flush();
    reads.at(-1)?.resolve({ errors: [entry('p', 'one'), entry('q', 'two')] }); await first;
    _place.length = 0;
    const again = initErrorLog({}); await flush();
    reads.at(-1)?.resolve({ errors: [entry('p', 'one'), entry('q', 'two')] }); await again;
    assert.equal(_place.length, 1, 'put back once');
    assert.ok(_place[0][0] > 2 && _place[0][0] === _place[0][1], `the rows as they stood, and as drawn again: ${_place[0]}`);
    reads.length = 0;
});

test('an older read that lands LAST does not repaint over the newer one', async () => {
    /** @type {number[]} */ const strip = [];
    const opts = { onAttention: (/** @type {number} */ n) => { strip.push(n); }, onWithdraw: () => { strip.push(-1); } };
    const older = initErrorLog(opts);
    await flush();
    const newer = initErrorLog(opts);
    await flush();
    assert.equal(reads.length, 2, 'both reads started');
    reads[1].resolve({ errors: [entry('b', 'the newer read')] });
    await newer;
    reads[0].resolve({ errors: [entry('a', 'stale one'), entry('c', 'stale two'), entry('d', 'stale three')] });
    await older;
    const shown = texts(content).join(' | ');
    assert.ok(shown.includes('the newer read'), shown);
    assert.ok(!shown.includes('stale'), `the older snapshot repainted the card: ${shown}`);
    assert.equal(chip.textContent, '1', 'the header chip carries the newer count');
    assert.deepEqual(strip, [1], 'the strip was told only by the newest read');
});

test('an older read that FAILS last does not wipe the newer card or withdraw its count', async () => {
    reads.length = 0;
    /** @type {number[]} */ const strip = [];
    const opts = { onAttention: (/** @type {number} */ n) => { strip.push(n); }, onWithdraw: () => { strip.push(-1); } };
    const older = initErrorLog(opts);
    await flush();
    const newer = initErrorLog(opts);
    await flush();
    reads[1].resolve({ errors: [entry('b', 'fresh entry'), entry('e', 'another fresh entry')] });
    await newer;
    reads[0].reject(new Error('offline'));
    await older;
    assert.ok(texts(content).join(' | ').includes('fresh entry'));
    assert.equal(chip.textContent, '2');
    assert.deepEqual(strip, [2]);
});

/** Every element of a class, in document order. @param {string} cls */
const byClass = (cls) => all(content).filter(c => new RegExp(`\\b${cls}\\b`).test(c.className));
/** Load the card with these entries and wait for it to paint. @param {object} got @param {object} [opts] */
async function load(got, opts = {}) {
    reads.length = 0;
    const done = initErrorLog(opts);
    await flush();
    reads[0].resolve(got);
    await done;
}
const statusText = () => all(content).find(c => c.attrs?.role === 'status')?.textContent;

test('the chip is attentionBadge\'s spelling, but BLANK for a cut list with no counted error shown — never "0+"', () => {
    assert.equal(errorChipText(3, true), '3+');
    assert.equal(errorChipText(2, false), '2');
    assert.equal(errorChipText(0, false), '');
    assert.equal(errorChipText(0, true), '', 'a zero that is only a floor is blank on the chip; the strip says it in words');
});

test('through the card: 100 slow-save diagnostics and more to load — the chip is blank, the strip still told it was cut', async () => {
    /** @type {any[]} */ const told = [];
    const diag = Array.from({ length: 100 }, (_, i) => ({ id: `d${i}`, message: `Slow save (diagnostic) — row ${i}`, resolved: false, memberName: 'A. Member', page: 'admin.html' }));
    await load({ errors: diag, truncated: true }, { onAttention: (/** @type {number} */ n, /** @type {any} */ extra) => told.push([n, extra.truncated]) });
    assert.equal(chip.textContent, '', `the chip read "${chip.textContent}"`);
    assert.deepEqual(told, [[0, true]], 'the strip hears the count AND that the list was cut, and words it itself');
});

test('one row\'s Resolve: the next waiting row\'s Resolve takes the focus, the group count drops, the tile ticks, the row is named', async () => {
    refuse.clear();
    await load({ errors: [entry('a', 'first fault'), entry('b', 'second fault')] });
    const [first, second] = byClass('error-resolve-btn');
    const label = byClass('error-group-label--open')[0];
    assert.equal(label.textContent, 'Waiting on you · 2');
    first.focus();
    await first.click();
    assert.equal(doc.activeElement, second, 'focus went to the next row\'s Resolve, not to <body>');
    assert.equal(label.textContent, 'Waiting on you · 1', 'the group count follows the row');
    assert.equal(byClass('error-tile')[0].textContent, '✓');
    assert.equal(statusText(), 'Error from A. Member marked resolved');
    // The last one waiting: the focus goes to the list itself.
    await second.click();
    assert.equal(doc.activeElement, content, 'with nothing left waiting, the list takes the focus');
    assert.equal(content.tabIndex, -1, 'focusable from code only');
    assert.equal(label.textContent, 'Waiting on you · 0');
});

test('a tap with no focus on the button (Safari never focuses one on a click) leaves the focus where it was', async () => {
    await load({ errors: [entry('a', 'first fault'), entry('b', 'second fault')] });
    doc.activeElement = doc.body;
    await byClass('error-resolve-btn')[0].click();
    assert.equal(doc.activeElement, doc.body, 'a pointer tap is not moved on to the next row');
});

test('a Resolve that fails gives the focus back to its own button, to try again', async () => {
    refuse.add('a');
    try {
        await load({ errors: [entry('a', 'first fault')] });
        const btn = byClass('error-resolve-btn')[0];
        btn.focus();
        await btn.click();
        assert.equal(doc.activeElement, btn);
        assert.equal(btn.disabled, false);
    } finally { refuse.clear(); }
});

test('the announcement says the row\'s own words: a slow save is not an "Error", and nobody named is "name not known"', async () => {
    await load({ errors: [{ id: 'd', message: 'Slow save (diagnostic) — a write took 12s', resolved: false, memberName: 'unknown', page: 'admin.html' }] });
    await byClass('error-resolve-btn')[0].click();
    assert.equal(statusText(), 'Slow save marked resolved — name not known');
    assert.equal(resolvedLine({ count: 1, diagnostic: false, name: null }), 'Error marked resolved — name not known');
    assert.equal(resolvedLine({ count: 3, diagnostic: true, name: 'A. Member' }), '3 reports of this slow save marked resolved');
    assert.equal(resolvedLine({ count: 2, diagnostic: false, name: null }), '2 reports of this error marked resolved');
});

test('a row names its page from PAGE_META — the reports\' one table — with its emoji on the tile', async () => {
    await load({ errors: [entry('a', 'a fault')] });
    assert.equal(byClass('error-tile')[0].textContent, '🛠️');
    assert.equal(byClass('error-page')[0].textContent, 'Admin');
});

test('a stack, which scrolls in its own box, is a named region a keyboard can reach (axe scrollable-region-focusable)', async () => {
    await load({ errors: [{ ...entry('a', 'a fault'), stack: 'at save (admin.js:12)' }, entry('b', 'no stack')] });
    const stacks = byClass('error-stack').filter(c => c.className === 'error-stack');
    assert.equal(stacks.length, 1, 'premise: one row has a stack, the other none');
    assert.equal(stacks[0].tagName, 'PRE');
    assert.equal(stacks[0].tabIndex, 0, 'in the Tab order');
    assert.equal(stacks[0].attrs.role, 'region');
    assert.equal(stacks[0].attrs['aria-label'], 'Technical details');
});

// A "Resolve all shown" that partly failed returned before touching any row: the rows that DID resolve kept their open
// styling and their own Resolve — whose press re-stamps `resolvedAt`, a new 90-day clock — and "Waiting on you · 3"
// stood over a chip saying 1 (operations-2 audit, 18 Dec 2026).
test('a partly failed "Resolve all shown" draws the rows it resolved as resolved, and leaves only the failure waiting', async () => {
    refuse.clear();
    refuse.add('b');
    try {
        await load({ errors: [entry('a', 'first fault'), entry('b', 'second fault'), entry('c', 'third fault')] });
        assert.equal(byClass('error-resolve-btn').length, 3, 'premise: three rows waiting');
        await byClass('error-resolve-all-btn')[0].click();
        const rows = byClass('error-row');
        const resolved = rows.map(r => /\berror-row--resolved\b/.test(r.className));
        assert.deepEqual(resolved, [true, false, true], 'the two that resolved are drawn resolved; the refused one is not');
        assert.deepEqual(byClass('error-tile').map(t => t.textContent), ['✓', '🛠️', '✓']);
        const left = byClass('error-resolve-btn');
        assert.equal(left.length, 1, 'only the refused row keeps a Resolve to press');
        assert.ok(all(rows[1]).includes(left[0]), 'and it is the refused row\'s own');
        assert.equal(byClass('error-group-label--open')[0].textContent, 'Waiting on you · 1', 'the group count agrees with the chip');
        assert.equal(chip.textContent, '1');
    } finally { refuse.clear(); }
});

// Both Resolves pressed: "Resolve all shown" landed while the row's own was out and replaced the row's list, and the
// row matched its answers to the NEW list by position — so the refused report was dropped as resolved, and pressing
// Resolve again sent nothing and announced it done (whole-app review, 23 Dec 2026).
test('a row\'s Resolve that answers after a partly failed "Resolve all shown" keeps the report nobody resolved', async () => {
    refuse.clear(); refuse.add('b'); sent.length = 0;
    try {
        await load({ errors: [entry('a', 'same fault'), entry('b', 'same fault'), entry('c', 'another')] });
        const row = byClass('error-resolve-btn').find(b => /2/.test(b.textContent));
        assert.ok(row, 'premise: one row stands for two reports');
        /** @type {() => void} */ let answer = () => {};
        holdRow = new Promise(r => { answer = () => r(undefined); });
        const pressed = row.click();
        holdRow = null;
        await byClass('error-resolve-all-btn')[0].click();
        answer(); await pressed;
        assert.equal(chip.textContent, '1', 'the refused report is still waiting');
        sent.length = 0; refuse.clear();
        await row.click();
        assert.deepEqual(sent, ['b'], 'Resolve again sends the one that failed');
    } finally { refuse.clear(); holdRow = null; }
});

// The other order: a row's own Resolve settles while "Resolve all shown" is still sending, or after it ended with an
// outcome nobody knows. Its count-down handed the button back, and a second press re-stamped every entry.
test('a row\'s Resolve never hands "Resolve all shown" back while it is sending, or after an outcome nobody knows', async () => {
    await load({ errors: [entry('a', 'first fault'), entry('b', 'second fault'), entry('c', 'third fault')] });
    const allBtn = byClass('error-resolve-all-btn')[0], [rowA, rowB] = byClass('error-resolve-btn');
    const held = () => { /** @type {(e?: Error) => void} */ let settle = () => {}; holdRow = new Promise((r, j) => { settle = e => (e ? j(e) : r(undefined)); }); return settle; };
    try {
        const batchAnswers = held(), batch = allBtn.click();
        holdRow = null;
        await rowA.click();
        assert.equal(chip.textContent, '2', 'premise: the row landed');
        assert.deepEqual([allBtn.disabled, allBtn.textContent], [true, 'Resolving…']);
        batchAnswers(Object.assign(new Error('no answer'), { code: UNCONFIRMED_CODE })); await batch;
        assert.deepEqual([allBtn.disabled, allBtn.textContent], [true, '2 not confirmed'], 'premise: nobody knows');
        await rowB.click();
        assert.deepEqual([allBtn.disabled, allBtn.textContent], [true, '2 not confirmed'], 'still off: the write gate would refuse it');
    } finally { holdRow = null; }
});

// The slow save people leave the tab for: every return reads the list again, so the row that was pressed has left the
// page when the answer comes. Said on it, the admin was told nothing, and a resolved entry was still shown waiting.
test('a Resolve that answers after a return to the tab drew the list again is answered on the row on the page now', async () => {
    const { document: page } = domFrom('<div id="errorLogContent"></div><span id="errorLogCountChip"></span>');
    const restore = installDom(page);
    const $ = (/** @type {string} */ sel) => /** @type {any} */ (page.querySelector(sel));
    /** Press, come back to the tab (which reads the list again), then the answer. @param {string} button @param {Error|null} answer */
    const lateAnswer = async (button, answer) => {
        await load({ errors: [entry('a', 'first fault'), entry('b', 'second fault')] });
        /** @type {() => void} */ let settle = () => {};
        holdRow = new Promise((r, j) => { settle = () => (answer ? j(answer) : r(undefined)); });
        const old = $(button);
        old.click();
        holdRow = null;
        await load({ errors: [entry('a', 'first fault'), entry('b', 'second fault')] });
        assert.equal(old.isConnected, false, 'premise: the pressed button has left the page');
        reads.length = 0;
        settle(); await flush(); await flush();
    };
    try {
        for (const [button, row] of [['.error-resolve-btn', '[data-row="a"]'], ['.error-resolve-all-btn', '[data-row="toolbar"]']]) {
            await lateAnswer(button, new Error('refused'));
            assert.match($(`${row} [role="alert"]`)?.textContent ?? '', /resolve/, `${button}: a refusal is said`);
            assert.equal($(button).disabled, false, `${button}: and can be tried again`);
            await lateAnswer(button, Object.assign(new Error('no answer'), { code: UNCONFIRMED_CODE }));
            assert.match($(`${row} [role="alert"]`)?.textContent ?? '', /./, `${button}: so is an outcome nobody knows`);
            assert.equal($(button).disabled, true, `${button}: which the write gate would refuse again`);
        }
        await lateAnswer('.error-resolve-btn', null);
        assert.equal(reads.length, 1, 'one that landed reads the list again, or it is still shown waiting');
        reads[0].resolve({ errors: [entry('b', 'second fault')] }); await flush();
        assert.equal($('[data-row="a"]'), null);
        assert.equal($('[role="status"]').textContent, 'Error from A. Member marked resolved');
    } finally { holdRow = null; restore(); }
});
