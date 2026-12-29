// @ts-check
// Shared helpers for the Playwright specs, so every spec draws from one source.

import { expect } from '@playwright/test';
import { shouldReport } from '../client-errors.js';
import { TWO_TAP_MIN_MS } from '../two-tap.js';
// The default password from the app's own rule, so a copy here cannot drift from it (short surnames are padded).
import { surnamePassword } from '../auth-identity.js';
import { CALENDAR_NOTICE_FLAGS, NOTICE_FLAGS } from './notice-flags.js';
import { clickOnce } from './click-once.js';

export { CALENDAR_NOTICE_FLAGS, NOTICE_FLAGS };

/**
 * Collect the uncaught errors a page throws — EVERY one, but for the browser noise the app's own error log leaves out.
 *
 * It asks the app's own rule (`shouldReport`, client-errors.js, which matches whole messages and argues each) and adds no
 * exemption of its own: any error the app would log still fails the test. It used to drop anything mentioning Firebase,
 * `auth/`, "network request failed" or "failed to fetch", from the days when the real SDK ran against localhost — which is
 * how Chromium words a lazy `import()` that cannot load and any `fetch` left without a catch, so neither could fail a spec.
 * @param {import('@playwright/test').Page} page @returns {string[]}
 */
export function collectFatalErrors(page) {
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', err => { if (shouldReport((err.message || '').trim(), '', 'localhost')) errors.push(err.message); });
    return errors;
}
/**
 * Flag every Calendar notice done, and nothing else — for a spec that reaches the Calendar without a seeded
 * session or member (a sign-in at the front door), which no seeder's suppression covers.
 * @param {import('@playwright/test').Page} page
 */
export function suppressCalendarNotices(page) {
    return page.addInitScript((keys) => { for (const k of keys) localStorage.setItem(k, '1'); }, [...CALENDAR_NOTICE_FLAGS]);
}

// Seed a valid signed-in session before any page script runs. Shape must match
// session.js getSession(): { name, ver: SESSION_VER (2), expiry }. There is no idle timestamp —
// the 7-day inactivity cutoff was removed at v20.41, leaving `expiry` as the only clock.
//
// The expiry below is deliberately an ARBITRARY future date, not a copy of `SESSION_MS`: these
// tests only need a session that is unexpired, and mirroring the real term would make every spec
// a place the policy is restated (it changed 30 → 60 at v20.47 and nothing here needed to move).
//
// IT ALSO MARKS EVERY ONE-TIME NOTICE DONE (NOTICE_FLAGS, e2e/notice-flags.js — whose header says why), as every
// seeder here does. A spec that is ABOUT a notice re-enables it with `clearNoticeFlags`, which runs a later
// addInitScript — later init scripts run after this one, so the remove wins.
/** @param {import('@playwright/test').Page} page @param {string} [name] */
export function seedSession(page, name = 'G. Miller') { return seedDevice(page, { session: name }); }

/**
 * What every seeder below puts on the device, in ONE init script: the signed-in session (as session.js → `saveSession`
 * writes it), the calendar picked on this device, the Firebase account, and every one-time notice marked done.
 * @param {import('@playwright/test').Page} page
 * @param {{ session?: string, member?: string, account?: boolean, once?: 'session'|'notices' }} device
 *   `once`: seed it all, or the notices alone, on the tab's first load only
 */
function seedDevice(page, device) {
    return page.addInitScript(({ session, member, account, once, flags }) => {
        const seeded = `__e2e_${once}_seeded`;
        let again = false;   // private mode: seed every load
        if (once) try { again = !!sessionStorage.getItem(seeded); sessionStorage.setItem(seeded, '1'); } catch (_) { /* none */ }
        if (again && once === 'session') return;
        if (session) localStorage.setItem('myb_admin_session', JSON.stringify({
            name: session, ver: 2, createdAt: Date.now(),
            expiry: Date.now() + 90 * 24 * 60 * 60 * 1000,   // arbitrary future — NOT SESSION_MS
        }));
        if (member) localStorage.setItem('myb_roster_selected_member', member);
        if (account) window.__E2E = { authUser: true };
        if (!again) for (const k of flags) localStorage.setItem(k, '1');
    }, { ...device, flags: [...NOTICE_FLAGS] });
}

/**
 * Serve newlink-config.js with its start day AGREED, whatever the setting says today: the New CEA Link page and the
 * Links Selector say the link has started only of an agreed day. Before the first `goto`.
 * @param {import('@playwright/test').Page} page
 */
export function agreeStartDay(page, agreed = true) {
    return page.route('**/newlink-config.js', async route => {
        const res = await route.fetch();
        const src = await res.text(), setting = /export const START_DAY_CONFIRMED = \w+;/;
        if (!setting.test(src)) throw new Error('agreeStartDay: newlink-config.js no longer says START_DAY_CONFIRMED that way — re-anchor it');
        await route.fulfill({ response: res, body: src.replace(setting, `export const START_DAY_CONFIRMED = ${agreed};`), contentType: 'text/javascript' });
    });
}

/**
 * Undo the seeders' suppression, for a spec whose subject is which notices open at all (the
 * audience gate). Call it AFTER the seeders, because later init scripts run last.
 *
 * PASS THE ONE KEY YOU MEAN whenever more than one notice is live. Only one can be on screen at a
 * time: whichever reaches `openNoticeIfClear` first wins, the loser stays closed and unflagged, and
 * a spec asserting on the loser fails for a reason that has nothing to do with what it is testing.
 * The default names every Calendar notice, and only one of them can open on such a load: the first in the list that is
 * due on the test's day (calendar-notice-list.js: the order is the queue). A spec about a later one clears its key alone —
 * the seeders have already marked the notices before it done.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string[]} [keys] the done-flags to remove; defaults to every live notice
 */
export function clearNoticeFlags(page, keys = [...CALENDAR_NOTICE_FLAGS]) {
    return page.addInitScript(ks => ks.forEach(k => localStorage.removeItem(k)), keys);
}

/**
 * Seed a session that does NOT come back after the page reloads itself.
 *
 * WHY THIS EXISTS (v21.27)
 *
 * `seedSession` above uses `addInitScript`, which Playwright re-runs on EVERY navigation — a
 * reload included. That is right for almost every test, and exactly wrong for the ones that
 * exercise a flow which SIGNS THE MEMBER OUT AND RELOADS: the init script writes the session
 * straight back, the app correctly decides the member is still signed in, and the test fails
 * against behaviour that is working perfectly in production.
 *
 * A one-shot seed models the real thing — somebody signed in once, and the app then cleared it.
 * The sentinel lives in `sessionStorage` so `clearSession()` (which only touches the app's own
 * localStorage key) cannot reset it and re-arm the seed.
 * @param {import('@playwright/test').Page} page @param {string} name
 */
export function seedSessionOnce(page, name = 'G. Miller') { return seedDevice(page, { session: name, once: 'session' }); }

// Seed a chosen calendar member so index.html renders the grid instead of the first-run
// "choose your name" prompt (shown when no visible member is saved and the session, if any, has no visible row).
//
// ALSO MARKS EVERY ONE-TIME NOTICE DONE, as seedSession does — a seeded member is exactly the audience for one.
/** @param {import('@playwright/test').Page} page @param {string} [name] */
export function seedMember(page, name = 'G. Miller') { return seedDevice(page, { member: name }); }

// Desktop widths exercised by the geometry checks (1024 = the desktop breakpoint edge).
export const DESKTOP_WIDTHS = [1024, 1280, 1440];

// Force every sign-in to fail, then seed a valid local session — the B1 named-session requirement
// (unconditional since the `ENFORCE_NAMED_SESSION` switch was retired v24.34) must then re-prompt.
/** @param {import('@playwright/test').Page} page @param {string} [name] */
export async function armEnforcementWithFailingSignIn(page, name = 'G. Miller') {
    await page.addInitScript(() => { window.__E2E = { authUser: false, failSignIn: true }; });
    await seedSession(page, name);
}

// Drive the real login overlay: find the grade that lists `fullName`, select it, type the
// default password (`surnamePassword`, auth-identity.js), submit. The fixture's default sign-in resolves.
//
// `{ submit: false }` stops short of pressing Sign in — for the tests that need a member SELECTED in
// the card without an attempt having been made (the reset-request link reads the dropdown at click
// time, so "who is named here" is a state worth reaching without failing first).
/** @param {import('@playwright/test').Page} page @param {string} fullName @param {{ submit?: boolean }} [opts] */
export async function signInThroughOverlay(page, fullName, { submit = true } = {}) {
    await page.locator('#loginOverlay').waitFor({ state: 'visible' });
    const grades = await page.locator('#loginGrade option').evaluateAll(
        opts => opts.map(o => /** @type {HTMLOptionElement} */ (o).value).filter(Boolean));
    for (const g of grades) {
        await page.locator('#loginGrade').selectOption(g);
        const names = await page.locator('#loginName option').evaluateAll(opts => opts.map(o => /** @type {HTMLOptionElement} */ (o).value));
        if (names.includes(fullName)) break;
    }
    await page.locator('#loginName').selectOption(fullName);
    await page.locator('#loginPassword').fill(surnamePassword(fullName));
    if (submit) await page.locator('#loginSubmit').click();
}


// Roster review table
// The review table only exists after a successful PDF parse, so reaching it means stubbing the
// Cloud Function and driving the real upload flow. Defined ONCE here because two suites need it:
// the opt-in visual baseline (composition) and the CI-gated smoke test (wiring). A copy in each
// would drift, and the fixture is the part that has to stay honest.
//
// The week is chosen so the flagged rows land on days G. Miller WORKS: on a base rest day both
// candidate readings normalise to RD, the picker is correctly not offered, and a test written
// against a rest day would silently cover nothing.
export const ROSTER_REVIEW_DATES = [
    '2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08',
];

/** Rows produced: 3 × DIFF, 1 × CONFLICT (seeded below), 1 flagged-garbled, 2 flagged-with-readings. */
export const ROSTER_REVIEW_PARSE = {
    weekEnding: '2026-08-08',
    rosterType: 'cea',
    dates: ROSTER_REVIEW_DATES,
    crossCheck: 'partial',
    missingMembers: [],
    choices: {
        'G. Miller|2026-08-06': ['RDW|14:30-22:00', 'SICK'],
        'G. Miller|2026-08-07': ['AL', 'RD'],
    },
    parsed: [{
        memberName: 'G. Miller',
        shifts: {
            // A worked time, not RD: this row is PARTLY read (Wed–Fri are questions), so a Sunday REST day over
            // G. Miller's worked Sunday would itself be a question (owner, 16 Dec 2026). A different worked time keeps
            // the Sunday the ticked change this fixture's counts are built on.
            '2026-08-02': '08:00-16:00',
            '2026-08-03': '06:00-14:00',
            '2026-08-04': '13:00-21:00',
            '2026-08-05': 'UNKNOWN|XZ9 GARBLED',
            '2026-08-06': 'UNKNOWN|RDW 14:30-22:00 or Absent? (PDF unclear)',
            '2026-08-07': 'UNKNOWN|AL or Rest day? (PDF unclear)',
            '2026-08-08': 'AL',
        },
    }],
};

/**
 * Drive the real Operations roster upload to a rendered review table. The caller seeds the session
 * (and viewport/clock) first; this does the navigation.
 * @param {import('@playwright/test').Page} page
 * @param {any} [parseOverride] a whole replacement parse response — for the cases that need a
 *   DIFFERENT read rather than the standard row-state spread (e.g. a shifted-week fixture).
 * @param {{ noSavedEntries?: boolean, extraDocs?: any[] }} [opts] `noSavedEntries` seeds no manual overrides, and waits
 *   for the review itself rather than a change row — for a read that changes nothing. `extraDocs`
 *   adds override documents to the seed (e.g. a previous import).
 * @returns {Promise<{ wasParseCalled: () => boolean }>}
 */
export async function openRosterReview(page, parseOverride = null, opts = {}) {
    // A seeded MANUAL override on the Tuesday gives the CONFLICT row something to conflict with.
    await page.addInitScript(({ none, extra }) => {
        /** @type {any} */ (window).__E2E = /** @type {any} */ (window).__E2E || {};
        /** @type {any} */ (window).__E2E.authUser ??= true;   // the read carries the admin's token
        /** @type {any} */ (window).__E2E.docs = (none ? [] : [{
            id: 'm1', memberName: 'G. Miller', date: '2026-08-04',
            value: '23:00-06:00', type: 'shift', source: 'manual',
        }, {
            // A MANUAL entry under a FLAGGED row (Thu). Picking a reading would replace it, so the
            // row has to show it — the review table's "never silently overwrite a manual entry"
            // guarantee (v19.37).
            id: 'm2', memberName: 'G. Miller', date: '2026-08-06',
            value: 'AL', type: 'annual_leave', source: 'manual',
        }]).concat(extra);
    }, { none: !!opts.noSavedEntries, extra: opts.extraDocs || [] });
    let called = false;
    await page.route('**/parseRosterPDF*', route => {
        called = true;
        return route.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify(parseOverride || ROSTER_REVIEW_PARSE) });
    });

    await page.goto('/operations.html');
    await expect(page.locator('#rosterUploadCard')).toBeVisible();
    await page.evaluate(() => {
        const b = document.getElementById('rosterUploadBody');
        if (b && !b.classList.contains('open')) document.getElementById('rosterUploadToggleHeader')?.click();
    });
    await page.locator('#rosterWeekEnding').evaluate(el => {
        /** @type {HTMLInputElement} */ (el).value = '2026-08-08';
        el.dispatchEvent(new Event('input',  { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.setInputFiles('#rosterFileInput',
        { name: 'roster.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
    await page.locator('#rosterParseBtn').click();
    await expect(page.locator(opts.noSavedEntries ? '#rosterChangeList' : '.roster-change-row').first())
        .toBeVisible({ timeout: 15000 });
    return { wasParseCalled: () => called };
}

/**
 * Open the drawer and expand its "Reference" section, then return the named guide link.
 *
 * Written once because four specs needed it, and four inline copies is how a collapse-state change
 * becomes a four-file edit. `openReference` only clicks when it finds the section CLOSED (its own
 * note says why): a helper that clicked unconditionally would have closed the section at v20.09 and
 * failed all four.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} label - the guide's visible label, e.g. 'Railcard Guide'
 */
export async function openGuideLink(page, label) {
    await openReference(page);
    return page.locator('.nav-panel-link--guide', { hasText: label });
}

/**
 * Open the drawer and expand its "Reference" section — the guides AND App Notices live there.
 *
 * Split out from `openGuideLink` because App Notices is not a guide link but is behind the same
 * collapse, and the visual suite needs it. **Idempotent, and that is load-bearing rather than
 * tidy:** it expands only when it finds the section closed, so it is correct whichever way the
 * default currently points (collapsed v20.06, expanded again v20.09) and a caller that already
 * opened the section does not collapse it again.
 *
 * @param {import('@playwright/test').Page} page
 */
export async function openReference(page) {
    // On a computer a Satin page's menu is the rail, always open (every card page's since Admin's move).
    // And a drawer already open is not opened again (test audit, 21 Dec 2026): the burger sits under the open drawer's dim,
    // so a second press is intercepted — a second `openGuideLink` with the drawer up failed there, idempotent in name only.
    const burger = page.locator('#navMenuBtn');
    if (await burger.isVisible() && await burger.getAttribute('aria-expanded') !== 'true') await burger.click();
    const toggle = page.locator('#navGuidesToggle');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}

// Calendar access: a named member (the staff PIN retired, 23 Nov 2026)

/**
 * Seed a signed-in MEMBER for the Calendar: the local session AND the Firebase identity.
 *
 * BOTH are required, and that is the point rather than an inconvenience. `decideAccess` demands a
 * live local session *and* a restorable named identity — a member holding only one of the two is
 * asked to sign in rather than shown their roster, which is a real state (KNOWN_LIMITATIONS → "One
 * interaction to expect on iOS" — not Safari's seven-day rule, which deletes both halves together). A helper
 * that seeded only the session would put a sign-in card in front of every test that meant to start on
 * the roster, for a reason that has nothing to do with what it was written to check.
 *
 * Since the staff PIN was retired (23 Nov 2026) this is how every Calendar spec that is not about the
 * gate gets the roster on screen.
 * @param {import('@playwright/test').Page} page @param {string} [name]
 */
export function seedMemberSession(page, name = 'G. Miller') { return seedDevice(page, { session: name, member: name, account: true }); }

/**
 * The DEFAULT for a Calendar spec that is about what the Calendar does once it is open, not about the
 * gate: a signed-in member (the local session AND the Firebase identity), with NO calendar picked on
 * this device, so the Calendar shows the member's own — the state a member opening their phone is in.
 *
 * Until the staff PIN was retired (23 Nov 2026) these specs began on a PIN viewer session instead,
 * whose `getSession()` was null; that state no longer opens the Calendar (calendar-access.spec.js).
 * A spec that seeds another session or picks a calendar (`seedSession`, `seedMember`) after this one
 * wins, because later init scripts run last. One that needs the session WITHOUT the identity sets
 * `window.__E2E.authUser = false` in an init script of its own.
 *
 * The notices are marked done ONCE PER TAB, not on every load: a signed-in member is exactly who they are FOR, so a spec
 * whose subject is their order across reloads runs on this seed too, clears the flags once, and would otherwise find each
 * notice it was waiting for answered on the member's behalf.
 * @param {import('@playwright/test').Page} page @param {string} [name]
 */
export function seedCalendarMember(page, name = 'G. Miller') { return seedDevice(page, { session: name, account: true, once: 'notices' }); }

/**
 * Record what each new live region matching `selector` said at the FIRST FRAME after it was put on
 * the page — read back with `firstFrameText(page, selector)`, one entry per region, in order.
 *
 * WHY (17 Nov 2026): a live region announces what CHANGES while it is in the accessibility tree,
 * and the tree catches up between tasks. A region filled in the task that mounted it — on the next
 * line, or in a microtask — arrives with its words already in it, and nobody hears them. A
 * retrying `toHaveText` cannot see that: the words are right, only their moment is wrong. This can:
 * the region is noticed by a MutationObserver (a microtask of the mounting task) and read in the next
 * frame's callbacks. A write that waits for the frame and a task (`speakAfterMount`, status-text.js)
 * is not there yet, so it reads `''`; a same-task write is, so it reads the words.
 *
 * An init script, so call it BEFORE the navigation; it records in every document the page loads.
 * @param {import('@playwright/test').Page} page @param {string} selector
 */
export function recordFirstFrameText(page, selector) {
    return page.addInitScript((sel) => {
        const w = /** @type {any} */ (window);
        w.__firstFrame = w.__firstFrame || {};
        const seen = new WeakSet();
        new MutationObserver(() => {
            for (const el of document.querySelectorAll(sel)) {
                if (seen.has(el)) continue;
                seen.add(el);
                requestAnimationFrame(() => { (w.__firstFrame[sel] ||= []).push(el.textContent); });
            }
        }).observe(document, { childList: true, subtree: true });
    }, selector);
}

/** What `recordFirstFrameText` saw, one entry per region (an empty list: none appeared).
 *  @param {import('@playwright/test').Page} page @param {string} selector @returns {Promise<Array<string | null>>} */
export function firstFrameText(page, selector) {
    return page.evaluate((sel) => /** @type {any} */ (window).__firstFrame?.[sel] ?? [], selector);
}

/**
 * Click something WebKit reports as "outside of the viewport".
 *
 * Playwright auto-scrolls before every click, but inside sticky bars and
 * horizontally-scrolling containers WebKit can report an element as off-screen AFTER that scroll and
 * then keep reporting it — the click retries until the test times out. Both failures the WebKit
 * projection found on its first branch run (v21.29) were this, and both passed locally at full
 * speed, which is the signature of a harness limit rather than a defect: nothing in either test
 * asserts anything about scroll position, and a real user simply scrolls.
 *
 * Centres the element with the DOM's own `scrollIntoView`, which WebKit honours, then clicks
 * normally — so every actionability check still runs. Deliberately **not** `{ force: true }`: that
 * skips those checks and would hide a control that had genuinely become unclickable, which is one of
 * the things this suite exists to catch.
 *
 * @param {import('@playwright/test').Locator} locator
 */
export async function clickInView(locator) {
    // ONCE THE PAGE HAS STOPPED SLIDING. A press and its release are two events, and a panel still closing above moves the
    // button between them: it takes the press, never the click, and nothing throws. Twice on CI WebKit (22 and 24 Dec 2026)
    // the Boxing Day message, closing over 0.3s as another payslip is picked, moved the payslip check 26px. Bounded, so a
    // transition some test has paused holds nothing up.
    await locator.evaluate(() => Promise.race([
        Promise.all(document.getAnimations().filter(a => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity)
            .map(a => a.finished.catch(() => {}))),
        new Promise(r => setTimeout(r, 2000)),
    ]).then(() => {}));
    // Re-issued, not scrolled once. Applying a generated design leaves the Link Designer scrolled ~3,100px
    // down (measured: the RD brush chip sat at top -2891 in a 1000px viewport), and the app's own
    // scroll can land AFTER ours — so a single scrollIntoView is undone before the click and
    // Playwright then retries an off-screen click until the test times out. Polling until the box is
    // actually inside the viewport is what makes it deterministic rather than a race.
    for (let i = 0; i < 20; i++) {
        const inView = await locator.evaluate(el => {
            // `window.scrollTo`, NOT `el.scrollIntoView`. Measured on the Link Designer in WebKit:
            // scrollIntoView left `getBoundingClientRect().top` at -2891 with the window still at
            // scrollY 3115 — it simply did not move the document, twenty times in a row. Computing
            // the absolute position and scrolling the window does.
            const r = el.getBoundingClientRect();
            const inside = r.top >= 0 && r.left >= 0
                && r.bottom <= (window.innerHeight || 0) && r.right <= (window.innerWidth || 0);
            if (!inside) {
                window.scrollTo(window.scrollX + r.left - (window.innerWidth  - r.width)  / 2,
                                window.scrollY + r.top  - (window.innerHeight - r.height) / 2);
            }
            return inside;
        });
        if (inView) break;
        await new Promise(r => setTimeout(r, 50));
    }
    // BOUND the driven click, and fall back to dispatching it in-page.
    //
    // The poll above wins the race almost always; when it does not, the old unbounded `click()` was
    // the worst possible ending — Playwright re-checks "outside of the viewport" for the whole 30s
    // test budget and the assertions the test exists for never run. That is what took the link-designer-grid
    // test from flaky (v21.45) to failing (v21.46) on WebKit, a different engine each run.
    //
    // Five seconds is far beyond a click that is going to succeed. The fallback clicks EXACTLY ONCE (a timed-out
    // `click()` can already have clicked) and never a control something covers: click-once.js.
    await clickOnce(locator);
}

/**
 * Choose one day's type in Change a Shift, as a person does: an untouched day shows its types only once it is ticked.
 * @param {import('@playwright/test').Locator} row the `.day-row` @param {string} type
 */
export async function chooseType(row, type) {
    const pill = row.locator(`.type-pill-btn[data-type="${type}"]`);
    await expect(pill).toBeAttached();
    if (!(await pill.isVisible())) await clickInView(row.locator('.day-cb'));
    await clickInView(pill);
}

/**
 * Click a confirm/prompt dialog's action button once the dialog has stopped moving.
 *
 * WHY THIS EXISTS (v21.88)
 *
 * `createLightbox` fades a dialog in over ~300ms. Playwright's actionability check refuses to click
 * a moving element and retries — which is correct, and usually invisible, because on Chromium the
 * fade is over before the test gets there. Under load it is not: WebKit running two projects burned
 * the whole 30-second test timeout retrying a click on a button that was still arriving, and the
 * failure read as "the dialog never appeared" when in fact it had appeared and was mid-animation.
 *
 * Ten sites click a dialog button across this suite, so this is the shared answer rather than a
 * patch at whichever one happened to fail. It waits for the overlay's own settled state — the
 * `.open` class the lifecycle adds after the first frame — and then for the button's box to hold
 * still across two frames, which is the same "stop moving before you measure" rule the nav-pill
 * test needed for a different reason.
 *
 * A DIALOG IS EXPECTED, AND WAITED FOR (20 Dec 2026). It used to count once and return false when none was there
 * YET — a snapshot taken the instant after the press that asks the question. On a slow WebKit runner the
 * "still saving — sign out now?" question opened just after that count, nobody answered it, and the test failed
 * twenty seconds later on something else entirely (signed-in.spec.js, the leftover-write journey: the trace has no
 * confirm click). So the default now waits for the question and FAILS, naming the button, when none comes.
 * `{ optional: true }` is for the rare caller whose question genuinely may not be asked: it keeps the snapshot,
 * and returns false when no dialog is open.
 *
 * @param {import('@playwright/test').Page} page
 * @param {string} [selector]  the button to press — defaults to the confirm/primary action
 * @param {{ optional?: boolean, timeout?: number }} [opts]  `timeout`: how long a required dialog may take to arrive
 * @returns {Promise<boolean>} whether a dialog was found and clicked: false when `optional` and none is open, or when its button went before the press
 */
export async function clickDialogConfirm(page, selector = '.dialog-btn-confirm', { optional = false, timeout = 10_000 } = {}) {
    // OPTIONAL: A COUNT IS A SNAPSHOT, and only a caller that may get no dialog accepts one. Under load the count and
    // the click straddle that: count sees a dialog mid-open, it never finishes arriving, and a committed click then
    // burns the whole test timeout waiting for an element that is not coming.
    if (optional && !await page.locator(selector).count()) return false;
    // THE BUTTON IN THE OPEN DIALOG, NOT THE FIRST IN THE PAGE (17 Nov 2026). A confirm or prompt
    // dialog's node stays in the page for half a second after it closes (overlay.js, `_openDialog`),
    // hidden, and AHEAD of a newer dialog in document order. When the steps between two dialogs ran
    // faster than that, `.first()` pressed the closed one's button — "Element is not visible" — and
    // the Link Designer test of a refused create failed five runs in six. A closing overlay loses `.open` the
    // moment it starts to close (`dismissOverlay`), and the lifecycle adds it to a new one on the frame
    // after `.visible`, so waiting for a match inside an `.open` overlay waits for the fade to begin
    // on the right dialog. The geometry check below is what says the fade has finished.
    const inOpen = page.locator(selector).and(page.locator('.lb-overlay.open *, .dialog-overlay.open *')).first();
    const arrived = await inOpen.waitFor({ state: 'attached', timeout: optional ? 5000 : timeout }).then(() => true, () => false);
    if (!arrived && !optional) {
        throw new Error(`clickDialogConfirm: no open dialog with "${selector}" within ${timeout}ms — the question was never asked. `
            + 'If this step genuinely may not ask one, pass { optional: true }.');
    }
    const btn = (await inOpen.count()) ? inOpen : page.locator(selector).first();
    // The last dialog's resting box is no evidence about this one: without the reset, a dialog that opened where the
    // previous one rested would "match" on its first frame, before it had begun to move.
    await page.evaluate(() => { delete (/** @type {any} */ (window)).__dlgBox; });
    await page.waitForFunction((sel) => {
        const all = [...document.querySelectorAll(sel)];
        const el = all.find(e => e.closest('.lb-overlay.open, .dialog-overlay.open')) ?? all[0];
        // One that opened by itself is deaf for half a second, and a forced click would be thrown away (overlay-tap.js).
        if (!el || document.body.classList.contains('overlay-arriving')) return false;
        const now = el.getBoundingClientRect();
        const prev = /** @type {any} */ (window).__dlgBox;
        /** @type {any} */ (window).__dlgBox = { x: now.x, y: now.y };
        return !!prev && Math.abs(prev.x - now.x) < 0.5 && Math.abs(prev.y - now.y) < 0.5;
    }, selector, { timeout: 5000, polling: 'raf' }).catch(() => {});
    // `force` skips Playwright's OWN actionability re-check, which the wait above has just done
    // explicitly — and which, on mobile-safari under a full two-project run, never returned: the
    // button was reported "not stable" for the whole 30-second test timeout, twice, at a viewport
    // (1280×1400 on a phone descriptor) no real device has. Waiting longer was tried and does not
    // help; the element is not arriving late, the check is not converging.
    //
    // This does NOT weaken the test, and that distinction matters. `force` skips the WAIT, not the
    // outcome: every caller asserts on what the dialog's action did — the status line, the written
    // payload, the reordered grid — so a click that lands on nothing still fails the test it was
    // called from. Verified by stubbing the Apply handler so no dialog opens at all: still red.
    // BOUNDED, and the bound is what distinguishes the two cases. If the button has gone by the
    // time we press, there was no dialog to confirm and the caller's own assertion decides whether
    // that is a problem. If it is still sitting there and refuses the click, that is a stuck dialog
    // and it should fail loudly, which is why this rethrows rather than swallowing.
    try {
        await btn.click({ force: true, timeout: 8000 });
    } catch (err) {
        if (await btn.count()) throw err;
        return false;
    }
    return true;
}

// One served analytics-client.js, however many stubs patch it (16 Dec 2026)
// Usage, App Speed and the Error Log all read through analytics-client.js, and each card's stub used to
// route that file on its own. Playwright hands a request to the LAST route registered, and that route's
// `route.fetch()` goes to the network, NOT to the route before it — so a test that stubbed two cards
// silently served one, and the other card was drawn empty (an audit of the Operations page measured 0 App
// Speed rows under both stubs, 15 with the perf stub alone). Every assertion about the empty card then
// passed about nothing: pages.spec.js's "every control is in Inter" and two Satin checks among them.
//
// So the file is routed ONCE per page, and every stub adds its patch to that page's list. Each patch has a
// KEY, so calling a stub again replaces its own patch rather than adding a second; at a shared anchor the
// patch added LAST runs FIRST (it lands nearest the anchor), the same "the latest wins" Playwright's own
// routes have. Every anchor is still LOUD when missing: a silent no-op would draw the empty card.
/** @type {WeakMap<import('@playwright/test').Page, Map<string, { anchor: string, inject: string }>>} */
const _analyticsPatches = new WeakMap();

/**
 * Add (or replace, by `key`) one patch to the analytics-client.js this page is served: `inject` is put right
 * after `anchor`. The route is registered on the first call for a page; later calls only add to its list.
 * @param {import('@playwright/test').Page} page
 * @param {string} key  whose patch this is — calling again with the same key replaces it
 * @param {string} anchor  text in the served file, e.g. '    async function getPerfStats() {'
 * @param {string} inject  source put straight after the anchor
 */
export async function patchAnalyticsClient(page, key, anchor, inject) {
    let patches = _analyticsPatches.get(page);
    const routed = !!patches;
    if (!patches) { patches = new Map(); _analyticsPatches.set(page, patches); }
    patches.delete(key);                  // a stub called again moves to the end: it is now the latest
    patches.set(key, { anchor, inject });
    if (routed) return;
    const list = patches;
    await page.route('**/analytics-client.js', async route => {
        const res = await route.fetch();
        let src = await res.text();
        for (const [k, p] of list) {
            if (!src.includes(p.anchor)) throw new Error(`analytics-client.js fixture anchor no longer matches (${k}) — "${p.anchor}". `
                + 'Update it, or the card silently renders empty.');
            src = src.replace(p.anchor, p.anchor + p.inject);
        }
        await route.fulfill({ response: res, body: src, contentType: 'text/javascript' });
    });
}

// App Speed fixture
// Shared for the same reason `openRosterReview` is: the surface only exists once real analytics have
// arrived, so BOTH the opt-in visual baseline and the CI truncation guard need the same seed, and
// two copies of it would drift into testing two different cards. The shape is deliberately UNEVEN —
// a fast Calendar, a slow paycalc, a thin page, a page that reports no "Usable" — because a uniform
// fixture makes every bar the same width and locks in a picture that cannot show a layout fault.
// What is seeded is what "A closer look" reads (App Speed review, Oct 2026) — the stored copy, the wait
// after a release, and Usable by app version and by how it was opened. Versions sit on BOTH sides of the
// measurement change, so the card's two-ways-of-timing note and the version split's own note both render.
/** @returns {Record<string, number>} each sample's count, under the key the app writes it at */
function perfSamples() {
    /** @type {Record<string, number>} */
    const out = {};
    // Versions as the app writes them — dot-swapped, no `v` (perf-stats.perfSampleKey).
    /** @param {string} page @param {string} metric @param {string} bucket @param {number} n */
    const add = (page, metric, bucket, n, conn = '4g', mode = 'standalone', ver = '24_97') => {
        out[[ver, page, metric, bucket, mode, conn].join('|')] = n;
    };
    for (const [m, quick, ok, slow] of /** @type {Array<[string, number, number, number]>} */ ([['fcp', 900, 180, 40], ['domReady', 700, 300, 120], ['ready', 520, 260, 180]])) {
        add('calendar', m, 'lt500ms', quick); add('calendar', m, '1-3s', ok); add('calendar', m, '3-8s', slow);
        add('paycalc',  m, 'lt500ms', 120);   add('paycalc',  m, '1-3s', 210); add('paycalc', m, '3-8s', 95);
        add('settings', m, 'lt500ms', 4);     // thin — each of its bars must wear "(few)", not read as a finding
    }
    // A page that reports no "Usable": its cell is a dash, never an empty track that reads as 0%.
    add('admin', 'fcp', 'lt500ms', 60); add('admin', 'domReady', 'lt500ms', 55); add('admin', 'domReady', '1-3s', 8);
    add('login', 'loginTotal', 'lt500ms', 40); add('login', 'loginTotal', '1-3s', 22); add('login', 'loginTotal', '3-8s', 9);
    // The newer release — timed the cleaner way, and quicker for it.
    add('calendar', 'domReady', 'lt500ms', 300, '4g', 'standalone', '24_98');
    add('calendar', 'domReady', '1-3s', 60, '4g', 'standalone', '24_98');
    add('calendar', 'ready', 'lt500ms', 260, '4g', 'standalone', '24_98');
    add('calendar', 'ready', '1-3s', 90, '4g', 'standalone', '24_98');
    add('calendar', 'ready', '3-8s', 20, '4g', 'standalone', '24_98');
    // Browser-tab opens, so "By how it was opened" has two rows to compare.
    add('calendar', 'ready', '1-3s', 70, '4g', 'browser'); add('calendar', 'ready', '3-8s', 30, '4g', 'browser');
    // BEFORE THE SIGN-IN CHECK — a member's own stored roster, quick-weighted, which is the shape the
    // block exists to show, and a share of "Usable" well under 100% so its sentence prints.
    add('calendar', 'rosterSnapshot', 'lt500ms', 180, '4g', 'standalone', '24_98');
    add('calendar', 'rosterSnapshot', '500ms-1s', 30, '4g', 'standalone', '24_98');
    add('calendar', 'rosterSnapshot', '1-3s', 12, '4g', 'standalone', '24_98');
    // AFTER A RELEASE — the wait, on the version that times it as one. A two-digit count beside a bar
    // built from two figures is the case the row is likeliest to render badly in.
    add('calendar', 'readyUpdate', 'lt500ms', 30, '4g', 'standalone', '24_98');
    add('calendar', 'readyUpdate', '1-3s', 9, '4g', 'standalone', '24_98');
    return out;
}

/** Serve an analytics-client.js whose perf read returns the fixture (the read moved there from
 *  firebase-client.js at v24.64 — and this anchor's loud failure is how that move was caught).
 *  Loud on a missing anchor, for the same reason as the Usage stub: a silent no-op would baseline
 *  the EMPTY card. `lastMonth` defaults to this month's samples; a test of the month switch passes a
 *  different set, because with one fixture for both the switch could show the wrong month unnoticed.
 *  @param {import('@playwright/test').Page} page
 *  @param {{ thisMonth?: Record<string, number>, lastMonth?: Record<string, number> }} [months] */
export function stubPerfReads(page, { thisMonth = perfSamples(), lastMonth = thisMonth } = {}) {
    // Through the one shared route, so it composes with `stubUsageReads` (above: "One served analytics-client.js").
    return patchAnalyticsClient(page, 'perf', '    async function getPerfStats() {', `
    {
        const _w = (month, _s) => ({ month,
            login: summarisePerf(_s, { metric: 'loginTotal' }),
            fcp:   summarisePerf(_s, { metric: 'fcp' }),
            pages: summarisePerf(_s, { metric: 'domReady' }),
            ready: summarisePerf(_s, { metric: 'ready' }),
            samples: _s });
        return { thisMonth: _w('2026-08', ${JSON.stringify(thisMonth)}), lastMonth: _w('2026-07', ${JSON.stringify(lastMonth)}) };
    }`);
}

/** The Usage card's data as `getUsageStats` returns it — a populated month. */
export function usageStats(overrides = {}) {
    return {
        month: '2026-11', prevMonth: '2026-10',
        pageCounts: [{ page: 'calendar', count: 1284 }, { page: 'paycalc', count: 412 }, { page: 'huddle', count: 341 }],
        prevPageCounts: [{ page: 'calendar', count: 1100 }, { page: 'huddle', count: 290 }],
        accountsThisMonth: 31, accountsLast30: 34,
        monthsHistory: { '2026-10': 29, '2026-11': 31 },
        ...overrides,
    };
}

/**
 * Serve the Usage card's two reads with fixed data: `getUsageStats` (analytics-client.js) and
 * `getSignInStats` (firebase-client.js). LOUD on a missing anchor, as `stubPerfReads` is: a silent
 * no-op would render the empty card and every assertion after it would be about nothing.
 * `holdSignIn` keeps the sign-in read pending until the page calls `window.__landSignIn()`, so a test
 * can look at the card while that section is still loading.
 * @param {import('@playwright/test').Page} page
 * @param {{ usage?: any, signIn?: any, holdSignIn?: boolean }} [o]
 */
export async function stubUsageReads(page, { usage = usageStats(), signIn = { last30: 28, last7: 19, total: 41, neverSignedIn: 5, active7: 24, active30: 33, notifDevices: 22, notifApple: 9 }, holdSignIn = false } = {}) {
    /** @param {string} file @param {string} anchor @param {string} inject */
    const patch = (file, anchor, inject) => page.route(`**/${file}`, async route => {
        const res = await route.fetch();
        const src = await res.text();
        if (!src.includes(anchor)) throw new Error(`usage fixture anchor no longer matches — "${anchor}" in ${file}. `
            + 'Update it, or the card silently renders empty.');
        await route.fulfill({ response: res, body: src.replace(anchor, anchor + inject), contentType: 'text/javascript' });
    });
    // analytics-client.js through the one shared route, so it composes with `stubPerfReads`; firebase-client.js
    // is this stub's alone.
    await patchAnalyticsClient(page, 'usage', '    async function getUsageStats() {', ` return ${JSON.stringify(usage)};`);
    await patch('firebase-client.js', 'export async function getSignInStats() {', holdSignIn
        ? ` return new Promise(r => { window.__landSignIn = () => r(${JSON.stringify(signIn)}); });`
        : ` return ${JSON.stringify(signIn)};`);
}

/**
 * THE PROJECTS WITH A REAL COARSE POINTER — re-exported so every spec keeps importing it from here.
 *
 * The list itself moved to `e2e/touch-projects.js`, which imports NOTHING, because the static suite
 * that checks it (`touch-gate-parity.test.mjs`) runs with no `node_modules` and this file imports
 * `@playwright/test`. That header has the argument; do not move the value back.
 */
// NOTE the import-then-export pair. A bare `export { TOUCH_PROJECTS } from './touch-projects.js'`
// re-exports the name WITHOUT binding it in this module's scope, so `isTouchProject` below would
// throw a ReferenceError the first time a spec called it — and every touch-gated test calls it.
import { TOUCH_PROJECTS } from './touch-projects.js';
export { TOUCH_PROJECTS };

/**
 * Is this run on a device with a coarse pointer? Pass Playwright's `info`.
 * @param {{project: {name: string}}} info
 */
export const isTouchProject = (info) => TOUCH_PROJECTS.includes(info.project.name);

/**
 * A pop-up OPEN AND STILL, ready to be measured. Its transition starts a frame after it is visible, so "no animation
 * running" alone is also true just before it begins, and the panel is then measured at its opening scale (seen on
 * Safari, 24 Dec 2026).
 * @param {import('@playwright/test').Locator} panel  the overlay's own panel
 */
export async function panelAtRest(panel) {
    await expect.poll(() => panel.evaluate(el => !!el.closest('.lb-overlay.open') && el.getAnimations().length === 0),
        { message: 'the panel has finished opening' }).toBe(true);
}

/**
 * WAIT UNTIL THE PAGE SAYS IT HAS SETTLED, rather than sleeping a fixed time after `goto` (test
 * audit, 7 Nov 2026).
 *
 * The every-page sweeps in pages.spec.js slept 700–1100ms after each load and then skipped anything
 * not yet laid out — so on a slow runner a page measured before its coordinator had run passed with
 * nothing measured, and said nothing. `page.goto` returns at the load event, and that is BEFORE the
 * coordinator has drawn: measured on settings.html, one field on screen at the load event and five
 * once the page marked itself ready. What this waits for instead:
 *
 *  - the `myb-page-ready` mark (perf-reporter.js), which a coordinator stamps once its own content is
 *    on screen;
 *  - the Calendar's sign-in card (`#calLockWhy`, written by calendar-lock-cards.js), its settled state
 *    when nobody is signed in: it never marks itself usable then.
 *
 * Admin marks itself usable a beat BEFORE content a sweep measures, and is waited for too: it draws its week grid when the
 * member's saved changes land (until then it holds the "Loading…" status, which is not a settled state).
 *
 * A page that never settles FAILS here, naming what it was waiting for — the opposite of the sleep,
 * which let it pass. Do not pin `page.clock` in a test that relies on this: Playwright's clock stub
 * suppresses `performance.mark` (measured — see the usable-mark tests in pages.spec.js).
 *
 * @param {import('@playwright/test').Page} page
 */
export async function waitForPageSettled(page) {
    await expect.poll(() => page.evaluate(() => {
        const d = document;
        const ready = performance.getEntriesByName('myb-page-ready').length > 0
            || !!d.querySelector('#calLockWhy:not(:empty)');
        if (!ready) return 'no myb-page-ready mark, no Calendar sign-in card';
        const grid = d.getElementById('weekGrid');
        if (grid && !grid.querySelector('.day-row, .week-empty:not([role="status"])')) return 'Admin: the week grid has not drawn';
        return 'settled';
    }), { message: `${page.url()} never settled`, timeout: 15_000 }).toBe('settled');
}

/**
 * WAIT UNTIL EVERY FIRESTORE READ THE PAGE HAS ASKED FOR HAS ANSWERED (test audit, 7 Nov 2026).
 *
 * The stub counts reads of every kind as they start (`reads`) and as they answer (`readsSettled`,
 * test-fixtures/e2e-firebase-stub.js → `_counted`), and the second moves in a reaction registered before the page's own — so
 * once the two agree, every read has been delivered, and whatever the page did with each answer synchronously or in
 * microtasks has happened. That is the signal a fixed sleep was guessing at.
 *
 * NOTHING ASKED FOR YET IS NOT "ALL ANSWERED": this also waits for at least one read, and for the counts to hold still
 * between two looks. Where a PRESS starts the read, hand the press in as `after`: it may start its read a step later, and
 * only a read asked for since then is the one meant.
 * Never while a read is deliberately held (`docsHeld`) — that one has not answered, by design.
 * @param {import('@playwright/test').Page} page @param {string} [message] @param {{ after?: () => Promise<unknown> }} [opts]
 */
export async function waitForReadsToLand(page, message = 'a Firestore read never answered', { after } = {}) {
    const counts = () => page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return [e.reads || 0, e.readsSettled || 0]; });
    const since = after ? (await counts())[0] : 0;
    await after?.();
    let before = '';
    await expect.poll(async () => {
        const [asked, answered] = await counts();
        const now = `${answered} of ${asked} answered, more than ${since} wanted`, still = now === before;
        before = now;
        return still && asked > since && answered === asked ? 'landed' : now;
    }, { message, intervals: [50] }).toBe('landed');
}

/**
 * FOLLOW ONE ENDPOINT'S ANSWERS INTO THE APP, so a spec can wait until the app has USED an answer
 * instead of sleeping past it (test audit, 7 Nov 2026).
 *
 * `page.waitForResponse` resolves when a response ARRIVES. The app then still has to read the body
 * and act on it, and how long that takes is exactly what a fixed sleep guesses at — "let the minted
 * link land" was 200ms, "give a rebuild time to start" 500ms. This wraps `window.fetch` before any
 * page script runs and counts, per endpoint, two things the page itself does: the calls it makes,
 * and the bodies it has finished reading. A body is counted one TASK after its read resolved, so by
 * the time the count moves, everything the app does with that answer synchronously or in microtasks
 * has already happened — a value stored, a decision taken, a re-render or a follow-up call started.
 * Waiting for the count is therefore waiting for the app's own step, however slow the runner.
 *
 * Install it before `goto`; read it with `endpointUse`. `name` is matched against the request url.
 * @param {import('@playwright/test').Page} page @param {string} name
 */
export function trackEndpointUse(page, name) {
    return page.addInitScript((n) => {
        const w = /** @type {any} */ (window);
        w.__endpointUse = w.__endpointUse || {};
        const use = (w.__endpointUse[n] = w.__endpointUse[n] || { calls: 0, bodiesRead: 0 });
        const realFetch = w.fetch.bind(w);
        w.fetch = async (/** @type {any} */ input, /** @type {any} */ init) => {
            const url = typeof input === 'string' ? input : String(input?.url ?? input);
            const mine = url.includes(n);
            if (mine) use.calls++;
            const res = await realFetch(input, init);
            if (!mine) return res;
            for (const m of ['json', 'text']) {
                const read = res[m].bind(res);
                res[m] = () => read().then((/** @type {any} */ v) => { setTimeout(() => { use.bodiesRead++; }, 0); return v; });
            }
            return res;
        };
    }, name);
}

/**
 * How many calls the page has made to `name`, and how many of their bodies it has finished with.
 * @param {import('@playwright/test').Page} page @param {string} name
 * @returns {Promise<{ calls: number, bodiesRead: number }>}
 */
export function endpointUse(page, name) {
    return page.evaluate((n) => (/** @type {any} */ (window).__endpointUse || {})[n] || { calls: 0, bodiesRead: 0 }, name);
}

// LAYOUT PROBES SHARED BY THE PAGE SPECS
// Why text is scaled rather than the viewport narrowed: the comment above the "large text does
// not shave the page" tests in pages.spec.js.
/**
 * Multiply every element's used font size by `k`, as Android's font size does. Every size is READ
 * before any is written (whole-app fix, 10 Nov 2026): reading each one after its parent had been
 * enlarged multiplied inherited text again at every level of nesting — the Staff Guide's reached
 * 48px at "1.3×", New link's 49px at "1.15×". Each element then carries its own size, so a second
 * call (after a re-render, say) multiplies everything already scaled once more.
 * @param {import('@playwright/test').Page} page @param {number} k
 */
export async function scaleText(page, k) {
    await page.evaluate((mult) => {
        const els = /** @type {HTMLElement[]} */ ([...document.querySelectorAll('*')]);
        const sizes = els.map(el => parseFloat(getComputedStyle(el).fontSize));
        els.forEach((el, i) => { if (sizes[i]) el.style.fontSize = (sizes[i] * mult) + 'px'; });
    }, k);
}
/** Container items + cards whose right edge is past the viewport. Content INSIDE a card may
 *  overflow — `.card { overflow: hidden }` contains it, which is the design. What must never
 *  overflow is the card itself, or anything else the container lays out.
 *  @param {import('@playwright/test').Page} page */
export function tooWide(page) {
    return page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        return [...document.querySelectorAll('.container > *, .card')]
            .filter(el => { const r = el.getBoundingClientRect();
                            return r.width > 0 && Math.round(r.right) > vw + 1; })
            .map(el => `${el.tagName}${el.id ? '#' + el.id : ''}.${(typeof el.className === 'string' ? el.className : '').split(' ')[0]}`);
    });
}

/** Words INSIDE a card that a clipping box cuts — what `tooWide` passes by design. Every visible run of text is measured
 *  against the nearest box round it that clips (`overflow: hidden` or `clip`, the card's own included); a run that reaches
 *  past it is cut. Admin's "Pay as Rest Day Working (RDW)" was, at "Pay as Rest Day Working (" with larger text on a
 *  narrow phone (Admin drawing audit, 16 Dec 2026), and no test saw it. Not a cut: text in a box that SCROLLS (it can be
 *  reached), a box that ellipsises (it says "…"), and the screen-reader-only box (1px by design).
 *  @param {import('@playwright/test').Page} page @param {string} [scope] the boxes to search */
export function clippedText(page, scope = '.card') {
    return page.evaluate((sel) => {
        const cut = [];
        for (const root of document.querySelectorAll(sel)) {
            const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            for (let n = walk.nextNode(); n; n = walk.nextNode()) {
                const el = n.parentElement;
                if (!el || !n.textContent?.trim() || getComputedStyle(el).visibility !== 'visible') continue;
                /** @type {Element|null} */ let box = el, clip = null;
                for (; box; box = box === root ? null : box.parentElement) {
                    const cs = getComputedStyle(box);
                    if (cs.textOverflow === 'ellipsis' || /auto|scroll/.test(cs.overflowX)) break;
                    if (/hidden|clip/.test(cs.overflowX)) { clip = box; break; }
                }
                if (!clip) continue;
                const c = clip.getBoundingClientRect();
                if (c.width <= 2) continue;
                const range = document.createRange();
                range.selectNodeContents(n);
                const over = [...range.getClientRects()].some(r => r.width > 0 && (r.right > c.right + 1 || r.left < c.left - 1));
                if (over) cut.push(`${el.tagName}.${String(el.className).split(' ')[0]}: "${n.textContent.trim().slice(0, 40)}"`);
            }
        }
        return cut;
    }, scope);
}

/**
 * Words a reader cannot read, anywhere under `root`: OFF the screen's side, CUT by a box that clips, TIGHT (the line height
 * is under the letters' own height, so two lines print over each other) or OVER another run of words; and an icon BURST out
 * of its tile (every tinted tile was a fixed size until 27 Dec 2026, so at 2× text its emoji hid it). `clippedText` asks
 * one of the four, of cards. Scrolled out of sight is not a fault, nor is a box that ellipsises. Released v30.90 fails six
 * ways at 2× text; nothing had looked (24 Dec 2026).
 * @param {import('@playwright/test').Page} page @param {string} [root] @returns {Promise<string[]>}
 */
export function crowdedText(page, root = 'body') {
    return page.evaluate((sel) => {
        const vw = document.documentElement.clientWidth;
        /** @type {string[]} */ const out = [];
        /** @type {{ l: number, r: number, t: number, b: number, layer: Element|null, scroller: Element|null, say: string, words: string }[]} */ const runs = [];
        const walk = document.createTreeWalker(/** @type {Element} */ (document.querySelector(sel)), NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const el = n.parentElement, words = n.textContent?.trim() ?? '';
            if (!el || !words || /^(SCRIPT|STYLE|OPTION)$/.test(el.tagName) || el.closest('.visually-hidden, [inert]')
                || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
            const range = document.createRange(); range.selectNodeContents(n);
            const boxes = [...range.getClientRects()].filter(r => r.width > 1 && r.height > 1);
            let sideways = false;
            /** @type {Element|null} */ let layer = null, scroller = null, clip = null;
            /** @type {Element|null} */ let b = el;
            for (; b && b !== document.body; b = b.parentElement) {
                const c = getComputedStyle(b);
                if (/auto|scroll/.test(c.overflowX) && b.scrollWidth > b.clientWidth + 1) sideways = true;
                if (!scroller && /auto|scroll/.test(c.overflowY)) scroller = b;
                if (!clip && !sideways && !scroller && /hidden|clip/.test(c.overflowX + c.overflowY)) clip = b;
                if (!layer && /fixed|sticky|absolute/.test(c.position)) layer = b;
            }
            const say = `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} "${words.slice(0, 30)}"`;
            if (/^[\p{Extended_Pictographic}\uFE0F\u200D]+$/u.test(words) && /grid/.test(getComputedStyle(el).display) && getComputedStyle(el).boxShadow !== 'none'
                && boxes.some(r => r.width > el.getBoundingClientRect().width + 1)) out.push(`BURST ${say}`);
            if (clip) {
                const c = clip.getBoundingClientRect(), cs = getComputedStyle(clip);
                if (c.width <= 2 || c.height <= 2) continue;
                if (cs.textOverflow !== 'ellipsis' && boxes.some(r => r.right > c.right + 0.5 || r.left < c.left - 0.5
                    || (cs.webkitLineClamp === 'none' && r.bottom > c.bottom + r.height * 0.35))) out.push(`CUT ${say}`);
            }
            if (!sideways && boxes.some(r => r.right > vw + 1 || r.left < -1)) out.push(`OFF ${say}`);
            const cs = getComputedStyle(el);
            if (parseFloat(cs.lineHeight) < parseFloat(cs.fontSize) * 0.9 && /[a-z0-9]/i.test(words)) out.push(`TIGHT ${say}`);
            // The middle of each line: line boxes may touch where the letters do not.
            for (const r of boxes) runs.push({ l: r.left, r: r.right, t: r.top + r.height * 0.2, b: r.bottom - r.height * 0.2, layer, scroller, say, words });
        }
        runs.forEach((a, i) => { for (const b of runs.slice(i + 1)) {
            if (a.layer === b.layer && a.scroller === b.scroller && a.words !== b.words
                && Math.min(a.r, b.r) - Math.max(a.l, b.l) > 3 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 3) out.push(`OVER ${a.say} and ${b.say}`);
        } });
        return [...new Set(out)];
    }, root);
}

/**
 * Wait out a two-tap control's double-tap minimum, so the next tap is a confirmation (confirm review,
 * Nov 2026). Admin's ✕ deletes and Operations' email Remove ignore a second tap sooner than
 * `TWO_TAP_MIN_MS` after arming, because that is a double tap, not an answer; a test that taps twice
 * at once now reads exactly like a double tap. Real time, which `performance.now()` keeps under
 * `page.clock.setFixedTime` and an installed clock that is not paused.
 * @param {import('@playwright/test').Page} page
 */
export async function pastDoubleTap(page) {
    await page.waitForTimeout(TWO_TAP_MIN_MS + 100);
}

/**
 * Make this page's mirror-gate.js believe it is at the GitHub Pages mirror (the dev server is localhost). Throws if
 * the gate's host test moved, so a renamed check cannot quietly turn every mirror test into a main-address test.
 * @param {import('@playwright/test').Page} page
 */
export async function asMirrorGate(page) {
    await page.route('**/mirror-gate.js', async route => {
        const res = await route.fetch();
        const src = await res.text();
        const host = '/github\\.io$/i.test(loc.hostname)';
        if (!src.includes(host)) throw new Error('mirror-gate.js: the mirror test moved — update asMirrorGate');
        await route.fulfill({ response: res, contentType: 'text/javascript', body: src.replace(host, 'true') });
    });
}

/**
 * Wait for the frame that draws the end of a movement. WebKit calls a transition finished by the CLOCK, before it has drawn
 * the last frame: asked at once, `getAnimations` was empty and a sheet at rest 20px from the foot measured 13, 16 and 18
 * (CI, 28 Dec 2026). A frame brings the page up to date before its callbacks run.
 * @param {import('@playwright/test').Page} page
 */
export const lastFrameDrawn = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(null)))));

/**
 * Wait until an overlay has come to rest: every transition and animation on its `.lb-overlay` and everything inside
 * it has finished, so what is measured next is the panel the reader sees, not a frame of its scale-in. Call it once
 * the overlay is `.open`. POLLED, never a fixed sleep: `createLightbox` adds `.open` in a requestAnimationFrame, which
 * WebKit throttles hard on a page it is not painting, so a loaded runner can start the transition after any sleep you
 * pick. `getAnimations` flushes style, so a transition that has just begun is counted.
 * @param {import('@playwright/test').Locator} inside the overlay, or any element in it
 */
export async function waitForOverlayAtRest(inside) {
    await expect.poll(() => inside.evaluate(el => (el.closest('.lb-overlay') || el).getAnimations({ subtree: true }).length),
        { message: 'the overlay never came to rest' }).toBe(0);
    await lastFrameDrawn(inside.page());
}

/**
 * Press one of the Calendar day panel's buttons once the panel has stopped moving. On a phone it slides up, and a press
 * that starts on a button and ends where the button was is no press at all: nothing opens, and nothing says why (GitHub,
 * 29 Dec 2026).
 * @param {import('@playwright/test').Page} page @param {'Pay'|'Period'|'Leave'|'Absence'|'Team'|'Edit'} which
 */
export async function pressInDayPanel(page, which) {
    await page.locator('#dayDetailLightbox.open').waitFor();
    await waitForOverlayAtRest(page.locator('#dayDetailContent'));
    await page.locator(`#dayDetail${which}Btn`).click();
}

/**
 * Wait until nothing on the PAGE is still moving — every finite animation and transition has finished — so a layout
 * measured next is the one at rest. The page-wide `waitForOverlayAtRest`, for a measure after a click or a restyle that
 * a fixed sleep used to guess the length of (test audit, 21 Dec 2026). An endless animation (a loading shimmer) is left
 * out, or this would wait for ever.
 * @param {import('@playwright/test').Page} page
 */
export async function waitForPageAtRest(page) {
    await lastFrameDrawn(page);   // the page's own placing (a pill beside its title)
    await expect.poll(() => page.evaluate(() => document.getAnimations()
        .filter(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).length),
    { message: 'the page never came to rest' }).toBe(0);
    await lastFrameDrawn(page);
}
/** The same, by its short name. */
export const atRest = waitForPageAtRest;

/**
 * Press a section's ?, opening the section first if it is folded: a folded section is one row, and its ? comes when it
 * opens (SATIN_DESIGN_LANGUAGE.md §6.2). As a reader does it — by the section's own open/close.
 * @param {import('@playwright/test').Page} page @param {string} key the ?'s `data-card`
 */
export async function openCardTips(page, key) {
    const q = page.locator(`.btn-card-tips[data-card="${key}"]`);
    const card = page.locator('.is-folded', { has: q });
    // Which sections are folded is written as the page is dressed: settled once the ? shows, or its card says it is folded.
    await expect(async () => expect(await q.isVisible() || await card.count() > 0).toBe(true)).toPass();
    if (await card.count()) await card.locator('.collapse-chevron').first().click();
    await q.click();
}

// COLOURS AS THEY ARE PAINTED (test audit, gaps closed 22 Dec 2026)
// A computed colour is not always `rgb(r, g, b)`: Chromium hands back `oklch(0.931 0 0)`, `oklab(…)` or `color(srgb …)` for
// anything written that way, and a test that reads the NUMBERS out of that text measures nothing (a hairline set to its
// ground's own lightness once "measured" 2.4:1). Five tests each carried their own canvas and their own contrast sum to
// get round it; they share these two.

/**
 * CSS colours laid one over the next on white paper — the first at the bottom — as the sRGB the screen is given. Through a
 * 1px canvas in the page, so any notation is read as it is DRAWN, and a see-through colour is mixed with what is under it.
 * A colour the browser cannot paint THROWS: a canvas keeps its last colour when handed one it cannot read, which would
 * measure the layer before it and pass.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} layers  computed CSS colours, bottom first (`getComputedStyle(el).backgroundColor`, …)
 * @returns {Promise<number[]>} [r, g, b], each 0–255
 */
export function paintedColour(page, layers) {
    return page.evaluate((colours) => {
        const cx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
        const SENTINEL = '#010203';
        cx.fillStyle = 'white'; cx.fillRect(0, 0, 1, 1);
        for (const colour of colours) {
            cx.fillStyle = SENTINEL; cx.fillStyle = colour;
            if (cx.fillStyle === SENTINEL && !/^\s*(#010203|rgb\(\s*1,?\s*2,?\s*3\s*\))\s*$/i.test(colour)) throw new Error(`paintedColour: not a colour this browser can paint: ${JSON.stringify(colour)}`);
            cx.fillRect(0, 0, 1, 1);
        }
        return [...cx.getImageData(0, 0, 1, 1).data].slice(0, 3);
    }, layers);
}

/**
 * The WCAG contrast ratio (1 to 21) of two colours as painted: each a list of layers for `paintedColour`. A rule drawn ON
 * a ground is `[ground, rule]` against `[ground]`; words on a fill, `[fill, ink]` against `[fill]`.
 * @param {import('@playwright/test').Page} page
 * @param {string[]} one @param {string[]} other
 * @returns {Promise<number>}
 */
export async function paintedContrast(page, one, other) {
    /** Relative luminance, WCAG 2. @param {number[]} rgb */
    const luminance = rgb => {
        const [r, g, b] = rgb.map(v => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [hi, lo] = [luminance(await paintedColour(page, one)), luminance(await paintedColour(page, other))].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
}

/**
 * Put every notice card of a page into it, closed, for a test that looks at the cards themselves: each is built only when it
 * opens (notice-card.js), and its dates and its reader are other tests'. The install notice is an iPhone's, its longest.
 * @param {import('@playwright/test').Page} page @param {string} file  the page's file: only three have notices
 */
export function mountNotices(page, file) {
    return page.evaluate(async name => {
        /** @type {Record<string, string[]>} */
        const LISTS = { 'index.html': ['calendar-notice-list.js', 'CALENDAR_NOTICES'], 'admin.html': ['admin-notice.js', 'LEAVE_NOTICE'], 'paycalc.html': ['paycalc-notice.js', 'PREMIUM_NOTICE'] };
        if (!LISTS[name]) return;
        const [module, list] = LISTS[name];
        // The browser's own address for each, which the type checker cannot follow.
        const load = (/** @type {string} */ file) => import(`/${file}`);
        const { mountNoticeCard } = await load('notice-card.js'), { installNoticeFor } = await load('install-notice.js');
        for (const n of [(await load(module))[list]].flat()) mountNoticeCard(n.words.length ? n : { ...n, ...installNoticeFor(n, { how: 'ios', pay: true, old: null }) });
    }, file);
}

/**
 * Does this button wear the QUIET act's tint (7% navy), as computed on the page it is on?
 * @param {import('@playwright/test').Locator} button
 */
export async function wearsQuietTint(button) {
    await button.page().mouse.move(0, 0);   // just pressed, it is still hovered
    return button.evaluate(el => {
        const want = document.createElement('i');
        want.style.backgroundColor = 'color-mix(in oklab, var(--primary-blue) 7%, white)';
        document.body.append(want);
        const same = getComputedStyle(el).backgroundColor === getComputedStyle(want).backgroundColor;
        want.remove();
        return same;
    });
}

/**
 * Let `ms` pass ON THE PAGE'S OWN CLOCK, for a wait that proves an ABSENCE and so has nothing to wait for (test audit,
 * 22 Dec 2026). A sleep counted out in the test says nothing about the page: on a starved machine the page may not
 * have run its own timers yet, and "nothing happened" is then true of any code. A timer set in the page fires after
 * every timer the page had already set for sooner, however slow the machine is. Not under `page.clock.install`, whose
 * timers run only when the test moves them: use `runFor` there.
 * @param {import('@playwright/test').Page} page @param {number} ms
 */
export const pageTimePasses = (page, ms) => page.evaluate((n) => new Promise(resolve => setTimeout(resolve, n)), ms);

/** The names of every App Speed sample the page has written so far. @param {import('@playwright/test').Page} page @returns {Promise<string[]>} */
export const perfKeys = (page) => page.evaluate(() => (/** @type {any} */ (window).__E2E?.setWrites || [])
    .filter((/** @type {any} */ w) => String(w.path || '').includes('perf_'))
    .flatMap((/** @type {any} */ w) => Object.keys(w.data?.samples || {})));

/**
 * Go to a month through the month chooser, as a thumb does: the heading, the year's arrows, the month.
 * @param {import('@playwright/test').Page} page @param {string} month e.g. 'March' @param {number} year
 */
export async function jumpToMonth(page, month, year) {
    await page.locator('.month-year').first().click();
    const on = page.locator('#monthJumpYear');
    await expect(on).not.toHaveText('');
    for (let y = Number(await on.textContent()); y !== year; y += Math.sign(year - y)) await page.locator(y < year ? '#monthJumpNext' : '#monthJumpPrev').click();
    await page.locator('#monthJumpGrid').getByRole('button', { name: `${month} ${year}` }).click();
    await expect(page.locator('#monthJumpOverlay')).toBeHidden();
}
