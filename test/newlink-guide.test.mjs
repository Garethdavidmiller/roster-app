// @ts-check
// @lane hygiene
/**
 * newlink-guide.test.mjs — every figure the New CEA Link guide says, against the rotas it is counted from.
 * Run: node scripts/run-tests.mjs test/newlink-guide.test.mjs   (part of `npm run test:hygiene`)
 *
 * newlink-guide.js is written by hand, where the page's other figures were generated. So each one here is held to the record the
 * vote's own tooling left (test-fixtures/newlink-vote.json), or counted again from the two rotas. A figure with no line in
 * EXPECTED fails: nothing on the card may be unchecked.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GUIDE_FOR, CHANGES, GUIDE_GISTS, TODAY_TIMES, guidePersonas, newShiftTimes } from '../newlink-guide.js';
import { CHOSEN, chosenProposal } from '../newlink-config.js';
import { COLUMNS, PERSONAS } from '../newlink-data.js';
import { DAYS } from '../newlink-proposals.js';

const VOTE = JSON.parse(readFileSync(new URL('../test-fixtures/newlink-vote.json', import.meta.url), 'utf8'));
/** One link: its figures as the vote's tooling gave them, and its rota. @param {string} name @param {any} p */
const link = (name, p) => ({ ...VOTE.figures[name], f: VOTE.figures[name], p });
const TC = link('Today', Object.fromEntries(Object.entries(VOTE.todaysLinkSunToSat).map(([week, row]) => [week, Object.fromEntries(String(row).split(' ').map((s, i) => [DAYS[i], s]))])));
const NEW = link(GUIDE_FOR, chosenProposal().patterns);
const both = [TC, NEW];

const first = (/** @type {string} */ s) => String(parseInt(s, 10));
const worst = (/** @type {string} */ s) => /up to (\d+)/.exec(s)?.[1] ?? 'none';
/** Weeks of one shift all week, of all the link's weeks, over a year ("7 of 21" is of the SET weeks). @param {any} c */
const sameShiftYear = (c) => String(Math.round(parseInt(c.f.oneTurn, 10) * 52 / Object.keys(c.p).length));

/** @param {Record<string, Record<string, string>>} p @param {(s: string) => boolean} [is] shifts to count, Monday to Friday */
const perDay = (p, days = ['mon', 'tue', 'wed', 'thu', 'fri'], is = (/** @type {string} */ s) => /^\d/.test(s)) => days.map(d => Object.values(p).filter(w => is(w[d])).length);
const perWeekday = (/** @type {any} */ p) => perDay(p);

/** Each row's two figures, and the two in its cover-week note. @type {Record<string, { of: (c: any) => string, badly?: (c: any) => string }>} */
const EXPECTED = {
    'Full weekends off': { of: c => c.f.weekendsYear },
    'Most days at work in a row': { of: c => first(c.f.run), badly: c => worst(c.f.run) },
    'Least time off between shifts': { of: c => c.f.rest },
    'Weekday closing shift': { of: c => c.f.closerWk },
    'People on duty each weekday': { of: c => [...new Set(perWeekday(c.p))].sort((a, b) => a - b).join(' or ') },
    'Avoidable fatigue warnings': { of: c => first(c.f.ff), badly: c => worst(c.f.ff) },
    'Finishes at 23:00 or later': { of: c => c.f.late23 },
    'Saturdays at work': { of: c => c.f.sat },
    'Weeks of earlies, or of lates, in a row': { of: c => c.f.block, badly: c => c.f.blockUpTo },
    'Breaks of three or four rest days': { of: c => `about ${c.long34}` },
    'Single rest days': { of: c => String(c.singles) },
    'Weeks with the same shift every weekday': { of: sameShiftYear },
    'Earlies finishing before 14:00': { of: c => c.f.shortYear },
};
const plain = (/** @type {string} */ s) => s.replace(/\u00a0/g, ' ');

test('the guide is about the design the vote chose, and the record holds it', () => {
    assert.equal(GUIDE_FOR, CHOSEN);
    assert.ok(NEW.f, 'the record has no design by that name');
    assert.deepEqual([Object.keys(TC.p).length, Object.keys(NEW.p).length], [20, 26], 'premise: today\'s 20 weeks and the new link\'s 26');
});

test('every change says today\'s figure and the new one as the rotas give them', () => {
    const rows = [...CHANGES.better, ...CHANGES.harder];
    assert.deepEqual(rows.map(r => r.label).sort(), Object.keys(EXPECTED).sort(), 'a row with no figure to hold it to, or a figure with no row');
    for (const r of rows) {
        const { of, badly } = EXPECTED[r.label];
        assert.deepEqual([r.today, r.now], both.map(c => plain(of(c))), r.label);
        assert.notEqual(r.today, r.now, `${r.label}: nothing changed, so it belongs under "the same"`);
        if (badly) assert.equal(r.note, `If a cover week falls badly: ${badly(NEW)} (today ${badly(TC)}).`, `${r.label}: a cover week can undo it, and the row says so`);
        else assert.doesNotMatch(r.note ?? '', /\d/, `${r.label}: a figure in a note nothing holds`);
    }
});

test('a gain is a gain and a cost is a cost: no row sits on the wrong side', () => {
    const minutes = (/** @type {string} */ s) => { const m = /^(\d+)h (\d+)m$/.exec(s); return m ? +m[1] * 60 + +m[2] : parseInt(s.replace(/^about /, ''), 10); };
    const moreIsBetter = new Set(['People on duty each weekday', 'Full weekends off', 'Least time off between shifts', 'Breaks of three or four rest days', 'Weeks with the same shift every weekday', 'Earlies finishing before 14:00']);
    for (const [side, rows] of /** @type {const} */ ([['better', CHANGES.better], ['harder', CHANGES.harder]])) for (const r of rows) {
        const up = minutes(r.now) > minutes(r.today);
        assert.equal(up === moreIsBetter.has(r.label) ? 'better' : 'harder', side, r.label);
    }
    // the weekend closers the weekday row's note speaks for
    const longest = (/** @type {string} */ s) => Math.max(...s.split('–').map(minutes));
    for (const k of ['closerSat', 'closerSun']) assert.ok(longest(plain(NEW.f[k])) < longest(plain(TC.f[k])), k);
});

test('why there are more lates: the busiest hours are the timetable\'s, and three close where two do today', () => {
    const hours = /** @type {Array<[string, number]>} */ (Object.entries(VOTE.weekdayTrainsByHour));
    assert.deepEqual(hours.sort((a, b) => b[1] - a[1]).slice(0, 2).map(h => h[0]).sort(), ['17', '18']);
    const closers = (/** @type {any} */ c) => [...new Set(perDay(c.p, ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], s => s.endsWith('-23:55')))];
    assert.deepEqual(both.map(closers), [[2], [3]]);
    assert.equal(CHANGES.whyLates, 'On weekdays the busiest time for trains is 17:00 to 19:00. From Monday to Saturday three people close the station, where today it is two.');
});

test('what stays the same does', () => {
    for (const c of both) {
        assert.equal(c.f.hours, '35h');
        assert.equal(Math.round(+c.f.daysYear), 219);
        assert.equal(c.f.leaveFour, '14');
    }
    assert.deepEqual([...CHANGES.same], ['35 hours a week, so the same basic pay.', 'About 219 contracted days at work a year, Monday to Saturday.', 'Four full weeks off, Sunday to Saturday, from 14 days’ leave.']);
});

test('the six short answers say what the figures under them say', () => {
    assert.deepEqual(Object.keys(GUIDE_GISTS).sort(), PERSONAS.map(p => p.id).sort(), 'one for each way of working');
    const mins = (/** @type {string} */ s) => { const [h, m] = plain(s).split('h '); return +h * 60 + parseInt(m, 10); };
    const f = (/** @type {string} */ k) => both.map(c => +c.f[k]);
    const says = (/** @type {string} */ id, /** @type {string} */ words, /** @type {boolean} */ ok) => { assert.ok(GUIDE_GISTS[id].includes(words), `${id}: no longer says "${words}"`); assert.ok(ok, `${id}: "${words}" is not what the rotas give`); };
    says('earlies', 'Slightly fewer earlies', f('earlyYear')[1] < f('earlyYear')[0]);
    says('earlies', 'a few minutes longer on average', mins(NEW.f.avgEarly) - mins(TC.f.avgEarly) > 0 && mins(NEW.f.avgEarly) - mins(TC.f.avgEarly) < 10);
    says('earlies', 'in longer runs', f('block')[1] > f('block')[0]);
    says('earlies', 'Fewer start at 06:20', f('open0620')[1] < f('open0620')[0]);
    says('lates', 'Six more lates a year', f('lateYear')[1] - f('lateYear')[0] === 6);
    says('lates', 'the weekday one by half an hour', mins(TC.f.closerWk) - mins(NEW.f.closerWk) === 30);
    says('swap', `about £${NEW.swapPounds} a year, where it was about £${TC.swapPounds}`, NEW.swapPounds < TC.swapPounds);
    says('sundays', `About £${NEW.sundayLoss} a year less`, NEW.sundayLoss > 0);
    says('sundays', 'two more Saturdays', f('sat')[1] - f('sat')[0] === 2);
    says('no-overtime', `about £${NEW.noOtGain} a year`, NEW.noOtGain > 0);
    says('leave', `up to ${NEW.f.leaveBest} days off in a row`, NEW.f.leaveBest === TC.f.leaveBest);
    says('leave', `${NEW.singles} a year, where today has ${TC.singles}`, NEW.singles > TC.singles);
    // and no figure in them that is not one of those
    const known = new Set(['06', '20', '14', '930', '630', '200', '140', '30', '22', '10']);
    for (const [id, words] of Object.entries(GUIDE_GISTS)) for (const n of words.match(/\d+/g) ?? []) assert.ok(known.has(n), `${id}: ${n} is held by nothing`);
});

test('the figures are cut to today and the new link, each row keeping its own two', () => {
    const at = COLUMNS.indexOf(GUIDE_FOR);
    assert.ok(at > 0);
    const cut = guidePersonas(PERSONAS, COLUMNS);
    assert.equal(cut.length, PERSONAS.length);
    cut.forEach((p, i) => {
        assert.equal(p.gist, GUIDE_GISTS[p.id]);
        assert.deepEqual(p.rows.map(r => [r.label, ...r.cells.map(c => c.text)]), PERSONAS[i].rows.map(r => [r.label, r.cells[0].text, r.cells[at].text]));
    });
});

test('the new shift times are the ones today\'s rota has not', () => {
    const timed = (/** @type {Record<string, Record<string, string>>} */ p) => [...new Set(Object.values(p).flatMap(w => Object.values(w)).filter(s => /^\d\d:\d\d-/.test(s)))].sort();
    assert.deepEqual([...TODAY_TIMES], timed(TC.p), 'today\'s times, as they stood at the vote');
    const fresh = newShiftTimes(chosenProposal(), TODAY_TIMES);
    assert.deepEqual(fresh, timed(chosenProposal().patterns).filter(t => !TODAY_TIMES.includes(t)));
    assert.equal(fresh.length, 8, 'Balanced V6 has eight, as the pack counted them at the vote');
});
