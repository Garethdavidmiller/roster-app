// @ts-check
/**
 * paycalc-roster-suggestions.js
 * Roster-to-pay suggestion engine for the pay calculator.
 *
 * Owns: override cache state, Firestore override fetch, per-period shift
 * categorisation (sat/sun/bh/bhOt/rdw/ot/box) and the day breakdown list.
 *
 * Does NOT own: DOM rendering, form filling, tax/NI/gross calculation.
 * Edit here for: overtime split rules, BH detection, override fetch logic.
 * Do not edit here for: pay maths (paycalc-calc.js), UI wiring (paycalc-app.js).
 */

import { getBaseShift } from './roster-data.js';
import { formatISO, parseISODate } from './date-format.js';
import { bhsForYear } from './paycalc-periods.js';
import { parseOtherValue, resolveOtherPay, OTHER_RDW_DEFAULT_MINS, shouldReplaceOverride, isBeforeMemberStart,
  isOverrideDisplaySuppressed, isChristmasOrBoxingDay } from './override-utils.js';
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
/** @typedef {import('./roster-data.js').TeamMember} TeamMember */

// ── OVERRIDE CACHE ────────────────────────────────────────────────────────────
// The recorded changes, YYYY-MM-DD → { type, value }, ONE MAP PER PAYSLIP. Populated asynchronously by
// fetchOverridesForPeriod(); read synchronously by getRosterSuggestion(). Cleared on every period change so
// stale data from the previous period can never leak into the current one. The year fill (paycalc-year-card.js) fetches payslip after payslip into this module
// while the one on screen stays put, so a single map with a single "loaded" would belong to whichever payslip
// it reached last, and the on-screen payslip's Replace would price itself from another payslip's changes. So
// each answer is kept under the payslip it is FOR, a suggestion reads its own payslip's, and
// `getOverridesFetchState(p)` answers for that payslip alone. `null` is a payslip whose fetch came back
// without the server's answer.
/** @type {Map<string, Map<string, any>|null>} */
const _byPayslip = new Map();
const _NO_CHANGES = new Map();
/** Test-only: the changes a unit test injects (`_setOverridesForTest`), standing for every payslip with no
 *  fetch of its own back since the reset. Never set in production, where such a payslip has no changes in
 *  hand at all — never a shared "last fetched" map, which would answer for whichever payslip it was. */
let _testChanges = _NO_CHANGES;
/** A payslip's key in `_byPayslip`: the window its changes are fetched for. @param {{ start: Date, cutoff: Date }} p */
const _payslipKey = p => `${formatISO(p.start)}..${formatISO(p.cutoff)}`;

/** Test-only: inject a pre-built overrides map so unit tests bypass Firestore. It stands for every payslip. */
export function _setOverridesForTest(/** @type {Map<string, any>} */ map) { _testChanges = map; _byPayslip.clear(); }

/** Test-only: inject an extra date as a BH for a given year. Ensures cache is
 *  populated from real BHs first, then adds the extra date. */
export function _addBhDateForTest(/** @type {number} */ year, /** @type {string} */ iso) {
    if (!_bhDateKeyCache.has(year)) {
        _bhDateKeyCache.set(year, new Set(bhsForYear(year).map(/** @param {Date} bh */ bh => `${bh.getMonth()}-${bh.getDate()}`)));
    }
    const d = parseISODate(iso);
    _bhDateKeyCache.get(year).add(`${d.getMonth()}-${d.getDate()}`);
}

/** Test-only: remove a previously-injected BH date from the per-year cache. */
export function _removeBhDateForTest(/** @type {number} */ year, /** @type {string} */ iso) {
    if (_bhDateKeyCache.has(year)) {
        const d = parseISODate(iso);
        /** @type {Set<string>} */ (_bhDateKeyCache.get(year)).delete(`${d.getMonth()}-${d.getDate()}`);
    }
}

// Monotonic request token — incremented on every period change. A Firestore
// fetch only writes its results if its token is still the latest, so a slow
// fetch from an earlier period can never overwrite the current period's data.
let _overrideFetchToken = 0;

// 'checking':  Firestore fetch in progress — overrides not yet applied.
// 'base-only': No session, or fetch failed — showing base roster only.
// 'loaded':    Firestore succeeded — overrides applied to suggestions.
// What the LAST fetch left, whichever payslip it was for. No page code reads it: every caller names its
// payslip. It is kept for the browser lanes' settle-waits (e2e/paycalc-helpers.js → payPageReady, and
// e2e/axe.spec.js), which wait for the page's own read to stop being 'checking' without knowing its window.
let _overridesFetchState = 'base-only';
/** What the last reset said — the answer for a payslip with no fetch of its own back since. */
let _resetState = 'base-only';

/** Called from onPeriodChange, and by the year fill (paycalc-year-card.js), to reset the cache before a
 *  new fetch starts — and to bump the fetch token, so a late fetch from before the reset writes nothing. */
export function resetOverrides(/** @type {string} */ newState) {
  _overrideFetchToken++;
  _testChanges = _NO_CHANGES;
  _byPayslip.clear();
  _overridesFetchState = newState;
  _resetState = newState;
}

/**
 * The fetch state, for the badge and the fills. Given a payslip it answers for THAT payslip: 'loaded'
 * only when its own recorded changes are in hand, 'base-only' when its own fetch failed, otherwise
 * what the last reset said ('checking' while the period change's fetch is out). With no payslip, the
 * state the last fetch left — whichever payslip that was for; only the browser lanes' settle-waits ask that
 * (see `_overridesFetchState`), never the page.
 * @param {{ start: Date, cutoff: Date }} [p]
 */
export function getOverridesFetchState(p) {
  if (!p) return _overridesFetchState;
  const own = _byPayslip.get(_payslipKey(p));
  return own ? 'loaded' : own === null ? 'base-only' : _resetState;
}

// ── BANK HOLIDAY HELPERS ──────────────────────────────────────────────────────
// The year's bank holidays less Boxing Day (bhsForYear) are pure period maths, so they live in
// paycalc-periods.js, which must not load this file's Firestore import. A Set<MM-DD> per year is cached here,
// hot in getRosterSuggestion's 28-day scan.
const _bhDateKeyCache = new Map();

function _isDateBH(/** @type {Date} */ d) {
  const y = d.getFullYear();
  if (!_bhDateKeyCache.has(y)) {
    _bhDateKeyCache.set(y, new Set(bhsForYear(y).map(/** @param {Date} bh */ bh => `${bh.getMonth()}-${bh.getDate()}`)));
  }
  return /** @type {Set<string>} */ (_bhDateKeyCache.get(y)).has(`${d.getMonth()}-${d.getDate()}`);
}

// ── SHIFT LENGTH ──────────────────────────────────────────────────────────────
/** Minutes in an "HH:MM-HH:MM" shift; one that ends at or before its start runs past midnight. The ONE
 *  parse in this engine, for the day's own value and the rostered shift it is capped against alike
 *  (other-day.js keeps a private `_shiftMins` of its own for an Other rest day's times).
 *  @param {string} range */
function _spanMins(range) {
  const [start, end] = range.split('-');
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const mins = (eh * 60 + em) - (sh * 60 + sm);
  return mins <= 0 ? mins + 24 * 60 : mins;
}

// ── OVERTIME FORMATTER ────────────────────────────────────────────────────────
const _fmtOt = (/** @type {number} */ m) => { const h = Math.floor(m / 60), mm = m % 60; return `+${h}h${mm ? ' ' + mm + 'm' : ''}`; };

// ── FIRESTORE FETCH ───────────────────────────────────────────────────────────
/**
 * Queries Firestore for override documents in the period window and stores them keyed by ISO date, under
 * this payslip in `_byPayslip`. Non-work values (AL, RD, SICK, SPARE)
 * are kept — getRosterSuggestion needs them to skip the base shift on that day.
 *
 * Returns a Promise resolving to:
 *   'loaded'    — overrides fetched and cached successfully
 *   'base-only' — fetch failed; cache remains empty
 *   'cached'    — answered by the device's persistent cache (offline), not the server; treated
 *                 exactly like 'base-only' (state 'base-only', cache empty) but named apart
 *   'cancelled' — a newer period change superseded this fetch; caller must ignore
 *
 * The caller (paycalc-roster-hint.js) updates the UI after the Promise resolves; this function has no DOM access.
 *
 * @param {{ start: Date, cutoff: Date }} p
 * @param {string} memberName
 * @returns {Promise<'loaded'|'base-only'|'cached'|'cancelled'>}
 */
export async function fetchOverridesForPeriod(p, memberName) {
  const thisToken = _overrideFetchToken;
  try {
    // Narrowed to THIS member: a date-range-only query downloads every member's overrides for the 28-day
    // period on each period change. The (memberName ASC, date ASC) composite index this shape needs is
    // declared in firestore.indexes.json and deployed by deploy-rules.yml.
    const q = query(
      collection(db, COLLECTIONS.overrides),
      where('memberName', '==', memberName),
      where('date', '>=', formatISO(p.start)),
      where('date', '<=', formatISO(p.cutoff))
    );
    const snap = await getDocs(q);
    if (thisToken !== _overrideFetchToken) return 'cancelled';
    // THE PERSISTENT CACHE ANSWERING FOR THE SERVER. Offline, getDocs resolves from IndexedDB instead of
    // throwing — possibly with nothing, for a period this device never fetched. That is not "no recorded
    // changes", so it is never 'loaded': the year fill names the period unreached, and the single Fill
    // neither applies it nor CLEARS on it (clearZeros keys off 'loaded'). The on-screen suggestion falls back
    // to the base pattern under the ⚠ badge, which is the truth. A partial cache is not worth a third state
    // every consumer would have to learn to distrust.
    if (snap?.metadata?.fromCache) {
      _overridesFetchState = 'base-only';
      _byPayslip.set(_payslipKey(p), null);
      return 'cached';
    }
    const map = new Map();
    snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} doc */ doc => {
      const d = doc.data();
      if (!d.date || d.memberName !== memberName) return;
      // THE SHARED RULE (`shouldReplaceOverride`), not a copy of it: an inline copy had already drifted (`>`
      // for its `>=` on a same-class tie), unreachable in practice, which is why a copy is worth removing
      // before the next difference is not.
      const existing = map.get(d.date);
      if (shouldReplaceOverride(existing, d)) map.set(d.date, d);
    });
    _overridesFetchState = 'loaded';
    _byPayslip.set(_payslipKey(p), map);
    return 'loaded';
  } catch (err) {
    // A stale failure must not touch state either — without this check a slow
    // failing fetch from a previous period could overwrite the badge state set
    // by the current period's fetch.
    if (thisToken !== _overrideFetchToken) return 'cancelled';
    console.warn('[paycalc-roster-suggestions] fetchOverridesForPeriod failed — using base roster only:', (/** @type {{ message?: string }|null|undefined} */ (err))?.message ?? err);
    _overridesFetchState = 'base-only';
    _byPayslip.set(_payslipKey(p), null);
    return 'base-only';
  }
}

// ── SUGGESTION ENGINE ─────────────────────────────────────────────────────────
/** A bare Training day from the pattern, on a bank holiday: the contracted day (owner, 7 Nov 2026). */
const BARE_TRAINING_DAY_MINS = 7 * 60;
/** How the day list names those 7 hours — a default the member checks, never a record. */
const BARE_DAY_LABEL = `${BARE_TRAINING_DAY_MINS / 60}h default — adjust to actual`;

/** One day behind an answer, for the card's day list. `type` is the category it counts towards.
 *  @typedef {{ date: Date, shift: string, type: string, source: 'base'|'override' }} RosterDay */
/**
 * The engine's answer for one payslip. Each category's figure sits under its Hours box's own field ids (`satH`
 * / `satM` …, the HM_PAIRS ids), so a reader can index it by field id; how many days make each figure; which
 * came from a recorded change; which buckets hold a DEFAULT the member checks (invariant 1); the days behind
 * it. `none` marks the calendar's complete "no special-rate day" (paycalc-roster-hint.js → `_suggestionOrNone`),
 * which the engine itself never returns — it returns null.
 * @typedef {{
 *   satH: number, satM: number, sunH: number, sunM: number, bhH: number, bhM: number, bhOtH: number, bhOtM: number,
 *   otH: number, otM: number, rdwH: number, rdwM: number, boxH: number, boxM: number,
 *   satCount: number, sunCount: number, bhCount: number, bhOtCount: number, otCount: number, rdwCount: number,
 *   boxCount: number,
 *   satFromOv: boolean, sunFromOv: boolean, bhFromOv: boolean, bhOtFromOv: boolean, boxFromOv: boolean,
 *   rdwFromOv: boolean,
 *   defaulted8h: Record<string, boolean>, defaulted7h: Record<string, boolean>,
 *   memberName: string, days: RosterDay[], none?: true,
 * }} RosterSuggestion
 */

/** @typedef {'sat'|'sun'|'bh'|'bhOt'|'ot'|'rdw'|'box'} BoxType */
/** What a day adds to one Hours box; a day that splits adds two. `guessed`: its minutes are a DEFAULT, not a record.
 *  @typedef {{ type: BoxType, mins: number, shift: string, source: 'base'|'override', guessed: boolean }} DayPart */

const BOX_TYPES = /** @type {const} */ (['sat', 'sun', 'bh', 'bhOt', 'ot', 'rdw', 'box']);

/** @param {string|null|undefined} v */
const _hasTimes = v => !!v && v.includes('-') && v.includes(':');

/**
 * What a day is priced as, once what was recorded on it is read: the value, the kind of record (null for the base roster's own
 * day), and whether a record set it.
 *
 * ABSENCE = FULL PAY (owner decision): a sick/absent day (incl. HA hospital appointments and OD long-term-sick markings) pays
 * exactly as the day underneath — a rostered Saturday/BH keeps its premium at base hours; a weekday contributes nothing extra
 * (basic pay already covers it); a BASE REST DAY contributes nothing at all (the overpay guard for blanket Mon–Fri OD weeks).
 * AL is deliberately NOT changed — leave pay is payroll's own mechanism. A SWAPPED-IN day (a rest-day base whose absence
 * records contracted work in `replacedType`) is shown as Absent by the calendar, and pays as the day underneath here too — but
 * that day's TIMES were never kept (only its type is), so it contributes nothing rather than a guessed figure (paycalc.md
 * invariant 1). A weekday is exact either way: basic pay covers it.
 *
 * PAY FOLLOWS WHAT THE CALENDAR SHOWS (owner decision). A record the Calendar does not draw is priced as the day underneath, by
 * the Calendar's own rule — `isOverrideDisplaySuppressed`, asked rather than restated: leave or an Other day on a Sunday, an
 * Other day or a Spare on 25 or 26 December. Every write path refuses those (CLAUDE.md, the Sunday layers), so only legacy data
 * reaches this; restated inline, a case goes missing, and a rostered Sunday the Calendar draws as worked pays nothing. (Skipping
 * the whole day would silently DROP a worked base Sunday's 1.5× hours while the calendar still showed them.)
 *
 * An OTHER day (OTHER_DAYS.md) is the only record that means "fall back to the day underneath"; every other one REPLACES the
 * base. Its pay lives in ONE place, resolveOtherPay (other-day.js): timed → classified like a recorded shift, `other` marking the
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
 * What one day adds to the Hours boxes. THE ORDER IS THE RULE: Boxing Day (3×) before anything, then Sunday (1.5× whether or not
 * it is also a bank holiday: the higher rate), then a bank holiday, a rest day worked, Saturday, a weekday.
 *
 * THE SPLIT: a record longer than the rostered shift gives its rostered hours to the rostered category and the excess to
 * overtime. A shift recorded on a REST DAY has no rostered shift to cap against (nor has a SPARE: "rostered but shift TBC"), and is
 * a working day moved there (owner decision): every hour is that day's own rostered category ("Ord Basic Pay @1.25", "Bank
 * Holiday Rostered 1.25"), inside the contracted hours, never Rest Day Working or Bank Holiday Overtime on top, which is about a
 * day's basic pay too much. A day that IS rest-day working is recorded as RDW.
 *
 * A TRAINING DAY FROM THE PATTERN HAS NO TIMES (fixed pattern 3, a trainee's weeks). On a bank holiday it is the contracted
 * 7-hour day (owner decision, like the Monday-to-Friday 09:00-16:00 line), whether or not times are recorded on it, flagged as a
 * default the member checks (paycalc.md, invariant 1); else the member would lose their "Bank Holiday Rostered" hours, or have
 * the whole day paid as overtime on top of contracted ones. ONLY a bank holiday: a weekday is contracted basic pay, a Sunday or
 * Boxing Day cannot be a training day, and no pattern has a bare Training Saturday; an overtime split on a weekday would be a
 * category nobody decided. (The Boxing Day and Sunday tests beside the bank holiday's cannot change the answer today:
 * `bhsForYear` holds neither. Kept as belt and braces, so invariant 9's order survives a change to that list.)
 * @param {Date} day @param {string} baseValue @param {ReturnType<typeof pricedAs>} as
 * @returns {DayPart[]}
 */
function dayParts(day, baseValue, as) {
  const dow = day.getDay();   // 0 = Sun, 6 = Sat
  const isBoxing = day.getMonth() === 11 && day.getDate() === 26;
  const isBH = !isBoxing && dow !== 0 && _isDateBH(day);
  /** @param {BoxType} type @param {number} mins @param {string} shift @param {'base'|'override'} source @returns {DayPart} */
  const part = (type, mins, shift, source, guessed = false) => ({ type, mins, shift, source, guessed });

  // An Other day on a rest day: a bank holiday pays as BH overtime ("Bank Holiday Overtime 1.25"), anything else is RDW. The
  // actual times, or the 8h default the member adjusts; never split into overtime.
  if (as.restDay) {
    const { mins, time } = as.restDay;
    return [part(isBH ? 'bhOt' : 'rdw', mins, time ?? `${OTHER_RDW_DEFAULT_MINS / 60}h default — adjust to actual`, 'override', !time)];
  }
  const baseOther = parseOtherValue(baseValue);
  const bareTraining = isBH && !!baseOther && !baseOther.time && !baseOther.rdw;
  if (bareTraining && as.value === baseValue) return [part('bh', BARE_TRAINING_DAY_MINS, BARE_DAY_LABEL, 'base', true)];
  if (!_hasTimes(as.value)) return [];

  /** The rostered shift's minutes; null where there is none to cap against. */
  const rostered = bareTraining ? BARE_TRAINING_DAY_MINS : _hasTimes(baseValue) ? _spanMins(baseValue) : null;
  // NEVER-LESS floor (OTHER_DAYS.md decision 5): a timed Other day that ran SHORT of the rostered shift still pays the FULL shift
  // (training 12:00-16:00 on a base Saturday 13:30-21:00 is 7.5h, not 4h). On a bare Training base that shift is the DEFAULT.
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
    return rostered === null ? [overtime] : [part('bh', rostered, bareTraining ? BARE_DAY_LABEL : baseValue, 'base', bareTraining), overtime];
  }
  const over = as.recorded && rostered !== null ? Math.max(0, mins - rostered) : 0;
  /** @param {BoxType} type */
  const excess = type => over > 0 ? [part(type, over, _fmtOt(over), 'override')] : [];
  if (isBH) return [part('bh', mins - over, as.value, source, lifted && bareTraining), ...excess('bhOt')];
  if (dow === 6) return [part('sat', mins - over, as.value, source), ...excess('ot')];
  // A weekday's rostered hours are contracted basic pay, so only the excess counts. A shift recorded on a weekday rest day (a
  // swap, an ambiguous type) is ignored: it has no predictable pay category, and suggesting one was wrong.
  return excess('ot');
}

/**
 * Scan the period window using the logged-in member's base roster, merged with
 * any admin-entered overrides from Firestore, and add up what each day gives each Hours box (`dayParts`).
 *
 * Returns null if there are no special-category shifts in the period.
 *
 * @param {{ start: Date, cutoff: Date }} p - Pay period object
 * @param {TeamMember|null|undefined} member - teamMembers entry for the logged-in user (caller's responsibility)
 * @returns {RosterSuggestion|null}
 */
export function getRosterSuggestion(p, member) {
  if (!member) return null;
  // This payslip's own recorded changes (see `_byPayslip`); none where it has no fetch back since the
  // reset, unless a unit test injected some (`_testChanges`).
  const key = _payslipKey(p);
  const changes = _byPayslip.has(key) ? (_byPayslip.get(key) || _NO_CHANGES) : _testChanges;

  /** @type {(DayPart & { date: Date })[]} */ const parts = [];
  for (const cur = new Date(p.start); cur <= p.cutoff; cur.setDate(cur.getDate() + 1)) {
    const noon = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 12);
    const iso  = formatISO(cur);
    // A record dated before the member's start date is suppressed, exactly as every display layer
    // suppresses it — the base there is already RD (getBaseShift), and the Calendar shows a rest day,
    // so the suggestion must not pay for one.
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
    // BH overtime only arises from an explicit override on a BH day, never from the base roster alone; likewise RDW.
    bhOtFromOv: true, rdwFromOv: true,
    // Which boxes hold an ESTIMATE from an untimed Other rest day, and which the 7h DEFAULT for a bare Training day.
    defaulted8h: { rdw: guessed('rdw'), bhOt: guessed('bhOt') }, defaulted7h: { bh: guessed('bh') },
    memberName: member.name,
    days: parts.map(({ date, shift, type, source }) => ({ date, shift, type, source })),
  }));
}
