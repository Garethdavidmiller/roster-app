// @ts-check
// @lane unit
/**
 * calendar-al-lightbox.test.mjs — the Calendar's leave panel and day panel, through the real
 * `initCalendarLightboxes`.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-al-lightbox.test.mjs   (part of test:unit)
 *
 * WHY THIS FILE EXISTS. The leave panel's load was tested by its SOURCE TEXT only
 * (al-entitlement.test.mjs pins the read's bounds), so nothing ran it, and the one rule that matters
 * most on a shared phone had no test at all: a balance is kept on this device only for the reader's
 * OWN panel, and only while it still is. A read can outlive what made it theirs — access lost, a
 * sign-out or session expiry in another tab, another member signed in — and each of those deletes
 * the stored copy (CALENDAR_DATA.md 17). The panel decided whether to save before the read went out
 * and acted on that answer after it came back, so the late answer wrote the balance back.
 *
 * Driven through the real panel, the real access state, the real stored copy (calendar-snapshot.js)
 * and the real leave maths, on index.html's own markup in a real DOM. Mocked: Firestore (a read the test
 * answers by hand), the lightbox lifecycle, the session, the access KIND and the member selector.
 * The access kind mirrors the real `getAccessType`: 'none' whenever the one access state has shut.
 * The names are invented.
 */
import { test, describe, mock, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { domFrom, installDom } from './fake-dom.mjs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT_URL = new URL('../', import.meta.url);

/** The day panel's change caption as index.html has it — read from the markup, so a test cannot pass
 *  on words the page does not carry. */
const HTML = readFileSync(new URL('./index.html', REPO_ROOT_URL), 'utf8');
const CAPTION_BASE = /<span class="ddc-eyebrow" id="dayDetailChangeFrom"[^>]*>([^<]*)<\/span>/.exec(HTML)?.[1] ?? '';

// This device's storage — ls.js reads the global
const { store } = installMemoryStorage();

// The page: index.html's own body in a real DOM (test/fake-dom.mjs), so each panel finds the markup it ships with
// — the could-not-load line's words and the day panel's change caption among it, which the panels read once, as they start.
const { document: page, window: pageWindow } = domFrom(/<body[^>]*>([\s\S]*)<\/body>/.exec(HTML)?.[1] ?? '');
installDom(page, pageWindow);
const byId = (/** @type {string} */ id) => /** @type {any} */ (page.getElementById(id));
/** An event reaching `id` as the browser sends one, carrying what the test says of it. @returns {any} */
const fire = (/** @type {string} */ id, /** @type {string} */ type, /** @type {Record<string, any>} */ props = {}) => {
    const e = new Event(type, { bubbles: true, cancelable: true });
    for (const [k, value] of Object.entries(props)) Object.defineProperty(e, k, { value });
    byId(id).dispatchEvent(e);
    return e;
};

// Firestore: each read waits for the test to answer it
// THE STAND-IN HONOURS THE QUERY. It used to ignore `where`, so a read that
// stopped at 31 December, or began on 1 January, was answered with every row a test offered and the
// panel's figures came out right anyway — the bounds could only be pinned by reading the source. Now
// each `where` is recorded and `answer()` returns only the rows it lets through, as Firestore would.
/** @typedef {{ field: string, op: string, value: any }} Clause */
/** @type {{ resolve: (snap: any) => void, reject: (e: any) => void, clauses: Clause[] }[]} */
let reads = [];
/** @param {any} row @param {Clause} c */
const passes = (row, c) => {
    const v = row?.[c.field];
    switch (c.op) {
        case '==': return v === c.value;
        case '>=': return v >= c.value;
        case '<=': return v <= c.value;
        case '>':  return v > c.value;
        case '<':  return v < c.value;
        default: throw new Error(`the stand-in does not know the operator ${c.op}`);
    }
};
/** The member's stored allowances, as the server holds them. @type {any[]} */
const allowanceRows = [];
/** When set, the allowances read fails with it, as offline or a refused read does. @type {any} */
let allowanceFails = null;
/** Each read of the allowances taken from here waits for the test to settle it — a slow read, held by hand.
 *  @type {Array<{ promise: Promise<any>, resolve: (v: any) => void, reject: (e: any) => void }>} */
const allowanceHeldReads = [];
/** The allowances' answer, as the server gives it: only the rows the read's clauses let through. */
const allowanceSnap = (/** @type {Clause[]} */ clauses = []) => ({ metadata: { fromCache: false }, forEach: (/** @type {any} */ fn) => allowanceRows
    .filter(r => clauses.every(c => passes(r, c))).forEach(r => fn({ id: `${r.year}_${r.memberName}`, data: () => r })) });
mock.module('../firebase-client.js', { namedExports: {
    db: {}, COLLECTIONS: { overrides: 'overrides', alAllowances: 'alAllowances' },
    collection: (/** @type {any} */ _db, /** @type {string} */ path) => ({ path }),
    query: (/** @type {any} */ coll, /** @type {Clause[]} */ ...clauses) => ({ path: coll?.path, clauses }),
    where: (/** @type {string} */ field, /** @type {string} */ op, /** @type {any} */ value) => ({ field, op, value }),
    // The member's stored allowances (al-allowance-read.js) are read beside their records, and answered at once
    // from `allowanceRows`, apart from `reads`, which the tests below settle by hand, one record read at a time.
    getDocs: (/** @type {{ path?: string, clauses?: Clause[] }} */ q) => (q?.path === 'alAllowances'
        ? allowanceHeldReads.length ? /** @type {any} */ (allowanceHeldReads.shift()).promise
            : allowanceFails ? Promise.reject(allowanceFails) : Promise.resolve(allowanceSnap(q.clauses))
        : new Promise((resolve, reject) => { reads.push({ resolve, reject, clauses: q?.clauses ?? [] }); })),
} });

// The lightbox lifecycle: open runs onOpen, close runs onClose, nothing else
/** Every close, in order, and every link click handed to `followLinkOutOf`. @type {string[]} */
let closes = [];
/** @type {Array<{ lb: any, e: any }>} */
let followed = [];
/** What waits for the close's history echo — run by hand, so a test can see what came first. @type {Array<() => void>} */
let settleWaiters = [];
mock.module('../overlay.js', { namedExports: {
    createLightbox: (/** @type {any} */ { overlay, onOpen, onClose }) => ({ overlay, open: () => onOpen?.(), close: () => { closes.push(overlay?.id); onClose?.(); } }),
    // The real ones are overlay-history.test.mjs's; here what matters is that the panels hand them their exits.
    followLinkOutOf: (/** @type {any} */ lb, /** @type {any} */ e) => { followed.push({ lb, e }); return true; },
    whenHistorySettled: (/** @type {() => void} */ fn) => { settleWaiters.push(fn); },
} });

/** The member session.js holds, or null once signed out. @type {{ name: string }|null} */
let session = null;
mock.module('../session.js', { namedExports: { getSession: () => session } });

const accessState = await import('../calendar-access-state.js');
/** WHICH access is held. Read through the one state, as the real `getAccessType` is: 'none' once it has shut. */
let kind = 'named';
mock.module('../calendar-access.js', { namedExports: {
    getAccessType: () => (accessState.hasCalendarAccess() ? kind : 'none'),
} });

/** Whose calendar is on screen. @type {any} */
let shown = null;
/** A first run: nobody has chosen a name on this device. */
let firstRun = false;
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: () => shown, isFirstRun: () => firstRun } });
const { formatISO, parseISODate, londonNow } = await import('../date-format.js');   // the app's date is London's; a computer on UTC is a day out for an hour each summer night
const THIS_YEAR = londonNow().getFullYear();
let displayYear = THIS_YEAR;
mock.module('../calendar-state.js', { namedExports: { getDisplayYear: () => displayYear } });

const { setCalendarAccess, onCalendarAccess } = accessState;
const { clearSnapshot, saveLeaveBalance, readLeaveBalance } = await import('../calendar-snapshot.js');
const { CALENDAR_SNAPSHOT } = await import('../storage-keys.js');
const { alPosition } = await import('../al-entitlement.js');
const { clearAllowanceFigures: clearFiguresOnly } = await import('../al-allowance-figures.js');
const { resetAllowanceKnowledge } = await import('../al-allowance-state.js');
/** The figures and what the page knows of them go together: both are the page's for the visit. */
const clearAllowanceFigures = () => { clearFiguresOnly(); resetAllowanceKnowledge(); };
const { CONFIG } = await import('../roster-data.js');
const { getPaydaysAndCutoffs } = await import('../special-days.js');
const { initCalendarLightboxes } = await import('../calendar-al-lightbox.js');

// calendar-app.js's own listener, wired as the page wires it: a Calendar that has lost access keeps
// no copy (CALENDAR_DATA.md 17).
onCalendarAccess(({ open }) => { if (!open) clearSnapshot(); });
/** Team Week View on screen, where the name picker is hidden. */
let teamViewOn = false;
/** Every jump the day panel's Pay estimate asked for, with the closes that had happened by then. @type {Array<{ to: string, closedBefore: string[], waitersLeft: number }>} */
const jumps = [];
const { openDayDetail } = initCalendarLightboxes({
    navigateToPaycalc: (payday) => { jumps.push({ to: payday, closedBefore: [...closes], waitersLeft: settleWaiters.length }); },
    isTeamView: () => teamViewOn,
});

/** Two invented CEAs on the main line. */
const PERSON  = Object.freeze({ name: 'A. Person',  role: 'CEA', rosterType: 'main', currentWeek: 1 });
const EXAMPLE = Object.freeze({ name: 'Q. Example', role: 'CEA', rosterType: 'main', currentWeek: 2 });

/** Let every await after an answer run. */
const settle = () => new Promise(r => setTimeout(r, 0));
/** Open the leave panel, as the 🏖️ button does. */
const openLeavePanel = () => fire('alBtn', 'click');
/** Answer the oldest read still out, as the server would: with the rows its query lets through.
 *  @param {any[]} [rows] */
async function answer(rows = []) {
    const read = reads.shift();
    assert.ok(read, 'premise: the panel issued its read');
    const kept = rows.filter(r => read.clauses.every(c => passes(r, c)));
    read.resolve({ metadata: { fromCache: false }, forEach: (/** @type {Function} */ fn) => kept.forEach(r => fn({ data: () => r })) });
    await settle();
}
/** The stored copy, parsed, or null. */
const storedCopy = () => { const raw = store.get(CALENDAR_SNAPSHOT); return raw ? JSON.parse(raw) : null; };

/** Answer every read a test left out, so none holds its 15-second time limit open (panels audit D7: one did, and
 *  the suite sat idle for it on every run). Answered, not dropped: a dropped read's timer runs on. */
async function drainReads() {
    for (const read of reads.splice(0)) read.resolve({ metadata: { fromCache: false }, forEach() {} });
    await settle();
}

beforeEach(async () => {
    await drainReads();
    store.clear();
    reads = [];
    session = { name: PERSON.name };
    kind = 'named';
    shown = PERSON;
    firstRun = false;
    teamViewOn = false;
    displayYear = THIS_YEAR;
    setCalendarAccess(true);
});

describe('a first run asks for a name where a name can be chosen', () => {
    test('in the month view, "choose your name"; in Team View, where the picker is hidden, back to 📅 Month first', () => {
        firstRun = true;
        shown = null;   // as the real selector answers on a first run: nobody's
        session = null; // a brand-new visitor, signed out: asked for their OWN name
        openLeavePanel();
        assert.equal(byId('alLbError').textContent, 'Choose your name first to see your leave.');
        teamViewOn = true;
        openLeavePanel();
        assert.equal(byId('alLbError').textContent, 'Go back to 📅 Month and choose your name to see your leave.',
            'in Team View the hint sent the member to a picker that is not on screen');
        assert.equal(reads.length, 0, 'nobody\'s leave was read');
        // The words name the button that leaves Team View, as Team View labels it.
        assert.match(readFileSync(new URL('./calendar-team-chrome.js', REPO_ROOT_URL), 'utf8'),
            /'<span class="btn-ico" aria-hidden="true">📅<\/span> Month'/, 'the month view\'s button is no longer "📅 Month"');
    });
});

// 5 Dec 2026: a SIGNED-IN login on a first run has no roster row of its own (Other Staff, a hidden manager —
// isFirstRun), so its name is not in the list. "Choose your name first" sent it looking for itself.
describe('a signed-in login with no roster of its own is asked for A name, and told whose leave it shows', () => {
    test('month view and Team View alike say "a name" and "that person’s leave", never "your name"', () => {
        firstRun = true;
        shown = null;
        session = { name: 'Q. Example' };   // signed in, with no row: the reason this is a first run at all
        openLeavePanel();
        assert.equal(byId('alLbError').textContent, 'Choose a name first to see that person’s leave.');
        teamViewOn = true;
        openLeavePanel();
        assert.equal(byId('alLbError').textContent, 'Go back to 📅 Month and choose a name to see that person’s leave.');
        assert.equal(reads.length, 0, 'nobody\'s leave was read');
    });
});

describe('a balance is kept only while it is still the reader\'s own — asked again as the read lands', () => {
    test('the reader\'s own panel keeps the balance it confirmed (premise: the rest are not vacuous)', async () => {
        openLeavePanel();
        await answer();
        assert.equal(storedCopy()?.member, PERSON.name);
        assert.ok(storedCopy()?.leave?.[String(THIS_YEAR)], 'the confirmed balance was not kept');
    });

    test('access lost while the read was out: the late answer keeps nothing', async () => {
        openLeavePanel();
        setCalendarAccess(false);   // the shut: the page deletes the copy, the panel closes
        assert.equal(store.get(CALENDAR_SNAPSHOT), undefined, 'premise: the copy is gone');
        await answer();
        assert.equal(store.get(CALENDAR_SNAPSHOT), undefined,
            'the balance was written back on a device that has lost access');
    });

    test('signed out in another tab while the read was out: the late answer keeps nothing', async () => {
        openLeavePanel();
        session = null;     // the other tab's clearSession…
        clearSnapshot();    // …which deletes the copy with it
        await answer();
        assert.equal(store.get(CALENDAR_SNAPSHOT), undefined,
            'the balance was written back after the member signed out');
    });

    test('another member signed in meanwhile: their copy is left alone', async () => {
        openLeavePanel();
        session = { name: EXAMPLE.name };
        clearSnapshot();
        saveLeaveBalance(EXAMPLE.name, THIS_YEAR, { taken: 1, booked: 2, entitlement: 32 });
        await answer();
        assert.equal(storedCopy()?.member, EXAMPLE.name,
            'the first member\'s late answer replaced the copy of the member now signed in');
        assert.equal(readLeaveBalance(PERSON.name, THIS_YEAR), null);
    });
});

// The panel shows the member ON SCREEN, and every read behind it is asked for that member (whole-app check, 24 Dec 2026): each
// other test here has the reader on their own calendar, so asking for the SIGNED-IN member's records, allowance or
// saved copy instead passed them all.
describe('on a colleague\'s calendar the panel shows the colleague\'s leave, never the reader\'s', () => {
    test('their name, their records and their allowance — and the reader\'s saved balance is not drawn first', async () => {
        saveLeaveBalance(PERSON.name, THIS_YEAR, { taken: 7, booked: 7, entitlement: 40, breakdown: null, sheetFigure: 40 });
        for (const [name, allowance] of [[PERSON.name, 40], [EXAMPLE.name, 28]]) allowanceRows.push({ memberName: name, year: THIS_YEAR, allowance, source: 'leave_sheet' });
        const day = (/** @type {number} */ m, /** @type {number} */ d) => formatISO(new Date(THIS_YEAR, m, d));
        const every = (/** @type {string} */ name, /** @type {number} */ month) => Array.from({ length: 28 }, (_, i) =>
            ({ memberName: name, date: day(month, i + 1), type: 'annual_leave', value: 'AL' })).filter(r => parseISODate(r.date).getDay() !== 0);
        const theirs = every(EXAMPLE.name, 5), own = every(PERSON.name, 2);
        const want = alPosition({ overrides: theirs, member: EXAMPLE, year: THIS_YEAR, todayStr: formatISO(londonNow()) });
        assert.ok(want.taken + want.booked > 0, 'premise: the colleague has leave that counts');
        shown = EXAMPLE;
        try {
            openLeavePanel();
            assert.equal(byId('alLbWho').textContent, EXAMPLE.name);
            assert.equal(byId('alLightbox').getAttribute('aria-label'), `Annual Leave balance, ${EXAMPLE.name}`);
            assert.equal(byId('alLbEntitlement').textContent, '…', 'the reader\'s own saved balance was drawn as the colleague\'s');
            await answer([...own, ...theirs]);
            assert.deepEqual([byId('alLbTaken').textContent, byId('alLbBooked').textContent, byId('alLbEntitlement').textContent],
                [String(want.taken), String(want.booked), '28']);
            assert.equal(storedCopy()?.member, PERSON.name, 'the reader\'s saved copy was replaced by the colleague\'s balance');
        } finally { allowanceRows.length = 0; clearAllowanceFigures(); }
    });
});

describe('a year with no allowance says why, and ‹ stops at the member\'s first year', () => {
    const JOINER = Object.freeze({ ...PERSON, startDate: new Date(THIS_YEAR, 2, 2) });

    test('a joiner\'s ‹ reaches the year they started and stops there — the year before has no allowance to show', async () => {
        shown = JOINER; displayYear = THIS_YEAR + 1;
        openLeavePanel();
        await answer();
        fire('alLbPrevYear', 'click');
        await answer();
        assert.equal(byId('alLbYear').textContent, String(THIS_YEAR), 'their first year');
        assert.equal(byId('alLbPrevYear').getAttribute('aria-disabled'), 'true', '‹ steps back into a year before the start date');
        assert.notEqual(byId('alLbPrevYear').disabled, true, '`disabled` drops a focused ‹ to <body> inside the modal');
        fire('alLbPrevYear', 'click');
        assert.equal(reads.length, 0, 'a click on ‹ still loaded the year before the start date');
        assert.equal(byId('alLbYear').textContent, String(THIS_YEAR));
    });

    test('opened on a year before the start date (the calendar can show one): the dashes come with words', async () => {
        shown = JOINER;
        displayYear = THIS_YEAR - 1;
        openLeavePanel();
        await answer();
        assert.equal(byId('alLbRemaining').textContent, '—');
        assert.equal(byId('alLbError').hidden, false, 'four dashes and no words');
        assert.equal(byId('alLbError').textContent, `No allowance for ${THIS_YEAR - 1}: that is before their start date.`);
    });

    test('opened two years before the start date, › still walks forward to the year they joined', async () => {
        shown = JOINER;
        displayYear = THIS_YEAR - 2;
        openLeavePanel();
        await answer();
        for (const year of [THIS_YEAR - 1, THIS_YEAR]) {
            assert.equal(byId('alLbNextYear').getAttribute('aria-disabled'), 'false', 'premise: › looks usable');
            fire('alLbNextYear', 'click');
            await answer();
            assert.equal(byId('alLbYear').textContent, String(year));
        }
    });

    test('a year in a grade the app keeps no leave figures for says so', async () => {
        shown = { name: 'M. Sample', role: 'Management', rosterType: 'fixed', currentWeek: 1 };
        session = { name: 'M. Sample' };
        openLeavePanel();
        await answer();
        assert.equal(byId('alLbError').hidden, false, 'four dashes and no words');
        // The grades are named in full, with their short forms: this panel may be where a reader first meets them.
        assert.equal(byId('alLbError').textContent, `No allowance on record for ${THIS_YEAR}: the app keeps leave figures only for `
            + 'Customer Experience Ambassadors (CEA), Customer Experience Supervisors (CES) and Dispatchers.');
    });
});

describe('the figures are alPosition\'s — the Admin banner\'s own answer', () => {
    test('taken, booked and the entitlement match it for a year of leave either side of today', async () => {
        // Every weekday of the year as annual leave, so whichever the pattern works, some are counted
        // on each side of today; the panel must split them exactly as the banner does.
        const rows = [];
        for (let d = new Date(THIS_YEAR, 0, 1); d.getFullYear() === THIS_YEAR; d.setDate(d.getDate() + 1)) {
            if (d.getDay() !== 0) rows.push({ memberName: PERSON.name, date: formatISO(d), type: 'annual_leave', value: 'AL' });
        }
        openLeavePanel();
        await answer(rows);
        const want = alPosition({ overrides: rows, member: PERSON, year: THIS_YEAR, todayStr: formatISO(londonNow()) });
        assert.ok(want.taken + want.booked > 0, 'premise: the fixture counts some leave');
        assert.equal(byId('alLbTaken').textContent, String(want.taken));
        assert.equal(byId('alLbBooked').textContent, String(want.booked));
        assert.equal(byId('alLbEntitlement').textContent, String(want.entitlement));
    });
});

describe('the day panel', () => {
    /** A day cell as the renderer writes one. @param {Record<string, string>} dataset */
    const cell = (dataset) => ({ dataset: { detailDay: 'Monday 16 November 2026', ...dataset } });

    test('a change is ONE sentence of visually hidden text — not an aria-label on a role-less div', () => {
        openDayDetail(cell({ detailShiftValue: 'AL', detailShift: 'Annual Leave', detailBase: 'Early shift 06:00-14:00',
            detailBaseShift: '06:00-14:00', detailNowShift: 'AL', detailBy: 'Changed by A. Person' }));
        assert.equal(byId('dayDetailChangeSaid').textContent,
            'Base roster Early shift 06:00-14:00, changed to Annual Leave. Changed by A. Person');
        assert.equal(byId('dayDetailChange').getAttribute('aria-label'), null,
            'a label on a plain <div> names nothing, and a screen reader may skip it');
        const [from] = byId('dayDetailChangePair').children;
        assert.equal(from.getAttribute('aria-label'), null, 'a badge inside the hidden pair is labelled for nobody');
        // An unchanged day says nothing in that slot.
        openDayDetail(cell({ detailShiftValue: '06:00-14:00', detailShift: 'Early shift 06:00-14:00' }));
        assert.equal(byId('dayDetailChangeSaid').textContent, '');
    });

    test('CHRISTMAS LEAVE IS NOT A CHANGE: what the day would have been, and neither "Changed" nor anybody\'s name', () => {
        openDayDetail(cell({ detailShiftValue: 'AL', detailShift: 'Annual Leave', detailChristmas: 'Christmas Day',
            detailWouldBe: '14:00-22:30', detailWouldBeSaid: 'Late shift 14:00-22:30' }));
        assert.equal(byId('dayDetailChristmas').textContent, 'Due at work on Christmas Day, so this is annual leave. It doesn’t come off the allowance.');
        assert.deepEqual([byId('dayDetailChange').hidden, byId('dayDetailChangeFrom').textContent, byId('dayDetailBy').hidden], [false, 'Would have been', true]);
        assert.equal(byId('dayDetailChangeSaid').textContent, 'Would have been: Late shift 14:00-22:30');
        assert.equal(byId('dayDetailContent').hasAttribute('data-changed'), false, 'the "Changed" tag and the crossing-out are drawn from this');
        // …and a day somebody did change, opened after it, has its own caption and its tag back.
        openDayDetail(cell({ detailShiftValue: 'AL', detailShift: 'Annual Leave', detailBase: 'Early shift 06:00-14:00', detailBaseShift: '06:00-14:00', detailNowShift: 'AL' }));
        assert.equal(byId('dayDetailChangeFrom').textContent, CAPTION_BASE);
        assert.equal(byId('dayDetailContent').hasAttribute('data-changed'), true);
    });

    test('TODAY is said in words under the date, and is not a chip as well', () => {
        const today = { icon: '📍', label: 'Today' }, holiday = { icon: '⭐', label: 'Bank holiday' };
        const drawn = (/** @type {any[]} */ markers) => {
            openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', ...(markers.length ? { detailMarkers: JSON.stringify(markers), detailExtras: markers.map(m => m.label).join(', ') } : {}) }));
            return [byId('dayDetailNow').hidden, byId('dayDetailExtras').hidden, byId('dayDetailExtras').children.length];
        };
        assert.deepEqual(drawn([holiday, today]), [false, false, 1]);
        assert.deepEqual(drawn([today]), [false, true, 0], 'an empty row of chips is not drawn');
        assert.deepEqual(drawn([holiday]), [true, false, 1], 'another day does not say it');
    });

    test('the panel says WHOSE day it is, under the date and in the dialog\'s name — as the leave panel does', () => {
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', detailWho: 'Q. Example' }));
        assert.equal(byId('dayDetailWho').textContent, 'Q. Example');
        assert.equal(byId('dayDetailWho').hidden, false, 'the day panel never says whose day it is');
        assert.equal(byId('dayDetailLightbox').getAttribute('aria-label'), 'Day details, Q. Example',
            'a screen reader is not told whose day the dialog is about');
        // A cell that names nobody (an older renderer's) shows no name, and the dialog its plain name.
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day' }));
        assert.equal(byId('dayDetailWho').hidden, true, 'the last member\'s name outlived their day');
        assert.equal(byId('dayDetailLightbox').getAttribute('aria-label'), 'Day details');
    });

    test('25/26 December: a day a record changed FROM Christmas leave is captioned and said as that leave', () => {
        // The left badge is the Christmas leave there, and the base roster was the very turn on the
        // right: "Changed from base roster 🏖️ AL → 🌙 13:30-21:00" said otherwise.
        assert.equal(CAPTION_BASE, 'Changed from the base roster', 'premise: the markup\'s caption for an ordinary day');
        openDayDetail(cell({ detailShiftValue: '13:30-21:00', detailShift: 'Late shift 13:30-21:00', detailBase: 'Annual Leave',
            detailBaseShift: 'AL', detailNowShift: '13:30-21:00', detailFromChristmas: '1', detailBy: 'Last saved by A. Person' }));
        assert.equal(byId('dayDetailChangeFrom').textContent, 'Changed from Christmas leave');
        assert.equal(byId('dayDetailChangeSaid').textContent,
            'Changed from Christmas leave to Late shift 13:30-21:00. Last saved by A. Person');
        // The next ordinary change puts the markup's own caption back.
        openDayDetail(cell({ detailShiftValue: '07:00-16:00', detailShift: 'Early shift 07:00-16:00', detailBase: 'Spare day',
            detailBaseShift: 'SPARE', detailNowShift: '07:00-16:00' }));
        assert.equal(byId('dayDetailChangeFrom').textContent, CAPTION_BASE);
        assert.equal(byId('dayDetailChangeSaid').textContent, 'Base roster Spare day, changed to Early shift 07:00-16:00');
    });

    test('the spoken sentence says the new value WITH its time, as the renderer hands it over', () => {
        // The change may be nothing but the time, so the sentence reads the renderer's `detailNowSaid`.
        openDayDetail(cell({ detailShiftValue: '06:00-14:00', detailShift: 'Early shift 06:00-14:00',
            detailBase: 'Early shift 07:00-15:00', detailBaseShift: '07:00-15:00', detailNowShift: '06:00-14:00',
            detailNowSaid: 'Early shift 06:00-14:00' }));
        assert.equal(byId('dayDetailChangeSaid').textContent, 'Base roster Early shift 07:00-15:00, changed to Early shift 06:00-14:00');
    });

    test('a pay cut-off says what one is, and which payday it feeds', () => {
        const { paydays, cutoffs } = getPaydaysAndCutoffs(THIS_YEAR);
        const payday = paydays[3], cutoff = formatISO(cutoffs[3]);
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', cutoffIso: cutoff }));
        const rows = byId('dayDetailCutoff');
        assert.equal(rows.hidden, false, 'a cut-off day says nothing about what a cut-off is');
        /** @param {Date} d "Paid Fri 18 December", the comma some engines write taken out */
        const paid = d => `Paid ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' }).replace(',', '')}`;
        assert.equal(byId('dayDetailCutoffPaid').textContent, paid(payday));
        assert.equal(byId('dayDetailCutoffNext').textContent, paid(paydays[4]), 'the shifts after it: the NEXT payday');
        assert.notEqual(payday.getDay() % 6, 0, 'premise: a payday is a weekday');
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day' }));
        assert.equal(rows.hidden, true, 'the rows outlived their day');
    });

    test('a December cut-off names January’s payday, and the day carries no second "Pay cut-off"', () => {
        const chip = (/** @type {string} */ icon, /** @type {string} */ label) => ({ icon, label });
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', cutoffIso: '2026-12-12',
            detailMarkers: JSON.stringify([chip('⭐', 'Bank holiday'), chip('✂️', 'Pay cut-off')]) }));
        assert.equal(byId('dayDetailCutoffPaid').textContent, 'Paid Fri 18 December');
        assert.equal(byId('dayDetailCutoffNext').textContent, 'Paid Fri 15 January');
        assert.deepEqual([...byId('dayDetailExtras').children].map((/** @type {any} */ c) => c.children[1].textContent), ['Bank holiday'],
            'the rows are named, so a chip saying it again is the name twice; every other marker stays');
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', cutoffIso: '2026-12-12',
            detailMarkers: JSON.stringify([chip('✂️', 'Pay cut-off')]) }));
        assert.equal(byId('dayDetailExtras').hidden, true, 'an empty row of chips left its gap');
    });

    test('the glyph wears the day\'s kind now, and the rostered badge its own, with its TIME', () => {
        openDayDetail(cell({ detailShiftValue: '06:00-14:00', detailShift: 'Early shift 06:00-14:00',
            detailBase: 'Late shift 14:00-22:00', detailBaseShift: '14:00-22:00', detailNowShift: '06:00-14:00' }));
        assert.equal(byId('dayDetailShiftGlyph').textContent, '☀️');
        const badges = byId('dayDetailChangePair').children;
        assert.equal(badges.length, 1, 'one badge, what the roster gave: the card above says what the day is now');
        assert.match(badges[0].className, /\bbadge-late\b/);
        assert.equal(badges[0].children[1].textContent, '14:00-22:00', 'the rostered TIME, or a time tweak reads as no change');
    });
});

// EVERY EXIT FROM A PANEL LEAVES NO DEAD STEP IN BACK
// The browser proof is e2e/calendar-day-detail.spec.js ("one Back from …"); this is the wiring, which the browser
// can only show through the history it leaves behind.
describe('a panel\'s ways out', () => {
    /** A day cell as the renderer writes one. @param {Record<string, string>} dataset */
    const cell = (dataset) => ({ dataset: { detailDay: 'Monday 16 November 2026', ...dataset } });
    test('a click inside the leave panel is handed to followLinkOutOf, for the leave panel', () => {
        followed = [];
        const click = fire('alLightboxContent', 'click', { button: 0 });
        assert.equal(followed.length, 1, '"Record leave" and "Leave dates" stack Admin on the panel\'s own history entry');
        assert.equal(followed[0].e, click);
        assert.equal(followed[0].lb.overlay?.id, 'alLightbox', 'handed for the wrong lightbox, whose entry is not the top one');
    });

    test('a click inside the day panel is handed to followLinkOutOf, for the day panel', () => {
        followed = [];
        fire('dayDetailContent', 'click', { button: 0 });
        assert.equal(followed.length, 1, '"Leave dates" stacks Admin on the day panel\'s own history entry');
        assert.equal(followed[0].lb.overlay?.id, 'dayDetailLightbox');
    });

    test('Pay estimate closes the panel and jumps only once the close\'s Back has landed', () => {
        const { paydays } = getPaydaysAndCutoffs(THIS_YEAR);
        const payday = formatISO(paydays[3]);
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', paydayIso: payday }));
        const pay = byId('dayDetailPayBtn');
        assert.equal(pay.hidden, false, 'premise: the reader\'s own pay day offers the jump');
        closes = []; settleWaiters = []; jumps.length = 0;
        pay.onclick();
        assert.deepEqual(closes, ['dayDetailLightbox'], 'the panel closes first');
        assert.equal(jumps.length, 0, 'the jump raced the close\'s history.back() — it must wait for the echo');
        assert.equal(settleWaiters.length, 1);
        settleWaiters.shift()?.();
        assert.deepEqual(jumps, [{ to: payday, closedBefore: ['dayDetailLightbox'], waitersLeft: 0 }]);
    });

    // WHICH PAYSLIP (test audit, 22 Dec 2026): a cut-off's button goes to the payday it feeds. With the cut-off's own
    // date handed on instead — no payslip at all — every Node and browser test stayed green.
    test('Pay estimate on a CUT-OFF day opens the payday that cut-off feeds, never the cut-off\'s own date', () => {
        const { paydays, cutoffs } = getPaydaysAndCutoffs(THIS_YEAR);
        const payday = formatISO(paydays[3]), cutoff = formatISO(cutoffs[3]);
        assert.notEqual(cutoff, payday, 'premise: a cut-off is not its own payday');
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', cutoffIso: cutoff }));
        const pay = byId('dayDetailPayBtn');
        assert.equal(pay.hidden, false, 'premise: the reader\'s own cut-off day offers the jump');
        closes = []; settleWaiters = []; jumps.length = 0;
        pay.onclick();
        settleWaiters.shift()?.();
        assert.deepEqual(jumps.map(j => j.to), [payday]);
    });
});

// ON A PHONE BOTH PANELS ARE SHEETS, AND EACH HANDLE CLOSES ITS OWN (owner decision)
// The drag is sheet-drag.test.mjs's and the browser's is e2e/calendar-leave-panel.spec.js's; this is the
// wiring: each panel's handle reaches the real `wireSheetDrag` with ITS panel and ITS lightbox's close, so a drag
// leaves Back, focus and the scroll lock as that panel's ✕ does. A handle wired to the other panel's close would
// close the wrong dialog and leave this one's history entry behind.
describe('each sheet\'s handle closes its own panel, through its own lightbox', () => {
    /** Lay a panel out as a phone sheet for the drag: a height (the DOM here lays nothing out), and the stylesheet's `--lb-sheet: 1`. */
    const asSheet = (/** @type {string} */ id) => Object.defineProperty(byId(id), 'offsetHeight', { value: 400, configurable: true });
    const pointer = (/** @type {number} */ y, /** @type {number} */ t) => ({ isPrimary: true, pointerId: 7, pointerType: 'touch', button: 0, clientY: y, timeStamp: t });
    for (const [grab, panel, overlay] of [['alLightboxGrab', 'alLightboxContent', 'alLightbox'], ['dayDetailGrab', 'dayDetailContent', 'dayDetailLightbox']]) {
        test(`${overlay}: a tap on the handle, and a drag down it, each close ${overlay} once`, () => {
            const was = globalThis.getComputedStyle;
            globalThis.getComputedStyle = /** @type {any} */ (() => ({ getPropertyValue: (/** @type {string} */ k) => (k === '--lb-sheet' ? '1' : '') }));
            try {
                asSheet(panel);
                closes = [];
                fire(grab, 'click', { detail: 1 });
                assert.deepEqual(closes, [overlay], 'a tap on the handle');
                closes = [];
                fire(grab, 'pointerdown', pointer(100, 0));
                fire(grab, 'pointermove', pointer(300, 400));
                fire(grab, 'pointerup', pointer(300, 800));
                assert.deepEqual(closes, [overlay], 'a drag past a quarter of the sheet');
                fire(grab, 'click', { detail: 1 });   // the click that ends a drag is not a second close
                assert.deepEqual(closes, [overlay], 'the click that ended the drag closed it a second time');
            } finally { globalThis.getComputedStyle = was; }
        });
    }
});

// ON A COLLEAGUE'S CALENDAR, NOTHING ADDRESSED TO THE READER (mutation sweep, 25 Nov 2026)
// "View recorded leave", "Leave dates" and "Pay estimate" each open the SIGNED-IN member's own page, so
// both panels offer them only while the calendar on screen is the reader's (`personalActionsAllowed`).
// The rule is calendar-access-core.test.mjs's; what nothing ran was the panels handing it the member ON
// SCREEN — asking with the reader's own name in its place passed every lane (scripts/mutation-manifest.mjs
// → day-panel-own-panel, day-panel-personal-actions survived). Each case shows its premise on the
// reader's own calendar first, so a panel that hides the actions for everybody cannot pass.
describe('on a colleague\'s calendar, the panels offer nothing addressed to the reader', () => {
    const cell = (/** @type {Record<string, string>} */ dataset) => ({ dataset: { detailDay: 'Monday 16 November 2026', ...dataset } });
    // @guards day-panel-own-panel
    test('the leave panel\'s "View recorded leave" is the reader\'s own panel only', () => {
        openLeavePanel();
        assert.equal(byId('alLbViewLink').hidden, false, 'premise: the reader\'s own panel offers it');
        shown = EXAMPLE;   // the reader browses a colleague's calendar
        openLeavePanel();
        assert.equal(byId('alLbViewLink').hidden, true, 'a colleague\'s balance linked to the reader\'s own leave list');
    });

    // @guards day-panel-personal-actions
    test('the day panel\'s "Leave dates" and "Pay estimate" are the reader\'s own day only', () => {
        const { paydays } = getPaydaysAndCutoffs(THIS_YEAR);
        const day = cell({ detailShiftValue: 'AL', detailShift: 'Annual Leave', paydayIso: formatISO(paydays[3]) });
        openDayDetail(day);
        assert.deepEqual([byId('dayDetailLeaveBtn').hidden, byId('dayDetailPayBtn').hidden], [false, false],
            'premise: the reader\'s own leave on a payday offers both');
        shown = EXAMPLE;
        openDayDetail(day);
        assert.equal(byId('dayDetailLeaveBtn').hidden, true, 'a colleague\'s leave day opened the reader\'s own leave list');
        assert.equal(byId('dayDetailPayBtn').hidden, true, 'a colleague\'s payday opened the reader\'s own calculator');
    });

    // "Absence dates" (owner decision): the leave button's twin, and the gate matters MORE here — another
    // member's absence is nobody else's business, and the link would open the reader's own list under it.
    test('the day panel\'s "Absence dates" is the reader\'s own absent day only, for that day\'s year', () => {
        const day = cell({ detailShiftValue: 'SICK', detailShift: 'Absent', detailYear: '2027' });
        openDayDetail(day);
        const btn = byId('dayDetailAbsenceBtn');
        assert.equal(btn.hidden, false, 'premise: the reader\'s own absent day offers it');
        assert.equal(btn.href, 'admin.html?absenceYear=2027#sickBookedBox', 'the list, for the year of the day tapped');
        assert.equal(byId('dayDetailLeaveBtn').hidden, true, 'an absent day is not a leave day');
        openDayDetail(cell({ detailShiftValue: 'AL', detailShift: 'Annual Leave' }));
        assert.equal(btn.hidden, true, 'a leave day offered the absence list');
        shown = EXAMPLE;
        openDayDetail(day);
        assert.equal(btn.hidden, true, 'a colleague\'s absent day opened the reader\'s own absence list');
    });

    // "Change this day" (owner, 28 Dec 2026): every kind of day, because each can be changed; never a colleague's, and
    // never before the reader started, where Admin takes no change.
    test('"Change this day" is every day of the reader\'s own, and opens Admin on THAT day', () => {
        const btn = byId('dayDetailEditBtn'), iso = `${THIS_YEAR}-11-16`;
        for (const v of ['RD', 'SPARE', 'AL', 'SICK', 'RDW', '06:20-14:20']) {
            openDayDetail(cell({ detailShiftValue: v, detailShift: v, detailIso: iso }));
            assert.deepEqual([btn.hidden, btn.href], [false, `admin.html?change=${iso}`], v);
        }
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day' }));
        assert.deepEqual([btn.hidden, btn.href], [true, 'admin.html'], 'a day with no date kept the last day\'s address');
        shown = Object.freeze({ ...PERSON, startDate: new Date(THIS_YEAR, 10, 17) });
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', detailIso: iso }));
        assert.equal(btn.hidden, true, 'the day before the reader started');
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', detailIso: `${THIS_YEAR}-11-17` }));
        assert.equal(btn.hidden, false, 'their first day');
        shown = EXAMPLE;
        openDayDetail(cell({ detailShiftValue: 'RD', detailShift: 'Rest day', detailIso: iso }));
        assert.equal(btn.hidden, true, 'a colleague\'s day opened the reader\'s own roster');
    });
});

// WHAT THE READ REACHES, read through the figures
// A year's allowance holds days dated outside it: next January's days a member chose to take from this year,
// and the day in lieu for working last Boxing Day. The panel fetches its own records, so each is in its
// answer only if the READ reaches it. Each case is asked as the member meets it: the
// figures on screen are `alPosition`'s for every row, and a read that stopped short would leave a row out.
describe('the panel reads every day this year\'s allowance holds', async () => {
    const { getBaseShift, isWorkedShift } = await import('../roster-data.js');
    const { isChristmasLeaveDay } = await import('../christmas-leave.js');
    /** The first day from `from` whose pattern shift `member` works, never a Sunday. @param {any} member @param {string} from */
    const workedDayFrom = (member, from) => {
        for (let d = parseISODate(from), i = 0; i < 40; d.setDate(d.getDate() + 1), i++) {
            if (d.getDay() !== 0 && isWorkedShift(getBaseShift(member, d))) return formatISO(d);
        }
        throw new Error(`no worked day from ${from}`);
    };
    const AL = (/** @type {any} */ m, /** @type {string} */ date, /** @type {any} */ extra = {}) =>
        ({ memberName: m.name, date, type: 'annual_leave', value: 'AL', ...extra });

    test('a day in NEXT January taken from this year\'s allowance is counted, and said to be', async () => {
        const jan = workedDayFrom(PERSON, `${THIS_YEAR + 1}-01-05`);
        const rows = [AL(PERSON, jan, { leaveYear: THIS_YEAR })];
        const todayStr = formatISO(londonNow());
        const want = alPosition({ overrides: rows, member: PERSON, year: THIS_YEAR, todayStr });
        const none = alPosition({ overrides: [], member: PERSON, year: THIS_YEAR, todayStr });
        assert.equal(want.taken + want.booked, none.taken + none.booked + 1, 'premise: the day counts towards this year');
        openLeavePanel();
        await answer(rows);
        assert.equal(byId('alLbBooked').textContent, String(want.booked), 'the read stopped before next January');
        assert.equal(byId('alLbCarry').textContent, `Includes 1 day in January ${THIS_YEAR + 1}.`);
    });

    test('a day THIS January taken from last year comes out of last year — and last December\'s leave is last year\'s own', async () => {
        // A worked day in the last days of December, which the read reaches (it starts on 26 December). A week of
        // the line that works one, since one week's pattern can rest all of them (2026's did for week 1).
        const lastDays = (/** @type {any} */ m) => {
            for (let day = 27; day <= 31; day++) {
                const d = new Date(THIS_YEAR - 1, 11, day);
                if (d.getDay() !== 0 && isWorkedShift(getBaseShift(m, d))) return formatISO(d);
            }
            return null;
        };
        const who = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => ({ ...PERSON, currentWeek: i + 1 })).find(lastDays);
        assert.ok(who, 'premise: some week of the main line works in the last days of December');
        shown = who;
        const jan = workedDayFrom(who, `${THIS_YEAR}-01-05`);
        const dec = /** @type {string} */ (lastDays(who));
        openLeavePanel();
        await answer([AL(who, jan, { leaveYear: THIS_YEAR - 1 }), AL(who, dec)]);
        assert.equal(byId('alLbCarry').textContent, `1 day in January comes out of ${THIS_YEAR - 1}’s allowance.`,
            'the December day was carried out of this year too');
    });

    // Review, 30 Nov 2026: a Dispatcher's allowance is 22 plus the days in lieu the clerks credit (`lieuDays`,
    // v27.55), and nothing drew it through the panel — the figure and its footnote were pinned only in units.
    test('a Dispatcher the clerks credit days in lieu to: the figure and the line that explains it', async () => {
        const who = { name: 'D. Spatcher', role: 'Dispatcher', rosterType: 'dispatcher', currentWeek: 1, lieuDays: { [THIS_YEAR]: 2 } };
        shown = who;
        openLeavePanel();
        await answer([]);
        assert.equal(byId('alLbEntitlement').textContent, '24');
        const line = byId('alLbBreakdown');
        assert.equal(line.hidden, false, 'the line that explains the 24 is shown');
        assert.equal(line.textContent, 'Allowance 24: 22 + 2 days in lieu for bank holidays worked');
    });

    // The allowance stored from the clerks' sheet (owner decision): read with the member's records, it replaces
    // the code's figure on the panel, its line says where it came from, and the balance saved for the next open
    // carries it.
    test('an allowance stored from the clerks’ sheet: the figure, its line, and the saved balance', async () => {
        allowanceRows.push({ memberName: PERSON.name, year: THIS_YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        try {
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '30');
            assert.equal(byId('alLbBreakdown').textContent, 'Allowance 30: from the clerks’ leave sheet');
            assert.equal(readLeaveBalance(PERSON.name, THIS_YEAR)?.entitlement, 30, 'the saved balance carries it');
        } finally {
            allowanceRows.length = 0;
            clearAllowanceFigures();   // held for the page, so taken away for the tests after this one
        }
    });

    // Review, 30 Nov 2026: a FAILED read of the stored figures drew the code's figure as a confirmed balance — the line
    // under the figures cleared — and saved it over the copy that held the clerks' figure. A slow read corrected itself
    // when it landed; a failed one never did.
    test('the clerks’ figures could not be read: the code’s figure is said to be unchecked, and the saved copy is not overwritten', async () => {
        saveLeaveBalance(PERSON.name, THIS_YEAR, { taken: 0, booked: 0, entitlement: 30, breakdown: 'From the clerks’ leave sheet', sheetFigure: 30 });
        allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
        try {
            openLeavePanel();
            await answer([]);
            // Review, 1 Dec 2026: the code's 32 was drawn over the clerks' 30 the saved copy held. The saved copy was saved
            // only from a confirmed balance, so its allowance is the clerks' as last checked, and is said to be.
            assert.equal(byId('alLbEntitlement').textContent, '30', 'the code’s figure was drawn over the clerks’ last checked');
            // Panels audit B3: the saved copy's own footnote, "From the clerks’ leave sheet", claimed the
            // sheet's figure NOW, under a line saying it could not be checked. As last checked, as the stale path says.
            assert.equal(byId('alLbBreakdown').textContent, 'Allowance 30: from the clerks’ leave sheet when last checked',
                'the footnote claimed the sheet’s figure now');
            const note = byId('alLbError');
            assert.equal(note.hidden, false, 'a figure not checked now was labelled as checked');
            assert.equal(note.textContent, 'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 30 days');
            assert.deepEqual([note.dataset.tone, byId('alLbRetry').hidden], ['check', true], 'a failed check is orange, with figures to read');
            assert.equal(readLeaveBalance(PERSON.name, THIS_YEAR)?.entitlement, 30, 'the code’s figure was saved over the clerks’');
        } finally { allowanceFails = null; }
        // With no saved copy, there is no figure of theirs to keep: the code's is drawn, said to be unchecked.
        clearSnapshot();
        allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
        try {
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '32', 'offline-first: the code’s figure');
            assert.equal(byId('alLbError').textContent, 'Couldn’t check the allowance on the clerks’ leave sheet');
        } finally { allowanceFails = null; }
        // A later read that lands clears it: confirmed, and saved.
        allowanceRows.push({ memberName: PERSON.name, year: THIS_YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        try {
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '30');
            assert.equal(byId('alLbError').hidden, true, 'a read that landed is a confirmed balance again');
            assert.equal(readLeaveBalance(PERSON.name, THIS_YEAR)?.entitlement, 30);
        } finally {
            allowanceRows.length = 0;
            clearAllowanceFigures();
        }
    });

    // One account of what is known (al-allowance-state.js), not one per open: an earlier open's read still out is
    // the panel's to hear. Each open used to listen to its OWN read only, so reopening while one was slow, with
    // the new read failing at once, left "Checking…" up for good once the first landed.
    test('reopened while an earlier read is still out: that read landing confirms the panel the reopen drew', async () => {
        allowanceRows.push({ memberName: PERSON.name, year: THIS_YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        /** @type {any} */ let release = null;
        allowanceHeldReads.push({ promise: new Promise((resolve) => { release = resolve; }), resolve: () => {}, reject: () => {} });
        byId('alLightbox').classList.add('open');   // as the real lightbox marks itself while it is up
        try {
            openLeavePanel();                 // the first open's allowances read is held out
            allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
            openLeavePanel();                 // the reopen's fails at once
            allowanceFails = null;
            await answer([]);                 // the first open's records: superseded, drawn by nobody
            await answer([]);                 // the reopen's records
            const note = byId('alLbError');
            assert.equal(note.textContent, 'Checking the allowance on the clerks’ leave sheet…',
                'premise: a read is still out, so the figure is being checked, not given up on');
            release(allowanceSnap());         // the first open's read lands
            await settle();
            // Panels audit B4: the redraw is from the records already drawn — no second read (it used to read them again).
            assert.equal(reads.length, 0, 'the late answer read the records a second time');
            assert.equal(byId('alLbEntitlement').textContent, '30');
            assert.equal(note.hidden, true, 'confirmed — the line no longer says it is still checking');
        } finally {
            byId('alLightbox').classList.remove('open');
            allowanceHeldReads.length = 0;
            allowanceRows.length = 0;
            clearAllowanceFigures();
        }
    });

    test('a figure an earlier open read, with a refresh still out: "checking again", never as if nothing were held', async () => {
        allowanceRows.push({ memberName: PERSON.name, year: THIS_YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        /** @type {any} */ let release = null;
        try {
            openLeavePanel();
            await answer([]);                 // read and confirmed: the 30 is held for the visit
            allowanceHeldReads.push({ promise: new Promise((resolve) => { release = resolve; }), resolve: () => {}, reject: () => {} });
            openLeavePanel();                 // a refresh held out…
            allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
            openLeavePanel();                 // …and the reopen's failing at once
            allowanceFails = null;
            await answer([]);
            await answer([]);
            assert.equal(byId('alLbError').textContent, 'Checking the allowance on the clerks’ leave sheet again…');
            assert.equal(byId('alLbEntitlement').textContent, '30', 'the figure held meanwhile is the last known');
        } finally {
            release?.(allowanceSnap());
            await settle();
            allowanceHeldReads.length = 0;
            allowanceRows.length = 0;
            clearAllowanceFigures();
        }
    });

    // External review of v27.70 (Admin's latch): the panel asks per open, so a refresh that fails after an earlier
    // open read the clerks' 30 keeps the 30 — held for the visit — but never as the sheet's figure NOW.
    test('a figure read on an earlier open, then a failed read: kept, said to be as last checked, and not saved', async () => {
        allowanceRows.push({ memberName: PERSON.name, year: THIS_YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        try {
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbBreakdown').textContent, 'Allowance 30: from the clerks’ leave sheet', 'premise: read and confirmed');
            allowanceRows[0].allowance = 26;   // the clerks lower it…
            allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });   // …and the next read fails
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '30', 'the last known figure is kept, offline-first');
            assert.equal(byId('alLbBreakdown').textContent, 'Allowance 30: from the clerks’ leave sheet when last checked',
                'never the plain words, which claim the sheet’s figure now');
            const note = byId('alLbError');
            assert.equal(note.hidden, false);
            assert.equal(note.textContent, 'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 30 days',
                'the line names the figure as last checked, as Admin’s banner does (al-allowance-state.js)');
            // A saved copy OLDER than what this visit read: the visit's figure is the later check.
            saveLeaveBalance(PERSON.name, THIS_YEAR, { taken: 0, booked: 0, entitlement: 28, breakdown: 'From the clerks’ leave sheet', sheetFigure: 28 });
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '30', 'this visit’s read, never an older saved copy');
        } finally {
            allowanceFails = null;
            allowanceRows.length = 0;
            clearAllowanceFigures();
        }
    });

    test('the day in lieu for working last Boxing Day is in this year\'s allowance', async () => {
        // The first year a Boxing Day earns one (from 2026) whose allowance the calendar can show, and an
        // invented member whose pattern had them at work that day.
        // From this year on, the first whose previous Boxing Day a week of the line works: one that falls on a Sunday
        // (2027's) is worked by nobody, so its year is passed over.
        const line = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => ({ name: 'A. Person', role: 'CEA', rosterType: 'main', currentWeek: i + 1 }));
        let year = Math.max(THIS_YEAR, 2027);
        while (year < CONFIG.MAX_YEAR && !line.some(m => isChristmasLeaveDay(m, new Date(year - 1, 11, 26)))) year++;
        assert.ok(year < CONFIG.MAX_YEAR, 'premise: a year the panel can show');
        const boxingDay = new Date(year - 1, 11, 26);
        const worker = line.find(m => isChristmasLeaveDay(m, boxingDay));
        assert.ok(worker, 'premise: some week of the main line works Boxing Day');
        shown = worker;
        displayYear = year;
        const rows = [{ memberName: worker.name, date: formatISO(boxingDay), type: 'shift', value: '06:00-14:00' }];
        const todayStr = formatISO(londonNow());
        const want = alPosition({ overrides: rows, member: worker, year, todayStr });
        const none = alPosition({ overrides: [], member: worker, year, todayStr });
        assert.equal(want.entitlement, /** @type {number} */ (none.entitlement) + 1, 'premise: working it earns this year a day');
        openLeavePanel();
        await answer(rows);
        assert.equal(byId('alLbEntitlement').textContent, String(want.entitlement), 'the read began after last Boxing Day');
    });
});

test('premise: the year bounds the panel steps within are the calendar\'s own', () => {
    assert.ok(CONFIG.MIN_YEAR < THIS_YEAR && THIS_YEAR < CONFIG.MAX_YEAR, 'this suite assumes today is inside the navigable years');
});

after(drainReads);

// THE PANELS AUDIT
// The auditor's repros (cal-audit/panels.md B1, B2, B4), adopted, and a test for each guard the audit found nothing
// pinned (G1–G8) and for the owner's calls taken (O2, O3).

describe('panels audit B1–B3: the clerks’ figure never holds the Boxing Day day in lieu', async () => {
    const { isChristmasLeaveDay } = await import('../christmas-leave.js');
    const { boxingDayLieuIn, entitlementNote } = await import('../al-entitlement.js');
    const YEAR = 2027;   // Boxing Day 2026 is a Saturday: some week of the main line is due at work
    /** An invented main-line CEA whose pattern had them at work on Boxing Day 2026. */
    const worker = Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => ({ name: 'A. Person', role: 'CEA', rosterType: 'main', currentWeek: i + 1 }))
        .find(m => isChristmasLeaveDay(m, new Date(YEAR - 1, 11, 26)));
    const boxingRow = (/** @type {any} */ m) => ({ memberName: m.name, date: `${YEAR - 1}-12-26`, type: 'shift', value: '06:00-14:00' });
    const LIEU_WORDS = 'includes 1 day in lieu for working Boxing Day 2026';

    // THE DATE IS PINNED INSIDE 2027 (test audit, 22 Dec 2026). The year is fixed by the Boxing Day it needs, and this
    // device keeps a leave balance only for the year before, this year and the next (calendar-snapshot.js): with the
    // real clock the 2027 copy stopped being kept on 1 January 2029, and B1 and B2 failed from that day.
    beforeEach(() => { mock.timers.enable({ apis: ['Date'], now: new Date(YEAR, 1, 1, 12, 0) }); });
    afterEach(() => { mock.timers.reset(); });

    test('premise: the worker earns 2027 one day in lieu, and the year is one the panel opens', () => {
        assert.ok(worker, 'premise: some week of the main line works Boxing Day 2026');
        assert.equal(boxingDayLieuIn(worker, YEAR, [boxingRow(worker)]), 1);
        assert.ok(YEAR <= CONFIG.MAX_YEAR);
    });

    test('B1 — stale: "allowance when last checked" names the clerks’ 30, as Admin does, not 31 with the day in lieu', async () => {
        const w = /** @type {any} */ (worker);
        shown = w; displayYear = YEAR;
        allowanceRows.push({ memberName: w.name, year: YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        try {
            openLeavePanel();
            await answer([boxingRow(w)]);
            assert.equal(byId('alLbEntitlement').textContent, '31', 'premise: 30 from the clerks + 1');
            // The confirmed copy keeps the clerks' figure apart, so a later open can stand it in without the day in lieu.
            assert.deepEqual([readLeaveBalance(w.name, YEAR)?.entitlement, readLeaveBalance(w.name, YEAR)?.sheetFigure], [31, 30],
                'the saved copy does not keep the clerks’ figure apart from the day in lieu');
            allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
            openLeavePanel();
            await answer([boxingRow(w)]);
            assert.equal(byId('alLbError').textContent, 'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 30 days',
                'the line named the allowance with the day in lieu, which the clerks’ sheet never holds');
            assert.equal(byId('alLbEntitlement').textContent, '31', 'the day in lieu is still in the allowance drawn');
            assert.equal(byId('alLbBreakdown').textContent, `Allowance 31: from the clerks’ leave sheet when last checked; ${LIEU_WORDS}`);
        } finally { allowanceFails = null; allowanceRows.length = 0; clearAllowanceFigures(); }
    });

    test('B2 — a saved clerks’ figure stands in WITHOUT the day in lieu: a day earned since the save is added, from this read', async () => {
        const w = /** @type {any} */ (worker);
        shown = w; displayYear = YEAR;
        // Saved before Boxing Day was worked: the clerks' 30, confirmed.
        saveLeaveBalance(w.name, YEAR, { taken: 0, booked: 0, entitlement: 30, breakdown: 'From the clerks’ leave sheet', sheetFigure: 30 });
        allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
        try {
            openLeavePanel();
            await answer([boxingRow(w)]);   // Boxing Day now recorded as worked
            assert.equal(byId('alLbEntitlement').textContent, '31', 'the day in lieu earned since the save was dropped');
            assert.equal(byId('alLbRemaining').textContent, '31', 'Remaining was counted from the saved copy’s whole allowance');
            // B3: as last checked, and the day in lieu in the words the confirmed and stale paths use (`entitlementNote`).
            assert.equal(byId('alLbBreakdown').textContent, `Allowance 31: from the clerks’ leave sheet when last checked; ${LIEU_WORDS}`);
            assert.ok(entitlementNote({ member: w, year: YEAR, overrides: [boxingRow(w)], sheetLastChecked: true })?.endsWith(LIEU_WORDS.slice(1)),
                'the panel’s words for the day in lieu are no longer `entitlementNote`’s');
            assert.equal(byId('alLbError').textContent, 'Couldn’t check the clerks’ leave sheet again — allowance when last checked: 30 days');
            // …and the reverse: a worked Boxing Day corrected away since is out of it.
            openLeavePanel();
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '30', 'a day in lieu corrected away was kept');
            assert.equal(byId('alLbBreakdown').textContent, 'Allowance 30: from the clerks’ leave sheet when last checked');
        } finally { allowanceFails = null; clearAllowanceFigures(); }
    });

    test('a copy saved before the clerks’ figure was kept apart never stands in: its whole allowance folds in an old day in lieu', async () => {
        const w = /** @type {any} */ (worker);
        shown = w; displayYear = YEAR;
        saveLeaveBalance(w.name, YEAR, { taken: 0, booked: 0, entitlement: 30, breakdown: 'From the clerks’ leave sheet' });
        allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
        try {
            openLeavePanel();
            await answer([boxingRow(w)]);
            assert.equal(byId('alLbEntitlement').textContent, '33', 'the code’s 32 and this read’s day in lieu');
            assert.equal(byId('alLbError').textContent, 'Couldn’t check the allowance on the clerks’ leave sheet');
        } finally { allowanceFails = null; clearAllowanceFigures(); }
    });
});

describe('panels audit B4: a late answer about the clerks’ figures redraws from the records already drawn', () => {
    test('the exact reported sequence: records land with a new booking, the allowance read lands late — the panel stays on them, reads nothing again', async (t) => {
        const { getBaseShift, isWorkedShift } = await import('../roster-data.js');
        // A worked day from tomorrow on, booked as leave since the saved copy was made; the panel opens on its year.
        let day = null;
        for (let d = new Date(), i = 0; i < 40 && !day; i++) {
            d.setDate(d.getDate() + 1);
            if (d.getDay() !== 0 && isWorkedShift(getBaseShift(PERSON, d))) day = new Date(d);
        }
        assert.ok(day, 'premise: a worked day ahead');
        displayYear = day.getFullYear();
        const rows = [{ memberName: PERSON.name, date: formatISO(day), type: 'annual_leave', value: 'AL' }];
        const want = alPosition({ overrides: rows, member: PERSON, year: displayYear, todayStr: formatISO(londonNow()) });
        assert.equal(want.booked, 1, 'premise: the day is booked leave in the year the panel opens on');
        saveLeaveBalance(PERSON.name, displayYear, { taken: 0, booked: 0, entitlement: 32, breakdown: null, sheetFigure: 32 });
        /** @type {any} */ let release = null;
        allowanceHeldReads.push({ promise: new Promise((resolve) => { release = resolve; }), resolve: () => {}, reject: () => {} });
        byId('alLightbox').classList.add('open');
        // The allowance read's 3 s "slow" bound on a mock clock (it was 3.2 s of real sleep, most of this file's time),
        // handed back to the real one once it has passed: the helpers below wait on real zero-delay timers.
        t.mock.timers.enable({ apis: ['setTimeout'] });
        try {
            openLeavePanel();
            // Records land with the new booking; the allowance read is still out (slow, 3s): held as 'checking'.
            const p = answer(rows);
            t.mock.timers.tick(3200);
            t.mock.timers.reset();
            await p; await settle(); await settle();
            assert.equal(byId('alLbBooked').textContent, '1', 'premise: this read’s booking is drawn');
            assert.equal(byId('alLbError').textContent, 'Checking the allowance on the clerks’ leave sheet…', 'premise: still checking');
            assert.equal(byId('alLbError').dataset.tone, 'plain', 'nothing has failed yet');
            release(allowanceSnap());   // the allowance read lands late
            await settle();
            assert.equal(byId('alLbBooked').textContent, '1', 'the panel went back to the saved copy’s figures');
            assert.equal(reads.length, 0, 'the records were read a second time');
            assert.equal(byId('alLbError').hidden, true, 'confirmed — no line under the figures');
            assert.equal(readLeaveBalance(PERSON.name, displayYear)?.booked, 1, 'the confirmed balance was not saved');
        } finally {
            byId('alLightbox').classList.remove('open');
            allowanceHeldReads.length = 0;
            clearAllowanceFigures();
        }
    });
});

describe('panels audit: an answer that is no longer wanted draws nothing (G1–G3)', () => {
    test('G1 — a load still waiting on its allowances when a newer one starts: its answer is dropped', async () => {
        /** @type {any} */ let release = null;
        allowanceHeldReads.push({ promise: new Promise((resolve) => { release = resolve; }), resolve: () => {}, reject: () => {} });
        try {
            openLeavePanel();                       // A. Person's load: the allowances held out
            await answer([]);                       // its records land; it now waits on the allowances
            shown = EXAMPLE;
            openLeavePanel();                       // Q. Example's load starts: '…' while its records are out
            assert.equal(byId('alLbEntitlement').textContent, '…', 'premise');
            release(allowanceSnap());
            await settle();
            assert.equal(byId('alLbEntitlement').textContent, '…', 'the superseded load drew A. Person’s figures over Q. Example’s panel');
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '32', 'premise: the newer load still draws');
        } finally { allowanceHeldReads.length = 0; clearAllowanceFigures(); }
    });

    test('G2 — a superseded read that FAILS paints no dashes and no error over the newer figures', async () => {
        openLeavePanel();                           // A. Person, no saved copy
        shown = EXAMPLE;
        openLeavePanel();
        const [first, second] = reads.splice(0);
        second.resolve({ metadata: { fromCache: false }, forEach() {} });
        await settle();
        assert.equal(byId('alLbEntitlement').textContent, '32', 'premise: the newer load drew');
        first.reject(new Error('unavailable'));
        await settle();
        assert.equal(byId('alLbEntitlement').textContent, '32', 'the superseded failure painted dashes over the newer figures');
        assert.equal(byId('alLbError').hidden, true, 'the superseded failure said “couldn’t load” under the newer figures');
    });

    test('G3 — a late answer landing once the panel has closed redraws nothing', async () => {
        allowanceRows.push({ memberName: PERSON.name, year: THIS_YEAR, allowance: 30, source: 'leave_sheet', fileDigest: 'sha256:x', setBy: 'C. Admin' });
        /** @type {any} */ let release = null;
        allowanceHeldReads.push({ promise: new Promise((resolve) => { release = resolve; }), resolve: () => {}, reject: () => {} });
        byId('alLightbox').classList.add('open');
        try {
            openLeavePanel();                       // the first open's allowances held out
            allowanceFails = Object.assign(new Error('unavailable'), { code: 'unavailable' });
            openLeavePanel();                       // the reopen's fail at once: 'checking' while the first is out
            allowanceFails = null;
            await answer([]);
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '32', 'premise: the code’s figure, unchecked');
            byId('alLightbox').classList.remove('open');   // the reader closes the panel
            release(allowanceSnap());
            await settle();
            assert.equal(byId('alLbEntitlement').textContent, '32', 'a closed panel was redrawn');
            assert.equal(readLeaveBalance(PERSON.name, THIS_YEAR), null, 'a closed panel saved a balance');
        } finally {
            byId('alLightbox').classList.remove('open');
            allowanceHeldReads.length = 0;
            allowanceRows.length = 0;
            clearAllowanceFigures();
        }
    });
});

describe('panels audit: the panels’ remaining guards (G4–G8)', () => {
    const cell = (/** @type {Record<string, string>} */ dataset) => ({ dataset: { detailDay: 'Monday 16 November 2026', ...dataset } });

    test('G4 — access lost with the panels up: the leave panel and the day panel each close', () => {
        closes = [];
        setCalendarAccess(false);
        assert.ok(closes.includes('alLightbox'), 'the leave panel stayed open over the lock card');
        assert.ok(closes.includes('dayDetailLightbox'), 'the day panel stayed open over the lock card');
    });

    test('G5 — › reaches the calendar’s last year and stops there', async () => {
        displayYear = CONFIG.MAX_YEAR - 1;
        openLeavePanel();
        await answer([]);
        fire('alLbNextYear', 'click');
        await answer([]);
        assert.equal(byId('alLbNextYear').getAttribute('aria-disabled'), 'true');
        fire('alLbNextYear', 'click');
        assert.equal(reads.length, 0, '› loaded a year past the calendar’s last');
        assert.equal(byId('alLbYear').textContent, String(CONFIG.MAX_YEAR));
    });

    test('what a kind means is the cell\'s own sentence, and a day without one leaves no line', () => {
        openDayDetail(cell({ detailShiftValue: 'SPARE', detailShiftWords: 'Spare day', detailKindNote: 'On standby.' }));
        assert.deepEqual([byId('dayDetailKindNote').textContent, byId('dayDetailKindNote').hidden], ['On standby.', false]);
        openDayDetail(cell({ detailShiftValue: 'RD', detailShiftWords: 'Rest day' }));
        assert.equal(byId('dayDetailKindNote').hidden, true);
    });
    test('G6 — "From the … allowance" only for a four-digit year', () => {
        openDayDetail(cell({ detailShiftValue: 'AL', detailShiftWords: 'Annual Leave', detailLeaveYear: '2025' }));
        assert.equal(byId('dayDetailLeaveYear').textContent, 'From the 2025 allowance', 'premise');
        openDayDetail(cell({ detailShiftValue: 'AL', detailShiftWords: 'Annual Leave', detailLeaveYear: 'last year' }));
        assert.equal(byId('dayDetailLeaveYear').hidden, true, 'a value that is not a year was drawn as one');
    });

    test('G8 — the read’s 15-second limit is cleared once the read settles', async () => {
        const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
        /** @type {any[]} */ const limits = [];
        const cleared = new Set();
        globalThis.setTimeout = /** @type {any} */ ((/** @type {any} */ fn, /** @type {number} */ ms, /** @type {any[]} */ ...a) => {
            const id = realSet(fn, ms, ...a);
            if (ms === 15_000) limits.push(id);
            return id;
        });
        globalThis.clearTimeout = /** @type {any} */ ((/** @type {any} */ id) => { cleared.add(id); realClear(id); });
        try {
            openLeavePanel();
            await answer([]);
        } finally { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; }
        assert.equal(limits.length, 1, 'premise: one read, one limit');
        assert.ok(cleared.has(limits[0]), 'the limit ran on for 15 seconds after the read settled');
    });

    test('D6 — the headline is the renderer’s words alone, and "As rostered" its flag alone', () => {
        openDayDetail(cell({ detailShiftValue: 'RD', detailShiftWords: 'Rest day', detailAsRostered: '1' }));
        assert.equal(byId('dayDetailShiftWords').textContent, 'Rest day');
        assert.equal(byId('dayDetailAsRostered').hidden, false);
        openDayDetail(cell({ detailShiftValue: 'RD', detailShiftWords: 'Rest day' }));
        assert.equal(byId('dayDetailAsRostered').hidden, true);
    });
});

// O3 (owner decision): the leave panel's read asks the one access state, as every other override read does
// (CALENDAR_DATA.md 3). And the ORDER it could break (calendar.md): opened before the grant, then granted with it up.
describe('panels audit O3: no access, no read — and a grant landing with the panel up loads it', () => {
    test('opened while access is shut: dashes, no read, no saved copy; granted while it is up: read and drawn', async () => {
        saveLeaveBalance(PERSON.name, THIS_YEAR, { taken: 4, booked: 5, entitlement: 30, breakdown: null, sheetFigure: 30 });
        setCalendarAccess(false);
        byId('alLightbox').classList.add('open');
        try {
            openLeavePanel();
            assert.equal(reads.length, 0, 'the panel read leave with Calendar access shut');
            assert.equal(byId('alLbEntitlement').textContent, '—', 'a figure was drawn with access shut');
            setCalendarAccess(true);
            assert.equal(reads.length, 1, 'the grant left the open panel on its dashes');
            await answer([]);
            assert.equal(byId('alLbEntitlement').textContent, '32');
            // A grant over a Calendar already open (every `true` is a grant) does not read again.
            setCalendarAccess(true);
            assert.equal(reads.length, 0, 'a grant that changed nothing read again');
        } finally { byId('alLightbox').classList.remove('open'); }
    });
});

// O2 (owner, 16 Dec 2026: kept): in Team View the panel opens on the month grid's year, not the week's.
test('panels audit O2: in Team View the leave panel opens on the month grid’s year', async () => {
    teamViewOn = true;
    displayYear = THIS_YEAR + 1;
    openLeavePanel();
    assert.equal(byId('alLbYear').textContent, String(THIS_YEAR + 1));
    await answer([]);
});
