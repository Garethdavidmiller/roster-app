/**
 * operations-error-log.spec.js — Operations: the Error Log, its Resolves, and what it puts on the strip.
 */
import { test, expect } from './fixtures.js';
import { seedSession, patchAnalyticsClient } from './helpers.js';

// v26.04 — the admin's Error Log notification (functions/error-log-notify.js) opens operations.html#error-log.
// Tapped while Operations is ALREADY open it only changes the hash, so the card opened over the entries read
// at page load: "2 new" beside a log without them. The card re-reads on the tap itself (operations-errors.js),
// from the hash the event CARRIED — the page's deep link strips location.hash in the same event.
test('operations: an Error Log tap on an OPEN page re-reads the log, and a second tap still lands', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#errorLogContent')).toContainText('No errors recorded');

    const logged = (/** @type {string} */ id, /** @type {string} */ message) =>
        ({ id, memberName: 'A. Haexample', page: 'admin', message, appVersion: '26.04', resolved: false, timestamp: Date.now() });
    await page.evaluate((row) => {
        /** @type {any} */ (window).__E2E.docs = [row];
        location.hash = '#error-log';
    }, logged('n1', 'boom after the tap'));
    await expect(page.locator('#errorLogBody')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#errorLogContent')).toContainText('boom after the tap');
    // Followed, then stripped — so the next tap is a CHANGE of hash, not a repeat of one.
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('');

    await page.evaluate((row) => {
        /** @type {any} */ (window).__E2E.docs.push(row);
        location.hash = '#error-log';
    }, logged('n2', 'bang on the second tap'));
    await expect(page.locator('#errorLogContent')).toContainText('bang on the second tap');
});

// ── The Needs-attention strip must not survive its own card (v23.36) ────────────────────────────
// `operations-attention.js`'s whole design is that the strip CANNOT disagree with the card it
// points at: it runs no reads, and every count arrives from the card that owns the data. The Error
// Log broke that by re-invoking itself twice — the resolve-all refresh and the retry button — with
// the `onAttention` callback dropped, so the refreshed render set the header chip correctly and
// told the strip nothing.
//
// Both directions are asserted because they cost different things. A stale count after a
// resolve-all is visible nonsense the admin can reload away. The retry case is the expensive one
// and is silent: a failed load reports nothing (correctly — unknown is not zero), so after a
// successful retry the strip does not exist AT ALL over a card listing errors, which is the page's
// own index of what needs doing stating that nothing does.
//
// This is the only level that can see it — `operations-attention.js`'s unit tests are of the pure
// decision, and it was never the decision that was wrong.
const ATTN_ERRS = [
    { id: 'e1', memberName: 'A. Haexample', page: 'calendar', message: 'boom one', appVersion: '23.36', resolved: false, timestamp: Date.now() - 60_000 },
];

test('operations attention: resolving every error clears the strip, not just the chip', async ({ page }) => {
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { authUser: true, docs: rows };
    }, ATTN_ERRS);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');

    const strip = page.locator('#attentionStrip');
    await expect(strip).toContainText('Unresolved errors');
    await expect(page.locator('#errorLogCountChip')).toHaveText('1');

    // What the in-place refresh will read back: the server now has nothing.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docs = []; });
    await page.locator('.error-resolve-all-btn').click();

    await expect(page.locator('#errorLogContent')).toContainText('No errors recorded');
    await expect(page.locator('#errorLogCountChip')).toHaveText('');
    // The chip and the strip are two voices for one fact. With `opts` dropped the strip kept
    // "Unresolved errors 1" over a card saying there are none.
    await expect(strip).not.toContainText('Unresolved errors');
});

test('operations attention: a refresh that FAILS withdraws the strip item, as it clears the chip (v25.06)', async ({ page }) => {
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { authUser: true, docs: rows };
    }, ATTN_ERRS);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const strip = page.locator('#attentionStrip');
    await expect(strip).toContainText('Unresolved errors');
    // Resolve-all succeeds… and the in-place refresh that follows cannot read.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocs = true; });
    await page.locator('.error-resolve-all-btn').click();
    await expect(page.locator('#errorLogContent')).toContainText("Couldn’t load the error log");
    await expect(page.locator('#errorLogCountChip')).toHaveText('');
    await expect(strip, 'an unknown count is not still "1 unresolved error" above a failed panel').not.toContainText('Unresolved errors');
});

test('operations attention: a retry after a failed load still reaches the strip', async ({ page }) => {
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { authUser: true, docs: rows, failGetDocs: true };
    }, ATTN_ERRS);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');

    // A failed read reports NOTHING rather than a reassuring zero, so the strip has no error item.
    await expect(page.locator('#errorLogContent')).toContainText("Couldn’t load the error log");
    await expect(page.locator('#attentionStrip')).not.toContainText('Unresolved errors');

    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocs = false; });
    await page.locator('#errorLogContent .card-retry-btn').click();

    await expect(page.locator('#errorLogCountChip')).toHaveText('1');
    // The false all-clear: the card lists errors and the strip did not exist at all.
    await expect(page.locator('#attentionStrip')).toContainText('Unresolved errors');
});

/**
 * Serve the Error Log its rows from the page, and optionally hold or refuse each Resolve — by patching
 * analytics-client.js as it is served, through the one route `stubUsageReads` and `stubPerfReads` share
 * (helpers.js → `patchAnalyticsClient`): "truncated" said over three rows, not over the hundred the cap
 * takes, and one Resolve held while another is not. LOUD on a missing anchor, so a renamed function
 * fails here, not silently.
 * `window.__E2E.errorRows` replaces the rows for every later read; `resolveGate(id)` runs before each
 * Resolve's write, so a test can hold one open or make it fail. No stub Firebase user: neither card
 * needs one, and without it the account audit and the sign-in counts stop before they fetch anything.
 * @param {import('@playwright/test').Page} page
 * @param {Array<{id: string, message: string, resolved?: boolean, memberName?: string, page?: string, context?: string}>} rows
 * @param {{ truncated?: boolean, resolvedTruncated?: boolean }} [o]
 */
async function stubErrorLog(page, rows, { truncated = false, resolvedTruncated = undefined } = {}) {
    await page.addInitScript(({ rows, truncated, resolvedTruncated }) => {
        const w = /** @type {any} */ (window);
        const ts = (/** @type {number} */ ms) => ({ toDate: () => new Date(ms), toMillis: () => ms });
        w.__E2E = { ...(w.__E2E || {}), errorRows: rows,
            // `resolvedTruncated` is left out unless a test sets it: an older reader does not send it.
            errorLog: () => ({ truncated, ...(resolvedTruncated === undefined ? {} : { resolvedTruncated }),
                errors: w.__E2E.errorRows.map((/** @type {any} */ r, /** @type {number} */ i) => ({
                    memberName: 'A. Haexample', page: 'calendar', appVersion: '25.64', resolved: false, ...r,
                    timestamp: ts(Date.now() - (i + 1) * 60_000) })) }) };
    }, { rows, truncated, resolvedTruncated });
    // Through helpers.js's one analytics-client.js route, so it composes with the Usage and App Speed stubs.
    await patchAnalyticsClient(page, 'error-log', '    async function getClientErrors() {', ' return globalThis.__E2E.errorLog();');
    await patchAnalyticsClient(page, 'error-log-resolve', '    async function resolveClientError(id) {',
        ' if (globalThis.__E2E.resolveGate) await globalThis.__E2E.resolveGate(id);');
}

// ── A CAPPED ERROR LOG COUNTS WHAT IT SAW, AS A FLOOR (Nov 2026 review) ─────────────────────────
// Slow-save diagnostics are listed and never counted, but they take places in the 100-row cap like
// anything else. The chip and the strip both read "100+" over two real errors, and over a cap holding
// none the chip was EMPTY while the strip still said "100+" — two voices, two answers. Both are spelled
// from one pair: how many errors were seen, and whether entries were left unloaded.
// NONE SEEN, MORE NOT LOADED (owner's call, 16 Dec 2026): "0+" read as nonsense on a folded card, so the
// chip is BLANK (operations-errors.js → errorChipText) and the strip says it in words, "more to load"
// (operations-attention.js → attentionBadge). Blank on the chip is not "all clear": the strip still lists it.
// Each its own message: the log folds the SAME fault into one row (v28.79), and three slow saves are three readings.
const DIAG = (/** @type {string} */ id) => ({ id, message: `Slow save (diagnostic) — 9s, token 40ms (${id})` });
for (const [label, rows, badge, strip] of /** @type {Array<[string, any[], string, RegExp]>} */ ([
    ['two errors among the diagnostics read "2+", not "100+"', [DIAG('d1'), { id: 'e1', message: 'boom one' }, DIAG('d2'), { id: 'e2', message: 'boom two' }, DIAG('d3')], '2+', /Unresolved errors\s*2\+/],
    ['a cap of diagnostics alone leaves the chip blank, and the strip says there are more to load', [DIAG('d1'), DIAG('d2'), DIAG('d3')], '', /Unresolved errors\s*more to load/],
])) {
    test(`operations attention: ${label}`, async ({ page }) => {
        await stubErrorLog(page, rows, { truncated: true });
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html#error-log');
        await expect(page.locator('#errorLogContent .error-truncation-note')).toContainText('3 of them slow-save diagnostics');
        await expect(page.locator('#errorLogCountChip')).toHaveText(badge);
        await expect(page.locator('#attentionStrip .attn-item')).toHaveText(strip);
    });
}

// ── A CUT RESOLVED LIST SAYS SO (routed from pwa, Nov 2026) ─────────────────────────────────────
// Past 200 resolved records the read takes an unordered 200, so the card lists the newest of THAT 200,
// not necessarily the newest. The reader says when (`resolvedTruncated`, pwa-5); the card says so
// once, where the resolved rows begin (at the end when none is listed) — and nothing at all when the
// flag is false or absent.
const OPEN_ROW = { id: 'e1', message: 'boom one' };
const RESOLVED_ROWS = [OPEN_ROW, { id: 'r1', message: 'old one', resolved: true }, { id: 'r2', message: 'old two', resolved: true }];
for (const [label, rows, flag, order] of /** @type {const} */ ([
    ['says so where the resolved rows begin', RESOLVED_ROWS, true, ['open', 'note', 'resolved', 'resolved']],
    ['says so at the end when no resolved row is listed', [OPEN_ROW], true, ['open', 'note']],
    ['says nothing when the list was not cut', RESOLVED_ROWS, false, ['open', 'resolved', 'resolved']],
    ['says nothing to a reader that sends no flag', RESOLVED_ROWS, undefined, ['open', 'resolved', 'resolved']]])) {
    test(`operations errors: a cut resolved list ${label}`, async ({ page }) => {
        await stubErrorLog(page, /** @type {any} */ (rows), { resolvedTruncated: flag });
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html#error-log');
        await expect(page.locator('#errorLogContent .error-row')).toHaveCount(rows.length);
        const seen = await page.locator('#errorLogContent > *').evaluateAll(els => els.map(e =>
            e.classList.contains('error-resolved-cap-note') ? 'note'
                : e.classList.contains('error-row--resolved') ? 'resolved' : e.classList.contains('error-row') ? 'open' : null).filter(Boolean));
        expect(seen).toEqual(order);
        if (order.includes('note')) await expect(page.locator('#errorLogContent .error-resolved-cap-note'))
            .toHaveText('More than 200 resolved errors — the resolved entries shown may not be the most recent.');
    });
}

// ── ONE ROW'S RESOLVE HANDS THE FOCUS ON, AND SAYS THE ROW'S OWN WORDS (an audit, 16 Dec 2026) ─────────────
// A keyboard Resolve disabled the focused button, so the focus fell to <body> and the admin started again from the
// top of the page; the live region said "Error from unknown"; and "Waiting on you · 2" went on saying 2 until the
// next read. Now the focus moves to the next Resolve still waiting, else to the list itself; a session that named
// nobody is "name not known", as the row says; and the group's count goes down at once (operations-errors.js).
test('operations error log: a keyboard Resolve moves the focus to the next Resolve and says whose it was', async ({ page }) => {
    await stubErrorLog(page, [{ id: 'e1', message: 'boom one', memberName: 'unknown' }, { id: 'e2', message: 'boom two' }]);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const rows = page.locator('#errorLogContent .error-row');
    await expect(rows).toHaveCount(2);
    await expect(page.locator('#errorLogContent .error-group-label--open')).toHaveText('Waiting on you · 2');
    await rows.nth(0).locator('.error-resolve-btn').focus();
    await page.keyboard.press('Enter');
    await expect(rows.nth(0)).toHaveClass(/error-row--resolved/);
    await expect(rows.nth(1).locator('.error-resolve-btn'), 'on to the next fault still waiting, not back to the top').toBeFocused();
    await expect(page.locator('#errorLogContent [role="status"]').first(), 'the row\'s own words, never "Error from unknown"')
        .toHaveText('Error marked resolved — name not known');
    await expect(page.locator('#errorLogContent .error-group-label--open'), 'the group counts down at once').toHaveText('Waiting on you · 1');
    await page.keyboard.press('Enter');
    await expect(rows.nth(1)).toHaveClass(/error-row--resolved/);
    await expect(page.locator('#errorLogContent'), 'nothing left waiting: the list itself').toBeFocused();
    await expect(page.locator('#errorLogContent [role="status"]').first()).toHaveText('Error from A. Haexample marked resolved');
});

// ── RETURNING TO THE TAB READS THE ERROR LOG AGAIN (owner's call, 16 Dec 2026 — O3) ─────────────────────────
// The installed app resumes a page left open for days without a reload, so the Error Log's count — and the
// strip's, which it feeds — was whatever it was when the page was opened. A return to the tab now reads it again
// through the same options as the first read, so the strip follows (operations-app.js → visibilitychange).
test('operations error log: returning to the tab reads the log again, and the strip follows', async ({ page }) => {
    await stubErrorLog(page, [{ id: 'e1', message: 'boom one' }]);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#errorLogCountChip')).toHaveText('1');
    await expect(page.locator('#attentionStrip a[href="#error-log"]')).toContainText('1');
    await page.evaluate(() => {
        /** @type {any} */ (window).__E2E.errorRows = [{ id: 'e1', message: 'boom one' }, { id: 'e2', message: 'boom two' }];
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(page.locator('#errorLogCountChip'), 'read again on the return').toHaveText('2');
    await expect(page.locator('#attentionStrip a[href="#error-log"]'), 'and the strip with it').toContainText('2');
});

/** Hold every Resolve before its write; `window.__E2E.calls` lists them, oldest first, each with
 *  `res()` / `rej(err)` to land it. @param {import('@playwright/test').Page} page */
const holdResolves = (page) => page.addInitScript(() => {
    const w = /** @type {any} */ (window);
    w.__E2E.calls = [];
    w.__E2E.resolveGate = (/** @type {string} */ id) => new Promise((res, rej) => w.__E2E.calls.push({ id, res, rej }));
});
const ERR_ROWS = [{ id: 'e0', message: 'boom zero' }, { id: 'e1', message: 'boom one' }, { id: 'e2', message: 'boom two' }];

// ── AN ERROR LOG RESOLVE OF UNKNOWN OUTCOME IS NOT A FAILURE (Nov 2026 review) ──────────────────
// AUTH_AND_SESSIONS 22. A Resolve abandoned at a sign-out may still land, and the page's write gate
// refuses every later write until reload — so "✗ Failed — try again" sent the admin into a refusal
// that said the same thing every time. Both write paths now say which kind it was, and stay off.
test('operations error log: a Resolve signed out mid-write is unconfirmed, not failed, and stays off', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E.failSetCode = 'auth/signed-out-during-request'; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const first = page.locator('.error-row').first();
    await first.locator('.error-resolve-btn').click();
    await expect(first).toContainText('signed out before this resolve was confirmed');
    await expect(first.locator('.error-resolve-btn')).toBeDisabled();
    // The gate refuses the next write before it is sent — and the row says that, not "Failed".
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failSetCode = null; });
    const second = page.locator('.error-row').nth(1);
    await second.locator('.error-resolve-btn').click();
    await expect(second).toContainText('An earlier change on this page was not confirmed');
    await expect(second.locator('.error-resolve-btn')).toBeDisabled();
});

test('operations error log: "Resolve all shown" signed out mid-write is unconfirmed, and stays off', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E.failSetCode = 'auth/signed-out-during-request'; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const all = page.locator('.error-resolve-all-btn');
    await all.click();
    await expect(page.locator('.error-log-toolbar')).toContainText('signed out before this batch of resolves was confirmed');
    await expect(all).toBeDisabled();
    await expect(all).not.toContainText('try again');
});

// ── A RESOLVE FROM AN OLDER LIST DOES NOT SPEAK FOR THE NEWER ONE (slow-save audit, 14 Dec 2026) ──
// A row's Resolve counts down the list it was pressed in. When it lands after the card has read again (a
// notification tap), that list is gone — and its count went on into the chip and the attention strip, over a
// newer list that says something else.
test('operations error log: a Resolve that lands after a re-read has the list read again, and never counts down the newer one', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS);
    await holdResolves(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const chip = page.locator('#errorLogCountChip');
    await expect(chip).toHaveText('3');
    await page.locator('.error-row').first().locator('.error-resolve-btn').click();   // e0 — held
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.calls.length)).toBe(1);
    // A fourth error arrives, and the card reads again (the notification tap's re-read).
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        w.__E2E.errorRows = [...w.__E2E.errorRows, { id: 'e3', message: 'boom three' }];
        location.hash = '#elsewhere';
        location.hash = '#error-log';
    });
    await expect(chip, 'premise: the newer read').toHaveText('4');
    // The old list's Resolve lands, so the newest list is stale about that one row and the card reads once more: three left.
    // The old list's own count would have been two.
    await page.evaluate(() => {
        const w = /** @type {any} */ (window), chipEl = /** @type {HTMLElement} */ (document.getElementById('errorLogCountChip'));
        w.__counts = [];
        new MutationObserver(() => w.__counts.push(chipEl.textContent)).observe(chipEl, { childList: true, characterData: true, subtree: true });
        w.__E2E.errorRows = w.__E2E.errorRows.map((/** @type {any} */ r) => (r.id === 'e0' ? { ...r, resolved: true } : r));
        w.__E2E.calls[0].res();
    });
    await expect(page.locator('.error-row', { hasText: 'boom zero' }), 'the row resolved is drawn resolved').toHaveClass(/error-row--resolved/);
    await expect(chip).toHaveText('3');
    expect(await page.evaluate(() => /** @type {any} */ (window).__counts), 'the older list\'s count overwrote the newer one').not.toContain('2');
    await expect(page.locator('#attentionStrip .attn-item')).toHaveText(/Unresolved errors\s*3/);
});

// ── "RESOLVE ALL SHOWN" NAMES THE ROWS THAT FAILED (Nov 2026 review) ────────────────────────────
// It matched its results BY INDEX against the shown list, which a row's own Resolve finishing in the
// meantime replaces with a shorter one — so the card blamed a neighbour, and "try again" re-stamped a
// row that had resolved while dropping the one that had not.
test('operations error log: "Resolve all shown" retries the row that failed, not its neighbour', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS);
    await holdResolves(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    await page.locator('.error-row').first().locator('.error-resolve-btn').click();   // e0's own Resolve — held
    await page.locator('.error-resolve-all-btn').click();                              // e0, e1, e2 — held
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.calls.map((/** @type {any} */ c) => c.id))).toEqual(['e0', 'e0', 'e1', 'e2']);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.calls[0].res());    // the row's own write lands first…
    await expect(page.locator('.error-row').first()).toHaveClass(/error-row--resolved/);   // …and prunes the list
    await page.evaluate(() => {
        const [, b0, b1, b2] = /** @type {any} */ (window).__E2E.calls;
        b0.res(); b1.rej(new Error('e2e: refused')); b2.res();                       // e1 genuinely fails
    });
    const all = page.locator('.error-resolve-all-btn');
    await expect(page.locator('.error-log-toolbar [role="alert"]')).toHaveText('2 resolved. 1 didn’t resolve — check your connection and try again.');
    await expect(all).toHaveText('✓ Resolve all shown (1)');
    await all.press('Enter');
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.calls.slice(4).map((/** @type {any} */ c) => c.id)),
        { message: 'the retry must be for the row that failed' }).toEqual(['e1']);
    await expect(page.locator('.error-log-toolbar [role="alert"]'), 'the last try\'s failure over the new one').toHaveCount(0);
    // Pressed with the keyboard: the button goes with the list, and the focus had fallen to the page.
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.__E2E.errorRows = []; w.__E2E.calls.at(-1).res(); });
    await expect(page.locator('#errorLogContent')).toContainText('No errors recorded');
    await expect(page.locator('#errorLogContent')).toBeFocused();
});

test('operations error log: one person who met a fault twice is one person, not "and 1 more"', async ({ page }) => {
    await stubErrorLog(page, ['t1', 't2'].map(id => ({ id, message: 'met twice', page: 'admin.html', memberName: 'A. Haexample' })));
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    await expect(page.locator('.error-row .error-chip--seen')).toHaveText('Seen 2 times · 1 person');
    await expect(page.locator('.error-who')).toHaveText('A. Haexample');
});

// "✗ Failed — try again" stood on the button for three seconds and was gone, and never said why.
test('operations error log: a Resolve that fails says why beside it, for as long as it is true', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS);
    await holdResolves(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const row = page.locator('.error-row').first(), resolve = row.locator('.error-resolve-btn');
    await resolve.press('Enter');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.calls[0].rej(Object.assign(new Error('no'), { code: 'permission-denied' })));
    await expect(row.locator('[role="alert"]')).toHaveText('Couldn’t resolve this — you may have been signed out. Please sign in again.');
    await expect(resolve).toHaveText('✓ Resolve');
    await expect(resolve).toBeFocused();
    await resolve.press('Enter');
    await expect(row.locator('[role="alert"]')).toHaveCount(0);
});

test('operations error log: a fault half resolved says how many of its reports are left', async ({ page }) => {
    await stubErrorLog(page, ['h1', 'h2', 'h3'].map(id => ({ id, message: 'the same fault', page: 'admin.html' })));
    await holdResolves(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const heading = page.locator('.error-group-label--open');
    await expect(heading).toHaveText('Waiting on you · 1 (3 reports)');
    await page.locator('.error-row .error-resolve-btn').click();
    await page.evaluate(() => { const c = /** @type {any} */ (window).__E2E.calls; c[0].res(); c[1].rej(new Error('no')); c[2].rej(new Error('no')); });
    await expect(page.locator('.error-row [role="alert"]')).toHaveText('Couldn’t resolve these — check your connection and try again.');
    await expect(heading).toHaveText('Waiting on you · 1 (2 reports)');
    await expect(page.locator('.error-row .error-resolve-btn')).toHaveText('✓ Resolve all 2');
});

test('operations error log: a batch failure that the row\'s own Resolve made good is not reported', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS);
    await holdResolves(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    await page.locator('.error-row').first().locator('.error-resolve-btn').click();
    await page.locator('.error-resolve-all-btn').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.calls.length)).toBe(4);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.calls[0].res());
    await expect(page.locator('.error-row').first()).toHaveClass(/error-row--resolved/);
    await page.evaluate(() => {
        const w = /** @type {any} */ (window);
        const [, b0, b1, b2] = w.__E2E.calls;
        w.__E2E.errorRows = [];                                    // what the refresh will read back
        b0.rej(new Error('e2e: refused')); b1.res(); b2.res();      // e0's batch write fails — but e0 IS resolved
    });
    await expect(page.locator('#errorLogContent')).toContainText('No errors recorded');
});

// ── "RESOLVE ALL SHOWN" SAYS WHAT IT RESOLVED (whole-app check, 17 Nov 2026) ─────────────────────
// The chip and the strip leave slow-save diagnostics out of the error count, and the screen-reader line
// after a Resolve all counted every entry as an error: "3 errors resolved" for two errors and a diagnostic.
for (const [label, rows, said] of /** @type {const} */ ([
    ['errors and a diagnostic', [{ id: 'e1', message: 'boom one' }, DIAG('d1'), { id: 'e2', message: 'boom two' }], '2 errors and 1 slow-save diagnostic resolved'],
    ['diagnostics alone', [DIAG('d1'), DIAG('d2')], '2 slow-save diagnostics resolved'],
    ['one error', [{ id: 'e1', message: 'boom one' }], '1 error resolved'],
])) {
    test(`operations error log: "Resolve all shown" over ${label} says what it resolved`, async ({ page }) => {
        await stubErrorLog(page, [...rows]);
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html#error-log');
        await expect(page.locator('.error-row')).toHaveCount(rows.length);
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.errorRows = []; });   // what the refresh reads back
        await page.locator('.error-resolve-all-btn').click();
        await expect(page.locator('#errorLogContent')).toContainText('No errors recorded');
        await expect(page.locator('#errorLogContent [role="status"]').first()).toHaveText(said);
    });
}

// ── ONE ROW A FAULT (v28.79; owner, 11 Dec 2026) ───────────────────────────────────────────────
// The same fault on three phones was three rows. It is one, saying how often and by how many, and its Resolve
// resolves EVERY copy — a Resolve that stamped only the row's first record left two behind, unseen until the
// next load showed the fault again. Different faults stay apart, and so does a resolved one that came back.
test('operations error log: the same fault from three people is one row, and its Resolve resolves all three', async ({ page }) => {
    await stubErrorLog(page, [
        { id: 'w1', message: "Cannot read properties of undefined (reading 'week')", page: 'admin.html', memberName: 'A. Haexample' },
        { id: 'w2', message: "Cannot read properties of undefined (reading 'week')", page: 'admin.html', memberName: 'G. Miller' },
        { id: 'other', message: 'a different fault', page: 'admin.html' },
        { id: 'w3', message: "Cannot read properties of undefined (reading 'week')", page: 'admin.html', memberName: 'unknown' },
    ]);
    await holdResolves(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    await expect(page.locator('.error-row')).toHaveCount(2);
    const row = page.locator('.error-row').first();
    await expect(row).toHaveAttribute('data-page', 'admin');
    await expect(row.locator('.error-chip--seen')).toHaveText('Seen 3 times · 2 people, 1 unnamed');
    await expect(row.locator('.error-others'), 'one other name, and one session that gave none').toHaveText(' and 2 more');
    // The chip and "Resolve all shown" count reports; the heading counted rows and seemed to disagree with both.
    await expect(page.locator('.error-group-label--open')).toHaveText('Waiting on you · 2 (4 reports)');
    await row.locator('.error-resolve-btn').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.calls.map((/** @type {any} */ c) => c.id)).then(ids => ids.sort()),
        { message: 'every report of the fault is resolved, not only the row\'s first' }).toEqual(['w1', 'w2', 'w3']);
    await page.evaluate(() => { for (const c of /** @type {any} */ (window).__E2E.calls) c.res(); });
    await expect(row).toHaveClass(/error-row--resolved/);
    await expect(page.locator('.error-group-label--open')).toHaveText('Waiting on you · 1');
    await expect(page.locator('.error-resolve-all-btn')).toHaveText('✓ Resolve all shown (1)');
});

// ── AN UPDATE THAT ARRIVED MID-LOAD SAYS SO (owner, 11 Dec 2026: "label them as updates mid-load") ─────────────────
// A script that could not link to another is a new version taking over a page still loading; the reporter writes
// `update: mid-load` in the record's context (client-errors.js → isMidLoadUpdateError) and the row says it in a chip,
// so nobody chases it. An ordinary fault on the same page carries no such chip.
test('operations error log: an update that arrived mid-load is labelled as one; an ordinary fault is not', async ({ page }) => {
    await stubErrorLog(page, [
        { id: 'm1', message: "Importing binding name 'startWhenParsed' is not found.", page: 'index.html',
            context: 'address: pages · installed: yes · caught: before sign-in · update: mid-load' },
        { id: 'o1', message: 'boom', page: 'index.html', context: 'address: web · installed: no' },
    ]);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    await expect(page.locator('.error-row')).toHaveCount(2);
    const midLoad = page.locator('.error-row', { hasText: 'Importing binding name' });
    await expect(midLoad.locator('.error-chip--update')).toHaveText('Update arrived mid-load');
    await expect(page.locator('.error-row', { hasText: 'boom' }).locator('.error-chip--update')).toHaveCount(0);
});

// ── COPY DETAILS CARRIES NO NAME (whole-app check, 17 Nov 2026) ─────────────────────────────────
// The block is for pasting into a chat outside the app. The row shows whose error it was; the copy has
// the message, page, version, device and time, which are the diagnosis, and not the colleague's name.
test('operations error log: Copy details leaves out the member the error happened to', async ({ page }) => {
    await stubErrorLog(page, [{ id: 'e1', message: 'boom one' }]);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__copied = [];
        Object.defineProperty(navigator, 'clipboard', { configurable: true,
            value: { writeText: (/** @type {string} */ t) => { w.__copied.push(t); return Promise.resolve(); } } });
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const row = page.locator('.error-row').first();
    await expect(row.locator('.error-member'), 'premise: the row names the member').toHaveText('A. Haexample');
    await row.locator('.error-copy-btn').click();
    await expect(row.locator('.error-copy-btn')).toHaveText('✓ Copied');
    const copied = await page.evaluate(() => /** @type {any} */ (window).__copied.join('\n'));
    expect(copied).toContain('Error: boom one');
    expect(copied).toContain('Page:        calendar');
    expect(copied).toContain('App version: 25.64');
    expect(copied).not.toContain('A. Haexample');
    expect(copied).not.toMatch(/Member/);
});

// ── A RESOLVE WAITING ON THE SERVER SAYS SO (Nov 2026 review) ───────────────────────────────────
// Admin (v24.21) and Settings (v24.38) explain a write the server has not answered; Operations' writes
// sat on a silently disabled button. Every one now goes through withSlowSaveNotice.
test('operations error log: a Resolve, and Resolve all shown, waiting on the server say so', async ({ page }) => {
    await stubErrorLog(page, ERR_ROWS.slice(0, 2));
    await holdResolves(page);
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E.slowSaveMs = 200; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#error-log');
    const notice = page.locator('#slowSaveNotice');
    await page.locator('.error-row').first().locator('.error-resolve-btn').click();
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Still sending');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.calls[0].res());
    await expect(notice).toBeHidden();
    await page.locator('.error-resolve-all-btn').click();
    await expect(notice).toBeVisible();
    await page.evaluate(() => /** @type {any} */ (window).__E2E.calls[1].res());
    await expect(notice).toBeHidden();
});
