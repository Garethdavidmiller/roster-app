// @lane hygiene
/**
 * Unit tests for client-errors.js (pure error-log ordering/retention).
 * Run with: node scripts/run-tests.mjs test/client-errors.test.mjs
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    CLIENT_ERROR_RETENTION_MS,
    isResolvedErrorExpired,
    expiredResolvedIds,
    orderClientErrors,
    capUnresolvedErrors,
    isDiagnosticEntry,
} from '../client-errors.js';

const NOW = 1_700_000_000_000;
/** Build a fake Firestore-Timestamp-shaped object. */
const ts = ms => ({ toMillis: () => ms });
/** A record `daysAgo` old, optionally resolved `resolvedDaysAgo` days ago. */
function rec(id, daysAgo, { resolved = false, resolvedDaysAgo } = {}) {
    const r = { id, resolved, timestamp: ts(NOW - daysAgo * 86_400_000) };
    if (resolvedDaysAgo !== undefined) r.resolvedAt = ts(NOW - resolvedDaysAgo * 86_400_000);
    return r;
}

describe('isResolvedErrorExpired', () => {
    test('unresolved record is never expired', () => {
        assert.equal(isResolvedErrorExpired(rec('a', 200, { resolved: false }), NOW), false);
        // …even one that carries an old resolution time (resolved once, then back). Without the time the case
        // above could not tell this rule from "no resolvedAt": it passed with the `resolved` check deleted
        // (test audit, 22 Dec 2026), and what this function says yes to is DELETED.
        assert.equal(isResolvedErrorExpired(rec('a', 200, { resolved: false, resolvedDaysAgo: 200 }), NOW), false);
    });
    test('resolved exactly 90 days ago is not yet past the window', () => {
        assert.equal(isResolvedErrorExpired(rec('a', 200, { resolved: true, resolvedDaysAgo: 90 }), NOW), false);
    });
    test('a window handed in is the one used, by both callers', () => {
        const week = 7 * 86_400_000;
        const r = rec('a', 200, { resolved: true, resolvedDaysAgo: 30 });
        assert.equal(isResolvedErrorExpired(r, NOW), false, 'premise: inside the default window');
        assert.equal(isResolvedErrorExpired(r, NOW, week), true);
        assert.deepEqual(expiredResolvedIds([r], NOW, week), ['a']);
        assert.deepEqual(orderClientErrors([], [r], NOW, { retentionMs: week }), []);
    });
    test('resolved <90 days ago is not expired', () => {
        assert.equal(isResolvedErrorExpired(rec('a', 200, { resolved: true, resolvedDaysAgo: 89 }), NOW), false);
    });
    test('resolved >90 days ago is expired', () => {
        assert.equal(isResolvedErrorExpired(rec('a', 200, { resolved: true, resolvedDaysAgo: 91 }), NOW), true);
    });
    test('resolved with NO resolvedAt is never expired (left alone)', () => {
        assert.equal(isResolvedErrorExpired({ id: 'a', resolved: true, timestamp: ts(NOW - 200 * 86_400_000) }, NOW), false);
    });
});

describe('expiredResolvedIds', () => {
    test('returns only ids resolved past the window', () => {
        const resolved = [
            rec('keep', 200, { resolved: true, resolvedDaysAgo: 30 }),
            rec('drop', 200, { resolved: true, resolvedDaysAgo: 120 }),
            { id: 'nostamp', resolved: true, timestamp: ts(NOW - 300 * 86_400_000) }, // no resolvedAt
        ];
        assert.deepEqual(expiredResolvedIds(resolved, NOW), ['drop']);
    });
});

describe('orderClientErrors', () => {
    test('a backlog of resolved records can never hide an old unresolved one', () => {
        const unresolved = [rec('u-ancient', 365)];
        const resolved   = Array.from({ length: 50 }, (_, i) => rec(`r${i}`, i, { resolved: true, resolvedDaysAgo: 1 }));
        const out = orderClientErrors(unresolved, resolved, NOW);
        assert.equal(out[0].id, 'u-ancient', 'the unresolved record must be first, not buried');
        assert.equal(out.length, 31, 'and the resolved backlog behind it stops at thirty unless a caller asks otherwise');
    });
    test('expired resolved records are excluded from the output', () => {
        const resolved = [
            rec('fresh', 5, { resolved: true, resolvedDaysAgo: 5 }),
            rec('stale', 5, { resolved: true, resolvedDaysAgo: 200 }),
        ];
        const out = orderClientErrors([], resolved, NOW);
        assert.deepEqual(out.map(e => e.id), ['fresh']);
    });
    test('resolved list is capped by resolvedLimit', () => {
        const resolved = Array.from({ length: 40 }, (_, i) => rec(`r${i}`, i, { resolved: true, resolvedDaysAgo: 1 }));
        const out = orderClientErrors([], resolved, NOW, { resolvedLimit: 10 });
        assert.equal(out.length, 10);
    });
    test('the resolved records kept under the limit are the NEWEST, whatever order they were read in', () => {
        const resolved = [rec('old', 40, { resolved: true, resolvedDaysAgo: 1 }), rec('new', 2, { resolved: true, resolvedDaysAgo: 1 }),
            rec('mid', 9, { resolved: true, resolvedDaysAgo: 1 })];
        assert.deepEqual(orderClientErrors([], resolved, NOW, { resolvedLimit: 2 }).map(e => e.id), ['new', 'mid']);
    });
    test('records sort newest-first within each group', () => {
        const out = orderClientErrors([rec('a', 9), rec('b', 1), rec('c', 5)], [], NOW);
        assert.deepEqual(out.map(e => e.id), ['b', 'c', 'a']);
    });
    test('retention window constant is 90 days', () => {
        assert.equal(CLIENT_ERROR_RETENTION_MS, 90 * 24 * 60 * 60 * 1000);
    });
});

describe('capUnresolvedErrors (over-fetch → shown + truncated)', () => {
    const rows = n => Array.from({ length: n }, (_, i) => ({ id: `e${i}` }));
    test('cap+1 rows truncate to exactly cap; exactly cap and empty do not', () => {
        const over = capUnresolvedErrors(rows(101), 100);
        assert.equal(over.shown.length, 100, 'the (cap+1)th row proves > cap exist → truncated, shows exactly cap');
        assert.equal(over.truncated, true, 'the (cap+1)th row proves > cap exist → truncated, shows exactly cap');
        assert.equal(over.shown[99].id, 'e99', 'shows the first cap rows in order');
        const exact = capUnresolvedErrors(rows(100), 100);
        assert.equal(exact.shown.length, 100, 'exactly cap rows is NOT truncated (no false banner)');
        assert.equal(exact.truncated, false, 'exactly cap rows is NOT truncated (no false banner)');
        const empty = capUnresolvedErrors([], 100);
        assert.deepEqual(empty.shown, [], 'empty → empty, not truncated');
        assert.equal(empty.truncated, false, 'empty → empty, not truncated');
    });
});

describe('isDiagnosticEntry — a slow-save diagnostic is listed, not COUNTED as an error (v24.57)', () => {
    test('the diagnostic prefix is recognised; ordinary errors are not', () => {
        assert.equal(isDiagnosticEntry({ message: 'Slow save (diagnostic): the save took 9.2s to be confirmed' }), true);
        assert.equal(isDiagnosticEntry({ message: 'TypeError: x is undefined' }), false);
        assert.equal(isDiagnosticEntry({ message: 'note: Slow save (diagnostic) quoted mid-message' }), false);
        assert.equal(isDiagnosticEntry({}), false);
    });
});
