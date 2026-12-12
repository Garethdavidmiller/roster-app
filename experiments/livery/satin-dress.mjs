// THE SATIN CALENDAR PAGE, built on the real app for a screenshot: the example days, the stylesheet, and the
// DOM moves a build would make in the renderer. Shared by satinpage.spec.mjs and navpanel.spec.mjs.
// mode: 'current' (the live page, example days only) · 'satinpage' · 'satinbar' · 'satinsub'.
import { readFileSync } from 'node:fs';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices } from '../../e2e/helpers.js';
const EXAMPLES = { 22: ['night-shift', 'badge-night', '🦉', 'Night', '22:00-06:30'], 23: ['al-day', 'badge-al', '🏖️', 'AL'], 24: ['al-day', 'badge-al', '🏖️', 'AL'],
  25: ['rdw-day', 'badge-rdw', '💼', 'RDW', '06:20-14:50'], 26: ['sick-day', 'badge-sick', '🪑', 'Absent'], 27: ['other-day', 'badge-other', '🏷️', 'Train'] };

/** Open the Calendar at `width`, dressed as `mode`, with `CSS` served as the Satin stylesheet. */
export async function openSatinCalendar(page, { width = 375, mode = 'satinsub', CSS = '', away = false } = {}) {
  await page.setViewportSize({ width, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
  // Every pop-up's Satin recipe is shared with Admin (design/satin/shared/overlays.css), after the page's own.
  const OVERLAYS = readFileSync(new URL('../../design/satin/shared/overlays.css', import.meta.url), 'utf8');
  await page.route('**/__sp.css', r => r.fulfill({ status: 200, contentType: 'text/css', body: CSS + '\n' + OVERLAYS }));
  await suppressCalendarNotices(page);
  await page.addInitScript(() => { try { localStorage.setItem('myb_notif_prompt_done', '1'); } catch {} });
  await seedSession(page, 'G. Miller'); await seedMemberSession(page, 'G. Miller'); await seedCalendarMember(page);
  await page.goto('/'); await page.waitForSelector('.shift-badge'); await page.waitForTimeout(1000);
  // AWAY: browse to next month before dressing, to show the page as it is away from today.
  if (away) { await page.click('#nextMonth'); await page.waitForTimeout(700); }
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
        // Under 'satinsub' Today leaves the bar (owner: "the most prominent button despite it probably being
        // the least used"): the bar is four equal buttons, and Today joins the month heading below.
        // Today is a PIN again, first in the row as it is today (owner: "could just be a pin like now").
        const ids = MODE === 'satinsub' ? ['todayBtn', 'teamViewBtn', 'alBtn', 'adminBtn', 'payBtn'] : ['teamViewBtn', 'alBtn', 'todayBtn', 'adminBtn', 'payBtn'];
        for (const id of ids) bar.append(document.getElementById(id));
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
  }
}

/** The DOM a build would write for Satin's pop-ups: a notice's section as a page TILE beside its title, its word
 *  leading the date line; the app's name in two weights in About. */
export async function satinPopupMarkup(page) {
  await page.evaluate(() => {
    for (const head of document.querySelectorAll('.notice-head')) {
      const badge = head.querySelector('.notice-badge'); if (!badge || head.querySelector('.sp-ptile')) continue;
      const [emoji, ...words] = badge.textContent.trim().split(/\s+/);
      const page = (badge.className.match(/notice-badge--(\w+)/) || [])[1] || 'general';
      const tile = Object.assign(document.createElement('span'), { className: 'sp-ptile', textContent: emoji }); tile.dataset.page = page; tile.setAttribute('aria-hidden', 'true');
      head.prepend(tile);
      const date = head.querySelector('.notice-date');
      if (date) date.textContent = `${words.join(' ')} · ${date.textContent.trim()}`;
    }
    const name = document.querySelector('#iconLightboxContent > .lightbox-app-name');
    if (name && !name.querySelector('.sp-w1')) name.innerHTML = '<span class="sp-w1">Marylebone</span> <span class="sp-w2">Roster</span>';
  });
}
