// @ts-check
/**
 * satin-pages.spec.js — the new design (Satin) on the rest of the pages that were designed (owner, 7 Dec 2026: "make
 * the rest of the currently designed work live"): Admin, Settings and the Links Selector (satin-dress-cards.js), the menu,
 * pop-ups and sign-in screens every page shares (satin-common.js), and the guides (satin-dress-guides.js). The Calendar's own
 * tests are satin-calendar.spec.js.
 *
 * What it must never do, first:
 *   · OFF, every page is today's, and none of the Satin modules is even downloaded.
 *   · ON, a page's own controls are MOVED, never replaced — so each one still does what it did: Admin's Today, the
 *     Selector's views and arrows, the Settings switch, a guide's back link and PDF button with their own labels.
 *   · The SIGN-IN screen wears it too, before anybody is signed in: the switch is the device's.
 *   · A COMPUTER wears it too (owner, 9 Dec 2026), with a layout of its own: the menu stands down the left as a RAIL —
 *     shown, announced as the page's navigation and never hidden from a screen reader — and the burger gives way to it.
 *     The tests that measure the PHONE's layout still run on the phone project only.
 */
import { test, expect, chooseNewLink, freshBrowser, withOtherStaff } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { deadSpace } from './satin-space.js';
import { typeCensus } from './satin-type.js';
import { legacyResidue } from './satin-residue.js';
import { CONFIG } from '../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, isTouchProject, collectFatalErrors, scaleText, openRosterReview, stubUsageReads, stubPerfReads, sheetAction, clickDialogConfirm } from './helpers.js';

const ADMIN = CONFIG.ADMIN_NAMES[0];
const KEY = 'myb_satin_calendar';
// links-selector-app.js → WELCOME_KEY: past the first visit, whose ? panel opens by itself.
const SELECTOR_WELCOME_KEY = 'myb_links_selector_welcome_seen';

/** @param {import('@playwright/test').TestInfo} info */
const onPhone = info => test.skip(!isTouchProject(info), 'these measure the phone\'s layout; a computer\'s is tested below');
/** @param {import('@playwright/test').Page} page */
const switchOn = page => page.addInitScript(k => localStorage.setItem(k, '1'), KEY);
/** Was this module downloaded on this page? @param {import('@playwright/test').Page} page @param {string} file */
const loaded = (page, file) => page.evaluate(f => performance.getEntriesByType('resource').some(e => e.name.endsWith(`/${f}`)), file);

// ON BY DEFAULT (owner, 10 Dec 2026: "Turn Satin on by default. Leave the switch so it can be turned off"). A device that
// never touched the switch — no key at all — wears Satin on every page; the suite's own default is off (fixtures.js), so
// this runs on a context of its own, with nothing set but a session.
test('satin pages: a device that never touched the switch wears Satin; switched off, it keeps today\'s design', async ({ browser }, info) => {
    const { context, page } = await freshBrowser(browser, info);
    await seedSession(page, ADMIN);
    await page.goto('/admin.html');
    await expect(page.locator('body'), 'no key: Satin').toHaveClass(/satinadmin/);
    expect(await page.evaluate(() => localStorage.getItem('myb_satin_calendar')), 'premise: the switch was never touched').toBeNull();
    await page.evaluate(() => localStorage.setItem('myb_satin_calendar', '0'));
    await page.reload();
    await expect(page.locator('#thisWeekBtn')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('body'), 'switched off: today\'s design').not.toHaveClass(/satinadmin/);
    await context.close();
});

test('satin pages: off, Admin and a guide are today\'s, and no Satin module is downloaded', async ({ page }) => {
    await seedSession(page, ADMIN);
    await page.goto('/admin.html');
    await expect(page.locator('#thisWeekBtn')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('body')).not.toHaveClass(/satinadmin/);
    await expect(page.locator('.week-nav .sp-sub')).toHaveCount(0);
    expect(await loaded(page, 'satin-dress-cards.js'), 'satin-dress-cards.js is not downloaded with the switch off').toBe(false);
    expect(await loaded(page, 'satin-common.js')).toBe(false);
    await page.goto('/railcard-guide.html');
    await page.waitForTimeout(300);
    await expect(page.locator('body')).not.toHaveClass(/satinguide/);
    await expect(page.locator('.sp-gdoor')).toHaveCount(0);
});

test('satin pages: a computer wears it, with the menu as a rail beside the page — shown, and never hidden from a screen reader', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the rail is a computer\'s (design/satin/shared/desk.css, from RAIL_MIN_WIDTH)');
    const errors = collectFatalErrors(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await expect(page.locator('body')).toHaveClass(/sp-rail/);
    const rail = page.locator('#navPanel');
    // Shown without a tap, as the page's navigation — not a dialog, not aria-hidden (a drawer that LOOKS open while
    // aria-hidden says closed hides every link on screen from a screen reader: setNavRail, nav-panel.js).
    await expect(rail).toBeVisible();
    await expect(rail).toHaveAttribute('role', 'navigation');
    await expect(rail).not.toHaveAttribute('aria-hidden', /.*/);
    await expect(rail).not.toHaveAttribute('aria-modal', /.*/);
    await expect(page.locator('#navMenuBtn')).toBeHidden();
    await expect(page.locator('#navPanelOverlay')).toBeHidden();
    // Beside the page, not over it: the sheet starts to the right of the rail.
    const r = await rail.boundingBox(), sheet = await page.locator('main.container').boundingBox();
    expect(sheet && r && sheet.x >= r.x + r.width, 'the sheet stands clear of the rail').toBe(true);
    // The page's head spans the sheet, first — on a computer's two columns it fell to the bottom (Admin) or column one.
    const head = await page.locator('main.container > .sp-page-head').boundingBox();
    expect(head && sheet && Math.abs(head.width - sheet.width) <= 1 && head.y - sheet.y < 20, 'the head spans the sheet, at its top').toBe(true);
    // Escape closes nothing: a rail is not a drawer (it stays shown and announced).
    await page.keyboard.press('Escape');
    await expect(rail).toBeVisible();
    await expect(rail).not.toHaveAttribute('aria-hidden', /.*/);
    // Its head opens About, through the drawer's own close path — which must not hide a rail on its way (nav-panel.js
    // asks nav-rail.js before it sets aria-hidden).
    await page.locator('#navPanelBrand').click();
    await expect(page.locator('#iconLightbox')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#iconLightbox')).toBeHidden();
    await expect(rail).not.toHaveAttribute('aria-hidden', /.*/);
    // Its links go where they say, in one click.
    await rail.locator('a.nav-panel-pill', { hasText: 'Settings' }).click();
    await expect(page).toHaveURL(/settings\.html/);
    await expect(page.locator('#navPanel')).toHaveAttribute('role', 'navigation');
    expect(await new AxeBuilder({ page }).include('#navPanel').analyze().then(a => a.violations.map(v => v.id))).toEqual([]);
    expect(errors).toEqual([]);
});

// THE LAPTOP AUDIT (owner, 10 Dec 2026: "a thorough laptop/desktop usability and visual audit"). Four faults the short
// laptop showed, each measured where it was found: design/satin/shared/desk.css says why each rule is as it is.
test('satin pages: the menu\'s "You are here" never covers the page\'s name — a longer name wraps beside it', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the rail is a computer\'s; the phone\'s drawer is the same row');
    // Owner's photo, 10 Dec 2026: "New CEA LinkYou are here" on a Windows computer. In Chromium the name cleared the
    // words by 5px, so the name here is made longer than any page's, as a wider font makes a real one.
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/newlink.html');
    const row = page.locator('#navPanel .nav-panel-pill--current');
    await expect(row).toBeVisible();
    await row.locator('span:not(.sp-ico)').evaluate(n => { n.textContent = 'New CEA Link and its proposals'; });
    const { nameRight, wordsLeft, rowRight } = await row.evaluate(r => {
        const name = /** @type {HTMLElement} */ (r.querySelector('span:not(.sp-ico)'));
        const words = getComputedStyle(r, '::before');
        const rr = r.getBoundingClientRect();
        return { nameRight: name.getBoundingClientRect().right, wordsLeft: rr.right - parseFloat(getComputedStyle(r).paddingRight) - parseFloat(words.width), rowRight: rr.right };
    });
    expect(nameRight, 'the name ends before "You are here" begins').toBeLessThanOrEqual(wordsLeft + 0.5);
    expect(wordsLeft, '"You are here" is inside the row').toBeLessThan(rowRight);
    await info.attach('menu-current-row.png', { body: await row.screenshot(), contentType: 'image/png' });
});

// A BUTTON IS NAMED BY THE WORDS IT SHOWS (WCAG 2.5.3, the Satin check, 11 Dec 2026). Satin writes "Back to this week"
// on Admin's Today and "Back to this pay period" on Pay's pin, where today's design shows "Today" and 📍 under names
// of their own; a voice-control user saying what they see matched nothing.
test('satin pages: Admin\'s and Pay\'s way back to now are named by the words they show', async ({ page }) => {
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await expect(page.locator('#thisWeekBtn')).toHaveAccessibleName('Back to this week');
    // …and the name holds the words drawn on it: "This week" on this week, "Back to this week" on another.
    const adminWords = await page.locator('#thisWeekBtn .week-today-word').evaluate(e => getComputedStyle(e, '::after').content.replace(/^"|"$/g, ''));
    expect('Back to this week'.toLowerCase(), `the name holds "${adminWords}"`).toContain(adminWords.toLowerCase());
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('.period-controls > .sp-sub #todayPeriodBtn'), 'premise: Satin moved the pin under the payslip').toHaveCount(1);
    await expect(page.locator('#todayPeriodBtn')).toHaveAttribute('aria-label', 'Back to this pay period');
    // The words are drawn only while the pin shows (another payslip): shown for the reading, they are the name's.
    const payWords = await page.locator('#todayPeriodBtn').evaluate(b => { b.classList.remove('hidden'); return getComputedStyle(b, '::after').content.replace(/^"|"$/g, ''); });
    expect(payWords, 'premise: the pin draws words').not.toBe('none');
    expect('Back to this pay period'.toLowerCase(), `the name holds "${payWords}"`).toContain(payWords.toLowerCase());
});

// THE NAME BETWEEN THE ARROWS IS NEVER SQUEEZED (owner, 12 Dec 2026, three screenshots from a 412px phone): sharing one line
// with "Back to this week", a double-barrelled name stood in three lines and a long single word ran on past its chevron.
// The longest names on the roster, taken by rule (never written here), at the owner's width, the 375px floor, and the
// owner's width under Android's larger text (1.3×), where a name may take two lines but never spills or overlaps.
/** The name pill against its row and "Back to this week". @param {import('@playwright/test').Page} page */
const measureNamePill = (page) => page.evaluate(() => {
    const pill = /** @type {HTMLElement} */ (document.getElementById('fieldMemberTrigger'));
    const face = /** @type {HTMLElement} */ (pill.querySelector('.fieldpick-face') ?? pill);
    const back = /** @type {HTMLElement} */ (document.getElementById('thisWeekBtn'));
    const nav = /** @type {HTMLElement} */ (document.querySelector('.week-nav'));
    const r = (/** @type {Element} */ e) => e.getBoundingClientRect();
    const p = r(pill), b = r(back), n = r(nav);
    return {
        lines: Math.round(r(face).height / parseFloat(getComputedStyle(face).lineHeight)),
        spills: face.scrollWidth > face.clientWidth + 1 || p.right > n.right + 1 || p.left < n.left - 1,
        overlap: !(b.right <= p.left || b.left >= p.right || b.bottom <= p.top || b.top >= p.bottom),
        // ONE LINE WITH IT (owner, 12 Dec 2026: "Other names in admin sit on the same line as this week"): the two share
        // a centre line, as a short name's do.
        sameLine: Math.abs((p.top + p.bottom) / 2 - (b.top + b.bottom) / 2) < 4,
    };
});
test('satin pages: Admin\'s longest names sit on one line, inside their pill, on the same line as "This week"', async ({ page }) => {
    await seedSession(page, ADMIN);
    await switchOn(page);
    /** @param {string} [name] @param {boolean} [away] another week than this one */
    const open = async (name, away = true) => {
        await page.goto('/admin.html');
        await expect(page.locator('body')).toHaveClass(/satinadmin/);
        await expect(page.locator('#fieldMemberTrigger')).toBeVisible();
        if (!name) return;
        await page.locator('#fieldMember').selectOption(name);
        await expect(page.locator('#fieldMemberTrigger')).toContainText(name);
        if (away) await page.locator('#nextWeekBtn').click();   // "Back to this week" is drawn at its longest
    };
    await open();
    const longest = await page.locator('#fieldMember').evaluate(sel => [...sel.options].map(o => o.value).filter(Boolean)
        .sort((a, b) => b.length - a.length).slice(0, 3));
    expect(longest.length, 'premise: the picker lists colleagues').toBe(3);
    for (const width of [412, 375]) {
        await page.setViewportSize({ width, height: 900 });
        await open();
        for (const name of longest) {
            for (const away of [false, true]) {   // "● This week", and "📍 Back to this week" on another week
                // ON ONE PAGE, as a manager works: a name picked after a short one, never a fresh load — a change of
                // name resizes nothing, so only the dress's own measuring can answer it (`fitWeekLine`).
                await page.locator('#fieldMember').selectOption('G. Miller');
                await expect(page.locator('#fieldMemberTrigger')).toContainText('G. Miller');
                // …and a short name after a long one goes back to sitting between the arrows.
                await expect(page.locator('.week-nav'), 'a short name kept the long name\'s wide line').not.toHaveClass(/sp-sub--wide/);
                if (await page.locator('.week-nav-label.is-current-week').count() === 0) await page.locator('#thisWeekBtn').click();
                await page.locator('#fieldMember').selectOption(name);
                await expect(page.locator('#fieldMemberTrigger')).toContainText(name);
                if (away) await page.locator('#nextWeekBtn').click();
                const m = await measureNamePill(page);
                const what = `${width}px, a ${name.length}-letter name, ${away ? 'another week' : 'this week'}`;
                expect(m.lines, `${what}: one line`).toBe(1);
                expect(m.spills, `${what}: inside its pill and the row`).toBe(false);
                expect(m.overlap, `${what}: clear of the way back to this week`).toBe(false);
                expect(m.sameLine, `${what}: on the same line as it`).toBe(true);
            }
        }
    }
    await page.setViewportSize({ width: 412, height: 900 });
    for (const name of longest) {
        await open(name);
        await scaleText(page, 1.3);
        const m = await measureNamePill(page);
        expect(m.lines, `larger text, a ${name.length}-letter name: at most two lines`).toBeLessThanOrEqual(2);
        expect(m.spills, `larger text, a ${name.length}-letter name: inside its pill and the row`).toBe(false);
        expect(m.overlap, `larger text, a ${name.length}-letter name: clear of "Back to this week"`).toBe(false);
    }
});

// THE LINKS SELECTOR, REFUSED (the Satin check, 11 Dec 2026). A colleague the Selector is not for gets its card where the
// month goes, and the page's controls are removed after Satin has found them; moved against a node no longer in the
// page, the dress threw and never ran again. Its card wears the door, with no dress failure.
test('satin pages: the Links Selector refusing a colleague is dressed, and the dress never fails', async ({ page }) => {
    /** @type {string[]} */ const failed = [];
    page.on('console', m => { if (/\[satin\] dress failed/.test(m.text())) failed.push(m.text()); });
    await withOtherStaff(page, 'Q. Example');
    await seedMemberSession(page, 'Q. Example');
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('body')).toHaveClass(/satinsel/);
    await expect(page.locator('#calendarDisplay .role-card')).toBeVisible();
    await expect(page.locator('#calendarDisplay .role-card .sp-door-head')).toHaveCount(1);
    await page.waitForTimeout(400);
    expect(failed, 'a dress failure on the refusal').toEqual([]);
});

// THE SELECTOR'S PRINTED HEADING STAYS FIRST (the Satin check, 11 Dec 2026): Satin's sheet moved the month and the key
// round the print heading, and a printout ended with its own heading. Since Satin's paper (§6.12) the heading is the
// masthead every Satin printout opens with — the proposal its title — and the Selector's own print line steps aside for it.
test('satin pages: the Links Selector prints its heading above the month', async ({ page }) => {
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('.sp-selbar')).toHaveCount(1);
    await expect(page.locator('.pr-mast')).toBeAttached();
    await page.emulateMedia({ media: 'print' });
    const r = await page.evaluate(() => {
        const head = document.querySelector('.pr-mast'), month = document.getElementById('calendarDisplay');
        const old = document.getElementById('selectorPrintHead');
        return head && month ? { head: head.getBoundingClientRect().top, shown: head.checkVisibility(), month: month.getBoundingClientRect().top,
            title: head.querySelector('.pr-title')?.textContent ?? '', oldShown: !!old?.checkVisibility() } : null;
    });
    expect(r?.shown, 'premise: the heading prints').toBe(true);
    expect(/** @type {{head:number,month:number}} */ (r).head, 'the heading is above the month').toBeLessThan(/** @type {{head:number,month:number}} */ (r).month);
    expect(r?.title, 'it names the proposal').toBe('Level Crossing');
    expect(r?.oldShown, 'the Selector\'s own print line steps aside, so nothing prints twice').toBe(false);
});

test('satin pages: on a laptop, a sign-in is a form\'s width, centred — Admin\'s and the Calendar\'s front door', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s room');
    await page.setViewportSize({ width: 1280, height: 650 });
    await switchOn(page);
    for (const [url, card] of [['/admin.html', '#loginOverlay #loginCard'], ['/', '#calendarLock #loginCard']]) {
        await page.goto(url);
        const box = page.locator(card).first();
        await expect(box).toBeVisible();
        // Satin's, not today's (today's card is 340px and centred too, so the measures alone pass either way).
        await expect(page.locator('body'), `premise: ${url} wears Satin`).toHaveClass(/satin/);
        await expect(box.locator('.sp-door-head'), `${url}: Satin's door head`).toHaveCount(1);
        const b = /** @type {{x:number,width:number}} */ (await box.boundingBox());
        const room = await page.evaluate(sel => { const e = /** @type {HTMLElement} */ (document.querySelector(sel)).parentElement?.getBoundingClientRect(); return e ? { x: e.x, width: e.width } : null; }, card);
        expect(b.width, `${url}: a form's width, not the room's (it was 1,274px on Admin)`).toBeLessThanOrEqual(441);
        expect(room && Math.abs((b.x - room.x) - (room.x + room.width - b.x - b.width)) <= 2, `${url}: centred in its room`).toBe(true);
    }
});

test('satin pages: on a short laptop the month, its key and its dock all fit — nothing behind the dock', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s month');
    await page.setViewportSize({ width: 1280, height: 650 });
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));   // December 2026: five weeks
    await seedCalendarMember(page, ADMIN);
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    await page.locator('#calendarDisplay .calendar-day .sf-body').first().waitFor({ state: 'attached' });
    await expect(page.locator('.sp-bar')).toBeVisible();
    const m = await page.evaluate(() => {
        const days = [...document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month)')].map(d => d.getBoundingClientRect());
        const bar = /** @type {HTMLElement} */ (document.querySelector('.sp-bar')).getBoundingClientRect();
        // A day's words: its time or its word, inside its own tile, not cut by the flatter tile.
        const clipped = [...document.querySelectorAll('#calendarDisplay .calendar-day:not(.other-month) .sf-body')].filter(b => {
            const t = /** @type {HTMLElement} */ (b).closest('.calendar-day')?.getBoundingClientRect(), r = b.getBoundingClientRect();
            return t && (r.bottom > t.bottom + 0.5 || r.top < t.top - 0.5);
        }).length;
        const key = /** @type {HTMLElement} */ (document.getElementById('calendarLegend')).getBoundingClientRect();
        return { lastDay: Math.max(...days.map(d => d.bottom)), keyBottom: key.bottom, barTop: bar.top, barBottom: bar.bottom, vh: innerHeight, clipped };
    });
    expect(m.lastDay, 'the last week ends above the dock').toBeLessThanOrEqual(m.barTop);
    // The key is how the month is read (what Early, Spare, ✂️ mean): at 16 : 10 the dock sat over it.
    expect(m.keyBottom, 'the month\'s key above the dock, not under it').toBeLessThanOrEqual(m.barTop);
    expect(m.barBottom, 'and the dock is on the first screen').toBeLessThanOrEqual(m.vh);
    expect(m.clipped, 'every day\'s words inside its tile').toBe(0);
});

// A SIX-WEEK MONTH ON THE SHORT LAPTOP (found measuring the big-screen month, 10 Dec 2026): the test above asks only
// December, five weeks; January 2027 has six, and its key ran 28px under the dock (design/satin/shared/desk.css → …AND A
// SIX-WEEK MONTH THERE).
test('satin pages: on a short laptop a six-week month\'s key is above the dock too, every day\'s words inside it', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s month');
    await page.setViewportSize({ width: 1280, height: 650 });
    await page.clock.setFixedTime(new Date(2027, 0, 10, 9, 0));   // January 2027: six weeks
    await seedCalendarMember(page, ADMIN);
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    await page.locator('#calendarDisplay .calendar-day .sf-body').first().waitFor({ state: 'attached' });
    await expect(page.locator('.sp-bar')).toBeVisible();
    const m = await monthFit(page);
    expect(m.weeks, 'premise: a six-week month').toBe(6);
    expect(m.keyBottom, 'the month\'s key above the dock').toBeLessThanOrEqual(m.barTop);
    expect(m.clipped, 'every day\'s words inside its tile').toBe(0);
});

// THE MONTH TAKES THE ROOM A TALL WINDOW GIVES IT (owner, 10 Dec 2026: "On desktop it could fill the page a little
// better"; design/satin/shared/desk.css). As wide as a six-week month can be with its key and dock on one screen, between
// today's 1040px and 1320px; on the biggest screens the times a step larger.
test('satin pages: on a big screen the month grows with the window, and a six-week month still stands whole on one screen', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s month');
    await page.clock.setFixedTime(new Date(2027, 0, 10, 9, 0));   // January 2027: six weeks, the tallest month
    await seedCalendarMember(page, ADMIN);
    await suppressCalendarNotices(page);
    await switchOn(page);
    for (const [w, h, min, max, time] of [[1920, 1080, 1300, 1320, '18px'], [1600, 900, 1100, 1200, '16px']]) {
        await page.setViewportSize({ width: w, height: h });
        await page.goto('/');
        await page.locator('#calendarDisplay .calendar-day .sf-body').first().waitFor({ state: 'attached' });
        await expect(page.locator('.sp-bar')).toBeVisible();
        const m = await monthFit(page);
        expect(m.weeks, 'premise: a six-week month').toBe(6);
        expect(m.width, `at ${w} × ${h} the month is wider than 1040px`).toBeGreaterThanOrEqual(min);
        expect(m.width, 'and no wider than the big monitor\'s band').toBeLessThanOrEqual(max);
        expect(m.keyBottom, 'its key above the dock').toBeLessThanOrEqual(m.barTop);
        expect(m.barBottom, 'and the dock on the first screen').toBeLessThanOrEqual(m.vh);
        expect(m.scrollH, 'nothing to scroll for').toBeLessThanOrEqual(m.vh);
        expect(m.clipped, 'every day\'s words inside its tile').toBe(0);
        expect(m.time, `the times at ${time}`).toBe(time);
    }
});

/** The month, its key and its dock, measured. @param {import('@playwright/test').Page} page */
const monthFit = page => page.evaluate(() => {
    const days = [...document.querySelectorAll('#calendarDisplay .calendar-day')];
    const real = days.filter(d => !d.classList.contains('other-month'));
    const clipped = real.map(d => d.querySelector('.sf-body')).filter(b => {
        const t = b?.closest('.calendar-day')?.getBoundingClientRect(), r = b?.getBoundingClientRect();
        return t && r && (r.bottom > t.bottom + 0.5 || r.top < t.top - 0.5);
    }).length;
    const bar = /** @type {HTMLElement} */ (document.querySelector('.sp-bar')).getBoundingClientRect();
    const key = /** @type {HTMLElement} */ (document.getElementById('calendarLegend')).getBoundingClientRect();
    const start = document.querySelector('#calendarDisplay .sf-start');
    return {
        weeks: new Set(days.map(d => Math.round(d.getBoundingClientRect().top))).size,
        width: Math.round(/** @type {HTMLElement} */ (document.querySelector('body > .container')).getBoundingClientRect().width),
        keyBottom: key.bottom, barTop: bar.top, barBottom: bar.bottom, vh: innerHeight,
        scrollH: document.documentElement.scrollHeight, clipped, time: start ? getComputedStyle(start).fontSize : '',
    };
});

// ADMIN'S UNSAVED BAR STANDS UNDER THE PAGE, NOT OVER THE RAIL (the Satin review, 13 Dec 2026; design/satin/shared/desk.css).
// Fixed to the window's whole width and above the rail, it covered the rail's foot — the signed-in name and Sign out —
// for as long as a change was waiting.
test('satin pages: on a computer, Admin\'s Unsaved bar leaves the rail\'s Sign out uncovered', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s rail');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    const day = page.locator('.day-row:not(.is-sunday)').nth(2);
    await page.locator(`#day-cb-${await day.getAttribute('data-date')}`).check({ force: true });
    await day.locator('.pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    const signOut = page.locator('#navSignOutBtn');
    await expect(signOut).toBeVisible();
    const [bar, out] = await Promise.all([page.locator('#stagedBar').boundingBox(), signOut.boundingBox()]);
    if (!bar || !out) throw new Error('no box for the bar or Sign out');
    expect(bar.x, 'the bar starts right of Sign out').toBeGreaterThanOrEqual(out.x + out.width);
    // And Sign out is what is drawn where it stands: nothing on top of it.
    const top = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('#navSignOutBtn') !== null,
        { x: out.x + out.width / 2, y: out.y + out.height / 2 });
    expect(top, 'Sign out is the topmost thing at its own centre').toBe(true);
});

// THE RAIL SAYS IT SCROLLS (the Satin review, 13 Dec 2026; nav-rail.js). On a 1366×768 laptop the guides and their search
// sit under the rail's fold; the drawer's "more below" fade was started only when the drawer OPENS, and a rail never does.
test('satin pages: on a short computer screen the rail fades at its foot while there is more below, and not at the end', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s rail');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedCalendarMember(page, 'G. Miller');
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    const body = page.locator('#navPanel .nav-panel-body');
    await expect(body).toBeVisible();
    const fits = await body.evaluate(b => b.scrollHeight <= b.clientHeight + 2);
    expect(fits, 'premise: at 768px the rail has more than it shows').toBe(false);
    await expect(body, 'the foot fades while there is more below').toHaveClass(/\bhas-more\b/);
    await body.evaluate(b => { b.scrollTop = b.scrollHeight; });
    await expect(body, 'and not once the end is reached').not.toHaveClass(/\bhas-more\b/);
});

// A WORD HUDDLE ON A COMPUTER READS AS ONE COLUMN (the owner, 13 Dec 2026: "the word file huddle on pc looks slightly
// odd"; design/satin/shared/overlays.css). Full width, the head kept today's centred band while the plan took a phone's
// 18px, the prose stopped at 68ch while a table ran the whole window, and the table's frame lost its left side
// behind the job column.
test('satin pages: on a computer a Word Huddle is one centred column — title, prose and table share its edges', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s sheet');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true, huddleDoc: {
        date: '2026-12-13', storageUrl: 'https://example.invalid/h.docx', fileType: 'docx', storagePath: 'huddles/2026-12-13.docx',
        htmlContent: '<h1>Daily Huddle</h1><p>A plan for the day, long enough to wrap onto a second line in a column of reading width, and then some more words.</p>'
            + '<h2>Staffing</h2><table><tr><td><p>Shift</p></td><td><p>Gate</p></td></tr><tr><td><p>06:20–14:20</p></td><td><p>Colleague</p></td></tr></table>' } }; });
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewerBody table')).toBeVisible({ timeout: 15_000 });
    const m = await page.evaluate(() => {
        const r = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect();
        const title = r('#huddleViewerTitle'), tile = r('#huddleViewerHeader > .sp-ptile'), p = r('#huddleViewerBody p'), h2 = r('#huddleViewerBody h2'), wrap = r('#huddleViewerBody .huddle-table-wrap'), body = r('#huddleViewerBody');
        const cs = getComputedStyle(/** @type {HTMLElement} */ (document.querySelector('#huddleViewerBody .huddle-table-wrap')));
        return { titleMid: title.top + title.height / 2, tileMid: tile.top + tile.height / 2, titleL: title.left, pL: p.left, wrapL: wrap.left, h2R: h2.right, wrapR: wrap.right, bodyW: body.width, border: cs.borderLeftWidth };
    });
    expect(m.bodyW, 'a sheet of reading width, not the whole window').toBeLessThanOrEqual(760);
    expect(Math.abs(m.pL - m.wrapL), 'the table starts where the prose does').toBeLessThanOrEqual(1);
    expect(m.titleL, 'the title stands over the text, not 115px in from it').toBeLessThanOrEqual(m.pL + 56);
    expect(Math.abs(m.h2R - m.wrapR), 'a section\'s hairline runs as far as the table').toBeLessThanOrEqual(1);
    expect(m.border, 'the table\'s frame is a border the job column cannot cover').toBe('1px');
    // The title sat at the TOP of the 📋 tile (owner, 13 Dec 2026): its centring rule named the retired date line, so the
    // join dropped it with that line's rules.
    expect(Math.abs(m.titleMid - m.tileMid), 'the title is level with its 📋 tile').toBeLessThanOrEqual(2);
});

// FIND A TRAIN'S STATIONS FILL THE EMPTY COLUMN (owner, 10 Dec 2026; design/satin/trains/screen.css): beside the box until a
// question is asked, under it once the answer needs the column.
test('satin pages: Find a train\'s stations stand beside the box until there is an answer, then go back under it', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s two columns');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/trains.html');
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await expect(page.locator('#trJumpPicks .tr-pick').first()).toBeVisible();
    const at = () => page.evaluate(() => {
        const r = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect();
        const input = r('#trLookupInput'), jump = r('#trJump'), card = r('#trLookupCard'), result = r('#trLookupResult');
        return { inputRight: input.right, inputTop: input.top, inputBottom: input.bottom, jumpLeft: jump.left, jumpTop: jump.top, cardH: card.height, resultLeft: result.left, resultW: result.width };
    });
    const before = await at();
    expect(before.jumpLeft, 'the stations stand to the right of the box').toBeGreaterThan(before.inputRight);
    expect(before.jumpTop, 'level with it, not under it').toBeLessThan(before.inputBottom);
    expect(before.cardH, 'so the card is short (514px when they stacked under the box)').toBeLessThan(320);
    await page.locator('#trLookupInput').fill('Aylesbury, after 17:15');
    await page.locator('#trLookupInput').press('Enter');
    await expect(page.locator('#trLookupResult')).not.toBeEmpty();
    const after = await at();
    expect(after.resultLeft, 'the answer takes the right-hand column').toBeGreaterThan(after.inputRight);
    expect(after.jumpTop, 'and the stations go back under the box').toBeGreaterThan(after.inputBottom);
    expect(after.jumpLeft, 'in the box\'s column').toBeLessThan(after.inputRight);
});

// THE 26 WEEKS' KEY ACROSS THE CARD ON A COMPUTER (owner, 10 Dec 2026; design/satin/newlink/screen.css).
test('satin pages: the 26 weeks\' key is a row across the card on a computer, so the grids start higher', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s key; a phone keeps the list');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/newlink.html');
    await expect(page.locator('#nlWeeksKey .nl-key li').first()).toBeVisible();
    const m = await page.evaluate(() => {
        const items = [...document.querySelectorAll('#nlWeeksKey .nl-key li')].map(li => Math.round(li.getBoundingClientRect().top));
        const card = /** @type {HTMLElement} */ (document.getElementById('nlWeeksCard')).getBoundingClientRect();
        const grid = /** @type {HTMLElement} */ (document.querySelector('#nlWeeksCard .nl-weeks')).getBoundingClientRect();
        return { rows: new Set(items).size, items: items.length, gridFromTop: grid.top - card.top };
    });
    expect(m.items, 'premise: the key has its items').toBeGreaterThanOrEqual(4);
    expect(m.rows, 'the key is a row (two where the window is narrower than its words), not a line each').toBeLessThanOrEqual(2);
    expect(m.gridFromTop, 'the first grid starts within 240px of the card\'s top (309px as a list)').toBeLessThanOrEqual(240);
});

// SETTINGS IN TWO EQUAL COLUMNS (owner, 10 Dec 2026, option A; design/satin/settings/screen.css, satin-dress-cards.js →
// yourDataUnderAccount): equal halves, Your data under Your account — and today's design keeps its own order.
test('satin pages: Settings in two equal columns on a computer, Your data under Your account; today\'s design unchanged', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s columns');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/settings.html');
    await expect(page.locator('#payDataCard')).toBeAttached();
    expect(await page.evaluate(() => document.getElementById('payDataCard')?.parentElement?.className), 'today\'s design: Your data in the side column').toBe('col-side');
    await switchOn(page);
    // A set-up account: its sections folded, as most members find them (the work email saved, the password changed).
    await page.addInitScript(() => { const e = /** @type {any} */ (globalThis).__E2E || (/** @type {any} */ (globalThis).__E2E = {});
        e.getDocData = { workEmail: 'g.miller@chilternrailways.co.uk', passwordSetAt: { toMillis: () => Date.parse('2026-08-01') } }; });
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
    await expect(page.locator('.col-main > #payDataCard')).toBeAttached();
    const m = await page.evaluate(() => {
        const w = (/** @type {string} */ s) => Math.round(/** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect().width);
        const main = /** @type {HTMLElement} */ (document.querySelector('.col-main'));
        return { main: w('.col-main'), side: w('.col-side'), order: [...main.children].map(c => c.id).filter(Boolean) };
    });
    expect(Math.abs(m.main - m.side), `the columns are equal (${m.main} and ${m.side}px)`).toBeLessThanOrEqual(1);
    expect(m.order.slice(-2), 'Your data\'s label and card at the foot of Your account').toEqual(['payDataLabel', 'payDataCard']);
});

// …BUT NOT WHILE YOUR ACCOUNT HAS OPENED ITSELF (the Satin review, 13 Dec 2026; satin-dress-settings.js → yourDataUnderAccount):
// a work email not saved and a surname password open both sections, the left column ran twice the right's length and
// Pay Calculator Data fell below the screen. Your data stays at the foot of the right column, where today's design has it.
test('satin pages: Settings keeps Your data in the right column while Work Email or Password has opened itself', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s columns');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    await expect(page.locator('#contactStatusChip')).toHaveAttribute('data-tone', /^(action|blocked|error)$/);
    await expect(page.locator('.col-side > #payDataCard')).toBeAttached();
    const order = await page.evaluate(() => [...(/** @type {HTMLElement} */ (document.querySelector('.col-side'))).children].map(c => c.id).filter(Boolean));
    expect(order.slice(-2), 'Your data\'s label and card at the foot of the right column').toEqual(['payDataLabel', 'payDataCard']);
    const ends = await page.evaluate(() => ['.col-main', '.col-side'].map(sel => Math.round(/** @type {HTMLElement} */ (document.querySelector(sel)).getBoundingClientRect().height)));
    expect(Math.abs(ends[0] - ends[1]), `the columns end closer than with Your data on the left (${ends.join(' / ')}px)`).toBeLessThan(Math.max(...ends) / 2);
});

// NOTHING MOVES ONCE A CARD PAGE IS SHOWN (the speed audit, 10 Dec 2026; SATIN_DESIGN_LANGUAGE.md §6.8). Satin dresses a
// card page early, but on a first visit the page's own script waits behind the Firebase download: the loading sheet
// lifted over bare headings and the page filled in later, everything under the first section moving down at once
// (New CEA Link 0.81, Pay 0.23). The sheet now waits until the page has drawn (perf-reporter.js → markPageDrawn, set by
// page-start.js, and markPageReady once a page's content is drawn). A slow firebase-client.js plays the first visit.
for (const [url, title] of [['/newlink.html', 'New CEA Link'], ['/paycalc.html', 'Pay']]) {
    test(`satin pages: ${title} does not move once it is shown, even when its own script arrives late`, async ({ page }, info) => {
        onPhone(info);
        await seedMemberSession(page, 'C. Francisco-Charles');
        await switchOn(page);
        const { memberSlug } = await import('../paycalc-migrations.js');
        await page.addInitScript(k => {
            try { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem(k, '1'); } catch { /* */ }
            /** @type {any} */ (window).__shift = 0;
            /** @type {any} */ (window).__moved = [];
            new PerformanceObserver(l => { for (const e of /** @type {any[]} */ (l.getEntries())) if (!e.hadRecentInput) {
                /** @type {any} */ (window).__shift += e.value;
                // What moved, so a failure names it (an element, and its top before → after).
                /** @type {any} */ (window).__moved.push(`${Math.round(e.startTime)}ms ${e.value.toFixed(3)}: ` + (e.sources || []).slice(0, 3).map((/** @type {any} */ x) => `${x.node?.id || x.node?.className || x.node?.nodeName} ${Math.round(x.previousRect.y)}→${Math.round(x.currentRect.y)}`).join(', ')
                    // …and what changed size since the page was drawn, which is what pushed them.
                    + ' — resized: ' + (() => {
                        /** @type {Map<Element, number>} */ const was = /** @type {any} */ (window).__heights || new Map();
                        const grew = (/** @type {Element} */ el) => was.has(el) && Math.abs(el.getBoundingClientRect().height - /** @type {number} */ (was.get(el))) >= 4;
                        // The innermost elements that changed height (an ancestor of one changes with it), and any that came or went.
                        const changed = [...was.keys()].filter(el => el.isConnected && grew(el) && ![...el.children].some(grew));
                        const gone = [...was.keys()].filter(el => !el.isConnected && /** @type {number} */ (was.get(el)) >= 4);
                        return [...changed.map(el => `${el.id || el.className || el.nodeName} ${Math.round(/** @type {number} */ (was.get(el)))}→${Math.round(el.getBoundingClientRect().height)}`),
                            ...gone.map(el => `${el.id || el.className || el.nodeName} removed`)].slice(0, 8).join(', ');
                    })());
            } }).observe({ type: 'layout-shift', buffered: true });
            // The height of every element in <main> at the moment the page is marked drawn.
            // (Polled each frame: an init script runs before the page's own <html> exists.)
            const watch = () => {
                if (!document.documentElement?.classList.contains('page-drawn')) { requestAnimationFrame(watch); return; }
                /** @type {any} */ (window).__drawnAt = Math.round(performance.now());
                /** @type {any} */ (window).__heights = new Map([...document.querySelectorAll('body *')].map(el => [el, el.getBoundingClientRect().height]));
            };
            requestAnimationFrame(watch);
        }, `myb_pc_${memberSlug('C. Francisco-Charles')}_setup`);
        await page.route('**/firebase-client.js', async r => { await new Promise(f => setTimeout(f, 1200)); await r.continue(); });
        await page.goto(url);
        await expect(page.locator('html')).toHaveClass(/page-drawn/, { timeout: 10_000 });
        await expect(page.locator('main')).toBeVisible();
        await page.waitForTimeout(800);
        const { shift, moved, drawnAt } = await page.evaluate(() => ({ shift: /** @type {any} */ (window).__shift, moved: /** @type {any} */ (window).__moved, drawnAt: /** @type {any} */ (window).__drawnAt }));
        expect(shift, `${title}: nothing moved once shown (0.8 or 0.2 when the sheet lifted over bare headings) — drawn at ${drawnAt}ms; ${moved.join(' | ')}`).toBeLessThan(0.05);
    });
}

// …and a page with nothing of its own to draw — a signed-out visitor — is drawn by its sign-in card: page-start.js marks
// the page drawn once its decision is made, so the card is never held behind the loading sheet until the 3s ends it.
test('satin pages: signed out, a card page\'s sign-in card shows at once — the loading sheet never holds it', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('#loginCard'), 'the sign-in card is shown well inside the sheet\'s 3s').toBeVisible({ timeout: 1500 });
    await expect(page.locator('html')).toHaveClass(/page-drawn/);
});

// ── FOUND WHEN SATIN BECAME THE DEFAULT (10 Dec 2026): the whole phone suite run once with Satin on, and every failure
// sorted into today's design measured (most) and a real fault in Satin (these). Each is pinned here, in Satin, because
// the rest of the suite keeps today's design as its default (fixtures.js).

test('satin pages: signed out, the sign-in card\'s first field takes the focus once the sheet lifts', async ({ page }) => {
    // The card asked for focus while Satin's sheet still held the page at visibility:hidden, and a hidden control takes
    // none: keyboard sign-in began on <body>. It asks again once the page is drawn (perf-reporter.js → whenPageDrawn).
    await switchOn(page);
    await page.goto('/settings.html');
    await page.locator('#loginGradeTrigger').waitFor();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id || ''), { message: 'focus is on the grade picker' }).toBe('loginGradeTrigger');
});

test('satin pages: a Team week that could not be read fits a phone, its message and Try again in view', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.failGetDocs = true; });
    await seedCalendarMember(page);
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('#tvRetry')).toBeVisible();
    const geo = await page.evaluate(() => {
        const wrap = /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap'));
        const range = document.createRange(); range.selectNodeContents(/** @type {Node} */ (document.querySelector('.tv-pending')));
        const w = wrap.getBoundingClientRect();
        return { over: wrap.scrollWidth - wrap.clientWidth, left: Math.min(...[...range.getClientRects()].map(r => r.left)) - w.left };
    });
    expect(geo.over, 'the one-line heads held the table wider than the phone').toBeLessThanOrEqual(0);
    expect(geo.left, 'the message starts off the left edge ("ldn\'t check this week")').toBeGreaterThanOrEqual(0);
});

test('satin pages: Trains at 320px under 1.3× text — Last trains scrolls in its own frame, and a long station chip wraps', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-10-21T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await switchOn(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/trains.html');
    await page.locator('[data-view="stations"]').click();
    await page.locator('#trLastChevron').click();
    await expect(page.locator('#trLast .tr-last tbody tr').first()).toBeVisible();
    const at1 = await page.evaluate(() => {
        const t = /** @type {HTMLElement} */ (document.querySelector('#trLast .tr-last')), f = /** @type {HTMLElement} */ (document.getElementById('trLast'));
        return t.getBoundingClientRect().width - f.getBoundingClientRect().width;
    });
    expect(at1, 'at the normal size the table fits its card, its heads wrapping (it ran 24px under the card\'s edge)').toBeLessThanOrEqual(0.5);
    await scaleText(page, 1.3);
    const m = await page.evaluate(() => {
        const card = (/** @type {Element} */ e) => /** @type {HTMLElement} */ (e.closest('.card, .content-card')).getBoundingClientRect().right;
        const chips = [...document.querySelectorAll('.tr-pick')].filter(c => c.getClientRects().length);
        return { frame: getComputedStyle(/** @type {Element} */ (document.getElementById('trLast'))).overflowX,
                 chipsOut: chips.filter(c => c.getBoundingClientRect().right > card(c) + 0.5).map(c => (c.textContent || '').trim()) };
    });
    expect(m.frame, 'past what wrapping can do, the table scrolls in its own frame').toBe('auto');
    expect(m.chipsOut, 'a station chip runs past its card').toEqual([]);
});

test('satin pages: a guide\'s header keeps the app\'s name on a 320px phone under 1.5× text', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto('/staff-guide.html');
    await expect(page.locator('.sp-gname')).toBeVisible();
    await scaleText(page, 1.5);
    const right = await page.evaluate(() => Math.max(...[...document.querySelectorAll('.sp-gname, .sp-gname *')].map(e => e.getBoundingClientRect().right)));
    expect(right, '"Roster" ran past the screen\'s edge').toBeLessThanOrEqual(320);
});

test('satin pages: New CEA Link at 320px under 1.3× text — the best figure\'s pill stays in its cell', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/newlink.html');
    await page.locator('[data-persona="all"]').click();
    await expect(page.locator('#nlPersonaPanel .nl-persona')).toHaveCount(6);
    await scaleText(page, 1.3);
    const out = await page.evaluate(() => [...document.querySelectorAll('#nlPersonaPanel .nl-fig .nl-best')].flatMap(td => {
        const b = /** @type {Element} */ (td.querySelector('b')), c = td.getBoundingClientRect();
        const range = document.createRange(); range.selectNodeContents(b);   // its words, as newlink.spec.js measures a cell
        return [...range.getClientRects()].filter(r => r.right > c.right + 0.5 || r.left < c.left - 0.5).map(() => (b.textContent || '').trim());
    }));
    expect(out, 'a best figure\'s pill left its cell (13.5px)').toEqual([]);
});

test('satin pages: Pay\'s guide link keeps a gap after its 📖 and before its →', async ({ page }, info) => {
    // A flex row drops the spaces inside its emoji's and arrow's spans: the review pack of 11 Dec 2026 showed
    // "📖Pay Calculator Guide — what each figure means→", the three touching.
    onPhone(info);
    await seedSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/paycalc.html');
    const link = page.locator('.guide-footer-link a');
    await expect(link).toBeVisible();
    const g = await link.evaluate(a => {
        const [emoji, arrow] = [a.firstElementChild, a.lastElementChild].map(e => /** @type {Element} */ (e).getBoundingClientRect());
        const t = [...a.childNodes].find(n => n.nodeType === 3 && /\S/.test(n.textContent ?? ''));
        const r = document.createRange(); r.selectNodeContents(/** @type {Node} */ (t)); const words = r.getBoundingClientRect();
        return { before: words.left - emoji.right, after: arrow.left - words.right };
    });
    expect(g.before, 'the 📖 touches the words').toBeGreaterThanOrEqual(6);
    expect(g.after, 'the → touches the words').toBeGreaterThanOrEqual(6);
});

test('satin pages: paper keeps the page\'s own heading — Satin\'s page head and the guide\'s door do not print', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium' || isTouchProject(info), 'page.pdf() is desktop Chromium\'s');
    await switchOn(page);
    await page.goto('/staff-guide.html');
    await expect(page.locator('.sp-gdoor')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const pdf = (await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1');
    expect(Math.max(...[...pdf.matchAll(/\/Count\s+(\d+)/g)].map(m => +m[1])), 'the door pushed the guide onto a third sheet').toBe(2);
    // The guides that print their header as the title banner (guide-shell.css → Print) print the guide's title, not the
    // app's name over a full-size icon (the Satin check, 11 Dec 2026): the door moved the title out, so a copy stays.
    await page.goto('/railcard-guide.html');
    await expect(page.locator('.sp-gdoor')).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    const banner = await page.evaluate(() => {
        const h = /** @type {HTMLElement|null} */ (document.querySelector('.page-header'));
        return { text: h?.innerText ?? '', icons: [...(h?.querySelectorAll('img') ?? [])].filter(i => i.checkVisibility()).length };
    });
    expect(banner.text, 'the printed banner names the guide').toMatch(/Railcard/);
    expect(banner.text, 'the printed banner is not the app\'s name').not.toMatch(/Marylebone Roster/);
    expect(banner.icons, 'no app icon on the printed banner').toBe(0);
    await page.emulateMedia({ media: 'screen' });
    await seedSession(page, 'G. Miller');
    await page.goto('/paycalc.html');
    await expect(page.locator('.sp-door-head').first()).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.sp-door-head').first(), 'the page head printed').toBeHidden();
});

test('satin pages: on a computer Team\'s names stand whole — the phone\'s "…" is the phone\'s', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s Team');
    await page.setViewportSize({ width: 1280, height: 650 });
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await seedCalendarMember(page, ADMIN);
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').first()).toBeVisible();
    const cut = await page.locator('.team-table tbody th.tv-name-col').evaluateAll(ths => ths.filter(t => t.scrollWidth > t.clientWidth + 1).map(t => t.textContent?.trim()));
    expect(cut, 'no name ends in "…" on a computer').toEqual([]);
});

test('satin pages: beside the rail, Pay\'s total bar stands under the page — never under the menu', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s rail');
    await page.setViewportSize({ width: 1280, height: 650 });
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { for (const k of ['myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1'); });
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/sp-rail/);
    await expect(page.locator('#netDisplay')).toContainText('£');
    await page.mouse.wheel(0, 1600);   // the figure scrolls away; the bar takes its place
    const bar = page.locator('#stickyTotal');
    await expect(bar).toBeVisible();
    const g = await page.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.getElementById('stickyTotal')).getBoundingClientRect();
        const r = /** @type {HTMLElement} */ (document.getElementById('navPanel')).getBoundingClientRect();
        const sheet = /** @type {HTMLElement} */ (document.querySelector('.app')).getBoundingClientRect();
        return { barLeft: b.left, barRight: b.right, railRight: r.right, sheetLeft: sheet.left, sheetRight: sheet.right };
    });
    expect(g.barLeft, 'clear of the rail (its label read "ake-home")').toBeGreaterThanOrEqual(g.railRight);
    expect(Math.abs(g.barLeft - g.sheetLeft) <= 2 && Math.abs(g.barRight - g.sheetRight) <= 2, 'the sheet\'s width, under it').toBe(true);
});

test('satin pages: a short window keeps the phone\'s layout, centred — a laptop at 150% is 853 × 433', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer zoomed');
    await page.setViewportSize({ width: 853, height: 433 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    const g = await page.evaluate(() => { const r = /** @type {HTMLElement} */ (document.querySelector('main.container')).getBoundingClientRect(); return { left: r.left, right: innerWidth - r.right }; });
    expect(Math.abs(g.left - g.right), `centred (it stood ${Math.round(g.left)}px from the left and ${Math.round(g.right)}px from the right)`).toBeLessThanOrEqual(2);
});

test('satin pages: a computer narrowed under the rail\'s width gets the drawer back, as a dialog, and wide again the rail', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the rail is a computer\'s');
    await page.setViewportSize({ width: 1024, height: 768 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await expect(page.locator('body')).not.toHaveClass(/sp-rail/);
    const panel = page.locator('#navPanel');
    await expect(panel).toBeHidden();
    await expect(panel).toHaveAttribute('aria-hidden', 'true');
    await page.locator('#navMenuBtn').click();
    await expect(panel).toBeVisible();
    await expect(panel).toHaveAttribute('role', 'dialog');
    // Widened with the drawer open: it closes by its own ✕ (its history entry given back), and stands as the rail.
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(page.locator('body')).toHaveClass(/sp-rail/);
    await expect(panel).toHaveAttribute('role', 'navigation');
    await expect(panel).not.toHaveAttribute('aria-hidden', /.*/);
    await expect(panel).toBeVisible();
    // And narrowed again, a closed drawer.
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(panel).toHaveAttribute('aria-hidden', 'true');
    await expect(panel).toBeHidden();
});

test('satin pages: Admin wears it, and its moved controls still act', async ({ page }, info) => {
    onPhone(info);
    const errors = collectFatalErrors(page);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    expect(await loaded(page, 'satin-dress-cards.js')).toBe(true);
    // Who and Today join the week's quiet line — moved, with their ids.
    await expect(page.locator('.week-nav > .sp-sub #thisWeekBtn')).toHaveCount(1);
    await expect(page.locator('.week-nav > .sp-sub #fieldMemberTrigger')).toHaveCount(1);
    await expect(page.locator('#thisWeekBtn')).toHaveCount(1);
    // Today still brings the week back after a step away.
    const week = page.locator('#weekNavLabel');
    const before = await week.textContent();
    await page.locator('#nextWeekBtn').click();
    await expect(week).not.toHaveText(before ?? '');
    await page.locator('#thisWeekBtn').click();
    await expect(week).toHaveText(before ?? '');
    // The Tips words the owner approved for Satin's colours replace today's.
    const tips = await page.evaluate(async () => JSON.stringify((await import('/admin-tips.js')).CARD_TIPS));
    expect(tips).toContain('takes the colour of what it will become');
    expect(tips).not.toContain('The row turns <strong>gold</strong>');
    expect(errors).toEqual([]);
});

test('satin pages: Admin\'s sign-in screen wears it before anybody is signed in', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('#loginCard')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await expect(page.locator('#loginCard .sp-door-head')).toHaveCount(1);
    await expect(page.locator('#loginCard .sp-door-line')).toHaveText('Admin');
});

test('satin pages: Settings wears it, and the switch on it still turns the design off', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    await expect(page.locator('main.app.sp-sheet')).toHaveCount(1);
    await expect(page.locator('#satinCard')).toBeVisible();
    await page.locator('#satinChevron').click();
    const box = page.locator('#satinToggle');
    await expect(box).toBeChecked();
    await box.uncheck();
    expect(await page.evaluate(k => localStorage.getItem(k), KEY), 'off is written, so it outlasts the default (v28.77)').toBe('0');
});

test('satin pages: the Links Selector wears it — Start and the views in the bar, the arrows beside the month', async ({ page }, info) => {
    onPhone(info);
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('body')).toHaveClass(/satinsel/);
    await expect(page.locator('.sp-selbar #selectorStartBtn')).toHaveCount(1);
    await expect(page.locator('.sp-selbar #selectorViewYear')).toHaveCount(1);
    await expect(page.locator('.month-year')).toHaveText('January 2027');
    await page.locator('#nextMonth').click();
    await expect(page.locator('.month-year')).toHaveText('February 2027');
    await page.locator('#prevMonth').click();
    await expect(page.locator('.month-year')).toHaveText('January 2027');
    // A view in the bar still changes the view.
    await page.locator('#selectorViewYear').click();
    await expect(page.locator('#selectorViewYear')).toHaveAttribute('aria-pressed', 'true');
    expect(errors).toEqual([]);
});

// ON A COMPUTER THE SELECTOR'S CONTROLS ARE A ROW IN THE PAGE (owner, 10 Dec 2026: "Do it", approving the prototype).
// The phone's floating bar covered the week beneath it on a laptop; from 1024px the same bar is moved into the sheet,
// under the proposal and week pickers (satin-dress-links-selector.js → placeSelectorBar), and back if the window narrows.
test('satin pages: on a computer the Links Selector\'s controls are a row under the pickers — and float again on a phone', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s layout, and a window narrowed to a phone\'s');
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    const bar = page.locator('nav.sp-selbar');
    await expect(bar).toHaveClass(/sp-selbar--inpage/);
    const where = () => bar.evaluate(b => ({
        afterPickers: b.previousElementSibling?.id === 'selectorControls',
        inBody: b.parentElement === document.body,
        position: getComputedStyle(b).position,
        height: Math.round(b.getBoundingClientRect().height),
        aboveGrid: b.getBoundingClientRect().bottom <= (document.getElementById('calendarDisplay')?.getBoundingClientRect().top ?? 0) + 1,
    }));
    expect(await where(), 'a 40px row in the page, straight under the pickers, above the grid').toEqual({ afterPickers: true, inBody: false, position: 'static', height: 40, aboveGrid: true });
    // The four views are one group a screen reader can name; Start stands apart from it.
    const views = page.getByRole('group', { name: 'View' });
    await expect(views.getByRole('button')).toHaveCount(4);
    await expect(views.locator('#selectorStartBtn')).toHaveCount(0);
    // It still does what it did: Compare is chosen, and the comparison is drawn.
    await views.getByRole('button', { name: 'Compare all' }).click();
    await expect(page.locator('#selectorViewCompare')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.cmp-table')).toBeVisible();
    await info.attach('selector-row-1366.png', { body: await page.screenshot(), contentType: 'image/png' });
    // Narrowed to a phone, the bar floats again; widened, it is back in the page.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(bar).not.toHaveClass(/sp-selbar--inpage/);
    expect(await where()).toMatchObject({ inBody: true, position: 'fixed' });
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(bar).toHaveClass(/sp-selbar--inpage/);
    expect(await where()).toMatchObject({ afterPickers: true, position: 'static' });
});

test('satin pages: a guide wears it, and its back link and PDF button keep their labels', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/railcard-guide.html?from=admin.html');
    await expect(page.locator('body')).toHaveClass(/satinguide/);
    expect(await loaded(page, 'satin-dress-guides.js')).toBe(true);
    await expect(page.locator('.sp-gdoor h1')).toHaveText('Railcard Guide');
    await expect(page.locator('.sp-gdoor .sp-gq')).toHaveText('Which railcard gives what discount');
    // guide-back.js ran after the move: the arrow names, and goes to, the page it came from.
    await expect(page.locator('.page-header .btn-back')).toHaveAttribute('aria-label', 'Back to Admin');
    await expect(page.locator('.sp-gdoor #savePdfBtn')).toHaveAttribute('aria-label', 'PDF — save or print this guide');
});

// THE AUDIT OF 8 DEC 2026 — three faults Satin had added, each held here so it cannot come back unseen.
test('satin pages: a guide\'s moved title is a section named by it, so a screen reader moving by landmark finds it', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/railcard-guide.html');
    await expect(page.getByRole('region', { name: 'Railcard Guide' })).toBeVisible();
});

test('satin pages: what the Calendar draws in a day is in the day\'s name, and the menu\'s initials can be read', async ({ page }, info) => {
    onPhone(info);
    await suppressCalendarNotices(page);
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day .sf-body').first()).toBeAttached();
    // Label in Name (WCAG 2.5.3): the words drawn in a day ("Late", "14:00", "22:30") are painted from data-t, not
    // written, because written as lines of their own they read "Late14:0022:30", which no day's name says.
    const cells = await new AxeBuilder({ page }).include('#calendarDisplay').withRules(['label-content-name-mismatch']).analyze();
    expect(cells.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
    // The initials keep the member's own colour, which is chosen for WHITE initials; navy on it was 2.9:1.
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navPanelAvatar')).toBeVisible();
    await page.waitForTimeout(600);   // the menu slides in; a scan mid-slide reads colours that are still moving
    const initials = await new AxeBuilder({ page }).include('.nav-panel-footer').withRules(['color-contrast']).analyze();
    expect(initials.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

// TODAY'S PILL CLEARS THE CORNER (owner, 10 Dec 2026: "Is the AL emoji blending into the 10?"). The navy pill a
// two-digit today wears ran 3px into the shift's emoji on a 360px phone and touched it at 384, where every bare date
// cleared it. 10 December 2026 on annual leave, as the owner's screen had it.
test('satin pages: today\'s date pill clears the corner\'s emoji, as every other date does', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = ['09', '10', '11'].map(d => ({ id: `al${d}`, memberName: 'G. Miller', date: `2026-12-${d}`, type: 'annual_leave', value: 'AL', note: '' })); });
    await suppressCalendarNotices(page);
    await seedCalendarMember(page, 'G. Miller');
    await switchOn(page);
    for (const [width, k] of /** @type {const} */ ([[360, 1], [384, 1], [384, 1.15]])) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        const today = page.locator('.calendar-day.today');
        await expect(today.locator('.sf-glyph')).toBeVisible();
        if (k !== 1) await scaleText(page, k);
        const gap = await today.evaluate(c => (/** @type {Element} */ (c.querySelector('.sf-glyph'))).getBoundingClientRect().left
            - (/** @type {Element} */ (c.querySelector('.day-number'))).getBoundingClientRect().right);
        expect(gap, `${width}px${k === 1 ? '' : ` at ${k}× text`}: today's pill ends ${gap.toFixed(1)}px before the emoji`).toBeGreaterThanOrEqual(1);
    }
});

// THE CORNER SAYS ONE THING (owner, 8 Dec 2026): the bank holiday's star and the shift's emoji fought for one corner,
// and Christmas Day's tree was drawn twice. December 2026 has all three: payday on the 18th, Christmas on the 25th,
// the Boxing Day bank holiday on Monday the 28th.
test('satin pages: a day\'s corner holds one thing — its mark, or else its shift\'s emoji — and Christmas has one tree', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-12-08T09:00:00Z'));
    await suppressCalendarNotices(page);
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('.month-year').first()).toHaveText(/December 2026/);
    await expect(page.locator('.calendar-day .sf-body').first()).toBeAttached();
    const days = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.calendar-day:not(.other-month)')].map(c => [
        c.querySelector('.day-number')?.firstChild?.textContent?.trim(),
        { corner: c.querySelector('.sf-corner')?.textContent ?? '', glyph: c.querySelector('.sf-glyph')?.textContent ?? '',
          tree: getComputedStyle(c, '::after').content, date: c.querySelector('.day-number')?.textContent?.trim() },
    ])));
    for (const [n, d] of Object.entries(days)) {
        expect(!!d.corner && !!d.glyph, `the ${n}th has a mark AND a shift emoji in its corner`).toBe(false);
        expect(d.date, `the ${n}th's date stands alone`).toBe(n);
    }
    expect(days['18'].corner, 'payday').toBe('💷');
    expect(days['28'].corner, 'the bank holiday').toBe('⭐');
    expect(days['25'].corner, 'Christmas Day: its tree is at its foot, not in the corner too').toBe('');
    expect(days['25'].tree).toContain('🎄');
});

// ONE WIDTH (owner, 8 Dec 2026: App Notices "doesn't seem to be the same size as other pop outs. It is particularly
// narrow"): About took the standard width in Satin and the menu's two pop-ups kept today's compact one, 300px against
// 338 on a 375px phone. And the empty history's line kept the NAVY panel's ink, white on Satin's paper.
test('satin pages: App Notices is About\'s width, and its empty line can be read', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await suppressCalendarNotices(page);
    await seedCalendarMember(page, ADMIN);
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day .sf-body').first()).toBeAttached();
    const width = (/** @type {string} */ sel) => page.locator(sel).evaluate(e => Math.round(e.getBoundingClientRect().width));
    await page.locator('.title-icon').first().click();
    await expect(page.locator('#iconLightboxContent')).toBeVisible();
    // Its LAYOUT width, which no opening transform touches; App Notices is then polled until it draws at it.
    const about = await page.locator('#iconLightboxContent').evaluate(e => /** @type {HTMLElement} */ (e).offsetWidth);
    await page.keyboard.press('Escape');
    await expect(page.locator('#iconLightbox')).not.toHaveClass(/visible/);
    await page.locator('#navMenuBtn').click();
    await page.locator('.nav-panel-link--notices').click();
    await expect(page.locator('#navNoticesContent')).toBeVisible();
    // POLLED, not read once after a sleep: the panel opens from scale(0.88) (shared-overlays.css), and on a
    // loaded runner WebKit measured it at 297px, 338 × 0.88, still opening (8 Dec 2026). A panel that never
    // grows to About's width still fails here, after the timeout.
    await expect.poll(() => width('#navNoticesContent'), { message: 'App Notices against About', timeout: 5000 }).toBe(about);
    await expect(page.locator('#navNoticesEmpty')).toBeVisible();
    const scan = await new AxeBuilder({ page }).include('#navNoticesContent').withRules(['color-contrast']).analyze();
    expect(scan.violations.map(v => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

// THE LINKS SELECTOR PASS (8 Dec 2026): Compare all at 1.3x text — the proposals' names ran into each other, and
// "15:15-23:25" ran out of its cell into the next. Names wrap; a time too wide for its column stands start over end.
test('satin pages: Compare all at larger text keeps every name and every time inside its own column', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('.sp-selbar')).toBeVisible();
    await page.locator('#selectorViewCompare').click();
    await expect(page.locator('.cmp-table .cmp-time').first()).toBeVisible();
    await scaleText(page, 1.3);
    await page.waitForTimeout(300);
    const out = await page.evaluate(() => {
        /** @type {string[]} */ const bad = [];
        for (const th of document.querySelectorAll('.cmp-table thead th')) {
            const range = document.createRange(); range.selectNodeContents(th);
            const r = range.getBoundingClientRect(), b = th.getBoundingClientRect();
            if (r.width && (r.left < b.left - 0.5 || r.right > b.right + 0.5)) bad.push(`head "${th.textContent?.trim()}"`);
        }
        // The time's TEXT, measured as drawn (a range over it), whatever it is split into — or not.
        for (const t of document.querySelectorAll('.cmp-table .cmp-time')) {
            const td = /** @type {Element} */ (t.closest('td'));
            const range = document.createRange(); range.selectNodeContents(t);
            for (const r of range.getClientRects()) {
                const b = td.getBoundingClientRect();
                if (r.width && (r.left < b.left - 0.5 || r.right > b.right + 0.5)) { bad.push(`time "${t.textContent}"`); break; }
            }
        }
        return bad;
    });
    expect(out, 'out of its column at 1.3x').toEqual([]);
});

// THE OWNER'S WORDS FOR THE SELECTOR IN SATIN (8 Dec 2026: "Make all three word changes"): the bar's "Compare" and
// "With mine", each speaking a name that STARTS with what it shows (WCAG 2.5.3); "You start on" over the week; and the ?
// panel naming the arrows Satin draws, not "← Prev and Next →", which it does not. The panel and About's Tips name the
// two renamed views as the bar shows them.
test('satin pages: the Links Selector speaks the owner\'s shorter words, and each still names what it shows', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('.sp-selbar')).toBeVisible();
    for (const [id, shown, name] of [['selectorViewCompare', 'Compare', 'Compare all'], ['selectorViewMine', 'With mine', 'With mine: my roster beside the proposal']]) {
        const b = page.locator(`#${id}`);
        await expect(b.locator('span:not(.btn-ico)')).toHaveText(shown);
        await expect(b).toHaveAccessibleName(name);
        expect(name.startsWith(shown), `${id}: the name starts with the words shown`).toBe(true);
        // One line: the words are no taller than one line of their own type.
        const lines = await b.locator('span:not(.btn-ico)').evaluate(s => Math.round(s.getBoundingClientRect().height / parseFloat(getComputedStyle(s).lineHeight)));
        expect(lines, `${shown} keeps to one line`).toBe(1);
    }
    // select-sheet.js points the label at the picker's button; its name holds the words shown, as 2.5.3 asks.
    const weekLabel = page.locator('.sp-choice label', { hasText: 'start on' });
    await expect(weekLabel).toHaveText('You start on');
    const forId = /** @type {string} */ (await weekLabel.getAttribute('for'));
    await expect(page.locator(`[id="${forId}"]`)).toHaveAccessibleName(/you start on/i);
    await expect(page.locator('#selectorTipCompare')).toHaveText('Compare shows every proposal side by side');
    await expect(page.locator('#selectorTipMine')).toHaveText('With mine puts your roster today beside a proposal');
    await page.locator('#selectorNoteBox .btn-card-tips').click();
    const panel = page.locator('#tipsLbBody');
    await expect(panel).toContainText('use the ‹ › arrows beside the month');
    await expect(panel).not.toContainText('Prev and Next');
    await expect(panel).not.toContainText('Compare all');
    await expect(panel).not.toContainText('With my roster');
    await expect(panel).toContainText('With mine');
});

// NEW CEA LINK (owner, 8 Dec 2026: "Do your suggestions"): a card page in Admin's recipe, with what only it has
// (newlink-satin.css; SATIN_DESIGN_LANGUAGE.md §6.5). Off, it is today's and loads no Satin module; on, its tile is in
// the masthead, the way to the Links Selector leads with THAT page's tile on every draw, a chosen tile is raised paper
// (never the page's solid teal), the costs are a warning's orange, and the grid's label is no warning at all.
test('satin pages: New CEA Link — off, today\'s; on, the card page with its own tiles, choices and grid', async ({ page }, info) => {
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/newlink.html');
    await expect(page.locator('.nl-name-title')).toHaveCount(3);
    await page.waitForTimeout(400);
    await expect(page.locator('body')).not.toHaveClass(/satinnewlink/);
    expect(await loaded(page, 'satin-dress-cards.js'), 'satin-dress-cards.js is not downloaded with the switch off').toBe(false);
    if (!isTouchProject(info)) return;   // the phone's layout; a computer's has tests of its own

    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await expect(page.locator('body')).toHaveClass(/satinnewlink/);
    // One tile per page (owner, 10 Dec 2026): the page's head carries it, the masthead does not.
    await expect(page.locator('#newlinkBadge')).toBeHidden();
    await expect(page.locator('main > .sp-page-head .sp-ptile[data-page="newlink"]')).toBeVisible();
    await expect(page.locator('.nl-picks .nl-onward .sp-ptile[data-page="selector"]')).toHaveCount(1);
    // The costs: a warning's orange quiet tint (the green beside it good news).
    const tint = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(e => getComputedStyle(e).backgroundColor);
    expect(await tint('.nl-side--cost'), 'costs are not the gains\' green').not.toBe(await tint('.nl-side--gain'));
    // A chosen tile is raised PAPER, not the page's teal; the grid's label carries no ⚠️ and no red.
    await page.locator('#nlPersonaChips button').nth(1).click();
    const chosen = page.locator('#nlPersonaChips button[aria-pressed="true"]');
    await expect(chosen).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await expect(page.locator('.nl-flag').first()).toBeVisible();
    await expect(page.locator('.nl-flag > [aria-hidden="true"]').first()).toBeHidden();
    await expect(page.locator('.nl-flag').first()).toHaveCSS('border-top-style', 'none');
    // Another proposal's weeks are drawn afresh, and its way to the calendar still leads with the Selector's tile.
    await page.locator('#nlWeeksTabs button').nth(2).click();
    await expect(page.locator('.nl-weeks-one.is-chosen .nl-onward .sp-ptile[data-page="selector"]')).toHaveCount(1);
    await expect(page.locator('.nl-weeks-one.is-chosen .nl-onward .nl-file-icon')).toHaveCount(0);
});

// NEW CEA LINK'S OTHER STATES (owner, 8 Dec 2026: "Are all states … rendered in … satin"): its sign-in door named
// "Calendar" with the 📅 tile, and its "not for you" card wore the Calendar's gold, until the door knew the page
// (satin-common.js → PAGE_DOOR); the pack's PDF viewer was today's full-screen navy bar until it became a sheet.
test('satin pages: New CEA Link\'s sign-in names the page, and a pack file opens in a sheet', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/newlink.html');
    const door = page.locator('#loginCard .sp-door-head');
    await expect(door.locator('.sp-ptile')).toHaveAttribute('data-page', 'newlink');
    await expect(door.locator('.sp-door-line')).toHaveText('New CEA Link');

    await seedMemberSession(page, 'G. Miller');
    await page.goto('/newlink.html');
    await expect(page.locator('body')).toHaveClass(/satinnewlink/);
    await page.locator('#nlPackList .nl-file').first().click();
    const panel = page.locator('#pdfViewerPanel');
    await expect(panel).toBeVisible();
    await expect(panel, 'a sheet: the 24px corner on top').toHaveCSS('border-top-left-radius', '24px');
    // Against navy itself, resolved on this page: Satin's header has no fill of its own (the body's navy shows through),
    // so comparing with the header's colour compared with transparent, and a navy bar passed.
    const navy = await page.evaluate(() => { const p = document.createElement('div'); p.style.color = 'var(--primary-blue)'; document.body.append(p); const c = getComputedStyle(p).color; p.remove(); return c; });
    expect(navy, 'premise: navy resolved').not.toBe('');
    await expect(page.locator('.pdf-viewer-bar'), 'a paper head, not a navy bar').not.toHaveCSS('background-color', navy);
    const close = await page.locator('#pdfViewerClose').boundingBox();
    const zoomIn = await page.locator('#pdfViewerZoomIn').boundingBox();
    expect(close && zoomIn && close.y + close.height <= zoomIn.y, 'the ✕ stands above the zoom\'s +, not on it').toBe(true);
});

// NEW CEA LINK FOR THE KEYBOARD AND THE SCREEN READER (owner, 8 Dec 2026: "Do all"): no screenshot shows a focus ring,
// so every Tab stop on the dressed page is walked and must show one — an outline or a ring drawn as a shadow — and the
// page is scanned by axe in its states (the persona panel open, another proposal's weeks, a file open) for contrast,
// names and roles. A phone's keyboard is rare; a Bluetooth one, or Switch Control, is not.
test('satin pages: New CEA Link — every Tab stop shows a focus ring, and axe finds nothing in its states', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/newlink.html');
    await expect(page.locator('body')).toHaveClass(/satinnewlink/);
    await page.locator('#nlPersonaChips button').nth(1).click();
    /** @type {string[]} */ const bare = [];
    const seen = new Set();
    await page.locator('#nlStatusCard .btn-card-tips').focus();
    for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab');
        const hit = await page.evaluate(() => {
            const el = /** @type {HTMLElement|null} */ (document.activeElement);
            if (!el || el === document.body || !el.closest('main')) return null;
            const cs = getComputedStyle(el);
            // A ring is 2px or more: Satin's resting edge is a 1px inset hairline, which is not a focus indicator.
            const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) || /-?\d+px -?\d+px 0px ([2-9]|\d\d)px/.test(cs.boxShadow);
            const id = el.id || `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}:${(el.textContent ?? '').trim().slice(0, 20)}`;
            // The control itself is marked, not its words: the one-page sheet is linked twice, in the same words.
            const again = el.dataset.walked === '1';
            el.dataset.walked = '1';
            return { id, ring, again };
        });
        if (!hit) continue;
        if (hit.again) break;
        seen.add(`${seen.size}:${hit.id}`);
        if (!hit.ring) bare.push(hit.id);
    }
    expect(seen.size, 'premise: the walk reached the page\'s controls').toBeGreaterThanOrEqual(30);
    expect(bare, 'a Tab stop with no visible focus ring').toEqual([]);
    for (const step of [async () => {}, async () => page.locator('#nlWeeksTabs button').nth(2).click(),
        async () => { await page.locator('#nlPackList .nl-file').first().click(); await expect(page.locator('#pdfViewerPanel')).toBeVisible(); }]) {
        await step();
        await page.waitForTimeout(400);
        const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
        expect(scan.violations.map(v => `${v.id}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    }
});

// NEW CEA LINK'S POLISH (owner, 8 Dec 2026: "Do all"): the three names stand level whatever their lines; stuck, the
// proposals' strip runs to the sheet's edges with its track whole (the track once fell to 16px, the tabs pushed into
// columns of their own).
test('satin pages: New CEA Link — the names stand level, and the stuck tabs keep their track across the sheet', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await chooseNewLink(page, 'Balanced V6');   // the vote is in: the suite's default is nothing chosen
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/newlink.html');
    await expect(page.locator('body')).toHaveClass(/satinnewlink/);
    const centres = await page.locator('.nl-name-title').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    expect(Math.max(...centres) - Math.min(...centres), `the names' centres: ${centres}`).toBeLessThanOrEqual(1);
    // The winner is good news, in green (owner, 10 Dec 2026): its cell green above blue and red, the other two paper.
    const won = page.locator('.nl-name--won');
    await expect(won, 'premise: the vote is in').toHaveCount(1);
    const [wr, wg, wb] = ((await fill(won)).match(/\d+/g) ?? []).map(Number);
    expect(wg, `the winner's cell is green (${wr}, ${wg}, ${wb})`).toBeGreaterThan(Math.max(wr, wb));
    await expect(won.locator('.nl-name-won')).toHaveText(/Chosen/);
    for (const other of await page.locator('.nl-name:not(.nl-name--won)').all()) expect(await fill(other), 'the other two stay paper').toBe('none');
    // …and its edge follows the card's corner (owner, 10 Dec 2026: "The corner is missing to the green box"): the
    // card clips its cells, so a square winner lost its edge, and the card's, at the corner.
    const corners = await page.evaluate(() => ({
        card: getComputedStyle(/** @type {Element} */ (document.querySelector('.nl-picks'))).borderTopLeftRadius,
        first: getComputedStyle(/** @type {Element} */ (document.querySelector('.nl-names > li:first-child .nl-name'))).borderTopLeftRadius,
        last: getComputedStyle(/** @type {Element} */ (document.querySelector('.nl-names > li:last-child .nl-name'))).borderTopRightRadius,
    }));
    expect(corners.first, 'the first cell rounds as the card does').toBe(corners.card);
    expect(corners.last, 'and the last cell').toBe(corners.card);
    const row = page.locator('#nlWeeksPanel tbody tr').nth(10);
    await row.evaluate(e => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 300));
    const tabs = page.locator('#nlWeeksTabs');
    await expect(tabs).toHaveClass(/\bis-stuck\b/);
    const m = await tabs.evaluate(t => {
        const sheet = /** @type {Element} */ (document.querySelector('main.app')).getBoundingClientRect(), r = t.getBoundingClientRect();
        const tabsRect = [...t.querySelectorAll('.nl-tab')].map(b => b.getBoundingClientRect());
        return { left: r.left - sheet.left, right: sheet.right - r.right, track: parseFloat(getComputedStyle(t, '::before').width),
                 oneRow: tabsRect.every(b => Math.abs(b.top - tabsRect[0].top) < 1) };
    });
    expect([m.left, m.right], 'stuck, the strip reaches the sheet\'s edges').toEqual([0, 0]);
    expect(m.track, 'the track runs under all three tabs').toBeGreaterThan(300);
    expect(m.oneRow, 'the three tabs share one row').toBe(true);
});

// ONE MASTHEAD (the cross-page audit, 8 Dec 2026, experiments/livery/audit.spec.mjs): every page's masthead had passed
// its own checks, but side by side it was 56px on the Calendar and the Selector, 52 on Admin, Settings and New CEA
// Link at 320px (the menu shrunk to a 36px circle), 50 on a sign-in screen (the name moved 3px on signing in) and 64
// on a guide. The guide's rule: the masthead is 56px and its menu the 40px circle, on every page and at every width.
test('satin pages: every masthead is 56px with the 40px menu circle — each page, signed in or out, at 375 and 320px', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await switchOn(page);
    /** @type {Array<[string, string, string]>} the page, its masthead, signed out or in */
    const PAGES = [['/admin.html', '.app-header', 'out'], ['/railcard-guide.html', '.page-header', 'out'],
        ['/', '.header', 'in'], ['/admin.html', '.app-header', 'in'], ['/settings.html', '.app-header', 'in'],
        ['/newlink.html', '.app-header', 'in'], ['/links-selector.html?proposal=LC-26-T10&line=7', '.app-header', 'in']];
    const found = [];
    // Signed out first, at both widths: seeding a session is an init script that runs on every later navigation.
    for (const who of ['out', 'in']) {
        if (who === 'in') { await suppressCalendarNotices(page); await seedCalendarMember(page, ADMIN); await seedSession(page, ADMIN); }
        for (const width of [375, 320]) {
            await page.setViewportSize({ width, height: 812 });
            for (const [url, head] of PAGES.filter(p => p[2] === who).map(p => [p[0], p[1]])) {
                await page.goto(url);
                await expect(page.locator('body')).toHaveClass(/satin/);
                await page.waitForTimeout(400);
                const m = await page.locator(head).first().evaluate(h => {
                    const menu = [...h.querySelectorAll('#navMenuBtn, .btn-back')].find(e => e.getBoundingClientRect().width);
                    const r = menu?.getBoundingClientRect();
                    return { height: Math.round(h.getBoundingClientRect().height), menu: r ? `${Math.round(r.width)}×${Math.round(r.height)}` : 'none' };
                });
                found.push(`${url} ${who} ${width}: ${m.height}px, menu ${m.menu}`);
            }
        }
    }
    // "No menu" is right only signed out: a signed-in page that lost its ☰ is a page you cannot leave.
    const wrong = found.filter(f => !(/ out \d+: 56px, menu (40×40|none)$/.test(f) || / in \d+: 56px, menu 40×40$/.test(f)));
    expect(wrong, `every masthead 56px, its menu a 40px circle:\n${found.join('\n')}`).toEqual([]);
    // A premise: the signed-out walk really was signed out (no menu offered), or it proves nothing about that state.
    expect(found.filter(f => / out \d+: .*menu none$/.test(f)).length, 'the signed-out Admin offers no menu').toBeGreaterThan(0);
});

// TRAINS (owner, 8 Dec 2026: "highly and cohesively design and polish the trains page"). A card page, Admin's recipe;
// trains-satin.css is only what it has. What it must never do: replace a control (the views, the day, the lookup keep
// their ids and still act), or lose the countdown — Admin moves a section's datum INTO its hint, and Trains rewrites
// its hint on every redraw, which took a moved chip with it in the prototype. The chip is placed by the grid instead.
test('satin pages: Trains — off, today\'s; on, the card page, its views and day still act, and the countdown survives a redraw', async ({ page }, info) => {
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/trains.html');
    await expect(page.locator('#trChanges *').first()).toBeAttached();
    await page.waitForTimeout(400);
    await expect(page.locator('body')).not.toHaveClass(/satintrains/);
    expect(await loaded(page, 'satin-dress-cards.js'), 'satin-dress-cards.js is not downloaded with the switch off').toBe(false);
    if (!isTouchProject(info)) return;   // the phone's layout; a computer's has tests of its own

    const errors = collectFatalErrors(page);
    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await expect(page.locator('#trainsBadge'), 'one tile per page: the head\'s, not the masthead\'s too').toBeHidden();
    // The countdown: on the overview's header, beside its hint — never inside it.
    const chip = page.locator('#trCountdown');
    await expect(chip).toHaveText('5 days to go');
    expect(await chip.evaluate(c => c.closest('.hint') === null), 'the chip is not moved into the hint').toBe(true);
    // A redraw rewrites the hint (a day changed); the chip is still there, and still says it.
    await page.locator('.tr-tab[data-day="SO"]').click();
    await expect(page.locator('.tr-tab[data-day="SO"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip).toBeVisible();
    await expect(chip).toHaveText('5 days to go');
    // The views still change the view, and the chosen one is raised paper, not raspberry.
    await page.locator('.tr-tab[data-view="stations"]').click();
    await expect(page.locator('#trViewStations')).toBeVisible();
    // Polled: the tab eases its fill, so a read straight after the click lands mid-transition.
    await expect.poll(() => page.locator('.tr-tab[data-view="stations"]').evaluate(t => getComputedStyle(t).backgroundColor),
        { message: 'the chosen view is paper' }).toBe('rgb(255, 255, 255)');
    // The lookup still answers.
    await page.locator('#trLookupInput').fill('Aylesbury 17:15');
    await expect(page.locator('#trLookupResult .tr-jr-first')).toBeVisible();
    expect(errors).toEqual([]);
});

test('satin pages: Trains\' and Pay\'s sign-in names the page, and the page\'s own head waits until you are in', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    for (const [url, cls, name] of [['/trains.html', /satintrains/, 'Trains'], ['/paycalc.html', /satinpay/, 'Pay Calculator']]) {
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(cls);
        await expect(page.locator('#loginCard .sp-door-line')).toHaveText(name);
        await expect(page.locator('.sp-page-head'), 'two heads would name the page twice').toBeHidden();
    }
});

// THE FOCUS RINGS STAND OUT (8 Dec 2026, the accessibility audit, experiments/livery/a11y.spec.mjs). Satin repainted
// surfaces and three kept a ring chosen for the old colour: navy on the Calendar's navy bar (1:1), gold on the white
// menu and pop-ups (1.5:1), white on a guide's light PDF button. Each ring must reach 3:1 against what is behind it —
// the button itself for a ring drawn inside, the surface round it for one drawn outside.
/** The focused element's ring, held against what is painted behind it. @param {import('@playwright/test').Page} page @param {string} sel */
async function ringContrast(page, sel) {
    // Keyboard modality, so .focus() shows :focus-visible. A real key, not a modifier: WebKit does not count Shift, and
    // after a tap opened the pop-up its focused controls drew no ring here though a keyboard reaches them with one.
    await page.keyboard.press('Tab');
    return page.evaluate(s => {
        const el = /** @type {HTMLElement} */ (document.querySelector(s));
        el.focus();
        const cv = document.createElement('canvas'); cv.width = cv.height = 1; const cx = /** @type {CanvasRenderingContext2D} */ (cv.getContext('2d', { willReadFrequently: true }));
        /** @param {string} c */
        const rgba = c => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
        /** @param {Element|null} e */
        const behind = e => { const stack = []; for (; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) { stack.push(c); if (c[3] > 0.99) break; } }
            let out = [255, 255, 255]; for (let i = stack.length - 1; i >= 0; i--) { const a = stack[i][3]; out = [0, 1, 2].map(k => stack[i][k] * a + out[k] * (1 - a)); } return out; };
        /** @param {number[]} c */
        const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
        const cs = getComputedStyle(el);
        if (!el.matches(':focus-visible') || cs.outlineStyle === 'none' || parseFloat(cs.outlineWidth) < 2) return 0;
        const ring = rgba(cs.outlineColor), ground = behind(parseFloat(cs.outlineOffset) < 0 ? el : el.parentElement);
        const mixed = [0, 1, 2].map(k => ring[k] * ring[3] + ground[k] * (1 - ring[3]));
        const a = lum(mixed), b = lum(ground);
        return Math.round((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) * 100) / 100;
    }, sel);
}

test('satin pages: every focus ring stands out from its surface — the Calendar\'s bar, the menu, the pop-ups and sheets, a guide', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(60_000);
    await seedCalendarMember(page, ADMIN);
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await page.locator('.calendar-day .sf-body').first().waitFor({ state: 'attached' });
    /** @type {Record<string, number>} */ const got = {};
    const read = async (/** @type {string} */ sel) => { got[sel] = await ringContrast(page, sel); };
    for (const sel of ['#todayBtn', '#teamViewBtn', '#alBtn', '#adminBtn', '#payBtn']) await read(sel);
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navPanelClose')).toBeVisible();
    for (const sel of ['#navPanelClose', '.nav-panel-pill:not([aria-current])', '.nav-panel-link', '#navSignOutBtn']) await read(sel);
    await page.keyboard.press('Escape');
    await page.locator('.title-icon').first().click();
    await expect(page.locator('#iconLightboxClose')).toBeVisible();
    for (const sel of ['#iconLightboxClose', '#lightboxPrintBtn', '#bugReportLink']) await read(sel);
    await page.keyboard.press('Escape');
    await page.locator('.calendar-day.today').click();
    await expect(page.locator('#dayDetailClose')).toBeVisible();
    await read('#dayDetailClose');
    await page.keyboard.press('Escape');
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightboxClose')).toBeVisible();
    await read('#alLightboxClose');
    await page.goto('/railcard-guide.html?from=admin.html');
    await expect(page.locator('body')).toHaveClass(/satinguide/);
    await read('#savePdfBtn');
    const faint = Object.entries(got).filter(([, r]) => r < 3).map(([s, r]) => `${s} ${r}:1`);
    expect(faint, 'a focus ring under 3:1 against its surface (0 = no ring at all)').toEqual([]);
});

test('satin pages: at Android\'s largest text, Admin\'s Unsaved bar stays on the screen and the Selector\'s proposal is not cut', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2027, 1, 10, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await page.locator('#day-cb-2027-02-12').check({ force: true });
    await page.locator('.day-row[data-date="2027-02-12"] .pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    const oneLine = await page.locator('#stagedBar').boundingBox();
    await scaleText(page, 2);
    await page.waitForTimeout(300);
    const past = await page.evaluate(() => [...document.querySelectorAll('#stagedBar, #stagedBar *')]
        .filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.id || e.className));
    expect(past, 'nothing in the Unsaved bar runs past the screen\'s edge at 2x text').toEqual([]);
    expect((await page.locator('#stagedBar').boundingBox())?.height, 'premise: at 2x the bar has wrapped onto more rows').toBeGreaterThan((oneLine?.height ?? 0) * 1.5);
    // …and it is the BAR that wrapped: the words keep the bar's width, rather than a column one word wide beside the buttons.
    const widths = await page.evaluate(() => [document.querySelector('.staged-bar-label'), document.getElementById('stagedBar')].map(e => e?.getBoundingClientRect().width ?? 0));
    expect(widths[0], 'the Unsaved words take the bar\'s width at 2x text').toBeGreaterThan(widths[1] * 0.7);
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await seedSession(page, ADMIN);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('body')).toHaveClass(/satinsel/);
    await scaleText(page, 2);
    await page.waitForTimeout(300);
    const cut = await page.evaluate(() => { const f = /** @type {HTMLElement} */ (document.querySelector('#selectorControls .fieldpick .fieldpick-face'));
        return { overflow: f.scrollWidth > f.clientWidth + 1, ellipsis: getComputedStyle(f).textOverflow === 'ellipsis', text: f.textContent?.trim() }; });
    expect(cut.text, 'premise: the proposal\'s name is shown').toContain('Level Crossing');
    expect(cut.ellipsis || cut.overflow, 'the proposal\'s name is whole at 2x text').toBe(false);
});

// THE COLOUR REGISTER (SATIN_DESIGN_LANGUAGE.md §3.4 — owner, 8 Dec 2026): every repeated thing wears the colour of
// what it means. These read the PAINT, as a member sees it: a day's row and a picker's day in its kind's tint, Rest
// outlined and empty; a saved change in its kind; a section's tile in its status; a change's tile in its status.
/** The element's own fill, or 'none'. @param {import('@playwright/test').Locator} l */
const fill = l => l.evaluate(e => {
    // Through a canvas: Satin's colours are color-mix()es, which an engine may report in OKLAB rather than rgb().
    const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
    cx.fillStyle = getComputedStyle(e).backgroundColor; cx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = cx.getImageData(0, 0, 1, 1).data;
    return a === 0 ? 'none' : `rgb(${r}, ${g}, ${b})`;
});
const WHITE = 'rgb(255, 255, 255)';

test('satin pages: the colour register — Admin\'s days, its pickers and its saved changes wear their kinds', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 21, 9, 0));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [
        { id: 'r1', memberName: 'G. Miller', date: '2026-12-11', type: 'annual_leave', value: 'AL', note: '' },
        { id: 'r2', memberName: 'G. Miller', date: '2026-12-23', type: 'rdw', value: '08:00-16:00', note: '' }]; });
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    const row = (/** @type {string} */ d) => page.locator(`.day-row[data-date="2026-12-${d}"]`);
    await expect(row('24').locator('.col-base .badge-late'), 'premise: the 24th is a late on the roster').toHaveCount(1);
    await expect(row('22').locator('.col-base .badge-rest'), 'premise: the 22nd is a rest day').toHaveCount(1);
    // A late wears Late's tint; a rest day is outlined and empty; the two never match.
    const late = await fill(row('24'));
    expect(late, 'a rostered day wears its kind').not.toBe(WHITE);
    expect(late).not.toBe('none');
    // Polled: a day row eases its fill, so a read under load can land mid-transition (seen once in a full local run).
    await expect.poll(() => fill(row('22')), { message: 'Rest is outlined and empty' }).toBe('none');
    // The leave picker: each day its kind, a record on the day included — and a rest day reads as one.
    await page.locator('#alChevron').click();
    const day = (/** @type {string} */ iso) => page.locator(`#alRangePicker .rp-day[data-iso="${iso}"]`).filter({ visible: true }).first();
    await expect(day('2026-12-11')).toHaveAttribute('data-kind', 'al');
    await expect(day('2026-12-22')).toHaveAttribute('data-kind', 'rest');
    await expect(day('2026-12-24')).toHaveAttribute('data-kind', 'late');
    expect(await fill(day('2026-12-24')), 'a picker day wears its kind').not.toBe('none');
    expect(await fill(day('2026-12-22')), 'a picker rest day stays empty').toBe('none');
    // Saved Changes: each change carries, and wears, its kind.
    await page.locator('#overridesChevron').click();
    const card = page.locator('.override-card[data-type="rdw"]');
    await expect(card).toHaveCount(1);
    expect(await fill(card), 'a saved change wears its kind').not.toBe(WHITE);
});

// PAY'S CARDS, DESIGNED (owner, 10 Dec 2026: "that whole area needs much more clarity … The rest of the cards on pay need
// some satin design work"; the prototype approved: "Do the redesign you mentioned"). The payslip's facts are ONE card —
// the dates, the tax year with how often Chiltern pays, what is saved, then the calendar as a row with a tile and a ›;
// and where a figure comes from is ONE list, its chosen row a breath of navy.
test('satin pages: Pay — the payslip\'s facts are one card with the calendar as a row; a figure\'s source is one list', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-12-09T12:52:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('#pmSub')).toHaveText(/Tax year/);
    const facts = await page.evaluate(() => {
        const r = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
        const bg = (/** @type {string} */ s) => getComputedStyle(/** @type {Element} */ (document.querySelector(s))).backgroundColor;
        const link = /** @type {Element} */ (document.getElementById('rosterViewLink'));
        return {
            meta: r('.period-meta'), save: r('.save-row'), link: r('#rosterViewLink'),
            fills: [bg('.period-meta'), bg('.save-row'), bg('#rosterViewLink')],
            tile: getComputedStyle(link, '::before').content, go: getComputedStyle(link, '::after').content,
            goPos: getComputedStyle(link, '::after').position, underline: getComputedStyle(link).textDecorationLine,
            arrowShown: /** @type {HTMLElement} */ (link.querySelector('.rvl-arrow')).checkVisibility(),
            how: getComputedStyle(/** @type {Element} */ (document.getElementById('pmSub')), '::after').content,
            hintShown: /** @type {HTMLElement} */ (document.querySelector('.period-controls .period-hint')).checkVisibility(),
        };
    });
    expect(new Set(facts.fills).size, 'the three parts are one paper').toBe(1);
    expect(facts.fills[0], 'white paper').toBe('rgb(255, 255, 255)');
    expect(Math.abs(facts.save.top - facts.meta.bottom), 'joined, with no gap').toBeLessThanOrEqual(1);
    expect(Math.abs(facts.link.top - facts.save.bottom), 'joined, with no gap').toBeLessThanOrEqual(1);
    // Drawn with an empty alternative (`'📅' / ''`), so a screen reader hears the link's words, not the emoji.
    expect(facts.tile, 'the calendar row leads with its tile, never read aloud').toBe('"📅" / ""');
    expect(facts.go, 'and ends with a ›, never read aloud').toBe('"›" / ""');
    expect(facts.goPos, 'the › sits in the row, not loose beside it').toBe('static');
    expect(facts.underline, 'a row, not an underlined line').toBe('none');
    expect(facts.arrowShown, 'the ← is today\'s, not the row\'s').toBe(false);
    expect(facts.how, 'how often Chiltern pays is a fact on the card').toMatch(/every 4 weeks/);
    expect(facts.hintShown, 'and not a second line under the payslip').toBe(false);
    // Where this year's Holiday Pay Premium comes from: one white list, no row a card of its own.
    await page.locator('#hppCardToggle').click();
    const list = await page.evaluate(() => {
        const box = /** @type {Element} */ (document.querySelector('.hpp-mode-toggle'));
        const rows = [...box.querySelectorAll('.hpp-mode-opt')];
        return { fill: getComputedStyle(box).backgroundColor, gap: getComputedStyle(box).rowGap,
            radii: rows.map(o => getComputedStyle(o).borderTopLeftRadius),
            chosen: rows.filter(o => /** @type {HTMLInputElement} */ (o.querySelector('input')).checked).map(o => getComputedStyle(o).color) };
    });
    expect(list.fill, 'one white panel').toBe('rgb(255, 255, 255)');
    expect(parseFloat(list.gap) || 0, 'rows touch, hairlines between').toBe(0);
    expect(list.radii.every(x => x === '0px'), 'no row a card of its own').toBe(true);
    expect(list.chosen.length).toBe(1);
});

// THE TYPE AUDIT (owner, 10 Dec 2026: "Make sure all the fonts are audited across satin to spot issues like the last
// one", and "Shouldn't gaps under section headings be consistent?"). Every card page with every section open, read by
// e2e/satin-type.js: no word under the scale's 11px, three weights and no fourth, and under every section's description
// the one gap (design/satin/shared/cards.css → ONE GAP) — they were 13px on Admin to 33px on New CEA Link.
test('satin pages: the type audit — every card page: nothing under 11px, three weights, one gap under every section\'s words', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await page.addInitScript(() => { for (const k of ['myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup', 'myb_notif_prompt_done', 'myb_install_prompt_done']) localStorage.setItem(k, '1'); });
    await switchOn(page);
    await stubPerfReads(page);
    await stubUsageReads(page);
    /** @type {string[]} */
    const faults = [];
    for (const [url, who] of [['/settings.html', 'G. Miller'], ['/paycalc.html', 'G. Miller'], ['/trains.html', 'G. Miller'], ['/admin.html', 'G. Miller'], ['/operations.html', ADMIN]]) {
        await (url === '/operations.html' ? seedSession(page, who) : seedMemberSession(page, who));
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(/satinadmin/);
        await page.waitForTimeout(1200);
        // Every section open: a header without a state (Pay's) is shut while its body is.
        await page.evaluate(() => { for (const c of document.querySelectorAll('.card[id], .content-card[id]')) {
            const t = /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'));
            if (t && t.getAttribute('aria-expanded') !== 'true' && !c.querySelector('.card-collapsible-body.open, .collapsible-body.open')) t.click();
        } });
        await page.waitForTimeout(900);
        // Admin with a change staged, so its bar's count is read too (a bold number in a bold line was 900).
        if (url === '/admin.html') {
            await page.locator('#day-cb-2026-12-10').check({ force: true });
            await page.locator('.day-row[data-date="2026-12-10"] .pill-annual_leave').click();
            await expect(page.locator('#stagedCount')).toBeVisible();
        }
        // Read until the page holds still: its dressing is a module's, and on a slow WebKit run Pay's came after a fixed
        // wait (CI, 10 Dec 2026: every Pay gap read 10px once, 14px on the retry). What it reads LAST is what counts —
        // a real fault does not settle away, a page still dressing does.
        const read = async () => {
            const { text, gaps } = await page.evaluate(typeCensus);
            /** @type {string[]} */ const f = [];
            for (const r of text) {
                if (r.size > 0 && r.size < 11) f.push(`${url} ${r.el} is ${r.size}px: “${r.text}”`);
                if (![400, 600, 700].includes(r.weight)) f.push(`${url} ${r.el} is weight ${r.weight}: “${r.text}”`);
            }
            for (const g of gaps.filter(x => /hint/.test(x.last))) {
                if (g.gap < 11 || g.gap > 15) f.push(`${url} ${g.card}: ${g.gap}px from its description to ${g.first}`);
            }
            return f;
        };
        let last = await read();
        for (let i = 0; i < 10 && last.length; i++) { await page.waitForTimeout(500); last = await read(); }
        faults.push(...last);
    }
    expect(faults, 'the guide\'s scale (§5) and the one gap under a section\'s words').toEqual([]);
});

// Saved Changes at Admin's size (owner, 10 Dec 2026, with a photo: "Large font on this. We changed the rest of the fonts
// on admin"): a 15px date, its kind in capitals and the time on a third line made each change an 80px tile.
test('satin pages: a saved change is two lines at Admin\'s size — the date, then its kind in its own words beside its time', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = [
        { id: 's1', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '14:45-22:00', note: '' },
        { id: 's2', memberName: 'G. Miller', date: '2026-12-19', type: 'shift', value: '06:20-14:50', note: '', source: 'roster_import' }]; });
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await page.locator('#overridesChevron').click();
    const card = page.locator('.override-card[data-type="rdw"]');
    await expect(card).toBeVisible();
    const m = await card.evaluate(c => {
        const px = (/** @type {string} */ s) => parseFloat(getComputedStyle(/** @type {Element} */ (c.querySelector(s))).fontSize);
        const top = (/** @type {string} */ s) => Math.round(/** @type {Element} */ (c.querySelector(s)).getBoundingClientRect().top);
        return { date: px('.oc-date'), case: getComputedStyle(/** @type {Element} */ (c.querySelector('.list-type-pill'))).textTransform,
            pillTop: top('.list-type-pill'), valueTop: top('.oc-value'), h: c.getBoundingClientRect().height };
    });
    expect(m.date, 'the date at the card\'s size, not a heading\'s').toBeLessThanOrEqual(14);
    expect(m.case, 'the kind in its own words, not capitals').toBe('none');
    expect(Math.abs(m.pillTop - m.valueTop), 'the time beside its kind, not a line of its own').toBeLessThanOrEqual(3);
    expect(m.h, 'two lines, not three').toBeLessThanOrEqual(60);
    // A roster upload's tag comes after the time, so where the line wraps it is the tag that moves, never the time.
    const pdf = await page.locator('.override-card[data-type="shift"]').evaluate(c => {
        const r = (/** @type {string} */ s) => /** @type {Element} */ (c.querySelector(s)).getBoundingClientRect();
        return { pill: Math.round(r('.list-type-pill').top), value: Math.round(r('.oc-value').top), tagAfter: r('.source-pill').left > r('.oc-value').left || r('.source-pill').top > r('.oc-value').top };
    });
    expect(Math.abs(pdf.pill - pdf.value), 'an uploaded change keeps its time beside its kind').toBeLessThanOrEqual(3);
    expect(pdf.tagAfter, 'the PDF tag comes after the time').toBe(true);
});

test('satin pages: the colour register — Settings\' tiles are their status; Trains\' changes lead with theirs', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    // The password still on its surname default: a to-do, so its tile is the warning's; the design switch is on: done.
    await expect(page.locator('#passwordStatusChip')).toHaveAttribute('data-tone', /action|blocked/);
    await expect(page.locator('#satinStatusChip')).toHaveAttribute('data-tone', 'ok');
    const tile = (/** @type {string} */ id) => page.locator(`#${id} .card-header h2 > span[aria-hidden="true"]`);
    const todo = await fill(tile('passwordCard')), done = await fill(tile('satinCard'));
    expect([todo, done]).not.toContain('none');
    // By hue: a to-do is the warning's warm tint (red above blue), done the good-news green (green highest).
    const rgb = (/** @type {string} */ c) => (c.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const [tr, , tb] = rgb(todo), [dr, dg, db] = rgb(done);
    expect(tr, `a to-do tile is warm (${todo})`).toBeGreaterThan(tb + 10);
    expect(dg, `a done tile is green (${done})`).toBeGreaterThan(Math.max(dr, db));

    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await page.goto('/trains.html');
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    const chip = page.locator('.tr-heads .tr-head > .tr-chip').filter({ has: page.locator('.tr-chip-fig') }).first();
    await expect(chip, 'premise: a change with a figure').toHaveCount(1);
    // The words are the chip's words, whatever the tile does with them.
    await expect(chip).toHaveText(/^[+−-]\d+ a day$/);
    const box = await chip.boundingBox();
    expect(Math.round(box?.width ?? 0), 'the status tile is 48px').toBe(48);
    expect(await fill(chip), 'and wears its status').not.toBe('none');
});

// TRAINS' ROUTES (owner, 10 Dec 2026: "Trains needs a highly designed, polished and cohesive rework with more colour";
// route colours, "Yes"). A fifth family in the register, on Trains only: each route its own colour (livery-trains-
// satin.css → THE ROUTES). What it must never do: colour a route with no words beside it (rule 6), give two routes one
// colour, take a status colour, or reach today's design.
test('satin pages: the colour register — Trains\' routes: each its own colour, always with its words; today\'s design has none', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/trains.html');
    await expect(page.locator('.tr-heads .tr-route-tag').first(), 'premise: the tags are in the markup').toBeAttached();
    await expect(page.locator('.tr-heads .tr-route-tags').first(), 'today\'s design shows no tags').toBeHidden();
    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    // The tags: words first, the colour second — every one says its route, and wears a tint.
    const tags = page.locator('.tr-heads .tr-route-tag');
    await expect(tags.first()).toBeVisible();
    for (const t of await tags.all()) {
        await expect(t).toHaveText(/^(Birmingham line|Oxford line|via High Wycombe|via Amersham|Stopping trains|Main line)$/);
        expect(await fill(t), 'a tag wears its route\'s tint').not.toBe('none');
    }
    // The grid: each column's dots in its route's colour, and its head names the route in words.
    await page.locator('.tr-tab[data-view="grid"]').click();
    const cols = await page.locator('.tr-grid thead th[data-route]').evaluateAll(ths => ths.map(th => ({
        route: th.getAttribute('data-route') ?? '', words: (th.textContent ?? '').replace(/\s+/g, ' ').trim(),
        dot: (() => {
            const i = [...(th.parentElement?.children ?? [])].indexOf(th);
            const d = th.closest('table')?.querySelector(`tbody tr:not(.tr-grid-band) > :nth-child(${i + 1}) .tr-dot:not(.tr-dot--some):not(.tr-dot--new):not(.tr-dot--lost)`);
            if (!d) return '';
            // Through a canvas, as `fill` reads: an engine may report a color-mix() in OKLAB.
            const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
            cx.fillStyle = getComputedStyle(d).backgroundColor; cx.fillRect(0, 0, 1, 1);
            return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',');
        })(),
    })));
    expect(cols.length, 'premise: the grid has columns').toBeGreaterThan(2);
    for (const c of cols) expect(c.words, `a ${c.route} column says where it goes`).toMatch(/:\d\d\s*[A-Za-z]/);
    const byRoute = new Map(cols.filter(c => c.dot).map(c => [c.route, c.dot]));
    expect(byRoute.size, 'premise: three routes or more in the grid').toBeGreaterThan(2);
    expect(new Set(byRoute.values()).size, `one colour per route: ${[...byRoute].join(' · ')}`).toBe(byRoute.size);
    const token = (/** @type {string} */ v) => page.evaluate(name => {
        const e = document.createElement('i'); e.style.color = `var(${name})`; document.body.append(e);
        const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        cx.fillStyle = getComputedStyle(e).color; e.remove(); cx.fillRect(0, 0, 1, 1);
        return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(',');
    }, v);
    const navy = await token('--primary-blue'), green = await token('--green');
    for (const [route, dot] of byRoute) {
        expect(dot, `${route}: not today's navy dot`).not.toBe(navy);
        expect(dot, `${route}: never the good-news green`).not.toBe(green);
    }
});

test('satin pages: the colour register — before the new link starts, the Selector shows your days, dashed; today\'s design keeps the date', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-11-27T09:00:00Z'));
    await seedSession(page, ADMIN);
    await page.addInitScript(k => localStorage.setItem(k, '1'), SELECTOR_WELCOME_KEY);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    const first = page.locator('.calendar-day.selector-blank').first();
    await expect(first, 'premise: the month opens before the link starts').toHaveCount(1);
    await expect(first).toHaveClass(/selector-was/);
    await expect(first).toHaveAttribute('data-kind', /^(early|late|night|rest|spare|rdw|al|sick|other)$/);
    // Today's design: the date alone, as it always was.
    await expect(first.locator('.selector-was-time')).toBeHidden();
    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satinsel/);
    const was = page.locator('.calendar-day.selector-blank').first();
    await expect(was.locator('.selector-was-time')).toBeVisible();
    // Outside the proposal: dashed, and no fill.
    expect(await was.evaluate(e => getComputedStyle(e).borderTopStyle)).toBe('dashed');
    expect(await fill(was)).toBe('none');
});

test('satin pages: the colour register — New CEA Link\'s choices wear the kind of day they are about', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/newlink.html');
    await expect(page.locator('body')).toHaveClass(/satinnewlink/);
    const icon = (/** @type {string} */ id) => page.locator(`#nlPersonaChips .nl-tile[data-persona="${id}"] .nl-tile-icon`);
    const rgb = async (/** @type {string} */ id) => ((await fill(icon(id))).match(/\d+/g) ?? []).map(Number);
    const [er, , eb] = await rgb('earlies'), [lr, , lb] = await rgb('lates');
    expect(er, 'Prefer earlies wears Early\'s warm tint').toBeGreaterThan(eb + 10);
    expect(lb, 'Prefer lates wears Late\'s blue').toBeGreaterThan(lr + 10);
});

// PAY IN SATIN (owner, 9 Dec 2026: "Do all your recommendations based on a highly designed cohesive version of satin.
// Remember some colour"). A card page, Admin's recipe; paycalc-satin.css is what only Pay has. What must hold: off,
// today's page and no Satin module; on, the payslip's arrows still change the payslip, its title drops the number the
// chip beside it already shows (the options keep their whole words), and the money that is yours is GREEN.
test('satin pages: Pay — off, today\'s; on, the card page: the payslip between its arrows, and the take-home green', async ({ page }, info) => {
    await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(page.locator('body')).not.toHaveClass(/satinpay/);
    expect(await loaded(page, 'satin-dress-cards.js'), 'satin-dress-cards.js is not downloaded with the switch off').toBe(false);
    if (!isTouchProject(info)) return;   // the phone's layout; a computer's has tests of its own

    const errors = collectFatalErrors(page);
    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    // The payslip's title: no "· P36" on the face; the option, which the list and a screen reader read, keeps it.
    const face = page.locator('#periodSelectTrigger .fieldpick-face');
    await expect(face).toHaveText(/^Paid \d+ \w+ \d{4}$/);
    expect(await page.locator('#periodSelect').evaluate(s => /** @type {HTMLSelectElement} */ (s).selectedOptions[0].textContent),
        'the option keeps its number').toMatch(/· P\d+$/);
    // "Now" is said as Admin's week says it (owner, 10 Dec 2026: "The date reads differently in admin to pay"): no ● in
    // the title, and "This pay period" on the line beneath, with the gold dot.
    await expect(face.locator('.sp-now-dot')).toHaveCount(0);
    expect(await page.locator('.period-controls > .sp-sub').evaluate(e => getComputedStyle(e, '::after').content),
        'today\'s payslip says so beneath it').toBe('"This pay period"');
    // The calendar's days wear the kind a rate does: a worked Sunday's chip is the Sunday rate's chip, not Late's blue.
    await page.locator('#rosterDaysToggle').click();
    const sunday = page.locator('.roster-day-chip--sun').first();
    await expect(sunday).toBeVisible();
    const sunFill = await fill(page.locator('#badge-sun'));
    expect(sunFill, 'premise: the Sunday rate has a tint at all').not.toBe('none');
    expect(await fill(sunday), 'a calendar Sunday wears the Sunday rate\'s tint').toBe(sunFill);
    // Earlier and Later still page through the payslips.
    const before = await face.textContent();
    await page.locator('#prevBtn').click();
    await expect(face).not.toHaveText(before ?? '');
    await expect(face).not.toHaveText(/· P\d+$/);
    await expect(face.locator('.sp-now-dot'), 'an earlier payslip has no ● and nothing gold').toHaveCount(0);
    expect(await page.locator('#todayPeriodBtn').evaluate(e => getComputedStyle(e, '::after').content),
        'paged away, the way back says so in words, as Admin\'s week does').toBe('"Back to this pay period"');
    expect(await face.evaluate(f => getComputedStyle(f, '::first-letter').color), 'the P of Paid stays navy')
        .toBe(await face.evaluate(f => getComputedStyle(f).color));
    // The money that is yours is green: the take-home's tile.
    const tile = await fill(page.locator('.result-net'));
    const [r, g, b] = (tile.match(/\d+/g) ?? []).map(Number);
    expect(g > r && g > b, `the take-home's tile is green (${tile})`).toBe(true);
    // A rate wears its kind: Rest Day Working RDW's tint. A rostered Saturday keeps today's orange — grey is a rest
    // day's colour in Satin, and the owner read a grey Saturday as one (9 Dec 2026).
    expect(await fill(page.locator('#badge-rdw')), 'RDW and a Saturday do not look alike').not.toBe(await fill(page.locator('#badge-sat')));
    const [sr, sg, sb] = ((await fill(page.locator('#badge-sat'))).match(/\d+/g) ?? []).map(Number);
    expect(sr > sg && sg > sb, `a rostered Saturday's rate is orange, not a rest day's grey (${sr},${sg},${sb})`).toBe(true);
    // From your calendar: a kind whose hours match the calendar is a green tile, one that differs an orange one, as
    // today's are (owner, 9 Dec 2026: "Recorded changes change colour in the old version").
    const fillBtn = page.locator('#fillFromRosterBtn');
    if (await fillBtn.isVisible()) await fillBtn.click();
    const row = page.locator('.roster-row--matched').first();
    await expect(row).toBeVisible();
    const [mr, mg, mb] = ((await fill(row)).match(/\d+/g) ?? []).map(Number);
    expect(mg > mr && mg > mb, `hours that match the calendar: a green tile (${mr},${mg},${mb})`).toBe(true);
    const cat = await row.getAttribute('data-cat');
    await page.locator(`#${cat}H`).fill('1');
    await page.locator(`#${cat}H`).blur();
    const differs = page.locator(`.roster-row--differs[data-cat="${cat}"]`);
    await expect(differs).toBeVisible();
    await expect.poll(async () => { const [r, g, b] = ((await fill(differs)).match(/\d+/g) ?? []).map(Number); return r > g && g > b; },
        { message: 'hours that differ from the calendar: an orange tile' }).toBe(true);
    expect(errors).toEqual([]);
});

// PAY'S RATES ARE TILES, ITS RESULTS ON THE SHEET (owner, 10 Dec 2026: Pay "has big blocks of white. It doesn't feel
// cohesive with admin or calendar"). Each rate row is a tile in its rate's hue — the hue its chip already wears, so a
// row and its chip never disagree — its description runs the tile's width under the boxes, and the take-home sits on
// the sheet at the cards' own edge: under 1024px `.pc-side` draws no box, so its padding never reached the results.
test('satin pages: Pay — each rate a tile in its chip\'s colour, its words the tile\'s width, the results at the cards\' edge', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    const read = () => page.evaluate(async () => {
        await document.fonts.ready;
        const box = (/** @type {Element | null} */ e) => { const b = /** @type {Element} */ (e).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, right: b.right, bottom: b.bottom }; };
        const rows = [...document.querySelectorAll('#hoursCard .hours-row')].filter(r => r.getClientRects().length).map(r => {
            const badge = r.querySelector('.rate-badge');
            const cs = getComputedStyle(r);
            return {
                name: r.querySelector('.h-title')?.textContent?.trim(),
                k: cs.getPropertyValue('--k').trim(), badgeK: badge ? getComputedStyle(badge).getPropertyValue('--k').trim() : null,
                neutral: getComputedStyle(document.body).getPropertyValue('--border-mid').trim(),
                row: box(r), padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight),
                title: box(r.querySelector('.h-title')), sub: box(r.querySelector('.h-sub')), ctl: box(r.lastElementChild),
            };
        });
        const result = document.querySelector('.result-card');
        const rs = getComputedStyle(/** @type {Element} */ (result));
        return { rows, result: box(result), resultShadow: rs.boxShadow, resultBg: rs.backgroundColor };
    });
    for (const width of [375, 320]) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/paycalc.html');
        await expect(page.locator('body')).toHaveClass(/satinpay/);
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        const m = await read();
        expect(m.rows.length, `${width}px: premise — rate rows on screen`).toBeGreaterThan(4);
        for (const r of m.rows) {
            const at = `${width}px, ${r.name}`;
            expect(await fill(page.locator('#hoursCard .hours-row', { hasText: String(r.name) }).first()), `${at}: a tinted tile, not white`).not.toBe(WHITE);
            if (r.badgeK) expect(r.k, `${at}: the tile is its chip's hue`).toBe(r.badgeK);
            else expect(r.k, `${at}: a row with no rate keeps the neutral edge`).toBe(r.neutral);
            expect(r.sub.w, `${at}: the description runs the tile's width`).toBeGreaterThanOrEqual(r.row.w - r.padL - r.padR - 1);
            expect(r.sub.y, `${at}: the description is under the boxes`).toBeGreaterThanOrEqual(r.ctl.bottom - 1);
            if (width === 375) expect(r.ctl.x, `${at}: the boxes beside the name`).toBeGreaterThan(r.title.x + 40);
        }
        // At 320px the narrow rows put their boxes under the name, as today's do (paycalc-hours.css).
        if (width === 320) for (const r of m.rows) expect(r.ctl.y, `320px, ${r.name}: the boxes under the name`).toBeGreaterThanOrEqual(r.title.bottom - 1);
        const first = m.rows[0].row;
        expect(Math.abs(m.result.x - first.x), `${width}px: the results start at the cards' edge (${m.result.x} against ${first.x})`).toBeLessThanOrEqual(1);
        expect(Math.abs(m.result.right - first.right), `${width}px: and end at it`).toBeLessThanOrEqual(1);
        expect(m.resultShadow, `${width}px: no box drawn round the results`).toBe('none');
        expect(await fill(page.locator('.result-card')), `${width}px: no paper under the results`).toBe('none');
    }
});

// THE COMPACT SEGMENT (owner, 10 Dec 2026: "Do the year buttons need to be this padded? There are a few examples of
// this around the app"). A choice of one-line words is Team's grade switch: a 32px segment with a 44px reach, so the
// track reads as a line and the finger's target is unchanged. Pay's tax years were 50px of track, Trains' days 52 and
// New CEA Link's proposals 58. The icon-over-word choices (Trains' views, the Selector's bar) keep their height.
test('satin pages: a one-line choice is the compact segment — 32px to see, 44px to touch', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.addInitScript(() => { for (const k of ['myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1'); });
    await switchOn(page);
    for (const [url, sel] of [['/paycalc.html', '#tyTabs button'], ['/trains.html', '.tr-tabs--seg .tr-tab'], ['/newlink.html', '#nlWeeksTabs .nl-tab']]) {
        await page.goto(url);
        const first = page.locator(sel).first();
        await expect(first).toBeVisible();
        await first.scrollIntoViewIfNeeded();
        await page.waitForTimeout(400);   // Satin's class lands after load
        const m = await page.locator(sel).evaluateAll(bs => bs.map(b => {
            const r = b.getBoundingClientRect(), x = r.left + r.width / 2;
            const hit = (/** @type {number} */ y) => b.contains(document.elementFromPoint(x, y));
            const words = document.createRange(); words.selectNodeContents(b);   // its lines: the distinct tops of its text
            const lines = new Set([...words.getClientRects()].filter(q => q.width).map(q => Math.round(q.top))).size;
            return { name: b.textContent?.trim(), h: r.height, oneLine: lines === 1, reach: hit(r.top - 6) && hit(r.bottom + 5.5) };
        }));
        for (const b of m) {
            if (b.oneLine) expect(b.h, `${url} "${b.name}": a one-line segment is 32px`).toBeLessThanOrEqual(33);
            expect(b.reach, `${url} "${b.name}": its reach is 44px, past its own height`).toBe(true);
        }
        expect(m.some(b => b.oneLine), `${url}: premise — a one-line segment measured`).toBe(true);
    }
});

// THE PAGE'S HEAD (owner, 9 Dec 2026: "There is no actual title saying pay calculator"). Satin's masthead carries only a
// card page's tile, so each card page's sheet opens on its name: the tile, the name, one quiet line. Admin too, since
// the owner's "Do your suggestions" (9 Dec 2026). Its sizes are held with every other card page's, below.
test('satin pages: every card page opens on its name — Pay, Settings, Trains and New CEA Link', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-11-07T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    for (const [url, name] of [['/paycalc.html', 'Pay Calculator'], ['/settings.html', 'Settings'], ['/trains.html', 'Trains'], ['/newlink.html', 'New CEA Link'], ['/admin.html', 'Admin']]) {
        await page.goto(url);
        const head = page.locator('main > .sp-page-head');
        await expect(head, `${url} opens on its head`).toHaveCount(1);
        await expect(head.locator('.sp-door-title')).toHaveText(name);
        await expect(head.locator('.sp-ptile')).toHaveAttribute('aria-hidden', 'true');
        await expect(head.locator('.sp-door-line')).not.toBeEmpty();
        await expect(head).toBeInViewport();
        // Every folded section's chips lead its hint — none left in the header's corner, where the grid lays a stray chip
        // over the hint's first words (Pay's Year to Date has two, and on this first visit the second was left behind).
        // Not Trains: its countdown stays put by design (satin-dress-trains.js → start), placed beside the hint by its stylesheet.
        if (url !== '/trains.html') await expect(page.locator('.card-header-toggle .card-header-actions > .card-year-chip:not(:empty)'), `${url}: no chip left behind`).toHaveCount(0);
    }
});

// PAY WEARS THE OTHER PAGES' RECIPES (owner, 9 Dec 2026: "satin pay needs a deep comparison to the rest of the satin
// pages to ensure it looks well designed and has cohesion"). Each shared role is read off the page that already wears
// it and compared with Pay's: the quiet act (Trains' Show more), the field (Trains' lookup — the app's field, as
// Admin's times), a group's label (Settings'). A role Pay restyles on its own fails here, by name.
test('satin pages: Pay\'s quiet act, field and group label are the ones Trains and Settings wear', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    const look = (/** @type {import('@playwright/test').Locator} */ l, /** @type {string[]} */ props) => l.evaluate((e, ps) => {
        const cs = getComputedStyle(e);
        const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        const paint = (/** @type {string} */ c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].join(','); };
        return Object.fromEntries(ps.map(p => [p, /color/i.test(p) ? paint(cs.getPropertyValue(p)) : cs.getPropertyValue(p)]));
    }, props);
    const ACT = ['background-color', 'color', 'font-size', 'font-weight', 'border-top-left-radius', 'box-shadow'];
    const FIELD = ['background-color', 'border-top-width', 'border-top-color', 'color', 'font-size', 'font-weight', 'border-top-left-radius'];
    const LABEL = ['font-size', 'font-weight', 'letter-spacing', 'color'];

    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    // Satin's class lands after load and colours transition into it. A fixed wait was not enough on CI's WebKit, which
    // read Pay mid-change (Show more still in today's grey; once an hours box still holding focus, in today's gold): wait
    // for every finite animation and transition to end, and read each role at rest — nothing focused or under the pointer.
    const settle = async () => {
        await page.waitForTimeout(300);
        await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity));
        await page.evaluate(() => /** @type {HTMLElement|null} */ (document.activeElement)?.blur?.());
        await page.mouse.move(0, 0);
        await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity));
    };
    await settle();
    const pay = { act: await look(page.locator('#hoursShowMore'), ACT), field: await look(page.locator('#satH'), FIELD),
        label: await look(page.locator('.sec-hd').first(), LABEL) };

    await page.goto('/trains.html');
    await expect(page.locator('#trHeadsMore')).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await settle();
    expect(pay.act, 'Pay\'s quiet act is the one Trains\' Show more wears').toEqual(await look(page.locator('#trHeadsMore'), ACT));
    expect(pay.field, 'Pay\'s hours are the app\'s field, as Trains\' lookup').toEqual(await look(page.locator('#trLookupInput'), FIELD));

    await page.goto('/settings.html');
    await expect(page.locator('h2.group-label').first()).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    await settle();
    expect(pay.label, 'a group of Pay\'s rows is labelled as Settings\' groups are').toEqual(await look(page.locator('h2.group-label').first(), LABEL));
});

// ONE FIELD LABEL (the coverage review, 10 Dec 2026). A field's name was 13px on Pay, 12px over Trains' lookup and
// Settings' work email, 12/400 over Operations' paste box, in three greys. Read with the page's own words as it ships.
test('satin pages: a field\'s name is one label on every card page — Pay, Trains, Settings and Operations', async ({ page }, info) => {
    onPhone(info);
    await page.addInitScript(() => { for (const k of ['myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1'); });
    await seedSession(page, ADMIN);
    await switchOn(page);
    const LABEL = ['font-size', 'font-weight', 'color'];
    /** @type {Record<string, Record<string, string>>} */ const seen = {};
    for (const [url, body, sel] of /** @type {const} */ ([['/paycalc.html', /satinpay/, 'label[for="taxCode"]'],
        ['/trains.html', /satintrains/, 'label[for="trLookupInput"]'], ['/settings.html', /satinsettings/, 'label[for="workEmailInput"]'],
        ['/operations.html', /satinops/, 'label[for="alSheetPaste"]']])) {
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(body);
        await page.waitForTimeout(600);   // Satin's class lands after load; colours transition into it
        seen[`${url} ${sel}`] = await page.locator(sel).evaluate((e, ps) => {
            const cs = getComputedStyle(e); return Object.fromEntries(ps.map(p => [p, cs.getPropertyValue(p)]));
        }, LABEL);
    }
    const [first, ...rest] = Object.entries(seen);
    expect(first[1], 'the scale\'s label: 13px / 600').toMatchObject({ 'font-size': '13px', 'font-weight': '600' });
    for (const [where, look] of rest) expect(look, `${where} is ${first[0]}'s label`).toEqual(first[1]);
});

// SATIN AGAINST TODAY'S (owner, 9 Dec 2026: "Compare every satin page to the legacy page. The new must be an obvious
// improvement"). The review measured every page both ways; these hold the three places Satin had been worse.
test('satin pages: a section\'s chip survives the page rewriting its hint — Settings\' work email says Saved', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { const e = /** @type {any} */ (globalThis).__E2E || (/** @type {any} */ (globalThis).__E2E = {});
        e.getDocData = { workEmail: 'name@example.co.uk', passwordSetAt: { toMillis: () => Date.parse('2026-08-01') } }; });
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    // Settings writes the saved address into the hint with textContent; the chip beside it must outlive that.
    await expect(page.locator('#contactHint')).toHaveText('name@example.co.uk');
    await expect(page.locator('#contactStatusChip'), 'the work email\'s "Saved" chip, as today\'s shows').toHaveText(/Saved/);
    await expect(page.locator('#contactStatusChip')).toBeVisible();
});

test('satin pages: no contrast failure on the Calendar\'s month or the Links Selector, where today\'s has them', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date('2026-12-09T10:00:00Z'));
    await seedCalendarMember(page, CONFIG.ADMIN_NAMES[0]);
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/');
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await expect(page.locator('.calendar-day.other-month .day-number').first()).toBeVisible();
    // The install strip with its iPhone steps, shown here in every engine: on an iPhone its bold words ("Share",
    // "Add to Home Screen") kept today's near-white on Satin's paper and could not be read (CI's WebKit run).
    await page.evaluate(() => { const s = /** @type {HTMLElement} */ (document.getElementById('installPrompt')); s.style.display = '';
        /** @type {HTMLElement} */ (document.getElementById('installPromptSteps')).hidden = false; });
    await expect(page.locator('#installPromptSteps strong').first()).toBeVisible();
    const scan = async () => (await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()).violations.flatMap(v => v.nodes.map(n => n.target.join(' ')));
    expect(await scan(), 'the Calendar: the neighbouring months\' dates and the install strip included').toEqual([]);
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    await expect(page.locator('.month-year').first()).toBeVisible();
    expect(await scan(), 'the Links Selector').toEqual([]);
});

test('satin pages: Trains\' "Where it stops" is a 44px target, as today\'s is', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/trains.html');
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await page.locator('#trLookupInput').fill('Aylesbury 17:15');
    const summary = page.locator('.tr-jr-stops > summary').first();
    await expect(summary).toBeVisible();
    // What a thumb REACHES, not how tall it stands (9 Dec 2026: standing 44px tall, its words sat in the middle of a box
    // nobody sees, and the answer's paper gained 19px under them). Points 21px above and below its middle still land on it.
    const reach = await summary.evaluate(el => {
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        return [-21, 21].map(d => document.elementFromPoint(x, y + d)?.closest('summary') === el);
    });
    expect(reach, 'the disclosure a thumb opens reaches 44px').toEqual([true, true]);
});

// ONE HEAD, ONE SECTION TITLE, ONE HELPER, ON EVERY CARD PAGE (owner, 9 Dec 2026: "We need Satin to be coherent and
// consistent across pages" — then "Do your suggestions", of today's, E and F mocked side by side). The five card pages
// are measured together, so no page can drift from the others: the head (40px tile, 18px name, a line that fills its
// width rather than breaking early), every section's title (14px bold), every heading INSIDE a section under it, and
// the ? and open/close as 28px rings that still reach 44. Before this, every page wore 20px / 16px and filled 36px
// circles, Trains' line filled 58% of its width, and five headings inside sections out-sized the sections.
test('satin pages: every card page opens the same way — its name in one place, 18px; 14px sections, nothing inside bigger, ? and ▾ as helper keys', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    // What sits inside a section, page by page: never above the section's 14px.
    /** @type {Map<string, number>} where each page's name stands under the masthead */
    const offsets = new Map();
    const INSIDE = { '/admin.html': '.bulk-bar-label', '/settings.html': '.settings-summary .status-strip-line',
        '/paycalc.html': '.roster-card-title, .h-title, .pm-range, .yearso-head', '/trains.html': '', '/newlink.html': '.nl-side-h, .nl-sub, .nl-weeks caption',
        '/operations.html': '.group-label, .roster-person-name' };
    for (const url of Object.keys(INSIDE)) {
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(/satinadmin/);
        const head = page.locator('main > .sp-page-head');
        await expect(head, `${url} opens on its name`).toBeVisible();
        const m = await head.evaluate(h => {
            const line = /** @type {HTMLElement} */ (h.querySelector('.sp-door-line'));
            const text = /** @type {Text} */ (line.firstChild);
            // Each word's box, by its own range: which line it is on, and how wide it is.
            const words = [...(text.textContent ?? '').matchAll(/\S+/g)].map(w => {
                const r = document.createRange(); r.setStart(text, w.index ?? 0); r.setEnd(text, (w.index ?? 0) + w[0].length);
                const b = r.getBoundingClientRect(); return { top: Math.round(b.top), left: b.left, right: b.right, width: b.width };
            });
            const first = words.filter(w => w.top === words[0].top);
            const rest = words.slice(first.length);
            const box = line.getBoundingClientRect();
            return { name: getComputedStyle(/** @type {Element} */ (h.querySelector('.sp-door-title'))).fontSize,
                tile: Math.round(/** @type {Element} */ (h.querySelector('.sp-ptile')).getBoundingClientRect().width),
                // How much of the line the first line fills. `balance` broke it early, a whole line still to come (Trains'
                // filled 58%); `pretty` fills it, moving a word down only to keep a last one from standing alone — and
                // Safari's `pretty` may move one more word than Chrome's, so a line is held to 80%, not to the last word.
                fill: rest.length ? (first[first.length - 1].right - box.left) / box.width : 1, wordsAfter: rest.length,
                lastLine: rest.length ? words.filter(w => w.top === words[words.length - 1].top).length : 2 };
        });
        expect(m.name, `${url}: the page's name`).toBe('18px');
        offsets.set(url, await head.evaluate(h => Math.round(/** @type {Element} */ (h.querySelector('.sp-door-title')).getBoundingClientRect().top
            - /** @type {Element} */ (document.querySelector('.app-header')).getBoundingClientRect().bottom)));
        // A page's pills sit one way: all beside their titles, or all on their hints' lines (chipsBesideTitles). Polled:
        // a page writes its statuses after load, and the placement follows on the next frame (CI's iPhone run read
        // Settings between the two).
        const placement = () => page.locator('.card-header-toggle').evaluateAll(hs => [...new Set(hs.filter(h => [...h.querySelectorAll('.card-year-chip')]
            .some(c => c.checkVisibility() && (c.textContent ?? '').trim())).map(h => h.classList.contains('sp-chip-up')))]);
        await expect.poll(async () => (await placement()).length, { message: `${url}: its pills all sit the same way` }).toBeLessThanOrEqual(1);
        const placed = await placement();
        // …and beside their titles where every title has room, as today's: Settings' short titles always do. On the hint's
        // line instead, "Not saved" pushed Work Email's one-line hint onto two.
        if (url === '/settings.html') expect(placed, 'Settings\' pills beside their titles').toEqual([true]);
        expect(m.tile, `${url}: the page's tile`).toBe(40);
        if (m.wordsAfter > 2) expect(m.fill, `${url}: the page's line runs to the right before it wraps, not breaking early`).toBeGreaterThan(0.8);
        expect(m.lastLine, `${url}: no word alone on the line's last line`).toBeGreaterThanOrEqual(2);
        const sections = await page.locator('.card-header h2').filter({ visible: true }).evaluateAll(hs => hs.map(h => getComputedStyle(h).fontSize + '/' + getComputedStyle(h).fontWeight));
        expect(sections.length, `${url}: has sections`).toBeGreaterThan(0);
        expect([...new Set(sections)], `${url}: every section's title`).toEqual(['14px/700']);
        if (INSIDE[url]) {
            const inside = await page.locator(INSIDE[url]).filter({ visible: true }).evaluateAll(es => es.map(e => parseFloat(getComputedStyle(e).fontSize)));
            expect(inside.length, `${url}: the headings inside its sections are on the page`).toBeGreaterThan(0);
            expect(Math.max(...inside), `${url}: no heading inside a section is bigger than the section's title`).toBeLessThanOrEqual(14);
        }
        const helpers = () => page.locator('.card-header .btn-card-tips, .card-header .collapse-chevron').filter({ visible: true }).evaluateAll(bs => [...new Set(bs.map(b => {
            const cs = getComputedStyle(b); const reach = getComputedStyle(b, b.classList.contains('collapse-chevron') ? '::after' : '::before');
            const box = b.getBoundingClientRect();
            // The helper key (owner, 9 Dec 2026: "We seem to have jumped back to legacy design with the ? and expand
            // buttons"): filled with a breath of navy, no outline ring — today's ? was the outline — and the open/close a
            // drawn chevron, its ▾ glyph hidden (font-size 0), never today's bare caret.
            const ringed = /inset/.test(cs.boxShadow) || parseFloat(cs.borderTopWidth) > 0;
            const glyph = b.classList.contains('collapse-chevron') ? (cs.fontSize === '0px' && getComputedStyle(b, '::before').borderRightStyle === 'solid' ? ' drawn' : ' glyph') : '';
            return `${Math.round(box.width)}x${Math.round(box.height)} ${cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'empty' : 'filled'}${ringed ? ' ringed' : ''}${glyph} reach ${box.width - 2 * parseFloat(reach.top)}`;
        }))].sort());
        // Polled: Satin's class lands after load, and today's fill fades out of the circles over a transition.
        await expect.poll(helpers, { message: `${url}: every ? and open/close` }).toEqual(['28x28 filled drawn reach 44', '28x28 filled reach 44']);
    }
    // The Links Selector opens on its name too (owner, 9 Dec 2026: "Selector doesn't even have a heading"), in the same
    // place; its ? is the same helper, in its note's corner.
    await page.goto('/links-selector.html?proposal=LC-26-T10&line=7');
    const selHead = page.locator('.sp-sheet > .sp-page-head');
    await expect(selHead).toBeVisible();
    await expect(selHead.locator('.sp-door-title')).toHaveText('Links Selector');
    offsets.set('selector', await selHead.evaluate(h => Math.round(/** @type {Element} */ (h.querySelector('.sp-door-title')).getBoundingClientRect().top
        - /** @type {Element} */ (document.querySelector('.app-header')).getBoundingClientRect().bottom)));
    // Every page's name at one height under the masthead (they stood 14–26px, each sheet with its own padding above).
    expect([...new Set(offsets.values())], `every page's name, px under the masthead: ${JSON.stringify(Object.fromEntries(offsets))}`).toHaveLength(1);
    const q = page.locator('#selectorNoteBox .btn-card-tips');
    await expect(q).toBeVisible();
    await expect.poll(() => q.evaluate(b => `${Math.round(b.getBoundingClientRect().width)} ${getComputedStyle(b).backgroundColor === 'rgba(0, 0, 0, 0)' ? 'empty' : 'filled'} ${getComputedStyle(b).boxShadow}`), { message: 'the Links Selector\'s ?' }).toBe('28 filled none');
});

// A SECTION AS TALL AS TODAY'S (owner, 9 Dec 2026: "excluding the page header the height of the cards should be similar to
// the legacy design"). Each card page is laid out both ways and every section measured against today's own: Satin's
// stood 86-105px folded against today's 70-91, and Settings' open sections 26-47px taller. The page's head is the one
// thing today's has no counterpart for; a section may be a little taller (a 14px line where today's is 13) and no more.
// TALLER BY DECISION (owner, 11 Dec 2026, approving the Settings prototypes): Notifications names each kind as a chip
// (📋 Huddle, 📰 Circular…) where today runs one sentence, and on a phone the chips wrap to rows: 80px, 55 past the rule
// below. It may grow by that and no more; every other section on every page keeps today's height — the password's tile
// included, once its help lines hugged their fields (the second pass).
// THE ALLOWANCE IS SET WITHOUT THE TIMETABLE ITEM (12 Dec 2026). "Timetable changes" is listed only until its one reminder
// goes at 18:00 the evening before a change (`timetableListed`). Without it today's one-sentence list loses a line (298px
// to 277 on a phone) while Satin's chip rows keep their height (378), so the same Satin card stands 77px past the rule
// rather than 55 — 82 on CI's fonts. It went red at 18:00 on 12 Dec with nothing changed; most of the year looks like this.
// THE STATION CHIPS' LINE DOTS (13 Dec 2026). Satin's busiest-station chips carry a dot per line (owner, 10 Dec 2026: Trains
// redesigned in Satin with its route colours). Set at 12px they pair up as today's do in Chromium, but WebKit's narrower
// face fits today's 11px chips three rows to Satin's four: one 50px row more. This test first saw the Stations card the day
// the page began opening on it (13 Dec 2026); before, it opened on What changed.
const TALLER_BY_DECISION = { notificationsCard: 90, trStationsCard: 55 };
test('satin pages: every card page\'s sections are as tall as today\'s, give or take a few pixels', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    const read = () => page.evaluate(async () => {
        await document.fonts.ready;
        return Object.fromEntries([...document.querySelectorAll('main .card[id], main .content-card[id]')]
            .filter(c => c.checkVisibility() && !c.parentElement?.closest('.card, .content-card'))
            .map(c => [c.id, Math.round(c.getBoundingClientRect().height)]));
    });
    // Settled: the fonts in, and two readings 400ms apart the same. On CI's busy runner a page still drawing its
    // statuses read 43px taller than the same page at rest (9 Dec 2026).
    const measure = async () => {
        let last = await read();
        for (let i = 0; i < 12; i++) {
            await page.waitForTimeout(400);
            const now = await read();
            if (JSON.stringify(now) === JSON.stringify(last)) return now;
            last = now;
        }
        return last;
    };
    for (const url of ['/admin.html', '/settings.html', '/trains.html', '/paycalc.html', '/newlink.html', '/operations.html']) {
        await page.goto(url);
        await expect(page.locator('body'), `premise: ${url} is today's design`).not.toHaveClass(/satin/);
        const today = await measure();
        await page.evaluate(() => localStorage.setItem('myb_satin_calendar', '1'));
        await page.reload();
        await expect(page.locator('body')).toHaveClass(/satinadmin/);
        const satin = await measure();
        await page.evaluate(() => localStorage.setItem('myb_satin_calendar', '0'));   // off is '0'; no key is Satin
        const both = Object.keys(today).filter(id => id in satin && id !== 'change-shift');
        expect(both.length, `${url}: sections measured both ways`).toBeGreaterThan(0);
        for (const id of both) expect(satin[id], `${url} #${id}: Satin ${satin[id]}px against today's ${today[id]}px`).toBeLessThanOrEqual(Math.round(today[id] * 1.05) + 10 + (TALLER_BY_DECISION[id] ?? 0));
    }
});

// ONE READING RHYTHM (owner, 10 Dec 2026: "Operations still seems more compact than anything else in satin"; asked which
// way, "meet in the middle"). Operations' words ran at 1.3, the other pages' at 1.45-1.6, a page head's line at 1.2 — so
// one page read tight and the rest loose. Wherever words run to a second line on a card page, they run at 1.4. A control
// (a button, a link, a label) draws its own, and one line shows no spacing at all, so neither is measured.
test('satin pages: one reading rhythm — every card page\'s words that run to a second line run at 1.4', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, ADMIN);
    await page.addInitScript(() => { localStorage.setItem('myb_satin_calendar', '1'); localStorage.setItem('myb_notif_prompt_done', '1'); });
    for (const url of ['/operations.html', '/settings.html', '/trains.html', '/admin.html', '/newlink.html', '/paycalc.html']) {
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(/satinadmin/);
        await page.waitForTimeout(800);
        const off = await page.evaluate(() => {
            const out = new Set(); const seen = new Set();
            const w = document.createTreeWalker(document.querySelector('main') || document.body, NodeFilter.SHOW_TEXT);
            while (w.nextNode()) {
                const t = /** @type {Text} */ (w.currentNode); if (t.textContent.trim().length < 20) continue;
                let el = t.parentElement; while (el && getComputedStyle(el).display.startsWith('inline')) el = el.parentElement;
                if (!el || seen.has(el)) continue; seen.add(el);
                if (el.closest('button, a, label, select, input, [role="button"], [hidden], nav, header, .lb-overlay')) continue;
                if (el.querySelector('button, a, label, input, select')) continue;   // a row that holds a control: its words are the control's
                const b = el.getBoundingClientRect(); if (!b.width || !el.checkVisibility()) continue;
                const cs = getComputedStyle(el); const fs = parseFloat(cs.fontSize); const lh = cs.lineHeight === 'normal' ? fs * 1.2 : parseFloat(cs.lineHeight);
                // Lines the words actually take — not the box's height, which an input's frame or a row's padding adds to.
                const r = document.createRange(); r.selectNodeContents(t);
                if (new Set([...r.getClientRects()].filter(q => q.height).map(q => Math.round(q.top))).size < 2) continue;
                const ratio = lh / fs; if (ratio < 1.38 || ratio > 1.42) out.add(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String(el.className).trim().split(/\s+/)[0]} at ${ratio.toFixed(2)} "${t.textContent.trim().slice(0, 30)}"`);
            }
            return [...out];
        });
        expect(off, `${url}: words that run to a second line at another spacing`).toEqual([]);
    }
});

// ONE LOOK, MEASURED (owner, 9 Dec 2026: "We need an aesthetic polish and aesthetic consistency check across all the
// satin pages" — then of Settings' "3 things to finish" sitting hard on the line above it: "Why isn't this type of thing
// getting picked up"). Every check before this one compared a size or a colour; none measured how one thing sits
// against the next. So, on every Satin page: no tinted box touches a hairline above it; every pill is the one pill
// (18px tall, 12px / 700 — they were 15, 18, 21 and 24px, 11 and 12px, 600 and 700, two neutral greys); every ? the
// same glyph. The census that found them is the method in SATIN_DESIGN_LANGUAGE.md §10.
test('satin pages: one look — no box sits on a line, every pill is the one pill, every ? the same', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, CONFIG.ADMIN_NAMES[0]);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); localStorage.setItem('myb_links_selector_welcome_seen', '1'); });
    await switchOn(page);
    /** @type {Set<string>} */ const glyphs = new Set();
    for (const url of ['/admin.html', '/settings.html', '/trains.html', '/paycalc.html', '/newlink.html', '/operations.html', '/links-selector.html?proposal=LC-26-T10&line=7']) {
        await page.goto(url);
        await expect(page.locator('.sp-page-head').first()).toBeVisible();
        await page.waitForTimeout(800);   // Satin's class lands after load; colours and sizes settle
        const found = await page.evaluate(() => {
            const vis = (/** @type {Element} */ e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
            const lines = [];
            for (const e of document.querySelectorAll('main *, .sp-sheet *')) {
                if (!vis(e)) continue;
                const cs = getComputedStyle(e), b = e.getBoundingClientRect();
                if (parseFloat(cs.borderTopLeftRadius) < 2 && parseFloat(cs.borderBottomWidth) > 0) lines.push({ y: b.bottom, l: b.left, r: b.right, e });
            }
            const touching = [], pills = [];
            for (const e of document.querySelectorAll('main *, .sp-sheet *')) {
                if (!vis(e) || /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(e.tagName)) continue;
                const cs = getComputedStyle(e), b = e.getBoundingClientRect(), r = parseFloat(cs.borderTopLeftRadius);
                const tinted = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'rgb(255, 255, 255)';
                if (tinted && r >= 10 && b.height >= 40 && b.width >= 120
                    && lines.some(L => L.e !== e && !e.contains(L.e) && !L.e.contains(e) && Math.abs(L.y - b.top) <= 1.5 && L.l < b.right && L.r > b.left))
                    touching.push(`${e.className || e.tagName}: "${(e.textContent ?? '').trim().slice(0, 30)}"`);
                // A pill: a rounded-ended tinted label, wider than it is tall (a date's disc is not one).
                // A bare number is a date's disc, which two digits stretch wider than it is tall (Admin's today, "10").
                // Settings' notification kinds are NAME TAGS, not data: 28px, an emoji and a name (owner, 11 Dec 2026).
                if (tinted && b.height > 0 && b.height <= 30 && b.width > b.height + 4 && r >= b.height / 2 - 1 && (e.textContent ?? '').trim()
                    && !/^\d+$/.test((e.textContent ?? '').trim()) && !e.matches('.notif-kind'))
                    pills.push(`${Math.round(b.height)}px ${cs.fontSize}/${cs.fontWeight}`);
            }
            const q = [...document.querySelectorAll('.btn-card-tips')].filter(vis).map(e => getComputedStyle(e).fontSize);
            // Admin's rostered chips are paper, Rest's too: an empty one took a tinted row's colour, alone of the column.
            const base = [...new Set([...document.querySelectorAll('.day-row .col-base .shift-badge')].filter(vis).map(e => getComputedStyle(e).backgroundColor))];
            return { touching, pills: [...new Set(pills)], q, base };
        });
        expect(found.touching, `${url}: a box sitting on the line above it`).toEqual([]);
        if (found.pills.length) expect(found.pills, `${url}: every pill the one pill`).toEqual(['18px 12px/700']);
        for (const g of found.q) glyphs.add(g);
        if (found.base.length) expect(found.base, `${url}: every rostered chip in the week is paper`).toEqual(['rgb(255, 255, 255)']);
    }
    expect([...glyphs], 'every page\'s ? the same glyph').toEqual(['14px']);
    // A guide opens as a card page does: its name 18px, at the same height under its masthead as Settings' (they were
    // 20px under a 48px tile — the one page head left at the old size).
    const nameAt = () => page.evaluate(() => {
        const t = /** @type {Element} */ (document.querySelector('.sp-gdoor h1, .sp-page-head .sp-door-title'));
        const m = /** @type {Element} */ (document.querySelector('.page-header, .app-header'));
        return `${getComputedStyle(t).fontSize} ${Math.round(t.getBoundingClientRect().top - m.getBoundingClientRect().bottom)}px`;
    });
    await page.goto('/settings.html');
    await expect(page.locator('.sp-page-head')).toBeVisible();
    const settings = await nameAt();
    await page.goto('/railcard-guide.html?from=admin.html');
    await expect(page.locator('.sp-gdoor h1')).toBeVisible();
    expect(await nameAt(), 'a guide\'s name, as Settings\'').toBe(settings);
});

// THE PAYSLIP'S DATES ON ONE LINE (owner's screenshot, 9 Dec 2026: "The date was all on one line in legacy"). On a
// 352px phone "● Paid 18 December 2026" took two lines between the arrows, and "Hours worked 15 November – 12 December
// 2026" left "2026" alone on a line. Their months are short, as every Satin heading between arrows has them.
test('satin pages: Pay\'s payslip title and its hours worked each keep to one line on a phone', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 352, height: 760 });
    await page.clock.setFixedTime(new Date('2026-12-09T12:52:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    const face = page.locator('#periodSelectTrigger .fieldpick-face');
    await expect(face, 'no ● in the title since 10 Dec 2026: "now" is said on the line beneath it').toHaveText('Paid 18 Dec 2026');
    await expect(page.locator('#pmRange')).toHaveText('Hours worked 15 Nov – 12 Dec 2026');
    // The lines its WORDS take: the text nodes' own boxes, by their tops — not the element's height (the title stretches
    // to its 44px button) and not the ●'s span (raised, it sits on a top of its own).
    const lines = (/** @type {import('@playwright/test').Locator} */ l) => l.evaluate(e => {
        const tops = new Set();
        for (const t of e.childNodes) {
            if (t.nodeType !== 3 || !(t.textContent ?? '').trim()) continue;
            const r = document.createRange(); r.selectNodeContents(t);
            for (const x of r.getClientRects()) if (x.width > 1) tops.add(Math.round(x.top));
        }
        return tops.size;
    });
    expect(await lines(face), 'the payslip\'s title: one line between the arrows').toBe(1);
    expect(await lines(page.locator('#pmRange')), 'the hours worked: one line').toBe(1);
    // The list still says each payslip in full.
    expect(await page.locator('#periodSelect').evaluate(s => /** @type {HTMLSelectElement} */ (s).selectedOptions[0].textContent)).toMatch(/December/);
});

// THE PAYSLIP'S ROW IS THE MONTH'S (owner's screenshot, 9 Dec 2026: "The date, arrows and chiltern pays every 4 weeks
// look a mess here"): the words, the chevron and the arrows share one centre, the 44px reach is invisible, and the line
// about how often Chiltern pays sits under it. EARLIER AND LATER (owner, 10 Dec 2026): the circles said nothing ("worse
// ux when actually using it"); navy pills in words across the sheet read as today's ("look very dated design"). So the
// circles stay beside the payslip and each carries its word beneath it, part of the button.
test('satin pages: Pay\'s payslip, its chevron and its arrows share one centre, with no words under the arrows', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-12-09T12:52:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('#periodSelectTrigger .fieldpick-face')).toHaveText(/Paid/);
    const row = await page.evaluate(() => {
        const mid = (/** @type {Element} */ e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
        const words = document.querySelector('#periodSelectTrigger .fieldpick-face');
        const text = [...(/** @type {Element} */ (words)).childNodes].find(t => t.nodeType === 3 && (t.textContent ?? '').trim());
        const range = document.createRange(); range.selectNodeContents(/** @type {Node} */ (text));
        const line = range.getBoundingClientRect();
        const trigger = /** @type {Element} */ (document.getElementById('periodSelectTrigger'));
        const t = trigger.getBoundingClientRect();
        const reach = (/** @type {Element} */ e, /** @type {string} */ pseudo) => e.getBoundingClientRect().height - 2 * parseFloat(getComputedStyle(e, pseudo).top);
        const prev = /** @type {Element} */ (document.getElementById('prevBtn')), next = /** @type {Element} */ (document.getElementById('nextBtn'));
        const said = (/** @type {Element} */ e) => { const b = getComputedStyle(e, '::before'); return { word: b.content, size: parseFloat(b.fontSize) }; };
        return {
            words: line.top + line.height / 2, box: mid(trigger), prev: mid(prev), next: mid(next),
            reach: reach(trigger, '::before'), arrowReach: reach(prev, '::after'),
            prevSaid: said(prev), nextSaid: said(next),
        };
    });
    expect(Math.abs(row.words - row.box), 'the words sit in their box\'s middle, where its chevron is').toBeLessThanOrEqual(1.5);
    expect(Math.abs(row.box - row.prev), 'the title on the arrows\' centre').toBeLessThanOrEqual(1.5);
    expect(Math.abs(row.box - row.next)).toBeLessThanOrEqual(1.5);
    expect(row.reach, 'the title still reaches 44px').toBeGreaterThanOrEqual(44);
    expect(row.arrowReach, 'each arrow reaches 44px').toBeGreaterThanOrEqual(44);
    // No word under either arrow since the payslip's block was redesigned (owner, 10 Dec 2026: "that whole area needs
    // much more clarity" — "Do the redesign you mentioned"): Admin's week and the Calendar's month have none either.
    expect(row.prevSaid.word, 'no word drawn under the left arrow').not.toMatch(/[A-Za-z]/);
    expect(row.nextSaid.word, 'no word drawn under the right arrow').not.toMatch(/[A-Za-z]/);
    // Nothing in the payslip's block sits on anything else — the note a link from the Calendar shows included, which
    // once shared a row with Earlier and Later, and then with the hours worked.
    const overlaps = await page.evaluate(() => {
        const note = /** @type {HTMLElement} */ (document.getElementById('periodLinkNote'));
        note.hidden = false; note.textContent = 'Showing the payslip for the dates you came from.';
        const kids = [...(/** @type {Element} */ (document.querySelector('.period-controls'))).children]
            .filter(e => e.getClientRects().length > 0 && e.getBoundingClientRect().height > 0);
        const hits = [];
        for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
            const a = kids[i].getBoundingClientRect(), b = kids[j].getBoundingClientRect();
            const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left), iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (ix > 1 && iy > 1) hits.push(`${kids[i].className || kids[i].id} × ${kids[j].className || kids[j].id}`);
        }
        note.hidden = true;
        return hits;
    });
    expect(overlaps, 'no two rows of the payslip\'s block overlap').toEqual([]);
    // Paged away from today's: the way back sits under the line, above the hours worked, and the line keeps its own
    // height — it once stretched to the pin's 36px with its words at the top, 8px above the pin's centre.
    await page.locator('#prevBtn').click();
    await expect(page.locator('#todayPeriodBtn')).toBeVisible();
    const back = await page.evaluate(() => {
        const box = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
        const hint = box('.period-hint'), pin = box('#todayPeriodBtn'), prev = box('.period-meta');
        return { hintHeight: hint.height, lineHeight: parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.period-hint'))).lineHeight),
            pinTop: pin.top, pinBottom: pin.bottom, hintTop: hint.top, prevTop: prev.top };
    });
    expect(back.hintHeight, 'how often Chiltern pays keeps one line\'s height').toBeLessThanOrEqual(back.lineHeight * 1.5);
    expect(back.pinTop, 'the way back is under the payslip\'s line or beside it').toBeGreaterThanOrEqual(back.hintTop - 1);
    expect(back.pinBottom, '…and above the hours worked').toBeLessThanOrEqual(back.prevTop);
});

// NO PAPER WITH NOTHING ON IT (owner, 9 Dec 2026: "We need to be more careful with unnecessary white padding in the app").
// The two screenshots that day — Settings' "3 things to finish" box and the Calendar's gap under its month — had each
// passed every value check: every margin was on the guide's list, and the fault was what they added up to. So this reads
// the screen as a reader does (e2e/satin-space.js): every painted box's space round its content, and every band inside
// it with nothing drawn across it. The states are the ones where today's faults were found: a change being made on
// Admin, Pay before its first save, the menu, an answer on Trains.
test('satin pages: no paper with nothing on it — every box round its content, no empty band over 30px', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));
    await page.addInitScript(() => {
        for (const k of ['myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
            'myb_links_welcome_seen', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown']) localStorage.setItem(k, '1');
    });
    await seedCalendarMember(page, ADMIN);
    await suppressCalendarNotices(page);
    await switchOn(page);
    /** @type {string[]} */ const found = [];
    const survey = async (/** @type {string} */ where) => {
        await page.waitForTimeout(500);
        await page.evaluate(() => scrollTo(0, 0));
        for (const f of await deadSpace(page)) found.push(`${where}: ${f.kind} ${f.box} — ${f.detail}`);
    };
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await survey('Calendar');
    await page.locator('#navMenuBtn').click();
    await survey('the menu');
    for (const url of ['/settings.html', '/paycalc.html', '/newlink.html', '/trains.html']) {
        await page.goto(url);
        await expect(page.locator('.sp-page-head').first()).toBeVisible();
        await survey(url);
    }
    await page.locator('#trLookupInput').fill('Aylesbury 17:15');
    await expect(page.locator('.tr-jr-first')).toBeVisible();
    await survey('Trains, an answer');
    await page.goto('/operations.html');
    await expect(page.locator('.sp-page-head').first()).toBeVisible();
    await page.evaluate(() => { for (const c of document.querySelectorAll('.card')) { const b = c.querySelector('.card-collapsible-body'); if (b && !b.classList.contains('open')) /** @type {HTMLElement|null} */ (c.querySelector('.card-header-toggle'))?.click(); } });
    await survey('Operations, every section open');
    await page.goto('/admin.html');
    await expect(page.locator('.day-row').first()).toBeVisible();
    await survey('Admin');
    const day = page.locator('.day-row:not(.is-sunday)').nth(2);
    await page.locator(`#day-cb-${await day.getAttribute('data-date')}`).check({ force: true });
    await day.locator('.pill-annual_leave').click();
    await expect(page.locator('#gridPreview')).toBeVisible();
    await survey('Admin, a change being made');
    expect(found, 'paper with nothing on it (e2e/satin-space.js says what each kind means)').toEqual([]);
});

// OPERATIONS IN SATIN (owner, 9 Dec 2026: "Can you start satin design work in operations please. It must be highly
// designed. Cohesive. Consistent and polished."). A card page, Admin's recipe: the faults the screenshots found, each
// held — the groups' labels were white on the paper, the masthead kept today's Ops pill, the sign-in named the Calendar,
// the strip's things to do were today's raised pills, and the roster's review said "decide this" in cream, brown, green
// and grey. Off, the page is today's and no Satin module loads.
// A CHOSEN FILE IS A ROW (owner, 10 Dec 2026: "the file pickers in operations have never been styled by the app"). The phone's
// own file chooser is the OS's; the app draws the button and, once a file is chosen, a list row — a 32px tile, the name,
// a quiet line — where there was a bare grey line. The name is still the only text the page writes, and what is read aloud.
test('satin pages: Operations — a chosen file is a row with its tile, the name the only words written', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedSession(page, ADMIN); await stubPerfReads(page); await stubUsageReads(page);
    await switchOn(page);
    await page.goto('/operations.html');
    await expect(page.locator('body')).toHaveClass(/satinops/);
    await page.locator('#huddleUploadCard .card-header-toggle').click();
    await page.setInputFiles('#huddleFileInput', { name: 'Daily Huddle 8 Dec.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    const line = page.locator('#huddleFileName');
    await expect(line).toHaveText('Daily Huddle 8 Dec.pdf');
    const m = await line.evaluate(e => {
        const cs = getComputedStyle(e), tile = getComputedStyle(e, '::before');
        return { display: cs.display, size: cs.fontSize, weight: cs.fontWeight, tileW: tile.width, tileR: tile.borderTopLeftRadius, quiet: getComputedStyle(e, '::after').content };
    });
    expect(m, 'the chosen file: a row, its name 14/600, a 32px tile on the 10px corner, a quiet line drawn silently')
        .toMatchObject({ display: 'grid', size: '14px', weight: '600', tileW: '32px', tileR: '10px', quiet: '"Choose again to change it" / ""' });
});

test('satin pages: Operations wears it — its head, tile, labels and strip; its review in one decision colour; its controls still act', async ({ page }, info) => {
    onPhone(info);
    const errors = collectFatalErrors(page);
    await seedSession(page, ADMIN);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { docsByPath: { resetRequests: [
            { id: 'S. Silva', memberName: 'S. Silva', requestedAt: Date.now() - 3600e3, count: 2, provisioned: true }] } });
    });
    await page.goto('/operations.html');
    await expect(page.locator('#huddleUploadCard')).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('body'), 'off: today\'s page').not.toHaveClass(/satinops/);
    expect(await loaded(page, 'satin-dress-cards.js'), 'off: no Satin module is downloaded').toBe(false);

    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satinops/);
    const head = page.locator('main > .sp-page-head');
    await expect(head.locator('.sp-door-title')).toHaveText('Operations');
    await expect(head.locator('.sp-ptile')).toHaveAttribute('data-page', 'ops');
    // The masthead: no tile of its own — the head above carries the page's (owner, 10 Dec 2026: "We have the page icon
    // twice here").
    await expect(page.locator('#opsBadge')).toBeHidden();
    // The groups' labels read on the paper: Settings' quiet label, never today's white.
    const label = page.locator('.group-label').first();
    await expect(label).toHaveCSS('font-size', '13px');
    expect(await label.evaluate(l => getComputedStyle(l).color), 'a group\'s label is not white on the paper').not.toBe('rgb(255, 255, 255)');
    // The strip's things to do are rows to tap — navy words, a ›, no raised pill.
    const item = page.locator('#attentionStrip .attn-item').first();
    await expect(item).toBeVisible();
    await expect(item).toHaveCSS('box-shadow', 'none');
    expect(await item.evaluate(a => getComputedStyle(a, '::after').content)).toBe('"›"');
    expect((await item.boundingBox())?.height ?? 0, 'a row reaches 44').toBeGreaterThanOrEqual(44);
    // A control still does what it did: a folded section opens.
    await page.locator('#circularUploadToggleHeader').click();
    await expect(page.locator('#circularUploadBody')).toHaveClass(/open/);
    expect(errors).toEqual([]);
});

test('satin pages: Operations\' sign-in names the page, and its review says "decide this" in one colour, chosen in a track', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/operations.html');
    await expect(page.locator('#loginCard .sp-door-line')).toHaveText('Operations');
    await expect(page.locator('#loginCard .sp-ptile')).toHaveAttribute('data-page', 'ops');

    await seedSession(page, ADMIN);
    await openRosterReview(page);
    await expect(page.locator('body')).toHaveClass(/satinops/);
    const warn = await page.evaluate(() => getComputedStyle(document.body).getPropertyValue('--orange-text').trim());
    // A day needing a decision is the warning's tile — no brown left rule — and its tag the warning's ink.
    const conflict = page.locator('.roster-change-conflict').first();
    await expect(conflict).toHaveCSS('border-left-width', '0px');
    const tint = await conflict.evaluate(r => getComputedStyle(r).backgroundColor);
    const unreadable = await page.locator('.roster-change-unreadable').first().evaluate(r => getComputedStyle(r).backgroundColor);
    expect(tint, 'premise: the conflict has a tint at all').not.toBe('rgba(0, 0, 0, 0)');
    expect(unreadable, 'a conflict and an unreadable day: one decision colour').toBe(tint);
    expect(warn).not.toBe('');
    // The answer chosen is raised paper on a sunken track, never a green fill — and Skip, chosen, is raised the same.
    const chosen = conflict.locator('.roster-choice-btn.is-chosen').first();
    await expect(chosen).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const skip = page.locator('.roster-choice-btn--skip.is-chosen').first();
    if (await skip.count()) await expect(skip).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    // The tick that says a day will be written is the app's navy, not the success green before anything is saved.
    const navy = await page.evaluate(() => { const d = document.createElement('div'); d.style.color = 'var(--primary-blue)'; document.body.append(d); const c = getComputedStyle(d).color; d.remove(); return c; });
    await expect(page.locator('.roster-tick:not(.off)').first()).toHaveCSS('background-color', navy);
});

// OPERATIONS, THE OWNER'S SECOND LOOK (9 Dec 2026: "What happened to the use of colour on the operations page" / "The roster
// upload results screen has a lot of unnecessary padding"). Measured against today's: the review was 2.5% colour to today's
// 4.6% and 278px taller, every pair of answers stacked. So: the answers stand two to a row; a day wears the kind the roster
// writes (Admin's rows); a section's emoji is its status (Settings' tiles); a page's bar in Usage is that page's colour.
test('satin pages: Operations shows its meanings — review days wear their kind, answers side by side, sections their status, bars their page', async ({ page }, info) => {
    onPhone(info);
    // 375px, the design width: at the test phone's 393 two answers fit side by side even at Satin's larger type.
    await page.setViewportSize({ width: 375, height: 812 });
    await switchOn(page);
    await seedSession(page, ADMIN);
    await openRosterReview(page);
    await expect(page.locator('body')).toHaveClass(/satinops/);
    // Four answers are two rows of two, not four rows: every track of answers lays out two columns at 375px.
    const columns = await page.locator('.roster-pick').filter({ visible: true }).evaluateAll(ps => ps.map(p => getComputedStyle(p).gridTemplateColumns.split(' ').length));
    expect(columns.length, 'the review has answers to choose between').toBeGreaterThan(0);
    expect([...new Set(columns)], 'every track of answers stands two to a row').toEqual([2]);
    // A day the roster writes as an early wears the early's tile; one it writes as Rest is outlined and empty.
    const kind = (/** @type {string} */ badge) => page.locator('.roster-change-diff:not(.is-skipped)', { has: page.locator(`.roster-to-val ${badge}`) }).first()
        .evaluate(r => getComputedStyle(r).backgroundColor);
    const early = await kind('.badge-early');
    expect(early, 'an early day is not paper').not.toBe('rgb(255, 255, 255)');
    expect(early, 'an early day is not see-through').not.toBe('rgba(0, 0, 0, 0)');
    expect(await kind('.badge-rest'), 'a day becoming Rest is outlined and empty').toBe('rgba(0, 0, 0, 0)');
    expect(await kind('.badge-al'), 'leave and an early are not one colour').not.toBe(early);

    // The page: a section with nothing waiting is the good-news tile; Usage's bars are each page's menu colour.
    await stubUsageReads(page);
    await page.goto('/operations.html');
    await page.locator('#usageToggleHeader').click();
    const tile = (/** @type {string} */ id) => page.locator(`#${id} .card-header h2 > span[aria-hidden="true"]`).evaluate(t => getComputedStyle(t).backgroundColor);
    await expect.poll(() => tile('resetRequestsCard'), { message: 'no requests waiting: the green tile' }).not.toBe(await tile('huddleUploadCard'));
    const bar = (/** @type {string} */ id) => page.locator(`.usage-bar-row[data-page="${id}"] .usage-bar-fill`).first().evaluate(f => getComputedStyle(f).backgroundColor);
    await expect(page.locator('.usage-bar-row[data-page="calendar"]').first()).toBeVisible();
    expect(await bar('calendar'), 'the Calendar\'s bar and Pay\'s are their own colours').not.toBe(await bar('paycalc'));
});

// TODAY'S MARKS, GONE (owner, 9 Dec 2026: "Some elements seem still to be stuck with legacy design"). e2e/satin-residue.js
// reads the screen for what only today draws — a grey-bordered box, a stripe down one side, today's cream, gold-wash and flat
// greys, today's amber ink. Every card page, its sections open, and a guide, carry none.
test('satin pages: nothing on a Satin page is still drawn today\'s way', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, ADMIN);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    await stubUsageReads(page);
    for (const url of ['/admin.html', '/settings.html', '/paycalc.html', '/trains.html', '/newlink.html', '/operations.html', '/staff-guide.html',
        '/railcard-guide.html', '/fip-guide.html', '/paycalc-guide.html']) {
        await page.goto(url);
        await page.waitForTimeout(900);
        // Every section open: each folded section's open/close, which is the one control every card page shares (Pay's
        // sections are not all `.card`s).
        await page.evaluate(() => { for (const c of document.querySelectorAll('.collapse-chevron:not(.open)')) if (c.checkVisibility()) /** @type {HTMLElement} */ (c).click(); });
        await page.waitForTimeout(600);
        const found = await legacyResidue(page);
        expect(found.map(f => `${f.kind} ${f.box}`), `${url}: drawn today's way`).toEqual([]);
    }
});

// WHAT THE SWEEP FOUND (owner, 11 Dec 2026: "whatever is left in the old design"). The whole browser suite was run in
// Satin and every test's last screen read by e2e/satin-residue.js; these are the states it found still drawn today's
// way, which no page shows on a plain load — a failed read's Try again, a tone of note, a locked or opted-out field, the
// roster review's kinds of Other, a train one timetable lacks, the FIP finder's answers. Each is put on its own page as
// that page's code draws it, and the same reading must find nothing left of today's on it.
test('satin pages: the states the sweep found — notes, second acts, locked fields, the kinds of Other — wear Satin', async ({ page }, info) => {
    onPhone(info);
    await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await seedSession(page, ADMIN);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    await stubUsageReads(page);
    /** @type {Array<[string, string]>} each page, and what its code would put on it */
    const states = [
        // The Team View help's key (the second sweep): each swatch the tile it names, Rest its paper.
        ['/', `<span class="team-info-key-item"><span id="sweepKeyAbsent" class="tv-key-dot tv-key-dot--absent"></span>Absent</span>
            <span class="team-info-key-item"><span id="sweepKeyNight" class="tv-key-dot tv-key-dot--night"></span>Night</span>
            <span class="team-info-key-item"><span id="sweepKeyRest" class="tv-key-dot tv-key-dot--rest"></span>Rest</span>`],
        ['/admin.html', `<p id="sweepNoteAmber" class="note-box note-box--amber">Check this first.</p>
            <p id="sweepNoteError" class="note-box note-box--error">That did not work.</p>
            <p id="sweepNoteGold" class="note-box note-box--gold">Worth knowing.</p>
            <button id="sweepRetry" type="button" class="btn-action btn-secondary card-retry-btn">↻ Try again</button>
            <div id="sweepLeaveYear" class="al-leaveyear"><div class="al-leaveyear-title">Which year’s allowance</div></div>`],
        ['/operations.html', `<p id="sweepAuth" class="ops-auth-warning note-box note-box--error">Sign in again.</p>
            <div id="sweepOther" class="roster-entry-other"><div class="roster-entry-flavours">
            <button id="sweepFlavour" type="button" class="roster-entry-flavour">Training</button>
            <button id="sweepFlavourOn" type="button" class="roster-entry-flavour is-on">Union</button></div></div>`],
        ['/paycalc.html', `<div class="field"><input id="sweepLocked" class="bp-rate-locked" readonly value="21.81"></div>
            <button id="sweepSaveRetry" type="button" class="save-retry">Try again</button>
            <span id="sweepBlocked" class="hours-save-blocked" style="display:inline">Not saved on this browser</span>`],
        ['/trains.html', `<ul class="tr-near"><li id="sweepNearOnly" class="tr-near-only">17:07 Birmingham Moor Street</li></ul>`],
        ['/fip-guide.html', `<p id="sweepNoMatch" class="cf-nomatch">No country card matches.</p>
            <button id="sweepPrint" type="button" class="btn-print-country">Print this country</button>`],
    ];
    for (const [url, html] of states) {
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(/satin/);
        await page.waitForTimeout(900);
        await page.evaluate(h => {
            const box = document.createElement('div');
            box.innerHTML = h;
            (document.querySelector('main') ?? document.body).prepend(box);
            const pension = /** @type {HTMLInputElement | null} */ (document.getElementById('pensionAmt'));
            // Not in the pension scheme: today's rule names the field by id, so it is the real field, moved into view.
            if (pension) { pension.disabled = true; box.append(pension); }
        }, html);
        const ids = [...html.matchAll(/id="(sweep\w+)"/g)].map(m => m[1]).concat(url === '/paycalc.html' ? ['pensionAmt'] : []);
        for (const id of ids) await expect(page.locator(`#${id}`), `${url}: premise — #${id} is on screen`).toBeVisible();
        const found = (await legacyResidue(page)).filter(f => ids.some(id => f.box.includes(`#${id}`)));
        expect(found.map(f => `${f.kind} ${f.box} — ${f.detail}`), `${url}: drawn today's way`).toEqual([]);
        // The kinds of Other narrow the answer as Admin's do — a hairline above them, not today's 2px rule down their side,
        // which is under the reading's 3px stripe and so asked for by name.
        if (url === '/operations.html') expect(await page.locator('#sweepOther').evaluate(e => {
            const c = getComputedStyle(e); return [c.borderLeftWidth, c.borderTopWidth];
        }), 'the kinds of Other: no rule down the side, a hairline above').toEqual(['0px', '1px']);
    }
});

// THE LINK DESIGNER IN SATIN (owner, 9 Dec 2026: "apply the highly designed, highly polished satin design to the links
// designer including every state and button. It must be an obvious improvement on the legacy links designer … use colour
// the way the rest of the satin design does, eliminate unnecessary padding"). A card page, Admin's recipe, with the faults
// the screenshots found held: the design's masthead was a box inside its section with a gold dashed rule; the cells were
// today's flat fills; the stuck save bar stood 330px tall after a build (60% of the phone once its report sat beside the
// buttons) and still 220px at rest; compare drew its names under a coloured rule and its figures in grey boxes.
/** @param {import('@playwright/test').Page} page */
const seedDesigns = page => page.addInitScript(() => {
    localStorage.setItem('myb_links_welcome_seen', '1');
    /** @type {Record<string, any>} */ const a = {}, b = {};
    for (let i = 1; i <= 26; i++) {
        a[String(i)] = i % 2 ? { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-14:20', thu: '06:20-14:20', fri: '06:20-14:20', sat: 'RD' }
            : { sun: '08:00-16:00', mon: 'RD', tue: 'RD', wed: '14:00-22:00', thu: '14:00-22:00', fri: '14:00-22:00', sat: '14:00-22:00' };
        b[String(i)] = i === 4 ? { ...a[String(i)], mon: 'SPARE' } : a[String(i)];
    }
    const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
    w.__E2E.docs = [{ id: 'd1', name: 'Design A', patterns: a, updatedAt: 1_750_000_000_000, updatedBy: 'S. Silva' },
        { id: 'd2', name: 'Design B', patterns: b, updatedAt: 1_749_000_000_000, updatedBy: 'S. Silva' }];
});

test('satin pages: the Link Designer wears it — its head, masthead, cells and bar; its controls still act; nothing today\'s', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 375, height: 812 });
    const errors = collectFatalErrors(page);
    await seedSession(page, ADMIN);
    await seedDesigns(page);
    await page.goto('/link-designer.html');
    await expect(page.locator('.shift-cell-btn').first()).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('body'), 'off: today\'s page').not.toHaveClass(/satinlinks/);
    expect(await loaded(page, 'satin-dress-cards.js'), 'off: no Satin module is downloaded').toBe(false);

    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satinlinks/);
    const head = page.locator('main > .sp-page-head');
    await expect(head.locator('.sp-door-title')).toHaveText('Link Designer');
    await expect(head.locator('.sp-door-title')).toHaveCSS('font-size', '18px');
    await expect(head.locator('.sp-ptile')).toHaveAttribute('data-page', 'links');
    // The design's masthead is a line in its section, not a box with a gold rule; its name no bigger than the section's.
    const mast = page.locator('.design-masthead');
    await expect(mast).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.dm-rule')).toBeHidden();
    await expect(page.locator('.dm-face-name')).toHaveCSS('font-size', '14px');
    await expect(page.locator('.card-header h2').filter({ visible: true }).first()).toHaveCSS('font-size', '14px');
    // A cell wears its kind: an early and a late are tinted, and not alike; Rest is paper.
    const fill = (/** @type {string} */ sel) => page.locator(sel).first().evaluate(c => getComputedStyle(c).backgroundColor);
    const early = await fill('.shift-cell-btn.type-early'), late = await fill('.shift-cell-btn.type-late');
    expect(early, 'an early is not paper').not.toBe('rgb(255, 255, 255)');
    expect(late, 'a late is not an early').not.toBe(early);
    expect(await fill('.shift-cell-btn.type-rd'), 'Rest is paper').toBe('rgb(255, 255, 255)');
    // Every pill is the one pill.
    const pills = await page.locator('.sum-chip, .dm-status').filter({ visible: true }).evaluateAll(ps => [...new Set(ps.map(p =>
        `${Math.round(p.getBoundingClientRect().height)}px ${getComputedStyle(p).fontSize}/${getComputedStyle(p).fontWeight}`))]);
    expect(pills, 'the bar\'s figures and the design\'s status').toEqual(['18px 12px/700']);
    // Every section's contents start on its title's edge — never on the sheet's (a padding rule for the other card pages
    // once left this page's sections with none, their words against the screen's edge).
    const edges = await page.locator('#linksGridCard, #generatorCard').evaluateAll(cs => cs.map(c => {
        const t = /** @type {Element} */ (c.querySelector('.card-header h2')).getBoundingClientRect().left;
        const drawn = [...c.querySelectorAll('.card-collapsible-body > .card-body > *')].find(k => k.getClientRects().length);
        return drawn ? Math.round(drawn.getBoundingClientRect().left - t) : null;   // a folded section draws nothing to measure
    })).then(ds => ds.filter(d => d !== null));
    expect(edges.length, 'the premise: an open section to measure').toBeGreaterThan(0);
    for (const d of edges) expect(Math.abs(d), 'a section\'s contents on its title\'s edge').toBeLessThanOrEqual(2);
    // A control still acts: a cell opens its picker.
    await page.locator('.shift-cell-btn').nth(9).click();
    await expect(page.locator('.picker-opt[data-value="RD"]').first()).toBeVisible();
    await page.keyboard.press('Escape');

    // Nothing drawn today's way — every section open, then compare.
    await page.evaluate(() => { for (const c of document.querySelectorAll('.collapse-chevron:not(.open)')) if (c.checkVisibility()) /** @type {HTMLElement} */ (c).click(); });
    await page.waitForTimeout(600);
    expect((await legacyResidue(page)).map(f => `${f.kind} ${f.box}`), 'the page, every section open').toEqual([]);
    await sheetAction(page, 'compareBtn');
    await expect(page.locator('#compareSummary')).toBeVisible();
    await page.waitForTimeout(500);
    expect((await legacyResidue(page)).map(f => `${f.kind} ${f.box}`), 'compare').toEqual([]);
    await expect(page.locator('#compareHeadB'), 'design B\'s name is a tile, not an underlined label').toHaveCSS('border-bottom-width', '0px');
    expect(errors).toEqual([]);
});

test('satin pages: the Link Designer\'s stuck bar keeps to two rows and its figures — a build\'s report is the generator\'s to show in full', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.addInitScript(() => localStorage.setItem('myb_links_welcome_seen', '1'));
    await page.goto('/link-designer.html');
    await expect(page.locator('body')).toHaveClass(/satinlinks/);
    // Opened only if folded: with no design open the page may already show it, and a click would fold it.
    await page.evaluate(() => { if (!document.getElementById('generatorBody')?.classList.contains('open')) document.getElementById('generatorToggleHeader')?.click(); });
    await page.locator('#genApplyBtn').click();
    await clickDialogConfirm(page, '.dialog-overlay .dialog-btn-confirm').catch(() => {});
    const status = page.locator('#linksSaveStatus');
    await expect(status).toContainText('Link built');
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(400);
    const bar = await page.locator('#linksSaveRow').evaluate(r => Math.round(r.getBoundingClientRect().height));
    // Today's was 330px here, and Satin's first try 490px. Two acts, two lines of the report, the figures: 230px at most.
    expect(bar, 'the stuck bar after a build').toBeLessThanOrEqual(230);
    // Nothing is lost: the live region still holds every word, and the generator shows the same report in full.
    const full = await status.textContent();
    await expect(page.locator('#genStatus')).toHaveText(full ?? '');
    expect(await status.evaluate(s => s.scrollHeight > s.clientHeight), 'the bar draws two lines of a long report').toBe(true);
});

// EVERY POP-UP, NOT ONLY THE ONES A TEST REACHES (owner, 9 Dec 2026: "do an audit of any page, screen, state or button
// that has not been prepared in the satin design"). A one-time notice opens once a device and is past its dates by the
// next release, so nobody photographs it; the audit (experiments/livery/popups.spec.mjs) opened all 76 and found Pay's
// two notice-style questions still in today's GOLD act (Satin's act rule named only `.notice-cta`). The season's two
// cards are exempt by the owner's decision, and have a test of their own below.
// Every pop-up on the Calendar and Pay is opened here as createLightbox opens it, and must carry none of today's marks.
test('satin pages: every pop-up on the Calendar and Pay — the notices too — is drawn Satin\'s way, its ✕ in the corner', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.addInitScript(() => { for (const k of ['myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1'); });
    await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await seedSession(page, ADMIN);
    await switchOn(page);
    /** @type {string[]} */ const found = [];
    for (const url of ['/', '/paycalc.html']) {
        await page.goto(url);
        await expect(page.locator('body')).toHaveClass(/satin/);
        await page.waitForTimeout(1200);
        const before = new Set((await legacyResidue(page)).map(f => `${f.kind} ${f.box}`));
        // The season's two cards are today's by decision, and the next test holds them to it.
        const ids = await page.locator('.lb-overlay[id]').evaluateAll(os => os.filter(o => !o.classList.contains('visible')
            && !o.querySelector('.notice-lb-content--christmas, .notice-lb-content--newyear')).map(o => o.id));
        expect(ids.length, `${url}: the premise — pop-ups to open`).toBeGreaterThan(3);
        for (const id of ids) {
            await page.evaluate(i => { const o = /** @type {HTMLElement} */ (document.getElementById(i)); o.classList.add('visible', 'open'); document.body.classList.add('lb-open'); }, id);
            await page.waitForTimeout(250);
            for (const f of await legacyResidue(page)) if (!before.has(`${f.kind} ${f.box}`)) found.push(`${url} #${id}: ${f.kind} ${f.box} — ${f.detail}`);
            // THE ✕ IS THE PANEL'S CORNER (the coverage review, 10 Dec 2026): 14px in, whatever the panel lays its rows out
            // in — About's and the leave sheet's grids had put theirs 32 and 34px in.
            const inset = await page.evaluate(i => {
                const x = document.querySelector(`#${i} .lb-content > .lb-close`); if (!x || !x.getClientRects().length) return null;
                return Math.round(/** @type {HTMLElement} */ (x.parentElement).getBoundingClientRect().right - x.getBoundingClientRect().right);
            }, id);
            if (inset !== null && Math.abs(inset - 14) > 1) found.push(`${url} #${id}: the ✕ stands ${inset}px in from the panel's side, not 14`);
            // NO WORDS LIGHTER THAN THEIR PAPER (the coverage review, 10 Dec 2026): Pay's Year to Date notice kept today's
            // white bold words, by id, on Satin's paper. Every shown word is read against the fill behind it.
            for (const w of await page.evaluate(i => {
                const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
                const rgb = (/** @type {string} */ c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data]; };
                const lum = (/** @type {number[]} */ [r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
                const panel = document.querySelector(`#${i} .lb-content`); if (!panel || !panel.getClientRects().length) return [];
                /** @type {string[]} */ const bad = [];
                for (const el of panel.querySelectorAll('*')) {
                    // Words, not an emoji: an emoji is drawn in its own colours, whatever the ink says.
                    if (![...el.childNodes].some(n => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent ?? ''))) continue;
                    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
                    const ink = rgb(getComputedStyle(el).color); if (ink[3] < 40) continue;
                    let bg = null; for (let a = /** @type {Element|null} */ (el); a && !bg; a = a.parentElement) { const f = rgb(getComputedStyle(a).backgroundColor); if (f[3] > 200) bg = f; }
                    if (bg && lum(bg) > 0.8 && lum(ink) > 0.8) bad.push(`"${(el.textContent ?? '').trim().slice(0, 24)}" is light words on light paper`);
                }
                return bad;
            }, id)) found.push(`${url} #${id}: ${w}`);
            await page.evaluate(i => { const o = /** @type {HTMLElement} */ (document.getElementById(i)); o.classList.remove('open', 'visible'); document.body.classList.remove('lb-open'); }, id);
        }
    }
    expect(found, 'today\'s marks in a pop-up (e2e/satin-residue.js says what each kind is)').toEqual([]);
});

// THE SEASON'S TWO CARDS ARE TODAY'S (owner, 9 Dec 2026: "The seasonal two cards should retain their original look").
// Satin's notice recipe had laid Christmas and the New Year on paper. Every property that draws them is read with Satin
// off and on, the card, each part of it and the backdrop behind it (owner, 10 Dec 2026), and must match.
test('satin pages: the season\'s two cards are today\'s, part for part', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await page.setViewportSize({ width: 375, height: 812 });
    await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await seedSession(page, ADMIN);
    const PROPS = ['background-color', 'background-image', 'color', 'font-size', 'font-weight', 'text-align', 'padding-top',
        'padding-left', 'border-top-color', 'border-radius', 'display', 'width', 'height'];
    const read = () => page.evaluate(props => {
        /** @type {Record<string, string>} */ const out = {};
        for (const id of ['christmasNoticeContent', 'newYearNoticeContent']) {
            const c = /** @type {HTMLElement} */ (document.getElementById(id));
            const overlay = /** @type {HTMLElement} */ (c.parentElement);
            overlay.classList.add('visible', 'open');
            // The room around the card too: today's dark, blurred backdrop, not Satin's light tint (owner, 10 Dec 2026:
            // "Keep the dark backdrop for both").
            const room = getComputedStyle(overlay);
            for (const p of ['background-color', 'backdrop-filter']) out[`${id} backdrop ${p}`] = room.getPropertyValue(p);
            for (const part of [c, ...c.querySelectorAll('.lb-close, .notice-head, .notice-head > *, .notice-ornament, .notice-main, .notice-body, .notice-greeting')]) {
                const cs = getComputedStyle(part);
                const key = `${id} ${part.className || part.tagName}`;
                for (const p of props) out[`${key} ${p}`] = cs.getPropertyValue(p);
            }
            out[`${id} tiles`] = String(c.querySelectorAll('.sp-ptile').length);
            out[`${id} date`] = c.querySelector('.notice-date')?.textContent ?? '';
        }
        return out;
    }, PROPS);
    await page.goto('/');
    await expect(page.locator('body'), 'premise: the first read is today\'s design').not.toHaveClass(/satin/);
    await page.waitForTimeout(1500);
    const today = await read();
    await switchOn(page);
    await page.reload();
    await expect(page.locator('body')).toHaveClass(/satin/);
    await page.waitForTimeout(1500);
    const satin = await read();
    expect(Object.keys(today).length, 'the premise: parts read').toBeGreaterThan(60);
    const differ = Object.keys(today).filter(k => today[k] !== satin[k]).map(k => `${k}: today ${today[k]} · Satin ${satin[k]}`);
    expect(differ, 'a seasonal card drawn differently in Satin').toEqual([]);
});

// ONE EDGE FOR A SECTION'S WORDS (owner's phone, 9 Dec 2026 — Settings at Android's larger text: "This looks bad"). On the
// pages whose sections lead with a tile, the hint's line began under the tile: its pill pushed the hint along, and the
// hint's next line wrapped back under the tile. Every line of every hint, pill or none, now starts where the title's
// words do — at the normal size, and at the largest text on a narrow phone, where the pills drop to the hint's line.
test('satin pages: a section\'s hint starts where its title\'s words do, pill or none, at any text size', async ({ page }, info) => {
    onPhone(info);
    test.setTimeout(90_000);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await stubUsageReads(page);
    /** @type {string[]} */ const found = [];
    for (const [w, k] of [[393, 1], [340, 1.35]]) for (const url of ['/settings.html', '/operations.html']) {
        await page.setViewportSize({ width: w, height: 800 });
        await page.goto(url);
        await expect(page.locator('.sp-page-head').first()).toBeVisible();
        await page.waitForTimeout(800);
        if (k !== 1) { await scaleText(page, k); await page.waitForTimeout(600); }
        const rows = await page.locator('.card-header-toggle').filter({ visible: true }).evaluateAll(hs => hs.map(h => {
            const h2 = /** @type {HTMLElement} */ (h.querySelector('h2'));
            const words = [...h2.childNodes].find(n => n.nodeType === 3 && /\S/.test(n.textContent ?? ''));
            if (!words || !h2.querySelector(':scope > span[aria-hidden="true"]')) return null;
            // The first LETTER of each: a text node's leading space would measure the gap, not the word.
            const t = words.textContent ?? '', at = t.search(/\S/);
            const r = document.createRange(); r.setStart(words, at); r.setEnd(words, at + 1);
            const edge = r.getBoundingClientRect().left;
            const line = h.querySelector('.sp-hintline') ?? h.querySelector('.hint');
            if (!line) return null;
            // Each LINE of the hint's own words, and of a pill that leads them (not a pill that has gone up to the title).
            const first = line.firstElementChild?.classList.contains('card-year-chip') && line.firstElementChild.getClientRects().length
                && line.contains(line.firstElementChild) && !h.classList.contains('sp-chip-up') ? [Math.round(line.firstElementChild.getBoundingClientRect().left)] : [];
            const hint = /** @type {HTMLElement} */ (h.querySelector('.hint'));
            const tr = document.createRange(); tr.selectNodeContents(hint);
            const lineLefts = new Map();
            for (const b of tr.getClientRects()) if (b.width > 1) { const y = Math.round(b.top); lineLefts.set(y, Math.min(lineLefts.get(y) ?? 1e9, Math.round(b.left))); }
            // A line the pill leads starts with the pill, not the words beside it.
            const lefts = [...first, ...[...lineLefts.entries()].sort((p, q) => p[0] - q[0]).map(([, l], i) => (i === 0 && first.length ? first[0] : l))];
            return { name: (h2.textContent ?? '').trim(), edge: Math.round(edge), lefts };
        }).filter(Boolean));
        expect(rows.length, `${url}: the premise — headers with a tile`).toBeGreaterThan(2);
        for (const r of /** @type {any[]} */ (rows)) {
            const off = r.lefts.filter((/** @type {number} */ l) => Math.abs(l - r.edge) > 2);
            if (off.length) found.push(`${url} ${w}px ×${k} "${r.name}": the title's words at ${r.edge}, its hint's lines at ${[...new Set(r.lefts)].join(', ')}`);
        }
    }
    expect(found, 'a hint line not on its title\'s edge').toEqual([]);
});

// THE NAME PICKER LOOKS PRESSABLE (owner, 10 Dec 2026: "I'm worried that Satin has a worse ux when actually using it").
// Measured in the hand: the colleague picker on the Calendar and Admin read as plain words, "G. Miller ▾", where
// today's design draws it as a box — and on the Calendar it is the only way to open a colleague's month. It is a pill:
// a fill that is not the paper's, an edge, and its 28px line's height, reaching 44.
test('satin pages: the name picker on the Calendar and Admin is a pill, not words on the paper', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_notif_prompt_done', '1'); });
    await switchOn(page);
    for (const [url, sel] of [['/', '.calendar-header .sp-sub .fieldpick'], ['/admin.html', '.week-nav .sp-sub .fieldpick']]) {
        await page.goto(url);
        const pick = page.locator(sel).first();
        await expect(pick, `${url}: the name picker is on screen`).toBeVisible();
        const look = await pick.evaluate(e => {
            const s = getComputedStyle(e), r = e.getBoundingClientRect(), b = getComputedStyle(e, '::before');
            const paper = getComputedStyle(/** @type {Element} */ (e.closest('.calendar-container, .card, .week-nav')?.parentElement ?? document.body)).backgroundColor;
            return { fill: s.backgroundColor, paper, edge: s.boxShadow, radius: parseFloat(s.borderTopLeftRadius), height: r.height,
                reach: r.height - parseFloat(b.top) - parseFloat(b.bottom) };
        });
        expect(look.fill, `${url}: the picker has a fill of its own`).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
        expect(look.edge, `${url}: the picker has an edge`).not.toBe('none');
        expect(look.radius, `${url}: a pill`).toBeGreaterThanOrEqual(look.height / 2 - 0.5);
        expect(look.height, `${url}: at least 28px tall`).toBeGreaterThanOrEqual(28);
        expect(look.reach, `${url}: it reaches 44px`).toBeGreaterThanOrEqual(44);
    }
});

// ONE TILE PER PAGE (owner, 10 Dec 2026, from a phone on the Links Selector: "We have the page icon twice here, guessing
// the top right ones are now superfluous"). Every Satin card page opens on its head — the page's tile, name and line —
// so the masthead's tile at the right was the same picture twice. On every page: the head's tile is on screen, and no
// tile in the masthead.
test('satin pages: each page shows its tile once — in its head, not the masthead as well', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_notif_prompt_done', '1'); localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    for (const url of ['/admin.html', '/settings.html', '/paycalc.html', '/trains.html', '/newlink.html', '/links-selector.html']) {
        await page.goto(url);
        await expect(page.locator('.sp-page-head .sp-ptile').first(), `${url}: the head's tile`).toBeVisible();
        const tiles = await page.locator('.app-header .badge-page').evaluateAll(es => es.filter(e => e.getClientRects().length > 0).length);
        expect(tiles, `${url}: no second tile in the masthead`).toBe(0);
    }
});

// A FOLDED OPERATIONS SECTION SAYS WHERE IT STANDS (owner, 10 Dec 2026: "Only do A and B"), and keeps its description
// ("Bring them all back and keep the chips"): the three documents show the latest date THIS load read from the server
// (operations-status-chips.js), the Huddle green when it is for today. The page's head is "The admin's tools." alone,
// and Admin's Change a Shift no longer repeats the head's sentence.
test('satin pages: a folded Operations row keeps its description and says where it stands; nothing repeats the head', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    const url = (/** @type {string} */ col, /** @type {string} */ date) => `https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/${col}%2F${date}.pdf?alt=media`;
    await page.addInitScript(([u1, u2, u3]) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docsByQuery: {
            huddles: [{ id: '2026-12-10', date: '2026-12-10', fileType: 'pdf', storageUrl: u1 }],
            circulars: [{ id: '2026-12-04', date: '2026-12-04', fileType: 'pdf', storageUrl: u2 }],
            newsletters: [{ id: '2026-12-01', date: '2026-12-01', fileType: 'pdf', storageUrl: u3 }],
        } };
    }, [url('huddles', '2026-12-10'), url('circulars', '2026-12-04'), url('newsletters', '2026-12-01')]);
    await seedSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/operations.html');
    await expect(page.locator('body')).toHaveClass(/satinops/);
    await expect(page.locator('#huddleDateChip'), 'the Huddle\'s row says which day it is for').toHaveText('for Thu 10 Dec');
    await expect(page.locator('#huddleDateChip'), 'today\'s Huddle is up: green').toHaveClass(/ops-chip--ok/);
    await expect(page.locator('#circularDateChip')).toHaveText('Fri 4 Dec');
    await expect(page.locator('#circularDateChip'), 'last Friday\'s circular is this week\'s: green until the next Friday').toHaveClass(/ops-chip--ok/);
    await expect(page.locator('#newsletterDateChip')).toHaveText('Tue 1 Dec');
    await expect(page.locator('#newsletterDateChip'), 'the Newsletter\'s date is a plain fact').not.toHaveClass(/ops-chip--(ok|warn)/);
    // Every row keeps its description, folded too (owner, 10 Dec 2026: "Bring them all back and keep the chips") — the
    // reset requests' warning among them — and a row's pill sits on that line with it.
    const hidden = await page.locator('main .card-header-toggle .hint').evaluateAll(hs => hs.filter(h => !h.getClientRects().length).map(h => h.textContent?.trim()));
    expect(hidden, 'no folded row hides its description').toEqual([]);
    await expect(page.locator('#resetRequestsToggleHeader .hint'), 'the warning, folded').toContainText('confirm with them before resetting');
    await expect(page.locator('#huddleToggleHeader .hint'), 'the Huddle\'s line beside its date').toBeVisible();
    await expect(page.locator('main > .sp-page-head .sp-door-line')).toHaveText('The admin’s tools.');
    await page.goto('/admin.html');
    await expect(page.locator('main > .sp-page-head .sp-door-line')).toContainText('Record annual leave');
    await expect(page.locator('#change-shift > .card-header .hint'), 'Change a Shift does not say the head\'s sentence again').toBeHidden();
});

// An upload on the page is heard at once: the Daily Huddle's row moves to the day just filed (huddle.js → doc-dates.js
// noteHuddleUploaded → operations-status-chips.js), as the Circular's and the Newsletter's already did for the ☰ menu.
test('satin pages: uploading a Daily Huddle moves its row to the day just filed', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await page.addInitScript((u) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docsByQuery: { huddles: [{ id: '2026-12-09', date: '2026-12-09', fileType: 'pdf', storageUrl: u }] } };
    }, 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/huddles%2F2026-12-09.pdf?alt=media');
    await seedSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/operations.html');
    const chip = page.locator('#huddleDateChip');
    await expect(chip, 'yesterday\'s Huddle, a plain fact').toHaveText('for Wed 9 Dec');
    await expect(chip).not.toHaveClass(/ops-chip--ok/);
    await page.locator('#huddleToggleHeader').click();
    await page.evaluate(() => { const el = /** @type {HTMLInputElement} */ (document.getElementById('huddleDate')); el.value = '2026-12-10'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.setInputFiles('#huddleFileInput', { name: 'huddle.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
    await page.locator('#huddleUploadBtn').click();
    await expect(page.locator('#huddleFeedback')).toContainText('Huddle uploaded for');
    await page.locator('#huddleToggleHeader').click();
    await expect(chip, 'today\'s, just filed').toHaveText('for Thu 10 Dec');
    await expect(chip).toHaveClass(/ops-chip--ok/);
});

// Staff Login Accounts says on its row what the audit found — the counts the Needs-attention strip shows.
for (const [label, body, words, tone] of /** @type {const} */ ([
    ['everyone set up', { setUp: [], leavers: [] }, 'All set up', /ops-chip--ok/],
    ['one without a login', { setUp: ['A. Test'], leavers: [] }, '1 not set up', /ops-chip--warn/],
])) test(`satin pages: the login accounts' row says so — ${label}`, async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await seedSession(page);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true }; });
    await page.route('https://europe-west2-myb-roster.cloudfunctions.net/getAccountSetupGaps', route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body),
    }));
    await switchOn(page);
    await page.goto('/operations.html');
    await expect(page.locator('#authSetupStatusChip')).toHaveText(words);
    await expect(page.locator('#authSetupStatusChip')).toHaveClass(tone);
});

// THE WEEK NAMES ITS YEAR, AND THE MULTI-DAY BOX DRAWS ONE LINE BETWEEN ITS STEPS (owner, 10 Dec 2026: "The year is
// missing from the admin date picker"; "What do you think of the divider between sections on the page"). The week read
// "6–12 Dec" beside Pay's "Paid 18 Dec 2026"; and steps 1 and 2 were parted by two hairlines 6px apart — today's line
// under each step and Satin's above the second — with step 2's own line against the Apply button.
test('satin pages: Admin\'s week names its year, and its multi-day box has one line between steps', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('#weekNavLabel')).toHaveText(/^6\D+12\sDec\s2026$/);
    const lines = await page.locator('#bulkBar').evaluate(bar => {
        const ys = [];
        for (const e of [bar, ...bar.querySelectorAll('*')]) {
            if (!e.getClientRects().length) continue;
            const s = getComputedStyle(e), r = e.getBoundingClientRect();
            if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none' && r.width > 100) ys.push(r.top);
            if (parseFloat(s.borderBottomWidth) > 0 && s.borderBottomStyle !== 'none' && r.width > 100) ys.push(r.bottom);
        }
        const apply = /** @type {Element} */ (bar.querySelector('.btn-bulk-apply')).getBoundingClientRect().top;
        return { ys: ys.sort((a, b) => a - b), apply };
    });
    expect(lines.ys.length, 'one line, between steps 1 and 2').toBe(1);
    expect(lines.apply - lines.ys[0], 'no line against the Apply button').toBeGreaterThan(40);
});

// ALL SET IS ONE SLIM LINE (owner, 10 Dec 2026: "This 'you're all set' box appears a lot throughout the app and is quite
// thickly padded"). Operations' "Nothing needs your attention" and Settings' "You're all set" wore the to-do box's 12px
// above and below one line; the all-clear is now a band no taller than 36px.
test('satin pages: the all-clear band is one slim line', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 375, height: 812 });
    await seedSession(page);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true }; });
    await page.route('https://europe-west2-myb-roster.cloudfunctions.net/getAccountSetupGaps', route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ setUp: [], leavers: [] }),
    }));
    await switchOn(page);
    await page.goto('/operations.html');
    const strip = page.locator('#attentionStrip[data-tone="all-set"]');
    await expect(strip).toHaveText('✓ Nothing needs your attention');
    expect((await strip.boundingBox())?.height ?? 99, 'one slim line').toBeLessThanOrEqual(36);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    const settingsRule = await page.evaluate(() => {
        /** @param {CSSRuleList} list @returns {CSSRule[]} */
        const all = list => [...list].flatMap(r => ('cssRules' in r ? [r, ...all(/** @type {CSSGroupingRule} */ (r).cssRules)] : [r]));
        return [...document.styleSheets].flatMap(s => { try { return all(s.cssRules); } catch { return []; } })
            .some(r => r instanceof CSSStyleRule && r.selectorText.includes('.settings-summary[data-tone="all-set"]') && r.style.paddingTop === '7px');
    });
    expect(settingsRule, 'Settings\' "You\'re all set" is the same slim band').toBe(true);
});

// ── THE PICKER PASS (owner, 10 Dec 2026: "Plain names, and include the date picker") ────────────────────────────────
// What you chose is RAISED PAPER in every Satin list — the row a white card with a navy ✓ disc, the week a white band,
// a day a white disc ringed in navy — never the breath of navy that read as grey (Satin's rest-day colour). The search is
// the app's field. The date picker offers the day or week most people want, one tap away, in Satin only.
test('satin pages: a picker\'s chosen row is raised paper with a navy ✓, and its search is the app\'s field', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await page.locator('.sp-sub .fieldpick').first().click();
    const current = page.locator('.picker-sheet .picker-opt.is-current');
    await expect(current).toBeVisible();
    await page.waitForTimeout(400);   // the sheet rises; colours settle
    expect(await fill(current), 'the chosen row is white paper').toBe(WHITE);
    expect(await current.evaluate(e => getComputedStyle(e).boxShadow), 'and raised').not.toBe('none');
    await expect(current.locator('.picker-opt-tick'), 'and its ✓').toHaveText('✓');
    expect(await current.evaluate(e => getComputedStyle(e).boxShadow), 'its edge is a navy line, not a breath').toMatch(/inset/);
    const search = page.locator('.picker-sheet .picker-search-input');
    const field = await search.evaluate(e => { const cs = getComputedStyle(e); return { w: cs.borderTopWidth, bg: cs.backgroundColor }; });
    const want = await page.evaluate(() => { const i = document.createElement('input'); i.style.cssText = 'border: var(--field-border); background-color: var(--field-bg)';
        document.body.append(i); const cs = getComputedStyle(i); const r = { w: cs.borderTopWidth, bg: cs.backgroundColor }; i.remove(); return r; });
    expect(field, 'the search wears the app\'s field: its edge and its sunken fill').toEqual(want);
});

test('satin pages: the date picker — a chosen week is a white band, the quick choices pick, and none on the roster\'s week', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await seedSession(page, ADMIN);
    // Today's design first: no quick choices, so nothing changes for anybody with the switch off.
    await page.goto('/admin.html');
    await page.locator('#weekNavLabel').click();
    await expect(page.locator('#datePickerLightbox .dp-day').first()).toBeVisible();
    await expect(page.locator('#dpQuick'), 'today\'s design draws no quick choices').toBeHidden();
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    await page.locator('#weekNavLabel').click();
    const quick = page.locator('#dpQuick .dp-quick-btn');
    await expect(quick).toHaveText(['This week', 'Next week']);
    await page.waitForTimeout(400);
    const band = page.locator('#dpGrid .dp-day.dp-inweek:not(.dp-today)').first();
    expect(await fill(band), 'the chosen week is a white band').toBe(WHITE);
    await quick.nth(1).click();
    await expect(page.locator('#datePickerLightbox')).not.toHaveClass(/\bopen\b/);
    await expect(page.locator('#weekNavLabel'), 'Next week picks the week after this one').toContainText('13');
    // A date field: Today and Yesterday; the roster's week ending, whose own rule picks its week, has none.
    await page.goto('/operations.html');
    await expect(page.locator('body')).toHaveClass(/satinops/);
    for (const [id, want] of /** @type {const} */ ([['huddleDate', ['Today', 'Yesterday']], ['rosterWeekEnding', null]])) {
        await page.evaluate(i => import('./date-picker.js').then(m => m.openDatePicker(/** @type {HTMLInputElement} */ (document.getElementById(i)))), id);
        await expect(page.locator('#datePickerLightbox .dp-day').first()).toBeVisible();
        if (want) await expect(page.locator('#dpQuick .dp-quick-btn')).toHaveText(want);
        else await expect(page.locator('#dpQuick'), 'the roster\'s week ending offers no quick choice').toBeHidden();
        await page.keyboard.press('Escape');
        await expect(page.locator('#datePickerLightbox')).not.toHaveClass(/\bopen\b/);
    }
});

// THE REVIEW OF 10 DEC 2026 (an independent read of the Satin modules). Each test is one finding, held.
test('satin pages: the rail\'s document dates follow a new one, though the rail never opens', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the rail is a computer\'s');
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page, ADMIN);
    await switchOn(page);
    await page.goto('/operations.html');
    await expect(page.locator('body')).toHaveClass(/sp-rail/);
    const row = page.locator('#navPanel [data-doc-date="huddle"]');
    await expect(row).toBeAttached();
    const before = await row.textContent();
    const want = await page.evaluate(() => import('./doc-dates.js').then(m => { m.recordDocDate('huddle', '2026-11-02'); return m.docDateLabel('huddle'); }));
    expect(want, 'premise: the new date reads differently').not.toBe(before);
    await expect(row, 'the rail names the Huddle just recorded').toHaveText(want);
});

test('satin pages: the masthead\'s name is two words, spoken and copied — and Pay\'s picker is named by what it shows', async ({ page }, info) => {
    onPhone(info);
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); localStorage.setItem('myb_pc_ytd_notice_2_shown', '1'); localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('.app-header h1')).toHaveText(/^\s*Marylebone Roster\s*$/);
    const face = page.locator('#periodSelectTrigger .fieldpick-face');
    await expect(face).toHaveText(/^Paid \d+ \w{3} \d{4}$/);
    const shown = (await face.textContent()) ?? '';
    await expect(page.locator('#periodSelectTrigger'), 'its spoken name holds the words it shows (WCAG 2.5.3)').toHaveAttribute('aria-label', new RegExp(shown.replace(/\s/g, '\\s')));
    await page.goto('/');
    await expect(page.locator('.header h1 .sp-name')).toHaveText(/^\s*Marylebone Roster\s*$/);
});

test('satin pages: the switch on Settings says what was stored — a write that is refused does not show as made', async ({ page }, info) => {
    onPhone(info);
    await seedSession(page, ADMIN);
    await page.goto('/settings.html');
    const box = page.locator('#satinToggle');
    await page.locator('#satinToggleHeader').click();
    await expect(box).toBeVisible();
    // From here on the device refuses the switch's key, as Safari with site data blocked does.
    await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k === 'myb_satin_calendar') throw new DOMException('blocked', 'QuotaExceededError'); return set.call(this, k, v); };
    });
    await box.click({ force: true });   // a tap, not check(): check() refuses a box that does not stay ticked — which is the point
    await expect(page.locator('#satinStatusChip'), 'nothing was stored, so the card says Off').toHaveText('Off');
    await expect(box).not.toBeChecked();
});

// THE PAGE'S LINE FOLLOWS THE VOTE (owner, 10 Dec 2026: "Doesn't the new cea link title in Satin need updating now that a
// proposal has been chosen?"). Once newlink-config.js names one, the head under "New CEA Link" — and the sign-in card's
// first line, the same words — says which, and from when; while nothing is chosen, the three to read and compare.
test('satin pages: New CEA Link\'s head says which proposal was chosen, and from when', async ({ page }, info) => {
    onPhone(info);
    const decided = 'Balanced V6 is the new CEA link from January 2027. Read it beside the other two on the shortlist.';
    chooseNewLink(page, 'Balanced V6');
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/newlink.html');
    await expect(page.locator('body')).toHaveClass(/satinnewlink/);
    await expect(page.locator('.sp-page-head .sp-door-line')).toHaveText(decided.replace(/ (\S+)$/, '\u00a0$1'));
    // And the sign-in card's first line is the same words (newlink-config.js → pageLine). With nothing chosen — the suite's
    // default — the shortlist's own line is held by newlink.spec.js.
    expect(await page.evaluate(() => import('./newlink-config.js').then(m => m.pageLine())), 'the line comes from the page\'s own words').toBe(decided);
});

// THE LOADING SHEET ON EVERY CARD PAGE (owner, 9 Dec 2026: "the splash and loading screens need giving the highly
// designed cohesive satin design"; the 10 Dec check found today's page showed for 1–2.7s first on a slow phone). Until
// Satin's first class reaches <body>, the page waits behind Satin's sheet, never today's design — and if Satin never
// comes, today's page shows by itself after 3s. Staged on every engine by taking Satin's classes off a dressed page:
// the wait's rule matches again, so its 3s starts again, exactly as on a load where Satin is late.
test('satin pages: a card page waits behind Satin\'s loading sheet, never today\'s design, and never for good', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/trains.html');
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await expect(page.locator('html'), 'marked before the first paint: Satin is on, and this page waits').toHaveClass(/\bsatin-early\b.*\bsatin-wait\b|\bsatin-wait\b.*\bsatin-early\b/);
    const kept = await page.evaluate(() => { const c = document.body.className; document.body.className = c.split(/\s+/).filter(x => !x.includes('satin')).join(' '); return c; });
    const waiting = await page.evaluate(() => ({
        main: getComputedStyle(/** @type {Element} */ (document.querySelector('main'))).visibility,
        header: getComputedStyle(/** @type {Element} */ (document.querySelector('header, .app-header'))).visibility,
        sheet: getComputedStyle(document.body, '::before').backgroundColor,
    }));
    expect(waiting.main, 'today\'s page is not shown while Satin is on its way').toBe('hidden');
    expect(waiting.header, 'nor today\'s header').toBe('hidden');
    expect(waiting.sheet, 'the sheet about to arrive is drawn').not.toBe('rgba(0, 0, 0, 0)');
    // Satin never comes: today's page shows by itself, from CSS alone, after 3s.
    await page.waitForTimeout(3300);
    expect(await page.locator('main').evaluate(e => getComputedStyle(e).visibility), 'never a blank page').toBe('visible');
    // Satin comes: the sheet goes.
    await page.evaluate(c => { document.body.className = c; }, kept);
    expect(await page.evaluate(() => getComputedStyle(document.body, '::before').content), 'the sheet goes when the page comes').toBe('none');
    // Off: no satin-early, no Satin module, nothing waits — held by test/satin-early.test.mjs.
});

// …and on a real load where Satin's module is late, held back as a slow phone holds it. Chromium only: on CI's WebKit the
// held module was applied all the same (10 Dec 2026, cause not established here, where WebKit cannot run), so the
// premise cannot be staged there; the rule itself is held on every engine by the test above.
test('satin pages: on a load where Satin is late, the card page waits behind the sheet until it comes', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'the late module can only be staged on Chromium (see above)');
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    /** @type {() => void} */ let release = () => {};
    const held = new Promise(r => { release = () => r(undefined); });
    // Both of Satin's ways in are held: the early start (satin-boot.js) and the module it and the page's own call share.
    await page.route(/\/satin-(boot|page)\.js$/, async route => { await held; await route.continue(); });
    await page.goto('/trains.html', { waitUntil: 'commit' });
    await expect(page.locator('main')).toHaveCount(1);
    await expect(page.locator('html')).toHaveClass(/\bsatin-early\b/);
    await expect(page.locator('body'), 'premise: Satin has not dressed it yet').not.toHaveClass(/satin/);
    expect(await page.locator('main').evaluate(e => getComputedStyle(e).visibility), 'today\'s page waits').toBe('hidden');
    release();
    await expect(page.locator('body')).toHaveClass(/satintrains/);
    await expect(page.locator('main')).toBeVisible();
});

// SATIN DOES NOT WAIT FOR THE PAGE'S OWN SCRIPT (owner, 10 Dec 2026: "Can we fix this?"). It used to be started by the
// page's app module, after its whole graph and Firebase — 13–16 seconds on a slow phone, so the sheet gave up and
// today's design showed first. satin-boot.js starts it from satin-early.js instead: with the page's own module held
// back for good, the page is still dressed in Satin, its head drawn and the loading sheet gone. Chromium only, as above.
test('satin pages: Satin dresses a card page while the page\'s own script is still on its way', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'a held module can only be staged on Chromium (see above)');
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.route('**/trains-app.js', () => new Promise(() => {}));   // never comes
    await page.goto('/trains.html', { waitUntil: 'commit' });
    await expect(page.locator('body'), 'dressed without the page\'s own script').toHaveClass(/satintrains/);
    await expect(page.locator('main > .sp-page-head .sp-door-title')).toHaveText('Trains');
    // SINCE v28.77 THE SHEET WAITS FOR THE PAGE, NOT ONLY FOR THE DESIGN (the speed audit, 10 Dec 2026): lifted the moment
    // Satin dressed, it showed bare headings that the page then filled in, everything below moving down at once. With
    // the page's own script never coming, nothing is drawn, so the sheet holds — and its own 3s still ends it, so a
    // script that never arrives never strands anyone (perf-reporter.js → markPageDrawn; "does not move once it is shown").
    expect(await page.evaluate(() => getComputedStyle(document.body, '::before').content), 'premise: the sheet holds while nothing is drawn').not.toBe('none');
    await page.waitForFunction(() => getComputedStyle(document.body, '::before').visibility === 'hidden', null, { timeout: 5000 });
    // The masthead, not <main>: the page itself shows only when its own script has checked who is signed in (`auth-ready`).
    expect(await page.locator('body > header').first().evaluate(e => getComputedStyle(e).visibility), 'and the sheet has stepped aside after its 3s').toBe('visible');
});

// MANY DAYS AT ONCE FOLDS ON A COMPUTER (owner, 10 Dec 2026, the laptop audit: "Fold on computers"). At 1280×650 the
// panel filled most of the first screen and two days showed under it. On a computer it opens folded — its title a button,
// its steps out of sight, the week in view — and one press opens it; on a phone it is open, as today's.
test('satin pages: Admin\'s many-days panel opens folded on a computer and open on a phone; its title folds it', async ({ page }, info) => {
    const phone = isTouchProject(info);
    await page.setViewportSize(phone ? { width: 390, height: 844 } : { width: 1280, height: 650 });
    await page.clock.setFixedTime(new Date(2026, 11, 10, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/admin.html');
    await expect(page.locator('body')).toHaveClass(/satinadmin/);
    const toggle = page.locator('#bulkBarToggle');
    await expect(toggle).toHaveText('Apply to multiple days at once');
    await expect(toggle).toHaveAttribute('aria-expanded', phone ? 'true' : 'false');
    const apply = page.locator('#bulkApplyBtn');
    if (phone) await expect(apply).toBeVisible(); else await expect(apply).toBeHidden();
    if (!phone) {
        const bar = await page.locator('#bulkBar').boundingBox();
        expect(Math.round(bar?.height ?? 0), 'folded, one row').toBeLessThanOrEqual(50);
    }
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', phone ? 'false' : 'true');
    if (phone) await expect(apply).toBeHidden(); else await expect(apply).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', phone ? 'true' : 'false');
});

// THE CALENDAR'S FRONT DOOR SAYS WHAT SIGNING IN GIVES YOU (owner, 10 Dec 2026, "Add it"): one sentence under the head,
// on the Calendar's front door only; a page's own sign-in card does not repeat it.
test('satin pages: the Calendar\'s front door says what signing in gives you; a page\'s own sign-in does not', async ({ page }, info) => {
    onPhone(info);
    await switchOn(page);
    await page.goto('/');
    const lead = page.locator('#calendarLock .sp-door-lead');
    await expect(lead).toHaveText('Your shifts, rest days and leave for any month, and who you’re on with each day.');
    await expect(lead).toHaveCount(1);
    await page.goto('/admin.html');
    await expect(page.locator('#loginCard .sp-door-head')).toBeVisible();
    await expect(page.locator('.sp-door-lead')).toHaveCount(0);
});

// PAY'S SHARE BAR, A COLOUR FOR EACH PART (owner, 10 Dec 2026: option C of three prototypes — "Didn't we have different
// colours for each bit before?"). Each part of the bar and its legend dot share one colour, no two parts share one,
// none is gold (gold is "now"), and the take-home is green.
test('satin pages: Pay\'s share bar gives each part its own colour, never gold, the take-home green', async ({ page }, info) => {
    onPhone(info);
    await page.clock.setFixedTime(new Date(2026, 11, 8, 9, 0));
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    await expect(page.locator('#netDisplay')).toContainText('£');
    const parts = await page.locator('#payBreakBar .pbb-seg').evaluateAll(segs => segs.map(s => {
        const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        const rgb = (/** @type {Element} */ e) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = getComputedStyle(e).backgroundColor; cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(','); };
        const kind = [...s.classList].find(c => c.startsWith('pbb-') && c !== 'pbb-seg') ?? '';
        const dot = document.querySelector(`#payBreakLegend .pbl-dot.${kind}`);
        return { kind, bar: rgb(s), dot: dot ? rgb(dot) : '' };
    }));
    expect(parts.length, 'premise: the bar has its parts').toBeGreaterThan(2);
    for (const p of parts) expect(p.dot, `${p.kind}: its legend dot is its bar's colour`).toBe(p.bar);
    expect(new Set(parts.map(p => p.bar)).size, `one colour per part: ${JSON.stringify(parts)}`).toBe(parts.length);
    const gold = await page.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--accent-gold)'; document.body.append(e);
        const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        cx.fillStyle = getComputedStyle(e).color; e.remove(); cx.fillRect(0, 0, 1, 1); return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3).join(','); });
    for (const p of parts) expect(p.bar, `${p.kind} is never gold`).not.toBe(gold);
    const net = parts.find(p => p.kind === 'pbb-net');
    const [r, g, b] = (net?.bar ?? '0,0,0').split(',').map(Number);
    expect(g, 'the take-home is green').toBeGreaterThan(Math.max(r, b));
});

// ── NOTHING MOVES ONCE IT IS DRAWN (the speed audit, 10 Dec 2026) ─────────────────────────────────────────────
// Measured on a phone-speed CPU (4×): the Satin Calendar's month and header jumped 0.34–0.52 as Satin re-dressed a month
// the page had already painted, and Admin's week jumped 0.55 (both designs) when its many-days panel appeared above it.
// "Poor" is 0.25. The two causes: the dress waited a frame (satin-common.js → watch), and the panel was hidden while
// the week loaded (admin-week-editor.js). Read as the browser's own layout-shift entries; a phone-speed CPU is needed
// to see them, and only Chromium can be slowed, so WebKit skips. The Calendar's jump could not be staged here (it needs a
// phone's network as well as its CPU, experiments/perf/journeys.mjs); its fixes are held by the early-start tests
// (test/satin-early.test.mjs) and the splash tests below, each mutation-checked.
const layoutShift = () => { /** @type {any} */ (window).__shift = 0; new PerformanceObserver(l => { for (const e of /** @type {any[]} */ (l.getEntries())) if (!e.hadRecentInput) /** @type {any} */ (window).__shift += e.value; }).observe({ type: 'layout-shift', buffered: true }); };
/** @param {import('@playwright/test').Page} page */
const phoneCpu = async (page) => { const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); };

test('the Admin week does not jump when it loads: the many-days panel holds its place, inert, until the week is in', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'only Chromium can run at a phone\'s speed (see above)');
    onPhone(info);
    await seedSession(page, ADMIN);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { docsDelayMs: 1500 }); });
    await page.addInitScript(layoutShift);
    await phoneCpu(page);
    await page.goto('/admin.html');
    await expect(page.locator('#weekGrid [role=status]'), 'premise: the week is still loading').toBeVisible();
    await expect(page.locator('#bulkBar'), 'the panel is in its place while the week loads').toBeVisible();
    expect(await page.locator('#bulkBar').evaluate(b => /** @type {HTMLElement} */ (b).inert), 'and cannot be used yet').toBe(true);
    await expect(page.locator('.day-row').first()).toBeVisible();
    expect(await page.locator('#bulkBar').evaluate(b => /** @type {HTMLElement} */ (b).inert), 'usable once the week is in').toBe(false);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => /** @type {any} */ (window).__shift), 'the week stays where it was drawn').toBeLessThan(0.1);
});

// THE CALENDAR'S SPLASH WAITS FOR SATIN'S DRESS, NEVER FOR GOOD (the speed audit, 10 Dec 2026). On a return visit the
// month was drawn before the dress could run and jumped as it was dressed; the Satin splash, up from the first frame,
// now stays until the dress is on (satin-flag.js → afterSatinDressed), at most 3s. Staged with the dress held back.
// Chromium only, as the held-module tests above.
test('satin pages: the Calendar\'s splash waits for Satin\'s dress, and gives up after 3s', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'a held module can only be staged on Chromium (see above)');
    onPhone(info);
    await seedMemberSession(page, 'C. Francisco-Charles');
    await switchOn(page);
    /** @type {() => void} */ let release = () => {};
    const held = new Promise(r => { release = () => r(undefined); });
    await page.route('**/satin-dress-calendar.js', async route => { await held; await route.continue(); });
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('.calendar-day[data-detail-shift-value]').first(), 'premise: the month is drawn').toBeAttached();
    await page.waitForTimeout(600);
    await expect(page.locator('#splash'), 'the splash stays while the dress is on its way').toBeAttached();
    release();
    await expect(page.locator('body')).toHaveAttribute('data-satin-page', 'calendar');
    await expect(page.locator('#splash'), 'and goes when it is on').toHaveCount(0);
});

// THE INSTANT COPY IS SEEN ON A SATIN PHONE (owner, 10 Dec 2026: "check that the Calendar's saved snapshot … is still seen
// on a Satin phone"). On a return visit the Calendar draws the member's own stored month at once (#calendarSnapshot) and
// the splash lifts on it; on a Satin device the splash also waits for the dress. With the dress fetched by `import()`
// it came after calendar-app.js had run, and the splash outlasted the copy: seen on 0 of 7 return visits
// (satin-boot-calendar.js has the measurements). This pins what the member sees: the splash lifts while the copy is on
// screen, already dressed, a frame or so after it is drawn. What it CANNOT do is fail on the cause: on this suite's local
// server the `import()` is answered in time and both ways pass (mutation-checked, 10 Dec 2026). The cause is held by
// test/satin-early.test.mjs (each starter imports its dress statically), and the timing by experiments/perf/journeys.mjs
// on a 4G profile, where the copy was seen on 0 of 7 return visits.
test('satin pages: the Calendar\'s instant copy is seen on a Satin phone — the splash lifts on it, dressed, heading and days', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'only Chromium can run at a phone\'s speed (see above)');
    onPhone(info);
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    await seedSession(page, ADMIN);
    await switchOn(page);
    // Their own copy of this month, and an identity that takes a while to confirm, so the copy stays up.
    await page.addInitScript(([m, mk]) => {
        if (!sessionStorage.getItem('__e2e_snap')) {
            sessionStorage.setItem('__e2e_snap', '1');
            localStorage.setItem('myb_cal_snapshot', JSON.stringify({ v: 1, member: m, months: { [mk]: { savedAt: Date.now(), days: {} } } }));
        }
        const w = /** @type {any} */ (window);
        w.__E2E = Object.assign(w.__E2E || {}, { authUser: true, authRestoreDelayMs: 4000 });
        w.__t = {};
        new MutationObserver(() => {
            const t = w.__t;
            if (t.snap === undefined && document.getElementById('calendarSnapshot')) t.snap = performance.now();
            if (t.snap !== undefined && t.splash === undefined && document.readyState !== 'loading' && !document.getElementById('splash')) {
                t.splash = performance.now();
                t.copyUp = !!document.getElementById('calendarSnapshot');
                t.dressed = document.body.dataset.satinPage === 'calendar';
                // THE COPY ITSELF, not only the page's flag: the flag was set while the copy stayed undressed, its title
                // broken over two lines and every day without its shift (owner, pull-to-refresh on a Samsung, 11 Dec 2026).
                // Read as the first frame without the splash is shown: the splash goes in one animation-frame step and
                // the copy is dressed in another of the same frame, so a task queued now runs once that frame is drawn.
                setTimeout(() => {
                    const copy = document.getElementById('calendarSnapshot');
                    const prev = copy?.querySelector('.calendar-header > .sp-ghost[data-slot="prev"]');
                    t.heading = !!copy?.querySelector('.calendar-header > .sp-title .sp-sub .week-info');
                    t.round = prev ? getComputedStyle(prev).borderRadius : 'none';
                    t.badges = copy?.querySelectorAll('.calendar-day:not(.other-month) .shift-badge').length ?? 0;
                    t.bodies = copy?.querySelectorAll('.calendar-day:not(.other-month) > .sf-body').length ?? 0;
                    t.name = copy?.querySelector('.sp-ghost[data-slot="name"] .fieldpick-face')?.textContent ?? '';
                }, 0);
            }
        }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-satin-page'] });
    }, [ADMIN, month]);
    await phoneCpu(page);
    await page.goto('/');
    await expect(page.locator('#calendarSnapshot'), 'premise: the copy is drawn').toBeAttached();
    await expect(page.locator('#splash')).toHaveCount(0);
    await page.waitForFunction(() => /** @type {any} */ (window).__t.name !== undefined);
    const t = await page.evaluate(() => /** @type {any} */ (window).__t);
    expect(t.copyUp, 'the splash lifts while the copy is still on screen').toBe(true);
    expect(t.dressed, 'and the copy is already in Satin when it does').toBe(true);
    expect(t.heading, 'its heading in Satin\'s shape: the title, then the name and the weeks beneath').toBe(true);
    expect(t.round, 'its arrows Satin\'s round buttons, not today\'s grey boxes').toBe('50%');
    expect(t.badges, 'premise: the copy has days with shifts').toBeGreaterThan(0);
    expect(t.bodies, 'every day with its shift written in Satin\'s layout').toBe(t.badges);
    expect(t.name, 'the name is whose month it is, not "Choose your name"').toBe(ADMIN);
    expect(t.splash - t.snap, 'within a frame or two of the copy being drawn').toBeLessThan(250);
});

test('satin pages: the Calendar\'s splash never waits more than 3s for a dress that does not come', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'a held module can only be staged on Chromium (see above)');
    onPhone(info);
    await seedMemberSession(page, 'C. Francisco-Charles');
    await switchOn(page);
    await page.route('**/satin-dress-calendar.js', () => new Promise(() => {}));   // never comes
    await page.goto('/', { waitUntil: 'commit' });
    await expect(page.locator('.calendar-day[data-detail-shift-value]').first()).toBeAttached();
    await expect(page.locator('#splash'), 'today\'s Calendar, not a splash for ever').toHaveCount(0, { timeout: 4500 });
});

// THE ERROR LOG IN SATIN (v28.79; owner, 11 Dec 2026: "It still looks like the legacy design"). One row a fault: the
// page's tile in its menu colour, the message in the body's ink (red says "destroys" in Satin, and every row is an
// error), and — the fault the first draft had — an open Details whose stack's long lines widened the row past a
// phone's edge. Measured at 390px with the stack open.
test('satin pages: the Error Log draws one row a fault — the page\'s tile, the message in ink, and an open stack inside the card', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await switchOn(page);
    await stubPerfReads(page);
    await stubUsageReads(page);
    const now = Date.now();
    await page.addInitScript((rows) => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true, docs: rows }; }, [
        { id: 'a1', memberName: 'A. Hared', page: 'admin.html', appVersion: '28.79', resolved: false, timestamp: now - 60_000,
          message: "Cannot read properties of undefined (reading 'week')",
          stack: `TypeError: Cannot read properties of undefined (reading 'week') ${'x'.repeat(160)}\n    at renderWeek (admin-week.js:212:31)`,
          userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)' },
        { id: 'a2', memberName: 'G. Miller', page: 'admin.html', appVersion: '28.79', resolved: false, timestamp: now - 120_000,
          message: "Cannot read properties of undefined (reading 'week')", stack: '', userAgent: 'Mozilla/5.0 (Linux; Android 14)' },
    ]);
    await seedSession(page, ADMIN);
    await page.goto('/operations.html#error-log');
    await expect(page.locator('body')).toHaveClass(/satinops/);
    const row = page.locator('.error-row').first();
    await expect(page.locator('.error-row')).toHaveCount(1);
    await expect(row.locator('.error-tile')).toBeVisible();
    await expect(row.locator('.error-tile')).toHaveText('📝');
    await expect(row.locator('.error-chip--seen')).toHaveText('Seen 2 times · 2 people');
    const ink = await row.locator('.error-msg').evaluate(el => {
        const probe = document.createElement('span'); probe.style.color = 'var(--text-dark)'; document.body.append(probe);
        const want = getComputedStyle(probe).color; probe.remove();
        return { got: getComputedStyle(el).color, want };
    });
    expect(ink.got, 'the message is the body\'s ink, not the error red').toBe(ink.want);
    // The tile hangs in its own column: the message starts to its right, not under it.
    const [tile, msg] = await Promise.all([row.locator('.error-tile').boundingBox(), row.locator('.error-msg').boundingBox()]);
    expect(msg.x, 'the message sits beside the tile').toBeGreaterThan(tile.x + tile.width);
    await row.locator('.error-stack-details > summary').click();
    await expect(row.locator('.error-stack')).toBeVisible();
    // Against the SCREEN, not the card: the card widened with the row, so "inside its card" held while both ran off
    // the phone's edge (the first version of this test passed with the fault in place — mutation-checked).
    const fit = await page.evaluate(() => {
        const r = /** @type {HTMLElement} */ (document.querySelector('.error-row'));
        const right = r.getBoundingClientRect().right;
        const widest = Math.max(...[...r.querySelectorAll('*')].map(el => el.getBoundingClientRect().right));
        return { row: right, widest, vw: document.documentElement.clientWidth };
    });
    expect(fit.row, 'an open stack keeps the row on the screen').toBeLessThanOrEqual(fit.vw);
    expect(fit.widest, 'and nothing in the row reaches past its edge').toBeLessThanOrEqual(fit.row + 0.5);
});

// THE REPORTS SAY WHERE THEY STAND, FOLDED (v28.81; owner, 11 Dec 2026: "None of the cards in operations have been
// redesigned in satin"). Usage and App Speed already read at page start, so their folded rows carry a chip as the
// uploads' do: this month's member-devices, and this month's "Usable" quick share, green when its verdict is good. Each
// is stubbed alone — the two fixtures patch the same module, and a second route would replace the first.
test('satin pages: Usage says this month\'s figure on its folded row', async ({ page }) => {
    await switchOn(page);
    await stubUsageReads(page);
    await seedSession(page, ADMIN);
    await page.goto('/operations.html');
    await expect(page.locator('body')).toHaveClass(/satinops/);
    await expect(page.locator('#usageStatusChip')).toHaveText('31 this month');
    await expect(page.locator('#usageBody')).not.toHaveClass(/\bopen\b/);
});

test('satin pages: App Speed says this month\'s Usable quick share on its folded row, in its verdict\'s tone', async ({ page }) => {
    await switchOn(page);
    await stubPerfReads(page);
    await seedSession(page, ADMIN);
    await page.goto('/operations.html');
    const chip = page.locator('#pageSpeedStatusChip');
    await expect(chip).toHaveText(/^\d+% quick$/);
    // The fixture's Usable is under half quick: neither green (good) nor orange (slow) — a plain fact.
    await expect(chip).not.toHaveClass(/ops-chip--ok|ops-chip--warn/);
});

test('satin pages: an App Speed month with no Usable timings leaves its chip blank — a chip is never a guess', async ({ page }) => {
    await switchOn(page);
    await stubPerfReads(page, { thisMonth: {} });
    await seedSession(page, ADMIN);
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedContent')).toContainText('Signing in');
    await expect(page.locator('#pageSpeedStatusChip')).toHaveText('');
    await expect(page.locator('#pageSpeedStatusChip')).toBeHidden();
});

test('today\'s design keeps the reports\' folded rows as they were — no chip', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('myb_satin_calendar', '0'));
    await stubUsageReads(page);
    await seedSession(page, ADMIN);
    await page.goto('/operations.html');
    await expect(page.locator('#usageContent')).toContainText('this month');
    await expect(page.locator('#usageStatusChip')).toHaveText('');
});

// PRINT'S HINT IS THE ROW'S SECOND LINE (owner, 11 Dec 2026, from a phone: "Why the white space between print calendar and the
// lighter words below it?"): it sat under the whole row, a tile's height below its title. Now it sits straight under the
// title, beside the tile, and a tap on it still prints. Pay's hint runs to two lines, which push the row taller, never over
// its title.
for (const [url, ready] of /** @type {const} */ ([['/index.html', '.calendar-day'], ['/paycalc.html', '#netDisplay']])) {
    test(`satin pages: About's Print row reads as one item, its hint under its title — ${url}`, async ({ page }) => {
        await page.setViewportSize({ width: 393, height: 851 });
        await seedMemberSession(page);
        await page.addInitScript(() => {
            window.__E2E = Object.assign(window.__E2E || {}, { authUser: true });
            for (const k of ['myb_pc_ytd_notice_2_shown', 'myb_pc_hpp_notice_2526_shown', 'myb_pc_ns_migrated', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
        });
        await switchOn(page);
        await page.goto(url);
        await expect(page.locator(ready).first()).toBeVisible();
        await expect(page.locator('body')).toHaveClass(/satin/);
        await page.locator('#navMenuBtn').click();
        await page.locator('#navPanelBrand').click();
        await expect(page.locator('#lightboxPrintHint')).toBeVisible();
        await page.waitForTimeout(400);   // the open transition
        const g = await page.evaluate(() => {
            const btn = /** @type {HTMLElement} */ (document.getElementById('lightboxPrintBtn'));
            const hint = /** @type {HTMLElement} */ (document.getElementById('lightboxPrintHint'));
            const tile = /** @type {HTMLElement} */ (btn.querySelector('span[aria-hidden="true"]'));
            const range = document.createRange();
            range.selectNodeContents(btn);
            const words = [...range.getClientRects()].filter(r => r.left > tile.getBoundingClientRect().right).sort((a, b) => a.top - b.top);
            const title = words[0], h = hint.getBoundingClientRect(), b = btn.getBoundingClientRect();
            return { gap: Math.round(h.top - title.bottom), alignedLeft: Math.abs(h.left - title.left) <= 2, insideRow: h.bottom <= b.bottom + 1 };
        });
        expect(g.gap, 'the hint sits straight under its title').toBeGreaterThanOrEqual(-1);
        expect(g.gap, 'not a tile\'s height below it').toBeLessThanOrEqual(8);
        expect({ alignedLeft: g.alignedLeft, insideRow: g.insideRow }, 'beside the tile, inside the row').toEqual({ alignedLeft: true, insideRow: true });
        await page.evaluate(() => { /** @type {any} */ (window).__p = 0; window.print = () => { /** @type {any} */ (window).__p++; }; });
        // A finger on the hint's words, at the screen's coordinates: the hint lets the tap through to the button under it.
        const hb = /** @type {{x:number,y:number,width:number,height:number}} */ (await page.locator('#lightboxPrintHint').boundingBox());
        await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__p), { message: 'a tap on the hint prints' }).toBe(1);
    });
}

// ── THE REVIEW OF 11 DEC 2026 (owner: "some of the pay cards such as year to date have not been redesigned in satin … Fix
// any of those issues from a review that should be done") ────────────────────────────────────────────────────────────
test('satin pages: every Pay section leads with its tile, Year to Date\'s in its status — the third card page so', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await seedMemberSession(page, 'C. Francisco-Charles');
    await switchOn(page);
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    const tile = (/** @type {string} */ card) => page.locator(`#${card} .card-header h2 > span[aria-hidden="true"]`);
    for (const card of ['settingsCard', 'hoursCard', 'payslipCard', 'hppCard', 'backPayCard', 'decimalConverterCard', 'payTransferCard']) {
        const box = await tile(card).boundingBox();
        expect(box?.width, `${card}'s emoji is a 28px tile`).toBe(28);
        expect(await tile(card).evaluate(e => getComputedStyle(e).borderRadius), `${card}'s tile corner`).toBe('10px');
    }
    // Year to Date's tile says what its chip says: "not in use" the warning's orange, "in use" the good-news green.
    const navy = await tile('hppCard').evaluate(e => getComputedStyle(e).backgroundColor);
    await page.locator('#payslipCardToggle').click();
    await page.locator('#ytdPay').fill('29600');
    await page.locator('#ytdTax').fill('4100');
    const src = await page.locator('#ytdSrcSelect option').evaluateAll(o => o.map(x => /** @type {HTMLOptionElement} */ (x).value).filter(Boolean));
    await page.selectOption('#ytdSrcSelect', src[src.length - 1]);
    await page.locator('#ytdPay').blur();
    await expect(page.locator('#ytdStatusChip')).toHaveText(/not in use/);
    const orange = await tile('payslipCard').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(orange, 'a status the chip calls "not in use" is not the navy of a section with none').not.toBe(navy);
    await page.evaluate(() => { const c = /** @type {HTMLElement} */ (document.getElementById('ytdStatusChip')); c.textContent = '✓ in use'; c.classList.add('ytd-status-chip--live'); });
    const green = await tile('payslipCard').evaluate(e => getComputedStyle(e).backgroundColor);
    expect(green, '"in use" is a third colour, the good-news green').not.toBe(orange);
    expect(green).not.toBe(navy);
    // The two totals and "From which payslip?" are one tile, and its labels the one field label, not a navy heading.
    const fields = await page.locator('#payslipCardBody > .field').first().evaluate(e => getComputedStyle(e).backgroundColor);
    expect(fields, 'the payslip\'s Year to Date box is a tile').not.toBe('rgba(0, 0, 0, 0)');
    await expect(page.locator('#ytdPayLabel')).toHaveCSS('font-size', '13px');
    await expect(page.locator('#ytdPayLabel')).toHaveCSS('font-weight', '600');
});

test('satin pages: nothing under 11px on a phone — the Link Designer\'s marks and Pay\'s calendar days', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 393, height: 851 });
    await seedSession(page, ADMIN);
    await seedDesigns(page);
    await switchOn(page);
    await page.goto('/link-designer.html');
    await expect(page.locator('body')).toHaveClass(/satinlinks/);
    await expect(page.locator('.shift-cell-btn').first()).toBeVisible();
    await page.evaluate(() => { for (const b of document.querySelectorAll('main [aria-expanded="false"]')) if (b.checkVisibility() && !/help|\?/i.test(b.getAttribute('aria-label') || '')) /** @type {HTMLElement} */ (b).click(); });
    await page.waitForTimeout(600);
    const small = async () => (await page.evaluate(typeCensus)).text.filter(r => r.size > 0 && r.size < 11).map(r => `${r.size}px ${r.el}: ${r.text}`);
    expect(await small(), 'the designer\'s chips, captions, cover counts and heat map').toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), 'and the page still does not scroll sideways').toBeLessThanOrEqual(393);

    await seedMemberSession(page, 'C. Francisco-Charles');
    await page.goto('/paycalc.html');
    await expect(page.locator('body')).toHaveClass(/satinpay/);
    const show = page.locator('.roster-days-toggle').first();
    await expect(show).toBeVisible();
    await show.click();
    await expect(page.locator('.roster-day-row').first()).toBeVisible();
    expect((await small()).filter(s => /roster-day/.test(s)), 'Show days lists each day at a list\'s size').toEqual([]);
});

test('satin pages: at larger text the Calendar\'s name wraps where every page\'s does, not sooner', async ({ page }, info) => {
    onPhone(info);
    await page.setViewportSize({ width: 393, height: 851 });
    await seedCalendarMember(page, 'C. Francisco-Charles');
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/index.html');
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    await expect(page.locator('.header .sp-name')).toBeVisible();
    await scaleText(page, 1.6);
    // 1.6×: the name fits on one line on the sub-pages; the Calendar kept an empty right-hand box that took 12px of the
    // name's room, so its name alone broke onto two lines and its header jumped taller.
    const lines = await page.locator('.header .sp-name').evaluate(e => {
        const w = [...e.children].map(c => c.getBoundingClientRect().top);
        return new Set(w.map(Math.round)).size;
    });
    expect(lines, 'Marylebone Roster on one line at 1.6×, as on Pay').toBe(1);
});

test('satin pages: on a computer the month\'s arrows and the menu answer the pointer', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'hover is a mouse\'s');
    await page.setViewportSize({ width: 1024, height: 800 });
    await seedCalendarMember(page, 'C. Francisco-Charles');
    await suppressCalendarNotices(page);
    await switchOn(page);
    await page.goto('/index.html');
    await expect(page.locator('body')).toHaveClass(/satinpage/);
    for (const sel of ['#nextMonth', '#navMenuBtn']) {
        const el = page.locator(sel);
        await expect(el).toBeVisible();
        const rest = await el.evaluate(e => getComputedStyle(e).backgroundColor);
        await el.hover();
        await expect.poll(() => el.evaluate(e => getComputedStyle(e).backgroundColor), `${sel} changes under the pointer`).not.toBe(rest);
        await page.mouse.move(0, 0);
    }
});

// ── SETTINGS' SECTIONS INSIDE (owner, 11 Dec 2026: "Turn the prototypes into reality") ───────────────────────────────
test('satin pages: Settings draws its insides as Satin does — a note tile, one email field, the password on one tile, a chip a notification', async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await seedMemberSession(page, 'G. Miller');
    await switchOn(page);
    await page.goto('/settings.html');
    await expect(page.locator('body')).toHaveClass(/satinsettings/);
    // Open every folded section by its control (card-collapse.js puts `aria-expanded` on the open/close inside the header,
    // not on the header). On an iPhone in Safari notifications wait for the Home Screen app, so that section is not a
    // to-do and stays folded until opened — the header-level selector matched nothing and only Android's to-do opened it.
    await page.evaluate(() => { for (const t of document.querySelectorAll('.card-header-toggle [aria-expanded="false"]')) /** @type {HTMLElement} */ (t).click(); });
    await expect(page.locator('#notifBody')).toBeVisible();
    // The explainer is a note tile.
    expect(await page.locator('#contactBody .card-explainer').evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    // The email box is ONE field: the row wears the edge, the input and the domain none.
    const row = await page.locator('.contact-email-row').evaluate(r => ({ row: getComputedStyle(r).borderTopWidth, input: getComputedStyle(/** @type {Element} */ (r.querySelector('input'))).borderTopWidth,
        domainBg: getComputedStyle(/** @type {Element} */ (r.querySelector('.contact-email-domain'))).backgroundColor }));
    expect(row).toEqual({ row: '2px', input: '0px', domainBg: 'rgba(0, 0, 0, 0)' });
    // The password's three fields and Show passwords are on one tile; Set password is under it.
    const tile = page.locator('#pwForm .pw-tile');
    await expect(tile.locator('input[type="password"]')).toHaveCount(3);
    await expect(tile.locator('#pwShowAll')).toHaveCount(1);
    await expect(tile.locator('#pwSaveBtn')).toHaveCount(0);
    expect(await tile.evaluate(e => getComputedStyle(e).backgroundColor)).not.toBe('rgba(0, 0, 0, 0)');
    // A chip a notification kind: its emoji and name drawn, the span's own words still there for a screen reader.
    const chips = await page.locator('#notifKinds .notif-kind:not([hidden])').evaluateAll(els => els.map(e => ({
        drawn: getComputedStyle(e, '::before').content, text: (e.textContent ?? '').trim(), h: Math.round(e.getBoundingClientRect().height) })));
    expect(chips.length).toBeGreaterThanOrEqual(4);
    for (const c of chips) {
        expect(c.drawn, `${c.text}: the chip draws its emoji and name`).toContain(c.text.replace(/\s*·$/, ''));
        expect(c.h, `${c.text}: a chip`).toBe(28);
    }
});
