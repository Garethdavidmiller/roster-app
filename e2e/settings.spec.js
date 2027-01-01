/**
 * settings.spec.js — Settings (settings.html): the status page, cards, password and work email.
 */
import { createHash } from 'node:crypto';
import { test, expect, forcePasswordSet, withOtherStaff, withInventedMember, withSecondAdmin } from './fixtures.js';
import { collectFatalErrors, openCardTips, seedSession, seedMemberSession, signInThroughOverlay, isTouchProject, paintedContrast } from './helpers.js';
import { CONFIG } from '../roster-data.js';

// ── SETTINGS AS A STATUS PAGE (v22.37, owner review) ────────────────────────────────────────────
// The RULES are unit-tested in settings-status.test.mjs and they are the easy half. What only a
// browser can answer is whether the four cards actually REPORT — a card that reads its data and
// forgets to say so leaves a summary that is permanently "Checking…", or worse, leaves a tick on a
// card nobody looked at. So these drive the real page in the states staff are actually in.

/** Put Settings in a chosen state: `configured` is a work email saved AND a password chosen. */
async function openSettings(page, { configured = false, payKeys = 0, noPush = false, iphone = false, forcePush = false } = {}) {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(({ configured, payKeys, noPush, iphone, forcePush }) => {
        for (let i = 0; i < payKeys; i++) localStorage.setItem(`myb_pc_gmiller_p${40 + i}`, '{"satH":8}');
        const e = globalThis.__E2E || (globalThis.__E2E = {});
        if (configured) e.getDocData = {
            'staffContact/': { workEmail: 'g.miller@chilternrailways.co.uk' },
            'passwordStatus/': { passwordSetAt: Date.parse('2026-08-01') },
        };
        if (noPush) {
            delete window.PushManager;
            Object.defineProperty(window, 'Notification', { value: undefined, configurable: true });
        }
        // THE PLATFORM IS PINNED, ALWAYS — never inherited from whichever project is running.
        // `isIOS()` reads the UA string, and Settings behaves differently on an iPhone (where
        // installing is the prerequisite for notifications, so it becomes a thing to finish). Left
        // to the runner, the same test asserted "nothing to finish" under chromium and met a real
        // to-do under mobile-safari — the app being RIGHT and the test being unspecified.
        Object.defineProperty(navigator, 'userAgent', {
            value: iphone
                ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15'
                : 'Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
            configurable: true,
        });
        if (iphone) {
            // Push is removed too, because that is the real consequence being modelled: WebKit
            // gives a page outside the Home Screen app none at all.
            delete window.PushManager;
            Object.defineProperty(window, 'Notification', { value: undefined, configurable: true });
        }
        if (forcePush) {
            // PUSH IS INSTALLED, NOT ASSUMED. `notifSupported()` wants Notification, PushManager
            // and serviceWorker all present; WebKit has no PushManager, so a test that needs the
            // card to get PAST the support check cannot rely on the engine providing one — or it
            // quietly stops testing anything on one engine.
            if (!('PushManager' in window)) {
                Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
            }
            // …and NOT YET ASKED, always: a headless browser may start with notifications blocked, which is a different card.
            Object.defineProperty(window, 'Notification', { value: { permission: 'default' }, configurable: true });
            if (!('serviceWorker' in navigator)) {
                Object.defineProperty(navigator, 'serviceWorker', { value: { ready: new Promise(() => {}) }, configurable: true });
            }
        }
    }, { configured, payKeys, noPush, iphone, forcePush });
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
}

const cardOpen = (page, id) => page.evaluate(
    id => document.getElementById(id)?.classList.contains('open'), id);

test('settings: a configured account collapses its cards and says so', async ({ page }) => {
    // The whole point of the change. A returning member used to meet four expanded forms including
    // a large password form they had already dealt with.
    await openSettings(page, { configured: true, payKeys: 3, noPush: true });
    await expect(page.locator('#settingsSummaryLine')).toHaveText('✓ You’re all set');
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'all-set');
    for (const id of ['contactBody', 'passwordBody', 'notifBody', 'payDataBody']) {
        expect(await cardOpen(page, id), `${id} must stay collapsed when there is nothing to do`).toBe(false);
    }
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
    // The collapsed card answers WHICH address without being opened.
    await expect(page.locator('#contactHint')).toHaveText('g.miller@chilternrailways.co.uk');
});

test('settings: an iPhone in a browser is told to install, not that it is all set', async ({ page }) => {
    // WebKit gives a browser page no push until the app is on the Home Screen, so Notifications
    // correctly reports "not available" — and the summary used to close over that with
    // "✓ You're all set", hiding the one instruction that would change the answer (v22.39 review).
    await openSettings(page, { configured: true, iphone: true });
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'todo');
    await expect(page.locator('#settingsSummaryItems li')).toHaveText(['Add the roster to your Home Screen']);

    // The card that says how must be VISIBLE and showing the taps, not the button WebKit can't fire —
    // OPEN, with the to-do's amber chip, so the summary and the card it leads to say one thing.
    await expect(page.locator('#deviceCard')).toBeVisible();
    await expect(page.locator('#deviceStatusChip')).toHaveText('Not installed');
    await expect(page.locator('#deviceStatusChip')).toHaveAttribute('data-tone', 'action');
    expect(await cardOpen(page, 'deviceBody'), 'a to-do opens its card').toBe(true);
    await expect(page.locator('#installNoteIos')).toBeVisible();
    await expect(page.locator('#installSteps')).toBeVisible();
    await expect(page.locator('#installSteps')).toContainText('Add to Home Screen');
    await expect(page.locator('#installBtn')).toBeHidden();

    // Notifications are not available HERE, and will be once installed ("Home Screen first" from 28 Nov
    // 2026 — not "Not available", which is kept for a device that truly cannot). The list it shows is
    // the installed app's, so the card promises nothing this browser tab can receive.
    await expect(page.locator('#notifStatusChip')).toHaveText('Home Screen first');
    await expect(page.locator('#notifKindsLead')).toHaveText('In the Home Screen app, you’ll get:');

    // …and POINTS at the Install card rather than restating its steps (polish round 2). The pointer
    // is checked against the card's REAL heading, so renaming that card cannot leave this line
    // naming a card that no longer exists; and the taps must live in one place only.
    const installHeading = await page.locator('#deviceCard h2').evaluate(h =>   // minus the emoji span
        [...h.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join('').trim());
    expect(installHeading).not.toBe('');
    await expect(page.locator('#notifStatusMsg')).toContainText(installHeading);
    await expect(page.locator('#notifStatusMsg')).not.toContainText(/Share|Add to Home Screen/);

    // The Install card's opening line is the same size as every sibling card's (polish round 2) —
    // it was a step smaller, which read as a footnote rather than as the card's own explanation.
    const size = (sel) => page.locator(sel).first().evaluate(el => getComputedStyle(el).fontSize);
    expect(await size('#installNote')).toBe(await size('#payDataCard .card-explainer'));
});

// ── WHAT AN iPHONE INSTALL DOES NOT CARRY (iPhone audit, 7 Nov 2026) ─────────────────────────────
// A Home Screen app on an iPhone keeps storage of its own: the member is signed out there, and Pay
// Calculator figures saved in the browser stay in the browser. The card promised the opposite —
// installing "keeps this device's saved pay data safe from being cleared" — and its last step sent
// the member to an app that held none of it. The first step now carries the figures across, shown
// from the Pay Calculator Data card's own count, so the two cards cannot disagree about what is here.
for (const [label, payKeys, payStep] of [['with pay figures, the first step carries them across', 2, true],
                                         ['with none, there is nothing to carry and no such step', 0, false]]) {
    test(`settings: an iPhone install — ${label}`, async ({ page }) => {
        await openSettings(page, { configured: true, iphone: true, payKeys });
        const steps = page.locator('#installSteps');
        await expect(steps).toBeVisible();
        await expect(page.locator('#payDataStatusChip'), 'premise: the Pay Calculator Data card\'s count').toHaveText(payKeys ? `${payKeys} payslips` : 'None saved');
        const shown = steps.locator('li:visible');
        if (payStep) {
            await expect(page.locator('#installStepPay')).toBeVisible();
            await expect(shown.first(), 'copying the figures is the FIRST thing to do').toHaveAttribute('id', 'installStepPay');
            await expect(shown.first()).toContainText('Move Your Pay Data');
        } else {
            await expect(page.locator('#installStepPay')).toBeHidden();
        }
        await expect(steps).toContainText('Open it in Safari first');                  // an email or chat app cannot add it
        await expect(steps).toContainText('on iOS 26 or later it is under •••');        // where Share is now
        await expect(shown.last()).toContainText('sign in there once');                 // the Home Screen app is signed out
        // The promise covers what is saved once installed — never what is already saved here.
        await expect(page.locator('#installNote')).toContainText('Pay figures you save once it is installed');
        await expect(page.locator('#deviceCard')).not.toContainText('saved pay data safe');
    });
}

test('settings: a saved work email says so before it offers to remove it', async ({ page }) => {
    // Polish round 2 (owner-approved): "Remove saved email" sat ABOVE "✓ Saved — last updated", so
    // the card offered to undo the save before confirming it. The confirmation answers the Save
    // button; Remove is the next thing you might do.
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#contactChevron').click();
    const feedback = page.locator('#contactFeedback');
    const remove   = page.locator('#workEmailRemoveBtn');
    await expect(feedback).toContainText('✓ Saved');
    await expect(remove).toBeVisible();
    const [f, r] = [await feedback.boundingBox(), await remove.boundingBox()];
    expect(f.y + f.height, 'the confirmation must sit above the Remove action').toBeLessThanOrEqual(r.y);
});

// "✓ Saved" answers the address it was said about (settings review, Nov 2026): typing a different one left the
// tick beside it, as though the new address were saved before Save was pressed.
test('settings: typing a different address takes the "✓ Saved" away; the saved one, retyped, does not', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#contactChevron').click();
    const feedback = page.locator('#contactFeedback');
    await expect(feedback).toHaveText('✓ Saved');
    // The tick is decoration in a live region, hidden from a screen reader (status-text.js; whole-app review, 24 Nov 2026).
    await expect(feedback.locator('span[aria-hidden="true"]')).toHaveText('✓');
    await page.locator('#workEmailInput').fill('g.miller@chilternrailways.co.uk');   // the same address, typed whole
    await expect(feedback).toHaveText('✓ Saved');
    await page.locator('#workEmailInput').fill('g.millerx');
    await expect(feedback).toHaveText('');
    await expect(page.locator('#contactStatusChip'), 'the address on record is still saved').toHaveText('✓ Saved');
});

// TYPED BEFORE THE SAVED ADDRESS LOADED (18 Nov 2026). On a slow first read the card keeps what the member has typed,
// and it told the summary "✓ Saved" — but left Remove hidden and the subtitle asking for an email, so a member with
// an address saved could neither see which one it was nor remove it.
test('settings: an email typed before the saved one loads is kept — and the card still names the saved one and offers Remove', async ({ page }) => {
    await page.addInitScript(() => { (globalThis.__E2E || (globalThis.__E2E = {})).getDocHold = true; });
    await openSettings(page, { configured: true, noPush: true });
    await expect.poll(() => page.evaluate(() => typeof /** @type {any} */ (window).__E2E?.releaseGetDoc),
        { message: 'premise: the saved email is still being read' }).toBe('function');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('q.example');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseGetDoc());
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#workEmailInput'), 'what the member typed is kept').toHaveValue('q.example');
    await expect(page.locator('#contactFeedback'), 'no "✓ Saved" for a Save they have not pressed').toHaveText('');
    await expect(page.locator('#contactHint'), 'the collapsed card names the address that IS saved').toHaveText('g.miller@chilternrailways.co.uk');
    await expect(page.locator('#workEmailRemoveBtn'), 'and the saved address can be removed').toBeVisible();
});

// Audit, 24 Dec 2026: with none saved, that late read landed on top of a Save's own answer and wiped it, so a refused address
// lost its reason and a save of unknown outcome left the button off with no words left to say why.
test('settings: a Save refused before the saved email loads keeps its reason when the read lands', async ({ page }) => {
    await page.addInitScript(() => { (globalThis.__E2E || (globalThis.__E2E = {})).getDocHold = true; });
    await openSettings(page, { configured: false, noPush: true });
    await expect.poll(() => page.evaluate(() => typeof /** @type {any} */ (window).__E2E?.releaseGetDoc),
        { message: 'premise: the saved email is still being read' }).toBe('function');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('not an address');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toHaveText('That doesn’t look like an email address. Check it and save again.');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseGetDoc());
    await expect(page.locator('#contactStatusChip'), 'premise: the read has landed').toHaveText('Not saved');
    await expect(page.locator('#contactFeedback')).toHaveText('That doesn’t look like an email address. Check it and save again.');
    await expect(page.locator('#workEmailInput')).toHaveAttribute('aria-invalid', 'true');
});

// …and a Save that WAS taken keeps its "✓ Saved": the late read, from before it, once had nothing to stop it saying otherwise but one line no test held (1 Jan 2027).
test('settings: an email saved before the page\'s own read lands stays saved when it does', async ({ page }) => {
    await page.addInitScript(() => { (globalThis.__E2E || (globalThis.__E2E = {})).getDocHold = true; });
    await openSettings(page, { configured: false, noPush: true });
    await expect.poll(() => page.evaluate(() => typeof /** @type {any} */ (window).__E2E?.releaseGetDoc), { message: 'premise: the saved email is still being read' }).toBe('function');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('q.example@chilternrailways.co.uk');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseGetDoc());
    await page.evaluate(() => new Promise(r => { setTimeout(r, 300); }));
    await expect(page.locator('#contactStatusChip'), 'the read from before the Save took it back').toHaveText('✓ Saved');
});

for (const [label, missingId, chipId, noPush, forcePush, bodyId] of [
    // `noPush` false for notifications ON PURPOSE: with push unsupported the card answers 'n/a' at
    // the SUPPORT check and never reaches the markup guard, so the test would pass without
    // exercising anything. Push has to be available for the guard to be the thing that fires.
    // Notifications reports DURING its own wiring, before its collapse handle is stored, and its card still opens (15 Dec
    // 2026); the other two bail before their collapse is wired, so there is no card to open.
    ['notifications', 'notifStatusMsg',  'notifStatusChip',    false, true,  'notifBody'],
    ['work email',    'workEmailInput',  'contactStatusChip',  true,  false, null],
    ['password',      'pwCurrent',       'passwordStatusChip', true,  false, null],
]) {
    test(`settings: a broken ${label} card must not freeze the whole summary`, async ({ page }) => {
        // Each card bails when its markup is missing. Bailing SILENTLY leaves that card `unknown`,
        // and `unknown` outranks every other state — so one missing element holds the summary on
        // "Checking your settings…" for the life of the page and hides a genuine to-do on a card
        // that is perfectly fine. The rule was always right in settings-status.js; the wiring could
        // produce a permanent unknown ("the rule tested, the wiring not").
        await page.addInitScript((id) => {
            const real = document.getElementById.bind(document);
            document.getElementById = (x) => (x === id ? null : real(x));
        }, missingId);
        await openSettings(page, { configured: true, noPush, forcePush });

        await expect(page.locator('#settingsSummaryLine')).not.toHaveText(/Checking/i);
        await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'error');
        await expect(page.locator('#settingsSummaryLine')).toHaveText('Some settings couldn’t be checked — check your connection, then reopen Settings.');
        await expect(page.locator(`#${chipId}`)).toHaveText(/couldn/i);
        if (bodyId) expect(await cardOpen(page, bodyId), `the ${label} card that could not be checked opens itself`).toBe(true);
    });
}

test('settings: the work email field holds the local part, not the whole address', async ({ page }) => {
    // The v22.37 redesign put `@chilternrailways.co.uk` beside the field but kept loading the COMPLETE
    // address into it, so a saved email read `g.miller@chilternrailways.co.uk @chilternrailways.co.uk`.
    // The test above passed throughout: it only ever read the COLLAPSED hint, and the defect is one tap in.
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#contactToggleHeader').click();
    expect(await cardOpen(page, 'contactBody')).toBe(true);
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller');
    await expect(page.locator('#workEmailDomain')).toHaveText('@chilternrailways.co.uk');

    // And a complete address arriving by paste or autofill is stripped back, rather than
    // rendering the domain twice again.
    await page.locator('#workEmailInput').fill('s.siexample@chilternrailways.co.uk');
    await page.locator('#workEmailInput').blur();
    await expect(page.locator('#workEmailInput')).toHaveValue('s.siexample');

    // A FOREIGN domain is left visible so the save can refuse it — stripping it would save a
    // Chiltern address the member never gave.
    await page.locator('#workEmailInput').fill('g.miller@gmail.com');
    await page.locator('#workEmailInput').blur();
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller@gmail.com');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toContainText('Chiltern work email');
});

// AN OTHER STAFF LOGIN'S WORK EMAIL MAY BE ON ANY DOMAIN (owner, 12 Dec 2026), and only theirs — the test above holds
// everyone else to Chiltern's. Their field takes the whole address: no domain beside it, nothing stripped, and the
// address written whole to their own record, which the staffContact rule accepts for an Other Staff name alone.
test('settings: an Other Staff login saves a work email on any domain, typed whole', async ({ page }) => {
    const NAME = 'Q. Example';   // invented, and served into the real roster module (fixtures.js → withOtherStaff)
    await page.setViewportSize({ width: 390, height: 844 });
    await withOtherStaff(page, NAME);
    await seedMemberSession(page, NAME);
    await page.goto('/settings.html');
    await expect(page.locator('#contactHint')).toHaveText('Save your work email for account recovery if you forget your password');
    await expect(page.locator('#workEmailDomain'), 'no Chiltern domain beside their field').toHaveCount(0);
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await openBody(page, 'contactBody', '#contactChevron');
    await expect(page.locator('#workEmailInput')).toHaveAttribute('placeholder', 'name@yourcompany.co.uk');
    const corners = await page.locator('#workEmailInput').evaluate(el => getComputedStyle(el).borderTopRightRadius);
    expect(corners, 'a whole field, with its own right-hand corners').not.toBe('0px');

    await page.locator('#workEmailInput').fill('q.example@agency.example.co.uk');
    await page.locator('#workEmailInput').blur();
    await expect(page.locator('#workEmailInput'), 'nothing stripped').toHaveValue('q.example@agency.example.co.uk');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#contactHint')).toHaveText('q.example@agency.example.co.uk');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => /staffContact/.test(w.path)));
    expect(written.map((/** @type {any} */ w) => [w.path, w.data.workEmail])).toEqual([[`staffContact/${NAME}`, 'q.example@agency.example.co.uk']]);

    // Still an address: a word with no @ is refused, never completed to a Chiltern one they did not give.
    await page.locator('#workEmailInput').fill('q.example');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toHaveText('That doesn’t look like an email address. Check it and save again.');

    // The ? panel says any domain will do, in place of "Use your Chiltern work email".
    await page.locator('.btn-card-tips[data-card="work-email"]').click();
    await expect(page.getByText('It does not have to be a Chiltern one.')).toBeVisible();
    await expect(page.getByText('Use your Chiltern work email')).toHaveCount(0);
});

// A CORRECTION TYPED WHILE THE SAVE IS OUT IS KEPT (an outside review, 12 Dec 2026). Offline, the stub holds the write until
// the page is back online, which is the slow connection: the member fixes a typo before the server answers. The answer used
// to put the OLD address back in the box under "✓ Saved"; now the box keeps the fix and the card says it is not saved yet.
test('settings: a correction typed while a save is out stays in the box, and the card says it is not saved yet — until it is typed back', async ({ page, context }) => {
    await openSettings(page, { configured: false, noPush: true });
    await context.setOffline(true);
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('g.millr');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#workEmailSaveBtn')).toHaveText('Saving…');
    await page.locator('#workEmailInput').fill('g.miller');
    await context.setOffline(false);
    await expect(page.locator('#contactFeedback')).toHaveText('Saved g.millr@chilternrailways.co.uk. The change you made since is not saved yet — select Save email to save it.');
    await expect(page.locator('#workEmailInput'), 'the correction is still in the box').toHaveValue('g.miller');
    await expect(page.locator('#contactHint'), 'the collapsed card names what IS saved').toHaveText('g.millr@chilternrailways.co.uk');
    // …AND "NOT SAVED YET" GOES WHEN IT STOPS BEING TRUE (15 Dec 2026): typed back to the saved address, the box holds what
    // is saved, and the line stayed saying it did not.
    await page.locator('#workEmailInput').fill('g.millr');
    await expect(page.locator('#contactFeedback')).toHaveText('');
    await page.locator('#workEmailInput').fill('g.miller');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toContainText('✓ Saved');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => /staffContact/.test(w.path)).map((/** @type {any} */ w) => [w.path, w.data.workEmail]));
    expect(written).toEqual([['staffContact/G. Miller', 'g.millr@chilternrailways.co.uk'], ['staffContact/G. Miller', 'g.miller@chilternrailways.co.uk']]);
});

// …AND AN ADDRESS TYPED WHILE A REMOVAL IS OUT IS KEPT TOO (an outside review, 12 Dec 2026): the removal's answer used to
// empty the box under a replacement the member had started typing. Now the replacement stays, the saved one is gone, and
// the card says the new one is not saved yet.
test('settings: an address typed while a removal is out stays in the box, and the card says it is not saved yet', async ({ page, context }) => {
    await openSettings(page, { configured: false, noPush: true });
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('g.miller');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await context.setOffline(true);
    await page.locator('#workEmailRemoveBtn').click();
    await page.getByRole('alertdialog', { name: 'Remove your work email?' }).getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('#workEmailRemoveBtn'), 'premise: the removal is out').toBeDisabled();
    await page.locator('#workEmailInput').fill('gareth.miller');
    await context.setOffline(false);
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await expect(page.locator('#workEmailInput'), 'the replacement is still in the box').toHaveValue('gareth.miller');
    await expect(page.locator('#contactFeedback')).toHaveText('Your saved email is removed. The address in the box is not saved yet — select Save email to save it.');
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths), 'the saved record was removed').toContain('staffContact/G. Miller');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#contactHint')).toHaveText('gareth.miller@chilternrailways.co.uk');
});

// A REFUSAL READS AS ONE (15 Dec 2026): the page's rules coloured `.error`, and the card sets `err`, so a refused address
// was drawn in the quiet grey of "Saving…", with no tile. Read against the token on this page, so a rule that loses shows.
test('settings: a refused address is drawn in the error\'s colour, on its tile', async ({ page }) => {
    await openSettings(page, { configured: false, noPush: true });
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('not an address');
    await page.locator('#workEmailSaveBtn').click();
    const feedback = page.locator('#contactFeedback');
    await expect(feedback).toHaveClass(/\berr\b/);
    const got = await feedback.evaluate(el => {
        const probe = document.body.appendChild(document.createElement('div'));
        probe.style.color = 'var(--error-text)'; probe.style.backgroundColor = 'var(--error-bg)';
        const want = getComputedStyle(probe); const w = { color: want.color, bg: want.backgroundColor }; probe.remove();
        const cs = getComputedStyle(el);
        return { color: cs.color, bg: cs.backgroundColor, want: w };
    });
    expect(got.color, 'the words are the error\'s ink').toBe(got.want.color);
    expect(got.bg, 'on the error\'s tile').toBe(got.want.bg);
});

// ONE DECISION, worded here (an outside review, 12 Dec 2026): an address over the rule's cap is refused before it is sent,
// with words that say why — it used to pass here and come back from the server as "please sign out and sign back in".
test('settings: an address over 200 characters is refused here, saying so', async ({ page }) => {
    await openSettings(page, { configured: false, noPush: true });
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('a'.repeat(190));
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toHaveText('That address is too long. An email address can be up to 200 characters.');
    await page.locator('#workEmailInput').fill('g..miller');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toHaveText('That doesn’t look like an email address. Check it and save again.');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => /staffContact/.test(w.path)));
    expect(written, 'nothing was sent').toEqual([]);
});

// THE SUMMARY SPEAKS ONLY WHEN IT CHANGES (15 Dec 2026). Its line is a live region, and every card's report rewrote it:
// a screen reader heard the same line again for each card that answered. Every write to the line is caught AS IT IS
// MADE — its own `textContent` setter, which setStatus always goes through (a MutationObserver batches a task's writes
// into one call, and could not see a repeat) — and what the line then says is recorded: no two in a row may match.
test('settings: the summary line is rewritten only when what it says changes', async ({ page }) => {
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__summaryWrites = [];
        const desc = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(Node.prototype, 'textContent'));
        document.addEventListener('DOMContentLoaded', () => {
            const line = /** @type {HTMLElement} */ (document.getElementById('settingsSummaryLine'));
            Object.defineProperty(line, 'textContent', { configurable: true, get() { return desc.get?.call(this); },
                set(v) { desc.set?.call(this, v); queueMicrotask(() => w.__summaryWrites.push(desc.get?.call(line))); } });
        }, { once: true });
        w.__E2E = { getDocHold: true };   // the account's two records answer once the page is up, as a server's do
    });
    await openSettings(page, { configured: true, noPush: true });
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseGetDoc());
    await expect(page.locator('#settingsSummaryLine')).not.toHaveText(/Checking/i);
    await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
    const said = /** @type {string[]} */ (await page.evaluate(() => /** @type {any} */ (window).__summaryWrites));
    expect(said.length, 'premise: the line was written').toBeGreaterThan(0);
    expect(said.filter((t, i) => i > 0 && t === said[i - 1]), `a line said twice in a row: ${JSON.stringify(said)}`).toEqual([]);
});

test('settings: a card that needs attention opens ITSELF, and is named at the top', async ({ page }) => {
    // The other direction — a summary that only ever reassures is worth nothing.
    await openSettings(page, { configured: false, noPush: true });
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'todo');
    await expect(page.locator('#settingsSummaryItems li')).toHaveText(['Set your own password']);
    expect(await cardOpen(page, 'passwordBody'), 'the password card must open itself').toBe(true);
    // A WORK EMAIL NOT SAVED IS NOT A THING TO FINISH (owner, 29 Dec 2026): it does nothing for the member until a password can
    // be reset by email. The card is there, folded, and says so quietly.
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    expect(await cardOpen(page, 'contactBody'), 'an offer does not open itself').toBe(false);
    // …but a card with nothing wrong is left alone even on a page that has to-dos.
    expect(await cardOpen(page, 'payDataBody')).toBe(false);
});

/** A surface's three colours, as the browser resolved them. */
const paintOf = (page, sel) => page.locator(sel).evaluate(el => {
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, border: s.borderTopColor, text: s.color };
});

for (const [label, configured, stripTone, chipTone, chips] of [
    ['nothing to do',     true,  'all-set', 'ok',     [['contactStatusChip', '✓ Saved'],   ['passwordStatusChip', '✓ Password set']]],
    ['a thing to finish', false, 'todo',    'action', [['passwordStatusChip', 'Using surname']]],
]) {
    test(`settings: a chip with ${label} is written in the summary strip's own ink, on a tint of its own`, async ({ page }) => {
        // v25.14. A chip is coloured by the state that wrote its words, so the strip and a chip can never say one thing
        // in two colours. Compared with the strip's COMPUTED ink, not a restated value. (Until the test audit, 22 Dec
        // 2026, nothing was compared with the strip since Satin: a green "✓ Saved" chip in the to-do's orange passed.)
        await openSettings(page, { configured, payKeys: 3, noPush: true });
        await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', stripTone);
        const strip = { ...(await paintOf(page, '#settingsSummary')), text: (await paintOf(page, '#settingsSummaryLine')).text };
        // A count is a fact, not news, so "3 payslips" keeps the neutral chip — and the strip must
        // differ from it here, or "the chip matches the strip" would prove nothing.
        await expect(page.locator('#payDataStatusChip')).toHaveText('3 payslips');
        expect(strip.bg, 'the strip must be coloured in this state').not.toBe((await paintOf(page, '#payDataStatusChip')).bg);
        for (const [id, words] of chips) {
            await expect(page.locator(`#${id}`)).toHaveText(words);
            await expect(page.locator(`#${id}`)).toHaveAttribute('data-tone', chipTone);
            // Satin (Settings' only design since 2.1) tints the strip as a tile and a chip as a pill: the same meaning,
            // the same hue family, not the same paint. satin-pages.spec.js → "the colour register" holds the hues.
            const chip = await paintOf(page, `#${id}`);
            expect(chip.bg, `${id}: a chip with news is coloured, not the plain chip`).not.toBe((await paintOf(page, '#payDataStatusChip')).bg);
            expect(chip.text, `${id}: the chip's words are in the strip's ink`).toBe(strip.text);
        }
    });
}

test('settings: notifications switched off on purpose are not coloured as good news', async ({ page }) => {
    // The one `ok` chip whose words are not good news (v25.14). Switched off HERE is `ok` to the
    // summary — nothing to do, the member decided — but a green "Off" would have the colour and the
    // word disagree. notif-card-core.js says so at the source ('plain'); this pins that it arrives.
    // Permission is pinned to 'default' because a headless engine's own answer is not the state under test.
    await page.addInitScript(() => {
        localStorage.setItem('myb_notif_user_off', '1');
        Object.defineProperty(window, 'Notification', { value: { permission: 'default' }, configurable: true });
    });
    await openSettings(page, { configured: true, forcePush: true });
    await expect(page.locator('#notifStatusChip')).toHaveText('Off');
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'all-set');
    await expect(page.locator('#notifStatusChip')).toHaveAttribute('data-tone', 'plain');
    const off = await paintOf(page, '#notifStatusChip');
    expect(off.bg, 'a chosen "Off" must not wear the strip\'s green').not.toBe((await paintOf(page, '#settingsSummary')).bg);
    expect(off, 'it is the neutral chip, like any fact').toEqual(await paintOf(page, '#payDataStatusChip'));
});

test('settings: a read that FAILED never reads as all set', async ({ page }) => {
    // The dangerous direction, and the one nothing on screen would otherwise contradict: a member
    // told "all set" over a password status nobody managed to read closes the page.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { (globalThis.__E2E || (globalThis.__E2E = {})).failGetDoc = true; });
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    await expect(page.locator('#settingsSummaryLine')).not.toHaveText('✓ You’re all set');
    await expect(page.locator('#contactStatusChip')).toHaveText('Couldn’t check');
    expect(await cardOpen(page, 'contactBody'), 'an unreadable setting must be shown, not hidden').toBe(true);
});

test('settings: the password form is behind a door once there is nothing to fix', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#passwordChevron').click();          // open the card by hand
    await expect(page.locator('#pwSettled')).toBeVisible();
    await expect(page.locator('#pwCurrent')).toBeHidden();
    await page.locator('#pwChangeBtn').click();
    await expect(page.locator('#pwCurrent')).toBeVisible();
    await expect(page.locator('#pwSettled')).toBeHidden();
    // Where forgetting it actually stops you — it used to be in the `?` panel only.
    await expect(page.locator('.pw-forgot')).toContainText('Ask the admin');
});

// ── A CHANGED PASSWORD IS FILED UNDER THE MEMBER (iPhone audit, 7 Nov 2026) ─────────────────────
// A password manager files a password under the username field in the SAME <form>. The sign-in card
// has had one since Oct 2026; the two places a member CHANGES their password had no form at all, so
// iCloud Keychain saved a new one on nobody's name. Both now follow the sign-in card: a real form, a
// hidden username holding the roster name, and a submit that is always cancelled. Whether Keychain
// then offers to save is a device check; what a browser can prove is the shape, that the keyboard
// reaches the save, and that the form is submitted ONLY once the write is confirmed — never for a
// password the checks refuse, and never for one the server refuses (a wrong current password used to
// leave Keychain offering to save a new password that was never set).
/** Count every submit that reaches the document, and whether it had been cancelled by then. */
const recordSubmits = (page) => page.evaluate(() => {
    /** @type {any} */ (window).__submits = [];
    document.addEventListener('submit', e => /** @type {any} */ (window).__submits.push(e.defaultPrevented));
});
const submits = (page) => page.evaluate(() => /** @type {any} */ (window).__submits);
/** THE RECORD A CHANGED PASSWORD LEAVES (test audit, 22 Dec 2026): `passwordStatus/<the member's own name>`, which the
 *  next sign-in reads to stop asking for a new password — so "Password updated" on screen is half the claim. Read from
 *  what the Firebase stand-in was GIVEN. @param {import('@playwright/test').Page} page */
const passwordStamps = (page) => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
    .filter((/** @type {any} */ w) => /^passwordStatus\//.test(w.path))
    .map((/** @type {any} */ w) => ({ path: w.path, fields: Object.keys(w.data || {}).sort(), merge: w.merge })));

test('settings: the password card is a real form under the member\'s name — Next moves on, Done saves, and only then is it submitted', async ({ page }) => {
    // A signed-in Firebase user with the member's own address, so re-authentication and the write can
    // SUCCEED under the stub (window.__E2E.authUser / authUserEmail).
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local' }; });
    await openSettings(page, { configured: false, noPush: true });     // un-migrated: the form is open
    await expect(page.locator('#pwCurrent')).toBeVisible();
    const shape = await page.evaluate(() => {
        const user = /** @type {HTMLInputElement} */ (document.getElementById('pwUsername'));
        const same = ['pwCurrent', 'pwNew', 'pwConfirm'].every(id => /** @type {HTMLInputElement} */ (document.getElementById(id)).form === user.form);
        return { tag: user.form?.id, value: user.value, same, autocomplete: user.autocomplete };
    });
    expect(shape, 'one form, holding the member\'s roster name as its username').toEqual(
        { tag: 'pwForm', value: 'G. Miller', same: true, autocomplete: 'username' });

    await recordSubmits(page);
    // A password the checks refuse is never submitted — a password manager is never offered it.
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-different-one-9');
    await page.locator('#pwConfirm').press('Enter');
    await expect(page.locator('#pwFeedback')).toContainText(/match/i);
    expect(await submits(page)).toEqual([]);

    // The return key does what the keyboard labels it: Next, Next, then Done saves.
    await page.locator('#pwCurrent').press('Enter');
    await expect(page.locator('#pwNew')).toBeFocused();
    await page.locator('#pwNew').press('Enter');
    await expect(page.locator('#pwConfirm')).toBeFocused();
    expect(await submits(page), 'Next only moves on').toEqual([]);
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwConfirm').press('Enter');
    await expect(page.locator('#pwFeedback')).toContainText('Password updated');
    expect(await submits(page), 'exactly one submit, once the write was confirmed, and it was cancelled').toEqual([true]);
    expect(new URL(page.url()).pathname, 'the form never goes anywhere').toBe('/settings.html');
    // WHAT WAS SENT: the CURRENT password checked against the member's own account, then the NEW one set on it, once each.
    expect(await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return { reauths: e.reauths, passwordsSet: e.passwordsSet }; }),
        'the card sent the wrong password, or to the wrong account').toEqual({
        reauths: [{ account: 'g.miller@myb-roster.local', credential: 'cred:g.miller@myb-roster.local:miller' }],
        passwordsSet: [{ account: 'g.miller@myb-roster.local', password: 'a-real-password-9' }],
    });
    // …and the change is RECORDED, once, on the member's own document — never the words on screen alone.
    await expect.poll(() => passwordStamps(page), { message: 'the change was not recorded under the member\'s own name' })
        .toEqual([{ path: 'passwordStatus/G. Miller', fields: ['passwordSetAt'], merge: true }]);
});

// ── THE FIRST SAVE KEEPS THE KEYBOARD'S PLACE (Nov 2026 review) ─────────────────────────────────
// A member on the surname default saves their first password and the form folds away behind "Change
// password" — with focus inside it, on Confirm after Done, or on Save. Focus fell to the page, so a
// keyboard or screen-reader user was put back at the top of it. It lands on Change password.
for (const [how, save] of /** @type {const} */ ([['Done on the keyboard', 'enter'], ['the Save button', 'click']])) {
    test(`settings: a first password saved with ${how} leaves focus on Change password`, async ({ page }) => {
        await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
            authUser: true, authUserEmail: 'g.miller@myb-roster.local' }; });
        await openSettings(page, { configured: false, noPush: true });
        await page.locator('#pwCurrent').fill('miller');
        await page.locator('#pwNew').fill('a-real-password-9');
        await page.locator('#pwConfirm').fill('a-real-password-9');
        if (save === 'enter') await page.locator('#pwConfirm').press('Enter');
        else await page.locator('#pwSaveBtn').click();
        await expect(page.locator('#pwFeedback')).toContainText('Password updated');
        await expect(page.locator('#pwForm'), 'premise: the first save folds the form away').toBeHidden();
        await expect(page.locator('#pwChangeBtn')).toBeFocused();
    });
}

test('settings: a password change the SERVER refuses is never submitted to the password manager', async ({ page }) => {
    // The member's own account, and a SERVER that refuses the current password (`reauthFailCode`). Until the test audit
    // (22 Dec 2026) neither was set: the card refused the save itself ("signed in to another account") before anything
    // was sent, and a card that handed a server-refused password to the password manager passed here.
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', reauthFailCode: 'auth/invalid-credential' }; });
    await openSettings(page, { configured: false, noPush: true });
    await expect(page.locator('#pwCurrent')).toBeVisible();
    await recordSubmits(page);
    await page.locator('#pwCurrent').fill('not-my-password');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback'), 'premise: the refusal is the server\'s, of the current password').toContainText('Current password incorrect');
    await expect(page.locator('#pwSaveBtn')).toBeEnabled();                   // the attempt is over
    expect(await submits(page), 'a refused password reached the password manager').toEqual([]);
    expect(await passwordStamps(page), 'a refused change was recorded as a password set').toEqual([]);
});

test('settings: a refusal puts the caret where its message points, and the next save starts with a clean line (sign-in check, 11 Nov 2026)', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', reauthFailCode: 'auth/invalid-credential' }; });
    await openSettings(page, { configured: false, noPush: true });
    // A short new password with Confirm left empty: the message is about the NEW password, so the caret
    // goes there — not to Confirm, as "the two boxes differ" sent it.
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwNew').fill('short');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback')).toContainText('at least 8');
    await expect(page.locator('#pwNew')).toBeFocused();
    // A wrong current password: said, and the caret goes back to that box rather than to the page.
    await page.locator('#pwCurrent').fill('not-my-password');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback')).toContainText('Current password incorrect');
    await expect(page.locator('#pwCurrent')).toBeFocused();
    // The retry: the refusal goes the moment the next save starts — it is not left beside "Saving…".
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.reauthFailCode = ''; e.hangPasswordWrite = true; });
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwSaveBtn')).toHaveText('Saving…');
    await expect(page.locator('#pwFeedback')).toHaveText('');
    await page.evaluate(() => /** @type {any} */ (window).__E2E_releasePasswordWrite(true));
    await expect(page.locator('#pwFeedback')).toContainText('Password updated');
});

// A REFUSAL DOES NOT PULL THE CARET BACK FROM WHERE THE MEMBER HAS GONE (review, 11 Nov 2026). A save can
// wait out the re-authentication deadline; a member who moved on meanwhile — another card, the drawer —
// had focus yanked back to the password card when the refusal landed.
test('settings: a refusal that lands after the member has moved on leaves their caret where they put it', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', reauthFailCode: 'auth/invalid-credential', reauthDelayMs: 3000 }; });
    await openSettings(page, { configured: false, noPush: true });
    await page.locator('#pwCurrent').fill('not-my-password');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwSaveBtn')).toHaveText('Saving…');
    await page.locator('#navMenuBtn').focus();                          // the member reaches for the menu while it is out
    await expect(page.locator('#navMenuBtn')).toBeFocused();            // premise: the caret did move
    // …WHILE THE SAVE WAS OUT (test audit, 22 Dec 2026): the refusal is on a timer in the stand-in, so on a slow runner
    // it could land first and the test passed having tested nothing. Read at once; the window is 3s, where it was 1.5s.
    expect(await page.locator('#pwSaveBtn').textContent(), 'premise: the refusal had not landed when the caret moved').toBe('Saving…');
    await expect(page.locator('#pwFeedback')).toContainText('Current password incorrect');
    await expect(page.locator('#navMenuBtn')).toBeFocused();
});

// ── A PASSWORD SAVE ON ITS WAY HOLDS THE PAGE (settings review, Nov 2026) ───────────────────────────────
// The save has two stages: the re-authentication, which writes nothing (`_passwordSaving` holds it), then
// the change, which `writesInFlight` must count. Settings never counted the change, and signing out
// mid-save asked nothing at all. Replaces a regex over `const _busy = …`, which passed throughout.
/** What the page answers the worker's "busy?" when a notification is tapped (sw-register.js →
 *  answerNotificationTaps) — the page's own busy check, as the update reload also reads it.
 *  @param {import('@playwright/test').Page} page */
const tapIsHeld = (page) => page.evaluate(() => new Promise(resolve => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data?.busy);
    navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'myb-busy?' }, ports: [ch.port2] }));
}));
/** Fill the open password form with a valid change and press Set password. @param {import('@playwright/test').Page} page */
async function startPasswordSave(page) {
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwSaveBtn')).toHaveText('Saving…');
}

// THE PASSWORD SET IS THE ONE THE PASSWORD MANAGER FILES (a slow-save audit, 14 Dec 2026). The change sends what the
// boxes held at the press; on success the form is submitted for the password manager, with whatever the boxes hold
// THEN. A correction typed while the save was out was filed as the new password — one the account never had, and a
// lockout at the next sign-in. The boxes are held read-only until the answer is in, and let go after it.
test('settings: the password boxes cannot change while a password change is on its way', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
    await openSettings(page, { configured: false, noPush: true });
    await startPasswordSave(page);
    await expect.poll(() => page.evaluate(() => typeof /** @type {any} */ (window).__E2E_releasePasswordWrite),
        { message: 'premise: the change was sent' }).toBe('function');
    const sent = await page.locator('#pwNew').inputValue();
    for (const id of ['#pwCurrent', '#pwNew', '#pwConfirm']) {
        await page.locator(id).click();
        await page.keyboard.type('X');
        await expect(page.locator(id), `${id} is held while the change is out`).toHaveJSProperty('readOnly', true);
    }
    await expect(page.locator('#pwNew'), 'the password the manager would file is the one sent').toHaveValue(sent);
    await page.evaluate(() => /** @type {any} */ (window).__E2E_releasePasswordWrite(true));
    await expect(page.locator('#pwFeedback')).toContainText('Password updated');
    await expect(page.locator('#pwNew'), 'and let go once it has landed').toHaveJSProperty('readOnly', false);
});

// THE STAGE A FAILURE CAME FROM (sign-in check, 11 Nov 2026). Both surfaces read one ladder, and it asks
// whether the current password had already been accepted: a write refused after that is never "Current
// password incorrect", which sent members to an admin reset over a server blip. And a refusal lets go of the
// boxes, so the member can correct what was refused.
test('settings: a change refused AFTER the current password was accepted is not blamed on it, and gives the boxes back', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', updateFailCode: 'auth/internal-error' }; });
    await openSettings(page, { configured: false, noPush: true });
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback')).toHaveText('Your password wasn’t updated — try again shortly.');
    for (const id of ['#pwCurrent', '#pwNew', '#pwConfirm']) await expect(page.locator(id)).toHaveJSProperty('readOnly', false);
});

// The old password is refused once a change has landed unheard, and the card said it was "incorrect" (own-password.js).
test('settings: a change nobody answered, sent again, tries the new password as the current one first', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', updateFailCode: 'auth/network-request-failed' }; });
    await openSettings(page, { configured: false, noPush: true });
    const typed = 'a-real-password-9';
    for (const [box, v] of [['#pwCurrent', 'miller'], ['#pwNew', typed], ['#pwConfirm', typed]]) await page.locator(box).fill(v);
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback')).toContainText('couldn’t confirm');
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.updateFailCode = undefined; e.reauths = []; });
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback')).toContainText('Password updated');
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.reauths.map((/** @type {any} */ r) => r.credential))).toEqual([`cred:g.miller@myb-roster.local:${typed}`]);
});

// "STILL SAVING…" ENDS WITH THE REAL ANSWER (15 Dec 2026). A change that passes its deadline is not called a failure: it
// may land. When it does, the card says the password is updated; when it fails, it says why — the reason the click's own
// failure would have given — never "try again" over a connection that is down.
for (const [label, ok, says, code] of /** @type {Array<[string, boolean, RegExp, string?]>} */ ([
    ['a late success', true,  /Password updated/],
    ['a late refusal', false, /^Your password wasn’t updated — try again shortly\.$/, 'auth/internal-error'],
    // The connection dropped after the change was sent: it may have landed, so it is still "we don't know" (23 Dec 2026).
    ['a connection lost', false, /^We couldn’t confirm whether your password was updated\./, 'auth/network-request-failed'],
])) {
    test(`settings: a password change that outlives its deadline — ${label} — ends with what happened`, async ({ page }) => {
        test.setTimeout(45_000);
        await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
            authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
        await openSettings(page, { configured: false, noPush: true });
        await startPasswordSave(page);
        await expect(page.locator('#pwSaveBtn')).toHaveText('Still saving…', { timeout: 15_000 });
        // …and it LOOKS held: it kept its full navy and a hand cursor, a button to press again (22 Dec 2026).
        const face = await page.locator('#pwSaveBtn').evaluate(el => {
            const probe = document.createElement('i'); probe.style.background = 'var(--primary-blue)'; document.body.append(probe);
            const navy = getComputedStyle(probe).backgroundColor; probe.remove();
            return { navy: getComputedStyle(el).backgroundColor === navy, cursor: getComputedStyle(el).cursor };
        });
        expect(face, 'disabled, it is no navy act').toEqual({ navy: false, cursor: 'default' });
        await expect(page.locator('#pwFeedback')).toContainText('couldn’t confirm');
        await page.evaluate(([v, c]) => /** @type {any} */ (window).__E2E_releasePasswordWrite(v, c), /** @type {const} */ ([ok, code]));
        await expect(page.locator('#pwFeedback')).toHaveText(says);
        await expect(page.locator('#pwSaveBtn')).toHaveText('Set password');
        await expect(page.locator('#pwSaveBtn')).toBeEnabled();
    });
}

// A RELEASE ARRIVING MID-TYPING RELOADED THE PAGE UNDER A HALF-TYPED PASSWORD (whole-app audit, 22 Dec 2026): the page was
// "busy" only once Save was pressed. The same question holds a notification tap, so it is asked through that.
test('settings: something typed and not saved holds the page; the saved address on show, or a box emptied again, does not', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#workEmailInput')).toHaveValue(/g\.miller/);
    expect(await tapIsHeld(page), 'filled from what is saved: nothing to lose').toBe(false);
    if (!await page.locator('#pwChangeBtn').isVisible()) await page.locator('#passwordToggleHeader').click();
    await page.locator('#pwChangeBtn').click();
    await page.locator('#pwNew').fill('half-typ');
    expect(await tapIsHeld(page), 'a half-typed password').toBe(true);
    await page.locator('#pwNew').fill('');
    expect(await tapIsHeld(page)).toBe(false);
    if (!await page.locator('#workEmailInput').isVisible()) await page.locator('#contactToggleHeader').click();
    await page.locator('#workEmailInput').fill('g.miller2');
    expect(await tapIsHeld(page), 'a new address, not saved').toBe(true);
    await page.locator('#workEmailInput').fill('g.miller');
    expect(await tapIsHeld(page), 'the saved one typed again').toBe(false);
});

// SIGNING OUT OVER AN EMAIL NOBODY SAVED (owner, 23 Dec 2026): it went without a word, and account recovery with it.
test('settings: signing out asks about a work email typed and not saved, and about nothing else', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#workEmailInput')).toHaveValue(/g\.miller/);
    if (!await page.locator('#workEmailInput').isVisible()) await page.locator('#contactToggleHeader').click();
    const session = () => page.evaluate(() => localStorage.getItem('myb_admin_session'));
    const signOut = async () => { await page.locator('#navMenuBtn').click(); await page.locator('#navSignOutBtn').click(); };
    await page.locator('#workEmailInput').fill('g.miller2');
    await signOut();
    const asked = page.getByRole('alertdialog', { name: 'Sign out without saving?' });
    await expect(asked).toContainText('You have unsaved changes. If you sign out now they will be lost.');
    await asked.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page.locator('#workEmailInput'), 'kept, to be saved').toHaveValue('g.miller2');
    expect(await session(), 'a declined sign-out keeps the session').not.toBeNull();
    // The saved address on show is not unsaved work: signing out just signs out.
    await page.locator('#workEmailInput').fill('g.miller');
    await signOut();
    await page.waitForURL(u => !u.pathname.endsWith('settings.html'));   // a question would have held it here
});

test('settings: Save email and Remove, pressed from the keyboard, give the keyboard back', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the keyboard route');
    await openSettings(page, { configured: true, noPush: true });
    if (!await page.locator('#workEmailInput').isVisible()) await page.locator('#contactToggleHeader').click();
    await page.locator('#workEmailInput').fill('g.miller2');
    await page.locator('#workEmailSaveBtn').press('Enter');
    await expect(page.locator('#workEmailSaveBtn')).toHaveText('Save email');
    await expect(page.locator('#workEmailSaveBtn')).toBeFocused();
    await page.locator('#workEmailRemoveBtn').press('Enter');
    // THE DIALOG'S OWN FOCUS FIRST: it lands on the safe answer a frame after opening, and an Enter pressed across that
    // frame went to Cancel, so nothing was removed (CI, 23 Dec 2026).
    const ask = page.getByRole('alertdialog', { name: 'Remove your work email?' });
    await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await ask.getByRole('button', { name: 'Remove', exact: true }).press('Enter');
    await expect(page.locator('#workEmailRemoveBtn')).toBeHidden();
    await expect(page.locator('#workEmailInput'), 'its own button has gone, so the box it emptied').toBeFocused();
});

test('settings: while a password CHANGE is on its way, a tap waits and signing out asks — the change is counted', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', hangPasswordWrite: true }; });
    await openSettings(page, { configured: false, noPush: true });
    expect(await tapIsHeld(page), 'premise: nothing on its way, nothing held').toBe(false);
    await startPasswordSave(page);
    await expect.poll(() => page.evaluate(() => typeof /** @type {any} */ (window).__E2E_releasePasswordWrite),
        { message: 'premise: the change was sent' }).toBe('function');
    expect(await tapIsHeld(page), 'a notification tap would take the page away mid-change').toBe(true);

    await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    // "A change is still saving" is the `writesInFlight` question: without the change counted, it was
    // "unsaved changes" at best, and nothing at all before this page passed a `beforeSignOut`.
    const dialog = page.getByRole('alertdialog', { name: 'Sign out now?' });
    await expect(dialog).toContainText('A change is still saving');
    await expect(dialog, 'a password on its way is not "unsaved changes"').not.toContainText('unsaved');
    await dialog.getByRole('button', { name: 'Stay signed in' }).click();
    expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'a declined sign-out keeps the session').not.toBeNull();

    // …BUT A WORK EMAIL TYPED MEANWHILE IS, and it went without a word: the question asked only about the change on its way.
    if (!await page.locator('#workEmailInput').isVisible()) await page.locator('#contactToggleHeader').click();
    await page.locator('#workEmailInput').fill('g.miller2');
    await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    await expect(dialog).toContainText('A change is still saving — if you sign out now it may be lost. Your unsaved changes on this page will be lost too.');
    await dialog.getByRole('button', { name: 'Keep editing' }).click();
    await page.locator('#workEmailInput').fill('');   // nothing is saved, so an empty box holds nothing

    await page.evaluate(() => /** @type {any} */ (window).__E2E_releasePasswordWrite(true));
    await expect(page.locator('#pwFeedback')).toContainText('Password updated');
    await expect.poll(() => tapIsHeld(page), { message: 'still held once the change had landed' }).toBe(false);
});

test('settings: while the current password is being checked, before anything is written, the page is held too', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        // 7s, under the 8s at which the app gives up on the check (SAVE_TIMEOUT_MS): the test never waits for it to end,
        // and at 4s a loaded runner reached the sign-out question below after the save had finished (test audit, 22 Dec 2026).
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', reauthDelayMs: 7000 }; });
    await openSettings(page, { configured: false, noPush: true });
    await startPasswordSave(page);
    expect(await tapIsHeld(page), 'between Set password and the change, a tap or an update could take the page away').toBe(true);
    await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    await expect(page.getByRole('alertdialog', { name: 'Sign out without saving?' })).toBeVisible();
});

test('forced password overlay: a change refused after sign-in says it was not updated, not that a password was wrong', async ({ page }) => {
    await forcePasswordSet(page);
    // The member's OWN account (authUserEmail): since v25.98 a password call on any other account is refused before
    // it is sent (own-password.js), so without it this would test that refusal instead of the update failing.
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', updateFailCode: 'auth/internal-error' }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#pwForceOverlay')).toBeVisible();
    await page.locator('#pwfNew').fill('a-real-password-9');
    await page.locator('#pwfConfirm').fill('a-real-password-9');
    await page.locator('#pwfSave').click();
    await expect(page.locator('#pwfError')).toHaveText('Your password wasn’t updated — try again shortly.');
});

test('forced password overlay: the new password\'s Next key moves to Confirm — it does not save (sign-in check, 11 Nov 2026)', async ({ page }) => {
    // The keyboard labels it "next", and it saved — then called two passwords that had not both been
    // typed a mismatch. It now does what Settings' card does.
    await forcePasswordSet(page);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E, authUser: true }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    await expect(page.locator('#pwForceOverlay')).toBeVisible();
    await page.locator('#pwfNew').fill('a-real-password-9');
    await page.locator('#pwfNew').press('Enter');
    await expect(page.locator('#pwfConfirm')).toBeFocused();
    await expect(page.locator('#pwfError')).toBeHidden();
});

test('forced password overlay: a real form under the member\'s name — a submit never closes it, and Tab stays inside', async ({ page }) => {
    await forcePasswordSet(page);
    // The member's own account, and a SERVER that refuses the change (`updateFailCode`), for the refused write below:
    // with neither set (until the test audit, 22 Dec 2026) the "refusal" was the app's own "Not signed in", nothing sent.
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local', updateFailCode: 'auth/internal-error' }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    const overlay = page.locator('#pwForceOverlay');
    await expect(overlay).toBeVisible();
    const shape = await page.evaluate(() => {
        const user = /** @type {HTMLInputElement} */ (document.getElementById('pwfUsername'));
        const same = ['pwfNew', 'pwfConfirm', 'pwfCurrent'].every(id => /** @type {HTMLInputElement} */ (document.getElementById(id)).form === user.form);
        const escape = /** @type {HTMLButtonElement} */ (document.getElementById('pwfEscape'));
        return { form: user.form?.id, value: user.value, same, escapeOutside: escape.form === null };
    });
    expect(shape).toEqual({ form: 'pwfForm', value: 'G. Miller', same: true, escapeOutside: true });

    // A submit from ANY source is cancelled, and the mandatory overlay stays up.
    await recordSubmits(page);
    await page.evaluate(() => /** @type {HTMLFormElement} */ (document.getElementById('pwfForm')).requestSubmit());
    expect(await submits(page)).toEqual([true]);
    await expect(overlay).toBeVisible();

    // The keyboard's Go runs the save; a write the server refuses is never handed to the password manager.
    await page.locator('#pwfNew').fill('a-real-password-9');
    await page.locator('#pwfConfirm').fill('a-real-password-9');
    await page.locator('#pwfConfirm').press('Enter');
    await expect(page.locator('#pwfError'), 'premise: the save ran, and the server refused the write')
        .toHaveText('Your password wasn’t updated — try again shortly.');
    expect(await submits(page), 'a refused write was submitted to the password manager').toEqual([true]);
    expect(await passwordStamps(page), 'a refused change was recorded as a password set').toEqual([]);
    await expect(overlay).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/settings.html');

    // The hidden username field is not a Tab stop: Shift+Tab from the first field wraps inside the
    // overlay instead of leaving it for the page behind a mandatory dialog.
    await page.locator('#pwfNew').focus();
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#pwForceOverlay')), 'focus left the overlay').toBe(true);
    await expect(page.locator('#pwfUsername')).not.toBeFocused();
});

test('forced password overlay: a CONFIRMED save is submitted once, and only then does the overlay close', async ({ page }) => {
    await forcePasswordSet(page);
    // A signed-in Firebase user on the member's own account, so the write can SUCCEED under the stub
    // (window.__E2E.authUser / authUserEmail — own-password.js refuses any other account).
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
        authUser: true, authUserEmail: 'g.miller@myb-roster.local' }; });
    await page.goto('/settings.html');
    await signInThroughOverlay(page, 'G. Miller');
    const overlay = page.locator('#pwForceOverlay');
    await expect(overlay).toBeVisible();
    await recordSubmits(page);
    await page.locator('#pwfNew').fill('a-real-password-9');
    await page.locator('#pwfConfirm').fill('a-real-password-9');
    await page.locator('#pwfConfirm').press('Enter');
    await expect(overlay).toBeHidden();
    expect(await submits(page), 'one submit, once the write was confirmed, and it was cancelled').toEqual([true]);
    expect(new URL(page.url()).pathname, 'the form never goes anywhere').toBe('/settings.html');
    // The page behind hears of it (`myb:password-set`): its Password card read "Using surname" before the overlay ran.
    await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
    // WHAT WAS SENT: the password typed, set once on the member's own account, with no second check straight after a sign-in.
    expect(await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return { reauths: e.reauths ?? [], passwordsSet: e.passwordsSet }; }))
        .toEqual({ reauths: [], passwordsSet: [{ account: 'g.miller@myb-roster.local', password: 'a-real-password-9' }] });
    // …and the change is RECORDED on the member's own document: it is what stops the next sign-in compelling it again.
    await expect.poll(() => passwordStamps(page), { message: 'the forced change was not recorded under the member\'s own name' })
        .toEqual([{ path: 'passwordStatus/G. Miller', fields: ['passwordSetAt'], merge: true }]);
});

// ── THE ENTER THAT ACCEPTS AN INPUT METHOD'S SUGGESTION IS LEFT TO IT (sign-in audit E4, 13 Nov 2026) ───────────
// Somebody typing through an input method — a predictive keyboard, a Japanese or Chinese one — presses Enter to accept
// what it offers, and the browser marks that keydown `isComposing`. The password form moved on, or SAVED, on it, and
// the work email saved half-typed text. The forced overlay has left it alone since 11 Nov 2026 (password-force.js).
// Sent as the browser sends it, since no keyboard Playwright drives composes: whether the page TOOK the key is
// whether it cancelled it, and a plain Enter afterwards proves the guard is the only difference.
test('settings: the Enter that accepts an input method\'s suggestion neither moves on nor saves', async ({ page }) => {
    await openSettings(page, { configured: false, noPush: true });     // un-migrated: the password form is open
    const composingEnter = (/** @type {string} */ sel) => page.locator(sel).evaluate(el =>
        !el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwCurrent').focus();
    expect(await composingEnter('#pwCurrent'), 'Current took a composition\'s Enter').toBe(false);
    await expect(page.locator('#pwCurrent')).toBeFocused();
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    expect(await composingEnter('#pwConfirm'), 'Confirm saved on a composition\'s Enter').toBe(false);
    await expect(page.locator('#pwFeedback')).toBeEmpty();
    await page.locator('#pwCurrent').press('Enter');                    // a plain Enter still moves on
    await expect(page.locator('#pwNew')).toBeFocused();

    await expect(page.locator('#contactFeedback'), 'premise: the saved-email check has answered').not.toContainText('Checking');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('g.mil');
    expect(await composingEnter('#workEmailInput'), 'the email took a composition\'s Enter').toBe(false);
    await expect(page.locator('#workEmailSaveBtn')).toHaveText('Save email');
    await expect(page.locator('#contactFeedback')).toBeEmpty();
    await page.locator('#workEmailInput').press('Enter');               // a plain Enter still saves
    await expect(page.locator('#contactFeedback')).toContainText('Saved');
});

test('settings: Show passwords reveals all THREE fields, not two', async ({ page }) => {
    // The old control sat beside New and silently also governed Confirm. Current — where a
    // mistyped password most often comes from — was never covered.
    await openSettings(page, { configured: false, noPush: true });
    const types = () => page.evaluate(() =>
        ['pwCurrent', 'pwNew', 'pwConfirm'].map(id => document.getElementById(id).type));
    expect(await types()).toEqual(['password', 'password', 'password']);
    await page.locator('#pwShowAll').check();
    expect(await types()).toEqual(['text', 'text', 'text']);
    await page.locator('#pwShowAll').uncheck();
    expect(await types()).toEqual(['password', 'password', 'password']);
});

test('settings: a saved email does not push the card\'s own chevron off it (v23.35)', async ({ page }) => {
    // A flex item's automatic minimum is its MIN-CONTENT, so the hint's 31-character address — one
    // unbreakable token — pinned the header's left block at that width and pushed
    // `.card-header-actions` (`flex-shrink: 0`) past the card's right edge, where
    // `.card { overflow: hidden }` deleted it. Measured at 320px: the chevron sat at x=317 against a
    // card ending at 310, and the Work Email card rendered with NO chevron.
    // Nothing else could see it. The card still opens — the whole header is the click target — so
    // every behavioural assertion passed; the visual baselines run at one desktop width; and the
    // tap-target sweep skips a control it cannot probe outward from. Only geometry at a narrow
    // width, in the state where an address IS saved, shows it.
    // 320px is a device state rather than a museum piece: Android's Display-size setting narrows
    // the CSS viewport, which is why the v23.32 containment fix was measured at 1.6x.
    await page.setViewportSize({ width: 320, height: 844 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        (globalThis.__E2E || (globalThis.__E2E = {})).getDocData = {
            'staffContact/': { workEmail: 'g.miller@chilternrailways.co.uk' },
            'passwordStatus/': { passwordSetAt: Date.parse('2026-08-01') },
        };
    });
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    await expect(page.locator('#contactHint')).toHaveText('g.miller@chilternrailways.co.uk');

    const m = await page.evaluate(() => {
        const card = document.getElementById('contactCard');
        const chev = document.getElementById('contactChevron');
        const cr = card.getBoundingClientRect(), r = chev.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
            over: Math.round(r.right - cr.right),
            hittable: !!(hit && (hit === chev || chev.contains(hit))),
        };
    });
    expect(m.over, 'the chevron must stay inside its own card').toBeLessThanOrEqual(0);
    expect(m.hittable, 'and it must be the thing under its own centre').toBe(true);
    // Teeth, until 28 Nov 2026: removing `overflow-wrap: anywhere` from `.card-header .hint` failed both of the
    // above. Since then a header showing a chip gives its hint a row of its own (shared-cards.css →
    // `.sp-chip-up`), so at 320px the address no longer sits beside the cluster at all, and the wrap is the guard
    // for a hint longer than the row; the two assertions stay as the outcome that matters.

    // The other half, and it is not cosmetic: the collapsed card's job is to answer "which address is saved?"
    // without being opened, so the address is never clipped mid-token — it fits its row, or it WRAPS.
    const shown = await page.evaluate(() => {
        const h = /** @type {HTMLElement} */ (document.getElementById('contactHint'));
        const card = /** @type {HTMLElement} */ (document.getElementById('contactCard')).getBoundingClientRect();
        return { clipped: h.scrollWidth > h.clientWidth + 1, inside: h.getBoundingClientRect().right <= card.right };
    });
    expect(shown, 'the whole address is on the card').toEqual({ clipped: false, inside: true });
});

test('settings: the pay data card counts what is actually on the device', async ({ page }) => {
    // "Saved in this browser only" is a warning about nothing until it says how much.
    await openSettings(page, { configured: true, payKeys: 3, noPush: true });
    await expect(page.locator('#payDataStatusChip')).toHaveText('3 payslips');
    await expect(page.locator('#payDataInventory')).toHaveText('3 payslips — saved in this browser on this device');
});

test('settings: a shared device does not count a colleague’s payslips as yours', async ({ page }) => {
    // One browser can hold more than one member's pay data (a phone lent at home, a colleague who
    // signed in on yours), all of it in the same localStorage. The count is per-member because it is built from
    // `selectBackupKeys`, which filters to this member's prefix; handing `inventoryOf` the raw key
    // list instead slices every key by the prefix LENGTH, so a colleague whose slug happens to be
    // the same length has their payslips classified as this member's. Measured: 5 against 2.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        for (const k of ['p43', 'p44']) localStorage.setItem('myb_pc_gmiller_' + k, '{"satH":8}');
        // Same slug LENGTH as gmiller, which is what makes the unfiltered slice line up.
        for (const k of ['p60', 'p61', 'p62']) localStorage.setItem('myb_pc_smiller_' + k, '{"satH":8}');
        const e = globalThis.__E2E || (globalThis.__E2E = {});
        e.getDocData = { 'staffContact/': { workEmail: 'g.miller@chilternrailways.co.uk' },
                         'passwordStatus/': { passwordSetAt: Date.parse('2026-08-01') } };
    });
    await page.goto('/settings.html');
    await expect(page.locator('#payDataStatusChip')).toHaveText('2 payslips');
});

test('settings: a device with no pay data says so, rather than saying nothing', async ({ page }) => {
    await openSettings(page, { configured: true, payKeys: 0, noPush: true });
    await expect(page.locator('#payDataInventory')).toHaveText('No pay calculator history saved in this browser yet');
    await expect(page.locator('#payDataStatusChip')).toHaveText('None saved');
});

// FIGURES WITH NO PAYSLIP ARE STILL FIGURES (settings review, Nov 2026). The card counted payslips and
// tax years only: pension history on its own read "None saved", and on an iPhone the Install card hid
// the step that carries the figures across — from the member who had figures to lose.
test('settings: pension history alone is saved figures — the card says so, and an iPhone is told to copy it first', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('myb_pc_gmiller_pension_timeline', '[{"from":56,"out":true}]'));
    await openSettings(page, { configured: true, iphone: true });
    await expect(page.locator('#payDataStatusChip')).toHaveText('Saved');
    await expect(page.locator('#payDataInventory')).toHaveText('Pension — saved in this browser on this device');
    await expect(page.locator('#installStepPay')).toBeVisible();
});

test('settings: the install card exists only while there is an install to offer', async ({ page }) => {
    // It moved OUT of Notifications, where nobody would have looked for it. The whole card is
    // conditional — a permanent "✓ Installed" row would be one that never does anything again.
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#deviceCard')).toBeHidden();
    await page.evaluate(() => {
        const e = new Event('beforeinstallprompt');
        e.prompt = () => { window.__promptFired = true; return Promise.resolve(); };
        window.dispatchEvent(e);
    });
    await expect(page.locator('#deviceCard')).toBeVisible();
    // An OFFER, so a neutral chip on a shut card — the same header as its siblings (settings review, Nov 2026).
    await expect(page.locator('#deviceStatusChip')).toHaveText('Not installed');
    await expect(page.locator('#deviceStatusChip')).toHaveAttribute('data-tone', 'n/a');
    expect(await cardOpen(page, 'deviceBody'), 'an offer does not open itself').toBe(false);
    await expect(page.locator('#settingsSummaryLine'), 'nor is it a thing to finish: nobody loses by never installing').toHaveText('✓ You’re all set');
    await page.locator('#deviceChevron').click();
    await expect(page.locator('#installNoteIos'), 'the iPhone line is for an iPhone').toBeHidden();
    await page.locator('#installBtn').click();
    expect(await page.evaluate(() => window.__promptFired)).toBe(true);
    await expect(page.locator('#deviceCard')).toBeHidden();
    // The card goes with the keyboard's place in it, which fell to the top of the page (27 Dec 2026).
    await expect(page.locator('#notifChevron')).toBeFocused();
});

// ── THE LOOK PASS (settings review, Nov 2026) ─────────────────────────────────────────────────────

// Change password opened a door with no way back but a reload.
test('settings: Cancel puts the settled password state back, and takes what was typed with it', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#passwordChevron').click();
    await expect(page.locator('#pwCancelBtn'), 'nothing to cancel until Change password is pressed').toBeHidden();
    await page.locator('#pwChangeBtn').click();
    await expect(page.locator('#pwCancelBtn')).toBeVisible();
    const [save, cancel] = await Promise.all(['#pwSaveBtn', '#pwCancelBtn'].map(b => page.locator(b).evaluate(e => Math.round(e.getBoundingClientRect().width))));
    expect(cancel, 'a pair at the foot: Cancel is Save\'s width (SATIN §0.1, Acts)').toBe(save);
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwShowAll').check();
    await page.locator('#pwCancelBtn').click();
    await expect(page.locator('#pwForm')).toBeHidden();
    await expect(page.locator('#pwSettled')).toBeVisible();
    await expect(page.locator('#pwChangeBtn')).toBeFocused();
    await page.locator('#pwChangeBtn').click();
    await expect(page.locator('#pwCurrent'), 'what was typed went with the Cancel').toHaveValue('');
    await expect(page.locator('#pwCurrent'), 'and it is masked again').toHaveAttribute('type', 'password');
});

test('settings: a member on the surname default has nothing to cancel back to', async ({ page }) => {
    await openSettings(page, { configured: false, noPush: true });
    await expect(page.locator('#pwForm')).toBeVisible();
    await expect(page.locator('#pwCancelBtn')).toBeHidden();
});

test('settings: a settled card ends where its siblings do — no empty line reserved at its foot', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#passwordChevron').click();
    await expect(page.locator('#pwSettled')).toBeVisible();
    expect(await page.locator('#pwFeedback').evaluate(el => el.getBoundingClientRect().height)).toBe(0);
});

test('settings: under a thumb each to-do in the summary is a 44px target', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a coarse pointer');
    await openSettings(page, { configured: false, forcePush: true });   // two to-dos: password, notifications
    await expect(page.locator('#settingsSummaryItems a')).toHaveCount(2);
    const heights = await page.locator('#settingsSummaryItems a').evaluateAll(as => as.map(a => Math.round(a.getBoundingClientRect().height)));
    expect(heights.length).toBe(2);
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(44);
});

// 42px once their border thinned to 1.5px (v30.55; found 23 Dec 2026): these boxes had no height of their own.
test('settings: the work email and the password boxes are 44px tall', async ({ page }) => {
    await openSettings(page);
    await openBody(page, 'contactBody', '#contactChevron');
    for (const box of ['.contact-email-row', '#pwCurrent', '#pwNew', '#pwConfirm']) {
        const b = await page.locator(box).first().boundingBox();
        expect(b?.height, box).toBeGreaterThanOrEqual(44);
    }
});

// THE WORK EMAIL, START TO FINISH (settings review, Nov 2026): no test saved an address and then removed it,
// so the one write and the one delete this card makes were each reached only by their failure paths.
test('settings: a work email saved and then removed — what is written, what the card says, and what the summary counts', async ({ page }) => {
    await openSettings(page, { configured: false, noPush: true });
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('g.miller');
    await page.locator('#workEmailSaveBtn').click();
    const today = await page.evaluate(() => import('/date-format.js').then(m => m.formatDayMonthYear(new Date())));
    await expect(page.locator('#contactFeedback')).toHaveText(`✓ Saved — last updated ${today}`);
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#contactHint'), 'the collapsed card names the address').toHaveText('g.miller@chilternrailways.co.uk');
    await expect(page.locator('#settingsSummaryItems')).not.toContainText('work email');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => /staffContact/.test(w.path)));
    expect(written.map((/** @type {any} */ w) => [w.path, w.data.memberName, w.data.workEmail]),
        'the whole address, on this member\'s own record').toEqual([['staffContact/G. Miller', 'G. Miller', 'g.miller@chilternrailways.co.uk']]);

    await page.locator('#workEmailRemoveBtn').click();
    const dialog = page.getByRole('alertdialog', { name: 'Remove your work email?' });
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await expect(page.locator('#workEmailRemoveBtn')).toBeHidden();
    await expect(page.locator('#contactFeedback')).toHaveText('');
    await expect(page.locator('#workEmailInput')).toHaveValue('');
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths), 'the record itself was deleted').toContain('staffContact/G. Miller');
});

// …AND WHEN THE SERVER REFUSES (test audit, 22 Dec 2026): each was tested only where it succeeds, so "✓ Saved" over a
// refused save passed every test. The refusal is SET here (`failSetCode`, `failDeleteCode`), never a default answer.
test('settings: a work email the server refuses to save is not called saved', async ({ page }) => {
    await page.addInitScript(() => { (globalThis.__E2E || (globalThis.__E2E = {})).failSetCode = 'unavailable'; });
    await openSettings(page, { configured: false, noPush: true });
    await page.locator('#contactChevron').click();
    await page.locator('#workEmailInput').fill('g.miller');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactFeedback')).toHaveText('Couldn’t save — check your connection and try again.');
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await expect(page.locator('#workEmailRemoveBtn'), 'nothing is saved, so there is nothing to remove').toBeHidden();
    await expect(page.locator('#workEmailInput'), 'what was typed is kept for the retry').toHaveValue('g.miller');
    await expect(page.locator('#workEmailSaveBtn'), 'and the retry can be made').toBeEnabled();
});
test('settings: a work email the server refuses to remove is still shown as saved', async ({ page }) => {
    await page.addInitScript(() => { (globalThis.__E2E || (globalThis.__E2E = {})).failDeleteCode = 'unavailable'; });
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#contactChevron').click();
    await page.locator('#workEmailRemoveBtn').click();
    await page.getByRole('alertdialog', { name: 'Remove your work email?' }).getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('#contactFeedback')).toHaveText('Couldn’t remove — check your connection and try again.');
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.refusedWrites), 'premise: the removal was sent').toEqual([{ kind: 'delete', path: 'staffContact/G. Miller', code: 'unavailable' }]);
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#contactHint'), 'the card still names the address on record').toHaveText('g.miller@chilternrailways.co.uk');
    await expect(page.locator('#workEmailRemoveBtn'), 'and it can be tried again').toBeEnabled();
    await expect(page.locator('#settingsSummaryItems')).not.toContainText('work email');
});

// A token minted before the member's `name` claim is refused until it refreshes. Operations' reads of
// these collections refresh it once and retry (withClaimRetry); Settings' did not, and both cards read
// "Couldn't check" for a member whose email and password were both in order (settings review, Nov 2026).
test('settings: a stale token refused on each account read is refreshed once, and both cards still answer', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { staleToken: true }; });
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
    await expect(page.locator('#settingsSummaryLine')).toHaveText('✓ You’re all set');
});

// A PLAIN MEMBER, BY THE TOKEN AS WELL AS THE SESSION: their own two records are theirs to read and to write, and Settings
// asks for nothing else (every browser test's account was an admin's until 25 Dec 2026, so none could show it).
test('settings: a plain member\'s token reads and saves their own two records, and Settings asks for nobody else\'s', async ({ page }) => {
    const member = await withInventedMember(page);
    await seedMemberSession(page, member);
    await page.goto('/settings.html');
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('q.example');
    await page.locator('#workEmailSaveBtn').click();
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    const seen = await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return { asked: [...new Set(e.docGets)].sort(), saved: e.setWrites.map((/** @type {any} */ w) => w.path).filter((/** @type {string} */ p) => !p.startsWith('analytics/')), refused: e.refusedWrites }; });
    expect(seen).toEqual({ asked: [`passwordStatus/${member}`, `staffContact/${member}`], saved: [`staffContact/${member}`], refused: undefined });
});

// (Settings' signed-out card being built at all is held with every page's, in auth.spec.js.)

// Regression: the settings login fields must be STYLED (full-width, like admin), not raw browser
// controls. They fell back to defaults because the field CSS lived in admin.css's generic
// `select, input {}` rule, which settings.css doesn't have — fixed by styling `.login-field`
// fields in shared.css (v14.43). A raw control renders at its tiny intrinsic width (~120px);
// the styled one fills the card (~280px).
// IT MEASURES WHICHEVER ELEMENT IS ACTUALLY THE CONTROL, and that is the point (v23.50). v23.49 put
// the sign-in pair through `enhanceSelect`, which leaves the native `<select>` in place as a 1px
// `aria-hidden` VALUE HOLDER and moves every visible pixel to a `#loginGradeTrigger` button, so a
// test reading `#loginGrade` measured 1 and failed on a card that was rendering perfectly.
// Retargeting this at `#loginGradeTrigger` would re-create the same trap in reverse the day the
// enhancement is removed, so it resolves the control instead. The assertion is also STRICTER: the
// defect was a field falling back to its intrinsic width, so "fills its own field" states it, where
// `> 200` was a threshold that happened to sit between the two.
test('settings login fields are styled full-width, not raw browser defaults', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/settings.html');
    await expect(page.locator('#loginOverlay')).toBeVisible();
    await page.locator('#loginGrade').waitFor({ state: 'attached' });

    const m = await page.evaluate(() => {
        const sel = document.getElementById('loginGrade');
        const control = document.getElementById('loginGradeTrigger') || sel;
        const field = sel.closest('.login-field') || sel.parentElement;
        return {
            id: control.id,
            control: control.getBoundingClientRect().width,
            field: field.getBoundingClientRect().width,
        };
    });

    expect(m.field, 'the .login-field container should itself be card-width').toBeGreaterThan(200);
    expect(
        m.control,
        `the settings login GRADE control (#${m.id}) should FILL its field, not render at a raw `
        + `intrinsic width — measured ${m.control}px inside a ${m.field}px field`,
    ).toBeGreaterThan(m.field - 2);
});

test('settings (signed in): card "?" button opens the Tips lightbox, not the card', async ({ page }) => {
    // Regression guard for the per-card Tips wiring. The logged-out tests above never run initApp(), so
    // a break in the signed-in path (e.g. a throw before initCardCollapse wires the Work Email header)
    // would ship unnoticed — clicking "?" would then fall through to the header and toggle the card
    // collapse instead of opening the tips.
    const errors = collectFatalErrors(page);

    // Seed a valid session so the page runs initApp() instead of the login overlay.
    await seedSession(page);
    await page.goto('/settings.html');

    // Proof that initApp() → initContactCard() → initCardCollapse() ran: the collapse helper sets
    // aria-expanded on the toggle CONTROL — the chevron, not the header (v17.50: the header is no
    // longer role="button", so it can't nest the Tips "?" button; the chevron is the focusable
    // toggle). "false": a card starts closed, and an unsaved work email is not a to-do. The static HTML
    // has no aria-expanded, so its presence proves the signed-in init wired the collapse — meaning
    // the "?" handler is in place and the click below cannot race the wiring.
    await expect(page.locator('#contactChevron')).toHaveAttribute('aria-expanded', 'false');

    await expect(page.locator('#tipsLightbox')).toBeHidden();
    await expect(page.locator('#contactBody')).not.toHaveClass(/\bopen\b/);
    // …and the strip above it has its final size, so the ? is not moved under the press (the contrast test, below).
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', /^(todo|all-set|error)$/);

    // A shut card keeps its ? to itself (shared-cards.css), so open it first.
    await page.locator('#contactChevron').click();
    await expect(page.locator('#contactBody')).toHaveClass(/\bopen\b/);
    await page.locator('.btn-card-tips[data-card="work-email"]').click();

    await expect(page.locator('#tipsLightbox')).toBeVisible();
    await expect(page.locator('#tipsLbTitle')).toHaveText('Work Email');
    // … and the "?" click MUST NOT have toggled the card (the reported bug symptom:
    // clicking "?" fell through to the header and collapsed the card). It stays open.
    await expect(page.locator('#contactBody')).toHaveClass(/\bopen\b/);

    expect(errors, 'Uncaught JS exceptions on signed-in settings.html').toHaveLength(0);
});

// ── WIRED BEFORE THE SIGN-IN DECISION (Nov 2026 review) ─────────────────────────────────────────
// The service worker, the error reporter, the forced password overlay and the ? panels were wired
// AFTER initAuthorised(), which has no try/catch on the signed-in path — so one card whose wiring threw
// took all four with it, including the reporter that would have told the admin. A card's wiring is
// made to throw here (a source patch, LOUD if its anchor moves), and each of the four must still run.
test('settings (signed in): a card whose wiring throws takes nothing else down with it', async ({ page }) => {
    await forcePasswordSet(page);
    await page.route('**/settings-app.js', async route => {
        const res = await route.fetch();
        const anchor = '    function initApp() {\n';
        const src = await res.text();
        if (!src.includes(anchor)) throw new Error('settings-app.js: the initApp() anchor moved — update this test');
        await route.fulfill({ response: res, contentType: 'text/javascript',
            body: src.replace(anchor, `${anchor}        throw new Error('e2e: a card’s wiring threw');\n`) });
    });
    await page.addInitScript(() => {
        // A fresh sign-in (its one-shot marker) by a member still on the surname default, with a named
        // Firebase identity — the three things the forced overlay asks for (password-force.js).
        localStorage.setItem('myb_pw_force_pending_G. Miller', '1');
        /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E, authUser: true, authUserEmail: 'g.miller@myb-roster.local' };
        const sw = navigator.serviceWorker;
        if (!sw) return;
        const ask = sw.getRegistration.bind(sw);
        sw.getRegistration = (...a) => { /** @type {any} */ (window).__swAsked = true; return ask(...a); };
    });
    const thrown = [];
    page.on('pageerror', e => thrown.push(e.message));
    await seedSession(page, 'G. Miller');
    await page.goto('/settings.html');
    await expect.poll(() => thrown.some(m => m.includes('a card’s wiring threw')), { message: 'premise: the wiring threw' }).toBe(true);

    await expect(page.locator('#pwForceOverlay'), 'the forced password overlay still compels').toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__swAsked === true), 'the service worker is still registered').toBe(true);
    // The reporter is listening: a later failure reaches the Error Log.
    await page.evaluate(() => { Promise.reject(new Error('e2e: a later failure')); });
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .some((/** @type {any} */ w) => /clientErrors/.test(w.path) && w.data?.message === 'e2e: a later failure')),
    { message: 'the error reporter is still running' }).toBe(true);
    // And the ? panels open (behind the mandatory overlay, so through the button's own handler).
    await page.locator('.btn-card-tips[data-card="work-email"]').dispatchEvent('click');
    await expect(page.locator('#tipsLbTitle')).toHaveText('Work Email');
});

// ONE CARD'S THROW COSTS THAT CARD ALONE (settings review, Nov 2026). The cards were wired in one run, so the
// Work Email card throwing stopped Password, Notifications, Pay data and Install from being wired at all, and
// the summary — waiting for all of them — said "Checking…" for the life of the page.
test('settings (signed in): a card that throws while it is set up says so, and every card after it still works', async ({ page }) => {
    await page.route('**/settings-email-card.js', async route => {
        const res = await route.fetch();
        const anchor = 'export function initEmailCard({ member, reportSetting, cardHandles }) {\n';
        const src = await res.text();
        if (!src.includes(anchor)) throw new Error('settings-email-card.js: the initEmailCard() anchor moved — update this test');
        await route.fulfill({ response: res, contentType: 'text/javascript',
            body: src.replace(anchor, `${anchor}    throw new Error('e2e: the Work Email card threw');\n`) });
    });
    await openSettings(page, { configured: true, payKeys: 2, noPush: true });
    await expect(page.locator('#contactStatusChip')).toHaveText('Couldn’t check');
    await expect(page.locator('#passwordStatusChip'), 'the card after it was never wired').toHaveText('✓ Password set');
    await expect(page.locator('#payDataStatusChip')).toHaveText('2 payslips');
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'error');
});

// THE TIPS ✕ IS READ AS TEXT: the panel's only visible way out was black at 35% on white, 2.43:1, under even the 3:1 a
// control's glyph needs. Measured as painted, on a canvas, so a translucent colour is judged by what it shows.
test('settings: the Tips panel\'s ✕ clears the text contrast floor on its panel', async ({ page }) => {
    await seedSession(page);
    await page.goto('/settings.html');
    // The strip above grows by a line per to-do once the LAST card answers, moving this ? from under a press made sooner
    // (failed once in 472 runs): `data-tone` leaving 'checking' is that answer.
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', /^(todo|all-set|error)$/);
    await page.locator('#contactChevron').click();   // a shut card keeps its ? to itself
    await page.locator('.btn-card-tips[data-card="work-email"]').click();
    await expect(page.locator('#tipsLightbox')).toBeVisible();
    const [panel, glyph] = await page.evaluate(() => [getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('tipsLightboxContent'))).backgroundColor,
        getComputedStyle(/** @type {HTMLElement} */ (document.getElementById('tipsLightboxClose'))).color]);
    const ratio = await paintedContrast(page, [panel, glyph], [panel]);
    expect(ratio, `the ✕ is ${ratio.toFixed(2)}:1 on its panel`).toBeGreaterThanOrEqual(4.5);
});

// A LATE FIRST READ CANNOT UNDO A CHANGE (settings review, Nov 2026). The page's first passwordStatus
// read can be the slow one, and the read after a successful change is answered at once. Painted as they
// landed, the first — arriving last, and still saying "surname" — took "✓ Password set" away again.
for (const [label, late] of /** @type {const} */ ([['a stale answer', 'surname'], ['a failed read', 'fail']])) {
    test(`settings: ${label} from the page's first status read, landing after a password change, does not undo it`, async ({ page }) => {
        await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E,
            authUser: true, authUserEmail: 'g.miller@myb-roster.local', getDocHold: true }; });
        await page.setViewportSize({ width: 390, height: 844 });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/settings.html');
        // The first reads are out and held; every read after this one is answered at once.
        await expect.poll(() => page.evaluate(() => typeof /** @type {any} */ (window).__E2E.releaseGetDoc)).toBe('function');
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.getDocHold = false; });
        await page.locator('#passwordChevron').click();   // nothing has reported yet, so the card is still shut
        await page.locator('#pwCurrent').fill('miller');
        await page.locator('#pwNew').fill('a-real-password-9');
        await page.locator('#pwConfirm').fill('a-real-password-9');
        await page.locator('#pwSaveBtn').click();
        await expect(page.locator('#pwFeedback')).toContainText('Password updated');
        await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');

        // …and now the first read lands, saying what was true before the change, or failing.
        await page.evaluate((late) => {
            const e = /** @type {any} */ (window).__E2E;
            if (late === 'fail') e.heldFailWith = true;
            e.releaseGetDoc();
        }, late);
        await expect(page.locator('#settingsSummary')).not.toHaveAttribute('data-tone', 'checking');
        await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
        await expect(page.locator('#passwordNudge')).toBeHidden();
        await expect(page.locator('#settingsSummaryItems')).not.toContainText('password');
    });
}

test('settings (signed in): the Pay Calculator Data pointer card renders and links to the backup card', async ({ page }) => {
    // A POINTER, not a second copy of the controls — see paycalc-transfer-card.js.
    await seedSession(page);
    await page.goto('/settings.html');
    const card = page.locator('#payDataCard');
    await expect(card).toBeVisible();
    // The card starts COLLAPSED now (v22.37) — it has no wrong state to warn about, so it shows a
    // count and waits to be asked. Its link is behind that, which is the journey a member takes.
    await expect(card.locator('a[href*="paycalc.html#payTransferCard"]')).toBeHidden();
    await page.locator('#payDataChevron').click();
    await expect(card.locator('a[href*="paycalc.html#payTransferCard"]')).toBeVisible();
});

// The card is for the members the Pay page admits (review, 24 Nov 2026): an Other Staff login was shown it, and its
// "Move your pay data" link, beside a drawer with no Pay pill and a page that refuses them. It asks the page's own
// rule (pay-audience.js over `payslipsShownTo`), so a Dispatcher, whom the page also refuses, loses it too. The
// people are INVENTED, never named.
for (const { who, arrange } of [
    { who: 'an Other Staff login', arrange: (/** @type {any} */ page) => withOtherStaff(page, 'Q. Example').then(() => seedSession(page, 'Q. Example')) },
    { who: 'an Other Staff login moved there from CEA', arrange: (/** @type {any} */ page) =>
        withOtherStaff(page, 'Q. Example', "roleHistory: [{ role: 'CEA', until: new Date(2026, 9, 1) }]").then(() => seedSession(page, 'Q. Example')) },
    { who: 'a Dispatcher', arrange: async (/** @type {any} */ page) =>
        seedSession(page, await withInventedMember(page, { rosterType: 'dispatcher', role: 'Dispatcher' })) },
]) {
    test(`settings: ${who} is not shown the Pay Calculator Data card`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await arrange(page);
        await page.goto('/settings.html');
        await expect(page.locator('#settingsSummary')).toBeVisible();
        await expect(page.locator('#settingsSummary'), 'the page reported every card').not.toHaveAttribute('data-tone', 'checking');
        await expect(page.locator('#payDataCard')).toBeHidden();
        await expect(page.locator('#payDataLabel'), 'nor its section label, over nothing').toBeHidden();
        await expect(page.locator('#installStepPay')).toBeHidden();
        expect(errors).toEqual([]);
    });
}

// ── THE DESKTOP AUDIT (7 Nov 2026) ──────────────────────────────────────────────────────────────

// SET3 — the to-do strip ran the page's width with three short lines stacked at its left, and the
// items named a thing to finish without leading to it. On a desktop they run along the strip now, and
// each is a link to the card that fixes it, opening that card on the way even after it was shut.
test('settings: on a desktop the to-dos run along the strip, and each one opens its card', async ({ page }) => {
    await openSettings(page, { configured: false, forcePush: true });   // two to-dos: password, notifications
    await page.setViewportSize({ width: 1366, height: 768 });
    const items = page.locator('#settingsSummaryItems a');
    await expect(items).toHaveText(['Set your own password', 'Turn on notifications']);
    // The WORDS' tops, not the boxes': under a thumb each link is a 44px target round its line of text.
    const tops = await page.locator('#settingsSummaryLine, #settingsSummaryItems a').evaluateAll(els => els.map(el => {
        const r = document.createRange(); r.selectNodeContents(el); return Math.round(r.getBoundingClientRect().top);
    }));
    expect(tops.length, 'premise: the line and its two to-dos').toBe(3);
    expect(Math.max(...tops) - Math.min(...tops), 'the count and its to-dos share one row').toBeLessThanOrEqual(6);

    await page.locator('#notifChevron').click();   // the card opened itself; the member shuts it
    expect(await cardOpen(page, 'notifBody')).toBe(false);
    const stepsBefore = await page.evaluate(() => history.length);
    await items.nth(1).click();
    await expect.poll(() => cardOpen(page, 'notifBody'), { message: 'the link opens the card it names' }).toBe(true);
    await expect(page.locator('#notificationsCard')).toBeInViewport();
    await expect(page.locator('#notifChevron'), 'the keyboard goes with the eye').toBeFocused();
    // Each to-do was a step of its own in Back, so leaving Settings took a press for every one looked at (27 Dec 2026).
    await expect(page).toHaveURL(/settings\.html$/);
    expect(await page.evaluate(() => history.length), 'nothing added to Back').toBe(stepsBefore);
});

// ── THE PAY REMINDER IS PROMISED ONLY WHERE IT IS SENT (whole-app check, 17 Nov 2026) ───────────────
// It goes to CEA and CES (functions/pay-reminder.js) and the card promised it to everybody: its subtitle,
// its list, and the line that says what turning on brings.
/** Settings for `name`, on an Android phone where push exists and has not been asked about yet.
 *  @param {import('@playwright/test').Page} page @param {string} name @param {{ permission?: string, installed?: boolean }} [o] */
async function settingsWithPush(page, name, { permission = 'default', installed = false } = {}) {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMemberSession(page, name);
    await page.addInitScript(({ permission, installed }) => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true,
            value: 'Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' });
        if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
        Object.defineProperty(window, 'Notification', { value: { permission, requestPermission: async () => permission }, configurable: true });
        if (installed) {
            // The installed app: `display-mode: standalone`, which a browser tab never matches.
            const real = window.matchMedia.bind(window);
            window.matchMedia = (q) => (q.includes('display-mode: standalone')
                ? /** @type {any} */ ({ matches: true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false })
                : real(q));
        }
    }, { permission, installed });
    await page.goto('/settings.html');
    await expect(page.locator('#settingsSummary')).toBeVisible();
    if (!(await cardOpen(page, 'notifBody'))) await page.locator('#notifChevron').click();
}

for (const [grade, gets] of /** @type {const} */ ([['CEA', true], ['CES', true], ['Dispatcher', false]])) {
    test(`settings: a ${grade} member is ${gets ? 'promised' : 'not promised'} the pay reminder — subtitle, list and status line`, async ({ page }) => {
        await settingsWithPush(page, await withInventedMember(page, grade === 'Dispatcher' ? { rosterType: 'dispatcher', role: grade } : { role: grade }));
        await expect(page.locator('#notifToggleHeader .hint')).toHaveText(
            gets ? 'This device only: new documents, and a pay reminder on pay cut-off day'
                : 'This device only: new documents', { useInnerText: true });
        await expect(page.locator('#notifKindPay')).toBeVisible({ visible: gets });
        // The status line points at the list, which is the member's own — so it never names the pay reminder.
        await expect(page.locator('#notifStatusMsg')).toHaveText('Select “Turn on notifications” to get the ones listed above.');
    });
}

// ── TURNING ON ENDS IN A RECORD, AND TURNING OFF REMOVES IT (test audit, 22 Dec 2026) ───────────────────────────
// No browser test turned notifications on and had it WORK (the test browser runs no service worker), so "✓ On" with
// nothing saved — a device never sent a notice — passed every test. The worker's push manager is stood in for here, an
// INVENTED endpoint and keys; the rest is the app's own, and what is asserted is what was WRITTEN, and to which document.
test('settings: Turn on notifications saves this device\'s subscription under the signed-in account, and Turn off removes it', async ({ page }) => {
    const ENDPOINT = 'https://push.example.invalid/e2e-device-1';
    const docPath = `pushSubscriptions/${createHash('sha256').update(ENDPOINT).digest('hex').slice(0, 20)}`;
    await page.addInitScript((endpoint) => {
        const w = /** @type {any} */ (window);
        /** @type {any} */ let live = null;
        const subscription = () => ({
            endpoint,
            getKey: (/** @type {string} */ k) => new Uint8Array(k === 'p256dh' ? [1, 2, 3] : [4, 5, 6]).buffer,
            unsubscribe: async () => { live = null; w.__pushUnsubscribes = (w.__pushUnsubscribes || 0) + 1; return true; },
        });
        const registration = { pushManager: {
            getSubscription: async () => live,
            subscribe: async (/** @type {any} */ o) => {
                (w.__pushSubscribes = w.__pushSubscribes || []).push({ userVisibleOnly: o.userVisibleOnly, keyBytes: o.applicationServerKey.length });
                return (live = subscription());
            },
        } };
        if (navigator.serviceWorker) Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => Promise.resolve(registration) });
    }, ENDPOINT);
    await settingsWithPush(page, await withInventedMember(page), { permission: 'granted' });
    const pushWrites = () => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => /^pushSubscriptions\//.test(w.path))
        .map((/** @type {any} */ w) => ({ path: w.path, merge: w.merge, endpoint: w.data.endpoint, keys: w.data.keys, owner: w.data.owner,
            fields: Object.keys(w.data).sort() })));
    await expect(page.locator('#notifStatusChip')).toHaveText('Off');
    expect(await pushWrites(), 'premise: nothing is saved before the member asks').toEqual([]);
    await page.locator('#notifEnableBtn').click();
    await expect(page.locator('#notifStatusChip')).toHaveText('✓ On');
    await expect(page.locator('#notifDisableBtn')).toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__pushSubscribes), 'one subscription, visible notices only, under the app\'s 65-byte key')
        .toEqual([{ userVisibleOnly: true, keyBytes: 65 }]);
    // The stand-in's uid is the member's own address; the keys are 1,2,3 and 4,5,6 in base64.
    expect(await pushWrites(), 'the record the server sends to: this device\'s endpoint and keys, owned by the signed-in account').toEqual([{
        path: docPath, merge: false, endpoint: ENDPOINT, keys: { p256dh: 'AQID', auth: 'BAUG' }, owner: 'q.example',
        fields: ['endpoint', 'keys', 'owner', 'subscribedAt'],
    }]);
    await page.locator('#notifDisableBtn').click();
    await expect(page.locator('#notifStatusChip')).toHaveText('Off');
    await expect(page.locator('#notifEnableBtn')).toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__pushUnsubscribes), 'the browser\'s own subscription is ended').toBe(1);
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths || []),
        { message: 'the server\'s record of this device was not removed' }).toEqual([docPath]);
});

// ── THE ADMIN'S OWN NOTIFICATIONS ARE LISTED TO THE ADMIN ALONE (owner, 26 Nov 2026) ─────────────────
// Password reset is everybody's; Reset requests and the Error Log go to the admin's devices only
// (functions/admin-recipients.js), so the card and its ? panel name them to the admin and nobody else.
for (const who of ['a member', 'another admin', 'the master admin']) {
    test(`settings: Password reset is listed to everybody, Reset requests to admins, the Error Log to the master admin — ${who}`, async ({ page }) => {
        const isAdmin = who !== 'a member', isMaster = who === 'the master admin';
        const name = isMaster ? CONFIG.MASTER_ADMIN : isAdmin ? await withSecondAdmin(page) : await withInventedMember(page);
        await settingsWithPush(page, name);
        await expect(page.locator('#notifKinds')).toContainText('Password reset');
        await expect(page.locator('#notifKindResetRequests')).toBeVisible({ visible: isAdmin });
        await expect(page.locator('#notifKindErrorLog')).toBeVisible({ visible: isMaster });
        await page.locator('#notificationsCard .btn-card-tips').click();
        const tips = page.locator('#tipsLbBody');
        await expect(tips).toContainText('Password reset');
        await expect(tips.getByText('Reset requests')).toHaveCount(isAdmin ? 1 : 0);
        await expect(tips.getByText('Error Log')).toHaveCount(isAdmin ? 1 : 0);
    });
}

// THE BLOCKED STEPS ARE READ OUT (owner, 26 Nov 2026): they sat outside the card's live region, so a screen reader
// heard "To allow them:" and nothing after it.
test('settings: the blocked steps are inside the same live region as the status line', async ({ page }) => {
    await settingsWithPush(page, await withInventedMember(page), { permission: 'denied' });
    for (const id of ['notifStatusMsg', 'notifDeniedMsg']) {
        expect(await page.locator(`#${id}`).evaluate(el => el.closest('[aria-live]')?.id), id).toBe('notifLive');
    }
});

// THE INSTALLED APP HAS NO ADDRESS BAR (whole-app check, 17 Nov 2026). On Android the blocked route said "tap the padlock
// in Chrome" — and the home screen app has no address bar to tap. There the permission is the app's own, in the phone's
// settings, as an iPhone's is; a browser tab keeps the address bar's site icon — described, not named a padlock, since
// Chrome drew it as two sliders from 2023 (18 Nov 2026).
for (const [where, installed, says] of /** @type {const} */ ([
    ['the home screen app', true, 'On Android: open your phone’s Settings → Apps, find MYB Roster (the name under its icon), and turn on Notifications. Then come back to this page — it updates by itself.'],
    ['a browser tab', false, 'On Android: tap the icon at the left of the address bar (a padlock or two sliders) → Site settings → Notifications → Allow. Then come back to this page — it updates by itself.'],
])) {
    test(`settings: blocked on Android, ${where} is told the route that exists there`, async ({ page }) => {
        await settingsWithPush(page, await withInventedMember(page), { permission: 'denied', installed });
        await expect(page.locator('#notifDeniedMsg')).toHaveText(says);
        await expect(page.locator('#notifStatusMsg')).toHaveText('Notifications are blocked on this device, so this page can’t turn them on. To allow them:');
    });
}

// ALLOWED IN THE PHONE'S SETTINGS, THEN BACK TO THE PAGE (22 Nov 2026). The card read once, at open, so a
// member who followed its own steps came back to "Blocked" until they reloaded. It re-reads when the page
// is visible again (and on a back/forward-cache restore, and a permission change — notif-card.test.mjs).
test('settings: notifications allowed outside the page are seen on coming back, without a reload', async ({ page }) => {
    await settingsWithPush(page, await withInventedMember(page), { permission: 'denied' });
    await expect(page.locator('#notifStatusChip')).toHaveText('Blocked');
    await expect(page.locator('#notifEnableBtn')).toBeHidden();
    await page.evaluate(() => {
        /** @type {any} */ (window.Notification).permission = 'default';     // allowed again in the phone's settings
        document.dispatchEvent(new Event('visibilitychange'));                // …and the member comes back
    });
    await expect(page.locator('#notifStatusChip')).toHaveText('Off');
    await expect(page.locator('#notifEnableBtn')).toBeVisible();
    await expect(page.locator('#notifDeniedMsg')).toBeHidden();
});

// A BLOCKED BELL SAYS SO WHEN TAPPED (whole-app check, 17 Nov 2026). It wore 🔕 — the same as "off" — and a tap did
// nothing: the browser will not ask again, and only a screen reader heard "blocked". It now says where it is fixed:
// on Settings, the card on the page under the drawer (18 Nov 2026 — it gave the menu route to the page the reader
// was already on); anywhere else, the menu route there.
test('settings: the drawer\'s bell, blocked, says where notifications are allowed again', async ({ page }) => {
    await settingsWithPush(page, await withInventedMember(page), { permission: 'denied' });
    await page.locator('#navMenuBtn').click();
    const bell = page.locator('#navNotifBell');
    await expect(bell).toHaveAttribute('data-notif-state', 'denied');
    await bell.click();
    const panel = page.locator('#navInfoLightbox');
    await expect(panel).toHaveClass(/\bopen\b/);
    await expect(page.locator('#navInfoTitle')).toHaveText('Notifications blocked');
    await expect(page.locator('#navInfoIcon'), 'the bell is no document').not.toHaveAttribute('data-page', 'doc');
    await expect(page.locator('#navInfoBody')).toContainText('the bell can’t switch them on. The Notifications card on this page says how to allow them.');
    await expect(page.locator('#navInfoBody')).not.toContainText('☰ → Settings');

    await page.goto('/');                                       // the same device, on the Calendar
    await page.locator('#navMenuBtn').click();
    await expect(bell).toHaveAttribute('data-notif-state', 'denied');
    await bell.click();
    await expect(page.locator('#navInfoBody')).toContainText('the bell can’t switch them on. ☰ → Settings → Notifications says how to allow them.');
});

// A BELL WHOSE TURN-ON FAILS SAYS SO (owner, 26 Nov 2026). Permission granted, and the subscription still not made —
// here because the test browser runs no service worker, so notif.js gives up on it at its limit. The bell said nothing
// and fell back to 🔕; it now names the direction while it works and then opens the drawer's info panel with the
// Settings card's own failure line.
test('settings: the drawer\'s bell says "turning on…" while it works, and why when the turn-on fails', async ({ page }) => {
    test.setTimeout(60_000);
    await settingsWithPush(page, await withInventedMember(page), { permission: 'granted' });
    await page.locator('#navMenuBtn').click();
    const bell = page.locator('#navNotifBell');
    await expect(bell).not.toHaveAttribute('data-notif-state', 'loading', { timeout: 15_000 });   // the first read gives up on the worker too
    await bell.click();
    await expect(bell).toHaveAttribute('aria-label', 'Notifications — turning on…');
    await expect(page.locator('#navInfoLightbox')).toHaveClass(/\bopen\b/, { timeout: 20_000 });
    await expect(page.locator('#navInfoTitle')).toHaveText('Couldn’t turn notifications on');
    await expect(page.locator('#navInfoBody')).toHaveText('Couldn’t turn notifications on. Check your connection and try again — if it keeps failing, contact the admin.');
});

// The blocked-notification route on a laptop (laptop polish, 13 Nov 2026): "Site settings → Notifications
// → Allow" broke after "Site settings", so the next line began "→ Notifications", which reads as a stray
// arrow. The route is one unit now (`.nav-path`, notif-card.js), so no line of the message starts with one.
// Lines are read the way a reader meets them: each character's own box, grouped by the line it sits on.
test('settings: a blocked notification\'s route never starts a line with an arrow, on a laptop or a phone', async ({ page }, info) => {
    // A phone's own route too (27 Dec 2026): its words were one run of text, and at 360px a line began "→ Site settings".
    const phone = isTouchProject(info);
    await page.setViewportSize(phone ? { width: 360, height: 780 } : { width: 1280, height: 593 });
    if (phone) await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (Linux; Android 13; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36' });
        if (!('PushManager' in window)) Object.defineProperty(window, 'PushManager', { value: function () {}, configurable: true });
        Object.defineProperty(window, 'Notification', { value: { permission: 'denied' }, configurable: true });
    });
    await page.addInitScript(() => {
        try { Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'denied' }); } catch { /* no Notification */ }
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/settings.html');
    const msg = page.locator('#notifDeniedMsg');
    await expect(msg).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const lines = await msg.evaluate(el => {
        /** @type {{ top: number, text: string }[]} */
        const out = [];
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const text = n.textContent || '';
            for (let i = 0; i < text.length; i++) {
                const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1);
                const box = r.getClientRects()[0]; if (!box) continue;
                let line = out.find(l => Math.abs(l.top - box.top) < 6);
                if (!line) { line = { top: box.top, text: '' }; out.push(line); }
                line.text += text[i];
            }
        }
        return out.sort((a, b) => a.top - b.top).map(l => l.text.trim());
    });
    expect(lines.length, 'premise: the message wraps').toBeGreaterThan(1);
    expect(lines.filter(l => l.startsWith('→')), `a line starts with an arrow: ${JSON.stringify(lines)}`).toEqual([]);
});

// ── THE ABOUT PANEL'S PAGE LINKS LEAVE NO DEAD STEP IN BACK (18 Nov 2026) ───────────────────────────────────────
// "Calendar" (then "View staff roster") was a plain link inside the open panel, which holds a history entry with this page's address:
// the Calendar stacked on top of it, and Back from there came back to that entry — Settings again, with the next Back
// doing nothing. The panel's page links now REPLACE its entry, on every page that has one (about-lightbox.js, through
// overlay.js `followLinkOutOf`). Playwright runs with the back/forward cache off, so Back reloads here, as a phone
// does whenever the page holds a database connection.
test('settings: the About panel\'s "Calendar" link — one Back returns to Settings, and the next leaves it', async ({ page }) => {
    await page.goto('/railcard-guide.html');                   // where the member came from
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#navMenuBtn').click();
    await page.locator('#navPanelBrand').click();               // the drawer's head opens About
    const about = page.locator('#iconLightbox');
    await expect(about).toHaveClass(/\bopen\b/);
    await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null),
        { message: 'premise: the panel holds its own Back entry' }).toBe(true);
    await about.getByRole('link', { name: 'Calendar', exact: true }).click();
    await expect(page.locator('.calendar-day').first(), 'the link opened the Calendar').toBeVisible({ timeout: 15_000 });
    await page.goBack();
    await expect(page).toHaveURL(/\/settings\.html$/);
    expect(await page.evaluate(() => history.state?.mybOverlay ?? null),
        'Back landed on the panel\'s own entry, whose next Back nothing answers').toBeNull();
    await page.goBack();
    await expect(page, 'one more Back leaves Settings').toHaveURL(/\/railcard-guide\.html$/);
});

// A PRESS ON SAVE IS SAVE'S (the stylesheet audit, 22 Dec 2026). Remove is a full-width act 8px under what stands above it, and kept a
// 6px reach from when it was a small word, so the one destructive act on the page answered in the gap. And from 1024px the
// things to finish were 36px pills on a touch tablet too.
test('settings: Remove answers inside its own edge only, and a tablet\'s things to finish are a thumb tall', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await page.locator('#contactChevron').click();
    const remove = page.locator('#workEmailRemoveBtn');
    await expect(remove).toBeVisible();
    await remove.evaluate(el => el.scrollIntoView({ block: 'center' }));
    expect(await remove.evaluate(el => {
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2;
        return { over: el.contains(document.elementFromPoint(x, r.top - 3)), itself: el.contains(document.elementFromPoint(x, r.top + 3)), tall: r.height >= 44 };
    }), 'a press 3px above Remove is not Remove').toEqual({ over: false, itself: true, tall: true });
});
test('settings: at a tablet\'s width a thing to finish is 36px drawn and 44px reached, with 10px of its strip above and below', async ({ page }) => {
    await openSettings(page, { configured: false, noPush: true });
    await page.setViewportSize({ width: 1100, height: 800 });
    const pill = page.locator('.settings-summary-items a').first();
    await expect(pill).toBeVisible();
    expect(await pill.evaluate(el => {
        const r = el.getBoundingClientRect(), x = r.left + r.width / 2, at = (/** @type {number} */ y) => el.contains(document.elementFromPoint(x, y));
        const strip = /** @type {Element} */ (el.closest('.settings-summary')).getBoundingClientRect();
        return { drawn: Math.round(r.height), above: at(r.top - 3), below: at(r.bottom + 3), room: [Math.round(r.top - strip.top), Math.round(strip.bottom - r.bottom)] };
    })).toEqual({ drawn: 36, above: true, below: true, room: [10, 10] });
});

// ══ THE SETTINGS AUDIT (27 Dec 2026) ══ Each of these failed on v31.32.

const OWN_EMAIL = { memberName: 'G. Miller', workEmail: 'g.miller@chilternrailways.co.uk', updatedAt: Date.parse('2026-11-03') };
/** Open a card that may already be open. @param {import('@playwright/test').Page} page @param {string} body @param {string} chevron */
const openBody = async (page, body, chevron) => { if (!(await cardOpen(page, body))) await page.locator(chevron).click(); };

// SIGN OUT ASKED ABOUT A TYPED WORK EMAIL, AND NOTHING ELSE DID: a menu pill, the header's logo and "Move Your Pay Data" took it.
test('settings: every way off the page asks about a work email typed and not saved', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('g.miller2');
    await openBody(page, 'payDataBody', '#payDataChevron');
    const asked = page.getByRole('alertdialog', { name: 'Leave without saving?' });
    const ways = {
        'a menu pill': async () => { if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click(); await page.locator('#navPanel a[href*="admin.html"]').first().click(); },
        'the header’s logo': () => page.locator('#appIcon').click(),
        'a link on the page': () => page.locator('#payDataBody a.btn-action').click(),
    };
    for (const [way, go] of Object.entries(ways)) {
        await go();
        await expect(asked, way).toBeVisible();
        await asked.getByRole('button', { name: 'Keep editing' }).click();
        await expect(asked).toBeHidden();
        await page.keyboard.press('Escape');   // the menu, where it was the way
        await expect(page.locator('#workEmailInput'), `${way}: kept, to be saved`).toHaveValue('g.miller2');
    }
    // Answered, it goes; and with nothing typed nothing is asked.
    await page.locator('#appIcon').click();
    await asked.getByRole('button', { name: 'Leave without saving' }).click();
    await page.waitForURL(u => !u.pathname.endsWith('settings.html'));
    await page.goto('/settings.html');
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller');
    await page.locator('#appIcon').click();
    await page.waitForURL(u => !u.pathname.endsWith('settings.html'));   // a question would have held it here
});

// "Remove saved email" emptied the box, whatever was in it: an address typed before the press went with the saved one.
test('settings: Remove takes the saved address and keeps a different one already typed', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller');
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('gareth.miller');
    await page.locator('#workEmailRemoveBtn').click();
    await page.getByRole('alertdialog', { name: 'Remove your work email?' }).getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.locator('#contactStatusChip')).toHaveText('Not saved');
    await expect(page.locator('#workEmailInput')).toHaveValue('gareth.miller');
    await expect(page.locator('#contactFeedback')).toHaveText('Your saved email is removed. The address in the box is not saved yet — select Save email to save it.');
});

// A Save and a Remove out together left the card saying whichever answered last, not which the server took last.
test('settings: Remove waits for a Save on its way, and Save for a Remove', async ({ page, context }) => {
    await openSettings(page, { configured: true, noPush: true });
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller');
    await openBody(page, 'contactBody', '#contactChevron');
    const [save, remove] = [page.locator('#workEmailSaveBtn'), page.locator('#workEmailRemoveBtn')];
    await page.locator('#workEmailInput').fill('g.miller2');
    await context.setOffline(true);
    await save.click();
    await expect(save).toHaveText('Saving…');
    await expect(remove).toBeDisabled();
    await context.setOffline(false);
    await expect(remove).toBeEnabled();
    await expect(save).toBeEnabled();
    await context.setOffline(true);
    await remove.click();
    await page.getByRole('alertdialog', { name: 'Remove your work email?' }).getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(remove).toBeDisabled();
    await expect(save).toBeDisabled();
    await context.setOffline(false);
    await expect(save).toBeEnabled();
});

// BACK puts a typed address back in the box after the card has filled it, with no event: it stood under "✓ Saved — last updated…",
// and signing out lost it without asking.
test('settings: an address Back puts in the box is not called saved, and signing out asks about it', async ({ page }) => {
    await openSettings(page, { configured: true, noPush: true });
    await openBody(page, 'contactBody', '#contactChevron');
    await page.locator('#workEmailInput').fill('gareth.miller');
    page.on('dialog', d => d.accept());   // the browser's own "Leave site?", where it asks one
    await page.goto('/fip-guide.html');
    await page.goBack();
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await openBody(page, 'contactBody', '#contactChevron');
    const put = await page.locator('#workEmailInput').inputValue();
    test.skip(put !== 'gareth.miller', 'this browser put nothing back');
    await expect(page.locator('#contactFeedback')).not.toContainText('Saved');
    await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    await expect(page.getByRole('alertdialog', { name: 'Sign out without saving?' })).toBeVisible();
});

// AN ADDRESS SAVED WITH NO SIGNAL is on this device and not the server's: it read "✓ Saved", under "✓ You’re all set".
test('settings: a saved email still waiting for signal says so, and is asked again until it has gone', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-04T09:00:00Z') });
    await page.addInitScript(row => { /** @type {any} */ (window).__E2E = { getDocData: { 'staffContact/': { ...row, __pendingWrite: true }, 'passwordStatus/': { passwordSetAt: Date.parse('2026-08-01') } } }; }, OWN_EMAIL);
    await openSettings(page, { noPush: true });
    await expect(page.locator('#contactStatusChip')).toHaveText('Not sent yet');
    await expect(page.locator('#contactFeedback')).toHaveText('This address is waiting for signal. It is held on this device and sends by itself.');
    await expect(page.locator('#workEmailInput')).toHaveValue('g.miller');
    await expect(page.locator('#settingsSummary')).not.toHaveAttribute('data-tone', 'all-set');
    await page.evaluate(row => { /** @type {any} */ (window).__E2E.getDocData['staffContact/'] = row; }, OWN_EMAIL);
    await page.clock.runFor(10_500);
    await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
    await expect(page.locator('#contactFeedback')).toHaveText('✓ Saved — last updated 3 November 2026');
    await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'all-set');
});

// Asked again every ten seconds, the same answer opened the card each time and read its line out again.
test('settings: a card put away while its address waits for signal stays away, and its line is said once', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-04T09:00:00Z') });
    await page.addInitScript(row => { /** @type {any} */ (window).__E2E = { getDocData: { 'staffContact/': { ...row, __pendingWrite: true }, 'passwordStatus/': { passwordSetAt: Date.parse('2026-08-01') } } }; }, OWN_EMAIL);
    await openSettings(page, { noPush: true });
    await expect(page.locator('#contactFeedback')).toContainText('waiting for signal');
    expect(await cardOpen(page, 'contactBody'), 'premise: it opened itself').toBe(true);
    await page.evaluate(() => {
        const w = /** @type {any} */ (window); w.__writes = 0;
        new MutationObserver(m => { w.__writes += m.length; }).observe(/** @type {Node} */ (document.getElementById('contactFeedback')), { childList: true, characterData: true, subtree: true });
    });
    await page.locator('#contactChevron').click();
    for (let i = 0; i < 2; i++) await page.clock.runFor(10_500);
    expect.soft(await cardOpen(page, 'contactBody'), 'it opened again by itself').toBe(false);
    expect.soft(await page.evaluate(() => /** @type {any} */ (window).__writes), 'the same line was written, and so read out, again').toBe(0);
});

// The Password card opened itself on a failed check and said nothing; and nothing was asked again until Settings was reopened.
for (const [why, fail, email, password] of /** @type {const} */ ([
    ['no signal', true, 'Couldn’t check your saved email — check your connection.', 'Couldn’t check whether you have set your own password — check your connection.'],
    ['a refusal', 'permission-denied', 'Couldn’t check your saved email — you may have been signed out. Please sign in again.', 'Couldn’t check whether you have set your own password — you may have been signed out. Please sign in again.'],
])) {
    test(`settings: two failed checks each say why (${why}), and are made again when the signal is back`, async ({ page }) => {
        await page.addInitScript(f => { /** @type {any} */ (window).__E2E = { failGetDoc: f }; }, fail);
        await openSettings(page, { configured: true, noPush: true });
        await expect(page.locator('#contactFeedback')).toHaveText(email);
        await expect(page.locator('#pwFeedback')).toHaveText(password);
        expect(await cardOpen(page, 'passwordBody'), 'open, with something to say').toBe(true);
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDoc = false; window.dispatchEvent(new Event('online')); });
        await expect(page.locator('#contactStatusChip')).toHaveText('✓ Saved');
        await expect(page.locator('#passwordStatusChip')).toHaveText('✓ Password set');
        await expect(page.locator('#pwFeedback')).toHaveText('');
        await expect(page.locator('#settingsSummary')).toHaveAttribute('data-tone', 'all-set');
    });
}

// A member with a password of their own changed it, and was left in three empty boxes whose Cancel took the "✓" away.
test('settings: changing a password a second time folds the form away and keeps its answer', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, authUserEmail: 'g.miller@myb-roster.local' }; });
    await openSettings(page, { configured: true, noPush: true });
    await openBody(page, 'passwordBody', '#passwordChevron');
    await page.locator('#pwChangeBtn').click();
    await page.locator('#pwCurrent').fill('miller');
    await page.locator('#pwNew').fill('a-real-password-9');
    await page.locator('#pwConfirm').fill('a-real-password-9');
    await page.locator('#pwShowAll').check();
    await page.locator('#pwSaveBtn').click();
    await expect(page.locator('#pwFeedback')).toHaveText('✓ Password updated. Use it the next time you sign in.');
    await expect(page.locator('#pwForm')).toBeHidden();
    await expect(page.locator('#pwSettled')).toBeVisible();
    await expect(page.locator('#pwChangeBtn')).toBeFocused();
    await page.locator('#pwChangeBtn').click();
    await expect(page.locator('#pwFeedback'), 'the last change’s answer, not this one’s').toHaveText('');
    await expect(page.locator('#pwCancelBtn')).toBeVisible();
    await expect(page.locator('#pwCurrent'), 'masked for whoever types next, though the last one was shown').toHaveAttribute('type', 'password');
});

// Password's and Pay Calculator Data's ? were opened by no browser test. A title is its card's name (tips-content.test.mjs).
test('settings: each of the five ? opens its own panel, and Escape closes it', async ({ page }) => {
    await openSettings(page, { iphone: true });   // an iPhone, so the Install card shows
    const panel = page.locator('#tipsLightbox.visible');
    for (const [key, title] of [['work-email', 'Work Email'], ['password', 'Password'], ['notifications', 'Notifications'], ['install', 'Install on this device'], ['pay-data', 'Pay Calculator Data']]) {
        await openCardTips(page, key);
        await expect(panel, key).toHaveAttribute('aria-label', title);
        expect(await panel.locator('.tips-lb-item').count(), `${key}: its lines are there`).toBeGreaterThan(2);
        await page.keyboard.press('Escape');
        await expect(panel, key).toHaveCount(0);
    }
});

// SOMEBODY THE PAY CALCULATOR DOES NOT PRICE was told in two places that installing keeps their pay figures.
test('settings: an Other Staff login is told nothing about pay figures, on the Install card or in its panel', async ({ page }) => {
    await withOtherStaff(page, 'V. Example');
    await seedMemberSession(page, 'V. Example');
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15' });
        delete (/** @type {any} */ (window)).PushManager;
        Object.defineProperty(window, 'Notification', { value: undefined, configurable: true });
    });
    await page.goto('/settings.html');
    await expect(page.locator('#deviceCard')).toBeVisible();
    expect(await cardOpen(page, 'deviceBody'), 'premise: an iPhone’s one to-do, open').toBe(true);
    expect(await page.locator('#deviceBody').innerText()).not.toMatch(/pay/i);
    await page.locator('#deviceCard .btn-card-tips').click();
    await expect(page.locator('#tipsLbBody')).toBeVisible();
    expect(await page.locator('#tipsLbBody').innerText()).not.toMatch(/pay/i);
});

// "Turn off" becomes "Turn on" in the same place, so somebody who double-taps everything turned them straight back on.
test('settings: a double tap on Turn off leaves them off', async ({ page }, info) => {
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        const sub = () => ({ endpoint: 'https://push.example.invalid/e2e-device-2', getKey: () => new Uint8Array([1, 2, 3]).buffer, unsubscribe: async () => { live = null; return true; } });
        /** @type {any} */ let live = sub();
        w.__pushSubscribes = 0;
        const registration = { pushManager: { getSubscription: async () => live, subscribe: async () => { w.__pushSubscribes++; return (live = sub()); } } };
        if (navigator.serviceWorker) Object.defineProperty(navigator.serviceWorker, 'ready', { configurable: true, get: () => Promise.resolve(registration) });
    });
    await settingsWithPush(page, await withInventedMember(page), { permission: 'granted' });
    const off = page.locator('#notifDisableBtn');
    await off.scrollIntoViewIfNeeded();
    const box = await off.boundingBox();
    if (!box) throw new Error('premise: Turn off is on the screen');
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    // The second half once the button has turned, which is quick: nothing here waits for a server.
    if (isTouchProject(info)) { await page.touchscreen.tap(x, y); await expect(page.locator('#notifEnableBtn')).toBeVisible(); await page.touchscreen.tap(x, y); }
    else await page.mouse.dblclick(x, y, { delay: 40 });
    await page.waitForTimeout(400);
    await expect(page.locator('#notifStatusChip')).toHaveText('Off');
    expect(await page.evaluate(() => /** @type {any} */ (window).__pushSubscribes), 'nothing turned them back on').toBe(0);
});
