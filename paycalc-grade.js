// @ts-check
// A PAYSLIP'S GRADE — which grade each of its days was worked under. Pure: no DOM, no storage.
//
// A grade has a date (`roleHistory`, read by roster-roles.js), so a promotion re-prices nothing before it and a payslip
// that SPANS the change is right on both sides.
//
// THE SETTING. `grade` is 'roster' (the default: follow the roster's dated grades) or a grade the member chose, which
// covers every payslip from `from` (a period number) on. A manual grade is for what the roster cannot know (acting up,
// or a row not yet corrected) and applies to WHOLE payslips: only the roster's own dates split one. A SECOND choice has
// a start of its own, and the first keeps the payslips before it (`before`; owner, 27 Dec 2026): somebody back to CEA in
// November after acting up from June had June to October priced as a CEA too. Before the first, the roster decides.
//
// BY DAYS, NOT BY SHIFTS (owner decision). A payslip that spans a change is priced at each grade's rate weighted by the
// days on each side: 7 CEA and 21 CES days are (7 × £21.486 + 21 × £22.60) / 28 = £22.3215 an hour. For contracted hours
// that is exact; for premium hours it is an estimate, because hours are stored per PAYSLIP and nothing finer says which
// side a Saturday fell on. Inventing a split would look more precise and be less true. VALIDATION_REGISTER.md holds the
// row to confirm against a real payslip.

import { GRADES } from './paycalc-calc.js';
import { gradeForRole } from './roster-data.js';
import { rolesInRange, dayNumber, daysInclusive } from './roster-roles.js';
import { listWords } from './paycalc-format.js';
import { formatWeekdayDate, formatDayMonthYear } from './date-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

/** The setting's value for "follow the roster's dated grades". */
export const FROM_ROSTER = 'roster';

/** @typedef {{ grade: string, from: number }} GradeChoice  a grade chosen by hand, and the first payslip (p.num) it covers */
/** @typedef {{ grade: string, from: number, before?: GradeChoice[] }} GradeSetting  grade: 'roster' | 'cea' | 'ces'; before: the grades chosen before this one, oldest first; absent for none */
/** @typedef {{ grade: string|null, days: number }} GradePart  grade: 'cea' | 'ces', or null for days under a role with no confirmed rates */

/**
 * The grade chosen by hand for one payslip, or null where the roster decides: the LATEST choice that had started. So an
 * earlier choice from the same payslip or a later one covers nothing, and comes back if the later choice is moved on.
 * @param {GradeSetting|null|undefined} setting @param {number} num @returns {string|null}
 */
export function chosenGrade(setting, num) {
  if (!setting || setting.grade === FROM_ROSTER) return null;
  const choices = [...(setting.before ?? []), setting];
  return choices.reverse().find(c => Object.hasOwn(GRADES, c.grade) && num >= (c.from || 0))?.grade ?? null;
}

/** The choices, oldest first, that still price a payslip: one that starts on or after a later-made choice's start prices none.
 * @param {GradeChoice[]} choices @returns {GradeChoice[]} */
const inForce = choices => choices.filter((c, i) => choices.slice(i + 1).every(later => later.from > c.from));

/**
 * The setting once a member with a grade chosen by hand picks another, from payslip `from`.
 *
 * THE ONE BEFORE IT IS KEPT, even where the new one covers it: with the grade picked first and its start set next (the
 * guide's own order), dropping it gave the acting-up payslips to the roster (review, 27 Dec 2026). Going back to the first
 * grade on the payslip the second was picked on is a slip put right, and leaves no trace.
 * @param {GradeSetting} setting  a grade chosen by hand @param {string} grade @param {number} from @returns {GradeSetting}
 */
export function chooseAnotherGrade({ before = [], ...now }, grade, from) {
  const first = before[before.length - 1], older = before.slice(0, -1);
  if (first?.grade === grade && now.from === from) return older.length ? { ...first, before: older } : first;
  return { grade, from, before: inForce([...before, now]) };
}

/**
 * The setting's start as it is stored, the choices before it behind it: "58", or "58|ces@50". One key, so the two are
 * never half kept, and an older version of the app reads the number and stops there.
 * @param {GradeSetting} setting @returns {string}
 */
export function gradeFromText({ from, before = [] }) {
  return [from, ...[...before].reverse().map(c => `${c.grade}@${c.from}`)].join('|');
}

/**
 * …and read back. What is not a grade and a payslip is left out, never guessed.
 * @param {string|null|undefined} text @returns {{ from: number, before?: GradeChoice[] }}
 */
export function parseGradeFrom(text) {
  const [first, ...rest] = String(text ?? '').split('|');
  const before = rest.map(x => /^([a-z]+)@(\d+)$/.exec(x)).flatMap(m => (m && Object.hasOwn(GRADES, m[1]) ? [{ grade: m[1], from: Number(m[2]) }] : [])).reverse();
  const from = parseInt(first, 10);
  return { from: Number.isFinite(from) ? from : 0, ...(before.length ? { before } : {}) };
}

/**
 * What decides the payslips before a grade chosen by hand, under its "from which payslip?".
 * @param {GradeSetting} setting @param {(num: number) => string} payday  a payslip's date, in words @returns {string}
 */
export function earlierGradeLine({ from, before = [] }, payday) {
  const kept = inForce([...before, { grade: '', from }]).slice(0, -1);
  if (!kept.length) return 'Earlier payslips follow the roster.';
  return `Earlier payslips keep the grade you chose for them: ${listWords(kept.map(c => `${c.grade.toUpperCase()} from ${payday(c.from)}`))}. Before that, they follow the roster.`;
}

/**
 * Under the rate, on a payslip the Grade box's own grade does not price: what does. The box shows the LATEST choice, so on an
 * acting-up payslip it read "CEA" over a CES rate, and putting that "right" made every later payslip a CES. '' elsewhere.
 * @param {{ setting: GradeSetting, parts: GradePart[], payday: (num: number) => string }} o @returns {string}
 */
export function otherGradeLine({ setting, parts, payday }) {
  const here = parts.length === 1 ? parts[0].grade : null;
  if (setting.grade === FROM_ROSTER || !here || here === setting.grade) return '';
  return `This payslip is worked out as ${here.toUpperCase()}. The ${setting.grade.toUpperCase()} in the Grade box starts from ${payday(setting.from)}.`;
}

/** A payslip's grade for the printed record: "CES", or "CEA for 7 days, then CES for 21"; "–" where a day has no rates.
 * @param {GradePart[]} parts @returns {string} */
export function printedGrade(parts) {
  const held = parts.filter(x => x.days > 0);
  if (!payslipPriced(held)) return '–';
  const name = (/** @type {GradePart} */ x) => String(x.grade).toUpperCase();
  return held.length === 1 ? name(held[0]) : held.map((x, i) => `${name(x)} for ${x.days}${i ? '' : ` day${x.days === 1 ? '' : 's'}`}`).join(', then ');
}

/**
 * The grades a payslip's days were worked under, in order, each with its days. A chosen grade covers the whole payslip
 * from its `from` on; otherwise the roster's dated grades decide, day by day. A role with no rates comes back as
 * `grade: null`, never priced as something else (invariant 13).
 * @param {TeamMember|null|undefined} member  teamMembers entry, or null when nobody is signed in
 * @param {Period|null|undefined} p       a period from getPeriods()
 * @param {GradeSetting|null|undefined} setting
 * @returns {GradePart[]}  [] without a period, or, when the roster decides, without a member or the period's dates
 */
export function gradeDays(member, p, setting) {
  if (!p) return [];
  const dated = p.start instanceof Date && p.cutoff instanceof Date;
  /** @type {GradePart[]|null} */
  let roster = null;
  if (member && dated) {
    roster = [];
    // Somebody who joined during it is weighed from their first day: the days before are paid at no grade.
    const joined = member.noProRate ? undefined : member.startDate, first = joined && joined > p.start && joined <= p.cutoff ? joined : p.start;
    for (const { role, days } of rolesInRange(member, first, p.cutoff)) {
      const grade = gradeForRole(role);
      const tail = roster[roster.length - 1];
      if (tail && tail.grade === grade) tail.days += days;   // two roles with no rates are one unpriced stretch
      else roster.push({ grade, days });
    }
    // A day under a role with no rates is refused even under a grade chosen by hand: a manager's later payslips are on
    // screen, and a chosen CES must not price them (invariant 13).
    if (!payslipPriced(roster)) return roster;
  }
  const chosen = chosenGrade(setting, p.num ?? Infinity);
  if (chosen) return [{ grade: chosen, days: dated ? daysInclusive(p.start, p.cutoff) : 28 }];
  return roster ?? [];
}

/**
 * True when every day of a payslip has a grade with rates. False for no days at all.
 * @param {GradePart[]} parts
 * @returns {boolean}
 */
export function payslipPriced(parts) {
  const counted = parts.filter(x => x.days > 0);
  return counted.length > 0 && counted.every(x => !!x.grade);
}

/**
 * One figure for a payslip: each grade's figure weighted by its days. When every part has the same figure it comes back
 * ITSELF, not recomputed, so a member who never changed grade is priced exactly. null when there are no days, or when
 * any part has no figure (never guessed).
 * @param {GradePart[]} parts
 * @param {(grade: string) => number|null|undefined} valueOf
 * @returns {number|null}
 */
export function byDays(parts, valueOf) {
  /** @type {Array<[number, number]>} */
  const priced = [];
  for (const { grade, days } of parts) {
    if (!(days > 0)) continue;
    const v = grade ? valueOf(grade) : null;
    if (v == null || !Number.isFinite(v)) return null;
    priced.push([v, days]);
  }
  if (!priced.length) return null;
  if (priced.every(([v]) => v === priced[0][0])) return priced[0][0];
  let total = 0, sum = 0;
  for (const [v, days] of priced) { total += days; sum += v * days; }
  return sum / total;
}

/**
 * What a grade saved before grades had dates becomes. It was written from the roster on a first visit or chosen by
 * hand, and the value alone cannot say which, so:
 *   - a grade the member KEPT over the roster's was a choice: it stays, covering every payslip;
 *   - a grade the roster itself gives them on some day they can see came from the roster, which takes over, dates and
 *     all;
 *   - any other grade stays, covering every payslip, and the grade question asks about it.
 * Nothing usable saved is the roster's to decide.
 * @param {{ saved: string|null|undefined, kept: string|null|undefined, rosterGrades: Array<string|null>, firstNum: number }} o
 *   rosterGrades — the roster's over the payslips they can see; firstNum — the first of those, where a kept grade
 *   starts
 * @returns {GradeSetting}
 */
export function settingFromLegacy({ saved, kept, rosterGrades, firstNum }) {
  if (!saved || !GRADES[saved]) return { grade: FROM_ROSTER, from: 0 };
  if (kept && GRADES[kept] && kept !== saved) return { grade: saved, from: firstNum };
  if (rosterGrades.includes(saved)) return { grade: FROM_ROSTER, from: 0 };
  return { grade: saved, from: firstNum };
}

/**
 * The grade an award's backdated months were worked under: the back-pay card prices one grade's rates. `mixed` is true
 * when those months span a change of grade, which no member's dates do today (paycalc-grade-wiring.test.mjs fails if
 * one does): the card then prices the grade held at the END of the window and its caller says so.
 * @param {GradePart[]} parts  every period of the window's parts, in order
 * @returns {{ grade: string|null, mixed: boolean }}
 */
export function windowGrade(parts) {
  const priced = parts.filter(x => x.grade && x.days > 0);
  if (!priced.length) return { grade: null, mixed: false };
  return {
    grade: /** @type {string} */ (priced[priced.length - 1].grade),
    mixed: new Set(priced.map(x => x.grade)).size > 1,
  };
}

/** The day `days` after `d`, at local midnight. @param {Date} d @param {number} days */
export function dayAfter(d, days) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days); }

/**
 * The line a payslip that spans a change of grade carries under its rate, or '' for any other. The verb follows the
 * date ("changes" while it is ahead), and with more than one change no date is named, because one would be wrong. ''
 * too when any day has no rate: there is no blend to explain.
 * @param {{ parts: GradePart[], rateOf: (grade: string) => number|null|undefined, end: Date, today: Date }} o
 *   end — the payslip's last day, which the change is counted back from: a joiner's days do not begin with the payslip; today — the date the verb is read against
 * @returns {string}
 */
export function gradeSplitLine({ parts, rateOf, end, today }) {
  const counted = parts.filter(x => x.days > 0);
  if (counted.length < 2) return '';
  // Null also where a day has no grade or no rate.
  const blended = byDays(counted, rateOf);
  if (blended == null) return '';
  const each = counted.map(({ grade, days }, i) => {
    const r = /** @type {number} */ (rateOf(/** @type {string} */ (grade)));
    return `${days}${i === 0 ? ` day${days === 1 ? '' : 's'}` : ''} at the ${String(grade).toUpperCase()} rate (£${r.toFixed(2)}/hr)`;
  });
  const when = counted.length === 2
    ? (() => {
        const on = dayAfter(end, 1 - counted[1].days);
        return `${dayNumber(on) > dayNumber(today) ? 'changes' : 'changed'} on ${formatWeekdayDate(on, true)}, part-way through this payslip`;
      })()
    : 'changed more than once during this payslip';
  return `Your grade ${when}: ${listWords(each)}, so its hours are priced at £${blended.toFixed(2)}/hr — `
    + `the ${counted.length === 2 ? 'two ' : ''}rates weighted by their days.`;
}

/** @typedef {{ role: string|undefined, grade: string|null, from: Date, until: Date }} RosterStretch */

/**
 * The roster's grades over an inclusive span, each with its first and last day (local midnight). This DESCRIBES the
 * roster, so it keeps roles apart where pricing (`gradeDays`) merges by pay grade. [] without a member or either date.
 * @param {TeamMember|null|undefined} member @param {Date} start @param {Date} end
 * @returns {RosterStretch[]}
 */
export function rosterStretches(member, start, end) {
  if (!member || !(start instanceof Date) || !(end instanceof Date)) return [];
  /** @type {RosterStretch[]} */
  const out = [];
  let from = dayAfter(start, 0);
  for (const { role, days } of rolesInRange(member, start, end)) {
    out.push({ role, grade: gradeForRole(role), from, until: dayAfter(from, days - 1) });
    from = dayAfter(from, days);
  }
  return out;
}

/**
 * What a payslip this calculator cannot price says in place of its figure, or '' for one it can: worked, wholly or in
 * part, under a role with no confirmed rates, it has NO figure, never a guessed one (invariant 13). `nearest` is the
 * payday of the nearest payslip it can price, so the member knows where their figures are.
 * @param {{ stretches: RosterStretch[], start: Date, cutoff: Date, nearest?: Date|null }} o
 *   stretches — over the payslip's own days; start/cutoff — its first and last day
 * @returns {string}
 */
export function unpricedPayslipLine({ stretches, start, cutoff, nearest = null }) {
  const off = stretches.find(x => !x.grade);
  if (!off) return '';
  if (!off.role) return 'No estimate for this payslip: this calculator only has rates for CEA and CES.';
  const fromStart = dayNumber(off.from) <= dayNumber(start), toEnd = dayNumber(off.until) >= dayNumber(cutoff);
  const from = formatWeekdayDate(off.from, true), until = formatWeekdayDate(off.until, true);
  const when = fromStart && toEnd ? 'For this payslip’s days'
    : fromStart ? `Until ${until}` : toEnd ? `From ${from}` : `From ${from} to ${until}`;
  return `No estimate for this payslip. ${when} the roster lists you as ${off.role}, and this calculator `
    + 'only has rates for CEA and CES.'
    + (nearest ? ` The nearest payslip it can estimate is the one paid ${formatWeekdayDate(nearest, true)}.` : '');
}

/**
 * What the roster says about the member's grade, in words, for the line under the Grade box. '' when there is nothing.
 * @param {RosterStretch[]} stretches
 * @returns {string}
 */
export function rosterGradeLine(stretches) {
  const named = stretches.filter(x => x.role);
  if (!named.length) return '';
  if (named.length === 1) return `The roster lists you as ${named[0].role}.`;
  const words = named.map((x, i) =>
    i === 0 ? `${x.role} until ${formatDayMonthYear(x.until)}`
      : i === named.length - 1 ? `then ${x.role} from ${formatDayMonthYear(x.from)}`
        : `then ${x.role} from ${formatDayMonthYear(x.from)} until ${formatDayMonthYear(x.until)}`);
  return `The roster lists you as ${words.join(', ')}.`;
}

/**
 * The one-time line for the LATEST change between two priced grades within the payslips the member can see, or null.
 * `key` is the change's first day: the device remembers the change it was shown, so a later one is shown in its turn.
 * @param {RosterStretch[]} stretches
 * @param {Date} today
 * @returns {{ key: string, text: string }|null}
 */
export function gradeChangeNote(stretches, today) {
  for (let i = stretches.length - 1; i > 0; i--) {
    const before = stretches[i - 1], after = stretches[i];
    if (!before.grade || !after.grade || before.grade === after.grade) continue;
    const on = after.from;
    const key = `${on.getFullYear()}-${String(on.getMonth() + 1).padStart(2, '0')}-${String(on.getDate()).padStart(2, '0')}`;
    return {
      key,
      text: `Your grade on the roster ${dayNumber(on) > dayNumber(today) ? 'changes' : 'changed'} from ${before.role} to ${after.role} `
        + `on ${formatWeekdayDate(on, true)}. Each payslip is priced at the grade you held while you worked it, `
        + 'so there is nothing for you to change.',
    };
  }
  return null;
}
