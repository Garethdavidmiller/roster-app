// @ts-check
// @lane unit
/**
 * admin-week-head.test.mjs — Admin's week heading, as admin.html draws it and admin-week-head.js keeps it.
 *
 * Since Admin's move to Satin only the page's MARKUP carries what Satin's dress used to
 * add at run time — the week's quiet line, "Back to this week" by name, the bulk bar's folding title — and
 * admin-week-head.js decides only what depends on the screen. What this holds, on the real markup in a real DOM:
 *   1. the quiet line holds the member's select, then the way back to now, named by the words it shows (WCAG 2.5.3);
 *   2. "Apply to multiple days at once" is a button that opens and folds its panel: folded on every screen when the
 *      page opens, opened by a day's tick, and each press says which (`aria-expanded`).
 * How either LOOKS, and the one-line fit that needs a layout, are e2e/satin-pages.spec.js's.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom } from './fake-dom.mjs';
import { foldBulkBar } from '../admin-week-head.js';

const HTML = readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
/** admin.html's own <main>, whole. */
const MAIN = /<main[\s\S]*?<\/main>/.exec(HTML)?.[0] ?? '';

/** The page's main in a real DOM, on a window `wide` pixels across as far as `matchMedia` is asked. @param {number} wide */
function page(wide) {
    const { document, window } = domFrom(MAIN);
    /** @type {any} */ (window).matchMedia = (/** @type {string} */ q) => ({ matches: wide >= Number(/min-width:\s*(\d+)px/.exec(q)?.[1] ?? Infinity) });
    return { document, window };
}

test('premise: admin.html\'s main is read whole', () => {
    assert.ok(MAIN.includes('id="bulkBar"') && MAIN.includes('class="week-nav"'));
});

test('the week\'s quiet line holds who, then the way back to now, named by what it shows', () => {
    const { document } = page(390);
    const sub = document.querySelector('.week-nav > .sp-sub');
    assert.ok(sub, 'the quiet line is in the week\'s navigation');
    assert.deepEqual([...sub.children].map(c => c.id), ['fieldMember', 'thisWeekBtn'],
        'the select (select-sheet.js draws its picker before it), then the way back');
    assert.equal(document.getElementById('thisWeekBtn')?.getAttribute('aria-label'), 'Back to this week');
    assert.equal(document.getElementById('fieldMember')?.getAttribute('aria-label'), 'Staff member',
        'the select names itself: the Staff member bar that held its <label> went at Satin 2.9, and its picker names itself');
});

// Folded on every screen (owner, 20 Dec 2026: open on a phone, it took 290px of the first screen), and its title opens it.
for (const [screen, wide] of /** @type {const} */ ([['a computer', 1280], ['a phone', 390]])) {
    test(`on ${screen} the bulk bar opens folded, and its title opens it`, () => {
        const { document, window } = page(wide);
        const bar = /** @type {HTMLElement} */ (document.getElementById('bulkBar'));
        const btn = /** @type {HTMLButtonElement} */ (document.getElementById('bulkBarToggle'));
        assert.equal(btn.tagName, 'BUTTON');
        assert.equal(btn.getAttribute('type'), 'button', 'never a submit');
        foldBulkBar(window);
        assert.ok(bar.classList.contains('sp-folded'));
        assert.equal(btn.getAttribute('aria-expanded'), 'false');
        btn.click();
        assert.ok(!bar.classList.contains('sp-folded'));
        assert.equal(btn.getAttribute('aria-expanded'), 'true');
        btn.click();
        assert.ok(bar.classList.contains('sp-folded'), 'and folds it again');
        assert.equal(btn.getAttribute('aria-expanded'), 'false');
    });
}

test('ticking a day in the week opens the bulk bar — the tick is its first step — and an untick never folds it', () => {
    const { document, window } = page(390);
    foldBulkBar(window);
    const bar = /** @type {HTMLElement} */ (document.getElementById('bulkBar'));
    const tick = (/** @type {string} */ cls, /** @type {boolean} */ on) => {
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.className = cls; cb.checked = on;
        document.body.append(cb);
        cb.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    tick('other-rdw-cb', true);
    assert.ok(bar.classList.contains('sp-folded'), 'another tick box on the page does not open it');
    tick('day-cb', false);
    assert.ok(bar.classList.contains('sp-folded'), 'an untick does not open it');
    tick('day-cb', true);
    assert.ok(!bar.classList.contains('sp-folded'), 'a day ticked opens it');
    assert.equal(document.getElementById('bulkBarToggle')?.getAttribute('aria-expanded'), 'true');
    tick('day-cb', false);
    assert.ok(!bar.classList.contains('sp-folded'), 'and unticking it leaves it open');
});

test('a tick that opens the bar keeps its own day under the finger, all of it on the screen; one ticked with the bar already open moves nothing', () => {
    // The bar opens ABOVE the week: on a 1280 × 650 laptop the ticked day went 189px down, off the foot of the window.
    const { document, window } = page(1280), w = /** @type {any} */ (window);
    let frames = 0;
    w.requestAnimationFrame = (/** @type {() => void} */ f) => { frames++; f(); return 1; };
    foldBulkBar(window);
    const row = document.createElement('div'), cb = document.createElement('input');
    row.className = 'day-row'; cb.type = 'checkbox'; cb.className = 'day-cb';
    row.append(cb); document.body.append(row);
    /** @type {any[]} */ const asked = [];
    row.scrollIntoView = (/** @type {any} */ how) => { asked.push(how); };
    // The day stands at 318px, and the bar opening pushes it to 570 (a 360px phone, measured).
    row.getBoundingClientRect = () => /** @type {any} */ ({ top: document.getElementById('bulkBar')?.classList.contains('sp-folded') ? 318 : 570 });
    /** @type {any[]} */ const moved = [];
    w.scrollBy = (/** @type {any} */ how) => { moved.push(how); assert.equal(asked.length, 0, 'held first, then shown whole'); };
    const tick = (/** @type {boolean} */ on) => { cb.checked = on; cb.dispatchEvent(new window.Event('change', { bubbles: true })); };
    tick(true);
    assert.deepEqual(moved, [{ top: 252, behavior: 'instant' }], 'the page did not follow the day by as much as it moved');
    assert.equal(asked.length, 1);
    assert.equal(asked[0].block, 'nearest', 'no further than it must');
    assert.deepEqual([asked[0].behavior, frames], ['instant', 1], 'the days went on moving after the tick, under the next one');
    tick(false); tick(true);
    assert.deepEqual([asked.length, moved.length], [1, 1], 'the bar was open already: nothing moved, so nothing is moved back');
});
