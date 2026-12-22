// @ts-check
// @lane unit
/**
 * link-designer-paused.test.mjs — link-designer.html while the Link Designer is switched off (link-designer-paused.js),
 * driven through its REAL ENTRY: the page's own boot module, link-designer-boot.js, which reads the switch and calls
 * `startPaused`, which runs the real shared start-up (page-start.js) with the real page policy (auth-policy.js) and
 * draws the card into the page's own markup (link-designer.html, parsed by test/fake-dom.mjs).
 * Run with: node --test --experimental-test-module-mocks test/link-designer-paused.test.mjs
 *
 * The paused card is the one Link Designer surface staff can reach, so what it must never stop doing is held here, on
 * every run, and in a real browser by e2e/paused-link-designer.spec.js (every pull request and every Hosting deploy):
 * the workspace is never imported, nobody is asked to sign in, the card replaces the page, the drawer stays so a
 * visitor can leave, and nothing offers the paused workspace. The session, the drawer, About and the reporters are
 * recording stand-ins, because what is asserted is what this page HANDS them.
 */

import { test, describe, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { domFrom, installDom } from './fake-dom.mjs';

/** Everything the page did, in order. @type {string[]} */
let log = [];
/** @type {{ name: string }|null} */ let session = null;
/** What the drawer was handed. @type {any} */ let nav = null;
/** What About was handed. @type {any} */ let about = null;
const sessionReady = { then(/** @type {Function} */ cb) { cb(true); return this; } };
/** A stand-in for About's label, so the test can see the page hands over the orientation module's own. */
const LABEL = 'the-links-app-label';

mock.module('../session.js', { namedExports: {
    getSession: () => session,
    sessionReady,
    reconcileExpiredIdentity: () => { log.push('reconcile'); return Promise.resolve(); },
    ensureNamedSession: (/** @type {string} */ n) => { log.push(`ensure:${n}`); return Promise.resolve(true); },
    resolveSession: (/** @type {any} */ v) => log.push(v === false ? 'resolve:false' : 'resolve'),
} });
mock.module('../page-session.js', { namedExports: {
    reloadIfRestoredForSomeoneElse: () => log.push('backGuard'),
    rebaseRestoreGuard: () => log.push('rebase'),
    guardNamedSession: () => log.push('guard'),
    signOutAndLeave: (/** @type {any} */ o) => log.push(`signOut:${o?.to}`),
} });
mock.module('../login-overlay.js', { namedExports: {
    initLoginOverlay: () => log.push('signInCard'),
    dismissLoginOverlay: () => log.push('dismiss'),
} });
mock.module('../password-force.js', { namedExports: { initPasswordForce: () => { log.push('pwForce'); return Promise.resolve(false); } } });
mock.module('../error-reporter.js', { namedExports: { initErrorReporter: () => log.push('errorReporter') } });
mock.module('../usage-reporter.js', { namedExports: { recordUsage: () => log.push('usage') } });
mock.module('../perf-reporter.js', { namedExports: {
    recordPageLatency: () => log.push('latency'), markPageDrawn: () => {}, markPageReady: () => log.push('ready'),
} });
mock.module('../nav-panel.js', { namedExports: { initNavPanel: (/** @type {any} */ o) => { nav = o; log.push('drawer'); } } });
mock.module('../about-lightbox.js', { namedExports: {
    initAboutLightbox: (/** @type {any} */ o) => { about = o; log.push('about'); return { open: () => log.push('aboutOpen') }; },
    wireHeaderLogo: () => log.push('logo'),
} });
mock.module('../link-designer-orientation.js', { namedExports: { LINKS_APP_LABEL: LABEL } });
mock.module('../sw-register.js', { namedExports: { registerServiceWorker: () => log.push('serviceWorker') } });
mock.module('../satin-dress-cards.js', { namedExports: { startSatinPage: (/** @type {string} */ p) => log.push(`satin:${p}`) } });
// The workspace. Imported, it would say so: the paused page must never reach it.
mock.module('../link-designer-app.js', { namedExports: { init: () => log.push('WORKSPACE') } });

// The switch, through the seam the signed-in lane uses (auth-policy.js → `linkDesignerEnabled`): OFF, whatever
// CONFIG says on the day this runs, so the paused page stays tested once the workspace is switched back on.
/** @type {any} */ (globalThis).__E2E = { linkDesignerEnabled: false };

const PAGE = readFileSync(new URL('../link-designer.html', import.meta.url), 'utf8');
const BODY = /<body[^>]*>([\s\S]*)<\/body>/.exec(PAGE)?.[1] ?? '';

const { PAUSED } = await import('../link-designer-paused.js');

/** A page load: the page's own markup, then its boot module, run once (a fresh copy each load), settled. */
async function load(/** @type {string} */ as) {
    const { document, window } = domFrom(BODY);
    const restore = installDom(document, window);
    try {
        await import(`../link-designer-boot.js?load=${as}-${Math.random()}`);
        // The page's dynamic imports land: Satin's always, which the paused start asks for AFTER the boot would have asked
        // for the workspace — so once Satin has started, a workspace import would have landed too.
        for (let i = 0; i < 200 && !log.includes('satin:links'); i++) await new Promise(resolve => setTimeout(resolve, 5));
        await new Promise(resolve => setTimeout(resolve, 5));
        return document;
    } finally { restore(); }
}

beforeEach(() => { log = []; session = null; nav = null; about = null; });

describe('the paused Link Designer, from its boot module', () => {
    test('premise: the page markup was read, with the workspace and About\'s "How it works" row in it', () => {
        const { document } = domFrom(BODY);
        assert.ok(document.getElementById('linksGridCard'), 'link-designer.html has no #linksGridCard to replace');
        assert.ok(document.getElementById('linksHowBtn'), 'link-designer.html has no #linksHowBtn to hide');
    });

    test('signed in: the card replaces the workspace, which is never imported, and nobody is asked to sign in', async () => {
        session = { name: 'G. Miller' };
        const doc = await load('in');
        assert.ok(!log.includes('WORKSPACE'), 'the paused page imported the workspace');
        assert.ok(!log.includes('signInCard'), 'the paused page asked a signed-in member to sign in');
        assert.equal(log[0], 'backGuard', 'the Back guard comes before anything else on the page');
        for (const step of ['serviceWorker', 'reconcile', 'satin:links', 'resolve:false', 'drawer', 'ready']) {
            assert.ok(log.includes(step), `${step} never happened: ${log.join(', ')}`);
        }
        assert.ok(!log.includes('ensure:G. Miller'), 'a refusal establishes no session for the page');
        const main = /** @type {HTMLElement} */ (doc.querySelector('main'));
        assert.deepEqual([...main.children].map(c => c.getAttribute('class')?.split(' ')[0]), ['sp-door-head', 'card'], 'the head and the card are the page — nothing of the workspace is left under them');
        assert.equal(main.querySelector('.sp-door-title')?.textContent, 'Link Designer', 'it opens on its name, as every page does');
        const card = /** @type {HTMLElement} */ (main.querySelector('#linksPausedCard'));
        assert.match(card.querySelector('strong')?.textContent ?? '', /The Link Designer is paused/);
        assert.match(card.textContent ?? '', /nothing has been deleted/);
        assert.equal(card.querySelector('a.role-card-back')?.getAttribute('href'), './', 'its way back is the Calendar');
        assert.equal(doc.getElementById('linksGridCard'), null);
        assert.equal(/** @type {HTMLElement} */ (doc.getElementById('linksHowBtn')).hidden, true,
            'About offered "How the Link Designer works" for a workspace nobody can use');
        assert.ok(doc.body.classList.contains('auth-ready'), 'the page stayed behind its loading state');
        assert.ok(doc.body.hasAttribute('data-links-paused'));
    });

    test('signed in: the drawer is the member\'s, offers no Link Designer, and its logo opens About', async () => {
        session = { name: 'G. Miller' };
        await load('drawer');
        assert.equal(nav.currentPage, 'links');
        assert.equal(nav.memberName, 'G. Miller');
        assert.equal(nav.isLinksDesigner, false, 'the drawer offered the paused workspace');
        assert.equal(typeof nav.onSignOut, 'function', 'a member\'s drawer has its sign-out');
        nav.onSignOut();
        assert.ok(log.includes('signOut:./'), 'sign-out leaves for the Calendar');
        nav.onLogoClick();
        assert.ok(log.includes('aboutOpen'), 'the drawer\'s logo did not open About');
        assert.equal(about.appLabel, LABEL, 'About is not labelled as the Link Designer');
        assert.equal(about.getUserName(), 'G. Miller');
    });

    test('signed out: the same card, a drawer with no sign-out, and still nobody asked to sign in', async () => {
        const doc = await load('out');
        assert.ok(!log.includes('WORKSPACE'));
        assert.ok(!log.includes('signInCard'), 'the paused page asked a visitor to sign in to a page nobody can use');
        assert.ok(doc.getElementById('linksPausedCard'), 'signed out, the card was not drawn');
        assert.equal(nav.memberName, null);
        assert.equal(nav.onSignOut, null, 'signed out, the drawer offered a sign-out');
        assert.equal(about.getUserName(), null);
    });

    test('the paused answer is a refusal, and nothing can change it', () => {
        assert.equal(PAUSED.decision, 'forbidden');
        assert.ok(Object.isFrozen(PAUSED));
    });
});
