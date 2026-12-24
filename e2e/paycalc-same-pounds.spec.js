// @ts-check
/**
 * paycalc-same-pounds.spec.js — THE SAME-£ GUARD (Pay Calculator evolution plan, Release 0a).
 *
 * WHAT IT IS FOR. The releases after this one change words, order and disclosure on the Pay Calculator, and
 * nothing else. A release like that can still move money by accident — a row dropped, a figure read from the
 * wrong year, a box read where storage was meant — and the result looks just as plausible as before. So this
 * spec puts the page into every state of the three features that confuse members most (the Holiday Pay
 * Premium, back pay and the Year to Date figures), records every £ the page shows, and fails on any change.
 *
 * WHAT IT RECORDS: £ ONLY, as the page shows them ("£3,946.56", "−£412.20"), keyed by each figure's `data-row`
 * — a ROLE (`sum-net`, `bd-rdw`, `hpp-est-2025/26`, `bp-row-2026-04-10`, `yso-taxable`), never its words, so a
 * reworded or moved row keeps its key (paycalc-breakdown.js's header). Every rendered `[data-row]` is recorded
 * except the ledger's note rows (`bd-note-*`), which carry words and no £,
 * inside a collapsed card or not; one under a `display: none` ancestor is not, because the page does not show
 * it. Beside them, each tax year's STORED premium estimate (`stored:hpp-est-<year>`), the figure the January
 * payslip will add. Each case asserts the SET of keys first (a dropped or added row) and then every value.
 *
 * WHAT HOLDS IT STILL, so only the code under test can move a figure:
 *   · THE PREMISES, ASSERTED BY NAME FIRST. The members are invented (test-fixtures/invented-members.mjs), served
 *     into the real roster file. Each case first reads its member by name and checks the grade, the contracted
 *     hours and the line — a fingerprint of every base shift from March 2025 to April 2027 — against the record,
 *     so a roster or grade change fails here as a PREMISE, never as a £ difference that looks like a pay bug.
 *   · A FROZEN CLOCK per case (which payslips are paid, in hand, or still to come all follow today).
 *   · EMPTY `__E2E.docs`: no recorded shift changes reach the calendar's suggestions.
 *   · EVERY HOURS BOX TYPED on every payslip a case visits, zeros included, and no box left in the calendar's
 *     gold, so the background calendar fill cannot feed the £.
 *   · NAVIGATION BY `?payday=`, never by the payslip picker's words.
 *
 * THE RULE: A WORDING RELEASE NEVER EDITS e2e/fixtures/paycalc-same-pounds.json. The record is re-made only in a
 * SEPARATE, REVIEWED COMMIT for a real rate, threshold or pay award (or a deliberate, owner-decided figure
 * change, named in that commit), by running
 *
 *     SAME_POUNDS_RECORD=1 npx playwright test e2e/paycalc-same-pounds.spec.js --project=chromium
 *
 * and reviewing the diff line by line. A red run in a release that "only changes words" is the guard working:
 * find the moved £, do not re-record. Recording runs the cases one after another in one worker, as each writes
 * its own entry into the one file.
 *
 * The states are the plan's Appendix B, "0a, the cases added for the three features". The ones today's code
 * cannot put on screen are listed at the foot of this file, with why.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { test, expect, withInventedMember } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';
import { PT_QUIET, payPageReady } from './paycalc-helpers.js';
import { HM_PAIRS } from '../paycalc-format.js';
import { memberSlug } from '../paycalc-migrations.js';

const FIXTURE = new URL('./fixtures/paycalc-same-pounds.json', import.meta.url);
const RECORD = process.env.SAME_POUNDS_RECORD === '1';
if (RECORD) test.describe.configure({ mode: 'serial' });

/** The record on disk, or an empty one while recording a first time. */
function readRecord() {
    if (!existsSync(FIXTURE)) {
        if (RECORD) return { rule: '', premises: {}, cases: {} };
        throw new Error('e2e/fixtures/paycalc-same-pounds.json is missing — it is the record this spec compares against');
    }
    return JSON.parse(readFileSync(FIXTURE, 'utf8'));
}

/** Sort an object's keys, so a re-record's diff shows only what moved. @param {any} o @returns {any} */
const sorted = o => (o && typeof o === 'object' && !Array.isArray(o)
    ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sorted(o[k])])) : o);

/** Write one case's entry and its member's premises into the record (RECORD mode only).
 *  @param {string} kind @param {any} premises @param {string} id @param {any} visits */
function writeRecord(kind, premises, id, visits) {
    const rec = readRecord();
    rec.rule = 'A wording release never edits this file. It is re-recorded only in a separate, reviewed commit for a real rate, threshold or award — e2e/paycalc-same-pounds.spec.js.';
    rec.premises[kind] = premises;
    rec.cases[id] = visits;
    writeFileSync(FIXTURE, `${JSON.stringify(sorted(rec), null, 2)}\n`);
}

// ── THE MEMBERS — INVENTED, ON REAL PATTERNS ───────────────────────────────────────────────────────
/** @type {Record<string, Record<string, unknown>>} */
const MEMBERS = {
    // A main-line CEA employed throughout: every case but two.
    cea: { name: 'P. Payexample', currentWeek: 1, rosterType: 'main', role: 'CEA' },
    // A CES employed all of 2025/26, whose 2025/26 old hourly rate is not on record (`needs-rate`).
    ces: { name: 'S. Cesexample', currentWeek: 1, rosterType: 'ces', role: 'CES' },
    // A September 2026 joiner.
    joiner: { name: 'J. Joinexample', currentWeek: 1, rosterType: 'main', role: 'CEA', startDate: new Date(2026, 8, 7) },
};

// ── THE HOURS — ONE PURE FUNCTION OF THE PAYSLIP ───────────────────────────────────────────────────
// Every payslip a case seeds or types has these hours unless the case says otherwise. NO BOXING DAY HOURS
// anywhere but the Boxing Day case: the 3× mutation (the plan's Appendix B) must turn that case alone red.
// Internal payslip numbers: 2025/26 is p37 (11 Apr 2025) to p49 (13 Mar 2026); 2026/27 is p50 (10 Apr 2026) to
// p62 (12 Mar 2027). Each case's visits ASSERT the payday they land on, so a renumbering fails as a premise.
/** @param {number} n @returns {Record<string, number>} */
const hoursFor = n => ({
    satH: n % 3 === 0 ? 7 : 0, satM: 0,
    sunH: n % 4 === 0 ? 8 : 0, sunM: 0,
    bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0,
    otH: [2, 0, 0, 3, 1][n % 5], otM: [0, 0, 0, 30, 15][n % 5],
    rdwH: [0, 8, 7, 0, 12][n % 5], rdwM: [0, 0, 30, 0, 0][n % 5],
    boxH: 0, boxM: 0,
});
/** A saved payslip, in the page's own schema (paycalc-form-data.js → emptyPeriodData). @param {number} n @param {Record<string, number>} [h] */
const savedPayslip = (n, h = hoursFor(n)) => ({ ...h, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false,
    actualNet: null, actualGross: null, actualTax: null, actualNi: null, actualPension: null });
/** Saved payslips `from`..`to` inclusive, keyed as the page keys them (`p<n>`). @param {number} from @param {number} to */
const payslips = (from, to) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, savedPayslip(from + i)]));
const Y2526 = payslips(37, 49);   // all 13 of 2025/26
const Y2627 = (/** @type {number} */ to) => payslips(50, to);

/** A saved back-pay card for an award year, in the page's own blob shape (paycalc-backpay.js → _saveBpState).
 *  @param {Record<string, string>} o */
const bpCard = o => ({ year: '2026/27', grade: 'cea', mode: 'compute', pct: '', oldR: '', newR: '', oldL: '', newL: '', manual: '',
    paidIn: '', inc: '', ...o });

// The Year to Date figures each case types. Each Tax Paid is what 1257L takes, worked the normal way, on its Taxable
// Pay by the payslip it came from — so it FITS (invariant 18) — unless the case is about one that does not.
// Literals, never worked out here: an input that moves with the tables would hide the change this guard exists
// to see.
/** @param {string} year @param {string} src @param {string} pay @param {string} tax */
const ytd = (year, src, pay, tax) => {
    const y = year.replace('/', '_');
    return { [`ytd_src_${y}`]: src, [`ytd_pay_${y}`]: pay, [`ytd_tax_${y}`]: tax };
};

/**
 * @typedef {{ name: string, payday: string, hours?: Record<string, number>,
 *   act?: (page: import('@playwright/test').Page) => Promise<void> }} Visit
 *   One snapshot. `payday` loads `?payday=` (omitted: stay on the page and only `act`); `hours` the visited
 *   payslip's boxes (default `hoursFor`); `act` what the member does before the snapshot.
 * @typedef {{ id: string, member: keyof typeof MEMBERS, clock: string, seed: Record<string, unknown>,
 *   visits: Visit[], check?: (snaps: Record<string, any>, page: import('@playwright/test').Page) => Promise<void> }} Case
 */

/** Tick the back-pay card's include tick as its change handler hears it. @param {import('@playwright/test').Page} page @param {boolean} on */
const setBpTick = (page, on) => page.evaluate(v => {
    const t = /** @type {HTMLInputElement} */ (document.getElementById('bpIncludeTick'));
    t.checked = v;
    t.dispatchEvent(new Event('change', { bubbles: true }));
}, on);

/** @type {Case[]} */
const CASES = [
    // ── THE PREMIUM ───────────────────────────────────────────────────────────────────────────────
    // The payslips source, 13 of 13: last year's block on the January payslip that carries it.
    { id: 'premium-payslips-13-of-13', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59) }, visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    // A stored partial figure (6 of 13 payslips entered, and a stale figure stored), then the fill from a 2026/27
    // payslip — today's fill is the viewed year's.
    { id: 'premium-stored-partial-then-fill', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...payslips(37, 42), ...payslips(50, 53) },
      visits: [
          // One of the six, opened as a member would have: its own card stores the 6-of-13 figure.
          { name: 'partial-stored', payday: '2025-08-29' },
          { name: 'open', payday: '2026-12-18' },
          { name: 'after-fill', payday: '', act: async page => {
              await page.locator('#fillYearBtn').click();
              await expect(page.locator('#ytdYearSoFar .yearso-receipt'), 'the fill finished').toBeVisible({ timeout: 15_000 });
          } },
      ] },
    // The rough route from 13 Mar 2026, with a pension opt-out inside 2025/26 (from p44, 24 Oct 2025; invariant 12).
    { id: 'premium-rough-route-13-mar-opted-out', member: 'cea', clock: '2026-03-20T09:00:00Z',
      seed: { ...Y2526, hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }),
              pension_timeline: JSON.stringify([{ from: 44, out: true }]),
              ...ytd('2025/26', '49', '43000', '6084.20') },
      visits: [{ name: 'mar-2026', payday: '2026-03-13' }] },
    // A typed £400 for 2025/26 beside the rough route for 2026/27. Opening a 2026/27 payslip again and changing
    // nothing leaves BOTH years' choice and stored figure byte-identical, and the typed choice is never rewritten.
    { id: 'premium-typed-2025-26-rough-2026-27', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_mode_2025_26: JSON.stringify({ mode: 'exact', exact: '400' }),
              hpp_est_2025_26: '400.00', hpp_mode_2026_27: JSON.stringify({ mode: 'ytd', exact: '' }),
              ...ytd('2026/27', '58', '31000', '4458.20') },
      visits: [{ name: 'dec-2026', payday: '2026-12-18' }, { name: 'dec-2026-again', payday: '2026-12-18' }],
      check: async (snaps) => {
          expect(snaps['dec-2026'].keys, 'opening a 2026/27 payslip again moves neither year’s premium keys').toEqual(snaps['dec-2026-again'].keys);
          expect([snaps['dec-2026'].keys.hpp_mode_2025_26, snaps['dec-2026'].keys.hpp_est_2025_26],
              'the typed figure and its choice are never rewritten').toEqual([JSON.stringify({ mode: 'exact', exact: '400' }), '400.00']);
      } },
    // A corrupt 2025/26 payslip beside a stored clean figure: the January £ (premium ticked) is the stored one.
    { id: 'premium-corrupt-payslip-beside-clean-figure', member: 'cea', clock: '2027-01-20T09:00:00Z',
      seed: { ...Y2526, p45: '{not json', hpp_est_2025_26: '1234.56', hpp_inc_2025_26: '1', ...Y2627(59) },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    // Confirmed on the 15 Jan payslip, ticked and unticked.
    { id: 'premium-confirmed-15-jan-ticked', member: 'cea', clock: '2027-01-20T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_actual_2025_26: '1500.00', hpp_inc_2025_26: '1' },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    { id: 'premium-confirmed-15-jan-unticked', member: 'cea', clock: '2027-01-20T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_actual_2025_26: '1500.00' },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    // The 9–15 January fortnight: cut off, so possibly in hand, and not yet paid; the estimate ticked.
    { id: 'premium-9-to-15-jan-fortnight', member: 'cea', clock: '2027-01-12T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_inc_2025_26: '1' },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    // CALL 11'S LEDGER (the plan's §11 and Appendix B, 0a): a 2025/26 figure STORED by an older visit that differs
    // from what that year's own payslips and choice give today — once from the hours, once from the rough route —
    // seen on the January payslip that adds it, the estimate ticked. Recorded first on the code before Release 1, so
    // the re-record that Release 1 makes shows each January £ before and after, side by side.
    { id: 'premium-call-11-stale-hours-figure', member: 'cea', clock: '2027-01-12T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_est_2025_26: '300.00', hpp_inc_2025_26: '1' },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    { id: 'premium-call-11-stale-rough-figure', member: 'cea', clock: '2027-01-12T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_mode_2025_26: JSON.stringify({ mode: 'ytd', exact: '' }), hpp_est_2025_26: '250.00',
              hpp_inc_2025_26: '1', ...ytd('2025/26', '49', '43000', '6084.20') },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    // Confirmed, seen from the 12 Feb payslip after it.
    { id: 'premium-confirmed-seen-12-feb', member: 'cea', clock: '2027-02-15T09:00:00Z',
      seed: { ...Y2526, ...Y2627(60), hpp_actual_2025_26: '1500.00', hpp_inc_2025_26: '1' },
      visits: [{ name: 'feb-2027', payday: '2027-02-12' }] },
    // A September 2026 joiner: no 2025/26 at all, and a part-year 2026/27.
    { id: 'premium-september-2026-joiner', member: 'joiner', clock: '2026-12-19T09:00:00Z',
      seed: payslips(56, 59), visits: [{ name: 'dec-2026', payday: '2026-12-18' }] },
    // The Boxing Day payslip — the one case with Boxing Day hours (the mutation's target).
    { id: 'premium-boxing-day-payslip', member: 'cea', clock: '2027-01-20T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59) },
      visits: [{ name: 'jan-2027', payday: '2027-01-15', hours: { ...hoursFor(60), boxH: 7, boxM: 30 } }] },

    // ── BACK PAY ─────────────────────────────────────────────────────────────────────────────────
    // Computed, with the April row, on the award payslip (28 Aug 2026): unticked, then ticked. Ticking moves the
    // take-home and leaves the premium estimate where the hours put it (invariant 5, back pay ticked the same year).
    { id: 'back-pay-computed-on-award-payslip', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59) },
      visits: [
          { name: 'unticked', payday: '2026-08-28' },
          { name: 'ticked', payday: '', act: page => setBpTick(page, true) },
      ],
      check: async (snaps) => {
          // The STORED estimate: 2026/27's premium is the card's second block here, whose figure carries no `data-row`
          // (read by its key this compared nothing with nothing until 24 Dec 2026; paycalc-cards.spec.js reads the £ drawn).
          const est = 'stored:hpp-est-2026/27';
          expect(snaps.unticked.pounds[est], 'premise: the year has an estimate to leave alone').toMatch(/^\d+\.\d{2}$/);
          expect(snaps.ticked.pounds[est], 'the lump is not fed into the premium (invariant 5)').toBe(snaps.unticked.pounds[est]);
      } },
    // A computed lump, ticked, then the figure typed from the payslip (the manual mode).
    { id: 'back-pay-computed-then-typed', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), bp_state_2026_27: JSON.stringify(bpCard({ paidIn: '55', inc: '1' })) },
      visits: [
          { name: 'computed-ticked', payday: '2026-08-28' },
          { name: 'typed', payday: '', act: async page => {
              if (!await page.locator('#backPayBody').evaluate(el => el.classList.contains('open'))) {
                  await page.locator('#backPayCardToggle .collapse-chevron').click();
              }
              await page.locator('#bpModeManual').check();
              await page.locator('#bpManualAmt').fill('612.34');
          } },
      ] },
    // A CES member whose 2025/26 old rate is not on record: no lump (`needs-rate`).
    { id: 'back-pay-ces-needs-rate', member: 'ces', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, bp_state_2025_26: JSON.stringify(bpCard({ year: '2025/26', grade: 'ces' })) },
      visits: [{ name: 'nov-2025', payday: '2025-11-21' }] },
    // Nothing yet paid between April and the award payslip (`empty-window`): today is before the year's first.
    { id: 'back-pay-empty-window', member: 'cea', clock: '2026-03-01T09:00:00Z',
      seed: { ...Y2526 }, visits: [{ name: 'aug-2026', payday: '2026-08-28' }] },

    // ── YEAR TO DATE ─────────────────────────────────────────────────────────────────────────────
    // Figures from 23 Oct (p57, the year's 8th payslip) that fit 1257L, used on 20 Nov.
    { id: 'ytd-fit-ordinary-payslip', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), ...ytd('2026/27', '57', '21000', '2651.80') },
      visits: [{ name: 'nov-2026', payday: '2026-11-20' }] },
    // The source payslip itself: figures from it never sharpen it.
    { id: 'ytd-source-payslip', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), ...ytd('2026/27', '57', '21000', '2651.80') },
      visits: [{ name: 'oct-2026', payday: '2026-10-23' }] },
    // Fit on 15 Jan with the premium ticked (figures from 18 Dec, the 10th payslip).
    { id: 'ytd-fit-15-jan-premium-ticked', member: 'cea', clock: '2027-01-20T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), hpp_inc_2025_26: '1', ...ytd('2026/27', '59', '26000', '3264.60') },
      visits: [{ name: 'jan-2027', payday: '2027-01-15' }] },
    // Fit on 28 Aug with the back-pay lump ticked (figures from 31 Jul, the 5th payslip).
    { id: 'ytd-fit-28-aug-lump-ticked', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), bp_state_2026_27: JSON.stringify(bpCard({ paidIn: '55', inc: '1' })),
              ...ytd('2026/27', '54', '13500', '1732.20') },
      visits: [{ name: 'aug-2026', payday: '2026-08-28' }] },
    // A misfit: Tax Paid far under what the code takes, so the payslip is taxed on its own (invariant 18).
    { id: 'ytd-misfit', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), ...ytd('2026/27', '57', '21000', '2000.00') },
      visits: [{ name: 'nov-2026', payday: '2026-11-20' }] },
    // A refund: fitting figures, then a payslip whose pay is cut by an absence deduction.
    { id: 'ytd-refund', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), p58: { ...savedPayslip(58), otherAdj: -2500 }, ...ytd('2026/27', '57', '21000', '2651.80') },
      visits: [{ name: 'nov-2026', payday: '2026-11-20' }] },
    // Pay-limited: a Taxable Pay no first payslip could carry, on the year's first payslip (nothing before it to
    // fit against), so only the pay bounds the tax.
    { id: 'ytd-pay-limited', member: 'cea', clock: '2026-04-05T09:00:00Z',
      seed: { ...Y2526, ...ytd('2026/27', '49', '25142.72', '348.00') },
      visits: [{ name: 'apr-2026', payday: '2026-04-10' }] },
    // A K code: checked only for being OVER the code, so a short Tax Paid is used, up to the 50% limit.
    { id: 'ytd-k-code', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), code: 'K500', ...ytd('2026/27', '57', '21000', '100.00') },
      visits: [{ name: 'nov-2026', payday: '2026-11-20' }] },
    // A 2025/26 pair from 13 Feb 2026 (the 12th payslip), used on 13 Mar.
    { id: 'ytd-2025-26-pair-from-13-feb', member: 'cea', clock: '2026-12-19T09:00:00Z',
      seed: { ...Y2526, ...Y2627(59), ...ytd('2025/26', '48', '32000', '4077.60') },
      visits: [{ name: 'mar-2026', payday: '2026-03-13' }] },
];

// ── IN THE PAGE ───────────────────────────────────────────────────────────────────────────────────
/** The member's premises, read by NAME from the roster the page loaded. @param {import('@playwright/test').Page} page @param {string} name */
const readPremises = (page, name) => page.evaluate(async (who) => {
    // @ts-expect-error -- runs IN THE PAGE, where './' is the site root
    const rd = await import('./roster-data.js');
    // @ts-expect-error -- as above
    const calc = await import('./paycalc-calc.js');
    const m = rd.teamMembers.find((/** @type {any} */ x) => x.name === who);
    if (!m) return null;
    const grade = rd.gradeForRole(m.role);
    // The line: every base shift from 1 Mar 2025 to 30 Apr 2027, folded into one FNV-1a fingerprint.
    let h = 0x811c9dc5, days = 0;
    for (let d = new Date(2025, 2, 1); d <= new Date(2027, 3, 30); d.setDate(d.getDate() + 1), days++) {
        const s = `${String(rd.getBaseShift(m, new Date(d)))};`;
        for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    }
    return { role: m.role, rosterType: m.rosterType, currentWeek: m.currentWeek,
        startDate: m.startDate instanceof Date ? m.startDate.toDateString() : null,
        grade, contractedHours: grade ? calc.GRADES[grade]?.contr ?? null : null,
        line: `${days} days · ${h.toString(16)}` };
}, name);

/** Every rendered `[data-row]` figure, as the page shows its £, plus each year's stored premium estimate.
 *  @param {import('@playwright/test').Page} page @param {string} pc */
const collect = (page, pc) => page.evaluate((prefix) => {
    /** @type {Record<string, string>} */
    const pounds = {};
    const POUNDS = /[−+-]?£(?:[\d,]+\.\d{2}|–)/g;
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('[data-row]'))) {
        let shown = true;
        for (let e = /** @type {HTMLElement|null} */ (el); e; e = e.parentElement) {
            if (getComputedStyle(e).display === 'none') { shown = false; break; }
        }
        if (!shown) continue;
        const key = /** @type {string} */ (el.dataset.row);
        // A note row (`bd-note-*`) is words with no £ — a wording release may add, drop or reword one without
        // touching a figure, and this guard must never need re-recording for words.
        if (key.startsWith('bd-note-')) continue;
        if (key in pounds) throw new Error(`two figures share data-row="${key}"`);
        // A row's figure is its value cell; a figure on its own is all of its text.
        const cell = el.querySelector(':scope > .val, :scope > .b-val, :scope > .bp-val') || el;
        pounds[key] = (cell.textContent || '').match(POUNDS)?.join(' ') ?? '';
    }
    /** @type {Record<string, string|null>} */
    const keys = {};
    for (const y of ['2025_26', '2026_27']) {
        for (const k of ['hpp_est', 'hpp_mode', 'hpp_actual', 'hpp_inc']) keys[`${k}_${y}`] = localStorage.getItem(`${prefix}${k}_${y}`);
        pounds[`stored:hpp-est-${y.replace('_', '/')}`] = keys[`hpp_est_${y}`] ?? '(none)';
    }
    return { pounds, keys };
}, pc);

/** The record once three reads 100ms apart agree: nothing on the page is still moving.
 *  @param {import('@playwright/test').Page} page @param {string} pc */
async function settled(page, pc) {
    let last = '', same = 0;
    for (let i = 0; i < 60; i++) {
        const snap = await collect(page, pc);
        const text = JSON.stringify(snap);
        same = text === last ? same + 1 : 0;
        if (same === 2) return snap;
        last = text;
        await page.waitForTimeout(100);
    }
    throw new Error('the figures never settled');
}

/** Type every hours box on the payslip on screen, zeros included, and leave none in the calendar's gold.
 *  @param {import('@playwright/test').Page} page @param {Record<string, number>} hours */
async function typeEveryBox(page, hours) {
    for (const { hId, mId } of HM_PAIRS) {
        for (const id of [hId, mId]) {
            const box = page.locator(`#${id}`);
            if (await box.isVisible()) await box.fill(String(hours[id] ?? 0));
            else expect(Number(await box.inputValue() || 0), `#${id} is hidden, and holds nothing`).toBe(0);
        }
    }
    await expect(page.locator('input.roster-suggested'), 'no box is left in the calendar’s gold').toHaveCount(0);
}

const RECORDED = RECORD ? null : readRecord();

for (const c of CASES) {
    test(`paycalc same £: ${c.id}`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        const fields = MEMBERS[c.member];
        const name = await withInventedMember(page, fields);
        const pc = `myb_pc_${memberSlug(name)}_`;
        await page.clock.setFixedTime(new Date(c.clock));
        await page.setViewportSize({ width: 1366, height: 900 });
        await seedSession(page, name);
        await page.addInitScript(PT_QUIET);
        // Empty recorded changes, on every load: nothing reaches the calendar's suggestions.
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), docs: [] };
        });
        // The case's storage, ONCE — later loads must see what the page itself wrote.
        const seed = Object.fromEntries(Object.entries({ setup: '1', setup_2025_26: '1', setup_2026_27: '1', code: '1257L', ...c.seed })
            .map(([k, v]) => [`${pc}${k}`, typeof v === 'string' ? v : JSON.stringify(v)]));
        await page.addInitScript((s) => {
            if (sessionStorage.getItem('__same_pounds_seeded')) return;
            sessionStorage.setItem('__same_pounds_seeded', '1');
            for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
        }, seed);

        /** @type {Record<string, any>} */
        const snaps = {};
        let premises = null;
        for (const v of c.visits) {
            if (v.payday) {
                await page.goto(`/paycalc.html?payday=${v.payday}`);
                await payPageReady(page);
                if (!premises) {
                    premises = await readPremises(page, name);
                    expect(premises, `premise: ${name} is on the roster the page loaded`).not.toBeNull();
                    if (!RECORD) expect(premises, `premise: ${name}'s grade, contracted hours and line are the recorded ones — `
                        + 'a roster change, not a pay change; re-record only in a reviewed commit').toEqual(RECORDED?.premises[c.member]);
                }
                const onScreen = await page.evaluate(async () => {
                    // @ts-expect-error -- runs IN THE PAGE
                    const per = await import('./paycalc-periods.js');
                    const p = per.getPeriods().find((/** @type {any} */ x) => x.num === per.currentPeriodNum());
                    const d = p.payday;
                    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} p${p.num}`;
                });
                expect(onScreen.split(' ')[0], `premise: ?payday=${v.payday} opened that payslip`).toBe(v.payday);
                const n = Number(onScreen.split(' p')[1]);
                await typeEveryBox(page, v.hours ?? hoursFor(n));
            }
            if (v.act) await v.act(page);
            snaps[v.name] = await settled(page, pc);
        }
        if (c.check) await c.check(snaps, page);

        const pounds = Object.fromEntries(Object.entries(snaps).map(([k, s]) => [k, s.pounds]));
        if (RECORD) {
            writeRecord(c.member, premises, c.id, pounds);
        } else {
            const want = RECORDED?.cases[c.id];
            expect(want, `${c.id} has a record — recorded with SAME_POUNDS_RECORD=1 in a reviewed commit`).toBeTruthy();
            for (const [visit, got] of Object.entries(pounds)) {
                expect(Object.keys(got).sort(), `${c.id} / ${visit}: the SET of figures on the page (a row dropped or added)`)
                    .toEqual(Object.keys(want[visit] ?? {}).sort());
                expect(got, `${c.id} / ${visit}: every £ as recorded`).toEqual(want[visit]);
            }
            expect(Object.keys(pounds).sort(), `${c.id}: the visits recorded`).toEqual(Object.keys(want).sort());
        }
        expect(errors, `fatal errors: ${errors.join(', ')}`).toHaveLength(0);
    });
}

// ── THE TWO STATES 0a COULD NOT PUT ON SCREEN — Release 1 made both expressible ─────────────────────
// · "Act on 2025/26 from a 2026/27 payslip": e2e/paycalc-premium.spec.js ("premium (C2)") fills 2025/26 from the
//   premium card on a 2026/27 payslip and on a 2025/26 one, and holds the two years' keys equal.
// · "Call 11's ledger": the two `premium-call-11-*` cases above, recorded on the code before Release 1 and
//   re-recorded after it, in their own commits — the January £ before and after is in that re-record's message.
