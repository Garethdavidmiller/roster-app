// SATIN ON ANDROID (owner, 9 Dec 2026: "do an iphone audit of the new Satin design, followed by an Android audit").
// The work phone is Android and installing the app on it is the goal (CLAUDE.md → Key rules), and the personal phones
// are mixed. So each Satin page on the two Android shapes that matter — the common Galaxy width (360×740) and a large
// Android (412×915) — read for what an Android phone does that the 375px design width does not: a row too wide for 360,
// Chrome's text-size setting at its largest (×1.3, how Android scales `font-size`), today's marks and dead space, and
// the system Back closing a pop-up rather than leaving the page. Writes out/android/<page>-<w>[-big].png (gitignored).
import { test } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedCalendarMember, suppressCalendarNotices, scaleText, tooWide, stubUsageReads } from '../../e2e/helpers.js';
import { deadSpace } from '../../e2e/satin-space.js';
import { legacyResidue } from '../../e2e/satin-residue.js';
import { mkdirSync } from 'node:fs';

const OUT = new URL('./out/android/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
const UA = 'Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: UA });

const PAGES = [['calendar', '/'], ['admin', '/admin.html'], ['settings', '/settings.html'], ['pay', '/paycalc.html'], ['trains', '/trains.html'],
    ['newlink', '/newlink.html'], ['selector', '/links-selector.html?proposal=LC-26-T10&line=7'], ['operations', '/operations.html'],
    ['linkdesigner', '/link-designer.html'], ['guide', '/railcard-guide.html']];
const only = process.env.PG?.split(',');

for (const [w, h] of [[360, 740], [412, 915]]) for (const [name, url] of PAGES) {
    if (only && !only.includes(name)) continue;
    test(`android ${name} ${w}`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width: w, height: h });
        await page.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));
        await page.addInitScript(() => {
            for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
                'myb_links_welcome_seen', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
        });
        await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await seedSession(page, ADMIN); await stubUsageReads(page);
        await page.goto(url);
        await page.waitForTimeout(2200);
        const lines = [];
        const wide = await tooWide(page);
        const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (over > 0) lines.push(`  the page scrolls sideways by ${over}px`);
        for (const x of wide) lines.push(`  too wide: ${JSON.stringify(x)}`);
        for (const f of await legacyResidue(page)) lines.push(`  ${f.kind} ${f.box}: ${f.detail}`);
        for (const f of await deadSpace(page)) lines.push(`  ${f.kind} ${f.box}: ${f.detail}`);
        await page.screenshot({ path: `${OUT}${name}-${w}.png` });
        // Back: open the menu, press the system Back — the menu closes and the page stays.
        const hasMenu = await page.locator('#navMenuBtn').isVisible().catch(() => false);
        if (hasMenu) await page.locator('#navMenuBtn').click();
        await page.waitForTimeout(500);
        const before = page.url();
        if (hasMenu) await page.goBack().catch(() => {});
        await page.waitForTimeout(700);
        const menuOpen = await page.locator('.nav-panel.open, #navPanel.open, .nav-panel[aria-hidden="false"]').count();
        if (page.url().split('#')[0] !== before.split('#')[0]) lines.push(`  Back with the menu open LEFT the page (${page.url()})`);
        else if (menuOpen) lines.push('  Back with the menu open did not close it');
        // Android's largest text.
        await page.goto(url); await page.waitForTimeout(1800);
        await scaleText(page, 1.3); await page.waitForTimeout(400);
        const overBig = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (overBig > 0) lines.push(`  at the largest text the page scrolls sideways by ${overBig}px`);
        for (const x of await tooWide(page)) lines.push(`  at the largest text too wide: ${JSON.stringify(x)}`);
        await page.screenshot({ path: `${OUT}${name}-${w}-big.png` });
        console.log(`ANDROID ${name} ${w}: ${lines.length ? '\n' + lines.join('\n') : 'clear'}`);
    });
}
