// @ts-check
/**
 * satin-flag.js — whether a page wears the Satin design: every app page, the menu and pop-ups they share, the sign-in
 * screens and the guides. Staff never meet the word "Satin". (The app's own emoji on Windows, which lived here, are
 * windows-emoji.js's since 16 Dec 2026: the first step of Part 3, so this file can go without taking the guides with it.)
 *
 * Owns: the one answer every page asks before it dresses itself, and the test-only way to the previous design.
 *
 * EVERY DEVICE, ALWAYS (owner, 13 December 2026: "The new design is reliable", and Part 2.0 of docs/SATIN_ONLY_PLAN.md).
 * It began as a trial switch in Settings (7 Dec), was on by default from v28.77 with the switch kept so the previous
 * design could be had back, and the switch is now gone. A device that had turned it off still holds the key
 * `myb_satin_calendar` = '0'; nothing reads it, and nothing deletes it either, so reverting this release gives that
 * device its own choice back (SATIN_ONLY_PLAN.md → the settling window). Satin changes how a page LOOKS, never what it
 * shows or who may see it (CALENDAR_DATA.md is untouched).
 *
 * THE PREVIOUS DESIGN IS STILL IN THE CODE, under Satin, until each page's own move takes it out, and most of the
 * browser suite was written for it. So the suite alone can still ask for it: e2e/fixtures.js defines
 * `window.__E2E_LEGACY_DESIGN` (true unless the test asked for Satin), and only that can turn Satin off. It is a global
 * of its own, not a field of `window.__E2E`, because 82 tests replace that object outright and would wipe the flag.
 * satin-early.js asks the same question in its own words (test/satin-early.test.mjs holds the two equal). It goes in
 * Part 3, with this file.
 */

/**
 * Has the browser suite asked for the previous design? Never true on a real device: only e2e/fixtures.js defines it.
 * @returns {boolean}
 */
export function legacyForTests() {
    return Reflect.get(globalThis, '__E2E_LEGACY_DESIGN') === true;
}

/**
 * Should a page wear Satin? Yes, on every device, signed in or at the sign-in screen; no only where the browser suite
 * asked for the previous design.
 * @returns {boolean}
 */
export function satinWanted() {
    return !legacyForTests();
}

/**
 * Run a starter once the document is parsed (satin-boot.js, added by satin-early.js before the body exists), and NOT on a page that is being left before it had a body: on a computer at the Pages
 * mirror, mirror-gate.js sends the page to moved.html straight after satin-early.js has added the starter, and the
 * abandoned document still reports a change of state, with no body to dress. Dressing it threw, a console error on
 * every such visit (the live check, 11 Dec 2026). Nothing is lost by skipping it: the page is going, and on any page
 * that stays the app's own call still starts Satin. A starter that throws is reported and left to that call.
 * @param {Pick<Document, 'readyState' | 'body' | 'addEventListener'>} doc
 * @param {() => void} start
 */
export function startWhenParsed(doc, start) {
    const run = () => {
        if (!doc.body) return;
        try { start(); } catch (err) { console.error('[satin] could not start early:', err); }
    };
    if (doc.readyState === 'loading') doc.addEventListener('readystatechange', run, { once: true });
    else run();
}
