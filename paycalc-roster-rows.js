// @ts-check
/**
 * paycalc-roster-rows.js — the "From your calendar" rows, drawn: what each category's row says and wears, the badge over
 * them, and the list of days under them.
 *
 * Owns: a row's words and its state (matches, differs, suggested and not saved), its confidence badge, and the day list
 *   and its toggle.
 * Does NOT own: which figures the calendar has (paycalc-roster-suggestions.js), or the boxes, the fills and what is the
 *   member's own (paycalc-roster-hint.js, which calls in here).
 */

import { escapeHtml } from './html-utils.js';
import { formatWeekdayDate } from './date-format.js';
import { HOURS_LABELS } from './paycalc-format.js';
import { setStatus } from './status-text.js';
/** @typedef {import('./paycalc-roster-suggestions.js').RosterSuggestion} RosterSuggestion */
/** @typedef {import('./paycalc-roster-suggestions.js').RosterDay} RosterDay */

// The last rows rendered, so an identical string skips innerHTML's parse and layout.
/** @type {string|null} */ let _lastRosterRowsHtml = null;

/** "7h 30m", "7h", or "30m". @param {number|string} h @param {number|string} m */
function fmtH(h, m) {
  if (h && m) return `${h}h ${m}m`;
  if (h)      return `${h}h`;
  return `${m}m`;
}

/**
 * A category's confidence badge, or null where the figure is the scheduled rota's: badges appear only when the
 * source or certainty is not obvious.
 * @param {string} cat
 * @param {unknown} fromOv  read for its truth only
 * @param {number} [estimateHours] the hours of a DEFAULT inside this row's figure — 8 for an untimed
 *        Other rest day, 7 for a bare Training day on a bank holiday — or 0 when there is none
 */
export function _confBadge(cat, fromOv, estimateHours = 0) {
  // A figure that INCLUDES a default must never read "Recorded change" or "Possible overtime": it is an estimate the
  // member must correct. PER BUCKET, because the default follows its day's category. (The 7h default: owner decision.)
  if (estimateHours) {
    return { text: `Includes ${estimateHours === 8 ? 'an' : 'a'} ${estimateHours}h estimate — check`, cls: 'conf-possible' };
  }
  if (cat === 'ot' || cat === 'bhOt') return { text: 'Possible overtime', cls: 'conf-possible' };
  if (cat === 'rdw' || fromOv)        return { text: 'Recorded change',   cls: 'conf-recorded' };
  return null;
}

/** Fill the collapsible day list. @param {RosterDay[]} days */
export function renderRosterDayList(days) {
  const list = document.getElementById('rosterDayList');
  if (!list) return;
  if (!days || !days.length) { list.innerHTML = ''; return; }
  list.innerHTML = days.map(d => {
    const dateStr = formatWeekdayDate(d.date);
    const chipLabel = HOURS_LABELS[d.type] || '';
    return `<div class="roster-day-row">` +
      `<span class="roster-day-date">${dateStr}</span>` +
      `<span class="roster-day-shift">${escapeHtml(d.shift)}</span>` +
      (chipLabel ? `<span class="roster-day-chip roster-day-chip--${d.type}">${chipLabel}</span>` : '') +
      `</div>`;
  }).join('');
}

/** One row of the bar: a category the calendar has hours for.
 *  @typedef {{ cat: string, icon: string, h: number, m: number, count: number, fromOv: unknown, label: string }} HintRow */

/** The class of a row whose saved figure is the calendar's. */
export const MATCHED = ' roster-row--matched';

/** Say whether the figures count the recorded changes. @param {string} state `getOverridesFetchState`'s */
export function showStateBadge(state) {
  const badge = document.getElementById('rosterStateBadge');
  if (!badge) return;
  if (state === 'loaded') {
    setStatus(badge, '✓ Includes recorded changes');
    badge.className    = 'roster-state-badge loaded';
  } else if (state === 'base-only') {
    setStatus(badge, '⚠ Usual pattern only');
    badge.className    = 'roster-state-badge base-only';
  } else {
    badge.textContent  = '';
    badge.className    = 'roster-state-badge';
  }
}

/** @param {RosterSuggestion} s @returns {HintRow[]} */
export function hintRows(s) {
  return [
    // The Hours rows' own emoji and titles, so a row here names the box it fills.
    { cat: 'sat',  icon: '🗓️', h: s.satH,  m: s.satM,  count: s.satCount,  fromOv: s.satFromOv },
    { cat: 'sun',  icon: '☀️', h: s.sunH,  m: s.sunM,  count: s.sunCount,  fromOv: s.sunFromOv },
    { cat: 'bh',   icon: '🏛️', h: s.bhH,   m: s.bhM,   count: s.bhCount,   fromOv: s.bhFromOv  },
    { cat: 'bhOt', icon: '🏛️', h: s.bhOtH, m: s.bhOtM, count: s.bhOtCount, fromOv: true        },
    { cat: 'ot',   icon: '⏰', h: s.otH,   m: s.otM,   count: s.otCount,   fromOv: true        },
    { cat: 'rdw',  icon: '💼', h: s.rdwH,  m: s.rdwM,  count: s.rdwCount,  fromOv: true        },
    { cat: 'box',  icon: '🎁', h: s.boxH,  m: s.boxM,  count: s.boxCount,  fromOv: s.boxFromOv },
  ].map(r => ({ ...r, label: HOURS_LABELS[r.cat] })).filter(r => r.count > 0);
}

/** The hours of a DEFAULT inside a category's figure, for `_confBadge`; 0 for none. @param {RosterSuggestion} s @param {string} cat */
export const estimateHours = (s, cat) => s.defaulted8h?.[cat] ? 8 : s.defaulted7h?.[cat] ? 7 : 0;

/**
 * What a row says and wears, by how its boxes stand to the calendar's figure. The meta text and the chip are SIBLINGS
 * with no typed separator, so when the chip wraps no " · " is left dangling.
 * @param {HintRow} r @param {number} estimateH @param {ReadonlySet<string>} unsaved @param {number|null} entered  its boxes' minutes, null for blank
 * @param {boolean} [none]  a 0 was typed in it
 * @returns {{ state: string, total: string, meta: string, mark: string, action: string }}  `state` and `mark`: the
 *   row's extra class, and its ✓ or →
 */
export function rowLook(r, estimateH, unsaved, entered, none = false) {
  const calendar = fmtH(r.h, r.m);
  const whole    = (/** @type {string} */ hours) => hours.replace(' ', '\u00a0');   // at larger text the words around it may wrap, "16h 30m" never
  const days     = `<span>${r.count === 1 ? '1 day' : `${r.count} days`}</span>`;
  const conf     = _confBadge(r.cat, r.fromOv, estimateH);
  const confHtml = conf ? `<span class="conf-badge ${conf.cls}">${conf.text}</span>` : '';
  const arrow    = '<span class="roster-cat-arrow" aria-hidden="true">→</span>';

  if (entered === null) return { state: '', total: calendar, meta: days + confHtml, mark: arrow, action: 'fill these hours from your calendar' };
  if (entered !== r.h * 60 + r.m) return {
    state: ' roster-row--differs',
    total: `${none ? 'None' : whole(fmtH(Math.floor(entered / 60), entered % 60))} entered`,
    meta: `<span>Calendar: ${whole(calendar)}</span>${confHtml}`,
    mark: '<span class="roster-cat-arrow roster-cat-arrow--differs" aria-hidden="true">→</span>',
    action: 'use the calendar values',
  };
  // A figure that holds a DEFAULT says so when it matches too: matching the calendar does not make it a record. The
  // other chips describe a figure still to be checked, so the calm ✓ drops them.
  const estimate = estimateH ? confHtml : '';
  // THE FOURTH TILE (owner decision): the calendar's figure is in the boxes and counted, and NOT saved — viewing
  // saves nothing (invariant 11). Selecting the row fills it, which saves it.
  if (unsaved.has(r.cat)) return {
    state: ' roster-row--unsaved', total: calendar, meta: `${days}<span class="roster-row-unsaved">Suggested, not saved</span>${estimate}`,
    mark: arrow, action: 'select to save the figures from your calendar',
  };
  return { state: MATCHED, total: calendar, meta: days + estimate,
    mark: '<span class="roster-cat-match" aria-hidden="true">✓</span>', action: 'matches your calendar' };
}

/**
 * THE ROW'S NAME IS WHAT IT SHOWS, then what pressing it does (WCAG 2.5.3 Label in Name): the name comes from the
 * row's own text, and `action` adds what only the ✓ or → said, visually hidden.
 * @param {HintRow} r @param {ReturnType<typeof rowLook>} look
 */
export function rowHtml(r, { state, total, meta, mark, action }) {
  return `<button class="roster-row${state}" type="button" data-cat="${r.cat}">` +
    `<span class="roster-row-icon" aria-hidden="true">${r.icon}</span>` +
    `<span class="roster-row-label">${r.label}</span>` +
    `<span class="roster-row-total">${total}</span>` +
    `<span class="roster-row-meta">${meta}</span>` +
    mark +
    `<span class="visually-hidden"> — ${action}</span>` +
    `</button>`;
}

/**
 * Rewriting the rows destroys a focused button, so focus goes back to that category's new row.
 * @param {HTMLElement} rows @param {string} body
 */
export function redrawRows(rows, body) {
  if (body === _lastRosterRowsHtml) return;
  const active = /** @type {Element|null} */ (document.activeElement ?? null);
  const focusedCat = active && rows.contains?.(active) ? active.closest('[data-cat]')?.getAttribute('data-cat') : null;
  rows.innerHTML = body;
  _lastRosterRowsHtml = body;
  if (focusedCat) /** @type {HTMLElement|null} */ (rows.querySelector(`[data-cat="${focusedCat}"]`))?.focus({ preventScroll: true });
}

/** Toggles the day list open/closed. */
export function toggleRosterDays() {
  const list = document.getElementById('rosterDayList');
  const btn  = document.getElementById('rosterDaysToggle');
  if (!list || !btn) return;
  const opening = list.style.display === 'none';
  list.style.display = opening ? '' : 'none';
  const label = document.getElementById('rosterDaysToggleLabel');
  if (label) label.textContent = opening ? 'Hide days' : 'Show days';
  // One state, said to a screen reader and drawn by the arrow.
  btn.setAttribute('aria-expanded', String(opening));
}
