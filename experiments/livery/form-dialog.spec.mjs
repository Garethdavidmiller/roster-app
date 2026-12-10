// THE FORM DIALOG RECIPE, RENDERED (SATIN_DESIGN_LANGUAGE.md §0.3 A). A form of several fields has no helper in
// overlay.js, so the guide builds one from the shared dialog parts — `.dialog-lb-content`, `.dialog-title`,
// `label.field-eyebrow` over `.dialog-input`, `.dialog-actions` — opened by `createLightbox`. This injects exactly that
// markup into the Calendar (`satinpage`) and Admin (`satinadmin`), Satin on, phone and computer, and holds it to what
// the guide promises: the dialog width, its 18/700 title, the one label 4px over its field, two 44px acts at the
// pop-up's size, focus on the first field when it opens and back on the opener when it closes.
//
// Its photographs are the screenshot reference for a new form dialog (out/coverage/form-dialog/, gitignored):
//   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
//     --config=experiments/livery/playwright.config.mjs --trace off form-dialog.spec.mjs
// Building the guide's check found the label sat flush on its field (a <label> is inline, so `.field-eyebrow`'s 4px
// never landed) — shared-cards.css now makes `label.field-eyebrow` a block.
import { test, expect } from '../../e2e/fixtures.js';
import { CONFIG } from '../../roster-data.js';
import { seedCalendarMember, suppressCalendarNotices, seedMemberSession } from '../../e2e/helpers.js';
import { mkdirSync } from 'node:fs';

const OUT = new URL('./out/coverage/form-dialog/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const HTML = `<div id="exampleOverlay" class="lb-overlay" role="dialog" aria-modal="true" aria-labelledby="exampleTitle">
  <div id="exampleContent" class="lb-content dialog-lb-content">
    <h2 class="dialog-title" id="exampleTitle">Example form</h2>
    <p class="dialog-message">A sample built from this guide’s recipe — not a screen in the app.</p>
    <div>
      <label class="field-eyebrow" for="exampleDays">Days</label>
      <select id="exampleDays" class="dialog-input"><option>Weekdays</option><option>Weekends</option><option>Any day</option></select>
    </div>
    <div>
      <label class="field-eyebrow" for="exampleFrom">From</label>
      <input type="date" id="exampleFrom" class="dialog-input" value="2026-12-14">
    </div>
    <div>
      <label class="field-eyebrow" for="exampleNote">A note</label>
      <input id="exampleNote" class="dialog-input" type="text" maxlength="120">
    </div>
    <div class="dialog-actions">
      <button type="button" class="dialog-btn dialog-btn-cancel" id="exampleCancel">Cancel</button>
      <button type="button" class="dialog-btn dialog-btn-confirm" id="exampleSave">Save</button>
    </div>
  </div>
</div>`;

for (const desk of [false, true]) for (const where of ['calendar', 'admin']) {
    test(`form dialog — ${where}, ${desk ? 'computer' : 'phone'}`, async ({ page }) => {
        await page.setViewportSize(desk ? { width: 1366, height: 900 } : { width: 390, height: 844 });
        await page.addInitScript(() => localStorage.setItem('myb_satin_calendar', '1'));
        if (where === 'calendar') {
            await seedCalendarMember(page, CONFIG.ADMIN_NAMES[0]); await suppressCalendarNotices(page); await page.goto('/');
        } else {
            await seedMemberSession(page, 'G. Miller'); await page.goto('/admin.html');
        }
        await expect(page.locator('body')).toHaveClass(/satin/);
        await page.waitForTimeout(800);
        await page.evaluate(async html => {
            document.body.insertAdjacentHTML('beforeend', html);
            const { createLightbox } = await import('./overlay.js');
            const { enhanceSelect } = await import('./select-sheet.js');
            const { initDatePickers } = await import('./date-picker.js');
            // The dropdown is the app's sheet, never the OS's popup; the date is the app's picker. Both BEFORE open.
            enhanceSelect(/** @type {HTMLSelectElement} */ (document.getElementById('exampleDays')), { title: 'Days', createLightbox });
            initDatePickers(['exampleFrom']);
            const opener = document.createElement('button');
            opener.id = 'exampleOpener'; opener.textContent = 'Open the example';
            document.querySelector('main')?.prepend(opener); opener.focus();
            const lb = createLightbox({
                overlay: /** @type {Element} */ (document.getElementById('exampleOverlay')),
                content: /** @type {Element} */ (document.getElementById('exampleContent')),
                // The enhanced dropdown's trigger, not the hidden <select> it holds the value for.
                initialFocus: () => /** @type {Element} */ (document.querySelector('#exampleContent .fieldpick')),
            });
            document.getElementById('exampleCancel')?.addEventListener('click', () => lb.close());
            lb.open();
        }, HTML);
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.activeElement?.classList.contains('fieldpick')), 'focus opens on the first field — the dropdown\'s trigger').toBe(true);
        await page.locator('#exampleContent').screenshot({ path: `${OUT}${where}-${desk ? 'computer' : 'phone'}.png` });
        const m = await page.evaluate(() => {
            const px = (/** @type {Element} */ e) => e.getBoundingClientRect();
            const panel = /** @type {Element} */ (document.getElementById('exampleContent'));
            const title = getComputedStyle(/** @type {Element} */ (document.getElementById('exampleTitle')));
            const label = /** @type {Element} */ (document.querySelector('label[for="exampleNote"]'));
            const field = /** @type {Element} */ (document.getElementById('exampleNote'));
            const acts = [...document.querySelectorAll('#exampleContent .dialog-btn')];
            return {
                width: Math.round(px(panel).width), modalWide: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--modal-wide')),
                title: `${title.fontSize}/${title.fontWeight}`, labelWeight: getComputedStyle(label).fontWeight,
                labelSize: getComputedStyle(label).fontSize, typeLabel: getComputedStyle(label).getPropertyValue('--type-label').trim(),   // the label's own: a computer's type step redefines the scale below :root
                labelGap: Math.round(px(field).top - px(label).bottom),
                actHeights: acts.map(a => Math.round(px(a).height)), actWeights: acts.map(a => getComputedStyle(a).fontWeight),
            };
        });
        expect(m.width, 'the dialog takes --modal-wide, capped at 90% of a phone').toBe(desk ? m.modalWide : Math.round(390 * 0.9));
        expect(m.title, 'a pop-up title: 18px / 700').toBe('18px/700');
        expect(m.labelWeight, 'the one field label: 600').toBe('600');
        expect(m.labelSize, 'the one field label is the scale\'s label size (today\'s eyebrow is a size smaller)').toBe(m.typeLabel);
        expect(m.labelGap, 'a label sits 4px over its field').toBe(4);
        expect(m.actHeights, 'two acts, each 44px').toEqual([44, 44]);
        expect(m.actWeights).toEqual(['600', '600']);
        // A PICKER OPENS OVER THE DIALOG and hands focus back to its own field when it closes, the dialog still open.
        const view = /** @param {string} sel */ sel => page.evaluate(q => {
            const c = /** @type {Element} */ (document.querySelector(q)); const r = c.getBoundingClientRect();
            return c.contains(document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 60)));
        }, sel);
        await page.locator('#exampleContent .fieldpick').click(); await page.waitForTimeout(500);
        expect(await view('.picker-sheet-overlay.visible .picker-sheet'), 'the dropdown\'s sheet is on top of the dialog').toBe(true);
        await page.screenshot({ path: `${OUT}${where}-${desk ? 'computer' : 'phone'}-dropdown-open.png` });
        await page.keyboard.press('Escape'); await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.activeElement?.classList.contains('fieldpick')), 'focus back on the dropdown').toBe(true);
        await page.locator('#exampleContent .date-trigger').click(); await page.waitForTimeout(500);
        expect(await view('.dp-overlay.visible .dp-content'), 'the date picker is on top of the dialog').toBe(true);
        await page.screenshot({ path: `${OUT}${where}-${desk ? 'computer' : 'phone'}-date-open.png` });
        await page.keyboard.press('Escape'); await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.activeElement?.classList.contains('date-trigger')), 'focus back on the date field').toBe(true);
        expect(await page.locator('#exampleOverlay').evaluate(o => o.classList.contains('visible')), 'the dialog is still open').toBe(true);
        await page.click('#exampleCancel');
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.activeElement?.id), 'focus returns to what opened it').toBe('exampleOpener');
    });
}
