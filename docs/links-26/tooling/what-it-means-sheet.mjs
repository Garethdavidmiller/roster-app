// WHAT IT MEANS IF YOU… (1 Nov 2026, owner: "make all three changes" — the third being a one-page sheet that answers the
// question colleagues actually ask: not "which link is best" but "what does it mean for ME?"). Six ways people work the
// roster today, each answered with the figures, today against the three shortlisted links, and then what every one of them
// gains whichever they are.
//
// THE FIGURES ARE what-it-means-data.mjs (since 2 Nov 2026), which the New link page's generator reads too; this file
// only lays them out and prints them. What every figure is, where it comes from and what the pay assumes: that file's header.
// Run it AFTER deck-polish.py, which writes the decks the data module reads back, and BEFORE pack.py.
//
//   node docs/links-26/tooling/what-it-means-sheet.mjs   → docs/links-26/links-26-what-it-means.pdf
import './record.mjs';   // FIRST: the pack is a record, so this script stops here
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const { chromium } = await import('../../../node_modules/playwright/index.mjs');   // at the call, so the stop above it says its piece where nothing is installed
import { GROUPS, TC, C, RATE, sundayLoss, noOt, lo, hi, isBest, tidyText } from './what-it-means-data.mjs';
import { longDates } from './link.mjs';
import { sheetFiles } from '../../../scripts/app-pages.mjs';   // shared.css is seven files (STYLESHEET_PARTS)

const ROOT = new URL('../../../', import.meta.url).href.replace(/\/$/, '');
const OUT = fileURLToPath(new URL('../links-26-what-it-means.pdf', import.meta.url));
const PREPARED = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const cell = (r, i) => isBest(r, i) ? `<b class="best">${r.cells[i].text}</b>` : r.cells[i].text;
const body = GROUPS.map(g => `<tbody><tr class="band"><td colspan="5"><span class="who">${g.who}</span><span class="gist">${esc(g.gist)}</span></td></tr>
${g.rows.map(r => `<tr class="r"><td>${esc(r.label)}${r.note ? `<span class="nt">${esc(r.note)}</span>` : ''}</td>${r.cells.map((_, i) => `<td class="num${i === 0 ? ' today' : ''}">${cell(r, i)}</td>`).join('')}</tr>`).join('\n')}</tbody>`).join('\n');

const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><title>What it means if you… — the new CEA link shortlist</title>
${sheetFiles('shared.css').map(f => `<link rel="stylesheet" href="${ROOT}/${f}">`).join('')}
<style>
@page { size: A4; margin: 11mm 11mm 13mm; }
html, body { background: white !important; color: var(--text-dark); padding: 0 !important; margin: 0; font-family: var(--font-sans); font-size: 11.1px; line-height: 1.38; }
.page { position: relative; height: 273mm; box-sizing: border-box; padding-bottom: 14px; }
.mast { background: var(--primary-blue); color: white; padding: 12px 20px 11px; border-bottom: 4px solid var(--accent-gold); border-radius: var(--radius); display: flex; gap: 16px; align-items: center; }
.mast img { width: 44px; height: 44px; border-radius: 10px; }
.mast .eyebrow { color: var(--accent-gold); font-size: 10px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; }
.mast h1 { margin: 2px 0; font-size: 22px; font-weight: 800; color: white; letter-spacing: -.2px; }
.mast .sub { color: rgba(255,255,255,.78); font-size: 11.5px; text-wrap: balance; }
.mast .meta { color: rgba(255,255,255,.55); font-size: 9.5px; margin-top: 4px; }
p { margin: 3px 0 6px; } .lead { font-size: 11.2px; margin: 7px 0 5px; }
table.t { border-collapse: collapse; width: 100%; font-size: 10.2px; line-height: 1.32; }
/* 8 Nov 2026: the earlies band's 06:20 row (owner: "Most colleagues prefer the opening shifts, but not all") ran 13px into the
   footer; a quarter-pixel under each row, a pixel above each band and 3px above the notes made the room, type and floor unchanged */
table.t th, table.t td { padding: 1px 7px 1.25px; border-bottom: 1px solid var(--border-light); text-align: left; vertical-align: top; }
table.t th { background: var(--surface-sunken); color: var(--text-mid); font-size: 9.2px; text-transform: uppercase; letter-spacing: .3px; }
table.t th.num, table.t td.num { text-align: center; font-variant-numeric: tabular-nums; white-space: nowrap; width: 14%; } table.t th:first-child { width: 44%; }
table.t td.today { color: var(--text-light); }
/* bold navy, not green: green says better than today everywhere else in the pack, and the best of three can be worse
   than today (whole-pack polish, 9 Nov 2026) */
table.t .best { font-weight: 800; color: var(--primary-blue); }
table.t tr.r:nth-child(odd) td { background: color-mix(in srgb, var(--surface-sunken) 55%, white); }
table.t .nt { display: block; color: var(--text-mid); font-size: 8.6px; line-height: 1.25; }
/* each kind of colleague: the sentence the page title starts, finished, and what it comes to — in short */
table.t tr.band td { border-bottom: 1.5px solid var(--primary-blue); padding: 5px 7px 2.5px; background: white; }
table.t tbody:first-of-type tr.band td { padding-top: 4px; }
table.t tr.band .who { display: block; font-size: 14px; font-weight: 800; color: var(--primary-blue); }   /* the family's section-heading size */
table.t tr.band .gist { display: block; font-size: 10.4px; color: var(--text-dark); line-height: 1.36; }
.notes { margin-top: 5px; color: var(--text-mid); font-size: 8.6px; line-height: 1.36; display: flex; gap: 22px; } .notes > p { flex: 1; margin: 0; }   /* two columns set by hand, broken between sentences: CSS columns split a note mid-sentence (the looks review: "…a quarter | (“Overtime 1.25”…"), and unsplittable notes left one column 40px taller */
.notes b { color: var(--text-dark); }
.foot { position: absolute; bottom: 0; left: 0; right: 0; display: flex; justify-content: space-between; gap: 16px; font-size: 8.5px; color: var(--text-light); border-top: 1px solid var(--border-light); padding-top: 4px; }
.foot b { color: var(--primary-blue); } .nw { white-space: nowrap; }
* { text-wrap: pretty; } h1 { text-wrap: balance; }
</style></head><body>
<section class="page">
  <div class="mast"><img src="${ROOT}/icon-192.png" alt=""><div><div class="eyebrow">Marylebone Roster · Link Designer · What it means if you…</div><h1>What it means if you…</h1>
  <div class="sub">What each shortlisted link would mean for six ways of working</div>
  <div class="meta">Prepared ${PREPARED} · every figure is computed from the rotas</div></div></div>
  <p class="lead">One person, a year, cover weeks aside. Earlies and lates are counted Monday to Saturday, as Sunday is overtime. Pounds are gross, at the CEA rate of £${RATE.toFixed(2)}; the Pay Calculator in the app estimates a payslip. <b class="best">Bold</b> marks the best of the three for that person.</p>
  <table class="t"><thead><tr><th>If you…</th><th class="num">Today</th>${C.map(c => `<th class="num">${c.name}</th>`).join('')}</tr></thead>
${body}
  </table>
  <div class="notes"><p><b>How these are worked out.</b> Over 52 weeks, two turns of a 26-week link, so a design’s figures are everyone’s; today’s, on 20 weeks, are averages. An early starts before 11:00, a late at 11:00 or after. A swap is counted on the same day: each early against that day’s average late, and each 13:35 or 13:45 early — the only earlies that finish before 14:00 — swapped for that day’s longest late. That is the most these particular short-early swaps could make, not a forecast: it assumes a partner for every swap, and the extra time paid at time and a quarter (“Overtime 1.25” on a payslip).</p><p>The swap rows are not ranked: which link suits a swapper depends on which swaps they make. Nor are the no-overtime rows: the three are within one Saturday duty’s hours a year. Nor are the Sunday rows: where a link pays a Sunday worker more, it is for more weekend hours at work, which suits one person and not another. The average late includes the closers. The Sunday figure is to £50; the others are to £10. Leave: a working day Monday to Saturday costs a day’s leave, a rest day or a Sunday none. “Up to” is the worst place a cover week’s duties could fall. Fatigue warnings are reported against the ORR’s good-practice list, never as pass or fail.</p></div>
  <div class="foot"><span>Page 1 of 1 — Six ways of working</span><span><b>What it means if you…</b> · ${C.map(c => `<span class="nw">${esc(c.name)}</span>`).join(', ').replace(/, ([^,]*)$/, ' and $1')} · Marylebone Roster — Link Designer</span></div>
</section>
</body></html>`;
// a figure keeps what it belongs to, as on the other sheets (tidyText, in the data module)
// and a hyphen that hangs a word over ("three- and four-day") never ends a line, as it did on this sheet (whole-pack polish,
// 9 Nov 2026); a word joiner and a no-break space, sheet-local, since tidyText also feeds the New link page
const tidy = h => h.replace(/(<style[\s\S]*?<\/style>|<title>[\s\S]*?<\/title>)|(?<=>)([^<]+)(?=<)/g, (mm, keep, txt) => keep ?? tidyText(txt)
  .replace(/\b(two|three|four|five)- and\b/g, '$1-\u2060\u00a0and'));
const htmlOut = fileURLToPath(new URL('links-26-what-it-means.html', import.meta.url)); writeFileSync(htmlOut, longDates(tidy(html)));   // beside the tooling, gitignored
const b = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM } : {}); const pg = await b.newPage();
await pg.goto('file://' + htmlOut); await pg.evaluate(() => document.fonts.ready);
// THE PAGE IS A FIXED HEIGHT, so content that does not fit would be HIDDEN under the footer: refuse to print it. Measured at
// the PRINT width under print media, as the shortlist sheet measures (its first guard measured the screen and passed a
// broken page)
{ await pg.emulateMedia({ media: 'print' }); await pg.setViewportSize({ width: 711, height: 1100 });
  const over = await pg.evaluate(() => { const p = document.querySelector('.page'), foot = p.querySelector('.foot'), lim = foot.getBoundingClientRect().top;
    const low = Math.max(...[...p.children].filter(c => c !== foot).map(c => c.getBoundingClientRect().bottom));
    return Math.round(Math.max(low - lim, p.scrollHeight - p.clientHeight, p.scrollWidth - p.clientWidth)); });
  if (over > 1) throw new Error(`content runs into the footer or off the page by ${over}px`);
  const room = await pg.evaluate(() => { const p = document.querySelector('.page'), foot = p.querySelector('.foot');
    return Math.round(foot.getBoundingClientRect().top - Math.max(...[...p.children].filter(c => c !== foot).map(c => c.getBoundingClientRect().bottom))); });
  const apart = await pg.evaluate(() => { const [a, b] = document.querySelector('.foot').children; const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    return Math.abs(ra.top - rb.top) > 2 ? 99 : Math.round(rb.left - ra.right); });   // on two lines is fine; side by side they need a gap
  if (apart < 12) throw new Error(`the footer's two halves are ${apart}px apart and read as one line`);
  console.log(`room above the footer: ${room}px; footer halves ${apart}px apart`); }
await pg.pdf({ path: OUT, format: 'A4', printBackground: true, preferCSSPageSize: true });
await b.close();
console.log(`wrote links-26-what-it-means.pdf — ${GROUPS.length} groups, ${GROUPS.reduce((n, g) => n + g.rows.length, 0)} rows; Sundays £${lo(sundayLoss)}–£${hi(sundayLoss)} less, no overtime £${lo(noOt)}–£${hi(noOt)} more, swaps £${TC.swapPounds} today against ${C.map(c => `£${c.swapPounds}`).join(' / ')}`);
