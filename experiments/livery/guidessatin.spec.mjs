// THE GUIDES AND THE GLOSSARY, today's and Satin's. Writes out/guide-<page>-<part>-<mode>.png.
// The guides load none of the app's stylesheets (guide-shell.css alone), so Satin's guide recipe is its own file,
// design/satin/guide/screen.css, under body.satinguide — built from the same values (paper, the 24px sheet, 18px titles,
// the quiet line, tiles, chips) so a guide reads as part of the app. The glossary is the drawer's Reference → Glossary
// panel (tips-lightbox.js), on the Calendar.
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });

const GUIDES = ['staff-guide', 'paycalc-guide', 'railcard-guide', 'rangers-guide', 'fip-guide'];
for (const g of GUIDES) for (const mode of ['current', 'satin']) test(`guide ${g} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: Number(process.env.SATIN_VH || 812) });
  await page.route('**/__g.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: read('../../design/satin/guide/screen.css') }));
  await page.goto(`/${g}.html`); await page.waitForTimeout(900);
  if (mode === 'satin') await page.evaluate(() => new Promise(done => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/__g.css'; l.onload = done; document.head.append(l);
    document.body.classList.add('satinguide');
    // THE MASTHEAD AND THE DOOR, as a build writes them (every other Satin page has both): the pinned bar is the
    // app's masthead — back, the app's tile and name in two weights, and the guide's own tile ringed in gold
    // (where you are); the guide's title moves into the sheet as its head — its tile, the title at 20px, the
    // question it answers (the menu's own line for it, NAV_GUIDES `sub`), and PDF as a quiet circle.
    const QUESTION = { 'staff-guide': 'Using the app, and recording leave and absence', 'paycalc-guide': 'Estimating your take-home, and your payslip lines',
      'railcard-guide': 'Which railcard gives what discount', 'rangers-guide': 'Checking area tickets at Marylebone', 'fip-guide': 'Free and discounted travel in Europe' };
    const page = location.pathname.split('/').pop().replace('.html', '');
    const hdr = document.querySelector('.page-header'), back = hdr.querySelector('.btn-back'), h1 = hdr.querySelector('h1'), pdf = hdr.querySelector('.btn-pdf');
    const em = h1.querySelector('[aria-hidden]'); const glyph = em ? em.textContent.trim() : '📘'; em?.remove(); h1.textContent = h1.textContent.trim();
    back.textContent = '‹';
    const brand = Object.assign(document.createElement('div'), { className: 'sp-gbrand',
      innerHTML: '<img src="./icon-192.png" alt=""><span class="sp-gname"><span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span></span>' });
    const here = Object.assign(document.createElement('span'), { className: 'sp-ghere', textContent: glyph }); here.setAttribute('aria-hidden', 'true');
    hdr.replaceChildren(back, brand, here);
    const door = Object.assign(document.createElement('div'), { className: 'sp-gdoor' });
    const tile = Object.assign(document.createElement('span'), { className: 'sp-gtile', textContent: glyph }); tile.setAttribute('aria-hidden', 'true');
    const words = document.createElement('div'); words.append(h1, Object.assign(document.createElement('p'), { className: 'sp-gq', textContent: QUESTION[page] || '' }));
    pdf.textContent = '⤓'; door.append(tile, words, pdf);
    hdr.after(door);
    const bar = document.querySelector('.chip-bar'); if (bar) bar.style.top = hdr.offsetHeight + 'px';
  }));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}guide-${g}-top-${mode}.png` });
  // Further down: the first section's middle, where its cards and tables are.
  await page.evaluate(() => window.scrollTo(0, Math.min(document.documentElement.scrollHeight - innerHeight, innerHeight * 1.6)));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}guide-${g}-mid-${mode}.png` });
  if (process.env.G_DUMP) console.log('DUMP', g, await page.evaluate(q => [...document.querySelectorAll(q)].map(e => e.outerHTML.replace(/\s+/g, ' ').slice(0, 600)).join('\n---\n').slice(0, 4000), process.env.G_DUMP));
  await satinChecks(page, `${mode}-guide-${g}`);
});
