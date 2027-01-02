// @ts-check
// @lane hygiene
/**
 * admin-booked-periods.test.mjs — WHICH YEAR OF SOMEBODY'S LEAVE IS ON SCREEN.
 *
 * Organised by what a wrong answer COSTS, because the two directions are not close to symmetrical.
 *
 *   · SHOWING A YEAR WITH NO BOOKINGS is silent and it lies. The chips render, a year is selected,
 *     the list under it is empty — and an empty Recorded Annual Leave dates card reads as "nothing
 *     recorded for this person". That is v23.08's false statement reached from the other direction:
 *     there the card went quiet over a read that failed, here it would go quiet over a year that
 *     simply has nothing in it, and neither is distinguishable on screen from a member with no
 *     leave. Every case below that pins the RETURN VALUE INTO `years` is guarding that.
 *   · CHOOSING AN UNHELPFUL BUT REAL YEAR costs one tap. It is worth getting right — landing on the
 *     year you are already working in is the difference between a selector you never touch and one
 *     you always do — but nothing is misstated while you do it.
 *
 * A per-function suite would pass on exactly the code that produces the first: `pickBookedYear` is
 * trivially right about every year it is HANDED, and the defect is handing it one that is not there.
 */
import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { bookedYears, pickBookedYear, splitAtYearEnd, createBookedPeriods, periodDelete } from '../admin-booked-periods.js';
import { TWO_TAP_MIN_MS } from '../two-tap.js';
import { isRestGap } from '../admin-period-dates.js';
import { alPosition } from '../al-entitlement.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';

// The delete control's "Delete?" disarms itself after 5 s on a REAL timer, and nothing here waits
// for it — so it held the process open after the last test, 5.1 s of wall for ~100 ms of tests
// (test audit, 7 Nov 2026). Mocked, it is a fake timer the reset throws away. Not
// `--test-force-exit`, which has silently dropped tests in this repo.
//
// The double-tap minimum is measured on `performance.now()` (two-tap.js says why), which
// the timer mock does not move, so `advance` moves both together: the clock a tap is measured on and
// the timers that disarm.
let _now = 1000;
const advance = (/** @type {number} */ ms) => { _now += ms; mock.timers.tick(ms); };
beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); mock.method(performance, 'now', () => _now); });
afterEach(() => { mock.timers.reset(); mock.restoreAll(); });

/** @param {string[]} starts */
const periods = starts => starts.map(s => ({ start: s, end: s, count: 1 }));

describe('bookedYears — the years a chip may exist for', () => {
    it('is ascending and deduped, so the chip row reads like a timeline', () => {
        assert.deepEqual(bookedYears(periods(['2027-06-21', '2026-01-01', '2026-08-13'])),
            ['2026', '2027']);
    });

    it('lists BOTH years of a booking cut at the year end — it is only ever fed split segments', () => {
        // 28 Dec 2026 → 1 Jan 2027 reaches this function as two segments, because the renderer runs
        // `splitAtYearEnd` first (v23.11, owner decision: a date appears in the year it FALLS in).
        // This case used to hand it the unsplit booking and assert `['2026']`, with a comment
        // defending the start-year rule the owner had overturned — it passed only because the
        // function is naive about input it no longer receives. Pinned the right way round.
        assert.deepEqual(bookedYears(splitAtYearEnd(
            [{ start: '2026-12-28', end: '2027-01-01', count: 5 }],
            ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'])),
            ['2026', '2027']);
    });

    it('survives the shapes a cache can actually hand it', () => {
        // Not defensive programming for its own sake: an override document with no date reaches
        // this list from the roster importer, and a crash here takes the whole Admin card down.
        assert.deepEqual(bookedYears([]), []);
        assert.deepEqual(bookedYears(/** @type {any} */ (null)), []);
        assert.deepEqual(bookedYears(/** @type {any} */ ([null, {}, { start: '' }, { start: 5 }])), []);
    });
});

describe('pickBookedYear — showing a year that is not there is the expensive answer', () => {
    it('NEVER returns a year outside the list, whatever it was asked for', () => {
        // The one property that matters. A pinned or preferred year that has no bookings must not
        // survive — it renders an empty list, which reads as "this member has no leave recorded".
        const years = ['2026'];
        assert.equal(pickBookedYear({ pinned: '2031', preferred: '2030', years }), '2026');
        assert.equal(pickBookedYear({ pinned: null, preferred: '2027', years }), '2026');
    });

    it('returns null rather than a year when there are no bookings at all', () => {
        // null is what makes the caller HIDE the box. Any string here would show a chip row over
        // an empty list — a card claiming a year it has nothing to say about.
        assert.equal(pickBookedYear({ pinned: '2026', preferred: '2026', years: [] }), null);
    });

    it('a tapped chip outranks the year the rest of the card is discussing', () => {
        // Otherwise the next re-render — a save, a delete, the date picker moving — silently
        // throws the reader back to the banner's year while they are reading another one.
        assert.equal(pickBookedYear({ pinned: '2027', preferred: '2026', years: ['2026', '2027'] }),
            '2027');
    });

    it('with nothing pinned, follows the year the banner is describing', () => {
        assert.equal(pickBookedYear({ pinned: null, preferred: '2026', years: ['2025', '2026', '2027'] }),
            '2026');
    });

    it('falls back to the MOST RECENT year, not the first', () => {
        // A leaver, or a member whose leave is all historic: neither the pin nor the banner's year
        // exists in the data. Oldest-first would open the card on 2024 for somebody with a 2027
        // booking, which is the year they are least likely to want.
        assert.equal(pickBookedYear({ pinned: null, preferred: '2029', years: ['2024', '2025', '2027'] }),
            '2027');
    });
});

describe('splitAtYearEnd — every date in the year it falls in, exactly once', () => {
    // The owner's own case: Mon 28 Dec 2026 → Fri 1 Jan 2027, a working week with no Sunday in it.
    const XMAS = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
    const merged = [{ start: '2026-12-28', end: '2027-01-01', count: 5 }];

    it('puts the January day under January\'s year — the shipped defect', () => {
        // Filed under 2026, a member opening 2027 to see their leave found no 1 January.
        const segs = splitAtYearEnd(merged, XMAS);
        assert.deepEqual(segs.map(s => [s.start, s.end, s.count]), [
            ['2026-12-28', '2026-12-31', 4],
            ['2027-01-01', '2027-01-01', 1],
        ]);
        assert.deepEqual(bookedYears(segs), ['2026', '2027']);
    });

    it('never shows a date twice, and never loses one at the boundary', () => {
        const segs = splitAtYearEnd(merged, XMAS);
        const total = segs.reduce((n, s) => n + s.count, 0);
        assert.equal(total, XMAS.length, 'the segments must account for every booked date once');
    });

    it('counts booked DATES per segment, not calendar days — a bridged rest day is not leave', () => {
        // Thu 31 Dec and Sat 2 Jan booked, Fri 1 Jan a rest day the merge bridged. Dividing the
        // parent count would be wrong in both segments; recounting from the dates is right.
        const dates = ['2026-12-30', '2026-12-31', '2027-01-02'];
        const segs = splitAtYearEnd([{ start: '2026-12-30', end: '2027-01-02', count: 3 }], dates);
        assert.deepEqual(segs.map(s => [s.start, s.end, s.count]), [
            ['2026-12-30', '2026-12-31', 2],
            ['2027-01-02', '2027-01-02', 1],
        ]);
    });

    it('marks both halves as pieces of one booking, so a lone 1 Jan can say where it came from', () => {
        const segs = splitAtYearEnd(merged, XMAS);
        assert.equal(segs.length, 2, 'premise: the booking was split, so there are halves to mark');
        assert.ok(segs.every(s => s.splitFrom === '2026-12-28' && s.splitTo === '2027-01-01'));
    });

    it('leaves a booking inside one year exactly as it came — no marker, no recount', () => {
        const p = { start: '2026-06-30', end: '2026-07-04', count: 5 };
        const [seg] = splitAtYearEnd([p], ['2026-06-30', '2026-07-01', '2026-07-02', '2026-07-03', '2026-07-04']);
        assert.equal(seg, p);
        assert.equal(seg.splitFrom, undefined);
    });

    it('cuts a booking that crosses two year ends into three', () => {
        const dates = ['2026-12-31', '2027-01-01', '2027-12-31', '2028-01-01'];
        const segs = splitAtYearEnd([{ start: '2026-12-31', end: '2028-01-01', count: 4 }], dates);
        assert.deepEqual(segs.map(s => s.start.slice(0, 4)), ['2026', '2027', '2028']);
    });
});

// THE CHRISTMAS ROW: on every year already on screen, and deletable when it is stored
// 6 Nov 2026 review. The list's Christmas map stopped at this calendar year, so a later year on
// screen anyway (it had bookings, or the Calendar's link pinned it) showed no Christmas row, and a
// link to a year holding only Christmas fell back to another year. And the row had no ✕, so a leave
// RECORD stored on a Christmas day could not be deleted from the list at all.
// A DOM JUST BIG ENOUGH TO BUILD ROWS AND PRESS BUTTONS
// `querySelector(All)` understands the one shape the module asks — dot-joined classes — and `focus`
// moves the fake document's `activeElement`, so where focus lands after a delete can be read back.
/** @type {{ activeElement: any }} */ const _focusDoc = { activeElement: null };
class El {
    constructor(/** @type {string} */ tag) { this.tag = tag; /** @type {any[]} */ this.children = []; /** @type {Record<string,string>} */ this.attrs = {};
        this.className = ''; this._text = ''; this.hidden = false; this.disabled = false; /** @type {Record<string, Function[]>} */ this.on = {};
        /** @type {Record<string,string>} */ this.dataset = {}; /** @type {Record<string,string>} */ this.style = {}; this.offsetHeight = 120;
        this.classList = { contains: (/** @type {string} */ c) => this.className.split(' ').includes(c),
            add: (/** @type {string} */ c) => { if (!this.classList.contains(c)) this.className = `${this.className} ${c}`.trim(); },
            remove: (/** @type {string} */ c) => { this.className = this.className.split(' ').filter(x => x !== c).join(' '); } }; }
    set textContent(/** @type {string} */ t) { this._text = String(t); this.children = []; }
    get textContent() { return this._text + this.children.map(c => typeof c === 'string' ? c : c.textContent).join(''); }
    set innerHTML(/** @type {string} */ _) { this.children = []; this._text = ''; }
    appendChild(/** @type {any} */ c) { this.children.push(c); return c; }
    append(/** @type {any[]} */ ...cs) { this.children.push(...cs); }
    prepend(/** @type {any} */ c) { this.children.unshift(c); }
    setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; }
    getAttribute(/** @type {string} */ k) { return this.attrs[k]; }
    addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this.on[t] ||= []).push(f); }
    click() { for (const f of this.on.click || []) f(); }
    focus() { _focusDoc.activeElement = this; }
    contains(/** @type {any} */ x) { return all(this, e => e === x).length > 0; }
    querySelectorAll(/** @type {string} */ sel) {
        const want = sel.split('.').filter(Boolean);
        return all(this, e => e !== this && want.every(c => e.className.split(' ').includes(c)));
    }
    querySelector(/** @type {string} */ sel) { return this.querySelectorAll(sel)[0] ?? null; }
}
/** Every element under `el` (itself included) that `pred` accepts, in document order. */
function all(/** @type {any} */ el, /** @type {(e: any) => boolean} */ pred, /** @type {any[]} */ out = []) {
    if (el && typeof el === 'object') { if (pred(el)) out.push(el); for (const c of el.children ?? []) all(c, pred, out); }
    return out;
}

/** `getEntries` as the page answers it: one member's records of one type, and nothing for any other question. A stand-in
 *  that ignored what it was asked could not see the list drawn from another member's records, or the other list's. */
const ownRows = (/** @type {() => any[]} */ rows) => (/** @type {string} */ name, /** @type {string} */ type) =>
    rows().filter(e => e.memberName === name && e.type === type);

describe('the Christmas row — every year already on screen, and a stored record deletable', () => {
    const XMAS = { '2026': ['2026-12-25', '2026-12-26'], '2027': ['2027-12-25'] };
    const setup = (/** @type {any[]} */ entries, /** @type {string|null} */ pinYear = null, preferred = '2026', read = true, landed = /** @type {string[]} */ ([])) => {
        const els = { box: new El('div'), body: new El('div'), fb: new El('div') };
        /** @type {any[]} */ const deleted = [];
        const bp = createBookedPeriods({
            doc: { getElementById: (/** @type {string} */ id) => /** @type {any} */ (els)[id] || null, createElement: (/** @type {string} */ t) => new El(t), activeElement: null },
            getEntries: ownRows(() => entries), hasAuthority: (/** @type {string} */ n) => read && n === 'X', memberFor: () => ({ name: 'X' }),
            isSunday: () => false, isRestGap: () => false,
            mergePeriods: (/** @type {string[]} */ dates) => dates.map(d => ({ start: d, end: d, count: 1 })),
            addDays: (/** @type {string} */ d) => d, memberDateMap: () => new Map(),
            fmtDate: (/** @type {string} */ d) => d, fmtRange: (/** @type {string} */ a, /** @type {string} */ b) => `${a} – ${b}`,
            monthAbb: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
            onDelete: (/** @type {any[]} */ ...args) => { deleted.push(args.slice(0, 4).concat(args[6])); },
        });
        if (pinYear) bp.pin('box', pinYear);
        if (landed.length) bp.showBooked('box', landed);
        bp.render({ type: 'annual_leave', memberName: 'X', boxId: 'box', bodyId: 'body', feedbackId: 'fb',
            consumes: (/** @type {any} */ _m, /** @type {string} */ d) => !/-12-2[56]$/.test(d), countFn: (/** @type {number} */ n) => `${n} days`,
            countClass: 'al-period-count', preferredYear: preferred,
            christmas: { '2026': XMAS['2026'] }, christmasFor: (/** @type {string} */ y) => /** @type {any} */ (XMAS)[y] || [] });
        const chips = all(els.body, e => e.className.includes('al-year-chip')).map(e => e.textContent);
        const active = all(els.body, e => e.className.includes('al-year-chip') && e.className.includes('is-active')).map(e => e.textContent)[0];
        const xmasRows = all(els.body, e => e.className.includes('al-period-row--christmas'));
        return { chips, active, xmasRows, deleted, box: els.box };
    };
    const al = (/** @type {string} */ date) => ({ memberName: 'X', date, type: 'annual_leave', value: 'AL' });

    it('holds its height while it is redrawn, or a delete throws a Safari reader up the page', () => {
        /** @type {string[]} */ const held = [];
        const els = /** @type {any} */ ({ box: new El('div'), body: new El('div') });
        createBookedPeriods({ doc: { getElementById: (/** @type {string} */ id) => els[id] || null, activeElement: null,
            createElement: (/** @type {string} */ t) => { held.push(els.body.style.minHeight); return new El(t); } },
        getEntries: ownRows(() => [al('2026-03-02')]), hasAuthority: () => true, memberFor: () => ({ name: 'X' }), memberDateMap: () => new Map(),
        }).render(/** @type {any} */ ({ type: 'annual_leave', memberName: 'X', boxId: 'box', bodyId: 'body', feedbackId: 'fb', consumes: () => true,
            countFn: (/** @type {number} */ n) => `${n} days`, countClass: 'al-period-count', preferredYear: '2026' }));
        assert.ok(held.length > 5 && held.every(h => h === '120px'), `built with the list's height at ${[...new Set(held)]}`);
        assert.equal(els.body.style.minHeight, '', 'and let go once it is in');
    });

    it('NOT READ IS NOT NOTHING BOOKED: a member whose records are unread shows no list, though some rows are cached', () => {
        // Admin audit, 16 Dec 2026 (G2): a capped All-staff read leaves SOME of a member's rows in the cache, and the
        // list would present that partial history as the whole of it.
        assert.equal(setup([al('2026-03-02')], null, '2026', false).box.hidden, true);
        assert.equal(setup([al('2026-03-02')]).box.hidden, false, 'CONTROL: read, the same rows are listed');
    });

    it('a later year with bookings shows its Christmas row — reached by the banner\'s year, with no pin', () => {
        const r = setup([al('2027-03-01')], null, '2027');
        assert.deepEqual(r.chips, ['2026', '2027']);
        assert.equal(r.active, '2027');
        assert.equal(r.xmasRows.length, 1, 'Christmas 2027 is on record, as the Calendar shows it');
        assert.match(r.xmasRows[0].textContent, /2027-12-25/);
    });

    // Tap 2026, then record leave in January 2027: the banner and the receipt said 2027 and the list stayed on 2026, the new
    // days nowhere in it (Admin audit, 27 Dec 2026).
    it('a year chosen before a booking gives way to one the booking is in, and stands while the booking is in it', () => {
        const rows = [al('2026-03-02'), al('2027-01-05')];
        assert.equal(setup(rows, '2026', '2027').active, '2026', 'premise: the chip holds the list');
        assert.equal(setup(rows, '2026', '2027', true, ['2027-01-05']).active, '2027');
        assert.equal(setup(rows, '2026', '2027', true, ['2026-12-31', '2027-01-02']).active, '2026', 'some of it is in the year chosen');
        assert.equal(setup(rows, null, '2027', true, ['2027-01-05']).active, '2027');
    });

    it('a linked year holding only Christmas opens on it, instead of falling back', () => {
        const r = setup([], '2027');
        assert.equal(r.active, '2027');
        assert.equal(r.xmasRows.length, 1);
    });

    it('a later year nobody asked for grows no chip from Christmas alone', () => {
        assert.deepEqual(setup([]).chips, ['2026']);
    });

    it('a leave RECORD on a Christmas day gets the two-tap ✕, which deletes the stored days only', () => {
        const r = setup([al('2026-12-26')]);
        const btns = all(r.xmasRows[0], e => e.tag === 'button');
        assert.equal(btns.length, 1);
        assert.equal(btns[0].getAttribute('aria-label'), 'Delete the leave recorded on 2026-12-26');
        btns[0].click();
        assert.equal(btns[0].getAttribute('aria-label'), 'Confirm delete the leave recorded on 2026-12-26');
        assert.equal(r.deleted.length, 0, 'the first tap only arms it');
        advance(TWO_TAP_MIN_MS);
        btns[0].click();
        assert.deepEqual(r.deleted, [['annual_leave', 'X', '2026-12-26', '2026-12-26', 1]]);
    });

    it('the roster\'s own Christmas leave has nothing stored, so nothing to delete', () => {
        const r = setup([]);
        assert.equal(all(r.xmasRows[0], e => e.tag === 'button').length, 0);
    });
});

// WHAT A ROW'S ✕ DELETES, WHAT A ROW SAYS, AND WHERE FOCUS GOES (whole-app check, 10 Nov 2026)

/**
 * Render one list with stand-in rules and return what a test needs: the body, the rows' ✕ in
 * document order, and every `onDelete` call. `counted` decides `consumes`, `rest` the rest days
 * (`isRestGap`), `sundays` the Sundays; a period is one merged run, as the real merger makes it.
 * @param {{ entries: any[], counted: string[], rest?: string[], sundays?: string[], year?: string,
 *           onDelete?: Function }} o
 */
function renderList({ entries, counted, listed = null, rest = [], sundays = [], year = '2026', onDelete }) {
    const els = { box: new El('div'), body: new El('div'), fb: new El('div') };
    /** @type {any[]} */ const calls = [];
    const addDay = (/** @type {string} */ d, /** @type {number} */ n) => {
        const t = new Date(`${d}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10);
    };
    const doc = { getElementById: (/** @type {string} */ id) => /** @type {any} */ (els)[id] || null,
        createElement: (/** @type {string} */ t) => new El(t), get activeElement() { return _focusDoc.activeElement; } };
    const list = { entries };
    const bp = createBookedPeriods({
        doc: /** @type {any} */ (doc), getEntries: ownRows(() => list.entries), hasAuthority: (/** @type {string} */ n) => n === 'X', memberFor: () => ({ name: 'X' }),
        isSunday: (/** @type {string} */ d) => sundays.includes(d), isRestGap: (/** @type {string} */ d) => rest.includes(d) || sundays.includes(d),
        mergePeriods: (/** @type {string[]} */ dates, /** @type {Function} */ gap, /** @type {Function} */ next) => {
            /** @type {any[]} */ const out = [];
            for (const d of dates) {
                const p = out.at(-1);
                let c = p ? next(p.end) : null;
                while (c && c < d && gap(c)) c = next(c);
                if (p && c === d) { p.end = d; p.count++; } else out.push({ start: d, end: d, count: 1 });
            }
            return out;
        },
        addDays: addDay, memberDateMap: () => new Map(),
        fmtDate: (/** @type {string} */ d) => d, fmtRange: (/** @type {string} */ a, /** @type {string} */ b) => `${a} – ${b}`,
        monthAbb: ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
        onDelete: (/** @type {any[]} */ ...args) => { calls.push(args); return onDelete?.(...args); },
        onRendered: (/** @type {string} */ boxId) => { drawn.push({ boxId, hidden: els.box.hidden }); },
    });
    /** Each time the box was said to be drawn, and whether it was on screen by then. @type {any[]} */ const drawn = [];
    const cfg = { type: 'annual_leave', memberName: 'X', boxId: 'box', bodyId: 'body', feedbackId: 'fb',
        consumes: (/** @type {any} */ _m, /** @type {string} */ d) => counted.includes(d), countFn: (/** @type {number} */ n) => `${n} days`,
        countClass: 'al-period-count', preferredYear: year,
        // Listed but not necessarily counted — a Spare week's fifth day (Admin passes `listed`).
        ...(listed ? { listed: (/** @type {any} */ _m, /** @type {string} */ d) => /** @type {string[]} */ (listed).includes(d) } : {}) };
    bp.render(cfg);
    const xs = () => all(els.body, e => e.className.split(' ').includes('btn-period-delete'));
    return { els, xs, calls, rerender: () => bp.render(cfg), list, bp, drawn };
}
/** A leave entry as the winner map hands it over. */
const leaveOn = (/** @type {string} */ date, /** @type {any} */ over = {}) => ({ memberName: 'X', date, type: 'annual_leave', value: 'AL', ...over });
/** Arm, then confirm — the two taps, far enough apart to be two (`TWO_TAP_MIN_MS`). */
const twoTaps = (/** @type {any} */ btn) => { btn.click(); advance(TWO_TAP_MIN_MS); btn.click(); };
/** Let a settled delete's `.finally` run. */
const settled = () => new Promise(res => setImmediate(res));

describe('a row\'s ✕ takes the uncounted leave at its edges, and no further', () => {
    // Mon 23 – Sat 28 Nov 2026: four worked days listed, Fri and Sat rest days holding leave that
    // costs nothing — the pre-v23.88 week-grid booking the finding describes.
    const WEEK = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28'];
    const COUNTED = WEEK.slice(0, 4);

    it('the ✕ on "Mon – Thu" deletes through the Saturday', () => {
        const r = renderList({ entries: WEEK.map(d => leaveOn(d)), counted: COUNTED, rest: ['2026-11-27', '2026-11-28'], sundays: ['2026-11-29'] });
        assert.equal(r.xs().length, 1, 'premise: one listed period');
        twoTaps(r.xs()[0]);
        assert.deepEqual(r.calls[0].slice(2, 4), ['2026-11-23', '2026-11-28']);
        assert.equal(r.calls[0][6], 4, 'it still reports the four days the row listed');
    });

    it('…and back to a leading rest day the same way', () => {
        const r = renderList({ entries: COUNTED.map(d => leaveOn(d)), counted: COUNTED.slice(1), rest: ['2026-11-23'] });
        twoTaps(r.xs()[0]);
        assert.deepEqual(r.calls[0].slice(2, 4), ['2026-11-23', '2026-11-26']);
    });

    it('a rest day with NO leave on it is walked through, but is not where the delete ends', () => {
        const r = renderList({ entries: COUNTED.map(d => leaveOn(d)), counted: COUNTED, rest: ['2026-11-27', '2026-11-28'] });
        twoTaps(r.xs()[0]);
        assert.deepEqual(r.calls[0].slice(2, 4), ['2026-11-23', '2026-11-26'], 'nothing beyond the row to take');
    });

    it('stops at a worked day, at a Sunday and at the year end', () => {
        // Fri is WORKED (not a rest day), so Saturday's leave is not this row's.
        const worked = renderList({ entries: WEEK.map(d => leaveOn(d)), counted: COUNTED, rest: ['2026-11-28'] });
        twoTaps(worked.xs()[0]);
        assert.deepEqual(worked.calls[0].slice(2, 4), ['2026-11-23', '2026-11-26']);
        // The rest-day leave sits on the far side of a Sunday: another week's.
        const sunday = renderList({ entries: [...COUNTED, '2026-11-30'].map(d => leaveOn(d)), counted: COUNTED,
            rest: ['2026-11-27', '2026-11-28', '2026-11-30'], sundays: ['2026-11-29'] });
        twoTaps(sunday.xs()[0]);
        assert.deepEqual(sunday.calls[0].slice(2, 4), ['2026-11-23', '2026-11-26']);
        // Leave on 1 Jan beyond a 31 Dec row belongs to next year's list.
        const yearEnd = renderList({ entries: ['2026-12-30', '2026-12-31', '2027-01-01'].map(d => leaveOn(d)),
            counted: ['2026-12-30', '2026-12-31'], rest: ['2027-01-01'] });
        twoTaps(yearEnd.xs()[0]);
        assert.deepEqual(yearEnd.calls[0].slice(2, 4), ['2026-12-30', '2026-12-31']);
    });
});

// THE ENTRY POINT, NOT ONLY THE RULE: the real merger, the real rest-day rule, the real entitlement
// rule and the real delete-set builder, on a member and week found from the roster, so the case
// moves with it. The finding's week: four worked days listed, a Friday and a Saturday rest day
// holding leave — and after the ✕, nothing of the booking may be left on record.
describe('the ✕, through the real pipeline, leaves nothing of the booking behind', () => {
    it('deletes the Friday and Saturday leave the old ✕ left on record', async () => {
        const rd = await import('../roster-data.js');
        const df = await import('../date-format.js');
        const ou = await import('../override-utils.js');
        const pd = await import('../admin-period-dates.js');
        const { consumesEntitlement } = await import('../al-entitlement.js');
        /** @type {any} */ let found = null;
        for (let currentWeek = 1; currentWeek <= rd.CONFIG.MAIN_ROSTER_WEEKS; currentWeek++) {
            const m = inventedRow({ currentWeek });
            for (let i = 0; i < 120 && !found; i++) {
                const d = new Date(2026, 10, 2 + i);
                if (d.getDay() !== 1) continue;
                const iso = (/** @type {number} */ k) => df.formatISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + k));
                const rest = (/** @type {number} */ k) => ou.isRestShift(rd.getBaseShift(m, df.parseISODate(iso(k))));
                if (![0, 1, 2, 3].some(rest) && rest(4) && rest(5)) found = { m, dates: [0, 1, 2, 3, 4, 5].map(iso) };
            }
            if (found) break;
        }
        assert.ok(found, 'premise: some member works Mon–Thu with the Friday and Saturday off');
        const ovs = found.dates.map((/** @type {string} */ date, /** @type {number} */ i) =>
            ({ id: `al${i}`, memberName: found.m.name, date, type: 'annual_leave', value: 'AL', source: 'manual' }));
        const byDate = new Map(ovs.map((/** @type {any} */ o) => [o.date, o]));
        const els = { box: new El('div'), body: new El('div'), fb: new El('div') };
        /** @type {string[][]} */ const deleted = [];
        const bp = createBookedPeriods({
            doc: /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => /** @type {any} */ (els)[id] || null,
                createElement: (/** @type {string} */ t) => new El(t), activeElement: null }),
            getEntries: ownRows(() => ovs), hasAuthority: (/** @type {string} */ n) => n === found.m.name,
            memberFor: (/** @type {string} */ n) => (n === found.m.name ? found.m : undefined),
            memberDateMap: (/** @type {string} */ n) => (n === found.m.name ? byDate : new Map()),
            onDelete: (/** @type {string} */ type, /** @type {string} */ memberName, /** @type {string} */ start, /** @type {string} */ end) => {
                deleted.push(ou.computePeriodDeleteIds(ovs, { type, memberName, start, end, isRestGap: (/** @type {string} */ d) => pd.isRestGap(d, found.m) }));
            },
        });
        bp.render({ type: 'annual_leave', memberName: found.m.name, boxId: 'box', bodyId: 'body', feedbackId: 'fb',
            consumes: consumesEntitlement, countFn: (/** @type {number} */ n) => `${n} days`, countClass: 'al-period-count', preferredYear: '2026' });
        const rows = all(els.body, e => e.className === 'al-period-row');
        assert.equal(rows.length, 1, 'premise: the four worked days are one listed period');
        assert.match(rows[0].textContent, /4 days/, 'premise: the rest-day leave is not counted');
        twoTaps(all(rows[0], e => e.className.split(' ').includes('btn-period-delete'))[0]);
        assert.deepEqual([...deleted[0]].sort(), ovs.map((/** @type {any} */ o) => o.id).sort(),
            `left on record: ${ovs.filter((/** @type {any} */ o) => !deleted[0].includes(o.id)).map((/** @type {any} */ o) => o.date)}`);
    });
});

// A STORED CHRISTMAS DAY IS THE CHRISTMAS ROW'S, AND THE LINE SAYS WHAT WENT (review, Nov 2026)
// A December period's ✕ reached on through the rest days to a leave record stored on Christmas Day — a
// day the Christmas row lists with a ✕ of its own — and took it unsaid; and every row's line counted only
// the days it listed, never the uncounted ones it took with them.
describe('a December period\'s ✕ leaves a stored Christmas day to the Christmas row', () => {
    it('the reach stops short of Christmas Day: the leave stored there is not this row\'s', () => {
        const DAYS = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
        const r = renderList({ entries: [...DAYS, '2026-12-25'].map(d => leaveOn(d)), counted: DAYS,
            rest: ['2026-12-25', '2026-12-26'], sundays: ['2026-12-27'] });
        twoTaps(r.xs()[0]);
        assert.deepEqual(r.calls[0].slice(2, 4), ['2026-12-21', '2026-12-24']);
    });
});

describe('periodDelete — what a row\'s ✕ deletes, and the line that says so', () => {
    // An INVENTED member on fixed pattern 1, the Mon–Fri line: every weekend is a rest day.
    const Q = { name: 'Q. Example', role: 'CEA', rosterType: 'fixed', currentWeek: 1 };
    const rec = (/** @type {string} */ date) => ({ id: `q${date}`, memberName: Q.name, date, type: 'annual_leave', value: 'AL',
        source: 'manual', createdAt: { seconds: 1 } });
    const ask = (/** @type {any[]} */ overrides, /** @type {string} */ start, /** @type {string} */ end, /** @type {number} */ listedCount) =>
        periodDelete({ overrides, type: 'annual_leave', memberName: Q.name, start, end, isRestGap: d => isRestGap(d, Q), listedCount });

    it('a period spanning Christmas leaves the leave stored on Christmas Day; the Christmas row\'s own ✕ takes it', () => {
        // Thu 24 and Mon 28 Dec listed as one run across the closure days; leave also stored on Fri 25.
        const overrides = ['2026-12-24', '2026-12-25', '2026-12-28'].map(rec);
        const period = ask(overrides, '2026-12-24', '2026-12-28', 2);
        assert.deepEqual([...period.ids].sort(), ['q2026-12-24', 'q2026-12-28']);
        assert.equal(period.said, '✓ Deleted 2 days of Annual Leave for Q. Example');
        assert.deepEqual(ask(overrides, '2026-12-25', '2026-12-25', 1).ids, ['q2026-12-25']);
    });

    it('the Christmas row\'s ✕ names the days it took, never a count — that row says "Not counted" (Admin audit, 16 Dec 2026)', () => {
        // "✓ Deleted 2 days of Annual Leave" about days the row marks as costing nothing read as two days given back.
        const both = ['2026-12-25', '2026-12-26'].map(rec);
        assert.equal(ask(both, '2026-12-25', '2026-12-26', 2).said,
            '✓ Deleted the leave recorded on Christmas Day and Boxing Day for Q. Example');
        assert.equal(ask(both, '2026-12-26', '2026-12-26', 1).said, '✓ Deleted the leave recorded on Boxing Day for Q. Example');
        // CONTROL: an ordinary row keeps its count.
        assert.equal(ask(['2026-12-21'].map(rec), '2026-12-21', '2026-12-21', 1).said, '✓ Deleted 1 day of Annual Leave for Q. Example');
    });

    // An ABSENCE over a worked Boxing Day is one of the days its row lists and counts, and only leave has a Christmas row to
    // delete it from: the ✕ left Boxing Day behind and said all seven had gone (Admin audit, 27 Dec 2026).
    it('an absence\'s ✕ takes every day its row lists, Boxing Day too', () => {
        const days = ['2026-12-24', '2026-12-26', '2026-12-28'];
        const overrides = days.map(d => ({ ...rec(d), type: 'sick', value: 'SICK' }));
        const r = periodDelete({ overrides, type: 'sick', memberName: Q.name, start: days[0], end: days[2], isRestGap: d => isRestGap(d, Q), listedCount: 3 });
        assert.deepEqual([...r.ids].sort(), days.map(d => `q${d}`));
        assert.equal(r.said, '✓ Deleted 3 absence days for Q. Example');
    });

    it('the line names the uncounted days a row takes with the ones it listed', () => {
        // Mon 1 – Fri 5 Mar 2027 listed; leave on Sat 6 Mar, a rest day, costs nothing and so is not listed.
        const overrides = ['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05', '2027-03-06'].map(rec);
        const r = ask(overrides, '2027-03-01', '2027-03-06', 5);
        assert.equal(r.ids.length, 6);
        assert.equal(r.said, '✓ Deleted 5 days of Annual Leave for Q. Example, and 1 more day that was not counted');
        assert.equal(ask(overrides, '2027-03-01', '2027-03-05', 5).said, '✓ Deleted 5 days of Annual Leave for Q. Example', 'CONTROL: nothing more, nothing said');
        assert.equal(ask(overrides, '2027-03-04', '2027-03-05', 0).said, '✓ Deleted 2 days of Annual Leave for Q. Example that were not counted', 'every day past a Spare week\'s four');
        assert.equal(ask(overrides, '2027-03-04', '2027-03-04', 0).said, '✓ Deleted 1 day of Annual Leave for Q. Example that was not counted');
    });

    // THE OLDER COPY A DELETED RECORD OUTRANKS GOES WITH IT (review, Nov 2026), as in every other Admin delete
    // since v24.48. A day from before the fixed per-day ids can hold two manual records; the newer is the one
    // the list shows, and deleting it alone let the older show as the day's value again.
    describe('a day holding an older copy from before the fixed ids', () => {
        const stamp = (/** @type {string} */ iso) => ({ seconds: Date.parse(iso) / 1000 });
        const TUE = '2026-10-13';   // a Tuesday: a working day on the Mon–Fri line
        const olderLeave = { id: 'oldLeave', memberName: Q.name, date: TUE, type: 'annual_leave', value: 'AL', source: 'manual', createdAt: stamp('2026-09-01T09:00:00Z') };
        const newerAbsence = { id: 'newAbsence', memberName: Q.name, date: TUE, type: 'sick', value: 'SICK', source: 'manual', createdAt: stamp('2026-09-02T09:00:00Z') };
        const absenceList = (/** @type {any[]} */ overrides) => periodDelete({ overrides, type: 'sick', memberName: Q.name,
            start: TUE, end: TUE, isRestGap: d => isRestGap(d, Q), listedCount: 1 });

        it('the Recorded Absence dates ✕ takes the older leave too, so the allowance does not fall', () => {
            const overrides = [olderLeave, newerAbsence];
            const left = (/** @type {string[]} */ ids) => overrides.filter(o => !ids.includes(o.id));
            const remaining = (/** @type {any[]} */ rows) => alPosition({ overrides: rows, member: Q, year: 2026, todayStr: '2026-11-18' }).remaining;
            assert.equal(remaining(left(['newAbsence'])), /** @type {number} */ (remaining(overrides)) - 1,
                'premise: the absence alone gone, the older leave is the day again and costs a day');
            const r = absenceList(overrides);
            assert.deepEqual([...r.ids].sort(), ['newAbsence', 'oldLeave']);
            assert.equal(remaining(left(r.ids)), remaining(overrides), 'nothing left to resurface: the allowance stands');
            assert.equal(r.said, '✓ Deleted 1 absence day for Q. Example, and an earlier entry for Tue 13 Oct');
        });

        it('the Recorded Annual Leave dates ✕ takes an older shift under the leave', () => {
            const olderShift = { ...olderLeave, id: 'oldShift', type: 'shift', value: '06:00-14:00' };
            const newerLeave = { ...newerAbsence, id: 'newLeave', type: 'annual_leave', value: 'AL' };
            const r = ask([olderShift, newerLeave], TUE, TUE, 1);
            assert.deepEqual([...r.ids].sort(), ['newLeave', 'oldShift']);
            assert.equal(r.said, '✓ Deleted 1 day of Annual Leave for Q. Example, and an earlier entry for Tue 13 Oct');
        });

        it('only what the deleted record outranks: a roster import stays, and an absence that is not what the day shows is none', () => {
            const newerShift = { ...olderLeave, id: 'newShift', type: 'shift', value: '06:00-14:00', createdAt: stamp('2026-09-03T09:00:00Z') };
            const imported = { ...olderLeave, id: 'imported', type: 'shift', value: '06:00-14:00', source: 'roster_import' };
            const r = absenceList([newerAbsence, imported]);
            assert.deepEqual(r.ids, ['newAbsence']);
            assert.equal(r.said, '✓ Deleted 1 absence day for Q. Example', 'nothing more taken, nothing more said');
            assert.deepEqual(absenceList([newerAbsence, newerShift, imported]).ids, []);
        });
    });

    // A ROSTER PDF'S ENTRY STANDS UNDER A HAND CHANGE (25 Dec 2026), so a day can hold a record that is not what it shows.
    // Read by type alone, a ✕ counted a dead one: the second check of that change, before it shipped.
    describe('a roster PDF\'s entry under a hand change is not what the day holds', () => {
        const booked = { seconds: 1_790_000_000 }, SAT = '2026-10-17', SUN = '2026-10-18', MON = '2026-10-19', WED = '2026-10-21', THU = '2026-10-22', FRI = '2026-10-23';
        const of = (/** @type {string} */ id, /** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value, more = {}) =>
            ({ id, memberName: Q.name, date, type, value, source: 'manual', createdAt: booked, ...more });
        const pdf = { source: 'roster_import', createdAt: { seconds: 1_780_000_000 } };

        it('leave the PDF printed under a hand-made shift does not keep the Sunday beside it at rest', () => {
            const r = ask([of('p', SAT, 'annual_leave', 'AL', pdf), of('hand', SAT, 'shift', '08:00-16:00', { createdAt: { seconds: 1_785_000_000 } }),
                of('sun', SUN, 'correction', 'RD'), of('mon', MON, 'annual_leave', 'AL')], MON, MON, 1);
            assert.deepEqual([...r.ids].sort(), ['mon', 'sun']);
            assert.match(r.said, /Sun 18 Oct, set as a rest day for this leave, is back on the roster\.$/);
        });

        it('an absence the PDF printed under the leave shows once the leave goes, so the Sunday between stays at rest', () => {
            for (const sunday of [of('sun', SUN, 'correction', 'RD'), of('sun', SUN, 'correction', 'RD', pdf)]) {
                const r = ask([of('ps', SAT, 'sick', 'SICK', pdf), of('pm', MON, 'sick', 'SICK', pdf), of('sat', SAT, 'annual_leave', 'AL'),
                    sunday, of('mon', MON, 'annual_leave', 'AL')], SAT, MON, 2);
                assert.deepEqual([r.ids.sort(), r.said], [['mon', 'sat'], '✓ Deleted 2 days of Annual Leave for Q. Example']);
            }
        });

        it('a Sunday the PDF printed as rest was set by no booking: it stays when the leave beside it goes', () => {
            const TUE = '2026-10-20', r = ask([of('ps', SUN, 'correction', 'RD', pdf), of('pm', MON, 'annual_leave', 'AL', pdf), of('pt', TUE, 'annual_leave', 'AL', pdf),
                of('mon', MON, 'annual_leave', 'AL'), of('tue', TUE, 'annual_leave', 'AL')], MON, TUE, 2);
            assert.deepEqual([r.ids.sort(), r.said], [['mon', 'pm', 'pt', 'tue'], '✓ Deleted 2 days of Annual Leave for Q. Example']);
        });

        // INSIDE the leave, where the one above stands beside it: it went with the period, the Calendar showed the base pattern's turn on a day the roster printed as rest, and the receipt said the
        // leave had set it (1 Jan 2027). One the same upload wrote with the leave still goes with it.
        it('a Sunday the PDF printed as rest inside the leave stays when the leave goes', () => {
            const r = ask([of('ps', SUN, 'correction', 'RD', pdf), of('sat', SAT, 'annual_leave', 'AL'), of('mon', MON, 'annual_leave', 'AL')], SAT, MON, 2);
            assert.deepEqual([r.ids.sort(), r.said], [['mon', 'sat'], '✓ Deleted 2 days of Annual Leave for Q. Example']);
            const own = ask([of('ps', SUN, 'correction', 'RD', pdf), of('sat', SAT, 'annual_leave', 'AL', pdf), of('mon', MON, 'annual_leave', 'AL', pdf)], SAT, MON, 2);
            assert.deepEqual(own.ids.sort(), ['mon', 'ps', 'sat']);
            // Their own rest day over the PDF's goes, and the day still shows Rest: it is not "back on the roster".
            const over = ask([of('ps', SUN, 'correction', 'RD', pdf), of('sun', SUN, 'correction', 'RD', { createdAt: { seconds: 1_785_000_000 } }), of('sat', SAT, 'annual_leave', 'AL'), of('mon', MON, 'annual_leave', 'AL')], SAT, MON, 2);
            assert.deepEqual([over.ids.sort(), over.said], [['mon', 'sat', 'sun'], '✓ Deleted 2 days of Annual Leave for Q. Example']);
        });

        it('a rest day the PDF printed under hand-made Sunday work is neither taken nor said to be back', () => {
            const r = ask([of('p', SUN, 'correction', 'RD', pdf), of('work', SUN, 'rdw', '09:00-17:00'),
                of('sat', SAT, 'annual_leave', 'AL'), of('mon', MON, 'annual_leave', 'AL')], SAT, MON, 2);
            assert.deepEqual([r.ids.sort(), r.said], [['mon', 'sat'], '✓ Deleted 2 days of Annual Leave for Q. Example']);
        });

        it('leave the PDF printed under a hand-made rest day is not one more day, and stays; under hand-made LEAVE it goes too', () => {
            const week = [of('w', WED, 'annual_leave', 'AL', pdf), of('p', THU, 'annual_leave', 'AL', pdf), of('f', FRI, 'annual_leave', 'AL', pdf)];
            const r = ask([...week, of('rest', THU, 'correction', 'RD')], WED, FRI, 2);
            assert.deepEqual([r.ids.sort(), r.said], [['f', 'w'], '✓ Deleted 2 days of Annual Leave for Q. Example']);
            assert.deepEqual(ask([...week, of('own', THU, 'annual_leave', 'AL')], WED, FRI, 3).ids.sort(), ['f', 'own', 'p', 'w']);
        });
    });

    // A SUNDAY THE BOOKING SET AS A REST DAY IS BACK ON THE ROSTER (review, Nov 2026). Booked Mon–Sun over a worked
    // Sunday, the leave was written Mon–Fri and the Sunday set as a rest day in the same batch (one timestamp);
    // the list stops at the Friday, and its ✕ takes the Sunday's correction too — which the line never said.
    it('a ✕ that takes the Sunday its booking set as a rest day says the Sunday is back on the roster', () => {
        const batch = { seconds: 1_790_000_000 };
        const week = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
        const sunday = { id: 'qSun', memberName: Q.name, date: '2026-12-06', type: 'correction', value: 'RD', source: 'manual', createdAt: batch };
        const leave = week.map(d => ({ ...rec(d), createdAt: batch }));
        const r = ask([...leave, sunday], week[0], week[4], 5);
        assert.ok(r.ids.includes('qSun'), 'premise: the booking\'s own Sunday correction goes with the period');
        assert.equal(r.said, '✓ Deleted 5 days of Annual Leave for Q. Example. Sun 6 Dec, set as a rest day for this leave, is back on the roster.');
        // Two weeks, two Sundays inside the period: named together, and an absence says "absence".
        const fortnight = ['2026-11-30', '2026-12-04', '2026-12-07', '2026-12-11', '2026-12-14'].map(d => ({ ...rec(d), type: 'sick', value: 'SICK', createdAt: batch }));
        const two = periodDelete({ overrides: [...fortnight, sunday, { ...sunday, id: 'qSun2', date: '2026-12-13' }], type: 'sick',
            memberName: Q.name, start: '2026-11-30', end: '2026-12-14', isRestGap: d => isRestGap(d, Q), listedCount: 5 });
        assert.equal(two.said, '✓ Deleted 5 absence days for Q. Example. Sun 6 Dec and Sun 13 Dec, set as rest days for this absence, are back on the roster.');
    });
});

// THE YEAR CHIPS, AND WHAT A TAP ON ONE LASTS (24 Dec 2026). `pin` was tested, as a link uses it; the tap itself, the
// member change that forgets it and the chip's keyboard focus were not, and each line could go with this file green.
describe('a year chip: a tap shows that year and stays there, until the member changes', () => {
    const BOTH = [leaveOn('2026-11-02'), leaveOn('2027-03-01')];
    const open = () => renderList({ entries: BOTH, counted: ['2026-11-02', '2027-03-01'] });
    const chip = (/** @type {any} */ r, /** @type {string} */ y) => all(r.els.body, e => e.className.split(' ').includes('al-year-chip')).find(e => e.textContent === y);
    const active = (/** @type {any} */ r) => all(r.els.body, e => e.className.split(' ').includes('is-active')).map(e => e.textContent);
    const listed = (/** @type {any} */ r) => all(r.els.body, e => e.className === 'al-period-dates').map(e => e.textContent);

    it('the tapped year\'s dates are listed, its chip pressed, and a later redraw keeps it', () => {
        const r = open();
        assert.deepEqual([active(r), listed(r)], [['2026'], ['2026-11-02']], 'premise: it opens on the banner\'s year');
        chip(r, '2027').click();
        assert.deepEqual([active(r), listed(r)], [['2027'], ['2027-03-01']]);
        assert.deepEqual([chip(r, '2027').getAttribute('aria-pressed'), chip(r, '2026').getAttribute('aria-pressed')], ['true', 'false']);
        r.rerender();
        assert.deepEqual(active(r), ['2027'], 'a save or a delete threw the reader back to the banner\'s year');
        r.bp.resetPinned();   // the member changed: the tap was not about this person
        r.rerender();
        assert.deepEqual(active(r), ['2026']);
    });

    it('a chip pressed from the keyboard keeps the keyboard, on the chip drawn in its place', () => {
        const r = open();
        const old = chip(r, '2027');
        old.focus();
        old.click();
        assert.notEqual(chip(r, '2027'), old, 'premise: the redraw made new chips');
        assert.equal(_focusDoc.activeElement, chip(r, '2027'), 'focus went with the old chip, to the top of the page');
    });

    it('the page is told each time a box is drawn, once it is on screen — and never for one that stays hidden', () => {
        const r = open();
        assert.deepEqual(r.drawn, [{ boxId: 'box', hidden: false }], 'a link to this list lands when it has a height');
        r.list.entries = [];
        r.rerender();
        assert.equal(r.els.box.hidden, true, 'premise: nothing left to list');
        assert.equal(r.drawn.length, 1);
    });
});

describe('a booking cut at the year end says, in each half, where the rest of it is', () => {
    it('the December half continues to 1 January, and the January half from 28 December, each with its year', () => {
        const DAYS = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'];
        const half = (/** @type {string} */ year) => {
            const r = renderList({ entries: DAYS.map(d => leaveOn(d)), counted: DAYS, year });
            const row = all(r.els.body, e => e.className === 'al-period-row')[0];
            return [all(row, e => e.className === 'al-period-count')[0].textContent, all(row, e => e.className === 'al-period-cont').map(e => e.textContent)];
        };
        assert.deepEqual(half('2026'), ['4 days', ['→ continues to 2027-01-01 2027']]);
        assert.deepEqual(half('2027'), ['1 days', ['← continued from 2026-12-28 2026']], 'a lone 1 January read as a one-day booking');
    });
});

// TWO RUNS OF LEAVE EITHER SIDE OF A REST DAY THE MEMBER WORKED ARE TWO BOOKINGS (review, Nov 2026). The list
// judged the day between by the base roster alone, so leave on either side of a rest day the member came in
// for (Rest Day Working) read as one period — and its ✕ took both. The real merge and gap rule; an invented member,
// on the first week of a CEA line with a rest day standing alone between two working days.
describe('the list does not join two runs of leave across a rest day the member worked', () => {
    it('one period across a bare rest day; two across the same day holding Rest Day Working', async () => {
        const rd = await import('../roster-data.js');
        const df = await import('../date-format.js');
        const ou = await import('../override-utils.js');
        const pd = await import('../admin-period-dates.js');
        const { consumesEntitlement } = await import('../al-entitlement.js');
        /** @type {any} */ let found = null;
        for (const [rosterType, weeks] of [['main', rd.CONFIG.MAIN_ROSTER_WEEKS], ['bilingual', rd.CONFIG.BILINGUAL_ROSTER_WEEKS]]) for (let w = 1; w <= weeks && !found; w++) {
            const m = { name: 'Q. Example', currentWeek: w, rosterType, role: 'CEA' };
            for (let i = 0; i < 90 && !found; i++) {
                const iso = (/** @type {number} */ k) => df.formatISO(new Date(2026, 10, 2 + i + k));
                const works = (/** @type {number} */ k) => !df.isSunday(iso(k)) && !ou.isRestShift(rd.getBaseShift(m, df.parseISODate(iso(k))));
                if (works(0) && !df.isSunday(iso(1)) && !works(1) && works(2)) found = { m, days: [iso(0), iso(1), iso(2)] };
            }
        }
        assert.ok(found, 'premise: a working day, a non-Sunday rest day and a working day in a row on some week of a line');
        const [before, rest, after] = found.days;
        const leave = [before, after].map((date, i) => ({ id: `al${i}`, memberName: found.m.name, date, type: 'annual_leave', value: 'AL', source: 'manual' }));
        /** @type {string[][]} */ let asked = [];
        const rowsWith = (/** @type {any[]} */ records) => {
            const byDate = new Map(records.map(o => [o.date, o]));
            const els = { box: new El('div'), body: new El('div'), fb: new El('div') };
            asked = [];
            createBookedPeriods({
                doc: /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => /** @type {any} */ (els)[id] || null,
                    createElement: (/** @type {string} */ t) => new El(t), activeElement: null }),
                getEntries: ownRows(() => leave), hasAuthority: (/** @type {string} */ n) => n === found.m.name,
                memberFor: (/** @type {string} */ n) => (n === found.m.name ? found.m : undefined),
                memberDateMap: (/** @type {string} */ n) => (n === found.m.name ? byDate : new Map()),
                onDelete: async (/** @type {string} */ _t, /** @type {string} */ _m, /** @type {string} */ start, /** @type {string} */ end) => { asked.push([start, end]); },
            }).render({ type: 'annual_leave', memberName: found.m.name, boxId: 'box', bodyId: 'body', feedbackId: 'fb',
                consumes: consumesEntitlement, countFn: (/** @type {number} */ n) => `${n} days`, countClass: 'al-period-count', preferredYear: before.slice(0, 4) });
            return all(els.body, e => e.className === 'al-period-row');
        };
        assert.equal(rowsWith(leave).length, 1, 'a bare rest day between them: one booking');
        const worked = { id: 'rdw', memberName: found.m.name, date: rest, type: 'rdw', value: '07:00-15:00', source: 'manual' };
        const rows = rowsWith([...leave, worked]);
        assert.equal(rows.length, 2, 'the member came in on the rest day: two bookings');
        twoTaps(all(rows[0], e => e.className.split(' ').includes('btn-period-delete'))[0]);
        assert.deepEqual(asked, [[before, before]], 'and the first one\'s ✕ deletes that booking alone');
    });
});

describe('a January day moved to the year before says so, in both years\' lists (v25.18)', () => {
    // 1 Jan 2027 comes out of 2026's allowance; 4 Jan stays on 2027's. One listed run, Fri 1 – Mon 4.
    const JAN = [leaveOn('2027-01-01', { leaveYear: 2026 }), leaveOn('2027-01-04')];
    const opts = { counted: ['2026-12-14', '2027-01-01', '2027-01-04'], rest: ['2027-01-02'], sundays: ['2027-01-03'] };

    it('its row in 2027 names the year it comes out of', () => {
        const r = renderList({ ...opts, entries: [leaveOn('2026-12-14'), ...JAN], year: '2027' });
        const row = all(r.els.body, e => e.className === 'al-period-row').find(e => /2027-01-01/.test(e.textContent));
        assert.ok(row, 'premise: the January row is on screen');
        const note = all(row, e => e.className === 'al-period-note')[0];
        assert.equal(note?.textContent, '1 day from 2026’s allowance');
    });

    it('2026, where the banner counts it, ends by naming it — its own list cannot show it', () => {
        const r = renderList({ ...opts, entries: [leaveOn('2026-12-14'), ...JAN], year: '2026' });
        const foot = all(r.els.body, e => e.className === 'ly-note')[0];
        assert.equal(foot?.textContent, 'Also from 2026’s allowance: 1 day in January 2027, listed under 2027.');
    });

    // External review of v26.55: 2 January moved to 2026, then 28 December booked, so 2 January became a Spare
    // week's fifth day and cost nothing. Both lists still said it came out of 2026's allowance. The stored year
    // choice stays; a day is described as coming out of it only while it is charged.
    it('a moved day the Spare week makes free is not said to come out of either allowance', () => {
        const entries = [leaveOn('2026-12-14'), leaveOn('2027-01-01', { leaveYear: 2026 }), leaveOn('2027-01-04')];
        const listed = ['2026-12-14', '2027-01-01', '2027-01-04'];
        const counted = ['2026-12-14', '2027-01-04'];   // 1 January listed, but past the week's four
        const in2027 = renderList({ ...opts, entries, listed, counted, year: '2027' });
        assert.equal(all(in2027.els.body, e => e.className === 'al-period-note' && /allowance/.test(e.textContent)).length, 0,
            'the January row does not say "1 day from 2026’s allowance" of a day that costs nothing');
        // …AND THE ROW SAYS WHAT IT DOES COST (third pass, 22 Dec 2026): Fri 1 and Mon 4 January are both listed, and
        // only the Monday is charged — 2 listed − 1 charged = 1 Spare day past the week's four. The pill counts the
        // 1, and the note says why it is fewer than the days in the row. Until now no Node test read either: the pill
        // could count every listed day, and the note could go, with this file green.
        const janRows = all(in2027.els.body, e => e.className === 'al-period-row');
        assert.equal(janRows.length, 1, 'premise: January 2027 is one row, Fri 1 – Mon 4');
        assert.match(janRows[0].textContent, /2027-01-01 – 2027-01-04/, 'premise: the row spans both listed days');
        assert.deepEqual(all(janRows[0], e => e.className === 'al-period-note').map(e => e.textContent),
            ['1 Spare day not counted — a Spare week uses at most 4']);
        assert.equal(all(janRows[0], e => e.className === 'al-period-count')[0]?.textContent, '1 days',
            'the pill counts the day charged, not the two listed');
        twoTaps(in2027.xs()[0]);
        assert.equal(in2027.calls[0][6], 1, 'its ✕ is told the pill\'s figure: a Spare week read "4 days", and "Deleted 6 days" (2 Jan 2027)');
        const in2026 = renderList({ ...opts, entries, listed, counted, year: '2026' });
        assert.equal(all(in2026.els.body, e => e.className === 'ly-note').length, 0, 'nor does 2026 claim it');
    });

    it('a day on its own year, or a leaveYear the rules would refuse, is not marked', () => {
        const refused = [leaveOn('2026-12-14'), leaveOn('2027-01-01', { leaveYear: 2025 }), leaveOn('2027-01-04')];
        const in2027 = renderList({ ...opts, entries: refused, year: '2027' }).els.body;
        assert.equal(all(in2027, e => e.className === 'al-period-row').length, 1, 'premise: the January row is drawn, so "no note" is about a row');
        assert.equal(all(in2027, e => e.className === 'al-period-note').length, 0);
        const in2026 = renderList({ ...opts, entries: refused, year: '2026' }).els.body;
        assert.equal(all(in2026, e => e.className === 'al-period-row').length, 1, 'premise: the December row is drawn');
        assert.equal(all(in2026, e => e.className === 'ly-note').length, 0);
    });
});

describe('after a delete from the keyboard, focus is handed on — never dropped to the page', () => {
    const THREE = ['2026-11-02', '2026-11-04', '2026-11-06'];   // three one-day rows: Mon, Wed, Fri
    /** The delete as the page does it: the row's records go, and the box re-renders. */
    const landing = (/** @type {any} */ r) => async (/** @type {string} */ _t, /** @type {string} */ _m, /** @type {string} */ start) => {
        r.list.entries = r.list.entries.filter((/** @type {any} */ e) => e.date !== start);
        r.rerender();
    };

    it('to the ✕ now in the deleted row\'s place', async () => {
        /** @type {any} */ const del = renderList({ entries: THREE.map(d => leaveOn(d)), counted: THREE, onDelete: (/** @type {any[]} */ ...a) => landing(del)(...a) });
        del.xs()[1].focus();
        twoTaps(del.xs()[1]);
        await settled();
        assert.equal(del.xs().length, 2, 'premise: the Wednesday row went');
        assert.equal(_focusDoc.activeElement, del.xs()[1], 'focus belongs on the Friday row\'s ✕, now second');
    });

    it('to the line saying what happened, when the list emptied and hid', async () => {
        /** @type {any} */ const del = renderList({ entries: [leaveOn('2026-11-02')], counted: ['2026-11-02'],
            onDelete: async () => { del.list.entries = []; del.rerender(); } });
        del.xs()[0].focus();
        twoTaps(del.xs()[0]);
        await settled();
        assert.equal(del.els.box.hidden, true, 'premise: nothing left, so the box hid');
        assert.equal(_focusDoc.activeElement, del.els.fb);
    });

    it('and back to the same ✕ when the delete was refused', async () => {
        const del = renderList({ entries: THREE.map(d => leaveOn(d)), counted: THREE,
            onDelete: async () => { _focusDoc.activeElement = null; throw new Error('refused'); } });
        const x = del.xs()[2];
        x.focus();
        twoTaps(x);
        await settled();
        assert.equal(_focusDoc.activeElement, x);
        assert.equal(x.textContent, '✕', 'and it is idle again');
    });

    // THE OVER-ALLOWANCE QUESTION (external review of v26.58): a delete that asks hands focus to the bar, so the list
    // must not take it back; and "Save anyway" runs the delete again through this control, with the first tap's view.
    it('a delete that asked leaves focus where the question put it, and its answer runs again here', async () => {
        /** @type {any[]} */ const asks = [];
        /** @type {any} */ const del = renderList({ entries: THREE.map(d => leaveOn(d)), counted: THREE,
            onDelete: (/** @type {any[]} */ ...a) => {
                const ask = a[7];
                if (!ask.atPress) { asks.push(ask); _focusDoc.activeElement = 'the bar'; return 'asked'; }
                return landing(del)(...a);
            } });
        del.xs()[1].focus();
        twoTaps(del.xs()[1]);
        await settled();
        assert.equal(_focusDoc.activeElement, 'the bar', 'the list took focus back from the question');
        assert.equal(del.xs()[1].textContent, '✕', 'and the control is idle under it');
        assert.equal(typeof asks[0]?.resume, 'function', 'premise: the control handed over a way to run it again');
        asks[0].resume({ shown: ['as at the tap'] });
        await settled();
        assert.deepEqual(del.calls.at(-1)[7].atPress, { shown: ['as at the tap'] }, 'the answer carries the first tap\'s view');
        assert.equal(del.xs().length, 2, 'and the delete ran');
        assert.equal(_focusDoc.activeElement, del.xs()[1], 'focus follows it, as "Save anyway" had it');
    });

    it('a mouse delete moves nothing', async () => {
        /** @type {any} */ const del = renderList({ entries: THREE.map(d => leaveOn(d)), counted: THREE, onDelete: (/** @type {any[]} */ ...a) => landing(del)(...a) });
        _focusDoc.activeElement = null;
        twoTaps(del.xs()[0]);
        await settled();
        assert.equal(_focusDoc.activeElement, null);
    });
});

describe('the two-tap ✕ and a slow delete', () => {
    it('a slow delete keeps its in-flight mark — nothing puts ✕ back over it', async () => {
        /** @type {Function} */ let finish = () => {};
        const del = renderList({ entries: [leaveOn('2026-11-02')], counted: ['2026-11-02'],
            onDelete: (/** @type {any[]} */ ...a) => { const btn = a[5]; btn.disabled = true; btn.textContent = '…';
                return new Promise(res => { finish = () => { btn.disabled = false; res(undefined); }; }); } });
        const x = del.xs()[0];
        twoTaps(x);
        mock.timers.tick(6000);
        assert.equal(x.textContent, '…', 'the request is still running');
        finish();
        for (let i = 0; i < 5; i++) await Promise.resolve();
        assert.equal(x.textContent, '✕');
    });
});

// A DOUBLE TAP IS ONE GESTURE (confirm review, Nov 2026): the second tap of a double tap met an armed ✕ and deleted
// at once. The minimum lives in `twoTap`, the one way to arm, and two-tap.test.mjs holds it (and the bulk delete's
// re-arm). That a row's ✕ arms THROUGH `twoTap` is held above: the Christmas row's ✕ and the slow delete
// both go red when the row arms any other way.

// THE DELETE IS IN FLIGHT FROM THE CONFIRMING TAP (review, 22 Nov 2026)
// Asserted in admin-period-delete.test.mjs, through the real admin-period-delete.js with every dependency injected.
