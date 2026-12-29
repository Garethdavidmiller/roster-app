// @ts-check
/**
 * hover.spec.js — A MOUSE GETS HOVER, on every page but Operations, which keeps its own beside its openers
 * (operations-drawing.spec.js).
 *
 * The audit of 22 Dec 2026 found Admin, Settings, the Calendar, New CEA Link and every pop-up answering a mouse with nothing
 * on most of their controls, and three with the wrong thing: the leave panel's year arrows went white on a white tile, the
 * Unsaved bar's Save turned gold, and a type pill went paler. hover-faults.js says how each is read and what counts.
 * A CHOSEN control is never repainted: a pressed pill, tile or tab keeps the look its choice gave it.
 */
import { test, expect } from './fixtures.js';
import { pressInDayPanel, mountNotices, seedCalendarMember, seedMember, seedMemberSession, seedSession, isTouchProject } from './helpers.js';
import { openReturning } from './paycalc-helpers.js';
import { SELECTOR_WELCOME_SEEN } from '../storage-keys.js';
import { hoverFaults, still } from './hover-faults.js';
import { STATES } from './satin-states.js';

test.beforeEach(async ({ page }, info) => {
    test.skip(isTouchProject(info), 'hover is a fine pointer\'s');
    await page.setViewportSize({ width: 1366, height: 900 });
});

/** @param {import('@playwright/test').Page} page @param {string[]} answers @param {string[]} [chosen] */
async function expectHovers(page, answers, chosen = []) {
    await still(page);
    const faults = await hoverFaults(page, answers, chosen);
    expect(faults, `under a mouse:\n  ${faults.join('\n  ')}`).toEqual([]);
}

/** Open every folded section of a card page. @param {import('@playwright/test').Page} page */
const openCards = page => page.evaluate(() => {
    for (const c of document.querySelectorAll('.card')) {
        const body = c.querySelector('.card-collapsible-body');
        if (body && !body.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click();
    }
});

test('Admin: every act answers the pointer, the Unsaved bar\'s two among them, and a chosen pill keeps its look', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
        { id: 'a', memberName: 'G. Miller', date: '2026-12-19', type: 'shift', value: '06:20-14:50', note: '' },
        { id: 'b', memberName: 'G. Miller', date: '2026-12-21', type: 'annual_leave', value: 'AL', note: '' }] }); });
    await seedMemberSession(page);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row');
    await openCards(page);
    await expect(page.locator('.override-card').first()).toBeVisible();
    await page.locator('#bulkBarToggle').click();
    await page.locator('#day-cb-2026-12-10').check({ force: true });
    await page.locator('.day-row[data-date="2026-12-10"] .pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    await page.locator('#alBookedToggle').click();
    await expectHovers(page, [
        '#prevWeekBtn', '#nextWeekBtn', '#change-shift .btn-card-tips', '#saveBtn',
        '.btn-bulk-select',
        '#stagedSaveBtn', '#stagedDiscardBtn',                                        // the bar: white and glass, on navy
        '.day-row[data-date="2026-12-10"] .pill-shift', '.day-row[data-date="2026-12-10"] .pill-rdw',
        '#showAllOverridesBtn', '.override-card .btn-edit', '.override-card .btn-delete', '#alBookedBody .btn-period-delete',
        '#weekNavLabel', '#fieldMemberTrigger', '#bulkBarToggle', '#overridesMonthFilterTrigger', '#alChevron',
        // The leave picker: a day of a kind, a rest day, and today, whose disc stays.
        '#alRpGrid .rp-day[data-kind="early"]:not(.rp-today)', '#alRpGrid .rp-day[data-kind="rest"]', '#alRpGrid .rp-day.rp-today',
    ], ['.day-row[data-date="2026-12-10"] .pill-annual_leave.active']);

    // Moving on with work unsaved asks.
    await page.locator('#nextWeekBtn').click();
    await expectHovers(page, ['#unsavedDiscardBtn', '#unsavedKeepBtn']);
    await page.locator('#unsavedKeepBtn').click();

    // A chosen range is not repainted.
    const day = (/** @type {number} */ n) => page.locator('#alRpGrid .rp-day:not(.rp-filler)').nth(n - 1);
    await day(15).click();
    await day(18).click();
    await expectHovers(page, [], ['#alRpGrid .rp-from', '#alRpGrid .rp-in-range', '#alRpGrid .rp-to']);

    // The two-tap "Delete?" and "Delete selected" are red: they deepen in red.
    await page.locator('.override-selectall input').check({ force: true });
    await page.locator('.override-card .btn-delete').first().click();
    await expectHovers(page, ['.btn-delete.confirming', '.btn-bulk-delete']);
});

test('Settings: a navy act, a quiet act and a ? answer the pointer, and so do a pop-up\'s two buttons, its ✕ and a danger act', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/settings.html');
    await expect(page.locator('#workEmailSaveBtn')).toBeAttached();
    await openCards(page);
    await expect(page.locator('#workEmailSaveBtn')).toBeVisible();
    await expectHovers(page, ['#workEmailSaveBtn', 'a.btn-action.btn-secondary', '.card .btn-card-tips']);

    await page.locator('.card .btn-card-tips').first().click();
    await expect(page.locator('#tipsLightbox.open')).toBeVisible();
    await expectHovers(page, ['#tipsLightboxClose']);
    await page.locator('#tipsLightboxClose').click();
    await expect(page.locator('#tipsLightbox')).toBeHidden();

    for (const danger of [false, true]) {
        await page.evaluate(d => { import(/* @vite-ignore */ './overlay.js').then(m => m.confirmDialog({ title: 'Example', message: 'An example question.', confirmLabel: 'Do it', danger: d })); }, danger);
        await expect(page.locator('.dialog-overlay.open')).toBeVisible();
        await expectHovers(page, ['.dialog-overlay .dialog-btn-cancel', `.dialog-overlay .dialog-btn-confirm${danger ? '.danger' : ':not(.danger)'}`]);
        await page.locator('.dialog-overlay .dialog-btn-cancel').click();
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
    }
});

test.describe('the Calendar', () => {
    test.beforeEach(async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-12-16T09:00:00Z'));
        await seedCalendarMember(page);
    });

    test('the leave panel, the month jump, About and a notice', async ({ page }) => {
        await page.goto('/');
        await expect(page.locator('.calendar-day.today')).toBeVisible();
        await expectHovers(page, ['#teamMemberSelectTrigger']);

        await page.locator('#alBtn').click();
        await expect(page.locator('#alLightbox.open')).toBeVisible();
        await expect(page.locator('#alLbPrevYear')).toHaveAttribute('aria-disabled', 'false');
        await expectHovers(page, ['#alLbPrevYear', '#alLbViewLink', '#alLightboxClose']);
        await page.keyboard.press('Escape');

        await page.locator('.month-year').click();
        await expect(page.locator('#monthJumpOverlay.open')).toBeVisible();
        await expectHovers(page, ['#monthJumpPrev', '#monthJumpNext', '#monthJumpNow', '#monthJumpClose', '#monthJumpGrid [aria-pressed="false"]']);
        await page.locator('#monthJumpClose').click();
        await expect(page.locator('#monthJumpOverlay')).toBeHidden();

        await page.locator('#navPanelBrand').click();
        await expect(page.locator('#iconLightbox.open')).toBeVisible();
        await expectHovers(page, ['#iconLightboxClose', '#lightboxPrintBtn', '.lightbox-bug-link']);
        await page.keyboard.press('Escape');
        await expect(page.locator('#iconLightbox')).toBeHidden();

        await mountNotices(page, 'index.html');
        await page.evaluate(() => document.getElementById('teamNoticeLb')?.classList.add('visible', 'open'));
        await expectHovers(page, ['#teamNoticeGo', '#teamNoticeClose']);
    });

    test('Team View\'s arrows and ?, "Who’s on with me"\'s ✕, and the Huddle\'s Try again', async ({ page }) => {
        await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { authUser: true, huddleError: true }); });
        await page.goto('/');
        await page.locator('.calendar-day[data-detail-iso="2026-12-21"][data-detail-worked-times]').click();
        await pressInDayPanel(page, 'Team');
        await expect(page.locator('#tvOnWith')).toBeVisible();
        await expectHovers(page, ['#tvPrevWeek', '#tvNextWeek', '#teamHelpBtn', '#tvOnWithHide'], ['.grade-tab.active']);
        await page.evaluate(() => { location.hash = '#huddle'; });
        await expect(page.locator('#huddleRetryBtn')).toBeVisible({ timeout: 15_000 });
        await expectHovers(page, ['#huddleRetryBtn', '#huddleViewerClose']);
    });

    test('the retry on a month that could not be read', async ({ page }) => {
        await seedMember(page);
        await page.addInitScript(() => { const w = /** @type {any} */ (window); (w.__E2E = w.__E2E || {}).failGetDocs = true; });
        await page.goto('/');
        await expect(page.locator('.calendar-pending-retry')).toBeVisible();
        await expectHovers(page, ['.calendar-pending-retry']);
    });
});

test('New CEA Link: the files, the tiles and the tabs answer the pointer; a pressed one keeps its look', async ({ page }) => {
    await seedSession(page);
    await page.goto('/newlink.html');
    await expect(page.locator('.nl-tile').first()).toBeVisible();
    await openCards(page);
    await page.locator('.nl-tile').first().click();
    await expect(page.locator('.nl-tile[aria-pressed="true"]')).toHaveCount(1);
    await expect(page.locator('.nl-back:visible').first()).toBeVisible();
    await expectHovers(page, ['.nl-file', '.nl-tile[aria-pressed="false"]', '.nl-back:visible'], ['.nl-tile[aria-pressed="true"]']);
    await page.setViewportSize({ width: 700, height: 1000 });   // the other two one at a time, so their tabs
    await expectHovers(page, ['.nl-tab[aria-pressed="false"]'], ['.nl-tab[aria-pressed="true"]']);
});

test('Pay: the payslip picker, the words that act and a card\'s arrow answer the pointer; the chosen year keeps its look', async ({ page }) => {
    await openReturning(page, { width: 1366, height: 900 });
    await expectHovers(page, ['#periodSelectTrigger', '#prevBtn', '#clearBtn', '#netYtdNudgeBtn', '#disclaimerToggleLabel', '#settingsChevron'], ['.ty-tab.active']);
    await page.locator('#otH').fill('2');
    await page.locator('#clearBtn').click();
    await expect(page.locator('#clearBtn.confirming')).toBeVisible();
    await expectHovers(page, ['#clearBtn.confirming']);
    await page.evaluate(() => document.getElementById('actualsLightbox')?.classList.add('visible', 'open'));
    await expectHovers(page, ['#actualsClear']);   // a quiet act that destroys: every page's
});

test('the Links Selector: the line picker, the way to New CEA Link, the start and the views answer the pointer; the view on show keeps its look', async ({ page }) => {
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_SEEN);
    await seedSession(page);
    await page.goto('/links-selector.html');
    await expect(page.locator('#selectorViewYear')).toBeVisible();
    await expect(page.locator('#nextMonth')).toBeVisible();
    await expectHovers(page, ['.sp-choice > .control-group--stacked', '#selectorOnward', '#selectorStartBtn', '#selectorViewYear', '#nextMonth'], ['#selectorViewMonth']);
    // Narrower, the views are a bar at the foot, white words on navy.
    await page.setViewportSize({ width: 800, height: 900 });
    await expectHovers(page, ['#selectorOnward', '#selectorStartBtn', '#selectorViewYear'], ['#selectorViewMonth']);
});

// WHAT THE FIRST AUDIT LEFT SILENT (laptop and desktop audit, 27 Dec 2026): each named screen of satin-states.js was hovered,
// one of every kind of control, and these answered with nothing. Two sheets had a rule that a heavier one out-ranked.
for (const [state, acts] of /** @type {[string, string[]][]} */ ([
    ['calendar-next-month', ['.back-now']],
    ['calendar-sync-failed', ['.sync-chip-error']],
    ['calendar-signin', ['#loginGradeTrigger', '#loginCard .login-pw-toggle', '.pwf-escape:visible']],
    ['pay-signin', ['.login-about-link:visible', '#loginCard .login-pw-toggle', '.login-back:visible']],
    ['admin-other', ['.other-flavour-btn[aria-pressed="false"]:not(:disabled):visible']],
    ['admin-week-picker', ['.dp-quick-btn:not(:disabled)']],
    ['pay-first', ['.setup-settings-link', '.setup-restore-link', '.actuals-import-link']],
    ['pay-check', ['.pck-seg button[aria-pressed="false"]', '#todayPeriodBtn']],
    ['pay-check-basic', ['button.pck-row', '.pck-link']],
    ['newlink', ['.nl-stop']],
    ['selector-year', ['.yr-open']],
    ['ops-review', ['.roster-choice-btn--enter', '.roster-tick:not(.off)']],
    ['hard-accounts', ['.email-filter-row > .fieldpick', '.acct-fold:has(.email-set-form) .btn-acct-code']],
    ['ops-account-open', ['.btn-acct-code:visible', '.email-set-btn:visible']],
    ['pay-all-open', ['#gradeSelectTrigger', '#studentLoanTrigger', '#ytdSrcSelectTrigger', '.pt-paste-fold > summary', '#hppBackPayLink']],
    ['moved', ['.mm-go']], ['moved-pay', ['.mm-go', '.mm-pay-go']], ['pay-check-premium', ['#hppBannerViewLink']],
    ['admin-saved', ['.save-receipt > summary']],
    ['hard-al-sheet', ['.al-sheet-more > summary', '.al-sheet-group-head', '.al-sheet-person-head:not(.al-sheet-person-head--plain)']],
])) test(`${state}: ${acts.join(', ')} answer the pointer`, async ({ page }) => {
    await STATES[state](page);
    await expectHovers(page, acts);
});
