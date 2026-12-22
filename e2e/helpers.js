// @ts-check
// Shared helpers for the Playwright specs. Extracted from smoke.spec.js when it was split
// into per-area files (v17.46) so every spec draws from one source. Imported by
// the calendar-*, paycalc-* and admin-* specs (each set split by feature on 25 Nov 2026), auth.spec.js,
// pages.spec.js, responsive.spec.js, and the other per-page specs split out of pages.spec.js (links,
// operations, settings, guides).

import { expect } from '@playwright/test';
import { ROTATING_LINES } from '../link-designer-design.js';
import { shouldReport } from '../client-errors.js';
import { TWO_TAP_MIN_MS } from '../two-tap.js';
// The default password from the app's own rule, so a copy here cannot drift from it (short surnames are padded).
import { surnamePassword } from '../auth-identity.js';
import { CALENDAR_NOTICE_FLAGS, NOTICE_FLAGS } from './notice-flags.js';
import { clickOnce } from './click-once.js';

export { CALENDAR_NOTICE_FLAGS, NOTICE_FLAGS };

// Collect uncaught JS exceptions on a page. Firebase network/auth errors are
// filtered out — they're expected when running against localhost with no valid
// referrer, and the app handles them gracefully with no visible effect.
/** @param {import('@playwright/test').Page} page @returns {string[]} */
export function collectFatalErrors(page) {
    /** @type {string[]} */
    const errors = [];
    page.on('pageerror', err => {
        const msg = err.message || '';
        if (
            msg.includes('FirebaseError') ||
            msg.includes('auth/') ||
            msg.toLowerCase().includes('network request failed') ||
            msg.toLowerCase().includes('failed to fetch')
        ) return;
        // WHAT THE APP'S OWN ERROR LOG IGNORES, THIS IGNORES TOO (3 Nov 2026, Playwright 1.63). Chromium
        // 153 rejects the declarative page-to-page view transition (`@view-transition` in shared.css)
        // when a test navigates mid-transition — "Transition was aborted because of invalid state" —
        // which Android Chrome 152 already did on real phones; Chromium 141 never did under test.
        // client-errors.js keeps exactly that out of the Error Log, with the reasoning, so this asks
        // the same rule rather than restating it. Called with the message alone, it drops only
        // browser noise (that, "Script error.", ResizeObserver loops, a service-worker update that
        // failed on a network blip): any error the app would log still fails the test.
        if (!shouldReport(msg.trim(), '', 'localhost')) return;
        errors.push(msg);
    });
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
export function seedSession(page, name = 'G. Miller') {
    return page.addInitScript(([n, flags]) => {
        localStorage.setItem('myb_admin_session', JSON.stringify({
            name: n,
            ver: 2,
            expiry: Date.now() + 90 * 24 * 60 * 60 * 1000,   // arbitrary future — NOT SESSION_MS
        }));
        for (const k of flags) localStorage.setItem(k, '1');
    }, /** @type {[string, string[]]} */ ([name, [...NOTICE_FLAGS]]));
}

/**
 * Undo the seeders' suppression, for a spec whose subject is which notices open at all (the
 * audience gate). Call it AFTER the seeders, because later init scripts run last.
 *
 * PASS THE ONE KEY YOU MEAN whenever more than one notice is live. Only one can be on screen at a
 * time: whichever reaches `openNoticeIfClear` first wins, the loser stays closed and unflagged, and
 * a spec asserting on the loser fails for a reason that has nothing to do with what it is testing.
 * The default names every Calendar notice, and only one of them can open on such a load: the Year
 * to Date notice and the install notice are wired only once the timetable notice was dismissed on an earlier
 * load, so clearing all three shows the timetable one. A spec about a follower clears its key alone
 * — the seeders have already marked the notices before it done.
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
 * ── WHY THIS EXISTS (v21.27) ────────────────────────────────────────────────────────────────────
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
export function seedSessionOnce(page, name = 'G. Miller') {
    return page.addInitScript(([n, flags]) => {
        if (sessionStorage.getItem('__e2e_session_seeded')) return;
        sessionStorage.setItem('__e2e_session_seeded', '1');
        localStorage.setItem('myb_admin_session', JSON.stringify({
            name: n, ver: 2, expiry: Date.now() + 90 * 24 * 60 * 60 * 1000,
        }));
        for (const k of flags) localStorage.setItem(k, '1');
    }, /** @type {[string, string[]]} */ ([name, [...NOTICE_FLAGS]]));
}

// Seed a chosen calendar member so index.html renders the grid instead of the first-run
// "choose your name" prompt (shown when no visible member is saved and the session, if any, has no visible row).
//
// ALSO MARKS EVERY ONE-TIME NOTICE DONE, as seedSession does — a seeded member is exactly the audience for one.
/** @param {import('@playwright/test').Page} page @param {string} [name] */
export function seedMember(page, name = 'G. Miller') {
    return page.addInitScript(([n, flags]) => {
        localStorage.setItem('myb_roster_selected_member', n);
        for (const k of flags) localStorage.setItem(k, '1');
    }, /** @type {[string, string[]]} */ ([name, [...NOTICE_FLAGS]]));
}

// Select the first real grade, then its first member, and return that member's default
// password (`surnamePassword`, auth-identity.js).
/** @param {import('@playwright/test').Page} page */
export async function pickFirstMemberAndPassword(page) {
    await page.locator('#loginGrade option').nth(1).waitFor({ state: 'attached' });
    await page.locator('#loginGrade').selectOption({ index: 1 });
    await page.locator('#loginName option').nth(1).waitFor({ state: 'attached' });
    // The option was waited for above, and every member option carries its name as its value.
    const name = /** @type {string} */ (await page.locator('#loginName option').nth(1).getAttribute('value'));
    await page.locator('#loginName').selectOption(name);
    return { name, pw: surnamePassword(name) };
}

// Desktop widths exercised by the geometry checks (1024 = the desktop breakpoint edge).
export const DESKTOP_WIDTHS = [1024, 1280, 1440];

// Force every sign-in to fail, then seed a valid local session — the B1 named-session requirement
// (unconditional since the `ENFORCE_NAMED_SESSION` switch was retired v24.34) must then re-prompt.
/** @param {import('@playwright/test').Page} page @param {string} [name] */
export async function armEnforcementWithFailingSignIn(page, name = 'G. Miller') {
    await page.addInitScript(() => { window.__E2E = { failSignIn: true }; });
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


// ── Roster review table ───────────────────────────────────────────────────────────────────────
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
 * becomes a four-file edit. That paid off immediately: the section was collapsed by default at
 * v20.06 and expanded again at v20.09, and because `openReference` only clicks when it finds the
 * section CLOSED, neither change touched a spec. A helper that clicked unconditionally would have
 * closed the section at v20.09 and failed all four.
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
    // On a computer a Satin page's menu is the rail, always open (every card page's since Admin's move, SATIN_ONLY_PLAN.md 2.9).
    // And a drawer already open is not opened again (test audit, 21 Dec 2026): the burger sits under the open drawer's dim,
    // so a second press is intercepted — a second `openGuideLink` with the drawer up failed there, idempotent in name only.
    const burger = page.locator('#navMenuBtn');
    if (await burger.isVisible() && await burger.getAttribute('aria-expanded') !== 'true') await burger.click();
    const toggle = page.locator('#navGuidesToggle');
    if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}

// ── Calendar access: a named member (the staff PIN retired, 23 Nov 2026) ───────────────────────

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
export function seedMemberSession(page, name = 'G. Miller') {
    return page.addInitScript(([n, flags]) => {
        localStorage.setItem('myb_admin_session', JSON.stringify({
            name: n, ver: 2,
            expiry: Date.now() + 90 * 24 * 60 * 60 * 1000,   // arbitrary future — NOT SESSION_MS
        }));
        localStorage.setItem('myb_roster_selected_member', n);
        // Same notice suppression as seedSession, same reason — see the note there.
        for (const k of flags) localStorage.setItem(k, '1');
        window.__E2E = Object.assign(window.__E2E || {}, { authUser: true });
    }, /** @type {[string, string[]]} */ ([name, [...NOTICE_FLAGS]]));
}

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
 * @param {import('@playwright/test').Page} page @param {string} [name]
 */
export function seedCalendarMember(page, name = 'G. Miller') {
    return page.addInitScript(([n, flags]) => {
        localStorage.setItem('myb_admin_session', JSON.stringify({
            name: n, ver: 2,
            expiry: Date.now() + 90 * 24 * 60 * 60 * 1000,   // arbitrary future — NOT SESSION_MS
        }));
        window.__E2E = Object.assign(window.__E2E || {}, { authUser: true });
        // The one-time notices are suppressed as `seedSession` suppresses them (the same keys, and the
        // reason is there) — but ONCE PER TAB, not on every load. A signed-in member is exactly who the
        // notices are FOR, so a spec whose subject is the notices' order across reloads runs on this
        // seed too: it clears the flags once (a later init script, behind a sentinel of its own), and a
        // re-seed on each reload would answer for the member every notice it was waiting for.
        try {
            if (sessionStorage.getItem('__e2e_member_flags_seeded')) return;
            sessionStorage.setItem('__e2e_member_flags_seeded', '1');
        } catch (_) { /* private mode: seed every load, as seedSession does */ }
        for (const k of flags) localStorage.setItem(k, '1');
    }, /** @type {[string, string[]]} */ ([name, [...NOTICE_FLAGS]]));
}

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
 * Seed the generator's target table with one that pays the CONTRACTED WEEK exactly.
 *
 * Needed since v20.98, when the generator began refusing targets that cannot pay 35h a week
 * ex-Sunday. The roster seed cannot: today's duties pay 16 working lines, and the December 2026
 * rotation has 19 — which is the whole point of the rule, and it is asserted directly in
 * `link-designer-contract.test.mjs`. So every spec that presses Generate has to bring work with it.
 *
 * ⚠️ IT SEEDS ONE KEY PER DESIGN ID, not just the unsaved one. The coordinator reads
 * `myb_links_gen_<activeDesignId>` and falls back to `myb_links_gen_unsaved` only while no design
 * is active — so a spec whose fixture seeds designs (`d1`, `d2`, which most links specs do) was
 * reading a key this helper had never written, and pressed Generate against the roster seed exactly
 * as before. It failed in the FULL suite and passed in every targeted run I checked it with, which
 * is the shape of a fixture that is silently doing nothing.
 *
 * The arithmetic, so a future edit can keep it true: 19 working lines x 35h = 39,900 minutes.
 *   06:20-14:20 (480m) x (5x6 + 4) = 16,320
 *   11:00-19:30 (510m) x (5x3 + 3) =  9,180
 *   15:25-23:25 (480m) x (5x6 + 0) = 14,400
 *                                   -------
 *                                    39,900
 * Three shift times rather than one, because the specs that use this are about line ORDER and the
 * analysis panels — both of which are uninteresting on a design where every line works the same
 * duty. `myb_links_gen_unsaved` is the key the coordinator reads before a design is active.
 *
 * FEWER SPARE WEEKS MEANS MORE WORK, and the table has to grow with it: the gate is per WORKING
 * line, so the three slots above stop paying the moment a caller asks for `spareLines` below the
 * default. A fourth slot tops it up at exactly one contracted week per extra working line — one
 * weekday count of a 7-hour turn is 5 x 420 = 2,100 minutes = 35h — so the caller gets a table that
 * still pays the contract exactly, whatever shape they asked for. More spare weeks than the default
 * needs no adjustment: over the contract is allowed (see `link-designer-contract.test.mjs`).
 * @param {import('@playwright/test').Page} page
 * @param {{ spareLines?: number, designIds?: string[] }} [opts]
 */
export function seedContractTargets(page, { spareLines = 5, designIds = ['unsaved', 'd1', 'd2'] } = {}) {
    return page.addInitScript(([spare, ids, lines]) => {
        const slots = [
            { time: '06:20-14:20', weekday: 6, sat: 4, sun: 0 },
            { time: '11:00-19:30', weekday: 3, sat: 3, sun: 0 },
            { time: '15:25-23:25', weekday: 6, sat: 0, sun: 0 },
        ];
        // The three rows pay 19 working lines exactly; each 07:00-14:00 weekday adds one more.
        // `lines` is ROTATING_LINES, passed in (an init script cannot import), so the table keeps
        // paying the contract whatever the link's length — it was a literal 24 until v24.47.
        const extraLines = (lines - spare) - 19;
        if (extraLines > 0) slots.push({ time: '07:00-14:00', weekday: extraLines, sat: 0, sun: 0 });
        const targets = JSON.stringify({ slots, spareLines: spare });
        for (const id of ids) localStorage.setItem('myb_links_gen_' + id, targets);
    }, /** @type {[number, string[], number]} */ ([spareLines, designIds, ROTATING_LINES]));
}

/**
 * Click something WebKit reports as "outside of the viewport".
 *
 * Playwright auto-scrolls before every click, but inside the Link Designer grid's sticky bars and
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
    // Five seconds is far beyond a click that is going to succeed, so a real regression — a chip
    // genuinely covered by an overlay — still fails here rather than passing quietly, just quickly.
    // What the fallback CANNOT see is hit-testing: an element that is present and wired but visually
    // obscured will be clicked anyway. That is an accepted trade for this helper specifically, whose
    // call sites assert on what an edit DOES (totals move, cells repaint, a day saves) and never on
    // whether a control is reachable. Do not reach for it in a test whose subject IS reachability.
    //
    // AND EXACTLY ONE CLICK: a timed-out `click()` can already have clicked (CI WebKit, 18 Dec 2026), and a
    // second, in-page click undoes a TOGGLE. `clickOnce` falls back only when no click reached the page.
    await clickOnce(locator);
}

/**
 * Click a confirm/prompt dialog's action button once the dialog has stopped moving.
 *
 * ── WHY THIS EXISTS (v21.88) ────────────────────────────────────────────────────────────────────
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
 * @returns {Promise<boolean>} whether a dialog was found and clicked (always true unless `optional`)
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
        if (!el) return false;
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

// ── One served analytics-client.js, however many stubs patch it (16 Dec 2026) ─────────────────────
//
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

// ── App Speed fixture ───────────────────────────────────────────────────────────────────────────
//
// Shared for the same reason `openRosterReview` is: the surface only exists once real analytics have
// arrived, so BOTH the opt-in visual baseline and the CI truncation guard need the same seed, and
// two copies of it would drift into testing two different cards. The shape is deliberately UNEVEN —
// a fast Calendar, a slow paycalc, a thin page, a page that reports no "Usable" — because a uniform
// fixture makes every bar the same width and locks in a picture that cannot show a layout fault.
//
// Trimmed with the card (App Speed review, Oct 2026): the retired blocks' metrics are gone, and what
// is seeded is what "A closer look" reads — the stored copy, the wait after a release, and Usable by
// app version and by how it was opened. Versions sit on BOTH sides of the measurement change, so the
// card's two-ways-of-timing note and the version split's own note both render.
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
 * THE DESIGN MASTHEAD (v23.30; the picker became a sheet at v23.32 — link-designer-design-header.js). Two
 * sheets hang off it: the PICKER, opened by the heading face, and the ··· More sheet holding every
 * verb but Save. So "how many designs" is the picker's row count, "which is open" is the face, and
 * Delete/Duplicate/Import/Compare/Recently deleted are reached by opening More first. Both sheets
 * close themselves and run their action once the close has LANDED — one action per opening, so a
 * second tap during the fade runs nothing; every caller's next `expect` auto-waits, so no sleep is
 * needed here.
 *
 * The rows exist in the DOM whether or not the picker is open (the list is built on render, not on
 * open), so a COUNT needs no click — same as the <select>'s options before it. A CLICK does.
 * @param {import('@playwright/test').Page} page
 */
// SAVED designs only — the built-in proposals (v24.47) sit in their own group and are counted by
// `proposalOptions`, so every existing count of a seeded collection still means what it says.
export function designOptions(page) { return page.locator('#designPickList .picker-group:not(.picker-group--proposals) .picker-opt[data-id]'); }
/** The built-in shortlist's rows in the picker. @param {import('@playwright/test').Page} page */
export function proposalOptions(page) { return page.locator('#designPickList .picker-group--proposals .picker-opt[data-id]'); }
/** @param {import('@playwright/test').Page} page */
export function activeDesignName(page) { return page.locator('#designFaceName'); }
/** @param {import('@playwright/test').Page} page */
export async function openDesignSheet(page) {
    await page.locator('#designMoreBtn').click();
    await expect(page.locator('#designMoreLb.visible')).toBeVisible();
}
/** Open the sheet and press one of its rows (by id). @param {import('@playwright/test').Page} page @param {string} id */
export async function sheetAction(page, id) {
    await openDesignSheet(page);
    await page.locator(`#${id}`).click();
    // The row closes the sheet and runs its action once that close has landed (one action per
    // opening). `clickDialogConfirm` treats "no dialog yet" as "no dialog", so wait here for the sheet
    // to go and for whatever the action opens to arrive; an action that opens nothing (Compare)
    // simply lets the short wait lapse.
    await expect(page.locator('#designMoreLb.visible')).toHaveCount(0);
    await page.locator('.dialog-overlay, .lb-overlay.visible').first()
        .waitFor({ state: 'attached', timeout: 1500 }).catch(() => {});
}
/** @param {import('@playwright/test').Page} page */
export async function openDesignPicker(page) {
    await page.locator('#designPickerBtn').click();
    await expect(page.locator('#designPickerLb.visible')).toBeVisible();
}
/** Switch to the design whose name contains `name`, by pressing its row. Drives the REAL control —
 *  open the sheet, tap the row — rather than dispatching an event at it, so a picker that renders
 *  its rows unreachably still fails here. @param {import('@playwright/test').Page} page @param {string} name */
export async function switchToDesign(page, name) {
    await openDesignPicker(page);
    await designOptions(page).filter({ hasText: name }).first().click();
    await expect(page.locator('#designPickerLb.visible')).toHaveCount(0);
    // It does NOT assert the switch happened. Picking a row asks the coordinator to switch, and the
    // coordinator may refuse — the unsaved-changes confirm is a test in its own right, and asserting
    // the outcome here made that test fail on the helper's line instead of its own.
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
 *    on screen — every app page in this harness but the Calendar;
 *  - the CALENDAR, which this harness gives no Firebase identity, so it never marks itself usable: it
 *    asks to be signed in again, and that card (`#calLockWhy`, written by calendar-lock-cards.js) is
 *    its settled state.
 *
 * Two pages mark themselves usable a beat BEFORE content a sweep measures, and are waited for too:
 * Link Designer stamps the mark at auth-ready and loads its designs after (the masthead's name is written
 * only once they have arrived — empty until then), and Admin draws its week grid when the member's
 * saved changes land (until then it holds the "Loading…" status, which is not a settled state).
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
        const face = d.getElementById('designFaceName');
        if (face && !(face.textContent || '').trim()) return 'Link Designer: the designs have not loaded';
        const grid = d.getElementById('weekGrid');
        if (grid && !grid.querySelector('.day-row, .week-empty:not([role="status"])')) return 'Admin: the week grid has not drawn';
        return 'settled';
    }), { message: `${page.url()} never settled`, timeout: 15_000 }).toBe('settled');
}

/**
 * WAIT UNTIL EVERY FIRESTORE READ STARTED SO FAR HAS ANSWERED (test audit, 7 Nov 2026).
 *
 * The stub counts reads as they start (`docReads`) and as they answer (`docReadsSettled`,
 * test-fixtures/e2e-firebase-stub.js → `getDocs`), and the second moves in a reaction registered before the page's own — so once
 * the two agree, every collection read the page has asked for has been delivered, and whatever the
 * page did with each answer synchronously or in microtasks has happened. That is the signal a fixed
 * sleep was guessing at in "let the first load land" and "let the slow read come back".
 *
 * Only where the spec MUTATES `window.__E2E` rather than replacing it (the stub's `getDocs` says why), and
 * never while a read is deliberately held (`docsHeld`) — that one has not answered, by design.
 * @param {import('@playwright/test').Page} page @param {string} [message]
 */
export async function waitForReadsToLand(page, message = 'a Firestore read never answered') {
    await expect.poll(() => page.evaluate(() => {
        const e = /** @type {any} */ (window).__E2E || {};
        return (e.docReadsSettled || 0) >= (e.docReads || 0);
    }), { message }).toBe(true);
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

// ── LAYOUT PROBES SHARED BY THE PAGE SPECS (moved from pages.spec.js, 3 Nov 2026) ─────────────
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
}

/**
 * Wait until nothing on the PAGE is still moving — every finite animation and transition has finished — so a layout
 * measured next is the one at rest. The page-wide `waitForOverlayAtRest`, for a measure after a click or a restyle that
 * a fixed sleep used to guess the length of (test audit, 21 Dec 2026). An endless animation (a loading shimmer) is left
 * out, or this would wait for ever.
 * @param {import('@playwright/test').Page} page
 */
export async function waitForPageAtRest(page) {
    await expect.poll(() => page.evaluate(() => document.getAnimations()
        .filter(a => a.playState === 'running' && a.effect?.getComputedTiming().endTime !== Infinity).length),
    { message: 'the page never came to rest' }).toBe(0);
}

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

// ── COLOURS AS THEY ARE PAINTED (test audit, gaps closed 22 Dec 2026) ───────────────────────────────────────────────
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

/** At rest: two frames for the page's own placing (a pill beside its title), then every finite animation and transition
 *  ended. Not a fixed wait "for Satin's class": every page carries its classes in its markup since Part 2.
 *  @param {import('@playwright/test').Page} page */
export const atRest = async page => {
    await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity));
};
