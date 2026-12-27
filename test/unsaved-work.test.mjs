// @lane unit
/**
 * unsaved-work.test.mjs — the page's registry of work that leaving would lose (unsaved-work.js).
 * Run: node scripts/run-tests.mjs test/unsaved-work.test.mjs   (part of `test:unit`)
 *
 * The cards that report into it are tested through their own pages (operations-app.test.mjs,
 * operations-accounts.test.mjs, and e2e/operations-accounts.spec.js for the drawer). This file holds the registry's own
 * three promises: a report is asked FRESH at every question, a part that reports again REPLACES itself, and a
 * report that throws counts as work held — "nothing to lose" is never the answer to a question that could not
 * be asked.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { reportWork, workHeld, workAtRisk, serverAtWork, signInUnderWay, _resetUnsavedWorkForTest } from '../unsaved-work.js';
import { domFrom } from './fake-dom.mjs';
import { overlayHtml } from '../login-markup.js';

beforeEach(() => _resetUnsavedWorkForTest());

test('nothing reported, nothing at risk', () => {
    assert.deepEqual(workHeld(), []);
    assert.equal(workAtRisk(), false);
});

test('a report is asked at every question, not once', () => {
    /** @type {import('../unsaved-work.js').WorkState|null} */
    let now = null;
    reportWork('the form', () => now);
    assert.equal(workAtRisk(), false, 'null is nothing held');
    now = 'failed';
    assert.deepEqual(workHeld(), [{ name: 'the form', state: 'failed' }]);
    now = null;
    assert.equal(workAtRisk(), false);
});

test('reporting again under the same name replaces, and the old unregister leaves the new report alone', () => {
    const offOld = reportWork('the sheet', () => 'editing');
    const offNew = reportWork('the sheet', () => 'saving');
    assert.deepEqual(workHeld(), [{ name: 'the sheet', state: 'saving' }], 'one part, its latest report');
    offOld();
    assert.deepEqual(workHeld(), [{ name: 'the sheet', state: 'saving' }], 'a stale unregister does not take the new one off');
    offNew();
    assert.deepEqual(workHeld(), []);
});

test('a report that throws is taken as holding work', (t) => {
    const logged = t.mock.method(console, 'error', () => {});
    reportWork('the broken card', () => { throw new Error('gone'); });
    reportWork('the quiet card', () => null);
    assert.deepEqual(workHeld(), [{ name: 'the broken card', state: 'editing' }]);
    assert.equal(workAtRisk(), true);
    assert.equal(logged.mock.callCount(), 2, 'and it says so in the console, once per question');
});

test('a Cloud Function at work holds the page like any work, and is asked for by itself', () => {
    reportWork('a work email', () => 'saving');
    assert.equal(serverAtWork(), false, 'a write of this page\'s own is not the server\'s');
    /** @type {import('../unsaved-work.js').WorkState|null} */ let now = 'server';
    reportWork('a password reset', () => now);
    assert.equal(serverAtWork(), true);
    assert.equal(workAtRisk(), true, 'an update waits for it, and every way off the page asks');
    now = null;
    assert.equal(serverAtWork(), false);
});

// Drawn from the card's own markup, so a box renamed there fails here.
test('a sign-in is under way while a password is typed, an attempt is out, or a new password is being asked for', () => {
    const { document } = domFrom(`<div id="loginOverlay">${overlayHtml('Admin', null, null)}</div><div id="pwForceOverlay"></div>`);
    const was = globalThis.document;
    globalThis.document = /** @type {any} */ (document);
    try {
        const box = /** @type {HTMLInputElement} */ (document.getElementById('loginPassword'));
        const back = /** @type {HTMLElement} */ (document.querySelector('.login-back'));
        const force = /** @type {HTMLElement} */ (document.getElementById('pwForceOverlay'));
        assert.equal(signInUnderWay(), false, 'a card nobody has typed in holds nothing');
        box.value = 'mil'; box.type = 'text';
        assert.equal(signInUnderWay(), true, 'typed, and shown in plain sight');
        box.value = '';
        for (const id of ['loginCode', 'loginNewPw', 'loginConfirmPw']) {
            const other = /** @type {HTMLInputElement} */ (document.getElementById(id));
            other.value = 'x';
            assert.equal(signInUnderWay(), true, `a one-time code's face, with something in ${id}`);
            other.value = '';
        }
        back.classList.add('login-back--busy');
        assert.equal(signInUnderWay(), true, 'an attempt on its way');
        back.classList.remove('login-back--busy');
        force.classList.add('visible');
        assert.equal(signInUnderWay(), true, 'the set-password step');
        force.classList.remove('visible');
        assert.equal(signInUnderWay(), false);
    } finally { globalThis.document = was; }
});
