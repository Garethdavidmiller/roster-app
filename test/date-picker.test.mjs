// @lane hygiene
// date-picker.js: the pure `monthCells`, and the picker itself on a page of fields — which day may be chosen, and what
// choosing one writes and says. How it is drawn and dragged is the browser lanes' (picker-sheets.spec.js).

import { test, describe, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

// overlay.js registers a popstate listener as it loads, so the globals are stubbed before a dynamic import.
global.window  = { addEventListener: () => {}, removeEventListener: () => {}, matchMedia: () => ({ matches: false }) };
global.history = { pushState: () => {}, back: () => {} };
global.document = { addEventListener: () => {} };

const { monthCells, openDatePicker, initDatePickers } = await import('../date-picker.js');

test('monthCells — January 2026 (starts Thursday → 4 blanks, 31 days)', () => {
    const cells = monthCells(2026, 0);
    const leading = cells.findIndex(c => c !== null);
    assert.equal(leading, 4, 'Thursday start → 4 leading nulls (Sunday-first)');
    assert.equal(cells.slice(0, 4).every(c => c === null), true);
    assert.equal(cells[4], '2026-01-01');
    assert.equal(cells[cells.length - 1], '2026-01-31');
    assert.equal(cells.length, 4 + 31);
});

test('monthCells — February 2026 (starts Sunday → no blanks, 28 days, non-leap)', () => {
    const cells = monthCells(2026, 1);
    assert.equal(cells.filter(c => c === null).length, 0);
    assert.equal(cells.filter(c => c !== null).length, 28);
    assert.equal(cells[0], '2026-02-01');
    assert.equal(cells[cells.length - 1], '2026-02-28');
});

test('monthCells — a Monday-start month has one leading blank', () => {
    // June 2026: 1 June 2026 is a Monday.
    const cells = monthCells(2026, 5);
    assert.equal(cells[0], null);
    assert.equal(cells[1], '2026-06-01');
    assert.equal(cells.filter(c => c !== null).length, 30);
});

test('monthCells — leap February 2028 has 29 days', () => {
    const cells = monthCells(2028, 1).filter(c => c !== null);
    assert.equal(cells.length, 29);
    assert.equal(cells[28], '2028-02-29');
});

// SUNDAY-FIRST, EVERY PICKER (22 Dec 2026): a grid ROW is a roster week. The date fields alone were Monday-first.
test('monthCells — every day sits in its own weekday’s column, Sunday first, for a whole year', () => {
    for (let m = 0; m < 12; m++) monthCells(2026, m).forEach((iso, i) => {
        if (iso) assert.equal(new Date(`${iso}T12:00:00`).getDay(), i % 7, `${iso} is in the wrong column`);
    });
});

// Every one of these lines could be deleted with the unit suites green (whole-app check, 27 Dec 2026): the picker sets the
// week a roster is saved to, the day a Huddle is for and the week a leave change is written on.
describe('the picker on a page', () => {
    const { document: page, window: view } = domFrom('<main><input type="date" id="day" aria-label="Huddle date"><input type="date" id="week" aria-label="Week ending"></main>');
    installDom(page, view);
    const g = /** @type {any} */ (globalThis);
    g.window = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: true }), scrollY: 0, scrollTo() {} };   // less movement: a close is at once
    g.requestAnimationFrame = (/** @type {Function} */ fn) => fn();
    g.getComputedStyle ??= () => ({ zIndex: 'auto', getPropertyValue: () => '' });
    g.CustomEvent ??= /** @type {any} */ (view).CustomEvent;
    const field = (/** @type {string} */ id) => /** @type {any} */ (page.getElementById(id));
    const $ = (/** @type {string} */ sel) => /** @type {any} */ (page.querySelector(`#datePickerLightbox ${sel}`));
    const days = () => /** @type {any[]} */ ([...page.querySelectorAll('#dpGrid .dp-day')]);
    const cell = (/** @type {string} */ iso) => $(`.dp-day[data-iso="${iso}"]`);
    const shown = () => page.getElementById('datePickerLightbox')?.classList.contains('visible') ?? false;
    const key = (/** @type {any} */ el, /** @type {string} */ k) => el.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true, cancelable: true }), { key: k }));
    /** @type {string[]} */ let heard = [];
    let snapTo = '';   // the page's own say, wired before the picker: the roster's week ending moves on to its Saturday
    field('day').addEventListener('change', () => { if (snapTo) field('day').value = snapTo; });
    for (const id of ['day', 'week']) for (const type of ['input', 'change']) field(id).addEventListener(type, () => heard.push(`${type} ${field(id).value} ${shown() ? 'open' : 'shut'}`));
    initDatePickers(['day', 'week', 'not-on-this-page'], { shortMonth: true });
    const trigger = (/** @type {string} */ id) => /** @type {any} */ (field(id).nextElementSibling);
    /** Open it on a field at noon on Sun 27 Dec 2026. @param {string} id @param {Record<string, any>} o @param {{ title?: string, week?: boolean }} [how] */
    const open = (id, o, how) => {
        mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 27, 12) });
        if (shown()) $('.dp-close').click();
        delete field(id).dataset.dpQuick;
        Object.assign(field(id), { min: '', max: '', disabled: false, value: '' }, o);
        heard = [];
        openDatePicker(field(id), how);
    };
    afterEach(() => { if (shown()) $('.dp-close').click(); mock.timers.reset(); });

    test('a day chosen is written, the picker goes, and only then is the page told; the button shows what the page made of it', () => {
        open('day', { value: '2026-12-24' });
        assert.equal($('.dp-sel').dataset.iso, '2026-12-24', 'it opens on the day the field holds');
        snapTo = '2026-12-26';
        cell('2026-12-23').click();
        snapTo = '';
        assert.deepEqual(heard, ['input 2026-12-23 shut', 'change 2026-12-26 shut']);
        assert.equal(trigger('day').textContent, 'Sat 26 Dec 2026');
        assert.equal(trigger('day').getAttribute('aria-label'), 'Huddle date: Sat 26 Dec 2026. Change.');
    });

    test('a field with no aria-label is called by the words of its label, on the button and at the top of the picker', () => {
        page.querySelector('main').insertAdjacentHTML('beforeend', '<label for="from">From</label><input type="date" id="from">');
        const input = page.getElementById('from');
        Object.defineProperty(input, 'labels', { value: [page.querySelector('label[for="from"]')] });   // linkedom has no `labels`
        initDatePickers(['from']);
        assert.equal(trigger('from').getAttribute('aria-label'), 'From: no date chosen. Change.');
        trigger('from').click();
        assert.equal($('.dp-title').textContent, 'From');
        $('.lb-close').click();
    });

    test('a date alone on its button is in full, year and all — the owner\'s decision (22 Nov 2026), so ask before shortening it', () => {
        page.querySelector('main').insertAdjacentHTML('beforeend', '<input type="date" id="full" aria-label="Day" value="2026-12-24">');
        initDatePickers(['full']);
        assert.equal(trigger('full').textContent, 'Thu 24 December 2026');
    });

    test('a day outside the field\'s dates is never written: not by a tap, a quick choice or a key', () => {
        open('day', { value: '2026-12-26', min: '2026-12-25', max: '2026-12-26' });
        assert.deepEqual(days().filter(d => !d.classList.contains('dp-off')).map(d => d.dataset.iso), ['2026-12-25', '2026-12-26']);
        cell('2026-12-24').click(); cell('2026-12-27').click();
        assert.deepEqual([...page.querySelectorAll('#dpQuick button')].map(b => [b.textContent, /** @type {any} */ (b).hasAttribute('disabled')]), [['Today', true], ['Yesterday', false]]);
        for (const k of ['ArrowRight', 'ArrowDown', 'PageDown', 'PageUp']) { key(cell('2026-12-26'), k); assert.equal($('#dpMonth').textContent, 'December 2026', k); }
        assert.deepEqual([shown(), heard, field('day').value], [true, [], '2026-12-26']);
        key(cell('2026-12-26'), 'ArrowLeft');
        assert.equal(/** @type {any} */ (page.activeElement).dataset.iso, '2026-12-25', 'a key still moves to a day that may be chosen');
    });

    test('› from December is January of the next year, and ‹ from January is December of the last', () => {
        open('day', { value: '2026-12-31' });
        $('#dpNext').click();
        assert.deepEqual([$('#dpMonth').textContent, days()[0].dataset.iso], ['January 2027', '2027-01-01']);
        $('#dpPrev').click(); $('#dpPrev').click();
        assert.equal($('#dpMonth').textContent, 'November 2026');
        open('day', { value: '2027-01-02' });
        $('#dpPrev').click();
        assert.equal($('#dpMonth').textContent, 'December 2026');
        key(cell('2026-12-31'), 'ArrowRight');
        assert.equal(/** @type {any} */ (page.activeElement).dataset.iso, '2027-01-01');
    });

    test('the quick choices are the field\'s: Tomorrow where it stops there, Yesterday elsewhere, weeks for a week, none where its own rule decides', () => {
        const quick = () => [...page.querySelectorAll('#dpQuick button')].map(b => `${b.textContent} ${/** @type {any} */ (b).dataset.iso}`);
        open('day', { max: '2026-12-28' });
        assert.deepEqual(quick(), ['Today 2026-12-27', 'Tomorrow 2026-12-28']);
        open('day', {});
        assert.deepEqual(quick(), ['Today 2026-12-27', 'Yesterday 2026-12-26']);
        open('week', { value: '2026-12-23' }, { week: true, title: 'Jump to a week' });
        assert.deepEqual(quick(), ['This week 2026-12-27', 'Next week 2027-01-03']);
        assert.deepEqual(days().filter(d => d.classList.contains('dp-inweek')).map(d => d.dataset.iso.slice(8)), ['20', '21', '22', '23', '24', '25', '26'], 'Sunday to Saturday');
        assert.equal($('#dpTitle').textContent, 'Jump to a week');
        field('week').dataset.dpQuick = 'none';
        $('.dp-close').click(); heard = []; openDatePicker(field('week'));
        assert.deepEqual([quick(), $('#dpQuick').hidden], [[], true]);
    });

    test('a locked field is not opened, and one that is asks the page for today\'s limits first', () => {
        open('day', { value: '2026-12-26', disabled: true });
        assert.equal(shown(), false);
        field('day').addEventListener('date-picker-opening', () => { field('day').max = '2026-12-27'; }, { once: true });
        open('day', { value: '2026-12-26' });
        assert.equal(cell('2026-12-28').classList.contains('dp-off'), true, 'a page left open overnight still offered yesterday\'s last day');
        field('day').value = '2026-12-25';
        field('day').dispatchEvent(new Event('date-refreshed'));
        assert.deepEqual([trigger('day').textContent, trigger('day').hasAttribute('disabled')], ['Fri 25 Dec 2026', false]);
        field('day').disabled = true;
        field('day').dispatchEvent(new Event('date-refreshed'));
        assert.equal(trigger('day').hasAttribute('disabled'), true, 'its button still looks as if it can be changed');
    });
});
