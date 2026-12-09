// TEMPORARY — the colour prototype, every other page (owner, 8 Dec 2026: "Prototype all the pages"). Not committed.
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
const OUT = new URL('./out/colour/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const on = p => p.addInitScript(() => { for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_links_selector_welcome_seen', 'myb_links_welcome_seen']) localStorage.setItem(k, '1'); });
const at = async (p, sel, lift = 70) => { await p.evaluate(([s, l]) => { const e = document.querySelector(s); scrollTo(0, e.getBoundingClientRect().top + scrollY - l); }, [sel, lift]); await p.waitForTimeout(350); };

// ── NEW CEA LINK: each proposal's card carries its own 26 weeks as a strip — its fingerprint, in the shift colours;
//    each "what if you prefer" tile wears what it is about.
const NL_CSS = `
.zz-strip { display: flex; gap: 2px; margin: 7px auto 3px; height: 14px; width: 100%; max-width: 98px; }
.zz-strip i { flex: 1; border-radius: 1.5px; background: var(--k); }
.zz-strip i.e { --k: color-mix(in oklab, var(--orange) 70%, white); } .zz-strip i.l { --k: color-mix(in oklab, var(--blue-sky) 62%, white); }
.zz-strip i.m { background: linear-gradient(color-mix(in oklab, var(--orange) 70%, white) 50%, color-mix(in oklab, var(--blue-sky) 62%, white) 50%); }
.zz-strip i.c { --k: color-mix(in oklab, var(--purple) 45%, white); } .zz-strip i.n { --k: var(--night); }
body.satinnewlink .nl-tile[data-persona="earlies"] { --t: var(--orange); } body.satinnewlink .nl-tile[data-persona="lates"] { --t: var(--blue-sky); }
body.satinnewlink .nl-tile[data-persona="swap"] { --t: var(--purple); } body.satinnewlink .nl-tile[data-persona="sundays"] { --t: var(--rdw); }
body.satinnewlink .nl-tile[data-persona="no-overtime"] { --t: var(--other); } body.satinnewlink .nl-tile[data-persona="leave"] { --t: var(--al); }
body.satinnewlink .nl-tile[data-persona="all"] { --t: var(--primary-blue); }
body.satinnewlink .nl-tile .nl-tile-icon { display: grid; place-items: center; width: 36px; height: 36px; margin: 0 auto 4px; border-radius: 10px;
  background: color-mix(in oklab, var(--t) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--t) 46%, white); }`;
const nlStrips = () => { for (const b of document.querySelectorAll('.nl-name[data-open-weeks]')) {
  const one = document.querySelector(`.nl-weeks-one[data-weeks="${b.dataset.openWeeks}"]`); if (!one) continue;
  const strip = document.createElement('span'); strip.className = 'zz-strip'; strip.setAttribute('aria-hidden', 'true');
  for (const tr of one.querySelectorAll('tbody tr')) { const e = tr.querySelectorAll('.nl-d--early').length, l = tr.querySelectorAll('.nl-d--late').length, n = tr.querySelectorAll('.nl-d--night').length;
    const k = tr.classList.contains('nl-wk-cover') ? 'c' : n > Math.max(e, l) ? 'n' : e > l ? 'e' : l > e ? 'l' : 'm'; strip.append(Object.assign(document.createElement('i'), { className: k })); }
  b.querySelector('.nl-name-title')?.after(strip); } };

// ── TRAINS: a train wears its route, as a line map does — Birmingham blue, Oxford purple, Aylesbury via Amersham green,
//    the Wycombe line and Aylesbury via Risborough orange; Marylebone's own stops stay navy.
const ROUTE = { blue: 'HDM BCS KGS BAN LMS WRW WRP DDG SOL BMO BSW SAV HAT CLD', purple: 'BIT OXP OXF ISP',
  green: 'HOH RIC CLW CFO AMR GMN WND SMD AYS AVP', orange: 'WCX SDH NLT SRU WRU DNM DGC GER SRG BCF HWY SDR PRR MRS LTK' };
const TR_CSS = `
.zz-route { --r: var(--primary-blue); display: inline-block; width: 12px; height: 12px; border-radius: 50%; margin-right: 7px; vertical-align: 0;
  background: var(--r); box-shadow: 0 0 0 2px white, 0 0 0 3px color-mix(in oklab, var(--r) 55%, white); }
.zz-r-blue { --r: var(--blue-sky); } .zz-r-purple { --r: var(--purple); } .zz-r-green { --r: var(--green); } .zz-r-orange { --r: var(--orange); }
body.satintrains .tr-head:has(.zz-route) { background: linear-gradient(90deg, color-mix(in oklab, var(--r) 9%, white), white 70%); }
body.satintrains .tr-grid td.zz-c .tr-dot:not([class*="tr-dot--"]) { background: var(--r); }
body.satintrains .tr-grid th.zz-c .tr-grid-min { display: inline-block; padding: 1px 6px; border-radius: 7px; color: white; background: var(--r); }
body.satintrains .tr-grid :is(td, th).zz-c.zz-r-blue { --r: var(--blue-sky); } body.satintrains .tr-grid :is(td, th).zz-c.zz-r-purple { --r: var(--purple); }
body.satintrains .tr-grid :is(td, th).zz-c.zz-r-green { --r: var(--green); } body.satintrains .tr-grid :is(td, th).zz-c.zz-r-orange { --r: var(--orange); }`;
const trRoutes = route => {
  const of = crs => Object.entries(route).find(([, v]) => v.split(' ').includes(crs))?.[0];
  for (const b of document.querySelectorAll('.tr-head[data-station]')) { const r = of(b.dataset.station); if (!r || b.querySelector('.zz-route')) continue;
    const d = Object.assign(document.createElement('span'), { className: `zz-route zz-r-${r}` }); d.setAttribute('aria-hidden', 'true');
    b.style.setProperty('--r', `var(--${{ blue: 'blue-sky', purple: 'purple', green: 'green', orange: 'orange' }[r]})`);
    b.querySelector('.tr-head-lead')?.prepend(d); }
  const table = document.querySelector('.tr-grid'); if (!table) return;
  const heads = [...table.querySelectorAll('thead th.tr-grid-colhead')];
  heads.forEach((th, i) => { const t = th.textContent || ''; const r = /Oxford/.test(t) ? 'purple' : /via Amersham/.test(t) ? 'green'
      : /via High Wycombe|Wycombe|Gerrards|Risborough/.test(t) ? 'orange' : /Aylesbury/.test(t) ? 'green' : /Birmingham|Banbury|Leamington|Stratford|Snow|Moor|Bicester North|Warwick|Kidderminster/.test(t) ? 'blue' : '';
    if (!r) return; th.classList.add('zz-c', `zz-r-${r}`);
    for (const tr of table.querySelectorAll('tbody tr')) { const cells = tr.querySelectorAll('td'); const off = cells.length === heads.length ? 0 : -1; const c = cells[i + off]; if (c && !c.hasAttribute('colspan')) c.classList.add('zz-c', `zz-r-${r}`); } }); };

// ── LINKS SELECTOR: before the new link starts, your days as they are today, faded — never an empty square.
const SEL_CSS = `
body.satinsel .calendar-day.selector-blank.zz-was { border-style: solid; background: color-mix(in oklab, var(--k) 11%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--k) 32%, white); }
body.satinsel .calendar-day.selector-blank.zz-was .zz-t { display: block; margin-top: 18px; font-size: 11px; font-weight: 600; line-height: 1.15; color: var(--text-mid); font-variant-numeric: tabular-nums; }
.zz-badge-early { --k: var(--orange); } .zz-badge-late { --k: var(--blue-sky); } .zz-badge-night { --k: var(--night); } .zz-badge-spare { --k: var(--purple); }
.zz-badge-rest { --k: var(--border-mid); } .zz-badge-al { --k: var(--al); }`;
const selWas = async () => { const m = await import('/roster-data.js'); const me = m.teamMembers.find(x => x.name === 'G. Miller');
  for (const c of document.querySelectorAll('.calendar-day.selector-blank')) { const d = +(c.getAttribute('aria-label') || '').match(/ (\d+) —/)?.[1]; if (!d) continue;
    const s = m.getBaseShift(me, new Date(2027, 0, d)); const cls = (m.getShiftBadge(s).match(/badge-[a-z]+/) || ['badge-rest'])[0];
    c.classList.add('zz-was', `zz-${cls}`); const t = document.createElement('span'); t.className = 'zz-t';
    t.innerHTML = /^\d/.test(s) ? s.replace('-', '<br>') : cls === 'badge-rest' ? 'Rest' : cls.replace('badge-', ''); c.append(t); } };

// ── ADMIN: the leave picker shows your days, so a rest day — which never uses a leave day — reads as one at a glance;
//    each saved change wears its kind, as its day does in the week.
const ADM_CSS = `
#alRangePicker .rp-day.zz-k:not(.rp-from):not(.rp-to):not(.rp-in):not(.rp-today) { background: color-mix(in oklab, var(--k) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--k) 40%, white); border-radius: 8px; }
#alRangePicker .rp-day.zz-badge-rest:not(.rp-today) { background: none !important; box-shadow: inset 0 0 0 1px var(--border-light) !important; color: var(--text-light); }
body.satinadmin .override-card.zz-k { background: color-mix(in oklab, var(--k) 10%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--k) 38%, white); }`;
const admPaint = async () => { const m = await import('/roster-data.js'); const me = m.teamMembers.find(x => x.name === 'G. Miller');
  const K = { early: 'orange', late: 'blue-sky', night: 'night', spare: 'purple', rest: 'border-mid', al: 'al', rdw: 'rdw', sick: 'absence', other: 'other' };
  for (const c of document.querySelectorAll('#alRangePicker .rp-day[data-iso]:not(.rp-filler)')) { const [y, mo, d] = c.dataset.iso.split('-').map(Number);
    const cls = (m.getShiftBadge(m.getBaseShift(me, new Date(y, mo - 1, d))).match(/badge-([a-z]+)/) || [, 'rest'])[1];
    c.classList.add('zz-k', `zz-badge-${cls}`); c.style.setProperty('--k', `var(--${K[cls] || 'border-mid'})`); }
  for (const card of document.querySelectorAll('.override-card')) { const t = card.textContent || '';
    const k = /annual leave/i.test(t) ? 'al' : /rest day working/i.test(t) ? 'rdw' : /absent/i.test(t) ? 'absence' : /shift/i.test(t) ? "blue-sky" : '';
    if (k) { card.classList.add('zz-k'); card.style.setProperty('--k', `var(--${k})`); } } };

const S = {
  newlink: { open: async p => { await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/newlink.html'); await p.locator('.nl-name-title').first().waitFor(); },
    colour: async p => { await p.addStyleTag({ content: NL_CSS }); await p.evaluate(nlStrips); }, shots: { top: null, means: '#nlMeansCard' } },
  trains: { open: async p => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/trains.html');
      await p.locator('#trChanges *').first().waitFor({ state: 'attached' }); },
    colour: async p => { await p.addStyleTag({ content: TR_CSS }); await p.evaluate(trRoutes, ROUTE); }, shots: { changes: '#trChangesCard' } },
  'trains-grid': { open: async p => { await S.trains.open(p); await p.locator('.tr-tab[data-view="grid"]').click(); await p.waitForTimeout(400); },
    colour: async p => { await p.addStyleTag({ content: TR_CSS }); await p.evaluate(trRoutes, ROUTE); }, shots: { grid: '#trPatternCard' } },
  selector: { open: async p => { await p.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(p, CONFIG.ADMIN_NAMES[0]); await on(p);
      await p.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await p.locator('.month-year').waitFor(); },
    colour: async p => { await p.addStyleTag({ content: SEL_CSS }); await p.evaluate(selWas); }, shots: { month: '.month-year' } },
  admin: { open: async p => { await p.clock.setFixedTime(new Date(2026, 11, 21, 9, 0)); await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { docs: [
      { id: 'a', memberName: 'G. Miller', date: '2026-12-02', type: 'shift', value: '14:00-22:30', note: '' }, { id: 'b', memberName: 'G. Miller', date: '2026-12-05', type: 'rdw', value: '07:00-15:00', note: '' },
      { id: 'c', memberName: 'G. Miller', date: '2026-12-11', type: 'annual_leave', value: 'AL', note: '' }, { id: 'd', memberName: 'G. Miller', date: '2026-12-15', type: 'sick', value: 'SICK', note: '' }] }; });
      await seedMemberSession(p, 'G. Miller'); await on(p); await p.goto('/admin.html'); await p.waitForSelector('.day-row'); await p.waitForTimeout(600);
      await p.locator('#alChevron').click(); await p.locator('#overridesChevron').click(); await p.waitForTimeout(500); },
    colour: async p => { await p.addStyleTag({ content: ADM_CSS }); await p.evaluate(admPaint); }, shots: { leave: '#book-annual-leave', saved: '#overridesCard' } },
};
for (const [name, s] of Object.entries(S)) for (const mode of ['now', 'colour']) test(`${name} ${mode}`, async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 }); await s.open(page); await page.waitForTimeout(700);
  if (mode === 'colour') { await s.colour(page); await page.waitForTimeout(300); }
  for (const [shot, sel] of Object.entries(s.shots)) { if (sel) await at(page, sel); else await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}${name}-${shot}-${mode}.png` }); }
});
