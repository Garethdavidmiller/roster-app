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
 *  hand at all — a shared "last fetched" map used to sit here, and answered for whichever payslip it was. */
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
 * The caller (paycalc-app.js) updates the UI after the Promise resolves; this function has no DOM access.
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

/**
 * Scan the period window using the logged-in member's base roster, merged with
 * any admin-entered overrides from Firestore. Categorises each worked shift into:
 * sat, sun, bh (rostered BH), bhOt (BH overtime), rdw, ot (general overtime), box.
 *
 * Split rule for extended shifts: if an admin override is longer than the base
 * roster (overtime recorded by extending the shift time), the base hours go to
 * the rostered category and the excess goes to the overtime category.
 *
 * Returns null if there are no special-category shifts in the period.
 *
 * @param {{ start: Date, cutoff: Date }} p - Pay period object
 * @param {TeamMember|null|undefined} member - teamMembers entry for the logged-in user (caller's responsibility)
 * @returns {RosterSuggestion|null}
 */
export function getRosterSuggestion(p, member) {
  if (!member) return null;

  let satMins = 0, sunMins = 0, bhMins = 0, bhOtMins = 0, otMins = 0, boxMins = 0, rdwMins = 0;
  let satCount = 0, sunCount = 0, bhCount = 0, bhOtCount = 0, otCount = 0, boxCount = 0, rdwCount = 0;
  let satFromOv = false, sunFromOv = false, bhFromOv = false, boxFromOv = false;
  // Which buckets contain an 8h ESTIMATE from an untimed Other rest-day (the default routes by day:
  // BH → bhOt, else rdw — the flag must follow the minutes; an Other day on 25/26 December is priced
  // as the day underneath, so it never reaches either bucket).
  const defaulted8h = { rdw: false, bhOt: false };
  // …and which hold the 7h DEFAULT for a bare Training day from the pattern on a bank holiday.
  const defaulted7h = { bh: false };
  /** @type {RosterDay[]} */ const days = [];
  // This payslip's own recorded changes (see `_byPayslip`); none where it has no fetch back since the
  // reset, unless a unit test injected some (`_testChanges`).
  const key = _payslipKey(p);
  const changes = _byPayslip.has(key) ? (_byPayslip.get(key) || _NO_CHANGES) : _testChanges;

  const cur = new Date(p.start);
  while (cur <= p.cutoff) {
    const noon = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), 12);
    const iso  = formatISO(cur);
    // A record dated before the member's start date is suppressed, exactly as every display layer
    // suppresses it — the base there is already RD (getBaseShift), and the Calendar shows a rest day,
    // so the suggestion must not pay for one (paycalc-3-6).
    const ov   = isBeforeMemberStart(member, noon) ? undefined : changes.get(iso);

    // Always read baseValue independently so the split logic can compare
    // the override duration against the rostered duration.
    const baseValue = getBaseShift(member, noon);
    let effValue  = ov ? ov.value : baseValue;
    let effType   = ov ? ov.type  : null;

    // Training / Induction / Assessment (OTHER_DAYS.md) — the ONLY override that means
    // "fall back to the day underneath" (every other override REPLACES the base). The pay
    // mapping lives in ONE place: resolveOtherPay (other-day.js, re-exported by override-utils.js).
    //   rdw     → an Other-family rest-day: credit the RDW bucket (actual times, or the 8h
    //             default the member adjusts) and move on — never split into overtime.
    //   timed   → actual times on a rostered day: classify like a shift override, so the
    //             existing base-cap + excess→overtime split applies unchanged below.
    //   as-base → no times: pay exactly as the base shift (weekday → contracted basic,
    //             Sat/BH/Boxing → that day's premium bucket; never less than the shift).
    // ABSENCE = FULL PAY (owner, Jul 2026): a sick/absent day (incl. HA hospital appointments
    // and OD long-term-sick markings) pays exactly as the day underneath — a rostered Saturday/
    // BH keeps its premium at base hours; a weekday contributes nothing extra (basic pay already
    // covers it); a BASE REST DAY contributes nothing at all (the overpay guard for blanket
    // Mon–Fri OD weeks). AL is deliberately NOT changed — leave pay is payroll's own mechanism.
    // A SWAPPED-IN day (a rest-day base whose absence records contracted work in `replacedType`) is
    // shown as Absent by the calendar, and pays as the day underneath here too — but that day's
    // TIMES were never kept (only its type is), so it contributes nothing rather than a guessed
    // figure (paycalc.md invariant 1). A weekday is exact either way: basic pay covers it.
    //
    // PAY FOLLOWS WHAT THE CALENDAR SHOWS (owner, 16 Dec 2026). A record the Calendar does not draw is priced
    // as the day underneath, by the Calendar's own rule — `isOverrideDisplaySuppressed`, asked here rather
    // than restated: leave or an Other day on a Sunday, an Other day or a Spare on 25 or 26 December. Every
    // write path refuses those (CLAUDE.md, the Sunday layers), so only legacy data reaches this; restated
    // inline, the leave case was missing, and a rostered Sunday the Calendar drew as worked paid nothing.
    // (Skipping the whole day would silently DROP a worked base Sunday's 1.5× hours while the calendar
    // still showed them.) Absence always pays as the day underneath, whether or not the Calendar draws it.
    const _underneath = !!ov && (ov.type === 'sick'
      || isOverrideDisplaySuppressed(ov, baseValue, cur.getDay() === 0, isChristmasOrBoxingDay(iso)));
    if (_underneath) {
      effValue = baseValue; effType = null;
    }
    const _otherParsed = ov && !_underneath && ov.type === 'other' ? parseOtherValue(ov.value) : null;
    let _otherFromOv = null;   // null = not an Other day; boolean = fromOv override below
    if (_otherParsed) {
      const _pay = resolveOtherPay(_otherParsed, baseValue);
      if (_pay.mode === 'rdw') {
        // Route the rest-day-worked minutes by the DAY, mirroring a plain rdw override: a bank
        // holiday pays as BH overtime ("Bank Holiday Overtime 1.25"), anything else is RDW. (Boxing
        // Day never reaches here: an Other day there is priced as the day underneath, above.)
        const _mins     = _pay.mins;
        const _labelTxt = _otherParsed.time ?? `${OTHER_RDW_DEFAULT_MINS / 60}h default — adjust to actual`;
        if (_isDateBH(cur)) {
          bhOtMins += _mins; bhOtCount++;
          if (!_otherParsed.time) defaulted8h.bhOt = true;
          days.push({ date: new Date(cur), shift: _labelTxt, type: 'bhOt', source: 'override' });
        } else {
          rdwMins += _mins; rdwCount++;
          if (!_otherParsed.time) defaulted8h.rdw = true;
          days.push({ date: new Date(cur), shift: _labelTxt, type: 'rdw', source: 'override' });
        }
        cur.setDate(cur.getDate() + 1);
        continue;
      }
      if (_pay.mode === 'timed') { effValue = _pay.time;  effType = 'shift'; _otherFromOv = true; }
      else                       { effValue = baseValue;  effType = null;    _otherFromOv = false; }
    }

    // A TRAINING DAY FROM THE PATTERN HAS NO TIMES (fixed pattern 3, a trainee's weeks), so the timed branch
    // below would price it as nothing, and on a bank holiday the member would lose their "Bank Holiday
    // Rostered" hours. It is the contracted 7-hour day there (owner, 7 Nov 2026: "Yes", like the
    // Monday-to-Friday 09:00-16:00 line), flagged as a default the member checks (paycalc.md, invariant 1).
    // Only a bank holiday: a weekday is contracted basic pay, a Sunday or Boxing Day cannot be a training
    // day, and no pattern has a bare Training Saturday. Absence and an untimed Other day on top pay as the
    // day underneath, so they reach this too (effValue is the base).
    const _baseOther = parseOtherValue(baseValue);
    const baseIsBareOther = !!_baseOther && !_baseOther.time && !_baseOther.rdw;
    // The Sunday and 26 December tests cannot change the answer today — `bhsForYear` holds neither (a
    // substitute day moves to the Monday, and Boxing Day is priced at 3× on its own) — and are kept on
    // purpose, as belt and braces: they state invariant 9's order (a Sunday is a Sunday before it is a bank
    // holiday) where the branch is, and survive a change to the bank-holiday list.
    if (effValue === baseValue && baseIsBareOther && cur.getDay() !== 0
        && !(cur.getMonth() === 11 && cur.getDate() === 26) && _isDateBH(cur)) {
      bhMins += BARE_TRAINING_DAY_MINS; bhCount++; defaulted7h.bh = true;
      days.push({ date: new Date(cur), shift: BARE_DAY_LABEL, type: 'bh', source: 'base' });
      cur.setDate(cur.getDate() + 1);
      continue;
    }

    if (effValue && effValue.includes('-') && effValue.includes(':')) {
      let mins = _spanMins(effValue);

      const dow      = cur.getDay(); // 0 = Sun, 6 = Sat
      const isBoxing = cur.getMonth() === 11 && cur.getDate() === 26;
      const isBH     = !isBoxing && _isDateBH(cur);   // `!isBoxing`: belt and braces, as the bare-Training test above
      const fromOv   = _otherFromOv !== null ? _otherFromOv : (!!ov && !_underneath);

      // A BARE TRAINING DAY FROM THE PATTERN IS THE ROSTERED 7-HOUR DAY ON A BANK HOLIDAY — with times
      // recorded on it as much as without. The no-times case is the branch above; a record WITH times (a
      // timed Training day, a plain shift, a rest day worked on top) would find no rostered shift to cap
      // against, and the rest-day branch below would pay the whole day as Bank Holiday Overtime on top of
      // contracted hours. Only on a bank holiday, the one day the owner's decision covers (paycalc.md):
      // inferring an overtime split on a weekday would be a category nobody decided.
      const bareRostered = isBH && dow !== 0 && baseIsBareOther;
      // Pre-compute base duration to cap rostered hours and detect overtime
      // when admin extends a shift beyond the base roster.
      const baseWorked = bareRostered || (baseValue && baseValue.includes('-') && baseValue.includes(':'));
      const baseMins = bareRostered ? BARE_TRAINING_DAY_MINS : baseWorked ? _spanMins(baseValue) : 0;
      // NEVER-LESS floor (OTHER_DAYS.md decision 5): a timed Other day that ran SHORT of the rostered shift
      // still pays the FULL shift — else the split below (Math.min(mins, baseMins)) credits only the
      // Other-day duration (training 12:00-16:00 on a base Saturday 13:30-21:00 would suggest 4h sat instead
      // of 7.5h). Over-runs are unaffected; weekdays are excess-only. On a bare Training base the shift it
      // lifts to is the 7-hour DEFAULT, not a record, so it says so.
      if (_otherFromOv === true && baseWorked && mins < baseMins) {
        mins = baseMins;
        if (bareRostered) defaulted7h.bh = true;
      }

      if (isBoxing) {
        boxMins += mins; boxCount++;
        if (fromOv) boxFromOv = true;
        days.push({ date: new Date(cur), shift: effValue, type: 'box', source: fromOv ? 'override' : 'base' });

      } else if (dow === 0) {
        // Sunday check comes before isBH: Chiltern pays Sunday at 1.5× regardless of
        // whether the day is also a bank holiday — the higher rate takes precedence.
        sunMins += mins; sunCount++;
        if (fromOv) sunFromOv = true;
        days.push({ date: new Date(cur), shift: effValue, type: 'sun', source: fromOv ? 'override' : 'base' });

      } else if (isBH) {
        if (effType === 'rdw') {
          // RDW override on a BH day: if there was also a rostered base shift,
          // show both (rostered hours → bhRow, overtime → bhOtRow).
          if (baseWorked) {
            bhMins   += baseMins; bhCount++;
            bhOtMins += mins;     bhOtCount++;
            if (bareRostered) defaulted7h.bh = true;   // its rostered hours are the 7-hour default
            days.push({ date: new Date(cur), shift: bareRostered ? BARE_DAY_LABEL : baseValue, type: 'bh', source: 'base' });
            days.push({ date: new Date(cur), shift: effValue,  type: 'bhOt', source: 'override' });
          } else {
            bhOtMins += mins; bhOtCount++;
            days.push({ date: new Date(cur), shift: effValue, type: 'bhOt', source: 'override' });
          }
        } else if (fromOv && baseWorked) {
          // Shift override on a rostered BH: cap at base, excess to bhOt.
          const rostered = Math.min(mins, baseMins);
          const ot       = mins - rostered;
          bhMins += rostered; bhCount++;
          bhFromOv = true;
          days.push({ date: new Date(cur), shift: effValue, type: 'bh', source: 'override' });
          if (ot > 0) {
            bhOtMins += ot; bhOtCount++;
            days.push({ date: new Date(cur), shift: _fmtOt(ot), type: 'bhOt', source: 'override' });
          }
        } else {
          // The base roster's own bank holiday shift, or a SHIFT RECORDED ON A REST-DAY BANK HOLIDAY — a
          // working day moved there, priced as the Saturday rule below prices one on a Saturday off (owner,
          // 20 Nov 2026): "Bank Holiday Rostered 1.25", inside the contracted hours, not Bank Holiday
          // Overtime on top (about a day's basic pay too much). A bank holiday worked as rest day working is
          // recorded as RDW and took the effType === 'rdw' branch above ("Bank Holiday Overtime 1.25"). With
          // no rostered shift to cap against (a rest day, or SPARE), every hour is the bank holiday's.
          bhMins += mins; bhCount++;
          if (fromOv) bhFromOv = true;
          days.push({ date: new Date(cur), shift: effValue, type: 'bh', source: fromOv ? 'override' : 'base' });
        }

      } else if (effType === 'rdw') {
        rdwMins += mins; rdwCount++;
        days.push({ date: new Date(cur), shift: effValue, type: 'rdw', source: 'override' });

      } else if (dow === 6) {
        // A SHIFT RECORDED ON A REST-DAY SATURDAY IS A WORKING DAY MOVED THERE (owner, 19 Nov 2026) — a
        // weekday swapped for the Saturday — and pays as a rostered Saturday ("Ord Basic Pay @1.25", inside
        // the contracted hours), never Rest Day Working on top (about a day's basic pay too much). A Saturday
        // that IS rest-day working is recorded as RDW (Admin's RDW pill, or the roster's RDW marker on an
        // import) and took the effType === 'rdw' branch above; a rest-day Other day left through
        // resolveOtherPay. With no rostered shift to cap against (a rest day, or SPARE — "rostered but shift
        // TBC", which carries no times either) every hour is the Saturday's.
        const noShiftToCap = !baseWorked;
        if (fromOv) {
          // A rostered Saturday caps at its shift, the excess going to general overtime.
          const rostered = noShiftToCap ? mins : Math.min(mins, baseMins);
          const ot       = noShiftToCap ? 0    : mins - rostered;
          satMins += rostered; satCount++;
          satFromOv = true;
          days.push({ date: new Date(cur), shift: effValue, type: 'sat', source: 'override' });
          if (ot > 0) {
            otMins += ot; otCount++;
            days.push({ date: new Date(cur), shift: _fmtOt(ot), type: 'ot', source: 'override' });
          }
        } else {
          // Base roster Saturday — contracted shift at 1.25×
          satMins += mins; satCount++;
          days.push({ date: new Date(cur), shift: effValue, type: 'sat', source: 'base' });
        }

      } else {
        // Mon–Fri non-BH non-RDW: base hours are contracted basic pay.
        // Only the excess beyond the base roster counts as overtime.
        // Rest-day weekday shifts via override (swaps, ambiguous types) are ignored here —
        // they don't generate a predictable pay category and were causing false suggestions.
        if (fromOv && baseWorked) {
          const ot = Math.max(0, mins - baseMins);
          if (ot > 0) {
            otMins += ot; otCount++;
            days.push({ date: new Date(cur), shift: _fmtOt(ot), type: 'ot', source: 'override' });
          }
        }
      }
    }
    cur.setDate(cur.getDate() + 1);
  }

  if (!satCount && !sunCount && !bhCount && !bhOtCount && !otCount && !rdwCount && !boxCount) return null;

  return {
    satH:  Math.floor(satMins  / 60), satM:  satMins  % 60,
    sunH:  Math.floor(sunMins  / 60), sunM:  sunMins  % 60,
    bhH:   Math.floor(bhMins   / 60), bhM:   bhMins   % 60,
    bhOtH: Math.floor(bhOtMins / 60), bhOtM: bhOtMins % 60,
    otH:   Math.floor(otMins   / 60), otM:   otMins   % 60,
    rdwH:  Math.floor(rdwMins  / 60), rdwM:  rdwMins  % 60,
    boxH:  Math.floor(boxMins  / 60), boxM:  boxMins  % 60,
    satCount, sunCount, bhCount, bhOtCount, otCount, rdwCount, boxCount,
    satFromOv, sunFromOv, bhFromOv,
    // bhOtFromOv is always true: BH overtime only arises from an explicit override on a BH day,
    // never from the base roster alone. rdwFromOv likewise — base roster never schedules RDW.
    bhOtFromOv: true, boxFromOv, rdwFromOv: true, defaulted8h, defaulted7h,
    memberName: member.name,
    days: days.sort((a, b) => +a.date - +b.date),
  };
}
