// THE LINKS SELECTOR, today's and Satin's, in every state. Writes out/sel-<scene>-<mode>.png.
// The page draws its month in the Calendar's own cells (links-selector-render.js, index.css), so Satin's Selector is
// the Satin Calendar's recipe (design/satin/index/calendar.css + the day sheet's + the shared pop-ups) with what only the
// Selector has in design/satin/links-selector/screen.css. The clock is the e2e spec's: before the link starts (27 Nov 2026).
import { test } from '../../e2e/fixtures.js';
import { readFileSync, mkdirSync } from 'node:fs';
import { CONFIG, teamMembers } from '../../roster-data.js';
import { seedSession } from '../../e2e/helpers.js';
import { satinChecks } from './satin-checks.mjs';
const OUT = new URL('./out/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const read = f => readFileSync(new URL('./' + f, import.meta.url), 'utf8');
test.use({ deviceScaleFactor: 3, hasTouch: true, isMobile: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
const BILINGUAL = teamMembers.find(m => m.bilingualContract && !m.hidden && !CONFIG.ADMIN_NAMES.includes(m.name))?.name;

const SCENES = {
  'month-start':  { q: '?proposal=LC-26-T10&line=7' },
  'month':        { q: '?proposal=LC-26-T10&line=7&month=2027-03', full: true },
  'december':     { q: '?proposal=MB-26-V6&line=1&month=2027-12' },
  'year':         { q: '?proposal=LC-26-T10&line=7&view=year&month=2027-03', full: true },
  'compare':      { q: '?proposal=MB-26-V6&line=5&view=compare&month=2027-03', full: true },
  'mine':         { q: '?proposal=MG-26-T8&line=4&view=mine&month=2027-03', full: true },
  'day':          { q: '?proposal=MB-26-V6&line=2&month=2027-03', act: p => p.locator('.calendar-day[role="button"]').nth(9).click() },
  'month-jump':   { q: '?proposal=MB-26-V6&line=3', act: p => p.locator('.month-year').click() },
  'proposal-pick':{ q: '?proposal=MB-26-V6&line=3', act: p => p.locator('#selectorProposalTrigger, #selectorProposal').first().click() },
  'week-pick':    { q: '?proposal=MB-26-V6&line=3', act: p => p.locator('#selectorLineTrigger, #selectorLine').first().click() },
  'welcome':      { q: '?proposal=MB-26-V6&line=3', firstVisit: true },
  'tips':         { q: '?proposal=MB-26-V6&line=3', act: p => p.locator('#selectorNoteBox .btn-card-tips').click() },
  'bad-link':     { q: '?proposal=XX-99&line=4' },
  'not-for-you':  { q: '', who: BILINGUAL },
};

/** The DOM a build would write for Satin's Selector (the renderer and links-selector.html), done here for a photograph.
 *  Every control is the real one, moved with its handlers; nothing is re-implemented. */
function dressSelector() {
  const $ = id => document.getElementById(id);
  document.body.classList.add('satinadmin', 'satinpage', 'spbar', 'satinsel', 'satinday', 'satinnav', 'satinteam');
  // THE MASTHEAD: the app's name in two weights (as every Satin page).
  const h1 = document.querySelector('.app-header h1');
  if (h1) h1.innerHTML = '<span class="sp-w1">Marylebone</span><span class="sp-w2">Roster</span>';
  // A refusal page has no controls: its card takes the door head, the page's own tile.
  const role = document.querySelector('.role-card:not(.hidden)');
  if (role && !role.querySelector('.sp-door-head')) {
    const tile = Object.assign(document.createElement('span'), { className: 'sp-ptile', textContent: '🗓️' });
    tile.dataset.page = 'selector'; tile.setAttribute('aria-hidden', 'true');
    const head = Object.assign(document.createElement('div'), { className: 'sp-door-head' });
    role.querySelector('.role-card-icon')?.remove();
    head.append(tile, role.querySelector('.role-card-title')); role.prepend(head);
  }
  const controls = $('selectorControls'); if (!controls || controls.hidden || !$('prevMonth')) return;
  // THE CHOICE: the proposal and the week you start on, one pair under the note, their labels shown (today's words).
  const container = document.querySelector('.container');
  const note = $('selectorNoteBox'), linkNote = $('selectorLinkNote');
  container.insertBefore(note, controls); container.insertBefore(linkNote, controls);
  const prev = $('prevMonth'), next = $('nextMonth'), start = $('selectorStartBtn');
  prev.textContent = '‹'; next.textContent = '›';
  const pair = Object.assign(document.createElement('div'), { className: 'sp-choice' });
  for (const g of controls.querySelectorAll('.control-group--stacked')) { g.querySelector('label')?.classList.remove('visually-hidden'); pair.append(g); }
  pair.querySelectorAll('label')[1].textContent = 'You start on';
  const viewBtns = Object.fromEntries(['selectorViewMonth', 'selectorViewYear', 'selectorViewCompare', 'selectorViewMine'].map(id => [id, $(id)]));
  controls.replaceChildren(pair);
  // THE NOTE: its first words are its title; the link onward a row with its page's tile.
  const onward = $('selectorOnward');
  if (onward && !onward.querySelector('.sp-ptile')) {
    const ico = onward.querySelector('.selector-onward-icon'); ico.classList.add('sp-ptile'); ico.dataset.page = 'newlink';
  }
  // THE BAR: Start (the link's first week — an act) and the four views (a choice), each a tile and a word.
  const bar = Object.assign(document.createElement('nav'), { className: 'sp-bar sp-selbar' }); bar.setAttribute('aria-label', 'Links Selector views');
  const VIEWS = { selectorViewMonth: ['📅', 'Month'], selectorViewYear: ['🗓️', 'Year'], selectorViewCompare: ['⚖️', 'Compare'], selectorViewMine: ['👤', 'With mine'] };
  // Start is not "now", so it leaves the gold Today button's class (gold = now) and takes a neutral tile.
  start.firstElementChild.textContent = '🚩'; start.firstElementChild.className = 'btn-ico'; start.classList.replace('today-btn', 'sp-start');
  bar.append(start);
  for (const [id, [ico, word]] of Object.entries(VIEWS)) {
    const b = viewBtns[id]; b.setAttribute('aria-label', b.textContent.trim());
    b.innerHTML = `<span class="btn-ico" aria-hidden="true">${ico}</span><span aria-hidden="true">${word}</span>`; bar.append(b);
  }
  document.body.append(bar);
  // ONE SHEET: everything you read, between the masthead and the bar.
  const sheet = Object.assign(document.createElement('div'), { className: 'sp-sheet' });
  container.insertBefore(sheet, note);
  sheet.append(note, linkNote, controls, $('calendarDisplay'), $('calendarLegend'));
  // THE MONTH (and the year, and the table): re-dressed after every render, as the renderer would write it.
  const display = $('calendarDisplay');
  const dress = () => {
    const c = display.querySelector('.calendar-container'); if (!c) return;
    const h = c.querySelector(':scope > .calendar-header');
    if (h && !h.querySelector('.sp-title')) {
      const title = Object.assign(document.createElement('div'), { className: 'sp-title' });
      title.append(...h.querySelectorAll('.month-year, .week-info, .yr-title'));
      h.replaceChildren(prev, title, next);
    }
    for (const cell of c.querySelectorAll('.calendar-day:not(.other-month):not(.selector-blank)')) {
      if (cell.querySelector('.sf-body')) continue;
      const b = cell.querySelector('.shift-badge'); if (!b) continue;
      const [glyph, word] = [...b.querySelectorAll('span')].map(s => s.textContent);
      const body = document.createElement('div'); body.className = 'sf-body';
      const t = cell.querySelector('.shift-time')?.textContent.replace(/\s/g, '');
      if (t && /^\d\d:\d\d-\d\d:\d\d$/.test(t)) { const [s, e] = t.split('-'); body.innerHTML = `<span class="sf-kind">${word}</span><span class="sf-start">${s}</span><span class="sf-end">${e}</span>`; }
      else body.innerHTML = `<span class="sf-word">${word}</span>`;
      if (!cell.classList.contains('rest-day')) { const g = document.createElement('span'); g.className = 'sf-glyph'; g.setAttribute('aria-hidden', 'true'); g.textContent = glyph; cell.append(g); }
      const marks = JSON.parse(cell.dataset.detailMarkers || '[]').filter(m => m.label !== 'Today').map(m => m.icon).join('');
      if (marks) { const m = document.createElement('span'); m.className = 'sf-mark'; m.setAttribute('aria-hidden', 'true'); m.textContent = marks; cell.querySelector('.day-number').append(m); }
      cell.append(body);
    }
    // WHAT IT ADDS UP TO: each count a figure over its word ("9" / "earlies"), as a build would write it.
    for (const t of c.querySelectorAll('.sel-total > span:last-child:not(.sp-split)')) {
      const m = t.textContent.trim().match(/^(\d+)\s+(.*)$/); if (!m) continue;
      t.classList.add('sp-split'); t.innerHTML = `<b class="sp-n">${m[1]}</b> <span class="sp-l">${m[2]}</span>`;
    }
  };
  dress(); new MutationObserver(dress).observe(display, { childList: true });
}

/** A sheet opened over the page: the day's kind onto the day sheet, from its own words (as daysatin.spec.mjs). */
function dressSheets() {
  const c = document.getElementById('dayDetailContent'); const w = document.getElementById('dayDetailShiftWords')?.textContent || '';
  if (c) c.dataset.kind = /Early/i.test(w) ? 'early' : /Late/i.test(w) ? 'late' : /Night/i.test(w) ? 'night' : /Spare/i.test(w) ? 'spare'
    : /leave/i.test(w) ? 'al' : /Rest/i.test(w) ? 'rest' : 'other';
}

for (const [scene, s] of Object.entries(SCENES)) for (const mode of ['current', 'satin']) test(`sel ${scene} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: Number(process.env.SATIN_VH || 812) });
  await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
  if (!s.firstVisit) await page.addInitScript(() => localStorage.setItem('myb_links_selector_welcome_seen', '1'));
  await seedSession(page, s.who || ADMIN);
  await page.route('**/__sel.css', r => r.fulfill({ status: 200, contentType: 'text/css',
    body: ['../../design/satin/shared/cards.css', '../../design/satin/index/calendar.css', '../../design/satin/index/team.css', '../../design/satin/index/day.css', '../../design/satin/shared/nav.css', '../../design/satin/shared/overlays.css', '../../design/satin/links-selector/screen.css'].map(read).join('\n') }));
  await page.goto('/links-selector.html' + s.q);
  await page.waitForTimeout(1500);
  if (mode === 'satin') { await page.addStyleTag({ url: '/__sel.css' }); await page.evaluate(dressSelector); }
  // A full-page photograph draws a fixed bar where the screen was: it goes to the page's foot instead (the photo only).
  if (mode === 'satin' && s.full) await page.addStyleTag({ content: 'body { position: relative } body.spbar .sp-bar { position: absolute }' });
  await page.waitForTimeout(500);
  if (s.act) { await s.act(page); await page.waitForTimeout(900); if (mode === 'satin') await page.evaluate(dressSheets); await page.waitForTimeout(200); }
  await page.screenshot({ path: `${OUT}sel-${scene}-${mode}.png`, fullPage: !!s.full });
  if (process.env.SEL_DUMP) console.log('DUMP', scene, await page.evaluate(q => document.querySelector(q)?.outerHTML.replace(/\s+/g, ' ').slice(0, 4000), process.env.SEL_DUMP));
  await satinChecks(page, `${mode}-sel-${scene}`);
});
