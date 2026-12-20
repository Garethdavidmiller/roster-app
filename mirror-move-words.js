// @ts-check
/**
 * mirror-move-words.js — where the app lives now: the main address the GitHub Pages mirror sends a member to.
 *
 * No device at the mirror opens the app (mirror-gate.js → moved.html; owner decision) but for the Pay Calculator's
 * way through, whose drawer bell still names this address (`MIRROR_OFF_LINE`, notif-card-core.js).
 *
 * Declared HERE, in a module with NO imports, because every sign-in page loads notif-card-core.js's words without
 * the rest of it: declared there it brought the Settings card's words onto every page. mirror-gate.js, a classic
 * script that cannot import, keeps a copy that mirror-gate.test.mjs holds equal to this one.
 */

/** The main address, where the Pages mirror sends a member (owner decision). */
export const MAIN_ADDRESS = Object.freeze({ href: 'https://myb-roster.web.app/', text: 'myb-roster.web.app' });

