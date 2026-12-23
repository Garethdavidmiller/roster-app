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
import { test } from '../../e2e/fixtures.js';
import { STATES, on, tap, calendar, admin, pay, selector, newlink } from './states-list.mjs';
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
// DESK=1 walks them on a computer (1366×768, a mouse) — the large-screen layout's own audit (owner, 9 Dec 2026).
const DESK = !!process.env.DESK;
test.use(DESK ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1 } : { isMobile: true, hasTouch: true, deviceScaleFactor: 1 });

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
