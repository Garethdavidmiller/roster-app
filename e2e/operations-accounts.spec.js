/**
 * operations-accounts.spec.js — Operations: Account status (work emails, Reset), the reset requests, and Staff Login Accounts.
 */
import { test, expect, withOtherStaff, withInventedMember } from './fixtures.js';
import AxeBuilder from '@axe-core/playwright';
import { seedSession, seedMember, isTouchProject, pastDoubleTap, atRest } from './helpers.js';
import { teamMembers } from '../roster-data.js';
import { LOST_PHONE } from '../operations-reset.js';

// A WORK EMAIL IS READ WHOLE, AT EVERY WIDTH (Nov 2026). The card is where an admin checks an address
// is right, and it cut them with an ellipsis the app has no tooltip to undo: on a phone, and at a desk,
// where the one-line row of the desktop audit left the address ~130px at every width — a typical one cut
// at 1366, and at 1024 not even "No work email" fitted. An invented address, longer than any real one.
const LONG_EMAIL = 'firstname.considerablylongersurname@chilternrailways.co.uk';

/** An invented CEA on the served roster, for a test that presses a row's buttons: a failure prints their name beside a
 *  reset, a code or an address, and nobody real had one. Call before page.goto().
 *  @param {import('@playwright/test').Page} page */
const inventedCea = page => withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });

/** Open somebody's row to its buttons, as an admin does. @param {import('@playwright/test').Locator} row */
async function openAccount(row) {
    if (!await row.locator('.acct-fold').evaluate(d => /** @type {HTMLDetailsElement} */ (d).open)) await row.locator('.acct-row-head').click();
    await expect(row.locator('.acct-fold')).toHaveJSProperty('open', true);
}
/** Open the card, its first two people, and anybody named. @param {import('@playwright/test').Page} page @param {string[]} names */
async function openAccounts(page, ...names) {
    await page.locator('.acct-row').nth(1).waitFor({ state: 'attached' });
    await page.evaluate(() => document.getElementById('accountStatusBody')?.classList.add('open'));
    for (const n of [0, 1]) await openAccount(page.locator('.acct-row').nth(n));
    for (const name of names) await openAccount(page.locator(`.acct-row[data-member="${name}"]`));
}

/** Serve the account cards one stored address — LONG_EMAIL, for an invented CEA the card lists.
 *  @param {import('@playwright/test').Page} page */
async function seedLongEmail(page) {
    const who = await inventedCea(page);
    await page.addInitScript(([name, email]) => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: {
            staffContact: [{ id: name, memberName: name, workEmail: email }], passwordStatus: [], resetRequests: [] } };
    }, [who, LONG_EMAIL]);
}

/** The row with the long address, opened, and how the address is drawn: whole (no ellipsis, nothing scrolled away, no
 *  ancestor clipping any of it), and on how many lines.
 *  @param {import('@playwright/test').Page} page */
async function longEmailRow(page) {
    await page.evaluate(() => /** @type {HTMLElement|null} */ (
        document.querySelector('#accountStatusCard .card-header-toggle'))?.click());
    const row = page.locator('.acct-row').filter({ hasText: LONG_EMAIL });
    await expect(row).toBeVisible();
    await openAccount(row);
    return row.evaluate(r => {
        const em = /** @type {HTMLElement} */ (r.querySelector('.acct-email'));
        const range = document.createRange(); range.selectNodeContents(em);
        const bits = [...range.getClientRects()].filter(q => q.width > 0);
        const clippedBy = [];
        for (let a = em.parentElement; a && a !== document.body; a = a.parentElement) {
            const cs = getComputedStyle(a);
            if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
            const box = a.getBoundingClientRect();
            if (bits.some(q => q.left < box.left - 1 || q.right > box.right + 1 || q.top < box.top - 1 || q.bottom > box.bottom + 1)) clippedBy.push(a.id || a.className);
        }
        const rem = /** @type {HTMLElement} */ (r.querySelector('.email-set-btn--remove')).getBoundingClientRect();
        // Where it breaks: the text before the <wbr> on one line, the domain after it on the next.
        const tops = (/** @type {Node|null|undefined} */ n) => { if (!n) return []; const g = document.createRange(); g.selectNodeContents(n);
            return [...new Set([...g.getClientRects()].filter(q => q.width > 0).map(q => Math.round(q.top)))]; };
        const wbr = em.querySelector('wbr'), local = tops(wbr?.previousSibling), domain = tops(wbr?.nextSibling);
        return { text: em.textContent, scrolled: em.scrollWidth - em.clientWidth, ellipsis: getComputedStyle(em).textOverflow === 'ellipsis' && em.scrollWidth > em.clientWidth,
                 clippedBy, lines: new Set(bits.map(q => Math.round(q.top))).size,
                 breaksAtTheAt: local.length === 1 && domain.length === 1 && domain[0] > local[0],
                 firstLine: Math.round(bits.filter(q => Math.abs(q.top - bits[0].top) < 4).reduce((sum, q) => sum + q.width, 0)),
                 removeInRow: rem.right <= r.getBoundingClientRect().right + 1 };
    });
}

// Account-status email rows must not overflow the card on a narrow phone (merged card, v18.65) — the
// v14.35 bug class, where a long address forced the row wide and overflow:hidden clipped the fixed-width
// Edit/Remove buttons. They stay on-screen now because the address WRAPS beside them, whole.
// THE ACCOUNT CARD LISTS EVERYBODY WHO CAN SIGN IN (owner, 23 Nov 2026). It used to pick its people with
// `!hidden || managerOnly`, which would have left every Other Staff login off the card that shows whether they
// have set their own password — they are hidden, like managers. The person here is INVENTED.
test('operations: the Account status card lists an Other Staff login, and filters by that grade', async ({ page }) => {
    await withOtherStaff(page, 'Q. Example');
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [],
        docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.evaluate(() => /** @type {HTMLElement|null} */ (document.querySelector('#accountStatusCard .card-header-toggle'))?.click());
    await expect(page.locator('.acct-row').filter({ hasText: 'Q. Example' })).toBeVisible();
    await expect(page.locator('#acctGradeFilter option[value="Other Staff"]')).toHaveCount(1);
    await page.locator('#acctGradeFilter').selectOption('Other Staff');
    // Every Other Staff login on the real roster, plus the invented one — and nobody else.
    const expected = [...teamMembers.filter(m => m.role === 'Other Staff').map(m => m.name), 'Q. Example'];
    await expect(page.locator('.acct-row')).toHaveCount(expected.length);
    for (const name of expected) await expect(page.locator('.acct-row').filter({ hasText: name })).toHaveCount(1);
});

test('operations: Account-status email rows keep Edit/Remove on-screen at 375px, and a long address wraps whole', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await seedLongEmail(page);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#accountStatusCard')).toBeVisible();
    const m = await longEmailRow(page);
    expect(m.text, 'the address is all there, the 📧 held to it').toBe(`📧\u00a0${LONG_EMAIL}`);
    expect(m.ellipsis, 'no ellipsis').toBe(false);
    expect(m.scrolled, 'nothing scrolled out of the box').toBeLessThanOrEqual(0);
    expect(m.clippedBy, 'and no ancestor cuts any of it').toEqual([]);
    expect(m.lines, 'it wraps, rather than forcing the row wide').toBeGreaterThan(1);
    expect(m.firstLine, 'and the 📧 is never left alone on the first line').toBeGreaterThan(40);
    expect(m.removeInRow, 'Remove stays inside the row').toBe(true);
    const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'no horizontal overflow').toBeLessThanOrEqual(1);
});

test('operations: at a desk every work email is read whole, and once the card has the room each person is ONE line', async ({ page }, info) => {
    // Two lines a person — the name over the address — until the card is wide enough for both; then one, at one x down the
    // list. The first drawing at a desk was 4,617px of rows, and later half of them broke in two at 1366 (26 Dec 2026).
    test.skip(isTouchProject(info), 'a desk-sized window and a mouse');
    await seedLongEmail(page);
    await seedSession(page);
    await seedMember(page);
    /** @type {Map<number, boolean>} */ const roomAt = new Map();
    for (const width of [1024, 1200, 1280, 1366, 1600]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/operations.html');
        await expect(page.locator('#accountStatusCard')).toBeVisible({ timeout: 10000 });
        const m = await longEmailRow(page);
        // The CARD decides, never the window: at 1024px, with no menu beside it, the card is wider than at 1366px.
        const room = await page.locator('.acct-status-list').evaluate(el => el.clientWidth >= 40 * parseFloat(getComputedStyle(el).fontSize));
        roomAt.set(width, room);
        expect(m.ellipsis, `${width}: no ellipsis`).toBe(false);
        expect(m.scrolled, `${width}: nothing scrolled out of the box`).toBeLessThanOrEqual(0);
        expect(m.clippedBy, `${width}: no ancestor cuts any of it`).toEqual([]);
        expect(m.lines, `${width}: at most two lines`).toBeLessThanOrEqual(2);
        if (m.lines > 1) expect(m.breaksAtTheAt, `${width}: name@ on one line, the domain on the next`).toBe(true);
        expect(m.removeInRow, `${width}: Remove stays inside the row`).toBe(true);
        const others = await page.evaluate((long) => [...document.querySelectorAll('.acct-row')]
            .filter(r => !(r.textContent ?? '').includes(long)).map(r => {
                const at = (/** @type {string} */ q) => /** @type {HTMLElement} */ (r.querySelector(q)).getBoundingClientRect();
                const em = /** @type {HTMLElement} */ (r.querySelector('.acct-email')), name = at('.acct-name'), mail = at('.acct-email');
                return { h: r.getBoundingClientRect().height, mailX: Math.round(mail.left),
                         beside: mail.left > name.left + 50 && Math.abs((mail.top + mail.bottom) - (name.top + name.bottom)) < 8,
                         whole: em.scrollWidth <= em.clientWidth && em.clientWidth > 0 };
            }), LONG_EMAIL);
        expect(others.length, `${width}: premise: the card lists the roster`).toBeGreaterThan(10);
        expect(others.filter(o => !o.whole).length, `${width}: every other account's line is whole too`).toBe(0);
        expect(new Set(others.map(o => o.mailX)).size, `${width}: every email starts at the same x`).toBe(1);
        expect(new Set(others.map(o => o.beside)), `${width}: and every row has the one shape`).toEqual(new Set([room]));
        expect(Math.max(...others.map(o => o.h)), `${width}: a closed row is two lines at the most`).toBeLessThan(room ? 50 : 60);
    }
    expect([roomAt.get(1280), roomAt.get(1600)], 'premise: both shapes were seen').toEqual([false, true]);
});

// ── OPERATIONS: Password Reset Requests card WITH ROWS (v18.94) ────────────────────────────────
// This card shipped at v18.93 rendered only at 1280px, and its row collapsed at 375px — the name
// column squeezed to 18px, names broke mid-word and the text painted over the remedy label. Nothing
// caught it: the page-level overflow guards stay clean (the overflow is inside a flex child), and
// there was no way to render an Operations card with DATA. Hence both: the seeding hook in
// fixtures.js, and this test at the documented primary width.
for (const width of [375, 1280]) {
    test(`operations reset-requests card renders correctly @${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.addInitScript(() => {
            window.__E2E = { docs: [
                { id: 'A. Haexample',       requestedAt: Date.now() - 4 * 60_000,    count: 1 },
                { id: 'N. Beexample', requestedAt: Date.now() - 26 * 3600_000, count: 1 },
                { id: 'K. Jeexample',   requestedAt: Date.now() - 90 * 60_000,   count: 4 },
                { id: 'O. Myexample',       requestedAt: Date.now() - 30 * 60_000,   count: 1 },
                { id: 'C. Odeexample',       requestedAt: Date.now() - 20 * 60_000,   count: 1, codeStopped: true },
            ] };
        });
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        /** @type {any[]} */ let setUp = [{ name: 'N. Beexample', why: 'no-account' }, { name: 'O. Myexample', why: 'disabled' }];
        await page.route(GAPS_URL, route => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ setUp, leavers: [] }) }));
        await page.goto('/operations.html');

        const rows = page.locator('.rr-row');
        await expect(rows).toHaveCount(5);
        // The card auto-opens when there is anything to action, and the chip counts it.
        await expect(page.locator('#resetRequestsCountChip')).toHaveText('5');
        await expect(page.locator('.rr-row').first()).toBeVisible();
        // Somebody may be guessing it, and only asking tells.
        await expect(rows.filter({ hasText: 'C. Odeexample' }).locator('.rr-remedy')).toContainText('stopped after five wrong tries. Ask if that was them');
        // What the LOGIN CHECK on this page says, now: no account, or a disabled one, needs Set up accounts first.
        await expect(rows.filter({ hasText: 'N. Beexample' }).locator('.rr-remedy--setup'))
            .toHaveText('No account yet — run Set up accounts');
        await expect(rows.filter({ hasText: 'O. Myexample' }).locator('.rr-remedy--setup'))
            .toHaveText('Account disabled — run Set up accounts');
        await expect(rows.filter({ hasText: 'K. Jeexample' }).locator('.rr-remedy')).toHaveText('Give a code below in Account status');
        await expect(page.locator('.rr-row', { hasText: 'K. Jeexample' })).toContainText('asked 4 times');

        // No row may overflow its own box — the failure mode that shipped. Checked per flex child,
        // because the PAGE reports no overflow when a flex item overflows internally.
        const overflow = await page.locator('.rr-main').evaluateAll(
            els => els.map(el => el.scrollWidth - el.clientWidth));
        expect(overflow, `.rr-main overflow at ${width}px`).toEqual([0, 0, 0, 0, 0]);
        const pageOverflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(pageOverflow).toBeLessThanOrEqual(1);
        // Set up accounts is run, and the check answers again: the row went on saying to run it (2 Jan 2027).
        setUp = [];
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(rows.filter({ hasText: 'N. Beexample' }).locator('.rr-remedy')).toHaveText('Give a code below in Account status');
    });
}

// A server stamp is AHEAD of a device whose clock runs slow, and the shared formatter printed the gap
// as a negative age — "-90s ago" (Nov 2026 review). The Error Log's rows use the same formatter.
test('operations reset requests: a request stamped ahead of this device\'s clock reads "just now"', async ({ page }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { docs: [{ id: 'A. Haexample', requestedAt: Date.now() + 90_000, count: 1 }] };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const when = page.locator('.rr-row .rr-when');
    await expect(when).toContainText('just now');
    await expect(when).not.toContainText('-');
});

// ── OPERATIONS: the reset-request push deep link (v18.95) ──────────────────────────────────────
// The admin's notification opens operations.html#reset-requests. Operations' cards start collapsed,
// so landing on the page alone would still leave them hunting for the one it was about.
test('operations #reset-requests deep link opens and scrolls to the queue card', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    // Deliberately seeded EMPTY: with rows the card auto-opens anyway, so an empty queue is the only
    // state that actually proves the deep link — not the auto-open — did the work. (A cleared queue
    // is a real arrival state: the admin taps a notification after already handling it elsewhere.)
    await page.addInitScript(() => { window.__E2E = { docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#reset-requests');

    const body = page.locator('#resetRequestsBody');
    await expect(body).toHaveClass(/\bopen\b/);
    // The chevron must AGREE with the class — opening by class alone leaves a screen reader told the
    // card is still collapsed (A11Y_BASELINE.md → "Guarded by convention").
    await expect(page.locator('#resetRequestsChevron')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#resetRequestsCard')).toBeInViewport();
});

test('operations deep link only ever opens — a repeat tap does not close the card', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => { window.__E2E = { docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html#reset-requests');
    await expect(page.locator('#resetRequestsBody')).toHaveClass(/\bopen\b/);

    // Tapping the notification while Operations is ALREADY open re-navigates the existing client, so
    // only hashchange fires. A toggle here would close the card the admin was sent to look at.
    // The tap is followed some tasks later, so it is waited for (the card's list is read again, after the card is
    // opened): asked at once, "open" is what the card already was.
    await expect(page.locator('#resetRequestsContent')).toContainText('No outstanding requests');
    const reads = () => page.evaluate(() => (/** @type {any} */ (window).__E2E.docReadLog || [])
        .filter((/** @type {any} */ q) => /resetRequests/.test(q.collection)).length);
    const before = await reads();
    await page.evaluate(() => { location.hash = '#reset-requests'; });
    await expect.poll(reads, { message: 'the tap was never followed' }).toBeGreaterThan(before);
    await expect(page.locator('#resetRequestsBody')).toHaveClass(/\bopen\b/);
});

test('operations without the hash leaves the queue card collapsed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => { window.__E2E = { docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#resetRequestsContent')).toContainText('No outstanding requests');
    await expect(page.locator('#resetRequestsBody')).not.toHaveClass(/\bopen\b/);
});

// A tap on the reset-request notice while Operations is ALREADY open only changes the hash. Until the
// Sep 2026 review that opened the card over the list read at page load — "No outstanding requests"
// beside a notification saying otherwise — and a second tap, the hash unchanged, did nothing at all.
test('operations: a reset-request tap on an OPEN page re-reads the queue, and a second tap still lands', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { docs: [] }; });
    await seedSession(page, 'G. Miller');
    let checks = 0;                                                // the login check, which says what each request needs first
    await page.route(/getAccountSetupGaps/, route => { checks++; return route.abort('failed'); });
    await page.goto('/operations.html');
    await expect(page.locator('#resetRequestsContent')).toContainText('No outstanding requests');

    await expect.poll(() => checks, 'premise: asked as the page opened').toBeGreaterThan(0);
    const before = checks;
    await page.evaluate(() => {
        /** @type {any} */ (window).__E2E.docs = [{ id: 'A. Haexample', requestedAt: Date.now(), count: 1 }];
        location.hash = '#reset-requests';
    });
    await expect(page.locator('.rr-row')).toHaveCount(1);
    await expect.poll(() => checks, 'the row was read against the check made when the page opened').toBeGreaterThan(before);
    // Followed, then stripped — so the next tap is a CHANGE of hash, not a repeat of one.
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('');

    await page.evaluate(() => {
        /** @type {any} */ (window).__E2E.docs.push({ id: 'K. Jeexample', requestedAt: Date.now(), count: 1 });
        location.hash = '#reset-requests';
    });
    await expect(page.locator('.rr-row')).toHaveCount(2);
});

// ── Reset requests: a Clear during an in-flight load must not leave a ghost (v18.97) ────────────
// v18.94 stopped two Clears racing by DROPPING a refresh requested mid-load. That fixed the ordering
// but left a subtler ghost (external review): clear A → refresh A starts → clear B → refresh B is
// discarded → A's snapshot, taken before B was deleted, repaints B, and nothing is queued to correct
// it. The fixture delays reads so the interleaving is reproducible rather than a matter of luck, and
// deleteDoc now really removes the row so a ghost and a correctly-cleared row look different.
test('operations reset requests: clearing two rows quickly leaves neither behind', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = {
            docsDelayMs: 400,        // hold every read open long enough to overlap the second Clear
            docs: [
                { id: 'A. Haexample',     requestedAt: Date.now() - 60_000, count: 1 },
                { id: 'K. Jeexample', requestedAt: Date.now() - 90_000, count: 1 },
            ],
        };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('.rr-row')).toHaveCount(2);

    // Two Clears in quick succession — the second lands while the first's refresh is still open.
    // The FIRST is a real click, which proves the button is genuinely clickable. The SECOND is
    // dispatched in-page, and that is not a shortcut: the card re-renders while the delayed reads
    // land, so a driven click spends its budget on Playwright's actionability wait, and on WebKit
    // under CI load it never lands at all, timing out at 30s having never exercised the concurrency
    // this test exists for. Keyed by `data-member`, because after the first Clear the indices have moved.
    await page.locator('.btn-rr-clear[data-member="A. Haexample"]').click();
    await page.evaluate(() => {
        /** @type {HTMLButtonElement|null} */
        (document.querySelector('.btn-rr-clear[data-member="K. Jeexample"]'))?.click();
    });

    // Both deletes happened, so the card must end up empty. With the dropped-refresh behaviour the
    // second row survives as a ghost with no pending load to remove it.
    await expect(page.locator('#resetRequestsContent')).toContainText('No outstanding requests', { timeout: 10_000 });
    await expect(page.locator('.rr-row')).toHaveCount(0);
    // The chip must agree — a stale count over an empty list is the v18.94 lesson.
    await expect(page.locator('#resetRequestsCountChip')).toHaveText('');
});

// A cleared row takes its button with it, so a keyboard reader was dropped back to the top of the page after each one.
test('operations reset requests: after a Clear, the keyboard is on the next one, then on the list', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { docs: [
            { id: 'A. Haexample', requestedAt: Date.now() - 60_000, count: 1 },
            { id: 'K. Jeexample', requestedAt: Date.now() - 90_000, count: 1 },
        ] };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('.rr-row')).toHaveCount(2);
    await page.locator('.btn-rr-clear').first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.rr-row')).toHaveCount(1);
    await expect(page.locator('.btn-rr-clear')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#resetRequestsContent')).toContainText('No outstanding requests');
    await expect(page.locator('#resetRequestsContent')).toBeFocused();
});

// ── A Clear that fails SAYS so, and one whose outcome is unknown says THAT (Oct 2026 review) ──────
// clearResetRequest is a gated write: a delete abandoned at sign-out may still land, and the gate
// refuses the next write until reload. Before this the row silently re-enabled its button, so the
// admin pressed Clear again and was refused with nothing on screen to say why.
for (const [code, line, staysOff] of [
    ['unavailable', /Couldn.t clear — check your connection/, false],
    ['auth/signed-out-during-request', /signed out before this clear was confirmed/, true],
]) {
    test(`operations reset requests: a failed Clear (${code}) is reported in its row`, async ({ page }) => {
        await page.addInitScript((c) => {
            window.__E2E = {
                failDeleteCode: c,
                docs: [
                    { id: 'A. Haexample',     requestedAt: Date.now() - 60_000, count: 1 },
                    { id: 'K. Jeexample', requestedAt: Date.now() - 90_000, count: 1 },
                ],
            };
        }, code);
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        const btn = page.locator('.btn-rr-clear[data-member="A. Haexample"]');
        await btn.click();
        await expect(page.locator('.rr-row .rr-error')).toHaveText(line);
        await expect(page.locator('.rr-row')).toHaveCount(2);
        if (staysOff) await expect(btn).toBeDisabled();
        else await expect(btn).toBeEnabled();
        if (!staysOff) return;
        // THE GATE: after an unknown outcome the next write is refused before it is sent — which
        // is what proves the delete went through writeWithClaimRetry and not the ungated retry.
        await page.evaluate(() => { window.__E2E.failDeleteCode = null; });
        await page.locator('.btn-rr-clear[data-member="K. Jeexample"]').click();
        await expect(page.locator('.rr-row .rr-error').nth(1)).toHaveText(/earlier change on this page was not confirmed/);
        await expect(page.locator('.rr-row')).toHaveCount(2);
    });
}

// ── THE WORK-EMAIL SAVE AND REMOVE SAY WHICH KIND OF FAILURE (v25.06, whole-app review) ─────────
// Both go through writeWithClaimRetry, but their error handling ignored an UNKNOWN outcome: Save said
// "check your connection" and re-armed (the gate then refused every later write, still blaming the
// connection), and Remove failed silently — the button simply came back.
for (const [code, line, staysOff] of [
    ['unavailable', /Couldn.t save — check your connection/, false],
    ['auth/signed-out-during-request', /signed out before this save was confirmed/, true],
]) {
    test(`operations account status: a failed work-email Save (${code}) says which kind`, async ({ page }) => {
        await page.addInitScript((c) => {
            const w = /** @type {any} */ (window);
            w.__E2E = { authUser: true, failSetCode: c, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
        }, code);
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await openAccounts(page);
        const row = page.locator('.acct-row').first();
        await row.locator('.email-set-btn').first().click();
        await row.locator('.email-set-form input').fill('test.person@chilternrailways.co.uk');
        await row.locator('.email-set-save').click();
        await expect(row.locator('.email-set-error')).toHaveText(line);
        if (staysOff) await expect(row.locator('.email-set-save')).toBeDisabled();
        else await expect(row.locator('.email-set-save')).toBeEnabled();
    });
}

// A FAILED WORK-EMAIL SAVE WAS LOST BY A DRAWER LINK (the v29.65 audit). The page's "would leaving lose
// something?" knew only the leave sheet and the roster upload, so an address the admin had typed and
// failed to save went with the first tap on Calendar. The card now reports its own forms
// (unsaved-work.js): an editor opened and left untouched asks nothing; a failed one asks.
test('operations account status: an email that failed to save asks before a drawer link takes it away', async ({ page }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, failSetCode: 'unavailable', docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const armed = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    const row = page.locator('.acct-row').first();
    await row.locator('.email-set-btn').first().click();
    expect(await armed(), 'an editor opened and left untouched holds nothing').toBe(false);
    await row.locator('.email-set-form input').fill('test.person@chilternrailways.co.uk');
    await row.locator('.email-set-save').click();
    await expect(row.locator('.email-set-error')).toHaveText(/Couldn.t save/);
    expect(await armed(), 'a failed save arms the leave-page warning').toBe(true);
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail is the menu already
    await page.locator('.nav-panel-pill--calendar').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('Your unsaved changes on this page will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page).toHaveURL(/operations\.html/);
    await expect(row.locator('.email-set-form input'), 'Cancel keeps the address').toHaveValue('test.person@chilternrailways.co.uk');
});

// THE ADMIN SAVES AN OTHER STAFF LOGIN'S EMAIL ON ANY DOMAIN (owner, 12 Dec 2026), as the staffContact rule allows for
// that record alone; a rostered member's row is still held to Chiltern's. The record decides, not the admin.
test('operations account status: an Other Staff row takes an email on any domain; a rostered row does not', async ({ page }) => {
    const NAME = 'Q. Example';
    await withOtherStaff(page, NAME);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);

    const rostered = page.locator('.acct-row').first();
    await rostered.locator('.email-set-btn').first().click();
    await rostered.locator('.email-set-form input').fill('someone@gmail.com');
    await rostered.locator('.email-set-save').click();
    await expect(rostered.locator('.email-set-error')).toHaveText(/Use a Chiltern work email/);

    await page.locator('#acctGradeFilter').selectOption('Other Staff');
    const other = page.locator('.acct-row', { hasText: NAME });
    await openAccount(other);
    await other.locator('.email-set-btn').first().click();
    await expect(other.locator('.email-set-form input')).toHaveAttribute('placeholder', 'name@theircompany.co.uk');
    await other.locator('.email-set-form input').fill('q.example');
    await other.locator('.email-set-save').click();
    await expect(other.locator('.email-set-error'), 'never completed to a Chiltern address').toHaveText('⚠ That doesn’t look like an email address. Check it and save again.');
    await other.locator('.email-set-form input').fill('q.example@agency.example.co.uk');
    await other.locator('.email-set-save').click();
    await expect(page.locator('.acct-row', { hasText: NAME })).toContainText('q.example@agency.example.co.uk');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => /staffContact/.test(w.path)));
    expect(written.map((/** @type {any} */ w) => [w.path, w.data.workEmail])).toEqual([[`staffContact/${NAME}`, 'q.example@agency.example.co.uk']]);
});

// The box is held while its save is out (an outside review, 12 Dec 2026): the row is redrawn when the save lands, so a
// correction typed meanwhile would vanish under the address that was saved. Offline, the stub holds the write.
test('operations account status: the email box is held while its save is out, and an invalid address is refused first', async ({ page, context }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const row = page.locator('.acct-row').first();
    await row.locator('.email-set-btn').first().click();
    const input = row.locator('.email-set-form input');
    await input.fill('a..b');
    await row.locator('.email-set-save').click();
    await expect(row.locator('.email-set-error')).toHaveText('⚠ That doesn’t look like an email address. Check it and save again.');
    await context.setOffline(true);
    await input.fill('a.b');
    await row.locator('.email-set-save').click();
    await expect(input, 'nothing can be typed under a save that is out').toHaveJSProperty('readOnly', true);
    await input.press('Escape');
    await expect(input, 'Escape put away a save whose answer has still to be said').toHaveCount(1);
    await expect(row.locator('.email-set-btn').first(), 'and its Cancel is off, for the same reason').toBeDisabled();
    await context.setOffline(false);
    await expect(row).toContainText('a.b@chilternrailways.co.uk');
});

// ANOTHER COLLEAGUE'S HALF-TYPED EMAIL SURVIVES A SAVE LANDING (an outside review, 14 Dec 2026): the admin saved A's
// address on a slow connection, opened B's form and began typing, and A's save then redrew the whole list, B's form
// with it. Now only A's row is redrawn; B's form, its typing and its focus stay. A's form stays open while its save is
// out, so its answer still has somewhere to be said.
test('operations account status: a save landing on one row leaves another row\'s half-typed email alone', async ({ page, context }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const [a, b] = [page.locator('.acct-row').nth(0), page.locator('.acct-row').nth(1)];
    await a.locator('.email-set-btn').first().click();
    await a.locator('.email-set-form input').fill('first.colleague');
    await context.setOffline(true);
    await a.locator('.email-set-save').click();
    await expect(a.locator('.email-set-save')).toHaveText('Saving…');
    await b.locator('.email-set-btn').first().click();
    await expect(a.locator('.email-set-form'), 'a form whose save is out stays open beside another').toHaveCount(1);
    const draft = b.locator('.email-set-form input');
    await draft.fill('second.coll');
    await context.setOffline(false);
    await expect(a).toContainText('first.colleague@chilternrailways.co.uk');
    await expect(a.locator('.email-set-form')).toHaveCount(0);
    await expect(draft, 'the other colleague\'s typing is still there').toHaveValue('second.coll');
    await expect(draft, 'and the admin is still typing in it').toBeFocused();
    await draft.pressSequentially('eague');
    await expect(draft).toHaveValue('second.colleague');
});

// A GRADE FILTER DOES NOT THROW AWAY A FORM IT HIDES (an outside review of v29.28, 14 Dec 2026). The admin saved a
// colleague's address on a slow connection, chose a grade that does not list them, and the save then failed: back on
// All grades the address was gone and nothing said it had not saved. The form is now parked while its row is hidden —
// its save still answers into it — a note under the counts says whose is waiting, and it comes back with the row.
test('operations account status: an email form hidden by the grade filter keeps its address and its failure, whatever else is opened', async ({ page, context }) => {
    const name = await inventedCea(page);   // a CEA, so the CES grade does not list them
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const filter = page.locator('#acctGradeFilter');
    const choose = (/** @type {string} */ v) => filter.evaluate((el, val) => {
        /** @type {HTMLSelectElement} */ (el).value = val; el.dispatchEvent(new Event('change'));
    }, v);
    const row = page.locator(`.acct-row[data-member="${name}"]`);
    await openAccount(row);
    await row.locator('.email-set-btn').first().click();
    await row.locator('.email-set-form input').fill('slow.save');
    await context.setOffline(true);
    await row.locator('.email-set-save').click();
    await expect(row.locator('.email-set-save')).toHaveText('Saving…');
    await choose('CES');
    await expect(row, 'premise: the grade does not list them').toHaveCount(0);
    const note = page.locator('.acct-parked-note');
    await expect(note, 'nothing said a form was waiting').toBeVisible();
    await expect(note).toContainText(String(name));
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = 'unavailable'; });
    await context.setOffline(false);                                      // the save fails while hidden
    await expect(note, 'the note did not say it had failed').toHaveText(`The email address for ${name} wasn’t saved. Choose All grades to review it.`);
    // …and ANOTHER colleague's editor is opened, which threw the failed form away (an outside review of v29.64, 17 Dec 2026).
    await openAccount(page.locator('.acct-row').first());
    await page.locator('.acct-row').first().locator('.email-set-btn').first().click();
    await expect(page.locator('.acct-row').first().locator('.email-set-form'), 'premise: another editor is open').toHaveCount(1);
    await expect(note, 'opening another editor dropped the failed form').toContainText(String(name));
    await choose('');
    await expect(row.locator('.email-set-form input'), 'the address was thrown away').toHaveValue('slow.save@chilternrailways.co.uk');
    await expect(row.locator('.email-set-error'), 'nothing said it had not saved').not.toBeEmpty();
    await expect(row.locator('.email-set-save'), 'and it can be tried again').toBeEnabled();
    await expect(note).toBeHidden();
    // Tried again, hidden again, and this time it saves: nothing is waiting any more.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.queuedSetRefusal = undefined; });
    await context.setOffline(true);
    await row.locator('.email-set-save').click();
    await choose('CES');
    await expect(note, 'premise: the save is out, its row hidden').toContainText(String(name));
    await context.setOffline(false);
    await expect(note, 'the note outlived the save it was waiting for').toBeHidden();
    await choose('');
    await expect(row).toContainText('slow.save@chilternrailways.co.uk');
});

// The Enter that accepts an input method's suggestion is left to it (sign-in audit E4, 13 Nov 2026): the inline form
// saved half-typed text on it. Sent as the browser sends it — `isComposing` — and a plain Enter afterwards still saves.
test('operations account status: the Enter that accepts an input method\'s suggestion does not save the email', async ({ page }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const row = page.locator('.acct-row').first();
    await row.locator('.email-set-btn').first().click();
    const input = row.locator('.email-set-form input');
    await input.fill('test.per');
    const took = await input.evaluate(el =>
        !el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true })));
    expect(took, 'the form took a composition\'s Enter').toBe(false);
    await expect(row.locator('.email-set-save')).toHaveText('Save');
    await expect(row.locator('.email-set-form')).toHaveCount(1);
    await input.press('Enter');                                         // a plain Enter still saves
    await expect(row.locator('.email-set-form'), 'the save landed and the list was redrawn').toHaveCount(0);
});

// A SAVED OR REMOVED WORK EMAIL KEEPS THE ADMIN WHERE THEY WERE. The list is redrawn after each, and focus went to the
// grade filter at the top of the card, so the page jumped up a long list. It goes back to the member's own button
// (`focusEmailBtnOf`).
test('operations account status: after a work email is saved and removed, focus is on that member’s row, and the page stays put', async ({ page }) => {
    const name = await inventedCea(page);   // well down a long list
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await page.setViewportSize({ width: 375, height: 700 });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const row = page.locator(`.acct-row[data-member="${name}"]`);
    await openAccount(row);
    await row.locator('.email-set-btn').first().click();
    await row.locator('.email-set-form input').fill('test.person');
    const before = await page.evaluate(() => window.scrollY);
    await row.locator('.email-set-save').click();
    const mine = page.locator(`.acct-row[data-member="${name}"]`);
    await expect(mine.locator('.email-set-btn').first(), 'the saved row now offers Edit').toHaveText('Edit email');
    await expect(mine.locator('.email-set-btn').first(), 'focus is on the member’s own Edit').toBeFocused();
    expect(Math.abs(await page.evaluate(() => window.scrollY) - before), 'the page did not jump to the grade filter').toBeLessThan(60);
    await mine.locator('.email-set-btn--remove').click();                // arms ("Remove?")
    await pastDoubleTap(page);
    await mine.locator('.email-set-btn--remove').click();                // removes
    await expect(mine.locator('.email-set-btn').first()).toHaveText('Set email');
    await expect(mine.locator('.email-set-btn').first(), 'after a removal, focus is on the member’s own Set email').toBeFocused();
    // What was written, and whose record went: this member's, and nobody else's.
    expect(await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return {
        saved: (e.setWrites || []).map((/** @type {any} */ w) => [w.path, w.data.memberName, w.data.workEmail]), removed: e.deletedPaths };
    })).toEqual({ saved: [[`staffContact/${name}`, name, 'test.person@chilternrailways.co.uk']], removed: [`staffContact/${name}`] });
});

test('operations account status: a work-email Remove of unknown outcome says so, and stays off', async ({ page }) => {
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });   // invented, on the roster Account status lists
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = { authUser: true, failDeleteCode: 'auth/signed-out-during-request', docs: [],
            docsByPath: { staffContact: [{ id: 'A. Haexample', memberName: 'A. Haexample', workEmail: 'a.haexample@chilternrailways.co.uk' }], passwordStatus: [], resetRequests: [] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, 'A. Haexample');
    const remove = page.locator('.email-set-btn--remove').first();
    await remove.click();          // arms ("Remove?")
    await pastDoubleTap(page);
    await remove.click();          // removes
    await expect(page.locator('.acct-row .email-set-error').first()).toHaveText(/signed out before this removal was confirmed/);
    await expect(remove).toBeDisabled();
});

// ── EVERY OPERATIONS WRITE EXPLAINS A WAIT (Nov 2026 review) ────────────────────────────────────
// Admin (v24.21) and Settings (v24.38) say when a write is waiting on the server; Operations' saves sat
// on a bare "Saving…" or a silently disabled button. And Remove's "Confirm?" timer (now Admin's shared two-tap), armed
// by the first tap, went on running through the delete and turned "Removing…" back into "Remove".
const ACCT_EMAIL_ROWS = { staffContact: [{ id: 'A. Haexample', memberName: 'A. Haexample', workEmail: 'a.haexample@chilternrailways.co.uk' }], passwordStatus: [], resetRequests: [] };

// AN EDIT, NOT A LOCAL PART (edit-sequence tests, 25 Nov 2026). The form opens a saved address whole, and the box
// adds the domain when it is left without an "@". With the "@" deleted that made
// "a.haexamplechilternrailways.co.uk@chilternrailways.co.uk" — a valid Chiltern address, so Save took it.
test('operations account status: deleting the @ from a saved email is refused, never completed with the domain again', async ({ page }) => {
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });
    await page.addInitScript((byPath) => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: byPath };
    }, ACCT_EMAIL_ROWS);
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, 'A. Haexample');
    const row = page.locator('.acct-row').filter({ has: page.locator('.email-set-btn--remove') }).first();
    await row.locator('.email-set-btn').first().click();
    const input = row.locator('.email-set-form input');
    await expect(input).toHaveValue('a.haexample@chilternrailways.co.uk');
    await input.press('End');
    for (let i = 0; i < 'chilternrailways.co.uk'.length; i++) await input.press('ArrowLeft');
    await input.press('Backspace');
    await expect(input).toHaveValue('a.haexamplechilternrailways.co.uk');
    await row.locator('.email-set-save').click();
    await expect(input, 'the domain is not added a second time').toHaveValue('a.haexamplechilternrailways.co.uk');
    await expect(row.locator('.email-set-error')).toHaveText('⚠ That doesn’t look like an email address. Check it and save again.');
    await expect(row.locator('.email-set-form'), 'nothing was saved').toHaveCount(1);
});

test('operations account status: a Remove waiting on the server says so, and keeps saying "Removing…"', async ({ page }) => {
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });
    await page.clock.install();
    await page.addInitScript((byPath) => {
        /** @type {any} */ (window).__E2E = { slowSaveMs: 300, failDeleteCode: 'unavailable', deleteDelayMs: 20_000, docs: [], docsByPath: byPath };
    }, ACCT_EMAIL_ROWS);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.clock.runFor(2000);
    await openAccounts(page, 'A. Haexample');
    const remove = page.locator('.email-set-btn--remove').first();
    await remove.click();                       // arms "Remove?"
    await page.clock.runFor(600);               // past the double-tap minimum (TWO_TAP_MIN_MS)
    await remove.click();                       // removes; the harness holds the delete for twenty seconds: the clock runs on under a slow engine
    await expect(remove).toHaveText('Removing…');
    await page.clock.runFor(4500);              // the delete is still held
    await page.locator('.sp-door-title').first().click();   // a press elsewhere leaves an ARMED question, never a delete under way
    await expect(remove).toHaveText('Removing…');
    await expect(page.locator('#slowSaveNotice')).toBeVisible();
    await page.clock.runFor(16_000);            // the delete is refused
    await expect(page.locator('.acct-row .email-set-error').first()).toHaveText(/Couldn’t remove/);
    await expect(page.locator('#slowSaveNotice')).toBeHidden();
});

test('operations account status: an email Save waiting on the server says so', async ({ page }) => {
    // The harness's setDoc lands at once, so the save is held by patching the served firebase-client.js
    // (the shape stubUsageReads uses) — loud if the anchor moves.
    await page.route('**/firebase-client.js', async route => {
        const res = await route.fetch();
        const src = await res.text();
        const anchor = 'export async function saveStaffContact(memberName, workEmail) {';
        if (!src.includes(anchor)) throw new Error(`save-hold anchor no longer matches — "${anchor}" in firebase-client.js`);
        await route.fulfill({ response: res, contentType: 'text/javascript',
            body: src.replace(anchor, anchor + ' await new Promise(r => { globalThis.__E2E.landSave = r; });') });
    });
    await page.addInitScript((byPath) => { /** @type {any} */ (window).__E2E = { slowSaveMs: 200, docs: [], docsByPath: byPath }; }, ACCT_EMAIL_ROWS);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const row = page.locator('.acct-row').filter({ hasNot: page.locator('.email-set-btn--remove') }).first();
    await row.locator('.email-set-btn').click();
    await row.locator('.email-set-form input').fill('test.person@chilternrailways.co.uk');
    await row.locator('.email-set-save').click();
    await expect(page.locator('#slowSaveNotice')).toBeVisible();
    await page.evaluate(() => /** @type {any} */ (window).__E2E.landSave());
    await expect(page.locator('#slowSaveNotice')).toBeHidden();
});

test('operations reset requests: a Clear waiting on the server says so', async ({ page }) => {
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { slowSaveMs: 200, failDeleteCode: 'unavailable', deleteDelayMs: 1500,
            docs: [{ id: 'A. Haexample', requestedAt: Date.now() - 60_000, count: 1 }] };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('.btn-rr-clear[data-member="A. Haexample"]').click();
    await expect(page.locator('#slowSaveNotice')).toBeVisible();
    await expect(page.locator('.rr-row .rr-error')).toHaveText(/Couldn.t clear/);
    await expect(page.locator('#slowSaveNotice')).toBeHidden();
});

// ── A ROW BUTTON'S NAME LEADS WITH ITS WORDS, IN EVERY STATE (WCAG 2.5.3, Nov 2026 review) ──────
// The Account status buttons had FIXED names. "Set email" was named "Set work email for …", so somebody
// driving by voice said what they saw and reached nothing; and "Cancel", "Confirm?", "Removing…",
// "Resetting…" and "Retry" kept the name of the state before, so a screen reader was not told the
// button had changed. axe's own containment rule, on this card only, in each state a row can be in.
/** @param {import('@playwright/test').Page} page */
const nameMismatches = async (page) => (await new AxeBuilder({ page }).include('#accountStatusCard')
    .withRules(['label-content-name-mismatch']).analyze()).violations.flatMap(v => v.nodes.map(n => n.target.join(' ')));

test('operations account status: every row button\'s name holds its visible words, in every state', async ({ page }) => {
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });
    await page.addInitScript((byPath) => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], failDeleteCode: 'unavailable', deleteDelayMs: 60_000, docsByPath: byPath };
    }, ACCT_EMAIL_ROWS);
    // Hermetic: with a stub user signed in, the audit and the sign-in counts would otherwise fetch.
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));
    const plans = ['hold', 500, 200];   // the first reset never answers, the second fails, the third lands
    await page.route('**/resetMemberPassword', route => {
        const plan = plans.shift();
        if (plan === 'hold') return;
        return route.fulfill({ status: Number(plan), contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify(plan === 200 ? { revoked: true, notified: true } : { error: 'Reset failed' }) });
    });
    /** @type {() => void} */ let landCode = () => {};
    await page.exposeFunction('__landCode', () => landCode());
    await page.route('**/issueRecoveryCode', route => { landCode = () => { void route.fulfill(CODE_ANSWER()); }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, 'A. Haexample');
    await expect(page.locator('.acct-row').first()).toBeVisible();
    expect(await nameMismatches(page), 'resting: Set email · Edit · Remove · Give a code').toEqual([]);

    const plain = page.locator('.acct-row').filter({ hasNot: page.locator('.email-set-btn--remove') }).first();
    await plain.locator('.email-set-btn').click();
    await expect(plain.locator('.email-set-btn')).toHaveText('Cancel');
    expect(await nameMismatches(page), 'the form open: Cancel').toEqual([]);

    const remove = page.locator('.email-set-btn--remove').first();
    await remove.click();
    await expect(remove).toHaveText('Remove?');
    expect(await nameMismatches(page), 'Remove armed: Remove?').toEqual([]);
    await pastDoubleTap(page);
    await remove.click();
    await expect(remove).toHaveText('Removing…');
    expect(await nameMismatches(page), 'Remove under way: Removing…').toEqual([]);

    const resetOn = async (/** @type {number} */ i) => {
        await openAccount(page.locator('.acct-row').nth(i));
        await askReset(page, page.locator('.acct-row').nth(i));
        await page.locator('.lb-overlay.open .dialog-btn-confirm').click();   // an earlier, closed dialog is still in the DOM
    };
    await resetOn(0);
    await expect(page.locator('.acct-row').nth(0).locator('.btn-acct-code')).toHaveText('Resetting…');
    expect(await nameMismatches(page), 'a reset under way: Resetting…').toEqual([]);
    await resetOn(1);
    await expect(page.locator('.acct-row').nth(1).locator('.btn-acct-code')).toHaveText('Try again');
    expect(await nameMismatches(page), 'a reset that failed: Try again').toEqual([]);
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();   // the 500's own sentence, shown since the sign-in audit (Nov 2026)
    await resetOn(2);
    await expect(page.locator('.acct-row').nth(2).locator('.btn-acct-code')).toHaveText('Reset ✓');
    await expect(page.locator('.acct-row').nth(2).locator('.btn-acct-code')).toHaveAttribute('aria-label', /done/);
    expect(await nameMismatches(page), 'a reset that landed: Reset ✓').toEqual([]);
    await openAccount(page.locator('.acct-row').nth(3));
    const codeBtn = page.locator('.acct-row').nth(3).locator('.btn-acct-code');
    await codeBtn.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(codeBtn).toHaveText('Making a code…');
    expect(await nameMismatches(page), 'a code on its way: Making a code…').toEqual([]);
    await page.evaluate(() => /** @type {any} */ (window).__landCode());
    await expect(codeBtn).toHaveText('Code given ✓');
    expect(await nameMismatches(page), 'a code that landed: Code given ✓').toEqual([]);
});

// ── KEYBOARD FOCUS IS NEVER DROPPED ON THE PAGE (Nov 2026 review) ───────────────────────────────
// Escape in the inline email form removed the field that had focus and returned it nowhere, and a reset
// that landed re-drew the list under the button that had made it — the save and remove paths already
// put focus somewhere visible; these two did not.
test('operations account status: Escape out of the email form returns focus to its button', async ({ page }) => {
    await page.addInitScript((byPath) => { /** @type {any} */ (window).__E2E = { docs: [], docsByPath: byPath }; }, ACCT_EMAIL_ROWS);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    const row = page.locator('.acct-row').filter({ hasNot: page.locator('.email-set-btn--remove') }).first();
    const btn = row.locator('.email-set-btn');
    await btn.focus();
    await page.keyboard.press('Enter');
    await expect(row.locator('.email-set-form input')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(row.locator('.email-set-form')).toHaveCount(0);
    await expect(btn).toHaveText('Set email');
    await expect(btn, 'focus fell to the page').toBeFocused();
});

test('operations account status: a reset that lands keeps focus on that row\'s button', async ({ page }) => {
    const name = await inventedCea(page);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await page.route('**/resetMemberPassword', route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ revoked: true, notified: true }),
    }));
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, name);
    const row = page.locator(`.acct-row[data-member="${name}"]`);
    await askReset(page, row);
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    const again = page.locator(`.acct-row[data-member="${name}"] .btn-acct-code`);
    await expect(again).toHaveText('Reset ✓');
    await expect(again, 'the re-drawn list took focus with it').toBeFocused();
});

// A RESET STILL ON ITS WAY SURVIVES A REDRAW, AND ITS FAILURE IS SAID (a slow-save audit, 14 Dec 2026). The grade filter
// rebuilds every row; a reset out at the time came back with Reset ready to press again — a second reset — and its
// failure then said "Try again" on a button that had gone, so nothing on screen said it had failed.
test('operations account status: a reset out during a redraw stays "Resetting…", and its failure is said on the row', async ({ page }) => {
    const name = await inventedCea(page);
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    /** @type {(() => void)|null} */ let fail = null;
    await page.route('**/resetMemberPassword', route => { fail = () => route.abort('failed'); });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, name);
    const reset = page.locator(`.acct-row[data-member="${name}"] .btn-acct-code`);
    await askReset(page, page.locator(`.acct-row[data-member="${name}"]`));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(reset).toHaveText('Resetting…');
    await expect.poll(() => fail !== null, { message: 'premise: the reset was sent' }).toBe(true);
    // The whole list is redrawn under it: the filter, chosen again.
    await page.locator('#acctGradeFilter').evaluate((/** @type {HTMLSelectElement} */ el) => el.dispatchEvent(new Event('change')));
    await expect(reset, 'the redrawn row still says it is resetting').toHaveText('Resetting…');
    await expect(reset, 'and offers no second reset').toBeDisabled();
    /** @type {any} */ (fail)();
    await expect(reset, 'the failure is said on the row as it is now').toHaveText('Try again');
    await expect(reset).toBeEnabled();
});

// AN ANSWER IS NEVER SAID TO A ROW THAT HAS GONE (an audit, 16 Dec 2026): a reset that failed while the grade filter hid
// the member said "Try again" on a button no longer on the page, and back on All grades the row read plain, as
// if nothing had been pressed. The answer is kept by member (operations-account-row.js → createRowLedger): the note
// under the counts says whose answer is waiting, and the row says it when it is back.
test('operations account status: a reset that fails while the filter hides the member says so when the row is back', async ({ page }) => {
    const name = await inventedCea(page);   // a CEA, so the CES grade does not list them
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    /** @type {(() => void)|null} */ let fail = null;
    await page.route('**/resetMemberPassword', route => { fail = () => route.abort('failed'); });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, name);
    const filter = page.locator('#acctGradeFilter');
    /** The grade filter chosen as its sheet chooses it: the value, then `change`. @param {string} grade */
    const choose = (grade) => filter.evaluate((el, g) => {
        /** @type {HTMLSelectElement} */ (el).value = g; el.dispatchEvent(new Event('change'));
    }, grade);
    const reset = page.locator(`.acct-row[data-member="${name}"] .btn-acct-code`);
    await askReset(page, page.locator(`.acct-row[data-member="${name}"]`));
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(reset).toHaveText('Resetting…');
    await expect.poll(() => fail !== null, { message: 'premise: the reset was sent' }).toBe(true);
    await choose('CES');
    await expect(reset, 'premise: the grade does not list them').toHaveCount(0);
    /** @type {any} */ (fail)();
    await expect(page.locator('.lb-overlay.open .dialog-title')).toHaveText('Couldn’t confirm the reset');
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    const note = page.locator('.acct-parked-note');
    await expect(note, 'nothing on the page said an answer had come').toContainText(`The answer for ${name} is waiting on their row`);
    await choose('');
    await expect(reset, 'the row was drawn plain, as if nothing had been pressed').toHaveText('Try again');
    await expect(reset).toBeEnabled();
    await expect(note).toBeHidden();
});

// WCAG 2.5.3 again: each file input's name must hold the words of the label that stands for it on
// screen ("Choose file" on the four upload cards, "Choose leave file"). They were "Choose huddle PDF or Word
// document" and the like, so "click Choose file" reached nothing. axe does not test inputs for this,
// so it is measured here.
test('operations: every file input\'s name begins with the words of its visible label', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const pairs = await page.locator('label.huddle-file-label').evaluateAll(labels => labels.map(l => [
        (l.textContent || '').trim(), document.getElementById(l.getAttribute('for') || '')?.getAttribute('aria-label') || '']));
    expect(pairs.length, 'premise: five file inputs — the three documents, the roster PDF and the leave file').toBe(5);
    for (const [label, name] of pairs) expect(name.startsWith(label), `"${name}" does not begin with "${label}"`).toBe(true);
});

test('operations account status: a failed Remove leaves the open edit form its own error line', async ({ page }) => {
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });
    // 48-hour review, Nov 2026. The Remove failure cleared the FIRST error line in the row — with the
    // edit form open, that was the form's — so the form's own save failure then wrote to a detached
    // element and the admin saw nothing at all.
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = { authUser: true, failDeleteCode: 'unavailable', failSetCode: 'unavailable', docs: [],
            docsByPath: { staffContact: [{ id: 'A. Haexample', memberName: 'A. Haexample', workEmail: 'a.haexample@chilternrailways.co.uk' }], passwordStatus: [], resetRequests: [] } };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, 'A. Haexample');
    const row = page.locator('.acct-row').filter({ has: page.locator('.email-set-btn--remove') }).first();
    await row.locator('.email-set-btn:not(.email-set-btn--remove)').click();   // Edit: the form opens
    await expect(row.locator('.email-set-form')).toBeVisible();
    const remove = row.locator('.email-set-btn--remove');
    await remove.click();
    await pastDoubleTap(page);
    await remove.click();                                                       // the Remove fails
    await expect(row.locator('.email-set-error').last()).toHaveText(/Couldn’t remove/);
    await row.locator('.email-set-save').click();                               // and the form's save fails
    await expect(row.locator('.email-set-form .email-set-error')).toHaveText(/Couldn’t save/);
});

test('operations reset requests: a Clear that fails AFTER the list was redrawn reports on the row now shown', async ({ page }) => {
    // The list re-renders on a notification tap (#reset-requests) or a queued reload. The failure
    // used to be appended to the row that had been replaced — off the page, so nobody saw it.
    await page.addInitScript(() => {
        window.__E2E = {
            failDeleteCode: 'auth/signed-out-during-request', deleteDelayMs: 800,
            docs: [{ id: 'A. Haexample', requestedAt: Date.now() - 60_000, count: 1 }],
        };
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('.btn-rr-clear[data-member="A. Haexample"]').click();
    await page.evaluate(() => { location.hash = '#reset-requests'; });   // the redraw, mid-delete
    await expect(page.locator('.rr-row .rr-error')).toHaveText(/signed out before this clear was confirmed/);
    await expect(page.locator('.btn-rr-clear[data-member="A. Haexample"]'), 'an unknown outcome keeps Clear off on the live row too').toBeDisabled();
});

// ── WHAT A RESET THE SERVER ANSWERED SAYS — through the real button (openForReset, below) ─────────────────────────────
// · A REFUSED RESET SAYS WHY, AND OFFERS NO RETRY (whole-app review, Oct 2026): a 404 "run Set up accounts first" or a
//   403 became a bare "Retry" that could never succeed, with the server's sentence only in the console.
// · A refusal whose body is not the endpoint's own sentence — an HTML page from in front of the function — was shown
//   VERBATIM as the reason (Nov 2026 review). The endpoint's own 4xx all come before anything changed, so it says so.
// · A RESET THE SERVER COULD NOT RECORD CHANGED NOTHING (Nov 2026): a device the reset signs out is kept out only by the
//   SAVED resetAt (AUTH_AND_SESSIONS 23), so the server stamps it FIRST and answers 503 when it cannot.
// · AN ACCOUNT TAKEN BACK WAITS ON SET UP ACCOUNTS (v24.57): it holds no claim yet, so that step leads.
// (A reset that landed in full — "Reset ✓" on the row — is the lost-phone test's first press, below.)
for (const [label, o, says, button] of /** @type {Array<[string, any, string[], string|null]>} */ ([
    ['a refused reset names the server\'s reason and offers no Try again',
        { status: 404, answer: { error: 'There’s no sign-in account for B. Toexample yet. Run Set up accounts first.' } },
        ['The reset was refused', 'Run Set up accounts first'], 'Give a code'],
    ['a refusal that is an HTML page is not shown as the reason',
        { status: 404, body: '<!DOCTYPE html><html lang=en><title>Error 404 (Not Found)!!1</title><p><b>404.</b> That’s an error.' },
        ['The reset was refused', 'Nothing was reset'], null],
    ['a reset the server could not record says nothing changed, and offers Try again',
        { status: 503, answer: { error: 'Could not record the reset, so nothing was changed — try again' } },
        ['The reset didn’t go through', 'nothing was changed'], 'Try again'],
    ['a reset that took an account back says to run Set up accounts',
        { answer: { revoked: true, notified: true, takenBack: true } },
        ['Account taken back — run Set up accounts', 'Run Set up accounts next'], null],
])) {
    test(`operations: ${label}`, async ({ page }) => {
        const { row } = await openForReset(page, o);
        await pressReset(page, row);
        const dialog = page.locator('.lb-overlay.open');
        for (const s of says) await expect(dialog).toContainText(s);
        await expect(dialog, 'markup is never shown').not.toContainText('<');
        if (button) await expect(row.locator('.btn-acct-code')).toHaveText(button);
    });
}

// ── A LOST OR STOLEN PHONE, AND WHAT EVERY RESET SAYS (sign-in audit D1/A1 and E2, and the 500's sentence — 13 Nov 2026) ──
// A reset's "🔑 Password reset" notice landed on the lock screen of the very phone that was lost, and the phone kept
// getting the member's notices. The Reset dialog now asks, with an unticked box; ticked, the request asks for
// `lostDevice: true` and the server sends no notice and deletes every push record the member owns. The words are
// operations-reset.js's; these drive the real page — the body sent, and what each answer says.
/** Operations with the reset endpoint answering `answer` (as JSON) or `body` (as a page), recording each body sent.
 *  @param {import('@playwright/test').Page} page @param {{ status?: number, answer?: any, body?: string }} o */
async function openForReset(page, { status = 200, answer = {}, body } = {}) {
    const name = await inventedCea(page);
    /** @type {any[]} */ const sent = [];
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await page.route('**/resetMemberPassword', route => {
        if (route.request().method() === 'POST') sent.push(route.request().postDataJSON());
        return route.fulfill({ status, contentType: body ? 'text/html' : 'application/json',
            headers: { 'access-control-allow-origin': '*' }, body: body ?? JSON.stringify(answer) });
    });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page, name);
    return { sent, row: page.locator(`.acct-row[data-member="${name}"]`), name };
}
/** Open a row's question and take its second choice, which leaves the Reset's own question open.
 *  @param {import('@playwright/test').Page} page @param {import('@playwright/test').Locator} row */
async function askReset(page, row) {
    await row.locator('.btn-acct-code').click();
    await page.locator('.lb-overlay.open .dialog-other').click();
    await expect(page.locator('.lb-overlay.open .dialog-title')).toHaveText('Reset password?');
}
/** Ask for a Reset, tick the lost-phone box if asked, and confirm. @param {import('@playwright/test').Page} page @param {any} row */
async function pressReset(page, row, { lost = false } = {}) {
    await askReset(page, row);
    const dialog = page.locator('.lb-overlay.open');
    if (lost) await dialog.getByRole('checkbox', { name: LOST_PHONE.label }).check();
    await dialog.locator('.dialog-btn-confirm').click();
}
const LANDED = { ok: true, revoked: true, notified: true };

// ── GIVE A CODE (owner, 26 Dec 2026) ────────────────────────────────────────────────────────────
// The first answer to "I can't get in" (operations-code.js). The pop-up is the only copy of the code there is, so what a
// browser must show is that nothing but a press that means it takes the code away, and that afterwards it is nowhere.
const CODE = 'J7KM-42PX-QT';
/** @param {any} [more] @returns {any} */
const CODE_ANSWER = (more = {}) => ({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
    body: JSON.stringify({ ok: true, code: CODE, expiresAt: new Date(Date.now() + 864e5).toISOString(), ...more }) });

test('operations: a code is asked for by name, shown once in groups, and only a press that means it takes it away', async ({ page }) => {
    const { row, name } = await openForReset(page);
    /** @type {any[]} */ const sent = [];
    await page.route('**/issueRecoveryCode', route => { sent.push(route.request().postDataJSON()); return route.fulfill(CODE_ANSWER()); });
    const btn = row.locator('.btn-acct-code');
    await btn.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('.lb-overlay.open');
    await expect(dialog.locator('.dialog-title')).toHaveText(`Give ${name} a one-time code?`);
    await expect(dialog.getByRole('checkbox', { name: LOST_PHONE.label })).not.toBeChecked();
    await expect(dialog.locator('.dialog-btn-confirm'), 'giving a code destroys nothing').not.toHaveClass(/\bdanger\b/);
    const axe = async () => { await atRest(page); return (await new AxeBuilder({ page }).include('.lb-overlay.open').analyze()).violations.map(v => v.id); };
    expect(await axe(), 'axe, the question open').toEqual([]);
    // It answers when the server does, so a tap already on its way must not press Done on the only copy (overlay-tap.js).
    const held = page.waitForFunction(() => !!document.querySelector('.give-code-value') && document.body.classList.contains('overlay-arriving'), null, { polling: 'raf' });
    await dialog.getByRole('button', { name: 'Give a code' }).click();
    await held;
    await expect(dialog.locator('.give-code-value')).toHaveText(CODE);
    expect(sent).toEqual([{ member: name }]);
    await expect(dialog, 'a screen reader spells it').toContainText('The code is J 7 K M, 4 2 P X, Q T.');
    expect(await axe(), 'axe, the code open').toEqual([]);
    await expect(btn, 'premise: the list has been read again behind it').toHaveText('Code given ✓');
    await expect.poll(() => dialog.evaluate(d => d.contains(document.activeElement)), 'the row took the keyboard back from the code').toBe(true);
    // COPY COPIES THE CODE, the only one there is: an empty one said “Copied ✓” too (1 Jan 2027). A browser that refuses says so.
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (/** @type {string} */ t) => { /** @type {any} */ (window).__copied = t; } } }));
    await dialog.getByRole('button', { name: 'Copy code' }).click();
    await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await page.evaluate(() => /** @type {any} */ (window).__copied)).toBe(CODE);
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
    await dialog.getByRole('button', { name: 'Copied' }).click();
    await expect(dialog.getByRole('button', { name: 'Couldn’t copy' })).toBeVisible();
    await page.mouse.click(5, 5);
    await expect(dialog.locator('.give-code-value'), 'a tap beside it threw the only copy away').toBeVisible();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    await expect(btn).toBeFocused();
    await expect.poll(() => page.evaluate((c) => document.body.textContent?.includes(c), CODE), 'the code stayed in the page').toBe(false);
});

test('operations: a lost phone\'s code asks the server for that, and says what did not finish', async ({ page }) => {
    const { row, name } = await openForReset(page);
    /** @type {any[]} */ const sent = [];
    await page.route('**/issueRecoveryCode', route => { sent.push(route.request().postDataJSON());
        return route.fulfill(CODE_ANSWER({ lostDevice: true, revoked: false })); });
    await row.locator('.btn-acct-code').click();
    const dialog = page.locator('.lb-overlay.open');
    await dialog.getByRole('checkbox', { name: LOST_PHONE.label }).check();
    await dialog.locator('.dialog-btn-confirm').click();
    await expect(dialog.locator('.give-code-warning')).toContainText('couldn’t be signed out straight away');
    await expect(dialog.locator('.dialog-message')).toContainText('never the lost one');
    expect(sent).toEqual([{ member: name, lostDevice: true }]);
});

test('operations: a code that could not be made says why, and Try again asks for a code', async ({ page }) => {
    const { row } = await openForReset(page);
    await page.route('**/issueRecoveryCode', route => route.fulfill({ status: 503, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'The code could not be saved, so there is none to give.' }) }));
    await row.locator('.btn-acct-code').click();
    const dialog = page.locator('.lb-overlay.open');
    await dialog.locator('.dialog-btn-confirm').click();
    await expect(dialog.locator('.dialog-message')).toHaveText('The code could not be saved, so there is none to give.');
    await dialog.locator('.dialog-btn-confirm').click();
    await expect(row.locator('.btn-acct-code')).toHaveText('Try again');
    await row.locator('.btn-acct-code').click();
    await expect(dialog.locator('.dialog-title')).toContainText('one-time code?');
});

// A code lands seconds after the press. Under a list the admin had opened meanwhile, it was covered and held the keyboard, so
// one Escape, meant for the list, threw away the only copy.
test('operations: a code that lands under an open list is drawn over it', async ({ page }) => {
    const { row } = await openForReset(page);
    /** @type {() => void} */ let land = () => {};
    await page.route('**/issueRecoveryCode', route => { land = () => { void route.fulfill(CODE_ANSWER()); }; });
    await row.locator('.btn-acct-code').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    await page.locator('#acctGradeFilterTrigger').click();
    await expect(page.locator('.picker-sheet-overlay.open')).toBeVisible();
    land();
    const code = page.locator('.give-code-value');
    await expect(code).toHaveText(CODE);
    await expect.poll(() => code.evaluate(v => { const r = v.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.lb-overlay') === v.closest('.lb-overlay'); }),
        'the list was drawn over the code').toBe(true);
    await page.keyboard.press('Escape');
    await expect(code).toHaveCount(0);
    await expect(page.locator('.picker-sheet-overlay.open'), 'one press, one pop-up').toBeVisible();
});


test('operations: Reset asks about a lost phone, unticked, and asks the server for it only when ticked', async ({ page }) => {
    const { sent, row, name } = await openForReset(page, { answer: LANDED });
    await askReset(page, row);
    const box = page.locator('.lb-overlay.open').getByRole('checkbox', { name: LOST_PHONE.label });
    await expect(box).not.toBeChecked();
    await expect(box).toHaveAccessibleDescription(LOST_PHONE.hint);
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(row.locator('.btn-acct-code')).toHaveText('Reset ✓');
    expect(sent, 'an unticked box sends exactly what a reset has always sent').toEqual([{ member: name }]);
    await pressReset(page, row, { lost: true });
    await expect.poll(() => sent.length).toBe(2);
    expect(sent[1]).toEqual({ member: name, lostDevice: true });
});

test('operations: the lost-phone box is the dialog\'s first stop — Space ticks it, Enter does not confirm, Tab reaches the buttons', async ({ page }) => {
    const { sent, row } = await openForReset(page, { answer: LANDED });
    await askReset(page, row);
    const dialog = page.locator('.lb-overlay.open');
    const box = dialog.getByRole('checkbox', { name: LOST_PHONE.label });
    await expect(box).toBeFocused();
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    await page.keyboard.press('Enter');
    // The box itself, not "a dialog": a confirmed reset would put up its outcome, which is a dialog too.
    await expect(box, 'Enter on the box confirmed the reset').toBeVisible();
    await expect(box).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.locator('.dialog-btn-cancel')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dialog.locator('.dialog-btn-confirm')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    await expect(row.locator('.btn-acct-code'), 'a dismissed dialog reset nothing').toHaveText('Give a code');
    expect(sent).toEqual([]);
});

for (const [label, answer, title, says, never] of /** @type {Array<[string, any, string, string[], RegExp]>} */ ([
    ['a lost-phone reset says what it did, and that nobody told them',
        { ...LANDED, notified: false, lostDevice: true, pushReleased: 2 }, 'Password reset — tell them yourself',
        ['was reset to their surname', 'signed out on every device, the lost phone included', 'notifications are now off on every device',
            'No reset notice was sent. Tell', 'their surname signs in to their account — on the lost phone too'],
        /No reset notice reached|couldn’t/],
    ['a lost-phone reset whose notifications could not be switched off says so, and to reset again with the box ticked',
        { ...LANDED, notified: false, lostDevice: true, pushReleaseFailed: true }, 'Password reset — notifications still on',
        ['couldn’t be switched off', 'Reset again with the box ticked', 'No reset notice was sent'], /notifications are now off/],
    ['a ticked box an older server ignored says the lost-phone step did not run',
        LANDED, 'Password reset — the lost-phone step didn’t run',
        ['was reset to their surname', 'The lost-phone step didn’t run', 'the usual reset notice went to their devices', 'Reset again with the box ticked'],
        /No reset notice was sent/],
])) {
    test(`operations: ${label}`, async ({ page }) => {
        const { row, name } = await openForReset(page, { answer });
        await pressReset(page, row, { lost: true });
        const dialog = page.locator('.lb-overlay.open');
        await expect(dialog.locator('.dialog-title')).toHaveText(title);
        for (const s of says) await expect(dialog).toContainText(s);
        if (title.endsWith('yourself')) await expect(dialog).toContainText(`Tell ${name} yourself`);
        await expect(dialog).not.toContainText(never);
        await expect(row.locator('.btn-acct-code')).toHaveText('Reset ✓');
    });
}

// A SIGN-OUT THAT FAILED NO LONGER HIDES THAT NOBODY TOLD THEM (sign-in audit E2). "They have not been told" was shown
// only when the sign-out had worked, so the admin of a member with no notifications heard nothing about telling them;
// and the failed sign-out itself is not the open door it read as — the password change ends those sign-ins within the
// hour, so the line says so and offers the reset that ends them now.
test('operations: a reset whose sign-out failed still says nobody told them, and that those sign-ins end within the hour', async ({ page }) => {
    const { row, name } = await openForReset(page, { answer: { ok: true, revoked: false, revokeFailed: true, notified: false } });
    await pressReset(page, row);
    const dialog = page.locator('.lb-overlay.open');
    await expect(dialog.locator('.dialog-title')).toHaveText('Password reset — not signed out yet');
    await expect(dialog).toContainText('when it next renews, within the hour — reset again to sign them out now');
    await expect(dialog).toContainText(`No reset notice reached ${name}’s devices, so they have not been told. Let them know their password is now their surname.`);
    await expect(dialog, 'they are not signed out yet, so nothing may say they are').not.toContainText('and they are signed out');
});

// WHAT BECAME OF A RESET IS A REPORT (whole-app check, 17 Nov 2026). It came in the question's dialog, "Cancel"
// beside "OK" — and beside a reset that had already happened, Cancel read as a way to undo it. And once it was read,
// focus went back to the button that opened it, which the list had re-drawn by then, so it fell to the page.
test('operations: a reset\'s report has one button, OK — and closing it returns focus to that row\'s button', async ({ page }) => {
    const { row, name } = await openForReset(page, { answer: { ok: true, revoked: true, notified: false } });
    await askReset(page, row);
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();       // the question: Reset
    const report = page.locator('.lb-overlay.open').filter({ hasText: 'they have not been told' });
    await expect(report).toBeVisible();
    await expect(report.locator('.dialog-btn-cancel'), 'nothing to cancel: the reset has happened').toHaveCount(0);
    await expect(report.locator('.dialog-btn-confirm')).toHaveText('OK');
    await expect(report.locator('.dialog-btn-confirm')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    await expect(page.locator(`.acct-row[data-member="${name}"] .btn-acct-code`), 'focus fell to the page').toBeFocused();
});

// A NOTIFICATION TAP IS NOT A BACK PRESS (whole-app check, 17 Nov 2026). Tapped while Operations is open, a push is a
// hash navigation of this page, which fires popstate before hashchange — and overlay.js reads every popstate as
// Android Back, so the tap closed whatever was open: the "Reset password?" question vanished, and the entry the tap
// pushed stayed behind as a Back press that did nothing. The Calendar's own hashes have been claimed since 10 Nov.
test('operations: a notification tap leaves an open question open, and takes its own history entry back off', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } }; });
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await openAccounts(page);
    await askReset(page, page.locator('.acct-row').first());
    const question = page.locator('.lb-overlay.open').filter({ hasText: 'Reset password?' });
    await expect(question).toBeVisible();
    await expect.poll(() => page.evaluate(() => history.state?.mybOverlay), 'premise: the question has its Back entry').toBe(true);
    await page.evaluate(() => { location.hash = '#reset-requests'; });          // the reset-request push, tapped
    await expect(page.locator('#resetRequestsBody'), 'the tap was followed').toHaveClass(/\bopen\b/);
    await expect.poll(() => page.evaluate(() => location.hash)).toBe('');
    await expect(question, 'the tap was read as Back, and closed the question').toBeVisible();
    await expect.poll(() => page.evaluate(() => history.state?.mybOverlay), 'the tap\'s entry was left behind').toBe(true);
    await page.evaluate(() => history.back());                                   // ONE Back closes the question
    await expect(question).toBeHidden();
});

// A 500 SAYS WHAT THE SERVER SAID (sign-in audit, Nov 2026): the endpoint's 500 now carries a sentence — that it is not known
// whether the password changed, or that nothing did — and it is shown as written, as the 503's has been, under a title
// that claims neither. A page from in front of the function is still not a reason.
// …AND A 500 WITH NO SENTENCE IS NEVER SILENT (an audit, 16 Dec 2026): a web page, or markup where the sentence should be,
// left a bare "Try again" and no word on whether the password had changed. Nobody knows whether it landed, so it says so
// as a timeout does — beside Try again, because resetting again is harmless (operations-reset.js → resetFailure).
for (const [what, o, shown] of /** @type {Array<[string, any, boolean]>} */ ([
    ['its sentence', { status: 500, answer: { error: 'It isn’t known whether the password changed — resetting again is safe.' } }, true],
    ['the unknown note, when the answer is a web page', { status: 500, body: '<!DOCTYPE html><title>Error 500</title><p>Server Error' }, false],
    ['the unknown note, when its sentence is markup', { status: 500, answer: { error: '<p>Internal Server Error</p>' } }, false],
])) {
    test(`operations: a reset the server answered 500 shows ${what}, beside Try again`, async ({ page }) => {
        const { row } = await openForReset(page, o);
        await pressReset(page, row);
        await expect(row.locator('.btn-acct-code')).toHaveText('Try again');
        if (shown) {
            const dialog = page.locator('.lb-overlay.open');
            await expect(dialog.locator('.dialog-title')).toHaveText('The reset ran into a problem');
            await expect(dialog.locator('.dialog-message')).toHaveText(o.answer.error);
        } else {
            // No sentence it can show: nobody knows whether it landed, so it says so as a timeout does, beside Try again.
            const dialog = page.locator('.lb-overlay.open');
            await expect(dialog.locator('.dialog-title')).toHaveText('Couldn’t confirm the reset');
            await expect(dialog.locator('.dialog-message')).toContainText('may have reached the server, but no answer came back that this page can read');
            await expect(dialog.locator('.dialog-message')).toContainText('Resetting again is safe.');
            await expect(dialog.locator('.dialog-message'), 'the markup is never shown').not.toContainText('<');
        }
    });
}

// ── A reset that timed out did not necessarily fail (v23.36) ────────────────────────────────────
// `fetch-timeout.js`'s header names `resetMemberPassword` when it says a timeout on a write must
// never be reported as "that failed" — the abort stops us waiting, not the server working. The
// admin who is told the reset failed goes and tells the member their old password still works,
// when their account may already be on the surname default with their other sessions revoked.
// Only a browser can see this: the message is composed in firebase-client.js (and was correct
// throughout), and the defect was the coordinator discarding it into a console warning.
test('operations: a reset whose server never answers is not reported as a failure', async ({ page }) => {
    const name = await inventedCea(page);
    await page.clock.install();
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window);
        w.__E2E = { authUser: true, docs: [], docsByPath: { staffContact: [], passwordStatus: [], resetRequests: [] } };
    });
    // The request leaves and never comes back — the stalled transport the bound exists for.
    await page.route('**/resetMemberPassword', () => { /* never fulfilled */ });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.clock.runFor(3000);
    await openAccounts(page, name);

    const row = page.locator(`.acct-row[data-member="${name}"]`);
    await row.locator('.btn-acct-code').click();
    await page.locator('.dialog-other').click();
    await page.clock.runFor(1000);
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await page.clock.runFor(1000);
    await expect(row.locator('.btn-acct-code')).toHaveText('Resetting…');

    // Past the client's own 65s budget (above the endpoint's 60s ceiling — fetch-timeout.js).
    await page.clock.runFor(70_000);

    // It SAYS it could not confirm, and tells the admin where to look.
    const dialog = page.locator('.lb-overlay.open');
    await expect(dialog).toContainText('Couldn’t confirm the reset');
    await expect(dialog).toContainText(String(name));
    await expect(dialog).toContainText('may still have gone through');
    // …and the button does not describe an outcome nobody knows. A dropped connection or a 5xx with no
    // sentence is just as unknown and DOES offer "Try again" (owner, 16 Dec 2026 — operations-reset.js
    // `resetFailure`); only the timeout leaves the button at rest.
    await expect(row.locator('.btn-acct-code')).toHaveText('Give a code');
});

test('operations: no account-status name is truncated at phone width', async ({ page }) => {
    /*
     * The NAME is what identifies a row on a long list, and at 375px it was the element being cut, while
     * a chip reading the same "Surname default" on every unmigrated row kept its full width (v21.72). No
     * behavioural test could see it: the DOM text was always complete. Only the pixels were wrong.
     * `scrollWidth > clientWidth` is the ellipsis itself, asked of the real rendered row.
     */
    await page.setViewportSize({ width: 375, height: 2000 });
    await seedSession(page);
    await seedMember(page);
    await page.goto('/operations.html');
    await expect(page.locator('#accountStatusCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => /** @type {HTMLElement|null} */ (
        document.querySelector('#accountStatusCard .card-header-toggle'))?.click());
    await expect(page.locator('.acct-name').first()).toBeVisible();
    const clipped = await page.evaluate(() => [...document.querySelectorAll('.acct-name')]
        .filter(el => el.scrollWidth > el.clientWidth + 1)
        .map(el => el.textContent));
    expect(clipped, 'account names clipped at 375px — the row cannot be identified').toEqual([]);
});

// …AND THE EMAIL FORM'S SAVE IS ITS FIELD'S WIDTH (polish, 29 Nov 2026). At 320px Save, wrapped under the
// address field, sat as a 56px stub at the left of the line.
test('operations: at 320px the work-email Save under its field is the field\'s width', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 2000 });
    await seedSession(page);
    await seedMember(page);
    await page.goto('/operations.html');
    await expect(page.locator('#accountStatusCard')).toBeVisible({ timeout: 10000 });
    await page.evaluate(() => /** @type {HTMLElement|null} */ (
        document.querySelector('#accountStatusCard .card-header-toggle'))?.click());
    await expect(page.locator('.acct-name').first()).toBeVisible();
    await openAccount(page.locator('.acct-row').first());
    await page.locator('.acct-row .email-set-btn').first().click();
    const form = page.locator('.email-set-form').first();
    await expect(form).toBeVisible();
    const [input, save] = await Promise.all([form.locator('.email-set-input').boundingBox(), form.locator('.email-set-save').boundingBox()]);
    expect(save?.y, 'premise: at 320px Save wraps under the address').toBeGreaterThan((input?.y ?? 0) + 10);
    expect(Math.abs((save?.width ?? 0) - (input?.width ?? 0)), `Save ${save?.width}px under a ${input?.width}px field`).toBeLessThanOrEqual(1);
});

// ── Staff Login Accounts: the provisioning audit (v22.53) ───────────────────────────────────────
// The rule is unit-tested next door and the card's own decisions in operations-account-setup.test.mjs; what only
// a browser answers is that the real card, on a real page load, reaches the endpoint and puts the
// answer where the admin will see it — including into the strip, which lives in a different module
// and is fed by a callback nothing else exercises end to end.
// The second test is the one worth having. The endpoint is UNREACHABLE in most other specs in this
// file (no route is registered), so they exercise the failure path — where the audit reports nothing
// because it does not know. That is intended, and indistinguishable from the audit not being wired at
// all, so it gets an assertion of its own.

const GAPS_URL = 'https://europe-west2-myb-roster.cloudfunctions.net/getAccountSetupGaps';

test('operations: account gaps reach the card BY NAME and the strip by group', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
            setUp: [{ name: 'B. Toexample', why: 'no-account' }, { name: 'S. Siexample', why: 'claims' }],
            leavers: ['B. Khexample'],
        }),
    }));
    await page.goto('/operations.html');

    // The journey in order: the strip is what an admin sees first, because the card it points at is
    // collapsed like every other card on this page — which is the whole reason the strip exists.
    const strip = page.locator('#attentionStrip');
    await expect(strip).toBeVisible();
    await expect(strip.getByRole('link', { name: 'Not set up: 2 members' })).toBeVisible();
    await expect(strip.getByRole('link', { name: 'Leavers still active: 1' })).toBeVisible();

    await expect(page.locator('#authSetupBody')).not.toHaveClass(/open/);
    await strip.locator('a[href="#login-accounts"]').first().click();
    await expect(page.locator('#authSetupBody')).toHaveClass(/open/);

    const gaps = page.locator('#authSetupGaps');
    await expect(gaps).toBeVisible();
    await expect(gaps).toContainText('B. Toexample (no account)');
    await expect(gaps).toContainText('S. Siexample (wrong permissions)');
    await expect(gaps).toContainText('B. Khexample');
    // Each line names the button that fixes it — the grouping is BY REMEDY, so a group that does
    // not state its remedy has thrown away the reason for grouping that way.
    await expect(gaps).toContainText('Select Set up accounts below');
    await expect(gaps).toContainText('Tick the leavers box below');
});

// ASKED AGAIN WHEN A DEEP LINK LANDS (whole-app check, 17 Nov 2026). The audit was read once, at load, so a
// push tapped with Operations already open opened Staff Login Accounts on an answer from before it. The tap
// and a return to the tab now ask again. (The push that found this was the retired staff PIN's lockout
// notice, deleted in the PIN's server release; the re-read is kept for the tab return and the strip.)
/** Operations with the account audit answering whatever `answer()` says at the time. @param {import('@playwright/test').Page} page @param {() => any} answer */
async function openWithAudit(page, answer) {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(answer()),
    }));
    await page.goto('/operations.html');
    await expect(page.locator('#authSetupGaps')).toContainText('Everyone on the roster has a login');
}

test('operations: a deep link to Staff Login Accounts on an OPEN page asks the audit again', async ({ page }) => {
    let answer = /** @type {any} */ ({ setUp: [], leavers: [] });
    await openWithAudit(page, () => answer);
    answer = { setUp: [], leavers: ['Z. Example'] };     // a leaver appears; a link to the card is tapped
    await page.evaluate(() => { location.hash = '#login-accounts'; });
    await expect(page.locator('#authSetupBody')).toHaveClass(/open/);
    await expect(page.locator('#authSetupGaps')).toContainText('Z. Example');
    await expect(page.locator('#attentionStrip').getByRole('link', { name: 'Leavers still active: 1' })).toBeVisible();
    await expect.poll(() => page.evaluate(() => location.hash), 'followed, then taken off the address').toBe('');
});

// THE WAY BACK IS SAID, AND NOTHING IS SENT: an account that has lost its admin claim would be refused (403), and the
// endpoint cannot give it back. Neither lane reached this until the stand-in's token could be a plain member's.
test('operations: Set up accounts from an account without the admin claim sends nothing, and says how to get it back', async ({ page }) => {
    let sent = 0;
    await page.route('**/setupRosterAuth', route => { sent++; return route.abort('failed'); });
    await page.addInitScript(() => { window.__E2E = { claims: { name: 'G. Miller', member: 'G. Miller' } }; });
    await openWithAudit(page, () => ({ setUp: [], leavers: [] }));
    await page.locator('#authSetupToggleHeader .collapse-chevron').click();
    const button = page.locator('#authSetupBtn');
    await button.click();
    await expect(page.locator('#authSetupBody')).toContainText('Your sign-in on this device doesn’t have admin access, so nothing was sent.');
    await expect(page.locator('#authSetupBody')).toContainText('Restoring a lost admin claim');
    await expect(button, 'and the button can be pressed again').toBeEnabled();
    expect(sent).toBe(0);
});

test('operations: a return to the tab asks the account audit again', async ({ page }) => {
    let answer = /** @type {any} */ ({ setUp: [], leavers: [] });
    await openWithAudit(page, () => answer);
    answer = { setUp: [], leavers: ['Z. Example'] };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.locator('#attentionStrip').getByRole('link', { name: 'Leavers still active: 1' })).toBeVisible();
});

// WHAT PRESSING WILL DO, SAID BEFORE IT IS PRESSED (sign-in audit E6, 13 Nov 2026). Set up accounts takes back an account
// with no permissions at all and re-enables a disabled one, each on the surname default with every device signed out —
// and both were listed with "Select Set up accounts below." alone. The card, its ? panel and the reset queue's ? panel
// now say it (tips-content.test.mjs holds the panels); the names are operations-account-setup.test.mjs's to pin, this proves the real page shows them.
test('operations: the account gaps name who Set up accounts will reset, before it is pressed', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [{ name: 'B. Toexample', why: 'no-account' }, { name: 'S. Siexample', why: 'unstamped' },
            { name: 'B. Khexample', why: 'disabled' }], leavers: [] }),
    }));
    await page.goto('/operations.html');
    await page.locator('#authSetupToggleHeader .collapse-chevron').click();
    const gaps = page.locator('#authSetupGaps');
    await expect(gaps).toContainText('S. Siexample (no permissions)');
    await expect(gaps).toContainText('B. Khexample (account disabled)');
    await expect(gaps.locator('.auth-gap-fix')).toHaveText(['Select Set up accounts below.',
        'It will reset the passwords of S. Siexample and B. Khexample to their surnames and sign them out — tell them afterwards.']);
    await expect(page.locator('#authSetupBody .auth-desc')).toContainText('Two kinds are put back to the surname and signed out');
});

// The leaver line is the one live access problem on the card, and it was the least legible text on it:
// its red on its own tint was 4.36:1, and the remedy under it was faded on top (`opacity: 0.85`,
// 3.62:1) — the line telling the admin which button closes the door. Nothing here may be faded
// (css-tokens.md → "opacity on a group"), and every line and remedy clears 4.5:1 on its own ground.
test('operations: the account-gap lines and their remedies are readable, and none is faded', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [{ name: 'B. Toexample', why: 'no-account' }], leavers: ['B. Khexample'] }),
    }));
    await page.goto('/operations.html');
    await page.evaluate(() => document.getElementById('authSetupBody')?.classList.add('open'));
    const gaps = page.locator('#authSetupGaps');
    await expect(gaps.locator('.auth-gap-line--leaver .auth-gap-fix'), 'premise: the leaver line and its remedy').toBeVisible();
    const m = await gaps.evaluate(root => {
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        /** @param {string} css */
        const rgb = (css) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3); };
        /** @param {number[]} c */
        const lum = (c) => c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; })
            .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const faded = [...root.querySelectorAll('*')].filter(el => parseFloat(getComputedStyle(el).opacity) < 1).map(el => el.className);
        const ratios = [...root.querySelectorAll('.auth-gap-line, .auth-gap-fix')].map(el => {
            // The paper the words sit on: the first ancestor that paints one (Satin leaves the line itself clear, on its box's tint).
            let bg = /** @type {Element|null} */ (el.closest('.auth-gap-line'));
            while (bg && getComputedStyle(bg).backgroundColor === 'rgba(0, 0, 0, 0)') bg = bg.parentElement;
            const [hi, lo] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(bg ? getComputedStyle(bg).backgroundColor : 'white'))].sort((x, y) => y - x);
            return [el.className, Math.round((hi + 0.05) / (lo + 0.05) * 100) / 100];
        });
        return { faded, ratios };
    });
    expect(m.faded, 'text the admin has to read is faded with opacity').toEqual([]);
    for (const [cls, ratio] of m.ratios) expect(ratio, `${cls} is under the 4.5:1 text floor`).toBeGreaterThanOrEqual(4.5);
});

test('operations: an audit that could not run reports NOTHING, rather than a clean bill', async ({ page }) => {
    await seedSession(page);
    // `authUser` is LOAD-BEARING here, not boilerplate. The Firebase stub leaves currentUser null by
    // default, so the client wrapper throws "Not signed in" before it ever fetches — and this test
    // passed on that, with the aborted route never reached. Measured. Without the opt-in it asserts
    // that an unauthenticated read fails, which is a different and far less interesting sentence.
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.abort('failed'));
    await page.goto('/operations.html');

    // The card says so — a silent failure would read exactly like a tick.
    await expect(page.locator('#authSetupGaps')).toContainText('Couldn’t check');
    // …and the strip stays away. Reporting a zero here would put "nothing needs attention" on the
    // page on the authority of a request that never completed. (Empty, never `hidden`: the test below.)
    await expect(page.locator('#attentionStrip')).toBeEmpty();
});

test('operations: a fully provisioned roster says so, and still adds no strip item', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [], leavers: [] }),
    }));
    await page.goto('/operations.html');
    await expect(page.locator('#authSetupGaps')).toContainText('Everyone on the roster has a login');
    await expect(page.locator('#attentionStrip a'), 'no item to tap').toHaveCount(0);
});

// A RE-AUDIT THAT CANNOT ANSWER TAKES ITS COUNT OFF THE STRIP (whole-app check, 10 Nov 2026;
// settings-ops-6). Reporting nothing on a failed check was right and was not enough: the strip kept
// "Leavers still active" from the load's audit beside a card saying it could no longer tell.
test('operations: a re-audit that cannot answer takes the account counts off the strip', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    let audits = 0;
    await page.route(GAPS_URL, route => (++audits === 1
        ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ setUp: [{ name: 'B. Toexample', why: 'no-account' }], leavers: ['B. Khexample'] }) })
        : route.abort('failed')));
    await page.route('**/setupRosterAuth', route => route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ created: ['B. Toexample'] }) }));
    await page.goto('/operations.html');
    const strip = page.locator('#attentionStrip');
    await expect(strip.getByRole('link', { name: 'Leavers still active: 1' }), 'premise: the load\'s audit answered').toBeVisible();
    await expect(strip.getByRole('link', { name: 'Not set up: 1 member' })).toBeVisible();

    await page.locator('#authSetupToggleHeader').click();
    await page.locator('#authSetupBtn').click();   // the run re-audits, and this time nothing answers
    await expect(page.locator('#authSetupGaps')).toContainText('Couldn’t check');
    await expect(strip, 'the strip still stood behind counts the card can no longer vouch for').toBeEmpty();
});

// PRESSED WITH THE KEYBOARD, a button that disables itself, or goes, drops the focus on the page: the next Tab starts from
// the top. Both answers are drawn in a box on the card, which holds the focus instead.
test('operations: Set up accounts, its Confirm and "Try again" keep the keyboard on the card', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    let gaps = 0;
    await page.route(GAPS_URL, route => (++gaps === 1 ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ setUp: [], leavers: ['B. Khexample'] }) })));
    let runs = 0;
    await page.route('**/setupRosterAuth', route => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify(++runs === 1 ? { created: [], orphanDryRun: true, orphansToDisable: ['B. Khexample'], orphanUids: ['u1'] } : { created: [], disabled: ['B. Khexample'] }) }));
    await page.goto('/operations.html');
    await page.locator('#authSetupToggleHeader').click();
    const at = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent);
    await page.locator('#authSetupGaps').getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(page.locator('#authSetupGaps')).toContainText('leaver can still sign in');
    expect(await at()).toBe('authSetupGaps');
    await expect(page.locator('#authSetupGaps'), 'the last step of taking a login away was left out').toContainText('check the names, then select Confirm');

    await page.locator('#authSetupOrphans').check();
    await page.locator('#authSetupBtn').press('Enter');
    await expect(confirmLeavers(page)).toBeVisible();
    await expect(page.locator('#authSetupBtn')).toBeFocused();
    await confirmLeavers(page).press('Enter');
    await expect(page.locator('#authSetupResult')).toContainText('Disabled leavers (1)');
    expect(await at()).toBe('authSetupResult');
});

// A live region put on the page with its words already in it is not read out: both of these were `display: none` until
// they had something to say.
test('operations: the strip and the accounts report are on the page before they say anything, and take no room', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.abort('failed'));
    await page.goto('/operations.html');
    await expect(page.locator('#authSetupGaps')).toContainText('Couldn’t check');
    await page.locator('#authSetupToggleHeader').click();
    await expect(page.locator('#authSetupBody')).toHaveClass(/open/);
    for (const id of ['attentionStrip', 'authSetupResult']) {
        const box = await page.locator(`#${id}`).evaluate(el => { const s = getComputedStyle(el), r = el.getBoundingClientRect();
            return { live: el.getAttribute('role'), shown: s.display !== 'none' && s.visibility === 'visible' && !el.closest('[hidden]'),
                height: Math.round(r.height), gap: s.position === 'absolute' ? 0 : parseFloat(s.marginTop), words: el.textContent }; });
        expect(box, id).toMatchObject({ live: 'status', shown: true, words: '', gap: 0 });
        expect(box.height, id).toBeLessThanOrEqual(1);
    }
});

/** The leaver sweep's Confirm. It has no id since the audit of 16 Dec 2026: the handler holds the button it built, so no
 *  lookup by id can reach another preview's — found by its words, as the admin finds it.
 *  @param {import('@playwright/test').Page} page */
const confirmLeavers = (page) => page.locator('#authSetupResult').getByRole('button', { name: /^Confirm — disable/ });

// CONFIRMING THE LEAVER DISABLE KEEPS THE FIRST RUN'S REPORT (whole-app review, Oct 2026). The
// confirm re-rendered the result box, wiping the "reset — tell them" names that only the admin
// can act on. The confirm's own outcome is APPENDED, without the re-run's whole-roster "already
// existed" list.
test('operations: confirming the leaver disable keeps the first run\'s report', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [], leavers: ['B. Khexample'] }),
    }));
    let calls = 0;
    /** @type {any[]} what the page sent, call by call: the disable is irreversible, so its request is checked */
    const sent = [];
    await page.route('**/setupRosterAuth', route => {
        if (route.request().method() === 'POST') sent.push(route.request().postDataJSON());
        calls++;
        const body = calls === 1
            ? { skipped: ['G. Miller'], reclaimed: ['S. Siexample'], orphanDryRun: true, orphansToDisable: ['B. Khexample'], orphanUids: ['uid_bk'] }
            : { skipped: ['G. Miller', 'S. Siexample'], disabled: ['B. Khexample'] };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    });
    await page.goto('/operations.html');
    await page.locator('#authSetupToggleHeader').click();
    await page.locator('#authSetupOrphans').check();
    await page.locator('#authSetupBtn').click();
    const result = page.locator('#authSetupResult');
    // Not "Taken back": `reclaimed` also names a disabled account re-enabled — a returning leaver —
    // from whom nothing was taken (functions-core, 10 Nov 2026).
    await expect(result).toContainText('Reset to the default password and signed out (1): S. Siexample');
    await expect(confirmLeavers(page), 'a button that disables accounts looks like one; it was the browser\'s own grey').toHaveClass(/btn-destroys/);
    await confirmLeavers(page).click();
    await expect(result).toContainText('Disabled leavers (1): B. Khexample');
    await expect(result, 'the names only the admin can act on must survive the confirm').toContainText('S. Siexample — tell them their password is their surname');
    await expect(result.locator('text=Already existed'), 'the re-run lists the whole roster again; it is not appended').toHaveCount(1);
    // Gone, not left reading "Disabling…" (which the words above would no longer match).
    await expect(page.locator('#authSetupResult').getByRole('button', { name: /^(Confirm — disable|Disabling…)/ })).toHaveCount(0);
    // The preview asks, and only the confirm disables — exactly the accounts the admin was shown.
    expect(sent, 'a preview that asks to disable nothing, then a confirm naming the previewed account').toEqual([
        { removeOrphans: true },
        { removeOrphans: true, confirmOrphanRemoval: true, confirmUids: ['uid_bk'] },
    ]);
});

// THE WORDS THAT SAY TO RELOAD BRING THE BUTTON THAT DOES IT (design review, Dec 2026): an installed app has none of its
// own. Both ways this card says it: the run itself, and the leavers' Confirm.
test('operations: an account setup whose connection drops offers the reload its words ask for', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [], leavers: ['B. Khexample'] }),
    }));
    let calls = 0;
    await page.route('**/setupRosterAuth', route => route.request().method() === 'POST' && ++calls === 2
        ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
            body: JSON.stringify({ skipped: ['G. Miller'], orphanDryRun: true, orphansToDisable: ['B. Khexample'], orphanUids: ['uid_bk'] }) })
        : route.abort('failed'));
    await page.goto('/operations.html');
    await page.locator('#authSetupToggleHeader').click();
    await page.locator('#authSetupOrphans').check();
    const result = page.locator('#authSetupResult'), reload = result.getByRole('button', { name: 'Reload the page' });
    await page.locator('#authSetupBtn').click();
    await expect(result).toContainText('account setup may still have run');
    await expect(reload).toBeVisible();
    await page.locator('#authSetupBtn').click();
    await expect(confirmLeavers(page), 'premise: the second run answers').toBeVisible();
    await expect(reload).toHaveCount(0);
    await confirmLeavers(page).click();
    await expect(result).toContainText('account setup may still have run');
    await expect(reload).toBeVisible();
});

// A TIER TAKEN AWAY, AND A DISABLED LEAVER'S NOTIFICATIONS, ARE REPORTED (sign-in audit D3 and D2, 13 Nov 2026). The
// server signs a member out of every device when a run takes admin or manager from them (`demoted`),
// and a confirmed sweep switches off the notifications of leavers disabled on an earlier run
// (`disabledLeaverPushRemoved`; one that could not be is `leaverPushFailed`). A member signed out unasked will ask the admin why, so both reach the result box;
// a count of nought says nothing.
test('operations: Set up accounts names who lost access, and counts a disabled leaver\'s notifications switched off', async ({ page }) => {
    await seedSession(page);
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route(GAPS_URL, route => route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ setUp: [], leavers: ['B. Khexample'] }),
    }));
    let calls = 0;
    await page.route('**/setupRosterAuth', route => {
        calls++;
        const body = calls === 1
            ? { skipped: ['G. Miller'], demoted: ['S. Siexample'], orphanDryRun: true, orphansToDisable: ['B. Khexample'] }
            : calls === 2 ? { skipped: ['G. Miller', 'S. Siexample'], disabled: ['B. Khexample'], disabledLeaverPushRemoved: 2 }
            : { skipped: ['G. Miller', 'S. Siexample'], disabled: [], disabledLeaverPushRemoved: 0, leaverPushFailed: 1 };
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
    });
    await page.goto('/operations.html');
    await page.locator('#authSetupToggleHeader').click();
    await page.locator('#authSetupOrphans').check();
    await page.locator('#authSetupBtn').click();
    const result = page.locator('#authSetupResult');
    await expect(result).toContainText('Access reduced and signed out of every device (1): S. Siexample — they sign back in with the password they already use');
    await expect(result, 'a server that says nothing of notifications: neither does the page').not.toContainText('Notifications switched off');
    await confirmLeavers(page).click();
    await expect(result).toContainText('Notifications switched off on 2 devices of leavers disabled earlier');
    await expect(result, 'the first run\'s names survive the confirm').toContainText('S. Siexample — they sign back in');

    // An answer that switched nothing off does not say it did (the run replaces the box, so the line above is gone).
    await page.locator('#authSetupOrphans').check();
    await page.locator('#authSetupBtn').click();
    await expect(result).toContainText('Already existed');
    await expect(result).not.toContainText('Notifications switched off');
    await expect(result).toContainText('A leaver’s notifications couldn’t be switched off. Run Set up accounts again');
});

// ── A PERSON'S ROW OPENS, AND WHAT IT HOLDS IS NEVER LOST BY CLOSING IT (owner, 26 Dec 2026) ─────
test('operations: a person\'s row opens to its buttons from the keyboard, answers the pointer, and does not close on an address being typed', async ({ page }, info) => {
    await openForReset(page);
    const row = page.locator('.acct-row').nth(4), head = row.locator('.acct-row-head'), code = row.locator('.btn-acct-code');
    await expect(code, 'closed, the buttons are away').toBeHidden();
    await expect(head).toContainText(/Default password/);
    if (!isTouchProject(info)) {
        const ground = () => head.evaluate(el => getComputedStyle(el).backgroundColor);
        const resting = await ground();
        await head.hover();
        await expect.poll(ground, 'the row opens, so it answers the pointer').not.toBe(resting);
    }
    await head.focus();
    await page.keyboard.press('Enter');
    await expect(code).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(code, 'the act that gets them in is the first stop').toBeFocused();
    // An editor left as it was goes with the row…
    await row.locator('.email-set-btn').click();
    await head.click();
    await expect(code).toBeHidden();
    await expect(row.locator('.email-set-form')).toHaveCount(0);
    await head.click();
    await expect(row.locator('.email-set-btn'), 'and its button is itself again').toHaveText('Set email');
    // …and one with something in it keeps the row open.
    await row.locator('.email-set-btn').click();
    await row.locator('.email-set-input').fill('half.typed');
    await head.click();
    await expect(row.locator('.email-set-input')).toBeFocused();
    await expect(row.locator('.email-set-input')).toHaveValue(/^half\.typed/);
});

test('operations: a row\'s buttons are as wide as their words, on one line on a phone, and 44px to a thumb', async ({ page }, info) => {
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });
    await page.setViewportSize({ width: 375, height: 740 });
    await page.addInitScript(() => { window.__E2E = { docsByPath: { staffContact: [{ id: 'A. Haexample', memberName: 'A. Haexample', workEmail: 'a.haexample@chilternrailways.co.uk' }] } }; });
    await seedSession(page);
    await page.goto('/operations.html');
    await openAccounts(page, 'A. Haexample');
    // Opened by its own press: `openAccounts` opens the body alone, which leaves the card a folded row's width, narrower than a phone's.
    await page.evaluate(() => { const t = /** @type {HTMLElement|null} */ (document.querySelector('#accountStatusCard .card-header-toggle')); document.getElementById('accountStatusBody')?.classList.remove('open'); t?.click(); });
    const acts = await page.locator('.acct-row[data-member="A. Haexample"] .acct-row-acts > button').evaluateAll(bs => bs.map(b => {
        const r = b.getBoundingClientRect(), words = document.createRange(), touch = getComputedStyle(b, '::before');
        words.selectNodeContents(b);
        return { top: Math.round(r.top), spare: r.width - words.getBoundingClientRect().width, touch: r.height - parseFloat(touch.top) - parseFloat(touch.bottom) };
    }));
    expect(acts.length, 'premise: the code, and the email\'s two').toBe(3);
    expect(new Set(acts.map(a => a.top)).size, 'one line').toBe(1);
    for (const a of acts) { expect(a.spare).toBeLessThan(26); expect(a.touch).toBeGreaterThanOrEqual(44); }
});

test('operations: a row left open is still open after the grade filter has hidden it', async ({ page }) => {
    const { row } = await openForReset(page);
    const other = page.locator('.acct-row').nth(4);
    const name = await other.getAttribute('data-member');
    await openAccount(other);
    // The page learns a row has closed from its `toggle` event, which comes a moment AFTER `open` changes: on a busy machine the
    // filter was chosen in between, and the row came back open (27 Dec 2026). This listener is added after the page's own.
    const told = row.locator('.acct-fold').evaluate(fold => new Promise(done => { fold.addEventListener('toggle', () => done(true), { once: true }); }));
    await row.locator('.acct-row-head').click();
    await told;
    await expect(row.locator('.acct-fold')).toHaveJSProperty('open', false);
    const choose = (/** @type {string} */ v) => page.locator('#acctGradeFilter').evaluate((el, val) => { /** @type {HTMLSelectElement} */ (el).value = val; el.dispatchEvent(new Event('change')); }, v);
    await choose('Dispatcher');
    await expect(page.locator(`.acct-row[data-member="${name}"]`)).toHaveCount(0);
    await choose('');
    await expect(page.locator(`.acct-row[data-member="${name}"] .acct-fold`)).toHaveJSProperty('open', true);
    await expect(row.locator('.acct-fold'), 'and a closed one is closed').toHaveJSProperty('open', false);
});
