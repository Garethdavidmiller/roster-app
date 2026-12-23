// DECK CHECK (1 Oct 2026). The proposal sheets are built from the rotas every time; the four presentations are not —
// their figures are typed into the slides, and the pptxgenjs scripts that first built them live outside this
// repository. So the two halves of the pack can drift apart, and the 1 Oct 2026 accuracy audit found the decks saying
// things the sheets no longer did. This script reads every table-shaped row in the decks — a label, then today's
// figure, then the proposal's — and checks both figures against the same counts the sheets print (report-data.mjs,
// plain.mjs). It changes nothing.
//
//   node docs/links-26/tooling/deck-check.mjs        → exit 1 if any checked figure disagrees
//   node docs/links-26/tooling/deck-check.mjs --print → every figure a deck row can quote, today's and each design's
//
// 26 LINES (2 Oct 2026): copied from docs/links-24/tooling/deck-check.mjs (removed 7 Nov 2026; `git checkout 924b9dbc -- docs/links-24` restores it) for the Second Nature decks, which were
// made from the Familiar Nine decks. The line count comes from link.mjs; nothing else changed in how a row is read.
//
// A label it does not know is listed as UNCHECKED, never passed silently: a new row on a slide needs a line in ROWS
// below before this script can vouch for it. Run it after any change to a rota or to a deck, before the decks go out.
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { assess, folderStats, today, sheetRules, h55Worst, endMinutes, startMinutes } from './report-data.mjs';
import { personal, weekendGap } from './plain.mjs';
import { LINES } from './link.mjs';
import { leave } from './leave.mjs';
import { kindBlocks } from './blocks.mjs';
import { scoreOrder } from '../maths/link-designer-adjacency.js';
import { SHORTLIST, BASES } from './fresh.mjs';

const DIR = process.env.DECK_DIR ?? fileURLToPath(new URL('../presentations/', import.meta.url));   // DECK_DIR: check a copy
// Only the shortlist's decks were shipped from 3 Oct 2026 (owner): Second Nature's, Second Wind's and Second Sight's were
// deleted. The shortlist became In Step and Short Run on 30 Oct 2026 (owner: "Only do the shortlist for instep and short run"),
// and Second Edition's, Even Keel's and Closing Time's decks went the same way; their builders are in git. Even Step joined it
// on 31 Oct 2026, recommended (owner: "Yes, keep all three"). On 5 Nov 2026 Common Ground took In Step's place, and In Step's
// decks stayed in the pack off the shortlist (owner: "keep the other presentations in the pack, just not the shortlist";
// fresh.mjs → DECKS_KEPT), so all eight are here. Common Ground's were made earlier that day in a folder outside the pack,
// which went when they joined it. On 8 Nov 2026 the shortlist became Balanced V6, Level Crossing and Middle Ground, and their
// six decks were drawn the same day from Common Ground's (shortlist-decks.py); the earlier decks stay in presentations/,
// out of the zip, and are still held to the grids here — six of them since In Step's two were deleted with it, the same day
// (owner: "Delete in step, even keel, open return, short openers and second look from the pack and repo"). Balanced V10's two were drawn later that day, beside the shortlist and
// not on it (owner: "For now leave the shortlist until I see Balanced v10"), the same way (shortlist-decks.py → BESIDE).
// Clockface's and Short Working's were drawn the same evening from Even Step's and Short Run's finished decks, whose duties and
// rest days they keep (relay-decks.py), beside the shortlist too. On 9 Nov 2026 Common Ground and Even Step were discarded
// (owner: "Discard those three and balanced v5 now please, very carefully"): their decks are no presentations of the pack's
// any more, so they are not checked here, but they are where the two builders above start, so they moved to deck-template/
// and --print still gives the two designs' figures, read from their grids in the tooling (fresh.mjs → BASES).
const DECKS = [['Balanced-V6-for-colleagues.pptx', 'Balanced V6'], ['Balanced-V6-for-managers.pptx', 'Balanced V6'],
  ['Balanced-V10-for-colleagues.pptx', 'Balanced V10'], ['Balanced-V10-for-managers.pptx', 'Balanced V10'],
  ['Level-Crossing-for-colleagues.pptx', 'Level Crossing'], ['Level-Crossing-for-managers.pptx', 'Level Crossing'],
  ['Middle-Ground-for-colleagues.pptx', 'Middle Ground'], ['Middle-Ground-for-managers.pptx', 'Middle Ground'],
  ['Short-Run-for-colleagues.pptx', 'Short Run'], ['Short-Run-for-managers.pptx', 'Short Run'],
  ['Clockface-for-colleagues.pptx', 'Clockface'], ['Clockface-for-managers.pptx', 'Clockface'],
  ['Short-Working-for-colleagues.pptx', 'Short Working'], ['Short-Working-for-managers.pptx', 'Short Working']];

const hm = m => `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m`;
const span = s => String(s).replace(/(\d+)h(\d\d)(?!m)/g, '$1h $2m');                 // plain.mjs's "8h40" → the decks' "8h 40m"
const WORD = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 10: 'ten', 12: 'twelve' };
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const wk = o => { const v = DAYS.slice(0, 5).map(d => o[d]); const lo = Math.min(...v), hi = Math.max(...v); return lo === hi ? `${lo}` : `${lo}–${hi}`; };
const trio = o => `${wk(o)} · ${o.sat} · ${o.sun}`;
const timed = s => /^\d\d:\d\d-\d\d:\d\d$/.test(s);

/** Everything a deck row can quote, for one rota — from the functions the sheets themselves use. */
function figures(patterns, lines, T) {
  const A = assess(patterns, lines), pp = personal(patterns), tA = T ?? A;
  const R = sheetRules({ patterns, ...A }, tA, lines === 20 ? 'today' : 'plan');
  const fl = /fewest (\d+) · (\d+) · (\d+)/.exec(R.rows.find(r => r.key === 'floor').value).slice(1).map(Number);
  const h55 = h55Worst(patterns, lines), worstFF = A.fatigue.present + (h55?.adds ? 1 : 0);
  let fin22 = 0, dx = 0;
  for (const r of Object.values(patterns)) for (const d of DAYS) { const s = r[d]; if (!timed(s)) continue; if (endMinutes(s) >= 22 * 60) fin22++; if (d !== 'sun') dx++; }
  const cover = pp.cover, L = pp.L, dpw = (dx + 4 * cover) / L;
  const wkMins = Object.values(patterns).filter(r => r.mon !== 'SPARE').map(r => DAYS.slice(0, 6).reduce((s, d) => s + (timed(r[d]) ? (endMinutes(r[d]) - startMinutes(r[d]) + 1440) % 1440 : 0), 0));
  const up = (fixed, worst) => `${fixed}${worst !== fixed ? ` (up to ${worst})` : ''}`;
  const todaysTimes = new Set((T ? T.tableRows : A.tableRows).map(r => r.time));
  const shared = A.tableRows.filter(r => todaysTimes.has(r.time)).length;
  return {
    people: `${L}`, hours: '35h', daysWeek: dpw.toFixed(2), daysYear: pp.daysYear.toFixed(1),   // one decimal: 218.6 against 219.0 (3 Oct 2026 — the rounded 219 | 219 read as "no change")
    sat: `${Math.round(pp.sat)}`, sun: `${Math.round(pp.sun)}`, late23: `${Math.round(pp.late23)}`,
    late22: `${Math.round(fin22 * 52 / L)}`, open0620: `${Math.round(pp.open0620)}`,
    rest: hm(A.rest.minutes), longest: hm(pp.longest), avgLongest: `${hm(pp.avgShift)} · ${hm(pp.longest)}`,
    closers: ['wk', 'sat', 'sun'].map(k => span(pp.closerSpan[k])).join(' · '),
    closerWk: span(pp.closerSpan.wk), closerSat: span(pp.closerSpan.sat), closerSun: span(pp.closerSpan.sun), avg: hm(pp.avgShift),
    weekends: `${A.checks.weekendsOff} in ${L} (one in ${WORD[Math.round(L / A.checks.weekendsOff)] ?? Math.round(L / A.checks.weekendsOff)})`,
    weekendsShort: `${A.checks.weekendsOff} in ${L}`, weekendsYear: `${Math.round(A.checks.weekendsOff * 52 / L)}`,   // per year, the owner's 2 Oct ruling for the sheets, now the decks too
    heavy: hm(Math.max(...wkMins)), light: hm(Math.min(...wkMins)), fitWk: A.office.wkFit.toFixed(1),
    // the Saturday and Sunday fit, as the manager deck's chart plots them (30 Oct 2026, In Step: its "closest fit" is the
    // three days' together, which the weekday figure alone cannot show — Short Run's weekday is closer)
    fitSat: A.office.fits.sat.toFixed(1), fitSun: A.office.fits.sun.toFixed(1),
    longestEarly: hm(Math.max(...Object.values(patterns).flatMap(r => DAYS.map(d => r[d]).filter(s => timed(s) && startMinutes(s) < 11 * 60).map(s => (endMinutes(s) - startMinutes(s) + 1440) % 1440)))),
    sunHours: hm(Object.values(patterns).reduce((s, r) => s + (timed(r.sun) ? (endMinutes(r.sun) - startMinutes(r.sun) + 1440) % 1440 : 0), 0)),
    run: up(A.fixed.run, A.checks.longestStretch), ff: up(A.fixed.present, worstFF),
    // the 55-hour week a cover week can make, when that is what the "up to" in `ff` counts (31 Oct 2026) — for the notes
    // in hours and minutes, counted in whole minutes, as the sheets give it since 5 Nov 2026 ("56.8" read as 56h 08m)
    h55: h55?.adds ? hm(h55.hiMin) : '',
    times: T ? `${A.feel.distinctTimes} (${shared} you know)` : `${A.feel.distinctTimes}`,
    daily: trio(A.daily), dailyWk: wk(A.daily), dailyWeekend: `${A.daily.sat} / ${A.daily.sun}`,
    open: trio(A.heads.open), at22: trio(A.heads.at22), close: trio(A.heads.close),
    floor: fl.join(' · '), floorMin: `${Math.min(...fl)}`,
    cover: `${cover} of ${L} (${Math.round(100 * cover / L)}%)`,   // the share of the link, "5 of 26 (19%)", not "1 in 5.2" (managers' review, 1 Nov 2026)
    sundayPeople: `${A.daily.sun}`,
    breaks: `${A.feel.pairedRest} of ${A.feel.restIslands}`, oneTurn: `${A.feel.oneTurn} of ${A.feel.workingLines}`,
    ...(b => ({ block: `${b.fixed}`, blockUpTo: `${b.worst}` }))(kindBlocks(patterns)),
    // 26 lines: the leave figures, from leave.mjs (the 24-line decks' model, reproduced and checked there)
    ...(lv => ({ leaveBest: `${lv.best}`, leaveAvg: lv.avg.toFixed(1), leaveWorst: `${lv.worst}`, leaveFour: `${lv.fourWeeks}` }))(leave(patterns)),
    // the week-to-week step: the average change in a week's mean start time (plain.mjs's definition; the shortlist's figure)
    step: hm(scoreOrder(patterns, Object.keys(patterns), { maxRunTarget: 6 }).gentleMean),
    // what deck-polish.py's "all four shortlisted" lines rest on (30 Oct 2026 review): the rules met, and the longest wait
    // between full weekends, each the sheets' own figure
    met: `${R.met}`, weekendGap: `${weekendGap(patterns)}`,
    // WHAT IT MEANS FOR YOU (1 Nov 2026): slide 6's earlies and lates, slide 5's swap, and the one-page sheet's figures —
    // plain.mjs's personal().you, Monday to Saturday, each person a year. `swap` is what a same-day early-for-late swap does
    // to the day's length, on average; a design with no lates to swap into, or where it rounds to nothing, is refused rather
    // than printed as "0 min longer". `swapShortMins` is for the swap pay sums, which deck-polish.py and the sheet do.
    // NO KEY HERE MAY REPEAT ONE ABOVE: in an object literal the later one silently wins, and a second `sunHours` once did,
    // printing "167.00 of overtime each Sunday" in the managers' notes 5 (the deep review, 1 Nov 2026)
    avgEarly: hm(pp.you.avgEarly), avgLate: hm(pp.you.avgLate),
    swap: (v => { if (v === null || Math.round(v) === 0) throw new Error(`deck-check: the same-day swap is ${v} minutes, which the slides cannot print as longer or shorter`);
      return `${Math.abs(Math.round(v))} min ${v > 0 ? 'longer' : 'shorter'}`; })(pp.you.swapMean),
    earlyYear: `${Math.round(pp.you.earlyYear)}`, lateYear: `${Math.round(pp.you.lateYear)}`, shortYear: `${Math.round(pp.you.shortYear)}`,
    swapShortMins: `${Math.round(pp.you.swapShortYear)}`, swapShort: hm(pp.you.swapShortYear),
  };
}

/** Slide label → the figure it quotes. Keys are the labels exactly as the slides print them. */
const ROWS = {
  'People on the link': 'people', 'Contracted hours a week': 'hours', 'Contracted days at work a week': 'daysWeek',
  'Contracted days at work a year': 'daysYear', 'Saturdays a year, at time and a quarter': 'sat',
  'Sunday overtime to share — each, a year': 'sun', 'Finishing at 23:00 or later — each, a year': 'late23',
  'Finishing at 22:00 or later — each, a year': 'late22', 'Starting at 06:20 — each, a year': 'open0620',
  'Shortest rest between shifts': 'rest', 'Shortest rest between shifts (limit 12h)': 'rest', 'Longest shift, any day': 'longest',
  'Average shift · longest shift': 'avgLongest', 'Closing shift: weekday · Saturday · Sunday': 'closers',
  'Full weekends off': ['weekends', 'weekendsShort'], 'Full weekends off, about a year': 'weekendsYear', 'Most days worked in a row': 'run', 'Most days in a row (limit 13)': 'run', 'Most days in a row (limit 13, source to confirm)': 'run',
  'Avoidable fatigue warnings, cover weeks aside': 'ff',
  'Different shift times': 'times', 'On duty weekday · Saturday · Sunday': 'daily', 'On duty each day (Sunday: at least 10)': 'daily',
  'On duty on a weekday': 'dailyWk', 'On duty on a Saturday / Sunday': 'dailyWeekend',
  'At the open, at least 4 (06:20, Sun 07:15)': 'open', 'Still on duty at 22:00, at least 5': 'at22', 'Through to the close, at least 3': 'close',
  'Fewest rostered on the floor': ['floor', 'floorMin'], 'Fewest on the floor at any time, at least 2': ['floor', 'floorMin'], 'Cover weeks (for leave and sickness)': 'cover',
  'People needed each Sunday (overtime)': 'sundayPeople', 'Rest-day breaks of two days or more': 'breaks',
  'Weeks on one turn, Monday to Friday': 'oneTurn', 'Weeks on one shift time, all earlies or all lates': 'oneTurn', 'Longest shift anywhere': 'longest', 'Average shift': 'avg',
  'Average early, Monday to Saturday': 'avgEarly', 'Average late, Monday to Saturday': 'avgLate',   // slide 6 (1 Nov 2026)
  'Average shift, Monday to Saturday': 'avg',
  'A late against an early, same day, on average': 'swap', 'Finishing at 13:35 or 13:45 — each, a year': 'shortYear',   // slide 5 (1 Nov 2026)
  'Days off in a row — best place to book': 'leaveBest', 'Days off in a row — on average': 'leaveAvg',
  'Days off in a row — worst place': 'leaveWorst', 'Leave for four full weeks off, at best': 'leaveFour',
};
/** Labels that carry their own times ("Weekday closer — starts 15:45, not 15:15"): matched by their start. */
// A design with two Saturday closers says so in the plural (Balanced V6, 8 Nov 2026: "Saturday closers — start 15:00 and 15:15")
const ROW_PATTERNS = [[/^Weekday closers?\b/, 'closerWk'], [/^Saturday closers?\b/, 'closerSat'], [/^Sunday closers?\b/, 'closerSun']];
/** The leave figures come from a booking model the sheets do not compute — leave.mjs at 26 lines, which checks itself
 *  against the 24-line decks; this list only names them if a row is ever unknown. */
const NOT_FROM_SHEETS = [/^Days off in a row/, /^Leave for four full weeks off/];

/** A slide's text in reading order: table cells for a table, otherwise one item per shape. */
function slideItems(xml) {
  const text = s => [...s.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map(m => m[1]).join('').replace(/&amp;/g, '&');
  if (xml.includes('<a:tbl>')) return [...xml.matchAll(/<a:tc>[\s\S]*?<\/a:tc>/g)].map(m => text(m[0]));
  return [...xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)].map(m => text(m[0])).filter(Boolean);
}

// THE MARKS (deck-marks.py, 5 Nov 2026): a green figure carries a ✓ and an amber one a ▲, so "better" and "worse" do not rest on
// colour alone. Read back here: a coloured figure with no mark, or a mark that disagrees with its colour, is a failure — the
// step runs last in the chain, and this is what stops a rebuild that skipped it. The colours are second-nature-decks.py's own.
const [GREEN, AMBER] = /^NAVY, GREEN, AMBER = '[0-9A-F]{6}', '([0-9A-F]{6})', '([0-9A-F]{6})'/m.exec(readFileSync(new URL('./second-nature-decks.py', import.meta.url), 'utf8')).slice(1);
const unmark = v => v == null ? v : v.replace(/^[✓▲]\u00a0/, '');   // a row's figure, read without its mark
function marksWrong(xml) {
  const wrong = [];
  for (const [run] of xml.matchAll(/<a:r>[\s\S]*?<\/a:r>/g)) {
    const t = /<a:t>([^<]*)<\/a:t>/.exec(run)?.[1], c = /<a:rPr\b[^>]*>(?:(?!<\/a:rPr>)[\s\S])*?<a:srgbClr val="([0-9A-Fa-f]{6})"/.exec(run)?.[1]?.toUpperCase();
    if (t == null) continue;
    if ((c === GREEN || c === AMBER) && /^\d/.test(t)) wrong.push(`unmarked ${c === GREEN ? 'green' : 'amber'} "${t}"`);
    // a mark in front of a figure (the ticks drawn alone in their circles are icons, not marks)
    if (/^✓\u00a0\d/.test(t) && c !== GREEN) wrong.push(`a ✓ on a figure that is not green: "${t}"`);
    if (/^▲\u00a0\d/.test(t) && c !== AMBER) wrong.push(`a ▲ on a figure that is not amber: "${t}"`);
  }
  return wrong;
}

const T0 = today(), TA = assess(T0.patterns, 20), TF = figures(T0.patterns, 20, null);
const stats = folderStats();
let bad = 0, ok = 0; const unchecked = new Set();
// AND THE SHORTLIST'S DESIGNS SINCE 8 NOV 2026: the one-page "What it means" sheet reads its figures here, so --print covers
// every design the decks cover and every shortlisted one (the three's colleague decks were drawn on the evening of 8 Nov 2026)
if (process.argv.includes('--print')) {   // every figure a deck row can quote, for today and each design the decks or the shortlist cover
  const out = { today: TF };
  for (const name of new Set([...DECKS.map(([, n]) => n), ...SHORTLIST])) { const f = stats.find(s => s.name === name);
    if (!f) throw new Error(`deck-check: no proposal called ${name}`);
    const j = JSON.parse(readFileSync(f.url, 'utf8')); out[name] = figures(j.patterns ?? j, LINES, TA); }
  // THE BASES (9 Nov 2026): out of the pack, so not in the folders, but a builder starts from each — read from the tooling
  for (const b of BASES) { if (stats.some(s => s.name === b.name)) throw new Error(`deck-check: ${b.name} is a base, out of the pack, and is shipped too`);
    const j = JSON.parse(readFileSync(new URL(b.file, import.meta.url), 'utf8')); out[b.name] = figures(j.patterns ?? j, LINES, TA); }
  console.log(JSON.stringify(out, null, 1)); process.exit(0);
}
for (const [file, name] of DECKS) { const dir = DIR;
  const f = stats.find(s => s.name === name); if (!f) throw new Error(`deck-check: no proposal called ${name}`);
  const j = JSON.parse(readFileSync(f.url, 'utf8')), p = j.patterns ?? j;
  const PF = figures(p, LINES, TA);
  const slides = execFileSync('unzip', ['-Z1', dir + file], { encoding: 'utf8' }).split('\n').filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  for (const s of slides) {
    const xml = execFileSync('unzip', ['-p', dir + file, s], { encoding: 'utf8' }), it = slideItems(xml), n = s.match(/\d+/)[0];
    for (const w of marksWrong(xml)) { bad++; console.log(`MARK ${file} slide ${n}: ${w} — run deck-marks.py last`); }
    // a header row "Today | <name>" marks a comparison table; each row after it is label, today, proposal
    const h = it.findIndex((x, i) => x === 'Today' && it[i + 1] === name); if (h < 0) continue;
    for (let i = h + 2; i + 2 < it.length + 1; i += 3) {
      const [label, tv, pv] = [it[i], unmark(it[i + 1]), unmark(it[i + 2])];
      if (tv == null || pv == null) break;
      if (/[.!?]$/.test(label)) break;                                   // the slide's takeaway line: the table has ended
      const key = ROWS[label] ?? ROW_PATTERNS.find(([re]) => re.test(label))?.[1];
      if (!key) { if (!/\d/.test(tv) && !/\d/.test(pv)) break;
        unchecked.add(`${file} slide ${n}: "${label}"${NOT_FROM_SHEETS.some(re => re.test(label)) ? ' (not a sheet figure — check by hand)' : ''}`); continue; }
      const keys = [key].flat(), want = (F) => keys.map(k => F[k]);
      const tOk = want(TF).includes(tv), pOk = want(PF).includes(pv);
      if (tOk && pOk) { ok++; continue; }
      bad++; console.log(`MISMATCH ${file} slide ${n} "${label}": deck ${tv} / ${pv} — the sheets say ${want(TF).join(' or ')} / ${want(PF).join(' or ')}`);
    }
  }
}
for (const u of unchecked) console.log(`UNCHECKED ${u}`);
console.log(`deck-check: ${ok} rows agree, ${bad} disagree, ${unchecked.size} not checked`);
process.exit(bad ? 1 : 0);
