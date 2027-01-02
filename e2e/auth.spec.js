import { test, expect, forcePasswordSet, withOtherStaff, withInventedMember, withManagers } from './fixtures.js';
import { APP_PAGES } from '../scripts/app-pages.mjs';
import { openMenu } from './admin-helpers.js';
import { collectFatalErrors, seedSession, seedMember, seedMemberSession, armEnforcementWithFailingSignIn, signInThroughOverlay, pageTimePasses, perfKeys } from './helpers.js';
import { nameToEmail } from '../auth-identity.js';

// (Each page's signed-out card being built at all — its grade list, nothing thrown — is held for every page at once,
// below: "every page's sign-in card says what the page is".)

// LOGIN OVERLAY — the actual sign-in click flow (DOM-level, v14.79)
// The unit suite (login-overlay.test.mjs) tests the DOM-free core (runNamedSignIn); these drive
// the REAL overlay markup + wiring in a browser — selecting grade/name, typing the surname
// password, clicking Sign in — which is where the v14.72–75 freeze regressions actually lived.


test('login overlay: while auth is in flight, button shows "Signing in…", no session is saved, and Back is inert', async ({ page }) => {
    // Make Firebase sign-in hang forever so we can observe the in-flight UI deterministically.
    await page.addInitScript(() => { window.__E2E = { hangSignIn: true }; });
    await page.goto('/admin.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();

    await signInThroughOverlay(page, 'G. Miller');

    // In-flight: the button is disabled with the progress label, and NO local session exists yet —
    // the whole point of the v14.75 fix is that saveSession runs only AFTER auth resolves.
    await expect(page.locator('#loginSubmit')).toHaveText('Signing in…');
    await expect(page.locator('#loginSubmit')).toBeDisabled();
    // The staged status line gives "still working" reassurance during the wait (v14.80).
    await expect(page.locator('#loginStatus')).toHaveText('Checking your sign-in…');
    const session = await page.evaluate(() => localStorage.getItem('myb_admin_session'));
    expect(session, 'no local session may be written while auth is pending').toBeNull();
    // The login-to-usable timer (markLoginStart) is set when the sign-in begins (v14.92).
    const t0 = await page.evaluate(() => sessionStorage.getItem('myb_perf_login_t0'));
    expect(Number(t0), 'login timer marker is set at sign-in start').toBeGreaterThan(0);

    // The Back link is marked inert (v14.79). Dispatching a click (bypassing the CSS pointer-events
    // guard) must hit the JS preventDefault guard, so the page does NOT navigate away mid sign-in.
    await expect(page.locator('.login-back')).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.login-back')).toHaveClass(/login-back--busy/);
    // THE GUARD'S OWN ANSWER, read when the click returns (test audit, 7 Nov 2026). This dispatched
    // the click and then slept 150ms before checking the URL — but a navigation that had begun and
    // not yet committed still reads admin.html, so on a slow runner the check passed with the guard
    // gone. A link's click navigates unless a listener cancels it, and `dispatchEvent` returns only
    // after every listener has run, so `defaultPrevented` is the decision itself, already made.
    const cancelled = await page.locator('.login-back').evaluate(el =>
        !el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true })));
    expect(cancelled, 'the Back link must cancel its own navigation during an in-flight sign-in').toBe(true);
    await expect(page, 'Back link must not navigate during an in-flight sign-in').toHaveURL(/admin\.html/);
    const stillNone = await page.evaluate(() => localStorage.getItem('myb_admin_session'));
    expect(stillNone, 'still no session after the (blocked) Back click').toBeNull();
});

test('login overlay: a failed named sign-in (B1) shows an error, restores the button, re-enables Back, writes no session', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });
    await page.goto('/admin.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();

    await signInThroughOverlay(page, 'G. Miller');

    await expect(page.locator('#loginError')).toBeVisible();
    await expect(page.locator('#loginSubmit')).toHaveText('Sign in →');
    await expect(page.locator('#loginSubmit')).toBeEnabled();
    const session = await page.evaluate(() => localStorage.getItem('myb_admin_session'));
    expect(session, 'a failed enforced sign-in must not write a local session').toBeNull();

    // Somebody else picked: the box is not called wrong for them, nor described by the last person's message.
    const box = page.locator('#loginPassword');
    await expect(box, 'premise: the refused box is marked').toHaveAttribute('aria-invalid', 'true');
    await page.locator('#loginName').evaluate(s => { const el = /** @type {HTMLSelectElement} */ (s); el.selectedIndex = el.options.length - 1; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await expect(page.locator('#loginError')).toBeHidden();
    await expect(box).not.toHaveAttribute('aria-invalid', 'true');
    await expect(box).not.toHaveAttribute('aria-describedby', /loginError/);

    await expect(page.locator('.login-back')).not.toHaveClass(/login-back--busy/);
    await expect(page.locator('.login-back')).not.toHaveAttribute('aria-disabled', 'true');
});

test('login overlay: Enter in the password field signs in through the form, which never navigates, and names the account', async ({ page }) => {
    // A real <form> with a username field exists for password managers (Oct 2026 review). Two things
    // it must not do: navigate (action="#" is for the manager, not the browser), and leave the
    // username empty, which is how a saved password ended up on nobody's name.
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });
    await page.goto('/admin.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();
    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    await page.locator('#loginPassword').press('Enter');
    await expect(page.locator('#loginError'), 'Enter reached the sign-in').toBeVisible();
    await expect(page).toHaveURL(/admin\.html$/);
    await expect(page.locator('#loginUsername')).toHaveValue('G. Miller');
    await expect(page.locator('#loginUsername')).toHaveAttribute('autocomplete', 'username');
});

// WHAT A SIGN-IN IS HANDED, AND WHAT A FAILED ONE LEAVES BEHIND (test audit, 7 Nov 2026)
// Three lines of the overlay could each be broken with every lane green. The typed password could
// stop reaching the sign-in: the unit test stubs the call, and this suite's Firebase stub resolved
// whatever it was given. A failed sign-in could keep ANOTHER member's stored session. And a
// connection failure could count towards the 30-second lockout. The stub now records what it was
// handed (e2e/fixtures.js), so each is checked here, the lockout from both sides.
test('login overlay: the password typed is the one signed in with', async ({ page }) => {
    await page.goto('/admin.html');
    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    // A password of the member's own: the surname default would also be what the app tries when it
    // has no typed password, so typing that could not tell the two apart.
    await page.locator('#loginPassword').fill('a-password-of-my-own-7');
    await page.locator('#loginSubmit').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E?.signIns?.length ?? 0)).toBeGreaterThan(0);
    const first = await page.evaluate(() => /** @type {any} */ (window).__E2E.signIns[0]);
    expect(first, 'the sign-in was not handed what the member typed').toEqual(
        { email: 'g.miller@myb-roster.local', password: 'a-password-of-my-own-7' });
});

// The one card that keeps a stored session behind it: the Calendar's come-back card, for a returning
// member whose Firebase identity has gone (v24.56). Admin and the other pages clear the session before
// their card appears, so there is nothing there for a failed attempt to keep or end.
/** Reach the come-back card for G. Miller's stored session, with every sign-in failing, and open the form. */
async function openComeBackSignIn(/** @type {import('@playwright/test').Page} */ page) {
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { failSignIn: true }); });
    await page.goto('/index.html');
    await expect(page.locator('#calLockSubmit')).toBeEnabled({ timeout: 20_000 });
    await page.locator('#calLockSubmit').click();
    await expect(page.locator('#loginOverlay')).toBeVisible();
}
const storedName = (/** @type {import('@playwright/test').Page} */ page) =>
    page.evaluate(() => JSON.parse(localStorage.getItem('myb_admin_session') || 'null')?.name ?? null);

test('login overlay: a failed sign-in as somebody ELSE ends the session already on this device', async ({ page }) => {
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    await openComeBackSignIn(page);
    expect(await storedName(page), 'premise: the returning member\'s session is stored under the card').toBe('G. Miller');
    await signInThroughOverlay(page, 'S. Siexample');            // a different member, on the same device
    await expect(page.locator('#loginError')).toBeVisible();
    expect(await storedName(page), 'a shared device kept the previous member signed in after a failed attempt by another')
        .toBeNull();
});

test('login overlay: CONTROL — a failed sign-in as the SAME member keeps their own session (v24.56)', async ({ page }) => {
    await openComeBackSignIn(page);
    await page.locator('#loginPassword').fill('miller');
    await page.locator('#loginSubmit').click();
    await expect(page.locator('#loginError')).toBeVisible();
    expect(await storedName(page), 'one mistyped password wiped the session that would sign them back in').toBe('G. Miller');
});

// The third row is sessions-2 (Nov 2026): every failure that was neither a connection problem nor a
// rate limit used to be dressed as a wrong password — "Password not recognised", counted, and the reset
// link pushed — although a site missing from the API key's allowed referrers (the May 2026 outage), a
// disabled account or sign-in switched off is nothing a reset can fix.
for (const [kind, code, locks] of /** @type {[string, string|undefined, boolean][]} */ ([
    ['a wrong password', undefined, true],
    ['a connection failure', 'auth/network-request-failed', false],
    ['a refusal that is not about the password', 'auth/requests-from-referer-http://localhost-are-blocked.', false],
])) {
    test(`login overlay: three failures from ${kind} ${locks ? 'lock' : 'never lock'} the button for 30 seconds`, async ({ page }) => {
        await page.addInitScript((c) => { /** @type {any} */ (window).__E2E = { failSignIn: true, ...(c ? { failSignInCode: c } : {}) }; }, code);
        await page.goto('/admin.html');
        const submit = page.locator('#loginSubmit');
        for (let i = 1; i <= 3; i++) {
            await signInThroughOverlay(page, 'G. Miller');
            await expect(page.locator('#loginError')).toBeVisible();
            if (i < 3) await expect(submit).toHaveText('Sign in →');
        }
        const reset = page.locator('#loginResetRequest');
        if (locks) {
            await expect(submit).toHaveText('Try again in 30 seconds');
            await expect(submit).toBeDisabled();
            await expect(reset, 'repeated wrong passwords point at the reset route').toHaveClass(/login-reset-request--prompted/);
        } else {
            await expect(submit, 'a member was locked out for a failure no password could fix').toHaveText('Sign in →');
            await expect(submit).toBeEnabled();
            await expect(reset, 'only a wrong password points at a reset').not.toHaveClass(/login-reset-request--prompted/);
            await expect(page.locator('#loginError')).not.toContainText('Password not recognised');
            await expect(page.locator('#loginPassword'), 'the typed password is kept for the retry').not.toHaveValue('');
            // Pressed from the keyboard, the button lets go of it while it works; the failure gives it back (22 Dec 2026).
            await submit.press('Enter');
            await expect(submit).toHaveText('Sign in →');
            await expect(submit).toBeFocused();
        }
    });
}

// B1 NAMED-SESSION ENFORCEMENT
// These run with sign-in forced to fail (window.__E2E.failSignIn). They prove the per-page matrix:
// admin, settings and operations each show the in-place sign-in even though a valid
// LOCAL session was seeded; paycalc stays soft (calculator still renders).


/**
 * What a write page shows once its member's own account has REFUSED the sign-in (test audit, 22 Dec 2026): the sign-in
 * card, saying the device was signed out, for that member — and the 60-day session ended, which is what "signed out"
 * means. The four tests below asked only for the card, although two of them are named for the session: with
 * `clearSession()` taken out of page-session.js → `relogin`, all four still passed.
 * @param {import('@playwright/test').Page} page
 */
async function expectSignedOutCard(page) {
    await expect(page.locator('#loginOverlay')).toBeVisible();
    await expect(page.locator('#loginNotice')).toHaveText('You’ve been signed out on this device. Sign in again to carry on.');
    await expect(page.locator('#loginName'), 'the card is for the member whose session it was').toHaveValue('G. Miller');
    expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'a refused account kept its session on this device').toBeNull();
    await expect(page.locator('#navMenuBtn'), 'the drawer went with the session, and its button stayed').toBeHidden();
}

// A valid local session was seeded, yet the sign-in must appear, because the member's OWN Firebase session could not be
// confirmed (the silent claim-less-session case B1 closes): in place, the session cleared, never a redirect.
for (const path of ['/admin.html', '/settings.html', '/operations.html']) {
    test(`B1: ${path} shows the sign-in in place when the named session cannot be established`, async ({ page }) => {
        await armEnforcementWithFailingSignIn(page);
        await page.goto(path);
        await expectSignedOutCard(page);
        await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}$`));
    });
}

/**
 * The page's own silent sign-in has been ANSWERED, and what the page does about it is done. A page draws itself before
 * that, so "no sign-in card" asked any sooner is true of a page about to put one up: with `guardNamedSession` made to
 * sign everybody out, both "sign-in OK" tests below still passed. @param {import('@playwright/test').Page} page
 */
async function silentSignInSettled(page) {
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E?.signIns?.length ?? 0),
        { message: 'premise: the page asked Firebase for its member\'s own account' }).toBeGreaterThan(0);
    // The page's store reads its answer in the same turn the page acts on it; the card is then loaded on demand.
    await expect.poll(() => page.evaluate(async () => (await import('/auth-state.js')).getAuthSnapshot().status),
        { message: 'premise: the sign-in was answered' }).toMatch(/^(named|signedOut)$/);
    await page.evaluate(() => import('/login-overlay.js').then(() => new Promise(r => setTimeout(r, 100))));
}

test('B1: paycalc stays SOFT — the calculator still renders, no redirect', async ({ page }) => {
    await armEnforcementWithFailingSignIn(page);
    // "Whose figures are these?" (paycalc-migrations.js) is already answered here, so it cannot cover the calculator.
    await page.addInitScript(() => { localStorage.setItem('myb_pc_ns_migrated', '1'); });
    await page.goto('/paycalc.html');
    await silentSignInSettled(page);
    await expect(page).toHaveURL(/paycalc\.html$/);                       // NOT redirected away
    await expect(page.locator('#periodSelect option').first()).toBeAttached();  // calculator works
    await expect(page.locator('#loginOverlay'), 'a refused account put a sign-in over the calculator').toHaveCount(0);
    expect(await storedName(page), 'a soft page ended the session').toBe('G. Miller');
});

// HAPPY PATH — the sign-in SUCCEEDS: the page behaves normally, and nobody is asked to sign in again or sent elsewhere.
for (const [path, landmark] of [['/admin.html', '#fieldMemberTrigger'], ['/operations.html', '#huddleUploadCard']]) {
    test(`B1 + sign-in OK: ${path} loads normally, with no forced re-login and no redirect`, async ({ page }) => {
        await seedSession(page, 'G. Miller');   // no __E2E.failSignIn → sign-in resolves → named
        await page.goto(path);
        await expect(page.locator(landmark)).toBeVisible();
        await silentSignInSettled(page);
        await expect(page).toHaveURL(new RegExp(`${path.replace('.', '\\.')}$`));
        await expect(page.locator('#loginOverlay')).toHaveCount(0);
        expect(await storedName(page)).toBe('G. Miller');
    });
}

// IN-PLACE SIGN-IN — Phase 9 (the INPLACE_LOGIN flag was retired at v24.32; this is the only path)
// Every coordinator that starts through page-start.js initialises the page IN PLACE after a confirmed sign-in instead of
// window.location.reload(). The discriminator is a `window.__noReload` marker set AFTER load but BEFORE the click: a reload
// wipes window, so if the marker survives the sign-in the page did NOT reload. We also assert the overlay was torn down,
// a signed-in surface rendered, and the URL never changed.
test('in-place sign-in: operations initialises without a reload', async ({ page }) => {
    await page.goto('/operations.html');           // not signed in → overlay
    await page.evaluate(() => { window.__noReload = 1; });   // a reload would wipe this
    await signInThroughOverlay(page, 'G. Miller');  // admin → passes the operations gate

    await expect(page.locator('#loginOverlay')).toHaveCount(0);
    await expect(page.locator('#huddleUploadCard')).toBeVisible();
    await expect(page).toHaveURL(/operations\.html$/);
    expect(await page.evaluate(() => window.__noReload), 'page must not have reloaded').toBe(1);
    // The login-to-usable timer was set at sign-in and CONSUMED (cleared) once the page became usable
    // (recordPageLatency on the authed page) — proving the marker round-trip (v14.92).
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('myb_perf_login_t0')),
        'login timer marker is consumed once the page is usable').toBeNull();
});

// A sign-in on the page is TYPING, not loading (App Speed review, Oct 2026)
// The recorder drops "Usable" once a page asked somebody to type, and times the sign-in as its own
// figure, ending when the page is usable. Settings used to mark itself usable when its sign-in FORM
// appeared — before "Sign in" was pressed — which would have left every Settings sign-in untimed under
// the new rule. A non-admin, because the developer's own loads record nothing at all.
test('in-place sign-in on Settings is timed as a sign-in, and writes no "Usable" for that load', async ({ page }) => {
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'S. Siexample');
    await expect(page.locator('#loginOverlay')).toHaveCount(0);
    await expect.poll(async () => (await perfKeys(page)).some(k => k.includes('|login|loginTotal|')),
        { timeout: 25_000, message: 'the sign-in is timed, ending when the page is usable' }).toBe(true);
    await pageTimePasses(page, 3000);   // a "Usable" sample, if one were written, would follow within a batch
    expect((await perfKeys(page)).filter(k => k.includes('|settings|ready|'))).toEqual([]);
});

test('in-place sign-in: paycalc initialises (period selector built) without a reload', async ({ page }) => {
    // "Whose figures are these?" (paycalc-migrations.js) is already answered here, so it cannot cover the calculator.
    await page.addInitScript(() => {
        localStorage.setItem('myb_pc_ns_migrated', '1');
    });
    await page.goto('/paycalc.html');
    await page.evaluate(() => { window.__noReload = 1; });
    await signInThroughOverlay(page, 'G. Miller');

    await expect(page.locator('#loginOverlay')).toHaveCount(0);
    await expect(page.locator('#periodSelect option').first()).toBeAttached();  // calculator built in place
    await expect(page).toHaveURL(/paycalc\.html$/);
    expect(await page.evaluate(() => window.__noReload), 'page must not have reloaded').toBe(1);
});

test('in-place sign-in: admin initialises (member selector + nav identity) without a reload', async ({ page }) => {
    await page.goto('/admin.html');
    await page.evaluate(() => { window.__noReload = 1; });
    await signInThroughOverlay(page, 'G. Miller');

    await expect(page.locator('#loginOverlay')).toHaveCount(0);
    await expect(page.locator('#fieldMemberTrigger')).toBeVisible();    // admin working surface rendered
    await expect(page.locator('body.auth-ready')).toBeVisible();        // initAuthorised ran in place
    // Nav was deferred + wired with the signed-in identity (footer member badge present). Satin (Admin's only design since
    // 2.9) docks the drawer as a rail on a computer, with no burger: open it only where there is one.
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navPanelAvatar')).toBeVisible();
    await expect(page).toHaveURL(/admin\.html$/);
    expect(await page.evaluate(() => window.__noReload), 'page must not have reloaded').toBe(1);
});

test('in-place sign-in: settings initialises (work-email card + nav identity) without a reload', async ({ page }) => {
    await page.goto('/settings.html');
    await page.evaluate(() => { window.__noReload = 1; });
    await signInThroughOverlay(page, 'G. Miller');

    await expect(page.locator('#loginOverlay')).toHaveCount(0);
    // initApp() → initContactCard() → initCardCollapse sets aria-expanded on the toggle CONTROL —
    // the chevron, not the header (v17.50: the header is no longer role="button"). A press answers, so it is wired.
    // It opens shut: an unsaved email is an offer, not a thing to finish (owner, 29 Dec 2026).
    await expect(page.locator('#contactChevron')).toHaveAttribute('aria-expanded', 'false');
    await page.locator('#contactChevron').click();
    await expect(page.locator('#contactChevron')).toHaveAttribute('aria-expanded', 'true');
    // Satin (v29.18) docks the drawer as a rail on a computer, with no burger: open it only where there is one.
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navPanelAvatar')).toBeVisible();        // nav wired with identity
    await expect(page).toHaveURL(/settings\.html$/);
    expect(await page.evaluate(() => window.__noReload), 'page must not have reloaded').toBe(1);
});

test('in-place sign-in: settings still offers an install the browser offered BEFORE the sign-in', async ({ page }, info) => {
    // iOS never fires `beforeinstallprompt`; on an iPhone the Device card shows the Home Screen
    // steps with the button hidden ON PURPOSE (initDeviceCard), so this Chromium event has no
    // meaning there.
    test.skip(info.project.name === 'mobile-safari', 'iOS has no install offer; the card shows steps instead');
    // Chromium fires `beforeinstallprompt` once, early. On the in-place path the Device card is wired
    // only after sign-in, and until the Sep 2026 review so was its listener — so an Android member
    // who signed in here was never shown the install row.
    await page.goto('/settings.html');
    await page.evaluate(() => {
        const e = new Event('beforeinstallprompt', { cancelable: true });
        /** @type {any} */ (e).prompt = () => Promise.resolve();
        window.dispatchEvent(e);
    });
    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#loginOverlay')).toHaveCount(0);
    await expect(page.locator('#deviceCard')).toBeVisible();
    await page.locator('#deviceChevron').click();   // an offer is a shut card, like its siblings
    await expect(page.locator('#installBtn')).toBeVisible();
});

// FORCED SET-PASSWORD OVERLAY (AUTH_AND_SESSIONS.md → "The forced password overlay")
// The compel is a HARD BLOCK, so the tests that matter most are the ones proving it cannot become a
// lockout: it must not appear unless it can actually be satisfied, and it must not appear at all when
// the kill switch is off. `forcePasswordSet` opts in — the suite default is OFF (see fixtures.js).

test('forced password overlay: blocks an un-migrated member right after sign-in', async ({ page }) => {
    await forcePasswordSet(page);
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    const overlay = page.locator('#pwForceOverlay');
    await expect(overlay).toBeVisible();
    // Mandatory: none of the usual dismissal routes exist.
    await expect(page.locator('#pwForceOverlay .lb-close')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(overlay).toBeVisible();
    await page.locator('#pwForceOverlay').click({ position: { x: 4, y: 4 } });   // backdrop
    await expect(overlay).toBeVisible();
    // The escape hatch stays hidden until a failure the member can't type their way out of.
    await expect(page.locator('#pwfEscape')).toBeHidden();
});

test('forced password overlay: rejects a short or mismatched password and stays up', async ({ page }) => {
    await forcePasswordSet(page);
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#pwForceOverlay')).toBeVisible();

    await page.locator('#pwfNew').fill('short');
    await page.locator('#pwfConfirm').fill('short');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfError')).toBeVisible();          // shared.css hides it without .visible
    await expect(page.locator('#pwfError')).toContainText('at least');
    await expect(page.locator('#pwForceOverlay')).toBeVisible();

    await page.locator('#pwfNew').fill('longenough1');
    await page.locator('#pwfConfirm').fill('longenough2');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfError')).toContainText('match');
    await expect(page.locator('#pwfError')).toBeVisible();
    await expect(page.locator('#pwForceOverlay')).toBeVisible();

    // The surname back is blocked too — otherwise "migrated ✓" would be a lie for that member.
    // 'Miller!!' is >= 8 chars AND normalises to exactly 'miller' — both conditions are needed to
    // reach the surname check (an earlier attempt used 'millermiller', which normalises to
    // 'millermiller' and is therefore a perfectly legal password).
    await page.locator('#pwfNew').fill('Miller!!');
    await page.locator('#pwfConfirm').fill('Miller!!');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfError')).toContainText('surname');
    await expect(page.locator('#pwfError')).toBeVisible();
});

// THE OTHER lockout guard. A mandatory overlay that fails to save is a trap unless it eventually
// offers a way out, so after repeated auth-layer failures an escape appears and genuinely closes it.
//
// Firebase refuses the password write each time (`updateFailCode`). The HAPPY path is e2e/settings.spec.js's, on both
// surfaces. The password RULES are unit-tested (auth-identity.test.mjs) and the write path is the same
// changeOwnPassword the shipped Settings card uses.
test('forced password overlay: offers a way out after repeated save failures', async ({ page }) => {
    await forcePasswordSet(page);
    await page.addInitScript(() => { window.__E2E = { updateFailCode: 'auth/internal-error' }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#pwForceOverlay')).toBeVisible();

    for (let i = 0; i < 3; i++) {
        await page.locator('#pwfNew').fill('a-real-password-9');
        await page.locator('#pwfConfirm').fill('a-real-password-9');
        await page.locator('#pwfSave').click();
        await expect(page.locator('#pwfError')).toBeVisible();
    }
    const escape = page.locator('#pwfEscape');
    await expect(escape).toBeVisible();
    await escape.click();
    await expect(page.locator('#pwForceOverlay')).toBeHidden();
    await expect(page.locator('#contactCard')).toBeVisible();   // the page is usable again
});

test('forced password overlay: Enter on "Continue for now" lets the member out — it does not re-submit', async ({ page }) => {
    // The overlay-wide Enter handler pressed Save from ANY focus, so a keyboard user on the escape
    // retried the write instead (v25.06). A field's Enter still saves; the escape's Enter escapes.
    await forcePasswordSet(page);
    await page.addInitScript(() => { window.__E2E = { updateFailCode: 'auth/internal-error' }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    for (let i = 0; i < 3; i++) {
        await page.locator('#pwfNew').fill('a-real-password-9');
        await page.locator('#pwfConfirm').fill('a-real-password-9');
        await page.locator('#pwfConfirm').press('Enter');   // a field's Enter is still a save
        await expect(page.locator('#pwfError')).toBeVisible();
    }
    const escape = page.locator('#pwfEscape');
    await expect(escape).toBeVisible();
    await escape.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#pwForceOverlay')).toBeHidden();
});

// SETTINGS HOLDS THE BROWSER'S INSTALL OFFER ONLY FOR SOMEBODY IT CAN OFFER IT TO (v25.06). The
// Device card that uses it is wired after sign-in, so for a visitor who never signs in, holding it
// took Chrome's own offer away and put nothing in its place.
for (const [who, signedIn] of [['a signed-out visitor keeps the browser\'s own offer', false], ['a signed-in member\'s offer is held for the Device card', true]]) {
    test(`settings install offer: ${who}`, async ({ page }) => {
        if (signedIn) await seedSession(page, 'G. Miller');
        await page.goto('/settings.html');
        await page.waitForLoadState('load');
        const prevented = await page.evaluate(() => {
            const e = new Event('beforeinstallprompt', { cancelable: true });
            window.dispatchEvent(e);
            return e.defaultPrevented;
        });
        expect(prevented).toBe(signedIn);
    });
}

// WHEN "IT DID NOT APPEAR" MEANS SOMETHING (test audit, 22 Dec 2026). The set-password step decides only once the page's
// session has settled (password-force.js → `ready`), which is after the page's cards are on screen: asked for the moment
// a card showed, "no overlay" was true of a page that was about to put one up. With the step's fail-open line changed to
// treat an unread status as "still on the surname", the test below still passed. The session settling is what the page
// counts its visit on (page-start.js → `sessionReady.then`), in the same turn the step reads the status and, where it is
// going to, mounts the overlay — so once the visit is counted, an overlay that is coming is already there. A member who
// is not the admin, whose own visits are never counted (usage-reporter.js).
const NOT_THE_ADMIN = 'S. Siexample';
/** @param {import('@playwright/test').Page} page */
const sessionStepRan = (page) => expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E?.setWrites || [])
    .some((/** @type {any} */ w) => String(w.path).startsWith('analytics/pv_'))),
    { message: 'the page never counted the visit, so its session step never ran' }).toBe(true);

test('forced password overlay: FAILS OPEN when the migration status cannot be read', async ({ page }) => {
    // The safety property. If getPasswordStatus fails we must NOT block — the member could not
    // complete the flow anyway, and a mandatory overlay they can't satisfy is a lockout. It simply
    // doesn't appear and tries again at their next sign-in.
    await forcePasswordSet(page);
    await withInventedMember(page, { name: NOT_THE_ADMIN, currentWeek: 17 });
    await page.addInitScript(() => { window.__E2E = { failGetDoc: true }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, NOT_THE_ADMIN);
    await expect(page.locator('#contactCard')).toBeVisible();      // the page is usable
    await sessionStepRan(page);
    await expect(page.locator('#pwForceOverlay')).toHaveCount(0);
});

test('forced password overlay: never appears while the kill switch is off', async ({ page }) => {
    // No forcePasswordSet() call → the suite default (FORCE_PASSWORD_SET: false). This is also what
    // keeps the rest of the suite unaffected by the feature.
    await withInventedMember(page, { name: NOT_THE_ADMIN, currentWeek: 17 });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, NOT_THE_ADMIN);
    await expect(page.locator('#contactCard')).toBeVisible();
    await sessionStepRan(page);
    await expect(page.locator('#pwForceOverlay')).toHaveCount(0);
});

// A SIGN-IN'S MARKER IS SPENT AS THE PAGE OPENS (whole-app check, Nov 2026)
// A sign-in leaves a one-shot marker and the page that opens next spends it, so "set your own password" is asked
// after a SIGN-IN and never on an ordinary load (password-force.js: "consume BEFORE any await"). Five pages ran the
// step only once the session had been confirmed (`sessionReady.then`), so a member who left while that was still
// under way carried the marker to a later ordinary load, which then asked out of nowhere. The restore is held for
// the whole test, so each page is asked while its session is still being confirmed — which, held, takes
// session.js's whole AUTH_RESTORE_TIMEOUT_MS. Every page that runs the step on `sessionReady`, from the one page
// list; not the Calendar or the Pay Calculator, which run it from sign-in chains of their own (calendar-first-grant.js
// `_runPasswordForce`, paycalc-app.js `afterAuth`). The suite's kill switch is off, which changes nothing here:
// the marker is spent before the switch is read, on purpose (password-force.js).
for (const p of APP_PAGES.filter(pg => !['index.html', 'paycalc.html'].includes(pg.file))) {
    test(`forced password overlay: ${p.file} spends a sign-in's marker as it opens, not once the session is confirmed`, async ({ page }) => {
        const { PW_FORCE_PENDING_PREFIX } = await import('../storage-keys.js');
        const marker = PW_FORCE_PENDING_PREFIX + 'G. Miller';
        await seedSession(page, 'G. Miller');
        await page.addInitScript((key) => {
            localStorage.setItem(key, '1');
            const w = /** @type {any} */ (window);
            w.__E2E = Object.assign(w.__E2E || {}, { authRestoreDelayMs: 15_000 });
        }, marker);
        await page.goto(p.url);
        await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), marker),
            { message: `${p.file} still holds the marker while its session is being confirmed`, timeout: 4000 }).toBeNull();
    });
}

// RESET REQUEST LINK (AUTH_AND_SESSIONS.md → "The reset-request queue")
// ALWAYS ON SCREEN since v20.48. It was revealed only after two credential failures, on the
// reasoning that the remedy for a mistype is to try again — true, but it made the member who KNOWS
// they have forgotten fail twice on purpose before the app would tell them how to ask. The gate is
// gone; what survives is the part that was right, now expressed as EMPHASIS rather than existence:
// two credential failures raise the link's weight, and a network/rate-limit failure never does,
// because a dropped connection is not a forgotten password.

test('login card: the disabled name select reads as inert and keeps its chevron', async ({ page }) => {
    // Both halves of one CSS rule broke a documented convention (.claude/rules/css-tokens.md), and
    // both were visible in a screenshot of the resting card that nobody had looked at:
    //   · it filled with `white`, which is the FOCUS ceiling in the three-surface model — so the
    //     DISABLED select was the brightest surface in the card, brighter than the enabled password
    //     field beside it;
    //   · it used the `background` SHORTHAND, which wipes a <select>'s background-image, silently
    //     deleting the dropdown arrow — so the two adjacent selects looked like different controls.
    // Asserted in CI rather than left to the opt-in visual suite, because that is what missed it.
    await page.goto('/settings.html');
    const name = page.locator('#loginName');
    await expect(name).toBeDisabled();
    const s = await name.evaluate(el => {
        const c = getComputedStyle(el);
        const pw = getComputedStyle(document.querySelector('#loginPassword'));
        return { bg: c.backgroundColor, img: c.backgroundImage, pwBg: pw.backgroundColor };
    });
    expect(s.img, 'the disabled select must keep its dropdown arrow').not.toBe('none');
    expect(s.bg, 'a disabled field must not wear white — that is the focus ceiling').not.toBe('rgb(255, 255, 255)');
    expect(s.bg, 'and must not be brighter than the ENABLED field beside it').not.toBe(s.pwBg);
});

test('reset request link: present from the moment the card opens, before any attempt', async ({ page }) => {
    await page.goto('/settings.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();
    const btn = page.locator('#loginResetRequest');
    await expect(btn).toBeVisible();
    await expect(btn).toBeEnabled();
    // Below the primary action — the place a reader looks for it, and what lets it be permanent
    // without competing with Sign in.
    const link = await btn.boundingBox();
    const submit = await page.locator('#loginSubmit').boundingBox();
    expect(link.y, 'the reset link must sit BELOW the Sign in button').toBeGreaterThan(submit.y);
    // Quiet until there is a reason: the emphasis class is the whole difference from the old reveal.
    await expect(btn).not.toHaveClass(/login-reset-request--prompted/);
});

test('reset request link: two credential failures EMPHASISE it (it never appears or moves)', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });   // → auth/invalid-credential
    await page.goto('/settings.html');
    const btn = page.locator('#loginResetRequest');

    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#loginError')).toBeVisible();
    // Failure #1 IS the mistype case — still no emphasis, and still there.
    await expect(btn).toBeVisible();
    await expect(btn).not.toHaveClass(/login-reset-request--prompted/);
    // Baseline taken HERE, not before the first attempt: the error message appearing above the link
    // legitimately pushes it down the card. The claim under test is narrower — that the EMPHASIS
    // moves nothing — so the two measurements must differ only in the emphasis. Measured within the
    // CARD, not the screen: a card taller than a phone's screen (Settings' since its explanation, 21 Nov
    // 2026) scrolls as the password box takes focus, which moves everything on screen and nothing on the card.
    const onCard = () => btn.evaluate(el => el.getBoundingClientRect().top
        - /** @type {HTMLElement} */ (document.getElementById('loginCard')).getBoundingClientRect().top);
    const before = await onCard();

    await page.locator('#loginPassword').fill('wrongagain');
    await page.locator('#loginSubmit').click();
    await expect(btn).toHaveClass(/login-reset-request--prompted/);
    // A control that relocates at the moment of frustration is harder to use, not easier.
    const after = await onCard();
    expect(after, 'the link must not move when it is emphasised').toBeCloseTo(before, 0);
});

test('reset request link: a network/transient failure does NOT push the reset route', async ({ page }) => {
    // A reset fixes a forgotten password, not a dropped connection — pointing at one would waste the
    // admin's time and mislead the member about what is actually wrong. The link stays available
    // (it always is); what it must not do is present itself as the answer to this failure.
    await page.addInitScript(() => { window.__E2E = { hangSignIn: true }; });   // → timeout, not credential
    // THE PAGE'S CLOCK, MOVED ON (external review, 23 Nov 2026): the app ends an attempt only at
    // SIGN_IN_GIVE_UP_MS (30s, login-core.js), so the test moves time rather than waiting it out — and on
    // the way reads the 8-second line, which says the sign-in is slow and that nothing has failed.
    await page.clock.install();
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await page.clock.runFor(8_000);
    await expect(page.locator('#loginStatus')).toContainText('taking longer than usual');
    await expect(page.locator('#loginError'), 'at 8 seconds nothing has failed').toBeHidden();
    await page.clock.runFor(22_500);
    await expect(page.locator('#loginError')).toBeVisible();
    await expect(page.locator('#loginError')).toContainText('Couldn’t complete sign-in');
    // Twice: the second failed password is what brings the link forward (login-overlay.js), so one attempt proves nothing.
    await signInThroughOverlay(page, 'G. Miller');
    await page.clock.runFor(30_500);
    await expect(page.locator('#loginError')).toContainText('Couldn’t complete sign-in');
    await expect(page.locator('#loginResetRequest')).not.toHaveClass(/login-reset-request--prompted/);
});

test('reset request link: with no name chosen it asks for one rather than filing nothing', async ({ page }) => {
    // The click-time read of the dropdown is what makes an always-on link correct; this is its guard.
    /** @type {any[]} */
    const posted = [];
    await page.route('**/requestPasswordReset', route => {
        posted.push(JSON.parse(route.request().postData() || '{}'));
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto('/settings.html');
    await page.locator('#loginResetRequest').click();
    await expect(page.locator('#loginResetStatus')).toContainText('Choose your name');
    expect(posted, 'nothing may be filed without a member').toEqual([]);
});

test('reset request link: files for the member currently named in the card', async ({ page }) => {
    await withInventedMember(page, { name: 'L. Spexample' });
    // THE correctness property, and the one the v18.94 fix was about. Then, the link was REVEALED by
    // one member's failure but read the dropdown at click time, so failing as A, switching to B and
    // tapping filed for B — who never asked, and acting on it reset THEM. Now the link is tied to no
    // failure at all: it means "I am the person named above", so the dropdown IS the referent. The
    // property to hold is that switching identity cannot leave the previous member's state behind.
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });
    /** @type {any[]} */
    const posted = [];
    await page.route('**/requestPasswordReset', route => {
        posted.push(JSON.parse(route.request().postData() || '{}'));
        return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto('/settings.html');
    await failTwice(page, 'G. Miller');
    await expect(page.locator('#loginResetRequest')).toHaveClass(/login-reset-request--prompted/);

    // Switching member must drop the previous member's emphasis — otherwise the new one arrives at a
    // card that looks like THEY have already failed twice.
    await page.locator('#loginName').selectOption('L. Spexample');
    await expect(page.locator('#loginResetRequest')).toBeVisible();
    await expect(page.locator('#loginResetRequest')).not.toHaveClass(/login-reset-request--prompted/);

    await page.locator('#loginResetRequest').click();
    await expect(page.locator('#loginResetStatus')).toContainText('Request sent');
    expect(posted).toEqual([{ member: 'L. Spexample' }]);
});

test('reset request link: a sent request does not follow the next member', async ({ page }) => {
    await withInventedMember(page, { name: 'L. Spexample' });
    // "Request sent" under a different name would tell someone their request is filed when it is not.
    await page.route('**/requestPasswordReset', route =>
        route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }));
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    await page.locator('#loginResetRequest').click();
    await expect(page.locator('#loginResetStatus')).toContainText('Request sent');
    // A receipt for a message sent to a real person must not look like the field hint above it —
    // it wore `.login-hint` until v20.49 and read as a footnote. Success and failure share one box
    // shape and differ by tint, so the CLASS is what separates them.
    await expect(page.locator('#loginResetStatus')).toHaveClass(/login-receipt--ok/);
    // The class alone would still pass if the tint were deleted from the stylesheet, so check it
    // actually RENDERS as a box: a bare transparent background is the footnote look this replaced.
    const tint = await page.locator('#loginResetStatus')
        .evaluate(el => getComputedStyle(el).backgroundColor);
    expect(tint, 'the receipt must be tinted, not bare text').not.toBe('rgba(0, 0, 0, 0)');
    await expect(page.locator('#loginResetRequest')).toBeHidden();   // nothing more to do here

    await page.locator('#loginName').selectOption('L. Spexample');
    const btn = page.locator('#loginResetRequest');
    await expect(btn).toBeVisible();
    await expect(btn).toBeEnabled();
    await expect(btn).toContainText('Ask the admin');               // not a dead "Sending…"
    await expect(page.locator('#loginResetStatus')).toBeEmpty();
});

test('reset request link: a failed send keeps the button and says so', async ({ page }) => {
    await page.route('**/requestPasswordReset', route => route.abort());
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    await page.locator('#loginResetRequest').click();
    await expect(page.locator('#loginResetStatus')).toContainText('contact the admin directly');
    await expect(page.locator('#loginResetStatus')).toHaveClass(/login-receipt--fail/);
    await expect(page.locator('#loginResetRequest')).toBeVisible();
    await expect(page.locator('#loginResetRequest')).toBeEnabled();
    await expect(page.locator('#loginResetRequest')).toContainText('Ask the admin');
});

// A REFUSAL IS AN ANSWER, NOT A LOST CONNECTION (audit C12). The server's staff list may not have the
// name yet (404), or requests may be switched off (503): no connection check or retry changes either, so
// each says what it means and sends the member to the admin — through the real call and the real card.
for (const [status, words] of /** @type {const} */ ([
    [404, 'Your name isn’t on the app’s list for reset requests yet — contact the admin directly.'],
    [503, 'Reset requests aren’t available at the moment — contact the admin directly.'],
])) {
    test(`reset request link: a ${status} says what it means, not "check your connection"`, async ({ page }) => {
        await page.route('**/requestPasswordReset', route =>
            route.fulfill({ status, contentType: 'application/json', body: '{"error":"refused"}' }));
        await page.goto('/settings.html');
        await signInThroughOverlay(page, 'G. Miller', { submit: false });
        await page.locator('#loginResetRequest').click();
        await expect(page.locator('#loginResetStatus')).toHaveText(words);
        await expect(page.locator('#loginResetStatus')).toHaveClass(/login-receipt--fail/);
        await expect(page.locator('#loginResetRequest')).toBeEnabled();
    });
}

// WHERE THE LABEL BREAKS (polish round 2). `text-wrap: balance` alone split it as "Can’t get in? Ask
// the admin" / "to reset your password" at every width — even lines, the request cut in half. The
// question and the request are now one atomic span each, so the break falls between them. Checked
// AFTER a send as well as on arrival, because the send swaps the label for "Sending…" and restores
// it — a textContent round trip would bring it back flattened, and nothing else would notice.
test('reset request link: the line breaks after the question, and still does after a send', async ({ page }) => {
    await page.route('**/requestPasswordReset', route => route.abort());
    await page.goto('/admin.html');
    const btn = page.locator('#loginResetRequest');
    /** @returns {Promise<{ n: number, q: number, ask: number, chip: boolean }>} */
    const layout = () => btn.evaluate(b => {
        const [q, ask] = [...b.querySelectorAll('.login-reset-clause')];
        return {
            n: b.querySelectorAll('.login-reset-clause').length,
            q: q ? Math.round(q.getBoundingClientRect().top) : -1,
            ask: ask ? Math.round(ask.getBoundingClientRect().top) : -1,
            // What marks the request as something to press: a filled chip, tall enough for a thumb.
            chip: !!ask && getComputedStyle(ask).backgroundColor !== 'rgba(0, 0, 0, 0)' && ask.getBoundingClientRect().height >= 44,
        };
    });
    const check = async (/** @type {string} */ when) => {
        const l = await layout();
        expect(l.n, `${when}: the label must be the two clauses`).toBe(2);
        expect(l.ask, `${when}: "Ask the admin…" must start its own line, below the question`).toBeGreaterThan(l.q);
        expect(l.chip, `${when}: the request clause must be drawn as a chip to press`).toBe(true);
    };
    await expect(btn).toBeVisible();
    await check('on arrival');

    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    await btn.click();
    await expect(page.locator('#loginResetStatus')).toContainText('contact the admin directly');
    await expect(btn).toBeEnabled();
    await check('after a failed send');
});

/** Fail sign-in twice for `name`, so the reset-request link is emphasised. */
async function failTwice(page, name) {
    await signInThroughOverlay(page, name);
    await expect(page.locator('#loginError')).toBeVisible();
    await page.locator('#loginPassword').fill('wrongagain');
    await page.locator('#loginSubmit').click();
    await expect(page.locator('#loginResetRequest')).toHaveClass(/login-reset-request--prompted/);
}

// A NEW PERSON IN THE CARD INHERITS NOTHING OF THE LAST ONE'S (sessions-3, Nov 2026)
// The grade and name handlers exist to clear the previous person's state, and three pieces survived
// them: a reset request still on its way, the failure streak, and a password left showing.

for (const outcome of /** @type {const} */ (['sent', 'failed'])) {
    test(`reset request link: a send that ${outcome === 'sent' ? 'lands' : 'fails'} after the name changed is not reported under the new name`, async ({ page }) => {
        await withInventedMember(page, { name: 'L. Spexample' });
        // The wrong name was selected when "Ask the admin" was tapped; the right one is picked while
        // the request is still on its way (a cold start takes seconds). Its outcome must not land under
        // the new name, which has filed nothing — and that person must be left a control to file with.
        /** @type {any[]} */
        const posted = [];
        /** @type {null | ((v?: any) => void)} */
        let releaseFirst = null;
        await page.route('**/requestPasswordReset', async route => {
            posted.push(JSON.parse(route.request().postData() || '{}'));
            if (posted.length === 1) {
                await new Promise(r => { releaseFirst = r; });   // held until the name has changed
                if (outcome === 'failed') return route.abort();
            }
            await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
        });
        await page.goto('/settings.html');
        await signInThroughOverlay(page, 'G. Miller', { submit: false });
        const btn = page.locator('#loginResetRequest');
        await btn.click();
        await expect(btn).toHaveText('Sending…');
        await page.locator('#loginName').selectOption('L. Spexample');
        await expect(btn, 'the change of name puts the control back to rest').toContainText('Ask the admin');
        await expect.poll(() => releaseFirst !== null).toBe(true);
        const landed = page.waitForEvent(outcome === 'sent' ? 'requestfinished' : 'requestfailed',
            r => r.url().includes('requestPasswordReset'));
        /** @type {any} */ (releaseFirst)();
        await landed;
        await page.evaluate(() => new Promise(r => setTimeout(r, 200)));   // the handler runs after the response
        await expect(page.locator('#loginResetStatus'), 'G. Miller\'s outcome reported under L. Spexample').toBeEmpty();
        await expect(btn).toBeVisible();
        await expect(btn).toBeEnabled();
        await btn.click();
        await expect(page.locator('#loginResetStatus')).toContainText('Request sent');
        expect(posted).toEqual([{ member: 'G. Miller' }, { member: 'L. Spexample' }]);
    });
}

test('reset request link: a stale send that lands while the new name\'s is on its way leaves that one alone', async ({ page }) => {
    await withInventedMember(page, { name: 'L. Spexample' });
    // The other order: the person now named has tapped too, and their request is still out when the
    // first one lands. Restoring the control then would re-enable it mid-send and drop "Sending…".
    /** @type {Array<(v?: any) => void>} */
    const held = [];
    await page.route('**/requestPasswordReset', async route => {
        await new Promise(r => { held.push(r); });
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    const btn = page.locator('#loginResetRequest');
    await btn.click();
    await expect.poll(() => held.length).toBe(1);
    await page.locator('#loginName').selectOption('L. Spexample');
    await btn.click();
    await expect.poll(() => held.length).toBe(2);
    await expect(btn).toHaveText('Sending…');
    const firstLanded = page.waitForEvent('requestfinished', r => (r.postData() || '').includes('G. Miller'));
    held[0]();
    await firstLanded;
    await page.evaluate(() => new Promise(r => setTimeout(r, 200)));
    await expect(btn, 'the stale send restored the control under the live one').toHaveText('Sending…');
    await expect(btn).toBeDisabled();
    await expect(page.locator('#loginResetStatus')).toBeEmpty();
    held[1]();
    await expect(page.locator('#loginResetStatus')).toContainText('Request sent');
});

test('login overlay: a new name starts a new failure streak', async ({ page }) => {
    await withInventedMember(page, { name: 'L. Spexample' });
    // The reset link is raised from a person's SECOND failure (v18.94) and the button locks on the
    // third — counted per person, or a newcomer's first mistake is somebody else's third.
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });   // → auth/invalid-credential
    await page.goto('/settings.html');
    await failTwice(page, 'G. Miller');
    await page.locator('#loginName').selectOption('L. Spexample');
    await page.locator('#loginPassword').fill('spexample-typo');
    await page.locator('#loginSubmit').click();
    await expect(page.locator('#loginError')).toBeVisible();
    const submit = page.locator('#loginSubmit');
    await expect(submit, 'a newcomer\'s first mistake was counted as the third').toHaveText('Sign in →');
    await expect(submit).toBeEnabled();
    await expect(page.locator('#loginResetRequest'), 'a first failure is the mistype case').not.toHaveClass(/login-reset-request--prompted/);
});

test('login overlay: the 30-second lock is the person\'s who earned it, not the next person\'s (review, Nov 2026)', async ({ page }) => {
    // At a shared PC the lock outlived a change of person: three wrong passwords by one colleague, and
    // the button read "Try again in 30s" for whoever picked their own name next. The two people are
    // the first two names the card offers, whoever they are.
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });   // → auth/invalid-credential
    await page.goto('/settings.html');
    await page.locator('#loginOverlay').waitFor({ state: 'visible' });
    const grade = (await page.locator('#loginGrade option').evaluateAll(opts => opts.map(o => /** @type {HTMLOptionElement} */ (o).value).filter(Boolean)))[0];
    await page.locator('#loginGrade').selectOption(grade);
    const [first, second] = await page.locator('#loginName option').evaluateAll(opts => opts.map(o => /** @type {HTMLOptionElement} */ (o).value).filter(Boolean));
    const submit = page.locator('#loginSubmit');
    const signIns = () => page.evaluate(() => /** @type {any} */ (window).__E2E?.signIns?.length ?? 0);
    await page.locator('#loginName').selectOption(first);
    for (let i = 1; i <= 3; i++) {
        await page.locator('#loginPassword').fill(`not-the-password-${i}`);
        await submit.click();
        await expect(page.locator('#loginError')).toBeVisible();
    }
    await expect(submit, 'premise: three wrong passwords lock the button').toHaveText('Try again in 30 seconds');
    await page.locator('#loginName').selectOption(second);
    await expect(submit, 'the next person was locked out for the last one\'s mistakes').toHaveText('Sign in →');
    await expect(submit).toBeEnabled();
    const before = await signIns();
    await page.locator('#loginPassword').fill('second-person-typo');
    await submit.click();
    await expect.poll(signIns, { message: 'the next person\'s attempt never reached the sign-in' }).toBeGreaterThan(before);
    await expect(page.locator('#loginError')).toBeVisible();
    await expect(submit, 'and it was their first mistake, not a fourth').toHaveText('Sign in →');
    await page.locator('#loginName').selectOption(first);
    await expect(submit, 'the lock is still the first person\'s').toHaveText('Try again in 30 seconds');
    await expect(submit).toBeDisabled();
});

test('login overlay: a password left showing is masked again when the person in the card changes', async ({ page }) => {
    await withInventedMember(page, { name: 'L. Spexample' });
    // At a shared PC the next person would otherwise type their own password in clear. Both handlers:
    // a new name, and a new grade.
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller', { submit: false });
    const pw = page.locator('#loginPassword');
    const toggle = page.locator('#loginPwToggle');
    await toggle.click();
    await expect(pw).toHaveAttribute('type', 'text');
    await page.locator('#loginName').selectOption('L. Spexample');
    await expect(pw, 'a new name').toHaveAttribute('type', 'password');
    await expect(toggle).toHaveText('Show');
    await expect(toggle).toHaveAccessibleName('Show password');

    await toggle.click();
    await expect(pw).toHaveAttribute('type', 'text');
    const grades = await page.locator('#loginGrade option').evaluateAll(opts => opts.map(o => /** @type {HTMLOptionElement} */ (o).value).filter(Boolean));
    const current = await page.locator('#loginGrade').inputValue();
    await page.locator('#loginGrade').selectOption(/** @type {string} */ (grades.find(g => g !== current)));
    await expect(pw, 'a new grade').toHaveAttribute('type', 'password');
});

test('login overlay: Show is a plain button that names what it will do — never a toggle as well (sessions-5)', async ({ page }) => {
    // With `aria-pressed` beside the changing name, a screen reader read "Hide password, pressed": a
    // toggle's label must not change with its state (WAI-ARIA APG, Button), and this one's visible
    // "Show"/"Hide" has to stay in its name — so the pressed state is what goes.
    await page.goto('/settings.html');
    const toggle = page.locator('#loginPwToggle');
    await expect(toggle).toHaveAccessibleName('Show password');
    await toggle.click();
    await expect(page.locator('#loginPassword')).toHaveAttribute('type', 'text');
    await expect(toggle).toHaveAccessibleName('Hide password');
    await expect(toggle).not.toHaveAttribute('aria-pressed');
});

// The login overlay must look the SAME on every page (v18.95)
// login-overlay.js injects one card and shared.css styles it, so every protected page should
// render an identical sign-in. Nothing asserted that, and it broke immediately: a page-local
// `.login-pw-wrap { margin-bottom }` added for the Settings Password card also matched the login
// overlay's OWN password wrapper (same class, injected on every page), so settings.html's sign-in
// card silently grew 14px taller than the other five. Page CSS files are loaded per page, so this
// class of leak is invisible to any single-page test.
//
// ONE DIFFERENCE IS ALLOWED, AND IT IS SET ASIDE RATHER THAN TOLERATED (v25.50). Each page explains
// itself on the card in its own words (login-overlay.js → `about`), which makes one card taller than
// another by design. The explanation is hidden before measuring, so the rest of the card is still
// compared to the pixel — a tolerance on height would let exactly the leak this test exists for
// through. The explanation's own placement is `e2e/paycalc-page.spec.js`'s to check.
test('login overlay geometry is identical across every page that shows it', async ({ page }) => {
    // Every page that puts up the shared sign-in, from scripts/app-pages.mjs (v25.21: this list was five
    // by hand and had missed Trains and New link). Not the Calendar, which opens on its own front door.
    // Every one of them is Satin only since Admin's move: they wear Satin's sign-in card, and
    // are held to each other, Admin first.
    const PAGES = APP_PAGES.filter(p => p.file !== 'index.html').map(p => p.url);
    /** Measure the parts a page stylesheet could plausibly reach into. */
    const measure = async (/** @type {string} */ url) => {
        await page.goto(url);
        await page.locator('#loginOverlay.visible').waitFor();
        // Satin's door head (48px) is added to the card a moment after it shows: measured before it, a card was 48px short
        // on some loads and not others.
        await page.locator('#loginCard > .sp-door-head').waitFor();
        return page.evaluate(() => {
            // The page's own explanation and footnote, set aside (above).
            for (const id of ['loginAbout', 'loginFootnote']) {
                const el = document.getElementById(id);
                if (el) el.style.display = 'none';
            }
            const pick = (/** @type {string} */ sel) => {
                const el = document.querySelector('#loginOverlay ' + sel);
                if (!el) return null;
                const cs = getComputedStyle(el);
                const r = el.getBoundingClientRect();
                return { w: Math.round(r.width), h: Math.round(r.height),
                         mb: cs.marginBottom, mt: cs.marginTop, pad: cs.padding };
            };
            return {
                card:    pick('#loginCard'),
                pwWrap:  pick('.login-pw-wrap'),
                pwInput: pick('#loginPassword'),
                submit:  pick('#loginSubmit'),
            };
        });
    };

    await page.setViewportSize({ width: 390, height: 900 });
    expect(PAGES[0], 'premise: Admin is the reference').toBe('/admin.html');
    expect(PAGES.length, 'premise: every page that shows the shared sign-in is compared').toBeGreaterThan(5);
    const baseline = await measure(PAGES[0]);
    expect(baseline.card, 'the login card should render on admin.html').toBeTruthy();
    for (const url of PAGES.slice(1)) {
        expect(await measure(url), `login overlay on ${url} differs from ${PAGES[0]}`).toEqual(baseline);
    }
});

// EVERY PAGE'S CARD SAYS WHAT THE PAGE IS (owner, 21 Nov 2026). Admin, Pay, New link and Trains explained
// themselves on the sign-in card; Settings, Operations and Link Designer did not, so the same card read differently
// from page to page. Every page that puts up the shared sign-in now carries an explanation. The four a member
// reaches with their own account also say why they are signed in as yourself, and carry the shared-screen
// footnote; New link's says who the page is for. (Until the staff PIN was retired, 23 Nov 2026, they
// also said the PIN does not open them, and Trains' card was the way in FOR the PIN. No card mentions it now.)
// ADMIN AND PAY SHARE ONE CLAUSE on purpose: both keep things under a name and are reached from one menu
// (admin-app.js → ADMIN_SIGN_IN_ABOUT), so a reworded card asks for the other to follow.
// THE SAME WALK HOLDS EACH SIGNED-OUT CARD TO BEING USABLE: its grade list is built by script (the HTML holds only the
// placeholder), so a page whose script failed shows a card nobody can sign in on — and nothing may be thrown on the way.
test('every page\'s sign-in card says what the page is, and none mentions the retired staff PIN', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const SAYS_SIGN_IN_AS_YOURSELF = ['/admin.html', '/paycalc.html', '/settings.html', '/operations.html'];
    const PAGES = APP_PAGES.filter(p => p.file !== 'index.html').map(p => p.url);
    for (const url of PAGES) {
        await page.goto(url);
        await page.locator('#loginOverlay.visible').waitFor();
        expect(await page.locator('#loginGrade option').count(), `${url}: the grade list was never built`).toBeGreaterThan(1);
        const about = page.locator('#loginOverlay #loginAbout');
        await expect(about, `${url}: the card does not say what the page is`).toBeVisible();
        await expect(page.locator('#loginOverlay'), `${url}: the card still mentions the retired staff PIN`).not.toContainText(/\bPIN\b/);
        if (SAYS_SIGN_IN_AS_YOURSELF.includes(url)) {
            await expect(about, `${url}: the card does not say why you sign in as yourself`).toContainText('so you sign in as yourself.');
            await expect(page.locator('#loginOverlay #loginFootnote'), `${url}: no shared-screen footnote`).toBeVisible();
        }
        if (url === '/admin.html' || url === '/paycalc.html') await expect(about, `${url}: Admin's and Pay's shared clause`)
            .toContainText('under your own name, so you sign in as yourself.');
        if (url !== '/paycalc.html') {   // its words and its guide link are Pay's alone
            await expect(about, url).not.toContainText(/take-home pay/i);
            await expect(about.locator('.login-about-link'), url).toHaveCount(0);
        }
        if (url === '/admin.html') await expect(about).toContainText('Record your annual leave, absences and shift changes, so they show on the Calendar.');
        // Every card ends with the shared-screen line, New link's too (polish review, 26 Nov 2026); Pay's says its own.
        if (url !== '/paycalc.html') await expect(page.locator('#loginOverlay #loginFootnote'), `${url}: no shared-screen footnote`)
            .toHaveText('On a shared screen, sign out from the menu when you finish.');
    }
    expect(errors, 'uncaught exceptions on a signed-out page').toEqual([]);
});

// A HIDDEN FIELD STAYS HIDDEN, WHATEVER A PAGE STYLES BY ELEMENT (whole-app review, Nov 2026)
// Both sign-in cards carry a username field for the password manager, `.visually-hidden`. Admin's and
// Operations' own `input[type="text"] { width: 100%; padding; border }` out-ranked that utility, so on
// those two pages the field was a full-width box inside the fixed sheet and the whole sign-in screen
// scrolled sideways: 562px of scroll on a 375px phone, 1,919 in a 1,280 window. Pinned against that
// kind of rule itself, injected on every page, so the guard holds whichever page happens to carry one.
test('the sign-in screens never scroll sideways, whatever a page styles its fields by element', async ({ page }) => {
    test.setTimeout(90_000);
    // Before the first page, as its contract says: WebKit serves a later page the roster-data.js it already holds,
    // past the route that turns the setting on, so a call after the loop left mobile-safari with no set-password
    // card to measure (10 Nov 2026). The loop below never signs in, so the setting changes nothing there.
    await forcePasswordSet(page);
    const BY_ELEMENT = 'input, input[type="text"] { width: 100%; min-height: 44px; padding: 8px 10px; border: 2px solid; }';
    const PAGES = APP_PAGES.filter(p => p.file !== 'index.html').map(p => p.url);
    /** @param {string} sheet */
    const measure = (sheet) => page.evaluate((sel) => {
        const ov = /** @type {HTMLElement} */ (document.querySelector(sel));
        const r = /** @type {HTMLElement} */ (ov.querySelector('input.visually-hidden')).getBoundingClientRect();
        return { scroll: ov.scrollWidth - ov.clientWidth, field: [Math.round(r.width), Math.round(r.height)] };
    }, sheet);
    for (const width of [375, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        for (const url of PAGES) {
            await page.goto(url);
            await page.locator('#loginOverlay.visible').waitFor();
            await page.addStyleTag({ content: BY_ELEMENT });
            expect(await measure('#loginOverlay'), `${url} at ${width}px: the sign-in sheet scrolls, or its hidden field has a box`)
                .toEqual({ scroll: 0, field: [1, 1] });
        }
    }
    // The forced set-password card carries the same field: measured under each page's OWN rules first — Admin's and
    // Operations' are where the full-width field lived — then under the injected one.
    await page.setViewportSize({ width: 375, height: 800 });
    for (const url of ['/admin.html', '/operations.html', '/settings.html']) {
        await page.goto(url);
        await page.evaluate(() => localStorage.clear());   // the last page's sign-in must not carry over
        await page.goto(url);
        await signInThroughOverlay(page, 'G. Miller');
        await expect(page.locator('#pwForceOverlay')).toBeVisible();
        expect((await measure('#pwForceOverlay')).scroll, `${url}: the set-password sheet scrolls sideways`).toBeLessThanOrEqual(0);
        await page.addStyleTag({ content: BY_ELEMENT });
        expect(await measure('#pwForceOverlay'), `${url}: the set-password sheet scrolls, or its hidden field has a box`).toEqual({ scroll: 0, field: [1, 1] });
    }
});

// ONE CARD, ONE FOCUS LOOK (whole-app review, Nov 2026)
// The sign-in card's fields and the picker sheet's search box are styled in shared.css so that every page
// draws them the same, and their focus rules had no `--focus-ring`: they wore the 4px field ring only on
// Admin and Operations, borrowed from those pages' own field rules, and none on the other seven. A focus
// state is in no screenshot, so it is read off the focused field, on every page that shows the card.
test('a focused sign-in field, and the picker\'s search box, wear the field ring on every page', async ({ page }) => {
    const PAGES = APP_PAGES.filter(p => p.file !== 'index.html').map(p => p.url);
    const ringOf = () => page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.boxShadow = 'var(--focus-ring)';
        document.body.append(probe);
        const ring = getComputedStyle(probe).boxShadow;
        probe.remove();
        return ring;
    });
    for (const url of PAGES) {
        await page.goto(url);
        await page.locator('#loginOverlay.visible').waitFor();
        const ring = await ringOf();
        expect(ring, 'premise: the token resolves to a ring').not.toBe('none');
        await page.locator('#loginPassword').focus();
        expect(await page.locator('#loginPassword').evaluate(el => getComputedStyle(el).boxShadow), `${url}: the focused password field`).toBe(ring);
    }
    // The search box, on a page whose own stylesheet styles no field — the case that had no ring to borrow.
    await page.goto('/settings.html');
    await page.locator('#loginGradeTrigger').waitFor();
    await page.locator('#loginGrade').selectOption('CEA');
    await page.locator('#loginNameTrigger').click();
    const search = page.locator('.picker-sheet .picker-search-input');
    await expect(search, 'premise: the CEA list is long enough to offer a filter').toBeVisible();
    // Re-focused on every look (sign-in check, 11 Nov 2026): a lightbox moves focus into itself one frame
    // after it opens (overlay.js), and on a loaded WebKit runner that landed AFTER this focus once,
    // leaving the box unfocused. A box that never wears the ring still fails.
    const ring = await ringOf();
    await expect.poll(async () => { await search.focus(); return search.evaluate(el => getComputedStyle(el).boxShadow); },
        { message: 'the picker\'s focused search box' }).toBe(ring);
});

// A SHORT LAPTOP WINDOW SHOWS THE WAY IN (desktop audit, Nov 2026)
// A laptop's browser window is ~600–650px tall, and the Pay Calculator's card — explanation and all —
// was 894px, so "Sign in →" sat under the fold with nothing to say the form went on; the Calendar's
// front door hid its way to the staff PIN (retired 23 Nov 2026) the same way. On a wide, short window the card drops its
// logo and tightens (shared-login.css → "A SHORT DESKTOP WINDOW"). Measured on screen, unscrolled, at both
// ends of that range — and a tall window keeps the logo, so the rule cannot quietly widen.
test('on a short laptop window the sign-in button is on screen, on the Calendar\'s front door too', async ({ page }) => {
    for (const [width, height] of [[1366, 650], [1280, 600]]) {
        await page.setViewportSize({ width, height });
        // Pay's door is Satin's since 2.8, and the longest: on a touch screen at 1280×600 its
        // phone-sized gaps put "Sign in →" 4px under the fold until v29.35 tightened them on a short, wide window
        // (shared-login.css). Held on both pointers again.
        // ONE CARD, ONE SIZE OF WORDS: a page builds its menu after sign-in, and a computer's sizes waited for the menu (27 Dec 2026).
        const words = () => page.locator('#loginCard').evaluate(card => ['#loginSubmit', 'label[for="loginPassword"]'].map(s => getComputedStyle(/** @type {Element} */ (card.querySelector(s))).fontSize).join());
        /** @type {string[]} */ const sizes = [];
        for (const url of ['/admin.html', '/paycalc.html']) {
            await page.goto(url);
            await page.locator('#loginOverlay.visible').waitFor();
            sizes.push(await words());
            await expect(page.locator('#loginSubmit'), `${url} at ${width}×${height}: "Sign in →" is under the fold`).toBeInViewport({ ratio: 1 });
        }
        // On the Pay card the explanation still leads, in the page and on screen: it is read before
        // the fields it explains, and tightening the card must not have moved it.
        expect(await page.evaluate(() => {
            const about = /** @type {HTMLElement} */ (document.getElementById('loginAbout'));
            const grade = /** @type {HTMLElement} */ (document.getElementById('loginGrade'));
            return about.getBoundingClientRect().bottom <= grade.getBoundingClientRect().top
                && !!(about.compareDocumentPosition(grade) & Node.DOCUMENT_POSITION_FOLLOWING);
        }), 'the explanation comes before the fields, in the page and on screen').toBe(true);

        await page.goto('/');
        await expect(page.locator('#calendarLock #loginCard')).toBeVisible();
        const calendars = await words();
        expect(sizes, `${width}×${height}: a page's sign-in card is sized as the Calendar's`).toEqual([calendars, calendars]);
        await expect(page.locator('#loginSubmit'), `the Calendar's front door at ${width}×${height}: "Sign in →" is under the fold`)
            .toBeInViewport({ ratio: 1 });
    }
    // A window with room: the Calendar's front door is Satin's since its move (2.11), as every card page's has been since
    // Admin's (2.9), and opens on the page's own tile, with no card logo, short or tall.
    await page.setViewportSize({ width: 1366, height: 1000 });
    await page.goto('/');
    await expect(page.locator('#calendarLock #loginCard')).toBeVisible();
    await expect(page.locator('#calendarLock .sp-ptile'), 'the door opens on the Calendar\'s tile').toBeVisible();
    await expect(page.locator('#loginCard img'), 'and draws no card logo').toBeHidden();
});

// The INDETERMINATE password write (v18.97, external review)
// The defect: Promise.race stops WAITING but does not CANCEL, so a slow updatePassword could land a
// second after the overlay had said "Couldn't connect". The member then believes their old password
// still works — during a COMPULSORY migration, which is a lockout. The unit tests cover
// settleOrTimeout's shape; these cover what the member actually SEES, which is where the v18.92
// escape-hatch bug hid (a CSS rule made it visible from the start, invisible to code reading).
//
// SAVE_TIMEOUT_MS is 8s, so these deliberately wait it out rather than mock the clock — the point is
// the real path.
test('forced overlay: a write that outlives its deadline is reported as UNCONFIRMED, not failed', async ({ page }) => {
    test.setTimeout(45_000);
    await forcePasswordSet(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await page.locator('#pwForceOverlay.visible').waitFor({ timeout: 8000 });

    await page.locator('#pwfNew').fill('a-real-password-1');
    await page.locator('#pwfConfirm').fill('a-real-password-1');
    await page.locator('#pwfSave').click();

    const err = page.locator('#pwfError');
    await expect(err).toContainText('couldn’t confirm', { timeout: 15_000 });
    // The exact instruction that makes this safe under BOTH outcomes.
    await expect(err).toContainText('Remember the new password you just entered: try it first the next time you sign in, and your old one if it doesn’t work.');
    await expect(err).toBeVisible();
    // It must NOT claim failure — that is the whole defect.
    await expect(err).not.toContainText('Couldn’t connect');
    // No racing second write: a retry would re-authenticate with a password the late write may have
    // already replaced.
    await expect(page.locator('#pwfSave')).toBeDisabled();
    await expect(page.locator('#pwfSave')).toHaveText('Still saving…');
    // And a compulsory overlay must never hold someone on an outcome nobody can resolve.
    await expect(page.locator('#pwfEscape')).toBeVisible();
});

// The boxes are held while the change is out, as Settings' card holds them (a slow-save audit, 14 Dec 2026): on
// success the password manager files what the boxes hold, so a correction typed meanwhile would be filed as a
// password the account never had. Held through an unconfirmed outcome too; a late FAILURE gives them back.
test('forced overlay: the password boxes cannot change while the change is out, and a late failure gives them back', async ({ page }) => {
    test.setTimeout(45_000);
    await forcePasswordSet(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await page.locator('#pwForceOverlay.visible').waitFor({ timeout: 8000 });
    await page.locator('#pwfNew').fill('a-real-password-1');
    await page.locator('#pwfConfirm').fill('a-real-password-1');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfSave')).not.toHaveText('Set password →');
    await page.locator('#pwfNew').click();
    await page.keyboard.type('X');
    await expect(page.locator('#pwfNew')).toHaveValue('a-real-password-1');
    await expect(page.locator('#pwfError')).toContainText('couldn’t confirm', { timeout: 15_000 });
    await expect(page.locator('#pwfConfirm'), 'still held while the outcome is unknown').toHaveJSProperty('readOnly', true);
    await page.evaluate(() => window.__E2E_releasePasswordWrite(false));
    await expect(page.locator('#pwfError')).toHaveText('Your password wasn’t updated — try again shortly.');
    await expect(page.locator('#pwfNew')).toHaveJSProperty('readOnly', false);
});

test('forced overlay: a LATE SUCCESS finishes the flow instead of stranding the member', async ({ page }) => {
    test.setTimeout(45_000);
    await forcePasswordSet(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await page.locator('#pwForceOverlay.visible').waitFor({ timeout: 8000 });

    await page.locator('#pwfNew').fill('a-real-password-1');
    await page.locator('#pwfConfirm').fill('a-real-password-1');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfError')).toContainText('couldn’t confirm', { timeout: 15_000 });

    // The write lands after all. The overlay must close — the compel IS satisfied — rather than
    // leaving a member staring at an unresolved state for a password that now works.
    await page.evaluate(() => window.__E2E_releasePasswordWrite(true));
    await expect(page.locator('#pwForceOverlay')).toBeHidden({ timeout: 10_000 });
});

test('forced overlay: a LATE FAILURE re-enables retry with the real error', async ({ page }) => {
    test.setTimeout(45_000);
    await forcePasswordSet(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await page.locator('#pwForceOverlay.visible').waitFor({ timeout: 8000 });

    await page.locator('#pwfNew').fill('a-real-password-1');
    await page.locator('#pwfConfirm').fill('a-real-password-1');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfError')).toContainText('couldn’t confirm', { timeout: 15_000 });

    // It genuinely failed. NOW a retry is safe, so the button must come back.
    await page.evaluate(() => window.__E2E_releasePasswordWrite(false));
    await expect(page.locator('#pwfError')).toContainText('wasn’t updated', { timeout: 10_000 });
    await expect(page.locator('#pwfSave')).toBeEnabled();
    await expect(page.locator('#pwfSave')).toHaveText('Set password →');
});

// THE SIGN-IN CASCADE THROUGH THE APP'S OWN PICKER (v23.49)
// The last native `<select>` a member could meet, and the one the module was built for: the same
// ~50-name roster the Calendar stopped handing to Android's full-bleed sheet at v23.33. What is
// tested here is only what the ENHANCEMENT can break, and every case is a thing the unit guards
// cannot see — they read source, and these are about what a rendered page does.
//
// The two selects stay as value holders, so every existing assertion in this file still drives
// them with `selectOption` and still passes. That is the point of the pattern, not an accident.
test.describe('sign-in pickers', () => {
    const face = (/** @type {any} */ p, /** @type {string} */ id) =>
        p.locator(`#${id}Trigger .fieldpick-face`);

    test('the grade trigger names the grade, and the name trigger repopulates behind it', async ({ page }) => {
        await page.goto('/settings.html');
        await page.locator('#loginGradeTrigger').waitFor();

        // Before anything is chosen the name control is inert — there is nothing to pick yet.
        await expect(page.locator('#loginNameTrigger')).toBeDisabled();

        await page.locator('#loginGrade').selectOption({ index: 1 });
        const grade = await page.locator('#loginGrade').inputValue();
        // The FACE, not the button: the trigger also carries a hidden widest-option sizer, so
        // asserting on the button reads the label twice.
        await expect(face(page, 'loginGrade')).toHaveText(grade);

        // Choosing a grade rebuilds the name list and enables it. `enhanceSelect` repaints from a
        // MutationObserver on childList + the disabled attribute, which is exactly what this does.
        await expect(page.locator('#loginNameTrigger')).toBeEnabled();
        const names = await page.locator('#loginName option').count();
        expect(names, 'the name list should have been repopulated for the chosen grade').toBeGreaterThan(1);
    });

    test('a restored grade shows on the trigger, not just in the select', async ({ page }) => {
        // The v23.42 defect, on the surface that would have re-introduced it: the grade is restored
        // in CODE from localStorage, which mutates no attribute and fires no event. Without the
        // explicit `input` dispatch the select holds the grade while the trigger still says
        // "Select grade" — and the member is looking at the trigger.
        //
        // The key is SEEDED rather than earned by picking a grade: `myb_login_grade` is written on
        // SUBMIT, not on change, so a pick-then-reload never restores anything and would have tested
        // nothing. Seeding drives the restore path directly, which is the path under test.
        await page.addInitScript(() => {
            try { localStorage.setItem('myb_login_grade', 'CEA'); } catch { /* private mode */ }
        });
        await page.goto('/settings.html');
        await page.locator('#loginGradeTrigger').waitFor();
        await expect(page.locator('#loginGrade')).toHaveValue('CEA');
        await expect(face(page, 'loginGrade')).toHaveText('CEA');
        // …and the name list behind it was populated for that grade, not left on the placeholder.
        await expect(page.locator('#loginNameTrigger')).toBeEnabled();
    });

    test('focus lands on the visible trigger, never on the 1px native select', async ({ page }) => {
        // `.focus()` on a native select (1px, aria-hidden) puts the caret nowhere and keyboard sign-in dies. On every page with a
        // loading sheet, read ONCE: a card Safari had not laid out refused the focus for good (login-overlay.js → focusOnceDrawn).
        const focused = () => page.evaluate(() => document.activeElement?.id || '');
        for (const { file, url } of APP_PAGES.filter(p => p.file !== 'index.html')) {
            await page.goto(url);
            await page.locator('#loginGradeTrigger').waitFor();
            expect(await focused(), `${file}: where the keyboard starts`).toBe('loginGradeTrigger');
        }
        await page.locator('#loginGrade').selectOption({ index: 1 });
        await expect.poll(focused, { timeout: 3000 }).toBe('loginNameTrigger');
    });

    test.describe('on a touch screen', () => {
        test.use({ hasTouch: true });
        // A thumb's 44px: at 375px the pickers and the password measured 40px and the reset link 42px.
        test('the card\'s controls are each a 44px target', async ({ page }) => {
            await page.setViewportSize({ width: 375, height: 740 });
            await page.goto('/settings.html');
            await page.locator('#loginGradeTrigger').waitFor();
            for (const sel of ['#loginGradeTrigger', '#loginNameTrigger', '#loginPassword', '.login-reset-request']) {
                const h = await page.locator(sel).evaluate((el) => el.getBoundingClientRect().height);
                expect(h, `${sel} is ${h}px tall`).toBeGreaterThanOrEqual(44);
            }
        });
    });

    // THE TRAP'S ENDS ARE REAL TAB STOPS (shared-ui-1). It counted the hidden username field — there
    // for the password manager, `tabindex="-1"` — as its FIRST stop, so Shift+Tab from Grade walked out
    // to the page behind the card, and Tab from the last control landed on a field nobody can see.
    test('Tab and Shift+Tab wrap inside the card, between its first and last real controls', async ({ page }) => {
        await page.goto('/settings.html');
        await page.locator('#loginGradeTrigger').waitFor();
        await expect(page.locator('#loginGradeTrigger')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('#loginOverlay .login-back'), 'Shift+Tab from the first control wraps to the last').toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('#loginGradeTrigger'), 'and Tab from the last wraps to the first').toBeFocused();
    });

    // The field's own label is a tap target. It named the hidden select, so a tap focused a control
    // nobody can see (and on iOS opened the native wheel the sheet replaces). It names the trigger.
    test('tapping the field label opens the sheet, not the hidden select', async ({ page }) => {
        await page.goto('/settings.html');
        await page.locator('#loginGradeTrigger').waitFor();
        await expect(page.locator('label[for="loginGrade"]')).toHaveCount(0);
        await page.locator('label[for="loginGradeTrigger"]').click();
        await expect(page.locator('.picker-sheet-overlay.open')).toBeVisible();
        expect(await page.evaluate(() => document.activeElement?.id)).not.toBe('loginGrade');
    });

    test('the sheet opens from the trigger and picking a row signs the member in', async ({ page }) => {
        // The whole point, end to end: no native popup, and the value the sheet writes is the value
        // the sign-in path reads.
        await page.goto('/settings.html');
        await page.locator('#loginGradeTrigger').waitFor();
        await page.locator('#loginGrade').selectOption({ index: 1 });
        await page.locator('#loginNameTrigger').click();

        const sheet = page.locator('.picker-sheet-overlay.open');
        await expect(sheet).toBeVisible();
        // Wait for the ENTRY SPRING to finish before clicking a row. `createLightbox` rests the
        // panel at scale(0.88) and animates it to 1, so a click issued the instant the overlay is
        // "visible" races a moving target and Playwright's stability check never catches a clean
        // frame. Measured: one overlay, 26 rows, settled by ~300ms — the sheet is well-behaved, the
        // test was just early. Asserting the transform has landed is the honest wait.
        await expect
            .poll(async () => sheet.locator('.lb-content').evaluate(
                el => getComputedStyle(el).transform), { timeout: 5000 })
            .toBe('matrix(1, 0, 0, 1, 0, 0)');
        // NOT `.first()` — that is the empty placeholder row, which carries `is-current` and writes
        // no value. A real name is what the sign-in path reads.
        const row = sheet.locator('.picker-opt:not(.is-current)').first();
        const picked = (await row.innerText()).trim();
        await row.click();

        await expect(sheet).toBeHidden();
        await expect(face(page, 'loginName')).toHaveText(picked);
        await expect(page.locator('#loginName')).toHaveValue(picked);
        // …and the sign-in is made as the person picked: the title's claim, which nothing here asked until the test
        // audit (22 Dec 2026) — with the card signing in as the next name in the list, this still passed.
        await page.locator('#loginPassword').fill('a-password-of-my-own-7');
        await page.locator('#loginSubmit').click();
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E?.signIns?.[0] ?? null),
            { message: 'the sign-in was not made as the name picked in the sheet' })
            .toEqual({ email: nameToEmail(picked), password: 'a-password-of-my-own-7' });
        await expect(page.locator('#loginOverlay'), 'and it lets them in').toHaveCount(0);
    });

    // ESCAPE IN THE SHEET CLOSES THE SHEET. IT DOES NOT LEAVE THE PAGE
    // The MODAL sign-in hand-rolls its own keydown handler — it is not a `createLightbox` overlay —
    // so it never got the v19.53 `_isTopOverlay` guard that stops a buried overlay answering the
    // keyboard. Its Escape branch NAVIGATES: `window.location.href = './'`. Two overlays, one key,
    // and the buried one's answer is to leave the page a member is halfway through signing in on.
    //
    // It is safe, and MEASURING why turned up more than reading it did. The shipped reason is the
    // clean one: the listener is bound to `overlay`, and the sheet mounts on `document.body`
    // OUTSIDE it, so a keypress in the sheet never reaches the login card's handler at all.
    //
    // The obvious mutation — rebind to `document`, the shape every other overlay uses — was run,
    // and THIS TEST STILL PASSED. The mutation was live and effective: a control with no sheet
    // open navigated to `/` as expected, and instrumenting the branch showed it firing and setting
    // `location.href` with the sheet open too. The navigation is simply cancelled, in the same
    // task, by the `history.back()` that the sheet's own close performs. So the outcome is
    // protected TWICE, once by design and once by accident, and nobody should lean on the second.
    //
    // What that means for this test: it pins the OUTCOME a member experiences, which is the thing
    // worth pinning, and it does NOT guard the binding — one mutation of that binding survives it.
    // The binding's reasoning belongs beside the handler in `login-overlay.js`, not here.
    test('Escape inside the picker sheet closes it and stays on the page', async ({ page }) => {
        await page.goto('/settings.html');
        await page.locator('#loginGradeTrigger').waitFor();
        await page.locator('#loginGradeTrigger').click();

        const sheet = page.locator('.picker-sheet-overlay.open');
        await expect(sheet).toBeVisible();
        await page.keyboard.press('Escape');

        await expect(sheet).toBeHidden();
        // Still here — not bounced to the calendar by the login card's own Escape branch.
        await expect(page).toHaveURL(/settings\.html/);
        await expect(page.locator('#loginCard')).toBeVisible();
    });
});

// BACK AFTER A SIGN-OUT RELOADS THE PAGE, ON EVERY PAGE (test audit, 7 Nov 2026)
// page-contract-parity checks that every coordinator CALLS page-session's back/forward-cache guard —
// by spelling. Wrapping the call in a condition that is never true kept that check, and every lane,
// green. A page the browser restores after a sign-out would then show the last member's roster, pay
// or leave to whoever picks the device up next. The browser announces that restore with a `pageshow`
// whose `persisted` is true, and that is the event sent here; whether headless Chromium would really
// have cached the page is a different question, and not this test's.
// The pages come from the one list (the Links Selector was missing while they were written out here); a page with no row
// below fails its own test.
/** What says each page has drawn, and anything it needs first. @type {Record<string, [string, (() => void)?]>} */
const DRAWN = {
    // A returning member's grid waits for their Firebase identity, which the stub has only on request.
    'index.html': ['.calendar-day', () => { /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { authUser: true }); }],
    'admin.html': ['.day-row'],
    'operations.html': ['#huddleUploadCard'],
    'paycalc.html': ['#settingsCard', () => localStorage.setItem('myb_pc_ns_migrated', '1')],
    'settings.html': ['#contactToggleHeader'],
    'newlink.html': ['[data-persona="all"]'],
    'links-selector.html': ['.calendar-day'],
};
for (const { file: name, url } of APP_PAGES) {
    test(`Back to ${name} after a sign-out reloads the page instead of showing it`, async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await seedMember(page, 'G. Miller');
        expect(DRAWN[name], `say above what shows that ${name} has drawn`).toBeDefined();
        const [ready, init] = DRAWN[name];
        if (init) await page.addInitScript(init);
        await page.goto(url);
        await expect(page.locator(ready).first()).toBeAttached();
        const reloaded = page.waitForEvent('framenavigated', { predicate: f => f === page.mainFrame(), timeout: 5_000 })
            .then(() => true, () => false);
        await page.evaluate(() => {
            localStorage.removeItem('myb_admin_session');          // signed out on another page since
            window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
        }).catch(() => {});                                       // the reload may land first
        expect(await reloaded, `${name} was restored for the next person instead of reloading`).toBe(true);
    });
}

// THE "OTHER STAFF" GRADE (owner, 23 Nov 2026)
// A login with no roster and no manager or admin rights, shown the Calendar and their own Settings (Trains was a third
// page until it was retired, 20 Dec 2026; its websites are now in the menu, open to everybody).
// The person is INVENTED and served into the real roster module (fixtures.js → withOtherStaff).
test.describe('an Other Staff login — the Calendar and Settings, under their own name', () => {
    const NAME = 'Q. Example';
    /** The session AND the Firebase identity behind it (the Calendar asks for both), with no calendar picked on
     *  this device — `seedMemberSession` also saves the login's own name as the pick, which no real device holds
     *  for a name the picker never lists. @param {import('@playwright/test').Page} page @param {string} name */
    const seedOtherStaffSession = async (page, name) => {
        await seedMemberSession(page, name);
        await page.addInitScript(() => localStorage.removeItem('myb_roster_selected_member'));   // later init scripts run last
    };

    test('the drawer offers Calendar and Settings, and no Admin or Pay; the Calendar asks for a name', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await withOtherStaff(page, NAME);
        await seedOtherStaffSession(page, NAME);
        await page.goto('/');
        // They have no roster of their own, so the Calendar asks whose to show (owner decision) — never the
        // default member's roster and leave, as though they were theirs.
        await expect(page.locator('.first-run-prompt')).toBeVisible();
        // In words for a login whose name is not in the list (5 Dec 2026): never "Choose your name".
        await expect(page.locator('.first-run-prompt h2')).toHaveText('Choose whose roster to see');
        await expect(page.locator('.calendar-grid')).toHaveCount(0);
        await expect(page.locator('#teamMemberSelect')).toHaveValue('');
        const asks = await page.title();   // Team View puts its week in the browser's tab, and the prompt has no month
        await page.locator('#teamViewBtn').click();
        await expect(page).toHaveTitle(/^Team week /);
        await page.locator('#teamViewBtn').click();
        await expect(page).toHaveTitle(asks);
        await page.locator('#alBtn').click();
        await expect(page.locator('#alLightboxContent')).toContainText('Choose a name first to see that person’s leave.');
        await page.keyboard.press('Escape');
        await expect(page.locator('#alLightbox')).not.toHaveClass(/open/);
        // The Calendar's own Admin and Pay buttons STAY for this login (owner, 26 Nov 2026), and each page says why it is
        // not for them, as a manager is told on Pay — the drawer alone leaves the two pills out. Hiding them was tried and undone.
        await expect(page.locator('#adminBtn')).toBeVisible();
        await expect(page.locator('#payBtn')).toBeVisible();
        await openMenu(page);   // on a computer the Calendar's menu is Satin's rail, always open (2.11)
        await expect(page.locator('.nav-panel-pill--calendar')).toBeVisible();
        await expect(page.locator('.nav-panel-pill--settings')).toBeVisible();
        await expect(page.locator('.nav-panel-pill--admin')).toHaveCount(0);
        await expect(page.locator('.nav-panel-pill--pay')).toHaveCount(0);
        await expect(page.locator('.nav-panel-pill--operations')).toHaveCount(0);
        // The Travel websites are for anyone at the station: nothing gates the row that opens them (owner, 20 and 21 Dec 2026).
        await expect(page.locator('#navTravelSites button.nav-panel-link--travel')).toHaveCount(1);
        expect(errors).toEqual([]);
    });

    // Admin SAYS why it is not for them, as the Pay Calculator does (owner, 24 Nov 2026): it used to send them back to
    // the Calendar with nothing said, and the Calendar's 📝 Admin button and "Record leave" both land there.
    test('Admin and the Pay Calculator each say why they are not for them; Operations goes to Admin', async ({ page }) => {
        await withOtherStaff(page, NAME);
        await seedSession(page, NAME);
        await page.goto('/admin.html#book-annual-leave');
        await expect(page.locator('#adminRoleCard')).toBeVisible();
        await expect(page.locator('#adminRoleCard .role-card-title')).toHaveText('Admin is for staff on the roster');
        await expect(page.locator('#adminRoleCard .role-card-why')).toContainText('ask your manager');
        // …and the page still starts its session (review of v26.72): the early return skipped resolveSession, so the
        // visit was never counted and the Error Log never started. The visit count is the write a test can see.
        await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
            .some((/** @type {any} */ w) => String(w.path).startsWith('analytics/'))), 'the visit is counted').toBe(true);
        await expect(page).toHaveURL(/admin\.html/);
        for (const hidden of ['#change-shift', '#book-annual-leave', '#record-sick-days', '#overridesCard']) {
            await expect(page.locator(hidden), `${hidden} shows behind the card`).toBeHidden();
        }
        // The ☰, or on a computer Satin's rail (Admin's only design since 2.9), always open.
        await expect(page.locator('#navMenuBtn, body.sp-rail #navPanel').filter({ visible: true }), 'the drawer is the way out').toHaveCount(1);
        // Operations sends this login to Admin's card, which says why (owner, 26 Nov 2026): a message, never a
        // silent hop back to the Calendar.
        await page.goto('/operations.html');
        await expect(page.locator('#adminRoleCard')).toBeVisible();
        await page.goto('/paycalc.html');
        await expect(page.locator('#unsupportedGradeTitle')).toHaveText('The Pay Calculator is for CEAs and CESs');
    });

    // …AND THE SAME WHEN THE LOGIN IS MADE ON ADMIN'S OWN SIGN-IN CARD (24-hour review, 25 Nov 2026). The gate ran
    // signed OUT, and the card's sign-in went straight to the page: the whole of Admin, leave and absence cards
    // included, for a login that has no roster to record leave against.
    test('an Other Staff login made on Admin\'s own sign-in card gets the role card, not the page', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await withOtherStaff(page, NAME);
        await page.goto('/admin.html');
        await signInThroughOverlay(page, NAME);
        await expect(page.locator('#adminRoleCard')).toBeVisible();
        await expect(page.locator('#adminRoleCard .role-card-title')).toHaveText('Admin is for staff on the roster');
        await expect(page.locator('#loginOverlay'), 'the sign-in card is taken down').toBeHidden();
        for (const hidden of ['#change-shift', '#book-annual-leave', '#record-sick-days', '#overridesCard']) {
            await expect(page.locator(hidden), `${hidden} shows behind the card`).toBeHidden();
        }
        // The ☰, or on a computer Satin's rail (Admin's only design since 2.9), always open.
        await expect(page.locator('#navMenuBtn, body.sp-rail #navPanel').filter({ visible: true }), 'the drawer is the way out').toHaveCount(1);
        expect(errors).toEqual([]);
    });

    // A colleague MOVED to Other Staff keeps their earlier grade in `roleHistory`, which the pay audience counts
    // (by the role at the time) — so the Pay Calculator priced their CEA payslips while the page policy refused the
    // page and the drawer hid Pay (review, 24 Nov 2026). The policy decides (pay-audience.js), on the real page.
    test('a colleague moved to Other Staff from a priced grade is refused the Pay Calculator too', async ({ page }) => {
        await withOtherStaff(page, NAME, "roleHistory: [{ role: 'CEA', until: new Date(2026, 9, 1) }]");
        await seedSession(page, NAME);
        await page.goto('/paycalc.html');
        await expect(page.locator('#unsupportedGradeTitle')).toHaveText('The Pay Calculator is for CEAs and CESs');
        await expect(page.locator('#netDisplay')).toBeHidden();
    });

    // The Calendar's buttons are the way a colleague meets these pages, so the journey is pinned from them (owner, 26 Nov 2026).
    test('the Calendar\'s 📝 Admin, 💷 Pay and "Record leave" each lead to the card that says why', async ({ page }) => {
        const errors = collectFatalErrors(page);
        await withOtherStaff(page, NAME);
        await seedOtherStaffSession(page, NAME);
        await page.goto('/');
        await expect(page.locator('.first-run-prompt')).toBeVisible();
        await page.locator('#payBtn').click();
        await expect(page.locator('#unsupportedGradeTitle')).toHaveText('The Pay Calculator is for CEAs and CESs');
        await page.goBack();
        await expect(page.locator('.first-run-prompt')).toBeVisible();
        // THE PAGE AS IT SETTLED, each time (test audit, 22 Dec 2026). Admin's card is in the page's own HTML, hidden,
        // with these words already in it, and `toHaveText` reads a hidden element; a click, unlike `goto`, does not
        // wait for the page it opens, and asked whether the card was VISIBLE it was answered from a page still
        // loading, where nothing had hidden the card yet. Either way, with the Other Staff refusal taken out of
        // auth-policy.js, Admin opened in full for this login and both legs still passed. `auth-ready` is the page
        // saying it has decided, whichever way (admin-app.js).
        const refusedByAdmin = async () => {
            await expect(page.locator('body')).toHaveClass(/\bauth-ready\b/);
            await expect(page.locator('#adminRoleCard')).toBeVisible();
            await expect(page.locator('#adminRoleCard .role-card-title')).toHaveText('Admin is for staff on the roster');
            await expect(page.locator('#book-annual-leave'), 'the leave card shows behind the refusal').toBeHidden();
        };
        await page.locator('#adminBtn').click();
        await refusedByAdmin();
        await page.goBack();
        await expect(page.locator('.first-run-prompt')).toBeVisible();
        await page.locator('#alBtn').click();
        await expect(page.locator('#alLightbox')).toHaveClass(/open/);
        await page.locator('#alLightboxContent .al-lb-link', { hasText: 'Record leave' }).click();
        await refusedByAdmin();
        expect(errors).toEqual([]);
    });

    test('New link says it is for the CEA roster, in the app\'s refusal card', async ({ page }) => {
        await withOtherStaff(page, NAME);
        await seedSession(page, NAME);
        await page.goto('/newlink.html');
        await expect(page.locator('.role-card-title')).toHaveText('The new link is for the CEA roster');
        await expect(page.locator('.role-card-back')).toHaveAttribute('href', './');
    });

    test('Settings opens for them', async ({ page }) => {
        await withOtherStaff(page, NAME);
        await seedSession(page, NAME);
        await page.goto('/settings.html');
        await expect(page.locator('#settingsSummary')).toBeVisible();   // the page, not a refusal (no burger on a computer in Satin)
        await expect(page).toHaveURL(/settings\.html/);
    });
});

// OPERATIONS IS THE ADMIN'S (test audit, 22 Dec 2026)
// `PAGE_POLICIES` gives it a role (auth-policy.js), and anybody else who is signed in is sent to Admin
// (operations-app.js → `refuse`). The only signed-in person a browser test had turned away from
// it was an Other Staff login, and that login is refused by a different line (its grade, before any role is
// asked): with the role taken off the page's policy, an ordinary member and a manager were each shown the page and
// every test here that opens it stayed green. Both seats are invented and served into the real roster (fixtures.js); a
// manager is named in CONFIG.MANAGER_NAMES, which is all that makes one here. The admin staying put is "B1 + sign-in
// OK", above.
for (const [who, row] of /** @type {Array<[string, Record<string, unknown>]>} */ ([
    ['an ordinary member', { name: 'S. Siexample', currentWeek: 17 }],
    ['a manager', { name: 'M. Maexample', role: 'Management', hidden: true, managerOnly: true }],
])) {
    test(`${who} who opens Operations is sent to Admin, which opens for them`, async ({ page }) => {
        const name = await withInventedMember(page, row);
        if (row.managerOnly) await withManagers(page, [name]);
        await seedSession(page, name);
        await page.goto('/operations.html');
        await expect(page, `Operations opened for ${who}`).toHaveURL(/\/admin\.html$/);
        await expect(page.locator('body.auth-ready'), 'Admin opens for them').toBeVisible();
        await expect(page.locator('#adminRoleCard'), 'as their own page, not a refusal').toBeHidden();
        await expect(page.locator('#huddleUploadCard'), 'nothing of Operations is on the page').toHaveCount(0);
    });
}

// An ORDINARY open asks too (owner, 26 Nov 2026)
// The installed app no longer signs anybody out, so a member still on the surname would never meet a
// sign-in again. The set-password step therefore asks when an already-signed-in member opens a page —
// and, since that sign-in may be weeks old, shows the current-password box from the start.
test('forced overlay: an ordinary open of a member still on the surname asks, with the current password up front', async ({ page }) => {
    await forcePasswordSet(page);
    await seedMemberSession(page, 'G. Miller');   // signed in already: no sign-in marker, no sign-in card
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUserEmail: 'g.miller@myb-roster.local' }; });
    await page.goto('/settings.html');
    await expect(page.locator('#pwForceOverlay.visible')).toBeVisible({ timeout: 8000 });
    await expect(page.locator('#loginOverlay.visible')).toHaveCount(0);
    await expect(page.locator('#pwfCurrentWrap'), 'weeks after a sign-in Firebase wants the current password: ask for it at once').toBeVisible();
});

test('forced overlay: an ordinary open does not ask once this device has seen the member\'s own password', async ({ page }) => {
    await forcePasswordSet(page);
    await withInventedMember(page, { name: NOT_THE_ADMIN, currentWeek: 17 });
    await seedMemberSession(page, NOT_THE_ADMIN);
    await page.addInitScript((name) => {
        localStorage.setItem(`myb_pw_own_known_${name}`, '1');
        window.__E2E = { ...(window.__E2E || {}), authUserEmail: 's.siexample@myb-roster.local' };
    }, NOT_THE_ADMIN);
    await page.goto('/settings.html');
    // Not a pause and a look (it slept 1.5 seconds, which a loaded runner can outlast): once the session step has run,
    // an overlay that was coming is on the page (`sessionStepRan`).
    await sessionStepRan(page);
    await expect(page.locator('#pwForceOverlay')).toHaveCount(0);
});

// A PASSWORD BEING TYPED IS NEVER THROWN AWAY BY THE SIGNAL COMING BACK (an outside review, 12 Dec 2026). A write page whose
// held session got no answer shows its sign-in with "Can't connect right now", and reloads once the browser is online again
// (page-session.js → holdForLateIdentity) — but never over a password being typed. The guard looked for
// `input[type="password"]`, and Show turns the box into a text box, so a password typed in plain sight was lost. Both
// states, hidden and shown, must survive the `online`.
for (const shown of [false, true]) {
    test(`a write page's no-connection sign-in keeps a half-typed password when the signal returns (password ${shown ? 'shown' : 'hidden'})`, async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => { window.__E2E = Object.assign(window.__E2E || {}, { failSignIn: true, failSignInCode: 'auth/network-request-failed' }); });
        await page.goto('/settings.html');
        await expect(page.locator('#loginPassword')).toBeVisible({ timeout: 20_000 });
        await expect(page.locator('#loginOverlay'), 'premise: the no-connection sign-in').toContainText('Can’t connect right now');
        await page.evaluate(() => { /** @type {any} */ (window).__samePage = true; });
        await page.locator('#loginPassword').fill('mil');
        if (shown) {
            await page.locator('#loginPwToggle').click();
            await expect(page.locator('#loginPassword'), 'premise: Show made it a text box').toHaveAttribute('type', 'text');
        }
        await page.evaluate(() => window.dispatchEvent(new Event('online')));
        await page.waitForTimeout(1500);   // a reload, had one been made, lands well within this
        expect(await page.evaluate(() => /** @type {any} */ (window).__samePage === true), 'the page reloaded under the password').toBe(true);
        await expect(page.locator('#loginPassword')).toHaveValue('mil');
    });
}

// THE SIGN-IN AUDIT, 21 Dec 2026
// Each of these was seen in a browser before it was fixed; the rule itself is argued beside the code named.
test.describe('sign-in audit: nobody is told something untrue, or loses what they typed', () => {
    /** Google's sign-in, answering every probe as given. @param {import('@playwright/test').Page} page @param {string} message */
    const googleSays = (page, message) => page.route('https://identitytoolkit.googleapis.com/**', r =>
        r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { message } }) }));

    // unsaved-work.js → `signInUnderWay`, asked by every update reload in sw-register.js.
    for (const path of ['/settings.html', '/admin.html', '/paycalc.html']) {
        test(`a new release does not reload ${path} under a password being typed`, async ({ page }) => {
            await page.addInitScript(() => {
                const sw = Object.assign(new EventTarget(), { controller: {}, ready: new Promise(() => {}), getRegistration: async () => ({}),
                    register: async () => ({ addEventListener() {}, update: async () => {}, waiting: null, installing: null }) });
                Object.defineProperty(Navigator.prototype, 'serviceWorker', { configurable: true, get: () => sw });
            });
            await page.goto(path);
            await signInThroughOverlay(page, 'G. Miller', { submit: false });
            await page.evaluate(() => { /** @type {any} */ (window).__same = true; navigator.serviceWorker.dispatchEvent(new Event('controllerchange')); });
            // The reload, where there is one, is immediate; the control below shows the same event does reload an idle card.
            await page.waitForTimeout(600);
            expect(await page.evaluate(() => /** @type {any} */ (window).__same)).toBe(true);
            await expect(page.locator('#loginPassword')).toHaveValue('miller');
            await page.locator('#loginPassword').fill('');
            const reloaded = page.waitForEvent('load');
            await page.evaluate(() => {
                Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
                document.dispatchEvent(new Event('visibilitychange'));
            });
            await reloaded;   // CONTROL: the held update still arrives once nothing is typed
        });
    }

    // page-session.js → `holdForLateIdentity`, whose words come from `heldLockReason`, as the Calendar's do.
    test('Settings, rate-limited with a full signal, does not blame the signal', async ({ page }) => {
        await googleSays(page, 'TOO_MANY_ATTEMPTS_TRY_LATER : x');
        await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { failSignIn: true }; });
        await seedSession(page, 'G. Miller');
        await page.goto('/settings.html');
        await expect(page.locator('#loginNotice')).toHaveText('This device needs to sign you in again. You’ll only need your password.', { timeout: 20_000 });
        await expect(page.locator('#loginAlternative')).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'a rate limit is not a sign-out').not.toBeNull();
    });

    // silent-sign-in.js → `planSilentAttempt`.
    test('Settings opened with no signal keeps the session, though this device has nothing it could try', async ({ page }) => {
        await page.addInitScript(() => {
            /** @type {any} */ (window).__E2E = { failSignIn: true };
            Object.defineProperty(Navigator.prototype, 'onLine', { configurable: true, get: () => false });
            localStorage.setItem('myb_auth_nodefault_G. Miller', String(Date.now() - 60_000));   // refused the surname a minute ago
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/settings.html');
        await expect(page.locator('#loginNotice')).toContainText('You’re still signed in', { timeout: 20_000 });
        expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'signed out by a missing signal').not.toBeNull();
        // The card says "press Try again": that button stood last, under a focused password box and a phone's keyboard.
        const again = page.locator('#loginAlternative');
        await expect(again).toBeFocused();
        const [btn, form] = [await again.boundingBox(), await page.locator('#loginPassword').boundingBox()];
        expect(btn && form && btn.y + btn.height < form.y, 'Try again is below the password box').toBe(true);
        await expect(page.locator('#loginOverlay').getByText('← Back to calendar')).toBeVisible();
        await Promise.all([page.waitForEvent('framenavigated'), again.click()]);
    });

    // paycalc-app.js → `_initErrorReporting`; AUTH_AND_SESSIONS.md 23.
    test('a phone the admin has reset is signed out of the Pay Calculator too, not left showing the figures', async ({ page }) => {
        await page.route('https://firestore.googleapis.com/**/documents/passwordStatus/**', r => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ fields: { resetAt: { timestampValue: new Date().toISOString() } } }) }));
        await page.route('https://identitytoolkit.googleapis.com/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"idToken":"t"}' }));
        await page.addInitScript(() => {
            if (sessionStorage.getItem('seeded')) return;   // once: the reload must find what the page left
            sessionStorage.setItem('seeded', '1');
            const day = 86_400_000;
            localStorage.setItem('myb_admin_session', JSON.stringify({ name: 'G. Miller', ver: 2, createdAt: Date.now() - 10 * day, expiry: Date.now() + 50 * day }));
        });
        await page.goto('/paycalc.html');
        await expect(page.locator('#loginCard')).toBeVisible({ timeout: 20_000 });
        expect(await page.evaluate(() => localStorage.getItem('myb_admin_session'))).toBeNull();
    });

    // The receipt lost its top margin to the error box's rule and sat hard on the button.
    for (const status of [200, 503]) {
        test(`the reset request's answer (${status}) stands clear of the button above it`, async ({ page }) => {
            await page.route('**/requestPasswordReset', r => r.fulfill({ status, contentType: 'application/json', body: '{"ok":true}' }));
            await page.goto('/');
            await signInThroughOverlay(page, 'G. Miller', { submit: false });
            await page.locator('#loginResetRequest').click();
            await expect(page.locator('#loginResetStatus')).not.toBeEmpty();
            const above = await page.locator(status === 200 ? '#loginSubmit' : '#loginResetRequest').boundingBox();
            const answer = await page.locator('#loginResetStatus').boundingBox();
            expect(answer.y - (above.y + above.height)).toBeGreaterThanOrEqual(12);
        });
    }
});

// The card a lost session brings covers whatever panel was open, which heard the same key, closed, and its own step back took the place of the trip to the
// calendar: Escape did nothing until it was pressed again (1 Jan 2027).
test('Escape on a sign-in card that came up over an open panel goes to the calendar, the first time', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), authUser: true }; });
    await page.goto('/settings.html');
    await expect(page.locator('#contactCard')).toBeVisible({ timeout: 20_000 });
    await openMenu(page);
    await page.locator('#navTravelSites button.nav-panel-link--travel').click();
    await expect(page.locator('#travelSheet.visible'), 'premise: a panel is open').toBeVisible();
    await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
    await expect(page.locator('#loginOverlay.visible')).toBeVisible({ timeout: 20_000 });
    await page.locator('#loginPassword').press('Escape');
    await expect(page).toHaveURL(/\/(?:index\.html)?$/, { timeout: 5_000 });
});

// NOTHING BEHIND THE SIGN-IN CARD CAN BE REACHED (audit, 22 Dec 2026). The full-page card covers the page; on Pay, New CEA Link and
// the Links Selector the page was drawn beneath it and only covered, so Pay's 21 controls — the hours boxes among them —
// stood in the accessibility tree before anybody had signed in. shared-login.css → THE PAGE BEHIND A FULL-PAGE DOOR.
test('signed out: nothing behind the sign-in card can be reached, on any page', async ({ page }) => {
    for (const url of APP_PAGES.map(p => p.url)) {
        await page.goto(url);
        await expect(page.locator('#loginOverlay.visible'), `${url}: premise`).toBeVisible();
        const behind = () => page.evaluate(() => [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex="0"]')]
            .filter(e => /** @type {HTMLElement} */ (e).tabIndex >= 0 && !e.matches(':disabled') && e.checkVisibility({ visibilityProperty: true })
                && !e.closest('[inert], [aria-hidden="true"], #loginOverlay, .app-header, .header, #navPanel, .skip-link'))   // the menu, and the link to it, stay
            .map(e => `${e.tagName.toLowerCase()}#${e.id}.${e.className}`.slice(0, 60)));
        await expect.poll(behind, { message: `${url}: reachable behind the card` }).toEqual([]);
        // The menu button is there only where it opens the menu: over the Links Selector's card it did nothing.
        const menu = page.locator('#navMenuBtn');
        if (await menu.isVisible()) {
            await menu.click();
            await expect(page.locator('#navPanel.open'), `${url}: the menu button opens nothing`).toBeVisible();
            await page.keyboard.press('Escape');
        }
        expect(await page.evaluate(() => [...document.querySelectorAll('main, [role="main"]')].filter(m => m.checkVisibility({ visibilityProperty: true })).length), `${url}: at most one main landmark`).toBeLessThanOrEqual(1);
    }
});

// SIGN OUT MEANS IT AT ONCE. Its push record has up to two and a half seconds to go on a weak signal, and the page closed inside them left the person signed in
// on that device for sixty days (1 Jan 2027).
test('sign out: the session has gone while the page still waits for this device’s notification record', async ({ page, context }) => {
    await context.grantPermissions(['notifications']);
    // Safari has neither of these in a tab, only in an installed app, which this stands for.
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.Notification ??= class {}; w.PushManager ??= class {};
        Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
        Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' });
        Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { ready: new Promise(() => {}), controller: null, addEventListener() {}, register: () => new Promise(() => {}), getRegistration: async () => undefined } }); });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/settings.html');
    await expect(page.locator('#contactCard')).toBeVisible();
    await openMenu(page);
    const held = () => page.evaluate(() => [location.pathname, localStorage.getItem('myb_admin_session') === null]);
    await page.locator('#navSignOutBtn').click();
    await expect.poll(held, { intervals: [50], timeout: 1400 }).toEqual(['/settings.html', true]);
    await expect(page).toHaveURL(/\/(?:index\.html)?$/);   // the wait for the record, then a page change: 5 s left Safari half of it
});
