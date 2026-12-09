// @ts-check
// satin-early.js — CLASSIC (non-module) script for index.html: puts `satin-early` on <html> BEFORE the first paint,
// on a device that will wear Satin, so the launch splash can be drawn in Satin from its very first frame.
//
// ── WHY IT CANNOT WAIT FOR satin-flag.js ────────────────────────────────────────────────────────────────────
//
// Satin is switched on by calendar-app.js, an ES module, which runs after the whole document is parsed and its module
// graph fetched. The splash (`#splash`, index-panels.css) is up from the first frame and is taken DOWN by that same
// module, so a rule keyed on the body classes satin-calendar.js adds could never reach it: the splash would always be
// today's, and the first thing a Satin phone showed would be the old design (owner, 9 Dec 2026: "the splash and
// loading screens need giving the highly designed cohesive satin design"). A plain, synchronous `<script src>` in the
// head runs before the body is painted; a module, or `defer`, does not.
//
// ── IT MUST GIVE satin-flag.js's ANSWER ─────────────────────────────────────────────────────────────────────
//
// It asks `satinWanted()`'s question in its own words, because a classic script cannot import: is the switch's key
// '1' (SATIN_CALENDAR_KEY)? On every device since v28.62 — phones only before. A disagreement would show a Satin splash
// over today's Calendar, or the reverse, so test/satin-early.test.mjs runs this file against satin-flag.js.
//
// It only decides how the splash LOOKS: nothing reads the class for what is shown or who may see it. Any failure —
// `localStorage` throwing in a private Safari tab — leaves the class off, which is today's splash.
// CSP: `script-src 'self'` forbids inline scripts, so this is a same-origin file; it is guarded on `document` so
// loading it in a test without one is a no-op.
(function () {
    'use strict';
    if (typeof document === 'undefined') return;
    try {
        var on = window.localStorage.getItem('myb_satin_calendar') === '1';
        if (on) document.documentElement.classList.add('satin-early');
    } catch (_e) {
        // Storage refused: today's splash. Never worth an error on a launch screen.
    }
}());
