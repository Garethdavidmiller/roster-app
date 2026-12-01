// @ts-check
/**
 * link-designer-limits.js — HARD limits: the ones a design either meets or does not (owner).
 *
 * SEPARATE FROM link-designer-fatigue.js, whose rule is that it never passes or fails a design (the ORR's p3
 * factors are not prescriptive limits: amber, never red). A design over a HARD limit cannot be run; the same
 * amber would understate it as much as red would overstate the ORR rows.
 *
 * WHOSE LIMIT IT IS: **CHILTERN's roster limit** (owner, Aug 2026: carried in company policy). Its ORIGIN is
 * the post-**Hidden report** working-hours standard (Clapham Junction, 12 December 1988). **That industry
 * standard was WITHDRAWN in 2007, and this row must not imply otherwise**: the ORR now expects risk-based
 * fatigue management and company standards, and RAIB's London Bridge report calls the "Hidden limits"
 * historic, kept only by operators who choose to. Chiltern is such an operator — so **a company limit with a
 * named historic origin**, never "the current industry limit" (an assessing manager checking that citation
 * would discount the whole sheet).
 *
 * ⚠️ **IT IS NOT LEGISLATION, AND THE WORDING MUST NOT DRIFT THERE.** Four attributions, each corrected,
 * which is why the claim is test-pinned as hard as the number:
 *   v19.80  "the UK railway legal maximum"     — unsubstantiable; printed "cannot be run" in red
 *   v19.85  "Chiltern company limit"           — true and safe, but understated the provenance
 *   v19.90  "Hidden report", industry limit    — right source, wrong tense: presented as current
 *   v19.96  Chiltern policy, Hidden origin     — whose limit it is, and where the number came from
 * The ORR's FF11 (more than 13 shifts WITHOUT A 48h BREAK) is a different measurement, done by
 * `link-designer-fatigue.js`. Same number, different question.
 *
 * "13 CONSECUTIVE DAYS" vs THE HISTORIC "13 SHIFTS IN 14 DAYS": equivalent both ways for a one-duty-per-day
 * roster, which Marylebone CEAs work. An ASSUMPTION, not an identity — two duties in a day would make the run
 * check silently pass what the rolling rule refuses.
 *
 * ⚠️ **THE EXACT POLICY CITATION IS STILL OUTSTANDING** (title, clause, staff group, dates). `basis` names
 * the policy so a manager can ask for it (KNOWN_LIMITATIONS.md → Link Designer). Until it is in hand THE
 * SHEET SAYS SO: ROADMAP.md's evidence gate needs class A or B for "must be met", and this is class C (the
 * owner's account). So the limit is shown as **configured here** from Chiltern practice, source
 * **outstanding** — the number, the separation and the red are not softened.
 *
 * ⚠️ **`POLICY_SOURCE_CONFIRMED` IS THE SWITCH, AND THE WORDING IS DERIVED FROM IT — never edited to match.**
 * Every earlier correction left a copy behind; the claim's strength now has one home. When the citation
 * arrives, flip the flag and fill `basis`; a test fails if wording and flag disagree.
 *
 * THE SEPARATION IS STRUCTURAL: own module, own function, own total, own section. Inside `assessFatigue`'s
 * `results` it would be tallied as "present", edged amber and collapsed when passing — none of which would
 * look wrong.
 *
 * ── THREE RULES THAT MUST SURVIVE ANY EDIT ──
 * 1. **The answer is a WORST CASE**: spare-week duties are placed by the clerk week by week, so if any
 *    placement reaches 14 the LINK PERMITS a breach.
 * 2. **It fails to `unknown`, never to `ok`**: "no breach found" over an empty design is the most dangerous
 *    sentence this file could produce.
 * 3. **A passing hard-limit check still renders**: "checked and met" must be visible on the sheet the
 *    assessing manager receives, not behind a disclosure.
 */

import { ROTATING_LINES, worstCaseWorkedRun, DAYS, SPARE_WORKED_DAYS, isCoverWeek } from './link-designer-design.js';
import { toSequence } from './link-designer-fatigue.js';

/**
 * The maximum number of consecutive days a person may work: **Chiltern's roster limit**, carried in
 * company policy (owner, Aug 2026), historically derived from the post-Clapham Hidden standard —
 * see the attribution history in the module header before changing this or the wording round it.
 * Named rather than inlined because it is quoted on screen, in the printed sheet and in the tests,
 * and those three must never be able to disagree.
 */
export const MAX_CONSECUTIVE_WORKED_DAYS = 13;

/**
 * Has the Chiltern policy that carries {@link MAX_CONSECUTIVE_WORKED_DAYS} actually been produced —
 * title, clause, staff group, effective date — rather than described from memory?
 *
 * **`false` today.** See the module header: the evidence is class C (owner's account of practice),
 * and ROADMAP.md's gate requires A or B before anything renders to a manager as *must be met*.
 *
 * Flipping this to `true` is the ENTIRE change: the row's `basis`, its prose and the panel's section
 * heading are all derived from it, so the sheet cannot end up half-updated the way the four previous
 * attributions did. Put the document's name in {@link CONFIRMED_BASIS} in the same edit.
 */
export const POLICY_SOURCE_CONFIRMED = false;

/** What the row cites once the policy document is in hand. */
const CONFIRMED_BASIS = 'Chiltern roster policy — legacy Hidden 13-in-14 standard';

/** What it cites until then: the same origin, plus the fact that the citation is missing. */
const UNCONFIRMED_BASIS = 'Chiltern roster policy, citation outstanding — legacy Hidden 13-in-14 standard';

const BASIS = POLICY_SOURCE_CONFIRMED ? CONFIRMED_BASIS : UNCONFIRMED_BASIS;

/**
 * How strongly a surface may name this limit, derived from the switch above. Exported so
 * the Design checks card and compare mode read ONE string: compare mode typed "Hard limits" at v24.25,
 * a stronger claim than the evidence carries, which is the exact drift this switch exists to stop.
 */
export const LIMIT_CLAIM = POLICY_SOURCE_CONFIRMED
    ? 'Chiltern roster policy — must be met'
    : 'Configured Chiltern limits — policy source outstanding';

/**
 * THE CONTRACTED-DAYS CEILING — the link rules' fourth hard limit (`docs/links-26/
 * RULES.md`, set by the owner 1 Oct 2026): a design must give **219 contracted days a year or
 * fewer**, today's roster's own figure. The contract fixes the minutes; this fixes how many duties
 * they are split into, so a design cannot pay the week by adding short turns. Unlike the run limit
 * its source is the owner's written rules for this link (`docs/links-26/RULES.md`), not a company
 * policy document — so, like the run limit, its row reports the measurement and never the verdict.
 *
 *     days a year = (Mon–Sat duties + SPARE_WORKED_DAYS × cover weeks) ÷ lines × 365 ÷ 7
 *
 * Sunday is overtime and never counts; a cover week counts four days, as everywhere else here.
 */
export const CONTRACTED_DAYS_CEILING = 219;

/**
 * A row is titled by the RULE, never by the breach (Nov 2026): "More than 13 consecutive days worked"
 * sat over a green "met" and read as a finding against the design.
 */
const RUN_TITLE = `No more than ${MAX_CONSECUTIVE_WORKED_DAYS} consecutive days worked`;

/** Where the ceiling comes from — the link's own written rules, not yet a company policy document. */
const CEILING_BASIS = 'Written rules for the new link (1 October 2026) — no company policy document yet';

/**
 * Contracted days a year for a design: Monday-to-Saturday timed duties, plus any lone SPARE day on a
 * working week (a worked day whose time is not set), plus four days per cover week (`isCoverWeek` —
 * SPARE Monday to Saturday, whatever its Sunday), over the rotation, scaled to a year.
 * @param {Record<string, Record<string, any>>} patterns
 * @param {number} lines
 * @returns {number}
 */
export function contractedDaysPerYear(patterns, lines) {
    let duties = 0, cover = 0;
    for (let pos = 1; pos <= lines; pos++) {
        const row = patterns?.[String(pos)] || {};
        if (isCoverWeek(row)) { cover++; continue; }
        // A lone SPARE day on a working week is a worked day of unknown time, so it is a DAY here,
        // as it is in the run checks (Nov 2026: it counted as none, and a design over the ceiling
        // read as within it).
        for (const d of DAYS) {
            if (d === 'sun' || typeof row[d] !== 'string') continue;
            if (/^\d/.test(row[d]) || row[d] === 'SPARE') duties++;
        }
    }
    return contractedDaysFromCounts(duties, cover, lines);
}

/**
 * The ceiling's arithmetic on its own, for a table of TARGETS rather than a drawn design — the
 * generator's `?` panel quotes the default table's figure from this, so the formula has one home.
 * @param {number} monSatDuties - Monday-to-Saturday duties a week (lone spare days included)
 * @param {number} coverWeeks
 * @param {number} lines
 * @returns {number}
 */
export function contractedDaysFromCounts(monSatDuties, coverWeeks, lines) {
    return (monSatDuties + SPARE_WORKED_DAYS * coverWeeks) / lines * 365 / 7;
}

/**
 * @typedef {object} HardLimitCheck
 * @property {string} id
 * @property {string} title
 * @property {'ok'|'breach'|'unknown'} status
 * @property {number|null} value      - what the design actually reaches, or null when unmeasurable
 * @property {number} limit
 * @property {string} basis           - where the limit comes from, for the printed sheet
 * @property {string} detail
 */

/**
 * Assess a design against the hard limits.
 *
 * @param {Record<string, Record<string, any>>} patterns
 * @param {number} [lines=ROTATING_LINES]
 * @returns {{ checks: HardLimitCheck[], breaches: number, assessable: boolean }}
 */
export function assessHardLimits(patterns, lines = ROTATING_LINES) {
    const seq = toSequence(patterns, lines);

    // A design is assessable only once it has at least one worked day. `toSequence` fills a missing
    // line with RD, so an empty design produces a full-length sequence of rest days and a longest
    // run of 0 — which would read as a comfortable pass. That is rule 2 above, and it is the one
    // failure mode that would matter most.
    const anyWorked = seq.some(x => x.shift && x.shift !== 'RD' && x.shift !== 'OFF');
    const hasSpare = seq.some(x => x.shift === 'SPARE');

    /** @type {HardLimitCheck[]} */
    const checks = [];

    if (!anyWorked) {
        checks.push({
            id: 'consecutive-days',
            title: RUN_TITLE,
            status: 'unknown', value: null, limit: MAX_CONSECUTIVE_WORKED_DAYS,
            basis: BASIS,
            detail: 'Nothing to assess yet — this design has no worked days in it.',
        });
        return { checks, breaches: 0, assessable: false };
    }

    const run = worstCaseWorkedRun(seq);
    const breach = run > MAX_CONSECUTIVE_WORKED_DAYS;

    // PART-BUILT is rule 2's other half. A line with no worked day is not designed yet, and
    // designing it can only ADD worked days — so a breach already found stands, but "within the
    // limit" cannot be said about lines nobody has drawn. The run so far is still stated.
    const unfilled = new Set();
    for (const x of seq) unfilled.add(x.line);
    for (const x of seq) if (x.shift && x.shift !== 'RD' && x.shift !== 'OFF') unfilled.delete(x.line);
    if (!breach && unfilled.size > 0) {
        checks.push({
            id: 'consecutive-days',
            title: RUN_TITLE,
            status: 'unknown', value: null, limit: MAX_CONSECUTIVE_WORKED_DAYS,
            basis: BASIS,
            detail: `Longest run so far is ${run} days, against the ${MAX_CONSECUTIVE_WORKED_DAYS} `
                + `${POLICY_SOURCE_CONFIRMED ? 'of Chiltern’s limit' : 'configured here from Chiltern practice'} (origin: the legacy Hidden standard). `
                + `${unfilled.size} of ${lines} lines are not designed yet, so the limit cannot be confirmed until every line is.`,
        });
        return { checks, breaches: 0, assessable: false };
    }

    checks.push({
        id: 'consecutive-days',
        title: RUN_TITLE,
        status: breach ? 'breach' : 'ok',
        value: run,
        limit: MAX_CONSECUTIVE_WORKED_DAYS,
        basis: BASIS,
        // Both branches are derived from the same flag. A breach is still a breach and still prints
        // red — what changes with the evidence is whether the sheet may state the CONSEQUENCE
        // ("cannot be run") or only the measurement plus what has to be checked.
        detail: (POLICY_SOURCE_CONFIRMED
            ? (breach
                ? `This design reaches ${run} consecutive worked days against Chiltern's limit of ${MAX_CONSECUTIVE_WORKED_DAYS} (origin: the legacy Hidden standard). It cannot be run as drawn.`
                : `Longest possible run is ${run} days, within Chiltern's limit of ${MAX_CONSECUTIVE_WORKED_DAYS} (origin: the legacy Hidden standard).`)
            : (breach
                ? `This design reaches ${run} consecutive worked days, above the ${MAX_CONSECUTIVE_WORKED_DAYS} configured here from Chiltern practice (origin: the legacy Hidden standard). Until the policy source is confirmed, this is a measurement, not a ruling.`
                : `Longest possible run is ${run} days, within the ${MAX_CONSECUTIVE_WORKED_DAYS} configured here from Chiltern practice (origin: the legacy Hidden standard).`))
            // Stated whenever a spare week could move the answer — the figure is what the link
            // PERMITS, not what a given week produces, and a reader who takes it for the latter
            // will read a pass as a guarantee about something it never measured.
            + (hasSpare
                ? ` A cover week is ${SPARE_WORKED_DAYS} duties on Monday to Saturday, placed by the roster clerk, and its Sunday can be worked as overtime on top, so this is the worst case the link allows.`
                : ''),
    });

    // The ceiling is assessed only here, once every line is designed: an undrawn line has no duties
    // yet, so the figure could only RISE, and a "within the ceiling" on a half-built design would be
    // the same unearned pass rule 2 forbids for the run limit. And only at the link's OWN length —
    // it is a rule of the new link, and a shorter test rotation has no such rule to break.
    // `unfilled` is asked HERE as well (whole-app review, Oct 2026): the early return above covers
    // only a design with no run breach, so a part-built design that breaks the run limit fell
    // through and got a green "within the 219" on lines nobody had drawn.
    if (lines === ROTATING_LINES && unfilled.size === 0) {
        const days = Math.round(contractedDaysPerYear(patterns, lines) * 10) / 10;
        const over = days > CONTRACTED_DAYS_CEILING;
        checks.push({
            id: 'contracted-days',
            title: `No more than ${CONTRACTED_DAYS_CEILING} contracted days a year`,
            status: over ? 'breach' : 'ok',
            value: days,
            limit: CONTRACTED_DAYS_CEILING,
            basis: CEILING_BASIS,
            // Same evidence discipline as the run limit: the rule is the owner's for this link and
            // has no company policy document behind it yet, so the row states the measurement and
            // what to check, never "cannot be run".
            detail: over
                ? `This design gives ${days} contracted days a year, above the ${CONTRACTED_DAYS_CEILING} set for the new link, which is today's roster's own figure. Until the rule's source is confirmed, this is a measurement, not a ruling.`
                : `${days} contracted days a year, within the ${CONTRACTED_DAYS_CEILING} set for the new link, which is today's roster's own figure. Monday to Saturday count; a cover week counts ${SPARE_WORKED_DAYS} days; Sunday is overtime.`,
        });
    }

    return { checks, breaches: checks.filter(c => c.status === 'breach').length, assessable: unfilled.size === 0 };
}
