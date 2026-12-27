// @ts-check
/**
 * paycalc-helpers.js — what more than one of the Pay Calculator specs (e2e/paycalc-*.spec.js) needs:
 * the roster rows they sign in as and the page openers. Not a spec, and it holds no test.
 *
 * Moved here when paycalc.spec.js was split by feature (25 Nov 2026), each declaration unchanged but
 * for its `export`. A helper only one spec uses stays in that spec, beside the tests it serves.
 */
import { expect, withInventedMember } from './fixtures.js';
import { seedSession } from './helpers.js';
import { teamMembers } from '../roster-data.js';
import { memberSlug } from '../paycalc-migrations.js';
import { computeTax, computeNI, getThresholds } from '../paycalc-calc.js';

/** The 5 May 2026 joiner: employed for none of 2025/26, and two 2026/27 payslips before the start. */
export const JOINER = /** @type {string} */ (teamMembers.find(m => m.role === 'CEA' && m.startDate instanceof Date
    && m.startDate.getTime() === new Date(2026, 4, 5).getTime())?.name);
// The rows chosen by a shape the unit suites share (test/lib/roster-rows.mjs, whose header says why): the row
// promoted from CEA to CES on Sun 22 Nov 2026, a Dispatcher, a manager who has always been one, and a CES on one
// grade all along.
export { PROMOTED, DISPATCHER, MANAGER, STEADY_CES } from '../test/lib/roster-rows.mjs';
/** A CEA employed all of 2025/26 who is NOT the developer account (whose device offers the actuals sheet). */
export const LONG_SERVING = /** @type {string} */ (teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.managerOnly
    && !m.startDate && !m.roleHistory && m.name !== 'G. Miller')?.name);
export const LONG_SERVING_PC = `myb_pc_${memberSlug(LONG_SERVING)}_`;

// THE CLOCK IS PINNED for Fill-the-year and for the joiner pair further down (test audit, 7 Nov 2026
// — PAY-19). Each is about the 2026/27 tax year — the year whose payslips a bulk fill reaches, and the
// joiner's first — and on the real clock the page opens on whatever tax year today is in, so from
// April 2027 they would quietly be testing a different year: a fill that never goes near the seeded
// payslip, and a joiner employed the whole year through. 7 Nov 2026 is the day these were last read
// against the real clock, with identical results.
export const PAY_2026_27_DAY = new Date('2026-11-07T09:00:00Z');

/** The Pay page's legacy data-ownership prompt answered — so a spec without a seeder does not meet it. (It answered
 *  the Year to Date notice too, until that notice was retired on 20 Dec 2026.) */
export const PT_QUIET = () => {
    localStorage.setItem('myb_pc_ns_migrated', '1');
};

/** Parse a rendered "£3,122.27" into a number. */
export const poundsOf = (/** @type {string|null} */ s) => parseFloat(String(s ?? '').replace(/[^0-9.]/g, ''));
/** Two £ figures' distance in whole pennies — abs, as -0 is not 0 to `toBe`. @param {number} a @param {number} b */
export const penniesApart = (a, b) => Math.abs(Math.round((a - b) * 100));
/** A summary row's £, by its `data-row`. @param {import('@playwright/test').Page} page @param {string} key */
export const summaryPounds = async (page, key) => poundsOf(await page.locator(`#summary [data-row="${key}"] .val`).textContent());
/**
 * The pay engine's take-home for a Taxable Pay, under the tax code on screen: what the summary subtracts on a payslip
 * with no loan and no Year to Date figures. A lump ticked into the take-home is added BEFORE tax and NI, so the £ with
 * it and without it are each this function's answer for their own Taxable Pay — the penny check a "rose by a taxed
 * share" range could not make (a lump added after tax, or taxed on the wrong base, passed one).
 * @param {import('@playwright/test').Page} page @param {string} year the payslip's tax year, e.g. '2026/27'
 */
export async function engineTakeHome(page, year) {
    const th = getThresholds(year);
    const code = await page.locator('#taxCode').inputValue();
    return (/** @type {number} */ taxable) => taxable - computeTax(taxable, code, th).tax - computeNI(taxable, th.ni);
}

export const AUDIT_DAY = new Date('2026-07-15T09:00:00Z');

/** Calculated, and the calendar read answered, so the roster card and its rows are drawn. Not
 *  `waitForPageSettled`: the pinned clock suppresses `performance.mark`, which it waits on.
 *  @param {import('@playwright/test').Page} page */
export async function payPageReady(page) {
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await calendarAnswered(page);
}

/** The calendar has answered and its refresh re-priced the page. A test that plants ONE failed read waits for it, or that
 *  refresh meets the failure first (two tests, 27 Dec 2026). @param {import('@playwright/test').Page} page */
export async function calendarAnswered(page) {
    await expect.poll(() => page.evaluate(async () =>
        // @ts-expect-error -- this runs IN THE PAGE, where './' is the site root; the checker resolves it from e2e/
        (await import('./paycalc-roster-suggestions.js')).getOverridesFetchState()),
        { message: 'the recorded-changes read never answered' }).not.toBe('checking');
}

/** A returning member: settings saved, so Your Settings starts SHUT, as it does for everyone after
 *  their first visit; the one-time notices out of the way.
 *  @param {import('@playwright/test').Page} page @param {{ width: number, height: number }} [size] */
export async function openReturning(page, size = { width: 1366, height: 768 }) {
    await page.clock.setFixedTime(AUDIT_DAY);
    await page.setViewportSize(size);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await page.goto('/paycalc.html');
    await payPageReady(page);
}

/** A saved payslip in the page's own schema: some premium hours, the rest typed as zeros.
 *  @param {Record<string, unknown>} [o] fields to change */
export const savedHours = (o = {}) => JSON.stringify({ satH: 8, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0,
    otH: 2, otM: 30, rdwH: 8, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false, actualNet: null, ...o });
/** Saved payslips `from`..`to` (2025/26 is p37–p49, 2026/27 p50–p62), each `savedHours(o)`.
 *  @param {number} from @param {number} to @param {Record<string, unknown>} [o] */
export const savedPayslips = (from, to, o) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, savedHours(o)]));

/** A saved payslip whose premium hours vary with its number `n`, in the page's own schema (the lump specs' year).
 *  @param {number} n @param {Record<string, unknown>} [o] fields to change */
export const variedHours = (n, o = {}) => JSON.stringify({ satH: n % 3 === 0 ? 7 : 0, satM: 0, sunH: n % 4 === 0 ? 8 : 0, sunM: 0, bhH: 0, bhM: 0,
    bhOtH: 0, bhOtM: 0, otH: 2, otM: 0, rdwH: n % 2 ? 8 : 0, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0,
    noSpecialHours: false, actualNet: null, actualGross: null, actualTax: null, actualNi: null, actualPension: null, ...o });
/** Saved payslips `from`..`to`, each `variedHours` of its own number. @param {number} from @param {number} to @param {Record<string, unknown>} [o] */
export const variedPayslips = (from, to, o) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, variedHours(from + i, o)]));

/**
 * An INVENTED member — a main-line CEA unless `fields` say otherwise — at a fixed clock, their storage seeded ONCE
 * (later loads keep what the page wrote), only the recorded shift changes in `docs` reaching the calendar's suggestions (none
 * unless given), and `payday`'s payslip open and priced. `setup` marks the settings confirmed (no welcome); without it the first-visit
 * welcome shows. `size` left out keeps the project's viewport; `priced: false` waits for no £, where none is coming.
 * Answers the member's key prefix.
 * @param {import('@playwright/test').Page} page
 * @param {{ name: string, clock: string, payday: string, size?: { width: number, height: number },
 *   setup?: boolean, seed?: Record<string, string>, fields?: Record<string, unknown>, docs?: Record<string, unknown>[], priced?: boolean }} o
 */
export async function openInvented(page, { name, clock, payday, size, setup = true, seed = {}, fields = {}, docs = [], priced = true }) {
    const member = await withInventedMember(page, { name, currentWeek: 1, rosterType: 'main', role: 'CEA', ...fields });
    const pc = `myb_pc_${memberSlug(member)}_`;
    await page.clock.setFixedTime(new Date(clock));
    if (size) await page.setViewportSize(size);
    await seedSession(page, member);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript((d) => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: d }; }, docs);
    const base = setup ? { setup: '1', setup_2025_26: '1', setup_2026_27: '1', code: '1257L' } : { code: '1257L' };
    const all = Object.fromEntries(Object.entries({ ...base, ...seed }).map(([k, v]) => [`${pc}${k}`, v]));
    await page.addInitScript((s) => {
        if (sessionStorage.getItem('__invented_seeded')) return;
        sessionStorage.setItem('__invented_seeded', '1');
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    }, all);
    await page.goto(`/paycalc.html?payday=${payday}`);
    if (priced) await payPageReady(page);
    return pc;
}

/** Year to Date figures in use on the 18 Dec 2026 payslip, off the one before and fitting 1257L: without any, the payslip check asks for the pay
 *  before tax first (paycalc-check.js rule 2). */
export const YTD_18_DEC = { ytd_pay_2026_27: '25200.00', ytd_tax_2026_27: '3298.00', ytd_src_2026_27: '58' };
/** …and on the 15 Jan 2027 payslip. */
export const YTD_15_JAN = { ytd_pay_2026_27: '28000.00', ytd_tax_2026_27: '3664.60', ytd_src_2026_27: '59' };

/** Open the check's folded card, if it is shut. @param {import('@playwright/test').Page} page */
export async function openCheck(page) {
    const chevron = page.locator('#payCheckChevron');
    if (await chevron.getAttribute('aria-expanded') !== 'true') await chevron.click();
    await expect(page.locator('#payCheckBody')).toBeVisible();
}

/**
 * Answer the payslip check as a member would, on the question in hand: `S` the same, `D` different, `=8.25` types in the
 * box, and any other word presses the act of that name ("theirs", "mine", "none", "next", "codeyes"…) or the missing line
 * ("+ot"), or the kind of work missing from both ("!rdw"). Letters may run together: "DDSS =7 mine". Asked which of the two payslips it is, an answer goes on with the one that has an Hours
 * column; say "plain" for the other: "D plain DSS".
 * @param {import('@playwright/test').Page} page @param {string} taps
 */
export async function walkCheck(page, taps) {
    await openCheck(page);
    const press = (/** @type {string} */ sel) => page.locator(`#payCheck ${sel}`).first().click();
    for (const word of taps.split(/\s+/).filter(Boolean)) {
        if (/^[SD]+$/.test(word)) for (const a of word) { if (await page.locator('#payCheck .pck-pair [data-do="plain"]').count()) await press('[data-do="hours"]'); await press(`.pck-line--now [data-say="${a === 'S' ? 'same' : 'diff'}"]`); }
        else if (word.startsWith('=')) await page.locator('#payCheckIn').fill(word.slice(1));
        else if (word.startsWith('+')) await press(`[data-extra="${word.slice(1)}"]`);
        else if (word.startsWith('!')) await press(`[data-missing="${word.slice(1)}"]`);
        else await press(`[data-do="${word}"]`);
    }
}
/** The figure a line of the check shows. @param {import('@playwright/test').Page} page @param {string} name its payslip name @param {number} [nth] which, where two lines share it (the second "Basic Pay" is Saturdays) */
export const checkFigure = async (page, name, nth = 0) => poundsOf(await page.locator('#payCheck .pck-row', { has: page.getByText(name, { exact: true }) }).nth(nth).locator('.pck-amt').textContent());

/**
 * THE MOMENT THE PAGE DECIDES ITS ONE-TIME NOTICE — observed, never hooked (test audit, 21 Dec 2026). "The notice did
 * NOT open" was a 1.5–2 s sleep, a guess at when the page would have opened it. The page asks once, from
 * `showPayNotice` (paycalc-lightboxes.js), whose first act is `lsAvailable()`'s probe write (`noticeIsDue`); the notice is
 * then opened, or refused, in the same task. So once an evaluate has seen that write made with `showPayNotice` on the
 * stack, the decision is behind it. The stack tells it from calculate()'s own `lsAvailable()`, as
 * paycalc-unread.spec.js tells its reads. Rename either and `noticeDecided` fails by name, never passes by luck.
 * Register before the page loads: it runs on every load.
 * @param {import('@playwright/test').Page} page
 */
export const watchNoticeDecision = (page) => page.addInitScript(() => {
    const w = /** @type {any} */ (window), set = Storage.prototype.setItem;
    w.__payNoticeAsked = false;
    Storage.prototype.setItem = function (k, v) {
        if (!w.__payNoticeAsked && /showPayNotice/.test(new Error().stack ?? '')) w.__payNoticeAsked = true;
        return set.call(this, k, v);
    };
});
/** Wait until the page has decided its notice (`watchNoticeDecision` registered first). @param {import('@playwright/test').Page} page */
export const noticeDecided = (page) => expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__payNoticeAsked === true),
    { message: 'the page never asked for its notice (showPayNotice → lsAvailable, paycalc-lightboxes.js)' }).toBe(true);
