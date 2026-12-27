// @ts-check
/**
 * admin-day-pills.js — WHICH CHANGES ONE WEEK-GRID DAY TAKES, refused at its pills.
 *
 * Owns: turning off the pills, and the Other submenu's chips, that a day cannot take, with the reason in each one's
 * accessible name:
 *   · a SUNDAY: leave, absence and a plain shift (layer 1 of the Sunday rule — CLAUDE.md "Sundays are
 *     non-contracted");
 *   · CHRISTMAS DAY AND BOXING DAY, any weekday: no Other day and no Spare turn (owner decision), so no Other pill at
 *     all. On a Sunday, that day takes both rules, and Christmas's is the one that decides Other;
 *   · a day BEFORE THE MEMBER'S START DATE: nothing at all — the Calendar never shows one.
 * A record SAVED before a day refused its type keeps its own pill usable for one act, removing it (`_onToRemove`,
 * admin-week-row-state.js, after these rules run).
 * Does NOT own: the sentences in the row that say why (`buildWeekGridInto`), what an enabled pill does, or the
 * backstops at Save (`checkDayRules`, admin-shift-rules.js; `collectWeekRows`, admin-week-collect.js).
 * It works out the day's facts ITSELF from the date and the member, so a caller cannot hand it one worked out wrong.
 *
 * ── SPARE ON A SUNDAY: THE OTHER PILL OFFERS SPARE ALONE (owner decision) ──
 * Spare lives in the Other submenu but is its OWN type, `spare_shift`, which no Sunday rule forbids. So the pill
 * stays on, every other chip is off with its reason, and the row is marked `spareOnly`: picking Other presses Spare
 * at once (`_activateRow`). Training, Induction, Assessment, Team Day, Union and Meeting stay refused (owner).
 */

import { pillName } from './admin-shift-types.js';
import { isBeforeMemberStart, christmasDayName } from './override-utils.js';
import { isSunday, parseISODate } from './date-format.js';

/**
 * Turn off what `row`'s day cannot take, and say why on each control turned off.
 * @param {HTMLElement} row a `.day-row` as `buildWeekGridInto` draws it
 * @param {{ dateISO: string, member: import('./roster-data.js').TeamMember, whose?: 'their'|'your' }} day the row's date
 *   and member, and whose they are to the reader
 */
export function restrictDayPills(row, { dateISO, member, whose = 'their' }) {
    const sunday = isSunday(dateISO);
    const beforeStart = isBeforeMemberStart(member, parseISODate(dateISO));
    const christmas = christmasDayName(dateISO);
    /**
     * Disabled buttons drop out of the tab order, so the reason goes in the accessible name, and in a line in the row
     * for sighted readers (never a `title`, which no phone shows). THE NAME STARTS WITH WHAT THE PILL SHOWS (WCAG
     * 2.5.3 Label in Name): "AL, Annual Leave — unavailable…", or a voice user's "AL" finds nothing.
     * @param {Element|null} el @param {string} label
     */
    const off = (el, label) => {
        if (!el) return;
        /** @type {HTMLButtonElement} */ (el).disabled = true;
        el.setAttribute('aria-label', label);
    };
    if (beforeStart) {
        row.querySelectorAll('.type-pill-btn').forEach(p => {
            const t = /** @type {HTMLElement} */ (p).dataset.type ?? '';
            off(p, `${pillName(t)} — unavailable before ${whose} start date`);
        });
        return;
    }
    // Rule: CLAUDE.md, "Sundays are non-contracted" (layer 1: disable pills in week grid).
    if (sunday) {
        off(row.querySelector('.pill-annual_leave'), `${pillName('annual_leave')} — unavailable on Sundays (not a contracted day)`);
        off(row.querySelector('.pill-sick'), `${pillName('sick')} — unavailable on Sundays (not a contracted day)`);
        // Sunday work is always Rest Day Working, never a plain shift. Saved as 'shift' it draws an ordinary worked
        // badge and the pay calculator's Sunday-overtime pre-fill misses it, under-counting pay.
        off(row.querySelector('.pill-shift'), `${pillName('shift')} — unavailable on Sundays; record Sunday work as Rest Day Working (RDW)`);
    }
    if (christmas) {
        // Every chip behind it too: the pill can be ON again for one act, removing an older record (`_onToRemove`),
        // and its strip must offer nothing new.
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
