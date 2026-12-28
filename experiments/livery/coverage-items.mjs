// EVERY POP-UP, by name, and what opens it: coverage.spec.mjs photographs each on a phone, a tablet and a computer, and
// sizes.spec.mjs through every window size.
import { mountNotices } from '../../e2e/helpers.js';
import { wait, calendar, admin, settings, pay, ops, selector, newlink } from './openers.mjs';

/** @typedef {import('@playwright/test').Page} Page */
const tap = async (/** @type {Page} */ p, /** @type {string} */ sel) => { await p.locator(sel).first().click(); await wait(p); };
/** Show a lightbox as `createLightbox` does (its classes), without its opener — for notices whose dates have passed. */
const show = (/** @type {Page} */ p, /** @type {string} */ id) => p.evaluate(i => {
    const o = document.getElementById(i); if (!o) throw new Error(`no #${i}`);
    o.classList.add('visible'); o.classList.add('open'); document.body.classList.add('lb-open');
}, id);
/** The drawer on a phone; on a computer the menu is the rail, always shown. */
const rail = async (/** @type {Page} */ p) => !(await p.locator('#navMenuBtn').isVisible().catch(() => false));
const menu = async (/** @type {Page} */ p) => { if (!await rail(p)) await tap(p, '#navMenuBtn'); };
const about = async (/** @type {Page} */ p) => { await menu(p); await tap(p, '#navPanelBrand'); };
/** The app's own confirm/prompt/choice dialogs (overlay.js), with a real caller's words. */
const dialog = (/** @type {Page} */ p, /** @type {string} */ fn, /** @type {object} */ opts) =>
    p.evaluate(([f, o]) => { import('./overlay.js').then(m => /** @type {any} */ (m)[/** @type {string} */ (f)](o)); }, /** @type {const} */ ([fn, opts]));

const openSection = (/** @type {Page} */ p, /** @type {string} */ id) => p.evaluate(i => {
    const c = document.getElementById(i); const t = /** @type {HTMLElement|null} */ (c?.querySelector('.card-header-toggle'));
    if (t && t.getAttribute('aria-expanded') !== 'true' && !c?.querySelector('.card-collapsible-body.open, .collapsible-body.open')) t.click();
}, id);

/** name → [what opens it, the opener] */
/** @type {Array<[string, string, (p: Page) => Promise<void>]>} */
export const ITEMS = [
    // ── The shared pop-ups, in each page that carries them ──
    ['about-calendar', 'Calendar: the page tile (rail brand on a computer)', async p => { await calendar(p); await tap(p, await rail(p) ? '#navPanelBrand' : '.title-icon'); }],
    ['about-pay', 'Pay: menu → brand', async p => { await pay(p); await about(p); }],
    ['tips-admin', 'Admin: Change a Shift ?', async p => { await admin(p); await tap(p, '#change-shift .btn-card-tips'); }],
    ['tips-pay', 'Pay: Your Hours ?', async p => { await pay(p); await tap(p, '.btn-card-tips[data-card="hours"]'); }],
    ['tips-settings', 'Settings: a section ?', async p => { await settings(p); await tap(p, '.btn-card-tips'); }],
    ['tips-ops', 'Operations: Daily Huddle ?', async p => { await ops(p); await p.locator('[aria-controls="huddle-section-body"], #huddleChevron').first().click(); await tap(p, '.btn-card-tips[data-card="daily-huddle"]'); }],
    ['tips-newlink', 'New CEA Link: status ?', async p => { await newlink(p); await tap(p, '#nlStatusCard .btn-card-tips'); }],
    ['tips-selector', 'Links Selector: help', async p => { await selector(p); await tap(p, '.sp-sheet .btn-card-tips, #selectorHelpBtn, .selector-help-btn'); }],
    // ── The Calendar's own ──
    ['calendar-day', 'Calendar: tap today', async p => { await calendar(p); await tap(p, '.calendar-day.today'); }],
    ['calendar-period', 'Calendar: a payday → Your period in numbers', async p => { await calendar(p); await tap(p, '.calendar-day:not(.other-month)[data-payday-iso]'); await tap(p, '#dayDetailPeriodBtn'); }],
    ['calendar-month-jump', 'Calendar: tap the month', async p => { await calendar(p); await tap(p, '.month-year'); }],
    ['calendar-name-sheet', 'Calendar: the name picker', async p => { await calendar(p); await tap(p, '.sp-sub .fieldpick'); }],
    ['calendar-leave', 'Calendar: Annual Leave', async p => { await calendar(p); await tap(p, '#alBtn'); }],
    ['calendar-travel', 'Calendar: 🚆 Travel', async p => { await calendar(p); await tap(p, '#travelBtn'); }],
    ['calendar-team-week', 'Team View: the week jump', async p => { await calendar(p); await tap(p, '#teamViewBtn'); await p.waitForSelector('.team-table'); await tap(p, '#tvWeekJump'); }],
    ['calendar-huddle', 'Calendar: #huddle (the Daily Huddle viewer)', async p => { await calendar(p); await p.evaluate(() => { location.hash = '#huddle'; }); await wait(p, 900); }],
    ['calendar-circular', 'Calendar: #circular (the Weekly Retail Circular viewer)', async p => { await calendar(p); await p.evaluate(() => { location.hash = '#circular'; }); await wait(p, 900); }],
    ['menu-info', 'Menu, on another page: a document with nothing uploaded (the info panel)', async p => { await admin(p); await menu(p); await tap(p, '.nav-panel-link--circular'); await wait(p, 900); }],
    ['not-found', 'An address with no page (404.html)', async p => { await p.goto('/404.html'); await wait(p, 400); }],
    ['calendar-notice', 'Calendar: a one-time notice (Christmas, shown directly)', async p => { await calendar(p); await mountNotices(p, 'index.html'); await show(p, 'christmasNoticeLb'); await wait(p); }],
    ['calendar-notice-std', 'Calendar: an ordinary one-time notice (Team View, shown directly)', async p => { await calendar(p); await mountNotices(p, 'index.html'); await show(p, 'teamNoticeLb'); await wait(p); }],
    ['calendar-photo', 'Calendar: a history notice\'s photo viewer (shown directly)', async p => { await calendar(p); await show(p, 'photoViewerLb'); await wait(p); }],
    ['menu', 'The ☰ menu (the rail on a computer)', async p => { await calendar(p); await menu(p); }],
    ['menu-notices', 'Menu → App Notices', async p => { await calendar(p); await menu(p); await tap(p, '.nav-panel-link--notices'); }],
    ['menu-glossary', 'Menu → Glossary', async p => { await calendar(p); await menu(p); await tap(p, '.nav-panel-link--glossary'); }],
    ['menu-glossary-none', 'Menu → Glossary: a search that finds nothing', async p => { await calendar(p); await menu(p); await tap(p, '.nav-panel-link--glossary'); await p.locator('.tips-lb-top .picker-search-input').fill('zebra'); await wait(p, 300); }],
    // ── Admin ──
    ['admin-name-sheet', 'Admin: the member picker', async p => { await admin(p); await tap(p, '#fieldMemberTrigger'); }],
    ['admin-week-picker', 'Admin: the week (date picker)', async p => { await admin(p); await tap(p, '#weekNavLabel'); }],
    ['admin-month-filter', 'Admin: Saved Changes → month filter', async p => { await admin(p); await openSection(p, 'overridesCard'); await wait(p); await tap(p, '#overridesMonthFilterTrigger, .overrides-month-filter'); }],
    ['admin-unsaved', 'Admin: a change staged, then a week away (the discard question)', async p => { await admin(p);
        await p.locator('#day-cb-2026-12-10').check({ force: true }); await wait(p, 150); await p.locator('.day-row[data-date="2026-12-10"] .pill-annual_leave').click(); await wait(p, 150); await tap(p, '#nextWeekBtn'); }],
    ['admin-toast', 'Admin: the save toast (shown directly)', async p => { await admin(p); await p.evaluate(() => { const t = document.getElementById('saveToast'); if (t) { t.textContent = '✓ Saved 1 change for G. Miller'; t.classList.add('visible'); } }); await wait(p); }],
    // ── Settings ──
    ['settings-confirm', 'Settings: Remove your work email? (its confirm)', async p => { await settings(p);
        await dialog(p, 'confirmDialog', { title: 'Remove your work email?', message: 'Only you and the admin can see it. You can save it again at any time.', confirmLabel: 'Remove', danger: true }); await wait(p); }],
    // ── Pay ──
    ['pay-period-sheet', 'Pay: the payslip picker', async p => { await pay(p); await tap(p, '#periodSelectTrigger'); }],
    ['pay-grade-sheet', 'Pay: Your Settings → grade picker', async p => { await pay(p); await openSection(p, 'settingsCard'); await wait(p); await tap(p, '#settingsCard .fieldpick'); }],
    ['pay-notice', 'Pay: the Holiday Pay Premium notice (shown directly)', async p => { await pay(p); await mountNotices(p, 'paycalc.html'); await show(p, 'hppNoticeLb'); await wait(p); }],
    ['pay-data-owner', 'Pay: whose pay data (shown directly)', async p => { await pay(p); await show(p, 'dataOwnerLightbox'); await wait(p); }],
    ['pay-actuals', 'Pay: import payslip actuals (shown directly)', async p => { await pay(p); await show(p, 'actualsLightbox'); await wait(p); }],
    ['pay-restore-confirm', 'Pay: Restore a backup (its confirm)', async p => { await pay(p);
        await dialog(p, 'confirmDialog', { title: 'Replace your pay data?', message: 'Restoring replaces what is on this device — it does not merge.', confirmLabel: 'Restore', danger: true }); await wait(p); }],
    ['pay-prompt', 'The app\'s prompt (overlay.js), on Pay', async p => { await pay(p);
        await dialog(p, 'promptDialog', { title: 'Save a copy as…', message: 'Name for the copy:', defaultValue: 'Option A (copy)', confirmLabel: 'Save' }); await wait(p); }],
    // ── Operations ──
    ['ops-date-picker', 'Operations: the Huddle date (date picker)', async p => { await ops(p); await p.evaluate(() => import('./date-picker.js').then(m => m.openDatePicker(/** @type {HTMLInputElement} */ (document.getElementById('huddleDate'))))); await wait(p); }],
    ['ops-grade-filter', 'Operations: Account Status → grade filter', async p => { await ops(p); await openSection(p, 'accountStatusCard'); await wait(p); await tap(p, '#acctGradeFilterTrigger'); }],
    ['ops-reset-choice', 'Operations: reset a password (its choice dialog)', async p => { await ops(p);
        await p.evaluate(() => { import('./overlay.js').then(m => m.confirmWithOption({ title: 'Reset G. Miller’s password?', message: 'Their password goes back to their surname, and every device they are signed in on is signed out within the hour.', confirmLabel: 'Reset password', danger: true,
            option: { label: 'Their phone was lost or stolen', hint: 'Sends them no notice, and forgets that phone’s notifications.' } })); }); await wait(p); }],
    ['ops-code-ask', 'Operations: Give a code (its question)', async p => { await ops(p);
        await p.evaluate(() => { Promise.all([import('./overlay.js'), import('./operations-code.js')]).then(([o, c]) => o.confirmWithOption(c.codeQuestion('Q. Example'))); }); await wait(p); }],
    ['ops-code-shown', 'Operations: a lost phone’s one-time code, shown once', async p => { await ops(p);
        await p.evaluate(() => { import('./operations-code.js').then(c => c.showCode('J7KM-42PX-QT', c.codeGiven('Q. Example', { ok: true, code: '', lostDevice: true, revoked: true, pushReleaseFailed: true, expiresAt: '2026-12-28T09:05:00Z' }, { lostDevice: true }))); }); await wait(p); }],
    // ── The Links Selector ──
    ['selector-month-jump', 'Links Selector: tap the month', async p => { await selector(p); await tap(p, '.month-year'); }],
    ['selector-day', 'Links Selector: tap a day', async p => { await selector(p); await tap(p, '.calendar-day:not(.other-month)'); }],
    // ── New CEA Link ──
    ['newlink-film', 'New CEA Link: the film, started from a stop', async p => { await newlink(p); await tap(p, '.nl-stop:nth-child(1), .nl-stop'); await wait(p, 2500); }],
    ['newlink-pdf', 'New CEA Link: a pack file', async p => { await newlink(p); await openSection(p, 'nlPackCard'); await wait(p); await tap(p, '#nlPackCard a, #nlPackCard button.nl-file, #nlPackCard .nl-pack-row'); await wait(p, 900); }],
];
