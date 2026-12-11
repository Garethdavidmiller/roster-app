// @ts-check
/**
 * mirror-move-words.js — where the app lives now: the main address the GitHub Pages mirror sends a member to.
 *
 * All that is left of the mirror's desktop line ("This is the app’s older address, which will close"), retired on
 * 11 Dec 2026 when a computer at the mirror stopped opening the app at all (mirror-gate.js → moved.html; owner). A
 * phone there still opens the app, and the Settings card's notifications line still names this address
 * (notif-card-core.js re-exports it).
 *
 * Declared HERE, in a module with NO imports, because every sign-in page loads notif-card-core.js's words without
 * the rest of it: declared there it brought the Settings card's words onto every page. mirror-gate.js, a classic
 * script that cannot import, keeps a copy that mirror-gate.test.mjs holds equal to this one.
 */

/** The main address, where the Pages mirror sends a member (owner, 26 Nov 2026). */
export const MAIN_ADDRESS = Object.freeze({ href: 'https://myb-roster.web.app/', text: 'myb-roster.web.app' });
