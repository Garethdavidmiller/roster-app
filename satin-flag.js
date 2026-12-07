// @ts-check
/**
 * satin-flag.js — the admin's switch for TESTING the Satin design on the Calendar (owner, 7 Dec 2026: "a toggle in
 * settings that for now only I will see. Turning it off and on just for me. Starting with only the calendar page").
 *
 * Owns: whether this device has the switch on, and who may have it at all.
 *
 * THE SWITCH LIVES ON THE DEVICE, not in the account (owner's choice): one `localStorage` key, read through ls.js, so it
 * needs no Firestore rule, no deploy order and nothing anyone else's device can see. Off is the absence of the key.
 *
 * ONLY THE ADMIN MAY HAVE IT. Settings shows the card to the admin alone, and the Calendar asks the same question before
 * it loads anything, so a key copied onto another device does nothing. The gate is cosmetic, not a security boundary:
 * Satin changes how the Calendar LOOKS, never what it shows or who may see it (CALENDAR_DATA.md is untouched).
 */
import { CONFIG } from './roster-data.js';
import { lsGet, lsSet, lsDel } from './ls.js';

/** The device key. Its value is '1' when the switch is on; off removes it. */
export const SATIN_CALENDAR_KEY = 'myb_satin_calendar';

/**
 * May this person have the switch? The admin alone, for now.
 * @param {string|null|undefined} name the signed-in name
 * @returns {boolean}
 */
export function satinAllowed(name) {
    return !!name && CONFIG.ADMIN_NAMES.includes(name);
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
 * Should the Calendar wear Satin for this person, on this device? Both: the admin, and the switch on.
 * @param {string|null|undefined} name the signed-in name
 * @returns {boolean}
 */
export function satinCalendarWanted(name) {
    return satinAllowed(name) && satinCalendarOn();
}
