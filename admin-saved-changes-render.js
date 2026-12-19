// @ts-check
/**
 * admin-saved-changes-render.js — PURE: the Saved Changes list's words and markup. Each saved change's card, the
 * count line, and the three states with no rows to show: not read yet, could not be read, and nothing saved.
 *
 * Moved out of admin-saved-changes.js on 4 December 2026, which keeps the decisions: WHICH rows are listed (the
 * header's one invariant, that it never claims completeness it does not have), and deleting them. Everything
 * here is a string from its arguments, escaped, so it is tested without a page (admin-saved-changes-render.test.mjs).
 */

import { escapeHtml } from './html-utils.js';
import { TYPES, rowValueText } from './admin-shift-types.js';
import { keepWholeHtml, retryButtonHtml } from './admin-period-dates.js';

/**
 * One saved change's card (its inner markup). The shown date is escaped too: the rules pin `date`, but an
 * Admin-SDK write passes no rule. The tick sits in a label that is the 44px a thumb needs (admin.css →
 * `.oc-select`); the box stays the app's drawn 22px, and its own aria-label stays its name.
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
    // A control's name says the date in words, as the row shows it, never the stored ISO (whole-app review, 24 Nov 2026).
    const eday  = escapeHtml(formatDisplay(/** @type {string} */ (o.date)));
    const value = /** @type {string} */ (o.value);   // as stored: rowValueText reads a missing one itself
    return `
            <label class="oc-select"><input type="checkbox" class="row-select" data-id="${eid}" aria-label="Select ${ename} ${eday}"></label>
            <div class="oc-body">
                <div class="oc-head"><span class="oc-date">${eday}</span><span class="oc-member">${ename}</span></div>
                <div class="oc-detail"><span class="list-type-pill lpill-${etype}">${typeMeta ? typeMeta.label : etype}</span>${o.source === 'roster_import' ? '<span class="source-pill">PDF upload</span>' : ''}${rowValueText(etype, value) ? `<span class="oc-value">${keepWholeHtml(rowValueText(etype, value))}</span>` : ''}</div>
            </div>
            <div class="oc-actions">
                <button type="button" class="btn-edit" data-member="${ename}" data-date="${edate}" aria-label="Edit ${ename} ${eday}">✎</button>
                <button type="button" class="btn-delete" data-id="${eid}" aria-label="Delete ${ename} ${eday}">✕</button>
            </div>`;
}

/**
 * A member's list not read: NOT "no changes". Loading — three shimmer rows shaped like the cards, announced through a
 * `role="status"` line (the store draws the same while any read runs) — or why it could not be read, with a Try again.
 * @param {boolean} failed  the read failed (else it is still running)
 * @param {boolean} offline
 * @returns {string}
 */
export function unreadListHtml(failed, offline) {
    return failed
        ? `<div class="override-state">${offline
            ? 'You’re offline — saved changes can’t be checked until you reconnect.' : 'Couldn’t load saved changes.'}`
          + `<br>${retryButtonHtml('data-retry-member')}</div>`
        : '<div role="status"><span class="visually-hidden">Loading saved changes…</span></div>'
          + '<div class="skeleton-row" aria-hidden="true"></div>'.repeat(3);
}

/**
 * Nothing to list. Month-aware: a month filter narrowing the view is not "nothing saved".
 * @param {string} member  the one member listed, '' for all staff
 * @param {boolean} monthFiltered
 * @returns {string}
 */
export function emptyListHtml(member, monthFiltered) {
    const who = member ? ` for ${escapeHtml(member)}` : '';
    const msg = monthFiltered
        ? `No changes in the selected month${who}. Choose “All months” above to see other dates.`
        : `No recorded changes yet${who}. Any shifts you record will appear here.`;
    return `<div class="override-state">${msg}</div>`;
}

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
