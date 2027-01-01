// THE COMPARISON SHEET (the coverage review, 10 Dec 2026: "Make a labelled comparison sheet of the finished dialogs,
// menus, form fields and button groups from different pages at the same scale"). Reads what coverage.spec.mjs wrote —
// each open pop-up's panel alone (`<item>.panel.png`) and its measures (`metrics.json`) — and lays every panel out at
// its real CSS size, grouped by what it is, each captioned with its measures: width · padding · title · the ✕'s inset
// from the corner · the sizes of its acts. Two panels that do the same job and still differ are then side by side.
//
//   node experiments/livery/coverage-sheet.mjs [after|before] [phone|desk]
//     → experiments/livery/out/coverage/<phase>-<vp>-sheet.png   (gitignored: the panels show colleagues' names)
//
// A NEW POP-UP joins a group below, and coverage.spec.mjs's ITEMS, in the same change (SATIN_DESIGN_LANGUAGE.md §0.4).
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';

const PHASE = process.argv[2] || 'after';
const VP = process.argv[3] || 'phone';
const DIR = new URL(`./out/coverage/${PHASE}/${VP}/`, import.meta.url).pathname;
const OUT = new URL(`./out/coverage/${PHASE}-${VP}-sheet.png`, import.meta.url).pathname;
const DPR = VP === 'phone' ? 2 : 1;   // coverage.spec.mjs's own scale for each

/** @type {Array<[string, string[]]>} */
const GROUPS = [
    ['Dialogs — confirm, prompt, choice, unsaved', ['settings-confirm', 'pay-restore-confirm', 'pay-prompt', 'ops-reset-choice', 'ops-code-ask', 'ops-code-shown', 'admin-unsaved']],
    ['Information pop-ups — About, Tips, notices, App Notices', ['about-calendar', 'about-pay', 'tips-admin', 'tips-pay', 'tips-settings', 'tips-ops', 'tips-newlink', 'tips-selector', 'calendar-notice-std', 'pay-notice', 'pay-data-owner', 'pay-actuals', 'menu-notices', 'menu-info', 'menu-glossary', 'menu-glossary-none']],
    ['Sheets — a day, leave, the month', ['calendar-day', 'selector-day', 'calendar-leave', 'calendar-travel', 'calendar-period', 'calendar-month-jump', 'selector-month-jump']],
    ['Pickers — names, options, dates', ['calendar-name-sheet', 'admin-name-sheet', 'pay-period-sheet', 'pay-grade-sheet', 'admin-month-filter', 'ops-grade-filter', 'admin-week-picker', 'calendar-team-week', 'ops-date-picker']],
    ['Viewers, menus and messages', ['calendar-circular', 'calendar-huddle', 'calendar-photo', 'calendar-notice', 'newlink-pdf', 'newlink-film', 'menu', 'admin-toast']],
];

const metrics = existsSync(`${DIR}metrics.json`) ? JSON.parse(readFileSync(`${DIR}metrics.json`, 'utf8')) : {};
/** @param {string} k */
function caption(k) {
    const m = metrics[k];
    if (!m?.w) return '';
    const acts = [...new Set((m.buttons || []).filter((/** @type {any} */ b) => b.text && b.h >= 40).map((/** @type {any} */ b) => `${b.size}/${b.weight}`))];
    return `${m.w}px · pad ${m.pad} · title ${m.title ? `${m.title.size}/${m.title.weight}` : '–'} · ✕ ${m.close ? `${m.close.right} in` : 'none'} · acts ${acts.join(', ') || '–'}`;
}
const b64 = (/** @type {string} */ p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
const esc = (/** @type {string} */ s) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

const sections = GROUPS.map(([name, items]) => {
    const figs = items.filter(k => existsSync(`${DIR}${k}.panel.png`)).map(k => `<figure style="margin:0">
<figcaption style="font-size:12px;font-weight:700;margin:0 0 2px">${esc(k)}</figcaption>
<div style="font-size:11px;color:#5a6478;margin:0 0 5px;max-width:340px">${esc(caption(k))}</div>
<img data-src="${b64(`${DIR}${k}.panel.png`)}" style="display:block;outline:1px dashed #0b1f3a33"></figure>`).join('');
    return `<section style="margin:0 0 26px"><h2 style="font-size:15px;margin:0 0 10px;border-bottom:1px solid #0b1f3a22;padding-bottom:4px">${esc(name)}</h2>
<div style="display:flex;flex-wrap:wrap;gap:18px;align-items:flex-start">${figs}</div></section>`;
}).join('');

const W = 1800;
const html = `<html><body style="margin:0;padding:20px;background:#e9edf2;font:500 13px/1.35 system-ui,sans-serif;color:#0b1f3a;width:${W}px">
<h1 style="font-size:19px;margin:0 0 4px">Satin — every pop-up at one scale (${esc(VP)}, ${esc(PHASE)})</h1>
<div style="color:#5a6478;margin:0 0 18px">Each panel at its real CSS size, captioned with what coverage.spec.mjs measured.</div>${sections}</body></html>`;

const browser = await chromium.launch({ executablePath: process.env.LIVERY_CHROMIUM || '/opt/pw-browsers/chromium' });
const page = await browser.newPage({ viewport: { width: W + 40, height: 400 }, deviceScaleFactor: DPR });
await page.setContent(html);
await page.evaluate(async dpr => {
    for (const im of /** @type {NodeListOf<HTMLImageElement>} */ (document.querySelectorAll('img[data-src]'))) {
        im.src = im.dataset.src ?? ''; await im.decode(); im.style.width = `${im.naturalWidth / dpr}px`;
    }
}, DPR);
await page.screenshot({ path: OUT, fullPage: true });
await browser.close();
console.log(`wrote ${OUT}`);
