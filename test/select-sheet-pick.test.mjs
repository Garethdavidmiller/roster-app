// @ts-check
// @lane hygiene
/**
 * WHEN A PICK IS APPLIED — organised by what a wrong answer COSTS.
 *
 * `openOptionSheet` reports a tapped row to its caller, and the WHEN is a rule with two failure
 * directions that are not symmetrical:
 *
 *   TOO EARLY is the dangerous one and it is intermittent. The sheet's close issues a
 *   `history.back()` whose popstate arrives later; a caller that opens a dialog before that echo
 *   pushes an entry the traversal then pops, so the dialog closes itself the instant it opened.
 *   The Link Designer grid editor opens `promptDialog` from exactly this callback. Nothing errors, and it
 *   depends on how fast the browser answers, so it does not reproduce on demand.
 *
 *   TOO LATE only costs time — but it cost every pick in the app 320 ms for six releases, a fixed
 *   timer standing in for two events the overlay already reports (v23.61 replaced it).
 *
 * So the contract pinned here is ORDER, not duration: the caller's preview fires on the tap, the
 * pick fires when — and only when — the lightbox's close() promise has resolved, and a dismissed
 * sheet fires neither. The lightbox is a fake with a hand-held promise, because the moment being
 * tested is the gap between two events, and a real fade would close it before an assertion ran.
 *
 * Part of test:hygiene. Run: node scripts/run-tests.mjs test/select-sheet-pick.test.mjs
 */
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ── A FAKE DOCUMENT, just enough for the sheet to build itself and a row to be tapped ─────────────
function fakeEl(/** @type {string} */ tag) {
    const classes = new Set();
    /** @type {Record<string, string>} */ const attrs = {};
    /** @type {Record<string, Function[]>} */ const listeners = {};
    /** @type {any} */
    const el = {
        tagName: tag.toUpperCase(),
        get className() { return [...classes].join(' '); },
        set className(v) { classes.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c), contains: (/** @type {string} */ c) => classes.has(c) },
        dataset: {},
        children: /** @type {any[]} */ ([]),
        parentNode: /** @type {any} */ (null),
        textContent: '',
        disabled: false,
        type: '',
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { attrs[k] = String(v); },
        getAttribute(/** @type {string} */ k) { return attrs[k] ?? null; },
        appendChild(/** @type {any} */ c) { el.children.push(c); c.parentNode = el; return c; },
        append(/** @type {any[]} */ ...cs) { cs.forEach(c => el.appendChild(c)); },
        insertBefore(/** @type {any} */ c) { el.children.unshift(c); c.parentNode = el; return c; },
        addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (listeners[t] ??= []).push(fn); },
        removeEventListener() {},
        dispatchEvent(/** @type {any} */ ev) { (listeners[ev.type] ?? []).forEach(fn => fn(ev)); return true; },
        /** `.closest('.picker-opt[data-value]')` — the only selector the click handler uses. */
        closest(/** @type {string} */ sel) {
            assert.equal(sel, '.picker-opt[data-value]', 'the handler asks for the row selector');
            /** @type {any} */ let n = el;
            while (n) { if (n.classList?.contains('picker-opt') && n.dataset?.value !== undefined) return n; n = n.parentNode; }
            return null;
        },
        _fire(/** @type {string} */ t, /** @type {any} */ ev = {}) { (listeners[t] ?? []).forEach(fn => fn(ev)); },
    };
    return el;
}

/** @type {any} */ let body;
/** @type {any} */ global.document = { createElement: fakeEl, body: null };

// ── A FAKE LIGHTBOX whose close() promise the test holds ────────────────────────────────────────
// It honours its OPTIONS the way createLightbox does (test audit, 7 Nov 2026): the ✕ and a backdrop
// tap call close(), close() runs `onClose`, the landing runs `afterClose`. It used to ignore them, so
// the sheet's own close paths were never exercised here, and a pick reported from a close callback
// would never have been seen.
/** @type {Array<() => void>} */ let _landers = [];
let _opens = 0, _closes = 0;
/** @type {any} */ let _lbOpts = null;
const fakeLightbox = (/** @type {any} */ opts = {}) => {
    _lbOpts = opts;
    const lb = {
        open() { _opens++; opts.onOpen?.(); },
        close() {
            _closes++;
            opts.onClose?.();
            return new Promise(res => { _landers.push(() => { opts.afterClose?.(); res(); }); });
        },
    };
    opts.closeBtn?.addEventListener('click', () => lb.close());
    opts.overlay?.addEventListener('click', (/** @type {any} */ e) => { if (e.target === opts.overlay) lb.close(); });
    return lb;
};
const land = () => { const fns = _landers; _landers = []; fns.forEach(fn => fn()); };
const microtasks = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

/* The sheet appends itself to `document.body`. The list is found BY CLASS, not by child index:
   it was `content.children[2]` until v23.68, and adding the search box between the head and the
   list moved it — a positional handle breaks on a change that is correct, and the failure reads
   as a product bug rather than as a test reaching for the wrong thing. */
const sheetList = () => {
    const overlay = body.children[body.children.length - 1];
    return overlay.children[0].children.find(
        (/** @type {any} */ c) => c.classList.contains('picker-list'));
};
function rows() {
    const list = sheetList();
    return /** @type {any[]} */ (list.children.flatMap((/** @type {any} */ g) => g.children.filter((/** @type {any} */ c) => c.classList.contains('picker-opt'))));
}
// `?.` because a list whose handler has been retired is a list a real tap does nothing on.
const tap = (/** @type {any} */ row) => { sheetList().onclick?.({ target: row }); };

let mod;
let _n = 0;
beforeEach(async () => {
    body = fakeEl('body');
    global.document.body = body;
    _landers = []; _opens = 0; _closes = 0;
    // A fresh module per test: the sheet is a module-level singleton.
    mod = await import(`../select-sheet.js?pick=${++_n}`);
});

const GROUPS = [{ label: '', options: [
    { value: 'a', label: 'A. Haexample',  meta: '', disabled: false },
    { value: 'b', label: 'G. Miller', meta: '', disabled: false },
] }];

// ── WHAT THE SEARCH BOX IS CALLED (whole-app check, Nov 2026) ────────────────────────────────────
// A caller that can say what its list holds names the box itself; one that does not gets the rule's
// own answer (`searchLabelFor`, select-sheet.test.mjs), never its question welded onto "Search".
describe('the search box takes the caller\'s name for it, and the rule\'s otherwise', () => {
    /** The sheet's search field, found by class. @returns {any} */
    const searchBox = () => {
        /** @param {any} n @returns {any} */
        const find = (n) => n.classList?.contains('picker-search-input') ? n : (n.children ?? []).map(find).find(Boolean);
        return find(body);
    };
    test('openOptionSheet: `searchLabel` wins; without it a question title gives "Search"', () => {
        mod.openOptionSheet({ title: 'Which pay period?', searchLabel: 'Search pay periods', groups: GROUPS, createLightbox: fakeLightbox, onPick: () => {} });
        assert.equal(searchBox().getAttribute('aria-label'), 'Search pay periods');
        mod.openOptionSheet({ title: 'Which pay period?', groups: GROUPS, createLightbox: fakeLightbox, onPick: () => {} });
        assert.equal(searchBox().getAttribute('aria-label'), 'Search', 'the previous sheet\'s name was kept, or the question was welded on');
    });
    test('enhanceSelect and initSelectSheets hand the caller\'s name through to the sheet', () => {
        const option = { tagName: 'OPTION', value: 'p1', textContent: 'Period 1', dataset: {}, hidden: false, disabled: false };
        const select = fakeEl('select');
        Object.assign(select, { children: [option], options: [option], value: 'p1', selectedIndex: 0, labels: [], hidden: false, tabIndex: 0, id: 'periodSelect' });
        body.appendChild(select);
        /** @type {any} */ (global.document).getElementById = (/** @type {string} */ id) => (id === 'periodSelect' ? select : null);
        try {
            mod.initSelectSheets([{ id: 'periodSelect', title: 'Which pay period?', searchLabel: 'Search pay periods' }], { createLightbox: fakeLightbox });
            const trigger = body.children.find((/** @type {any} */ c) => c.id === 'periodSelectTrigger');
            assert.equal(trigger.disabled, false, 'premise: a trigger a member can press');
            trigger._fire('click');
            assert.equal(searchBox().getAttribute('aria-label'), 'Search pay periods');
        } finally { delete (/** @type {any} */ (global.document)).getElementById; }
    });
});

// ── A CALLER'S OWN FACE AND ROW NAMES (the Pay Calculator's payslip, since its move to Satin only, 2.8) ─────────────
// Pay's dress rewrote the closed control's words and the list's ● after select-sheet.js had drawn them; the page now hands
// its words to the control. Through initSelectSheets, the entry point the page calls: the face, its name, the sizer that
// keeps the control's width, the rows, and the face on the tap.
describe('a caller\'s own face and row names reach the control', () => {
    test('initSelectSheets hands a spec\'s face and the call\'s drawName through; the sizer keeps the option\'s words', () => {
        const option = { tagName: 'OPTION', value: 'p36', textContent: '● Paid 20 November 2026 · P36', dataset: {}, hidden: false, disabled: false };
        const other = { tagName: 'OPTION', value: 'p32', textContent: 'Paid 23 October 2026 · P32', dataset: {}, hidden: false, disabled: false };
        const select = fakeEl('select');
        Object.assign(select, { children: [option, other], options: [option, other], value: 'p36', selectedIndex: 0, labels: [], hidden: false, tabIndex: 0, id: 'periodSelect' });
        body.appendChild(select);
        /** @type {any} */ (global.document).getElementById = (/** @type {string} */ id) => (id === 'periodSelect' ? select : null);
        /** @type {string[]} */ const drawn = [];
        const face = (/** @type {string} */ label) => ({ shown: `shown:${label}`, spoken: `spoken:${label}` });
        try {
            mod.initSelectSheets([{ id: 'periodSelect', title: 'Which pay period?', face }],
                { createLightbox: fakeLightbox, drawName: (/** @type {any} */ n) => drawn.push(n.textContent) });
            const trigger = body.children.find((/** @type {any} */ c) => c.id === 'periodSelectTrigger');
            const [shown, sizer] = trigger.children;
            assert.equal(shown.textContent, `shown:${option.textContent}`, 'the face is the caller\'s');
            assert.equal(trigger.getAttribute('aria-label'), `Which pay period? spoken:${option.textContent}`, 'and so is its name, after the title');
            assert.equal(sizer.textContent, option.textContent, 'the sizer keeps the widest option\'s own words');
            trigger._fire('click');
            assert.deepEqual(drawn, [option.textContent, other.textContent], 'every row\'s name, in its own words, to the caller');
            tap(rows()[1]);
            assert.equal(shown.textContent, `shown:${other.textContent}`, 'the face on the tap is the caller\'s too');
        } finally { delete (/** @type {any} */ (global.document)).getElementById; }
    });
    test('without them, nothing changes: the face and the name are the option\'s words', () => {
        const option = { tagName: 'OPTION', value: 'a', textContent: 'A. Haexample', dataset: {}, hidden: false, disabled: false };
        const select = fakeEl('select');
        Object.assign(select, { children: [option], options: [option], value: 'a', selectedIndex: 0, labels: [], hidden: false, tabIndex: 0, id: 'who' });
        body.appendChild(select);
        mod.enhanceSelect(select, { title: 'Whose?', createLightbox: fakeLightbox });
        const trigger = body.children.find((/** @type {any} */ c) => c.id === 'whoTrigger');
        assert.equal(trigger.children[0].textContent, 'A. Haexample');
        assert.equal(trigger.getAttribute('aria-label'), 'Whose? A. Haexample');
        // A title with no stop of its own still takes the full stop that separates it from the choice.
        const option2 = { ...option };
        const select2 = fakeEl('select');
        Object.assign(select2, { children: [option2], options: [option2], value: 'a', selectedIndex: 0, labels: [], hidden: false, tabIndex: 0, id: 'who2' });
        body.appendChild(select2);
        mod.enhanceSelect(select2, { title: 'Member', createLightbox: fakeLightbox });
        assert.equal(body.children.find((/** @type {any} */ c) => c.id === 'who2Trigger').getAttribute('aria-label'), 'Member. A. Haexample');
    });
});

describe('too EARLY — the pick must wait for the close to land', () => {
    test('the pick is not reported while the close is still landing, and is reported once it has', async () => {
        /** @type {string[]} */ const picked = [];
        mod.openOptionSheet({ title: 't', groups: GROUPS, current: 'a', createLightbox: fakeLightbox, onPick: (/** @type {string} */ v) => picked.push(v) });
        assert.equal(_opens, 1);
        tap(rows()[1]);
        assert.equal(_closes, 1, 'the tap closes the sheet');
        await microtasks();
        assert.deepEqual(picked, [], 'NOT yet — the close has not landed. This is the whole test');
        land();
        await microtasks();
        assert.deepEqual(picked, ['b'], 'and exactly once when it has');
    });

    test('a factory whose close() returns nothing still reports the pick (the fakes elsewhere)', async () => {
        /** @type {string[]} */ const picked = [];
        const voidLightbox = () => ({ open() {}, close() {} });
        mod.openOptionSheet({ title: 't', groups: GROUPS, createLightbox: voidLightbox, onPick: (/** @type {string} */ v) => picked.push(v) });
        tap(rows()[0]);
        await microtasks();
        assert.deepEqual(picked, ['a']);
    });
});

describe('the preview fires ON THE TAP — that is what makes a pick read as instant', () => {
    test('onPreview runs synchronously with the value, before the close has landed', async () => {
        /** @type {string[]} */ const previewed = [];
        /** @type {string[]} */ const picked = [];
        mod.openOptionSheet({ title: 't', groups: GROUPS, createLightbox: fakeLightbox,
            onPreview: (/** @type {string} */ v) => previewed.push(v), onPick: (/** @type {string} */ v) => picked.push(v) });
        tap(rows()[1]);
        assert.deepEqual(previewed, ['b'], 'synchronously, on the tap');
        assert.deepEqual(picked, [], 'while the pick still waits');
        land(); await microtasks();
        assert.deepEqual(picked, ['b']);
    });

    test('enhanceSelect paints the trigger face on the tap and applies the value on the landing', async () => {
        const options = [
            { tagName: 'OPTION', value: 'a', textContent: 'A. Haexample',  disabled: false, dataset: {} },
            { tagName: 'OPTION', value: 'b', textContent: 'G. Miller', disabled: false, dataset: {} },
        ];
        /** @type {any} */ let trigger = null;
        /** @type {string[]} */ const dispatched = [];
        // A real <select> moves `selectedIndex` when `value` is assigned, and `paint()` reads the
        // face from selectedIndex — so the stub must too, or the repaint reads the old row.
        const select = /** @type {any} */ ({
            ...fakeEl('select'),
            id: 'who', options, children: options, selectedIndex: 0, tabIndex: 0,
            get value() { return options[this.selectedIndex]?.value ?? ''; },
            set value(v) { this.selectedIndex = options.findIndex(o => o.value === v); },
            parentNode: { insertBefore(/** @type {any} */ btn) { trigger = btn; } },
        });
        const listeners = /** @type {Record<string, Function[]>} */ ({});
        select.addEventListener = (/** @type {string} */ t, /** @type {Function} */ fn) => { (listeners[t] ??= []).push(fn); };
        select.dispatchEvent = (/** @type {any} */ ev) => { dispatched.push(ev.type); (listeners[ev.type] ?? []).forEach(fn => fn(ev)); return true; };

        mod.enhanceSelect(select, { title: 'Who', createLightbox: fakeLightbox });
        assert.ok(trigger, 'a trigger was inserted');
        const face = trigger.children[0];
        assert.equal(face.textContent, 'A. Haexample');

        trigger._fire('click');
        tap(rows()[1]);
        assert.equal(face.textContent, 'G. Miller', 'the face shows the pick the instant it is tapped');
        assert.equal(select.value, 'a', 'the VALUE has not moved yet');
        assert.deepEqual(dispatched, [], 'and nothing downstream has been told');

        land(); await microtasks();
        assert.equal(select.value, 'b');
        assert.deepEqual(dispatched, ['input', 'change'], 'a user\'s own pick fires both, in this order');
        assert.equal(face.textContent, 'G. Miller', 'the repaint from the select agrees');
    });
});

describe('ONE tap is one pick — a second tap during the fade is not another', () => {
    // The real close() hands a second caller the SAME landing promise, so each extra tap chained
    // another onPick onto it: two picks → two `change` events, and a double tap on "Custom…" in the
    // Link Designer grid editor → two promptDialogs stacked.
    test('two taps before the close lands report one pick, the first', async () => {
        /** @type {string[]} */ const picked = [];
        mod.openOptionSheet({ title: 't', groups: GROUPS, createLightbox: fakeLightbox, onPick: (/** @type {string} */ v) => picked.push(v) });
        tap(rows()[1]);
        tap(rows()[0]);
        land(); await microtasks();
        assert.deepEqual(picked, ['b']);
        assert.equal(_closes, 1, 'the sheet was closed once');
    });

    test('the next opening takes taps again', async () => {
        /** @type {string[]} */ const picked = [];
        const onPick = (/** @type {string} */ v) => picked.push(v);
        mod.openOptionSheet({ title: 't', groups: GROUPS, createLightbox: fakeLightbox, onPick });
        tap(rows()[1]); land(); await microtasks();
        mod.openOptionSheet({ title: 't', groups: GROUPS, createLightbox: fakeLightbox, onPick });
        tap(rows()[0]); land(); await microtasks();
        assert.deepEqual(picked, ['b', 'a']);
    });
});

// ── A ROW THAT CANNOT BE CHOSEN IS NOT A PICK (test audit, 22 Dec 2026) ───────────────────────────
// No test tapped a disabled row: taking `row.disabled` out of the list's click handler passed all three
// select-sheet suites. The handler's own check is the last thing between a tap that reaches the list and
// a value the select does not offer.
describe('a row that cannot be chosen is not a pick', () => {
    test('a tap on a disabled row closes nothing and reports nothing, and the list still takes the next tap', async () => {
        /** @type {string[]} */ const picked = [];
        /** @type {string[]} */ const previewed = [];
        const groups = [{ label: '', options: [
            { value: 'a', label: 'A. Haexample', meta: '', disabled: true },
            { value: 'b', label: 'G. Miller', meta: '', disabled: false },
        ] }];
        mod.openOptionSheet({ title: 't', groups, current: 'b', createLightbox: fakeLightbox,
            onPick: (/** @type {string} */ v) => picked.push(v), onPreview: (/** @type {string} */ v) => previewed.push(v) });
        const [off, on] = rows();
        assert.equal(off.disabled, true, 'premise: the sheet drew the option as a disabled row');
        tap(off);
        await microtasks();
        assert.equal(_closes, 0, 'a tap on a disabled row closed the sheet');
        assert.deepEqual([previewed, picked], [[], []], 'a disabled row was previewed or picked');
        tap(on);
        land();
        await microtasks();
        assert.deepEqual(picked, ['b'], 'the list stopped taking taps after one on a disabled row');
    });
});

describe('a cancel is not a pick', () => {
    // This test used to call `land()` with nothing closing (test audit, 7 Nov 2026): no close had been
    // asked for, so there was nothing to land, and it passed whatever a close would have done. Each
    // case below now CLOSES — through the sheet's own ✕ and its backdrop — and checks that it did.
    for (const [how, dismiss] of /** @type {Array<[string, () => void]>} */ ([
        ['the ✕', () => _lbOpts.closeBtn._fire('click', { target: _lbOpts.closeBtn })],
        ['a tap on the backdrop', () => _lbOpts.overlay._fire('click', { target: _lbOpts.overlay })],
    ])) {
        test(`closing the sheet with ${how} reports nothing, ever`, async () => {
            /** @type {string[]} */ const picked = [];
            /** @type {string[]} */ const previewed = [];
            mod.openOptionSheet({ title: 't', groups: GROUPS, current: 'a', createLightbox: fakeLightbox,
                onPreview: (/** @type {string} */ v) => previewed.push(v), onPick: (/** @type {string} */ v) => picked.push(v) });
            dismiss();
            assert.equal(_closes, 1, 'premise: the sheet was closed');
            land(); await microtasks();
            assert.deepEqual(picked, [], 'a dismissed sheet reported a pick');
            assert.deepEqual(previewed, [], 'a dismissed sheet repainted a trigger');
        });
    }

    test('a dismissed enhanced select keeps its value and announces nothing', async () => {
        // The same through enhanceSelect, where a pick reported on a close would MOVE the value and
        // fire `change` — the member's own choice overwritten by a sheet they closed.
        const options = [
            { tagName: 'OPTION', value: 'a', textContent: 'A. Haexample',  disabled: false, dataset: {} },
            { tagName: 'OPTION', value: 'b', textContent: 'G. Miller', disabled: false, dataset: {} },
        ];
        /** @type {any} */ let trigger = null;
        /** @type {string[]} */ const dispatched = [];
        const select = /** @type {any} */ ({
            ...fakeEl('select'),
            id: 'who', options, children: options, selectedIndex: 1, tabIndex: 0,
            get value() { return options[this.selectedIndex]?.value ?? ''; },
            set value(v) { this.selectedIndex = options.findIndex(o => o.value === v); },
            parentNode: { insertBefore(/** @type {any} */ btn) { trigger = btn; } },
            dispatchEvent(/** @type {any} */ ev) { dispatched.push(ev.type); return true; },
        });
        mod.enhanceSelect(select, { title: 'Who', createLightbox: fakeLightbox });
        trigger._fire('click');
        _lbOpts.closeBtn._fire('click', { target: _lbOpts.closeBtn });
        land(); await microtasks();
        assert.equal(select.value, 'b');
        assert.deepEqual(dispatched, []);
        assert.equal(trigger.children[0].textContent, 'G. Miller', 'the face still names the value it holds');
    });
});
