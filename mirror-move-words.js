// @ts-check
/**
 * mirror-move-words.js — where the app lives now: the main address the GitHub Pages mirror sends a member to.
 *
 * All that is left of the mirror's desktop line ("This is the app’s older address, which will close"), retired on
 * 11 Dec 2026 when a computer at the mirror stopped opening the app at all (mirror-gate.js → moved.html; owner). Since
 * 18 Dec 2026 no device there opens the app but for the Pay Calculator's way through, whose drawer bell still names
 * this address (`MIRROR_OFF_LINE`, notif-card-core.js).
 *
 * Declared HERE, in a module with NO imports, because every sign-in page loads notif-card-core.js's words without
 * the rest of it: declared there it brought the Settings card's words onto every page. mirror-gate.js, a classic
 * script that cannot import, keeps a copy that mirror-gate.test.mjs holds equal to this one.
 *
 * The mirror closed for every device after Thursday 17 December 2026 (owner, 16 Dec 2026: "close 17 Dec"). Its date,
 * `MIRROR_CLOSES`, went at v29.75 with the gate's date test, as the Calendar's closing notice had gone before it.
 */

/** The main address, where the Pages mirror sends a member (owner, 26 Nov 2026). */
export const MAIN_ADDRESS = Object.freeze({ href: 'https://myb-roster.web.app/', text: 'myb-roster.web.app' });

