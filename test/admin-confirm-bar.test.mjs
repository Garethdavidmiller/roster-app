// @ts-check
// @lane hygiene
/**
 * admin-confirm-bar.test.mjs — the over-allowance question on admin.html (admin-confirm-bar.js).
 * Run with: node scripts/run-tests.mjs test/admin-confirm-bar.test.mjs   (part of `npm run test:hygiene`)
 *
 * The bar is shared by four cards, and the rule worth pinning is OWNERSHIP: a card may take down only
 * its own question (review, 21 Nov 2026), while a member change, Cancel and Save anyway end whichever
 * question is showing. And the week grid's held batch carries its own receipt — the days its plan left
 * alone — through `show`, so "Save anyway" names them. Driven through the real controller and its two
 * real button handlers; the page's elements are small fakes that record what was done to them.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DELETE_ANYWAY, createConfirmBar } from '../admin-confirm-bar.js';

/** An element with the parts the bar touches, and a way to press it. */
function fakeEl(/** @type {string} */ name) {
    /** @type {Set<string>} */ const classes = new Set();
    /** @type {Function[]} */ const clicks = [];
    return /** @type {any} */ ({
        name, textContent: '', disabled: false, isConnected: true, focused: 0,
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c),
                     toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => { on ? classes.add(c) : classes.delete(c); },
                     contains: (/** @type {string} */ c) => classes.has(c) },
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn) => { if (t === 'click') clicks.push(fn); },
        focus() { this.focused++; page.active = this; },
        press: async () => { for (const fn of clicks) await fn(); },
    });
}

/** @type {{ active: any }} */
const page = { active: null };

/** The document the bar hears Escape on: records each keydown listener WITH its phase. */
function fakeDoc() {
    /** @type {{ fn: Function, capture: boolean }[]} */ const keys = [];
    return {
        keys,
        addEventListener: (/** @type {string} */ t, /** @type {Function} */ fn, /** @type {any} */ capture) => {
            if (t === 'keydown') keys.push({ fn, capture: capture === true || capture?.capture === true });
        },
        /** One key press, as the browser delivers it to the document's listeners. @param {string} key */
        press(key, handled = false) {
            const e = { key, defaultPrevented: handled, preventDefault() { this.defaultPrevented = true; } };
            for (const k of keys) k.fn(e);
            return e;
        },
    };
}

/**
 * @param {{ busy?: boolean, saveBatch?: (...a: any[]) => any }} [o]
 */
function setUp({ busy = false, saveBatch } = {}) {
    page.active = null;
    const els = { bar: fakeEl('bar'), msg: fakeEl('msg'), sub: fakeEl('sub'), anyway: fakeEl('anyway'), cancel: fakeEl('cancel'),
                  weekSave: fakeEl('weekSave'), alSave: fakeEl('alSave'), sickSave: fakeEl('sickSave'), body: fakeEl('body'),
                  receipt: fakeEl('receipt'), listFeedback: fakeEl('listFeedback') };
    /** @type {any[][]} */ const saved = [];
    /** @type {string[]} */ const said = [];
    let resumes = 0, cancels = 0, held = 0;
    const doc = fakeDoc();
    const above = { escape: false };
    const bar = createConfirmBar({
        bar: els.bar, msgEl: els.msg, subEl: els.sub, saveAnywayBtn: els.anyway, cancelBtn: els.cancel,
        activeElement: () => page.active, body: els.body,
        // As admin-app.js maps it: by the card that asked.
        fallbackOpener: (owner) => ({ week: els.weekSave, al: els.alSave, sick: els.sickSave, saved: els.listFeedback })[owner],
        beforeShow: () => { held++; },
        isSaveInFlight: () => busy, onBusy: (m) => { said.push(m); },
        saveBatch: async (...a) => { saved.push(a); await saveBatch?.(...a); },
        afterCancel: () => { cancels++; },
        keyTarget: /** @type {any} */ (doc), escapeTakenElsewhere: () => above.escape,
        receipt: () => els.receipt,
    });
    /** A leave card's question, as most tests need one: who asks and what "Save anyway" runs is not their point. */
    const ask = (/** @type {{ owner?: 'al'|'sick'|'saved', yes?: string, recheck?: any }} */ o = {}) =>
        bar.show({ msg: 'Over', sub: 'by 1', owner: 'al', resume: () => { resumes++; }, ...o });
    return { bar, ask, els, saved, said, doc, above, get resumes() { return resumes; }, get cancels() { return cancels; },
             get held() { return held; } };
}
const visible = (/** @type {any} */ els) => els.bar.classList.contains('visible');

describe('a card may hide only its own question', () => {
    it('the AL card\'s question survives the week grid taking its own down, and goes when the AL card does', () => {
        const t = setUp();
        t.ask();
        assert.equal(t.bar.owner(), 'al');
        for (const other of /** @type {const} */ (['week', 'sick', 'saved'])) {
            t.bar.hide(other);
            assert.ok(visible(t.els), `the ${other} card took down a question it did not ask`);
            assert.equal(t.els.anyway.disabled, false, 'and Save anyway is still armed');
        }
        t.bar.hide('al');
        assert.ok(!visible(t.els));
        assert.equal(t.bar.owner(), null);
    });

    it('the week grid\'s question survives an AL range edit', () => {
        const t = setUp();
        t.bar.show({ msg: 'Over', sub: 'by 2', batch: { toSave: [{ date: '2026-11-02' }], toDelete: [] } });
        assert.equal(t.bar.owner(), 'week', 'a batch is the week grid\'s by default');
        t.bar.hide('al');
        assert.ok(visible(t.els));
    });

    it('a bare hide — a member change — ends whichever question is showing, and disarms Save anyway', () => {
        const t = setUp();
        t.bar.show({ msg: 'Over', sub: 'by 1', resume: () => {}, owner: 'sick' });
        t.bar.hide();
        assert.ok(!visible(t.els));
        assert.equal(t.els.anyway.disabled, true, 'disarmed through the slide-out');
    });
});

describe('Save anyway', () => {
    it('a question about removing says Delete anyway, in the red of every act that removes; the next question does not inherit it', () => {
        const t = setUp();
        const red = () => t.els.anyway.classList.contains('al-confirm-yes--delete');
        t.bar.show({ msg: 'This leaves 2027 one over', sub: '', yes: DELETE_ANYWAY, resume: () => {} });
        assert.deepEqual([t.els.anyway.textContent, red()], ['Delete anyway', true]);
        t.bar.hide();
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        assert.deepEqual([t.els.anyway.textContent, red()], ['Save anyway', false]);
    });

    it('writes the week grid\'s held batch WITH the days its plan left alone, so the receipt names them', async () => {
        const t = setUp();
        const toSave = [{ date: '2026-11-02' }], toDelete = ['x'];
        t.bar.show({ msg: 'Over', sub: 'by 1', batch: { toSave, toDelete, skipped: ['2026-11-07'], kept: ['2026-11-07'] } });
        await t.els.anyway.press();
        assert.deepEqual(t.saved, [[toSave, toDelete, ['2026-11-07'], ['2026-11-07']]]);
        assert.ok(!visible(t.els), 'and the question is over');
    });

    it('a later question does not inherit an earlier batch\'s skipped days', async () => {
        const t = setUp();
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [], skipped: ['2026-11-07'], kept: [] } });
        t.bar.hide();
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [2], toDelete: [] } });
        await t.els.anyway.press();
        assert.deepEqual(t.saved, [[[2], [], [], []]]);
    });

    it('runs the asking card\'s own resume, and writes no batch', async () => {
        const t = setUp();
        t.ask({ owner: 'sick' });
        await t.els.anyway.press();
        assert.equal(t.resumes, 1);
        assert.deepEqual(t.saved, []);
    });

    // THE WEEK'S OVERRIDE (owner, 24 Dec 2026) hands no batch: its whole save, run again.
    it('an override wears its own button, waits for a save still sending, and leaves the next question "Save anyway"', async () => {
        for (const busy of [true, false]) {
            const t = setUp({ busy });
            let ran = 0;
            t.els.receipt.textContent = 'Saved';
            t.bar.show({ msg: 'Override this rule?', sub: '', yes: 'Override and save', owner: 'week', resume: async () => { ran++; } });
            assert.equal(t.els.anyway.textContent, 'Override and save');
            assert.equal(t.els.sub.tabIndex, -1, 'words that fit are not a stop');
            await t.els.anyway.press();
            assert.deepEqual([ran, visible(t.els), t.said.length], busy ? [0, true, 1] : [1, false, 0]);
            t.ask();
            assert.equal(t.els.anyway.textContent, 'Save anyway');
        }
    });
    it('a Cancel says what the question gave it to say, once the bar is down; a later question does not inherit it', async () => {
        const t = setUp();
        /** @type {boolean[]} */ const up = [];
        const q = { msg: 'Override?', sub: '', owner: /** @type {const} */ ('week'), resume: () => {} };
        t.els.sub.scrollHeight = 90; t.els.sub.clientHeight = 40;
        t.bar.show({ ...q, onCancel: () => { up.push(visible(t.els)); } });
        assert.equal(t.els.sub.tabIndex, 0, 'warnings that scroll are reached by the keyboard');
        await t.els.cancel.press();
        assert.deepEqual(up, [false]);
        t.bar.show(q);
        await t.els.cancel.press();
        assert.equal(up.length, 1);
    });
    it('an override that leads to the allowance question leaves the keyboard on it', async () => {
        const t = setUp();
        t.els.receipt.textContent = 'Saved';
        t.bar.show({ msg: 'Override?', sub: '', owner: 'week', resume: async () => { t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } }); } });
        await t.els.anyway.press();
        assert.ok(visible(t.els));
        assert.equal(page.active, t.els.anyway);
    });

    it('a second press, or a press after the bar went, does nothing', async () => {
        const t = setUp();
        t.ask();
        await t.els.anyway.press();
        await t.els.anyway.press();
        assert.equal(t.resumes, 1, 'the press disarmed it');
    });

    it('waits for a save still sending: one write at a time, and the question stays', async () => {
        const t = setUp({ busy: true });
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        await t.els.anyway.press();
        assert.deepEqual(t.saved, []);
        assert.match(t.said[0], /still saving/);
        assert.ok(visible(t.els));
        // CONTROL: a card's own save asks that itself, and says so on its own line (admin-range-booking.js), so it is run.
        t.ask({ owner: 'sick' });
        await t.els.anyway.press();
        assert.deepEqual([t.resumes, t.said.length], [1, 1]);
    });
});

describe('Cancel', () => {
    it('ends the question and returns focus to the control that asked', async () => {
        const t = setUp();
        page.active = t.els.alSave;
        t.ask();
        assert.equal(page.active, t.els.anyway, 'Save anyway takes focus when asked');
        await t.els.cancel.press();
        assert.ok(!visible(t.els));
        assert.equal(t.cancels, 1);
        assert.equal(page.active, t.els.alSave);
    });

    it('with nothing focused (Safari), focus goes to the asking card\'s Save', async () => {
        const t = setUp();
        page.active = t.els.body;
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        await t.els.cancel.press();
        assert.equal(page.active, t.els.weekSave);
    });

    it('a control that has gone, or cannot be pressed, is not handed the keyboard', async () => {
        for (const lost of [{ isConnected: false }, { disabled: true }]) {
            const t = setUp();
            page.active = t.els.alSave;
            t.ask();
            Object.assign(t.els.alSave, lost);   // redrawn, or disabled, while the question was up
            await t.els.cancel.press();
            assert.equal(t.els.alSave.focused, 0, JSON.stringify(lost));
            assert.ok(!visible(t.els), 'and Cancel still cancels');
        }
    });

    // Shell audit B2, 16 Dec 2026: the fallback was keyed on whether a resume was handed, so every delete that hands one
    // (a Recorded-dates ✕, a Saved Changes ✕) was treated as the Absence card, and Cancel put the keyboard on its Record.
    it('…keyed on the card that asked, not on whether it handed a resume: a delete is not the Absence card', async () => {
        for (const [owner, want] of /** @type {const} */ ([['saved', 'listFeedback'], ['al', 'alSave'], ['sick', 'sickSave']])) {
            const t = setUp();
            page.active = t.els.body;
            t.bar.show({ msg: 'Over', sub: '', resume: () => {}, owner });
            await t.els.cancel.press();
            assert.equal(page.active, t.els[want], `a ${owner} question's Cancel sent the keyboard to ${page.active?.name}`);
        }
    });
});

// The success line's fade must not take a question down (admin-feedback.js → holdLine): the bar asks for the hold on
// EVERY show — the hold tested alone, the bar never calling it, protects nothing.
describe('showing a question holds the success line first', () => {
    it('beforeShow runs once per question asked', () => {
        const t = setUp();
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        t.ask();
        assert.equal(t.held, 2);
    });
});

// Review, 30 Nov 2026: a bar raised against the code's allowance — over, or "couldn't be checked" — kept its old
// figures when the clerks' allowances arrived, and only the leave views were redrawn.
describe('a question asked on figures the page had not got is asked again when they arrive', () => {
    it('the asker’s check runs again: a new answer replaces the words, and a booking that now fits says so, still held', async () => {
        const t = setUp();
        /** @type {any} */ let answer = { headline: 'Over by 1', detail: '23 of 22' };
        const held = { toSave: [{ date: '2026-11-02' }], toDelete: [] };
        t.bar.show({ msg: 'Couldn’t be checked', sub: 'app’s own figure', batch: held, recheck: () => answer });
        t.bar.recheck();
        assert.deepEqual([t.els.msg.textContent, t.els.sub.textContent], ['Over by 1', '23 of 22']);
        answer = null;
        t.bar.recheck();
        assert.equal(t.els.msg.textContent, 'Checked again: this is now within the allowance',
            'the figures arriving and the records changing (owner, 16 Dec 2026) both ask again, so the words claim neither');
        // Nothing is left to do "anyway": the button and the line under it both drop the word.
        assert.deepEqual([t.els.sub.textContent, t.els.anyway.textContent], ['Select Save to go ahead, or Cancel.', 'Save']);
        assert.ok(visible(t.els), 'the bar stays: nothing is saved that was not pressed for');
        assert.equal(t.saved.length, 0);
        await t.els.anyway.press();
        assert.equal(t.saved.length, 1, 'and the press saves the held batch');
        // A question about REMOVING drops the word the same way.
        t.ask({ yes: DELETE_ANYWAY, recheck: () => null });
        t.bar.recheck();
        assert.deepEqual([t.els.sub.textContent, t.els.anyway.textContent], ['Select Delete to go ahead, or Cancel.', 'Delete']);
    });

    it('a bar that is down, or asked with no re-check, is left alone', () => {
        const t = setUp();
        let runs = 0;
        t.ask({ recheck: () => { runs++; return null; } });
        t.bar.hide();
        t.bar.recheck();
        assert.equal(runs, 0, 'a question taken down is not asked again');
        t.ask({ owner: 'sick' });
        t.bar.recheck();
        assert.equal(t.els.msg.textContent, 'Over', 'a card with no re-check keeps its words');
    });

    // Test audit, third pass (22 Dec 2026): the `try` around the asker's check could go with this file green. The
    // re-check is called from the page's refresh after every write (admin-app.js) and when the clerks' figures
    // settle, so a check that throws must not take the refresh down with it — nor leave half an answer on the bar.
    it('a re-check that THROWS is contained: the caller is not thrown at, the words stay, the batch is still held', async (ctx) => {
        const logged = ctx.mock.method(console, 'error', () => {});
        const t = setUp();
        t.bar.show({ msg: 'Over by 1', sub: '33 of 32', batch: { toSave: [{ date: '2026-11-02' }], toDelete: [] },
            recheck: () => { throw new Error('the records changed shape'); } });
        assert.doesNotThrow(() => t.bar.recheck());
        assert.deepEqual([t.els.msg.textContent, t.els.sub.textContent], ['Over by 1', '33 of 32'], 'the question is as it was asked');
        assert.ok(visible(t.els), 'and still up');
        assert.equal(logged.mock.callCount(), 1, 'the failure is logged for the developer, not shown');
        await t.els.anyway.press();
        assert.equal(t.saved.length, 1, 'the press still saves the held batch');
    });
});

// 4 Dec 2026: the discard question tells a keyboard user that Escape declines every question, and this one
// ignored it — a keyboard user had to Tab to Cancel, and the question looked stuck.
describe('Escape is Cancel while the bar is the topmost question', () => {
    it('ends the question as Cancel does, focus back on the Save that asked', () => {
        const t = setUp();
        page.active = t.els.alSave;
        t.ask();
        t.doc.press('Escape');
        assert.ok(!visible(t.els), 'Escape left the question up');
        assert.equal(t.bar.owner(), null);
        assert.equal(t.cancels, 1, 'it runs what Cancel runs');
        assert.equal(page.active, t.els.alSave);
        assert.equal(t.els.anyway.disabled, true, 'and Save anyway is disarmed through the slide-out');
    });

    it('leaves the key to whatever is above the bar: a dialog, the drawer or the discard question', () => {
        const t = setUp();
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        t.above.escape = true;
        t.doc.press('Escape');
        assert.ok(visible(t.els), 'one Escape answered two questions');
        assert.equal(t.cancels, 0);
    });

    it('is heard in the capture phase, before the drawer or a dialog can close on the same key', () => {
        const t = setUp();
        assert.equal(t.doc.keys.length, 1);
        assert.equal(t.doc.keys[0].capture, true,
            'heard after them, the bar would find nothing above it and cancel too');
    });

    it('an Escape something else has already answered (defaultPrevented) is not a second Cancel', () => {
        const t = setUp();
        t.ask();
        t.doc.press('Escape', true);
        assert.ok(visible(t.els), 'one Escape answered two questions');
        assert.equal(t.cancels, 0);
    });

    it('does nothing with the bar down, or for another key', () => {
        const t = setUp();
        t.doc.press('Escape');
        assert.equal(t.cancels, 0, 'a bar that is down has no question to cancel');
        t.ask();
        t.doc.press('Enter');
        assert.ok(visible(t.els));
        assert.equal(t.cancels, 0);
    });
});

// 4 Dec 2026: "Save anyway" disables and hides itself, and focus was left on it — so the next Tab began
// from the bar's place in the document, near the top of the page. The delete paths already moved focus on.
describe('after Save anyway the keyboard is not left on the hidden button', () => {
    it('a range card: focus is back on the Record button that asked BEFORE its save runs', async () => {
        const t = setUp();
        page.active = t.els.sickSave;
        /** @type {any} */ let focusedAtResume = null;
        t.bar.show({ msg: 'Over', sub: '', resume: () => { focusedAtResume = page.active; }, owner: 'sick' });
        assert.equal(page.active, t.els.anyway, 'premise: the question took focus');
        await t.els.anyway.press();
        assert.equal(focusedAtResume, t.els.sickSave,
            'the card\'s save ran with focus on the hidden, disabled Save anyway');
        assert.equal(page.active, t.els.sickSave);
    });

    it('the week grid: its save disabled the Save that asked, so the receipt takes the keyboard', async () => {
        const t = setUp({ saveBatch: () => { t.els.weekSave.disabled = true; t.els.receipt.textContent = '✓ Saved 5 changes'; } });
        page.active = t.els.weekSave;
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        await t.els.anyway.press();
        assert.equal(page.active, t.els.receipt, 'focus was left on a disabled button');
    });

    it('…but not where the save already put it somewhere real (the sticky bar hands on to the receipt itself)', async () => {
        const elsewhere = fakeEl('weekNavLabel');
        const t = setUp({ saveBatch: () => { t.els.weekSave.disabled = true; t.els.receipt.textContent = '✓ Saved'; elsewhere.focus(); } });
        page.active = t.els.weekSave;
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        await t.els.anyway.press();
        assert.equal(page.active, elsewhere);
    });

    it('…and a receipt with nothing in it is not a place to send anybody', async () => {
        const t = setUp({ saveBatch: () => { t.els.weekSave.disabled = true; } });
        page.active = t.els.weekSave;
        t.bar.show({ msg: 'Over', sub: '', batch: { toSave: [1], toDelete: [] } });
        await t.els.anyway.press();
        assert.notEqual(page.active, t.els.receipt);
        assert.notEqual(page.active, t.els.anyway, 'and never back on the hidden button');
    });
});
