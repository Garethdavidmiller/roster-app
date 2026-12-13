// @ts-check
// satin-early.js — CLASSIC (non-module) script for index.html and every card page: puts `satin-early` on <html> BEFORE
// the first paint, on a device that will wear Satin, so the launch splash can be drawn in Satin from its very first
// frame — and, on a card page whose script tag carries `data-satin-wait`, so the page waits behind Satin's loading sheet rather than
// showing today's design until satin-dress-cards.js dresses it (design/satin/shared/overlays.css → THE LOADING SHEET, 10 Dec 2026).
//
// ── WHY IT CANNOT WAIT FOR satin-flag.js ────────────────────────────────────────────────────────────────────
//
// Satin is switched on by calendar-app.js, an ES module, which runs after the whole document is parsed and its module
// graph fetched. The splash (`#splash`, index-panels.css) is up from the first frame and is taken DOWN by that same
// module, so a rule keyed on the body classes satin-dress-calendar.js adds could never reach it: the splash would always be
// today's, and the first thing a Satin phone showed would be the old design (owner, 9 Dec 2026: "the splash and
// loading screens need giving the highly designed cohesive satin design"). A plain, synchronous `<script src>` in the
// head runs before the body is painted; a module, or `defer`, does not.
//
// ── IT MUST GIVE satin-flag.js's ANSWER ─────────────────────────────────────────────────────────────────────
//
// It asks `satinWanted()`'s question in its own words, because a classic script cannot import: is the switch's key
// anything but '0' (SATIN_CALENDAR_KEY)? Satin is on by default since v28.77, off only where the switch turned it off. A disagreement would show a Satin splash
// over today's Calendar, or the reverse, so test/satin-early.test.mjs runs this file against satin-flag.js.
//
// ── IT MUST BE FIRST IN THE HEAD ────────────────────────────────────────────────────────────────────────────
//
// A classic script holds back the page's first paint until it has arrived, and the browser fetches in the order it
// reads. Placed at the end of the head, after Pay's 121 module preloads, it arrived last: on a slow phone the Calendar
// and Pay painted at 16 seconds instead of 6 — for everybody, Satin or not (measured, 10 Dec 2026). So every page
// loads it straight after the CSP <meta>, which must come first because a policy governs only what follows it
// (test/satin-early.test.mjs holds the order).
//
// It only decides how the splash LOOKS: nothing reads the class for what is shown or who may see it. `localStorage`
// throwing (a private Safari tab) is the default, on, as satin-flag.js reads it through ls.js.
// CSP: `script-src 'self'` forbids inline scripts, so this is a same-origin file; it is guarded on `document` so
// loading it in a test without one is a no-op.
(function () {
    'use strict';
    if (typeof document === 'undefined') return;
    // On unless the switch was turned off ('0'), as satin-flag.js reads it; storage that cannot be read is the default, on,
    // there as here (ls.js answers null) — the two must agree, or a Satin splash would cover today's page, or the reverse.
    var on = true;
    try { on = window.localStorage.getItem('myb_satin_calendar') !== '0'; } catch (_e) { /* the default */ }
    try {
        if (on) document.documentElement.classList.add('satin-early');
        // A card page asks to wait behind Satin's loading sheet by marking THIS script (`data-satin-wait="pay"`); the
        // Calendar names itself without waiting (`data-satin-boot="calendar"`), because its own splash covers the
        // load. The mark is on the script, not <html>, so every page's <html> stays `lang="en-GB"` and nothing else
        // (staff-wording-parity.test.mjs).
        var me = document.currentScript;
        var wait = me ? me.getAttribute('data-satin-wait') : null;
        var page = wait || (me ? me.getAttribute('data-satin-boot') : null);
        if (on && wait !== null) document.documentElement.classList.add('satin-wait');
        if (on && page) {
            // …and starts Satin now, rather than after the page's own script and all of Firebase (satin-boot.js says
            // why). Added only here, so a device on today's design never fetches it. Pay's head asks for 121 modules
            // up front, and the browser queued Satin's few behind every one of them: fetched at high priority, they
            // come first. The lists are the starter's graph for each kind of page (its dress included), less what the page
            // preloads already (test/satin-early.test.mjs walks the imports and holds them equal).
            var SATIN_BOOT_GRAPH = ['satin-flag.js', 'ls.js', 'display-mode.js', 'satin-common.js', 'nav-rail.js', 'overlay-panel-scroll.js']
                .concat(page === 'calendar' ? ['satin-dress-calendar.js'] : ['satin-dress-cards.js', 'satin-dress-admin.js',
                    'satin-dress-settings.js', 'satin-dress-links-selector.js', 'satin-dress-newlink.js', 'satin-dress-trains.js',
                    'satin-dress-paycalc.js', 'satin-dress-operations.js', 'satin-dress-link-designer.js']);
            for (var i = 0; i < SATIN_BOOT_GRAPH.length; i++) {
                var pre = document.createElement('link');
                pre.rel = 'modulepreload';
                pre.href = './' + SATIN_BOOT_GRAPH[i];
                pre.setAttribute('fetchpriority', 'high');
                document.head.appendChild(pre);
            }
            var boot = document.createElement('script');
            boot.type = 'module';
            // Each kind of page has its own starter, so neither downloads the other's dress (satin-boot-calendar.js
            // says why the two load theirs differently). Written as two plain assignments: generate-copies.mjs reads
            // `x.src = './y.js'` to cache what this file adds.
            if (page === 'calendar') boot.src = './satin-boot-calendar.js';
            else boot.src = './satin-boot.js';
            boot.setAttribute('fetchpriority', 'high');
            document.head.appendChild(boot);
        }
    } catch (_e) {
        // Never worth an error on a launch screen: the page's own script starts Satin as it always could.
    }
}());
