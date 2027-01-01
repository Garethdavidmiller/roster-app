/**
 * auth-code.spec.js — a one-time code on the sign-in card (login-code.js): the member types what the admin read out,
 * chooses a password, and is in. The sentences are test/one-time-code.test.mjs's; here is what only the page can show.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, suppressCalendarNotices } from './helpers.js';
import { nameToEmail } from '../auth-identity.js';

const NAME = 'G. Miller', GRADE = 'CEA', PASSWORD = 'a password of my own';
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

/** Answer each redeem in turn (a status and body, or 'drop' for one that never arrives), recording what was sent.
 *  @param {import('@playwright/test').Page} page @param {Array<[number, any]|'drop'>} answers */
async function redeemAnswers(page, answers) {
    /** @type {any[]} */ const sent = [];
    await page.route('**/redeemRecoveryCode', route => {
        if (route.request().method() !== 'POST') return route.fulfill({ status: 204, headers: H });
        sent.push(route.request().postDataJSON());
        const next = answers.shift() ?? [500, {}];
        return next === 'drop' ? route.abort('connectionreset')
            : route.fulfill({ status: next[0], contentType: 'application/json', headers: H, body: JSON.stringify(next[1]) });
    });
    return sent;
}
const refusal = (/** @type {string} */ reason) => /** @type {[number, any]} */ ([403, { error: 'x', reason }]);
/** @param {import('@playwright/test').Page} page */
const signIns = (page) => page.evaluate(() => /** @type {any} */ (window).__E2E?.signIns ?? []);
/** Choose the person, open the code's face and fill it. @param {import('@playwright/test').Page} page */
async function fillCode(page) {
    await page.locator('#loginGrade').selectOption(GRADE);
    await page.locator('#loginName').selectOption(NAME);
    if (await page.locator('#loginUseCode').isVisible()) await page.locator('#loginUseCode').click();
    await page.locator('#loginCode').fill('j7km 42px qt');
    await page.locator('#loginNewPw').fill(PASSWORD);
    await page.locator('#loginConfirmPw').fill(PASSWORD);
}

for (const [where, url] of [['a page’s own card', '/settings.html'], ['the Calendar’s front door', '/']]) {
    test(`a code from the admin sets a password and signs the member in: ${where}`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await suppressCalendarNotices(page);
        const sent = await redeemAnswers(page, [[200, { ok: true, member: NAME, revoked: true, stamped: true }]]);
        await page.goto(url);
        await page.locator('#loginGrade').selectOption(GRADE);
        await page.locator('#loginName').selectOption(NAME);
        const way = page.getByRole('button', { name: 'I have a code from the admin' });
        await way.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#loginCode'), 'the person is chosen, so the keyboard is on the code').toBeFocused();
        await expect(page.locator('#loginCard .sp-door-title')).toHaveText('Sign in with your code');
        await expect(page.locator('#loginPassword'), 'one way in at a time').toBeHidden();
        await expect(page.locator('#loginResetRequest')).toBeHidden();
        await page.keyboard.type('J7KM-42PX-QT');
        await page.locator('#loginNewPw').fill(PASSWORD);
        await page.locator('#loginConfirmPw').fill(PASSWORD);
        await page.keyboard.press('Enter');
        await expect(page.locator('#loginOverlay')).toBeHidden();
        expect(sent).toEqual([{ member: NAME, code: 'J7KM-42PX-QT', password: PASSWORD }]);
        expect((await signIns(page)).at(-1), 'in with the password just set').toEqual({ email: nameToEmail(NAME), password: PASSWORD });
        await expect(page.locator('#pwForceOverlay.visible'), 'not asked for a password they have this minute chosen').toHaveCount(0);
        expect(errors).toEqual([]);
    });
}

test('what is wrong is said before anything is sent, and marks the box it is about', async ({ page }) => {
    const sent = await redeemAnswers(page, []);
    await page.goto('/settings.html');
    await page.locator('#loginUseCode').click();
    const go = page.locator('#loginCodeSubmit'), error = page.locator('#loginCodeError');
    await go.click();
    await expect(error).toContainText('Choose your grade first.');
    await page.locator('#loginGrade').selectOption(GRADE);
    await page.locator('#loginName').selectOption(NAME);
    await page.locator('#loginCode').fill('J7KM-42');
    await page.locator('#loginNewPw').fill(PASSWORD);
    await page.locator('#loginConfirmPw').fill(PASSWORD);
    await go.click();
    await expect(error).toContainText('isn’t a whole code');
    await expect(page.locator('#loginCode')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#loginCode')).toBeFocused();
    await page.locator('#loginCode').fill('J7KM-42PX-QT');
    await page.locator('#loginConfirmPw').fill('something else');
    await go.click();
    await expect(page.locator('#loginConfirmPw')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#loginCode'), 'the mark moves; it does not stay behind').not.toHaveAttribute('aria-invalid', 'true');
    expect(sent).toEqual([]);
});

test('a code that does not work is said over the code, everything typed stays, and nobody is signed in', async ({ page }) => {
    await redeemAnswers(page, [refusal('code')]);
    await page.goto('/settings.html');
    await fillCode(page);
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('That code didn’t work');
    await expect(page.locator('#loginCode')).toBeFocused();
    await expect(page.locator('#loginNewPw')).toHaveValue(PASSWORD);
    await expect(page.locator('#loginCodeSubmit')).toHaveText('Set password and sign in →');
    await expect(page.getByRole('button', { name: 'Set password and sign in', exact: true }), 'its arrow is read out').toBeVisible();
    expect(await signIns(page)).toEqual([]);
});

test('an answer that never came may have set the password: the next refusal tries it before believing it', async ({ page }) => {
    const sent = await redeemAnswers(page, ['drop', refusal('code')]);
    await page.goto('/settings.html');
    await fillCode(page);
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('couldn’t confirm whether your password changed');
    expect(await signIns(page), 'nothing is guessed while nobody knows').toEqual([]);
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginOverlay')).toBeHidden();
    expect(sent.length).toBe(2);
    expect((await signIns(page)).at(-1).password).toBe(PASSWORD);
});

// The sign-in audit, 27 Dec 2026: the second look read every failure as "the code was wrong", and the password's face said
// both "Your new password is set" and "Password not recognised".
for (const [code, says] of /** @type {const} */ ([['auth/invalid-credential', 'That code didn’t work'], ['auth/network-request-failed', 'password changed. Check your connection'], ['auth/too-many-requests', 'password changed. Wait a few minutes']])) {
    test(`that second look fails with ${code}: what is known is said, and nothing more`, async ({ page }) => {
        await page.addInitScript(c => { /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { failSignIn: true, failSignInCode: c }); }, code);
        const sent = await redeemAnswers(page, ['drop', refusal('code'), refusal('code')]);
        await page.goto('/settings.html');
        await fillCode(page);
        await page.locator('#loginCodeSubmit').click();
        await expect(page.locator('#loginCodeError')).toContainText('couldn’t confirm');
        await page.locator('#loginCodeSubmit').click();
        await expect.poll(() => sent.length).toBe(2);
        await expect(page.locator('#loginCodeSubmit')).toHaveText('Set password and sign in →');
        await expect(page.locator('#loginCodeError')).toContainText(says, { timeout: 15_000 });
        await expect(page.locator('#loginNewPw'), 'everything typed stays').toHaveValue(PASSWORD);
        await expect(page.locator('#loginResetRequest')).toBeVisible({ visible: code === 'auth/invalid-credential' });
        if (code !== 'auth/invalid-credential') {   // still unknown, so the next press looks again
            await page.evaluate(() => { /** @type {any} */ (window).__E2E.failSignIn = false; });
            await page.locator('#loginCodeSubmit').click();
            await expect(page.locator('#loginOverlay')).toBeHidden();
            return;
        }
        await page.locator('#loginUsePassword').click();
        await expect(page.locator('#loginError')).not.toHaveClass(/visible/);
        await expect(page.locator('#loginResetStatus'), 'nobody said a password was set').toBeEmpty();
    });
}

test('a code that is no use offers the way to another, and the receipt is read where it was asked for', async ({ page }) => {
    await redeemAnswers(page, [refusal('code')]);
    await page.route('**/requestPasswordReset', r => r.fulfill({ status: r.request().method() === 'POST' ? 200 : 204, contentType: 'application/json', headers: H, body: '{"ok":true}' }));
    await page.goto('/settings.html');
    await fillCode(page);
    await expect(page.locator('#loginResetRequest'), 'not before').toBeHidden();
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('ask the admin below');
    await page.locator('#loginResetRequest').press('Enter');
    await expect(page.locator('#loginResetStatus')).toContainText('Request sent');
    await expect(page.locator('#loginCode'), 'still the code’s face, and the keyboard in it').toBeFocused();
    await page.locator('#loginUsePassword').click();
    await page.locator('#loginUseCode').click();
    await expect(page.locator('#loginResetStatus'), 'a fresh start').toBeHidden();
});

test('Next moves to the next box, and a password set with no sign-in after it keeps the keyboard', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { failSignIn: true, failSignInCode: 'auth/too-many-requests' }); });
    const sent = await redeemAnswers(page, [[200, { ok: true, member: NAME, revoked: true, stamped: true }]]);
    await page.goto('/settings.html');
    await fillCode(page);
    await page.locator('#loginCode').press('Enter');
    await expect(page.locator('#loginNewPw')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#loginConfirmPw')).toBeFocused();
    expect(sent, 'nothing sent by Next').toEqual([]);
    await page.keyboard.press('Enter');   // Go: the box hidden with the keyboard in it keeps it until the page next draws
    await expect(page.locator('#loginResetStatus')).toHaveText('Your new password is set, so use it from now on.', { timeout: 15_000 });
    await expect(page.locator('#loginSubmit')).toBeFocused();
});

test('that second look is for that person and that password alone', async ({ page }) => {
    await redeemAnswers(page, ['drop', refusal('code'), 'drop', refusal('code')]);
    await page.goto('/settings.html');
    await fillCode(page);
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('couldn’t confirm');
    // A colleague, on the same card, with the same words for a password.
    await page.locator('#loginName').selectOption({ index: 1 });
    for (const [box, v] of [['#loginCode', 'J7KM42PXQT'], ['#loginNewPw', PASSWORD], ['#loginConfirmPw', PASSWORD]]) await page.locator(box).fill(v);
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('That code didn’t work');
    // The first person again: not known a second time, and then another password.
    await fillCode(page);
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('couldn’t confirm');
    for (const box of ['#loginNewPw', '#loginConfirmPw']) await page.locator(box).fill('something else entirely');
    await page.locator('#loginCodeSubmit').click();
    await expect(page.locator('#loginCodeError')).toContainText('That code didn’t work');
    expect(await signIns(page)).toEqual([]);
});

test('while a code is being checked the card holds still, and lets go after', async ({ page }) => {
    /** @type {() => void} */ let answer = () => {};
    await page.route('**/redeemRecoveryCode', async route => {
        if (route.request().method() === 'POST') await new Promise(r => { answer = () => r(undefined); });
        await route.fulfill({ status: 403, contentType: 'application/json', headers: H, body: JSON.stringify({ error: 'x', reason: 'code' }) });
    });
    await page.goto('/settings.html');
    await fillCode(page);
    const submit = page.locator('#loginCodeSubmit');
    await submit.click();
    await expect(submit).toHaveText('Checking your code…');
    await expect(submit).toBeDisabled();
    await expect(page.locator('#loginName'), 'nobody else can be chosen under it').toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(page.locator('#loginCode'), 'and nothing puts the code away').toBeVisible();
    answer();
    await expect(page.locator('#loginCodeError')).toContainText('That code didn’t work');
    await expect(submit).toBeEnabled();
    await expect(page.locator('#loginName')).toBeEnabled();
});

test('Escape and the way back both return to the password, and another name takes the last person’s code with it', async ({ page }) => {
    await page.goto('/settings.html');
    await fillCode(page);
    await page.locator('#loginName').selectOption({ index: 1 });
    for (const box of ['#loginCode', '#loginNewPw', '#loginConfirmPw']) await expect(page.locator(box), 'left for the next person').toHaveValue('');
    await page.locator('#loginCode').fill('J7KM');
    await page.keyboard.press('Escape');
    await expect(page.locator('#loginCode')).toBeHidden();
    await expect(page.locator('#loginPassword')).toBeVisible();
    await expect(page.locator('#loginUseCode'), 'the keyboard is where it came in').toBeFocused();
    await page.locator('#loginUseCode').click();
    await expect(page.locator('#loginCode'), 'and nothing was kept').toHaveValue('');
    await page.locator('#loginUsePassword').click();
    await expect(page.locator('#loginPassword')).toBeVisible();
    await expect(page.locator('#loginCard .sp-door-title')).toHaveText('Sign in');
});
