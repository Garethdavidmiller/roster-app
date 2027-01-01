// @lane hygiene
/**
 * Unit tests for admin-rangepicker.js: the date-range maths, and the picker driven whole.
 * Run with: node scripts/run-tests.mjs test/admin-rangepicker.test.mjs
 *
 * getDateRange() feeds the AL and absence save pipelines — an off-by-one
 * here writes a wrong number of override documents to Firestore.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDateRange } from '../admin-rangepicker.js';
import { CONFIG } from '../roster-data.js';

test('getDateRange: an empty end returns [], and a reversed range (to before from) null', () => {
    assert.deepEqual(getDateRange('', '2026-06-10'), [], 'empty from returns []');
    assert.deepEqual(getDateRange('2026-06-10', ''), [], 'empty to returns []');
    assert.equal(getDateRange('2026-06-12', '2026-06-10'), null);
});

test('getDateRange: inclusive of both ends, across a month, a year, and February with and without a leap day', () => {
    for (const [from, to, want, why] of /** @type {[string, string, string[], string][]} */ ([
        ['2026-06-10', '2026-06-10', ['2026-06-10'], 'a single day (from === to) is that one date'],
        ['2026-06-10', '2026-06-12', ['2026-06-10', '2026-06-11', '2026-06-12'], 'endpoints are inclusive'],
        ['2026-01-30', '2026-02-02', ['2026-01-30', '2026-01-31', '2026-02-01', '2026-02-02'], 'crosses a month boundary'],
        ['2026-12-31', '2027-01-01', ['2026-12-31', '2027-01-01'], 'crosses a year boundary'],
        ['2026-02-28', '2026-03-01', ['2026-02-28', '2026-03-01'], 'non-leap February has no Feb 29'],
        ['2028-02-28', '2028-03-01', ['2028-02-28', '2028-02-29', '2028-03-01'], 'leap-year February includes Feb 29'],
    ])) assert.deepEqual(getDateRange(from, to), want, why);
});

// THE TWO CLOCK CHANGES RUN IN LONDON TIME, whatever zone the run is in (test audit, 7 Nov 2026).
// Every CI job runs in UTC and the no-install lane in Los Angeles, and neither zone changes its clocks
// on these dates — so a loop that stepped 24 hours instead of one calendar day passed both, and was
// caught only on a machine set to UK time. Node honours a TZ change at runtime; the premise check
// makes sure the zone really does change its clocks here, so the test cannot pass vacuously.
/** Run `fn` with the process clock in `tz`, restoring the previous zone afterwards. */
function inZone(/** @type {string} */ tz, /** @type {() => void} */ fn) {
    const prev = process.env.TZ;
    process.env.TZ = tz;
    try { fn(); } finally { if (prev === undefined) delete process.env.TZ; else process.env.TZ = prev; }
}

test('getDateRange: no skipped/duplicated day across either BST change (29 Mar and 25 Oct 2026)', () => {
    inZone('Europe/London', () => {
        for (const [before, after, change, days] of /** @type {[Date, Date, string, string[]][]} */ ([
            [new Date(2026, 2, 28), new Date(2026, 2, 30), 'forward in this zone on 29 March 2026 (spring-forward)', ['2026-03-28', '2026-03-29', '2026-03-30']],
            [new Date(2026, 9, 24), new Date(2026, 9, 26), 'back in this zone on 25 October 2026 (fall-back)',       ['2026-10-24', '2026-10-25', '2026-10-26']],
        ])) {
            assert.notEqual(before.getTimezoneOffset(), after.getTimezoneOffset(), `premise: the clocks go ${change}`);
            assert.deepEqual(getDateRange(days[0], days[2]), days, `no skipped/duplicated day across BST ${change}`);
        }
    });
});

// ── The ✕ Clear button hands keyboard focus back (Nov 2026) ─────────────────────────────────────
// The ✕ hides itself once nothing is chosen, so a keyboard user who pressed it was dropped to <body>.
// These drive the REAL `buildRangePicker` through a fake DOM just large enough for it: elements
// are found by id (the fake does not parse the template, so each id is made on first ask), and
// `focus()` is the only thing that moves `document.activeElement` — so if the handler does not move
// focus, it stays on the ✕, as a real browser's would fall to <body>.

/** A DOM element with only what buildRangePicker touches. */
class FakeEl {
    constructor(/** @type {string} */ id = '') {
        this.id = id;
        /** @type {FakeEl[]} */ this.children = [];
        /** @type {FakeEl|null} */ this.parentNode = null;
        /** @type {Record<string, string>} */ this.attrs = {};
        /** @type {Record<string, string>} */ this.dataset = {};
        /** @type {Record<string, Function[]>} */ this.listeners = {};
        this.style = {};
        this.className = ''; this.textContent = ''; this.value = ''; this.html = '';
        const cls = new Set();
        this.classList = {
            add: (/** @type {string[]} */ ...c) => c.forEach(x => cls.add(x)),
            remove: (/** @type {string[]} */ ...c) => c.forEach(x => cls.delete(x)),
            toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? cls.add(c) : cls.delete(c), on),
            contains: (/** @type {string} */ c) => cls.has(c),
        };
    }
    set innerHTML(html) { this.html = html; this.children.forEach(c => { c.parentNode = null; }); this.children = []; }
    get tabIndex() { return Number(this.attrs.tabindex ?? -1); }
    set tabIndex(n) { this.attrs.tabindex = String(n); }
    setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = String(v); }
    appendChild(/** @type {FakeEl} */ c) { c.parentNode = this; this.children.push(c); return c; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this); this.parentNode = null; }
    contains(/** @type {FakeEl|null} */ el) { for (let e = el; e; e = e.parentNode) if (e === this) return true; return false; }
    /** `[data-iso="…"]` and `[tabindex="…"]` — the two selectors the picker asks. */
    querySelector(/** @type {string} */ sel) {
        const m = /^\[([\w-]+)="([^"]*)"\]$/.exec(sel);
        if (!m) throw new Error(`fake DOM: unsupported selector ${sel}`);
        const read = (/** @type {FakeEl} */ e) => (m[1] === 'data-iso' ? e.dataset.iso : e.attrs[m[1]]);
        return this.children.find(c => read(c) === m[2]) ?? null;
    }
    addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this.listeners[t] ??= []).push(fn); }
    dispatchEvent(/** @type {Event} */ e) { (this.listeners[e.type] || []).forEach(fn => fn(e)); return true; }
    /** A click BUBBLES, as a real one does: the picker listens on the grid, not on each day. */
    click() { const e = { type: 'click', target: this }; for (let el = /** @type {FakeEl|null} */ (this); el; el = el.parentNode) el.dispatchEvent(/** @type {any} */ (e)); }
    closest(/** @type {string} */ sel) {
        if (sel !== '[data-iso]') throw new Error(`fake DOM: unsupported selector ${sel}`);
        for (let el = /** @type {FakeEl|null} */ (this); el; el = el.parentNode) if (el.dataset.iso) return el;
        return null;
    }
    focus() { fakeDoc.activeElement = this; }
    /** The swipe captures the pointer on the grid and measures the clip; neither matters to the fake. */
    setPointerCapture() {}
    releasePointerCapture() {}
    getBoundingClientRect() { return { width: 320 }; }
}

const fakeDoc = {
    /** @type {any} */ activeElement: null,
    /** @type {Map<string, FakeEl>} */ byId: new Map(),
    getElementById(/** @type {string} */ id) {
        if (!this.byId.has(id)) this.byId.set(id, new FakeEl(id));
        return this.byId.get(id);
    },
    createElement: () => new FakeEl(),
    /** The document's own listeners — a release off the grid reaches only these. @type {Record<string, Function[]>} */
    listeners: {},
    addEventListener(/** @type {string} */ t, /** @type {Function} */ fn) { (this.listeners[t] ??= []).push(fn); },
    dispatchEvent(/** @type {any} */ e) { (this.listeners[e.type] || []).forEach(fn => fn(e)); return true; },
};

/** Build a picker on the fake DOM, run `fn`, and put the real globals back. */
async function withPicker(/** @type {(p: { clear: FakeEl, grid: FakeEl, from: FakeEl, to: FakeEl, picker: any }) => void | Promise<void>} */ fn,
    /** @type {any} */ opts = undefined) {
    const prev = { document: globalThis.document, window: globalThis.window };
    fakeDoc.byId.clear(); fakeDoc.activeElement = null; fakeDoc.listeners = {};
    globalThis.document = /** @type {any} */ (fakeDoc);
    globalThis.window = /** @type {any} */ ({ matchMedia: () => ({ matches: true }) });
    try {
        const { buildRangePicker } = await import('../admin-rangepicker.js');
        const picker = buildRangePicker('al', opts);
        await fn({ clear: fakeDoc.getElementById('alRpClear'), grid: fakeDoc.getElementById('alRpGrid'), from: fakeDoc.getElementById('alFrom'),
            to: fakeDoc.getElementById('alTo'), picker });
    } finally {
        globalThis.document = prev.document; globalThis.window = prev.window;
    }
}

test('Clear: focus on the ✕ moves to the calendar’s one Tab stop, not <body>', async () => {
    await withPicker(({ clear, grid, from }) => {
        const days = grid.children.filter(c => c.dataset.iso);
        days[3].click();                                    // pick a start, so the ✕ shows
        assert.equal(from.value, days[3].dataset.iso, 'premise: the start was picked');
        assert.ok(clear.classList.contains('visible'), 'premise: the ✕ is showing');
        clear.focus();
        clear.click();
        assert.equal(from.value, '', 'the range is cleared');
        assert.ok(!clear.classList.contains('visible'), 'premise: the ✕ has hidden itself');
        const stop = grid.children.find(c => c.tabIndex === 0);
        assert.ok(stop, 'premise: the calendar has a Tab stop');
        assert.equal(fakeDoc.activeElement, stop, 'focus is on the calendar’s Tab stop');
    });
});

test('Clear: a press that did not hold focus leaves focus where it was', async () => {
    await withPicker(({ clear, grid }) => {
        grid.children.filter(c => c.dataset.iso)[3].click();
        const elsewhere = new FakeEl('elsewhere');
        elsewhere.focus();
        clear.click();
        assert.equal(fakeDoc.activeElement, elsewhere);
    });
});

// ── A TAP AFTER A TOUCH SWIPE CHOOSES ITS DAY (5 Dec 2026) ─────────────────────────────────────
// A swipe that turns the month sets a flag that swallows the click a MOUSE drag ends with — its press
// and release both land on the captured grid, so the browser sends one. A TOUCH drag past the tap slop
// sends no click at all (Chrome Android cancels the tap; iOS Safari sends none after a touchmove), so the
// flag would wait for the NEXT click — the manager's first tap on a day in the new month — and eat it:
// the chip would still say "Choose start". The press that starts that tap clears the flag. These drive the
// picker's real pointer handlers with the events each device sends, and nothing else.

/** A pointer event as the grid's handlers read it. */
const pointer = (/** @type {string} */ type, /** @type {string} */ pointerType, /** @type {number} */ x, /** @type {number} */ t) =>
    /** @type {any} */ ({ type, pointerType, isPrimary: true, button: 0, buttons: 1, pointerId: 1, clientX: x, clientY: 100, timeStamp: t });

/** A sideways drag across the grid that turns the month, towards whichever neighbour exists. Sends
 *  press, move and release only — never a click; `withClick` adds the click a mouse drag ends with.
 *  @param {FakeEl} grid @param {string} pointerType @param {boolean} [withClick] */
function dragAcross(grid, pointerType, withClick = false) {
    const canGoBack = fakeDoc.getElementById('alRpPrev').attrs['aria-disabled'] !== 'true';
    const end = canGoBack ? 290 : 10;                       // rightwards = the previous month
    grid.dispatchEvent(pointer('pointerdown', pointerType, 150, 0));
    grid.dispatchEvent(pointer('pointermove', pointerType, (150 + end) / 2, 40));
    grid.dispatchEvent(pointer('pointermove', pointerType, end, 80));
    grid.dispatchEvent(pointer('pointerup',   pointerType, end, 100));
    // On the day the press began, bubbling: whichever element a browser aims that click at, it is not a pick.
    if (withClick) grid.children.filter(c => c.dataset.iso)[13].click();
}

/** The swipe's commit redraws the grid and ends its cooldown on a timer (50 ms under reduced motion,
 *  which the fake `matchMedia` reports); a press during the cooldown is ignored, as on a phone. Stepped on the
 *  test's own mocked clock, not waited for on the real one (test audit, 21 Dec 2026).
 *  @param {import('node:test').TestContext} t */
const afterTheSwipeSettles = (t) => t.mock.timers.tick(120);
/** @param {import('node:test').TestContext} t */
const mockTimers = (t) => t.mock.timers.enable({ apis: ['setTimeout'] });

test('swipe: the first tap on a day after a TOUCH swipe chooses it — the swipe sent no click to swallow', async (t) => {
    mockTimers(t);
    await withPicker(async ({ grid, from }) => {
        const label = fakeDoc.getElementById('alRpLabel');
        const before = label.textContent;
        dragAcross(grid, 'touch');
        afterTheSwipeSettles(t);
        assert.notEqual(label.textContent, before, 'premise: the swipe turned the month');
        const day = grid.children.filter(c => c.dataset.iso)[13];
        grid.dispatchEvent(pointer('pointerdown', 'touch', 150, 500));
        grid.dispatchEvent(pointer('pointerup',   'touch', 150, 560));
        day.click();
        assert.equal(from.value, day.dataset.iso, 'the first tap after the swipe chose its day');
    });
});

test('swipe: a MOUSE drag’s own click is still swallowed — releasing the drag picks no day', async (t) => {
    mockTimers(t);
    await withPicker(async ({ grid, from }) => {
        dragAcross(grid, 'mouse', true);
        assert.equal(from.value, '', 'the click that ended the drag chose nothing');
        afterTheSwipeSettles(t);
        const day = grid.children.filter(c => c.dataset.iso)[13];
        grid.dispatchEvent(pointer('pointerdown', 'mouse', 150, 500));
        grid.dispatchEvent(pointer('pointerup',   'mouse', 150, 560));
        day.click();
        assert.equal(from.value, day.dataset.iso, 'the next click chose its day');
    });
});

// ── ADMIN AUDIT, 16 DEC 2026: the picker's rules no test held ──────────────────────────────────────

test('a tap on a day EARLIER than the start starts the range again there — it is never an end before its start', async () => {
    await withPicker(({ grid, from, to }) => {
        // Each pick redraws the month, so each day is found afresh.
        const day = (/** @type {number} */ i) => grid.children.filter(c => c.dataset.iso)[i];
        const iso = (/** @type {number} */ i) => day(i).dataset.iso;
        day(10).click();
        day(3).click();
        assert.deepEqual([from.value, to.value], [iso(3), '']);
        day(5).click();   // CONTROL: a later day ends it
        assert.deepEqual([from.value, to.value], [iso(3), iso(5)]);
    });
});

test('Page Down from 31 January lands on 28 February, the shorter month\'s last day — never 3 March', async () => {
    await withPicker(({ grid }) => {
        const key = (/** @type {string} */ k, /** @type {string} */ iso) => grid.dispatchEvent(/** @type {any} */ ({ type: 'keydown', key: k,
            target: { dataset: { iso } }, preventDefault() {} }));
        key('PageDown', '2027-01-31');
        assert.equal(fakeDoc.activeElement?.dataset.iso, '2027-02-28');
        key('PageUp', '2027-03-31');
        assert.equal(fakeDoc.activeElement?.dataset.iso, '2027-02-28');
        key('PageDown', '2027-01-15');   // CONTROL: a day every month has moves as it is
        assert.equal(fakeDoc.activeElement?.dataset.iso, '2027-02-15');
    });
});

test('reset after a save keeps the month on screen', async () => {
    await withPicker(({ grid, picker }) => {
        const label = fakeDoc.getElementById('alRpLabel');
        const today = label.textContent;
        const next = fakeDoc.getElementById('alRpNext');
        if (next.attrs['aria-disabled'] === 'true') fakeDoc.getElementById('alRpPrev').click(); else next.click();
        const away = label.textContent;
        assert.notEqual(away, today, 'premise: the picker moved month');
        grid.children.filter(c => c.dataset.iso)[3].click();
        picker.reset();
        assert.equal(label.textContent, away);
        assert.equal(fakeDoc.getElementById('alFrom').value, '', 'and the range goes');
    });
});

test('a press released OFF the grid ends there: the month does not slide after a mouse with no button held', async () => {
    await withPicker(({ grid }) => {
        grid.dispatchEvent(pointer('pointerdown', 'mouse', 150, 0));
        fakeDoc.dispatchEvent(pointer('pointerup', 'mouse', 150, 20));   // the release reaches only the document
        grid.dispatchEvent(pointer('pointermove', 'mouse', 100, 40));     // the mouse wanders back over the grid
        assert.ok(!grid.style.transform, 'the grid followed a mouse whose button was already up');
        // A Mac's ctrl-click menu takes the release, so nothing hears it: the move itself says no button is held.
        grid.dispatchEvent(pointer('pointerdown', 'mouse', 150, 60));
        grid.dispatchEvent({ ...pointer('pointermove', 'mouse', 100, 80), buttons: 0 });
        assert.ok(!grid.style.transform, 'a move with no button held slid the month');
        // CONTROL: with the button still held, the same move drags.
        grid.dispatchEvent(pointer('pointerdown', 'mouse', 150, 100));
        grid.dispatchEvent(pointer('pointermove', 'mouse', 100, 140));
        assert.match(String(grid.style.transform), /translate3d/);
        grid.dispatchEvent(pointer('pointercancel', 'mouse', 100, 160));
        assert.equal(grid.style.transform, '', 'a drag taken away part way left the month where it was dropped');
    });
});

test('a swipe that starts and snaps back tells the page of no new year; a month turned by its arrow does', async (t) => {
    mockTimers(t);
    // The neighbour panels are built by moving the month and back (`buildAdjPanel`); nothing may hear of it.
    /** @type {number[]} */ const years = [];
    await withPicker(async ({ grid }) => {
        const prev = fakeDoc.getElementById('alRpPrev');
        const label = fakeDoc.getElementById('alRpLabel');
        // To a January, so the previous neighbour is in another year.
        for (let i = 0; i < 12 && !label.textContent.startsWith('January'); i++) prev.click();
        assert.ok(label.textContent.startsWith('January'), 'premise: the picker is on a January');
        years.length = 0;
        grid.dispatchEvent(pointer('pointerdown', 'touch', 150, 1000));
        grid.dispatchEvent(pointer('pointermove', 'touch', 160, 1400));   // sideways: both neighbours built
        grid.dispatchEvent(pointer('pointerup',   'touch', 160, 1800));   // too short and too slow: snaps back
        assert.deepEqual(years, [], 'a year nobody is looking at was announced');
        afterTheSwipeSettles(t);
        prev.click();   // CONTROL: into December of the year before
        assert.equal(years.length, 1);
        // …and A SWIPE that turns the month does tell the card, once: no redraw runs on this path to do it.
        const next = fakeDoc.getElementById('alRpNext');
        next.click();
        assert.ok(label.textContent.startsWith('January'), 'premise: back on that January');
        years.length = 0;
        dragAcross(grid, 'touch');
        afterTheSwipeSettles(t);
        assert.ok(label.textContent.startsWith('December'), 'premise: the swipe turned the month');
        assert.deepEqual(years, [Number(label.textContent.split(' ')[1])]);
    }, { onViewYearChange: (/** @type {number} */ y) => years.push(y) });
});

// ── WHAT A PICK, A KEY AND A BOUND DO (24 Dec 2026) ─────────────────────────────────────────────────────
// Each of these could be broken with this file green: the picks were read off the hidden boxes alone, only Page Up
// and Page Down of the eight keys were pressed, and nothing reached either end of the years the app covers.

/** Press `key` on the day `iso`; the day the keyboard is on afterwards. @param {FakeEl} grid @param {string} key @param {string} iso */
const keyFrom = (grid, key, iso) => {
    grid.dispatchEvent(/** @type {any} */ ({ type: 'keydown', key, target: { dataset: { iso } }, preventDefault() {} }));
    return fakeDoc.activeElement?.dataset.iso;
};

test('the page hears of every pick, with both boxes already set — or the preview stays on the range before', async () => {
    await withPicker(({ grid, from, to }) => {
        const day = (/** @type {number} */ i) => grid.children.filter(c => c.dataset.iso)[i];
        /** @type {string[][]} */ const heard = [];
        to.addEventListener('change', () => heard.push([from.value, to.value]));
        const [a, b, c] = [2, 6, 9].map(i => day(i).dataset.iso);
        day(2).click(); day(6).click(); day(9).click();   // a range, then the start of another
        assert.deepEqual(heard, [[a, ''], [a, b], [c, '']]);
    });
});

test('the days of a range are marked and named: its start, its end, what lies between, and nothing outside it', async () => {
    await withPicker(({ grid }) => {
        const day = (/** @type {number} */ i) => grid.children.filter(c => c.dataset.iso)[i];
        day(2).click(); day(5).click();
        const marks = [1, 2, 3, 4, 5, 6].map(i => ['rp-from', 'rp-in-range', 'rp-to'].filter(c => day(i).classList.contains(c)).join());
        assert.deepEqual(marks, ['', 'rp-from', 'rp-in-range', 'rp-in-range', 'rp-to', '']);
        assert.deepEqual([1, 2, 3, 4, 5, 6].map(i => day(i).attrs['aria-pressed']), ['false', 'true', 'true', 'true', 'true', 'false']);
        const says = [1, 2, 3, 5].map(i => /, (selected start|selected end|in selected range)/.exec(day(i).attrs['aria-label'])?.[1]);
        assert.deepEqual(says, [undefined, 'selected start', 'in selected range', 'selected end']);
    });
});

test('the arrow keys move a day or a week, Home and End to the week\'s Sunday and Saturday, and a month edge turns the page', async () => {
    await withPicker(({ grid }) => {
        // Wednesday 17 March 2027.
        const from = (/** @type {string} */ k) => keyFrom(grid, k, '2027-03-17');
        assert.deepEqual(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].map(from),
            ['2027-03-16', '2027-03-18', '2027-03-10', '2027-03-24', '2027-03-14', '2027-03-20']);
        assert.equal(keyFrom(grid, 'ArrowRight', '2027-03-31'), '2027-04-01');
        assert.equal(fakeDoc.getElementById('alRpLabel').textContent, 'April 2027');
    });
});

test('a month turned is spoken, as the week jump’s is; a pick that redraws the same month says nothing over again', async () => {
    await withPicker(({ grid }) => {
        assert.match(fakeDoc.getElementById('alRangePicker').html, /id="alRpLabel" aria-live="polite"/);
        const label = fakeDoc.getElementById('alRpLabel'), said = [label.textContent];
        Object.defineProperty(label, 'textContent', { get: () => said.at(-1), set: (/** @type {string} */ w) => { said.push(w); } });
        grid.children.filter(c => c.dataset.iso)[3].click();
        assert.equal(said.length, 1);
        fakeDoc.getElementById(fakeDoc.getElementById('alRpNext').attrs['aria-disabled'] === 'true' ? 'alRpPrev' : 'alRpNext').click();
        assert.equal(said.length, 2);
    });
});

test('neither a key nor an arrow button leaves the years the app covers', async () => {
    await withPicker(({ grid }) => {
        const label = fakeDoc.getElementById('alRpLabel'), prev = fakeDoc.getElementById('alRpPrev'), next = fakeDoc.getElementById('alRpNext');
        keyFrom(grid, 'ArrowRight', `${CONFIG.MAX_YEAR}-12-14`);
        const last = `December ${CONFIG.MAX_YEAR}`;
        assert.deepEqual([label.textContent, next.attrs['aria-disabled'], prev.attrs['aria-disabled']], [last, 'true', 'false']);
        next.click();
        assert.equal(label.textContent, last, 'the arrow went past the last year');
        assert.equal(keyFrom(grid, 'PageDown', `${CONFIG.MAX_YEAR}-12-15`), `${CONFIG.MAX_YEAR}-12-15`, 'and so did a key');
        prev.click();
        assert.equal(label.textContent, `November ${CONFIG.MAX_YEAR}`, 'CONTROL: the other way still turns');

        keyFrom(grid, 'ArrowLeft', `${CONFIG.MIN_YEAR}-01-20`);
        const first = `January ${CONFIG.MIN_YEAR}`;
        assert.deepEqual([label.textContent, prev.attrs['aria-disabled'], next.attrs['aria-disabled']], [first, 'true', 'false']);
        prev.click();
        assert.equal(label.textContent, first, 'the arrow went before the first year');
    });
});

test('each day wears the kind the card gives it, asked once a month drawn — and a card that throws leaves the days plain', async (t) => {
    /** @type {string[][]} */ const asked = [];
    await withPicker(({ grid }) => {
        const days = grid.children.filter(c => c.dataset.iso);
        assert.deepEqual([asked.length, asked[0]], [1, days.map(d => d.dataset.iso)], 'every day of the month on screen, in one question');
        assert.deepEqual(days.slice(0, 3).map(d => d.dataset.kind), [undefined, 'rest', undefined]);
    }, { dayKinds: (/** @type {string[]} */ isos) => { asked.push(isos); return new Map([[isos[1], 'rest']]); } });

    const warned = t.mock.method(console, 'warn', () => {});
    await withPicker(({ grid }) => {
        const days = grid.children.filter(c => c.dataset.iso);
        assert.ok(days.length >= 28 && days.every(d => d.dataset.kind === undefined), 'the calendar was not drawn');
    }, { dayKinds: () => { throw new Error('no'); } });
    assert.equal(warned.mock.callCount(), 1);
});

test('pointing at a later day previews the range to it, and leaving the calendar takes the preview away', async () => {
    await withPicker(({ grid }) => {
        const day = (/** @type {number} */ i) => grid.children.filter(c => c.dataset.iso)[i];
        const shown = () => grid.children.filter(c => c.dataset.iso).flatMap((c, i) => (c.classList.contains('rp-preview') ? [i] : []));
        const over = (/** @type {number} */ i) => grid.dispatchEvent(/** @type {any} */ ({ type: 'mouseover', target: day(i) }));
        over(6);
        assert.deepEqual(shown(), [], 'nothing chosen yet, so nothing to preview');
        day(2).click();
        over(5);
        assert.deepEqual(shown(), [3, 4, 5]);
        grid.dispatchEvent(/** @type {any} */ ({ type: 'mouseleave' }));
        assert.deepEqual(shown(), []);
        day(4).click();
        over(8);
        assert.deepEqual(shown(), [], 'a finished range is not stretched');
    });
});

test('the calendar\'s one Tab stop is the day last picked', async () => {
    await withPicker(({ grid }) => {
        const days = () => grid.children.filter(c => c.dataset.iso);
        for (const i of [3, 7]) {
            days()[i].click();
            assert.deepEqual(days().flatMap((c, n) => (c.tabIndex === 0 ? [n] : [])), [i]);
        }
    });
});

test('both ends of the range are on the chips, and Clear tells the card its dates have gone', async () => {
    const { formatWeekdayDate, parseISODate } = await import('../date-format.js');
    // The fake keeps old children, so a chip's words are its own text, or its last day-and-date pair.
    const words = (/** @type {FakeEl} */ el) => el.textContent || (el.children.at(-1)?.children ?? []).map(c => c.textContent).join('');
    await withPicker(({ clear, grid, from, to }) => {
        const day = (/** @type {number} */ i) => grid.children.filter(c => c.dataset.iso)[i], chips = () => ['alRpFrom', 'alRpTo'].map(id => words(fakeDoc.getElementById(id)));
        let told = 0;
        to.addEventListener('change', () => { told++; });
        day(3).click(); day(5).click();
        assert.deepEqual(chips(), [from.value, to.value].map(iso => formatWeekdayDate(parseISODate(iso))));
        told = 0;
        clear.click();
        assert.deepEqual([...chips(), told], ['Choose start', 'Choose end', 1]);
    });
});

test('Enter and Space choose the day the keyboard is on; the range half made is previewed as the arrows move', async () => {
    await withPicker(({ grid, from, to }) => {
        const day = (/** @type {number} */ i) => grid.children.filter(c => c.dataset.iso)[i];
        const key = (/** @type {string} */ k, /** @type {number} */ i) => grid.dispatchEvent(/** @type {any} */ ({ type: 'keydown', key: k, target: day(i), preventDefault() {} }));
        const [start, end] = [day(3).dataset.iso, day(5).dataset.iso];
        key('Enter', 3);
        assert.equal(from.value, start);
        key('ArrowRight', 4);
        assert.ok(day(5).classList.contains('rp-preview-end'), 'the arrows moved, and the range half made was not shown');
        key(' ', 5);
        assert.deepEqual([from.value, to.value], [start, end]);
    });
});

test('a card reset after its save hears that its dates have gone', async () => {
    await withPicker(({ grid, to, picker }) => {
        grid.children.filter(c => c.dataset.iso)[3].click();
        let told = 0;
        to.addEventListener('change', () => { told++; });
        picker.reset();
        assert.equal(told, 1);
    });
});
