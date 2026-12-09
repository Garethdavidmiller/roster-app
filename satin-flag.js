// @ts-check
/**
 * satin-flag.js — the switch for TRYING the Satin design: on the Calendar first, then on every page that was designed
 * (owner, 7 Dec 2026: "make the rest of the currently designed work live") — Admin, Settings, the Links Selector, the
 * menu and pop-ups every page shares, the sign-in screens and the guides. First the admin's alone (owner, 7 Dec 2026: "a
 * toggle in settings that for now only I will see"), then everybody's (owner, 7 Dec 2026: "put the satin switch button
 * in settings for everyone"). Staff never meet the word "Satin": the card calls it the new design.
 *
 * Owns: whether this device has the switch on, and who may have it at all.
 *
 * THE SWITCH LIVES ON THE DEVICE, not in the account (owner's choice): one `localStorage` key, read through ls.js, so it
 * needs no Firestore rule, no deploy order and nothing anyone else's device can see. Off is the absence of the key.
 *
 * ANYBODY SIGNED IN MAY HAVE IT, each for their own device: Settings shows the card to every signed-in member, and the
 * Calendar asks the same question before it loads anything. It is not a security boundary: Satin changes how the
 * Calendar LOOKS, never what it shows or who may see it (CALENDAR_DATA.md is untouched).
 *
 * EVERY DEVICE (owner, 9 Dec 2026: "create the app for larger screen sizes"): first phones only — the design was drawn
 * and measured at a phone's width (owner, 7 Dec 2026: "only apply satin to phones for now") — and now a tablet and a
 * computer too, with a layout of their own from 600px (livery-desk-satin.css: the room, the menu as a rail, the dock).
 */
import { lsGet, lsSet, lsDel } from './ls.js';

/** The device key. Its value is '1' when the switch is on; off removes it. */
export const SATIN_CALENDAR_KEY = 'myb_satin_calendar';

/**
 * May this person have the switch? Anybody signed in (the Calendar opens to nobody else).
 * @param {string|null|undefined} name the signed-in name
 * @returns {boolean}
 */
export function satinAllowed(name) {
    return !!name;
}

/** Is the switch on, on this device? @returns {boolean} */
export function satinCalendarOn() {
    return lsGet(SATIN_CALENDAR_KEY) === '1';
}

/** Turn the switch on or off on this device. @param {boolean} on */
export function setSatinCalendar(on) {
    if (on) lsSet(SATIN_CALENDAR_KEY, '1');
    else lsDel(SATIN_CALENDAR_KEY);
}

/**
 * Should a page wear Satin on this device? The switch on. The person is not asked: the switch can only be turned on by
 * somebody signed in (Settings), and a page's SIGN-IN screen wears the design too, before anybody is.
 * @returns {boolean}
 */
export function satinWanted() {
    return satinCalendarOn();
}

/**
 * Is this a Windows computer? Its own emoji (Segoe UI Emoji) are flat outlines beside the rounded, shaded ones every
 * phone draws, so the new design brings its own set there (livery-emoji-satin.css). Asked of the browser's own platform
 * where it says one, else of its user-agent string — both name Windows plainly; nothing else does.
 * @param {{ userAgent?: string, userAgentData?: { platform?: string } }} [nav]
 * @returns {boolean}
 */
export function isWindows(nav = globalThis.navigator) {
    const platform = nav?.userAgentData?.platform;
    return platform ? platform === 'Windows' : /Windows/.test(nav?.userAgent ?? '');
}

/**
 * Draw the app's emoji in Noto Color Emoji on Windows (owner, 9 Dec 2026: "on Windows the default looks very poor").
 * The class puts the family in front of the system's; the font files download only for an emoji a page draws.
 * @param {Document} [doc]
 * @param {Parameters<typeof isWindows>[0]} [nav]
 */
export function emojiOnWindows(doc = document, nav = globalThis.navigator) {
    if (isWindows(nav)) doc.documentElement.classList.add('sp-win');
}
