// SATIN, THE WHOLE CALENDAR PAGE (livery-page-satin.css) beside today's page, on a phone.
// Writes out/satinpage-<width>.png (the whole page) and out/satinpage-fold-375.png (the first screen).
import { test } from '../../e2e/fixtures.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
import { readFileSync, mkdirSync } from 'node:fs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const CSS = readFileSync(new URL('./livery-page-satin.css', import.meta.url), 'utf8');
// The same example days as finishes.spec.mjs, so every kind of day is on the page.
const EXAMPLES = { 22: ['night-shift', 'badge-night', '🦉', 'Night', '22:00-06:30'], 23: ['al-day', 'badge-al', '🏖️', 'AL'], 24: ['al-day', 'badge-al', '🏖️', 'AL'],
  25: ['rdw-day', 'badge-rdw', '💼', 'RDW', '06:20-14:50'], 26: ['sick-day', 'badge-sick', '🪑', 'Absent'], 27: ['other-day', 'badge-other', '🏷️', 'Train'] };
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const width of [375, 320]) for (const mode of ['current', 'satinpage', 'satinbar', 'satinsub']) test(`${mode} ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  await page.route('**/__sp.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS }));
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
  if (mode !== 'current') {
    await page.evaluate((MODE) => {
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__sp.css'; document.head.append(l);
      document.body.classList.add('satinpage');
      if (MODE === 'satinbar' || MODE === 'satinsub') {
        // THE BOTTOM BAR: the real buttons moved (their handlers come with them), Today in the middle.
        document.body.classList.add('spbar');
        const bar = Object.assign(document.createElement('nav'), { className: 'sp-bar' }); bar.setAttribute('aria-label', 'Calendar actions');
        for (const id of ['teamViewBtn', 'alBtn', 'todayBtn', 'adminBtn', 'payBtn']) bar.append(document.getElementById(id));
        document.body.append(bar);
      }
      // WHO + NOW on one row; the month arrows beside the month (a build does this in the renderer).
      if (MODE === 'satinpage') document.getElementById('navRow').append(document.getElementById('todayBtn'));
      // The masthead: the name in two weights, and today's date (a build renders both).
      const h1 = document.querySelector('.header h1'); const icon = h1.querySelector('img');
      h1.replaceChildren(icon, Object.assign(document.createElement('span'), { className: 'sp-brand',
        innerHTML: '<span class="sp-name"><span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span></span>' }));

      const h = document.querySelector('.calendar-header');
      const title = document.createElement('div'); title.className = 'sp-title';
      title.append(...h.querySelectorAll('.month-year, .week-info'));
      const prev = document.getElementById('prevMonth'), next = document.getElementById('nextMonth');
      prev.textContent = '‹'; next.textContent = '›';
      h.replaceChildren(prev, title, next);
      if (MODE === 'satinsub') {
        // The name joins the month's subtitle: "G. Miller ▾ · CEA Weeks 14–18" (a build renders it there).
        document.body.classList.add('spsub');
        const sub = Object.assign(document.createElement('div'), { className: 'sp-sub' });
        const dot = Object.assign(document.createElement('span'), { className: 'sp-dot', textContent: '·' }); dot.setAttribute('aria-hidden', 'true');
        sub.append(document.querySelector('#navRow .control-group--stacked'), dot, title.querySelector('.week-info'));
        title.append(sub);
      }
      // The cells: date + emoji, the word on one line, the times even beneath.
      for (const c of document.querySelectorAll('.calendar-day:not(.other-month)')) {
        const b = c.querySelector('.shift-badge'); if (!b) continue;
        const [glyph, word] = [...b.querySelectorAll('span')].map(s => s.textContent);
        const rest = c.classList.contains('rest-day');
        const body = document.createElement('div'); body.className = 'sf-body';
        const t = c.querySelector('.shift-time')?.textContent.replace(/\s/g, '');
        if (t && /^\d\d:\d\d-\d\d:\d\d$/.test(t)) { const [s, e] = t.split('-'); body.innerHTML = `<span class="sf-kind">${word}</span><span class="sf-start">${s}</span><span class="sf-end">${e}</span>`; }
        else body.innerHTML = `<span class="sf-word">${word}</span>`;
        if (!rest) { const g = document.createElement('span'); g.className = 'sf-glyph'; g.setAttribute('aria-hidden', 'true'); g.textContent = glyph; c.append(g); }
        const marks = JSON.parse(c.dataset.detailMarkers || '[]').filter(m => m.label !== 'Today').map(m => m.icon).join('');
        if (marks) { const m = document.createElement('span'); m.className = 'sf-mark'; m.setAttribute('aria-hidden', 'true'); m.textContent = marks; c.querySelector('.day-number').append(m); }
        c.append(body);
      }
    }, mode);
    await page.waitForTimeout(600);
    // Anything cut off, and the lowest text contrast, read off the page.
    const report = await page.evaluate(() => {
      const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
      const ground = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e).backgroundColor; if (s !== 'rgba(0, 0, 0, 0)' && s !== 'transparent') return s; } return 'white'; };
      const ratio = (el) => { const a = lum(rgb(getComputedStyle(el).color)), b = lum(rgb(ground(el))); const [x, y] = [a, b].sort((p, q) => q - p); return +((x + 0.05) / (y + 0.05)).toFixed(2); };
      const out = {};
      for (const el of document.querySelectorAll('.sf-kind, .sf-word, .sf-start, .day-number, .controls button, .legend-text, .week-info')) {
        if (!el.getBoundingClientRect().height) continue;
        const k = (el.closest('.calendar-day')?.className.match(/\b[a-z]+-(shift|day)\b/)?.[0] || el.id || el.className.split(' ')[0]) + ' ' + el.className.split(' ')[0];
        const r = ratio(el); if (!(k in out) || r < out[k]) out[k] = r;
      }
      const clipped = [...document.querySelectorAll('.sf-body > span, .controls button, .sp-bar button')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > (e.closest('.calendar-day, .controls, .sp-bar').getBoundingClientRect().right + 0.5)).map(e => e.textContent.trim());
      return { lowest: Object.entries(out).sort((a, b) => a[1] - b[1]).slice(0, 5), clipped, pageWidth: document.documentElement.scrollWidth };
    });
    console.log('SP', width, JSON.stringify(report));
  }
  await page.screenshot({ path: `${OUT}satinpage-${mode}-${width}.png`, fullPage: true });
  if (width === 375) await page.screenshot({ path: `${OUT}satinpage-${mode}-fold-375.png` });
});
