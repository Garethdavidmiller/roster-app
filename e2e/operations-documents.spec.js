/**
 * operations-documents.spec.js — Operations: the Huddle, Circular and Newsletter uploads and their receipts, and Document links.
 */
import { test, expect, isoDaysAgo } from './fixtures.js';
import { NEWSLETTER_LATEST_KEY } from '../newsletter-recency.js';
import { seedSession, atRest } from './helpers.js';
import { parseISODate, formatDayMonthYear } from '../date-format.js';

// A date with its year is written with the month IN FULL (owner, 22 Nov 2026 — date-format.js).
const FULL_MONTH = '(?:January|February|March|April|May|June|July|August|September|October|November|December)';

// An upload whose account went mid-save may still land, so the admin is sent to LOOK — and told where, as the Huddle card
// does (whole-app check, 10 Nov 2026; cal-docs NAA 5). It said "…then check whether it saved", with nowhere named.
// The Newsletter's ☰ button offers an issue for six weeks from its date (newsletter-recency.js, owner, 14 Nov 2026), so an
// older issue is nowhere on the menu, and the admin is told to upload it again if unsure (below). The date is the one filed under.
/** Set an upload card's (hidden, picker-driven) date field to `iso`. */
const setUploadDate = (/** @type {import('@playwright/test').Page} */ page, /** @type {string} */ prefix, /** @type {string} */ iso) =>
    page.evaluate(([p, d]) => {
        const el = /** @type {HTMLInputElement} */ (document.getElementById(`${p}Date`));
        el.value = d; el.dispatchEvent(new Event('change', { bubbles: true }));
    }, [prefix, iso]);
// An issue too old for the menu was sent to "the Calendar with #newsletter on the end of its address" — words for a
// developer, and a link that opens the NEWEST issue, not the one just filed (whole-app check, 17 Nov 2026). A second
// upload for the same date replaces the first, so that is the check offered now.
for (const [prefix, drawer, issue] of /** @type {[string, string, string|null][]} */ ([
    ['circular', '☰ → Weekly Retail Circular', null],
    ['newsletter', '☰ → Marylebone Newsletter', isoDaysAgo(2)],
    ['newsletter', 'whether it saved — the ☰ menu won’t offer an issue that old, so upload it again if you are not sure', isoDaysAgo(60)],
])) {
    test(`operations: a ${prefix} upload signed out mid-save says where to check${issue === null ? '' : issue === isoDaysAgo(60) ? ' — an issue too old for the ☰ menu' : ' — a recent issue'}`, async ({ page }) => {
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), failSetCode: 'auth/signed-out-during-request' };
        });
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await page.evaluate((p) => document.getElementById(`${p}UploadBody`)?.classList.add('open'), prefix);
        if (issue) await setUploadDate(page, prefix, issue);
        await page.setInputFiles(`#${prefix}FileInput`, { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
        await page.locator(`#${prefix}UploadBtn`).click();
        await expect(page.locator(`#${prefix}Feedback`)).toHaveText(
            `You were signed out before this upload was confirmed. Sign in again, then check ${drawer}.`);
    });
}

// ── A RECEIPT SAYS WHETHER STAFF WILL BE SHOWN IT (whole-app check, 17 Nov 2026) ────────────────────────
// Staff are only ever shown the newest of each kind, so an upload dated before one already filed is kept and never
// offered — and its receipt said they would see it. Each card now asks, as it uploads, for the newest of its kind.
for (const [prefix, collection, noun] of /** @type {const} */ ([
    ['huddle', 'huddles', 'Huddle'], ['circular', 'circulars', 'Circular'], ['newsletter', 'newsletters', 'Newsletter'],
])) {
    test(`operations: a ${noun} dated before the newest one filed says staff won't see it`, async ({ page }) => {
        const newest = isoDaysAgo(0);
        await page.addInitScript(([col, date]) => {
            const w = /** @type {any} */ (window);
            w.__E2E = { ...(w.__E2E || {}), docsByQuery: { [col]: [{ id: date, date, fileType: 'pdf',
                storageUrl: `https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/${col}%2F${date}.pdf?alt=media` }] } };
        }, [collection, newest]);
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await page.evaluate((p) => document.getElementById(p === 'huddle' ? 'huddleBody' : `${p}UploadBody`)?.classList.add('open'), prefix);
        const filedFor = isoDaysAgo(3);
        await setUploadDate(page, prefix, filedFor);
        await page.setInputFiles(`#${prefix}FileInput`, { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
        await page.locator(`#${prefix}UploadBtn`).click();
        // THE TWO DATES ARE THE FIXTURE'S, each in its place (audit, 22 Dec 2026): any two dates matched before.
        const said = (/** @type {string} */ iso) => formatDayMonthYear(parseISODate(iso));
        await expect(page.locator(`#${prefix}Feedback`)).toHaveText(
            `${noun} uploaded for ${said(filedFor)} — but staff are shown the newest one, dated ${said(newest)}, so they won’t see this one.`);
        // …AND THE RECORD THE UPLOAD WROTE IS READ, not only its receipt (the same audit). The stand-in keeps no
        // Storage object, so the record is all a browser test can see of an upload: filed under the date chosen,
        // and in the name of the admin signed in — the page hands that name to each card (operations-app.js), and
        // with it dropped every receipt on this page read exactly as before.
        const filed = await page.evaluate((col) => (/** @type {any} */ (window).__E2E.setWrites || [])
            .filter((/** @type {any} */ w) => String(w.path).startsWith(`${col}/`))
            .map((/** @type {any} */ w) => ({ path: w.path, date: w.data.date, uploadedBy: w.data.uploadedBy, fileType: w.data.fileType })), collection);
        expect(filed).toEqual([{ path: `${collection}/${filedFor}`, date: filedFor, uploadedBy: 'G. Miller', fileType: 'pdf' }]);
    });
}

// THE QUESTION BEFORE A HUDDLE IS REPLACED, ON THE PAGE (help audit, 27 Dec 2026): unit tested in halves (doc-dates, doc-upload), and
// no browser test had opened it. Upload is disabled while it asks, so Cancel left a keyboard reader at the top of the page.
test('operations: a Huddle already filed for the date is replaced only when the admin says so, and Cancel goes back to Upload', async ({ page }) => {
    const date = isoDaysAgo(0);
    await page.addInitScript((d) => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [],
        getDocData: { [`huddles/${d}`]: { date: d, fileType: 'pdf', uploadedBy: 'G. Miller', storageUrl: 'https://example.invalid/huddle.pdf' } } }; }, date);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#huddleChevron').click();
    await setUploadDate(page, 'huddle', date);
    await page.setInputFiles('#huddleFileInput', { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
    const upload = page.locator('#huddleUploadBtn'), replace = page.locator('.lb-overlay.open').getByRole('button', { name: 'Replace it' });
    const filed = () => page.evaluate(() => (/** @type {any} */ (window).__E2E.setWrites || []).filter((/** @type {any} */ w) => String(w.path).startsWith('huddles/')).length);
    await upload.click();
    await expect(page.locator('.lb-overlay.open')).toHaveAccessibleName(`Replace the Huddle for ${formatDayMonthYear(parseISODate(date))}?`);
    await expect(replace).toBeFocused();
    await atRest(page);   // a question answered while it is still opening gave the keyboard back by luck
    await page.keyboard.press('Escape');
    await expect(page.locator('#huddleFeedback')).toContainText('Not uploaded');
    await expect(upload, 'the file is kept, to upload after all').toBeFocused();
    expect(await filed(), 'Cancel replaced nothing').toBe(0);
    await upload.click();
    await replace.click();
    await expect.poll(filed).toBe(1);
});

// ── THE NEWSLETTER'S RECEIPT APPLIES THE SIX-WEEK RULE (owner, 14 Nov 2026) ─────
// It says whether THIS upload will be offered, from the date it was filed under (guide-app-parity.test.mjs holds the card and its ?
// panel to the same weeks). Every receipt writes its date in words, never "2026-11-10" (CLAUDE.md; Nov 2026 review, cal-docs-18).
for (const [kind, noun, label, issue, told] of /** @type {[string, string, string, () => string, string][]} */ ([
    ['circular', 'Circular', 'today’s Circular', () => '', 'staff can open it from ☰ → Weekly Retail Circular'],
    ['newsletter', 'Newsletter', 'today’s Newsletter', () => '', 'staff can open it from ☰ → Marylebone Newsletter'],
    ['newsletter', 'Newsletter', 'a Newsletter six weeks old', () => isoDaysAgo(42), 'it is six weeks old or more by its date, so the ☰ menu won’t offer it'],
])) {
    test(`operations: the receipt for ${label} names its date in words, and says whether the ☰ menu will offer it`, async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await page.evaluate((k) => document.getElementById(`${k}UploadBody`)?.classList.add('open'), kind);
        if (issue()) await setUploadDate(page, kind, issue());
        await page.setInputFiles(`#${kind}FileInput`, { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
        await page.locator(`#${kind}UploadBtn`).click();
        const toldPattern = told.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s');   // the arrow is held to its page by a no-break space
        await expect(page.locator(`#${kind}Feedback`)).toHaveText(new RegExp(`^${noun} uploaded for \\d{1,2} ${FULL_MONTH} \\d{4} — ${toldPattern}$`));
    });
}

test('operations: uploading a recent issue brings the ☰ button back on this device at once, and an older one does not', async ({ page }) => {
    await page.addInitScript((k) => { try { localStorage.setItem(k, '2026-07-31'); } catch { /* none */ } }, NEWSLETTER_LATEST_KEY);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const row = page.locator('#navPanel .nav-panel-link--newsletter');
    // The open drawer's Latest list, read off the screen — "not offered" is the Huddle and the Circular
    // SHOWING without it, so it cannot pass on a drawer that has not opened yet.
    const latest = page.locator('#navPanel .nav-panel-links').first().locator('.nav-panel-link').filter({ visible: true });
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail is the menu already
    await expect(latest, 'premise: July’s issue is not offered').toHaveText([/Daily Huddle/, /Weekly Retail Circular/]);
    if (await page.locator('#navPanelClose').isVisible()) await page.locator('#navPanelClose').click();

    const upload = async (/** @type {string} */ iso) => {
        await page.evaluate(() => document.getElementById('newsletterUploadBody')?.classList.add('open'));
        await setUploadDate(page, 'newsletter', iso);
        await page.setInputFiles('#newsletterFileInput', { name: 'doc.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
        await page.locator('#newsletterUploadBtn').click();
        await expect(page.locator('#newsletterFeedback')).toContainText('Newsletter uploaded for');
    };
    await upload(isoDaysAgo(60));   // a back issue, filed for the record
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail is the menu already
    await expect(latest, 'an issue too old for the menu was offered').toHaveText([/Daily Huddle/, /Weekly Retail Circular/]);
    if (await page.locator('#navPanelClose').isVisible()) await page.locator('#navPanelClose').click();

    await upload(isoDaysAgo(1));
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail is the menu already
    await expect(row, 'the issue just uploaded is not on this device’s menu').toBeVisible();
});

// ── A tab left open past midnight can still pick today (v23.36) ─────────────────────────────────
// `doc-upload.js` recomputes its date cap at init and on submit — the v16.23 stale-tab fix, written
// before this picker existed. `date-picker.js` reads `min`/`max` at OPEN time, so an Operations tab
// left open overnight offered a grid whose real today was `dp-off`: the admin could not choose it,
// and the only escape was a reload. Measured, not reasoned — a screenshot cannot see `dp-off`.
test('operations: the date picker follows the clock across midnight', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-08T21:00:00Z') });
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.clock.runFor(2000);
    await page.evaluate(() => document.getElementById('circularUploadBody')?.classList.add('open'));

    const trigger = page.locator('#circularUploadBody .date-trigger');
    await expect(trigger).toHaveText('Tue 8 Sep 2026');

    // The tab just sits there while the day turns over.
    await page.clock.setFixedTime(new Date('2026-09-09T09:00:00Z'));
    await trigger.click();

    const ninth = page.locator('.dp-day[data-iso="2026-09-09"]');
    await expect(ninth).toBeVisible();
    // The real today is selectable. Without the refresh it carried `dp-off` + aria-disabled,
    // pinned against yesterday's `max`.
    await expect(ninth).not.toHaveClass(/dp-off/);
    await expect(ninth).not.toHaveAttribute('aria-disabled', 'true');
    await ninth.click();
    await expect(trigger).toHaveText('Wed 9 Sep 2026');
});

// ── DOCUMENT LINKS (rotateDocumentLinks, 12 Nov 2026 — ARCHITECTURE.md EXC-007) ─────────────────
// The card's whole safety is its ORDER: a check that changes nothing, then a confirm, then the run.
// These drive the real page: the request bodies are recorded as they leave, so a card that sent
// `rotate: true` on the check, or ran without the confirm, fails here rather than on the live files.

/** A server report; `over` replaces fields. @param {Record<string, any>} [over] */
const linksReport = (over = {}) => ({
    rotate: false, files: 4, linked: 3, unlinkedWithKey: 1, unlinkedWithoutKey: 0, held: 0,
    recordsMissingFile: 0, recordsUnreadable: 0, recordsWithoutLink: 0,
    rotated: 0, cleared: 0, changedDuringRun: 0, failed: [], ...over,
});

/**
 * Stub rotateDocumentLinks: a preview always answers `preview`; each run takes the next of `runs`
 * ({ status, body } — a string body is sent as it is). Returns the bodies the page sent, in order.
 * @param {import('@playwright/test').Page} page
 * @param {{ status: number, body: any }[]} runs
 * @param {any} [preview]  the preview's report (default: the ordinary one)
 */
async function stubLinkRotation(page, runs, preview = linksReport()) {
    /** @type {any[]} */
    const sent = [];
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' };
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    await page.route('**/rotateDocumentLinks', route => {
        if (route.request().method() !== 'POST') return route.fulfill({ status: 204, headers: cors });
        const body = route.request().postDataJSON();
        sent.push(body);
        const answer = body.rotate === true ? runs.shift() ?? { status: 500, body: 'no run planned' } : { status: 200, body: preview };
        return route.fulfill({ status: answer.status, headers: cors,
            contentType: typeof answer.body === 'string' ? 'text/html' : 'application/json',
            body: typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body) });
    });
    return sent;
}

test('operations document links: Check changes nothing, Replace asks first, and a run says what it did', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    const sent = await stubLinkRotation(page, [{ status: 200, body: linksReport({ rotate: true, rotated: 3, cleared: 1 }) }]);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    const body = page.locator('#docLinksBody');
    const check = page.locator('#docLinksCheckBtn');
    const replace = page.locator('#docLinksReplaceBtn');
    const result = page.locator('#docLinksResult');
    await page.locator('#docLinksChevron').click();
    await expect(body).toHaveClass(/\bopen\b/);
    await expect(check).toBeVisible();
    await expect(replace, 'nothing to replace until a check has said what there is').toBeHidden();

    await check.click();
    await expect(result).toContainText('3 files are in use. Each gets a new link');
    await expect(result).toContainText('1 older file is no longer used by the app.');
    await expect(result).toContainText('Nothing has changed yet.');
    expect(sent, 'the check asked for a preview').toEqual([{ rotate: false }]);
    await expect(replace).toBeVisible();

    // Cancelling the question sends nothing.
    await replace.click();
    const dialog = page.locator('.lb-overlay.open');
    await expect(dialog.locator('.dialog-message')).toHaveText('Old copies of the links to 4 files stop working straight away. Staff won’t notice anything in the app.');
    await dialog.locator('.dialog-btn-cancel').click();
    await expect(page.locator('.lb-overlay.open')).toHaveCount(0);
    expect(sent, 'a cancelled confirm ran nothing').toEqual([{ rotate: false }]);
    await expect(result).toContainText('Nothing has changed yet.');

    await replace.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(result).toContainText('Done. 3 files have new links, so old copies of their links no longer work.');
    await expect(result).toContainText('1 unused file had its link switched off.');
    await expect(result).toHaveClass(/huddle-feedback--ok/);
    expect(sent, 'only the confirmed press asked for a run').toEqual([{ rotate: false }, { rotate: true }]);
    await expect(replace, 'a clean run puts the button away').toBeHidden();
});

// A document whose stored link no longer opens its file (functions/doc-link-rotation.js): the check
// says what that means for staff and that Replace mends it — and Replace is there to press.
test('operations document links: a document whose link no longer opens its file is named, and Replace is offered', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    const sent = await stubLinkRotation(page, [], linksReport({ files: 3, linked: 3, unlinkedWithKey: 0, recordsDeadLink: 1 }));
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#docLinksChevron').click();
    await page.locator('#docLinksCheckBtn').click();
    const result = page.locator('#docLinksResult');
    await expect(result).toContainText('1 document’s link no longer opens its file. Staff still open the document — the app opens it '
        + 'with a fresh link of its own, and uses this one only if that fails. Replacing the links fixes it.');
    await expect(page.locator('#docLinksReplaceBtn'), 'Replace is what mends it').toBeVisible();
    expect(sent, 'a check asks for a preview, and nothing else').toEqual([{ rotate: false }]);
});

test('operations document links: a run that left a file, or whose answer is lost, keeps Replace and says so', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    const sent = await stubLinkRotation(page, [
        { status: 200, body: linksReport({ rotate: true, rotated: 3, failed: [{ path: 'huddles/2026-11-12.pdf', step: 'contract' }] }) },
        { status: 503, body: '<html><body>Service Unavailable</body></html>' },          // the platform's
        { status: 503, body: { error: 'Couldn’t read the documents, so nothing was changed', changed: false } },   // the endpoint's
    ]);
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#docLinksChevron').click();
    await page.locator('#docLinksCheckBtn').click();
    const replace = page.locator('#docLinksReplaceBtn');
    const result = page.locator('#docLinksResult');
    await expect(replace).toBeVisible();

    await replace.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(result).toContainText('Done. 3 files have new links');
    await expect(result).toContainText('1 file couldn’t be changed, and its old link still works.');
    await expect(result).toHaveClass(/huddle-feedback--err/);
    await expect(replace, 'a file left unchanged keeps the retry one press away').toBeVisible();

    await replace.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(result).toHaveText('It isn’t known whether it finished. Select Replace the links again to make sure — running it twice is safe.');
    await expect(result).toHaveClass(/huddle-feedback--err/);
    await expect(replace, 'one press away from making sure').toBeVisible();
    await expect(replace).toBeEnabled();

    await replace.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(result).toHaveText('Couldn’t read the documents, so nothing was changed. Try again in a minute.');
    expect(sent).toEqual([{ rotate: false }, { rotate: true }, { rotate: true }, { rotate: true }]);

    // No sign-in token, so no request: nothing was sent, which is known — never "isn’t known".
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.authUser = false; });
    await replace.click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(result).toHaveText('Couldn’t replace the links, so nothing was changed: your admin sign-in couldn’t be confirmed on this device. Sign out, sign back in, then try again.');
    await expect(result).toHaveClass(/huddle-feedback--err/);
    expect(sent, 'nothing left the page').toEqual([{ rotate: false }, { rotate: true }, { rotate: true }, { rotate: true }]);
});

// v25.92: AN UPDATE WAITS FOR THE ANSWER. A run can take minutes, and its report is the only record of
// what it did — a check made after a run reads exactly like one made before it — so a check or a run
// still out is busy, asked here the way the worker asks. And the page stops being busy once the answer
// is on screen: a count that never came back down would hold every later update for good.
test('operations document links: a check or a run still waiting for its answer holds an update', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST' };
    await page.route(/getAccountSetupGaps|getSignInStats/, route => route.abort('failed'));   // hermetic
    /** Each answer the server has not yet given, released by the test. @type {Array<() => void>} */
    const held = [];
    await page.route('**/rotateDocumentLinks', async route => {
        if (route.request().method() !== 'POST') return route.fulfill({ status: 204, headers: cors });
        const run = route.request().postDataJSON().rotate === true;
        await new Promise(release => held.push(() => release(undefined)));
        return route.fulfill({ status: 200, headers: cors, contentType: 'application/json',
            body: JSON.stringify(run ? linksReport({ rotate: true, rotated: 3, cleared: 1 }) : linksReport()) });
    });
    const busy = () => page.evaluate(() => new Promise(resolve => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(e.data?.busy);
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'myb-busy?' }, ports: [ch.port2] }));
    }));
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.locator('#docLinksChevron').click();
    const result = page.locator('#docLinksResult');
    expect(await busy(), 'nothing has been asked yet').toBe(false);

    await page.locator('#docLinksCheckBtn').click();
    await expect(result).toHaveText('Checking the links…');
    await expect.poll(() => held.length).toBe(1);
    expect(await busy(), 'a check waiting for its answer — a reload now loses what it found').toBe(true);
    held.shift()?.();
    await expect(result).toContainText('Nothing has changed yet.');
    expect(await busy(), 'the check has answered').toBe(false);

    await page.locator('#docLinksReplaceBtn').click();
    await page.locator('.lb-overlay.open .dialog-btn-confirm').click();
    await expect(result).toHaveText('Replacing the links… This can take a minute.');
    await expect.poll(() => held.length).toBe(1);
    expect(await busy(), 'a run waiting for its answer — a reload now loses its report').toBe(true);
    held.shift()?.();
    await expect(result).toContainText('Done. 3 files have new links');
    expect(await busy(), 'the report is on screen, so an update need wait no longer').toBe(false);
});

// A FILE DRAGGED FROM A FOLDER (file-drop.js; laptop and desktop audit, 27 Dec 2026). Nothing took one: the browser opened the dropped file in place of the page, and whatever was typed there was gone.
test('operations: a file dropped on a card is chosen there, and dropped anywhere else it does nothing', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await expect(page.locator('#huddleUploadCard')).toBeVisible();
    /** Drag, then drop unless `over`. Answers whether the browser's own act was stopped, and the cards lit while it was held. */
    const drag = (/** @type {string} */ sel, /** @type {string} */ name, over = false) => page.evaluate(([to, file, held]) => {
        const send = (/** @type {string} */ type) => {
            const dataTransfer = new DataTransfer();
            if (file) dataTransfer.items.add(new File(['%PDF-1.4'], String(file), { type: 'application/pdf' })); else dataTransfer.setData('text/plain', 'words');
            return !(/** @type {Element} */ (document.querySelector(String(to)))).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }));
        };
        const stopped = send('dragover'), lit = [...document.querySelectorAll('.is-drop-target')].map(c => c.id);
        return { stopped: held ? stopped : stopped && send('drop'), lit };
    }, /** @type {[string, string, boolean]} */ ([sel, name, over]));
    const lit = page.locator('.is-drop-target');

    expect(await drag('#huddleUploadCard .card-header-toggle', 'Huddle.pdf'), 'a folded card').toEqual({ stopped: true, lit: ['huddleUploadCard'] });
    await expect(page.locator('#huddleFileName')).toHaveText('Huddle.pdf');
    await expect(page.locator('#huddleUploadBtn'), 'chosen, and open to be sent').toBeEnabled();
    await expect(page.locator('#huddleUploadBtn')).toBeVisible();
    await expect(lit, 'the card is still lit after the drop').toHaveCount(0);

    // Its own picker's rules: a roster is a PDF only, and a card mid-upload takes nothing.
    await drag('#rosterUploadCard', 'roster.docx');
    await expect(page.locator('#parseFeedback, #rosterUploadBody .huddle-feedback--err').first()).toContainText('Please choose a PDF file');
    await page.evaluate(() => { /** @type {HTMLInputElement} */ (document.getElementById('huddleFileInput')).disabled = true; });
    expect(await drag('#huddleUploadCard', 'Second.pdf')).toEqual({ stopped: true, lit: [] });
    await expect(page.locator('#huddleFileName')).toHaveText('Huddle.pdf');

    // Off the cards, and on a card with no file to take, the page stays. Words dragged into a box are the browser's own.
    for (const sel of ['main', 'body', '#acctCard, #accountStatusCard, #errorLogCard']) expect(await drag(sel, 'stray.pdf'), sel).toEqual({ stopped: true, lit: [] });
    expect((await drag('main', '', true)).stopped, 'dragged words').toBe(false);
    // Carried off the page, which not every browser says: the card goes out by itself.
    await drag('#circularUploadCard', 'Circular.pdf', true);
    await expect(lit).toHaveCount(1);
    await expect(lit).toHaveCount(0);
});
