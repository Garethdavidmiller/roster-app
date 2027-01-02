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
 * The smoke suite does NOT test Firestore (the rules lane, `npm run test:rules`, does).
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
import { keepToChangedPages } from './changed-pages.js';
import { oneFileHasTheRows } from './one-file-rule.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { CONFIG } from '../roster-data.js';
import { clockDelta, moveClock } from '../scripts/shift-clock.mjs';

// The Firebase SDK stub — every gstatic entrypoint is served this one module. It is a real file
// (test-fixtures/e2e-firebase-stub.js, whose header says what it answers) so ESLint and the type-checker
// read it; read once, when the fixtures load. Its two imports of the app's own modules are pointed at the page being
// tested, so it reads the roster that page was served, invented members and all.
const FIREBASE_STUB = readFileSync(new URL('../test-fixtures/e2e-firebase-stub.js', import.meta.url), 'utf8');

/**
 * CONFIG overrides applied to roster-data.js as it is served, for every tab of the test's browser: a second tab of the
 * app is served the same roster as the first.
 *
 * ONE route handler applies ALL of them (registered in the `page` fixture below), because Playwright
 * runs only the most-recently-registered matching handler and `route.fetch()` inside it bypasses the
 * rest — so the previous shape (a `page.route('**\/roster-data.js')` per helper) meant a test calling
 * two flag helpers silently got only one of them. Nothing did yet, but adding a third flag made that
 * a matter of when. Helpers now just RECORD an override.
 *
 * @type {WeakMap<import('@playwright/test').BrowserContext, Record<string, [RegExp, string]>>}
 */
const _configOverrides = new WeakMap();

/**
 * Record a CONFIG rewrite for this page's browser. `key` de-duplicates (a helper called twice wins once).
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
    const current = _configOverrides.get(page.context()) || {};
    current[key] = [pattern, value];
    _configOverrides.set(page.context(), current);
}

/**
 * A SECOND TAB of the app in this test's browser — same storage, so a member signed in on the first is signed in here
 * (the session, and the account the stub remembers in it), with the same invented rows and CONFIG switches — under the
 * suite's routes. Open every app tab through this, never a bare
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
    const { baseURL, viewport, isMobile, hasTouch, deviceScaleFactor, userAgent, timezoneId } = info.project.use;
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, deviceScaleFactor, userAgent, timezoneId, serviceWorkers: 'block' });
    const rowsKept = await oneFileHasTheRows(context), close = context.close.bind(context);
    context.close = async o => { try { await rowsKept(); } finally { await close(o); } };   // asked as the test closes it
    const page = await context.newPage();
    await routeAppPage(page);
    return { context, page };
}

/**
 * Every route the suite's pages run under: the Firebase SDK stub, the hermetic network defaults and
 * the roster-data overrides. The `page` fixture, `appTab` and `freshBrowser` apply it — a spec opens a
 * second tab through `appTab`, never by calling this itself.
 * @param {import('@playwright/test').Page} page
 */
async function routeAppPage(page) {
    // SEEDERS ADD THEIR KNOBS, WHATEVER THEY WRITE. Many a spec says `window.__E2E = { … }`, which threw away what a
    // seeder before it had set (who is signed in, which rows a collection holds), silently. Here an object assigned to
    // the seam TAKES OVER the knobs it does not name itself, so the later word still wins and nothing else is lost.
    // Registered first, so it stands before every other init script, on every load.
    await page.addInitScript(() => {
        /** @type {any} */ let knobs = {};
        Object.defineProperty(window, '__E2E', { configurable: true, get: () => knobs, set: next => {
            if (!next || next === knobs) return;
            for (const k of Object.keys(knobs)) if (!(k in next)) Object.defineProperty(next, k, /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(knobs, k)));
            knobs = next;
        } });
    });

    // A PHONE'S SCROLL BAR TAKES NO ROOM; this browser's takes 10px at every size, and the app keeps that room always
    // (`scrollbar-gutter`, shared-base.css). So at a phone's width none is kept here, as on the phone.
    await page.addInitScript(() => {
        const phone = new CSSStyleSheet();
        phone.replaceSync('@media (max-width: 720px) { html { scrollbar-gutter: auto !important; } }');
        document.adoptedStyleSheets = [phone];
    });

    await page.route('https://www.gstatic.com/firebasejs/**', route =>
        route.fulfill({ contentType: 'text/javascript', body: FIREBASE_STUB.replaceAll("from '../", `from '${new URL(route.request().frame().url()).origin}/`) }));

    // The silent re-sign-in asks about the last admin reset BEFORE it signs in, over the two REST
    // APIs (Oct 2026 — `probeResetAtMs` in firebase-client.js). Hermetic default: the sign-in is
    // accepted and the account has never been reset, which is what every spec before this assumed.
    // A spec that needs a reset routes `**/documents/passwordStatus/**` itself (newest route wins).
    await page.route('https://identitytoolkit.googleapis.com/**', route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ idToken: 'e2e-probe' }) }));
    await page.route('https://firestore.googleapis.com/**/documents/passwordStatus/**', route =>
        route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
    // NOR ARE THE DEPLOYED FUNCTIONS CALLED (27 Dec 2026): a card nobody had given an answer asked the live server on every run,
    // which turned it away, and where that cannot be reached Safari also calls the failure an uncaught error. A spec that
    // needs an answer routes it itself (newest route wins). A route answers a page that is OFFLINE too, so that is refused here
    // as the browser would refuse it.
    await page.route('https://europe-west2-myb-roster.cloudfunctions.net/**', async route => {
        if (!await page.evaluate(() => navigator.onLine).catch(() => true)) return route.abort('internetdisconnected');
        return route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' });
    });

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
        for (const [pattern, value] of Object.values(_configOverrides.get(page.context()) || {})) {
            // A pattern the served file no longer matches would change nothing, and the test would run against the
            // suite's default while believing it had set the switch: refused, as the newlink-config.js route does.
            if (!pattern.test(body)) throw new Error(`roster-data.js no longer matches ${pattern} — re-anchor the CONFIG override`);
            body = body.replace(pattern, value);
        }
        await route.fulfill({ response: res, body, contentType: 'text/javascript' });
    });
    await page.route('**/roster-member-data.js', async route => {
        const rows = _extraRows.get(page.context());
        if (!rows) return route.fallback();
        const res = await route.fetch();
        const body = await res.text();
        const end = /\n\];\s*$/;
        if (!end.test(body)) throw new Error('withRosterRows: roster-member-data.js no longer ends with the `];` of teamMembers — re-anchor it');
        await route.fulfill({ response: res, contentType: 'text/javascript', body: body.replace(end, `\n${rows.map(r => `    ${r},`).join('\n')}\n];\n`) });
    });
}

/**
 * NO TEST RUNS ACROSS MIDNIGHT. An open page reads its records again as the day turns (`onNewDay`, page-session.js), and the
 * stub keeps nothing a test saved: a week saved at 23:59:54 was redrawn empty under the next press (iPhone lane, 28 Dec 2026).
 * One that would is held until the new day. @param {import('@playwright/test').TestInfo} info
 */
async function clearOfMidnight(info) {
    const left = new Date().setHours(24, 0, 0, 0) - Date.now();   // London's, as the browser's (dev-server.mjs)
    if (left > 45_000) return;
    info.setTimeout(info.timeout + left + 1000);
    await new Promise(r => setTimeout(r, left + 1000));
}

export const test = base.extend({
    // Registered inside the `page` fixture, so the routes are in place before the first page.goto().
    page: async ({ page }, use, info) => {
        await clearOfMidnight(info);
        if (clockDelta) await page.context().addInitScript(moveClock, clockDelta);   // run as at a later date (TEST_NOW, date-ahead.yml)
        await routeAppPage(page);
        keepToChangedPages(page, info);
        const rowsKept = await oneFileHasTheRows(page.context());
        await use(page);
        // A test that ends mid-navigation leaves this route's `route.fetch()` in flight when the context
        // closes, and Playwright fails the TEST for it ("Target page, context or browser has been closed")
        // although every assertion passed — once in a full run (3 Nov 2026), on a spec whose last step was a
        // link to the Calendar. Dropping the routes first, ignoring what is still in flight, is the
        // remedy Playwright's own message names. It runs after the test body, so it hides nothing a test
        // could have asserted.
        await page.unrouteAll({ behavior: 'ignoreErrors' });
        await rowsKept();
    },
});

/**
 * Turn the forced set-password overlay ON for one test (AUTH_AND_SESSIONS.md → "The forced password overlay"). The suite-wide
 * default is OFF — the `page` fixture says why. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 */
export async function forcePasswordSet(page) {
    withConfigSwitch(page, 'FORCE_PASSWORD_SET', true);
}

/**
 * Give one test its own managers (CONFIG.MANAGER_NAMES), so a manager's view can be tested from an INVENTED member's
 * seat rather than a real manager's name. Call BEFORE page.goto(); a pattern that stops matching is refused by the route.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} names
 */
export async function withManagers(page, names) {
    _setConfigOverride(page, 'MANAGER_NAMES',
        /MANAGER_NAMES:\s*\[[^\]]*\]/, `MANAGER_NAMES: ${JSON.stringify(names)}`);
}

/**
 * Add an INVENTED admin beside the master admin (CONFIG.ADMIN_NAMES), and answer their name: whoever covers for the owner
 * today is a colleague, and the list may one day hold nobody else. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 * @returns {Promise<string>}
 */
export async function withSecondAdmin(page) {
    const name = await withInventedMember(page, { name: 'C. Exampleton' });
    _setConfigOverride(page, 'ADMIN_NAMES', /ADMIN_NAMES:\s*\[[^\]]*\]/, `ADMIN_NAMES: ${JSON.stringify([CONFIG.MASTER_ADMIN, name])}`);
    return name;
}

/**
 * Serve one boolean CONFIG switch (roster-data.js) to this page with `value`, whatever the suite's default for it. A
 * switch the served file no longer declares as `KEY: true|false` is refused by the route, rather than the page loading
 * with the suite's default and the test passing on the wrong page. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 * @param {string} key
 * @param {boolean} value
 */
export function withConfigSwitch(page, key, value) {
    if (!/^[A-Z_]+$/.test(key)) throw new Error(`withConfigSwitch: ${key} is not a CONFIG switch name`);
    _setConfigOverride(page, key, new RegExp(`${key}:\\s*(?:true|false)`), `${key}: ${value}`);
}

/** The invented roster rows recorded for each test's browser (`withRosterRows`), served by `routeAppPage`. @type {WeakMap<import('@playwright/test').BrowserContext, string[]>} */
const _extraRows = new WeakMap();

/**
 * Serve INVENTED members in the real roster module for this page and every other tab of its browser. Each row is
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
    _extraRows.set(page.context(), [...(_extraRows.get(page.context()) || []), ...rows.map(r => (typeof r === 'string' ? r : JSON.stringify(r)))]);
}

/**
 * Add one INVENTED colleague to the served roster for this page, through `withRosterRows`, and answer their name — for
 * a test that needs a signed-in member of some grade but not any real colleague's roster row, so that nobody's name is
 * printed by a test and no leaver breaks one. A main-line CEA unless `fields` says otherwise. Call BEFORE page.goto().
 * @param {import('@playwright/test').Page} page
 * @param {Record<string, unknown>} [fields] the row's other properties: `name`, `role`, `rosterType`, `currentWeek`…
 * @returns {Promise<string>}
 */
export async function withInventedMember(page, fields = {}) {
    const row = inventedRow(fields);
    // Written as source, so every date arrives as a Date, as the roster file declares one: a field's own (`startDate`)
    // and one inside a list (a `roleHistory` or `rosterChanges` entry), which JSON would turn into text.
    /** @type {(v: unknown) => string} */
    const source = (v) => {
        if (v instanceof Date) return `new Date(${v.getFullYear()}, ${v.getMonth()}, ${v.getDate()})`;
        if (Array.isArray(v)) return `[${v.map(source).join(', ')}]`;
        if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${source(x)}`).join(', ')} }`;
        return JSON.stringify(v);
    };
    await withRosterRows(page, [source(row)]);
    return /** @type {string} */ (row.name);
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
