// @ts-check
/**
 * paycalc-roster-suggestions.js — the roster-to-pay suggestion engine for the pay calculator.
 *
 * Owns: the override cache and its Firestore fetch, and what each day of a payslip adds to each Hours box
 * (sat/sun/bh/bhOt/rdw/ot/box).
 * Does NOT own: DOM rendering, form filling (paycalc-roster-hint.js), pay maths (paycalc-calc.js).
 */

import { getBaseShift } from './roster-data.js';
import { formatISO, parseISODate } from './date-format.js';
import { bhsForYear } from './paycalc-periods.js';
import { parseOtherValue, resolveOtherPay, OTHER_RDW_DEFAULT_MINS, shouldReplaceOverride, isBeforeMemberStart,
  isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

// ── OVERRIDE CACHE ──
// The recorded changes, YYYY-MM-DD → { type, value }, ONE MAP PER PAYSLIP: the year fill (paycalc-year-card.js) fetches
// payslip after payslip while the one on screen stays put, so a single map would price the on-screen payslip from
// another's changes. Filled by fetchOverridesForPeriod(), cleared on every period change, read by
// getRosterSuggestion(). `null` is a payslip whose fetch came back without the server's answer.
/** @type {Map<string, Map<string, any>|null>} */
const _byPayslip = new Map();
const _NO_CHANGES = new Map();
/** Test-only: the changes a unit test injects, standing for every payslip with no fetch of its own back since the
 *  reset. Never set in production, where such a payslip has no changes in hand at all. */
let _testChanges = _NO_CHANGES;
/** A payslip's key in `_byPayslip`: the window its changes are fetched for. @param {{ start: Date, cutoff: Date }} p */
const _payslipKey = p => `${formatISO(p.start)}..${formatISO(p.cutoff)}`;

/** Test-only: inject an overrides map, bypassing Firestore. */
export function _setOverridesForTest(/** @type {Map<string, any>} */ map) { _testChanges = map; _byPayslip.clear(); }

/** Test-only: add a bank holiday to a year's real ones. */
export function _addBhDateForTest(/** @type {number} */ year, /** @type {string} */ iso) {
    if (!_bhDateKeyCache.has(year)) {
        _bhDateKeyCache.set(year, new Set(bhsForYear(year).map(/** @param {Date} bh */ bh => `${bh.getMonth()}-${bh.getDate()}`)));
    }
    const d = parseISODate(iso);
    _bhDateKeyCache.get(year).add(`${d.getMonth()}-${d.getDate()}`);
}

/** Test-only: remove an injected bank holiday. */
export function _removeBhDateForTest(/** @type {number} */ year, /** @type {string} */ iso) {
    if (_bhDateKeyCache.has(year)) {
        const d = parseISODate(iso);
        /** @type {Set<string>} */ (_bhDateKeyCache.get(year)).delete(`${d.getMonth()}-${d.getDate()}`);
    }
}

// Bumped on every period change. A fetch writes its results only if its token is still the latest, so a slow fetch from
// an earlier period can never overwrite the current one's data.
let _overrideFetchToken = 0;

// 'checking':  Firestore fetch in progress — overrides not yet applied.
// 'base-only': No session, or fetch failed — showing base roster only.
// 'loaded':    Firestore succeeded — overrides applied to suggestions.
// What the LAST fetch left, whichever payslip it was for. No page code reads it: it is kept for the browser lanes'
// settle-waits (e2e/paycalc-helpers.js → payPageReady, e2e/axe.spec.js).
let _overridesFetchState = 'base-only';
/** The answer for a payslip with no fetch of its own back since the last reset. */
let _resetState = 'base-only';

/** Reset the cache before a new fetch starts (a period change, the year fill). Bumping the token means a late fetch
 *  from before the reset writes nothing. */
export function resetOverrides(/** @type {string} */ newState) {
  _overrideFetchToken++;
  _testChanges = _NO_CHANGES;
  _byPayslip.clear();
  _overridesFetchState = newState;
  _resetState = newState;
}

/**
 * The fetch state for THAT payslip: 'loaded' only when its own recorded changes are in hand, 'base-only' when its only
 * fetch failed, otherwise what the last reset said. With no payslip, the last fetch's state (`_overridesFetchState`),
 * which the page never asks for.
 * @param {{ start: Date, cutoff: Date }} [p]
 */
export function getOverridesFetchState(p) {
  if (!p) return _overridesFetchState;
  const own = _byPayslip.get(_payslipKey(p));
  return own ? 'loaded' : own === null ? 'base-only' : _resetState;
}

// ── BANK HOLIDAY HELPERS ── A Set per year, hot in getRosterSuggestion's 28-day scan. bhsForYear lives in
// paycalc-periods.js, which must not load this file's Firestore import.
const _bhDateKeyCache = new Map();

function _isDateBH(/** @type {Date} */ d) {
  const y = d.getFullYear();
  if (!_bhDateKeyCache.has(y)) {
    _bhDateKeyCache.set(y, new Set(bhsForYear(y).map(/** @param {Date} bh */ bh => `${bh.getMonth()}-${bh.getDate()}`)));
  }
  return /** @type {Set<string>} */ (_bhDateKeyCache.get(y)).has(`${d.getMonth()}-${d.getDate()}`);
}

// ── SHIFT LENGTH ──
/** Minutes in an "HH:MM-HH:MM" shift; one that ends at or before its start runs past midnight. The ONE parse in this
 *  engine, for the day's value and the rostered shift it is capped against.
 *  @param {string} range */
function _spanMins(range) {
  const [start, end] = range.split('-');
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  return mins <= 0 ? mins + 24 * 60 : mins;
}

const _fmtOt = (/** @type {number} */ m) => { const h = Math.floor(m / 60), mm = m % 60; return `+${h}h${mm ? ' ' + mm + 'm' : ''}`; };

// ── FIRESTORE FETCH ──
/** No answer for that payslip — but one already in hand stands: a page read again on return, with no signal, would lose
 *  the changes it is showing. @param {{ start: Date, cutoff: Date }} p */
const _noAnswer = p => { if (!_byPayslip.get(_payslipKey(p))) _byPayslip.set(_payslipKey(p), null); };
/**
 * Fetch the member's override documents for the payslip's window into `_byPayslip`. Non-work values (AL, RD, SICK,
 * SPARE) are kept: getRosterSuggestion needs them to skip the base shift on that day. Touches no DOM.
 *
 * Resolves to:
 *   'loaded'    — fetched and cached
 *   'base-only' — the fetch failed; no changes in hand
 *   'cached'    — answered by the device's persistent cache (offline), not the server: treated as 'base-only'
 *   'cancelled' — a newer period change superseded this fetch; the caller must ignore it
 *
 * @param {{ start: Date, cutoff: Date }} p
 * @param {string} memberName
 * @returns {Promise<'loaded'|'base-only'|'cached'|'cancelled'>}
 */
export async function fetchOverridesForPeriod(p, memberName) {
  const thisToken = _overrideFetchToken;
  try {
    // Narrowed to THIS member: a date-only query downloads every member's overrides. It needs the (memberName, date)
    // composite index in firestore.indexes.json.
    const q = query(
      collection(db, COLLECTIONS.overrides),
      where('memberName', '==', memberName),
      where('date', '>=', formatISO(p.start)),
      where('date', '<=', formatISO(p.cutoff))
    );
    const snap = await getDocs(q);
    if (thisToken !== _overrideFetchToken) return 'cancelled';
    // THE PERSISTENT CACHE ANSWERING FOR THE SERVER. Offline, getDocs resolves from IndexedDB instead of throwing,
    // possibly with nothing. That is not "no recorded changes", so it is never 'loaded': the single Fill must not
    // CLEAR on it, and the year fill names the period unreached.
    if (snap?.metadata?.fromCache) {
      _overridesFetchState = 'base-only';
      _noAnswer(p);
      return 'cached';
    }
    const map = new Map();
    snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} doc */ doc => {
      const d = doc.data();
      if (!d.date || d.memberName !== memberName) return;
      // THE SHARED RULE, never an inline copy of it.
      const existing = map.get(d.date);
      if (shouldReplaceOverride(existing, d)) map.set(d.date, d);
    });
    _overridesFetchState = 'loaded';
    _byPayslip.set(_payslipKey(p), map);
    return 'loaded';
  } catch (err) {
    // A stale failure must not touch the current period's state either.
    if (thisToken !== _overrideFetchToken) return 'cancelled';
    console.warn('[paycalc-roster-suggestions] fetchOverridesForPeriod failed — using base roster only:', (/** @type {{ message?: string }|null|undefined} */ (err))?.message ?? err);
    _overridesFetchState = 'base-only';
    _noAnswer(p);
    return 'base-only';
  }
}

// ── SUGGESTION ENGINE ──
/** A bare Training day from the pattern, on a bank holiday: the contracted day (owner). */
const BARE_TRAINING_DAY_MINS = 7 * 60;
/** What a day's row says where its minutes are a default the member checks, never a record. @param {number} mins */
const _defaultLabel = mins => `${mins / 60}h default — adjust to actual`;

/** One day behind an answer. `type` is the category it counts towards; `guessed`: its minutes are a default (DayPart).
 *  @typedef {{ date: Date, shift: string, type: string, source: 'base'|'override', mins: number, guessed: boolean }} RosterDay */
/**
 * The engine's answer for one payslip: each category's figure under its Hours box's own field ids (HM_PAIRS), how many
 * days make it, which came from a recorded change, which hold a DEFAULT the member checks (invariant 1), and the days
 * behind it. `none` marks the calendar's complete "no special-rate day" (`_suggestionOrNone`, paycalc-roster-hint.js);
 * the engine itself returns null there.
 * @typedef {{
 *   satH: number, satM: number, sunH: number, sunM: number, bhH: number, bhM: number, bhOtH: number, bhOtM: number,
 *   otH: number, otM: number, rdwH: number, rdwM: number, boxH: number, boxM: number,
 *   satCount: number, sunCount: number, bhCount: number, bhOtCount: number, otCount: number, rdwCount: number,
 *   boxCount: number,
 *   satFromOv: boolean, sunFromOv: boolean, bhFromOv: boolean, boxFromOv: boolean,
 *   defaulted8h: Record<string, boolean>, defaulted7h: Record<string, boolean>,
 *   days: RosterDay[], none?: true,
 * }} RosterSuggestion
 */

/** @typedef {'sat'|'sun'|'bh'|'bhOt'|'ot'|'rdw'|'box'} BoxType */
/** What a day adds to one Hours box; a day that splits adds two. `guessed`: its minutes are a DEFAULT, not a record.
 *  @typedef {{ type: BoxType, mins: number, shift: string, source: 'base'|'override', guessed: boolean }} DayPart */

const BOX_TYPES = /** @type {const} */ (['sat', 'sun', 'bh', 'bhOt', 'ot', 'rdw', 'box']);

/** @param {string|null|undefined} v */
const _hasTimes = v => !!v && v.includes('-') && v.includes(':');

/**
 * What a day is priced as, once its record is read: the value, the kind of record (null for the base roster's own day),
 * and whether a record set it.
 *
 * ABSENCE = FULL PAY (owner decision): a sick/absent day (hospital appointments and OD long-term-sick markings
 * included) pays exactly as the day underneath. A rostered Saturday/BH keeps its premium at base hours; a weekday adds
 * nothing, as basic pay covers it; a BASE REST DAY adds nothing at all (the overpay guard for blanket Mon–Fri OD
 * weeks). AL is deliberately NOT priced this way — leave pay is payroll's own mechanism. A SWAPPED-IN day (contracted
 * work on a rest-day base, in `replacedType`) kept no TIMES, so it contributes nothing rather than a guessed figure
 * (invariant 1).
 *
 * PAY FOLLOWS WHAT THE CALENDAR SHOWS (owner decision). A record the Calendar does not draw is priced as the day underneath, by
 * the Calendar's own `isOverrideDisplaySuppressed`, asked rather than restated: leave or an Other day on a Sunday, an
 * Other day or a Spare on 25 or 26 December (legacy data only). Never skip the whole day: a worked base Sunday would
 * lose its 1.5× hours.
 *
 * An OTHER day is the only record that means "fall back to the day underneath"; every other one REPLACES the base. Its
 * pay lives in ONE place, resolveOtherPay (other-day.js): timed → classified like a recorded shift, `other` marking the
 * never-less floor (`dayParts`); as-base → exactly the base shift; a rest day → `restDay`, its minutes (actual, or the 8h default).
 * @param {{ type: string, value: string }|undefined} ov  the day's record, if any @param {string} baseValue @param {Date} day @param {string} iso
 * @returns {{ value: string, type: string|null, recorded: boolean, other: boolean, restDay?: { mins: number, time: string|null } }}
 */
function pricedAs(ov, baseValue, day, iso) {
  const underneath = { value: baseValue, type: null, recorded: false, other: false };
  if (!ov || ov.type === 'sick' || isOverrideDisplaySuppressed(ov, baseValue, day.getDay() === 0, isChristmasOrBoxingDay(iso))) return underneath;
  const other = ov.type === 'other' ? parseOtherValue(ov.value) : null;
  if (!other) return { value: ov.value, type: ov.type, recorded: true, other: false };
  const pay = resolveOtherPay(other, baseValue);
  if (pay.mode === 'rdw') return { ...underneath, restDay: { mins: pay.mins, time: other.time } };
  return pay.mode === 'timed' ? { value: pay.time, type: 'shift', recorded: true, other: true } : underneath;
}

/**
 * What one day adds to the Hours boxes. THE ORDER IS THE RULE: Boxing Day (3×) before anything, then Sunday (1.5×, even
 * on a bank holiday), then a bank holiday, a rest day worked, Saturday, a weekday.
 *
 * THE SPLIT: a record longer than the rostered shift gives its rostered hours to the rostered category and the excess to
 * overtime. A shift recorded on a REST DAY (or a SPARE) has no rostered shift to cap against, and is a working day
 * moved there (owner decision): every hour is that day's own rostered category, inside the contracted hours, never Rest
 * Day Working or Bank Holiday Overtime on top, which is about a day's basic pay too much. A day that IS rest-day
 * working is recorded as RDW.
 *
 * A TRAINING DAY FROM THE PATTERN HAS NO TIMES. On a bank holiday it is the contracted 7-hour day (owner decision),
 * whether or not times are recorded on it, flagged as a default the member checks (invariant 1); otherwise they lose
 * their "Bank Holiday Rostered" hours, or the whole day pays as overtime on top of contracted ones. ONLY a bank
 * holiday: a weekday is contracted basic pay, and a Sunday or Boxing Day cannot be a training day. (The Boxing Day and
 * Sunday tests beside the bank holiday's change nothing today, as `bhsForYear` holds neither: they keep invariant 9's
 * order if that list changes.)
 * @param {Date} day @param {string} baseValue @param {ReturnType<typeof pricedAs>} as
 * @returns {DayPart[]}
 */
function dayParts(day, baseValue, as) {
  const dow = day.getDay();   // 0 = Sun, 6 = Sat
  const isBoxing = day.getMonth() === 11 && day.getDate() === 26;
  const isBH = !isBoxing && dow !== 0 && _isDateBH(day);
  /** @param {BoxType} type @param {number} mins @param {string} shift @param {'base'|'override'} source @returns {DayPart} */
  const part = (type, mins, shift, source, guessed = false) => ({ type, mins, shift, source, guessed });

  // An Other day on a rest day: bank holiday overtime on a bank holiday, else RDW; never split into overtime.
  if (as.restDay) {
    const { mins, time } = as.restDay;
    return [part(isBH ? 'bhOt' : 'rdw', mins, time ?? _defaultLabel(OTHER_RDW_DEFAULT_MINS), 'override', !time)];
  }
  const baseOther = parseOtherValue(baseValue);
  const bareTraining = isBH && !!baseOther && !baseOther.time && !baseOther.rdw;
  if (bareTraining && as.value === baseValue) return [part('bh', BARE_TRAINING_DAY_MINS, _defaultLabel(BARE_TRAINING_DAY_MINS), 'base', true)];
  if (!_hasTimes(as.value)) return [];

  /** The rostered shift's minutes; null where there is none to cap against. */
  const rostered = bareTraining ? BARE_TRAINING_DAY_MINS : _hasTimes(baseValue) ? _spanMins(baseValue) : null;
  // NEVER-LESS floor (OTHER_DAYS.md decision 5): a timed Other day that ran SHORT of the rostered shift still pays the
  // FULL shift. On a bare Training base that shift is the DEFAULT.
  const worked = _spanMins(as.value);
  const lifted = as.other && rostered !== null && worked < rostered;
  const mins = lifted ? rostered : worked;
  const source = as.recorded ? 'override' : 'base';

  if (isBoxing) return [part('box', mins, as.value, source)];
  if (dow === 0) return [part('sun', mins, as.value, source)];
  if (as.type === 'rdw') {
    if (!isBH) return [part('rdw', mins, as.value, 'override')];
    // A rest day worked on a rostered bank holiday shows both: the rostered hours, and the overtime.
    const overtime = part('bhOt', mins, as.value, 'override');
    return rostered === null ? [overtime] : [part('bh', rostered, bareTraining ? _defaultLabel(BARE_TRAINING_DAY_MINS) : baseValue, 'base', bareTraining), overtime];
  }
  const over = as.recorded && rostered !== null ? Math.max(0, mins - rostered) : 0;
  /** @param {BoxType} type */
  const excess = type => over > 0 ? [part(type, over, _fmtOt(over), 'override')] : [];
  if (isBH) return [part('bh', mins - over, as.value, source, lifted && bareTraining), ...excess('bhOt')];
  if (dow === 6) return [part('sat', mins - over, as.value, source), ...excess('ot')];
  // A weekday's rostered hours are contracted basic pay, so only the excess counts. A shift recorded on a weekday rest day (a
  // swap, an ambiguous type) is ignored: it has no predictable pay category.
  return excess('ot');
}

/**
 * The payslip's suggestion: the member's base roster merged with the recorded changes, day by day (`dayParts`). Null
 * when no day is special-rate.
 *
 * @param {{ start: Date, cutoff: Date }} p
 * @param {TeamMember|null|undefined} member
 * @returns {RosterSuggestion|null}
 */
export function getRosterSuggestion(p, member) {
  if (!member) return null;
  // This payslip's own recorded changes, or none (see `_byPayslip`).
  const key = _payslipKey(p);
  const changes = _byPayslip.has(key) ? (_byPayslip.get(key) || _NO_CHANGES) : _testChanges;

  /** @type {(DayPart & { date: Date })[]} */ const parts = [];
  for (const cur = new Date(p.start); cur <= p.cutoff; cur.setDate(cur.getDate() + 1)) {
    const noon = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 12);
    const iso  = formatISO(cur);
    // A record dated before the member's start is suppressed, as every display layer suppresses it.
    const ov   = isBeforeMemberStart(member, noon) ? undefined : changes.get(iso);
    const base = getBaseShift(member, noon);
    for (const part of dayParts(cur, base, pricedAs(ov, base, cur, iso))) parts.push({ ...part, date: new Date(cur) });
  }
  if (!parts.length) return null;

  /** @param {BoxType} type */
  const of = type => parts.filter(x => x.type === type);
  /** @param {BoxType} type */
  const guessed = type => of(type).some(x => x.guessed);
  /** @param {BoxType} type */
  const fromOv = type => of(type).some(x => x.source === 'override');
  const boxes = Object.fromEntries(BOX_TYPES.flatMap(type => {
    const mins = of(type).reduce((sum, x) => sum + x.mins, 0);
    return [[`${type}H`, Math.floor(mins / 60)], [`${type}M`, mins % 60], [`${type}Count`, of(type).length]];
  }));
  return /** @type {RosterSuggestion} */ (/** @type {unknown} */ ({
    ...boxes,
    satFromOv: fromOv('sat'), sunFromOv: fromOv('sun'), bhFromOv: fromOv('bh'), boxFromOv: fromOv('box'),
    // The 8h ESTIMATE for an untimed Other day recorded on a rest day, and the 7h DEFAULT for a Training day with no times on a
    // bank holiday, which the base roster holds by itself.
    defaulted8h: { rdw: guessed('rdw'), bhOt: guessed('bhOt') }, defaulted7h: { bh: guessed('bh') },
    days: parts.map(({ date, shift, type, source, mins, guessed }) => ({ date, shift, type, source, mins, guessed })),
  }));
}
