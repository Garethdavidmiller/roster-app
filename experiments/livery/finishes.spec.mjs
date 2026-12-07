// The three FINISHES of Livery's month, side by side with the current Calendar: Gloss (solid), Satin
// (tinted, words back), Matt (the current cell with only the fixes). Writes out/finish-<name>.png.
import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { readFileSync, mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
const FINISH = {
  current: { css: '', body: [] },
  gloss: { css: read('livery-month.css') + read('livery-craft.css'), body: ['shiftfill', 'craft'], dress: true },
  satin: { css: read('livery-month-satin.css') + read('livery-craft.css'), body: ['satin', 'craft'], dress: true, words: true },
  matt:  { css: read('livery-month-matt.css') + read('livery-craft.css'), body: ['matt', 'craft'] },
  'gloss-even': { css: read('livery-month.css') + read('livery-month-even.css') + read('livery-craft.css'), body: ['shiftfill', 'even', 'craft'], dress: true },
  'gloss-refined': { css: read('livery-month-refined.css') + read('livery-craft.css'), body: ['glossr', 'craft'], dress: true, words: true },
  'gloss-line': { css: read('livery-month.css') + read('livery-month-line.css') + read('livery-craft.css'), body: ['shiftfill', 'line', 'craft'], dress: true, words: true },
  'satin-line': { css: read('livery-month-satin.css') + read('livery-month-line.css') + read('livery-craft.css'), body: ['satin', 'line', 'craft'], dress: true, words: true },
  'satin-even': { css: read('livery-month-satin.css') + read('livery-month-even.css') + read('livery-craft.css'), body: ['satin', 'even', 'craft'], dress: true, words: true },
};
const EXAMPLES = { 22: ['night-shift', 'badge-night', '🦉', 'Night', '22:00-06:30'], 23: ['al-day', 'badge-al', '🏖️', 'AL'], 24: ['al-day', 'badge-al', '🏖️', 'AL'],
  25: ['rdw-day', 'badge-rdw', '💼', 'RDW', '06:20-14:50'], 26: ['sick-day', 'badge-sick', '🪑', 'Absent'], 27: ['other-day', 'badge-other', '🏷️', 'Train'] };
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const [name, f] of Object.entries(FINISH)) test(name, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 844 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await page.route('**/__finish.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: f.css }));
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
  if (f.css) await page.evaluate((cls) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__finish.css'; document.head.append(l); document.body.classList.add(...cls); }, f.body);
  if (f.dress) await page.evaluate((words) => {
    for (const c of document.querySelectorAll('.calendar-day:not(.other-month)')) {
      const b = c.querySelector('.shift-badge'); if (!b) continue;
      const [glyph, word] = [...b.querySelectorAll('span')].map(s => s.textContent);
      const rest = c.classList.contains('rest-day');
      const body = document.createElement('div'); body.className = 'sf-body';
      const t = c.querySelector('.shift-time')?.textContent.replace(/\s/g, '');
      if (t && /^\d\d:\d\d-\d\d:\d\d$/.test(t)) { const [s, e] = t.split('-'); body.innerHTML = (words ? `<span class="sf-kind">${word}</span>` : '') + `<span class="sf-start">${s}</span><span class="sf-end">${e}</span>`; }
      else if (!rest || words) body.innerHTML = `<span class="sf-word">${word}</span>`;
      if (!rest) { const g = document.createElement('span'); g.className = 'sf-glyph'; g.setAttribute('aria-hidden', 'true'); g.textContent = glyph; c.append(g); }
      const marks = JSON.parse(c.dataset.detailMarkers || '[]').filter(m => m.label !== 'Today').map(m => m.icon).join('');
      if (marks) { const m = document.createElement('span'); m.className = 'sf-mark'; m.setAttribute('aria-hidden', 'true'); m.textContent = marks; c.querySelector('.day-number').append(m); }
      c.append(body);
    }
  }, !!f.words);
  await page.waitForTimeout(600);
  const clip = await page.evaluate(() => [...document.querySelectorAll('.sf-body > span')].filter(e => e.scrollWidth > e.closest('.calendar-day').clientWidth || e.getBoundingClientRect().top < e.closest('.calendar-day').getBoundingClientRect().top + 12).map(e => e.textContent));
  console.log('CLIP', name, JSON.stringify(clip));
  // SIZES actually drawn, and CONTRAST of every word on its own cell, read off the page.
  const m = await page.evaluate(() => {
    const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
    const bgOf = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') return s.backgroundColor; if (s.backgroundImage !== 'none' && s.backgroundImage.includes('gradient')) { const m = s.backgroundImage.match(/(oklch|rgb|color)\([^)]*\)/); if (m) return m[0]; } if (s.backgroundColor !== 'rgba(0, 0, 0, 0)' && s.backgroundColor !== 'transparent') return s.backgroundColor; } return 'white'; };
    const ratio = (el) => { const a = lum(rgb(getComputedStyle(el).color)), b = lum(rgb(bgOf(el))); const [x, y] = [a, b].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
    const sizes = {}, worst = {};
    const sel = { date: '.calendar-day:not(.other-month) .day-number', start: '.sf-start', end: '.sf-end', kind: '.sf-kind', word: '.sf-word', badge: '.calendar-day .shift-badge', time: '.calendar-day .shift-time' };
    for (const [k, q] of Object.entries(sel)) {
      const els = [...document.querySelectorAll(q)].filter(e => e.getBoundingClientRect().height > 0);
      if (!els.length) continue;
      sizes[k] = getComputedStyle(els[0]).fontSize + '/' + getComputedStyle(els[0]).fontWeight;
      for (const e of els) { const r = ratio(e); const cls = e.closest('.calendar-day').className.match(/\b[a-z]+-(shift|day)\b/)?.[0] || '?'; const key = k + ' ' + cls; if (!(key in worst) || r < worst[key]) worst[key] = r; }
    }
    const low = Object.entries(worst).sort((a, b) => a[1] - b[1]).slice(0, 4);
    return { sizes, lowest: low };
  });
  console.log('M', name, JSON.stringify(m));
  await page.locator('.calendar-container').first().screenshot({ path: `${OUT}finish-${name}.png` });
  await page.screenshot({ path: `${OUT}full-finish-${name}.png`, fullPage: true });
  // COLOUR BLINDNESS: the same grid through the standard simulation matrices.
  const CVD = { deutan: '0.625 0.375 0 0 0  0.7 0.3 0 0 0  0 0.3 0.7 0 0  0 0 0 1 0', protan: '0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0', tritan: '0.95 0.05 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0' };
  for (const [k, mx] of Object.entries(CVD)) {
    await page.evaluate(([k, mx]) => {
      document.getElementById('cvdsvg')?.remove();
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.id = 'cvdsvg'; s.setAttribute('width', 0); s.setAttribute('height', 0); s.style.position = 'absolute';
      s.innerHTML = `<filter id="cvd"><feColorMatrix type="matrix" values="${mx}"/></filter>`; document.body.append(s);
      document.querySelector('.calendar-container').style.filter = 'url(#cvd)';
    }, [k, mx]);
    await page.waitForTimeout(150);
    await page.locator('.calendar-container').first().screenshot({ path: `${OUT}cvd-${k}-${name}.png` });
  }
  await page.evaluate(() => { document.querySelector('.calendar-container').style.filter = ''; });
});
