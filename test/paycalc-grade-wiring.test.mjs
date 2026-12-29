// @lane unit
/**
 * paycalc-grade-wiring.test.mjs — the dated grade THROUGH the module that prices a payslip.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-grade-wiring.test.mjs
 *
 * paycalc-grade.test.mjs proves the rules on hand-built payslips. This proves the production path
 * reaches them: the REAL period table, the REAL settings module (periodRate, getContr,
 * settledRateFor, awardGrade) and the REAL roster rows, with only the leaves stubbed — Firebase, the
 * session, storage — exactly as paycalc-settings.test.mjs does. A helper can be perfect and the
 * figure still wrong, because the line that calls it passed the wrong grade; these are the tests
 * that would see that.
 *
 * The grade setting is pinned to 'roster' — the default since grades had dates — before the
 * settings module first reads it (it caches the setting), so every case here is priced by the
 * roster's dates.
 */
import { test, describe, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { installMemoryStorage } from '../test-fixtures/memory-storage.mjs';
import { fakeSession, quietFirebase } from './lib/fake-session.mjs';

const { store: _ls } = installMemoryStorage();
/** The roster the module under test reads: the REAL rows, plus any a case adds. */
const _members = /** @type {any[]} */ ([]);

quietFirebase(mock);
const who = fakeSession(mock);
const _realRosterData = await import('../roster-data.js?real');
mock.module('../roster-data.js', {
    namedExports: {
        ..._realRosterData,   // the shipped module; only what is listed below is replaced
        teamMembers: _members,
        CONFIG: { ADMIN_NAMES: [], LINKS_DESIGNERS: [], MAX_YEAR: 2027, MIN_YEAR: 2025 },
    },
});
mock.module('../special-days.js', { namedExports: { ...await import('../special-days.js?real'), getBankHolidays: () => [] } });   // none, for paycalc-periods.js
mock.module('../paycalc-roster-suggestions.js', {
    namedExports: { getRosterSuggestion: async () => ({}), fetchOverridesForPeriod: async () => {} },
});
// awardGrade's last resort reads the payslip selector; with none on screen it falls to today's. The
// premium estimate reads it too, for the tax year on screen, and writes its figures into the card —
// so a case may put a payslip on screen and give the card the boxes it reads; each puts them back.
const _periodSelect = { value: '' };
/** @type {Record<string, any>} */
const _els = {};
/** @type {any} */ (globalThis).document ??= {
    getElementById: (/** @type {string} */ id) => (id === 'periodSelect' ? _periodSelect : (_els[id] ?? null)),
    querySelector: () => null,
};

const { SK, periodKey, hppEstKey, ytdSrcKey, ytdPayKey } = await import('../paycalc-migrations.js');
const { periodRate, settledRate, settledRateFor, awardGrade, awardGradeSpan, getEffectiveContr,
    isPeriodPriced, unpricedLineFor, settingsSummary, gradeRates } = await import('../paycalc-settings.js');
const { getContr, gradeDaysFor } = await import('../paycalc-grade-setting.js');
const { GRADES, AWARD_RATES, TAX_YEARS, awardRatesFor, awardFromForYear, getRateForPeriod, isPreAwardPeriod, taxYearForPeriod,
    computeGross, getLondonAllowanceForPeriod, HPP_FRACTION } = await import('../paycalc-calc.js');
const { getPeriods } = await import('../paycalc-periods.js');
const { gradeDays, windowGrade, FROM_ROSTER } = await import('../paycalc-grade.js');
const { teamMembers } = await import('../roster-member-data.js');
_members.push(...teamMembers);
// The two surfaces that price a WHOLE YEAR at once, loaded for real.
const { computeYearSoFar } = await import('../paycalc-year-summary.js');
const { calcHPP, hppLeadYear } = await import('../paycalc-hpp.js');
const { HPP_BLOCKS } = await import('../paycalc-hpp-card.js');
const { premiumSource, ytdRoughHpp } = await import('../paycalc-hpp-rough.js');
/** The id of `key` in the card's block that shows tax year `ty` for the payslip on screen (the lead block, or the
 *  one for the year after — Release 1). @param {keyof typeof HPP_BLOCKS.lead} key @param {any} ty */
const hppIdFor = (key, ty) => HPP_BLOCKS[hppLeadYear(getPeriods().find((/** @type {any} */ p) => p.num === Number(_periodSelect.value)))?.label === ty.label ? 'lead' : 'next'][key];
const { _varPayForPeriod, _decodeHours, savedPeriodPension } = await import('../paycalc-hpp-reads.js');

before(() => { _ls.set(SK.grade, FROM_ROSTER); });

/** The period paid on a date. @param {number} y @param {number} m 1-based @param {number} d */
const paidOn = (y, m, d) => {
    const p = getPeriods().find((/** @type {any} */ x) => x.payday.getFullYear() === y && x.payday.getMonth() === m - 1 && x.payday.getDate() === d);
    assert.ok(p, `a payslip is paid on ${d}/${m}/${y}`);
    return p;
};
const day = (/** @type {Date} */ d) => d.toDateString();
const rate2627 = (/** @type {string} */ g) => /** @type {any} */ (AWARD_RATES)[g]['2026/27'].rate;
// The rows these tests price, chosen by SHAPE rather than written down (payroll-anonymity.test.mjs).
const { PROMOTED, STEADY_CES, STEADY_CEA } = await import('./lib/roster-rows.mjs');

describe('the three payslips around the promotion, priced through the settings module', () => {
    const BEFORE = paidOn(2026, 11, 20), ACROSS = paidOn(2026, 12, 18), AFTER = paidOn(2027, 1, 15);

    test('the real period table has the dates paycalc-grade.test.mjs builds by hand', () => {
        assert.deepEqual([day(BEFORE.start), day(BEFORE.cutoff)], [day(new Date(2026, 9, 18)), day(new Date(2026, 10, 14))]);
        assert.deepEqual([day(ACROSS.start), day(ACROSS.cutoff)], [day(new Date(2026, 10, 15)), day(new Date(2026, 11, 12))]);
        assert.deepEqual([day(AFTER.start), day(AFTER.cutoff)], [day(new Date(2026, 11, 13)), day(new Date(2027, 0, 9))]);
        assert.deepEqual([BEFORE.num, ACROSS.num, AFTER.num], [58, 59, 60]);
    });

    test('each payslip is priced at the grade held on its days: CEA, the blend by days, CES', () => {
        who.signInAs(PROMOTED);
        const ty = taxYearForPeriod(ACROSS);
        assert.deepEqual(periodRate(ty, BEFORE), { rate: rate2627('cea'), preAward: false });
        assert.deepEqual(periodRate(ty, ACROSS), { rate: (7 * rate2627('cea') + 21 * rate2627('ces')) / 28, preAward: false });
        assert.deepEqual(periodRate(taxYearForPeriod(AFTER), AFTER), { rate: rate2627('ces'), preAward: false });
        // Today's figures, written out, so a reader can hold them against the real payslips (which print a CEA's as £21.49).
        assert.deepEqual([BEFORE, ACROSS, AFTER].map(p => Number(periodRate(taxYearForPeriod(p), p).rate).toFixed(4)), ['21.4860', '22.3215', '22.6000']);
    });

    test('what the payslip could have been paid at instead: the other grade, and across a promotion either grade all the way through', () => {
        who.signInAs(PROMOTED);
        const cea = { grade: 'CEA', rate: rate2627('cea') }, ces = { grade: 'CES', rate: rate2627('ces') };
        assert.deepEqual(gradeRates(taxYearForPeriod(BEFORE), BEFORE), { rate: cea.rate, grade: 'CEA', from: '', others: [ces] });
        assert.deepEqual(gradeRates(taxYearForPeriod(AFTER), AFTER), { rate: ces.rate, grade: 'CES', from: '', others: [cea] });
        assert.deepEqual(gradeRates(taxYearForPeriod(ACROSS), ACROSS), { rate: periodRate(taxYearForPeriod(ACROSS), ACROSS).rate, grade: 'CES', from: '22 November', others: [cea, ces] });
    });

    test('the contracted hours are 140 on each, so the payslip across the change pays £3,125.01 basic', () => {
        who.signInAs(PROMOTED);
        for (const p of [BEFORE, ACROSS, AFTER]) {
            assert.equal(getContr(p), GRADES.cea.contr);
            assert.equal(getEffectiveContr(p), 140, 'a full payslip — the join date was in June');
        }
        const rate = Number(periodRate(taxYearForPeriod(ACROSS), ACROSS).rate);
        assert.equal(Math.round(rate * getEffectiveContr(ACROSS) * 100) / 100, 3125.01);
    });

    test('the Holiday Pay Premium estimate prices each payslip at its own grade\'s settled rate', () => {
        who.signInAs(PROMOTED);
        assert.equal(settledRateFor(BEFORE), rate2627('cea'));
        assert.equal(settledRateFor(ACROSS), (7 * rate2627('cea') + 21 * rate2627('ces')) / 28);
        assert.equal(settledRateFor(AFTER), rate2627('ces'));
    });

    test('nobody signed in: CEA stands in, as it always has, until the page refuses', () => {
        who.signOut();
        assert.deepEqual(gradeDaysFor(ACROSS), [{ grade: 'cea', days: 28 }]);
    });
});

describe('the promoted member\'s whole year: every payslip at its own grade, through the real surfaces', () => {
    // periodRate and settledRateFor are pinned above. These run the REAL surfaces that price a whole
    // tax year at once — "This tax year so far", the Holiday Pay Premium estimate from the hours, and
    // its rough Year to Date version — because the risk there is not the rule but the call: a loop
    // that asks with the payslip on screen, or with the grade held today, prices every payslip at one
    // grade, and every figure it shows still looks plausible.
    const P = [paidOn(2026, 11, 20), paidOn(2026, 12, 18), paidOn(2027, 1, 15)];
    // Paid, and settled, at these: all three are after the year's award, so the two are the same.
    const RATES = [rate2627('cea'), (7 * rate2627('cea') + 21 * rate2627('ces')) / 28, rate2627('ces')];
    const TY = taxYearForPeriod(P[1]);
    const HOURS = { otH: 10, otM: 0, satH: 7, satM: 30 };   // premium hours: the premium is 7.69% of them
    /** Put HOURS on the three payslips under the member signed in, run `fn`, and take them off again. */
    const withHours = (/** @type {() => void} */ fn) => {
        const keys = P.map(p => periodKey(p.num));
        for (const k of keys) _ls.set(k, JSON.stringify(HOURS));
        try { fn(); } finally { for (const k of keys) _ls.delete(k); }
    };

    test('This tax year so far adds each payslip at its own rate', () => {
        who.signInAs(PROMOTED);
        withHours(() => {
            const out = computeYearSoFar(TY, { taxCode: '1257L', plan: 'none', pgLoan: false, now: new Date(2027, 0, 16, 12) });
            assert.equal(out.entered, 3, 'premise: the three payslips were read');
            const priced = (/** @type {number[]} */ rates) => P.reduce((s, p, i) => {
                const h = _decodeHours(p, HOURS);
                const g = computeGross({
                    rate: rates[i], effContr: getEffectiveContr(p),
                    satHrs: h.satHrs, bhHrs: h.bhHrs, bhOtHrs: h.bhOtHrs,
                    oHrs: h.otHrs, rHrs: h.rdwHrs, sHrs: h.sunHrs, bHrs: h.boxHrs,
                    peerDays: 0, london: getLondonAllowanceForPeriod(p, TY), otherAdj: 0,
                });
                // Each payslip as the result card shows it (pricePayslip): to the penny, then summed.
                const pennies = (/** @type {number} */ x) => Number(x.toFixed(2));
                return s + Math.max(0, pennies(pennies(g.gross) - pennies(savedPeriodPension(p, HOURS, 1))));
            }, 0);
            const want = priced(RATES);
            assert.ok(Math.abs(out.taxable - want) < 1e-6, `the year’s pay ${out.taxable}, want ${want}`);
            // What makes it a test: priced at one grade all year, the same hours come to another figure.
            assert.ok(Math.abs(priced(RATES.map(() => rate2627('cea'))) - want) > 100, 'premise: the grades are far apart');
            assert.ok(Math.abs(priced(RATES.map(() => rate2627('ces'))) - want) > 100, 'premise: the grades are far apart');
        });
    });

    test('the Holiday Pay Premium from the hours prices each payslip at its own grade', () => {
        who.signInAs(PROMOTED);
        _periodSelect.value = String(P[2].num);
        try {
            withHours(() => {
                calcHPP();
                const want = (P.reduce((s, p, i) => s + _varPayForPeriod(p, HOURS, RATES[i]), 0) * HPP_FRACTION).toFixed(2);
                assert.equal(_ls.get(hppEstKey(TY)), want);
                const oneGrade = (P.reduce((s, p) => s + _varPayForPeriod(p, HOURS, rate2627('ces')), 0) * HPP_FRACTION).toFixed(2);
                assert.notEqual(oneGrade, want, 'premise: one grade all year is a different figure');
            });
        } finally {
            _periodSelect.value = '';
            _ls.delete(hppEstKey(TY));
        }
    });

    test('the rough Year to Date premium takes off each payslip\'s basic pay at its own rate', () => {
        // The same Taxable Pay figure, the same start date and the same everything else, for the
        // promoted member and for a colleague who stayed a CEA: the only difference in what the two
        // are expected to have been paid as basic is the CES days, so that is the only difference
        // in the premium left over — 140 hours at the difference in rate on the payslip across the
        // change (by its days) and on the one after it, at 7.69%.
        const promoted = /** @type {any} */ (_members.find(m => m.name === PROMOTED));
        _members.push({ ...promoted, name: 'Test Stayed CEA', role: 'CEA', roleHistory: undefined });
        _periodSelect.value = String(P[2].num);
        const amtId = hppIdFor('ytdAmt', TY);
        _ls.set(ytdPayKey(TY), '60000');   // the year's own Taxable Pay, as the Year to Date card stores it
        Object.assign(_els, { [amtId]: { textContent: '' } });
        const shown = (/** @type {string} */ name) => {
            who.signInAs(name);
            _ls.set(ytdSrcKey(TY), String(P[2].num));
            try {
                calcHPP();
                const m = /^≈ £([\d,]+\.\d\d)$/.exec(_els[amtId].textContent);
                assert.ok(m, `the card shows a figure for ${name}: "${_els[amtId].textContent}"`);
                return Number(m[1].replace(/,/g, ''));
            } finally {
                _ls.delete(ytdSrcKey(TY));
                _ls.delete(hppEstKey(TY));
            }
        };
        try {
            const stayed = shown('Test Stayed CEA');
            const moved  = shown(PROMOTED);
            const want = 140 * ((RATES[1] - rate2627('cea')) + (RATES[2] - rate2627('cea'))) * HPP_FRACTION;
            assert.ok(Math.abs((stayed - moved) - want) <= 0.011,
                `the premium is £${(stayed - moved).toFixed(2)} lower for the promoted member, want £${want.toFixed(2)}`);
        } finally {
            _members.pop();
            _periodSelect.value = '';
            _ls.delete(ytdPayKey(TY));
            delete _els[amtId];
        }
    });

    test('last year\'s premium, which the card leads with, prices each of last year\'s payslips at its own grade', () => {
        // No grade on the roster changes inside a year the calculator shows as "last year" yet, so
        // the case is the plainest one the line must still get right: a CES all along is priced at
        // last year's CES rate, not at the CEA one a payslip asked about wrongly falls back to.
        const ces = /** @type {any} */ (teamMembers.find(m => m.role === 'CES' && !m.roleHistory?.length && !m.startDate));
        assert.ok(ces, 'premise: a CES who has been here since before last year');
        const prior = /** @type {any} */ (TAX_YEARS.find(t => t.label === '2025/26'));
        const lastYears = getPeriods().find((/** @type {any} */ p) => taxYearForPeriod(p) === prior && p.num === 48);
        assert.ok(lastYears, 'premise: payslip 48 is last year’s');
        assert.notEqual(settledRate('ces', prior), settledRate('cea', prior), 'premise: the two grades are priced apart');
        who.signInAs(ces.name);
        _periodSelect.value = String(P[2].num);

        const key = periodKey(lastYears.num);
        _ls.set(key, JSON.stringify(HOURS));
        try {
            calcHPP();
            const want = (_varPayForPeriod(lastYears, HOURS, settledRate('ces', prior)) * HPP_FRACTION).toFixed(2);
            assert.equal(_ls.get(hppEstKey(prior)), want);
        } finally {
            _ls.delete(key);
            _ls.delete(hppEstKey(prior));
            _ls.delete(hppEstKey(TY));
            _periodSelect.value = '';
        }
    });
});

describe('a member who never changed grade is priced exactly as before, on every payslip', () => {
    // What periodRate answered before grades had dates, for a member whose saved grade was their
    // role's: the stored grade's settled rate, or its pre-award rate before the year's pay rise.
    const before = (/** @type {any} */ p, /** @type {string} */ g) => {
        const ty = taxYearForPeriod(p);
        const award = awardRatesFor(g, ty.label);
        const settled = (award && award.rate != null ? award.rate : 0) || GRADES[g].rate;
        const preAward = isPreAwardPeriod(p, g, ty.label);
        return { settled, rate: preAward ? getRateForPeriod(p, g, ty.label, settled) : settled, preAward };
    };

    test('the rate field, the contracted hours and the Holiday Pay Premium rate, to the last binary digit', () => {
        let checked = 0;
        for (const m of teamMembers.filter(x => !x.roleHistory?.length && _realRosterData.gradeForRole(x.role))) {
            who.signInAs(m.name);
            const g = /** @type {string} */ (_realRosterData.gradeForRole(m.role));
            for (const p of getPeriods()) {
                const was = before(p, g);
                const now = periodRate(taxYearForPeriod(p), p);
                assert.ok(Object.is(now.rate, was.rate), `${m.name}, payslip ${p.num}: ${now.rate} was ${was.rate}`);
                assert.equal(now.preAward, was.preAward);
                assert.equal(getContr(p), GRADES[g].contr);
                assert.ok(Object.is(settledRateFor(p), was.settled), `${m.name}, payslip ${p.num}: settled ${settledRateFor(p)} was ${was.settled}`);
                checked++;
            }
        }
        assert.ok(checked > 500, `premise: the sweep reached the roster (${checked} payslips)`);
    });
});

// ── THE ROLE AT THE TIME (owner, 16 Nov 2026) ──────────────────────────────────────────────────────
// A CES promoted into management on Sun 22 Nov 2026 is admitted (pay-audience.js) and keeps the CES
// payslips; every payslip with a day under the role with no rates has NO figure, on every surface that
// prices one — never CEA's in its place, which is what each of these surfaces used to fall back to.
// The member is INVENTED, so nothing here describes a colleague.
describe('a member promoted OUT of a priced grade: CES payslips priced, the rest refused on every surface', () => {
    const BEFORE = paidOn(2026, 11, 20), ACROSS = paidOn(2026, 12, 18), AFTER = paidOn(2027, 1, 15);
    const TY = taxYearForPeriod(ACROSS);
    const MANAGER = { name: 'Test Promoted Manager', currentWeek: 9, rosterType: 'ces', role: 'Management',
        hidden: true, managerOnly: true, roleHistory: [{ role: 'CES', until: new Date(2026, 10, 21) }] };
    const HOURS = { otH: 10, otM: 0, satH: 7, satM: 30 };
    /** Sign the invented member in for `fn`, with HOURS on `periods`, then put everything back. */
    const asManager = (/** @type {any[]} */ periods, /** @type {() => void} */ fn) => {
        _members.push(MANAGER);
        who.signInAs(MANAGER.name);
        for (const p of periods) _ls.set(periodKey(p.num), JSON.stringify(HOURS));
        try { fn(); } finally {
            for (const p of periods) _ls.delete(periodKey(p.num));
            _members.splice(_members.indexOf(MANAGER), 1);
        }
    };

    // The year ended, seven CES payslips entered and the year's Taxable Pay typed off its last one: the pay covers more
    // payslips, but some are under the role with no rates, so nothing can come out of it — and the hours answer.
    test('the premium stays on the payslips entered where the Taxable Pay covers one with no rate', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 4, 1, 9) });
        const own = getPeriods().filter((/** @type {any} */ p) => taxYearForPeriod(p).label === TY.label);
        const priced = own.filter((/** @type {any} */ p) => p.num <= BEFORE.num).slice(1);
        asManager(priced, () => {
            _ls.set(ytdPayKey(TY), '60000.00'); _ls.set(ytdSrcKey(TY), String(own[own.length - 1].num));
            try {
                assert.ok(ytdRoughHpp(TY).unpriced, 'premise: the rough route refuses');
                assert.equal(premiumSource(TY), 'hours', 'the figure from seven payslips was given up for none');
            } finally { _ls.delete(ytdPayKey(TY)); _ls.delete(ytdSrcKey(TY)); }
        });
    });

    // Which payslip the figures came from is not said: only the payslips PAID are taken to be in them. Its cut-off is not its payday,
    // and one still to be paid would take a whole payslip's basic pay out of the Taxable Pay, and out of the premium.
    test('with no payslip named, the rough premium counts the payslips paid, not the one past its cut-off', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(BEFORE.payday.getTime() - 86_400_000) });
        const own = getPeriods().filter((/** @type {any} */ p) => taxYearForPeriod(p).label === TY.label);
        asManager([], () => {
            _ls.set(ytdPayKey(TY), '60000.00'); _ls.set(ytdSrcKey(TY), '0');
            try {
                assert.equal(ytdRoughHpp(TY).upTo?.num, BEFORE.num - 1);
                t.mock.timers.setTime(BEFORE.payday.getTime() + 3_600_000);
                assert.deepEqual([ytdRoughHpp(TY).upTo?.num, ytdRoughHpp(TY).count], [BEFORE.num, own.indexOf(BEFORE) + 1], 'paid, so counted');
            } finally { _ls.delete(ytdPayKey(TY)); _ls.delete(ytdSrcKey(TY)); }
        });
    });

    test('the CES payslip is priced at the CES rate; the two after the promotion have NO rate', () => {
        asManager([], () => {
            assert.deepEqual(periodRate(TY, BEFORE), { rate: rate2627('ces'), preAward: false });
            assert.deepEqual(periodRate(TY, ACROSS), { rate: null, preAward: false }, 'seven CES days do not price the other 21');
            assert.equal(periodRate(taxYearForPeriod(AFTER), AFTER).rate, null);
            assert.equal(settledRateFor(BEFORE), rate2627('ces'));
            assert.equal(settledRateFor(ACROSS), null, 'never the CEA rate in its place');
            assert.deepEqual([BEFORE, ACROSS, AFTER].map(p => isPeriodPriced(p)), [true, false, false]);
        });
    });

    test('a refused payslip says why, and where the member\'s figures are', () => {
        asManager([], () => {
            assert.equal(unpricedLineFor(BEFORE), '', 'a payslip that can be priced says nothing');
            assert.equal(unpricedLineFor(ACROSS), 'No estimate for this payslip. From Sun 22 November 2026 the roster lists you as '
                + 'Management, and this calculator only has rates for CEA and CES. The nearest payslip it can estimate is the one paid Fri 20 November 2026.');
            assert.match(unpricedLineFor(AFTER), /^No estimate for this payslip\. For this payslip’s days the roster lists you as Management,/);
            assert.equal(settingsSummary(TY, ACROSS), '✓ 2026/27 — no rate for this payslip');
            assert.equal(settingsSummary(TY, BEFORE), `✓ 2026/27 — £${rate2627('ces').toFixed(2)}/hr`);
        });
    });

    // THE OTHER HALF OF "NEAREST". The line names the latest priced payslip BEFORE the refused one, "else
    // the first after" — and every member above has one before. The mirror image, promoted INTO a priced
    // grade on the same Sunday, has none: with the "else" removed the sentence simply stopped, and the whole
    // Node pay suite stayed green. Invented, like MANAGER.
    test('a refused payslip with none priced before it names the first one after', () => {
        const INTO_CES = { name: 'Test Promoted Supervisor', currentWeek: 9, rosterType: 'ces', role: 'CES',
            hidden: true, roleHistory: [{ role: 'Management', until: new Date(2026, 10, 21) }] };
        _members.push(INTO_CES);
        who.signInAs(INTO_CES.name);
        try {
            assert.deepEqual([BEFORE, ACROSS, AFTER].map(p => isPeriodPriced(p)), [false, false, true],
                'premise: nothing is priced until the payslip wholly after the promotion');
            assert.equal(unpricedLineFor(BEFORE), 'No estimate for this payslip. For this payslip’s days the roster lists you as '
                + 'Management, and this calculator only has rates for CEA and CES. The nearest payslip it can estimate is the one paid Fri 15 January 2027.');
            assert.match(unpricedLineFor(ACROSS), /The nearest payslip it can estimate is the one paid Fri 15 January 2027\.$/);
        } finally { _members.splice(_members.indexOf(INTO_CES), 1); }
    });

    test('a grade chosen by hand does not price a day the roster gives a role with no rates', () => {
        assert.deepEqual(gradeDays(MANAGER, ACROSS, { grade: 'ces', from: 0 }), [{ grade: 'ces', days: 7 }, { grade: null, days: 21 }]);
        assert.deepEqual(gradeDays(MANAGER, BEFORE, { grade: 'cea', from: 0 }), [{ grade: 'cea', days: 28 }],
            'on a payslip the roster prices, a chosen grade still covers it whole');
    });

    test('This tax year so far adds the CES payslip only, and says how many it left out', () => {
        asManager([BEFORE, ACROSS, AFTER], () => {
            const out = computeYearSoFar(TY, { taxCode: '1257L', plan: 'none', pgLoan: false, now: new Date(2027, 0, 16, 12) });
            assert.equal(out.entered, 1, 'only the payslip the calculator can price');
            assert.equal(out.unpriced, 4, 'the four 2026/27 payslips from 18 Dec');
            assert.ok(!out.missing.some((/** @type {Date} */ d) => d >= ACROSS.payday), 'a refused payslip is never "not entered yet"');
            const h = _decodeHours(BEFORE, HOURS);
            const g = computeGross({ rate: rate2627('ces'), effContr: getEffectiveContr(BEFORE),
                satHrs: h.satHrs, bhHrs: h.bhHrs, bhOtHrs: h.bhOtHrs, oHrs: h.otHrs, rHrs: h.rdwHrs, sHrs: h.sunHrs, bHrs: h.boxHrs,
                peerDays: 0, london: getLondonAllowanceForPeriod(BEFORE, TY), otherAdj: 0 });
            // As the result card shows it: pay and pension each to the penny, then the one less the other.
            const pennies = (/** @type {number} */ x) => Number(x.toFixed(2));
            assert.equal(out.taxable, pennies(pennies(g.gross) - pennies(savedPeriodPension(BEFORE, HOURS, 1))));
        });
    });

    test('the Holiday Pay Premium from the hours counts the CES payslip only — at the CES rate', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 20, 10) });
        _periodSelect.value = String(AFTER.num);
        const basisId = hppIdFor('basis', TY);
        _els[basisId] = { textContent: '', innerHTML: '' };
        try {
            asManager([BEFORE, ACROSS, AFTER], () => {
                calcHPP();
                assert.equal(_ls.get(hppEstKey(TY)), (_varPayForPeriod(BEFORE, HOURS, rate2627('ces')) * HPP_FRACTION).toFixed(2));
                // Out of the payslips it CAN price: a refused one is neither "entered" nor "not entered yet".
                const priced = getPeriods().filter((/** @type {any} */ p) => p.num - 48 >= TY.first && p.num - 48 <= TY.last && p.num < ACROSS.num).length;
                assert.match(_els[basisId].innerHTML, new RegExp(`^From your payslips · 1 of ${priced} entered`), _els[basisId].innerHTML);
            });
        } finally {
            _periodSelect.value = '';
            delete _els[basisId];
            _ls.delete(hppEstKey(TY));
        }
    });

    test('the rough Year to Date premium refuses a figure that covers a payslip it cannot price', () => {
        _periodSelect.value = String(AFTER.num);
        const amtId = hppIdFor('ytdAmt', TY);
        _ls.set(ytdPayKey(TY), '40000');
        Object.assign(_els, { [amtId]: { textContent: 'stale' } });
        try {
            asManager([], () => {
                _ls.set(ytdSrcKey(TY), String(AFTER.num));
                calcHPP();
                assert.equal(_els[amtId].textContent, '', 'no figure beside the option');
            });
        } finally {
            _ls.delete(ytdSrcKey(TY));
            _ls.delete(ytdPayKey(TY));
            _ls.delete(hppEstKey(TY));
            _periodSelect.value = '';
            delete _els[amtId];
        }
    });

    test('back pay: the award\'s months were CES, so CES; a manager who never held a priced grade has none', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 20, 10) });
        const TY2627 = /** @type {any} */ (TAX_YEARS.find(x => x.label === '2026/27'));
        asManager([], () => { assert.equal(awardGrade(TY2627), 'ces'); });
        const always = { name: 'Test Manager', role: 'Management' };
        _members.push(always);
        try {
            who.signInAs(always.name);
            assert.equal(awardGrade(TY2627), null, 'never CEA’s in its place');
        } finally {
            _members.pop();
        }
    });

    // The award's months were a Dispatcher's; the payslip on screen is a CEA's. Its grade stands in only where the award
    // has no payslip yet: here it priced five Dispatcher payslips as a CEA's and called the £476.18 their back pay.
    test('back pay: a member who moved INTO a priced grade after the award was paid is not priced at it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 0, 20, 10) });
        const TY2627 = /** @type {any} */ (TAX_YEARS.find(x => x.label === '2026/27'));
        _members.push({ name: 'Test Mover', role: 'CEA', roleHistory: [{ role: 'Dispatcher', until: new Date(2026, 9, 31) }] });
        try {
            who.signInAs('Test Mover');
            assert.equal(isPeriodPriced(getPeriods().find((/** @type {any} */ p) => p.payday > new Date())), true, 'premise: the payslip on screen is priced');
            assert.equal(awardGrade(TY2627), null);
        } finally {
            _members.pop();
        }
    });
});

describe('back pay is priced at the grade of the months the award covers', () => {
    const TY2627 = /** @type {any} */ (TAX_YEARS.find(t => t.label === '2026/27'));

    test('a member promoted after an award was paid is owed it at the grade they held while earning it', (t) => {
        who.signInAs(PROMOTED);
        for (const now of [new Date(2026, 10, 13, 10), new Date(2027, 0, 20, 10)]) {
            t.mock.timers.enable({ apis: ['Date'], now });
            assert.equal(awardGrade(TY2627), 'cea', `on ${now.toDateString()}`);
            t.mock.timers.reset();
        }
    });

    test('an award not dated yet stops at today’s payslip: a promotion still to come is not its grade', (t) => {
        const TY2728 = /** @type {any} */ (TAX_YEARS.find(x => x.label === '2027/28'));
        assert.equal(awardFromForYear('2027/28'), null, 'premise: no date on record. Dated, use the next year');
        _members.push({ name: 'Test Ahead', role: 'CES', roleHistory: [{ role: 'CEA', until: new Date(2027, 8, 5) }] });
        try {
            t.mock.timers.enable({ apis: ['Date'], now: new Date(2027, 5, 15, 10) });
            who.signInAs('Test Ahead');
            assert.deepEqual(awardGradeSpan(TY2728), { grade: 'cea', mixed: false });
        } finally {
            _members.pop();
        }
    });

    test('a member on one grade is priced at it', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 13, 10) });
        who.signInAs(STEADY_CES);
        assert.equal(awardGrade(TY2627), 'ces');
        who.signInAs(STEADY_CEA);
        assert.equal(awardGrade(TY2627), 'cea');
    });

    test('a window that spans a change is priced at the later grade, and says so', (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 10, 13, 10) });
        _members.push({ name: 'Test Mid-Window', role: 'CES', roleHistory: [{ role: 'CEA', until: new Date(2026, 5, 6) }] });
        try {
            who.signInAs('Test Mid-Window');
            assert.deepEqual(awardGradeSpan(TY2627), { grade: 'ces', mixed: true });
            assert.equal(awardGrade(TY2627), 'ces');
        } finally {
            _members.pop();
        }
    });
});

describe('THE DATA — no grade on the roster changes inside an award\'s backdated months', () => {
    test('every dated grade falls outside every award window', () => {
        // The back-pay card prices ONE grade's old and new rates over the months an award was
        // backdated to (awardGrade). A promotion inside those months would need the lump split by
        // grade, which nothing does yet: this fails the commit that dates one there, so the split
        // is decided — with the real payslip in hand — before it can be priced wrong.
        let windows = 0;
        for (const ty of TAX_YEARS) {
            const from = awardFromForYear(ty.label);
            if (!from) continue;
            const months = getPeriods().filter((/** @type {any} */ p) => taxYearForPeriod(p) === ty && p.payday < from);
            assert.ok(months.length > 0, `premise: the ${ty.label} award has backdated months`);
            windows++;
            for (const m of teamMembers.filter(x => x.roleHistory?.length)) {
                const parts = months.flatMap((/** @type {any} */ p) => gradeDays(m, p, { grade: FROM_ROSTER, from: 0 }));
                assert.equal(windowGrade(parts).mixed, false, `${m.name} changes grade inside the ${ty.label} award’s backdated months`);
                // Nor into or out of a role with no rates here, whose payslips the lump would still count.
                assert.equal(new Set(parts.map((/** @type {any} */ x) => !!x.grade)).size, 1, `${m.name} is priced for only part of the ${ty.label} award’s backdated months`);
            }
        }
        assert.ok(windows >= 2, `premise: the award table was read (${windows} windows)`);
    });
});
