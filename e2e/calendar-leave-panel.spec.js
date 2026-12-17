/**
 * calendar-leave-panel.spec.js — the Calendar (index.html): the leave panel — its balance and what may
 * be shown of it, its year, its links, and Christmas leave.
 *
 * Split by feature out of calendar.spec.js on 25 Nov 2026, test for test and unchanged; what more than
 * one calendar-*.spec.js file needs is in calendar-helpers.js. Every file keeps the old file's
 * `beforeEach`, so each test still starts signed in as a member. The Calendar's access gate is
 * calendar-access.spec.js.
 */
import { test, expect } from './fixtures.js';
import { teamMembers, getBaseShift } from '../roster-data.js';
import { seedMember, seedCalendarMember, seedMemberSession, scaleText } from './helpers.js';
import { entitlementFor, entitlementNote } from '../al-entitlement.js';
import { setAllowanceFigures, clearAllowanceFigures } from '../al-allowance-figures.js';

// ── Calendar access ─────────────────────────────────────────────────────────────────────────────
// The Calendar opens only for a signed-in member (since the staff PIN was retired, 23 Nov 2026; from
// v20.12 the PIN opened it too), so a spec that simply loads index.html gets the sign-in card and none
// of the roster. Every test in this file is about what the Calendar DOES once it is open, not about
// the gate, so each page starts signed in as a member with no calendar picked on this device
// (`seedCalendarMember`) — the member's own calendar. Until the PIN went it started on a PIN viewer,
// whose `getSession()` was null; the tests that existed only for that state (the first-run prompt,
// the station PC's Team View and bug report) went with it. The gate itself is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

// ─── THE LEAVE PANEL'S LABELS LOSE THEIR TRACKING AT 320px (whole-app fix, 10 Nov 2026) ────────────
// The 320px rule that buys back the width of "ENTITLEMENT" sat ABOVE the label's own rule, so its
// tracking half lost on source order and had never applied. Measured against the 0.3px it has above.
// The labels are set in sentence case with no tracking (owner, 29 Nov 2026 — capitals were for the shift badges
// only), and the four figures still fit the card at 320px, where "ENTITLEMENT" once overran it.
test('calendar: the leave panel\'s labels are sentence case, untracked, and fit at 320px', async ({ page }) => {
    await seedMember(page);
    await seedMemberSession(page);
    const look = async (/** @type {number} */ width) => {
        await page.setViewportSize({ width, height: 700 });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#alBtn').click();
        await expect(page.locator('#alLightboxContent')).toBeVisible();
        return page.locator('#alLightboxContent').evaluate(panel => {
            const lbl = /** @type {Element} */ (panel.querySelector('.al-lb-lbl'));
            const cs = getComputedStyle(lbl);
            const box = panel.getBoundingClientRect();
            const over = [...panel.querySelectorAll('.al-lb-stat')].some(c => c.getBoundingClientRect().right > box.right + 0.5);
            return { transform: cs.textTransform, tracking: cs.letterSpacing, over };
        });
    };
    for (const width of [375, 320]) {
        const got = await look(width);
        expect(got.transform, `no capitals at ${width}px`).toBe('none');
        expect(['normal', '0px'], `no tracking at ${width}px`).toContain(got.tracking);
        expect(got.over, `the four figures fit the panel at ${width}px`).toBe(false);
    }
});

// …AND UNDER LARGER TEXT, NO FIGURE IS CUT (the Calendar drawing audit, 16 Dec 2026: D1). The four cells refused to shrink
// below their content, so the row grew wider than the card and the card clipped the last: "Allowance" at 320px from 1.3×,
// and at 1.5× the allowance "32" read "3". Now the row is four across where it fits and two by two where it does not
// (index-panels.css → .al-lb-stats). Every label and figure is measured against the row that clips it, and the shape is
// held: four on one line at the normal size, two by two where the audit measured the cut.
for (const [width, k, rows] of [[320, 1, 1], [375, 1.3, 1], [320, 1.3, 2], [360, 1.5, 2], [375, 1.5, 2], [412, 2, 2], [320, 2, 2]]) {
    test(`calendar: the leave panel's four figures are whole at ${width}px under ${k}× text, ${rows === 1 ? 'four across' : 'two by two'}`, async ({ page }) => {
        await seedMemberSession(page, 'G. Miller');
        await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
        await page.setViewportSize({ width, height: 800 });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#alBtn').click();
        await expect(page.locator('#alLightboxContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
        await expect(page.locator('.al-lb-stats')).not.toHaveClass(/is-pending/);
        if (k !== 1) await scaleText(page, k);
        const got = await page.locator('.al-lb-stats').evaluate(row => {
            const box = row.getBoundingClientRect();
            const cut = [...row.querySelectorAll('.al-lb-lbl, .al-lb-val')].map(el => {
                const range = document.createRange();
                range.selectNodeContents(el);
                const r = range.getBoundingClientRect();
                return { text: el.textContent, out: Math.max(box.left - r.left, r.right - box.right, box.top - r.top, r.bottom - box.bottom) };
            }).filter(t => t.out > 0.5).map(t => t.text);
            /** @type {Record<number, number>} */
            const perRow = {};
            for (const c of row.querySelectorAll('.al-lb-stat')) { const t = Math.round(c.getBoundingClientRect().top); perRow[t] = (perRow[t] || 0) + 1; }
            return { cut, shape: Object.keys(perRow).sort((a, b) => +a - +b).map(t => perRow[+t]) };
        });
        expect(got.cut, 'a label or figure the card cuts').toEqual([]);
        expect(got.shape, 'four across, or two by two — never three and one').toEqual(rows === 1 ? [4] : [2, 2]);
    });
}

// IN SATIN (the Calendar's only design since 2.11) the two panels are one white surface, wider than a phone as on it:
// the previous design's navy leave sheet over the glass day panel went with it. Held: both stand on the page's surface,
// opaque, with nothing blurred behind.
test('calendar: the leave panel and the day panel are Satin\'s one opaque surface', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seedMember(page);
    await seedMemberSession(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const surface = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.backgroundColor = 'var(--surface)';
        document.body.append(probe);
        const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c;
    });
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightboxContent')).toBeVisible();
    await expect(page.locator('#alLightboxContent')).toHaveCSS('background-color', surface);
    await expect(page.locator('#alLightboxContent')).toHaveCSS('backdrop-filter', 'none');
    await page.locator('#alLightboxClose').click();
    await page.locator('.calendar-day:not(.other-month)').nth(10).click();
    await expect(page.locator('#dayDetailContent')).toBeVisible();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('background-color', surface);
    await expect(page.locator('#dayDetailContent')).toHaveCSS('backdrop-filter', 'none');
});

// …BUT ON A PHONE THE TWO SHEETS SHARE ONE GROUND (owner, 29 Nov 2026: "we must be consistent"): rising from the same
// edge under the same handle, the leave sheet takes the day sheet's near-opaque navy glass rather than its own gradient.
test('calendar: on a phone the leave sheet and the day sheet wear one ground', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await seedMember(page);
    await seedMemberSession(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const ground = (/** @type {string} */ sel) => page.locator(sel).evaluate(el => {
        const cs = getComputedStyle(el);
        return { color: cs.backgroundColor, image: cs.backgroundImage, blur: cs.backdropFilter, grab: cs.getPropertyValue('--sheet-grab').trim() };
    });
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightboxContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    const leave = await ground('#alLightboxContent');
    await page.locator('#alLightboxClose').click();
    await expect(page.locator('#alLightbox')).toBeHidden();
    await page.locator('.calendar-day:not(.other-month)').nth(10).click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    const day = await ground('#dayDetailContent');
    expect(leave.image, 'the leave sheet kept its own gradient').toBe('none');
    expect(leave).toEqual(day);
});

// ── CHRISTMAS LEAVE (v25.37, owner 5 Nov 2026) ──────────────────────────────────────────────────
//
// The rules are unit-tested in christmas-leave.test.mjs and the grid's wiring in
// calendar-renderer.test.mjs. This is the half only a browser sees: the panel SAYS it, and the leave
// panel lists the day and counts the earned one — in 2027, the NEXT year's allowance (owner, 15 Nov
// 2026: the roster clerk says the day is valid for a year). The signed-in member's pattern has a late
// turn on both days in 2026; the fixture records that Boxing Day as worked, and nothing else.
// …AND A DAY TAKEN LATE THAT DECEMBER IS SPENT THERE (owner, 25 Nov 2026). With 2026's allowance used up, leave after
// Boxing Day takes the day in lieu in 2026, so 2027 does not hold it too. The panel for 2027 can only know that from
// 2026's whole year of leave, so its read starts at the first Christmas the rules apply to, not last Boxing Day.
test('christmas: leave after a worked Boxing Day, past the year\'s allowance, spends the day in lieu that December', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    const me = /** @type {any} */ (teamMembers.find(t => t.name === 'G. Miller'));
    const iso = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const timed = (/** @type {Date} */ d) => d.getDay() !== 0 && /^\d\d:\d\d-/.test(String(getBaseShift(me, d)));
    /** @type {string[]} */ const leave = [];
    for (let d = new Date(2026, 0, 5); leave.length < 32; d.setDate(d.getDate() + 1)) if (timed(d)) leave.push(iso(d));
    const late = [28, 29, 30, 31].map(day => new Date(2026, 11, day)).find(timed);
    expect(late, 'premise: a working day between 28 and 31 December 2026 on G. Miller\'s line').toBeTruthy();
    leave.push(iso(/** @type {Date} */ (late)));
    await page.addInitScript((days) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            ...days.map((date, i) => ({ id: 'al' + i, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '', source: 'manual' })),
            { id: 'bx', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw', value: '13:30-21:00', note: '', source: 'manual' },
        ];
    }, leave);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbYear')).toHaveText('2026');
    await expect(page.locator('#alLbEntitlement')).toHaveText('33');
    await expect(page.locator('#alLbRemaining')).toHaveText('0');
    await expect(page.locator('#alLbBreakdown'))
        .toHaveText('Allowance 33: includes 1 day in lieu for working Boxing Day 2026, taken on leave after it that December');
    await page.locator('#alLbNextYear').click();
    await expect(page.locator('#alLbYear')).toHaveText('2027');
    await expect(page.locator('#alLbEntitlement'), 'spent in December 2026, so not in 2027 as well').toHaveText('32');
    await expect(page.locator('#alLbBreakdown')).toBeHidden();
    // The read the 2027 panel made reached back to the first Christmas, which is what let it see 2026's leave.
    const asked = await page.evaluate(() => /** @type {any} */ (window).__E2E.whereCalls.filter((/** @type {any} */ w) => w[0] === 'date' && w[1] === '>=').map((/** @type {any} */ w) => w[2]));
    expect(asked.at(-1), 'the 2027 panel read from 26 December 2025, not from Boxing Day 2026').toBe('2025-12-26');
});

test('christmas: a day due at work is leave never counted, and a worked Boxing Day adds a day to the next year', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'bx', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw',
            value: '13:30-21:00', note: '', source: 'manual' }];
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const cell = (/** @type {string} */ day) => page.locator(`.calendar-day:not(.other-month)[data-detail-day="${day}"]`);
    const line = page.locator('#dayDetailChristmas');
    await expect(cell('Friday 25 December 2026')).toHaveAttribute('data-detail-shift-value', 'AL');
    await cell('Friday 25 December 2026').click();
    await expect(line).toBeVisible();   // the text alone is no proof: a hidden line still holds it
    await expect(line).toHaveText('Christmas Day: due at work, so this is annual leave. It does not come off the allowance.');
    // The pair names the turn the member was ROSTERED — never "Rest day", which `getBaseShift` makes the day.
    await expect(page.locator('#dayDetailChangeSaid')).toHaveText(/^Base roster Late shift 14:00-22:30, changed to /);
    await page.locator('#dayDetailClose').click();

    await expect(cell('Saturday 26 December 2026')).toHaveAttribute('data-detail-shift-value', 'RDW');
    await cell('Saturday 26 December 2026').click();
    await expect(line).toBeVisible();
    await expect(line).toHaveText('Boxing Day worked when due at work: one extra day of annual leave, in place of this one, can be taken from 27 December. If leave later in December 2026 runs past that year’s allowance, it covers that; otherwise it is added to the 2027 allowance.');
    await page.locator('#dayDetailClose').click();
    // An ordinary day says nothing about Christmas — absent means HIDDEN, not an empty line.
    await cell('Thursday 24 December 2026').click();
    await expect(line).toBeHidden();
    await page.locator('#dayDetailClose').click();

    // The leave panel lists Christmas Day as leave not counted. 2026's allowance is the contract
    // figure; 2027's is one higher, with its reason beside it naming the Boxing Day, or 33 would read
    // as a mistake beside a colleague's 32.
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbYear')).toHaveText('2026');
    await expect(page.locator('#alLbChristmas')).toHaveText('Christmas Day: annual leave that does not come off the allowance');
    await expect(page.locator('#alLbTaken')).toHaveText('0');
    await expect(page.locator('#alLbEntitlement')).toHaveText('32');
    await expect(page.locator('#alLbBreakdown')).toBeHidden();
    await page.locator('#alLbNextYear').click();
    await expect(page.locator('#alLbYear')).toHaveText('2027');
    await expect(page.locator('#alLbEntitlement')).toHaveText('33');
    await expect(page.locator('#alLbRemaining')).toHaveText('33');
    await expect(page.locator('#alLbBreakdown')).toBeVisible();
    await expect(page.locator('#alLbBreakdown')).toHaveText('Allowance 33: includes 1 day in lieu for working Boxing Day 2026');
    // A FULL-WIDTH LINE UNDER THE FIGURES (lightbox review, 22 Nov 2026), not a caption in the quarter-width
    // Entitlement cell, where a long note stretched all four figures to its height.
    const fit = await page.evaluate(() => {
        const note = /** @type {HTMLElement} */ (document.getElementById('alLbBreakdown')).getBoundingClientRect();
        const stats = /** @type {HTMLElement} */ (document.querySelector('.al-lb-stats')).getBoundingClientRect();
        return { below: note.top >= stats.bottom, share: note.width / stats.width };
    });
    expect(fit.below, 'the note sits under the four figures').toBe(true);
    expect(fit.share, 'and has the panel\'s width, not a quarter of it').toBeGreaterThan(0.6);
    await page.locator('#alLightboxClose').click();

    // Team Week View says the same about the same days — it asks the same resolver. Two weeks on
    // from today's: Sunday 20 to Saturday 26 December, so Friday is the sixth cell of his row.
    await page.locator('#teamViewBtn').click();
    await page.locator('#tvNextWeek').click();
    await page.locator('#tvNextWeek').click();
    await expect(page.locator('#tvWeekJump')).toContainText('20');
    const row = page.locator('tr', { has: page.locator('th.tv-name-col', { hasText: 'G. Miller' }) });
    await expect(row.locator('td.tv-cell').nth(5)).toHaveAttribute('aria-label', 'Annual Leave (Christmas, not counted)');
    await expect(row.locator('td.tv-cell').nth(6)).not.toHaveAttribute('aria-label', /Annual Leave/);
});

// ── A CACHE-SERVED LEAVE BALANCE IS REFUSED (Oct 2026 review) ───────────────────────────────────
// Offline, the year query is answered from whatever records the device happens to hold, and counting
// those overstates the leave left. The panel must say it could not load rather than show a figure.
test('calendar: the leave panel refuses a balance served from the offline cache', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'a1', memberName: 'G. Miller', date: '2026-03-04', type: 'annual_leave', value: 'AL', note: '' }];
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbError')).toBeVisible();
    await expect(page.locator('#alLbTaken')).toHaveText('—');
});

// …AND A BALANCE THIS DEVICE SAVED EARLIER IS LABELLED AS ONE until a read confirms it (10 Nov 2026,
// cal-ui-2). The saved copy has no age limit: the member who reads "6 left" from a copy saved before
// three more days were recorded must be told it was not checked — the month grid's words for the same
// state (CALENDAR_DATA.md 18) — rather than shown it as current, and the figures stay.
/** Seed a saved 2026 balance for whoever the seeded session names, that no read would produce: 20
 *  taken, 6 booked, of 32. It is kept in the member's own stored roster (calendar-snapshot.js, 16 Nov
 *  2026), the copy every sign-out deletes — a balance with no month beside it is still a copy. */
const seedSavedBalance = (/** @type {import('@playwright/test').Page} */ page) => page.addInitScript(() => {
    const member = JSON.parse(localStorage.getItem('myb_admin_session') ?? '{}').name;
    localStorage.setItem('myb_cal_snapshot', JSON.stringify({ v: 1, member, months: {}, leave: { 2026: { savedAt: Date.now(),
        stats: { taken: 20, booked: 6, entitlement: 32, breakdown: null, carry: null, christmas: null } } } }));
});

test('calendar: the leave panel labels a saved balance it could not check, and keeps it', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await seedSavedBalance(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbError')).toHaveText('Saved copy — couldn’t check for changes');
    await expect(page.locator('#alLbError')).toBeVisible();
    await expect(page.locator('#alLbTaken'), 'the saved figures stay').toHaveText('20');
    await expect(page.locator('#alLbRemaining')).toHaveText('6');
});

test('calendar: the leave panel says a saved balance is being checked, and drops that once it is', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await seedSavedBalance(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbTaken')).toHaveText('20');
    await expect(page.locator('#alLbError')).toHaveText('Saved copy — checking for changes…');
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await expect(page.locator('#alLbTaken'), 'the server\'s answer replaces the copy').toHaveText('0');
    await expect(page.locator('#alLbError')).toBeHidden();
});

// …AND A BALANCE IS THE READER'S OWN, AND GOES WITH THEM (16 Nov 2026). The panel used to keep one key per
// member and year, `myb_al_stats_<name>|<year>`, and nothing deleted one: a shared phone kept every balance
// anybody had opened on it. The balance now rides in the member's own stored copy (calendar-snapshot.js), so
// the old keys are swept on load, and a balance is saved only into the signed-in member's copy.
test('calendar: the leave panel keeps no balance outside the member\'s own copy, and sweeps the old keys', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page);
    await page.addInitScript(() => {
        localStorage.setItem('myb_al_stats_A. Colleague|2026', JSON.stringify({ taken: 1, booked: 1, entitlement: 30 }));
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbTaken'), 'premise: the read settled').toHaveText('0');
    const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('myb_al_stats_')));
    expect(keys, 'a retired per-member balance key survived the load').toEqual([]);
    const copy = await page.evaluate(() => JSON.parse(localStorage.getItem('myb_cal_snapshot') ?? 'null'));
    const session = await page.evaluate(() => JSON.parse(localStorage.getItem('myb_admin_session') ?? '{}').name);
    expect(copy?.member, 'the balance is saved into the signed-in member\'s own copy').toBe(session);
    expect(Object.keys(copy?.leave ?? {})).toEqual(['2026']);
});

// ── THE LEAVE PANEL'S YEAR AND ITS SECOND ROUTE (v24.46, owner) ─────────────────────────────────
// "As we are nearing the end of the year I would like to be able to tap right and see 2027's", and a
// second button to the recorded-leave list. The figures are asserted, not just the label: a year
// control that relabels the panel while still counting the old year is the failure worth catching.
test('calendar: the leave panel steps to next year and links to that year\'s recorded leave', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [
            { id: 'a1', memberName: 'G. Miller', date: '2026-03-04', type: 'annual_leave', value: 'AL', note: '' },
            // A whole working week, so at least one day costs entitlement whatever the roster
            // makes of any single date. Counted below as "not zero", which a relabel cannot fake.
            ...['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-04', '2027-03-05'].map((date, i) =>
                ({ id: 'b' + i, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '' })),
        ];
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();

    const year = page.locator('#alLbYear');
    const view = page.locator('#alLbViewLink');
    await expect(year).toHaveText('2026');
    await expect(view).toBeVisible();
    await expect(view).toHaveAccessibleName('Leave dates');   // its words: in Satin a hidden tile stands before them
    await expect(view).toHaveAttribute('href', 'admin.html?alYear=2026#alBookedBox');

    await page.locator('#alLbNextYear').click();
    await expect(year).toHaveText('2027');
    await expect(page.locator('#alLbTaken'), 'nothing in 2027 has been taken yet').toHaveText('0');
    await expect(page.locator('#alLbBooked'), 'the figures are 2027\'s, not a relabelled 2026').not.toHaveText(/^(0|…)$/);
    await expect(view).toHaveAttribute('href', 'admin.html?alYear=2027#alBookedBox');

    await page.locator('#alLbPrevYear').click();
    await expect(year).toHaveText('2026');
    await expect(page.locator('#alLbBooked')).toHaveText('0');
    await expect(page.locator('#alLbTaken')).toHaveText('1');

    // Reopening starts from the year the calendar shows again, not wherever the panel was left.
    await page.locator('#alLbNextYear').click();
    await expect(year).toHaveText('2027');
    await page.locator('#alLightboxClose').click();
    await expect(page.locator('#alLightbox')).not.toHaveClass(/open/);
    await page.locator('#alBtn').click();
    await expect(year).toHaveText('2026');
});

// ── THE LEAVE PANEL'S LINKS SHOW WHERE THE KEYBOARD IS (whole-app review, 10 Nov 2026) ──────────
// "Record leave" and "Leave dates" had no focus rule, so Tab gave them the app's NAVY fallback ring,
// drawn 2px out on the panel's navy glass — 1.0–1.8:1, no indicator at all — while every other control
// on the panel wears gold. calendar-controls-parity.test.mjs names the rule; this proves it wins.
// ─── A FOCUSED ARROW KEEPS ITS FOCUS AT THE LAST YEAR ─────────────────────────────────────────────
// `disabled` on the focused › at MAX_YEAR dropped keyboard focus to <body>, inside a modal: the next Tab
// started from the page behind it. The end is `aria-disabled` and a no-op, as #prevMonth is.
test('calendar: the leave panel\'s › keeps the keyboard focus when it reaches the last year', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    const year = page.locator('#alLbYear');
    const next = page.locator('#alLbNextYear');
    await expect(year).toHaveText('2026');
    await next.focus();
    for (const y of ['2027', '2028', '2029', '2030']) {
        await page.keyboard.press('Enter');
        await expect(year).toHaveText(y);
    }
    await expect(next).toHaveAttribute('aria-disabled', 'true');
    await expect(next, 'focus fell to <body> inside the modal').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(year, 'the last year\'s › still stepped').toHaveText('2030');
});

// IN SATIN (the Calendar's only design since 2.11) the panel is white and its links navy, so the ring is the navy one, set
// 2px off the link onto the white: the gold was the previous design's, for its navy glass.
test('calendar: the leave panel\'s two links take the navy focus ring, off the link on the white panel', async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbViewLink'), 'premise: the member\'s own panel shows both links').toBeVisible();
    const ringOf = (/** @type {string} */ token) => page.evaluate((t) => {
        const probe = document.body.appendChild(document.createElement('div'));
        probe.style.outline = `var(${t})`;
        const c = getComputedStyle(probe).outlineColor;
        probe.remove();
        return c;
    }, token);
    const navy = await ringOf('--focus-outline');
    expect(navy, 'premise: the gold and navy rings are two colours').not.toBe(await ringOf('--focus-outline-gold'));
    for (const name of ['Record leave', 'Leave dates']) {
        let ring = null;
        for (let i = 0; i < 12 && !ring; i++) {
            await page.keyboard.press('Tab');
            ring = await page.evaluate((n) => {
                const el = document.activeElement;
                // Its words, without the tile Satin stands before them (aria-hidden).
                const words = el ? [...el.childNodes].filter(c => !(c instanceof Element && c.getAttribute('aria-hidden') === 'true'))
                    .map(c => c.textContent).join('').trim() : '';
                if (!el?.matches('.al-lb-link') || words !== n) return null;
                const cs = getComputedStyle(el);
                return { style: cs.outlineStyle, width: cs.outlineWidth, colour: cs.outlineColor, offset: cs.outlineOffset };
            }, name);
        }
        expect(ring, `"${name}"`).toEqual({ style: 'solid', width: '2px', colour: navy, offset: '2px' });
    }
});

// ── WHOSE LEAVE IT IS (v25.50, owner, 7 Nov 2026) ──────────────────────────────────────────────
// "When I choose a name in calendar I can see their individual AL amounts, which is fine. But the AL
// calendar screen doesn't actually tell me whose AL I'm looking at." The panel now names the member on
// every open, from the member its figures are counted for. The failures worth catching are naming
// nobody, naming the SIGNED-IN member on a colleague's calendar, and naming whoever was chosen when the
// page loaded after the picker has moved — a name read once at init, which no single open can see.
test('calendar: the leave panel names whose leave it is, and follows the member picker', async ({ page }) => {
    // The colleague is chosen by SHAPE, not written down: this test seeds leave and reads a leave
    // figure, and the Pages mirror serves this file (payroll-anonymity.test.mjs).
    const colleague = /** @type {string} */ (teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.managerOnly
        && !m.startDate && m.name !== 'G. Miller')?.name);
    expect(colleague, 'premise: a colleague on the member picker').toBeTruthy();
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript((name) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        // A whole working week, so some of it costs leave whatever the colleague's pattern makes of any
        // single date (a rest day costs nothing, and the figure would read 0 for the wrong reason).
        w.__E2E.docs = ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06'].map((date, i) =>
            ({ id: 's' + i, memberName: name, date, type: 'annual_leave', value: 'AL', note: '' }));
    }, colleague);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const who = page.locator('#alLbWho');
    const dialog = page.locator('#alLightbox');
    await page.locator('#alBtn').click();
    await expect(who).toHaveText('G. Miller');
    // ...and the dialog's own name says it, so a screen reader hears whose balance it is on arrival.
    await expect(dialog).toHaveAttribute('aria-label', 'Annual Leave balance, G. Miller');
    await expect(page.locator('#alLbTaken'), 'the signed-in member has no leave in this fixture').toHaveText('0');
    await page.locator('#alLightboxClose').click();
    await expect(dialog).not.toHaveClass(/open/);

    // A colleague chosen in the picker, with no reload — the case the owner reported.
    await page.evaluate((name) => {
        const sel = /** @type {HTMLSelectElement} */ (document.getElementById('teamMemberSelect'));
        const opt = [...sel.options].find(o => o.textContent?.trim() === name);
        if (!opt) throw new Error(`${name} is not in the member picker`);
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, colleague);
    await page.locator('#alBtn').click();
    await expect(who).toHaveText(colleague);
    await expect(dialog).toHaveAttribute('aria-label', `Annual Leave balance, ${colleague}`);
    // The name and the figures belong to the same person: the colleague's March leave, not the
    // signed-in member's none.
    await expect(page.locator('#alLbTaken')).not.toHaveText(/^(0|…|—)$/);
});

// ── ON A PHONE THE LEAVE PANEL IS A BOTTOM SHEET (owner, 29 Nov 2026: "Do the annual leave panel") ─────────
//
// Exactly the day panel's sheet (e2e/calendar-day-detail.spec.js): 600px and narrower it rises from the bottom
// edge under the same handle, which closes it by a press or a drag down through the lightbox's own close; wider it
// is centred as before. One drag serves both (calendar-day-sheet.js, `wireSheetDrag`); the shape is index.css's.
// What differs is pinned too: it keeps its own solid navy (above), and it lifts no page, being opened from a button.

/** Open the leave panel at a size, and wait for it to finish rising. @param {import('@playwright/test').Page} page
 *  @param {{ width: number, height: number }} size */
async function openLeaveAt(page, size) {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightboxContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
}
const PHONE = { width: 375, height: 812 };
/** Press the handle and drag it down by `fraction` of the sheet's height — slowly when asked, as a fast short
 *  drag is a flick. The finger is left down. @param {import('@playwright/test').Page} page @param {number} fraction */
async function dragHandle(page, fraction, { slow = false } = {}) {
    const grab = await page.locator('#alLightboxGrab').boundingBox();
    const sheet = await page.locator('#alLightboxContent').boundingBox();
    if (!grab || !sheet) throw new Error('the sheet has no box');
    const x = grab.x + grab.width / 2, y = grab.y + grab.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
        await page.mouse.move(x, y + (sheet.height * fraction * i) / 8);
        if (slow) await page.waitForTimeout(40);   // paces the gesture; nothing waits on it
    }
    if (slow) await page.waitForTimeout(150);
    return sheet;
}

test('leave sheet: on a phone the panel is a sheet on the bottom edge, full width, shaped as the day panel’s', async ({ page }) => {
    await openLeaveAt(page, PHONE);
    /** The geometry both sheets must share, read off whichever is open. @param {string[]} sel  panel, ✕, handle */
    const shape = (sel) => page.evaluate(([p, c, g]) => {
        const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (document.querySelector(s));
        const el = q(p), r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        const x = q(c).getBoundingClientRect(), h = q(g).getBoundingClientRect(), bar = getComputedStyle(q(g), '::before');
        const veil = getComputedStyle(/** @type {Element} */ (el.parentElement));
        return { b: Math.round(r.bottom - innerHeight), l: r.left, r: r.right - innerWidth, top: cs.borderTopLeftRadius,
            foot: cs.borderBottomLeftRadius, edge: cs.borderBottomWidth, cap: cs.maxHeight, padT: cs.paddingTop, padB: cs.paddingBottom,
            closeTop: x.top - r.top, closeRight: r.right - x.right, grab: [h.top - r.top, h.left - r.left, r.right - h.right, h.height],
            bar: [bar.width, bar.height, bar.marginTop, bar.backgroundColor], dim: veil.backgroundColor, blur: veil.backdropFilter };
    }, sel);
    const leave = await shape(['#alLightboxContent', '#alLightboxClose', '#alLightboxGrab']);
    expect([leave.b, leave.l, leave.r], 'the sheet is not on the bottom edge, across the width').toEqual([0, 0, 0]);
    expect([leave.top, leave.foot, leave.edge], 'top corners rounded, bottom square, no bottom border').toEqual(['24px', '0px', '0px']);
    expect(leave.blur, 'the page is dimmed, not blurred').toBe('none');
    await expect(page.locator('#alLightboxGrab')).toBeVisible();
    await expect(page.locator('#alLightboxClose')).toHaveAccessibleName('Close');
    await expect(page.getByRole('dialog', { name: /^Annual Leave balance/ })).toBeVisible();
    // …and in every particular the day panel's sheet: the handle, the ✕ beside it, the cap, the padding, the dim.
    await page.locator('#alLightboxClose').click();
    await expect(page.locator('#alLightbox')).toBeHidden();
    await page.locator('.calendar-day:not(.other-month)').nth(1).click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    const day = await shape(['#dayDetailContent', '#dayDetailClose', '#dayDetailGrab']);
    for (const k of /** @type {const} */ (['b', 'l', 'r', 'top', 'foot', 'edge', 'cap', 'padT', 'padB', 'closeTop', 'closeRight', 'grab', 'bar', 'dim', 'blur'])) {
        expect(leave[k], `the leave sheet's ${k} is not the day sheet's`).toEqual(day[k]);
    }
});

for (const size of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }]) {
    test(`leave sheet: at ${size.width}px the panel is centred as before, with no handle`, async ({ page }) => {
        await openLeaveAt(page, size);
        const g = await page.locator('#alLightboxContent').evaluate(el => {
            const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
            return { cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2, w: r.width, vw: innerWidth, vh: innerHeight,
                foot: cs.borderBottomLeftRadius, edge: cs.borderBottomWidth, pad: cs.padding };
        });
        expect(Math.abs(g.cx - g.vw / 2), 'not centred across').toBeLessThanOrEqual(1);
        expect(Math.abs(g.cy - g.vh / 2), 'not centred down').toBeLessThanOrEqual(1);
        expect(g.w).toBe(340);
        expect([g.foot, g.edge, g.pad], 'in Satin (2.11) no edge line').toEqual(['24px', '0px', '32px 20px 28px']);
        await expect(page.locator('#alLightbox'), 'the centred panel dims the page, with no blur (Satin, 2.11)').toHaveCSS('backdrop-filter', 'none');
        await expect(page.locator('#alLightboxGrab')).toBeHidden();
        // IN SATIN (2.11) the two links stack, each a full-width row of the panel, 44px or more, its tile first.
        const [a, b] = await page.locator('.al-lb-link').evaluateAll(els => els.map(e => e.getBoundingClientRect()));
        expect(b.top, 'the links are not stacked').toBeGreaterThanOrEqual(a.bottom);
        expect([a.width, a.height >= 44, b.height >= 44], 'each a full row, 44px or more').toEqual([b.width, true, true]);
    });
}

// The leave panel is a centred flex column too, where the "more below" fade was drawn 0px wide (the day sheet's test).
test('leave sheet: on a phone the "more below" fade spans the sheet', async ({ page }) => {
    await openLeaveAt(page, PHONE);
    const g = await page.locator('#alLightboxContent').evaluate(el => {
        el.classList.add('has-more');
        const cs = getComputedStyle(el);
        return { w: parseFloat(getComputedStyle(el, '::after').width), inner: el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
    });
    expect(g.w, 'the fade is drawn narrower than the sheet’s content').toBeGreaterThanOrEqual(g.inner - 1);
});

test('leave sheet: dragging the handle down closes it as the ✕ does — focus back on the AL button, and no Back entry left', async ({ page }) => {
    await page.goto('/railcard-guide.html');                  // where the member came from
    await openLeaveAt(page, PHONE);
    const sheet = await dragHandle(page, 0.4);
    // Mid-drag the sheet follows the finger: 40% of its height down, off the bottom edge.
    const mid = await page.locator('#alLightboxContent').evaluate(el => el.getBoundingClientRect().top);
    expect(Math.abs(mid - (sheet.y + sheet.height * 0.4)), 'the sheet does not follow the finger').toBeLessThanOrEqual(2);
    await page.mouse.up();
    await expect(page.locator('#alLightbox')).toBeHidden();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id), 'focus did not come back to the AL button').toBe('alBtn');
    await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null), 'the panel’s Back entry was left behind').toBeNull();
    await expect.poll(() => page.evaluate(() => document.body.classList.contains('lb-open')), 'the page is still locked').toBe(false);
    await page.goBack();
    await expect(page, 'one Back leaves the Calendar: nothing was orphaned').toHaveURL(/\/railcard-guide\.html$/);
});

test('leave sheet: a short, slow drag of the handle snaps it back, and it stays open', async ({ page }) => {
    await openLeaveAt(page, PHONE);
    await dragHandle(page, 0.1, { slow: true });
    await page.mouse.up();
    await expect(page.locator('#alLightbox')).toHaveClass(/\bopen\b/);
    await expect(page.locator('#alLightboxContent'), 'the sheet did not snap back').toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    await page.waitForTimeout(300);   // the press that ended the drag was not taken for a tap on the handle
    await expect(page.locator('#alLightbox')).toHaveClass(/\bopen\b/);
    await page.locator('#alLightboxClose').click();
    await expect(page.locator('#alLightbox')).toBeHidden();
});

test('leave sheet: Tab never reaches the handle and a screen reader is never told of it — a tap on it still closes', async ({ page }) => {
    await openLeaveAt(page, PHONE);
    const grab = page.locator('#alLightboxGrab');
    await expect(grab).toHaveAttribute('aria-hidden', 'true');
    await expect(grab).toHaveAttribute('tabindex', '-1');
    expect(await page.locator('#alLightboxContent').ariaSnapshot(), 'the handle is in the accessibility tree').not.toMatch(/button "Close"[\s\S]*button "Close"/);
    /** @type {string[]} */ const stops = [];
    for (let i = 0; i < 10; i++) {
        await page.keyboard.press('Tab');
        stops.push(await page.evaluate(() => document.activeElement?.id || document.activeElement?.className || ''));
    }
    expect(stops, 'Tab stopped on the handle').not.toContain('alLightboxGrab');
    expect(stops, 'the ✕ is no longer a Tab stop').toContain('alLightboxClose');
    await grab.click();
    await expect(page.locator('#alLightbox')).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null)).toBeNull();
});

for (const key of ['Enter', 'Space']) {
    test(`leave sheet: ${key} on the ✕ closes it`, async ({ page }) => {
        await openLeaveAt(page, PHONE);
        await page.locator('#alLightboxClose').focus();
        await page.keyboard.press(key);
        await expect(page.locator('#alLightbox')).toBeHidden();
        await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null)).toBeNull();
    });
}

// The day sheet's thumb rule, on this sheet's two links: 44px, full width, one under the other — and on a colleague's
// calendar, where "Leave dates" is `hidden`, the sheet's `display` must not bring it back (page-visibility-parity).
test('leave sheet: the links are 44px, full width and stacked, and a hidden one stays hidden', async ({ page }) => {
    await openLeaveAt(page, PHONE);
    const g = await page.evaluate(() => {
        const box = (/** @type {Element} */ e) => e.getBoundingClientRect();
        const row = box(/** @type {Element} */ (document.querySelector('.al-lb-actions')));
        return { row: [row.left, row.right], links: [...document.querySelectorAll('.al-lb-link')].map(e => { const r = box(e); return [r.left, r.right, r.height, r.top, r.bottom]; }) };
    });
    expect(g.links).toHaveLength(2);
    for (const [l, r, h] of g.links) {
        expect([l, r], 'a link is not full width').toEqual(g.row);
        expect(h).toBeGreaterThanOrEqual(44);
    }
    expect(g.links[1][3], 'the two are not one under the other').toBeGreaterThanOrEqual(g.links[0][4]);
    await page.locator('#alLightboxClose').click();
    // A colleague chosen by SHAPE, as above (payroll-anonymity.test.mjs).
    const colleague = /** @type {string} */ (teamMembers.find(m => m.role === 'CEA' && !m.hidden && !m.managerOnly && m.name !== 'G. Miller')?.name);
    await page.evaluate((name) => {
        const sel = /** @type {HTMLSelectElement} */ (document.getElementById('teamMemberSelect'));
        const opt = [...sel.options].find(o => o.textContent?.trim() === name);
        if (!opt) throw new Error(`${name} is not in the member picker`);
        sel.value = opt.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
    }, colleague);
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbWho')).toHaveText(colleague);
    await expect(page.locator('#alLbViewLink'), 'a colleague’s panel offers no "Leave dates"').toBeHidden();
    await expect(page.locator('.al-lb-link').first()).toBeVisible();
});

// NO LIFT: the page rises only for the day sheet, which is about a day on it. The lift the last day panel left on the
// page (`--dd-lift` stays on `.container` until the next one) must not move the Calendar under the leave sheet.
test('leave sheet: the page behind it is not lifted, even after a day sheet lifted it', async ({ page }) => {
    await openLeaveAt(page, PHONE);
    await page.locator('#alLightboxClose').click();
    await expect(page.locator('#alLightbox')).toBeHidden();
    const last = page.locator('.calendar-day:not(.other-month)').last();
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    const lifted = () => page.locator('body > .container').evaluate(el => getComputedStyle(el).transform);
    await expect.poll(lifted, 'premise: the day sheet lifts the page').not.toBe('none');
    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#dayDetailLightbox')).toBeHidden();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLightboxContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    expect(await lifted(), 'the page rose under the leave sheet').toBe('none');
});

test('leave sheet: under reduced motion it appears and goes without sliding', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openLeaveAt(page, PHONE);
    // Satin's reduced motion is 0.01ms, not 0 (a transition that never runs fires no transitionend); either is no slide.
    expect(await page.locator('#alLightboxContent').evaluate(el => parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
});

// ── AN ALLOWANCE FROM THE CLERKS' SHEET (owner, 30 Nov 2026) ─────────────────────────────────────
// The panel reads the member's stored allowances beside their records (al-allowance-read.js): the figure, and
// the line that says where it came from, are the clerks', and the balance it saves for the next open carries
// them. Offline, the code's figure stands. Every member's figure is served, so no name is written here.
/** A stored 2026 figure for every member on the roster, as the leave sheet's Save writes them. @param {number} allowance */
const everybodys = (allowance) => teamMembers.map(m => ({ id: `2026_${m.name}`, memberName: m.name, year: 2026, allowance,
    source: 'leave_sheet', fileDigest: 'sha256:' + 'a'.repeat(64), setAt: 1_790_000_000_000, setBy: 'C. Admin' }));

test('calendar: the leave panel shows an allowance stored from the clerks’ sheet, its line, and keeps it in the saved balance', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page);
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window); w.__E2E = { ...(w.__E2E || {}), docs: [], docsByQuery: { alAllowances: rows } };
    }, everybodys(27));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbYear')).toHaveText('2026');
    await expect(page.locator('#alLbEntitlement')).toHaveText('27');
    await expect(page.locator('#alLbRemaining')).toHaveText('27');
    const name = await page.locator('#alLbWho').textContent();
    const member = /** @type {any} */ (teamMembers.find(m => m.name === name));
    setAllowanceFigures(everybodys(27), { years: [2026] });
    const note = entitlementNote({ member, year: 2026, overrides: [] });
    clearAllowanceFigures();
    expect(note, 'premise: a figure unlike the grade’s explains itself').toBeTruthy();
    await expect(page.locator('#alLbBreakdown')).toHaveText(`Allowance 27: ${String(note).charAt(0).toLowerCase()}${String(note).slice(1)}`);
    // The saved balance carries the stored figure: the next open, unable to read, still shows it.
    await page.locator('#alLightboxClose').click();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsFromCache = true; });
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbError')).toHaveText('Saved copy — couldn’t check for changes');
    await expect(page.locator('#alLbEntitlement')).toHaveText('27');
});

// …BUT NOT SILENTLY (review, 30 Nov 2026): the code's figure drawn as a confirmed balance, and saved over the copy that
// held the clerks', never corrected itself. It is said to be unchecked, and not saved.
test('calendar: offline, a stored allowance that cannot be read leaves the code’s figure, said to be unchecked', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page);
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [], docsByQuery: { alAllowances: rows }, failGetDocsByQuery: { alAllowances: true } };
    }, everybodys(27));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbYear')).toHaveText('2026');
    const name = await page.locator('#alLbWho').textContent();
    const member = /** @type {any} */ (teamMembers.find(m => m.name === name));
    await expect(page.locator('#alLbEntitlement')).toHaveText(String(entitlementFor(member, 2026, [])));
    await expect(page.locator('#alLbError'), 'the code’s figure is not a confirmed balance').toHaveText('Couldn’t check the allowance on the clerks’ leave sheet');
});

// …AND IT WAITS FOR THEM, briefly, when they answer after the records: drawn first and redrawn never, a figures
// read that landed inside the wait left the code's figure on screen for as long as the panel was open.
test('calendar: the leave panel waits for a stored allowance that answers after the records', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page);
    await page.addInitScript((rows) => {
        const w = /** @type {any} */ (window);
        w.__E2E = { ...(w.__E2E || {}), docs: [], docsByQuery: { alAllowances: rows }, docsDelayByQuery: { alAllowances: 800 } };
    }, everybodys(27));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbEntitlement')).not.toHaveText('…');
    expect(await page.locator('#alLbEntitlement').textContent(), 'the first figure drawn is the clerks’').toBe('27');
    await page.waitForTimeout(1200);
    await expect(page.locator('#alLbEntitlement')).toHaveText('27');
});
