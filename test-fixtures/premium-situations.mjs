// @ts-check
/**
 * premium-situations.mjs — EVERY SITUATION THE HOLIDAY PAY PREMIUM CARD CAN BE IN, with what it must say and ask (owner, 23 Dec 2026).
 *
 * The premium's faults were each a situation nobody had listed. This is the list: a member, a date, what is saved on their
 * device and the payslip on screen, then the figure and the words the card must show. Two suites run every row, so a rule
 * that is right and wired wrong fails too:
 *   · test/paycalc-hpp-view.test.mjs — the real estimate and the deciding module (paycalc-hpp-view.js), no browser;
 *   · e2e/paycalc-premium.spec.js — the real page.
 * A new question, source or sentence on the card adds its row here first. Figures are worked by hand below, never copied
 * from the page.
 *
 * THE FIGURES. A main-line CEA on 2025/26's settled rate, £20.74. Each `WORKED` payslip holds 8h Saturday, 8h Sunday and
 * 10h overtime: 8 × 20.74 × 0.25 + 8 × 20.74 × 1.5 + 10 × 20.74 × 1.25 = £549.61 of premium pay, and the premium is 4/52
 * of the year's, so thirteen of them make £549.61, one makes £42.28 and six £253.67. From Taxable Pay, £45,000 on the last
 * payslip gives £445.10; taking a £900 premium out of it first lowers that by 900 × 4/52 = £69.23, to £375.87. (£445.10 is
 * worked in e2e/paycalc-notices.spec.js.) £40,000 read off payslip 46 leaves the last three
 * payslips' share in what is taken off: 3 × (£2,903.60 basic + £276.16 London − £154.77 pension) = £9,074.97, so
 * 4/52 × (40,000 − (39,213.65 − 9,074.97)) = £758.56. A £20 adjustment comes out too: 4/52 × (£5,786.35 − £20) = £443.57.
 * So does a Peer Training day, two hours at £20.74: 4/52 × (£5,786.35 − £41.48) = £441.91.
 */

/** A payslip saved with premium hours. */
const WORKED = { satH: 8, sunH: 8, otH: 10 };
/** A saved payslip in the page's own schema. @param {Record<string, unknown>} [o] */
export const slip = (o = {}) => JSON.stringify({ satH: 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0,
    rdwH: 0, rdwM: 0, boxH: 0, boxM: 0, peer: 0, slSkip: false, otherAdj: 0, noSpecialHours: false, actualNet: null, ...o });
/** Payslips `from`..`to` saved alike (2025/26 is p37–p49). @param {number} from @param {number} to @param {Record<string, unknown>} [o] */
const slips = (from, to, o = WORKED) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`p${from + i}`, slip(o)]));
/** A source chosen on the card. @param {'hours'|'ytd'|'exact'} mode @param {string} [exact] */
const chose = (mode, exact = '') => ({ hpp_mode_2025_26: JSON.stringify({ mode, exact }) });
/** 2025/26's Taxable Pay, from payslip `src` (49 is its last). @param {string} pay @param {string} [src] */
const taxable = (pay, src = '49') => ({ ytd_pay_2025_26: pay, ytd_tax_2025_26: '', ytd_src_2025_26: src });

/** Christmas 2026: 2025/26 has ended, its premium comes on 15 January 2027. */
const CHRISTMAS = '2026-12-19T09:00:00Z';
/** The January payslip can be in hand from 9 January, its cut-off. */
const IN_HAND = '2027-01-12T09:00:00Z';
const PAID = '2027-01-20T09:00:00Z';
/** The payslip on screen at Christmas, and the January one. */
const DEC = '2026-12-18', JAN = '2027-01-15';

/**
 * @typedef {{
 *   name: string, clock: string, payday: string, seed: Record<string, string>, fields?: Record<string, unknown>,
 *   year?: string, figure: string, green: boolean, title?: string, says: RegExp, notSays?: RegExp,
 *   ask: import('../paycalc-hpp-view.js').PremiumAsk['kind'], askSays?: RegExp,
 *   before?: 'asked'|'held', confirm?: 'shut'|'open'|{ estimate: string, payslip: string, diff: string } }} PremiumSituation
 * `year` is the year the card leads with (2025/26 unless said); `before` the box for the premium already inside the
 * year's pay (absent: not shown); `confirm` part 4 (absent: shut).
 */
/** @type {PremiumSituation[]} */
export const SITUATIONS = [
    // ── Nothing chosen: the app picks the source that covers the year ──
    { name: 'a first-timer: the year has ended and nothing is entered', clock: CHRISTMAS, payday: DEC, seed: {},
      figure: 'Not estimated yet', green: false, says: /^No Taxable Pay for 2025\/26 yet — type it below\.$/, ask: 'taxable-here', askSays: /Taxable Pay — Year to Date, on your 13 March 2026 payslip/ },
    { name: 'the year’s Taxable Pay typed: the figure, and the one question that makes it closer', clock: CHRISTMAS, payday: DEC, seed: taxable('45000.00'),
      figure: '£445.10', green: true, says: /^Rough estimate from your Year to Date pay up to your 13 March 2026 payslip.*This is too high if your 16 January 2026 payslip had a Holiday Pay Premium: by about £8 for every £100 of it.*Type it in the box below and it’s taken out\.$/, ask: 'taxable-held', before: 'asked' },
    { name: 'the premium inside that pay typed: it comes out first', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('45000.00'), hpp_actual_2024_25: '900.00' },
      figure: '£375.87', green: true, says: /The £900\.00 premium on your 16 January 2026 payslip is taken out first\.$/, notSays: /is too high if/, ask: 'taxable-held', before: 'held' },
    { name: 'no premium on that payslip: a typed 0 is an answer', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('45000.00'), hpp_actual_2024_25: '0.00' },
      figure: '£445.10', green: true, says: /^Rough estimate/, notSays: /is too high if|taken out first/, ask: 'taxable-held', before: 'held' },
    { name: 'a Peer Training day on one of its payslips: not premium pay, so it comes out', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('45000.00'), p48: slip({ peer: 1 }) },
      figure: '£441.91', green: true, says: /^Rough estimate/, ask: 'taxable-held', before: 'asked' },
    { name: 'one payslip filled in later never takes over from the whole year’s pay', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('45000.00'), hpp_actual_2024_25: '900.00', p48: slip({ satH: 8 }) },
      figure: '£375.87', green: true, says: /^Rough estimate/, ask: 'taxable-held', before: 'held' },
    { name: 'every payslip entered: the accurate figure, and nothing left to ask', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('45000.00'), ...slips(37, 49) },
      figure: '£549.61', green: true, says: /^From your payslips · 13 of 13 entered · £7,144\.93 extra pay × 7\.69%$/, ask: 'nothing' },
    { name: 'some payslips entered and no Taxable Pay: the missing ones can be filled', clock: CHRISTMAS, payday: DEC, seed: slips(37, 42),
      figure: '£253.67', green: true, says: /^From your payslips · 6 of 13 entered .*Not entered yet:/, ask: 'fill', askSays: /^Fill the 7 missing from your calendar$/ },
    { name: 'payslips filled from the calendar, with no overtime in them: the figure will be low', clock: CHRISTMAS, payday: DEC, seed: slips(37, 49, { sunH: 8 }),
      figure: '£248.88', green: true, says: /Apart from Sundays, these payslips have no overtime or Rest Day Working in them\./, ask: 'nothing' },
    { name: 'the figures come from an earlier payslip: said, with the way to change it', clock: CHRISTMAS, payday: DEC, seed: taxable('40000.00', '46'),
      figure: '£758.56', green: true, says: /covers 2025\/26 only up to there/, ask: 'taxable-held', askSays: /From which payslip\?/ },
    { name: 'one payslip filled in beside figures from an earlier one: still the source that covers more', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('40000.00', '46'), p48: slip({ satH: 8 }) },
      figure: '£758.56', green: true, says: /^Rough estimate/, ask: 'taxable-held' },
    { name: 'twelve payslips filled in beside those figures: the payslips cover more', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('40000.00', '46'), ...slips(37, 48) },
      figure: '£507.33', green: true, says: /^From your payslips · 12 of 13 entered/, ask: 'fill' },
    { name: 'twelve payslips filled in and figures covering the same twelve: a tie goes to the payslips', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('41000.00', '48'), ...slips(37, 48) },
      figure: '£507.33', green: true, says: /^From your payslips · 12 of 13 entered/, ask: 'fill' },
    { name: 'twelve payslips filled in beside a Taxable Pay that can’t be used (one payslip’s, typed as the year’s): the payslips’ figure stands', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('3045.22'), ...slips(37, 48) },
      figure: '£507.33', green: true, says: /^From your payslips · 12 of 13 entered/, ask: 'fill' },
    { name: 'a small adjustment on last January’s payslip is not taken for its premium', clock: CHRISTMAS, payday: DEC, seed: { ...taxable('45000.00'), p47: slip({ otherAdj: 20 }) },
      figure: '£443.57', green: true, says: /is too high if.*Unless it’s the adjustment you added there, type it in the box below/, ask: 'taxable-held', before: 'asked' },
    { name: 'a pair with only the tax typed is the member’s: named, never typed over', clock: CHRISTMAS, payday: DEC, seed: { ytd_tax_2025_26: '5000.00', ytd_src_2025_26: '49' },
      figure: 'Not estimated yet', green: false, says: /^No Taxable Pay for 2025\/26 yet — see below for the payslip it comes from\.$/, ask: 'taxable-there', askSays: /Open your 13 March 2026 payslip/ },
    { name: 'Taxable Pay below basic pay: refused, with what to do instead', clock: CHRISTMAS, payday: DEC, seed: taxable('9000.00'),
      figure: 'Not estimated yet', green: false, says: /^Your Year to Date Taxable Pay looks lower than the expected basic pay.*Check it’s the figure in the Year to Date box/, ask: 'taxable-held', askSays: /£9,000\.00, from your 13 March 2026 payslip\. Correct it ›$/, before: 'asked' },
    { name: 'last year’s figures typed before the year began: refused, never priced', clock: CHRISTMAS, payday: DEC, seed: taxable('50000.00', 'early'),
      figure: 'Not estimated yet', green: false, says: /were entered before your first 2025\/26 payslip/, ask: 'taxable-held', askSays: /not yet tied to a payslip/ },
    // ── A source chosen ──
    { name: 'payslips chosen, none entered: all thirteen can be filled', clock: CHRISTMAS, payday: DEC, seed: chose('hours'),
      figure: 'Not estimated yet', green: false, says: /^None of your 13 payslips for 2025\/26 has hours entered yet\.$/, ask: 'fill', askSays: /^Fill 13 payslips from your calendar$/ },
    { name: 'own figure chosen and typed', clock: CHRISTMAS, payday: DEC, seed: { ...chose('exact', '1500'), ...slips(37, 49) },
      figure: '£1,500.00', green: true, title: '2025/26 premium · your figure', says: /^Entered by you$/, ask: 'figure' },
    { name: 'own figure chosen, nothing typed', clock: CHRISTMAS, payday: DEC, seed: chose('exact'),
      figure: 'Not estimated yet', green: false, says: /^Type your 2025\/26 figure below\.$/, ask: 'figure' },
    { name: 'the saved choice is damaged: the hours shown, the stored figure kept', clock: CHRISTMAS, payday: DEC, seed: { ...slips(37, 49), hpp_mode_2025_26: '{"mode":"exa', hpp_est_2025_26: '1500.00' },
      figure: '£549.61', green: true, says: /£1,500\.00 stays in use until you choose an option below/, ask: 'nothing' },
    { name: 'a payslip that cannot be read, beside a complete figure: said, never headlined', clock: CHRISTMAS, payday: DEC, seed: { ...slips(37, 49), p45: '{not json', hpp_est_2025_26: '1234.56' },
      figure: '£507.33', green: false, title: '2025/26 premium · from the payslips that could be read', says: /Couldn’t read 1 saved payslip \(21 Nov\).*adds £1,234\.56, the last complete estimate/, ask: 'nothing' },
    // ── The January payslip ──
    { name: 'the January payslip can be in hand: its premium is asked for', clock: IN_HAND, payday: JAN, seed: slips(37, 49),
      figure: '£549.61', green: true, says: /^From your payslips/, ask: 'nothing', confirm: 'open' },
    { name: 'confirmed from the payslip: that figure, and how far out the estimate was', clock: PAID, payday: JAN, seed: { ...slips(37, 49), hpp_actual_2025_26: '601.20' },
      figure: '£601.20', green: true, title: '2025/26 premium · confirmed', says: /^Confirmed from your 15 January 2027 payslip$/, ask: 'nothing', confirm: { estimate: '£549.61', payslip: '£601.20', diff: '£51.59 more' } },
    { name: 'confirmed as nothing, after a year of absence: a figure, not a blank', clock: PAID, payday: JAN, seed: { hpp_actual_2025_26: '0.00' },
      figure: '£0.00', green: true, title: '2025/26 premium · confirmed', says: /^Confirmed from your 15 January 2027 payslip$/, ask: 'taxable-here', confirm: { estimate: '—', payslip: '£0.00', diff: '—' } },
    // ── A joiner ──
    { name: 'joined in September 2026: leads with the year being worked, never one they were not here for', clock: CHRISTMAS, payday: DEC, seed: {}, fields: { startDate: new Date(2026, 8, 7) },
      year: '2026/27', figure: 'Not estimated yet', green: false, says: /has hours entered yet\.$/, ask: 'fill' },
    { name: 'that joiner, reading their pay so far: the latest payslip’s Taxable Pay', clock: CHRISTMAS, payday: DEC, fields: { startDate: new Date(2026, 8, 7) },
      seed: { hpp_mode_2026_27: JSON.stringify({ mode: 'ytd', exact: '' }) },
      year: '2026/27', figure: 'Not estimated yet', green: false, says: /^No Taxable Pay for 2026\/27 yet/, ask: 'taxable-later', askSays: /copy it from your latest 2026\/27 payslip/ },
];
