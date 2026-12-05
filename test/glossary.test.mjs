// @ts-check
// @lane hygiene
/**
 * glossary.test.mjs — "Glossary" (glossary.js): the words the owner asked for, one line each, and the test
 * that decides which `?` panels end with a link to it.
 * Run: node scripts/run-tests.mjs test/glossary.test.mjs   (part of `npm run test:hygiene`)
 *
 * The wiring — the drawer row, the link at a panel's foot, the panel redrawn in place — is a browser's to show
 * (e2e/glossary.spec.js).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLOSSARY, GLOSSARY_GROUPS, GLOSSARY_TITLE, glossaryLabel, mentionsGlossaryTerm } from '../glossary.js';

describe('the words', () => {
    test('the words, each once, under their headings, in the order a newcomer meets them', () => {
        // The owner's six (26 Nov 2026); the badges, grades and pay words the pages use without explaining (28 Nov 2026);
        // then, from the Glossary's audit the same day, the words still missing and four headings to find them under.
        assert.deepEqual(GLOSSARY_GROUPS, ['Days on your calendar', 'Pay', 'Grades and rosters', 'Travel']);
        assert.deepEqual(GLOSSARY.map(g => g.term), ['Early, Late, Night', 'Turn', 'RD', 'RDW', 'Sunday', 'AL', 'Absent', 'Spare',
            'Other', 'Swap', 'BH', 'Christmas leave', 'Lieu day', 'Pay cut-off', 'Year to Date', 'HPP', 'Back pay', 'London Allowance',
            'Tax code', 'NI', 'Pension', 'Student loan', 'CEA', 'CES', 'Dispatcher', 'Bilingual contract', 'Link', 'Cover week', 'FIP']);
        for (const g of GLOSSARY) assert.ok(GLOSSARY_GROUPS.includes(g.group), `${g.term}: a heading the panel draws`);
        // Each heading's words sit together, so the panel's order is the list's order.
        const seen = GLOSSARY.map(g => g.group).filter((h, i, all) => h !== all[i - 1]);
        assert.deepEqual(seen, GLOSSARY_GROUPS, 'one run of words per heading, in the headings\' order');
    });

    test('a short form is shown with what it stands for, and its line does not repeat it', () => {
        // "RD: Rest day: a day off…" read with two colons; it is "RD — Rest day", then the line.
        assert.equal(glossaryLabel(/** @type {any} */ (GLOSSARY.find(g => g.term === 'RD'))), 'RD \u2014 Rest day');
        for (const g of GLOSSARY.filter(e => e.full)) assert.ok(!g.line.startsWith(/** @type {string} */ (g.full)), `${g.term}: the line does not open on its own name`);
        for (const term of ['RD', 'RDW', 'AL', 'BH', 'HPP', 'NI', 'CEA', 'CES']) assert.ok(GLOSSARY.find(g => g.term === term)?.full, `${term} says what it stands for`);
    });

    test('the facts the audit corrected: Other on a rest day, a Sunday worked, and which January pays which year', () => {
        // resolveOtherPay (other-day.js) pays an Other day on a rest day as RDW, not as "the day it replaces".
        assert.match(GLOSSARY.find(g => g.term === 'Other')?.line ?? '', /on a rest day, as RDW/);
        // Sundays are not contracted: a Sunday worked is RDW (the payslip's "RDW Sun 1.5"), and SUNDAY_FORBIDDEN_TYPES.
        assert.match(GLOSSARY.find(g => g.term === 'RDW')?.line ?? '', /or on a Sunday/);
        assert.match(GLOSSARY.find(g => g.term === 'Sunday')?.line ?? '', /leave and absences are not recorded/);
        // paycalc-calc.js: January 2027 carries 2025/26's premium — the tax year before, not this one.
        assert.match(GLOSSARY.find(g => g.term === 'HPP')?.line ?? '', /each January for the tax year before/);
    });

    test('Christmas leave is never on a Sunday, as the calendar draws it (5 Dec 2026)', async () => {
        // christmas-leave.js rule 2: a Sunday 25 or 26 December is not contracted, so it is never shown as leave —
        // 26 December 2027 is one. The line promised leave on it to anybody whose pattern had them at work.
        const { isChristmasDueByPattern } = await import('../christmas-leave.js');
        const sunday = new Date(2027, 11, 26);
        assert.equal(sunday.getDay(), 0, 'premise: 26 December 2027 is a Sunday');
        assert.equal(isChristmasDueByPattern(sunday, '06:00-14:00'), false, 'premise: the calendar shows no Christmas leave on it');
        assert.match(GLOSSARY.find(g => g.term === 'Christmas leave')?.line ?? '', /\(never on a Sunday\)/);
    });

    test('Spare is not a day at work: a Spare week works four of its days', () => {
        // It said "you are at work that day", and a Spare week off uses four days of leave, not six (admin-tips.js).
        const spare = GLOSSARY.find(g => g.term === 'Spare')?.line ?? '';
        assert.doesNotMatch(spare, /at work that day/);
        assert.match(spare, /four of its days/);
    });

    test('the shift classes are the app\'s own boundaries, in 24-hour times', () => {
        assert.match(GLOSSARY.find(g => g.term === 'Early, Late, Night')?.line ?? '', /04:00 to 10:59.*11:00 to 20:59.*21:00 to 03:59/);
    });

    test('one line each: one sentence, no line break, short enough to read at a glance', () => {
        for (const { term, line } of GLOSSARY) {
            assert.doesNotMatch(line, /\n/, term);
            assert.match(line, /^[A-Z][^.]*\.$/, `${term}: one sentence, ending with its full stop`);
            assert.ok(line.length <= 140, `${term}: ${line.length} characters`);
        }
    });

    test('no figure of pay or allowance — those have one home each (rule 2)', () => {
        for (const { term, line } of GLOSSARY) assert.doesNotMatch(line, /£|%|\b\d+(\.\d+)? (hours|days)\b|\b(3[24]|22)\b/, term);
    });

    test('the app\'s own words: Year to Date spelled out, the two payslip figures by name, never "sick"', () => {
        const all = GLOSSARY.map(g => g.line).join(' ');
        assert.doesNotMatch(all, /\bYTD\b|\bsick/i);
        assert.match(GLOSSARY.find(g => g.term === 'Year to Date')?.line ?? '', /Taxable Pay and Tax\sPaid/);
    });

    test('the panel title has no emoji: it is the dialog\'s name, read out', () => {
        assert.doesNotMatch(GLOSSARY_TITLE, /\p{Extended_Pictographic}/u);
    });

    test('the drawer row says the panel\'s title, so a reader knows where they have arrived', () => {
        assert.match(readFileSync('nav-panel-markup.js', 'utf8'), new RegExp(`<span class="nav-link-title">${GLOSSARY_TITLE}</span>`));
    });
});

describe('mentionsGlossaryTerm — which panels end with the link', () => {
    test('each word, short form and long', () => {
        for (const text of ['Shows as RDW 1.25 on your payslip', 'Use Rest Day Working', 'Record AL here', 'Annual Leave you have booked',
            'A Spare week', 'the pay cut-off', 'Pay cut-off dates', 'a day in lieu', 'Your Year to Date figures', 'year to date',
            'Early, Late and RD, a rest day', 'a rest day in the range', 'Record Absent', 'BH 1.25', 'a bank holiday', 'HPP is paid',
            'your Holiday Pay Premium', 'For a CEA or CES', 'A Dispatcher’s Spare days', 'a cover week falls', 'Until the new link starts',
            'today’s link beside the proposals', 'the link it would replace', 'a swapped working day', 'Changed from Christmas leave',
            'in place of the usual turn', 'Pay Rise Back Pay', 'London Allowance is not included', 'your tax code', 'National Insurance',
            'a student loan plan', 'Book your FIP trip', 'NI comes off', 'not the bilingual contract',
            // Pension and Sunday were in the list but never looked for: the detector is the entries' own `match` now.
            'your pension comes off first', 'Sundays are not contracted', 'leave on a Sunday', 'a Sunday worked']) {
            assert.equal(mentionsGlossaryTerm(text), true, text);
        }
    });

    test('not the ordinary word, a word inside another, or markup', () => {
        for (const text of ['If you have a spare moment', 'Totals for the year', 'Additional hours', 'normal shifts', 'answers close at the cut-off',
            '<span class="AL RDW" data-x="Spare">Nothing here</span>', '',
            // "absent" lower case is the ordinary word; RD is not inside RDW-like words; a web address is "a new link".
            'when the figure is absent', 'BRDGE', 'gives every file a new link', 'a link that opens the newest issue', 'Late answers still count',
            // "turn" alone is the verb; only a shift's turn is the railway word.
            'Turn on notifications', 'take a turn', 'Sunday 13 December']) {
            assert.equal(mentionsGlossaryTerm(text), false, text);
        }
    });

    test('every word looked for is in the list, and every word in the list is looked for unless it says why not', () => {
        // Early, Late, Night and Other are ordinary words at the start of a sentence (glossary.js).
        const unlooked = GLOSSARY.filter(g => !g.match?.length).map(g => g.term);
        assert.deepEqual(unlooked, ['Early, Late, Night', 'Other']);
    });

    test('a word in a panel\'s markup counts once the tags are gone', () => {
        assert.equal(mentionsGlossaryTerm('<strong>RDW</strong> is overtime'), true);
        assert.equal(mentionsGlossaryTerm('&nbsp;AL&nbsp;'), true, 'an entity beside it is not a letter');
    });
});
