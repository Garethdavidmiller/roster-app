/**
 * calendar-team-view.spec.js — the Calendar (index.html): Team Week View — the week it opens on, the
 * week jump, its table, its date row and its swipe hint. What more than one calendar-*.spec.js file
 * needs is in calendar-helpers.js. The Calendar's access gate is calendar-access.spec.js.
 */
import { test, expect, withInventedMember, withRosterRows } from './fixtures.js';
import { CONFIG, teamMembers, getBaseShift, getPatternShift, SHIFT_TIME_REGEX } from '../roster-data.js';
import { inventedRow } from '../test-fixtures/invented-members.mjs';
import { seedMember, seedCalendarMember, seedMemberSession, isTouchProject, scaleText, waitForPageAtRest } from './helpers.js';

// ── Calendar access ─────────────────────────────────────────────────────────────────────────────
// The Calendar opens only for a signed-in member (since the staff PIN was retired, 23 Nov 2026), so a
// spec that simply loads index.html gets the sign-in card and none of the roster. Every test in this
// file is about what the Calendar DOES once it is open, not about the gate, so each page starts signed
// in as a member with no calendar picked on this device (`seedCalendarMember`) — the member's own
// calendar. The gate itself is calendar-access.spec.js.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

// THE ROW TEAM VIEW MARKS AS THE READER'S OWN IS THE MEMBER SIGNED IN (17 Nov 2026) — through the page's
// own wiring (`ownName`), which the unit test cannot reach. It was the picker's member: a colleague's
// row on a colleague's calendar. Two current CEAs are
// taken from the roster by position, so no name is written here.
test('team view: the row marked as the reader\'s own is the member signed in, never the picker\'s', async ({ page }) => {
    const [me, colleague] = teamMembers.filter(m => !m.hidden && m.role === 'CEA');
    await seedMemberSession(page, me.name);
    await page.addInitScript((n) => localStorage.setItem('myb_roster_selected_member', n), colleague.name);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    const mine = page.locator('tr.tv-my-row th.tv-name-col');
    await expect(mine).toHaveCount(1);
    await expect(mine, 'the colleague the picker shows was marked as the reader').toHaveText(me.name);
});

// …AND TEAM VIEW'S WEEK FOLLOWS THE SAME RULE AS THE MONTH (16 Nov 2026). It kept the week it was on, so
// a phone resumed on Sunday morning showed last week with no today in it, while a reload opened on this
// week. A grid on the old today's week moves with the date; a browsed week stays, until the member has
// been away for longer than half an hour (calendar-state.js, BROWSED_MONTH_KEPT_MS) — then this week.
test('calendar: Team View follows the date to the new week, and returns to this week after a long absence', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 14, 23, 59, 0) });   // Saturday night
    await seedMember(page);
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    const week = page.locator('#tvWeekJump');
    await expect(week).toHaveText('8–14 Nov 2026');
    await page.clock.runFor('02:00');   // past local midnight: Sunday the 15th starts a new week
    await expect(week, 'the date turned and Team View stayed on last week').toHaveText('15–21 Nov 2026');
    await expect(page.locator('#tvBackToNow'), 'on this week there is no way back to offer').toBeHidden();

    const visibility = (/** @type {'hidden'|'visible'} */ state) => page.evaluate((v) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
    await page.locator('#tvNextWeek').click();
    await page.locator('#tvNextWeek').click();
    await expect(week).toHaveText('29 Nov–5 Dec 2026');
    await visibility('hidden');
    await page.clock.fastForward('10:00');
    await visibility('visible');
    await expect(week, 'ten minutes away took the member off the week they chose').toHaveText('29 Nov–5 Dec 2026');
    await visibility('hidden');
    await page.clock.fastForward('31:00');
    await visibility('visible');
    await expect(week, 'back after half an hour, still on a browsed week').toHaveText('15–21 Nov 2026');
});

// The Admin button opens Change a Shift on the week the reader was looking at, in Team View too, and Admin's Calendar
// pill brings them back to it: Team View restored on this week, whatever date the link named.
test('calendar: from Team View, Admin opens on the week on screen, and its Calendar pill returns to that week', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 11, 12, 0, 0) });
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    await page.locator('#tvNextWeek').click();
    await page.locator('#tvNextWeek').click();
    await expect(page.locator('#tvWeekJump')).toHaveText('22–28 Nov 2026');
    await page.locator('#adminBtn').click();
    await page.waitForURL(/admin\.html\?date=2026-11-22/);
    await expect(page.locator('.week-panel .day-row').first()).toBeVisible();
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's menu is always open
    await page.locator('.nav-panel-pill--calendar').click();
    await expect(page.locator('#tvWeekJump'), 'the week the link named').toHaveText('22–28 Nov 2026');
});

// Pay beside it still asked the month behind Team View, so a colleague reading December was handed November's payslip.
test('calendar: from Team View, Pay opens the payslip for the week on screen', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 10, 11, 12, 0, 0) });
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    for (let i = 0; i < 4; i++) await page.locator('#tvNextWeek').click();
    await expect(page.locator('#tvWeekJump')).toHaveText('6–12 Dec 2026');
    await page.locator('#payBtn').click();
    await page.waitForURL(/paycalc\.html\?month=2026-12/);
});

// The page's arrow/t/p shortcuts listen on `document`, so they heard keys another control had
// already handled (a grade tab's arrows changed the WEEK too) and browser chords (Alt+→ changed the
// month on top of "forward"; Ctrl+P printed twice).
test('calendar: a grade tab\'s arrows, and modified keys, do not reach the page shortcuts', async ({ page }) => {
    await seedMember(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const month = page.locator('.month-year');
    const before = await month.textContent();
    await page.locator('body').focus();
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Control+ArrowRight');
    await expect(month).toHaveText(/** @type {string} */ (before));
    await page.locator('#teamViewBtn').click();
    const week = page.locator('.team-week-text').first();
    await expect(week).toBeVisible();
    const weekBefore = await week.textContent();
    await page.locator('.grade-tab').first().focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('.grade-tab').nth(1)).toBeFocused();
    await expect(week).toHaveText(/** @type {string} */ (weekBefore));
});

// v25.43 made the team week's sideways-scrolling table a tab stop on a narrow screen, so that a
// keyboard can reach the days off the edge — and the page's own → handler then turned the key into
// next week, re-rendering the grid and moving focus to the Next button (7 Nov 2026 review). On the
// focused table the arrows are the table's: it scrolls, and the week stays.
test('calendar: → on the focused team week table scrolls it, and the week stays', async ({ page }) => {
    await seedMember(page);
    await seedMemberSession(page);
    await page.setViewportSize({ width: 375, height: 820 });
    await page.goto('/');
    await page.waitForSelector('#teamViewBtn');
    await page.locator('#teamViewBtn').click();
    const panel = page.locator('#gradeTabPanel');
    const week = page.locator('.team-week-text').first();
    await expect(week).toBeVisible();
    const weekBefore = await week.textContent();
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth),
        'the table must be wider than the screen, or this proves nothing').toBeGreaterThan(0);
    await panel.focus();
    await page.keyboard.press('ArrowRight');
    await expect(week).toHaveText(/** @type {string} */ (weekBefore));
    await expect(panel).toBeFocused();
    await expect.poll(() => panel.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
});

test('calendar: Team View opens on the grade of the name picked, and a tab the reader chooses stays chosen', async ({ page }) => {
    const ces = teamMembers.find(m => !m.hidden && m.role === 'CES');
    expect(ces, 'premise: the roster has a CES').toBeTruthy();
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamMemberSelect').selectOption({ label: ces.name });
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('#gradeTab-CES')).toHaveAttribute('aria-selected', 'true');
    // …and a tab the reader CHOOSES stays chosen when the view is opened again.
    await page.locator('#gradeTab-Dispatcher').click();
    await page.locator('#teamViewBtn').click();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('#gradeTab-Dispatcher')).toHaveAttribute('aria-selected', 'true');
});

// ─── THE TEAM VIEW'S WEEK LABEL MUST NOT SIT ON ITS ARROWS ───────────────────────────────────────
// Reported from a 412px phone: the full-month label ("30 August – 5 September 2026") measured 245px
// against a centre column of 167–237px, so it wrapped and — because the centre is `flex: 1` — its
// painted box ran flush against both arrows: "2026" sat against "← Prev". The label is now the short
// form the Admin week grid uses, and the row carries a gap, so the worst case is a tidy two lines.
for (const [width, fontPx] of [[320, 14], [360, 14], [390, 14], [412, 14], [412, 20]]) {
    test(`calendar: the team week label clears its arrows at ${width}px / ${fontPx}px text`, async ({ page }) => {
        // THE REPORTED WEEK, the longest label there is: on the real clock most weeks lie in one month, and in half the
        // months of the year a label back in full names passed the check below as well.
        await page.clock.setFixedTime(new Date('2026-09-03T10:00:00Z'));
        await seedMember(page);
        await seedMemberSession(page);
        await page.setViewportSize({ width, height: 820 });
        await page.goto('/');
        await page.waitForSelector('#teamViewBtn');
        if (fontPx !== 14) {
            await page.addStyleTag({ content:
                `.controls select, .controls button, .team-week-text, .tv-week-nav { font-size: ${fontPx}px !important; }` });
        }
        await page.locator('#teamViewBtn').click();
        await page.waitForSelector('.team-week-text');
        await waitForPageAtRest(page);

        const geo = await page.evaluate(() => {
            const b = (sel) => { const r = document.querySelector(sel).getBoundingClientRect();
                return { left: r.left, right: r.right }; };
            const label = b('.team-week-text');
            return {
                gapLeft:  label.left - b('#tvPrevWeek').right,
                gapRight: b('#tvNextWeek').left - label.right,
                text: document.querySelector('.team-week-text').textContent.trim(),
            };
        });

        expect(geo.gapLeft, `the week label touches ← Prev (${geo.gapLeft}px)`).toBeGreaterThanOrEqual(4);
        expect(geo.gapRight, `the week label touches Next → (${geo.gapRight}px)`).toBeGreaterThanOrEqual(4);
        // The SHORT form is what keeps it on one line at the widths staff actually use. Asserted on
        // the rendered text so a revert to full month names fails here rather than on a screenshot.
        expect(geo.text, 'the week label went back to full month names').toBe('30 Aug–5 Sep 2026');
    });
}

// The abbreviation above is a WIDTH decision. The screen-reader announcement has no width, so it
// keeps the full month — a spoken "Jul" would be a regression bought for a column it does not sit
// in. Asserted on the live region's text, which nothing visual can see.
test('calendar: the team week is ANNOUNCED with the full month name, not the on-screen short form', async ({ page }) => {
    await seedMember(page);
    await seedMemberSession(page);
    await page.setViewportSize({ width: 390, height: 820 });
    await page.goto('/');
    await page.waitForSelector('#teamViewBtn');
    await page.locator('#teamViewBtn').click();
    await page.waitForSelector('.team-week-text');
    await page.locator('#tvNextWeek').click();
    await expect.poll(() => page.locator('#ariaAnnouncer').textContent()).toMatch(/^Week of \d/);
    const spoken = await page.locator('#ariaAnnouncer').textContent();
    expect(spoken, `announced "${spoken}"`).toMatch(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/);
    expect(spoken, `announced the short form: "${spoken}"`).not.toMatch(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/);
});

// ── A STARTER'S TRAINING WEEKS (v25.40, owner 6 Nov 2026) ───────────────────────────────────────
// M. Caexample's weekdays from her start to 6 Nov are a bare 'TRG' in her BASE pattern
// (fixedRoster[3]) — "Training flavour with no shift times". The data is pinned in
// roster-data.test.mjs; this is what a member SEES, which no unit test reaches: the Training badge
// and no time in the cell, the full word on the panel, and the same day in Team Week. Until v25.40
// the Other family only ever arrived as an override, so a base Other day had never been drawn.
test('training weeks: a base Training day shows the badge and no time, on the calendar and in Team Week', async ({ page }) => {
    await withInventedMember(page, { name: 'M. Caexample', rosterType: 'fixed', currentWeek: 3 });
    await page.clock.setFixedTime(new Date('2026-10-14T09:00:00Z'));
    await seedMemberSession(page, 'M. Caexample');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const cell = (/** @type {string} */ day) => page.locator(`.calendar-day:not(.other-month)[data-detail-day="${day}"]`);
    const wed = cell('Wednesday 14 October 2026');
    await expect(wed).toHaveAttribute('data-detail-shift-value', 'TRG');
    await expect(wed).toHaveClass(/\bother-day\b/);
    await expect(wed.locator('.shift-badge')).toContainText('Train');
    await expect(wed.locator('.shift-time')).toHaveCount(0);       // no time: the whole of the ask
    await expect(cell('Saturday 17 October 2026')).toHaveAttribute('data-detail-shift-value', 'RD');

    await wed.click();
    await expect(page.locator('#dayDetailShiftWords')).toHaveText('Training');
    await expect(page.locator('#dayDetailShiftTime')).toBeHidden();
    await page.locator('#dayDetailClose').click();

    // Team Week asks the same resolver. Today's week runs Sunday 11 to Saturday 17 October, so
    // Wednesday is the fourth cell of her row.
    await page.locator('#teamViewBtn').click();
    const row = page.locator('tr', { has: page.locator('th.tv-name-col', { hasText: 'M. Caexample' }) });
    await expect(row.locator('td.tv-cell').nth(3)).toHaveAttribute('aria-label', 'Training');
    await expect(row.locator('td.tv-cell').nth(3)).toHaveText('🏷️ Train');
});

// A worked shift's label in Team Week reads as the Calendar's day panel does — "Early shift 06:00-14:00",
// never "early shift …" — one spelling, SHIFT_KIND_LABELS (whole-app review, 24 Nov 2026).
test('team week: a worked shift is labelled in the Calendar\'s words', async ({ page }) => {
    await withInventedMember(page, { name: 'M. Caexample', rosterType: 'fixed', currentWeek: 3 });
    await page.clock.setFixedTime(new Date('2026-10-14T09:00:00Z'));
    await seedMemberSession(page, 'M. Caexample');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    const worked = page.locator('td.tv-cell.tv-early, td.tv-cell.tv-late, td.tv-cell.tv-night');
    await expect(worked.first()).toBeVisible();
    const labels = await worked.evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    expect(labels.length).toBeGreaterThan(0);
    for (const l of labels) expect(l).toMatch(/^(Early|Late|Night) shift \d\d:\d\d-\d\d:\d\d$/);
});

// ── THE TEAM WEEK JUMP (v23.64) ───────────────────────────────────────────────
// Prev/Next move one week at a time, so the label is the only way to reach a week that is not
// adjacent. The RULES are elsewhere (`getSunday`, exercised by every render), so what is pinned here
// is the WIRING: that the label reaches the app's own picker at all, and that the week it lands on is
// the week containing the picked day rather than the one before it.
// TWO THINGS MAKE THE SECOND HALF BITE, and without either it passes with the bug in — measured,
// not assumed. The value holder is an `<input type="date">` whose value is a bare `YYYY-MM-DD`, and
// `new Date(str)` on one of those is UTC MIDNIGHT: the previous day anywhere behind UTC. So
//   · the context runs at UTC−11, because CI runs in UTC where the two parses agree; and
//   · the picked day is a SUNDAY, because sliding back one day only changes the WEEK there.
// With both, the buggy parse lands a week early and the label is visibly wrong. With the first cut
// of this test — UTC, an arbitrary day — swapping in `new Date(...)` passed.
test.describe('the team week jump', () => {
    test.use({ timezoneId: 'Pacific/Midway' });   // UTC−11, no DST

    test('calendar: the week label opens the app\'s own picker and lands on the picked week', async ({ page }) => {
        // A PINNED clock, mid-month. The picker draws only the month on screen, so a week that runs into the
        // next month is banded on its days in THIS month and no others — by design (date-picker.js). Run on the
        // live date, this test failed every week that straddles a month end: first on Mon 28 Sep 2026, when
        // Sun 27 Sep – Sat 3 Oct showed four banded days. Wed 16 Sep 2026 09:00 UTC is Tue 15 Sep 22:00 in
        // Midway, inside Sun 13 – Sat 19 Sep, as the Admin picker's own test pins it (admin-week-grid.spec.js).
        await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
        await seedMember(page);
        await seedMemberSession(page);
        await page.setViewportSize({ width: 390, height: 820 });
        await page.goto('/');
        await page.waitForSelector('#teamViewBtn');
        await page.locator('#teamViewBtn').click();
        await page.waitForSelector('.team-week-text');

        // The OS picker would not be in the page at all — this asserts the app drew its own.
        await page.locator('#tvWeekJump').click();
        await expect(page.locator('#datePickerLightbox')).toBeVisible();
        await expect(page.locator('#dpTitle')).toHaveText('Jump to a week');
        // Team View's week runs Sunday–Saturday, like Admin's, so its picker is the WEEK picker:
        // Sunday first, and the week on screen banded as one row of seven.
        expect((await page.locator('.dp-dow').allInnerTexts()).join(''), 'Sunday is the first column').toBe('SMTWTFS');
        await expect(page.locator('.dp-day.dp-inweek')).toHaveCount(7);

        // A Sunday ~10 weeks out: far enough that Prev/Next could not have produced it by accident,
        // and a Sunday for the reason in the header.
        const target = await page.evaluate(() => {
            const d = new Date(); d.setDate(d.getDate() + 70);
            while (d.getDay() !== 0) d.setDate(d.getDate() + 1);
            const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const sat = new Date(d); sat.setDate(sat.getDate() + 6);
            return { iso, sunDate: d.getDate(), satDate: sat.getDate() };
        });

        // The picker opens on the month the label is currently in, so walk forward to the target
        // month. Bounded, and it fails by name rather than spinning if the cell never appears.
        const cell = page.locator(`.dp-day[data-iso="${target.iso}"]`);
        for (let i = 0; i < 6 && await cell.count() === 0; i++) await page.locator('#dpNext').click();
        await expect(cell, `the picker never reached ${target.iso}`).toHaveCount(1);
        await cell.click();

        await expect(page.locator('#datePickerLightbox')).toBeHidden();
        const label = await page.locator('.team-week-text').innerText();
        // The label is "8–14 Sep 2026" or "29 Sep–5 Oct 2026" — both open with the Sunday's date and
        // carry the Saturday's, so both ends are checked without restating the formatter.
        expect(label, `week label after picking Sunday ${target.iso}`).toMatch(new RegExp(`^${target.sunDate}\\b`));
        expect(label).toContain(String(target.satDate));
    });

    // FOCUS FOLLOWS THE PICK (shared-ui-4). The pick rebuilds the week row, and Team View focuses the
    // NEW label in its `change` handler. The picker announced the pick while still open, so its focus
    // guard pulled that focus straight back into the closing picker — and it fell to <body> when the
    // picker hid, so the next Tab started from the top of the page.
    test('calendar: a week picked from the keyboard leaves focus on the rebuilt week label', async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a keyboard');
        await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
        await seedMember(page);
        await seedMemberSession(page);
        await page.goto('/');
        await page.waitForSelector('#teamViewBtn');
        await page.locator('#teamViewBtn').click();
        await page.waitForSelector('.team-week-text');
        await page.locator('#tvWeekJump').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#datePickerLightbox')).toBeVisible();
        await expect(page.locator('#dpGrid .dp-day:focus'), 'it opens on the chosen day').toHaveCount(1);
        // Home and End: the row's ends. Page Up and Down: a month, and 31 August's next month ends on the 30th.
        for (const [key, iso] of [['End', '2026-09-19'], ['Home', '2026-09-13'], ['PageUp', '2026-08-13'], ['ArrowDown', '2026-08-20'], ['ArrowDown', '2026-08-27'],
            ['End', '2026-08-29'], ['ArrowRight', '2026-08-30'], ['ArrowRight', '2026-08-31'], ['PageDown', '2026-09-30']]) {
            await page.keyboard.press(key);
            await expect(page.locator('#dpGrid .dp-day:focus'), key).toHaveAttribute('data-iso', iso);
        }
        await page.keyboard.press('ArrowDown');   // the same day, a week on
        await page.keyboard.press('Enter');
        await expect(page.locator('#datePickerLightbox')).toBeHidden();
        await expect(page.locator('.team-week-text')).toHaveText('4–10 Oct 2026');
        await expect(page.locator('#tvWeekJump'), 'focus is on the label the pick rebuilt, not on <body>').toBeFocused();
    });
});

// Team View opens on the month the reader is ON. `weekStartForMonth` is unit-tested in
// team-week-start.test.mjs; what NO unit test can see is `calendar-app.js` actually passing the
// `getDisplayedMonth` dep — the rule is optional by design (it falls back to today when the dep is
// missing), so dropping the call site restores the exact reported defect with every unit test green.
// Teeth-verified: deleting that one line from calendar-app.js fails this test and nothing else.
test('calendar: Team View opens on the month you were browsing, not the current week', async ({ page }) => {
    await seedMember(page);
    await seedMemberSession(page);
    await page.setViewportSize({ width: 390, height: 820 });
    await page.goto('/');
    await page.waitForSelector('#teamViewBtn');

    // Three months forward — past any week that today's week could reach by accident.
    const thisMonth = await page.locator('.month-year').innerText();
    for (let i = 0; i < 3; i++) await page.locator('#nextMonth').click();
    await expect(page.locator('.month-year')).not.toHaveText(thisMonth);
    const browsing = await page.locator('.month-year').innerText();

    await page.locator('#teamViewBtn').click();
    await page.waitForSelector('.team-week-text');
    const label = await page.locator('.team-week-text').innerText();

    // The expected week is derived from what the calendar SAYS it is showing, not from a second
    // copy of the month maths — so a heading that disagrees fails here rather than cancelling out.
    const want = await page.evaluate((heading) => {
        const [name, year] = heading.trim().split(/\s+/);
        const month = new Date(`${name} 1, ${year}`).getMonth();
        const first = new Date(Number(year), month, 1);
        const sun = new Date(first); sun.setDate(sun.getDate() - sun.getDay());
        // MONTH_ABB is MONTH_NAMES sliced to three, so the heading already carries it.
        return { sunDate: sun.getDate(), tail: `${name.slice(0, 3)} ${year}` };
    }, browsing);

    // The label opens with the Sunday's date and closes with the browsing month and year — the
    // Saturday of the week containing the 1st is always in that month, whichever side the Sunday
    // falls. Both ends together are what separates this week from today's.
    expect(label, `team week label while browsing ${browsing}`).toMatch(new RegExp(`^${want.sunDate}\\b`));
    expect(label, `team week label while browsing ${browsing}`).toMatch(new RegExp(`${want.tail}$`));
});

// ACROSS NEW YEAR (18 Nov 2026): the one week a year that starts in December and ends in January read
// "27 Dec–2 Jan 2027", putting 27 December in 2027. Both years now, on the label and in what is spoken.
test('calendar: a Team View week across New Year names both years, shown and spoken', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-18T09:00:00Z'));
    await seedMember(page);
    await page.goto('/?date=2027-01-05');
    await expect(page.locator('.month-year')).toHaveText('January 2027');
    await page.locator('#teamViewBtn').click();   // opens on the week holding 1 January
    await expect(page.locator('#tvWeekJump')).toHaveText('27 Dec 2026–2 Jan 2027');
    await page.locator('#tvPrevWeek').click();
    await expect(page.locator('#tvWeekJump'), 'a week inside one year keeps its one year').toHaveText('20–26 Dec 2026');
    await page.locator('#tvNextWeek').click();
    await expect.poll(() => page.locator('#ariaAnnouncer').textContent()).toBe('Week of 27 December 2026–2 January 2027');
    // TOO LONG FOR A NARROW PHONE'S ONE LINE, IT BREAKS BETWEEN THE DATES ("27 Dec 2026–2" over "Jan 2027", 27 Dec 2026),
    // its chevron beside the last one and not off by the arrow.
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(page.locator('#tvWeekJump')).toHaveText('27 Dec 2026–2 Jan 2027');
    expect(await page.locator('#tvWeekJump > span').evaluateAll(els => els.map(e => { const r = [...e.getClientRects()];
        return { words: e.textContent, lines: r.length, y: Math.round((r[0].top - /** @type {Element} */ (e.parentElement).getBoundingClientRect().top) / r[0].height) }; })))
        .toEqual([{ words: '27 Dec 2026–', lines: 1, y: 0 }, { words: '2 Jan 2027', lines: 1, y: 1 }]);
    // …and at twice the text on the narrowest phone, where one date is wider than the room between the arrows, it wraps rather than
    // print over them (`nowrap` did, 20px over each, and took a tap meant for the arrow).
    await page.setViewportSize({ width: 320, height: 640 });
    await scaleText(page, 2);
    await waitForPageAtRest(page);
    expect(await page.evaluate(() => {
        const box = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
        const words = [...document.querySelectorAll('#tvWeekJump > span')].map(e => e.getBoundingClientRect());
        return { left: Math.min(...words.map(r => r.left)) >= box('#tvPrevWeek').right, right: Math.max(...words.map(r => r.right)) <= box('#tvNextWeek').left };
    }), 'the week stands between its arrows').toEqual({ left: true, right: true });
});

// ── THE TEAM WEEK'S DATE ROW STAYS ABOVE THE NAMES ON A PHONE (7 Nov 2026, iPhone audit) ─────────
// `.team-table-wrap { overflow-x: auto }` makes the wrapper the header's scroll container, and the
// other axis then computes to `auto` too — so below 1024px, where nothing limited its height, the
// wrapper was as tall as the table, never scrolled, and the sticky date row went off the top with
// the page. A member reading the twentieth name had no day or date above the column. Now the
// wrapper is capped there and the names scroll under the date row inside it.
// The assertion that bites is "a name other than the first is directly under the date row": with
// the header gone off the screen, or moving WITH the names, the row beneath it is the first one at
// every size. Landscape is in the list because there the page must scroll as well, and every row
// still has to be reachable.
// THE DESKTOP HAD IT TOO (desktop audit, Nov 2026), whatever index.css's comment said: at 1366×650 the
// page scrolled 284px and the date row ended at −35px. And at 1920×1080, where the grade fits, the
// card ran 146px past its last name — so there the assertion is the other one: the box ends where the
// table does.
// IN SATIN (2.11) the table's cells stand 2px apart (`border-spacing`), so where the box has not scrolled the date row sits
// that far inside its top; scrolled, even by less than a row, it is held at the top itself.
for (const [width, height] of [[375, 667], [390, 844], [667, 375], [1366, 650], [1920, 1080]]) {
    test(`calendar: the Team View date row stays above the names as they scroll, at ${width}×${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#teamViewBtn').click();
        await expect(page.locator('.team-table tbody tr').nth(15), 'a grade long enough to need scrolling').toBeAttached();

        // The page as far down as it goes, and the names as far down as THEY go — together, the
        // furthest a member can scroll towards the last name.
        const g = await page.evaluate(() => {
            window.scrollTo(0, document.documentElement.scrollHeight);
            const wrap = /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap'));
            wrap.scrollTop = wrap.scrollHeight;
            const box = (/** @type {Element} */ e) => e.getBoundingClientRect();
            // A header CELL, not the thead: `position: sticky` moves the cells, and the thead's own
            // box stays where it was laid out.
            const head = box(/** @type {Element} */ (document.querySelector('.team-table thead th:nth-child(2)')));
            const w = box(wrap);
            const rows = [...document.querySelectorAll('.team-table tbody tr')];
            // Down the middle of the day's column nearest the middle, never of the box: that can be the 2px gap between two.
            // And two points, further apart than the gap between rows: one of them is on a row.
            const mid = w.left + w.width / 2;
            const x = [...document.querySelectorAll('.team-table thead th:not(:first-child)')].map(th => { const b = box(th); return b.left + b.width / 2; })
                .reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
            const under = [4, 8].map(d => document.elementFromPoint(x, head.bottom + d)?.closest('tr')).find(Boolean);
            const spacing = parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.team-table'))).borderSpacing.split(' ').pop() || '0');
            return { vh: innerHeight, head, w, spacing, last: box(rows[rows.length - 1]), under: under ? rows.indexOf(under) : -1,
                // Less than a row to scroll is not a scroll that can bring a name beneath the date row: at 390×844 Satin's
                // denser grade overruns its box by 13px, under one 20px row (2.11).
                fits: wrap.scrollHeight - wrap.clientHeight < rows[0].getBoundingClientRect().height, scrolled: wrap.scrollTop > 0,
                table: box(/** @type {Element} */ (document.querySelector('.team-table'))) };
        });
        expect(g.head.top, 'the date row is off the top of the screen').toBeGreaterThanOrEqual(0);
        expect(g.head.bottom, 'the date row is off the bottom of the screen').toBeLessThanOrEqual(g.vh);
        expect(Math.abs(g.head.top - g.w.top - (g.scrolled ? 0 : g.spacing)), 'the date row is not at the top of the box the names scroll in').toBeLessThanOrEqual(1);
        if (g.fits) {
            // A grade the screen has room for: nothing to scroll. SATIN'S ROWS ARE DENSER (2.11), so a tall phone holds the
            // whole CEA grade too; what must still scroll are the small screens, where the path below is the one tested. On a
            // phone the names' box takes what the card leaves (`flex: 1 1 0`, index-team.css), so a few pixels may stand
            // below the last name; on a computer the box ends where the table does (the 146px band of Nov 2026).
            expect(height, 'premise: the smallest screens cannot hold the whole grade').toBeGreaterThan(667);
            if (width > 1024) expect(Math.round(g.w.bottom - g.table.bottom), 'an empty band runs below the last name').toBeLessThanOrEqual(1);
            return;
        }
        expect(g.under, 'the first name is still under the date row — nothing scrolled beneath it').toBeGreaterThan(0);
        expect(g.last.bottom, 'the last name cannot be brought on screen').toBeLessThanOrEqual(Math.min(g.vh, g.w.bottom) + 1);
        expect(g.w.top, 'scrolled to the end, the box the names scroll in is still above the screen').toBeGreaterThanOrEqual(0);

        // The name column holds when the week scrolls sideways — the other sticky edge of the same
        // box. Held sideways the phone is wide enough for all seven days, so there is nothing to scroll.
        if (width > 600) return;
        const side = await page.evaluate(() => {
            const wrap = /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap'));
            wrap.scrollLeft = wrap.scrollWidth;
            const left = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            const names = document.querySelectorAll('.team-table tbody th.tv-name-col');
            return { scrolled: wrap.scrollLeft, wrap: left('.team-table-wrap'), name: names[names.length - 1].getBoundingClientRect(),
                headName: left('.team-table thead th.tv-name-col') };
        });
        expect(side.scrolled, 'the week did not need to scroll sideways at this width').toBeGreaterThan(0);
        expect(Math.abs(side.name.left - side.wrap.left), 'the name column scrolled away with the days').toBeLessThanOrEqual(1);
        expect(Math.abs(side.headName.left - side.wrap.left), 'the "Name" heading scrolled away').toBeLessThanOrEqual(1);
        expect(Math.abs(side.headName.top - side.wrap.top), 'the "Name" heading left the top edge').toBeLessThanOrEqual(1);
    });
}

/** Team View on a grade long enough to scroll, with the strips that can stand above its card answered. @param {import('@playwright/test').Page} page @param {number} width @param {number} height */
async function openLongGrade(page, width, height) {
    await page.setViewportSize({ width, height });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => { for (const k of ['myb_notif_prompt_done', 'myb_install_prompt_done']) { try { localStorage.setItem(k, '1'); } catch { /* private mode */ } } });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    for (const strip of ['#notifPrompt', '#installPrompt']) await expect(page.locator(strip), 'premise: no strip above the card').toBeHidden();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').nth(15), 'a grade long enough to need scrolling').toBeAttached();
}

// …and on PAPER the cap is lifted. A sheet is under 1024px wide, so the phone rule matches in print
// too, and a printed grade would stop at the first screenful of names, with nothing to say so.
test('calendar: a printed Team View is not cut to the phone\'s scroll box', async ({ page }) => {
    await openLongGrade(page, 375, 420);   // a box of 210px, under the printed table
    await page.emulateMedia({ media: 'print' });
    const h = await page.evaluate(() => ({
        wrap: /** @type {Element} */ (document.querySelector('.team-table-wrap')).getBoundingClientRect().height,
        table: /** @type {Element} */ (document.querySelector('.team-table')).getBoundingClientRect().height,
    }));
    expect(h.wrap, `the printed grade is cut to a ${Math.round(h.wrap)}px box of a ${Math.round(h.table)}px table`)
        .toBeGreaterThanOrEqual(h.table - 1);
    await page.emulateMedia({ media: 'screen' });
});

// …and on a phone a LONG grade's card takes all the room there is, its names running to its foot (owner's phone, 10 Nov
// 2026: the box's height was worked out beside the card, and wherever the two disagreed an empty band showed, 82px on that
// phone, whose page came out 55px taller than the screen; the second case makes a test browser's page so).
// THE STRIPS ARE ANSWERED FIRST: either stands above the card and soaks up the band, and with one on screen the old rule
// passed. THE BAND IS MEASURED to the card's last thing shown, and allowed the card's own foot (`--team-foot`). At 390×844
// the whole grade fits, so a 760px-tall window stands in; the floor, half a screen, has its own assertion.
for (const [width, height, taller] of [[360, 695, 0], [360, 695, 55], [390, 760, 0], [667, 375, 0]]) {
    test(`calendar: a long Team View grade fills its room at ${width}×${height}${taller ? `, the page ${taller}px taller than the screen` : ''}`, async ({ page }) => {
        await openLongGrade(page, width, height);
        if (taller) await page.addStyleTag({ content: `body { min-height: calc(100dvh + ${taller}px) !important; }` });
        const g = await page.evaluate(() => {
            const card = /** @type {Element} */ (document.querySelector('.team-view-container'));
            const shown = [...card.querySelectorAll('.team-table-wrap, .tv-scroll-hint')].filter(e => e.getBoundingClientRect().height > 0);
            const box = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            return { vh: innerHeight, room: box('.container').bottom, cardBox: card.getBoundingClientRect().bottom, last: shown[shown.length - 1].getBoundingClientRect().bottom,
                card: card.getBoundingClientRect().bottom - parseFloat(getComputedStyle(card).paddingBottom),
                wrap: box('.team-table-wrap').height, table: box('.team-table').height, pageH: document.documentElement.scrollHeight };
        });
        expect(g.table, 'premise: a grade taller than its box, or there is nothing to fill').toBeGreaterThan(g.wrap);
        if (taller) expect(g.pageH - g.vh, 'premise: the page is taller than the screen, as on the owner\'s phone').toBeGreaterThanOrEqual(taller - 1);
        expect(Math.round(g.card - g.last), 'an empty band runs under the last name, inside the card\'s foot').toBeLessThanOrEqual(1);
        expect(Math.round(g.room - g.cardBox), 'the card stops short of the page\'s foot, with names still to scroll to').toBeLessThanOrEqual(9);
        expect(g.wrap, 'the box is under half the screen: two or three rows where the screen is short').toBeGreaterThanOrEqual(g.vh / 2 - 1);
    });
}

// …AND A SHORT GRADE'S CARD ENDS UNDER ITS LAST NAME (owner, 26 Dec 2026): it filled the room for eight names as for thirty,
// so at 412×915 CES's stood over 424px of paper with nothing on it. The swipe line stands between the two.
for (const [width, height] of [[412, 915], [375, 667], [768, 1024]]) {
    test(`calendar: a short grade's card ends under its last name at ${width}×${height}`, async ({ page }, info) => {
        test.skip(!isTouchProject(info), 'the swipe line is a touch screen\'s');
        await page.setViewportSize({ width, height });
        await page.goto('/');
        await page.locator('#teamViewBtn').click();
        for (const grade of ['CES', 'Dispatcher']) {
            await page.getByRole('tab', { name: grade, exact: true }).click();
            const g = await page.evaluate(() => {
                const bottom = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect().bottom;
                const name = bottom('.team-table tbody tr:last-child'), line = document.querySelector('.tv-scroll-hint')?.getBoundingClientRect(), swipe = line?.height ? line : null;
                return { gap: swipe ? swipe.top - name : 0, foot: bottom('.team-view-container') - (swipe ? swipe.bottom : name), swipes: !!swipe, room: bottom('#calendarDisplay') - bottom('.team-view-container') };
            });
            expect(g.room, `${grade}: premise: the room is taller than the card, or there is no paper to leave empty`).toBeGreaterThan(40);
            expect(g.swipes, 'premise: the swipe line shows where the week is swiped').toBe(width < 600);
            expect(Math.max(g.gap, g.foot), `${grade}: paper with nothing on it under the last name, or under its swipe line`).toBeLessThanOrEqual(12);
        }
    });
}

// …and where the grade runs on below, the box's foot SAYS so (owner, 11 Dec 2026, a phone's screenshot: "Does the
// area immediately above the bottom menu panel look a bit strange?"). Once the swipe line has been dismissed for good
// (`myb_team_scroll_seen`), nothing stands under the box, and a row was sliced flat against the card's rounded foot,
// the names' white corners outside its curve. The foot fades while names lie below and not at the end, and in Satin
// the box's corners are the card's curve.
test('calendar: the Team View box fades its foot while names lie below, and ends on the card\'s curve', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('myb_team_scroll_seen', '1'); } catch { /* private mode */ } });
    await openLongGrade(page, 412, 790);
    const wrap = page.locator('.team-table-wrap');
    expect(await wrap.evaluate(w => w.scrollHeight > w.clientHeight + 2), 'premise: the grade is taller than its box').toBe(true);
    const mask = () => wrap.evaluate(w => getComputedStyle(w).maskImage || getComputedStyle(w).webkitMaskImage);
    await expect.poll(mask, { message: 'names lie below: the foot fades' }).toContain('gradient');
    await wrap.evaluate(w => { w.scrollTop = w.scrollHeight; });
    await expect.poll(mask, { message: 'at the end the last row stands whole' }).toBe('none');
    const g = await page.evaluate(() => {
        const card = /** @type {Element} */ (document.querySelector('.team-view-container'));
        const w = /** @type {Element} */ (document.querySelector('.team-table-wrap'));
        return { card: parseFloat(getComputedStyle(card).borderBottomLeftRadius), wrap: parseFloat(getComputedStyle(w).borderBottomLeftRadius),
            gap: card.getBoundingClientRect().bottom - w.getBoundingClientRect().bottom };
    });
    expect(g.wrap, 'the box\'s corner is the card\'s curve, less the gap between them').toBeCloseTo(g.card - g.gap, 0);
});

// …and on a laptop the card ends where the month does (laptop polish, 13 Nov 2026). From 1024px the box
// is capped at the window less what stands round it, written as a constant, and 280px left a 25px navy
// band under the card at every laptop size, where the month's key and the page's sides have 16px. The
// band is measured against the body's own bottom padding, not a number, and the page must not scroll:
// on Windows a fraction of a pixel over the window draws a scrollbar.
// IN SATIN (the Calendar's only design since 2.11) the five actions are a dock under the card, so the band measured is the
// card's foot to the dock's top. Without the rail (under 1200px) a masthead stands over the page as well, and the box's
// cap there is Satin's own (index-team.css → A COMPUTER WITHOUT THE RAIL): the shared 272px let the page scroll 39px.
// THE FLOOR: the box never goes under half the window, so on a window too short for the cap (1024×600, without the rail)
// the floor is what sets it, and the page scrolls by the few pixels the floor adds — held under 5% of the window.
// BESIDE THE RAIL the dock keeps the window's foot in both views (owner, 16 Dec 2026), so the box's cap there is Satin's
// own too (259px), or the card stops 13px short of the dock that the month reaches.
for (const [width, height] of /** @type {const} */ ([[1024, 600], [1024, 700], [1280, 593], [1366, 650], [1536, 735]])) {
    test(`calendar: on a laptop the Team View card ends where the month does, ${width}×${height}`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a laptop window');
        await openLongGrade(page, width, height);
        const g = await page.evaluate(() => {
            const box = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
            return { vh: innerHeight, below: box('.sp-bar').top - box('.team-view-container').bottom,
                pad: parseFloat(getComputedStyle(document.body).paddingBottom),
                wrap: box('.team-table-wrap').height, table: box('.team-table').height, pageH: document.documentElement.scrollHeight };
        });
        expect(g.table, 'premise: a grade taller than its box, so the cap is what sets the card').toBeGreaterThan(g.wrap);
        if (Math.abs(g.wrap - g.vh / 2) <= 1) expect(g.pageH - g.vh, 'on its floor the box scrolls the page by a few pixels at most').toBeLessThan(g.vh * 0.05);
        else expect(g.pageH, 'the page does not scroll').toBeLessThanOrEqual(g.vh);
        expect(g.below, `the band between the card and the dock is ${g.below.toFixed(1)}px, the page's own margin is ${g.pad}px`).toBeLessThanOrEqual(g.pad + 2);
        expect(g.below).toBeGreaterThanOrEqual(g.pad);
    });
}

// …and its help is reachable whole there. It is the app's shared white Tips panel (owner: every ? looks
// the same), which scrolls on a short window as every other page's does — so what must hold is the shared
// panel's own promise: it stays inside the window, and scrolled to its end its title and ✕ are still in
// sight, so nothing reads as cut off with no way out.
for (const [width, height] of /** @type {const} */ ([[1280, 593], [1366, 650]])) {
    test(`calendar: on a laptop the Team View help stays in the window, its title in sight when scrolled, ${width}×${height}`, async ({ page }, info) => {
        test.skip(isTouchProject(info), 'a laptop window');
        await page.setViewportSize({ width, height });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#teamViewBtn').click();
        await page.locator('#teamHelpBtn').click();
        await expect(page.locator('#tipsLightbox')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#tipsLbTitle')).toHaveText('Team Week View');
        const g = await page.locator('#tipsLightboxContent').evaluate(el => {
            el.scrollTop = el.scrollHeight;
            const r = el.getBoundingClientRect();
            const t = /** @type {HTMLElement} */ (document.getElementById('tipsLbTitle')).getBoundingClientRect();
            return { top: r.top, bottom: r.bottom, vh: innerHeight, titleTop: t.top };
        });
        expect(g.top, 'the panel starts inside the window').toBeGreaterThanOrEqual(0);
        expect(g.bottom, 'the panel ends inside the window').toBeLessThanOrEqual(g.vh);
        expect(g.titleTop, 'scrolled to its end, the title is still at the top of the panel').toBeGreaterThanOrEqual(g.top);
    });
}

// THE COLOUR KEY WRAPS INSIDE THE PANEL ON A PHONE (29 Nov 2026). Its entries were `nowrap`, so "Rest Day Working —
// overtime on a rest day" ran off the panel's right edge at 375px, cut mid-word. Every element of the Tips panel, the
// key's entries included, now ends inside the panel at 320, 375 and 414.
for (const width of [320, 375, 414]) {
    test(`calendar: Team View's ? panel — nothing runs past its right edge at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#teamViewBtn').click();
        await page.locator('#teamHelpBtn').click();
        await expect(page.locator('#tipsLightbox')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#tipsLightboxContent .team-info-key-item').first(), 'premise: the colour key is drawn').toBeVisible();
        const over = await page.locator('#tipsLightboxContent').evaluate(panel => {
            const edge = panel.getBoundingClientRect().left + panel.clientLeft + panel.clientWidth;   // inside the border, by the scrollbar
            return [...panel.querySelectorAll('*')]
                // The sticky title strip is full-bleed BY DESIGN (negative margins to the panel's padding edge), so beside a
                // classic scrollbar it reaches under it; its contents are still checked, it alone is not.
                .filter(el => el.getClientRects().length && !el.closest('.lb-close') && !el.matches('.tips-lb-top'))
                .filter(el => el.getBoundingClientRect().right > edge + 1)
                .map(el => `${el.className || el.tagName}: ${(el.textContent || '').trim().slice(0, 40)}`);
        });
        expect(over, 'these run past the panel’s right edge').toEqual([]);
    });
}

// …and a scroll DOWN the names is not the swipe the hint asks for (7 Nov 2026). With the box capped,
// the names scroll inside it, and the hint ("← Swipe table to see all 7 days →") was retired by the
// first scroll of any kind — so somebody reading down the list lost it, for good, before the week had
// ever moved. So was the APP's own move: it brings today into view (a pixel or two even on a Sunday)
// and puts the week back after a grade switch, and either retired the hint within a frame, unread.
// EACH STEP WAITS UNTIL THE BOX'S SCROLL EVENT HAS BEEN DELIVERED, never for a fixed time. WebKit
// delivers it late — measured: nothing two frames after the scroll, the event by 600ms, and one event
// per box however many moves came before it — so on the iPhone engine a fixed wait could read the
// hint before the app had heard the scroll: a "keeps the hint" step passed without testing anything,
// and the swipe that should retire it failed.
test('calendar: scrolling down the Team View names keeps the swipe hint; scrolling across the week retires it', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.clock.setFixedTime(new Date('2026-11-12T09:00:00Z'));      // a Thursday: the open scrolls to today
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    /** Arm a wait for the next scroll event on the box a step is about: the one there now, or with
     *  `fresh` the one the app is about to draw. It is caught on its way down (capture) and answered a
     *  task later, so the app's own listener on the box has run by the time it resolves; false if
     *  none comes. @param {boolean} fresh */
    const armScrollWait = (fresh) => page.evaluate((freshBox) => {
        const before = document.querySelector('.team-table-wrap');
        /** @type {any} */ (window).__boxScrolled = new Promise((resolve) => {
            /** @param {Event} e */
            const on = (e) => {
                const box = e.target;
                if (!(box instanceof Element) || !box.classList.contains('team-table-wrap')) return;
                if (freshBox ? box === before : box !== before) return;
                document.removeEventListener('scroll', on, true);
                setTimeout(() => resolve(true), 0);
            };
            document.addEventListener('scroll', on, true);
            setTimeout(() => { document.removeEventListener('scroll', on, true); resolve(false); }, 5000);
        });
    }, fresh);
    const scrollHeard = () => page.evaluate(() => /** @type {any} */ (window).__boxScrolled);
    const state = () => page.evaluate(() => ({
        seen: localStorage.getItem('myb_team_scroll_seen'),
        hidden: /** @type {HTMLElement} */ (document.querySelector('.tv-scroll-hint')).style.display === 'none',
        top: /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap')).scrollTop,
    }));

    await armScrollWait(true);
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').nth(15)).toBeAttached();
    expect(await scrollHeard(), 'premise: the open brought today into view, and the box reported it').toBe(true);
    expect(await state(), 'the app bringing today into view retired the hint').toMatchObject({ seen: null, hidden: false });

    await armScrollWait(false);
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap')).scrollTop = 200; });
    expect(await scrollHeard(), 'premise: the box reported the scroll down the names').toBe(true);
    const down = await state();
    expect(down.top, 'premise: the names scrolled inside the box').toBeGreaterThan(0);
    expect(down, 'a scroll down the names retired the swipe hint').toMatchObject({ seen: null, hidden: false });

    // A grade tab re-draws the grid, and the app puts the week back where it was — its own move again.
    await armScrollWait(true);
    await page.locator('.grade-tab.active').click();
    await expect(page.locator('.team-table tbody tr').nth(15)).toBeAttached();
    expect(await scrollHeard(), 'premise: the app put the week back, and the new box reported it').toBe(true);
    expect(await state(), 'the app putting the week back after a grade switch retired the hint').toMatchObject({ seen: null, hidden: false });

    await armScrollWait(false);
    await page.evaluate(() => { /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap')).scrollLeft = 120; });
    expect(await scrollHeard(), 'premise: the box reported the scroll across the week').toBe(true);
    expect(await state(), 'a scroll across the week did not retire the hint').toMatchObject({ seen: '1', hidden: true });
});

// …and the hint is for a table that SCROLLS (desktop audit follow-up, Nov 2026). `touch-only` showed
// it on any coarse pointer, so a tablet, a phone on its side or a touch laptop — seven days that fit —
// was told to swipe a table that does not move. It shows only while the box overflows: measured as the
// week is drawn, so the line arrives hidden rather than showing for a frame, and again whenever the box
// changes size, which the steps below do in place, with no redraw between. And a change of size is not
// the member's swipe: widening clamps the box's scroll back to the start, which retired the hint for
// good on a tablet that had only been turned round. Each scroll step waits for its event, as above.
test('Team View: the swipe hint shows only while the week is wider than its box', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'the hint is touch-only UI');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date('2026-11-12T09:00:00Z'));      // a Thursday: the open scrolls to today
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const wrap = page.locator('.team-table-wrap');
    const hint = page.locator('.tv-scroll-hint');
    const overflows = () => wrap.evaluate(w => w.scrollWidth > w.clientWidth + 1);
    const retired = () => page.evaluate(() => localStorage.getItem('myb_team_scroll_seen'));
    /** Arm a wait for the next scroll the week's box reports, answered a task later so the app's own
     *  listener has run by then; false if none comes. */
    const armScrollWait = () => page.evaluate(() => {
        /** @type {any} */ (window).__boxScrolled = new Promise((resolve) => {
            /** @param {Event} e */
            const on = (e) => {
                if (!(e.target instanceof Element) || !e.target.classList.contains('team-table-wrap')) return;
                document.removeEventListener('scroll', on, true);
                setTimeout(() => resolve(true), 0);
            };
            document.addEventListener('scroll', on, true);
            setTimeout(() => { document.removeEventListener('scroll', on, true); resolve(false); }, 5000);
        });
    });
    const scrollHeard = () => page.evaluate(() => /** @type {any} */ (window).__boxScrolled);

    await armScrollWait();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').first()).toBeAttached();
    expect(await scrollHeard(), 'premise: the open brought Thursday into view, and the box reported it').toBe(true);
    expect(await overflows(), 'premise: on a phone the seven days are wider than the screen').toBe(true);
    await expect(hint, 'a phone is told how to see the rest of the week').toBeVisible();

    await armScrollWait();
    await page.setViewportSize({ width: 1366, height: 1024 });                  // the same box, widened
    expect(await scrollHeard(), 'premise: widened, the box clamped its scroll back to the start and said so').toBe(true);
    expect(await overflows(), 'premise: widened, the week fits its box').toBe(false);
    await expect(hint, 'widened in place, the box stopped scrolling, and the hint went with it').toBeHidden();
    expect(await retired(), 'the box clamping its scroll on a resize was taken for the member\'s swipe').toBeNull();

    // A wide touch screen from the first draw: back to the month, then into the week again, recording
    // each hint the week draws as it arrives — after the render, before any frame could paint it.
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.evaluate(() => {
        const arrivals = /** @type {boolean[]} */ ((/** @type {any} */ (window)).__hintArrivals = []);
        new MutationObserver((records) => {
            for (const r of records) for (const n of r.addedNodes) {
                if (!(n instanceof Element)) continue;
                const h = n.matches('.tv-scroll-hint') ? n : n.querySelector('.tv-scroll-hint');
                if (h) arrivals.push(/** @type {HTMLElement} */ (h).hidden);
            }
        }).observe(document.body, { childList: true, subtree: true });
    });
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('.team-table tbody tr').first()).toBeAttached();
    expect(await overflows(), 'premise: drawn at 1366px, the week fits').toBe(false);
    await expect(hint, 'a table that does not scroll is not offered a swipe').toBeHidden();
    const arrivals = await page.evaluate(() => /** @type {any} */ (window).__hintArrivals);
    expect(arrivals.length, 'premise: the week drew its hint').toBeGreaterThan(0);
    expect(arrivals, 'the hint arrived showing, to be taken away a frame later').not.toContain(false);

    await page.setViewportSize({ width: 390, height: 844 });                    // and narrowed in place
    await expect.poll(overflows, { message: 'premise: narrowed, the week overflows again' }).toBe(true);
    await expect(hint, 'narrowed in place, the table scrolls again and the hint is back').toBeVisible();
    expect(await retired(), 'nothing on the way was the member\'s swipe').toBeNull();
});

// ─── "WHO’S ON WITH ME" (owner, 27 Nov 2026) ─────────────────────────────────────────────────────────
// The day panel's button on a day worked with times, today or later, opens Team View on that date's week,
// with the colleagues whose duties overlap listed above the grid by role, in order of start. The arithmetic is
// team-overlap.test.mjs's and the card's markup calendar-team-onwith.test.mjs's; this is the WIRING — the
// cell's date and times reaching the panel, the panel's close waiting for its Back before Team View pushes
// its own (`whenHistorySettled`), the card drawn from the shared cache, focus, Hide, and one Back out.
/** Three invented CEAs, served on the page's roster: each is given a shift or leave below (`withRosterRows`). */
const ON_WITH = ['Q. Example', 'R. Sample', 'S. Exampleton'].map((name, i) => inventedRow({ name, currentWeek: i + 1 }));
/** @param {import('@playwright/test').Page} page */
async function seedOnWithDay(page) {
    const [early, long, away] = ON_WITH;
    await withRosterRows(page, ON_WITH);
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.addInitScript(({ early, long, away }) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        const row = (/** @type {string} */ id, /** @type {string} */ memberName, /** @type {string} */ type, /** @type {string} */ value) =>
            ({ id, memberName, date: '2026-09-16', type, value, note: '' });
        w.__E2E.docs = [
            row('ow1', 'G. Miller', 'shift', '14:00-22:30'),
            row('ow2', early, 'shift', '06:00-15:00'),        // the owner's example: together 14:00–15:00
            row('ow3', long, 'shift', '13:00-21:00'),         // together seven hours, so listed before it
            row('ow4', away, 'annual_leave', 'AL'),           // on leave: never listed
        ];
    }, { early: early.name, long: long.name, away: away.name });
    return { early, long, away };
}

test('team view: "Who’s on with me" opens the week on that date with the overlap card, and one Back returns to the month', async ({ page }) => {
    const { early, long, away } = await seedOnWithDay(page);
    await page.goto('/railcard-guide.html');              // where the member came from
    await page.goto('/');
    const day = page.locator('.calendar-day[data-detail-iso="2026-09-16"]');
    await expect(day).toHaveAttribute('data-detail-worked-times', '14:00-22:30');
    const entries = await page.evaluate(() => history.length);
    await day.click();
    const btn = page.locator('#dayDetailTeamBtn');
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAccessibleName('Who’s on with me');
    await btn.click();

    const card = page.getByRole('region', { name: 'On with G. Miller Wednesday 16 September' });
    await expect(card).toBeVisible();
    await expect(page.locator('#tvOnWithTitle'), 'focus did not move to the answer').toBeFocused();
    await expect(page.locator('#tvWeekJump')).toHaveText('13–19 Sep 2026');
    await expect(page.locator('.team-table'), 'the week grid is not under the card').toBeVisible();
    const row = (/** @type {string} */ name) => card.locator('.tv-onwith-row', { has: page.locator('.tv-onwith-name', { hasText: name }) });
    await expect(row(early.name)).toContainText('until 15:00');
    await expect(row(long.name)).toContainText('until 21:00');
    const names = await card.locator('.tv-onwith-name').allTextContents();
    expect(names.indexOf(early.name), 'the 06:00 start was not listed before the 13:00').toBeLessThan(names.indexOf(long.name));
    await expect(card.getByRole('heading', { level: 3 }), 'not by role, the member\'s own first').toHaveText(['CEA', 'CES', 'Dispatcher']);
    await expect(card.getByRole('list', { name: 'CEA' }).locator('.tv-onwith-name')).toContainText([early.name, long.name]);
    await expect(card, 'somebody on leave was listed').not.toContainText(away.name);
    await expect(card.locator('.tv-onwith-name', { hasText: 'G. Miller' }), 'the member was listed as on with themselves').toHaveCount(0);

    // ONE entry for Team View, the panel's own gone first. Pushed before the panel's Back had landed, the
    // panel's entry survived beneath Team View's (history.length one higher), an entry nothing answers.
    expect(await page.evaluate(() => history.length), 'the panel\'s history entry was left behind').toBe(entries + 1);
    await page.goBack();
    await expect(page.locator('.calendar-day').first(), 'one Back did not return to the month').toBeVisible();
    await expect(page.locator('#tvOnWith')).toHaveCount(0);
    expect(await page.evaluate(() => history.state?.mybOverlay ?? null), 'Back landed on an overlay\'s entry').toBeNull();
    await page.goBack();
    await expect(page, 'one more Back leaves the Calendar').toHaveURL(/\/railcard-guide\.html$/);
});

// MONTH AND TEAM INSIDE ONE BACK. Month's own Back lands a moment later, on the entry it was aimed at. Team View's new entry,
// pushed before it landed, was passed over: the week stood on the page's own entry, and the next Month left the Calendar. A
// quick double tap reached it on a slow phone.
test('team view: pressed off and on inside one Back, it still has an entry of its own, and Month stays on the Calendar', async ({ page }) => {
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/railcard-guide.html');              // where a Back too many would land
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const toggle = page.locator('#teamViewBtn');
    await toggle.click();
    await expect(page.locator('.team-table')).toBeVisible();
    await toggle.evaluate(b => { /** @type {HTMLElement} */ (b).click(); /** @type {HTMLElement} */ (b).click(); });
    await waitForPageAtRest(page);
    await expect(page.locator('body')).toHaveClass(/\bteam-view-active\b/);
    expect(await page.evaluate(() => history.state?.mybOverlay ?? null), 'Team View stands on the page\'s own entry').toBe(true);
    await toggle.click();
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => history.state?.mybOverlay ?? null)).toBeNull();
    await expect(page).toHaveURL(/\/$/);
});

test('team view: Hide puts the plain week back, and another week drops the card', async ({ page }) => {
    await seedOnWithDay(page);
    await page.goto('/');
    await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
    await page.locator('#dayDetailTeamBtn').click();
    const card = page.locator('#tvOnWith');
    await expect(card).toBeVisible();
    await page.locator('#tvOnWithHide').click();
    await expect(card).toHaveCount(0);
    await expect(page.locator('.team-table'), 'Hide left Team View').toBeVisible();
    await expect(page.locator('#tvWeekJump')).toBeFocused();

    // Opened again, then the week moved: the card belongs to its date and does not follow.
    await page.locator('#teamViewBtn').click();
    await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
    await page.locator('#dayDetailTeamBtn').click();
    await expect(card).toBeVisible();
    await page.locator('#tvNextWeek').click();
    await expect(card).toHaveCount(0);
    await page.locator('#tvPrevWeek').click();
    await expect(card, 'coming back to the week brought the card back').toHaveCount(0);
});

test('team view: a rest day offers no "Who’s on with me", and a colleague’s day names them', async ({ page }) => {
    await seedOnWithDay(page);
    const colleague = ON_WITH[0];
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const rest = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => /** @type {HTMLElement} */ (c).dataset.detailShiftValue === 'RD'));
    expect(rest, 'premise: the month has a rest day').toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(rest).click();
    await expect(page.locator('#dayDetailTeamBtn')).toBeHidden();
    await expect(page.locator('#dayDetailTeamBtn')).toHaveCSS('display', 'none');
    await page.locator('#dayDetailClose').click();

    await page.locator('#teamMemberSelect').selectOption({ label: colleague.name });
    await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
    await expect(page.locator('#dayDetailTeamBtn')).toHaveAccessibleName(`Who’s on with ${colleague.name}`);
    await page.locator('#dayDetailTeamBtn').click();
    await expect(page.getByRole('region', { name: `On with ${colleague.name} Wednesday 16 September` })).toBeVisible();
    await expect(page.locator('#tvOnWith .tv-onwith-name', { hasText: 'G. Miller' }), 'G. Miller (14:00–22:30) shares 14:00–15:00').toHaveCount(1);
});

// A TRAINING DAY WITH NO TIME OF ITS OWN IS ON THE BASE SHIFT'S HOURS (team-overlap.js, rules 6 and 7): the
// cell prints them, so the card must count them — for a colleague and for the member's own day alike.
/** A day of 16–19 Sep 2026 whose BASE shift is timed for `member`, as the cell would print it. From the
 *  16th, the tests' today: the card answers for today and later only. */
const timedBaseDay = (/** @type {any} */ member) => {
    for (let d = 16; d <= 19; d++) {
        const base = getBaseShift(member, new Date(2026, 8, d, 12));
        if (SHIFT_TIME_REGEX.test(base)) return { iso: `2026-09-${d}`, base };
    }
    return null;
};
/** @param {import('@playwright/test').Page} page @param {any[]} docs */
async function seedDocs(page, docs) {
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.addInitScript((docs) => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = docs; }, docs);
}

test('team view: a colleague on Training over the same hours is on with you, never "not at the same time"', async ({ page }) => {
    const trainee = /** @type {any} */ (Array.from({ length: CONFIG.MAIN_ROSTER_WEEKS }, (_, i) => inventedRow({ currentWeek: i + 1 })).find(m => timedBaseDay(m)));
    await withRosterRows(page, [trainee]);
    const at = trainee && timedBaseDay(trainee);
    expect(at, 'premise: a CEA with a timed base shift that week').toBeTruthy();
    const { iso, base } = /** @type {{ iso: string, base: string }} */ (at);
    await seedDocs(page, [
        { id: 'tr1', memberName: 'G. Miller', date: iso, type: 'shift', value: base, note: '' },
        { id: 'tr2', memberName: trainee.name, date: iso, type: 'other', value: 'TRG', note: '' },   // no time of its own
    ]);
    await page.goto('/');
    await page.locator(`.calendar-day[data-detail-iso="${iso}"]`).click();
    await page.locator('#dayDetailTeamBtn').click();
    const card = page.locator('#tvOnWith');
    await expect(card).toBeVisible();
    const row = card.locator('.tv-onwith-row', { has: page.locator('.tv-onwith-name', { hasText: trainee.name }) });
    await expect(row, 'a colleague on Training over the same hours was not listed as on with you').toContainText('Training');
    await expect(row).toContainText('whole shift');
    await expect(card, 'the old "not at the same time" list came back').not.toContainText('not at the same time');
});

test('team view: the member\'s own Training day on the base shift\'s hours offers "Who’s on with me"', async ({ page }) => {
    const me = teamMembers.find(m => m.name === 'G. Miller');
    const at = timedBaseDay(me);
    expect(at, 'premise: G. Miller has a timed base shift that week').toBeTruthy();
    const { iso, base } = /** @type {{ iso: string, base: string }} */ (at);
    await seedDocs(page, [{ id: 'tr3', memberName: 'G. Miller', date: iso, type: 'other', value: 'TRG', note: '' }]);
    await page.goto('/');
    const day = page.locator(`.calendar-day[data-detail-iso="${iso}"]`);
    await expect(day).toHaveAttribute('data-detail-shift-value', 'TRG');
    await expect(day, 'the cell\'s own times did not reach the panel').toHaveAttribute('data-detail-worked-times', base);
    await day.click();
    await expect(page.locator('#dayDetailTeamBtn'), 'a Training day on the base shift\'s hours offered no button').toBeVisible();
    await page.locator('#dayDetailTeamBtn').click();
    await expect(page.locator('#tvOnWith .tv-onwith-mine')).toContainText('Training');
    await expect(page.locator('#tvOnWith')).not.toContainText('has no shift with times');
});

// TODAY AND LATER ONLY (owner, 28 Nov 2026: "I do not need to see who I am on in the past with"). A past day
// worked with times offers no button; today and a later day do. A panel left open across midnight follows its day
// (27 Dec 2026), so the button goes with it. (No card for a day gone past, however it is asked for: the unit suite's.)
test('team view: "Who’s on with me" is offered today and later, never on a past day', async ({ page }) => {
    await seedDocs(page, ['2026-09-15', '2026-09-16', '2026-09-17'].map((date, i) =>
        ({ id: `p${i}`, memberName: 'G. Miller', date, type: 'shift', value: '14:00-22:30', note: '' })));
    await page.goto('/');
    const btn = page.locator('#dayDetailTeamBtn');
    for (const [iso, offered] of /** @type {[string, boolean][]} */ ([['2026-09-15', false], ['2026-09-16', true], ['2026-09-17', true]])) {
        const day = page.locator(`.calendar-day[data-detail-iso="${iso}"]`);
        await expect(day, 'premise: a day worked with times').toHaveAttribute('data-detail-worked-times', '14:00-22:30');
        await day.click();
        await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
        if (offered) await expect(btn, `${iso} offered no button`).toBeVisible();
        else await expect(btn, 'a past day offered "Who’s on with me"').toBeHidden();
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/\bopen\b/);
    }
});

test('team view: past midnight the open day panel takes its button away', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 8, 16, 23, 58, 0) });
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'm1', memberName: 'G. Miller', date: '2026-09-16', type: 'shift', value: '14:00-22:30', note: '' }];
    });
    await page.goto('/');
    await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
    await expect(page.locator('#dayDetailTeamBtn')).toBeVisible();
    await page.clock.runFor('03:00');                     // past local midnight, the panel still open
    await expect(page.locator('#dayDetailTeamBtn'), 'a day now past still offered "Who’s on with me"').toBeHidden();
    await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
});

// BY ROLE, AND TIDY AT 320px (owner, 28 Nov 2026: "very ugly and clunky … needs to be by role"). One row a
// colleague: the name, the shift and the stretch together side by side, nothing past the card's edge. A name too long
// for its track takes a second line and is never cut to "…" (owner, 16 Dec 2026, the Calendar drawing audit's D4), so
// it is the shift and the stretch that share one line, and the name that is held whole.
test('team view: the "On with" card is by role and keeps every colleague to one row at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const ces = { name: await withInventedMember(page, { name: 'T. Sampleton', role: 'CES', rosterType: 'ces' }) };
    await seedOnWithDay(page);
    await page.addInitScript((name) => {
        /** @type {any} */ (window).__E2E.docs.push({ id: 'ow5', memberName: name, date: '2026-09-16', type: 'rdw', value: '16:00-23:00', note: '' });
    }, ces.name);
    await page.goto('/');
    await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
    await page.locator('#dayDetailTeamBtn').click();
    const card = page.locator('#tvOnWith');
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { level: 3 }), 'not by role, the member\'s own first').toHaveText(['CEA', 'CES', 'Dispatcher']);
    // Each role's list holds only that role: the Rest Day Working CES is under CES, not CEA.
    await expect(card.getByRole('list', { name: 'CES' }).locator('.tv-onwith-row', { hasText: ces.name })).toContainText('from 16:00');
    await expect(card.getByRole('list', { name: 'CEA' })).not.toContainText(ces.name);

    const rows = await card.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const mid = (/** @type {DOMRect} */ r) => (r.top + r.bottom) / 2;
        return [...el.querySelectorAll('.tv-onwith-row')].map(row => {
            const parts = [...row.children].map(c => c.getBoundingClientRect());
            const nameEl = /** @type {Element} */ (row.querySelector('.tv-onwith-name'));
            const own = nameEl.getBoundingClientRect(), range = document.createRange();
            range.selectNodeContents(nameEl);
            const facts = parts.slice(1);
            return {
                name: nameEl.textContent,
                oneLine: facts.every(p => Math.abs(mid(p) - mid(facts[0])) < 3 && p.height < 24),
                whole: [...range.getClientRects()].every(r => r.left >= own.left - 0.5 && r.right <= own.right + 0.5),
                inside: parts.every(p => p.left >= box.left && p.right <= box.right - 1),
            };
        });
    });
    expect(rows.length, 'premise: rows to measure').toBeGreaterThan(3);
    for (const row of rows) {
        expect(row.oneLine, `${row.name}'s shift and stretch left their line`).toBe(true);
        expect(row.whole, `${row.name}'s name was cut`).toBe(true);
        expect(row.inside, `${row.name}'s row ran past the card`).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'the page scrolls sideways').toBeLessThanOrEqual(0);
    // THE CARD IS AS LONG AS THE LIST AND THE WEEK TOGETHER (26 Dec 2026): held to the screen, it cut the last names and left the week no height.
    for (const [width, height] of [[320, 720], [412, 915], [768, 1024], [667, 375]]) {
        await page.setViewportSize({ width, height });
        const [list, week, table, whole, room] = await page.evaluate(() => ['#tvOnWith', '.team-table-wrap', '.team-table', '.team-view-container', '#calendarDisplay'].map(q => /** @type {Element} */ (document.querySelector(q)).getBoundingClientRect().toJSON()));
        expect(week.top, `${width}×${height}: the week is drawn over the list`).toBeGreaterThan(list.bottom);
        expect(week.height, `${width}×${height}: the week has no room under the list`).toBeGreaterThanOrEqual(Math.min(table.height, height / 2) - 1);
        expect(week.height, `${width}×${height}: the week is taller than the screen leaves it, so its dates scroll away from its names`).toBeLessThanOrEqual(Math.max(height - 298, height / 2) + 1);
        expect(Math.max(week.bottom - whole.bottom, whole.bottom - room.bottom), `${width}×${height}: the card is cut short of what it holds`).toBeLessThanOrEqual(0);
    }
});

// NEVER "NOBODY" ABOVE SOMEBODY WHOSE HOURS ARE UNKNOWN (review, 30 Nov 2026): the card said "Nobody on at the same
// time" immediately above "Also working, times not recorded". Every CES colleague on leave but one, on Rest Day
// Working with no time recorded: that role says "No confirmed overlap"; a role whose hours are all known keeps its claim.
test('team view: a role with a colleague at unknown hours says "No confirmed overlap", never "Nobody on at the same time"', async ({ page }) => {
    const unknown = { name: await withInventedMember(page, { name: 'T. Sampleton', role: 'CES', rosterType: 'ces' }) };
    const rest = teamMembers.filter(m => !m.hidden && m.role === 'CES' && !(m.startDate && m.startDate > new Date(2026, 8, 15)));   // put away; never named below
    await seedOnWithDay(page);
    await page.addInitScript(({ unknown, rest }) => {
        const docs = /** @type {any} */ (window).__E2E.docs;
        docs.push({ id: 'nc0', memberName: unknown, date: '2026-09-16', type: 'rdw', value: 'RDW', note: '' });   // no time recorded
        rest.forEach((name, i) => docs.push({ id: `nc${i + 1}`, memberName: name, date: '2026-09-16', type: 'annual_leave', value: 'AL', note: '' }));
    }, { unknown: unknown.name, rest: rest.map(m => m.name) });
    await page.goto('/');
    await page.locator('.calendar-day[data-detail-iso="2026-09-16"]').click();
    await page.locator('#dayDetailTeamBtn').click();
    const card = page.locator('#tvOnWith');
    await expect(card).toBeVisible();
    const group = (/** @type {string} */ role) => card.locator('.tv-onwith-group', { has: page.getByRole('heading', { level: 3, name: role, exact: true }) });
    const ces = group('CES');
    await expect(ces.locator('.tv-onwith-sub'), 'premise: the CES on Rest Day Working is listed at unknown times').toHaveText('Also working, times not recorded');
    await expect(ces).toContainText(unknown.name);
    await expect(ces.locator('.tv-onwith-none')).toHaveText('No confirmed overlap');
    await expect(ces, 'the card said nobody overlaps above a colleague whose hours it does not know').not.toContainText('Nobody on at the same time');
    // The CEA section lists the colleagues on with G. Miller, so it draws neither line.
    await expect(group('CEA').locator('.tv-onwith-none')).toHaveCount(0);
});

// TO THE SATURDAY ENDING THE WEEK THREE WEEKS ON, AND BOXING DAY (owner, 28 Nov 2026: "Apart from Boxing Day, the
// who's on with me button should only be active until the week ending Saturday 3 weeks ahead"). On Saturday 28
// November that Saturday is 19 December: the 19th offers the button, the Sunday after does not, and Boxing Day does.
test('team view: "Who’s on with me" is offered to the Saturday three weeks on, and on Boxing Day', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-28T09:00:00Z'));
    await page.addInitScript((docs) => { const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.docs = docs; },
        ['2026-12-19', '2026-12-20', '2026-12-26'].map((date, i) =>
            ({ id: `h${i}`, memberName: 'G. Miller', date, type: 'rdw', value: '08:00-16:00', note: '' })));
    await page.goto('/');
    await page.locator('#nextMonth').click();
    const btn = page.locator('#dayDetailTeamBtn');
    for (const [iso, offered] of /** @type {[string, boolean][]} */ ([['2026-12-19', true], ['2026-12-20', false], ['2026-12-26', true]])) {
        const day = page.locator(`.calendar-day[data-detail-iso="${iso}"]`);
        await expect(day, `premise: ${iso} is worked with times`).toHaveAttribute('data-detail-worked-times', '08:00-16:00');
        await day.click();
        await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
        if (offered) await expect(btn, `${iso} offered no button`).toBeVisible();
        else await expect(btn, `${iso}, after the third week, offered "Who’s on with me"`).toBeHidden();
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/\bopen\b/);
    }
});

// THE WEEK GRID DRAWS A SUNDAY, CHRISTMAS DAY AND BOXING DAY AS THE MEMBER'S OWN CALENDAR DOES (test audit, 22 Dec
// 2026). Team View has its OWN call of the day resolver (`effectiveDay`, calendar-team-view.js), handing it three
// facts about the date: is it a Sunday, is the member due Christmas leave, is it Christmas Day or Boxing Day. With any
// one of them turned off this whole file passed (55 tests), so a colleague's leave was free to be drawn on a Sunday,
// Christmas leave to vanish from the grid, and a Spare day to be drawn over Boxing Day. The unit test holds the three
// through a stand-in page; this holds them through the real one. Each "not drawn" has its premise in the same week:
// the same record IS drawn on the Monday, and on the Wednesday. The colleague is invented, on a week of the cycle
// whose pattern has them at work on both days — found from the pattern, so no week number is written here.
test('team view: a Sunday shows no leave, Christmas Day shows Christmas leave, and Boxing Day no Spare day', async ({ page }) => {
    const NAME = 'T. Vexample';
    const timed = (/** @type {number} */ week, /** @type {number} */ day) =>
        SHIFT_TIME_REGEX.test(getPatternShift(/** @type {any} */ (inventedRow({ name: NAME, currentWeek: week })), new Date(2026, 11, day)));
    const week = Array.from({ length: 60 }, (_, i) => i + 1).find(w => timed(w, 25) && timed(w, 26));
    expect(week, 'premise: some week of the cycle is at work on both 25 and 26 December 2026').toBeTruthy();
    await withInventedMember(page, { name: NAME, currentWeek: week });
    await page.clock.setFixedTime(new Date('2026-12-22T09:00:00Z'));      // the Tuesday of Christmas week
    await page.addInitScript(({ name }) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        const row = (/** @type {string} */ id, /** @type {string} */ date, /** @type {string} */ type, /** @type {string} */ value) =>
            ({ id, memberName: name, date, type, value, note: '' });
        w.__E2E.docs = [
            row('x1', '2026-12-20', 'annual_leave', 'AL'),     // a Sunday: never drawn
            row('x2', '2026-12-21', 'annual_leave', 'AL'),     // the Monday: the premise that leave is drawn
            row('x3', '2026-12-23', 'spare_shift', 'SPARE'),   // the Wednesday: the premise that a Spare day is drawn
            row('x4', '2026-12-26', 'spare_shift', 'SPARE'),   // Boxing Day: never drawn
        ];
    }, { name: NAME });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('#tvWeekJump')).toHaveText('20–26 Dec 2026');
    const cells = page.locator('.team-table tr', { has: page.locator('th.tv-name-col', { hasText: NAME }) }).locator('td.tv-cell');
    await expect(cells, 'premise: the invented colleague has a row of seven days, Sunday first').toHaveCount(7);
    const [sunday, monday, wednesday, christmasDay, boxingDay] = [0, 1, 3, 5, 6].map(i => cells.nth(i));

    await expect(monday, 'premise: the leave record is read, and drawn on a weekday').toHaveClass(/\btv-al\b/);
    await expect(monday).toHaveAttribute('aria-label', 'Annual Leave');
    await expect(sunday, 'leave was drawn on a Sunday, which is not a contracted day').not.toHaveClass(/\btv-al\b/);
    await expect(sunday).not.toContainText('AL');

    await expect(christmasDay, 'a colleague due at work on Christmas Day is not shown on Christmas leave').toHaveText('🏖️ AL');
    await expect(christmasDay).toHaveAttribute('aria-label', 'Annual Leave (Christmas, not counted)');

    await expect(wednesday, 'premise: the Spare record is read, and drawn on a weekday').toHaveClass(/\btv-spare\b/);
    await expect(boxingDay, 'a Spare day was drawn over Boxing Day').not.toHaveClass(/\btv-spare\b/);
    await expect(boxingDay).toHaveText('🏖️ AL');
    await expect(boxingDay).toHaveAttribute('aria-label', 'Annual Leave (Christmas, not counted)');
});

// THE CARD'S OWN TRY AGAIN (28 Nov 2026). The card reads the day after as well, so a Saturday ending a month
// needs next month, which the week grid does not: when only that read failed, the card said "Couldn’t check
// who is on" with no way to try again — the grid's Try again is drawn only when the WEEK is withheld. Staged
// with a first load that fails, a month Try again that reads October alone, then a failing November.
test('team view: the On-with card whose own month could not be read offers its own Try again, which reads it', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-28T09:00:00Z'));
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'sat', memberName: 'G. Miller', date: '2026-10-31', type: 'shift', value: '14:00-22:30', note: '' }];
        w.__E2E.failGetDocs = true;
    });
    await page.goto('/');
    await expect(page.locator('.calendar-pending--failed'), 'premise: the first load failed').toBeVisible();
    const fail = (/** @type {boolean} */ on) => page.evaluate((v) => { /** @type {any} */ (window).__E2E.failGetDocs = v; }, on);
    await fail(false);
    await page.locator('.calendar-pending-retry').click();
    const day = page.locator('.calendar-day[data-detail-iso="2026-10-31"]');
    await expect(day).toHaveAttribute('data-detail-worked-times', '14:00-22:30');

    await fail(true);
    await day.click();
    await page.locator('#dayDetailTeamBtn').click();
    const card = page.locator('#tvOnWith');
    await expect(card.getByRole('alert')).toContainText('⚠️ Couldn’t check who is on');
    await expect(page.locator('.team-table .tv-cell').first(), 'premise: the week itself was read, so the grid is drawn').toBeVisible();
    await expect(page.locator('#tvRetry'), 'premise: the grid offers no Try again of its own').toHaveCount(0);

    await fail(false);
    await card.locator('#tvOnWithRetry').click();
    await expect(card.locator('.tv-onwith-mine')).toContainText('Saturday 31 October');
    await expect(card.getByRole('heading', { level: 3 })).toHaveText(['CEA', 'CES', 'Dispatcher']);
    await expect(card).not.toContainText('Couldn’t check who is on');
});

// A WITHHELD WEEK FITS A PHONE'S BOX, AND ITS TRY AGAIN IS THE PAGE'S ONE ACTION (polish pass, 29 Nov 2026). The
// week's one row is a message across all eight columns: on the 500px table it was centred out of view, its
// first line running off the right of a 375px screen and "Try again" half a screen from the words. And the
// button was gold and 36px tall where the Circular viewer's "Try again" is navy: one action drawn two ways,
// under a thumb's 44px. Measured, because nothing behavioural sees either — every word was present and the
// button clicked. The month grid's failed panel wears the same button, asserted on the way through.
test('team view: a week that could not be read fits a phone, and Try again is a 44px navy action', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {}; w.__E2E.failGetDocs = true;
    });
    await page.goto('/');
    const navy = await page.evaluate(() => {
        const probe = document.createElement('i');
        probe.style.color = 'var(--primary-blue)';
        document.body.appendChild(probe);
        const c = getComputedStyle(probe).color; probe.remove(); return c;
    });
    const monthRetry = page.locator('.calendar-pending-retry');
    await expect(monthRetry, 'premise: the month could not be read').toBeVisible();
    await expect(monthRetry).toHaveCSS('background-color', navy);
    expect((await monthRetry.boundingBox())?.height ?? 0, 'the month\'s Try again is under 44px').toBeGreaterThanOrEqual(44);

    await page.locator('#teamViewBtn').click();
    const retry = page.locator('#tvRetry');
    await expect(retry, 'premise: the week could not be read').toBeVisible();
    await expect(retry).toHaveCSS('background-color', navy);
    const geo = await page.evaluate(() => {
        const wrap = /** @type {HTMLElement} */ (document.querySelector('.team-table-wrap'));
        const cell = /** @type {HTMLElement} */ (document.querySelector('.tv-pending'));
        const btn = /** @type {HTMLElement} */ (document.getElementById('tvRetry'));
        const w = wrap.getBoundingClientRect(), b = btn.getBoundingClientRect();
        // The words, line by line: a Range over the cell gives each line's own box.
        const range = document.createRange(); range.selectNodeContents(cell);
        const lines = [...range.getClientRects()], rights = lines.map(r => r.right);
        return { overflow: wrap.scrollWidth - wrap.clientWidth, wrapLeft: w.left, wrapRight: w.right,
            textLeft: Math.min(...lines.map(r => r.left)), textRight: Math.max(...rights), btnLeft: b.left, btnRight: b.right, btnH: b.height };
    });
    expect(geo.overflow, 'the withheld week is still wider than its box').toBeLessThanOrEqual(0);
    expect(geo.textLeft, 'the message starts off the left edge ("ldn\'t check this week")').toBeGreaterThanOrEqual(geo.wrapLeft);
    expect(geo.textRight, 'the message runs out of view on the right').toBeLessThanOrEqual(geo.wrapRight + 0.5);
    expect(geo.btnLeft, 'Try again is out of view').toBeGreaterThanOrEqual(geo.wrapLeft);
    expect(geo.btnRight, 'Try again is out of view').toBeLessThanOrEqual(geo.wrapRight);
    expect(geo.btnH, 'Team View\'s Try again is under 44px').toBeGreaterThanOrEqual(44);
    await page.setViewportSize({ width: 768, height: 1024 });   // a narrow iPad: with no names on it, the names' column took the days' room
    const days = await page.locator('.team-table thead th:not(.tv-name-col)').evaluateAll(ths => ths.map(t => t.getBoundingClientRect().width));
    expect(Math.min(...days), 'the day headings of a week not read are squashed').toBeGreaterThan(50);
});

// Where Team View is swiped (a phone), every name — the reader's own included — casts the stuck column's shadow, so the
// days read as passing beneath them (v30.22). It was written where the 2px surface ring at the file's end, read
// later at the same specificity, overrode it: only the head's name cell cast it (24h review, 20 Dec 2026).
test('team view: on a phone every name cell casts the stuck column\'s shadow, and keeps its 2px surface ring', async ({ page }, info) => {
    test.skip(!isTouchProject(info), 'a swiped table: a phone');
    const [me] = teamMembers.filter(m => !m.hidden && m.role === 'CEA');
    await seedMemberSession(page, me.name);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('#teamViewBtn').click();
    await expect(page.locator('tr.tv-my-row th.tv-name-col')).toHaveCount(1);
    const shadows = await page.locator('.team-table tbody th.tv-name-col').evaluateAll(ths => ths.map(th => getComputedStyle(th).boxShadow));
    expect(shadows.length).toBeGreaterThan(2);
    for (const s of shadows) {
        expect(s, 'the stuck column\'s shadow').toContain('6px 0px 12px -8px');
        expect(s, 'the ring that hides the days in the border-spacing').toContain('0px 0px 0px 2px');
    }
});

// Calendar audit, 27 Dec 2026: a press of a tab dropped the keyboard on the page, where → moves the WEEK; a tap that straddled a
// read did nothing, its control redrawn away before the click; and the browser's tab went on naming the month.
test('team view: a grade tab pressed keeps the keyboard, and the browser tab names the week', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 9, 14, 9, 0, 0) });
    await page.goto('/');
    await expect(page).toHaveTitle(/^October 2026 — /);
    await page.locator('#teamViewBtn').click();
    await expect(page).toHaveTitle('Team week 11–17 Oct 2026 — Marylebone Roster');
    await page.locator('#gradeTab-CEA').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#gradeTab-CEA')).toBeFocused();
    await page.locator('#gradeTab-CES').click();
    await expect(page.locator('#gradeTab-CES')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#gradeTab-Dispatcher'), '→ goes on along the grades').toHaveClass(/active/);
    await expect(page, 'and the week stays').toHaveTitle('Team week 11–17 Oct 2026 — Marylebone Roster');
    await page.locator('#teamViewBtn').click();
    await expect(page).toHaveTitle(/^October 2026 — /);
});
test('team view: a tap still counts when a read lands under the finger', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 9, 14, 9, 0, 0) });
    await page.addInitScript(() => { (/** @type {any} */ (window).__E2E ??= {}).docsHeld = true; });
    await page.goto('/');
    await page.locator('#teamViewBtn').click();
    const next = page.locator('#tvNextWeek');
    await expect(next).toBeVisible();
    const box = /** @type {{ x: number, y: number, width: number, height: number }} */ (await next.boundingBox());
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
    await page.clock.runFor(300);
    await page.mouse.up();
    await page.clock.runFor(300);
    await expect(page.locator('.team-week-text')).toHaveText('18–24 Oct 2026');
    await expect(page.locator('.tv-pending'), 'and the read that waited is drawn').toHaveCount(0);
});
test('team view: "Who’s on with me" for a later day this week opens the grid on that day', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.clock.install({ time: new Date(2026, 9, 12, 9, 0, 0) });   // Monday
    const name = await withInventedMember(page, { name: 'T. Weekexample', currentWeek: 1, rosterType: 'main', role: 'CEA' });
    await seedCalendarMember(page, name);
    await page.addInitScript(() => { (/** @type {any} */ (window).__E2E ??= {}).docs = [{ id: 'x', memberName: 'T. Weekexample', date: '2026-10-16', type: 'shift', value: '09:00-17:00' }]; });
    await page.goto('/');
    await page.clock.runFor(1000);
    await page.locator('.calendar-day[data-detail-iso="2026-10-16"]').click();
    await page.locator('#dayDetailTeamBtn').click();
    await page.clock.runFor(1000);
    await expect(page.locator('#tvOnWithTitle')).toBeVisible();
    const seen = await page.locator('.team-table-wrap').evaluate(w => { const r = w.getBoundingClientRect(), n = /** @type {Element} */ (w.querySelector('th.tv-name-col')).getBoundingClientRect(), f = w.querySelectorAll('th.tv-day-header')[5].getBoundingClientRect(); return f.left >= n.right - 1 && f.right <= r.right + 1; });
    expect(seen, 'Friday is on screen beside the names').toBe(true);
});
