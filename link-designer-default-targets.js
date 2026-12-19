// @ts-check
/**
 * link-designer-default-targets.js — the target table the generator starts from when a design has none.
 *
 * ── WHY THIS EXISTS, AND WHY IT IS NOT `link-designer-seed.js` ─────────────────────────────────────────
 *
 * `link-designer-seed.js` MEASURES the roster worked today — the wrong start for a December 2026 proposal, because
 * today's duties pay fewer working lines than the new link has and the generator refuses them. This module DESIGNS a
 * table that pays the contract exactly, so Generate works untouched. Both are one button apart: measure today, design
 * tomorrow.
 *
 * ── THE TABLE IS THE SHORTLIST'S, NOT THE APP'S ───────────────────────────────────────────────
 *
 * Drawn for the length the owner set on 1 Oct 2026, 26 lines with FIVE cover weeks — every figure below is at that
 * length (`ROTATING_LINES` is the length now): 21 working lines, a contract of 21 × 35h = 44,100 Monday-to-Saturday
 * minutes, judged against `docs/links-26/RULES.md`. It is the duty table of **Short Run (SR-26-F1)**, in the pack,
 * shared exactly by Second Edition (SE-26-F1). The shortlist (Balanced V6, Level Crossing, Middle Ground) staffs the
 * same number of duties each day (15 weekdays, 14 Saturday, 10 Sunday) at different times, so the table fits it. Which
 * design's duties the generator starts from is the owner's question; nothing here answers it.
 *
 *     Mon–Fri 15 duties 7,440 min/day ×5 = 37,200
 *     Saturday 14 duties 6,900
 *                                              -------
 *                                               44,100 min = 21 working lines × 35h EXACTLY
 *     89 duties a week → (89 + 4 × 5) ÷ 26 × 365 ÷ 7 = 218.6 contracted days a year (ceiling 219)
 *
 * THE SATURDAY TICKET OFFICE FINISHES AT 22:30 (6 Nov 2026, RULES.md S5: it shuts at 22:10 and needs 20 minutes to cash
 * up). Saturday's rows: the two office lates are 14:30-22:30, and the two floor lates one 14:00-22:30 and one
 * 13:30-21:00 (docs/links-26/HISTORY.md → "The Saturday floor late back to 22:30") — Saturday's 6,900 minutes and the
 * contract unchanged, fifteen times in all.
 *
 * What it meets, from RULES.md: at least four on at the open and three at the close every day; at least five still on
 * at 22:00; ten on a Sunday, every Sunday duty 8–9 hours; the ticket office's two identical early and late pairs;
 * fifteen shift times (cap eighteen); fourteen on a Saturday; every weekday closer starting 15:45.
 * `link-designer-default-targets.test.mjs` pins each one.
 *
 * The 24-line table is GONE (owner, 3 Oct 2026: "we can delete any 24 line specific code"). A device remembering it
 * keeps the memory, which the generator refuses with the hours gap named; one tap on "↺ Use the starting table (Short
 * Run’s duties)" (`#genDefaultBtn`) replaces it.
 *
 * ── WHAT THIS IS NOT ───────────────────────────────────────────────────────────────────────────
 *
 * It is not a link: the generator arranges this table its own way, not Short Run's (Short Run itself is in the pack,
 * `docs/links-26/proposals/`). The panels below the grid assess what it makes; read them before anyone takes a printout
 * into a room.
 */

import { ROTATING_LINES } from './link-designer-design.js';

/**
 * How many whole lines are cover weeks — the third term in the contract equation above, not independently adjustable
 * without retuning the duty table.
 */
export const DEFAULT_COVER_WEEKS = 5;

/** At least this many on at the open, every day the station opens (RULES.md S1). */
export const OPENING_TURNS = 4;

/** At least this many through to the close, every day (RULES.md S2). */
export const CLOSING_TURNS = 3;

/**
 * At least this many still on duty at 22:00, every day (RULES.md S3). Someone finishing AT 22:00
 * does not count.
 */
export const EVENING_TURNS_FROM_22 = 5;

/** Through to the close on a Saturday. Short Run runs three, which is the S2 minimum. */
export const SATURDAY_CLOSING_TURNS = 3;

/** People working a Saturday. Owner's figure (RULES.md F1). */
export const SATURDAY_TURNS = 14;

/** People working a Sunday. Owner's figure (RULES.md S4). Outside the contracted measure. */
export const SUNDAY_TURNS = 10;

/**
 * The table itself — Short Run's duties, one row per time, counts per day class (weekday 15, Saturday 14, Sunday 10).
 * The ticket office is the two 06:20-14:20 and two 14:00-22:30 on a weekday (06:20-14:50 / 14:30-22:30 Saturday; 07:15
 * starts and 22:30 finishes Sunday).
 * @type {ReadonlyArray<Readonly<{time: string, weekday: number, sat: number, sun: number}>>}
 */
// In the generator card's three blocks — weekday rows, then Saturday's own, then Sunday's — each in time order. Sorted
// by time alone, the three interleave and the card's block rules land on almost every row.
const TABLE = Object.freeze([
    Object.freeze({ time: '06:20-14:20', weekday: 2, sat: 0, sun: 0 }),
    Object.freeze({ time: '06:20-14:50', weekday: 3, sat: 2, sun: 0 }),
    Object.freeze({ time: '07:00-16:00', weekday: 2, sat: 0, sun: 0 }),
    Object.freeze({ time: '12:00-20:00', weekday: 1, sat: 0, sun: 0 }),
    Object.freeze({ time: '14:00-22:30', weekday: 2, sat: 1, sun: 0 }),
    Object.freeze({ time: '15:00-22:30', weekday: 2, sat: 0, sun: 0 }),
    Object.freeze({ time: '15:45-23:55', weekday: 3, sat: 0, sun: 0 }),
    Object.freeze({ time: '06:20-14:00', weekday: 0, sat: 3, sun: 0 }),
    Object.freeze({ time: '08:00-16:30', weekday: 0, sat: 2, sun: 0 }),
    Object.freeze({ time: '13:30-21:00', weekday: 0, sat: 1, sun: 0 }),
    Object.freeze({ time: '14:30-22:30', weekday: 0, sat: 2, sun: 2 }),
    Object.freeze({ time: '15:15-23:55', weekday: 0, sat: 3, sun: 0 }),
    Object.freeze({ time: '07:15-15:45', weekday: 0, sat: 0, sun: 4 }),
    Object.freeze({ time: '09:00-18:00', weekday: 0, sat: 0, sun: 1 }),
    Object.freeze({ time: '15:15-23:25', weekday: 0, sat: 0, sun: 3 }),
]);

/** Mean days a week a working line is on duty Mon–Sat — the owner's "4.2": the table's Monday–Saturday duties over the
 *  working lines (the rotation less `DEFAULT_COVER_WEEKS`). Computed from the table, so the two cannot disagree; the
 *  test holds it to what the generator builds from it, the figure the per-line totals show (`lineTotals`). */
export const TARGET_DAYS_PER_WEEK = TABLE.reduce((n, s) => n + 5 * s.weekday + s.sat, 0) / (ROTATING_LINES - DEFAULT_COVER_WEEKS);

/** Every distinct shift time this table proposes, in the order it lists them. */
export const DEFAULT_SHIFT_TIMES = Object.freeze(TABLE.map(s => s.time));

/**
 * Are two target tables the SAME? Order-insensitive on rows (compared by time), exact on counts and cover weeks — a
 * table is a set of claims about the week, not a sequence.
 * @param {{ slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }|null} a
 * @param {{ slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }|null} b
 */
export function sameTargetTable(a, b) {
    if (!a || !b || a.spareLines !== b.spareLines || a.slots.length !== b.slots.length) return false;
    const key = (/** @type {any} */ s) => `${s.time}|${s.weekday}|${s.sat}|${s.sun}`;
    const as = a.slots.map(key).sort(), bs = b.slots.map(key).sort();
    return as.every((k, i) => k === bs[i]);
}

/**
 * Should a REMEMBERED table be superseded by the current default? The generator prefers each device's memory over the
 * default forever — right for a tuned table, wrong for one the app stored on its own: devices that remembered an old
 * auto-stored default (the roster seed) never saw the designed default, and a card reading 29h 53m against a 35h 00m
 * default read as the new table being wrong.
 *
 * "Never customised" is decided by CONTENT: a memory equal to the roster seed is the old auto-stored default; one equal
 * to the current default says nothing. Anything else is somebody's work and is kept — whole tables are compared rather
 * than guessing from timestamps, so an edited table is never discarded.
 *
 * The seed is passed IN (`buildRosterTargets()` at the call site), so this module imports nothing and stays a leaf.
 * @param {{ slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }} remembered
 * @param {{ slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }} rosterSeed
 */
export function isSupersededMemory(remembered, rosterSeed) {
    return sameTargetTable(remembered, rosterSeed) || sameTargetTable(remembered, buildDefaultTargets());
}

/**
 * The default target table, as a FRESH mutable copy — load-bearing: the generator card edits these objects in place (a
 * typed count assigns `slot.weekday`, ✕ splices the array), so the frozen table would make the first keystroke a silent
 * no-op (a `TypeError` in strict mode). `buildRosterTargets` returns fresh objects too, so the two are interchangeable.
 * @returns {{ slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }}
 */
export function buildDefaultTargets() {
    return {
        slots: TABLE.map(s => ({ time: s.time, weekday: s.weekday, sat: s.sat, sun: s.sun })),
        spareLines: DEFAULT_COVER_WEEKS,
    };
}
