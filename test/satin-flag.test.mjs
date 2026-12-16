// @ts-check
// @lane unit
/**
 * satin-flag.test.mjs — every page wears Satin, the new design, on every device (satin-flag.js).
 *
 * Since 2.0 of docs/SATIN_ONLY_PLAN.md (13 December 2026) there is no switch. Two things can go wrong:
 *   · A DEVICE KEEPS THE PREVIOUS DESIGN. One that turned the old switch off still holds '0' under its key, and any
 *     storage at all must leave it on Satin.
 *   · THE TEST SEAM LEAKS. Only `window.__E2E_LEGACY_DESIGN === true`, which e2e/fixtures.js alone defines, may turn
 *     Satin off; any other value of it is Satin.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { satinWanted, legacyForTests } = await import('../satin-flag.js');
const g = /** @type {any} */ (globalThis);

test('every device wears Satin, whatever the old switch left in storage — the "0" of a device that turned it off included', () => {
    for (const v of [null, '0', '1', 'true', '']) {
        store.clear();
        if (v !== null) store.set('myb_satin_calendar', v);
        assert.equal(satinWanted(), true, `key ${JSON.stringify(v)}: Satin`);
    }
    store.clear();
});

test('only the browser suite\'s seam, exactly true, turns Satin off', () => {
    try {
        g.__E2E_LEGACY_DESIGN = true;
        assert.equal(legacyForTests(), true);
        assert.equal(satinWanted(), false, 'the suite asked for the previous design');
        for (const v of [false, 'true', 1, null, undefined]) {
            g.__E2E_LEGACY_DESIGN = v;
            assert.equal(satinWanted(), true, `${JSON.stringify(v)} is not true: Satin`);
        }
    } finally { delete g.__E2E_LEGACY_DESIGN; }
});

test('nothing in the app writes or deletes the old key, so reverting 2.0 gives a device its own choice back', () => {
    const src = readFileSync(new URL('../satin-flag.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /localStorage|lsSet|lsDel|lsGet/, 'satin-flag.js does not touch storage at all');
});
