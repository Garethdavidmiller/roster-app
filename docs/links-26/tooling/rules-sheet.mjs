// THE RULES REFERENCE (owner, 28 Sep 2026: "one rules sheet based on our current rules for reference").
// Every proposal sheet restates the rules on page 6, beside that design's own figures. This is the same set on
// its own, once, so the rules can be read, argued about and changed without opening a design.
//
// Nothing here is typed that the proposal sheets compute. Three tiers (owner, 30 Sep 2026; report-data.mjs): the hard
// limits, the nine SOFT December rules (`sheetRules`, as the proposal sheets score them) and the three FLEXIBLE rules
// (`flexibleRules`, designed to but never on a proposal sheet) — this sheet is the one place that names all three —
// the function every sheet calls — run on today's link; the fatigue list is `assessFatigue`'s own. Change a
// rule in report-data.mjs and this sheet follows on its next render; it cannot say one thing while a sheet says
// another. TODAY'S LINK IS THE ONLY COMPARISON (owner, 29 Sep 2026): the "met by N proposals" and "present in N"
// columns went, because a manager reading this is not shown the drafts. The folder is still read, but only to
// decide which fatigue factors apply to any rotation here; the drafts side by side are the one-page summary.
//
//   node docs/links-26/tooling/rules-sheet.mjs      → docs/links-26/links-26-rules.pdf
// A full `regenerate.mjs` run renders it too, after every sheet.
import './record.mjs';   // FIRST: the pack is a record, so this script stops here
import { fileURLToPath } from 'node:url';
import { LINES, COVER_WEEKS, WORKING_LINES, CONTRACT_MINUTES, DAYS_CEILING, COVER_LINES, daysAYear, longDates } from './link.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
const { chromium } = await import('../../../node_modules/playwright/index.mjs');   // at the call, so the stop above it says its piece where nothing is installed
import { today, assess, sheetRules as currentRules, flexibleRules, folderStats, OFFICE, OFFICE_HELP_TEXT, demand, MAX_CONSECUTIVE_WORKED_DAYS } from './report-data.mjs';
import { assessFatigue } from '../maths/link-designer-fatigue.js';
import { sheetFiles } from '../../../scripts/app-pages.mjs';   // shared.css is seven files (STYLESHEET_PARTS)

const ROOT = new URL('../../../', import.meta.url).href.replace(/\/$/, '');
const OUT = fileURLToPath(new URL('../links-26-rules.pdf', import.meta.url));
const RENDERED = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });   // "1 Nov 2026", the pack's one date form
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const hm = m => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
const clock = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

// ── the figures ─────────────────────────────────────────────────────────────────────────────────────────
const T0 = today();
const TA = { patterns: T0.patterns, ...assess(T0.patterns, T0.lines) };
const RT = currentRules(TA, TA, 'today'), FT = flexibleRules(TA, TA, 'today');
const F = folderStats(), N = F.length;

// Hard limits across the folder, measured the way page 7 measures them.
const restOk = F.filter(f => f.turnarounds === 0).length;
const runOk = F.filter(f => f.run <= MAX_CONSECUTIVE_WORKED_DAYS).length;
const contractOk = F.filter(f => { const j = JSON.parse(readFileSync(f.url, 'utf8')); const h = assess(j.patterns ?? j, LINES).hours;
  return Math.round(h.exSundayHours * 60 + h.coverLines * (h.target ?? 35) * 60 - h.lines * (h.target ?? 35) * 60) === 0; }).length;
const todayRest = TA.rest?.minutes ?? null;

// Fatigue: the factor list, and in how many proposals each is present. MRSF carries four rows under one code,
// so a factor is keyed by code AND title.
const key = r => `${r.code}|${r.title}`;
const FZ = TA.fatigue.results;   // assess()'s own run, so the 55-hour row carries its minutes as the fixed duties' does (5 Nov 2026)
const presentIn = {}, applies = new Set(FZ.filter(r => r.status !== 'n/a').map(key));
for (const f of F) { const j = JSON.parse(readFileSync(f.url, 'utf8'));
  for (const r of assessFatigue(j.patterns ?? j, LINES).results) { if (r.status !== 'n/a') applies.add(key(r)); if (r.status === 'present') presentIn[key(r)] = (presentIn[key(r)] ?? 0) + 1; } }
// A factor that applies to no rotation here — today's or any proposal — is listed apart, with the reason.
const live = FZ.filter(r => applies.has(key(r))), na = FZ.filter(r => !applies.has(key(r)));
const naNight = na.filter(r => r.family === 'Night shifts' || /^Night shift/.test(r.title)), naOther = na.filter(r => !naNight.includes(r));
const naWhy = r => r.code === 'FF4' ? 'FF4, because no shift starts before 05:00 (FF3 counts those)' : /permanent/.test(r.title) ? 'the MRSF permanent-pattern check, because the link rotates (FF15 is its rotating equivalent)' : `${r.code} (${r.title})`;
const andList = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
const todayContract = (() => { const h = TA.hours; return Math.round(h.exSundayHours * 60 + h.coverLines * (h.target ?? 35) * 60 - h.lines * (h.target ?? 35) * 60) === 0; })();
// THE SHEETS' MARKS (pack polish, 1 Nov 2026): a heavy green tick and a red cross, coloured on the mark alone with the figure in
// the body colour, as every proposal sheet's page 6 has them. This page's crosses were brown and coloured the whole value.
const mark = ok => ok ? '<span class="mk mk-ok">✓</span>' : '<span class="mk mk-no">✕</span>', cls = ok => ok ? 'ok' : 'miss';

const sunLate = demand.movementsOutside(demand.movements.sun, 7 * 60 + 15, 23 * 60 + 25).after;

// ── the words ───────────────────────────────────────────────────────────────────────────────────────────
// What each December rule asks, in full — the sheets' short notes plus what a first-time reader needs.
const ASKS = {
  open: 'Four people on duty from the moment the station opens: 06:20, or 07:15 on a Sunday.',
  close: 'Three people still on duty until the station closes: 23:55, or 23:25 on a Sunday.',
  at22: 'Five people still on duty at 22:00, every day, Sunday included. Only people working <i>after</i> 22:00 count; someone finishing at 22:00 does not (both settled 28 Sep 2026).',
  sunday: 'Ten people working on a Sunday, counted as duties rostered that day.',
  saturday: 'Fourteen people working on a Saturday, counted as duties rostered that day.',
  cover: `${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][COVER_WEEKS]} cover weeks in the ${LINES} lines, spread as evenly as ${LINES} allows: the gaps between them differ by one line at most — e.g. lines ${COVER_LINES.slice(0, -1).join(', ')} and ${COVER_LINES.at(-1)} (gaps of ${COVER_LINES.map((l, i, a) => i < a.length - 1 ? a[i + 1] - l : a[0] + LINES - l).sort((x, y) => x - y).join(', ')}).`,
  closer: 'Every Monday-to-Friday shift that works to the 23:55 close starts at 15:45 or later; 15:30 is too close to today’s 15:15.',
  office: `Two identical early and two identical late shifts for the ticket office: Mon–Fri ${OFFICE.plan.weekday.map(([t]) => t.replace('-', '–')).join(' and ')}; Sat ${OFFICE.plan.sat.map(([t]) => t.replace('-', '–')).join(' and ')}; Sun two starting 07:15 and two finishing 22:00 or 22:30 — the office shuts at 21:40 on a Sunday and has cashed up by 22:00, so a 22:30 finish puts both on the floor for the last half hour.`,
  floor: 'At least two people on the station floor at every moment the station is open, checked every five minutes. Ticket-office staff count only while they help on the floor, and only as a whole person: one of each pair at the quiet ends Monday to Saturday; on a Sunday one early until 09:00, both lates until 15:00, one from 18:00 and the other from 22:00, once the office has shut and cashed up.',
  handover: 'Each closer overlaps someone already on duty by 15 minutes; the two ticket-office shifts overlap by 20 (on a Sunday 30, from 15:00). On a Sunday each opener also stays until 15 minutes after the last closer arrives.',
  sunlen: 'Every Sunday duty is between 8 and 9 hours long.',
  times: `No more different shift times in the week than today’s link has (${TA.feel.distinctTimes}).`,
};

const flexRows = FT.rows.map(r => `<tr><td><b>${esc(r.rule)}</b></td><td>${ASKS[r.key] ?? esc(r.note)}</td><td class="tt ${r.ok ? 'ok' : 'miss'}">${mark(r.ok)}${esc(r.value)}</td></tr>`).join('');
// the floor's "— first at …" goes on a second line: the column does not wrap
const valCell = v => { const [a, b] = String(v).split(' — first at '); return b ? `${esc(a)}<span class="upto">first at ${esc(b)}</span>` : esc(a); };
const decRows = RT.rows.map((r, i) => `<tr><td><b>${esc(r.rule)}</b></td><td>${ASKS[r.key] ?? esc(r.note)}</td><td class="tt ${r.ok ? 'ok' : 'miss'}">${mark(r.ok)}${valCell(r.value)}</td></tr>`).join('');

// Today's link is the only comparison on this sheet (owner, 29 Sep 2026: a manager is not shown the drafts), so the
// last column is TODAY's status, not a count of the proposals each factor is present in.
// ONE BASIS, as on every sheet (accuracy audit, 1 Oct 2026 — this column alone showed the worst case): the status is
// today's FIXED duties, the cover weeks left out, with the worst cover-week placement beside it as "up to"
const fixedT = r => TA.fixed?.fatigue.results.find(x => key(x) === key(r)) ?? r;
// the 55-hour row's figure in hours and minutes, as on every proposal sheet (report-data.mjs → max7Minutes)
const one = r => r.status === 'standing' ? 'Every link' : r.status === 'present' ? `Present (${r.minutes != null ? hm(r.minutes) : r.value})` : 'Clear';
const ffStatus = r => { const f = fixedT(r), a = one(f), w = one(r); return a === w ? a : `${a} · <span class="upto-i">up to ${esc(w.charAt(0).toLowerCase() + w.slice(1))}</span>`; };
// FF2 in the ORR's words is "starting between 05:00 and 07:00"; Managing Rail Staff Fatigue, Appendix E, makes 07:00 a
// day shift, which is how the app counts it — so the sheet says so rather than leave 07:00 ambiguous
const ffTitle = r => r.code === 'FF2' ? 'Early shift starting 05:00 to 06:59' : esc(r.title);
const ffRows = live.map(r => `<tr><td class="ff-code">${esc(r.code)}</td><td>${ffTitle(r)}${r.confirm ? ' <span class="conf">definition to confirm</span>' : ''}</td><td class="fam">${esc(r.family)}</td><td class="num">${ffStatus(r)}</td></tr>`).join('');

const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>The December 2026 rules — the new CEA link</title>
${sheetFiles('shared.css').map(f => `<link rel="stylesheet" href="${ROOT}/${f}">`).join('')}<link rel="stylesheet" href="${ROOT}/link-designer.css">
<style>
@page { size: A4; margin: 11mm 11mm 13mm; }
html, body { background: white !important; color: var(--text-dark); padding: 0 !important; margin: 0; font-family: var(--font-sans); font-size: 10.5px; line-height: 1.36; }
.rng { white-space: nowrap; }
.page { page-break-after: always; position: relative; height: 273mm; box-sizing: border-box; }   /* the printable height: the footer sits at the same place on both pages */
.page:last-child { page-break-after: auto; }
.mast { background: var(--primary-blue); color: white; padding: 12px 20px 11px; border-bottom: 4px solid var(--accent-gold); border-radius: var(--radius); display: flex; gap: 16px; align-items: center; }
.mast img { width: 44px; height: 44px; border-radius: 10px; }
.mast .eyebrow { color: var(--accent-gold); font-size: 10px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
.mast h1 { margin: 2px 0; font-size: 22px; font-weight: 800; color: white; letter-spacing: -.2px; }
.mast .sub { color: rgba(255,255,255,.78); font-size: 11.5px; text-wrap: balance; }
ul.rnotes { font-size: 9px; line-height: 1.38; margin: 4px 0 0; padding: 0; list-style: none; } ul.rnotes li { display: inline; } ul.rnotes li + li { margin-left: .28em; }   /* run in, each under its bold label: a list or two columns took 33px the page does not have.
   One word space between notes, not two: the bold label marks where each begins, and the wider gap read as a double space
   typed in error (whole-pack polish, 9 Nov 2026) */
.mast .meta { color: rgba(255,255,255,.55); font-size: 9.5px; margin-top: 4px; }
h2 { font-size: 13.5px; color: var(--primary-blue); margin: 9px 0 3px; font-weight: 800; }
h2 .tag { font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: .4px; padding: 1px 7px; border-radius: 8px; margin-left: 8px; vertical-align: 2px; }
.tag.hard { background: var(--primary-blue); color: white; } .tag.soft { background: var(--accent-gold); color: var(--primary-blue); } .tag.flex { background: color-mix(in srgb, var(--primary-blue) 40%, white); color: var(--primary-blue); } .tag.adv { background: var(--surface-sunken); color: var(--text-mid); }
p { margin: 3px 0 6px; } .muted { color: var(--text-mid); }
.lead { font-size: 10.5px; }
.tiers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 8px 0 2px; }
.tier { background: var(--surface-sunken); border-radius: var(--radius-sm); padding: 6px 10px; font-size: 9.4px; line-height: 1.35; border-top: 3px solid var(--primary-blue); }
.tier:nth-child(2) { border-top-color: var(--accent-gold); } .tier:nth-child(3) { border-top-color: color-mix(in srgb, var(--primary-blue) 40%, white); } .tier:nth-child(4) { border-top-color: var(--border-mid); }
.tier b.k { display: block; font-size: 9px; font-weight: 800; text-transform: uppercase; letter-spacing: .3px; color: var(--primary-blue); margin-bottom: 3px; }
.basics { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 18px; font-size: 9.4px; line-height: 1.36; }
.basics b { color: var(--text-dark); }
table.t { border-collapse: collapse; width: 100%; font-size: 9.3px; line-height: 1.34; }
table.t th, table.t td { padding: 2px 6px; border-bottom: 1px solid var(--border-light); text-align: left; vertical-align: top; }
table.t th { background: var(--surface-sunken); color: var(--text-mid); font-size: 8.6px; text-transform: uppercase; letter-spacing: .3px; }
table.t td.num, table.t th.num { text-align: right; font-variant-numeric: tabular-nums; }
table.t tbody tr:nth-child(even) td { background: color-mix(in srgb, var(--surface-sunken) 55%, white); }
.tt { font-variant-numeric: tabular-nums; white-space: nowrap; }
td.ok, td.miss { color: var(--text-dark); padding-left: calc(6px + 1.05em) !important; text-indent: -1.05em; }
.mk { display: inline-block; width: 1.05em; text-indent: 0; font-weight: 800; } .mk-ok { color: var(--success-green); } .mk-no { color: var(--danger-red, #b3261e); }
.hard, .dec { table-layout: fixed; } .dec td:nth-child(1), .dec th:nth-child(1) { width: 25%; } .dec td:nth-child(2), .dec th:nth-child(2) { width: 52%; } .dec td:nth-child(3), .dec th:nth-child(3) { width: 23%; } table.t td.num { white-space: nowrap; }
.hard td:nth-child(1), .hard th:nth-child(1) { width: 25%; } .hard td:nth-child(2), .hard th:nth-child(2) { width: 52%; } .hard td:nth-child(3), .hard th:nth-child(3) { width: 23%; }
.ff td.ff-code { font-weight: 800; color: var(--primary-blue); white-space: nowrap; width: 40px; } .ff td.fam { color: var(--text-light); white-space: nowrap; width: 110px; }
.upto-i { color: var(--text-mid); font-weight: 400; }
.upto { display: block; font-size: 8px; color: var(--text-mid); font-weight: 400; text-indent: 0; }
.conf { display: inline-block; font-size: 8px; padding: 0 6px; border-radius: 8px; background: color-mix(in srgb, var(--warning-amber) 18%, white); color: color-mix(in srgb, var(--warning-amber) 55%, black); margin-left: 4px; vertical-align: 1px; }
.callout { border-left: 3px solid var(--accent-gold); background: var(--surface-sunken); padding: 6px 12px; border-radius: 0 var(--radius-sm) var(--radius-sm) 0; margin: 6px 0; font-size: 9.8px; }
ul.list { margin: 3px 0 4px; padding-left: 17px; font-size: 9.8px; line-height: 1.42; } ul.list li { margin: 2px 0; }
table.t.ff th.num, table.t.ff td.num { text-align: left; }
.page + .page h2 { margin-top: 7px; } .page + .page table.t td { padding-top: 1.5px; padding-bottom: 1.5px; }   /* page 2 ended 1 mm above its
   footer (pack polish, 1 Nov 2026): its headings give back 2px each and its table rows 1px, so it ends as page 1 does */   /* today's column reads from the left, as every other column on both pages */
ol.open { margin: 3px 0 4px; padding-left: 19px; font-size: 9.8px; line-height: 1.42; } ol.open li { margin: 3px 0; }
.foot { position: absolute; bottom: 0; left: 0; right: 0; display: flex; justify-content: space-between; font-size: 8.5px; color: var(--text-light); border-top: 1px solid var(--border-light); padding-top: 4px; }
.foot b { color: var(--primary-blue); }
/* POLISH (1 Oct 2026): the basics flow down two columns rather than sitting in a grid whose rows took the height of
   the longer left-hand item, which left the right-hand ones floating in uneven gaps; a top bar is square on its own
   side, as on the sheets; no paragraph ends on a lone word */
.basics { display: block; column-count: 2; column-gap: 18px; } .basics > div { break-inside: avoid; margin: 0 0 4px; }
.tier { border-radius: 0 0 var(--radius-sm) var(--radius-sm); }
* { text-wrap: pretty; } h1, h2 { text-wrap: balance; }
</style></head><body>

<section class="page">
  <div class="mast"><img src="${ROOT}/icon-192.png" alt=""><div><div class="eyebrow">Marylebone Roster · Link Designer · the rules</div><h1>The December 2026 rules</h1>
  <div class="sub">The rules every proposed CEA link is measured against, with today’s link beside each one</div>
  <div class="meta">Prepared ${RENDERED} · the rules and every figure below are read from the same code that writes the proposal sheets, not typed</div></div></div>

  <div class="tiers">
    <div class="tier"><b class="k">Hard limits</b>A design must meet these or it cannot be run. Three, and the ceiling of ${DAYS_CEILING} contracted days a year, which is hard too.</div>
    <div class="tier"><b class="k">December rules</b>The December 2026 staffing rules. ${['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven'][RT.of]} of them, each met or not, and scored on every proposal sheet.</div>
    <div class="tier"><b class="k">Flexible rules</b>Three more aimed for when designing. Not scored on the proposal sheets; a presentation may mention them. Page 2.</div>
    <div class="tier"><b class="k">Fatigue factors</b>Patterns that tend to tire people. Advisory only: “present” means worth a look, never a breach.</div>
  </div>

  <h2>The basics every rule assumes</h2>
  <div class="basics">
    <div><b>Opening hours.</b> The station opens at 06:20 (07:15 on a Sunday) and closes at 23:55 (23:25 on a Sunday). <b>No duty runs past 23:25 on a Sunday</b> — agreed practice, settled 28 Sep 2026 — although ${sunLate.length} Sunday trains move later, the last at ${clock(sunLate[sunLate.length - 1].t)}.</div>
    <div><b>The link.</b> ${LINES} lines worked in turn, one week each, Sunday to Saturday; a person on the last line moves to line 1; ${COVER_WEEKS} are cover weeks.</div>
    <div><b>Cover week.</b> A line with no fixed shifts: four duties, Monday to Saturday, placed by the roster clerk to cover leave and sickness. Its Sunday can be worked as overtime on top, as any Sunday can (31 Oct 2026).</div>
    <div><b>Early and late.</b> A shift starting before 11:00 is an early; from 11:00 it is a late.</div>
    <div><b>The floor.</b> Everyone on duty except the four ticket-office staff, who are there for the office’s opening hours, not the trains. ${OFFICE_HELP_TEXT}.</div>
    <div><b>Today’s link.</b> The 20-line link worked now. It is the yardstick, not the target: it meets ${RT.met} of the ${RT.of} December rules.</div>
  </div>

  <h2>Hard limits <span class="tag hard">must be met</span></h2>
  <table class="t hard"><thead><tr><th>Limit</th><th>What it means</th><th>Today’s link</th></tr></thead><tbody>
    <tr><td><b>At least 12 hours between duties</b></td><td>From the end of one duty to the start of the next, anywhere in the rotation — Saturday into Sunday, and the last line into line 1, included.</td><td class="tt ${cls(TA.checks.turnarounds.length === 0)}">${mark(TA.checks.turnarounds.length === 0)}shortest ${todayRest !== null ? hm(todayRest) : '—'}</td></tr>
    <tr><td><b>No more than ${MAX_CONSECUTIVE_WORKED_DAYS} days worked in a row</b></td><td>Chiltern’s limit, taken at its worst case: a cover week’s four duties placed as badly as they can be, and its Sunday worked as overtime. The written source of the ${MAX_CONSECUTIVE_WORKED_DAYS}-day limit is still to be confirmed.</td><td class="tt ${cls(TA.checks.longestStretch <= MAX_CONSECUTIVE_WORKED_DAYS)}">${mark(TA.checks.longestStretch <= MAX_CONSECUTIVE_WORKED_DAYS)}longest ${TA.checks.longestStretch} days</td></tr>
    <tr><td><b>The contracted week, exactly</b></td><td>35 hours a week on average, Monday to Saturday, across every line of the link; a cover week counts as a contracted week. Sunday duties are paid on top as rest-day working, as they are today. Individual weeks may be longer or shorter; only the average is the contract.</td><td class="tt ${cls(todayContract)}">${mark(todayContract)}${todayContract ? 'exactly 35h 00m' : 'not 35h 00m'}</td></tr>
    <tr><td><b>No more than ${DAYS_CEILING} contracted days a year</b></td><td>Today’s figure as a ceiling (set 1 Oct 2026): Monday to Saturday, a cover week as four days. At ${LINES} lines it allows ${Math.floor(DAYS_CEILING * LINES * 7 / 365 - 4 * COVER_WEEKS)} Monday-to-Saturday duties at most.</td><td class="tt ${cls(daysAYear(T0.patterns) <= DAYS_CEILING + 1e-9)}">${mark(daysAYear(T0.patterns) <= DAYS_CEILING + 1e-9)}${daysAYear(T0.patterns).toFixed(1)}</td></tr>
  </tbody></table>

  <h2>December rules — the 2026 staffing rules <span class="tag soft">met or not</span></h2>
  <p class="lead">The staffing headcounts are <b>minimums</b>: too few is the problem, never too many. The other rules use the bounds shown. The staffing levels and Sunday cover were confirmed verbally; the ${LINES}-line link and ${COVER_WEEKS} cover weeks were set on 1 Oct 2026.</p>
  <table class="t dec"><thead><tr><th>Rule</th><th>What it asks, exactly</th><th>Today’s link</th></tr></thead><tbody>${decRows}</tbody></table>
  <p class="muted" style="font-size:9px">Today’s figures read Mon–Fri · Saturday · Sunday; a range means the weekdays differ.</p>

  <div class="foot"><span>Page 1 of 2 — Hard limits and the December 2026 rules</span><span><b>December 2026 rules</b> · Marylebone Roster — Link Designer</span></div>
</section>

<section class="page">
  <div class="mast"><div><div class="eyebrow">The rules · continued</div><h1>Flexible rules, fatigue factors and open questions</h1>
  <div class="sub">The rules designs aim for but are not scored on, the advisory list, the preferences, and the questions not yet settled</div></div></div>

  <h2>Flexible rules <span class="tag flex">aimed for, not scored</span></h2>
  <p class="lead">Aimed for when designing, and checked by the searches and solvers. They are <b>not scored on the proposal sheets</b>: a proposal that misses one can still be put forward, and a presentation may say which it meets.</p>
  <table class="t dec"><thead><tr><th>Rule</th><th>What it asks, exactly</th><th>Today’s link</th></tr></thead><tbody>${flexRows}</tbody></table>

  <h2>Fatigue factors <span class="tag adv">advisory</span></h2>
  <p>${FZ.length} roster patterns that tend to tire people: ${FZ.filter(r => r.code !== 'MRSF').length} from the Office of Rail and Road’s good-practice guidance, <i>Fatigue Factors</i> (page 3, December 2021), and ${FZ.filter(r => r.code === 'MRSF').length} extra checks from the rail industry’s fatigue guidance (MRSF). The ORR says they are guidance, not limits. So a factor present is a question to discuss, never a pass or a fail, and a design showing none is not thereby approved.</p>
  <table class="t ff"><thead><tr><th>Code</th><th>Factor</th><th>Kind</th><th class="num">Today’s link</th></tr></thead><tbody>${ffRows}</tbody></table>
  <!-- SIX NOTES, EACH UNDER ITS OWN LABEL (the pack's visual review, 6 Nov 2026: one run-on paragraph with one label) -->
  <ul class="rnotes muted"><li><b>Not applicable.</b> ${na.length} more factors apply to no rotation here: ${naNight.length} about night shifts (${andList(naNight.map(r => r.code))}), because CEAs do not work nights; ${naOther.map(naWhy).join('; and ')}.</li><li><b>“Every link”</b> marks a standing factor — one that comes with the station’s hours or with any weekly link, not with a design’s choices: FF2 because the station opens at 06:20, and FF18 because a weekly link changes shift type about once a week (the ORR prefers two-day or three-week rotation, <i>Managing rail staff fatigue</i> 7.68).</li><li><b>Standing factors are recorded on every sheet for information and are not counted</b> in any design’s fatigue findings, since no weekly design can remove them.</li><li><b>The early</b> in FF2, FF7, FF8b and FF15 is the ORR’s — a start from 05:00 to 06:59, since 07:00 is a day shift (<i>Managing rail staff fatigue</i>, Appendix E) — not the 11:00 used everywhere else.</li><li><b>The last column</b> is today’s link, on its fixed duties — the cover weeks left out, as on every sheet; “up to” is the worst place a cover week’s four duties could fall, its Sunday worked as overtime, and for the 55-hour row each taken as an 8-hour duty — longer ones would add to it.</li><li><b>FF11</b> counts shifts between two rest days together, which always give more than 48 hours off. A single rest day does not reset it, even when the shifts either side leave 48 hours, so it can only overstate a run.</li></ul>

  <h2>Preferences <span class="tag adv">not scored</span></h2>
  <p class="lead">Not rules, and not scored. The first two and the last are gains, so a proposal sheet marks a design green where it beats today’s link on them; how much each matters is for staff to say.</p>
  <ul class="list">
    <li><b>Days in a row.</b> The Link Designer aims for six or fewer, well inside the ${MAX_CONSECUTIVE_WORKED_DAYS}-day limit.</li>
    <li><b>Full weekends off.</b> A Saturday off followed by a Sunday off at the start of the next line. Today’s link gives ${TA.checks.weekendsOff} in 20.</li>
    <li><b>Weeks on one shift time.</b> The same clock time Monday to Friday, all earlies or all lates. A week that mixes the two is what people mean by “all over the place”.</li>
    <li><b>Familiar shift times.</b> How many of a design’s times somebody already works today. A rough guide to what there is to learn, not to what staff will accept.</li>
    <li><b>Following the trains.</b> How closely the floor’s staffing follows the December 2026 timetable, hour by hour. A guide, and one way of measuring it among several.</li>
  </ul>

  <h2>Still to settle</h2>
  <ol class="open">
    <li><b>The source of the ${MAX_CONSECUTIVE_WORKED_DAYS}-day limit.</b> Somebody confirms where it is written down.</li>
    <li>${(() => { const c = live.filter(r => r.confirm), n = c.length, codes = andList(c.map(r => r.code === 'MRSF' ? 'MRSF 7×8h' : r.code));
      // Settled 28 Sep 2026 against ORR's Managing rail staff fatigue (Aug 2024): only FF19 keeps the flag, because
      // its reading (a rest day resets it) is the owner's, and ORR's wording does not settle whether a rest day breaks the
      // succession (external audit, 30 Sep 2026) — say what is open, not which way it leans.
      return `<b>${['No','One','Two','Three','Four','Five','Six'][n] ?? n} fatigue definition${n === 1 ? '' : 's'} to confirm.</b> ${n ? `${codes} ${n === 1 ? 'is' : 'are'} counted on a reading an assessing manager should confirm${c.some(r => r.code === 'FF19') ? ': FF19 treats a rest day as time to adjust; the ORR (7.71) does not say whether a rest day breaks a run of successive start times — if it does not, every link has it' : ''}.` : 'Every factor is counted on the ORR’s own reading.'}`; })()}</li>
  </ol>


  <div class="callout" style="margin-top:2px;padding-top:4px;padding-bottom:4px"><b>Changing a rule.</b> Every proposal sheet is checked against this set by the same code. Change a rule and every sheet and this page are re-rendered together, so no sheet is ever judged against an older version of it.</div>

  <div class="foot"><span>Page 2 of 2 — Flexible rules, fatigue factors, preferences and open questions</span><span><b>December 2026 rules</b> · Marylebone Roster — Link Designer</span></div>
</section>
</body></html>`;

const htmlOut = fileURLToPath(new URL('December-2026-Rules.html', import.meta.url));
// a label never ends on a lone word: the last space of a plain-text cell becomes a no-break space; and a clock range is one
// unit, as on the proposal sheets (plain.mjs, which says why it is a span): text only, never in the stylesheet or title
const tidy = h => h.replace(/<td>([^<]{24,})<\/td>/g, (m, t) => `<td>${t.replace(/ (\S+)$/, '\u00a0$1')}</td>`)
    .replace(/(<style[\s\S]*?<\/style>|<title>[\s\S]*?<\/title>)|(?<=>)([^<]+)(?=<)/g, (m, keep, txt) => keep ?? txt.replace(/\b\d\d:\d\d–\d\d:\d\d\b/g, '<span class="rng">$&</span>')   // the brackets looked at, not taken: plain.mjs says why
      // and a hyphenated word, and the list of cover-week gaps, are one unit each (pack polish regression check, 1 Nov): the
      // narrower middle column broke "rest- / day working", "ticket- / office" and "(gaps of 5, / 5, 5, 5, 6)"
      .replace(/(?<![\w-])[A-Za-z0-9]+(?:-[A-Za-z]+)+(?![\w-])/g, '<span class="rng">$&</span>').replace(/\(gaps of [^)]*\)/g, '<span class="rng">$&</span>'));
writeFileSync(htmlOut, longDates(tidy(html)));
const b = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {}); const pg = await b.newPage();
await pg.goto('file://' + htmlOut); await pg.evaluate(() => document.fonts.ready);
// THE PAGE IS A FIXED HEIGHT, so content that does not fit is HIDDEN, not pushed onto another page — a row added on
// 5 Oct 2026 silently hid the choice guide's last row and the closing paragraph. Refuse to print a page that overflows.
// Measured at the PRINT width (A4 less the 11 mm side margins, 711 px) under print media: at screen width the text
// wraps less and an over-full page looks fine, which is how the first version of this guard passed a broken page.
{ await pg.emulateMedia({ media: 'print' }); await pg.setViewportSize({ width: 711, height: 1100 });
  const over = await pg.evaluate(() => [...document.querySelectorAll('.page')].map((p, i) => { const foot = p.querySelector('.foot');
    const lim = foot ? foot.getBoundingClientRect().top : p.getBoundingClientRect().bottom;
    const low = Math.max(...[...p.children].filter(c => c !== foot).map(c => c.getBoundingClientRect().bottom));
    return [i + 1, Math.round(Math.max(low - lim, p.scrollHeight - p.clientHeight, p.scrollWidth - p.clientWidth))]; }).filter(([, d]) => d > 1));   // and nothing wider than the page (pack polish)
  if (over.length) throw new Error(`content runs into the footer or off the page (page, px): ${JSON.stringify(over)}`); }
await pg.pdf({ path: OUT, format: 'A4', printBackground: true, preferCSSPageSize: true });
await b.close();
console.log('wrote', OUT);
