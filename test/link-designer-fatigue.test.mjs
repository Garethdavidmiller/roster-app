// @lane hygiene
/**
 * link-designer-fatigue.test.mjs — the ORR p3 fatigue factors, assessed against a link design.
 * Run: node scripts/run-tests.mjs test/link-designer-fatigue.test.mjs   (part of `npm run test:hygiene`)
 *
 * WHY THE WEIGHTING HERE. This module's output goes in front of a manager assessing a roster
 * proposal for fatigue. The dangerous failure is not a wrong number — it is a design that shows NO
 * findings and is read as approved. So the cases below lean hard on:
 *
 *   · the boundaries (05:00 is early, 07:00 is not — an off-by-one here silently reclassifies a
 *     whole morning);
 *   · FF11 being genuinely DIFFERENT from the consecutive-worked-days check it looks like;
 *   · the night factors flipping from "not applicable" to "present" the moment a night duty
 *     appears, because that is the one case where silence would be indistinguishable from safety.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    dutyMinutes, isEarlyStart, isVeryEarlyStart, coversNightWindow,
    toSequence, longestRunBetween48hBreaks, longestWorkedRun, longestRunOf,
    earlyBlocksWithShortRecovery, maxHoursInAny7Days, worstHoursInAny7Days, COVER_DUTY_MINUTES, startTimeJumps, rotationDirection,
    assessFatigue,
} from '../link-designer-fatigue.js';
import { CONTRACTED_HOURS_PER_WEEK, SPARE_WORKED_DAYS } from '../link-designer-design.js';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/** Build patterns from an array of 7-day arrays. */
const design = (...weeks) => {
    const p = {};
    weeks.forEach((w, i) => { p[String(i + 1)] = Object.fromEntries(DAYS.map((d, j) => [d, w[j]])); });
    return p;
};
const RD = 'RD';
const EARLY = '06:20-14:20';
const LATE  = '15:25-23:55';
const SPARE = 'SPARE';
const MID   = '11:00-19:30';

describe('dutyMinutes', () => {
    test('a normal duty', () => assert.equal(dutyMinutes('06:20-14:20'), 8 * 60));
    test('RD and SPARE carry no times', () => {
        assert.equal(dutyMinutes('RD'), null);
        assert.equal(dutyMinutes('SPARE'), null);
        assert.equal(dutyMinutes(''), null);
    });
    test('a duty running past midnight gains 24h rather than going negative', () => {
        // Nothing on the current link does this — duties finish 23:55 — but a designer can type one,
        // and the naive subtraction reports MINUS 15.5 hours.
        assert.equal(dutyMinutes('16:00-00:30'), 8 * 60 + 30);
        assert.equal(dutyMinutes('22:00-06:00'), 8 * 60);
    });
});

describe('start-time classification — the boundaries are the whole rule', () => {
    test('FF2 early window is 05:00 inclusive to 07:00 exclusive', () => {
        assert.equal(isEarlyStart('05:00-13:00'), true, '05:00 is an early start');
        assert.equal(isEarlyStart('06:59-14:00'), true);
        assert.equal(isEarlyStart('07:00-15:00'), false, '07:00 is NOT an early start');
        assert.equal(isEarlyStart('04:59-13:00'), false, 'before 05:00 is FF3, not FF2');
    });
    test('FF3 is strictly before 05:00', () => {
        assert.equal(isVeryEarlyStart('04:59-13:00'), true);
        assert.equal(isVeryEarlyStart('05:00-13:00'), false);
    });
    test('a value with no parseable time is neither', () => {
        for (const s of ['RD', 'SPARE', 'OFF', '']) {
            assert.equal(isEarlyStart(s), false);
            assert.equal(isVeryEarlyStart(s), false);
        }
    });
});

describe('coversNightWindow (FF1)', () => {
    test('a duty finishing 23:55 does not — the link ends before midnight', () => {
        assert.equal(coversNightWindow('15:25-23:55'), false);
    });
    test('a duty crossing midnight does', () => {
        assert.equal(coversNightWindow('16:00-00:30'), true);
        assert.equal(coversNightWindow('22:00-06:00'), true);
    });
    test('a duty starting inside the window does', () => {
        assert.equal(coversNightWindow('03:00-11:00'), true);
    });
});

describe('longestRunBetween48hBreaks (FF11) — NOT the same rule as consecutive worked days', () => {
    test('a single rest day does not reset the count, but two do', () => {
        // six on, ONE off, six on: FF11 sees a 12-shift run; the consecutive-days check sees 6.
        const oneOff = design([EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
                              [EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, RD]);
        const seqA = toSequence(oneOff, 2);
        assert.equal(longestWorkedRun(seqA), 6, 'the existing check counts consecutive worked days');
        // No two rest days sit together anywhere here, so there is NO 48h break in the rotation at
        // all: the answer is every worked day in the cycle (12), not the sequence length (14, which
        // would count the rest days as shifts) and not 6.
        assert.equal(longestRunBetween48hBreaks(seqA), 12, 'FF11 counts shifts between 48h breaks');

        // five on, TWO off: the 48h break resets it, so both agree.
        const twoOff = design([EARLY, EARLY, EARLY, EARLY, EARLY, RD, RD],
                              [EARLY, EARLY, EARLY, EARLY, EARLY, RD, RD]);
        const seqB = toSequence(twoOff, 2);
        assert.equal(longestWorkedRun(seqB), 5);
        assert.equal(longestRunBetween48hBreaks(seqB), 5);
    });
    test('an all-worked rotation is capped at its own length, not doubled by the wrap lap', () => {
        const all = design([EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, EARLY]);
        assert.equal(longestRunBetween48hBreaks(toSequence(all, 1)), 7);
        assert.equal(longestWorkedRun(toSequence(all, 1)), 7);
    });
    test('a rotation with NO 48h break anywhere returns every worked day, not the cycle length', () => {
        // The person never gets a 48h break at all. Reporting the sequence length would count rest
        // days as shifts; reporting the longest worked run would imply the break exists.
        const noBreak = design([EARLY, EARLY, RD, EARLY, EARLY, RD, EARLY]);
        const seq = toSequence(noBreak, 1);
        assert.equal(longestWorkedRun(seq), 3, 'wraps: fri, sun, mon');
        assert.equal(longestRunBetween48hBreaks(seq), 5, 'five worked days, no 48h break in the cycle');
    });

    test('a run spanning the wrap point is measured whole', () => {
        // Worked at the end of line 1 and the start of line 2 — a person passes straight through.
        const wrap = design([RD, RD, RD, RD, RD, EARLY, EARLY], [EARLY, EARLY, RD, RD, RD, RD, RD]);
        assert.equal(longestWorkedRun(toSequence(wrap, 2)), 4);
    });
});

describe('earlyBlocksWithShortRecovery (FF8b)', () => {
    test('a block followed by 2 rest days is not flagged', () => {
        const d = design([EARLY, EARLY, EARLY, RD, RD, LATE, LATE]);
        assert.deepEqual(earlyBlocksWithShortRecovery(toSequence(d, 1)), []);
    });
    test('a SINGLE early start is not a block — counting it would fire on nearly every design', () => {
        const d = design([EARLY, RD, LATE, LATE, LATE, RD, RD]);
        assert.deepEqual(earlyBlocksWithShortRecovery(toSequence(d, 1)), []);
    });
    test('the row describes ONE real block — the fewest rest days after it, then the longest', () => {
        // Five earlies then one rest day on line 1; two earlies then a late on line 2. The detail
        // took the 5 from one and the 0 from the other: "a block of 5 early starts followed by 0 rest
        // day(s)", a block the design does not contain (whole-app review, Nov 2026).
        const d = design([EARLY, EARLY, EARLY, EARLY, EARLY, RD, LATE], [EARLY, EARLY, LATE, RD, RD, RD, RD]);
        const blocks = earlyBlocksWithShortRecovery(toSequence(d, 2)).map(b => `${b.blockLength}/${b.restDays}`).sort();
        assert.deepEqual(blocks, ['2/0', '5/1'], 'premise: the two real blocks');
        const row = assessFatigue(d, 2).results.find(r => r.code === 'FF8b');
        assert.equal(row?.detail, 'Worst: a block of 2 early starts from line 2 Sunday, followed by no rest day.');
        // On a tie in rest days, the longer block is the worse one.
        const tie = design([EARLY, EARLY, EARLY, RD, LATE, LATE, LATE], [EARLY, EARLY, RD, LATE, LATE, RD, RD]);
        const tieRow = assessFatigue(tie, 2).results.find(r => r.code === 'FF8b');
        assert.match(tieRow?.detail ?? '', /^Worst: a block of 3 early starts from line 1 Sunday, followed by 1 rest day\.$/);
    });
});

// THE 55-HOUR ROW TAKES ITS VERDICT ON A COVER WEEK'S WORST CASE (17 Nov 2026), as every run rule does.
// It took it on the FLOOR — a cover week as no hours — and so read CLEAR for a design that crosses 55
// the moment a cover week falls badly: Link Designer said Balanced V6 had 3 factors present where the New link
// page, from the pack's worst case, said 4. The floor is still computed, and still stated: it is what
// the rota itself fixes.
describe('the 55-hour week (MRSF): the floor the rota fixes, and a cover week at its worst', () => {
    const H = (/** @type {any} */ p, /** @type {number} */ lines) => ({ floor: maxHoursInAny7Days(toSequence(p, lines)), worst: worstHoursInAny7Days(toSequence(p, lines)) });
    test('sums duty lengths across a rolling week, and with no spare day the two figures are one', () => {
        const d = design([EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, EARLY]);   // 7 x 8h
        assert.deepEqual(H(d, 1), { floor: 56, worst: 56 });
    });
    test('the FLOOR counts a spare day as no hours; the WORST CASE counts it as a duty', () => {
        // The design the floor once read as 24 hours and clear: three duties, then a spare Wednesday to
        // Saturday. Four spare duties at a quarter of the contracted week each are 35 hours more.
        const d = design([EARLY, EARLY, EARLY, SPARE, SPARE, SPARE, SPARE]);
        assert.deepEqual(H(d, 1), { floor: 24, worst: 59 });
        const row = assessFatigue(d, 1).results.find(r => r.title.includes('55 hours'));
        assert.equal(row?.status, 'present', 'over 55 when the spare days are worked, so present');
        assert.equal(row?.value, 59, 'the figure shown is the one the verdict was taken on');
        assert.match(String(row?.detail), /^59 hours in the worst case, and 24 on the duties the link fixes\./);
    });
    test('a cover day counts as a quarter of the contracted week — the app\'s own reading of a cover week', () => {
        assert.equal(COVER_DUTY_MINUTES, CONTRACTED_HOURS_PER_WEEK * 60 / SPARE_WORKED_DAYS);
        assert.equal(COVER_DUTY_MINUTES, 8 * 60 + 45);
    });
    test('a cover week works FOUR of Monday to Saturday, never six, and its Sunday on top', () => {
        // Between two rest weeks, so no window can reach anything else: its Sunday and four duties are
        // five days at 8h 45m, 43h 45m. Counting all six of Monday to Saturday would be 61h 15m — the
        // seven-day reading this module refuses for runs.
        const ALL_RD = [RD, RD, RD, RD, RD, RD, RD];
        assert.deepEqual(H(design(ALL_RD, [SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE], ALL_RD), 3), { floor: 0, worst: 43.8 });
        // …and with a rest day on its Sunday (still a cover week, `isCoverWeek`), the four alone.
        assert.equal(H(design(ALL_RD, [RD, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE], ALL_RD), 3).worst, 35);
    });
    test('the four fall where the window can reach them — the worst placement, the same as the pack\'s blocks', () => {
        // Six early duties, then a cover week. The heaviest seven days are line 1's Friday and Saturday,
        // then the cover week's Sunday and four duties from its Monday: 16h + 5 x 8h 45m = 59h 45m.
        const d = design([RD, EARLY, EARLY, EARLY, EARLY, EARLY, EARLY], [SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE]);
        assert.deepEqual(H(d, 2), { floor: 48, worst: 59.8 });
        // The same answer the pack reaches by placing each block of four and measuring (docs/links-26):
        // the cover week worked Monday to Thursday with its Sunday, at 8h 45m a duty.
        const D = '09:00-17:45';
        const placed = design([RD, EARLY, EARLY, EARLY, EARLY, EARLY, EARLY], [D, D, D, D, D, RD, RD]);
        assert.equal(maxHoursInAny7Days(toSequence(placed, 2)), 59.8);
    });
    test('each week has four duties of its own — side by side, and where a window laps the rotation', () => {
        // Two cover weeks side by side: the first's four at its end, the second's Sunday and two of its
        // four — seven duties in seven days, 61h 15m, as two adjacent cover weeks chain for a run.
        const ALL_RD = [RD, RD, RD, RD, RD, RD, RD];
        const COVER = [SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE];
        assert.equal(H(design(ALL_RD, COVER, COVER, ALL_RD), 4).worst, 61.3);
        // A window that laps a one-line rotation meets NEXT week's cover week, which has four duties of
        // its own: Wednesday to Saturday, the next Sunday, Monday and Tuesday — seven again. A budget
        // keyed on the line rather than on the week would stop it at the 43h 45m of a single week.
        assert.equal(H(design(COVER), 1).worst, 61.3);
    });
    test('where a cover week makes no week longer, the row says so rather than quoting the floor twice', () => {
        const TEN = '06:00-16:00';
        const d = design([TEN, TEN, TEN, TEN, TEN, TEN, TEN], [SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE], [RD, RD, RD, RD, RD, RD, RD]);
        assert.deepEqual(H(d, 3), { floor: 70, worst: 70 });
        const row = assessFatigue(d, 3).results.find(r => r.title.includes('55 hours'));
        assert.equal(row?.value, 70);
        assert.match(String(row?.detail), /it makes no seven days longer than this\.$/);
    });
    test('with no spare day there is nothing to qualify, and nothing is said', () => {
        const row = assessFatigue(design([EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, RD]), 1).results.find(r => r.title.includes('55 hours'));
        assert.equal(row?.detail, undefined);
        assert.equal(row?.status, 'clear');
    });
    test('rest days contribute zero', () => {
        const d = design([EARLY, RD, RD, RD, RD, RD, RD]);
        assert.deepEqual(H(d, 1), { floor: 8, worst: 8 });
    });
});

describe('startTimeJumps (FF19) — the interpretation is deliberate', () => {
    test('counts a >2h swing between consecutive WORKING days', () => {
        const d = design([EARLY, LATE, RD, RD, RD, RD, RD]);   // 06:20 → 15:25 = 9h05
        assert.equal(startTimeJumps(toSequence(d, 1)).length, 1);
    });
    test('does NOT count across a rest day — a rest day is time to adjust', () => {
        const d = design([EARLY, RD, LATE, RD, RD, RD, RD]);
        assert.equal(startTimeJumps(toSequence(d, 1)).length, 0,
            'ORR\'s stricter wording would count this; the owner chose this reading, and the row says ' +
            'it is still to confirm rather than hiding it');
    });
    test('a swing inside the threshold is not counted', () => {
        const d = design(['06:20-14:20', '08:00-16:00', RD, RD, RD, RD, RD]);   // 1h40
        assert.equal(startTimeJumps(toSequence(d, 1)).length, 0);
    });
    test('SPARE breaks the comparison rather than counting as a jump', () => {
        const d = design([EARLY, 'SPARE', LATE, RD, RD, RD, RD]);
        assert.equal(startTimeJumps(toSequence(d, 1)).length, 0);
    });
});

describe('rotationDirection (FF17)', () => {
    test('a forward-rotating block reports no backward steps', () => {
        const d = design([EARLY, MID, LATE, RD, RD, RD, RD]);
        const r = rotationDirection(toSequence(d, 1));
        assert.equal(r.backward, 0);
        assert.equal(r.forward, 2);
    });
    test('a backward-rotating block is counted', () => {
        const d = design([LATE, MID, EARLY, RD, RD, RD, RD]);
        const r = rotationDirection(toSequence(d, 1));
        assert.equal(r.backward, 2);
        assert.equal(r.forward, 0);
    });
});

describe('the 8h-shift run counts a cover week as an UNKNOWN, not a break', () => {
    // Found regression-checking v21.97, which ADDED this rule and got it wrong in the one direction
    // this module says it must never fail in. The rule used a plain run scan, so a spare day — which
    // has no times and therefore fails a ">= 8h" test — BROKE the run. On the shipped default design
    // that reported 5 with a green tick, against a worst case of 8 and a threshold of 7.
    //
    // A cover week is four duties whose times are not yet assigned. In the worst case they are 8h
    // duties, and the person works straight through. Reporting otherwise makes the factor go quiet
    // exactly when a cover week sits in the middle of a long stretch.
    const SHORT = '09:00-15:00';   // 6h — a real duty that does NOT count
    const spareWeek = () => [SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE];
    const runOf = (d, lines = 3) => {
        const a = assessFatigue(d, lines);
        return a.results.find(r => r.title.includes('7 consecutive 8h'));
    };

    test('a cover week EXTENDS a block of 8h duties rather than ending it', () => {
        const d = design(
            [RD, RD, RD, EARLY, EARLY, EARLY, EARLY],
            spareWeek(),
            [EARLY, EARLY, EARLY, EARLY, RD, RD, RD],
        );
        // 4 certain + the cover week's Sunday as overtime + its four from the Monday = 9. A plain
        // scan gives 4, which is the defect.
        assert.equal(runOf(d).value, 9);
        assert.equal(runOf(d).status, 'present', '9 is over the threshold of 7');
    });

    test('and it supplies its Sunday and FOUR, never seven — the run stops INSIDE the cover week', () => {
        // Two opposite errors are excluded by the same number. Counting all seven would fuse the
        // blocks either side into 15 — the v19.79 defect, which reported the live roster at 15
        // against a true 9. And the run cannot reach the block BEYOND the cover week at all: two of
        // its Monday-to-Saturday days are rest days wherever the four fall, so they always break
        // the chain. That is why the answer is 9 and not 4 + 5 + 4. (It was 8 until v25.03, when
        // the four could still include the Sunday.)
        const d = design(
            [RD, RD, RD, EARLY, EARLY, EARLY, EARLY],
            spareWeek(),
            [EARLY, EARLY, EARLY, EARLY, RD, RD, RD],
        );
        assert.equal(runOf(d).value, 9, 'not 15 (seven spare days) and not 4 (a spare day as a break)');
    });

    test('a duty UNDER eight hours still breaks it — the predicate is real', () => {
        const d = design(
            [RD, RD, RD, RD, EARLY, EARLY, EARLY],
            [SHORT, RD, RD, RD, RD, RD, RD],
            [RD, RD, RD, RD, RD, RD, RD],
        );
        assert.equal(runOf(d).value, 3, 'the 6h duty is not an 8h shift and ends the run');
    });

    test('the detail states the CERTAIN figure as well as the worst case', () => {
        // The status comes from the worst case, so the reader is owed the other number — otherwise
        // a design is reported over the threshold on duties whose times nobody has chosen yet, with
        // nothing on screen saying so.
        const d = design(
            [RD, RD, RD, EARLY, EARLY, EARLY, EARLY],
            spareWeek(),
            [EARLY, EARLY, EARLY, EARLY, RD, RD, RD],
        );
        const r = runOf(d);
        assert.match(r.detail, /is 9 in the worst case, where a cover week can supply up to 4 more/);
        assert.match(r.detail, /The longest with no cover day in it is 4\./);
    });

    test('…and never says the certain run is PART of the worst one: here it is somewhere else', () => {
        // Audit of 22 Dec 2026. The worst run is a single early and the cover week after it
        // (1 + 5 = 6); the longest run with no cover day in it is four earlies two weeks further on. The row said "6 in the worst case — 4 of them are certain",
        // which is true of no six days in the link. Three shortlisted designs printed it.
        const d = design(
            [RD, RD, RD, RD, RD, RD, EARLY],
            spareWeek(),
            [RD, RD, RD, RD, RD, RD, RD],
            [RD, EARLY, EARLY, EARLY, EARLY, RD, RD],
        );
        for (const r of [runOf(d, 4), assessFatigue(d, 4).results.find(x => x.code === 'FF15')]) {
            assert.equal(r.value, 6, 'the premise: the worst run is the single early and the cover week after it');
            assert.match(r.detail, /is 6 in the worst case/);
            assert.match(r.detail, /The longest with no cover day in it is 4\./);
            assert.doesNotMatch(r.detail, /certain|of them/, `${r.code} claims the four are among the six`);
        }
    });

    test('FF15 has the same shape, and its false-clear was LIVE on the shipped default', () => {
        // Measured at v21.98: the default design reported a longest early-shift run of 3 with a
        // green tick, against a worst case of 6 and a threshold of 4. Same cause, different row —
        // which is why the spare rule is one shared helper rather than three copies.
        const d = design(
            [RD, RD, RD, EARLY, EARLY, EARLY, EARLY],
            spareWeek(),
            [EARLY, EARLY, EARLY, EARLY, RD, RD, RD],
        );
        const ff15 = assessFatigue(d, 3).results.find(r => r.code === 'FF15');
        assert.equal(ff15.value, 9);
        assert.equal(ff15.status, 'present');
    });

    test('a cover week EXTENDS a run and never CREATES one', () => {
        // The other half. This design contains no duty over twelve hours at all, so FF10 must read
        // ZERO — not four, which is what a cover week's own days would score as unknowns that might
        // be anything. A finding about nothing is how a panel teaches its reader to skip a row.
        const d = design(
            [RD, RD, RD, EARLY, EARLY, EARLY, EARLY],
            spareWeek(),
            [EARLY, EARLY, EARLY, EARLY, RD, RD, RD],
        );
        const ff10 = assessFatigue(d, 3).results.find(r => r.code === 'FF10');
        assert.equal(ff10.value, 0, 'no 12h duty exists, so no run of them can');
        assert.equal(ff10.status, 'clear');
    });

    test('a design of NOTHING BUT cover weeks reports no run for any of the three', () => {
        // The degenerate case the requireMatch rule is really for: every day is an unknown, so
        // every predicate would match in the worst case and every row would fire at once.
        const d = design(spareWeek(), spareWeek(), spareWeek());
        const a = assessFatigue(d, 3);
        for (const code of ['FF10', 'FF15']) {
            assert.equal(a.results.find(r => r.code === code).value, 0, `${code} invented a run`);
        }
        assert.equal(a.results.find(r => r.title.includes('7 consecutive 8h')).value, 0);
    });

    test('with no cover week at all the two figures agree, and it says nothing about them', () => {
        const d = design(
            [RD, RD, RD, RD, EARLY, EARLY, EARLY],
            [EARLY, EARLY, RD, RD, RD, RD, RD],
            [RD, RD, RD, RD, RD, RD, RD],
        );
        const r = runOf(d);
        assert.equal(r.value, 5);
        assert.doesNotMatch(r.detail, /worst case/i, 'no cover week, so there is nothing to qualify');
    });
});

describe('assessFatigue — the report as a whole', () => {
    /** A deliberately gentle design: forward-rotating, short blocks, generous rest. */
    const GOOD = design(
        [RD, EARLY, EARLY, MID, LATE, RD, RD],
        [RD, EARLY, EARLY, MID, LATE, RD, RD],
    );

    test('a clean design still reports every factor — silence is never the same shape as compliance', () => {
        const a = assessFatigue(GOOD, 2);
        const codes = a.results.map(r => r.code);
        for (const c of ['FF1', 'FF2', 'FF3', 'FF5', 'FF7', 'FF8b', 'FF11', 'FF15', 'FF17', 'FF19'])
            assert.ok(codes.includes(c), `${c} must appear in the report even when clear`);
        assert.ok(a.results.every(r => ['present', 'clear', 'standing', 'n/a'].includes(r.status)));
    });

    test('FF2 is reported as STANDING, not as a finding — it is unavoidable on this link', () => {
        const a = assessFatigue(GOOD, 2);
        const ff2 = a.results.find(r => r.code === 'FF2');
        assert.equal(ff2.status, 'standing');
        assert.equal(ff2.value, 4);
        assert.match(ff2.detail, /property of the operation/);
    });

    // ONE SENTENCE AND ONE STATUS PER OPENING (24-hour check, Nov 2026). An opening before 05:00 was told
    // "these starts come before the opening", which a 05:00–07:00 start never does; and an opening after
    // 07:00 kept `standing`, so the triage line called the starts "from the operation" while the row said
    // they fell outside it. Only an opening inside the band makes them the operation's.
    test('FF2 says where the opening falls — before 05:00, within the band, after 07:00 — and is standing only within it', () => {
        const at = (/** @type {string} */ start) => assessFatigue(GOOD, 2,
            { window: { monSat: { start, end: '23:25' }, sun: { start: '07:15', end: '23:25' } } }).results.find(r => r.code === 'FF2');
        const before = at('04:00'), within = at('06:20'), after = at('07:30');
        assert.equal(within.status, 'standing');
        assert.match(within.detail, /^4 of \d+ timed duties\. Unavoidable on this link — the station opens at 06:20 Monday to Saturday — so this is a property of the operation, not of the design\.$/);
        assert.equal(before.status, 'present', 'an opening before 05:00 does not need a 05:00–07:00 start');
        assert.match(before.detail, /The staffed window opens at 04:00 Monday to Saturday, before 05:00, so the opening does not need these starts — they come from this design\.$/);
        assert.doesNotMatch(before.detail, /come before the opening|Unavoidable/);
        assert.equal(after.status, 'present', 'an opening after 07:00 does not need them either');
        assert.match(after.detail, /The staffed window opens at 07:30 Monday to Saturday, so these starts come before the opening — they come from this design, not from the operation\.$/);
        assert.doesNotMatch(after.detail, /Unavoidable/);
        for (const r of [before, within, after]) assert.equal(r.value, 4, 'the count does not move with the opening');
        // The boundaries: 05:00 is in the band, 07:00 is not.
        assert.equal(at('05:00').status, 'standing');
        assert.equal(at('07:00').status, 'present');
        assert.equal(at('04:59').status, 'present');
    });

    test('the night factors are NOT APPLICABLE until a night duty appears — then all of them flip', () => {
        const a = assessFatigue(GOOD, 2);
        const nightCodes = ['FF6', 'FF8', 'FF9', 'FF12', 'FF14', 'FF16', 'FF20'];
        for (const c of nightCodes)
            assert.equal(a.results.find(r => r.code === c).status, 'n/a', `${c} while no nights`);
        assert.equal(a.results.find(r => r.code === 'FF1').status, 'n/a');

        // One duty crossing midnight, and the whole night family becomes live.
        const withNight = design(
            [RD, EARLY, EARLY, MID, '16:00-00:30', RD, RD],
            [RD, EARLY, EARLY, MID, LATE, RD, RD],
        );
        const b = assessFatigue(withNight, 2);
        assert.equal(b.results.find(r => r.code === 'FF1').status, 'present');
        for (const c of nightCodes)
            assert.equal(b.results.find(r => r.code === c).status, 'present',
                `${c} must stop reading as "not applicable" once a night duty exists`);
    });

    test('every unsettled interpretation is flagged for confirmation', () => {
        // The count has moved twice and the NAME of this test moved with it the second time. It
        // read "the two unsettled interpretations" while asserting three codes — the module header
        // records the same slip — so it is now named for the property rather than the number, and
        // the number lives only in the assertion.
        //
        // The fourth is the v21.97 MRSF row: "more than 7 consecutive 8h shifts" has more than one
        // defensible reading of "8h shifts", and the module takes the one that reports rather than
        // the one that stays quiet. An unlabelled number whose definition is unagreed is this
        // module's false-assurance failure in miniature.
        const a = assessFatigue(GOOD, 2);
        //
        // Settled 28 Sep 2026 against ORR's Managing rail staff fatigue (Aug 2024): MRSF's 8h (eight hours
        // or more), FF17 (ORR's own definition) and FF18 (ORR's cadence reading, standing). FF19 keeps the
        // flag because its reading is the owner's and more lenient than ORR's wording.
        const flagged = a.results.filter(r => r.confirm).map(r => r.code).sort();
        assert.deepEqual(flagged, ['FF19']);
        assert.equal(a.confirmNeeded, 1);
    });

    test('a punishing design reports the cumulative factors', () => {
        const HARD = design(
            [EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, EARLY],
            [EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
        );
        const a = assessFatigue(HARD, 2);
        const by = (c) => a.results.filter(r => r.code === c);
        assert.equal(by('FF15')[0].status, 'present', '13 consecutive earlies');
        assert.ok(a.results.some(r => r.title.includes('55 hours') && r.status === 'present'));
        // …and the same thirteen days are more than 12 in a row (test audit, 7 Nov 2026: this row
        // could be hardcoded `clear` with every suite green — "never hardcode a status").
        const twelve = a.results.find(r => r.title === 'More than 12 consecutive day shifts');
        assert.equal(twelve.value, 13);
        assert.equal(twelve.status, 'present');
        assert.ok(a.present > 0);
    });

    // NEVER HARDCODE A STATUS (test audit, 7 Nov 2026). FF5, FF7 and FF17 each had no case that makes
    // them PRESENT, so each could be hardcoded `clear` with every suite green — a 13-hour duty would
    // have worn a green tick on FF5. One duty per row, and each leaves the other duty-length row clear,
    // so a row is seen answering its own question rather than "a long duty" in general.
    test('FF5 reports a day shift over 12h as present', () => {
        const r = assessFatigue(design([RD, '08:00-21:00', RD, RD, RD, RD, RD]), 1).results;
        assert.deepEqual([r.find(x => x.code === 'FF5').status, r.find(x => x.code === 'FF5').value], ['present', 1]);
        assert.equal(r.find(x => x.code === 'FF7').status, 'clear', 'an 08:00 start is not an early start');
    });

    test('FF7 reports an early shift over 10h as present', () => {
        const r = assessFatigue(design([RD, '06:00-16:30', RD, RD, RD, RD, RD]), 1).results;
        assert.deepEqual([r.find(x => x.code === 'FF7').status, r.find(x => x.code === 'FF7').value], ['present', 1]);
        assert.equal(r.find(x => x.code === 'FF5').status, 'clear', '10h 30m is not over 12h');
    });

    test('FF17 is present when backward steps outnumber forward ones', () => {
        const ff17 = assessFatigue(design([LATE, MID, EARLY, RD, RD, RD, RD]), 1).results.find(x => x.code === 'FF17');
        assert.equal(ff17.status, 'present');
        assert.equal(ff17.value, '2 backward / 0 forward');
    });

    // Whole-app review, Oct 2026 — two thresholds that read their boundary the wrong way.
    test('FF10 counts a shift of EXACTLY twelve hours as a 12-hour shift', () => {
        const TWELVE = '07:00-19:00';
        const a = assessFatigue(design([RD, TWELVE, TWELVE, TWELVE, TWELVE, TWELVE, RD]), 1);
        const ff10 = a.results.find(r => r.code === 'FF10');
        assert.equal(ff10.value, 5);
        assert.equal(ff10.status, 'present', 'five consecutive 12h shifts is more than four');
    });

    test('the 55-hour verdict is taken on the minutes, not on a figure rounded to 55', () => {
        // Six 9h10m duties and one of 2m: 55h 02m in seven days. Rounded to one decimal that is
        // 55.0, and "more than 55" asked of 55.0 said no.
        const NINE10 = '06:00-15:10';
        const a = assessFatigue(design([NINE10, NINE10, NINE10, NINE10, NINE10, NINE10, '06:00-06:02']), 1);
        const row = a.results.find(r => r.title.includes('55 hours'));
        assert.equal(row.status, 'present');
        assert.equal(row.value, 55.03, 'the figure shown must not read 55 beside "present"');
        const exact = assessFatigue(design([NINE10, NINE10, NINE10, NINE10, NINE10, NINE10, RD]), 1)
            .results.find(r => r.title.includes('55 hours'));
        assert.equal(exact.status, 'clear', 'exactly 55h is not MORE than 55');
        assert.equal(exact.value, 55);
    });

    test('an empty design does not throw', () => {
        const a = assessFatigue({}, 4);
        assert.ok(a.results.length > 0);
        assert.equal(a.results.find(r => r.code === 'FF2').value, 0);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// The v19.48 regression pass. Every one of these is a defect the module SHIPPED
// with at v19.46, and every one of them failed the same way: it made a design
// look better than it is. That is the exact failure the module's own header
// calls its dominant risk, so each gets a test from both sides.
// ─────────────────────────────────────────────────────────────────────────────

describe('FF13 is read from the real turnaround check, never hardcoded', () => {
    const RD = 'RD';
    const three = (mutate) => {
        const p = design([RD, RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD]);
        mutate(p);
        return p;
    };

    test('a genuine short turnaround must not show a green tick', () => {
        // 15:15–23:55 then 06:20 the next morning is 6h25m of rest. For one version FF13 rendered
        // `clear` — an affirmative all-clear sitting directly beneath the amber short-turnaround
        // row it is supposed to be the same finding as.
        const p = three(q => { q['1'].mon = '15:15-23:55'; q['1'].tue = '06:20-14:20'; });
        const ff13 = assessFatigue(p, 3).results.find(r => r.code === 'FF13');
        assert.equal(ff13.status, 'present');
        assert.equal(ff13.value, 1);
        assert.match(ff13.detail, /6h 25m/);
    });

    test('and a design with no short turnaround still reports clear', () => {
        const p = three(q => { q['1'].mon = '06:20-14:20'; q['1'].tue = '06:20-14:20'; });
        assert.equal(assessFatigue(p, 3).results.find(r => r.code === 'FF13').status, 'clear');
    });
});

describe('FF4 distinguishes NOT APPLICABLE from CLEAR', () => {
    const RD = 'RD';
    test('very early duties present but none over 8h → clear, not "not applicable"', () => {
        const p = design(['04:00-10:00', RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD]);
        const r = assessFatigue(p, 2).results;
        assert.equal(r.find(x => x.code === 'FF3').status, 'present', 'FF3 counts the very-early duty');
        // …so FF4 saying "not applicable" would directly contradict the row above it.
        assert.equal(r.find(x => x.code === 'FF4').status, 'clear');
    });
    test('no very early duty at all → genuinely not applicable; a very early duty over 8h → present', () => {
        const ff4 = (/** @type {string} */ first) =>
            assessFatigue(design([first, RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD]), 2).results.find(x => x.code === 'FF4').status;
        assert.equal(ff4('06:20-14:20'), 'n/a', 'no very early duty at all → genuinely not applicable');
        assert.equal(ff4('04:00-13:00'), 'present', 'a very early duty over 8h → present');
    });
});

describe('earlyBlocksWithShortRecovery laps the rotation', () => {
    const RD = 'RD', E = '06:20-14:20', L = '11:00-19:00';
    test('a block straddling the wrap point is one block, not two halves', () => {
        // Last day of line 3 and first day of line 1 are earlies, then a SINGLE rest day. Scanning
        // 0 → n split this into two blocks of one and reported nothing at all.
        const p = design([E, RD, L, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, E]);
        const blocks = earlyBlocksWithShortRecovery(toSequence(p, 3));
        assert.equal(blocks.length, 1);
        assert.equal(blocks[0].blockLength, 2);
        assert.equal(blocks[0].restDays, 1);
        assert.equal(blocks[0].fromLine, 3, 'the block STARTS on line 3, not line 1');
    });
    test('two rest days after the straddling block is still recovery', () => {
        const p = design([E, RD, RD, L, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, E]);
        assert.deepEqual(earlyBlocksWithShortRecovery(toSequence(p, 3)), []);
    });
    test('an all-early rotation is one block with no recovery', () => {
        const p = design([E, E, E, E, E, E, E]);
        const blocks = earlyBlocksWithShortRecovery(toSequence(p, 1));
        assert.equal(blocks.length, 1);
        assert.equal(blocks[0].blockLength, 7);
        assert.equal(blocks[0].restDays, 0);
    });
});

// ── INVARIANT 3, ONE WRAP FIXTURE PER RULE (test audit, 7 Nov 2026) ────────────────────────────
// FF8b's block above was the only lapping test in this file: the audit removed each of the other
// rules' laps in turn and every suite stayed green (the FF11 "wrap point" test further up measures
// `longestWorkedRun`, not FF11). Each fixture here puts its finding exactly on the last line → line 1
// boundary, so a scan that stops at the end of the rotation finds less, or nothing.
describe('every other rule laps the rotation too — the finding sits on the last line → line 1 boundary', () => {
    const W = '06:20-14:20';

    test('FF11: a run that wraps is measured whole — and can be what makes the factor present', () => {
        // Line 2 Tue–Sat into line 1 Sun–Thu: ten shifts between two-day breaks, five without the lap.
        assert.equal(longestRunBetween48hBreaks(toSequence(design([W, W, W, W, W, RD, RD], [RD, RD, W, W, W, W, W]), 2)), 10);
        // Line 3 Tue–Sat (5), line 1 (7), line 2 Sun–Mon (2): fourteen, over the 13 the row reads against.
        const ff11 = assessFatigue(design([W, W, W, W, W, W, W], [W, W, RD, RD, RD, RD, RD], [RD, RD, W, W, W, W, W]), 3)
            .results.find(x => x.code === 'FF11');
        assert.deepEqual([ff11.status, ff11.value], ['present', 14]);
    });

    test('FF11: the second lap meets a FRESH cover week, because next time round the wheel it is one', () => {
        // Line 3 ends on five duties and wraps into line 1's cover week: its Sunday as overtime and four
        // more, 5 + 1 + 4 = 10. A budget shared with the first lap is already spent, and stops it at 6.
        const p = design([SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE], [RD, RD, W, W, RD, RD, RD], [RD, RD, W, W, W, W, W]);
        assert.equal(longestRunBetween48hBreaks(toSequence(p, 3)), 10);
    });

    test('FF15: a run of earlies across the wrap is measured whole — the certain count beside the worst case too', () => {
        // Line 2 Fri–Sat into line 1 Sun–Tue: five early starts, two or three without the lap. `longestRunOf` is the
        // count no cover week can move, and its lap had no test (test audit, 21 Dec 2026): removed, the row said
        // "5 in the worst case" (and 3 without a cover day) of a design with no cover week in it at all.
        const p = design([W, W, W, RD, RD, RD, RD], [RD, RD, RD, RD, RD, W, W]);
        assert.equal(longestRunOf(toSequence(p, 2), isEarlyStart), 5);
        const ff15 = assessFatigue(p, 2).results.find(x => x.code === 'FF15');
        assert.deepEqual([ff15.status, ff15.value, ff15.detail], ['present', 5, 'Longest run of early shifts is 5.']);
    });

    // A late on the last Saturday, then an early on line 1's Sunday — two consecutive duties.
    const WRAP_STEP = design([W, RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, LATE]);

    test('FF19: a start-time jump across the wrap is counted', () => {
        assert.equal(startTimeJumps(toSequence(WRAP_STEP, 2)).length, 1);
        assert.equal(assessFatigue(WRAP_STEP, 2).results.find(x => x.code === 'FF19').status, 'present');
    });

    test('FF17: a backward step across the wrap is counted', () => {
        assert.equal(rotationDirection(toSequence(WRAP_STEP, 2)).backward, 1);
        assert.equal(assessFatigue(WRAP_STEP, 2).results.find(x => x.code === 'FF17').status, 'present');
    });

    test('MRSF 55 hours: a rolling week that spans the wrap is summed whole', () => {
        // Three 10h duties end line 2 and four begin line 1: 70h in seven days, 40h without the lap.
        const TEN = '06:00-16:00';
        const p = design([TEN, TEN, TEN, TEN, RD, RD, RD], [RD, RD, RD, RD, TEN, TEN, TEN]);
        assert.equal(maxHoursInAny7Days(toSequence(p, 2)), 70);
        assert.equal(assessFatigue(p, 2).results.find(x => x.title.includes('55 hours')).status, 'present');
    });
});

describe('coversNightWindow is exact, not sampled', () => {
    test('a duty crossing midnight by minutes still counts', () => {
        // The 15-minute sampling walk answered this by where its samples happened to land:
        // "23:00-00:10" was caught and "23:50-00:05" was not.
        assert.equal(coversNightWindow('23:50-00:05'), true);
        assert.equal(coversNightWindow('23:00-00:10'), true);
        assert.equal(coversNightWindow('23:59-00:01'), true);
    });
    test('a duty that stops at midnight does not', () => {
        assert.equal(coversNightWindow('15:25-23:55'), false);
        assert.equal(coversNightWindow('16:00-00:00'), false, 'ends exactly at midnight — no night minutes');
    });
    test('the 05:00 boundary is exclusive at the far end', () => {
        assert.equal(coversNightWindow('20:00-05:00'), true, 'runs right up to 05:00');
        assert.equal(coversNightWindow('05:00-13:00'), false);
        assert.equal(coversNightWindow('04:59-13:00'), true);
    });
});

test('the night family is a GROUP NAME, not a verdict (v19.52)', () => {
    // `family` was 'Night (not applicable)'. link-designer-analysis.js renders the family as a heading, so
    // the moment a design acquired a night duty — the one state this family exists to make loud —
    // it printed an all-clear headline over seven rows that had all just turned `present`.
    // Applicability is per-row `status` and moves with the design; the group name does not.
    const D = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const mk = (...weeks) => {
        const p = {};
        weeks.forEach((w, i) => { p[String(i + 1)] = Object.fromEntries(D.map((d, j) => [d, w[j]])); });
        return p;
    };
    const RD = 'RD';
    const nightless = assessFatigue(mk(['06:20-14:20', RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD]), 2);
    const withNight = assessFatigue(mk(['22:00-06:00', RD, RD, RD, RD, RD, RD], [RD, RD, RD, RD, RD, RD, RD]), 2);

    for (const [label, res] of [['nightless', nightless], ['withNight', withNight]]) {
        const fams = new Set(res.results.map(r => r.family));
        for (const f of fams) {
            assert.doesNotMatch(f, /not applicable|n\/a|clear|present/i,
                `${label}: family "${f}" states a verdict — that belongs in status, not the group name`);
        }
    }
    // The family string is STABLE across both states — it is the rows underneath that change.
    const famOf = (res) => res.results.find(r => r.code === 'FF6').family;
    assert.equal(famOf(nightless), famOf(withNight));
    // …and the statuses really do flip, so the test above is not vacuous.
    assert.equal(nightless.results.find(r => r.code === 'FF6').status, 'n/a');
    assert.equal(withNight.results.find(r => r.code === 'FF6').status, 'present');
});

// ── FF18 — the row that reported a hardcoded status for 23 versions (v19.69) ─────────────────────
// It said `standing` no matter what the design did, from v19.46 to v19.68, which broke this
// module's own "never hardcode a status" rule for the second time (FF13 was the first, v19.48).
// It was written when the factor was read as being about the weekly CADENCE — true of every link,
// so the row could never say anything. The owner corrected the reading: the concern is the SIZE OF
// THE STEP, which is a design choice and, since v19.58, measurable.
//
// So the cases below pin the two things a hardcoded status could not do: RESPOND to the design, and
// REFUSE to answer when it cannot be computed.
describe('FF18 — the week-to-week step', () => {
    const ff18 = (/** @type {any} */ d) => assessFatigue(d, Object.keys(d).length).results.find(r => r.code === 'FF18');

    test('the reported step RESPONDS to the design — the whole point of the fix', () => {
        // Every line the same shift: the working day never moves week to week.
        const flat = ff18(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
        ));
        // Alternating early/late: the largest step this vocabulary allows.
        const swinging = ff18(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, LATE,  LATE,  LATE,  LATE,  LATE,  RD],
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
        ));
        assert.notEqual(flat.value, swinging.value, 'a hardcoded row would report the same for both');
        // Hours and minutes in the workspace's one shape, `hmFromHours` (17 Nov 2026: this row read "6h 3m" beside
        // the hours row's "34h 05m" on the same card).
        assert.match(String(flat.value), /0h 00m/);
        // The rotation LAPS — line 3 → line 1 is a boundary like any other — so the three steps are
        // 9h05, 9h05 and 0, giving a mean of 6h03 and a worst of 9h05. Asserting the mean alone
        // would have hidden the lap; the first draft of this test expected 9h05 and was wrong.
        assert.match(String(swinging.value), /typically 6h 03m/);
        assert.match(String(swinging.detail), /largest is 9h 05m/);
        assert.match(String(swinging.detail), /2 of 3 line boundaries move by more than 2 hours/);
    });

    test('the CADENCE stays `standing` however gentle the step — it is not a pass/fail row', () => {
        const gentle = ff18(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
        ));
        // `standing`, never `clear`: a weekly rotation IS present in every link. Turning it
        // `present` above some figure would invent a threshold the ORR does not give, which is the
        // pass/fail rendering this panel exists to avoid.
        assert.equal(gentle.status, 'standing');
    });

    test('a design with no times at all REFUSES to answer rather than claiming a step', () => {
        const allSpare = ff18(design(
            ['SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE'],
            ['SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE'],
        ));
        // n/a, NOT clear and NOT standing-with-a-zero: an unmeasurable step reported as "no change"
        // is the flattery this module exists to prevent — and it is exactly how a spare week could
        // otherwise be made to look like a gentle transition.
        assert.equal(allSpare.status, 'n/a');
        assert.doesNotMatch(String(allSpare.value), /typically/);
    });

    test('spare boundaries are excluded and SAID to be, never counted as no change', () => {
        const withSpare = ff18(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            ['SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE', 'SPARE'],
            [RD, LATE, LATE, LATE, LATE, LATE, RD],
        ));
        assert.equal(withSpare.status, 'standing');
        assert.match(String(withSpare.detail), /carry no times \(spare or unfilled weeks\) and are excluded/);
    });

    // The v19.69 cases all passed `lines` EQUAL to the key count, so none of them could see this:
    // the measurability guard was `unmeasurable < lines`, comparing boundaries walked against the
    // count the CALLER claims. A partly-built design has fewer keys than lines, and an empty one has
    // none — which sailed through as "measurable" and reported a confident 0h 0m about a design with
    // no shifts in it. Found by the v19.70 regression pass.
    test('a design with FEWER lines than claimed does not invent a measurement', () => {
        const empty = assessFatigue({}, 28).results.find(r => r.code === 'FF18');
        assert.equal(empty.status, 'n/a');
        assert.doesNotMatch(String(empty.value), /typically/);

        // …and the same design part-built DOES measure, so the guard is not simply always-off.
        const partial = assessFatigue(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, LATE,  LATE,  LATE,  LATE,  LATE,  RD],
        ), 28).results.find(r => r.code === 'FF18');
        assert.equal(partial.status, 'standing');
        assert.match(String(partial.value), /typically/);
    });

    // A design saved at an OLD, longer rotation keeps its surplus lines in Firestore (link-designer.md
    // → "Designs saved against the OLD length"), and every other rule reads only 1..lines. FF18 walked
    // every KEY, so the hidden lines were counted and the lap boundary was the wrong one.
    test('it walks lines 1..lines, never the surplus keys of a longer legacy design', () => {
        const flat = [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD];
        const legacy = design(flat, flat, flat, [RD, LATE, LATE, LATE, LATE, LATE, RD]);
        const r = assessFatigue(legacy, 3).results.find(x => x.code === 'FF18');
        assert.match(String(r.value), /3-line rotation · typically 0h 00m/,
            'line 4 is not in a 3-line rotation, so no step reaches it');
        assert.match(String(r.detail), /0 of 3 line boundaries/);
    });

    test('drawn lines that are not NEIGHBOURS are standing, never "no line carries a start time" (48-hour review)', () => {
        const flat = [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD];
        const r = assessFatigue({ 1: design(flat)[1], 3: design(flat)[1], 5: design(flat)[1] }, 6).results.find(x => x.code === 'FF18');
        assert.equal(r.status, 'standing', 'three lines carry times — the cadence applies to them');
        assert.doesNotMatch(String(r.detail), /No line carries a start time/);
        assert.match(String(r.detail), /neighbouring lines/);
    });

    test('an UNFILLED line is not called a spare week', () => {
        const flat = [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD];
        const r = assessFatigue(design(flat, flat), 3).results.find(x => x.code === 'FF18');
        assert.equal(r.status, 'standing');
        assert.match(String(r.detail), /spare or unfilled weeks/);
    });

    test('the stated threshold is the one actually counted against', () => {
        const d = ff18(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, LATE,  LATE,  LATE,  LATE,  LATE,  RD],
        ));
        assert.equal(d.threshold, '2h');
        assert.match(String(d.detail), /more than 2 hours/);
    });
});

// ── A SPARE WEEK IS FOUR DUTIES, NOT SEVEN (v19.79) ─────────────────────────────────────────────
// Both run checks counted a spare week as seven worked days, justified in a comment as
// "over-reporting is the safe direction for a fatigue check". It is not. A 7/7 spare week BRIDGES
// the blocks either side of it and fuses them into one phantom run — the live main roster reported
// 15 and the bilingual 14, against true ceilings of 9 and 8. Since 13 consecutive days is a HARD
// ceiling on the UK railway, that is not caution: it reports a breach that does not exist on the
// roster people work today, and every reader who knows the real link then discounts the row.
//
// Nothing in this suite caught it, because nothing here used SPARE at all. That is the gap these
// cases close, and each one pins a DIRECTION — over-count on one side, under-count on the other.
describe('spare weeks in the run checks', () => {
    const SPARE_WK = [SPARE, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE];
    const WORKED_WK = [EARLY, EARLY, EARLY, EARLY, EARLY, EARLY, EARLY];
    const REST_WK = [RD, RD, RD, RD, RD, RD, RD];

    test('a spare week CANNOT bridge the blocks either side of it — the exact v19.78 defect', () => {
        // Two full worked weeks with a spare week between them. Counted as 7/7 the answer is 21;
        // four duties on Monday to Saturday cannot fill a week, so the true ceiling is 7 + the
        // Sunday's overtime + 4 = 12.
        const seq = toSequence(design(WORKED_WK, SPARE_WK, WORKED_WK, REST_WK), 4);
        assert.equal(longestWorkedRun(seq), 12);
    });

    test('a spare week on its own contributes at most five consecutive days — its Sunday and four', () => {
        const seq = toSequence(design(REST_WK, SPARE_WK, REST_WK), 3);
        assert.equal(longestWorkedRun(seq), 5);
    });

    test('two ADJACENT spare weeks legitimately chain to nine', () => {
        // The first week's four duties at its end, then the second's Sunday and its four from the
        // Monday. This is the bilingual roster, whose spare weeks are 1 and 8 of 8 and so wrap into
        // each other — so it must NOT be clamped to four, or the check under-reports the real chain.
        const seq = toSequence(design(REST_WK, SPARE_WK, SPARE_WK, REST_WK), 4);
        assert.equal(longestWorkedRun(seq), 9);
    });

    test('a design with no spare weeks is completely unaffected', () => {
        const seq = toSequence(design(
            [RD, EARLY, EARLY, EARLY, EARLY, EARLY, RD],
            [RD, LATE, LATE, LATE, LATE, LATE, RD],
        ), 2);
        assert.equal(longestWorkedRun(seq), 5);
    });

    test('FF11: a spare duty following a real 48h break RESETS the count', () => {
        // Found by hand-walking the bilingual roster: the first version of the SPARE branch
        // incremented the run without honouring the reset the worked branch does, so the count ran
        // straight through a genuine 48h break and reported 23 where the true answer is 15. The
        // wrong number was entirely plausible, which is why it needs a test and not a reading.
        const seq = toSequence(design(
            [EARLY, EARLY, EARLY, EARLY, EARLY, RD, RD],   // 5 shifts, then a 48h break
            SPARE_WK,                                       // Sunday + 4 duties — a NEW count of 5, not 10
            REST_WK,
        ), 3);
        assert.equal(longestRunBetween48hBreaks(seq), 5);
    });

    test('FF11: a spare week supplies no 48h break of its own', () => {
        // Its Sunday can be worked as overtime and its two rest days on Monday to Saturday need not
        // be adjacent, so in the worst case the week gives five shifts and no break at all — the run
        // carries through it into the following week.
        const seq = toSequence(design(
            [RD, RD, EARLY, EARLY, EARLY, EARLY, EARLY],   // 48h break, then 5
            SPARE_WK,                                       // +5, no break
            [EARLY, EARLY, RD, RD, RD, RD, RD],             // +2, then a break
        ), 3);
        assert.equal(longestRunBetween48hBreaks(seq), 12);
    });

    test('FF11: a spare week whose Sunday is a REST day adds four, and can still bridge', () => {
        // The Sunday is the only day outside the four. A rest Sunday after a worked Saturday is a
        // single rest day, not a 48h break, so the run still carries on into the week — by four.
        const seq = toSequence(design(
            [RD, RD, EARLY, EARLY, EARLY, EARLY, EARLY],   // 48h break, then 5
            [RD, SPARE, SPARE, SPARE, SPARE, SPARE, SPARE], // a rest Sunday, then +4, no break
            [EARLY, EARLY, RD, RD, RD, RD, RD],             // +2, then a break
        ), 3);
        assert.equal(longestRunBetween48hBreaks(seq), 11);
    });
});

describe('a design with no patterns object at all', () => {
    test('assessFatigue reports it as unmeasurable rather than throwing (Sep 2026 re-review)', () => {
        // `toSequence` already read a missing patterns object as all-rest; the FF18 step and the
        // FF13 turnaround check then dereferenced it raw, so the whole panel threw on it.
        for (const p of [null, undefined]) {
            const out = assessFatigue(/** @type {any} */ (p), 3);
            assert.equal(out.results.find(r => r.code === 'FF18')?.status, 'n/a');
        }
    });
});
