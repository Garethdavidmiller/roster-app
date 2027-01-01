// @ts-check
/**
 * harness.spec.js — THE BROWSER SUITE'S OWN TOOLS SEE WHAT THEY ARE THERE TO SEE (25 Dec 2026).
 *
 * Every spec rests on e2e/fixtures.js, e2e/helpers.js and the Firebase stand-in, and a tool that looks away fails nothing:
 * `collectFatalErrors` let a lazy import that could not load through 279 tests, and a second tab of the app drew a roster
 * without the invented colleague the first was signed in as. What the stand-in ANSWERS is test/e2e-firebase-stub.test.mjs's,
 * which needs no browser; this holds what only a page can show.
 */
import { test, expect, appTab, withInventedMember, withManagers } from './fixtures.js';
import { collectFatalErrors, seedMemberSession, seedSession } from './helpers.js';

/** Who the stand-in says is signed in, and what their token carries. @param {import('@playwright/test').Page} page */
const account = (page) => page.evaluate(async () => {
    // @ts-expect-error -- the module as the page serves it; the checker cannot resolve a served address
    const { auth } = await import('/firebase-client.js');
    return auth.currentUser && { email: auth.currentUser.email, claims: (await auth.currentUser.getIdTokenResult()).claims };
});

test('collectFatalErrors reports a failed lazy import, a fetch nobody caught and an SDK refusal, and only browser noise is left out', async ({ page, browserName }) => {
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.goto('/settings.html');
    await page.evaluate(() => {
        for (const start of [() => import('/no-such-module.js'), () => fetch('https://example.invalid/'),
            () => Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { name: 'FirebaseError', code: 'permission-denied' })),
            () => Promise.reject(new Error('Transition was aborted because of invalid state'))]) setTimeout(() => void start());
    });
    // Safari's engine says nothing at all of an import() nobody caught: no event, no error (25 Dec 2026).
    await expect.poll(() => errors.length).toBe(browserName === 'webkit' ? 2 : 3);
    expect([errors.filter(e => e.includes('insufficient permissions')).length, errors.filter(e => e.includes('Transition')).length]).toEqual([1, 0]);
});

test('a knob one seeder sets survives the next one\'s `window.__E2E = {…}`, and the later word wins', async ({ page }) => {
    await seedMemberSession(page);
    await page.addInitScript(() => { window.__E2E = { docsByQuery: { huddles: [] }, docsDelayMs: 5 }; });
    await page.addInitScript(() => { /** @type {any} */ const own = window.__E2E = { docsDelayMs: 0 }; own.docsFromCache = false; });
    await page.goto('/settings.html');
    expect(await page.evaluate(() => { const { authUser, docsByQuery, docsDelayMs, docsFromCache } = /** @type {any} */ (window).__E2E; return { authUser, docsByQuery, docsDelayMs, docsFromCache }; }))
        .toEqual({ authUser: true, docsByQuery: { huddles: [] }, docsDelayMs: 0, docsFromCache: false });
});

test('a second tab is the same browser: the same account, the same invented colleague and the same CONFIG', async ({ page }) => {
    const manager = await withInventedMember(page, { name: 'D. Waexample' });
    await withManagers(page, [manager]);
    await seedMemberSession(page, manager);
    await page.goto('/settings.html');
    const signedIn = { email: 'd.waexample@myb-roster.local', claims: { name: manager, member: manager, manager: true } };
    await expect.poll(() => account(page), 'the account is the seeded session\'s, and its claims are its tier\'s').toEqual(signedIn);
    const tab = await appTab(page.context());
    await tab.goto('/settings.html');
    await expect.poll(() => account(tab)).toEqual(signedIn);
    // @ts-expect-error -- the module as the page serves it
    expect(await tab.evaluate(async n => (await import('/roster-data.js')).teamMembers.some((/** @type {any} */ m) => m.name === n), manager), 'and their row is on its roster').toBe(true);
    expect(await tab.evaluate(() => /** @type {any} */ (window).__E2E.signIns), 'the account was already here: nobody signed in again').toBeUndefined();
});

test('the page and the test process are both on London time', async ({ page }) => {
    await page.goto('/staff-guide.html');   // a page that stays: WebKit was once asked as one that sends its visitor on was leaving
    expect([await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), new Date(2026, 6, 1).getTimezoneOffset()]).toEqual(['Europe/London', -60]);
});
