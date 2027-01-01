// @ts-check
// @lane unit
/**
 * nav-panel-markup.test.mjs — what the drawer DRAWS (`injectNavPanel`), read off a real DOM (test/fake-dom.mjs):
 * the pills a member may open with the current page inert, the Latest rows each as its kind, the one Travel row
 * that opens the Travel sheet, the Reference list
 * and its count, the footer only for a member, the bell only where push works, and the member's name and badge.
 * Run: node --experimental-test-module-mocks scripts/run-tests.mjs test/nav-panel-markup.test.mjs   (part of test:unit)
 *
 * WHY THIS EXISTS. nav-panel.test.mjs drives the drawer's WIRING and mostly asks for ids; a mutation audit (Dec
 * 2026) found 91% of nav-panel-markup.js unguarded — a Circular row drawn as a plain link to nowhere, the Newsletter
 * offered with a six-week-old issue, a footer with no name in it, a bell for a device that cannot take a
 * notification, or a member's name pasted into the template (XSS), all with every suite green. The rules are
 * nav-drawer.md's; this holds the markup to them.
 *
 * notif.js, newsletter-recency.js and doc-dates.js are recorders (each reaches Firebase or the page's storage);
 * nav-destinations.js and roster-data.js are the real ones, so a row added there is drawn here.
 */
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { domFrom, installDom } from './fake-dom.mjs';

let pushWorks = true;
mock.module('../notif.js', { namedExports: { notifSupported: () => pushWorks } });
let newsletterRecent = true;
mock.module('../newsletter-recency.js', { namedExports: { newsletterInMenu: () => newsletterRecent } });
/** @type {string[]} */ const dated = [];
mock.module('../doc-dates.js', { namedExports: { docDateLabel: (/** @type {string} */ kind) => { dated.push(kind); return `date-of-${kind}`; } } });

const { injectNavPanel } = await import('../nav-panel-markup.js');
const { NAV_PAGES, NAV_INFORMATION, NAV_GUIDES } = await import('../nav-destinations.js');
const { APP_VERSION } = await import('../app-version.js');
const { avatarInitials, avatarHue } = await import('../roster-data.js');
const { GLOSSARY_TITLE } = await import('../glossary.js');
const { MENU_ROWS } = await import('../nav-places.js');

/** @type {(() => void)|null} */ let restoreDom = null;
/** @type {any} */ let doc;
beforeEach(() => {
    const { document, window } = domFrom('<header id="pageHeader"></header>');
    restoreDom = installDom(document, window);
    doc = document;
    pushWorks = true; newsletterRecent = true; dated.length = 0;
});
afterEach(() => { restoreDom?.(); restoreDom = null; });

const ALL_GATES = { isAdmin: true, canOpenNewlink: true, canOpenSelector: true, isNotOtherStaff: true };
const signOut = () => {};
/** @param {string} sel */
const $ = (sel) => /** @type {any} */ (doc.querySelector(sel));
/** @param {string} sel */
const $$ = (sel) => /** @type {any[]} */ ([...doc.querySelectorAll(sel)]);

test('everything goes into the page body, the overlay and the drawer first and the two lightboxes after', () => {
    injectNavPanel('admin', 'Q. Examplar', signOut, ALL_GATES);
    const ids = [...doc.body.children].map((/** @type {any} */ el) => el.id);
    assert.deepEqual(ids, ['pageHeader', 'navPanelOverlay', 'navPanel', 'navInfoLightbox', 'navNoticesLightbox']);
    assert.equal($('#navPanel').getAttribute('role'), 'dialog');
    // Drawn SHUT (test audit, 22 Dec 2026): until the burger is pressed the drawer is off screen, and without these a
    // screen reader walks its every row on every page.
    assert.deepEqual([$('#navPanel').getAttribute('aria-hidden'), $('#navPanelOverlay').getAttribute('aria-hidden')], ['true', 'true'],
        'the closed drawer is read out with the page');
    assert.match($('#navPanelBrand').getAttribute('aria-label'), new RegExp(`Version ${APP_VERSION.replace('.', '\\.')}`));
    assert.equal($('.nav-panel-version').textContent, `Version ${APP_VERSION}`);
});

// The search shows a row's own words and presses it, so a row renamed here leaves it finding nothing.
test('every row the menu\'s search looks for is one the menu draws', () => {
    injectNavPanel('admin', 'Q. Examplar', signOut, ALL_GATES);
    assert.deepEqual(MENU_ROWS.filter(r => !$(r.press)).map(r => r.press), []);
});

test('every page a member may open is a pill in menu order, and the page they are on is an inert "you are here" pill', () => {
    injectNavPanel('paycalc', 'Q. Examplar', signOut, ALL_GATES);
    const pills = $$('.nav-panel-pills > li > *');
    assert.deepEqual(pills.map(p => [...p.children].map(c => c.textContent).join(' ')), NAV_PAGES.map(p => p.label));
    assert.ok(pills.every(p => p.children[0].getAttribute('aria-hidden') === 'true'), 'a screen reader spells out the emoji before the page\'s name');
    const here = pills[NAV_PAGES.findIndex(p => p.id === 'paycalc')];
    assert.equal(here.tagName, 'SPAN', 'the current page was drawn as a link to itself');
    assert.equal(here.getAttribute('aria-current'), 'page');
    assert.ok(here.classList.contains('nav-panel-pill--current'));
    assert.ok(here.classList.contains('nav-panel-pill--pay'), 'the current pill lost its page colour');
    for (const [i, p] of NAV_PAGES.entries()) {
        if (p.id === 'paycalc') continue;
        assert.equal(pills[i].tagName, 'A', p.id);
        assert.equal(pills[i].getAttribute('href'), p.url, p.id);
        assert.ok(pills[i].classList.contains(p.colorClass), p.id);
        assert.equal(pills[i].hasAttribute('aria-current'), false, p.id);
    }
});

test('a pill behind a gate the member has not got is not drawn at all', () => {
    injectNavPanel('calendar', 'Q. Examplar', signOut, { isNotOtherStaff: true });
    const hrefs = $$('.nav-panel-pills a').map(a => a.getAttribute('href'));
    // The gated pages are read from the data, not typed here: a page renamed, or a fifth gated one added, is asked about.
    const gated = NAV_PAGES.filter(p => p.adminOnly || p.newlinkAudienceOnly || p.selectorAudienceOnly).map(p => p.url);
    assert.deepEqual(gated, ['./operations.html', './newlink.html', './links-selector.html'], 'premise: the three gated pages');
    for (const url of gated) {
        assert.ok(!hrefs.includes(url), `${url} was offered to a member who may not open it`);
    }
    assert.ok(hrefs.includes('./admin.html'));
});

test('Latest: the Huddle is a link to its viewer, the Circular and the Newsletter are buttons — each dated, each with its words for when there is none', () => {
    injectNavPanel('calendar', 'Q. Examplar', signOut, ALL_GATES);
    const rows = $$('.nav-panel-section:not(#navTravelSites) .nav-panel-links:not(.nav-panel-guides-list) > li > *');
    assert.equal(rows.length, NAV_INFORMATION.length);
    const [huddle, circular, newsletter] = NAV_INFORMATION;
    const h = $('.nav-panel-link--huddle');
    assert.equal(h.tagName, 'A');
    assert.equal(h.getAttribute('href'), huddle.url);
    assert.equal(h.getAttribute('data-info-body'), huddle.body);
    assert.equal(h.getAttribute('data-info-title'), huddle.label);
    const c = $('.nav-panel-link--circular');
    assert.equal(c.tagName, 'BUTTON', 'the Circular row was drawn as a link');
    assert.equal(c.getAttribute('data-info-body'), circular.body);
    assert.equal(c.getAttribute('data-info-icon'), circular.icon);
    const n = $('.nav-panel-link--newsletter');
    assert.equal(n.tagName, 'BUTTON');
    assert.equal(n.getAttribute('data-info-title'), newsletter.label);
    for (const [el, kind] of [[h, 'huddle'], [c, 'circular'], [n, 'newsletter']]) {
        assert.equal(el.getAttribute('data-info-page'), 'doc', `${kind}: its answer would not wear a document's tile`);
        const date = el.querySelector('.nav-link-sub');
        assert.equal(date?.getAttribute('data-doc-date'), kind, `${kind}: the date line is not marked for the drawer to refresh`);
        assert.equal(date?.textContent, `date-of-${kind}`);
        assert.equal(el.querySelector('.nav-link-title').textContent, { huddle, circular, newsletter }[kind].label);
    }
    assert.deepEqual(dated, ['huddle', 'circular', 'newsletter']);
});

test('Travel: under Latest, ONE row that opens the Travel sheet, naming the first sites and counting the rest', () => {
    // Drawn for an Other Staff login too: the sites are for anyone at the station, and nothing gates them.
    injectNavPanel('calendar', 'Q. Examplar', signOut, { ...ALL_GATES, isNotOtherStaff: false, isAdmin: false });
    const sections = $$('#navPanel .nav-panel-section');
    const at = sections.findIndex(s => s.id === 'navTravelSites');
    assert.ok(at > 0, 'no Travel section in the drawer');
    assert.equal(sections[at - 1].querySelector('.nav-panel-section-heading')?.textContent, 'Latest', 'Travel is not directly under Latest');
    assert.equal($('#navTravelSites .nav-panel-section-heading').textContent, 'Travel');
    const rows = $$('#navTravelSites .nav-panel-links > li > *');
    assert.equal(rows.length, 1, 'the sites are listed in the sheet, not again in the drawer');
    const row = rows[0];
    assert.equal(row.tagName, 'BUTTON', 'the row opens a sheet over this page, so it is a button, not a link');
    assert.equal(row.getAttribute('data-opens-over'), 'travel', 'misses the mark the drawer\'s tap handler reads');
    assert.equal(row.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(row.querySelector('.nav-link-title').textContent, 'Live Trains & Tube');
    assert.equal(row.querySelector('.nav-link-sub').textContent, 'Departures, delays, routes');
    assert.doesNotMatch(row.textContent, /↗/, 'no ↗: the row itself does not leave the app');
    assert.equal($$('#navPanel a[target="_blank"]').length, 0, 'no website is linked from the drawer itself');
});

test('the Newsletter\'s row is drawn hidden while its latest issue is too old to offer', () => {
    newsletterRecent = false;
    injectNavPanel('calendar', 'Q. Examplar', signOut, ALL_GATES);
    assert.equal($('.nav-panel-link--newsletter').parentNode.hasAttribute('hidden'), true, 'a six-week-old issue was offered as the latest');
    assert.equal($('.nav-panel-link--circular').parentNode.hasAttribute('hidden'), false);
    newsletterRecent = true;
    restoreDom?.();
    const { document, window } = domFrom('');
    restoreDom = installDom(document, window);
    doc = document;
    injectNavPanel('calendar', 'Q. Examplar', signOut, ALL_GATES);
    assert.equal($('.nav-panel-link--newsletter').parentNode.hasAttribute('hidden'), false, 'a recent issue was hidden');
});

test('Reference: every guide with its line, counted for when it is folded — the guides plus the Glossary and App Notices', () => {
    injectNavPanel('calendar', 'Q. Examplar', signOut, ALL_GATES);
    const links = $$('#navGuidesList .nav-panel-link--guide');
    assert.deepEqual(links.map(a => a.getAttribute('href')), NAV_GUIDES.map(g => g.url));
    assert.deepEqual(links.map(a => a.getAttribute('data-open-id')), NAV_GUIDES.map(g => g.openId), 'a guide opened would be counted under nothing');
    assert.deepEqual(links.map(a => ['.nav-link-title', '.nav-link-sub'].map(c => a.querySelector(c).textContent)), NAV_GUIDES.map(g => [g.label, g.sub]));
    const rows = $$('#navGuidesList > li');
    assert.equal(rows.length, NAV_GUIDES.length + 2);
    assert.equal($('.nav-panel-guides-count').textContent, String(NAV_GUIDES.length + 2), 'the folded Reference states a stale count');
    assert.equal($('#navGuidesList .nav-panel-link--glossary .nav-link-title').textContent, GLOSSARY_TITLE,
        'the Glossary row names the panel it opens, so a reader knows where they have arrived');
    assert.ok(rows.at(-1).querySelector('.nav-panel-link--notices'), 'App Notices is not the last row');
    assert.equal($('#navGuidesToggle').getAttribute('aria-expanded'), 'true', 'Reference starts folded away');
    assert.equal($('#navGuidesToggle').getAttribute('aria-controls'), 'navGuidesList');
});

test('the search is the first thing under the menu\'s head, for everybody, and is not in the Reference it once folded with', () => {
    for (const who of ['Q. Examplar', null]) {
        injectNavPanel('calendar', who, signOut, ALL_GATES);
        const zone = $('#navGuideSearchZone');
        assert.equal($('.nav-panel-body').firstElementChild, zone, `${who ?? 'signed out'}: something stands above the search`);
        assert.equal(zone.getAttribute('role'), 'search');
        assert.equal(zone.closest('.nav-panel-section'), null);
        assert.equal($('#navGuideSearchInput').getAttribute('aria-label'), 'Search the app and its guides');
    }
});

test('a member\'s footer: their name and initials badge on its colour, the bell where push works, and Sign out', () => {
    injectNavPanel('calendar', 'Q. Examplar', signOut, ALL_GATES);
    assert.equal($('#navPanelMember').textContent, 'Q. Examplar');
    const badge = $('#navPanelAvatar');
    assert.equal(badge.textContent, avatarInitials('Q. Examplar'));
    assert.ok(String(badge.getAttribute('style')).includes(avatarHue('Q. Examplar')), 'the badge lost its per-name colour');
    assert.ok($('#navNotifBell'), 'the bell is missing on a device that takes notifications');
    assert.equal($('#navSignOutBtn').textContent, 'Sign out');
});

test('no bell where the device cannot take a notification', () => {
    pushWorks = false;
    injectNavPanel('calendar', 'Q. Examplar', signOut, ALL_GATES);
    assert.equal($('#navNotifBell'), null);
    assert.ok($('#navSignOutBtn'), 'the footer went with the bell');
});

test('signed out: no footer at all — no name, no bell, no Sign out', () => {
    injectNavPanel('calendar', null, null, {});
    assert.equal($('.nav-panel-footer'), null);
    assert.equal($('#navNotifBell'), null, 'a bell was offered whose subscription the rules would deny');
    assert.equal($('#navSignOutBtn'), null);
});

test('a footer with nobody to name drops the badge rather than drawing an empty circle', () => {
    injectNavPanel('calendar', '', signOut, ALL_GATES);
    assert.equal($('#navPanelAvatar'), null);
    assert.equal($('#navPanelMember').textContent, '');
});

test('the member\'s name is text, never markup', () => {
    const name = '<img src=x onerror="alert(1)">';
    injectNavPanel('calendar', name, signOut, ALL_GATES);
    assert.equal($('#navPanelMember').textContent, name);
    assert.equal($('#navPanelMember img'), null, 'a name was parsed as HTML');
});
