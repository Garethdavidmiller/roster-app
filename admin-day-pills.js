// @ts-check
/**
 * admin-day-pills.js — WHICH CHANGES ONE WEEK-GRID DAY TAKES, refused at its pills.
 *
 * Owns: turning off the pills, and the Other submenu's chips, that a day cannot take — with the
 *   reason in each one's accessible name — for the three kinds of day that refuse something:
 *     · a SUNDAY: leave, absence and a plain shift are refused (layer 1 of the Sunday rule —
 *       CLAUDE.md "Sundays are non-contracted"; the save-side layers are numbered in their own code);
 *     · CHRISTMAS DAY AND BOXING DAY: no Other day (owner: Boxing Day, Jul 2026; Christmas Day, 21 Nov
 *       2026 — "There cannot be training or meeting on December 25th or 26th") and no Spare turn
 *       (owner, 19 Nov 2026), so no Other pill at all;
 *     · a day BEFORE THE MEMBER'S START DATE: nothing at all — the Calendar never shows one.
 *   A record SAVED before a day refused its type keeps its own pill usable for one act, removing it
 *   (`_onToRemove`, admin-week-row-state.js, after these rules run): never for a new choice.
 * Does NOT own: the sentences in the row that say why (they are part of the row's markup, in
 *   `buildWeekGridInto`), what an enabled pill does, or the backstops at Save (`checkDayRules`,
 *   admin-shift-rules.js, and the single-row save's collector, `collectWeekRows` in admin-week-collect.js).
 * It works from the row element, its date and its member, like admin-week-row-state.js, and needs nothing from
 * the editor. It works out the day's three facts ITSELF (Sunday, 25 or 26 December, before the start date) from
 * the date and the member, so a caller hands it what the row IS and cannot hand it a fact worked out wrong.
 *
 * ── SPARE ON A SUNDAY: THE OTHER PILL OFFERS SPARE ALONE (owner decision, Nov 2026) ──────────────
 *    (except where the Sunday is ALSO Christmas Day or Boxing Day — never a Spare turn, owner 19 Nov
 *    2026 — so it has no Other pill at all: the branch above it)
 *
 * Spare lives in the Other submenu (`PILL_TYPES`, admin-shift-types.js) but is its OWN type, `spare_shift` —
 * a standby turn, not an Other day. Neither Sunday rule forbids it (`SUNDAY_FORBIDDEN_TYPES` leaves it out;
 * the single-row save lets a Sunday Spare through), so the pill stays on, every Other-family chip is off with
 * its reason, and the row is marked `spareOnly`, so picking Other there presses Spare at once
 * (`_activateRow`, admin-week-row-state.js) — one choice is not a decision to ask for. Training, Induction,
 * Assessment, Team Day, Union and Meeting stay refused (confirmed by the owner).
 *
 * ── 25 AND 26 DECEMBER, ANY WEEKDAY: NO OTHER PILL (owner, 19 and 21 Nov 2026) ─────────────────────
 *
 * Neither day can be a Spare day or an Other day, so nothing is left under Other on either, weekday or
 * Sunday, and the pill itself is turned off with the reason. The day is named by `christmasDayName`, asked for
 * every row before the Sunday branch below, so that branch never sees either day.
 */

import { pillName } from './admin-shift-types.js';
import { christmasDayName } from './admin-shift-rules.js';
import { isBeforeMemberStart } from './override-utils.js';
import { isSunday, parseISODate } from './date-format.js';

/**
 * Turn off what `row`'s day cannot take, and say why on each control turned off.
 * @param {HTMLElement} row a `.day-row` as `buildWeekGridInto` draws it
 * @param {{ dateISO: string, member: import('./roster-data.js').TeamMember }} day the row's date and member
 */
export function restrictDayPills(row, { dateISO, member }) {
    const sunday = isSunday(dateISO);
    const beforeStart = isBeforeMemberStart(member, parseISODate(dateISO));
    const christmas = christmasDayName(dateISO);
    /**
     * Disabled buttons drop out of the tab order, so the reason goes in the accessible name — and in a line
     * in the row, for sighted readers (never a `title`, a hover surface no phone shows). THE NAME STARTS WITH
     * WHAT THE PILL SHOWS (WCAG 2.5.3 Label in Name; drawing audit, 16 Dec 2026): `pillName`, as an enabled
     * pill is named — "AL, Annual Leave — unavailable…", never "Annual Leave — …", which dropped the "AL" a
     * voice user says.
     *  @param {Element|null} el @param {string} label
     */
    const off = (el, label) => {
        if (!el) return;
        /** @type {HTMLButtonElement} */ (el).disabled = true;
        el.setAttribute('aria-label', label);
    };
    if (beforeStart) {
        row.querySelectorAll('.type-pill-btn').forEach(p => {
            const t = /** @type {HTMLElement} */ (p).dataset.type ?? '';
            off(p, `${pillName(t)} — unavailable before the start date`);
        });
        return;
    }
    // Rule: see CLAUDE.md — "Sundays are non-contracted" (layer 1: disable pills in week grid). admin-day-pills.test.mjs fails if either disable goes.
    if (sunday) {
        off(row.querySelector('.pill-annual_leave'), `${pillName('annual_leave')} — unavailable on Sundays (not a contracted day)`);
        off(row.querySelector('.pill-sick'), `${pillName('sick')} — unavailable on Sundays (not a contracted day)`);
        // A worked Sunday is always Rest Day Working (RDW), never a plain shift — Sundays are uncontracted,
        // so any Sunday work is overtime (the roster upload promotes Sunday shift → rdw for the same reason).
        // A Sunday saved as 'shift' draws an ordinary worked badge and the pay calculator's Sunday-overtime
        // pre-fill misses it, under-counting pay.
        off(row.querySelector('.pill-shift'), `${pillName('shift')} — unavailable on Sundays; record Sunday work as Rest Day Working (RDW)`);
    }
    if (christmas) {
        // Neither an Other day nor a Spare turn is left, so the pill itself is off — and every chip behind
        // it, because the pill can be ON again for one act, removing a record saved before (`_onToRemove`,
        // admin-week-row-state.js), and its strip must offer nothing new.
        off(row.querySelector('.pill-other'), `${pillName('other')} — unavailable on ${christmas}: no Other day or Spare turn`);
        row.querySelectorAll('.other-flavour-btn').forEach(b =>
            off(b, `${(b.textContent ?? '').trim()} — unavailable on ${christmas}`));
    } else if (sunday) {
        const where = 'on Sundays';
        row.dataset.spareOnly = '1';
        row.querySelector('.pill-other')?.setAttribute('aria-label', `${pillName('other')} — only Spare ${where}`);
        row.querySelectorAll('.other-flavour-btn:not([data-flavour="SPARE"])').forEach(b =>
            off(b, `${(b.textContent ?? '').trim()} — unavailable ${where}`));
    }
}
