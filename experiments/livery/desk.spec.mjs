// TODAY'S APP ON A COMPUTER (owner, 9 Dec 2026: "write a report about the strengths and weaknesses of the app on desktop
// and laptop from a legacy design viewpoint. Use screenshots for verification. Use this report to then create the app for
// larger screen sizes"). Every page at three widths — a small laptop (1024×768), the common laptop (1366×768) and a desktop
// (1920×1080) — photographed as it opens (out/desk/<page>-<w>.png, the first screen) and whole (-full), and measured: how
// much of the width the content uses, the type sizes on screen, and the space either side. MODE=satin photographs the
// large-screen Satin (v28.63) and reads each page for today's marks and dead space, as the phone's checks do.
import { test } from '../../e2e/fixtures.js';
import { CONFIG, teamMembers } from '../../roster-data.js';
import { seedSession, seedCalendarMember, suppressCalendarNotices, stubUsageReads } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';
import { deadSpace } from '../../e2e/satin-space.js';
import { legacyResidue } from '../../e2e/satin-residue.js';

const OUT = new URL('./out/desk/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
const MODE = process.env.MODE || 'today';
test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 1 });

const SIZES = (process.env.SIZES || '1024x768,1366x768,1920x1080').split(',').map(s => s.split('x').map(Number));
/** @type {Array<[string, string, ((p: import('@playwright/test').Page) => Promise<unknown>)?]>} */
const PAGES = [
    ['calendar', '/'],
    ['team', '/', async p => { await p.locator('#teamViewBtn, [data-view="team"], .bnav-team').first().click(); await p.waitForTimeout(900); }],
    ['admin', '/admin.html'],
    ['settings', '/settings.html'],
    ['pay', '/paycalc.html'],
    ['trains', '/trains.html'],
    ['newlink', '/newlink.html'],
    ['selector', '/links-selector.html?proposal=LC-26-T10&line=7'],
    ['operations', '/operations.html'],
    ['linkdesigner', '/link-designer.html'],
    ['guide', '/staff-guide.html'],
    ['about', '/', async p => { await p.evaluate(() => { const o = document.getElementById('iconLightbox'); o?.classList.add('visible', 'open'); }); await p.waitForTimeout(700); }],
    ['menu', '/', async p => { if (await p.locator('#navMenuBtn').isVisible()) await p.locator('#navMenuBtn').click(); await p.waitForTimeout(700); }],
];
const only = process.env.PG?.split(',');
/** Every colleague's name on screen becomes "Colleague N" before a photograph: the report is shared, and its pictures
 * must not set people's names beside their shifts. The owner's own stays. @param {import('@playwright/test').Page} page */
const anonymise = page => page.evaluate(names => {
    const map = new Map(names.map((n, i) => [n, `Colleague ${i + 1}`]));
    const re = new RegExp(names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|'), 'g');
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) if (re.test(n.textContent ?? '')) { re.lastIndex = 0; n.textContent = (n.textContent ?? '').replace(re, m => map.get(m) ?? m); }
    for (const o of document.querySelectorAll('option')) if (map.has(o.textContent ?? '')) o.textContent = map.get(o.textContent ?? '') ?? '';
}, teamMembers.map(m => m.name).filter(n => n !== ADMIN));

for (const [w, h] of SIZES) for (const [name, url, act] of PAGES) {
    if (only && !only.includes(name)) continue;
    test(`desk ${name} ${w} ${MODE}`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize({ width: w, height: h });
        await page.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));
        await page.addInitScript(m => {
            for (const k of ['myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
                'myb_links_welcome_seen', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
            if (m === 'satin') localStorage.setItem('myb_satin_calendar', '1');
        }, MODE);
        await seedCalendarMember(page, ADMIN); await suppressCalendarNotices(page); await seedSession(page, ADMIN);
        await stubUsageReads(page);
        await page.goto(url);
        await page.waitForTimeout(2200);
        if (act) await act(page).catch(() => {});
        await anonymise(page);
        await page.screenshot({ path: `${OUT}${name}-${w}-${MODE}.png` });
        if (!act) await page.screenshot({ path: `${OUT}${name}-${w}-${MODE}-full.png`, fullPage: true });
        const m = await page.evaluate(() => {
            const main = document.querySelector('main, .container, .guide-main, body > div') ?? document.body;
            const boxes = [...document.querySelectorAll('main *, .container *')].filter(e => e.checkVisibility() && e.getBoundingClientRect().width > 0);
            const left = Math.min(...boxes.map(e => e.getBoundingClientRect().left)), right = Math.max(...boxes.map(e => e.getBoundingClientRect().right));
            const sizes = new Map();
            for (const e of document.querySelectorAll('body *')) {
                if (!e.checkVisibility() || ![...e.childNodes].some(n => n.nodeType === 3 && /\S/.test(n.textContent ?? ''))) continue;
                const fs = getComputedStyle(e).fontSize; sizes.set(fs, (sizes.get(fs) ?? 0) + 1);
            }
            return { used: Math.round(right - left), left: Math.round(left), mainW: Math.round(main.getBoundingClientRect().width),
                docH: document.documentElement.scrollHeight, type: [...sizes].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k}×${v}`).join(' ') };
        });
        if (MODE === 'satin') {
            const residue = await legacyResidue(page), space = await deadSpace(page);
            console.log(`SATIN ${name} ${w}: residue ${residue.length}${residue.length ? ' — ' + residue.slice(0, 3).map(f => `${f.kind} ${f.box}`).join('; ') : ''} · dead space ${space.length}${space.length ? ' — ' + JSON.stringify(space.slice(0, 2)) : ''}`);
        }
        console.log(`DESK ${name} ${w}: content ${m.used}px of ${w} (from x=${m.left}), main ${m.mainW}px, page ${m.docH}px tall, type ${m.type}`);
    });
}
