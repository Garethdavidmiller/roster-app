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
  await page.locator('.calendar-container').first().screenshot({ path: `${OUT}finish-${name}.png` });
});
