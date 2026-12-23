// @ts-check
/**
 * newlink-proposals.js — the three SHORTLISTED designs for the new CEA link, and the few words for reading one: the day names,
 * the number of lines, what a cover week is, and whether a shift is early or late.
 *
 * Balanced V6 is the new link; Level Crossing and Middle Ground are what it was chosen from. New CEA Link and the Links
 * Selector draw all three, and **the new link goes into the roster from here** (OPERATIONS_REFERENCE.md → "When the new link
 * starts"), so a cell changed by hand here is a wrong shift on somebody's calendar.
 *
 * **A COPY, CELL FOR CELL**, of each design's `.json` in `docs/links-26/30-days-off/` (Balanced V6's in `balanced/`).
 * `ref` is the design's code and its grid's fingerprint, as printed on its sheet. newlink-proposals.test.mjs works the
 * fingerprint out again, so a slip of one cell fails. Links are designed, checked and compared in a repository of their own,
 * `Linksdesigner`; the page this app had for it was removed (DECISIONS.md → "The Link Designer page removed").
 *
 * **The name kept, and the name shown.** The printed names end " — Dec 2026", but the link starts in January 2027 (owner
 * decision, newlink-config.js → STARTS), so the date would read as when it begins. The name is KEPT as printed, because the
 * pack's files say it, and SHOWN without the date, through `proposalDisplayName`, wherever a proposal is named.
 *
 * No recommendation (owner decision): the three are A to Z, and both pages sort them themselves (`proposalsAtoZ`).
 * Pure, with no imports, so it loads anywhere.
 */

export const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** Each day as a reader names it, short ('Mon') and whole ('Monday'). */
export const DAY_SHORT = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
    sun: 'Sun', mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat' }));
export const DAY_LONG = /** @type {Readonly<Record<string, string>>} */ (Object.freeze({
    sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' }));

/** How many lines the new link has, declared once: never write the number down in a page's words. */
export const ROTATING_LINES = 26;

/**
 * A COVER WEEK: spare on every contracted day, Monday to Saturday. The Sunday is not asked, because it may be spare, rest or a
 * timed duty worked as overtime; asking for all seven read such a week as a working one.
 * @param {Record<string, any>|null|undefined} row @returns {boolean}
 */
export function isCoverWeek(row) {
    return !!row && DAYS.every(d => d === 'sun' || row[d] === 'SPARE');
}

/** A shift's start in minutes since midnight, or null for anything that is not a pair of real times (RD, SPARE, a malformed cell).
 *  @param {unknown} shift @returns {number | null} */
export function startMinutes(shift) {
    const m = typeof shift === 'string' ? shift.match(/^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]):([0-5]\d)$/) : null;
    return m ? +m[1] * 60 + +m[2] : null;
}

/**
 * A shift's kind. A cell that is neither rest, cover nor a readable time is 'night', which no CEA works: a visible flag, where
 * 'rd' would hide it.
 * @param {string} shift @returns {'rd'|'spare'|'early'|'late'|'night'}
 */
export function classifyShift(shift) {
    if (!shift || shift === 'RD' || shift === 'OFF') return 'rd';
    if (shift === 'SPARE') return 'spare';
    const start = startMinutes(shift), h = start === null ? 0 : Math.floor(start / 60);
    return h >= 4 && h < 11 ? 'early' : h >= 11 && h < 21 ? 'late' : 'night';
}

/** @typedef {{ id: string, code: string, name: string, ref: string, patterns: Record<string, Record<string, string>> }} Proposal */

/** Rows of [sun, mon, tue, wed, thu, fri, sat] → `{ "1": { sun, … }, … }`. @param {string[][]} rows */
function grid(rows) {
    /** @type {Record<string, Record<string, string>>} */ const p = {};
    rows.forEach((r, i) => { p[String(i + 1)] = Object.fromEntries(DAYS.map((d, j) => [d, r[j]])); });
    return p;
}

/** @type {ReadonlyArray<Readonly<Proposal>>} */
export const PROPOSALS = Object.freeze([
    Object.freeze({
        id: 'proposal:MB-26-V6', code: 'MB-26-V6',
        name: "Balanced V6 — Dec 2026", ref: "MB-26-V6 · 1818a1c2",
        patterns: grid([
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["RD", "15:45-23:55", "RD", "15:45-23:55", "15:45-23:55", "RD", "RD"],
            ["RD", "RD", "06:20-14:20", "RD", "07:30-16:00", "07:30-16:00", "08:00-16:30"],
            ["07:15-15:45", "07:30-16:00", "RD", "06:20-14:20", "06:20-14:20", "RD", "RD"],
            ["RD", "RD", "15:45-23:55", "15:45-23:55", "RD", "14:00-22:30", "14:30-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD", "RD"],
            ["RD", "12:00-20:30", "12:00-20:30", "12:00-20:30", "RD", "RD", "06:20-15:00"],
            ["07:15-15:45", "06:20-13:35", "RD", "06:20-13:45", "06:20-14:20", "06:20-13:35", "06:20-14:50"],
            ["RD", "RD", "13:30-22:00", "14:00-22:30", "14:00-22:30", "15:45-23:55", "15:00-23:55"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["RD", "06:20-14:20", "07:30-16:00", "07:30-16:00", "07:30-16:00", "06:20-14:20", "RD"],
            ["RD", "07:30-16:00", "07:30-16:00", "07:30-16:00", "RD", "RD", "06:20-14:50"],
            ["07:15-15:45", "06:20-13:45", "RD", "RD", "12:00-20:30", "14:00-22:30", "14:30-22:30"],
            ["14:30-22:30", "13:30-22:00", "RD", "13:30-22:00", "13:30-22:00", "13:30-22:00", "15:00-23:55"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "15:45-23:55", "15:45-23:55", "RD", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "RD", "RD", "06:20-13:45", "06:20-14:50"],
            ["RD", "RD", "13:30-22:00", "13:30-22:00", "13:30-22:00", "13:30-22:00", "14:00-22:30"],
            ["RD", "RD", "06:20-13:35", "07:30-16:00", "07:30-16:00", "07:30-16:00", "06:20-14:50"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:45", "07:30-16:00", "07:30-16:00", "RD", "RD", "07:30-16:00", "08:00-16:30"],
            ["09:00-18:00", "RD", "06:20-13:45", "06:20-14:20", "06:20-13:35", "06:20-14:20", "RD"],
            ["RD", "06:20-14:20", "06:20-14:20", "06:20-13:35", "06:20-13:45", "RD", "RD"],
            ["14:30-22:30", "13:30-22:00", "14:00-22:30", "RD", "RD", "12:00-20:30", "14:00-22:30"],
            ["15:15-23:25", "14:00-22:30", "RD", "14:00-22:30", "14:00-22:30", "15:45-23:55", "15:15-23:55"],
        ]),
    }),
    Object.freeze({
        id: 'proposal:LC-26-T10', code: 'LC-26-T10',
        name: "Level Crossing — Dec 2026", ref: "LC-26-T10 · 32241e32",
        patterns: grid([
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "15:15-23:55"],
            ["14:30-22:30", "RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "06:20-14:50", "07:30-16:00", "07:30-16:00", "06:20-13:45", "06:20-13:45", "RD"],
            ["RD", "06:20-13:45", "06:20-13:45", "06:20-13:45", "RD", "RD", "07:15-15:45"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["14:30-22:30", "14:00-22:30", "RD", "RD", "RD", "14:00-22:30", "15:15-23:55"],
            ["15:15-23:25", "14:00-22:30", "14:00-22:30", "RD", "RD", "11:00-19:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD", "14:30-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:45", "06:20-14:20", "RD", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:50"],
            ["RD", "RD", "07:30-16:00", "07:30-16:00", "06:20-13:45", "06:20-13:45", "06:20-14:50"],
            ["RD", "RD", "06:20-14:50", "06:20-14:50", "06:20-14:50", "06:20-14:50", "RD"],
            ["RD", "11:00-19:30", "11:00-19:30", "11:00-19:30", "11:00-19:30", "RD", "14:00-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["15:15-23:25", "15:45-23:55", "RD", "RD", "15:45-23:55", "15:45-23:55", "15:15-23:55"],
            ["RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:30-22:30"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD", "RD", "14:00-22:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:45", "07:30-16:00", "RD", "RD", "07:30-16:00", "07:30-16:00", "06:20-14:45"],
            ["07:15-15:45", "07:30-16:00", "RD", "RD", "07:30-16:00", "07:30-16:00", "07:15-15:45"],
            ["09:00-18:00", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD"],
            ["RD", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD", "RD", "06:20-14:45"],
            ["07:15-15:45", "06:20-13:45", "06:20-13:45", "06:20-13:45", "RD", "RD", "07:15-15:45"],
        ]),
    }),
    Object.freeze({
        id: 'proposal:MG-26-T8', code: 'MG-26-T8',
        name: "Middle Ground — Dec 2026", ref: "MG-26-T8 · 20668ac9",
        patterns: grid([
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:30", "07:00-15:30", "RD", "RD", "07:00-15:30", "07:00-15:30", "08:00-16:30"],
            ["RD", "11:00-19:30", "11:00-19:30", "11:00-19:30", "11:00-19:30", "11:00-19:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD", "RD", "14:00-22:30"],
            ["14:30-22:30", "14:00-22:30", "RD", "RD", "RD", "14:00-22:30", "13:30-22:00"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["09:00-17:30", "RD", "07:00-15:30", "07:00-15:30", "07:00-15:30", "RD", "RD"],
            ["RD", "07:00-15:30", "06:20-14:20", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD"],
            ["RD", "07:00-15:30", "07:00-15:30", "07:00-15:30", "RD", "RD", "06:20-14:50"],
            ["07:15-15:30", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD", "RD", "07:00-15:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:30", "06:20-14:20", "RD", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:20"],
            ["RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD"],
            ["RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD", "15:45-23:55"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["07:15-15:30", "06:20-13:45", "RD", "RD", "06:20-13:45", "06:20-13:45", "06:20-14:50"],
            ["RD", "RD", "06:20-13:45", "07:00-15:30", "07:00-15:30", "07:00-15:30", "06:20-13:45"],
            ["RD", "RD", "06:20-14:20", "06:20-14:20", "06:20-14:20", "06:20-14:20", "RD"],
            ["RD", "06:20-14:20", "07:00-15:30", "06:20-13:45", "RD", "07:00-15:30", "08:00-16:30"],
            ["SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE", "SPARE"],
            ["14:30-22:30", "15:45-23:55", "RD", "RD", "15:45-23:55", "15:45-23:55", "15:45-23:55"],
            ["15:15-23:25", "RD", "RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:30-22:30"],
            ["15:15-23:25", "RD", "15:45-23:55", "15:45-23:55", "15:45-23:55", "15:45-23:55", "RD"],
            ["RD", "14:00-22:30", "14:00-22:30", "14:00-22:30", "14:00-22:30", "RD", "14:30-22:30"],
            ["15:15-23:25", "14:00-22:30", "14:00-22:30", "RD", "RD", "14:00-22:30", "15:45-23:55"],
        ]),
    }),
].map(p => /** @type {Readonly<Proposal>} */ (p)));

/** A proposal's name as it is SHOWN: the printed one without its " — Dec 2026". @param {{ name: string }} p */
export function proposalDisplayName(p) {
    return p.name.replace(/ — Dec 2026$/, '');
}

/**
 * Proposals A TO Z by the name shown, whatever order they arrive in: the one order New CEA Link and the Links Selector
 * use, so neither page's order decides the other's, and neither trusts the built-in order.
 * @template {{ name: string }} P @param {ReadonlyArray<P>} proposals @returns {P[]}
 */
export const proposalsAtoZ = (proposals) => [...proposals].sort((a, b) => proposalDisplayName(a).localeCompare(proposalDisplayName(b), 'en-GB'));
