import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
// Pictures go to ./out/ (gitignored): they show colleagues' names beside their shifts.
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const CSS = ['livery-month.css', 'livery-craft.css', 'livery-team.css'].map(f => readFileSync(new URL('./' + f, import.meta.url), 'utf8')).join('\n');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const EXAMPLES = { 22: ['night-shift', 'badge-night', '🦉', 'Night', '22:00-06:30'], 23: ['al-day', 'badge-al', '🏖️', 'AL'], 24: ['al-day', 'badge-al', '🏖️', 'AL'],
  25: ['rdw-day', 'badge-rdw', '💼', 'RDW', '06:20-14:50'], 26: ['sick-day', 'badge-sick', '🪑', 'Absent'], 27: ['other-day', 'badge-other', '🏷️', 'Train'] };
async function boot(page, w) {
  await page.setViewportSize({ width: w, height: 844 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await page.route('**/__mock-ab.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS }));
  await suppressCalendarNotices(page);
  await page.addInitScript(() => { try { localStorage.setItem('myb_notif_prompt_done', '1'); } catch {} });
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto('/'); await page.waitForSelector('.shift-badge'); await page.waitForTimeout(1000);
  await page.evaluate((EX) => {
    for (const c of document.querySelectorAll('.calendar-day:not(.other-month)')) {
      const d = +c.querySelector('.day-number').textContent; const ex = EX[d]; if (!ex) continue;
      c.className = c.className.replace(/\b(spare-day|rest-day|early-shift|late-shift)\b/g, '') + ' ' + ex[0];
      const b = c.querySelector('.shift-badge'); b.className = 'shift-badge ' + ex[1]; b.innerHTML = `<span aria-hidden="true">${ex[2]}</span><span>${ex[3]}</span>`;
      c.querySelector('.shift-time')?.remove();
      if (ex[4]) { const t = document.createElement('div'); t.className = 'shift-time'; t.innerHTML = ex[4].replace('-', '-<wbr>'); c.append(t); }
    }
  }, EXAMPLES);
}
async function dress(page) {
  await page.evaluate(() => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__mock-ab.css'; document.head.append(l); document.body.classList.add('shiftfill', 'craft', 'team2'); });
  await page.evaluate(() => {
    for (const c of document.querySelectorAll('.calendar-day:not(.other-month)')) {
      if (c.querySelector('.sf-body')) continue;
      const b = c.querySelector('.shift-badge'); if (!b) continue;
      const [glyph, word] = [...b.querySelectorAll('span')].map(s => s.textContent);
      const g = document.createElement('span'); g.className = 'sf-glyph'; g.setAttribute('aria-hidden', 'true'); g.textContent = glyph;
      const body = document.createElement('div'); body.className = 'sf-body';
      const t = c.querySelector('.shift-time')?.textContent.replace(/\s/g, '');
      if (t && /^\d\d:\d\d-\d\d:\d\d$/.test(t)) { const [s, e] = t.split('-'); body.innerHTML = `<span class="sf-start">${s}</span><span class="sf-end">${e}</span>`; }
      else if (!c.classList.contains('rest-day')) body.innerHTML = `<span class="sf-word">${word}</span>`;
      if (!c.classList.contains('rest-day')) c.append(g);
      const marks = JSON.parse(c.dataset.detailMarkers || '[]').filter(m => m.label !== 'Today').map(m => m.icon).join('');
      if (marks) { const m = document.createElement('span'); m.className = 'sf-mark'; m.setAttribute('aria-hidden', 'true'); m.textContent = marks; c.querySelector('.day-number').append(m); }
      c.append(body);
    }
  });
  await page.waitForTimeout(600);
}
function teamTiles(page) {
  return page.evaluate(() => {
    for (const td of document.querySelectorAll('.team-table td.tv-cell')) {
      const t = td.textContent.trim(); const m = t.match(/(\d\d:\d\d)-(\d\d:\d\d)/);
      if (m) td.innerHTML = `<span class="tt"><span class="tf-start">${m[1]}</span><span class="tf-end">${m[2]}</span></span>`;
      else if (t === '–' || t === '') td.innerHTML = '<span class="tt"></span>';
      else td.innerHTML = `<span class="tt"><span class="tf-word">${t.replace(/^\S+\s/, '')}</span></span>`;
    }
    document.querySelector('.team-table-wrap').scrollLeft = 0;
  });
}
// The MEASUREMENTS the README's analysis quotes: every text-on-fill pair's contrast, read off the page's own
// tokens (a canvas resolves oklch/color-mix to sRGB), and the month card's height before and after.
test('measure', async ({ page }) => {
  await boot(page, 375);
  const before = await page.evaluate(() => Math.round(document.querySelector('.calendar-container').getBoundingClientRect().height));
  await dress(page);
  const after = await page.evaluate(() => Math.round(document.querySelector('.calendar-container').getBoundingClientRect().height));
  const pairs = await page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const probe = document.createElement('div'); document.body.append(probe);
    const rgb = (css) => { probe.style.color = css; const c = getComputedStyle(probe).color; cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => { const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
    const solid = { Early: ['var(--orange)', 'var(--primary-blue)'], Late: ['var(--blue-sky)', 'white'], Night: ['var(--night)', 'white'], Spare: ['var(--purple)', 'white'],
      RDW: ['var(--rdw)', 'white'], AL: ['var(--al)', 'white'], Absent: ['var(--absence)', 'white'], Other: ['var(--other)', 'white'] };
    const out = {};
    for (const [k, [bg, fg]] of Object.entries(solid)) out['month ' + k] = ratio(bg, fg);
    for (const [k, [bg]] of Object.entries(solid)) { const tint = `color-mix(in srgb, ${bg} 16%, white)`; out['team ' + k + ' start'] = ratio(tint, 'var(--primary-blue)'); out['team ' + k + ' finish'] = ratio(tint, 'var(--text-mid)'); }
    out['today pill'] = ratio('var(--primary-blue)', 'var(--accent-gold)');
    out['week eyebrow'] = ratio('var(--surface)', 'var(--gold-text)');
    return out;
  });
  writeFileSync(OUT + 'measurements.json', JSON.stringify({ monthCardHeight: { before, after }, contrast: pairs }, null, 1));
  console.log('MEASURE', JSON.stringify({ before, after })); console.log('CONTRAST', JSON.stringify(pairs));
});
for (const w of [375]) for (const mode of ['today', 'ab']) {
  test(`month ${mode} ${w}`, async ({ page }) => {
    await boot(page, w); if (mode === 'ab') await dress(page);
    await page.screenshot({ path: `${OUT}ab-month-${mode}-${w}.png`, fullPage: true });
  });
  test(`team ${mode} ${w}`, async ({ page }) => {
    await boot(page, w); if (mode === 'ab') await dress(page);
    await page.getByRole('button', { name: /Team/ }).first().click(); await page.waitForSelector('.team-table'); await page.waitForTimeout(1200);
    if (mode === 'ab') { await teamTiles(page); await page.waitForTimeout(400); }
    const m = await page.evaluate(() => { const w = document.querySelector('.team-table-wrap'); const r = [...document.querySelectorAll('.team-table tbody tr')]; return { overflow: w.scrollWidth - w.clientWidth, perRow: ((r[r.length-1].getBoundingClientRect().bottom - r[0].getBoundingClientRect().top) / r.length).toFixed(1) }; });
    console.log('TEAM', mode, w, JSON.stringify(m));
    await page.screenshot({ path: `${OUT}ab-team-${mode}-${w}.png` });
  });
}
