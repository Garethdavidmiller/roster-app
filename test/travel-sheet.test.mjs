// @lane unit
/**
 * travel-sheet.test.mjs — the 🚆 Travel sheet: the Calendar bar's button and the drawer's Travel row, one sheet.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/travel-sheet.test.mjs
 *
 * Through the real module, on a real DOM (fake-dom.mjs), with the lightbox, the drag and the counter recorded:
 *   · the sheet lists exactly the drawer's sites (NAV_TRAVEL_SITES), in its order, each a new-tab link that gives the
 *     site no handle on this page, marked ↗ and saying so to a screen reader;
 *   · opening counts `travel-sheet`, a site counts its OWN id, both as the member signed in — never the chosen one;
 *   · a tap closes the sheet, as the drawer closes;
 *   · offline, one line says the websites need a connection; online it is hidden;
 *   · the sheet's markup is built here, once per page, so a page without the Calendar's button (the drawer's row)
 *     gets the same sheet, and asking twice never draws a second.
 * Where it sits and how it looks is the browser's: e2e/calendar-travel-bar.spec.js, e2e/calendar-drawer-guides.spec.js.
 */
import { test, describe, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';
import { NAV_TRAVEL_SITES } from '../nav-destinations.js';

/** @type {Array<unknown[]>} */ const opens = [];
/** @type {any} */ let lightbox = null;
let closes = 0;
/** @type {any} */ let drag = null;
/** @type {{ name: string } | null} */ let session = { name: 'A. Tester' };
mock.module('../overlay.js', { namedExports: { createLightbox: (/** @type {any} */ cfg) => {
    lightbox = cfg;
    return { open() { cfg.onOpen?.(); }, close() { closes++; return Promise.resolve(); } };
} } });
mock.module('../sheet-drag.js', { namedExports: { wireSheetDrag: (/** @type {any} */ cfg) => { drag = cfg; } } });
mock.module('../usage-reporter.js', { namedExports: { recordOpen: (/** @type {unknown[]} */ ...a) => { opens.push(a); } } });
mock.module('../session.js', { namedExports: { getSession: () => session } });

const { initTravelSheet, openTravelSheet, TRAVEL_SHEET_OPEN_ID, _resetTravelSheetForTest } = await import('../travel-sheet.js');

const MARKUP = '<button id="travelBtn"></button>';

/**
 * A fresh page holding `html`, as the module's globals (the sheet listens on `window` for the signal coming and going).
 * @param {string} html @returns {{ doc: Document, restore: () => void }}
 */
function mount(html) {
    const { document, window } = domFrom(html);
    const undo = installDom(document, window);
    const g = /** @type {any} */ (globalThis);
    const had = Object.getOwnPropertyDescriptor(g, 'window');
    Object.defineProperty(g, 'window', { value: window, configurable: true, writable: true });
    return { doc: document, restore: () => { undo(); if (had) Object.defineProperty(g, 'window', had); else delete g.window; } };
}

/** Let the counts' promise chain run. */
const settle = () => new Promise(r => setTimeout(r, 0));

describe('the Travel sheet', () => {
    /** @type {() => void} */ let restore = () => {};
    /** @type {Document} */ let doc;
    beforeEach(() => {
        restore();
        opens.length = 0; closes = 0; lightbox = null; drag = null; session = { name: 'A. Tester' };
        _resetTravelSheetForTest();
        ({ doc, restore } = mount(MARKUP));
    });

    test('it lists exactly the drawer\'s websites, in its order, each a new tab marked ↗', () => {
        initTravelSheet({ isOnline: () => true });
        const links = [...doc.querySelectorAll('#travelSheetList > li > a.travel-link')];
        assert.deepEqual(links.map(a => a.getAttribute('href')), NAV_TRAVEL_SITES.map(s => s.url));
        assert.deepEqual(links.map(a => a.querySelector('.travel-name')?.firstChild?.textContent), NAV_TRAVEL_SITES.map(s => s.label));
        assert.deepEqual(links.map(a => a.querySelector('.travel-sub')?.textContent), NAV_TRAVEL_SITES.map(s => s.sub));
        for (const a of links) {
            assert.equal(a.getAttribute('target'), '_blank');
            assert.equal(a.getAttribute('rel'), 'noopener noreferrer', 'the site gets no handle on this page');
            assert.equal(a.querySelector('.travel-out')?.getAttribute('aria-hidden'), 'true');
            assert.equal(a.querySelector('.travel-tile')?.getAttribute('aria-hidden'), 'true');
            assert.equal(a.querySelector('.visually-hidden')?.textContent, ' (opens another website)');
        }
    });

    test('the button opens it, and the opening is counted as the member signed in', async () => {
        initTravelSheet({ isOnline: () => true });
        /** @type {HTMLElement} */ (doc.getElementById('travelBtn')).click();
        await settle();
        assert.deepEqual(opens, [[TRAVEL_SHEET_OPEN_ID, 'A. Tester']]);
        assert.equal(TRAVEL_SHEET_OPEN_ID, 'travel-sheet');
    });

    test('nobody signed in: the open is counted anonymously', async () => {
        session = null;
        initTravelSheet({ isOnline: () => true });
        /** @type {HTMLElement} */ (doc.getElementById('travelBtn')).click();
        await settle();
        assert.deepEqual(opens, [['travel-sheet', null]]);
    });

    test('a site tapped counts its own id and closes the sheet', async () => {
        initTravelSheet({ isOnline: () => true });
        const second = /** @type {HTMLElement} */ (doc.querySelectorAll('a.travel-link')[1]);
        second.querySelector('.travel-sub')?.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('click', { bubbles: true }));
        await settle();
        assert.deepEqual(opens, [[NAV_TRAVEL_SITES[1].openId, 'A. Tester']]);
        assert.equal(closes, 1);
    });

    test('a count waits for the page\'s session, and is written once it is in (an earlier write is refused and lost)', async () => {
        /** @type {(v?: unknown) => void} */ let signIn = () => {};
        const ready = new Promise(r => { signIn = r; });
        restore();
        ({ doc, restore } = mount('<main></main>'));
        openTravelSheet({ ready });
        doc.querySelector('a.travel-link')?.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('click', { bubbles: true }));
        await settle();
        assert.deepEqual(opens, [], 'written before the session was in');
        signIn();
        await settle();
        assert.deepEqual(opens, [[TRAVEL_SHEET_OPEN_ID, 'A. Tester'], [NAV_TRAVEL_SITES[0].openId, 'A. Tester']]);
    });

    test('the offline line follows the signal while the sheet is open', () => {
        let online = true;
        initTravelSheet({ isOnline: () => online });
        const line = /** @type {HTMLElement} */ (doc.getElementById('travelSheetOffline'));
        lightbox.onOpen();
        assert.equal(line.hidden, true);
        online = false;
        globalThis.window.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('offline'));
        assert.equal(line.hidden, false, 'the signal went and the rows still looked live');
        online = true;
        globalThis.window.dispatchEvent(new (/** @type {any} */ (globalThis).Event)('online'));
        assert.equal(line.hidden, true);
    });

    test('offline it says the websites need a connection; online it does not', () => {
        let online = false;
        initTravelSheet({ isOnline: () => online });
        const line = /** @type {HTMLElement} */ (doc.getElementById('travelSheetOffline'));
        lightbox.onOpen();
        assert.equal(line.hidden, false);
        online = true;
        lightbox.onOpen();
        assert.equal(line.hidden, true, 'asked again on every open');
    });

    test('on a phone it is a sheet: the handle drags it closed through the lightbox\'s own close', () => {
        initTravelSheet({ isOnline: () => true });
        assert.equal(drag.handle?.id, 'travelSheetGrab');
        assert.equal(drag.panel?.id, 'travelSheetContent');
        drag.close();
        assert.equal(closes, 1, 'dragging it down did not close the lightbox');
    });

    test('a page without the Calendar\'s button: init leaves it alone, and draws no sheet', () => {
        restore();
        ({ doc, restore } = mount('<main></main>'));
        assert.equal(initTravelSheet(), null);
        assert.equal(doc.getElementById('travelSheet'), null, 'nothing drawn until it is asked for');
    });

    test('the drawer\'s row: on any page it draws the one sheet, a dialog named Travel, and opens it', async () => {
        restore();
        ({ doc, restore } = mount('<main></main>'));
        openTravelSheet();
        const overlay = doc.getElementById('travelSheet');
        assert.equal(overlay?.getAttribute('role'), 'dialog');
        assert.equal(overlay?.getAttribute('aria-modal'), 'true');
        assert.match(overlay?.className ?? '', /\blb-overlay\b/);
        assert.match(overlay?.className ?? '', /\blb-sheet\b/);
        assert.equal(doc.getElementById(overlay?.getAttribute('aria-labelledby') ?? '')?.textContent, 'Travel');
        assert.equal(doc.querySelectorAll('#travelSheetList a.travel-link').length, NAV_TRAVEL_SITES.length);
        await settle();
        assert.deepEqual(opens, [[TRAVEL_SHEET_OPEN_ID, 'A. Tester']]);
        openTravelSheet();
        await settle();
        assert.equal(doc.querySelectorAll('#travelSheet').length, 1, 'asked twice, still one sheet');
        assert.equal(doc.querySelectorAll('#travelSheetList > li').length, NAV_TRAVEL_SITES.length, 'and one list');
        assert.equal(opens.length, 2);
    });

    test('on the Calendar both ways in open the same sheet', () => {
        const lb = initTravelSheet({ isOnline: () => true });
        const built = lightbox;
        openTravelSheet();
        assert.equal(lightbox, built, 'one lightbox, not a second');
        assert.ok(lb);
        assert.equal(doc.querySelectorAll('#travelSheet').length, 1);
    });
});
