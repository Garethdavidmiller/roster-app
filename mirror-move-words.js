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
 * And WHEN the mirror closes (owner, 16 Dec 2026: "close 17 Dec"): usable through the whole of Thursday 17 December
 * 2026, and from local midnight starting Friday 18 December every device there — phones and the installed app too — is
 * sent to "We've moved". mirror-gate.js keeps its own copy of the moment (held equal by mirror-gate.test.mjs); the
 * Calendar's closing notice says it in the reader's day (`mirrorClosingWords`).
 */

/** The main address, where the Pages mirror sends a member (owner, 26 Nov 2026). */
export const MAIN_ADDRESS = Object.freeze({ href: 'https://myb-roster.web.app/', text: 'myb-roster.web.app' });

/** Local midnight starting Friday 18 December 2026 — the first moment the mirror opens the app on no device. */
export const MIRROR_CLOSES = new Date(2026, 11, 18);

/**
 * The closing notice's day-dependent words, for the local day it opens: the title (which names the dialog), when it
 * closes, and the day from which the old address only says the app has moved. Whole days between local midnights, so
 * the hour never changes them. Before the 16th — never offered — it names the date rather than say "tomorrow".
 * @param {number} now  the moment it opens (ms)
 * @returns {{ title: string, closes: string, after: string }}
 */
export function mirrorClosingWords(now) {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const days = Math.round((MIRROR_CLOSES.getTime() - today.getTime()) / 86_400_000);   // 2 on the 16th, 1 on the 17th
    if (days <= 1) return { title: 'This copy of the app closes today', closes: 'at the end of today, Thursday 17 December', after: 'tomorrow' };
    if (days === 2) return { title: 'This copy of the app closes tomorrow', closes: 'tomorrow, Thursday 17 December', after: 'Friday' };
    return { title: 'This copy of the app closes on Thursday 17 December', closes: 'at the end of Thursday 17 December', after: 'Friday 18 December' };
}
