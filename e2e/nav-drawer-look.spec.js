/**
 * nav-drawer-look.spec.js — how the menu is DRAWN, as relations and not colours: one left edge and one column of names, in
 * the drawer and in the rail at an ordinary and a short height; each quiet line on one line; a row that is opening a
 * document keeps its height; and larger text grows a tile with its emoji (the menu's audit, 25 Dec 2026, which found
 * three edges, five lines of seven on two lines, and a row that jumped). What the menu DOES is calendar-drawer-guides.spec.js's.
 */
import { test, expect } from './fixtures.js';
import { seedMemberSession, scaleText, crowdedText, isTouchProject } from './helpers.js';

/** Settings, whose menu shows each document's last known date, with that menu on screen: opened where it is a drawer, standing where it is the rail.
 *  @param {import('@playwright/test').Page} page @param {number} width @param {number} height */
async function menuAt(page, width, height) {
    await page.setViewportSize({ width, height });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { for (const k of ['huddle', 'circular', 'newsletter']) localStorage.setItem(`myb_${k}_latest`, new Date().toISOString().slice(0, 10)); });
    await page.goto('/settings.html');
    await expect(page.locator('#navPanel .nav-panel-pill').first()).toBeAttached();
    if (width < 1200) await page.locator('#navMenuBtn').click();
    await expect.poll(() => page.locator('#navPanel').evaluate(p => p.getBoundingClientRect().left), { message: 'the menu has slid in' }).toBeGreaterThanOrEqual(0);
}

for (const [what, width, height] of /** @type {const} */ ([['the drawer', 390, 844], ['the rail', 1440, 900], ['the rail on a short laptop', 1280, 650]])) {
    test(`menu: ${what} has one left edge, one column of names, and every quiet line on one line`, async ({ page }, info) => {
        test.skip(width >= 1200 && isTouchProject(info), 'a computer\'s rail');
        await menuAt(page, width, height);
        const m = await page.locator('#navPanel').evaluate(panel => {
            const lefts = (/** @type {string} */ sel) => [...panel.querySelectorAll(sel)].filter(e => e.getClientRects().length).map(e => {
                const r = document.createRange(); r.selectNodeContents(e);
                // Words by their own ink, a box by its edge: a heading's button is padded past its word.
                const at = e.matches('.nav-panel-icon, .sp-ico, a > span:first-child, button > span:first-child, input, .nav-panel-avatar') && !e.matches('.nav-panel-guides-heading') ? e : r;
                return { name: (e.textContent || e.className || e.id).trim().slice(0, 24), left: Math.round(at.getBoundingClientRect().left * 2) / 2 };
            });
            const lines = [...panel.querySelectorAll('.nav-link-sub')].filter(e => e.textContent).map(e => ({ words: e.textContent, lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) }));
            return {
                edge: lefts('.nav-panel-icon, .nav-panel-pill > .sp-ico, .nav-panel-link > span:first-child, .nav-panel-section-heading, .nav-panel-guides-heading, #navGuideSearchInput, .nav-panel-avatar'),
                names: lefts('.nav-panel-title, .nav-panel-pill > span:last-child, .nav-link-title, .nav-link-sub:not(:empty)'), lines,
            };
        });
        expect([m.edge.length > 18, m.names.length > 20, m.lines.length > 8], 'premise: every part of the menu was measured').toEqual([true, true, true]);
        expect(m.edge.filter(e => e.left !== m.edge[0].left), `off the left edge, which is ${m.edge[0].left}px`).toEqual([]);
        expect(m.names.filter(e => e.left !== m.names[0].left), `out of the names' column, which is ${m.names[0].left}px`).toEqual([]);
        expect(m.lines.filter(l => l.lines !== 1), 'a quiet line that takes two').toEqual([]);
    });
}

test('menu: a document being opened says so in its date\'s place, and its row does not move', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { docsDelayByQuery: { circulars: 60_000 } }); });
    await menuAt(page, 390, 844);
    const row = page.locator('#navPanel .nav-panel-link--circular');
    // Read in one go: a retried read outlasts the opening, which gives up after eight seconds and hides the whole menu.
    const drawn = () => row.evaluate(r => {
        const text = /** @type {Element} */ (r.querySelector('.nav-link-text')), said = getComputedStyle(text, '::after').content, box = r.getBoundingClientRect();
        return { words: [getComputedStyle(/** @type {Element} */ (text.querySelector('.nav-link-sub'))).display === 'none' ? '' : 'its date', said === 'none' ? '' : said].join(''), top: box.top, height: box.height };
    });
    const before = await drawn();
    expect(before.words, 'premise: the row says its date').toBe('its date');
    await row.click();
    await expect(row).toHaveClass(/\bnav-panel-link--loading\b/);
    expect(await drawn(), 'the row, opening').toEqual({ ...before, words: '"Opening…"' });
});

test('menu: with text at twice its size nothing is cut, and a tile, the bell and the initials grow with what they hold', async ({ page }) => {
    for (const width of [412, 360]) {   // …and the reference phone's, 20px narrower inside: its name read "Marylebon / e Roster"
        await menuAt(page, width, 915);
        await scaleText(page, 2);
        const bad = await page.locator('#navPanel').evaluate(panel => {
            /** @type {string[]} */ const out = [];
            for (const e of panel.querySelectorAll('.sp-ico, .nav-panel-link > span:first-child, #navNotifBell, #navPanelClose, .nav-panel-avatar')) {
                const r = document.createRange(); r.selectNodeContents(e);
                const box = e.getBoundingClientRect(), ink = r.getBoundingClientRect();
                if (box.width && (ink.width > box.width || Math.abs(box.width - box.height) > 1)) out.push(`${(e.textContent ?? '').trim()}: ${Math.round(ink.width)}px in ${Math.round(box.width)}×${Math.round(box.height)}`);
            }
            for (const e of panel.querySelectorAll('.nav-panel-title, .nav-panel-pill, .nav-panel-link, .nav-panel-body')) if (e.scrollWidth > e.clientWidth + 1) out.push(`${(e.textContent ?? '').trim().slice(0, 24)} is wider than its room`);
            // The app's name breaks between its words: each word stands on one line.
            const title = /** @type {Text} */ (panel.querySelector('.nav-panel-title')?.firstChild), at = title.data.indexOf(' ');
            for (const [a, b] of [[0, at], [at + 1, title.length]]) { const r = document.createRange(); r.setStart(title, a); r.setEnd(title, b); if (r.getClientRects().length !== 1) out.push(`"${r}" is broken in two`); }
            return out;
        });
        expect([...bad, ...await crowdedText(page, '#navPanel')], `${width}px`).toEqual([]);
    }
});

// THE READER'S OWN NAME (Dec 2026): two lines and then "…" cut a long surname beside the bell and Sign out, at 360px, at the
// ordinary text size. `scrollWidth` alone cannot see it: a name that wraps is never wider than its room.
test('menu: the reader\'s name stands whole beside the bell and Sign out, and never breaks inside a word', async ({ page }) => {
    for (const k of [1, 2]) {
        await menuAt(page, 360, 780);
        if (k > 1) await scaleText(page, k);
        // At twice the size a surname this long is wider than a whole line of a 360px phone, so it may break; it is never cut.
        const bad = await page.locator('#navPanelMember').evaluate((e, [names, roomFor]) => names.flatMap(n => {
            e.textContent = n;
            const text = /** @type {Text} */ (e.firstChild), surname = document.createRange();
            surname.setStart(text, n.search(/[^ -]+$/)); surname.setEnd(text, n.length);
            const foot = /** @type {Element} */ (e.closest('.nav-panel-footer'));
            return [...(e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1 || foot.scrollWidth > foot.clientWidth + 1 ? [`${n} is cut`] : []),
                ...(surname.toString().length <= roomFor && surname.getClientRects().length > 1 ? [`${n} is broken inside a word`] : [])];
        }), /** @type {[string[], number]} */ ([['A. Example', 'J. Smithson-Example', 'S. Exampleton-Smith', 'C. Featherstonehaugh', 'W. Wolfeschlegelstein'], k > 1 ? 12 : 99]));
        expect(bad, `at ${k}× text`).toEqual([]);
    }
});
