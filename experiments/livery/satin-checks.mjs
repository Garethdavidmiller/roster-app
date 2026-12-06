// THE SATIN UX CHECKS — run after a Satin screen is dressed and photographed, by any spec that calls
// satinChecks(page, name). Off unless asked:
//   SATIN_CHECK=1      log every control a thumb cannot reliably hit: its HIT AREA (what elementFromPoint
//                      answers with the control, its children and its ::before/::after) measured along both
//                      centre lines, flagged under 44px — the app's own touch standard.
//   SATIN_TEXT=1.3     then scale every font by 1.3, as Android's font size does (e2e/helpers.js scaleText),
//                      photograph out/<name>-text<k>.png and log what breaks: the page scrolling sideways,
//                      text cut by an ellipsis, anything past the screen's right edge.
// Height of the screen (a short phone): SATIN_VH=667, read by the specs that open the page.
import { scaleText } from '../../e2e/helpers.js';
const OUT = new URL('./out/', import.meta.url).pathname;

/** @param {import('@playwright/test').Page} page @param {string} name */
export async function satinChecks(page, name) {
  if (process.env.SATIN_CHECK) {
    const small = await page.evaluate(() => {
      const SEL = 'button, a[href], select:not(.fieldpick-native), input:not([type="hidden"]), [role="button"], [tabindex="0"]';
      const out = [];
      const vw = innerWidth, vh = innerHeight;
      for (const el of document.querySelectorAll(SEL)) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) continue;
        if (getComputedStyle(el).visibility === 'hidden') continue;
        const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
        const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === el || el.contains(e)); };
        if (!hits(cx, cy)) continue;                       // covered (a sheet over it, a bar over it): not reachable here
        const reach = (dx, dy) => { let n = 0; while (n < 60) { const x = cx + dx * (n + 1), y = cy + dy * (n + 1);
          if (x < 0 || y < 0 || x >= vw || y >= vh || !hits(x, y)) break; n++; } return n; };
        const h = reach(0, -1) + reach(0, 1) + 1, w = reach(-1, 0) + reach(1, 0) + 1;
        if (h < 44 || w < 44) {
          const label = (el.getAttribute('aria-label') || el.textContent || el.id || el.className || el.tagName).trim().replace(/\s+/g, ' ').slice(0, 34);
          out.push(`${String(Math.round(w)).padStart(3)}×${String(Math.round(h)).padEnd(3)} ${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} "${label}"`);
        }
      }
      return out;
    });
    console.log(`\nTARGETS ${name}: ${small.length ? small.length + ' under 44px (hit width × height)' : 'all ≥ 44px'}`);
    for (const s of small) console.log('   ' + s);
  }
  if (process.env.SATIN_STYLE) {
    // THE DETAIL AUDIT: every corner a visible painted box wears, every circle's size, every font size — so a
    // stray 9px corner, a 32px circle or a 17px title shows up as data, not as a feeling.
    const audit = await page.evaluate(() => {
      const corners = {}, circles = {}, sizes = {};
      const note = (m, k, el) => { const tag = el.id ? '#' + el.id : '.' + String(el.className).split(' ')[0]; (m[k] ||= new Set()).add(tag); };
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect(); if (!r.width || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
        const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0) continue;
        const painted = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none' || cs.boxShadow !== 'none' || parseFloat(cs.borderTopWidth) > 0;
        const rad = parseFloat(cs.borderTopLeftRadius);
        if (painted && rad > 0) {
          if (rad >= Math.min(r.width, r.height) / 2 - 0.5) { if (Math.abs(r.width - r.height) < 1) note(circles, Math.round(r.width) + 'px', el); }
          else note(corners, Math.round(rad) + 'px', el);
        }
        if ([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) note(sizes, cs.fontSize + '/' + cs.fontWeight, el);
      }
      const show = m => Object.entries(m).sort((a, b) => parseFloat(a[0]) - parseFloat(b[0])).map(([k, v]) => `${k}: ${[...v].slice(0, 6).join(' ')}${v.size > 6 ? ' +' + (v.size - 6) : ''}`);
      return { corners: show(corners), circles: show(circles), sizes: show(sizes) };
    });
    console.log(`STYLE ${name}\n  corners:\n    ${audit.corners.join('\n    ')}\n  circles:\n    ${audit.circles.join('\n    ')}\n  type:\n    ${audit.sizes.join('\n    ')}`);
  }
  if (process.env.SATIN_HEIGHTS) {
    // THE HEIGHT AUDIT: each listed box's height on this screen, so today's and Satin's can be laid side by
    // side (the day sheet's lesson: Satin's first sheets stood taller than today's, and nobody had measured).
    const hs = await page.evaluate(sels => sels.split('|').map(q => {
      const el = [...document.querySelectorAll(q)].find(e => { const r = e.getBoundingClientRect(); return r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
      return [q, el ? Math.round(el.getBoundingClientRect().height) : null];
    }), process.env.SATIN_HEIGHTS);
    console.log('HEIGHTS ' + name + ' ' + JSON.stringify(hs));
  }
  if (process.env.SATIN_EVAL) console.log('EVAL', await page.evaluate(process.env.SATIN_EVAL));
  if (process.env.SATIN_PROBE) console.log('PROBE', await page.evaluate(sels => sels.split(',').map(q => {
    const el = document.querySelector(q); if (!el) return q + ': none'; const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2; const d = (x, y) => { const e = document.elementFromPoint(x, y); return e ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className).split(' ')[0] : 'none'; };
    return `${q} [${Math.round(r.width)}×${Math.round(r.height)}] up:${d(cx, cy - 18)} up21:${d(cx, cy - 21)} down:${d(cx, cy + 18)} down21:${d(cx, cy + 21)} left:${d(cx - 20, cy)} right:${d(cx + 20, cy)} l21:${d(cx - 21.5, cy)} r21:${d(cx + 21.5, cy)}`;
  }).join('\n'), process.env.SATIN_PROBE));
  const k = Number(process.env.SATIN_TEXT || 0);
  if (k) {
    await scaleText(page, k);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}${name}-text${k}.png` });
    const faults = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth, out = [];
      if (document.documentElement.scrollWidth > vw + 1) out.push(`the page scrolls sideways (${document.documentElement.scrollWidth} > ${vw})`);
      for (const el of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(el); const r = el.getBoundingClientRect();
        if (!r.width || cs.visibility === 'hidden' || r.bottom < 0 || r.top > innerHeight) continue;
        if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1 && el.textContent.trim())
          out.push(`cut: "${el.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}" (${el.className || el.tagName})`);
        if (Math.round(r.right) > vw + 1 && cs.position !== 'fixed' && !el.closest('[class*="table-wrap"], .team-table, .carousel-panel, .week-carousel-panel'))
          out.push(`past the edge by ${Math.round(r.right - vw)}px: ${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${el.textContent.trim().slice(0, 24)}"`);
      }
      return [...new Set(out)].slice(0, 20);
    });
    console.log(`TEXT ×${k} ${name}: ${faults.length ? faults.length + ' fault(s)' : 'nothing breaks'}`);
    for (const f of faults) console.log('   ' + f);
  }
}
