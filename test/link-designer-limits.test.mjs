// @lane hygiene
/**
 * link-designer-limits.test.mjs — the HARD limits (v19.80).
 * Run: node scripts/run-tests.mjs test/link-designer-limits.test.mjs   (part of `npm run test:hygiene`)
 *
 * WHY THE WEIGHTING HERE IS DIFFERENT FROM link-designer-fatigue.test.mjs. That suite guards a panel that
 * reports advisory factors and never passes or fails a design, so its dangerous failure is a design
 * showing nothing and being read as approved. This one guards a check that DOES pass or fail, against
 * a hard ceiling — so its dangerous failure is narrower and sharper: **saying `ok` when the answer
 * is not known, or when the design permits a breach it does not always produce.**
 *
 * Every case below is pointed at one of those two.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { assessHardLimits, MAX_CONSECUTIVE_WORKED_DAYS, POLICY_SOURCE_CONFIRMED, contractedDaysPerYear } from '../link-designer-limits.js';
import { ROTATING_LINES } from '../link-designer-design.js';
import { assessFatigue } from '../link-designer-fatigue.js';
import { weeklyRoster, bilingualRoster } from '../roster-cycle-data.js';
import { CONFIG } from '../roster-data.js';

// Each live roster at its OWN cycle length, never a written number (CLAUDE.md: a cycle's length is a CONFIG constant).
const MAIN = CONFIG.MAIN_ROSTER_WEEKS, BILINGUAL = CONFIG.BILINGUAL_ROSTER_WEEKS;

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const W = '06:20-14:20';
const R = 'RD';
const S = 'SPARE';
const design = (...weeks) => {
    const p = {};
    weeks.forEach((w, i) => { p[String(i + 1)] = Object.fromEntries(DAYS.map((d, j) => [d, w[j]])); });
    return p;
};
const wk = (...d) => d;
const only = (patterns, lines) => assessHardLimits(patterns, lines).checks[0];

describe('the 13-consecutive-day limit', () => {
    test('the limit is 13 and the row quotes the constant, not a literal', () => {
        assert.equal(MAX_CONSECUTIVE_WORKED_DAYS, 13);
        const c = only(design(wk(W, W, W, W, W, R, R)), 1);
        assert.equal(c.limit, 13);
        assert.match(c.title, /13/);
    });

    test('13 is within the limit and 14 breaches it — the boundary, both sides', () => {
        // 13 worked then a rest: exactly at the ceiling.
        const at13 = design(
            wk(W, W, W, W, W, W, W),
            wk(W, W, W, W, W, W, R),
        );
        assert.equal(only(at13, 2).status, 'ok');
        assert.equal(only(at13, 2).value, 13);

        // One more day and it cannot be run.
        const at14 = design(
            wk(W, W, W, W, W, W, W),
            wk(W, W, W, W, W, W, W),
            wk(R, R, R, R, R, R, R),
        );
        assert.equal(only(at14, 3).status, 'breach');
        assert.equal(only(at14, 3).value, 14);
    });

    test('an EMPTY design is `unknown`, never `ok`', () => {
        // The single most dangerous sentence this module could produce is "no breach found" about a
        // design with nothing in it. `toSequence` fills a missing line with RD, so an empty design
        // yields a full-length run of rest days and a longest run of 0 — which reads as a
        // comfortable pass unless this is handled explicitly.
        const a = assessHardLimits({}, 28);
        assert.equal(a.checks[0].status, 'unknown');
        assert.equal(a.checks[0].value, null);
        assert.equal(a.assessable, false);
        assert.equal(a.breaches, 0);
    });

    test('an all-rest design is `unknown` too — it is not a compliant design, it is no design', () => {
        assert.equal(only(design(wk(R, R, R, R, R, R, R), wk(R, R, R, R, R, R, R)), 2).status, 'unknown');
    });

    test('a part-built design is `unknown`, not `ok` — its undesigned lines could still breach', () => {
        // Rule 2 in the module header names the part-built case as well as the empty one. This test
        // used to assert `ok` for one filled line of 28, i.e. a green "within limits" tick about 27
        // lines nobody had drawn. The run so far is still stated, so the check does not go quiet.
        const a = assessHardLimits(design(wk(R, W, W, W, W, W, R)), 28);
        assert.equal(a.checks[0].status, 'unknown');
        assert.equal(a.assessable, false);
        assert.match(a.checks[0].detail, /27 of 28 lines/);
        assert.match(a.checks[0].detail, /5 days/, 'the longest run so far is still reported');
    });

    test('a part-built design that ALREADY breaches says so — the guard does not swallow it', () => {
        // Designing the remaining lines can only add worked days, never remove one, so a breach
        // found in the part that exists is a breach of the design, and it is when the designer
        // needs to hear it.
        const a = assessHardLimits(design(wk(W, W, W, W, W, W, W), wk(W, W, W, W, W, W, W)), 3);
        assert.equal(a.checks[0].status, 'breach');
        assert.equal(a.breaches, 1);
    });
});

describe('the answer is the worst case, which is what makes it a hard-limit check', () => {
    test('a spare week is counted at four duties and its Sunday, not seven', () => {
        // 7 worked + a spare week. At 7/7 the spare week bridges and the answer would be 14 (breach);
        // four duties on Monday to Saturday cannot fill a week, so the real ceiling is 7 + the
        // Sunday's overtime + 4 = 12 (11 until v25.03, when the four could include the Sunday).
        // Line 3 carries one isolated duty so the design is complete — an all-rest line is undesigned,
        // and a part-built design is `unknown` rather than `ok`.
        const c = only(design(wk(W, W, W, W, W, W, W), wk(S, S, S, S, S, S, S), wk(R, R, R, W, R, R, R)), 3);
        assert.equal(c.value, 12);
        assert.equal(c.status, 'ok');
    });

    test('a design that only SOMETIMES goes past 13 still breaches — the link permits it', () => {
        // 10 worked days running into a spare week. Most arrangements of that week keep the run at
        // 13 or under — any that leaves its Sunday off ends it at 10 — but the Sunday's overtime and
        // the four from the Monday give 15. The roster clerk chooses week by week, so the link
        // allows a breach and must say so.
        const c = only(design(
            wk(R, R, R, R, W, W, W),
            wk(W, W, W, W, W, W, W),
            wk(S, S, S, S, S, S, S),
            wk(R, R, R, R, R, R, R),
        ), 4);
        assert.equal(c.value, 15);
        assert.equal(c.status, 'breach');
    });

    test('the detail says it is a worst case WHENEVER a spare week could move it', () => {
        const withSpare = only(design(wk(W, W, W, R, R, S, S)), 1);
        assert.match(withSpare.detail, /worst case/i);
        // …and does not claim a caveat that does not apply.
        const without = only(design(wk(W, W, W, R, R, R, R)), 1);
        assert.doesNotMatch(without.detail, /worst case/i);
    });
});

describe('the live rosters', () => {
    test('both are within the 13-day limit, and the figures are the corrected ones', () => {
        // These read 15 and 14 before v19.79, when a spare week counted as seven worked days — i.e.
        // the tool reported a breach on the roster people are actually working. Pinned here so
        // that cannot come back silently. The bilingual figure was 8 until v25.03: its two cover
        // weeks wrap into each other, and the second's Sunday is now overtime on top of its four.
        assert.deepEqual(
            [only(weeklyRoster, MAIN).value, only(bilingualRoster, BILINGUAL).value],
            [9, 9],
        );
        assert.equal(only(weeklyRoster, MAIN).status, 'ok');
        assert.equal(only(bilingualRoster, BILINGUAL).status, 'ok');
    });
});

describe('the separation from the advisory ORR factors', () => {
    test('a hard-limit check is NOT one of assessFatigue\'s results', () => {
        // The whole reason this lives in its own module. If a hard limit ever appears in the
        // fatigue results array it will be tallied into "N present · N standing", wear the amber
        // edge, and collapse into the quiet-rows disclosure when it passes — none of which would
        // look wrong on screen.
        const fat = assessFatigue(weeklyRoster, MAIN);
        for (const r of fat.results) {
            assert.notEqual(r.id, 'consecutive-days');
            assert.doesNotMatch(String(r.family || ''), /legal/i);
        }
    });

    test('a hard-limit status is never one of the fatigue vocabulary words', () => {
        // `present` / `standing` / `clear` / `n/a` are advisory words — a hard limit must not borrow
        // them, or a future render could pick up the fatigue module's icon and colour maps by name
        // and quietly turn a breach amber.
        // Each roster at its own length: the bilingual one at the main's left lines 9 on undrawn, so every check was
        // `unknown` and its `ok` never reached this loop.
        const statuses = new Set(['ok', 'breach', 'unknown']);
        /** @type {Set<string>} */ const seen = new Set();
        for (const [patterns, lines] of /** @type {Array<[any, number]>} */ ([[weeklyRoster, MAIN], [bilingualRoster, BILINGUAL], [{}, ROTATING_LINES]])) {
            for (const c of assessHardLimits(patterns, lines).checks) { assert.ok(statuses.has(c.status)); seen.add(c.status); }
        }
        assert.ok(seen.has('ok') && seen.has('unknown'), 'premise: both a judged roster and an empty design were assessed');
    });
});

// ── THE CLAIM, NOT JUST THE NUMBER (v19.85, external review P1; re-sourced v19.90) ──────────────
// This module has carried three different attributions for the same 13, and that is why the claim
// is pinned as hard as the number. It first called it "the UK railway legal maximum" and printed
// "cannot be run" in red on a sheet going to an assessing manager, sourced only to "owner,
// Aug 2026"; an external review could not substantiate that, so v19.85 reclassified it as a
// Chiltern company limit. True and safe, but it understated the provenance. The owner then supplied
// the real source: the **Hidden report** into the Clapham Junction crash of 1988, whose
// working-hours recommendations the industry adopted.
//
// So there are now TWO things to hold at once, and each has failed once: the row must name a source
// that can actually be checked, AND it must not present that source as legislation — Hidden is an
// inquiry report, not statute. The ORR's framing is different again (more than 13 shifts without a
// 48h BREAK, as advisory factor FF11 — a different measurement, done separately in
// link-designer-fatigue.js), so the two must not be conflated either.
//
// The number was already pinned before any of this. Pinning a number does not pin the CLAIM around
// it, which is why the whole comprehensive suite went on asserting an unsupported premise without a
// murmur.
describe('the basis names the Hidden report and never claims to be law', () => {
    const everyString = (/** @type {any} */ r) => [r.title, r.basis, r.detail].join(' ');

    test('the basis cites Hidden, not a house rule and not legislation', () => {
        const c = assessHardLimits(design(wk(W, W, W, W, W, R, R)), 1).checks[0];
        assert.match(c.basis, /Hidden/i);
        assert.doesNotMatch(c.basis, /legal|statut|law|UK railway/i);
    });

    test('every assessable row quotes the source in its prose too, not only in `basis`', () => {
        // `basis` renders as a small note beside the title; the detail is the sentence a reader
        // actually reads on the printed sheet. A pass and a breach build separate strings, so a
        // re-sourcing that updated only one of them would leave the other quoting the old
        // attribution — which is exactly how "Chiltern company limit" ended up in three files.
        // Both lines drawn, or the "pass" is a part-built `unknown` — which it was until the test audit
        // (7 Nov 2026), so the passing row's prose was never read here.
        const statuses = [];
        for (const patterns of [design(wk(W, W, W, W, W, R, R), wk(W, W, W, W, W, R, R)),
                                design(wk(W, W, W, W, W, W, W), wk(W, W, W, W, W, W, W))]) {
            const c = assessHardLimits(patterns, 2).checks[0];
            statuses.push(c.status);
            assert.match(c.detail, /Hidden/i, `a "${c.status}" row must name its source: ${c.detail}`);
        }
        assert.deepEqual(statuses, ['ok', 'breach']);
    });

    test('no row anywhere claims to be law — in ANY state', () => {
        // Breach, pass and unknown each build their own strings, so each is checked. A wording
        // change that only ever fires on a breach would otherwise slip through untested — and did:
        // there was no breach here until the test audit (7 Nov 2026), so "above the legal maximum of
        // 13" passed every suite. Each design is assessed at its own length; the two drawn at the
        // full rotation bring in the contracted-days row, which a shorter one never shows.
        const full = (/** @type {string[]} */ week) => Object.fromEntries(Array.from({ length: ROTATING_LINES },
            (_, i) => [String(i + 1), Object.fromEntries(DAYS.map((d, j) => [d, week[j]]))]));
        const seen = new Set();
        for (const [patterns, lines] of [
            [design(wk(W, W, W, W, W, R, R)), 1],                            // ok
            [design(wk(W, W, W, W, W, W, W), wk(W, W, W, W, W, W, W)), 2],   // breach
            [{}, 1], [design(wk(R, R, R, R, R, R, R)), 1],                   // unknown
            [full(wk(R, W, W, W, W, R, R)), ROTATING_LINES],                 // both limits met
            [full(wk(R, W, W, W, W, W, R)), ROTATING_LINES],                 // over the contracted-days ceiling
        ]) {
            for (const c of assessHardLimits(patterns, lines).checks) {
                seen.add(`${c.id}:${c.status}`);
                assert.doesNotMatch(everyString(c), /\blegal\b|\blaw\b|statut|legislation/i,
                    `a "${c.status}" row must not present itself as law: ${everyString(c)}`);
            }
        }
        for (const s of ['consecutive-days:ok', 'consecutive-days:breach', 'consecutive-days:unknown',
                         'contracted-days:ok', 'contracted-days:breach']) {
            assert.ok(seen.has(s), `no ${s} row was checked, so its wording is not covered`);
        }
    });

    test('and it is still a HARD limit — the reclassification must not soften the verdict', () => {
        // The point of the change is the SOURCE, not the strength. A breach must still be a breach.
        const long = {};
        for (let i = 1; i <= 3; i++) long[String(i)] = Object.fromEntries(DAYS.map(d => [d, W]));
        const r = assessHardLimits(long, 3);
        assert.equal(r.checks[0].status, 'breach');
        assert.equal(r.breaches, 1);
    });
});

// ── SOURCE EVIDENCE, FOR EVERY LIMIT — NOT JUST THE ONE THAT EXISTS TODAY ───────────────────────
// External review, v19.89 P2: a value this app prints in red as something a design "cannot" exceed,
// on a sheet that goes to an assessing manager, has to say where it came from. At the time that was
// written the answer was "owner, Aug 2026" — an attribution to a person, which is not a source: it
// cannot be looked up, it carries no date, and nobody reading the sheet can check it.
//
// The block above pins the ONE limit that exists. This one pins the RULE, so the next limit added
// here cannot arrive without evidence. That distinction is the whole lesson of this module's three
// attributions: each was fixed by editing the strings, and each time every test still passed,
// because the tests described the limit rather than the standard it had to meet.
//
// Deliberately NOT asserting the word "Hidden" — a second limit may legitimately come from a
// different document. What it may never do is cite a person, a placeholder, or nothing at all.
describe('every hard limit carries checkable evidence, whatever it is', () => {
    // Assessed at TWO lines, so a state must draw both. The "ok" and "spare" entries drew one, and an
    // undrawn line makes a design part-built: both were `unknown`, so no passing row was ever checked
    // here (test audit, 7 Nov 2026). The first test below now holds the list to every state.
    const EVERY_STATE = [
        design(wk(W, W, W, W, W, R, R), wk(W, W, W, W, W, R, R)),     // ok
        design(wk(W, W, W, W, W, W, W), wk(W, W, W, W, W, W, W)),     // breach
        {},                                                           // unknown
        design(wk(R, R, R, R, R, R, R)),                              // unknown (all rest)
        design(wk(W, W, W, R, R, S, S), wk(W, W, W, W, W, R, R)),     // spare days in play (ok)
    ];
    const everyCheck = function* () {
        for (const patterns of EVERY_STATE) {
            for (const c of assessHardLimits(patterns, 2).checks) yield c;
        }
    };

    test('a basis is present, in every state, on every check', () => {
        let seen = 0;
        for (const c of everyCheck()) {
            assert.equal(typeof c.basis, 'string', `${c.id}: basis must be a string`);
            assert.ok(c.basis.trim().length >= 10,
                `${c.id} ("${c.status}"): basis "${c.basis}" is too short to identify a source`);
            seen++;
        }
        // Guard the guard: if a refactor ever returns no checks, the loop above passes vacuously.
        assert.ok(seen >= EVERY_STATE.length, `expected at least one check per state, saw ${seen}`);
        // …and the list must keep every STATE it claims, or a row's wording goes unchecked again.
        assert.deepEqual([...new Set([...everyCheck()].map(c => c.status))].sort(), ['breach', 'ok', 'unknown']);
    });

    test('a basis names a SOURCE, never a person and never a placeholder', () => {
        // "owner, Aug 2026" is the exact string this test exists to reject, so it is listed first.
        const NOT_A_SOURCE = /\bowner\b|\bgareth\b|\bG\. ?Miller\b|\bme\b|\bTBC\b|\bTODO\b|\bunknown\b|\bassumed\b/i;
        for (const c of everyCheck()) {
            assert.doesNotMatch(c.basis, NOT_A_SOURCE,
                `${c.id}: "${c.basis}" attributes the limit to a person or a placeholder, not to a source`);
        }
    });

    test('a basis carries a DATE or a document name — something that can be looked up', () => {
        // A year is the cheapest thing that makes a citation checkable, and every standard this app
        // could quote has one. Accepts either a 4-digit year or an explicit "report"/"standard"/
        // "agreement"/"guideline" noun, so a future limit citing an undated house standard by name
        // still passes — but a bare adjective like "industry limit" does not.
        for (const c of everyCheck()) {
            assert.match(c.basis, /\b(19|20)\d{2}\b|\breport\b|\bstandard\b|\bagreement\b|\bguideline/i,
                `${c.id}: "${c.basis}" names nothing a reader could go and check`);
        }
    });

    test('the limit itself is a number, and the row states it', () => {
        // A limit rendered without its threshold is an assertion, not a check.
        for (const c of everyCheck()) {
            assert.equal(typeof c.limit, 'number', `${c.id}: limit must be numeric`);
            assert.match(c.title, new RegExp(String(c.limit)),
                `${c.id}: the title must quote the limit it was measured against`);
        }
    });

    // ── AND THE SOURCE MUST BE CITED IN THE RIGHT TENSE (v19.96, external review P1) ────────────
    // The two rules below are what the v19.90 attribution broke, and neither of the ones above
    // could see it: the basis named a real, dated, checkable document — the Hidden report — and
    // passed every assertion in this block. What it got wrong was the TENSE. It presented a
    // standard withdrawn in 2007 as the current industry limit, under a heading reading
    // "Industry limits · Hidden report — must be met".
    //
    // That is worse than a vague citation, because it fails in the one place it is meant to work:
    // an assessing manager who takes the invitation to go and check finds a nineteen-year-old
    // withdrawn standard, and is then entitled to discount every other number on the sheet.

    test('a row that says "must be met" names WHOSE limit it is', () => {
        // A hard limit is somebody's rule. "13 is the limit" prompts "says who?"; "Chiltern's
        // roster policy sets 13" can be actioned — the manager knows which document to ask for.
        // Accepts any duty holder or instrument, not Chiltern specifically: a limit that genuinely
        // came from a live national standard would name that instead.
        for (const c of everyCheck()) {
            assert.match(c.basis, /chiltern|company|policy|agreement|regulation/i,
                `${c.id}: "${c.basis}" states a limit without saying whose it is`);
        }
    });

    test('a WITHDRAWN standard is never cited as if it were current', () => {
        // The Hidden working-hours limits were carried by a group standard withdrawn in 2007; the
        // ORR now expects a risk-based fatigue management system, and RAIB describes them as
        // historic and superseded. Citing Hidden is right — it is where the number came from and it
        // is what Chiltern's policy is derived from — but it has to be marked as an ORIGIN.
        //
        // Keyed on the citation rather than on a blocklist of present-tense phrasings: any row
        // naming Hidden must also carry a word placing it in the past, in every string a reader
        // sees. That fails on "the Hidden limit of 13" (v19.90's wording) and passes on "the
        // historic Hidden standard", which is the distinction that actually matters.
        const HISTORIC = /legacy|historic|former|withdrawn|derived from/i;
        for (const c of everyCheck()) {
            for (const [field, text] of [['basis', c.basis], ['detail', c.detail]]) {
                if (!/hidden/i.test(String(text))) continue;
                assert.match(String(text), HISTORIC,
                    `${c.id}: ${field} cites Hidden as current — "${text}". That standard was withdrawn in 2007; ` +
                    `cite it as the ORIGIN of the company limit, not as the limit itself`);
            }
        }
    });

    // ── AND AN UNPRODUCED CITATION IS A STATE, NOT A COMMENT (v20.08, external review P1) ───────
    // Every rule above is satisfied by a basis that names Chiltern policy and marks Hidden historic
    // — and the v20.07 strings did all of that while the policy itself had never been produced.
    // What the row could not say was that difference, so the sheet read as sourced. The evidence
    // state now lives in `POLICY_SOURCE_CONFIRMED` and every string is derived from it; these two
    // assertions are the pair that make the flag load-bearing rather than decorative, and they fail
    // in BOTH directions so the day the citation lands is a test failure, not a forgotten edit.
    test('the basis discloses an outstanding citation, and stops once it is not', () => {
        for (const c of everyCheck()) {
            if (POLICY_SOURCE_CONFIRMED) {
                assert.doesNotMatch(c.basis, /outstanding|unconfirmed|to be confirmed/i,
                    `${c.id}: the policy source is confirmed, so "${c.basis}" should cite it, not hedge`);
            } else {
                assert.match(c.basis, /outstanding|unconfirmed|not confirmed|to be confirmed/i,
                    `${c.id}: "${c.basis}" reads as a sourced limit, but the policy document has never ` +
                    'been produced. ROADMAP.md class C cannot be rendered as though it were A or B');
            }
        }
    });

    test('an unconfirmed limit reports the measurement, never the verdict', () => {
        // "It cannot be run as drawn." is a CONSEQUENCE, and a consequence needs the rule behind it.
        // Until then the row may say what the design reaches and what to go and check — which is
        // still actionable, and is the honest form of the same finding.
        if (POLICY_SOURCE_CONFIRMED) return;
        for (const c of everyCheck()) {
            assert.doesNotMatch(c.detail, /cannot be run|must not be run|is not permitted/i,
                `${c.id}: "${c.detail}" states a verdict on an unconfirmed limit`);
        }
    });

    test('and no row claims the limit is industry-wide TODAY', () => {
        // The complement of the rule above, for the phrasing that does not mention Hidden at all.
        // "an industry limit" was true in 1990 and is not true now; on a sheet with no date on it,
        // an unqualified present-tense claim reads as current.
        // Collected and asserted ONCE (test audit, 22 Dec 2026): the assertion used to sit behind `if (!m) continue`,
        // so on a healthy tree — where no row uses the phrase at all — the test made no assertion whatever.
        const claims = [];
        for (const c of everyCheck()) {
            const text = [c.title, c.basis, c.detail].join(' ');
            const m = text.match(/\b(industry|national|railway)[- ](limit|standard|maximum|rule)s?\b/i);
            if (m && !/legacy|historic|former|withdrawn/i.test(text.slice(Math.max(0, m.index - 40), m.index))) claims.push(`${c.id}: "${m[0]}" presents the limit as currently industry-wide: ${text}`);
        }
        assert.deepEqual(claims, []);
    });
});

// ── THE CONTRACTED-DAYS CEILING (v24.47) ────────────────────────────────────────────────────────
// The 26-line rules' fourth hard limit. Built on a real shortlisted design (Second Edition's
// shape, rebuilt here from its day totals) so the figure is the one the owner's sheets print.
describe('the contracted-days ceiling — 219 a year, at the link\'s own length', () => {
    /** A 26-line design: 5 all-SPARE cover lines, `duties` Mon–Sat timed duties spread EVENLY over
     *  the other 21 (every line drawn, or the ceiling is rightly not assessed at all). */
    const linkOf = (/** @type {number} */ duties) => {
        /** @type {Record<string, any>} */ const p = {};
        const cover = new Set([1, 6, 11, 16, 21]);
        const working = [];
        for (let pos = 1; pos <= ROTATING_LINES; pos++) {
            if (cover.has(pos)) p[String(pos)] = Object.fromEntries(DAYS.map(d => [d, 'SPARE']));
            else { p[String(pos)] = Object.fromEntries(DAYS.map(d => [d, 'RD'])); working.push(pos); }
        }
        const days = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
        for (let i = 0; i < duties; i++) {
            const pos = working[i % working.length], n = Math.floor(i / working.length);
            p[String(pos)][days[n]] = '07:00-15:00';
        }
        return p;
    };
    const ceiling = (/** @type {any} */ p) => assessHardLimits(p).checks.find(c => c.id === 'contracted-days');

    test('89 duties is 218.6 — the shortlist\'s figure, within', () => {
        assert.equal(contractedDaysPerYear(linkOf(89), ROTATING_LINES).toFixed(1), '218.6');
        assert.equal(ceiling(linkOf(89))?.status, 'ok');
    });

    // Whole-app review, Oct 2026: a cover week was recognised only when all SEVEN days read SPARE,
    // so the same week written with its uncontracted Sunday as a rest day — or as a timed RDW —
    // counted as an empty line: no days towards the ceiling, and a breach that read as within it.
    test('a cover week is Monday to Saturday — its Sunday may be a rest day or an RDW', () => {
        const canonical = contractedDaysPerYear(linkOf(90), ROTATING_LINES);
        for (const sunday of ['RD', '07:15-15:45']) {
            const p = linkOf(90);
            p['1'].sun = sunday;
            assert.equal(contractedDaysPerYear(p, ROTATING_LINES), canonical, `Sunday ${sunday}`);
            assert.equal(ceiling(p)?.status, 'breach', `Sunday ${sunday}: still over the 219`);
        }
    });

    // Nov 2026 (review, bug 3): a single SPARE day on a working week — a worked day whose time is
    // not set yet — counted as NO day here while the run checks counted it as worked, so a design
    // over the ceiling read "within the 219". Built from the 218.6 link, so one day more crosses it.
    test('a lone SPARE day on a working week is a worked day, so it can cross the ceiling', () => {
        const p = linkOf(89);
        const working = Object.keys(p).find(k => p[k].mon === 'RD' || p[k].tue === 'RD' || p[k].sat === 'RD');
        const day = /** @type {string} */ (['mon', 'tue', 'wed', 'thu', 'fri', 'sat'].find(d => p[String(working)][d] === 'RD'));
        p[String(working)][day] = 'SPARE';
        assert.equal(contractedDaysPerYear(p, ROTATING_LINES).toFixed(1), contractedDaysPerYear(linkOf(90), ROTATING_LINES).toFixed(1),
            'a lone spare day counts exactly as one more duty');
        assert.equal(ceiling(p)?.status, 'breach', 'and the design is over the 219, not within it');
        // …but a SUNDAY spare is overtime, as a Sunday duty is, and never a contracted day.
        const q = linkOf(89); q[String(working)].sun = 'SPARE';
        assert.equal(contractedDaysPerYear(q, ROTATING_LINES).toFixed(1), '218.6');
    });

    // Audit of 22 Dec 2026: a cell that is neither rest, spare nor a time ("TRG", from an old design) was worked in the
    // run checks and in the line totals' days, and no day at all here.
    test('a cell nobody can read is a worked day here too, as the run checks count it', () => {
        const p = linkOf(89);
        const line = /** @type {string} */ (Object.keys(p).find(k => p[k].sat === 'RD'));
        p[line].sat = 'TRG';
        assert.equal(contractedDaysPerYear(p, ROTATING_LINES), contractedDaysPerYear(linkOf(90), ROTATING_LINES));
        assert.equal(ceiling(p)?.status, 'breach', 'the day it counts is the one that crosses the 219');
        for (const rest of ['OFF', '', null, undefined]) {
            p[line].sat = rest;
            assert.equal(contractedDaysPerYear(p, ROTATING_LINES).toFixed(1), '218.6', `${String(rest)} is rest`);
        }
    });

    test('one duty more is 220.6 — a breach, reported as a measurement, never a verdict', () => {
        const c = ceiling(linkOf(90));
        assert.equal(c?.status, 'breach');
        assert.equal(c?.value, 220.6);
        assert.doesNotMatch(String(c?.detail), /cannot be run|must not be run/i);
    });

    test('its basis meets the same evidence rules as the run limit', () => {
        const c = /** @type {any} */ (ceiling(linkOf(89)));
        assert.match(c.basis, /chiltern|company|policy|agreement/i, 'whose limit');
        assert.match(c.basis, /\b20\d{2}\b/, 'something dated');
        assert.match(c.basis, /outstanding|not confirmed|no company policy document yet/i, 'the citation is disclosed as outstanding');
        assert.doesNotMatch(c.basis, /\bowner\b|\bTBC\b/i);
        assert.match(c.title, /219/);
    });

    test('not assessed until every line is drawn, and not at another length', () => {
        const part = linkOf(89); part['2'] = Object.fromEntries(DAYS.map(d => [d, 'RD']));
        assert.equal(ceiling(part), undefined, 'a half-built design could only rise');
        assert.equal(assessHardLimits(design(wk(W, W, W, W, W, R, R)), 1).checks.some(c => c.id === 'contracted-days'), false);
    });

    // Whole-app review, Oct 2026: the part-built early return covered only a design with no run
    // breach, so one that broke the run limit fell through to a green "within the 219".
    test('a part-built design that BREAKS the run limit still gets no ceiling verdict', () => {
        /** @type {Record<string, any>} */ const p = {};
        for (let pos = 1; pos <= ROTATING_LINES; pos++) p[String(pos)] = Object.fromEntries(DAYS.map(d => [d, 'RD']));
        p['1'] = Object.fromEntries(DAYS.map(d => [d, '07:00-15:00']));
        p['2'] = Object.fromEntries(DAYS.map(d => [d, '07:00-15:00']));
        const r = assessHardLimits(p);
        assert.equal(r.checks.find(c => c.id === 'consecutive-days')?.status, 'breach', 'the breach stands');
        assert.equal(ceiling(p), undefined, 'and nothing is said about lines nobody has drawn');
        assert.equal(r.assessable, false);
    });
});
