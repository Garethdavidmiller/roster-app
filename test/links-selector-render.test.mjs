// @lane unit
/**
 * links-selector-render.test.mjs — the Links Selector's drawing (links-selector-render.js), on a real parsed page
 * (fake-dom.mjs): what a month, the side-by-side table and the Year put on screen for a proposal, and what each says
 * aloud. The rules under them are links-selector-core.test.mjs's; the browser's own layout is e2e/links-selector.spec.js.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/links-selector-render.test.mjs
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';
import { withExampleStart } from '../test-fixtures/new-link-start.mjs';

// The Firebase client pulls the SDK from gstatic, which cannot load in Node; nothing drawn here reads or signs in. Every
// name it and the session module export is stood in for, so an importer of any of them links.
const exported = (/** @type {string} */ file) => {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const declared = [...src.matchAll(/^export (?:async )?(?:function\*? ?|const |let |class )(\w+)/gm)].map(m => m[1]);
    const listed = [...src.matchAll(/^export \{([^}]*)\}/gm)].flatMap(m => m[1].replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '')
        .split(',').map(x => x.trim().split(/\s+as\s+/).pop() ?? '').filter(x => /^\w+$/.test(x)));
    return [...new Set([...declared, ...listed])];
};
for (const file of ['firebase-client.js', 'session.js']) {
    mock.module(`../${file}`, { namedExports: Object.fromEntries(exported(file).map(n => [n, /Ready$/.test(n) ? Promise.resolve() : () => null])) });
}

mock.module('../newlink-config.js', { namedExports: await withExampleStart() });   // the drawing, not the day
const { document, window } = domFrom('');
installDom(document, window);
const { buildSelectorMonth, buildSelectorTable, buildSelectorYear } = await import('../links-selector-render.js');
const { dayOn, rosterDayOn, isCoverLine, totalsWords } = await import('../links-selector-core.js');
const { PROPOSALS, proposalDisplayName } = await import('../newlink-proposals.js');
const { teamMembers } = await import('../roster-data.js');

const v6 = /** @type {any} */ (PROPOSALS.find(p => p.code === 'MB-26-V6'));
/** A member whose January 2027 has a roster before the 17th: the page draws it, quietly, on those days. */
const member = /** @type {any} */ (teamMembers.find(m => !m.hidden && !m.managerOnly && !m.otherStaff && m.rosterType === 'main'));

test('a month before the link starts: no proposal day, the reader\'s own day said and shown quietly, and a stop for the keys', () => {
    const month = buildSelectorMonth(v6, 'Balanced V6', 7, 2027, 0, { today: new Date(2026, 10, 27), mine: member });
    const before = [...month.querySelectorAll('.calendar-day.selector-blank')];
    assert.equal(before.length, 16, '1 to 16 January');
    for (const cell of before) {
        const d = Number(cell.getAttribute('data-blank-day'));
        assert.equal(cell.getAttribute('role'), 'img');
        assert.equal(cell.getAttribute('tabindex'), '-1', 'a stop for the arrow keys, not a Tab stop');
        assert.equal(cell.getAttribute('data-detail-day'), null, 'opens no day panel');
        const shift = rosterDayOn(member, new Date(2027, 0, d)).shift;
        assert.match(/** @type {string} */ (cell.getAttribute('aria-label')), /before the new link starts · your roster today: /, `${d} January`);
        // drawn quietly: its times, or the Calendar's own short word for a day with none
        const shown = [...cell.querySelectorAll('.selector-was-line')].map(l => l.getAttribute('data-t')).join('');
        if (/^\d\d:\d\d-\d\d:\d\d$/.test(shift)) assert.equal(shown, shift.replace('-', ''), `${d} January: its times`);
        else assert.ok(shown && !/\d/.test(shown), `${d} January: a word, not a time`);
    }
    // a reader with no roster line: the date alone
    const bare = buildSelectorMonth(v6, 'Balanced V6', 7, 2027, 0, { today: new Date(2026, 10, 27) });
    assert.equal(bare.querySelectorAll('.selector-was-time').length, 0);
});

test('a month after the start: every day the proposal\'s own, with its week and words for the day panel', () => {
    const month = buildSelectorMonth(v6, 'Balanced V6', 3, 2027, 1, { today: new Date(2026, 10, 27) });
    const days = [...month.querySelectorAll('.calendar-day[role="button"]')];
    assert.equal(days.length, 28);
    days.forEach((cell, i) => {
        const want = /** @type {any} */ (dayOn(v6, 3, new Date(2027, 1, i + 1)));
        assert.equal(cell.getAttribute('data-detail-shift-value'), want.shift, `${i + 1} February`);
        assert.equal(cell.getAttribute('data-detail-week'), `Week ${want.line}`);
        assert.equal(cell.getAttribute('data-detail-who'), 'Balanced V6');
    });
    assert.equal(month.getAttribute('data-selector-month'), '2027-02', 'the address\'s spelling of the month');
    assert.match(/** @type {string} */ (month.querySelector('.sel-totals-head')?.textContent), /^February in total · starting on Week 3$/);
});

test('every word put on the page is escaped: a proposal named with markup draws as text', () => {
    const named = '<img src=x onerror=1>';
    const table = buildSelectorTable([{ name: named, kind: 'proposal', chosen: true, dayAt: (d) => dayOn(v6, 2, d), isCover: (n) => isCoverLine(v6, n) }],
        2, 2027, 1, { today: new Date(2026, 10, 27), caption: named, weeksOf: named });
    assert.equal(table.querySelectorAll('img').length, 0);
    assert.ok((table.querySelector('thead .cmp-col')?.textContent ?? '').includes(named));
    assert.ok((table.querySelector('caption')?.textContent ?? '').startsWith(named));
});

test('the table\'s heading names whose weeks they are, and a day carries its holiday mark', () => {
    const cols = /** @type {any[]} */ ([{ name: 'Your roster today', kind: 'mine', member, dayAt: (/** @type {Date} */ d) => rosterDayOn(member, d) },
        { name: 'Balanced V6', kind: 'proposal', chosen: true, dayAt: (/** @type {Date} */ d) => dayOn(v6, 2, d) }]);
    const mine = buildSelectorTable(cols, 2, 2027, 1, { today: new Date(2026, 10, 27), caption: 'x', weeksOf: proposalDisplayName(v6) });
    assert.match(/** @type {string} */ (mine.querySelector('.week-info-text')?.textContent), /^Balanced V6 weeks \d/);
    // a row per day, and the "before" row folded into one in January
    assert.equal(mine.querySelectorAll('tbody:not(.cmp-totals) tr:not(.cmp-week)').length, 28);
    const jan = buildSelectorTable(cols, 2, 2027, 0, { today: new Date(2026, 10, 27), caption: 'x', weeksOf: 'Balanced V6' });
    assert.equal(jan.querySelectorAll('tr.cmp-before').length, 1);
    // the month's holiday marks, which no lane read (test audit, 22 Dec 2026): Good Friday and Easter Monday, and Easter Sunday between
    const march = buildSelectorTable(cols, 2, 2027, 2, { today: new Date(2026, 10, 27), caption: 'x', weeksOf: 'Balanced V6' }).innerHTML;
    assert.deepEqual([', bank holiday</span>', ', Easter Sunday</span>', ', Christmas Day</span>'].map(mark => march.split(mark).length - 1), [2, 1, 0]);
});

test('a member\'s fixed early or late is drawn, said and counted as on their Calendar', () => {
    const fixed = { ...member, permanentShift: 'early' };
    const late = (/** @type {Date} */ d) => ({ blank: false, shift: '14:00-22:00', line: 0, christmasLeave: false });
    const table = buildSelectorTable([{ name: 'Your roster today', kind: 'mine', member: fixed, dayAt: late }], 2, 2027, 1,
        { today: new Date(2026, 10, 27), caption: 'x', weeksOf: 'Balanced V6' });
    const mon = /** @type {Element} */ (table.querySelectorAll('tbody:not(.cmp-totals) tr:not(.cmp-week)')[0].querySelector('td'));
    assert.ok(mon.classList.contains('tv-early'), 'drawn as an early');
    // February 2027's 24 days that are not Sundays: every one an early, and none a late (a Sunday is counted apart).
    assert.equal(Number(table.querySelector('tr.cmp-total--early td')?.textContent), 24, 'counted as earlies, every one');
    assert.equal(table.querySelector('tr.cmp-total--late td')?.textContent ?? '0', '0', 'and never as a late');
});

test('a night turn is counted as a night, in a row of its own beside the new link\'s none', () => {
    // No proposal has a night, so nothing drew this row or counted into it, and a roster that works nights is exactly the
    // reader With mine is for: turning the count's test round (`kind !== 'night-shift'`) passed every lane (gap check, 22 Dec
    // 2026). A made-up roster, never a colleague's: February 2027's 20 weekdays each a night, its weekends rest.
    const nights = (/** @type {Date} */ d) => ({ blank: false, shift: d.getDay() === 0 || d.getDay() === 6 ? 'RD' : '22:30-07:00', line: 0, christmasLeave: false });
    const table = buildSelectorTable(/** @type {any[]} */ ([{ name: 'Your roster today', kind: 'mine', dayAt: nights },
        { name: 'Balanced V6', kind: 'proposal', chosen: true, dayAt: (/** @type {Date} */ d) => dayOn(v6, 2, d) }]),
    2, 2027, 1, { today: new Date(2026, 10, 27), caption: 'x', weeksOf: 'Balanced V6' });
    const row = (/** @type {string} */ key) => [...table.querySelectorAll(`tr.cmp-total--${key} td`)].map(td => td.textContent);
    assert.deepEqual(row('night'), ['20', '0'], 'the roster\'s 20 nights, and the new link\'s none, side by side');
    assert.equal(row('rest')[0], '8', 'its eight weekend days are its rest days');
    assert.deepEqual([row('early')[0], row('late')[0]], ['0', '0'], 'and a night is neither an early nor a late');
    assert.equal(table.querySelectorAll('td.tv-night[aria-label^="Your roster today: "]').length, 20, 'each drawn as a night');
});

test('a tap opens a day of the new link and nothing else: not a weekday\'s name, a neighbouring month\'s day or a day before the start', () => {
    // The grid's one click listener decides what a tap is on. With its first test turned round (`!cell && …`) a tap on a
    // weekday's name threw in the listener and a neighbouring month's day was handed to the day panel, and every lane
    // passed (gap check, 22 Dec 2026). January 2027: fillers before Friday the 1st, 1 to 16 before the start, 17 to 31 the link's.
    /** @type {Array<string|null>} */
    const opened = [];
    const month = buildSelectorMonth(v6, 'Balanced V6', 7, 2027, 0,
        { today: new Date(2026, 10, 27), mine: member, onDayDetail: (cell) => opened.push(cell.getAttribute('data-detail-day')) });
    const tap = (/** @type {Element|null|undefined} */ on) => {
        assert.ok(on, 'premise: the thing tapped is on the page');
        on.dispatchEvent(new window.Event('click', { bubbles: true }));
    };
    tap(month.querySelector('.calendar-grid .day-header'));
    tap(month.querySelector('.calendar-day.other-month .day-number'));
    tap(month.querySelector('.calendar-day.selector-blank .day-number'));
    assert.deepEqual(opened, [], 'none of the three opens the day panel');
    // …and a tap INSIDE a day of the link opens that day, whatever part of it was touched.
    tap(month.querySelectorAll('.calendar-day[role="button"]')[0].querySelector('.day-number'));
    assert.deepEqual(opened, ['Sunday 17 January 2027']);
});

test('the Year: seven days a row, today marked, a cover week\'s spare day says so, and the days before the start blank', () => {
    const year = buildSelectorYear(v6, 1, 2027, { today: new Date(2027, 2, 10), firstMonth: 0, lastMonth: 11 });
    for (const row of year.querySelectorAll('.yr-grid tbody tr')) assert.equal(row.children.length, 7);
    assert.equal(year.querySelectorAll('.yr-day.yr-today').length, 1);
    assert.equal(year.querySelectorAll('.yr-day.yr-blank').length, 16);
    const spare = year.querySelector('.yr-day.tv-spare');
    assert.ok(spare, 'premise: week 1 is a cover week');
    assert.match(/** @type {string} */ (spare.getAttribute('aria-label')), /: Spare, a cover week$/);
    assert.equal(year.querySelectorAll('.yr-open').length, 12, 'each month\'s name opens it');
});

test('every count the totals can show has its ink on paper as on screen — a night and Christmas leave printed plain black', () => {
    const css = readFileSync(new URL('../links-selector.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    let paper = '', screenCss = '';   // the sheet has several `@media print` blocks: gather them, and what is left
    for (let i = 0; i < css.length;) {
        const at = css.indexOf('@media print', i); if (at < 0) { screenCss += css.slice(i); break; }
        let end = css.indexOf('{', at) + 1; for (let depth = 1; depth; end++) depth += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
        screenCss += css.slice(i, at); paper += css.slice(css.indexOf('{', at) + 1, end - 1); i = end;
    }
    /** @param {string} sheet @param {string} key the --ink a rule for this count sets, or none */
    const ink = (sheet, key) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(m => new RegExp(`\\.sel-total--${key}(?![\\w-])`).test(m[1])).map(m => /--ink:\s*([^;]+);/.exec(m[2])?.[1]).filter(Boolean).at(-1);
    const kinds = totalsWords(/** @type {any} */ (new Proxy({}, { get: () => 1 }))).map(t => t.key);
    assert.ok(kinds.includes('night') && kinds.includes('christmasLeave') && paper && screenCss, 'premise: the counts that show only when there are some');
    for (const key of kinds) {
        assert.ok(ink(paper, key), `${key} has no ink on paper`);
        const screen = ink(screenCss, key);
        if (screen) assert.equal(ink(paper, key), screen, `${key} prints in another ink`);
    }
});
