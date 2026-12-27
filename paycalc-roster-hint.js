// @ts-check
/**
 * paycalc-roster-hint.js — Roster-assist hint bar UI for paycalc.html.
 *
 * Owns: the hint bar, its day list, the fills ("Fill from calendar", one row, and a period change's display-only
 *   refresh), the joiner's notice, and the snapshot of which saved figures came from the calendar.
 * Does NOT own: period arithmetic (paycalc-periods.js), override cache / suggestion
 *   engine (paycalc-roster-suggestions.js), calculation (paycalc-price-and-paint.js).
 */

import { currentPeriodNum, periodByNum, viewedPeriod } from './paycalc-periods.js';
import { getLoggedMember, getEffectiveContr } from './paycalc-settings.js';
import { getContr } from './paycalc-grade-setting.js';
import { getRosterSuggestion, getOverridesFetchState, fetchOverridesForPeriod, resetOverrides } from './paycalc-roster-suggestions.js';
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
// The special-rate categories and their hour/minute field ids: a suggestion or snapshot stores each value under its
// field id. From paycalc-format.js because this module's import chain reaches the gstatic SDK, so Node cannot load it.
import { HM_PAIRS, HOURS_LABELS } from './paycalc-format.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */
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

/** Put a calendar figure in a pair of boxes, gold: the ONE place a figure becomes the calendar's.
 *  @param {HTMLInputElement} elH @param {HTMLInputElement} elM @param {number} hVal @param {number} mVal */
function _writePair(elH, elM, hVal, mVal) {
  elH.value = String(hVal ?? '');
  elM.value = minutesFieldText(mVal);   // "00", not "0" — display only
  for (const el of [elH, elM]) el.classList.add('roster-suggested');
}

/** Empty a pair, and take its gold off. @param {HTMLInputElement} elH @param {HTMLInputElement} elM */
function _clearPair(elH, elM) {
  for (const el of [elH, elM]) { el.value = ''; el.classList.remove('roster-suggested'); }
}

/**
 * Fill one H/M pair if the member typed NEITHER box.
 * @param {HTMLInputElement} elH
 * @param {HTMLInputElement} elM
 * @param {any} hVal
 * @param {any} mVal
 */
function _suggestIfBlank(elH, elM, hVal, mVal) {
  // Zero for BOTH is no information, and a gold "0" would look like a confirmed "none". A 0 in one box (5h 0m) is real.
  if (!_hasFigure(hVal, mVal)) return;
  // ONE PAIR, ONE AUTHOR: filled independently, a typed 8h beside a blank minutes box takes the calendar's 30 and
  // prices 8h 30m, a figure nobody gave.
  const hEdited = elH.value !== '' && !elH.classList.contains('roster-suggested');
  const mEdited = elM.value !== '' && !elM.classList.contains('roster-suggested');
  if (!hEdited && !mEdited) _writePair(elH, elM, hVal, mVal);
}

// ── SNAP PERSISTENCE ──

/** The key of a payslip's last roster snapshot. @param {number|string} pNum */
export const snapKey = pNum => `${pcPrefix()}snap_${pNum}`;

/**
 * Save the suggestion just applied, so a reload can mark those fields as the calendar's again.
 * @param {number|string} pNum
 * @param {any} s
 */
function _saveRosterSnap(pNum, s) {
  const ids = HM_PAIRS.flatMap(({ hId, mId }) => [hId, mId]);
  paySet(snapKey(pNum), JSON.stringify(Object.fromEntries(ids.map(id => [id, s[id]]))));   // not kept, only the calendar mark is lost
}

/**
 * Merge just these pairs into the snapshot.
 * @param {number|string} pNum
 * @param {{ hId: string, mId: string, hVal: any, mVal: any }[]} pairs
 */
function _mergeRosterSnap(pNum, pairs) {
  try {
    const snap = JSON.parse(lsGet(snapKey(pNum)) || '{}');
    for (const { hId, mId, hVal, mVal } of pairs) { snap[hId] = hVal ?? ''; snap[mId] = mVal ?? ''; }
    paySet(snapKey(pNum), JSON.stringify(snap));
  } catch { /* a corrupt snapshot: only the calendar mark is lost */ }
}

/**
 * Re-record which SAVED figures came from the calendar: the gold pairs on screen, at the values the payslip now holds.
 * Call it straight after a period is saved: an edit saves every box, gold ones included (implicit acceptance —
 * paycalc.md), and a pair the member typed over drops out, so it is never taken for the calendar's later. Read back
 * from storage, so a save that failed changes nothing here.
 *
 * AND WHICH ROWS THE MEMBER EMPTIED (`none`): a 0, or a cleared box, saves as 0, which is what a row nobody touched saves
 * too. Unrecorded, the next visit put the calendar's hours back and the estimate with them (£65 for one Saturday).
 * @param {number} pNum @param {Iterable<string>} [touched] the rows typed in or cleared on this visit
 */
export function recordCalendarFigures(pNum, touched = []) {
  const { data } = readSavedPeriod(pNum);
  if (!data) return;
  const p = periodByNum(pNum), s = p ? getRosterSuggestion(p, getLoggedMember()) : null, emptied = new Set(touched), was = _emptied(pNum);
  /** @type {Record<string, any>} */ const snap = {}, /** @type {Record<string, number|null>} */ none = {};
  for (const { cat, hId, mId } of HM_PAIRS) {
    const gold = [hId, mId].some(id => document.getElementById(id)?.classList.contains('roster-suggested'));
    if (gold) { snap[hId] = data[hId] ?? 0; snap[mId] = data[mId] ?? 0; }
    if (data[hId] || data[mId]) continue;
    if (emptied.has(cat) && _given(s, cat)) none[cat] = p && getOverridesFetchState(p) === 'loaded' ? _given(s, cat) : null;
    else if (cat in was) none[cat] = was[cat];
  }
  if (Object.keys(none).length) snap.none = none;
  paySet(snapKey(pNum), JSON.stringify(snap));
}

/** The rows the member emptied, each with the minutes the calendar gave it then (null: its recorded changes were not in).
 *  @param {number} pNum @returns {Record<string, number|null>} */
function _emptied(pNum) {
  try { return JSON.parse(lsGet(snapKey(pNum)) || '{}').none ?? {}; } catch { return {}; }
}
/** The minutes the calendar gives a row. @param {Record<string, unknown>|null} s @param {string} cat */
const _given = (s, cat) => (Number(s?.[cat + 'H']) || 0) * 60 + (Number(s?.[cat + 'M']) || 0);
/** …and stays empty until the calendar's own figure for it changes, which is news. An answer that is not complete is no
 *  change. @param {number} pNum @param {Record<string, unknown>|null} s @param {boolean} complete */
const _stillEmptied = (pNum, s, complete) => Object.entries(_emptied(pNum))
  .filter(([cat, was]) => !_hasEntry(cat) && (!complete || was === null || was === _given(s, cat))).map(([cat]) => cat);

/** Mark as the calendar's every field whose value still matches the last snapshot. Called straight after
 *  writeFormData, so `_suggestIfBlank` can update those fields when Firestore answers.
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
    // A 0/0 pair is the calendar suggesting NOTHING, and the snapshot holds one for every such category: matched, it
    // would turn a blank minutes box gold beside hand-typed hours.
    if (!(+hVal > 0) && !(+mVal > 0)) continue;
    // Both compare in the form writeFormData writes them: a saved 0 comes back as a BLANK box, so a snapped 0 (half
    // of a 0h 30m or 5h 0m fill, a REAL suggestion) matches ''; and a 5 in the minutes box shows as "05".
    if (elH.value === (hVal ? String(hVal) : '')) elH.classList.add('roster-suggested');
    if (elM.value === (mVal ? minutesFieldText(mVal) : '')) elM.classList.add('roster-suggested');
  }
}

// ── ROSTER HINT BAR ──

/** One row of the bar: a category the calendar has hours for.
 *  @typedef {{ cat: string, icon: string, h: number, m: number, count: number, fromOv: unknown, label: string }} HintRow */

/** The class of a row whose saved figure is the calendar's. */
const MATCHED = ' roster-row--matched';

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
  // The one derivation the boxes' dashed edge and the save line's count use too, so the three never disagree.
  const unsaved = unsavedCalendarCats(p.num);
  const drawn = hintRows(s).map(r => ({ r, look: rowLook(r, estimateHours(s, r.cat), unsaved) }));
  const rows = document.getElementById('rosterRows');
  if (rows) {
    redrawRows(rows, drawn.map(({ r, look }) => rowHtml(r, look)).join('')
      || (s.none ? '<p class="roster-none-note">Your calendar has no Saturday, Sunday or bank holiday shifts on this payslip.</p>' : ''));
  }
  const hintTextEl = document.getElementById('rosterHintText');
  if (hintTextEl) {
    hintTextEl.textContent = state === 'loaded'
      ? 'Likely special-rate hours only, from your calendar. Check them against what you actually worked.'
      : 'Your usual shift pattern only — the changes recorded on your calendar haven’t loaded yet. Check it against what you actually worked.';
  }
  updateFillButton(p.num, s, state === 'loaded', drawn.length > 0 && drawn.every(({ look }) => look.state === MATCHED));

  const daysToggle = document.getElementById('rosterDaysToggle');
  if (daysToggle) daysToggle.style.display = s.days.length ? '' : 'none';
  renderRosterDayList(s.days);
  card.style.display = '';
}

/** Say whether the figures count the recorded changes. @param {string} state `getOverridesFetchState`'s */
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
const estimateHours = (s, cat) => s.defaulted8h?.[cat] ? 8 : s.defaulted7h?.[cat] ? 7 : 0;

/** The minutes in a category's two boxes, or null when both are blank — by the price's own reader, so text that prices
 *  nothing matches nothing. @param {string} cat */
function enteredMinutes(cat) {
  if (!_hasEntry(cat)) return null;
  const { h, m } = hmPair(cat + 'H', cat + 'M');
  return h * 60 + m;
}

/**
 * What a row says and wears, by how its boxes stand to the calendar's figure. The meta text and the chip are SIBLINGS
 * with no typed separator, so when the chip wraps no " · " is left dangling.
 * @param {HintRow} r @param {number} estimateH @param {ReadonlySet<string>} unsaved
 * @returns {{ state: string, total: string, meta: string, mark: string, action: string }}  `state` and `mark`: the
 *   row's extra class, and its ✓ or →
 */
function rowLook(r, estimateH, unsaved) {
  const entered  = enteredMinutes(r.cat);
  const calendar = fmtH(r.h, r.m);
  const whole    = (/** @type {string} */ hours) => hours.replace(' ', '\u00a0');   // at larger text the words around it may wrap, "16h 30m" never
  const days     = `<span>${r.count === 1 ? '1 day' : `${r.count} days`}</span>`;
  const conf     = _confBadge(r.cat, r.fromOv, estimateH);
  const confHtml = conf ? `<span class="conf-badge ${conf.cls}">${conf.text}</span>` : '';
  const arrow    = '<span class="roster-cat-arrow" aria-hidden="true">→</span>';

  if (entered === null) return { state: '', total: calendar, meta: days + confHtml, mark: arrow, action: 'fill these hours from your calendar' };
  if (entered !== r.h * 60 + r.m) return {
    state: ' roster-row--differs',
    total: `${whole(fmtH(Math.floor(entered / 60), entered % 60))} entered`,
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
function rowHtml(r, { state, total, meta, mark, action }) {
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
function redrawRows(rows, body) {
  if (body === _lastRosterRowsHtml) return;
  const active = /** @type {Element|null} */ (document.activeElement ?? null);
  const focusedCat = active && rows.contains?.(active) ? active.closest('[data-cat]')?.getAttribute('data-cat') : null;
  rows.innerHTML = body;
  _lastRosterRowsHtml = body;
  if (focusedCat) /** @type {HTMLElement|null} */ (rows.querySelector(`[data-cat="${focusedCat}"]`))?.focus({ preventScroll: true });
}

/**
 * Nothing fillable → the button says so and is disabled: an enabled control that no-ops looks broken. But "nothing to
 * fill" is not "nothing to DO". It stays enabled when there is something to CLEAR (a bank holiday taken off the roster
 * leaves a stale 7h), and while the recorded changes have NOT loaded: zero is then the absence of an answer, and the
 * tap retries the fetch.
 * @param {number} pNum @param {RosterSuggestion} s @param {boolean} loaded the recorded changes are in `s`
 * @param {boolean} matched every row carries its ✓, so a tap would change nothing: hidden, any focus going to "Show days".
 */
function updateFillButton(pNum, s, loaded, matched) {
  const fillBtn = /** @type {HTMLButtonElement|null} */ (document.getElementById('fillFromRosterBtn'));
  if (!fillBtn) return;
  const byId = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (s));   // a figure by its field id
  const inCalendar = (/** @type {string} */ cat) => [cat + 'H', cat + 'M'].some(id => (Number(byId[id]) || 0) > 0);
  const cats = HM_PAIRS.map(hm => hm.cat);
  // Only what a Replace may actually clear, so the button never promises a removal that will not happen.
  const clearable = [...CLEARABLE_CATS].some(cat => _hasEntry(cat) && !inCalendar(cat));
  const nothing = loaded && !cats.some(inCalendar) && !clearable;
  // …and disabled while a tap's own fetch is in flight, whatever refresh runs meanwhile: the in-flight guard would
  // swallow the next tap without a word.
  fillBtn.disabled = nothing || _fillInFlight;
  const held = document.activeElement === fillBtn;
  fillBtn.hidden = loaded && matched && !clearable;
  if (held && fillBtn.hidden) document.getElementById('rosterDaysToggle')?.focus({ preventScroll: true });
  // "Replace" promises to replace the MEMBER'S figures, never the gold boxes the refresh only shows.
  fillBtn.textContent = nothing ? 'Nothing to fill this payslip'
    : _hasMembersOwn(pNum, cats) ? 'Replace with calendar values' : 'Fill from calendar';
}

/**
 * Show (or hide) the notice that a member who started mid-period has their contracted hours pro-rated.
 * @param {Period|null|undefined} p
 */
export function updateJoinerNotice(p) {
  const el = document.getElementById('joinerNotice');
  if (!el || !p) return;
  const member = getLoggedMember();
  if (!member?.startDate || member.startDate <= p.start || member?.noProRate) { el.style.display = 'none'; return; }
  // Before they joined, the £0.00 above is right but looks like a fault.
  if (member.startDate > p.cutoff) {
    el.textContent = `📅 You ${member.startDate > new Date() ? 'start' : 'started'} on ${fdLong(member.startDate)}, after the dates this payslip covers, so there is nothing to estimate here.`;
    el.style.display = '';
    return;
  }
  // The pay factor's own count — never a second copy of it.
  const { daysEmployed, totalDays } = proRateDays(member.startDate, p.start, p.cutoff);
  // Nothing was scaled (a start the count treats as the whole period), so there is nothing to explain.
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
  // One state, said to a screen reader and drawn by the arrow.
  btn.setAttribute('aria-expanded', String(opening));
}

/** Removes the roster-suggested highlight from all hour input fields. */
export function clearRosterSuggestedAll() {
  document.querySelectorAll('.hhmm-field input.roster-suggested')
    .forEach(el => el.classList.remove('roster-suggested'));
}

// ── FILL LOGIC ──

/**
 * Apply a suggestion to the H/M pairs. `force` (an explicit Replace) overwrites every row but those in `keep`;
 * without `force`, only pairs the member has not typed in are filled.
 * @param {any} s
 * @param {boolean} [force]
 * @param {{ clearZeros?: boolean, keep?: Set<string>|null }} [o] keep — the rows left exactly as they are
 *   (`_rowsToKeep`); clearZeros — the caller asserts the calendar data is COMPLETE
 */
export function _applyRosterSuggestion(s, force = false, { clearZeros = false, keep = null } = {}) {
  // Count what was actually WRITTEN: "✓ Filled" after a tap that wrote nothing reads as a broken button.
  const written = [], cleared = [], kept = [];
  for (const { hId, mId, cat } of HM_PAIRS) {
    const hVal = s[hId], mVal = s[mId], figure = _hasFigure(hVal, mVal);
    // `kept` names the rows it had a figure for, for the receipt.
    if (keep?.has(cat)) { if (figure) kept.push(cat); continue; }
    const elH = /** @type {HTMLInputElement} */ (document.getElementById(hId));
    const elM = /** @type {HTMLInputElement} */ (document.getElementById(mId));
    if (!elH || !elM) continue;
    // A CALENDAR FIGURE THE CALENDAR NO LONGER GIVES. When a record moves CATEGORY, a payslip filled before keeps its
    // old figure, still gold, while the new box fills: the same hours twice. So on COMPLETE data a still-gold box is
    // cleared when the calendar's answer for it is now nothing, in ANY category and on the background refresh too. A
    // hand-typed figure is never gold, so CLEARABLE_CATS below still protects it.
    if (clearZeros && !figure && _calendarOwns(elH, elM)) {
      _clearPair(elH, elM);
      cleared.push(cat);
    } else if (!force) {
      _suggestIfBlank(elH, elM, hVal, mVal);
    } else if (figure) {
      _writePair(elH, elM, hVal, mVal);
      written.push(cat);
    } else if (clearZeros && CLEARABLE_CATS.has(cat) && _hasEntry(cat)) {
      // Zero is TWO different answers: "the engine knows nothing" (never write: a gold 0 would look like a confirmed
      // none) and "the calendar says NONE" (a shift removed in Admin, whose stale 7h a Replace must take down). Only
      // `clearZeros` says which; it is never set in the base-only state, where the missing record might be exactly
      // the hours on screen.
      _clearPair(elH, elM);
      cleared.push(cat);
    }
  }
  // THE SNAPSHOT DESCRIBES WHAT IS SAVED: it tells a reload which saved figures came from the calendar. An explicit
  // fill is saved straight after, so it writes the lot. The background refresh saves NOTHING (invariant 11), the
  // snapshot included, or a look alone would write pay data and a saved figure would change on the next visit. A
  // member's next edit records the gold pairs it saved (`recordCalendarFigures`).
  if (force) _snapFill(currentPeriodNum(), s, keep, written);
  return { written, cleared, kept };
}

/** Does the calendar's answer hold a figure for a pair? @param {unknown} hVal @param {unknown} mVal */
const _hasFigure = (hVal, mVal) => (Number(hVal) || 0) > 0 || (Number(mVal) || 0) > 0;

/**
 * Record an explicit fill in the snapshot — when rows were KEPT, only the rows written, so a kept figure's entry stays
 * what was saved.
 * @param {number} pNum @param {Record<string, unknown>} s @param {Set<string>|null} keep @param {string[]} written
 */
function _snapFill(pNum, s, keep, written) {
  if (!keep) { _saveRosterSnap(pNum, s); return; }
  _mergeRosterSnap(pNum, HM_PAIRS.filter(hm => written.includes(hm.cat))
    .map(({ hId, mId }) => ({ hId, mId, hVal: s[hId], mVal: s[mId] })));
}

/**
 * The rows an answer that is NOT COMPLETE (cached, failed, refused, late) leaves exactly as they are: the usual pattern
 * cannot know a Saturday was annual leave, so it fills a blank row and replaces nothing. On a look: any row holding a
 * figure (the next keystroke would save whatever stood in its place). On the single Fill: a row holding a figure of the
 * member's own (`_hasMembersOwn`), so a suggestion nothing has saved yet is still written, and saved by the press.
 * @param {number} pNum @param {boolean} [fill] the single Fill, not the background refresh
 * @returns {Set<string>} HM_PAIRS `cat`s
 */
function _rowsToKeep(pNum, fill = false) {
  return new Set(HM_PAIRS.map(hm => hm.cat).filter(cat => _hasEntry(cat) && (!fill || _hasMembersOwn(pNum, [cat]))));
}

/**
 * Categories whose ABSENCE the calendar can actually assert — the only ones an explicit Replace may CLEAR.
 *
 * Saturday, Sunday, bank holiday and Boxing Day are resolved from the ROSTER, so zero is a fact about your week.
 * Overtime, RDW and bank-holiday overtime exist ONLY where a shift change was recorded, so zero means "nothing on
 * record", never "you worked none", and no row on screen warns that a typed figure is at risk. Failing to clear costs a
 * deletion the member can see; clearing wrongly destroys real money quietly.
 */
const CLEARABLE_CATS = new Set(['sat', 'sun', 'bh', 'box']);

/** Is this pair the calendar's own figure — something in it, and every filled box still gold?
 *  @param {HTMLInputElement} elH @param {HTMLInputElement} elM */
function _calendarOwns(elH, elM) {
  const filled = [elH, elM].filter(el => el.value.trim() !== '');
  return filled.length > 0 && filled.every(el => el.classList.contains('roster-suggested'));
}

/** Every row's two boxes as they stand, to tell what was typed since. @returns {Record<string, string>} by category */
const _rowTexts = () => Object.fromEntries(HM_PAIRS.map(({ cat, hId, mId }) => [cat, [hId, mId].map(id => /** @type {HTMLInputElement|null} */ (document.getElementById(id))?.value ?? '').join('|')]));

/** Is there anything in this category's hours or minutes box? @param {string} cat */
function _hasEntry(cat) {
  const h = /** @type {HTMLInputElement} */ (document.getElementById(cat + 'H'))?.value.trim() ?? '';
  const m = /** @type {HTMLInputElement} */ (document.getElementById(cat + 'M'))?.value.trim() ?? '';
  return h !== '' || m !== '';
}

/**
 * Does any of these categories hold a figure of the MEMBER'S — typed (a box that is not gold), or saved? The gold boxes
 * are display-only suggestions, so the boxes alone cannot say. Storage is read ONLY when no box holds a typed figure;
 * emptying the last typed box therefore reads it, so the label is refreshed only after that keystroke's save has landed
 * (paycalc-app.js → autosave). A saved period that cannot be read counts as entered: something may be there.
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
 * The calendar's answer, with its NOTHING spelled out. `getRosterSuggestion` returns null when a payslip holds no
 * special-rate day. On COMPLETE data that IS the calendar answering "none", so it becomes zeros a clear can act on, or
 * a bank holiday taken off the roster could never be cleared. On base-only it stays null.
 * @param {Period} p @param {TeamMember|null|undefined} member
 * @returns {RosterSuggestion|null}
 */
function _suggestionOrNone(p, member) {
  const s = getRosterSuggestion(p, member);
  if (s || getOverridesFetchState(p) !== 'loaded') return s;
  return {
    satH: 0, satM: 0, sunH: 0, sunM: 0, bhH: 0, bhM: 0, bhOtH: 0, bhOtM: 0, otH: 0, otM: 0, rdwH: 0, rdwM: 0, boxH: 0, boxM: 0,
    satCount: 0, sunCount: 0, bhCount: 0, bhOtCount: 0, otCount: 0, rdwCount: 0, boxCount: 0,
    satFromOv: false, sunFromOv: false, bhFromOv: false, boxFromOv: false,
    defaulted8h: {}, defaulted7h: {}, days: [], none: true,
  };
}

/**
 * Fill one category from the roster suggestion. It overwrites: a row tap is an explicit act.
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
    _writePair(elH, elM, hVal, mVal);
    _mergeRosterSnap(currentPeriodNum(), [{ hId, mId, hVal, mVal }]);
  }
  autosave();
  // Programmatic value changes fire no input listeners, so the row's "→" would not turn to "✓".
  updateRosterHint();
}

/**
 * The background calendar refresh a period change starts. DISPLAY-ONLY (owner decision; invariant 11): the suggestion
 * feeds the live £ but is NOT saved, or merely VIEWING a payslip would count it as "entered" for HPP, the year so far
 * and back pay. Saving needs an explicit act: typing anything, or a Fill.
 * @param {Period} p - the payslip the fetch is for
 * @param {string} memberName
 * @param {{ calculate: () => void, touchedSinceFetch: () => Iterable<string>, loadWasCorrupt: () => boolean }} coordinator
 *   touchedSinceFetch — the rows the member typed in or cleared while the fetch was in flight: those stay as they are,
 *   and the rest are filled, or the estimate would depend on who was faster; loadWasCorrupt — the payslip's saved blob was unreadable (paycalc-app.js says why).
 *   Both are read when the fetch ANSWERS, not when it starts.
 * @returns {Promise<void>}
 */
export function refreshFromCalendarInBackground(p, memberName, { calculate, touchedSinceFetch, loadWasCorrupt }) {
  const fetchedPNum = p.num;
  return fetchOverridesForPeriod(p, memberName).then(status => {
    if (status === 'cancelled') return;
    // The member switched period meanwhile: nothing of the old one's lands here.
    if (currentPeriodNum() !== fetchedPNum) return;
    updateRosterHint(); // display-only refresh of the hint bar — always safe
    // Never over a CORRUPT period's blob; "Fill from calendar", an explicit act, can replace it.
    if (loadWasCorrupt()) return;
    const refreshP = periodByNum(fetchedPNum);
    if (!refreshP) return;
    // `_suggestionOrNone`, never the raw answer: its null would leave a stale gold figure (an RDW since deleted in
    // Admin) priced and the card hidden, with nothing on screen to say the calendar disagreed.
    const s = _suggestionOrNone(refreshP, getLoggedMember());
    // clearZeros on the server's complete answer only, so a record that moved category is not counted twice. On any
    // other answer only blank rows are filled (`_rowsToKeep`).
    const complete = status === 'loaded';
    // A row emptied, now or on an earlier visit, is left empty, or a cleared auto-fill would be silently reinstated.
    const keep = new Set([...touchedSinceFetch(), ..._stillEmptied(fetchedPNum, s, complete), ...(complete ? [] : _rowsToKeep(fetchedPNum))]);
    if (s) { _applyRosterSuggestion(s, false, { clearZeros: complete, keep }); calculate(); updateRosterHint(); }   // the hint again AFTER the fill
  });
}

/** A tap's own fetch is in flight — a second tap must not start another fill. */
let _fillInFlight = false;

/**
 * "Fill from calendar" / "Replace with calendar values": every category.
 * @param {Function} autosave - Coordinator autosave callback.
 */
export async function fillFromRoster(autosave) {
  if (_fillInFlight) return;
  const pNum = currentPeriodNum();
  const p = periodByNum(pNum);
  if (!p) return;
  const member = getLoggedMember();
  // The tap is an explicit "give me the calendar", so try the recorded changes once more: a base-only fill misses
  // exactly those. A failure, or no answer in FETCH_TIMEOUT_MS (a silent connection would hold the button for ever),
  // falls through to base-only. Every state read here names THIS payslip: the last fetch may be another's.
  /** The rows typed in, or emptied, while the calendar was asked: newer than the tap, so they stay. */ let since = /** @type {string[]} */ ([]);
  if (getOverridesFetchState(p) !== 'loaded' && member?.name) {
    const at = _rowTexts();
    const btn = /** @type {HTMLButtonElement|null} */ (document.getElementById('fillFromRosterBtn'));
    _fillInFlight = true;
    if (btn) btn.disabled = true;
    let res = 'base-only';
    try { res = await answerWithin(fetchOverridesForPeriod(p, member.name), FETCH_TIMEOUT_MS); } catch { /* base-only fallback */ }
    finally { _fillInFlight = false; if (btn) btn.disabled = false; }
    // THE PERIOD MAY HAVE CHANGED UNDER THE AWAIT. The fill writes into whatever form is on screen and saves under
    // currentPeriodNum(), so carrying on would write payslip A's calendar into B as B's hours.
    if (res === 'cancelled' || currentPeriodNum() !== pNum) { updateRosterHint(); return; }
    // No answer in time fills the usual pattern: one landing later would call that "Includes recorded changes".
    if (res === 'timeout') resetOverrides('base-only');
    const now = _rowTexts();
    since = HM_PAIRS.filter(({ cat, hId, mId }) => now[cat] !== at[cat]
      && !_calendarOwns(/** @type {HTMLInputElement} */ (document.getElementById(hId)), /** @type {HTMLInputElement} */ (document.getElementById(mId)))).map(hm => hm.cat);
  }
  const s = _suggestionOrNone(p, member);
  if (!s) return;
  // Read from the card before and after, never worked out here (paycalc-calendar-figures.js, rule 6).
  const takeHome = () => document.getElementById('netDisplay')?.textContent ?? null;
  const before = takeHome();
  // Clear and replace only when the calendar data is COMPLETE: on the usual pattern alone either could wipe real hours
  // whose recorded changes failed to load, so the member's own figures stay, and the receipt says so.
  const complete = getOverridesFetchState(p) === 'loaded';
  const { written, cleared, kept } = _applyRosterSuggestion(s, true,
    { clearZeros: complete, keep: since.length || !complete ? new Set([...since, ...(complete ? [] : _rowsToKeep(pNum, true))]) : null });
  autosave();
  // Row states first: the receipt below replaces the hint's words.
  updateRosterHint();
  const hint = document.getElementById('rosterHintText');
  if (hint) {
    const prev = hint.textContent;
    // The receipt states what HAPPENED and NAMES what was filled: special-rate hours only, so a member expecting the
    // whole timesheet would read a bare "✓ Filled" as broken. No undo is offered, because there is none. The take-home
    // before and after says when a fill of figures already counted moved nothing.
    const said = fillReceiptWords({
      written: written.map(c => HOURS_LABELS[c] ?? c), cleared: cleared.map(c => HOURS_LABELS[c] ?? c),
      kept: kept.map(c => HOURS_LABELS[c] ?? c), loaded: complete, before, after: takeHome(),
    });
    setStatus(hint, said);
    // …and to a screen reader, through its own status region (the paragraph above is not one). Cleared with the
    // receipt, so the next fill is a change, and is announced.
    const live = document.getElementById('rosterFillStatus');
    setStatus(live, said);
    // Put back only while the receipt is still what shows: a payslip changed meanwhile has written its own hint. Eight
    // seconds, because the receipt carries a £ to read.
    setTimeout(() => { if (hint.textContent === said) hint.textContent = prev; if (live) live.textContent = ''; }, 8000);
  }
}
