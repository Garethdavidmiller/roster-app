// @lane hygiene
/**
 * admin-leave-year.test.mjs — the Annual Leave card's "which year's allowance" panel (v25.18).
 * Run: node scripts/run-tests.mjs test/admin-leave-year.test.mjs   (part of `npm run test:hygiene`)
 *
 * The markup is pure, so what a reader is OFFERED is tested without a page: which button is pressed,
 * which is refused and why, and that the figures say what `alPosition` says. The wiring — that a tap
 * reaches the save, with the right day and year, and what the line under the panel then says — is driven
 * here with a stand-in page; the real page's half is the browser's, in e2e/admin-leave-booking.spec.js.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom } from './fake-dom.mjs';
import { asksReload } from '../status-text.js';
import { leaveYearPanelHtml, leftWords, initLeaveYearPanel } from '../admin-leave-year.js';

/** One January group as `leaveYearChoices` returns it. */
const group = (/** @type {any} */ over = {}) => ({
    january: 2027, prev: 2026, prevOpen: true,
    days: [{ date: '2027-01-05', from: 2027 }, { date: '2027-01-06', from: 2026 }],
    positions: { 2026: { remaining: 3 }, 2027: { remaining: 30 } },
    ...over,
});
/** The `<button>` for a date and year, as a string. */
const button = (/** @type {string} */ html, /** @type {string} */ date, /** @type {number} */ year) =>
    html.match(new RegExp(`<button[^>]*data-date="${date}" data-year="${year}"[^>]*>`))?.[0] ?? '';

describe('what the panel offers', () => {
    test('each day offers both years, with the one it comes out of pressed', () => {
        const html = leaveYearPanelHtml([group()]);
        assert.match(button(html, '2027-01-05', 2027), /aria-pressed="true"/);
        assert.match(button(html, '2027-01-05', 2026), /aria-pressed="false"/);
        assert.match(button(html, '2027-01-06', 2026), /aria-pressed="true"/);
        assert.match(html, /Tue 5 Jan/);
    });

    test('both years\' figures, in the words a reader uses', () => {
        assert.match(leaveYearPanelHtml([group()]), /2026: 3 days left · 2027: 30 days left/);
        assert.equal(leftWords(1), '1 day left');
        assert.equal(leftWords(0), '0 days left');
        assert.equal(leftWords(-2), '2 over');
    });

    test('THE CAP: with the earlier year full, it is refused on a day still on the later year — and says why', () => {
        const html = leaveYearPanelHtml([group({ prevOpen: false, positions: { 2026: { remaining: 0 }, 2027: { remaining: 30 } } })]);
        assert.match(button(html, '2027-01-05', 2026), / disabled/);
        assert.match(html, /2026 has no days left, so no more days can be moved to 2026\./);
        assert.doesNotMatch(html, /stay on 2027/, 'untrue of a day already moved to 2026 (external review of v26.55)');
    });

    test('OPEN AT 0 DAYS LEFT — the Boxing Day day in lieu covers the move — the button is open and one line says why', () => {
        // Admin audit, 16 Dec 2026: a January day charged back can spend the earlier year's Boxing Day day in lieu
        // (al-entitlement.js `movesBackWithin`), so `prevOpen` can be true beside "0 days left".
        const html = leaveYearPanelHtml([group({ prevOpen: true, positions: { 2026: { remaining: 0 }, 2027: { remaining: 30 } } })]);
        assert.doesNotMatch(button(html, '2027-01-05', 2026), / disabled/);
        assert.match(html, /2026: 0 days left/);
        assert.match(html, /2026 shows no days left, but its day in lieu for working Boxing Day can cover one more January day moved back to 2026\./);
        // CONTROL: with days left, no such line; and closed, the closed line alone.
        assert.doesNotMatch(leaveYearPanelHtml([group()]), /day in lieu/);
        assert.doesNotMatch(leaveYearPanelHtml([group({ prevOpen: false, positions: { 2026: { remaining: 0 }, 2027: { remaining: 30 } } })]), /day in lieu/);
        // …and while the figures are unchecked, the unchecked line is the one said.
        assert.doesNotMatch(leaveYearPanelHtml([group({ positions: { 2026: { remaining: 0 }, 2027: { remaining: 30 } } })], { unchecked: true }), /day in lieu/);
    });

    // Review, 1 Dec 2026: the earlier year's room was the CODE's figure while the clerks' was unread or failed.
    test('THE CLERKS\' FIGURES UNCHECKED: the earlier year is closed on a day still on the later one, and says why', () => {
        const html = leaveYearPanelHtml([group()], { unchecked: true });
        assert.match(button(html, '2027-01-05', 2026), / disabled/);
        assert.doesNotMatch(button(html, '2027-01-06', 2027), / disabled/, 'moving forward is never held');
        assert.doesNotMatch(button(html, '2027-01-06', 2026), / disabled/, 'nor a day’s own pressed year');
        assert.match(html, /The allowance figures couldn’t be checked yet, so no more days can be moved to 2026 for now\./);
        assert.doesNotMatch(leaveYearPanelHtml([group()]), /couldn’t be checked/);
    });

    test('while a day saves, EVERY day\'s buttons are disabled — a tap on another day would be refused anyway', () => {
        const html = leaveYearPanelHtml([group()], { busyDate: '2027-01-05' });
        assert.match(button(html, '2027-01-05', 2026), / disabled/);
        assert.match(button(html, '2027-01-05', 2027), / disabled/);
        assert.match(button(html, '2027-01-06', 2027), / disabled/, 'another day looked pressable and its tap was dropped');
        // CONTROL: nothing saving, nothing held.
        assert.doesNotMatch(button(leaveYearPanelHtml([group()]), '2027-01-06', 2027), / disabled/);
    });

    test('each day\'s pair is a labelled group, so a screen reader hears which day it is choosing for', () => {
        assert.match(leaveYearPanelHtml([group()]), /role="group" aria-label="Which year’s allowance Tue 5 Jan comes out of"/);
    });
});

describe('the wiring, with a stand-in page', () => {
    /** Run `fn` with the leave-year switch pinned (`__E2E.leaveYearChoice`; ON since v25.19), or with nothing pinned
     *  (`undefined`), and put the page's `__E2E` back afterwards. @param {boolean|undefined} on @param {() => Promise<void>} fn */
    async function withSwitch(on, fn) {
        const g = /** @type {any} */ (globalThis);
        const was = g.__E2E;
        if (on === undefined) delete g.__E2E; else g.__E2E = { leaveYearChoice: on };
        try { await fn(); } finally { if (was === undefined) delete g.__E2E; else g.__E2E = was; }
    }
    /** A tiny element: enough DOM for the panel to draw into and be clicked. */
    function fakeEl() {
        /** @type {any} */
        const el = { hidden: true, innerHTML: '', textContent: '', className: '', listeners: /** @type {any[]} */ ([]) };
        el.addEventListener = (/** @type {string} */ _t, /** @type {any} */ fn) => el.listeners.push(fn);
        return el;
    }
    const MEMBER = { name: 'G. Miller', role: 'CEA', rosterType: 'main', currentWeek: 3 };
    const deps = (/** @type {any} */ over = {}) => ({
        root: fakeEl(), body: fakeEl(), feedback: domFrom('<div id="f"></div>').document.getElementById('f'),
        getMember: () => MEMBER, hasAuthority: () => true,
        getOverrides: () => [{ memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave', value: 'AL' }],
        todayStr: () => '2026-11-03',
        save: async () => {}, onSaved: () => {}, failureMessage: () => 'failed',
        ...over,
    });

    test('hidden while the switch is off — for everyone, whatever they hold', async () => {
        await withSwitch(false, async () => {
            const d = deps();
            initLeaveYearPanel(d).refresh();
            assert.equal(d.root.hidden, true);
            assert.equal(d.body.innerHTML, '');
        });
    });

    test('ON by default — with nothing pinned, a member with January leave sees the panel', async () => {
        await withSwitch(undefined, async () => {
            const d = deps();
            initLeaveYearPanel(d).refresh();
            assert.equal(d.root.hidden, false);
            assert.match(d.body.innerHTML, /data-date="2027-01-05"/);
        });
    });

    test('with the switch on, a tap saves THAT day on THAT year — and the default year saves as nothing', async () => {
        await withSwitch(true, async () => {
            /** @type {any[]} */
            const saved = [];
            const d = deps({ save: async (/** @type {any} */ a) => { saved.push(a); } });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            const tap = async (/** @type {number} */ year) => {
                const btn = { disabled: false, dataset: { date: '2027-01-05', year: String(year) },
                    getAttribute: () => 'false' };
                await d.body.listeners[0]({ target: { closest: () => btn } });
            };
            await tap(2026);
            await tap(2027);
            assert.deepEqual(saved, [
                { memberName: 'G. Miller', date: '2027-01-05', leaveYear: 2026 },
                { memberName: 'G. Miller', date: '2027-01-05', leaveYear: null },
            ]);
            assert.match(d.feedback.textContent, /now comes out of 2027’s allowance/);
        });
    });

    // Test audit, third pass (22 Dec 2026): each of these three lines of the handler could be deleted with this
    // file green — the guard on the year already pressed, the page's refresh after a save, and the cleared-days line.
    test('a tap on the year a day is ALREADY on, or on a disabled button, saves nothing', async () => {
        await withSwitch(true, async () => {
            /** @type {any[]} */ const saved = [];
            const d = deps({ save: async (/** @type {any} */ a) => { saved.push(a); } });
            initLeaveYearPanel(d).refresh();
            const tap = (/** @type {any} */ over) => d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false', ...over }) } });
            await tap({ getAttribute: (/** @type {string} */ k) => (k === 'aria-pressed' ? 'true' : null) });
            await tap({ disabled: true });
            assert.deepEqual(saved, [], 'a second write of the year the day is on, or a write the panel had closed');
            assert.equal(d.feedback.textContent, '', 'and nothing is said about a save that did not happen');
            // CONTROL: the same tap on an open, unpressed button is the save.
            await tap({});
            assert.deepEqual(saved, [{ memberName: 'G. Miller', date: '2027-01-05', leaveYear: 2026 }]);
        });
    });

    test('a save that lands tells the page once (the banner and lists redraw); a save that fails does not', async () => {
        await withSwitch(true, async () => {
            let told = 0, fail = false;
            const d = deps({ onSaved: () => { told++; }, save: async () => { if (fail) throw new Error('x'); } });
            initLeaveYearPanel(d).refresh();
            const tap = () => d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            await tap();
            assert.equal(told, 1, 'the page was not told the leave on record changed');
            fail = true;
            await tap();
            assert.equal(d.feedback.textContent, '⚠ failed', 'premise: the second save failed');
            assert.equal(told, 1, 'a failed save changed nothing, so there is nothing to redraw');
        });
    });

    test('a save that cleared a change staged on the day in Change a Shift says so, after its own line', async () => {
        await withSwitch(true, async () => {
            const d = deps({ save: async () => ['2027-01-05'] });
            initLeaveYearPanel(d).refresh();
            await d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            assert.equal(d.feedback.textContent, '✓ Saved — Tue 5 Jan now comes out of 2026’s allowance. '
                + 'Your unsaved change to Tue 5 Jan in Change a Shift was cleared, because that day has just changed. Set it again if you still want it.');
            assert.equal(d.feedback.className, 'feedback success');
        });
    });

    test('a member picked while the save is out: the line says whose day it was, and their panel is held only until it lands', async () => {
        // Invented members. A manager who switched member mid-save had "Saved — Tue 5 Jan …" drawn under the
        // next member's panel, about a day that was not theirs, and that member's same day greyed out.
        await withSwitch(true, async () => {
            const A = { ...MEMBER, name: 'A. Person' }, B = { ...MEMBER, name: 'B. Person' };
            let shown = A;
            /** @type {() => void} */ let land = () => {};
            /** @type {() => void} */ let refuse = () => {};
            const d = deps({
                getMember: () => shown,
                getOverrides: () => [A, B].map(m => ({ memberName: m.name, date: '2027-01-05', type: 'annual_leave', value: 'AL' })),
                save: () => new Promise((resolve, reject) => { land = () => resolve([]); refuse = () => reject(new Error('x')); }),
            });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            const tap = () => d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            let saving = tap();
            shown = B; panel.refresh();   // the page's member switch
            // B's panel is held while A's save is out — its tap would be refused — and freed when it lands.
            assert.match(button(d.body.innerHTML, '2027-01-05', 2026), / disabled/);
            land(); await saving;
            assert.doesNotMatch(button(d.body.innerHTML, '2027-01-05', 2026), / disabled/, 'B\'s panel freed once A\'s save lands');
            assert.equal(d.feedback.textContent, '✓ Saved — A. Person’s Tue 5 Jan now comes out of 2026’s allowance.');
            // …and a refusal, the same: it is about A's day.
            shown = A; panel.refresh();
            saving = tap();
            shown = B; panel.refresh();
            refuse(); await saving;
            assert.equal(d.feedback.textContent, '⚠ A. Person’s Tue 5 Jan: failed');
            // CONTROL: on the member's own panel the line is as it always was.
            shown = A; panel.refresh();
            saving = tap();
            land(); await saving;
            assert.equal(d.feedback.textContent, '✓ Saved — Tue 5 Jan now comes out of 2026’s allowance.');
        });
    });

    test('A REFUSAL IS NEVER HIDDEN WITH THE PANEL — the day refused was the only one listed, and went meanwhile', async () => {
        // Invented member. The refusal line sits inside the panel, and the redraw that follows the refusal
        // finds the list empty: the panel hid, taking the only words about the refusal with it.
        await withSwitch(true, async () => {
            let overrides = [{ memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave', value: 'AL' }];
            let shown = MEMBER;
            const d = deps({
                getMember: () => shown,
                getOverrides: () => overrides,
                save: async () => { overrides = []; throw new Error('changed'); },
                failureMessage: () => asksReload('This day has changed since the page loaded, so nothing was saved. Reload the page.'),
            });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            assert.equal(d.root.hidden, false);
            await d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            assert.equal(d.feedback.textContent, '⚠ This day has changed since the page loaded, so nothing was saved. Reload the page.Reload the page', 'the words, then the button');
            assert.equal(d.body.innerHTML, '', 'nothing is listed now');
            assert.equal(d.root.hidden, false, 'the refusal is still on screen');
            panel.refresh();   // a later redraw for the same member keeps it
            assert.equal(d.root.hidden, false);
            // A member switch clears the line, and the empty panel hides as before.
            shown = { ...MEMBER, name: 'B. Person' };
            panel.refresh();
            assert.deepEqual([d.feedback.textContent, d.root.hidden], ['', true]);
            // CONTROL: a SUCCESS line does not hold an empty panel open.
            shown = MEMBER;
            panel.refresh();   // the switch back, which clears the line, before the success is written
            d.feedback.textContent = 'Saved — Tue 5 Jan now comes out of 2026’s allowance.';
            d.feedback.className = 'feedback success';
            panel.refresh();
            assert.equal(d.root.hidden, true);
        });
    });

    test('one save at a time: a tap while a save is out saves nothing — and a member switch clears the last line', async () => {
        await withSwitch(true, async () => {
            /** @type {any[]} */ const saved = [];
            /** @type {() => void} */ let land = () => {};
            let shown = MEMBER;
            const d = deps({
                getMember: () => shown,
                getOverrides: () => ['2027-01-05', '2027-01-06'].map(date => ({ memberName: 'G. Miller', date, type: 'annual_leave', value: 'AL' })),
                save: (/** @type {any} */ a) => { saved.push(a); return new Promise(resolve => { land = () => resolve([]); }); },
            });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            const tap = (/** @type {string} */ date) => d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date, year: '2026' }, getAttribute: () => 'false' }) } });
            const first = tap('2027-01-05');
            await tap('2027-01-06');   // pressed while the first is out (a button the page had not yet redrawn)
            land(); await first;
            assert.deepEqual(saved.map(a => a.date), ['2027-01-05']);
            assert.match(d.feedback.textContent, /^✓ Saved/);
            shown = { ...MEMBER, name: 'B. Person' };
            panel.refresh();
            assert.equal(d.feedback.textContent, '', 'the last member\'s line is not left under the next member\'s panel');
        });
    });

    test('THE ROOM IS ASKED AGAIN AFTER THE WAIT: the earlier year filled meanwhile, so the day is not moved', async () => {
        // The tap was drawn while 2026 had room; the clerks' figures (or a colleague's booking) landed during
        // the wait and 2026 is now over. The tap is the save, with no bar to ask again — so the handler asks.
        await withSwitch(true, async () => {
            /** @type {any[]} */ const saved = [];
            const january = { memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave', value: 'AL' };
            /** @type {any[]} */ let overrides = [january];
            /** @type {any[]} */ const full2026 = [];
            for (let d = new Date(Date.UTC(2026, 2, 2)); full2026.length < 40; d.setUTCDate(d.getUTCDate() + 1)) {
                if (d.getUTCDay() !== 0) full2026.push({ memberName: 'G. Miller', date: d.toISOString().slice(0, 10), type: 'annual_leave', value: 'AL', replacedType: 'shift' });
            }
            let state = 'unchecked';
            const allowance = { state: () => state, whenReady: async () => { state = 'loaded'; overrides = [...full2026, january]; } };
            const d = deps({ getOverrides: () => overrides, save: async (/** @type {any} */ a) => { saved.push(a); }, allowance });
            initLeaveYearPanel(d).refresh();
            await d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            assert.deepEqual(saved, []);
            assert.equal(d.feedback.textContent, '⚠ Not moved — 2026 has no days left.');
            // …and a day that went during the wait (deleted from another card) is said as that, never as a year with none left.
            overrides = [january];
            allowance.whenReady = async () => { overrides = []; };
            await d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            assert.equal(d.feedback.textContent, '⚠ Not moved — this day is no longer listed as leave that can move. Check Saved Changes to see what it holds now.');
            // A wait that THROWS frees the buttons: held for good, no January day could be moved until a reload.
            overrides = [january];
            allowance.whenReady = async () => { throw new Error('x'); };
            await d.body.listeners[0]({ target: { closest: () =>
                ({ disabled: false, dataset: { date: '2027-01-05', year: '2026' }, getAttribute: () => 'false' }) } });
            assert.equal(d.feedback.textContent, '⚠ failed');
            assert.doesNotMatch(button(d.body.innerHTML, '2027-01-05', 2026), / disabled/);
            assert.deepEqual(saved, []);
        });
    });

    // THE KEYBOARD KEEPS ITS PLACE (24 Dec 2026). The panel is rebuilt before and after every save, which would drop a
    // keyboard user to the top of the page. The browser half is e2e/admin-leave-booking.spec.js; only this one asks what
    // happens to somebody who has moved on.
    test('a save made from the keyboard hands focus back to the same day\'s button once it can be pressed — and not if it has moved on', async () => {
        await withSwitch(true, async () => {
            const g = /** @type {any} */ (globalThis), was = g.document;
            const page = { body: { id: 'page' }, activeElement: /** @type {any} */ (null) };
            g.document = page;
            try {
                /** @type {() => void} */ let land = () => {};
                /** @type {any[]} */ let overrides = [{ memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave', value: 'AL' }];
                const d = deps({ getOverrides: () => overrides, save: () => new Promise(r => { land = () => {
                    overrides = [{ ...overrides[0], leaveYear: 2026 }]; r([]); }; }) });
                // The buttons as drawn, one set per drawing, so a button from the drawing before is no longer in the panel.
                let html = '', drawn = /** @type {any[]} */ ([]);
                Object.defineProperty(d.body, 'innerHTML', { get: () => html, set: v => {
                    html = v;
                    if (drawn.includes(page.activeElement)) page.activeElement = page.body;   // its button went with the old panel
                    drawn = [...v.matchAll(/<button[^>]*data-date="([^"]+)" data-year="(\d+)"[^>]*>/g)].map(m => {
                        /** @type {any} */ const b = { dataset: { date: m[1], year: m[2] }, disabled: / disabled/.test(m[0]),
                            classList: { contains: (/** @type {string} */ c) => c === 'leaveyear-opt' },
                            getAttribute: (/** @type {string} */ k) => (k === 'aria-pressed' ? String(/aria-pressed="true"/.test(m[0])) : null),
                            closest: () => b, focus() { page.activeElement = b; } };
                        return b;
                    });
                } });
                d.body.contains = (/** @type {any} */ x) => drawn.includes(x);
                d.body.querySelectorAll = () => drawn;
                const panel = initLeaveYearPanel(d);
                panel.refresh();
                const button2026 = () => drawn.find(b => b.dataset.year === '2026');

                button2026().focus();
                let saving = d.body.listeners[0]({ target: button2026() });
                assert.ok(drawn.every(b => b.disabled), 'premise: every button is held while the day saves');
                assert.equal(page.activeElement, page.body, 'premise: the redraw took the focused button with it');
                land(); await saving;
                assert.equal(page.activeElement, button2026(), 'the keyboard was left at the top of the page');

                // …and somebody who has gone elsewhere meanwhile is not pulled back.
                overrides = [{ ...overrides[0], leaveYear: undefined }];
                panel.refresh();
                button2026().focus();
                saving = d.body.listeners[0]({ target: button2026() });
                const elsewhere = { id: 'elsewhere' };
                page.activeElement = elsewhere;
                land(); await saving;
                assert.equal(page.activeElement, elsewhere);
            } finally { if (was === undefined) delete g.document; else g.document = was; }
        });
    });

    test('unread records show nothing — an unread member and one with no leave look alike', async () => {
        await withSwitch(true, async () => {
            const d = deps({ hasAuthority: () => false });
            initLeaveYearPanel(d).refresh();
            assert.equal(d.root.hidden, true);
        });
    });

    test('A MOVE BACK WAITS FOR THE CLERKS\' FIGURES, and is refused when they cannot be checked — a move forward never waits', async () => {
        await withSwitch(true, async () => {
            /** @type {any[]} */ const saved = [];
            let state = 'unchecked';
            let waited = 0;
            const allowance = { state: () => state, whenReady: async () => { waited++; } };
            const d = deps({ save: async (/** @type {any} */ a) => { saved.push(a); }, allowance });
            const panel = initLeaveYearPanel(d);
            panel.refresh();
            assert.match(d.body.innerHTML, /couldn’t be checked yet/);
            const tap = async (/** @type {number} */ year) => {
                const btn = { disabled: false, dataset: { date: '2027-01-05', year: String(year) }, getAttribute: () => 'false' };
                await d.body.listeners[0]({ target: { closest: () => btn } });
            };
            // A tap drawn before the figures failed: waited for, asked again, refused, nothing saved.
            await tap(2026);
            assert.deepEqual([saved, waited], [[], 1]);
            assert.match(d.feedback.textContent, /Not moved — the allowance figures couldn’t be checked/);
            // Forward is never held.
            await tap(2027);
            assert.deepEqual([saved.length, waited], [1, 1]);
            // The figures land meanwhile: the wait is asked again, and the move goes.
            state = 'stale';
            await tap(2026);
            assert.equal(saved.length, 1, "'stale' is not a check");
            allowance.whenReady = async () => { waited++; state = 'loaded'; };
            await tap(2026);
            assert.deepEqual(saved.at(-1), { memberName: 'G. Miller', date: '2027-01-05', leaveYear: 2026 });
            assert.doesNotMatch(d.body.innerHTML, /couldn’t be checked yet/);
        });
    });
});
