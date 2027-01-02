// @ts-check
// @lane hygiene
/**
 * al-copy-parity.test.mjs — the Annual Leave help must teach the rule the app actually follows.
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────
 *
 * When what leave on a REST DAY means changed, four surfaces taught the old rule for fifteen releases: nothing in
 * ~5,000 tests could see it. The copy is the instruction somebody follows while booking leave.
 *
 * ── WHAT IT PINS, AND THE HALF THAT IS EASY TO GET WRONG ───────────────────────────────────────
 *
 * THE RULE (owner, 30 Nov 2026): the leave card's RANGE skips every rest day, asks nothing and names each one; leave on
 * ONE rest day that counts is Change a Shift's, behind a warning with one answer, "Use a leave day". RECORDING IS NOT
 * ASKING (26 Dec 2026): both cards say so. ABSENCE skips rest days "automatically" and never mentions a swap, so its copy
 * is pinned too: a sweep that "fixed" both would break the one that was true.
 *
 * The tips are read from `CARD_TIPS` itself (admin-tips.js, pure data), item by item, so an audience
 * variant is a field (`adminOnly` / `staffOnly`), not a line of source text.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHRISTMAS_LEAVE_FROM_YEAR } from '../christmas-leave.js';
import { CARD_TIPS } from '../admin-tips.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read =(/** @type {string} */ p) => readFileSync(new URL(p, REPO_ROOT_URL), 'utf8');

const adminSrc = read('./admin-app.js');
const adminHtml = read('./admin.html');
const guide = read('./staff-guide.html');

/**
 * Every item of one CARD_TIPS entry, by its key. Throws on a missing or empty entry — an empty list would
 * pass every "must not say" assertion below and fail nothing.
 * @param {string} key @returns {Array<{ html: string, adminOnly?: boolean, staffOnly?: boolean }>}
 */
function tipItems(key) {
    const entry = /** @type {any} */ (CARD_TIPS)[key];
    const items = entry ? entry.sections.flatMap((/** @type {any} */ sec) => sec.items) : [];
    if (!items.length) throw new Error(`al-copy-parity: CARD_TIPS['${key}'] not found in admin-tips.js, or empty`);
    return items;
}
/** One entry's words — its title, headings and every item — one item per line. @param {string} key */
function tipsText(key) {
    const entry = /** @type {any} */ (CARD_TIPS)[key];
    return [entry.title, ...entry.sections.map((/** @type {any} */ sec) => sec.heading ?? ''),
        ...tipItems(key).map(i => i.html)].join('\n');
}

describe('Annual Leave copy states the rule the save follows', () => {
    const al = tipsText('annual-leave');

    test('the Record Annual Leave tips teach no rest-day question — the retired one, or any', () => {
        assert.equal(/swapped working day|Yes, swapped|asked about/i.test(al), false,
            "admin-tips.js CARD_TIPS['annual-leave'] still teaches the question the range no longer asks");
    });

    test('and they say a rest day is SKIPPED, and where leave on one that counts is recorded — both audiences', () => {
        // Guard on the guard: both variants must be there, or a match could pass on one while the other still
        // taught the old rule.
        const variants = tipItems('annual-leave').filter(i => /date range/.test(i.html));
        assert.equal(variants.filter(i => i.adminOnly).length, 1, 'expected exactly one admin variant');
        assert.equal(variants.filter(i => i.staffOnly).length, 1, 'expected exactly one self-service variant');
        for (const line of variants.map(i => i.html)) {
            assert.match(line, /rest day<\/strong> in the range is skipped/i, `this variant does not say a rest day is skipped:\n  ${line.trim()}`);
            assert.match(line, /Change a Shift/, `this variant does not say where leave on a rest day is recorded:\n  ${line.trim()}`);
        }
    });

    test('RECORDING IS NOT ASKING: each audience reads that first, on both cards, and the hint says "once it’s agreed"', () => {
        for (const who of ['adminOnly', 'staffOnly']) assert.match(tipItems('annual-leave').find(i => /** @type {any} */ (i)[who])?.html ?? '', /agree.*does not ask for it/i, who);
        for (const who of ['adminOnly', 'staffOnly']) assert.match(tipItems('sick-days').find(i => /** @type {any} */ (i)[who])?.html ?? '', /does <strong>not<\/strong> report it.*unwell.*domestic.*emergency leave.*absence line.*hospital appointment.*manager/i, who);
        for (const [src, said] of [[adminHtml, 'Record leave once it’s agreed'], [adminSrc, 'Tell the absence line or your manager first'], [guide, 'agree leave or a hospital appointment with your manager; if you&rsquo;re unwell, or need domestic or emergency leave, tell the <strong>absence line</strong>']]) assert.ok(src.includes(said), said);
    });

    test('the PREVIEW tip says rest days are never in the count, and are named', () => {
        const preview = al.split('\n').find(l => l.includes('how many days of leave'));
        assert.ok(preview, "the preview tip ('how many days of leave') is no longer in this block");
        assert.match(preview, /rest days are never in that count/i);
        assert.match(preview, /named/i, 'the preview names each rest day it skips (admin-al.js), and the tip must say so');
    });

    test("the card's own hint says rest days in the range are skipped, and asks nothing", () => {
        const hint = /<span class="hint">([^<]*)<\/span>/.exec(
            adminHtml.slice(adminHtml.indexOf('id="alToggleHeader"')));
        assert.ok(hint, 'the Annual Leave card hint is not where this test looks for it');
        // NOT "never use a leave day": on ONE day, in Change a Shift, leave on a rest day does (owner; UX audit, 29 Dec 2026).
        assert.match(hint[1], /Sundays and rest days in the range are skipped/, 'the hint says nothing about a rest day');
        assert.doesNotMatch(hint[1], /never/i, 'and it contradicts the warning in Change a Shift');
        assert.equal(/asked/i.test(hint[1]), false, 'the hint promises a question the card no longer asks');
    });

    test('the Change a Shift tips teach the warning and its one answer', () => {
        const grid = tipsText('change-shift');
        assert.match(grid, /AL on a rest day<\/strong> — the row warns that leave there uses a leave day/);
        assert.match(grid, /Use a leave day/);
        assert.match(grid, /until you do, nothing in the week is saved/);
    });

    test('nothing REWRITES that hint at runtime — one sentence, one home', () => {
        // The self-service branch used to overwrite it with the pre-v23.75 sentence, so the members
        // least likely to know the rule were the only ones shown the wrong one (v23.90).
        assert.equal(/alHint\s*\)?\s*\.?\s*textContent\s*=/.test(adminSrc), false,
            'admin-app.js assigns the Annual Leave hint again — admin.html owns that sentence');
        // …BY ANY NAME (test audit, 22 Dec 2026). The line above looks for a variable called `alHint`, which nothing in
        // the app is called: the same rewrite through `querySelector('#alToggleHeader .hint')` left this green. The page
        // reaches for that element ONCE, with the two beside it, to say a member is no longer on the roster.
        const reaches = adminSrc.split('\n').filter(l => !l.trim().startsWith('//') && l.includes('#alToggleHeader .hint'));
        assert.equal(reaches.length, 1, `admin-app.js reaches for the Annual Leave hint ${reaches.length} times:\n  ${reaches.map(l => l.trim()).join('\n  ')}`);
        assert.match(reaches[0], /#alToggleHeader \.hint, #sickToggleHeader \.hint, #overridesToggleHeader \.hint/,
            'the one reach is no longer the not-on-the-roster line');
    });
});

describe('the Staff Guide teaches the same rule', () => {
    const section = guide.slice(guide.indexOf('id="sg-leave-absence"'),
        guide.indexOf('<h2', guide.indexOf('id="sg-leave-absence"') + 10));

    test('the Leave & Absence section is where this test thinks it is', () => {
        assert.ok(section.length > 200, 'sg-leave-absence sliced to nothing — re-anchor this test');
        assert.match(section, /Record Annual Leave/);
    });

    test('it teaches the range skipping rest days, and no question', () => {
        assert.match(section, /Rest days in a range are skipped/);
        assert.equal(/Yes, swapped|No — rest day, nothing recorded|will not save until every one is answered/.test(section), false,
            'the guide still teaches the question the range no longer asks');
    });

    test('and it sends a rest day that counts to Change a Shift, where the warning is taught', () => {
        assert.match(section, /use <strong>Change a Shift<\/strong>/);
        assert.match(guide, /select <strong>Use a leave day<\/strong>, or choose something else: until you do, nothing in the week is saved/i,
            'the Change a Shift section does not teach the warning');
    });
});

// ── CHRISTMAS LEAVE (whole-app review, 10 Nov 2026) ─────────────────────────────────────────────
// From Christmas 2026 a member whose pattern has them at work on 25 or 26 December is shown on
// annual leave that costs nothing (christmas-leave.js, owner 5 Nov 2026). The Staff Guide's marker
// key went on saying "🎄 Christmas (Rest by default)" — for 34 of 45 members on 25 December 2026 the
// opposite of what the calendar draws — because nothing tied the guide's markers to the app. Two
// ties: every marker the guide lists is one the calendar's own key shows, and the guide states the
// leave rule from the year the module starts it.
describe('the Staff Guide states the Christmas leave rule the calendar follows', () => {
    const indexHtml = read('./index.html');
    /** Strip the emoji presentation selector, which one file may carry and the other not. */
    const norm = (/** @type {string} */ s) => s.replace(/️/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
    const calendarKey = [...indexHtml.matchAll(
        /<span class="legend-text"><span aria-hidden="true">([^<]+)<\/span>\s*([^<]+)<\/span>/g)]
        .map(m => norm(`${m[1]} ${m[2]}`));
    const markersAt = guide.indexOf('<div class="markers">');
    // The markers block runs to the paragraph after it.
    const guideMarkers = [...guide.slice(markersAt, guide.indexOf('<p', markersAt))
        .matchAll(/<div class="marker">([^<]+)<\/div>/g)].map(m => norm(m[1]));
    const section = guide.slice(guide.indexOf('id="sg-calendar-markers"'),
        guide.indexOf('<h2', guide.indexOf('id="sg-calendar-markers"') + 10));

    test('the slices are where this test thinks they are', () => {
        assert.ok(markersAt !== -1 && guideMarkers.length >= 5,
            `found ${guideMarkers.length} Staff Guide markers — re-anchor this test`);
        assert.ok(calendarKey.some(k => k.startsWith('🎄')), "the calendar key's 🎄 item is not where this test looks");
    });

    test('every marker the guide lists is one the calendar key shows, icon and name', () => {
        const unknown = guideMarkers.filter(m => !calendarKey.includes(m));
        assert.deepEqual(unknown, [],
            'the Staff Guide lists a marker the calendar key does not show — the guide must name each '
            + `marker as the calendar does (index.html's legend): ${unknown.join(', ')}`);
    });

    test('it says Christmas leave applies from the year the module starts it, and costs nothing', () => {
        assert.doesNotMatch(guide, /Rest by default/i,
            'the Staff Guide says Christmas is Rest by default again — from '
            + `${CHRISTMAS_LEAVE_FROM_YEAR} a member due at work is shown on annual leave`);
        assert.match(section, new RegExp(`From ${CHRISTMAS_LEAVE_FROM_YEAR}\\b`),
            `the Calendar Markers section must say Christmas leave starts in ${CHRISTMAS_LEAVE_FROM_YEAR}`);
        assert.match(section, /AL\b/, 'the section must say the day shows as AL');
        assert.match(section, /not come off your allowance|not counted/i,
            'the section must say Christmas leave costs nothing — the misreading is "somebody booked leave for me"');
        assert.match(section, /in lieu/i, 'the section must mention the day in lieu for working 26 December');
    });
});

describe('ABSENCE copy is the one that still skips, and must not be swept with the rest', () => {
    const sick = tipsText('sick-days');

    test('the Record Absence tips still say rest days are skipped automatically', () => {
        // CLAUDE.md: the swap question is never wired to the Absence card. Being off sick on a rest
        // day costs nothing and asks nobody anything, so this sentence is TRUE here — and a
        // find-and-replace over the phrase above would have broken it.
        // Sundays left this sentence (R2-3, Nov 2026): a Sunday is skipped only where the roster already rests it,
        // and the same item says what happens to a rostered one. Rest days are still skipped, unasked.
        assert.match(sick, /rest days,[^.]{0,200}skipped for you/i,
            'the Absence tips no longer state the rule that flow actually follows');
    });

    test('and they do NOT mention the swap question', () => {
        assert.equal(/swapped/i.test(sick), false,
            'the Absence card has been told about a question it never asks');
    });

    // `absenceHiddenDates` (al-swapped-days.js) leaves a rest day's RDW or leave alone only where the absence would
    // not show — leave that used a leave day (`replacedType: 'shift'`) shows it, and work on Boxing Day
    // goes back to leave or rest (`isChristmasWorkRecord`; owner, 24 Dec 2026), so both are written. "Is left as it is", flat, told the manager otherwise.
    test('a rest day holding RDW or leave is left alone USUALLY — and the tips name the two that are recorded', () => {
        const item = sick.split('\n').find(l => l.includes('Rest Day Working or leave'));
        assert.ok(item, 'the Record Absence tip about a rest day holding RDW or leave is no longer in this block');
        assert.doesNotMatch(item, /Rest Day Working or leave is left as it is/, 'states the rule with no exception');
        assert.match(item, /leave on a rest day that used a leave day/i, 'the leave that is recorded over is not named');
        assert.match(sick, /down to work <strong>Boxing Day<\/strong>[^\n]*goes back to Annual Leave, or to a rest day/, 'what an absence does to a worked Boxing Day is not said');
    });
});

// Deleting a hand-entered change leaves a roster PDF upload's entry for that day standing: the day does not go back
// to "whatever the roster originally said", and a manager reading that expected the pattern back.
describe('Saved Changes says what a deleted day shows afterwards', () => {
    test('the roster upload\'s entry for the day, else the usual pattern', () => {
        const del = tipsText('saved-changes').split('\n').find(l => l.includes('(Delete)'));
        assert.ok(del, 'the Saved Changes delete tip is no longer in this block');
        assert.doesNotMatch(del, /originally said/, 'promises the original roster back, which an upload\'s entry overrides');
        assert.match(del, /<strong>Weekly roster<\/strong> entry if it has one/);
        assert.match(del, /otherwise to the usual pattern/);
    });
});
