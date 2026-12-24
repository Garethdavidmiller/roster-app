// @lane unit
/** Unit tests for paycalc-restore-note.js — the receipt and the undo a restore leaves for the page it reloads into. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { holdBefore, dropHeld, noteRestored, restoreNoteFor } from '../paycalc-restore-note.js';

const BEFORE = { myb_pc_gmiller_p52: 'OLD' };
/** @type {Map<string, string>} */ let held;
/** @type {(k: string) => boolean} */ let refuses;

beforeEach(() => {
    held = new Map();
    refuses = () => false;
    /** @type {any} */ (globalThis).sessionStorage = {
        getItem: (/** @type {string} */ k) => held.get(k) ?? null,
        setItem: (/** @type {string} */ k, /** @type {string} */ v) => { if (refuses(k)) throw new Error('quota'); held.set(k, v); },
        removeItem: (/** @type {string} */ k) => { held.delete(k); },
    };
});

test('what was here is handed to the next page, for that member alone', () => {
    assert.equal(holdBefore(BEFORE), true);
    assert.equal(restoreNoteFor('gmiller'), null, 'held is not yet restored');
    noteRestored('gmiller', 'Here.');
    assert.deepEqual(restoreNoteFor('gmiller'), { slug: 'gmiller', line: 'Here.', before: BEFORE });
    assert.equal(restoreNoteFor('qexample'), null, 'another member in the same tab');
    assert.equal(restoreNoteFor(''), null);
});

test('a second copy, cancelled, keeps the way back from the first', () => {
    holdBefore(BEFORE); noteRestored('gmiller', 'First.');
    holdBefore({ myb_pc_gmiller_p52: 'FIRST COPY' }); dropHeld();
    assert.deepEqual(restoreNoteFor('gmiller')?.before, BEFORE);
});

test('a restore that held nothing offers no undo, and ends the older one', () => {
    holdBefore(BEFORE); noteRestored('gmiller', 'First.');
    noteRestored('gmiller', 'Second.');
    assert.deepEqual(restoreNoteFor('gmiller'), { slug: 'gmiller', line: 'Second.', before: null });
});

test('an undo the browser would not keep is not promised, thrown or silent', () => {
    refuses = () => true;
    assert.equal(holdBefore(BEFORE), false);
    refuses = () => false;
    /** @type {any} */ (globalThis).sessionStorage.setItem = () => {};
    assert.equal(holdBefore(BEFORE), false, 'refused without a throw: read back');
    /** @type {any} */ (globalThis).sessionStorage = undefined;
    assert.equal(holdBefore(BEFORE), false, 'no storage at all');
    assert.doesNotThrow(() => { dropHeld(); noteRestored('gmiller', 'x'); });
    assert.equal(restoreNoteFor('gmiller'), null);
});

test('a note that is not one is nothing', () => {
    for (const bad of ['{', 'null', '7', '{"slug":"gmiller"}']) {
        held.set('myb_pay_restore_note', bad);
        assert.equal(restoreNoteFor('gmiller'), null, bad);
    }
});
