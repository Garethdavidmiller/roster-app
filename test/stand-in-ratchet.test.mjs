// @ts-check
// @lane hygiene
// A HOME-MADE PRETEND DATABASE OR SIGN-IN IS CAPPED, AND THE CAP ONLY FALLS (test work, 25 Dec 2026).
//
// A test of a module that saves or asks who is signed in stands something in for `firebase-client.js` or `session.js`.
// Written per file, each copy drifts: five gave `clearSession` as async when the real one is not, several exported
// functions the real module does not have, and one that answers `set: () => {}` can assert nothing about a payload.
// The shared ones (test/lib/fake-firestore.mjs, test/lib/fake-session.mjs) read the real module's export names from
// its text and throw on a call the test did not ask for, so they cannot drift that way.
//
// This counts the files still writing their own. A test that ADDS one fails here; one that moves onto the shared
// stand-in lowers its CAP in the same commit, which the second test insists on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const TEST_DIR = new URL('./', import.meta.url);
/** Module → the shared stand-in to use, and how many test files still write their own. */
const CAPS = {
    'firebase-client.js': { use: 'fakeFirestore or quietFirebase (test/lib/)', cap: 33 },
    'session.js': { use: 'fakeSession (test/lib/fake-session.mjs)', cap: 22 },
};
const sources = readdirSync(TEST_DIR).filter(f => f.endsWith('.test.mjs') && f !== 'stand-in-ratchet.test.mjs')
    .map(f => /** @type {[string, string]} */ ([f, readFileSync(new URL(f, TEST_DIR), 'utf8')]));

for (const [module, { use, cap }] of Object.entries(CAPS)) {
    const own = new RegExp(`mock\\.module\\([^,]*(?<![\\w-])${module.replace('.', '\\.')}['"\`]`);   // '../session.js', or a folder + 'session.js'
    const files = sources.filter(([, text]) => own.test(text)).map(([f]) => f);
    test(`no new home-made stand-in for ${module}: use ${use}`, () => {
        assert.ok(files.length <= cap, `${files.length} test files write their own stand-in for ${module}, over the cap of ${cap}. `
            + `Use ${use} instead. Where they are:\n  ${files.join('\n  ')}`);
    });
    test(`the cap for ${module} is the true count — lower it when a file moves onto the shared one`, () => {
        assert.equal(files.length, cap, `${module}: the home-made stand-ins are down to ${files.length}: set its cap to ${files.length} in this file`);
    });
}
