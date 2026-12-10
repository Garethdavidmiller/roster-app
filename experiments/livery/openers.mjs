// @ts-check
// THE PAGE OPENERS the Satin walks share (coverage.spec.mjs, laptop-audit.spec.mjs): each page opened the way its own
// e2e opens it, signed in as the page needs — the Calendar on a member's fixture roster with no Firebase session, the
// member pages on G. Miller's member session, Operations and the Links Selector on the admin's — the switch on, the
// clock fixed, every one-time notice and prompt already seen. One home, so two walks cannot open a page two ways (the
// laptop audit's first run seeded one session for every page and photographed ten sign-in screens).
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, stubUsageReads, stubPerfReads } from '../../e2e/helpers.js';

/** @typedef {import('@playwright/test').Page} Page */
export const ADMIN = CONFIG.ADMIN_NAMES[0];
export const ME = 'G. Miller';

export const on = (/** @type {Page} */ p) => p.addInitScript(() => {
    for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
        'myb_links_welcome_seen', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
});

export const wait = (/** @type {Page} */ p, ms = 450) => p.waitForTimeout(ms);

export const calendar = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 10, 9, 0)); await seedCalendarMember(p, ADMIN); await suppressCalendarNotices(p); await on(p);
    await p.goto('/'); await p.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' }); await wait(p, 600); };

export const admin = async (/** @type {Page} */ p) => {
    await p.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
        { id: 'a', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '14:45-22:00', note: '' },
        { id: 'b', memberName: 'G. Miller', date: '2026-12-19', type: 'shift', value: '06:20-14:50', note: '', source: 'roster_import' },
        { id: 'c', memberName: 'G. Miller', date: '2026-12-22', type: 'annual_leave', value: 'AL', note: '' }] }); });
    await seedMemberSession(p, ME); await on(p); await p.goto('/admin.html'); await p.locator('.day-row').first().waitFor(); await wait(p, 600);
};

export const settings = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/settings.html'); await p.locator('.sp-page-head').first().waitFor(); await wait(p, 600); };

export const pay = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, ME); await on(p);
    await p.goto('/paycalc.html'); await p.locator('#netDisplay').filter({ hasText: '£' }).waitFor(); await wait(p, 600); };

export const trains = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedMemberSession(p, ME); await on(p);
    await p.goto('/trains.html'); await p.locator('#trChanges *').first().waitFor({ state: 'attached' }); await wait(p, 600); };

export const ops = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 11, 8, 9, 0)); await seedSession(p, ADMIN); await on(p); await stubPerfReads(p); await stubUsageReads(p);
    await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await wait(p, 800); };

export const selector = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(p, ADMIN); await on(p);
    await p.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await p.locator('.month-year').waitFor(); await wait(p, 600); };

export const newlink = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/newlink.html'); await p.locator('.nl-name-title').first().waitFor(); await wait(p, 600); };

/** Team Week View: the Calendar, then its Team button. @param {Page} p */
export const team = async (p) => { await calendar(p); await p.locator('#teamViewBtn').click({ timeout: 5000 }); await p.locator('.team-table').first().waitFor({ timeout: 8000 }); await wait(p, 600); };
/** A guide page (no session needed; the switch on). @param {Page} p */
export const guide = async (p) => { await on(p); await p.goto('/staff-guide.html'); await p.locator('main').first().waitFor(); await wait(p, 600); };
/** Admin's sign-in, as a computer meets it with nobody signed in. @param {Page} p */
export const signin = async (p) => { await on(p); await p.goto('/admin.html'); await p.locator('#loginOverlay, .login-overlay').first().waitFor({ state: 'attached' }); await wait(p, 800); };
/** The Calendar's front door, with nobody signed in. @param {Page} p */
export const frontdoor = async (p) => { await p.clock.setFixedTime(new Date(2026, 11, 10, 9, 0)); await on(p); await p.goto('/'); await wait(p, 1500); };
