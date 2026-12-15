// @ts-check
// @lane unit
/**
 * paycalc-payslip-header.test.mjs — how the Pay page names the payslip on screen (paycalc-payslip-header.js).
 * Run: node scripts/run-tests.mjs test/paycalc-payslip-header.test.mjs
 *
 * Against a fake `document` and the REAL period grid (paycalc-periods.js), so a period this suite
 * paints is one the page would. The page's own wiring is driven by the paycalc-*.spec.js files
 * (paycalc-page, paycalc-layout, paycalc-hours-entry); this holds the things a label can get
 * wrong without anything throwing: Prev / Next at the ends of the range, the rate-unconfirmed notices
 * on today's payslip ONLY, the print line naming the payslip by its payday, and the words Satin's dress
 * wrote until the page's move to Satin only (2.8): the period picker's face and its ●, and the hours' short months.
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** A recording fake element: a class set, attributes, text and a value. */
function el(/** @type {string} */ value = '') {
    const cls = new Set();
    return {
        value, textContent: '', disabled: false, attrs: /** @type {Record<string, string>} */ ({}),
        classList: {
            toggle(/** @type {string} */ c, /** @type {boolean} */ on = !cls.has(c)) { if (on) cls.add(c); else cls.delete(c); return on; },
            contains: (/** @type {string} */ c) => cls.has(c),
        },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; },
    };
}

const IDS = ['prevBtn', 'nextBtn', 'todayPeriodBtn', 'pmRange', 'pmSub', 'periodBadge', 'netPeriod', 'boxingBanner', 'boxingRow',
    'bpYearChip', 'hppYearChip', 'ytdYearChip', 'settingsPeriodChip', 'pensionPeriodLabel', 'rateUnconfirmedNotice', 'resultRateNotice'];
/** @type {Record<string, any>} */ let els;
/** @type {any} */ let header;
beforeEach(() => {
    els = Object.fromEntries(IDS.map(id => [id, el()]));
    header = el();
    /** @type {any} */ (globalThis).document = {
        getElementById: (/** @type {string} */ id) => els[id] ?? null,
        querySelector: (/** @type {string} */ sel) => (sel === '.app-header' ? header : null),
    };
});

const { paintPayslipHeader, stampPaycalcPrintLine, periodFace, drawNowDot } = await import('../paycalc-payslip-header.js');
const { visiblePeriods, todaysPeriodNum, periodByNum, payslipPeriodNum } = await import('../paycalc-periods.js');
const { taxYearForPeriod } = await import('../paycalc-calc.js');
const { fdLong } = await import('../paycalc-format.js');

/** Paint payslip `p`, the page having opened on `defaultPeriodNum`. @param {any} p @param {any} [ty] @param {number|null} [defaultPeriodNum] */
const paint = (p, ty = taxYearForPeriod(p), defaultPeriodNum = null) => paintPayslipHeader({ p, pNum: p.num, ty, defaultPeriodNum });

describe('Prev / Next and the ● button', () => {
    test('the first payslip in range cannot go back, and says so; the last cannot go on', () => {
        const all = visiblePeriods(), first = all[0], last = all[all.length - 1];
        paint(first);
        assert.equal(els.prevBtn.disabled, true);
        assert.equal(els.prevBtn.attrs['aria-label'], 'No earlier payslip available — this is the first one');
        assert.equal(els.nextBtn.disabled, false);
        paint(last);
        assert.equal(els.nextBtn.disabled, true);
        assert.equal(els.nextBtn.attrs['aria-label'], 'No later payslip available — this is the last one');
        assert.equal(els.prevBtn.disabled, false);
    });
    test('● shows only away from the payslip the page opened on', () => {
        const p = visiblePeriods()[3];
        paint(p, undefined, p.num);
        assert.equal(els.todayPeriodBtn.classList.contains('hidden'), true);
        paint(p, undefined, p.num + 1);
        assert.equal(els.todayPeriodBtn.classList.contains('hidden'), false);
    });
});

describe('the payslip is named by its payday, and its year compactly', () => {
    test('the meta row, the P-badge, the payday under the take-home and the cards\' chips', () => {
        const p = visiblePeriods()[2], ty = taxYearForPeriod(p);
        paint(p, ty);
        assert.equal(els.pmSub.textContent, `Tax year ${ty.label}`);
        assert.equal(els.periodBadge.textContent, `P${payslipPeriodNum(p)}`);
        assert.equal(els.netPeriod.textContent, `Paid ${fdLong(p.payday)}`);
        for (const id of ['bpYearChip', 'hppYearChip', 'ytdYearChip']) assert.equal(els[id].textContent, ty.label.slice(2), `${id} drops the century`);
    });
});

// THE WORDS SATIN'S DRESS WROTE, WRITTEN BY THE PAGE (docs/SATIN_ONLY_PLAN.md 2.8). Until then satin-dress-paycalc.js
// rewrote them after the page had drawn them; each is pinned to the words the dress produced.
describe('the payslip between the arrows, as Satin writes it', () => {
    test('the hours worked name their months short, May as it is', () => {
        const p = visiblePeriods().find(x => x.start.getMonth() !== x.cutoff.getMonth()) ?? visiblePeriods()[2];
        paint(p);
        assert.match(els.pmRange.textContent, /^Hours worked \d+ [A-Z][a-z]{2}( \d{4})? – \d+ [A-Z][a-z]{2} \d{4}$/, els.pmRange.textContent);
        assert.doesNotMatch(els.pmRange.textContent, /January|February|March|April|June|July|August|September|October|November|December/);
    });
    test('the face: no ●, no number, the month short; its spoken name adds the number the chip shows', () => {
        assert.deepEqual(periodFace('● Paid 20 November 2026 · P36'), { shown: 'Paid 20 Nov 2026', spoken: 'Paid 20 Nov 2026, P36' });
        assert.deepEqual(periodFace('Paid 22 May 2026 · P8'), { shown: 'Paid 22 May 2026', spoken: 'Paid 22 May 2026, P8' });
        assert.deepEqual(periodFace('Choose…'), { shown: 'Choose…', spoken: 'Choose…' }, 'a placeholder is left as it is');
    });
    test('the list: a leading ● becomes the gold dot, hidden from a screen reader, the words kept; nothing else is touched', () => {
        /** @param {string} text */
        const name = (text) => {
            const kids = /** @type {any[]} */ ([{ nodeType: 3, textContent: text }]);
            return /** @type {any} */ ({ get firstChild() { return kids[0]; }, kids, prepend: (/** @type {any} */ n) => kids.unshift(n) });
        };
        /** @type {any} */ (globalThis).document.createElement = () => ({ attrs: /** @type {Record<string, string>} */ ({}), className: '', textContent: '',
            setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; } });
        const now = name('● Paid 20 November 2026 · P36');
        drawNowDot(now);
        assert.equal(now.kids.length, 2);
        assert.deepEqual([now.kids[0].className, now.kids[0].textContent, now.kids[0].attrs['aria-hidden']], ['sp-now-dot', '●', 'true']);
        assert.equal(now.kids[1].textContent, ' Paid 20 November 2026 · P36', 'the words keep their space');
        drawNowDot(now);
        assert.equal(now.kids.length, 2, 'once only');
        const other = name('Paid 23 October 2026 · P32');
        drawNowDot(other);
        assert.equal(other.kids.length, 1, 'a payslip not being paid now is left alone');
    });
});

describe('the rate-unconfirmed notices', () => {
    test('show on TODAY\'S payslip only — never on every payslip of a year whose rate is unconfirmed', () => {
        const today = periodByNum(todaysPeriodNum());
        const other = visiblePeriods().find((/** @type {any} */ p) => p.num !== today.num);
        const ty = { ...taxYearForPeriod(today), rateUnconfirmed: true };
        paint(today, ty);
        assert.equal(els.rateUnconfirmedNotice.classList.contains('hidden'), false);
        assert.equal(els.resultRateNotice.classList.contains('hidden'), false);
        paint(other, ty);
        assert.equal(els.rateUnconfirmedNotice.classList.contains('hidden'), true, 'on another payslip of the same year');
        assert.equal(els.resultRateNotice.classList.contains('hidden'), true);
        paint(today, { ...ty, rateUnconfirmed: false });
        assert.equal(els.rateUnconfirmedNotice.classList.contains('hidden'), true, 'a confirmed rate shows no notice');
    });
});

describe('the print line', () => {
    test('names the payslip on screen by its payday and printed period, and otherwise the calculator', () => {
        const p = visiblePeriods()[5];
        els.periodSelect = el(String(p.num));
        stampPaycalcPrintLine();
        assert.ok(header.attrs['data-print-line'].startsWith(`Paid ${fdLong(p.payday)} (P${payslipPeriodNum(p)}) · `), header.attrs['data-print-line']);
        delete els.periodSelect;
        stampPaycalcPrintLine();
        assert.ok(header.attrs['data-print-line'].startsWith('Pay Calculator · '), header.attrs['data-print-line']);
    });
});
