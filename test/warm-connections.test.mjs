// @ts-check
// @lane unit
/**
 * warm-connections.test.mjs — the sign-in form re-opens its connections to Google while the member types
 * (warm-connections.js; the sign-in audit, 11 Dec 2026).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { warmSignInConnections, SIGN_IN_HOSTS, WARM_EVERY_MS, _resetWarmForTests } from '../warm-connections.js';

/** A head that records what is added and removed. */
function fakeDoc() {
    /** @type {any[]} */ const links = [];
    const head = {
        links,
        querySelector: (/** @type {string} */ sel) => links.find(l => sel.includes(`"${l.dataset.warm}"`)) ?? null,
        appendChild: (/** @type {any} */ l) => { links.push(l); l.remove = () => links.splice(links.indexOf(l), 1); },
    };
    return { head, createElement: () => ({ dataset: {} }) };
}

test('a fresh preconnect for every sign-in host, matching the SDKs\' CORS requests', () => {
    _resetWarmForTests();
    const doc = fakeDoc();
    assert.equal(warmSignInConnections(/** @type {any} */ (doc), 1000), true);
    assert.deepEqual(doc.head.links.map(l => l.href), [...SIGN_IN_HOSTS]);
    for (const l of doc.head.links) { assert.equal(l.rel, 'preconnect'); assert.equal(l.crossOrigin, 'anonymous'); }
});

test('not again inside the window, then replaced rather than piled up', () => {
    _resetWarmForTests();
    const doc = fakeDoc();
    warmSignInConnections(/** @type {any} */ (doc), 1000);
    const first = [...doc.head.links];
    assert.equal(warmSignInConnections(/** @type {any} */ (doc), 1000 + WARM_EVERY_MS - 1), false, 'too soon');
    assert.equal(warmSignInConnections(/** @type {any} */ (doc), 1000 + WARM_EVERY_MS), true, 'once the window has passed');
    assert.equal(doc.head.links.length, SIGN_IN_HOSTS.length, 'one hint per host, never a pile');
    assert.ok(doc.head.links.every(l => !first.includes(l)), 'an old hint was kept: a browser opens a connection for a NEW one alone');
});

test('never throws, whatever the page', () => {
    _resetWarmForTests();
    assert.doesNotThrow(() => warmSignInConnections(/** @type {any} */ ({ head: null }), 1));
});

test('the sign-in form warms them as the member starts on it — the password field and the name', () => {
    const src = readFileSync(new URL('../login-overlay.js', import.meta.url), 'utf8');
    const warm = /\bwarmSignInConnections as (\w+)/.exec(src)?.[1] ?? 'warmSignInConnections';
    for (const [id, event] of [['loginPassword', 'focus'], ['loginName', 'change']]) {
        const field = new RegExp(`(\\w+)\\s*=[^;\\n]*querySelector\\('#${id}'\\)`).exec(src)?.[1];
        assert.ok(field, `#${id} was not found in the sign-in form — re-point this test`);
        assert.match(src, new RegExp(`^\\s*${field}\\.addEventListener\\('${event}', \\(\\) => ${warm}\\(\\)\\)`, 'm'), `#${id} no longer warms them on ${event}`);
    }
});
