// @ts-check
/**
 * satin-form.spec.js — the design guide's own sample form, run as it is printed (SATIN_DESIGN_LANGUAGE.md §0.3 A).
 *
 * A form of several fields is copied from the guide, so a fault in the sample is a fault in every form made from it, and no
 * page of the app would show it. A helper who copied it faithfully in December 2026 got a dropdown with no arrow, a date
 * button with no frame, fields 28px apart and a missed field that did not turn red. The markup and the script below are read
 * out of the guide; the script is served to the page as a module, because the CSP refuses an inline one.
 */
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedCalendarMember, seedMemberSession } from './helpers.js';

const GUIDE = readFileSync(new URL('../design/satin/SATIN_DESIGN_LANGUAGE.md', import.meta.url), 'utf8');
const sample = (/** @type {string} */ lang) => {
    const found = [...GUIDE.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)\\n```', 'g'))].map(m => m[1]).filter(s => s.includes('exampleOverlay'));
    if (found.length !== 1) throw new Error(`the guide has ${found.length} ${lang} samples of the example form, not one`);
    return found[0];
};
const HTML = sample('html'), JS = sample('js');

for (const [where, url] of [['the Calendar', '/'], ['Admin', '/admin.html'], ['Settings', '/settings.html']]) {
    test(`the guide's sample form works as printed on ${where}`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.route('**/example-form.js', r => r.fulfill({ contentType: 'text/javascript', body: JS }));
        await (url === '/' ? seedCalendarMember(page) : seedMemberSession(page));
        await page.goto(url);
        await expect(page.locator(url === '/' ? '.day-cell, .calendar-day' : '.card').first()).toBeVisible();
        await page.evaluate(async html => {
            document.body.insertAdjacentHTML('beforeend', `${html}<button type="button" id="exampleOpenBtn">Open the example</button>`);
            const w = /** @type {any} */ (window);
            w.saves = [];
            w.saveExample = (/** @type {any} */ o) => { w.saves.push(o); return w.saves.length === 1 ? Promise.reject(new Error('offline')) : Promise.resolve(); };
            const from = '/example-form.js'; await import(from);
        }, HTML);
        await page.locator('#exampleOpenBtn').evaluate(b => { b.focus(); b.click(); });
        const panel = page.locator('#exampleContent'), days = panel.locator('.fieldpick'), from = panel.locator('.date-trigger');
        await expect(days, 'focus opens on the first field').toBeFocused();
        await expect(from, 'the date is called by its own label').toHaveAccessibleName(/^From: no date chosen/);

        // The three fields are one kind of box, evenly apart, each 4px under its name (read with the focus, and its ring, off them).
        await panel.locator('#exampleCancel').focus();
        await panel.evaluate(p => Promise.all(p.getAnimations({ subtree: true }).map(x => x.finished.catch(() => {}))));   // a panel still growing measures small
        const look = await panel.evaluate(p => {
            const boxes = [p.querySelector('.fieldpick'), p.querySelector('.date-trigger'), p.querySelector('#exampleNote')].map(e => /** @type {Element} */ (e));
            const box = (/** @type {Element} */ e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.boxShadow, s.borderTopWidth, s.borderRadius, s.fontSize].join(' | '); };
            const rect = (/** @type {Element|null|undefined} */ e) => /** @type {Element} */ (e).getBoundingClientRect();
            const fields = boxes.map(b => /** @type {HTMLElement} */ (b.parentElement));
            return {
                looks: boxes.map(box), arrow: getComputedStyle(boxes[0]).backgroundImage, widths: boxes.map(b => Math.round(rect(b).width)),
                label: fields.map((f, i) => Math.round(rect(boxes[i]).top - rect(f.querySelector('label')).bottom)),
                apart: fields.slice(1).map((f, i) => Math.round(rect(f.querySelector('label')).top - rect(fields[i]).bottom)),   // to the NAME: a page's own margin over it is inside the wrapper
                acts: [...p.querySelectorAll('.dialog-btn')].map(b => Math.round(rect(b).height)),
                title: (s => `${s.fontSize} ${s.fontWeight}`)(getComputedStyle(/** @type {Element} */ (p.querySelector('.dialog-title')))),
            };
        });
        const wide = page.viewportSize()?.width ?? 0;
        const { width } = /** @type {{ width: number }} */ (await panel.boundingBox());
        expect(width, 'a set width: 380, 460 beside the rail, 90% of a phone').toBeCloseTo(Math.min(wide >= 1200 ? 460 : 380, wide * 0.9), 0);
        expect(new Set(look.looks).size, look.looks.join('\n')).toBe(1);
        expect(new Set(look.widths).size).toBe(1);
        expect(look.arrow, 'the dropdown has its arrow').toContain('url(');
        expect(look.label).toEqual([4, 4, 4]);
        expect(look.apart).toEqual([12, 12]);
        expect(look.acts).toEqual([44, 44]);
        expect(look.title).toBe('18px 700');

        // Save with nothing chosen: both boxes at fault are red, each says why, and the first takes the focus.
        await panel.locator('#exampleSave').click();
        await expect(days).toBeFocused();
        for (const [box, words] of /** @type {const} */ ([[days, 'Choose the days.'], [from, 'Choose a date.']])) {
            await expect(box).toHaveAttribute('aria-invalid', 'true');
            await expect(box).toHaveAccessibleDescription(new RegExp(words));
            await expect.poll(() => box.evaluate(e => getComputedStyle(e).backgroundColor)).toBe(await page.evaluate(() => {
                const p = document.createElement('i'); p.style.background = 'var(--error-bg)'; document.body.append(p);
                const c = getComputedStyle(p).backgroundColor; p.remove(); return c;
            }));
        }
        await expect(panel.locator('#exampleDaysError')).toHaveCSS('color', await page.evaluate(() => {
            const p = document.createElement('i'); p.style.color = 'var(--error-text)'; document.body.append(p);
            const c = getComputedStyle(p).color; p.remove(); return c;
        }));
        expect(await page.evaluate(() => /** @type {any} */ (window).saves.length)).toBe(0);

        // Each picker opens OVER the form and hands the focus back; an answer takes the mark off.
        await days.click();
        await expect(page.locator('.picker-sheet .picker-opt')).toHaveText(['Weekdays', 'Weekends', 'Any day']);
        await page.locator('.picker-sheet .picker-opt').nth(1).click();
        await expect(days).toHaveAccessibleName('Days. Weekends');
        await expect(days).toBeFocused();
        await expect(days).not.toHaveAttribute('aria-invalid', 'true');
        await from.click();
        await expect(page.locator('.dp-title')).toHaveText('From');
        await page.locator('.dp-grid .dp-day:not([disabled]):not([aria-disabled="true"])').nth(9).click();
        await expect(from).not.toHaveAttribute('aria-invalid', 'true');
        await expect(panel.locator('#exampleFromError')).toBeEmpty();

        // A save that fails keeps the form and what was typed; the next one closes it, and the focus goes back to its opener.
        await panel.locator('#exampleNote').fill('Two of us');
        await panel.locator('#exampleSave').click();
        await expect(panel.locator('#exampleFailed')).toContainText('Couldn’t save');
        await expect(panel.locator('#exampleSave')).toBeFocused();
        await expect(panel.locator('#exampleNote')).toHaveValue('Two of us');
        await panel.locator('#exampleSave').click();
        await expect(page.locator('#exampleOverlay')).not.toHaveClass(/visible/);
        await expect(page.locator('#exampleOpenBtn')).toBeFocused();
        expect(errors, errors.join(', ')).toHaveLength(0);
    });
}
