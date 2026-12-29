/**
 * calendar-day-detail.spec.js — the Calendar (index.html): the day-detail panel — what it says a day
 * is, what it changed from, its personal actions, and one Back out of it.
 *
 * What more than one calendar-*.spec.js file needs is in calendar-helpers.js. Each test starts signed
 * in as a member (`beforeEach`). The Calendar's access gate is calendar-access.spec.js.
 */
import { test, expect, withInventedMember, withRosterRows, withManagers } from './fixtures.js';
import { CONFIG, teamMembers, getPatternShift, getBaseShift, getWeekNumberForDate, isWorkedShift, shiftBadgeParts, SHIFT_TIME_REGEX } from '../roster-data.js';
import { paydayForCutoff } from '../special-days.js';
import { inventedAtWorkOn, inventedRow } from '../test-fixtures/invented-members.mjs';
import { pressInDayPanel, collectFatalErrors, seedMember, seedCalendarMember, seedMemberSession, isTouchProject, scaleText } from './helpers.js';

// ── Calendar access ─────────────────────────────────────────────────────────────────────────────
// The Calendar opens only for a signed-in member (the staff PIN was retired, 23 Nov 2026), so a spec
// that simply loads index.html gets the sign-in card and none of the roster. Every test here is about
// what the Calendar DOES once it is open, so each page starts signed in as a member with no calendar
// picked on this device (`seedCalendarMember`) — the member's own calendar.
test.beforeEach(async ({ page }) => { await seedCalendarMember(page); });

// ── THE DAY PANEL SAYS WHAT THE ROSTER WAS CHANGED FROM (v22.64) ────────────────────────────────
// Reported from a phone: the panel read "Early shift 07:00-16:00" on a day whose base roster was a
// SPARE week, and nothing on it said so. The renderer's decision is unit-tested; only a browser
// proves the WIRING — that the dataset the renderer writes actually reaches the panel.
// It also pins the ENTRY ANIMATION, because the same panel was found frozen at 85%: an id-level
// `transform` out-specified `.lb-overlay.open .lb-content { scale(1) }`, so it never grew to full
// size. Every element was present and readable, so no behavioural assertion and no axe rule fired,
// and the visual baselines had been generated with it.
test('day detail: names the roster it was changed from, and opens at full size', async ({ page }) => {
    // UNGATED (v23.59): a click opens the panel on every pointer type, so a touch-only gate would skip
    // real coverage on two engines.
    // PINNED TO SEPTEMBER 2026 (1 Oct 2026): this fixture is written against September's base roster and a weekday
    // 4th, and it read the real clock — it went red on 1 Oct, when the month on screen became October.
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMember(page);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        const rows = [];
        for (let m = 1; m <= 12; m++) for (const d of [3, 4, 5, 6]) {
            rows.push({ id: 'ov' + m + d, memberName: 'G. Miller',
                date: '2026-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'),
                type: 'shift', value: '07:00-16:00', note: '' });
        }
        w.__E2E.docs = rows;
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const idx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.detailBase));
    expect(idx, 'no cell carried a base-roster line — the fixture no longer overrides a changed day')
        .toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(idx).click();

    // The day's own card is the new shift, with a "Changed" chip; the row under it is the badge of what the roster
    // gave, struck through. Asserted by COLOUR CLASS, because the colour is the point: a spare week is a different KIND
    // of week, not a different time. The new shift is named again only in the sentence a screen reader hears.
    const change = page.locator('#dayDetailChange');
    await expect(change).toBeVisible();
    await expect(change.locator('.ddc-badge.badge-spare')).toBeVisible();
    expect(await change.locator('.ddc-badge.badge-spare > span:not([aria-hidden])').evaluate(el => getComputedStyle(el).textDecorationLine),
        'the roster\'s badge is struck through').toBe('line-through');
    await expect(change.locator('.ddc-badge'), 'the new shift is the card above, not a second badge').toHaveCount(1);
    await expect(page.locator('#dayDetailShiftWords')).toContainText('Early');
    await expect(page.locator('#dayDetailContent')).toHaveAttribute('data-changed', '');
    await expect(page.locator('#dayDetailChangeSaid')).toHaveText(/Spare.*changed to Early/);
    // An Early shift says what it is in its name: no sentence under it (the Spare it replaced is the pair's).
    await expect(page.locator('#dayDetailKindNote')).toBeHidden();
    // One sentence for a screen reader: read part by part the block is fragments of one fact. Visually hidden TEXT, not an aria-label: a label on a
    // plain <div> names nothing, so a screen reader may skip it and read the fragments (17 Nov 2026).
    // Asserted on the accessibility tree itself, which is what a screen reader is given.
    await expect(change.locator('#dayDetailChangeSaid')).toHaveText(/^Base roster Spare day, changed to /);
    const said = (await change.locator('#dayDetailChangeSaid').textContent()) ?? '';
    expect(await change.ariaSnapshot(), 'the block is read as its parts as well as, or instead of, its one sentence')
        .toBe(`- text: ${said}`);

    // Full size, not the 85% fossil. The transform is the only observable: the text renders either
    // way, which is exactly why this went unnoticed.
    // POLLED, NEVER A FIXED SLEEP (v22.93). `createLightbox` adds `.open` inside a
    // `requestAnimationFrame`, and WebKit throttles rAF hard on a page it is not painting — so on a
    // loaded CI shard the frame can arrive well after any sleep you pick, leaving the panel at its
    // resting `scale(0.88)` with nothing wrong: a 600ms `waitForTimeout` here failed on mobile-safari
    // twice and passed on the next run. It keeps every tooth: a panel genuinely pinned by an id-level
    // `transform` never reaches 1, so this still fails, at the end of the timeout.
    await expect(page.locator('#dayDetailContent'),
        'the panel never scaled up — an id-level transform is beating the shared .open rule')
        .toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
});

// THE CHANGE'S CAPTION READS ON THE GLASS (whole-app review, 10 Nov 2026). "Changed from the base roster" is
// 10px white on the panel's see-through glass, and at 55% it measured 4.3–4.4:1 over the light calendar
// card: under the 4.5:1 its size needs, the one caption the Oct 2026 contrast pass left behind. axe rates
// text on a see-through sheet as incomplete, so this reads the ground the browser painted BESIDE the
// caption and composites the caption's own colour on it, as the browser does.
test('day detail: the "Changed from the base roster" caption clears 4.5:1 on the glass over the calendar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMember(page);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [3, 4].map(d => ({ id: 'ov' + d, memberName: 'G. Miller',
            date: `2026-09-0${d}`, type: 'shift', value: '07:00-16:00', note: '' }));
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const idx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => /** @type {HTMLElement} */ (c).dataset.detailBase));
    expect(idx, 'premise: a changed day').toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(idx).click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    await expect(page.locator('#dayDetailLightbox')).toHaveCSS('opacity', '1');
    const caption = page.locator('#dayDetailChange .ddc-eyebrow');
    const box = /** @type {{x: number, y: number, width: number, height: number}} */ (await caption.boundingBox());
    const shot = (await page.screenshot({ clip: { x: box.x - 16, y: box.y, width: box.width + 32, height: box.height } })).toString('base64');
    const colour = await caption.evaluate(el => getComputedStyle(el).color);
    const lab = await page.context().newPage();
    const ratio = await lab.evaluate(async ([png, css]) => {
        const img = new Image();
        img.src = `data:image/png;base64,${png}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width; c.height = img.height;
        const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        // The ground: the outer 13px of the 16px margin each side of the caption, every row — glass, no glyph.
        /** @type {number[]} */ const xs = [];
        for (let k = 0; k < 13; k++) xs.push(k, c.width - 1 - k);
        let n = 0; const sum = [0, 0, 0];
        for (let y = 0; y < c.height; y++) for (const x of xs) {
            const k = 4 * (y * c.width + x);
            for (let i = 0; i < 3; i++) sum[i] += d[k + i];
            n++;
        }
        const ground = sum.map(v => v / n);
        const [r, gr, b, a = 1] = (css.match(/[\d.]+/g) || []).map(Number);
        const text = [r, gr, b].map((v, i) => v * a + ground[i] * (1 - a));
        const lum = (/** @type {number[]} */ rgb) => {
            const [R, G, B] = rgb.map(v => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
            return 0.2126 * R + 0.7152 * G + 0.0722 * B;
        };
        const [hi, lo] = [lum(text), lum(ground)].sort((p, q) => q - p);
        return (hi + 0.05) / (lo + 0.05);
    }, [shot, colour]);
    await lab.close();
    expect(ratio, `the caption measured ${ratio.toFixed(2)}:1 on its glass`).toBeGreaterThanOrEqual(4.5);
});

// A change WITHIN one shift kind — a time tweak, probably the commonest change there is. The rostered badge shows its
// TIME, because "Early" struck through under an Early card would read as nothing changed.
// THE TWO DAY-DETAIL TESTS BELOW SEED 2026 AND OPEN ON TODAY'S MONTH (test audit, 7 Nov 2026), so
// from 1 Jan 2027 they found no changed day in view and failed — measured with the whole suite's
// clock pinned to 4 Jan 2027. Neither is about the date, so both pin a 2026 one.
const OVERRIDES_2026_DAY = new Date('2026-11-04T09:00:00Z');

test('day detail: a same-KIND change still reads as a change', async ({ page }) => {
    await page.clock.setFixedTime(OVERRIDES_2026_DAY);
    await seedMember(page);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        const rows = [];
        for (let m = 1; m <= 12; m++) for (let d = 1; d <= 28; d++) {
            rows.push({ id: `t${m}_${d}`, memberName: 'G. Miller',
                date: `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
                type: 'shift', value: '06:30-15:00', note: '', source: 'manual', changedBy: 'S. Siexample' });
        }
        w.__E2E.docs = rows;
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    // A cell whose BASE is itself an early shift, so both sides of the pair are the same kind.
    const idx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => (c.dataset.detailBaseShift || '').match(/^0[4-9]:|^10:/)));
    expect(idx, 'no same-kind change in view — the fixture no longer covers an early base')
        .toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(idx).click();

    await expect(page.locator('#dayDetailShiftTime')).toHaveText('06:30-15:00');
    const was = (await page.locator('#dayDetailChangePair .ddc-badge').textContent()) ?? '';
    expect(was, 'the badge says only the kind, so a time change is invisible under a card of the same kind').toMatch(/\d\d:\d\d-\d\d:\d\d/);
    expect(was).not.toContain('06:30-15:00');
});

// ── THE PANEL'S GEOMETRY AND ITS MARKER VOCABULARY (v22.70) ──────────────────────────────────────
// Both of these are things a behavioural assertion cannot see, and both had shipped wrong.
// The CLOSE BUTTON is a 44x44 touch target at `top/right: 14px`, and the date line sits at the
// panel's own 30px top padding, inside that band: with 18px of side padding "Friday 18 December 2026"
// ran under the ✕. Nothing threw, no axe rule fires on two overlapping boxes, and the panel had no
// pixel baseline. So the guard has to be the MEASUREMENT.
// The DAY MARKERS are the second: the panel is where a member goes to ask what the ⭐ on a cell
// means, and it answered in a comma-joined sentence with no ⭐ in it. Asserted against the ICONS,
// because the labels were always right — it is the vocabulary that was missing.
test('day detail: the date clears the close button at every phone width', async ({ page }) => {
    // THE CASE HAS TO BE ONE THAT CAN BITE, and the first version of this test was not: at 320px
    // the longest date wraps and clears the button on the broken CSS as well as the fixed CSS, so
    // the mutation passed. Measured across 320/360/390/412 on "Wednesday 30 September 2026" — the
    // longest date the app renders — the gap at the old 18px padding is exactly ZERO at 360, 390
    // and 412, and comfortable at 320. So 390 is where the overlap is, and 390 is what this uses.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedMember(page);
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        // 30 September 2026 — the longest date, carrying an RDW change so the whole panel is up.
        w.__E2E.docs = [{ id: 'x', memberName: 'G. Miller', date: '2026-09-30',
            type: 'rdw', value: '09:00-17:00', note: '', source: 'manual', changedBy: 'S. Siexample' }];
    });
    // A clock after the month, so no day in it is Today; the link names the month (a stored one is kept
    // only half an hour — calendar-state.js).
    await page.clock.setFixedTime(new Date('2027-01-20T10:00:00Z'));
    await page.goto('/?date=2026-09-30');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)').nth(29).click();
    await expect(page.locator('#dayDetailContent')).toBeVisible();
    // Wait for the panel to have finished GROWING before measuring, by asking rather than sleeping (as
    // above): a panel still at `scale(0.88)` is measurably SMALLER, so an overlap check run against it
    // passes for the wrong reason, and nothing reports that.
    await expect(page.locator('#dayDetailContent'))
        .toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');

    // NO OVERLAP — measured against the RENDERED TEXT, not the element box. The date line is
    // `width: 100%` and clears the ✕ with padding, so its BOX legitimately reaches under the
    // button while its glyphs do not; asserting on the box would fail on correct CSS and tell the
    // next person the fix was wrong. A Range over the contents gives what the reader actually sees.
    const [date, close] = await page.evaluate(() => {
        const el = document.querySelector('#dayDetailDate');
        const rg = document.createRange(); rg.selectNodeContents(el);
        const box = b => ({ l: b.left, r: b.right, t: b.top, b: b.bottom });
        return [box(rg.getBoundingClientRect()),
                box(document.querySelector('#dayDetailClose').getBoundingClientRect())];
    });
    const overlaps = date.l < close.r && date.r > close.l && date.t < close.b && date.b > close.t;
    expect(overlaps,
        `the date (${Math.round(date.l)}-${Math.round(date.r)}) runs under the close button `
        + `(${Math.round(close.l)}-${Math.round(close.r)}) — the ✕ is a 44px target and the date `
        + 'has to clear it on BOTH sides, because the line is centred').toBe(false);

    // THE SHIFT LEADS WITH ITS OWN KIND GLYPH, and the TIME is atomic — a browser will break at
    // the hyphen inside 09:00-17:00 given a chance, which is not a worse line break but a number
    // that stops reading as a number.
    await expect(page.locator('#dayDetailShiftGlyph')).toHaveText('💼');
    await expect(page.locator('#dayDetailShiftTime')).toHaveText('09:00-17:00');
    // What Rest Day Working means, in one sentence under the shift (28 Nov 2026; `shiftExplanation`).
    await expect(page.locator('#dayDetailKindNote')).toHaveText('A rest day worked as extra, paid as overtime.');
    const timeLines = await page.locator('#dayDetailShiftTime')
        .evaluate(el => el.getClientRects().length);
    expect(timeLines, 'the shift time was broken across two lines').toBe(1);
});

// The markers are their own test because the two concerns want different DATES: the clearance case
// needs the longest date the app renders, and the marker case needs a date that actually carries
// markers. Folding them into one test meant one of the two ran on a fixture that could not fail it.
test('day detail: the day markers carry the calendar\'s own icons', async ({ page }) => {
    await seedMember(page);
    await page.clock.setFixedTime(new Date('2027-01-20T10:00:00Z'));
    await page.goto('/?date=2026-12-25');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    // 25 December 2026 — Christmas Day AND a bank holiday, so the row carries two chips.
    await page.locator('.calendar-day:not(.other-month)').nth(24).click();
    await expect(page.locator('#dayDetailContent')).toBeVisible();

    // THE CALENDAR'S OWN MARKERS, not a second vocabulary invented for the panel: index.css declares
    // these as cell `::before`/`::after` content. Asserted on the ICONS, as the section header says.
    await expect(page.locator('#dayDetailExtras .ddm-chip')).toHaveCount(2);
    const icons = await page.locator('#dayDetailExtras .ddm-icon').allTextContents();
    expect(icons, 'the chips lost the cell icons they exist to explain').toEqual(['🎄', '⭐']);
});

// WHOSE DAY (18 Nov 2026). The Calendar shows a colleague's days as readily as the reader's own, and on a
// phone the glass blurs the picker that names them, so the panel says whose day it is, as the leave panel
// says whose leave: under the date, clear of the ✕ the date clears, and in the dialog's name. A name picked
// later is the one the next panel names — the cells carry it, so a redraw must too. Names are read from the
// page, never written here.
test('day detail: says whose day it is, under the date and in the dialog\'s name', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMember(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const chosen = async () => ((await page.locator('#teamMemberSelect option:checked').textContent()) ?? '').trim();
    const first = await chosen();
    expect(first, 'premise: a member is chosen').not.toBe('');
    await page.locator('.calendar-day:not(.other-month)').first().click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    await expect(page.locator('#dayDetailWho'), 'the panel does not say whose day it is').toHaveText(first);
    await expect(page.locator('#dayDetailLightbox')).toHaveAttribute('aria-label', `Day details, ${first}`);
    const g = await page.evaluate(() => {
        const b = (/** @type {string} */ s) => { const r = /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
        return { date: b('#dayDetailDate'), week: b('#dayDetailWeek'), who: b('#dayDetailWho'), shift: b('#dayDetailShift'), close: b('#dayDetailClose') };
    });
    // IN SATIN (2.11) the name and the week share the line under the date, the name first.
    expect(g.who.t, 'the name sits under the date').toBeGreaterThanOrEqual(g.date.b - 1);
    expect(Math.abs(g.who.t - g.week.t) <= 1 && g.who.r <= g.week.l + 1, 'the name leads the week\'s line').toBe(true);
    expect(g.shift.t, 'and above the shift').toBeGreaterThanOrEqual(g.who.b - 1);
    expect(g.who.l < g.close.r && g.who.r > g.close.l && g.who.t < g.close.b && g.who.b > g.close.t,
        'the name runs under the close button').toBe(false);

    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/visible/);
    await page.locator('#teamMemberSelect').selectOption({ index: 1 });
    const second = await chosen();
    expect(second, 'premise: another member is chosen').not.toBe(first);
    await page.locator('.calendar-day:not(.other-month)').first().click();
    await expect(page.locator('#dayDetailWho'), 'the panel named the member chosen before').toHaveText(second);
});

// 25 AND 26 DECEMBER (18 Nov 2026). A record that is not leave, on a Christmas day the member was due to
// work, changed the day FROM its Christmas leave, so the pair starts at 🏖️ AL — and the caption called that
// leave the "base roster", whose turn was the very one on the right. The caption and the spoken sentence
// now say it is the Christmas leave. An invented colleague on the line's own pattern, so "due at work" is real.
test('day detail: a Christmas day a record changed from its Christmas leave says so', async ({ page }) => {
    const XMAS = new Date(2026, 11, 25);
    const member = inventedAtWorkOn({ getPatternShift, isWorkedShift, CONFIG }, XMAS);
    await withRosterRows(page, [member]);
    const times = getPatternShift(member, XMAS);
    await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
    await seedMember(page, member.name);
    await page.addInitScript(([name, value]) => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'xmas', memberName: name, date: '2026-12-25', type: 'shift', value, note: '',
            source: 'manual', changedBy: 'X. Manager' }];
    }, [member.name, times]);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)').nth(24).click();
    await expect(page.locator('#dayDetailDate')).toHaveText(/25\sDecember 2026/);
    await expect(page.locator('#dayDetailChangePair .ddc-badge').first(), 'premise: the badge is the leave').toContainText('AL');
    await expect(page.locator('#dayDetailChangeFrom')).toHaveText('Changed from Christmas leave');
    await expect(page.locator('#dayDetailChangeSaid')).toHaveText(/^Changed from Christmas leave to /);
});

// An UNCHANGED day is the state the redesign is really for: it was the one the panel rendered in
// monochrome, so the app's shift colour and glyph read as properties of "something happened"
// rather than of the shift. A plain Late turn and a plain Rest day were one grey card with
// different words on it.
// PINNED, AND EACH GLYPH NAMED (test audit, 22 Dec 2026). This asked only that SOME glyph was drawn: the comparison
// with the cell read `.shift-badge`, which a Satin cell does not have, so it sat behind an `if` that was never true —
// and it compared one UTF-16 unit, which 🌙, 🏠 and 🏖️ share. A panel that led EVERY day with the Rest house passed.
// Two unchanged days of one month now, a worked turn and a rest day, each asked for the glyph the roster gives that
// day (looked up here, in Node, from the pattern), so the glyph must follow the day.
test('day detail: an UNCHANGED day still leads with its own kind glyph', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-16T09:00:00Z'));
    await seedMember(page);
    const member = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    const days = Array.from({ length: 24 }, (_, i) => new Date(2026, 11, i + 1));   // before Christmas Day
    const worked = /** @type {Date} */ (days.find(d => SHIFT_TIME_REGEX.test(getBaseShift(member, d))));
    const rest = /** @type {Date} */ (days.find(d => getBaseShift(member, d) === 'RD'));
    expect(worked && rest, 'premise: December 2026 holds a worked turn and a rest day').toBeTruthy();
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    /** @type {string[]} */ const glyphs = [];
    for (const date of [worked, rest]) {
        const base = getBaseShift(member, date);
        const cell = page.locator(`.calendar-day[data-detail-iso="2026-12-${String(date.getDate()).padStart(2, '0')}"]`);
        // Nothing is seeded, so the day is its base roster, with no change to show.
        await expect(cell, 'premise: the day on screen is the roster\'s').toHaveAttribute('data-detail-shift-value', base);
        await expect(cell).not.toHaveAttribute('data-detail-base');
        await cell.click();
        await expect(page.locator('#dayDetailLightbox')).toHaveClass(/\bopen\b/);
        await expect(page.locator('#dayDetailChange')).toBeHidden();
        const glyph = page.locator('#dayDetailShiftGlyph');
        await expect(glyph, 'an unchanged day drew no kind glyph — the panel is monochrome again').toBeVisible();
        await expect(glyph, `${base}: the panel leads with another kind's glyph`).toHaveText(shiftBadgeParts(base).emoji);
        glyphs.push((await glyph.textContent()) ?? '');
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/\bopen\b/);
    }
    expect(glyphs[0], 'premise: a worked turn and a rest day wear different glyphs').not.toBe(glyphs[1]);
});

// ─── THE DAY PANEL'S TWO NEW LINES, AND THE NARROW-PHONE ACTION ROW (v22.89) ─────────────────────
// Both from an external review. The unit suites own the RULES — which members have a roster week,
// which knowledge state may confirm a day — and these own the WIRING, which is the half this repo
// has recorded losing: a perfect rule whose result is never written, or written into an element
// nothing shows.

test('day detail: states the roster week under the date', async ({ page }) => {
    await seedMember(page);
    // PINNED (1 Oct 2026): it opens the first day of the month on screen, and on 1 Oct WebKit placed the date's box
    // about 3px into the week line's — a sub-pixel layout difference with the month, not a visible overlap — where
    // every September run had passed. A fixed day keeps the geometry check about layout, not about the calendar.
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)').first().click();

    const week = page.locator('#dayDetailWeek');
    await expect(week).toBeVisible();
    // The member's OWN words, not a hardcoded "CEA": the seeded member is on the main rotation, and
    // a fixed-line member must get no row at all (weekContext, unit-tested against the real table).
    await expect(week).toHaveText(/^[A-Za-z]+ Week \d+$/);
    // …and THAT day's week, by number (test audit, 22 Dec 2026): the shape alone passed with every day of the month
    // stating the week of the 1st, and no other test asked the Calendar for the number.
    const member = /** @type {any} */ (teamMembers.find(m => m.name === 'G. Miller'));
    const weekOf = (/** @type {number} */ day) => getWeekNumberForDate(new Date(2026, 8, day), member);
    expect(weekOf(23), 'premise: the 23rd is in another roster week than the 1st').not.toBe(weekOf(1));
    await expect(week).toHaveText(new RegExp(`^[A-Za-z]+ Week ${weekOf(1)}$`));

    // Under the date, above the shift — it is context FOR the date, not a third headline. Measured once the panel
    // has finished opening (its scale(0.88) → 1, polled as the test above does), and all three in ONE read: three
    // separate reads mid-transition each saw a different frame, which passed only on a retry in CI.
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    const [date, wk, shift] = await page.evaluate(() => ['#dayDetailDate', '#dayDetailWeek', '#dayDetailShift']
        .map((sel) => { const r = /** @type {Element} */ (document.querySelector(sel)).getBoundingClientRect(); return { y: r.y, height: r.height }; }));
    expect(wk.y, 'the week sits below the date').toBeGreaterThanOrEqual(date.y + date.height - 2);
    expect(shift.y, 'and above the shift').toBeGreaterThanOrEqual(wk.y + wk.height - 2);

    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/\bopen\b/);
    await page.locator('.calendar-day[data-detail-iso="2026-09-23"]').click();
    await expect(page.locator('#dayDetailDate')).toHaveText(/23\sSeptember 2026/);
    await expect(week, 'a later day states the week of another day').toHaveText(new RegExp(`^[A-Za-z]+ Week ${weekOf(23)}$`));
});

test('day detail: an unchanged day says so, a changed one shows the change instead', async ({ page }) => {
    await page.clock.setFixedTime(OVERRIDES_2026_DAY);   // see the note above the same-KIND test
    await seedMember(page);
    // One override, so the same month holds both states and neither can pass by the fixture alone.
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [];
        for (let m = 1; m <= 12; m++) {
            w.__E2E.docs.push({ id: 'ovc' + m, memberName: 'G. Miller',
                date: '2026-' + String(m).padStart(2, '0') + '-04',
                type: 'shift', value: '07:00-16:00', note: '' });
        }
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const changedIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.detailBaseShift));
    expect(changedIdx, 'the fixture no longer overrides a day in this month').toBeGreaterThan(-1);
    const plainIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.detailDay && !c.dataset.detailBaseShift));
    expect(plainIdx, 'no unchanged day in this month').toBeGreaterThan(-1);

    // THE CHANGED DAY: the change, and never the confirmation — they are one slot.
    await page.locator('.calendar-day:not(.other-month)').nth(changedIdx).click();
    await expect(page.locator('#dayDetailChange')).toBeVisible();
    await expect(page.locator('#dayDetailAsRostered')).toBeHidden();
    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#dayDetailChange')).toBeHidden();

    // THE UNCHANGED DAY: the confirmation, in the same place, and in words.
    await page.locator('.calendar-day:not(.other-month)').nth(plainIdx).click();
    const rostered = page.locator('#dayDetailAsRostered');
    await expect(rostered).toBeVisible();
    await expect(rostered).toHaveText(/as rostered/i);
    await expect(page.locator('#dayDetailChange')).toBeHidden();

    // `hidden` must actually hide, and `display: flex` out-specifies the attribute — the trap
    // page-visibility-parity guards statically and this one can see for real.
    await expect(page.locator('#dayDetailChange')).toHaveCSS('display', 'none');
});

test('day detail: a month before the member joined confirms nothing', async ({ page }) => {
    await withInventedMember(page, { name: 'J. Daexample', currentWeek: 5, startDate: new Date(2026, 4, 5) });
    // THE FOURTH WAY "As rostered" CAN BE UNEARNED, and the only one that is not about knowledge
    // (v22.93). J. Daexample starts 5 May 2026, so April 2026 is before their roster begins:
    // `getBaseShift` suppresses every shift to a rest day, base and effective match, and the day lands
    // in the unchanged branch on a settled month. The panel confirmed a rest day nobody was ever
    // rostered for. Reachable by pressing Prev, as a new starter does. Driven through the REAL roster
    // table, because a fixture would only prove the branch, not that any member reaches it.
    await seedMember(page, 'J. Daexample');
    await seedMemberSession(page, 'J. Daexample');
    await page.goto('/?date=2026-04-01');   // a link that names the date opens its month
    // The one state allowed to say "As rostered": in any other the claim is withheld anyway, and this proves nothing.
    await expect(page.locator('#calendarDisplay > .calendar-container:not(.carousel-panel)'), 'premise: April is read and current')
        .toHaveAttribute('data-override-state', 'render');

    const state = await page.evaluate(() => {
        const cells = [...document.querySelectorAll('.calendar-day:not(.other-month)')]
            .filter(c => c.dataset.detailDay);
        return {
            month:    document.querySelector('.month-year')?.textContent?.trim(),
            n:        cells.length,
            claiming: cells.filter(c => c.dataset.detailAsRostered).length,
        };
    });
    expect(state.month, 'the month the link named must open').toContain('April 2026');
    expect(state.n, 'precondition: the grid rendered its days').toBeGreaterThan(0);
    expect(state.claiming,
        'every day in this month is before J. Daexample started, so none of them is a roster the app ' +
        'can confirm — the rest days shown are suppression, not rostered rest days').toBe(0);

    // And the panel is correspondingly silent, rather than the flag being written and ignored.
    await page.locator('.calendar-day:not(.other-month)').first().click();
    await expect(page.locator('#dayDetailAsRostered')).toBeHidden();
    // The WEEK still shows: the month header states it too, and `weekContext` exists so the two
    // surfaces cannot disagree about who has a rotating week. Silencing one and not the other would
    // be the drift that function was written to prevent.
    await expect(page.locator('#dayDetailWeek')).toBeVisible();
});

// ─── THE DAY PANEL'S HEADING BLOCK, AND THE LEAVE ACTION (v22.91) ────────────────────────────────

test('day detail: the roster week is bound to the date, not floating between it and the shift', async ({ page }) => {
    await seedMember(page);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)').first().click();
    await expect(page.locator('#dayDetailWeek')).toBeVisible();

    const g = await page.evaluate(() => {
        const b = (/** @type {string} */ s) => document.querySelector(s).getBoundingClientRect();
        const date = b('#dayDetailDate'), week = b('#dayDetailWeek'), shift = b('.day-detail-shift');
        return { toDate: Math.round(week.top - (date.top + date.height)),
                 toShift: Math.round(shift.top - (week.top + week.height)),
                 dateFs: parseFloat(getComputedStyle(document.querySelector('#dayDetailDate')).fontSize),
                 weekFs: parseFloat(getComputedStyle(document.querySelector('#dayDetailWeek')).fontSize) };
    });
    // The defect this fixes was EQUIDISTANCE — 9px from the date it belongs to and 8px from the
    // shift it does not, so it read as a floating third line. The numbers are not pinned, only the
    // relationship, which is the thing that carries the meaning.
    expect(g.toDate, `week sits ${g.toDate}px under the date and ${g.toShift}px above the shift`)
        .toBeLessThan(g.toShift);
    // And a real type step, so the two are a heading and its caption rather than two greys.
    expect(g.weekFs, 'the week must be visibly smaller than the date').toBeLessThan(g.dateFs);
});

// ── WHICH YEAR'S ALLOWANCE (v25.18) ─────────────────────────────────────────────────────────────
// A January leave day may come out of the previous year's allowance (leave-year.js). The renderer
// writes the year onto the cell and the panel says so; the leave panel's figures reach across New
// Year and say THAT too, or 2026's Booked would include a day nobody can see in 2026. Unit tests
// pin the rule and the words; only a browser proves the record reaches both panels.
test('day detail: a January leave day moved to last year\'s allowance says so, and the leave panel counts it there', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-11T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        const day = (/** @type {string} */ date, /** @type {any} */ extra = {}) =>
            ({ id: 'al-' + date, memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL', note: '', source: 'manual', ...extra });
        // 5 and 6 Jan 2027 are worked days on his line; the 5th comes out of 2026, the 6th its own year.
        w.__E2E.docs = [day('2027-01-05', { leaveYear: 2026 }), day('2027-01-06')];
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const cell = (/** @type {string} */ day) => page.locator(`.calendar-day:not(.other-month)[data-detail-day="${day}"]`);
    await expect(cell('Tuesday 5 January 2027')).toHaveAttribute('data-detail-shift-value', 'AL');
    await cell('Tuesday 5 January 2027').click();
    const line = page.locator('#dayDetailLeaveYear');
    await expect(line).toBeVisible();
    await expect(line).toHaveText('From the 2026 allowance');
    await page.locator('#dayDetailClose').click();
    // Its own year needs no saying — and absent means HIDDEN, not an empty line drawing its space.
    await cell('Wednesday 6 January 2027').click();
    await expect(line).toBeHidden();
    await expect(line).toHaveCSS('display', 'none');
    await page.locator('#dayDetailClose').click();

    // The leave panel opens on 2027: the 5th is not in 2027's figures, and a line says where it went.
    await page.locator('#alBtn').click();
    await expect(page.locator('#alLbYear')).toHaveText('2027');
    await expect(page.locator('#alLbCarry')).toHaveText('1 day in January comes out of 2026’s allowance.');
    await expect(page.locator('#alLbTaken')).toHaveText('1');      // the 6th, its own year's
    // …and 2026's figures include it, dated next year, with the line saying so.
    await page.locator('#alLbPrevYear').click();
    await expect(page.locator('#alLbYear')).toHaveText('2026');
    await expect(page.locator('#alLbCarry')).toHaveText('Includes 1 day in January 2027.');
    await expect(page.locator('#alLbTaken')).toHaveText('1');
});

test('day detail: an annual-leave day offers the leave dates, and an ordinary day only "Change this day"', async ({ page }) => {
    // SIGNED IN, ON THEIR OWN CALENDAR — the only state the action is offered in (v23.04). This test is
    // about the AL rule; the identity rule has its own test below.
    // `seedMemberSession`, not `seedSession` — `decideAccess` rule 1 wants a restored FIREBASE USER
    // as well as a local session, so a session alone leaves the access type `none` and the Calendar
    // never paints at all (measured, not assumed).
    // PINNED TO SEPTEMBER 2026 (1 Oct 2026): the fixture is September's roster, and it once read the real clock.
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [];
        for (let m = 1; m <= 12; m++) {
            w.__E2E.docs.push({ id: 'al' + m, memberName: 'G. Miller',
                date: '2026-' + String(m).padStart(2, '0') + '-04',
                type: 'annual_leave', value: 'AL', note: '' });
        }
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const alIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.detailShiftValue === 'AL'));
    expect(alIdx, 'the fixture no longer puts leave in this month').toBeGreaterThan(-1);
    // NO action: not leave, not a pay-marked day, and not worked with times ("Who’s on with me", 27 Nov
    // 2026). The row's own guard is about the day that has nothing to offer, so a payday or a worked
    // shift would prove the opposite of what the last block asks.
    const otherIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.detailDay && c.dataset.detailShiftValue !== 'AL'
                        && !c.dataset.paydayIso && !c.dataset.cutoffIso && !c.dataset.detailWorkedTimes));
    expect(otherIdx, 'the fixture has no ordinary day left to check').toBeGreaterThan(-1);

    await page.locator('.calendar-day:not(.other-month)').nth(alIdx).click();
    const leave = page.locator('#dayDetailLeaveBtn');
    await expect(leave).toBeVisible();
    await expect(leave).toHaveText(/leave dates/i);
    // It must NAME its destination, and reach the list rather than the page it sits on — for the
    // YEAR of the day tapped, or leave in next January opens this year's list (whole-app review).
    const alYear = await page.locator('.calendar-day:not(.other-month)').nth(alIdx).getAttribute('data-detail-year');
    expect(alYear).toMatch(/^\d{4}$/);
    await expect(leave).toHaveAttribute('href', `admin.html?alYear=${alYear}#alBookedBox`);
    await expect(page.locator('#dayDetailActions'), 'premise: the list is drawn round it').not.toHaveCSS('display', 'none');
    await page.locator('#dayDetailClose').click();

    // Every other day: absent, and absent MEANS hidden — `display: inline-flex` out-specifies the
    // `hidden` attribute, which on an action would offer a member a route that does not apply.
    await page.locator('.calendar-day:not(.other-month)').nth(otherIdx).click();
    await expect(leave).toBeHidden();
    await expect(leave).toHaveCSS('display', 'none');
    await expect(page.locator('#dayDetailActions > :visible')).toHaveText([/Change this day$/]);
});

// ─── A PERSONAL ACTION MUST BELONG TO SOMEBODY (v23.04) ─────────────────────────────────────────
// Reported by the owner, 6 Sep 2026. "Leave dates" opens Admin's record of YOUR leave and "Pay
// estimate" opens YOUR calculator, so on a colleague's calendar both silently change subject (and on
// the retired staff PIN's shared session neither had a subject at all).
// THE RULE IS UNIT-TESTED NEXT DOOR; THIS IS THE WIRING, which is the half that fails in practice —
// `personalActionsAllowed` is trivially right about every input it is HANDED, and the ways to get
// this wrong are not asking it, asking it once at init (the member selector changes under a page
// that is never reloaded), or handing it the session name as both arguments, which makes it
// tautologically true. Each of those leaves the unit suite green.

test('day detail: YOUR OWN pay-marked day still offers the pay estimate', async ({ page }) => {
    // THE DIRECTION THE GATE CAN BREAK SILENTLY. Every other assertion on this button in this file
    // expects it HIDDEN, so `personal` returning false in the ordinary signed-in case would take the
    // pay route away from every member on every payday and leave the suite green. Measured: hardcoding
    // the panel's pay branch to refuse passed every other test. A refusal test only proves the gate CLOSES.
    // …AND ON THE PAYSLIP THAT DAY BELONGS TO (test audit, 22 Dec 2026). This asked only that the address carried SOME
    // date, and took the month's first pay-marked day — the cut-off, which comes first. A cut-off day's button that
    // opened the calculator on the cut-off's own date, which is no payday, passed here and in every other test. So
    // both kinds are chosen, each by its own mark, in a pinned month that has one of each (November 2026: the cut-off
    // on the 14th, its payday the 20th), and the address must name the payday: the day's own, or the cut-off's.
    await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    for (const kind of /** @type {const} */ (['cutoffIso', 'paydayIso'])) {
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        const marked = await page.evaluate((k) => {
            const cells = [...document.querySelectorAll('.calendar-day:not(.other-month)')];
            const at = cells.findIndex(c => /** @type {HTMLElement} */ (c).dataset[k]);
            return { at, iso: at === -1 ? '' : /** @type {HTMLElement} */ (cells[at]).dataset[k] ?? '' };
        }, kind);
        expect(marked.at, `the month has no ${kind} day to check`).toBeGreaterThan(-1);
        const payday = kind === 'paydayIso' ? marked.iso : paydayForCutoff(marked.iso);
        expect(payday, `premise: ${marked.iso} has a payday`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        if (kind === 'cutoffIso') expect(payday, 'premise: a cut-off is not its own payday').not.toBe(marked.iso);
        await page.locator('.calendar-day:not(.other-month)').nth(marked.at).click();

        const pay = page.locator('#dayDetailPayBtn');
        await expect(pay, `${kind}: no pay estimate offered`).toBeVisible();
        // AND IT MUST ARRIVE. Visible is half the promise — the click closes the panel and calls
        // `navigateToPaycalc`, which is the same gate again and can refuse a second time with nothing
        // on screen to say so, so the button would simply shut the panel and do nothing.
        await pay.click();
        await page.waitForURL(/paycalc\.html\?payday=/);
        expect(new URL(page.url()).searchParams.get('payday'), `${kind} ${marked.iso}: the calculator opened on another payslip`).toBe(payday);
    }
});

test('day detail: a COLLEAGUE’s day offers neither personal action', async ({ page }) => {
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    // Signed in as one member, looking at another — what the member selector is FOR, and the
    // reported case. The leave day is seeded against the member on SCREEN, so the panel has every
    // reason to offer the button except the one that matters.
    // FULL `named` ACCESS FIRST, then the selection moved. The first cut seeded a bare session and
    // a different member, and PASSED — for the wrong reason: a session with no Firebase user leaves
    // the access type `none`, so the buttons were hidden by having no identity at all and the
    // colleague rule was never reached. Proven by mutation: comparing the session name with ITSELF
    // (a tautology that can never refuse) left that version green. A later `addInitScript` wins, so
    // this is a signed-in G. Miller genuinely looking at S. Siexample.
    // PINNED TO SEPTEMBER 2026 (1 Oct 2026): the fixture is September's roster, and it once read the real clock.
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => localStorage.setItem('myb_roster_selected_member', 'S. Siexample'));
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [];
        for (let m = 1; m <= 12; m++) {
            w.__E2E.docs.push({ id: 'al' + m, memberName: 'S. Siexample',
                date: '2026-' + String(m).padStart(2, '0') + '-04',
                type: 'annual_leave', value: 'AL', note: '' });
        }
    });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const alIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.detailShiftValue === 'AL'));
    expect(alIdx, 'the fixture no longer puts leave on the colleague’s month').toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(alIdx).click();
    // ABSENT, and absent MEANS hidden — `display: inline-flex` out-specifies the `hidden`
    // attribute, so a missing CSS rule renders a live button while every check believes it is gone.
    await expect(page.locator('#dayDetailLeaveBtn')).toBeHidden();
    await expect(page.locator('#dayDetailLeaveBtn')).toHaveCSS('display', 'none');
    await expect(page.locator('#dayDetailActions')).toHaveCSS('display', 'none');
    await page.locator('#dayDetailClose').click();

    // AND THE PAY BUTTON, which is gated on a pay-marked DATE and would otherwise be offered on a
    // day belonging to somebody else — the same defect reached by the other of the two routes.
    const payIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.paydayIso || c.dataset.cutoffIso));
    expect(payIdx, 'the month has no pay-marked day to check').toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(payIdx).click();
    await expect(page.locator('#dayDetailPayBtn')).toBeHidden();
    await expect(page.locator('#dayDetailPeriodBtn'), 'a colleague’s hours are theirs').toBeHidden();
    // No PERSONAL action in the row. "Who’s on with <name>" may share it on a worked day: it is not
    // personal, and names the colleague whose shift it asks about (27 Nov 2026).
    await expect(page.locator('#dayDetailActions > :not([hidden]):not(#dayDetailTeamBtn)')).toHaveCount(0);
    const worked = await page.locator('.calendar-day:not(.other-month)').nth(payIdx).getAttribute('data-detail-worked-times');
    await expect(page.locator('#dayDetailActions')).toBeVisible({ visible: !!worked });
});

// ─── "ABSENCE DATES" — THE LEAVE BUTTON'S TWIN (owner, 19 Dec 2026) ─────────────────────────────
// An Absent day (🪑) offers Admin's Recorded Absence dates list for the year of the day tapped, exactly as an
// annual-leave day offers its leave list. The same two rules, and the first matters MORE here: only on the reader's
// own calendar (another member's absence is nobody else's business), and keyed on the EFFECTIVE value, so an absence
// the Calendar hides — on a base rest day it never replaced — offers nothing, because nothing on the day says 🪑.
// Every member here is INVENTED (test-fixtures/invented-members.mjs).

/** A date as the app files one. @param {Date} d */
const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/**
 * The first day on or after `from` — never a Sunday, never Christmas — whose BASE shift for `member` is a worked shift
 * (an absence there shows 🪑) or a rest day (an absence there is hidden).
 * @param {Record<string, any>} member @param {string} from @param {'worked'|'rest'} want
 */
function absenceDayFrom(member, from, want) {
    const d = new Date(`${from}T12:00:00`);
    for (let i = 0; i < 40; i++, d.setDate(d.getDate() + 1)) {
        if (d.getDay() === 0 || (d.getMonth() === 11 && d.getDate() >= 24)) continue;
        const s = getBaseShift(/** @type {any} */ (member), d);
        if (want === 'worked' ? isWorkedShift(s) && s !== 'RDW' : (s === 'RD' || s === 'OFF')) return isoOf(d);
    }
    throw new Error(`no ${want} day from ${from} on ${member.name}'s line`);
}
/** Absence records for `name` on each date. @param {import('@playwright/test').Page} page @param {string} name @param {string[]} dates */
const seedAbsences = (page, name, dates) => page.addInitScript(([n, ds]) => {
    const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
    w.__E2E.docs = /** @type {string[]} */ (ds).map((date, i) => ({ id: `ab${i}`, memberName: n, date, type: 'sick', value: 'SICK', note: '' }));
}, /** @type {[string, string[]]} */ ([name, dates]));

test('day detail: an Absent day offers the absence dates for its own year, and no other day does', async ({ page }) => {
    const me = inventedRow({ name: 'A. Bexample', currentWeek: 3 });
    await withInventedMember(page, me);
    const dec = absenceDayFrom(me, '2026-12-07', 'worked');
    const hidden = absenceDayFrom(me, '2026-12-07', 'rest');     // recorded, and hidden: it replaced no work
    const jan = absenceDayFrom(me, '2027-01-11', 'worked');
    await page.clock.setFixedTime(new Date('2026-12-02T09:00:00Z'));
    await seedMemberSession(page, me.name);
    await seedAbsences(page, me.name, [dec, hidden, jan]);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const btn = page.locator('#dayDetailAbsenceBtn');
    const absent = page.locator('.calendar-day:not(.other-month)[data-detail-shift-value="SICK"]');
    await expect(absent, 'premise: the one absence that shows is drawn, and the hidden one is not').toHaveCount(1);
    await absent.click();
    await expect(btn).toBeVisible();
    await expect(btn).toHaveAccessibleName('Absence dates');   // the 🪑 tile is aria-hidden
    await expect(btn.locator('.sp-tile')).toHaveText('🪑');
    await expect(btn).toHaveAttribute('href', 'admin.html?absenceYear=2026#sickBookedBox');
    await expect(page.locator('#dayDetailLeaveBtn'), 'an absent day is not a leave day').toBeHidden();
    // A thumb-sized target, as every button in the row: 44px on a phone's sheet.
    if ((page.viewportSize()?.width ?? 0) <= 600) expect(await btn.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    await page.locator('#dayDetailClose').click();

    // The absence the Calendar HIDES (a base rest day it replaced no work on) shows 🏠, so it offers nothing.
    const restDay = page.locator(`.calendar-day:not(.other-month)[data-detail-day*=" ${Number(hidden.slice(8))} December "]`);
    await restDay.click();
    await expect(btn).toBeHidden();
    await expect(btn).toHaveCSS('display', 'none');   // hidden MEANS hidden: `display: inline-flex` out-specifies [hidden]
    await page.locator('#dayDetailClose').click();

    // NEXT JANUARY'S ABSENCE NAMES NEXT YEAR, or it opens this year's list without the day just tapped.
    await page.locator('#nextMonth').click();
    const janDay = page.locator('.calendar-day:not(.other-month)[data-detail-shift-value="SICK"]');
    await expect(janDay, 'premise: January\'s absence is drawn').toHaveCount(1);
    await janDay.click();
    await expect(btn).toHaveAttribute('href', 'admin.html?absenceYear=2027#sickBookedBox');
});

test('day detail: a COLLEAGUE’s Absent day offers no absence dates', async ({ page }) => {
    // FULL `named` access as one member, looking at another — the reported shape of the leave button's defect (v23.04).
    const me = inventedRow({ name: 'A. Bexample', currentWeek: 3 });
    const them = inventedRow({ name: 'C. Oexample', currentWeek: 17 });
    await withInventedMember(page, me);
    await withInventedMember(page, them);
    await page.clock.setFixedTime(new Date('2026-12-02T09:00:00Z'));
    await seedMemberSession(page, me.name);
    await page.addInitScript((n) => localStorage.setItem('myb_roster_selected_member', n), them.name);
    await seedAbsences(page, them.name, [absenceDayFrom(them, '2026-12-07', 'worked')]);
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const absent = page.locator('.calendar-day:not(.other-month)[data-detail-shift-value="SICK"]');
    await expect(absent, 'premise: the colleague\'s absence is drawn').toHaveCount(1);
    await absent.click();
    await expect(page.locator('#dayDetailContent')).toBeVisible();
    await expect(page.locator('#dayDetailAbsenceBtn'), 'a colleague\'s absence opened the reader\'s own absence list').toBeHidden();
    await expect(page.locator('#dayDetailAbsenceBtn')).toHaveCSS('display', 'none');
});

// "CHANGE THIS DAY" (owner, 28 Dec 2026), AS SOMEBODY DOES IT: tap the day, press the row, choose, save. Through both
// real pages, because each half can be right and the day still not be the one asked for.
/** The day cell for `iso` in the month on screen. @param {import('@playwright/test').Page} page @param {string} iso */
const cellOn = (page, iso) => page.locator(`.calendar-day:not(.other-month)[data-detail-iso="${iso}"]`);
/** Open Admin from that day's panel. @param {import('@playwright/test').Page} page @param {string} iso */
async function changeThisDay(page, iso) {
    await cellOn(page, iso).click();
    await expect(page.locator('#dayDetailEditBtn')).toHaveAccessibleName('Change this day');
    expect(await page.locator('#dayDetailActions > :not([hidden])').last().getAttribute('id'), 'always the last row, so it is always in one place').toBe('dayDetailEditBtn');
    await pressInDayPanel(page, 'Edit');
    await page.waitForURL(/\/admin\.html\?/);
    const row = page.locator('.day-row.asked');
    await expect(row).toHaveAttribute('data-date', iso);
    return row;
}
for (const who of /** @type {const} */ (['member', 'manager'])) {
    test(`day detail: "Change this day" takes a ${who} from the day to the saved change, and one Back returns`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        const me = inventedRow({ name: 'A. Bexample', currentWeek: 3 }), them = inventedRow({ name: 'C. Oexample', currentWeek: 17 });
        await withInventedMember(page, me);
        await withInventedMember(page, them);
        if (who === 'manager') await withManagers(page, [me.name]);
        // Late in the week, on a small phone: the day is under the fold until it is brought into view.
        if (isTouchProject(test.info())) await page.setViewportSize({ width: 375, height: 560 });
        const iso = '2026-12-11';   // a Friday
        await page.clock.setFixedTime(new Date('2026-12-02T09:00:00Z'));
        await seedMemberSession(page, me.name);
        await seedAbsences(page, me.name, []);
        // Another tab leaves a colleague on Admin: "this day" is still the reader's own.
        await page.addInitScript((n) => { if (location.search.includes('change=')) localStorage.setItem('myb_roster_selected_member', n); }, them.name);
        await page.goto('/');
        await expect(cellOn(page, iso)).toBeVisible();
        const row = await changeThisDay(page, iso);

        await expect(page.locator('#fieldMember')).toHaveValue(me.name);
        await expect(row.locator('.day-cb')).toBeChecked();
        await expect(page.locator('.day-cb:checked'), 'that day alone').toHaveCount(1);
        await expect(page.locator('#bulkBar'), 'one day needs no many-days panel, which would push it down the phone').toHaveClass(/sp-folded/);
        await expect(page.locator('#stagedBar'), 'nothing is changed until a type is chosen').toBeHidden();
        await expect(page.locator('#saveBtnHint')).toHaveText('Choose a type for the ticked day, then save');
        await expect(row, 'the keyboard, and a screen reader, are on the day').toBeFocused();
        await expect(row).toHaveCSS('outline-style', 'solid');
        await expect(row.locator('.pill-shift')).toBeInViewport({ ratio: 1 });

        await row.locator('.pill-shift').click();
        await expect(row, 'the ring says where you arrived, not where you are working').toHaveCSS('outline-style', 'none');
        await row.locator('.day-start').fill('09:00');
        await row.locator('.day-end').fill('17:00');
        await page.locator('#saveBtn').click();
        await expect(page.locator('#formFeedback')).toContainText('saved', { timeout: 10000 });
        expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).map((/** @type {any} */ w) => [w.memberName, w.date, w.type, w.value])))
            .toEqual([[me.name, iso, 'shift', '09:00-17:00']]);

        await page.reload();
        await page.waitForSelector('.day-row', { timeout: 10000 });
        await expect(page).toHaveURL(new RegExp(`/admin\\.html\\?date=${iso}$`));
        await expect(page.locator('.day-row.asked, .day-cb:checked'), 'a reload opened the day afresh').toHaveCount(0);
        await page.goBack();
        await expect(page.locator('.calendar-day').first(), 'one Back is the Calendar').toBeVisible();
        expect(errors).toEqual([]);
    });
}

test('day detail: "Change this day" on a changed day says how to undo it, and that is what undoes it', async ({ page }) => {
    const me = inventedRow({ name: 'A. Bexample', currentWeek: 3 });
    await withInventedMember(page, me);
    const iso = absenceDayFrom(me, '2026-12-14', 'worked');
    await page.clock.setFixedTime(new Date('2026-12-02T09:00:00Z'));
    await seedMemberSession(page, me.name);
    await seedAbsences(page, me.name, [iso]);
    await page.goto('/');
    await expect(cellOn(page, iso)).toBeVisible();
    const row = await changeThisDay(page, iso);

    await expect(row.locator('.day-cb'), 'its choices are open already, and a tick is only for the many-days panel').not.toBeChecked();
    const undo = row.locator('.undo-key');
    await expect(undo).toBeVisible();
    await expect(undo).toHaveText('To undo this change, select Absent again, then save');
    await row.locator('.pill-sick').click();
    await expect(row.locator('.overwrite-badge')).toContainText('Removing');
    await expect(undo).toBeHidden();
    await page.locator('#saveBtn').click();
    await expect(page.locator('#stagedBar')).toBeHidden({ timeout: 10000 });
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.deletedPaths)).toEqual(['overrides/ab0']);
});

test('day detail: a COLLEAGUE’s day cannot be changed from the Calendar', async ({ page }) => {
    const me = inventedRow({ name: 'A. Bexample', currentWeek: 3 }), them = inventedRow({ name: 'C. Oexample', currentWeek: 17 });
    await withInventedMember(page, me);
    await withInventedMember(page, them);
    await withManagers(page, [me.name]);   // even for somebody Admin would let change it (owner: personal actions are your own)
    await seedMemberSession(page, me.name);
    await page.addInitScript((n) => localStorage.setItem('myb_roster_selected_member', n), them.name);
    await page.goto('/');
    // A day with nothing else to offer either: the list goes with its rows, or it would draw an empty white box under the day.
    await page.locator('.calendar-day:not(.other-month)[data-detail-shift-value="RD"]:not([data-payday-iso]):not([data-cutoff-iso])').first().click();
    await expect(page.locator('#dayDetailContent')).toBeVisible();
    await expect(page.locator('#dayDetailEditBtn')).toHaveCSS('display', 'none');
    await expect(page.locator('#dayDetailActions')).toHaveCSS('display', 'none');
});

// AND IT MUST ARRIVE: the Absence card open, the list's own fold open, the list pinned to the year of the day tapped,
// and the WHOLE list on screen (its bottom edge, as the leave list's landing is judged — "did it scroll?" passes on a
// landing at the card with the list below the fold). For a self-service member, and for a manager on their own
// calendar, whose Absence card is not locked to them but follows the member they were looking at.
for (const who of /** @type {const} */ (['member', 'manager'])) {
    test(`day detail: "Absence dates" lands a ${who} on the Recorded Absence dates for that year, in view`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.setViewportSize({ width: 390, height: 844 });
        const me = inventedRow({ name: 'A. Bexample', currentWeek: 3 });
        await withInventedMember(page, me);
        if (who === 'manager') await withManagers(page, [me.name]);
        // TWO YEARS, so the pin is visible: with no year named the list opens on the LATEST (2027).
        const dec = absenceDayFrom(me, '2026-12-07', 'worked');
        await page.clock.setFixedTime(new Date('2026-12-02T09:00:00Z'));
        await seedMemberSession(page, me.name);
        await seedAbsences(page, me.name, [dec, absenceDayFrom(me, '2027-01-11', 'worked')]);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('.calendar-day:not(.other-month)[data-detail-shift-value="SICK"]').click();
        await pressInDayPanel(page, 'Absence');
        await page.waitForURL(/\/admin\.html\?absenceYear=2026#sickBookedBox$/);
        await page.waitForSelector('.day-row', { timeout: 10000 });

        const OPEN = /(^|\s)open(\s|$)/;
        await expect(page.locator('#sickBody'), 'the Absence card must open — the list lives inside it').toHaveClass(OPEN);
        await expect(page.locator('#sickBookedBody'), 'and the list\'s own fold').toHaveClass(OPEN);
        await expect(page.locator('#sickChevron')).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#sickBookedChevron')).toHaveAttribute('aria-expanded', 'true');
        await expect(page.locator('#sickBookedBox')).toBeVisible();
        await expect(page.locator('#sickBookedBody .al-year-chip.is-active'), 'pinned to the year of the day tapped').toHaveText('2026');

        /** @type {{ top: number, bottom: number, vh: number } | null} */ let last = null;
        await expect.poll(async () => {
            const now = await page.evaluate(() => {
                const r = /** @type {HTMLElement} */ (document.getElementById('sickBookedBox')).getBoundingClientRect();
                return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: window.innerHeight };
            });
            const stopped = !!last && last.top === now.top && last.bottom === now.bottom;
            last = now;
            if (stopped && now.top >= 0 && now.bottom <= now.vh) return 'the whole list on screen';
            return `top ${now.top}, bottom ${now.bottom}, viewport ${now.vh}${stopped ? '' : ' (still moving)'}`;
        }, { intervals: [150], timeout: 6_000, message: 'the list must be on screen — the WHOLE list' })
            .toBe('the whole list on screen');
        expect(errors).toHaveLength(0);
    });
}

// ─── THE PAY ROUTE, WHICH IS NOW ONE ROUTE ───────────────────────────────────────────────────────
// A desktop CLICK on a pay-marked cell and keyboard ENTER on one once called `navigateToPaycalc`
// directly, round the panel's gate, so a colleague's calendar still jumped. A click now opens the
// panel on every pointer type (v23.59), so the only way a pointer reaches the calculator is
// `#dayDetailPayBtn`, which `personalActionsAllowed` governs. What these tests watch is the thing
// that has broken before: the button appearing, or not appearing, for the wrong person.

test('calendar: a click on a pay day opens the panel and offers no jump from a colleague’s month', async ({ page }) => {
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => localStorage.setItem('myb_roster_selected_member', 'S. Siexample'));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();

    const payIdx = await page.evaluate(() => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
        .findIndex(c => c.dataset.paydayIso || c.dataset.cutoffIso));
    expect(payIdx, 'the month has no pay-marked day to click').toBeGreaterThan(-1);
    await page.locator('.calendar-day:not(.other-month)').nth(payIdx).click();

    // The panel opens — the v23.59 behaviour, and the half a "does not navigate" assertion cannot
    // tell apart from a click that did nothing at all, which is what this used to be on desktop.
    await expect(page.locator('#dayDetailLightbox')).toBeVisible();
    await expect(page.locator('#dayDetailPayBtn'), 'a colleague’s pay day offers no jump').toBeHidden();
    // Asserted as the URL rather than "no navigation happened", because the failure this catches is
    // ARRIVING somewhere — paycalc would take it, show its own sign-in and look perfectly healthy,
    // which is the whole reason the jump was confusing rather than broken.
    expect(page.url(), 'a colleague’s pay day must not open YOUR calculator').not.toContain('paycalc');
});

// (Your OWN pay day, through the panel to the calculator on its own payslip: "YOUR OWN pay-marked day still offers the pay
// estimate", above. A second test of it here asked only that the address held some date, until 24 Dec 2026.)

// BY KEYBOARD TOO, ON YOUR OWN CALENDAR AND A COLLEAGUE'S (owner, 27 Dec 2026). Enter jumped to Pay from your own pay cells until
// then, so a keyboard never reached that day's panel, nor "Your period in numbers" in it. Both kinds of cell, each chosen by its mark.
test('calendar: Enter on a payday or a cut-off opens that day’s panel, with Pay one press further on your own', async ({ page }, info) => {
    test.skip(isTouchProject(info), 'Enter on a focused cell is the keyboard route');
    await withInventedMember(page, { name: 'S. Siexample', currentWeek: 17 });
    await page.clock.setFixedTime(new Date('2026-11-16T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    for (const shown of ['G. Miller', 'S. Siexample']) {
        await page.addInitScript(name => localStorage.setItem('myb_roster_selected_member', name), shown);
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        for (const kind of ['paydayIso', 'cutoffIso']) {
            const idx = await page.evaluate(k => [...document.querySelectorAll('.calendar-day:not(.other-month)')]
                .findIndex(c => /** @type {HTMLElement} */ (c).dataset[k]), kind);
            expect(idx, `the month has no ${kind} day to focus`).toBeGreaterThan(-1);
            await page.locator('.calendar-day:not(.other-month)').nth(idx).evaluate(el => /** @type {HTMLElement} */ (el).focus());
            await page.keyboard.press('Enter');
            await expect(page.locator('#dayDetailLightbox'), `${shown}, ${kind}: Enter did not open the panel`).toBeVisible();
            for (const id of ['#dayDetailPayBtn', '#dayDetailPeriodBtn']) await expect(page.locator(id)).toBeVisible({ visible: shown === 'G. Miller' });
            await page.keyboard.press('Escape');
            await expect(page.locator('#dayDetailLightbox')).toBeHidden();
        }
        expect(page.url(), 'Enter opened the calculator').not.toContain('paycalc');
    }
});

// ── EVERY WAY OUT OF A PANEL: ONE BACK RETURNS TO THE CALENDAR (lightbox review, 22 Nov 2026) ──────
// The New link notice's rule (calendar-notices.spec.js, 18 Nov 2026) for the leave panel's two links, the day panel's
// "Leave dates" and its Pay estimate. A plain link followed from inside an open panel stacked the next page
// on top of the panel's own history entry, which carries the Calendar's address: Back reloaded the Calendar
// on that entry, and the Back after it did nothing. The links now REPLACE the panel's entry
// (`followLinkOutOf`), and Pay estimate waits for the close's own Back before it jumps
// (`whenHistorySettled`). Playwright runs with the back/forward cache off, so Back always reloads here.
/**
 * From the page an exit opened: one Back lands on the Calendar on an entry no overlay holds, and the next
 * leaves it for the page the member came from.
 * @param {import('@playwright/test').Page} page @param {RegExp} landed
 */
async function oneBackReturnsToCalendar(page, landed) {
    await expect(page).toHaveURL(landed);
    await page.goBack();
    await expect(page).toHaveURL(/\/(index\.html)?$/);
    expect(await page.evaluate(() => history.state?.mybOverlay ?? null),
        'Back landed on the panel\'s own entry, whose next Back nothing answers').toBeNull();
    await page.goBack();
    await expect(page, 'one more Back leaves the Calendar').toHaveURL(/\/railcard-guide\.html$/);
}

for (const [label, sel, landed] of /** @type {const} */ ([
    ['Record leave', '#alLightboxContent .al-lb-link:not(#alLbViewLink)', /\/admin\.html#book-annual-leave$/],
    ['Leave dates', '#alLbViewLink', /\/admin\.html\?alYear=2026#alBookedBox$/],
])) {
    test(`calendar: the leave panel's "${label}" — one Back returns to the Calendar, and the next leaves it`, async ({ page }) => {
        const errors = collectFatalErrors(page);
        await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
        await seedMemberSession(page, 'G. Miller');
        await page.goto('/railcard-guide.html');              // where the member came from
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('#alBtn').click();
        await expect(page.locator(sel)).toBeVisible();
        await expect(page.locator(sel)).toHaveAccessibleName(label);   // its words: in Satin a hidden tile stands before them
        await page.locator(sel).click();
        await oneBackReturnsToCalendar(page, landed);
        expect(errors).toHaveLength(0);
    });
}

test('calendar: the day panel\'s "Leave dates" — one Back returns to the Calendar, and the next leaves it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        w.__E2E.docs = [{ id: 'al9', memberName: 'G. Miller', date: '2026-09-04', type: 'annual_leave', value: 'AL', note: '' }];
    });
    await page.goto('/railcard-guide.html');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const alDay = page.locator('.calendar-day:not(.other-month)[data-detail-shift-value="AL"]').first();
    await expect(alDay, 'premise: the seeded leave day is drawn').toBeVisible();
    await alDay.click();
    await expect(page.locator('#dayDetailLeaveBtn')).toBeVisible();
    await pressInDayPanel(page, 'Leave');
    await oneBackReturnsToCalendar(page, /\/admin\.html\?alYear=2026#alBookedBox$/);
    expect(errors).toHaveLength(0);
});

test('calendar: the day panel\'s Pay estimate — one Back returns to the Calendar, and the next leaves it', async ({ page }) => {
    const errors = collectFatalErrors(page);
    await page.clock.setFixedTime(new Date('2026-10-02T09:00:00Z'));
    await seedMemberSession(page, 'G. Miller');
    await page.goto('/railcard-guide.html');
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const payDay = page.locator('.calendar-day:not(.other-month)[data-payday-iso]').first();
    await expect(payDay, 'premise: the month has a payday').toBeVisible();
    await payDay.click();
    await expect(page.locator('#dayDetailPayBtn')).toBeVisible();
    await pressInDayPanel(page, 'Pay');
    await oneBackReturnsToCalendar(page, /\/paycalc\.html\?payday=\d{4}-\d{2}-\d{2}$/);
    expect(errors).toHaveLength(0);
});

// ── A TALL PANEL ON A PHONE ON ITS SIDE (7 Nov 2026, iPhone audit) ──────────────────────────────
// The day panel and the leave panel had no height cap, and `.lb-content` scrolls only once
// something caps it. The overlay centres its panel, so on a phone in landscape — 375 to 402px of
// height — a tall panel ran off the top and the bottom together, the ✕ that closes it with it.
// MEASURED, because every element is present and readable either way: nothing behavioural fails,
// and the visual baselines are portrait.
// Each case is one that CAN fail. The leave panel with a Christmas line (measured 426px of content)
// is taller than either screen at the default text size. The tallest day panel at the default size
// is Christmas Day's, and at 318px it FITS a 375px screen — so it is also read under 1.3× text, the
// way an Android phone set to large text draws it, where it does not. And the cap brought its own
// failure, which is why "nothing squashed" is asserted beside "on screen": a capped flex column
// shrinks a child whose flex minimum is zero before it scrolls, and the leave panel's figures were
// cut to a 13px strip with the panel still not scrolling.
for (const [width, height] of [[667, 375], [874, 402]]) {
    test(`day detail and the leave panel fit a phone held sideways, ✕ and all, at ${width}×${height}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await page.clock.setFixedTime(new Date('2026-12-10T09:00:00Z'));
        await seedMemberSession(page, 'G. Miller');
        await page.addInitScript(() => {
            const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
            // A worked Boxing Day, so the leave panel carries its lieu-day breakdown as well.
            w.__E2E.docs = [{ id: 'bx', memberName: 'G. Miller', date: '2026-12-26', type: 'rdw',
                value: '13:30-21:00', note: '', source: 'manual' }];
        });
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();

        /** Every used font size in a panel × k, read before any is written so none compounds.
         *  @param {string} sel @param {number} k */
        const scaleTextIn = (sel, k) => page.evaluate(([s, mult]) => {
            const els = /** @type {HTMLElement[]} */ ([...document.querySelectorAll(`${s}, ${s} *`)]);
            const px = els.map(e => parseFloat(getComputedStyle(e).fontSize));
            els.forEach((e, i) => { if (px[i]) e.style.fontSize = `${px[i] * Number(mult)}px`; });
        }, [sel, String(k)]);

        /** The panel and its ✕ are on screen, no zone is squashed, and its last row scrolls into view.
         *  @param {string} panel @param {string} close @param {string} what */
        const fitsTheScreen = async (panel, close, what) => {
            const g = await page.evaluate(([p, c]) => {
                const el = /** @type {HTMLElement} */ (document.querySelector(p));
                const zones = [...el.children].filter(k => {
                    const cs = getComputedStyle(k);
                    return cs.display !== 'none' && cs.position !== 'absolute';   // the ✕ is out of flow
                });
                const box = (/** @type {Element} */ e) => e.getBoundingClientRect();
                // SQUASHED = shorter under the cap than without it. Not scrollHeight against
                // clientHeight: a glyph that hangs below its line overflows its zone by a pixel or two
                // at any height, and that is not the cap's doing.
                const capped = zones.map(z => box(z).height);
                el.style.maxHeight = 'none';
                const free = zones.map(z => box(z).height);
                el.style.maxHeight = '';
                const out = { panel: box(el), close: box(/** @type {Element} */ (document.querySelector(c))), vh: innerHeight,
                    squashed: zones.filter((z, i) => capped[i] < free[i] - 0.5).map(z => `${z.id || z.className} ${capped[zones.indexOf(z)]}/${free[zones.indexOf(z)]}px`),
                    lastBottom: 0, panelBottom: 0 };
                el.scrollTop = el.scrollHeight;               // as far down as the member can scroll it
                out.lastBottom = box(zones[zones.length - 1]).bottom;
                out.panelBottom = box(el).bottom;
                el.scrollTop = 0;
                return out;
            }, [panel, close]);
            expect(g.panel.top, `${what}: the top of the panel is above the screen`).toBeGreaterThanOrEqual(0);
            expect(g.panel.bottom, `${what}: the bottom of the panel is below the screen`).toBeLessThanOrEqual(g.vh);
            expect(g.close.top, `${what}: the ✕ is off the top of the screen`).toBeGreaterThanOrEqual(0);
            expect(g.close.bottom, `${what}: the ✕ is off the screen`).toBeLessThanOrEqual(g.vh);
            expect(g.squashed, `${what}: squashed to fit instead of scrolling`).toEqual([]);
            expect(g.lastBottom, `${what}: the last row cannot be scrolled into view`).toBeLessThanOrEqual(g.panelBottom + 1);
        };

        // ── The day panel: Christmas Day, due at work, so leave never counted ──
        const christmas = page.locator('.calendar-day:not(.other-month)[data-detail-day="Friday 25 December 2026"]');
        const dayPanel = page.locator('#dayDetailContent');
        await christmas.click();
        await expect(page.locator('#dayDetailChristmas')).toBeVisible();
        await expect(dayPanel).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
        await fitsTheScreen('#dayDetailContent', '#dayDetailClose', 'the day panel');
        await scaleTextIn('#dayDetailContent', 1.3);
        await fitsTheScreen('#dayDetailContent', '#dayDetailClose', 'the day panel under 1.3× text');
        await page.locator('#dayDetailClose').click();
        await expect(page.locator('#dayDetailLightbox')).not.toHaveClass(/open/);

        // ── The leave panel, carrying the Christmas line ──
        await page.locator('#alBtn').click();
        await expect(page.locator('#alLbChristmas')).toBeVisible();
        await expect(page.locator('#alLightboxContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
        await fitsTheScreen('#alLightboxContent', '#alLightboxClose', 'the leave panel');
        // And the ✕ closes it — reachable is the point.
        await page.locator('#alLightboxClose').click();
        await expect(page.locator('#alLightbox')).not.toHaveClass(/open/);
    });
}

// ── ON A PHONE THE DAY PANEL IS A BOTTOM SHEET (owner, 29 Nov 2026: "Do the day panel only for now") ─────
// 600px and narrower it rises from the bottom edge, full width, under a grab handle that closes it by a press or
// a drag down; wider it is centred, as before. The shape is index.css's, the drag sheet-drag.js's, and the lift that
// keeps the tapped day above the sheet calendar-day-sheet.js's, whose decisions calendar-day-sheet.test.mjs pins. What
// only a browser can show is here: where the sheet sits, that a drag ends in the lightbox's own close (so Back,
// focus and the scroll lock come out as the ✕ leaves them), and that the day the member tapped is not under it.

/** Open the day panel on the nth day of September 2026 at a size, and wait for it to finish rising.
 *  @param {import('@playwright/test').Page} page @param {number} nth @param {{ width: number, height: number }} size */
async function openDayAt(page, nth, size) {
    await page.setViewportSize(size);
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)').nth(nth).click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
}
const PHONE = { width: 375, height: 812 };

test('day detail: on a phone the panel is a sheet on the bottom edge, full width, its handle and ✕ both there', async ({ page }) => {
    await openDayAt(page, 14, PHONE);
    const g = await page.locator('#dayDetailContent').evaluate(el => {
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return { l: r.left, r: r.right, b: r.bottom, vw: innerWidth, vh: innerHeight, top: cs.borderTopLeftRadius,
            foot: cs.borderBottomLeftRadius, edge: cs.borderBottomWidth };
    });
    expect(Math.abs(g.b - g.vh), `the sheet's bottom edge (${g.b}) is not the screen's (${g.vh})`).toBeLessThanOrEqual(1);
    expect([g.l, g.r], 'the sheet does not span the width').toEqual([0, g.vw]);
    expect([g.top, g.foot, g.edge], 'top corners rounded, bottom square, no bottom border').toEqual(['24px', '0px', '0px']);
    // The page is DIMMED, not blurred, so the day above the sheet stays readable. IN SATIN (2.11) the sheet is opaque, its
    // own ground (`--sheet-ground`), where the previous design's was glass.
    await expect(page.locator('#dayDetailLightbox')).toHaveCSS('backdrop-filter', 'none');
    await expect(page.locator('#dayDetailContent')).toHaveCSS('backdrop-filter', 'none');
    expect(await page.locator('#dayDetailContent').evaluate(el => {
        const probe = el.appendChild(document.createElement('i'));
        probe.style.backgroundColor = 'var(--sheet-ground)';
        const ground = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return getComputedStyle(el).backgroundColor === ground;
    }), 'the sheet stands on its own ground').toBe(true);
    // The handle and, beside it, the ✕ — the one close a keyboard and a screen reader are given.
    await expect(page.locator('#dayDetailGrab')).toBeVisible();
    await expect(page.locator('#dayDetailClose')).toBeVisible();
    await expect(page.locator('#dayDetailClose')).toHaveAccessibleName('Close');
    await expect(page.getByRole('dialog', { name: /^Day details/ })).toBeVisible();
});

// THE "MORE BELOW" FADE SPANS THE SHEET: the day panel is a centred flex column, where the fade (an empty
// `::after`) shrank to its content and was drawn 0px wide — a scrolling sheet then looked as if it ended at the fold.
test('day detail: on a phone the sheet’s "more below" fade spans the sheet', async ({ page }) => {
    await openDayAt(page, 14, PHONE);
    const g = await page.locator('#dayDetailContent').evaluate(el => {
        el.classList.add('has-more');
        const fade = getComputedStyle(el, '::after');
        return { w: parseFloat(fade.width), inner: el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight) };
    });
    expect(g.w, 'the fade is drawn narrower than the sheet’s content').toBeGreaterThanOrEqual(g.inner - 1);
});

for (const size of [{ width: 1280, height: 800 }, { width: 768, height: 1024 }]) {
    test(`day detail: at ${size.width}px the panel is centred as before, with no handle`, async ({ page }) => {
        await openDayAt(page, 14, size);
        const g = await page.locator('#dayDetailContent').evaluate(el => {
            const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
            return { cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2, w: r.width, vw: document.documentElement.getBoundingClientRect().width, vh: innerHeight,
                foot: cs.borderBottomLeftRadius, edge: cs.borderBottomWidth };
        });
        expect(Math.abs(g.cx - g.vw / 2), 'not centred across').toBeLessThanOrEqual(1);
        expect(Math.abs(g.cy - g.vh / 2), 'not centred down').toBeLessThanOrEqual(1);
        expect(g.w, 'the standard pop-up’s width, never under 360px: a long date and a changed day’s lines each sit on one').toBe(size.width >= 1200 ? 400 : 360);
        // IN SATIN (2.11) the panel has no edge line, and the page behind is dimmed, not blurred, as under the sheet.
        expect([g.foot, g.edge]).toEqual(['24px', '0px']);
        await expect(page.locator('#dayDetailLightbox'), 'the centred panel dims the page, with no blur').toHaveCSS('backdrop-filter', 'none');
        await expect(page.locator('#dayDetailGrab')).toBeHidden();
    });
}

// (The sheet's drag away, its short drag snapping back, the handle kept out of Tab and the accessibility tree, and its
// keys are picker-sheets.spec.js's, where the day sheet is a row beside every other sheet that shares sheet-drag.js.)

// A THUMB'S ACTIONS (owner's mock-up, 29 Nov 2026): on the sheet every action is 44px tall or more and full width, one
// under another, so one action and two look alike — side by side, "Who’s on with me" broke onto a second line. They are
// the rows of one white list (Satin §4), so "full width" is the list's, inside its edge.
test('day detail: on the sheet the actions are rows of one list, 44px or more, full width and stacked', async ({ page }) => {
    await page.addInitScript(() => {
        const w = /** @type {any} */ (window); w.__E2E = w.__E2E || {};
        // 25 September 2026 is a payday, and worked: Pay estimate and Who’s on with me both.
        w.__E2E.docs = [{ id: 'p', memberName: 'G. Miller', date: '2026-09-25', type: 'shift', value: '07:00-16:00', note: '' }];
    });
    await page.setViewportSize(PHONE);
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)[data-detail-iso="2026-09-25"]').click();
    await expect(page.locator('#dayDetailPayBtn')).toBeVisible();
    await expect(page.locator('#dayDetailTeamBtn')).toBeVisible();
    // Measured once the sheet has stopped moving: mid-slide, a box read under load is 43.9999px (4 Dec 2026).
    await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))));
    const g = await page.evaluate(() => {
        const box = (/** @type {string} */ s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect();
        const row = box('.day-detail-actions'), pay = box('#dayDetailPayBtn'), team = box('#dayDetailTeamBtn'), panel = box('#dayDetailShift');
        return { row: [row.left + 1, row.right - 1], list: [row.left, row.right], card: [panel.left, panel.right], pay: [pay.left, pay.right, pay.height, pay.bottom], team: [team.left, team.right, team.height, team.top],
            lines: /** @type {Element} */ (document.querySelector('#dayDetailTeamLabel')).getClientRects().length };
    });
    expect(g.list, 'the list is as wide as the day\'s card over it').toEqual(g.card);
    expect([g.pay[0], g.pay[1]], 'Pay estimate is not full width').toEqual(g.row);
    expect([g.team[0], g.team[1]], 'Who’s on with me is not full width').toEqual(g.row);
    expect(g.pay[2]).toBeGreaterThanOrEqual(44);
    expect(g.team[2]).toBeGreaterThanOrEqual(44);
    expect(g.team[3], 'the two are not one under the other').toBeGreaterThanOrEqual(g.pay[3]);
    expect(g.lines, 'a label broke over two lines').toBe(1);
});

// THE ✕ IS THE CLOSE; THE HANDLE IS FOR A POINTER (owner, 29 Nov 2026): two controls named "Close" in one dialog were two
// Tab stops and two announcements. Held, with Enter and Space on the ✕, in picker-sheets.spec.js.

test('day detail: a day in the month’s last row stays in view above the sheet, and the page settles back on close', async ({ page }) => {
    // A SHORT PHONE, and the one-off notification offer already answered: the offer stands 161px above the month wherever
    // the browser can still ask (full Chrome), and not where it cannot (CI's headless shell reports `denied`), so on a
    // taller phone the month's last row sat under the sheet in one and clear of it in the other (2.11).
    await page.setViewportSize({ width: 375, height: 667 });
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    // The swipe hint fades after 6s and takes its height with it, moving the grid under a measurement.
    await page.addInitScript(() => { localStorage.setItem('myb_swipe_hint_seen', '1'); localStorage.setItem('myb_notif_prompt_done', '1'); });
    await page.goto('/');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    const last = page.locator('.calendar-day:not(.other-month)').last();
    await last.scrollIntoViewIfNeeded();                     // where the click would put it
    const before = await last.boundingBox();
    const sheetTopIfUnmoved = 667 - 200;
    expect(before && before.y + before.height > sheetTopIfUnmoved, 'premise: the last row sits where a sheet covers it').toBe(true);
    await last.click();
    await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    const clear = () => page.evaluate(() => {
        const cells = document.querySelectorAll('.calendar-day:not(.other-month)');
        const c = cells[cells.length - 1].getBoundingClientRect();
        const s = /** @type {Element} */ (document.querySelector('#dayDetailContent')).getBoundingClientRect();
        return c.top >= 0 && c.bottom <= s.top;
    });
    await expect.poll(clear, 'the tapped day is under the sheet').toBe(true);
    // …and it wears the grid's own "this cell" ring, the focus outline, while the sheet is about it.
    await expect(last).toHaveCSS('outline-style', 'solid');
    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#dayDetailLightbox')).toBeHidden();
    await expect.poll(async () => (await last.boundingBox())?.y, 'the page did not settle back where it was').toBe(before?.y);
    await expect(last).not.toHaveClass(/\bdd-open-day\b/);
});

test('day detail: the ✕ is placed afresh when the phone turns with the panel open', async ({ page }) => {
    // Sheet and centred dialog place the ✕ differently; pinned once at open, it sat 24px low after a turn.
    await page.setViewportSize(PHONE);
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.goto('/');
    const offset = () => page.evaluate(() => {
        const c = /** @type {Element} */ (document.querySelector('#dayDetailContent')).getBoundingClientRect();
        const x = /** @type {Element} */ (document.querySelector('#dayDetailClose')).getBoundingClientRect();
        return [Math.round(x.top - c.top), Math.round(c.right - x.right)];
    });
    const open = async () => {
        await page.locator('.calendar-day:not(.other-month)').nth(9).click();
        await expect(page.locator('#dayDetailContent')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
    };
    // Where a panel opened at the turned width puts it…
    await page.setViewportSize({ width: 900, height: 700 });
    await open();
    const fresh = await offset();
    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#dayDetailLightbox')).toBeHidden();
    // …is where the panel opened on the phone ends up after the turn. Polled: WebKit reports the
    // breakpoint change a frame after the resize returns.
    await page.setViewportSize(PHONE);
    await open();
    await page.setViewportSize({ width: 900, height: 700 });
    await expect.poll(offset, 'where a panel opened at this width puts it').toEqual(fresh);
});

test('day detail: the ring follows the day when the grid is redrawn behind the open sheet', async ({ page }) => {
    // A month read landing while the sheet is up replaces every cell; the ring was on the old one.
    await page.setViewportSize(PHONE);
    await page.clock.setFixedTime(new Date('2026-09-16T09:00:00Z'));
    await page.goto('/');
    const day = page.locator('.calendar-day:not(.other-month)').nth(9);
    await day.click();
    await expect(page.locator('#dayDetailLightbox')).toBeVisible();
    const iso = await day.getAttribute('data-detail-day');
    await page.evaluate(() => {   // the grid rebuilt as a draw rebuilds it: new cells for the same days
        const grid = /** @type {HTMLElement} */ (document.getElementById('calendarDisplay'));
        const fresh = /** @type {HTMLElement[]} */ ([...grid.children].map(c => c.cloneNode(true)));
        for (const c of fresh) c.querySelectorAll('.dd-open-day').forEach(x => x.classList.remove('dd-open-day'));
        grid.replaceChildren(...fresh);
    });
    await expect(page.locator(`#calendarDisplay .calendar-day[data-detail-day="${iso}"]`)).toHaveClass(/\bdd-open-day\b/);
    await page.locator('#dayDetailClose').click();
    await expect(page.locator('#calendarDisplay .dd-open-day')).toHaveCount(0);
});

// A PILL'S LINE GROWS WITH ITS WORDS (Operations' B9, for the pills that missed it; 22 Dec 2026): on a fixed line, at 2× text the
// words stood taller than their tint.
test('day detail: at 2× text a marker\'s chip is as tall as its words', async ({ page }) => {
    await seedMember(page);
    await page.clock.setFixedTime(new Date('2027-01-20T10:00:00Z'));
    await page.goto('/?date=2026-12-25');
    await expect(page.locator('.calendar-day').first()).toBeVisible();
    await page.locator('.calendar-day:not(.other-month)').nth(24).click();
    const chip = page.locator('#dayDetailExtras .ddm-chip').first();
    await expect(chip).toBeVisible();
    const m = () => chip.evaluate(el => { const c = getComputedStyle(el); return { line: parseFloat(c.lineHeight), size: parseFloat(c.fontSize) }; });
    expect((await m()).line, 'premise: 14px words on a 22.4px line at the normal size, to a phone’s whole pixel').toBeCloseTo(22.4, 0);
    await scaleText(page, 2);
    const big = await m();
    expect(big.line, `${big.size}px words on a ${big.line}px line`).toBeGreaterThanOrEqual(big.size * 1.2);
});

// THE CUT-OFF IS TWO ROWS ACROSS ITS CARD (owner, 27 Dec 2026: "Seems to leave white space on the right"). It was a sentence
// under a chip of the same name, on `balance`, which stopped every line three quarters of the way over.
for (const [width, k] of [[360, 1], [360, 1.3], [320, 2]]) {
    test(`day detail: a pay cut-off is two rows from side to side, at ${width}px and ${k}× text`, async ({ page }) => {
        await page.setViewportSize({ width, height: 780 });
        await page.clock.setFixedTime(new Date('2026-12-27T12:00:00Z'));
        await page.goto('/');
        await expect(page.locator('.calendar-day').first()).toBeVisible();
        await page.locator('.calendar-day:not(.other-month)[data-detail-iso="2026-12-12"]').click();
        const rows = page.locator('#dayDetailCutoff');
        await expect(rows).toHaveText(/Pay cut-off\s+Shifts on or before this day\s*Paid Fri 18 December\s+Shifts after this day\s*Paid Fri 15 January/);
        expect((await page.locator('#dayDetailContent').innerText()).match(/Pay cut-off/g), 'its name is said once').toHaveLength(1);
        if (k !== 1) await scaleText(page, k);
        const g = await rows.evaluate(el => {
            const words = (/** @type {Element} */ x) => { const r = document.createRange(); r.selectNodeContents(x); return r.getBoundingClientRect(); };
            const box = /** @type {Element} */ (el.querySelector('dl')).getBoundingClientRect();
            return [...el.querySelectorAll('dl > div')].map(row => {
                const [w, d] = [...row.children].map(words);
                return { left: w.left - box.left, right: box.right - d.right, beside: d.top < w.bottom - 2, overlap: d.top < w.bottom - 2 && d.left < w.right, over: d.right - box.right };
            });
        });
        for (const r of g) {
            expect(r.left, 'the words start at the card\'s side').toBeLessThanOrEqual(1);
            expect([r.over <= 1, r.overlap], 'a date runs past the card, or over its words').toEqual([true, false]);
            expect(r.beside, 'both dates beside their words, or, at larger text, both under them').toBe(k === 1);
            if (r.beside) expect(r.right, 'the date ends at the card\'s other side').toBeLessThanOrEqual(1);
        }
    });
}

// ALL THAT IS SAID OF A DAY IS IN ITS CARD, each part whole (the cards' redesign, 27 Dec 2026): at larger text "✓ As rostered"
// takes a line under the words, and the old shift one under its caption, never a squeeze.
for (const [width, k] of [[360, 1], [1366, 1], [360, 1.3], [320, 2]]) {
    test(`day detail: the day's card holds every part of it, whole, at ${width}px and ${k}× text`, async ({ page }) => {
        await page.setViewportSize({ width, height: 780 });
        await page.clock.setFixedTime(new Date('2026-12-09T09:00:00Z'));
        await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { docs: [{ id: 'x', memberName: 'G. Miller', date: '2026-12-10', type: 'rdw', value: '07:00-15:00', note: '', changedBy: 'G. Miller' }] }; });
        for (const [iso, part] of [['2026-12-08', '.day-detail-asrostered'], ['2026-12-10', '.ddc-pair']]) {
            await page.goto('/');
            await page.locator(`.calendar-day:not(.other-month)[data-detail-iso="${iso}"]`).click();
            await expect(page.locator(`#dayDetailShift ${part}`)).toBeVisible();
            if (k !== 1) await scaleText(page, k);
            expect(await page.locator('#dayDetailShift').evaluate(card => {
                const box = card.getBoundingClientRect(), said = [...card.querySelectorAll('.dds-glyph, .dds-words, .dds-time, .day-detail-asrostered, .day-detail-leaveyear, .ddc-eyebrow, .ddc-by, .ddc-pair')]
                    .filter(e => e.getClientRects().length).map(e => { const r = document.createRange(); r.selectNodeContents(e); return { e: e.className, r: (e.matches('.dds-glyph') ? e : r).getBoundingClientRect(), lines: new Set([...r.getClientRects()].map(l => Math.round(l.top / 9))).size }; });
                return { out: said.filter(s => s.r.left < box.left || s.r.right > box.right || s.r.bottom > box.bottom).map(s => s.e),
                    over: said.flatMap((a, i) => said.slice(i + 1).filter(b => a.r.left < b.r.right - 1 && b.r.left < a.r.right - 1 && a.r.top < b.r.bottom - 5 && b.r.top < a.r.bottom - 5).map(b => `${a.e} and ${b.e}`)),
                    broken: said.filter(s => /words|eyebrow/.test(s.e) && s.lines > 1 && innerWidth > 320).map(s => s.e) };
            }), `${iso}: past the card, over another part, or broken over two lines`).toEqual({ out: [], over: [], broken: [] });
            if (k === 1 && part === '.ddc-pair') expect(await page.locator('.ddc-pair').evaluate(e => { const r = document.createRange(); r.selectNodeContents(/** @type {Node} */ (document.querySelector('.ddc-eyebrow'))); return e.getBoundingClientRect().left - r.getBoundingClientRect().right; }), 'the old shift stands beside its words, with room for GitHub\'s machine, whose text is 2% wider').toBeGreaterThanOrEqual(process.env.CI ? 0 : 14);
        }
    });
}

// THE PANEL IS READ WHILE A READ IS OUT (Calendar audit, 27 Dec 2026). It kept the words it opened with, so a shift changed
// meanwhile still read as the old one with "✓ As rostered" beside it, over a cell that had moved on.
test('day detail: a day that changes behind the open panel changes in the panel', async ({ page }) => {
    await page.clock.install({ time: new Date(2026, 9, 14, 9, 0, 0) });
    const name = await withInventedMember(page, { name: 'D. Panelexample', currentWeek: 1, rosterType: 'main', role: 'CEA' });
    await seedCalendarMember(page, name);
    await page.goto('/');
    const date = Array.from({ length: 28 }, (_, i) => new Date(2026, 9, i + 1)).find(d => d.getDay() > 0
        && isWorkedShift(getBaseShift(inventedRow({ name: 'D. Panelexample', currentWeek: 1, rosterType: 'main', role: 'CEA' }), d)));
    expect(date, 'premise: a weekday worked').toBeTruthy();
    const iso = `2026-10-${String(/** @type {Date} */ (date).getDate()).padStart(2, '0')}`;
    await page.clock.runFor(2000);
    await page.locator(`.calendar-day[data-detail-iso="${iso}"]`).click();
    const panel = page.locator('#dayDetailContent');
    await expect(panel.locator('#dayDetailAsRostered'), 'premise: as rostered when it opened').toBeVisible();
    await expect(panel.locator('#dayDetailTeamBtn')).toBeHidden();
    await panel.locator('#dayDetailClose').focus();
    await page.evaluate(d => { /** @type {any} */ (window).__E2E.docs = [{ id: 'x', memberName: 'D. Panelexample', date: d, type: 'annual_leave', value: 'AL', source: 'manual' }]; }, iso);
    await page.clock.fastForward('21:00');   // the ten-minute re-read
    await page.clock.runFor(1000);
    await expect(page.locator(`.calendar-day[data-detail-iso="${iso}"]`), 'premise: the day behind it changed').toHaveAttribute('data-detail-shift-value', 'AL');
    await expect(panel.locator('#dayDetailShiftWords')).toHaveText('Annual Leave');
    await expect(panel.locator('#dayDetailShiftTime')).toBeHidden();
    await expect(panel.locator('#dayDetailAsRostered')).toBeHidden();
    await expect(panel.locator('#dayDetailChange')).toBeVisible();
    await expect(panel.locator('#dayDetailLeaveBtn'), 'and what it offers').toBeVisible();
    await expect(panel).toHaveAttribute('data-kind', /al/);
    await expect(panel.locator('#dayDetailClose'), 'the keyboard stays where it was').toBeFocused();
});
