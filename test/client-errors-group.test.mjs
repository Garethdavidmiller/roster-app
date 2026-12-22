// @lane hygiene
/**
 * client-errors-group.test.mjs — the Error Log's ONE ROW A FAULT (v28.79), and the words a record's context and
 * device are read back in. Pure functions of client-errors.js; operations-errors.js draws what they return.
 * Run with: node scripts/run-tests.mjs test/client-errors-group.test.mjs
 *
 * The failure each test names is a wrong number on the admin's screen: a fault counted twice, ten people called
 * one, an unnamed session called a person, or two different faults folded into one row and resolved together.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { groupClientErrors, groupSeenLine, errorContext, parseErrorContext, isMidLoadUpdateError, errorPageId, deviceLabel } from '../client-errors.js';

const rec = (/** @type {string} */ id, /** @type {object} */ o = {}) => ({ id, page: 'admin.html', message: 'boom', memberName: 'G. Miller', resolved: false, ...o });

describe('groupClientErrors: one row a fault', () => {
    test('the same page and message are one fault, its first entry the row, every id carried', () => {
        const g = groupClientErrors([rec('a'), rec('b', { memberName: 'A. Haexample' }), rec('c')]);
        assert.equal(g.length, 1);
        assert.equal(g[0].first.id, 'a', 'the newest entry (first in order) is the representative');
        assert.deepEqual(g[0].ids, ['a', 'b', 'c'], 'resolving the row resolves every copy');
        assert.equal(g[0].count, 3);
        assert.equal(g[0].people, 2);
        assert.deepEqual(g[0].entries.map(e => e.id), ['a', 'b', 'c'], 'every copy is carried: the row reads its devices and versions from them');
        assert.deepEqual(Object.keys(g[0]).sort(), ['count', 'entries', 'first', 'ids', 'people', 'unnamed'], 'and nothing else, the working set of names least of all');
    });
    test('a different message, page or resolved state is a different fault', () => {
        const g = groupClientErrors([rec('a'), rec('b', { message: 'other' }), rec('c', { page: 'paycalc.html' }), rec('d', { resolved: true })]);
        assert.equal(g.length, 4, 'a resolved fault that comes back is a NEW row — "it came back" is the finding');
        // Two faults whose page and message only RUN TOGETHER to the same text are still two.
        assert.equal(groupClientErrors([rec('a', { page: 'ab', message: 'c' }), rec('b', { page: 'a', message: 'bc' })]).length, 2);
    });
    test('a record read twice (both queries) counts and resolves once', () => {
        const g = groupClientErrors([rec('a'), rec('a')]);
        assert.equal(g[0].count, 1);
        assert.deepEqual(g[0].ids, ['a']);
    });
    test('an unnamed session is not a person, and is counted apart', () => {
        const g = groupClientErrors([rec('a', { memberName: 'unknown' }), rec('b', { memberName: '' }), rec('c')]);
        assert.equal(g[0].people, 1);
        assert.equal(g[0].unnamed, 2);
    });
    test('the order of first appearance is kept', () => {
        const g = groupClientErrors([rec('a', { message: 'x' }), rec('b', { message: 'y' }), rec('c', { message: 'x' })]);
        assert.deepEqual(g.map(x => x.first.message), ['x', 'y']);
    });
});

describe('groupSeenLine', () => {
    test('nothing for one report; how often and by how many for more', () => {
        assert.equal(groupSeenLine({ count: 1, people: 1, unnamed: 0 }), '');
        assert.equal(groupSeenLine({ count: 3, people: 3, unnamed: 0 }), 'Seen 3 times · 3 people');
        assert.equal(groupSeenLine({ count: 2, people: 1, unnamed: 0 }), 'Seen 2 times · 1 person');
        assert.equal(groupSeenLine({ count: 4, people: 2, unnamed: 1 }), 'Seen 4 times · 2 people, 1 unnamed');
        assert.equal(groupSeenLine({ count: 2, people: 0, unnamed: 2 }), 'Seen 2 times · 2 unnamed');
    });
});

describe('errorContext and parseErrorContext: written, then read back', () => {
    test('round trip, start-up included', () => {
        const text = errorContext({ address: 'pages', satin: false, installed: true, early: true });
        assert.equal(text, 'address: pages · design: previous · installed: yes · caught: before sign-in');
        assert.ok(text.length <= 120, 'the rule caps it at 120');
        assert.deepEqual(parseErrorContext(text), { address: 'pages', design: 'previous', installed: true, early: true, midLoad: false });
    });
    test('an update that arrived mid-load is said, and read back', () => {
        const text = errorContext({ address: 'pages', satin: true, installed: true, early: true, midLoad: true });
        assert.equal(text, 'address: pages · design: Satin · installed: yes · caught: before sign-in · update: mid-load');
        assert.ok(text.length <= 120, 'the rule caps it at 120: the longest context still fits whole');
        assert.equal(parseErrorContext(text).midLoad, true);
    });
    test('whatever it is handed, it never writes more than the 120 the rule allows', () => {
        // The rule REJECTS a longer context, and a rejected write is an error that never reaches the log.
        const text = errorContext({ address: 'x'.repeat(200), satin: true, installed: true, early: true, midLoad: true });
        assert.equal(text.length, 120);
    });
    test('a record with none (before v28.79) is all unknown, never guessed', () => {
        assert.deepEqual(parseErrorContext(undefined), { address: null, design: null, installed: null, early: false, midLoad: false });
        assert.deepEqual(parseErrorContext('nonsense'), { address: null, design: null, installed: null, early: false, midLoad: false });
    });
});

describe('isMidLoadUpdateError: the browsers\' words for a script that could not link to another', () => {
    for (const m of ["Importing binding name 'startWhenParsed' is not found.",
        "Importing binding name 'default' cannot be resolved by star export entries.",
        "SyntaxError: The requested module './satin-flag.js' does not provide an export named 'startWhenParsed'",
        'SyntaxError: import not found: startWhenParsed']) {
        test(`yes: ${m.slice(0, 50)}`, () => assert.equal(isMidLoadUpdateError(m), true));
    }
    for (const m of ["Cannot read properties of undefined (reading 'week')", 'Failed to fetch dynamically imported module', '', null, undefined,
        'The requested module was not found']) {
        test(`no: ${String(m).slice(0, 50) || '(empty)'}`, () => assert.equal(isMidLoadUpdateError(m), false));
    }
});

// The map is built from the menu (NAV_PAGES), so a page cannot be missing from it; these are the cases the menu does
// not spell: the Calendar's root and file, a mirror path, a file the menu does not list, and an Object key.
describe('errorPageId: a record names a FILE, the menu an id', () => {
    for (const [file, id] of [['index.html', 'calendar'], ['', 'calendar'], ['admin.html', 'admin'], ['link-designer.html', 'links'],
        ['links-selector.html', 'selector'], ['/roster-app/admin.html', 'admin'], ['staff-guide.html', null], ['constructor', null]]) {
        test(`${JSON.stringify(file)} → ${id}`, () => assert.equal(errorPageId(file), id));
    }
});

describe('deviceLabel', () => {
    for (const [ua, label] of [
        ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)', 'iPhone'],
        ['Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 'iPad'],
        ['Mozilla/5.0 (Linux; Android 14; Pixel 7)', 'Android'],
        ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Windows'],
        ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'Mac'],
        ['Mozilla/5.0 (iPod; CPU OS 12_5 like Mac OS X)', 'iPhone'],
        ['Mozilla/5.0 (X11; Linux x86_64)', 'Linux'],
        ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)', 'Linux'],
        ['Mozilla/5.0 (PlayStation; PlayStation 5/2.26)', null],
        ['', null]]) {
        test(`${label}: ${ua.slice(13, 40) || '(none)'}`, () => assert.equal(deviceLabel(ua), label));
    }
});
