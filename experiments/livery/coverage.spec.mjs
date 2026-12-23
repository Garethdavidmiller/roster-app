// THE SATIN COVERAGE WALK (owner, 10 Dec 2026: "Treat this as a complete Satin migration review … A page is only fully
// reviewed once you have also checked what opens, expands or changes when someone uses it"). Every distinct pop-up,
// sheet, picker, menu, dialog, notice, banner and toast in the app, OPEN, on a phone and on a computer, with the Satin
// switch on, on test data (G. Miller's fixture roster and stubbed reads; nothing is written anywhere).
//
// For each it writes out/coverage/<PHASE>/<phone|desk>/<name>.png (the screen as it stands) and, for the topmost open
// surface, its measures to metrics.json — the panel's padding, corner and width; its title's size, weight and line
// height; its body's size; every button's height, size, weight, fill and corner — which coverage-sheet.mjs lays out
// side by side and coverage-compare.py prints as a table for drift.
//
//   PHASE=before|after DESK=1? LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
//     --config=experiments/livery/playwright.config.mjs --trace off experiments/livery/coverage.spec.mjs
//
// Phone: 390×844 at 2× (an iPhone 14-sized screen, touch). Desk: 1366×900 at 1×, a mouse. One light theme — the app has
// no dark one. The clock is fixed per page, as the state photos fix it.
import { test } from '../../e2e/fixtures.js';
import { wait } from './openers.mjs';
import { ITEMS } from './coverage-items.mjs';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';

const DESK = !!process.env.DESK;
const PHASE = process.env.PHASE || 'before';
const TAB = !!process.env.TAB;   // a tablet upright: 820 × 1180 (an iPad Air), touch
const OUT = new URL(`./out/coverage/${PHASE}/${TAB ? 'tablet' : DESK ? 'desk' : 'phone'}/`, import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
test.use(TAB ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1, viewport: { width: 820, height: 1180 } } : DESK ? { isMobile: false, hasTouch: false, deviceScaleFactor: 1, viewport: { width: 1366, height: 900 } }
    : { isMobile: true, hasTouch: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } });

/** @typedef {import('@playwright/test').Page} Page */
/** The topmost open surface's measures. */
function measure() {
    const shown = (/** @type {Element} */ e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const surfaces = [...document.querySelectorAll('.lb-overlay.visible .lb-content, .lb-overlay.open .lb-content, .nav-panel.open, #navPanel.open, .save-toast.visible, #saveToast.visible')].filter(shown);
    const s = surfaces.at(-1);
    if (!s) return null;
    const cs = getComputedStyle(s), r = s.getBoundingClientRect();
    const firstOf = (/** @type {string} */ q) => [...s.querySelectorAll(q)].find(shown);
    const title = firstOf('h1, h2, h3, .lb-title, .lightbox-app-name, .picker-title, .dp-title, [id$="Title"]');
    const body = [...s.querySelectorAll('p, li, .lb-body, .notice-body, .lb-message')].find(x => shown(x) && (x.textContent ?? '').trim().length > 20);
    const t = title && getComputedStyle(title), b = body && getComputedStyle(body);
    const buttons = [...s.querySelectorAll('button, a.btn-action, a.notice-cta, .lb-actions a, a.al-lb-link')].filter(x => shown(x) && !x.matches('.lb-close, .picker-opt, .dp-day, [class*="dp-"]:not(.dp-quick-btn)'))
        .slice(0, 6).map(x => { const c = getComputedStyle(x), q = x.getBoundingClientRect();
            return { text: (x.textContent ?? '').trim().slice(0, 28), h: Math.round(q.height), size: c.fontSize, weight: c.fontWeight, bg: c.backgroundColor, color: c.color, radius: c.borderTopLeftRadius }; });
    const close = /** @type {Element|undefined} */ (firstOf('.lb-close'));
    const cr = close?.getBoundingClientRect();
    return {
        surface: `${s.tagName.toLowerCase()}.${[...s.classList].join('.')}`, w: Math.round(r.width), h: Math.round(r.height),
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(Math.min(r.height, innerHeight - r.top)) },
        pad: cs.padding, radius: cs.borderTopLeftRadius, bg: cs.backgroundColor,
        title: t ? { text: (title?.textContent ?? '').trim().slice(0, 40), size: t.fontSize, weight: t.fontWeight, lh: t.lineHeight, color: t.color } : null,
        body: b ? { size: b.fontSize, lh: b.lineHeight, color: b.color } : null,
        close: cr ? { w: Math.round(cr.width), h: Math.round(cr.height), right: Math.round(r.right - cr.right), top: Math.round(cr.top - r.top) } : null,
        // Where the words start: the title's left and top inside the panel, and the first act's left.
        inset: title ? { left: Math.round(/** @type {Element} */ (title).getBoundingClientRect().left - r.left), top: Math.round(/** @type {Element} */ (title).getBoundingClientRect().top - r.top) } : null,
        buttons,
    };
}

const metricsFile = `${OUT}metrics.json`;
for (const [name, how, open] of ITEMS) {
    test(`cover ${name}`, async ({ page }) => {
        test.setTimeout(60_000);
        await open(page);
        await wait(page, 500);
        await page.screenshot({ path: `${OUT}${name}.png` });
        const m = await page.evaluate(measure);
        // The panel alone, for the comparison sheet (coverage-sheet.mjs lays every pop-up at one scale).
        if (m?.rect) await page.screenshot({ path: `${OUT}${name}.panel.png`, clip: { x: m.rect.x, y: m.rect.y, width: m.rect.w, height: m.rect.h } });
        // One file, merged as each test finishes (one worker writes at a time: the config runs these serially).
        const all = existsSync(metricsFile) ? JSON.parse(readFileSync(metricsFile, 'utf8')) : {};
        all[name] = { how, ...m };
        writeFileSync(metricsFile, JSON.stringify(all, null, 1));
        console.log(`COVER ${name} — ${m ? `${m.surface} ${m.w}×${m.h}` : 'no pop-up surface (a page state)'}`);
    });
}
