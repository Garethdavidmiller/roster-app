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
import { domFrom, installDom } from './fake-dom.mjs';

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

const { paintPayslipHeader, stampPaycalcPrintLine, periodFace, drawNowDot, buildTyTabs } = await import('../paycalc-payslip-header.js');
const { visiblePeriods, todaysPeriodNum, periodByNum, payslipPeriodNum, offerRecordedPayslip, appendPayslipOptions,
    setEarliestVisiblePeriod, CONFIG } = await import('../paycalc-periods.js');
const { taxYearForPeriod } = await import('../paycalc-calc.js');
const { fdLong, fdShort } = await import('../paycalc-format.js');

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
        for (const id of ['bpYearChip', 'ytdYearChip']) assert.equal(els[id].textContent, ty.label.slice(2), `${id} drops the century`);
        assert.equal(els.hppYearChip.textContent, '', 'the premium card’s chip names its LEAD year, set by the card (paycalc-hpp-card.js), never the payslip’s');
    });
    // The line is SPOKEN when it is written, and the header is painted again on every keystroke.
    test('and written once, however often the page is painted, so it is said once', () => {
        const p = visiblePeriods()[3];
        let writes = 0, words = '';
        Object.defineProperty(els.netPeriod, 'textContent', { get: () => words, set: v => { writes++; words = v; } });
        paint(p); paint(p); paint(p);
        assert.equal(writes, 1);
        paint(visiblePeriods()[2]);
        assert.equal(writes, 2, 'another payslip was never said');
    });
});

// A row left up on another payslip takes hours that pay nothing (payslipGross counts them only where the day is in the
// payslip); one left hidden on January's has nowhere to put a 3x shift. The fake elements were there and nothing read them.
describe('the Boxing Day row and banner, and the payslip the Settings figures are for', () => {
    test('both show on the payslip whose weeks hold 26 December, and go again on the next one', () => {
        const jan = periodByNum(60), feb = periodByNum(61);
        assert.equal(fdLong(jan.payday), '15 January 2027', 'premise: 13 December to 9 January');
        const shown = () => [els.boxingBanner.classList.contains('visible'), !els.boxingRow.classList.contains('hidden')];
        paint(jan);
        assert.deepEqual(shown(), [true, true]);
        paint(feb);
        assert.deepEqual(shown(), [false, false]);
    });
    test('the Settings chip and the pension label name the payslip on screen by its payday', () => {
        for (const p of [periodByNum(59), periodByNum(60)]) {
            paint(p);
            assert.equal(els.settingsPeriodChip.textContent, fdShort(p.payday));
            assert.equal(els.pensionPeriodLabel.textContent, `for the ${fdShort(p.payday)} payslip`);
        }
    });
});

describe('the payslip between the arrows, as Satin writes it', () => {
    test('the hours worked name their months short, May as it is, and no date breaks', () => {
        const p = visiblePeriods().find(x => x.start.getMonth() !== x.cutoff.getMonth()) ?? visiblePeriods()[2];
        paint(p);
        assert.match(els.pmRange.textContent, /^Hours worked \d+\u00a0[A-Z][a-z]{2}(\u00a0\d{4})? – \d+\u00a0[A-Z][a-z]{2}\u00a0\d{4}$/, els.pmRange.textContent);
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

// ── THE RECORDED PAYSLIP IS OFFERED ONCE (periods audit G8) ────────────────────────────────────────
// Every "from which payslip?" select calls this whenever it is filled, so without its check a second call
// listed the recorded payslip twice. Drawn in a real DOM (test/fake-dom.mjs), as the page draws it.
describe('offerRecordedPayslip', () => {
    /** A page holding one empty select, as the document; returns the select and the restore. */
    function page() {
        const { document, window } = domFrom('<select id="from"></select>');
        const restore = installDom(document, window);
        return { sel: /** @type {HTMLSelectElement} */ (document.getElementById('from')), restore };
    }

    test('offers the recorded payslip ahead of the list, once however often it is asked', () => {
        const { sel, restore } = page();
        try {
            const all = visiblePeriods();
            appendPayslipOptions(sel, all.slice(-3));
            const recorded = all[0].num;
            offerRecordedPayslip(sel, recorded);
            offerRecordedPayslip(sel, recorded);
            const values = Array.from(sel.options).map(o => Number(o.value));
            assert.equal(values.filter(v => v === recorded).length, 1, 'the recorded payslip was offered twice');
            assert.equal(values[0], recorded, 'and ahead of the rest');
            assert.equal(values.length, 4);
        } finally { restore(); }
    });

    test('a payslip already in the list adds nothing', () => {
        const { sel, restore } = page();
        try {
            const three = visiblePeriods().slice(-3);
            appendPayslipOptions(sel, three);
            offerRecordedPayslip(sel, three[1].num);
            assert.equal(sel.options.length, 3);
        } finally { restore(); }
    });
});

// ── A JOINER GETS NO TAB FOR A YEAR BEFORE THEIRS (periods audit G9) ──────────────────────────────────
describe('the tax-year tabs', () => {
    test('a year before a joiner\'s gets no tab, and the ids keep their original index', () => {
        const { document, window } = domFrom('<div id="tyTabs"></div>');
        const restore = installDom(document, window);
        const joinIdx = CONFIG.TAX_YEARS.findIndex((/** @type {any} */ t) => t.label === '2026/27');
        assert.ok(joinIdx > 0, 'premise: there is an earlier year to leave out');
        setEarliestVisiblePeriod(/** @type {any} */ ({ name: 'X. Joiner', startDate: new Date(2026, 5, 1) }));
        try {
            buildTyTabs(() => {});
            const tabs = Array.from(/** @type {HTMLElement} */ (document.getElementById('tyTabs')).children);
            const labels = tabs.map(b => b.textContent);
            assert.ok(!labels.includes('2025/26'), `a joiner of June 2026 was given a tab for 2025/26: ${labels.join(', ')}`);
            assert.equal(labels[0], '2026/27');
            assert.equal(tabs[0].id, `tyTab${joinIdx}`);
        } finally {
            setEarliestVisiblePeriod(null);
            restore();
        }
    });
});
