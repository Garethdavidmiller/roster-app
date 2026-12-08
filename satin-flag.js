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
 * PHONES ONLY, FOR NOW (owner, 7 Dec 2026: "only apply satin to phones for now"): the design was drawn and measured at a
 * phone's width. A phone is a touch screen whose SHORTER side is 600px or less — the bottom sheets' own line — asked of
 * the SCREEN, not the window, so turning a phone on its side never takes Satin away halfway through a visit, and a
 * tablet (744px and up), a computer or a station PC keeps today's Calendar with the switch on.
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

/** The phone's line: a touch screen whose shorter side is at most this. */
export const PHONE_MAX_SHORT_SIDE = 600;

/**
 * Is this device a phone? A touch screen whose shorter side is at most `PHONE_MAX_SHORT_SIDE`.
 * @param {{ matchMedia?: (q: string) => { matches: boolean }, screen?: { width: number, height: number } }} [win]
 * @returns {boolean}
 */
export function isPhone(win = globalThis) {
    const coarse = !!win.matchMedia?.('(pointer: coarse)').matches;
    const s = win.screen;
    return coarse && !!s && Math.min(s.width, s.height) <= PHONE_MAX_SHORT_SIDE;
}

/**
 * Should a page wear Satin on this device? The switch on, and a phone. The person is not asked: the switch can only be
 * turned on by somebody signed in (Settings), and a page's SIGN-IN screen wears the design too, before anybody is.
 * @param {boolean} [phone] whether this device is a phone (`isPhone()` unless a test says)
 * @returns {boolean}
 */
export function satinWanted(phone = isPhone()) {
    return satinCalendarOn() && phone;
}
