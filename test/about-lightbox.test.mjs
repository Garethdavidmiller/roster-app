// @ts-check
// @lane unit
/**
 * about-lightbox.test.mjs — the About panel every app page shares (`initAboutLightbox`) and the sub-page header
 * logo (`wireHeaderLogo`), driven on the Pay Calculator's REAL About markup (the one with a print button) in a real
 * DOM (test/fake-dom.mjs).
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/about-lightbox.test.mjs   (part of test:unit)
 *
 * WHY THIS EXISTS. A mutation audit (Dec 2026) found 84% of about-lightbox.js unguarded: only a test of
 * the header's badge, since removed, loaded it. The panel's update line could say "Up to date" over a release waiting to apply, the
 * bug report could lose the lines the admin cannot ask for afterwards (which address, installed or not, the
 * last error), a second tap on Print could queue a second print, and the header logo could stop answering a
 * keyboard — each with every suite green. about-markup-parity.test.mjs holds the ids; this holds what is done
 * with them.
 *
 * createLightbox, the print guard, the pending-update flag and the display mode are recorders; status-text.js,
 * last-error.js and roster-data.js are the real ones.
 */
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

/** The one lightbox the module built: its options, how often it was closed, and the links it was asked to follow. */
/** @type {any} */ let built = null;
let closes = 0;
/** When the close LANDS (its fade and its Back echo done): at once, unless a test holds it. @type {Promise<void>} */
let closeLands = Promise.resolve();
/** @type {any[]} */ const followed = [];
const confirmDialog = async () => false;
mock.module('../overlay.js', { namedExports: {
    createLightbox: (/** @type {any} */ opts) => {
        built = { opts, open: () => opts.onOpen?.(), close: () => { closes++; return closeLands; } };
        return built;
    },
    confirmDialog,
    followLinkOutOf: (/** @type {any} */ lb, /** @type {any} */ e) => { followed.push({ lb, target: e.target }); },
} });
/** @type {string[]} */ const printed = [];
/** Whether this "device" can print (a home-screen app on iOS cannot), and what the explanation was opened with.
 *  Both halves of the guard are played: this once took `print` alone and threw `explain` away. */
let canPrint = true;
/** @type {any[]} */ const explainedWith = [];
mock.module('../print-guard.js', { namedExports: {
    printOrExplain: (/** @type {any} */ { print, explain }) => { if (canPrint) { printed.push('print'); print(); } else explain(); },
    explainNoPrint: (/** @type {any} */ dialog) => { explainedWith.push(dialog); },
} });
let pendingUpdate = false;
mock.module('../sw-register.js', { namedExports: { hasPendingUpdate: () => pendingUpdate } });
let ios = false, standalone = false;
mock.module('../display-mode.js', { namedExports: { isIOS: () => ios, isStandalone: () => standalone } });

const { initAboutLightbox, wireHeaderLogo, UPDATE_STATUS } = await import('../about-lightbox.js');
const { APP_VERSION } = await import('../app-version.js');
const { CONFIG } = await import('../roster-data.js');
const { noteLastError, _resetLastErrorForTest } = await import('../last-error.js');

/** paycalc.html's About panel, as shipped: balanced on its divs, as about-markup-parity.test.mjs reads it. */
const ABOUT_HTML = (() => {
    const html = readFileSync(new URL('../paycalc.html', import.meta.url), 'utf8');
    const start = html.lastIndexOf('<div', html.indexOf('id="iconLightbox"'));
    let depth = 0;
    for (const m of html.slice(start).matchAll(/<div\b|<\/div>/g)) {
        depth += m[0] === '</div>' ? -1 : 1;
        if (depth === 0) return html.slice(start, start + /** @type {number} */ (m.index) + 6);
    }
    throw new Error('paycalc.html has no balanced #iconLightbox');
})();

/** What the page's navigator says: a service worker registration (or a failed lookup), online, the browser. */
/** @type {() => Promise<any>} */ let getRegistration = async () => null;
let online = true;
/** @type {(() => void)|null} */ let restoreDom = null;
/** @type {any} */ let doc;
/** @type {PropertyDescriptor|undefined} */ let savedNavigator;
/** @type {any} */ let savedWindow, savedLocation;
const win = { innerWidth: 412, innerHeight: 915, location: { href: 'start' }, printed: 0, print() { win.printed++; } };

beforeEach(() => {
    built = null; closes = 0; followed.length = 0; printed.length = 0;
    closeLands = Promise.resolve(); canPrint = true; explainedWith.length = 0;
    pendingUpdate = false; ios = false; standalone = false; online = true;
    getRegistration = async () => null;
    win.location.href = 'start'; win.printed = 0;
    _resetLastErrorForTest();
    savedNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
        userAgent: 'TestBrowser/1.0',
        get onLine() { return online; },
        serviceWorker: { getRegistration: () => getRegistration() },
    } });
    const g = /** @type {any} */ (globalThis);
    savedWindow = g.window; savedLocation = g.location;
    g.window = win;
    g.location = { host: 'myb-roster.web.app' };
});
afterEach(() => {
    restoreDom?.(); restoreDom = null;
    if (savedNavigator) Object.defineProperty(globalThis, 'navigator', savedNavigator); else delete /** @type {any} */ (globalThis).navigator;
    const g = /** @type {any} */ (globalThis);
    g.window = savedWindow; g.location = savedLocation;
});

/** Draw a page holding `body`, and return its lookup. @param {string} body */
function page(body) {
    const { document, window } = domFrom(body);
    const undo = installDom(document, window);
    // linkedom's window answers `HTMLElement` but does not list it, so installDom leaves it out; the header fit
    // asks `instanceof HTMLElement`.
    const g = /** @type {any} */ (globalThis), had = Object.getOwnPropertyDescriptor(g, 'HTMLElement');
    g.HTMLElement = /** @type {any} */ (window).HTMLElement;
    restoreDom = () => { undo(); if (had) Object.defineProperty(g, 'HTMLElement', had); else delete g.HTMLElement; };
    doc = document;
    return (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
}
const turns = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(r => setImmediate(r)); };
/** The bug report the link would open: its address, subject and body. */
function report(/** @type {any} */ link) {
    const href = String(link.getAttribute('href'));
    const [to, query] = href.split('?');
    const params = new URLSearchParams(query);
    return { to, subject: params.get('subject'), body: String(params.get('body')) };
}

test('a page with no About panel gets nothing, and nothing is built', () => {
    page('<main></main>');
    assert.equal(initAboutLightbox(), null);
    assert.equal(built, null);
});

test('the panel is the page\'s own: its overlay, content and ✕ are handed to createLightbox, and the version is written', () => {
    const $ = page(ABOUT_HTML);
    const lb = initAboutLightbox();
    // Identity as a BOOLEAN (test audit, 22 Dec 2026): `assert.equal` on two different elements of this DOM does
    // not fail, it hangs — the failure message walks the whole document (measured: still going after 170 s). So a
    // wrong element here was a suite that never ends, not a red test.
    assert.ok(lb === built, 'the page stores what initAboutLightbox returns — it must be the lightbox');
    assert.ok(built.opts.overlay === $('iconLightbox'), 'the overlay handed to createLightbox is not #iconLightbox');
    assert.ok(built.opts.content === $('iconLightboxContent'), 'the panel handed to createLightbox is not #iconLightboxContent — the Tab trap would hold the wrong box');
    assert.ok(built.opts.closeBtn === $('iconLightboxClose'), 'the ✕ handed to createLightbox is not #iconLightboxClose');
    assert.equal($('lightboxVersion').textContent, APP_VERSION);
});

for (const [why, setup, state] of /** @type {const} */ ([
    ['no update waiting', () => {}, 'current'],
    ['a new worker waiting', () => { getRegistration = async () => ({ waiting: {} }); }, 'ready'],
    ['a release held for the member to look away', () => { pendingUpdate = true; }, 'ready'],
    ['the lookup itself failed', () => { getRegistration = async () => { throw new Error('no'); }; }, 'failed'],
    ['no signal, so nothing was asked', () => { online = false; }, 'failed'],
    ['no signal, and a release already here', () => { online = false; pendingUpdate = true; }, 'ready'],
])) {
    test(`the update line on opening — ${why}: "${UPDATE_STATUS[state].text}"`, async () => {
        const $ = page(ABOUT_HTML);
        setup();
        initAboutLightbox();
        built.open();
        assert.equal($('lightboxUpdateStatus').textContent, '', 'a stale line was left while the check runs');
        await turns();
        assert.equal($('lightboxUpdateStatus').textContent, UPDATE_STATUS[state].text);
        assert.equal($('lightboxUpdateStatus').className, UPDATE_STATUS[state].cls);
    });
}

test('opened again, the last answer is cleared while the new check runs — never a stale "Up to date"', async () => {
    const $ = page(ABOUT_HTML);
    initAboutLightbox();
    built.open();
    await turns();
    assert.equal($('lightboxUpdateStatus').textContent, UPDATE_STATUS.current.text, 'premise: the first check answered');
    getRegistration = () => new Promise(() => {});   // the second check is slow
    built.open();
    await turns();
    assert.equal($('lightboxUpdateStatus').textContent, '', 'the first check\'s answer stood in for one not yet made');
    assert.equal($('lightboxUpdateStatus').className, 'lightbox-status');
});

test('the update states say what they are — a failed check never wears the green tick', () => {
    assert.equal(UPDATE_STATUS.current.text, '✓ Up to date');
    assert.equal(UPDATE_STATUS.current.cls, 'lightbox-status up-to-date');
    assert.equal(UPDATE_STATUS.ready.text, '↻ Update ready — it will apply next time you reopen the app');
    assert.equal(UPDATE_STATUS.ready.cls, 'lightbox-status needs-update');
    assert.equal(UPDATE_STATUS.failed.text, 'Couldn’t check for an update');
    assert.equal(UPDATE_STATUS.failed.cls, 'lightbox-status');
});

test('a browser with no service worker reads as up to date, not as a failed check', async () => {
    const $ = page(ABOUT_HTML);
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { userAgent: 'Old/1', onLine: true } });
    initAboutLightbox();
    built.open();
    await turns();
    assert.equal($('lightboxUpdateStatus').textContent, UPDATE_STATUS.current.text);
});

test('the bug report goes to the support address, names the app and version, and carries every line the admin cannot ask for later', () => {
    const $ = page(ABOUT_HTML);
    noteLastError('TypeError: x is undefined', new Date(2026, 11, 3, 22, 5));
    initAboutLightbox({ appLabel: 'Pay Calculator', getUserName: () => 'Q. Examplar', getReportLines: () => ['Calendar shown: Z. Samplewood'] });
    built.open();
    const r = report($('bugReportLink'));
    assert.equal(r.to, `mailto:${CONFIG.SUPPORT_EMAIL}`);
    assert.equal(r.subject, `Bug Report — Pay Calculator Version ${APP_VERSION}`);
    const lines = r.body.split('\n');
    assert.equal(lines[0], 'Please describe the bug:');
    const auto = lines.slice(lines.indexOf('— Auto-filled —') + 1);
    assert.equal(auto[0], `App: Pay Calculator Version ${APP_VERSION}`);
    assert.equal(auto[1], 'User: Q. Examplar');
    assert.equal(auto[2], 'Calendar shown: Z. Samplewood', 'the page\'s own lines go after the reporter');
    assert.match(auto[3], /^Date: \w+day,? \d{1,2} \w+ \d{4}$/, 'the date is written out, weekday first');
    assert.deepEqual(auto.slice(4), [
        'Installed app: no',
        'Address: myb-roster.web.app',
        'Online: yes',
        'Screen: 412 × 915',
        'Last error on this page: TypeError: x is undefined (at 22:05)',
        'Browser: TestBrowser/1.0',
    ]);
    assert.ok(!r.body.includes('iOS version'), 'a phone that is not an iPhone was asked for its iOS version');
});

test('an installed iPhone, offline, with nobody signed in: the report says so — and asks for the iOS version the browser hides', () => {
    const $ = page(ABOUT_HTML);
    ios = true; standalone = true; online = false;
    initAboutLightbox();
    built.open();
    const { body } = report($('bugReportLink'));
    assert.match(body, /^Please describe the bug:\n\n\n\niOS version \(Settings → General → About\): \n\n— Auto-filled —\n/);
    assert.ok(body.includes('\nInstalled app: yes\n'));
    assert.ok(body.includes('\nOnline: no\n'));
    assert.ok(!body.includes('User:'), 'a User line was written with nobody to name');
    assert.ok(body.includes('\nLast error on this page: none\n'));
});

test('the report is rebuilt on every opening, and the page\'s own work runs with it', () => {
    const $ = page(ABOUT_HTML);
    let who = 'Q. Examplar', opened = 0;
    initAboutLightbox({ getUserName: () => who, onOpen: () => { opened++; } });
    built.open();
    assert.ok(report($('bugReportLink')).body.includes('User: Q. Examplar'));
    who = 'Z. Samplewood';
    built.open();
    assert.ok(report($('bugReportLink')).body.includes('User: Z. Samplewood'), 'the report named who was signed in when the page loaded');
    assert.equal(opened, 2);
});

test('a link in the panel is followed through followLinkOutOf, with the panel and the click', () => {
    const $ = page(ABOUT_HTML);
    const lb = initAboutLightbox();
    const guide = $('iconLightboxContent').querySelector('a[href="./paycalc-guide.html"]');
    guide.dispatchEvent(new Event('click', { bubbles: true, cancelable: true }));
    assert.equal(followed.length, 1, 'a page link stacked the page on the panel\'s history entry');
    assert.ok(followed[0].lb === lb, 'the link was followed out of some other lightbox');
    assert.ok(followed[0].target === guide, 'the click handed on is not the link\'s own');
});

test('Print closes the panel first, then prints ONCE — a second tap before it lands queues nothing; opening again re-arms it', async () => {
    const $ = page(ABOUT_HTML);
    let pageprints = 0;
    initAboutLightbox({ printFn: () => { pageprints++; } });
    built.open();
    // The close is HELD, as its fade and its Back echo hold it: with a close that landed at once, "after the
    // close" and "a moment later" were the same thing, and a print that never waited for it passed.
    /** @type {() => void} */ let land = () => {};
    closeLands = new Promise(r => { land = r; });
    $('lightboxPrintBtn').dispatchEvent(new Event('click'));
    $('lightboxPrintBtn').dispatchEvent(new Event('click'));
    await turns();
    assert.equal(closes, 1, 'premise: the panel was asked to close, once');
    assert.equal(printed.length, 0, 'it printed before the panel had closed — the panel would be in the print');
    land();
    await turns();
    assert.equal(closes, 1);
    assert.equal(pageprints, 1, 'two taps queued two prints');
    built.open();
    $('lightboxPrintBtn').dispatchEvent(new Event('click'));
    await turns();
    assert.equal(pageprints, 2, 'the button stayed dead after the panel was opened again');
    assert.equal(win.printed, 0, 'the page\'s own print was passed over for window.print');
});

test('a print that throws is reported, never left as an unhandled rejection', async () => {
    const $ = page(ABOUT_HTML);
    const said = mock.method(console, 'error', () => {});
    try {
        initAboutLightbox({ printFn: () => { throw new Error('nothing to print'); } });
        built.open();
        $('lightboxPrintBtn').dispatchEvent(new Event('click'));
        await turns();
        assert.equal(String(said.mock.calls[0]?.arguments[1]), 'Error: nothing to print');
    } finally { said.mock.restore(); }
});

test('where printing is not available, the tap explains instead — in the app\'s own dialog, once the close has landed', async () => {
    const $ = page(ABOUT_HTML);
    let pageprints = 0;
    canPrint = false;   // a home-screen app on an iPhone: window.print() does nothing there
    initAboutLightbox({ printFn: () => { pageprints++; } });
    built.open();
    $('lightboxPrintBtn').dispatchEvent(new Event('click'));
    await turns();
    assert.equal(explainedWith.length, 1, 'the tap did nothing at all: no print, and no word why');
    assert.ok(explainedWith[0] === confirmDialog, 'the explanation was not opened with overlay.js\'s confirmDialog');
    assert.equal(pageprints + win.printed, 0);
});

test('with no page print of its own, Print is the browser\'s', async () => {
    const $ = page(ABOUT_HTML);
    initAboutLightbox();
    built.open();
    $('lightboxPrintBtn').dispatchEvent(new Event('click'));
    await turns();
    assert.equal(win.printed, 1);
});

// ── THE SUB-PAGE HEADER LOGO: back to the calendar ───────────────────────────────────────────────────────────
const HEADER = '<header class="app-header"><img id="appIcon" src="icon-v2-192.png" alt=""><h1>Pay Calculator</h1></header>';

test('the logo is a button named "Back to calendar", in the Tab order, and a tap goes to the app root', () => {
    const $ = page(HEADER);
    wireHeaderLogo();
    const icon = $('appIcon');
    assert.equal(icon.getAttribute('aria-label'), 'Back to calendar');
    assert.equal(icon.getAttribute('role'), 'button');
    assert.equal(icon.getAttribute('tabindex'), '0', 'a keyboard cannot reach the logo');   // linkedom's getter answers -1 for an <img>
    icon.dispatchEvent(new Event('click'));
    assert.equal(win.location.href, './', 'the logo did not go back to the calendar');
});

test('Enter and Space press it, as a button\'s keys do; other keys are left alone', () => {
    const $ = page(HEADER);
    let taps = 0;
    wireHeaderLogo(() => { taps++; });
    const press = (/** @type {string} */ key) => {
        const e = new Event('keydown', { cancelable: true });
        Object.assign(e, { key });
        $('appIcon').dispatchEvent(e);
        return e.defaultPrevented;
    };
    assert.equal(press('Enter'), true);
    assert.equal(press(' '), true, 'Space scrolled the page instead of pressing the logo');
    assert.equal(press('a'), false);
    assert.equal(taps, 2);
    assert.equal(win.location.href, 'start', 'a page\'s own confirm-then-go was passed over');
});

test('wired twice, one tap still goes once', () => {
    const $ = page(HEADER);
    let taps = 0;
    wireHeaderLogo(() => { taps++; });
    wireHeaderLogo(() => { taps++; });
    $('appIcon').dispatchEvent(new Event('click'));
    assert.equal(taps, 1);
});
