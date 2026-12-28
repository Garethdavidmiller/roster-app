/**
 * calendar-documents.spec.js — the Calendar (index.html): the Daily Huddle, the Weekly Retail Circular
 * and the Marylebone Newsletter — the buttons, the drawer, the viewers and their links.
 *
 * What more than one calendar-*.spec.js file needs is in calendar-helpers.js. Each test starts signed
 * in as a member (the `beforeEach` below). The Calendar's access gate is calendar-access.spec.js.
 */
import { test, expect, isoDaysAgo, withKnownNewsletter, withServerNewsletter, withInventedMember } from './fixtures.js';
import { NEWSLETTER_LATEST_KEY } from '../newsletter-recency.js';
import { seedMember, seedCalendarMember, seedMemberSession, chooseType, trackEndpointUse, endpointUse, pageTimePasses, perfKeys, waitForPageAtRest, isTouchProject } from './helpers.js';
import { openMenu, drawerAsDialog } from './admin-helpers.js';
import { STATES } from './satin-states.js';

// Calendar access
// The Calendar opens only for a signed-in member (since the staff PIN was retired, 23 Nov 2026), so a
// spec that simply loads index.html gets the sign-in card and none of the roster. Every test in this
// file is about what the Calendar DOES once it is open, not about the gate, so each page starts signed
// in as a member with no calendar picked on this device (`seedCalendarMember`) — the member's own
// calendar. The gate itself is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

// THE DOCUMENT VIEWER'S TITLE SITS ON THE ✕ LINE (polish round 2) — the day panel's shape. It used to
// sit below the button, leaving a 50px band above it with nothing in it but the ✕. Two things to hold
// at once: vertically the title's first line shares the ✕'s band, and horizontally no glyph of it
// reaches the ✕'s 44px target — the longest name, "🗞️ Marylebone Newsletter", is the one to try.
// The widths are chosen, not sampled: the title only nears the ✕ where it JUST fits on one line, and
// that happens at a different width for each side padding (≈350px at 16px, ≈380 at 30, ≈402 at 40).
// At the widths either side of that it wraps or has room to spare, and any padding passes.
for (const width of [320, 350, 380, 402, 1280]) {
    test(`calendar: the Newsletter viewer's title shares the ✕ line and stays clear of it @${width}`, async ({ page }) => {
        await seedMember(page);
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/index.html#newsletter');
        await expect(page.locator('#docViewer')).toBeVisible();
        await expect(page.locator('#docViewerTitle')).toContainText('Newsletter');
        const g = await page.evaluate(() => {
            const x = /** @type {HTMLElement} */ (document.getElementById('docViewerClose')).getBoundingClientRect();
            const t = /** @type {HTMLElement} */ (document.getElementById('docViewerTitle'));
            const range = document.createRange();
            range.selectNodeContents(t);
            const rects = [...range.getClientRects()].filter(r => r.width > 0);
            return {
                closeTop: x.top, closeBottom: x.bottom, closeLeft: x.left,
                firstMid: (rects[0].top + rects[0].bottom) / 2,
                textRight: Math.max(...rects.map(r => r.right)),
            };
        });
        expect(g.firstMid, 'the title\'s first line must sit within the ✕ band, not beneath it')
            .toBeGreaterThan(g.closeTop);
        expect(g.firstMid).toBeLessThan(g.closeBottom);
        expect(g.textRight, 'no part of the title may reach the ✕ touch target')
            .toBeLessThanOrEqual(g.closeLeft);
    });
}

// LESS MOTION MEANS THE HUDDLE APPEARS, NOT SLIDES (whole-app review, 10 Nov 2026)
// Every lightbox on this page opens without movement for a member who has asked for reduced motion;
// the Huddle viewer, its own full-screen panel, still slid up the screen's whole height. Sampled every
// frame from the tap, one-shot: its top edge must never leave the top of the screen. The first EIGHT frames
// it is visible in, not a fixed 400ms: WebKit delivers no frame for 250–400ms as the panel opens, so 400ms held
// one or two there (10 Nov 2026). Its first visible frame is where a slide shows: 720px down without the rule.
test('huddle: with reduced motion the viewer appears in place, and still closes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const tops = await page.evaluate(() => new Promise((resolve) => {
        const v = /** @type {HTMLElement} */ (document.getElementById('huddleViewer'));
        /** @type {number[]} */ const seen = [];
        const t0 = performance.now();
        const tick = () => {
            if (v.classList.contains('visible')) seen.push(Math.round(v.getBoundingClientRect().top));
            if (seen.length < 8 && performance.now() - t0 < 2000) requestAnimationFrame(tick); else resolve(seen);
        };
        location.hash = '#huddle';
        requestAnimationFrame(tick);
    }));
    expect(tops.length, 'premise: the viewer opened').toBeGreaterThan(3);
    expect(Math.max(...tops), 'the panel slid in from below').toBe(0);
    await page.locator('#huddleViewerClose').click();
    await expect(page.locator('#huddleViewer')).not.toHaveClass(/visible/);
});

// A Daily Huddle tap with nothing to show used to do NOTHING — the hash handler opened only on a
// loaded Huddle — and stayed armed, so one arriving later opened over whatever the member was doing.
test('huddle: a tap with no Huddle uploaded says so', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewerBody')).toContainText('No Daily Huddle has been uploaded yet');
    await page.locator('#huddleViewerClose').click();
    await expect(page.locator('#huddleViewer')).not.toHaveClass(/visible/);
});

// ONE ANSWER, ONE LOOK (Satin check, 28 Dec 2026): "nothing uploaded yet" was a sheet from the foot for the Huddle and a card in
// the middle of the screen for the other two and the menu's panel, each with its head in a different place.
for (const [width, height] of [[360, 780], [1366, 768]]) {
    test(`documents: "nothing uploaded yet" is one card, whichever document and wherever it is asked for (${width}px)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
        await seedMemberSession(page, 'G. Miller');
        /** What the card is made of, to the pixel, from its own top left corner: its box, its tile, its name, its ✕ and its words.
         *  @param {string} overlay @param {string} card @param {string} name @param {string} close @param {string} words */
        const look = async (overlay, card, name, close, words) => {
            await expect(page.locator(words)).toContainText('has been uploaded yet');
            await waitForPageAtRest(page);
            return page.evaluate(([o, c, n, x, w]) => {
                const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s));
                const top = q(c).getBoundingClientRect(), r = (/** @type {number} */ v) => Math.round(v);
                const at = (/** @type {DOMRect} */ b) => [r(b.left - top.left), r(b.top - top.top)];
                const tile = q(`${o} .sp-ptile`), text = document.createRange(); text.selectNodeContents(q(n));
                const said = getComputedStyle(q(w)), t = tile.getBoundingClientRect(), named = text.getBoundingClientRect();
                return { left: r(top.left), width: r(top.width), tile: [...at(t), r(t.width), getComputedStyle(tile).backgroundColor],
                    nameBesideTile: r(named.top + named.height / 2 - t.top - t.height / 2), close: at(q(x).getBoundingClientRect()),
                    words: [...at(q(w).getBoundingClientRect()), said.fontSize, said.color], foot: innerWidth < 601 ? r(innerHeight - q(w).getBoundingClientRect().bottom) : 0 };
            }, [overlay, card, name, close, words]);
        };
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.evaluate(() => { location.hash = '#huddle'; });
        const huddle = await look('#huddleViewer', '#huddleViewerHeader', '#huddleViewerTitle', '#huddleViewerClose', '.huddle-open-prompt p');
        await page.locator('#huddleViewerClose').click();
        await expect(page.locator('#huddleViewer')).not.toHaveClass(/visible/);
        await page.evaluate(() => { location.hash = '#circular'; });
        const circular = await look('#docViewer', '#docViewerContent', '#docViewerTitle > span:last-child', '#docViewerClose', '.doc-viewer-empty');
        expect(circular, 'the Circular\'s against the Huddle\'s').toEqual(huddle);
        await page.goto('/settings.html');
        if (width < 1200) await page.locator('#navMenuBtn').click();
        await page.locator('.nav-panel-link--circular').click();
        const menu = await look('#navInfoLightbox', '#navInfoContent', '#navInfoTitle', '#navInfoClose', '#navInfoBody');
        expect(menu, 'the menu\'s against the Circular\'s').toEqual(circular);
        expect(Math.abs(menu.nameBesideTile), 'the name is level with its tile').toBeLessThanOrEqual(1);
    });
}

// THE HUDDLE'S CARD IS TWO PARTS, its head and its words, and a phone's pixels are not whole: where they met between two, the
// dimmed calendar showed through as a line under the tile (28 Dec 2026). Read off the screen, at a phone's own pixel ratio.
test('documents: no line shows between the Huddle\'s name and its answer, where the card\'s two parts meet', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a phone\'s pixel ratio, which is not whole');
    await STATES['calendar-huddle-none'](page);
    await waitForPageAtRest(page);
    const join = await page.locator('#huddleViewerBody').evaluate(el => el.getBoundingClientRect().top);
    const strip = (await page.screenshot({ clip: { x: 200, y: Math.floor(join) - 4, width: 1, height: 9 } })).toString('base64');
    const seen = await page.evaluate(async png => {
        const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d')); g.drawImage(img, 0, 0);
        return Array.from({ length: img.height }, (_, y) => [...g.getImageData(0, y, 1, 1).data].join());
    }, strip);
    expect(seen.length, 'premise: the strip crosses the join').toBeGreaterThan(20);
    expect(new Set(seen), 'the page shows through the join').toEqual(new Set([seen[0]]));
});

// The day plan is a Tab stop, so a keyboard can scroll it, and it is the box that clips, so its ring is drawn
// inside it. One home for that: index.css (#huddleViewerBody:focus-visible) — the markup carried the same value as
// an inline style as well, which is two places to change and a style the page applied when nothing was focused.
test('huddle: the day plan\'s keyboard ring is drawn inside its box, from the stylesheet alone', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { location.hash = '#huddle'; });
    const body = page.locator('#huddleViewerBody');
    await expect(body).toContainText('No Daily Huddle has been uploaded yet');
    expect(await body.getAttribute('style'), 'the markup styles the box itself').toBeNull();
    await page.locator('#huddleViewerClose').focus();
    await page.keyboard.press('Tab');   // a keyboard arrival, so :focus-visible draws the ring
    const m = await body.evaluate(el => {
        const cs = getComputedStyle(el);
        return { focused: el === document.activeElement && el.matches(':focus-visible'), style: cs.outlineStyle, offset: cs.outlineOffset };
    });
    expect(m.focused, 'premise: Tab from the ✕ lands on the day plan').toBe(true);
    expect(m.style, 'a ring is drawn').not.toBe('none');
    expect(m.offset, 'inside the box that clips it').toBe('-2px');
});

// THE DRAWER TAKES ITS HISTORY ENTRY WITH IT (shared-ui-3; cal-docs-8, the drawer half). The Daily Huddle
// link is a hash on this page, and the drawer only FORGOT the entry it had pushed rather than popping it,
// so after reading the Huddle the first Back press landed on that entry: the same Calendar, nothing moved.
// With the viewer taking its own tap's entry back as well ("a tap leaves no dead Back press", below), ONE
// press after a Huddle opened from the drawer leaves the Calendar. Asserted where the member LANDS: a walk
// over the entries' states cannot see the entry it starts on, which is where the leftover now sits.
test('huddle: opened from the drawer and closed, one Back press leaves the Calendar', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page, 'G. Miller');
    await drawerAsDialog(page);   // the drawer's own Back entry: a computer's rail never opens (nav-rail.js)
    await page.goto('/railcard-guide.html');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#navMenuBtn').click();
    await page.locator('#navPanel a[href="./#huddle"]').click();
    await expect(page.locator('#huddleViewerBody')).toContainText('No Daily Huddle has been uploaded yet');
    const echoed = page.evaluate(() => new Promise(r => addEventListener('popstate', () => r(true), { once: true })));
    await page.locator('#huddleViewerClose').click();
    await echoed;                                            // the close's own Back has landed
    await page.evaluate(() => history.back());
    await expect(page, 'a Back press after the Huddle did nothing: it landed on the drawer\'s leftover entry')
        .toHaveURL(/railcard-guide\.html/);
});

// A NOTIFICATION TAPPED WITH THE DRAWER OPEN LEAVES NO DEAD BACK EITHER (18 Nov 2026). A tap is a hash navigation
// pushed ON TOP of the drawer's own entry. The drawer read its popstate as Back and closed, but its entry stayed
// beneath the tap's; the viewer took the tap's entry off, and once the viewer was closed one Back press landed on
// the drawer's leftover: the same Calendar, nothing moved. The tap is a hash change, as the tests above make it.
test('huddle: a notification tapped with the drawer open, then the viewer closed — one Back press leaves the Calendar', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page);
    await drawerAsDialog(page);   // the drawer's own Back entry: a computer's rail never opens (nav-rail.js)
    await page.goto('/railcard-guide.html');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navPanel')).toHaveClass(/\bopen\b/);
    await page.evaluate(() => { location.hash = '#huddle'; });   // the service worker's navigate of the open window
    await expect(page.locator('#huddleViewerBody')).toContainText('No Daily Huddle has been uploaded yet');
    await expect(page.locator('#navPanel'), 'the tap closes the drawer').not.toHaveClass(/\bopen\b/);
    await page.locator('#huddleViewerClose').click();
    await expect(page.locator('#huddleViewer')).not.toHaveClass(/visible/);
    await expect.poll(() => page.evaluate(() => history.state?.mybNavPanel ?? null),
        { message: 'the reader was left on the drawer\'s entry, where a Back press does nothing' }).toBeNull();
    await page.evaluate(() => history.back());
    await expect(page, 'one Back press leaves the Calendar').toHaveURL(/railcard-guide\.html/);
});

// …and from any OTHER page the link loads the Calendar, so the drawer's entry is REPLACED, as a page
// pill's is: Back from the Calendar lands where the member was before opening the drawer.
test('huddle: opened from another page\'s drawer, Back returns to that page past no drawer entry', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page, 'G. Miller');
    // Any page but the Calendar. Admin draws Satin since v29.39 (plan 2.9), whose menu on a computer is a rail that never
    // opens and pushes no entry: a computer's window is narrowed so the drawer, and the entry this is about, are there.
    await drawerAsDialog(page);
    await page.goto('/admin.html');
    await expect(page.locator('#navMenuBtn[data-nav-panel-init]')).toBeAttached({ timeout: 15_000 });
    await page.evaluate(() => history.replaceState({ ...(history.state ?? {}), e2eBase: true }, ''));
    await page.locator('#navMenuBtn').click();
    await page.locator('#navPanel a[href="./#huddle"]').click();
    await expect(page.locator('#huddleViewerBody')).toContainText('No Daily Huddle has been uploaded yet', { timeout: 15_000 });
    await page.locator('#huddleViewerClose').click();
    await expect(page.locator('#huddleViewer')).not.toHaveClass(/visible/);
    for (let i = 0; i < 4 && !page.url().includes('/admin.html'); i++) await page.goBack();
    expect(page.url()).toContain('/admin.html');
    expect(await page.evaluate(() => history.state), 'Back landed on the drawer\'s leftover entry, not the page')
        .toEqual(expect.objectContaining({ e2eBase: true }));
});

test('huddle: a tap on a Huddle that could not be read offers Try again, which re-reads', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleError: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewerBody')).toContainText("Couldn’t load the Daily Huddle");
    const subs = () => page.evaluate(() => /** @type {any} */ (window).__E2E?.snapshotSubs || 0);
    const before = await subs();
    await page.locator('#huddleRetryBtn').click();
    await expect.poll(subs).toBeGreaterThan(before);
    await expect(page.locator('#huddleViewerBody'), 'a retry that fails again says so again').toContainText("Couldn’t load the Daily Huddle");
});

// A COLD tap — the notification that opened the page — used to settle silently: the message needed
// the viewer already up, which a cold tap never has. It then stayed armed, so a later resubscribe
// opened the Huddle over whatever the member had moved on to.
test('huddle: a cold tap on a Huddle that could not be read is answered, and closing it disarms', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleError: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/#huddle');
    await expect(page.locator('#huddleViewerBody')).toContainText("Couldn’t load the Daily Huddle", { timeout: 15_000 });
    await page.locator('#huddleViewerClose').click();
    await expect(page.locator('#huddleViewer')).not.toHaveClass(/visible/);
    // DISARMED: the Huddle arrives now, by the listen-again a return to the page makes after an error, and stays shut.
    const subs = () => page.evaluate(() => /** @type {any} */ (window).__E2E.snapshotSubs);
    const before = await subs();
    await page.evaluate(() => {
        Object.assign(/** @type {any} */ (window).__E2E, { huddleError: false,
            huddleDoc: { date: '2026-09-25', storageUrl: 'https://firebasestorage.googleapis.com/v0/b/x/o/h.pdf', fileType: 'pdf' } });
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await expect.poll(subs, { message: 'premise: the page listened again' }).toBeGreaterThan(before);
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_huddle_opens_as')), { message: 'premise: and heard the Huddle' }).toBe('file');
    await pageTimePasses(page, 300);
    await expect(page.locator('#huddleViewer'), 'the closed tap opened over whatever the member had moved on to').not.toHaveClass(/visible/);
});

test('huddle: a cold tap with no Huddle uploaded says so, once the server has', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/#huddle');
    await expect(page.locator('#huddleViewerBody')).toContainText('No Daily Huddle has been uploaded yet', { timeout: 15_000 });
});

// THE SIGNED LINK MUST BE FOR THE FILE ON SCREEN (v24.33, external review of v24.32)
// The server signs whatever is latest when IT looks; the page holds whatever was latest when Firestore
// was read. An upload between the two made them different files. The server now names the file it
// signed, and each surface passes the path of the document it holds — these pin that WIRING, which the
// storage-utils unit tests cannot see (deleting a caller's `storagePath:` leaves them all green).
const DOC_STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/x.pdf?alt=media&token=e2e';
const DOC_SIGNED = 'https://storage.googleapis.com/myb-roster.appspot.com/x.pdf?X-Goog-Expires=900';
const signedFor = (/** @type {string} */ storagePath) => JSON.stringify(
    { url: DOC_SIGNED, expiresAt: Date.now() + 10 * 60_000, fileType: 'pdf', storagePath });

for (const [held, signed, expected] of [
    ['huddles/2026-09-25-a.pdf', 'huddles/2026-09-26-b.pdf', 'stored'],
    ['huddles/2026-09-25-a.pdf', 'huddles/2026-09-25-a.pdf', 'signed'],
]) {
    test(`huddle: a signed link for ${expected === 'stored' ? 'a DIFFERENT upload is passed over' : 'the same upload is used'}`, async ({ page }) => {
        await page.addInitScript(([stored, path]) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true,
                huddleDoc: { date: '2026-09-25', storageUrl: stored, fileType: 'pdf', storagePath: path } };
            /** @type {any} */ (window).__opened = [];
            window.open = /** @type {any} */ ((url) => { /** @type {any} */ (window).__opened.push(String(url)); return null; });
        }, [DOC_STORED, held]);
        await page.route('**/getDocumentUrl', route => route.fulfill({ contentType: 'application/json', body: signedFor(signed) }));
        await trackEndpointUse(page, 'getDocumentUrl');
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/#huddle');
        const btn = page.locator('#huddleOpenFileBtn');
        await expect(btn).toBeVisible({ timeout: 15_000 });
        // THE MINTED LINK HAS LANDED ON THE BUTTON, waited for rather than slept past (test audit,
        // 7 Nov 2026). This was a 200ms sleep, and the 'stored' case could not fail with it: a tap
        // that beats the mint opens the stored url anyway (the test below shows an early tap does
        // exactly that), so on a slow runner it passed whether or not the same-file check worked.
        // The body read is counted a task after it resolves, and the viewer's `signed = minted` is
        // in the microtasks before that — so from here the click resolves against the signed link.
        await expect.poll(async () => (await endpointUse(page, 'getDocumentUrl')).bodiesRead,
            { message: 'the page never finished reading the signed link' }).toBeGreaterThan(0);
        await btn.click();
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 3000 })
            .toEqual([expected === 'stored' ? DOC_STORED : DOC_SIGNED]);
    });

    test(`drawer Circular: a signed link for ${expected === 'stored' ? 'a DIFFERENT upload is passed over' : 'the same upload is used'}`, async ({ page }) => {
        await page.addInitScript(() => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true };
            /** @type {any} */ (window).__opened = [];
            // The drawer opens a blank tab ON the gesture and sets its location once the url is known.
            window.open = /** @type {any} */ (() => ({ opener: null, close() {},
                location: { set href(v) { /** @type {any} */ (window).__opened.push(String(v)); } } }));
        });
        await page.route('**/getDocumentUrl', route => route.fulfill({ contentType: 'application/json',
            body: signedFor(signed.replace('huddles/', 'circulars/')) }));
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
        // Seeded only now: the "latest" query has no path, so it reads the shared rows — and so would
        // the Calendar's own reads if these were there from the start.
        await page.evaluate(([stored, path]) => {
            /** @type {any} */ (window).__E2E.docs = [{ id: '2026-09-25', date: '2026-09-25',
                storageUrl: stored, fileType: 'pdf', storagePath: path }];
        }, [DOC_STORED, held.replace('huddles/', 'circulars/')]);
        await openMenu(page);   // on a computer Satin's menu is the rail, always open
        await page.locator('#navPanel .nav-panel-link--circular').click();
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 10_000 })
            .toEqual([expected === 'stored' ? DOC_STORED : DOC_SIGNED]);
    });
}

// NO TAB CAME BACK: THE APP STAYS AROUND THE DOCUMENT (v24.61, iOS audit B5)
// In a home-screen app on iOS the drawer's blank `window.open` can return null. The old fallback
// navigated THIS page to the storage url — a bare PDF with no header, no drawer and no way back but
// the OS. Now the in-app viewer opens instead, whose Open button is a real tap on a real document.
test('drawer Circular: when no tab comes back, the in-app viewer opens and this page never leaves for the storage origin', async ({ page }) => {
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true };
        window.open = /** @type {any} */ (() => null);
    });
    await page.route('**/getDocumentUrl', route => route.fulfill({ contentType: 'application/json', body: signedFor('circulars/2026-09-25-a.pdf') }));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(([stored, path]) => {
        /** @type {any} */ (window).__E2E.docs = [{ id: '2026-09-25', date: '2026-09-25', storageUrl: stored, fileType: 'pdf', storagePath: path }];
    }, [DOC_STORED, 'circulars/2026-09-25-a.pdf']);
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await page.locator('#navPanel .nav-panel-link--circular').click();
    await expect(page.locator('#docViewer')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#docViewerBody').getByRole('button', { name: /Open/ })).toBeVisible({ timeout: 10_000 });
    expect(page.url(), 'the page is still the app').not.toContain('firebasestorage');
    await expect(page.locator('#navPanel')).not.toHaveClass(/open/);
});

// THE SAME HAND-OVER FROM ADMIN ASKS ABOUT UNSAVED WORK FIRST (v25.06, whole-app review). It left by
// `location.href`, which the drawer's unsaved-changes question does not watch — and on the iOS app,
// where no tab comes back, no unload prompt exists either: staged rows went without a word.
test('drawer Circular on Admin: when no tab comes back, staged edits are asked about before leaving', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true };
        window.open = /** @type {any} */ (() => null);
    });
    await page.route('**/getDocumentUrl', route => route.fulfill({ contentType: 'application/json', body: signedFor('circulars/2026-09-25-a.pdf') }));
    await seedMemberSession(page, 'G. Miller');
    await drawerAsDialog(page);   // the drawer left OPEN under the question: a computer's rail is not one (admin-helpers.js)
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const row = page.locator('.day-row').filter({ has: page.locator('.type-pill-btn[data-type="shift"]:not([disabled])') }).first();
    await chooseType(row, 'shift');
    await row.locator('.day-start').fill('06:00');
    await row.locator('.day-end').fill('14:00');
    await page.evaluate(([stored, path]) => {
        /** @type {any} */ (window).__E2E.docs = [{ id: '2026-09-25', date: '2026-09-25', storageUrl: stored, fileType: 'pdf', storagePath: path }];
    }, [DOC_STORED, 'circulars/2026-09-25-a.pdf']);
    await page.locator('#navMenuBtn').click();
    await page.locator('#navPanel .nav-panel-link--circular').click();
    await expect(page.getByText('Your unsaved changes on this page will be lost.', { exact: true })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Keep editing' }).click();
    await expect(page, 'Cancel must keep the page').toHaveURL(/admin\.html/);
    await expect(row.locator('.day-start')).toHaveValue('06:00');
    // The question stops the click before the drawer's own handler, so the drawer is still OPEN — and
    // the link that carried the hand-off sits in it. It must not be ON SCREEN as an empty, focusable
    // row: the drawer link's own display beat [hidden] (48-hour review, Nov 2026).
    await expect(page.locator('#navPanel')).toHaveClass(/open/);
    await expect(page.locator('#navPanel a[data-doc-handoff]')).toHaveCount(1);
    await expect(page.locator('#navPanel a[data-doc-handoff]')).toBeHidden();
});

test('huddle: offline with nothing cached, a tap says it could not load — never "none uploaded"', async ({ page }) => {
    // 48-hour review: an empty answer from the local cache alone is what the SDK raises OFFLINE, and
    // the warm tap turned it into "No Daily Huddle has been uploaded yet" — a claim about the world
    // the device could not have checked.
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleEmpty: 'cache' }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    // The cache-only snapshot has LANDED before the tap, so this is the warm tap the review found: waited for, not slept
    // past (a tap before it is the cold path, which would pass here for a reason of its own). The stub answers a listener
    // one timer after it attaches, so one timer set after the attach runs after the answer.
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.snapshotSubs || 0), { message: 'premise: the Huddle is listened for' }).toBe(1);
    await page.evaluate(() => new Promise(r => setTimeout(r, 0)));
    await page.evaluate(() => { location.hash = '#huddle'; });
    const body = page.locator('#huddleViewerBody');
    await expect(body).toContainText("Couldn’t load the Daily Huddle", { timeout: 10_000 });
    await expect(body).not.toContainText('No Daily Huddle has been uploaded yet');
});

test('circular: offline with nothing cached, the viewer and the drawer say they could not connect — never "none uploaded"', async ({ page }) => {
    // The Huddle's rule, which the one-shot Circular/Newsletter read never got (documents-client.js →
    // `latestIn`, whole-app review 10 Nov 2026): an empty answer from the cache alone is a read that failed.
    // The drawer half is the Newsletter's read, so the Calendar's check is given a recent issue to show
    // its button by; the device then goes offline with nothing of it cached.
    const issue = isoDaysAgo(3);   // worked out once: the date served is the date looked for, whatever the hour
    await withServerNewsletter(page, issue);
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true };
        window.open = /** @type {any} */ (() => ({ opener: null, close() {}, location: {} }));
    });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), NEWSLETTER_LATEST_KEY), { message: 'premise: the Calendar found the issue' })
        .toBe(issue);
    await page.evaluate(() => {   // offline from here, with nothing of the Newsletter cached
        const e2e = /** @type {any} */ (window).__E2E;
        e2e.docsFromCache = true; e2e.docsByQuery.newsletters = null;   // null: the stub's empty snapshot
    });
    await page.evaluate(() => { location.hash = '#circular'; });
    const body = page.locator('#docViewerBody');
    await expect(body).toContainText('Couldn’t load the Weekly Retail Circular.', { timeout: 10_000 });
    await expect(body).not.toContainText('has been uploaded yet');
    /** How a fault is said: its box, its colour and its size. @param {string} line */
    const fault = (line) => page.locator(line).evaluate(el => { const s = getComputedStyle(el), before = getComputedStyle(el, '::before').content; return [s.backgroundColor, s.boxShadow, s.color, s.padding, s.borderRadius, s.fontSize, s.fontWeight, before]; });
    const viewer = await fault('#docViewerStatus');
    expect(viewer.at(-1), 'premise: it wears the warning').toContain('⚠');
    await page.keyboard.press('Escape');
    await expect(page.locator('#docViewer')).not.toHaveClass(/visible/);
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await page.locator('#navPanel .nav-panel-link--newsletter').click();
    await expect(page.locator('#navInfoLightbox')).toContainText('Couldn’t connect', { timeout: 10_000 });
    await expect(page.locator('#navInfoLightbox')).not.toContainText('has been uploaded yet');
    expect(await fault('#navInfoBody'), 'the menu says a fault in the viewer\'s own red box').toEqual(viewer);
});

// THE NEWSLETTER'S ☰ BUTTON FOLLOWS ITS LATEST ISSUE (owner, 14 Nov 2026)
// It shows while the latest issue is under six weeks old, and comes back with the next upload
// (newsletter-recency.js). The Calendar asks as its documents open; every page's drawer reads the answer
// this device keeps, again at every open. A device that has never asked offers no issue. Each test sets
// the state it is about: the answer the device holds, or the issue the server has.
const STORED_KEY = NEWSLETTER_LATEST_KEY;
const drawerDocs = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#navPanel .nav-panel-links').first().locator('.nav-panel-link');
const newsletterRow = (/** @type {import('@playwright/test').Page} */ page) => page.locator('#navPanel .nav-panel-link--newsletter');
/** The open drawer's Latest list, read off the screen: with the Newsletter last, or without it. Named in
 *  full both ways, so "hidden" cannot pass on a drawer that has not opened yet (nothing in it is visible). */
const expectLatestDocs = (/** @type {import('@playwright/test').Page} */ page, /** @type {boolean} */ withNewsletter) =>
    expect(drawerDocs(page).filter({ visible: true })).toHaveText(withNewsletter
        ? [/Daily Huddle/, /Weekly Retail Circular/, /Marylebone Newsletter/]
        : [/Daily Huddle/, /Weekly Retail Circular/]);

test('newsletter: a device that has never asked offers no issue, and keeps the other two documents', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');   // a page that does not ask
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await expect(page.locator('#navPanel .nav-panel-link--circular')).toBeVisible();
    await expect(page.locator('#navPanel a.nav-panel-link[href="./#huddle"]')).toBeVisible();
    await expectLatestDocs(page, false);
});

// ONE "TODAY" FOR THE ISSUE'S DATE AND THE PAGE THAT AGES IT (test audit, 22 Dec 2026). The dates were worked out
// as this file LOADED, in Node, and the page then counted the days from its own clock, whenever the test came to run:
// a run that passed midnight in between made the 41-day issue 42 days old, and the row was rightly hidden. Each test
// now takes its own today and gives the page the same one.
for (const [label, daysOld, shown] of /** @type {[string, number | null, boolean][]} */ ([
    ['an issue three days old', 3, true],
    ['an issue 41 days old', 41, true],
    ['an issue six weeks old to the day', 42, false],
    ['none uploaded', null, false],
])) {
    test(`newsletter: ${label} this device knows of — ${shown ? 'on the ☰ menu, last of the three' : 'not on the ☰ menu'}`, async ({ page }) => {
        const today = new Date();
        await page.clock.setFixedTime(today);
        await withKnownNewsletter(page, daysOld === null ? '' : isoDaysAgo(daysOld, today));
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/admin.html');
        // Drawn that way before it is ever opened, too: the row's own `hidden`, not only the open's refresh.
        await expect(newsletterRow(page).locator('xpath=..'), 'the row as first drawn').toHaveJSProperty('hidden', !shown);
        await openMenu(page);   // on a computer Satin's menu is the rail, always open
        await expectLatestDocs(page, shown);
    });
}

for (const [label, issue, shown] of /** @type {[string, string, boolean][]} */ ([
    ['a recent issue', isoDaysAgo(5), true],
    ['an issue over six weeks old', isoDaysAgo(50), false],
    ['no issue at all', '', false],
])) {
    test(`newsletter: the Calendar asks as its documents open, and every page follows its answer — ${label}`, async ({ page }) => {
        // The device starts by knowing of an OLD issue, so a recent answer has to come from the read.
        await page.addInitScript(([k, v]) => { if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, [STORED_KEY, isoDaysAgo(90)]);
        await withServerNewsletter(page, issue);
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
        await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), STORED_KEY), { message: 'the Calendar did not keep the answer' })
            .toBe(issue);
        await openMenu(page);   // on a computer Satin's menu is the rail, always open
        await expectLatestDocs(page, shown);
        // …and a page that does not ask reads what the Calendar kept.
        await page.goto('/admin.html');
        await openMenu(page);   // on a computer Satin's menu is the rail, always open
        await expectLatestDocs(page, shown);
    });
}

// THE DATE BESIDE EACH DOCUMENT (owner, 27 Nov 2026): what the Calendar last heard, so a member can tell
// before opening whether it is the one they have read. A date the device has never heard is left out.
test('documents: the ☰ menu dates each latest document, and leaves out a date it does not know', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 27, 12, 0, 0) });
    await withKnownNewsletter(page, '2026-11-02');
    await page.addInitScript(() => { try { localStorage.setItem('myb_huddle_latest', '2026-11-28'); } catch { /* none */ } });
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');   // a page that does not ask
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await expect(page.locator('#navPanel a.nav-panel-link[href="./#huddle"] [data-doc-date]')).toHaveText('for Sat 28 Nov');
    await expect(newsletterRow(page).locator('[data-doc-date]')).toHaveText('Mon 2 Nov');
    await expect(page.locator('#navPanel .nav-panel-link--circular [data-doc-date]'), 'never heard: no date').toBeHidden();
    await expect(page.locator('#navPanel .nav-panel-link--circular')).toHaveText(/^\S+\s*Weekly Retail Circular$/);
});

// A HUDDLE THE FLOW DELIVERS AFTER MIDDAY IS TOMORROW'S (owner, 27 Nov 2026): the flow files it under the day its
// email arrived, so the evening's Huddle is on file a day early. One put up BY HAND names its own day, whenever it
// went up (doc-dates.js). Through the real listener, the real record and the menu.
for (const [arrived, by, expected] of /** @type {const} */ ([
    ['19:05', 'power-automate', 'for Sat 28 Nov'], ['07:40', 'power-automate', 'for Fri 27 Nov'],
    ['13:00', 'G. Miller', 'for Fri 27 Nov'],   // by hand for today, after midday: still today's
])) {
    test(`documents: a Huddle that arrived at ${arrived} from ${by} is named ${expected} in the ☰ menu`, async ({ page }) => {
        const [h, m] = arrived.split(':').map(Number);
        await page.clock.install({ time: new Date(Date.UTC(2026, 10, 27, 20, 0)) });
        await calendarWithHuddle(page, { date: '2026-11-27', storageUrl: 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/huddles%2F2026-11-27.pdf?alt=media&token=e2e',
            fileType: 'pdf', uploadedAt: Date.UTC(2026, 10, 27, h, m), uploadedBy: by });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await openMenu(page);   // on a computer Satin's menu is the rail, always open
        await expect(page.locator('#navPanel a.nav-panel-link[href="./#huddle"] [data-doc-date]')).toHaveText(expected);
    });
}

test('newsletter: an issue that turns six weeks old with the page open leaves the ☰ menu at the next open', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 14, 12, 0, 0) });
    await withKnownNewsletter(page, '2026-10-04');   // 41 days before 14 Nov
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await seedMemberSession(page, 'G. Miller');
    await drawerAsDialog(page);   // an OPEN of the drawer: a computer's rail never opens (nav-rail.js)
    await page.goto('/admin.html');
    await page.locator('#navMenuBtn').click();
    await expect(newsletterRow(page)).toBeVisible();
    await page.locator('#navPanelClose').click();
    await expect(page.locator('#navPanel')).not.toHaveClass(/open/);
    await page.clock.fastForward('24:00:00');   // 15 Nov: six weeks to the day
    await page.locator('#navMenuBtn').click();
    await expectLatestDocs(page, false);
});

test('newsletter: off the ☰ menu, a notification\'s #newsletter still opens the latest issue', async ({ page }) => {
    await withServerNewsletter(page, isoDaysAgo(60));
    await seedMember(page);
    await page.goto('/index.html#newsletter');
    await expect(page.locator('#docViewer')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#docViewerTitle')).toContainText('Marylebone Newsletter');
    await expect(page.locator('#docViewer .doc-open-btn'), 'the issue itself, not a message about it').toHaveText(/Open Marylebone Newsletter/);
});

// THE HUDDLE BUTTON WORKS THE MOMENT IT IS DRAWN (v24.23)
// v24.19 drew "📄 Open Huddle" and only attached its click handler AFTER a short-lived link came back
// from the server — up to eight seconds on a cold function, longer on a weak signal — so a member who
// tapped straight away got a button that did nothing. The link request is HELD open here for the whole
// test, which is the case that broke: the tap must still open the Huddle, on the stored url, at once.
test('huddle: the Open button works immediately, while the short-lived link is still pending', async ({ page }) => {
    const STORED = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/huddles%2F2026-09-25.pdf?alt=media&token=e2e';
    await page.addInitScript((stored) => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true,
            huddleDoc: { date: '2026-09-25', storageUrl: stored, fileType: 'pdf' } };
        /** @type {any} */ (window).__opened = [];
        window.open = /** @type {any} */ ((url) => { /** @type {any} */ (window).__opened.push(String(url)); return null; });
    }, STORED);
    await page.route('**/getDocumentUrl', () => new Promise(() => {}));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/#huddle');
    const btn = page.locator('#huddleOpenFileBtn');
    await expect(btn).toBeVisible({ timeout: 15_000 });
    await btn.click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 3000 })
        .toEqual([STORED]);
});

// THE HUDDLE VIEWER IN THE BROWSER (whole-app review, 10 Nov 2026)
// What only a real browser shows: the history a tap leaves, what is drawn on top of what, the real
// sanitiser, and the keyboard. calendar-huddle-viewer.test.mjs drives the module's own seams.
const HUDDLE_PDF = 'https://firebasestorage.googleapis.com/v0/b/myb-roster.appspot.com/o/huddles%2F2026-09-25.pdf?alt=media&token=e2e';
/** A member's Calendar with a Huddle to deliver. @param {import('@playwright/test').Page} page @param {Record<string, any>} [doc] */
async function calendarWithHuddle(page, doc = {}) {
    await page.addInitScript((d) => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleDoc: d };
        /** @type {any} */ (window).__opened = [];
        window.open = /** @type {any} */ ((url) => { /** @type {any} */ (window).__opened.push(String(url)); return null; });
    }, { date: '2026-09-25', storageUrl: HUDDLE_PDF, fileType: 'pdf', ...doc });
    await seedMemberSession(page, 'G. Miller');
}

test('huddle: a tap leaves no dead Back press behind it', async ({ page }) => {
    // The tap's own history entry was REWRITTEN into a second copy of the page, so after reading the
    // Huddle it took two Back presses to leave the Calendar (measured). One is right.
    await calendarWithHuddle(page);
    await page.goto('/railcard-guide.html');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleOpenFileBtn')).toBeVisible({ timeout: 15_000 });
    const echoed = page.evaluate(() => new Promise(r => addEventListener('popstate', () => r(true), { once: true })));
    await page.locator('#huddleViewerClose').click();
    await echoed;                                            // the close's own Back has landed
    await page.evaluate(() => history.back());
    await expect(page, 'a Back press after the Huddle did nothing').toHaveURL(/railcard-guide\.html/);
});

/** Wait for the two viewers' own transitions to end — a viewer still sliding in is not where it will
 *  be, so what lies under a point is not settled until then. @param {import('@playwright/test').Page} page */
const viewersSettled = (page) => page.waitForFunction(() => document.getAnimations()
    .filter(a => /** @type {any} */ (a.effect)?.target?.closest?.('#huddleViewer, #docViewer'))
    .every(a => a.playState !== 'running'));

test('huddle: a Circular tap while the Huddle is open opens OVER it, takes the keyboard, and closes back to the Huddle', async ({ page }) => {
    // A tap is not a Back press: the Huddle stays where it was, the document is drawn above it (it is
    // an ordinary lightbox, in the band below the full-bleed Huddle) and Escape goes to what is seen.
    // `open`, not `visible`: a close takes `open` away at once and keeps `visible` through its fade.
    await calendarWithHuddle(page);
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleOpenFileBtn')).toBeVisible({ timeout: 15_000 });
    await viewersSettled(page);
    await page.evaluate(() => { location.hash = '#circular'; });
    await expect(page.locator('#docViewer')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#docViewerBody')).toContainText('No Weekly Retail Circular has been uploaded yet');
    await viewersSettled(page);
    await expect(page.locator('#huddleViewer'), 'the tap closed the Huddle it was made over').toHaveClass(/\bopen\b/);
    expect(await page.evaluate(() => {
        const at = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
        return at?.closest('#docViewer') ? 'doc' : at?.closest('#huddleViewer') ? 'huddle' : at?.tagName;
    }), 'the document viewer was drawn underneath the Huddle').toBe('doc');
    await page.keyboard.press('Escape');
    await expect(page.locator('#docViewer')).not.toHaveClass(/visible/);
    await expect(page.locator('#huddleViewer'), 'Escape went to the viewer underneath').toHaveClass(/\bopen\b/);
});

test('a Circular opened from its notification while a notice is up is drawn over the notice', async ({ page }) => {
    // The two share one layer, so the later in the page is on top: the notices, once built at the page's end, hid the
    // document a member had just asked for, and Escape closed it unseen (review of v30.80, 24 Dec 2026).
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const notice = await page.evaluate(async () => {
        const [{ mountNoticeCard }, { CALENDAR_NOTICES }, { createLightbox }] = await Promise.all(['notice-card', 'calendar-notice-list', 'overlay'].map(m => import(`/${m}.js`)));
        const overlay = mountNoticeCard(CALENDAR_NOTICES.find((/** @type {{ words: string[] }} */ n) => n.words.length));
        createLightbox({ overlay, content: overlay.querySelector('.lb-content'), closeBtn: overlay.querySelector('.lb-close') }).open();
        return overlay.id;
    });
    await expect(page.locator(`#${notice}`)).toBeVisible();
    await page.evaluate(() => { location.hash = '#circular'; });
    // `open` lands a frame after `visible`, and until it does a tap falls through the viewer to the page.
    await expect(page.locator('#docViewer')).toHaveClass(/\bopen\b/);
    await viewersSettled(page);
    expect(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.lb-overlay')?.id)).toBe('docViewer');
});

test('huddle: a second Huddle tap while it is open keeps it on screen', async ({ page }) => {
    // The tap's popstate was read as Back: it closed the viewer, the tap re-opened it inside the
    // close's fade, and the fade's end hid it — "open", invisible, the page scroll-locked behind it.
    await calendarWithHuddle(page);
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleOpenFileBtn')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await pageTimePasses(page, 800);                         // past the 500ms fade and its fallback
    await expect(page.locator('#huddleViewer')).toHaveClass(/visible/);
    await expect(page.locator('#huddleOpenFileBtn')).toBeVisible();
});

test('huddle: a tap before the Huddle has answered says "Loading…", and an answer that never comes is told', async ({ page }) => {
    // The tap drew NOTHING, and the 8-second "safety timeout" tested for a state the Calendar never held by then.
    await page.addInitScript(() => { window.__E2E = { huddleSilent: true }; });
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewerBody')).toContainText('Loading…');
    await expect(page.locator('#huddleViewerBody')).toContainText("Couldn’t load the Daily Huddle", { timeout: 12_000 });
});

test('huddle: drawn through the REAL sanitiser — no data- or aria- attribute, no picture, and the picture is named with the route to the file', async ({ page }) => {
    await calendarWithHuddle(page, {
        fileType: 'docx', storagePath: 'huddles/2026-09-25-a.docx',
        htmlContent: '<p data-action="x" aria-label="y" id="z" class="c">Plan for the day</p>'
            + '<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Gate plan"></p>'
            + '<table><tr><td data-k="1" aria-hidden="true" colspan="2">Gate</td></tr></table>',
    });
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    const body = page.locator('#huddleViewerBody');
    await expect(body).toContainText('Plan for the day', { timeout: 15_000 });
    const attrs = await page.evaluate(() => [...document.querySelectorAll('#huddleViewerBody p, #huddleViewerBody td')]
        .flatMap(el => [...el.attributes].map(a => a.name)));
    expect(attrs.filter(n => /^(data-|aria-)|^id$/.test(n)), 'the sanitiser passed attributes its comment says it refuses').toEqual([]);
    expect(attrs, 'the structural table attribute is kept').toContain('colspan');
    await expect(body.locator('img')).toHaveCount(0);
    await expect(body).toContainText('This Huddle has pictures that aren’t shown here.');
    await page.locator('#huddleOpenOriginalBtn').click();
    // A Word file opens through the Office Online viewer, which shows its pictures (storage-utils.js).
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 3000 })
        .toEqual([expect.stringContaining(encodeURIComponent(HUDDLE_PDF))]);
});

test('huddle: a long plan scrolls from the keyboard — the body is a Tab stop inside the viewer', async ({ page }) => {
    await calendarWithHuddle(page, {
        fileType: 'docx', storagePath: 'huddles/2026-09-25-a.docx',
        htmlContent: Array.from({ length: 80 }, (_, i) => `<p>Line ${i + 1} of the plan</p>`).join(''),
    });
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewerBody')).toContainText('Line 80 of the plan', { timeout: 15_000 });
    await expect(page.locator('#huddleViewerClose')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#huddleViewerBody'), 'Tab stayed on ✕, the only stop').toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(() => page.locator('#huddleViewerBody').evaluate(el => el.scrollTop), { message: 'the plan did not scroll' })
        .toBeGreaterThan(0);
});

// ON A LAPTOP THE HUDDLE IS ONE CENTRED COLUMN: Satin's viewer is a sheet of reading width, the title, prose and
// table on its edges, which satin-pages.spec.js measures ("on a computer a Word Huddle is one centred column").

// THE DAILY HUDDLE IN ONE TAP WHEN IT IS A FILE (owner, 11 Dec 2026: "Why does the huddle require an extra button when
// it is a pdf but the retail circular pops up straight away?")
// The ☰ row was a link to the Calendar's viewer, whose PDF Huddle needed "Open Huddle" — a second tap. Now, when this
// device last heard the latest Huddle is a file, the row opens it as the Circular's does; a Huddle the app converted
// still goes to the viewer, where it is read in place.
/** A drawer that records what it opens, as the Circular tests' does. @param {import('@playwright/test').Page} page */
const recordOpens = (page) => page.addInitScript(() => {
    /** @type {any} */ (window).__opened = [];
    window.open = /** @type {any} */ (() => ({ opener: null, closed: false, close() { /** @type {any} */ (window).__opened.push('closed'); },
        location: { set href(v) { /** @type {any} */ (window).__opened.push(String(v)); } } }));
});

test('drawer Huddle: a PDF Huddle opens in ONE tap, as the Circular does — no viewer, no Open button', async ({ page }) => {
    await page.addInitScript((d) => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleDoc: d }; },
        { date: '2026-09-25', storageUrl: HUDDLE_PDF, fileType: 'pdf', storagePath: 'huddles/2026-09-25.pdf' });
    await recordOpens(page);
    await page.route('**/getDocumentUrl', route => route.fulfill({ status: 503, body: '' }));   // the stored url, then
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    // The Calendar's listener has heard the latest: a file.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_huddle_opens_as'))).toBe('file');
    await page.evaluate((u) => { /** @type {any} */ (window).__E2E.docs = [{ id: '2026-09-25', date: '2026-09-25', storageUrl: u, fileType: 'pdf', storagePath: 'huddles/2026-09-25.pdf' }]; }, HUDDLE_PDF);
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await page.locator('#navPanel .nav-panel-link--huddle').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 10_000 }).toEqual([HUDDLE_PDF]);
    await expect(page.locator('#huddleViewer')).toBeHidden();
    expect(page.url(), 'the Calendar stays, with no #huddle').not.toContain('#huddle');
});

test('drawer Huddle: a Huddle the app converted still opens in the viewer — the row is a link to it', async ({ page }) => {
    await page.addInitScript((d) => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleDoc: d }; },
        { date: '2026-09-25', storageUrl: HUDDLE_PDF.replace('.pdf', '.docx'), fileType: 'docx', storagePath: 'huddles/2026-09-25.docx', htmlContent: '<p>Today’s plan</p>' });
    await recordOpens(page);
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_huddle_opens_as'))).toBe('page');
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await page.locator('#navPanel .nav-panel-link--huddle').click();
    await expect(page.locator('#huddleViewer')).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('#huddleViewer')).toContainText('Today’s plan');
    expect(await page.evaluate(() => /** @type {any} */ (window).__opened), 'no tab was opened').toEqual([]);
});

test('drawer Huddle: heard as a file, but the latest is now a converted one — the tab closes and the viewer opens', async ({ page }) => {
    await page.addInitScript((d) => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleDoc: d }; },
        { date: '2026-09-25', storageUrl: HUDDLE_PDF, fileType: 'pdf', storagePath: 'huddles/2026-09-25.pdf' });
    await recordOpens(page);
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('#calendarDisplay')).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('myb_huddle_opens_as'))).toBe('file');
    // A new, converted Huddle arrives between what the device heard and the tap.
    await page.evaluate((u) => { /** @type {any} */ (window).__E2E.docs = [{ id: '2026-09-26', date: '2026-09-26', storageUrl: u, fileType: 'docx', storagePath: 'huddles/2026-09-26.docx', htmlContent: '<p>Plan</p>' }]; }, HUDDLE_PDF.replace('.pdf', '.docx'));
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await page.locator('#navPanel .nav-panel-link--huddle').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 10_000 }).toEqual(['closed']);
    await expect(page.locator('#huddleViewer')).toBeVisible({ timeout: 10_000 });
    expect(await page.evaluate(() => localStorage.getItem('myb_huddle_opens_as')), 'and the device now knows').toBe('page');
});

test('drawer Huddle on Admin: a PDF Huddle opens in a new tab without asking about unsaved work — nothing is lost', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; localStorage.setItem('myb_huddle_opens_as', 'file'); });
    await recordOpens(page);
    await page.route('**/getDocumentUrl', route => route.fulfill({ status: 503, body: '' }));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const row = page.locator('.day-row').filter({ has: page.locator('.type-pill-btn[data-type="shift"]:not([disabled])') }).first();
    await chooseType(row, 'shift');
    await row.locator('.day-start').fill('06:00');
    await row.locator('.day-end').fill('14:00');
    await page.evaluate((u) => { /** @type {any} */ (window).__E2E.docs = [{ id: '2026-09-25', date: '2026-09-25', storageUrl: u, fileType: 'pdf', storagePath: 'huddles/2026-09-25.pdf' }]; }, HUDDLE_PDF);
    await openMenu(page);   // on a computer Satin's menu is the rail, always open
    await page.locator('#navPanel .nav-panel-link--huddle').click();
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__opened), { timeout: 10_000 }).toEqual([HUDDLE_PDF]);
    await expect(page.getByText('Your unsaved changes on this page will be lost.', { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/admin\.html/);
    await expect(row.locator('.day-start')).toHaveValue('06:00');
});

// A DOCUMENT OPEN IS TIMED, THROUGH THE REAL VIEWERS (App Speed, 20 Dec 2026)
// The timing's rules are pinned in perf-reporter.test.mjs; what only a page can show is that the viewers SETTLE
// it — a document on screen writes `docOpen`, "Couldn't load" writes `docFailed` — and that the admin's own opens
// write nothing. A NON-ADMIN member: the admin's would pass on an empty list.

test('documents: a Newsletter opened from its notification writes how long it took', async ({ page }) => {
    const name = await withInventedMember(page, { name: 'S. Siexample' });
    await seedCalendarMember(page, name);
    await withServerNewsletter(page, isoDaysAgo(3));
    await page.goto('/index.html#newsletter');
    await expect(page.locator('#docViewer .doc-open-btn')).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await perfKeys(page)).some(k => k.includes('|newsletter|docOpen|')), { timeout: 15_000 }).toBe(true);
});

test('documents: a Huddle tap that could not load writes `docFailed`, not a time', async ({ page }) => {
    const name = await withInventedMember(page, { name: 'S. Siexample' });
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, huddleError: true }; });
    await seedMemberSession(page, name);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { location.hash = '#huddle'; });
    await expect(page.locator('#huddleViewerBody')).toContainText('Couldn’t load the Daily Huddle', { timeout: 15_000 });
    await expect.poll(async () => (await perfKeys(page)).some(k => k.includes('|huddle|docFailed|')), { timeout: 15_000 }).toBe(true);
    expect((await perfKeys(page)).filter(k => k.includes('|huddle|docOpen|'))).toEqual([]);
});

test('documents: the admin\'s own document opens are not timed', async ({ page }) => {
    await withServerNewsletter(page, isoDaysAgo(3));
    await page.goto('/index.html#newsletter');
    await expect(page.locator('#docViewer .doc-open-btn')).toBeVisible({ timeout: 15_000 });
    await pageTimePasses(page, 2500);   // past the batch's own one-second wait
    expect((await perfKeys(page)).filter(k => /\|(newsletter|huddle|circular)\|doc/.test(k))).toEqual([]);
});
