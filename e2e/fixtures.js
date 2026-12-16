// @ts-check
/**
 * Playwright fixtures — hermetic Firebase for the smoke suite.
 *
 * WHY THIS EXISTS (the root cause of the "takes ages then all fails" CI flake):
 * Every app page statically imports `./firebase-client.js`, which in turn
 * statically imports the Firebase SDK from `https://www.gstatic.com/firebasejs/...`.
 * In ES modules a static import that fails to resolve aborts the WHOLE module
 * graph — so if that CDN is slow, throttled, or blocked on the CI runner, none
 * of the app's JavaScript ever runs. The calendar never renders, dropdowns stay
 * empty, the operations/links redirects never fire, and every assertion times
 * out. No timeout increase or retry count can fix a hard dependency failure —
 * which is why the earlier timeout/retry/reporter tweaks never stuck.
 *
 * The smoke suite explicitly does NOT test Firestore (see smoke.spec.js header).
 * So we intercept the gstatic Firebase modules and serve tiny local stubs that
 * export every symbol `firebase-client.js` imports. firebase-client.js then
 * loads instantly with no network, the real app JS runs, and the tests verify
 * what they are meant to: that our own code renders and behaves correctly.
 *
 * Production is unchanged — this stubbing lives only in the test fixture, so the
 * CDN-only architecture (no bundler) is preserved.
 */

import { readFileSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';
// The key the app keeps the latest Newsletter's date under — the app's own constant, so there is one spelling.
import { NEWSLETTER_LATEST_KEY } from '../newsletter-recency.js';
import { APP_PAGES, GUIDE_PAGES } from '../scripts/app-pages.mjs';

// The Firebase SDK stub — every gstatic entrypoint is served this one module. It is a real file
// (test-fixtures/e2e-firebase-stub.js, whose header says what it answers) so ESLint and the type-checker
// read it; read once, when the fixtures load.
const FIREBASE_STUB = readFileSync(new URL('../test-fixtures/e2e-firebase-stub.js', import.meta.url), 'utf8');

/**
 * Per-page CONFIG overrides applied to roster-data.js as it is served.
 *
 * ONE route handler applies ALL of them (registered in the `page` fixture below), because Playwright
 * runs only the most-recently-registered matching handler and `route.fetch()` inside it bypasses the
 * rest — so the previous shape (a `page.route('**\/roster-data.js')` per helper) meant a test calling
 * two flag helpers silently got only one of them. Nothing did yet, but adding a third flag made that
 * a matter of when. Helpers now just RECORD an override.
 *
 * @type {WeakMap<import('@playwright/test').Page, Record<string, [RegExp, string]>>}
 */
const _configOverrides = new WeakMap();

/**
 * Record a CONFIG rewrite for this page. `key` de-duplicates (a helper called twice wins once).
 * @param {import('@playwright/test').Page} page
 * @param {string} key
 * @param {RegExp} pattern   what to find in the served roster-data.js
 * @param {string} value     what to replace it with
 */
function _setConfigOverride(page, key, pattern, value) {
    // "Call BEFORE page.goto()" was a contract a test could break SILENTLY, and on WebKit only: WebKit
    // reuses the roster-data.js it already holds, so the route below never sees the next load and the
    // setting stays as it was (integration-e2e, 10 Nov 2026 — two tests read a false setting for a true
    // one). Refused here, so a late call fails at the call rather than as a missing overlay later on.
    if (page.url() !== 'about:blank') {
        throw new Error(`${key}: set after the page loaded ${page.url()}. Call it BEFORE page.goto() — `
            + 'WebKit keeps the roster-data.js it already holds, so a later load would not see it.');
    }
    const current = _configOverrides.get(page) || {};
    current[key] = [pattern, value];
    _configOverrides.set(page, current);
}

/**
 * A SECOND TAB of the app in this test's browser — same storage, so a member signed in on the first is
 * signed in here — under the suite's routes. Open every app tab through this, never a bare
 * `context.newPage()`: one without the routes loaded the real SDK, which needs the network, and drew
 * nothing (review of v27.14; runner-parity.test.mjs holds every spec to it).
 * @param {import('@playwright/test').BrowserContext} context
 */
export async function appTab(context) {
    const tab = await context.newPage();
    await routeAppPage(tab);
    return tab;
}

/**
 * A FRESH BROWSER — its own storage, nobody signed in — under the suite's routes, for a test that needs
 * a signed-out view beside a signed-in one. A second tab cannot be signed out by clearing one key: the
 * Firebase identity lives in IndexedDB, which the tabs share. Close it when done.
 * @param {import('@playwright/test').Browser} browser @param {import('@playwright/test').TestInfo} info
 */
export async function freshBrowser(browser, info) {
    const { baseURL, viewport, isMobile, hasTouch, deviceScaleFactor, userAgent } = info.project.use;
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, deviceScaleFactor, userAgent, serviceWorkers: 'block' });
    const page = await context.newPage();
    await routeAppPage(page);
    return { context, page };
}

/**
 * Every route the suite's pages run under: the Firebase SDK stub, the hermetic network defaults and
 * the roster-data overrides. The `page` fixture applies it; a test that opens a SECOND tab
 * (`context.newPage()`) applies it to that page too, or the tab loads the real SDK and draws nothing.
 * @param {import('@playwright/test').Page} page
 */
export async function routeAppPage(page) {
    await page.route('https://www.gstatic.com/firebasejs/**', route =>
        route.fulfill({ contentType: 'text/javascript', body: FIREBASE_STUB }));

    // The silent re-sign-in asks about the last admin reset BEFORE it signs in, over the two REST
    // APIs (Oct 2026 — `probeResetAtMs` in firebase-client.js). Hermetic default: the sign-in is
    // accepted and the account has never been reset, which is what every spec before this assumed.
    // A spec that needs a reset routes `**/documents/passwordStatus/**` itself (newest route wins).
    await page.route('https://identitytoolkit.googleapis.com/**', route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ idToken: 'e2e-probe' }) }));
    await page.route('https://firestore.googleapis.com/**/documents/passwordStatus/**', route =>
        route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));

    await page.route('**/roster-data.js', async route => {
        const res = await route.fetch();
        let body  = await res.text();
        // DEFAULT OFF for the whole suite: the forced set-password overlay (AUTH_AND_SESSIONS.md → "The forced password overlay")
        // fires after any confirmed sign-in for a member the stubbed Firestore reports as
        // un-migrated — which, since `getDoc` resolves `exists: () => false`, is EVERY member. It
        // would therefore cover the page in every test that signs in through the overlay and break
        // assertions that have nothing to do with passwords. Compel tests opt back in with
        // `forcePasswordSet(page)`.
        body = body.replace(/FORCE_PASSWORD_SET:\s*(?:true|false)/, 'FORCE_PASSWORD_SET: false');
        // DEFAULT ON for the whole suite: the Link Designer is PAUSED for staff (CONFIG.LINK_DESIGNER_ENABLED, owner,
        // 27 Nov 2026), and its tests go on driving the real page so it is ready to come back. The paused
        // page's own tests opt out with `pauseLinkDesigner(page)`.
        body = body.replace(/LINK_DESIGNER_ENABLED:\s*(?:true|false)/, 'LINK_DESIGNER_ENABLED: true');
        for (const [pattern, value] of Object.values(_configOverrides.get(page) || {})) {
            body = body.replace(pattern, value);
        }
        await route.fulfill({ response: res, body, contentType: 'text/javascript' });
    });

    // NOTHING CHOSEN for the whole suite: the New CEA Link page and the Links Selector each say one thing while the vote is
    // open and another once newlink-config.js names the chosen design (CHOSEN, owner, 6 Dec 2026), and the suite's tests of
    // the open page must keep passing on the commit that names it. A test of the chosen page opts in with
    // `chooseNewLink(page, name)`. Every value the line can hold is matched, so the default holds on either side of
    // the switch; a file that no longer declares the line fails here, rather than every test checking the wrong page.
    await page.route('**/newlink-config.js', async route => {
        const res = await route.fetch();
        const served = await res.text();
        if (!CHOSEN_LINE.test(served)) throw new Error('newlink-config.js no longer declares `export const CHOSEN = …;` — re-anchor the suite\'s default');
        const chosen = _chosenLinks.get(page) ?? null;
        const body = served.replace(CHOSEN_LINE, `export const CHOSEN = ${chosen === null ? 'null' : JSON.stringify(chosen)};`);
        await route.fulfill({ response: res, body, contentType: 'text/javascript' });
    });
}

/** The CHOSEN line of newlink-config.js, whatever it holds: null, or a name in quotes. */
const CHOSEN_LINE = /export const CHOSEN = (?:null|'[^'\n]*');/;

/** The design each page's newlink-config.js is served with, set by `chooseNewLink`; absent is nothing chosen. @type {WeakMap<import('@playwright/test').Page, string>} */
const _chosenLinks = new WeakMap();

/**
 * Serve this page newlink-config.js with `name` chosen ('Balanced V6', 'Level Crossing' or 'Middle Ground'), so the
 * New CEA Link page and the Links Selector are driven through their real coordinators as they are once the vote is
 * decided. The suite's default is nothing chosen (the route above). Call BEFORE page.goto(), for the reason the CONFIG
 * overrides give.
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 */
export function chooseNewLink(page, name) {
    if (page.url() !== 'about:blank') throw new Error(`chooseNewLink: set after the page loaded ${page.url()} — call it BEFORE page.goto()`);
    _chosenLinks.set(page, name);
}

/**
 * Let this page see what staff see: Satin, whatever the old switch's key says. Since the Calendar's move to Satin only
 * (SATIN_ONLY_PLAN.md 2.11) every page already does, so no test needs it; it stays, with the seam, until Part 3.
 * Call it BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 */
export function asStaffSee(page) {
    return page.addInitScript(() => { Object.defineProperty(window, '__E2E_LEGACY_DESIGN', { configurable: true, value: false }); });
}

/** The pages that have moved to Satin only (SATIN_ONLY_PLAN.md Part 2), by file: a page joined in the commit that moved
 *  it. Every app page and guide since the Calendar's move (2.11), so the list is the whole family, read from the one list
 *  of pages, and the seam reaches no page: nothing draws the previous design. */
export const SATIN_ONLY_PAGES = Object.freeze([...APP_PAGES.map(p => p.file), ...GUIDE_PAGES.map(g => g.file)]);

export const test = base.extend({
    // THE SEAM TO THE PREVIOUS DESIGN, which no page answers any more. Staff get Satin on every device and cannot turn it
    // off (satin-flag.js, SATIN_ONLY_PLAN.md 2.0); while most of this suite was written for the previous design, the suite
    // alone could still ask for it, through `window.__E2E_LEGACY_DESIGN`, the only thing satin-flag.js and satin-early.js
    // let turn Satin off. Each page's move took its previous design out, the Calendar's last (2.11): every page is in
    // SATIN_ONLY_PAGES, so the getter below answers false everywhere. It goes in Part 3, with satin-flag.js.
    //
    // It is a GETTER over the old switch's key, read when a page asks, not set once: a test asks for Satin by writing
    // '1' (`switchOn`, or the key set itself) in an init script of its own, which runs AFTER this one, so a value fixed
    // here would ignore it. Anything but '1' is the previous design, and storage that throws is too. A global of its own,
    // not a field of `window.__E2E`, which 82 tests replace outright. A test that wants what a real device does — Satin,
    // whatever its key says — redefines it (`asStaffSee`). Set on the context, so a page a test opens itself gets it too.
    //
    // A PAGE THAT IS SATIN ONLY (SATIN_ONLY_PLAN.md Part 2) is never asked for the previous design: it has none, and the
    // seam would only switch off its early start (satin-early.js), so a test would see it load in an order no device
    // does — New CEA Link scrolled to a proposal's weeks and then grew Satin's rail beside them, out of view (2.3).
    context: async ({ context }, use) => {
        await context.addInitScript(({ key, satinOnly }) => {
            // The Calendar is served at its folder's own address too ('/', '/roster-app/').
            const moved = location.pathname.endsWith('/') || satinOnly.some(f => location.pathname.endsWith('/' + f));
            Object.defineProperty(window, '__E2E_LEGACY_DESIGN', { configurable: true, get() {
                if (moved) return false;
                try { return localStorage.getItem(key) !== '1'; } catch { return true; }
            } });
        }, { key: 'myb_satin_calendar', satinOnly: [...SATIN_ONLY_PAGES] });
        await use(context);
    },
    // Auto-apply the routes before any test navigates. Registering them inside the
    // `page` fixture guarantees they are in place before the first page.goto().
    page: async ({ page }, use) => {
        await routeAppPage(page);
        await use(page);
        // A test that ends mid-navigation leaves this route's `route.fetch()` in flight when the context
        // closes, and Playwright fails the TEST for it ("Target page, context or browser has been closed")
        // although every assertion passed — once in a full run (3 Nov 2026), on a spec whose last step was a
        // link to the Calendar. Dropping the routes first, ignoring what is still in flight, is the
        // remedy Playwright's own message names. It runs after the test body, so it hides nothing a test
        // could have asserted.
        await page.unrouteAll({ behavior: 'ignoreErrors' });
    },
});

/**
 * Turn the forced set-password overlay ON for one test (AUTH_AND_SESSIONS.md → "The forced password overlay"). The suite-wide
 * default is OFF — see the `page` fixture — because the stubbed Firestore reports every member as
 * un-migrated, so leaving it on would put the overlay over every sign-in test. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 */
export async function forcePasswordSet(page) {
    _setConfigOverride(page, 'FORCE_PASSWORD_SET',
        /FORCE_PASSWORD_SET:\s*(?:true|false)/, 'FORCE_PASSWORD_SET: true');
}

/**
 * Give one test its own link designers (CONFIG.LINKS_DESIGNERS). The real list has been the admin alone since 9 Nov
 * 2026 (owner: "hide the link designer page from everyone apart from me"), and the admin can overwrite anybody's work —
 * so the rules that bind an ORDINARY designer (whose saved set they may not overwrite, whose draft a second designer on
 * the same phone must never be offered) have no real seat to be tested from. Call BEFORE page.goto(). A pattern that
 * stops matching changes nothing, and the test then fails at the page's own door rather than passing quietly.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} names
 */
export async function withLinksDesigners(page, names) {
    _setConfigOverride(page, 'LINKS_DESIGNERS',
        /LINKS_DESIGNERS:\s*\[[^\]]*\]/, `LINKS_DESIGNERS: ${JSON.stringify(names)}`);
}

/**
 * Show one test the Link Designer as staff see it: PAUSED (CONFIG.LINK_DESIGNER_ENABLED, owner, 27 Nov 2026). The suite
 * switches it ON by default (the roster-data.js route, above), so the real page stays tested; this puts it back as it
 * ships. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 */
export async function pauseLinkDesigner(page) {
    _setConfigOverride(page, 'LINK_DESIGNER_ENABLED',
        /LINK_DESIGNER_ENABLED:\s*(?:true|false)/, 'LINK_DESIGNER_ENABLED: false');
}

/** The invented roster rows recorded for each page, served by ONE route (`withRosterRows`). @type {WeakMap<import('@playwright/test').Page, string[]>} */
const _extraRows = new WeakMap();

/**
 * Serve INVENTED members in the real roster module for this page — the one route for extra roster rows. Each row is
 * a plain object (written as JSON) or the JavaScript source of one, for a field JSON cannot carry
 * (`roleHistory: [{ role: 'CEA', until: new Date(2026, 9, 1) }]`). They go in at the end of `teamMembers`, so the
 * app reads them exactly as it would a real row. A test that names a member beside a record uses one of these, never
 * a colleague looked up from `teamMembers`: a failing assertion copies that line into the CI log.
 *
 * Calls ADD rows, and one route applies them all, as `_setConfigOverride` does for CONFIG: Playwright runs only the
 * newest matching route, so a second `page.route` for the file would silently drop the first one's rows. Call BEFORE
 * page.goto(), for the same reason as the CONFIG overrides above.
 * @param {import('@playwright/test').Page} page
 * @param {Array<Record<string, unknown> | string>} rows
 */
export async function withRosterRows(page, rows) {
    if (page.url() !== 'about:blank') throw new Error(`withRosterRows: set after the page loaded ${page.url()} — call it BEFORE page.goto()`);
    const first = !_extraRows.has(page);
    const recorded = _extraRows.get(page) || [];
    recorded.push(...rows.map(r => (typeof r === 'string' ? r : JSON.stringify(r))));
    _extraRows.set(page, recorded);
    if (!first) return;
    await page.route('**/roster-member-data.js', async route => {
        const res = await route.fetch();
        const body = await res.text();
        const end = /\n\];\s*$/;
        if (!end.test(body)) throw new Error('withRosterRows: roster-member-data.js no longer ends with the `];` of teamMembers — re-anchor it');
        const added = (_extraRows.get(page) || []).map(r => `    ${r},`).join('\n');
        await route.fulfill({ response: res, contentType: 'text/javascript', body: body.replace(end, `\n${added}\n];\n`) });
    });
}

/**
 * Add one INVENTED "Other Staff" login to the served roster for this page (owner, 23 Nov 2026), through
 * `withRosterRows`. Call BEFORE page.goto(). `fields` is JavaScript source for any further properties of the row —
 * `roleHistory: [...]` for a colleague moved to Other Staff from a priced grade.
 * @param {import('@playwright/test').Page} page
 * @param {string} name
 * @param {string} [fields]
 */
export async function withOtherStaff(page, name, fields = '') {
    await withRosterRows(page, [`{ name: ${JSON.stringify(name)}, currentWeek: 1, rosterType: 'main', role: 'Other Staff', `
        + `hidden: true, otherStaff: true${fields ? `, ${fields}` : ''} }`]);
}

/**
 * A date `days` before `from` (default today) as the app files an issue: 'YYYY-MM-DD', by the calendar.
 * @param {number} days
 * @param {Date} [from]
 */
export function isoDaysAgo(days, from = new Date()) {
    const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() - days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * This device already knows the latest Marylebone Newsletter: dated `isoDate`, or '' for none uploaded
 * (newsletter-recency.js — what the Calendar's check leaves behind). Every load of this page starts from
 * it, so use it on a page that does not ask; on the Calendar, `withServerNewsletter` is the answer it
 * gets. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 * @param {string} isoDate
 */
export async function withKnownNewsletter(page, isoDate) {
    await page.addInitScript(([key, value]) => { try { localStorage.setItem(key, value); } catch { /* none */ } },
        [NEWSLETTER_LATEST_KEY, isoDate]);
}

/**
 * The server's latest Marylebone Newsletter, for the Calendar's check and the drawer's open: dated
 * `isoDate`, or none at all for ''. Served only to a query of `newsletters` (the stub's docsByQuery).
 * Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 * @param {string} isoDate
 */
export async function withServerNewsletter(page, isoDate) {
    await page.addInitScript((d) => {
        const w = /** @type {any} */ (window);
        const issue = d ? [{ id: d, date: d, fileType: 'pdf',
            storageUrl: `https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/newsletters%2F${d}.pdf?alt=media&token=e2e` }] : [];
        w.__E2E = { ...(w.__E2E || {}), docsByQuery: { ...((w.__E2E || {}).docsByQuery || {}), newsletters: issue } };
    }, isoDate);
}

export { expect };
