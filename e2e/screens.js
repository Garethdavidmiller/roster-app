// @ts-check
/**
 * screens.js — EVERY SCREEN A COLLEAGUE CAN REACH, for the browser tests that read all of them (test work, 25 Dec 2026).
 *
 * One entry per app page, from the one list of pages (scripts/app-pages.mjs); Team Week View, which is a view of the
 * Calendar and not a page; and each guide. It adds the two things a sweep needs and the page list does not hold: WHO the
 * page is read as (a member, or the admin), and WHAT ON IT SAYS IT HAS DRAWN. A sweep that reads a page before it has drawn
 * passes on an empty one, so "drawn" is said once, here.
 *
 * Until this file each sweep kept a list of its own. The iPhone audit's was written out by hand, so a page added to the
 * app was audited only if somebody remembered it. A page on the list with nothing below stops every suite that loads this
 * file, which is how a new page joins the sweeps: by failing until it says what it draws.
 *
 * NOT here: how a suite signs in (each seeds its own person and state), and the suites that open a page in a state of
 * their own — the accessibility gate's scans (axe.spec.js) and the reference pictures (visual.spec.js).
 */
import { expect } from './fixtures.js';
import { APP_PAGES, GUIDE_PAGES } from '../scripts/app-pages.mjs';
import { NAV_GUIDES } from '../nav-destinations.js';

/** @typedef {{ id: string, kind: 'page'|'view'|'guide', file: string, label: string, url: string, drawn: string, admin: boolean }} Screen
 *  `id`: the page's id, `team` for Team Week View, a guide's file without `.html`. `label`: its name in a test's title;
 *  a guide's is its name in the drawer, which is also its <h1>. `drawn`: shown once the page has drawn, whoever reads
 *  it. `admin`: read as the admin. */

/** Each app page: its name in a test's title, what it shows once drawn, and whether it is read as the admin — Admin
 *  shows an admin every colleague's week, and Operations opens to nobody else.
 *  @type {Record<string, { label: string, drawn: string, admin?: boolean }>} */
const PAGES = {
    calendar:   { label: 'Calendar', drawn: '.calendar-day[data-detail-shift-value]' },
    admin:      { label: 'Admin', drawn: '.day-row', admin: true },
    paycalc:    { label: 'Pay', drawn: '#netDisplay' },
    operations: { label: 'Operations', drawn: '#huddleUploadCard', admin: true },
    settings:   { label: 'Settings', drawn: '#contactCard' },
    newlink:    { label: 'New CEA Link', drawn: '#nlStatus .nl-counts' },
    selector:   { label: 'Links Selector', drawn: '.month-year' },
};
for (const id of Object.keys(PAGES)) {
    if (!APP_PAGES.some(p => p.id === id)) throw new Error(`e2e/screens.js: "${id}" is no page on the list of pages (scripts/app-pages.mjs)`);
}

/** Every screen, in the drawer's order: the pages, Team Week View after the Calendar it is a view of, then the guides.
 *  @type {ReadonlyArray<Screen>} */
export const SCREENS = Object.freeze([
    ...APP_PAGES.flatMap(p => {
        const said = PAGES[p.id];
        if (!said) throw new Error(`e2e/screens.js: ${p.file} is on the list of pages and says nothing here of what it draws`);
        const page = /** @type {Screen} */ ({ id: p.id, kind: 'page', file: p.file, label: said.label, url: p.url, drawn: said.drawn, admin: !!said.admin });
        if (p.id !== 'calendar') return [page];
        return [page, /** @type {Screen} */ ({ id: 'team', kind: 'view', file: p.file, label: 'Team View', url: p.url, drawn: 'tr.tv-my-row', admin: false })];
    }),
    ...GUIDE_PAGES.map(g => /** @type {Screen} */ ({ id: g.file.replace(/\.html$/, ''), kind: 'guide', file: g.file,
        label: /** @type {{ label: string }} */ (NAV_GUIDES.find(n => n.url === `./${g.file}`)).label, url: g.url, drawn: 'main', admin: false })),
]);

/**
 * Go to a screen and wait until it has drawn. The caller has already signed in whoever reads it.
 * @param {import('@playwright/test').Page} page
 * @param {Screen} screen
 * @param {string} [at] another address for it: a page read at a query of its own
 */
export async function showScreen(page, screen, at = screen.url) {
    await page.goto(at);
    if (screen.id === 'team') {   // the Calendar remembers Team View, so only a first visit has to open it
        await page.locator('.calendar-day[data-detail-shift-value], tr.tv-my-row').first().waitFor({ state: 'attached' });
        if (!(await page.locator('tr.tv-my-row').count())) await page.locator('#teamViewBtn').click();
    }
    await expect(page.locator(screen.drawn).first(), `${screen.label} has drawn`).toBeVisible({ timeout: 20_000 });
}
