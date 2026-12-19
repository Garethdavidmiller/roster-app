// @ts-check
// satin-early.js — CLASSIC (non-module) script for every card page: puts `satin-early` on <html> BEFORE the first paint,
// on a device that will wear Satin, and, where the page's script tag carries `data-satin-wait`, makes the page wait behind
// Satin's loading sheet rather than showing it half-dressed until satin-dress-cards.js has started (the loading sheet:
// Satin's shared block, the end of shared-cards.css, 10 Dec 2026), and starts that early.
//
// ── WHY IT CANNOT WAIT FOR satin-flag.js ────────────────────────────────────────────────────────────────────
//
// It began for the Calendar's launch splash, up from the first frame before any module has run (owner, 9 Dec 2026: "the
// splash and loading screens need giving the highly designed cohesive satin design"): a plain, synchronous `<script src>`
// in the head runs before the body is painted; a module, or `defer`, does not. The Calendar no longer loads it: since its
// move to Satin only (docs/SATIN_ONLY_PLAN.md 2.11) the page and its splash are drawn in Satin by their own markup and
// rules, as the guides' have been since 2.7.
//
// ── IT MUST GIVE satin-flag.js's ANSWER ─────────────────────────────────────────────────────────────────────
//
// It asks `satinWanted()`'s question in its own words, because a classic script cannot import: has the browser suite
// asked for the previous design (`window.__E2E_LEGACY_DESIGN`, defined only by e2e/fixtures.js)? On every real device
// the answer is no, so every device wears Satin (SATIN_ONLY_PLAN.md 2.0, 13 December 2026: the switch in Settings is
// gone, and a key it left behind is not read). A disagreement would show a Satin splash over the previous design, or
// the reverse, so test/satin-early.test.mjs runs this file against satin-flag.js.
//
// ── IT MUST BE FIRST IN THE HEAD ────────────────────────────────────────────────────────────────────────────
//
// A classic script holds back the page's first paint until it has arrived, and the browser fetches in the order it
// reads. Placed at the end of the head, after Pay's 121 module preloads, it arrived last: on a slow phone the Calendar
// and Pay painted at 16 seconds instead of 6 — for everybody, Satin or not (measured, 10 Dec 2026). So every page that
// loads it does so straight after the CSP <meta>, which must come first because a policy governs only what follows it
// (test/satin-early.test.mjs holds the order).
//
// It only decides how a page LOOKS while it loads: nothing reads the class for what is shown or who may see it.
// CSP: `script-src 'self'` forbids inline scripts, so this is a same-origin file; it is guarded on `document` so
// loading it in a test without one is a no-op.
(function () {
    'use strict';
    if (typeof document === 'undefined') return;
    // On, unless the browser suite asked for the previous design — as satin-flag.js reads it; the two must agree, or a
    // Satin splash would cover the previous design's page, or the reverse.
    var on = Reflect.get(window, '__E2E_LEGACY_DESIGN') !== true;
    try {
        if (on) document.documentElement.classList.add('satin-early');
        // A card page asks to wait behind Satin's loading sheet by marking THIS script (`data-satin-wait="pay"`). The
        // mark is on the script, not <html>, so every page's <html> stays `lang="en-GB"` and nothing else
        // (staff-wording-parity.test.mjs).
        var me = document.currentScript;
        var wait = me ? me.getAttribute('data-satin-wait') : null;
        if (on && wait !== null) document.documentElement.classList.add('satin-wait');
        if (on && wait) {
            // …and starts Satin now, rather than after the page's own script and all of Firebase (satin-boot.js says
            // why). Added only here, so only a page that waits behind the loading sheet fetches it early. Pay's head asks for 121 modules
            // up front, and the browser queued Satin's few behind every one of them: fetched at high priority, they
            // come first. The list is the starter's graph (its dress included), less what the page preloads already
            // (test/satin-early.test.mjs walks the imports and holds them equal).
            var SATIN_BOOT_GRAPH = ['satin-flag.js', 'satin-common.js', 'windows-emoji.js', 'nav-rail.js', 'overlay-panel-scroll.js', 'satin-dress-cards.js'];
            for (var i = 0; i < SATIN_BOOT_GRAPH.length; i++) {
                var pre = document.createElement('link');
                pre.rel = 'modulepreload';
                pre.href = './' + SATIN_BOOT_GRAPH[i];
                pre.setAttribute('fetchpriority', 'high');
                document.head.appendChild(pre);
            }
            var boot = document.createElement('script');
            boot.type = 'module';
            // Written as a plain assignment: generate-copies.mjs reads `x.src = './y.js'` to cache what this file adds.
            boot.src = './satin-boot.js';
            boot.setAttribute('fetchpriority', 'high');
            document.head.appendChild(boot);
        }
    } catch (_e) {
        // Never worth an error on a launch screen: the page's own script starts Satin as it always could.
    }
}());
