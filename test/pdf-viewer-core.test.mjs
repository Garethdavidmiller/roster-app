// @ts-check
// @lane hygiene
/**
 * pdf-viewer-core.test.mjs — the in-app PDF viewer's rules (pdf-viewer-core.js): how big a page is drawn, the zoom
 * steps, when a file may be opened outside the app, which clicks the viewer takes, what a failure says, and whether
 * this browser can run the library at all.
 * The viewer's wiring — the panel, PDF.js, the drawing — is e2e/newlink.spec.js.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    ZOOM_STEPS, MAX_DEVICE_PIXEL_RATIO, MAX_CANVAS_PIXELS, MAX_FIT_WIDTH, zoomAfter, zoomLabel, pageLayout,
    canOpenOutside, isPlainClick, classifyFailure, FAILURE_TEXT, failureAction, PAGE_FAILURE_TEXT, pageLabel, pagesLabel,
    libraryCanRun, unsupportedText,
} from '../pdf-viewer-core.js';

const A4 = { pageWidth: 594.96, pageHeight: 841.92 };      // the proposal sheets, the rules, the shortlist
const SLIDE = { pageWidth: 720, pageHeight: 405.014 };     // the presentations

describe('zoom', () => {
    test('steps in and out one at a time, and stops at either end', () => {
        assert.deepEqual([...ZOOM_STEPS], [1, 1.5, 2, 3]);
        assert.equal(zoomAfter(1, 1), 1.5);
        assert.equal(zoomAfter(1.5, 1), 2);
        assert.equal(zoomAfter(2, 1), 3);
        assert.equal(zoomAfter(3, 1), 3, 'no step past the largest');
        assert.equal(zoomAfter(3, -1), 2);
        assert.equal(zoomAfter(1, -1), 1, 'never smaller than the page filling the width');
    });
    test('a value between steps snaps to the nearest one first', () => {
        assert.equal(zoomAfter(1.4, 1), 2);
        assert.equal(zoomAfter(2.9, -1), 2);
    });
    test('as a reader says it', () => {
        assert.deepEqual(ZOOM_STEPS.map(zoomLabel), ['100%', '150%', '200%', '300%']);
    });
});

describe('page layout', () => {
    test('at 1×, a page fills the box and keeps its shape', () => {
        const l = pageLayout({ ...A4, boxWidth: 343, dpr: 2 });
        assert.equal(l.cssWidth, 343);
        assert.equal(l.cssHeight, Math.round(343 * A4.pageHeight / A4.pageWidth));
        const s = pageLayout({ ...SLIDE, boxWidth: 343, dpr: 2 });
        assert.equal(s.cssHeight, Math.round(343 * SLIDE.pageHeight / SLIDE.pageWidth), 'a slide is wider than tall');
    });
    test('drawn at the screen\'s density, never past 2×, and PDF.js is asked for exactly the canvas width', () => {
        const l = pageLayout({ ...A4, boxWidth: 343, dpr: 2 });
        assert.equal(l.pixelWidth, 686);
        assert.equal(l.scale, l.pixelWidth / A4.pageWidth);
        const iphone = pageLayout({ ...A4, boxWidth: 343, dpr: 3 });
        assert.equal(iphone.pixelWidth, 343 * MAX_DEVICE_PIXEL_RATIO, 'a 3× screen gets 2× — the memory, not the eye, is the limit');
        const old = pageLayout({ ...A4, boxWidth: 343, dpr: 1 });
        assert.equal(old.pixelWidth, 343);
        assert.equal(pageLayout({ ...A4, boxWidth: 343, dpr: 0 }).pixelWidth, 343, 'no ratio reported: one pixel per pixel');
    });
    test('zoom multiplies the size on screen', () => {
        for (const zoom of ZOOM_STEPS) {
            assert.equal(pageLayout({ ...A4, boxWidth: 343, zoom, dpr: 1 }).cssWidth, Math.floor(343 * zoom));
        }
    });
    test('no canvas holds more than the cap — a big zoom on a big page draws a little softer instead', () => {
        const l = pageLayout({ ...A4, boxWidth: 343, zoom: 3, dpr: 3 });
        assert.equal(l.cssWidth, 1029, 'it still takes its full size on screen');
        assert.ok(l.pixelWidth * l.pixelHeight <= MAX_CANVAS_PIXELS, `${l.pixelWidth}×${l.pixelHeight} is over the cap`);
        assert.ok(l.pixelWidth * l.pixelHeight > MAX_CANVAS_PIXELS * 0.98, 'and uses nearly all of it');
        assert.ok(l.pixelWidth > l.cssWidth, 'still sharper than one pixel per pixel');
        for (const zoom of ZOOM_STEPS) for (const dpr of [1, 2, 3]) for (const page of [A4, SLIDE]) {
            const x = pageLayout({ ...page, boxWidth: 1400, zoom, dpr });
            assert.ok(x.pixelWidth * x.pixelHeight <= MAX_CANVAS_PIXELS, `${zoom}× at ${dpr}: ${x.pixelWidth}×${x.pixelHeight}`);
        }
    });
    test('on a wide screen a page is never blown up past a readable width', () => {
        const l = pageLayout({ ...SLIDE, boxWidth: 1880, dpr: 1 });
        assert.equal(l.cssWidth, MAX_FIT_WIDTH);
        assert.equal(pageLayout({ ...SLIDE, boxWidth: 1880, zoom: 2, dpr: 1 }).cssWidth, MAX_FIT_WIDTH * 2, 'zoom still works from there');
    });
    test('a SLIDE fits the box both ways at 1× — a laptop sees the whole slide, and zoom still starts from there', () => {
        // 1280×593: 1248px wide, 444px tall under a two-row bar. Fitted to the width alone the slide was 960×540, the
        // bottom 96px of every slide was always off screen, and "−" is disabled at 1× (laptop polish, 13 Nov 2026).
        const l = pageLayout({ ...SLIDE, boxWidth: 1248, boxHeight: 444, dpr: 1 });
        assert.ok(l.cssHeight <= 444, `the slide's height is inside the box: ${l.cssWidth}×${l.cssHeight}`);
        assert.equal(l.cssWidth, Math.floor(444 * SLIDE.pageWidth / SLIDE.pageHeight), 'and it is as big as the height allows');
        assert.equal(pageLayout({ ...SLIDE, boxWidth: 1248, boxHeight: 444, zoom: 2, dpr: 1 }).cssWidth, l.cssWidth * 2, 'zoom multiplies the fitted size');
        // A tall box changes nothing: the width (or the 960 cap) binds first, as before.
        assert.equal(pageLayout({ ...SLIDE, boxWidth: 1248, boxHeight: 900, dpr: 1 }).cssWidth, MAX_FIT_WIDTH);
        assert.equal(pageLayout({ ...SLIDE, boxWidth: 343, boxHeight: 600, dpr: 1 }).cssWidth, 343, 'a phone held upright: the width binds');
    });
    test('a PORTRAIT sheet keeps the width fit whatever the height — it is read by scrolling', () => {
        // Fitted to a laptop's 444px an A4 sheet would be 313px wide and its weekly grid unreadable.
        const tall = pageLayout({ ...A4, boxWidth: 1248, boxHeight: 444, dpr: 1 });
        assert.equal(tall.cssWidth, MAX_FIT_WIDTH);
        assert.equal(pageLayout({ ...A4, boxWidth: 343, boxHeight: 444, dpr: 1 }).cssWidth, 343);
    });
    test('no height yet (or none given) fits the width only, as before', () => {
        assert.equal(pageLayout({ ...SLIDE, boxWidth: 1248, dpr: 1 }).cssWidth, MAX_FIT_WIDTH);
        assert.equal(pageLayout({ ...SLIDE, boxWidth: 1248, boxHeight: 0, dpr: 1 }).cssWidth, MAX_FIT_WIDTH);
    });
    test('a box with no width yet still gives every size at least one pixel', () => {
        const l = pageLayout({ ...A4, boxWidth: 0, dpr: 2 });
        for (const v of [l.cssWidth, l.cssHeight, l.pixelWidth, l.pixelHeight]) assert.ok(v >= 1);
    });
});

describe('opening a file outside the app', () => {
    const MIRROR_PAGE = 'https://garethdavidmiller.github.io/roster-app/newlink.html';
    const FIREBASE_PAGE = 'https://myb-roster.web.app/newlink.html';
    const PACK_FILE = 'https://myb-roster.firebaseapp.com/newlink-pack/links-26-rules.pdf';   // PACK_BASE since 20 Dec 2026
    const MIRROR_FILE = 'https://garethdavidmiller.github.io/roster-app/docs/links-26/links-26-rules.pdf';

    test('THE TRAP: a file inside the app\'s own scope is never offered (the iPhone with no way back)', () => {
        assert.equal(canOpenOutside({ fileUrl: MIRROR_FILE, pageUrl: MIRROR_PAGE, standalone: true }), false);
    });
    test('installed from Firebase, its second address is outside the app — the phone opens the pack in its own viewer, with Done', () => {
        assert.equal(canOpenOutside({ fileUrl: PACK_FILE, pageUrl: FIREBASE_PAGE, standalone: true }), true);
        assert.equal(canOpenOutside({ fileUrl: PACK_FILE, pageUrl: MIRROR_PAGE, standalone: true }), true);
    });
    test('in a browser tab, always — the file gets a tab of its own, and the browser a way back', () => {
        assert.equal(canOpenOutside({ fileUrl: PACK_FILE, pageUrl: MIRROR_PAGE, standalone: false }), true);
        assert.equal(canOpenOutside({ fileUrl: PACK_FILE, pageUrl: FIREBASE_PAGE, standalone: false }), true);
    });
    test('the scope is the folder the pages are in — a sibling repository on the same host is outside it', () => {
        const other = 'https://garethdavidmiller.github.io/other-repo/file.pdf';
        assert.equal(canOpenOutside({ fileUrl: other, pageUrl: MIRROR_PAGE, standalone: true }), true);
        const ownFile = 'https://myb-roster.web.app/docs/links-26/x.pdf';
        assert.equal(canOpenOutside({ fileUrl: ownFile, pageUrl: FIREBASE_PAGE, standalone: true }), false, 'Firebase\'s scope is the whole host');
    });
    test('a relative address is read against the page', () => {
        assert.equal(canOpenOutside({ fileUrl: 'docs/links-26/x.pdf', pageUrl: MIRROR_PAGE, standalone: true }), false);
    });
    test('an address that cannot be read is not one to send a reader to', () => {
        assert.equal(canOpenOutside({ fileUrl: 'http://[bad', pageUrl: MIRROR_PAGE, standalone: true }), false);
    });
});

describe('which clicks the viewer takes', () => {
    test('a plain click or tap — and Enter on a link, which is a click with button 0', () => {
        assert.equal(isPlainClick({ button: 0 }), true);
        assert.equal(isPlainClick({}), true);
    });
    test('not one asking the browser for a tab or a window', () => {
        for (const mod of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) assert.equal(isPlainClick({ button: 0, [mod]: true }), false, mod);
        assert.equal(isPlainClick({ button: 1 }), false, 'the middle button');
    });
    test('not one something else has already handled', () => {
        assert.equal(isPlainClick({ button: 0, defaultPrevented: true }), false);
    });
});

describe('failures', () => {
    test('no signal, or too slow, is a connection to fix', () => {
        assert.equal(classifyFailure({ online: false }), 'connection');
        assert.equal(classifyFailure({ timedOut: true }), 'connection');
        assert.equal(classifyFailure({ networkError: true }), 'connection');
        assert.equal(classifyFailure({ online: false, status: 404 }), 'connection', 'offline wins: the 404 may be a captive portal');
    });
    test('a missing file means the list is older than the pack', () => {
        assert.equal(classifyFailure({ status: 404 }), 'gone');
        assert.equal(classifyFailure({ status: 410 }), 'gone');
    });
    test('anything else is the admin\'s', () => {
        assert.equal(classifyFailure({ status: 500 }), 'broken');
        assert.equal(classifyFailure({}), 'broken', 'a file PDF.js could not read');
    });
    test('a file that has gone reloads the page; the other two try the file again (lightbox review R5-11)', () => {
        assert.deepEqual(failureAction('gone'), { label: 'Reload the page', reload: true },
            'Try again fetched the same missing address again, under words that said to reload the page');
        assert.deepEqual(failureAction('connection'), { label: 'Try again', reload: false });
        assert.deepEqual(failureAction('broken'), { label: 'Try again', reload: false });
    });
    test('each says what to do, calmly, and an app fault goes to the admin (CLAUDE.md wording)', () => {
        assert.match(FAILURE_TEXT.connection, /connection.*try again/i);
        assert.match(FAILURE_TEXT.gone, /Reload the page/);
        // never that the file HAS GONE: a 404 is as often the GitHub Pages copy not yet carrying a new file (22 Nov 2026)
        assert.doesNotMatch(FAILURE_TEXT.gone, /no longer|removed|gone/i);
        assert.match(FAILURE_TEXT.broken, /tell the admin/);
        for (const text of Object.values(FAILURE_TEXT)) assert.doesNotMatch(text, /!/, 'no exclamation marks');
    });

    test('a page that could not be drawn says so in the file\'s own words, and its button is the one that tries again', () => {
        // The same voice as the file's failure ("This file could not be shown"); what to do is the button beside it.
        assert.equal(PAGE_FAILURE_TEXT, 'This page could not be shown.');
        assert.match(FAILURE_TEXT.broken, /^This file could not be shown\./, 'the two failures say it the same way');
    });
});

// A PHONE TOO OLD FOR PDF.js 6 GETS NO BROKEN VIEWER (owner, 2 Dec 2026). The build calls these two with no stand-in;
// an iPhone on iOS 16.4–17.3 has neither. The browser-side wiring (nothing fetched, the words shown) is e2e/newlink.spec.js.
describe('a browser too old for the library', () => {
    const modern = { Promise: { withResolvers() {} }, ArrayBuffer: { prototype: { transferToFixedLength() {} } } };
    test('one with both calls can run it — and Node, which runs the server\'s copy, does', () => {
        assert.equal(libraryCanRun(modern), true);
        assert.equal(libraryCanRun(), true, 'the default reads globalThis');
    });
    test('one missing either cannot', () => {
        assert.equal(libraryCanRun({ ...modern, Promise: {} }), false, 'no Promise.withResolvers (Safari before 17.4)');
        assert.equal(libraryCanRun({ ...modern, ArrayBuffer: { prototype: {} } }), false, 'no transferToFixedLength (Safari before 17.4)');
        assert.equal(libraryCanRun({}), false);
        assert.equal(libraryCanRun(/** @type {any} */ (undefined)), true, 'undefined is the default, globalThis');
        assert.equal(libraryCanRun(/** @type {any} */ (null)), false, 'nothing to read is not a browser that can run it');
    });
    test('it says what is wrong and the way to the file that still works, calmly and without jargon', () => {
        const withLink = unsupportedText({ outside: true });
        const without = unsupportedText({ outside: false });
        assert.match(withLink, /‘Open the PDF on its own’/, 'names the link beneath, in its own words');
        assert.match(without, /in your browser instead of from the home screen/, 'the installed app is pointed to the browser');
        assert.doesNotMatch(without, /Open the PDF on its own/, 'no link is offered there, so none is named');
        for (const text of [withLink, without]) {
            assert.match(text, /^This device’s software is too old to show files inside the app\./);
            assert.doesNotMatch(text, /PDF\.js|Safari|iOS|\d|!|'/, 'no library, browser or version names, no exclamation, curly apostrophes only');
        }
    });
    // NOTHING HERE ASKS THE PLATFORM (5 Dec 2026): a Mac's Safari before 17.4 is refused too, and was told about its "phone".
    test('it names no kind of device it cannot know: "device", never "phone"', () => {
        for (const outside of [true, false]) {
            const text = unsupportedText({ outside });
            assert.doesNotMatch(text, /\bphone/i, `outside: ${outside} — ${text}`);
            assert.match(text, /\bdevice’s software\b/, `outside: ${outside}`);
        }
    });
});

test('page names', () => {
    assert.equal(pageLabel(3, 8), 'Page 3 of 8');
    assert.equal(pagesLabel(1), '1 page');
    assert.equal(pagesLabel(15), '15 pages');
});
