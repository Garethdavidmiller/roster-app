// @ts-check
/**
 * menu-search.spec.js — THE MENU'S SEARCH, used (28 Dec 2026): a colleague types what they want, and it takes them there or
 * tells them. What a word leads to is nav-search-match.test.mjs's; this holds what only a browser can show: that a result
 * LANDS, from its own page and from another; that nothing unsaved is lost on the way; that Back, the keyboard and Escape
 * do what they do in the rest of the menu; and that nobody is offered what they may not open.
 */
import AxeBuilder from '@axe-core/playwright';
import { test, expect, withOtherStaff } from './fixtures.js';
import { seedMemberSession, seedSessionOnce, chooseType } from './helpers.js';
import { openMenu, drawerAsDialog } from './admin-helpers.js';
import { NAV_PLACES } from '../nav-places.js';

const results = '#navGuideSearchResults';
/** Open the menu where it is not already open, and type. @param {import('@playwright/test').Page} page @param {string} q */
async function search(page, q) {
    if (!await page.locator('#navPanel.open').count()) await openMenu(page);   // not on top of an open one
    const input = page.locator('#navGuideSearchInput');
    await expect(input).toBeVisible();
    await input.click();
    await input.fill(q);
    await expect(page.locator(results)).toBeVisible();
    return input;
}
const link = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ card) => page.locator(`${results} a[href$="#${card}"]`);
/** Is this card open, and at the top of the screen, or as near it as the page's end allows? */
const landed = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ card) => page.evaluate(id => {
    const el = /** @type {HTMLElement} */ (document.getElementById(id)), r = el.getBoundingClientRect(), root = document.documentElement;
    const fold = el.querySelector('.card-header-toggle [aria-expanded], .card-header-toggle[aria-expanded]');
    return (!fold || fold.getAttribute('aria-expanded') === 'true') && (r.top < innerHeight / 3 || Math.ceil(scrollY + innerHeight) >= root.scrollHeight - 2) && r.top > -20 && r.top < innerHeight;
}, card);

test('from another page: "change my password" opens Settings with the Password card open, and Back returns', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/');
    await search(page, 'change my password');
    const row = link(page, 'passwordCard');
    await expect(row).toContainText('Password');
    await expect(row, 'the row does not say which page it is on').toContainText('Settings');
    // The menu's other rows reach 8px past their words each side; one in a results box may not, or the box cuts it off.
    expect(await row.evaluate(e => { const r = e.getBoundingClientRect(), box = /** @type {HTMLElement} */ (e.closest('ul')).getBoundingClientRect(); return r.left >= box.left && r.right <= box.right; }), 'a result stands inside its box').toBe(true);
    await row.click();
    await page.waitForURL(/settings\.html#passwordCard/);
    await expect.poll(() => landed(page, 'passwordCard')).toBe(true);
    // The menu's entry was REPLACED by the page (nav-panel.js), so one Back is the Calendar and not a step nothing answers.
    await page.goBack();
    await expect(page.locator('.calendar-grid').first()).toBeVisible();
    await expect(page.locator('#navPanel.open')).toHaveCount(0);
});

test('on its own page: a folded card opens and is brought to the top, the menu shuts, and the address is left alone', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    await search(page, 'notifications');
    await link(page, 'notificationsCard').click();
    await expect.poll(() => landed(page, 'notificationsCard')).toBe(true);
    expect(new URL(page.url()).hash).toBe('');
    // Asked for again while it is open, it stays open.
    await search(page, 'notifications');
    await link(page, 'notificationsCard').click();
    await expect.poll(() => landed(page, 'notificationsCard')).toBe(true);
});

test('Calendar: "leave" opens the leave panel here, and from another page; "team" opens Team View, and says so once there', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/');
    await search(page, 'leave');
    await link(page, 'leave').click();
    await expect(page.locator('#alLightbox')).toBeVisible();
    await page.goBack();
    await expect(page.locator('#alLightbox')).toBeHidden();
    await search(page, 'team');
    await link(page, 'team').click();
    await expect(page.locator('body')).toHaveClass(/team-view-active/);
    await search(page, 'team');
    const here = page.locator(`${results} .nav-gs-place`).first();
    await expect(here).toContainText('Team View');
    await expect(here, 'Team View is offered to somebody looking at it').toHaveAttribute('aria-current', 'page');

    await page.goto('/admin.html');
    await search(page, 'how much leave do i have left');
    await link(page, 'leave').click();
    await expect(page.locator('#alLightbox')).toBeVisible();
    await expect.poll(() => page.evaluate(() => location.hash), 'a reload would open the panel again').toBe('');
});

test('on a computer, beside the page: a result chosen here gives the menu its own rows back, and the keyboard is not lost', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedMemberSession(page);
    await page.goto('/');
    const box = page.locator('#navGuideSearchInput'), admin = page.locator('#navPanel .nav-panel-body > :not(#navGuideSearchZone) .nav-panel-pill--admin');
    for (const [q, card, shown] of [['annual leave', 'leave', '#alLightbox.open'], ['team view', 'team', '.team-table']]) {
        await box.fill(q);
        await expect(admin, 'the results never stood in for the menu').toBeHidden();
        await link(page, card).click();
        await expect(page.locator(shown).first()).toBeVisible();
        await expect(box).toHaveValue('');
        await expect(admin).toBeVisible();
        if (card === 'leave') { await page.keyboard.press('Escape'); await expect(page.locator('#alLightbox.open')).toHaveCount(0); }
        await expect(box, 'the keyboard went nowhere').toBeFocused();
    }
});

test('Pay: a card low on the page comes to the top of the screen, though the page is short until it opens', async ({ page }) => {
    await seedMemberSession(page);
    await page.setViewportSize({ width: 360, height: 780 });
    for (const [q, card] of [['back pay', 'backPayCard'], ['year to date', 'payslipCard']]) {
        await page.goto('/paycalc.html');
        await expect(page.locator(`#${card} [aria-expanded]`).first()).toBeVisible();
        await search(page, q);
        await link(page, card).click();
        await expect.poll(() => page.locator(`#${card}`).evaluate(el => Math.round(el.getBoundingClientRect().top)), { message: `${card} stopped short of the top` }).toBeLessThanOrEqual(8);
    }
});

test('Pay: "check my payslip" goes to the latest payslip that has come, whatever payslip was showing', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 9, 14, 9, 0));   // between paydays: the page opens on a payslip still to come
    await seedMemberSession(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('#hoursCard')).toBeVisible();
    await expect(page.locator('#payCheck'), 'premise: the check is not drawn for a payslip that has not come').toBeHidden();
    const before = await page.locator('#periodSelect').inputValue();
    await search(page, 'check my payslip');
    await link(page, 'payCheck').click();
    await expect(page.locator('#payCheck')).toBeVisible();
    await expect.poll(() => landed(page, 'payCheck')).toBe(true);
    expect(Number(await page.locator('#periodSelect').inputValue())).toBeLessThan(Number(before));
});

test('unsaved changes on Admin are asked about before a result leaves the page, and "Keep editing" keeps them', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSessionOnce(page, 'G. Miller');
    await page.goto('/admin.html');
    const row = page.locator('.day-row').filter({ has: page.locator('.type-pill-btn[data-type="annual_leave"]:not([disabled])') }).first();
    await chooseType(row, 'annual_leave');
    await search(page, 'password');
    await link(page, 'passwordCard').click();
    await expect(page.locator('.dialog-overlay'), 'the page was left without a word').toBeVisible();
    expect(new URL(page.url()).pathname).toContain('admin');
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#stagedSaveBtn')).toBeAttached();
    await expect(row.locator('.type-pill-btn[data-type="annual_leave"]')).toHaveAttribute('aria-pressed', 'true');
});

test('unsaved changes on Admin: another card of the same page opens without a question, the change still there', async ({ page }) => {
    // Found by this test: the row carried the page's whole address, so the leave question took it for a way out.
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSessionOnce(page, 'G. Miller');
    await page.goto('/admin.html');
    await chooseType(page.locator('.day-row').filter({ has: page.locator('.type-pill-btn[data-type="annual_leave"]:not([disabled])') }).first(), 'annual_leave');
    await search(page, 'sick');
    await link(page, 'record-sick-days').click();
    await expect.poll(() => landed(page, 'record-sick-days')).toBe(true);
    await expect(page.locator('#stagedSaveBtn')).toBeVisible();
});

test('a railway word is answered on the spot in its Calendar colour, a payday with its date', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2027, 0, 4, 9, 0));
    await seedMemberSession(page);
    await page.goto('/');
    await search(page, 'rdw');
    const answer = page.locator('.nav-gs-answer');
    await expect(answer).toContainText('Rest Day Working');
    const input = page.locator('#navGuideSearchInput');
    const tint = await answer.evaluate(e => getComputedStyle(e).backgroundColor);
    await input.fill('spare');
    await expect(answer).toContainText('standby');
    expect(await answer.evaluate(e => getComputedStyle(e).backgroundColor), 'two kinds of day wear one colour').not.toBe(tint);
    await input.fill('when is payday');
    await expect(answer).toContainText('Friday 15 January');
    await expect(page.locator('#navGuideSearchStatus')).toContainText('1 answer');
});

test('nothing found: it says so, a word to try works, and the menu is still there', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/');
    const input = await search(page, 'xylophone');
    await expect(page.locator('.nav-gs-none-line')).toHaveText('Nothing found for “xylophone”. Try one of these:');
    await expect(page.locator('#navPanel .nav-panel-pills'), 'a search that found nothing took the menu away').toBeVisible();
    await page.locator('.nav-gs-try').first().click();
    await expect(input).toHaveValue('Leave');
    await expect(link(page, 'leave')).toBeVisible();
});

test('Escape clears the search first and shuts the menu second; the menu opened again starts afresh', async ({ page }) => {
    await drawerAsDialog(page);
    await seedMemberSession(page);
    await page.goto('/');
    const input = await search(page, 'leave');
    await input.press('Escape');
    await expect(input).toHaveValue('');
    await expect(page.locator('#navPanel')).toHaveClass(/\bopen\b/);
    await input.press('Escape');
    await expect(page.locator('#navMenuBtn')).toHaveAttribute('aria-expanded', 'false');
    await search(page, 'leave');
    await page.locator('#navPanelClose').click();
    await openMenu(page);
    await expect(input).toHaveValue('');
    await expect(page.locator('#navPanel .nav-panel-pills')).toBeVisible();
});

test('"Show all" draws the rest and hands the keyboard to the first of them', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/');
    await search(page, 'leave');
    const rows = page.locator(`${results} .nav-panel-link`);
    const drawn = await rows.count(), more = page.locator('.nav-gs-more');
    const all = Number(/\d+/.exec(await more.innerText())?.[0]);
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(all);
    await expect(rows.nth(drawn), 'the keyboard fell off the page with the button').toBeFocused();
    await expect(more).toHaveCount(0);
    // More of the places AND of the guides: the first row added is the sixth place, not the row after the last one drawn.
    await search(page, 'pay');
    const had = await rows.evaluateAll(all => all.map(a => a.outerHTML));
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveCount(0);
    const at = await rows.evaluateAll((all, was) => [all.findIndex(a => !was.includes(a.outerHTML)), all.indexOf(/** @type {HTMLElement} */ (document.activeElement))], had);
    expect(at[0], 'premise: a place was held back too').toBeLessThan(had.length);
    expect(at[1], 'the keyboard went past rows it had just added').toBe(at[0]);
});

test('a card of the page being looked at can be opened in a new tab, as every other result can', async ({ page, context }) => {
    await seedMemberSession(page);
    await page.goto('/settings.html');
    await search(page, 'pay calculator data');
    const opened = context.waitForEvent('page');
    await link(page, 'payDataCard').click({ modifiers: ['ControlOrMeta'] });
    await (await opened).waitForURL(/settings\.html#payDataCard/, { waitUntil: 'commit' });
    await expect(page.locator('#payDataCard [aria-expanded]').first(), 'and this page is left as it was').toHaveAttribute('aria-expanded', 'false');
});

test('an Other Staff login is led to nothing it may not open, and to no payday that is not theirs', async ({ page }) => {
    await withOtherStaff(page, 'Q. Example');
    await seedMemberSession(page, 'Q. Example');
    await page.addInitScript(() => localStorage.removeItem('myb_roster_selected_member'));
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    const shut = [...new Set(NAV_PLACES.filter(p => !['calendar', 'settings'].includes(p.page)).map(p => p.page))].map(p => `${p}.html`);
    for (const q of ['pay', 'record leave', 'upload', 'when is payday', 'pay data', 'balanced v6']) {
        await search(page, q);
        const hrefs = await page.locator(`${results} .nav-gs-place`).evaluateAll(els => els.map(e => e.getAttribute('href') ?? ''));
        expect(hrefs.filter(h => shut.some(f => h.includes(f)) || h.endsWith('#payDataCard')), `"${q}"`).toEqual([]);
        await expect(page.locator('.nav-gs-answer'), `"${q}" was answered with a payday`).toHaveCount(0);
        await page.locator('#navGuideSearchInput').fill('');
    }
});

test('a card the page being looked at is not showing is not offered there: pressing it would do nothing', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/settings.html');
    await expect(page.locator('#contactCard')).toBeVisible();
    await search(page, 'my email');
    await expect(link(page, 'contactCard'), 'premise: it is what "my email" leads to').toBeVisible();
    await page.locator('#contactCard').evaluate(e => { e.hidden = true; });
    await page.locator('#navGuideSearchInput').fill('email');
    await expect(page.locator(results)).toBeVisible();
    await expect(link(page, 'contactCard')).toHaveCount(0);
});

test('Sign out and About by name press the menu\'s own buttons', async ({ page }) => {
    await seedSessionOnce(page, 'G. Miller');
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    await search(page, 'report a problem');
    await page.locator(`${results} button`, { hasText: 'About this app' }).click();
    await expect(page.locator('#iconLightbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#iconLightbox')).toBeHidden();
    await search(page, 'log out');
    await page.locator(`${results} button`, { hasText: 'Sign out' }).click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_admin_session'))).toBeNull();
});

test('the results pass axe: an answer, places and guides, nothing found, everything shown @a11y', async ({ page }) => {
    await seedMemberSession(page);
    await page.goto('/');
    for (const q of ['rdw', 'overtime', 'when is payday', 'leave', 'thames rover', 'xylophone', 'calender']) {
        await search(page, q);
        const more = page.locator('.nav-gs-more');
        if (q === 'leave') await more.click();
        const { violations } = await new AxeBuilder({ page }).include('#navPanel').analyze();
        expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' ')}`), `"${q}"`).toEqual([]);
        await page.locator('#navGuideSearchInput').fill('');
    }
});

test('Enter in the search box goes to the results, and the next Tab is the first of them', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.setViewportSize({ width: 900, height: 700 });   // the menu that slides in, not the rail
    await page.goto('/');
    await search(page, 'leave');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.locator(`${results} .nav-panel-link`).first(), 'the keyboard was sent back to the top of the menu').toBeFocused();
});
