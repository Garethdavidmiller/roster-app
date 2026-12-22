// EVERY STATE OF EVERY SATIN PAGE, on the REAL app with the switch on (owner, 9 Dec 2026: "Can you do the aesthetic
// consistency pass in all states of each page please"). The cross-page audit (audit.spec.mjs) walks each page as it
// opens; this walks what a page becomes — signed out, a section open, a picker, a sheet, an answer, an error, empty and
// full — because the faults the owner kept finding were in the states nobody had photographed side by side.
//
// For each state it writes out/states/<page>-<state>.png (the whole page, 375px; gitignored, and every colleague's
// name replaced, anonymise.mjs) and prints its dead space (e2e/satin-space.js): every box padded past the guide, or unbalanced,
// and every empty band over 30px. Run one page with -g "<page>".
//
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --config=experiments/livery/playwright.config.mjs \
//     --trace off experiments/livery/states.spec.mjs --reporter=line
import { test, withRosterRows } from '../../e2e/fixtures.js';
import { lineMoveFixture, MOVE_TODAY } from '../../e2e/line-move-fixture.js';
import { CONFIG } from '../../roster-data.js';
import { seedSession, seedMemberSession, seedCalendarMember, suppressCalendarNotices, stubPerfReads, stubUsageReads, openRosterReview, openDesignSheet, asMirrorGate } from '../../e2e/helpers.js';
import { deadSpace } from '../../e2e/satin-space.js';
import { legacyResidue } from '../../e2e/satin-residue.js';
import { typeCensus } from '../../e2e/satin-type.js';
import { loneSurvey, loneActs, repeatedTitles, wrappedLabels } from '../../e2e/satin-lone.js';
import { scaleText } from '../../e2e/helpers.js';
import { anonymise } from './anonymise.mjs';
import { colourShare } from './colour-share.mjs';
import { colourCensus, colourTokens, summarise } from './colour-census.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

// LEGACY=1 photographs the same states in today's design, to set beside Satin's (owner, 10 Dec 2026: "review each satin
// page in each state against the legacy version to ensure it is an obvious step up"): out/states[-desk]-legacy/.
const LEGACY = !!process.env.LEGACY;
// REF=1 is the REFERENCE PHONE (SATIN_DESIGN_LANGUAGE.md §0.4 step 5): 412×915, the owner's width, and SATIN_TEXT=1.15 or 1.3
// sets Android's "Large"/"Larger" text. Each state then also writes <state>.first.png (the first screen) and prints SPACE:
// the page head's height, an act on a band of its own, and every line spent on a lone word (e2e/satin-lone.js).
const REF = !!process.env.REF;
const TEXT = Number(process.env.SATIN_TEXT) || 1;
const OUT = new URL(`./out/states${process.env.DESK ? '-desk' : ''}${LEGACY ? '-legacy' : ''}${REF ? `-ref-${TEXT}` : ''}/`, import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const ADMIN = CONFIG.ADMIN_NAMES[0];
const ME = 'G. Miller';
// DESK=1 walks them on a computer (1366×768, a mouse) — the large-screen layout's own audit (owner, 9 Dec 2026).
const DESK = !!process.env.DESK;
// Satin stands the drawer as a rail on a computer; today's design keeps the burger at every width.
const RAIL = DESK && !LEGACY;
test.use(DESK ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : { isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

/** The switch on, and every first-visit notice answered. @param {import('@playwright/test').Page} p */
const on = p => p.addInitScript(() => {
    for (const k of ['myb_satin_calendar', 'myb_notif_prompt_done', 'myb_swipe_hint_seen', 'myb_install_prompt_done', 'myb_links_selector_welcome_seen',
        'myb_links_welcome_seen', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown', 'myb_pc_gmiller_setup']) localStorage.setItem(k, '1');
});
/** @typedef {import('@playwright/test').Page} Page */
/** @type {(p: Page, sel: string) => Promise<void>} */
const tap = async (p, sel) => { await p.locator(sel).first().click(); await p.waitForTimeout(450); };
/** Open a card page's section by its id. @type {(p: Page, id: string) => Promise<void>} */
const openCard = (p, id) => p.evaluate(i => {
    const c = document.getElementById(i);
    const t = c?.querySelector('.card-header-toggle, .collapse-chevron');
    if (t && t.getAttribute('aria-expanded') !== 'true' && !c?.querySelector('.card-collapsible-body.open')) /** @type {HTMLElement} */ (t).click();
}, id);

// Ready when the month is drawn — `.sf-body` is Satin's, so today's design (a stuck bar's 'today' photo) waits on the day itself.
const calendar = async (/** @type {Page} */ p) => { await seedCalendarMember(p, ADMIN); await suppressCalendarNotices(p); await on(p); await p.goto('/'); await p.locator('.calendar-day:not(.other-month)').first().waitFor({ state: 'attached' }); };
const admin = async (/** @type {Page} */ p, docs = true) => {
    await p.clock.setFixedTime(new Date(2026, 11, 9, 9, 0));
    if (docs) await p.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = Object.assign(w.__E2E || {}, { docs: [
        { id: 'a', memberName: 'G. Miller', date: '2026-12-08', type: 'shift', value: '14:00-22:30', note: '' },
        { id: 'b', memberName: 'G. Miller', date: '2026-12-12', type: 'rdw', value: '07:00-15:00', note: '' },
        { id: 'c', memberName: 'G. Miller', date: '2026-12-22', type: 'annual_leave', value: 'AL', note: '' },
        { id: 'd', memberName: 'G. Miller', date: '2026-12-29', type: 'sick', value: 'SICK', note: '' }] }); });
    await seedMemberSession(p, ME); await on(p); await p.goto('/admin.html'); await p.locator('.day-row').first().waitFor(); await p.waitForTimeout(500);
};
const settings = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/settings.html'); await p.locator('.sp-page-head, #contactCard').first().waitFor(); };   // the head is Satin's; #contactCard both
const pay = async (/** @type {Page} */ p) => {
    await p.clock.setFixedTime(new Date('2026-11-07T09:00:00Z')); await seedMemberSession(p, ME); await on(p); await p.goto('/paycalc.html'); await p.waitForTimeout(1800);
    const b = p.locator('#fillFromRosterBtn'); if (await b.isVisible().catch(() => false)) { await b.click(); await p.waitForTimeout(600); }
};
const selector = async (/** @type {Page} */ p) => { await p.clock.setFixedTime(new Date('2026-11-27T09:00:00Z')); await seedSession(p, ADMIN); await on(p); await p.goto('/links-selector.html?proposal=LC-26-T10&line=7'); await p.locator('.month-year').waitFor(); };
const newlink = async (/** @type {Page} */ p) => { await seedMemberSession(p, ME); await on(p); await p.goto('/newlink.html'); await p.locator('#nlWeeksCard').first().waitFor(); };

/** Tick a day and give it a type. @type {(p: Page, date: string, type: string) => Promise<void>} */
const typed = async (p, date, type) => { await p.locator(`#day-cb-${date}`).check({ force: true }); await p.waitForTimeout(200); await p.locator(`.day-row[data-date="${date}"] .pill-${type}`).click(); await p.waitForTimeout(450); };
/** The Link Designer with one saved design, so its checks have something to say. */
const designer = async (/** @type {Page} */ p) => {
    await p.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [{ id: 'd1', name: 'Example link', status: 'draft', createdAt: 1750000000000, createdBy: 'S. Siexample', updatedAt: 1750000000000, updatedBy: 'S. Siexample',
        patterns: Object.fromEntries(Array.from({ length: 26 }, (_, i) => [i + 1, i % 5 === 4 ? Object.fromEntries(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].map(d => [d, 'SPARE'])) : { sun: 'RD', mon: '06:20-14:20', tue: '06:20-14:20', wed: '06:20-14:20', thu: '14:00-22:30', fri: '14:00-22:30', sat: 'RD' }])) }] }; });
    await seedSession(p, ADMIN); await on(p); await p.goto('/link-designer.html'); await p.locator('#designFaceName').waitFor(); await p.waitForTimeout(1200);
};
/** "Booked leave on a new line", checked, every fold open: invented people (line-move-fixture.js). */
const lineMove = async (/** @type {Page} */ p) => {
    const fx = lineMoveFixture();
    await p.clock.setFixedTime(new Date(`${MOVE_TODAY}T09:00:00Z`)); await withRosterRows(p, fx.rows);
    await p.addInitScript(rows => { const w = /** @type {any} */ (window); w.__E2E = { authUser: true, docs: [], writesLand: true, docsByQuery: { overrides: rows, leaveMoves: [] } }; }, fx.records);
    await seedSession(p, ADMIN); await on(p); await p.goto('/operations.html'); await tap(p, '#lineMoveChevron'); await tap(p, '#lineMoveCheckBtn'); await p.waitForTimeout(500);
    await p.locator('#lineMoveCard details').evaluateAll(ds => ds.forEach(d => { /** @type {HTMLDetailsElement} */ (d).open = true; }));
};

/** @type {Record<string, (p: Page) => Promise<void>>} */
const STATES = {
    // ── The Calendar ──
    'calendar-month': calendar,
    'calendar-next-month': async p => { await calendar(p); await tap(p, '#nextMonth'); },   // only #nextMonth: Satin moves the arrows into the header, where `button:last-of-type` is the name picker
    'calendar-day-worked': async p => { await calendar(p); await tap(p, '.calendar-day.today'); },
    'calendar-day-rest': async p => { await calendar(p); await p.locator('.calendar-day:not(.other-month)', { hasText: 'Rest' }).first().click(); await p.waitForTimeout(450); },
    'calendar-day-leave': async p => { await calendar(p); await p.locator('.calendar-day:not(.other-month)', { hasText: 'AL' }).first().click(); await p.waitForTimeout(450); },
    'calendar-month-sheet': async p => { await calendar(p); await tap(p, '.month-year'); },
    'calendar-name-sheet': async p => { await calendar(p); await tap(p, '.sp-sub .fieldpick, :has(> #teamMemberSelect) > .fieldpick'); },   // Satin's sub-head, or today's own picker
    'calendar-team': async p => { await calendar(p); await tap(p, '#teamViewBtn'); await p.waitForSelector('.team-table'); },
    'calendar-leave': async p => { await calendar(p); await tap(p, '#alBtn'); },
    // Satin on a computer: the masthead is the rail's head (design/satin/shared/desk.css), so About opens from the rail's brand.
    'calendar-about': async p => { await calendar(p); await tap(p, RAIL ? '#navPanelBrand' : '.title-icon'); },
    'calendar-signin': async p => { await on(p); await p.goto('/'); await p.locator('.cal-lock-card, #loginCard').first().waitFor(); await p.waitForTimeout(400); },
    'calendar-sync-failed': async p => { await calendar(p); await p.evaluate(() => { const h = document.querySelector('.calendar-header'); const c = document.createElement('button'); c.className = 'sync-chip sync-chip-error'; c.textContent = '⚠ Couldn’t update — try again'; h?.appendChild(c); }); },
    'calendar-travel': async p => { await calendar(p); await tap(p, '#travelBtn'); },
    // Satin on a computer: the menu is the rail, always shown, with no ☰ to tap. Today's design keeps the ☰ at every width.
    'menu': async p => { await calendar(p); if (!RAIL) await tap(p, '#navMenuBtn'); },
    'menu-notices': async p => { await calendar(p); if (!RAIL) await tap(p, '#navMenuBtn'); await tap(p, '.nav-panel-link--notices'); },
    // ── Admin ──
    'admin-week': p => admin(p),
    'admin-sections': async p => { await admin(p); await openCard(p, 'overridesCard'); await openCard(p, 'book-annual-leave'); await p.locator('#overridesChevron, #alChevron').evaluateAll(b => b.forEach(x => x.getAttribute('aria-expanded') === 'false' && /** @type {HTMLElement} */ (x).click())); await p.waitForTimeout(500); },
    'admin-name-sheet': async p => { await admin(p); await tap(p, '#fieldMemberTrigger'); },
    'admin-week-picker': async p => { await admin(p); await tap(p, '#weekNavLabel'); },
    'admin-tips': async p => { await admin(p); await tap(p, '#change-shift .btn-card-tips'); },
    'admin-editing': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-10"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true }); await p.waitForTimeout(200); await r.locator('.pill-annual_leave').click(); await p.waitForTimeout(450); },
    'admin-other': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-11"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true }); await p.waitForTimeout(200); await r.locator('.pill-other').click(); await p.waitForTimeout(450); },
    'admin-row-error': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-10"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true }); await p.waitForTimeout(200); await r.locator('.pill-shift').click(); await p.waitForTimeout(200);
        await r.locator('.day-start').fill('25:00'); await r.locator('.day-end').fill(''); await r.locator('.day-end').blur(); await p.waitForTimeout(400); },
    'admin-rest': async p => { await admin(p); await typed(p, '2026-12-10', 'correction'); },
    'admin-remove': async p => { await admin(p); await p.locator('#day-cb-2026-12-08').uncheck({ force: true }).catch(() => {}); await p.locator('.day-row[data-date="2026-12-08"] .type-pill-btn.active').click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(400); },
    'admin-saved': async p => { await admin(p); await typed(p, '2026-12-10', 'annual_leave'); await p.locator('#saveBtn').click(); await p.waitForTimeout(1200); await p.locator('.save-receipt summary').first().click({ timeout: 2000 }).catch(() => {}); },
    'admin-bulk': async p => { await admin(p); const u = p.locator('#bulkBar.sp-folded button').first(); if (await u.isVisible().catch(() => false)) await u.click(); await tap(p, '#bulkSelAll'); await tap(p, '#bulkTypePills .pill-annual_leave'); await tap(p, '#bulkApplyBtn'); },
    'admin-signin': async p => { await on(p); await p.goto('/admin.html'); await p.locator('#loginCard').waitFor(); },
    // ── Settings ──
    'settings': settings,
    'settings-all-open': async p => { await settings(p); for (const id of await p.locator('.card[id]').evaluateAll(cs => cs.map(c => c.id))) await openCard(p, id); await p.waitForTimeout(500); },
    'settings-password-error': async p => { await settings(p); await openCard(p, 'passwordCard'); await p.waitForTimeout(400); await p.locator('#pwCurrent').fill('Exampleold1'); await p.locator('#pwNew').fill('Trainspotter9'); await p.locator('#pwConfirm').fill('Trainspotter8'); await p.locator('#pwSaveBtn').click({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(400); },
    'settings-signin': async p => { await on(p); await p.goto('/settings.html'); await p.locator('#loginCard').waitFor(); },
    // ── Pay ──
    'pay': pay,
    'pay-first': async p => { await p.clock.setFixedTime(new Date('2026-11-07T09:00:00Z')); await seedMemberSession(p, ME); await p.addInitScript(() => { for (const k of ['myb_satin_calendar', 'myb_pc_ns_migrated', 'myb_pc_ytd_notice_2_shown']) localStorage.setItem(k, '1'); }); await p.goto('/paycalc.html'); await p.waitForTimeout(1800); },
    'pay-period-sheet': async p => { await pay(p); await tap(p, '#periodSelectTrigger'); },
    'pay-tips': async p => { await pay(p); await tap(p, '.btn-card-tips[data-card="hours"]'); },
    'pay-breakdown': async p => { await pay(p); await tap(p, '#prevBtn'); await tap(p, '#bdBtn'); },
    'pay-all-open': async p => { await pay(p); for (const id of ['settingsCard', 'payslipCard', 'hppCard', 'backPayCard', 'decimalConverterCard', 'payTransferCard']) await openCard(p, id); await p.waitForTimeout(500); },
    'pay-signin': async p => { await on(p); await p.goto('/paycalc.html'); await p.locator('#loginCard').waitFor(); },
    // ── The Links Selector ──
    'selector-month': selector,
    'selector-year': async p => { await selector(p); await tap(p, '#selectorViewYear'); },
    'selector-mine': async p => { await selector(p); await tap(p, '#selectorViewMine'); },
    'selector-help': async p => { await selector(p); await tap(p, '.sp-sheet .btn-card-tips, #selectorHelpBtn, .selector-help-btn, .btn-card-tips[data-card="selector"]'); },
    // ── New CEA Link ──
    'newlink': newlink,
    // ── Operations ──
    'ops': async p => { await seedSession(p, ADMIN); await on(p); await stubPerfReads(p); await stubUsageReads(p); await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await p.waitForTimeout(800); },
    'ops-all-open': async p => { await seedSession(p, ADMIN); await on(p); await stubPerfReads(p); await stubUsageReads(p); await p.goto('/operations.html'); await p.locator('#rosterUploadCard').waitFor(); await p.waitForTimeout(800);
        for (const id of await p.locator('.card[id]').evaluateAll(cs => cs.map(c => c.id))) await openCard(p, id); await p.waitForTimeout(800); },
    'ops-review': async p => { await seedSession(p, ADMIN); await on(p); await openRosterReview(p); await p.waitForTimeout(800); },   // the helper signs nobody in
    'ops-line-move': async p => { await lineMove(p); },
    'ops-line-move-saved': async p => { await lineMove(p); await p.locator('.line-move-save').first().click(); await p.waitForTimeout(800); await p.locator('#lineMoveCard details').evaluateAll(ds => ds.forEach(d => { /** @type {HTMLDetailsElement} */ (d).open = true; })); },
    'ops-signin': async p => { await on(p); await p.goto('/operations.html'); await p.locator('#loginCard').waitFor(); },
    // ── The Link Designer ──
    'designer': designer,
    'designer-all-open': async p => { await designer(p); await p.evaluate(() => { for (const c of document.querySelectorAll('.collapse-chevron[aria-expanded="false"]')) if (c.checkVisibility()) /** @type {HTMLElement} */ (c).click(); }); await p.waitForTimeout(900); },
    'designer-sheet': async p => { await designer(p); await openDesignSheet(p); },
    // ── The guides ──
    'guide-fip': async p => { await on(p); await p.goto('/fip-guide.html'); await p.waitForTimeout(600); },
    'guide-rangers': async p => { await on(p); await p.goto('/rangers-guide.html'); await p.waitForTimeout(600); },
    'guide-paycalc': async p => { await on(p); await p.goto('/paycalc-guide.html'); await p.waitForTimeout(600); },
    'moved': async p => { await asMirrorGate(p); await p.goto('/moved.html'); await p.waitForTimeout(400); },
    'guide-railcard': async p => { await on(p); await p.goto('/railcard-guide.html?from=admin.html'); await p.waitForTimeout(600); },
    'guide-staff': async p => { await on(p); await p.goto('/staff-guide.html'); await p.waitForTimeout(600); },
};

const only = process.env.STATES?.split(',');
for (const [state, open] of Object.entries(STATES)) {
    if (only && !only.some(o => state.startsWith(o))) continue;
    test(`state ${state}`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize(DESK ? { width: 1366, height: 768 } : REF ? { width: 412, height: 915 } : { width: 375, height: 812 });
        // Today's design: the switch can never be set, whichever state's opener sets it.
        if (LEGACY) await page.addInitScript(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k !== 'myb_satin_calendar') s.call(this, k, v); }; });
        await open(page);
        await page.waitForTimeout(600);
        if (TEXT !== 1) { await scaleText(page, TEXT); await page.waitForTimeout(200); }
        if (REF) {
            const sp = await page.evaluate(loneSurvey);
            await page.screenshot({ path: `${OUT}${state}.first.png` });
            const acts = await page.evaluate(loneActs);
            const repeats = await page.evaluate(repeatedTitles);
            const labels = await page.evaluate(wrappedLabels);
            console.log(`SPACE ${state} — head ${sp.head ? `${sp.head.height}px${sp.head.actOwnBand ? ', its act on a band of its own' : ''}` : 'none'}; `
                + `${sp.lone.length} lone-word line(s)${sp.lone.map(l => `\n  lone ${l.el}: “…${l.text}”`).join('')}`
                + acts.map(a => `\n  act alone on a band ${a.el} “${a.text}” (${a.width} of ${a.row}px)`).join('')
                + repeats.map(r => `\n  sub-line repeats its title “${r.title}”: “${r.line}”`).join('')
                + labels.map(l => `\n  label wraps beside one-line figures “${l.label}” (${l.lines} lines)`).join(''));
        }
        // From the top: a sticky bar scrolled away from its place leaves that place empty in a whole-page photo.
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForTimeout(200);
        await anonymise(page);
        const whole = await page.screenshot({ path: `${OUT}${state}.png`, fullPage: true });
        if (REF) {   // the colour, by number (§0.4 step 6)
            const c = await colourShare(page, whole);
            console.log(`COLOUR ${state} — ${c.tint}% tinted, ${c.colour}% strong; ${Object.entries(c.byHue).map(([h, n]) => `${h} ${n}`).join(', ') || 'no hue'}`);
            // …and everything that repeats, with its words and the Satin colour it wears.
            writeFileSync(`${OUT}${state}.colours.txt`, summarise(await page.evaluate(colourCensus, colourTokens())).join('\n'));
        }
        const found = await deadSpace(page);
        writeFileSync(`${OUT}${state}.json`, JSON.stringify(found, null, 1));
        const seen = new Set();
        const lines = found.filter(f => { const k = `${f.kind} ${f.box} ${f.detail.replace(/\(y=\d+\)/, '')}`; if (seen.has(k)) return false; seen.add(k); return true; })
            .map(f => `  ${f.kind.padEnd(11)} ${f.box}: ${f.detail}`);
        console.log(`STATE ${state} — ${lines.length ? lines.length + ' to look at' : 'clear'}${lines.length ? '\n' + lines.join('\n') : ''}`);
        // FONTS=1: the type census (type-census.mjs), for type-audit.py.
        if (process.env.FONTS) writeFileSync(`${OUT}${state}.fonts.json`, JSON.stringify(await page.evaluate(typeCensus)));
        // And what is still drawn today's way (e2e/satin-residue.js).
        const residue = await legacyResidue(page);
        const rseen = new Set();
        const rlines = residue.filter(f => { const k = `${f.kind} ${f.box}`; if (rseen.has(k)) return false; rseen.add(k); return true; }).map(f => `  ${f.kind.padEnd(13)} ${f.box}: ${f.detail}`);
        console.log(`RESIDUE ${state} — ${rlines.length ? rlines.length + ' today-drawn' : 'clear'}${rlines.length ? '\n' + rlines.join('\n') : ''}`);
    });
}

// EVERY BAR THAT STAYS PUT, STUCK (owner, 9 Dec 2026: "Have the sticky bars been designed for Satin?"). A whole-page
// photo starts from the top, where no sticky bar is stuck, so none of them had ever been photographed doing its job:
// each of these scrolls until its bar holds, and photographs the screen, Satin and today's side by side
// (out/states/stuck-<name>-satin.png / -today.png).
/** @type {Record<string, (p: Page) => Promise<void>>} */
const STUCK = {
    'admin-staged': async p => { await admin(p); const r = p.locator('.day-row[data-date="2026-12-10"]'); await p.locator(`#day-cb-${await r.getAttribute('data-date')}`).check({ force: true });
        await p.waitForTimeout(200); await r.locator('.pill-annual_leave').click(); await p.waitForTimeout(450); await p.evaluate(() => scrollBy(0, 500)); },
    'admin-scrolled': async p => { await admin(p); await p.evaluate(() => scrollBy(0, 700)); },
    'pay-total': async p => { await pay(p); await p.evaluate(() => scrollBy(0, 420)); },
    'calendar-team': async p => { await calendar(p); await tap(p, '#teamViewBtn'); await p.waitForSelector('.team-table');
        // The table scrolls inside its own box as well as with the page: scroll both, or its held head and name column never show.
        await p.evaluate(() => { scrollBy(0, 600); const w = document.querySelector('.team-table-wrap'); if (w) w.scrollTop = 400; }); },
    'newlink': async p => { await newlink(p); await p.evaluate(() => scrollBy(0, 700)); },
    'guide': async p => { await on(p); await p.goto('/staff-guide.html'); await p.waitForTimeout(600); await p.evaluate(() => scrollBy(0, 900)); },
    'tips': async p => { await admin(p); await tap(p, '#change-shift .btn-card-tips'); await p.evaluate(() => document.querySelector('.tips-lb-content, .lb-content')?.scrollBy(0, 400)); },
};
for (const [name, open] of Object.entries(STUCK)) for (const mode of ['satin', 'today']) {
    if (only && !only.some(o => `stuck-${name}`.startsWith(o))) continue;
    test(`stuck ${name} ${mode}`, async ({ page }) => {
        test.setTimeout(60_000);
        await page.setViewportSize(DESK ? { width: 1366, height: 768 } : { width: 375, height: 812 });
        if (mode === 'today') await page.addInitScript(() => { const s = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k !== 'myb_satin_calendar') s.call(this, k, v); }; });
        await open(page);
        await page.waitForTimeout(700);
        await anonymise(page);
        await page.screenshot({ path: `${OUT}stuck-${name}-${mode}.png` });
    });
}
