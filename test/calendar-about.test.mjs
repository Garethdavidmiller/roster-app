// @lane unit
/**
 * calendar-about.test.mjs — the line the Calendar's About panel adds to a bug report, saying whose Calendar was
 * on screen (calendar-about.js → `calendarShownLine`, out of calendar-app.js on 1 Dec 2026).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/calendar-about.test.mjs   (part of test:unit)
 *
 * The panel's lifecycle is about-lightbox.js's and its own suites'; the logo's journey is e2e's.
 */
import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

// The two panels' modules wire a page at import (overlay-history.js listens on `window`); this suite reads a rule.
mock.module('../about-lightbox.js', { namedExports: { initAboutLightbox: () => null } });
/** What the Tips panel's init hands back: none, until the `initTeamTips` test below gives it one. @type {any} */
let tipsPanel = null;
mock.module('../tips-lightbox.js', { namedExports: { initTipsLightbox: () => tipsPanel } });

const { calendarShownLine, initTeamTips } = await import('../calendar-about.js');

describe('calendarShownLine', () => {
    test('a locked Calendar shows nobody, whatever the picker holds', () => {
        assert.equal(calendarShownLine({ accessType: 'none', firstRun: false, memberName: 'B. Shown' }), 'Calendar shown: None (locked)');
    });

    test('a first run has picked nobody: the default member is not named', () => {
        assert.equal(calendarShownLine({ accessType: 'named', firstRun: true, memberName: 'Default Admin' }), 'Calendar shown: Not selected');
    });

    test('otherwise the member on screen — a colleague\'s as often as the reader\'s own', () => {
        assert.equal(calendarShownLine({ accessType: 'named', firstRun: false, memberName: 'B. Shown' }), 'Calendar shown: B. Shown');
        assert.equal(calendarShownLine({ accessType: 'named', firstRun: false, memberName: undefined }), 'Calendar shown: Not selected');
    });
});

// Panels audit D8 (16 Dec 2026): the delegated click that opens Team View's ? read `e.target.closest` as though every
// target were an Element, and a click dispatched on the document itself threw. Drawn in a real DOM (test/fake-dom.mjs).
describe('initTeamTips — the delegated click that opens Team View’s ?', () => {
    test('a click whose target is not an Element is ignored; one inside #teamHelpBtn opens its card', async () => {
        const { domFrom, installDom } = await import('./fake-dom.mjs');
        const { document, window } = domFrom('<button id="teamHelpBtn" data-card="team-week"><span id="glyph">?</span></button><p id="other">x</p>');
        const restore = installDom(document, window);
        // linkedom's `Element` is not an own key of its window, so installDom passes it by: given here, and put back.
        const hadElement = Object.getOwnPropertyDescriptor(globalThis, 'Element');
        globalThis.Element = /** @type {any} */ (window).Element;
        /** @type {string[]} */ const opened = [];
        tipsPanel = { open: (/** @type {string} */ card) => opened.push(card) };
        try {
            initTeamTips();
            const click = () => new window.Event('click', { bubbles: true });
            assert.doesNotThrow(() => document.dispatchEvent(click()), 'a click on the document itself threw');
            document.getElementById('other')?.dispatchEvent(click());
            assert.deepEqual(opened, [], 'a click elsewhere opened the tips');
            document.getElementById('glyph')?.dispatchEvent(click());
            assert.deepEqual(opened, ['team-week'], 'a click on the ? did not open its card');
        } finally {
            restore();
            if (hadElement) Object.defineProperty(globalThis, 'Element', hadElement); else delete /** @type {any} */ (globalThis).Element;
            tipsPanel = null;
        }
    });
});
