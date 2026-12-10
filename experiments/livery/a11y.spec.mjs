// THE SATIN ACCESSIBILITY AUDIT — the REAL app with the Satin switch on, every designed page AND its states
// (pop-ups, chosen tabs, a ticked day, an error, an answer), checked for what a member who cannot see the
// screen well, cannot use a touchscreen precisely, or uses a screen reader, would meet. Written 8 Dec 2026, when
// the owner asked for "an accessibility check on the satin pages, states and buttons".
//
// audit.spec.mjs is the design survey (sizes, corners, 1.3x text). This one is about PEOPLE, per state, at 375px:
//   1  axe at WCAG 2.2 AA — and how many contrast checks axe could NOT decide (text over a gradient or image);
//   2  NAMES: what a screen reader announces for every control (Playwright's accessibility tree) — an empty name,
//      a bare symbol ("?", "▾", "✕"), or an emoji read aloud first ("bell What's changing");
//   3  CHOSEN STATES: in every row of sibling buttons (a track, tabs, pills), the one that LOOKS chosen must SAY so
//      (aria-pressed / -selected / -current / -checked), and the look must not hang on a faint fill alone —
//      WCAG 1.4.11 asks 3:1 for the visual information that identifies a state;
//   4  TARGETS: the hit area, under 24px (WCAG 2.5.8, a failure) and under 44px (the app's own standard);
//   5  KEYBOARD: Tab through the page — focus never invisible, never on something hidden, never wholly under the
//      masthead or the dock (2.4.11), its ring at 3:1 against what is behind it, and kept inside an open pop-up;
//   6  MOTION: with "reduce motion" on, anything still animating or transitioning;
//   7  TEXT AT 2x (Android's largest font): the page scrolling sideways, text cut by "…", text past the edge.
// It FAILS nothing — it is a survey. One JSON per state, and a photo, go to out/a11y/ (gitignored).
//
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --config=experiments/livery/playwright.config.mjs \
//     --trace off experiments/livery/a11y.spec.mjs --reporter=line
import { test } from '../../e2e/fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, scaleText } from '../../e2e/helpers.js';
import { mkdirSync, writeFileSync } from 'node:fs';

const OUT = new URL(process.env.DESK ? './out/a11y-desk/' : './out/a11y/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
// DESK=1 walks them on a computer (1366×768, a mouse) — the large-screen layout's own audit (owner, 9 Dec 2026).
const DESK = !!process.env.DESK;
test.use(DESK ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : { isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

/** @param {import('@playwright/test').Page} page */
const switchOn = page => page.addInitScript(() => {
    localStorage.setItem('myb_satin_calendar', '1');
    localStorage.setItem('myb_links_selector_welcome_seen', '1');
    localStorage.setItem('myb_links_welcome_seen', '1');
    localStorage.setItem('myb_notif_prompt_done', '1');
});
const wait = (page, ms) => page.waitForTimeout(ms);

// ── How to reach each state ──────────────────────────────────────────────────────────────────────────────
/** @param {import('@playwright/test').Page} page */
const cal = async page => { await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await switchOn(page);
    await page.goto('/'); await page.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' }); };
/** Admin in February 2027 with a saved RDW and a fuller record, as the state photos use. @param {import('@playwright/test').Page} page */
const adm = async page => {
    await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [
        { id: 'ovFeb13', memberName: 'G. Miller', date: '2027-02-13', type: 'rdw', value: '07:00-15:00', note: '' },
        { id: 'ovFeb11', memberName: 'G. Miller', date: '2027-02-11', type: 'shift', value: '14:00-22:30', note: '' },
        { id: 'ovFeb23', memberName: 'G. Miller', date: '2027-02-23', type: 'annual_leave', value: 'AL', note: '' }]; });
    await seedMemberSession(page, 'G. Miller'); await switchOn(page);
    await page.goto('/admin.html'); await page.waitForSelector('.day-row', { timeout: 15000 }); await wait(page, 600); };
const row = (page, d) => page.locator(`.day-row[data-date="2027-02-${d}"]`);
const tick = async (page, d) => { await page.locator(`#day-cb-2027-02-${d}`).check({ force: true }); await wait(page, 150); };
const sel = async page => { await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(page, ADMIN); await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await page.locator('.month-year').waitFor(); };
const nl = async page => { await seedMemberSession(page, 'G. Miller'); await switchOn(page); await page.goto('/newlink.html');
    await page.locator('.nl-name-title').first().waitFor(); };
const tr = async (page, signedOut = false) => { await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    if (!signedOut) await seedMemberSession(page, 'G. Miller'); await switchOn(page); await page.goto('/trains.html');
    if (!signedOut) await page.locator('#trChanges *').first().waitFor({ state: 'attached' }); };
const trView = (page, v) => page.locator(`.tr-tab[data-view="${v}"]`).click();
const pay = async page => { await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { for (const k of ['myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1'); });
    await switchOn(page); await page.goto('/paycalc.html'); await page.locator('#netDisplay').filter({ hasText: '£' }).waitFor(); };
const ops = async page => { await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedSession(page, ADMIN); await switchOn(page);
    await page.goto('/operations.html'); await page.locator('#huddleDate').waitFor({ state: 'attached' }); await wait(page, 400); };
/** Open a folded section by its card's id. */
const openSection = (page, id) => page.evaluate(i => { const c = document.getElementById(i);
    /** @type {HTMLElement|null} */ (c?.querySelector('.card-header-toggle, .collapse-chevron') ?? null)?.click(); }, id);

/** @type {Array<[string, (page: import('@playwright/test').Page) => Promise<void>]>} */
const STATES = [
    // Calendar
    ['calendar-month', cal],
    ['calendar-day-sheet', async p => { await cal(p); await p.locator('.calendar-day.today').click(); }],
    ['calendar-team', async p => { await cal(p); await p.locator('#teamViewBtn').click(); await p.waitForSelector('.team-table'); }],
    ['calendar-leave', async p => { await cal(p); await p.locator('#alBtn').click(); }],
    ['calendar-about', async p => { await cal(p); await p.locator(DESK ? '#navPanelBrand' : '.title-icon').first().click(); }],
    ['calendar-month-picker', async p => { await cal(p); await p.locator('.month-year').first().click(); }],
    ['menu', async p => { await cal(p); if (!DESK) await p.locator('#navMenuBtn').click(); }],   // a computer's menu is the rail, always shown
    ['menu-app-notices', async p => { await cal(p); if (!DESK) await p.locator('#navMenuBtn').click(); await p.locator('.nav-panel-link--notices').click(); }],
    // Admin
    ['admin', adm],
    ['admin-signin', async p => { await switchOn(p); await p.goto('/admin.html'); await p.locator('#loginCard').waitFor(); }],
    ['admin-name-picker', async p => { await adm(p); await p.locator('#fieldMemberTrigger').click(); }],
    ['admin-week-picker', async p => { await adm(p); await p.locator('#weekNavLabel').click(); }],
    ['admin-tips', async p => { await adm(p); await p.locator('#change-shift .btn-card-tips').click(); }],
    ['admin-day-ticked', async p => { await adm(p); await tick(p, '12'); await row(p, '12').locator('.pill-annual_leave').click(); }],
    ['admin-other', async p => { await adm(p); await tick(p, '11'); await row(p, '11').locator('.pill-other').click(); await wait(p, 150);
        await row(p, '11').locator('.other-flavour-btn').first().click(); }],
    ['admin-row-error', async p => { await adm(p); await tick(p, '09'); await row(p, '09').locator('.pill-shift').click(); await wait(p, 150);
        await row(p, '09').locator('.day-start').fill('25:00'); await row(p, '09').locator('.day-end').fill('');
        await p.locator('#change-shift .btn-save').click(); await wait(p, 400); }],
    ['admin-leave', async p => { await adm(p); await p.locator('#alChevron').click(); await wait(p, 300);
        await p.locator('#alRangePicker .rp-day[data-iso="2027-02-15"]').filter({ visible: true }).first().click();
        await p.locator('#alRangePicker .rp-day[data-iso="2027-02-16"]').filter({ visible: true }).first().click(); }],
    // Settings
    ['settings', async p => { await seedMemberSession(p, 'G. Miller'); await switchOn(p); await p.goto('/settings.html'); }],
    ['settings-tips', async p => { await seedMemberSession(p, 'G. Miller'); await switchOn(p); await p.goto('/settings.html');
        await p.locator('.btn-card-tips').first().click(); }],
    // Links Selector
    ['selector-month', sel],
    ['selector-year', async p => { await sel(p); await p.locator('#selectorViewYear').click(); }],
    ['selector-compare', async p => { await sel(p); await p.locator('#selectorViewCompare').click(); }],
    ['selector-mine', async p => { await sel(p); await p.locator('#selectorViewMine').click(); }],
    // New CEA Link
    ['newlink', nl],
    // A wide screen shows the three proposals side by side and no tabs (newlink.css): nothing to choose there.
    ['newlink-weeks-tab', async p => { await nl(p); if (!DESK) await p.locator('#nlWeeksTabs button').nth(2).click(); }],
    ['newlink-means', async p => { await nl(p); await p.locator('#nlPersonaChips button').nth(1).click(); }],
    ['newlink-tips', async p => { await nl(p); await p.locator('#nlStatusCard .btn-card-tips').click(); }],
    // Trains
    ['trains', p => tr(p)],
    ['trains-signin', p => tr(p, true)],
    ['trains-lookup', async p => { await tr(p); await p.locator('#trLookupInput').fill('Aylesbury 17:15'); await p.locator('.tr-jr-first').waitFor(); }],
    ['trains-lookup-miss', async p => { await tr(p); await p.locator('#trLookupInput').fill('Aylsbry'); await wait(p, 600); }],
    ['trains-saturdays', async p => { await tr(p); await p.locator('.tr-tab[data-day="SO"]').click(); }],
    ['trains-stations', async p => { await tr(p); await trView(p, 'stations'); }],
    ['trains-station', async p => { await tr(p); await trView(p, 'stations'); await p.locator('#trStationInput').fill('Aylesbury'); await wait(p, 300);
        await p.locator('#trStationPicks button, #trStationPicks [role="option"]').first().click(); }],
    ['trains-grid', async p => { await tr(p); await trView(p, 'grid'); }],
    ['trains-tips', async p => { await tr(p); await p.locator('#trChangesTips').click(); }],
    // A guide
    ['guide', async p => { await switchOn(p); await p.goto('/railcard-guide.html?from=admin.html'); }],
    // THE COMPONENT CENSUS (owner, 10 Dec 2026: "an accessibility pass … on the satin design only", after the pickers
    // were found never to have been walked): Pay and Operations, which this survey had never visited, and every pop-up
    // a page opens only on a tap — the pickers, the date picker on a date field and a week, the tips, the confirm,
    // the document viewer.
    ['pay', pay],
    ['pay-period-picker', async p => { await pay(p); await p.locator('#periodSelectTrigger').click(); }],
    ['pay-tips', async p => { await pay(p); await p.locator('.btn-card-tips[data-card="hours"]').click(); }],
    ['pay-settings', async p => { await pay(p); await openSection(p, 'settingsCard'); }],
    ['pay-breakdown', async p => { await pay(p); await p.locator('.result-card > .bd-btn').click(); }],
    ['pay-hpp', async p => { await pay(p); await openSection(p, 'hppCard'); }],
    ['pay-backpay', async p => { await pay(p); await openSection(p, 'backPayCard'); }],
    ['pay-transfer', async p => { await pay(p); await openSection(p, 'payTransferCard'); }],
    ['ops', ops],
    ['ops-tips', async p => { await ops(p); await p.locator('.btn-card-tips[data-card="daily-huddle"]').click(); }],
    ['ops-date-picker', async p => { await ops(p); await p.evaluate(() => import('./date-picker.js').then(m => m.openDatePicker(/** @type {HTMLInputElement} */ (document.getElementById('huddleDate'))))); }],
    ['team-week-picker', async p => { await cal(p); await p.locator('#teamViewBtn').click(); await p.waitForSelector('.team-table'); await p.locator('#tvWeekJump').click(); }],
    ['admin-unsaved-dialog', async p => { await adm(p); await tick(p, '12'); await row(p, '12').locator('.pill-annual_leave').click(); await wait(p, 150);
        await p.locator('#nextWeekBtn').click(); }],
    ['calendar-huddle', async p => { await cal(p); await p.evaluate(() => { location.hash = '#huddle'; }); await wait(p, 600); }],
];

// ── The measuring, in the page ──────────────────────────────────────────────────────────────────────────
// Every colour is read through a canvas, so color-mix() and oklab() — which Satin is built from — come back
// as the sRGB a screen shows. A colour with alpha is laid over whatever is painted behind it.
const PAGE_LIB = () => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = cv.getContext('2d', { willReadFrequently: true });
    /** @returns {number[]} r,g,b,a 0–255 / 0–1 */
    const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1);
        const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const over = (top, bot) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1); };
    /** What is painted behind an element: its own and its ancestors' fills, composited (gradients noted, not read). */
    const bgOf = el => { const stack = []; let gradient = false;
        for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e);
            if (cs.backgroundImage !== 'none') gradient = true;
            const c = rgba(cs.backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] >= 0.999) break; } }
        let out = [255, 255, 255, 1]; for (let i = stack.length - 1; i >= 0; i--) out = over(stack[i], out); return { c: out, gradient }; };
    const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/)[0] : ''));
    const label = el => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
    const visible = el => el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true;
    const colours = s => (s.match(/(rgba?|oklab|oklch|color|lab|lch|hsla?)\([^)]*\)|#[0-9a-f]{3,8}\b/gi) || []);
    Object.assign(window, { __a11y: { rgba, bgOf, ratio, name, label, visible, colours } });
};

/** 3 — chosen states, and 4 — targets. @param {import('@playwright/test').Page} page */
const statesAndTargets = page => page.evaluate(() => {
    const { rgba, bgOf, ratio, name, label, visible } = /** @type {any} */ (window).__a11y;
    const vw = innerWidth, vh = innerHeight;
    const CTRL = 'button, a[href], [role="tab"], [role="radio"], [role="option"], [role="button"], [role="menuitem"], [role="switch"]';
    // Rows of sibling controls: a parent with two or more controls of one kind as direct children (or one level in).
    const groups = new Set();
    for (const el of document.querySelectorAll(CTRL)) { if (!visible(el)) continue; const p = el.parentElement; if (p) groups.add(p); }
    const chosen = [];
    const said = el => ['aria-pressed', 'aria-selected', 'aria-current', 'aria-checked'].some(a => { const v = el.getAttribute(a); return v && v !== 'false'; })
        || !!el.querySelector('input:checked');
    for (const g of groups) {
        // Only controls of ONE kind — a tips button beside a chevron differ by what they are, not by a state.
        const all = [...g.children].filter(k => k.matches(CTRL) && visible(k) && k.getBoundingClientRect().width > 0);
        const kind = k => k.tagName + '.' + (k.getAttribute('role') || '') + '.' + ((typeof k.className === 'string' && k.className.trim().split(/\s+/)[0]) || '');
        const tally = {}; for (const k of all) tally[kind(k)] = (tally[kind(k)] || 0) + 1;
        const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
        const kids = top ? all.filter(k => kind(k) === top[0]) : [];
        if (kids.length < 2 || kids.length > 14) continue;
        const sig = kids.map(k => { const cs = getComputedStyle(k); const b = bgOf(k).c;
            return { k, bg: b, key: [b.map(Math.round).join(','), cs.boxShadow !== 'none' ? 'lift' : '', cs.fontWeight, rgba(cs.color).join(','), rgba(cs.borderTopColor).join(',') + cs.borderTopWidth].join('|'),
                fw: cs.fontWeight, shadow: cs.boxShadow !== 'none', fg: rgba(cs.color), border: rgba(cs.borderTopColor), bw: parseFloat(cs.borderTopWidth) }; });
        const counts = {}; for (const s of sig) counts[s.key] = (counts[s.key] || 0) + 1;
        const keys = Object.keys(counts);
        const sayers = kids.filter(said);
        // Every item its own colour (Admin's type pills): there is no "unchosen look" to hold the chosen one against.
        if (keys.length === kids.length && kids.length > 2) continue;
        let odd = keys.length > 1 ? sig.filter(s => counts[s.key] === Math.min(...Object.values(counts)) && counts[s.key] < kids.length / 2) : [];
        // Two of a kind that differ: whichever SAYS chosen is the chosen one; if neither says, report the pair.
        if (keys.length > 1 && !odd.length) odd = sayers.length ? sig.filter(s => said(s.k)) : sig.slice(0, 1);
        const looks = new Set(odd.map(s => s.k));
        const rest = sig.find(s => !looks.has(s.k));
        for (const s of odd) {
            const cues = [];
            const fill = rest ? ratio(s.bg, rest.bg) : 1;
            if (rest && s.fw !== rest.fw) cues.push(`weight ${rest.fw}→${s.fw}`);
            if (rest && s.shadow !== rest.shadow) cues.push('lift');
            if (rest && s.bw > 0 && ratio(s.border, rest.bg) >= 3) cues.push('edge ≥3:1');
            if (rest && ratio(s.fg, rest.fg) >= 1.5) cues.push('text colour');
            chosen.push({ group: name(g), item: `${name(s.k)} "${label(s.k)}"`, says: said(s.k), fill: Math.round(fill * 100) / 100, cues });
        }
        for (const k of sayers) if (!looks.has(k) && odd.length) chosen.push({ group: name(g), item: `${name(k)} "${label(k)}"`, says: true, fill: 0, cues: ['SAYS chosen but does not look it'] });
    }
    // Targets — satin-checks.mjs's walk (the hit area along both centre lines).
    const small = [];
    for (const el of document.querySelectorAll('button, a[href], select:not(.fieldpick-native), input:not([type="hidden"]), [role="button"], [role="tab"], [tabindex="0"]')) {
        const r = el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw || !visible(el)) continue;
        const cx = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), cy = Math.min(vh - 1, Math.max(0, r.top + r.height / 2));
        const hits = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && (e === el || el.contains(e)); };
        if (!hits(cx, cy)) continue;
        const reach = (dx, dy) => { let n = 0; while (n < 60) { const x = cx + dx * (n + 1), y = cy + dy * (n + 1);
            if (x < 0 || y < 0 || x >= vw || y >= vh || !hits(x, y)) break; n++; } return n; };
        const h = reach(0, -1) + reach(0, 1) + 1, w = reach(-1, 0) + reach(1, 0) + 1;
        if (h < 44 || w < 44) small.push({ w, h, el: `${name(el)} "${label(el)}"` });
    }
    return { chosen, small };
});

/** 5 — the keyboard walk. @param {import('@playwright/test').Page} page */
async function keyboardWalk(page) {
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.activeElement)?.blur?.(); scrollTo(0, 0); });
    const dialog = await page.evaluate(() => { const d = [...document.querySelectorAll('[aria-modal="true"], dialog[open], .lb-overlay.visible, .lb-overlay.open')]
        .find(e => /** @type {any} */ (window).__a11y.visible(e) && e.getBoundingClientRect().height > 0); if (d) d.setAttribute('data-a11y-dialog', '1'); return !!d; });
    const stops = [];
    for (let i = 0; i < 70; i++) {
        await page.keyboard.press('Tab');
        const s = await page.evaluate(i => {
            const { rgba, bgOf, ratio, name, label, visible, colours } = /** @type {any} */ (window).__a11y;
            const el = document.activeElement; if (!el || el === document.body) return { end: true };
            if (el.hasAttribute('data-a11y-i')) return { loop: true };
            el.setAttribute('data-a11y-i', String(i));
            const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
            const focused = { outline: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 ? `${cs.outlineWidth} ${cs.outlineColor}` : '', shadow: cs.boxShadow, bg: cs.backgroundColor, border: cs.borderColor + cs.borderWidth };
            const issues = [];
            if (!r.width || !r.height || !visible(el)) issues.push('focus on something invisible');
            else if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) issues.push('focus off the screen');
            else {
                const pts = [[r.left + r.width / 2, r.top + r.height / 2], [r.left + 3, r.top + 3], [r.right - 3, r.top + 3], [r.left + 3, r.bottom - 3], [r.right - 3, r.bottom - 3]];
                let covered = 0, by = '';
                for (const [x, y] of pts) { if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { covered++; continue; }
                    const e = document.elementFromPoint(x, y); if (e && e !== el && !el.contains(e) && !e.contains(el)) { covered++; by = name(e); } }
                if (covered === pts.length) issues.push(`wholly hidden under ${by}`); else if (covered >= 2) issues.push(`partly hidden under ${by}`);
            }
            const dlg = document.querySelector('[data-a11y-dialog]'); if (dlg && !dlg.contains(el)) issues.push('focus left the open pop-up');
            const pcs = el.parentElement ? getComputedStyle(el.parentElement) : null;
            return { i, el: `${name(el)} "${label(el)}"`, focused, parentOutline: pcs ? pcs.outlineStyle + pcs.outlineWidth : '', behind: bgOf(el.parentElement || el).c, issues };
        }, i);
        // A first Tab can land on the document itself when the start point is a control just clicked — walk on.
        if (s.end && !stops.length && i < 3) continue;
        if (s.end || s.loop) break;
        stops.push(s);
    }
    // The ring: compare each stop focused with the same element unfocused.
    await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement)?.blur?.());
    const results = await page.evaluate(stops => {
        const { rgba, ratio, colours } = /** @type {any} */ (window).__a11y;
        return stops.map(s => {
            const el = document.querySelector(`[data-a11y-i="${s.i}"]`); if (!el) return s;
            const cs = getComputedStyle(el);
            const was = { shadow: cs.boxShadow, bg: cs.backgroundColor, border: cs.borderColor + cs.borderWidth };
            const changes = [];
            if (s.focused.outline) changes.push('outline');
            if (s.focused.shadow !== was.shadow) changes.push('shadow');
            if (s.focused.bg !== was.bg) changes.push('fill');
            if (s.focused.border !== was.border) changes.push('edge');
            // A control whose ring is drawn on the row around it (the Selector's choices, by `:has`).
            if (!changes.length && s.parentOutline && s.parentOutline !== getComputedStyle(el.parentElement).outlineStyle + getComputedStyle(el.parentElement).outlineWidth) changes.push('ring on its row');
            // A pop-up's panel takes focus when it opens (overlay.js) and is drawn without a ring on purpose; Tab never stops on it.
            if (!changes.length && el.getAttribute('tabindex') === '-1') changes.push('panel, focused on opening');
            if (!changes.length) s.issues.push('NO visible focus indicator');
            else {
                // The ring's contrast against what is behind it: the outline's colour, or the brightest-contrast colour new in the shadow.
                const cands = [];
                if (s.focused.outline) cands.push(s.focused.outline.replace(/^\S+\s/, ''));
                if (s.focused.shadow !== was.shadow) cands.push(...colours(s.focused.shadow).filter(c => !colours(was.shadow).includes(c)));
                const best = Math.max(0, ...cands.map(c => { const k = rgba(c); return k[3] > 0.5 ? ratio(k, s.behind) : 0; }));
                if (cands.length && best < 3 && !changes.includes('fill')) s.issues.push(`ring only ${best.toFixed(2)}:1 against the surface`);
                s.how = changes.join('+') + (best ? ` ${best.toFixed(1)}:1` : '');
            }
            return s;
        });
    }, stops);
    return { dialog, stops: results };
}

/** 6 — still moving with reduce motion on. @param {import('@playwright/test').Page} page */
const motion = page => page.evaluate(() => {
    const { name, visible } = /** @type {any} */ (window).__a11y;
    const running = document.getAnimations().filter(a => a.playState === 'running').map(a => `${a.constructor.name} ${/** @type {any} */ (a).animationName || /** @type {any} */ (a).transitionProperty || ''} on ${name(/** @type {any} */ (a.effect)?.target || document.body)}`);
    const slow = new Set();
    for (const el of document.querySelectorAll('body *')) { if (!visible(el)) continue; const cs = getComputedStyle(el);
        const t = Math.max(...cs.transitionDuration.split(',').map(parseFloat)), a = Math.max(...cs.animationDuration.split(',').map(parseFloat));
        if ((t > 0.05 && /transform|all|top|left|height|width|translate|scale/.test(cs.transitionProperty)) || (a > 0.05 && cs.animationName !== 'none')) slow.add(`${name(el)} ${cs.transitionProperty.slice(0, 30)} ${Math.max(t, a)}s`); }
    return { running: [...new Set(running)].slice(0, 10), movingOnChange: [...slow].slice(0, 12), movingCount: slow.size };
});

/** 7 — text at 2x. @param {import('@playwright/test').Page} page */
const textBreaks = page => page.evaluate(() => {
    const out = []; const se = document.scrollingElement;
    if (se && se.scrollWidth > innerWidth + 1) out.push(`the page scrolls sideways by ${se.scrollWidth - innerWidth}px`);
    for (const el of document.querySelectorAll('body *')) {
        const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect(); if (r.width <= 2 || r.height <= 2 || r.bottom < 0 || r.top > innerHeight) continue;
        if (cs.clip !== 'auto' || cs.clipPath !== 'none') continue;   // screen-reader-only text: never seen
        const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
        if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) out.push(`cut by "…": ${(el.textContent || '').trim().slice(0, 30)}`);
        if (own && (cs.overflow === 'hidden' || cs.overflowY === 'hidden') && el.scrollHeight > el.clientHeight + 2 && cs.webkitLineClamp === 'none') out.push(`cut off at the bottom: ${(el.textContent || '').trim().slice(0, 30)}`);
        if (r.right > innerWidth + 1 && own) {
            let p = el.parentElement, scrolls = false;
            while (p) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') { scrolls = true; break; } p = p.parentElement; }
            if (!scrolls) out.push(`past the edge by ${Math.round(r.right - innerWidth)}px: ${(el.textContent || '').trim().slice(0, 30)}`);
        }
    }
    return [...new Set(out)].slice(0, 12);
});

/** 1b — the text axe could not decide (over a gradient, a picture, a translucent layer): photograph its box with the
 *  text made invisible, and hold the text's colour against the pixels behind it. An
 *  emoji is not hidden by a transparent colour, and a round disc's box has the page in its corners, so the MEDIAN
 *  pixel — what the text mostly sits on — is the reading, not the worst one.
 *  Large text (24px, or 18.66px bold) passes at 3:1 — the caller's threshold is 4.5, so a large-text row may be fine.
 *  @param {import('@playwright/test').Page} page @param {string[]} sels */
async function measureUndecided(page, sels) {
    const out = [];
    for (const sel of sels) {
        const info = await page.evaluate(s => { const e = document.querySelector(s); if (!e) return null;
            e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return null;
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!top || !(top === e || e.contains(top) || top.contains(e))) return null;   // under a pop-up: not what anyone sees
            const cs = getComputedStyle(e); const ink = cs.color; e.setAttribute('data-a11y-ink', '1');   // the colour BEFORE it is hidden: a computed style is live
            const st = document.createElement('style'); st.id = 'a11y-ink'; st.textContent = '[data-a11y-ink], [data-a11y-ink] * { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; }';
            document.head.append(st);
            return { x: r.left, y: r.top, w: r.width, h: r.height, c: ink, size: cs.fontSize, weight: cs.fontWeight, text: (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28) }; }, sel);
        if (!info) continue;
        await page.waitForTimeout(60);
        const clip = { x: Math.max(0, info.x), y: Math.max(0, info.y), width: Math.max(1, Math.min(info.w, 375 - Math.max(0, info.x))), height: Math.max(1, Math.min(info.h, 812 - Math.max(0, info.y))) };
        const shot = await page.screenshot({ clip }); if (process.env.A11Y_INK) writeFileSync(`${OUT}ink-${sel.replace(/[^a-z0-9]+/gi, '_').slice(0, 40)}.png`, shot);
        const png = shot.toString('base64');
        const r = await page.evaluate(async ({ png, c }) => {
            document.getElementById('a11y-ink')?.remove(); document.querySelector('[data-a11y-ink]')?.removeAttribute('data-a11y-ink');
            const { rgba, ratio } = /** @type {any} */ (window).__a11y;
            const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
            const cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height; const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0);
            const d = cx.getImageData(0, 0, cv.width, cv.height).data; const ink = rgba(c); const rs = [];
            for (let i = 0; i < d.length; i += 16) rs.push(ratio(ink, [d[i], d[i + 1], d[i + 2], 1]));
            rs.sort((a, b) => a - b);
            return { min: Math.round(rs[0] * 100) / 100, mid: Math.round(rs[Math.floor(rs.length * 0.5)] * 100) / 100 };
        }, { png, c: info.c });
        out.push({ sel, text: info.text, size: info.size, weight: info.weight, ...r });
    }
    return out;
}

/** 2 — what a screen reader hears. @param {string} snap */
function names(snap) {
    const out = [];
    const ROLE = /^\s*- (button|link|tab|checkbox|radio|combobox|option|menuitem|switch|textbox|searchbox|spinbutton)\b(?: "((?:[^"\\]|\\.)*)")?/;
    const EMOJI = /^\p{Extended_Pictographic}/u;
    for (const line of snap.split('\n')) {
        const m = line.match(ROLE); if (!m) continue;
        const [, role, nm = ''] = m; const t = nm.trim();
        if (!t) out.push(`${role} with NO name`);
        else if (/^[?▾▴▲▼›‹×✕✖+−\-…•·→←↑↓⌄⌃]+$/.test(t)) out.push(`${role} named only "${t}"`);
        else if (EMOJI.test(t)) out.push(`${role} "${t.slice(0, 34)}" — the emoji is read aloud first`);
    }
    return [...new Set(out)];
}

for (const [state, open] of STATES) test(`a11y ${state}`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(DESK ? { width: 1366, height: 768 } : { width: 375, height: 812 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    try { await open(page); } catch (e) { console.log(`A11Y ${state}: COULD NOT REACH — ${String(e).split('\n')[0]}`); return; }
    await wait(page, 900);
    await page.evaluate(PAGE_LIB);
    await page.screenshot({ path: `${OUT}${state}.png` });
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const a11y = axe.violations.map(v => `${v.id} [${v.impact}] (${v.nodes.length}): ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' · ')}`);
    const undecidedNodes = axe.incomplete.filter(v => v.id === 'color-contrast').flatMap(v => v.nodes);
    const undecided = undecidedNodes.length;
    const measured = await measureUndecided(page, undecidedNodes.map(n => String(n.target[0])).slice(0, 30));
    await page.evaluate(() => scrollTo(0, 0));
    const heard = names(await page.locator('body').ariaSnapshot());
    const { chosen, small } = await statesAndTargets(page);
    const moving = await motion(page);
    const kb = await keyboardWalk(page);
    await scaleText(page, 2); await wait(page, 300);
    await page.screenshot({ path: `${OUT}${state}-text2.png` });
    const breaks = await textBreaks(page);
    const report = { state, axe: a11y, contrastUndecided: undecided, measured, names: heard, chosen, small, motion: moving, keyboard: kb, breaks };
    writeFileSync(`${OUT}${state}.json`, JSON.stringify(report, null, 1));
    const kbIssues = kb.stops.filter(s => s.issues.length).map(s => `${s.el}: ${s.issues.join('; ')}`);
    const lines = [`A11Y ${state} · ${kb.stops.length} tab stops${kb.dialog ? ' (pop-up open)' : ''} · axe ${a11y.length} · contrast undecided ${undecided}`];
    const flagged = chosen.filter(c => !c.says || c.cues[0]?.startsWith('SAYS') || (c.fill < 3 && !c.cues.some(q => q.startsWith('edge'))));
    for (const [k, v] of Object.entries({
        axe: a11y, 'text axe could not decide, measured from the pixels (under 4.5:1)': measured.filter(m => m.mid < 4.5).map(m => `${m.mid}:1 (worst ${m.min}:1) "${m.text}" ${m.sel}`),
        'screen reader': heard,
        'chosen states (fill = chosen vs unchosen contrast)': flagged.map(c => `${c.says ? 'says' : 'SILENT'} ${c.item} in ${c.group} · fill ${c.fill}:1 · ${c.cues.join(', ') || 'no other cue'}`),
        'under 24px (fails 2.5.8)': small.filter(s => s.w < 24 || s.h < 24).map(s => `${s.w}×${s.h} ${s.el}`),
        'under 44px': small.filter(s => s.w >= 24 && s.h >= 24).map(s => `${s.w}×${s.h} ${s.el}`),
        keyboard: kbIssues, 'reduce motion — still running': moving.running, 'at 2x text': breaks,
    })) if (v.length) lines.push(`  ${k}:\n    ${v.join('\n    ')}`);
    console.log(lines.join('\n'));
});
