// @ts-check
// @lane hygiene
// version-claims.test.mjs — the rule `npm run bump` uses to refuse a number another branch holds
// (scripts/version-claims.mjs). The real script, against a scratch remote, is bump-version-script.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimRefusal, nextFree, heldVersions, hundredths } from '../scripts/version-claims.mjs';
import { staleStamps, DOC_STAMPS } from '../scripts/doc-stamps.mjs';

const held = (/** @type {Record<string, string[]>} */ o) => new Map(Object.entries(o));

test('heldVersions leaves out this branch and main, and reads main apart', () => {
    const r = heldVersions({ here: 'mine', branches: [
        { name: 'main', version: '27.50' }, { name: 'mine', version: '27.52' }, { name: 'a', version: '27.51' },
        { name: 'b', version: '27.51' }, { name: 'c', version: null }, { name: 'd', version: '27.5' }] });
    assert.equal(r.main, '27.50');
    assert.deepEqual([...r.held], [['27.51', ['a', 'b']]], 'a version not two decimals is no claim');
});

test('the next free number skips every held one, above both this checkout and main', () => {
    assert.equal(nextFree({ current: '27.48', main: '27.50', held: held({ '27.51': ['a'], '27.52': ['b'] }) }), '27.53');
    assert.equal(nextFree({ current: '27.55', main: '27.50', held: held({}) }), '27.56');
    assert.equal(nextFree({ current: '27.99', main: null, held: held({}) }), '28.00', 'across a whole number');
});

test('claimRefusal: a held number, a number main has passed, or nothing', () => {
    const h = held({ '27.51': ['claude/x'] });
    assert.match(String(claimRefusal({ wanted: '27.51', current: '27.50', main: '27.50', held: h })), /held by claude\/x.*27\.52/s);
    assert.match(String(claimRefusal({ wanted: '27.49', current: '27.48', main: '27.50', held: h })), /main is already at 27\.50.*27\.52/s);
    assert.match(String(claimRefusal({ wanted: '27.50', current: '27.48', main: '27.50', held: h })), /main is already at/, 'main\'s own number too');
    assert.equal(claimRefusal({ wanted: '27.52', current: '27.50', main: '27.50', held: h }), null);
    assert.equal(claimRefusal({ wanted: '27.51', current: '27.50', main: null, held: held({}) }), null, 'main unread: only the holders count');
});

test('hundredths reads NN.NN, and refuses every shape the readers would disagree on', () => {
    assert.equal(hundredths('25.07'), 2507);
    assert.equal(hundredths('26.00'), 2600);
    for (const v of ['25.7', '25.070', '25', '', 'v25.07', '25.07 ']) assert.throws(() => hundredths(v), /not two decimals/, v);
});

test('staleStamps: behind the milestone, unreadable, unstamped and one-decimal are each reported — never skipped', () => {
    const docs = (/** @type {Record<string, string|null>} */ over) => (/** @type {string} */ f) =>
        (f in over ? over[f] : (f === 'CLAUDE.md' ? 'Documentation milestone | `29.50`' : 'Last updated: Dec 2026 — v29.50'));
    assert.deepEqual(staleStamps(docs({}), '29.59'), { milestone: 'v29.50', stale: [] });
    assert.deepEqual(staleStamps(docs({}), '29.60').stale, DOC_STAMPS.map(d => `${d.file} (v29.50)`), 'every one behind 29.60');
    const r = staleStamps(docs({ 'docs/ROADMAP.md': null, 'docs/KNOWN_LIMITATIONS.md': 'no stamp', 'docs/OPERATIONS_REFERENCE.md': 'Last updated: v29.5' }), '29.55');
    assert.deepEqual(r.stale, ['docs/OPERATIONS_REFERENCE.md (v29.5 is not two decimals)',
        'docs/KNOWN_LIMITATIONS.md (no version stamp found: its "Last updated" header)', 'docs/ROADMAP.md (not readable — is it still at that path?)']);
});
