// @ts-check
// @lane hygiene
/**
 * two-tap.test.mjs — the two-tap destructive control (two-tap.js), and a feedback line's one fade
 * (feedback-line.js), driven directly.
 * Run with: node scripts/run-tests.mjs test/two-tap.test.mjs   (part of `npm run test:hygiene`)
 *
 * Both left admin-booked-periods.js on 25 Nov 2026. The lists that use them are still driven through
 * their own suites (admin-booked-periods.test.mjs, admin-saved-changes.test.mjs); this pins the control
 * itself, so a change to it fails here, under its own name, before it fails three lists at once.
 *
 * The double-tap minimum is measured on `performance.now()` (two-tap.js says why), which the timer
 * mock does not move, so `advance` moves both together.
 */

import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { twoTap, disarmConfirm, focusStillWith, TWO_TAP_MIN_MS } from '../two-tap.js';
import { holdFeedback, fadeFeedback } from '../feedback-line.js';

let _now = 1000;
const advance = (/** @type {number} */ ms) => { _now += ms; mock.timers.tick(ms); };
beforeEach(() => { mock.timers.enable({ apis: ['setTimeout'] }); mock.method(performance, 'now', () => _now); });
afterEach(() => { mock.timers.reset(); mock.restoreAll(); });

/** A document that hears what the page hears, and holds the one spoken region. */
function page() {
    /** @type {Map<string, Set<Function>>} */ const on = new Map();
    /** @type {any[]} */ const added = [];
    return /** @type {any} */ ({
        hidden: false, added,
        addEventListener(/** @type {string} */ t, /** @type {Function} */ f) { on.set(t, (on.get(t) ?? new Set()).add(f)); },
        removeEventListener(/** @type {string} */ t, /** @type {Function} */ f) { on.get(t)?.delete(f); },
        fire(/** @type {string} */ t, /** @type {object} */ e = {}) { for (const f of [...on.get(t) ?? []]) f(e); },
        listening: () => [...on.values()].reduce((n, s) => n + s.size, 0),
        getElementById: (/** @type {string} */ id) => added.find(x => x.id === id) ?? null,
        createElement: () => ({ setAttribute(/** @type {string} */ k, /** @type {string} */ v) { this[k] = v; } }),
        body: { append: (/** @type {any} */ x) => added.push(x) },
    });
}

/** The parts of a button the control touches: its classes, text, data, attributes and `disabled`. */
function button(/** @type {string} */ label = 'Delete this day', ownerDocument = page()) {
    /** @type {Set<string>} */ const classes = new Set();
    /** @type {Record<string, string>} */ const attrs = { 'aria-label': label };
    return /** @type {any} */ ({
        ownerDocument, contains(/** @type {any} */ x) { return x === this; },
        textContent: '✕', disabled: false, dataset: /** @type {Record<string, string>} */ ({}),
        classList: { add: (/** @type {string} */ c) => classes.add(c), remove: (/** @type {string} */ c) => classes.delete(c),
                     contains: (/** @type {string} */ c) => classes.has(c) },
        getAttribute: (/** @type {string} */ k) => attrs[k] ?? null,
        setAttribute: (/** @type {string} */ k, /** @type {string} */ v) => { attrs[k] = String(v); },
    });
}

describe('twoTap — the first tap arms, and only a considered second one confirms', () => {
    it('arms on the first tap: shows the armed text, says its meaning changed, confirms nothing', () => {
        const b = button();
        assert.equal(twoTap(b, 'Delete?', '✕'), false);
        assert.equal(b.textContent, 'Delete?');
        assert.ok(b.classList.contains('confirming'));
        assert.equal(b.getAttribute('aria-label'), 'Confirm delete this day', 'the accessible name says it is now asking');
    });

    it('the second tap of a double tap confirms nothing, and the control stays armed for a real answer', () => {
        const b = button();
        twoTap(b, 'Delete?', '✕');
        advance(TWO_TAP_MIN_MS - 1);
        assert.equal(twoTap(b, 'Delete?', '✕'), false);
        assert.equal(b.textContent, 'Delete?');
        advance(1);
        assert.equal(twoTap(b, 'Delete?', '✕'), true, 'a tap once the minimum has passed confirms');
    });

    it('re-arms for a new selection, with its own minimum and count — the count asked about is the count deleted', () => {
        const b = button('Delete selected');
        assert.equal(twoTap(b, 'Delete 2?', 'Delete selected', 'Confirm delete 2', 'a|b'), false, 'arms');
        advance(TWO_TAP_MIN_MS);
        assert.equal(twoTap(b, 'Delete 3?', 'Delete selected', 'Confirm delete 3', 'a|b|c'), false,
            'a changed selection re-arms rather than deleting what was never asked about');
        assert.equal(b.textContent, 'Delete 3?');
        assert.equal(b.getAttribute('aria-label'), 'Confirm delete 3');
        assert.equal(twoTap(b, 'Delete 3?', 'Delete selected', 'Confirm delete 3', 'a|b|c'), false, 'the re-arm has its own minimum');
        advance(TWO_TAP_MIN_MS);
        assert.equal(twoTap(b, 'Delete 3?', 'Delete selected', 'Confirm delete 3', 'a|b|c'), true);
    });

    it('an armed question has NO time limit: a reader who needs a minute still has it (WCAG 2.2.1)', () => {
        const b = button();
        twoTap(b, 'Delete?', '✕');
        advance(10 * 60_000);
        assert.equal(b.textContent, 'Delete?');
        assert.equal(twoTap(b, 'Delete?', '✕'), true, 'and its answer still takes');
    });

    it('armed for a selection and then asked with none named, it re-arms once — and the next considered tap confirms', () => {
        const b = button('Delete selected');
        twoTap(b, 'Delete 2?', 'Delete selected', undefined, 'a|b');
        advance(TWO_TAP_MIN_MS);
        assert.equal(twoTap(b, 'Delete?', 'Delete selected'), false, 'a different question re-arms');
        advance(TWO_TAP_MIN_MS);
        assert.equal(twoTap(b, 'Delete?', 'Delete selected'), true, 'the old selection was still remembered, so it re-armed for ever');
    });

    for (const [how, leave] of /** @type {Array<[string, (d: any, b: any) => void]>} */ ([
        ['a press anywhere else', d => d.fire('click', { target: {} })],
        ['a finger lifted from a control that swallows its click', d => { d.fire('pointerdown', { target: {} }); d.fire('pointerup', { target: {} }); advance(300); }],
        ['focus on another control', d => d.fire('focusin', { target: {} })],
        ['Escape', d => d.fire('keydown', { key: 'Escape' })],
        ['the page put away', d => { d.hidden = true; d.fire('visibilitychange'); }],
    ])) it(`${how} is leaving it unanswered: idle again, and nothing left listening`, () => {
        const b = button(), d = b.ownerDocument;
        twoTap(b, 'Delete?', '✕');
        d.fire('pointerup', { target: b }); d.fire('click', { target: b }); d.fire('pointercancel', { target: {} }); d.fire('focusin', { target: b }); d.fire('keydown', { key: 'Tab' }); d.fire('visibilitychange');
        assert.equal(b.textContent, 'Delete?', 'premise: its own press and focus are not leaving it');
        leave(d, b);
        assert.equal(b.textContent, '✕');
        assert.equal(b.getAttribute('aria-label'), 'Delete this day', 'the idle name is back, not "Confirm confirm …"');
        assert.equal(d.listening(), 0);
    });

    it('is put back only once the press beside it has LANDED: shrinking under the finger moved the button it was on', () => {
        const b = button(), d = b.ownerDocument, edit = {};
        twoTap(b, 'Delete?', '✕');
        d.fire('pointerdown', { target: edit }); d.fire('focusin', { target: edit }); d.fire('pointerup', { target: edit });
        assert.equal(b.textContent, 'Delete?', 'nothing moves between the finger and its click');
        d.fire('click', { target: edit });
        assert.equal(b.textContent, '✕');
        advance(1000);
        assert.equal(d.listening(), 0);
    });

    it('armed by the keyboard, Tab away puts it back: no press has to come first', () => {
        const b = button(), d = b.ownerDocument;
        twoTap(b, 'Delete?', '✕');
        d.fire('focusin', { target: {} });
        assert.equal(b.textContent, '✕');
    });

    it('a press that turned into a scroll leaves focus able to end the question again', () => {
        const b = button(), d = b.ownerDocument;
        twoTap(b, 'Delete?', '✕');
        d.fire('pointerdown', { target: {} }); d.fire('pointercancel', { target: {} });
        assert.equal(b.textContent, 'Delete?', 'a scroll is not leaving');
        d.fire('focusin', { target: {} });
        assert.equal(b.textContent, '✕');
    });

    it('a delete in flight (disabled) is never put back by a press elsewhere', () => {
        const busy = button();
        twoTap(busy, 'Delete?', '✕');
        busy.disabled = true;
        busy.textContent = '…';
        busy.ownerDocument.fire('click', { target: {} });
        assert.equal(busy.textContent, '…', 'a slow delete keeps its "…"');
    });

    it('is SAID: a screen reader hears the question, and hears it again when it is asked again', () => {
        const d = page(), b = button('Delete Tue 8 Dec', d);
        twoTap(b, 'Delete?', '✕');
        const region = d.getElementById('twoTapSay');
        assert.equal(region.role, 'status');
        assert.equal(region.textContent, '', 'emptied first, so the same words twice are two announcements');
        advance(100);
        assert.equal(region.textContent, 'Confirm delete Tue 8 Dec. Select again to confirm.');
        disarmConfirm(b, '✕');
        twoTap(button('Remove', d), 'Remove?', 'Remove', 'Remove? Select again to remove the email for A. Example');
        advance(100);
        assert.equal(region.textContent, 'Remove? Select again to remove the email for A. Example', 'a name that already says how is not told twice');
        assert.equal(d.added.length, 1, 'one region a page');
    });

    it('disarmConfirm puts label, class and name back together, and stops listening', () => {
        const b = button();
        twoTap(b, 'Delete?', '✕');
        twoTap(b, 'Delete 2?', '✕', undefined, 'two');   // re-armed while armed: the first arming's listeners go
        assert.equal(b.ownerDocument.listening(), 7);
        disarmConfirm(b, '✕');
        assert.equal(b.textContent, '✕');
        assert.ok(!b.classList.contains('confirming'));
        assert.equal(b.getAttribute('aria-label'), 'Delete this day');
        assert.equal(b.ownerDocument.listening(), 0);
    });
});

describe('feedback-line — one fade per line, cancelled by every later write', () => {
    it('a fade returns the line to its idle class', () => {
        const el = /** @type {any} */ ({ className: 'feedback success' });
        fadeFeedback(el, 'feedback', 6000);
        advance(5999);
        assert.equal(el.className, 'feedback success');
        advance(1);
        assert.equal(el.className, 'feedback');
    });

    it('holdFeedback stops an earlier message\'s fade taking a later one down', () => {
        const el = /** @type {any} */ ({ className: 'feedback success' });
        fadeFeedback(el, 'feedback', 6000);
        advance(3000);
        holdFeedback(el);
        el.className = 'feedback error';   // the later message, which must be read
        advance(10_000);
        assert.equal(el.className, 'feedback error');
    });

    it('a second fade replaces the first rather than running beside it', () => {
        const el = /** @type {any} */ ({ className: 'feedback success' });
        fadeFeedback(el, 'feedback', 2000);
        advance(1000);
        fadeFeedback(el, 'feedback', 6000);
        advance(1500);
        assert.equal(el.className, 'feedback success', 'the first fade was cancelled');
        advance(4500);
        assert.equal(el.className, 'feedback');
    });

    it('a missing line is no error', () => {
        assert.doesNotThrow(() => { holdFeedback(null); fadeFeedback(undefined, 'feedback', 10); });
    });
});

describe('focusStillWith — a landing hands focus on only while nothing else holds it', () => {
    /** A button in a document whose focused element is `active` ('btn' for the button itself). @param {any} active */
    const at = (active) => {
        const body = {}, doc = { body, activeElement: /** @type {any} */ (null) }, btn = /** @type {any} */ ({ ownerDocument: doc });
        doc.activeElement = active === 'btn' ? btn : active === 'body' ? body : active;
        return btn;
    };
    it('on the control: yes', () => assert.equal(focusStillWith(at('btn')), true));
    it('dropped to <body> (the control was disabled or redrawn): yes', () => assert.equal(focusStillWith(at('body')), true));
    it('nothing focused at all: yes', () => assert.equal(focusStillWith(at(null)), true));
    it('the admin has gone on to another box: no — focus is theirs', () => assert.equal(focusStillWith(at({ id: 'bulkStart' })), false));
});
