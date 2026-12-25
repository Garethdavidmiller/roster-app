// @ts-check
// @lane hygiene
/**
 * admin-al-banner.test.mjs — the Annual Leave card's banner says what `alPosition` says, for the member and
 * year on screen, or says nothing at all.
 * Run: node scripts/run-tests.mjs test/admin-al-banner.test.mjs   (part of `npm run test:hygiene`)
 *
 * The rules under the banner are tested where they live (al-entitlement.test.mjs, admin-al-year.test.mjs,
 * admin-override-store.test.mjs → `allowanceSheetLine`). This is the WIRING: that the banner draws the
 * figures those rules give for the member and year it was handed, hides the chip with the banner, and puts
 * the clerks'-sheet line where the reader sees it. The page is a stand-in: elements by id, nothing else.
 * e2e/admin-leave-booking.spec.js drives the real one.
 *
 * Every person here is INVENTED.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createAlBanner } from '../admin-al-banner.js';
import { alPosition, consumesEntitlement, balanceFace } from '../al-entitlement.js';
import { setAllowanceFigures, clearAllowanceFigures } from '../al-allowance-figures.js';
import { CONFIG, getBaseShift } from '../roster-data.js';
import { formatISO } from '../date-format.js';
import { isChristmasLeaveDay } from '../christmas-leave.js';

const NAME = 'A. Invented';
const MEMBER = { name: NAME, role: 'CEA', rosterType: 'main', currentWeek: 1 };
const SHIFT_DATE = '2026-06-10';   // the Change a Shift week: the year the figures describe, with no range picked

/** The banner's elements, by id, each recording what it is given. */
function fakePage() {
    const ids = ['alBanner', 'alBannerRemaining', 'alBannerTaken', 'alBannerBooked', 'alBannerEntitlement', 'alBannerWarn',
        'alHeaderBalance', 'alBannerLblRemaining', 'alBannerLblEntitlement', 'alBannerBreakdown', 'alBannerUnchecked',
        'alHeaderRemaining', 'alHeaderWord', 'alHeaderYear'];
    /** @type {Map<string, any>} */ const els = new Map();
    for (const id of ids) {
        /** @type {Set<string>} */ const classes = new Set();
        els.set(id, { id, hidden: true, textContent: '', className: '', dataset: /** @type {Record<string, string>} */ ({}),
            classList: { toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { if (on) classes.add(c); else classes.delete(c); },
                has: (/** @type {string} */ c) => classes.has(c) } });
    }
    return { els, doc: /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => els.get(id) ?? null }) };
}

/**
 * A banner over the stand-in page.
 * @param {{ name?: string|null, read?: boolean, known?: boolean, state?: 'loaded'|'checking'|'stale'|'unchecked', held?: boolean, line?: string|null, member?: object,
 *           overrides?: any[], shiftDate?: string, pickedFrom?: string, pickerYear?: number|null }} [o]
 */
function bannerFor({ name = NAME, read = true, known = true, state = 'loaded', held = false, line = null, member = MEMBER, overrides = [],
    shiftDate = SHIFT_DATE, pickedFrom = '', pickerYear = null } = {}) {
    const page = fakePage();
    page.els.set('alFrom', { value: pickedFrom });
    const calls = { refresh: 0, /** @type {any[]} */ sheetLine: [] };
    const banner = createAlBanner({
        doc: page.doc,
        getMemberName: () => name,
        memberFor: (n) => (known && n === NAME ? member : undefined),
        getShiftDate: () => shiftDate,
        getPickerViewYear: () => pickerYear,
        hasAuthority: (n) => read && n === NAME,
        getOverrides: () => overrides,
        leaveYearPanel: { refresh: () => { calls.refresh++; } },
        allowance: { state: () => state, held: () => held, sheetLine: (k) => { calls.sheetLine.push(k); return line; } },
    });
    return { ...page, calls, update: banner.update };
}

/** The first `n` costing days of `year` as leave (no Spare day: its week's cap is its own test). @param {number} n */
const leaveDays = (n, year = 2026) => {
    const out = [];
    for (const d = new Date(year, 1, 2, 12); out.length < n; d.setDate(d.getDate() + 1)) {
        if (consumesEntitlement(MEMBER, formatISO(d), new Map()) && getBaseShift(MEMBER, d) !== 'SPARE') out.push({ id: `l${out.length}`, memberName: NAME, date: formatISO(d), type: 'annual_leave', value: 'AL' });
    }
    return out;
};

describe('nothing truthful to say: the banner and its chip are both hidden', () => {
    test('a member whose records were never read shows no figures — unread is not "no leave"', () => {
        const b = bannerFor({ read: false });
        b.els.get('alBanner').hidden = false;
        b.els.get('alHeaderBalance').hidden = false;   // the previous member's figures, still up
        b.update();
        assert.equal(b.els.get('alBanner').hidden, true);
        assert.equal(b.els.get('alHeaderBalance').hidden, true, 'the chip goes with the banner, or it names the last member');
        assert.equal(b.calls.refresh, 1, 'the leave-year panel follows the banner, before any exit');
    });

    test('a name with no roster row shows nothing, as does no member chosen', () => {
        for (const o of [{ known: false }, { name: '' }]) {
            const b = bannerFor(o);
            b.els.get('alBanner').hidden = false;
            b.update();
            assert.equal(b.els.get('alBanner').hidden, true, JSON.stringify(o));
        }
    });

    test('a member with no allowance on record shows NO figures — never "0 left" or a minus', () => {
        // `getALEntitlement` answers null for a role it has no figure for, and `null - taken - booked` is a NUMBER.
        // The guard is the banner's one check of it: without it the card draws figures worked out from no allowance.
        const member = { ...MEMBER, role: 'Invented grade' };
        const want = alPosition({ overrides: [], member, year: '2026', todayStr: formatISO(new Date()) });
        assert.equal(want.entitlement, null, 'the premise: the rule has no allowance for this member');
        const b = bannerFor({ member });
        b.els.get('alBanner').hidden = false;
        b.els.get('alHeaderBalance').hidden = false;
        b.update();
        assert.equal(b.els.get('alBanner').hidden, true);
        assert.equal(b.els.get('alHeaderBalance').hidden, true);
        assert.equal(b.els.get('alBannerRemaining').textContent, '', 'no figure was drawn');
        assert.equal(b.els.get('alBannerEntitlement').textContent, '');
    });

    test('with no AL card on the page it touches nothing, the leave-year panel included', () => {
        const b = bannerFor({ name: null });
        b.update();
        assert.equal(b.calls.refresh, 0);
        assert.equal(b.els.get('alBannerTaken').textContent, '');
    });
});

describe('a read member: the figures are alPosition\'s, for the year on screen', () => {
    test('taken, booked, remaining and the allowance are drawn as the rule gives them, and the chip names the year', () => {
        const overrides = leaveDays(3);   // so that no two of the four figures are the same number
        const b = bannerFor({ overrides });
        b.update();
        const want = alPosition({ overrides, member: MEMBER, year: '2026', todayStr: formatISO(new Date()) });
        assert.ok(want.entitlement !== null, 'the premise: an invented CEA on the main line has an allowance');
        assert.equal(b.els.get('alBanner').hidden, false);
        assert.equal(b.els.get('alBannerTaken').textContent, String(want.taken));
        assert.equal(b.els.get('alBannerBooked').textContent, String(want.booked));
        assert.equal(b.els.get('alBannerEntitlement').textContent, String(want.entitlement));
        // The figure the reader acts on — the remaining one, on the banner and the chip — was never read back (test audit, 21 Dec 2026).
        const face = balanceFace(/** @type {number} */ (want.remaining));
        assert.deepEqual([b.els.get('alBannerRemaining').textContent, b.els.get('alHeaderRemaining').textContent], [face.figure, face.figure]);
        assert.equal(b.els.get('alBannerLblEntitlement').textContent, '2026 allowance');
        assert.equal(b.els.get('alHeaderYear').textContent, '2026');
        assert.equal(b.els.get('alHeaderBalance').hidden, false);
    });

    // The four tests below came of a read of every fake (24 Dec 2026): the stand-in answered null for the picker's year,
    // held no picked date, and nothing read the caption, the tones, the breakdown or Booked, so each of those could go.
    test('BOOKED is a day still to come: next year\'s leave is booked, none of it taken, and all of it off what remains', () => {
        const next = new Date().getFullYear() + 1;   // from February on, so still to come whatever today is
        const b = bannerFor({ overrides: leaveDays(3, next), shiftDate: `${next}-06-10` });
        b.update();
        const read = (/** @type {string} */ id) => b.els.get(id).textContent;
        assert.deepEqual([read('alBannerTaken'), read('alBannerBooked'), read('alBannerEntitlement'), read('alBannerRemaining')], ['0', '3', '32', '29']);
    });

    test('THE YEAR follows a picked date first, then the month the picker shows, then the Change a Shift week', () => {
        const overrides = leaveDays(3);   // all in 2026, so a banner on another year takes none of them
        const shown = (/** @type {object} */ o) => { const b = bannerFor({ overrides, ...o }); b.update();
            return [b.els.get('alHeaderYear').textContent, b.els.get('alBannerTaken').textContent]; };
        assert.deepEqual(shown({}), ['2026', String(alPosition({ overrides, member: MEMBER, year: '2026', todayStr: formatISO(new Date()) }).taken)]);
        assert.deepEqual(shown({ pickerYear: 2027 }), ['2027', '0'], 'the picker was turned to next year');
        assert.deepEqual(shown({ pickerYear: 2027, pickedFrom: '2028-03-01' }), ['2028', '0'], 'and a date picked says what is being booked');
    });

    test('the tone and the words follow the balance: plain, low at 5, warned at nought, and "over" past it', () => {
        const face = (/** @type {number} */ used) => {
            const b = bannerFor({ overrides: leaveDays(used) }); b.update();
            const e = (/** @type {string} */ id) => b.els.get(id);
            return [e('alBannerRemaining').textContent, e('alBannerLblRemaining').textContent, e('alHeaderWord').textContent,
                e('alBanner').classList.has('al-banner-low'), e('alBanner').classList.has('al-banner-warning'), e('alHeaderBalance').className];
        };
        // A plain CEA's 32: 26 used leaves 6, 27 leaves 5, 32 leaves none, 34 is two over.
        const chip = 'card-year-chip al-left-chip';
        assert.deepEqual(face(26), ['6', 'Remaining', 'left', false, false, chip]);
        assert.deepEqual(face(27), ['5', 'Remaining', 'left', true, false, `${chip} balance-low`]);
        assert.deepEqual(face(32), ['0', 'Remaining', 'left', false, true, `${chip} balance-none`]);
        assert.deepEqual(face(34), ['2', 'Over', 'over', false, true, `${chip} balance-none`], 'never "-2"');
    });

    test('what the allowance is made of is said when it is not the plain figure, and as last checked when the sheet could not be read again', () => {
        const note = (/** @type {object} */ o) => { const b = bannerFor(o); b.els.get('alBannerBreakdown').hidden = false; b.update();
            const e = b.els.get('alBannerBreakdown'); return e.hidden ? null : e.textContent; };
        assert.equal(note({}), null, 'a plain CEA\'s 32 needs no line');
        assert.equal(note({ member: { ...MEMBER, proRatedAL: { 2026: 20 } } }), 'Pro-rated for starting part way through 2026');
        try {
            setAllowanceFigures([{ memberName: NAME, year: 2026, allowance: 30, source: 'leave_sheet' }], { names: [NAME] });
            assert.equal(note({ state: 'loaded' }), 'From the clerks’ leave sheet');
            assert.equal(note({ state: 'stale', held: true }), 'From the clerks’ leave sheet when last checked');
        } finally { clearAllowanceFigures(); }
    });

    test('the clerks\'-sheet line is the store\'s, asked with the state and the allowance, and hidden when it has none', () => {
        const unchecked = bannerFor({ state: 'unchecked', line: 'An invented line about the sheet.' });
        unchecked.update();
        assert.equal(unchecked.els.get('alBannerUnchecked').textContent, 'An invented line about the sheet.');
        assert.equal(unchecked.els.get('alBannerUnchecked').hidden, false);
        assert.equal(unchecked.els.get('alBannerUnchecked').dataset.tone, 'check', 'a check that failed is orange');
        assert.equal(unchecked.calls.sheetLine.length, 1);
        assert.equal(unchecked.calls.sheetLine[0].state, 'unchecked');
        assert.equal(unchecked.calls.sheetLine[0].held, false, 'and whether the page holds figures from an earlier read…');
        const stale = bannerFor({ state: 'stale', held: true, line: 'x' });
        stale.update();
        assert.equal(stale.calls.sheetLine[0].held, true, '…which is what tells "last checked" from "the app’s own figure"');
        assert.equal(String(unchecked.calls.sheetLine[0].entitlement), unchecked.els.get('alBannerEntitlement').textContent);

        const loaded = bannerFor({ state: 'loaded', line: null });
        loaded.els.get('alBannerUnchecked').hidden = false;
        loaded.update();
        assert.equal(loaded.els.get('alBannerUnchecked').hidden, true);
    });

    // Audit test gap (16 Dec 2026): `warnEl.hidden = remaining > 0` survived `>= 0` — "Allowance used up" was pinned nowhere.
    test('a year used to the last day says "Allowance used up"; one day short says nothing; one over says so', () => {
        const ent = /** @type {number} */ (alPosition({ overrides: [], member: MEMBER, year: '2026', todayStr: formatISO(new Date()) }).entitlement);
        const warn = (/** @type {number} */ n) => { const b = bannerFor({ overrides: leaveDays(n) }); b.update(); return b.els.get('alBannerWarn'); };
        assert.deepEqual([warn(ent).hidden, warn(ent).textContent], [false, 'Allowance used up']);
        assert.equal(warn(ent - 1).hidden, true);
        assert.deepEqual([warn(ent + 1).hidden, warn(ent + 1).textContent], [false, '1 over allowance']);
    });

    // A joiner whose first year the clerks have not set is at nought, having used nothing (whole-app audit, 22 Dec 2026).
    test('an allowance of nought is not one "used up"; a day booked against it is still one over', () => {
        const joiner = { ...MEMBER, proRatedAL: { 2026: 0 } };
        const warn = (/** @type {number} */ n) => { const b = bannerFor({ member: joiner, overrides: leaveDays(n) }); b.update(); return b.els.get('alBannerWarn').textContent; };
        assert.equal(warn(0), 'No allowance in 2026');
        assert.equal(warn(1), '1 over allowance');
    });

    // O2 (admin audit, 16 Dec 2026): "allowance when last checked: N days" names the CLERKS' figure, and the sheet
    // never holds a Boxing Day day in lieu — so N is the allowance without it, one less than the banner's own figure.
    test('the allowance the sheet line names is the clerks\' — without the Boxing Day day in lieu', () => {
        let member = null;
        for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS && !member; w++) {
            const m = { ...MEMBER, currentWeek: w };
            if (isChristmasLeaveDay(m, new Date(2026, 11, 26))) member = m;
        }
        assert.ok(member, 'premise: a week of the main line due at work on Boxing Day 2026');
        const worked = { id: 'w', memberName: NAME, date: '2026-12-26', type: 'shift', value: '06:00-14:00', createdAt: { seconds: 1 } };
        const b = bannerFor({ member, state: 'stale', line: 'held', overrides: [worked], shiftDate: '2027-06-09' });
        b.update();
        const shown = Number(b.els.get('alBannerEntitlement').textContent);
        assert.equal(b.calls.sheetLine[0].entitlement, shown - 1, 'the day in lieu is not the clerks\'');
        assert.equal(b.calls.sheetLine[0].entitlement, 32, 'a plain CEA’s 32');
        // CONTROL: with no day in lieu the two figures are one.
        const plain = bannerFor({ member, state: 'stale', line: 'held', shiftDate: '2027-06-09' });
        plain.update();
        assert.equal(String(plain.calls.sheetLine[0].entitlement), plain.els.get('alBannerEntitlement').textContent);
    });
});
