// @lane unit
/**
 * overtime-form.test.mjs — WHAT THE FORM TELLS A MEMBER ABOUT A SUBMISSION IT CANNOT SEE.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/overtime-form.test.mjs
 *
 * ── WHY THIS FILE EXISTS ────────────────────────────────────────────────────────────────────────
 *
 * `overtime-form.js` had no unit suite. The e2e already drives the three rules its header names
 * through a real browser — an unanswered day sends nothing, a submission past the deadline still
 * goes, and a timeout whose re-read ALSO fails admits it does not know — so none of those is
 * repeated here. What a browser test cannot force is the rest of the ladder that hangs off a
 * timeout: which verdict was reached, what the form then believes about the server, and whether a
 * second press is possible while the re-read is still in flight. Those need the re-read's answer
 * chosen by the test, and the button's state read at an instant between two awaits.
 *
 * ── ORGANISED BY WHAT A WRONG ANSWER COSTS ──────────────────────────────────────────────────────
 *
 *   1. A SECOND, CONTRADICTORY DECLARATION. The expensive direction, and every case in the first
 *      block is a door to it. `AbortController` stops us waiting; it does not stop the server
 *      writing. So a timeout reported as a failure — or a re-read that found our own write and
 *      then failed to adopt its revision — sends a member back to submit a second version of their
 *      own availability. The roster is then planned from one of two answers, and nobody knows
 *      which. Nothing errors on either path.
 *   2. SOMEBODY ELSE'S WEEK, QUIETLY MERGED. A conflict means a version we have not seen is
 *      stored. Offering it must REPLACE what is on screen, never blend the two: a merge produces a
 *      third declaration about a person's own life that neither of them made, and it looks exactly
 *      like a normal saved form.
 *   3. A SAVE THE REST OF THE PAGE DOES NOT KNOW ABOUT. The cheapest of the three and still not
 *      free: the week LIST is re-rendered from the same `win` objects, so a submission that is not
 *      written back leaves a member who pressed Back reading "Not submitted yet" about the form
 *      they had just watched succeed (v20.75).
 *
 * ── THE HARNESS ────────────────────────────────────────────────────────────────────────────────
 *
 * `renderWeekForm` writes markup into a host and then queries a fixed, small set of selectors out
 * of it, so the fake DOM answers those by NAME rather than parsing anything. Everything the module
 * decides — the verdicts, the copy, the disabled window — is reachable that way.
 *
 * `overtime-format.js` is the REAL module: `reconcileVerdict` and `conflictIsOurs` are the rules
 * under test here, and a restatement of them in the harness would pin the harness. Only the three
 * modules that reach the network or the platform are mocked.
 */

import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// ── THE FAKE DOM ────────────────────────────────────────────────────────────────────────────────

/** One element: enough surface for what this module actually touches, and nothing more. */
function fakeEl(extra = {}) {
    return {
        innerHTML: '', textContent: '', className: '', value: '', type: '',
        disabled: false, checked: false, hidden: false,
        /** @type {Record<string, Function[]>} */ _on: {},
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { (this._on[t] ||= []).push(f); },
        /** Fire every listener of a type, awaiting each — a click handler here is async. */
        async fire(/** @type {string} */ t) { for (const f of this._on[t] || []) await f(); },
        querySelector: () => null,
        querySelectorAll: () => [],
        appendChild() {}, focus() {}, scrollIntoView() {},
        removed: false, remove() { this.removed = true; },
        ...extra,
    };
}

/**
 * The day list. It reads the ticks and buttons `paintDays` wires back out of its own markup — once
 * per paint, so the element a case presses is the one the form put a listener on.
 */
function fakeDays() {
    const days = fakeEl();
    let html = '';
    /** @type {Record<string, any[]>} */ let made = {};
    Object.defineProperty(days, 'innerHTML', { get: () => html, set: (v) => { html = String(v); made = {}; } });
    days.querySelectorAll = (/** @type {string} */ sel) => {
        const m = /^\[data-(release|fulltwelve|reanchor)\]$/.exec(sel);
        if (!m) return [];
        const attr = `data-${m[1]}`;
        return (made[sel] ||= [...html.matchAll(new RegExp(`<(?:input|button)\\b[^>]*\\b${attr}="([^"]*)"[^>]*>`, 'g'))]
            .map(([tag, value]) => fakeEl({ checked: /\schecked\b/.test(tag),
                getAttribute: (/** @type {string} */ a) => (a === attr ? value : null) })));
    };
    return days;
}

/** The host, answering the selectors `renderWeekForm` reads back out of its own markup. */
function fakeHost() {
    const parts = {
        '.ot-days': fakeDays(), '.ot-feedback': fakeEl(),
        '.ot-submit': fakeEl(), '.ot-form-head': fakeEl(),
        '.ot-bulk-unavailable': fakeEl(),
        '.ot-bulk-row': fakeEl(), '.ot-cap-note': fakeEl(), '.ot-roster-warning': fakeEl(),
    };
    return Object.assign(fakeEl({ querySelector: (/** @type {string} */ s) => parts[s] || null }), { parts });
}

/** Every element the module BUILT rather than found — the conflict offer is the only one. */
let created = [];
globalThis.document = /** @type {any} */ ({ createElement: () => { const e = fakeEl(); created.push(e); return e; } });
globalThis.CSS = /** @type {any} */ ({ escape: (/** @type {string} */ s) => s });

// ── THE MOCKED EDGES ────────────────────────────────────────────────────────────────────────────

/** Every call the form made to the server, in order. */
let calls = [];
/** Queued answers for `submitOvertimeAvailability`, consumed one per press. */
let submitResults = [];
/** The answer `getMyOvertimeState` gives the reconciliation re-read. */
let stateResult = { ok: false };
/** Read at the instant the re-read is issued — the only place the disabled window is observable. */
let disabledDuringReread = null;
/** The host under test, so the mock can read the button mid-flight. */
let liveHost = null;
/** Run while a submission is in flight — the member still has the form under their thumb. */
let duringSubmit = null;

mock.module('../overtime-data.js', {
    namedExports: {
        correctedNow: () => Date.parse('2026-08-20T09:00:00Z'),
        submitOvertimeAvailability: async (weekEnding, answers, baseRevision) => {
            // Recorded AFTER the in-flight hook, as the real wrapper serialises the body only after
            // awaiting the ID token — so an edit made in that gap reaches the wire unless the form
            // handed over a snapshot.
            if (duringSubmit) await duringSubmit();
            calls.push({ call: 'submit', weekEnding, answers: JSON.parse(JSON.stringify(answers)), baseRevision });
            return submitResults.shift() ?? { ok: true, data: { revision: 1 } };
        },
        getMyOvertimeState: async (/** @type {any} */ opts) => {
            calls.push({ call: 'state', opts });
            disabledDuringReread = liveHost?.parts['.ot-submit'].disabled ?? null;
            return stateResult;
        },
    },
});

/** The questions the form asked, in order — so a case can read what the member was told. @type {any[]} */
let asked = [];
mock.module('../overlay.js', { namedExports: { confirmDialog: async (/** @type {any} */ o) => { asked.push(o); return true; } } });

/** A rest day — the roster every day has unless a case says otherwise. */
const REST = { shift: 'RD', isRest: true, hasTime: false, overnight: false, start: '', end: '', rosteredMinutes: 0 };
/** The roster a case wants: a day's context by date, or `'error'` for a read that failed. */
let rosterFor = /** @type {((date: string) => any) | 'error'} */ (() => REST);

mock.module('../overtime-roster.js', {
    namedExports: {
        rosterBadge: () => '',
        loadRosterContext: async (_m, dates) => (rosterFor === 'error'
            ? { knowledge: 'error', byDate: {} }
            : { knowledge: 'authoritative', byDate: Object.fromEntries(dates.map(d => [d, /** @type {Function} */ (rosterFor)(d)])) }),
    },
});

const { renderWeekForm } = await import('../overtime-form.js');

// ── THE WEEK ────────────────────────────────────────────────────────────────────────────────────

const WEEK_START = '2026-08-30';
const WEEK_ENDING = '2026-09-05';
const DATES = ['2026-08-30', '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05'];
const MEMBER = 'G. Miller';

/** Seven answered days — the state a form must be in before Submit will send anything at all. */
const answeredWeek = (mode = 'unavailable') => Object.fromEntries(DATES.map(d => [d, { mode }]));

function makeWin(over = {}) {
    return {
        weekStart: WEEK_START, weekEnding: WEEK_ENDING, phase: 'INITIAL_OPEN',
        initialDeadlineAt: Date.parse('2026-08-25T11:00:00Z'),
        finalDeadlineAt: Date.parse('2026-09-01T11:00:00Z'),
        submission: { days: answeredWeek(), currentRevision: 3, lastMutationId: 'older' },
        ...over,
    };
}

/** Build the form and hand back everything a case needs to drive and read it. */
async function mountForm(over = {}) {
    const host = fakeHost();
    liveHost = host;
    const win = makeWin(over.win);
    let saved = 0;
    const handle = await renderWeekForm(/** @type {any} */ (host), win, MEMBER, { onSaved: () => { saved++; } });
    return {
        host, win, handle,
        savedCount: () => saved,
        submit: () => host.parts['.ot-submit'].fire('click'),
        /** The page's own all-week shortcut — how an empty form gets seven answers for real. */
        fillWeek: () => host.parts['.ot-bulk-unavailable'].fire('click'),
        feedback: () => host.parts['.ot-feedback'].textContent,
        submitDisabled: () => host.parts['.ot-submit'].disabled,
    };
}

beforeEach(() => {
    calls = [];
    submitResults = [];
    stateResult = { ok: false };
    disabledDuringReread = null;
    liveHost = null;
    duringSubmit = null;
    created = [];
    rosterFor = () => REST;
    asked = [];
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a timeout must never become a second, contradictory declaration', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────

    test('the re-read finds OUR write, and the form adopts the revision it found', async () => {
        // Saying "it saved" and then leaving `baseRevision` where it was is the quiet half of this
        // failure: the member is reassured, presses Save again later out of habit, and that press
        // carries a revision the server has already moved past — so a submission that was never in
        // any danger comes back as a conflict about somebody else's changes.
        submitResults = [{ ok: false, code: 'timeout', mutationId: 'mine-1' }, { ok: true, data: { revision: 9 } }];
        stateResult = { ok: true, data: { windows: [{
            weekEnding: WEEK_ENDING,
            submission: { days: answeredWeek('all_day'), currentRevision: 7, lastMutationId: 'mine-1' },
        }] } };

        const f = await mountForm();
        await f.submit();

        assert.match(f.feedback(), /did save/, 'the member is told their submission landed');
        assert.equal(calls.find(c => c.call === 'state')?.opts?.keepReadAt, true,
            'the re-read adopts only the submission, so it must not move the read time the deadline resync uses');
        assert.equal(f.win.submission.currentRevision, 7, 'the week the page holds is the server\'s');
        assert.equal(f.savedCount(), 1, 'and the rest of the page is told, exactly as a plain success tells it');

        await f.submit();
        const sends = calls.filter(c => c.call === 'submit');
        assert.equal(sends.length, 2);
        assert.equal(sends[1].baseRevision, 7, 'the next press builds on the revision the re-read found');
    });

    test('the button stays disabled ACROSS the re-read, not merely during the send', async () => {
        // The window between "the send timed out" and "we know whether it landed" is the one moment
        // a second press would do real damage, and it is the one moment a browser test cannot
        // reliably catch the button in. Read here at the instant the re-read is issued.
        submitResults = [{ ok: false, code: 'timeout', mutationId: 'mine-1' }];
        stateResult = { ok: false };

        const f = await mountForm();
        await f.submit();

        assert.equal(disabledDuringReread, true, 'a second submission cannot race the read that decides the first');
        assert.equal(f.submitDisabled(), false, 'and the form is usable again once there is an answer');
    });

    test('changing a day while it sends does NOT re-arm Submit, and a second press sends nothing (v24.38)', async () => {
        // Every day control calls updateSubmitState, which set the button enabled unconditionally —
        // so an edit during "Saving…" let a second press race the first into a revision conflict
        // about the member's own save.
        const f = await mountForm();
        f.fillWeek();
        let disabledAfterEdit = null;
        duringSubmit = async () => {
            duringSubmit = null;                        // once — a second send must not re-enter
            f.fillWeek();                               // the member touches the form mid-send
            await new Promise(r => setTimeout(r, 0));   // its confirm resolves, then it repaints
            disabledAfterEdit = f.submitDisabled();
            await f.submit();                           // …and presses again
        };
        await f.submit();
        assert.equal(disabledAfterEdit, true, 'an edit mid-send must not re-enable Submit');
        assert.equal(calls.filter(c => c.call === 'submit').length, 1, 'exactly one send');
        assert.equal(f.submitDisabled(), false, 'usable again once the send has settled');
    });

    test('a re-read that fails claims NOTHING, and changes nothing', async () => {
        // The copy is pinned in e2e. What is pinned here is that the form does not quietly adopt a
        // position anyway — an unknown outcome that had moved `win.submission` would make the next
        // press build on a revision nobody established.
        submitResults = [{ ok: false, code: 'timeout', mutationId: 'mine-1' }];
        stateResult = { ok: false };

        const f = await mountForm();
        const before = JSON.stringify(f.win.submission);
        await f.submit();

        assert.doesNotMatch(f.feedback(), /didn't reach the server/, 'never a claim the re-read cannot support');
        assert.equal(JSON.stringify(f.win.submission), before, 'and nothing is adopted on an unknown outcome');
        assert.equal(f.savedCount(), 0, 'the page is not told a save happened');
    });

    test('a week that has GONE is not reported as a submission that failed', async () => {
        // A withdrawal landing in the seconds after a timed-out send. Our id is nowhere to be
        // found, which reads exactly like "it never arrived" — and sending somebody to re-answer a
        // form that no longer exists is the one instruction that cannot possibly work.
        submitResults = [{ ok: false, code: 'timeout', mutationId: 'mine-1' }];
        stateResult = { ok: true, data: { windows: [] } };

        const f = await mountForm();
        await f.submit();

        assert.doesNotMatch(f.feedback(), /didn't reach the server/);
        assert.match(f.feedback(), /no longer available to you/);
        assert.equal(f.savedCount(), 0);
    });

    test('a NETWORK failure on submit is reconciled like a timeout — and a save that landed says so', async () => {
        // iOS suspends a page mid-request, and a 200 whose body was cut off comes back as `network`
        // too (overtime-data.js). Both are a request the server may well have written. Reported as
        // "Couldn't reach the server", the member pressed Submit again for a week already saved.
        submitResults = [{ ok: false, code: 'network', mutationId: 'm1' }];
        stateResult = { ok: true, data: { windows: [{
            weekEnding: WEEK_ENDING,
            submission: { days: answeredWeek('all_day'), currentRevision: 7, lastMutationId: 'm1' },
        }] } };

        const f = await mountForm();
        await f.submit();

        assert.equal(calls.filter(c => c.call === 'state').length, 1, 'a cut-off submit goes into reconciliation');
        assert.match(f.feedback(), /did save/, 'the member is told the submission that was cut off landed');
        assert.doesNotMatch(f.feedback(), /Couldn't reach/, 'a claim the re-read has just disproved');
        assert.equal(f.win.submission.currentRevision, 7, 'and the form builds on the revision it found');
        assert.equal(f.savedCount(), 1);
    });

    test('…and when the re-read cannot tell, the retry that meets our own save is not "a newer version"', async () => {
        // The second half of the same report. With the id dropped, the retry's conflict compared
        // against nothing, and the member's own cut-off save was described as somebody else's.
        submitResults = [
            { ok: false, code: 'network', mutationId: 'm1' },
            { ok: false, code: 'revision-conflict', data: { lastMutationId: 'm1', currentRevision: 8, days: answeredWeek('all_day') } },
        ];
        stateResult = { ok: false };   // still offline when it re-reads

        const f = await mountForm();
        await f.submit();
        assert.match(f.feedback(), /couldn't confirm whether your form was saved/, 'an unknown outcome admits it');
        await f.submit();
        assert.match(f.feedback(), /Your earlier submission did save/);
        assert.doesNotMatch(f.feedback(), /newer version/, 'the member\'s own save, called somebody else\'s');
    });

    test('a 5xx the server did not name is reconciled too — a function out of time may have written (overtime-ui-10)', async () => {
        // The client's budget is deliberately longer than the server's, so a server that runs out of
        // time answers first, with a bare 504: "Couldn't save (http-504)" about a save that may stand.
        submitResults = [{ ok: false, code: 'http-504', status: 504, mutationId: 'm5' }];
        stateResult = { ok: true, data: { windows: [{
            weekEnding: WEEK_ENDING,
            submission: { days: answeredWeek('all_day'), currentRevision: 7, lastMutationId: 'm5' },
        }] } };
        const f = await mountForm();
        await f.submit();
        assert.equal(calls.filter(c => c.call === 'state').length, 1, 'it goes into reconciliation');
        assert.match(f.feedback(), /did save/);
        assert.doesNotMatch(f.feedback(), /http-504/);
    });

    test('an ordinary refusal does NOT reconcile — there is nothing ambiguous about it', async () => {
        // Reconciliation exists because an abort leaves the outcome unknown. A server that answered
        // has already said what happened, and re-reading after one would be an extra round trip
        // that can only introduce a second opinion.
        submitResults = [{ ok: false, code: 'bad-time', data: { date: DATES[2] } }];

        const f = await mountForm();
        await f.submit();

        assert.equal(calls.filter(c => c.call === 'state').length, 0, 'no re-read after a stated refusal');
        assert.equal(f.submitDisabled(), false, 'and the member can correct it and press again');
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a conflict is shown, never blended', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────

    test('OUR OWN late write and somebody else\'s get opposite words', async () => {
        // The two states are indistinguishable from the client — a version we have not seen is
        // stored either way — and the server tells them apart by naming the id that won. Getting
        // this backwards tells a member their answer was overwritten when it is the stored one, or
        // that their own answer is safely stored when a colleague's is.
        submitResults = [
            { ok: false, code: 'timeout', mutationId: 'mine-1' },
            { ok: false, code: 'revision-conflict', data: { lastMutationId: 'mine-1', currentRevision: 8, days: answeredWeek('all_day') } },
        ];
        stateResult = { ok: false };   // leaves pendingMutationId set, which is the real sequence

        const ours = await mountForm();
        await ours.submit();          // times out, re-read fails, id stays pending
        await ours.submit();          // the late write lands and the server refuses this one
        assert.match(ours.feedback(), /Your earlier submission did save/);

        submitResults = [{ ok: false, code: 'revision-conflict', data: { lastMutationId: 'somebody-else', currentRevision: 8, days: answeredWeek('all_day') } }];
        const theirs = await mountForm();
        await theirs.submit();
        assert.match(theirs.feedback(), /newer version of this form is already saved/);
        assert.match(theirs.feedback(), /haven't overwritten it/);
    });

    test('the conflict\'s one-line description counts available days by the rule, not by "not unavailable"', async () => {
        // A mode this build cannot read (a newer server's) is not availability — `isAvailableAnswer`
        // exists so nothing restates "any mode but unavailable" (overtime-ui-17, contracts-b lead).
        const days = { ...answeredWeek('unavailable'), [DATES[3]]: { mode: 'some_future_mode' } };
        submitResults = [{ ok: false, code: 'revision-conflict', data: { lastMutationId: 'somebody-else', currentRevision: 8, days } }];
        const f = await mountForm();
        await f.submit();
        assert.match(f.feedback(), /available on 0 of 7 days/);
    });

    test('showing the saved version REPLACES every day, and takes its revision with it', async () => {
        // Blending is the hazard the module header names, and it is invisible: a merged week is a
        // perfectly well-formed seven-day answer that neither the member nor the server ever made.
        submitResults = [
            { ok: false, code: 'revision-conflict', data: { lastMutationId: 'somebody-else', currentRevision: 8, days: answeredWeek('all_day') } },
            { ok: true, data: { revision: 9 } },
        ];

        const f = await mountForm();
        await f.submit();

        const show = created.find(e => e.textContent === 'Show the saved version');
        assert.ok(show, 'the conflict offers the stored week rather than describing it');
        await show.fire('click');

        assert.equal(f.win.submission.currentRevision, 8, 'the stored revision is adopted with the stored days');
        for (const d of DATES) {
            assert.equal(f.win.submission.days[d].mode, 'all_day', `${d} reads as the server has it`);
        }

        await f.submit();
        const sends = calls.filter(c => c.call === 'submit');
        assert.equal(sends[1].baseRevision, 8, 'and the next press is made against what was shown');
        for (const d of DATES) {
            assert.equal(sends[1].answers[d].mode, 'all_day', `${d} is sent as the stored answer, not the local one`);
        }
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a save the rest of the page can see', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────

    test('a plain success writes the answers and the revision back into the week', async () => {
        // The week LIST is re-rendered from these same `win` objects, so a submission left out of
        // one shows as "Not submitted yet" to a member who pressed Back on the form they had just
        // watched succeed (v20.75). Nothing errors and the answers are safely on the server.
        submitResults = [{ ok: true, data: { revision: 4 } }, { ok: true, data: { revision: 5 } }];

        const f = await mountForm({ win: { submission: null } });
        await f.fillWeek();       // an empty form, answered the way the page actually answers one
        await f.submit();

        assert.equal(f.win.submission.currentRevision, 4);
        assert.equal(f.savedCount(), 1);

        await f.submit();
        const sends = calls.filter(c => c.call === 'submit');
        assert.equal(sends[0].baseRevision, 0, 'a first submission builds on nothing');
        assert.equal(sends[1].baseRevision, 4, 'and the one after it builds on what came back');
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('what is recorded as saved is what was SENT', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────

    test('an edit made while "Saving…" is not recorded as saved, and stays to submit', async () => {
        // The controls stay live through the send. Copying the working answers AFTER the response
        // stored the unsent edit as the saved week: the rows turned green, isDirty went false, and
        // the server still held the old answer — a member told their change was recorded when it
        // was not, with the leave-guard disarmed.
        const f = await mountForm({ win: { submission: { days: answeredWeek('all_day'), currentRevision: 3 } } });
        duringSubmit = () => f.fillWeek();          // "Not available all week", pressed mid-save
        submitResults = [{ ok: true, data: { revision: 4, serverNow: Date.parse('2026-08-20T09:00:00Z') } }];
        await f.submit();

        const sent = calls.find(c => c.call === 'submit').answers;
        for (const d of DATES) {
            assert.equal(sent[d].mode, 'all_day', 'the send carried the answers as they were at the press');
            assert.equal(f.win.submission.days[d].mode, 'all_day', `${d} is recorded as what was sent`);
        }
        assert.equal(f.handle.isDirty(), true, 'the unsent edit is still waiting to be submitted');
    });

    test('"Not available all week" changes each day\'s MODE and keeps a Sunday-release request', async () => {
        // The page's own button, not a restatement of its loop (test audit, 7 Nov 2026): the rule is
        // pinned in overtime-answer.test.mjs, and only the browser suite drove the button itself.
        // Until v23.87 it wrote a bare `{ mode: 'unavailable' }` over every day, and a staged
        // request to come off the Sunday went with it.
        const sunday = DATES[0];
        const days = { ...answeredWeek('all_day'), [sunday]: { mode: 'all_day', releaseRequested: true } };
        const f = await mountForm({ win: { submission: { days, currentRevision: 3 } } });
        await f.fillWeek();
        await f.submit();

        const sent = calls.find(c => c.call === 'submit').answers;
        assert.deepEqual(sent[sunday], { mode: 'unavailable', releaseRequested: true }, 'the Sunday request was dropped');
        for (const d of DATES.slice(1)) assert.deepEqual(sent[d], { mode: 'unavailable' }, d);
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a form made after its first deadline', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────

    test('does not tell the member answers "were due" before it existed', async () => {
        // The form head is where the window's `openedAt` reaches the words — the rule is pinned in
        // overtime-format.test.mjs, this pins that the form passes the field through at all.
        const initial = Date.parse('2026-08-18T11:00:00Z');
        const f = await mountForm({ win: { phase: 'FINAL_OPEN', submission: null,
            initialDeadlineAt: initial, openedAt: initial + 3600_000 } });
        assert.doesNotMatch(f.host.innerHTML, /were due/);
        assert.match(f.host.innerHTML, /opened after the first deadline/);
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('the receipt names the save that just happened', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────

    const LOADED = Date.parse('2026-08-18T08:42:00Z');
    const NOW = Date.parse('2026-08-20T09:00:00Z');
    const loaded = () => ({ days: answeredWeek('all_day'), currentRevision: 3,
        firstAcceptedAt: LOADED, updatedAt: LOADED });

    test('an amendment moves "last changed" to the moment the server accepted it', async () => {
        // The receipt read `updatedAt` from the page load, so after an amendment it went on naming
        // the previous save — a member checking that their change landed was shown a time before it.
        submitResults = [{ ok: true, data: { revision: 4, serverNow: NOW } }];
        const f = await mountForm({ win: { submission: loaded() } });
        await f.fillWeek();
        await f.submit();
        assert.equal(f.win.submission.updatedAt, NOW);
        assert.equal(f.win.submission.firstAcceptedAt, LOADED, 'the first submission keeps its own time');
    });

    test('a day the saved version leaves empty is empty once it is shown — never this screen\'s answer', async () => {
        const saved = answeredWeek('all_day');
        delete saved[DATES[6]];
        submitResults = [{ ok: false, code: 'revision-conflict', data: { lastMutationId: 'somebody-else', currentRevision: 8, days: saved } },
            { ok: true, data: { revision: 9 } }];
        const f = await mountForm();
        await f.fillWeek();
        await f.submit();
        await created.find(e => e.textContent === 'Show the saved version').fire('click');
        await f.submit();
        const sends = calls.filter(c => c.call === 'submit');
        // Refused as unfinished, or sent without the day: never with this screen's answer blended in.
        assert.ok(sends.length === 1 || !(DATES[6] in sends[1].answers), 'the empty day was sent with the local answer blended in');
    });

    test('a no-op changes nothing, so the time it last changed stands', async () => {
        submitResults = [{ ok: true, data: { revision: 3, noop: true, serverNow: NOW } }];
        const f = await mountForm({ win: { submission: loaded() } });
        await f.submit();
        assert.equal(f.win.submission.updatedAt, LOADED);
    });

    test('a first submission is stamped both ways', async () => {
        submitResults = [{ ok: true, data: { revision: 1, created: true, serverNow: NOW } }];
        const f = await mountForm({ win: { submission: null } });
        await f.fillWeek();
        await f.submit();
        assert.equal(f.win.submission.firstAcceptedAt, NOW);
        assert.equal(f.win.submission.updatedAt, NOW);
    });

    test('showing the saved version after a conflict takes the stored time with it', async () => {
        submitResults = [{ ok: false, code: 'revision-conflict', data: {
            lastMutationId: 'somebody-else', currentRevision: 8, days: answeredWeek('all_day'), updatedAt: NOW } }];
        const f = await mountForm({ win: { submission: loaded() } });
        await f.fillWeek();
        await f.submit();
        await created.find(e => e.textContent === 'Show the saved version').fire('click');
        assert.equal(f.win.submission.updatedAt, NOW);
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('the phase the server answers with is the phase the form shows (overtime-ui-5)', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────
    // The page keeps no timer (overtime-app.js says why), so a form opened at 11:52 on deadline day
    // learns of 12:00 only from an answer already in hand: the submit response carries the server's
    // phase, and the form threw it away.

    test('a save accepted after the first deadline moves the head on, as the server says', async () => {
        submitResults = [{ ok: true, data: { revision: 4, phase: 'FINAL_OPEN', serverNow: Date.parse('2026-08-25T11:03:00Z') } }];
        const f = await mountForm();
        await f.fillWeek();
        await f.submit();
        assert.equal(f.win.phase, 'FINAL_OPEN');
        const head = f.host.parts['.ot-form-head'].innerHTML;
        assert.match(head, /Answers were due/, 'the first deadline is past tense');
        assert.doesNotMatch(head, /Answers due /, 'not "Answers due" a deadline the server has passed');
    });

    test('a `closed` refusal leaves a read-only form showing the record, not live controls', async () => {
        // It said "This form closed…" and left every control live, Submit enabled, the leave-guard
        // armed over answers nothing would take, and the update reload held for a busy page.
        submitResults = [{ ok: false, code: 'closed', status: 409, data: { error: 'closed', phase: 'CLOSED' } }];
        const f = await mountForm({ win: { submission: { days: answeredWeek('all_day'), currentRevision: 3 } } });
        await f.fillWeek();                                  // "Not available" ×7 — edits the server now refuses
        await f.submit();
        assert.equal(f.win.phase, 'CLOSED');
        assert.equal(f.handle.isDirty(), false, 'nothing is left that could be submitted');
        assert.equal(f.host.parts['.ot-submit'].removed, true, 'Submit is gone');
        assert.equal(f.host.parts['.ot-bulk-row'].removed, true, 'and the all-week shortcut with it');
        const days = f.host.parts['.ot-days'].innerHTML;
        assert.doesNotMatch(days, /data-mode=/, 'no option can be pressed');
        assert.equal((days.match(/Available all day/g) || []).length, 7, 'it shows what was RECORDED');
        assert.doesNotMatch(days, /Not available/, 'not the refused edits');
        assert.match(f.feedback(), /not saved/);
        assert.match(f.feedback(), /what you submitted earlier stands/);
        assert.equal(calls.filter(c => c.call === 'submit').length, 1);
    });

    test('…and with nothing submitted before, it says nothing was', async () => {
        submitResults = [{ ok: false, code: 'closed', status: 409, data: { error: 'closed', phase: 'CLOSED' } }];
        const f = await mountForm({ win: { submission: null } });
        await f.fillWeek();
        await f.submit();
        assert.match(f.feedback(), /nothing was submitted for this week/);
        assert.equal((f.host.parts['.ot-days'].innerHTML.match(/Not answered/g) || []).length, 7);
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a closed form does not invite answers (overtime-ui-16)', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────
    test('a failed roster read on a CLOSED form does not say availability can still be entered', async () => {
        rosterFor = 'error';
        const closed = await mountForm({ win: { phase: 'CLOSED' } });
        assert.match(closed.host.innerHTML, /Couldn't confirm your current MYB roster\./);
        assert.doesNotMatch(closed.host.innerHTML, /still enter availability/);
        const open = await mountForm();
        assert.match(open.host.innerHTML, /still enter availability using custom times/, 'an open form still says what works');
    });

    test('and a form the server CLOSES under the member drops that sentence too', async () => {
        rosterFor = 'error';
        submitResults = [{ ok: false, code: 'closed', status: 409, data: { error: 'closed', phase: 'CLOSED' } }];
        const f = await mountForm();
        await f.submit();
        assert.doesNotMatch(f.host.parts['.ot-roster-warning'].innerHTML, /still enter availability/);
        assert.match(f.host.parts['.ot-roster-warning'].innerHTML, /Couldn't confirm your current MYB roster\./);
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a closed week says what it HOLDS (18 Nov 2026)', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────
    // "Final availability recorded." stood above seven days reading "Not answered" — a newest closed
    // week is where the page lands when nothing is open, and the member's week list had already
    // dropped that line for exactly this reason ("Nothing was submitted").
    test('with a submission, the final availability is recorded', async () => {
        const f = await mountForm({ win: { phase: 'CLOSED' } });
        assert.match(f.host.innerHTML, /Final availability recorded\./);
        assert.doesNotMatch(f.host.innerHTML, /Nothing was submitted/);
    });

    test('with nothing submitted, it says so — never "recorded" above seven unanswered days', async () => {
        const f = await mountForm({ win: { phase: 'CLOSED', submission: null } });
        assert.match(f.host.innerHTML, /Nothing was submitted for this week\./);
        assert.doesNotMatch(f.host.innerHTML, /Final availability recorded/);
        assert.equal((f.host.parts['.ot-days'].innerHTML.match(/Not answered/g) || []).length, 7,
            'and the days beneath it agree');
    });
});

/** The control a case presses, by its attribute and date — the one the latest paint wired. */
const control = (/** @type {any} */ f, /** @type {string} */ attr, /** @type {string} */ date) =>
    f.host.parts['.ot-days'].querySelectorAll(`[${attr}]`).find((/** @type {any} */ b) => b.getAttribute(attr) === date);

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('a saved tick stays on the form after the day stops offering it (overtime-ui-6)', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────
    // The form's own rule for a saved MODE is that the member must see it (dayBlock). A saved
    // Sunday-release request or 12-hour tick was the exception: hidden once the day stopped offering
    // it, impossible to withdraw, re-sent with every save, and still flagged on the reviewer's row.

    test('a release request on a Sunday that is now a rest day is shown, and can be withdrawn', async () => {
        const SUN = DATES[0];   // every day is a rest day in the default roster, so nothing offers the request
        const days = { ...answeredWeek('unavailable'), [SUN]: { mode: 'unavailable', releaseRequested: true } };
        const f = await mountForm({ win: { submission: { days, currentRevision: 3 } } });
        assert.equal(control(f, 'data-release', SUN)?.checked, true, 'the saved request has its tick, ticked');
        assert.match(f.host.parts['.ot-days'].innerHTML, /Asked to come off this Sunday/);
        control(f, 'data-release', SUN).checked = false;
        await control(f, 'data-release', SUN).fire('change');
        await f.submit();
        assert.deepEqual(calls.find(c => c.call === 'submit').answers[SUN], { mode: 'unavailable' },
            'withdrawn, so no longer sent');
    });

    test('a 12-hour tick on a day that now reaches twelve rostered hours is shown, and can be removed', async () => {
        const TUE = DATES[2];
        rosterFor = (d) => (d === TUE ? { shift: '07:00-19:00', isRest: false, hasTime: true, overnight: false,
            start: '07:00', end: '19:00', rosteredMinutes: 720 } : REST);
        const days = { ...answeredWeek('unavailable'), [TUE]: { mode: 'before', until: '07:00', fullTwelve: true } };
        const f = await mountForm({ win: { submission: { days, currentRevision: 3 } } });
        assert.equal(control(f, 'data-fulltwelve', TUE)?.checked, true, 'the saved tick is on the form');
        control(f, 'data-fulltwelve', TUE).checked = false;
        await control(f, 'data-fulltwelve', TUE).fire('change');
        await f.submit();
        assert.deepEqual(calls.find(c => c.call === 'submit').answers[TUE], { mode: 'before', until: '07:00' });
    });

    test('…and a day with nothing saved still offers neither (the gates themselves stand)', async () => {
        const f = await mountForm();   // rest days throughout, nothing ticked
        assert.doesNotMatch(f.host.parts['.ot-days'].innerHTML, /data-release=/);
    });
});

// ────────────────────────────────────────────────────────────────────────────────────────────────
describe('an out-of-date Before/After answer has a way to the shift as it is now (overtime-ui-18)', () => {
// ────────────────────────────────────────────────────────────────────────────────────────────────
    // Re-pressing the chosen option keeps the saved answer (the v20.75 rule), and the new time
    // appeared only after choosing something else first — so the note said "change it" and offered
    // no visible way to. The owner's default: make that route visible, the smallest change.
    const MON = DATES[1];
    const NINE = { shift: '09:00-17:00', isRest: false, hasTime: true, overnight: false,
        start: '09:00', end: '17:00', rosteredMinutes: 480 };

    test('the note offers the new time, and one press moves the answer — and keeps what rode on it', async () => {
        rosterFor = (d) => (d === MON ? NINE : REST);
        const days = { ...answeredWeek('unavailable'), [MON]: { mode: 'before', until: '07:00', fullTwelve: true } };
        const f = await mountForm({ win: { submission: { days, currentRevision: 3 } } });
        assert.match(f.host.parts['.ot-days'].innerHTML, /data-reanchor="2026-08-31"[^>]*>Change it to before 09:00</);
        await control(f, 'data-reanchor', MON).fire('click');
        assert.doesNotMatch(f.host.parts['.ot-days'].innerHTML, /Your shift has changed/, 'no longer out of date');
        await f.submit();
        assert.deepEqual(calls.find(c => c.call === 'submit').answers[MON], { mode: 'before', until: '09:00', fullTwelve: true });
    });

    test('Before & after moves both boundaries', async () => {
        rosterFor = (d) => (d === MON ? NINE : REST);
        const days = { ...answeredWeek('unavailable'), [MON]: { mode: 'before_after', until: '07:00', from: '15:00' } };
        const f = await mountForm({ win: { submission: { days, currentRevision: 3 } } });
        assert.match(f.host.parts['.ot-days'].innerHTML, />Change it to before 09:00 and after 17:00</);
        await control(f, 'data-reanchor', MON).fire('click');
        await f.submit();
        assert.deepEqual(calls.find(c => c.call === 'submit').answers[MON], { mode: 'before_after', until: '09:00', from: '17:00' });
    });

    test('no offer where the roster no longer has that boundary — a rest day, or an overnight "after"', async () => {
        const after = { ...answeredWeek('unavailable'), [MON]: { mode: 'after', from: '15:00' } };
        rosterFor = () => REST;
        const rest = await mountForm({ win: { submission: { days: after, currentRevision: 3 } } });
        assert.match(rest.host.parts['.ot-days'].innerHTML, /Your shift has changed/, 'premise: the answer is out of date');
        assert.doesNotMatch(rest.host.parts['.ot-days'].innerHTML, /data-reanchor/);
        rosterFor = (d) => (d === MON ? { shift: '22:00-07:00', isRest: false, hasTime: true, overnight: true,
            start: '22:00', end: '07:00', rosteredMinutes: 540 } : REST);
        const night = await mountForm({ win: { submission: { days: after, currentRevision: 3 } } });
        assert.doesNotMatch(night.host.parts['.ot-days'].innerHTML, /data-reanchor/,
            'an overnight duty offers no "after" — the server would refuse it');
    });
});

// THE ALL-WEEK SHORTCUT NAMES THE BUTTON ON SCREEN (confirm review, Nov 2026). Editing a saved answer the
// button reads "Save changes", and both the question and the line after it said "press Submit".
describe('the all-week shortcut names the button that will send it', () => {
    test('a first answer: "Submit availability"', async () => {
        const f = await mountForm({ win: { submission: null } });
        await f.fillWeek();
        assert.match(asked.at(-1)?.message ?? '', /Nothing is sent until you press Submit availability\.$/);
        assert.match(f.feedback(), /press Submit availability to send your answer/);
    });
    test('a saved answer being changed: "Save changes"', async () => {
        const f = await mountForm();
        await f.fillWeek();
        assert.match(asked.at(-1)?.message ?? '', /Nothing is sent until you press Save changes\.$/);
        assert.match(f.feedback(), /press Save changes to send your answer/);
        assert.equal(f.host.parts['.ot-submit'].textContent, 'Save changes', 'premise: the button the member sees');
    });
});
