// SATIN, THE WHOLE CALENDAR PAGE (design/satin/index/calendar.css) beside today's page, on a phone.
// Writes out/satinpage-<width>.png (the whole page) and out/satinpage-fold-375.png (the first screen).
import { test } from '../../e2e/fixtures.js';
import { openSatinCalendar } from './satin-dress.mjs';
import { readFileSync, mkdirSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const CSS = readFileSync(new URL('../../design/satin/index/calendar.css', import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
for (const width of [375, 320]) for (const mode of ['current', 'satinpage', 'satinbar', 'satinsub', 'satinaway']) test(`${mode} ${width}`, async ({ page }) => {
  await openSatinCalendar(page, { width, mode: mode === 'satinaway' ? 'satinsub' : mode, CSS, away: mode === 'satinaway' });
  if (mode !== 'current') {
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
  if (mode === 'satinsub' || mode === 'current') await satinChecks(page, `${mode === 'current' ? 'current' : 'satin'}-month-${width}`);
  if (width === 375) await page.screenshot({ path: `${OUT}satinpage-${mode}-fold-375.png` });
});
