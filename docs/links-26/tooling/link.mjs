// THE 26-LINE LINK, STATED ONCE (1 Oct 2026). The sheets, the decks and the checks read the line count, the cover weeks
// and the contract from here. The 24-line tooling this was copied from (`docs/links-24/tooling/`, removed 7 Nov 2026; `git checkout 924b9dbc -- docs/links-24` restores it) wrote "24" and "four
// cover weeks" into a dozen files; that is what this file replaces. The search and solver scripts (skeleton.mjs,
// skeleton-start.mjs, exact-*.py, short-earlies.mjs) still carry their own copy of the link's shape, so a change of length
// is this edit and those (the accuracy check, 30 Oct 2026). The rules themselves are `../RULES.md` (owner, 1 Oct 2026).
// The Link Designer's own `ROTATING_LINES` (link-designer-design.js) moved to 26 at v24.47 (3 Oct 2026); every app function here is
// still passed LINES rather than left to default, so the sheets' line count is stated in this one place.
import { startMinutes, endMinutes, DAYS } from '../maths/link-designer-design.js';

export const LINES = 26;
export const COVER_WEEKS = 5;
export const WORKING_LINES = LINES - COVER_WEEKS;                 // 21
export const CONTRACT_MINUTES = WORKING_LINES * 35 * 60;           // 44,100 Monday-to-Saturday minutes a week
// contracted days a year, today's figure (RULES.md). DAYS_CEILING=<n> in the environment judges against another ceiling,
// for the owner's what-if of 2 Oct 2026 ("what if we said 217 was the maximum"); unset, every sheet is judged at 219.
export const DAYS_CEILING = Number(process.env.DAYS_CEILING ?? 219);
/** A default placement for a new design: as even as 26 allows (gaps 5, 5, 5, 5, 6). */
export const COVER_LINES = [1, 6, 11, 16, 21];
/** The headcounts the duty tables are built to: fourteen on a Saturday (F1), ten on a Sunday (S4), and the weekday
 *  figure the days ceiling leaves: 89 Mon–Sat duties at most, 14 of them Saturday's, so 15 a weekday. */
export const HEADS = { weekday: 15, sat: 14, sun: 10 };
/** When the new link starts, as the pack printed it: a MONTH, not a day (owner, 8 Nov 2026: "Needs to be changed everywhere
 *  that the new link will start in January 2027. We don't now know exactly what day"). The sheets, the read-me (pack.py) and
 *  the decks (deck-polish.py) read it from here. The app's one setting for the day is newlink-config.js → START_DAY
 *  (provisionally 17 January 2027, owner, 27 Nov 2026), which says what to change when the day is agreed;
 *  newlink-config.test.mjs holds this copy to its month. The pack's printed PDFs are a record of the vote and are not
 *  rebuilt (../README.md → "Rebuilding the pack"). */
export const LINK_STARTS = 'January 2027';

const timed = s => !!s && s !== 'RD' && s !== 'SPARE' && s !== 'OFF' && startMinutes(s) !== null;
/** Contracted days a year: Monday to Saturday, a cover week counted as four days, Sunday left out (it is overtime). */
export function daysAYear(p) {
  const keys = Object.keys(p); let duties = 0, cover = 0;
  for (const k of keys) { const r = p[k]; if (DAYS.every(d => r[d] === 'SPARE')) { cover++; continue; }
    for (const d of DAYS) if (d !== 'sun' && timed(r[d])) duties++; }
  return (duties + 4 * cover) / keys.length * 365 / 7;
}
/** The cover lines of a design, and whether they are as evenly spread as the link allows: gaps differing by one at most. */
export function coverSpread(p) {
  const keys = Object.keys(p).sort((a, b) => a - b), L = keys.length;
  const at = keys.filter(k => DAYS.every(d => p[k][d] === 'SPARE')).map(Number);
  const gaps = at.map((l, i) => i < at.length - 1 ? at[i + 1] - l : at[0] + L - l);
  return { lines: at, gaps, even: at.length > 0 && Math.max(...gaps) - Math.min(...gaps) <= 1 };
}
/** Monday-to-Saturday duty minutes, the figure the contract fixes at CONTRACT_MINUTES. */
export function monSatMinutes(p) {
  let m = 0; for (const r of Object.values(p)) for (const d of DAYS) if (d !== 'sun' && timed(r[d])) m += (endMinutes(r[d]) - startMinutes(r[d]) + 1440) % 1440;
  return m;
}

/** "6 Nov 2026" → "6 November 2026" in the TEXT of a finished sheet (the pack's reviews, 6 Nov 2026). The house style is
 *  the month in full — the decks and the read-me already wrote it so, and the sheets set "from January 2027" beside
 *  "Prepared 6 Nov 2026" in one masthead. Tags, styles and scripts are left alone, and the date holds together with
 *  no-break spaces, so it can no longer split "28 / Sep 2026" at a line end. Every sheet builder runs its HTML through
 *  this just before writing and printing it — which is why it is also where a sheet that dates the new link's START to a
 *  day is refused (owner, 8 Nov 2026: the day is not known): "from 1 January 2027" was on all 24 proposal sheets until then.
 *  The text is read with tags, styles and scripts gone and every space one space, so neither markup nor a no-break space
 *  between the day and the month hides one.
 *  THE ENTITY TOO, AND NOTHING SHORT SURVIVES (whole-pack polish, 9 Nov 2026). plain.mjs holds a day to its month with
 *  "&nbsp;" ("8&nbsp;Nov 2026"), and this matched only a typed space or no-break space, so from 6 Nov every proposal sheet
 *  kept "Prepared 8 Nov 2026", "Created 7 Nov 2026" and four dates in its text, under summary sheets reading "Prepared
 *  8 November 2026", and nothing said so. The separator now takes the entity as well, and a short date left in the text
 *  after the change is refused.
 *  BOTH OF ITS THROWS ARE DELIBERATE, AND NEITHER IS WHAT STOPS A SHEET NOW (the whole-app check, Dec 2026): the pack is a
 *  record since the vote, so every script that called this stops first, at record.mjs. */
const MONTHS = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', Jun: 'June', Jul: 'July', Aug: 'August',
  Sep: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };
const START_DAY = /\b(?:from|starts?(?: on)?|follows(?: from)?) (\d{1,2}(?:st|nd|rd|th)? Jan(?:uary)? 2027)\b|\b(January 1st)\b/gi;
const SP = '(?: | |&nbsp;|&#160;)';
const SHORT_DATE = new RegExp('(<style[\\s\\S]*?</style>|<script[\\s\\S]*?</script>|<title>[\\s\\S]*?</title>|<[^>]+>)'
  + `|\\b(\\d{1,2})${SP}(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)${SP}(20\\d\\d)\\b`, 'g');
const textOf = html => html.replace(/<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>|<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
export const longDates = html => {
  const said = [...textOf(html).matchAll(START_DAY)].find(m => (m[1] ?? m[2]) !== LINK_STARTS);
  if (said) throw new Error(`a sheet dates the new link's start to a day ("${said[0]}"); it starts ${/^\d/.test(LINK_STARTS) ? 'on' : 'in'} ${LINK_STARTS} (owner, 8 Nov 2026: the day not yet set)`);
  const out = html.replace(SHORT_DATE, (m, keep, d, mon, y) => keep ?? `${d} ${MONTHS[mon]} ${y}`);
  const left = textOf(out).match(/\b\d{1,2} (?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d\b/);
  if (left) throw new Error(`longDates: "${left[0]}" is still a short date in the sheet's text; the pack writes the month in full`);
  return out;
};
