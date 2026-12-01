/**
 * Overtime availability — the page in a real browser.
 *
 * The unit suites cover the rules; this covers what only a browser can answer: that the page
 * BOOTS (a coordinator whose `sessionReady` nothing resolves loads its shell and then waits for
 * ever — no error, no timeout), that `hidden` actually hides, and that the Manager's planning
 * horizon lists weeks nobody has created.
 */
import { test, expect, withOvertimeBeta } from './fixtures.js';
import { seedSession, signInThroughOverlay, trackEndpointUse, endpointUse, waitForReadsToLand, isTouchProject } from './helpers.js';
import { APP_PAGES } from '../scripts/app-pages.mjs';

// Overtime is PAUSED for everyone (CONFIG.OVERTIME_ENABLED, owner, Nov 2026). These tests switch it back on
// through the test seam (auth-policy.js `overtimeEnabled`), so the real page stays exercised while it waits.
// The paused page itself is pinned in its own block, which switches the seam back off.
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), overtimeEnabled: true }; });
});

const NOW = Date.parse('2026-08-17T09:00:00Z');
const W = {
    weekEnding: '2026-09-05', weekStart: '2026-08-30',
    initialDeadlineAt: Date.parse('2026-08-18T11:00:00Z'), draftRosterDate: '2026-08-20',
    finalDeadlineAt: Date.parse('2026-08-25T11:00:00Z'), finalRosterDate: '2026-08-27',
    retentionUntil: Date.parse('2026-12-05T00:00:00Z'), policyVersion: 1, audience: 'restricted',
};

/** Stub the two read endpoints. `authUser` opts into the fixture's signed-in Firebase user. */
async function stubOvertime(page, { windows = [], weeks = [] } = {}) {
    await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
    await page.route('**/getMyOvertimeState', r => r.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: true, serverNow: NOW, windows }),
    }));
    await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: weeks, retained: [] }),
    }));
}

const openWindow = (over = {}) => ({ ...W, phase: 'INITIAL_OPEN', participant: { grade: 'CEA', rosterOrder: 2 }, submission: null, ...over });

/** The seven Sunday→Saturday dates, mirroring the server's `weekDates`. */
const weekDates = (weekStart) => {
    const [y, m, d] = weekStart.split('-').map(Number);
    return Array.from({ length: 7 }, (_, i) =>
        new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
};

const sixWeeks = () => [
    { ...W, weekEnding: '2026-08-22', exists: false, state: 'missed', canCreate: false },
    { ...W, weekEnding: '2026-08-29', exists: false, state: 'not-created-initial-passed', canCreate: true },
    { ...W, exists: true, state: 'created', canCreate: false, expected: 1, received: 0, noResponse: 1 },
    { ...W, weekEnding: '2026-09-12', exists: false, state: 'not-created', canCreate: true },
    { ...W, weekEnding: '2026-09-19', exists: false, state: 'not-created', canCreate: true },
    { ...W, weekEnding: '2026-09-26', exists: false, state: 'not-created', canCreate: true },
];

test.describe('member surface', () => {
    test('an open week renders all seven days, unanswered', async ({ page }) => {
        // The page BOOTING at all is half of what this asserts. The coordinator must establish the
        // Firebase session and resolve `sessionReady` itself — nothing else does — and when it did
        // not, the shell rendered and the card stayed permanently empty with no error anywhere.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        await expect(page.locator('.ot-day--answered')).toHaveCount(0);
        await expect(page.locator('.ot-submit')).toContainText('7 days still to answer');
    });

    test('a roster the device\'s CACHE answered is not shown as confirmed (whole-app review, Nov 2026)', async ({ page }) => {
        // With the persistent cache on, Firestore answers an unreachable server from the device —
        // possibly with nothing for this week. Read as the server's answer, the form offered
        // "before/after" times from the base roster as though it were confirmed.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), docsFromCache: true }; });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        await expect(page.locator('.ot-roster-warning')).toContainText("Couldn't confirm your current MYB roster");
    });

    test('the page reports the `ready` milestone, and it lands after the form does', async ({ page }) => {
        // The App Speed card's "Usable" column reads a `myb-page-ready` performance mark, and this
        // page had none — so it showed an em-dash where every other page shows a bar, and its two
        // remaining metrics were both measuring the LOADING PLACEHOLDER. `fcp` paints the shell and
        // `domReady` fires while `getMyOvertimeState` is still in flight; neither can see the form.
        //
        // The ordering assertion is the substance. A mark placed anywhere in `init()` would satisfy
        // "the mark exists" while measuring exactly the thing that was wrong before — so this pins
        // that it is written AFTER DOMContentLoaded, which is the only way it can be describing
        // content rather than scripts.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        // Polled: the mark is stamped after the frame that shows the form (perf-reporter.js), so it
        // can land a moment after the form is in the DOM.
        await expect.poll(() => page.evaluate(() => performance.getEntriesByName('myb-page-ready').length),
            { message: 'no mark means the App Speed card prints "—" for this page' }).toBeGreaterThan(0);
        const t = await page.evaluate(() => ({
            ready: performance.getEntriesByName('myb-page-ready')[0]?.startTime ?? null,
            dcl:   performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd ?? null,
        }));
        expect(t.ready).toBeGreaterThan(t.dcl);
    });

    test('the form names BOTH deadlines, and leads with the one still to come', async ({ page }) => {
        // Until v20.86 the only date on the page was the FINAL one, so a member reading it would
        // reasonably conclude they had until then. They do, technically — a submission at the final
        // deadline is accepted — but it arrives after the week has been planned, which is the whole
        // distinction the two deadlines exist to draw. An answer that is accepted and too late to
        // be used is the worst outcome this feature can produce: everyone believes it worked.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        const meta = page.locator('.ot-form-dates');
        await expect(meta).toContainText('Answers due');
        await expect(meta).toContainText('18 Aug');       // the initial deadline
        await expect(meta).toContainText('25 Aug');       // the final one, still stated
        // One emphasised date, and it is the live one — printing both flat would leave the member
        // working out which applies today, which is the job this is meant to be doing for them.
        await expect(page.locator('.ot-form-when--lead')).toHaveCount(1);
        await expect(page.locator('.ot-form-when--lead')).toContainText('18 Aug');

        // EACH DATE IS A NAMED VALUE, not a sentence (v23.83 — reported from a phone as "where is
        // the clarity"). The label and the date are separate elements, so the hierarchy survives
        // being read at a glance; when both were sentences in one grey stack, the only thing
        // separating the live deadline from its partner was font-weight, and that is what failed.
        const lead = page.locator('.ot-form-when--lead');
        await expect(lead.locator('.ot-form-when-label')).toHaveText('Answers due');
        await expect(lead.locator('.ot-form-when-value')).toHaveText(/18 Aug/);
        // And the emphasis is real, not merely declared: the live date is drawn larger than the
        // one beside it. Measured, because a weight or colour change alone is what this replaces.
        const sizes = await page.locator('.ot-form-when-value').evaluateAll(els =>
            els.map(e => parseFloat(getComputedStyle(e).fontSize)));
        expect(sizes.length, 'both dates are on screen').toBe(2);
        expect(sizes[0], 'the live deadline is the larger of the two').toBeGreaterThan(sizes[1]);

        // THE WEEK IS AN OBJECT, AND IT WEARS ITS STATE (v23.84). The head sits in a band that
        // carries the horizon's row-card recipe — a coloured left edge — and a chip that names
        // the same state, so colour is never the only carrier. Asserted on the COMPUTED edge, not
        // the class: a class can be present and out-specified.
        const band = page.locator('.ot-week-band');
        await expect(band).toHaveCount(1);
        await expect(band.locator('.ot-phase-chip')).toHaveText('Open');
        const edge = await band.evaluate(el => {
            const cs = getComputedStyle(el);
            return { width: cs.borderLeftWidth, color: cs.borderLeftColor, top: cs.borderTopColor };
        });
        expect(edge.width, 'the band carries the horizon\'s 4px state edge').toBe('4px');
        // THE EDGE IS THE APP'S GREEN, MEASURED AGAINST ITSELF. The first draft compared it to the
        // page's navy and called anything else "a state colour" — so a neutral grey edge passed,
        // which the mutation tool showed on the first run. A state colour has to be tied to a token
        // the page renders elsewhere: the chosen "yes" option wears `--success-green` as its fill,
        // so choose one and compare. Same token, same computed string; swap the edge to a neutral
        // and they part.
        await page.locator('.ot-day').first().locator('.ot-mode--yes').first().click();
        const yesFill = await page.locator('.ot-mode--yes[aria-checked="true"]').first()
            .evaluate(el => getComputedStyle(el).backgroundColor);
        expect(edge.color, 'the open week\'s edge is the same green a chosen option wears').toBe(yesFill);
        expect(edge.color, 'and not the band\'s own neutral border').not.toBe(edge.top);
        // The ordinary open state no longer prints its sentence — the chip and the named
        // deadline say it. The FINAL_OPEN warning still does (asserted where that phase renders).
        await expect(page.locator('.ot-form-phase')).toHaveCount(0);

        // THE PAGE LEADS WITH WHO, LIKE ADMIN. The identity bar sits on the canvas ABOVE the card,
        // not inside it — the placement the owner accepted on admin and rejected inside a card.
        const barBox  = await page.locator('#otMineIdentity').boundingBox();
        const cardBox = await page.locator('#otMineCard').boundingBox();
        expect(barBox.y + barBox.height, 'the identity bar is above the card').toBeLessThanOrEqual(cardBox.y + 1);
        // And the beta strip is gone (owner, 15 Sep 2026: everyone on the beta knows).
        await expect(page.locator('.ot-beta')).toHaveCount(0);
    });

    test('a submitted form carries a standing receipt, not just green rows', async ({ page }) => {
        // Green day rows say what each ANSWER is; they do not say the form was ever accepted. The
        // line that did say so lived in the transient feedback and never survived a reload, so the
        // strongest evidence on screen was an inference from seven colours.
        await seedSession(page, 'G. Miller');
        const days = Object.fromEntries(weekDates(W.weekStart).map(d => [d, { mode: 'unavailable' }]));
        await stubOvertime(page, { windows: [openWindow({ submission: {
            currentRevision: 1, days, updatedAt: Date.parse('2026-08-16T08:42:00Z') } })] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-receipt')).toContainText('Submitted');
        await expect(page.locator('.ot-form-receipt')).toContainText('16 Aug');
    });

    test('an unsubmitted form carries no receipt at all', async ({ page }) => {
        // The teeth on the one above: a receipt that renders unconditionally would satisfy it and
        // tell every member their blank form had been submitted.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await expect(page.locator('.ot-form-receipt')).toHaveCount(0);
    });

    test('the form it lands on is the soonest one still to DO, not the soonest full stop', async ({ page }) => {
        // The response-rate defect: sorting on deadline alone lands a member on a form they have
        // already dealt with whenever the nearest deadline belongs to a completed week. The page is
        // answering "what do I need to do?", and a green screen is not an answer to it.
        await seedSession(page, 'G. Miller');
        const days = Object.fromEntries(weekDates(W.weekStart).map(d => [d, { mode: 'unavailable' }]));
        const doneSoon = { ...openWindow(), weekEnding: '2026-09-05',
            finalDeadlineAt: Date.parse('2026-08-25T11:00:00Z'),
            submission: { currentRevision: 1, days, updatedAt: NOW } };
        const todoLater = { ...openWindow(), weekEnding: '2026-09-12', weekStart: '2026-09-06',
            finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') };
        await stubOvertime(page, { windows: [doneSoon, todoLater] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('12 September 2026');
        // The completed week is not hidden — it is listed, which is where a finished thing belongs.
        await expect(page.locator('.ot-week-row')).toContainText('5 September 2026');
    });

    test('and with every open form submitted it lands on the soonest, with no nudge', async ({ page }) => {
        // The fallback has to be a real form rather than an empty state: an all-submitted member
        // still has something to look at, and might still amend it.
        await seedSession(page, 'G. Miller');
        const days = Object.fromEntries(weekDates(W.weekStart).map(d => [d, { mode: 'unavailable' }]));
        const sub = { currentRevision: 1, days, updatedAt: NOW };
        await stubOvertime(page, { windows: [
            { ...openWindow(), submission: sub },
            { ...openWindow(), weekEnding: '2026-09-12', weekStart: '2026-09-06',
                finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z'), submission: sub },
        ] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        await expect(page.locator('.ot-outstanding'), 'nothing outstanding, so nothing to say')
            .toHaveCount(0);
    });

    test('after submitting, a member with another form outstanding is told once', async ({ page }) => {
        // The nudge is a POST-SUBMIT state by construction: the page leads with an unanswered form,
        // so while anything is outstanding the member is already looking at it and has nothing to
        // be pointed at. It becomes true the moment they finish one — which is exactly the moment
        // they would otherwise close the page believing they were done.
        await seedSession(page, 'G. Miller');
        const w2 = { ...openWindow(), weekEnding: '2026-09-12', weekStart: '2026-09-06',
            finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') };
        await stubOvertime(page, { windows: [openWindow(), w2] });
        await page.route('**/submitOvertimeAvailability', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, revision: 1, created: true, phase: 'INITIAL_OPEN', serverNow: NOW }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        // Nothing yet — they are ON the outstanding work, so there is nothing to point at.
        await expect(page.locator('.ot-outstanding')).toHaveCount(0);
        for (let i = 0; i < 7; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('submitted');
        await expect(page.locator('.ot-outstanding')).toContainText('1 other form still needs a response');
        // The confirmation the member is reading must survive the list repaint — re-rendering the
        // form to update a note about a DIFFERENT week would take away the thing they came for.
        await expect(page.locator('.ot-feedback')).toContainText('submitted');
    });

    test('several open weeks still land IN a form — the soonest-closing one', async ({ page }) => {
        // The regression automatic creation introduced. Filling the six-week horizon leaves FOUR or
        // FIVE windows open at once, permanently — so the old "one open week opens directly, several
        // get a list" rule meant every member, every visit, tapped through an index before reaching
        // anything they could fill in. The list was written for a case that stopped existing.
        await seedSession(page, 'G. Miller');
        const soonest = { ...openWindow(), weekEnding: '2026-09-05', finalDeadlineAt: Date.parse('2026-08-25T11:00:00Z') };
        const later   = { ...openWindow(), weekEnding: '2026-09-12', finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') };
        const latest  = { ...openWindow(), weekEnding: '2026-09-19', finalDeadlineAt: Date.parse('2026-09-08T11:00:00Z') };
        // Deliberately NOT in deadline order, so passing requires actually sorting rather than
        // taking the first element and happening to be right.
        await stubOvertime(page, { windows: [latest, soonest, later] });
        await page.goto('/overtime.html');

        await expect(page.locator('.ot-day')).toHaveCount(7);
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        // The others are reachable, listed under the form rather than in front of it.
        await expect(page.locator('.ot-history-title')).toContainText('Other open weeks');
        await expect(page.locator('.ot-week-row')).toHaveCount(2);
    });

    test('answering a day marks it, and the button counts down', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }).click();
        await expect(page.locator('.ot-day--answered')).toHaveCount(1);
        await expect(page.locator('.ot-submit')).toContainText('6 days still to answer');
    });

    test('the chosen option LOOKS chosen — measured, not inferred from the markup', async ({ page }) => {
        // The defect this exists for shipped silently. The mode buttons became a radio group at
        // v20.61 (`aria-checked`) while the CSS kept styling `[aria-pressed="true"]`, so for several
        // releases pressing an option changed nothing visible: seven identical white rectangles, one
        // of which was your answer. Every behavioural assertion above still passed — the attribute
        // was correct, the answer was stored, the day was marked. Only the pixels were wrong.
        //
        // So this asserts the OUTCOME of the cascade rather than any selector, which is the only
        // form that survives the next reason it might break (a renamed attribute, a lost rule, a
        // specificity fight). Same reasoning as the 16px focusable-field sweep in pages.spec.js.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');

        const day = page.locator('.ot-day').first();
        const chosen = day.getByRole('radio', { name: 'All day' });
        const other  = day.getByRole('radio', { name: 'Not available' });
        const fill = (loc) => loc.evaluate(el => getComputedStyle(el).backgroundColor);

        const before = await fill(chosen);
        await chosen.click();
        const after = await fill(chosen);
        expect(after, 'choosing an option must change how it looks').not.toBe(before);
        expect(after, 'the chosen option must be FILLED, not left transparent').not.toBe('rgba(0, 0, 0, 0)');
        expect(await fill(other), 'the unchosen options must not follow it').toBe(before);

        // And the other tone, because "available" and "not available" are the two answers a member
        // gives — a rule that only landed on one of them would still pass everything above.
        await other.click();
        const otherFill = await fill(other);
        expect(otherFill).not.toBe(before);
        expect(otherFill, 'the two tones must be distinguishable from each other').not.toBe(after);
    });

    test('a day states its roster with the app-wide shift badge, not prose', async ({ page }) => {
        // The one place this page says what somebody is already doing that day. Everywhere else in
        // the app that fact is a `.shift-badge` chip, and the member reads those on the calendar
        // every week — describing it in grey text here made the same fact look like a different one.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day .ot-day-roster .shift-badge')).toHaveCount(7);
    });

    test('a rostered Sunday can ask to be taken off — and a rest day cannot', async ({ page }) => {
        // THE WIRING, not the predicate. `overtime-sunday-release.test.mjs` proves which days
        // qualify; only a browser can prove the control is actually rendered on the right one, from
        // the roster the page really resolved. The week starts on Sunday 30 Aug 2026, so the first
        // card is the one under test — and the member is chosen from the ROSTER rather than written
        // down here, so a pattern edit turns this test red instead of leaving it asserting nothing.
        // A page must be loaded before `import()` has a base URL to resolve against.
        await page.goto('/overtime.html');
        const pick = await page.evaluate(async () => {
            const { teamMembers, getBaseShift, parseISODate } = await import('/roster-data.js');
            const { isRestShift } = await import('/override-utils.js');
            const sun = '2026-08-30';
            const works = teamMembers.find(m => !m.hidden && !m.managerOnly
                && !isRestShift(getBaseShift(m, parseISODate(sun))));
            return works ? works.name : null;
        });
        expect(pick, 'no visible member is rostered on Sun 30 Aug 2026').not.toBeNull();

        await seedSession(page, /** @type {string} */ (pick));
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);

        const sunday = page.locator('.ot-day[data-day="2026-08-30"]');
        const ask = sunday.locator('.ot-release-box');
        await expect(ask, 'a Sunday they are rostered to work offers it').toHaveCount(1);

        // Exactly one day in the week may offer it — it is a Sunday question, and there is only one.
        await expect(page.locator('.ot-release-box'), 'only the Sunday asks').toHaveCount(1);

        // It needs NO availability answer first, unlike the willingness tick: a member unavailable
        // all week is exactly who may need taking off a Sunday duty.
        await expect(sunday.locator('.ot-longday-box'), 'the willingness tick waits for an answer')
            .toHaveCount(0);
        await ask.check();
        await expect(sunday.locator('.ot-release-said'))
            .toContainText('the roster team will decide');
        // And it must never read as granted — the promise the wording makes is the whole feature.
        await expect(sunday).not.toContainText('approved');
        await expect(sunday).not.toContainText('granted');
    });

    test('the Sunday request answers nothing, and nothing answered can remove it (v23.87)', async ({ page }) => {
        // THE WIRING of overtime-answer.js, in a browser. An external review of v23.85 found the two
        // defects this pins: ticking the request wrote `{ mode: 'unavailable' }` under an unanswered
        // Sunday — so the completeness count dropped to six and a clerk could read a "Not available"
        // the member never gave — and choosing a mode (or the bulk fill) rebuilt the answer without
        // the request. The unit tests prove the transitions; only the page can prove the form calls
        // them, and reads the result back into the Submit button and the row.
        await page.goto('/overtime.html');
        const pick = await page.evaluate(async () => {
            const { teamMembers, getBaseShift, parseISODate } = await import('/roster-data.js');
            const { isRestShift } = await import('/override-utils.js');
            const sun = '2026-08-30';
            const works = teamMembers.find(m => !m.hidden && !m.managerOnly
                && !isRestShift(getBaseShift(m, parseISODate(sun))));
            return works ? works.name : null;
        });
        expect(pick, 'no visible member is rostered on Sun 30 Aug 2026').not.toBeNull();
        await seedSession(page, /** @type {string} */ (pick));
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        const submit = page.locator('.ot-submit');
        const sunday = page.locator('.ot-day[data-day="2026-08-30"]');
        const ask = sunday.locator('.ot-release-box');
        const chosen = sunday.locator('.ot-mode[aria-checked="true"]');
        await expect(submit).toContainText('7 days still to answer');

        // 1. ASKING IS NOT ANSWERING. The count stays at seven and no option is selected.
        await ask.check();
        await expect(sunday.locator('.ot-release-said')).toBeVisible();
        await expect(submit, 'the Sunday is still to answer').toContainText('7 days still to answer');
        await expect(chosen, 'no availability option was chosen for the member').toHaveCount(0);
        await expect(sunday, 'and the row does not read as answered').not.toHaveClass(/ot-day--answered/);

        // 2. CHOOSING A MODE KEEPS THE REQUEST.
        await sunday.locator('.ot-mode[data-mode="all_day"]').click();
        await expect(sunday.locator('.ot-mode[data-mode="all_day"]')).toHaveAttribute('aria-checked', 'true');
        await expect(submit).toContainText('6 days still to answer');
        await expect(ask, 'the request survived the mode press').toBeChecked();

        // 3. THE BULK FILL IS A MODE CHANGE ON EVERY DAY — SAME RULE.
        await page.locator('.ot-bulk-unavailable').click();
        await page.getByRole('button', { name: 'Fill all seven days' }).click();
        await expect(page.locator('.ot-day--answered')).toHaveCount(7);
        await expect(sunday.locator('.ot-mode[data-mode="unavailable"]')).toHaveAttribute('aria-checked', 'true');
        await expect(ask, 'the request survived the bulk fill').toBeChecked();

        // 4. UNTICKING REMOVES ONLY THE REQUEST. The Sunday's answer is untouched.
        await ask.uncheck();
        await expect(ask).not.toBeChecked();
        await expect(sunday.locator('.ot-release-said')).toHaveCount(0);
        await expect(sunday.locator('.ot-mode[data-mode="unavailable"]')).toHaveAttribute('aria-checked', 'true');
        await expect(page.locator('.ot-day--answered')).toHaveCount(7);

        // 5. AND A REQUEST TICKED THEN UNTICKED ON AN UNANSWERED DAY LEAVES IT EXACTLY UNANSWERED —
        //    not answered "Not available". Fresh page, so nothing above leaks in.
        await page.goto('/overtime.html');
        await ask.check();
        await ask.uncheck();
        await expect(submit).toContainText('7 days still to answer');
        await expect(chosen).toHaveCount(0);
    });

    test('a saved answer keeps the time it was SAVED with when the shift later moves', async ({ page }) => {
        // The stored schema keeps concrete clock times precisely so a roster change cannot re-point
        // a declaration — and the button label was undoing that, because it was always built from
        // the CURRENT shift. A member who answered "After 15:00" and whose shift was afterwards
        // moved to 12:00–20:00 came back to a form showing "After 20:00", selected, while the
        // reviewer's screen read the same record as "Available after 15:00". Two people looking at
        // one answer and seeing different times, with nothing anywhere to say so.
        await seedSession(page, 'G. Miller');
        const dates = weekDates(W.weekStart);
        // What the roster says NOW.
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), docs: rows };
        }, dates.map(d => ({ id: `G. Miller|${d}`, memberName: 'G. Miller', date: d,
            type: 'shift', value: '12:00-20:00', note: '', source: 'manual' })));
        // What the member said EARLIER, when the shift finished at 15:00.
        const days = Object.fromEntries(dates.map(d => [d, { mode: 'after', from: '15:00' }]));
        await stubOvertime(page, { windows: [openWindow({ submission: { currentRevision: 1, days } })] });
        await page.goto('/overtime.html');

        const day = page.locator('.ot-day').first();
        await expect(day.locator('[role="radio"][aria-checked="true"]')).toHaveText('After 15:00');
        // The UNSELECTED options still offer the current roster, because that is what pressing one
        // would store. The two are different questions and each now gets its own answer.
        await expect(day.getByRole('radio', { name: 'Before 12:00' })).toBeVisible();
        // And the member is TOLD, rather than left to spot a two-digit difference.
        await expect(day.locator('.ot-day-stale')).toContainText('Your shift has changed');
        await expect(day.locator('.ot-day-stale')).toContainText('Available after 15:00');

        // …and offered the way to the shift as it is now (overtime-ui-18): re-pressing "After 15:00"
        // keeps the saved answer, so "After 20:00" was reachable only by choosing something else
        // first. The answer pills' own size, measured at a phone's width, where that is 44px.
        await page.setViewportSize({ width: 390, height: 844 });
        const offer = day.getByRole('button', { name: 'Change it to after 20:00' });
        const height = (await offer.boundingBox())?.height ?? 0;
        expect(height).toBeGreaterThanOrEqual(44);
        expect(height).toBe((await day.getByRole('radio').first().boundingBox())?.height);
        await offer.click();
        await expect(day.locator('[role="radio"][aria-checked="true"]')).toHaveText('After 20:00');
        await expect(day.locator('.ot-day-stale')).toHaveCount(0);
        await expect(page.locator('.ot-day').nth(1).locator('.ot-day-stale'), 'one day at a time').toHaveCount(1);
    });

    test('one answer is not a reading of the whole week to a screen reader (overtime-ui-13)', async ({ page }) => {
        // The card was one polite live region holding the form, and every press rebuilds all seven
        // days — measured: 15 nodes, the whole week's text, queued after a single answer, with every
        // "Your shift has changed" note (each a role="status" of its own) re-inserted alongside.
        await seedSession(page, 'G. Miller');
        const dates = weekDates(W.weekStart);
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), docs: rows };
        }, dates.map(d => ({ id: `G. Miller|${d}`, memberName: 'G. Miller', date: d,
            type: 'shift', value: '12:00-20:00', note: '', source: 'manual' })));
        const days = Object.fromEntries(dates.map(d => [d, { mode: 'after', from: '15:00' }]));
        days[dates[0]] = { ...days[dates[0]], releaseRequested: true };   // a Sunday request, and its note
        await stubOvertime(page, { windows: [openWindow({ submission: { currentRevision: 1, days } })] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day-stale')).toHaveCount(7);
        await expect(page.locator('.ot-release-said')).toHaveCount(1);
        await page.evaluate(() => {
            const w = /** @type {any} */ (window);
            w.__heard = [];
            const ROLE_LIVE = /** @type {Record<string, string>} */ ({ status: 'polite', alert: 'assertive', log: 'polite' });
            const liveRoot = (/** @type {Node} */ n) => {
                for (let e = n.nodeType === 1 ? /** @type {Element} */ (n) : n.parentElement; e; e = e.parentElement) {
                    const live = e.getAttribute('aria-live') || ROLE_LIVE[e.getAttribute('role') || ''];
                    if (live) return live === 'off' ? null : e;
                }
                return null;
            };
            const say = (/** @type {Element} */ root, /** @type {Node} */ n) => {
                if ((n.textContent || '').trim()) w.__heard.push(`${root.id || root.className}: ${(n.textContent || '').trim().slice(0, 60)}`);
            };
            new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) {
                const root = liveRoot(n);
                if (root) { say(root, n); continue; }
                // …and a live region arriving INSIDE what was added: each is announced in its own right.
                if (n.nodeType === 1) {
                    for (const r of /** @type {Element} */ (n).querySelectorAll('[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"], [role="log"]')) say(r, r);
                }
            } }).observe(document.body, { childList: true, subtree: true });
        });
        const third = page.locator('.ot-day').nth(3);
        await third.getByRole('radio', { name: 'Not available' }).click();
        await expect(third.locator('[role="radio"][aria-checked="true"]')).toHaveText('Not available');
        expect(await page.evaluate(() => /** @type {any} */ (window).__heard), 'handed to a screen reader by one answer')
            .toEqual([]);
        // The Sunday's note is still READ: as its tick's description, whenever the keyboard is on it.
        await expect(page.locator('.ot-release-box')).toHaveAccessibleDescription(/the roster team will decide/);
    });

    test('a form that cannot load says so to a screen reader, now the card is not a live region (overtime-ui-13)', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        await page.route('**/getMyOvertimeState', (/** @type {any} */ r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }));
        await page.route('**/getOvertimeManagerOverview', (/** @type {any} */ r) => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent [role="alert"]')).toContainText("Couldn't load overtime availability");
    });

    test('opening another week runs the open routine ONCE, not once per list on the page', async ({ page }) => {
        // `wireWeekButtons` searched the whole card and was called twice — once for the open weeks,
        // once for the closed ones — so the second call re-wired the first list. One tap then ran
        // the whole routine twice: two roster reads, two full form renders, the first landing in a
        // node the second had already detached. Both runs produced identical markup, so no
        // assertion about the DOM could see it; the collection-read count is the observable.
        await seedSession(page, 'G. Miller');
        const other  = openWindow({ weekEnding: '2026-09-12', weekStart: '2026-09-06',
            finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') });
        const closed = openWindow({ weekEnding: '2026-08-22', weekStart: '2026-08-16', phase: 'CLOSED',
            submission: { currentRevision: 1, days: Object.fromEntries(
                weekDates('2026-08-16').map(d => [d, { mode: 'all_day' }])) } });
        await stubOvertime(page, { windows: [openWindow(), other, closed] });
        await page.goto('/overtime.html');
        // Both lists must actually be on the page, or this passes by not exercising the bug.
        await expect(page.locator('.ot-history-title')).toHaveCount(2);

        const reads = () => page.evaluate(() => (window.__E2E || {}).docReads || 0);
        const before = await reads();
        await page.locator('[data-openweek="2026-09-12"]').click();
        await expect(page.locator('.ot-form-week')).toContainText('12 September 2026');
        expect(await reads() - before, 'one tap, one roster read').toBe(1);
    });

    test('the submit bar is pinned on screen from the top of the form (v21.47)', async ({ page }) => {
        // The seven-day form is ~12 phone screens; the bar carries "N days still to answer" and the
        // refusal that jumps to the first unanswered day, so off-screen it is neither progress nor a
        // shortcut. The regression this pins is INVISIBLE to every other test: `position: sticky`
        // inside an `overflow: hidden` ancestor silently lays out inline — nothing errors, the page
        // just quietly returns to needing twelve screens of scrolling to find Submit. That is why
        // the card's clip is `overflow: clip`, and why this asserts geometry rather than CSS text.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        await page.evaluate(() => window.scrollTo(0, 0));
        const m = await page.evaluate(() => ({
            barBottom: Math.round(document.querySelector('.ot-submit-bar').getBoundingClientRect().bottom),
            day1Visible: document.querySelector('.ot-day').getBoundingClientRect().top < innerHeight,
            vh: innerHeight,
        }));
        expect(m.day1Visible, 'the fixture must have the top of the form on screen').toBe(true);
        expect(m.barBottom, 'the bar is pinned to the viewport, not twelve screens away').toBeLessThanOrEqual(m.vh);
    });

    test('submitting an incomplete form refuses and names the day, rather than sitting disabled', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-submit')).toBeEnabled();
        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('Answer Sun 30 Aug');
    });

    test('a closed week is read-only — no mode buttons, no submit', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow({
            phase: 'CLOSED',
            submission: { currentRevision: 1, days: Object.fromEntries(
                ['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05']
                    .map(d => [d, { mode: 'all_day' }])) },
        })] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        await expect(page.locator('.ot-mode')).toHaveCount(0);
        await expect(page.locator('.ot-submit')).toHaveCount(0);
        await expect(page.locator('.ot-closed-note')).toContainText('Final availability recorded');
    });

    test('no open forms is a distinct state from a load failure', async ({ page }) => {
        // One empty screen doing duty for both is the commonest way a page lies about itself, and
        // "nothing open" is the state most members meet most weeks.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [] });
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('No overtime availability forms are open');
    });

    test('a failed load says so, and offers a retry', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        await page.route('**/getMyOvertimeState', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText("Couldn't load overtime availability");
        // The retry must be on the panel the member is LOOKING at. A reviewer whose own load fails
        // must not be silently switched to the workspace tab, which would replace the error with a
        // different card and read as the page ignoring them.
        await expect(page.locator('#otMineContent .ot-retry')).toBeVisible();
    });
});

    test('the all-week shortcut FILLS seven days and submits nothing (v22.05)', async ({ page }) => {
        // A pre-fill, never a submission: the confirm names the contract, the seven rows fill, and
        // the ONLY thing that may reach the server is the member's own later Submit press.
        let submitCalls = 0;
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.route('**/submitOvertimeAvailability', r => {
            submitCalls++;
            r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
        });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-submit')).toContainText('7 days still to answer');
        await page.locator('.ot-bulk-unavailable').click();
        // The app-styled confirm (overlay.js confirmDialog) — cancel first: nothing may change.
        await page.getByRole('button', { name: 'Cancel' }).click();
        await expect(page.locator('.ot-submit')).toContainText('7 days still to answer');
        await page.locator('.ot-bulk-unavailable').click();
        await page.getByRole('button', { name: 'Fill all seven days' }).click();
        await expect(page.locator('.ot-day--answered')).toHaveCount(7);
        await expect(page.locator('.ot-submit')).toContainText('Submit availability');
        await expect(page.locator('.ot-feedback')).toContainText('press Submit');
        expect(submitCalls, 'the shortcut must never submit by itself').toBe(0);
    });

test.describe('manager surface', () => {
    test('the planning horizon lists weeks that DO NOT EXIST', async ({ page }) => {
        // The single most important behaviour on this page. A list built from Firestore documents
        // can only show what exists; a week nobody created is the failure worth seeing.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-week-row')).toHaveCount(6);
        await expect(page.locator('#otHorizonContent')).toContainText('no form was opened, so nobody was asked');
        await expect(page.locator('#otHorizonChip')).toContainText('5 without a form');
    });

    test('reminder audit + copy summary: the workspace states the send and copies three named sections (v22.05)', async ({ page, browserName }) => {
        // 'clipboard-read'/'clipboard-write' are CHROMIUM permission names — WebKit throws
        // "Unknown permission" on the grant (this failed webkit CI, v22.09) and instead allows a
        // write on user activation, which the real click below provides. So every engine drives
        // the write path and asserts the visible "✓ Copied" receipt (the failure path renders a
        // different message, so this has teeth); only Chromium can additionally READ the
        // clipboard back to pin the summary's shape.
        if (browserName === 'chromium') {
            await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
        }
        await seedSession(page, 'H. Croft');
        const weeks = sixWeeks();
        const created = weeks.find(w => w.exists);
        // The stamp and what the send reached, as the overview carries them since overtime-core-4 — a
        // stamp alone now reads "attempted", because it is claimed before the send.
        Object.assign(created, { reminderSentAt: NOW - 3 * 3600e3, reminderOutstanding: 1, reminderAccepted: 1 });
        await stubOvertime(page, { weeks });
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekCard')).toBeVisible();
        await expect(page.locator('.ot-reminder-line')).toContainText('Reminder to non-responders sent');
        await page.locator('.ot-copy-btn').click();
        await expect(page.locator('.ot-copy-status')).toContainText('Copied');
        if (browserName === 'chromium') {
            const text = await page.evaluate(() => navigator.clipboard.readText());
            expect(text).toContain('Overtime availability — Week ending');
            // The three sections are named even with nobody in them — absence must never read as all-clear.
            expect(text).toContain('Available: ');
            expect(text).toContain('Not available: ');
            expect(text).toContain('No response: ');
        }
    });

    test('a missed week offers no Create; a recoverable one does', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.goto('/overtime.html');
        const missed = page.locator('.ot-week-row').first();
        await expect(missed).toContainText('Missed');
        // Since automatic creation, a week that has no form yet is not a job waiting for the
        // reviewer — it opens overnight. The row must say that rather than demand a press.
        await expect(page.locator('#otHorizonContent')).toContainText('Opens automatically overnight');
        await expect(missed.getByRole('button')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Open now' })).toHaveCount(4);
    });

    test('the panels are tabpanels, and Tab stops, only while the strip is there to name them (desktop audit, Nov 2026)', async ({ page }) => {
        // With the strip hidden, the form's panel stayed a `tabpanel` named by a tab nobody could see, and a Tab stop that
        // led nowhere. A reviewer whose own form FAILS gets the strip, so the error stays reachable; "Try again" bringing
        // back nothing of their own takes it away — and must take the roles and the stops with it.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { windows: [], weeks: sixWeeks() });
        let failMine = true;
        await page.route('**/getMyOvertimeState', r => (failMine
            ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' })
            : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) })));
        await page.goto('/overtime.html');
        await expect(page.locator('#otTabs')).toBeVisible();
        for (const [panel, tab] of [['#otMinePanel', 'otTabMine'], ['#otAllPanel', 'otTabAll']]) {
            await expect(page.locator(panel), `${panel} is the strip's panel`).toHaveAttribute('role', 'tabpanel');
            await expect(page.locator(panel)).toHaveAttribute('aria-labelledby', tab);
            await expect(page.locator(panel)).toHaveAttribute('tabindex', '0');
        }
        failMine = false;
        await page.locator('#otMineContent .ot-retry').click();
        await expect(page.locator('#otTabs')).toBeHidden();
        await expect(page.locator('#otHorizonContent')).toBeVisible();
        for (const panel of ['#otMinePanel', '#otAllPanel']) {
            await expect(page.locator(panel), `${panel} kept the strip's role with no strip`).not.toHaveAttribute('role');
            await expect(page.locator(panel), `${panel} kept a Tab stop with no strip`).not.toHaveAttribute('tabindex');
            await expect(page.locator(panel)).not.toHaveAttribute('aria-labelledby');
        }
    });

    test('a manager gets no personal form, and no tab strip offering one', async ({ page }) => {
        // `getMyOvertimeState` correctly returns [] for a reviewer who is not a participant. The
        // tab strip must not appear, or it would lead somewhere that says "nothing open for you".
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { windows: [], weeks: sixWeeks() });
        await page.goto('/overtime.html');
        await expect(page.locator('#otTabs')).toBeHidden();
        await expect(page.locator('#otHorizonContent')).toBeVisible();
    });

    test('the reviewer still reaches the workspace when THEIR OWN form fails to load', async ({ page }) => {
        // The regression this exists for (v21.94). `loadEverything` used to skip `showPanel('all')`
        // whenever the member-side read had failed, on the reasoning that switching away hides the
        // error the member is looking at. A reviewer during the restricted beta HAS no member
        // surface — so one transient failure of `getMyOvertimeState`, an endpoint for a form they
        // do not have, left them with a single "Couldn't load" card and no route to anything:
        // `#otAllPanel` and `#otTabs` both start hidden, and `showPanel` is the only thing that
        // unhides the panel.
        //
        // The horizon had loaded perfectly the whole time. It is the one surface that shows a week
        // NOBODY CREATED, which is invisible everywhere else in the app, so losing it to an
        // unrelated failure is the worst outcome this page has.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { windows: [], weeks: sixWeeks() });
        // AFTER the stub, so this route wins: the member's own read fails, the reviewer's succeeds.
        await page.route('**/getMyOvertimeState',
            r => r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' }));
        await page.goto('/overtime.html');

        // The error keeps the screen it is on — a reviewer is not silently switched away from it.
        await expect(page.locator('#otMineContent')).toContainText("Couldn't load overtime availability");
        // …but the workspace is REACHABLE, which is the half that was missing: without the tab
        // strip this reviewer had no route to anything at all.
        await expect(page.locator('#otTabs')).toBeVisible();
        await page.getByRole('tab', { name: 'Everyone' }).click();
        await expect(page.locator('#otHorizonContent')).toBeVisible();
        await expect(page.locator('#otHorizonContent')).toContainText('Opens automatically overnight');
    });

    test('a preview arms the bar; a FAILED preview leaves it disarmed and says so', async ({ page }) => {
        // Two halves of one rule, in one test because either alone passes on the bug. The bar stays
        // on screen carrying the failure — and the button beside that failure used to stay enabled
        // while `pendingWeek` was null, so pressing it did nothing at all. A live-looking control
        // that silently refuses is the worst thing to hand somebody who has just been told
        // something went wrong.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        let fail = false;
        await page.route('**/createOvertimeWindow', r => (fail
            ? r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'invalid-week' }) })
            : r.fulfill({
                status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, dryRun: true, window: { ...W, expectedCount: 1 } }),
            })));
        await page.goto('/overtime.html');

        await page.getByRole('button', { name: 'Open now' }).first().click();
        await expect(page.locator('#otConfirmBar')).toBeVisible();
        await expect(page.locator('#otConfirmText')).toContainText('1 expected participant');
        await expect(page.locator('#otConfirmCreate')).toBeEnabled();

        fail = true;
        await page.getByRole('button', { name: 'Open now' }).nth(1).click();
        await expect(page.locator('#otConfirmText')).toContainText("Couldn't prepare that week");
        await expect(page.locator('#otConfirmCreate')).toBeDisabled();
    });

    test('a preview that lands after "Add" was pressed does not arm Create under the Add message', async ({ page }) => {
        // Whole-app review, Nov 2026. "Add N" is not one of the buttons a preview locks, so a reviewer
        // could press Open now on one week and Add on another while the first was still preparing.
        // The preview landed and armed Create; the Add message then replaced the question with
        // Create still live — one press from opening the first week under a sentence about another.
        await seedSession(page, 'H. Croft');
        const weeks = sixWeeks();
        weeks[2] = { ...weeks[2], canAdd: 1 };
        await stubOvertime(page, { weeks });
        /** @type {Record<string, () => void>} */
        const release = {};
        await page.route('**/createOvertimeWindow', async r => {
            const body = JSON.parse(r.request().postData() || '{}');
            await new Promise(res => { release[body.dryRun ? 'preview' : 'topup'] = res; });
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify(body.dryRun
                    ? { ok: true, dryRun: true, window: { ...W, expectedCount: 1 } }
                    : { ok: true, existed: true, added: ['T. Bibi'], window: W }) });
        });
        await page.goto('/overtime.html');

        await page.getByRole('button', { name: 'Open now' }).first().click();
        await expect.poll(() => !!release.preview).toBe(true);
        await page.getByRole('button', { name: 'Add 1' }).click();
        await expect.poll(() => !!release.topup).toBe(true);
        release.preview();
        await expect(page.getByRole('button', { name: 'Opening…' }), 'the preview has landed').toHaveCount(0);
        release.topup();
        await expect(page.locator('#otConfirmText')).toContainText('T. Bibi');
        await expect(page.locator('#otConfirmCreate'), 'nothing on screen asks to open a week').toBeDisabled();
    });

    test('the week being planned is already open — View switches week, it is not a gate', async ({ page }) => {
        // The same step removed from the member's side at v20.64, which should have been removed
        // from both surfaces at once: they are the same rows rendered by the same coordinator. A
        // reviewer arrived on a list and had to press View before seeing any availability at all.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.goto('/overtime.html');
        // The detail card is open on arrival, on the earliest week that HAS a form — not the first
        // row, which is a missed week with nothing to show.
        await expect(page.locator('#otWeekCard')).toBeVisible();
        await expect(page.locator('#otWeekHint')).toContainText('5 September 2026');
        // And the row it opened is marked as the one being shown.
        await expect(page.locator('[data-open="2026-09-05"]')).toHaveAttribute('aria-pressed', 'true');
    });

    test('it lands on the week being PLANNED, not the finished one at the top of the list', async ({ page }) => {
        // The realistic horizon, which the fixture above never produced: the daily scheduler means
        // every week that CAN exist does, and the first row is always the current week — whose final
        // deadline is eleven days behind it and whose roster is already published.
        //
        // So "the earliest week with a form" landed the reviewer on a finished week every single
        // visit, and they had to press View to reach the one they were actually planning: the exact
        // gate v20.67 set out to remove, still there, just less visible.
        await seedSession(page, 'H. Croft');
        const closedWeek = { ...W, weekEnding: '2026-08-15', weekStart: '2026-08-09',
            finalDeadlineAt: Date.parse('2026-08-04T11:00:00Z'), exists: true, state: 'created-closed',
            canCreate: false, expected: 4, received: 4, noResponse: 0 };
        const openWeek = { ...W, exists: true, state: 'created', canCreate: false,
            expected: 4, received: 3, noResponse: 1 };
        await stubOvertime(page, { weeks: [closedWeek, openWeek] });
        await page.goto('/overtime.html');

        await expect(page.locator('#otWeekHint')).toContainText('5 September 2026');
        await expect(page.locator('[data-open="2026-09-05"]')).toHaveAttribute('aria-pressed', 'true');
        // And the finished week says so rather than claiming to be open — both halves matter, since
        // a row reading "Form open" is what made landing on it look deliberate.
        await expect(page.locator('.ot-week-row').first()).toContainText('Form closed');
        await expect(page.locator('.ot-week-row').nth(1)).toContainText('Form open');
    });

    test('with every week closed it still opens the most recent, rather than nothing', async ({ page }) => {
        // The fallback. Only reachable when creation has fallen a long way behind, and a reviewer
        // looking at a closed week is better served than one looking at an empty card.
        await seedSession(page, 'H. Croft');
        const closed = (weekEnding) => ({ ...W, weekEnding, exists: true, state: 'created-closed',
            canCreate: false, expected: 1, received: 1, noResponse: 0 });
        await stubOvertime(page, { weeks: [closed('2026-08-15'), closed('2026-08-22')] });
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekHint')).toContainText('22 August 2026');
    });

    test('a week the schedule failed to open says so, and promotes its button', async ({ page }) => {
        // Two things only a browser can answer. The row must stop carrying the reassurance — the
        // unit suites pin the LABEL, but not that this row renders it — and the Open now button
        // must be the prominent control here, which is the exact inversion of every other
        // uncreated row. A recessive button under a red label reads as "nothing you can do".
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [
            { ...W, weekEnding: '2026-09-12', exists: false, state: 'not-created-overdue', canCreate: true },
            { ...W, weekEnding: '2026-09-19', exists: false, state: 'not-created', canCreate: true },
        ] });
        await page.goto('/overtime.html');
        const stuck = page.locator('.ot-week-row', { hasText: '12 September' });
        await expect(stuck).toContainText('Did not open overnight');
        await expect(stuck).not.toContainText('Opens automatically');
        await expect(stuck.locator('.ot-row-btn--primary')).toHaveText('Open now');
        // And the healthy row beside it keeps the quiet treatment, so the contrast is the signal.
        const fine = page.locator('.ot-week-row', { hasText: '19 September' });
        await expect(fine).toContainText('Opens automatically overnight');
        await expect(fine.locator('.ot-row-btn--primary')).toHaveCount(0);
    });

    test('with no week created at all, nothing is force-opened', async ({ page }) => {
        // Guard the guard: auto-opening must not invent a selection when there is none to make,
        // which would leave an empty card asserting a week that does not exist.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks().map(w => ({ ...w, exists: false, state: 'not-created' })) });
        await page.goto('/overtime.html');
        await expect(page.locator('#otHorizonContent')).toBeVisible();
        await expect(page.locator('#otWeekCard')).toBeHidden();
    });

    test('weeks that have already run are reachable, not just the six ahead', async ({ page }) => {
        // The server has always sent `retained` — every week still inside the 13-week retention —
        // and the page fetched it and threw it away. So a week became unreachable the moment its
        // Saturday passed, while the member's own screen promised their forms were kept for 13
        // weeks. "Who was available when we made that call?" had no answer, from data already
        // crossing the wire.
        await seedSession(page, 'H. Croft');
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }),
        }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({
                ok: true, serverNow: NOW, planningWeeks: sixWeeks(),
                retained: [
                    { ...W, weekEnding: '2026-08-08', finalDeadlineAt: Date.parse('2026-07-28T11:00:00Z') },
                    { ...W, weekEnding: '2026-08-01', finalDeadlineAt: Date.parse('2026-07-21T11:00:00Z') },
                    // Already in the horizon — it must not be listed twice.
                    { ...W },
                ],
            }),
        }));
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-history-title')).toContainText('Previous weeks');
        await expect(page.locator('.ot-week-row--past')).toHaveCount(2);
        await expect(page.locator('.ot-week-row--past').first()).toContainText('8 August 2026');
        // Reachable, not merely listed.
        await expect(page.locator('.ot-week-row--past').first().getByRole('button', { name: 'View' })).toBeVisible();
    });

    test('counts distinguish no response from unavailable', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.goto('/overtime.html');
        await expect(page.locator('#otHorizonContent')).toContainText('0 of 1 form received · 1 no response');
    });
});

test.describe('access and chrome', () => {
    test('an ordinary member sees no page content and no nav pill', async ({ page }) => {
        await seedSession(page, 'S. Silva');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        await expect(page.locator('.ot-day')).toHaveCount(0);
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toHaveCount(0);
    });

    test('the not-open screen still has a working logo and About (48-hour review)', async ({ page }) => {
        // That screen returned before anything wired the chrome, so the "Back to calendar" logo and
        // the drawer's About did nothing there.
        await seedSession(page, 'S. Silva');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        await page.locator('#navMenuBtn').click();
        await page.locator('#navPanelBrand').click();
        await expect(page.locator('#iconLightbox')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#iconLightbox')).toBeHidden();
        await page.locator('#appIcon').click();
        await expect(page).not.toHaveURL(/overtime\.html/);
    });

    test('…and so does the not-open screen an in-place sign-in lands on', async ({ page }) => {
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await signInThroughOverlay(page, 'S. Silva');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        await page.locator('#appIcon').click();
        await expect(page).not.toHaveURL(/overtime\.html/);
    });

    test('the not-open card keeps nothing that describes a form, on either way in (overtime-ui-14)', async ({ page }) => {
        // v25.06 tidied the PAUSED card; this one kept the hint, both caveats, and a ? and a chevron
        // that only start() wires — two controls that did nothing.
        const dead = ['#otMineCard .hint', '#otMineCard .btn-card-tips', '#otMineChevron', '.ot-explainer', '.ot-privacy'];
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await signInThroughOverlay(page, 'S. Silva');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        for (const sel of dead) await expect(page.locator(sel), `${sel} describes a form that is not there`).toBeHidden();
        await seedSession(page, 'S. Silva');
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        for (const sel of dead) await expect(page.locator(sel), `${sel} describes a form that is not there`).toBeHidden();
    });

    // …and the header those controls sat in opens nothing either, so it offers a mouse no hand and no hover fill. The
    // paused card had the hand taken away (keyed on the attribute only the paused path sets) and kept the fill; the
    // card that is not open to this member kept both.
    for (const [state, enabled, words] of /** @type {Array<[string, boolean, string]>} */ ([
        ['paused', false, 'Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment'],
        ['not open to this member', true, "isn’t open to everyone yet"],
    ])) {
        test(`a card with no form, ${state}: its header offers a mouse no hand and no hover fill (overtime-ui-14)`, async ({ page }, info) => {
            test.skip(isTouchProject(info), 'a cursor and a hover are a fine pointer\'s');
            await page.addInitScript((on) => { window.__E2E = { ...(window.__E2E || {}), overtimeEnabled: on }; }, enabled);
            await stubOvertime(page, { windows: [openWindow()] });
            await seedSession(page, 'S. Silva');
            await page.goto('/overtime.html');
            await expect(page.locator('#otMineContent')).toContainText(words);
            const header = page.locator('#otMineToggleHeader');
            const look = () => header.evaluate(h => `cursor ${getComputedStyle(h).cursor}, fill ${getComputedStyle(h).backgroundColor}`);
            await page.mouse.move(0, 0);
            const rest = await look();
            expect(rest, 'a hand on a header that opens nothing').toMatch(/^cursor default,/);
            await header.hover();
            expect(await look(), 'the header answers a mouse').toBe(rest);
        });
    }

    test('a session lost over the reviewer\'s sheet takes the sheet with it (overtime-ui-4)', async ({ page }) => {
        // The sign-in that covers the page is hidden in print, and the week behind it printed: who
        // was asked, what they answered and who had not, from a PC whose account had just gone.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created', canCreate: false,
            expected: 1, received: 0, noResponse: 1 }] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
        await expect(page.locator('#loginOverlay')).toBeVisible({ timeout: 10_000 });
        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('.ot-day-panel'), 'nothing of the sheet is left to print').toHaveCount(0);
        await expect(page.locator('#otHorizonContent .ot-week-row')).toHaveCount(0);
    });

    test('switching to My availability takes the confirm bar down and disarms Create (css-overtime-guides lead)', async ({ page }) => {
        // Fixed to the foot, the bar stayed over the member's pinned Submit bar until it was
        // cancelled — with Create still armed for a week no longer on screen.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()], weeks: sixWeeks() });
        await page.route('**/createOvertimeWindow', (/** @type {any} */ r) => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, dryRun: true, window: { ...W, expectedCount: 1 } }) }));
        await page.goto('/overtime.html');
        await page.locator('#otTabAll').click();
        await page.getByRole('button', { name: 'Open now' }).first().click();
        await expect(page.locator('#otConfirmBar')).toBeVisible();
        await expect(page.locator('#otConfirmCreate')).toBeEnabled();
        await page.locator('#otTabMine').click();
        await expect(page.locator('#otConfirmBar')).toBeHidden();
        expect(await page.evaluate(() => document.body.style.paddingBottom), 'the space held for the bar is given back').toBe('');
        await page.locator('#otTabAll').click();
        await expect(page.locator('#otConfirmCreate')).toBeDisabled();
    });

    test('a fault while the page loads is reported, not only drawn as "Couldn\'t load" (overtime-ui-17)', async ({ page }) => {
        // Both loaders handle their own network failures, so the catch-all only ever receives a fault
        // in the page itself — and it logged nothing, so the Error Log never heard of one.
        await page.addInitScript(() => {
            /** @type {any} */ (window).__faults = [];
            window.addEventListener('error', (e) => { /** @type {any} */ (window).__faults.push(String(e.error ?? e.message)); });
        });
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [{ ...openWindow(), weekStart: undefined }] });   // a form that cannot be drawn
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText("Couldn't load overtime availability");
        await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__faults.length),
            { message: 'the fault reached the page\'s error listeners' }).toBeGreaterThan(0);
    });

    test('a reviewer DOES get the nav pill', async ({ page }) => {
        // Guard the guard: the assertion above passes against a drawer that renders no pills at all.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.goto('/overtime.html');
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toHaveCount(1);
    });

    test('the pill is reachable from OTHER pages, which is the only way anyone finds it', async ({ page }) => {
        // The shipped bug, and the reason the assertion above is not enough on its own: it opens the
        // drawer on overtime.html, the one page whose coordinator passed `isOvertimeReviewer`. Every
        // other page defaulted it to false, so the pill appeared only where you already were and the
        // feature was reachable by typing its URL and by nothing else.
        //
        // The calendar is the page that matters — it is where a signed-in reviewer starts.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page);
        await page.goto('/');
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toHaveCount(1);

        // And still absent for someone who is not a reviewer — the fix must not have widened it.
        await page.context().clearCookies();
        await seedSession(page, 'S. Silva');
        await page.goto('/');
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toHaveCount(0);
    });

    test('every signed-in page offers the reviewer the pill', async ({ page }) => {
        // One page passing the flag is what shipped. Sweep them all rather than trusting that the
        // fix was applied uniformly — six near-identical edits is exactly where one gets missed.
        await seedSession(page, 'G. Miller');       // admin: sees every pill, so no page is skipped
        await stubOvertime(page);
        for (const path of ['/', '/admin.html', '/paycalc.html', '/settings.html', '/operations.html', '/link-designer.html']) {
            await page.goto(path);
            // Several pages open a one-time notice on a fresh profile (links has a welcome panel,
            // paycalc a Year-to-Date prompt). They are modal, so they cover the burger — dismiss
            // whatever is up rather than seeding a per-page flag this test would then have to track.
            const close = page.locator('.lb-overlay.open .lb-close').first();
            if (await close.count()) await close.click();
            await page.locator('#navMenuBtn').click();
            await expect(page.locator('.nav-panel-pill--overtime'),
                `no Overtime pill in the drawer on ${path}`).toHaveCount(1);
        }
    });

    test('printing the MEMBER form gives a notice, not a page of empty capsules', async ({ page }) => {
        // A form is a set of controls. On paper it is seven rows of blank pills — nothing to read,
        // and a real risk somebody fills it in with a pen believing it counts. Same treatment admin,
        // operations and settings use, for the same reason.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();

        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('.app')).toBeHidden();
        const notice = await page.evaluate(() =>
            getComputedStyle(document.body, '::before').content);
        expect(notice).toContain('nothing on this page to print');
    });

    test('printing the REVIEWER view keeps all seven days, even when the screen shows one', async ({ page }) => {
        // The one print assertion with real teeth. The glance chips filter the day panels with the
        // `hidden` attribute; printing that state would produce a call sheet silently missing six
        // days — and a printed page cannot be tapped to find out what is not on it.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created', canCreate: false,
            expected: 1, received: 0, noResponse: 1 }] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();

        const shownDays = () => page.locator('.ot-day-panel[data-date]').evaluateAll(els =>
            els.filter(e => getComputedStyle(e).display !== 'none').length);

        await page.locator('[data-glance]').nth(2).click();
        expect(await shownDays(), 'the SCREEN filters to one day').toBe(1);

        await page.emulateMedia({ media: 'print' });
        expect(await shownDays(), 'the SHEET carries the whole week').toBe(7);
        // And it names itself: a page of names with no week on it can still be acted on.
        await expect(page.locator('.ot-print-head')).toBeVisible();
        await expect(page.locator('.ot-print-title')).toContainText('Week ending');
        await expect(page.locator('.ot-print-asat')).toContainText('as at');
        // The horizon is planning, not cover-filling — it would push the sheet to a second page.
        await expect(page.locator('#otHorizonCard')).toBeHidden();
    });

    test('and that print head is NOT on screen, where the card header already says the week', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created', canCreate: false,
            expected: 1, received: 0, noResponse: 1 }] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await expect(page.locator('.ot-print-head')).toBeHidden();
    });

    test('hidden really hides — the confirm bar is not on screen at rest', async ({ page }) => {
        // `display: flex` out-specifies the `hidden` attribute, so this bar covered the bottom of
        // every page view until its companion rule was added. A fixed element, so it was not subtle.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.goto('/overtime.html');
        await expect(page.locator('#otConfirmBar')).toBeHidden();
    });
});

// ── WHAT THE STYLESHEET OWES THE READER (whole-app fix, 10 Nov 2026) ───────────────────────────────
// Each of these was a fault in overtime.css alone, invisible to the behaviour tests above: a print
// that showed what it should not, a sheet that came out blank, a focused control under a pinned bar,
// a ring the colour of the page, a fade below AA. Measured on the rendered page, never read off the CSS.
test.describe('overtime.css — print, focus and contrast', () => {
    const CREATED = { ...W, exists: true, state: 'created', canCreate: false, expected: 6, received: 4, noResponse: 2 };
    const PEOPLE = ['L. Springer', 'A. Hared', 'M. Robson', 'J. Davies', 'I. Cooper', 'A. Panchal'];

    /**
     * The reviewer's sheet for one created week, with six people on it — two grades if asked, which
     * is what puts the grade lens on the page. @param {any} page
     */
    async function reviewerSheet(page, weeks = [CREATED], { twoGrades = false } = {}) {
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks });
        const days = Object.fromEntries(weekDates(W.weekStart).map((d, i) => [d, { mode: i % 2 ? 'unavailable' : 'all_day' }]));
        await page.addInitScript(({ people, days, at, twoGrades }) => {
            window.__E2E = { ...(window.__E2E || {}), docsByPath: {
                participants: people.map((id, i) => ({ id, grade: twoGrades && i % 2 ? 'CES' : 'CEA', rosterOrder: i + 1, createdAt: at })),
                submissions: people.slice(0, 4).map(id => ({ id, currentRevision: 1, firstAcceptedAt: at, updatedAt: at, days })),
                revisions: [],
            } };
        }, { people: PEOPLE, days, at: W.initialDeadlineAt - 3 * 86_400_000, twoGrades });
    }

    /** Reviewer day panels that get a box — an ancestor's `display: none` included. @param {any} page */
    const shownDays = (page) => page.locator('.ot-day-panel[data-date]').evaluateAll(els =>
        els.filter(e => e.getClientRects().length > 0).length);

    test('with the sign-in up, the paper says sign in — never the sheet beneath the card', async ({ page }) => {
        // A session can go mid-visit, and page-session.js lays the sign-in over the loaded workspace
        // without clearing it. The card itself is chrome and hidden in print, so Ctrl+P on a shared PC
        // printed the names and answers from under it (one sheet: the scroll lock pins the body).
        await reviewerSheet(page);
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await expect(page.locator('#otWeekContent')).toContainText('L. Springer');
        // Scrolled into the sheet, as a reviewer at work is — the sign-in's scroll lock keeps that offset.
        await page.evaluate(() => window.scrollTo(0, 600));
        await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
        await expect(page.locator('#loginPassword')).toBeVisible({ timeout: 8000 });

        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('.app'), 'nothing behind the sign-in prints').toBeHidden();
        const { notice, top } = await page.evaluate(() => ({
            notice: getComputedStyle(document.body, '::before').content,
            top: document.body.getBoundingClientRect().top,
        }));
        expect(notice).toContain('Sign in to see overtime availability');
        expect(top, 'the notice is drawn on the sheet, not at the old scroll offset above it').toBeGreaterThanOrEqual(0);
    });

    // An open panel locks the page by fixing the body, and the lock used to hold on paper too: the call sheet printed
    // the one slice at the scroll offset (9 sheets came out as 1). shared.css lets the body flow on paper under any
    // lightbox but a sign-in sheet; this is the page the fault was found on, counted off the real PDF.
    test('printing with Tips open prints the whole call sheet, not the slice at the scroll', async ({ page, browserName }) => {
        test.skip(browserName !== 'chromium', 'page.pdf() is Chromium-only');
        await reviewerSheet(page);
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await page.evaluate(() => document.fonts.ready);
        const sheets = async () => ((await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1')
            .match(/\/Type\s*\/Page[^s]/g) ?? []).length;
        const closed = await sheets();
        expect(closed, 'premise: the call sheet runs to more than one sheet').toBeGreaterThan(1);
        await page.evaluate(() => window.scrollTo(0, 600));
        await page.locator('#otAllPanel .btn-card-tips').first().click();
        await expect(page.locator('#tipsLightbox')).toHaveClass(/\bopen\b/);
        expect(await page.evaluate(() => document.body.classList.contains('lb-open')), 'premise: the page is scroll-locked').toBe(true);
        expect(await sheets(), 'printed with Tips open').toBe(closed);
    });

    // The same over a member's own form. The reviewer's sheet is emptied when the session goes (overtime-ui-4), and
    // an emptied page has no scroll left to lock, so that case hid this one: here the page stays long under the card,
    // the sign-in locks it at the scroll it found, and shared.css keeps that lock on paper under a sign-in sheet. Only
    // overtime.css's own `body:has(#loginOverlay) { position: static }` puts the notice on the sheet.
    test('with the sign-in up over a member\'s form, the notice is on the sheet, not at the scroll the page was locked at', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.setViewportSize({ width: 390, height: 700 });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        await page.evaluate(() => window.scrollTo(0, 600));
        await page.evaluate(() => /** @type {any} */ (window).__E2E.revokeAuth());
        await expect(page.locator('#loginPassword')).toBeVisible({ timeout: 8000 });
        expect(await page.evaluate(() => getComputedStyle(document.body).top), 'premise: the sign-in locked the page part-way down')
            .toMatch(/^-[1-9]\d*(\.\d+)?px$/);

        await page.emulateMedia({ media: 'print' });
        await expect(page.locator('.app'), 'nothing behind the sign-in prints').toBeHidden();
        const { notice, top } = await page.evaluate(() => ({
            notice: getComputedStyle(document.body, '::before').content,
            top: document.body.getBoundingClientRect().top,
        }));
        expect(notice).toContain('Sign in to see overtime availability');
        expect(top, 'the notice is drawn on the sheet, not at the scroll above it').toBeGreaterThanOrEqual(0);
    });

    test('a collapsed "Who is available" still prints its sheet, and a view with no week says why', async ({ page }) => {
        // The card's header does not print, so a card collapsed on screen printed one blank sheet. And a
        // reviewer with no week open printed a blank sheet too — the horizon is hidden on paper.
        await reviewerSheet(page);
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await page.locator('#otWeekChevron').click();
        await expect(page.locator('#otWeekBody')).not.toHaveClass(/\bopen\b/);
        expect(await shownDays(page), 'collapsed on screen').toBe(0);
        await page.emulateMedia({ media: 'print' });
        expect(await shownDays(page), 'the SHEET still carries the week').toBe(7);

        await page.emulateMedia({ media: 'screen' });
        await reviewerSheet(page, [{ ...W, exists: false, state: 'not-created', canCreate: true }]);
        await page.goto('/overtime.html');
        await expect(page.locator('#otHorizonContent .ot-week-row')).toHaveCount(1);
        await expect(page.locator('#otWeekCard')).toBeHidden();
        await page.emulateMedia({ media: 'print' });
        expect(await page.evaluate(() => getComputedStyle(document.body, '::before').content))
            .toContain('No week is open, so there is nothing to print');
    });

    /**
     * Press Tab `presses` times from where focus is; for each control it lands on inside `scope`, the
     * share of the control under `bar`. Real key presses, so the browser's own scroll-into-view runs —
     * and read once two frames have passed, which is when a reader sees it: a busy WebKit can still be
     * applying the scroll a press made when a read straight after it lands (1 walk in 6 here, two workers;
     * on CI's iPhone runner, 10 Nov 2026), and never once after the frames.
     * @param {any} page @param {{ bar: string, scope: string, presses: number }} o
     */
    async function underBar(page, { bar, scope, presses }) {
        await page.evaluate(() => window.scrollTo(0, 0));
        const seen = [];
        for (let i = 0; i < presses; i++) {
            await page.keyboard.press('Tab');
            await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
            const m = await page.evaluate(({ bar, scope }) => {
                const a = document.activeElement, b = document.querySelector(bar);
                if (!a || !b || !a.closest(scope) || b.contains(a)) return null;
                const r = a.getBoundingClientRect(), br = b.getBoundingClientRect();
                const under = Math.max(0, Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top));
                return { what: (a.textContent || '').trim().slice(0, 30), covered: r.height ? Math.round(100 * under / r.height) : 0 };
            }, { bar, scope });
            if (m) seen.push(m);
        }
        return seen;
    }

    test('a Tab never leaves the focused answer under the pinned Submit bar', async ({ page }) => {
        // Tab scrolls only to the window's edge, and the Submit bar is pinned over the bottom 55px of
        // it — so the next day's options landed under the bar (100% at 1280×720 and at 390×844).
        for (const [w, h] of [[1280, 720], [390, 844]]) {
            await page.setViewportSize({ width: w, height: h });
            await seedSession(page, 'G. Miller');
            await stubOvertime(page, { windows: [openWindow()] });
            await page.goto('/overtime.html');
            await page.locator('.ot-day').first().waitFor();
            const seen = await underBar(page, { bar: '.ot-submit-bar', scope: '.ot-day', presses: 24 });
            expect(seen.length, 'the walk reached the day rows').toBeGreaterThan(6);
            expect(seen.filter(s => s.covered > 0), `focused and under the bar at ${w}×${h}`).toEqual([]);
            // A line of feedback makes the bar ~97px, not 55px — the clearance has to grow with it. The
            // refusal leaves focus in the first unanswered day, so the walk starts at the top of the form.
            await page.locator('.ot-submit').click();
            await expect(page.locator('.ot-submit-bar .ot-feedback')).toContainText('before submitting');
            const later = await underBar(page, { bar: '.ot-submit-bar', scope: '.ot-day', presses: 20 });
            await expect(page.locator('.ot-submit-bar .ot-feedback'), 'the message stayed up for the walk').toContainText('before submitting');
            expect(later.filter(s => s.covered > 0), `under the taller bar at ${w}×${h}`).toEqual([]);
        }
    });

    test('…and nothing the reviewer tabs to sits under the confirm bar', async ({ page }) => {
        // The reviewer's bar is fixed, 173px tall on a phone and 81px on a desktop; its space is
        // reserved at the page's foot, but a Tab still scrolled controls only to the window's edge.
        for (const [w, h] of [[390, 844], [1280, 720]]) {
            await page.setViewportSize({ width: w, height: h });
            await reviewerSheet(page, [{ ...W, weekEnding: '2026-08-29', exists: false, state: 'not-created', canCreate: true }, CREATED]);
            await page.route('**/createOvertimeWindow', r => r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, window: { ...W, weekEnding: '2026-08-29', expectedCount: 6 } }) }));
            await page.goto('/overtime.html');
            await page.locator('.ot-day-panel').first().waitFor();
            await page.locator('[data-create]').first().click();
            await expect(page.locator('#otConfirmBar')).toBeVisible();
            const seen = await underBar(page, { bar: '#otConfirmBar', scope: 'main.app', presses: 40 });
            expect(seen.length, 'the walk reached the workspace').toBeGreaterThan(10);
            expect(seen.filter(s => s.covered > 0), `focused and under the bar at ${w}×${h}`).toEqual([]);
        }
    });

    /**
     * WCAG contrast of `fg` composited over `bg`, both as the page computes them (any CSS colour —
     * oklch, rgba — goes through a canvas to sRGB). @param {any} page @param {string} fg @param {string} bg
     */
    const contrastOn = (page, fg, bg) => page.evaluate(([fg, bg]) => {
        const ctx = /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
        const px = (/** @type {string[]} */ ...layers) => {
            ctx.clearRect(0, 0, 1, 1);
            for (const c of layers) { ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); }
            return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255);
        };
        const lum = (/** @type {number[]} */ c) => c.map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
            .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
        const [a, b] = [lum(px(bg, fg)), lum(px(bg))].sort((x, y) => y - x);
        return (a + 0.05) / (b + 0.05);
    }, [fg, bg]);

    test('a tab panel, a Tab stop on the navy page, shows a ring that is not navy', async ({ page }) => {
        // shared.css's fallback ring is navy, the canvas's own colour, so focus on a panel drew nothing.
        await seedSession(page, 'G. Miller');   // a reviewer with a form of his own: the strip shows
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await expect(page.locator('#otTabs')).toBeVisible();
        await page.locator('#otTabMine').focus();
        await page.keyboard.press('Tab');
        const ring = await page.evaluate(() => {
            const a = /** @type {Element} */ (document.activeElement), cs = getComputedStyle(a);
            return { id: a.id, visible: a.matches(':focus-visible'), style: cs.outlineStyle, width: parseFloat(cs.outlineWidth),
                colour: cs.outlineColor, ground: getComputedStyle(document.body).backgroundColor };
        });
        expect(ring.id, 'Tab from the strip reaches the panel').toBe('otMinePanel');
        expect(ring.visible).toBe(true);
        expect(ring.style).toBe('solid');
        expect(ring.width).toBeGreaterThanOrEqual(2);
        expect(await contrastOn(page, ring.colour, ring.ground), 'the ring against the navy it is drawn on')
            .toBeGreaterThanOrEqual(3);
    });

    test('a past week is recessed, not faded — its chosen View keeps AA', async ({ page }) => {
        // `opacity: 0.86` on the row multiplied every colour in it; once the chosen fill became the
        // page's blue-violet (v25.16) a chosen past week's View measured 4.32:1. The row is still
        // read and still opened, so css-tokens.md's rule applies: recess it, do not fade it.
        await reviewerSheet(page);
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [CREATED],
                retained: [{ ...W, weekEnding: '2026-08-08', finalDeadlineAt: Date.parse('2026-07-28T11:00:00Z') }] }),
        }));
        await page.goto('/overtime.html');
        const past = page.locator('.ot-week-row--past');
        await expect(past).toHaveCount(1);
        const view = past.getByRole('button', { name: 'View' });
        await view.click();
        await expect(view).toHaveAttribute('aria-pressed', 'true');
        await page.mouse.move(0, 0);
        // The fill and ink move together over --dur-fast; measure the colours they arrive at.
        await view.evaluate(b => Promise.all(b.getAnimations().map(a => a.finished)));
        const m = await view.evaluate(b => {
            let opacity = 1;
            for (/** @type {Element|null} */ let n = b; n; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
            const live = /** @type {Element} */ (document.querySelector('.ot-week-row:not(.ot-week-row--past)'));
            return { opacity, ink: getComputedStyle(b).color, fill: getComputedStyle(b).backgroundColor,
                past: getComputedStyle(/** @type {Element} */ (b.closest('.ot-week-row'))).backgroundColor,
                live: getComputedStyle(live).backgroundColor };
        });
        expect(m.opacity, 'nothing on the way up fades it').toBe(1);
        expect(await contrastOn(page, m.ink, m.fill), 'the chosen View').toBeGreaterThanOrEqual(4.5);
        expect(m.past, 'a past week still reads as set apart from a live one').not.toBe(m.live);
    });

    test('the mouse over an answer tints an unchosen pill and leaves the chosen one as it is', async ({ page }) => {
        // `opacity: 0.75` on hover took a chosen pill's white-on-green from 6.0:1 to 3.6:1 for as long
        // as the mouse rested on it — the fade admin's identical pill dropped at v25.51.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        const day = page.locator('.ot-day').first();
        await day.waitFor();
        test.skip(!await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches),
            'a hover is a mouse decision; the rule is gated on it');
        const chosen = day.locator('.ot-mode--yes').first(), other = day.locator('.ot-mode--yes').nth(1);
        await chosen.click();
        await expect(chosen).toHaveAttribute('aria-checked', 'true');
        /** @param {any} l */
        const look = (l) => l.evaluate((/** @type {Element} */ p) => ({ opacity: getComputedStyle(p).opacity, fill: getComputedStyle(p).backgroundColor }));
        await page.mouse.move(0, 0);
        await page.waitForTimeout(250);    // past the fill's --dur-fast transition
        const rest = await look(chosen);
        await chosen.hover();
        await page.waitForTimeout(250);
        expect(await look(chosen), 'the chosen pill is not repainted under the mouse').toEqual(rest);
        await other.hover();
        await page.waitForTimeout(250);
        const hovered = await look(other);
        expect(hovered.opacity, 'nothing fades').toBe('1');
        expect(hovered.fill, 'an unchosen pill answers the mouse with a tint').not.toBe('rgba(0, 0, 0, 0)');
    });

    test('on a phone the reviewer\'s small controls meet the compact touch tier', async ({ page }) => {
        // The grade lens, Refresh, Copy summary and Stop asking measured 22–24px on a coarse pointer —
        // smaller than the 31px tabs that started the tier. Touch only: a fine pointer would pass by
        // not applying it, which is a guard that has quietly stopped guarding.
        await reviewerSheet(page, [CREATED], { twoGrades: true });
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        test.skip(!await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'the 36px floor is scoped to touch');
        const controls = await page.locator('.ot-grade, .ot-refresh-btn, .ot-copy-btn, .ot-person-btn').evaluateAll(els => els
            .filter(el => el.getBoundingClientRect().height > 0)
            .map(el => ({ kind: el.classList[0], h: Math.round(el.getBoundingClientRect().height) })));
        expect([...new Set(controls.map(c => c.kind))].sort(), 'all four kinds are on the page')
            .toEqual(['ot-copy-btn', 'ot-grade', 'ot-person-btn', 'ot-refresh-btn']);
        expect(controls.filter(c => c.h < 36)).toEqual([]);
    });

    test('Copy summary wears the recipe of the Refresh button beside it', async ({ page }) => {
        // Two chips on one line, and the second (v22.05) invented its own look — the mistake the
        // Refresh button's comment records — at 23px against its neighbour's 24px.
        await reviewerSheet(page);
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        const look = (/** @type {string} */ sel) => page.locator(sel).evaluate(el => {
            const cs = getComputedStyle(el);
            return [cs.fontSize, cs.fontWeight, cs.padding, cs.borderTopColor, cs.backgroundColor, cs.color, cs.borderRadius];
        });
        expect(await look('.ot-copy-btn')).toEqual(await look('.ot-refresh-btn'));
    });

    test('the header shares the column at every width, and no text on the page is pure black', async ({ page }) => {
        // The header was capped only from 768px, so between 581 and 767px its burger and badge hung
        // outside the cards (94px each side at 767). And the body set no colour, so any text that did
        // not set its own was pure black — every other card page gives its body --text-dark.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        for (const w of [375, 600, 700, 767, 900]) {
            await page.setViewportSize({ width: w, height: 800 });
            await page.goto('/overtime.html');
            await page.locator('.ot-day').first().waitFor();
            const edges = await page.evaluate(() => [document.querySelector('.app-header'), document.querySelector('main.app')]
                .map(e => { const r = /** @type {Element} */ (e).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; }));
            expect(edges[0], `the header's edges are the column's at ${w}px`).toEqual(edges[1]);
        }
        // The page's own header and content; the drawer is shared chrome with its own palette.
        const black = await page.evaluate(() => [...document.querySelectorAll('.app-header *, main.app *')]
            .filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent?.trim()))
            .filter(e => e.getClientRects().length && getComputedStyle(e).color === 'rgb(0, 0, 0)')
            .map(e => `${e.tagName.toLowerCase()}.${e.className}`));
        expect(black, 'text in pure black').toEqual([]);
    });

    test('the call sheet uses the paper: no card inset, and not the phone column', async ({ page }) => {
        // A4's printable column (~703px at this page's margins) is under the 768px breakpoint, so the
        // phone layout's 560px cap held the sheet to four-fifths of the paper; and the "no inset" rule
        // reset `.card-body`, which on this page is already 0 — the inset is the collapsible body's.
        await page.setViewportSize({ width: 703, height: 1000 });
        await reviewerSheet(page);
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await page.emulateMedia({ media: 'print' });
        const m = await page.evaluate(() => ({
            pad: getComputedStyle(/** @type {Element} */ (document.getElementById('otWeekBody'))).paddingLeft,
            app: /** @type {Element} */ (document.querySelector('main.app')).getBoundingClientRect().width,
        }));
        expect(m.pad, 'no inset on the printed card').toBe('0px');
        expect(m.app, 'the sheet spans the printable width').toBeGreaterThanOrEqual(700);
    });
});

test.describe('opening a week — the press has to land', () => {
    /** Stub the dry run so it is still in flight when we look at the page. */
    async function stubSlowPreview(page, delayMs) {
        await page.route('**/createOvertimeWindow', async (r) => {
            await new Promise(res => setTimeout(res, delayMs));
            await r.fulfill({
                status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, window: { ...W, expectedCount: 1 } }),
            });
        });
    }

    test('"Open now" says so while the request is in flight', async ({ page }) => {
        // THE DEFECT THIS PINS. The press fired a Cloud Function call and changed nothing at all —
        // measured at 390px against a 2.5s response, the viewport was byte-for-byte identical
        // before and during. A control that shows nothing has not visibly happened, so the
        // reasonable thing to do is press it again, which is exactly what was reported: "it still
        // keeps saying Open now".
        //
        // The assertion is deliberately made DURING the call, not after. Asserting the settled
        // state would pass on the broken code, because the broken code also ends up correct — it
        // just spends the intervening seconds looking dead.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await stubSlowPreview(page, 2000);
        await page.goto('/overtime.html');

        const creates = page.locator('[data-create]');
        await expect(creates).toHaveCount(4);
        const pressed = creates.nth(1);
        await pressed.click();

        await expect(pressed).toHaveText(/Opening/);
        await expect(pressed).toBeDisabled();
        // Every OTHER create button locks too. Two previews in flight resolve into the one confirm
        // bar, which names a single week — so the reviewer would be reading a question about the
        // week they pressed first beside an answer about the week they pressed second.
        await expect(creates.nth(0)).toBeDisabled();
        await expect(creates.nth(3)).toBeDisabled();

        // And it comes BACK. A button left disabled on a slow path is a page you have to reload.
        await expect(pressed).toHaveText('Open now', { timeout: 6000 });
        await expect(creates.nth(0)).toBeEnabled();
    });

    test('the confirm bar cannot cover the row it is asking about', async ({ page }) => {
        // The bar is `position: fixed; bottom: 0` and measured 199px tall at 390px — taller than a
        // week row — with nothing reserving its space. So it hid the last rows of the list, and
        // pressing "Open now" on the LAST week put the question directly on top of the week it
        // named. The page could not be scrolled far enough to see it, because the page did not know
        // the bar was there.
        await page.setViewportSize({ width: 390, height: 844 });
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await stubSlowPreview(page, 0);
        await page.goto('/overtime.html');

        const creates = page.locator('[data-create]');
        await creates.last().click();
        const bar = page.locator('#otConfirmBar');
        await expect(bar).toBeVisible();

        // The property is REACHABILITY at the END OF THE PAGE, and it has to be asserted there.
        // A fixed bar always overlaps something at some scroll position, and any row with content
        // beneath it can be scrolled clear whether or not the space is reserved — an earlier
        // version of this test checked the last week ROW and passed with the defect reintroduced.
        // What the reservation actually buys is that the page can scroll far enough for its own
        // last pixel to come out from under the bar. Without it the document simply ends at the
        // viewport and everything in the bar's 199px is unreachable for good.
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(200);
        const appBottom = await page.evaluate(() =>
            document.querySelector('main.app').getBoundingClientRect().bottom);
        const barTop = (await bar.boundingBox()).y;
        expect(appBottom, 'the end of the page is scrollable clear of the bar')
            .toBeLessThanOrEqual(barTop + 1);

        // Cancelling gives the space back — otherwise the page keeps a dead gap for the rest of
        // the visit, which reads as the list having ended early.
        await page.locator('#otConfirmCancel').click();
        await expect(bar).toBeHidden();
        expect(await page.evaluate(() => document.body.style.paddingBottom)).toBe('');
    });
});

test('the member form fills the desktop band, and the day row goes horizontal in it', async ({ page }) => {
    // v20.72 gave this page the app's 1100px band and then capped the form panel at 620px, LEFT
    // ALIGNED inside it — so the desktop page carried a 480px navy void down its right side and
    // read as a layout that had failed rather than one that had chosen. Reported as "on desktop it
    // has gone a little strange", which is exactly what a narrow column in a wide band looks like.
    //
    // Two assertions, because the fix is two halves and either alone is wrong: the panel takes the
    // band (or the void returns), and the day row absorbs the width (or the band is full of a
    // narrow ribbon of content, which is the same problem one level in).
    await page.setViewportSize({ width: 1440, height: 1000 });
    await seedSession(page, 'G. Miller');
    await stubOvertime(page, { windows: [openWindow()] });
    await page.goto('/overtime.html');
    await page.locator('.ot-day').first().waitFor();

    const app   = await page.locator('main.app').boundingBox();
    const panel = await page.locator('#otMinePanel').boundingBox();
    expect(panel.width, 'the form panel takes the whole band').toBe(app.width);

    // Side by side, not stacked: the day name and its roster badge sit in a fixed left column with
    // the mode buttons beside them. Compared as EDGES rather than by reading the CSS — the same
    // rule can be defeated by a wrapping child or a later declaration, and neither shows in source.
    const head  = await page.locator('.ot-day').first().locator('.ot-day-head').boundingBox();
    const modes = await page.locator('.ot-day').first().locator('.ot-modes').boundingBox();
    expect(modes.x, 'the buttons start after the day name, not beneath it')
        .toBeGreaterThanOrEqual(head.x + head.width);
    expect(Math.abs((modes.y + modes.height / 2) - (head.y + head.height / 2)),
        'and on the same line as it').toBeLessThan(12);
});

test('EVERY child of the day row sits beside the day label at desktop, not under it', async ({ page }) => {
    // THE DEFECT THIS REPLACES A COMMENT WITH (v23.82). The desktop grid used to LIST the children
    // that belong in column 2, with a note asking the next person to add to it. The list went stale
    // twice — `.ot-custom` at v20.74, then `.ot-longday` and `.ot-release` — and the second time it
    // was not even consistent: auto-placement fills the implicit row left to right, so the Sunday
    // request took column 2 when the willingness tick was present and column 1 when it was not.
    // The SAME control, 240px apart, depending on whether the member had answered the day.
    //
    // Nothing errored, nothing clipped and nothing was unreachable, so only a measurement can see
    // it. Written against the CONTAINER rather than a list of classes, because a list here would
    // be the same hand-maintained thing that failed — a child added tomorrow is covered by this
    // test on the day it is added.
    await page.setViewportSize({ width: 1280, height: 1200 });

    // The Sunday must be one the member is rostered to work, or the release control never renders
    // and the row that exercises the most children is the one the test skips. Picked from the
    // roster, like the wiring test above, so a pattern edit fails this rather than hollowing it.
    await page.goto('/overtime.html');
    const pick = await page.evaluate(async () => {
        const { teamMembers, getBaseShift, parseISODate } = await import('/roster-data.js');
        const { isRestShift } = await import('/override-utils.js');
        const sun = '2026-08-30';
        const works = teamMembers.find(m => !m.hidden && !m.managerOnly
            && !isRestShift(getBaseShift(m, parseISODate(sun))));
        return works ? works.name : null;
    });
    expect(pick, 'no visible member is rostered on Sun 30 Aug 2026').not.toBeNull();
    await seedSession(page, /** @type {string} */ (pick));
    await stubOvertime(page, { windows: [openWindow()] });
    await page.goto('/overtime.html');

    const sunday = page.locator('.ot-day[data-day="2026-08-30"]');
    await sunday.locator('.ot-mode').first().waitFor();

    // Both states of the row, because the bug lived in the difference between them: unanswered
    // (no willingness tick), then answered with the Sunday request ticked (every child present).
    const columns = async (label) => {
        const seen = await sunday.evaluate(row => {
            const head = row.querySelector('.ot-day-head').getBoundingClientRect();
            return [...row.children].map(el => ({
                cls: el.className.split(' ')[0],
                left: Math.round(el.getBoundingClientRect().left),
                headLeft: Math.round(head.left),
                headRight: Math.round(head.right),
            }));
        });
        expect(seen.length, `${label}: the row has children to place`).toBeGreaterThan(1);
        for (const c of seen) {
            if (c.cls === 'ot-day-head') continue;
            expect(c.left, `${label}: ${c.cls} starts after the day label, not under it`)
                .toBeGreaterThanOrEqual(c.headRight);
        }
        return seen;
    };

    const unanswered = await columns('unanswered');
    expect(unanswered.some(c => c.cls === 'ot-release'), 'the Sunday request is on the row').toBe(true);

    await sunday.locator('.ot-release-box').check();
    await sunday.locator('.ot-mode').nth(1).click();
    await sunday.locator('.ot-longday-box').waitFor();
    const answered = await columns('answered');
    expect(answered.some(c => c.cls === 'ot-longday'), 'the willingness tick is on the row').toBe(true);

    // And the request has not MOVED COLUMN between the two states — the half of the bug that a
    // per-class rule added to only one of them would still have left in place.
    //
    // Not an exact equality: ticked, `.ot-release` gains its 3px AL left edge on a -3px margin, so
    // the box legitimately starts 3px further left than it does unticked. The defect this guards
    // was 240px. Anything inside a few pixels is the edge; anything beyond it is a column change.
    const leftOf = (rows) => rows.find(c => c.cls === 'ot-release').left;
    expect(Math.abs(leftOf(answered) - leftOf(unanswered)),
        'the Sunday request sits in the same column either way').toBeLessThan(8);
});

// ── 360px UNDER 1.3× OS TEXT (v23.88, external review of v23.85) ────────────────────────────────
//
// PREVENTATIVE, and the review said so: nothing here is known to be broken. The point is that this
// page was restructured more heavily than any other surface across v23.82–v23.87 — a new head built
// from surfaces, a state chip, named deadline values, badges that now carry their time inside them,
// a Sunday-release row — while its own responsive coverage stayed at 390×844, one width and one
// text size. The Calendar earned its 320/360/390/412 × text-scale matrix by shipping three separate
// overflows to older Samsungs; this takes the one case that combines the narrow width with the
// scaling those phones actually apply.
//
// WHAT "1.3× TEXT" MEANS HERE. Android scales every font and leaves the viewport alone, so the seam
// states the scale (text-scale.js reads it) AND the type tokens are multiplied to match — the two
// halves of what a real phone does at once. Reading the tokens from the page rather than writing
// them down means a change to the scale in shared.css cannot leave this test measuring the old one.
//
// The assertions are deliberately about CONTAINMENT, not pixels: no element of the form may sit
// outside the viewport, no text may run out of its own box (a chip capped by `max-width` with
// `nowrap` still overflows — the v23.86 defect, one page over), and the page may not scroll
// sideways. A baseline holds the appearance; this holds the property that it still fits.
test('the member form fits at 360px under 1.3× text — band, deadlines, badges, options, the Sunday row and Submit', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.addInitScript(() => {
        /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), textScale: 1.3 };
    });

    // A member the roster says WORKS the Sunday, so the release row is on screen — it is one of the
    // six surfaces the review named, and it only renders for somebody rostered that day.
    await page.goto('/overtime.html');
    const pick = await page.evaluate(async () => {
        const { teamMembers, getBaseShift, parseISODate } = await import('/roster-data.js');
        const { isRestShift } = await import('/override-utils.js');
        const works = teamMembers.find(m => !m.hidden && !m.managerOnly
            && !isRestShift(getBaseShift(m, parseISODate('2026-08-30'))));
        return works ? works.name : null;
    });
    expect(pick, 'no visible member is rostered on Sun 30 Aug 2026').not.toBeNull();

    await seedSession(page, /** @type {string} */ (pick));
    // THE LONGEST ROSTER BADGE ON EVERY ROW. A night shift is the widest of the three — the owl and
    // the word, plus the time the badge has carried inside it since v23.85 — and seeding all seven
    // days means the measurement does not depend on which shifts this member's week happens to hold.
    const dates = weekDates(W.weekStart);
    await page.addInitScript((rows) => {
        /** @type {any} */ (window).__E2E = { ...(/** @type {any} */ (window).__E2E || {}), docs: rows };
    }, dates.map(d => ({ id: `ot-360-${d}`, memberName: /** @type {string} */ (pick), date: d,
        type: 'shift', value: '22:00-06:00', note: '', source: 'manual' })));
    await stubOvertime(page, { windows: [openWindow()] });
    await page.goto('/overtime.html');
    await expect(page.locator('.ot-day')).toHaveCount(7);

    // Scale the type the way the OS would. The tokens are READ from the page and multiplied, so this
    // cannot drift from shared.css — and `!important` because `:root` is where they are declared.
    const before = await page.evaluate(() =>
        parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.ot-day-roster .shift-badge'))).fontSize));
    await page.evaluate((scale) => {
        const names = ['--type-micro', '--type-badge', '--type-small', '--type-label', '--type-body',
                       '--type-button', '--type-medium', '--type-large', '--type-xl'];
        const cs = getComputedStyle(document.documentElement);
        const css = names.map(n => {
            const px = parseFloat(cs.getPropertyValue(n));
            return Number.isFinite(px) ? `${n}: ${Math.round(px * scale * 10) / 10}px !important;` : '';
        }).join(' ');
        const style = document.createElement('style');
        style.textContent = `:root { ${css} }`;
        document.head.appendChild(style);
    }, 1.3);
    await page.waitForTimeout(300);

    // GUARD ON THE GUARD: the scaling must have LANDED, or this is a plain 360px test wearing the
    // name of a stress case. Measured as a ratio on a real element rather than against a written-down
    // px value, so a token renamed in shared.css fails here instead of silently scaling nothing.
    const after = await page.evaluate(() =>
        parseFloat(getComputedStyle(/** @type {Element} */ (document.querySelector('.ot-day-roster .shift-badge'))).fontSize));
    expect(after / before, `the type did not scale (${before}px → ${after}px) — this would be a 360px test, not a 1.3x one`)
        .toBeGreaterThan(1.25);

    const report = await page.evaluate(() => {
        const vw = document.documentElement.clientWidth;
        /** @type {string[]} */ const out = [];
        const SURFACES = [
            ['.ot-week-band', 'the week band'],
            ['.ot-form-when-value', 'a deadline value'],
            ['.ot-phase-chip', 'the phase chip'],
            ['.ot-day-roster .shift-badge', 'a roster badge'],
            ['.ot-mode', 'an availability option'],
            ['.ot-release', 'the Sunday release row'],
            ['.ot-submit', 'the Submit button'],
        ];
        for (const [sel, name] of SURFACES) {
            const els = [...document.querySelectorAll(sel)];
            if (!els.length) { out.push(`${name} (${sel}) did not render at all`); continue; }
            els.forEach((el, i) => {
                const r = el.getBoundingClientRect();
                const where = els.length > 1 ? `${name} #${i + 1}` : name;
                if (r.right > vw + 0.5)  out.push(`${where} runs past the right edge: ${Math.round(r.right)} > ${vw}`);
                if (r.left  < -0.5)      out.push(`${where} starts left of the screen: ${Math.round(r.left)}`);
                // The box can sit inside while its TEXT runs out of it — exactly the v23.86 defect
                // on the Pay Calculator, which no geometry check could see.
                if (el.scrollWidth > el.clientWidth + 1) {
                    out.push(`${where} has text wider than itself: ${el.scrollWidth} > ${el.clientWidth}`);
                }
            });
        }
        const doc = document.documentElement;
        if (doc.scrollWidth > doc.clientWidth + 1) {
            out.push(`the page scrolls sideways: ${doc.scrollWidth} > ${doc.clientWidth}`);
        }
        return out;
    });
    expect(report, 'the Overtime form at 360px under 1.3× text').toEqual([]);

    // And Submit is still reachable: a sticky bar that has grown past the fold with the text is a
    // form nobody can send.
    await expect(page.locator('.ot-submit')).toBeInViewport();
});

test('the planning horizon runs its facts across the row at desktop, not down a ribbon', async ({ page }) => {
    // MEASURED BEFORE AND AFTER (v23.82): at 1280 a week row was 1068px wide with its text ending
    // at x=304 and its button starting at x=996 — 692px of nothing, on every row, and 122px tall to
    // stack four lines of small text that a phone stacks for a reason a desktop does not have.
    //
    // The numbers below are deliberately loose. This is a composition property, not a pixel
    // contract: it must fail if the facts go back to stacking, and it must not fail because a
    // deadline string gained a word. The visual baseline holds the appearance; this holds the shape.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await seedSession(page, 'H. Croft');
    await stubOvertime(page, { weeks: sixWeeks() });
    await page.goto('/overtime.html');
    const row = page.locator('.ot-week-row').first();
    await row.waitFor();

    const shape = await row.evaluate(el => {
        const box = el.getBoundingClientRect();
        const rect = (sel) => {
            const c = el.querySelector(sel);
            return c ? c.getBoundingClientRect() : null;
        };
        const title = rect('.ot-week-title');
        const meta  = rect('.ot-week-meta');
        const state = rect('.ot-week-state');
        return {
            height: Math.round(box.height),
            titleRight: title ? Math.round(title.right - box.left) : null,
            metaLeft:   meta  ? Math.round(meta.left  - box.left) : null,
            stateLeft:  state ? Math.round(state.left - box.left) : null,
            sameLine: title && meta ? Math.abs(title.top - meta.top) < 12 : null,
        };
    });

    expect(shape.metaLeft, 'the deadlines sit beside the week title, not under it')
        .toBeGreaterThan(shape.titleRight);
    expect(shape.sameLine, 'and on its line').toBe(true);
    expect(shape.stateLeft, 'the state follows them across the row')
        .toBeGreaterThan(shape.metaLeft);
    expect(shape.height, 'so the row is no longer four stacked lines tall').toBeLessThan(100);

    // AND THE COLUMNS LINE UP DOWN THE LIST, which is the difference between a grid and a flex row
    // and the reason this is the former. A reviewer scans this list for the state, so the state has
    // to start at the same x in every row; laid out by content each row picked its own, and the six
    // seeded here span every state the horizon can show, with deliberately different meta lengths
    // (a closed week carries a counts line, a not-created week does not).
    const lefts = await page.locator('.ot-week-row').evaluateAll(rows => rows.map(r => {
        const box = r.getBoundingClientRect();
        const at = (/** @type {string} */ sel) => {
            const el = r.querySelector(sel);
            return el ? Math.round(el.getBoundingClientRect().left - box.left) : null;
        };
        return { meta: at('.ot-week-meta'), state: at('.ot-week-state') };
    }));
    expect(lefts.length, 'rows to compare').toBeGreaterThan(2);
    for (const key of ['meta', 'state']) {
        const seen = [...new Set(lefts.map(r => r[key]).filter(x => x !== null))];
        expect(seen, `the ${key} column starts at one x down the whole list`).toHaveLength(1);
    }
});

test('and on a phone the horizon row still stacks, where the width is not there', async ({ page }) => {
    // The other half. A `min-width` query is easy to write and easy to write at the wrong number,
    // and the failure is invisible from the desktop the change was made on.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'H. Croft');
    await stubOvertime(page, { weeks: sixWeeks() });
    await page.goto('/overtime.html');
    const row = page.locator('.ot-week-row').first();
    await row.waitFor();
    const stacked = await row.evaluate(el => {
        const title = el.querySelector('.ot-week-title').getBoundingClientRect();
        const meta  = el.querySelector('.ot-week-meta').getBoundingClientRect();
        return meta.top >= title.bottom - 1;
    });
    expect(stacked, 'the deadlines sit under the week title').toBe(true);
});

test('and on a phone the day row is still stacked, where there is no room for anything else', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await stubOvertime(page, { windows: [openWindow()] });
    await page.goto('/overtime.html');
    await page.locator('.ot-day').first().waitFor();
    const head  = await page.locator('.ot-day').first().locator('.ot-day-head').boundingBox();
    const modes = await page.locator('.ot-day').first().locator('.ot-modes').boundingBox();
    expect(modes.y, 'the buttons sit below the day name').toBeGreaterThanOrEqual(head.y + head.height);
});

test('a week CREATED after its initial deadline flags nobody as a late submitter', async ({ page }) => {
    // Creating a week in FINAL_OPEN is a supported recovery (the scheduler missed it, or a reviewer
    // pressed Create on "first deadline has passed"). Every answer to it arrives after the initial
    // deadline because the form did not exist before it — and each one read "Submitted after
    // initial deadline". The reviewer's read has no window `createdAt`; it takes the frozen
    // participants' own creation stamp, which is the same instant.
    await seedSession(page, 'H. Croft');
    const rest = Object.fromEntries(weekDates(W.weekStart).map(d => [d, { mode: 'unavailable' }]));
    const initialAt = Date.parse('2026-08-11T11:00:00Z');
    const opened = initialAt + 3_600_000;
    await stubOvertime(page, { weeks: [
        { ...W, initialDeadlineAt: initialAt, exists: true, state: 'created', canCreate: false,
          expected: 1, received: 1, noResponse: 0 },
    ] });
    await page.addInitScript(({ rest, opened }) => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, docsByPath: {
            participants: [{ id: 'T. Bibi', grade: 'CEA', rosterOrder: 2, createdAt: opened }],
            submissions: [{ id: 'T. Bibi', currentRevision: 1, firstAcceptedAt: opened + 60_000,
                updatedAt: opened + 60_000, days: rest }],
            revisions: [],
        } };
    }, { rest, opened });
    await page.goto('/overtime.html');
    await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
    await expect(page.locator('#otWeekContent')).not.toContainText('Submitted after the first deadline');
});

test('a single-revision head costs NO revision read, and a changed one still derives (v21.47)', async ({ page }) => {
    // The workspace read the revisions subcollection for EVERY submission to answer "did this
    // change since the initial deadline?" — the cost flagged as "before full launch". A head at
    // revision 1 cannot have changed: its one revision IS the head by construction, so it is
    // synthesised instead of fetched. Nothing is stored (the design record refuses stored
    // derivations); only the fetch of what we already hold is skipped.
    //
    // The teeth bite twice, deliberately. The shared `revisions` seed below belongs to J. Sumaili
    // (the two-revision head). If the skip regresses, T. Bibi's read comes back with SUMAILI's
    // revisions — and derives a bogus "Changed after the first deadline" marker under Bibi's name —
    // AND the read count goes to 5. Either alone could be argued with; together they can't.
    await seedSession(page, 'H. Croft');
    const D0 = '2026-08-30';
    const rest = Object.fromEntries(weekDates(W.weekStart).map(d => [d, { mode: 'unavailable' }]));
    // FINAL_OPEN at NOW (17 Aug): the initial deadline has passed, the final has not — the one
    // phase where "changed since the initial deadline" can genuinely exist, because a change made
    // BEFORE the initial deadline simply is the initial answer.
    const initialAt = Date.parse('2026-08-11T11:00:00Z');
    const before = initialAt - 86_400_000;                 // 10 Aug — the initial answers
    await stubOvertime(page, { weeks: [
        { ...W, initialDeadlineAt: initialAt, exists: true, state: 'created', canCreate: false,
          expected: 2, received: 2, noResponse: 0 },
    ] });
    await page.addInitScript(({ D0, rest, before, after }) => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, docsByPath: {
            participants: [
                { id: 'T. Bibi',    grade: 'CEA', rosterOrder: 2,  createdAt: before },
                { id: 'J. Sumaili', grade: 'CEA', rosterOrder: 18, createdAt: before },
            ],
            submissions: [
                { id: 'T. Bibi',    currentRevision: 1, firstAcceptedAt: before, updatedAt: before,
                  days: { ...rest, [D0]: { mode: 'all_day' } } },
                { id: 'J. Sumaili', currentRevision: 2, firstAcceptedAt: before, updatedAt: after,
                  days: rest },
            ],
            revisions: [
                { id: '1', revision: 1, acceptedAt: before, days: { ...rest, [D0]: { mode: 'all_day' } } },
                { id: '2', revision: 2, acceptedAt: after,  days: rest },
            ],
        } };
    }, { D0, rest, before, after: initialAt + 3_600_000 });   // 11 Aug 12:00 — after the cut-off
    await page.goto('/overtime.html');

    await expect(page.locator('#otWeekCard')).toBeVisible();
    await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
    await expect(page.locator('#otWeekContent')).toContainText('J. Sumaili');
    // Sumaili's history still derives from the real read: day 0 moved from all_day to unavailable.
    await expect(page.locator('#otWeekContent')).toContainText('Changed after the first deadline');
    // …and exactly once. Two of them means Bibi was given Sumaili's revisions — the poisoned-read
    // signature of a regressed skip.
    expect(await page.locator('#otWeekContent').innerText()).not.toMatch(
        /Changed after the first deadline[\s\S]*Changed after the first deadline/);
    // The arithmetic: participants + submissions + Sumaili's revisions + the one roster read.
    // Bibi's revisions are the read that must NOT happen; a regression reads 5.
    expect(await page.evaluate(() => (window.__E2E || {}).docReads || 0),
        'participants(1) + submissions(1) + revisions(1, Sumaili only) + roster(1)').toBe(4);
});

test.describe('freshness and exit guards (v21.48, external review)', () => {
    // One created week with one single-revision submission, so a detail load costs exactly THREE
    // collection reads (participants + submissions + roster — the v21.47 skip removes the revision
    // read), which makes "did the page re-fetch?" a number rather than an inference.
    const D0 = '2026-08-30';
    const seedWorkspace = async (page) => {
        await seedSession(page, 'H. Croft');
        const rest = Object.fromEntries(weekDates(W.weekStart).map(d => [d, { mode: 'unavailable' }]));
        const at = Date.parse('2026-08-16T08:00:00Z');
        await stubOvertime(page, { weeks: [
            { ...W, exists: true, state: 'created', canCreate: false,
              expected: 1, received: 1, noResponse: 0 },
        ] });
        await page.addInitScript(({ D0, rest, at }) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docsByPath: {
                participants: [{ id: 'T. Bibi', grade: 'CEA', rosterOrder: 2, createdAt: at }],
                submissions: [{ id: 'T. Bibi', currentRevision: 1, firstAcceptedAt: at,
                    updatedAt: at, days: { ...rest, [D0]: { mode: 'all_day' } } }],
            } };
        }, { D0, rest, at });
    };
    const reads = (page) => page.evaluate(() => (window.__E2E || {}).docReads || 0);

    test('a slow earlier read never paints over a faster later one (v21.54)', async ({ page }) => {
        // THE GUARD THAT THE WEEK CHECK IS NOT. `selectedWeek !== weekEnding` compares the WEEK, so
        // two reads of the same week both pass it — and since v21.48 there are three ways to start
        // one (Refresh, the visibility refetch, a week press). Press Refresh, switch app, come
        // back: two in flight, and if the first lands last the page paints the OLDER snapshot and
        // stamps it with the NEWER "as at" time. A page that is behind is a nuisance; a page that
        // is behind while saying it is current is the one thing this feature must never be.
        //
        // Built from the fixture's own levers: `docsByPath` and `docsDelayMs` are both read at CALL
        // time, so read A captures the old rows and a long delay, and read B — started immediately
        // after, with the delay dropped and the rows replaced — captures the new rows and returns
        // first. That is exactly the interleaving, made deterministic.
        await seedWorkspace(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
        const sunday = page.locator('.ot-day-panel[data-date="2026-08-30"]');
        await expect(sunday).toContainText('Available');
        // v1 is on screen: T. Bibi offered the Sunday, so they sit under Available.
        await expect(sunday.locator('.ot-section').first()).toContainText('T. Bibi');

        await page.evaluate(() => { window.__E2E.docsDelayMs = 1500; });
        await page.locator('.ot-refresh-btn').click();                       // read A — slow, v1
        await page.evaluate(({ at, dates }) => {
            window.__E2E.docsDelayMs = 0;
            // v2: the same member has withdrawn the Sunday offer. One observable difference, in
            // the section a clerk reads first.
            window.__E2E.docsByPath.submissions = [{
                id: 'T. Bibi', currentRevision: 1, firstAcceptedAt: at, updatedAt: at,
                days: Object.fromEntries(dates.map(d => [d, { mode: 'unavailable' }])),
            }];
        }, { at: Date.parse('2026-08-16T08:00:00Z'), dates: weekDates(W.weekStart) });
        // Read B comes through the OTHER door — the horizon's own button for the same week.
        // Deliberately not a second press of Refresh: that button disables itself on the first
        // press, so re-pressing it starts nothing and the test would pass against code with no
        // guard at all (measured — the mutation survived until this line changed). The reviewer's
        // real second door is a week press, and it is one of three routes into the same read.
        await page.locator('[data-open="2026-09-05"]').click();             // read B — fast, v2

        // B lands first and paints: nobody is available on the Sunday any more.
        await expect(sunday.locator('.ot-section').first()).toContainText('Nobody');
        // Now A lands, carrying v1. It must be discarded — and the test waits for A to have LANDED,
        // where it slept 2,200ms past a 1,500ms delay (test audit, 7 Nov 2026): a sleep that ends
        // before a slow runner delivers A asserts the guard against a page A never reached, and passes
        // with the guard gone. Every read started so far has answered once the settled count catches
        // the started one (e2e/fixtures.js), and the paint A would make follows its last read in the
        // same microtasks — so from here the page shows whatever A was allowed to leave it showing.
        await waitForReadsToLand(page, 'read A never landed');
        await expect(sunday.locator('.ot-section').first(),
            'the superseded read repainted the older answer over the newer one').toContainText('Nobody');
        await expect(sunday.locator('.ot-section').first()).not.toContainText('T. Bibi');
    });

    test('Refresh says it is working, so the second press is not invited', async ({ page }) => {
        await seedWorkspace(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
        await page.evaluate(() => { window.__E2E.docsDelayMs = 900; });
        const btn = page.locator('.ot-refresh-btn');
        await btn.click();
        await expect(btn).toBeDisabled();
        await expect(btn).toHaveText(/Refreshing/);
        // And it comes back by itself — the repaint replaces the button, so nothing has to reset it.
        await expect(page.locator('.ot-refresh-btn')).toBeEnabled({ timeout: 5000 });
        await expect(page.locator('.ot-refresh-btn')).toHaveText('Refresh');
    });

    test('Refresh re-reads the week and keeps the day lens', async ({ page }) => {
        // The workspace is a one-shot snapshot and answers keep arriving up to the deadline, so
        // without this button the only route to current data was leaving the week and coming back
        // — which also threw away the day the reviewer was looking at. Both halves are asserted:
        // the re-read (the read counter moves) and the lens surviving it (the same single panel).
        await seedWorkspace(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
        const base = await reads(page);

        // Narrow to one day. A pure repaint — the lens must not cost a read.
        await page.locator(`.ot-glance-day[data-glance="${D0}"]`).click();
        await expect(page.locator('.ot-day-panel[data-date]:not([hidden])')).toHaveCount(1);
        expect(await reads(page), 'a lens change is a repaint, never a fetch').toBe(base);

        // Every panel drawn BEFORE the refresh is marked, so the repaint is seen to happen rather than
        // assumed to have: the lens checks below hold just as well on the old panels, and the 100ms
        // sleep that stood here ("let the repaint land") could end before it (test audit, 7 Nov 2026).
        await page.evaluate(() => document.querySelectorAll('#otWeekContent .ot-day-panel')
            .forEach(p => { /** @type {HTMLElement} */ (p).dataset.e2eBeforeRefresh = '1'; }));
        await page.locator('.ot-refresh-btn').click();
        // Polled: the roster read is only issued once the first two resolve, so the count settles
        // a beat after the click. The final value is exact — more would mean a doubled handler.
        await expect.poll(() => reads(page),
            { message: 'Refresh must actually re-read (participants + submissions + roster)' })
            .toBe(base + 3);
        await expect(page.locator('#otWeekContent [data-e2e-before-refresh]'),
            'the refresh repainted the week').toHaveCount(0);
        // The lens survived the round trip: still one panel, and it is the chosen day.
        await expect(page.locator('.ot-day-panel[data-date]:not([hidden])')).toHaveCount(1);
        await expect(page.locator('.ot-day-panel[data-date]:not([hidden])')).toHaveAttribute('data-date', D0);
        await expect(page.locator(`.ot-glance-day[data-glance="${D0}"]`))
            .toHaveAttribute('aria-pressed', 'true');
    });

    test('returning to a freshly-fetched tab does NOT buy a read', async ({ page }) => {
        // The debounce half of the visibility refetch. The positive half (a genuinely stale tab
        // re-reads) is not reachable from a spec — the timestamp lives in a closure and the
        // debounce is a minute — so the guard pinned here is the one that protects Firestore:
        // a reviewer flicking between apps must not generate a read per glance.
        await seedWorkspace(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
        const base = await reads(page);
        // Read where a refetch WOULD start, not 250ms later (test audit, 7 Nov 2026). The handler's
        // refetch begins its reads synchronously — refreshIfStale → renderWeekDetail →
        // loadWeekDetail → getDocs, with no await before them — so a read it was going to start is
        // counted by the time `dispatchEvent` returns; the second count, a task later, also catches
        // one started after a microtask hop. A sleep proved neither, and passed on a page whose
        // handler had not run yet.
        const counted = await page.evaluate(() => new Promise(resolve => {
            document.dispatchEvent(new Event('visibilitychange'));
            const atReturn = /** @type {any} */ (window).__E2E.docReads || 0;
            setTimeout(() => resolve({ atReturn, aTaskLater: /** @type {any} */ (window).__E2E.docReads || 0 }), 0);
        }));
        expect(counted, 'a visibility flick inside the debounce must not re-read').toEqual({ atReturn: base, aTaskLater: base });
    });

    test('a dirty form arms the leave-page warning; a clean one does not', async ({ page }) => {
        // The browser's own beforeunload dialog cannot be scripted, but its CONTRACT can: the
        // handler must call preventDefault on a cancelable event exactly when unsent answers
        // exist. Both directions matter — arming it while clean nags every navigation, and that
        // teaches people to click through the one warning that is real.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        const armed = () => page.evaluate(() => {
            const e = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(e);
            return e.defaultPrevented;
        });
        expect(await armed(), 'an untouched form must not warn on leave').toBe(false);
        await page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }).click();
        expect(await armed(), 'unsent answers must arm the warning').toBe(true);
    });

    test('signing out with unsent answers asks first, and a Cancel keeps the session', async ({ page }) => {
        // Overtime signed out BEFORE asking (v24.52, page-session.js) — on a phone the answers
        // went without a word, because the leave-page warning above is suppressed there.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }).click();
        await page.locator('#navMenuBtn').click();
        await page.locator('#navSignOutBtn').click();
        const dialog = page.locator('.dialog-overlay').last();
        await expect(dialog).toContainText('If you sign out now they will be lost.');
        await dialog.locator('.dialog-btn-cancel').click();
        await expect(page.locator('.dialog-overlay')).toHaveCount(0);
        expect(await page.evaluate(() => localStorage.getItem('myb_admin_session')),
            'a declined sign-out must leave the session').not.toBeNull();
        await expect(page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }),
            'and the answer is still on the form').toBeChecked();
    });

    test('unsent answers are asked about before a drawer pill or the About panel\'s link leaves (iPhone audit, Nov 2026)', async ({ page }) => {
        // The page called warnOnUnload alone — the browser's own prompt, which a phone never shows — so
        // any drawer pill or About-panel link dropped a half-filled form without a word.
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        const answer = page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' });
        await answer.click();
        const question = page.getByText('Your unsaved changes on this page will be lost.', { exact: true });

        await page.locator('#navMenuBtn').click();
        await page.locator('.nav-panel-pill--calendar').click();
        await expect(question).toBeVisible();
        await page.getByRole('button', { name: 'Keep editing' }).click();
        await expect(question).toBeHidden();
        await expect(page, 'Cancel keeps the page').toHaveURL(/overtime\.html/);
        // A closed dialog stays in the page for 500ms so it can fade, and the next question builds a new
        // one; ask again before it has gone and the page holds two copies of the same words, which the
        // text lookup above refuses (the Admin specs met it first). A fast machine asks inside the 500ms.
        await expect(page.locator('.dialog-overlay'), 'the closed dialog has left the page').toHaveCount(0);

        await page.locator('#navPanelBrand').click();   // the drawer is still open: its head opens About
        await page.locator('#iconLightbox').getByRole('link', { name: 'Calendar', exact: true }).click();
        await expect(question).toBeVisible();
        await page.getByRole('button', { name: 'Keep editing' }).click();
        await expect(question).toBeHidden();
        await expect(page).toHaveURL(/overtime\.html/);
        await expect(answer, 'and the answer is still on the form').toBeChecked();
    });

    test('for a pure reviewer, `ready` means the workspace — not a loading line', async ({ page }) => {
        // The horizon auto-opens the week being planned, and until v21.48 it did so un-awaited: the
        // `ready` mark landed while the detail reads were still in flight, so the App Speed card
        // timed a "Loading availability…" line as a usable page. With every collection read held
        // open for 400ms, an honest mark cannot land less than 400ms after DOMContentLoaded —
        // and the un-awaited version lands almost on top of it.
        await seedWorkspace(page);
        await page.addInitScript(() => {
            window.__E2E = { ...(window.__E2E || {}), docsDelayMs: 400 };
        });
        await page.goto('/overtime.html');
        await expect(page.locator('#otWeekContent')).toContainText('T. Bibi');
        await expect.poll(() => page.evaluate(() => performance.getEntriesByName('myb-page-ready').length),
            { message: 'a reviewer load must still produce the mark' }).toBeGreaterThan(0);
        const t = await page.evaluate(() => ({
            ready: performance.getEntriesByName('myb-page-ready')[0]?.startTime ?? null,
            dcl:   performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd ?? null,
        }));
        expect(t.ready, 'the mark must wait for the workspace the reads were still building')
            .toBeGreaterThan(t.dcl + 400);
    });
});

test.describe('the v20.75 review fixes, each pinned in a browser', () => {
    const D = ['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'];
    /** Roster overrides giving the week a NIGHT duty (dispatcher shape) and a plain rest day. */
    const OVR = [
        { id: 'o1', memberName: 'G. Miller', date: D[2], type: 'shift',      value: '22:00-07:00', note: '', source: 'manual' },
        { id: 'o2', memberName: 'G. Miller', date: D[4], type: 'correction', value: 'RD',          note: '', source: 'manual' },
        // A plain SAME-DAY duty as the control case. An override, not the base roster: the base
        // for this member/week is SPARE (no times), which would make the control assert nothing.
        { id: 'o3', memberName: 'G. Miller', date: D[6], type: 'shift',      value: '15:15-23:55', note: '', source: 'manual' },
    ];
    const winOver = (over = {}) => ({ ...W, phase: 'FINAL_OPEN',
        participant: { grade: 'CEA', rosterOrder: 2 }, submission: null, ...over });

    async function stubWithRoster(page, windows, docs) {
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, docs);
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows }),
        }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }),
        }));
    }

    test('an overnight duty offers no anchor the server would refuse', async ({ page }) => {
        // Dispatchers are the only grade rostered across midnight. Before v20.75 a 22:00–07:00 day
        // offered "Before & after duty" — whose stored answer (until 22:00 > from 07:00) the server
        // refuses as inverted — and "After 07:00", which describes a morning the duty itself owns.
        // The button was pressable and every press ended in a failed submit.
        await seedSession(page, 'G. Miller');
        await stubWithRoster(page, [winOver()], OVR);
        await page.goto('/overtime.html');
        const night = page.locator(`[data-day="${D[2]}"]`);
        await night.waitFor();
        const offered = await night.locator('[data-mode]').allTextContents();
        expect(offered).toContain('Before 22:00');     // the pre-duty gap is real and stays
        expect(offered).not.toContain('After 07:00');
        expect(offered).not.toContain('Before & after duty');
        // An ordinary same-day duty is untouched — the fix narrows the overnight case only.
        const late = page.locator(`[data-day="${D[6]}"]`);
        expect(await late.locator('[data-mode]').allTextContents()).toContain('Before & after duty');
    });

    test('the willingness tick is withheld only where the day already reaches 12 rostered hours', async ({ page }) => {
        // The owner's rule end-to-end (v20.83's gate, inherited by the v21.24 tick): a 12-hour RDW
        // already agreed as extra withholds the question on THAT day, while a spare day and an
        // ordinary duty keep it. Driven through the real roster loader — override read,
        // resolveEffectiveShift, span maths — not a stubbed ctx.
        await seedSession(page, 'G. Miller');
        const twelve = [...OVR,
            { id: 'o4', memberName: 'G. Miller', date: D[3], type: 'rdw', value: '09:00-21:00', note: '', source: 'manual' }];
        await stubWithRoster(page, [winOver()], twelve);
        await page.goto('/overtime.html');
        await page.locator(`[data-day="${D[3]}"]`).waitFor();

        // The tick only exists once a day has an AVAILABLE answer, so each day is answered first.
        // That is the contract, not an inconvenience: it is a refinement of an answer, so a form
        // with seven unanswered days must show none of them.
        await expect(page.locator('[data-fulltwelve]')).toHaveCount(0);
        for (const d of [D[0], D[3], D[6]]) {
            const first = page.locator(`[data-day="${d}"] .ot-mode`).nth(1);   // anything but "Not available"
            await first.click();
        }
        await expect(page.locator(`[data-day="${D[3]}"] [data-fulltwelve]`)).toHaveCount(0);
        // A spare day (no times) and an 8.7-hour duty both leave headroom, so both ask it.
        await expect(page.locator(`[data-day="${D[0]}"] [data-fulltwelve]`)).toHaveCount(1);
        await expect(page.locator(`[data-day="${D[6]}"] [data-fulltwelve]`)).toHaveCount(1);

        // And "Not available" takes it away again — the server refuses that pairing, so the client
        // must not be able to build it.
        await page.locator(`[data-day="${D[0]}"] [data-mode="unavailable"]`).click();
        await expect(page.locator(`[data-day="${D[0]}"] [data-fulltwelve]`)).toHaveCount(0);

        // The retired mode is offered NOWHERE — the split, end to end.
        await expect(page.locator('[data-mode="twelve_hours"]')).toHaveCount(0);

        // ── "ALL DAY" APPEARS ONLY WHERE IT IS NOT A DUPLICATE (v21.22, owner) ──────────────────
        //
        // On a normal worked day "Any time around my shift" and "Before & after duty" said the
        // same thing to a clerk, so the roster-relative one is withheld there — the day's
        // both-sides answer is before_after, which stores the declared times. A spare day keeps
        // "All day": it has no boundary to anchor before_after to.
        await expect(page.locator(`[data-day="${D[0]}"] [data-mode="all_day"]`))
            .toHaveText('All day');
        await expect(page.locator(`[data-day="${D[6]}"] [data-mode="all_day"]`))
            .toHaveCount(0);
        await expect(page.locator(`[data-day="${D[6]}"] [data-mode="before_after"]`))
            .toHaveCount(1);

        // The standing cap note renders once, above the day list, on an open form. It sets the
        // ceiling the tick refers to, so "a full 12-hour day" on a row below means something exact.
        await expect(page.locator('.ot-cap-note')).toHaveText(/never planned past 12 hours in total/);
    });

    test('the willingness tick survives a change of WINDOW, and dies with "not available" (v21.24)', async ({ page }) => {
        // The whole point of the split is that the two answers are independent. Moving the window
        // must not silently retract "and I would go long" — the member said that about the DAY, and
        // nothing they just pressed contradicts it. A silent reset here would be exactly the class
        // of defect this form is careful about everywhere else, and it is invisible: the tick simply
        // is not ticked any more, on a row they have already dealt with.
        await seedSession(page, 'G. Miller');
        await stubWithRoster(page, [winOver()], OVR);
        await page.goto('/overtime.html');
        const day = page.locator(`[data-day="${D[6]}"]`);            // a plain 15:15–23:55 duty
        await day.waitFor();

        await day.locator('[data-mode="before"]').click();
        await day.locator('[data-fulltwelve]').check();
        await expect(day.locator('[data-fulltwelve]')).toBeChecked();

        // Change the window: the tick stays.
        await day.locator('[data-mode="before_after"]').click();
        await expect(day.locator('[data-fulltwelve]')).toBeChecked();

        // Go unavailable: the control goes entirely.
        await day.locator('[data-mode="unavailable"]').click();
        await expect(day.locator('[data-fulltwelve]')).toHaveCount(0);

        // Come back to an available answer: it is NOT silently remembered, because leaving the day
        // unavailable genuinely retracted it — the answer that carried it no longer exists.
        await day.locator('[data-mode="before_after"]').click();
        await expect(day.locator('[data-fulltwelve]')).not.toBeChecked();
    });

    test('the day rows speak admin\'s state grammar — cream over a changed saved answer (v20.83)', async ({ page }) => {
        // Green = recorded, gold = chosen but nothing saved yet, CREAM = about to overwrite a
        // saved answer. The classes are asserted (page-css-parity proves they are styled); the
        // paint itself is locked by the visual baselines.
        await seedSession(page, 'G. Miller');
        const saved = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        delete saved[D[1]];   // one day deliberately unanswered
        const days = { ...saved };
        await stubWithRoster(page, [winOver({ submission: { currentRevision: 1, days } })], OVR);
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();

        // Wait — a saved week is seven answers; the fixture leaves D[1] out, so six saved.
        await expect(page.locator(`[data-day="${D[0]}"]`)).toHaveClass(/ot-day--saved/);
        await expect(page.locator(`[data-day="${D[1]}"]`)).not.toHaveClass(/ot-day--saved|ot-day--set|ot-day--changed/);

        // Choosing on the unanswered day → gold "ready to save", never cream: nothing is overwritten.
        await page.locator(`[data-day="${D[1]}"] [data-mode="all_day"]`).click();
        await expect(page.locator(`[data-day="${D[1]}"]`)).toHaveClass(/ot-day--set/);

        // Changing a SAVED day → cream, the same "you are about to overwrite something recorded"
        // admin's week grid wears for exactly this.
        await page.locator(`[data-day="${D[0]}"] [data-mode="all_day"]`).click();
        await expect(page.locator(`[data-day="${D[0]}"]`)).toHaveClass(/ot-day--changed/);

        // Re-choosing the saved mode reads as untouched again — key order and structural equality,
        // so a member who wanders and returns is not left under a warning tint.
        await page.locator(`[data-day="${D[0]}"] [data-mode="unavailable"]`).click();
        await expect(page.locator(`[data-day="${D[0]}"]`)).toHaveClass(/ot-day--saved/);
    });

    // Whole-app review, Oct 2026: the custom-time boxes updated the answer but never the row, so an
    // edited saved range kept its green "recorded" tint while holding an unsaved change.
    test('editing a saved custom time turns the row cream, and putting it back turns it green', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const saved = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        saved[D[0]] = { mode: 'custom', start: '06:00', end: '10:00', nextDay: false };   // the server always stores nextDay
        await stubWithRoster(page, [winOver({ submission: { currentRevision: 1, days: saved } })], OVR);
        await page.goto('/overtime.html');
        const row = page.locator(`[data-day="${D[0]}"]`);
        await expect(row).toHaveClass(/ot-day--saved/);
        const end = row.locator('.ot-custom-input[data-which="end"]');
        await end.fill('12:00');
        await end.blur();
        await expect(row).toHaveClass(/ot-day--changed/);
        await expect(row).not.toHaveClass(/ot-day--saved/);
        await end.fill('10:00');
        await end.blur();
        await expect(row).toHaveClass(/ot-day--saved/);
    });

    // AN EDIT, NOT A NEW TIME (edit-sequence tests, 25 Nov 2026): a saved 10:00 with its last digit deleted is what is
    // left of it, "10:0". Read as a time with a zero dropped it was 01:00 — a valid finish, so the day would have
    // become 06:00 to 01:00 overnight. It stays unfinished, and the day is no longer the saved one.
    test('a digit deleted from a saved custom time leaves it unfinished, never another time', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const saved = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        saved[D[0]] = { mode: 'custom', start: '06:00', end: '10:00', nextDay: false };
        await stubWithRoster(page, [winOver({ submission: { currentRevision: 1, days: saved } })], OVR);
        await page.goto('/overtime.html');
        const row = page.locator(`[data-day="${D[0]}"]`);
        await expect(row).toHaveClass(/ot-day--saved/);
        const end = row.locator('.ot-custom-input[data-which="end"]');
        await end.click();
        await end.press('End');
        await end.press('Backspace');
        await end.blur();
        await expect(end, 'what is left of 10:00 stays as it is').toHaveValue('10:0');
        await expect(row).not.toHaveClass(/ot-day--saved/);
        // Delete at the FRONT leaves what LOOKS like a whole time (external review of v26.87): "0:00" is not 00:00, a
        // midnight finish nobody chose. Read as every time box reads one that is left (`readClockBox`).
        await end.fill('10:00');
        await end.blur();
        await expect(row).toHaveClass(/ot-day--saved/);
        await end.click();
        await end.press('Home');
        await end.press('Delete');
        await end.blur();
        await expect(end, 'what is left of 10:00 is not midnight').toHaveValue('0:00');
        await expect(row).not.toHaveClass(/ot-day--saved/);
    });

    // THE SAME MEANING READS THE SAME ON BOTH PAGES (owner, Nov 2026). Admin's week grid has two gold
    // washes: a row TICKED with no type yet (8% — it saves nothing until it has one) and a row READY TO
    // SAVE (20%). An answer chosen here and not yet submitted is the second; a Sunday release request on a
    // day still to answer is the first — staged, but Submit sends nothing until the day has an answer. They
    // wore the 8% wash alike. Read off both pages, because a check of the stylesheets cannot see a rule
    // that loses to another, and nothing else here can see the colour at all.
    test('a day reads as Admin\'s row does for the same meaning — an unsent answer is "ready to save", a Sunday request alone "ticked, no type"', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        // A worked Sunday, so the release question is asked of it.
        await stubWithRoster(page, [winOver()], [{ id: 's1', memberName: 'G. Miller', date: D[0], type: 'rdw', value: '08:00-16:00', note: '', source: 'manual' }]);
        await page.goto('/overtime.html');
        /** Background and edge once the row's transitions have run. @param {import('@playwright/test').Locator} loc */
        const paint = (loc) => loc.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished))
            .then(() => ({ wash: getComputedStyle(el).backgroundColor, edge: getComputedStyle(el).borderLeftColor })));
        const sunday = page.locator(`[data-day="${D[0]}"]`), monday = page.locator(`[data-day="${D[1]}"]`);
        await sunday.locator('.ot-release-box').check();
        await expect(sunday, 'premise: the request alone is staged').toHaveClass(/ot-day--set/);
        await expect(sunday, 'and is not an answer').not.toHaveClass(/ot-day--answered/);
        await monday.locator('[data-mode="unavailable"]').click();
        await expect(monday).toHaveClass(/ot-day--set/);
        await expect(monday).toHaveClass(/ot-day--answered/);
        await page.mouse.move(1, 1);
        const requestAlone = await paint(sunday), answered = await paint(monday);
        expect(answered.wash, 'premise: the two read differently here').not.toBe(requestAlone.wash);

        // Admin, the same member: one row ticked, another given a type.
        await page.goto('/admin.html');
        await page.waitForSelector('.day-row', { timeout: 10000 });
        const rows = page.locator('.day-row:not(.today):not(.has-override)');
        const ticked = rows.nth(1), ready = rows.nth(2);
        await ticked.locator('.day-cb').check();
        await ready.locator('.day-cb').check();
        await ready.locator('.pill-rdw').click();
        await expect(ticked).toHaveClass(/\bselected\b/);
        await expect(ready).toHaveClass(/\bactive\b/);
        await page.mouse.move(1, 1);
        expect(answered, 'an answer ready to submit wears Admin\'s ready-to-save wash and edge').toEqual(await paint(ready));
        expect(requestAlone, 'a request alone wears Admin\'s ticked-no-type wash and edge').toEqual(await paint(ticked));
    });

    test('re-pressing a saved anchored answer keeps it, even when the roster lost its time', async ({ page }) => {
        // The stale note says "change it if that no longer suits", inviting a tap on the selected
        // pill. Before v20.75 that tap rebuilt the answer from the CURRENT roster — a rest day, no
        // times — producing until:'' and a server refusal on a day that still rendered as answered.
        await seedSession(page, 'G. Miller');
        const saved = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        saved[D[4]] = { mode: 'before', until: '15:15' };
        await stubWithRoster(page,
            [winOver({ submission: { currentRevision: 1, days: saved } })], OVR);
        /** @type {any[]} */
        const bodies = [];
        await page.route('**/submitOvertimeAvailability', r => {
            bodies.push(JSON.parse(r.request().postData() || '{}'));
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, revision: 2, noop: false, phase: 'FINAL_OPEN', serverNow: NOW }) });
        });
        await page.goto('/overtime.html');
        const rest = page.locator(`[data-day="${D[4]}"]`);
        await rest.waitFor();
        await rest.locator('[aria-checked="true"]').click();
        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('submitted');
        expect(bodies[0].days[D[4]], 'the saved boundary survives the re-press')
            .toEqual({ mode: 'before', until: '15:15' });
    });

    test('a validation refusal names the day and walks there — never the connection', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        await stubWithRoster(page, [winOver()], []);
        await page.route('**/submitOvertimeAvailability', r => r.fulfill({
            status: 400, contentType: 'application/json',
            body: JSON.stringify({ error: 'bad-time', date: D[3] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 7; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await page.locator('.ot-submit').click();
        const feedback = page.locator('.ot-feedback');
        await expect(feedback).toContainText('Wed 2 Sep');
        await expect(feedback).not.toContainText('connection');
        // And the page walked to the day the message names — the two must agree.
        await expect(page.locator(`[data-day="${D[3]}"] .ot-mode`).first()).toBeFocused();
    });

    test('submit another week, press Back — its row now tells the truth', async ({ page }) => {
        // renderMine re-renders the week list from the window objects fetched at page load; until
        // v20.75 a successful submit never updated them, so the row for the week just submitted
        // read "Not submitted yet" seconds after the member watched it succeed.
        await seedSession(page, 'G. Miller');
        const w2 = winOver({ weekEnding: '2026-09-12', weekStart: '2026-09-06',
            finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') });
        await stubWithRoster(page, [winOver(), w2], []);
        await page.route('**/submitOvertimeAvailability', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, revision: 1, created: true, phase: 'FINAL_OPEN', serverNow: NOW }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await page.locator('[data-openweek="2026-09-12"]').click();
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 7; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('submitted');
        await page.locator('.ot-back-to-list').click();
        const row = page.locator('.ot-week-row').first();
        await expect(row).toContainText('Submitted — you can still change it');
        await expect(row).not.toContainText('Not submitted yet');
    });

    test('an overnight range says which day it belongs to', async ({ page }) => {
        // Settled by the owner, Aug 2026: a day's answer is about a duty STARTING that day. The app
        // always behaved that way — answers are keyed by date, `nextDay` is derived, and the roster
        // anchors night turns to their start day — and said so nowhere, which left an ordinary
        // entry looking self-contradictory: Friday 22:00–02:00 beside Saturday "Not available" is
        // coherent under this rule and an obvious mistake under the other. A member with no way to
        // tell which they were being asked for would reasonably enter the small hours twice.
        //
        // The hint used to read "Ends the next day" — true, and an answer to a question nobody was
        // asking.
        await seedSession(page, 'G. Miller');
        await stubWithRoster(page, [winOver()], []);
        await page.goto('/overtime.html');
        const day = page.locator(`[data-day="${D[0]}"]`);
        await day.waitFor();
        await day.getByRole('radio', { name: 'Custom times' }).click();
        await day.locator('[data-which="start"]').fill('22:00');
        await day.locator('[data-which="end"]').fill('02:00');
        await day.locator('[data-which="end"]').blur();
        const hint = day.locator('.ot-custom-hint');
        await expect(hint).toContainText('still this day\'s answer');
        // A same-day range says nothing — the rule only needs stating where it could be doubted,
        // and a hint on every custom entry would be noise that trains people past it.
        await day.locator('[data-which="end"]').fill('23:00');
        await day.locator('[data-which="end"]').blur();
        await expect(hint).toHaveText('');
    });

    test('desktop custom times sit beside the day, not under its name', async ({ page }) => {
        // The v20.74 day-row grid gave every child except .ot-custom an explicit column, so the
        // From/To inputs auto-placed bottom-left into a 190px label column. Geometry, not CSS text:
        // that is the only form the defect is visible in.
        await page.setViewportSize({ width: 1440, height: 1000 });
        await seedSession(page, 'G. Miller');
        await stubWithRoster(page, [winOver()], []);
        await page.goto('/overtime.html');
        const day = page.locator('.ot-day').first();
        await day.waitFor();
        await day.getByRole('radio', { name: 'Custom times' }).click();
        const head = await day.locator('.ot-day-head').boundingBox();
        const custom = await day.locator('.ot-custom').boundingBox();
        expect(custom.x, 'the custom row starts after the label column')
            .toBeGreaterThanOrEqual(head.x + head.width);
    });

    test('a saved form wears the saved tint, not the "about to overwrite" one', async ({ page }) => {
        // The day-row STATE GRAMMAR (v20.83) — the one borrowed from admin's Change-a-Shift week:
        // plain / gold `set` / cream `changed` / green `saved`. It had no test at all, which is how
        // the reconcile path came to be missing its repaint at v20.85: the mechanism the two paths
        // share was never pinned in either of them.
        //
        // Cream is the tint that says "you are about to overwrite something recorded". Leaving it up
        // after a successful save is the page contradicting the sentence beside it, and neither the
        // feedback assertion above nor the visual baseline (which captures an UNANSWERED form) can
        // see the difference — the words are right in both builds.
        await seedSession(page, 'G. Miller');
        const saved = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        await stubWithRoster(page, [winOver({ submission: { currentRevision: 1, days: saved } })], []);
        await page.route('**/submitOvertimeAvailability', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, revision: 2, noop: false, phase: 'FINAL_OPEN', serverNow: NOW }) }));
        await page.goto('/overtime.html');
        const day = page.locator(`[data-day="${D[0]}"]`);
        await day.waitFor();
        // Every row starts `saved` — the form opened on exactly what the server holds.
        await expect(page.locator('.ot-day--saved')).toHaveCount(7);
        // Change one, and only that one goes cream. `changed` and `saved` are different answers and
        // a repaint that painted the whole week either way would still satisfy a bare count.
        await day.getByRole('radio', { name: 'All day', exact: true }).click();
        await expect(day).toHaveClass(/ot-day--changed/);
        await expect(page.locator('.ot-day--saved')).toHaveCount(6);
        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('submitted');
        await expect(page.locator('.ot-day--changed'), 'the overwrite warning must clear on save')
            .toHaveCount(0);
        await expect(page.locator('.ot-day--saved')).toHaveCount(7);
    });

    test('a timed-out submission that DID save clears the tint too', async ({ page }) => {
        // The other half of the same mechanism, and the path that needs it most: this is the one
        // that tells somebody their form saved after they had every reason to believe it had not.
        // Until v20.85 it updated the revision and said so while leaving all seven rows cream.
        //
        // Reaching it needs the client's own 65s budget to expire — a route that never answers plus
        // a fake clock, because the budget is a constant and no lever shortens it. `install` is
        // pinned to the same instant the stubs report as `serverNow`, so the corrected clock lands
        // where the app already expects and no deadline moves under the test.
        await page.clock.install({ time: new Date(NOW) });
        await seedSession(page, 'G. Miller');
        const saved = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        const head = { currentRevision: 2, days: { ...saved, [D[0]]: { mode: 'all_day' } },
            lastMutationId: null };
        let submits = 0;
        await page.addInitScript(() => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] };
        });
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [{ ...W, phase: 'FINAL_OPEN',
                participant: { grade: 'CEA', rosterOrder: 2 },
                // The RE-READ carries the mutation id the client is holding, which is what makes
                // this "your earlier submission did save" rather than "it never arrived".
                submission: submits ? { ...head, lastMutationId: sentId } : { currentRevision: 1, days: saved } }] }),
        }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        /** @type {string} */
        let sentId = '';
        // Accept the request, record its id, and NEVER answer — exactly what a request that reaches
        // a working server on a dying connection looks like from the phone.
        await page.route('**/submitOvertimeAvailability', r => {
            submits += 1;
            sentId = JSON.parse(r.request().postData() || '{}').clientMutationId;
        });
        await page.goto('/overtime.html');
        const day = page.locator(`[data-day="${D[0]}"]`);
        await day.waitFor();
        await day.getByRole('radio', { name: 'All day', exact: true }).click();
        await expect(day).toHaveClass(/ot-day--changed/);
        await page.locator('.ot-submit').click();
        // The request must have REACHED the route before the budget runs out. Jumped at once, the 65s
        // timer could fire first, and the re-read rightly said "it never reached the server" (seen 1
        // run in 290 under load, desktop audit, Nov 2026). Not a sleep: the count is the condition.
        await expect.poll(() => submits, 'the submit reached the server stub').toBe(1);
        await page.clock.fastForward(70_000);            // past the 65s budget
        await expect(page.locator('.ot-feedback')).toContainText('did save');
        await expect(page.locator('.ot-day--changed'), 'told it saved, so nothing is pending')
            .toHaveCount(0);
        await expect(page.locator('.ot-day--saved')).toHaveCount(7);
    });

    test('a page re-woken near a deadline that has passed re-reads and closes the form', async ({ page }) => {
        // shouldResyncClock existed untested-in-anger since v20.69 with nothing calling it: a form
        // opened at 11:50 still said "open" at 12:05. The realistic arrival of that moment is a
        // pocketed phone re-woken, so the trigger is visibility, and the re-render happens only
        // when a phase genuinely moved — a half-filled form must not be wiped for a no-op.
        await seedSession(page, 'G. Miller');
        const nearDeadline = winOver({ finalDeadlineAt: NOW + 60_000 });   // 1 min away → in window
        let calls = 0;
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => {
            calls += 1;
            const w = calls === 1 ? nearDeadline : { ...nearDeadline, phase: 'CLOSED' };
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: NOW, windows: [w] }) });
        });
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await expect(page.locator('.ot-submit')).toBeVisible();

        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        // Nothing was submitted for this week (`winOver` has no submission), so the closed note says
        // so — never "Final availability recorded" above seven unanswered days (18 Nov 2026).
        await expect(page.locator('.ot-closed-note')).toContainText('Nothing was submitted for this week');
        expect(calls).toBeGreaterThanOrEqual(2);
    });

    test('a page re-woken long AFTER a deadline it slept through still re-reads and closes the form', async ({ page }) => {
        // Whole-app review, Nov 2026: the resync fired only within ±5 minutes of a deadline, so a form
        // opened a minute before it and re-woken twenty minutes later still said "open", Submit and
        // all. What matters is that a deadline PASSED since the state on screen was read.
        await seedSession(page, 'G. Miller');
        await page.clock.setFixedTime(new Date(NOW));
        const before = winOver({ finalDeadlineAt: NOW + 60_000 });
        let calls = 0;
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => {
            calls += 1;
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: calls === 1 ? NOW : NOW + 20 * 60_000,
                    windows: [calls === 1 ? before : { ...before, phase: 'CLOSED' }] }) });
        });
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await expect(page.locator('.ot-submit')).toBeVisible();

        await page.clock.setFixedTime(new Date(NOW + 20 * 60_000));   // twenty minutes in a pocket
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.locator('.ot-closed-note')).toContainText('Nothing was submitted for this week');
        expect(calls).toBeGreaterThanOrEqual(2);
    });

    test('a phase move that keeps the form open does NOT wipe what is typed into it', async ({ page }) => {
        // The audit's sharpest catch, and a defect I read past: the resync reloaded on ANY phase
        // move, justified by a comment about a week that has CLOSED. INITIAL_OPEN → FINAL_OPEN
        // leaves the form fully submittable, so there the reload destroyed work for nothing — and
        // the resync window is ±5 minutes of EITHER deadline, so the initial one triggers it most.
        //
        // The realistic shape: answer five days at 11:58, pocket the phone, reopen at 12:02.
        await seedSession(page, 'G. Miller');
        const w = { ...W, phase: 'INITIAL_OPEN', participant: { grade: 'CEA', rosterOrder: 2 },
            submission: null, initialDeadlineAt: NOW + 60_000 };   // 1 min away → inside the window
        let calls = 0;
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => {
            calls += 1;
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: NOW,
                    windows: [calls === 1 ? w : { ...w, phase: 'FINAL_OPEN' }] }) });
        });
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 5; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await expect(page.locator('.ot-submit')).toContainText('2 days still to answer');

        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        // The head TOOK the new phase — so this is not passing merely because the resync never ran.
        await expect(page.locator('.ot-form-dates')).toContainText('Answers were due');
        // The final window is the one phase whose sentence is a WARNING, so it is the one that
        // still prints one (v23.84). The chip turns with it.
        await expect(page.locator('.ot-form-phase')).toContainText('may not fit');
        await expect(page.locator('.ot-phase-chip')).toHaveText('Still open');
        expect(calls, 'the server was genuinely re-read').toBeGreaterThanOrEqual(2);
        // …and the five answers are still there.
        await expect(page.locator('.ot-submit')).toContainText('2 days still to answer');
        await expect(page.locator('.ot-day--set')).toHaveCount(5);
    });

    test('ANOTHER week changing phase does not wipe the form on screen', async ({ page }) => {
        // Adjacent weeks share deadline instants — every Tuesday 12:00 is one week's initial
        // deadline and the week before's final — so the resync fires for a week the member is not
        // looking at. It used to rebuild the card for that, taking five typed answers with it.
        await seedSession(page, 'G. Miller');
        const base = { ...W, phase: 'INITIAL_OPEN', participant: { grade: 'CEA', rosterOrder: 2 }, submission: null };
        const other = { ...base, weekEnding: '2026-09-12', weekStart: '2026-09-06',
            initialDeadlineAt: NOW + 60_000, finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') };
        let calls = 0;
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => {
            calls += 1;
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: NOW,
                    windows: [base, calls === 1 ? other : { ...other, phase: 'FINAL_OPEN' }] }) });
        });
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await trackEndpointUse(page, 'getMyOvertimeState');
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        for (let i = 0; i < 5; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect.poll(() => calls, 'the server was genuinely re-read').toBeGreaterThanOrEqual(2);
        // Asserting an ABSENCE — so wait until the decision it is about has been TAKEN, where this
        // slept 500ms to "give a rebuild time to start" (test audit, 7 Nov 2026). The resync decides
        // as soon as it has read the second answer, and a rebuild starts at once: `loadMine` puts up
        // "Loading your forms…" and calls the endpoint again before its first await. Both happen in
        // the microtasks after the body read, so once the page has finished with that body
        // (trackEndpointUse), a rebuild would already show here — the page's own count of calls is
        // read, not the route's, which only hears about a request after it has crossed to Playwright.
        await expect.poll(async () => (await endpointUse(page, 'getMyOvertimeState')).bodiesRead,
            { message: 'the resync never finished with its answer' }).toBeGreaterThanOrEqual(2);
        expect((await endpointUse(page, 'getMyOvertimeState')).calls, 'the card was not reloaded').toBe(2);
        expect(calls, 'the card was not reloaded').toBe(2);
        await expect(page.locator('.ot-day--set')).toHaveCount(5);
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
    });

    test('ANOTHER week changing phase DOES rebuild a CLEAN form, so the list rows are not stale', async ({ page }) => {
        // The other half of the test above (Sep 2026 re-review). Skipping the rebuild is only worth
        // it when there are answers to lose; with none, skipping it left the other week's list row
        // saying "Not submitted yet · Open" about a week that had closed.
        await seedSession(page, 'G. Miller');
        const base = { ...W, phase: 'INITIAL_OPEN', participant: { grade: 'CEA', rosterOrder: 2 }, submission: null };
        const other = { ...base, weekEnding: '2026-09-12', weekStart: '2026-09-06',
            initialDeadlineAt: NOW + 60_000, finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') };
        let calls = 0;
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => {
            calls += 1;
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: NOW,
                    windows: [base, calls === 1 ? other : { ...other, phase: 'CLOSED' }] }) });
        });
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        const row = page.locator('.ot-week-row', { has: page.locator('[data-openweek="2026-09-12"]') });
        await expect(row).toContainText('Not submitted yet');
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect.poll(() => calls, 'the card was rebuilt from a fresh read').toBeGreaterThanOrEqual(3);
        await expect(row).toContainText('Nothing was submitted');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
    });

    // overtime-ui-9: the two paths that keep the form (it absorbed its own move, or it holds unsent
    // answers) returned before anything else was painted, so an answered week that had just CLOSED
    // went on reading "Submitted — you can still change it · Open" beneath it.
    /** One Tuesday 12:00 the two weeks share: the answered week's LAST deadline. @param {any} page @param {boolean} onScreenMoves */
    async function answeredWeekCloses(page, onScreenMoves) {
        await seedSession(page, 'G. Miller');
        const onScreen = { ...W, phase: 'INITIAL_OPEN', participant: { grade: 'CEA', rosterOrder: 2 }, submission: null,
            ...(onScreenMoves ? { initialDeadlineAt: NOW + 60_000 } : {}) };
        const answered = { ...onScreen, weekEnding: '2026-08-29', weekStart: '2026-08-23', phase: 'FINAL_OPEN',
            initialDeadlineAt: NOW - 7 * 86_400_000, finalDeadlineAt: NOW + 60_000, submission: { currentRevision: 1, days: {} } };
        const reads = { calls: 0 };
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', (/** @type {any} */ r) => {
            reads.calls += 1;
            const windows = reads.calls === 1 ? [onScreen, answered]
                : [{ ...onScreen, phase: onScreenMoves ? 'FINAL_OPEN' : 'INITIAL_OPEN' }, { ...answered, phase: 'CLOSED' }];
            r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, serverNow: NOW, windows }) });
        });
        await page.route('**/getOvertimeManagerOverview', (/** @type {any} */ r) => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        const row = page.locator('.ot-week-row', { has: page.locator('[data-openweek="2026-08-29"]') });
        await expect(row).toContainText('Submitted — you can still change it');
        return { row, reads };
    }

    test('the form taking its own phase move in place still repaints the week that CLOSED beneath it (overtime-ui-9)', async ({ page }) => {
        const { row, reads } = await answeredWeekCloses(page, true);
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.locator('.ot-phase-chip'), 'the form took its move in place').toHaveText('Still open');
        await expect(row).toContainText('Submitted — now final');
        await expect(row.locator('[data-openweek]')).toHaveText('View');
        await expect(page.locator('.ot-history-title').first(), 'it moved to the closed list').toHaveText('Previous forms');
        expect(reads.calls, 'painted from the resync\'s own read — the form was not rebuilt').toBe(2);
    });

    test('a form holding unsent answers keeps them, and the week that CLOSED beneath it is repainted (overtime-ui-9)', async ({ page }) => {
        const { row, reads } = await answeredWeekCloses(page, false);
        for (let i = 0; i < 5; i++) await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(row).toContainText('Submitted — now final');
        expect(reads.calls, 'the card was not reloaded').toBe(2);
        await expect(page.locator('.ot-day--set')).toHaveCount(5);
    });

    test('a save that lands after another week was opened paints nothing under the new form (overtime-ui-15)', async ({ page }) => {
        // Submit on a slow connection, then open another week and Leave. The first form's save used to
        // land by painting the week lists — with a row for the week now on screen — under the new form.
        await seedSession(page, 'G. Miller');
        const w2 = winOver({ weekEnding: '2026-09-12', weekStart: '2026-09-06', finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') });
        await stubWithRoster(page, [winOver(), w2], []);
        /** @type {(v?: any) => void} */ let release = () => {};
        const held = new Promise((r) => { release = r; });
        await page.route('**/submitOvertimeAvailability', async (/** @type {any} */ r) => { await held; await r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, revision: 1, created: true, phase: 'FINAL_OPEN', serverNow: NOW }) }); });
        await trackEndpointUse(page, 'submitOvertimeAvailability');
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        for (let i = 0; i < 7; i++) await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('Saving');
        await page.locator('[data-openweek="2026-09-12"]').click();
        // Another week is a move within the page, so the in-page question, not the leave one (review, 22 Nov 2026).
        await expect(page.getByText('Discard your unsaved changes?', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
        await expect(page.locator('.ot-form-week')).toContainText('12 September 2026');
        await expect(page.locator('.ot-back-to-list')).toBeVisible();
        release();
        await expect.poll(async () => (await endpointUse(page, 'submitOvertimeAvailability')).bodiesRead,
            { message: 'the first form\'s save never landed' }).toBeGreaterThanOrEqual(1);
        await expect(page.locator('.ot-history'), 'no week list under a form that is not its own').toHaveCount(0);
        await expect(page.locator('.ot-form-week')).toContainText('12 September 2026');
    });

    test('answers the member chose to leave are not guarded while the next form loads (overtime-ui-15)', async ({ page }) => {
        // The old form's handle outlived its "Leave" until the next form's roster read returned, so
        // for that long the page still warned about answers that were no longer anywhere.
        await seedSession(page, 'G. Miller');
        const w2 = winOver({ weekEnding: '2026-09-12', weekStart: '2026-09-06', finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') });
        await stubWithRoster(page, [winOver(), w2], []);
        await page.goto('/overtime.html');
        const armed = () => page.evaluate(() => {
            const e = new Event('beforeunload', { cancelable: true });
            window.dispatchEvent(e);
            return e.defaultPrevented;
        });
        const hold = (/** @type {boolean} */ on) => page.evaluate((v) => { /** @type {any} */ (window).__E2E.docsHeld = v; }, on);
        for (const [leave, lands] of [[() => page.locator('[data-openweek="2026-09-12"]').click(), '12 September 2026'],
            [() => page.locator('.ot-back-to-list').click(), '5 September 2026']]) {
            await page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }).click();
            expect(await armed(), 'the answer on screen is guarded').toBe(true);
            await hold(true);
            await leave();
            await page.getByRole('button', { name: 'Discard changes', exact: true }).click();
            await expect(page.locator('#otMineContent')).toContainText('Loading your roster');
            expect(await armed(), 'left by choice, so nothing is guarded while the next form loads').toBe(false);
            await hold(false);
            await expect(page.locator('.ot-form-week')).toContainText(String(lands));
        }
    });

    test('a form whose card was replaced while its roster loaded is not adopted (overtime-ui-15)', async ({ page }) => {
        // Open another week; while its roster read is out, a resync rebuilds the card (here: nothing
        // is open any more). The opened form used to land anyway — the page's form, with a "Back"
        // button under the card that had replaced it.
        await seedSession(page, 'G. Miller');
        const lead = winOver({ phase: 'INITIAL_OPEN' });
        const answered = winOver({ weekEnding: '2026-08-29', weekStart: '2026-08-23', finalDeadlineAt: NOW + 60_000,
            submission: { currentRevision: 1, days: {} } });
        let calls = 0;
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', (/** @type {any} */ r) => {
            calls += 1;
            const windows = calls === 1 ? [lead, answered] : calls === 2 ? [lead, { ...answered, phase: 'CLOSED' }] : [];
            r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, serverNow: NOW, windows }) });
        });
        await page.route('**/getOvertimeManagerOverview', (/** @type {any} */ r) => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = true; });
        await page.locator('[data-openweek="2026-08-29"]').click();
        await expect(page.locator('#otMineContent')).toContainText('Loading your roster');
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
        await expect(page.locator('#otMineContent')).toContainText('No overtime availability forms are open');
        await page.evaluate(() => { /** @type {any} */ (window).__E2E.docsHeld = false; });
        await expect.poll(() => page.evaluate(() => { const e = /** @type {any} */ (window).__E2E; return e.docReadsSettled === e.docReads; }),
            { message: 'the held roster read never landed' }).toBe(true);
        await expect(page.locator('.ot-back-to-list'), 'nothing of the replaced form reaches the card').toHaveCount(0);
        await expect(page.locator('#otMineContent')).toContainText('No overtime availability forms are open');
    });

    test('leaving a form with unsubmitted answers asks first', async ({ page }) => {
        await seedSession(page, 'G. Miller');
        const w2 = winOver({ weekEnding: '2026-09-12', weekStart: '2026-09-06',
            finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') });
        await stubWithRoster(page, [winOver(), w2], []);
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }).click();

        // Opening another week replaces the card. With work on the form, that has to be a question.
        await page.locator('[data-openweek="2026-09-12"]').click();
        const dialog = page.locator('.dialog-lb-content, .lb-overlay.open');
        await expect(dialog.first()).toBeVisible();
        await page.getByRole('button', { name: 'Keep editing' }).click();
        // Staying means staying: the answer survives and the week has not changed underneath them.
        await expect(page.locator('.ot-day--set')).toHaveCount(1);
        await expect(page.locator('.ot-form-week')).toContainText('5 September 2026');
    });

    test('the header logo asks too, with unsubmitted answers on the form (48-hour review)', async ({ page }) => {
        // The logo is an exit like any other, and it went straight to the calendar.
        await seedSession(page, 'G. Miller');
        await stubWithRoster(page, [winOver()], []);
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await page.locator('.ot-day').first().getByRole('radio', { name: 'Not available' }).click();
        await page.locator('#appIcon').click();
        await page.getByRole('button', { name: 'Keep editing' }).click();
        await expect(page).toHaveURL(/overtime\.html/);
        await expect(page.locator('.ot-day--set')).toHaveCount(1);
    });

    test('a clean form switches week with no question at all', async ({ page }) => {
        // The other half, and the one that decides whether the guard is usable. A confirm on every
        // navigation would train people to dismiss it, which is worse than not having one.
        await seedSession(page, 'G. Miller');
        const w2 = winOver({ weekEnding: '2026-09-12', weekStart: '2026-09-06',
            finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z') });
        await stubWithRoster(page, [winOver(), w2], []);
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        await page.locator('[data-openweek="2026-09-12"]').click();
        await expect(page.locator('.ot-form-week')).toContainText('12 September 2026');
    });

    test('the reviewer sees what each person is ROSTERED to work, beside what they offered', async ({ page }) => {
        // The rules are unit-tested; only a browser answers whether the roster read actually
        // REACHES the workspace — it is a second Firestore query, threaded through loadWeekDetail
        // and two render layers, and every one of those hops fails silently by rendering nothing.
        //
        // The participant is a REAL roster member, and that is load-bearing: `loadRosterForMembers`
        // resolves the base roster from `teamMembers`, so a fixture name resolves to nothing and
        // renders the honest "Roster unavailable" — which a bare "is there a roster cell?" assertion
        // would happily accept from a build where the read is not wired at all. (First pass of this
        // test did exactly that, and survived the mutation.) With a real name the cell must contain
        // a real shift chip.
        await seedSession(page, 'H. Croft');
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, [{ id: 'G. Miller', memberName: 'G. Miller', grade: 'CEA', rosterOrder: 1 }]);
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW,
                planningWeeks: [{ ...W, exists: true, state: 'created', canCreate: false,
                    expected: 1, received: 1, noResponse: 0 }], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        const rosters = page.locator('.ot-person-roster');
        expect(await rosters.count(), 'no roster cell at all means the row never got one')
            .toBeGreaterThan(0);
        // The app's OWN shift chip, resolved through the shared ladder — not the "Roster
        // unavailable" placeholder, which is what an unwired read produces and which looks
        // identical to a working one at the level of "is there a cell here".
        await expect(page.locator('.ot-person-roster .shift-badge').first()).toBeVisible();
        await expect(page.locator('.ot-person-roster').filter({ hasText: 'Roster unavailable' }))
            .toHaveCount(0);
        // And the screen reader gets the word that says what the chip IS.
        await expect(rosters.first()).toContainText('Rostered:');
    });

    test('somebody the week has stopped asking is out of the counts, and can be put back', async ({ page }) => {
        // The rules are unit-tested; what only a browser answers is whether the CONTROL is wired.
        // `wireAsk` runs inside the manager module's repaint, the handler lives in the coordinator,
        // and the request goes out through a confirm dialog — three hops, each of which fails by
        // rendering a button that does nothing at all.
        //
        // The seeded participant is withdrawn, so this drives "Ask again". It is the same wiring as
        // "Stop asking" (one handler, one endpoint) and it is the half this fixture can express:
        // `docs` seeds ONE array for every collection read, so a participant is always also a
        // submission head and can therefore never appear in Awaiting.
        await seedSession(page, 'H. Croft');
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, [{ id: 'G. Miller', memberName: 'G. Miller', grade: 'CEA', rosterOrder: 1,
              withdrawn: true, withdrawnBy: 'H. Croft' }]);
        /** @type {any[]} */
        const sent = [];
        await page.route('**/withdrawOvertimeParticipant', (r) => {
            sent.push(JSON.parse(r.request().postData() || '{}'));
            return r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: NOW }) });
        });
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW,
                planningWeeks: [{ ...W, exists: true, state: 'created', canCreate: false,
                    expected: 0, received: 0, noResponse: 0 }], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();

        // Out of the counts and out of the day panels — but SAID, with who did it.
        await expect(page.locator('.ot-detail-counts')).toContainText('0 of 0');
        await expect(page.locator('#otWeekChip')).toHaveText('0/0');
        // Scoped to the panel by NAME rather than by `.ot-day-panel--muted` (v21.20). There are two
        // muted panels now — "Who is being asked" joined it — and this fixture passes a bare
        // class locator only by accident: its one participant is withdrawn, so the other panel
        // renders empty. Adding an active participant here later would turn a real assertion into
        // a strict-mode error about something unrelated to what this test is checking.
        const notAsked = page.locator('.ot-day-panel--muted')
            .filter({ hasText: 'No longer asked' });
        await expect(notAsked).toContainText('No longer asked');
        await expect(notAsked).toContainText('H. Croft');

        // Confirming is not decoration on this control, so the click must reach a dialog first.
        await page.locator('[data-ask-again="G. Miller"]').click();
        await expect(page.locator('.dialog-btn-confirm')).toBeVisible();
        await page.locator('.dialog-btn-confirm').click();
        await expect.poll(() => sent.length).toBe(1);
        expect(sent[0]).toEqual({ weekEnding: W.weekEnding, memberName: 'G. Miller', withdrawn: false });
    });

    test('the reviewer\'s grade survives a WEEK switch', async ({ page }) => {
        // The mirror of the test below, one level up and the same defect: the day lens was fixed at
        // v20.75, the grade lens was not. Every week switch re-renders the workspace from scratch,
        // so a clerk working the CEA line was returned to the whole team each time they moved
        // between weeks — which is most of what this page is for.
        //
        // Only a browser answers this: the state now lives in the COORDINATOR, so a unit test of
        // the workspace passes either way.
        await seedSession(page, 'H. Croft');
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, [
            { id: 'G. Miller', memberName: 'G. Miller', grade: 'CEA', rosterOrder: 1 },
            { id: 'T. Bibi', memberName: 'T. Bibi', grade: 'CES', rosterOrder: 2 },
        ]);
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [
                { ...W, exists: true, state: 'created', canCreate: false,
                    expected: 2, received: 2, noResponse: 0 },
                { ...W, weekEnding: '2026-09-12', exists: true, state: 'created', canCreate: false,
                    expected: 2, received: 2, noResponse: 0 },
            ], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        await page.locator('[data-grade="CES"]').click();
        await expect(page.locator('[data-grade="CES"]')).toHaveAttribute('aria-pressed', 'true');

        // Switch week from the horizon — the whole workspace is rebuilt.
        await page.locator('[data-open="2026-09-12"]').click();
        await page.locator('.ot-day-panel').first().waitFor();
        await expect(page.locator('[data-grade="CES"]'), 'the grade is the reviewer\'s, not the week\'s')
            .toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-grade="ALL"]')).toHaveAttribute('aria-pressed', 'false');
    });

    test('the reviewer\'s day pick survives a grade switch', async ({ page }) => {
        // Both lenses re-render from one state now. Before, the grade repaint reset the day to All
        // week — a clerk reading Saturday's CEAs who tapped CES was bounced to the full week.
        await seedSession(page, 'H. Croft');
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, [
            { id: 'A. One', memberName: 'A. One', grade: 'CEA', rosterOrder: 1 },
            { id: 'B. Two', memberName: 'B. Two', grade: 'CES', rosterOrder: 2 },
        ]);
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW,
                planningWeeks: [{ ...W, exists: true, state: 'created', canCreate: false,
                    expected: 2, received: 2, noResponse: 0 }], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();

        const shownDays = () => page.locator('.ot-day-panel[data-date]').evaluateAll(els =>
            els.filter(e => getComputedStyle(e).display !== 'none').length);
        await page.locator('[data-glance]').nth(2).click();
        expect(await shownDays()).toBe(1);
        await page.locator('[data-grade="CEA"]').click();
        expect(await shownDays(), 'the grade switch keeps the picked day').toBe(1);
        await expect(page.locator('[data-glance]').nth(2)).toHaveAttribute('aria-pressed', 'true');
    });

    // Whole-app review, Oct 2026: the header chip kept the all-grades figure under a grade lens, so it
    // read "1/2" above a card counting one grade — two answers to one question.
    test('the week chip counts the same grade as the card beneath it', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, [
            { id: 'A. One', memberName: 'A. One', grade: 'CEA', rosterOrder: 1 },
            { id: 'B. Two', memberName: 'B. Two', grade: 'CES', rosterOrder: 2 },
        ]);
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW,
                planningWeeks: [{ ...W, exists: true, state: 'created', canCreate: false,
                    expected: 2, received: 2, noResponse: 0 }], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
        const chip = page.locator('#otWeekChip');
        await expect(chip).toHaveText(/\/2$/);
        await page.locator('[data-grade="CES"]').click();
        await expect(chip, 'one CES on the week').toHaveText(/\/1$/);
        await page.locator('[data-grade="ALL"]').click();
        await expect(chip).toHaveText(/\/2$/);
    });
});

test.describe('the beta PARTICIPANT — a form of her own, and nothing of anybody else\'s', () => {
    // The first ordinary member invited into the beta (v20.76). Two audiences reach one page and
    // must not converge: she answers for herself; a reviewer sees everyone. Before this, the page
    // had only the reviewer answer — the pill was reviewer-gated and the page policy demanded an
    // admin/manager role — so a member the SERVER was already asking would have found no link in
    // the drawer and a "not open to everyone yet" panel if she typed the URL.
    const BETA = 'T. Bibi';

    // The LIVE list can be empty (7 Oct 2026: both participants withdrawn), and what this block pins
    // is how the page treats whoever is on it — so she is invited in the copy of roster-data.js this
    // browser is served, and nowhere else. The ordinary member below is unaffected either way.
    test.beforeEach(async ({ page }) => { await withOvertimeBeta(page, [BETA]); });

    test('she gets her own form, and no way to see anyone else\'s', async ({ page }) => {
        await seedSession(page, BETA);
        // The reviewer endpoint is stubbed to FAIL, the way the real one 403s for a non-reviewer:
        // if the page ever tried to build the workspace, this is what it would get.
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [openWindow()] }) }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 403, contentType: 'application/json',
            body: JSON.stringify({ error: 'Forbidden — reviewer access required' }) }));

        await page.goto('/overtime.html');
        await expect(page.locator('.ot-day')).toHaveCount(7);
        // The card NAMES whose answers these are (v21.57; admin's locked member bar since
        // v21.58). The form is always "you", and on a shared device "you" is whoever forgot to
        // sign out — the submission lands on the signed-in member, so the name must be on the
        // card, not only in the drawer footer. Locked: a select with her name and no alternative.
        await expect(page.locator('#otMineIdentity')).toBeVisible();
        await expect(page.locator('#otIdentityMember')).toBeDisabled();
        await expect(page.locator('#otIdentityMember option')).toHaveText(['T. Bibi']);
        // No tab strip: a strip with one tab is a door to a room that is not there.
        await expect(page.locator('#otTabs')).toBeHidden();
        await expect(page.locator('#otAllPanel')).toBeHidden();
        // The reviewer's surface is static markup on every copy of this page, so the question is
        // whether it SHOWS, not whether it exists — `toHaveCount(0)` asserted the wrong thing and
        // failed on correct code. What must be true is that nothing of it is visible, and that no
        // colleague's row was ever built: the horizon read is never even attempted for her.
        await expect(page.locator('#otHorizonCard')).toBeHidden();
        await expect(page.locator('.ot-person')).toHaveCount(0);
    });

    test('and she can REACH it — the drawer offers the pill from another page', async ({ page }) => {
        // The half that no amount of page-level correctness supplies. `canOpenOvertime` is passed by
        // all seven coordinators; page-contract-parity pins that, and this proves the outcome.
        await seedSession(page, BETA);
        await page.goto('/settings.html');
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toBeVisible();
    });

    test('an ordinary member gets neither the pill nor the page', async ({ page }) => {
        await seedSession(page, 'S. Silva');
        await page.goto('/settings.html');
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toHaveCount(0);

        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        await expect(page.locator('.ot-day')).toHaveCount(0);
    });

    test('and signing in HERE does not get them past the gate either', async ({ page }) => {
        // The gate decides from the session at load, and on the in-place sign-in path that session
        // was signed OUT — so it said "sign in", and the sign-in went straight to the form flow for
        // whoever it turned out to be.
        let reads = 0;
        await page.route('**/getMyOvertimeState', r => { reads += 1; r.abort(); });
        await page.goto('/overtime.html');
        await signInThroughOverlay(page, 'S. Silva');
        await expect(page.locator('#otMineContent')).toContainText("isn’t open to everyone yet");
        await expect(page.locator('.ot-day')).toHaveCount(0);
        expect(reads, 'nothing was read on their behalf').toBe(0);
    });
});

test.describe('the v21.15 review fixes, each pinned in a browser', () => {
    test('choosing an option with the KEYBOARD keeps the keyboard on it', async ({ page }) => {
        // Selecting a mode repaints all seven days, so the button that was activated stops
        // existing and focus falls to `<body>`. A mouse never notices; a keyboard user is thrown to
        // the top of the document on every one of the seven days, and has to Tab all the way back
        // in each time. Choosing "Custom times" was worse still — the time inputs it had just
        // revealed were unreachable without traversing the page again.
        //
        // The arrow-key path always restored focus. This is the same repaint and needed the same
        // line. Measured before the fix: `document.activeElement` was BODY after Enter.
        await page.setViewportSize({ width: 390, height: 844 });
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();

        await page.locator('.ot-day').first().locator('.ot-mode').first().focus();
        await page.keyboard.press('Enter');
        const after = await page.evaluate(() => ({
            tag: document.activeElement?.tagName,
            checked: document.activeElement?.getAttribute?.('aria-checked'),
        }));
        expect(after.tag, 'focus after activating an option with the keyboard').toBe('BUTTON');
        expect(after.checked, 'and it is the option that was just chosen').toBe('true');
    });

    test('and a MOUSE press does not now paint a focus ring that was never there', async ({ page }) => {
        // The other half of that fix. Restoring focus programmatically must not turn every pointer
        // tap into a visibly focused control — `:focus-visible` is modality-aware, and this asserts
        // the app is relying on that rather than assuming it.
        await page.setViewportSize({ width: 390, height: 844 });
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [openWindow()] });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();

        await page.locator('.ot-day').first().locator('.ot-mode').nth(1).click();
        const ring = await page.evaluate(() => document.activeElement?.matches(':focus-visible'));
        expect(ring, 'a keyboard focus ring after a pointer press').toBe(false);
    });

    test('switching week takes the previous week\'s ratio down with it', async ({ page }) => {
        // The header chip is written ONLY by a successful week render, so switching weeks left the
        // old `5/8` beside the new week's name — through the whole load, and permanently when that
        // load failed. Two answers to one question, with nothing to say which half is stale.
        await page.setViewportSize({ width: 1280, height: 900 });
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [
            { ...W, exists: true, state: 'created', canCreate: false, expected: 8, received: 5, canAdd: 0 },
            { ...W, weekEnding: '2026-09-12', exists: true, state: 'created', canCreate: false,
              expected: 4, received: 1, canAdd: 0 },
        ] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-week-row')).toHaveCount(2);
        // Stand in for a populated first render, then switch to a week whose read fails.
        await page.evaluate(() => {
            const c = document.getElementById('otWeekChip');
            if (c) c.textContent = '5/8';
            window.__E2E.failGetDocs = true;
        });
        await page.locator('[data-open="2026-09-12"]').click();
        await expect(page.locator('#otWeekHint')).toHaveText(/12 September/);
        await expect(page.locator('#otWeekChip'), 'a ratio belonging to a week nobody is looking at')
            .toHaveText('');
    });

    test('a success message cannot close the question that replaced it', async ({ page }) => {
        // A success flash hides itself after 2.5s and that timer used to be untracked. Every success
        // is followed by a horizon reload, so the reviewer is back in a live list with seconds still
        // on a clock nothing is watching — and the next thing they do is often press "Open now".
        // The preview landed, the bar was shown with the question on it, and the old timer took it
        // straight back down, leaving an ARMED create with nothing on screen. The reviewer sees a
        // button that took a press and did nothing, which is the failure v20.73 exists to prevent.
        await page.setViewportSize({ width: 390, height: 844 });
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [
            { ...W, exists: true, state: 'created', canCreate: false, expected: 8, received: 5, canAdd: 1 },
            { ...W, weekEnding: '2026-09-12', exists: false, state: 'not-created', canCreate: true },
        ] });
        await page.route('**/createOvertimeWindow', async r => {
            const body = JSON.parse(r.request().postData() || '{}');
            if (!body.dryRun) {
                return r.fulfill({ status: 200, contentType: 'application/json',
                    body: JSON.stringify({ ok: true, existed: true, added: ['T. Bibi'], window: W }) });
            }
            // A realistic mobile round trip, long enough that the success timer is still live.
            await new Promise(res => setTimeout(res, 1800));
            return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
                ok: true, window: { ...W, weekEnding: '2026-09-12', expectedCount: 3 } }) });
        });
        await page.goto('/overtime.html');
        await page.getByRole('button', { name: 'Add 1' }).click();
        await expect(page.locator('#otConfirmText')).toContainText('T. Bibi');
        await page.locator('[data-create="2026-09-12"]').click();
        await expect(page.locator('#otConfirmText')).toContainText('Open the availability form');
        // Past the 2.5s the old timer would have fired at.
        await page.waitForTimeout(1400);
        await expect(page.locator('#otConfirmBar'), 'the question the reviewer is being asked')
            .toBeVisible();
    });

    test('the reviewer\'s tabs and row buttons meet the app\'s compact touch tier', async ({ page }) => {
        // Measured against the app rather than asserted from taste: every page-specific control on
        // admin is 36px on a coarse pointer (`.type-pill-btn`, `.btn-bulk-select`,
        // `.btn-bulk-apply`) and settings' fields are 42px — while these were 31px, the shortest
        // page-specific controls in the app. Same argument v20.77 used to raise `.ot-mode`; it
        // simply did not reach these two.
        //
        // Skipped where the pointer is FINE: the rule is deliberately a touch decision, so a
        // desktop project would pass here by not applying it at all — which is the shape of a guard
        // that has quietly stopped guarding.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, {
            // Two open weeks, so the member side carries an "Open" row button, and a horizon so the
            // reviewer side carries "View" and "Open now". Both surfaces exist, so the tabs show.
            windows: [openWindow(), openWindow({ weekEnding: '2026-09-12', weekStart: '2026-09-06' })],
            weeks: [
                { ...W, exists: true, state: 'created', canCreate: false, expected: 2, received: 1, canAdd: 0 },
                { ...W, weekEnding: '2026-09-12', exists: false, state: 'not-created', canCreate: true },
            ],
        });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        test.skip(!await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
            'the 36px floor is scoped to touch');

        const measure = () => page.locator('.ot-tab, .ot-row-btn').evaluateAll(els => els
            .filter(el => el.getBoundingClientRect().height > 0)
            .map(el => ({ t: el.textContent.trim().slice(0, 20),
                h: Math.round(el.getBoundingClientRect().height) }))
            .filter(x => x.h < 36));
        expect(await measure(), 'the member surface').toEqual([]);
        await page.locator('#otTabAll').click();
        // Scoped to the reviewer panel: the member panel's own week list is still in the document,
        // just hidden, and `.first()` would wait for one of those for ever.
        await page.locator('#otAllPanel .ot-week-row').first().waitFor();
        expect(await measure(), 'the reviewer surface').toEqual([]);
    });
});

test('every control on the member form meets the app\'s touch target', async ({ page }) => {
    // The availability options are the most-tapped controls in the app — seven days, up to six
    // options each, and answering one week means hitting them seven times on a phone. They are a
    // deliberate copy of admin's `.type-pill-btn` (same border, radius, weight and --type-badge),
    // and that rule carries `min-height: 44px`; they shipped at 36px, so the single page built
    // entirely out of these pills was the one page below the standard.
    //
    // WIDENED TO EVERY CONTROL (v23.27). Scoped to `.ot-mode`, this passed for three releases while
    // the all-week shortcut sat beside them as a ~26px underlined string — a test that guards one
    // family of controls says nothing about the control added next to it, and reads in CI exactly
    // like a test that guards the page. It now enumerates what is actually tappable and lets the
    // exceptions name themselves, so the next control added here either meets the standard or has
    // to be argued for in this list.
    //
    // Measured in a browser rather than read off the CSS: a min-height is only the floor, and
    // padding or line-height could undercut it.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'G. Miller');
    await stubOvertime(page, { windows: [openWindow()] });
    await page.goto('/overtime.html');
    await page.locator('.ot-day').first().waitFor();

    // The measurement has to be the TARGET, not the paint. `.btn-card-tips` is a 20px circle whose
    // hit area is a 44px absolutely-positioned `::before` with negative insets — deliberate, argued
    // in shared.css, and a border box is blind to it. Measuring the box alone would have reported
    // that shared control as failing on every page in the app, and the natural response to a
    // false failure is to widen the exemption list until the test guards nothing.
    const targets = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), label';
    const short = await page.locator('#otMinePanel').locator(targets).evaluateAll(els => {
        const grown = (/** @type {Element} */ el, /** @type {string} */ pseudo) => {
            const cs = getComputedStyle(el, pseudo);
            if (!cs.content || cs.content === 'none' || cs.position !== 'absolute') return 0;
            // Negative insets push the region outside the box; that is the extra target.
            const out = (/** @type {string} */ v) => Math.max(0, -parseFloat(v) || 0);
            return out(cs.top) + out(cs.bottom);
        };
        // A LABEL is only a target when pressing it does something — that is, when it actually
        // owns an enabled control. The identity bar's "Staff member" caption labels a disabled
        // select (a display box wearing a select's clothes, so the two pages answer the same
        // question the same way), and it is not tappable by anybody.
        const activates = (/** @type {Element} */ el) => {
            if (el.tagName !== 'LABEL') return true;
            const l = /** @type {HTMLLabelElement} */ (el);
            const c = l.control || l.querySelector('input, select, textarea, button');
            return !!c && !(/** @type {any} */ (c).disabled);
        };
        // AND AN APP-DRAWN TICK IS REACHED THROUGH ITS ROW, WHICH IS THE THING TO MEASURE (v23.81).
        // Since v23.50 the app draws its own checkboxes and radios, and the recipe's rule — stated
        // in .claude/rules/css-tokens.md — is "the ROW is the touch target, the box is what you
        // see": a 20px box (22px on a coarse pointer) inside a label carrying the 44px, so that
        // anywhere on the row toggles it. Measuring the box alone reports 20px and calls the
        // documented pattern a failure.
        //
        // This is the same allowance the `::before` arithmetic above makes for `.btn-card-tips`,
        // whose painted circle is 20px and whose hit area is 44px — the target is not always the
        // border box, and a test that assumes it is will fail correct code.
        //
        // It went unnoticed until v23.81 only because of WHICH controls this page renders: the one
        // other app-drawn tick here, `.ot-longday-box`, appears only on a day that has been
        // ANSWERED, and this test's fixture answers none. The Sunday request is offered before any
        // answer, so it was the first one the measurement ever saw. The hole was three releases old.
        //
        // The guard is not loosened: the LABEL still has to be 44px. A tick whose row is short
        // fails exactly as it did before.
        const target = (/** @type {Element} */ el) => {
            const box = el.getBoundingClientRect();
            const input = /** @type {any} */ (el);
            if (el.tagName !== 'INPUT' || !/^(checkbox|radio)$/.test(input.type)) return box;
            const label = input.labels && input.labels[0];
            return label ? label.getBoundingClientRect() : box;
        };
        return els
            .filter(activates)
            // A control with no box has nothing to measure. The visually-hidden checkbox behind
            // the willingness tick is one — its LABEL is the target, and `.ot-longday` carries the
            // 44px, so measuring the input itself would be a false 0-height failure.
            .filter(el => el.getBoundingClientRect().height > 0)
            .map(el => ({
                what: (el.className || el.tagName) + ' · ' + (el.textContent || '').trim().slice(0, 40),
                h: Math.round(target(el).height
                    + Math.max(grown(el, '::before'), grown(el, '::after'))),
            }))
            .filter(x => x.h < 44);
    });
    expect(short, 'every tappable control on the member form must be at least 44px tall').toEqual([]);
});

test('a long answer chip stays inside its row, on every width', async ({ page }) => {
    // The reviewer's chip is the ONE place a day's answer is stated in full, and the longest one it
    // can hold is a sentence: a before-and-after window plus the willingness suffix. It shipped with
    // `white-space: nowrap`, so on a phone that sentence ran off the right edge of the card and the
    // reviewer read half of it — "Available before 09:00 and after 17:00 · would work up to 12" is
    // a different declaration from the one the member made.
    //
    // Measured rather than screenshotted, because a baseline can only say the picture changed. A
    // clipped chip is present, readable and correctly styled; only its right edge is wrong, and only
    // against the box it sits in.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'H. Croft');
    const dates = weekDates(W.weekStart);
    await page.addInitScript((rows) => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
    }, [{
        id: 'G. Miller', memberName: 'G. Miller', grade: 'CEA', rosterOrder: 1,
        currentRevision: 1, firstAcceptedAt: NOW - 3_600_000, updatedAt: NOW - 3_600_000,
        // The longest copy `answerCopy` can produce, on every day of the week — so the assertion
        // does not depend on which panel happens to be open.
        days: Object.fromEntries(dates.map(d => [d, {
            mode: 'before_after', until: '09:00', from: '17:00', fullTwelve: true }])),
    }]);
    await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created', canCreate: false,
        expected: 1, received: 1, noResponse: 0 }] });
    await page.goto('/overtime.html');
    await page.locator('.ot-day-panel').first().waitFor();

    const chips = page.locator('.ot-answer');
    expect(await chips.count(), 'no chip at all means the fixture never reached the panel')
        .toBeGreaterThan(0);
    // The whole sentence, not a truncation of it — `textContent` would read back the full string
    // even from a clipped element, so this pins the COPY and the geometry below pins the box.
    await expect(chips.first()).toHaveText('Available before 09:00 and after 17:00 · would work up to 12 hours');
    const overflowing = await chips.evaluateAll(els => els.map((el) => {
        const chip = el.getBoundingClientRect();
        const row  = /** @type {HTMLElement} */ (el.closest('.ot-person')).getBoundingClientRect();
        return { t: el.textContent.trim(), over: Math.round(chip.right - row.right) };
    // 1px of tolerance: sub-pixel layout can put a right edge a fraction past its container's
    // without a single glyph being lost. Anything beyond that is a chip wider than its row.
    }).filter(x => x.over > 1));
    expect(overflowing, 'a chip wider than the row it sits in is a truncated answer').toEqual([]);
});

test('the answer chip is a capsule while it is a token, and stops being one when it wraps', async ({ page }) => {
    // THE OTHER HALF OF THE CHIP ABOVE (v23.82). That test made the long answer fit; this one is
    // about what it looks like once it does.
    //
    // `--radius-pill` is 999px, which a browser resolves to HALF THE BOX HEIGHT — so the shape is
    // decided by the content, not by the rule. "Not available" is 20px tall and comes out a proper
    // capsule. The long answer wraps to two lines on a phone, and at 34px the same declaration
    // returned a 17px radius: a fat lozenge whose round ends curve through the 9px of side padding
    // and leave the first and last characters sitting inside the arc.
    //
    // 10px is that capsule frozen at the one-line height. So the assertions are a pair, and both
    // are needed — pinning only the second would be satisfied by a square chip, and pinning only
    // the first by going back to the token.
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page, 'H. Croft');
    const dates = weekDates(W.weekStart);
    await page.addInitScript((rows) => {
        window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
    }, [
        { id: 'G. Miller', memberName: 'G. Miller', grade: 'CEA', rosterOrder: 1,
          currentRevision: 1, firstAcceptedAt: NOW - 3_600_000, updatedAt: NOW - 3_600_000,
          days: Object.fromEntries(dates.map(d => [d, {
              mode: 'before_after', until: '09:00', from: '17:00', fullTwelve: true }])) },
        // The short answer, so both shapes are on screen in one render and the comparison is
        // between two chips of the same family rather than between a chip and a remembered number.
        { id: 'R. Forrester-Blackstock', memberName: 'R. Forrester-Blackstock', grade: 'CEA',
          rosterOrder: 2, currentRevision: 1, firstAcceptedAt: NOW - 3_600_000,
          updatedAt: NOW - 3_600_000,
          days: Object.fromEntries(dates.map(d => [d, { mode: 'unavailable' }])) },
    ]);
    await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created', canCreate: false,
        expected: 2, received: 2, noResponse: 0 }] });
    await page.goto('/overtime.html');
    await page.locator('.ot-day-panel').first().waitFor();

    const shape = async (sel) => page.locator(sel).first().evaluate(el => {
        const r = el.getBoundingClientRect();
        // The USED radius, which is the only number that matters — a browser reports 999px back
        // from `getComputedStyle` while painting half the height, so reading the declaration
        // would tell you nothing about either state.
        const declared = parseFloat(getComputedStyle(el).borderTopLeftRadius);
        return { h: Math.round(r.height), used: Math.min(declared, r.height / 2) };
    });

    const short = await shape('.ot-answer--no');
    const long  = await shape('.ot-answer--yes');
    expect(long.h, 'the long answer must actually be wrapping, or this test proves nothing')
        .toBeGreaterThan(short.h + 8);

    expect(short.used, 'a one-line chip is still a full capsule').toBe(short.h / 2);
    expect(long.used, 'a wrapped chip is a rounded block, not a lozenge')
        .toBeLessThan(long.h / 2);
    // And not a square either: the corner is still the app's, it is just no longer half the height.
    expect(long.used, 'but it keeps a real corner').toBeGreaterThanOrEqual(8);
});

test.describe('an invitation that lands after the week was made', () => {
    // Reported live: a member added to the beta was told "no forms are open for you" while the
    // admin's were open. Populations are frozen at creation, and the scheduler pre-creates eight
    // weeks — so by the time anybody is invited, every week they could usefully answer already
    // exists and the invitation reaches none of them.

    test('the reviewer is TOLD, and can add them on the spot', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        await page.route('**/getMyOvertimeState', r => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));

        // First load: one participant frozen in, but the audience now selects two.
        let loads = 0;
        await page.route('**/getOvertimeManagerOverview', r => {
            loads += 1;
            const row = { ...W, exists: true, state: 'created', canCreate: false,
                expected: loads === 1 ? 1 : 2, received: 1, noResponse: 0,
                canAdd: loads === 1 ? 1 : 0 };
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [row], retained: [] }) });
        });
        /** @type {any[]} */
        const posted = [];
        await page.route('**/createOvertimeWindow', r => {
            posted.push(JSON.parse(r.request().postData() || '{}'));
            r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, existed: true, added: ['T. Bibi'], window: W }) });
        });

        await page.goto('/overtime.html');
        const add = page.getByRole('button', { name: 'Add 1' });
        await expect(add, 'the row says the audience has outgrown the week').toBeVisible();

        await add.click();
        await expect(page.locator('#otConfirmText')).toContainText('T. Bibi');
        // It goes through the CREATE endpoint with dryRun false — one server path, so the button
        // and the nightly job can never disagree about who is in a week's audience.
        expect(posted[0]).toEqual({ weekEnding: W.weekEnding, dryRun: false });
        // And the row stops offering it once the population has caught up.
        await expect(page.getByRole('button', { name: 'Add 1' })).toHaveCount(0);
    });

    test('a week whose population already matches offers nothing', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created', canCreate: false,
            expected: 2, received: 2, noResponse: 0, canAdd: 0 }] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-week-row')).toHaveCount(1);
        await expect(page.locator('[data-topup]'), 'nothing to add, so no control').toHaveCount(0);
    });

    test('a CLOSED week never offers it, however far the audience has moved', async ({ page }) => {
        // The server sends `canAdd: null` for a closed week precisely so this cannot be
        // offered: adding somebody who could never have answered would create a permanent false
        // non-responder. The client must not invent the control from the counts alone.
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: [{ ...W, exists: true, state: 'created-closed', canCreate: false,
            expected: 1, received: 1, noResponse: 0, canAdd: null }] });
        await page.goto('/overtime.html');
        await expect(page.locator('.ot-week-row')).toHaveCount(1);
        await expect(page.locator('[data-topup]')).toHaveCount(0);
    });
});

/**
 * The three rules `overtime-form.js`'s header says must not be "tidied" — driven through the real
 * production path, because each one is a piece of WIRING and the repo's own named risk is a rule
 * that is perfectly tested and never reached. `overtime-format.js` already pins the decisions;
 * nothing pinned that `onSubmit` asks them, or acts on the answers.
 *
 * Each is organised by what the wrong behaviour COSTS, and in every case the cost falls on the
 * member rather than on the page: a day answered on their behalf, an answer refused by their own
 * phone's clock, or a submission that saved being reported as one that did not.
 */
test.describe('the form\'s three named rules, wired (v23.34)', () => {
    const D = ['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'];
    const win = (over = {}) => ({ ...W, phase: 'FINAL_OPEN',
        participant: { grade: 'CEA', rosterOrder: 2 }, submission: null, ...over });

    test('rule 1: an incomplete submit sends NOTHING, and walks to the day it names', async ({ page }) => {
        // The existing incomplete-submit test asserts the words. It cannot see the half that
        // matters: whether anything was SENT. A submission carrying six answers and a silent
        // default for the seventh is the failure this rule exists to prevent — it succeeds, the
        // form goes green, and the member has told the roster office something about their own life
        // that they never said. Nothing anywhere would report it.
        //
        // So this leaves ONE day unanswered, in the middle rather than at either end (an
        // off-by-one that took the first or last outstanding date would pass on a fixture with a
        // single gap at the edge), and asserts three things together: no request, the message names
        // that day, and focus is inside it. The message and the walk agreeing is the same contract
        // the server-side `bad-time` refusal is held to.
        let submitCalls = 0;
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [win()] });
        await page.route('**/submitOvertimeAvailability', r => {
            submitCalls += 1;
            return r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, revision: 1, created: true, phase: 'FINAL_OPEN', serverNow: NOW }) });
        });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 7; i++) {
            if (i === 3) continue;
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await expect(page.locator('.ot-submit')).toContainText('1 day still to answer');

        await page.locator('.ot-submit').click();
        await expect(page.locator('.ot-feedback')).toContainText('Answer Wed 2 Sep');
        expect(submitCalls, 'an unanswered day must not be sent as anything at all').toBe(0);
        // Focus landed IN the day the message named — not merely somewhere on the form.
        const focusedDay = await page.evaluate(() =>
            document.activeElement?.closest('.ot-day')?.getAttribute('data-day') ?? null);
        expect(focusedDay).toBe('2026-09-02');
        // And the six real answers survive the refusal. A refusal that cleared the form would
        // satisfy every assertion above and be the worst outcome on this page.
        await expect(page.locator('.ot-day--set')).toHaveCount(6);
    });

    test('rule 2: past the deadline AND past the grace, it still sends — and the late answer saves', async ({ page }) => {
        // The client's clock decides what the page SAYS, never whether to send. This is the state
        // the rule is for: the form was open when it loaded, the member filled it in, and the
        // deadline passed under them. A phone twenty minutes fast reaches it without any time
        // passing at all, which is why the refusal can never be the client's to make — the answer
        // it would throw away is a real one the server would have taken.
        //
        // `page.clock` because `SUBMIT_GRACE_MS` is fifteen minutes and no lever shortens it. The
        // fast-forward lands well past the grace, so `submitDisposition` returns `closed` — the
        // strongest case, where the client is as sure as it can be that the window has gone.
        await page.clock.install({ time: new Date(NOW) });
        let sent = 0;
        /** @type {(v: unknown) => void} */
        let release = () => {};
        const held = new Promise(res => { release = res; });
        await seedSession(page, 'G. Miller');
        await stubOvertime(page, { windows: [win({ finalDeadlineAt: NOW + 60_000 })] });
        await page.route('**/submitOvertimeAvailability', async r => {
            sent += 1;
            await held;      // hold it open so the in-flight wording can be read, not raced
            return r.fulfill({ status: 200, contentType: 'application/json',
                body: JSON.stringify({ ok: true, revision: 1, created: true, phase: 'FINAL_OPEN', serverNow: NOW }) });
        });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 7; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await expect(page.locator('.ot-submit')).toContainText('Submit availability');

        await page.clock.fastForward(20 * 60_000);       // 19 min past the deadline: past the grace
        await page.locator('.ot-submit').click();

        // It went. And while it is in flight the page says the deadline MAY have passed — a
        // statement about the client's clock — rather than announcing it has.
        await expect.poll(() => sent, { message: 'a late answer must reach the server' }).toBe(1);
        await expect(page.locator('.ot-feedback')).toContainText('checking with the server');
        release(null);
        await expect(page.locator('.ot-feedback')).toContainText('submitted');
        await expect(page.locator('.ot-day--saved')).toHaveCount(7);
    });

    test('rule 3: a timeout whose re-read ALSO fails says so — never "it didn\'t reach the server"', async ({ page }) => {
        // The reconcile branch with the most riding on it and no browser cover: `unknown`. A
        // timeout stops us waiting; it does not stop the server writing, so when the re-read fails
        // too there is no honest answer available. Announcing failure is not a cautious guess — it
        // invites a second submission which, if the first did land, conflicts against the member's
        // own earlier answer and hands them a dialog about their own work.
        //
        // The `saved` branch is pinned above ('a timed-out submission that DID save'). This is the
        // one where the app has to admit it does not know.
        await page.clock.install({ time: new Date(NOW) });
        let reads = 0;
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] };
        });
        await page.route('**/getMyOvertimeState', r => {
            reads += 1;
            // The first read builds the form; the re-read after the timeout fails, which is the
            // realistic shape — the connection that swallowed the submission is still down.
            return reads === 1
                ? r.fulfill({ status: 200, contentType: 'application/json',
                    body: JSON.stringify({ ok: true, serverNow: NOW, windows: [win()] }) })
                : r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"boom"}' });
        });
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
        // Accepted and never answered — a request that reached a working server on a dying link.
        await page.route('**/submitOvertimeAvailability', () => {});
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 7; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await page.locator('.ot-submit').click();
        await page.clock.fastForward(70_000);            // past the client's 65s budget

        const feedback = page.locator('.ot-feedback');
        await expect(feedback).toContainText("couldn't confirm whether your form was saved");
        await expect(feedback, 'a claim the app cannot support')
            .not.toContainText("didn't reach the server");
        expect(reads, 'a timeout must go into reconciliation, not straight to a verdict')
            .toBeGreaterThanOrEqual(2);
        // The answers are still on screen, and the button is live again — the member can act.
        await expect(page.locator('.ot-day--set')).toHaveCount(7);
        await expect(page.locator('.ot-submit')).toBeEnabled();
    });
});

test.describe('paused (owner, Nov 2026) — switched off, for everyone', () => {
    // CONFIG.OVERTIME_ENABLED is the one switch. This file's beforeEach turns Overtime back on through
    // the seam; these tests turn it off again, so they hold whichever way the committed switch sits.
    const off = (page) => page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), overtimeEnabled: false }; });
    /** Every request to an Overtime endpoint the page makes — a paused page must make none. */
    const overtimeCalls = (page) => {
        const seen = [];
        page.on('request', r => { if (/Overtime/.test(r.url())) seen.push(r.url()); });
        return seen;
    };

    test('the admin gets the paused note, the server is asked nothing, and the drawer has no pill', async ({ page }) => {
        // The admin, because "including myself" was the owner's instruction: the reviewer route that
        // used to admit them is behind the same switch.
        await seedSession(page, 'G. Miller');
        await off(page);
        await stubOvertime(page, { windows: [openWindow()], weeks: sixWeeks() });
        const calls = overtimeCalls(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment');
        await expect(page.locator('#otTabs')).toBeHidden();
        await expect(page.locator('#otAllPanel')).toBeHidden();
        await expect(page.locator('.ot-day')).toHaveCount(0);
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--overtime')).toHaveCount(0);
        expect(calls, 'a paused page must not call an Overtime endpoint').toEqual([]);
    });

    test('signed out, it is paused too — no sign-in is offered, because there is nothing behind it', async ({ page }) => {
        await off(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment');
        await expect(page.locator('#loginOverlay')).toHaveCount(0);
        // The drawer still works, so the visitor can leave.
        await page.locator('#navMenuBtn').click();
        await expect(page.locator('.nav-panel-pill--calendar')).toHaveCount(1);
    });

    test('signed out, the drawer refuses a document at source, as the locked Calendar does (contracts-a lead)', async ({ page }) => {
        // The drawer was wired with the always-open default, so a visitor with no session (this page
        // signs a leftover staff-PIN session out too) fired a read the rules refuse online and the device's
        // cache may answer offline — and was told it failed, not what would open it.
        await off(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment');
        const reads = () => page.evaluate(() => /** @type {any} */ (window).__E2E?.docReads ?? 0);
        const before = await reads();
        /** @type {any[]} */ const popups = [];
        page.on('popup', (p) => popups.push(p));
        await page.locator('#navMenuBtn').click();
        await page.locator('#navPanel .nav-panel-link--circular').click();
        await expect(page.locator('#navComingSoonLightbox')).toContainText('Sign in to read the Weekly Retail Circular.');
        expect(await reads(), 'no read is issued').toBe(before);
        expect(popups.length, 'and no blank tab is opened for it').toBe(0);
    });

    test('…while a signed-in member\'s tap still reads (contracts-a lead, guard the guard)', async ({ page }) => {
        await off(page);
        await seedSession(page, 'G. Miller');
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true }; });
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment');
        const reads = () => page.evaluate(() => /** @type {any} */ (window).__E2E?.docReads ?? 0);
        const before = await reads();
        await page.locator('#navMenuBtn').click();
        await page.locator('#navPanel .nav-panel-link--circular').click();
        await expect.poll(reads, { message: 'the member\'s tap reads the circular' }).toBeGreaterThan(before);
    });

    test('the paused card says only that, and the page chrome still works', async ({ page }) => {
        // v25.05 replaced the form with the note and left the rest of the card describing a form
        // (the hint, the two caveats) behind a ? and a chevron that nothing wired; the drawer logo
        // opened nothing and the header logo was never wired on this page at all (v25.06).
        await seedSession(page, 'G. Miller');
        await off(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment');
        // A way back, as every refusal card has (polish review, 26 Nov 2026).
        await expect(page.locator('#otMineContent .role-card-back')).toHaveAttribute('href', './');
        for (const sel of ['#otMineCard .hint', '#otMineCard .btn-card-tips', '#otMineChevron', '.ot-explainer', '.ot-privacy']) {
            await expect(page.locator(sel), `${sel} describes a form that is not there`).toBeHidden();
        }
        await page.locator('#navMenuBtn').click();
        await page.locator('#navPanelBrand').click();
        await expect(page.locator('#iconLightbox.open')).toBeVisible();
        await page.locator('#iconLightboxClose').click();
        await expect(page.locator('#iconLightbox.open')).toHaveCount(0);
        await page.locator('#appIcon').click();
        await expect(page).not.toHaveURL(/overtime\.html/);
    });

    test('paused, the card is the feature\'s own, and no hidden panel takes a Tab stop (desktop audit, Nov 2026)', async ({ page }) => {
        // The paused page kept the form's tab panel — a `tabpanel` named by a hidden "My availability" tab — as a Tab
        // stop, under the form's own title: the third stop on the page led to an empty box describing a form.
        await seedSession(page, 'G. Miller');
        await off(page);
        await page.goto('/overtime.html');
        await expect(page.locator('#otMineContent')).toContainText('Overtime availability, where you told the roster team when you could work overtime, isn’t in use at the moment');
        const title = page.locator('#otMineTitle');
        await expect(title).toHaveText('⏱️ Overtime availability');
        await expect(title.locator('> span[aria-hidden="true"]').first(), 'the emoji still leads the title').toHaveText('⏱️');
        const panel = page.locator('#otMinePanel');
        await expect(panel).not.toHaveAttribute('tabindex');
        await expect(panel).not.toHaveAttribute('role');
        await page.locator('#navMenuBtn').focus();
        const reached = [];
        for (let i = 0; i < 4; i++) {
            await page.keyboard.press('Tab');
            reached.push(await page.evaluate(() => `${document.activeElement?.tagName}#${document.activeElement?.id ?? ''}`));
        }
        expect(reached.filter(r => r.startsWith('SECTION')), `the Tab order: ${reached.join(' → ')}`).toEqual([]);
    });

    test('the page sits where every other card page does: the same inset, at a desktop and on a phone (desktop audit, Nov 2026)', async ({ page }) => {
        // Overtime had no padding of its own and took shared.css's 16px fallback, so its header sat 4px higher and its
        // burger further out than on the page before it. The header's TOP EDGE is what the eye compares between pages,
        // so it is measured against Settings' first; the whole inset is then held to Trains'.
        await seedSession(page, 'G. Miller');
        await off(page);
        const where = async () => {
            await expect(page.locator('.app-header')).toBeVisible();
            return page.evaluate(() => {
                const s = getComputedStyle(document.body);
                return {
                    headerTop: Math.round(/** @type {HTMLElement} */ (document.querySelector('.app-header')).getBoundingClientRect().top),
                    inset: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].join(' '),
                };
            });
        };
        for (const width of [1366, 390]) {
            await page.setViewportSize({ width, height: 768 });
            await page.goto('/settings.html');
            const settings = await where();
            await page.goto('/trains.html');
            const trains = await where();
            await page.goto('/overtime.html');
            const overtime = await where();
            expect(overtime.headerTop, `at ${width}px the header's top edge is Settings' (${settings.headerTop}px)`).toBe(settings.headerTop);
            expect(overtime.inset, `at ${width}px`).toBe(trains.inset);
        }
    });

    test('no other page offers the pill while paused', async ({ page }) => {
        // The admin sees every other pill, so a drawer that rendered none would fail the guard below
        // rather than pass the absence check.
        //
        // EVERY APP PAGE, read from scripts/app-pages.mjs (test audit, 7 Nov 2026 — OT-5). This
        // visited four by hand, so Trains, the Pay Calculator, Link Designer and New link could each hand
        // their drawer an Overtime pill while paused and nothing here would look: `canOpenOvertime:
        // !!member` on trains-app.js stayed green in every lane. A page added to the list is walked.
        test.setTimeout(60_000);
        await seedSession(page, 'G. Miller');
        await off(page);
        const others = APP_PAGES.filter(p => p.id !== 'overtime').map(p => p.url);
        expect(others.length, 'the walk reaches every other app page').toBe(APP_PAGES.length - 1);
        for (const path of others) {
            await page.goto(path);
            const close = page.locator('.lb-overlay.open .lb-close').first();
            if (await close.count()) await close.click();
            await page.locator('#navMenuBtn').click();
            await expect(page.locator('.nav-panel-pill--operations'), `the drawer on ${path} rendered its pills`).toHaveCount(1);
            await expect(page.locator('.nav-panel-pill--overtime'), `an Overtime pill on ${path}`).toHaveCount(0);
        }
    });
});

// ── TWO iPHONE FINDINGS ON THE MEMBER FORM (7 Nov 2026, iPhone audit; dormant while paused) ──────
test.describe('the member form on an iPhone', () => {
    const D = ['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'];
    const open = (over = {}) => ({ ...W, phase: 'FINAL_OPEN', participant: { grade: 'CEA', rosterOrder: 2 }, submission: null, ...over });

    /** The two reads, with `windows` chosen per read. @param {import('@playwright/test').Page} page @param {(n: number) => any[]} windowsFor */
    async function stubReads(page, windowsFor) {
        await page.addInitScript(() => { window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: [] }; });
        let reads = 0;
        await page.route('**/getMyOvertimeState', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: windowsFor(++reads) }),
        }));
        await page.route('**/getOvertimeManagerOverview', r => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [], retained: [] }) }));
    }

    test('a submit whose answer is cut off is CHECKED, and a save that landed says so', async ({ page }) => {
        // iOS suspends a page mid-request, and the answer can arrive cut off: a 200 whose body never
        // came whole, which overtime-data.js reports as `network`. That said "Couldn't reach the
        // server" about a week the server had saved, and the retry called the member's own save "a
        // newer version". Driven through the real data layer, so the code the form receives is the
        // one overtime-data.js really produces.
        await seedSession(page, 'G. Miller');
        let sentId = '';
        const days = Object.fromEntries(D.map(d => [d, { mode: 'unavailable' }]));
        await stubReads(page, n => [n === 1 ? open()
            : open({ submission: { days, currentRevision: 1, lastMutationId: sentId } })]);
        await page.route('**/submitOvertimeAvailability', r => {
            sentId = JSON.parse(r.request().postData() || '{}').clientMutationId;
            return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":tr' });
        });
        await page.goto('/overtime.html');
        await page.locator('.ot-day').first().waitFor();
        for (let i = 0; i < 7; i++) {
            await page.locator('.ot-day').nth(i).getByRole('radio', { name: 'Not available' }).click();
        }
        await page.locator('.ot-submit').click();
        const feedback = page.locator('.ot-feedback');
        await expect(feedback).toContainText('did save');
        await expect(feedback, 'a claim the re-read has just disproved').not.toContainText("Couldn't reach");
        expect(sentId, 'the submission carried no id to look for').not.toBe('');
        await expect(page.locator('.ot-day--saved')).toHaveCount(7);
    });

    test('typing 0, 6, 0, 0 shows 06:00 before the box is left, and leaving it answers the day', async ({ page }) => {
        // `inputmode="numeric"` puts up a number pad with no colon, so the time is shaped as it is
        // typed, by the rule every text clock box shares (clock-input.js). "930" can only be 09:30,
        // so it is shaped at the third digit — and because that last change is the page's, not the
        // keyboard's, WebKit fires no `change` when the box is left: leaving it must commit anyway.
        await seedSession(page, 'G. Miller');
        await stubReads(page, () => [open()]);
        await page.goto('/overtime.html');
        const day = page.locator(`[data-day="${D[0]}"]`);
        await day.waitFor();
        await day.getByRole('radio', { name: 'Custom times' }).click();
        const start = day.locator('[data-which="start"]');
        await start.click();
        await start.pressSequentially('0600');
        await expect(start, 'still in the box').toBeFocused();
        await expect(start).toHaveValue('06:00');
        const end = day.locator('[data-which="end"]');
        await end.click();
        await end.pressSequentially('930');
        await expect(end).toHaveValue('09:30');
        await end.blur();
        await expect(day.locator('.ot-custom-hint'), 'both times were not taken into the answer').toHaveText('');
        await expect(page.locator('.ot-submit')).toContainText('6 days still to answer');
    });
});

test.describe('the keyboard stays where the reviewer left it (overtime-ui-12)', () => {
    // Every press in the workspace rebuilt it, and focus fell to <body>: a keyboard user started again
    // from the burger after every chip, every Refresh and every Stop asking.
    /** A created week for a reviewer, its participants seeded as `docs`. @param {any} page @param {any[]} docs */
    async function reviewerWeek(page, docs) {
        await seedSession(page, 'H. Croft');
        await page.addInitScript((rows) => {
            window.__E2E = { ...(window.__E2E || {}), authUser: true, docs: rows };
        }, docs);
        await page.route('**/getMyOvertimeState', (/** @type {any} */ r) => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, windows: [] }) }));
        await page.route('**/getOvertimeManagerOverview', (/** @type {any} */ r) => r.fulfill({
            status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, serverNow: NOW, planningWeeks: [{ ...W, exists: true, state: 'created',
                canCreate: false, expected: docs.length, received: docs.length, noResponse: 0 }], retained: [] }) }));
        await page.goto('/overtime.html');
        await page.locator('.ot-day-panel').first().waitFor();
    }
    const TWO_GRADES = [
        { id: 'A. One', memberName: 'A. One', grade: 'CEA', rosterOrder: 1 },
        { id: 'B. Two', memberName: 'B. Two', grade: 'CES', rosterOrder: 2 },
    ];

    test('a grade or day chip pressed from the keyboard keeps it', async ({ page }) => {
        await reviewerWeek(page, TWO_GRADES);
        const grade = page.locator('[data-grade="CES"]');
        await grade.focus();
        await page.keyboard.press('Enter');
        await expect(grade).toHaveAttribute('aria-pressed', 'true');
        await expect(grade, 'the repainted chip has the keyboard').toBeFocused();
        const day = page.locator('[data-glance]').nth(2);
        await day.focus();
        await page.keyboard.press('Enter');
        await expect(day).toHaveAttribute('aria-pressed', 'true');
        await expect(day).toBeFocused();
    });

    test('Refresh from the keyboard hands it to the new Refresh once the week is read', async ({ page }) => {
        await reviewerWeek(page, TWO_GRADES);
        await page.locator('.ot-refresh-btn').focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('.ot-refresh-btn')).toHaveText('Refresh');
        await expect(page.locator('.ot-refresh-btn')).toBeFocused();
    });

    test('after Ask again the keyboard is on that person\'s Stop asking', async ({ page }) => {
        const row = { id: 'G. Miller', memberName: 'G. Miller', grade: 'CEA', rosterOrder: 1 };
        await page.route('**/withdrawOvertimeParticipant', async (/** @type {any} */ r) => {
            await page.evaluate((back) => { /** @type {any} */ (window).__E2E.docs = [back]; }, row);   // the server put them back
            await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, serverNow: NOW }) });
        });
        await reviewerWeek(page, [{ ...row, withdrawn: true, withdrawnBy: 'H. Croft' }]);
        await page.locator('[data-ask-again="G. Miller"]').focus();
        await page.keyboard.press('Enter');
        await page.locator('.dialog-btn-confirm').click();
        await expect(page.locator('[data-stop-asking="G. Miller"]')).toBeFocused();
    });

    test('the confirm bar takes the keyboard when it asks, says so aloud, and Cancel gives it back', async ({ page }) => {
        await seedSession(page, 'H. Croft');
        await stubOvertime(page, { weeks: sixWeeks() });
        await page.route('**/createOvertimeWindow', (/** @type {any} */ r) => r.fulfill({ status: 200, contentType: 'application/json',
            body: JSON.stringify({ ok: true, dryRun: true, window: { ...W, expectedCount: 1 } }) }));
        await page.goto('/overtime.html');
        const open = page.getByRole('button', { name: 'Open now' }).first();
        await open.focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('#otConfirmCancel'), 'to the answer that changes nothing').toBeFocused();
        await expect(page.locator('#otConfirmLive')).toContainText('Open the availability form for');
        await page.keyboard.press('Enter');
        await expect(page.locator('#otConfirmBar')).toBeHidden();
        await expect(open, 'back to the row that asked').toBeFocused();
    });
});
