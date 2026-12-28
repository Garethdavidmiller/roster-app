// @ts-check
/**
 * glossary.spec.js — "Glossary" (glossary.js): opened from the drawer's Reference zone, and from the foot of
 * a `?` panel that uses one of its words, in the page's own `?` panel (tips-lightbox.js).
 *
 * What only a browser can show: the drawer hands over to the panel without a stray history entry, so Back closes the
 * glossary and leaves the page where it was; the link appears on a panel that uses a word and on no other; and focus is
 * not lost when the link redraws the panel it sits in. The words are glossary.test.mjs's.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { openCardTips, collectFatalErrors, seedSession } from './helpers.js';
import { GLOSSARY, GLOSSARY_TITLE } from '../glossary.js';

test.describe('the glossary', () => {
    test.beforeEach(async ({ page }) => { await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z')); });

    test('the drawer opens it in the page\'s panel, every word on a line, and Back closes it on the same page', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');   // Admin: Satin only since 2.9, as every card page; on a computer its menu is the rail, always open.
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await page.locator('.nav-panel-link--glossary').click();
        const panel = page.locator('#tipsLightbox');
        await expect(panel).toHaveClass(/open/);
        await expect(page.locator('#tipsLbTitle')).toHaveText(GLOSSARY_TITLE);
        await expect(page.locator('#tipsLbBody .tips-lb-item')).toHaveCount(GLOSSARY.length);
        await expect(page.locator('#tipsLbBody')).toContainText(GLOSSARY[0].line);
        await expect(panel.getByRole('heading', { level: 2 }), 'headings, which a screen reader goes by').toHaveText(GLOSSARY_TITLE);
        await expect(panel.getByRole('heading', { level: 3 })).toHaveText([...new Set(GLOSSARY.map(g => g.group))]);
        await expect(page.locator('#tipsLbBody .tips-lb-glossary'), 'the glossary does not link to itself').toHaveCount(0);
        await expect(page.locator('.nav-panel.open, .nav-panel[aria-hidden="false"]'), 'the drawer has closed').toHaveCount(0);
        await page.goBack();
        await expect(panel).not.toHaveClass(/open/);
        expect(new URL(page.url()).pathname, 'one Back closed the panel and stayed on the page').toBe('/admin.html');
        expect(errors).toEqual([]);
    });

    // A page that refuses its reader never builds its own `?` panels, so the glossary builds the panel itself on the
    // first tap (tips-lightbox.js → openGlossary). Pay's refusal is the one such page a member reaches.
    for (const [label, who, url, ready] of /** @type {const} */ ([
        // An INVENTED Dispatcher: the refusal is the grade's, not any colleague's.
        ['the Pay Calculator, refusing a Dispatcher', { name: 'Q. Example', rosterType: 'dispatcher', role: 'Dispatcher' }, '/paycalc.html', '#unsupportedGradeBanner'],
    ])) {
        test(`it opens on ${label}`, async ({ page }) => {
            const errors = collectFatalErrors(page);
            await seedSession(page, await withInventedMember(page, who));
            await page.goto(url);
            await expect(page.locator(ready)).toBeVisible();
            // On a computer Pay's menu is Satin's rail, always open (Satin only since 2.8).
            if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
            await page.locator('.nav-panel-link--glossary').click();
            await expect(page.locator('#tipsLightbox')).toHaveClass(/open/);
            await expect(page.locator('#tipsLbTitle')).toHaveText(GLOSSARY_TITLE);
            await expect(page.locator('#tipsLbBody .tips-lb-item')).toHaveCount(GLOSSARY.length);
            await page.keyboard.press('Escape');
            await expect(page.locator('#tipsLightbox')).not.toHaveClass(/open/);
            expect(errors).toEqual([]);
        });
    }

    test('a ? panel that uses a roster word ends with the link; one that does not, without it', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await seedSession(page, 'G. Miller');
        // Settings' Password panel speaks of a surname default and a new password, and uses none of the glossary's words.
        // (New link's "What it means if you…" was this case until "cover week" and "today’s link" joined the glossary.)
        await page.goto('/settings.html');
        await openCardTips(page, 'password');
        await expect(page.locator('#tipsLbTitle')).toHaveText('Password');
        await expect(page.locator('#tipsLbBody .tips-lb-glossary')).toHaveCount(0);
        await page.locator('#tipsLightboxClose').click();
        await expect(page.locator('#tipsLightbox')).not.toHaveClass(/open/);

        await page.goto('/newlink.html');
        await expect(page.locator('#nlStatus .nl-counts')).toBeVisible();
        // "The weeks" says Spare and RDW.
        await page.locator('.btn-card-tips[data-card="weeks"]').click();
        const link = page.locator('#tipsLbBody .tips-lb-glossary');
        await expect(link).toHaveText(/What these words mean›$/);
        await link.click();
        await expect(page.locator('#tipsLbTitle')).toHaveText(GLOSSARY_TITLE);
        await expect(page.locator('#tipsLbBody .tips-lb-item')).toHaveCount(GLOSSARY.length);
        await expect(page.locator('#tipsLightboxClose'), 'focus went to the ✕, not lost with the redrawn link').toBeFocused();
        // "Back to …" puts the reader back at the card's own panel, at the button they pressed, and one Back still leaves it.
        await page.locator('.tips-lb-back').click();
        await expect(page.locator('#tipsLbTitle')).toHaveText('The weeks');
        await expect(link, 'focus is back on the button they pressed').toBeFocused();
        await expect(page.locator('.tips-lb-back'), 'a card\'s own panel has nowhere to go back to').toHaveCount(0);
        await page.goBack();
        await expect(page.locator('#tipsLightbox')).not.toHaveClass(/open/);
        expect(new URL(page.url()).pathname).toBe('/newlink.html');
        expect(errors).toEqual([]);
    });

    test('its search box finds a word, a word people say instead, and says so when it finds none', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
        await page.locator('.nav-panel-link--glossary').click();
        const box = page.getByRole('searchbox', { name: 'Search the glossary' }), words = page.locator('#tipsLbBody .tips-lb-item'), said = page.locator('#tipsLightbox [role="status"]');
        await expect(words).toHaveCount(GLOSSARY.length);
        await expect(box, 'it never takes focus by itself (owner): a keyboard over the words').not.toBeFocused();
        await expect(page.locator('.tips-lb-back'), 'opened from the menu, there is no card to go back to').toHaveCount(0);
        await box.fill('rdw');
        await expect(words.first()).toContainText('RDW');
        await expect(said).toHaveText(/^\d+ words? found$/);
        await box.fill('sick');
        await expect(words.first(), 'the word a colleague types finds the word the app uses').toContainText('Absent');
        await box.fill('zebra');
        await expect(words).toHaveCount(0);
        await expect(said).toBeVisible();
        await expect(said).toHaveText('No match for “zebra”. Try another word.');
        await page.keyboard.press('Escape');
        await expect(box, 'the first Escape empties the box').toHaveValue('');
        await expect(words).toHaveCount(GLOSSARY.length);
        await page.keyboard.press('Escape');
        await expect(page.locator('#tipsLightbox'), 'the second closes the panel').not.toHaveClass(/open/);
        // Closed with a word still in the box, it opens empty and whole the next time.
        const open = async () => { if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click(); await page.locator('.nav-panel-link--glossary').click(); };
        await open();
        await box.fill('rdw');
        await page.locator('#tipsLightboxClose').click();
        await expect(page.locator('#tipsLightbox')).toBeHidden();
        await open();
        await expect(box).toHaveValue('');
        await expect(words).toHaveCount(GLOSSARY.length);
    });
});
