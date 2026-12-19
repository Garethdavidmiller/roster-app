// @ts-check
// @lane hygiene
// THE HAND-BUILT SELECTOR FAKE IS CAPPED, AND THE CAP ONLY FALLS (12 Dec 2026).
//
// A fake like `querySelector: sel => sel === '#x' ? box : null` is a private second copy of a page, and it answers
// only what its author thought to ask. The outside review of 12 Dec 2026 found a reconnect that threw away a password
// typed with Show on; the unit suite passed it, because its fake answered `input[type="password"]` whatever the box's
// type. A real DOM answers by the attribute, as the phone does — so new tests draw their page with test/fake-dom.mjs
// (a real parser and selector engine), ideally from the page's own markup, as page-session.test.mjs draws the sign-in
// card from login-markup.js.
//
// This counts the hand-built ones left. A test that ADDS one fails here; one that removes some lowers CAP in the same
// commit, which the second test insists on, so the number on this page is always the true one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const TEST_DIR = new URL('./', import.meta.url);
/** A selector compared by hand: `sel === '#x'`, `s === '.y'`, `q === 'input[…]'`. */
const HAND_FAKE = /\b(?:sel|selector|s|q|query)\s*===\s*['"`][#.[a-zA-Z]/g;
/** The count on 12 Dec 2026, after page-session.test.mjs moved to the real card (10 → 3). Lower it as fakes go. */
const CAP = 104;   // 105 → 104 (19 Dec 2026): paycalc-hpp.test.mjs reads the card's real id map (HPP_BLOCKS). 107 → 105 (18 Dec 2026): 107 → 105 (18 Dec 2026): login-overlay.test.mjs mounts the real sign-in card; doc-upload.test.mjs's `[data-uploading]` fake went with the attribute (`docUploadInFlight`)

const counts = readdirSync(TEST_DIR).filter(f => f.endsWith('.test.mjs') && f !== 'fake-dom-ratchet.test.mjs')
    .map(f => [f, (readFileSync(new URL(f, TEST_DIR), 'utf8').match(HAND_FAKE) ?? []).length])
    .filter(([, n]) => Number(n) > 0);
const total = counts.reduce((sum, [, n]) => sum + Number(n), 0);

test('no new hand-built selector fake: draw the page with test/fake-dom.mjs instead', () => {
    assert.ok(total <= CAP, `${total} hand-built selector comparisons, over the cap of ${CAP}. Draw the page in a real DOM `
        + `(test/fake-dom.mjs) rather than answering selectors by hand. Where they are:\n  `
        + counts.sort((a, b) => Number(b[1]) - Number(a[1])).map(([f, n]) => `${f}: ${n}`).join('\n  '));
});

test('the cap is the true count — lower it when fakes are removed', () => {
    assert.equal(total, CAP, `the hand-built selector fakes are down to ${total}: set CAP to ${total} in this file`);
});
