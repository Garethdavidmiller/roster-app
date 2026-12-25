/**
 * paycalc-layout.spec.js — the Pay Calculator (paycalc.html): how the page is drawn — focus rings,
 * buttons, motion and print, and the desktop audit (PAY1–PAY12).
 *
 * Split by feature out of paycalc.spec.js on 25 Nov 2026, test for test and unchanged; what more than
 * one paycalc-*.spec.js file needs is in paycalc-helpers.js, including the roster rows chosen by shape.
 * Some tests still sign in as a long-standing roster row by name; payroll-anonymity.test.mjs keeps any
 * payroll figure from being written beside one.
 */
import { test, expect } from './fixtures.js';
import { openCardTips, seedSession, seedMember, isTouchProject, scaleText, clippedText, clickInView } from './helpers.js';
import { PT_QUIET, AUDIT_DAY, payPageReady, openReturning, DISPATCHER, STEADY_CES } from './paycalc-helpers.js';
import { sheetFiles } from '../scripts/app-pages.mjs';

// ── THE STYLESHEET, READ LINE BY LINE (whole-app check, 10 Nov 2026) ─────────────────────────────
// paycalc.css findings that only a rendered page shows: each test measures what a member sees.

/** A CSS colour expression as this page computes it, for comparing with a computed colour.
 *  @param {import('@playwright/test').Page} page @param {string} value */
const pcColour = (page, value) => page.evaluate((v) => {
    const i = document.createElement('i'); i.style.color = v; document.body.append(i);
    const c = getComputedStyle(i).color; i.remove(); return c;
}, value);

test('paycalc: a Tab stop wears the ring drawn for the surface it is on', async ({ page }, info) => {
    // The help sheet's ✕ and the guide link at the foot of the page had no focus rule of their own,
    // so they took the app's navy fallback ring: 1.17:1 on the dark glass and 1:1 on the navy canvas.
    // The ? panels are the shared WHITE Tips sheet since Nov 2026, so their ✕ takes the navy ring every
    // other page's Tips ✕ wears — gold there would be ~1.5:1.
    // THE GUIDE LINK AND "Add them" ARE NAVY TOO (the drawing audit's B5, 16 Dec 2026): Satin moved the link from the navy
    // canvas onto its light sheet, and the Year to Date pointer from the navy result panel onto the pale green tile,
    // and each kept its gold ring — 1.51:1 and 1.26:1 against the 3:1 floor. This test had asserted the gold, so it
    // asserted the defect; it now asks for the ring the surface needs.
    test.skip(isTouchProject(info), 'a keyboard');
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    const gold = await pcColour(page, 'var(--accent-gold)');
    const ring = (/** @type {import('@playwright/test').Locator} */ el) => el.evaluate(e => {
        const cs = getComputedStyle(e);
        return { focus: e.matches(':focus-visible'), style: cs.outlineStyle, colour: cs.outlineColor };
    });

    const navy = await pcColour(page, 'var(--primary-blue)');
    expect(navy, 'premise: the navy ring is not the gold one').not.toBe(gold);
    const link = page.locator('.guide-footer-link a');
    await link.focus();
    expect(await ring(link), 'the guide link on Satin\'s light sheet').toEqual({ focus: true, style: 'solid', colour: navy });

    await page.locator('.btn-card-tips[data-card="hours"]').click();
    await expect(page.locator('#tipsLightbox.visible')).toBeVisible();
    const close = page.locator('#tipsLightboxClose');
    for (let i = 0; i < 6 && !(await close.evaluate(e => e === document.activeElement)); i++) await page.keyboard.press('Tab');
    expect(await ring(close), 'the ? panel’s ✕ on the white sheet').toEqual({ focus: true, style: 'solid', colour: await pcColour(page, 'var(--primary-blue)') });
});

test('paycalc: the Peer Training stepper draws its focus ring whole', async ({ page }, info) => {
    // The stepper clipped (`overflow: hidden`) and its buttons sat flush against three of its edges, so
    // a ring drawn 2px OUTSIDE a button lost those three sides: one navy bar beside the number. Satin
    // (since v29.34) draws the stepper unclipped (`overflow: visible`); this holds the ring whole should a
    // clip come back. (The row is Peer Training: "Training Days" was its old name.)
    test.skip(isTouchProject(info), 'a keyboard');
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    for (const id of ['peerMinus', 'peerPlus']) {
        const button = page.locator(`#${id}`);
        await button.focus();
        const g = await button.evaluate(b => {
            const cs = getComputedStyle(b), box = b.getBoundingClientRect();
            const st = /** @type {HTMLElement} */ (b.closest('.stepper'));
            const sr = st.getBoundingClientRect(), edge = parseFloat(getComputedStyle(st).borderTopWidth);
            const out = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);   // how far the ring reaches past the button
            return { focus: b.matches(':focus-visible'), style: cs.outlineStyle,
                clipped: [box.left - out < sr.left + edge - 0.5, box.right + out > sr.right - edge + 0.5,
                          box.top - out < sr.top + edge - 0.5, box.bottom + out > sr.bottom - edge + 0.5] };
        });
        expect(g.focus && g.style === 'solid', `#${id} shows a ring`).toBe(true);
        expect(g.clipped, `#${id}'s ring runs past the stepper’s clip on [left, right, top, bottom]`).toEqual([false, false, false, false]);
    }
});

test('paycalc: a disclosure arrow points down when shut and up when open', async ({ page }) => {
    // The script swaps these two arrows' glyph (▼ → ▲) AND the stylesheet turned an open one by 180°,
    // so after a quarter-second spin the ▲ faced down again: shut and open looked the same. What is
    // asserted is the way the arrow FACES — glyph and rotation together — not either one alone.
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    const facing = (/** @type {string} */ sel) => page.locator(sel).evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
        const t = getComputedStyle(el).transform;
        const turned = t !== 'none' && new DOMMatrixReadOnly(t).a < 0;   // a half turn
        return (el.textContent?.trim() === '▲') !== turned ? 'up' : 'down';
    }));
    if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#hppCardToggle .collapse-chevron').click();
    }
    for (const [button, arrow] of [['#hoursShowMore', '.show-more-arrow'], ['#hppToggleBtn', '.hpp-toggle-arrow']]) {
        const btn = page.locator(button);
        await btn.scrollIntoViewIfNeeded();
        expect(await facing(`${button} ${arrow}`), `${button} shut`).toBe('down');
        await btn.click();
        await expect(btn).toHaveAttribute('aria-expanded', 'true');
        expect(await facing(`${button} ${arrow}`), `${button} open`).toBe('up');
        await btn.click();
        await expect(btn).toHaveAttribute('aria-expanded', 'false');
        expect(await facing(`${button} ${arrow}`), `${button} shut again`).toBe('down');
    }
});

test('paycalc: a back-pay rate locked from the record reads as a fixed value, and does not glow on focus', async ({ page }, info) => {
    // A CES member on a 2025/26 payslip: that award's OLD rate is not on record, so three of the four
    // boxes are locked and one stays editable (paycalc-backpay.js). The locked rule was (0,1,1) inside
    // `.field`, whose own input rule is (0,3,1), so all but the cursor lost: three boxes that looked
    // editable, padlock and all, and brightened with the 4px glow when Tab reached them.
    test.skip(isTouchProject(info), 'a keyboard');
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page, STEADY_CES);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html?payday=2025-11-21');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    if (!await page.locator('#backPayBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#backPayCardToggle .collapse-chevron').click();
    }
    await expect(page.locator('#backPayBody')).toHaveCSS('visibility', 'visible');
    if (await page.locator('#bpModeCompute').isVisible()) await page.locator('#bpModeCompute').check();
    await expect(page.locator('#newRateInput')).toHaveClass(/bp-rate-locked/);
    await expect(page.locator('#oldRate'), 'the premise: a figure not on record stays editable').not.toHaveClass(/bp-rate-locked/);
    const look = (/** @type {string} */ id) => page.locator(`#${id}`).evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)).then(() => {
        const cs = getComputedStyle(el);
        return { fill: cs.backgroundColor, edge: cs.borderTopColor, weight: cs.fontWeight, room: cs.paddingRight, glow: cs.boxShadow };
    }));
    const fixedValue = { ...(await look('hourlyRate')), glow: 'none' };   // the read-only Settings rate
    for (const id of ['newRateInput', 'oldLondon', 'newLondon']) expect(await look(id), `#${id} at rest`).toEqual(fixedValue);
    // Satin (only, since 2.8) draws a field sunken, so the editable box may share the fill: it is told apart by its look.
    expect(await look('oldRate'), 'the editable box keeps the field look').not.toEqual(fixedValue);

    await page.locator('#oldRate').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('#newRateInput')).toBeFocused();
    expect(await look('newRateInput'), 'focused by keyboard: no glow, no brightening').toEqual(fixedValue);
    expect(await page.locator('#newRateInput').evaluate(el => getComputedStyle(el).outlineStyle), 'and the ring still shows where you are').toBe('solid');
});

test('paycalc desktop: a hidden setup banner or privacy note leaves no gap behind it', async ({ page }, info) => {
    // The setup banner and the first-visit privacy note once owned grid rows 1 and 2, and an empty
    // grid row still takes its row-gap: a RETURNING member — both hidden, the normal state — had the
    // workspace 20px under the header against the 4px of every other card page (pages.spec.js
    // measures the first visit only, where both show). And with the banner up, the take-home column
    // started BELOW those rows, a navy void at the top right (laptop polish, 13 Nov 2026). Both notes
    // now head the work column itself, so this measures both halves: one gap between whatever shows, and the
    // take-home level with the first of it. In Satin (only, since 2.8) the page opens on its head; a note sits inset in
    // the one sheet 10px under it (the band, which pads itself, straight under it), the notes 22px apart and 12px over
    // the band; and the take-home's card stands 15px under the head in every state, so a hidden note still leaves
    // nothing behind it.
    test.skip(isTouchProject(info), 'the 1366px desktop grid');
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    // [name, seed, which of banner / note the state shows] — all four combinations.
    const states = /** @type {const} */ ([
        ['first visit', {}, [true, true]],
        // A payslip saved, the year's settings never confirmed. (A bare `…_setup` is no good here: a
        // migration turns it into per-year confirmations, which hide the banner too.)
        ['settings not yet confirmed', { myb_pc_gmiller_p57: JSON.stringify({ satH: 8 }) }, [true, false]],
        ['no pay data yet', { myb_pc_gmiller_setup_2026_27: '1' }, [false, true]],
        ['returning member', { myb_pc_gmiller_setup: '1', myb_pc_gmiller_setup_2026_27: '1' }, [false, false]],
    ]);
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    for (const [name, seed, shows] of states) {
        // This member's pay keys cleared, then exactly the state's — and the page loaded on them.
        await page.evaluate(s => {
            Object.keys(localStorage).filter(k => k.startsWith('myb_pc_gmiller_')).forEach(k => localStorage.removeItem(k));
            for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
        }, seed);
        await page.reload();
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        expect([await page.locator('#setupBanner').isVisible(), await page.locator('#privacyNoteTop').isVisible()],
            `${name}: the premise — which of the banner and the note it shows`).toEqual(shows);
        const m = await page.evaluate(() => {
            const header = /** @type {Element} */ (document.querySelector('.sp-page-head')).getBoundingClientRect().bottom;
            const shown = ['#setupBanner', '#privacyNoteTop', '.period-controls']
                .map(s => /** @type {HTMLElement} */ (document.querySelector(s)))
                .filter(el => el.getClientRects().length)
                .map(el => el.getBoundingClientRect());
            const result = /** @type {Element} */ (document.querySelector('.result-card')).getBoundingClientRect();
            return { top: Math.round(shown[0].top - header), bandLeads: shown.length === 1,
                     steps: shown.slice(1).map((r, i) => Math.round(r.top - shown[i].bottom)),
                     resultOffset: Math.round(result.top - header) };
        });
        expect(m.top, `${name}: the first block under the page's head`).toBe(m.bandLeads ? 0 : 10);
        expect(m.steps, `${name}: 22px from note to note, 12px onto the period band`).toEqual(m.steps.map((_, i) => i === m.steps.length - 1 ? 12 : 22));
        expect(m.resultOffset, `${name}: the take-home heads column 3 in the same place, whatever shows beside it`).toBe(15);
    }
});

test('paycalc: at large text an open card is never cut short — Save settings stays reachable', async ({ page }, info) => {
    // The open cards were capped at fixed pixel heights (1800px, the HPP note 400px) under
    // `overflow: hidden`, sized against DEFAULT text. At Android's 1.3x a Settings card with a student
    // loan and a pension opt-out measured 1916px at 360px wide, so its last 116px — Save settings —
    // was clipped with no way to scroll to it. A card's height grows faster than its text (more
    // lines AND taller ones), so the caps are in `em` now.
    test.skip(!isTouchProject(info), 'a phone with its text scaled');
    await page.setViewportSize({ width: 360, height: 800 });
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    if (!await page.locator('#settingsBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#settingsToggle .collapse-chevron').click();
    }
    await expect(page.locator('#settingsBody')).toHaveCSS('visibility', 'visible');
    await page.evaluate(() => {   // the tallest ordinary Settings: a loan plan and the opt-out's dated question
        const s = /** @type {HTMLSelectElement} */ (document.getElementById('studentLoan'));
        s.value = 'plan2'; s.dispatchEvent(new Event('change', { bubbles: true }));
        const c = /** @type {HTMLInputElement} */ (document.getElementById('pensionOptOutCheck'));
        if (!c.checked) c.click();
    });
    await expect(page.locator('#pensionOptOutField')).toBeVisible();
    if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#hppCardToggle .collapse-chevron').click();
    }
    await page.locator('#hppToggleBtn').click();
    // Android's text scaling: every element's OWN size × 1.6, read first and written after, so an
    // inherited size is scaled once.
    const scale = () => scaleText(page, 1.6);
    await scale();
    const clip = (/** @type {string} */ sel) => page.locator(sel).evaluate(el =>
        Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))).then(() => el.scrollHeight - el.clientHeight));
    expect(await clip('#settingsBody'), 'Settings content hidden below its cap').toBeLessThanOrEqual(1);
    expect(await clip('#hppNoteBody'), '"How is this calculated?" hidden below its cap').toBeLessThanOrEqual(1);
    const inside = await page.evaluate(() => {
        const save = /** @type {Element} */ (document.getElementById('saveSettingsBtn')).getBoundingClientRect();
        const body = /** @type {Element} */ (document.getElementById('settingsBody')).getBoundingClientRect();
        return save.bottom <= body.bottom + 0.5;
    });
    expect(inside, 'Save settings sits inside its open card').toBe(true);

    // The Boxing Day banner wraps to a second line at this size: none of it is hidden (it has no cap once shown).
    await page.clock.setFixedTime(new Date('2026-12-20T09:00:00Z'));
    await page.goto('/paycalc.html?payday=2027-01-15');
    await expect(page.locator('.boxing-banner.visible')).toBeVisible();
    await scale();
    expect(await clip('.boxing-banner'), 'the Boxing Day banner hidden below its cap').toBeLessThanOrEqual(1);
});

test('paycalc: a notice sheet\'s two answers are one width, from tablet up', async ({ page }, info) => {
    // From 768px every `.btn-primary` stopped at 280px — a cap written for the cards, whose two
    // buttons were then exempted by name. What it still reached was the first answer in each notice
    // sheet: "Yes, it's mine" 280px wide over a 290px "No — start fresh" (its label then), the mismatched pair the
    // cap's own comment called a fault.
    test.skip(isTouchProject(info), 'tablet and desktop widths');
    await page.clock.setFixedTime(new Date('2026-11-10T09:00:00Z'));
    await seedSession(page);   // G. Miller, whose device also offers the developer's actuals sheet
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_rate', '20.74');   // unclaimed legacy pay data: the ownership question
        localStorage.removeItem('myb_pc_ns_migrated');
    });
    const settle = () => page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => {}))));
    const boxes = (/** @type {string[]} */ ids) => page.evaluate(list => list.map(id => {
        const r = /** @type {Element} */ (document.getElementById(id)).getBoundingClientRect();
        return { left: Math.round(r.left), width: Math.round(r.width) };
    }), ids);
    for (const width of [800, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/paycalc.html');
        await expect(page.locator('#dataOwnerLightbox.visible')).toBeVisible();
        await settle();
        const [mine, fresh] = await boxes(['dataOwnerMine', 'dataOwnerFresh']);
        expect(mine, `${width}px: "Yes, it’s mine" against "No — delete it" under it`).toEqual(fresh);

        await page.locator('#dataOwnerClose').click();   // decide later
        await expect(page.locator('#dataOwnerLightbox')).not.toHaveClass(/visible/);
        if (!await page.locator('#settingsBody').evaluate(el => el.classList.contains('open'))) {
            await page.locator('#settingsToggle .collapse-chevron').click();
        }
        await page.locator('#actualsImportBtn').click();
        await expect(page.locator('#actualsLightbox.visible')).toBeVisible();
        await settle();
        const [load, clear] = await boxes(['actualsImport', 'actualsClear']);
        expect(load, `${width}px: "Import" against "Clear stored data" under it`).toEqual(clear);
    }
});

test('paycalc: a primary button and the secondary under it are drawn by one recipe', async ({ page }) => {
    // paycalc.css kept its own `.btn-primary` recipe for Save settings, then the one primary without
    // `.btn-action` — and it reached the three that do, overriding the shared recipe's display, edge
    // and timing: two shapes in one pair. Nothing differed by a pixel, which is why it is the computed
    // SHAPE that is compared — the next change to the shared recipe would have split them. Save
    // settings wears `.btn-action` too now (Nov 2026), and the page recipe has gone.
    await page.clock.setFixedTime(new Date('2026-11-10T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_rate', '20.74');   // the ownership question
        localStorage.removeItem('myb_pc_ns_migrated');
    });
    const shape = (/** @type {string[]} */ ids) => page.evaluate(list => list.map(id => {
        const cs = getComputedStyle(/** @type {Element} */ (document.getElementById(id)));
        return [cs.display, cs.borderTopWidth, cs.borderTopStyle, cs.padding, cs.borderTopLeftRadius,
            cs.minHeight, cs.fontSize, cs.fontWeight, cs.transitionProperty, cs.transitionDuration].join(' | ');
    }), ids);
    await page.goto('/paycalc.html');
    await expect(page.locator('#dataOwnerLightbox.visible')).toBeVisible();
    const [mine, fresh] = await shape(['dataOwnerMine', 'dataOwnerFresh']);
    expect(mine, '"Yes, it’s mine" against "No — delete it"').toBe(fresh);
    await page.locator('#dataOwnerClose').click();
    await expect(page.locator('#dataOwnerLightbox')).not.toHaveClass(/visible/);
    await page.evaluate(() => localStorage.setItem('myb_pc_gmiller_p53', '{"satH":7,"satM":30}'));   // the Save half shows only where there is something to save
    if (!await page.locator('#payTransferBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#payTransferToggle .collapse-chevron').click();
    }
    await expect(page.locator('#ptDownload')).toBeVisible();
    const [download, copy] = await shape(['ptDownload', 'ptCopy']);
    // Satin (only, since 2.8): the primary keeps the shared recipe's 1px edge in its own navy, the secondary is a
    // borderless tint; every other part of the shape is one recipe's.
    const edgeless = (/** @type {string} */ sh) => sh.split(' | ').filter((_, i) => i !== 1 && i !== 2).join(' | ');
    expect(edgeless(download), '"Download backup" against "Copy as text"').toBe(edgeless(copy));
    // …and Save settings is one more primary drawn by it, not by a recipe of its own.
    if (!await page.locator('#settingsBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#settingsToggle .collapse-chevron').click();
    }
    await expect(page.locator('#saveSettingsBtn')).toBeVisible();
    const [save] = await shape(['saveSettingsBtn']);
    // Not its display: Satin (only, since 2.8) sets Download in a flex row of two, and Save settings alone on its line.
    const undisplayed = (/** @type {string} */ sh) => sh.split(' | ').slice(1).join(' | ');
    expect(undisplayed(save), '"Save settings" against "Download backup"').toBe(undisplayed(download));
});

// …and it keeps the gap a block button had (whole-app check, 10 Nov 2026). As a `.btn-action` it is an inline-flex
// box, whose margin does not collapse into the field above, so its own 8px top margin was ADDED to the 14px every
// field keeps below it: 22px. Measured at a phone and a desktop width.
test('paycalc: Save settings sits one field gap under the field above it', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/paycalc.html');
        if (!await page.locator('#settingsBody').evaluate(el => el.classList.contains('open'))) {
            await page.locator('#settingsToggle .collapse-chevron').click();
        }
        await expect(page.locator('#saveSettingsBtn')).toBeVisible();
        const m = await page.locator('#saveSettingsBtn').evaluate(btn => {
            let above = btn.previousElementSibling;
            while (above && !above.getClientRects().length) above = above.previousElementSibling;
            const field = /** @type {Element} */ (above);
            return { gap: Math.round(btn.getBoundingClientRect().top - field.getBoundingClientRect().bottom),
                     fieldGap: parseFloat(getComputedStyle(field).marginBottom) };
        });
        expect(m.gap, `at ${width}px, the gap above Save settings against the field’s own`).toBe(m.fieldGap);
    }
});

test('paycalc guide: the bulleted lists keep their bullets on paper', async ({ page }) => {
    // Each bullet is a 5px gold dot drawn as a BACKGROUND (the list is `list-style: none`), and a
    // browser printing with background graphics off — the default — drops backgrounds unless
    // `print-color-adjust: exact` keeps them. "Entering Your Hours" and "Year to Date Figures" printed
    // as indented lines with no markers (seen in a PDF printed that way; page.pdf() cannot show it
    // here, because it is called with backgrounds ON). Three lists since the guide's rewrite of 19 Dec
    // 2026: the Holiday Pay Premium's three sources are a list of their own, the card's own three choices.
    await page.goto('/paycalc-guide.html');
    await expect(page.locator('.guide-disc-list')).toHaveCount(3);
    await page.emulateMedia({ media: 'print' });
    const dots = await page.locator('.guide-disc-list li').evaluateAll(lis => lis.map(li => {
        const cs = getComputedStyle(li, '::before');
        return { shown: cs.display !== 'none' && cs.backgroundColor !== 'rgba(0, 0, 0, 0)',
                 onPaper: cs.getPropertyValue('print-color-adjust') || cs.getPropertyValue('-webkit-print-color-adjust') };
    }));
    await page.emulateMedia({ media: null });
    expect(dots.length, 'the premise: list items to look at').toBeGreaterThan(0);
    for (const [i, dot] of dots.entries()) expect(dot, `bullet ${i + 1}`).toEqual({ shown: true, onPaper: 'exact' });
});

test('paycalc: with reduced motion "How is this calculated?" opens without sliding', async ({ page }) => {
    // Its three sibling reveals (the breakdown, the Boxing Day banner, the cards) are in the page's
    // reduced-motion list; this one was not, and slid open over 0.35s. Both settings are driven, so
    // the slide is seen to exist before its absence is believed.
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    // Counted by the transition's own start event, heard from before the tap: a count of animations still RUNNING
    // misses a 0.35s slide that has already finished on a loaded machine.
    const listen = () => page.locator('#hppNoteBody').evaluate(el => {
        /** @type {any} */ (window).__slides = 0;
        el.addEventListener('transitionrun', e => { if (e.target === el) /** @type {any} */ (window).__slides++; });
    });
    const slides = () => page.evaluate(() => /** @type {any} */ (window).__slides);
    for (const motion of /** @type {const} */ (['no-preference', 'reduce'])) {
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto('/paycalc.html');
        await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
        if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) {
            await page.locator('#hppCardToggle .collapse-chevron').click();
        }
        await expect(page.locator('#hppCardBody')).toHaveCSS('visibility', 'visible');
        await listen();
        await page.locator('#hppToggleBtn').click();
        await expect(page.locator('#hppNoteBody')).toHaveClass(/open/);
        if (motion === 'reduce') {
            // A transition starts at the next style change and its `transitionrun` goes out on the frame after: two
            // frames are past both, where a 500ms sleep guessed (test audit, 21 Dec 2026).
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            expect(await slides(), 'reduce: the note opens without sliding').toBe(0);
        } else {
            await expect.poll(slides, { message: 'no-preference: the note slides open' }).toBe(1);
        }
    }
});

// "the period buttons share the corner of the period field above them" (--radius-button under a 12px field) guarded
// today's look alone: Satin (only, since 2.8) draws the arrows as navy circles either side of the payslip, and
// satin-pages.spec.js → "Pay's payslip, its chevron and its arrows share one centre" holds them.

test('paycalc: every transition on the page takes its timing from the motion tokens', async ({ page }) => {
    // css-tokens.md → Motion vocabulary: "Use these tokens, not inline cubic-bezier(...) or a bare
    // ease." paycalc.css hand-wrote nine — the same 0.2s four times over, and two content reveals at
    // 0.4s and 0.35s with a bare `ease` beside siblings on --dur-slower. Read from the stylesheet the
    // browser parsed, so a comment cannot count and a rule inside a media query cannot hide.
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    // Every file of the sheet (STYLESHEET_PARTS): paycalc.css alone is its first part.
    const found = await page.evaluate((files) => {
        const sheets = [...document.styleSheets].filter(s => files.some(f => s.href?.endsWith('/' + f)));
        if (sheets.length !== files.length) return null;
        /** @type {string[]} */ const off = [];
        let read = 0;
        const walk = (/** @type {CSSRuleList} */ rules) => {
            for (const rule of /** @type {any[]} */ ([...rules])) {
                if (rule.cssRules) walk(rule.cssRules);
                if (!rule.style) continue;
                // The shorthand as written; a longhand only where no shorthand set it (a shorthand's
                // `none` reports its longhands' initial `ease`, which nobody wrote).
                const props = rule.style.getPropertyValue('transition') ? ['transition'] : ['transition-duration', 'transition-timing-function'];
                for (const prop of props) {
                    const v = rule.style.getPropertyValue(prop);
                    if (!v) continue;
                    read++;
                    const bare = v.replace(/var\([^)]*\)/g, '').replace(/(^|[\s,])0m?s(?=$|[\s,])/g, '$1');
                    if (/\d(?:\.\d+)?m?s\b/.test(bare) || /(?<![-\w])ease(?![-\w])/.test(bare) || /cubic-bezier\(/.test(bare)) {
                        off.push(`${rule.selectorText} { ${prop}: ${v} }`);
                    }
                }
            }
        };
        for (const sheet of sheets) walk(sheet.cssRules);
        return { read, off };
    }, [...sheetFiles('paycalc.css')]);
    expect(found, 'the premise: every file of paycalc.css is on the page').not.toBeNull();
    expect(found?.read, 'the premise: transitions were read').toBeGreaterThan(10);
    expect(found?.off, 'a timing written out by hand').toEqual([]);
});

// "a card header is the shared header — edge, padding and hint as on Operations" guarded today's shared header against
// a page-local copy. In Satin (only, since 2.8) each card page's sections are drawn by its own rules over the card
// recipe — Pay's sections are rows of the one sheet, under hairlines — so there is no one header to hold them to;
// satin-pages.spec.js holds Pay's.

test('paycalc: a banner\'s "view … card" link is a thumb-sized target, and takes no tap meant for the tick', async ({ page }, info) => {
    // A real button styled as a link, 12px on a line of its own: ~15px tall, under the app's 24px
    // floor, and the gate never sees it — it loads the page with no banner up. The other small text
    // controls already had an invisible hit area; this one was left out.
    test.skip(!isTouchProject(info), 'a thumb');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date('2026-08-20T09:00:00Z'));   // the award payslip offers the lump
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#bpActiveBanner')).toBeVisible();
    await page.locator('#bpBannerViewLink').evaluate(el => el.scrollIntoView({ block: 'center' }));
    const m = await page.locator('#bpBannerViewLink').evaluate(el => {
        const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const reach = (/** @type {number} */ dx, /** @type {number} */ dy) => {
            let n = 0;
            for (let i = 1; i <= 30; i++) {
                const hit = document.elementFromPoint(cx + dx * i, cy + dy * i);
                if (!hit || (hit !== el && !el.contains(hit))) break;
                n = i;
            }
            return n;
        };
        const banner = /** @type {Element} */ (el.parentElement);
        const label = /** @type {Element} */ (banner.querySelector('.banner-optin')).getBoundingClientRect();
        const atTick = document.elementFromPoint(label.left + 40, label.bottom - 1);
        return { drawn: Math.round(r.height), height: reach(0, -1) + reach(0, 1) + 1,
                 tickKeepsItsEdge: !!atTick?.closest('.banner-optin') };
    });
    expect(m.height, `the tap target (drawn ${m.drawn}px)`).toBeGreaterThanOrEqual(24);
    expect(m.tickKeepsItsEdge, 'the opt-in above keeps its own bottom edge').toBe(true);
});

test('paycalc: the rate badges print in the ink they have on screen, every kind', async ({ page }) => {
    // Every fill prints here (the print block's `*` keeps them), so the seven badges need no print
    // rules of their own — except RDW: the calendar's shift badge shares the name, and shared.css's
    // print rule for it would paint Pay's pale chip solid navy-teal with white words. Satin's paper (only, since 2.8;
    // paycalc-paper.css) prints each badge white under a hairline, so what is held is that none goes
    // solid or loses its ink, and EVERY badge keeps the ink it has on screen: until v29.35 a worked Sunday printed
    // today's blue and Boxing Day its gold while the screen drew both in Rest Day Working's raspberry.
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    const paint = () => page.locator('.rate-badge').evaluateAll(els => els.map(el => {
        const cs = getComputedStyle(el); return `${el.className}: ${cs.backgroundColor} / ${cs.color}`;
    }));
    const screen = await paint();
    expect(screen.some(s => s.includes('badge-rdw')), 'the premise: the RDW badge is on the page').toBe(true);
    await page.emulateMedia({ media: 'print' });
    const paper = await paint();
    await page.emulateMedia({ media: null });
    expect(paper.length, 'premise: every badge is read on paper').toBe(screen.length);
    for (const badge of paper) expect(badge, 'white paper, words in a colour of their own').toMatch(/: rgb\(255, 255, 255\) \/ (?!rgb\(255, 255, 255\))/);
    const ink = (/** @type {string[]} */ list) => list.map(s => `${s.split(':')[0]}: ${s.split(' / ')[1]}`);
    expect(ink(paper), 'each badge prints in the ink it has on screen').toEqual(ink(screen));
    expect(screen.some(s => s.includes('badge-sun')), 'the premise: a worked Sunday\'s badge, the one that differed').toBe(true);
});

// The sheet's header names the payslip as the page does — "Paid 20 November 2026" — never "20 Nov 26"
// (17 Nov 2026): the result card and the picker both spell the year out.
test('paycalc: the printed header names the payday with its whole year', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-17T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => localStorage.setItem('myb_pc_ns_migrated', '1'));
    await page.goto('/paycalc.html?payday=2026-11-20');
    await expect(page.locator('#netDisplay')).toHaveText(/£\d/);
    await expect(page.locator('.app-header')).toHaveAttribute('data-print-line', /^Paid 20 November 2026 \(P\d+\) · /);
});

// ── THE DESKTOP AUDIT (7 Nov 2026) ──────────────────────────────────────────────────────────────
// A laptop with a keyboard and a mouse — the station PC's shape. Each test pins one finding by what a
// member meets there: where Tab goes, what it can reach, what the pointer does to what it points at.
// July is the audit's own day (the visual harness's): P20, seventeen rows into a 26-row period list,
// with Saturday and Sunday shifts the calendar row can match.

/** Every stop the REAL Tab key makes from the top of the page until focus leaves it, measured after
 *  the scroll it causes has settled — the take-home bar follows that scroll a frame later. */
async function tabStops(page, { settleBar = false } = {}) {
    const stops = [];
    let waitForBar = settleBar;
    for (let i = 0; i < 150; i++) {
        await page.keyboard.press('Tab');
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        // A walk that reads the bar waits for it to agree with where the £ now is: WebKit, with the
        // clock pinned, gets there a few stops late. A bar that misses a second is not waited on
        // again, and the assertions judge it as it stands. 8px is the bar's TOP_INSET.
        if (waitForBar) await page.waitForFunction(() => {
            const bar = document.getElementById('stickyTotal');
            const net = document.getElementById('netDisplay')?.getBoundingClientRect();
            if (!bar || !net) return true;
            return bar.classList.contains('visible')
                ? net.bottom <= 9 || net.top >= innerHeight - 1
                : net.bottom >= 7 && net.top <= innerHeight + 1;
        }, null, { timeout: 1000, polling: 50 }).catch(() => { waitForBar = false; });
        const stop = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el || el === document.body) return null;
            const r = el.getBoundingClientRect();
            const bar = /** @type {HTMLElement} */ (document.getElementById('stickyTotal'));
            const barUp = bar.classList.contains('visible') && el !== bar;
            const b = bar.getBoundingClientRect();
            return {
                id: el.id || `${el.tagName.toLowerCase()}.${el.className}`,
                shut: !!el.closest('.collapsible-body:not(.open)'),
                region: el.closest('#settingsCard') ? 'settings' : el.closest('.period-controls') ? 'band'
                    : el.closest('#hoursCard') ? 'hours' : 'other',
                barUp,
                // Under it on BOTH axes: beside Satin's rail (a computer), the bar stands under the page, never under the
                // menu, so the rail's foot (the bell, Sign out) shares its height but not its place.
                under: barUp && r.right > b.left && r.left < b.right ? Math.max(0, Math.round(Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top))) : 0,
            };
        });
        if (!stop) break;
        stops.push(stop);
    }
    return stops;
}

// PAY1 — the collapsed cards hid their bodies from the EYE only: 20 of 61 Tab stops sat inside them,
// and one Space on the unseen "not in the pension scheme" tick moved the take-home with the card shut.
test('paycalc: a shut card keeps its controls out of the Tab order and the accessibility tree', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard walk at a laptop size');
    await openReturning(page);
    await expect(page.locator('#settingsBody')).not.toHaveClass(/open/);
    // The tick that moved the £: neither reachable nor named while its card is shut.
    await expect(page.locator('#pensionOptOutCheck')).toBeHidden();
    await expect(page.getByRole('checkbox', { name: /not in the pension scheme/i })).toHaveCount(0);

    const stops = await tabStops(page);
    expect(stops.length, 'the walk must reach the foot of the page to prove anything').toBeGreaterThan(25);
    expect(stops.filter(s => s.shut).map(s => s.id), 'no Tab stop inside a shut card').toEqual([]);

    // Opening the card gives its fields back: from its arrow, the next Tab lands inside it.
    await page.locator('#settingsToggle .collapse-chevron').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#settingsBody')).toHaveClass(/open/);
    await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('#settingsBody')),
        { message: 'Tab from the open card’s arrow goes into the card' }).toBe(true);
    await expect(page.getByRole('checkbox', { name: /not in the pension scheme/i })).toHaveCount(1);
});

// …and saving from the keyboard leaves the member where they were: the card stays open, focus on its button.
test('paycalc: Settings saved from the keyboard keeps the card open and focus on Save', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard path');
    await page.clock.setFixedTime(AUDIT_DAY);
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page);
    await page.addInitScript(PT_QUIET);   // a first visit, so the card is open with its Save button
    await page.goto('/paycalc.html');
    await payPageReady(page);
    await page.locator('#saveSettingsBtn').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#settingsSaveFeedback')).toHaveText('\u2713 Settings saved');
    await expect(page.locator('#settingsBody')).toHaveClass(/open/);
    await expect(page.locator('#saveSettingsBtn')).toBeFocused();
});

// PAY2 — on a desktop CSS `order` drew Settings last and left it FIRST in the DOM, so Tab went from the
// header to Your Settings at the foot of the page before coming back up to the tax-year tabs.
test('paycalc: on a desktop Tab follows the page — the period band and Hours before Your Settings', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard walk at a laptop size');
    await openReturning(page);
    const stops = await tabStops(page);
    const regions = stops.map(s => s.region);
    expect(regions.indexOf('band'), 'the period band is reached').toBeGreaterThan(-1);
    expect(regions.indexOf('band'), 'the tax-year tabs come before anything in Your Settings')
        .toBeLessThan(regions.indexOf('settings'));
    expect(regions.lastIndexOf('hours'), 'and the whole of Hours').toBeLessThan(regions.indexOf('settings'));
    expect(stops[regions.indexOf('band')].id).toBe('tyTab0');

    // The order is the DOM's, so it has to follow the breakpoint both ways: below 1024px the card
    // leads the work column's cards again (only the notes that head the page come before it), as a
    // first-time member on a phone meets it.
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(() => page.evaluate(() => document.querySelector('.period-controls')?.previousElementSibling?.id)).toBe('settingsCard');
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect.poll(() => page.evaluate(() => document.getElementById('hoursCard')?.nextElementSibling?.id)).toBe('settingsCard');
});

// PAY3 — the browser scrolls a newly focused control only just into view, which at the foot of the page
// put it under the fixed bar (the Move Your Pay Data arrow 84% covered, the guide link 95%); and the
// bar's own ring was navy on its navy fill.
test('paycalc: a control reached with Tab is never under the take-home bar, and the bar shows its own ring', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a keyboard walk at a laptop size');
    await openReturning(page);   // 1366×768, the audit's size: the foot of the page meets the bar
    const stops = await tabStops(page, { settleBar: true });
    expect(stops.some(s => s.barUp), 'the bar must be up for part of the walk, or this proves nothing').toBe(true);
    expect(stops.filter(s => s.under > 0).map(s => `${s.id}: ${s.under}px under the bar`)).toEqual([]);

    await page.locator('#disclaimerToggle').focus();
    await expect(page.locator('#stickyTotal'), 'at the foot of the page the bar is up, and so a Tab stop').toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.locator('#stickyTotal')).toBeFocused();
    const ring = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.outline = 'var(--focus-outline-light)';
        document.body.appendChild(probe);
        const want = getComputedStyle(probe).outlineColor;
        probe.remove();
        const s = getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('stickyTotal')));
        return { want, colour: s.outlineColor, style: s.outlineStyle, offset: parseFloat(s.outlineOffset), fill: s.backgroundColor };
    });
    expect(ring.style).toBe('solid');
    expect(ring.colour, 'the light token, which shows on the bar’s navy').toBe(ring.want);
    expect(ring.colour).not.toBe(ring.fill);
    expect(ring.offset, 'drawn inside the bar: its bottom edge is the window’s').toBeLessThan(0);
});

// PAY5 — the setup banner asked a member to check "⚙️ Your Settings below", and on a desktop the card is
// ~1,450px below it. The words are a link now, and it opens the card even after it was shut.
test('paycalc: the setup banner\'s "Your Settings" opens the card and brings it up', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the distance is a desktop one');
    await page.clock.setFixedTime(AUDIT_DAY);
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page);
    await page.addInitScript(PT_QUIET);   // a first visit: nothing saved, so the banner asks
    await page.goto('/paycalc.html');
    await payPageReady(page);
    const link = page.locator('#setupBanner a[href="#settingsCard"]');
    await expect(link).toBeVisible();
    await expect(page.locator('#setupBannerBody')).not.toContainText(/\btap\b/i);
    await page.locator('#settingsToggle .collapse-chevron').click();
    await expect(page.locator('#settingsBody')).not.toHaveClass(/open/);
    await page.evaluate(() => window.scrollTo(0, 0));

    await link.click();
    await expect(page.locator('#settingsBody')).toHaveClass(/open/);
    await expect(page.locator('#gradeSelectTrigger'), 'focus on the first thing the banner asks about').toBeFocused();
    await expect.poll(async () => Math.round((await page.locator('#settingsCard').boundingBox())?.y ?? 9999),
        { message: 'the card is brought up to the top of the screen' }).toBeLessThan(768 / 3);
});

// PAY6 — the `?` sheet grew to 620px on a desktop while Settings' `?` opens at the Tips' 340, beside an
// overlay scale that allows three widths and one cap. It is the Tips' width at every size now.
test('paycalc: the ? help sheet is the Tips\' width at every size', async ({ page }) => {
    await openReturning(page);
    for (const width of [1366, 820, 390]) {
        await page.setViewportSize({ width, height: 800 });
        await page.locator('#hoursCard .btn-card-tips').click();
        await expect(page.locator('#tipsLightbox')).toHaveClass(/open/);
        const w = await page.evaluate(() => {
            const probe = document.createElement('div');
            probe.style.cssText = 'position:absolute;width:min(var(--modal-wide), var(--modal-cap))';
            document.body.appendChild(probe);
            const want = probe.offsetWidth;
            probe.remove();
            // The overlay's own 20px padding bounds it too (a 390px phone leaves 350px, under the 90vw cap).
            return { want: Math.min(want, innerWidth - 40), got: /** @type {HTMLElement} */ (document.getElementById('tipsLightboxContent')).offsetWidth };
        });
        expect(w.got, `the sheet at ${width}px`).toBe(w.want);
        await page.keyboard.press('Escape');
        await expect(page.locator('#tipsLightbox')).not.toHaveClass(/visible/);
    }
});

// THE ? PANELS ARE THE SHARED TIPS SHEET (owner-approved, Nov 2026). They were a see-through glass sheet
// (white at 9% over the page) of bullet lists, so the page's own text showed through behind the help —
// confirmed on an iPhone. Now: the white sheet, the fixed title and ✕, section headings and icon rows
// every other page's ? opens. And because one sheet serves all five buttons, a panel scrolled to its end
// left the NEXT one opening part-way down, its first heading out of sight; each opens at its top now.
test('paycalc: each ? opens the white Tips sheet, headed and at its top', async ({ page }) => {
    await openReturning(page, { width: 375, height: 667 });
    const sheet = page.locator('#tipsLightboxContent');
    for (const key of ['settings', 'hours', 'accuracy', 'hpp', 'backpay']) {
        await openCardTips(page, key);
        await expect(page.locator('#tipsLightbox'), key).toHaveClass(/open/);
        await expect(page.locator('#tipsLbTitle'), key).not.toBeEmpty();
        // Opaque: nothing of the page can show through it. (Satin's sheet, only since 2.8, is its paper, not pure white.)
        // A colour with an alpha is serialised with one ("rgba(…)", "oklch(… / 0.5)"); an opaque one never is.
        expect(await sheet.evaluate(e => getComputedStyle(e).backgroundColor), `${key}: an opaque sheet`).not.toMatch(/\/|rgba|transparent/);
        await expect(page.locator('#tipsLbBody .tips-lb-section').first(), `${key}: sections are headed`).toBeVisible();
        expect(await page.locator('#tipsLbBody .tips-lb-item .tips-lb-icon').count(), `${key}: every row has its icon`)
            .toBe(await page.locator('#tipsLbBody .tips-lb-item').count());
        expect(await sheet.evaluate(e => e.scrollTop), `${key}: opens at its top`).toBe(0);
        // Leave it scrolled to its end, as a member who read it all would, for the next one to open after.
        await sheet.evaluate(e => { e.scrollTop = e.scrollHeight; });
        expect(await sheet.evaluate(e => e.scrollTop), `premise: ${key}'s panel scrolls on a phone`).toBeGreaterThan(0);
        await page.keyboard.press('Escape');
        await expect(page.locator('#tipsLightbox')).not.toHaveClass(/visible/);
    }
});

// PAY9 — a 3px navy stripe down the left of two notes, which on the navy canvas of the design before Satin was no stripe
// at all, only a white edge 3px inside every other card's. In Satin both notes sit on the page's light sheet (the
// disclaimer its last row, the privacy note a tinted panel), and the rule that stays is the one asked here: neither
// has a left stripe. The title said "on the navy canvas" until the test audit of 22 Dec 2026; they no longer sit on one.
test('paycalc: the disclaimer and the privacy note carry no left stripe', async ({ page }) => {
    await openReturning(page);
    for (const sel of ['.disclaimer', '#privacyNoteTop']) {
        expect(await page.locator(sel).evaluate(el => getComputedStyle(el).borderLeftWidth), sel).toBe('0px');
    }
});

// PAY10 — capped at 1,100px, the take-home bar had no edge on the navy canvas, and `space-between`
// put its label ~760px from the £ it names. Satin (only, since 2.8) stands the bar under the page's one sheet, the
// width of its content, and reads it as a payslip's last line: the words at the left, the £ at the right, as every
// row of the take-home above it. So the edge is held here, and the label's place no longer.
test('paycalc: on a desktop the take-home bar has an edge', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the capped bar is a desktop one');
    await openReturning(page);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect(page.locator('#stickyTotal')).toBeVisible();
    const g = await page.evaluate(() => {
        const bar = /** @type {HTMLElement} */ (document.getElementById('stickyTotal'));
        // The label's WORDS, not its box: a label left to grow fills the bar and still ends at the £.
        const words = document.createRange();
        words.selectNodeContents(/** @type {HTMLElement} */ (document.getElementById('stickyLabel')));
        const amount = /** @type {HTMLElement} */ (document.getElementById('stickyAmount')).getBoundingClientRect();
        const probe = document.createElement('div');
        probe.style.color = 'var(--on-navy-hairline)';
        document.body.appendChild(probe);
        const hairline = getComputedStyle(probe).color;
        probe.remove();
        const s = getComputedStyle(bar);
        return { gap: Math.round(amount.left - words.getBoundingClientRect().right), edge: s.borderTopWidth, edgeColour: s.borderTopColor, hairline };
    });
    expect(g.gap, 'premise: the label is before its £').toBeGreaterThan(0);
    expect(g.edge).toBe('1px');
    expect(g.edgeColour).toBe(g.hairline);
});

// PAY11 — six period-band controls and notes were --type-micro (10px), read at arm's length on a laptop,
// and first bumped for a mouse only. A phone at arm's length reads them no better, so they are the
// small step on every pointer (polish pass, Nov 2026). Satin (only, since 2.8) sets each of them its own step, every
// one at or above the small step, so what is held is the floor.
test('paycalc: the period band\'s small print is never under the small step, on any device', async ({ page }) => {
    await openReturning(page);
    const m = await page.evaluate(() => {
        const i = document.body.appendChild(document.createElement('i'));
        i.style.fontSize = 'var(--type-small)';
        const small = parseFloat(getComputedStyle(i).fontSize);
        i.remove();
        return { small, sizes: ['#saveStatus', '#clearBtn', '#rosterViewLink', '#rosterDaysToggle', '#periodBadge']
            .map(sel => parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector(sel))).fontSize)) };
    });
    expect(m.small, 'premise: the small step is read').toBeGreaterThan(0);
    for (const size of m.sizes) expect(size, `${JSON.stringify(m.sizes)} against the small step, ${m.small}px`).toBeGreaterThanOrEqual(m.small);
});

// PAY12 — "tap" in words a mouse and a keyboard read. Swept on the page a desktop first visit meets,
// with the Hours help open and the corrections row showing.
test('paycalc: nothing a mouse or a keyboard reads says "tap"', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the touch words are for touch');
    await page.clock.setFixedTime(AUDIT_DAY);
    await page.setViewportSize({ width: 1366, height: 768 });
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await payPageReady(page);
    await page.locator('#hoursShowMore').click();
    await page.locator('#hoursCard .btn-card-tips').click();
    await expect(page.locator('#tipsLightbox')).toHaveClass(/open/);
    const words = await page.evaluate(() => [document.body.innerText,
        ...[...document.querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label'))].join('\n'));
    expect(words.match(/[^\n]*\btap(s|ped|ping)?\b[^\n]*/gi) ?? []).toEqual([]);
});

// A PHONE NARROW FOR ITS TEXT (polish, 29 Nov 2026). At 320px, and at 412px with the page zoomed 1.3 times
// (the owner's larger text), the payslip picker cut its year to "202…" and each hours row left its words
// a ~115px column beside the boxes. Both now answer a container query in em (paycalc.css). Measured on
// the WIDEST name the picker can show — in Satin, the longest payday as the face writes it — not the one on
// screen; and a 375px phone at normal size keeps the side-by-side rows and the name at its full size.
test('paycalc: a phone narrow for its text keeps the payslip\'s whole name, its Year to Date examples whole and each hours row its words the width', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'one engine measures the fit; the condition is width and text size, not pointer');
    await page.clock.setFixedTime(AUDIT_DAY);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.addInitScript(() => { localStorage.setItem('myb_pc_gmiller_setup', '1'); });
    // After the web font has loaded: measured in the fallback face (CI, Nov 2026) the example read 33px too wide.
    const measure = () => page.evaluate(async () => { await document.fonts.ready;
        const face = /** @type {HTMLElement} */ (document.querySelector('#periodSelectTrigger .fieldpick-face'));
        const cs = getComputedStyle(face);
        // Satin's face (only, since 2.8; paycalc-payslip-header.js → periodFace) is the payday, its month short, without
        // its ● or its number: each payslip is shown in turn, as the face draws it, and the most it is cut by is the room.
        const sel = /** @type {HTMLSelectElement} */ (document.getElementById('periodSelect'));
        const was = sel.value;
        let cut = 0, lines = 0;
        for (const o of [...sel.options]) {
            sel.value = o.value;
            sel.dispatchEvent(new Event('input'));   // select-sheet.js repaints the face on `input`
            cut = Math.max(cut, face.scrollWidth - face.clientWidth);
            const r = document.createRange(); r.selectNodeContents(face);
            lines = Math.max(lines, new Set([...r.getClientRects()].filter(b => b.width > 1).map(b => Math.round(b.bottom / 8))).size);
        }
        sel.value = was;
        sel.dispatchEvent(new Event('input'));
        const rows = [...document.querySelectorAll('#hoursCard .hours-row')].filter(r => r.getClientRects().length)
            .map(r => {
                // The row's words: in Satin (only, since 2.8) its title, chip and line are the row's own grid cells
                // (`.h-info` is `display: contents`), and the line under them is the words that need the width.
                const title = /** @type {HTMLElement} */ (r.querySelector('.h-title')).getBoundingClientRect();
                const words = /** @type {HTMLElement} */ (r.querySelector('.h-sub'));
                const rs = getComputedStyle(r);
                const ctl = /** @type {Element} */ (r.lastElementChild).getBoundingClientRect();
                return { share: words.offsetWidth / (r.clientWidth - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight)),
                         stacked: ctl.top >= title.bottom - 1 };
            });
        // The Year to Date pair's longer example, "e.g. 18,000.00", whole in its box (the pair stacks when narrow).
        const tax = /** @type {HTMLInputElement} */ (document.getElementById('ytdPay'));
        const ts = getComputedStyle(tax);
        // The font from its longhands: a browser may serialise the `font` shorthand as '' when a field sets
        // tabular figures, and the probe then measures the example in the default face (33px wide of the truth in CI).
        const probe = document.createElement('span');
        probe.style.cssText = 'position:absolute;white-space:nowrap';
        Object.assign(probe.style, { fontStyle: ts.fontStyle, fontWeight: ts.fontWeight, fontSize: ts.fontSize,
            fontFamily: ts.fontFamily, fontVariantNumeric: ts.fontVariantNumeric, letterSpacing: ts.letterSpacing });
        probe.textContent = tax.placeholder; document.body.append(probe);
        // From the border box (offsetWidth, layout px): an input's clientWidth is already its content box in Chromium,
        // so taking the padding off it again counted the padding twice — 40px of room Satin's box (only, since 2.8) has.
        const ytdRoom = tax.offsetWidth - parseFloat(ts.borderLeftWidth) - parseFloat(ts.borderRightWidth)
            - parseFloat(ts.paddingLeft) - parseFloat(ts.paddingRight) - probe.offsetWidth;
        probe.remove();
        return { faceRoom: -cut, lines, font: cs.fontSize, rows, ytdRoom };
    });
    for (const [label, width, zoom] of /** @type {const} */ ([['320px', 320, 1], ['412px at 1.3 times', 412, 1.3]])) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/paycalc.html');
        await payPageReady(page);
        if (zoom !== 1) await page.evaluate(z => { document.documentElement.style.zoom = String(z); }, zoom);
        const m = await measure();
        expect(m.faceRoom, `${label}: the widest payslip name fits the picker whole`).toBeGreaterThanOrEqual(0);
        expect(m.lines, `${label}: every payslip's name on one line between the arrows`).toBe(1);
        expect(m.ytdRoom, `${label}: "e.g. 18,000.00" fits its Year to Date box`).toBeGreaterThanOrEqual(0);
        expect(m.rows.length, `${label}: premise — hours rows on screen`).toBeGreaterThan(3);
        for (const r of m.rows) {
            expect(r.stacked, `${label}: the boxes sit under the words`).toBe(true);
            expect(r.share, `${label}: the words take the row’s width`).toBeGreaterThan(0.95);
        }
    }
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/paycalc.html');
    await payPageReady(page);
    const normal = await measure();
    expect(normal.font, 'a 375px phone keeps the name at its full size, 18px').toBe('18px');
    expect(normal.faceRoom).toBeGreaterThanOrEqual(0);
    // With room to spare, not just whole: the pair once fitted a 375px phone by 1px here and missed by 3px in CI's browser,
    // because its stacking query's em was Satin's 14px (paycalc-fields.css → "The Year to Date pair stacks").
    expect(normal.ytdRoom, 'a 375px phone: each Year to Date example whole, with 8px to spare').toBeGreaterThanOrEqual(8);
    expect(normal.rows.every(r => !r.stacked), 'a 375px phone keeps its boxes beside the words').toBe(true);
});

// ── THE DRAWING AUDIT (16 Dec 2026) ─────────────────────────────────────────────────────────────────
// Satin's Pay rules (paycalc-satin.css, on every device since v29.34) out-ranked base rules that mattered, and drew
// some states not at all. Each test below reads what a member sees and failed with its rule deleted
// (scripts/mutate.mjs; the fix report names the line). The owner's calls: a calendar suggestion is marked gold (O1);
// the ± deduct state keeps a tint (O2); 2× text on a 320px phone is supported (O3).

/** A colour as this page computes it, for a `background-color` comparison.
 *  @param {import('@playwright/test').Page} page @param {string} value */
const pcGround = (page, value) => page.evaluate((v) => {
    const i = document.createElement('i'); i.style.backgroundColor = v; document.body.append(i);
    const c = getComputedStyle(i).backgroundColor; i.remove(); return c;
}, value);

test('paycalc: a figure the calendar suggested is marked gold, apart from one the member typed', async ({ page }) => {
    // B1 / O1. Satin redrew a suggested box as the plain field, so "the calendar's, not saved" (invariant 11) and
    // "mine, saved" looked alike, while the ? panel and the guide said "filled fields turn gold".
    await page.clock.setFixedTime(new Date('2026-10-22T09:00:00Z'));
    await seedSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        // Saturday as the calendar filled it (gold); Sunday typed by hand (plain).
        localStorage.setItem('myb_pc_gmiller_p57', JSON.stringify({ satH: 8, satM: 30, sunH: 17, sunM: 5 }));
        localStorage.setItem('myb_pc_gmiller_snap_57', JSON.stringify({ satH: 8, satM: 30, sunH: 16, sunM: 30,
            bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0, rdwH: 0, rdwM: 0, boxH: 0, boxM: 0 }));
    });
    await page.goto('/paycalc.html?payday=2026-10-23');
    await expect(page.locator('#satH')).toHaveClass(/roster-suggested/);
    await expect(page.locator('#sunH')).not.toHaveClass(/roster-suggested/);
    // Each box eases its colours (`transition`), so it is read once they have landed.
    const look = (/** @type {string} */ id) => page.locator('#' + id).evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => {
        const cs = getComputedStyle(e); return { ground: cs.backgroundColor, edge: cs.borderTopColor };
    }));
    const goldGround = await pcGround(page, 'color-mix(in oklab, var(--accent-gold) 16%, white)');
    const goldEdge = await pcColour(page, 'color-mix(in oklab, var(--accent-gold) 20%, var(--gold-text))');
    for (const id of ['satH', 'satM']) {
        expect(await look(id), `${id}, the calendar's`).toEqual({ ground: goldGround, edge: goldEdge });
    }
    const typed = await look('sunH');
    expect(typed.ground, 'a typed figure is the plain field').toBe(await pcGround(page, 'var(--field-bg)'));
    expect(typed.edge).not.toBe(goldEdge);
    // Focused, the suggested box takes the white "filling in" state like any other.
    // A PREMISE, not a branch: a box that takes typing is `:focus-visible` however it was focused (the standard's own
    // rule), and inside an `if` a browser that answered otherwise would have skipped the assertion in silence.
    await page.locator('#satH').focus();
    expect(await page.locator('#satH').evaluate(e => e.matches(':focus-visible')), 'premise: the focused box shows its focus').toBe(true);
    expect((await look('satH')).ground, 'focused, the box is white').toBe(await pcGround(page, 'white'));
});

test('paycalc: "Usual pattern only" is drawn as a warning, not in the success green', async ({ page }) => {
    // B7. Satin's green chip out-ranked `.base-only`, so the badge saying the recorded changes were NOT read wore
    // the same green as "✓ Includes recorded changes".
    await page.clock.setFixedTime(AUDIT_DAY);
    await seedSession(page);
    await seedMember(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.failGetDocs = true;
    });
    await page.goto('/paycalc.html');
    const badge = page.locator('#rosterStateBadge');
    await expect(badge).toHaveClass(/base-only/);
    await expect(badge).toHaveCSS('color', await pcColour(page, 'var(--orange-text)'));
    expect(await badge.evaluate(e => getComputedStyle(e).color)).not.toBe(await pcColour(page, 'var(--success-text)'));
});

test('paycalc: the ± set to deduct is tinted, so add and deduct do not look alike', async ({ page }, info) => {
    // B8 / O2. Satin's quiet circle drew both states the same, the glyph alone telling them apart.
    await openReturning(page, isTouchProject(info) ? { width: 393, height: 800 } : undefined);
    await page.locator('#hoursShowMore').click();
    const sign = page.locator('#adjSignBtn');
    await expect(sign).toBeVisible();
    await page.mouse.move(0, 0);
    const settled = () => sign.evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => {
        const cs = getComputedStyle(e); return { ground: cs.backgroundColor, ink: cs.color };
    }));
    const add = await settled();
    await clickInView(sign);
    await expect(sign).toHaveClass(/negative/);
    await page.mouse.move(0, 0);
    const deduct = await settled();
    expect(deduct.ground, 'the deduct state has a ground of its own').not.toBe(add.ground);
    expect(deduct).toEqual({ ground: await pcGround(page, 'color-mix(in oklab, var(--error-red) 8%, white)'), ink: await pcColour(page, 'var(--error-text)') });
});

test('paycalc: "Add them" on the take-home tile wears the navy ring', async ({ page }, info) => {
    // B5. Gold was right on the old navy panel; on Satin's pale green tile it measured 1.26:1.
    test.skip(isTouchProject(info), 'a keyboard');
    await openReturning(page);
    const add = page.locator('#netYtdNudgeBtn');
    await expect(add, 'premise: the Year to Date pointer shows on this payslip').toBeVisible();
    await page.keyboard.press('Shift');
    await add.focus();
    expect(await add.evaluate(e => ({ focus: e.matches(':focus-visible'), style: getComputedStyle(e).outlineStyle, colour: getComputedStyle(e).outlineColor })))
        .toEqual({ focus: true, style: 'solid', colour: await pcColour(page, 'var(--primary-blue)') });
});

for (const width of [320, 360]) {
    test(`paycalc: at 2× text on a ${width}px phone nothing runs off the screen, and the take-home bar covers nothing`, async ({ page }) => {
        // B3, B4, B11 / O3. At 320px the summary's figures ran past the edge and the page scrolled 42px sideways;
        // the headline figure was 293px of ink in a 254px box; "Estimated" ran 10px under the bar's £; a fixed 70px
        // reserve left the disclaimer and its More under a 146–177px bar; two chips' lines overlapped; and
        // "✓ Includes recorded changes" ended at 391px.
        await openReturning(page, { width, height: 700 });
        // At the normal size the bar is unchanged: its £ shares the words' line, and drops under them only when a word
        // and the £ cannot share one (below).
        await expect(page.locator('#stickyTotal')).toBeVisible();
        expect(await page.evaluate(() => {
            const l = /** @type {HTMLElement} */ (document.getElementById('stickyLabel')).getBoundingClientRect();
            const a = /** @type {HTMLElement} */ (document.getElementById('stickyAmount')).getBoundingClientRect();
            return a.top < l.bottom && a.bottom > l.top && a.left >= l.right - 0.5;
        }), 'at 1×, the £ sits beside the bar\'s words').toBe(true);
        await scaleText(page, 2);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const m = await page.evaluate(() => {
            const vw = document.documentElement.clientWidth;
            const net = /** @type {HTMLElement} */ (document.getElementById('netDisplay'));
            const chips = [...document.querySelectorAll('.prov-chip, #rosterStateBadge, .period-badge')]
                .filter(e => /** @type {HTMLElement} */ (e).offsetParent)
                .map(e => { const cs = getComputedStyle(e), words = document.createRange(); words.selectNodeContents(e);
                    // the WORDS' right edge, not the chip's: a capped chip that will not wrap lets its words run on past it
                    const right = Math.max(e.getBoundingClientRect().right, ...[...words.getClientRects()].map(x => x.right));
                    return { t: e.textContent?.trim().slice(0, 30), right: Math.round(right), lineOk: parseFloat(cs.lineHeight) >= parseFloat(cs.fontSize) * 1.2 }; });
            return {
                vw, pageWidth: document.documentElement.scrollWidth,
                values: [...document.querySelectorAll('.sum-row .val')].filter(e => /** @type {HTMLElement} */ (e).offsetParent)
                    .map(e => Math.round(e.getBoundingClientRect().right)),
                net: { ink: net.scrollWidth, box: net.clientWidth }, chips,
            };
        });
        expect(m.pageWidth, 'the page never scrolls sideways').toBeLessThanOrEqual(m.vw);
        expect(m.values.length, 'premise: summary rows on screen').toBeGreaterThan(3);
        for (const right of m.values) expect(right, 'a summary figure inside the screen').toBeLessThanOrEqual(m.vw);
        expect(m.net.ink, 'the take-home figure fits its tile').toBeLessThanOrEqual(m.net.box);
        expect(m.chips.length, 'premise: chips on screen').toBeGreaterThan(1);
        for (const c of m.chips) {
            expect(c.right, `"${c.t}" inside the screen`).toBeLessThanOrEqual(m.vw);
            expect(c.lineOk, `"${c.t}": its lines cannot overlap`).toBe(true);
        }
        expect(await clippedText(page, 'main'), 'no words cut inside the sheet').toEqual([]);

        // The bar: its words and its £ never overlap.
        await page.evaluate(() => window.scrollTo(0, 0));
        await expect(page.locator('#stickyTotal')).toBeVisible();
        const bar = await page.evaluate(() => {
            const words = document.createRange();
            words.selectNodeContents(/** @type {HTMLElement} */ (document.getElementById('stickyLabel')));
            const a = /** @type {HTMLElement} */ (document.getElementById('stickyAmount')).getBoundingClientRect();
            const under = [...words.getClientRects()].filter(r => r.width > 0)
                .some(r => r.right > a.left + 0.5 && r.left < a.right - 0.5 && r.bottom > a.top + 0.5 && r.top < a.bottom - 0.5);
            return { under, amountRight: Math.round(a.right), vw: document.documentElement.clientWidth };
        });
        expect(bar.under, 'the bar\'s words run under its £').toBe(false);
        expect(bar.amountRight, 'the bar\'s £ inside the screen').toBeLessThanOrEqual(bar.vw);
        // …and scrolled to the foot, the disclaimer's More is clear of it. Scrolled again on each look: the reserve follows
        // the bar's measured height a frame or so after the text grows, and the foot moves down with it.
        await expect.poll(() => page.evaluate(() => {
            window.scrollTo(0, document.documentElement.scrollHeight);
            const b = /** @type {HTMLElement} */ (document.getElementById('stickyTotal'));
            const t = /** @type {HTMLElement} */ (document.getElementById('disclaimerToggle')).getBoundingClientRect();
            return b.classList.contains('visible') ? Math.round(b.getBoundingClientRect().top - t.bottom) : 'hidden';
        }), { message: 'the disclaimer\'s More sits above the bar' }).toBeGreaterThanOrEqual(0);
    });
}

test('paycalc: a setting\'s picker shows its whole answer at larger text', async ({ page }) => {
    // B13. At 1.3× on a 360px phone "None (or paid by direct debit)" was 293px of text in a 274px face, ending "…".
    await page.setViewportSize({ width: 360, height: 800 });
    await page.clock.setFixedTime(AUDIT_DAY);
    await seedSession(page);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await payPageReady(page);
    await scaleText(page, 1.3);
    const face = page.locator('#studentLoan').locator('xpath=..').locator('.fieldpick .fieldpick-face');
    await expect(face).toHaveText('None (or paid by direct debit)');
    // The words' own ink against the room the trigger gives them (inside its padding, clear of the chevron): an
    // ellipsis lays the whole run out and paints only part of it, and a face that will not wrap widens itself past
    // the trigger, so neither the face's own box nor its scroll width can see the cut.
    const g = await face.evaluate(e => {
        const t = /** @type {HTMLElement} */ (e.closest('.fieldpick')), cs = getComputedStyle(t), r = t.getBoundingClientRect();
        const words = document.createRange(); words.selectNodeContents(e);
        return { ink: Math.max(...[...words.getClientRects()].map(x => x.right)), room: r.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) };
    });
    expect(g.ink, 'the face holds its words whole, inside the trigger').toBeLessThanOrEqual(g.room + 0.5);
});

test('paycalc: the refusal stands on the canvas alone, never as a card on the sheet', async ({ page }) => {
    // B12. On a computer the refusal card sat on the page's sheet, flush to its top edge: a card on a card.
    await page.setViewportSize({ width: 1366, height: 800 });
    await seedSession(page, DISPATCHER);
    await page.addInitScript(PT_QUIET);
    await page.goto('/paycalc.html');
    await expect(page.locator('#unsupportedGradeBanner')).toBeVisible();
    expect(await page.locator('main').evaluate(e => { const cs = getComputedStyle(e); return { ground: cs.backgroundColor, shadow: cs.boxShadow }; }))
        .toEqual({ ground: 'rgba(0, 0, 0, 0)', shadow: 'none' });
});

test('paycalc: a mouse gets hover on every control that acts', async ({ page }, info) => {
    // B9. Each base `:hover` lost to Satin's resting rule on specificity: 20 of 23 controls did not answer a pointer
    // (SATIN_DESIGN_LANGUAGE.md: "A mouse gets hover").
    test.skip(isTouchProject(info), 'a mouse');
    await openReturning(page);
    await page.locator('#hoursShowMore').click();
    if (!await page.locator('#hppCardBody').evaluate(el => el.classList.contains('open'))) {
        await page.locator('#hppCardToggle .collapse-chevron').click();
    }
    const still = [];
    for (const sel of ['#prevBtn', '#peerPlus', '#adjSignBtn', '#hoursShowMore', '#bdBtn', '#hppToggleBtn',
        '.hpp-mode-opt:not(:has(input:checked))', '.guide-footer-link a', '.roster-view-link', '#fillYearBtn']) {
        const el = page.locator(sel).first();
        await el.scrollIntoViewIfNeeded();
        await page.mouse.move(0, 0);
        const ground = () => el.evaluate(e => Promise.all(e.getAnimations().map(a => a.finished)).then(() => getComputedStyle(e).backgroundColor));
        const rest = await ground();
        await el.hover();
        if (await ground() === rest) still.push(sel);
    }
    expect(still, 'no change under the pointer').toEqual([]);
});

test('paycalc: under Windows High Contrast every filled button keeps its edge', async ({ page }) => {
    // B6. The theme paints every fill as the page, and Satin's `border: 0` out-ranked shared-cards.css's ButtonText
    // edge, so Copy as text, Restore, the ‹ ›, the ± and the stepper read as plain words. (Fill these from your calendar is
    // words that act since Release 9, drawn by no fill, as Clear all entries.)
    await openReturning(page, { width: 375, height: 800 });
    await page.locator('#hoursShowMore').click();
    await page.emulateMedia({ forcedColors: 'active' });
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches), 'the emulation took').toBe(true);
    const bare = await page.evaluate(() => ['#prevBtn', '#nextBtn', '#fillFromRosterBtn', '#peerMinus', '#peerPlus', '#adjSignBtn',
        '#hoursShowMore', '#bdBtn', '#ptCopy', '#ptRestore', '#ptPasteGo', '#ptDownload', '#hppToggleBtn']
        .filter(sel => { const e = document.querySelector(sel); if (!e) return true;
            const cs = getComputedStyle(e); return cs.borderTopStyle === 'none' || parseFloat(cs.borderTopWidth) < 1; }));
    expect(bare, 'a filled button drawn by its fill alone').toEqual([]);
});

test('paycalc: on paper the hours carry their units, and the adjustment its £ beside the figure', async ({ page }) => {
    // B2 and B10. An adjustment of 125.50 printed "+12£5.50" (the £ stayed absolutely placed over a box whose padding
    // paper had zeroed); the hours printed "16 : 50" like a clock time, the colon lifted; the peer-training count sat
    // left of the figure column with no unit.
    await openReturning(page, { width: 1366, height: 900 });
    await page.locator('#hoursShowMore').click();
    await page.locator('#otherAdj').fill('125.50');
    await page.locator('#satH').fill('16');
    await page.locator('#satM').fill('50');
    await page.locator('#peerPlus').click();
    await page.emulateMedia({ media: 'print' });
    const p = await page.evaluate(() => {
        const sym = /** @type {HTMLElement} */ (document.querySelector('#hoursCard .pfx--adj .pfx-sym')).getBoundingClientRect();
        const box = /** @type {HTMLInputElement} */ (document.getElementById('otherAdj'));
        const b = box.getBoundingClientRect(), pad = parseFloat(getComputedStyle(box).paddingLeft);
        const sat = /** @type {HTMLElement} */ (document.getElementById('satH').closest('.hours-row'));
        const shown = (/** @type {Element} */ e) => getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0;
        const peer = /** @type {HTMLElement} */ (document.getElementById('peerVal')), row = /** @type {HTMLElement} */ (peer.closest('.hours-row'));
        const unit = /** @type {HTMLElement} */ (row.querySelector('.stepper-unit'));
        return {
            symBesideFigure: sym.right <= b.left + pad + 0.5,
            units: [...sat.querySelectorAll('.hhmm-lbl')].filter(shown).map(e => e.textContent?.trim()),
            colon: [...sat.querySelectorAll('.hhmm-sep')].some(shown),
            peerUnit: shown(unit) ? unit.textContent?.trim() : null,
            peerAtRight: Math.round(row.getBoundingClientRect().right - unit.getBoundingClientRect().right),
        };
    });
    await page.emulateMedia({ media: null });
    expect(p.symBesideFigure, 'the £ prints beside the figure, not over it').toBe(true);
    expect(p.units, 'each hours figure prints with its unit').toEqual(['hrs', 'mins']);
    expect(p.colon, 'no clock-time colon on paper').toBe(false);
    expect(p.peerUnit, 'the peer-training count prints with its unit').toBe('days');
    expect(p.peerAtRight, 'and at the figure column\'s right edge').toBeLessThanOrEqual(2);
});

// PAY'S TAKE-HOME BAR IS THE PAGE'S WIDTH (the stylesheet audit, 22 Dec 2026): from 1600px the page grows to 1320px beside the rail, and
// the bar under it stopped at 1100px. Admin's bars: satin-pages.spec.js.
test('paycalc: on a wide screen the take-home bar starts and ends where the page does', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a computer\'s rail');
    for (const width of [1366, 1920]) {
        await openReturning(page, { width, height: 900 });
        const [app, bar] = await page.evaluate(() => {
            /** @type {HTMLElement} */ (document.getElementById('stickyTotal')).classList.add('visible');
            return ['.app', '#stickyTotal'].map(s => { const r = /** @type {HTMLElement} */ (document.querySelector(s)).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; });
        });
        for (const k of [0, 1]) expect(Math.abs(bar[k] - app[k]), `at ${width}px the bar is ${bar}, the page ${app}`).toBeLessThanOrEqual(2);
    }
});

// ONE RECEIPT ON EVERY PAGE (the stylesheet audit, 22 Dec 2026): the line under a pressed button had Satin's 10px corner and hairline on
// Admin and Settings, and the older plain box here.
test('paycalc: a saved or failed line under a button is the same box as Admin\'s', async ({ page }) => {
    await openReturning(page, { width: 375, height: 812 });
    const looks = await page.evaluate(() => ['settings-save-feedback is-ok', 'settings-save-feedback is-warn', 'pt-status pt-status--ok', 'pt-status pt-status--warn', 'feedback success', 'feedback error'].map(c => {
        const p = document.createElement('p'); p.className = c; p.textContent = 'Saved'; document.body.append(p);
        const s = getComputedStyle(p); const out = { radius: s.borderRadius, edge: s.boxShadow, mark: getComputedStyle(p, '::before').content }; p.remove(); return out;
    }));
    // Never by colour alone: Admin's and Settings' words lead with their own mark, and Pay's is drawn here.
    const marks = looks.map(l => l.mark.slice(0, 2));
    for (const l of looks) delete (/** @type {any} */ (l)).mark;
    expect(marks).toEqual(['no', 'no', '"✓', '"⚠', 'no', 'no']);
    const [ok, warn, ptOk, ptWarn, success, error] = looks;
    expect(success.radius, 'premise: the shared box').toBe('10px');
    expect(success.edge).toContain('inset');
    expect([ok, ptOk]).toEqual([success, success]);
    expect([warn, ptWarn]).toEqual([error, error]);
    expect(error.edge, 'and good news is not edged as bad').not.toBe(success.edge);
});
