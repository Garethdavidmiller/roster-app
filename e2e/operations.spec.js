/**
 * operations.spec.js — Operations (operations.html): who may open it, the upload cards' shape, the dropdowns, the Needs attention strip, and the page offline.
 */
import { test, expect } from './fixtures.js';
import { collectFatalErrors, seedSession, isTouchProject } from './helpers.js';
import { CONFIG } from '../roster-data.js';

test('operations: shows the in-place login when not signed in', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.goto('/operations.html');
    // No redirect any more (Option B) — the shared login overlay is injected in place.
    await expect(page).toHaveURL(/operations\.html/);
    await expect(page.locator('#loginOverlay')).toBeVisible();
    expect(errors, 'Uncaught JS exceptions triggering operations redirect').toHaveLength(0);
});

// ── A MANAGER IS NOT THE ADMIN (audit, 22 Dec 2026) ──────────────────────────────────────────────
// Operations is the admin's alone (auth-policy.js → PAGE_POLICIES.operations): it resets passwords, lists who has
// no account by NAME, and writes every grade's roster. The policy's own tests say a manager is refused, and
// auth.spec.js opens the page as an Other Staff login — but the manager is the tier that is one word away from
// being let in (`role: ['admin', 'manager']`, as Admin's is), and no browser test opened the page as one.
test('operations: a manager is sent to Admin, which is theirs, and never sees the page', async ({ page }) => {
    const errors = collectFatalErrors(page);
    const manager = CONFIG.MANAGER_NAMES[0];
    expect(CONFIG.ADMIN_NAMES, 'premise: a manager who is not also the admin').not.toContain(manager);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, manager);
    await page.goto('/operations.html');
    await expect(page).toHaveURL(/\/admin\.html/);
    await expect(page.locator('#rosterUploadCard'), 'none of the Operations page is here').toHaveCount(0);
    await expect(page.locator('#adminRoleCard'), 'Admin admits a manager: no refusal card').toBeHidden();
    expect(errors).toEqual([]);
});

// ── NOT ADMIN'S SAVED-CHANGES MACHINERY (Nov 2026 review, import-client-11's Operations half) ────
// Operations imported admin-overrides.js for one function, loadOverrides, which returns at once on this
// page (it has no member picker and no Saved Changes list) — and the import brought a dozen of Admin's
// modules with it. The roster import re-reads nothing here, and none of them loads.
// The Annual Leave sheet's Save writes through Admin's own checked commit, and loads the store only once
// a check offers a Save (al-leave-save.js → preloadSaveStore), so a page load loads none of it.
test('operations: the page loads none of Admin\'s saved-changes modules', async ({ page }) => {
    const loaded = [];
    page.on('request', r => { const m = /\/((?:admin|operations)-[a-z-]+)\.js(?:\?|$)/.exec(r.url()); if (m) loaded.push(m[1]); });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#rosterUploadCard')).toBeVisible();
    expect(loaded, 'premise: the roster import still loads').toContain('operations-roster-upload');
    expect(loaded.filter(f => /^admin-(overrides|override-store|saved-changes|week-editor)$/.test(f))).toEqual([]);
});

// AN EMPTY STATUS LINE TAKES NO ROOM (laptop polish, 13 Nov 2026). Every upload card ends in a status line
// that is empty until something is said, and its 10px margin made an open card end 22px under its
// controls where it starts 12px over them. It stays in the page — it is a live region — and only its
// margin goes; when it speaks, the gap comes back with it.
test('operations: an open upload card ends as close under its controls as it starts over them', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const fb = page.locator('#huddleFeedback');
    await page.locator('#huddleChevron').click();   // the Daily Huddle starts folded, as every card does (owner, 10 Dec 2026)
    await expect(page.locator('#huddleUploadBtn')).toBeVisible();
    const gap = () => page.evaluate(() => {
        const btn = /** @type {Element} */ (document.getElementById('huddleUploadBtn')).getBoundingClientRect();
        const body = /** @type {Element} */ (document.getElementById('huddleFeedback')).parentElement?.getBoundingClientRect();
        return Math.round((body?.bottom ?? 0) - btn.bottom);
    });
    expect(await fb.evaluate(el => el.childNodes.length), 'premise: nothing has been said yet').toBe(0);
    const quiet = await gap();
    await fb.evaluate(el => { el.textContent = 'Uploaded.'; });
    const said = await gap();
    expect(said - quiet, 'a status line that speaks keeps its gap above it').toBeGreaterThanOrEqual(10 + 12);
    await fb.evaluate(el => { el.textContent = ''; });
    expect(await gap(), 'an empty one adds nothing under the button').toBe(quiet);
    expect(await fb.evaluate(el => getComputedStyle(el).marginTop)).toBe('0px');
});

// Desktop layout contract: the wrapper-column grid (v14.35) must keep the three
// publishing cards in the narrow LEFT column and the width-hungry cards (roster +
// monitoring) in the wide RIGHT column — not auto-placed into mismatched positions.
for (const width of [1280, 1440]) {
    test(`operations desktop @${width}px: cards land in the right columns, no overflow`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await seedSession(page, 'G. Miller');   // admin — passes the operations guard
        await page.goto('/operations.html');
        await expect(page).toHaveURL(/operations\.html$/);   // admin was NOT redirected out
        await expect(page.locator('#huddleUploadCard')).toBeVisible();

        const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(overflow, 'no horizontal overflow on desktop').toBeLessThanOrEqual(1);

        // The two columns must not overlap horizontally: every left-column (publishing)
        // card's right edge sits left of every right-column (roster + monitoring) card's
        // left edge. Comparing the columns to EACH OTHER (not the viewport centre) is
        // robust to the centred max-width:1100 container + narrow-left/wide-right split.
        // An auto-placement regression (the v14.31 symptom) would break this separation.
        const leftIds  = ['#huddleUploadCard', '#circularUploadCard', '#newsletterUploadCard'];
        const rightIds = ['#rosterUploadCard', '#accountStatusCard', '#errorLogCard', '#usageCard', '#pageSpeedCard', '#authSetupCard'];
        const boxesOf = async ids => Promise.all(ids.map(id => page.locator(id).boundingBox()));
        const leftBoxes  = await boxesOf(leftIds);
        const rightBoxes = await boxesOf(rightIds);
        const leftColumnRight = Math.max(...leftBoxes.map(b => b.x + b.width));
        const rightColumnLeft = Math.min(...rightBoxes.map(b => b.x));
        expect(leftColumnRight, 'left column must sit entirely left of the right column')
            .toBeLessThanOrEqual(rightColumnLeft + 1);
        // And the right (wide) column should genuinely be wider than the left (narrow) one.
        const rightWidth = rightBoxes[0].width, leftWidth = leftBoxes[0].width;
        expect(rightWidth, 'roster column should be wider than the publishing column').toBeGreaterThan(leftWidth);
    });
}

// …AND THE DATE CHIPS ARE TRUE OF NOW (an audit, 16 Dec 2026). A Huddle chip painted green at load went on saying
// yesterday's Huddle was today's the next morning, on a page the installed app resumed without a reload. A return to
// the tab repaints every chip against the clock (operations-status-chips.js → refresh), so it goes grey.
test('operations: a return to the tab the next day repaints the Huddle chip — yesterday’s is no longer green', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 10, 21, 0));
    await page.addInitScript((u) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docsByQuery: { huddles: [{ id: '2026-12-10', date: '2026-12-10', fileType: 'pdf', storageUrl: u }] } };
    }, 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/huddles%2F2026-12-10.pdf?alt=media');
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const chip = page.locator('#huddleDateChip');
    await expect(chip).toHaveText('for Thu 10 Dec');
    await expect(chip, 'premise: today’s Huddle is up, so green').toHaveClass(/ops-chip--ok/);
    await page.clock.setFixedTime(new Date(2026, 11, 11, 9, 0));   // the page left open overnight
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(chip, 'yesterday’s Huddle is a plain fact now').not.toHaveClass(/ops-chip--ok/);
    await expect(chip).toHaveText('for Thu 10 Dec');
});

// ── The app's own dropdown on Operations (v23.38) ──────────────────────────────────────────────
// select-sheet-parity.test.mjs proves the RULE — that every select is enhanced or declared native.
// It cannot prove the enhancement WORKS, and "the rule tested, the wiring not" is this repo's named
// blind spot. What only a browser answers is that the trigger opens the sheet, that a pick moves the
// value the consumer reads (`rosterTypeEl.value` in operations-roster-upload.js), and that the native
// select is still in the DOM holding it — both halves of progressive enhancement at once.
test('operations: the roster type is picked from the app\'s own sheet, and the pick reaches the select', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.evaluate(() => document.getElementById('rosterUploadBody')?.classList.add('open'));

    const trigger = page.locator('#rosterTypeTrigger');
    // The FACE, not the button. Since v23.39 the trigger also carries `.fieldpick-sizer`, a hidden
    // copy of the widest option that stops the control resizing when its value changes — so the
    // button's own text is the label TWICE ("CEA / BilingualCEA / Bilingual"). Reading the face is
    // also the honest assertion: it is the span a member actually sees.
    const face = page.locator('#rosterTypeTrigger .fieldpick-face');
    await expect(trigger).toBeVisible();
    await expect(face).toHaveText('CEA / Bilingual');
    // The value holder is still here, and out of the a11y tree — otherwise a screen reader would
    // find two controls for one value, one of them unreachable.
    await expect(page.locator('#rosterType')).toHaveAttribute('aria-hidden', 'true');

    await trigger.click();
    const sheet = page.locator('.picker-sheet');
    await expect(sheet).toBeVisible();
    await sheet.locator('.picker-opt', { hasText: 'Dispatchers' }).click();

    await expect(face).toHaveText('Dispatchers');
    await expect(page.locator('#rosterType')).toHaveValue('dispatcher');
});

test('operations: the account-status grade filter is enhanced too, and keeps focus somewhere visible', async ({ page }) => {
    // This one is built at RUNTIME, after the card's read returns, and its card rebuilds itself on
    // every reload — so the enhancement has to happen at construction rather than at page init.
    // The focus half is the reason the test exists: `filterSelect.focus()` was correct until the
    // enhancement made the select 1px and `aria-hidden`, at which point focusing it would send a
    // keyboard user off the visible page with nothing to say where they went.
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.evaluate(() => document.getElementById('accountStatusBody')?.classList.add('open'));

    const trigger = page.locator('#acctGradeFilterTrigger');
    const face = page.locator('#acctGradeFilterTrigger .fieldpick-face');   // see the sizer note above
    await expect(trigger).toBeVisible();
    await expect(face).toHaveText('All grades');

    await trigger.click();
    await page.locator('.picker-sheet .picker-opt', { hasText: /^CES$/ }).click();
    await expect(face).toHaveText('CES');
    await expect(page.locator('#acctGradeFilter')).toHaveValue('CES');

    // The trigger is a real Tab stop; the select it stands in front of deliberately is not.
    await expect(trigger).toHaveAttribute('type', 'button');
    await expect(page.locator('#acctGradeFilter')).toHaveAttribute('tabindex', '-1');
    await trigger.focus();
    await expect(trigger).toBeFocused();
});

// ── Needs attention strip (v22.03) ───────────────────────────────────────────────────────────
// The unit suite owns the arithmetic; these cover what only a browser can — that the REAL card
// loads feed the strip (a severed report call leaves every unit test green), that clean means
// ABSENT, and that an item genuinely opens the card it names.
//
// The reset rows ride the fixtures' per-path seam (getResetRequests is a plain collection read);
// the client errors ride the shared e2e.docs (getClientErrors is query-wrapped, and the stub
// serves queries from the shared array — both of its queries see the same rows, so an exact
// on-screen error count is the stub's artefact, not the app's: assert presence, not arithmetic).

test('operations: a clean page says, in one green line, that nothing needs attention', async ({ page }) => {
    // EVERY CARD THAT FEEDS THE STRIP HAS ANSWERED BEFORE ITS ABSENCE IS READ (test audit, 7 Nov
    // 2026). This asserted "hidden" as soon as the Account status card was on screen — which is
    // before any of the strip's three sources has loaded, so it passed against a page whose cards
    // had reported nothing yet, and would have passed against a strip that never rendered at all.
    // So all three are made to answer, and answer CLEAN: the reset requests, the error log, and the
    // account audit (whose endpoint is unreachable in this harness unless routed — the audit then
    // reports nothing, by design, which is not the all-clear this test is about).
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route('https://europe-west2-myb-roster.cloudfunctions.net/getAccountSetupGaps', route => route.fulfill({
        status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [], leavers: [] }),
    }));
    await page.goto('/operations.html');
    await expect(page.locator('#accountStatusCard')).toBeVisible();
    await expect(page.locator('#resetRequestsContent'), 'the reset requests answered').toContainText('No outstanding requests');
    await expect(page.locator('#errorLogContent'), 'the error log answered').toContainText('No errors recorded');
    await expect(page.locator('#authSetupGaps'), 'the account audit answered').toContainText('Everyone on the roster has a login');
    // Every item answered with nothing to do: ONE line says so, and nothing to tap (owner, 27 Nov 2026) —
    // on the shared status strip's green, as Settings says "You're all set" (owner, 29 Nov 2026).
    await expect(page.locator('#attentionStrip')).toHaveText('✓ Nothing needs your attention');
    await expect(page.locator('#attentionStrip a')).toHaveCount(0);
    await expect(page.locator('#attentionStrip')).toHaveAttribute('data-tone', 'all-set');
    const green = await page.evaluate(() => {
        const probe = document.createElement('div');
        // Satin's all-set strip (only, since 2.5): a breath of the app's green on white, as its other strips.
        probe.style.backgroundColor = 'color-mix(in oklab, var(--green) 9%, white)';
        document.body.append(probe);
        const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c;
    });
    await expect(page.locator('#attentionStrip'), 'not the green Settings\' summary wears').toHaveCSS('background-color', green);
});

test('operations: outstanding resets and errors surface in the strip, and an item opens its card', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => {
        window.__E2E = Object.assign(window.__E2E || {}, {
            docsByPath: { resetRequests: [
                { id: 'S. Siexample', memberName: 'S. Siexample', requestedAt: Date.now() - 3600e3, count: 2, provisioned: true },
                { id: 'M. Roexample', memberName: 'M. Roexample', requestedAt: Date.now() - 60e3, count: 1, provisioned: true },
            ] },
            docs: [
                { id: 'err1', memberName: 'G. Miller', page: 'admin.html', message: 'boom', stack: '', appVersion: 'x', userAgent: 'ua', timestamp: Date.now(), resolved: false },
            ],
        });
    });
    await page.goto('/operations.html');
    const strip = page.locator('#attentionStrip');
    await expect(strip).toBeVisible();
    await expect(strip).toContainText('Needs attention');
    await expect(strip, 'something to do is the status strip\'s amber, as on Settings').toHaveAttribute('data-tone', 'todo');
    // The full sentence is the ACCESSIBLE NAME; the visible pill is the card-header echo.
    await expect(strip.getByRole('link', { name: 'Password resets: 2 waiting' })).toBeVisible();
    await expect(strip.locator('a[href="#reset-requests"] .attn-count')).toHaveText('2');
    await expect(strip.getByRole('link', { name: /^Unresolved errors: / })).toBeVisible();

    // The jump: the error-log card is collapsed by default; the strip item must open it.
    await expect(page.locator('#errorLogBody')).not.toHaveClass(/open/);
    await page.locator('#attentionStrip a[href="#error-log"]').press('Enter');
    await expect(page.locator('#errorLogBody')).toHaveClass(/open/);
    // The page scrolled to the card and the keyboard stayed in the strip, screens above it.
    await expect(page.locator('#errorLogCard [aria-expanded]').first()).toBeFocused();
    // …and a REPEAT tap after the admin closes the card still works (same hash, no hashchange).
    await page.locator('#errorLogToggleHeader').click();
    await expect(page.locator('#errorLogBody')).not.toHaveClass(/open/);
    await page.locator('#attentionStrip a[href="#error-log"]').click();
    await expect(page.locator('#errorLogBody')).toHaveClass(/open/);
});

test('operations: resets alone show one item, and the strip never renders a zero', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => {
        window.__E2E = Object.assign(window.__E2E || {}, {
            docsByPath: { resetRequests: [
                { id: 'S. Siexample', memberName: 'S. Siexample', requestedAt: Date.now(), count: 1, provisioned: true },
            ] },
        });
    });
    await page.goto('/operations.html');
    const strip = page.locator('#attentionStrip');
    await expect(strip).toBeVisible();
    await expect(strip.getByRole('link', { name: 'Password resets: 1 waiting' })).toBeVisible();
    // The Error Log has answered, with none: until it has, its item is missing whatever the strip does with a zero.
    await expect(page.locator('#errorLogContent')).toContainText('No errors recorded');
    await expect(strip.locator('a[href="#error-log"]')).toHaveCount(0);
});

// A keyboard user on a strip link KEEPS it when the strip updates (Nov 2026 review). Every report
// rebuilt the strip, and one arrives on every return to the tab — so the link they had tabbed to was
// destroyed and focus fell to the page. The strip now changes an item's words in place.
test('operations: a strip link keeps keyboard focus when the strip updates under it', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { docs: [{ id: 'A. Haexample', requestedAt: Date.now() - 60_000, count: 1, provisioned: true }] };
    });
    await page.goto('/operations.html');
    const link = page.locator('#attentionStrip').getByRole('link', { name: 'Password resets: 1 waiting' });
    await link.focus();
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.docs.push({ id: 'K. Jeexample', requestedAt: Date.now(), count: 1, provisioned: true });
        document.dispatchEvent(new Event('visibilitychange'));       // back to the tab: the queue re-reads
    });
    const updated = page.locator('#attentionStrip').getByRole('link', { name: 'Password resets: 2 waiting' });
    await expect(updated).toBeVisible();
    await expect(updated, 'the re-report destroyed the focused link').toBeFocused();
});

// ── OFFLINE: A READ THE CACHE ANSWERED IS A FAILED LOAD (settings-ops-1, Nov 2026) ──────────────
// Offline, Firestore does not fail a read: it answers from this device's cache, as of whenever it last
// heard, an empty queue included, and every card painted that as the server's answer. So the admin met
// "✓ No outstanding requests" beside a member who was locked out, with nothing on the strip, and
// Account status said "0/51" on a device that had never held the table. `docsFromCache` is that cache
// answer. The readers now refuse it, so each card's own "Couldn't load … Try again" answers instead.

/**
 * A refusal is its card's to answer, so none reaches the Error Log as a bug: no uncaught error or
 * rejection (what error-reporter.js listens for), and no `clientErrors` record written.
 * @param {import('@playwright/test').Page} page @param {string[]} pageErrors from collectFatalErrors
 */
async function expectNothingForTheErrorLog(page, pageErrors) {
    expect(pageErrors, 'an escaped error is what the Error Log records').toEqual([]);
    const logged = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || [])
        .filter((/** @type {any} */ w) => w.path === 'clientErrors').map((/** @type {any} */ w) => w.data?.message));
    expect(logged, 'nothing written to the Error Log').toEqual([]);
}

test('operations offline: an empty reset queue from the cache says it could not load, not "No outstanding requests"', async ({ page }) => {
    const pageErrors = collectFatalErrors(page);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { docs: [], docsFromCache: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const queue = page.locator('#resetRequestsContent');
    await expect(queue).toContainText('Couldn’t load the password reset requests — check your connection.');
    await expect(queue, 'a cache that never heard of a request is not "nothing outstanding"').not.toContainText('No outstanding requests');
    await expect(queue.locator('.card-retry-btn'), 'the card offers its retry (the card itself stays collapsed)').toHaveText('Try again');
    await expect(page.locator('#resetRequestsCountChip')).toHaveText('');
    // …and the strip says so too (owner, 10 Nov 2026): the card stays closed, so a strip with no
    // reset item read exactly like "nothing outstanding".
    await expect(page.locator('#attentionStrip').getByRole('link', { name: 'Password resets: couldn’t check' }),
        'a queue that could not be read is not absent from the strip, like a clean one').toBeVisible();
    await expectNothingForTheErrorLog(page, pageErrors);
});

test('operations offline: Account status from the cache says it could not load, not "0/51"', async ({ page }) => {
    const pageErrors = collectFatalErrors(page);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { docs: [], docsFromCache: true }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const accounts = page.locator('#accountStatusContent');
    await expect(accounts).toContainText('Couldn’t load the account status — check your connection.');
    await expect(accounts.locator('.acct-summary'), 'no "0/51" from a table the device may never have held').toHaveCount(0);
    await expectNothingForTheErrorLog(page, pageErrors);
});

test('operations offline: a re-read the cache answers says "couldn’t check" on the strip, rather than vouching for it', async ({ page }) => {
    const pageErrors = collectFatalErrors(page);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { docsByPath: { resetRequests: [
            { id: 'A. Haexample', requestedAt: Date.now() - 60_000, count: 1, provisioned: true },
        ] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const strip = page.locator('#attentionStrip');
    await expect(strip.getByRole('link', { name: 'Password resets: 1 waiting' }), 'premise: the server\'s answer is on the strip').toBeVisible();

    // The phone wakes with no signal: the page re-reads on its return, and the cache answers with the
    // copy it holds — which could be hours old, and says nothing of a request made since.
    await page.evaluate(() => {
        /** @type {any} */ (window).__E2E.docsFromCache = true;
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('#resetRequestsContent')).toContainText('Couldn’t load the password reset requests');
    await expect(page.locator('.rr-row')).toHaveCount(0);
    await expect(page.locator('#resetRequestsCountChip')).toHaveText('');
    // The old count is not restated, and the item is not withdrawn either — withdrawn read as clean
    // from outside the closed card (owner, 10 Nov 2026).
    const item = strip.locator('a[href="#reset-requests"]');
    await expect(item, 'an unknown count says it could not check').toHaveAccessibleName('Password resets: couldn’t check');
    await expect(item.locator('.attn-count')).toHaveText('couldn’t check');
    await expect(item.locator('.attn-count'), 'not the count\'s alarm red').toHaveClass(/attn-count--unchecked/);
    // …and the class does what it says: the PAINTED colour is not a count's. (The class alone proves nothing
    // if the rule that recolours it loses to the counted chip's.) The alarm is a counted chip IN the strip.
    const painted = await item.locator('.attn-count').evaluate((el) => getComputedStyle(el).color);
    const alarm = await page.evaluate(() => {
        const li = document.createElement('li'), a = document.createElement('a'), s = document.createElement('span');
        a.className = 'attn-item';
        s.className = 'card-year-chip attn-count';
        a.append(s);
        li.append(a);
        /** @type {Element} */ (document.querySelector('#attentionStrip .attn-items')).append(li);
        const c = getComputedStyle(s).color;
        li.remove();
        return c;
    });
    expect(painted, 'a failed check is painted in the count\'s alarm red').not.toBe(alarm);
    await expectNothingForTheErrorLog(page, pageErrors);
});

test('operations offline: App speed, Usage and the Error Log refuse a cached answer too', async ({ page }) => {
    const pageErrors = collectFatalErrors(page);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { docsFromCache: true,
            // A cached copy for every card, so one that ignored where its answer came from would paint
            // it: speed samples, page views and an unresolved error.
            getDocData: { 'analytics/perf_': { samples: { '25_64|calendar|ready|lt500ms|standalone|4g': 300 } }, 'analytics/pv_': { counts: { calendar: 1284 } } },
            docsByPath: { resetRequests: [], staffContact: [], passwordStatus: [] },
            docs: [{ id: 'err1', memberName: 'G. Miller', page: 'admin.html', message: 'boom', stack: '', appVersion: 'x', userAgent: 'ua', timestamp: Date.now(), resolved: false }],
        };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#pageSpeedContent')).toContainText('Couldn’t load the app’s speed — check your connection.');
    await expect(page.locator('#usageContent')).toContainText('Couldn’t load the usage figures — check your connection.');
    await expect(page.locator('#errorLogContent')).toContainText('Couldn’t load the error log — check your connection.');
    await expect(page.locator('#errorLogCountChip')).toHaveText('');
    await expect(page.locator('#attentionStrip a[href="#error-log"]')).toHaveCount(0);
    await expectNothingForTheErrorLog(page, pageErrors);
});

test('operations: the upload and Read roster buttons take the navy ring on the white card, not the gold one', async ({ page }, info) => {
    // Gold is ~1.5:1 on a light surface — under the 3:1 a focus indicator needs. The ring is drawn
    // only for a keyboard, so no screenshot sees it: this reads the outline each button actually gets.
    test.skip(isTouchProject(info), 'a keyboard ring');
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#huddleChevron').click();   // the Daily Huddle starts folded (owner, 10 Dec 2026)
    await expect(page.locator('#huddleUploadBtn')).toBeVisible({ timeout: 10000 });
    const navy = await page.evaluate(() => {
        const el = document.createElement('i'); el.style.color = 'var(--primary-blue)'; document.body.append(el);
        const c = getComputedStyle(el).color; el.remove(); return c;
    });
    // They are disabled until a file is chosen; the ring is the subject here, so they are let in.
    await page.evaluate(() => ['huddleUploadBtn', 'circularUploadBtn', 'newsletterUploadBtn', 'rosterParseBtn']
        .forEach(id => { const b = /** @type {HTMLButtonElement|null} */ (document.getElementById(id)); if (b) b.disabled = false; }));
    await page.keyboard.press('Tab');
    for (const id of ['huddleUploadBtn', 'rosterParseBtn']) {
        const btn = page.locator(`#${id}`);
        await btn.evaluate(el => el.closest('.card-collapsible-body')?.classList.add('open'));
        await btn.focus();
        expect(await btn.evaluate(el => ({ visible: el.matches(':focus-visible'), colour: getComputedStyle(el).outlineColor })),
            `#${id}'s ring is the light-surface navy`).toEqual({ visible: true, colour: navy });
    }
});

test('operations: the small things on a desk — the file button matches its field, and a capped hint does not orphan a word', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'the desk layout');
    await page.setViewportSize({ width: 1366, height: 900 });
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.evaluate(() => document.getElementById('circularUploadBody')?.classList.add('open'));
    const label = page.locator('label[for="circularFileInput"]');
    const field = page.locator('#circularUploadBody .date-trigger');
    await expect(field).toBeVisible({ timeout: 10000 });
    const edge = (/** @type {import('@playwright/test').Locator} */ loc) => loc.evaluate(el => {
        const cs = getComputedStyle(el); return { radius: cs.borderTopLeftRadius, width: cs.borderTopWidth, colour: cs.borderTopColor };
    });
    // The corner and the edge's width; Satin (only, since 2.5) draws both edges as an inset shadow, and the button's words
    // are navy where the date's are ink, so the border's own colour (currentColor) is not the edge any more.
    const shape = async (/** @type {import('@playwright/test').Locator} */ loc) => { const e = await edge(loc); return { radius: e.radius, width: e.width }; };
    expect(await shape(label), '"Choose file" wears the corner and edge of the date field beside it').toEqual(await shape(field));
    // Where the engine has it: `pretty` is progressive, and an engine without it wraps as before. Safari's
    // engine (the one with `hanging-punctuation`) wraps normally by design: shared.css → --wrap-prose.
    if (await page.evaluate(() => CSS.supports('text-wrap-style', 'pretty') && !CSS.supports('hanging-punctuation', 'first'))) {
        expect(await page.locator('#errorLogCard .hint').evaluate(el => getComputedStyle(el).textWrapStyle),
            'a capped card hint balances its last lines').toBe('pretty');
    }
    await expect(page.locator('#errorLogCard .hint'), 'and names no touch verb on a desk').not.toContainText(/\btap\b/i);
});
