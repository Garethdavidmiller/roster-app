// @ts-check
/**
 * paycalc-roster-hint.js — Roster-assist hint bar UI for paycalc.html.
 *
 * Owns: updateRosterHint, updateJoinerNotice, toggleRosterDays, fillFromRoster,
 *   fillCategoryFromRoster, refreshFromCalendarInBackground (a period change's display-only
 *   refresh), _applyRosterSuggestion, clearRosterSuggestedAll,
 *   _restoreRosterSuggested, recordCalendarFigures, snapKey, renderRosterDayList.
 * Does NOT own: period arithmetic (paycalc-periods.js), override cache / suggestion
 *   engine (paycalc-roster-suggestions.js), calculation (paycalc-price-and-paint.js).
 * Edit here for: roster hint bar rendering, day list, fill logic, snap persistence.
 * Do not edit here for: pay maths, period date maths, override fetch scheduling.
 */

import { currentPeriodNum, periodByNum, viewedPeriod } from './paycalc-periods.js';
import { getLoggedMember, getEffectiveContr } from './paycalc-settings.js';
import { getContr } from './paycalc-grade-setting.js';
import { getRosterSuggestion, getOverridesFetchState, fetchOverridesForPeriod } from './paycalc-roster-suggestions.js';
import { escapeHtml } from './html-utils.js';
import { formatWeekdayDate } from './date-format.js';
import { lsGet } from './ls.js';
import { paySet } from './paycalc-store.js';
import { pcPrefix, readSavedPeriod } from './paycalc-migrations.js';
import { fdLong, minutesFieldText } from './paycalc-format.js';
import { proRateDays } from './paycalc-calc.js';
import { hmPair } from './paycalc-inputs.js';
import { unsavedCalendarCats, fillReceiptWords } from './paycalc-calendar-figures.js';
import { answerWithin, FETCH_TIMEOUT_MS } from './paycalc-fill-year.js';

import { setStatus } from './status-text.js';
// The seven special-rate categories and their hour/minute field ids — the ONE source for that pairing. A
// suggestion/snapshot object stores each value under its H/M field id, so the value is `source[hId]` /
// `source[mId]` (hId is `cat + 'H'`, mId `cat + 'M'`; kept explicit for grep-ability). HM_PAIRS lives in
// paycalc-format.js (paycalc-fill-year.js needs it, and this module's import chain reaches the gstatic SDK,
// so it cannot load in Node); import it from there.
import { HM_PAIRS, HOURS_LABELS } from './paycalc-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
/** @typedef {import('./paycalc-roster-suggestions.js').RosterSuggestion} RosterSuggestion */
/** @typedef {import('./paycalc-roster-suggestions.js').RosterDay} RosterDay */

// ── RENDER CACHE ──────────────────────────────────────────────────────────────
// Avoids the parse+layout cost of innerHTML when the rendered string is identical
// (e.g. period change → multiple upstream calls with no change in field values).
/** @type {string|null} */ let _lastRosterRowsHtml = null;

/**
 * Formats hours+minutes as a compact string: "7h 30m", "7h", or "30m".
 * @param {number|string} h
 * @param {number|string} m
 */
function fmtH(h, m) {
  if (h && m) return `${h}h ${m}m`;
  if (h)      return `${h}h`;
  return `${m}m`;
}

/**
 * Maps a suggestion category to a confidence badge descriptor.
 * Returns null for base-roster rows — no badge needed when the source is the
 * scheduled rota. Badges only appear when the source or certainty is non-obvious.
 * @param {string} cat
 * @param {unknown} fromOv  read for its truth only
 * @param {number} [estimateHours] the hours of a DEFAULT inside this row's figure — 8 for an untimed
 *        Other rest day, 7 for a bare Training day on a bank holiday — or 0 when there is none
 */
export function _confBadge(cat, fromOv, estimateHours = 0) {
  // A defaulted Other rest-day means this bucket's figure INCLUDES an 8h guess — never let the row claim
  // "Recorded change"/"Possible overtime" for an estimate the member must correct. The default routes by day
  // (BH → bhOt, else rdw; an Other day on 25/26 December is priced as the day underneath), so the flag is
  // PER BUCKET and follows the minutes. A bare Training
  // day on a bank holiday is the 7h default (owner decision), in the bh bucket, and says so the same way.
  if (estimateHours) {
    return { text: `Includes ${estimateHours === 8 ? 'an' : 'a'} ${estimateHours}h estimate — check`, cls: 'conf-possible' };
  }
  if (cat === 'ot' || cat === 'bhOt') return { text: 'Possible overtime', cls: 'conf-possible' };
  if (cat === 'rdw' || fromOv)        return { text: 'Recorded change',   cls: 'conf-recorded' };
  return null;
}

/**
 * Populates the collapsible day list with the individual shifts behind the suggestion.
 * @param {RosterDay[]} days
 */
function renderRosterDayList(days) {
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

/**
 * Fills a single H/M field pair if NEITHER box was typed by the member (each blank or previously
 * roster-filled).
 * @param {string} hId
 * @param {string} mId
 * @param {any} hVal
 * @param {any} mVal
 */
function _suggestIfBlank(hId, mId, hVal, mVal) {
  const elH = /** @type {HTMLInputElement} */ (document.getElementById(hId));
  const elM = /** @type {HTMLInputElement} */ (document.getElementById(mId));
  if (!elH || !elM) return;
  // Nothing to suggest when the engine reports zero for BOTH hours and minutes: undetected categories are
  // numeric 0, not null, and a gold "0" would look like a confirmed "none" where the engine has no
  // information. A real 0-in-one-field pairing (5h 0m, 0h 30m) still passes.
  if ((hVal == null || hVal === 0) && (mVal == null || mVal === 0)) return;
  // ONE PAIR, ONE AUTHOR. The hours and minutes boxes are one figure: filled independently, a payslip saved
  // as 8h 0m (reloading as "8" beside a BLANK minutes box) took the calendar's 30 and priced 8h 30m — a
  // figure neither the member nor the calendar gave. If the member typed either box, the pair is theirs.
  const hEdited = elH.value !== '' && !elH.classList.contains('roster-suggested');
  const mEdited = elM.value !== '' && !elM.classList.contains('roster-suggested');
  if (hEdited || mEdited) return;
  if (hVal != null) {
    elH.value = hVal ?? '';
    elH.classList.add('roster-suggested');
  }
  if (mVal != null) {
    elM.value = minutesFieldText(mVal);   // "00", not "0" — display only; the stored value is unchanged
    elM.classList.add('roster-suggested');
  }
}

// ── SNAP PERSISTENCE ──────────────────────────────────────────────────────────

/**
 * Per-period localStorage key for the last roster snapshot used for auto-fill.
 * @param {number|string} pNum
 */
export const snapKey = pNum => `${pcPrefix()}snap_${pNum}`;

/**
 * Saves the suggestion values that were just applied so that loadPeriodData can restore
 * the roster-suggested class on those fields after a page reload.
 * @param {number|string} pNum
 * @param {any} s
 */
function _saveRosterSnap(pNum, s) {
  try {
    paySet(snapKey(pNum), JSON.stringify({
      satH: s.satH, satM: s.satM, sunH: s.sunH, sunM: s.sunM,
      bhH: s.bhH, bhM: s.bhM, bhOtH: s.bhOtH, bhOtM: s.bhOtM,
      otH: s.otH, otM: s.otM, rdwH: s.rdwH, rdwM: s.rdwM,
      boxH: s.boxH, boxM: s.boxM,
    }));
  } catch { /* storage refused: the hours are saved apart; only their calendar mark is lost */ }
}

/**
 * Merges just these pairs into the snapshot, leaving every other category's entry as it was.
 * @param {number|string} pNum
 * @param {{ hId: string, mId: string, hVal: any, mVal: any }[]} pairs
 */
function _mergeRosterSnap(pNum, pairs) {
  try {
    const snap = JSON.parse(lsGet(snapKey(pNum)) || '{}');
    for (const { hId, mId, hVal, mVal } of pairs) { snap[hId] = hVal ?? ''; snap[mId] = mVal ?? ''; }
    paySet(snapKey(pNum), JSON.stringify(snap));
  } catch { /* storage refused or a corrupt snapshot: only the calendar mark is lost */ }
}

/**
 * Re-record which SAVED figures came from the calendar: the gold pairs on screen, at the values the payslip
 * now holds. Call it straight after a period is saved, so the snapshot describes the saved blob. An edit
 * saves every box, gold ones included (implicit acceptance — paycalc.md), so this is the moment a figure the
 * background refresh only SHOWED becomes saved; a pair the member typed over drops out, so it can never be
 * taken for the calendar's later. Read back from storage rather than the boxes, so a save that failed changes
 * nothing here.
 * @param {number} pNum
 */
export function recordCalendarFigures(pNum) {
  const { data } = readSavedPeriod(pNum);
  if (!data) return;
  /** @type {Record<string, any>} */ const snap = {};
  for (const { hId, mId } of HM_PAIRS) {
    const gold = [hId, mId].some(id => document.getElementById(id)?.classList.contains('roster-suggested'));
    if (gold) { snap[hId] = data[hId] ?? 0; snap[mId] = data[mId] ?? 0; }
  }
  try { paySet(snapKey(pNum), JSON.stringify(snap)); } catch { /* storage refused: only the calendar mark is lost */ }
}

/** Re-adds roster-suggested to any field whose current value still matches the last
 *  roster snapshot. Called immediately after writeFormData in loadPeriodData so that
 *  _suggestIfBlank can update those fields when Firestore returns new data.
 * @param {number|string} pNum
 */
export function _restoreRosterSuggested(pNum) {
  let snap;
  try { const raw = lsGet(snapKey(pNum)); if (raw) snap = JSON.parse(raw); } catch { /* unreadable or corrupt: nothing is marked */ }
  if (!snap) return;
  for (const { hId, mId } of HM_PAIRS) {
    const hVal = snap[hId], mVal = snap[mId];
    const elH = /** @type {HTMLInputElement} */ (document.getElementById(hId));
    const elM = /** @type {HTMLInputElement} */ (document.getElementById(mId));
    if (!elH || !elM) continue;
    // A 0/0 pair is the calendar suggesting NOTHING, and the snapshot stores one for every category
    // it had no hours for — so a blank minutes box matched it and came back gold on every reload,
    // with "📅 Hours from calendar" under hand-typed hours.
    if (!(+hVal > 0) && !(+mVal > 0)) continue;
    // Hours compare as writeFormData writes them (`d.satH || ''`): a snapped 0 — the hours half of a 0h 30m
    // fill — is a REAL roster suggestion, and a saved 0 comes back as a BLANK box, so it matches ''. Compared
    // with String(0) a sub-hour fill came back with its minutes gold beside a plain hours box — the hours
    // twin of the minutes case below.
    if (elH.value === (hVal ? String(hVal) : '')) elH.classList.add('roster-suggested');
    // Minutes compare in their DISPLAY form, the same expression as writeFormData's `mins`: a restored 5
    // shows as "05" (minutesFieldText), and a saved 0 as BLANK (the bare minutesFieldText(0) is "00"), so the
    // two cannot disagree.
    if (elM.value === (mVal ? minutesFieldText(mVal) : '')) elM.classList.add('roster-suggested');
  }
}

// ── ROSTER HINT BAR ───────────────────────────────────────────────────────────

/** One row of the bar: a category the calendar has hours for.
 *  @typedef {{ cat: string, icon: string, h: number, m: number, count: number, fromOv: unknown, label: string }} HintRow */

/** Render the roster hint bar for the currently selected period. */
export function updateRosterHint() {
  const card = document.getElementById('rosterHintBar');
  if (!card) return;

  const p = viewedPeriod();
  if (!p) { card.style.display = 'none'; return; }

  const s = _suggestionOrNone(p, getLoggedMember());
  // A "none" answer is drawn only when there is a stale figure for Replace to CLEAR.
  if (!s || (s.none && ![...CLEARABLE_CATS].some(_hasEntry))) { card.style.display = 'none'; return; }

  const state = getOverridesFetchState(p);
  showStateBadge(state);
  const rows = document.getElementById('rosterRows');
  if (rows) {
    // The rows whose figure is the calendar's and not saved — the one derivation the boxes' dashed edge and the save
    // line's count use (paycalc-calendar-figures.js), so the three never disagree.
    const unsaved = unsavedCalendarCats(p.num);
    redrawRows(rows, hintRows(s).map(r => rowHtml(r, estimateHours(s, r.cat), unsaved)).join('')
      || (s.none ? '<p class="roster-none-note">Your calendar has no Saturday, Sunday or bank holiday shifts on this payslip.</p>' : ''));
  }
  const hintTextEl = document.getElementById('rosterHintText');
  if (hintTextEl) {
    hintTextEl.textContent = state === 'loaded'
      ? 'Likely special-rate hours only — Saturday, Sunday, bank holidays, overtime, Rest Day Working and Boxing Day. Check against what you actually worked.'
      : 'Your usual shift pattern only — the changes recorded on your calendar haven’t loaded yet. Special-rate hours only; check against what you actually worked.';
    // "Contracted hours are already in basic pay" is the card's own opening line, just above, so it is not said twice.
  }
  updateFillButton(p.num, s, state === 'loaded');

  const daysToggle = document.getElementById('rosterDaysToggle');
  if (daysToggle) daysToggle.style.display = s.days.length ? '' : 'none';
  renderRosterDayList(s.days);
  card.style.display = '';
}

/** Whether the figures count the recorded changes, or the pattern alone. @param {string} state `getOverridesFetchState`'s */
function showStateBadge(state) {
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
function hintRows(s) {
  return [
    // The Hours rows' own emoji and titles (HOURS_LABELS), so a row here names the box it fills —
    // 🏦 is the ? panel's pension, not a bank holiday.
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
const estimateHours = (s, cat) => s.defaulted8h?.[cat] ? 8 : s.defaulted7h?.[cat] ? 7 : 0;

/** The minutes in a category's two boxes, or null when both are blank — by the price's own reader: "7h30" prices
 *  nothing, so it matches nothing. @param {string} cat */
function enteredMinutes(cat) {
  if (!_hasEntry(cat)) return null;
  const { h, m } = hmPair(cat + 'H', cat + 'M');
  return h * 60 + m;
}

/**
 * What a row says and wears, by how its boxes stand to the calendar's figure.
 *
 * The meta column is a wrapping flex row (paycalc.css .roster-row-meta), so its text and the chip are
 * SIBLINGS with no typed separator: when the column is too narrow, the chip drops to its own line
 * whole, with no " · " left dangling.
 * @param {HintRow} r @param {number} estimateH @param {ReadonlySet<string>} unsaved
 * @returns {{ state: string, total: string, meta: string, mark: string, action: string }}  `state` and `mark`: the
 *   row's extra class, and its ✓ or →
 */
function rowLook(r, estimateH, unsaved) {
  const entered  = enteredMinutes(r.cat);
  const calendar = fmtH(r.h, r.m);
  const days     = `<span>${r.count === 1 ? '1 day' : `${r.count} days`}</span>`;
  const conf     = _confBadge(r.cat, r.fromOv, estimateH);
  const confHtml = conf ? `<span class="conf-badge ${conf.cls}">${conf.text}</span>` : '';
  const arrow    = '<span class="roster-cat-arrow" aria-hidden="true">→</span>';

  if (entered === null) return { state: '', total: calendar, meta: days + confHtml, mark: arrow, action: 'fill these hours from your calendar' };
  if (entered !== r.h * 60 + r.m) return {
    state: ' roster-row--differs',
    total: `${fmtH(Math.floor(entered / 60), entered % 60).replace(' ', '\u00a0')} entered`,   // at larger text "entered" may wrap, "16h 30m" never
    meta: `<span>Calendar: ${calendar}</span>${confHtml}`,
    mark: '<span class="roster-cat-arrow roster-cat-arrow--differs" aria-hidden="true">→</span>',
    action: 'use the calendar values',
  };
  // A figure that holds a DEFAULT says so when it matches too: matching the calendar does not
  // make it a record, and this is the state the page reaches by itself on view. The other chips
  // only describe a figure still to be checked against the calendar, so the calm ✓ drops them.
  const estimate = estimateH ? confHtml : '';
  // THE FOURTH TILE (owner decision): the calendar's figure is in the boxes and counted, and NOT
  // saved — viewing saves nothing (invariant 11). Selecting the row fills it, which saves it.
  if (unsaved.has(r.cat)) return {
    state: ' roster-row--unsaved', total: calendar, meta: `${days}<span class="roster-row-unsaved">Suggested, not saved</span>${estimate}`,
    mark: arrow, action: 'select to save the figures from your calendar',
  };
  return { state: ' roster-row--matched', total: calendar, meta: days + estimate,
    mark: '<span class="roster-cat-match" aria-hidden="true">✓</span>', action: 'matches your calendar' };
}

/**
 * THE ROW'S NAME IS WHAT IT SHOWS, then what pressing it does (WCAG 2.5.3 Label in Name; axe checks
 * it): a voice user says what they see, so the name comes from the row's own text, and `action` adds
 * the part only the ✓ or → said, in a visually hidden phrase at the end.
 * @param {HintRow} r @param {number} estimateH @param {ReadonlySet<string>} unsaved
 */
function rowHtml(r, estimateH, unsaved) {
  const { state, total, meta, mark, action } = rowLook(r, estimateH, unsaved);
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
 * Rewriting the rows destroys the button that had focus — a row filled from the keyboard — and
 * drops the keyboard on the page body; it goes back to that category's new row.
 * @param {HTMLElement} rows @param {string} body
 */
function redrawRows(rows, body) {
  if (body === _lastRosterRowsHtml) return;
  const active = /** @type {Element|null} */ (document.activeElement ?? null);
  const focusedCat = active && rows.contains?.(active) ? active.closest('[data-cat]')?.getAttribute('data-cat') : null;
  rows.innerHTML = body;
  _lastRosterRowsHtml = body;
  if (focusedCat) /** @type {HTMLElement|null} */ (rows.querySelector(`[data-cat="${focusedCat}"]`))?.focus({ preventScroll: true });
}

/**
 * Nothing fillable → the button says so and refuses, instead of sitting enabled over an empty list and
 * doing nothing when tapped: an enabled control that no-ops is indistinguishable from a broken one.
 *
 * But "nothing to fill" is not "nothing to DO", and two states need the button most:
 *
 *   1. There is something to CLEAR — a bank holiday taken off the roster leaving a stale 7h: the
 *      calendar's answer is zero for every category, so `fillable` is false, but the button exists
 *      to remove it.
 *   2. The recorded shift changes have NOT loaded. Then zero is the absence of an answer, a disabled
 *      "Nothing to fill this payslip" states a fact the app has not established, and the
 *      tap-retries-the-fetch recovery would be unreachable in exactly the state it was written for.
 *
 * So: refuse only when the data is complete AND there is nothing to write AND nothing to remove.
 * @param {number} pNum @param {RosterSuggestion} s @param {boolean} loaded the recorded changes are in `s`
 */
function updateFillButton(pNum, s, loaded) {
  const fillBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('fillFromRosterBtn'));
  if (!fillBtn) return;
  const byId = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (s));   // a figure by its field id
  const inCalendar = (/** @type {string} */ cat) => [cat + 'H', cat + 'M'].some(id => (Number(byId[id]) || 0) > 0);
  const cats = HM_PAIRS.map(hm => hm.cat);
  // Only the categories a Replace may actually clear count as work to do — the same set the
  // clear itself is scoped to, so the button can never promise a removal that will not happen.
  const clearable = [...CLEARABLE_CATS].some(cat => _hasEntry(cat) && !inCalendar(cat));
  const nothing = loaded && !cats.some(inCalendar) && !clearable;
  // …and BUSY while a tap's own fetch is in flight: a refresh meanwhile — every
  // keystroke in an hours box asks for one — re-enabled the button, and the in-flight guard then
  // swallowed the next tap without a word: the enabled control that no-ops, back again.
  fillBtn.disabled = nothing || _fillInFlight;
  // "Replace" promises to replace the MEMBER'S figures, so it asks what is theirs — never the gold boxes
  // the background refresh only shows (`_hasMembersOwn`). `clearable` above keeps reading the boxes.
  fillBtn.textContent = nothing ? 'Nothing to fill this payslip'
    : _hasMembersOwn(pNum, cats) ? 'Replace with calendar values' : 'Fill from calendar';
}

/**
 * Show (or hide) a notice when the logged-in member started mid-period,
 * explaining that their contracted hours have been pro-rated.
 * @param {Period|null|undefined} p - Current period object.
 */
export function updateJoinerNotice(p) {
  const el = document.getElementById('joinerNotice');
  if (!el || !p) return;
  const member = getLoggedMember();
  if (!member?.startDate || member.startDate <= p.start || member?.noProRate) { el.style.display = 'none'; return; }
  // Before they joined: the £0.00 above is right, and looked like a fault.
  if (member.startDate > p.cutoff) {
    el.textContent = `📅 You ${member.startDate > new Date() ? 'start' : 'started'} on ${fdLong(member.startDate)}, after the dates this payslip covers, so there is nothing to estimate here.`;
    el.style.display = '';
    return;
  }
  // The same count the pay factor uses (clock-change-safe) — never a second copy of it.
  const { daysEmployed, totalDays } = proRateDays(member.startDate, p.start, p.cutoff);
  // Nothing was scaled — a start the count treats as the whole period (the Monday after the period's
  // opening Sunday) — so there is nothing to explain; it read "140 of 140 … 28 of 28 days".
  if (daysEmployed >= totalDays) { el.style.display = 'none'; return; }
  const proRated     = getEffectiveContr(p);
  const base         = getContr(p);
  const startFmt     = fdLong(member.startDate);
  el.textContent = `📅 You joined on ${startFmt}. For this period: contracted hours ${proRated} of ${base}, London Allowance and pension contribution scaled to ${daysEmployed} of ${totalDays} days.`;
  el.style.display = '';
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
  // Said to a screen reader, and the arrow (`.disclosure-arrow`) turns over by it: one state, drawn and said.
  btn.setAttribute('aria-expanded', String(opening));
}

/** Removes the roster-suggested highlight from all hour input fields. */
export function clearRosterSuggestedAll() {
  document.querySelectorAll('.hhmm-field input.roster-suggested')
    .forEach(el => el.classList.remove('roster-suggested'));
}

// ── FILL LOGIC ────────────────────────────────────────────────────────────────

/**
 * Applies a suggestion object to all H/M field pairs.
 * force=false (default): skips fields already manually entered.
 * force=true: overwrites all fields but the rows in `keep` — used by the "Replace with calendar values" button.
 * @param {any} s
 * @param {boolean} [force]
 * @param {{ clearZeros?: boolean, keep?: Set<string>|null }} [o] keep — the rows left exactly as they are (`_rowsToKeep`)
 */
export function _applyRosterSuggestion(s, force = false, { clearZeros = false, keep = null } = {}) {
  // Count what was actually WRITTEN: "✓ Filled" after a tap that wrote nothing turns "nothing to fill this
  // payslip" (true, diagnosable) into "the button doesn't work" (undiagnosable).
  const written = [], cleared = [], kept = [];
  for (const { hId, mId, cat } of HM_PAIRS) {
    const hVal = s[hId], mVal = s[mId];
    // A row the answer may not touch (`_rowsToKeep`); `kept` names those it had a figure for, for the receipt.
    if (keep?.has(cat)) { if (_hasFigure(hVal, mVal)) kept.push(cat); continue; }
    // A CALENDAR FIGURE THE CALENDAR NO LONGER GIVES. When a record moves CATEGORY (a plain shift on a
    // Saturday off now prices as a rostered Saturday, not RDW; on a rest-day bank holiday as Bank Holiday
    // Rostered, not Bank Holiday Overtime), a payslip filled before keeps its old figure in the old box,
    // still gold, while the new box fills: the same hours twice. On COMPLETE data, a box the calendar filled
    // and nobody has touched (still gold) is cleared when the calendar's answer for it is now nothing, in ANY
    // category and on the background refresh too. A hand-typed figure is never gold, so CLEARABLE_CATS below
    // still protects it.
    if (clearZeros && (hVal == null || hVal === 0) && (mVal == null || mVal === 0)) {
      const elH = /** @type {HTMLInputElement} */ (document.getElementById(hId));
      const elM = /** @type {HTMLInputElement} */ (document.getElementById(mId));
      if (elH && elM && _calendarOwns(elH, elM)) {
        elH.value = ''; elM.value = '';
        elH.classList.remove('roster-suggested');
        elM.classList.remove('roster-suggested');
        cleared.push(cat);
        continue;
      }
    }
    if (force) {
      const elH = /** @type {HTMLInputElement} */ (document.getElementById(hId));
      const elM = /** @type {HTMLInputElement} */ (document.getElementById(mId));
      if (!elH || !elM) continue;
      // A zero category is TWO different answers: "the engine knows nothing" (never write — a gold 0 would
      // dress no-information up as a confirmed none) versus "the calendar says NONE" (a shift removed in
      // admin, whose stale 7h a Replace must be able to take down to nothing). On an explicit Replace with
      // FULLY-LOADED calendar data, zero IS the calendar's answer: clear the field. clearZeros is the
      // caller's assertion the data is complete — never set in the base-only state, where the missing record
      // might be exactly the hours on screen.
      if ((hVal == null || hVal === 0) && (mVal == null || mVal === 0)) {
        if (clearZeros && CLEARABLE_CATS.has(cat) && (elH.value.trim() !== '' || elM.value.trim() !== '')) {
          elH.value = ''; elM.value = '';
          elH.classList.remove('roster-suggested');
          elM.classList.remove('roster-suggested');
          cleared.push(cat);
        }
        continue;
      }
      elH.value = hVal ?? '';
      elM.value = minutesFieldText(mVal);
      elH.classList.add('roster-suggested');
      elM.classList.add('roster-suggested');
      written.push(cat);
    } else {
      _suggestIfBlank(hId, mId, hVal, mVal);
    }
  }
  // THE SNAPSHOT DESCRIBES WHAT IS SAVED. It is how a reload tells a saved figure that came from the calendar
  // (gold, and free to follow it) from one the member typed. An explicit fill is saved straight after, so it
  // writes the lot. The background refresh on view saves NOTHING (invariant 11) — the snapshot included:
  // moving a saved figure's entry made a payslip saved at 8h, whose calendar later said 16h, show 16 on one
  // visit and 8 on the next; adding pairs filled from BLANK wrote pay data on a mere look (a
  // "Roster-suggested figures" entry offered for download and asked about on restore). A member's next edit
  // is saved by autosave, which records the gold pairs it saved (`recordCalendarFigures`).
  if (force) _snapFill(currentPeriodNum(), s, keep, written);
  return { written, cleared, kept };
}

/** Does the calendar's answer hold a figure for a pair? @param {unknown} hVal @param {unknown} mVal */
const _hasFigure = (hVal, mVal) => (Number(hVal) || 0) > 0 || (Number(mVal) || 0) > 0;

/**
 * Record an explicit fill in the snapshot: the whole answer — or, when rows were KEPT, only the rows written,
 * so a kept figure's entry stays what was saved.
 * @param {number} pNum @param {Record<string, unknown>} s @param {Set<string>|null} keep @param {string[]} written
 */
function _snapFill(pNum, s, keep, written) {
  if (!keep) { _saveRosterSnap(pNum, s); return; }
  _mergeRosterSnap(pNum, HM_PAIRS.filter(hm => written.includes(hm.cat))
    .map(({ hId, mId }) => ({ hId, mId, hVal: s[hId], mVal: s[mId] })));
}

/**
 * The rows an answer that is NOT COMPLETE (cached, failed, refused, late) leaves exactly as they are. The usual
 * pattern cannot know a Saturday was annual leave or a rest day was worked, so it fills a blank row and
 * replaces nothing. On a look: any row holding a figure — one restored from the saved payslip may have come
 * from complete data, and the next keystroke would save whatever stood in its place. On the single Fill: a row
 * holding a figure of the member's own, typed or saved (`_hasMembersOwn`, the rule that words the button
 * "Replace"), so a suggestion nothing has saved yet is still written, and saved by the press.
 * @param {number} pNum @param {boolean} [fill] the single Fill, not the background refresh
 * @returns {Set<string>} HM_PAIRS `cat`s
 */
function _rowsToKeep(pNum, fill = false) {
  return new Set(HM_PAIRS.map(hm => hm.cat).filter(cat => _hasEntry(cat) && (!fill || _hasMembersOwn(pNum, [cat]))));
}

/**
 * Categories whose ABSENCE the calendar can actually assert — and therefore the only ones an explicit Replace
 * may CLEAR.
 *
 * Saturday, Sunday, bank holiday and Boxing Day are resolved from the ROSTER: if you are not rostered that
 * day, zero is a fact about your week.
 *
 * Overtime, RDW and bank-holiday overtime exist ONLY where a shift change was recorded, so zero means
 * "nothing on record", never "you worked none" — and the row is not even rendered at zero, so nothing on
 * screen warns the figure is at risk. Clearing them once destroyed 3h45m of overtime a member had typed from
 * their own notes. Failing to clear costs a manual deletion the member can see; clearing wrongly destroys
 * real money quietly, and the two are not close enough to trade.
 */
const CLEARABLE_CATS = new Set(['sat', 'sun', 'bh', 'box']);

/** Is this pair the calendar's own figure — something in it, and every filled box still gold?
 *  @param {HTMLInputElement} elH @param {HTMLInputElement} elM */
function _calendarOwns(elH, elM) {
  const filled = [elH, elM].filter(el => el.value.trim() !== '');
  return filled.length > 0 && filled.every(el => el.classList.contains('roster-suggested'));
}

/** Has the member typed anything into this category's hours or minutes box? @param {string} cat */
function _hasEntry(cat) {
  const h = /** @type {HTMLInputElement} */ (document.getElementById(cat + 'H'))?.value.trim() ?? '';
  const m = /** @type {HTMLInputElement} */ (document.getElementById(cat + 'M'))?.value.trim() ?? '';
  return h !== '' || m !== '';
}

/**
 * Does any of these categories hold a figure of the MEMBER'S — typed (a box that is not gold), or saved? The gold
 * boxes are the calendar's display-only suggestion (`refreshFromCalendarInBackground`), so the boxes alone cannot
 * say: a payslip with nothing saved would read "Replace with calendar values" over its own suggestion. Storage is read ONLY when no box holds a typed figure — a keystroke drops its pair's gold
 * first, so typing a figure never reads it; EMPTYING the last typed box does, so the label is refreshed only after
 * that keystroke's save has landed (paycalc-app.js → autosave). A saved period that cannot
 * be read counts as entered: something may be there, and the save line already says anything typed replaces it.
 * @param {number} pNum @param {string[]} cats @returns {boolean}
 */
function _hasMembersOwn(pNum, cats) {
  const typed = cats.some(cat => [cat + 'H', cat + 'M'].some(id => {
    const el = /** @type {HTMLInputElement|null} */ (document.getElementById(id));
    return !!el && el.value.trim() !== '' && !el.classList.contains('roster-suggested');
  }));
  if (typed) return true;
  const saved = readSavedPeriod(pNum);
  if (saved.error) return true;
  const d = saved.data;
  return !!d && cats.some(cat => (Number(d[cat + 'H']) || 0) > 0 || (Number(d[cat + 'M']) || 0) > 0);
}

/**
 * The calendar's answer, with its NOTHING spelled out. `getRosterSuggestion` returns null when a payslip
 * holds no special-rate day at all, and the card and Replace read null as "nothing to do" — so a bank holiday
 * taken off the roster leaving its 7h behind was unclearable for anyone with nothing ELSE special on that
 * payslip (a fixed weekday line). On COMPLETE data that null IS the calendar answering "none", so it is
 * answered with zeros the clear can act on. On base-only it stays null — the rule `clearZeros` already keeps.
 * @param {Period} p @param {TeamMember|null|undefined} member
 * @returns {RosterSuggestion|null}
 */
function _suggestionOrNone(p, member) {
  const s = getRosterSuggestion(p, member);
  if (s || getOverridesFetchState(p) !== 'loaded') return s;
  return {
    satH: 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0, rdwH: 0, rdwM: 0, boxH: 0, boxM: 0,
    satCount: 0, sunCount: 0, bhCount: 0, bhOtCount: 0, otCount: 0, rdwCount: 0, boxCount: 0,
    satFromOv: false, sunFromOv: false, bhFromOv: false, bhOtFromOv: false, boxFromOv: false, rdwFromOv: false,
    defaulted8h: {}, defaulted7h: {}, memberName: member?.name ?? '', days: [], none: true,
  };
}

/**
 * Fills only the named category's hours from the current roster suggestion.
 * Force-fills because a row tap is an explicit user action.
 * @param {string} cat - Category key (e.g. 'sat', 'rdw').
 * @param {Function} autosave - Coordinator autosave callback.
 */
export function fillCategoryFromRoster(cat, autosave) {
  const p = viewedPeriod();
  if (!p) return;
  const s = getRosterSuggestion(p, getLoggedMember());
  if (!s) return;
  const pair = HM_PAIRS.find(hm => hm.cat === cat);
  if (!pair) return;
  const { hId, mId } = pair;
  const byId = /** @type {Record<string, number>} */ (/** @type {unknown} */ (s));   // a figure by its field id
  const hVal = byId[hId], mVal = byId[mId];
  const elH = /** @type {HTMLInputElement} */ (document.getElementById(hId));
  const elM = /** @type {HTMLInputElement} */ (document.getElementById(mId));
  if (elH && elM && hVal != null) {
    elH.value = String(hVal);
    elM.value = minutesFieldText(mVal);
    elH.classList.add('roster-suggested');
    elM.classList.add('roster-suggested');
    // Merge this category into the existing snapshot so reload can restore the
    // roster-suggested class for just these fields (without clobbering other fields).
    _mergeRosterSnap(currentPeriodNum(), [{ hId, mId, hVal, mVal }]);
  }
  autosave();
  // Programmatic value changes don't fire the input listeners — refresh the
  // roster card so the tapped row flips from "→ Fill" to "✓ matched".
  updateRosterHint();
}

/**
 * The background calendar refresh a period change starts, beside the single Fill's own stale-fetch guard
 * below. DISPLAY-ONLY (owner decision; invariant 11): the suggestion feeds the live £ but is NOT saved, or
 * merely VIEWING a payslip would count it as "entered" for HPP, the year so far and back pay. Saving needs an
 * explicit act: typing anything (autosave takes the gold values with it) or the Fill from calendar buttons.
 * @param {Period} p - the payslip the fetch is for
 * @param {string} memberName
 * @param {{ calculate: () => void, touchedSinceFetch: () => boolean, loadWasCorrupt: () => boolean }} coordinator
 *   touchedSinceFetch — the member typed into or cleared an hours field while the fetch was in
 *   flight; loadWasCorrupt — the payslip's saved blob was unreadable (paycalc-app.js says why).
 *   Both are read when the fetch ANSWERS, not when it starts.
 * @returns {Promise<void>}
 */
export function refreshFromCalendarInBackground(p, memberName, { calculate, touchedSinceFetch, loadWasCorrupt }) {
  const fetchedPNum = p.num;
  return fetchOverridesForPeriod(p, memberName).then(status => {
    if (status === 'cancelled') return;
    // The member switched period before the fetch resolved: nothing of the old one's lands here.
    if (currentPeriodNum() !== fetchedPNum) return;
    updateRosterHint(); // display-only refresh of the hint bar — always safe
    // In-flight edits win: a cleared auto-fill would otherwise be silently reinstated. The latest
    // calendar data still shows in the hint bar above, so they can tap "Fill from calendar".
    if (touchedSinceFetch()) return;
    // Never over a CORRUPT period's blob; the hint bar above still refreshed, so "Fill from calendar"
    // — an explicit action — can replace it.
    if (loadWasCorrupt()) return;
    const refreshP = periodByNum(fetchedPNum);
    if (!refreshP) return;
    // Through `_suggestionOrNone`, like the card and the single Fill: on the server's complete answer, a payslip
    // with NO special-rate day is the calendar answering "none", and the stale gold figure it leaves (an RDW
    // deleted in Admin since the payslip was filled) must come off the screen too. Asked raw, that null would leave
    // the figure priced and the card hidden (RDW is not one Replace may clear), so nothing on screen would say
    // the calendar disagreed.
    const s = _suggestionOrNone(refreshP, getLoggedMember());
    // clearZeros on the server's complete answer only: a gold figure the calendar no longer gives is
    // taken off the screen (never saved — this refresh saves nothing), so a record that moved
    // category is not counted twice (`_calendarOwns`). On any other answer a gold figure does NOT follow
    // the calendar: only blank rows are filled (`_rowsToKeep`).
    const complete = status === 'loaded';
    if (s) { _applyRosterSuggestion(s, false, { clearZeros: complete, keep: complete ? null : _rowsToKeep(fetchedPNum) }); calculate(); updateRosterHint(); }   // the hint again AFTER the fill
  });
}

/** A tap-triggered recorded-changes fetch is in flight — a second tap must not start another fill. */
let _fillInFlight = false;

/**
 * Fills ALL categories from the current roster suggestion, overwriting existing values.
 * @param {Function} autosave - Coordinator autosave callback.
 */
export async function fillFromRoster(autosave) {
  if (_fillInFlight) return;
  const pNum = currentPeriodNum();
  const p = periodByNum(pNum);
  if (!p) return;
  const member = getLoggedMember();
  // Second chance for the shift-changes fetch: on a poor signal the period-change fetch can fail silently,
  // and a base-only fill misses exactly the RECORDED CHANGES the member wanted. The tap is an explicit "give
  // me the calendar", so try once more; a failure, or no answer in FETCH_TIMEOUT_MS (a connection that is up
  // but silent would hold the button for ever), falls through to base-only. Every
  // state read here names THIS payslip: while the year fill runs, the last fetch is another payslip's, and
  // "loaded" alone would price this one from its changes.
  if (getOverridesFetchState(p) !== 'loaded' && member?.name) {
    const btn = /** @type {HTMLButtonElement|null} */ (document.getElementById('fillFromRosterBtn'));
    _fillInFlight = true;
    if (btn) btn.disabled = true;
    let res = 'base-only';
    try { res = await answerWithin(fetchOverridesForPeriod(p, member.name), FETCH_TIMEOUT_MS); } catch { /* base-only fallback */ }
    finally { _fillInFlight = false; if (btn) btn.disabled = false; }
    // THE PERIOD MAY HAVE CHANGED UNDER THE AWAIT. The fill writes into whatever form is on screen and saves
    // under currentPeriodNum(), so switching payslip mid-fetch would write period A's calendar into B as B's
    // hours. 'cancelled' is the fetch module saying the same (a newer period change superseded it). The
    // on-screen period's own path (onPeriodChange) owns the hint from here; repaint it for the button state.
    if (res === 'cancelled' || currentPeriodNum() !== pNum) { updateRosterHint(); return; }
  }
  const s = _suggestionOrNone(p, member);
  if (!s) return;
  // The take-home the result card shows BEFORE the fill, so the receipt can say what the fill did to it — read from
  // the card, either side, never worked out here (paycalc-calendar-figures.js, rule 6).
  const takeHome = () => document.getElementById('netDisplay')?.textContent ?? null;
  const before = takeHome();
  // clearZeros only when the calendar data is COMPLETE: clearing on base-only counts could
  // wipe real hours whose recorded changes simply failed to load (the inverse of the bug). And for the
  // same reason "Replace" replaces only on complete data: on the usual pattern alone the member's own
  // figures stay (`_rowsToKeep`), and the receipt says so.
  const complete = getOverridesFetchState(p) === 'loaded';
  const { written, cleared, kept } = _applyRosterSuggestion(s, true,
    { clearZeros: complete, keep: complete ? null : _rowsToKeep(pNum, true) });
  autosave();
  // Refresh row states (✓ matched) before the confirmation text swap below.
  updateRosterHint();
  const hint = document.getElementById('rosterHintText');
  if (hint) {
    const prev = hint.textContent;
    // The feedback states what HAPPENED, not what was attempted, and NAMES what was filled: the fill covers
    // special-rate hours only (contracted hours are already in basic pay), and a member expecting the whole
    // timesheet reads an unnamed "✓ Filled" as the button not working. No undo is offered, because there is
    // none: "Clear all entries" empties the WHOLE payslip, and what a Replace overwrote does not come back.
    // The take-home before and after it, as the result card shows them:
    // a fill of figures already counted leaves the £ where it was, and the receipt says so rather than nothing.
    const said = fillReceiptWords({
      written: written.map(c => HOURS_LABELS[c] ?? c), cleared: cleared.map(c => HOURS_LABELS[c] ?? c),
      kept: kept.map(c => HOURS_LABELS[c] ?? c), loaded: complete, before, after: takeHome(),
    });
    setStatus(hint, said);
    // …and to a screen reader, through a status region of its own: the paragraph above
    // is no live region, so a fill would be silent, and "Nothing to fill" would meet a press with nothing at all.
    // Cleared with the receipt, so the next fill is a change, and is announced.
    const live = document.getElementById('rosterFillStatus');
    setStatus(live, said);
    // Put back only while the receipt is still what shows: a payslip changed in those 8 seconds has
    // written its own hint, and the old payslip's text must not land over it. Eight seconds,
    // not four: the receipt carries a £ to read.
    setTimeout(() => { if (hint.textContent === said) hint.textContent = prev; if (live) live.textContent = ''; }, 8000);
  }
}
