/**
 * admin-leave-booking.spec.js — Admin (admin.html): booking leave and absence — the AL banner, the
 * leave year, the leave picker, the preview and the over-allowance question.
 *
 * What more than one admin-*.spec.js file needs is in admin-helpers.js; the tests that span pages, and the shared
 * drawer, dialogs and sheets, stay in pages.spec.js.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { openCardTips, collectFatalErrors, seedSession, seedMember, chooseType, clickInView, seedMemberSession, isTouchProject, waitForReadsToLand, pastDoubleTap, scaleText } from './helpers.js';
import { isRestShift } from '../override-utils.js';
import { teamMembers, getBaseShift, CONFIG } from '../roster-data.js';
import { fmtPeriodDate } from '../admin-period-dates.js';
import { inventedCea, serveInventedMember, openAdminOnThisWeek, LEAVE_LIST_DAY, deskAdmin, unfoldBulkBar, drawerAsDialog } from './admin-helpers.js';

// ── THE AL COUNT ACTUALLY SEES THE OVERRIDES (v21.84) ───────────────────────────────────────────
// The behavioural half of the wiring audit's AL finding. Handing `countedAlDates`/`alPosition` an empty override map
// left 57 unit tests and 8 admin e2es green while a member's entitlement read as untouched — the rules right, the
// answer on screen wrong.
// The banner is the target: it is the number a manager reads before booking, and it runs `alPosition` — a THIRD call
// site of this family, which the static call-site guard in al-entitlement.test.mjs does not cover (that one pins
// `countedAlDates`).
// The contrast is drawn INSIDE the test — the same page loaded with and without the AL on record — because an
// absolute figure proves nothing: a member with no leave booked and a member whose leave is invisible both read zero.
test('admin: the AL banner counts leave that is already on record', async ({ page }) => {
    const AL_DATES = [];
    for (let d = 1; d <= 28; d++) AL_DATES.push(`2026-06-${String(d).padStart(2, '0')}`);

    /**
     * Select the member the leave belongs to, then read the four banner figures. The selection is load-bearing: the
     * Annual Leave card opens on the FIRST roster member, not whoever is signed in, and the override read is filtered
     * by that name — so a test that seeds one member's leave and reads another's banner watches a correct zero and
     * proves nothing.
     */
    const readBanner = async () => {
        await page.locator('#fieldMember').selectOption('G. Miller');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await page.locator('#alToggleHeader').click();
        await expect(page.locator('#alBanner')).toBeVisible();
        return page.evaluate(() => ({
            taken:       Number(document.getElementById('alBannerTaken')?.textContent),
            booked:      Number(document.getElementById('alBannerBooked')?.textContent),
            remaining:   Number(document.getElementById('alBannerRemaining')?.textContent),
            entitlement: Number(document.getElementById('alBannerEntitlement')?.textContent),
        }));
    };

    // 1. NOTHING on record — the baseline this test is a contrast against.
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const clear = await readBanner();
    expect(clear.entitlement, 'a CEA has an entitlement to spend').toBeGreaterThan(0);
    expect(clear.taken, 'no leave on record means none taken').toBe(0);
    expect(clear.remaining).toBe(clear.entitlement);

    // 2. The SAME member, with June's leave on record.
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((date, i) => ({
            id: `al-${i}`, memberName: 'G. Miller', date,
            type: 'annual_leave', value: 'AL', note: '', source: 'manual',
        }));
    }, AL_DATES);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    const booked = await readBanner();

    // June is in the past at the pinned date, so it lands in TAKEN rather than BOOKED.
    expect(booked.taken, 'the leave on record must reach the figure the manager reads').toBeGreaterThan(0);
    expect(booked.taken).toBeLessThanOrEqual(AL_DATES.length);
    expect(booked.entitlement).toBe(clear.entitlement);
    // The four figures have to describe one position, not three independent reads of it.
    expect(booked.remaining, 'remaining must account for what is taken and booked')
        .toBe(booked.entitlement - booked.taken - booked.booked);
});

// ── WHICH YEAR'S ALLOWANCE (v25.18) ─────────────────────────────────────────────────────────────
// A January leave day may come out of the previous year's allowance (owner, 3 Nov 2026 —
// leave-year.js). The choice is switched on (`LEAVE_YEAR_CHOICE`), and the test seam pins it on here, so
// the test does not depend on that switch. The rule and the markup are unit-tested; this proves the WIRING — that a tap reaches the save with the
// right year, and that the figures the panel and the banner read move together. The member is invented, on week 3
// of the main line, whose dates these were chosen against; the save is made by the signed-in admin (`changedBy`).
const YEAR_MEMBER = inventedCea(3);
test('admin: a January leave day can be moved to last year\'s allowance', async ({ page }) => {
    const DAY = '2027-01-05';                        // a worked Tuesday on this line
    const REC = { memberName: 'Q. Example', date: DAY, type: 'annual_leave', value: 'AL', note: '', source: 'manual' };
    await serveInventedMember(page, YEAR_MEMBER);
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((rec) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.leaveYearChoice = true;
        w.__E2E.authUser = true;          // a write needs the signed-in Firebase user, as every save test here
        w.__E2E.docs = [{ id: 'm_2027-01-05_Q.%20Example', ...rec }];
    }, REC);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(YEAR_MEMBER.name);
    await page.locator('#alToggleHeader').click();

    const panel = page.locator('#alLeaveYear');
    await expect(panel).toBeVisible();
    const figures = panel.locator('.ly-figures');
    await expect(figures).toHaveText('2026: 32 days left · 2027: 31 days left');
    const y2026 = panel.locator(`.leaveyear-opt[data-date="${DAY}"][data-year="2026"]`);
    const y2027 = panel.locator(`.leaveyear-opt[data-date="${DAY}"][data-year="2027"]`);
    await expect(y2027).toHaveAttribute('aria-pressed', 'true');

    // The save checks the day and writes it in ONE transaction (v25.89), which reads the seeded rows.
    await y2026.click();
    await expect(y2026).toHaveAttribute('aria-pressed', 'true');
    await expect(figures).toHaveText('2026: 31 days left · 2027: 32 days left');
    await expect(page.locator('#alLeaveYearFeedback')).toContainText('now comes out of 2026’s allowance');
    // The panel is redrawn twice around the save; the keyboard's place is the year just chosen (21 Nov 2026).
    await expect(y2026, 'focus is not dropped to the page when the panel redraws').toBeFocused();
    const moved = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.at(-1).data);
    // FOR THE INVENTED MEMBER, BY THE ADMIN: the move's `changedBy` is admin-app.js's signed-in name, not the member on screen.
    expect(moved).toMatchObject({ memberName: YEAR_MEMBER.name, date: DAY, type: 'annual_leave', value: 'AL', leaveYear: 2026, source: 'manual', changedBy: 'G. Miller' });

});

// ONE WRITE AT A TIME (Admin audit, 27 Dec 2026): a move between years and a booking, each checked while the other was still
// sending, together took a year past its allowance with nothing asked. The booking is held; the move waits its turn.
test('admin: a January day is not moved while a booking is still saving', async ({ page }) => {
    const REC = { memberName: 'Q. Example', date: '2027-01-05', type: 'annual_leave', value: 'AL', note: '', source: 'manual' };
    await serveInventedMember(page, YEAR_MEMBER);
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((rec) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...w.__E2E, leaveYearChoice: true, authUser: true, holdCommits: true, docs: [{ id: 'm_2027-01-05_Q.%20Example', ...rec }] };
    }, REC);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(YEAR_MEMBER.name);
    await page.locator('#alToggleHeader').click();
    const last = page.locator('.leaveyear-opt[data-date="2027-01-05"][data-year="2026"]');
    await expect(last).toBeVisible();
    await page.evaluate(() => {
        for (const [id, v] of [['alFrom', '2026-11-10'], ['alTo', '2026-11-10']]) {
            const el = /** @type {HTMLInputElement} */ (document.getElementById(id)); el.value = v; el.dispatchEvent(new Event('change'));
        }
    });
    await page.locator('#alSaveBtn').click();
    await expect(page.locator('#alSaveBtn')).toHaveText('Saving…');
    await last.click();
    await expect(page.locator('#alLeaveYearFeedback')).toContainText('Another change is still saving — try again when it has finished.');
    await expect(last).toHaveAttribute('aria-pressed', 'false');
    // …and the other way round: the booking lands, the move is sent and held, and a second booking waits for it.
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#alFeedback')).toContainText('Recorded 1 day');
    await last.click();
    await page.evaluate(() => {
        for (const [id, v] of [['alFrom', '2026-11-11'], ['alTo', '2026-11-11']]) {
            const el = /** @type {HTMLInputElement} */ (document.getElementById(id)); el.value = v; el.dispatchEvent(new Event('change'));
        }
    });
    await page.locator('#alSaveBtn').click();
    await expect(page.locator('#alFeedback')).toContainText('Another change is still saving — try again when it has finished.');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(last).toHaveAttribute('aria-pressed', 'true');
});

// January 2026 joined the choice at v26.18 (owner, 15 Nov 2026): its days can come out of 2025's
// allowance until the panel lets January 2026 go, at the end of 2026. The years are unit-tested in
// leave-year.test.mjs; this drives the real panel and save for the new January, so a copy of the
// start year anywhere between the two would fail here.
test('admin: a January 2026 leave day can be moved to 2025\'s allowance', async ({ page }) => {
    const DAY = '2026-01-05';                        // a worked Monday on this line
    const REC = { memberName: 'Q. Example', date: DAY, type: 'annual_leave', value: 'AL', note: '', source: 'manual' };
    await serveInventedMember(page, YEAR_MEMBER);
    await page.clock.setFixedTime(new Date('2026-11-15T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((rec) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.leaveYearChoice = true;
        w.__E2E.authUser = true;
        w.__E2E.docs = [{ id: 'm_2026-01-05_Q.%20Example', ...rec }];
    }, REC);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(YEAR_MEMBER.name);
    await page.locator('#alToggleHeader').click();

    const panel = page.locator('#alLeaveYear');
    await expect(panel).toBeVisible();
    const figures = panel.locator('.ly-figures');
    await expect(figures).toHaveText('2025: 32 days left · 2026: 31 days left');
    const y2025 = panel.locator(`.leaveyear-opt[data-date="${DAY}"][data-year="2025"]`);
    await expect(panel.locator(`.leaveyear-opt[data-date="${DAY}"][data-year="2026"]`)).toHaveAttribute('aria-pressed', 'true');

    await y2025.click();
    await expect(y2025).toHaveAttribute('aria-pressed', 'true');
    await expect(figures).toHaveText('2025: 31 days left · 2026: 32 days left');
    await expect(page.locator('#alLeaveYearFeedback')).toContainText('now comes out of 2025’s allowance');
    const moved = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.at(-1).data);
    expect(moved).toMatchObject({ memberName: YEAR_MEMBER.name, date: DAY, type: 'annual_leave', value: 'AL', leaveYear: 2025, source: 'manual', changedBy: 'G. Miller' });
});

// The way back, from a fresh load of a day already moved — the stub's transaction does not write its
// sets back into the seeded rows, so a second save on the same page would find the server still
// holding the first state and (rightly, as far as it can tell) refuse. The stale-page refusal,
// including the colleague who saves in the middle of the move, is unit-tested.
test('admin: a moved January day moves forward again, recorded as nothing', async ({ page }) => {
    const MOVED = { memberName: 'Q. Example', date: '2027-01-05', type: 'annual_leave', value: 'AL', note: '',
        source: 'manual', leaveYear: 2026 };
    await serveInventedMember(page, YEAR_MEMBER);
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((rec) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.leaveYearChoice = true;
        w.__E2E.authUser = true;
        w.__E2E.docs = [{ id: 'm_2027-01-05_Q.%20Example', ...rec }];
    }, MOVED);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(YEAR_MEMBER.name);
    await page.locator('#alToggleHeader').click();
    const panel = page.locator('#alLeaveYear');
    await expect(panel.locator('.ly-figures')).toHaveText('2026: 31 days left · 2027: 32 days left');
    const y2027 = panel.locator('.leaveyear-opt[data-date="2027-01-05"][data-year="2027"]');
    await y2027.click();
    await expect(y2027).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('.ly-figures')).toHaveText('2026: 32 days left · 2027: 31 days left');
    const back = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.at(-1).data);
    expect(back).toMatchObject({ date: '2027-01-05', type: 'annual_leave' });
    expect('leaveYear' in back, 'its own year is the default, and the default is no record').toBe(false);
});

test('admin: with the switch off, the year panel is not there at all', async ({ page }) => {
    await serveInventedMember(page, YEAR_MEMBER);
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.leaveYearChoice = false;   // pinned OFF — the constant is on since v25.19
        w.__E2E.docs = [{ id: 'm_2027-01-05_Q.%20Example', memberName: 'Q. Example', date: '2027-01-05',
            type: 'annual_leave', value: 'AL', note: '', source: 'manual' }];
    });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption(YEAR_MEMBER.name);
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alBanner')).toBeVisible();     // the card did load the leave…
    await expect(page.locator('#alLeaveYear')).toBeHidden();   // …and offers no choice
    await expect(page.locator('#alLeaveYear')).toHaveCSS('display', 'none');
});

// ── THE BANNER DESCRIBES THE YEAR THE READER IS LOOKING AT (v22.82) ──────────────────────────
// Reported by the owner: scrolled the picker to February 2027 and the four figures still described 2026 — 26 taken, 2
// remaining — so next year's untouched 32 days read as all but spent.
// The SAVE was never wrong: it reads the picked dates. What was wrong is the number a manager reads BEFORE booking,
// the one a request gets refused on. An e2e because the defect is entirely in the wiring — the year ladder is four
// lines in `updateALBanner`, each individually right, and what was missing was any path from the picker's month to
// the function at all.
// Asserted in BOTH directions. Scrolling forward and finding a fresh entitlement proves the hook fires; scrolling
// back and recovering the original figures proves it tracks rather than latches — a one-way test would pass a banner
// stuck on 2027 for the rest of the session.
test('admin: the AL banner follows the year the picker is showing', async ({ page }) => {
    const AL_DATES = [];
    for (let d = 1; d <= 26; d++) AL_DATES.push(`2026-06-${String(d).padStart(2, '0')}`);

    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((/** @type {string} */ d, /** @type {number} */ i) => ({
            id: 'al' + i, memberName: 'G. Miller', date: d, type: 'annual_leave', value: 'AL', note: '',
        }));
    }, AL_DATES);
    await page.goto('/admin.html');
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alBanner')).toBeVisible();

    const read = () => page.evaluate(() => ({
        taken:       Number(document.getElementById('alBannerTaken')?.textContent),
        remaining:   Number(document.getElementById('alBannerRemaining')?.textContent),
        entitlement: Number(document.getElementById('alBannerEntitlement')?.textContent),
    }));
    /** Six presses from August reaches February — the month in the report. */
    const scroll = async (/** @type {string} */ id) => {
        for (let i = 0; i < 6; i++) await page.locator(id).click();   // an arrow's press redraws at once: nothing to wait for
    };

    const thisYear = await read();
    expect(thisYear.taken, 'the fixture must actually be on record, or every figure below is a true zero')
        .toBeGreaterThan(0);
    // AND IT SAYS WHICH YEAR (whole-app check, Nov 2026; admin-2-14): four figures with no year beside them.
    const entLbl = page.locator('#alBannerLblEntitlement');
    await expect(entLbl).toHaveText('2026 allowance');
    // …AND SO DOES THE COLLAPSED CARD'S CHIP (review, Nov 2026): "AL left: N" named no year, so in December it
    // could be read as next year's balance, or the other way round.
    const chip = page.locator('#alHeaderBalance');
    await expect(chip).toHaveText(`2026: ${thisYear.remaining} left`);

    await scroll('#alRpNext');
    await expect(page.locator('#alRpLabel, #alRangePicker .rp-label')).toContainText('2027');
    await expect(entLbl, 'the year moves with the figures').toHaveText('2027 allowance');
    const nextYear = await read();
    expect(nextYear.taken, 'leave taken in 2026 is being counted against 2027').toBe(0);
    expect(nextYear.remaining, 'a year with nothing booked shows the whole entitlement')
        .toBe(nextYear.entitlement);
    await expect(chip, 'the chip names the year its figure is for').toHaveText(`2027: ${nextYear.remaining} left`);

    await scroll('#alRpPrev');
    const backAgain = await read();
    expect(backAgain, 'the banner latched on the later year instead of tracking the picker')
        .toEqual(thisYear);
});

// ── AND STRAIGHT AFTER A BOOKING IT STAYS ON THE YEAR JUST BOOKED (whole-app check, 10 Nov 2026) ──
// The save reset the picker to today's month, which crossed the year back and told the banner to
// switch, so a manager who had just booked January read THIS year's figures under "✓ Recorded". The
// owner's decided default: keep showing the year just booked. Through the real save.
test('admin: straight after booking next year’s leave, the picker and the banner stay on that year', async ({ page }) => {
    test.setTimeout(40_000);
    const me = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const works = (/** @type {Date} */ d) => d.getDay() !== 0 && /^\d\d:\d\d-/.test(getBaseShift(me, d));
    /** @type {string[]} */ let pair = [];
    for (let d = new Date(2027, 0, 4); d.getMonth() === 0 && !pair.length; d.setDate(d.getDate() + 1)) {
        const next = new Date(d); next.setDate(d.getDate() + 1);
        if (works(d) && works(next)) pair = [iso(d), iso(next)];
    }
    expect(pair, 'premise: two working days running in January 2027 on G. Miller\'s line').toHaveLength(2);
    const AL_DATES = [];
    for (let d = 1; d <= 26; d++) AL_DATES.push(`2026-06-${String(d).padStart(2, '0')}`);

    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.authUser = true;          // a write needs the signed-in Firebase user, as every save test here
        w.__E2E.docs = dates.map((/** @type {string} */ d, /** @type {number} */ i) => ({
            id: 'al' + i, memberName: 'G. Miller', date: d, type: 'annual_leave', value: 'AL', note: '',
        }));
    }, AL_DATES);
    await page.goto('/admin.html');
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#alToggleHeader').click();
    const label  = page.locator('#alRpLabel');
    const taken  = page.locator('#alBannerTaken');
    const booked = page.locator('#alBannerBooked');   // leave after today — the whole of 2027's
    await expect(taken, 'premise: this year\'s leave is on record').not.toHaveText('0');
    for (let i = 0; i < 2; i++) await page.locator('#alRpNext').click();
    await expect(label).toHaveText('January 2027');
    await expect(taken, 'premise: the banner moved to 2027 with the picker').toHaveText('0');
    await expect(booked).toHaveText('0');

    await page.locator(`#alRpGrid .rp-day[data-iso="${pair[0]}"]`).click();
    await page.locator(`#alRpGrid .rp-day[data-iso="${pair[1]}"]`).click();
    await clickInView(page.locator('#alSaveBtn'));
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchWrites || []).length),
        { message: 'premise: the booking was written' }).toBeGreaterThan(0);
    await expect(page.locator('#alFeedback')).toContainText('Recorded');
    await expect(page.locator('#alRpFrom'), 'the range clears').toHaveText('Choose start');
    await expect(label, 'the picker went back to today’s month').toHaveText('January 2027');
    await expect(taken, 'the banner switched to this year’s figures under the receipt').toHaveText('0');
    await expect(booked, 'the banner counts the days just booked, in the year they were booked in').toHaveText('2');
    const written = await page.evaluate(() => /** @type {any} */ (window).__E2E.batchWrites
        .map((/** @type {any} */ w) => `${w.memberName} ${w.date} ${w.type} ${w.value}`));
    expect(written, 'the two days picked, as leave, for the member on screen').toEqual(pair.map(d => `G. Miller ${d} annual_leave AL`));
});

// ── A PRESS WHOSE RELEASE NEVER REACHES THE LEAVE PICKER (whole-app check, 10 Nov 2026) ──────────
// The month grid started listening on ANY press and stopped only on a release delivered to it, so a
// press released off the grid — or a right-click, whose release the context menu keeps — left the
// month following the mouse with no button held, and the next click turned the page instead of
// choosing a day. The Calendar's swipe has both guards (calendar-swipe.js); the picker now has them.
test('admin: a press released off the leave picker does not leave the month following the mouse', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await deskAdmin(page, { width: 1366, height: 900 });
    await page.locator('#alToggleHeader').click();
    const grid = page.locator('#alRpGrid');
    const label = page.locator('#alRpLabel');
    await expect(label).toHaveText('July 2026');
    const box = /** @type {any} */ (await grid.boundingBox());
    const midY = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, midY);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y - 120);   // straight off the grid, in one move
    await page.mouse.up();                                        // released where the grid cannot hear it
    await page.mouse.move(box.x + 12, midY);                      // back over it, with no button held
    await page.mouse.move(box.x + box.width - 12, midY, { steps: 6 });
    expect(await grid.evaluate(g => g.style.transform), 'the month followed a mouse with no button held').toBe('');
    await page.locator('#alRpGrid .rp-day[data-iso="2026-07-20"]').click();
    await expect(label, 'the click turned the page instead of choosing the day').toHaveText('July 2026');
    await expect(page.locator('#alRpFrom')).toHaveText('Mon 20 Jul');
});

test('admin: a right-click on the leave picker is not the start of a swipe', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await deskAdmin(page, { width: 1366, height: 900 });
    await page.locator('#alToggleHeader').click();
    const grid = page.locator('#alRpGrid');
    const box = /** @type {any} */ (await grid.boundingBox());
    const midY = box.y + box.height / 2;
    // The press whose release the context menu keeps: a right-button pointerdown, and nothing after.
    // Dispatched, because a headless browser draws no menu to take the release.
    await grid.evaluate((g, at) => g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true,
        pointerType: 'mouse', pointerId: 1, button: 2, buttons: 2, clientX: at.x, clientY: at.y })), { x: box.x + box.width / 2, y: midY });
    await page.mouse.move(box.x + 12, midY);
    await page.mouse.move(box.x + box.width - 12, midY, { steps: 6 });
    expect(await grid.evaluate(g => g.style.transform), 'a right-press started a swipe').toBe('');
});

// ── A TAP AFTER A TOUCH SWIPE CHOOSES ITS DAY (5 Dec 2026) ──────────────────────────────────────
// A swipe that turns the month swallows the click a MOUSE drag ends with. A TOUCH drag sends no click,
// so if nothing cleared the flag the manager's first tap on a day in the new month would be eaten and
// the chip would still say "Choose start". The next press clears it (admin-rangepicker.js; the unit
// suite drives the handlers, this the browser's own touch input). Real touch input is a DevTools call:
// a synthetic PointerEvent cannot be captured, which ends the swipe before it starts.
test('admin: the first tap on a day after a touch swipe of the leave picker chooses it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'real touch input is a Chromium DevTools call');
    await deskAdmin(page, { width: 390, height: 844 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
    await page.locator('#alToggleHeader').click();
    const grid = page.locator('#alRpGrid');
    const label = page.locator('#alRpLabel');
    await expect(label).toHaveText('July 2026');
    await grid.scrollIntoViewIfNeeded();
    const box = /** @type {any} */ (await grid.boundingBox());
    const y = box.y + box.height / 2;
    /** @param {string} type @param {{ x: number, y: number }[]} at */
    const touch = (type, at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at });
    // A thumb dragged right to left across the month: next month, and no click (it moved past the tap slop).
    await touch('touchStart', [{ x: box.x + box.width - 20, y }]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: box.x + box.width - 20 - i * (box.width - 40) / 8, y }]);
    // …and holds still before lifting, as a thumb does. Lifted at speed, Chromium starts its own fling, and a tap that
    // lands while it settles is swallowed (a press and a release, no click) — which no page code can see. A fixed wait
    // after a fast lift was the old guard, and a slow CI runner's fling outlasted it (#2225, 20 Dec 2026).
    const end = { x: box.x + 20, y };
    for (let i = 0; i < 3; i++) { await page.waitForTimeout(60); await touch('touchMove', [end]); }
    await touch('touchEnd', []);
    await expect(label, 'premise: the swipe turned the month').toHaveText('August 2026');
    // The swipe's end — and its cooldown, which ignores a press straight after it.
    await expect.poll(() => grid.evaluate(g => g.style.willChange), { message: 'the swipe settles' }).toBe('');
    await expect(page.locator('#alRpFrom'), 'premise: nothing chosen yet').toHaveText('Choose start');
    // A thumb comes back a moment later; the held lift above means no fling is settling when it does.
    await page.waitForTimeout(300);
    const day = /** @type {any} */ (await page.locator('#alRpGrid .rp-day[data-iso="2026-08-14"]').boundingBox());
    const at = { x: day.x + day.width / 2, y: day.y + day.height / 2 };
    await touch('touchStart', [at]);
    await touch('touchEnd', []);
    await expect(page.locator('#alRpFrom'), 'the first tap after the swipe was swallowed').toHaveText('Fri 14 Aug');
});

// ── THE LEAVE PICKER STOPS WHERE THE CALENDAR DOES (whole-app check, 10 Nov 2026) ──────────────
// Nothing bounded it — a run reached 2086 — so leave could be recorded in a year the Calendar cannot
// show and that has no bank holidays to count against. Its arrows, its keys and its swipe stop at
// CONFIG's years now; each is checked at both ends, and the way back from each end still works.
// An arrow at a bound is `aria-disabled` and faded (admin-rangepicker.js) — never `disabled`, which drops
// a keyboard user's focus — so to a mouse it still LOOKED pressable: the hand cursor and the hover fill,
// on a control that does nothing there. It offers neither now; the live arrow beside it still does both.
test('admin: a leave-picker arrow at its bound offers a mouse no hand and no hover fill', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'a mouse');
    await page.clock.setFixedTime(new Date(`${CONFIG.MAX_YEAR}-12-10T09:00:00Z`));
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRpNext'), 'premise: the last month has no next').toHaveAttribute('aria-disabled', 'true');
    // Satin (Admin's only design since 2.9) draws each arrow as a filled circle at rest, so "a hover fill" is a CHANGE
    // under the mouse: the live arrow darkens, the one at its bound stays as it is.
    const look = async (/** @type {string} */ id) => {
        await page.mouse.move(2, 2);
        const read = () => page.locator(id).evaluate(el => ({ cursor: getComputedStyle(el).cursor, fill: getComputedStyle(el).backgroundColor }));
        const rest = await read();
        await page.locator(id).hover();
        const over = await read();
        return { cursor: over.cursor, changes: over.fill !== rest.fill };
    };
    expect(await look('#alRpPrev'), 'premise: a live arrow offers the hand, and answers the mouse').toEqual({ cursor: 'pointer', changes: true });
    expect(await look('#alRpNext')).toEqual({ cursor: 'default', changes: false });
});

test('admin: the leave picker stops at the first and last months the Calendar shows', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'buttons, keys and a mouse');
    const label = page.locator('#alRpLabel');
    const grid  = page.locator('#alRpGrid');
    /** Drag across the grid with the mouse, `dir` -1 leftwards (the next month) or +1 rightwards,
     *  running `held` while the button is still down. */
    const drag = async (/** @type {number} */ dir, held = async () => {}) => {
        const box = /** @type {any} */ (await grid.boundingBox());
        const y = box.y + box.height / 2, mid = box.x + box.width / 2;
        await page.mouse.move(mid, y);
        await page.mouse.down();
        await page.mouse.move(mid + dir * box.width * 0.45, y, { steps: 8 });
        await held();
        await page.mouse.up();
    };
    /** Mid-drag at a bound, the one neighbour there is — none is drawn past it. */
    const oneNeighbour = () => expect(page.locator('#alRpClip .rp-adj-panel'), 'a month past the bound, drawn to swipe on to').toHaveCount(1);
    const open = async (/** @type {string} */ iso) => {
        await page.clock.setFixedTime(new Date(`${iso}T09:00:00Z`));
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await page.locator('#alToggleHeader').click();
    };
    // The clock FIRST, so the seeded session's expiry is reckoned on it, not on the real date.
    await page.clock.setFixedTime(new Date(`${CONFIG.MAX_YEAR}-12-10T09:00:00Z`));
    await page.setViewportSize({ width: 1366, height: 900 });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');

    const last = `December ${CONFIG.MAX_YEAR}`;
    await open(`${CONFIG.MAX_YEAR}-12-10`);
    await expect(label).toHaveText(last);
    await expect(page.locator('#alRpNext'), 'an arrow onto a month the Calendar cannot show').toBeDisabled();
    await page.locator(`#alRpGrid .rp-day[data-iso="${CONFIG.MAX_YEAR}-12-31"]`).focus();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('ArrowRight');
    await expect(label, 'a key past the last month').toHaveText(last);
    await expect(page.locator(`#alRpGrid .rp-day[data-iso="${CONFIG.MAX_YEAR}-12-31"]`)).toBeFocused();
    await drag(-1, oneNeighbour);
    await expect.poll(() => grid.evaluate(g => g.style.transform), { message: 'the grid snaps back' }).toBe('');
    await expect(label, 'a swipe past the last month').toHaveText(last);
    // The snap-back's end — it also ends the cooldown that ignores a press straight after a swipe.
    await expect.poll(() => grid.evaluate(g => g.style.willChange), { message: 'the snap-back finishes' }).toBe('');
    await drag(+1);
    await expect(label, 'the swipe back still turns the page').toHaveText(`November ${CONFIG.MAX_YEAR}`);
    const next = page.locator('#alRpNext');
    await expect(next, 'the arrows follow a swipe, not only a render').toBeEnabled();
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(label).toHaveText(last);
    await expect(next).toBeDisabled();
    await expect(next, 'the arrow just pressed keeps the keyboard').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(label, 'the arrow pressed again at the bound').toHaveText(last);

    const first = `January ${CONFIG.MIN_YEAR}`;
    await open(`${CONFIG.MIN_YEAR}-01-10`);
    await expect(label).toHaveText(first);
    const prev = page.locator('#alRpPrev');
    await expect(prev, 'an arrow onto a month the Calendar cannot show').toBeDisabled();
    await prev.focus();
    await page.keyboard.press('Enter');
    await expect(label, 'the arrow pressed at the bound').toHaveText(first);
    await page.locator(`#alRpGrid .rp-day[data-iso="${CONFIG.MIN_YEAR}-01-01"]`).focus();
    await page.keyboard.press('PageUp');
    await page.keyboard.press('ArrowLeft');
    await expect(label, 'a key before the first month').toHaveText(first);
    await drag(+1, oneNeighbour);
    await expect.poll(() => grid.evaluate(g => g.style.transform), { message: 'the grid snaps back' }).toBe('');
    await expect(label, 'a swipe before the first month').toHaveText(first);
    await page.locator('#alRpNext').click();
    await expect(label).toHaveText(`February ${CONFIG.MIN_YEAR}`);
    await expect(page.locator('#alRpPrev')).toBeEnabled();
});

// ── "Recording for <name>" on the AL and Absence cards (v22.45) ──────────────────────────────
// The wiring, not the rule: `_syncMemberFor` is three lines and trivially right, and the defect it
// guards against is that nothing calls it, or that CSS renders the row for the people it was built
// to spare. Both are invisible to a unit test — and the CSS half is the exact `[hidden]` trap
// page-visibility-parity.test.mjs catalogues, where the row draws EMPTY and nothing throws.
test('admin: the leave and absence cards name the person a manager is recording for', async ({ page }) => {
    await withInventedMember(page, { name: 'R. Forexample-Blexample', currentWeek: 15 });   // invented, as long as the roster's longest name
    await seedSession(page, 'G. Miller');           // admin — can point the cards at anybody
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#alToggleHeader').click();
    await page.locator('#sickToggleHeader').click();

    // A name as LONG as the roster's longest, deliberately: this row is the reason the chip did not go in
    // the header cluster, and a 23-character name is where a width mistake shows up.
    await page.locator('#fieldMember').selectOption('R. Forexample-Blexample');
    await expect(page.locator('#alMemberFor')).toBeVisible();
    await expect(page.locator('#sickMemberFor')).toBeVisible();
    await expect(page.locator('#alMemberForName')).toHaveText('R. Forexample-Blexample');
    await expect(page.locator('#sickMemberForName')).toHaveText('R. Forexample-Blexample');

    // It must FOLLOW the selector. A row that names whoever was selected when the page loaded is
    // worse than none: it is a confident label on the wrong person.
    await page.locator('#fieldMember').selectOption('G. Miller');
    await expect(page.locator('#alMemberForName')).toHaveText('G. Miller');
    await expect(page.locator('#sickMemberForName')).toHaveText('G. Miller');

    // It sits OUTSIDE #alBanner deliberately: the banner hides itself whenever the entitlement is
    // unknown (v22.45), and the state where a manager most needs to know who they are looking at
    // must not be the state that removes the name. Pinned structurally rather than by selecting a
    // Management member, because none is selectable — every Management row carries `hidden: true`,
    // which is exactly why the null-entitlement guard is a guard and not a fix.
    const nested = await page.evaluate(() =>
        !!document.getElementById('alBanner')?.contains(document.getElementById('alMemberFor')));
    expect(nested, 'the name must not be inside the banner that hides itself').toBe(false);
});

test('admin: a member\'s locked member field reads as locked, not as broken', async ({ page }) => {
    // A non-admin can only see their own data, so the member field is DISABLED — but it must still read as a normal
    // display box rather than a greyed-out control. From v23.33 it did not: the rule was `#fieldMember:disabled`, an
    // ID selector, which cannot travel to the trigger button select-sheet.js puts in front of the select. So it
    // un-greyed a control 1px wide and invisible, while the one the member looks at took the generic disabled grey
    // plus shared.css's `opacity: .55` and `not-allowed`.
    // Nothing threw, no axe rule fires on it, and `:disabled` is a state no visual baseline captures — so this
    // measures the computed style, the only thing that can see it.
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await withInventedMember(page, { name: 'L. Spexample' });
    await seedSession(page, 'L. Spexample');   // a plain member: not admin, not manager
    await page.goto('/admin.html');
    const trigger = page.locator('#fieldMemberTrigger');
    await expect(trigger).toBeDisabled();
    const style = await trigger.evaluate(el => {
        const cs = getComputedStyle(el);
        return { opacity: cs.opacity, cursor: cs.cursor };
    });
    expect(style).toEqual({ opacity: '1', cursor: 'default' });
});

test('admin: a member booking their own leave is not told whose leave it is', async ({ page }) => {
    // Not a cosmetic preference. This member cannot change the selector, so the row could only ever
    // say their own name back to them — and an empty `.card-member-for` (the failure mode if the
    // `[hidden]` rule is ever out-specified) is a gold-edged box with nothing in it.
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    await seedSession(page, 'S. Siexample');            // an ordinary CEA: neither admin nor manager
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#alToggleHeader').click();
    await page.locator('#sickToggleHeader').click();
    await expect(page.locator('#alMemberFor')).toBeHidden();
    await expect(page.locator('#sickMemberFor')).toBeHidden();
    // ...and their own card still works, so this is a hidden row and not a broken page.
    await expect(page.locator('#alBanner')).toBeVisible();
});

// Whole-app review, Oct 2026: a timed success line ("Set 6 days — Sunday skipped") hid itself after 7s
// through `hideFeedback`, which also takes down the over-entitlement bar — so a manager who applied
// to All 7 and pressed Save had the leave question withdrawn from under them mid-decision.
test('admin: the over-entitlement question stays up past an earlier success message\'s timer', async ({ page }) => {
    test.setTimeout(45_000);
    const TAKEN = [];
    for (const m of ['06', '07']) for (let d = 1; d <= 28; d++) TAKEN.push(`2026-${m}-${String(d).padStart(2, '0')}`);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((date, i) => ({ id: `al-${i}`, memberName: 'G. Miller', date,
            type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    }, TAKEN);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2026-11-16';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Nov(?: 2026)?$/);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkSelAll').click();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await page.locator('#bulkApplyBtn').click();
    await expect(page.locator('#bulkFeedback')).toContainText('Sunday skipped');   // beside the bar it was pressed in
    // Rest days: the warning, accepted (owner, 30 Nov 2026) — each counts, so the week is further over still.
    for (const btn of await page.locator('.day-row .al-swap-btn').all()) {
        if (await btn.isVisible()) await clickInView(btn);
    }
    await clickInView(page.locator('#saveBtn'));
    const bar = page.locator('#alConfirmBar');
    await expect(bar).toHaveClass(/visible/);
    // Past the success line's 7-second fade on the PAGE's clock, not by waiting it out (test audit, 7 Nov 2026:
    // this was a real 7.6s sleep). setFixedTime above installed Playwright's clock, and fastForward
    // fires every timer that falls due inside the jump — the fade's included — while Date stays
    // pinned. 7.6s from here is past the fade however long the clicks above took.
    await page.clock.fastForward(7_600);
    await expect(bar, 'the question must wait for an answer, not for a timer').toHaveClass(/visible/);
});

// ONE BAR, FOUR CARDS (review, 21 Nov 2026): picking a range on the Annual Leave card took down the week
// grid's question unanswered, because every card hid the shared bar on its own routine events. A card
// now takes down only its own question.
test('admin: picking a leave range leaves the week grid\'s over-allowance question up', async ({ page }) => {
    test.setTimeout(45_000);
    const TAKEN = [];
    for (const m of ['06', '07']) for (let d = 1; d <= 28; d++) TAKEN.push(`2026-${m}-${String(d).padStart(2, '0')}`);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((date, i) => ({ id: `al-${i}`, memberName: 'G. Miller', date,
            type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    }, TAKEN);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2026-11-16';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Nov(?: 2026)?$/);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkSelAll').click();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await page.locator('#bulkApplyBtn').click();
    for (const btn of await page.locator('.day-row .al-swap-btn').all()) {   // rest days: the warning, accepted
        if (await btn.isVisible()) await clickInView(btn);
    }
    await clickInView(page.locator('#saveBtn'));
    const bar = page.locator('#alConfirmBar');
    await expect(bar).toHaveClass(/visible/);
    await page.locator('#alToggleHeader').click();
    await page.locator('#alRpNext').click();
    const day = page.locator('#alRpGrid .rp-day[data-iso="2026-09-08"]');
    await day.click();
    await day.click();
    await expect(page.locator('#alSaveBtn')).toBeEnabled();
    await expect(bar, 'the week grid\'s question is still waiting for its answer').toHaveClass(/visible/);
    // CONTROL: a change to the week itself still withdraws it — its batch is out of date.
    await chooseType(page.locator('.day-row').filter({ has: page.locator('.pill-correction:not([disabled])') }).first(), 'correction');
    await expect(bar).not.toHaveClass(/visible/);
});

// ONE WRITE AT A TIME, "SAVE ANYWAY" INCLUDED (whole-app check, Nov 2026; routed from admin-2). The bar's
// Save anyway ran the week's save whatever else was sending: beside an absence booking still writing, two
// writes to one page at once (the v24.38 duplicate-record race), and the week's save then released the lock
// the booking still held. It now waits, as the cards' own Save buttons do.
test('admin: "Save anyway" does not start while a booking is still sending', async ({ page }) => {
    test.setTimeout(45_000);
    const TAKEN = [];
    for (const m of ['06', '07']) for (let d = 1; d <= 28; d++) TAKEN.push(`2026-${m}-${String(d).padStart(2, '0')}`);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');   // a real user, so neither write is refused
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((date, i) => ({ id: `al-${i}`, memberName: 'G. Miller', date,
            type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    }, TAKEN);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    // An absence picked and ready to record (Tue 8 Sep 2026, a working day on his line).
    await page.locator('#sickToggleHeader').click();
    await page.locator('#sickRpNext').click();
    const day = page.locator('#sickRpGrid .rp-day[data-iso="2026-09-08"]');
    await day.click();
    await day.click();
    await expect(page.locator('#sickSaveBtn')).toBeEnabled();
    // A week's leave over the allowance: the bar asks.
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2026-11-16';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Nov(?: 2026)?$/);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkSelAll').click();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await page.locator('#bulkApplyBtn').click();
    for (const btn of await page.locator('.day-row .al-swap-btn').all()) {   // rest days: the warning, accepted
        if (await btn.isVisible()) await clickInView(btn);
    }
    await clickInView(page.locator('#saveBtn'));
    await expect(page.locator('#alConfirmBar')).toHaveClass(/visible/);
    // The absence starts sending, and is held there…
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.holdCommits = true; });
    await clickInView(page.locator('#sickSaveBtn'));
    const held = () => page.evaluate(() => (/** @type {any} */ (window).__E2E._held || []).length);
    await expect.poll(held, { message: 'premise: the booking is sending' }).toBe(1);
    // …and Save anyway, pressed meanwhile, waits.
    await page.locator('#alConfirmSaveBtn').click();
    await expect(page.locator('#formFeedback')).toContainText('Another change is still saving — try again when it has finished.');
    expect(await held(), 'one write at a time').toBe(1);
    await expect(page.locator('#alConfirmBar'), 'the question stays, to answer once the booking is in').toHaveClass(/visible/);
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
});

/**
 * G. Miller, eight weeks of 2026's leave on record, and the week of 16 Nov staged as leave: Save asks the week grid's
 * over-allowance question. Returns the bar. @param {import('@playwright/test').Page} page
 */
async function weekQuestionUp(page) {
    const TAKEN = [];
    for (const m of ['06', '07']) for (let d = 1; d <= 28; d++) TAKEN.push(`2026-${m}-${String(d).padStart(2, '0')}`);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');   // a real user, so no write is refused
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((date, i) => ({ id: `al-${i}`, memberName: 'G. Miller', date,
            type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    }, TAKEN);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2026-11-16';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Nov(?: 2026)?$/);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkSelAll').click();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await page.locator('#bulkApplyBtn').click();
    for (const btn of await page.locator('.day-row .al-swap-btn').all()) {   // rest days: the warning, accepted
        if (await btn.isVisible()) await clickInView(btn);
    }
    await clickInView(page.locator('#saveBtn'));
    const bar = page.locator('#alConfirmBar');
    await expect(bar).toHaveClass(/visible/);
    return bar;
}

// A RANGE'S SUCCESS IS THE BOTTOM TOAST, NOT CHANGE A SHIFT'S LINE (shell audit B1, 16 Dec 2026; owner: toast only). The
// Absence and AL cards were handed the page's `showSuccess`, which wrote into Change a Shift's line and armed its
// 7-second fade — and that fade takes the week grid's question down: an absence recorded while the week's question was
// up dismissed it, unanswered, and replaced the week's own receipt.
test('admin: an absence recorded while the week grid\'s question is up leaves the question up, and says so in the toast', async ({ page }) => {
    test.setTimeout(45_000);
    const bar = await weekQuestionUp(page);
    await page.locator('#sickToggleHeader').click();
    const day = page.locator('#sickRpGrid .rp-day[data-iso="2026-09-08"]');   // Tue 8 Sep, a working day on his line
    for (let i = 0; i < 6 && !(await day.isVisible()); i++) {   // to September, whichever month the picker opened on
        const shown = String(await page.locator('#sickRpGrid .rp-day[data-iso]').nth(10).getAttribute('data-iso'));
        await page.locator(shown < '2026-09' ? '#sickRpNext' : '#sickRpPrev').click();
    }
    await day.click();
    await day.click();
    await clickInView(page.locator('#sickSaveBtn'));
    await expect(page.locator('#sickFeedback')).toContainText('Recorded', { timeout: 10000 });
    await expect(page.locator('#saveToast')).toContainText('Recorded 1 absence day for G. Miller');
    await expect(page.locator('#formFeedback'), 'the range\'s words were written into Change a Shift\'s line').not.toContainText('Recorded');
    await page.clock.fastForward(7500);   // past the 7-second fade of a Change a Shift success line, on the page's own clock
    await expect(bar, 'the week grid\'s question went down unanswered').toHaveClass(/visible/);
});

// …AND A QUESTION UP WHILE THE LEAVE ON RECORD CHANGES IS ASKED AGAIN ON IT (owner, 16 Dec 2026): a Recorded-dates
// delete on the AL card left the week's question stating the figures from before the delete.
test('admin: deleting recorded leave while the week grid\'s question is up asks it again on the leave now on record', async ({ page }) => {
    test.setTimeout(45_000);
    const bar = await weekQuestionUp(page);
    const before = await page.locator('#alConfirmMsg').textContent();
    await page.locator('#alToggleHeader').click();
    await page.locator('#alBookedToggle').click();
    const del = page.locator('#alBookedBody .al-period-row:not(.al-period-row--christmas) .btn-period-delete').first();
    await clickInView(del);
    await expect(del).toHaveText('Delete?');
    await pastDoubleTap(page);
    await clickInView(del);
    await expect(page.locator('#saveToast')).toContainText('Deleted');
    await expect(bar, 'the question stays: nothing was pressed').toHaveClass(/visible/);
    await expect(page.locator('#alConfirmMsg'), 'the question still states the figures from before the delete').not.toHaveText(/** @type {string} */ (before));
});

// Whole-app review, Oct 2026: a leave range picked while the member's records were still loading was
// previewed from an empty cache — asking about a rest day the records show is worked (RDW) — and the
// load refreshed the banners but never the preview, so the question stayed. Since 28 Nov 2026 the preview
// draws nothing from records that have not been read (admin-range-booking.js): it says they are loading.
test('admin: a leave preview drawn before the member\'s records arrive is redrawn when they do', async ({ page }) => {
    test.setTimeout(30_000);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    // Somebody else's week first, so that choosing G. Miller below is a SWITCH, which reads their records.
    const first = await withInventedMember(page, { name: 'S. Siexample' });
    await seedSession(page, 'G. Miller');
    await page.addInitScript(n => localStorage.setItem('myb_roster_selected_member', n), first);
    await page.addInitScript(() => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = []; });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    // The first member's load has landed — counted, not guessed with an 800ms sleep (test audit, 7 Nov 2026).
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.docReads || 0),
        'premise: the first member\'s records were asked for').toBeGreaterThan(0);
    await waitForReadsToLand(page, 'the first member\'s load never landed');
    // From here a read is HELD until this test releases it, and holds a worked rest day (Mon 7 Sep is
    // RD on G. Miller's line). Held, not delayed: a 3-second docsDelayMs had to outlast the five steps
    // below, and on a loaded WebKit runner it did not (Nov 2026) — the records landed first, the preview
    // was drawn already right, and the premise failed with nothing wrong in the app.
    await page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; e.docsHeld = true;
        e.docs = [{ id: 'r1', memberName: 'G. Miller', date: '2026-09-07', type: 'rdw', value: '14:00-22:00', note: '', source: 'manual' }]; });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    await page.locator('#alRpNext').click();
    const cell = page.locator('#alRpGrid .rp-day[data-iso="2026-09-07"]');
    await cell.click();
    await cell.click();
    const preview = page.locator('#alPreview');
    await expect(preview, 'drawn before the records arrived, it states nothing about them').toContainText('Loading this person’s saved changes…');
    await expect(preview).not.toContainText('rest day not counted');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });   // the records land
    await expect(preview).toContainText('recorded at no cost', { timeout: 8_000 });
    await expect(preview, 'the worked rest day is written, not skipped').not.toContainText('rest day not counted');
});

// …AND ONE DRAWN BEFORE A RECORDED PERIOD IS DELETED IS REDRAWN AFTER IT (whole-app check, Nov 2026; admin-2-2).
// Every other path that changes the records redraws both previews; the ✕ in the recorded dates did not, so a
// swapped-in day whose leave was just deleted — a bare rest day now — was saved over as a day that counts. Since
// 30 Nov 2026 the range skips a bare rest day (owner), and the redrawn preview names it as skipped.
test('admin: a leave preview is redrawn when a recorded period under it is deleted', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');   // a real user, so the delete is not refused
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, {   // Mon 7 Sep: RD on his line, a declared swap
            docs: [{ id: 'm_2026-09-07_G.%20Miller', memberName: 'G. Miller', date: '2026-09-07', type: 'annual_leave', value: 'AL',
                note: '', source: 'manual', replacedType: 'shift' }] });
    });
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#alToggleHeader').click();
    await page.locator('#alRpNext').click();
    const cell = page.locator('#alRpGrid .rp-day[data-iso="2026-09-07"]');
    await cell.click();
    await cell.click();
    const preview = page.locator('#alPreview');
    await expect(preview).toBeVisible();
    await expect(preview, 'premise: its record says it counts, so it is written').not.toContainText('rest day not counted');
    await page.locator('#alBookedToggle').click();
    const del = page.locator('#alBookedBody .btn-period-delete[aria-label*="7 Sep"]');
    await del.click();
    await pastDoubleTap(page);
    await del.click();
    await expect(page.locator('#saveToast')).toHaveText(/Deleted 1 day of Annual Leave for G\.\sMiller/);
    await expect(preview, 'a bare rest day now: skipped, and named').toContainText('1 rest day not counted, nothing recorded: Mon 7 Sep');
});

// THE ✕ TAKES THE OLDER COPY ITS RECORD OUTRANKS (review, Nov 2026), as every other Admin delete has since
// v24.48. A day from before the fixed per-day ids holding an older leave record under a newer absence: the
// Recorded Absence dates ✕ deleted the absence alone, so the leave showed again and the allowance fell by a
// day under "Deleted 1 absence day". The REAL page path, from the ✕ to the deletes the transaction sent.
test('admin: a Recorded Absence dates ✕ deletes the older leave copy under the absence, and names it', async ({ page }) => {
    // An invented member, and one of their working weekdays.
    const who = inventedCea();
    await serveInventedMember(page, who);
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let day = '';
    for (const d = new Date(2026, 8, 7, 12); !day; d.setDate(d.getDate() + 1)) {
        if (d.getDay() !== 0 && !isRestShift(getBaseShift(who, d))) day = iso(d);
    }
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: rows };
    }, [{ id: 'older-leave', memberName: who.name, date: day, type: 'annual_leave', value: 'AL', note: '', source: 'manual',
          createdAt: Date.parse('2026-08-01T09:00:00Z') },
        { id: 'newer-absence', memberName: who.name, date: day, type: 'sick', value: 'SICK', note: '', source: 'manual',
          createdAt: Date.parse('2026-08-02T09:00:00Z') }]);
    await openAdminOnThisWeek(page);
    await page.locator('#fieldMember').selectOption(who.name);
    await page.locator('#sickToggleHeader').click();
    await page.locator('#sickBookedToggle').click();
    const del = page.locator('#sickBookedBody .btn-period-delete');
    await expect(del, 'premise: one recorded absence, one ✕').toHaveCount(1);
    await clickInView(del);
    await expect(del).toHaveText('Delete?');
    await pastDoubleTap(page);
    await clickInView(del);
    await expect(page.locator('#saveToast')).toHaveText(`✓ Deleted 1 absence day for ${who.name}, and an earlier entry for ${fmtPeriodDate(day)}Undo`);
    const deleted = await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchDeletes || []).map((/** @type {string} */ p) => p.split('/').pop()));
    expect(deleted.sort(), 'the absence AND the older leave copy, in the one transaction').toEqual(['newer-absence', 'older-leave']);
});

// ── A BALANCE IS A CLAIM ABOUT DATA THAT WAS READ (v23.08, owner report) ────────────────────────
// The sibling of the test above. `renderWeekGrid` was taught at v21.38 that an unfetched member and a member with a
// clear week produce the SAME empty slice — so it paints a loading state rather than seven base-roster days.
// Everything ABOVE it on that card went on reading the same empty slice as fact: the AL banner stated a full
// entitlement, `taken 0` and `booked 0`, the collapsed header chip said "AL left: 32", and the Recorded Annual Leave
// dates box hid itself, which reads as "nothing booked".
// IT IS NOT A FLASH. The member switch paints those figures BEFORE it starts the fetch, and only a SUCCESSFUL load
// repaints them — so a failed read leaves the wrong number standing indefinitely, two inches above a week grid
// correctly saying it could not load. The write path was never at risk (`recordRangeOverrides` refuses an unread
// cache), so no save test could catch it.
// The OPPOSITE direction — the guard hiding a banner that should be there — is covered by "the AL banner counts leave
// that is already on record" above and by the two `#alBookedBox` deep-link tests below, which read the real figures
// off a successful load.

test('admin: a member whose leave could not be read gets no balance, not a full one', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    // Open the card so the banner and the dates box are on screen for the whole test.
    await page.locator('#alToggleHeader').click();

    const other = await page.locator('#fieldMember').evaluate((el) => {
        const sel = /** @type {HTMLSelectElement} */ (el);
        const opt = [...sel.options].find(o => o.value && o.value !== sel.value);
        return opt ? opt.value : '';
    });
    expect(other, 'the roster needs a second selectable member for this test').not.toBe('');

    // Fail every read from HERE — the first member loaded fine, so this is a switch that fails,
    // which is the reported path. Setting it before `goto` would test a page that never loaded.
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.failGetDocs = true; });
    await page.locator('#fieldMember').selectOption(other);

    // The week grid is the PROOF THE READ ACTUALLY FAILED. Without it a hidden banner would also be
    // satisfied by a page that simply never got that far, and the test would pass on nothing.
    await expect(page.locator('#weekGrid'), 'the read must genuinely have failed')
        .toContainText(/Couldn['’]t load/i, { timeout: 10000 });

    // Nothing on the card may state a figure derived from the read that failed.
    await expect(page.locator('#alBanner'), 'no balance over a read that failed').toBeHidden();
    await expect(page.locator('#alHeaderBalance'), 'and no leave-left chip on the collapsed header')
        .toBeHidden();
    await expect(page.locator('#alBookedBox'), 'and no dates list implying nothing is booked')
        .toBeHidden();
    // Asserted as TEXT as well, because `hidden` on a banner that also sets `display` renders a
    // live element while every check believes it is gone — the page-visibility-parity trap.
    await expect(page.locator('#alBanner')).toHaveCSS('display', 'none');
    // And no balance is READABLE anywhere on the card, however it got there. `innerText`, not
    // `textContent`: the chip keeps its last value in the DOM while hidden, so textContent finds
    // "2026: 32 left" on a perfectly correct page and the assertion would fail for the wrong reason.
    // This is the one that would catch a THIRD surface printing the figure.
    const visible = await page.locator('#book-annual-leave').innerText();
    expect(visible, 'no readable balance over a read that failed').not.toMatch(/\b\d{4}: -?\d+ (left|over)\b|AL left:/i);
});

// The day panel's "View leave dates" points INSIDE a card, at a box with a fold of its own. Both
// have to open or the link scrolls to something folded away and reads as a button that does
// nothing — which is what it did before v22.91, silently.
test('admin: a deep link to the Recorded Annual Leave dates box opens BOTH folds', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html#alBookedBox');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    // Web-first, so each waits for the deep link to have been handled rather than a 400ms guess
    // (test audit, 7 Nov 2026).
    const OPEN = /(^|\s)open(\s|$)/;
    await expect(page.locator('#alBody'), 'the Annual Leave card must open — the box lives inside it').toHaveClass(OPEN);
    await expect(page.locator('#alBookedBody'), 'and the box\'s own fold, or the link lands on the thing it named, closed').toHaveClass(OPEN);
    // `initCardCollapse` only syncs aria on a click, so a class-only open would leave a screen
    // reader hearing "collapsed" on both.
    await expect(page.locator('#alChevron')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#alBookedChevron')).toHaveAttribute('aria-expanded', 'true');
});

// FOLDS OPEN IS NOT THE SAME AS LANDED ON, and the second half is what was reported (6 Sep 2026: "it takes me to
// admin and not to the Recorded Annual Leave dates sub card"). The box sits below the banner, the member row, the
// range picker, the preview and the Save button, so the card's own scroll leaves it off the bottom of the screen. Two
// smooth scrolls a frame apart do NOT resolve to the later one — see `createDeepLinkLanding`. Every fold is open,
// every aria state is right, no assertion fails and the member sees no leave dates.
// The assertion is the box's BOTTOM EDGE, deliberately. "Did it scroll?" passes on the broken behaviour (it scrolled
// — to the card), and "is it in view?" passes on a box whose last 32px are below the fold, which is exactly what
// shipped.
test('admin: a deep link to the AL box lands with the WHOLE box on screen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    // Recorded leave, or the box renders empty and short enough to fit anywhere by luck.
    await page.addInitScript(() => {
        window.__E2E = { ...(window.__E2E || {}), docs: [
            { id: 'a1', memberName: 'G. Miller', date: '2026-09-14', type: 'annual_leave', value: 'AL', note: '' },
            { id: 'a2', memberName: 'G. Miller', date: '2026-09-15', type: 'annual_leave', value: 'AL', note: '' },
            { id: 'a3', memberName: 'G. Miller', date: '2026-09-16', type: 'annual_leave', value: 'AL', note: '' },
        ] };
    });
    await seedSession(page, 'G. Miller');
    await seedMember(page, 'G. Miller');
    await page.goto('/admin.html#alBookedBox');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await expect(page.locator('#alBookedBox')).toBeVisible();
    // Wait for the page to STOP and then judge where it stopped (test audit, 7 Nov 2026: this was a fixed 1.5s
    // sleep). "Stopped" is the same box position on two samples 150ms apart — a smooth scroll moves
    // it every frame — and the poll only accepts a stopped page with the whole box on screen, so a
    // scroll that passes through the right place on its way somewhere else does not count, and a
    // page that has not started scrolling yet (the box still below the fold) keeps it waiting.
    // What it reports when it gives up is the last position it saw.
    /** @type {{ top: number, bottom: number, vh: number } | null} */ let last = null;
    await expect.poll(async () => {
        const now = await page.evaluate(() => {
            const r = /** @type {HTMLElement} */ (document.getElementById('alBookedBox')).getBoundingClientRect();
            return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight };
        });
        const stopped = !!last && last.top === now.top && last.bottom === now.bottom;
        last = now;
        if (stopped && now.top >= 0 && now.bottom <= now.vh) return 'the whole box on screen';
        return `top ${now.top}, bottom ${now.bottom}, viewport ${now.vh}${stopped ? '' : ' (still moving)'}`;
    }, { intervals: [150], timeout: 6_000, message: 'the box must be on screen, not above it — and the WHOLE box' })
        .toBe('the whole box on screen');
});

// …BUT THE WAIT FOR THE BOX ENDS WITH THE ARRIVAL (shell audit B4, 16 Dec 2026). A member with nothing LISTED never shows
// the box, so the second scroll stayed armed, and the first later render that showed it — here, another member chosen
// minutes later — scrolled the page out from under the admin.
// THREE LATER RENDERS, BECAUSE THE WAIT IS GIVEN UP IN TWO PLACES (test audit, 22 Dec 2026). admin-app.js drops it when the
// member's records are READ and the box stayed hidden, and again on a member change. With one test — another member
// chosen — either line could be deleted alone and nothing failed (proved by mutation): the other covered for it. The
// same member's own later booking is the case only the first line answers; a member changed before the first records
// were read is the case only the second does.
// AND NO SLEEPS. It waited a fixed 800ms for the arrival's scroll to finish, and another 800ms before reading that the
// page had not moved — so a scroll issued late on a busy runner passed unseen. The page's scrolls are RECORDED instead
// (both of the deep link's are `scrollIntoView`, admin-deep-link.js): the arrival's is waited for, and a second scroll
// still armed is issued two frames after the render that shows the box, so three frames later the record answers for
// it whether or not the page has begun to move.
for (const later of /** @type {const} */ (['another member is chosen', 'the same member\'s leave is recorded',
    'another member is chosen before the first records are read'])) {
    test(`admin: a deep link to an AL box that never shows does not scroll the page when a later render shows it — ${later}`, async ({ page }) => {
        await page.clock.setFixedTime(new Date('2025-11-05T09:00:00Z'));   // before G. Miller's first Christmas leave row
        const me = /** @type {import('../roster-data.js').TeamMember} */ (teamMembers.find(m => m.name === 'G. Miller'));
        const other = /** @type {import('../roster-data.js').TeamMember} */ (/** @type {unknown} */ (inventedCea(17)));
        await serveInventedMember(page, inventedCea(17));
        /** Two days of leave that are LISTED: on timed turns, so they spend the allowance. @param {import('../roster-data.js').TeamMember} m */
        const leaveFor = (m) => {
            /** @type {any[]} */ const rows = [];
            for (const d = new Date(2025, 9, 6, 12); rows.length < 2; d.setDate(d.getDate() + 1)) {
                if (d.getDay() === 0 || !/^\d\d:\d\d-/.test(String(getBaseShift(m, d)))) continue;
                const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                rows.push({ id: `lv-${rows.length}`, memberName: m.name, date, type: 'annual_leave', value: 'AL', note: '' });
            }
            return rows;
        };
        const early = later === 'another member is chosen before the first records are read';
        await page.addInitScript(([rows, held]) => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            w.__E2E.docs = rows;
            if (held) w.__E2E.docsHeld = true;
            // Every scroll-into-view the page issues, and what it was issued on.
            w.__scrolledTo = [];
            const native = Element.prototype.scrollIntoView;
            Element.prototype.scrollIntoView = function (...args) {
                w.__scrolledTo.push(this.id || this.className);
                return native.apply(this, /** @type {any} */ (args));
            };
        }, /** @type {[any[], boolean]} */ ([later === 'the same member\'s leave is recorded' ? [] : leaveFor(other), early]));
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/admin.html#alBookedBox');
        if (early) {
            await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__E2E.docReads || 0), { message: 'premise: the first read is out, unanswered' }).toBeGreaterThan(0);
        } else {
            await page.waitForSelector('.day-row', { timeout: 10000 });
            await waitForReadsToLand(page, 'G. Miller’s records never landed');
        }
        await expect(page.locator('#alBookedBox'), 'premise: nothing listed, so the box never shows').toBeHidden();

        // The arrival's own scroll, to the card: issued, and the page at rest (the same place on two samples). Then back to
        // the top by way of somewhere else — an instant scroll to another place cancels a smooth one in every engine
        // (admin-deep-link.js), which one to where the page already is does not.
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__scrolledTo.length), { message: 'premise: the arrival scrolled to the card' }).toBe(1);
        let last = Number.NaN;
        await expect.poll(async () => {
            const y = await page.evaluate(() => Math.round(window.scrollY));
            const stopped = y === last;
            last = y;
            return stopped;
        }, { intervals: [150], timeout: 8_000, message: 'the arrival\'s scroll to the card never came to rest' }).toBe(true);
        await page.evaluate(() => { window.scrollTo(0, 1); window.scrollTo(0, 0); /** @type {any} */ (window).__scrolledTo.length = 0; });

        // The later render that shows the box.
        if (later === 'the same member\'s leave is recorded') {
            // As the store reads again after a booking, or on coming back to the page: the same member, now with leave.
            await page.evaluate(async (rows) => {
                /** @type {any} */ (window).__E2E.docs = rows;
                await (await import('./admin-overrides.js')).loadOverrides({ everyone: false, member: 'G. Miller' });
            }, leaveFor(me));
        } else {
            await page.locator('#fieldMember').selectOption(other.name);
            if (early) await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
        }
        await expect(page.locator('#alBookedBox'), 'premise: the leave now on record shows the box').toBeVisible();
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))));
        expect(await page.evaluate(() => /** @type {any} */ (window).__scrolledTo), 'the page was scrolled to a box nobody asked for').toEqual([]);
        expect(await page.evaluate(() => window.scrollY), 'and it has not moved').toBe(0);
    });
}

// The existing deep links name a CARD, and must behave exactly as they did — the v22.91 change
// walks up to the containing card, which for these is the target itself.
test('admin: the existing card deep link still opens that card', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html#book-annual-leave');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await expect(page.locator('#alBody')).toHaveClass(/(^|\s)open(\s|$)/);   // web-first, not a 400ms guess (test audit, 7 Nov 2026)
});

// ── THE AL AND ABSENCE PICKERS FOLLOW THE MEMBER (v23.42) ────────────────────────────────────────
// Change a Shift's member selection is mirrored into the Annual Leave and Absence pickers by
// `_setSelectValue`, which sets `option.selected` — no attribute mutated, no event fired. Since
// v23.36 the name a manager READS is the enhanced trigger, and it kept the previous person:
// measured as both cards naming "L. Spexample" after the page had moved every write path to
// "A. Haexample". A booking then goes to the right member under the wrong name, which is the exact
// failure the "Recording for <name>" row exists to prevent, reached from the other side.
// `#fieldMember` is asserted too, but it is the weak one: a real user's pick fires `change` on it,
// so it repaints either way. The two it mirrors INTO are the ones with no signal of their own.
test('admin: switching member carries the AL and Absence value holders with it', async ({ page }) => {
    // RE-POINTED AT v23.74, NOT WEAKENED. Written at v23.42 for the rule that a selection changed IN CODE must
    // announce itself, it checked that three trigger faces followed the member. Two of those triggers should never
    // have existed: `#alMember` and `#sickMember` are `hidden` value holders, and enhancing them built the phantom
    // member pickers the owner reported on 14 Sep 2026.
    // What those two selects HOLD is what the AL and Absence saves write to, so "they follow the member" is the most
    // consequential invariant on this page — its failure books somebody's leave against the wrong person. That is
    // asserted directly, alongside the v23.42 face rule for the one member control that is real, and the absence of a
    // visible trigger for the two that are not.
    const errors = collectFatalErrors(page);
    await seedSession(page);
    await page.goto('/admin.html');
    await expect(page.locator('#fieldMember')).toBeAttached();
    await expect(page.locator('#fieldMemberTrigger')).toBeVisible();

    const faces = () => page.evaluate(() => ['fieldMember', 'alMember', 'sickMember'].map(id => ({
        id,
        held: /** @type {HTMLSelectElement} */ (document.getElementById(id))?.selectedOptions[0]?.textContent?.trim() ?? '',
        face: document.querySelector(`#${id}Trigger .fieldpick-face`)?.textContent?.trim() ?? '',
    })));

    const before = await faces();
    expect(before.find(r => r.id === 'fieldMember')?.face, 'the one real member control starts consistent')
        .toBe(before.find(r => r.id === 'fieldMember')?.held);

    // Drive the page's own change handler, as picking a row in the sheet does.
    const moved = await page.evaluate(() => {
        const sel = /** @type {HTMLSelectElement} */ (document.getElementById('fieldMember'));
        const other = [...sel.options].find(o => o.value && o.value !== sel.value && !o.disabled);
        if (!other) return '';
        for (const o of sel.options) o.selected = (o === other);
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return other.value;
    });
    expect(moved, 'the roster should offer a second selectable member').not.toBe('');

    await expect.poll(async () => (await faces()).find(r => r.id === 'fieldMember')?.held)
        .toBe(moved);

    // ALL THREE must HOLD the new member — the two hidden ones are what the AL and Absence saves
    // read, so a stale value here is leave recorded against the previous person.
    for (const row of await faces()) {
        expect(row.held, `${row.id} should hold the newly chosen member`).toBe(moved);
    }
    // The v23.42 face rule, for the only member control a reader can actually operate.
    expect((await faces()).find(r => r.id === 'fieldMember')?.face,
        'the member control must NAME the member it now holds').toBe(moved);
    // And the two value holders must still be offering nobody a second way to change the member.
    for (const id of ['alMemberTrigger', 'sickMemberTrigger']) {
        await expect(page.locator(`#${id}`), `${id} is a phantom control over a hidden select`).toBeHidden();
    }
    expect(errors, 'Uncaught JS exceptions').toHaveLength(0);
});

// ── NO LEAVE FIGURE IS CUT OFF ON A NARROW PHONE (v23.45) ───────────────────────────────────────
// The AL banner's four stats sit on one flex row, and `flex: 1` will not shrink a box below its
// content: "ENTITLEMENT" is one unbreakable word, so the row demands a fixed 304px however narrow
// the viewport. `#book-annual-leave` is `overflow-x: hidden`, so the surplus was CUT, not scrolled
// — 38px lost at 320, 3px at 355, none from ~356, unchanged since v20.96. 359 is BELOW the fix's
// bound and above the break, so it passes either way: the teeth are at 320 and 340, and removing
// the media query fails exactly those two.
// Measured against the CARD's clip edge rather than the viewport, because the page itself never
// overflowed: `document.scrollWidth` stayed equal to `clientWidth` throughout, so the one number a
// layout guard usually watches said everything was fine while a label was being chopped.
// 360 and 414 are here as the other half of the assertion. The fix was a `max-width: 359px` query, and is
// now the same bound asked of the banner in em (29 Nov 2026, the test below); a query with the wrong bound
// would silently restyle widths that were never broken.
for (const w of [320, 340, 359, 360, 414]) {
    test(`admin: no annual-leave figure is clipped at ${w}px @layout`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.setViewportSize({ width: w, height: 900 });
        await seedSession(page, 'G. Miller');
        await page.goto('/admin.html');
        await expect(page.locator('#fieldMember')).toBeAttached();
        await page.evaluate(() => document.querySelectorAll('.card-body, [id$="Body"]')
            .forEach(b => b.classList.add('open')));
        await expect(page.locator('#alBanner')).toBeVisible();

        const r = await page.evaluate(() => {
            const card = document.getElementById('book-annual-leave');
            const clipRight = card.getBoundingClientRect().left + card.clientWidth;
            return {
                clipped: [...document.querySelectorAll('.al-banner-stat')]
                    .map(s => ({
                        label: s.querySelector('.stat-lbl')?.textContent?.trim() ?? '?',
                        over: Math.round(s.getBoundingClientRect().right - clipRight),
                    }))
                    .filter(s => s.over > 0),
                statCount: document.querySelectorAll('.al-banner-stat').length,
            };
        });
        expect(r.statCount, 'all four leave figures should be present').toBe(4);
        expect(r.clipped, `these stats are cut off by the card at ${w}px`).toEqual([]);
        expect(errors, 'uncaught JS on admin').toHaveLength(0);
    });
}

// ── …AND A PHONE'S LARGER TEXT GETS THE SAME 2×2 (polish, 29 Nov 2026) ─────────────────────────────
// Android's text size enlarges the type and leaves the window alone, so a 359px WIDTH query never fired on a
// 412px phone set to large text: four columns squeezed "2026 allowance" and its breakdown into five lines.
// The banner asks its own width in em now (admin.css, `@container al-banner`), so larger text on a wide
// phone takes the narrow phone's two rows of two — and the default size at 412px keeps one row of four.
test('admin: the leave figures go two by two under a phone\'s larger text, and stay four abreast without it @layout', async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 900 });
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await expect(page.locator('#fieldMember')).toBeAttached();
    await page.evaluate(() => document.querySelectorAll('.card-body, [id$="Body"]').forEach(b => b.classList.add('open')));
    await expect(page.locator('#alBanner')).toBeVisible();
    const rows = () => page.locator('.al-banner-stat').evaluateAll(els => new Set(els.map(e => Math.round(e.getBoundingClientRect().top))).size);
    expect(await rows(), 'default text at 412px: one row of four').toBe(1);
    await scaleText(page, 1.3);
    await expect.poll(rows, { message: 'larger text at 412px: two rows of two' }).toBe(2);
});

// ── THE OVER-LIMIT MESSAGE IS NOT CLIPPED EITHER (v23.78) ───────────────────────────────────────
// The guard above measures the four `.al-banner-stat` boxes and, with a member who is not over
// limit, `#alBannerWarn` is not even rendered — so a FIFTH element on that row was never measured
// by the test written to stop exactly this. It was a third flex item on a row whose stats refuse to
// shrink, so at 390px it collapsed to a sliver and the card's `overflow-x: hidden` cut it: the owner
// photographed "1 over limit" running one character per line down the right edge.
// This drives the real path — enough seeded leave to push the member genuinely negative — rather
// than unhiding the element, because `updateALBanner` deciding to SHOW it is half of what broke.
for (const w of [320, 360, 390]) {
    test(`admin: the over-limit message is not clipped at ${w}px @layout`, async ({ page }) => {
        await page.clock.setFixedTime(LEAVE_LIST_DAY);   // the banner counts the year the seeded leave is in
        await page.setViewportSize({ width: w, height: 900 });
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            // Every date in a three-month span; the ones that consume are well past any entitlement,
            // and the app does its own filtering — so this needs no roster knowledge to stay true.
            const docs = [];
            for (let d = new Date(2026, 1, 2); d < new Date(2026, 4, 1); d.setDate(d.getDate() + 1)) {
                const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                docs.push({ id: 'ol' + iso, memberName: 'G. Miller', date: iso, type: 'annual_leave', value: 'AL', note: '' });
            }
            /** @type {any} */ (window).__E2E = Object.assign(/** @type {any} */ (window).__E2E || {}, { docs });
        });
        await page.goto('/admin.html');
        await expect(page.locator('#fieldMember')).toBeAttached();
        await page.locator('#fieldMember').selectOption('G. Miller');
        await page.evaluate(() => document.querySelectorAll('.card-body, [id$="Body"]')
            .forEach(b => b.classList.add('open')));
        await expect(page.locator('#alBanner')).toBeVisible();

        // THE PREMISE, asserted rather than assumed: if the seeding stopped pushing him over, the
        // message would be hidden and every check below would pass by not looking.
        // OVER, NOT MINUS (owner, 25 Nov 2026): past the allowance the figure has no minus and its label
        // says "Over", as on the Calendar's leave panel (`balanceFace`, al-entitlement.js).
        await expect(page.locator('#alBannerLblRemaining'), 'the fixture must put the member OVER limit, or this tests nothing')
            .toHaveText('Over');
        const over = Number(await page.locator('#alBannerRemaining').textContent());
        expect(over, 'the figure is how far over, never a minus').toBeGreaterThan(0);
        await expect(page.locator('#alHeaderBalance'), 'and the collapsed card\'s chip says it the same way')
            .toHaveText(`2026: ${over} over`);
        const warn = page.locator('#alBannerWarn');
        await expect(warn).toBeVisible();
        await expect(warn).toHaveText(`${over} over allowance`);

        const box = await page.evaluate(() => {
            const card = document.getElementById('book-annual-leave');
            const el = document.getElementById('alBannerWarn');
            const r = el.getBoundingClientRect();
            // One client rect per LINE BOX, which counts wrapped lines exactly. `lineHeight` computes
            // to "normal" here, so dividing by it gives NaN — and NaN quietly fails every numeric
            // comparison, which is how a check like this passes for the wrong reason.
            const range = document.createRange();
            range.selectNodeContents(el);
            return { over: Math.round(r.right - (card.getBoundingClientRect().left + card.clientWidth)),
                     width: Math.round(r.width), lines: range.getClientRects().length };
        });
        expect(box.over, `the over-limit message is cut off by the card at ${w}px`).toBeLessThanOrEqual(0);
        // A sliver is the shape of the defect: wide enough for the words, and on one line.
        expect(box.width, 'the message was squeezed to a sliver').toBeGreaterThan(60);
        expect(box.lines, 'the message wrapped instead of taking its own line').toBeLessThanOrEqual(1);
    });
}

// 6 Nov 2026 review: leave written over a worked Boxing Day is free to SPEND, but the work it replaces
// earned a day in lieu (christmas-leave.js), which goes with it. The range card called that day
// "recorded at no cost" and costed the booking against the allowance before the save, so a member with
// one day left was booked two and ended a day over with no bar. The entry point, end to end: the
// records, the picked range, the preview's words and the bar Save raises.
test('admin: leave over a worked Boxing Day names the day in lieu it takes back, and the bar counts it', async ({ page }) => {
    test.setTimeout(40_000);
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    const me = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    // 32 days of 2026 leave already on record; with Boxing Day worked the allowance is 33, so one is left.
    /** @type {string[]} */ const leave = [];
    for (let d = new Date(2026, 0, 5); leave.length < 32; d.setDate(d.getDate() + 1)) {
        if (d.getDay() !== 0 && /^\d\d:\d\d-/.test(getBaseShift(me, d))) leave.push(iso(d));
    }
    expect(/^\d\d:\d\d-/.test(getBaseShift(me, new Date(2026, 11, 24))), 'premise: 24 Dec 2026 is a working day on G. Miller\'s line').toBe(true);
    const docs = [
        ...leave.map((date, i) => ({ id: 'al' + i, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' })),
        { id: 'bx', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '13:30-21:00', note: '', source: 'manual' },
    ];
    await seedSession(page, 'G. Miller');
    await page.addInitScript((d) => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = d; }, docs);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    await page.locator('#alRpNext').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-12-24"]').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-12-26"]').click();

    const preview = page.locator('#alPreview');
    await expect(preview).toContainText('Boxing Day recorded as leave, so the day of leave in lieu earned by working it is taken back', { timeout: 8_000 });
    await expect(preview, 'the worked Boxing Day is not "at no cost"').not.toContainText('recorded at no cost');
    await clickInView(page.locator('#alSaveBtn'));
    const bar = page.locator('#alConfirmBar');
    await expect(bar, 'one day left, and the save takes the day in lieu back: it ends one over').toHaveClass(/visible/);
    await expect(bar).toContainText('1 day over their 2026 annual leave allowance');
    // CANCEL PUTS FOCUS BACK ON THE SAVE THAT ASKED (whole-app check, Nov 2026): it was left on a hidden button.
    await page.locator('#alConfirmCancelBtn').click();
    await expect(bar).not.toHaveClass(/visible/);
    await expect(page.locator('#alSaveBtn')).toBeFocused();
});

/**
 * The leave card's over-allowance question, raised from the keyboard: the member's records leave one day of
 * the year's allowance, then a two-day booking (24 December and a worked Boxing Day) takes them over. The same
 * records as the test above; the bar is up with "Save anyway" focused when this returns.
 * @param {import('@playwright/test').Page} page
 */
async function askOverAllowanceFromKeyboard(page) {
    await page.clock.setFixedTime(new Date('2026-11-03T09:00:00Z'));
    const me = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    /** @type {string[]} */ const leave = [];
    for (let d = new Date(2026, 0, 5); leave.length < 32; d.setDate(d.getDate() + 1)) {
        if (d.getDay() !== 0 && /^\d\d:\d\d-/.test(getBaseShift(me, d))) leave.push(iso(d));
    }
    const docs = [
        ...leave.map((date, i) => ({ id: 'al' + i, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' })),
        { id: 'bx', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '13:30-21:00', note: '', source: 'manual' },
    ];
    await seedMemberSession(page, 'G. Miller');   // a real user, so "Save anyway" is not refused
    await page.addInitScript((d) => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = d; }, docs);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#alToggleHeader').click();
    await expect(page.locator('#alRangePicker')).toBeVisible();
    await page.locator('#alRpNext').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-12-24"]').click();
    await page.locator('#alRpGrid .rp-day[data-iso="2026-12-26"]').click();
    await expect(page.locator('#alSaveBtn')).toBeEnabled({ timeout: 8_000 });
    await page.locator('#alSaveBtn').focus();
    await page.keyboard.press('Enter');
    const bar = page.locator('#alConfirmBar');
    await expect(bar, 'premise: the booking ends a day over, so the question is asked').toHaveClass(/visible/);
    await expect(page.locator('#alConfirmSaveBtn'), 'premise: the question has the keyboard').toBeFocused();
    return bar;
}

// ESCAPE DECLINES THIS QUESTION TOO (4 Dec 2026). The discard question tells a keyboard user that Escape
// declines every question; the over-allowance bar ignored it, so the question looked stuck until Tab reached Cancel.
test('admin: Escape answers the over-allowance question as Cancel does, and hands focus back to Record', async ({ page }) => {
    test.setTimeout(40_000);
    const bar = await askOverAllowanceFromKeyboard(page);
    await page.keyboard.press('Escape');
    await expect(bar, 'Escape left the question up').not.toHaveClass(/visible/);
    await expect(page.locator('#alSaveBtn'), 'back to the control that asked').toBeFocused();
    await expect(page.locator('#alFeedback'), 'and nothing was recorded').not.toContainText('Recorded');
    await expect(page.locator('#alSaveBtn'), 'the range is kept, to change or record').toBeEnabled();
});

// …BUT ONE ESCAPE ANSWERS ONE QUESTION: with the drawer open over the bar, the key is the drawer's.
test('admin: with the drawer open over the over-allowance question, Escape closes the drawer and leaves the question', async ({ page }) => {
    test.setTimeout(40_000);
    await drawerAsDialog(page);   // the DRAWER over the question: a computer's rail is not one (admin-helpers.js)
    const bar = await askOverAllowanceFromKeyboard(page);
    await page.locator('#navMenuBtn').click();
    await expect(page.locator('#navPanel')).toHaveClass(/open/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#navPanel'), 'premise: Escape closed the drawer').not.toHaveClass(/open/);
    await expect(bar, 'one Escape answered two questions').toHaveClass(/visible/);
});

// THE KEYBOARD IS NOT LEFT ON THE HIDDEN "SAVE ANYWAY" (4 Dec 2026): its press disables and hides it,
// and the next Tab began from the bar's place near the top of the page. It goes back to Record, and — the save
// having cleared the range and disabled Record — on to the receipt, as the week grid's sticky Save does.
test('admin: after "Save anyway" on the leave card, focus is on the receipt, not the hidden button', async ({ page }) => {
    test.setTimeout(40_000);
    const bar = await askOverAllowanceFromKeyboard(page);
    await page.keyboard.press('Enter');
    await expect(page.locator('#alFeedback')).toContainText('Recorded');
    await expect(bar).not.toHaveClass(/visible/);
    await expect(page.locator('#alFeedback'), 'the line saying what happened has the keyboard').toBeFocused();
    expect(await page.evaluate(() => !!document.activeElement?.closest('#alConfirmBar')),
        'focus was left inside the hidden bar').toBe(false);
});

test('admin: after "Save anyway" on the week grid, focus is on the receipt, not the hidden button', async ({ page }) => {
    test.setTimeout(45_000);
    const TAKEN = [];
    for (const m of ['06', '07']) for (let d = 1; d <= 28; d++) TAKEN.push(`2026-${m}-${String(d).padStart(2, '0')}`);
    await page.clock.setFixedTime(new Date('2026-08-27T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');   // a real user, so the save is not refused
    await page.addInitScript((dates) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = dates.map((date, i) => ({ id: `al-${i}`, memberName: 'G. Miller', date,
            type: 'annual_leave', value: 'AL', note: '', source: 'manual' }));
    }, TAKEN);
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await page.locator('#fieldMember').selectOption('G. Miller');
    await page.locator('#fieldDate').evaluate((el) => {
        /** @type {HTMLInputElement} */ (el).value = '2026-11-16';
        el.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page.locator('#weekNavLabel')).toContainText(/Nov(?: 2026)?$/);
    await unfoldBulkBar(page);   // it opens folded on every screen (admin-week-head.js)
    await page.locator('#bulkSelAll').click();
    await page.locator('#bulkTypePills .pill-annual_leave').click();
    await page.locator('#bulkApplyBtn').click();
    for (const btn of await page.locator('.day-row .al-swap-btn').all()) {   // rest days: the warning, accepted
        if (await btn.isVisible()) await clickInView(btn);
    }
    await page.locator('#saveBtn').focus();
    await page.keyboard.press('Enter');
    const bar = page.locator('#alConfirmBar');
    await expect(bar).toHaveClass(/visible/);
    await expect(page.locator('#alConfirmSaveBtn'), 'premise: the question has the keyboard').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#formFeedback')).toContainText('✓');
    await expect(bar).not.toHaveClass(/visible/);
    await expect(page.locator('#formFeedback'), 'the receipt, once Save and the bar have gone').toBeFocused();
});

// THE ABSENCE TIP SAYS WHAT A SUNDAY IN THE RANGE BECOMES (whole-app check, Nov 2026; admin-2-4). "Skipped"
// alone was half of it: a Sunday rostered as work inside the range is written as a rest day, so its shift goes.
test('admin: the Record Absence tips say a Sunday rostered as work is set as a rest day', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.goto('/admin.html');
    await page.waitForSelector('.day-row', { timeout: 10000 });
    await openCardTips(page, 'sick-days');
    const tips = page.locator('#tipsLbBody');
    await expect(tips).toContainText('Rest days, Christmas Day and Boxing Day, and any day before the person joined (their start date) are skipped for you');
    await expect(tips).toContainText('A Sunday is never recorded as absence.');
    await expect(tips).toContainText('Where the base roster has a shift or a Spare day on a Sunday in the range, that Sunday is set as a rest day instead.');
    await expect(tips).toContainText('Before you save, the preview counts the days it skips and names any that need a look.');
});
