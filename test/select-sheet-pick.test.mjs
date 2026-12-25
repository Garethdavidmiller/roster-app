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
import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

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
        // Its two labels, as a browser lists them: one that names it by `for`, and one wrapped round it.
        const named = { htmlFor: 'who' }, wrapping = { htmlFor: '' };
        Object.assign(select, { children: [option], options: [option], value: 'a', selectedIndex: 0, labels: [named, wrapping], hidden: false, tabIndex: 0, id: 'who' });
        body.appendChild(select);
        const repaint = mod.enhanceSelect(select, { title: 'Whose?', createLightbox: fakeLightbox });
        const trigger = body.children.find((/** @type {any} */ c) => c.id === 'whoTrigger');
        assert.equal(trigger.children[0].textContent, 'A. Haexample');
        assert.equal(trigger.getAttribute('aria-label'), 'Whose? A. Haexample');
        // A tap on "Grade" must reach the control a member can see: left on the select, it focused a field out of
        // sight and iOS opened its own wheel over the sheet. A wrapping label already reaches the trigger.
        assert.deepEqual([named.htmlFor, wrapping.htmlFor], ['whoTrigger', ''], 'the label still names the select nobody can reach');
        // A title with no stop of its own still takes the full stop that separates it from the choice.
        const option2 = { ...option };
        const select2 = fakeEl('select');
        Object.assign(select2, { children: [option2], options: [option2], value: 'a', selectedIndex: 0, labels: [], hidden: false, tabIndex: 0, id: 'who2' });
        body.appendChild(select2);
        mod.enhanceSelect(select2, { title: 'Member', createLightbox: fakeLightbox });
        assert.equal(body.children.find((/** @type {any} */ c) => c.id === 'who2Trigger').getAttribute('aria-label'), 'Member. A. Haexample');
        option.textContent = 'Whose?'; repaint();
        assert.equal(trigger.getAttribute('aria-label'), 'Whose?', 'a placeholder in the title’s own words is said once');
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

// ── THE CONTROL ON A REAL PAGE (test audit, 22 Dec 2026) ─────────────────────────────────────────────────────────────
// Everything above drives the sheet through a hand-built element. What the TRIGGER owes its select — to be there, to be
// enabled and to be worded exactly when and as the select is, and to tell the page of a pick as a native select would —
// was held by no Node test: with any one of those lines deleted, the three select-sheet files passed (a browser test
// held some). Drawn in a real DOM (fake-dom.mjs), so `hidden`, `disabled`, a rebuilt list and an event that bubbles to
// the page's own listener are the element's own. Its MutationObserver reports no filtered attribute change, so the
// observers are fired by hand, each only for a change it asked to hear.
describe('on a real page', () => {
    /** @type {{ target: any, options: any, cb: () => void }[]} */ let observers = [];
    /** @type {() => void} */ let restore = () => {};
    afterEach(() => { restore(); restore = () => {}; });

    /** Tell every observer of `el` that asked to hear it: an attribute changed, or — with none named — its children did. */
    const changed = (/** @type {any} */ el, /** @type {string} */ attribute = '') => observers
        .filter(o => o.target === el && (attribute
            ? o.options.attributes && (!o.options.attributeFilter || o.options.attributeFilter.includes(attribute))
            : o.options.childList))
        .forEach(o => o.cb());

    /** Make `html` the page. @param {string} html @returns {any} the document */
    function draw(html) {
        const { document, window } = domFrom(html);
        const put = installDom(document, window);
        const g = /** @type {any} */ (globalThis), had = Object.getOwnPropertyDescriptor(g, 'MutationObserver');
        observers = [];
        g.MutationObserver = class { constructor(/** @type {() => void} */ cb) { this.cb = cb; }
            observe(/** @type {any} */ target, /** @type {any} */ options) { observers.push({ target, options, cb: this.cb }); } };
        restore = () => { if (had) Object.defineProperty(g, 'MutationObserver', had); else delete g.MutationObserver; put(); };
        return document;
    }
    /** Draw a page whose `#who` is a select, and enhance it. @param {string} html @param {any} [opts] */
    function page(html, opts = {}) {
        const document = draw(html);
        const select = document.getElementById('who');
        const refresh = mod.enhanceSelect(select, { title: 'Whose roster?', createLightbox: fakeLightbox, ...opts });
        const trigger = document.getElementById('whoTrigger');
        const row = (/** @type {string} */ value) => document.querySelector(`.picker-opt[data-value="${value}"]`);
        return { document, select, trigger, refresh, row,
            face: () => trigger.querySelector('.fieldpick-face').textContent,
            /** Open the sheet, tap the row holding `value`, and let the close land. */
            pick: async (/** @type {string} */ value) => { trigger.click(); row(value).click(); land(); await microtasks(); } };
    }
    const WHO = `<form id="f"><select id="who" class="satin-field wide">
        <option value="a">A. Haexample</option><option value="b">G. Miller</option></select></form>`;
    const withAttr = (/** @type {string} */ attr) => WHO.replace('<select id="who"', `<select id="who" ${attr}`);

    test('the select leaves the layout, the tab order and the accessibility tree, and the trigger takes its place, its classes and its title', () => {
        const p = page(WHO);
        assert.deepEqual([p.select.classList.contains('fieldpick-native'), p.select.getAttribute('tabindex'), p.select.getAttribute('aria-hidden')],
            [true, '-1', 'true'], 'two controls for one value: the select is still on show, in the tab order or read out');
        assert.ok(p.trigger.nextElementSibling === p.select, 'the trigger is not where the select stood');
        assert.equal(p.trigger.className, 'satin-field wide fieldpick', 'the trigger lost the page’s own field classes');
        assert.equal(p.trigger.getAttribute('aria-haspopup'), 'dialog');
        assert.equal(p.trigger.getAttribute('aria-label'), 'Whose roster? A. Haexample', 'the title the page wrote on the select was not used');
        assert.equal(p.trigger.querySelector('.fieldpick-sizer').getAttribute('aria-hidden'), 'true', 'the hidden sizer is read out as a second name');
        mod.enhanceSelect(p.select, { createLightbox: fakeLightbox });
        assert.equal(p.document.querySelectorAll('.fieldpick').length, 1, 'enhanced twice, the select grew a second trigger');
    });

    // Admin's retired `#alMember` grew a visible picker that changed the saved member while every other surface stayed on
    // the old one (select-sheet.js → A HIDDEN SELECT IS A VALUE HOLDER). One browser test held this line; no Node test did.
    test('a hidden select has a hidden trigger, and the trigger follows when the page shows the field and hides it again', () => {
        const p = page(withAttr('hidden'));
        assert.equal(p.trigger.hidden, true, 'a select the page hid grew a picker anybody can press');
        p.select.hidden = false; changed(p.select, 'hidden');
        assert.equal(p.trigger.hidden, false, 'the page showed the field and its trigger stayed hidden');
        p.select.hidden = true; changed(p.select, 'hidden');
        assert.equal(p.trigger.hidden, true, 'the page hid the field and its trigger stayed on show');
    });

    test('a disabled select has a trigger that cannot be pressed, until the page enables it', () => {
        const p = page(withAttr('disabled'));
        assert.equal(p.trigger.disabled, true, 'a control the page switched off can still be opened');
        p.select.disabled = false; changed(p.select, 'disabled');
        assert.equal(p.trigger.disabled, false);
    });

    test('a select with nothing in it shows its placeholder and cannot be pressed; filled after boot, it shows its value and can', () => {
        const p = page('<select id="who"></select>', { placeholder: 'Choose your name' });
        assert.deepEqual([p.trigger.disabled, p.face()], [true, 'Choose your name']);
        p.select.innerHTML = '<option value="x">S. Faexample</option>'; changed(p.select);
        assert.deepEqual([p.trigger.disabled, p.face()], [false, 'S. Faexample'], 'the list arrived and the trigger still shows an empty control');
    });

    // `_setSelectValue` (admin-app.js) and `_setSelectPeriod` (paycalc-periods.js) select by `selectedIndex`, which
    // changes no attribute and fires nothing, then dispatch `input`. Unheard, the trigger keeps the previous name — the
    // wrong PERSON or the wrong TAX YEAR, silently.
    test('a selection made in code shows on the face when the page says so: on `input`, on `change`, and on the refresh a caller was handed', () => {
        const p = page(WHO);
        const select = (/** @type {number} */ i, /** @type {string} */ say) => { p.select.selectedIndex = i; if (say) p.select.dispatchEvent(new Event(say, { bubbles: true })); };
        select(1, '');
        assert.equal(p.face(), 'A. Haexample', 'premise: nothing has told the trigger yet');
        select(1, 'input');
        assert.equal(p.face(), 'G. Miller', 'after `input` the trigger still names the previous choice');
        select(0, 'change');
        assert.equal(p.face(), 'A. Haexample', 'after `change` the trigger still names the previous choice');
        select(1, '');
        p.refresh();
        assert.equal(p.face(), 'G. Miller', 'the refresh() handed back repaints nothing');
    });

    test('a pick tells the page as a native select would — `input` then `change`, heard on the form — and marks its row; the same row again says nothing', async () => {
        const p = page(WHO);
        /** @type {string[]} */ const heard = [];
        for (const type of ['input', 'change']) p.document.getElementById('f').addEventListener(type, (/** @type {any} */ e) => heard.push(`${e.type} from #${e.target.id}`));
        await p.pick('b');
        assert.equal(p.select.value, 'b');
        assert.deepEqual(heard, ['input from #who', 'change from #who'], 'a page that listens on its form, as Pay and Admin do, never heard the pick');
        p.trigger.click();
        assert.deepEqual([...p.document.querySelectorAll('.picker-opt')].map(r => [r.dataset.value, r.getAttribute('aria-current'), r.querySelector('.picker-opt-tick').textContent]),
            [['a', null, ''], ['b', 'true', '✓']], 'the sheet, opened again, holds each option once and marks the one chosen');
        p.row('b').click(); land(); await microtasks();
        assert.equal(heard.length, 2, 're-picking the row already chosen told the page of a change that did not happen');
    });

    test('a row whose option the page removed while the sheet was open still closes the sheet', async () => {
        const p = page(WHO);
        p.trigger.click();
        const row = p.row('b');
        p.select.innerHTML = '<option value="a">A. Haexample</option>';
        row.click();
        assert.equal(_closes, 1, 'the tap threw on an option that had gone, and left the sheet open');
    });

    test('the field a caller names is focused inside the tap, before the pick lands; a callback that throws costs the focus, never the pick', async (t) => {
        const p = page(`${WHO}<input id="hours">`, { focusOnPick: (/** @type {string} */ v) => (v === 'b' ? p.document.getElementById('hours') : null) });
        p.trigger.click();
        p.row('b').click();
        assert.equal(p.document.activeElement?.id, 'hours', 'iOS raises its keyboard only for a focus made inside the tap');
        assert.equal(p.select.value, 'a', 'premise: the pick itself has not landed yet');
        land(); await microtasks();
        assert.equal(p.select.value, 'b');
        const errors = t.mock.method(console, 'error', () => {});
        /** @type {string[]} */ const picked = [];
        mod.openOptionSheet({ title: 't', groups: GROUPS, onPick: (/** @type {string} */ v) => picked.push(v), focusOnPick: () => { throw new Error('the field has gone'); } });
        p.row('a').click(); land(); await microtasks();
        assert.deepEqual([picked, errors.mock.callCount()], [['a'], 1]);
    });

    // ── WHAT THE SHEET SAYS ──────────────────────────────────────────────────────────────────────────────────────────
    const opt = (/** @type {string} */ value, /** @type {string} */ label, meta = '') => ({ value, label, meta, disabled: false });
    /** The open sheet's parts. @param {any} document */
    const sheetOf = (document) => {
        const overlay = document.querySelector('.picker-sheet-overlay');
        return { overlay, panel: overlay.querySelector('.picker-sheet'), title: overlay.querySelector('.picker-head b').textContent, count: overlay.querySelector('.picker-head span').textContent,
            search: overlay.querySelector('.picker-search'), box: overlay.querySelector('.picker-search-input'),
            names: () => [...overlay.querySelectorAll('.picker-opt-name')].map(n => n.textContent), empty: () => overlay.querySelector('.picker-empty')?.textContent ?? null };
    };
    /** Open the sheet on a blank page (the first call draws it). @param {any} opts */
    const openSheet = (opts) => mod.openOptionSheet({ title: 'Which grade?', createLightbox: fakeLightbox, onPick() {}, ...opts });

    test('a short sheet is named, counted and grouped, shows a second line where there is one, and has no search box', () => {
        const document = draw('');
        openSheet({ current: 'ces', groups: [{ label: 'Station', options: [opt('cea', 'CEA', 'Customer Experience Assistant'), opt('ces', 'CES')] }, { label: '', options: [opt('none', 'Not listed')] }] });
        const s = sheetOf(document);
        assert.deepEqual([s.overlay.getAttribute('role'), s.overlay.getAttribute('aria-modal'), s.overlay.getAttribute('aria-label'), s.title, s.count],
            ['dialog', 'true', 'Which grade?', 'Which grade?', '3 options']);
        const [station, loose] = s.overlay.querySelectorAll('.picker-group');
        assert.deepEqual([station.getAttribute('role'), station.getAttribute('aria-label'), station.querySelector('.picker-group-label').textContent], ['group', 'Station', 'Station']);
        assert.deepEqual([loose.getAttribute('role'), !!loose.querySelector('.picker-group-label')], [null, false], 'a group with no heading is announced as one');
        assert.deepEqual([...s.overlay.querySelectorAll('.picker-opt')].map(r => r.querySelector('small')?.textContent ?? null), ['Customer Experience Assistant', null, null]);
        assert.deepEqual([s.search.hidden, s.overlay.classList.contains('picker-sheet-overlay--search')], [true, false], 'a three-row sheet was given a search box');
        const grab = s.overlay.querySelector('.lb-sheet-grab');
        assert.deepEqual([grab.getAttribute('tabindex'), grab.getAttribute('aria-hidden')], ['-1', 'true'], 'the pointer-only handle is a Tab stop, or is read out');
        // The count line's other three sentences: one option, the caller's own words, and nothing at all.
        openSheet({ groups: [{ label: '', options: [opt('cea', 'CEA')] }] });
        assert.equal(sheetOf(document).count, '1 option');
        openSheet({ subtitle: 'Saved on this device', groups: [{ label: '', options: [opt('cea', 'CEA')] }] });
        assert.equal(sheetOf(document).count, 'Saved on this device');
        openSheet({ groups: [] });
        assert.deepEqual([sheetOf(document).count, sheetOf(document).empty()], ['0 options', 'Nothing to choose from yet.']);
    });

    test('a long sheet has a search box that filters as it is typed in, says how many it shows, and starts empty at the next opening', () => {
        const document = draw('');
        const roster = [{ label: '', options: Array.from({ length: 16 }, (_, i) => opt(`m${i}`, `Member ${String.fromCharCode(65 + i)}`, i === 3 ? 'Dispatcher' : 'CEA')) }];
        openSheet({ title: 'Whose roster?', groups: roster });
        const s = sheetOf(document);
        const type = (/** @type {string} */ text) => { s.box.value = text; s.box.dispatchEvent(new Event('input', { bubbles: true })); };
        assert.deepEqual([s.search.hidden, s.overlay.classList.contains('picker-sheet-overlay--search'), s.names().length], [false, true, 16], 'sixteen names and no search box');
        assert.equal(s.overlay.querySelector('.picker-head span').getAttribute('role'), 'status', 'the list shortens and a screen reader is told nothing');
        type('dispatch');
        assert.deepEqual([s.names(), sheetOf(document).count, s.empty()], [['Member D'], '1 of 16 options', null]);
        type('zz');
        assert.deepEqual([s.names(), sheetOf(document).count, s.empty()], [[], '0 of 16 options', 'No match for “zz”.'], 'a search that matched nobody must not read as an empty roster');
        // The same sheet serves every control: the next one opens on its own list, unfiltered.
        openSheet({ title: 'Whose roster?', groups: roster });
        assert.deepEqual([s.box.value, s.names().length, sheetOf(document).count], ['', 16, '16 options'], 'the last search was still in the box');
        openSheet({ groups: [{ label: '', options: [opt('cea', 'CEA')] }] });
        assert.deepEqual([s.search.hidden, s.overlay.classList.contains('picker-sheet-overlay--search')], [true, false], 'a short list kept the long one’s search box');
        s.box.value = 'x'; s.box.dispatchEvent(new Event('input', { bubbles: true }));
        assert.deepEqual(s.names(), ['CEA'], 'a box that is not offered still filtered the list');
    });

    test('the keyboard’s Search key puts the keyboard away by moving focus to the panel — but not while a character is being composed', () => {
        const document = draw('');
        openSheet({ groups: [{ label: '', options: Array.from({ length: 16 }, (_, i) => opt(`m${i}`, `Member ${i}`)) }] });
        const s = sheetOf(document);
        const enter = (/** @type {boolean} */ isComposing) => { const e = Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: 'Enter', isComposing }); s.box.dispatchEvent(e); return e.defaultPrevented; };
        s.box.focus();
        // (Yes or no, never the element: one in a failed assertion prints the whole page.)
        assert.deepEqual([enter(true), document.activeElement === s.box], [false, true], 'Enter that commits composed characters took the focus away');
        assert.deepEqual([enter(false), document.activeElement === s.panel], [true, true], 'the Search key left the keyboard over the matches');
    });

    test('the sheet opens with the chosen row in the middle of its panel, and at the top when nothing is chosen', () => {
        const document = draw('');
        const put = (/** @type {any} */ el, /** @type {Record<string, any>} */ boxes) => { for (const [k, value] of Object.entries(boxes)) Object.defineProperty(el, k, { value, configurable: true }); };
        /** A lightbox whose open() leaves the boxes a browser would have measured by then: a 400px panel, and the chosen
         *  row 44px tall, 620px down a group that starts 300px down the panel. */
        const measured = (/** @type {any} */ o) => {
            const lb = fakeLightbox(o), open = lb.open;
            lb.open = () => {
                open();
                put(o.content, { clientHeight: 400 });
                const row = o.content.querySelector('.picker-opt[aria-current]');
                if (row) { put(row.parentNode, { offsetTop: 300, offsetParent: o.content }); put(row, { offsetTop: 620, offsetHeight: 44, offsetParent: row.parentNode }); }
            };
            return lb;
        };
        const groups = [{ label: 'Station', options: [opt('cea', 'CEA'), opt('ces', 'CES')] }];
        openSheet({ groups, current: 'ces', createLightbox: measured });
        const { panel } = sheetOf(document);
        assert.equal(panel.scrollTop, 300 + 620 + 22 - 200, 'the row already chosen is not centred in the panel');
        openSheet({ groups });
        assert.equal(panel.scrollTop, 0, 'a sheet with nothing chosen opened where the last list was left');
    });
});
