// @lane unit
/**
 * day-detail-explains.test.mjs — IF A SYMBOL CAN APPEAR IN A CELL, THE DAY PANEL EXPLAINS IT IN
 * FULL WORDS.
 *
 * The rule is v22.89's, from an external review, and it is the one that makes the calendar usable
 * by somebody who has not learnt it: a member does not have to know what ⭐ or 🏷️ or 📋 means,
 * because tapping the cell says so. The panel is already the app's answer to "what is that thing?"
 * — `dayMarkers` was written for exactly that reason at v22.70, after the one surface where the
 * legend is read turned out to be the one surface the legend was missing from.
 *
 * What that rule needs in order to survive is a test, because the failure mode is silent and
 * arrives from the OTHER side. Nobody breaks it by editing the panel. It breaks when somebody adds
 * a new marker to a cell — a `::before` with an emoji in `index.css`, a new shift sentinel in
 * `shiftBadgeParts` — and never learns that a second surface owed that symbol an explanation. The
 * cell renders perfectly; the panel simply has nothing to say about the one thing the member
 * tapped it to ask about.
 *
 * ── DERIVED FROM THE SOURCE, NEVER RESTATED ────────────────────────────────────────────────────
 *
 * Every list here is read out of the files that own it: the marker emoji out of `index.css`'s own
 * `content:` declarations, the shift sentinels out of `shiftBadgeParts`' own branches. A
 * hand-written table checked by a hand-written test would reproduce the defect it is meant to catch
 * — the same reasoning as `paycalc-inventory.test.mjs`, whose first contract drives the real key
 * builders out of the tree.
 *
 * `calendar-renderer.js` is imported for real. Its graph reaches the gstatic Firebase SDK only through
 * `calendar-member.js` and `calendar-overrides.js`, neither of which the three functions under test
 * read, so those two are replaced with inert stand-ins and everything else — `roster-data.js`,
 * `override-utils.js`, the renderer itself — is the shipped module. Until 25 Nov 2026 the functions
 * were SLICED out of the source text and run through `new Function` with their dependencies passed in
 * by hand: a copy of the code, which broke on any move of it, and whose dependency list was this file's
 * own guess at what the renderer imports.
 *
 * The second half of the file is the same subject from the other side: WHERE THE PANEL MUST SAY
 * NOTHING. `weekContext` has one silence that is easy to delete and impossible to see — a member on
 * a fixed line has no rotating week, and printing the number anyway would name a cycle position
 * that does not exist. It is checked against the REAL roster table, because a mock would only
 * restate the assumption.
 *
 * Part of test:unit — two module stand-ins, no emulator, nothing installed.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sheetFiles } from '../scripts/app-pages.mjs';

import { shiftBadgeParts, getWeekNumberForDate, teamMembers } from '../roster-data.js';
import { OTHER_FLAVOURS } from '../override-utils.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { publicNames } from './lib/source-scan.mjs';

const RENDERER = readFileSync('./calendar-renderer.js', 'utf8');
// The Calendar's whole sheet, its files joined (STYLESHEET_PARTS): the cell markers are index.css's, the panel index-panels.css's.
const CSS      = sheetFiles('index.css').map(f => readFileSync(`./${f}`, 'utf8')).join('\n');
const HTML     = readFileSync('./index.html', 'utf8');
const DATA     = readFileSync('./roster-data.js', 'utf8');

// The renderer's two routes to the Firebase SDK. Neither is read by shiftWords, dayMarkers or
// weekContext; a call into either would be a change to what this file tests, so each one throws.
const unused = (/** @type {string} */ what) => () => { throw new Error(`the day panel's words read ${what}`); };
mock.module('../calendar-member.js', { namedExports: { getCurrentMember: unused('the member on screen') } });
mock.module('../calendar-overrides.js', { namedExports: {
    rosterOverridesCache: new Map(),
} });
const { dayMarkers, weekContext } = await import('../calendar-renderer.js');
const { shiftWords, shiftExplanation } = await import('../shift-words.js');
const { GLOSSARY } = await import('../glossary.js');

// THE WORDS FOR A DAY ARE ONE LADDER (shift-words.js), which takes SHIFT_KIND_LABELS from roster-data.js. The
// renderer imports it, and Team Week View names its cells with it rather than a ladder of its own: its own said
// "Spare" where the Calendar says "Spare day", and kept a second copy of the Christmas words and of the kind emoji.
const WORDS = readFileSync('./shift-words.js', 'utf8');
const TEAM  = publicNames(readFileSync('./calendar-team-view.js', 'utf8'));
assert.match(WORDS, /\bSHIFT_KIND_LABELS\b[^;]*from '\.\/roster-data\.js'/, 'shift-words.js no longer takes SHIFT_KIND_LABELS from roster-data.js');
assert.match(RENDERER, /from '\.\/shift-words\.js'/, 'calendar-renderer.js keeps a ladder of its own');

test('Team Week View names a day in the Calendar\'s words — no ladder, Christmas line or kind emoji of its own', () => {
    for (const name of ['shiftWords', 'CHRISTMAS_LEAVE_WORDS']) {
        assert.match(TEAM, new RegExp(`import \\{[^}]*\\b${name}\\b[^}]*\\} from '\\./shift-words\\.js';`), `Team View no longer takes ${name} from shift-words.js`);
    }
    assert.match(TEAM, /\? CHRISTMAS_LEAVE_WORDS\b/, 'uncounted Christmas leave no longer takes the Calendar\'s words');
    assert.doesNotMatch(TEAM, /label: ['`]/, 'a cell label written out in Team View');
    assert.doesNotMatch(TEAM, /'Annual Leave \(Christmas, not counted\)'/, 'a second copy of CHRISTMAS_LEAVE_WORDS');
    assert.doesNotMatch(TEAM, /'☀️'|'🌙'|'🦉'/, 'a kind emoji map beside shiftBadgeParts');
});

describe('every marker a CELL can wear, the panel names', () => {
    // The emoji a calendar cell can display, read out of the stylesheet that draws them. Scoped to
    // `.calendar-day` pseudo-elements so the legend, the badges and the rest of the page do not
    // wander into the set.
    const cellEmoji = new Set(
        [...CSS.matchAll(/\.calendar-day\.[a-z-]+::(?:before|after)\s*\{[^}]*?content:\s*'([^']+)'/g)]
            .map(m => m[1])
            .filter(v => v && v !== 'none' && v !== ''),
    );

    test('the scan finds the markers at all — or every assertion below is vacuous', () => {
        assert.ok(cellEmoji.size >= 5,
            `expected the cell marker emoji to be found in index.css, got ${cellEmoji.size}. ` +
            'If the markers moved to another mechanism, this scan must move with them — a contract ' +
            'that silently matches nothing passes for the wrong reason.');
    });

    test('every one of them is a marker the panel can name', () => {
        const named = new Set(dayMarkers({
            isToday: true, isBH: true, isXmas: true, isEaster: true, isPay: true, isCutoff: true,
        }).map(m => m.icon));
        const orphans = [...cellEmoji].filter(e => !named.has(e));
        assert.deepEqual(orphans, [],
            'these emoji can appear on a calendar cell and `dayMarkers` does not emit them, so the ' +
            'day panel — the one place a member goes to ask what a symbol means — cannot explain ' +
            'them. Add each to `dayMarkers` with the words it stands for:\n  ' + orphans.join('\n  '));
    });

    test('a marker is never half a marker', () => {
        for (const m of dayMarkers({ isToday: true, isBH: true, isXmas: true,
                                     isEaster: true, isPay: true, isCutoff: true })) {
            assert.ok(m.icon && m.icon.trim(), `marker "${m.label}" has no icon`);
            assert.ok(m.label && m.label.trim(), `marker "${m.icon}" has no words — which is the ` +
                'whole failure this file exists to prevent: a symbol shown back to the member ' +
                'with nothing said about it');
        }
    });

    test('the Glossary draws a bank holiday and the pay cut-off with the calendar\'s own markers', () => {
        const icon = Object.fromEntries(dayMarkers({ isBH: true, isCutoff: true }).map(m => [m.label, m.icon]));
        for (const g of [{ is: 'Bank holiday', term: 'BH' }, { is: 'Pay cut-off', term: 'Pay cut-off' }]) assert.equal(GLOSSARY.find(e => e.term === g.term)?.icon, icon[g.is], g.is);
    });

    test('Today is the one marker with no cell emoji, and it still carries a glyph', () => {
        // The cell tints the day NUMBER for today rather than adding an icon, so this one is
        // deliberately in the panel's set and not in the stylesheet's. It gets a glyph anyway
        // because a chip row where one chip alone had none reads as a chip that failed to load.
        const today = dayMarkers({ isToday: true }).find(m => m.label === 'Today');
        assert.ok(today && today.icon, 'the Today chip must still carry a glyph of its own');
        // This read `… || true`, so it could never fail. The title is the claim: of every marker the
        // panel can name, Today alone is drawn in no cell. A cell that started wearing 📍, or a new
        // panel-only chip, now has to be decided here rather than slipping past.
        const all = dayMarkers({ isToday: true, isBH: true, isXmas: true, isEaster: true, isPay: true, isCutoff: true });
        assert.deepEqual(all.filter(m => !cellEmoji.has(m.icon)).map(m => m.label), ['Today'],
            'Today must be the one marker with no cell emoji — its cell tints the day number instead of adding an icon');
    });
});

describe('every shift a CELL can wear, the panel says in full words', () => {
    // The sentinels come out of `shiftBadgeParts`' own branches, so a shift kind added there fails
    // here rather than quietly acquiring a badge with no words behind it.
    const SENTINELS = [...new Set(
        [...DATA.slice(DATA.indexOf('export function shiftBadgeParts')).split('\n}\n')[0]
            .matchAll(/\b\w+ === '([A-Z]+)'/g)].map(m => m[1]),
    )];

    test('the sentinel scan finds them — or the assertions below are vacuous', () => {
        assert.ok(SENTINELS.length >= 5,
            `expected shiftBadgeParts' sentinels to be found, got [${SENTINELS}]`);
        for (const expected of ['RD', 'AL', 'SICK', 'RDW', 'SPARE']) {
            assert.ok(SENTINELS.includes(expected), `${expected} missing from the derived list`);
        }
    });

    const OTHER_VALUES = Object.keys(OTHER_FLAVOURS);
    const VALUES = () => [
        ...SENTINELS,
        '07:00-16:00', '22:00-06:00',           // a timed turn, and one that crosses midnight
        ...OTHER_VALUES,                         // every Other flavour
        ...OTHER_VALUES.map(f => `${f} RDW`),    // and its rest-day-worked form
        `${OTHER_VALUES[0]} 09:00-17:00`,        // and its timed form
    ];

    test('each has a badge emoji — that is what appears in the cell', () => {
        for (const v of VALUES()) {
            const { emoji } = shiftBadgeParts(v);
            assert.ok(emoji && emoji.trim(), `no badge emoji for "${v}"`);
        }
    });

    test('each has full words — that is what the panel says about it', () => {
        for (const v of VALUES()) {
            const words = shiftWords(v);
            assert.ok(words && words.trim(), `no words for "${v}"`);
            assert.notEqual(words.trim(), v,
                `"${v}" is explained by repeating itself. The panel exists to turn the cell's short ` +
                'form into something a member who has not learnt the app can read.');
        }
    });

    test('a value the app itself calls Unknown is not described as a Late shift', () => {
        // `shiftBadgeParts` has an explicit ❓/"Unknown" branch, so an unparseable value is a state
        // the app believes it can be in. The kind ladder below it has no such branch — every time
        // that is not an early or a night is a LATE — so the same value the cell flags as
        // unreadable was being given a confident, wrong name in the panel. A member reading "Late
        // shift" over a cell wearing ❓ has been told two different things about one day, and only
        // one of them admits to not knowing.
        const badge = shiftBadgeParts('SEE MANAGER');
        assert.equal(badge.word, 'Unknown', 'precondition: the badge calls this Unknown');
        const words = shiftWords('SEE MANAGER');
        assert.ok(!/early shift|late shift|night shift/i.test(words),
            `the panel called an unrecognised value "${words}". The cell wears ❓ Unknown for it, ` +
            'so the panel must not name a shift kind it cannot know.');
    });

    test('an EMPTY value is the rest day its badge says', () => {
        // `shiftBadgeParts('')` is 🏠 Rest, and the kind ladder read the same value as a LATE —
        // "Late shift " beside a Rest badge (review, Dec 2026).
        assert.equal(shiftBadgeParts('').word, 'Rest', 'precondition: the badge calls an empty value Rest');
        assert.equal(shiftWords(''), 'Rest day');
    });
});

// A KIND WHOSE NAME DOES NOT SAY WHAT IT IS GETS ONE SENTENCE (28 Nov 2026). "Spare day", "Rest Day
// Working" and "Training" name a day without saying what it means for the member — standby, extra work
// paid as overtime, a duty paid as the day underneath — so the panel adds that sentence under the shift.
describe('the three kinds whose name does not explain them get a sentence that does', () => {
    test('a Spare day says it is standby, with the shift given nearer the day', () => {
        assert.equal(shiftExplanation('SPARE', false), 'On standby: the shift to work is given nearer the day.');
    });
    test('Rest Day Working says it is a rest day worked as extra, paid as overtime', () => {
        assert.equal(shiftExplanation('RDW', false), 'A rest day worked as extra, paid as overtime.');
        assert.equal(shiftExplanation('RDW', false, new Date(2026, 10, 19)), shiftExplanation('RDW', false), 'a Thursday');
    });
    // Both can be a day the roster had a shift on, and the panel says so in its next line (audit, 27 Dec 2026).
    test('…but a Sunday, or Boxing Day whatever day it falls on, is never called a rest day', () => {
        assert.equal(shiftExplanation('RDW', false, new Date(2026, 10, 22)), 'A Sunday shift is Rest Day Working, paid as overtime, because Sundays are not part of the contract.');
        for (const year of [2026, 2027]) assert.equal(shiftExplanation('RDW', false, new Date(year, 11, 26)), 'A shift on Boxing Day is Rest Day Working, paid at the Boxing Day rate.');
    });
    test('every Other flavour says it stands in for the turn, and its rest-day form says how it is paid', () => {
        for (const f of Object.keys(OTHER_FLAVOURS)) {
            assert.match(shiftExplanation(f, false), /^Training, a meeting or another duty in place of the usual turn/, f);
            assert.match(shiftExplanation(`${f} 09:00-17:00`, false), /in place of the usual turn/, `${f} timed`);
            assert.match(shiftExplanation(`${f} RDW`, false), /on a rest day, paid as Rest Day Working\.$/, `${f} RDW`);
            assert.match(shiftExplanation(f, true), /on a rest day, paid as Rest Day Working\.$/, `${f} derived`);
        }
    });
    test('a kind whose name already says it gets no sentence', () => {
        for (const v of ['RD', 'OFF', 'AL', 'SICK', '07:00-16:00', '22:00-06:00', 'SEE MANAGER']) {
            assert.equal(shiftExplanation(v, false), '', v);
        }
    });
});

describe('the panel has somewhere to put each explanation', () => {
    // Cheap, and it is the half that a CSS or markup tidy-up breaks: the rules above can all pass
    // while the element that would show the answer has been renamed out from under them.
    for (const [id, what] of [
        ['dayDetailShiftGlyph',  "the shift's own kind glyph"],
        ['dayDetailShiftWords',  'the shift in full words'],
        ['dayDetailExtras',      'the day-marker chips'],
        ['dayDetailCutoffPaid',  'the payday a cut-off\'s shifts are paid on'],
        ['dayDetailCutoffNext',  'the payday the shifts after it are paid on'],
        ['dayDetailWeek',        'the roster week'],
        ['dayDetailWho',         'whose day it is'],
        ['dayDetailAsRostered',  'the unchanged-day confirmation'],
        ['dayDetailKindNote',    'what a Spare, Rest Day Working or Other day means'],
        ['dayDetailLeaveBtn',    'the annual-leave route to the recorded dates'],
        ['dayDetailAbsenceBtn',  'the absence route to the recorded dates'],
        ['dayDetailTeamBtn',     'the route to who is on with the member (Team View)'],
        ['dayDetailEditBtn',     'the route to Admin with this day open to change'],
        ['dayDetailActions',     'the row the routes share'],
    ]) {
        test(`index.html still has ${what} (#${id})`, () => {
            assert.ok(HTML.includes(`id="${id}"`), `#${id} is gone from index.html`);
        });
    }

    test('the class each of them needs is defined in index.css', () => {
        for (const cls of ['day-detail-head', 'day-detail-week', 'day-detail-who', 'day-detail-asrostered',
                           'ddr-tick', 'ddm-chip', 'day-detail-cutoff', 'ddk-name', 'day-detail-leave-btn', 'day-detail-absence-btn', 'day-detail-team-btn', 'day-detail-edit-btn', 'day-detail-actions']) {
            assert.ok(CSS.includes(`.${cls}`), `.${cls} is used by the panel and not defined`);
        }
    });

    test('its sentences are never balanced: that stops every line early and leaves the right of the panel white', () => {
        const rule = /\.day-detail-leaveyear \{([^}]*)\}/.exec(CSS)?.[1] ?? '';
        assert.match(rule, /text-wrap: var\(--wrap-prose\)/);
    });

    // THE ROW MUST DISAPPEAR WITH ITS CHILDREN (v22.98). The behaviour is asserted in
    // e2e/calendar-day-detail.spec.js, which is where it belongs; this is the cheap half that says the RULE is
    // still written, because deleting one selector is how it would go — and the day it goes, every
    // ordinary day gains 12px under a panel with no actions and nothing anywhere reports it.
    test('an action row with nothing to show collapses itself', () => {
        assert.match(CSS, /\.day-detail-actions:not\(:has\(> :not\(\[hidden\]\)\)\)\s*\{[^}]*display:\s*none/,
            'the empty-row guard is gone: a panel with no actions will draw the row\'s margin anyway');
    });

    // The verb is what made the pair fit on one line — 295px of labels against 288px of content
    // width, measured. A label that grows back to "View …" silently returns the panel to a stacked
    // 76px block, and no assertion about the ROW would notice, because it would still be a row.
    // The VISIBLE label: the button's whole content with its aria-hidden emoji tile and any tags taken out. Reading only
    // up to the first `<` read the empty text before the tile, so this could never fail.
    test('no action label carries the redundant verb', () => {
        for (const id of ['dayDetailLeaveBtn', 'dayDetailAbsenceBtn', 'dayDetailPayBtn']) {
            const m = new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</(?:a|button)>`).exec(HTML);
            assert.ok(m, `#${id} is gone from index.html`);
            const label = m[1].replace(/<span[^>]*aria-hidden="true"[^>]*>[\s\S]*?<\/span>/g, '').replace(/<[^>]*>/g, '').trim();
            assert.ok(label, `#${id} has no visible label to check`);
            assert.doesNotMatch(label, /^View\b/i, `#${id} reads "${label}" — the verb costs the row the width it needs`);
        }
    });
});

describe('the roster week: stated where it is true, silent where it is not', () => {
    /** INVENTED colleagues (test-fixtures/invented-members.mjs), one of each shape the panel tells apart. */
    const SHAPES = {
        'D. Irexample': inventedRow({ name: 'D. Irexample', rosterType: 'bilingual', currentWeek: 3, bilingualContract: true }),
        'Q. Fixedexample': inventedRow({ name: 'Q. Fixedexample', rosterType: 'fixed' }),
        'S. Boyexample': inventedRow({ name: 'S. Boyexample', currentWeek: 10,
            rosterChanges: [{ from: new Date(2026, 5, 28), rosterType: 'fixed', currentWeek: 4 }] }),
    };
    /** @param {string} name */
    const member = (name) => {
        const m = /** @type {Record<string, any>} */ (SHAPES)[name] ?? teamMembers.find(x => x.name === name);
        assert.ok(m, `${name} is no longer on the roster`);
        return m;
    };
    const D = (y, mo, d) => new Date(y, mo, d);

    test('a rotating member gets their roster\'s own words and that date\'s number', () => {
        // Every rotating type, because the prefix is per-roster and the panel must not invent one.
        for (const [name, prefix] of [['G. Miller', 'CEA Week'], ['D. Irexample', 'BL Week']]) {
            const out = weekContext(member(name), D(2026, 8, 18));
            assert.match(out, new RegExp(`^${prefix} \\d+$`),
                `${name} should read "${prefix} N", got "${out}"`);
        }
    });

    test('a FIXED line says nothing — its number names a PATTERN, not a position in a cycle', () => {
        // Q. Fixedexample sits on fixed pattern 1. `getWeekNumberForDate` returns 1 for them, and printed
        // as "Week 1" that reads as the first week of a rotation they are not on. The header makes
        // the same call from the same empty `weekPrefix`, which is what keeps the two consistent.
        const fixedexample = member('Q. Fixedexample');
        assert.equal(getWeekNumberForDate(D(2026, 8, 18), fixedexample), 1,
            'precondition: the number function still returns the pattern id, which is the trap');
        assert.equal(weekContext(fixedexample, D(2026, 8, 18)), '',
            'a fixed line has no rotating week and the panel must not state one');
    });

    test('it resolves per DATE, so a scheduled roster move is honoured on both sides of it', () => {
        // S. Boyexample moves from the main rotation onto a fixed line on 28 Jun 2026. One member, two
        // answers, decided by the date — which is the whole reason this is not read off the member
        // record. It is also where the panel BEATS the header: that month is a transition month, so
        // the header suppresses its week label entirely and the panel is the only place left to ask.
        const boyexample = member('S. Boyexample');
        assert.match(weekContext(boyexample, D(2026, 5, 1)), /^CEA Week \d+$/,
            'before the move they are on the rotation');
        assert.equal(weekContext(boyexample, D(2026, 6, 1)), '',
            'after it they are on a fixed line, and the week must fall silent');
    });

    test('no member, or no date, is silence rather than a guess', () => {
        assert.equal(weekContext(null, D(2026, 8, 18)), '');
        assert.equal(weekContext(member('G. Miller'), null), '');
    });

    test('every member on the roster either gets words and a number, or nothing at all', () => {
        // The shape contract, across the whole real table: never a bare number, never a dangling
        // prefix, never "undefined".
        for (const m of teamMembers) {
            const out = weekContext(m, D(2026, 8, 18));
            assert.ok(out === '' || /^[A-Za-z]+ Week \d+$/.test(out),
                `${m.name} produced "${out}" — a week is either stated in full or not at all`);
        }
    });
});
