// THE SATIN COVERAGE WALK (owner, 10 Dec 2026: "Treat this as a complete Satin migration review … A page is only fully
// reviewed once you have also checked what opens, expands or changes when someone uses it"). Every distinct pop-up,
// sheet, picker, menu, dialog, notice, banner and toast in the app, OPEN, on a phone and on a computer, with the Satin
// switch on, on test data (G. Miller's fixture roster and stubbed reads; nothing is written anywhere).
//
// For each it writes out/coverage/<PHASE>/<phone|desk>/<name>.png (the screen as it stands) and, for the topmost open
// surface, its measures to metrics.json — the panel's padding, corner and width; its title's size, weight and line
// height; its body's size; every button's height, size, weight, fill and corner — which coverage-sheet.mjs lays out
// side by side and coverage-compare.py prints as a table for drift.
//
//   PHASE=before|after DESK=1? LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
//     --config=experiments/livery/playwright.config.mjs --trace off experiments/livery/coverage.spec.mjs
//
// Phone: 390×844 at 2× (an iPhone 14-sized screen, touch). Desk: 1366×900 at 1×, a mouse. One light theme — the app has
// no dark one. The clock is fixed per page, as the state photos fix it.
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, stubUsageReads, stubPerfReads } from '../../e2e/helpers.js';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

const DESK = !!process.env.DESK;
const PHASE = process.env.PHASE || 'before';
const OUT = new URL(`./out/coverage/${PHASE}/${DESK ? 'desk' : 'phone'}/`, import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
const ME = 'G. Miller';
test.use(DESK ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1366, height: 900 } }
    : { isMobile: true, hasTouch: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

/** @typedef {import('@playwright/test').Page} Page */
const on = (/** @type {Page} */ p) => p.addInitScript(() => {
    for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
        'myb_links_welcome_seen', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
});
const wait = (/** @type {Page} */ p, ms = 450) => p.waitForTimeout(ms);
const tap = async (/** @type {Page} */ p, /** @type {string} */ sel) => { await p.locator(sel).first().click(); await wait(p); };
/** Show a lightbox as `createLightbox` does (its classes), without its opener — for notices whose dates have passed. */
const show = (/** @type {Page} */ p, /** @type {string} */ id) => p.evaluate(i => {
    const o = document.getElementById(i); if (!o) throw new Error(`no #${i}`);
    o.classList.add('visible'); o.classList.add('open'); document.body.classList.add('lb-open');
}, id);
/** The drawer on a phone; on a computer the menu is the rail, always shown. */
const menu = async (/** @type {Page} */ p) => { if (!DESK) await tap(p, '#navMenuBtn'); };
const about = async (/** @type {Page} */ p) => { if (DESK) await tap(p, '#navPanelBrand'); else { await tap(p, '#navMenuBtn'); await tap(p, '#navPanelBrand'); } };
/** The app's own confirm/prompt/choice dialogs (overlay.js), with a real caller's words. */
const dialog = (/** @type {Page} */ p, /** @type {string} */ fn, /** @type {object} */ opts) =>
    p.evaluate(([f, o]) => { import('./overlay.js').then(m => /** @type {any} */ (m)[/** @type {string} */ (f)](o)); }, /** @type {const} */ ([fn, opts]));

const calendar = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 10, 9, 0)); await seedCalendarMember(p, ADMIN); await suppressCalendarNotices(p); await on(p);
    await p.goto('/'); await p.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' }); await wait(p, 600); };
const admin = async (/** @type {Page} */ p) => {
    await p.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
        { id: 'a', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '14:45-22:00', note: '' },
        { id: 'b', memberName: 'G. Miller', date: '2026-12-19', type: 'shift', value: '06:20-14:50', note: '', source: 'roster_import' },
        { id: 'c', memberName: 'G. Miller', date: '2026-12-22', type: 'annual_leave', value: 'AL', note: '' }] }); });
    await seedMemberSession(p, ME); await on(p); await p.goto('/admin.html'); await p.locator('.day-row').first().waitFor(); await wait(p, 600);
};
const settings = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/settings.html'); await p.locator('.sp-page-head').first().waitFor(); await wait(p, 600); };
const pay = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, ME); await on(p);
    await p.goto('/paycalc.html'); await p.locator('#netDisplay').filter({ hasText: '£' }).waitFor(); await wait(p, 600); };
const trains = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, ME); await on(p);
    await p.goto('/trains.html'); await p.locator('#trChanges *').first().waitFor({ state: 'attached' }); await wait(p, 600); };
const ops = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedSession(p, ADMIN); await on(p); await stubPerfReads(p); await stubUsageReads(p);
    await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await wait(p, 800); };
const selector = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(p, ADMIN); await on(p);
    await p.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await p.locator('.month-year').waitFor(); await wait(p, 600); };
const newlink = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/newlink.html'); await p.locator('.nl-name-title').first().waitFor(); await wait(p, 600); };
const openSection = (/** @type {Page} */ p, /** @type {string} */ id) => p.evaluate(i => {
    const c = document.getElementById(i); const t = /** @type {HTMLElement|null} */ (c?.querySelector('.card-header-toggle'));
    if (t && t.getAttribute('aria-expanded') !== 'true' && !c?.querySelector('.card-collapsible-body.open, .collapsible-body.open')) t.click();
}, id);

/** name → [what opens it, the opener] */
/** @type {Array<[string, string, (p: Page) => Promise<void>]>} */
const ITEMS = [
    // ── The shared pop-ups, in each page that carries them ──
    ['about-calendar', 'Calendar: the page tile (rail brand on a computer)', async p => { await calendar(p); await tap(p, DESK ? '#navPanelBrand' : '.title-icon'); }],
    ['about-pay', 'Pay: menu → brand', async p => { await pay(p); await about(p); }],
    ['tips-admin', 'Admin: Change a Shift ?', async p => { await admin(p); await tap(p, '#change-shift .btn-card-tips'); }],
    ['tips-pay', 'Pay: Your Hours ?', async p => { await pay(p); await tap(p, '.btn-card-tips[data-card="hours"]'); }],
    ['tips-settings', 'Settings: a section ?', async p => { await settings(p); await tap(p, '.btn-card-tips'); }],
    ['tips-trains', 'Trains: Changes ?', async p => { await trains(p); await tap(p, '#trChangesTips'); }],
    ['tips-ops', 'Operations: Daily Huddle ?', async p => { await ops(p); await tap(p, '.btn-card-tips[data-card="daily-huddle"]'); }],
    ['tips-newlink', 'New CEA Link: status ?', async p => { await newlink(p); await tap(p, '#nlStatusCard .btn-card-tips'); }],
    ['tips-selector', 'Links Selector: help', async p => { await selector(p); await tap(p, '.sp-sheet .btn-card-tips, #selectorHelpBtn, .selector-help-btn'); }],
    // ── The Calendar's own ──
    ['calendar-day', 'Calendar: tap today', async p => { await calendar(p); await tap(p, '.calendar-day.today'); }],
    ['calendar-month-jump', 'Calendar: tap the month', async p => { await calendar(p); await tap(p, '.month-year'); }],
    ['calendar-name-sheet', 'Calendar: the name picker', async p => { await calendar(p); await tap(p, '.sp-sub .fieldpick'); }],
    ['calendar-leave', 'Calendar: Annual Leave', async p => { await calendar(p); await tap(p, '#alBtn'); }],
    ['calendar-team-week', 'Team View: the week jump', async p => { await calendar(p); await tap(p, '#teamViewBtn'); await p.waitForSelector('.team-table'); await tap(p, '#tvWeekJump'); }],
    ['calendar-huddle', 'Calendar: #huddle (the Daily Huddle viewer)', async p => { await calendar(p); await p.evaluate(() => { location.hash = '#huddle'; }); await wait(p, 900); }],
    ['calendar-circular', 'Calendar: #circular (the Weekly Retail Circular viewer)', async p => { await calendar(p); await p.evaluate(() => { location.hash = '#circular'; }); await wait(p, 900); }],
    ['calendar-notice', 'Calendar: a one-time notice (Christmas, shown directly)', async p => { await calendar(p); await show(p, 'christmasNoticeLb'); await wait(p); }],
    ['calendar-notice-std', 'Calendar: an ordinary one-time notice (the timetable, shown directly)', async p => { await calendar(p); await show(p, 'timetableSoonNoticeLb'); await wait(p); }],
    ['calendar-photo', 'Calendar: a history notice\'s photo viewer (shown directly)', async p => { await calendar(p); await show(p, 'photoViewerLb'); await wait(p); }],
    ['menu', 'The ☰ menu (the rail on a computer)', async p => { await calendar(p); await menu(p); }],
    ['menu-notices', 'Menu → App Notices', async p => { await calendar(p); await menu(p); await tap(p, '.nav-panel-link--notices'); }],
    // ── Admin ──
    ['admin-name-sheet', 'Admin: the member picker', async p => { await admin(p); await tap(p, '#fieldMemberTrigger'); }],
    ['admin-week-picker', 'Admin: the week (date picker)', async p => { await admin(p); await tap(p, '#weekNavLabel'); }],
    ['admin-month-filter', 'Admin: Saved Changes → month filter', async p => { await admin(p); await openSection(p, 'overridesCard'); await wait(p); await tap(p, '#overridesMonthFilterTrigger, .overrides-month-filter'); }],
    ['admin-unsaved', 'Admin: a change staged, then a week away (unsaved dialog)', async p => { await admin(p);
        await p.locator('#day-cb-2026-12-10').check({ force: true }); await wait(p, 150); await p.locator('.day-row[data-date="2026-12-10"] .pill-annual_leave').click(); await wait(p, 150); await tap(p, '#nextWeekBtn'); }],
    ['admin-toast', 'Admin: the save toast (shown directly)', async p => { await admin(p); await p.evaluate(() => { const t = document.getElementById('saveToast'); if (t) { t.textContent = '✓ Saved 1 change for G. Miller'; t.classList.add('visible'); } }); await wait(p); }],
    // ── Settings ──
    ['settings-confirm', 'Settings: Remove your work email? (its confirm)', async p => { await settings(p);
        await dialog(p, 'confirmDialog', { title: 'Remove your work email?', message: 'Only you and the admin can see it. You can save it again at any time.', confirmLabel: 'Remove', danger: true }); await wait(p); }],
    // ── Pay ──
    ['pay-period-sheet', 'Pay: the payslip picker', async p => { await pay(p); await tap(p, '#periodSelectTrigger'); }],
    ['pay-grade-sheet', 'Pay: Your Settings → grade picker', async p => { await pay(p); await openSection(p, 'settingsCard'); await wait(p); await tap(p, '#settingsCard .fieldpick'); }],
    ['pay-notice', 'Pay: the Year to Date notice (shown directly)', async p => { await pay(p); await show(p, 'noticeYtdLightbox'); await wait(p); }],
    ['pay-data-owner', 'Pay: whose pay data (shown directly)', async p => { await pay(p); await show(p, 'dataOwnerLightbox'); await wait(p); }],
    ['pay-actuals', 'Pay: import payslip actuals (shown directly)', async p => { await pay(p); await show(p, 'actualsLightbox'); await wait(p); }],
    ['pay-restore-confirm', 'Pay: Restore a backup (its confirm)', async p => { await pay(p);
        await dialog(p, 'confirmDialog', { title: 'Replace your pay data?', message: 'Restoring replaces what is on this device — it does not merge.', confirmLabel: 'Restore', danger: true }); await wait(p); }],
    ['pay-prompt', 'The app\'s prompt (Link Designer\'s naming, on Pay)', async p => { await pay(p);
        await dialog(p, 'promptDialog', { title: 'Save a copy as…', message: 'Name for the copy:', defaultValue: 'Option A (copy)', confirmLabel: 'Save' }); await wait(p); }],
    // ── Trains ──
    ['trains-lookup', 'Trains: a journey asked', async p => { await trains(p); await p.locator('#trLookupInput').fill('Aylesbury 17:15'); await p.locator('.tr-jr-first').waitFor(); await wait(p); }],
    // ── Operations ──
    ['ops-date-picker', 'Operations: the Huddle date (date picker)', async p => { await ops(p); await p.evaluate(() => import('./date-picker.js').then(m => m.openDatePicker(/** @type {HTMLInputElement} */ (document.getElementById('huddleDate'))))); await wait(p); }],
    ['ops-grade-filter', 'Operations: Account Status → grade filter', async p => { await ops(p); await openSection(p, 'accountStatusCard'); await wait(p); await tap(p, '#acctGradeFilterTrigger'); }],
    ['ops-reset-choice', 'Operations: reset a password (its choice dialog)', async p => { await ops(p);
        await p.evaluate(() => { import('./overlay.js').then(m => m.confirmWithOption({ title: 'Reset G. Miller’s password?', message: 'Their password goes back to their surname, and every device they are signed in on is signed out within the hour.', confirmLabel: 'Reset password', danger: true,
            option: { label: 'Their phone was lost or stolen', hint: 'Sends them no notice, and forgets that phone’s notifications.' } })); }); await wait(p); }],
    // ── The Links Selector ──
    ['selector-month-jump', 'Links Selector: tap the month', async p => { await selector(p); await tap(p, '.month-year'); }],
    ['selector-day', 'Links Selector: tap a day', async p => { await selector(p); await tap(p, '.calendar-day:not(.other-month)'); }],
    // ── New CEA Link ──
    ['newlink-pdf', 'New CEA Link: a pack file', async p => { await newlink(p); await openSection(p, 'nlPackCard'); await wait(p); await tap(p, '#nlPackCard a, #nlPackCard button.nl-file, #nlPackCard .nl-pack-row'); await wait(p, 900); }],
];

/** The topmost open surface's measures. */
function measure() {
    const shown = (/** @type {Element} */ e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const surfaces = [...document.querySelectorAll('.lb-overlay.visible .lb-content, .lb-overlay.open .lb-content, .nav-panel.open, #navPanel.open, .save-toast.visible, #saveToast.visible')].filter(shown);
    const s = surfaces.at(-1);
    if (!s) return null;
    const cs = getComputedStyle(s), r = s.getBoundingClientRect();
    const firstOf = (/** @type {string} */ q) => [...s.querySelectorAll(q)].find(shown);
    const title = firstOf('h1, h2, h3, .lb-title, .lightbox-app-name, .picker-title, .dp-title, [id$="Title"]');
    const body = [...s.querySelectorAll('p, li, .lb-body, .notice-body, .lb-message')].find(x => shown(x) && (x.textContent ?? '').trim().length > 20);
    const t = title && getComputedStyle(title), b = body && getComputedStyle(body);
    const buttons = [...s.querySelectorAll('button, a.btn-action, a.notice-cta, .lb-actions a, a.al-lb-link')].filter(x => shown(x) && !x.matches('.lb-close, .picker-opt, .dp-day, [class*="dp-"]:not(.dp-quick-btn)'))
        .slice(0, 6).map(x => { const c = getComputedStyle(x), q = x.getBoundingClientRect();
            return { text: (x.textContent ?? '').trim().slice(0, 28), h: Math.round(q.height), size: c.fontSize, weight: c.fontWeight, bg: c.backgroundColor, color: c.color, radius: c.borderTopLeftRadius }; });
    const close = /** @type {Element|undefined} */ (firstOf('.lb-close'));
    const cr = close?.getBoundingClientRect();
    return {
        surface: `${s.tagName.toLowerCase()}.${[...s.classList].join('.')}`, w: Math.round(r.width), h: Math.round(r.height),
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(Math.min(r.height, innerHeight - r.top)) },
        pad: cs.padding, radius: cs.borderTopLeftRadius, bg: cs.backgroundColor,
        title: t ? { text: (title?.textContent ?? '').trim().slice(0, 40), size: t.fontSize, weight: t.fontWeight, lh: t.lineHeight, color: t.color } : null,
        body: b ? { size: b.fontSize, lh: b.lineHeight, color: b.color } : null,
        close: cr ? { w: Math.round(cr.width), h: Math.round(cr.height), right: Math.round(r.right - cr.right), top: Math.round(cr.top - r.top) } : null,
        // Where the words start: the title's left and top inside the panel, and the first act's left.
        inset: title ? { left: Math.round(/** @type {Element} */ (title).getBoundingClientRect().left - r.left), top: Math.round(/** @type {Element} */ (title).getBoundingClientRect().top - r.top) } : null,
        buttons,
    };
}

const metricsFile = `${OUT}metrics.json`;
for (const [name, how, open] of ITEMS) {
    test(`cover ${name}`, async ({ page }) => {
        test.setTimeout(60_000);
        await open(page);
        await wait(page, 500);
        await page.screenshot({ path: `${OUT}${name}.png` });
        const m = await page.evaluate(measure);
        // The panel alone, for the comparison sheet (coverage-sheet.mjs lays every pop-up at one scale).
        if (m?.rect) await page.screenshot({ path: `${OUT}${name}.panel.png`, clip: { x: m.rect.x, y: m.rect.y, width: m.rect.w, height: m.rect.h } });
        // One file, merged as each test finishes (one worker writes at a time: the config runs these serially).
        const all = existsSync(metricsFile) ? JSON.parse(readFileSync(metricsFile, 'utf8')) : {};
        all[name] = { how, ...m };
        writeFileSync(metricsFile, JSON.stringify(all, null, 1));
        console.log(`COVER ${name} — ${m ? `${m.surface} ${m.w}×${m.h}` : 'no pop-up surface (a page state)'}`);
    });
}
