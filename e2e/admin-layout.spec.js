/**
 * admin-layout.spec.js — Admin (admin.html): how the page is drawn — readable chips and badges, the
 * Unsaved bar, and the desktop audit's layout, focus and hover.
 *
 * What more than one admin-*.spec.js file needs is in admin-helpers.js; the tests that span pages, and
 * the shared drawer, dialogs and sheets, are in pages.spec.js.
 */
import { test, expect, withRosterRows, withInventedMember } from './fixtures.js';
import { seedSession, clickInView, seedMemberSession, isTouchProject, scaleText, pastDoubleTap, waitForOverlayAtRest, clippedText, panelAtRest } from './helpers.js';
import { teamMembers, getBaseShift } from '../roster-data.js';
import { deskAdmin, unfoldBulkBar } from './admin-helpers.js';

/**
 * An element's text against its own background, as a WCAG contrast ratio — run in the page (`locator.evaluate`). Each
 * colour is resolved by painting it, so oklch and color-mix come out as the sRGB a reader sees. One copy for the two
 * readability checks below. @param {Element} el @returns {number}
 */
function textContrast(el) {
    const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
    /** @param {string} css */
    const rgb = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
    /** @param {number[]} c */
    const lum = (c) => c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
        .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const cs = getComputedStyle(el);
    const [hi, lo] = [lum(rgb(cs.color)), lum(rgb(cs.backgroundColor))].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

// A NAME IS FOUND BY LOOKING WHERE IT SHOULD BE (owner, 29 Dec 2026): the list ran in the roster's order, newest starters last.
test('admin: the names to record for run A to Z in each grade', async ({ page }) => {
    await withRosterRows(page, ['Z. Example', 'A. Aexample'].map(name => ({ name, currentWeek: 1, rosterType: 'main', role: 'CEA' })));
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    // Counts and the invented names only: a failure prints what it compares, and the rest are colleagues.
    const grades = await page.locator('#fieldMember optgroup').evaluateAll(gs => gs.map(g => {
        const names = [...g.querySelectorAll('option')].map(o => o.value);
        return { grade: /** @type {HTMLOptGroupElement} */ (g).label, outOfOrder: names.filter((n, i) => i > 0 && names[i - 1].localeCompare(n) > 0).length };
    }));
    expect(grades.length, 'premise: several grades').toBeGreaterThan(1);
    expect(grades.filter(g => g.outOfOrder)).toEqual([]);
});

test('a tips panel with more below the fold says so, and stops saying it at the bottom', async ({ page }) => {
    // The fade is a MASK on a scroll container: it appears in no screenshot the suite takes (no
    // baseline captures a scrolling panel), it changes no text, and no behavioural test could
    // notice it. So the one thing that can go wrong silently — the class never being applied, or
    // never being cleared — is pinned here, in the suite that runs on every branch.
    //
    // Change a Shift is the right panel: at 390px it is ~1,100px of content in a 765px box, and it
    // is the panel a member is most likely to be reading when they need the part below the fold.
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/admin.html');
    await page.locator('.btn-card-tips').first().click();

    const panel = page.locator('#tipsLightboxContent');
    await expect(panel).toBeVisible();
    // PREMISE: this panel really does overflow. Without it the assertion below would pass happily
    // on a panel that fits, which is the same test passing for the opposite reason.
    await expect.poll(async () => panel.evaluate(el => el.scrollHeight - el.clientHeight),
        { message: 'premise: the Change a Shift tips panel overflows at 390px' })
        .toBeGreaterThan(2);
    await expect(panel).toHaveClass(/\bhas-more\b/);

    const head = () => panel.evaluate(el => {
        const p = el.getBoundingClientRect(), x = /** @type {Element} */ (el.querySelector('#tipsLightboxClose')).getBoundingClientRect(),
            t = /** @type {Element} */ (el.querySelector('#tipsLbTitle')).getBoundingClientRect();
        return { closeTop: Math.round(x.top - p.top), titleTop: Math.round(t.top - p.top), titleToBody: Math.round(
            /** @type {Element} */ (el.querySelector('#tipsLbBody')).getBoundingClientRect().top - t.bottom),
            // the still block's own band under the title: what the tips scroll beneath
            bandUnderTitle: Math.round(/** @type {Element} */ (el.querySelector('.tips-lb-top')).getBoundingClientRect().bottom - t.bottom) };
    });
    await panelAtRest(panel);
    const atRest = await head();
    await panel.evaluate(el => { el.scrollTop = el.scrollHeight; });
    // And it goes once there is nothing more to read — a fade that never clears is a panel that
    // always claims to be hiding something.
    await expect(panel).not.toHaveClass(/\bhas-more\b/);
    // THE ✕ AND THE TITLE STAYED WHERE THEY WERE (laptop polish, 13 Nov 2026): they scrolled away with the
    // tips, leaving a long panel with no title and nothing to close it but Escape or the backdrop.
    const scrolled = await head();
    expect({ closeTop: scrolled.closeTop, titleTop: scrolled.titleTop }, 'the ✕ and the title do not move as the tips scroll')
        .toEqual({ closeTop: atRest.closeTop, titleTop: atRest.titleTop });
    expect(atRest.titleToBody, 'at rest the title keeps its gap above the tips').toBeGreaterThanOrEqual(15);
    expect(atRest.closeTop, 'and the ✕ sits where it always did, 14px from the top').toBe(14);
    expect(scrolled.bandUnderTitle, 'the tips scroll under a band below the title, not up against it').toBeGreaterThanOrEqual(15);
    await page.locator('#tipsLightboxClose').click();
    await expect(page.locator('#tipsLightbox')).toBeHidden();
});

// The collapsed AL card's one figure at 1–5 days left was brand gold on the chip's near-white ground,
// 1.69:1, while the banner inside the same card said the same thing in the darkened `--al-low`. No
// scan reached the state, so it is driven for real: 29 days of leave on days he is rostered to work.
test('admin: the leave-left chip in the card header is readable when only a few days remain', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-05T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    const me = teamMembers.find(/** @param {any} m */ m => m.name === 'G. Miller');
    /** @type {string[]} */
    const days = [];
    for (const d = new Date('2026-01-05T12:00:00'); days.length < 29; d.setDate(d.getDate() + 1)) {
        const s = getBaseShift(me, d);
        if (d.getDay() !== 0 && s && s !== 'RD' && s !== 'OFF') days.push(d.toISOString().slice(0, 10));
    }
    await page.addInitScript((docs) => {
        /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { docs });
    }, days.map((date, i) => ({ id: `al${i}`, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '' })));
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    const chip = page.locator('#alHeaderBalance');
    await expect(chip, 'premise: 1–5 days left').toHaveClass(/\bbalance-low\b/);
    const ratio = await chip.evaluate(textContrast);
    expect(ratio, '"2026: N left" at a low balance is under the 4.5:1 text floor').toBeGreaterThanOrEqual(4.5);
    // The colour itself, for the two balances that need one: the rules named the chip where it used to stand, and it stayed
    // leave's green at nothing left and at days over (24 Dec 2026).
    const inks = await chip.evaluate(el => {
        const ink = () => getComputedStyle(el).color;
        const probe = document.createElement('i');
        document.body.append(probe);
        const token = (/** @type {string} */ t) => { probe.style.color = `var(${t})`; return getComputedStyle(probe).color; };
        const low = ink();
        el.classList.replace('balance-low', 'balance-none');
        return { low, none: ink(), wantLow: token('--orange-text'), wantNone: token('--error-text') };
    });
    expect({ low: inks.low, none: inks.none }).toEqual({ low: inks.wantLow, none: inks.wantNone });
});

// Staging a saved change's removal puts "Removing" in the badge beside its date, in the badge's own
// colours — which were white on the bright orange, 2.16:1, the one pairing css-tokens.md forbids. The
// a11y scan never stages a removal. Since the owner's 10 Nov 2026 decision a tick on a saved row only
// selects it; a saved change is removed by selecting its own type again (admin-week-editor.js, the
// checkbox handler).
test('admin: the "Removing" badge on a saved day staged for removal is readable', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-10T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
            docs: [{ id: 'o1', memberName: 'G. Miller', date: '2026-11-12', type: 'rdw', value: '13:30-21:00', note: '' }],
        });
    });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    const row = page.locator('.week-panel .day-row[data-date="2026-11-12"]');
    await expect(row.locator('.overwrite-badge')).toContainText('Saved');
    await row.locator('.type-pill-btn[data-type="rdw"]').click();
    const badge = row.locator('.overwrite-badge');
    await expect(badge).toContainText('Removing');
    await badge.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));   // its fill eases between states
    const ratio = await badge.evaluate(textContrast);
    expect(ratio, 'the "Removing" badge is under the 4.5:1 text floor').toBeGreaterThanOrEqual(4.5);
    // …and Save, switched on below the screen, is navy once reached: Safari held its switched-off colour there (27 Dec 2026).
    const save = page.locator('#saveBtn');
    await expect(save).toBeEnabled();
    await save.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);   // the page moved under the mouse, and Save under it is its hover navy
    await expect(save).toHaveCSS('background-color', await page.evaluate(() => { const p = document.body.appendChild(document.createElement('i')); p.style.color = 'var(--primary-blue)'; const c = getComputedStyle(p).color; p.remove(); return c; }));
});

// A failed read shows two Retries at once — Saved Changes' and the week grid's, the second added
// "because this is the card they are looking at" — and only the first was styled: the rule was scoped
// to `.override-state`, so the week grid's rendered as plain grey text with no pointer.
// …and the two say the same thing of the same read (25 Dec 2026): with signal bars and no data the list said "You're
// offline" and the week "Couldn't load".
test('admin: the week grid\'s Try again looks like Saved Changes\' Try again, and both say why alike', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const other = await page.locator('#fieldMember').evaluate((el) => {
        const sel = /** @type {HTMLSelectElement} */ (el);
        return [...sel.options].find(o => o.value && o.value !== sel.value)?.value ?? '';
    });
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });   // no server answers it
    await page.locator('#fieldMember').selectOption(other);
    const week = page.locator('#retryWeekLink'), list = page.locator('#overrideTableBody .card-retry-btn');
    await expect(week, 'premise: the week grid offers a Retry').toHaveCount(1, { timeout: 10000 });
    await expect(list, 'premise: Saved Changes offers one too').toHaveCount(1);
    const look = (/** @type {import('@playwright/test').Locator} */ l) => l.evaluate(el => {
        const c = getComputedStyle(el);
        return [c.color, c.cursor, c.textDecorationLine, c.fontWeight, c.fontSize].join(' | ');
    });
    expect(await look(week)).toBe(await look(list));
    await expect(page.locator('#weekGrid')).toContainText('You’re offline — this person’s saved changes can’t be checked until you reconnect.');
    await page.locator('#overridesToggleHeader').click();
    await expect(page.locator('#overrideTableBody')).toContainText('You’re offline — saved changes can’t be checked until you reconnect.');
    // The list's Try again reads this member again, and both are drawn.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = false; });
    await list.click();
    await expect(page.locator('#weekGrid .day-row')).toHaveCount(7);
    await expect(list).toHaveCount(0);
});

// With "reduce motion" on, the drawer, every lightbox and the notices appear without moving — and the
// over-limit confirm bar still slid up its full height while the save toast rose 20px.
test('admin: with reduce motion on, the over-limit bar and the save toast appear without sliding', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const animating = () => page.evaluate(() => ['alConfirmBar', 'saveToast'].map(id => {
        const el = /** @type {HTMLElement} */ (document.getElementById(id));
        el.classList.add('visible');
        const n = el.getAnimations().length;   // flushes style, so a transition that just started is counted
        el.classList.remove('visible');
        return [id, n];
    }));
    // CONTROL: with no preference set both do move, so the zero below is the preference's doing.
    for (const [id, n] of await animating()) expect(n, `premise: #${id} animates its entrance without the preference`).toBeGreaterThan(0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const [id, n] of await animating()) expect(n, `#${id} still animates its entrance with reduce motion on`).toBe(0);
});

// The save toast and the Unsaved bar share the foot of the screen, and the toast was drawn over the bar's
// label and both of its buttons for four seconds, with taps passing through to buttons nobody could see
// (css-admin-ops-10). Apply no longer raises the toast (admin-1: it confirms a SAVE), so the case left is
// a recorded booking deleted while week edits are staged; with nothing staged the toast keeps its place.
for (const staged of [true, false]) {
    test(`admin: a delete's toast ${staged ? 'rises clear of the Unsaved bar' : 'keeps its place at the foot with nothing staged'}`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2026-11-10T09:00:00Z'));
        await seedMemberSession(page, 'G. Miller');   // a real user, so the delete is not refused
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
                docs: [{ id: 'a1', memberName: 'G. Miller', date: '2026-03-02', type: 'annual_leave', value: 'AL', note: '' }],
            });
        });
        await page.setViewportSize({ width: 375, height: 800 });
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await page.locator('#fieldMember').selectOption('G. Miller');
        if (staged) {
            const row = page.locator('.week-panel .day-row[data-date="2026-11-10"]');
            await row.locator('.col-check input').click();
            await row.locator('.type-pill-btn[data-type="annual_leave"]').click();
        }
        await expect(page.locator('#stagedBar'), 'premise: the Unsaved bar is up only with an edit staged')[staged ? 'toBeVisible' : 'toBeHidden']();
        await page.locator('#alToggleHeader').click();
        // Folded, this row's arrow is bare, as every folded row's (SATIN_DESIGN_LANGUAGE.md §3.4); open, it is a control in its circle.
        await expect(page.locator('#alBookedChevron')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        await page.locator('#alBookedToggle').click();
        await expect(page.locator('#alBookedChevron')).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
        const del = page.locator('#alBookedBody .btn-period-delete').first();
        await del.click();
        await pastDoubleTap(page);
        await del.click();
        const toast = page.locator('#saveToast');
        await expect(toast, 'premise: the delete raised the toast').toHaveClass(/\bvisible\b/);
        const g = await toast.evaluate(async el => {
            await Promise.all(el.getAnimations().map(a => a.finished));   // it rises as it appears
            const bar = /** @type {HTMLElement} */ (document.getElementById('stagedBar'));
            return { toast: el.getBoundingClientRect().bottom, bar: bar.hidden ? null : bar.getBoundingClientRect().top,
                     foot: window.innerHeight };
        });
        if (staged) expect(g.toast, 'the toast is drawn over the Unsaved bar').toBeLessThanOrEqual(/** @type {number} */ (g.bar));
        else expect(g.foot - g.toast, 'with no bar to clear, the toast sits 24px from the foot').toBeCloseTo(24, 0);
    });
}

// "Unsaved: 2 days, 1 to remove" was `nowrap` and could not shrink, so at 360px the bar's Save button
// ran 22px off the screen — and with Android's large text, the plain "N days" state did the same.
test('admin: the Unsaved bar keeps Discard and Save on a 360px screen, removals staged, text large', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-10T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
            docs: [{ id: 'o1', memberName: 'G. Miller', date: '2026-11-12', type: 'rdw', value: '13:30-21:00', note: '' }],
        });
    });
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    // 1 to remove: a saved change is removed by selecting its own type again (owner, 10 Nov 2026).
    await page.locator('.week-panel .day-row[data-date="2026-11-12"] .type-pill-btn[data-type="rdw"]').click();
    for (const d of ['2026-11-10', '2026-11-11']) {
        const row = page.locator(`.week-panel .day-row[data-date="${d}"]`);
        await row.locator('.col-check input').click();
        await row.locator('.type-pill-btn[data-type="annual_leave"]').click();
    }
    await expect(page.locator('#stagedCount')).toHaveText('2 days, 1 to remove');
    const fit = () => page.evaluate(() => {
        const label = /** @type {HTMLElement} */ (document.querySelector('.staged-bar-label'));
        return { vw: document.documentElement.clientWidth, labelOverflow: label.scrollWidth - label.clientWidth,
            buttons: ['stagedDiscardBtn', 'stagedSaveBtn'].map(id => [id, Math.round(/** @type {HTMLElement} */ (document.getElementById(id)).getBoundingClientRect().right)]) };
    });
    for (const scale of [1, 1.3]) {
        if (scale !== 1) await scaleText(page, scale);
        const f = await fit();
        for (const [id, right] of f.buttons) expect(right, `${id} runs off the screen at ${scale}× text`).toBeLessThanOrEqual(f.vw);
        expect(f.labelOverflow, `"Unsaved: …" runs out of its own box, under the buttons, at ${scale}× text`).toBeLessThanOrEqual(0);
    }
});

// A name was one unbreakable piece, in a box that could not be narrower than it: at 2× the reasons beside it went off the screen too (2 Jan 2027).
test('admin: the line beside Save stays on a 360px screen with a long name and large text', async ({ page }) => {
    const name = await withInventedMember(page, { name: 'W. Featherstonehaugh-Exampleton', currentWeek: 3 });
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true }; });
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/admin.html?date=2026-11-10');
    await page.locator('#fieldMember').selectOption(name);
    await page.locator('.week-panel .day-row[data-date="2026-11-11"] .day-cb').click();
    await page.locator('.week-panel .day-row[data-date="2026-11-11"] .type-pill-btn[data-type="sick"]').click();
    const line = page.locator('#gridPreview');
    await expect(line).toContainText(name);
    for (const scale of [1, 2]) {
        if (scale !== 1) await scaleText(page, scale);
        const [right, edge] = await line.evaluate(el => [Math.max(...[...el.querySelectorAll('strong, li')].map(x => x.getBoundingClientRect().right)), el.getBoundingClientRect().right]);
        expect(right, `at ${scale}× text`).toBeLessThanOrEqual(edge);
    }
});

// SAVED CHANGES ROWS ARE ROWS (v23.12, owner review)
// Measured before the change at 375px: 76px on a desktop pointer and ~110px on a phone, for two
// lines of 13px text — because Edit and Delete were stacked in a column and the touch block raised
// each to 36px, so the actions cluster set the height of every row. The recorded-dates list beside
// it had just been brought to 46px. This pins the shape that fixed it: the two controls side by
// side at 44px, the row no taller than the pair of them plus its padding, and the member's name
// stated once at the top rather than on every row of a single-member list.
test('admin: a Saved Changes row is one row — controls side by side, under 64px', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {
            docs: [
                { id: 'a', memberName: 'G. Miller', date: '2026-09-01', type: 'sick',  value: 'SICK', note: '' },
                { id: 'b', memberName: 'G. Miller', date: '2026-09-08', type: 'shift', value: '15:15-23:55', note: '' },
            ],
        });
    });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#overridesToggleHeader').click();
    // The list is newest first (whole-app check, 10 Nov 2026 — it had been in whatever order the
    // member's read arrived), so the 1 September row is found by its date, not by its place.
    await expect(page.locator('.override-card .btn-edit').first(), 'newest first').toHaveAttribute('data-date', '2026-09-08');
    const card = page.locator('.override-card').filter({ has: page.locator('.btn-edit[data-date="2026-09-01"]') });
    await expect(card).toBeVisible();

    const g = await card.evaluate(el => {
        const r = sel => /** @type {HTMLElement} */ (el.querySelector(sel)).getBoundingClientRect();
        // The TARGET, not the drawn circle: Satin (Admin's only design since 2.9) draws each control 36px and reaches 4px
        // past it on every side (admin.css), so a press is read off the point the browser hits, as a finger meets it.
        el.scrollIntoView({ block: 'center' });   // the browser answers only for a point on the screen
        const tall = (/** @type {string} */ sel) => {
            const c = /** @type {HTMLElement} */ (el.querySelector(sel)), b = c.getBoundingClientRect(), x = b.left + b.width / 2;
            const go = (/** @type {number} */ dy) => { let n = 0; for (let i = 1; i <= 40; i++) { const h = document.elementFromPoint(x, b.top + b.height / 2 + dy * i); if (!h || !c.contains(h)) break; n = i; } return n; };
            return go(-1) + go(1) + 1;
        };
        return {
            row:   Math.round(el.getBoundingClientRect().height),
            dir:   getComputedStyle(/** @type {HTMLElement} */ (el.querySelector('.oc-actions'))).flexDirection,
            edit:  r('.btn-edit'), del: r('.btn-delete'), editTarget: tall('.btn-edit'), delTarget: tall('.btn-delete'),
        };
    });
    expect(g.dir, 'Edit and Delete sit side by side').toBe('row');
    expect(g.editTarget, 'Edit keeps its 44px target').toBeGreaterThanOrEqual(44);
    expect(g.delTarget,  'Delete keeps its 44px target').toBeGreaterThanOrEqual(44);
    expect(Math.abs(g.edit.top - g.del.top), 'and they share a line').toBeLessThan(2);
    expect(g.row, 'the row is sized by its content, not a stacked control cluster').toBeLessThan(64);

    // THE TICK IS A THUMB'S 44px TOO (device audit, Dec 2026): it was the bare 22px box beside two 44px squares. The
    // box keeps the app's drawn size — the label round it is the target — and its own name, and a press near the
    // target's edge, well off the box, ticks it.
    const tick = card.locator('.row-select');
    const measure = () => tick.evaluate(el => {
        el.scrollIntoView({ block: 'center' });
        const box = el.getBoundingClientRect(), hit = /** @type {HTMLElement} */ (el.closest('label')).getBoundingClientRect();
        return { box: [box.width, box.height], hit: { x: hit.x, y: hit.y, w: hit.width, h: hit.height } };
    });
    let t = await measure();
    expect(t.hit.w, 'the tick\'s target is 44px wide').toBeGreaterThanOrEqual(44);
    expect(t.hit.h, 'and 44px tall').toBeGreaterThanOrEqual(44);
    expect(Math.max(...t.box), 'the drawn box stays the app\'s size, not the target\'s').toBeLessThanOrEqual(22);
    await expect(tick).toHaveAccessibleName('Select G. Miller 1 September 2026');
    await page.mouse.click(t.hit.x + 3, t.hit.y + t.hit.h / 2);
    await expect(tick, 'a press at the target\'s edge ticks the row').toBeChecked();
    await expect(page.locator('#bulkDeleteBtn'), '…and offers to delete it').toBeVisible();
    t = await measure();   // Delete selected has joined the toolbar above, which can move the row
    await page.mouse.click(t.hit.x + t.hit.w - 3, t.hit.y + 3);
    await expect(tick, 'and at its far corner, unticks it').not.toBeChecked();

    // The controls kept their names — the glyph alone has none — and say the date as the row does.
    await expect(card.locator('.btn-edit')).toHaveAttribute('aria-label', /^Edit G\. Miller 1 September 2026$/);
    await expect(card.locator('.btn-delete')).toHaveAttribute('aria-label', /^Delete G\. Miller 1 September 2026$/);

    // One member on screen: the name is not repeated on every row…
    await expect(card.locator('.oc-member')).toBeHidden();
    // …and returns for All staff, where it is what tells the rows apart.
    await page.locator('#showAllOverridesBtn').click();
    await expect(page.locator('#showAllOverridesBtn')).toHaveText('This person only');
    await expect(page.locator('.override-card').first().locator('.oc-member')).toBeVisible();
});

// "TODAY" AND "✓ SAVED" ON ONE DATE LINE (polish pass, owner report from a Galaxy)
// A row that is both today and already saved carries two chips on its date line, and under Android
// text scaling that line wraps. As inline text the saved badge's vertical padding did not count
// towards its line, so the wrapped chip sat directly under "Today" — measured 0.17px apart at 390px
// and the owner's ~1.11× text, 1.09px at 412px / 1.3×. The date line is now a wrapping flex row with
// a row gap. Asserted as GEOMETRY because both chips are present and correct either way: nothing
// but their boxes can tell a clear gap from two chips touching. Run at 1.3×, not 1.11×: at 390px the
// 1.11× line wraps by 1.2px of text width, which CI's Chromium drew narrower, so the chips sat on one
// line and there was no gap to measure (10 Nov 2026). At 1.3× they need 21px more than the line has,
// and the old `display: block` line still puts them 0.4px apart.
// SATIN (Admin's only design since 2.9) draws today as the date's number in a pill, a shorter line: it wraps at 320px under
// 1.3× text, not at 390px, so the fixture is the narrow phone.
test('admin: a row that is today AND saved keeps a clear gap between its two chips when they wrap', async ({ page }, testInfo) => {
    test.skip(!isTouchProject(testInfo), 'the stacked date line is the touch layout');
    await page.clock.setFixedTime(new Date('2026-07-15T09:00:00Z'));
    await page.setViewportSize({ width: 320, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true,
            docs: [{ id: 't1', memberName: 'G. Miller', date: '2026-07-15', type: 'rdw', value: '14:45-23:55', note: '' }] };
    });
    await page.goto('/admin.html');
    await page.locator('#fieldMember').selectOption('G. Miller');
    const row = page.locator('.week-panel .day-row.today');
    await expect(row.locator('.overwrite-badge')).toBeVisible();
    await scaleText(page, 1.3);
    // In Satin today is the date's number in the navy pill, and the "Today" word is for a
    // screen reader alone, so the two chips on the line are that pill and the Saved one.
    const g = await row.evaluate((r) => {
        const t = /** @type {Element} */ (r.querySelector('.sp-today-num')).getBoundingClientRect();
        const b = /** @type {Element} */ (r.querySelector('.overwrite-badge')).getBoundingClientRect();
        return { wrapped: b.top >= t.bottom - 1, gap: b.top - t.bottom };
    });
    expect(g.wrapped, 'the fixture must actually wrap the two chips, or the gap proves nothing').toBe(true);
    expect(g.gap, 'the wrapped saved chip must not touch the Today chip').toBeGreaterThanOrEqual(3);
});

// THE DESKTOP AUDIT (Nov 2026)
// Admin is the page most used at a desk, and the audit measured it at the station PC's sizes
// (1366×768, 1536×864, 1920×1080) rather than at the phone width every earlier pass started from. Each
// test below is GEOMETRY or a computed style read off the rendered page, because every one of these
// defects was invisible to a behavioural assertion: the DOM said the right thing while the pixels hid
// it, squashed it or put it 400px from where the reader was looking. Desktop-only where the subject is
// a mouse or a wide window; a phone's own layout is held by the tests above.

/** A token's resolved colour, serialised as the page serialises an outline that uses it.
 *  @param {import('@playwright/test').Page} page @param {string} name */
const tokenColour = (page, name) => page.evaluate((n) => {
    const el = document.createElement('i'); el.style.color = `var(${n})`; document.body.append(el);
    const c = getComputedStyle(el).color; el.remove(); return c;
}, name);

/** Wait until `loc` has no transition running — two frames first, so a change the last input has
 *  only just caused (a hover, a class) has had the chance to START. A read taken mid-transition, or
 *  before one begins, sees neither state, and a check that something did NOT change passes on it.
 *  @param {import('@playwright/test').Locator} loc */
async function settled(loc) {
    await loc.page().evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect.poll(() => loc.evaluate(el => el.getAnimations().length), { message: 'its transitions finish' }).toBe(0);
    return loc;
}

test('admin: the side column SCROLLS to the Record button, rather than squashing its cards (1366×768)', async ({ page }, info) => {
    // A `.card` is `overflow: hidden`, so as a flex item its automatic minimum height is 0: the sticky
    // column shrank its cards to fit itself and never overflowed. With Record Annual Leave open the
    // Record button was cut off below a clipped card — 175px of it at this size — with nothing to
    // scroll, and the wheel moved nothing. `elementFromPoint` is the honest reading: a button can be
    // in the DOM, enabled and "visible", and still not be what a click there would hit.
    test.skip(isTouchProject(info), 'the sticky two-column layout and a mouse wheel');
    await deskAdmin(page, { width: 1366, height: 768 });
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    const side = page.locator('.col-side');
    expect(await side.evaluate(el => el.scrollHeight - el.clientHeight),
        'the open card makes the column taller than the window, so it must overflow — not squash').toBeGreaterThan(50);
    // …AND IT SAYS SO (laptop polish, 13 Nov 2026): nothing showed that the column scrolls, and on a Mac
    // the overlay scrollbar stays hidden until used. The fade every scrolling panel wears, until the end.
    const fade = () => side.evaluate(el => ({ more: el.classList.contains('has-more'), mask: getComputedStyle(el).maskImage }));
    await expect.poll(fade, { message: 'the column fades at its foot while there is more below' })
        .toEqual({ more: true, mask: expect.stringContaining('linear-gradient') });
    const box = /** @type {{x:number,y:number,width:number,height:number}} */ (await side.boundingBox());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 2000);
    // At the end the foot stops fading; the top fades now, as the column has scrolled (the test after this one).
    await expect.poll(fade, { message: 'and stops fading at its foot once the end is reached' })
        .toEqual({ more: false, mask: expect.not.stringContaining('100%') });
    await expect.poll(() => page.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.getElementById('alSaveBtn')).getBoundingClientRect();
        const s = /** @type {HTMLElement} */ (document.querySelector('.col-side')).getBoundingClientRect();
        const hit = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        return { inColumn: b.top >= s.top - 1 && b.bottom <= s.bottom + 1, inWindow: b.bottom <= innerHeight, hit: hit?.id ?? '' };
    }), { message: 'after the wheel the Record button is in view, and is what a click there hits' })
        .toEqual({ inColumn: true, inWindow: true, hit: 'alSaveBtn' });
    // Every card keeps its own height: none is clipped by its own `overflow: hidden`.
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.col-side > .card')]
        .filter(c => c.scrollHeight - c.clientHeight > 1).map(c => c.id));
    expect(clipped, 'a card in the side column is squashed below its content').toEqual([]);
});

// THE COLUMN'S TOP FADES WHILE IT IS SCROLLED, AND A PICKED RANGE BRINGS ITS RECORD BUTTON INTO VIEW (laptop audit,
// Dec 2026). Scrolled inside itself, the side column cut Record Annual Leave square under the Staff member bar; and
// with a range picked at 1366×768 the Record button sat below the column's foot, nothing saying the next step was
// there. The fade is a MASK, which no screenshot in the suite takes and no behaviour shows, so the class and the
// computed mask are read: on while scrolled, gone at the top again. At 1366×650: Satin
// folds Many days at once on a computer, and at 768 the open card's Record button already fits the column.
test('admin: the side column fades at its top only while scrolled, and a picked leave range brings Record into view (1366×650)', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the sticky two-column layout');
    await deskAdmin(page, { width: 1366, height: 650 });
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    const side = page.locator('.col-side');
    const state = () => side.evaluate(el => ({ scrolled: el.classList.contains('is-scrolled'), mask: getComputedStyle(el).maskImage }));
    const FOOT = 'linear-gradient(rgb(0, 0, 0) calc(100% - 32px), rgba(0, 0, 0, 0))';
    await expect.poll(state, { message: 'unscrolled, the top is not faded — only the foot' }).toEqual({ scrolled: false, mask: FOOT });
    const record = page.locator('#alSaveBtn');
    const inColumn = () => page.evaluate(() => {
        const b = /** @type {HTMLElement} */ (document.getElementById('alSaveBtn')).getBoundingClientRect();
        const s = /** @type {HTMLElement} */ (document.querySelector('.col-side')).getBoundingClientRect();
        return b.top >= s.top && b.bottom <= Math.min(s.bottom, innerHeight);
    });
    expect(await inColumn(), 'premise: with the card open the Record button is below the column\'s foot').toBe(false);

    // A whole range picked: the column scrolls just far enough to show Record — and is then scrolled, so its top fades.
    await page.locator('#alRpGrid .rp-day[data-iso="2026-07-27"]').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-07-30"]').click();
    await expect(record).toBeEnabled();
    await expect.poll(inColumn, { message: 'the Record button is brought into view inside the column' }).toBe(true);
    const BOTH = 'linear-gradient(rgba(0, 0, 0, 0), rgb(0, 0, 0) 24px, rgb(0, 0, 0) calc(100% - 32px), rgba(0, 0, 0, 0))';
    const TOP = 'linear-gradient(rgba(0, 0, 0, 0), rgb(0, 0, 0) 24px)';
    await expect.poll(state, { message: 'scrolled with more below, the column fades at its top AND its foot' })
        .toEqual({ scrolled: true, mask: BOTH });
    await side.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect.poll(state, { message: 'at its end, the top alone' }).toEqual({ scrolled: true, mask: TOP });

    await side.evaluate(el => { el.scrollTop = 0; });
    await expect.poll(state, { message: 'back at the top, the top fade goes' }).toEqual({ scrolled: false, mask: FOOT });
});

// A SHORT LAPTOP WINDOW SHOWS THE WEEK, NOT JUST ITS CONTROLS (laptop polish, 13 Nov 2026). At 1280×593 —
// a 1920-pixel laptop at Windows' 150% — 474px stood above Sunday and the window showed two days of seven.
// The bulk bar and the rows were sized for a tall desk and a thumb; with a mouse on a short window the
// spacing tightens (no control moves) and a row is 42px, so three days show at 593 and four at 650. Satin (Admin's only
// design since 2.9) draws a row as a 52px tile and folds Many days at once on a computer (admin-week-head.js), so the
// days asked for are met another way: what is held is the days, and legacy's 42px row went with it.
for (const [width, height, days] of /** @type {const} */ ([[1280, 593, 3], [1366, 650, 4]])) {
    test(`admin laptop: the opening screen shows ${days} days of the week at ${width}×${height}`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a laptop window and a mouse');
        await deskAdmin(page, { width, height });
        const g = await page.evaluate(() => {
            const rows = [...document.querySelectorAll('.day-row')];
            return { whole: rows.filter(r => r.getBoundingClientRect().bottom <= innerHeight).length,
                rowH: rows[0].getBoundingClientRect().height };
        });
        expect(g.whole, 'whole days on the opening screen').toBeGreaterThanOrEqual(days);
        expect(g.rowH, 'a row is a mouse\'s tile, not a thumb\'s tall one').toBeLessThanOrEqual(56);
    });
}

test('admin: a save error is never under the Unsaved bar — scrolled to, or at the very end of the page (1366×768)', async ({ page }, info) => {
    // The bar is fixed over the foot of the screen and nothing reserved its height: the save error,
    // brought into view with block: 'nearest', stopped exactly behind it, and at the end of the page
    // there was nowhere further to scroll. The row turned red and the reason was hidden.
    test.skip(isTouchProject(info), 'a desk-sized window; the phone has the same reserve but its own layout');
    await deskAdmin(page, { width: 1366, height: 768 });
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await tue.locator('label.col-day').click();
    await tue.locator('.pill-shift').click();
    // The words under the press are never replaced by it: leaving the time box runs the bar's update in the middle of the press,
    // and Safari then drops the click. Watched, so every browser sees what only Safari acts on.
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__rewritten = 0;
        new MutationObserver(r => { w.__rewritten += r.length; }).observe(/** @type {Element} */ (document.getElementById('stagedSaveBtn')), { childList: true, characterData: true, subtree: true }); });
    await tue.locator('.day-start').fill('');
    await tue.locator('.day-end').fill('');
    await page.locator('#stagedSaveBtn').click();
    expect(await page.evaluate(() => /** @type {any} */ (window).__rewritten), 'Save\'s words written again though they had not changed').toBe(0);
    const feedback = page.locator('#formFeedback');
    await expect(feedback).toContainText('fill in the start and end time');
    const gap = () => page.evaluate(() => {
        const f = /** @type {HTMLElement} */ (document.getElementById('formFeedback')).getBoundingClientRect();
        const bar = /** @type {HTMLElement} */ (document.getElementById('stagedBar')).getBoundingClientRect();
        return Math.round(bar.top - f.bottom);
    });
    await expect.poll(gap, { message: 'the message, scrolled to, ends above the bar' }).toBeGreaterThanOrEqual(0);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(gap, { message: 'and at the end of the page it still clears the bar' }).toBeGreaterThanOrEqual(0);
});

// APPLY IS GREYED OUT UNTIL IT CAN ACT, AND SAYS WHY (owner, Nov 2026). The audit above left Apply live,
// refusing a press with something missing in a line under it; the owner chose Save changes' own pattern
// instead — greyed out until it can do something, the reason in the line beneath. A phone and a desk
// alike, so this runs on both projects. The Sunday refusal below is the one a press still finds.
test('admin: Apply is greyed out until a day is ticked AND a type is chosen, and the line under it says which is missing', async ({ page }, info) => {
    await deskAdmin(page, isTouchProject(info) ? { width: 393, height: 851 } : { width: 1366, height: 768 });
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    const apply = page.locator('#bulkApplyBtn');
    const why = page.locator('#bulkApplyHint');
    const al = page.locator('#bulkTypePills .pill-annual_leave');
    // Nothing ticked, no type: greyed out the way Save changes is, which nothing is staged for either.
    await expect(apply).toBeDisabled();
    await expect(why).toHaveText('Tick at least one day and choose a type');
    await expect(page.locator('#saveBtn'), 'premise: Save changes is greyed out too').toBeDisabled();
    const look = (/** @type {string} */ sel) => page.locator(sel).evaluate(el => ({ opacity: getComputedStyle(el).opacity, cursor: getComputedStyle(el).cursor }));
    expect(await look('#bulkApplyBtn'), 'Save\'s own disabled look, not a new one').toEqual(await look('#saveBtn'));
    // A screen reader reads the reason straight after the button, as it does Save's.
    const tree = (await page.locator('#bulkBar').ariaSnapshot()).split('\n').map(l => l.trim());
    // The step's number and Satin's "·" after it are drawn for the eye and hidden from a screen reader (aria-hidden,
    // 16 Dec 2026): the button's name is what it does, not "3 · Apply" (before, "3Apply to ticked days").
    const at = tree.findIndex(l => /^- button "Apply to ticked days" \[disabled\]/.test(l));
    expect(at, 'Apply is in the tree, unavailable').toBeGreaterThan(-1);
    expect(tree[at + 1], 'and the next thing read is why').toBe('- paragraph: Tick at least one day and choose a type');
    // The line sits under the button, read with it. Today's design started it at the button's left edge, not centred under
    // the bar; Satin draws Apply the bar's whole width with its words centred, and centres
    // the line under them (admin.css), so it is held to the button's middle.
    const geo = await page.evaluate(() => {
        const a = /** @type {HTMLElement} */ (document.getElementById('bulkApplyBtn')).getBoundingClientRect();
        const h = /** @type {HTMLElement} */ (document.getElementById('bulkApplyHint'));
        const r = document.createRange(); r.selectNodeContents(h); const t = r.getBoundingClientRect();
        return { below: Math.round(t.top - a.bottom), centre: Math.round((t.left + t.width / 2) - (a.left + a.width / 2)) };
    });
    expect(geo.below, 'directly under Apply').toBeGreaterThanOrEqual(0);
    expect(geo.below, 'directly under Apply').toBeLessThan(16);
    expect(Math.abs(geo.centre), 'centred under Apply\'s words').toBeLessThanOrEqual(1);

    // A type, nothing ticked.
    await clickInView(al);
    await expect(apply).toBeDisabled();
    await expect(why).toHaveText('Tick the days to apply it to');
    await clickInView(al);   // the same pill again puts the type back
    await expect(why).toHaveText('Tick at least one day and choose a type');
    // Days ticked, no type — one by its own box, then a whole run.
    await clickInView(page.locator('.day-row[data-date="2026-07-14"] .day-cb'));
    await expect(apply).toBeDisabled();
    await expect(why).toHaveText('Choose a type for the ticked day');
    await clickInView(page.locator('#bulkSelMonFri'));
    await expect(why).toHaveText('Choose a type for the ticked days');
    await expect(apply).toBeDisabled();
    // Both: it can act, and the line goes quiet, as Save's does when there is something to save.
    await clickInView(al);
    await expect(apply).toBeEnabled();
    await expect(apply).toContainText('Apply “Annual Leave” to ticked days');
    await expect(why).toHaveText('');
    // …and it really applies: the five weekdays take the leave, the weekend does not.
    await clickInView(apply);
    const staged = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.day-row')]
        .map(r => [/** @type {HTMLElement} */ (r).dataset.date, /** @type {HTMLElement} */ (r).dataset.type || ''])));
    expect(staged).toEqual({ '2026-07-12': '', '2026-07-13': 'annual_leave', '2026-07-14': 'annual_leave',
        '2026-07-15': 'annual_leave', '2026-07-16': 'annual_leave', '2026-07-17': 'annual_leave', '2026-07-18': '' });
    await expect(page.locator('#saveBtn')).toBeEnabled();
    // Its work done, Apply steps back and Save changes is the one navy act; the next change to the bar lights it again.
    await expect(apply, 'two navy acts, and the finished one the nearer').toBeDisabled();
    await clickInView(page.locator('.day-row[data-date="2026-07-18"] .day-cb'));
    await expect(apply, 'another day ticked: there is something to apply').toBeEnabled();
});

// A row's own pill can untick it — pressing the chosen type again takes the row back to nothing — and the
// bar follows. Its count was read only when a box or a bulk button changed, so it went on counting a day
// no longer ticked; with Apply's state read from the same count, that would leave Apply live over nothing.
test('admin: a day unticked by its own pill leaves the bulk bar\'s count, and Apply', async ({ page }, info) => {
    await deskAdmin(page, isTouchProject(info) ? { width: 393, height: 851 } : { width: 1366, height: 768 });
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await clickInView(tue.locator('.day-cb'));
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await clickInView(page.locator('#bulkTypePills .pill-rdw'));
    await expect(page.locator('#bulkSelCount')).toHaveText('1 day selected');
    await expect(page.locator('#bulkApplyBtn'), 'premise: a ticked day and a type').toBeEnabled();
    await clickInView(tue.locator('.pill-annual_leave'));
    await clickInView(tue.locator('.pill-annual_leave'));   // pressed again: the row goes back to nothing
    await expect(tue.locator('.day-cb'), 'premise: the row\'s own pill unticked it').not.toBeChecked();
    await expect(page.locator('#bulkSelCount'), 'the count follows the row').toHaveText('');
    await expect(page.locator('#bulkApplyBtn'), 'and Apply has nothing to act on').toBeDisabled();
    await expect(page.locator('#bulkApplyHint')).toHaveText('Tick the days to apply it to');
});

test('admin: a Sunday a type cannot go on greys Apply out too — the reason under it, before any press — and a working day beside it brings Apply back', async ({ page }, info) => {
    // The last refusal only a press used to find (owner, 8 Nov 2026): AL, Absent and Shift skip a Sunday
    // (the Sunday rule's layer 2), so a week whose only ticked day is the Sunday had nothing to apply,
    // and Apply looked ready until it was pressed. It is known before the press, so it is said before
    // it, the way the rest of Apply's reasons are (admin-bulk-apply.js). Layer 2 itself is unchanged: a
    // Sunday ticked among working days is still skipped by the apply, and the receipt says so.
    test.skip(isTouchProject(info), 'a desk-sized window');
    await deskAdmin(page, { width: 1366, height: 768 });
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    const apply = page.locator('#bulkApplyBtn');
    const hint = page.locator('#bulkApplyHint');
    const sunday = page.locator('.day-row[data-date="2026-07-12"]');
    const monday = page.locator('.day-row[data-date="2026-07-13"]');
    await sunday.locator('.day-cb').check();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await expect(apply, 'only a Sunday ticked, and AL cannot go on one').toBeDisabled();
    await expect(hint).toHaveText('Sunday isn’t a contracted day — tick a working day');
    await page.locator('#bulkTypePills .pill-rdw').click();
    await expect(apply, 'RDW can: a worked Sunday is RDW').toBeEnabled();
    await expect(hint).toHaveText('');
    await page.locator('#bulkTypePills .pill-sick').click();
    await expect(apply, 'nor can Absent').toBeDisabled();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await monday.locator('.day-cb').check();
    await expect(apply, 'a working day ticked beside it: there is something to apply').toBeEnabled();
    await expect(hint).toHaveText('');
    await apply.click();
    await expect(monday, 'the working day is staged').toHaveAttribute('data-type', 'annual_leave');
    await expect(sunday, 'layer 2: nothing was staged on the Sunday').not.toHaveAttribute('data-type', /./);
    await expect(page.locator('#bulkFeedback'), 'and the receipt says the Sunday was skipped').toContainText('Sunday skipped');
});

test('admin: every focus ring stands out from what is behind it — navy on the card, gold on the navy bar', async ({ page }, info) => {
    // Gold is ~1.5:1 on a light surface, under the 3:1 a focus indicator needs, and around the gold
    // Today button it vanished outright; the navy ring on the Unsaved bar's Save was navy on navy. A
    // ring is drawn only for a keyboard, so no screenshot sees it: this reads the outline each control
    // actually gets, against the token for the surface it is drawn on.
    test.skip(isTouchProject(info), 'a keyboard ring');
    await deskAdmin(page, { width: 1366, height: 900 });
    const navy = await tokenColour(page, '--primary-blue');
    const gold = await tokenColour(page, '--accent-gold');
    // Stage something with the mouse first, so the Unsaved bar is up — then switch to the keyboard,
    // because `:focus-visible` follows the last input the reader used.
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await tue.locator('label.col-day').click();
    await tue.locator('.pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    // …and a bulk type, because Apply is greyed out — out of the Tab order — until it can act (owner,
    // Nov 2026), and a ring is drawn only on a control that can take focus.
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkTypePills .pill-rdw').click();
    await expect(page.locator('#bulkApplyBtn')).toBeEnabled();
    // A real Tab, so the focused control matches :focus-visible. WebKit hands a SCRIPTED focus() the
    // previous element's focus-visible state, and the last focus came from a click.
    await page.locator('#navMenuBtn').focus();
    await page.keyboard.press('Tab');
    /** @param {string} sel */
    const ring = async (sel) => {
        const loc = page.locator(sel);
        await loc.focus();
        return loc.evaluate(el => ({ visible: el.matches(':focus-visible'), style: getComputedStyle(el).outlineStyle, colour: getComputedStyle(el).outlineColor }));
    };
    for (const sel of ['#prevWeekBtn', '#nextWeekBtn', '#thisWeekBtn', '#bulkApplyBtn']) {
        expect(await ring(sel), `${sel} sits on the light card: its ring is navy`).toEqual({ visible: true, style: 'solid', colour: navy });
    }
    for (const sel of ['#stagedDiscardBtn', '#stagedSaveBtn']) {
        expect(await ring(sel), `${sel} sits on the navy bar: its ring is gold`).toEqual({ visible: true, style: 'solid', colour: gold });
    }
    // The week picker's month arrows are on its white panel (shared.css).
    await page.locator('#weekNavLabel').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dp-content')).toBeVisible();
    // …and wait for its opening frame (flaky under load until 25 Nov 2026). `createLightbox` shows the picker at once
    // but moves focus into it — onto the chosen day — in the next animation frame, the frame that also adds `.open`.
    // On a loaded machine that frame came after the `focus()` below, took the focus back to the day, and #dpPrev
    // read as not focus-visible. With `.open` on, the picker's own focus move has been made.
    await expect(page.locator('.dp-overlay')).toHaveClass(/\bopen\b/);
    for (const sel of ['#dpPrev', '#dpNext']) {
        expect(await ring(sel), `${sel} sits on the picker's white panel: its ring is navy`).toEqual({ visible: true, style: 'solid', colour: navy });
        // OUTSIDE the arrow, which is a navy circle itself: drawn inside it, the navy ring was invisible (22 Dec 2026).
        expect(await page.locator(sel).evaluate(el => parseFloat(getComputedStyle(el).outlineOffset)), `${sel}: its navy ring is drawn on its own navy`).toBeGreaterThanOrEqual(0);
    }
});

test('admin: on a wide screen the Unsaved bar keeps its buttons over the page', async ({ page }, info) => {
    // At 1920 the bar's buttons sat at x=1701–1904, ~400px right of the
    // 1100px page, at the window's edge. The bar itself still spans the window; its CONTENT keeps to
    // the band, as the AL over-limit bar's already did. At 1180 the page is centred with no rail beside it; from 1200 the
    // rail's own rule places the bars, held at 1366 and 1920 by satin-pages.spec.js.
    test.skip(isTouchProject(info), 'a wide window');
    await deskAdmin(page, { width: 1180, height: 800 });
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await tue.locator('label.col-day').click();
    await tue.locator('.pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    /** @param {string} sel */
    const within = (sel) => page.evaluate((s) => {
        const c = /** @type {HTMLElement} */ (document.querySelector('main.container')).getBoundingClientRect();
        const r = /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect();
        return { left: Math.round(r.left - c.left), right: Math.round(c.right - r.right) };
    }, sel);
    for (const sel of ['.staged-bar-label', '.staged-bar-btns']) {
        const m = await within(sel);
        expect(m.left, `${sel} starts inside the page`).toBeGreaterThanOrEqual(0);
        expect(m.right, `${sel} ends inside the page`).toBeGreaterThanOrEqual(0);
    }
});

test('admin: the discard question closes on Escape and keeps the edit; the Unsaved bar is the last Tab stop, not the first', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard');
    await deskAdmin(page, { width: 1366, height: 768 });
    const week = await page.locator('#weekNavLabel').textContent();
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await tue.locator('label.col-day').click();
    await tue.locator('.pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    // Escape answers the question the way "Keep editing" does: nothing moves, nothing is discarded.
    await page.locator('#prevWeekBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#unsavedQuestion')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#unsavedQuestion')).toBeHidden();
    await expect(page.locator('#weekNavLabel'), 'the week did not change').toHaveText(/** @type {string} */ (week));
    await expect(tue, 'the staged AL is still staged').toHaveAttribute('data-type', 'annual_leave');
    await expect(page.locator('#prevWeekBtn'), 'focus is back where the reader was').toBeFocused();
    // The bar is drawn at the foot of the screen, and it comes AFTER the page in the tab order: before
    // <main>, its two buttons were the first Tab stops whenever anything was staged.
    await page.locator('#navMenuBtn').focus();
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#stagedBar')),
        'nothing before the burger — the Unsaved bar is not ahead of the page').toBe(false);
    expect(await page.evaluate(() => !!(document.querySelector('main')?.compareDocumentPosition(
        /** @type {HTMLElement} */ (document.getElementById('stagedBar'))) & Node.DOCUMENT_POSITION_FOLLOWING)),
        'the bar follows <main> in the document').toBe(true);
});

// THE QUESTION GETS THE FOCUS (shared-ui-4). A week picked in the jump with work staged raises the
// unsaved-changes question, which focuses "Keep editing" — from inside the picker's `change`, while the
// picker is still closing: its focus guard could pull focus back, and its own Back would shut the question.
test('admin: a week picked from the keyboard with work staged puts focus on the unsaved-changes question', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard');
    await deskAdmin(page, { width: 1366, height: 768 });
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await tue.locator('label.col-day').click();
    await tue.locator('.pill-annual_leave').click();
    await expect(page.locator('#stagedBar')).toBeVisible();
    await page.locator('#weekNavLabel').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#dpGrid .dp-day:focus'), 'the picker opens on the chosen day').toHaveCount(1);
    await page.keyboard.press('ArrowDown');   // a week on
    await page.keyboard.press('Enter');
    await expect(page.locator('#datePickerLightbox')).toBeHidden();
    await expect(page.locator('#unsavedKeepBtn'), 'the member lands on the question, not where the picker opened').toBeFocused();
    await waitForOverlayAtRest(page.locator('#unsavedQuestion'));
    await expect(page.locator('#unsavedQuestion'), 'the picker\'s own Back shut the question').toBeVisible();
});

test('admin: the staff member picker is the week\'s next Tab stop — in its line, straight after the arrows', async ({ page }, info) => {
    // From 1024px the bar used to be MOVED into the right column, which put the page's one member control behind the
    // whole Change a Shift card: 23 Tab presses, against 2 on a phone. In Satin the
    // picker stands in the week's quiet line, under the date (owner, 12 Dec 2026), so it is reached with the week it
    // belongs to: the arrows, then the name.
    test.skip(isTouchProject(info), 'a keyboard');
    await deskAdmin(page, { width: 1366, height: 768 });
    await expect(page.locator('.week-nav > .sp-sub > #fieldMemberTrigger'), 'the picker stands in the week\'s line').toHaveCount(1);
    await page.locator('#prevWeekBtn').focus();
    for (const id of ['weekNavLabel', 'nextWeekBtn', 'fieldMemberTrigger']) {
        await page.keyboard.press('Tab');
        await expect(page.locator(`#${id}`), `the arrows and the date, then the name: #${id}`).toBeFocused();
    }
    await page.keyboard.press('Enter');
    await expect(page.locator('.picker-sheet .picker-search-input'), 'its title is a question, so the box is named by what it holds').toHaveAttribute('aria-label', 'Search names');
});

// THE STAFF PICKER SHOWS KEYBOARD FOCUS AGAINST WHAT IS BEHIND IT (Nov 2026). Below 1024px the member bar was navy,
// and the picker took a field's default ring — navy, drawn 2px out on the navy bar, 1:1 — so only its border turning
// gold said where focus was. In Satin the picker stands on the week's light card, at
// every width. Measured from the PAINTED colours: what counts is the ring against what is actually behind it, which no
// token comparison can see.
test('admin: the staff picker\'s focus ring stands out from the card behind it — on a phone and at a desk', async ({ page }, info) => {
    const sizes = isTouchProject(info) ? [{ width: 393, height: 851 }] : [{ width: 900, height: 800 }, { width: 1366, height: 768 }];
    await deskAdmin(page, sizes[0]);
    for (const size of sizes) {
        await page.setViewportSize(size);
        await page.locator('#nextWeekBtn').focus();
        await page.keyboard.press('Tab');
        const picker = page.locator('#fieldMemberTrigger');
        await expect(picker, `${size.width}: the week's arrows → the member picker`).toBeFocused();
        const m = await picker.evaluate(el => {
            // Any CSS colour as painted, over what is under it: a canvas resolves oklch, color-mix and alpha
            // (the recipe of calendar-desktop.spec.js → installColourProbe, which one spec cannot import from another).
            const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
            const paint = (/** @type {string[]} */ ...layers) => { ctx.clearRect(0, 0, 1, 1);
                layers.forEach(c => { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); }); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
            const lum = (/** @type {number[]} */ c) => c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
                .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
            let host = el.parentElement;   // the surface the ring is drawn on: the nearest painted ancestor
            while (host && getComputedStyle(host).backgroundColor === 'rgba(0, 0, 0, 0)') host = host.parentElement;
            const behind = getComputedStyle(/** @type {Element} */ (host)).backgroundColor, cs = getComputedStyle(el);
            const [hi, lo] = [lum(paint(behind, cs.outlineColor)), lum(paint(behind))].sort((a, b) => b - a);
            const reach = parseFloat(cs.outlineOffset) + parseFloat(cs.outlineWidth), r = el.getBoundingClientRect(), b = /** @type {Element} */ (host).getBoundingClientRect();
            return { focusVisible: el.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth),
                     ratio: Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100, onCard: !!(/** @type {Element} */ (host).closest('#change-shift')),
                     ringInsideBar: r.left - reach >= b.left && r.right + reach <= b.right && r.top - reach >= b.top && r.bottom + reach <= b.bottom };
        });
        expect(m.focusVisible, `${size.width}: a keyboard focus`).toBe(true);
        expect(m.onCard, `${size.width}: premise: the ring is drawn on the week's card`).toBe(true);
        expect(m.style, `${size.width}: a ring is drawn`).not.toBe('none');
        expect(m.width, `${size.width}: at least 2px`).toBeGreaterThanOrEqual(2);
        expect(m.ratio, `${size.width}: 3:1 against the bar behind it`).toBeGreaterThanOrEqual(3);
        expect(m.ringInsideBar, `${size.width}: and what is behind it has room for all of it`).toBe(true);
    }
});

test('admin: each calendar is ONE Tab stop, and the arrow keys move the day — the leave range and the week jump', async ({ page }, info) => {
    // Every day was its own Tab stop: ~62 to cross the two open range calendars, and the arrows did
    // nothing in either picker. Now a roving tabindex, as the Calendar's own grid.
    test.skip(isTouchProject(info), 'a keyboard');
    await deskAdmin(page, { width: 1366, height: 900 });
    await page.locator('#alToggleHeader').click();
    const grid = page.locator('#alRpGrid');
    const stops = grid.locator('.rp-day[tabindex="0"]');
    await expect(stops, 'one stop in the whole month').toHaveCount(1);
    await expect(stops, 'and it is today, with nothing chosen yet').toHaveAttribute('data-iso', '2026-07-15');
    await stops.focus();
    const at = () => page.evaluate(() => /** @type {HTMLElement|null} */ (document.activeElement)?.dataset.iso ?? null);
    await page.keyboard.press('ArrowRight');
    expect(await at()).toBe('2026-07-16');
    await page.keyboard.press('ArrowDown');
    expect(await at()).toBe('2026-07-23');
    await page.keyboard.press('End');
    expect(await at(), 'End is the week row\'s Saturday').toBe('2026-07-25');
    await page.keyboard.press('PageDown');
    expect(await at(), 'Page Down turns the month').toBe('2026-08-25');
    await expect(page.locator('#alRpLabel')).toHaveText('August 2026');
    await expect(stops, 'the stop moved with the keyboard, and is still the only one').toHaveCount(1);
    await expect(stops).toHaveAttribute('data-iso', '2026-08-25');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#alRpGrid')), 'one Tab leaves the month').toBe(false);

    // The week jump: the app's own date picker, opened from the keyboard.
    await page.locator('#weekNavLabel').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.dp-content')).toBeVisible();
    await expect(page.locator('#dpGrid .dp-day:not([tabindex="-1"])'), 'one stop in the picker\'s month').toHaveCount(1);
    // The picker takes focus in the frame AFTER it opens (createLightbox, overlay.js), so this waits for
    // it: read once, on a busy machine it was still on the week label (13 Nov 2026).
    await expect.poll(at, { message: 'it opens on the chosen day' }).toBe('2026-07-15');
    await page.keyboard.press('ArrowRight');
    expect(await at()).toBe('2026-07-16');
    await page.keyboard.press('ArrowUp');
    expect(await at()).toBe('2026-07-09');
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#dpGrid')), 'one Tab leaves the picker\'s month').toBe(false);
    // …for the picker's own ✕, not the page behind it (shared-ui-1). The trap took the month's last
    // day — `tabindex="-1"`, a stop Tab can never land on — as its last stop, so Tab from the day the
    // keyboard was on was not wrapped and walked out of the dialog.
    await expect(page.locator('.dp-close'), 'Tab wraps inside the dialog').toBeFocused();
    await page.keyboard.press('Shift+Tab');
    expect(await at(), 'and Shift+Tab from the ✕ comes back round to the day').toBe('2026-07-09');
});

test('admin: with a mouse, the bulk bar\'s type pills are the same capsules as a row\'s', async ({ page }, info) => {
    // They kept the base 44px height for a fine pointer — AL a 36×44 lozenge, taller than wide — beside
    // the 46×34 capsules on every row. A touch screen keeps its own, larger, sizes.
    test.skip(isTouchProject(info), 'a fine pointer');
    await deskAdmin(page, { width: 1366, height: 900 });
    await page.locator('.day-row[data-date="2026-07-14"] label.col-day').click();
    const size = (/** @type {string} */ sel) => page.locator(sel).evaluate(el => {
        const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) };
    });
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    const bulk = await size('#bulkTypePills .pill-annual_leave');
    const row = await size('.day-row[data-date="2026-07-14"] .pill-annual_leave');
    expect(bulk.h, 'the bulk pill is the row pill\'s height').toBe(row.h);
    expect(bulk.w, 'and wider than it is tall').toBeGreaterThan(bulk.h);
});

test('admin: hovering a chosen type pill leaves it as it is; an idle one takes a tint of its colour, never a fade', async ({ page }, info) => {
    // `opacity: 0.75` on every pill under the pointer faded a CHOSEN AL's white-on-teal from 5.19:1 to
    // 3.31:1 — a hover repainting a choice, and a fade on words still being read.
    test.skip(isTouchProject(info), 'a mouse');
    await deskAdmin(page, { width: 1366, height: 900 });
    const tue = page.locator('.day-row[data-date="2026-07-14"]');
    await tue.locator('label.col-day').click();
    const chosen = tue.locator('.pill-annual_leave');
    await chosen.click();
    await expect(chosen).toHaveClass(/\bactive\b/);
    // Read once the pill's transition has run: "did not change" passes trivially on a read taken
    // before the hover's own transition has begun.
    const paint = async (/** @type {import('@playwright/test').Locator} */ loc) => (await settled(loc))
        .evaluate(el => ({ op: getComputedStyle(el).opacity, bg: getComputedStyle(el).backgroundColor }));
    await page.mouse.move(2, 2);
    expect(await paint(chosen), 'premise: the chosen pill at rest is AL\'s own fill')
        .toEqual({ op: '1', bg: await tokenColour(page, '--al') });
    await chosen.hover();
    expect(await paint(chosen), 'the chosen pill does not change under the pointer')
        .toEqual({ op: '1', bg: await tokenColour(page, '--al') });
    const idle = tue.locator('.pill-rdw'), atRest = await paint(idle);
    await idle.hover();
    const hovered = await paint(idle);
    expect(hovered.op, 'an idle pill is never faded').toBe('1');
    expect(hovered.bg, 'it takes a deeper tint instead').not.toBe(atRest.bg);
});

test('admin: ticking or typing a row never moves it, a row ready to save is not Today\'s colour, and Tips describes what is drawn', async ({ page }, info) => {
    // Ticking widened the left border 1px → 4px and shoved the row's content 3px right; a row with a
    // type wore `--today-print`, Today's own tint, with no bar; and Tips said the row "turns gold" (in Satin, which draws
    // no gold there, the row takes the colour of what it will become).
    test.skip(isTouchProject(info), 'the desk layout and a mouse');
    await deskAdmin(page, { width: 1366, height: 900 });
    const row = (/** @type {string} */ iso) => page.locator(`.day-row[data-date="${iso}"]`);
    // Each read waits for the row's transitions (its tint and bar ease in), or two states compare
    // as different only because one was caught halfway.
    const look = async (/** @type {string} */ iso) => (await settled(row(iso))).evaluate(el => ({
        cb: Math.round(/** @type {HTMLElement} */ (el.querySelector('.day-cb')).getBoundingClientRect().left * 10) / 10,
        bg: getComputedStyle(el).backgroundColor, bar: getComputedStyle(el).boxShadow,
    }));
    const untouched = await look('2026-07-13');
    await row('2026-07-13').locator('.day-cb').check();
    const ticked = await look('2026-07-13');
    await row('2026-07-13').locator('.pill-annual_leave').click();
    await page.mouse.move(2, 2);
    const ready = await look('2026-07-13');
    expect(ticked.cb, 'ticking does not move the row').toBe(untouched.cb);
    expect(ready.cb, 'nor does giving it a type').toBe(untouched.cb);
    const today = await look('2026-07-15');
    expect(ready.bg, 'a row ready to save is not Today\'s tint').not.toBe(today.bg);
    expect(ready.bg, 'nor the ticked row\'s').not.toBe(ticked.bg);
    expect(ticked.bar, 'a ticked row has an edge of its own').not.toBe(untouched.bar);
    expect(ready.bar, 'so does a row ready to save').not.toBe(ticked.bar);
    expect(ready.bar, 'and it is drawn').toMatch(/^(?!rgba\(0, 0, 0, 0\)).*inset/);
    // Tips: the words match the pixels — Satin's, written at the source since 2.9 (admin-tips.js).
    await page.locator('.btn-card-tips[data-card="change-shift"]').click();
    const tips = page.locator('#tipsLbBody');
    await expect(tips).toContainText('takes the colour of what it will become');
    await expect(tips).toContainText('A ticked day with no type yet is shaded lightly');
    await expect(tips, 'no word of today\'s gold').not.toContainText(/gold|cream/);
    await expect(tips, 'the arrows, for a mouse — not swipe alone').toContainText('Move between weeks with ‹ and ›');
});

test('admin: the small things on a desk — Today\'s word, the Saved Changes times, and no "tap" in the save hint', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the desk layout');
    await deskAdmin(page, { width: 1366, height: 900 }, [
        { id: 'c1', memberName: 'G. Miller', date: '2026-07-17', value: '06:00-14:00', type: 'shift', source: 'manual' },
    ]);
    // "Today" was 10px — the smallest word on the page, inside an 84×44 gold button. Satin
    // draws the words the button shows — "This week", or "Back to this week" — after it (admin.css), so those are read.
    const word = await page.locator('.week-today-word').evaluate(el => ({ size: parseFloat(getComputedStyle(el, '::after').fontSize),
        words: getComputedStyle(el, '::after').content }));
    expect(word.words, 'premise: the words are drawn after it').toMatch(/this week/i);
    expect(word.size, 'the Today word is a readable size').toBeGreaterThanOrEqual(12);
    // The save hint names no touch verb on a desk.
    await expect(page.locator('#saveBtnHint')).not.toContainText(/\btap\b/i);
    // Saved Changes' times were a system monospace — Consolas on the station PC.
    await page.locator('#overridesToggleHeader').click();
    const value = page.locator('.override-card .oc-value').first();
    await expect(value).toContainText('06:00');
    const fonts = await value.evaluate(el => ({ own: getComputedStyle(el).fontFamily, page: getComputedStyle(document.body).fontFamily, nums: getComputedStyle(el).fontVariantNumeric }));
    expect(fonts.own, 'the times are in the page\'s typeface').toBe(fonts.page);
    expect(fonts.nums, 'with tabular figures, so they line up').toBe('tabular-nums');
});

/** Open a row's controls the way a reader does: tick the row where its pills wait for that (a phone), then its pill.
 *  @param {import('@playwright/test').Locator} row @param {string} pill */
async function openRow(row, pill) {
    if (!(await row.locator(pill).isVisible())) await row.locator('.day-cb').check();
    await row.locator(pill).click();
}

// WHAT TAB REACHES IS NEVER UNDER THE STICKY WEEK HEADING (Admin drawing audit, 16 Dec 2026; WCAG 2.2 2.4.11, Focus Not
// Obscured). Going back with Shift+Tab, the browser scrolled each pill and time box only as far as the window's top, where
// the sticky heading stood over it: fifteen controls at 375px, four at 1280px. Forwards was always clear (the Unsaved bar's
// scroll padding). The page's scroll padding at the top is now the heading's measured height (admin.css → "WHAT TAB
// REACHES"). Every stop of the week, both ways, against where the heading actually is at that moment.
for (const size of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
    test(`admin: every Tab stop in the week lands clear of the sticky week heading, both ways, at ${size.width}px`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a keyboard');
        await deskAdmin(page, size);
        // The tallest rows and the most stops: a Shift row's time boxes, an Other row's chips and tick.
        const rows = page.locator('#weekGrid .week-panel .day-row');
        await openRow(rows.nth(1), '.pill-shift');
        await openRow(rows.nth(2), '.pill-other');
        await expect(rows.nth(2).locator('.other-rdw-label')).toBeVisible();
        /** Press `key` until focus leaves the week's rows at `until`, and name every stop the heading stood over. @param {string} key @param {string} until */
        const walk = async (key, until) => {
            const under = [];
            let stops = 0, stuck = 0;
            for (let i = 0; i < 150; i++) {
                await page.keyboard.press(key);
                const r = await page.evaluate(async (end) => {
                    // Where the stop LANDS, not where it is at the keypress: Safari brings a text box into view on a later
                    // update (measured: under the heading at once, clear of it 16ms to over 150ms later on a loaded
                    // machine). So a stop under the heading is read again for up to a second before it counts.
                    const head = /** @type {HTMLElement} */ (document.querySelector('#change-shift .selectors'));
                    const isUnder = () => { const a = document.activeElement; return !!a && a.getBoundingClientRect().top < head.getBoundingClientRect().bottom - 1; };
                    for (let i = 0; i < 20 && isUnder(); i++) await new Promise(f => setTimeout(f, 50));
                    const el = /** @type {HTMLElement} */ (document.activeElement);
                    if (!el || el.closest(end)) return { done: true };
                    if (!el.closest('#change-shift') || el.closest('.selectors')) return { done: false, skip: true };
                    const b = el.getBoundingClientRect(), h = head.getBoundingClientRect();
                    return { done: false, skip: false, sticky: getComputedStyle(head).position === 'sticky', stuck: window.scrollY > 0 && h.top <= 1,
                        under: b.top < h.bottom - 1, id: `${el.className.split(' ')[0] || el.tagName}@${el.closest('.day-row')?.getAttribute('data-date') ?? '-'}` };
                }, until);
                if (r.done) break;
                if (r.skip) continue;
                expect(r.sticky, 'premise: the heading is sticky for an admin').toBe(true);
                stops++;
                if (r.stuck) stuck++;
                if (r.under) under.push(r.id);
            }
            return { under, stops, stuck };
        };
        await page.locator('#saveBtn').focus();
        const back = await walk('Shift+Tab', '#change-shift .selectors');
        expect(back.stops, 'premise: the walk back crossed the rows').toBeGreaterThanOrEqual(10);
        expect(back.stuck, 'premise: the heading was stuck over the page on the way back').toBeGreaterThan(0);
        expect(back.under, 'Shift+Tab: no stop under the heading').toEqual([]);
        const fwd = await walk('Tab', '#saveBtn');
        expect(fwd.stops, 'premise: the walk forwards crossed the rows').toBeGreaterThanOrEqual(10);
        expect(fwd.under, 'Tab: no stop under the heading').toEqual([]);
    });
}

// NO WORDS CUT INSIDE A CARD AT LARGER TEXT ON A NARROW PHONE (Admin drawing audit, 16 Dec 2026). `tooWide` (the large-text
// tests in pages.spec.js) is card-level by design, so it never saw "Pay as Rest Day Working (RDW)" cut at "Pay as Rest Day
// Working (" by the card's `overflow` at 320px and 1.5×, or 360px and 2×. An Other row is open: its tick is the longest
// unbreakable line the week draws.
for (const [width, k] of /** @type {const} */ ([[320, 1.5], [360, 2]])) {
    test(`admin: at ${k}× text on a ${width}px phone no words inside a card are cut, an Other row open`, async ({ page }) => {
        await deskAdmin(page, { width, height: 800 });
        const row = page.locator('#weekGrid .week-panel .day-row:not([data-spare-only="1"])').filter({ has: page.locator('.pill-other:not([disabled])') }).first();
        await openRow(row, '.pill-other');
        await expect(row.locator('.other-rdw-label')).toBeVisible();
        expect(await clippedText(page), 'premise: nothing is cut at the normal size').toEqual([]);
        await scaleText(page, k);
        expect(await clippedText(page), `words cut at ${k}× text`).toEqual([]);
    });
}
