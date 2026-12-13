/**
 * capture.spec.mjs — every supported printout, through the app's own print entry point, saved as a real PDF.
 *
 * Settings for every capture (recorded in the review pack): the page's own @page (preferCSSPageSize), else A4 as a UK print dialog defaults,
 * scale 1 (100%), the page's own margins, NO browser header/footer, and each document twice — background graphics
 * ON and OFF. OUT=<dir> names where the PDFs go; SATIN=0 captures today's design (the staff default is Satin). Its sheets
 * were the approval pack for Satin's paper (SATIN_DESIGN_LANGUAGE.md §6.12, 11 Dec 2026).
 */
import { test, expect } from '../../e2e/fixtures.js';
import { prep } from '../../e2e/visual-harness.js';
/** The page has drawn: its key element visible, the device's design on (Satin's body class), fonts loaded, two frames
 *  painted. Not `networkidle`: with Satin on, the page keeps a quiet request open and never reaches it. */
async function settle(page, ready) {
    await expect(page.locator(ready).first()).toBeVisible();
    if (process.env.SATIN !== '0') await expect(page.locator('body')).toHaveClass(/satin/);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}
import { seedSession, seedMember } from '../../e2e/helpers.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { anonymise } from '../livery/anonymise.mjs';

const OUT = process.env.OUT || '/tmp/print-out';
mkdirSync(OUT, { recursive: true });
const Q = '';   // no query: the pages as staff open them
/** The device's design: Satin unless SATIN=0 (the staff default since v28.77; the suite's fixtures default to today's). */
const SATIN = process.env.SATIN !== '0';
async function prepDevice(page, size) {
    await prep(page, size);
    await page.addInitScript((on) => { try { localStorage.setItem('myb_satin_calendar', on ? '1' : '0'); } catch { /* none */ } }, SATIN);
}

/** Record window.print instead of opening the dialog; the capture then renders what the dialog would. */
async function recordPrints(page) {
    await page.addInitScript(() => { window.__prints = 0; window.print = () => { window.__prints++; }; });
}
/** A page with no @page rule of its own prints at the browser's DEFAULT margins (Chrome's "Default": 0.4in, ~10mm). */
const DEFAULT_MARGINS = { top: '10mm', right: '10mm', bottom: '10mm', left: '10mm' };
async function save(page, name, { margin } = {}) {
    // What a real print does first (Chromium and Firefox; Safari's AirPrint does not — print-satin.js does not need it).
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    // Every colleague's name replaced, as the livery screenshots are: a pack of these PDFs is shared (the legacy
    // design's picture pack, docs/archive/legacy-design/README.md), and the Team week prints the whole roster.
    await anonymise(page);
    for (const bg of [true, false]) {
        const pdf = await page.pdf({ format: 'A4', preferCSSPageSize: true, printBackground: bg, displayHeaderFooter: false, scale: 1, ...(margin ? { margin } : {}) });
        writeFileSync(join(OUT, `${name}${bg ? '' : '.nobg'}.pdf`), pdf);
    }
}
/** Calendar / Pay: open About from the header logo and press its Print button — the staff route. */
async function printViaAbout(page) {
    // The drawer's brand opens About on every page (nav-panel.js); the Calendar's header logo also does.
    // (Satin on a wide screen stands the drawer as a rail, its brand already shown and the burger hidden.)
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
    await page.locator('#navPanelBrand').click({ timeout: 10_000 });
    await expect(page.locator('#lightboxPrintBtn')).toBeVisible();
    await page.locator('#lightboxPrintBtn').click();
    await expect.poll(() => page.evaluate(() => window.__prints)).toBeGreaterThan(0);
    await page.waitForTimeout(400);   // the panel's close transition, as a real dialog would wait
}
function overrides(page, rows) {
    return page.addInitScript((docs) => { window.__E2E = Object.assign(window.__E2E || {}, { docs }); }, rows);
}
const ov = (date, type, value, member = 'G. Miller') => ({ id: `${member}|${date}`, memberName: member, date, type, value, note: '' });

async function calendar(page, { ahead = 0, behind = 0, member = 'G. Miller', docs = [], name }) {
    await prepDevice(page, { width: 1280, height: 900 });   // today is 15 July 2026 (FIXED_TIME)
    if (member !== 'G. Miller') { await seedSession(page, member); await seedMember(page, member); }
    await overrides(page, docs);
    await recordPrints(page);
    await page.goto('/index.html' + Q);
    await settle(page, '.calendar-day:not(.other-month)');
    // The month a member chose: stepped to with the Next control, as staff do.
    for (let i = 0; i < ahead + behind; i++) {
        const before = await page.locator('#calendarDisplay').innerText();
        await page.evaluate((id) => /** @type {HTMLElement} */ (document.getElementById(id)).click(), ahead ? 'nextMonth' : 'prevMonth');
        await expect.poll(() => page.locator('#calendarDisplay').innerText()).not.toBe(before);
    }
    await settle(page, '.calendar-day:not(.other-month)');
    await printViaAbout(page);
    await save(page, name);
}

test('calendar — four-row month (Feb 2026: starts on a Sunday, 28 days)', async ({ page }) => {
    await calendar(page, { behind: 5, name: 'calendar-4row-feb2026' });
});
test('calendar — five-row month (Feb 2027)', async ({ page }) => {
    await calendar(page, { ahead: 7, name: 'calendar-5row-feb2027' });
});
test('calendar — five-row month, every kind of day (Jul 2026)', async ({ page }) => {
    await calendar(page, { name: 'calendar-5row-jul2026-mixed', docs: [
        ov('2026-07-06', 'annual_leave', 'AL'), ov('2026-07-07', 'annual_leave', 'AL'), ov('2026-07-08', 'annual_leave', 'AL'),
        ov('2026-07-14', 'sick', 'SICK'),
        ov('2026-07-16', 'spare_shift', 'SPARE'),
        ov('2026-07-21', 'shift', '05:45-14:15'),
        ov('2026-07-22', 'other', 'TRG 09:00-17:00'),
        ov('2026-07-11', 'rdw', '13:30-21:00'), ov('2026-07-25', 'rdw', '21:30-06:15'),
    ] });
});
test('calendar — six-row month (Aug 2026)', async ({ page }) => {
    await calendar(page, { ahead: 1, name: 'calendar-6row-aug2026' });
});
test('calendar — longest name (Jul 2026)', async ({ page }) => {
    await calendar(page, { member: 'R. Forrester-Blackstock', name: 'calendar-longname-jul2026' });
});
test('calendar — Christmas month, five rows (Dec 2026)', async ({ page }) => {
    await calendar(page, { ahead: 5, name: 'calendar-5row-dec2026-christmas' });
});

test('team week view — landscape', async ({ page }) => {
    await prepDevice(page, { width: 1280, height: 900 });
    await recordPrints(page);
    await overrides(page, [ov('2026-07-14', 'annual_leave', 'AL'), ov('2026-07-16', 'rdw', '13:30-21:00')]);
    await page.goto('/index.html' + Q);
    await settle(page, '.calendar-day:not(.other-month)');
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-week-text').first()).toBeVisible();
    await printViaAbout(page);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await save(page, 'team-week-jul2026');
});

test('links selector — month (P key)', async ({ page }) => {
    await prepDevice(page, { width: 1280, height: 900 });
    await recordPrints(page);
    await page.goto('/links-selector.html' + Q);
    await settle(page, '.calendar-day');
    await page.locator('body').press('p');
    await expect.poll(() => page.evaluate(() => window.__prints)).toBeGreaterThan(0);
    await save(page, 'links-selector-month');
});

async function pay(page, fill, name, { period = null, extras = false } = {}) {
    await prepDevice(page, { width: 1366, height: 900 });
    await page.addInitScript(() => {
        for (const k of ['myb_pc_ytd_notice_2_shown', 'myb_pc_hpp_notice_2526_shown', 'myb_pc_ns_migrated', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
    });
    await recordPrints(page);
    await page.goto('/paycalc.html' + Q);
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await settle(page, '#netDisplay');
    if (period) {   // the period a member chose in the period picker
        await page.evaluate((v) => { const s = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
            s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, period);
        await page.waitForTimeout(500);
    }
    if (extras) {   // "Unusual deductions or corrections", opened and switched to deduct
        if ((await page.locator('#hoursShowMore').getAttribute('aria-expanded')) !== 'true') await page.locator('#hoursShowMore').click();
        await page.locator('#adjSignBtn').click();
    }
    for (const [id, v] of fill) {
        const box = page.locator('#' + id);
        if (await box.isVisible()) { await box.fill(v); await box.blur(); }
    }
    await page.waitForTimeout(300);
    await printViaAbout(page);
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await save(page, name);
}
test('pay — ordinary period', async ({ page }) => {
    await pay(page, [['satH', '16'], ['otH', '2']], 'pay-ordinary');
});
test('pay — fullest breakdown', async ({ page }) => {
    // Paid 15 January 2027: the period holding Christmas Day, Boxing Day and the New Year bank holiday.
    await pay(page, [['satH', '16'], ['satM', '30'], ['sunH', '8'], ['bhH', '8'], ['bhOtH', '4'], ['boxH', '8'], ['otH', '6'], ['otM', '15'],
        ['rdwH', '8'], ['otherAdj', '25.50'], ['ytdPay', '21450.00'], ['ytdTax', '2984.40']], 'pay-fullest', { period: '60', extras: true });
});

for (const [file, name] of [['staff-guide.html', 'guide-staff'], ['paycalc-guide.html', 'guide-pay'],
    ['railcard-guide.html', 'guide-railcard'], ['rangers-guide.html', 'guide-rangers'], ['fip-guide.html', 'guide-fip']]) {
    test(`guide — ${name} (⤓ PDF button)`, async ({ page }) => {
        await prepDevice(page, { width: 1280, height: 900 });
        await recordPrints(page);
        await page.goto('/' + file + Q);
        await settle(page, '#savePdfBtn');
        await page.locator('#savePdfBtn').first().click();
        await expect.poll(() => page.evaluate(() => window.__prints)).toBeGreaterThan(0);
        await save(page, name);
    });
}
test('guide — FIP filtered search (Belgium)', async ({ page }) => {
    await prepDevice(page, { width: 1280, height: 900 });
    await recordPrints(page);
    await page.goto('/fip-guide.html' + Q);
    await settle(page, '#savePdfBtn');
    await page.locator('#countrySearch').fill('Belgium');
    await page.locator('.btn-print').first().click();
    await expect.poll(() => page.evaluate(() => window.__prints)).toBeGreaterThan(0);
    await save(page, 'guide-fip-belgium');
});

test('trains — ordinary browser Print', async ({ page }) => {
    await prepDevice(page, { width: 1280, height: 900 });
    await page.goto('/trains.html' + Q);
    await settle(page, 'main');
    await page.waitForTimeout(800);
    await save(page, 'trains-browser-print', { margin: DEFAULT_MARGINS });
});
test('new CEA link — ordinary browser Print', async ({ page }) => {
    await prepDevice(page, { width: 1280, height: 900 });
    await page.goto('/newlink.html' + Q);
    await settle(page, 'main');
    await page.waitForTimeout(800);
    await save(page, 'newlink-browser-print', { margin: DEFAULT_MARGINS });
});

// ── The four pages Satin's paper did not cover at first (owner, 11 Dec 2026: "the rest of the printouts") ─────────
for (const [view, name] of [['selectorViewYear', 'links-selector-year'], ['selectorViewCompare', 'links-selector-compare'], ['selectorViewMine', 'links-selector-mine']]) {
    test(`links selector — ${name.replace('links-selector-', '')} view (P key)`, async ({ page }) => {
        await prepDevice(page, { width: 1280, height: 900 });
        await recordPrints(page);
        await page.goto('/links-selector.html' + Q);
        await settle(page, '.calendar-day');
        const btn = page.locator('#' + view);
        test.skip(!(await btn.isVisible()), `${view} is not offered to this member`);
        await btn.click();
        await page.waitForTimeout(600);
        await page.locator('body').press('p');
        await expect.poll(() => page.evaluate(() => window.__prints)).toBeGreaterThan(0);
        await save(page, name);
    });
}
for (const [file, name] of [['admin.html', 'admin-browser-print'], ['settings.html', 'settings-browser-print'], ['operations.html', 'operations-browser-print']]) {
    test(`${name} — ordinary browser Print`, async ({ page }) => {
        await prepDevice(page, { width: 1280, height: 900 });
        await page.goto('/' + file + Q);
        await settle(page, 'main, .app, .container');
        await page.waitForTimeout(1200);
        await save(page, name);
    });
}
