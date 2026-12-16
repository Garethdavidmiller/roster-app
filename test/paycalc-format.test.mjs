// @lane hygiene
// paycalc-format.test.mjs — tests for the pure formatters/time-input helpers in paycalc-format.js.
// clampMinute + decimalToHM were extracted from paycalc-app.js (Section G / G1) so the hrs/mins
// arithmetic — previously inline and duplicated between the live preview and the on-blur split —
// is written once and unit-tested. No mocks; part of test:hygiene-style pure coverage.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fdShort, fdLong, fdRange, fdList, fmt, fmtRate, clampMinute, decimalToHM, minutesFieldText } from '../paycalc-format.js';

test('clampMinute clamps into [0, 59]', () => {
    assert.equal(clampMinute(0), 0);
    assert.equal(clampMinute(30), 30);
    assert.equal(clampMinute(59), 59);
    assert.equal(clampMinute(60), 59);   // one past the top
    assert.equal(clampMinute(100), 59);
    assert.equal(clampMinute(-1), 0);
    assert.equal(clampMinute(-40), 0);
});

test('decimalToHM splits decimal hours into whole h + m', () => {
    assert.deepEqual(decimalToHM(7.5), { h: 7, m: 30 });
    assert.deepEqual(decimalToHM(7.25), { h: 7, m: 15 });
    assert.deepEqual(decimalToHM(0.5), { h: 0, m: 30 });
    assert.deepEqual(decimalToHM(8), { h: 8, m: 0 });
    assert.deepEqual(decimalToHM(0), { h: 0, m: 0 });
});

test('decimalToHM carries a rounded-up 60 minutes into the next hour (float guard)', () => {
    // 7.999 → round(0.999 × 60) = 60 → must become 8h 00m, never 7h 60m.
    assert.deepEqual(decimalToHM(7.999), { h: 8, m: 0 });
    // 7.991666… (7h 59.5m) rounds to 60 → carries.
    assert.deepEqual(decimalToHM(7 + 59.5 / 60), { h: 8, m: 0 });
    // Just under the carry boundary stays put.
    assert.deepEqual(decimalToHM(7 + 59.4 / 60), { h: 7, m: 59 });
});

test('decimalToHM rejects negative / non-finite input', () => {
    assert.equal(decimalToHM(-1), null);
    assert.equal(decimalToHM(-0.5), null);
    assert.equal(decimalToHM(NaN), null);
    assert.equal(decimalToHM(Infinity), null);
});

test('fmt renders GBP with thousands separators and 2dp', () => {
    assert.equal(fmt(0), '£0.00');
    assert.equal(fmt(1234.5), '£1,234.50');
    assert.equal(fmt(1000000), '£1,000,000.00');
});

test('fmtRate: a rate in whole pence reads exactly as fmt; a blended one keeps its real places', () => {
    // Every grade's rate is whole pence, so every payslip but one kind is unchanged by this.
    for (const r of [21.49, 22.6, 20.06, 0, 64.47]) assert.equal(fmtRate(r), fmt(r));
    // A payslip across a change of grade: 7 days at £21.49 and 21 at £22.60, weighted by days.
    assert.equal(fmtRate((7 * 21.49 + 21 * 22.6) / 28), '£22.3225');
    assert.equal(fmtRate(22.325), '£22.325');
    assert.equal(fmtRate(1 / 3), '£0.3333', 'never more than four places, unless asked');
});

test('fmtRate: a premium keeps its real places — up to six when asked, for the blend\'s 1.25×', () => {
    // £21.49 × 1.25 is £26.8625: printed as £26.86, "16h × £26.86" sat beside £429.80 (18 Nov 2026).
    assert.equal(fmtRate(21.49 * 1.25), '£26.8625');
    assert.equal(fmtRate(21.49 * 1.5), '£32.235');
    assert.equal(fmtRate(21.49 * 3), '£64.47');
    const blend = (7 * 21.49 + 21 * 22.6) / 28;
    assert.equal(fmtRate(blend * 1.25, 6), '£27.903125', 'the blend at 1.25× needs six places');
    assert.equal(fmtRate(21.49 * 1.25, 6), '£26.8625', 'six is a ceiling, not a pad');
    assert.equal(fmtRate(22.6 * 1.5, 6), '£33.90', 'a whole-pence figure still reads as fmt');
});

// A BLEND THAT NEVER ENDS MULTIPLIES OUT TO WITHIN A PENNY (pay audit B4, 16 Dec 2026). k CEA days of 28
// is k/28ths, and a seventh never ends, so "140h × £22.5604" sits beside £3,158.45 and multiplies to
// £3,158.46. The claim is a penny, and it holds over every split, at the basic and both premium rates
// the breakdown prints (the default for basic pay, six for a premium — `fp` in paycalc-breakdown.js).
test('fmtRate: every grade split\'s row multiplies out to within a penny of the figure beside it', () => {
    const shown = (/** @type {string} */ label) => parseFloat(label.replace(/[£,]/g, ''));
    let inexact = 0;
    for (let cea = 1; cea <= 27; cea++) {
        const rate = (cea * 21.49 + (28 - cea) * 22.6) / 28;
        for (const [hours, r, places] of /** @type {const} */ ([[140, rate, undefined], [40, rate * 1.25, 6], [40, rate * 1.5, 6]])) {
            const row = Number(fmt(hours * r).replace(/[£,]/g, ''));
            const byLabel = Number(fmt(hours * shown(fmtRate(r, places))).replace(/[£,]/g, ''));
            assert.ok(Math.abs(row - byLabel) <= 0.01 + 1e-9, `${cea} CEA days: ${hours}h × ${fmtRate(r, places)} is ${byLabel}, beside ${row}`);
            if (row !== byLabel) inexact++;
        }
    }
    assert.ok(inexact > 0, 'premise: some split is a penny out, so the claim is "within a penny" and not "exact"');
});

test('fmt signs a negative before the pound sign, as the subtracting rows do — and never a minus on nothing', () => {
    // It printed "£-500.00" beside rows reading "+£" and "−£" (whole-app review, Nov 2026).
    assert.equal(fmt(-42.1), '−£42.10');
    assert.equal(fmt(-1234.5), '−£1,234.50', 'the thousands separator survives the sign');
    assert.equal(fmt(-0.001), '£0.00', 'a figure that rounds to nothing has no sign');
    assert.equal(fmt(-0), '£0.00');
});

// Date formatters. fdLong was extracted (review item 21) from ~8 inline copies of the same
// en-GB long form; these pin the three variants apart so a future edit can't silently merge them.
// Dates are constructed via new Date(y, m-1, d) — device-local calendar values (no timeZone), matching
// how getPeriods builds period dates, so the printed day is stable regardless of the runner's zone.
test('fdShort / fdLong are two distinct en-GB variants', () => {
    const d = new Date(2026, 6, 3);           // 3 Jul 2026, local noon-free calendar date
    assert.equal(fdLong(d),  '3 July 2026');   // full year — the payday / joined-on / printed-on form
    assert.equal(fdShort(d), '3 Jul');        // no year
});

test('fdRange spells both ends one way, and the start\'s year only when it differs', () => {
    assert.equal(fdRange(new Date(2026, 10, 15), new Date(2026, 11, 12)), '15 November – 12 December 2026');
    assert.equal(fdRange(new Date(2025, 11, 14), new Date(2026, 0, 10)), '14 December 2025 – 10 January 2026');
});

// Capped payday list for "these payslips are missing" copy (v18.42 — review item 2).
test('fdList joins paydays, capping with an explicit overflow count', () => {
    const ds = [new Date(2026, 5, 5), new Date(2026, 6, 3), new Date(2026, 6, 31), new Date(2026, 7, 28), new Date(2026, 8, 25), new Date(2026, 9, 23)];
    assert.equal(fdList([]), '');
    assert.equal(fdList(ds.slice(0, 2)), '5 Jun, 3 Jul');
    assert.equal(fdList(ds.slice(0, 4)), '5 Jun, 3 Jul, 31 Jul, 28 Aug', 'exactly at the cap — no overflow tail');
    assert.equal(fdList(ds), '5 Jun, 3 Jul, 31 Jul, 28 Aug and 2 more', 'over the cap — count says how many are hidden');
    assert.equal(fdList(ds, 2), '5 Jun, 3 Jul and 4 more', 'custom cap');
});

test('minutesFieldText shows a minutes box as two digits, and nothing for no value', () => {
    // Polish round 2: a filled 16h read "16 : 0" beside empty boxes reading "0 : 00".
    assert.equal(minutesFieldText(0), '00');
    assert.equal(minutesFieldText(5), '05');
    assert.equal(minutesFieldText(30), '30');
    assert.equal(minutesFieldText('7'), '07');
    assert.equal(minutesFieldText(null), '');
    assert.equal(minutesFieldText(undefined), '');
    // What it shows must parse back to what it was given — the box is read with parseInt.
    for (const m of [0, 1, 9, 10, 45, 59]) assert.equal(parseInt(minutesFieldText(m), 10), m);
});
