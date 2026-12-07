// @ts-check
// @lane unit
/**
 * satin-flag.test.mjs — the admin's switch for testing Satin on the Calendar (satin-flag.js).
 *
 * Two things can go wrong, and they cost differently:
 *   · SOMEBODY ELSE GETS SATIN. The switch is the admin's alone (owner, 7 Dec 2026: "for now only I will see"), so a
 *     key left on a shared device, or copied onto another, must do nothing for anyone else.
 *   · THE ADMIN CANNOT TURN IT OFF. Off is the key's absence; a switch that wrote '0' would read as off here and could
 *     read as on to a careless check elsewhere, so off REMOVES the key.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG, teamMembers } from '../roster-data.js';

/** @type {Map<string, string>} */
const store = new Map();
globalThis.localStorage = /** @type {any} */ ({
    getItem: (/** @type {string} */ k) => store.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { store.set(k, String(v)); },
    removeItem: (/** @type {string} */ k) => { store.delete(k); },
});
const { SATIN_CALENDAR_KEY, satinAllowed, satinCalendarOn, setSatinCalendar, satinCalendarWanted, isPhone, PHONE_MAX_SHORT_SIDE } = await import('../satin-flag.js');

const ADMIN = CONFIG.ADMIN_NAMES[0];
// Somebody on the roster who is not an admin, chosen by property so no name is written here.
const COLLEAGUE = teamMembers.find(m => !m.hidden && !CONFIG.ADMIN_NAMES.includes(m.name))?.name;

test('only the admin may have the switch', () => {
    assert.ok(ADMIN && satinAllowed(ADMIN), 'the admin may');
    assert.ok(COLLEAGUE, 'the roster has a member who is not an admin');
    assert.equal(satinAllowed(COLLEAGUE), false, 'a colleague may not');
    assert.equal(satinAllowed(null), false, 'nobody signed in may not');
    assert.equal(satinAllowed(''), false, 'an empty name may not');
});

test('on writes the key; off REMOVES it, never a "0"', () => {
    store.clear();
    assert.equal(satinCalendarOn(), false, 'off by default');
    setSatinCalendar(true);
    assert.equal(store.get(SATIN_CALENDAR_KEY), '1');
    assert.equal(satinCalendarOn(), true);
    setSatinCalendar(false);
    assert.equal(store.has(SATIN_CALENDAR_KEY), false, 'off leaves no key behind');
    assert.equal(satinCalendarOn(), false);
});

test('the Calendar wears Satin only for the admin, with the switch on, on a phone', () => {
    store.clear();
    assert.equal(satinCalendarWanted(ADMIN, true), false, 'the admin on a phone, switch off');
    setSatinCalendar(true);
    assert.equal(satinCalendarWanted(ADMIN, true), true, 'the admin on a phone, switch on');
    assert.equal(satinCalendarWanted(ADMIN, false), false, 'the admin on a computer or tablet, switch on (owner: phones only, for now)');
    assert.equal(satinCalendarWanted(COLLEAGUE, true), false, 'a colleague on a phone with the switch on');
    assert.equal(satinCalendarWanted(null, true), false, 'signed out, switch on');
    store.clear();
});

test('a phone is a touch screen whose SHORTER side is at most the line — whichever way up it is held', () => {
    const dev = (/** @type {boolean} */ coarse, /** @type {number} */ w, /** @type {number} */ h) =>
        ({ matchMedia: (/** @type {string} */ q) => ({ matches: q === '(pointer: coarse)' && coarse }), screen: { width: w, height: h } });
    assert.equal(isPhone(dev(true, 390, 844)), true, 'a phone, upright');
    assert.equal(isPhone(dev(true, 844, 390)), true, 'the same phone on its side');
    assert.equal(isPhone(dev(true, 320, 568)), true, 'the smallest phone');
    assert.equal(isPhone(dev(true, PHONE_MAX_SHORT_SIDE, 960)), true, 'on the line');
    assert.equal(isPhone(dev(true, 744, 1133)), false, 'the smallest tablet');
    assert.equal(isPhone(dev(false, 390, 844)), false, 'a narrow window on a computer: no touch');
    assert.equal(isPhone(dev(false, 1920, 1080)), false, 'a computer');
    assert.equal(isPhone({}), false, 'nothing to ask: not a phone');
});

test('a value that is not exactly "1" is off', () => {
    for (const v of ['0', 'true', 'on', '']) {
        store.set(SATIN_CALENDAR_KEY, v);
        assert.equal(satinCalendarOn(), false, `"${v}" must not switch Satin on`);
    }
    store.clear();
});
