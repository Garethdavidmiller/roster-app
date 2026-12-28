// @ts-check
/**
 * LAPTOPS AND TABLETS: faults a whole-app survey found by resizing every state (large-screen review, 23 Dec 2026), each
 * at the size it failed, just below and just above. A document-level overflow check saw none of them: Admin's column was
 * clipped by the page, the dock covered the key by design of a sticky bar, and the account rows only looked wrong.
 */
import { test, expect } from './fixtures.js';
import { seedSession, seedCalendarMember, suppressCalendarNotices, isTouchProject } from './helpers.js';
import { STATES } from './satin-states.js';

test('admin: beside the menu every control of the right-hand column is on the screen, from 1024px up', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'resizes a desktop window');
    await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
    await seedSession(page);
    await page.goto('/admin.html');
    await page.locator('.day-row').first().waitFor();
    await page.evaluate(() => { for (const id of ['alChevron', 'sickChevron', 'overridesChevron']) document.getElementById(id)?.click(); });
    for (const width of [1024, 1199, 1200, 1201, 1240, 1280, 1296, 1366]) {
        await page.setViewportSize({ width, height: 720 });
        const seen = await page.evaluate(() => {
            const sheet = /** @type {Element} */ (document.querySelector('main.container')).getBoundingClientRect();
            const all = [...document.querySelectorAll('.col-side :is(button, input, .collapse-chevron, .rp-day), .col-main :is(button, .shift-badge)')]
                .map(el => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0);
            return { count: all.length, off: all.filter(({ r }) => r.right > Math.min(sheet.right, innerWidth) + 0.5 || r.left < sheet.left - 0.5)
                .map(({ el, r }) => `${el.id || el.className} ends at ${Math.round(r.right)}`),
                overlap: /** @type {Element} */ (document.querySelector('.col-main')).getBoundingClientRect().right
                    > /** @type {Element} */ (document.querySelector('.col-side')).getBoundingClientRect().left };
        });
        expect(seen.count, `${width}: premise — both cards' calendars are drawn`).toBeGreaterThan(80);
        expect(seen.off, `${width}px`).toEqual([]);
        expect(seen.overlap, `${width}px: the two columns do not touch`).toBe(false);
    }
});

test('calendar: on an iPad Air held sideways a six-week month shows its last week and its key above the five buttons', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-06T09:00:00Z'));   // January 2027 takes six rows
    await seedCalendarMember(page);
    await suppressCalendarNotices(page);
    for (const [width, height] of [[1180, 820], [1024, 800], [1199, 899]]) {
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await page.locator('.calendar-day:not(.other-month)').first().waitFor();
        const m = await page.evaluate(() => ({
            rows: new Set([...document.querySelectorAll('.calendar-day')].map(d => Math.round(d.getBoundingClientRect().top))).size,
            key: Math.max(...[...document.querySelectorAll('.legend-item')].map(d => d.getBoundingClientRect().bottom)),
            dock: /** @type {Element} */ (document.querySelector('.sp-bar')).getBoundingClientRect().top,
        }));
        expect(m.rows, 'premise: six weeks').toBe(6);
        expect(m.key, `${width}×${height}: the key ends above the buttons on arrival`).toBeLessThanOrEqual(m.dock);
    }
});

test('calendar: the dock keeps its rounded shape on a window under 500px tall (a tablet with its keyboard up)', async ({ page }) => {
    await seedCalendarMember(page);
    await suppressCalendarNotices(page);
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.goto('/');
    await page.locator('.calendar-day:not(.other-month)').first().waitFor();
    const look = () => page.locator('.sp-bar').evaluate(b => { const s = getComputedStyle(b); return [s.borderRadius, s.borderTopWidth, s.boxShadow]; });
    const tall = await look();
    expect(parseFloat(tall[0]), 'premise: it has a rounded shape to keep').toBeGreaterThan(8);
    await page.setViewportSize({ width: 1180, height: 420 });
    expect(await look()).toEqual(tall);
});

test('sign-in: a short wide window (a laptop at 150% zoom, a phone on its side) keeps the card, not a window-wide form', async ({ page }) => {
    for (const [file, width, height] of /** @type {Array<[string, number, number]>} */ ([['/', 853, 480], ['/operations.html', 853, 480], ['/admin.html', 853, 480], ['/paycalc.html', 853, 480], ['/settings.html', 853, 480], ['/admin.html', 640, 400], ['/paycalc.html', 1180, 420]])) {
        await page.setViewportSize({ width, height });
        await page.goto(file);
        const card = page.locator('#loginCard:visible, .cal-lock-card:visible').first();
        await expect(card).toBeVisible();
        const box = /** @type {{ x: number, width: number }} */ (await card.boundingBox());
        expect(box.width, `${file} at ${width}×${height}`).toBeLessThanOrEqual(600);
        expect(Math.abs(box.x + box.width / 2 - width / 2), `${file}: centred`).toBeLessThan(12);
        // At 150% on a small laptop the act is on the first screen: Grade and Your name share a line for it (shared-login.css).
        if (height === 480) await expect(card.locator('button', { hasText: 'Sign in' }).first()).toBeInViewport({ ratio: 0.9 });
    }
});

// ── THE LAPTOP AND DESKTOP AUDIT (27 Dec 2026), at the windows people have: 1366×641 is Chrome on a 1366×768 laptop ─────
test('a computer: the scroll bar\'s room is always kept, so nothing moves sideways when one comes or goes', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    const kept = () => page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter);
    await page.setViewportSize({ width: 1366, height: 641 });
    await STATES['ops-signin'](page);
    expect(await kept(), 'the sign-in card scrolls itself, at the window\'s edge').toBe('auto');
    await STATES['calendar-month'](page);
    expect(await kept()).toBe('stable');
    // …and a five-week month with its buttons fits that window: half a pixel over, it had a scroll bar that scrolled nothing.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), 'the month runs past the window').toBe(0);
    // An empty Huddle is a short pop-up: in the middle, as every other, not at the window's foot.
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewer.open')).toBeVisible();
    await expect.poll(async () => {
        const [head, body] = await Promise.all(['Header', 'Body'].map(p => page.locator(`#huddleViewer${p}`).boundingBox()));
        return Math.abs(((head?.y ?? 0) + (body?.y ?? 0) + (body?.height ?? 0)) / 2 - 641 / 2);
    }, 'the Huddle\'s message is not in the middle').toBeLessThan(24);
});

test('a computer: the menu\'s longest name keeps one line beside "You are here", with room for the menu\'s own scroll bar', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.setViewportSize({ width: 1920, height: 945 });
    await STATES['selector-month'](page);
    const spare = await page.locator('.nav-panel-pill--current').evaluate(p => {
        const words = document.createRange(), name = [...p.querySelectorAll('*'), p].find(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim() === 'Links Selector'));
        words.selectNodeContents(/** @type {Element} */ (name));
        return (name?.getBoundingClientRect().width ?? 0) - words.getBoundingClientRect().width;
    });
    expect(spare, 'the 10px a Windows scroll bar takes would wrap it').toBeGreaterThan(11);
});

test('pay: on half a computer\'s screen the total\'s words stand on the cards\' edges, not the window\'s', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    for (const width of [722, 768, 960, 1023]) {
        await page.setViewportSize({ width, height: 900 });
        if (width === 722) await STATES.pay(page);
        const [bar, card] = await page.evaluate(() => ['#stickyTotal', '#settingsCard'].map((s, i) => { const e = /** @type {Element} */ (document.querySelector(s)), r = e.getBoundingClientRect(), c = getComputedStyle(e);
            return [r.left + (i ? 0 : parseFloat(c.paddingLeft)), r.right - (i ? 0 : parseFloat(c.paddingRight))]; }));
        for (const i of [0, 1]) expect(Math.abs(bar[i] - card[i]), `${width}px: ${i ? 'right' : 'left'}`).toBeLessThanOrEqual(1);
    }
});

// A station PC is left on: Admin's Today and "This week", and Pay's "This pay period", were yesterday's until a reload.
test('a page left open past midnight moves to the new day by itself', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'once is enough: the clock is not the screen\'s');
    await page.clock.install({ time: new Date('2026-12-12T23:59:00') });   // a Saturday: the roster's week ends tonight
    await seedSession(page);
    await page.goto('/admin.html');
    await expect(page.locator('.day-row.today')).toHaveAttribute('data-date', '2026-12-12');
    await expect(page.locator('#weekNavLabel')).toHaveClass(/is-current-week/);
    await page.clock.runFor(62_000);
    await expect(page.locator('#weekNavLabel')).not.toHaveClass(/is-current-week/);
    await expect(page.locator('.day-row.today')).toHaveCount(0);

    await page.clock.setSystemTime(new Date('2026-12-18T10:00:00'));   // payday morning: it is this payslip until noon
    await page.goto('/paycalc.html');
    await expect(page.locator('#periodSelectTrigger')).toContainText('18 Dec');
    await page.clock.fastForward('14:02:00');
    await expect(page.locator('#todayPeriodBtn'), 'the next payslip is "this pay period" now').toBeVisible();
    expect(await page.locator('#periodSelect option', { hasText: '●' }).allTextContents()).toEqual([expect.stringContaining('15 January 2027')]);
});

// ── THE LAPTOP AND DESKTOP AUDIT (28 Dec 2026): each fault at the size a colleague met it, 1280 × 650 above all ──
const LAPTOP = { width: 1280, height: 650 };
/** @param {import('@playwright/test').Page} page @param {string} sel */
const boxOf = (page, sel) => page.locator(sel).first().evaluate(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, mid: (r.left + r.right) / 2 }; });

test('admin: a day ticked on a short laptop stays on the screen when the panel opens above it, and so does what its type asks for', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.setViewportSize(LAPTOP);
    // Every measurement comes late, as on a slow Safari: what is brought into view may not wait for one.
    await page.addInitScript(() => { const Real = window.ResizeObserver; window.ResizeObserver = class extends Real { constructor(/** @type {ResizeObserverCallback} */ cb) { super((es, o) => { setTimeout(() => cb(es, o), 400); }); } }; });
    await STATES['admin-week'](page);
    const row = '.day-row[data-date="2026-12-10"]';
    await page.locator(row).evaluate(el => el.scrollIntoView({ block: 'nearest' }));
    expect((await boxOf(page, row)).bottom, 'premise: Thursday starts on the screen').toBeLessThanOrEqual(LAPTOP.height);
    await page.locator(`${row} .day-cb`).click();
    await expect(page.locator('#bulkBar'), 'premise: the tick opened the panel').not.toHaveClass(/sp-folded/);
    await expect.poll(async () => { const b = await boxOf(page, row); return b.top >= 0 && b.bottom <= LAPTOP.height; }, 'the ticked day left the screen').toBe(true);
    for (const type of ['shift', 'other']) {
        await page.locator(`${row} .type-pill-btn[data-type="${type}"]`).click();
        await expect.poll(async () => (await boxOf(page, row)).bottom - (await boxOf(page, '#stagedBar')).top, `${type}: what it asks for is under the Unsaved bar`).toBeLessThanOrEqual(0);
    }
});

test('admin: Save pressed from the keyboard hands the keyboard to the receipt, never to the top of the page, with Undo a few Tabs on', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.setViewportSize(LAPTOP);
    await STATES['admin-week'](page);
    const row = page.locator('.day-row[data-date="2026-12-10"]');
    await row.locator('.day-cb').click();
    await row.locator('.type-pill-btn[data-type="annual_leave"]').click();
    await page.locator('#saveBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#formFeedback')).toContainText('1 change saved');
    await expect(page.locator('#formFeedback')).toBeFocused();
    // …and its Undo is a few Tabs on: it was 27, through the whole of the menu (28 Dec 2026).
    for (let tabs = 0; tabs < 8 && !await page.evaluate(() => !!document.activeElement?.matches('.toast-act')); tabs++) await page.keyboard.press('Tab');
    await expect(page.locator('.toast-act')).toBeFocused();
});

test('admin: beside the menu, the notes that float at the window\'s foot stand in the middle of the page', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    for (const width of [1280, 1920]) {
        await page.setViewportSize({ width, height: 650 });
        await STATES['admin-week'](page);
        const mid = (await boxOf(page, 'main.container')).mid;
        for (const id of ['saveToast', 'slowSaveNotice']) {
            const at = await page.evaluate(i => { let el = document.getElementById(i); if (!el) { el = document.createElement('div'); el.id = i; document.body.append(el); }
                el.hidden = false; el.textContent = '1 change saved for Q. Example'; const r = el.getBoundingClientRect(); return (r.left + r.right) / 2; }, id);
            expect(Math.abs(at - mid), `${width}px: #${id} is centred on the window, not the page`).toBeLessThanOrEqual(8);
        }
    }
});

test('operations: the column a job is done in is the wide one at every desktop width', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.setViewportSize({ width: 1200, height: 650 });
    await STATES['ops-account-open'](page);
    for (const width of [1024, 1199, 1200, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 650 });
        const publish = await boxOf(page, '#huddleUploadCard'), work = await boxOf(page, '#accountStatusCard');
        expect(work.width / publish.width, `${width}px`).toBeGreaterThan(1.4);
        expect(publish.width, `${width}px: and the upload cards keep the room they need`).toBeGreaterThanOrEqual(265);
    }
});

test('sign-in: beside another window the card starts below the app\'s name bar, with nothing of it covered', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    for (const size of [{ width: 960, height: 560 }, { width: 1024, height: 520 }]) {
        await page.setViewportSize(size);
        await STATES['admin-signin'](page);
        const covered = () => page.evaluate(() => { const head = document.querySelector('.app-header')?.getBoundingClientRect(), box = document.querySelector('#loginOverlay')?.getBoundingClientRect(); return head && box && head.height > 1 ? head.bottom - box.top : null; });
        expect(await covered(), `${size.width}: premise — the name bar and the sign-in are both drawn`).not.toBeNull();
        expect(await covered(), `${size.width}: the sign-in scrolls under the name bar`).toBeLessThanOrEqual(0);
    }
});

test('the reading measure holds beside another window, where the page is one column, not only from 1024px', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.setViewportSize({ width: 960, height: 720 });
    for (const [state, words] of /** @type {[string, string[]][]} */ ([
        ['pay', ['.disclaimer-text', '.roster-card-note']], ['settings-all-open', ['#contactBody .card-explainer', '#passwordBody .card-explainer']],
        ['newlink', ['.nl-lead', '.nl-gist']], ['guide-railcard', ['main p']], ['guide-rangers', ['main p']],
    ])) {
        await STATES[state](page);
        // The most characters on any one line, counted from where each line really broke.
        const long = await page.evaluate(sels => sels.flatMap(sel => [...document.querySelectorAll(sel)]).filter(el => el.getClientRects().length).map(el => {
            const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange(), lines = new Map();
            for (let n = walk.nextNode(); n; n = walk.nextNode()) for (let i = 0; i < (n.nodeValue ?? '').length; i++) { range.setStart(n, i); range.setEnd(n, i + 1); const r = range.getBoundingClientRect(); if (r.width) lines.set(Math.round(r.bottom / 6), (lines.get(Math.round(r.bottom / 6)) ?? 0) + 1); }
            return { chars: Math.max(0, ...lines.values()), words: (el.textContent ?? '').trim().slice(0, 40) };
        }), words);
        expect(long.length, `${state}: premise — the words are on the page`).toBeGreaterThan(0);
        expect(long.filter(l => l.chars > 100), state).toEqual([]);
    }
});

test('a computer: the menu keeps its scroll to itself, the line picker is level with the views, and a message pop-up is a message\'s width', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a desktop window');
    await page.setViewportSize(LAPTOP);
    await STATES['selector-month'](page);
    expect(await page.locator('.nav-panel-body').evaluate(el => getComputedStyle(el).overscrollBehaviorY), 'wheeled past its end, the menu moves the page').toBe('contain');
    expect(Math.abs((await boxOf(page, '.sp-choice')).top - (await boxOf(page, '.sp-selbar--inpage')).top), 'the line picker and the views beside it are not level').toBeLessThanOrEqual(1);
    await STATES['calendar-month'](page);
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewer.open')).toBeVisible();
    expect((await boxOf(page, '#huddleViewerBody')).width, 'an empty Huddle opened in a document\'s width').toBeLessThanOrEqual(420);
});
