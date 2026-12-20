// @ts-check
/**
 * paused-link-designer.spec.js — link-designer.html as staff reach it today: the PAUSED card
 * (`CONFIG.LINK_DESIGNER_ENABLED` false, owner, 27 Nov 2026; link-designer-paused.js), and the old links.html address.
 *
 * WHY A FILE OF ITS OWN, AND WHY ITS NAME DOES NOT START "link-designer": playwright.config.mjs runs every
 * `link-designer*.spec.js` only at night (the `-paused` projects, paused-nightly.yml), because the workspace those specs
 * drive is switched off. The paused card is the opposite case — the one Link Designer surface anybody can open — so it
 * belongs in the lanes every pull request and every Hosting deploy runs, and this name keeps it there. A paused card that
 * broke would otherwise ship and be seen only the next morning. The unit half, the start-up's wiring, is
 * test/link-designer-paused.test.mjs.
 *
 * The rest of the suite drives the Link Designer switched ON (fixtures.js), so the real workspace stays tested; these
 * tests switch it back off with `pauseLinkDesigner(page)` and see it as staff do. The pause gives the same answer for
 * everyone, the admin included, signed in or not, and nothing is read.
 */
import { test, expect, pauseLinkDesigner } from './fixtures.js';
import { collectFatalErrors, seedSession } from './helpers.js';

test('paused: a designer arriving at the Link Designer is told it is paused, and nothing of the workspace is drawn', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await pauseLinkDesigner(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/link-designer.html');
    const card = page.locator('#linksPausedCard');
    await expect(card).toBeVisible();
    await expect(card).toContainText('The Link Designer is paused');
    await expect(card).toContainText('nothing has been deleted');
    await expect(page.locator('#linksGridCard'), 'the workspace is replaced, not drawn beneath the note').toHaveCount(0);
    await expect(page.locator('#loginOverlay')).toBeHidden();
    // The drawer stays, so a visitor can leave: behind ☰ below 1200px; from 1200px Satin's rail IS the drawer, standing
    // beside the page with no ☰ to press (shared-cards.css, Satin's block; was design/satin/shared/desk.css → THE RAIL). Each project walks one of the two.
    if (await page.locator('body.sp-rail').count()) {
        await expect(page.locator('#navPanel'), 'the rail stands, so a visitor can leave').toBeVisible();
        await expect(page.locator('#navMenuBtn'), 'with no ☰ to press beside it').toBeHidden();
    } else {
        await expect(page.locator('#navMenuBtn'), 'the drawer stays, so a visitor can leave').toBeVisible();
        await page.locator('#navMenuBtn').click();
    }
    await expect(page.locator('#navPanel .nav-panel-pill--calendar'), 'its way back to the Calendar').toBeVisible();
    await expect(card.locator('a[href="./"]')).toBeVisible();
    // The drawer's logo opens About, as on every page (it did nothing here).
    await page.locator('#navPanelBrand').click();
    await expect(page.locator('#iconLightbox.open')).toBeVisible();
    // …without "How the Link Designer works": it explains a workspace nobody can use, and pressed, it did nothing.
    await expect(page.locator('#iconLightbox #linksHowBtn'), 'not offered while paused').toBeHidden();
    await expect(page.locator('#iconLightbox #bugReportLink'), 'About\'s other rows stay').toBeVisible();
    expect(errors).toEqual([]);
});

// The old address is a stub (REDIRECT_PAGES): Firebase's 301 keeps a bookmark's ?query and #fragment, and on a host that
// serves no redirects — the dev server, as the Pages mirror was — legacy-redirect.js carries them, replacing the stub's
// history entry so Back does not land on it and send the reader forward again. (guide.html and fip.html proved this
// until their stubs went, 18 Dec 2026; this is the one that still has a stub.)
test('paused: signed out, the page says so and asks nobody to sign in, and the old address lands there too', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await pauseLinkDesigner(page);
    const script = page.waitForResponse(r => r.url().endsWith('/legacy-redirect.js'));
    await page.goto('/links.html?from=settings.html#plan');
    expect((await script).status(), 'the stub fetched its script').toBe(200);
    await expect(page).toHaveURL(/\/link-designer\.html\?from=settings\.html#plan$/);
    expect(await page.evaluate(() => history.length), 'the stub left an entry of its own in the history').toBe(2);
    await expect(page.locator('#linksPausedCard')).toBeVisible();
    await expect(page.locator('#loginOverlay')).toBeHidden();
    expect(errors).toEqual([]);
});

// The paused card's way out shares its words' left edge (29 Nov 2026 polish): the refusal cards' padded link stood 8px in.
test('paused: the card\'s Back to calendar lines up with the words above it', async ({ page }) => {
    await pauseLinkDesigner(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/link-designer.html');
    const card = page.locator('#linksPausedCard');
    await expect(card).toBeVisible();
    const edges = await card.evaluate((c) => {
        const p = /** @type {HTMLElement} */ (c.querySelector('.card-body p'));
        const a = /** @type {HTMLElement} */ (c.querySelector('.role-card-back'));
        const range = document.createRange(); range.selectNodeContents(a);
        return { words: p.getBoundingClientRect().left, link: range.getBoundingClientRect().left };
    });
    expect(Math.abs(edges.link - edges.words), 'the link\'s words start where the paragraph does').toBeLessThanOrEqual(1);
});
