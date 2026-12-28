// THE DESIGN GUIDE'S PICTURES (design/satin/pictures/, shown in SATIN_DESIGN_LANGUAGE.md), drawn from the app itself: a real
// page or pop-up with its parts named, or a board of real pieces side by side. Nothing here is a mock-up, so a picture is
// out of date the day a recipe changes: run it again, look at all six, and commit them. No colleague appears: the pages
// are G. Miller's, on test data.
//
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test --config=experiments/livery/playwright.config.mjs \
//     --trace off --reporter=line guide-pictures
import { readFileSync } from 'node:fs';
import { test } from '../../e2e/fixtures.js';
import { STATES } from '../../e2e/satin-states.js';
import { anonymise } from './anonymise.mjs';

/** @typedef {import('@playwright/test').Page} Page */
const OUT = new URL('../../design/satin/pictures/', import.meta.url).pathname;
const GUIDE = readFileSync(new URL('../../design/satin/SATIN_DESIGN_LANGUAGE.md', import.meta.url), 'utf8');
const SEPTEMBER = new Date(2026, 8, 16, 9, 0);   // no season's decoration in the masthead
const WIDE = 640;   // read on a phone as well as a computer, so never wider

// `bypassCSP`: the boards write their own styles into a page of the app.
test.use({ isMobile: true, hasTouch: true, deviceScaleFactor: 2, bypassCSP: true, actionTimeout: 6000, viewport: { width: 360, height: 780 } });

/** One picture: a sheet of paper holding `html`, in the app's own fonts and colours. @param {Page} page @param {string} name @param {string} html */
async function board(page, name, html) {
    await page.goto('/404.html');
    await page.setViewportSize({ width: WIDE, height: 900 });
    await page.evaluate(([body, wide]) => {
        document.documentElement.innerHTML = `<head>${['shared', 'shared-base', 'shared-header', 'shared-overlays', 'shared-cards'].map(s => `<link rel="stylesheet" href="/${s}.css">`).join('')}<style>
            html, body.card-page { margin: 0; padding: 0; background: white; }
            #board { width: ${wide}px; box-sizing: border-box; padding: 20px; background: white; color: var(--text-dark); font: 14px/1.4 var(--font-sans); }
            #board h2 { margin: 20px 0 10px; font-size: 14px; font-weight: 700; color: var(--primary-blue); } #board h2:first-child { margin-top: 0; }
            #board .row { display: flex; flex-wrap: wrap; gap: 14px 12px; align-items: flex-end; }
            #board .one { display: grid; gap: 6px; justify-items: center; text-align: center; font-size: 12px; color: var(--text-mid); } #board .one b { color: var(--text-dark); }
            #board .k { display: grid; place-items: center; min-width: 84px; height: 44px; padding: 0 10px; border-radius: 10px; font-weight: 600; font-size: 14px; }
            #board .tint { color: var(--ink); background: color-mix(in oklab, var(--k) 16%, white); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--k) 46%, white); }
            #board .states { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; } #board .states > div { display: grid; grid-template-rows: 1fr auto; padding: 12px; border-radius: 14px; background: var(--surface); }
            #board .states img { display: block; max-width: 100%; margin: auto; border-radius: 8px; } #board .states p { margin: 10px 0 0; font-size: 13px; } #board .states b { color: var(--primary-blue); }
            #board .parts { position: relative; } #board .parts img { display: block; border-radius: 14px; box-shadow: 0 0 0 1px var(--border-light); }
            #board .part { position: absolute; font-size: 13px; line-height: 1.35; } #board .part b { display: block; color: var(--primary-blue); }
            #board .lead { position: absolute; height: 0; border-top: 1.5px solid var(--primary-blue); } #board .lead::before { content: ''; position: absolute; left: -4px; top: -5px; width: 8px; height: 8px; border-radius: 50%; background: var(--primary-blue); }
        </style></head><body class="card-page"><div id="board">${body}</div></body>`;
    }, /** @type {const} */ ([html, WIDE]));
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => Promise.all([document.fonts.load('14px Inter'), ...[...document.images].map(i => i.decode())]));
    await page.locator('#board').screenshot({ path: `${OUT}${name}.png` });
}

/** A piece of the page as it is now, as an <img>. @param {Page} page @param {string} what @param {number} [pad]
 *  @param {number} [tall] only so much of its top */
async function piece(page, what, pad = 0, tall = 999) {
    const at = page.locator(what).first();
    await at.evaluate(e => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(350);
    await anonymise(page);
    const b = /** @type {{ x: number, y: number, width: number, height: number }} */ (await at.boundingBox());
    const clip = { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + 2 * pad, height: Math.min(b.height, tall) + 2 * pad };
    return img(await page.screenshot({ clip }), clip.width);
}
const img = (/** @type {Buffer} */ png, /** @type {number} */ width) => `<img width="${Math.round(width)}" alt="" src="data:image/png;base64,${png.toString('base64')}">`;

/** The page as it is now, with its parts named beside it: `[selector, name, what it is]`, top to bottom; a fourth
 *  value points from the page's edge.
 *  @param {Page} page @param {string} name @param {string[][]} parts @param {number} [height] */
async function named(page, name, parts, height = 780) {
    await anonymise(page);
    const rows = await page.evaluate(ps => ps.map(([sel, title, words, edge]) => {
        const e = /** @type {HTMLElement} */ (document.querySelector(sel)), r = e.getBoundingClientRect();
        return { title, words, y: r.top + r.height / 2, x: edge ? innerWidth : Math.min(r.right, innerWidth) };
    }), parts);
    const shot = img(await page.screenshot({ clip: { x: 0, y: 0, width: 360, height } }), 330), s = 330 / 360;
    let last = -99;
    await board(page, name, `<div class="parts">${shot}${rows.map(r => {
        const y = Math.max(r.y * s, last + 62); last = y;   // names never overlap: the line steps down with its words
        return `<i class="lead" style="left:${r.x * s}px; width:${346 - r.x * s}px; top:${r.y * s}px"></i><div class="part" style="left:356px; right:0; top:${y - 9}px"><b>${r.title}</b>${r.words}</div>`;
    }).join('')}</div>`);
}

test('colour: every meaning in its colour', async ({ page }) => {
    const kinds = [['early', '☀️ Early'], ['late', '🌙 Late'], ['night', '🦉 Night'], ['spare', '📋 Spare'], ['rdw', '💼 RDW'], ['al', '🏖️ AL'], ['sick', '🪑 Absent'], ['other', '🏷️ Other']];
    const one = (/** @type {string} */ style, /** @type {string} */ words, /** @type {string} */ name, cls = '') => `<div class="one"><span class="k ${cls}" style="${style}">${words}</span><span>${name}</span></div>`;
    const quiet = (/** @type {string} */ k, /** @type {string} */ ink) => `color:var(${ink}); background:color-mix(in oklab, var(${k}) 10%, white); box-shadow:inset 0 0 0 1px color-mix(in oklab, var(${k}) 38%, white)`;
    await board(page, 'colour', `<h2>A tint is a kind of day</h2><div class="row">
        ${kinds.map(([k, w]) => `<span class="k tint pn-k--${k}">${w}</span>`).join('')}<span class="k" style="box-shadow:inset 0 0 0 1px var(--border-mid); color:var(--text-mid)">🏠 Rest</span></div>
        <h2>How something stands</h2><div class="row">${one(quiet('--success-green', '--success-text'), '✓ Saved', '<b>Green</b>: good news')}${one(quiet('--orange', '--orange-text'), '⚠ Check first', '<b>Orange</b>: a warning')}
        ${one('color:var(--error-text); background:var(--error-bg); box-shadow:inset 0 0 0 1px color-mix(in oklab, var(--error-red) 38%, white)', '⚠ Not saved', '<b>Red</b>: failed, or destroys')}${one('color:var(--text-mid); background:var(--surface-sunken)', 'Couldn’t check', '<b>Grey</b>: no verdict')}</div>
        <h2>Everything else</h2><div class="row">${one('background:var(--primary-blue); color:white', 'Save', '<b>Solid navy</b>: an action')}${one('color:var(--primary-blue); background:white; box-shadow:inset 0 0 0 2.5px var(--accent-gold)', '10', '<b>Gold</b>: now, or here')}
        ${one('color:var(--primary-blue); background:color-mix(in oklab, var(--primary-blue) 7%, white)', 'Cancel', '<b>A breath of navy</b>: quiet, or marked')}${one('background:white; box-shadow:inset 0 0 0 1px var(--border-light)', 'Words', '<b>Paper</b>: nothing')}</div>`);
});

test('shape: what each shape says, and the corners', async ({ page }) => {
    const navy = 'color:var(--primary-blue); background:color-mix(in oklab, var(--primary-blue) 7%, white)';
    const corner = (/** @type {number} */ r, /** @type {string} */ words) => `<div class="one"><span style="width:84px; height:64px; background:var(--surface); box-shadow:inset 0 0 0 1px var(--border-mid); border-radius:${r}px"></span><span><b>${r}px</b><br>${words}</span></div>`;
    await board(page, 'shape', `<div class="row" style="gap:36px">
        <div class="one"><span style="display:flex; gap:12px">${['‹', '›', '?', '✕'].map(c => `<span style="display:grid; place-items:center; width:36px; height:36px; border-radius:50%; font-weight:600; font-size:16px; ${navy}">${c}</span>`).join('')}</span><span><b>A circle</b> is a control</span></div>
        <div class="one"><span style="display:flex; gap:8px; padding:6px 0">${['2027', '6 days left'].map(w => `<span style="padding:3px 10px; border-radius:var(--radius-pill); font-size:13px; font-weight:600; ${navy}">${w}</span>`).join('')}</span><span><b>A pill</b> is a state</span></div>
        <div class="one"><span style="display:flex; gap:12px">${['al|🏖️', 'early|☀️', 'spare|📋'].map(x => x.split('|')).map(([k, e]) => `<span class="tint pn-k--${k}" style="display:grid; place-items:center; width:40px; height:40px; border-radius:10px; font-size:20px">${e}</span>`).join('')}</span><span><b>A rounded square</b> is a thing</span></div></div>
        <h2>The corners</h2><div class="row">${corner(7, 'a chip in a list')}${corner(10, 'a tile')}${corner(12, 'a button, a field')}${corner(14, 'a card')}${corner(24, 'a sheet, a bar')}</div>`);
});

// One test a state, in one worker: each opens its page afresh, and the last sets the pieces side by side.
test.describe.serial('states: each one as the app shows it', () => {
    /** @type {string[]} */
    const cells = [];
    for (const [title, words, state, sel, pad = 4, tall] of /** @type {[string, string, string, string, number?, number?][]} */ ([
        ['Today', 'the gold ring', 'calendar-month', '.calendar-day.today'],
        ['Chosen', 'raised paper in its track', 'calendar-team', '.grade-tabs'],
        ['Marked', 'your own row: a breath of navy', 'calendar-team', '.team-table tr.tv-my-row th.tv-name-col', 0],
        ['Being changed', 'the tint of what it becomes, and a 2px edge', 'admin-editing', '.day-row[data-date="2026-12-10"]'],
        ['Changed', 'its kind’s tile, and its tag', 'admin-week', '.day-row[data-date="2026-12-08"]'],
        ['Yours, not yet kept', 'gold with a dashed edge', 'pay-first', '.roster-row--unsaved'],
        ['Cannot be chosen', 'dashed, and the word struck', 'admin-week', '.day-row.selected :has(> .pill-annual_leave)', 4, 42],
        ['Refused', 'the error’s ink, and why', 'settings-password-error', '#pwFeedback'],
        ['A warning', 'orange, and ⚠', 'settings', '#passwordNudge'],
        ['Good news', 'its ✓ on green, and the way back', 'admin-saved', '#saveToast', 0],
        ['Destroys', 'red for the act', 'admin-discard', '.dialog-actions'],
        ['Empty', 'one quiet line', 'calendar-circular-none', '.doc-viewer-empty'],
    ])) test(title, async ({ page }) => {
        if (state === 'calendar-month') await page.clock.setFixedTime(SEPTEMBER);
        await STATES[state](page);
        // A Sunday, ticked: leave, a shift and absence cannot be recorded on one.
        if (sel.includes('.selected')) { await page.locator('.day-row input[type="checkbox"]').first().evaluate(e => e.click()); await page.waitForTimeout(500); }
        cells.push(`<div>${await piece(page, sel, pad, tall)}<p><b>${title}</b>: ${words}</p></div>`);
    });
    test('side by side', async ({ page }) => board(page, 'states', `<div class="states">${cells.join('')}</div>`));
});

test('page: a card page, its parts named', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 960 }); await page.clock.setFixedTime(SEPTEMBER);
    await STATES.settings(page); await page.waitForTimeout(800);
    // Work Email and Password open by themselves while they need doing.
    for (const id of ['contact', 'password']) if (await page.locator(`#${id}Chevron`).evaluate(e => e.closest('.card')?.querySelector('.card-collapsible-body')?.classList.contains('open'))) { await page.locator(`#${id}Chevron`).click(); await page.waitForTimeout(500); }
    await named(page, 'page', [
        ['#navMenuBtn', 'The masthead', 'The same on every page: the menu, the app’s icon, its name.', 'edge'],
        ['.sp-page-head', 'The page’s head', 'Its tile in its own colour, its name at 18px, one quiet line. The sheet starts here, with 24px corners.'],
        ['#settingsSummary', 'What needs you', 'Orange until it is done, and then one slim green line. Each row opens its section.'],
        ['#contactCard', 'Folded sections', 'One white list, a hairline between. Each still says what it is for, and where it stands in a pill.'],
        ['#notifToggleHeader', 'A section, open', 'Straight on the sheet, never a card in a card. Its ? and its arrow are quiet circles.'],
        ['#notifEnableBtn', 'The act', 'The one solid navy thing: it finishes the section.'],
    ], 960);
});

test('pop-up: a box that answers, then leads on, its parts named', async ({ page }) => {
    await STATES['calendar-day-worked'](page); await page.waitForTimeout(600);
    await named(page, 'pop-up', [
        ['#nextMonth', 'The page', 'Still there, dimmed with navy. The day you asked about is lifted.'],
        ['#dayDetailClose', 'The head', 'Its title at 18px, one quiet line, and ✕.'],
        ['#dayDetailShift', 'The answer', 'One card in its subject’s colour: here, a late shift.'],
        ['#dayDetailActions a:not([hidden]), #dayDetailActions button:not([hidden])', 'Where you can go', 'One white list of 48px rows, each tile in the colour of the place it opens.'],
    ]);
});

test('space: a form’s gaps, measured', async ({ page }) => {
    await page.clock.setFixedTime(SEPTEMBER);
    await STATES.settings(page);
    const html = /** @type {RegExpExecArray} */ (/```html\n([\s\S]*?exampleOverlay[\s\S]*?)\n```/.exec(GUIDE))[1];
    const js = /** @type {RegExpExecArray} */ (/```js\n(import[\s\S]*?exampleOverlay[\s\S]*?)\n```/.exec(GUIDE))[1];
    await page.route('**/example-form.js', r => r.fulfill({ contentType: 'text/javascript', body: js }));
    await page.evaluate(async h => { document.body.insertAdjacentHTML('beforeend', `${h}<button type="button" id="exampleOpenBtn"></button>`); const f = '/example-form.js'; await import(f); }, html);
    await page.locator('#exampleOpenBtn').evaluate(b => b.click()); await page.waitForTimeout(700);
    /** Paint a gap and write its size in it. */
    await page.evaluate(() => {
        const panel = /** @type {HTMLElement} */ (document.querySelector('#exampleContent')), P = panel.getBoundingClientRect();
        const rect = (/** @type {string} */ s, i = 0) => panel.querySelectorAll(s)[i].getBoundingClientRect();
        const say = document.createElement('div'); say.style.cssText = 'position:fixed; inset:0; z-index:99999; pointer-events:none; font:700 11px/1 var(--font-sans); color:white'; document.body.append(say);
        const gap = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ n) => {
            const g = document.createElement('i'); g.style.cssText = `position:absolute; left:${x}px; top:${y}px; width:${w}px; height:${h}px; background:oklch(62% 0.2 25deg / 0.35)`;
            const t = document.createElement('b'); t.textContent = String(n); t.style.cssText = `position:absolute; left:${x + w / 2}px; top:${y + h / 2}px; transform:translate(-50%,-50%); padding:3px 5px; border-radius:7px; background:oklch(50% 0.2 25deg)`; say.append(g, t);
        };
        const L = P.left + parseFloat(getComputedStyle(panel).paddingLeft), W = P.right - L * 1 - parseFloat(getComputedStyle(panel).paddingRight);
        const title = rect('.dialog-title'), msg = rect('.dialog-message'), acts = rect('.dialog-btn'), last = rect('#exampleNote');
        const boxes = ['.fieldpick', '.date-trigger', '#exampleNote'].map(s => rect(s)), labels = [0, 1, 2].map(i => rect('label', i));
        const down = (/** @type {DOMRect} */ a, /** @type {DOMRect} */ b, /** @type {number} */ x, w = 34) => gap(L + x, a.bottom, w, b.top - a.bottom, Math.round(b.top - a.bottom));
        gap(L + W / 2 - 17, P.top, 34, title.top - P.top, Math.round(title.top - P.top));
        gap(P.left, boxes[0].top, L - P.left, boxes[0].height, Math.round(L - P.left));
        down(msg, labels[0], W / 2 - 17); labels.forEach((l, i) => down(l, boxes[i], W - 60)); down(boxes[0], labels[1], W / 2 - 17); down(boxes[1], labels[2], W / 2 - 17); down(last, acts, W / 2 - 17);
        gap(rect('.dialog-btn').right, acts.top, rect('.dialog-btn', 1).left - acts.right, acts.height, Math.round(rect('.dialog-btn', 1).left - acts.right));
    });
    const b = /** @type {{ x: number, y: number, width: number, height: number }} */ (await page.locator('#exampleContent').boundingBox());
    const clip = { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 };
    await board(page, 'space', `<div style="display:grid; place-items:center">${img(await page.screenshot({ clip }), clip.width)}</div>`);
});
