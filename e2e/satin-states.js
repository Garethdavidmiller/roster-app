// @ts-check
// EVERY STATE OF EVERY PAGE, one opener each, signed in as each page needs, on fixture data. A state that depends on the day holds its clock.
// satin-states.spec.js holds each to "no paper with nothing on it"; experiments/livery photographs them (states.spec.mjs,
// sizes.spec.mjs). A new page state joins here (SATIN_DESIGN_LANGUAGE.md §0.4).
import { withRosterRows, withInventedMember, withManagers, withOtherStaff } from './fixtures.js';
import { alSheetFixture, AL_SHEET_PEOPLE } from './al-sheet-fixture.js';
import { openInvented, savedPayslips, variedPayslips, savedHours, walkCheck, YTD_18_DEC, YTD_15_JAN } from './paycalc-helpers.js';
import { lineMoveFixture, MOVE_TODAY } from './line-move-fixture.js';
import { CONFIG } from '../roster-data.js';
import { chosenProposal } from '../newlink-config.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, stubPerfReads, stubUsageReads, openRosterReview } from './helpers.js';

const ADMIN = CONFIG.ADMIN_NAMES[0];
const ME = 'G. Miller';
/** Every first-visit notice answered. @param {import('@playwright/test').Page} p */
export const on = p => p.addInitScript(() => {
    for (const k of ['myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
        'myb_pc_ns_migrated', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
});
/** @typedef {import('@playwright/test').Page} Page */
/** @type {(p: Page, sel: string) => Promise<void>} */
export const tap = async (p, sel) => { await p.locator(sel).first().click(); await p.waitForTimeout(450); };
/** Is the menu the rail here (a computer), with no ☰ to tap? @type {(p: Page) => Promise<boolean>} */
const rail = async p => !(await p.locator('#navMenuBtn').isVisible().catch(() => false));
/** Open a card page's section by its id. @type {(p: Page, id: string) => Promise<void>} */
const openCard = (p, id) => p.evaluate(i => {
    const c = document.getElementById(i);
    const t = c?.querySelector('.card-header-toggle, .collapse-chevron');
    if (t && t.getAttribute('aria-expanded') !== 'true' && !c?.querySelector('.card-collapsible-body.open')) /** @type {HTMLElement} */ (t).click();
}, id);

// Ready when the month is drawn — `.sf-body` is Satin's, so today's design (a stuck bar's 'today' photo) waits on the day itself.
export const calendar = async (/** @type {Page} */ p) => { await seedCalendarMember(p, ADMIN); await suppressCalendarNotices(p); await on(p); await p.goto('/'); await p.locator('.calendar-day:not(.other-month)').first().waitFor({ state: 'attached' }); };
/** The day panel of a day WORKED, on LEAVE or at REST: the clock is held and the day recorded, or in another month this opened
 *  another state (26 Dec 2026). @param {string} type @param {string} value @param {string} shows the class of its cell */
const dayOf = (type, value, shows) => async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date(2026, 8, 16, 9, 0)); await p.addInitScript(d => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [d] }); }, { id: 'w', memberName: 'G. Miller', date: '2026-09-16', type, value, note: '' });
    await calendar(p); await tap(p, `.calendar-day.today.${shows}`); await p.locator('#dayDetailLightbox.open').waitFor(); };
const workedDay = dayOf('shift', '14:00-22:30', 'late-shift');
/** "Your Period in Numbers", opened from 25 September's payday, a change of most kinds in its dates. @param {string} tab */
const periodOf = tab => async (/** @type {Page} */ p) => {
    await p.clock.setFixedTime(new Date(2026, 8, 16, 9, 0));
    await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [['2026-08-26', 'annual_leave', 'AL'], ['2026-09-02', 'other', 'TRG'], ['2026-09-06', 'rdw', '08:00-16:30'], ['2026-09-09', 'sick', 'SICK'], ['2026-09-10', 'shift', '22:00-06:30']]
        .map(([date, type, value]) => ({ id: date, memberName: 'G. Miller', date, type, value, note: '' })) }); });
    await calendar(p); await tap(p, '.calendar-day:not(.other-month)[data-payday-iso="2026-09-25"]'); await tap(p, '#dayDetailPeriodBtn');
    await p.locator('#periodSheet.open .pn-body[aria-busy="false"]').waitFor(); await tap(p, `.pn-tab:text("${tab}")`); await p.locator('.pn-body[aria-busy="false"]').waitFor();
};
/** 8 December's own type, pressed: it is saved. */
const SAVED_SHIFT = '.day-row[data-date="2026-12-08"] .type-pill-btn[data-type="shift"][aria-pressed="true"]';
export const admin = async (/** @type {Page} */ p, docs = true, query = '') => {
    await p.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));
    if (docs) await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
        { id: 'a', memberName: 'G. Miller', date: '2026-12-08', type: 'shift', value: '14:00-22:30', note: '' },
        { id: 'b', memberName: 'G. Miller', date: '2026-12-12', type: 'rdw', value: '07:00-15:00', note: '' },
        { id: 'c', memberName: 'G. Miller', date: '2026-12-22', type: 'annual_leave', value: 'AL', note: '' },
        { id: 'd', memberName: 'G. Miller', date: '2026-12-29', type: 'sick', value: 'SICK', note: '' }] }); });
    await seedMemberSession(p, ME); await on(p); await p.goto('/admin.html' + query); await p.locator('.day-row').first().waitFor(); await p.waitForTimeout(500);
    if (docs) await p.locator(SAVED_SHIFT).waitFor({ state: 'attached' });   // this week's saved days are in
};
const settings = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/settings.html'); await p.locator('.sp-page-head, #contactCard').first().waitFor(); };   // the head is Satin's; #contactCard both
export const pay = async (/** @type {Page} */ p, now = '2026-11-07T09:00:00Z') => {
    await p.clock.setFixedTime(new Date(now)); await seedMemberSession(p, ME); await on(p); await p.goto('/paycalc.html'); await p.waitForTimeout(1800);
    const b = p.locator('#fillFromRosterBtn'); if (await b.isVisible().catch(() => false)) { await b.click(); await p.waitForTimeout(600); }
};
export const selector = async (/** @type {Page} */ p, code = chosenProposal().code) => { await p.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(p, ADMIN); await on(p); await p.goto(`/links-selector.html?proposal=${code}&line=7`); await p.locator('.month-year').waitFor(); };
export const newlink = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/newlink.html'); await p.locator('#nlWeeksCard').first().waitFor(); };

/** Tick a day and give it a type. @type {(p: Page, date: string, type: string) => Promise<void>} */
const typed = async (p, date, type) => { await p.locator(`#day-cb-${date}`).check({ force: true }); await p.waitForTimeout(200); await p.locator(`.day-row[data-date="${date}"] .pill-${type}`).click(); await p.waitForTimeout(450); };
/** A page that is not for this login, and the card that says so. @param {Page} p @param {string} name @param {string} url */
const refused = async (p, name, url) => { await seedMemberSession(p, name); await on(p); await p.goto(url); await p.locator('.role-card:not(.hidden)').waitFor(); };
/** Admin as a manager, who has no line of their own to open on: nobody is chosen (27 Dec 2026). */
const asManager = async (/** @type {Page} */ p) => {
    const n = await withInventedMember(p, { name: 'M. Maexample', role: 'Management', hidden: true, managerOnly: true }); await withManagers(p, [n]);
    await p.clock.setFixedTime(new Date(2026, 11, 9, 9, 0)); await seedMemberSession(p, n); await on(p); await p.goto('/admin.html'); await p.locator('#overrideTableBody', { hasText: 'Choose a name' }).waitFor({ state: 'attached' }); await p.waitForTimeout(500);
};
/** "Booked leave on a new line", checked, every fold open: invented people (line-move-fixture.js). */
const lineMove = async (/** @type {Page} */ p) => {
    const fx = lineMoveFixture();
    await p.clock.setFixedTime(new Date(`${MOVE_TODAY}T09:00:00Z`)); await withRosterRows(p, fx.rows);
    await p.addInitScript(rows => { const w = /** @type {any} */ (window); w.__E2E = { authUser: true, docs: [], writesLand: true, docsByQuery: { overrides: rows, leaveMoves: [] } }; }, fx.records);
    await seedSession(p, ADMIN); await on(p); await p.goto('/operations.html'); await tap(p, '#lineMoveChevron'); await tap(p, '#lineMoveCheckBtn'); await p.waitForTimeout(500);
    await p.locator('#lineMoveCard details').evaluateAll(ds => ds.forEach(d => { /** @type {HTMLDetailsElement} */ (d).open = true; }));
};

/** The leave sheet checked against the app, every person's fold open: invented people (al-sheet-fixture.js). */
const alSheet = async (/** @type {Page} */ p) => {
    const fx = await alSheetFixture();
    await withRosterRows(p, AL_SHEET_PEOPLE);
    await p.addInitScript(rows => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: [], writesLand: true, docsByQuery: { overrides: rows } }; }, fx.records);
    await p.route(/getAccountSetupGaps|getSignInStats/, r => r.abort('failed'));
    await seedSession(p, ADMIN); await on(p); await p.goto('/operations.html'); await tap(p, '#alSheetChevron');
    await p.locator('#alSheetFileInput').setInputFiles({ name: 'leave-2026.leave.json', mimeType: 'application/json', buffer: Buffer.from(fx.text) });
    await tap(p, '#alSheetCheckBtn'); await p.locator('#alSheetResult .al-sheet-answer').first().waitFor({ state: 'attached' });
    await p.locator('#alSheetResult details').evaluateAll(ds => ds.forEach(d => { /** @type {HTMLDetailsElement} */ (d).open = true; }));
    await p.locator('#alSheetResult').scrollIntoViewIfNeeded(); await p.waitForTimeout(300);
};
/** The payslip check on the 18 Dec 2026 payslip, in hand, walked as far as `taps` (paycalc-helpers.js → walkCheck).
 *  @param {string|null} taps null: the card left folded @param {Record<string, unknown>} [hours] @param {Record<string, string>} [ytd] none: its tax is rough, so the pay before tax is asked first */
const check = (taps, hours = {}, ytd = YTD_18_DEC, fields = {}) => async (/** @type {Page} */ p) => {
    await openInvented(p, { name: 'C. Checkexample', clock: '2026-12-19T09:00:00Z', payday: '2026-12-18', fields,
        seed: { p59: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0, ...hours }), ...ytd },   // Saturday, Sunday and the rest day worked are the calendar's
        docs: [{ id: 'o1', memberName: 'C. Checkexample', date: '2026-12-03', type: 'rdw', value: '07:00-15:00', source: 'manual' }] });
    if (taps !== null) await walkCheck(p, taps);
};
/** A supervisor, whose payslip may have used an ambassador's rate (paycalc-check-rate.js). */
const CES = { role: 'CES', rosterType: 'ces' };
/** …and on the 15 January payslip, which carries the 2025/26 premium. @param {string} taps */
const january = taps => async (/** @type {Page} */ p) => {
    await openInvented(p, { name: 'C. Checkexample', clock: '2027-01-12T09:00:00Z', payday: '2027-01-15',
        seed: { ...variedPayslips(37, 49), p60: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0 }), ...YTD_15_JAN },
        docs: [{ id: 'o1', memberName: 'C. Checkexample', date: '2026-12-29', type: 'rdw', value: '07:00-15:00', source: 'manual' }] });
    await walkCheck(p, taps);
};
/** …on the 15 January payslip, its premium on record, after a December one said to be short of `ask` (paycalc-check-owed.js); on that December one, once January's has them (`late`); or on 12 February's,
 *  January's having no premium. @param {string|null} taps @param {{ ask?: string, late?: string, on?: 59|60|61, noPremium?: boolean, ytd?: Record<string, string> }} [o] */
const owed = (taps, { ask = 'hours rdw:0', late, on = 60, noPremium = false, ytd = YTD_15_JAN } = {}) => async (/** @type {Page} */ p) => {
    await openInvented(p, { name: 'C. Checkexample', clock: on === 61 ? '2027-02-13T09:00:00Z' : '2027-01-16T09:00:00Z', payday: { 59: '2026-12-18', 60: '2027-01-15', 61: '2027-02-12' }[on],
        seed: { ...(noPremium ? variedPayslips(37, 49) : { hpp_actual_2025_26: '240.00', hpp_inc_2025_26: '1' }), p59: savedHours({ satH: 0, otH: 2, otM: 30, rdwH: 8, askAbout: noPremium ? null : ask }),
            p60: savedHours({ satH: 0, otH: 6, otM: 30, rdwH: 0, askAbout: noPremium ? 'hours hpp:0' : late ?? null }), p61: savedHours({ satH: 0, otH: 0, otM: 0, rdwH: 0 }), ...ytd },
        docs: [{ id: 'o1', memberName: 'C. Checkexample', date: '2026-12-03', type: 'rdw', value: '07:00-15:00', source: 'manual' }] });
    if (taps !== null) await walkCheck(p, taps);
};
/** The longest names a roster could hold, a Boxing Day and a busy week, for the harder half of each page. */
const LONG = 'W. Featherstonehaugh-Marchbanks';
const big = { satH: 24, sunH: 36, sunM: 45, bhH: 16, otH: 42, otM: 15, rdwH: 48, rdwM: 30, peer: 6, otherAdj: -1234.56, actualNet: 5432.1 };

/** @type {Record<string, (p: Page) => Promise<void>>} */
export const STATES = {
    // ── The Calendar ──
    'calendar-month': calendar,
    'calendar-next-month': async p => { await calendar(p); await tap(p, '#nextMonth'); },   // only #nextMonth: Satin moves the arrows into the header, where `button:last-of-type` is the name picker
    'calendar-day-worked': workedDay,
    'calendar-day-rest': dayOf('correction', 'RD', 'rest-day'),
    'calendar-day-leave': dayOf('annual_leave', 'AL', 'al-day'),
    'calendar-month-sheet': async p => { await calendar(p); await tap(p, '.month-year'); },
    'calendar-month-end': async p => { await STATES['calendar-month-sheet'](p); const next = p.locator('#monthJumpNext'); for (let year = 0; year < 9 && await next.getAttribute('aria-disabled') === 'false'; year++) await next.click();
        await p.locator('#monthJumpNext[aria-disabled="true"]').waitFor(); await p.waitForTimeout(250); },
    'calendar-name-sheet': async p => { await calendar(p); await tap(p, '.sp-sub .fieldpick, :has(> #teamMemberSelect) > .fieldpick'); },   // Satin's sub-head, or today's own picker
    'calendar-team': async p => { await calendar(p); await tap(p, '#teamViewBtn'); await p.waitForSelector('.team-table'); },
    // The same card with LESS in it: a shared card is checked at its emptiest too, where paper with nothing on it shows.
    'calendar-team-ces': async p => { await calendar(p); await tap(p, '#teamViewBtn'); await p.getByRole('tab', { name: 'CES', exact: true }).click(); await p.waitForTimeout(450); },
    // …and at its FULLEST, a list opened above the week: what grows is where a card held to the screen is cut short.
    'calendar-on-with': async p => { await workedDay(p); await tap(p, '#dayDetailTeamBtn'); await p.waitForSelector('#tvOnWith'); },
    // One sheet of numbers from the payday's own panel, two of its three tabs: a payslip's dates, and the tax year's many rows.
    'calendar-period': periodOf('Paid 25 Sep'),
    'calendar-period-year': periodOf('Year to'),
    'calendar-team-failed': async p => { await seedCalendarMember(p, ADMIN); await suppressCalendarNotices(p); await on(p); await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { failGetDocs: true }); });
        await p.goto('/'); await p.locator('.calendar-pending').waitFor(); await tap(p, '#teamViewBtn'); await p.locator('.tv-pending').waitFor(); },
    'calendar-leave': async p => { await calendar(p); await tap(p, '#alBtn'); },
    // A document with nothing uploaded yet, and one that could not be fetched: one card, whichever it is.
    'calendar-huddle-none': async p => { await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { huddleEmpty: true }); });
        await calendar(p); await p.evaluate(() => { location.hash = '#huddle'; }); await p.locator('.huddle-open-prompt').waitFor(); await p.waitForTimeout(450); },
    'calendar-circular-none': async p => { await calendar(p); await p.evaluate(() => { location.hash = '#circular'; }); await p.locator('.doc-viewer-empty').waitFor(); await p.waitForTimeout(450); },
    // On a computer the masthead is the rail's head, so About opens from the rail's brand.
    'calendar-about': async p => { await calendar(p); await tap(p, await rail(p) ? '#navPanelBrand' : '.title-icon'); },
    'calendar-signin': async p => { await on(p); await p.goto('/'); await p.locator('.cal-lock-card, #loginCard').first().waitFor(); await p.waitForTimeout(400); },
    'calendar-sync-failed': async p => { await calendar(p); await p.evaluate(() => { const h = document.querySelector('.calendar-header'); const c = document.createElement('button'); c.className = 'sync-chip sync-chip-error'; c.textContent = '⚠ Couldn’t update — try again'; h?.appendChild(c); }); },
    'calendar-travel': async p => { await calendar(p); await tap(p, '#travelBtn'); },
    // On a computer the menu is the rail, always shown, with no ☰ to tap.
    'menu': async p => { await calendar(p); if (!await rail(p)) await tap(p, '#navMenuBtn'); },
    'menu-notices': async p => { await calendar(p); if (!await rail(p)) await tap(p, '#navMenuBtn'); await tap(p, '.nav-panel-link--notices'); },
    'menu-glossary': async p => { await calendar(p); if (!await rail(p)) await tap(p, '#navMenuBtn'); await tap(p, '.nav-panel-link--glossary'); await p.locator('.tips-lb-item').first().waitFor(); },
    'menu-glossary-found': async p => { await STATES['menu-glossary'](p); await p.locator('.tips-lb-top .picker-search-input').fill('sick'); await p.waitForTimeout(300); },
    'menu-glossary-none': async p => { await STATES['menu-glossary'](p); await p.locator('.tips-lb-top .picker-search-input').fill('zebra'); await p.waitForTimeout(300); },
    // ── Admin ──
    'menu-notices-kept': async p => { await p.addInitScript(() => localStorage.setItem('myb_app_notices', JSON.stringify([['great-central-2026', 'History', 'When Marylebone ran to Manchester'], ['team-view-2026', 'Calendar', 'See who you’re on duty with']]
        .map(([id, section, title]) => ({ id, section, title, date: '4 Dec 2026', body: 'The line that once ran from here to the North.', archivedAt: new Date().toISOString() }))))); await STATES['menu-notices'](p); await p.locator('.notices-item-more').first().waitFor(); },
    'admin-week': p => admin(p),
    'admin-sections': async p => { await admin(p); await openCard(p, 'overridesCard'); await openCard(p, 'book-annual-leave'); await p.locator('#overridesChevron, #alChevron').evaluateAll(b => b.forEach(x => x.getAttribute('aria-expanded') === 'false' && /** @type {HTMLElement} */ (x).click())); await p.waitForTimeout(500); },
    'admin-empty': async p => { await admin(p, false); for (const id of await p.locator('.card[id]').evaluateAll(cs => cs.map(c => c.id))) await openCard(p, id); await p.waitForTimeout(500); },
    'admin-name-sheet': async p => { await admin(p); await tap(p, '#fieldMemberTrigger'); },
    'admin-leave-year': async p => { await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { leaveYearChoice: true,
        docs: ['04', '05', '06', '07', '08'].map(d => ({ id: d, memberName: 'G. Miller', date: `2027-01-${d}`, type: 'annual_leave', value: 'AL', note: '' })) }); });
        await admin(p, false); await tap(p, '#alToggleHeader'); await p.locator('#alLeaveYear .leaveyear-opt').first().waitFor(); },
    'admin-week-picker': async p => { await admin(p); await tap(p, '#weekNavLabel'); },
    'admin-tips': async p => { await admin(p); await tap(p, '#change-shift .btn-card-tips'); },
    'admin-editing': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-10"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true }); await p.waitForTimeout(200); await r.locator('.pill-annual_leave').click(); await p.waitForTimeout(450); },
    'admin-discard': async p => { await STATES['admin-editing'](p); await p.evaluate(() => scrollTo(0, 0)); await tap(p, '#nextWeekBtn'); await p.locator('#unsavedQuestion').waitFor(); },
    'admin-asked': async p => { await admin(p, true, '?change=2026-12-12'); await p.locator('.day-row.asked').waitFor(); },   // the Calendar's "Change this day", on a changed day
    'admin-other': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-11"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true }); await p.waitForTimeout(200); await r.locator('.pill-other').click(); await p.waitForTimeout(450); },
    'admin-row-error': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-10"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true }); await p.waitForTimeout(200); await r.locator('.pill-shift').click(); await p.waitForTimeout(200);
        await r.locator('.day-start').fill('25:00'); await r.locator('.day-end').fill(''); await r.locator('.day-end').blur(); await p.waitForTimeout(400); },
    'admin-rest': async p => { await admin(p); await typed(p, '2026-12-10', 'correction'); },
    'admin-remove': async p => { await admin(p); await p.locator(SAVED_SHIFT).click(); await p.locator('#stagedBar', { hasText: '1 to remove' }).waitFor(); },
    'admin-saved': async p => { await admin(p); await typed(p, '2026-12-10', 'annual_leave'); await p.locator('#saveBtn').click(); await p.locator('.save-receipt summary').first().click(); },
    'admin-bulk': async p => { await admin(p); const u = p.locator('#bulkBar.sp-folded button').first(); if (await u.isVisible().catch(() => false)) await u.click(); await tap(p, '#bulkSelAll'); await tap(p, '#bulkTypePills .pill-annual_leave'); await tap(p, '#bulkApplyBtn'); await p.locator('#bulkFeedback', { hasText: 'not saved yet' }).waitFor(); },
    'admin-signin': async p => { await on(p); await p.goto('/admin.html'); await p.locator('#loginCard').waitFor(); },
    // ── Settings ──
    'settings': settings,
    'settings-all-open': async p => { await settings(p); for (const id of await p.locator('.card[id]').evaluateAll(cs => cs.map(c => c.id))) await openCard(p, id); await p.waitForTimeout(500); },
    'settings-password-error': async p => { await settings(p); await openCard(p, 'passwordCard'); await p.waitForTimeout(400); await p.locator('#pwCurrent').fill('Exampleold1'); await p.locator('#pwNew').fill('Trainspotter9'); await p.locator('#pwConfirm').fill('Trainspotter8'); await p.locator('#pwSaveBtn').click(); await p.locator('#pwFeedback', { hasText: 'match' }).waitFor(); },
    'settings-couldnt-check': async p => { await p.addInitScript(() => { /** @type {any} */ (window).__E2E = { failGetDoc: true }; }); await settings(p); },
    'settings-email-waiting': async p => { await p.addInitScript(() => { /** @type {any} */ (window).__E2E = { getDocData: { 'staffContact/': { workEmail: 'q.example@chilternrailways.co.uk', __pendingWrite: true }, 'passwordStatus/': { passwordSetAt: Date.parse('2026-08-01') } } }; }); await settings(p); },
    'settings-blocked': async p => { await p.addInitScript(() => { if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true }); Object.defineProperty(window, 'Notification', { value: { permission: 'denied' }, configurable: true }); }); await settings(p); },
    'settings-signin': async p => { await on(p); await p.goto('/settings.html'); await p.locator('#loginCard').waitFor(); },
    'settings-signin-code': async p => { await on(p); await p.goto('/settings.html'); await tap(p, '#loginUseCode'); await p.locator('#loginCode').waitFor(); },
    // ── Pay ──
    'pay': pay,
    'pay-first': async p => { await p.clock.setFixedTime(new Date('2026-11-07T09:00:00Z')); await seedMemberSession(p, ME); await p.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); }); await p.goto('/paycalc.html'); await p.waitForTimeout(1800); },
    'pay-period-sheet': async p => { await pay(p); await tap(p, '#periodSelectTrigger'); },
    'pay-tips-page': async p => { await pay(p); await tap(p, '.btn-card-tips[data-card="page"]'); },
    'pay-tips': async p => { await pay(p); await tap(p, '.btn-card-tips[data-card="hours"]'); },
    'pay-breakdown': async p => { await pay(p); await tap(p, '#prevBtn'); await tap(p, '#bdBtn'); },
    'pay-all-open': async p => { await pay(p); for (const id of ['settingsCard', 'payslipCard', 'hppCard', 'backPayCard', 'decimalConverterCard', 'payTransferCard']) await openCard(p, id); await p.waitForTimeout(500); },
    'pay-next-year': async p => { await pay(p); await p.getByText('2027/28', { exact: true }).first().click(); await p.waitForTimeout(600); },
    // The payslip check, folded, at its first question, on a line that differs, at each of its ends (paycalc-check.js).
    'pay-check-shut': check(null),
    'pay-check': check(''),
    'pay-check-kind': check('D'),
    'pay-check-line': check('DDSSSS D =7'),
    'pay-check-plain': check('D plain DSSSS D =180'),
    'pay-check-plain-basic': check('D plain D'),
    'pay-check-plain-ask': check('D plain DSSSS D none mine S'),
    'pay-check-basic': check('DDD =2400'),
    'pay-check-peer': check('DDD =2689.33'),
    // Basic Pay at another grade's rate: with a rostered Saturday on the page it first says where to start (the audit, 29 Dec 2026), and asks about the rate once that line is the same.
    'pay-check-basic-sat': check('DDD =2621.29', {}, YTD_18_DEC, CES),
    'pay-check-rate': async p => { await STATES['pay-check-basic-sat'](p); await p.locator('#payCheck .pck-chips [data-open="sat"]').click(); await walkCheck(p, 'S =2621.29'); },
    'pay-check-rate-hours': check('DDSSS D =6.5', {}, YTD_18_DEC, CES),
    'pay-check-rate-ask': async p => { await STATES['pay-check-rate'](p); await walkCheck(p, 'rate S'); },
    'pay-check-minute': check('DDSSS D =6.52'),   // Overtime, a line printed once a week, added up a minute out: rounding, said so
    'pay-check-claim': check('DDD =2596.85', { otherAdj: -50 }),
    'pay-check-claimed': check('DDD =2596.85 claim', { otherAdj: -50 }),   // "Yes": what it did, with its Undo, over the next question
    // "Use £…" on a line still more than pence out ends on the card that asks, never a tick (owner, 29 Dec 2026); and with hours missing beside it.
    'pay-check-taken': check('DDD =2400 move S'),
    'pay-check-taken-hours': check('DDD =2400 move S more !ot =2 add-missing'),
    // …and begun again, or opened again: what is still to be asked about stands over the first question.
    'pay-check-taken-again': check('DDD =2400 move S restart'),
    'pay-check-ask': check('DDSSSS D none mine S'),
    'pay-check-end': check('DDSSSSSS', { otH: 0, otM: 0 }),
    'pay-check-tax': check('DS D codeyes'),
    'pay-check-match': check('S'),
    'pay-check-total': check('', {}, {}),
    'pay-check-half': check('S', {}, {}),
    'pay-check-missing': check('S more'),
    'pay-check-missing-box': check('S more !rdw =8'),
    'pay-check-missing-ask': check('S more !rdw =8 add-missing'),
    'pay-check-premium': january('=240'),
    'pay-check-premium-in': january('=240 premium'),
    'pay-check-premium-ask': january('nohpp S'),
    'pay-check-basic-bh': january('=240 premium DDD'),
    'pay-check-owed-shut': owed(null),
    'pay-check-owed': owed(''),
    'pay-check-owed-two': owed('', { ask: 'hours rdw:0 ot:0' }),
    'pay-check-owed-look': owed('neither'),
    // The student loan: a wrong plan, one never chosen, two that take the same, an amount no plan takes, and the end for whoever is sure of theirs.
    'pay-check-loan': check('DSSSD =173', {}, { ...YTD_18_DEC, sl: 'plan1' }),
    'pay-check-loan-none': check('DSSS +sl'),
    'pay-check-loan-none-typed': check('DSSS +sl =173'),
    'pay-check-loan-no-plan': async p => { await check('DSSSD =99', {}, { ...YTD_18_DEC, sl: 'plan1' })(p); await p.locator('#payCheckIn').blur(); },   // said once the box is left
    // The two other things said of a box once it is left: a slip of the finger, in the app's own red, and a tax code this page does not know, in plain words.
    'pay-check-unread': async p => { await check('DDSSSS D =8..25')(p); await p.locator('#payCheckIn').blur(); },
    'pay-check-code-unknown': async p => { await check('DS D codeno =1257')(p); await p.locator('#payCheckIn').blur(); },
    // The audit, 29 Dec 2026: the code as a payslip prints it, the same code typed that way, the end with the code still to check, a missing-hours slip, the pension tick named.
    'pay-check-code-ask': check('DS D'),
    'pay-check-code-same': check('DS D codeno =1257L/0'),
    'pay-check-end-code': async p => { await check('DS D')(p); await p.locator('#payCheck button.pck-row[data-open="tax"]').click(); await walkCheck(p, 'S'); },
    'pay-check-missing-unread': async p => { await check('S more !rdw =abc')(p); await p.locator('#payCheckIn').blur(); },
    'pay-check-pension-out': async p => { await check('')(p); await p.evaluate(() => { const t = /** @type {HTMLInputElement} */ (document.getElementById('pensionOptOutCheck')); t.checked = true; t.dispatchEvent(new Event('change', { bubbles: true })); });
        await walkCheck(p, 'DD'); for (let i = 0; i < 12 && await p.locator('#payCheck [data-extra="pension"]').count() === 0; i++) await walkCheck(p, 'S'); await walkCheck(p, '+pension'); },
    'pay-check-loan-stopped': check('DSSS +sl', {}, { ...YTD_18_DEC, sl: 'plan1', sl_paid_off: '58' }),
    'pay-check-loan-mine': check('DSSSD =173 myloan', {}, { ...YTD_18_DEC, sl: 'plan1' }),
    'pay-check-loan-too': check('SDD codeyes next S', {}, {}),
    'pay-check-owed-extra': owed('neither notthere D SSSSSS +rdw =5'),
    'pay-check-owed-right': owed('owed-all'),
    'pay-check-owed-not-yet': owed('owed-none'),
    'pay-check-owed-later': owed('', { on: 59, late: 'hours 2026-12-18/rdw:480' }),
    'pay-check-owed-over': owed('', { ask: 'hours sun:480' }),
    'pay-check-owed-total': owed('', { ytd: {} }),
    'pay-check-owed-wasnt': owed('wasnt'),
    'pay-check-owed-premium': owed('', { on: 61, noPremium: true }),
    'pay-check-owed-premium-in': owed('=240 premium S', { on: 61, noPremium: true }),
    'pay-check-owed-unseen': owed('owed-none', { on: 61 }),
    'pay-replace-question': async p => {
        await pay(p); await openCard(p, 'payTransferCard'); await tap(p, '#ptPasteFold summary');
        await p.locator('#ptPaste').fill(JSON.stringify({ format: 'myb-paycalc-backup', version: 1, member: ME, slug: ME.toLowerCase().replace(/[^a-z]/g, ''), data: { [`myb_pc_${ME.toLowerCase().replace(/[^a-z]/g, '')}_p20`]: '{"satH":1,"satM":0}' } }));
        await tap(p, '#ptPasteGo'); await p.locator('.dialog-overlay.visible').waitFor(); },
    'pay-signin': async p => { await on(p); await p.goto('/paycalc.html'); await p.locator('#loginCard').waitFor(); },
    // ── The Links Selector ──
    'selector-month': p => selector(p),
    'selector-other-link': p => selector(p, 'LC-26-T10'),   // an address naming another proposal: the orange note
    'selector-year': async p => { await selector(p); await tap(p, '#selectorViewYear'); },
    'selector-mine': async p => { await selector(p); await tap(p, '#selectorViewMine'); },
    'selector-help': async p => { await selector(p); await tap(p, '.btn-card-tips[data-card="selector"]'); },
    // ── New CEA Link ──
    'newlink': newlink,
    'newlink-open': async p => { await newlink(p); await p.locator('#nlDifferChevron').click(); await p.locator('#nlHowChevron').click(); await p.waitForTimeout(500); },   // the two that open shut
    'newlink-choice': async p => { await newlink(p); await tap(p, '.nl-tile'); },
    // ── Operations ──
    'ops': async p => { await seedSession(p, ADMIN); await on(p); await stubPerfReads(p); await stubUsageReads(p); await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await p.waitForTimeout(800); },
    'ops-all-open': async p => { await seedSession(p, ADMIN); await on(p); await stubPerfReads(p); await stubUsageReads(p); await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await p.waitForTimeout(800);
        for (const id of await p.locator('.card[id]').evaluateAll(cs => cs.map(c => c.id))) await openCard(p, id); await p.waitForTimeout(800); },
    'ops-huddle-date': async p => { await STATES.ops(p); await openCard(p, 'huddleUploadCard'); await p.waitForTimeout(500); await tap(p, '#huddleDate + .date-trigger'); },
    'ops-empty': async p => { await seedSession(p, ADMIN); await on(p); await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await p.waitForTimeout(800);   // nothing counted, nothing asked for
        for (const id of await p.locator('.card[id]').evaluateAll(cs => cs.map(c => c.id))) if (id !== 'accountStatusCard') await openCard(p, id); await p.waitForTimeout(800); },
    'ops-review': async p => { await seedSession(p, ADMIN); await on(p); await openRosterReview(p); await p.waitForTimeout(800); },   // the helper signs nobody in
    'ops-line-move': async p => { await lineMove(p); },
    'ops-line-move-saved': async p => { await lineMove(p); await p.locator('.line-move-save').first().click(); await p.waitForTimeout(800); await p.locator('#lineMoveCard details').evaluateAll(ds => ds.forEach(d => { /** @type {HTMLDetailsElement} */ (d).open = true; })); },
    'ops-signin': async p => { await on(p); await p.goto('/operations.html'); await p.locator('#loginCard').waitFor(); },
    // ── The guides ──
    'guide-fip': async p => { await on(p); await p.goto('/fip-guide.html'); await p.waitForTimeout(600); },
    'guide-rangers': async p => { await on(p); await p.goto('/rangers-guide.html'); await p.waitForTimeout(600); },
    'guide-paycalc': async p => { await on(p); await p.goto('/paycalc-guide.html'); await p.waitForTimeout(600); },
    'not-found': async p => { await p.goto('/404.html'); await p.waitForTimeout(400); },
    'guide-railcard': async p => { await on(p); await p.goto('/railcard-guide.html?from=admin.html'); await p.waitForTimeout(600); },
    'guide-staff': async p => { await on(p); await p.goto('/staff-guide.html'); await p.waitForTimeout(600); },
    // ── The harder half: long names, large and negative figures, the other roles, a full import ──
    'hard-four-week-month': async p => { await p.clock.setFixedTime(new Date('2026-02-11T09:00:00Z')); await calendar(p); },
    'hard-calendar-long-name': async p => { const n = await withInventedMember(p, { name: LONG }); await seedCalendarMember(p, n); await suppressCalendarNotices(p); await on(p); await p.goto('/'); await p.locator('.calendar-day:not(.other-month)').first().waitFor(); },
    'hard-team-long-name': async p => { const n = await withInventedMember(p, { name: LONG }); await seedCalendarMember(p, n); await suppressCalendarNotices(p); await on(p); await p.goto('/'); await tap(p, '#teamViewBtn'); await p.waitForSelector('.team-table'); },
    'hard-other-staff': async p => { await withOtherStaff(p, 'Q. Example'); await seedMemberSession(p, 'Q. Example'); await p.addInitScript(() => localStorage.removeItem('myb_roster_selected_member')); await suppressCalendarNotices(p); await on(p); await p.goto('/'); await p.locator('.first-run-prompt').waitFor(); },
    'hard-member-admin': async p => { const n = await withInventedMember(p, { name: LONG }); await p.clock.setFixedTime(new Date(2026, 11, 9, 9, 0)); await seedMemberSession(p, n); await on(p); await p.goto('/admin.html'); await p.locator('.day-row').first().waitFor(); await p.waitForTimeout(500); },
    'admin-nobody-chosen': asManager,
    // ── "Not for your login": a page's own card, which no check had read (1 Jan 2027) ──
    'refused-admin': async p => { await withOtherStaff(p, 'Q. Example'); await refused(p, 'Q. Example', '/admin.html'); },
    'refused-pay-other-staff': async p => { await withOtherStaff(p, 'Q. Example'); await refused(p, 'Q. Example', '/paycalc.html'); },
    'refused-pay-dispatcher': async p => { await refused(p, await withInventedMember(p, { role: 'Dispatcher', rosterType: 'dispatcher' }), '/paycalc.html'); },
    'refused-newlink': async p => { await refused(p, await withInventedMember(p, { rosterType: 'bilingual', bilingualContract: true }), '/newlink.html'); },
    'refused-selector': async p => { await refused(p, await withInventedMember(p, { rosterType: 'bilingual', bilingualContract: true }), '/links-selector.html'); },
    'hard-manager-long-week': async p => { await asManager(p); await p.locator('#fieldMember').selectOption('G. Miller'); await p.locator('.day-row').first().waitFor(); await p.waitForTimeout(500);
        for (const [d, t] of [['2026-12-08', 'other'], ['2026-12-09', 'annual_leave'], ['2026-12-10', 'shift'], ['2026-12-11', 'sick']]) await typed(p, d, t); },
    // Boxing Day and two bank holidays, the days open: the longest names on the list (owner's screenshot, 26 Dec 2026).
    'pay-days-holidays': async p => { await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [['2026-12-22', 'rdw', '11:30-23:30'], ['2026-12-26', 'rdw', '14:45-22:00'],
        ['2026-12-28', 'shift', '12:00-21:30'], ['2027-01-01', 'shift', '11:00-19:30']].map(([date, type, value]) => ({ id: date, memberName: 'G. Miller', date, type, value, note: '' })) }); });
        await pay(p, '2026-12-26T20:40:00Z'); await tap(p, '#rosterDaysToggle'); },
    'hard-pay-large': async p => { await openInvented(p, { name: LONG, clock: '2026-11-07T09:00:00Z', payday: '2026-11-20', seed: savedPayslips(50, 58, big) }); await tap(p, '#bdBtn'); },
    'hard-al-sheet': alSheet,
    'hard-accounts': async p => { await p.addInitScript(n => { const w = /** @type {any} */ (window); w.__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [{ id: n, memberName: n, workEmail: 'wilhelmina.featherstonehaugh-marchbanks@chilternrailways.co.uk' }], passwordStatus: [], resetRequests: [] } }; }, ADMIN);
        await seedSession(p, ADMIN); await on(p); await p.goto('/operations.html'); await tap(p, '#accountStatusChevron'); await tap(p, `[data-member="${ADMIN}"] .acct-row-head`);   // one person with an email, open…
        await tap(p, '.acct-row-head'); await tap(p, '.acct-row .email-set-btn'); },   // …and one without, being given one
    // …and the same person's row by itself. No email form is open anywhere, which a rule on that form's quieter buttons had been leaning on:
    // the one navy act was white on white, and every tested state had a form open (laptop and desktop audit, 28 Dec 2026).
    'ops-account-open': async p => { await p.addInitScript(n => { const w = /** @type {any} */ (window); w.__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [{ id: n, memberName: n, workEmail: 'q.example@chilternrailways.co.uk' }], passwordStatus: [], resetRequests: [] } }; }, ADMIN);
        await seedSession(p, ADMIN); await on(p); await p.goto('/operations.html'); await tap(p, '#accountStatusChevron'); await tap(p, `[data-member="${ADMIN}"] .acct-row-head`); },
    'ops-code-question': async p => { await STATES['hard-accounts'](p); await tap(p, `[data-member="${ADMIN}"] .btn-acct-code`); },
};
