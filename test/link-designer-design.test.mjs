// @lane hygiene
// Tests for link-designer-design.js — pure link-design maths (no DOM, no Firebase).
// Run: node scripts/run-tests.mjs test/link-designer-design.test.mjs

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    worstCaseWorkedRun, spareDrawsOnFour,
    DAYS,
    classifyShift,
    normaliseCustomShift,
    startMinutes,
    endMinutes,
    endMinutesAbs,
    MIN_REST_MINUTES,
    calcCoverage,
    calcHourlyCoverage,
    runDesignChecks,
    dayClass,
    canonicaliseShift,
    normalisePatterns,
    ROTATING_LINES,
    weeklyHours,
    lineTotals, hoursFigure,
    isCoverWeek,
    restBetween,
    dutyMinutes,
    CONTRACTED_HOURS_PER_WEEK,
    hmFromHours,
    SPARE_WORKED_DAYS,
    highestStoredLine, isRest,
} from '../link-designer-design.js';
import { generatePatterns, generateLink, groupIntoWaves, WAVE_SPAN_MINUTES, repairShortRest } from '../link-designer-generate.js';
import { CONFIG, weeklyRoster } from '../roster-data.js';
import { buildDefaultTargets } from '../link-designer-default-targets.js';

// classifyShift hardcodes the Early/Late/Night start-hour boundaries (4/11/21) because link-designer-design.js
// is DELIBERATELY standalone (imports nothing from roster-data — see .claude/rules/link-designer.md). The
// same boundaries live in CONFIG (EARLY_START/EARLY_SHIFT/NIGHT_START_THRESHOLD), so if Chiltern ever
// shifts the Early/Late cutoff, the two could silently diverge. This parity test ties them (cross-file
// review E6): it asserts classifyShift's boundaries still match CONFIG — without coupling the modules.
test('classifyShift boundaries stay in sync with CONFIG Early/Late/Night thresholds (E6)', () => {
    const at = (/** @type {number} */ h) => `${String(h).padStart(2, '0')}:00-${String((h + 2) % 24).padStart(2, '0')}:00`;
    const E = CONFIG.EARLY_START_THRESHOLD, L = CONFIG.EARLY_SHIFT_THRESHOLD, N = CONFIG.NIGHT_START_THRESHOLD;
    assert.equal(classifyShift(at(E)),     'early', `hour ${E} (EARLY_START_THRESHOLD) → early`);
    assert.equal(classifyShift(at(L - 1)), 'early', `hour ${L - 1} → early`);
    assert.equal(classifyShift(at(L)),     'late',  `hour ${L} (EARLY_SHIFT_THRESHOLD) → late`);
    assert.equal(classifyShift(at(N - 1)), 'late',  `hour ${N - 1} → late`);
    assert.equal(classifyShift(at(N)),     'night', `hour ${N} (NIGHT_START_THRESHOLD) → night`);
    assert.equal(classifyShift(at(E - 1)), 'night', `hour ${E - 1} → night (pre-Early)`);
});

// ---------- classifyShift ----------

test('classifyShift buckets', () => {
    assert.equal(classifyShift('RD'), 'rd');
    assert.equal(classifyShift('OFF'), 'rd');
    assert.equal(classifyShift(''), 'rd');
    assert.equal(classifyShift('SPARE'), 'spare');
    assert.equal(classifyShift('06:20-14:20'), 'early');
    assert.equal(classifyShift('10:59-18:00'), 'early');
    assert.equal(classifyShift('11:00-19:30'), 'late');
    assert.equal(classifyShift('20:59-23:00'), 'late');
    assert.equal(classifyShift('21:00-05:00'), 'night'); // defensive only — CEAs have no nights
});

// ---------- normaliseCustomShift ----------

test('normaliseCustomShift pads and validates', () => {
    assert.equal(normaliseCustomShift('6:00-14:00'), '06:00-14:00');
    assert.equal(normaliseCustomShift(' 09:30 - 17:30 '), '09:30-17:30');
    assert.equal(normaliseCustomShift('09:30–17:30'), '09:30-17:30'); // en dash
});

test('normaliseCustomShift rejects night starts (CEAs do not work nights)', () => {
    assert.equal(normaliseCustomShift('21:00-05:00'), null);
    assert.equal(normaliseCustomShift('23:30-07:30'), null);
    assert.equal(normaliseCustomShift('03:59-12:00'), null);
    assert.equal(normaliseCustomShift('04:00-12:00'), '04:00-12:00'); // boundary: first valid start
    assert.equal(normaliseCustomShift('20:59-23:59'), '20:59-23:59'); // boundary: last valid start
});

test('normaliseCustomShift rejects a wrapping (over-midnight) shift', () => {
    // Evening start passed the start-hour guard but wraps past midnight — coverage + rest maths
    // break (phantom ~26h rest hides a real short turnaround), so it must be rejected.
    assert.equal(normaliseCustomShift('20:00-04:00'), null);
    assert.equal(normaliseCustomShift('14:00-06:00'), null);
    assert.equal(normaliseCustomShift('12:00-12:00'), null); // zero-length / equal
});

test('normaliseCustomShift rejects garbage', () => {
    assert.equal(normaliseCustomShift(null), null);
    assert.equal(normaliseCustomShift(''), null);
    assert.equal(normaliseCustomShift('hello'), null);
    assert.equal(normaliseCustomShift('25:00-26:00'), null);
    assert.equal(normaliseCustomShift('09:61-17:00'), null);
});

// ---------- start/end minutes ----------

test('startMinutes / endMinutes', () => {
    assert.equal(startMinutes('06:20-14:20'), 6 * 60 + 20);
    assert.equal(endMinutes('06:20-14:20'), 14 * 60 + 20);
    assert.equal(startMinutes('RD'), null);
    assert.equal(endMinutes('SPARE'), null);
    assert.equal(endMinutes('15:30-00:00'), 0, 'a midnight finish is written 00:00, and is a real end');
});

test('runDesignChecks reads an EMPTY cell as rest, as every other rule does (whole-app fix, Nov 2026)', () => {
    // Its private isWorked counted '' as worked while the shared isRest counts it as rest, so a line of
    // empty cells was "designed" to the unfilled-lines row and "worked" to weekends off, while the run
    // and balance rows beside them read it as rest. Only a hand-written document holds one.
    const blank = Object.fromEntries(DAYS.map(d => [d, '']));
    const r = runDesignChecks({ 1: blank, 2: blank }, 2);
    assert.deepEqual(r.unfilledLines, [1, 2]);
    assert.equal(r.weekendsOff, 2);
});

test('they read the WHOLE pair, so a malformed cell is not a time (whole-app fix, Nov 2026)', () => {
    // Each read one END of the string and range-checked nothing, so a cell with a start at the front and
    // an end at the back read as a duty whatever lay between — and that middle then reached the Design
    // checks card as markup (links-analysis-4). Read whole, it is not a time, so it falls to 'night':
    // the grid footer's visible "something here is wrong" count, out of the coverage and the turnarounds.
    // One case per END of the pair and per half of each end, so loosening any one of the four is seen;
    // `24:00` is refused as it is everywhere else in the app (clock-input.js) — midnight is `00:00`.
    for (const bad of ['15:25-<img src=x>-23:55', '06:20-xx-14:20', '25:00-14:00', '07:75-15:30', '06:00-25:00',
        '06:20-14:75', '16:00-24:00', '06:20-14:20 RDW', ' 06:20-14:20']) {
        assert.equal(startMinutes(bad), null, bad);
        assert.equal(endMinutes(bad), null, bad);
        assert.equal(classifyShift(bad), 'night', bad);
    }
    const p = { 1: { sun: 'RD', mon: '15:25-<b>-23:55', tue: '06:20-14:20', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } };
    assert.deepEqual(runDesignChecks(p, 1).turnarounds, [], 'a cell that is not a time has no turnaround to report');
});

// ---------- dayClass ----------

test('dayClass maps days to target classes', () => {
    assert.equal(dayClass('sun'), 'sun');
    assert.equal(dayClass('sat'), 'sat');
    for (const d of ['mon', 'tue', 'wed', 'thu', 'fri']) assert.equal(dayClass(d), 'weekday');
});

// ---------- generatePatterns ----------

const SLOTS = [
    { time: '06:20-14:20', weekday: 4, sat: 3, sun: 2 },
    { time: '08:00-16:30', weekday: 3, sat: 2, sun: 1 },
    { time: '11:00-19:30', weekday: 2, sat: 1, sun: 1 },
    { time: '15:15-23:55', weekday: 4, sat: 3, sun: 2 },
];
const SPARE_LINES = 4;   // whole spare WEEKS (v19.58) — a count of lines, not a per-day headcount

// ⚠️ EVERY CALL BELOW PASSES `requireContract: false`, and it is not boilerplate to copy blindly.
// Since v20.98 the generator REFUSES targets that cannot pay the contracted week ex-Sunday, which is
// a rule about how much WORK a table asks for. These fixtures describe a rotation SHAPE — wave
// containment, spare spread, turnarounds, fairness — and carry nowhere near a week's work, by
// design: a fixture sized to 35 hours exists, and adopting it changes which waves merge and how the
// load spreads, i.e. the very things these tests assert.
//
// The rule itself is tested in `link-designer-contract.test.mjs`, and a static guard there fails if
// `link-designer-app.js` ever passes this flag. A new test about CONSTRUCTION may pass it; a new test about
// what the generator will accept must not.

test('generatePatterns meets every day-class target exactly', () => {
    const patterns = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
    assert.ok(patterns);
    for (const d of DAYS) {
        const cls = dayClass(d);
        const counts = {};
        let spare = 0;
        for (let w = 1; w <= 28; w++) {
            const s = patterns[String(w)][d];
            if (s === 'SPARE') spare++;
            else if (s !== 'RD') counts[s] = (counts[s] || 0) + 1;
        }
        for (const slot of SLOTS) {
            assert.equal(counts[slot.time] || 0, slot[cls], `${slot.time} on ${d}`);
        }
        // Every day shows the SAME spare headcount, because a spare line is spare all week. That
        // equality across day classes is the whole change: the per-day model could and did produce
        // a different figure each day, which the real roster never has.
        assert.equal(spare, SPARE_LINES, `spare on ${d}`);
    }
});

test('a spare line is spare on ALL SEVEN DAYS — never a scattered spare day', () => {
    // The defect this replaced (v19.58, owner): the rotating window slid daily and carried spare as
    // one more segment, so a person was spare on some days and on a timed duty on others. The daily
    // SP headcount came out right, which is why it went unnoticed — the total was correct and the
    // distribution was wrong. The real roster has whole spare weeks only: main lines 1, 7, 12 and 17
    // are SPARE on every day and there is not one scattered spare day in it.
    const patterns = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
    let full = 0;
    for (let w = 1; w <= 28; w++) {
        const days = DAYS.map(d => patterns[String(w)][d]);
        const n = days.filter(v => v === 'SPARE').length;
        assert.ok(n === 0 || n === 7, `line ${w} has ${n} spare days — a spare line is a whole WEEK`);
        if (n === 7) full++;
    }
    assert.equal(full, SPARE_LINES);
});

test('spare weeks are spread around the wheel, not bunched', () => {
    // The real roster puts them at 1, 7, 12, 17 of 20 — roughly every fifth line. Bunched spare
    // weeks would give one person two cover weeks back to back and everyone else none for months.
    const patterns = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
    const rows = [];
    for (let w = 1; w <= 28; w++) if (patterns[String(w)].mon === 'SPARE') rows.push(w);
    assert.equal(rows.length, SPARE_LINES);
    const gaps = rows.map((r, i) => (i ? r - rows[i - 1] : r + 28 - rows[rows.length - 1]));
    const ideal = 28 / SPARE_LINES;
    for (const g of gaps) assert.ok(Math.abs(g - ideal) <= 1, `gap ${g} against an even ${ideal}`);
});

test('generatePatterns produces all 28 lines with all 7 days', () => {
    const patterns = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
    for (let w = 1; w <= 28; w++) {
        const p = patterns[String(w)];
        assert.ok(p, `line ${w}`);
        for (const d of DAYS) assert.ok(typeof p[d] === 'string', `line ${w} ${d}`);
    }
});

test('generatePatterns never produces a short turnaround (forward body-clock rotation)', () => {
    const patterns = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
    const checks = runDesignChecks(patterns, 28);
    assert.equal(checks.turnarounds.length, 0,
        `expected no turnarounds, got: ${JSON.stringify(checks.turnarounds)}`);
});

// ---------- the settled-week construction (v19.59) ----------

describe('waves', () => {
    test('slots within the FF19 threshold of each other are one wave', () => {
        const waves = groupIntoWaves([
            { time: '06:20-14:20', weekday: 2, sat: 1, sun: 1 },
            { time: '08:00-16:30', weekday: 2, sat: 1, sun: 1 },
            { time: '15:15-23:55', weekday: 2, sat: 1, sun: 1 },
        ]);
        assert.equal(waves.length, 2);
        assert.deepEqual(waves[0].map(s => s.time), ['06:20-14:20', '08:00-16:30']);
        assert.equal(WAVE_SPAN_MINUTES, 120);
    });

    test('a wave too small to fund one line is merged into its nearer neighbour', () => {
        // The roster seed produced exactly this: the two 08:30 weekend-only slots sat 30 minutes off
        // the morning wave and 2h30 off the middles, but 2h10 from the morning wave's FIRST slot —
        // so the span rule cut them adrift and one whole line existed to work Sat and Sun only.
        const slots = [
            { time: '06:20-14:20', weekday: 6, sat: 4, sun: 3 },
            { time: '08:30-16:30', weekday: 0, sat: 1, sun: 1 },
            { time: '15:15-23:55', weekday: 6, sat: 4, sun: 3 },
        ];
        assert.equal(groupIntoWaves(slots).length, 3, 'the raw span rule strands 08:30');
        const built = generateLink({ slots, spareLines: 4, lines: 28, requireContract: false });
        assert.equal(built.mode, 'settled');
        assert.equal(built.waves, 2, 'the stranded wave is merged, not left to hold a line of its own');
    });

    test('a late wave that took in a stranded turn still rotates forward: nobody steps back to an earlier start the next day', () => {
        // generateLink reads a wave's FIRST slot for its kind and walks a late wave latest first, so its weeks rotate
        // forward (ORR's backward rotation, FF17). A merge that put the later wave's slots first handed it a wave out of
        // time order: walked earliest first, a 15:15 Friday was followed by the 13:00 Saturday — and every test passed,
        // because the one merge tested counted the waves and never read the link (gap check, 22 Dec 2026).
        const slots = [
            { time: '06:20-14:20', weekday: 6, sat: 4, sun: 3 },
            { time: '13:00-21:00', weekday: 0, sat: 1, sun: 1 },
            { time: '15:15-23:55', weekday: 6, sat: 4, sun: 3 },
        ];
        assert.equal(groupIntoWaves(slots).length, 3, 'premise: 13:00 starts more than the span from both neighbours');
        const built = generateLink({ slots, spareLines: 4, lines: 28, requireContract: false });
        assert.equal(built.mode, 'settled');
        assert.equal(built.waves, 2, 'premise: it is merged — into the lates, the nearer in time');
        // Day after day round the wheel: a line's Saturday is followed by the next line's Sunday, and the last line's by the first's.
        const days = [];
        for (let w = 1; w <= 28; w++) for (const d of DAYS) days.push({ at: `line ${w} ${d}`, turn: /** @type {any} */ (built.patterns)[String(w)][d] });
        assert.equal(days.filter(x => x.turn === '13:00-21:00').length, 2, 'premise: the stranded turn is rostered, its Saturday and its Sunday');
        const back = days.map((x, i) => [x, days[(i + 1) % days.length]])
            .filter(([a, b]) => startMinutes(a.turn) !== null && startMinutes(b.turn) !== null
                && /** @type {number} */ (startMinutes(b.turn)) < /** @type {number} */ (startMinutes(a.turn)))
            .map(([a, b]) => `${a.at}: ${a.turn} then ${b.turn}`);
        assert.deepEqual(back, []);
    });
});

describe('settled weeks', () => {
    /** Worked days for each line that is not a spare week. */
    const workedDays = (/** @type {any} */ p, n = 28) => {
        const out = [];
        for (let w = 1; w <= n; w++) {
            const row = p[String(w)];
            if (DAYS.every(d => row[d] === 'SPARE')) continue;
            out.push(DAYS.filter(d => row[d] !== 'RD' && row[d] !== 'OFF').length);
        }
        return out;
    };
    /** Widest gap between a line's earliest and latest start in one week. */
    const spreads = (/** @type {any} */ p, n = 28) => {
        const out = [];
        for (let w = 1; w <= n; w++) {
            const st = DAYS.map(d => startMinutes(p[String(w)][d])).filter(v => v !== null);
            if (st.length >= 2) out.push(Math.max(...st) - Math.min(...st));
        }
        return out;
    };

    test('a line stays inside its wave all week, so its start never moves more than the wave span', () => {
        // This is the whole point. Measured on the roster seed, the old construction gave a mean
        // within-week spread of 7h58 with EVERY line above 4h; the real main roster averages 3h44.
        // Nobody at Marylebone works a week that starts 15:25 on the Sunday and 06:20 on the
        // Wednesday, and the generator was producing 28 of them.
        const p = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
        for (const s of spreads(p)) {
            assert.ok(s <= WAVE_SPAN_MINUTES, `within-week start spread ${s} exceeds one wave`);
        }
    });

    test('settled weeks still meet every day-class target exactly', () => {
        const p = generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
        for (const d of DAYS) {
            const cls = dayClass(d);
            const counts = {};
            for (let w = 1; w <= 28; w++) {
                const v = p[String(w)][d];
                if (v !== 'RD' && v !== 'SPARE') counts[v] = (counts[v] || 0) + 1;
            }
            for (const slot of SLOTS) assert.equal(counts[slot.time] || 0, slot[cls], `${slot.time} on ${d}`);
        }
    });

    test('settled weeks cost no fairness — the load spread is no wider than the fallback\'s', () => {
        // A shape improvement paid for with an unfair link is not an improvement, and the first TWO
        // attempts at this construction were both less fair than the thing they replaced: one gave a
        // whole line to a weekend-only wave, the other lapped a small block in three days and then
        // held the window still for four. Both produced somebody working two days a week.
        //
        // The claim is comparative, deliberately. An absolute floor ("nobody under 3 days") is a fact
        // about the TARGETS — these ones average 3.3 days a line — not about the construction, and it
        // would pass or fail on the fixture rather than on the code.
        const s = workedDays(generateLink({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false }).patterns);
        const r = workedDays(generateLink({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false, settled: false }).patterns);
        const sum = (/** @type {number[]} */ a) => a.reduce((x, y) => x + y, 0);
        const span = (/** @type {number[]} */ a) => Math.max(...a) - Math.min(...a);
        assert.equal(sum(s), sum(r), 'both constructions place exactly the same total duty');
        assert.ok(span(s) <= span(r), `settled spans ${span(s)} days against the fallback's ${span(r)}`);
    });

    test('a lap is spread across the week, never front-loaded into the first few days', () => {
        // n = 3 under the old rule gave strides [1,1,1,0,0,0,0]: the window laps by Tuesday and then
        // sits still to Saturday, so the same lines work all four of those days.
        const slots = [{ time: '06:20-14:20', weekday: 2, sat: 1, sun: 1 }];
        const p = generatePatterns({ slots, spareLines: 0, lines: 3, requireContract: false });
        const days = [];
        for (let w = 1; w <= 3; w++) days.push(DAYS.filter(d => p[String(w)][d] !== 'RD').length);
        assert.deepEqual(days, [4, 4, 4], 'all three lines carry the same load');
    });

    test('it reports WHICH construction ran — the two give different designs', () => {
        const settled = generateLink({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false });
        const rotating = generateLink({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false, settled: false });
        assert.equal(settled.mode, 'settled');
        assert.equal(rotating.mode, 'rotating');
        assert.notDeepEqual(settled.patterns, rotating.patterns);
        // generatePatterns keeps its old contract — patterns or null, nothing else.
        assert.deepEqual(generatePatterns({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false }), settled.patterns);
    });
});

describe('the rotating fallback no longer promises rest it cannot give', () => {
    // Documented for years as "a person's week only moves later, never a late finish then an early
    // start; asserted by tests". It was not true. Positions are read mod `working`, so every line
    // wraps from the front of the slot order to the back once a week, and that wrap IS the step —
    // it lands on a rest day only while the targets leave lines resting. The test that asserted it
    // staffed 13 of 24 lines, where the wrap always fell on RD.
    const DENSE = [
        { time: '06:20-14:20', weekday: 9, sat: 9, sun: 9 },
        { time: '11:00-19:30', weekday: 9, sat: 9, sun: 9 },
        { time: '15:15-23:55', weekday: 10, sat: 10, sun: 10 },
    ];

    test('at full staffing the old construction produced 27 short turnarounds — it now REFUSES', () => {
        const r = generateLink({ slots: DENSE, spareLines: 0, lines: 28, requireContract: false, settled: false });
        assert.equal(r.patterns, null);
        assert.equal(r.reason, 'no-rest', 'refused for the real reason, not as a generic bad-input');
    });

    test('where it CAN run, no line finishes late and starts early the next morning', () => {
        // Teeth: with near-equal strides this fixture is fine, so the assertion that matters is the
        // one above. Here we only pin that the capped strides did not break the ordinary case.
        const r = generateLink({ slots: SLOTS, spareLines: SPARE_LINES, lines: 28, requireContract: false, settled: false });
        assert.equal(r.mode, 'rotating');
        assert.equal(runDesignChecks(r.patterns, 28).turnarounds.length, 0);
    });

    test('a settled design survives the same dense targets the fallback refuses', () => {
        // Each line sits in one wave, so "everybody works seven days" costs nothing in body-clock
        // movement — which is exactly why settled is tried first.
        // `requireRest: false` alongside: DENSE staffs every line every day by design — that is the
        // premise of the case — so there is no rest day anywhere to swap a short turnaround onto.
        // What is under test here is WAVE CONTAINMENT, not whether the week is legal.
        const s = generateLink({ slots: DENSE, spareLines: 0, lines: 28, requireContract: false, requireRest: false });
        assert.equal(s.mode, 'settled');
        for (let w = 1; w <= 28; w++) {
            const st = DAYS.map(d => startMinutes(s.patterns[String(w)][d])).filter(v => v !== null);
            assert.ok(Math.max(...st) - Math.min(...st) <= WAVE_SPAN_MINUTES, `line ${w} leaves its wave`);
        }
    });
});

test('generatePatterns rejects totals over the line count', () => {
    const big = [{ time: '06:20-14:20', weekday: 29, sat: 0, sun: 0 }];
    assert.equal(generatePatterns({ slots: big, lines: 28, requireContract: false }), null);
    // Spare LINES reduce what is left to carry the targets, so a total that would fit in 28 can
    // still be refused — 26 duties cannot fit in the 25 working lines left by 3 spare weeks.
    assert.equal(generatePatterns({
        slots: [{ time: '06:20-14:20', weekday: 26, sat: 0, sun: 0 }],
        spareLines: 3,
        lines: 28,
    }), null);
    // …and it fits with one fewer spare week. `requireContract: false` because this case is about
    // CAPACITY — whether 26 duties fit in the working lines left — and 26 eight-hour duties across
    // 26 working lines is well over a contracted week, which v20.99 refuses. Without the opt-out
    // the assertion would pass or fail on the hours rule and say nothing about capacity at all.
    assert.ok(generatePatterns({
        slots: [{ time: '06:20-14:20', weekday: 26, sat: 0, sun: 0 }],
        spareLines: 2,
        lines: 28,
        requireContract: false,
    }));
});

test('generatePatterns rejects an impossible spare-line count', () => {
    assert.equal(generatePatterns({ slots: SLOTS, spareLines: 28, lines: 28, requireContract: false }), null);   // nothing left to work
    assert.equal(generatePatterns({ slots: SLOTS, spareLines: -1, lines: 28, requireContract: false }), null);
    assert.equal(generatePatterns({ slots: SLOTS, spareLines: 1.5, lines: 28, requireContract: false }), null);
});

test('generatePatterns rejects invalid input', () => {
    assert.equal(generatePatterns({ slots: [], lines: 28, requireContract: false }), null);
    assert.equal(generatePatterns({ slots: [{ time: 'nonsense', weekday: 1, sat: 0, sun: 0 }], lines: 28 }), null);
    assert.equal(generatePatterns({ slots: [{ time: '06:20-14:20', weekday: -1, sat: 0, sun: 0 }], lines: 28 }), null);
    assert.equal(generatePatterns({ slots: [{ time: '06:20-14:20', weekday: 1.5, sat: 0, sun: 0 }], lines: 28 }), null);
});

test('generatePatterns accepts a many-slot wave profile (real roster shape)', () => {
    // Approximate the live roster: ~14 distinct times across the day.
    const waves = [
        '06:20-13:35', '06:20-13:45', '06:20-14:20', '07:00-16:00',
        '08:00-16:30', '08:00-17:00', '11:00-19:30', '12:00-21:00',
        '13:30-22:00', '14:00-22:30', '15:00-23:30', '15:15-23:55',
    ].map(time => ({ time, weekday: 1, sat: 1, sun: 1 }));
    waves[2].weekday = 2; // 06:20-14:20 ×2
    const patterns = generatePatterns({ slots: waves, spareLines: 4, lines: 28, requireContract: false });
    assert.ok(patterns);
    const checks = runDesignChecks(patterns, 28);
    assert.equal(checks.turnarounds.length, 0);
});

// ---------- calcCoverage ----------

test('calcCoverage counts per type per day', () => {
    const patterns = {
        '1': { sun: 'RD', mon: '06:20-14:20', tue: 'SPARE', wed: '15:15-23:55', thu: 'RD', fri: 'RD', sat: 'RD' },
        '2': { sun: '06:20-14:20', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
    };
    const cov = calcCoverage(patterns, 2);
    assert.equal(cov.mon.early, 1);
    assert.equal(cov.tue.spare, 1);
    assert.equal(cov.wed.late, 1);
    assert.equal(cov.sun.early, 1);
    assert.equal(cov.mon.rd, 1);
});

// ---------- calcHourlyCoverage ----------

test('calcHourlyCoverage counts on-duty heads per hour', () => {
    const patterns = {
        '1': { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
        '2': { sun: 'RD', mon: '08:00-16:30', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
        '3': { sun: 'RD', mon: 'SPARE',       tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
    };
    const hc = calcHourlyCoverage(patterns, 3);
    assert.equal(hc.mon.hours[5], 0);   // nobody before 06:00
    assert.equal(hc.mon.hours[6], 1);   // 06:20 start covers the 06:00 hour
    assert.equal(hc.mon.hours[8], 2);   // both on
    assert.equal(hc.mon.hours[14], 2);  // 06:20-14:20 still on at 14:00, 08:00-16:30 on
    assert.equal(hc.mon.hours[15], 1);  // first shift ended 14:20
    assert.equal(hc.mon.hours[16], 1);  // 16:00 hour — ends 16:30
    assert.equal(hc.mon.hours[17], 0);
    assert.equal(hc.mon.spare, 1);
    assert.equal(hc.tue.hours.every(n => n === 0), true);
});

// ---------- the midnight-crossing guard (v19.47) ----------
//
// Nothing in the CEA link reaches any of this — duties finish 23:55, and normaliseCustomShift
// rejects a wrapping value outright — so these tests exist to stop a LATENT rule that fails
// silently towards "compliant" from being relied on later. Both defects ran the same way: a
// wrapping duty looked SAFER than it is.

describe('endMinutesAbs — one reading of a duty that runs past midnight', () => {
    test('an ordinary duty is unchanged; a wrapping duty gains 24h rather than going backwards', () => {
        assert.equal(endMinutesAbs('06:20-14:20'), 14 * 60 + 20, 'an ordinary duty is unchanged');
        assert.equal(endMinutesAbs('15:15-23:55'), 23 * 60 + 55, 'an ordinary duty is unchanged');
        assert.equal(endMinutesAbs('20:30-04:30'), 28 * 60 + 30, 'a wrapping duty gains 24h rather than going backwards');
        assert.equal(endMinutesAbs('22:00-00:30'), 24 * 60 + 30, 'a wrapping duty gains 24h rather than going backwards');
    });
    test('no times, no answer', () => {
        for (const s of ['RD', 'OFF', 'SPARE', '', null, undefined, 42]) assert.equal(endMinutesAbs(s), null);
    });
});

test('calcHourlyCoverage puts a wrapping duty’s small hours on the NEXT day', () => {
    const patterns = {
        '1': { sun: 'RD', mon: '20:30-04:30', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
    };
    const hc = calcHourlyCoverage(patterns, 1);
    assert.equal(hc.mon.hours[20], 1, 'on duty from 20:30');
    assert.equal(hc.mon.hours[23], 1, 'still on at 23:00');
    assert.equal(hc.mon.hours[2], 0, 'and NOT in the small hours of its own day');
    // The half of this that the old clamp threw away: those hours are real people on duty.
    assert.equal(hc.tue.hours[0], 1);
    assert.equal(hc.tue.hours[4], 1, '04:30 finish covers the 04:00 hour');
    assert.equal(hc.tue.hours[5], 0);
});

test('calcHourlyCoverage wraps Saturday’s spill round to Sunday', () => {
    const patterns = {
        '1': { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: '21:00-01:00' },
    };
    const hc = calcHourlyCoverage(patterns, 1);
    assert.equal(hc.sat.hours[23], 1);
    assert.equal(hc.sun.hours[0], 1, 'the week is circular — Saturday night spills into Sunday');
    assert.equal(hc.sun.hours[1], 0);
});

test('a wrapping duty eats the rest that follows it, instead of being credited a phantom day of it', () => {
    const patterns = {};
    for (let w = 1; w <= 3; w++) {
        patterns[String(w)] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    patterns['1'].mon = '20:00-04:00';   // finishes 04:00 Tuesday
    patterns['1'].tue = '06:20-14:20';   // back on 2h20m later
    const checks = runDesignChecks(patterns, 3);
    const t = checks.turnarounds.find(x => x.fromDay === 'mon');
    // The old `(1440 - end) + start` read 04:00 as this-morning and returned 1580 min (26h), which
    // is above the 12h floor — so the most dangerous turnaround the module can express was the one
    // it reported as fine.
    assert.ok(t, 'a 2h20m turnaround must be flagged');
    assert.equal(t.restMinutes, 140);
    assert.ok(t.restMinutes < MIN_REST_MINUTES);
});

// ---------- runDesignChecks ----------

test('runDesignChecks finds a short turnaround across a line boundary', () => {
    // Line 1 Sat late finish, line 2 Sun early start — the cross-boundary weekend.
    const patterns = {};
    for (let w = 1; w <= 3; w++) {
        patterns[String(w)] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    patterns['1'].sat = '15:15-23:55';
    patterns['2'].sun = '06:20-14:20';
    const checks = runDesignChecks(patterns, 3);
    assert.equal(checks.turnarounds.length, 1);
    assert.equal(checks.turnarounds[0].fromLine, 1);
    assert.equal(checks.turnarounds[0].toLine, 2);
    assert.equal(checks.turnarounds[0].restMinutes, (24 * 60 - (23 * 60 + 55)) + (6 * 60 + 20));
});

test('runDesignChecks counts weekends off across the wrap', () => {
    const patterns = {};
    for (let w = 1; w <= 3; w++) {
        patterns[String(w)] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    // all rest → every weekend off
    assert.equal(runDesignChecks(patterns, 3).weekendsOff, 3);
    patterns['2'].sun = '06:20-14:20'; // breaks the line1-sat→line2-sun weekend
    assert.equal(runDesignChecks(patterns, 3).weekendsOff, 2);
});

// THE WRAP ITSELF (test audit, 7 Nov 2026). The two tests above are NAMED for the wrap and neither
// crosses it: the turnaround sits between lines 1 and 2, and the weekend test's break is on line 2.
// Both passed with the wrap removed — the rest check stopping one short of the last pair, the weekend
// check reading past the last line into nothing (which reads as rest). Somebody on the last line
// goes to line 1 next week (invariant 3), so that boundary is where both findings must be.
test('a short turnaround from the LAST line into line 1 is found — the rotation laps', () => {
    const patterns = {};
    for (let w = 1; w <= 3; w++) {
        patterns[String(w)] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    patterns['3'].sat = '15:15-23:55';
    patterns['1'].sun = '06:20-14:20';
    const checks = runDesignChecks(patterns, 3);
    assert.equal(checks.turnarounds.length, 1, 'a 6h 25m rest across the wrap is a finding');
    assert.equal(checks.turnarounds[0].fromLine, 3);
    assert.equal(checks.turnarounds[0].toLine, 1);
});

test('the last line\'s Saturday and line 1\'s Sunday are one weekend', () => {
    const patterns = {};
    for (let w = 1; w <= 3; w++) {
        patterns[String(w)] = { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    patterns['1'].sun = '06:20-14:20';   // breaks the line-3-Saturday → line-1-Sunday weekend
    assert.equal(runDesignChecks(patterns, 3).weekendsOff, 2,
        'read past the last line into nothing and the broken weekend counts as one off');
});

test('runDesignChecks longest stretch wraps the cycle', () => {
    const patterns = {
        '1': { sun: '06:20-14:20', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: '06:20-14:20' },
        '2': { sun: '08:00-16:30', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' },
    };
    // Wrap: line2 Sat(RD)… line1 starts cycle. Worked run: line1 sat → line2 sun = 2;
    // line1 sun+mon = 2. Longest = 2.
    assert.equal(runDesignChecks(patterns, 2).longestStretch, 2);
});

// The live main and bilingual rosters are the regression pin for this: they reported 15 and 14
// consecutive worked days until v19.79 because a spare week counted as SEVEN. Four duties in seven
// days cannot fill a week, so a spare week always contains a rest day and can never fuse the blocks
// either side of it. 13 consecutive days is Chiltern's roster limit, so a check reporting
// 15 was not being cautious — it reported a breach that does not exist on the roster people work.
describe('worstCaseWorkedRun — a spare week is four duties, not seven', () => {
    const wk = (...d) => Object.fromEntries(DAYS.map((k, i) => [k, d[i]]));
    const W = '06:20-14:20', R = 'RD', S = 'SPARE';
    const seqOf = (...weeks) => {
        const out = [];
        weeks.forEach((w, i) => DAYS.forEach(d => out.push({ shift: w[d] })));
        return out;
    };

    test('a spare week does not bridge the blocks either side of it', () => {
        const worked = wk(W, W, W, W, W, W, W);
        // 7/7 counting gives 21. The truth is 7 + its Sunday's overtime + its four from the Monday
        // = 12: two of Monday to Saturday are always rest days, so it can never reach the next week.
        assert.equal(worstCaseWorkedRun(seqOf(worked, wk(S, S, S, S, S, S, S), worked, wk(R, R, R, R, R, R, R))), 12);
    });

    test('two adjacent spare weeks chain to nine, and are not clamped to four', () => {
        // The first week's four at its end (Wed–Sat), then the second's Sunday and its four from Monday.
        const spare = wk(S, S, S, S, S, S, S), rest = wk(R, R, R, R, R, R, R);
        assert.equal(worstCaseWorkedRun(seqOf(rest, spare, spare, rest)), 9);
    });

    test('the budget is per WEEK, so one spare week caps at its Sunday and four, however you enter it', () => {
        assert.equal(worstCaseWorkedRun(seqOf(wk(R, R, R, R, R, R, R), wk(S, S, S, S, S, S, S))), 5);
    });

    // ── THE FOUR ARE MONDAY TO SATURDAY (owner, 31 Oct 2026) ────────────────────────────────────
    // "Although people could be rostered for RDW on a Sunday cover week. The 4 days can only be the
    // contractual days which are Monday to Saturday." Until v25.03 the four could include the
    // Sunday, so a run entering a cover week took four days of it; it takes five now.
    test('a cover week\'s Sunday is overtime ON TOP of its four, never one of them', () => {
        const endsFriSat = wk(R, R, R, R, R, W, W), rest = wk(R, R, R, R, R, R, R);
        // Fri + Sat, then the cover week's Sunday as overtime and four from the Monday: 2 + 1 + 4.
        assert.equal(worstCaseWorkedRun(seqOf(endsFriSat, wk(S, S, S, S, S, S, S), rest)), 7);
        // The same week with its Sunday a rest day gives four, and nothing is carried across it.
        assert.equal(worstCaseWorkedRun(seqOf(endsFriSat, wk(R, S, S, S, S, S, S), rest)), 4);
    });

    test('spareDrawsOnFour: Monday to Saturday draw on the four, Sunday never does, on every line', () => {
        const draws = [...Array(14).keys()].map(spareDrawsOnFour);
        assert.deepEqual(draws, [false, true, true, true, true, true, true, false, true, true, true, true, true, true]);
    });

    test('a design with no spare weeks is untouched by the rule', () => {
        assert.equal(worstCaseWorkedRun(seqOf(wk(R, W, W, W, W, W, R), wk(R, W, W, W, W, W, R))), 5);
    });

    test('an all-worked design with no rest anywhere still reports the whole cycle', () => {
        const worked = wk(W, W, W, W, W, W, W);
        assert.equal(worstCaseWorkedRun(seqOf(worked, worked)), 14);
    });
});

test('runDesignChecks flags lines that are entirely rest days as unfilled', () => {
    const patterns = {
        '1': { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-14:20', thu: '06:20-14:20', fri: '06:20-14:20', sat: 'RD' },
        '2': { sun: 'RD', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' }, // unfilled
        '3': { sun: 'SPARE', mon: 'RD', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' }, // SPARE counts as filled
    };
    const checks = runDesignChecks(patterns, 3);
    assert.deepEqual(checks.unfilledLines, [2]);
});

test('runDesignChecks reports no unfilled lines when every line works at least once', () => {
    const patterns = {};
    for (let w = 1; w <= 5; w++) {
        patterns[String(w)] = { sun: 'RD', mon: '06:20-14:20', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
    }
    assert.deepEqual(runDesignChecks(patterns, 5).unfilledLines, []);
});

// ── THE SHIFT BALANCE COUNTS A COVER WEEK AS ITS DUTIES (whole-app check, Nov 2026) ──────────────
// Every other reading of a cover week here — the runs, the hours, the contracted-days ceiling — takes it as
// its SPARE_WORKED_DAYS duties. The balance counted every day marked SPARE, so the shortlisted proposals read
// 26% spare where their cover is 17% of the duties worked.
test('runDesignChecks: the shift balance counts a cover week as its SPARE_WORKED_DAYS duties, never every day marked spare', () => {
    const E = '06:20-14:20', L = '15:45-23:55';
    const spareWeek = Object.fromEntries(DAYS.map(d => [d, 'SPARE']));
    const patterns = {
        '1': { sun: 'RD', mon: E, tue: E, wed: E, thu: E, fri: E, sat: 'RD' },                // five earlies
        '2': spareWeek,                                                                     // a cover week, its Sunday spare too
        '3': { ...spareWeek, sun: 'RD' },                                                   // a cover week whose Sunday is a rest day
        '4': { ...spareWeek, sun: L },                                                      // a cover week with a Sunday duty, a late
        '5': { sun: 'RD', mon: 'SPARE', tue: L, wed: L, thu: 'RD', fri: 'RD', sat: 'RD' },   // ONE spare day on an ordinary line
    };
    const { balance } = runDesignChecks(patterns, 5);
    assert.equal(balance.coverWeeks, 3, 'a cover week is Mon–Sat spare, whatever its Sunday holds (isCoverWeek)');
    const spare = 3 * SPARE_WORKED_DAYS + 1;   // the cover weeks' duties, and the one spare day on line 5
    assert.deepEqual({ ...balance }, { early: 5, late: 3, spare, worked: 5 + 3 + spare, coverWeeks: 3 },
        `a cover week is counted by the days it is MARKED again — six or seven of them, where it works ${SPARE_WORKED_DAYS}`);
});

// ── The two readers of a shift string must agree about what a time IS (v19.38) ──────────────────
describe('canonical shift form', () => {
    test('classifyShift and startMinutes can no longer disagree — for ANY input', () => {
        // THE BUG THIS PINS, and the strongest form of it. classifyShift used to read the hour with
        // slice(0,2), which is looser than the strict parser the coverage maths uses — so
        // "6:00-14:00" was a perfectly ordinary early to one reader and unreadable to the other. The
        // shift counted in the day totals and the early/late balance while being ABSENT from the
        // hourly heat map and exempt from every short-turnaround check: silent, and in the worst
        // direction, since the heat map is what a coverage gap is spotted on.
        const everything = [
            '06:20-14:20', '14:00-22:00', '04:00-12:00', '20:59-23:59',
            '6:00-14:00', '9:5-17:00', '25:00-30:00', 'nonsense', '',
            'SPARE', 'RD', 'OFF', null, undefined, 7,
        ];
        for (const v of everything) {
            const cls = classifyShift(/** @type {any} */ (v));
            if (cls === 'early' || cls === 'late') {
                assert.notEqual(startMinutes(v), null,
                    `${JSON.stringify(v)} is classified ${cls} but has no readable start time`);
            }
        }
    });

    test('canonicalising makes a legacy unpadded value readable by both', () => {
        assert.equal(classifyShift('6:00-14:00'), 'night', 'unpadded is NOT trusted as a normal early');
        const fixed = canonicaliseShift('6:00-14:00');
        assert.equal(fixed, '06:00-14:00');
        assert.equal(classifyShift(fixed), 'early');
        assert.notEqual(startMinutes(fixed), null);
    });

    test('a value that cannot be canonicalised is visible, not silent', () => {
        // "9:5-17:00" has a single-digit MINUTE and cannot be repaired safely — 9:5 is either 9:05
        // or 9:50, and guessing would invent a shift time. So it is left alone and falls to 'night',
        // which the grid footer renders as an `N:` count. CEAs never work nights, so any N: at all is
        // a visible "something here is wrong" flag. Do NOT map it to 'rd' — that hides it again.
        //
        // This case was found BY this suite: the first version of the invariant above asserted only
        // that canonicalised values were readable, and it failed on exactly this input.
        assert.equal(canonicaliseShift('9:5-17:00'), '9:5-17:00', 'not repaired — the minute is ambiguous');
        assert.equal(classifyShift('9:5-17:00'), 'night', 'but never passed off as a normal early');
    });

    test('canonicaliseShift leaves non-times and impossible times untouched', () => {
        for (const v of ['SPARE', 'RD', 'OFF', '', 'nonsense', '25:00-30:00', '10:99-11:00'])
            assert.equal(canonicaliseShift(v), v);
        assert.equal(canonicaliseShift(null), null);
        assert.equal(canonicaliseShift(undefined), undefined);
        assert.equal(canonicaliseShift(7), 7, 'a non-string passes through unharmed');
    });

    test('normalisePatterns turns a cell that is not a string into one, so a load cannot crash the grid', () => {
        // canonicaliseShift passes a non-string through (pinned above), and the grid's label then
        // called a string method on it and threw: one hand-written cell, and no grid at all (whole-app
        // fix, Nov 2026). At the load boundary it becomes its string form, which reads as 'night' —
        // the visible flag — and an absent value stays absent, which reads as rest everywhere already.
        const out = normalisePatterns({ 1: { mon: 7, tue: { x: 1 }, wed: null, thu: 'RD' } });
        assert.equal(out['1'].mon, '7');
        assert.equal(typeof out['1'].tue, 'string');
        assert.equal(out['1'].wed, null);
        assert.equal(out['1'].thu, 'RD');
        assert.equal(classifyShift(out['1'].mon), 'night');
    });

    test('normalisePatterns fixes a whole design and mutates nothing', () => {
        const input = { '1': { mon: '6:00-14:00', tue: 'SPARE', wed: 'RD' }, '2': { mon: '07:00-15:00' } };
        const frozen = JSON.stringify(input);
        const out = normalisePatterns(input);
        assert.equal(out['1'].mon, '06:00-14:00');
        assert.equal(out['1'].tue, 'SPARE');
        assert.equal(out['2'].mon, '07:00-15:00');
        assert.equal(JSON.stringify(input), frozen, 'input is not mutated');
    });

    test('normalisePatterns survives the junk a legacy document can hold', () => {
        const out = normalisePatterns({ '1': null, '2': 'not-an-object', '3': { mon: '6:00-14:00' }, '4': {} });
        assert.deepEqual(Object.keys(out).sort(), ['3', '4'], 'unusable rows are dropped, not crashed on');
        assert.equal(out['3'].mon, '06:00-14:00');
        assert.equal(normalisePatterns(null) && Object.keys(normalisePatterns(null)).length, 0);
    });

    test('a canonicalised legacy design becomes visible to the coverage heat map', () => {
        // End-to-end of the defect: the same design, before and after.
        const legacy = { '1': { sun: 'RD', mon: '6:00-14:00', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' } };
        // Before canonicalising, the strict classifier refuses to call it an early — it lands in
        // `night`, the visible N: bucket — and it is absent from the heat map. Both readers agree it
        // is not a normal shift, which is the point: the OLD behaviour had them disagreeing.
        assert.equal(calcCoverage(legacy, 1).mon.early, 0);
        assert.equal(calcCoverage(legacy, 1).mon.night, 1, 'flagged, not silently counted as early');
        assert.equal(Math.max(...calcHourlyCoverage(legacy, 1).mon.hours), 0, 'and absent from the heat map');
        const fixed = normalisePatterns(legacy);
        assert.equal(calcCoverage(fixed, 1).mon.early, 1, 'a real early once canonicalised…');
        assert.equal(Math.max(...calcHourlyCoverage(fixed, 1).mon.hours), 1, '…and present in the heat map');
    });
});

describe('the rotation length is declared once', () => {
    test('ROTATING_LINES is the default for every window in this module', () => {
        // Literal copies kept in step by a comment is how a grid renders one number of rows while
        // the checks examine another.
        //
        // This deliberately does NOT assert the VALUE. It did (`=== 28`), and when the rotation
        // moved to 22 at v19.98 that assertion failed for the one reason a test never should: it
        // was pinning a business decision that had legitimately changed, so the only available fix
        // was to edit the expectation — which is not a check, it is a chore. The value is owned by
        // `link-designer-design.js` and the owner; what belongs in a test is that every window in this
        // module DEFAULTS to it, whatever it is. `link-designer-rotation-parity.test.mjs` covers the other
        // half — that nothing else writes the number down.
        assert.equal(typeof ROTATING_LINES, 'number');
        assert.ok(ROTATING_LINES > 0);
        const all = {};
        for (let i = 1; i <= ROTATING_LINES; i++) all[String(i)] = { sun: 'RD', mon: '06:00-14:00', tue: 'RD', wed: 'RD', thu: 'RD', fri: 'RD', sat: 'RD' };
        assert.equal(runDesignChecks(all).totalWeeks, ROTATING_LINES);
        assert.equal(calcCoverage(all).mon.early, ROTATING_LINES);
    });
});


describe('highestStoredLine — what a design holds, for the over-length notice and the printed sheet', () => {
    test('the LARGEST whole-number key, not the count of keys', () => {
        // A design saved against a longer rotation, missing some early lines: fewer keys than the rotation, a surplus
        // all the same (LD2-1, whole-app check, Dec 2026 — the printed sheet read the count and said nothing).
        const sparse = { '1': {}, '2': {}, [String(ROTATING_LINES + 2)]: {} };
        assert.equal(highestStoredLine(sparse), ROTATING_LINES + 2);
        assert.ok(Object.keys(sparse).length < ROTATING_LINES);
    });
    test('none, nothing, and keys that are not line numbers read 0', () => {
        assert.equal(highestStoredLine(null), 0);
        assert.equal(highestStoredLine(undefined), 0);
        assert.equal(highestStoredLine({}), 0);
        assert.equal(highestStoredLine({ x: {}, '2.5': {}, '-3': {} }), 0);
        assert.equal(highestStoredLine({ x: {}, '4': {} }), 4);
    });
});

test('isRest: empty, RD and OFF are rest; SPARE and a time are not', () => {
    for (const r of [undefined, null, '', 'RD', 'OFF']) assert.equal(isRest(r), true, String(r));
    for (const w of ['SPARE', '06:20-14:20']) assert.equal(isRest(w), false, w);
});

// ── HOURS A WEEK (v20.04) ────────────────────────────────────────────────────────────────────────
//
// Added because the panel could not answer the most basic question anybody asks of a roster — does
// it give people their contracted hours? — and the answer turned out to matter: the seeded 24-line
// design comes back six hours a week short, which nothing on the page had ever said.
//
// The two exclusions are what these tests are really for. Both are easy to "simplify" away, and
// each simplification produces a plausible number that is wrong in a specific direction: counting
// Sundays FLATTERS the design (it reports contracted hours using time that is not contracted), and
// dividing by all the lines DEFLATES it (it charges the average with cover weeks of zero).
describe('weeklyHours', () => {
    const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const rowOf = (o) => Object.fromEntries(DAY_KEYS.map(d => [d, o[d] ?? 'RD']));
    const SPARE = Object.fromEntries(DAY_KEYS.map(d => [d, 'SPARE']));

    test('THE LIVE MAIN ROSTER COMES TO EXACTLY 35 HOURS — the check on the check', () => {
        // Not a fixture: the real roster, which is built to the contract. If this drifts, the
        // measure has gone wrong before any design is judged by it — and a design being judged by a
        // broken yardstick is worse than having no yardstick, because it looks like an answer.
        const main = {};
        for (let w = 1; w <= CONFIG.MAIN_ROSTER_WEEKS; w++) main[String(w)] = weeklyRoster[w];
        const wh = weeklyHours(main, CONFIG.MAIN_ROSTER_WEEKS);
        assert.equal(wh.exSunday, CONTRACTED_HOURS_PER_WEEK,
            `the live roster's working lines must come to the contracted week; got ${wh.exSunday}`);
        assert.equal(wh.coverLines, 4, 'premise: the main cycle has four spare weeks');
    });

    // Nov 2026 (review, bug 3): a lone SPARE day on a working week was skipped as if it were rest —
    // no hours, and the average kept its tick — while the run checks counted it as a worked day.
    // It is a worked day of unknown time, so the figure is a floor and must say so.
    test('a lone SPARE day on a working week makes the figure PARTIAL, never zero hours', () => {
        const six = rowOf({ mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00',
            thu: '09:00-16:00', fri: '09:00-16:00' });
        const exact = weeklyHours({ 1: six }, 1);
        assert.equal(exact.complete, true, 'premise: five timed days is a complete figure');
        assert.equal(exact.loneSpareDays, 0);
        const wh = weeklyHours({ 1: { ...six, sat: 'SPARE' } }, 1);
        assert.equal(wh.loneSpareDays, 1);
        assert.equal(wh.complete, false, 'a day with no time cannot be measured, so the figure is partial');
        assert.equal(wh.exSunday, 35, 'and the timed days are still counted');
        // A whole cover week is not "lone" — it is the contracted week, and complete.
        const cover = weeklyHours({ 1: SPARE }, 1);
        assert.equal(cover.loneSpareDays, 0);
        assert.equal(cover.complete, true);
        // A Sunday SPARE is not contracted, so it leaves the Mon–Sat figure exact.
        assert.equal(weeklyHours({ 1: { ...six, sun: 'SPARE' } }, 1).complete, true);
    });

    test('SUNDAYS ARE EXCLUDED — counting them would flatter every design', () => {
        // One line: 5 × 7h Mon–Fri = 35 exactly, plus a 7h Sunday on top. Ex-Sunday must stay 35;
        // an implementation that folds Sunday in reports 42 and calls an over-run a healthy week.
        const p = { 1: rowOf({ mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00',
            thu: '09:00-16:00', fri: '09:00-16:00', sun: '09:00-16:00' }) };
        const wh = weeklyHours(p, 1);
        assert.equal(wh.exSunday, 35, 'Sunday is not contracted and must not count towards 35');
        assert.equal(wh.all, 42, 'it is still real work, and is still reported');
        assert.equal(wh.sundayHours, 7);
        assert.equal(wh.sundayDuties, 1);
    });

    test('A COVER WEEK COUNTS AS A FULL CONTRACTED WEEK, and the divisor is the whole rotation', () => {
        // Owner, Aug 2026. Until v20.98 cover weeks left BOTH halves, on the reasoning that they
        // carry no times and dividing by all the lines would charge the average with weeks of zero.
        // The premise was right, the conclusion was not: a cover week is somebody's paid contracted
        // week, so it is counted AS one rather than left out.
        //
        // The fixture is deliberately LOPSIDED — one 35h line, one 21h line, two cover weeks — so
        // the two definitions give different answers and this test can tell them apart. Two equal
        // 35h lines cannot: both readings return 35, which is why the old test passed unchanged
        // through this very change.
        const full = rowOf({ mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00',
            thu: '09:00-16:00', fri: '09:00-16:00' });               // 35h
        const light = rowOf({ mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00' });  // 21h
        const wh = weeklyHours({ 1: full, 2: light, 3: SPARE, 4: SPARE }, 4);
        // (35 + 21 + 35 + 35) / 4 = 31.5. The old reading was (35 + 21) / 2 = 28.
        assert.equal(wh.exSunday, 31.5);
        assert.equal(wh.workingLines, 2);
        assert.equal(wh.coverLines, 2);
        assert.equal(wh.lines, 4);
    });

    test('the average is over the WEEKS, so uneven weeks are fine if they average out', () => {
        // The requirement in one case: individual weeks vary widely and only the mean is the
        // contract. 42 and 28 average to 35 exactly, and neither week on its own does.
        const heavy = rowOf({ mon: '09:00-17:00', tue: '09:00-17:00', wed: '09:00-17:00',
            thu: '09:00-17:00', fri: '09:00-16:00', sat: '09:00-15:00' });   // 8+8+8+8+7+6 = 45
        const lightish = rowOf({ mon: '09:00-15:00', tue: '09:00-15:00', wed: '09:00-15:00',
            thu: '09:00-14:00', fri: '09:00-14:00' });                        // 6+6+6+5+5 = 28
        const wh = weeklyHours({ 1: heavy, 2: lightish, 3: rowOf({ mon: '09:00-14:00',
            tue: '09:00-14:00', wed: '09:00-14:00', thu: '09:00-14:00', fri: '09:00-15:00' }) }, 3);
        // 45 + 28 + 26 = 99 over 3 lines = 33. Not the contract — and the point is that the FIGURE
        // is the mean of the weeks, not a judgement about any one of them.
        assert.equal(wh.exSunday, 33);
    });

    test('an empty design is null, never zero', () => {
        // "0 hours a week" reads as a finding about the design. It is not one — there is no design.
        const wh = weeklyHours({}, 24);
        assert.equal(wh.exSunday, null);
        assert.equal(wh.all, null);
        assert.equal(wh.workingLines, 0);
    });

    test('an unreadable duty is COUNTED as unreadable, not silently skipped', () => {
        // Silently skipping it makes a design full of malformed times report a comfortable low
        // average with nothing to say why — the panel prints this count so the floor is visible.
        const p = { 1: rowOf({ mon: '09:00-16:00', tue: 'gibberish', wed: '09:00-16:00' }) };
        const wh = weeklyHours(p, 1);
        assert.equal(wh.unreadable, 1);
        assert.equal(wh.duties, 2);
        assert.equal(wh.exSunday, 14, 'the readable duties still count');
        assert.equal(wh.complete, false, 'the figure is a floor, so it is partial');
    });

    test('ONE unreadable cell beside readable times makes the figure partial, so the hours row wears no tick', () => {
        // Every line at exactly 35h, and one Saturday nobody can read: the average reads 35h 00m, on target, while the
        // row's own line says the real figure is higher. `complete` counted only whole unreadable lines, so it ticked
        // green over a sentence saying the figure was wrong.
        const week = rowOf({ mon: '07:00-14:00', tue: '07:00-14:00', wed: '07:00-14:00', thu: '07:00-14:00', fri: '07:00-14:00' });
        const p = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= 4; i++) p[String(i)] = week;
        p['1'] = { ...week, sat: '7am-3pm' };
        const wh = weeklyHours(p, 4);
        assert.equal(wh.exSunday, 35, 'premise: the readable duties alone land on the contract');
        assert.equal(wh.unreadable, 1);
        assert.equal(wh.unreadableLines, 0, 'premise: no WHOLE line is unreadable');
        assert.equal(wh.complete, false);
        assert.equal(hoursFigure(wh).text, '35h 00m (partial)');
    });

    test('an unreadable SUNDAY leaves the Sunday-free figure exact, and only the figure with Sundays partial', () => {
        // Sundays are out of the 35-hour comparison, so a Sunday nobody can read cannot make it wrong.
        const week = rowOf({ mon: '07:00-14:00', tue: '07:00-14:00', wed: '07:00-14:00', thu: '07:00-14:00', fri: '07:00-14:00' });
        const p = /** @type {Record<string, any>} */ ({});
        for (let i = 1; i <= 4; i++) p[String(i)] = week;
        p['1'] = { ...week, sun: '7am-3pm' };
        const wh = weeklyHours(p, 4);
        assert.equal(wh.unreadable, 1);
        assert.equal(wh.complete, true);
        assert.equal(wh.completeAll, false);
        assert.equal(hoursFigure(wh).text, '35h 00m');
        assert.match(hoursFigure(wh, 'all').text, /\(partial\)$/);
    });

    // ── A WHOLE LINE NOBODY COULD READ IS THE DANGEROUS ONE (v20.08, external review P2) ────────
    // The case above — a stray unreadable cell on an otherwise-readable line — is visible: the line
    // stays in the denominator, its average drops, and `unreadable` says why. A line where EVERY
    // worked cell is unreadable behaves completely differently and looks identical in that count: it
    // contributes no minutes and is excluded from `workingLines`, so it leaves the average
    // arithmetically untouched. Twenty good lines averaging exactly 35.00 beside one line that was
    // never measured is the worst thing this figure can do, because the tick is earned honestly by
    // the lines it did read.
    test('a line with NO readable time is counted as unmeasured, not quietly dropped', () => {
        const good = rowOf({ mon: '09:00-16:00', tue: '09:00-16:00', wed: '09:00-16:00',
            thu: '09:00-16:00', fri: '09:00-16:00' });            // exactly 35
        const opaque = rowOf({ mon: 'gibberish', tue: 'gibberish' });
        const wh = weeklyHours({ 1: good, 2: good, 3: opaque }, 3);

        // The trap, stated as an assertion: the unreadable line contributes NOTHING to the numerator
        // while still sitting in the denominator, so the average sags rather than staying clean —
        // and sagging is not the same as saying why. 70h over 3 lines is 23.33.
        assert.equal(wh.exSunday, 23.33, 'premise: the readable lines really do come to the contract');
        assert.equal(wh.workingLines, 2, 'the opaque line is not one of the lines that was measured');

        assert.equal(wh.unreadableLines, 1, 'the unmeasured LINE must be counted, not just its cells');
        assert.equal(wh.complete, false, 'a figure computed over fewer lines than the design has is partial');
    });

    test('`complete` is true for every design that could be fully measured', () => {
        // The mirror image, and the one that keeps the flag useful: if it were false in ordinary
        // cases the panel would wear a permanent asterisk and the real one would mean nothing.
        const good = rowOf({ mon: '09:00-16:00', fri: '09:00-16:00' });
        for (const [label, p, lines] of /** @type {[string, any, number][]} */ ([
            ['a plain design', { 1: good, 2: good }, 2],
            ['a design with cover weeks', { 1: good, 2: SPARE }, 2],
            ['an empty design', {}, 4],
        ])) {
            assert.equal(weeklyHours(p, lines).complete, true, label);
            assert.equal(weeklyHours(p, lines).unreadableLines, 0, label);
        }
    });

    test('rest days and cover days add no hours, and a duty past midnight is not negative', () => {
        const p = { 1: rowOf({ mon: '22:00-06:00', tue: 'SPARE', wed: 'RD', thu: 'OFF' }) };
        const wh = weeklyHours(p, 1);
        assert.equal(dutyMinutes('22:00-06:00'), 8 * 60, 'premise: one reading of a wrapping duty');
        assert.equal(wh.exSunday, 8);
        assert.equal(wh.duties, 1, 'SPARE is not a timed duty');
    });
});

describe('hmFromHours — the one hours-a-week formatter', () => {
    test('a fraction just under the hour CARRIES, and never renders "Xh 60m"', () => {
        // The shipped defect (v20.54): 41,990 total minutes over 20 working lines is 34.99166...
        // hours, and the old floor-hours + round-minutes pair rendered it "34h 60m each" — live,
        // wearing the green "on target" tick. Reachable with ordinary 5-minute-granular durations.
        assert.equal(hmFromHours(41990 / 60 / 20), '35h 00m');
        // Sweep the whole carry band, not one value — every fraction from .99167 up must carry.
        for (let m = 59.5; m < 60; m += 0.1) {
            const s = hmFromHours(34 + m / 60);
            assert.ok(!s.includes('60m'), `${34 + m / 60} rendered as "${s}"`);
        }
    });

    test('ordinary values are unchanged from the old formatter', () => {
        assert.equal(hmFromHours(35), '35h 00m');
        assert.equal(hmFromHours(28.85), '28h 51m');   // the seeded design's real figure
        assert.equal(hmFromHours(0), '0h 00m');
        assert.equal(hmFromHours(0.25), '0h 15m');
    });

    test('minutes are always two digits, so columns of figures align', () => {
        assert.equal(hmFromHours(6.15), '6h 09m');
    });
});


// ── hoursFigure: one way to state a weeklyHours average ───────────────────────────────────────────
describe('hoursFigure', () => {
    test('a complete average is the bare figure; one that leaves a line out says "(partial)"', () => {
        assert.deepEqual(hoursFigure({ exSunday: 35, all: 37.5, complete: true }), { hm: '35h 00m', partial: false, text: '35h 00m' });
        assert.deepEqual(hoursFigure({ exSunday: 34.5, all: 36, complete: false }), { hm: '34h 30m', partial: true, text: '34h 30m (partial)' });
        assert.equal(hoursFigure({ exSunday: 34.5, all: 36, complete: false }, 'all').text, '36h 00m (partial)');
    });
    test('nothing to average is a dash, never "0h 00m", and is not called partial', () => {
        assert.deepEqual(hoursFigure({ exSunday: null, all: null, complete: false }), { hm: null, partial: false, text: '—' });
    });
    test('it is the real weeklyHours reading: a line with no readable time makes it partial', () => {
        const wh = weeklyHours({ 1: { mon: '06:20-14:20' }, 2: { mon: 'TBC' } }, 2);
        assert.equal(wh.complete, false);
        assert.match(hoursFigure(wh).text, / \(partial\)$/);
    });
});

// ── lineTotals (v21.09) ─────────────────────────────────────────────────────────────────────────
//
// The grid's right-hand columns. Organised around the THREE line states whose totals cannot be read
// straight off the cells, because those are the only ones an implementation can get plausibly
// wrong: a cover week (no stored times, but a paid contracted week), an unfilled line (a week
// somebody works with nothing in it), and a line carrying a duty the parser cannot read.
//
// The divisor is the other half. Hours average over the whole rotation and days over the WORKING
// lines, and the two are easy to "tidy" into one — which would report a 4.2-day rotation as 3.5
// and look entirely reasonable doing it.
describe('lineTotals', () => {
    const DAY_KEYS2 = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const row = (o) => Object.fromEntries(DAY_KEYS2.map(d => [d, o[d] ?? 'RD']));
    const SPARE_ROW = Object.fromEntries(DAY_KEYS2.map(d => [d, 'SPARE']));
    const SEVEN = '09:00-16:00';   // 7h

    test('a plain line: Mon–Sat and all-week differ only by the Sunday', () => {
        const t = lineTotals({ 1: row({ mon: SEVEN, tue: SEVEN, sun: SEVEN }) }, 1);
        assert.equal(t.rows[0].exSundayMinutes, 840);   // 2 x 7h
        assert.equal(t.rows[0].allMinutes, 1260);       // 3 x 7h
        assert.equal(t.rows[0].days, 2, 'Sunday is not a contracted day and is not counted as one');
    });

    test('a COVER week is the contracted week, and its days are unknown rather than none', () => {
        // Zero would contradict the average the same rotation reports, and inventing days for it
        // would be worse. `assumed` is what lets the grid say which of the two it is showing.
        const t = lineTotals({ 1: SPARE_ROW }, 1);
        assert.equal(t.rows[0].exSundayMinutes, CONTRACTED_HOURS_PER_WEEK * 60);
        assert.equal(t.rows[0].allMinutes, CONTRACTED_HOURS_PER_WEEK * 60);
        assert.equal(t.rows[0].assumed, true);
        assert.equal(t.rows[0].days, null, 'unknown — a cover week does not record which days');
        assert.equal(t.daysAverage, null, 'and it cannot be averaged into a days figure');
        assert.equal(t.daysLines, 0);
    });

    // Whole-app review, Oct 2026: a cover week needed all SEVEN days SPARE, so one written with its
    // uncontracted Sunday as a rest day, or as a timed RDW, read as an empty line here and in
    // `weeklyHours` — 0h, and missing from the contract average — while being four days of cover.
    test('a cover week is Monday to Saturday SPARE — its Sunday may be a rest day or an RDW', () => {
        const restSunday = { ...SPARE_ROW, sun: 'RD' };
        const rdwSunday  = { ...SPARE_ROW, sun: SEVEN };
        assert.equal(isCoverWeek(restSunday), true);
        assert.equal(isCoverWeek(rdwSunday), true);
        assert.equal(isCoverWeek({ ...SPARE_ROW, sat: 'RD' }), false, 'Saturday is contracted — not a cover week');
        assert.equal(isCoverWeek(null), false);

        const t = lineTotals({ 1: restSunday, 2: rdwSunday }, 2);
        for (const r of t.rows) assert.equal(r.assumed, true, `line ${r.pos} is a cover week`);
        assert.equal(t.rows[0].allMinutes, CONTRACTED_HOURS_PER_WEEK * 60);
        assert.equal(t.rows[1].allMinutes, CONTRACTED_HOURS_PER_WEEK * 60 + 7 * 60, 'the RDW Sunday is real hours on top');

        const wh = weeklyHours({ 1: restSunday, 2: rdwSunday }, 2);
        assert.equal(wh.coverLines, 2);
        assert.equal(wh.exSunday, CONTRACTED_HOURS_PER_WEEK, 'both count as a full contracted week');
    });

    test('a cover week\'s UNREADABLE Sunday is counted, so its with-Sundays figure is a floor (16 Dec 2026)', () => {
        // It was hard-coded to 0, so the grid could not mark the cell partial while the hours left the Sunday out.
        const t = lineTotals({ 1: { ...SPARE_ROW, sun: 'half seven' }, 2: SPARE_ROW }, 2);
        assert.equal(t.rows[0].assumed, true, 'premise: still a cover week');
        assert.equal(t.rows[0].unreadable, 1);
        assert.equal(t.rows[0].allMinutes, CONTRACTED_HOURS_PER_WEEK * 60, 'nothing added for a Sunday it cannot read');
        assert.equal(t.rows[1].unreadable, 0, 'a cover week with nothing unreadable says nothing');
    });

    test('an UNFILLED line is zero and says so — it is not a cover week', () => {
        const t = lineTotals({ 1: row({}) }, 1);
        assert.equal(t.rows[0].unfilled, true);
        assert.equal(t.rows[0].assumed, false, 'an empty week is not a spare week');
        assert.equal(t.rows[0].exSundayMinutes, 0);
        assert.equal(t.daysLines, 0, 'it states no days, so it cannot pull the days average');
    });

    test('an unreadable duty is COUNTED, not silently skipped', () => {
        // Silently skipping it makes a line read as a light week with nothing to say why — the
        // same failure `weeklyHours` counts `unreadable` to avoid.
        const t = lineTotals({ 1: row({ mon: SEVEN, tue: 'half seven' }) }, 1);
        assert.equal(t.rows[0].unreadable, 1);
        assert.equal(t.rows[0].exSundayMinutes, 420, 'the figure is a floor');
        assert.equal(t.rows[0].days, 1, 'and so is the day count');
    });

    test('a LONE spare day is a duty with no times — a floor, like an unreadable one, never a light week', () => {
        // Mon–Sat SPARE on a line that is not a whole cover week. Skipped as rest, the line read as
        // two fewer working days with nothing to say why (Nov 2026).
        const t = lineTotals({ 1: row({ mon: SEVEN, tue: 'SPARE', wed: 'SPARE' }), 2: row({ tue: 'SPARE' }), 3: row({ sun: 'SPARE' }) }, 3);
        assert.equal(t.rows[0].loneSpare, 2);
        assert.equal(t.rows[0].exSundayMinutes, 420, 'the figure is a floor');
        assert.equal(t.rows[0].assumed, false, 'it is not a cover week');
        assert.equal(t.rows[1].loneSpare, 1);
        assert.equal(t.rows[1].unfilled, false, 'a line with a spare day on it is designed');
        assert.equal(t.rows[2].loneSpare, 0, 'a Sunday is not contracted, so a spare one is not a missing duty');
        assert.equal(lineTotals({ 1: SPARE_ROW }, 1).rows[0].loneSpare, 0, 'a whole cover week is counted as the contracted week, not as spare days');
    });

    test('THE DAYS AVERAGE IS OVER THE WORKING LINES, NOT THE ROTATION', () => {
        // The distinction this whole function turns on. Four lines: two worked, two cover. Over
        // the working lines the answer is 4; over the rotation it would be 2 — a rotation built to
        // 4.2 days a week reported as if people worked half the days they do.
        const four = row({ mon: SEVEN, tue: SEVEN, wed: SEVEN, thu: SEVEN });
        const t = lineTotals({ 1: four, 2: four, 3: SPARE_ROW, 4: SPARE_ROW }, 4);
        assert.equal(t.daysAverage, 4);
        assert.equal(t.daysLines, 2);
    });

    test('the average matches how the generator\'s own target was derived', () => {
        // `link-designer-default-targets.js` sets 4.2 as (5 x weekday + sat) / working. A design built to
        // that must measure back as 4.2 here, or the target and the measurement are two different
        // questions wearing one number.
        const wk = row({ mon: SEVEN, tue: SEVEN, wed: SEVEN, thu: SEVEN });        // 4 weekdays
        const wkSat = row({ mon: SEVEN, tue: SEVEN, wed: SEVEN, thu: SEVEN, sat: SEVEN }); // 5
        // 8 lines at 4 days + 2 lines at 5 = 42 days over 10 working lines = 4.2
        const pats = {};
        for (let i = 1; i <= 8; i++) pats[String(i)] = wk;
        pats['9'] = wkSat; pats['10'] = wkSat;
        assert.equal(lineTotals(pats, 10).daysAverage, 4.2);
    });

    test('every line in the rotation gets a row, in order, even the empty ones', () => {
        // The renderer indexes `rows[pos - 1]`, so a function that skipped or reordered anything
        // would put one line's totals against another's cells — wrong, and entirely plausible.
        const t = lineTotals({ 3: row({ mon: SEVEN }) }, 5);
        assert.equal(t.rows.length, 5);
        assert.deepEqual(t.rows.map(r => r.pos), [1, 2, 3, 4, 5]);
        assert.equal(t.rows[2].days, 1, 'line 3 is the one with the duty');
    });
});


// ── MINIMUM REST (v21.11) ───────────────────────────────────────────────────────────────────────
//
// Owner: "It keeps offering me a gap of 11 hours 45 minutes between a shift. That would never be
// allowed by Chiltern." It was right, and the app only REPORTED it after building — a minimum rest
// period is a condition of a design being legal, which is the same class of statement as the
// contract, and the contract is refused rather than reported.
//
// The repair is a SWAP within one day column, and the reason that is safe is the thing worth
// testing hardest: it cannot move a duty between days, so no daily headcount, no target and no
// hours figure can change. A repair that quietly rewrote the week would be a much worse bug than
// the turnaround it fixed.
describe('minimum rest between turns', () => {
    const DAY_KEYS3 = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const rowOf3 = (o) => Object.fromEntries(DAY_KEYS3.map(d => [d, o[d] ?? 'RD']));

    test('restBetween measures across midnight, and a rest day is not a turnaround', () => {
        assert.equal(restBetween('09:05-18:35', '06:20-15:20'), 11 * 60 + 45);   // the owner's case
        assert.equal(restBetween('15:55-23:55', '06:20-14:20'), 6 * 60 + 25);
        assert.equal(restBetween('06:20-14:20', 'RD'), null);
        assert.equal(restBetween('SPARE', '06:20-14:20'), null);
    });

    test('THE OWNER\'S CASE: the shipped default generates no turnaround under 12 hours', () => {
        // The regression, stated as the report was. Before v21.11 this produced exactly one — a
        // Sunday 09:05–18:35 into a Monday 06:20 open, 11h45 apart.
        const t = buildDefaultTargets();
        const r = generateLink({ slots: t.slots, spareLines: t.spareLines, lines: ROTATING_LINES });
        assert.ok(r.patterns, `refused: ${r.reason}`);
        const short = runDesignChecks(r.patterns, ROTATING_LINES).turnarounds;
        assert.deepEqual(short, [], `still short: ${short.map(x => `${x.fromShift}->${x.toShift}`).join(', ')}`);
    });

    test('the repair CANNOT change a day\'s headcount — that is why a swap is the edit', () => {
        // The property the whole approach rests on. Exchanging two lines' duties in one day column
        // leaves that day's count on every shift time exactly as it was, so the targets, the
        // contract and the coverage curve are untouched by construction rather than by re-checking.
        const before = {
            1: rowOf3({ sun: '09:00-18:00', mon: '06:00-14:00' }),   // 12h00 — legal
            2: rowOf3({ sun: '09:30-18:30', mon: '06:00-14:00' }),   // 11h30 — not
            3: rowOf3({ sun: '07:00-15:00', mon: '06:00-14:00' }),
        };
        const patterns = JSON.parse(JSON.stringify(before));
        const countByDay = (p) => Object.fromEntries(DAY_KEYS3.map(d => {
            const c = {};
            for (const w of Object.keys(p)) { const v = p[w][d]; c[v] = (c[v] || 0) + 1; }
            return [d, c];
        }));
        const wanted = countByDay(before);
        repairShortRest(patterns, 3);
        assert.deepEqual(countByDay(patterns), wanted,
            'a swap moved a duty between days — every target downstream is now wrong');
    });

    test('it will not FIX one line by breaking another', () => {
        // The failure a swap invites, and the one that reads as success: line 1's turnaround is
        // repaired by handing its Monday to somebody whose own Sunday finish cannot take it. The
        // total count of breaches stays the same and the panel looks no better, so the repair has to
        // check BOTH lines' adjacencies before it accepts a swap — line 2 here is the trap and line
        // 3 is the answer, and they are in that order deliberately.
        const patterns = {
            1: rowOf3({ sun: '09:30-18:30', mon: '06:00-14:00' }),   // 11h30 — the breach
            2: rowOf3({ sun: '13:00-22:30', mon: '20:00-23:55' }),   // taking an 06:00 would break it
            3: rowOf3({ mon: '20:00-23:00' }),                       // Sunday off — safe partner
        };
        const { remaining } = repairShortRest(patterns, 3);
        assert.deepEqual(remaining, [], 'the breach was moved rather than removed');
        assert.ok(restBetween(patterns['2'].sun, patterns['2'].mon) >= MIN_REST_MINUTES,
            'line 2 was handed a turnaround it cannot rest');
    });

    test('either duty of a short turnaround can move — the EARLIER one when no swap of the later one works', () => {
        // Whole-app check, Nov 2026: it only ever moved the LATER duty, so a table that one swap of the earlier
        // duty fixes was refused as "short rest" (invariant 4 is refusing what it CANNOT repair). Line 1's
        // Saturday close runs into line 2's Sunday open. No swap of that Sunday works — the other openers are the
        // same duty, and the one close would follow it into line 2's Monday open — but line 3's Saturday open can
        // trade places with the close, because what follows line 3 is another close.
        const E = '06:20-14:20', L = '15:45-23:55';
        const patterns = {
            1: rowOf3({ sun: E, sat: L }), 2: rowOf3({ sun: E, mon: E }),
            3: rowOf3({ sun: E, sat: E }), 4: rowOf3({ sun: L }),
        };
        const before = JSON.parse(JSON.stringify(patterns));
        assert.equal(runDesignChecks(patterns, 4).turnarounds.length, 1, 'premise: one short turnaround');
        const { repaired, remaining } = repairShortRest(patterns, 4);
        assert.deepEqual(remaining, [], 'refused a table that one swap of the earlier duty fixes');
        assert.equal(repaired, 1);
        assert.deepEqual(runDesignChecks(patterns, 4).turnarounds, [], 'the breach was moved rather than removed');
        // Still a swap within one day column, so every day's headcount on every time is exactly as it was.
        for (const d of DAY_KEYS3) {
            assert.deepEqual(Object.values(patterns).map(r => r[d]).sort(), Object.values(before).map(r => r[d]).sort(),
                `${d}: a duty moved between days`);
        }
    });

    test('a timed partner is taken before a rest day, so nobody\'s days at work change when a swap of two turns will do', () => {
        // "Timed↔timed swaps first (days worked unchanged); timed↔rest only if none fixes it (a line's week shifts by a
        // day)" — repairShortRest. Both swaps fix line 1 here, and the rest day is met FIRST (line 2): taking it hands a
        // line with a week off a Monday at work. Trying rest days first passed every test (gap check, 22 Dec 2026).
        const patterns = {
            1: rowOf3({ sun: '09:30-18:30', mon: '06:00-14:00' }),   // 11h30 — the breach
            2: rowOf3({}),                                           // a week at rest: a swap with it moves a day's work
            3: rowOf3({ mon: '10:00-18:00' }),                       // Sunday off: its Monday can trade places
        };
        assert.equal(runDesignChecks(patterns, 3).turnarounds.length, 1, 'premise: one short turnaround');
        const { repaired, remaining } = repairShortRest(patterns, 3);
        assert.deepEqual([repaired, remaining], [1, []]);
        assert.deepEqual(DAY_KEYS3.map(d => patterns['2'][d]), DAY_KEYS3.map(() => 'RD'), 'the line at rest was handed a day at work');
        assert.deepEqual([patterns['1'].mon, patterns['3'].mon], ['10:00-18:00', '06:00-14:00'], 'the two Mondays traded places');
    });

    test('a whole SPARE week is never touched', () => {
        // A spare week is a whole week. Swapping a duty into one turns a cover week into a working
        // week with six spare days — a different thing wearing the same word.
        const patterns = {
            1: rowOf3({ sun: '09:30-18:30', mon: '06:00-14:00' }),
            2: Object.fromEntries(DAY_KEYS3.map(d => [d, 'SPARE'])),
            3: rowOf3({ sun: '07:00-15:00', mon: '06:00-14:00' }),
        };
        repairShortRest(patterns, 3);
        assert.ok(DAY_KEYS3.every(d => patterns['2'][d] === 'SPARE'), 'the cover week was broken into');
    });

    test('it reports what it could NOT fix rather than walking the breach elsewhere', () => {
        // Every line closes and opens, so no swap helps. The honest answer is a refusal with the
        // gap named — "fix the rest" is not advice, and the remedy is always a shift time.
        // Every line identical, alternating a 23:55 close with an 06:20 open — 6h25 apart, and
        // every candidate partner holds the same duty, so there is no swap to make.
        const patterns = {};
        for (let w = 1; w <= 4; w++) {
            patterns[w] = rowOf3(Object.fromEntries(
                DAY_KEYS3.map((d, i) => [d, i % 2 ? '06:20-14:20' : '15:55-23:55'])));
        }
        const { remaining } = repairShortRest(patterns, 4);
        assert.ok(remaining.length > 0);
        assert.ok(remaining.every(r => r.rest < MIN_REST_MINUTES));
    });

    test('the generator REFUSES rather than shipping one it cannot repair', () => {
        const slots = [
            { time: '15:55-23:55', weekday: 12, sat: 12, sun: 12 },
            { time: '06:20-14:20', weekday: 12, sat: 12, sun: 12 },
        ];
        const r = generateLink({ slots, spareLines: 0, lines: 24, requireContract: false });
        assert.equal(r.patterns, null);
        assert.equal(r.reason, 'short-rest');
        assert.ok(typeof r.shortRest === 'number' && r.shortRest < MIN_REST_MINUTES,
            'the refusal has to name the gap — it is the only actionable fact in it');
    });
});

