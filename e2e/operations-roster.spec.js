/**
 * operations-roster.spec.js — Operations: the weekly roster upload — the read, the review, and its Save.
 */
import { test, expect, withInventedMember } from './fixtures.js';
import { seedSession, openRosterReview, ROSTER_REVIEW_DATES, ROSTER_REVIEW_PARSE, wearsQuietTint } from './helpers.js';
import { teamMembers, getBaseShift } from '../roster-data.js';

/** Every record a Save wrote, as [member, date, type, value], in date order: a right value on the wrong person, day or
 *  type is the failure this page exists to stop, so all four are read together.
 *  @param {import('@playwright/test').Page} page */
const recordsWritten = page => page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchWrites || [])
    .map((/** @type {any} */ w) => [w.memberName, w.date, w.type, w.value]).sort((/** @type {string[]} */ a, /** @type {string[]} */ b) => (a[1] < b[1] ? -1 : 1)));
const ME = 'G. Miller';

// ── The week the roster form offers first (owner, 10 Nov 2026; import-client-3) ─────────────────
// The rule is unit-tested (operations-roster-upload.test.mjs → defaultWeekEnding). This is the wiring: on
// a Thursday — the day the final roster is released — the form offers the FOLLOWING week.
test('operations: on a Thursday the roster form offers the following week', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-12T10:00:00Z') });
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.clock.runFor(2000);
    await expect(page.locator('#rosterWeekEnding')).toHaveValue('2026-11-21');
    await page.evaluate(() => document.getElementById('rosterUploadBody')?.classList.add('open'));
    await expect(page.locator('#rosterUploadBody .date-trigger')).toHaveText('Sat 21 Nov 2026');
});

// …and a page left open across Thursday offers the new week, unless somebody picked one (4 Dec 2026).
// It was set once at load: opened on a Wednesday, Thursday's release went with this week's date.
test('operations: an untouched roster week moves on when Thursday comes; a picked one stays', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-11-11T10:00:00Z') });   // Wednesday
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { authUser: true, docs: [] }; });
    await seedSession(page, 'G. Miller');
    await page.goto('/operations.html');
    await page.clock.runFor(2000);
    const week = page.locator('#rosterWeekEnding');
    await expect(week).toHaveValue('2026-11-14');
    await page.evaluate(() => document.getElementById('rosterUploadBody')?.classList.add('open'));
    await page.clock.setSystemTime(new Date('2026-11-12T10:00:00Z'));      // Thursday, the page still open
    await week.evaluate(el => el.dispatchEvent(new CustomEvent('date-picker-opening')));
    await expect(week, 'untouched, it follows the day').toHaveValue('2026-11-21');
    await expect(page.locator('#rosterUploadBody .date-trigger')).toHaveText('Sat 21 Nov 2026');
    // A week the admin picks is theirs: the next day does not move it.
    await week.evaluate(el => { /** @type {HTMLInputElement} */ (el).value = '2026-11-14'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.clock.setSystemTime(new Date('2026-11-13T10:00:00Z'));
    await week.evaluate(el => el.dispatchEvent(new CustomEvent('date-picker-opening')));
    await expect(week, 'picked, it stays').toHaveValue('2026-11-14');
});

// ── Roster review: a state's marker must reach EVERY row type (v24.02, CI-gated) ──────────────
//
// Both halves of this were shipped broken at v24.00 and neither the a11y gate nor the visual
// baseline could see it, because BOTH were written against a fixture whose conflict values happen
// to be TIMES and whose rows happen to be DIFF.
//
//   1. `.cv-dim` marks the option a conflict row will NOT apply. It was changed from a fade to
//      `text-decoration: line-through` — which does not inherit into an atomic inline box, and
//      `.shift-badge` is `display: inline-flex`. A time is a plain span and gets struck; a BADGE
//      (Rest, AL, Spare, an Other flavour with no time) did not, so the two options on the one
//      control that exists to tell them apart rendered identically.
//   2. A set-aside row recedes onto the sunken surface. That was three declarations, each beside
//      the state it described, and all three lost the cascade to `.roster-change-conflict` and
//      `.roster-change-unreadable` — same specificity, declared later. Measured in a refused read:
//      the conflict row came out LIGHTER than the rows that did recede.
//
// So this asserts the marker against every row type the table can produce, not against one.
test('operations: a not-chosen conflict value is struck through, badge or time', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    // A conflict whose new-roster value is a BADGE with no time — the case the other fixtures miss.
    await openRosterReview(page, {
        weekEnding: '2026-08-08', rosterType: 'cea', dates: ROSTER_REVIEW_DATES,
        parsed: [{ memberName: 'G. Miller', shifts: { '2026-08-04': 'AL', '2026-08-03': '06:00-14:00' } }],
    });
    const dim = page.locator('.cv-dim').first();
    await expect(dim).toBeVisible();
    await expect(dim.locator('.shift-badge')).toHaveCount(1);   // the fixture really is badge-only
    const struck = await page.evaluate(() => {
        const d = /** @type {Element} */ (document.querySelector('.cv-dim'));
        const b = d.querySelector('.shift-badge');
        return { row: getComputedStyle(d).textDecorationLine, badge: b && getComputedStyle(b).textDecorationLine };
    });
    expect(struck.row, 'the not-chosen row must be struck').toContain('line-through');
    expect(struck.badge, 'and the strike must REACH the badge — it does not inherit into inline-flex')
        .toContain('line-through');
});

test('operations: every row type recedes when it is set aside', async ({ page }) => {
    await withInventedMember(page, { name: 'L. Spexample' });   // invented colleagues the review reads off the roster
    await withInventedMember(page, { name: 'A. Haexample', currentWeek: 2 });
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    // A refused read un-ticks everything, so all five row types are set aside at once — DIFF,
    // CONFLICT (the seeded manual override) and UNREADABLE all present in one capture.
    await openRosterReview(page, {
        weekEnding: '2026-08-08', rosterType: 'cea', dates: ROSTER_REVIEW_DATES,
        geometryRefused: ['G. Miller', 'L. Spexample', 'A. Haexample'],
        parsed: [
            { memberName: 'G. Miller',   shifts: { '2026-08-03': '06:00-14:00', '2026-08-04': '13:00-21:00', '2026-08-05': 'UNKNOWN|XZ9' } },
            { memberName: 'L. Spexample', shifts: { '2026-08-03': 'RD' } },
            { memberName: 'A. Haexample',    shifts: { '2026-08-06': 'SPARE' } },
        ],
    });
    await expect(page.locator('.roster-blocked').first()).toBeVisible();
    // Sentinel: the fixture must actually produce the two row types that lost the cascade.
    await expect(page.locator('.roster-change-conflict')).not.toHaveCount(0);
    await expect(page.locator('.roster-change-unreadable')).not.toHaveCount(0);

    const rows = await page.evaluate(() => [...document.querySelectorAll('.roster-change-row')].map(r => ({
        kind: r.classList.contains('roster-change-conflict') ? 'conflict'
            : r.classList.contains('roster-change-unreadable') ? 'unreadable' : 'plain',
        bg: getComputedStyle(r).backgroundColor,
    })));
    const kinds = [...new Set(rows.map(r => r.kind))].sort();
    expect(kinds, 'the fixture must cover all three row shapes').toEqual(['conflict', 'plain', 'unreadable']);
    const backgrounds = [...new Set(rows.map(r => r.bg))];
    expect(backgrounds,
        'a set-aside row recedes onto ONE surface whatever type it is — a conflict or unreadable row '
        + 'keeping its own tint here is the v24.00 cascade bug:\n  ' + JSON.stringify(rows))
        .toHaveLength(1);
});

// v24.39 (external review): a sign-out while the FIRST batch waits used to be read as "nothing
// committed", leaving the review open to apply again with fresh ids beside a batch that may still
// land. It is ambiguous, so the review closes as a partial one does.
test('operations: a roster apply signed out mid-save closes the review rather than inviting a second copy', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true }; });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    await page.locator('#rosterApplyBtn').click();
    await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
    await expect(page.locator('#rosterApplyFeedback')).toContainText('signed out before this roster was confirmed', { timeout: 5000 });
    await expect(page.locator('#rosterReviewSection')).not.toHaveClass(/visible/);
});

// A SAVE STILL GOING OUT IS BUSY, WHATEVER THE SCREEN SHOWS (Nov 2026 review). The page's busy check
// looked only at what was on screen, so a roster save in several parts whose review the admin had
// dismissed ("Upload a different file") read as not busy — and an update's reload, or a notification
// tap, would take the page away with the later parts unsent. Asked here the way the worker asks.
test('operations: a roster save still sending is busy, even with its review off the screen', async ({ page }) => {
    await page.addInitScript(() => { /** @type {any} */ (window).__E2E = { .../** @type {any} */ (window).__E2E, holdCommits: true }; });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    await page.locator('#rosterApplyBtn').click();                     // the first part is held on the device
    // "Upload a different file" is refused while a save is out (import-client-1, the next test), so
    // the review is taken off the screen directly: what is proved is that the check reads the
    // WRITES, not the screen — the screen's three checks all read "not busy" from here.
    await page.locator('#rosterReviewSection').evaluate(el => el.classList.remove('visible'));
    const busy = await page.evaluate(() => new Promise(resolve => {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => resolve(e.data?.busy);
        navigator.serviceWorker.dispatchEvent(new MessageEvent('message', { data: { type: 'myb-busy?' }, ports: [ch.port2] }));
    }));
    expect(busy, 'a reload now would strand the parts not yet sent').toBe(true);
});

// Whole-app fix, Nov 2026 (import-client-1): while a save waited for the server, any touch in the
// review ran the outcome refresh, which handed the Save button back — and a second press wrote a
// second copy of every row, because the import mints new document ids. The review is now out of
// reach until the save settles, and nothing re-arms the button meanwhile.
test('operations: a roster save still sending keeps its button, whatever is touched meanwhile', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true }; });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const save = page.locator('#rosterApplyBtn');
    await expect(save).toHaveText(/Save 3 changes/);
    await save.click();
    await expect(save).toHaveText(/Saving 3 changes/);
    await expect(save).toBeDisabled();
    // Out of reach while it sends: the review, and the two buttons that would start another one.
    await expect(page.locator('#rosterChangeList')).toHaveJSProperty('inert', true);
    await expect(page.locator('#rosterCancelBtn')).toBeDisabled();
    await expect(page.locator('#rosterParseBtn')).toBeDisabled();
    await expect(page.locator('#rosterFileInput')).toBeDisabled();
    // A change that DOES reach the review's handler — a script's click, which `inert` does not stop —
    // still does not give the button back.
    await page.evaluate(() => { const t = /** @type {HTMLElement} */ (document.querySelector('.roster-tick')); t.click(); t.click(); });
    await expect(save).toBeDisabled();
    await expect(save).toHaveText(/Saving 3 changes/);
    await save.click({ force: true });
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 3 changes applied');
    expect(await recordsWritten(page), 'one save, so one copy of each row').toEqual([
        [ME, '2026-08-02', 'rdw', '08:00-16:00'], [ME, '2026-08-03', 'shift', '06:00-14:00'], [ME, '2026-08-08', 'annual_leave', 'AL']]);
    await expect(page.locator('#rosterChangeList')).toHaveJSProperty('inert', false);
});

// Whole-app review, Oct 2026: a pre-v24.48 duplicate manual record outranks an import, so "Use new
// roster" — which deleted only the record the review showed — left the copy to resurface over it.
test('operations: "Use new roster" also clears an older manual copy of the day', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, null, { extraDocs: [{ id: 'm0', memberName: 'G. Miller', date: '2026-08-04',
        value: '22:00-06:00', type: 'shift', source: 'manual' }] });
    await page.locator('.roster-choice-btn[data-pick="pdf"]').first().click();
    await page.locator('#rosterApplyBtn').click();
    await expect.poll(() => page.evaluate(() => (/** @type {any} */ (window).__E2E.batchDeletes || [])
        .filter((/** @type {string} */ p) => /\/m[01]$/.test(p)).map((/** @type {string} */ p) => p.slice(-2)).sort()),
        { timeout: 10_000 }).toEqual(['m0', 'm1']);
    // …and the receipt SAYS so, as Admin's delete does — a removal nobody is told about is silent (48-hour review).
    await expect(page.locator('#rosterApplyFeedback')).toContainText('1 earlier entry for the same day also removed');
});

// v25.92: a day a colleague changed between the read and the Save. The review loaded m1 (a manual
// Tuesday shift) and a manager rewrote it before the admin pressed Save over it with "Use new roster".
// The Save is refused — nothing written, not even the other rows in its part — the day is named, and the
// review is redrawn from the latest, so the row now shows the colleague's value. No second read of the PDF.
test('operations: a roster Save over a day changed since the read is refused, named, and the review redrawn', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const conflict = page.locator('.roster-change-row', { has: page.locator('.roster-choice-btn[data-pick="pdf"]') }).first();
    await expect(conflict).toContainText('23:00-06:00');
    // A manager rewrites the Tuesday the review loaded — on the server, so on the Save's re-read and any later read.
    await page.evaluate(() => {
        const e2e = /** @type {any} */ (window).__E2E;
        Object.assign(e2e.docs.find((/** @type {any} */ r) => r.id === 'm1'), { value: '14:00-22:00' });
        e2e.txDocs = e2e.docs;
    });
    await conflict.locator('.roster-choice-btn[data-pick="pdf"]').click();
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText(
        'Nothing was saved: G. Miller on Tue 4 Aug changed after the roster was read. The review now shows that day as it is');
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).length), 'nothing written').toBe(0);
    expect(await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchDeletes || []).length), 'nothing deleted').toBe(0);
    // Redrawn, not closed: the row shows the colleague's value, its choice reset, and Save is offered again.
    await expect(page.locator('#rosterReviewSection')).toHaveClass(/visible/);
    await expect(conflict).toContainText('14:00-22:00');
    await expect(conflict).not.toContainText('23:00-06:00');
    await expect(page.locator('#rosterApplyBtn')).toHaveText(/Save 3 changes/);
    await expect(page.locator('#rosterApplyBtn')).toBeEnabled();
    // Chosen again over what the day now holds, the Save goes through — and deletes the colleague's record it was shown.
    await conflict.locator('.roster-choice-btn[data-pick="pdf"]').click();
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 4 changes applied');
    expect(await page.evaluate(() => /** @type {any} */ (window).__E2E.batchDeletes)).toEqual(['overrides/m1']);
    // The PDF's own week, day by day: a worked Sunday is rest-day working, and Tuesday is the roster's 13:00–21:00.
    expect(await recordsWritten(page)).toEqual([
        [ME, '2026-08-02', 'rdw', '08:00-16:00'], [ME, '2026-08-03', 'shift', '06:00-14:00'],
        [ME, '2026-08-04', 'shift', '13:00-21:00'], [ME, '2026-08-08', 'annual_leave', 'AL']]);
});

// v25.94 (the 13 Nov review): the refusal's redraw put EVERY row back to its default, so a row the admin
// had unticked came back ticked and the second Save wrote it, while the message named only Tuesday. Now
// each row keeps its answer unless its own day changed — here an untick and a picked reading survive,
// and only the changed Tuesday is asked again.
test('operations: a refused roster Save keeps every answer but the changed day\'s', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const save = page.locator('#rosterApplyBtn');
    const monday = page.locator('.roster-change-row[data-key="G. Miller|2026-08-03"] .roster-tick');
    const fridayAL = page.locator('.roster-choice-btn[data-key="G. Miller|2026-08-07"][data-opt="0"]');
    const tuesday = page.locator('.roster-change-row', { has: page.locator('.roster-choice-btn[data-pick="pdf"]') }).first();
    await expect(save).toHaveText(/Save 3 changes/);
    await monday.click();                                              // left out — a misread, say
    await expect(monday).toHaveAttribute('aria-pressed', 'false');
    await fridayAL.click();                                            // an unreadable cell, answered
    await expect(fridayAL).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => {                                        // a manager rewrites Tuesday on the server
        const e2e = /** @type {any} */ (window).__E2E;
        Object.assign(e2e.docs.find((/** @type {any} */ r) => r.id === 'm1'), { value: '14:00-22:00' });
        e2e.txDocs = e2e.docs;
    });
    await tuesday.locator('.roster-choice-btn[data-pick="pdf"]').click();
    await save.click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Nothing was saved: G. Miller on Tue 4 Aug changed after the roster was read');
    // Redrawn: the two answers stand, Tuesday is asked again over what it now holds.
    await expect(monday).toHaveAttribute('aria-pressed', 'false');
    await expect(fridayAL).toHaveAttribute('aria-pressed', 'true');
    await expect(tuesday.locator('.roster-choice-btn[data-pick="manual"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(tuesday).toContainText('14:00-22:00');
    await expect(save).toHaveText(/Save 3 changes/);
    await save.click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 3 changes applied');
    expect(await recordsWritten(page), 'the answered Friday is written; the Monday left out, and the Tuesday kept, are not').toEqual([
        [ME, '2026-08-02', 'rdw', '08:00-16:00'], [ME, '2026-08-07', 'annual_leave', 'AL'], [ME, '2026-08-08', 'annual_leave', 'AL']]);
});

// …and Skip all, which belongs to a PERSON rather than a row: the page presses it again after the
// redraw, so a skipped person stays skipped, and Restore still puts back the ticks they had.
test('operations: a refused roster Save keeps a skipped person skipped, and Restore still restores', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const MON = '2026-08-03';
    // A second current member who works that Monday: their week as the base roster has it, but Monday changed.
    const other = /** @type {any} */ (teamMembers.find((/** @type {any} */ m) => !m.hidden && !m.managerOnly && m.rosterType === 'main'
        && m.name !== 'G. Miller' && /^\d/.test(getBaseShift(m, new Date(MON + 'T12:00:00')))));
    const shifts = Object.fromEntries(ROSTER_REVIEW_DATES.map(d => [d, getBaseShift(other, new Date(d + 'T12:00:00'))]));
    shifts[MON] = shifts[MON] === '13:00-21:00' ? '06:00-14:00' : '13:00-21:00';
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, parsed: [...ROSTER_REVIEW_PARSE.parsed, { memberName: other.name, shifts }] });
    const save = page.locator('#rosterApplyBtn');
    const section = page.locator(`.roster-person-section[data-member="${other.name}"]`);
    const skipAll = section.locator('.roster-skip-all-btn');
    await expect(save).toHaveText(/Save 4 changes/);
    await skipAll.click();
    await expect(save).toHaveText(/Save 3 changes/);
    await page.evaluate(() => {                                        // a manager rewrites G. Miller's Tuesday
        const e2e = /** @type {any} */ (window).__E2E;
        Object.assign(e2e.docs.find((/** @type {any} */ r) => r.id === 'm1'), { value: '14:00-22:00' });
        e2e.txDocs = e2e.docs;
    });
    await page.locator('.roster-choice-btn[data-pick="pdf"]').first().click();
    await save.click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Nothing was saved');
    await expect(section).toHaveClass(/section-skipped/);
    await expect(skipAll).toHaveText('Restore');
    await expect(save).toHaveText(/Save 3 changes/);
    // Restore puts back the tick the row had before Skip all — what was remembered survived the redraw.
    await skipAll.click();
    await expect(section.locator('.roster-tick').first()).toHaveAttribute('aria-pressed', 'true');
    await expect(save).toHaveText(/Save 4 changes/);
});

// A ROSTER REVIEW ON SCREEN ASKS BEFORE EVERY WAY OFF THE PAGE (owner's call, 16 Dec 2026 — O1 of the audit). Only the
// leave sheet's answers were asked about, so the drawer, the header logo, sign-out and closing the tab each threw away
// a review the admin had spent minutes ticking, without a word. One question now covers both cards
// (unsaved-work.js → workAtRisk, which operations-app.js has ask operations-roster-upload.js → rosterUploadWork), and each way off asks
// it ONCE: a second wiring opened two dialogs, which `.dialog-message` matching twice would fail.
test('operations: a roster review on screen asks before the drawer, the logo, sign-out and the tab take it away', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });   // a phone's header: from 1200px Satin's rail replaces the logo's way off
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    await expect(page.locator('#rosterReviewSection')).toHaveClass(/visible/);
    await expect(page.locator('#rosterApplyBtn'), 'premise: the review holds changes a Save would write').toHaveText(/Save 3 changes/);
    // Closing the tab: the browser's own question is armed (its dialog cannot be scripted; its contract can).
    const armed = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    expect(await armed(), 'a review on screen arms the leave-page warning').toBe(true);
    // A drawer link asks, once, and a Cancel stays.
    if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();
    await page.locator('.nav-panel-pill--calendar').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('Your unsaved changes on this page will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page).toHaveURL(/operations\.html/);
    // Sign-out asks; a Cancel keeps the session and the review.
    if (!(await page.locator('#navSignOutBtn').isVisible())) await page.locator('#navMenuBtn').click();
    await page.locator('#navSignOutBtn').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('You have unsaved changes. If you sign out now they will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')), 'a declined sign-out keeps the session').not.toBeNull();
    if (await page.locator('#navPanelClose').isVisible()) await page.locator('#navPanelClose').click();
    // The header logo asks too.
    await page.locator('#appIcon').click();
    await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('Your unsaved changes on this page will be lost.');
    await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
    await expect(page).toHaveURL(/operations\.html/);
    await expect(page.locator('#rosterReviewSection'), 'every Cancel keeps the review').toHaveClass(/visible/);
    await expect(page.locator('#rosterApplyBtn')).toHaveText(/Save 3 changes/);
});

// O1 (owner, 16 Dec 2026): a person on a second roster, only their Saturday read. Their blank Sunday must not be a
// ticked "→ Rest" over the worked Sunday their main sheet gave them: with part of the row unread, a Sunday rest day
// that would remove work is ASKED (roster-review-states.js → computeCellStates), and writes nothing unanswered.
// G. Miller's base that week: Sunday 07:15-15:45, Saturday 13:30-21:00, so the Saturday read matches and is not drawn.
test('operations: a partly read row’s Sunday rest day over a worked Sunday is asked, never a ticked change', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    const blank = (/** @type {string} */ d) => `UNKNOWN|no ${d} cell was read — check the PDF`;
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, choices: {}, parsed: [{ memberName: 'G. Miller', shifts: {
        '2026-08-02': 'RD', '2026-08-03': blank('Monday'), '2026-08-04': blank('Tuesday'), '2026-08-05': blank('Wednesday'),
        '2026-08-06': blank('Thursday'), '2026-08-07': blank('Friday'), '2026-08-08': '13:30-21:00' } }] }, { noSavedEntries: true });
    const sunday = page.locator('.roster-change-row[data-key="G. Miller|2026-08-02"]');
    await expect(sunday).toContainText('part of this row wasn’t read');
    await expect(sunday.locator('.roster-tick'), 'a question, never a ticked change').toHaveCount(0);
    await expect(page.locator('#rosterApplyBtn'), 'unanswered, it writes nothing').toHaveText('Nothing to save');
});

// B3 of the audit (16 Dec 2026): a refused Save redraws the review, and an unreadable row answered in place came back
// tinted as a cell nobody had answered — the entry still stood and would be written, but the row said "Couldn’t
// read". The redraw now paints each row's tag from its state (roster-entry-control.js → unreadableTag).
test('operations: an unreadable row answered in place still reads as answered after a refused Save redraws it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const garbled = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await garbled.locator('.roster-choice-btn--enter').click();
    await garbled.locator('.roster-entry-pill', { hasText: /^Shift$/ }).click();
    await garbled.locator('.roster-entry-time[data-part="from"]').fill('06:00');
    await garbled.locator('.roster-entry-time[data-part="to"]').fill('14:00');
    await expect(garbled.locator('.roster-act')).toHaveText('Your entry');
    await page.evaluate(() => {                                        // a manager rewrites Tuesday on the server
        const e2e = /** @type {any} */ (window).__E2E;
        Object.assign(e2e.docs.find((/** @type {any} */ r) => r.id === 'm1'), { value: '14:00-22:00' });
        e2e.txDocs = e2e.docs;
    });
    await page.locator('.roster-change-row[data-key="G. Miller|2026-08-04"] .roster-choice-btn[data-pick="pdf"]').click();
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Nothing was saved');
    // Redrawn whole: the entry stands, and the row says so — not tinted as a cell nobody answered.
    await expect(garbled.locator('.roster-act')).toHaveText('Your entry');
    await expect(garbled.locator('.roster-act')).toHaveClass(/act-choice/);
    await expect(garbled).not.toHaveClass(/roster-change-unreadable/);
});

// v25.94: a part of the Save that DELETES is a transaction, which no device holds — so its slow notice
// asks the admin to keep the page open and never says the change is held and will send by itself. A
// part that only adds is still held offline, and still says so (the second test): both directions pinned.
test('operations: a roster Save that deletes and is still waiting asks for the page to stay open', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true, slowSaveMs: 300 }; });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    await page.locator('.roster-choice-btn[data-pick="pdf"]').first().click();   // "Use new roster": this part deletes m1
    await page.locator('#rosterApplyBtn').click();
    const notice = page.locator('#slowSaveNotice');
    await expect(notice).toBeVisible({ timeout: 5000 });
    await expect(notice).toContainText('Keep this page open');
    await expect(notice).not.toContainText('held on this device');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 4 changes applied');
});

test('operations: a roster Save that only adds is still held on the device, and says so', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, holdCommits: true, slowSaveMs: 300 }; });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    await page.locator('#rosterApplyBtn').click();                                // three new days: nothing deleted
    const notice = page.locator('#slowSaveNotice');
    await expect(notice).toBeVisible({ timeout: 5000 });
    await expect(notice).toContainText('held on this device');
    await page.evaluate(() => /** @type {any} */ (window).__E2E.releaseCommits());
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 3 changes applied');
});

// ── Roster review: resolving a flagged cell (v19.32, CI-gated) ────────────────────────────────
// The visual baseline covers this table's COMPOSITION but is opt-in and not a CI gate, so the
// feature's WIRING is asserted here where every branch runs it. What only a real browser proves is
// that the pick reaches the save collector — the rules themselves are unit-tested in
// operations-roster-upload.test.mjs, and duplicating them here would be a second, weaker copy.
test('operations: a flagged roster cell can be resolved from the review table', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);

    const saveBtn = page.locator('#rosterApplyBtn');
    // Three DIFF rows are pre-ticked. The two flagged rows start unresolved and must contribute
    // NOTHING — the pre-v19.32 behaviour is what you get by leaving them alone.
    await expect(saveBtn).toHaveText(/Save 3 changes/);
    await expect(page.locator('.roster-pick')).toHaveCount(3);   // 1 conflict + 2 flagged

    // A garbled cell has no readings to offer, so it stays a skip-only row — the picker must not
    // appear just because a cell was flagged.
    await expect(page.locator('.roster-change-row:not(:has(.roster-pick)) .act-read')).toHaveCount(1);
    // …but UNTIL ANSWERED all three wear the same "couldn't read" chip (polish round 2): the words
    // were always identical, and the two rows offering readings used to wear the decision style.
    await expect(page.locator('.roster-change-row .act-read')).toHaveCount(3);
    await expect(page.locator('.roster-change-unreadable .act-choice')).toHaveCount(0);

    // A flagged row sitting over a MANUAL entry must SHOW it (v19.37). Picking writes with
    // replaceId, so the manual entry is replaced — and this table's standing guarantee is that a
    // hand-recorded entry is never overwritten without the admin seeing it. The fixture puts a
    // manual AL under the Thursday row for exactly this.
    const overManual = page.locator('.roster-change-row')
        .filter({ has: page.locator('.roster-choice-btn[data-opt="0"]') })
        .filter({ hasText: 'Saved' });
    await expect(overManual, 'the flagged row over a manual entry names what it would replace').toHaveCount(1);
    await expect(overManual).toContainText('AL');

    // Picking a reading makes it a change to save…
    const flagged = page.locator('.roster-change-row').filter({ has: page.locator('.roster-choice-btn[data-opt="0"]') });
    await flagged.last().locator('.roster-choice-btn[data-opt="0"]').click();
    await expect(saveBtn).toHaveText(/Save 4 changes/);
    // …and its chip becomes the decision, in place (the pick patches the row, it does not re-render).
    await expect(flagged.last().locator('.roster-act')).toHaveClass(/act-choice/);
    await expect(flagged.last().locator('.roster-act')).toHaveText('Your choice');

    // …and Skip puts it back to writing nothing, so a mis-tap is always recoverable.
    await flagged.last().locator('.roster-choice-btn[data-opt="skip"]').click();
    await expect(saveBtn).toHaveText(/Save 3 changes/);
    await expect(flagged.last().locator('.roster-act')).toHaveClass(/act-read/);
    await expect(flagged.last().locator('.roster-act')).toHaveText('Couldn’t read');

    // Then actually SAVE, and assert the picked value reaches the write. The counter above and the
    // save collector are two separate passes over the same state: asserting only the button text
    // left this with no teeth at all (breaking the collector kept every assertion green), and a
    // button promising N while N-1 are written is precisely the bug worth catching.
    await flagged.first().locator('.roster-choice-btn[data-opt="0"]').click();
    await expect(saveBtn).toHaveText(/Save 4 changes/);
    await saveBtn.click();
    await expect.poll(() => page.evaluate(() => (window.__E2E?.batchWrites || []).length)).toBe(4);
    // Thursday's first reading is RDW|14:30-22:00, which saves as the bare time with type 'rdw' — and the TYPE is
    // read, on the day picked (audit, 22 Dec 2026): the value alone matched a pick written as an ordinary shift,
    // and a rest day worked is paid at another rate.
    const picked = await page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchWrites || [])
        .filter((/** @type {any} */ w) => w.date === '2026-08-06').map((/** @type {any} */ w) => [w.memberName, w.type, w.value, w.source]));
    expect(picked, 'the picked reading is what is written for its day').toEqual([[ME, 'rdw', '14:30-22:00', 'roster_import']]);
    const paths = await page.evaluate(() => /** @type {any} */ (window).__E2E.setWrites.filter((/** @type {any} */ w) => w.data.source === 'roster_import').map((/** @type {any} */ w) => w.path));
    expect([paths.length, new Set(paths).size, paths.every((/** @type {string} */ p) => /^overrides\/[^/]+$/.test(p))], 'four new records, none over another').toEqual([4, 4, true]);
});

// "Skip all" must skip the row the admin was LEAST sure about (v21.94).
//
// `UNREADABLE` gained a writable `chosen` when the two-way pick shipped at v19.32; this handler
// predates it and branched only on DIFF/REMOVE_IMPORT/CONFLICT. So an admin who picked a reading and
// then pressed Skip all got a dimmed, `inert` section whose picked value was STILL WRITTEN by Save,
// with the chosen button keeping its highlight under the overlay.
//
// Driven through the real review table, because the bug was a missing branch in a delegated handler
// — there is no rule to unit-test, and the section state is inside a closure. The Save button's
// label is the observable consequence: with everything skipped it must offer nothing at all.
test('operations: Skip all also clears a resolved "couldn\'t read" pick', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);

    const saveBtn = page.locator('#rosterApplyBtn');
    const flagged = page.locator('.roster-change-row').filter({ has: page.locator('.roster-choice-btn[data-opt="0"]') });
    await expect(saveBtn).toHaveText(/Save 3 changes/);

    // Resolve one flagged cell — now four things would be written.
    await flagged.first().locator('.roster-choice-btn[data-opt="0"]').click();
    await expect(saveBtn).toHaveText(/Save 4 changes/);

    // Skip all for that person. Every row in the section belongs to G. Miller, so nothing is left.
    await page.locator('.roster-skip-all-btn').first().click();
    await expect(saveBtn, 'the resolved flagged row was still going to be written').toHaveText(/Nothing to save/);
    await expect(saveBtn).toBeDisabled();

    // The row must SAY so too: back on Skip, back to "Couldn't read". A section that writes nothing
    // while a value still looks chosen is the same contradiction one layer down.
    await expect(flagged.first().locator('.roster-choice-btn--skip')).toHaveClass(/is-chosen/);
    await expect(flagged.first().locator('.roster-choice-btn[data-opt="0"]')).not.toHaveClass(/is-chosen/);

    // Restore brings the ticked rows back — and must NOT re-pick the flagged one. There is no safe
    // default for a cell nobody could read, which is why it starts on neither.
    await page.locator('.roster-skip-all-btn').first().click();
    await expect(saveBtn).toHaveText(/Save 3 changes/);
    await expect(flagged.first().locator('.roster-choice-btn[data-opt="0"]')).not.toHaveClass(/is-chosen/);
});

// The review's entry boxes share the week grid's typing rule (clock-input.js), and shared its defect
// (whole-app review, Oct 2026): "240" was reshaped to 02:40 as it was typed, so a midnight finish
// keyed as 2400 was entered as 02:40. Typed key by key it is now 24:00, which counts for nothing;
// three digits are a dropped zero only once the box is left.
test('operations: an entered finish typed as 2400 is refused, and 240 settles as 02:40 only when left', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const saveBtn = page.locator('#rosterApplyBtn');
    await expect(saveBtn).toHaveText(/Save 3 changes/);
    const garbled = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await garbled.locator('.roster-choice-btn--enter').click();
    await garbled.locator('.roster-entry-pill', { hasText: 'Shift' }).click();
    const from = garbled.locator('.roster-entry-time[data-part="from"]');
    const to = garbled.locator('.roster-entry-time[data-part="to"]');
    await from.pressSequentially('1800');
    await to.pressSequentially('2400');
    await expect(to).toHaveValue('24:00');
    await expect(saveBtn, '24:00 is not a time, so nothing is entered').toHaveText(/Save 3 changes/);
    await to.fill('');
    await to.pressSequentially('240');
    await expect(to, 'still typing: it may yet be 2400').toHaveValue('24:0');
    await from.focus();
    await expect(to, 'left as three digits, it is a dropped zero').toHaveValue('02:40');
    await expect(saveBtn, 'and the settled time is what the entry now holds').toHaveText(/Save 4 changes/);
    // …but what is LEFT of a time is not a new one typed short (external review of v26.79): 22:30
    // with its last digit deleted was settled as 02:23 when the box was left.
    await to.fill('');
    await to.pressSequentially('2230');
    await to.press('Backspace');
    await from.focus();
    await expect(to, 'what is left of 22:30 stays as it is').toHaveValue('22:3');
    await expect(saveBtn, 'and is no time, so nothing is entered').toHaveText(/Save 3 changes/);
    // Delete at the FRONT leaves what LOOKS like a whole time (external review of v26.87): "2:30" is not 02:30. Every time
    // box reads one that is left the same way (`readClockBox`, clock-input.js).
    await to.fill('');
    await to.pressSequentially('2230');
    await expect(saveBtn).toHaveText(/Save 4 changes/);
    await to.press('Home');
    await to.press('Delete');
    await from.focus();
    await expect(to, 'what is left of 22:30 is not 02:30').toHaveValue('2:30');
    await expect(saveBtn, 'and is no time, so nothing is entered').toHaveText(/Save 3 changes/);
});

// The same hole on the OTHER unreadable row shape (v24.28 review): a row with no readings can hold
// an ENTERED value, and Skip all reset only rows that offered readings — so the entry was saved
// from under the overlay. And Restore re-ticked every row, including one the admin had unticked.
test('operations: Skip all clears an entered value, and Restore keeps each tick as it was', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const saveBtn = page.locator('#rosterApplyBtn');
    await expect(saveBtn).toHaveText(/Save 3 changes/);

    await page.locator('.roster-tick').first().click();                    // the admin unticks one
    await expect(saveBtn).toHaveText(/Save 2 changes/);
    const garbled = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await garbled.locator('.roster-choice-btn--enter').click();
    await garbled.locator('.roster-entry-pill', { hasText: 'Shift' }).click();
    await garbled.locator('.roster-entry-time[data-part="from"]').fill('06:00');
    await garbled.locator('.roster-entry-time[data-part="to"]').fill('14:00');
    await expect(saveBtn).toHaveText(/Save 3 changes/);

    await page.locator('.roster-skip-all-btn').first().click();
    await expect(saveBtn, 'the entered value was still going to be written').toHaveText(/Nothing to save/);

    await page.locator('.roster-skip-all-btn').first().click();
    await expect(saveBtn, 'Restore re-ticked a row the admin had unticked').toHaveText(/Save 2 changes/);
    await expect(page.locator('.roster-tick').first()).toHaveAttribute('aria-pressed', 'false');
    await expect(garbled.locator('.roster-act')).toHaveText('Couldn’t read');
});

// A row with no readings sitting over a MANUAL entry must show it too: entering a value replaces it
// (replaceId), and the table's guarantee is that a hand-recorded entry is never overwritten unseen.
test('operations: an unreadable row with no readings shows the saved entry it would replace', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    const shifts = { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-04': 'UNKNOWN|XZ9 GARBLED', '2026-08-05': 'RD' };
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, parsed: [{ memberName: 'G. Miller', shifts }] });
    const row = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await expect(row.locator('.roster-choice-btn--enter')).toHaveText('Enter the shift');
    await expect(row).toContainText('Saved');
    await expect(row.locator('.roster-cv-manual')).toContainText('23:00');
});

// The server's refusals are written FOR the admin ("check the roster type is correct"); a generic
// "Unexpected error" in their place hid the one instruction that would have fixed the upload.
test('operations: a refused roster read shows the server\'s own reason', async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await seedSession(page, 'G. Miller');
    await page.route('**/parseRosterPDF*', route => route.fulfill({ status: 502, contentType: 'application/json',
        body: JSON.stringify({ error: 'The AI found no recognisable staff members — check the roster type is correct and try again' }) }));
    await page.goto('/operations.html');
    await page.evaluate(() => {
        const b = document.getElementById('rosterUploadBody');
        if (b && !b.classList.contains('open')) document.getElementById('rosterUploadToggleHeader')?.click();
    });
    await page.setInputFiles('#rosterFileInput',
        { name: 'roster.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
    await page.locator('#rosterParseBtn').click();
    await expect(page.locator('#rosterParseFeedback')).toContainText('check the roster type is correct');
});

// The review's "Week ending …" heading sat flush under "Read roster", reading as the button's caption (polish,
// 29 Nov 2026): the review is a step of its own, so it starts a step down.
test('operations: the roster review starts a clear step under the Read roster button, now a quiet one', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const gap = await page.evaluate(() => Math.round(
        /** @type {HTMLElement} */ (document.getElementById('rosterReviewLabel')).getBoundingClientRect().top
        - /** @type {HTMLElement} */ (document.getElementById('rosterParseBtn')).getBoundingClientRect().bottom));
    expect(gap, 'the gap between Read roster and the review heading').toBeGreaterThanOrEqual(14);
    // One navy act: the next step is the review's Save, so the button that read the file steps back.
    const read = page.locator('#rosterParseBtn');
    await expect.poll(() => wearsQuietTint(read)).toBe(true);
    await page.locator('#rosterReviewSection').evaluate(el => el.classList.remove('visible'));
    await expect.poll(() => wearsQuietTint(read), 'and loud again with none').toBe(false);
});

// Skip means "write nothing", so it must never wear the colour that means "this will be saved".
// Asserted on computed style rather than by screenshot: --text-mid (L45%) and --success-green
// (L48.5%) differ in HUE at near-equal luminance, and pixelmatch's delta is luminance-dominated, so
// the visual baseline provably cannot see this swap (verified in v19.34).
test('operations: the review table Skip button is not the success colour', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);

    const flagged = page.locator('.roster-change-row').filter({ has: page.locator('.roster-choice-btn[data-opt="0"]') });
    await flagged.first().locator('.roster-choice-btn[data-opt="0"]').click();
    // The background transitions must FINISH, or both read as interpolated oklab() and a string
    // compare is meaningless — so wait for them to finish (the Web Animations API lists a CSS
    // transition), where this was a 300ms sleep guessing their length (test audit, 7 Nov 2026).
    await page.evaluate(() => Promise.all([...document.querySelectorAll('.roster-choice-btn')]
        .flatMap(el => el.getAnimations()).map(a => a.finished)));
    const [skipBg, valueBg] = await page.evaluate(() => [
        getComputedStyle(/** @type {Element} */ (document.querySelector('.roster-choice-btn--skip.is-chosen'))).backgroundColor,
        getComputedStyle(/** @type {Element} */ (document.querySelector('.roster-choice-btn[data-opt="0"].is-chosen'))).backgroundColor,
    ]);
    // Satin (only, since 2.5): a choice you picked is raised paper, Skip or a value alike — so neither wears the green
    // that means "this will be saved", which is the rule this test has always held.
    const success = await page.evaluate(() => { const i = document.body.appendChild(document.createElement('i')); i.style.background = 'var(--success-green)'; const c = getComputedStyle(i).backgroundColor; i.remove(); return c; });
    expect(skipBg, 'Skip must not wear the colour that means "this will be saved"').not.toBe(success);
    expect(valueBg, 'premise: the chosen value is drawn').not.toBe('rgba(0, 0, 0, 0)');
});


// ── A SHIFTED READ IS REFUSED, IN A REAL BROWSER (v22.16, external review) ─────────────────────
//
// The rules are unit-tested in operations-roster-upload.test.mjs. What only a browser can answer is
// whether the WIRING holds: that the refusal reaches the screen, that the Save button stops
// offering to save, and — the one that matters — that pressing it writes NOTHING. The batch mock
// records every `set()` payload (`window.__E2E.batchWrites`), so this asserts on what was actually
// written rather than on a summary line claiming a count. Those are two separate passes over the
// same state, and asserting the counter alone has no teeth: that lesson is already recorded in
// this file for the roster review picker.
test('operations: a roster read that looks a day out is refused, and writes nothing', async ({ page }) => {
    // The fixture is built from the REAL detector against the REAL roster, not hard-coded names
    // that go stale the next time somebody joins. That is possible because the alignment rules left
    // the coordinator at v22.16 — `roster-alignment.js` imports no Firebase, so it loads in Node,
    // where `operations-roster-upload.js` cannot (it reaches the gstatic SDK).
    const { teamMembers, getBaseShift } = await import('../roster-data.js');
    const { detectShiftedRow } = await import('../roster-alignment.js');
    const DATES = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const rowFor = (/** @type {any} */ m, /** @type {number} */ off) => Object.fromEntries(DATES.map(d => {
        const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + off);
        return [d, getBaseShift(m, x)];
    }));
    // Members the detector can actually SEE drifting — it is deliberately conservative, and a
    // member whose pattern looks the same on adjacent days stays silent by design.
    const drifted = teamMembers
        .filter(/** @param {any} m */ m => !m.hidden && !m.managerOnly && m.rosterType === 'main'
            && detectShiftedRow(m, rowFor(m, 1), DATES) === 'left')
        .slice(0, 3)
        .map(/** @param {any} m */ m => ({ memberName: m.name, shifts: rowFor(m, 1) }));
    expect(drifted.length, 'fixture needs three detectably-drifted members').toBe(3);

    await seedSession(page, 'G. Miller');

    await openRosterReview(page, {
        weekEnding: '2026-08-08', rosterType: 'cea', dates: DATES,
        crossCheck: 'complete', missingMembers: [], choices: {},
        parsed: drifted,
    });

    // The refusal is stated, and names who.
    const stop = page.locator('.roster-alignment-stop');
    await expect(stop).toBeVisible();
    await expect(stop).toContainText('has not been saved');
    await expect(stop).toContainText(drifted[0].memberName);

    // Nothing is ticked, and the Save button is GONE rather than relabelled — a disabled control
    // reading "Read the roster again" put the instruction on the one thing that could not carry it
    // out, while the button that can sat underneath as the quiet secondary.
    await expect(page.locator('.roster-tick:not(.off)')).toHaveCount(0);
    await expect(page.locator('#rosterApplyBtn')).toBeHidden();
    const remedy = page.locator('#rosterCancelBtn');
    await expect(remedy).toBeVisible();
    await expect(remedy).toHaveText('Read the roster again');
    await expect(remedy).toHaveClass(/roster-cancel-btn--primary/);
    // …and stays readable under a mouse: the plain button's hover rule outweighed the variant and
    // turned its words navy on its own navy fill. Read once the colour has finished easing.
    await remedy.hover();
    const hovered = await remedy.evaluate(async el => {
        await Promise.all(el.getAnimations().map(a => a.finished));
        const c = getComputedStyle(el);
        return { text: c.color, fill: c.backgroundColor };
    });
    expect(hovered.text, 'the remedy\'s words vanish into its fill under the pointer').not.toBe(hovered.fill);
    expect(hovered.text).toBe('rgb(255, 255, 255)');

    // No per-row escape hatch: a tick on a refused read does nothing at all — and SAYS so, disabled
    // and off the Tab order like every control of a refused read (whole-app fix, Nov 2026).
    const firstTick = page.locator('.roster-tick').first();
    await expect(firstTick).toBeDisabled();
    await expect(page.locator('.roster-person-section button:not([disabled])')).toHaveCount(0);
    await firstTick.click({ force: true });
    await expect(page.locator('.roster-tick:not(.off)')).toHaveCount(0);

    // THE HARD GATE, ISOLATED. Everything above is satisfied by `chosen: false` alone — deleting
    // the `rosterBlocked` guard in the save loop left this test green, which is how it was found.
    // So this case forces the state a future renderer (or a stray handler) could produce: every
    // row ticked, the button enabled, the click pressed. The write is what is asserted, not the
    // label, because the batch mock records payloads and a summary count is a separate pass.
    await page.evaluate(() => {
        document.querySelectorAll('.roster-tick').forEach(t => /** @type {HTMLElement} */ (t).click());
        const b = /** @type {HTMLButtonElement} */ (document.getElementById('rosterApplyBtn'));
        if (b) { b.disabled = false; b.click(); }
    });
    // THE SAVE HAS ANSWERED before its writes are counted (test audit, 7 Nov 2026 — this was a
    // 500ms sleep before a count of zero, which also holds for a save that had not run yet). Either
    // way it ends with a line in the feedback: "Nothing to save" when the gate held, "Done — N
    // changes applied" once a batch has been written. So the count below is read after the
    // decision, and a gate that failed shows as writes rather than as a timeout.
    await expect(page.locator('#rosterApplyFeedback')).toHaveText(/Nothing to save|Done —/);
    const writes = await page.evaluate(() => (/** @type {any} */ (window).__E2E?.batchWrites || []).length);
    expect(writes, 'a refused read must write nothing even if every row is forced on').toBe(0);
});

// The PDF's own grid as a witness (v22.31): a refused row, and three that refuse the read, are driven through the
// card in test/operations-roster-upload-wiring.test.mjs ("a row the PDF’s own grid refused…"), as are the review's
// notes — the layout check, a member listed twice, "no changes needed". This page keeps what needs the real browser.
// Whole-app fix, Nov 2026 (import-client-13): on a refused read the primary button says "Read the
// roster again" — and it only cleared the form, the chosen PDF with it, so nothing was read until the
// admin found the same file again. It now reads it again.
test('operations: "Read the roster again" on a refused read reads the same PDF again', async ({ page }) => {
    const DATES = ['2026-08-02', '2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08'];
    const honest = (/** @type {any} */ m) => Object.fromEntries(DATES.map(d => [d, getBaseShift(m, new Date(d + 'T12:00:00'))]));
    const three = teamMembers.filter(m => !m.hidden && !m.managerOnly && m.rosterType === 'main').slice(0, 3);
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, {
        weekEnding: '2026-08-08', rosterType: 'cea', dates: DATES, crossCheck: 'complete', missingMembers: [], choices: {},
        geometryRefused: three.map(m => m.name),
        parsed: three.map(m => ({ memberName: m.name, shifts: { ...honest(m), [DATES[1]]: '22:00-06:00' } })),
    });
    await expect(page.locator('.roster-alignment-stop')).toBeVisible();
    // The second read is a good one — the route registered last answers first.
    let reads = 0;
    await page.route('**/parseRosterPDF*', route => { reads++; return route.fulfill({ status: 200,
        contentType: 'application/json', body: JSON.stringify(ROSTER_REVIEW_PARSE) }); });
    await page.locator('#rosterCancelBtn').click();
    await expect(page.locator('#rosterApplyBtn')).toHaveText(/Save 3 changes/);
    await expect(page.locator('.roster-alignment-stop')).toHaveCount(0);
    expect(reads, 'the PDF was read again').toBe(1);
    await expect(page.locator('#rosterFileName')).toHaveText('roster.pdf');
    // …and the ordinary button is still "Upload a different file", which clears the form as before.
    await expect(page.locator('#rosterCancelBtn')).toHaveText('Upload a different file');
    await page.locator('#rosterCancelBtn').click();
    await expect(page.locator('#rosterReviewSection')).not.toHaveClass(/visible/);
    await expect(page.locator('#rosterParseBtn')).toBeDisabled();
    expect(reads).toBe(1);
});

test('operations: the review HANDS OVER the original PDF to check against', async ({ page }) => {
    // Every message this release adds ends in "check it against the PDF". Until v22.16 the file had
    // effectively left the workflow once the parse returned, so failing closed asked the admin to
    // consult something they could no longer reach.
    //
    // THIS TEST USED TO ASSERT THE BUTTON WAS VISIBLE, and it was — for six releases, over a
    // `window.open` of a blob: URL that painted a blank tab, because a blob document inherits this
    // page's `object-src 'none'` and Chrome's PDF viewer is a plugin embed. Visible is not working.
    // The only assertion that could have caught it is the one that takes delivery of the file.
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const view = page.locator('.roster-download-pdf');
    await expect(view).toBeVisible();
    await expect(view).toContainText('roster.pdf');
    const [download] = await Promise.all([page.waitForEvent('download'), view.click()]);
    expect(download.suggestedFilename()).toBe('roster.pdf');
    expect(await download.path()).toBeTruthy();          // it really arrived, with bytes behind it

    // It hands over the file the review was READ from — not whatever the picker holds now. It read
    // the picker at click time, so choosing the next week's PDF turned this into a download of that.
    await page.setInputFiles('#rosterFileInput',
        { name: 'next-week.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 other') });
    const [again] = await Promise.all([page.waitForEvent('download'), view.click()]);
    expect(again.suggestedFilename()).toBe('roster.pdf');
});


// ── THE ROSTER'S LEAVE ON A REST DAY IS LEAVE, AND A LATER ROSTER CAN CANCEL IT (owner, 30 Nov 2026) ──────────────
// "If an original roster upload has an annual leave on a rest day then that should be treated as annual leave. If a
// later upload then puts it back to being a rest day it should be treated as an error or cancelled." Through the
// real page to the payload: the unit tests pin the states, only this proves the review draws and saves them.
test('operations: leave the roster prints on a rest day is a ticked change, written as leave that counts', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, choices: {},
        parsed: [{ memberName: 'G. Miller', shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'AL' } }] });
    const row = page.locator('.roster-change-row[data-key="G. Miller|2026-08-05"]');
    await expect(row).toHaveCount(1);
    await expect(row, 'not held back, and asks nothing').not.toHaveClass(/roster-change-guarded/);
    await expect(row.locator('[data-swap]')).toHaveCount(0);
    await expect(row.locator('.roster-tick'), 'pre-ticked, as any change the roster makes').toHaveAttribute('aria-pressed', 'true');
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done —', { timeout: 15000 });
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || [])
        .filter((/** @type {any} */ w) => w.date === '2026-08-05'));
    expect(written).toMatchObject([{ memberName: ME, type: 'annual_leave', value: 'AL', replacedType: 'shift', source: 'roster_import' }]);
});

test('operations: a later roster showing that rest day as rest removes the import\'s leave, and writes nothing there', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    const imported = { id: 'imp-al', memberName: 'G. Miller', date: '2026-08-05', type: 'annual_leave', value: 'AL',
        replacedType: 'shift', note: '', source: 'roster_import' };
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, choices: {},
        parsed: [{ memberName: 'G. Miller', shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'RD' } }] },
        { extraDocs: [imported] });
    const row = page.locator('.roster-change-row[data-key="G. Miller|2026-08-05"]');
    await expect(row, 'the earlier upload\'s leave is offered for removal').toContainText('Back to normal');
    await expect(row.locator('.roster-tick')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done —', { timeout: 15000 });
    const deletes = await page.evaluate(() => /** @type {any} */ (window).__E2E.batchDeletes || []);
    expect(deletes, 'the import\'s leave is cancelled, and nothing entered by hand goes with it').toEqual(['overrides/imp-al']);
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || [])
        .filter((/** @type {any} */ w) => w.date === '2026-08-05'));
    expect(written, 'no rest-day record is written over a base rest day').toEqual([]);
});


// ── CHRISTMAS DAY AND BOXING DAY ARE THE APP'S CHRISTMAS LEAVE'S TO DECIDE (owner, 10 Nov 2026) ──
// The rules are unit-tested (operations-roster-upload.test.mjs → "a Christmas-week import"). What only the
// page shows is the row: unticked, saying why, asking no swap question — and a tick there written.
test('operations: a Christmas-week roster leaves 25 and 26 December unticked, and a tick there is written', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    const me = teamMembers.find(m => m.name === 'G. Miller');
    const dates = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'];
    const shifts = Object.fromEntries(dates.map(d => [d, getBaseShift(me, new Date(d + 'T12:00:00'))]));
    shifts['2026-12-22'] = shifts['2026-12-22'] === '10:00-18:00' ? '11:00-19:00' : '10:00-18:00';
    shifts['2026-12-25'] = 'AL';
    shifts['2026-12-26'] = '13:30-21:00';
    await openRosterReview(page, { weekEnding: '2026-12-26', rosterType: 'cea', dates, crossCheck: 'complete',
        missingMembers: [], choices: {}, geometry: { status: 'complete' }, parsed: [{ memberName: 'G. Miller', shifts }] },
        { noSavedEntries: true });
    const row = (/** @type {string} */ d) => page.locator(`.roster-change-row[data-key="G. Miller|${d}"]`);
    const save = page.locator('#rosterApplyBtn');

    await expect(row('2026-12-22').locator('.roster-tick')).toHaveAttribute('aria-pressed', 'true');
    await expect(row('2026-12-26').locator('.roster-tick')).toHaveAttribute('aria-pressed', 'false');
    await expect(row('2026-12-26')).toContainText('Not selected — the app’s Christmas leave decides 25 and 26 December.');
    await expect(row('2026-12-25')).toContainText('The app’s Christmas leave decides 25 and 26 December, so nothing is recorded.');
    await expect(row('2026-12-25').locator('[data-swap]'), 'no swapped-day question on Christmas Day').toHaveCount(0);
    await expect(save).toHaveText(/Save 1 change$/);
    await expect(page.locator('#rosterOutcome')).toContainText('1 day not selected — the app’s Christmas leave decides 25 and 26 December');

    await row('2026-12-26').locator('.roster-tick').click();   // a Boxing Day really worked, ticked on purpose
    await expect(save).toHaveText(/Save 2 changes/);
    await save.click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 2 changes applied');
    expect(await recordsWritten(page)).toEqual([[ME, '2026-12-22', 'shift', shifts['2026-12-22']], [ME, '2026-12-26', 'shift', '13:30-21:00']]);
});

// ── A DAY THE IMPORT DECLINED TO RECORD MUST STILL APPEAR (v23.97) ────────────────────────────
//
// `computeCellStates` normalises an absence on a base rest day to RD before it picks a state, so the
// comparison saw `RD === RD` and returned MATCH — and MATCH rows are not rendered. The PDF said
// Absent; the admin was shown nothing at all for that day. (Leave did the same until 30 Nov 2026, when
// the owner ruled the roster's leave on a rest day is leave: the two tests above this block.)
//
// The unit tests pin the state. Only a browser can answer the half that made it invisible: whether
// a row is actually DRAWN, since the defect was never in the classification's value — it was in a
// rendering predicate two hundred lines away that listed four states and not this one.
test('operations: a rest day the roster marked as Absent is shown, and writes nothing', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    // 2026-08-05 is a base REST day for this member and carries no saved override (2026-08-04 is
    // also a rest day, but the fixture seeds a manual entry there, so it is a CONFLICT and takes a
    // different branch entirely). The PDF marking a rest day Absent is the real case: a blanket block
    // written across a week, which the full-pay absence rule must not record on a day nobody was due in.
    await openRosterReview(page, {
        ...ROSTER_REVIEW_PARSE,
        choices: {},
        parsed: [{
            memberName: 'G. Miller',
            shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'SICK' },
        }],
    });

    const row = page.locator('.roster-change-row.roster-change-guarded');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('A rest day on the base roster');
    await expect(row, 'asked in place, not sent to another page (v24.42)').not.toContainText('Change a Shift');
    await expect(row, 'said once, by the tag — not again in the reason (v24.41)').not.toContainText(/not recorded.*not recorded/is);
    await expect(row).toContainText('Not recorded');
    await expect(row).toContainText('5 Aug');

    // It is a notice, not a change: no tick to approve, and nothing pending on it.
    await expect(row.locator('.roster-tick')).toHaveCount(0);

    // And it must not inflate the person's pending count — an admin who sees "3" goes looking for
    // a third thing to approve and finds two.
    const badge = await page.locator('.roster-change-badge').first().innerText();
    const pending = await page.locator('.roster-change-row').count()
                  - await page.locator('.roster-change-row.roster-change-guarded').count();
    expect(Number(badge)).toBe(pending);

    // "…and writes nothing" is a claim about the SAVE, so it is pressed (audit, 22 Dec 2026): unanswered,
    // the row is asked and never defaulted (roster-import.md), and until this the body stopped at the
    // drawing — `guardedWrites` writing the absence for an unanswered row left it green. The Save button
    // counts from the same collector as the write, so the count is read first and the write checked
    // against the DAY, not against the label.
    const save = page.locator('#rosterApplyBtn');
    const promised = Number((await save.innerText()).match(/\d+/)?.[0]);
    expect(promised, 'premise: the other rows of the week are still saved, so a write would be recorded').toBeGreaterThan(0);
    await save.click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done —');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || []).map((/** @type {any} */ w) => w.date));
    expect(written.length, 'premise: the Save wrote the rows it promised').toBe(promised);
    expect(written, 'the unanswered rest-day absence is not written').not.toContain('2026-08-05');
});

// ── …AND THE ADMIN CAN SAY IT WAS A SWAPPED WORKING DAY, IN PLACE (v24.42, owner) ─────────────
//
// "Why can't I enter the correct shift there?" v24.41 sent the admin to Change a Shift, where a bare
// absence on a base rest day is hidden. The row now asks. Driven to the WRITE, because the counter
// and the collector are separate passes and a Save label promising a change that is not written is
// the bug worth catching — and the write must carry `replacedType`, or the Calendar hides it.
test('operations: a rest-day absence answered "swapped" is written as a swapped-in day', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, {
        ...ROSTER_REVIEW_PARSE,
        choices: {},
        parsed: [{ memberName: 'G. Miller', shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'SICK' } }],
    });
    const saveBtn = page.locator('#rosterApplyBtn');
    const row = page.locator('.roster-change-row.roster-change-guarded');
    await expect(row).toContainText('Was it a swapped working day?');
    const before = Number((await saveBtn.innerText()).match(/\d+/)?.[0]);

    await row.locator('[data-swap="yes"]').click();
    await expect(row.locator('.roster-act')).toHaveText('Will record');
    await expect(row.locator('[data-swap="yes"]'), 'focus stays on the answer after the redraw').toBeFocused();
    await expect(saveBtn).toHaveText(new RegExp(`Save ${before + 1} changes`));

    // A mis-tap is recoverable: "rest day" takes it back out.
    await row.locator('[data-swap="no"]').click();
    await expect(row.locator('.roster-act')).toHaveText('Not recorded');
    await expect(saveBtn).toHaveText(new RegExp(`Save ${before} change`));

    await row.locator('[data-swap="yes"]').click();
    await saveBtn.click();
    await expect.poll(() => page.evaluate(() => (window.__E2E?.batchWrites || []).length)).toBe(before + 1);
    const writes = await page.evaluate(() => (window.__E2E?.batchWrites || []).filter(w => w.date === '2026-08-05'));
    expect(writes.map(w => [w.memberName, w.type, w.value, w.replacedType])).toEqual([[ME, 'sick', 'SICK', 'shift']]);
});

// ── AN ABSENCE OVER SOMETHING ENTERED BY HAND IS SHOWN, AND THE ENTRY IS KEPT (owner, 23 Dec 2026) ──
// The roster marked a rest day Absent where leave was already entered by hand: the week showed no row for the day, so
// nobody was told the two disagreed. Driven to the save: "Rest day — leave it" clears an earlier UPLOAD, never this.
test('operations: an absence on a rest day holding leave entered by hand is shown, and the leave is kept unless it was swapped', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, {
        ...ROSTER_REVIEW_PARSE,
        choices: {},
        parsed: [{ memberName: 'G. Miller', shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'SICK' } }],
    }, { extraDocs: [{ id: 'hand-al', memberName: 'G. Miller', date: '2026-08-05', value: 'AL', type: 'annual_leave', note: '' }] });
    const row = page.locator('.roster-change-row.roster-change-guarded');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('Entered by hand, so it’s kept.');
    await expect(row.locator('.roster-guard-held')).toContainText('AL');
    await expect(row.locator('.roster-act')).toHaveText('Kept as saved');
    await row.locator('[data-swap="yes"]').click();
    await expect(row.locator('.roster-act')).toHaveText('Will record');
    await row.locator('[data-swap="no"]').click();
    await expect(row.locator('.roster-act'), 'nothing is cleared').toHaveText('Kept as saved');
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done —');
    const deleted = await page.evaluate(() => /** @type {any} */ (window).__E2E?.batchDeletes || []);
    expect(deleted, 'the leave was deleted').toEqual([]);
    expect((await recordsWritten(page)).filter((/** @type {string[]} */ w) => w[1] === '2026-08-05'), 'an answer taken back still wrote the day').toEqual([]);
});

// ── RE-UPLOADING THE SAME ROSTER MUST NOT DELETE AN ANSWERED SWAP (Oct 2026 production review) ──
// An answered "Swapped — record it" is written as a roster_import. The next upload of the SAME PDF
// classified that import as stale (REMOVE_IMPORT, pre-ticked), and Save deleted the confirmed
// absence. Driven to the write, because the defect was a delete nobody chose.
test('operations: re-uploading a roster leaves an already-recorded swapped absence alone', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, {
        ...ROSTER_REVIEW_PARSE,
        choices: {},
        parsed: [{ memberName: 'G. Miller', shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'SICK' } }],
    }, { extraDocs: [{ id: 'imp-swap', memberName: 'G. Miller', date: '2026-08-05', value: 'SICK', type: 'sick',
                       source: 'roster_import', replacedType: 'shift', note: '' }] });
    await expect(page.locator('.roster-change-row.roster-change-guarded'), 'the recorded answer is asked about again').toHaveCount(0);
    await expect(page.locator('.roster-change-row', { hasText: '5 Aug' }).filter({ hasText: /clear|remove/i })).toHaveCount(0);
    await page.locator('#rosterApplyBtn').click();
    await expect.poll(() => page.evaluate(() => (window.__E2E?.batchWrites || []).length)).toBeGreaterThan(0);
    const deleted = await page.evaluate(() => window.__E2E?.batchDeletes || []);
    expect(deleted, 'the confirmed absence was deleted').toEqual([]);
});

// ── THE REVIEW ON A PHONE (v24.90, owner's screenshot) ───────────────────────────────────────
//
// "This looks messy": on a phone set to large text a guarded row's ABSENT badge drew over its own
// "Not recorded" tag ("IOT RECORDED"), "New roster" wrapped onto two lines, and people with nothing
// to approve wore a "0" badge and a Skip all. Each was invisible at the size the tests ran at.

/** A second member for the review, taken from the roster rather than named: a CEA whose base week
 *  has a worked weekday and a Monday-to-Saturday rest day. `base` is that week, so a parse built
 *  from it matches everywhere except the days a test changes, and only those are drawn. */
function secondReviewMember() {
    const at = (/** @type {string} */ iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
    for (const m of teamMembers) {
        if (m.hidden || m.managerOnly || m.role !== 'CEA' || m.name === 'G. Miller') continue;
        const base = Object.fromEntries(ROSTER_REVIEW_DATES.map(iso => [iso, getBaseShift(m, at(iso))]));
        const rest = ROSTER_REVIEW_DATES.slice(1).find(iso => base[iso] === 'RD');
        const worked = ROSTER_REVIEW_DATES.slice(1).find(iso => /^\d\d:\d\d-\d\d:\d\d$/.test(base[iso]));
        if (rest && worked) return { name: m.name, base, rest, worked };
    }
    throw new Error('no CEA has a worked weekday and a weekday rest day in the fixture week');
}

test('operations: no review row draws one thing over another, or clips a label, at large text (v24.90) @layout', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await page.setViewportSize({ width: 390, height: 1600 });
    // Every row shape the owner's screenshot held: changed days, two conflicts, and a rest day that
    // asks the swap question — the row whose badge drew over its tag.
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, choices: {}, parsed: [{ memberName: 'G. Miller',
        shifts: { ...ROSTER_REVIEW_PARSE.parsed[0].shifts, '2026-08-05': 'SICK',
                  '2026-08-06': '14:00-22:30', '2026-08-07': '08:00-16:30' } }] });
    await expect(page.locator('.roster-change-row.roster-change-guarded')).toHaveCount(1);
    await expect(page.locator('.roster-change-row.roster-change-conflict')).toHaveCount(2);
    // Android's Font size multiplies used font sizes and leaves the viewport alone, so this scales
    // every element from its ORIGINAL size — scaling in one pass would compound down nested text.
    await page.evaluate(() => {
        /** @type {any} */ (window).__sizes = [...document.querySelectorAll('*')].map(el => [el, parseFloat(getComputedStyle(el).fontSize)]);
    });
    for (const mult of [1, 1.3, 1.6]) {
        const faults = await page.evaluate((k) => {
            for (const [el, px] of /** @type {any} */ (window).__sizes) if (px) el.style.fontSize = (px * k) + 'px';
            const out = [];
            const LEAVES = '.shift-badge, .review-shift-time, .roster-act, .roster-day-abbr, .roster-day-date, .roster-guard-lab, '
                + '.roster-cb-lab, .roster-arrow, .roster-tick, .roster-choice-btn, .roster-remove-note, .roster-guard-note';
            for (const row of document.querySelectorAll('#rosterChangeList .roster-change-row')) {
                const leaves = [...row.querySelectorAll(LEAVES)].filter(el => el.getBoundingClientRect().width > 0);
                for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
                    if (leaves[i].contains(leaves[j]) || leaves[j].contains(leaves[i])) continue;
                    const a = leaves[i].getBoundingClientRect(), b = leaves[j].getBoundingClientRect();
                    const x = Math.min(a.right, b.right) - Math.max(a.left, b.left), y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                    if (x > 1 && y > 1) out.push(`overlap: "${leaves[i].textContent?.trim()}" × "${leaves[j].textContent?.trim()}"`);
                }
                for (const el of row.querySelectorAll('.roster-choice-btn, .roster-act, .roster-cb-lab, .roster-guard-lab')) {
                    if (el.scrollWidth > el.clientWidth + 1) out.push(`clipped: "${el.textContent?.trim()}"`);
                }
                for (const el of row.querySelectorAll('.roster-cb-lab, .roster-guard-lab')) {
                    if (el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).fontSize) * 2) out.push(`wrapped: "${el.textContent?.trim()}"`);
                }
            }
            return out;
        }, mult);
        expect(faults, `text ×${mult}`).toEqual([]);
    }
});

test('operations: a person whose every row is a notice wears no count and no Skip all (v24.90)', async ({ page }) => {
    const other = secondReviewMember();
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, parsed: [ROSTER_REVIEW_PARSE.parsed[0],
        { memberName: other.name, shifts: { ...other.base, [ROSTER_REVIEW_DATES[0]]: 'SICK' } }] });   // a Sunday absence
    const section = page.locator(`.roster-person-section[data-member="${other.name}"]`);
    await expect(section.locator('.roster-change-row.roster-change-guarded')).toHaveCount(1);
    await expect(section.locator('.roster-change-badge'), 'a "0" badge reads as an alert').toHaveCount(0);
    await expect(section.locator('.roster-skip-all-btn'), 'there is nothing to skip').toHaveCount(0);
    // A person with changes keeps both.
    const miller = page.locator('.roster-person-section[data-member="G. Miller"]');
    await expect(miller.locator('.roster-change-badge')).toHaveCount(1);
    await expect(miller.locator('.roster-skip-all-btn')).toHaveCount(1);
});

// An ANSWERED rest day writes (v24.42), and Skip all left the answer standing — so a skipped, inert
// section was still written by Save. The v21.94 bug, on the row type added after it. Driven to the
// write, because the counter and the collector are separate passes.
test('operations: Skip all takes back a "Swapped — record it" answer, so Save writes nothing for that person (v24.90)', async ({ page }) => {
    const other = secondReviewMember();
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, choices: {}, parsed: [ROSTER_REVIEW_PARSE.parsed[0],
        { memberName: other.name, shifts: { ...other.base, [other.worked]: '05:00-13:00', [other.rest]: 'SICK' } }] });
    const section = page.locator(`.roster-person-section[data-member="${other.name}"]`);
    const guarded = section.locator('.roster-change-row.roster-change-guarded');
    await guarded.locator('[data-swap="yes"]').click();
    await expect(guarded.locator('.roster-act')).toHaveText('Will record');

    await section.locator('.roster-skip-all-btn').click();
    await expect(guarded.locator('.roster-act'), 'the answer is taken back').toHaveText('Not recorded');
    await expect(guarded.locator('[data-swap="yes"]')).toHaveAttribute('aria-pressed', 'false');
    // Restore does not answer it again: there is no safe default, which is why the row asks.
    await section.locator('.roster-skip-all-btn').click();
    await expect(guarded.locator('.roster-act')).toHaveText('Not recorded');
    await section.locator('.roster-skip-all-btn').click();

    await page.locator('#rosterApplyBtn').click();
    await expect.poll(() => page.evaluate(() => (window.__E2E?.batchWrites || []).length)).toBeGreaterThan(0);
    const theirs = await page.evaluate((n) => (window.__E2E?.batchWrites || []).filter(w => w.memberName === n), other.name);
    expect(theirs, 'a skipped person is written nothing — the swap included').toEqual([]);
});

// A person whose ONLY row asks the swap question had no Skip all: the button followed the count of
// pending rows, and a guarded row is not one — yet "Swapped — record it" made Save write for them, so
// the answer could be taken back only by finding the row again. The button now follows what Save
// could WRITE; the count badge still follows the pending rows, so this person wears no "0" (v24.96).
test('operations: a person whose only row asks the swap question gets a Skip all, and no count (v24.96)', async ({ page }) => {
    const other = secondReviewMember();
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, { ...ROSTER_REVIEW_PARSE, choices: {}, parsed: [ROSTER_REVIEW_PARSE.parsed[0],
        { memberName: other.name, shifts: { ...other.base, [other.rest]: 'SICK' } }] });
    const section = page.locator(`.roster-person-section[data-member="${other.name}"]`);
    const guarded = section.locator('.roster-change-row.roster-change-guarded');
    await expect(guarded).toHaveCount(1);
    await expect(section.locator('.roster-change-badge'), 'nothing is pending, so no count').toHaveCount(0);
    await expect(section.locator('.roster-skip-all-btn'), 'an answer could be written, so it can be taken back').toHaveCount(1);
    await guarded.locator('[data-swap="yes"]').click();
    await expect(guarded.locator('.roster-act')).toHaveText('Will record');
    await section.locator('.roster-skip-all-btn').click();
    await expect(guarded.locator('.roster-act'), 'the answer is taken back').toHaveText('Not recorded');
});

// ── ANSWERING AN UNREADABLE CELL IN PLACE (v22.17) ────────────────────────────────────────────
//
// The composition rule is unit-tested in override-utils.test.mjs. What only a browser answers is
// whether the control REACHES the write — and that is the whole point of the feature, because the
// thing it replaces was a dead end that sent the admin to another page with a name and a date to
// remember. The batch mock records payloads, so these assert on what was WRITTEN.
test('operations: an unreadable cell can be answered in the review, and the entry is written', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);

    const row = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await row.locator('.roster-choice-btn--enter').click();
    await row.locator('.roster-entry-pill', { hasText: 'Shift' }).click();

    // An INCOMPLETE entry writes nothing and says so — the dangerous direction is a half-typed
    // time becoming a shift, because a half-typed time still looks like a time.
    await row.locator('.roster-entry-time[data-part="from"]').fill('06:00');
    await expect(row.locator('.roster-entry-hint')).toContainText('Enter both times');
    await expect(page.locator('#rosterApplyBtn')).toHaveText(/Save 3 changes/);

    await row.locator('.roster-entry-time[data-part="to"]').fill('14:00');
    await expect(row.locator('.roster-entry-hint')).toContainText('will be saved');
    // The row itself must stop saying "couldn't read — check the paper roster" while the summary
    // above counts it: the two used to disagree on screen, because the keystroke path patches the
    // row rather than re-rendering it (a re-render would destroy the field being typed into).
    await expect(row.locator('.roster-act')).toHaveText('Your entry');
    await expect(page.locator('#rosterApplyBtn')).toHaveText(/Save 4 changes/);

    await page.locator('#rosterApplyBtn').click();
    // The save's own receipt, not a 700ms sleep (test audit, 7 Nov 2026): it is written once every
    // batch has committed, so the writes are all recorded by then — and "exactly once" is a count
    // of a finished save rather than of however much of one had landed.
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 4 changes applied');
    const written = await page.evaluate(() =>
        (/** @type {any} */ (window).__E2E?.batchWrites || []).filter(/** @param {any} w */ w => w.date === '2026-08-05'));
    expect(written.length, 'the entered day must be written exactly once').toBe(1);
    expect(written[0].memberName).toBe(ME);
    expect(written[0].value).toBe('06:00-14:00');
    expect(written[0].type).toBe('shift');
    expect(written[0].source).toBe('roster_import');
});

test('operations: entry times typed without a colon are shaped into real times and written', async ({ page }) => {
    // The same keypad problem as the Link Designer window: `manualCellValue` demands HH:MM, and a phone's
    // numeric keypad cannot type the colon, so "0600" left the cell at "Enter both times" for ever.
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const row = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await row.locator('.roster-choice-btn--enter').click();
    await row.locator('.roster-entry-pill', { hasText: 'Shift' }).click();
    await row.locator('.roster-entry-time[data-part="from"]').pressSequentially('0600');
    await expect(row.locator('.roster-entry-time[data-part="from"]')).toHaveValue('06:00');
    await row.locator('.roster-entry-time[data-part="to"]').pressSequentially('1400');
    await expect(row.locator('.roster-entry-time[data-part="to"]')).toHaveValue('14:00');
    await expect(row.locator('.roster-entry-hint')).toContainText('will be saved');
    await page.locator('#rosterApplyBtn').click();
    // The save's receipt, not a 700ms sleep (test audit, 7 Nov 2026) — see the test above.
    await expect(page.locator('#rosterApplyFeedback')).toContainText(/Done — \d+ changes? applied/);
    const written = await page.evaluate(() =>
        (/** @type {any} */ (window).__E2E?.batchWrites || []).filter(/** @param {any} w */ w => w.date === '2026-08-05'));
    expect(written.map(/** @param {any} w */ w => [w.memberName, w.type, w.value])).toEqual([[ME, 'shift', '06:00-14:00']]);
});

test('operations: an entered RDW is written as RDW, not as an ordinary shift', async ({ page }) => {
    // ADDED AFTER A SURVIVING MUTATION. Dropping the `RDW|` marker from `manualCellValue` left the
    // suite green, because the case above only ever enters a Shift. The marker is what makes
    // `shiftValueToOverrideType` write `rdw`, and the day is a WEDNESDAY on purpose: on a Sunday a
    // plain time is promoted to rdw anyway, so a Sunday case would pass with the marker gone and
    // prove nothing. This is money — a rest day worked is paid at a different rate.
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const row = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await row.locator('.roster-choice-btn--enter').click();
    await row.locator('.roster-entry-pill', { hasText: /^RDW$/ }).click();
    await row.locator('.roster-entry-time[data-part="from"]').fill('09:00');
    await row.locator('.roster-entry-time[data-part="to"]').fill('17:00');
    await page.locator('#rosterApplyBtn').click();
    // The save's receipt, not a 700ms sleep (test audit, 7 Nov 2026) — see the test above.
    await expect(page.locator('#rosterApplyFeedback')).toContainText(/Done — \d+ changes? applied/);
    const written = await page.evaluate(() =>
        (/** @type {any} */ (window).__E2E?.batchWrites || []).filter(/** @param {any} w */ w => w.date === '2026-08-05'));
    expect(written.length).toBe(1);
    expect(written[0].memberName).toBe(ME);
    expect(written[0].type, 'a rest day worked must not be saved as an ordinary shift').toBe('rdw');
    // The stored value is the bare time — the RDW-ness lives in `type`, as it does everywhere else.
    expect(written[0].value).toBe('09:00-17:00');
});

// The summary is counted from the Save's own writes now (whole-app fix, Nov 2026), and the entry
// control is the one that knows an unreadable cell was ANSWERED with nothing to record — it is handed
// to the count. Without it, "Rest day — leave it" went on being reported as a cell nobody could read.
// An ABSENCE, since 30 Nov 2026: leave entered on a rest day is recorded unasked (owner), so only an absence asks.
test('operations: an absence entered on a rest day and answered "Rest day" is an answer, not an unread cell', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    const me = teamMembers.find(m => m.name === 'G. Miller');
    const base = (/** @type {string} */ d) => getBaseShift(me, new Date(d + 'T12:00:00'));
    const rest = ROSTER_REVIEW_DATES.slice(1).find(d => base(d) === 'RD');
    // A premise, not a skip: a roster edit that took the rest day away would otherwise stop this test for good, unnoticed.
    expect(rest, 'premise: G. Miller has a weekday rest day in the fixture week').toBeTruthy();
    const shifts = Object.fromEntries(ROSTER_REVIEW_DATES.map(d => [d, base(d)]));
    shifts[/** @type {string} */ (rest)] = 'UNKNOWN|SEE CEM';
    await openRosterReview(page, { weekEnding: '2026-08-08', rosterType: 'cea', dates: ROSTER_REVIEW_DATES,
        crossCheck: 'complete', missingMembers: [], choices: {}, geometry: { status: 'complete' },
        parsed: [{ memberName: 'G. Miller', shifts }] }, { noSavedEntries: true });
    const outcome = page.locator('#rosterOutcome');
    await expect(outcome).toContainText('1 day couldn’t be read');
    const row = page.locator('.roster-change-row', { hasText: 'SEE CEM' });
    await row.locator('.roster-choice-btn--enter').click();
    await row.locator('.roster-entry-pill', { hasText: /^Absent$/ }).click();
    // The answer chosen LOOKS chosen: a later rule had painted both the same, so only the small line below said which.
    const [yes, no] = ['yes', 'no'].map(a => row.locator(`.roster-entry-swap-btn[data-entry-swap="${a}"]`));
    const fill = (/** @type {import('@playwright/test').Locator} */ b) => b.evaluate(e => getComputedStyle(e).backgroundColor);
    await no.click();
    await expect(row.locator('.roster-act')).toHaveText('Not recorded');
    await expect.poll(async () => await fill(no) !== await fill(yes), { message: 'the chosen answer looks like the other' }).toBe(true);
    await expect(outcome).not.toContainText('couldn’t be read');
    // …and leave entered there asks nothing: it is the entry, and will be saved.
    await row.locator('.roster-entry-pill', { hasText: /^AL$/ }).click();
    await expect(row.locator('.roster-entry-swap-btn')).toHaveCount(0);
});

test('operations: the entry control never offers a type Sunday forbids', async ({ page }) => {
    // Sunday is uncontracted, so AL, Absent, an Other day and a plain Shift may never be written to one — the
    // numbered enforcement layers say so, and this control consults that list rather than keeping
    // a copy of its own. RDW is the type that BELONGS on a Sunday and must stay available.
    await seedSession(page, 'G. Miller');
    await openRosterReview(page, {
        weekEnding: '2026-08-08', rosterType: 'cea', dates: ROSTER_REVIEW_DATES,
        crossCheck: 'complete', missingMembers: [], choices: {},
        parsed: [{ memberName: 'G. Miller', shifts: { '2026-08-02': 'UNKNOWN|SMUDGE' } }],
    });
    const row = page.locator('.roster-change-row', { hasText: 'SMUDGE' });
    await row.locator('.roster-choice-btn--enter').click();
    for (const label of ['AL', 'Absent', 'Shift', 'Other']) {
        await expect(row.locator('.roster-entry-pill', { hasText: new RegExp(`^${label}$`) }))
            .toBeDisabled();
    }
    await expect(row.locator('.roster-entry-pill', { hasText: /^RDW$/ })).toBeEnabled();
    await expect(row.locator('.roster-entry-pill', { hasText: /^Rest Day$/ })).toBeEnabled();
});

test('operations: an options row keeps its own words while an entry is half-finished', async ({ page }) => {
    // TWO ROW SHAPES share `paintUnreadableRow` and they do not share a vocabulary. The row that offers
    // candidate readings calls its control "Neither — enter it"; the row with no readings says
    // "Enter the shift". It spoke only the second row's dialect, so on an options row
    // an incomplete draft renamed the open control to the OTHER row's phrase. Latent since v22.17
    // (only the keystroke path reached it); v22.50 routed every pill click through the same call,
    // so it fired on the first tap.
    //
    // The TAG follows one rule on both shapes since polish round 2 (owner-approved): the
    // "couldn't read" style until something will be written, the decision style once it will. So a
    // half-finished draft on an unanswered row is still `act-read` — and a row whose READING is
    // picked stays `act-choice` while a half-finished entry sits open beside it.
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const row = page.locator('.roster-change-row', { has: page.locator('.roster-choice-btn--skip') })
        .filter({ has: page.locator('.roster-choice-btn--enter') }).first();
    const btn = row.locator('.roster-choice-btn--enter');
    const tag = row.locator('.roster-act');
    await expect(btn).toHaveText('Neither — enter it');
    await expect(tag).toHaveClass(/act-read/);
    await btn.click();

    // Half-finished: Other with no flavour yet composes to nothing, so `done` is false.
    await row.locator('.roster-entry-pill', { hasText: /^Other$/ }).click();
    await expect(btn).toHaveText('Neither — enter it');          // NOT "Enter the shift"
    await expect(tag).toHaveClass(/act-read/);
    await expect(tag).toHaveText('Couldn’t read');

    // Finished: the shared "Entered — change it" is correct on both shapes.
    await row.locator('.roster-entry-flavour', { hasText: 'Training' }).click();
    await expect(btn).toHaveText('Entered — change it');
    await expect(tag).toHaveClass(/act-choice/);
    await expect(tag).not.toHaveClass(/act-read/);
    await expect(row.locator('.roster-entry-hint')).toContainText('will be saved');

    // A picked READING, then the entry un-finished beside it: still answered, and it says so. Picking
    // the reading closes the editor (whole-app fix, Nov 2026), so it is opened again to un-finish it.
    await row.locator('.roster-choice-btn[data-opt="0"]').click();
    await btn.click();
    await row.locator('.roster-entry-pill', { hasText: /^Other$/ }).click();
    await expect(tag).toHaveClass(/act-choice/);
    await expect(tag).toHaveText('Your choice');
});

// Whole-app fix, Nov 2026 (import-client-2): an options row was patched in place by four paths that
// each updated a different subset, so Skip stayed lit beside a finished entry, a picked reading stayed
// lit while Save wrote the entry typed after it, and Skip left an editor saying "this day will be
// saved". One painter now applies the render's rules on every path; what is lit is what Save writes.
test('operations: an options row lights only the answer Save will write, and Skip closes the editor', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const row = page.locator('.roster-change-row[data-key="G. Miller|2026-08-07"]');   // readings: AL · Rest
    const reading = row.locator('.roster-choice-btn[data-opt="0"]');
    const skip = row.locator('.roster-choice-btn--skip');
    const enter = row.locator('.roster-choice-btn--enter');
    const lit = async (/** @type {string[]} */ on) => {
        for (const [name, b] of /** @type {const} */ ([['reading', reading], ['skip', skip], ['enter', enter]])) {
            await expect(b, name).toHaveAttribute('aria-pressed', String(on.includes(name)));
        }
    };
    await lit(['skip']);

    // (a) An entry finished: the entry is the answer, and Skip goes out.
    await enter.click();
    await row.locator('.roster-entry-pill', { hasText: /^Absent$/ }).click();
    await lit(['enter']);
    await expect(enter).toHaveText('Entered — change it');

    // (d) A reading picked after it: the reading is the answer, and the editor beside it goes.
    await reading.click();
    await lit(['reading']);
    await expect(row.locator('.roster-entry')).toHaveCount(0);
    await expect(enter).toHaveText('Neither — enter it');

    // (c) An entry finished after the reading: the reading goes out.
    await enter.click();
    await row.locator('.roster-entry-pill', { hasText: /^Absent$/ }).click();
    await lit(['enter']);

    // (b) Skip: nothing is the answer, and the editor closes as Skip all closes it.
    await skip.click();
    await lit(['skip']);
    await expect(row.locator('.roster-entry')).toHaveCount(0);
    await expect(enter).toHaveText('Neither — enter it');
    await expect(row.locator('.roster-act')).toHaveText('Couldn’t read');

    // What is lit is what is written: the reading, once, and nothing else for the day.
    await reading.click();
    await page.locator('#rosterApplyBtn').click();
    await expect(page.locator('#rosterApplyFeedback')).toContainText('Done — 4 changes applied');
    const written = await page.evaluate(() => (/** @type {any} */ (window).__E2E.batchWrites || [])
        .filter((/** @type {any} */ w) => w.date === '2026-08-07').map((/** @type {any} */ w) => [w.memberName, w.type, w.value]));
    expect(written).toEqual([[ME, 'annual_leave', 'AL']]);
});

// Whole-app fix, Nov 2026 (import-client-14): the editor is redrawn on every press inside it, and the
// pressed control was one of the elements replaced — so keyboard focus fell to the page body on every
// pill, chip and answer. It now lands on the same control in the new editor.
test('operations: a key press inside the entry editor keeps focus on the control pressed', async ({ page }) => {
    await seedSession(page, 'G. Miller');
    await openRosterReview(page);
    const row = page.locator('.roster-change-row', { hasText: 'XZ9 GARBLED' });
    await row.locator('.roster-choice-btn--enter').focus();
    await page.keyboard.press('Enter');
    const pill = row.locator('.roster-entry-pill[data-entry-type="other"]');
    await pill.focus();
    await page.keyboard.press('Enter');
    await expect(row.locator('.roster-entry-pill[data-entry-type="other"]')).toBeFocused();
    const chip = row.locator('.roster-entry-flavour').first();
    await chip.focus();
    await page.keyboard.press('Space');
    await expect(row.locator('.roster-entry-flavour').first()).toBeFocused();
    await expect(row.locator('.roster-entry-flavour').first()).toHaveAttribute('aria-pressed', 'true');
});

// ── A ROSTER READ CUT OFF IN TRANSIT SAYS SO (7 Nov 2026, iPhone audit) ─────────────────────────
// Safari reports every network failure as "Load failed", and the import read that as a slow parse —
// "The PDF may be large" — so an admin whose phone lost its signal, or who left the screen while the
// read ran, was sent to shrink a PDF that was fine. The words are pinned in
// operations-roster-upload.test.mjs; these drive the real button, so what the handler hands the rule —
// the time the read started, `navigator.onLine` — is what is tested.
test.describe('operations: the roster read, cut off', () => {
    test.beforeEach(({ page }) => page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; }));
    /** Open the upload card and choose a PDF. @param {import('@playwright/test').Page} page */
    async function choosePdf(page) {
        await page.evaluate(() => {
            const b = document.getElementById('rosterUploadBody');
            if (b && !b.classList.contains('open')) document.getElementById('rosterUploadToggleHeader')?.click();
        });
        await page.setInputFiles('#rosterFileInput',
            { name: 'roster.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 fixture') });
    }

    test('while it reads, the admin is told to keep the screen open', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.route('**/parseRosterPDF*', () => { /* never answered: the read is still running */ });
        await page.goto('/operations.html');
        await choosePdf(page);
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseFeedback')).toHaveText(
            'Reading the PDF — this usually takes a few seconds, sometimes half a minute. Keep this screen open until it finishes.');
    });

    // …and leaving while it reads asks first (owner's call, 16 Dec 2026 — O1 of the audit): the read takes 15 to 130
    // seconds, and a drawer link or a closed tab threw it away unasked (operations-roster-upload.js → rosterUploadWork).
    test('while it reads, the drawer and closing the tab ask before leaving', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.route('**/parseRosterPDF*', () => { /* never answered: the read is still running */ });
        await page.goto('/operations.html');
        await choosePdf(page);
        const armed = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
        expect(await armed(), 'premise: nothing read yet, nothing to lose').toBe(false);
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseBtn')).toBeDisabled();
        expect(await armed(), 'a read under way arms the leave-page warning').toBe(true);
        if (await page.locator('#navMenuBtn').isVisible()) await page.locator('#navMenuBtn').click();   // a computer's rail is the menu already
        await page.locator('.nav-panel-pill--calendar').click();
        await expect(page.locator('.lb-overlay.open .dialog-message')).toHaveText('Your unsaved changes on this page will be lost.');
        await page.locator('.lb-overlay.open .dialog-btn-cancel').click();
        await expect(page).toHaveURL(/operations\.html/);
    });

    // THE LOCK COVERS THE WEEK (import-client-12). The read disables the week-ending field, but the field
    // is hidden behind the date picker's trigger, which ignored `disabled` — so the week could be changed
    // mid-read, and the review then answered for a different week from the one on screen.
    test('while it reads, the week-ending date is locked with its field, and freed with it', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.route('**/parseRosterPDF*', () => { /* never answered: the read is still running */ });
        await page.goto('/operations.html');
        await choosePdf(page);
        const trigger = page.locator('#rosterWeekEnding + .date-trigger');
        await expect(trigger).toBeEnabled();
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseBtn')).toBeDisabled();
        await expect(trigger, 'the week could still be changed while the read ran').toBeDisabled();
        // …and the picker itself refuses a disabled field, whoever asks it to open.
        await page.evaluate(async () => {
            const { openDatePicker } = await import('/date-picker.js');
            openDatePicker(/** @type {HTMLInputElement} */ (document.getElementById('rosterWeekEnding')));
        });
        await expect(page.locator('#datePickerLightbox.visible')).toHaveCount(0);
        await page.evaluate(() => { /** @type {HTMLInputElement} */ (document.getElementById('rosterWeekEnding')).disabled = false; });
        await expect(trigger, 'the read is over: the trigger follows its field back').toBeEnabled();
    });

    // Whole-app fix, Nov 2026 (import-client-12): the form is locked while a read is out, but the
    // week sits behind the date picker's trigger, which ignores its input's `disabled` — so a week
    // picked mid-read changed the form while the review that came back was for the week SENT. The
    // picker sets the value and fires `change` (date-picker.js's contract), which is what this does.
    test('a week picked while the read is out is put back — the form keeps the week that was sent', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.route('**/parseRosterPDF*', () => { /* never answered: the read is still running */ });
        await page.goto('/operations.html');
        await choosePdf(page);
        const week = page.locator('#rosterWeekEnding');
        const pick = (/** @type {string} */ iso) => week.evaluate((el, v) => {
            /** @type {HTMLInputElement} */ (el).value = v;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
        }, iso);
        await pick('2026-08-08');
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseBtn')).toHaveText('Reading…');
        await pick('2026-08-15');
        await expect(week).toHaveValue('2026-08-08');
        await expect(page.locator('#rosterUploadBody .date-trigger')).toHaveText('Sat 8 Aug 2026');
    });

    test('Safari\'s "Load failed" seconds in is a dropped connection, not a large PDF', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        // Safari's own words for a network failure, at once — no read can have been slow by then.
        await page.addInitScript(() => {
            const real = window.fetch;
            window.fetch = (input, init) => (String(input instanceof Request ? input.url : input).includes('parseRosterPDF')
                ? Promise.reject(new TypeError('Load failed')) : real(input, init));
        });
        await page.goto('/operations.html');
        await choosePdf(page);
        await page.locator('#rosterParseBtn').click();
        const feedback = page.locator('#rosterParseFeedback');
        await expect(feedback).toContainText('Couldn’t read the roster: The connection dropped before it finished.');
        await expect(feedback).toContainText('keep this screen open');
        await expect(feedback).not.toContainText('may be large');
        await expect(page.locator('#rosterParseBtn'), 'the admin can try again at once').toBeEnabled();
    });

    test('offline, any failure is the connection — whatever the browser calls it', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.goto('/operations.html');
        await choosePdf(page);
        await page.context().setOffline(true);
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseFeedback')).toContainText('The connection dropped before it finished.');
        await page.context().setOffline(false);
    });

    // Owner, 25 Dec 2026. The server's words (functions/roster-sheet-grade.js) say to change the type and select Read roster, so
    // that must be all it takes: the file is still chosen, and the second read is sent for the grade now shown.
    test('the wrong grade chosen: the message says which, and changing it and reading again is all it takes', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const said = 'This looks like the roster for CES, but you chose CEA / Bilingual. Change the roster type to CES, then select Read roster.';
        /** @type {string[]} */ const sent = [];
        await page.route('**/parseRosterPDF*', route => {
            const type = route.request().headers()['x-roster-type']; sent.push(type);
            return route.fulfill(type === 'cea' ? { status: 409, contentType: 'application/json', body: JSON.stringify({ error: said }) }
                : { status: 200, contentType: 'application/json', body: JSON.stringify({ ...ROSTER_REVIEW_PARSE, rosterType: 'ces', sheetWeek: 'unread' }) });
        });
        await page.goto('/operations.html');
        await choosePdf(page);
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseFeedback')).toHaveText(`Couldn’t read the roster: ${said}`);
        await page.locator('#rosterType').selectOption('ces');
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterReviewLabel')).toBeVisible();
        expect(sent).toEqual(['cea', 'ces']);
        await expect(page.locator('#rosterParseFeedback')).toHaveText('');
        // And a sheet whose own week could not be read says so above the list, naming the week it is being read for.
        await expect(page.locator('#rosterChangeList .note-box--amber').first()).toHaveText('⚠ The week printed on this roster couldn’t be read. Check the PDF is for the week ending 8 August 2026.');
    });

    // Whole-app fix, Nov 2026 (import-client-10): a parse that runs past the function's own limit is
    // answered by the platform, not the handler — a gateway error whose body is not JSON — and it was
    // reported as "Unexpected error — please try again or contact support". There is no support.
    test('a gateway timeout with no words of its own says the read took too long', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.route('**/parseRosterPDF*', route => route.fulfill({ status: 504, contentType: 'text/plain', body: 'upstream request timeout' }));
        await page.goto('/operations.html');
        await choosePdf(page);
        await page.locator('#rosterParseBtn').click();
        const feedback = page.locator('#rosterParseFeedback');
        await expect(feedback).toContainText('Couldn’t read the roster: The server stopped the read because it took too long.');
        await expect(feedback).not.toContainText('support');
    });

    // …and a body that STALLS after its headers (the pwa review's lead): the bound was cleared when
    // the headers arrived, so `response.json()` waited for ever with the form locked on "Reading…".
    // The stand-in's body read rejects with an AbortError when the request's signal aborts — what a
    // real fetch does (a ReadableStream errored by hand reaches `json()` as "Failed to fetch" instead).
    test('a reply whose body stalls is still ended by the read\'s own bound', async ({ page }) => {
        await page.clock.install({ time: new Date('2026-11-10T10:00:00Z') });
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            const real = window.fetch;
            /** @type {any} */ (window).fetch = (/** @type {any} */ input, /** @type {any} */ init) => {
                if (!String(input instanceof Request ? input.url : input).includes('parseRosterPDF')) return real(input, init);
                /** @type {any} */ (window).__parseSent = true;
                const json = () => new Promise((_, reject) => init?.signal?.addEventListener('abort',
                    () => reject(new DOMException('The operation was aborted.', 'AbortError'))));
                return Promise.resolve({ ok: true, status: 200, json });
            };
        });
        await page.goto('/operations.html');
        await choosePdf(page);
        await page.locator('#rosterParseBtn').click();
        await expect(page.locator('#rosterParseBtn')).toHaveText('Reading…');
        // The read's own bound starts as the request goes, after the file is read and a token fetched —
        // not at "Reading…". Moved before then, the clock left the bound to run in real time, and on a
        // busy machine the line never came (13 Nov 2026).
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__parseSent === true),
            { message: 'the read was never sent' }).toBe(true);
        await page.clock.runFor(131_000);
        await expect(page.locator('#rosterParseFeedback')).toContainText('Couldn’t read the roster: Reading the PDF took longer than expected.');
        await expect(page.locator('#rosterParseBtn')).toHaveText('Read roster');
    });
});
