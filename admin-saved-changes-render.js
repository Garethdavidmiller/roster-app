// @ts-check
/**
 * admin-saved-changes-render.js — PURE: the Saved Changes list's words and markup: each change's card, the count
 * line, and the four states with no rows (nobody chosen, not read yet, could not be read, nothing saved).
 *
 * admin-saved-changes.js decides WHICH rows are listed, and deletes them. Everything here is an escaped string from
 * its arguments. Tests: admin-saved-changes-render.test.mjs.
 */

import { escapeHtml } from './html-utils.js';
import { TYPES, rowValueText } from './admin-shift-types.js';
import { isRosterImport } from './override-utils.js';
import { keepWholeHtml, retryButtonHtml } from './admin-period-dates.js';

/**
 * One saved change's card (inner markup). The date is escaped too: an Admin-SDK write passes no rule. The tick's
 * label is the 44px a thumb needs (admin-saved.css → `.oc-select`); its aria-label stays its name.
 * @param {{ id?: string, date?: string, type?: string, memberName?: string, value?: string, source?: string }} o
 * @param {(iso: string) => string} formatDisplay  the date as the page shows it
 * @returns {string}
 */
export function savedChangeCardHtml(o, formatDisplay) {
    const typeMeta     = TYPES[/** @type {string} */ (o.type)];
    const eid   = escapeHtml(o.id   || '');
    const edate = escapeHtml(o.date || '');
    const etype = escapeHtml(o.type || '');
    const ename = escapeHtml(o.memberName || '');
    // A control's name says the date in words, never the stored ISO.
    const eday  = escapeHtml(formatDisplay(/** @type {string} */ (o.date)));
    const value = /** @type {string} */ (o.value);   // as stored: rowValueText reads a missing one itself
    return `
            <label class="oc-select"><input type="checkbox" autocomplete="off" class="row-select" data-id="${eid}" aria-label="Select ${ename} ${eday}"></label>
            <div class="oc-body">
                <div class="oc-head"><span class="oc-date">${eday}</span><span class="oc-member">${ename}</span></div>
                <div class="oc-detail"><span class="list-type-pill lpill-${etype}">${typeMeta ? typeMeta.label : etype}</span>${isRosterImport(o) ? '<span class="source-pill">Weekly roster</span>' : ''}${rowValueText(etype, value) ? `<span class="oc-value">${keepWholeHtml(rowValueText(etype, value))}</span>` : ''}</div>
            </div>
            <div class="oc-actions">
                <button type="button" class="btn-edit" data-member="${ename}" data-date="${edate}" aria-label="Edit ${ename} ${eday}">✎</button>
                <button type="button" class="btn-delete" data-id="${eid}" aria-label="Delete ${ename} ${eday}">✕</button>
            </div>`;
}

/**
 * A member's list not read: NOT "no changes". Loading (three shimmer rows, announced through a `role="status"` line),
 * or why it could not be read, with a Try again.
 * @param {import('./admin-override-coverage.js').LoadFailure} failed how the read failed, or '' while it is running
 * @param {boolean} [everyone] the read was of every member, so Try again reads every member
 * @returns {string}
 */
export function unreadListHtml(failed, everyone = false) {
    return failed
        ? `<div class="override-state">${failed === 'offline'
            ? 'You’re offline — saved changes can’t be checked until you reconnect.' : 'Couldn’t load saved changes.'}`
          + `<br>${retryButtonHtml(`data-retry="${everyone ? 'everyone' : 'member'}"`)}</div>`
        : '<div role="status"><span class="visually-hidden">Loading saved changes…</span></div>'
          + '<div class="skeleton-row" aria-hidden="true"></div>'.repeat(3);
}

/** Over a list the page already held, whose re-read failed: nothing said it might be old. @param {boolean} everyone as `unreadListHtml` */
export const staleListHtml = (everyone) =>
    `<div class="override-state" role="status">Couldn’t check for newer changes, so this list may be out of date.<br>${retryButtonHtml(`data-retry="${everyone ? 'everyone' : 'member'}"`)}</div>`;

/**
 * Nothing to list. A month filter never empties the list: it offers only the months the rows fall in
 * (`_rebuildMonthFilter`, admin-saved-changes.js).
 * @param {string} member  the one member listed, '' for all staff
 * @returns {string}
 */
export function emptyListHtml(member) {
    const who = member ? ` for ${escapeHtml(member)}` : '';
    return `<div class="override-state">No recorded changes yet${who}. Leave, absences and shift changes show here once recorded.</div>`;
}

/**
 * Nobody is chosen: a manager has yet to pick a name, or the signed-in member is no longer on the roster.
 * @param {boolean} mayPick
 * @returns {string}
 */
export const nobodyChosenHtml = (mayPick) =>
    `<div class="override-state">${mayPick ? 'Choose a name in Change a Shift first.' : 'Not available for this account.'}</div>`;

/**
 * The count line. No silent caps: a capped load says it lists only the most recent.
 * @param {number} n  rows listed
 * @param {boolean} showAll  every member's, not one
 * @param {number} cap  the read's cap when it was reached, else 0
 * @returns {string}
 */
export function listCountText(n, showAll, cap) {
    const label   = `${n} saved change${n !== 1 ? 's' : ''}`;
    const context = showAll ? ' (all staff)' : '';
    const capped  = cap ? ` — showing the ${cap} most recent; older changes aren’t listed` : '';
    return label + context + capped;
}

/** A month filter's option, "December 2026". @param {string} ym  'YYYY-MM' @returns {string} */
export function monthLabel(ym) {
    const [y, m] = ym.split('-');
    return `${new Date(+y, +m - 1, 1).toLocaleString('en-GB', { month: 'long' })} ${y}`;
}
