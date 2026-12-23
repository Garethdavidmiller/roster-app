// @ts-check
// @lane hygiene
/**
 * paycalc-disclosures.test.mjs — the Pay page's disclosures (paycalc-disclosures.js).
 * Run: node scripts/run-tests.mjs test/paycalc-disclosures.test.mjs   (part of `npm run test:hygiene`)
 *
 * @nodeps-safe — runs on a bare checkout with nothing installed.
 *
 * One failure matters, and it is silent: a panel open while its button tells a screen reader
 * "collapsed" — which a class flipped on its own once did. So every disclosure is asserted on the
 * panel and the button's `aria-expanded` together, on the click AND on a programmatic set. The arrow
 * is turned over BY `aria-expanded` (shared.css → .disclosure-arrow), so it is asserted never written:
 * a script that wrote a glyph as well could draw one state while saying the other.
 */

import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

/** A recording fake element: a class set, attributes, text, and the children a selector can find. */
function el(/** @type {Record<string, any>} */ kids = {}) {
    const cls = new Set();
    return {
        textContent: '', hidden: true, style: { maxHeight: '' }, scrollHeight: 240, attrs: /** @type {Record<string, string>} */ ({}),
        classList: {
            toggle(/** @type {string} */ c, /** @type {boolean} */ on = !cls.has(c)) { if (on) cls.add(c); else cls.delete(c); return on; },
            contains: (/** @type {string} */ c) => cls.has(c),
        },
        setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this.attrs[k] = v; },
        getAttribute(/** @type {string} */ k) { return this.attrs[k] ?? null; },
        querySelector: (/** @type {string} */ sel) => kids[sel] ?? null,
    };
}

/** @type {Record<string, any>} */ let els;
/** What watches the open breakdown's size. @type {(() => void)|null} */ let onResize = null;
/** @type {any} */ (globalThis).ResizeObserver = class {
    constructor(/** @type {() => void} */ f) { this.f = f; }
    observe(/** @type {any} */ e) { assert.equal(e, els.backPayRows, 'something else is watched'); onResize = this.f; }
    disconnect() { onResize = null; }
};
beforeEach(() => {
    els = {
        hoursShowMore: el({ '.show-more-arrow': Object.assign(el(), { textContent: '▾' }) }), hoursExtra: el(),
        hppToggleBtn: el({ '.hpp-toggle-arrow': Object.assign(el(), { textContent: '▾' }) }), hppNoteBody: el(), hppToggleBtnLabel: el(),
        bdBtn: el(), bdBody: el(), bpBreakdownBtn: el(), backPayRows: el(),
        actualMoreBtn: el(), actualMoreWrap: el(),
        disclaimerExtra: el(), disclaimerToggle: el(), disclaimerToggleLabel: Object.assign(el(), { textContent: 'More' }),
    };
    /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => els[id] ?? null };
});

const { setDisclosure, toggleHoursExtra, toggleHppNote, toggleBD, toggleBpBreakdown, toggleActualMore, toggleDisclaimer } = await import('../paycalc-disclosures.js');

describe('a panel and its button never disagree', () => {
    test('Hours "more options": open, then shut — panel and aria-expanded together, the arrow never written', () => {
        toggleHoursExtra();
        assert.equal(els.hoursExtra.classList.contains('open'), true);
        assert.equal(els.hoursShowMore.attrs['aria-expanded'], 'true');
        assert.equal(els.hoursShowMore.querySelector('.show-more-arrow').textContent, '▾', 'the arrow is turned by CSS, not rewritten');
        toggleHoursExtra();
        assert.equal(els.hoursExtra.classList.contains('open'), false);
        assert.equal(els.hoursShowMore.attrs['aria-expanded'], 'false');
        assert.equal(els.hoursShowMore.querySelector('.show-more-arrow').textContent, '▾');
    });
    test('a programmatic set (loadPeriodData over saved extras) says "expanded" too, and is idempotent', () => {
        setDisclosure('hoursShowMore', 'hoursExtra', true);
        setDisclosure('hoursShowMore', 'hoursExtra', true);
        assert.equal(els.hoursExtra.classList.contains('open'), true);
        assert.equal(els.hoursShowMore.attrs['aria-expanded'], 'true');
    });
    test('the HPP details: the label says what the next press does', () => {
        toggleHppNote();
        assert.equal(els.hppToggleBtnLabel.textContent, 'Hide calculation details ');
        assert.equal(els.hppToggleBtn.attrs['aria-expanded'], 'true');
        assert.equal(els.hppToggleBtn.querySelector('.hpp-toggle-arrow').textContent, '▾');
        toggleHppNote();
        assert.equal(els.hppToggleBtnLabel.textContent, 'How is this calculated? ');
    });
    test('the full breakdown and the disclaimer', () => {
        toggleBD();
        assert.equal(els.bdBody.classList.contains('open'), true);
        assert.equal(els.bdBtn.attrs['aria-expanded'], 'true');
        toggleDisclaimer();
        assert.equal(els.disclaimerExtra.classList.contains('open'), true);
        assert.equal(els.disclaimerToggleLabel.textContent, 'Less');
        assert.equal(els.disclaimerToggle.attrs['aria-expanded'], 'true');
    });
    test('the back-pay breakdown opens to its rendered height and clears it on close', () => {
        toggleBpBreakdown();
        assert.equal(els.backPayRows.classList.contains('open'), true);
        assert.equal(els.bpBreakdownBtn.attrs['aria-expanded'], 'true');
        assert.equal(els.backPayRows.style.maxHeight, '240px', 'past the CSS cap, so a long breakdown is not cut off');
        // The window is resized with it open: the rows rewrap, and the first height clipped the last of them.
        els.backPayRows.scrollHeight = 258;
        onResize?.();
        assert.equal(els.backPayRows.style.maxHeight, '258px', 'still the height of the old width');
        toggleBpBreakdown();
        assert.equal(els.bpBreakdownBtn.attrs['aria-expanded'], 'false');
        assert.equal(els.backPayRows.style.maxHeight, '', 'cleared, so it animates shut');
        assert.equal(onResize, null, 'a closed panel is still measured');
    });
    test('the payslip check\'s extra lines: `hidden` and aria-expanded together', () => {
        els.actualMoreBtn.setAttribute('aria-expanded', 'false');
        toggleActualMore();
        assert.equal(els.actualMoreWrap.hidden, false);
        assert.equal(els.actualMoreBtn.attrs['aria-expanded'], 'true');
        toggleActualMore();
        assert.equal(els.actualMoreWrap.hidden, true);
        assert.equal(els.actualMoreBtn.attrs['aria-expanded'], 'false');
    });
    test('a missing element is a no-op, never a throw', () => {
        els = {};
        assert.doesNotThrow(() => { setDisclosure('x', 'y', true); toggleBD(); toggleHoursExtra(); });
    });
});
