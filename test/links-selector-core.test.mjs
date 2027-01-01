// @ts-check
// @lane unit
/**
 * links-selector-core.test.mjs — the Links Selector's rules (links-selector-core.js).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/links-selector-core.test.mjs
 *
 * The page puts the new link on DATES, so the one thing it must never get wrong is which line a date falls on: a week off
 * by one would show a colleague somebody else's line and call it theirs. These pin the rotation against every proposal's
 * own grid (the rules serve any design), the blank days before the start, Christmas, and a choice from the address or
 * the device that names nothing.
 */
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getBaseShift, CONFIG } from '../roster-data.js';
import { START_DAY as REAL_START } from '../newlink-config.js?real';
import { withExampleStart } from '../test-fixtures/new-link-start.mjs';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { PROPOSALS, proposalDisplayName, DAYS, ROTATING_LINES } from '../newlink-proposals.js';
import { formatISO } from '../date-format.js';

// The arithmetic, on an example start: the real day is a setting, and moving it is not a fault here.
const provisional = mock.module('../newlink-config.js', { namedExports: await withExampleStart() });
const { START_DAY, chosenProposal, refusalWords } = await import('../newlink-config.js');
const { FIRST_MONTH, LAST_MONTH, startDate, lineOn, dayOn, isCoverLine, lineOptions,
    monthLines, inRange, openingMonth, stepMonth, initialChoice, choiceQuery, MONTH_PARAM, monthParam, parseMonthParam, shiftTypesInMonth, hasBlankDays, ignoredWords,
    tableRows, VIEW_PARAM, MINE_VIEW, MONTH_VIEW, YEAR_VIEW, rosterDayOn, mineName, shiftTypesInYear,
    countedDates, dayTotals, totalsWords, totalsRows, WEEK_WHY, preferenceAsk } = await import('../links-selector-core.js');

const day = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => new Date(y, m - 1, d);
/** The new link, as the page reads it. */
const WON = chosenProposal();
/** A count of proposals typed in words: the shortlist is PROPOSALS, so no page's words may say how many. */
const NUMBER = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:other\s+)?proposals?\b/i;
/** Every word of the ? panel, written as it opens. @param {any} tips */
const tipWords = (tips) => tips.selector.sections.flatMap((/** @type {any} */ s) => s.items).map((/** @type {any} */ i) => i.html).join(' ');

test('the start is a Sunday, the one setting the New CEA Link page reads too', () => {
    const [y, m, d] = REAL_START.split('-').map(Number);
    assert.equal(new Date(y, m - 1, d).getDay(), 0, `${REAL_START} is not a Sunday — a link turns on a Sunday`);
    assert.equal(formatISO(startDate()), START_DAY, 'the Selector dates the link from newlink-config.js → START_DAY');
    assert.deepEqual({ ...FIRST_MONTH }, { year: startDate().getFullYear(), month: startDate().getMonth() });
    assert.deepEqual({ ...LAST_MONTH }, { year: startDate().getFullYear() + 1, month: 11 }, 'it runs to the end of the following year');
});

test('before the start a proposal has no day — never a proposal\'s shift before the link begins', () => {
    assert.equal(lineOn(7, day(2027, 1, 16)), null);
    assert.equal(lineOn(7, day(2026, 12, 25)), null);
    for (const p of PROPOSALS) assert.deepEqual(dayOn(p, 7, day(2027, 1, 16)), { blank: true });
});

test('a proposal missing a day is said loudly, never drawn as a guessed rest day', () => {
    const p = PROPOSALS[0];
    const holed = { patterns: { ...p.patterns, '7': { ...p.patterns['7'] } } };
    delete holed.patterns['7'][DAYS[day(2027, 1, 17).getDay()]];
    assert.throws(() => dayOn(holed, 7, day(2027, 1, 17)), /no value for week 7/);
});

test('the start week is the line chosen; each Sunday moves down one; after the last line, line 1', () => {
    for (let d = 17; d <= 23; d++) assert.equal(lineOn(7, day(2027, 1, d)), 7, `17–23 January is line 7 (the ${d}th)`);
    assert.equal(lineOn(7, day(2027, 1, 24)), 8);
    assert.equal(lineOn(26, day(2027, 1, 24)), 1, 'line 26 goes on to line 1');
    // a whole cycle later the line comes back
    const later = new Date(startDate().getTime());
    later.setDate(later.getDate() + 7 * ROTATING_LINES);
    assert.equal(lineOn(7, later), 7);
    // every line, every start, always 1 to 26
    for (let s = 1; s <= ROTATING_LINES; s++) for (let w = 0; w < 60; w++) {
        const d = day(2027, 1, 17 + w * 7);
        const l = /** @type {number} */ (lineOn(s, d));
        assert.ok(l >= 1 && l <= ROTATING_LINES);
        assert.equal(l, ((s - 1 + w) % ROTATING_LINES) + 1);
    }
});

test('a clock change cannot move a day onto the wrong line', () => {
    // British Summer Time starts on 28 March 2027 and ends on 31 October 2027: the Sunday after each is a new line.
    // 17 January to 28 March is 10 whole weeks, so the Saturday before is still line 10 and that Sunday is line 11.
    assert.equal(lineOn(1, day(2027, 3, 27)), 10);
    assert.equal(lineOn(1, day(2027, 3, 28)), 11, 'the clocks go forward on a Sunday that starts its own week');
    assert.equal(lineOn(1, day(2027, 4, 3)), 11, 'and the week after the change stays one line to its Saturday');
    assert.equal(lineOn(1, day(2027, 4, 4)), 12);
    // 17 January to 31 October is 41 weeks: line (41 mod 26) + 1, and the Saturday before is one line earlier.
    // These dates only bite where the clocks change: a day count by milliseconds passes in UTC and fails in London or
    // Los Angeles, so it is CI's Los Angeles lane (and any machine on British time) that holds this test's teeth.
    assert.equal(lineOn(1, day(2027, 10, 31)), (41 % 26) + 1);
    assert.equal(lineOn(1, day(2027, 10, 30)), (40 % 26) + 1);
});

test('a day is the proposal\'s own cell, read by weekday from the line it falls on', () => {
    for (const p of PROPOSALS) for (let s = 1; s <= ROTATING_LINES; s++) {
        for (let d = 17; d <= 30; d++) {
            const date = day(2027, 1, d);
            const got = /** @type {any} */ (dayOn(p, s, date));
            assert.equal(got.blank, false);
            assert.equal(got.shift, p.patterns[String(got.line)][DAYS[date.getDay()]], `${p.code} line ${s}, ${d} January`);
            assert.equal(got.christmasLeave, false);
        }
    }
});

test('Christmas: a day the proposal has you working is uncounted leave; anything else is rest; a Sunday never leave', () => {
    for (const p of PROPOSALS) for (let s = 1; s <= ROTATING_LINES; s++) {
        for (const date of [day(2027, 12, 25), day(2027, 12, 26), day(2028, 12, 25), day(2028, 12, 26)]) {
            const line = /** @type {number} */ (lineOn(s, date));
            const pattern = p.patterns[String(line)][DAYS[date.getDay()]];
            const got = /** @type {any} */ (dayOn(p, s, date));
            const due = date.getDay() !== 0 && pattern !== 'RD' && pattern !== 'SPARE';
            assert.equal(got.christmasLeave, due, `${p.code} line ${s}, ${date.toDateString()} (${pattern})`);
            assert.equal(got.shift, due ? 'AL' : 'RD');
        }
    }
    // 26 December 2027 is a Sunday: rest for everybody, whatever the line says
    assert.equal(day(2027, 12, 26).getDay(), 0);
});

test('the week picker lists every line, the cover weeks named — the spare Monday-to-Saturday lines', () => {
    for (const p of PROPOSALS) {
        const opts = lineOptions(p);
        assert.equal(opts.length, ROTATING_LINES);
        assert.deepEqual(opts.map(o => o.value), Array.from({ length: ROTATING_LINES }, (_, i) => String(i + 1)));
        for (const [i, o] of opts.entries()) {
            // the app's rule: spare Monday to Saturday, whatever the Sunday (newlink-proposals.js → isCoverWeek)
            const cover = DAYS.every(d => d === 'sun' || p.patterns[String(i + 1)][d] === 'SPARE');
            assert.equal(isCoverLine(p, i + 1), cover);
            assert.equal(o.label, cover ? `Week ${i + 1} · cover week` : `Week ${i + 1}`);
        }
    }
});

test('a month\'s header lines: January from the 17th, a wrap past line 26, nothing for a month before the start', () => {
    assert.deepEqual(monthLines(7, 2027, 0), { first: 7, last: 9 });
    assert.deepEqual(monthLines(26, 2027, 0), { first: 26, last: 2 });
    assert.equal(monthLines(7, 2026, 11), null);
    assert.deepEqual(monthLines(7, 2027, 9), { first: 17, last: 22 }, 'a month whose last week is its 31st alone');
});

test('the months the page shows, and the one it opens on', () => {
    assert.ok(inRange(2027, 0) && inRange(2028, 11));
    assert.ok(!inRange(2026, 11) && !inRange(2029, 0));
    assert.deepEqual(openingMonth(day(2026, 11, 27)), { ...FIRST_MONTH }, 'before the link: its first month');
    assert.deepEqual(openingMonth(day(2027, 6, 3)), { year: 2027, month: 5 }, 'during it: this month');
    assert.deepEqual(openingMonth(day(2030, 1, 1)), { ...LAST_MONTH }, 'after the range: its last month');
});

test('the opening choice: the address\'s line, then this device\'s, then line 1 — of the new link, and nothing guessed', () => {
    assert.deepEqual(initialChoice('', null), { line: 1, ignored: [], view: 'month', month: null });
    assert.deepEqual(initialChoice(`?proposal=${WON.code}&line=7`, null), { line: 7, ignored: [], view: 'month', month: null });
    assert.deepEqual(initialChoice('', { line: 12 }), { line: 12, ignored: [], view: 'month', month: null });
    // the address wins: a link naming a line opens that line, whatever this device kept
    assert.deepEqual(initialChoice('?line=3', { line: 12 }), { line: 3, ignored: [], view: 'month', month: null });
    // Once their week is decided it opens there, before one this device kept from trying them; an address still says what it was sent for.
    assert.deepEqual([initialChoice('', { line: 12 }, WON, 7).line, initialChoice('?line=3', { line: 12 }, WON, 7).line], [7, 3]);
    // a line that names nothing is ignored, never guessed at
    assert.deepEqual(initialChoice('?line=26', null), { line: 26, ignored: [], view: 'month', month: null }, 'the last week is a week');
    for (const bad of ['?line=0', '?line=27', '?line=7.5', '?line=-1', '?line=1e1']) assert.equal(initialChoice(bad, null).line, 1, bad);
    // what the ADDRESS named and could not be shown is reported, part by part; what this device kept never is
    assert.deepEqual(initialChoice('?proposal=XX&line=0', null).ignored, ['proposal', 'line']);
    assert.deepEqual(initialChoice('?proposal=XX&line=4', null).ignored, ['proposal']);
    assert.deepEqual(initialChoice(`?proposal=${WON.code}&line=27`, null).ignored, ['line']);
    assert.deepEqual(initialChoice('?proposal=&line=', null).ignored, ['proposal', 'line']);
    assert.deepEqual(initialChoice('', { proposal: 42, line: '12' }), { line: 12, ignored: [], view: 'month', month: null });
    assert.equal(choiceQuery(/** @type {any} */ (PROPOSALS[0]), 9), `?proposal=${PROPOSALS[0].code}&line=9`);
});

test('the key\'s month: the kinds of day drawn, read through dayOn, and the blank days before the start', () => {
    // every month in range, every proposal and line: the types are exactly the kinds of day the grid draws
    for (const p of PROPOSALS) for (const line of [1, 2, 7, 12, 26]) for (let n = 0; n < 24; n++) {   // 12: October 2027's one spare day is the 31st
        const year = 2027 + Math.floor(n / 12), month = n % 12;
        const want = new Set();
        for (let d = 1; d <= new Date(year, month + 1, 0).getDate(); d++) {
            const day = /** @type {any} */ (dayOn(p, line, new Date(year, month, d)));
            if (!day.blank && (day.shift === 'SPARE' || day.shift === 'AL')) want.add(day.shift);
        }
        assert.deepEqual([...shiftTypesInMonth(p, line, year, month)].sort(), [...want].sort(), `${p.code} line ${line}, ${year}-${month + 1}`);
    }
    // line 1 is a cover week from the start, so January has spare days and February (lines 3 to 7) depends on the line
    assert.ok(shiftTypesInMonth(PROPOSALS[0], 1, 2027, 0).has('SPARE'));
    // AL only ever at Christmas
    for (const p of PROPOSALS) for (let m = 0; m < 11; m++) assert.ok(!shiftTypesInMonth(p, 3, 2027, m).has('AL'));
    // blank days: January 2027 only
    assert.equal(hasBlankDays(2027, 0), true);
    assert.equal(hasBlankDays(2027, 1), false);
    assert.equal(hasBlankDays(2028, 0), false);
});

test('a shared link that named nothing here says so, and what is shown instead', () => {
    assert.equal(ignoredWords([], 'Balanced V6', 1), '');
    // another proposal was most likely sent before the vote: the one shown is the new link, never "isn't on the shortlist"
    assert.equal(ignoredWords(['proposal'], 'Balanced V6', 7), 'The address you opened names another proposal. Balanced V6 was chosen as the new link, so this shows it.');
    assert.equal(ignoredWords(['proposal', 'line'], 'Balanced V6', 1), 'The address you opened names another proposal. Balanced V6 was chosen as the new link, so this shows it, from week 1.');
    assert.match(ignoredWords(['line'], 'Balanced V6', 1), new RegExp(`names a week that isn’t one of the ${ROTATING_LINES}, so this shows week 1\\.$`));
    // "the address", never "the link": on this page a link is the roster
    for (const ig of [['proposal'], ['line'], ['view'], ['proposal', 'line', 'view']]) {
        assert.match(ignoredWords(/** @type {any} */ (ig), 'Balanced V6', 1), /^The address you opened /, ig.join('+'));
        assert.doesNotMatch(ignoredWords(/** @type {any} */ (ig), 'Balanced V6', 1), /shortlist/, ig.join('+'));
    }
    // a view it cannot show opens the month, and says so — alone, or after whatever else it says
    assert.equal(ignoredWords(['view'], 'Balanced V6', 1), 'The address you opened asks for a view that isn’t here for you, so this shows the month.');
    assert.match(ignoredWords(['line', 'view'], 'Balanced V6', 1), /so this shows week 1\. It shows the month, not the view the address asked for\.$/);
});

test('the refusal card, on this page and on New CEA Link, tells each reader what is true for them — never "not yet" to somebody it will never admit', () => {
    for (const [page, does] of [['The Links Selector', 'It shows'], ['The new link', 'It is']]) for (const otherStaff of [true, false]) {
        const { title, why } = refusalWords({ page, does, otherStaff });
        assert.equal(title, otherStaff ? `${page} is for the CEA roster` : `${page} doesn’t apply to your contract`);
        // the vote is in: the rota is the new one, never "proposed"; and nobody refused is waiting for it
        assert.ok(why.startsWith(`${does} the new rota for colleagues`), why);
        assert.doesNotMatch(`${title} ${why}`, /\byet\b/);
        assert.doesNotMatch(`${title} ${why}`, NUMBER);
    }
});

test('the ? panel says no count of proposals, as the refusal card does not', async () => {
    const { CARD_TIPS } = await import('../links-selector-tips.js');
    assert.ok(tipWords(CARD_TIPS).length > 200, 'premise: the panel has its words');
    assert.doesNotMatch(tipWords(CARD_TIPS), NUMBER);
});

// Each page names the other in the other's own address words, so rename a parameter and this fails until both agree.
test('New CEA Link and the Links Selector send each other the new link in the other\'s own words', async () => {
    const { selectorHref, SELECTOR_URL } = await import('../newlink-render.js');
    const href = selectorHref(WON);
    assert.ok(href.startsWith(`${SELECTOR_URL}?`), href);
    // the Links Selector reads the new link from it as its own, and says nothing about a line it did not name
    assert.deepEqual(initialChoice(href.slice(href.indexOf('?')), null), { line: 1, ignored: [], view: 'month', month: null });
    const app = readFileSync(new URL('../links-selector-app.js', import.meta.url), 'utf8');
    const newlinkApp = readFileSync(new URL('../newlink-app.js', import.meta.url), 'utf8');
    // The word New CEA Link reads out of its address: `.get('…')`, or a constant of its own.
    const read = [...newlinkApp.matchAll(/new URLSearchParams\(location\.search\)\.get\((?:'([a-z]+)'|(\w+))\)/g)]
        .map(m => m[1] ?? new RegExp(`const ${m[2]} = '([a-z]+)';`).exec(newlinkApp)?.[1]);
    const sent = /'\.\/newlink\.html\?([a-z]+)='/.exec(app)?.[1];
    assert.ok(sent, 'the Links Selector no longer opens New CEA Link on a proposal');
    assert.ok(read.includes(sent), `the Links Selector sends New CEA Link "${sent}", and it reads ${read.join(', ') || 'nothing'}`);
});

test('the way to New CEA Link is at the top, beside the week picker, with that page\'s own tile', () => {
    const html = readFileSync(new URL('../links-selector.html', import.meta.url), 'utf8');
    const box = html.slice(html.indexOf('<div class="sp-choice">'), html.indexOf('</a>', html.indexOf('<div class="sp-choice">')));
    assert.match(box, /id="selectorLine"[\s\S]*id="selectorOnward"/, 'in the choice\'s row, after the picker');
    assert.ok(html.indexOf('id="selectorOnward"') < html.indexOf('id="calendarDisplay"'), 'above the month');
    assert.match(box, />About the link</);
    assert.match(box, /class="selector-onward-icon sp-ptile" aria-hidden="true" data-page="newlink"/, 'New CEA Link\'s own tile');
});

// ── THE VIEWS ──

test('Neither the Year nor With mine is where the page opens by itself: only an address that asks, and this device never keeps one', () => {
    assert.equal(initialChoice('', null).view, MONTH_VIEW, 'a first visit opens on the month');
    assert.equal(initialChoice('', /** @type {any} */ ({ line: 3, view: 'mine' })).view, MONTH_VIEW, 'nothing this device kept can open one');
    assert.equal(initialChoice(`?proposal=MB-26-V6&line=3&${VIEW_PARAM}=${MINE_VIEW}`, null).view, MINE_VIEW, 'a shared link can');
    assert.equal(initialChoice(`?${VIEW_PARAM}=${YEAR_VIEW}`, null).view, YEAR_VIEW);
    assert.equal(initialChoice(`?${VIEW_PARAM}=something`, null).view, MONTH_VIEW, 'any other view is the month');
    assert.deepEqual(initialChoice(`?${VIEW_PARAM}=something`, null).ignored, ['view'], '…and the page says so');
    assert.deepEqual(initialChoice(`?${VIEW_PARAM}=${MONTH_VIEW}`, null).ignored, [], 'the month asked for is the month shown');
    // Compare all went with the vote: a link sent before it opens the month, and says why
    assert.equal(initialChoice(`?${VIEW_PARAM}=compare`, null).view, MONTH_VIEW);
    assert.deepEqual(initialChoice(`?${VIEW_PARAM}=compare`, null).ignored, ['view']);
    // The address round-trips, and the month's address names no view at all.
    assert.equal(choiceQuery(WON, 4), `?proposal=${encodeURIComponent(WON.code)}&line=4`);
    for (const v of [MONTH_VIEW, YEAR_VIEW, MINE_VIEW]) assert.equal(initialChoice(choiceQuery(WON, 4, v), null).view, v);
});

// ── THE MONTH IN THE ADDRESS: colleagues send these links to talk about a particular run of shifts ──

test('the month\'s address word: written as YYYY-MM, read back to the same month, the year\'s ends included', () => {
    assert.equal(MONTH_PARAM, 'month');
    assert.equal(monthParam({ year: 2027, month: 1 }), '2027-02');
    assert.equal(monthParam({ year: 2028, month: 11 }), '2028-12');
    assert.deepEqual(parseMonthParam('2027-02'), { year: 2027, month: 1 });
    for (let n = FIRST_MONTH.year * 12 + FIRST_MONTH.month; n <= LAST_MONTH.year * 12 + LAST_MONTH.month; n++) {
        const shown = { year: Math.floor(n / 12), month: n % 12 };
        assert.deepEqual(parseMonthParam(monthParam(shown)), shown, monthParam(shown));
    }
});

test('a month the page cannot show, or a spelling it does not write, is no month — never an error, never a guess', () => {
    // '2028-00' as well as '2027-00': month 0 of a year inside the range is not December of the year before.
    for (const bad of [null, undefined, '', '2026-12', '2029-01', '2027-00', '2028-00', '2027-13', '2027-2', '27-02', '2027-02-01',
        '2027/02', 'February', '202702', ' 2027-02', '2027-02 ', '２０２７-02']) {
        assert.equal(parseMonthParam(/** @type {any} */ (bad)), null, String(bad));
    }
    assert.deepEqual(parseMonthParam('2027-01'), { ...FIRST_MONTH }, 'the first month is in range');
    assert.deepEqual(parseMonthParam('2028-12'), { ...LAST_MONTH }, 'the last month is in range');
});

test('the opening month: the address\'s when it names one the page shows, else none — so every link already sent opens as before', () => {
    const p = WON;
    const sent = choiceQuery(p, 5, MINE_VIEW, { year: 2027, month: 1 });
    assert.equal(sent, `?proposal=${p.code}&line=5&${VIEW_PARAM}=${MINE_VIEW}&${MONTH_PARAM}=2027-02`);
    assert.deepEqual(initialChoice(sent, null), { line: 5, ignored: [], view: MINE_VIEW, month: { year: 2027, month: 1 } });
    // the month view's address names no view, and still the month
    assert.equal(choiceQuery(p, 5, MONTH_VIEW, { year: 2028, month: 2 }), `?proposal=${p.code}&line=5&${MONTH_PARAM}=2028-03`);
    assert.deepEqual(initialChoice(choiceQuery(p, 5, YEAR_VIEW, { year: 2028, month: 2 }), null).month, { year: 2028, month: 2 });
    // an address with no month — every link sent before this — names none, and nothing about it is reported
    assert.equal(initialChoice(`?proposal=${p.code}&line=5&view=mine`, null).month, null);
    assert.equal(choiceQuery(p, 5, MINE_VIEW), `?proposal=${p.code}&line=5&${VIEW_PARAM}=${MINE_VIEW}`, 'no month given, none written');
    // one out of range or misspelt is no month either, and leaves the rest of the choice as sent, unreported
    for (const bad of ['2026-11', '2029-01', '2027-13', 'feb']) {
        const got = initialChoice(`?proposal=${p.code}&line=5&${MONTH_PARAM}=${bad}`, null);
        assert.equal(got.month, null, bad);
        assert.deepEqual([got.line, got.ignored], [5, []], bad);
    }
    // this device never keeps a month: a stored one is not read
    assert.equal(initialChoice('', /** @type {any} */ ({ line: 5, month: '2027-02' })).month, null);
});

test('"Your roster today" is the member\'s base roster by the Calendar\'s own rules — the pattern, and Christmas leave on top — and nothing recorded', async () => {
    const { isChristmasLeaveDay } = await import('../christmas-leave.js');
    const members = [1, 5, 9, 13].flatMap(currentWeek => [inventedRow({ currentWeek }), inventedRow({ currentWeek: currentWeek % CONFIG.CES_ROSTER_WEEKS + 1, rosterType: 'ces', role: 'CES' }),
        inventedRow({ currentWeek: currentWeek % CONFIG.BILINGUAL_ROSTER_WEEKS + 1, rosterType: 'bilingual' })]);
    let christmasSeen = 0;
    for (const m of members) for (const [y, mo, d] of [[2027, 0, 17], [2027, 1, 3], [2027, 6, 14], [2027, 11, 25], [2027, 11, 26], [2028, 11, 25], [2028, 4, 29]]) {
        const date = new Date(y, mo, d);
        const day = rosterDayOn(m, date);
        assert.equal(day.blank, false, 'a roster has every day');
        const xmas = isChristmasLeaveDay(m, date);
        if (xmas) christmasSeen++;
        assert.equal(day.christmasLeave, xmas);
        assert.equal(day.shift, xmas ? 'AL' : getBaseShift(m, date), `${m.rosterType} week ${m.currentWeek}, ${date.toDateString()}: the Calendar's base day`);
    }
    assert.ok(christmasSeen > 0, 'premise: some member is due at work on a Christmas date, so the leave rule was exercised');
    // Nothing recorded can reach it: the module reads no Firestore and no override.
    const src = readFileSync(new URL('../links-selector-core.js', import.meta.url), 'utf8');
    const imports = [...src.matchAll(/from\s+'\.\/([\w.-]+)'/g)].map(m => m[1]);
    assert.deepEqual(imports.filter(f => /firebase|firestore|override|calendar-|session|auth/.test(f)), [],
        `the rules module reads nothing recorded — it imports ${imports.join(', ')}`);
});

// The moves onto the new link go into the roster weeks before it starts; read as they stand, "Your roster today" would
// have become the new link, compared with itself.
test('With mine: "your roster today" stays today\'s link once the move onto the new one is in the roster', () => {
    const m = /** @type {any} */ (inventedRow());
    const other = 'bilingual';
    const start = startDate(), before = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7);
    const moved = { ...m, rosterChanges: [{ from: start, rosterType: other, currentWeek: 1 }] };
    const days = Array.from({ length: 28 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    assert.ok(days.some(d => getBaseShift(moved, d) !== getBaseShift(m, d)), 'premise: the move changes these days');
    for (const d of days) assert.equal(rosterDayOn(moved, d).shift, rosterDayOn(m, d).shift, d.toDateString());
    // A move that has already happened, or comes before the new link, is theirs.
    const earlier = { ...m, rosterChanges: [{ from: before, rosterType: other, currentWeek: 1 }, moved.rosterChanges[0]] };
    assert.ok(days.some(d => rosterDayOn(earlier, d).shift !== rosterDayOn(m, d).shift), 'an earlier move was dropped too');
    // …and the column is named for what it is: once they have left that roster it is their old one.
    const eve = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 1, 23, 59);
    assert.equal(mineName(moved, eve), 'Your roster today', 'the night before, it still is');
    assert.equal(mineName({ ...moved, rosterChanges: [{ ...moved.rosterChanges[0], from: new Date(+start + 12 * 3600_000) }] }, start), 'Your old roster', 'from the first minute of the day');
    assert.equal(mineName(m, new Date(2028, 0, 1)), 'Your roster today', 'a colleague who does not move is still on it');
    assert.equal(mineName({ ...m, rosterChanges: [earlier.rosterChanges[0]] }, new Date(2028, 0, 1)), 'Your roster today', 'an earlier move is their roster today');
});

test('a step: a month moves by one; a year lands in every year the page shows, however late in it the page begins', () => {
    assert.deepEqual(stepMonth({ year: 2027, month: 11 }, 1, false), { year: 2028, month: 0 });
    assert.deepEqual(stepMonth({ year: 2028, month: 0 }, -1, false), { year: 2027, month: 11 });
    // A start in March: the year before is still reached from January and February of the next.
    const march = { year: 2027, month: 2 }, last = { year: 2028, month: 9 };
    assert.deepEqual(stepMonth({ year: 2028, month: 0 }, -1, true, march, last), march);
    assert.deepEqual(stepMonth({ year: 2027, month: 11 }, 1, true, march, last), last);
    assert.deepEqual(stepMonth({ year: 2028, month: 5 }, -1, true, march, last), { year: 2027, month: 5 });
    assert.ok(!inRange(...Object.values(stepMonth({ ...LAST_MONTH }, 1, true))), 'and it still stops at the end');
});

test('With mine\'s rows: every date once, in order, each week headed by the new link\'s number, and the days before the start folded into one row', () => {
    for (const startLine of [1, 5, 26]) for (const [y, m] of [[2027, 0], [2027, 1], [2027, 11], [2028, 1], [2028, 11]]) {
        const rows = tableRows(startLine, y, m);
        const days = rows.filter(r => r.kind === 'day').map(r => /** @type {any} */ (r).date);
        const before = rows.filter(r => r.kind === 'before');
        const inMonth = new Date(y, m + 1, 0).getDate();
        const blankCount = before.reduce((n, r) => n + (/** @type {any} */ (r).last.getDate() - /** @type {any} */ (r).first.getDate() + 1), 0);
        assert.equal(days.length + blankCount, inMonth, `${y}-${m + 1} from week ${startLine}: every date accounted for once`);
        days.forEach((d, i) => { if (i) assert.equal(d.getDate(), days[i - 1].getDate() + 1, 'in order, none skipped'); });
        assert.ok(before.length <= 1, 'one row for the days before the start, never several');
        if (before.length) assert.equal(rows[0].kind, 'before', 'and it comes first: the start is in this month');
        // A week row stands before each Sunday and before the month's first drawn day, naming that day's week.
        rows.forEach((r, i) => {
            if (r.kind !== 'day') return;
            const d = /** @type {any} */ (r).date;
            const firstDrawn = rows.findIndex(x => x.kind === 'day') === i;
            if (d.getDay() === 0 || firstDrawn) {
                const prev = rows[i - 1];
                assert.equal(prev?.kind, 'week', `${d.toDateString()}: a week row heads it`);
                assert.equal(/** @type {any} */ (prev).line, lineOn(startLine, d), 'naming the week that day falls in');
            } else assert.notEqual(rows[i - 1].kind, 'week', 'and only there');
        });
    }
    // January 2027 from week 5: 1–16 before the start, then week 5 from Sunday 17.
    const jan = tableRows(5, 2027, 0);
    assert.deepEqual([jan[0].kind, /** @type {any} */ (jan[0]).first.getDate(), /** @type {any} */ (jan[0]).last.getDate()], ['before', 1, 16]);
    assert.deepEqual(jan[1], { kind: 'week', line: 5 });
    // A month wholly before the start is one row (none is in range today, but the rule must not loop or invent weeks).
    const dec = tableRows(1, 2026, 11);
    assert.deepEqual(dec.map(r => r.kind), ['before']);
});

test('the Year\'s key names what any month of the year has — and only that, inside the months the page shows', () => {
    for (const p of PROPOSALS) for (const startLine of [1, 6, 20]) for (const y of [2027, 2028]) {
        const year = shiftTypesInYear(p, startLine, y);
        const months = Array.from({ length: 12 }, (_, m) => shiftTypesInMonth(p, startLine, y, m));
        for (const t of year) assert.ok(months.some(s => s.has(t)), `${t} named for ${y}, and no month has it`);
        for (const s of months) for (const t of s) assert.ok(year.has(t), `${t} in a month of ${y}, and the year's key leaves it out`);
    }
});

// ── WHAT A MONTH ADDS UP TO ──

/** A made-up day-by-day source: a map of ISO date → shift; anything absent is a rest day. */
const fromMap = (/** @type {Record<string, string>} */ map) => (/** @type {Date} */ d) =>
    ({ blank: false, shift: map[formatISO(d)] ?? 'RD', line: 1, christmasLeave: false });

test('the counted days start at the link\'s start — January 2027 from the 17th — and run to the month\'s end', () => {
    const jan = countedDates(2027, 0);
    assert.equal(jan.length, 15);
    assert.equal(jan[0].getDate(), 17);
    assert.equal(countedDates(2027, 1).length, 28);
    assert.equal(countedDates(2026, 11).length, 0, 'a month wholly before the start counts nothing');
    assert.equal(countedDates(2027, 0, 11).length, 365 - 16, 'a year from 17 January');
});

test('every counted day is counted once, as what the grid draws it — the counts add up to the days', () => {
    for (const p of PROPOSALS) for (const line of [1, 7, 13, 26]) for (const [y, m] of [[2027, 0], [2027, 1], [2027, 11], [2028, 5]]) {
        const dates = countedDates(y, m);
        const t = dayTotals(d => dayOn(p, line, d), dates);
        const sum = t.early + t.late + t.night + t.spare + t.rest + t.sunday + t.christmasLeave;
        assert.equal(sum, dates.length, `${p.code} week ${line}, ${y}-${m + 1}: the counts do not add up to the days`);
        // …and each one agrees with the grid, day by day.
        const earlies = dates.filter(d => { const x = dayOn(p, line, d); return !x.blank && d.getDay() !== 0 && /^(0[4-9]|10):/.test(x.shift); }).length;
        assert.equal(t.early, earlies, `${p.code} week ${line}, ${y}-${m + 1}: earlies`);
    }
});

test('a Sunday shift is counted on its own, as overtime — never among the earlies and lates', () => {
    // Sun 7 Feb 2027 an early, Mon 8 an early, Sun 14 a late.
    const t = dayTotals(fromMap({ '2027-02-07': '06:20-14:20', '2027-02-08': '06:20-14:20', '2027-02-14': '14:00-22:00' }), countedDates(2027, 1));
    assert.equal(t.sunday, 2);
    assert.equal(t.early, 1);
    assert.equal(t.late, 0);
});

test('a full weekend off is a Saturday and the Sunday after it, both rest; counted in the Saturday\'s month, once', () => {
    // February 2027: Saturdays 6, 13, 20, 27. Work Sun 7 and Sat 20; rest elsewhere.
    const src = fromMap({ '2027-02-07': '06:20-14:20', '2027-02-20': '14:00-22:00' });
    assert.equal(dayTotals(src, countedDates(2027, 1)).weekendsOff, 2, 'Sat 13 + Sun 14, and Sat 27 + Sun 28');
    // Saturday 31 July 2027 and Sunday 1 August: July's weekend, not August's.
    const all = fromMap({});
    const july = dayTotals(all, countedDates(2027, 6)).weekendsOff, august = dayTotals(all, countedDates(2027, 7)).weekendsOff;
    assert.equal(july, 5, 'July 2027 has five Saturdays, the last with its Sunday in August');
    assert.equal(august, 4, 'August 2027 counts its own four Saturdays, not the Sunday of July\'s');
    // A spare Saturday is not a weekend off.
    assert.equal(dayTotals(fromMap({ '2027-02-13': 'SPARE' }), countedDates(2027, 1)).weekendsOff, 3);
});

test('a cover week\'s spare Sunday counts as a spare day, never as a Sunday shift', () => {
    // Sun 7 Feb 2027 spare: it is a day of the cover week, not overtime worked.
    const t = dayTotals(fromMap({ '2027-02-07': 'SPARE' }), countedDates(2027, 1));
    assert.equal(t.spare, 1);
    assert.equal(t.sunday, 0);
});

test('a roster\'s OFF day is a rest day, and a Saturday and Sunday OFF a weekend off, as the grid draws them', () => {
    // February 2027: Sat 13 and Sun 14 OFF, every other day an early — one weekend off, two rest days.
    const off = fromMap({ '2027-02-13': 'OFF', '2027-02-14': 'OFF' });
    const t = dayTotals(d => { const x = off(d); return { ...x, shift: x.shift === 'RD' ? '06:20-14:20' : x.shift }; }, countedDates(2027, 1));
    assert.equal(t.rest, 2);
    assert.equal(t.weekendsOff, 1);
});

test('a blank day is never counted, and Christmas leave is its own count', () => {
    const p = PROPOSALS[0];
    const blank = dayTotals(d => dayOn(p, 1, d), [day(2027, 1, 10)]);
    assert.deepEqual(Object.values(blank), [0, 0, 0, 0, 0, 0, 0, 0]);
    const xmas = dayTotals(() => ({ blank: false, shift: 'AL', line: 1, christmasLeave: true }), [day(2027, 12, 25)]);
    assert.equal(xmas.christmasLeave, 1);
});

test('the words: the four that matter always, a 0 included; the rest only where there are any; plain plurals', () => {
    const zero = { early: 0, late: 0, night: 0, spare: 0, rest: 0, weekendsOff: 0, sunday: 0, christmasLeave: 0 };
    assert.deepEqual(totalsWords(zero).map(w => w.words), ['0 earlies', '0 lates', '0 rest days', '0 full weekends off']);
    assert.deepEqual(totalsWords({ ...zero, early: 1, night: 1, spare: 1, rest: 1, weekendsOff: 1, sunday: 1, christmasLeave: 1 }).map(w => w.words),
        ['1 early', '0 lates', '1 night', '1 spare day', '1 rest day', '1 full weekend off', '1 Sunday shift, overtime', '1 day of Christmas leave']);
    assert.ok(totalsWords(zero).every(w => !/\(s\)/.test(w.words)));
});

test('side by side, a row per count and a number per column; a count any column has is in every column', () => {
    const zero = { early: 0, late: 0, night: 0, spare: 0, rest: 0, weekendsOff: 0, sunday: 0, christmasLeave: 0 };
    const rows = totalsRows([{ ...zero, early: 7, sunday: 2 }, { ...zero, early: 9 }]);
    assert.deepEqual(rows.map(r => r.key), ['early', 'late', 'rest', 'weekendsOff', 'sunday']);
    assert.deepEqual(rows.find(r => r.key === 'sunday')?.counts, [2, 0]);
    assert.deepEqual(rows.find(r => r.key === 'early')?.counts, [7, 9]);
});

test('the ? panel names every count the totals can show', async () => {
    const { CARD_TIPS } = await import('../links-selector-tips.js');
    const line = CARD_TIPS.selector.sections.find(s => s.heading === 'The totals')?.items[0].html.toLowerCase() ?? '';
    const every = { early: 1, late: 1, night: 1, spare: 1, rest: 1, weekendsOff: 1, sunday: 1, christmasLeave: 1 };
    assert.deepEqual(totalsRows([every]).map(r => r.label.toLowerCase()).filter(l => !line.includes(l)), []);
});

// `chosenProposal` hands the page the winner; the rules take it, so they are driven for EACH, as the setting could name any.
test('the new link is the only proposal: a link naming another opens it and says so; this device keeps only a week', () => {
    for (const won of PROPOSALS) {
        const name = proposalDisplayName(won);
        assert.equal(chosenProposal(name), won, `${name}: the setting's spelling resolves to its proposal`);
        for (const o of PROPOSALS.filter(p => p !== won)) {
            // an address naming another — a link sent before the vote — opens the chosen one, said, with its week kept
            assert.deepEqual(initialChoice(`?proposal=${o.code}&line=7`, null, won), { line: 7, ignored: ['proposal'], view: 'month', month: null });
            // what this device kept from before the vote is a week, never a proposal, and is never reported
            assert.deepEqual(initialChoice('', { proposal: o.code, line: 9 }, won), { line: 9, ignored: [], view: 'month', month: null });
        }
        assert.deepEqual(initialChoice(`?proposal=${won.code}&line=3`, null, won).ignored, [], `${name}: its own link is kept as sent`);
        assert.equal(initialChoice(`?${VIEW_PARAM}=${YEAR_VIEW}`, null, won).view, YEAR_VIEW);
        assert.equal(initialChoice(`?${VIEW_PARAM}=${MINE_VIEW}`, null, won).view, MINE_VIEW);
    }
});

// Asked through the whole of its last day: the reason stays after it, because the choice does.
test('the ask for a preferred week names who and by when, and ends with its last day', () => {
    const ask = 'Prefer a week? Message Howard at Resources by Mon\u00a028\u00a0Dec.';
    assert.equal(preferenceAsk(new Date(2026, 11, 22, 9)), ask);
    assert.equal(preferenceAsk(new Date('2026-12-28T23:59:00Z')), ask, 'the whole of the last day');
    assert.equal(preferenceAsk(new Date('2026-12-29T00:00:00Z')), '');
    assert.equal(preferenceAsk(new Date(2027, 0, 17)), '');
    assert.ok(`${WEEK_WHY} ${ask}`.split(/\s+/).length <= 24, 'two lines on a phone');
});
// Resources read their messages in London: by the device's own clock it was gone in Sydney at 13:00 on the last day here.
test('…London’s last day, on a phone anywhere', () => {
    const was = process.env.TZ;
    try {
        // An instant of its own for each zone: `formatISO` keeps its answer by the instant, so a second zone would be handed the first's.
        for (const [i, zone] of ['Europe/London', 'Australia/Sydney', 'America/New_York'].entries()) {
            process.env.TZ = zone;
            assert.match(preferenceAsk(new Date(Date.parse('2026-12-28T23:59:00Z') + i)), /by Mon\u00a028\u00a0Dec\.$/, zone);
            assert.equal(preferenceAsk(new Date(Date.parse('2026-12-29T00:00:00Z') + i)), '', zone);
        }
    } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

// An installed app stays open for days, so the ? panel is written as it opens, not as the page loads.
test('the ? panel, opened on a page left open, no longer asks for a week after the last day, nor says "not yet" once it has started', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
    const { CARD_TIPS } = await import('../links-selector-tips.js');
    const said = () => tipWords(CARD_TIPS);
    assert.match(said(), /Prefer a week\? Message/);
    t.mock.timers.setTime(Date.parse('2026-12-29T00:01:00Z'));
    assert.doesNotMatch(said(), /Prefer a week/, 'the day after the last');
    assert.match(said(), /Not on your roster yet/);
    t.mock.timers.setTime(+new Date(2027, 5, 1));
    assert.doesNotMatch(said(), /has started/, 'the date alone starts nothing: nobody has agreed the day');
    provisional.restore();
    mock.module('../newlink-config.js', { namedExports: await withExampleStart(true) });
    const agreed = await import(new URL('../links-selector-tips.js?agreed', import.meta.url).href);
    const now = () => tipWords(agreed.CARD_TIPS);
    t.mock.timers.setTime(+new Date(2027, 0, 16));
    assert.match(now(), /Not on your roster yet/, 'the day before an agreed start');
    assert.match(now(), /puts your roster today beside the new link/);
    t.mock.timers.setTime(+new Date(2027, 0, 17));
    assert.match(now(), /The new link has started/);
    assert.doesNotMatch(now(), /your roster today|you work it until then/, 'the reader is on another roster now');
});
