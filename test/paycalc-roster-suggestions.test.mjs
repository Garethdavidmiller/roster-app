// @lane unit
/**
 * paycalc-roster-suggestions.test.mjs
 * Tests for getRosterSuggestion, fetchOverridesForPeriod, and override priority.
 * Run with: node --experimental-test-module-mocks scripts/run-tests.mjs test/paycalc-roster-suggestions.test.mjs
 *
 * firebase-client.js is mocked via mock.module() because it imports Firebase
 * from CDN URLs that are unreachable in Node.
 */

import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

// Mutable getter — individual tests can swap this out via _setMockGetDocs().
let _mockGetDocs = async () => ({ forEach: () => {} });

// mock.module must be called before the module under test is imported.
// The query is RECORDED, not discarded: a mock answering `null` could not see the fetch ask for another
// member, or drop the period's last day, while every case below still passed on the docs it was handed.
mock.module('../firebase-client.js', {
  namedExports: {
    db:          null,
    collection:  (_db, name) => ({ collection: name }),
    query:       (coll, ...wheres) => ({ ...coll, wheres }),
    where:       (...clause) => clause,
    getDocs:     (...args) => _mockGetDocs(...args),
    COLLECTIONS: { overrides: 'overrides', huddles: 'huddles', circulars: 'circulars', newsletters: 'newsletters', pushSubscriptions: 'pushSubscriptions', staffContact: 'staffContact', clientErrors: 'clientErrors', linkDesigns: 'linkDesigns' },
  },
});

const {
  getRosterSuggestion,
  _setOverridesForTest,
  _addBhDateForTest,
  _removeBhDateForTest,
  fetchOverridesForPeriod,
  resetOverrides,
  getOverridesFetchState,
} = await import('../paycalc-roster-suggestions.js');
const { bhsForYear } = await import('../paycalc-periods.js');

const { getBaseShift } = await import('../roster-data.js');

const { parseISODate, formatISO } = await import('../date-format.js');
// INVENTED colleagues on the lines the cases need (test-fixtures/invented-members.mjs): the suggestion reads a
// member's line, never who they are.
const { inventedRow } = await import('../test-fixtures/invented-members.mjs');
const fixedMember = inventedRow({ name: 'Q. Fixedexample', rosterType: 'fixed' });
// Q. Fixedexample: fixed roster — Mon–Fri 12:00-19:00 (7h), Sat/Sun RD.
const sBoyexample = inventedRow({ name: 'S. Boyexample', currentWeek: 10 });
const lSpexample = inventedRow({ name: 'L. Spexample', currentWeek: 1 });
// L. Spexample: main wk1 — base WORKED Sunday 2026-05-10 (14:30-23:25, ~8h55m), used for the
// Sunday-training fall-back test (verified against getBaseShift).
// S. Boyexample: main roster wk10 — has a SPARE week in Jan 2026. Base is SPARE on the dates below
// (verified against getBaseShift), used for the spare-week RDW/contracted-Saturday tests:
//   2026-01-19 (Mon)  → SPARE weekday
//   2026-01-24 (Sat)  → SPARE Saturday
// Neither is a bank holiday.

// Helpers

function mockSnap(docs) {
  return { forEach: cb => docs.forEach(d => cb({ data: () => d })) };
}

/**
 * A pay period spanning the given dates. Built at LOCAL NOON with the app's own `parseISODate`, as
 * the app builds its periods — `new Date('YYYY-MM-DD')` is UTC midnight, which is the previous
 * evening anywhere west of UTC, and failed 30 tests there.
 */
function period(...isoStrings) {
  const dates = isoStrings.map(parseISODate).sort((a, b) => a - b);
  return { start: dates[0], cutoff: dates[dates.length - 1] };
}

/** A hand-made recorded change of `type` with `value`. @param {string} type @param {string} value */
const rec = (type, value) => ({ type, value, _ts: 1, _manual: true });

/**
 * The suggestion for the one-day period `iso`, with at most one recorded change in place on that day.
 * @param {string} iso @param {any} member @param {object} [change]
 */
function suggestOn(iso, member, change) {
  _setOverridesForTest(new Map(change ? [[iso, change]] : []));
  return getRosterSuggestion(period(iso), member);
}

/** Asserts a suggestion was made and that each named field of it is exactly the value given. */
function assertFields(/** @type {any} */ s, /** @type {Record<string, unknown>} */ want) {
  assert.ok(s, 'expected a suggestion');
  assert.deepEqual(Object.fromEntries(Object.keys(want).map(k => [k, s[k]])), want);
}

// getRosterSuggestion

describe('getRosterSuggestion — base roster', () => {

  test('returns null for null member', () => {
    assert.strictEqual(suggestOn('2026-04-13', null), null);
  });

  test('plain weekday (no override) → null', () => {
    // 2026-04-08 is Wednesday — Q. Fixedexample base 12:00-19:00, but weekday base hours
    // are contracted basic pay, not a special category.
    assert.strictEqual(suggestOn('2026-04-08', fixedMember), null);
  });

  test('Easter Monday base shift → bh bucket (7h)', () => {
    // 2026-04-06 is Easter Monday — Q. Fixedexample base 12:00-19:00.
    const s = suggestOn('2026-04-06', fixedMember);
    assertFields(s, { bhCount: 1, bhH: 7, bhM: 0 });
    assert.equal(s.satCount + s.sunCount + s.otCount + s.rdwCount + s.boxCount, 0);
  });

});

describe('getRosterSuggestion — overrides via _setOverridesForTest', () => {

  test('BH extended override → bh 7h + bhOt 2h (12:00-21:00 on Easter Monday)', () => {
    const s = suggestOn('2026-04-06', fixedMember, rec('shift', '12:00-21:00'));
    assertFields(s, { bhCount: 1, bhH: 7, bhM: 0, bhOtCount: 1, bhOtH: 2, bhOtM: 0 });
  });

  test('a plain SHIFT on a rest-day bank holiday is a day moved there → Bank Holiday Rostered, not overtime (owner decision)', () => {
    // L. Spexample base = RD on May Day (2026-05-04, a bank holiday). A shift recorded there is a
    // working day moved onto it, priced as the Saturday rule prices one on a Saturday off: "Bank
    // Holiday Rostered 1.25", inside the contracted hours. As Bank Holiday Overtime (to 20 Nov 2026)
    // it was paid on top of them — about a day's basic pay too much for a swap.
    const s = suggestOn('2026-05-04', lSpexample, rec('shift', '09:00-17:00'));
    // bhH: 09:00-17:00, every hour of it: no rostered shift to cap against
    assertFields(s, { bhCount: 1, bhH: 8, bhM: 0 });
    assert.equal(s.bhOtCount, 0, 'a swapped bank holiday must not be priced as Bank Holiday Overtime');
    assert.equal(s.days.find(d => d.type === 'bh')?.source, 'override');
  });

  test('a rest-day bank holiday recorded as RDW is still Bank Holiday Overtime — the record\'s type decides', () => {
    const s = suggestOn('2026-05-04', lSpexample, rec('rdw', '09:00-17:00'));
    assert.ok(s);
    assert.deepEqual([s.bhOtCount, s.bhOtH, s.bhOtM, s.bhCount], [1, 8, 0, 0]);
  });

  test('Saturday recorded as RDW when base is RD → rdw bucket (confirmed payroll rule)', () => {
    // Q. Fixedexample base Sat=RD → a rest day worked, recorded as RDW: Rest Day Working, not the Saturday
    // rate. Gareth confirmed May 2026: a Saturday worked on a rest day is "RDW 1.25".
    const s = suggestOn('2026-04-11', fixedMember, rec('rdw', '10:00-18:00'));
    assertFields(s, { rdwCount: 1, rdwH: 8, rdwM: 0, satCount: 0, otCount: 0 });
  });

  test('a plain SHIFT on a rest-day Saturday is a day moved there → rostered Saturday, not RDW (owner decision)', () => {
    // A weekday swapped for the Saturday: the Tuesday recorded as a rest day, the Saturday as an
    // ordinary shift. The Tuesday record is the realistic shape only — the engine does NOT read it:
    // the record's TYPE on the Saturday alone decides (a plain shift with no weekday change prices
    // the same, deliberately). It pays "Ord Basic Pay @1.25" inside the contracted hours; as RDW it was paid
    // on top of them — about a day's basic pay too much.
    _setOverridesForTest(new Map([
      ['2026-04-07', { type: 'correction', value: 'RD',       _ts: 1, _manual: true }],   // Tuesday made a rest day
      ['2026-04-11', { type: 'shift', value: '10:00-18:00', _ts: 1, _manual: true }],   // Saturday
    ]));
    const s = getRosterSuggestion(period('2026-04-11'), fixedMember);
    assertFields(s, { satCount: 1, satH: 8, satM: 0 });
    assert.equal(s.rdwCount, 0, 'a swapped Saturday must not be priced as Rest Day Working');
    assert.equal(s.otCount, 0);
    assert.equal(s.days.find(d => d.type === 'sat')?.source, 'override');
    assert.equal(s.days.find(d => d.type === 'sat')?.guessed, false, 'a record with its times');
  });

  test('Sunday override → sun bucket', () => {
    const s = suggestOn('2026-04-12', fixedMember, rec('shift', '10:00-18:00'));
    assertFields(s, { sunCount: 1, sunH: 8, sunM: 0 });
  });

  test('RDW override on weekday → rdw bucket', () => {
    const s = suggestOn('2026-04-13', fixedMember, rec('rdw', '14:00-22:00')); // Monday, not BH
    assertFields(s, { rdwCount: 1, rdwH: 8, rdwM: 0, otCount: 0 });
  });

  test('extended weekday shift → overtime only (12:00-21:00 vs base 7h = 2h OT)', () => {
    const s = suggestOn('2026-04-13', fixedMember, rec('shift', '12:00-21:00'));
    assertFields(s, { otCount: 1, otH: 2, otM: 0 });
    assert.equal(s.satCount + s.sunCount + s.bhCount + s.rdwCount + s.boxCount, 0);
  });

  test('weekday override at exact base duration → no overtime', () => {
    assert.strictEqual(suggestOn('2026-04-13', fixedMember, rec('shift', '12:00-19:00')), null);
  });

  test('Boxing Day override → box bucket, not bh or sat', () => {
    // 2026-12-26 is a Saturday. Q. Fixedexample base Sat=RD, override to work.
    const s = suggestOn('2026-12-26', fixedMember, rec('shift', '10:00-18:00'));
    assertFields(s, { boxCount: 1, boxH: 8, bhCount: 0, satCount: 0 });
  });

  test('Boxing Day on a Sunday → box bucket (3×), not sun (1.5×)', () => {
    // 2027-12-26 is a Sunday. 26 Dec is always the 3× Boxing Day rate regardless
    // of weekday (confirmed by Gareth) — the isBoxing check must run BEFORE the
    // Sunday (dow === 0 → 1.5×) branch. Q. Fixedexample base Sun=RD, override to work.
    const s = suggestOn('2027-12-26', fixedMember, rec('shift', '10:00-18:00'));
    assertFields(s, { boxCount: 1, boxH: 8, sunCount: 0, bhCount: 0 });
  });

  test('AL override on BH day → suppresses contribution → null', () => {
    assert.strictEqual(suggestOn('2026-04-06', fixedMember, rec('annual_leave', 'AL')), null);
  });

  test('RDW override on rostered BH → base hours to bh, rdw hours to bhOt', () => {
    // Easter Monday 2026 (2026-04-06): Q. Fixedexample base 12:00-19:00 (7h worked).
    // Admin records an rdw override (extra block, e.g. 20:00-22:00 = 2h).
    // Expected: base 7h → bh bucket, rdw 2h → bhOt bucket. No rdw bucket.
    const s = suggestOn('2026-04-06', fixedMember, rec('rdw', '20:00-22:00'));
    // bhH: base shift 12:00-19:00 · bhOtH: rdw override 20:00-22:00
    assertFields(s, { bhCount: 1, bhH: 7, bhM: 0, bhOtCount: 1, bhOtH: 2, bhOtM: 0 });
    assert.equal(s.satCount + s.sunCount + s.rdwCount + s.otCount + s.boxCount, 0);
  });

});

// Shifts that run past midnight, and a rostered Saturday that ran long
// Every case above uses daytime CEA shifts, so the wrap past midnight (`_spanMins`), which measures the
// worked shift and the base shift it is capped against, could be deleted, or "fixed" to `mins = -mins`,
// with this file green. CES lines finish after midnight routinely, and their Saturdays and Sundays carry
// the premiums this engine exists to pre-fill.
//   F. Moexample (CES): base Tue 2026-04-07 15:30-00:30 (9h), base Sat 2026-04-11 15:00-00:30 (9h30)
//   L. Spexample (main): base Sat 2026-04-25 06:20-14:50 (8h30)
// (verified against getBaseShift).
describe('getRosterSuggestion — overnight shifts and long Saturdays', () => {
  const fMoexample = inventedRow({ name: 'F. Moexample', rosterType: 'ces', role: 'CES' });

  test('an overnight base Saturday counts its real length: 15:00-00:30 is 9h30', () => {
    const s = suggestOn('2026-04-11', fMoexample);
    assertFields(s, { satCount: 1, satH: 9 });
    assert.equal(s.satM, 30, 'not -14h30 (no wrap) and not 14h30 (the sign flipped)');
  });

  test('an overnight weekday shift worked an hour longer → exactly 1h overtime', () => {
    // Both lengths wrap here: the worked 15:30-01:30 (10h) and the base 15:30-00:30 (9h).
    const s = suggestOn('2026-04-07', fMoexample, rec('shift', '15:30-01:30'));
    assert.ok(s);
    assert.equal(s.otCount, 1);
    assert.equal(s.otH, 1, 'the base must wrap too, or the whole shift reads as overtime');
    assert.equal(s.otM, 0);
  });

  test('an overnight Saturday worked longer → the rostered 9h30 at 1.25x, the extra hour as overtime', () => {
    const s = suggestOn('2026-04-11', fMoexample, rec('shift', '15:00-01:30'));
    assertFields(s, { satH: 9, satM: 30, otH: 1, otM: 0 });
  });

  test('a rostered daytime Saturday that ran long: capped at the base, the excess to overtime', () => {
    // The bank-holiday twin of this rule is tested above; the Saturday one was not, so crediting the
    // whole 10h30 at the Saturday rate (no cap) left the file green.
    const s = suggestOn('2026-04-25', lSpexample, rec('shift', '06:20-16:50'));
    assert.ok(s);
    assert.equal(s.satH, 8);
    assert.equal(s.satM, 30, 'the rostered 06:20-14:50');
    assert.equal(s.otCount, 1);
    assert.equal(s.otH, 2, 'the two hours past it are overtime, not Saturday hours');
    assert.equal(s.otM, 0);
  });
});

// Spare weeks: RDW vs contracted Saturday
// Confirmed operational rule (Gareth, Jul 2026): in a spare week a worked Saturday is one of the
// four CONTRACTED days (paid as a rostered Saturday, 1.25×) — UNLESS the roster specifically marks
// it RDW, in which case it is rest-day-worked. And an RDW written on any spare-week day is picked
// up as RDW regardless of the SPARE base. These pin those three cases against a real SPARE base.
describe('getRosterSuggestion — spare weeks (RDW vs contracted Saturday)', () => {

  test('RDW override on a SPARE weekday → rdw bucket (SPARE base does not suppress it)', () => {
    // 2026-01-19 is a Monday, S. Boyexample base = SPARE. An explicit rdw override is picked up because
    // `dayParts` asks the record's type before the Saturday and weekday rules.
    const s = suggestOn('2026-01-19', sBoyexample, rec('rdw', '06:00-14:00'));
    assertFields(s, { rdwCount: 1, rdwH: 8, satCount: 0, otCount: 0 });
  });

  test('SPARE Saturday worked as a plain shift → sat bucket (contracted Saturday, 1.25×), all hours, no OT', () => {
    // 2026-01-24 is a Saturday, S. Boyexample base = SPARE. A plain shift (not marked RDW) is the spare
    // week's actual allocation — one of the four contracted days — so ALL hours go to sat (no base
    // to cap against, so no overtime split), NOT rdw.
    const s = suggestOn('2026-01-24', sBoyexample, rec('shift', '10:00-18:00'));
    assertFields(s, { satCount: 1, satH: 8, otCount: 0, rdwCount: 0 });
  });

  test('SPARE Saturday specifically marked RDW → rdw bucket (RDW wins over the contracted-Saturday rule)', () => {
    // Same Saturday, but the roster marks it RDW → the record's type is asked first, so it
    // is rest-day-worked, not a contracted Saturday.
    const s = suggestOn('2026-01-24', sBoyexample, rec('rdw', '10:00-18:00'));
    assertFields(s, { rdwCount: 1, rdwH: 8, satCount: 0 });
  });

});

// Training / Induction / Assessment (OTHER_DAYS.md)
// Training pays as the day underneath (resolveOtherPay): weekday → contracted
// basic (nothing to suggest), BH → bh bucket, actual times → base-cap + excess→OT,
// TRG RDW → rdw bucket (8h default, member-adjusted). Sundays can never be training.

describe('getRosterSuggestion — training days', () => {

  test('training on a plain weekday → null (contracted basic already covers it)', () => {
    // 2026-04-08 Wed — Q. Fixedexample base 12:00-19:00; TRG resolves as-base → no special category.
    assert.strictEqual(suggestOn('2026-04-08', fixedMember, rec('other', 'TRG')), null);
  });

  test('training on a rostered BANK HOLIDAY → bh bucket at base hours (keeps the premium)', () => {
    // Easter Monday 2026 — Q. Fixedexample base 12:00-19:00 (7h). Induction that day pays as the day.
    const s = suggestOn('2026-04-06', fixedMember, rec('other', 'IND'));
    assertFields(s, { bhCount: 1, bhH: 7 });
    assert.equal(s.rdwCount + s.otCount + s.satCount, 0);
  });

  test('training with ACTUAL times over the base shift → excess to overtime', () => {
    // 2026-04-13 Mon — base 12:00-19:00 (7h); training ran 12:00-21:00 (9h) → 2h OT.
    const s = suggestOn('2026-04-13', fixedMember, rec('other', 'TRG 12:00-21:00'));
    assertFields(s, { otCount: 1, otH: 2, rdwCount: 0 });
  });

  test('TRG RDW with no times → rdw bucket with the 8h default', () => {
    // 2026-04-11 Sat — Q. Fixedexample base RD. Training rest-day defaults to 8h RDW (member adjusts).
    const s = suggestOn('2026-04-11', fixedMember, rec('other', 'TRG RDW'));
    assertFields(s, { rdwCount: 1, rdwH: 8, rdwM: 0 });
    assert.equal(s.otCount + s.satCount, 0);
  });

  test('training on a rest day WITHOUT the RDW flag → still rdw 8h (belt-and-braces, never £0)', () => {
    const s = suggestOn('2026-04-11', fixedMember, rec('other', 'TRG'));
    assertFields(s, { rdwCount: 1, rdwH: 8 });
  });

  test('a (legacy) SUNDAY training override falls back to the BASE — rest-day base → null', () => {
    // 2026-04-12 is a Sunday; the write layers block this, so a doc can only be legacy.
    // Q. Fixedexample base Sunday = RD → nothing to suggest (same as no override).
    assert.strictEqual(suggestOn('2026-04-12', fixedMember, rec('other', 'TRG')), null);
  });

  test('a (legacy) SUNDAY training override does NOT drop a WORKED base Sunday from the suggestion', () => {
    // The display layers suppress a Sunday training and show the base — the engine must match,
    // or the calendar shows a worked Sunday whose 1.5× hours silently vanish from the pre-fill.
    // L. Spexample base Sunday 2026-05-10 = 14:30-23:25 (8h55m) → sun bucket.
    const s = suggestOn('2026-05-10', lSpexample, rec('other', 'TRG'));
    assert.ok(s, 'worked base Sunday must still be suggested');
    assertFields(s, { sunCount: 1, sunH: 8, sunM: 55, rdwCount: 0 });
  });

  // A (LEGACY) OTHER DAY ON CHRISTMAS DAY OR BOXING DAY IS PRICED AS THE DAY UNDERNEATH (owner decision), as a
  // Sunday's is: neither day can be an Other day, so the Calendar draws one saved before as the day without it. Priced as
  // Boxing Day overtime, it put 8 hours at 3× into the suggestion for a day the member's own calendar showed as rest.
  test('a (legacy) Other day on Boxing Day or Christmas Day suggests nothing over a rest day', () => {
    for (const date of ['2026-12-25', '2026-12-26']) {
      for (const value of ['TRG RDW', 'TRG RDW 09:00-18:00', 'MEET']) {
        _setOverridesForTest(new Map([[date, { type: 'other', value, _ts: 1, _manual: true }]]));
        assert.strictEqual(getRosterSuggestion(period(date), fixedMember), null, `${date} ${value}`);
      }
    }
  });
  // …while a PLAIN rest-day working record on Boxing Day is still Boxing Day overtime at 3×.
  test('an rdw record on Boxing Day is still the box bucket at 3×', () => {
    const s = suggestOn('2026-12-26', fixedMember, rec('rdw', '06:00-14:00'));
    assertFields(s, { boxCount: 1, rdwCount: 0 });
  });

  test('NEVER-LESS floor: timed training that ran SHORT of a BH shift still pays the full shift', () => {
    // Easter Monday, base 12:00-19:00 (7h); training ran only 12:00-16:00 (4h). Decision 5:
    // never paid less than the rostered shift — the bh bucket must hold 7h, not 4h.
    const s = suggestOn('2026-04-06', fixedMember, rec('other', 'TRG 12:00-16:00'));
    assert.ok(s);
    assert.equal(s.bhCount, 1);
    assert.equal(s.bhH, 7, 'floored at the base shift, not the short training duration');
    assert.equal(s.bhOtCount, 0);
  });

  test('training on a ROSTERED SATURDAY, no times → sat bucket at base hours (spec table row)', () => {
    // L. Spexample base Sat 2026-04-04 = 13:30-21:00 (7h30).
    const s = suggestOn('2026-04-04', lSpexample, rec('other', 'IND'));
    assertFields(s, { satCount: 1, satH: 7, satM: 30 });
    assert.equal(s.rdwCount + s.otCount, 0);
  });

  test('NEVER-LESS floor on a rostered Saturday: short timed training pays the full 7h30', () => {
    const s = suggestOn('2026-04-04', lSpexample, rec('other', 'TRG 13:30-17:30'));
    assertFields(s, { satCount: 1, satH: 7 });
    assert.equal(s.satM, 30, 'floored — 4h of training on a 7h30 Saturday still pays 7h30');
    assert.equal(s.otCount, 0);
  });

  test('defaulted8h flag is PER BUCKET and follows the routed minutes', () => {
    // Untimed rest-day default on a plain Saturday → the estimate is in the rdw bucket.
    _setOverridesForTest(new Map([
      ['2026-04-11', { type: 'other', value: 'TRG RDW', _ts: 1, _manual: true }],
    ]));
    let s = getRosterSuggestion(period('2026-04-11'), fixedMember);
    assert.deepEqual(s.defaulted8h, { rdw: true, bhOt: false });
    // Actual times → no estimate anywhere.
    _setOverridesForTest(new Map([
      ['2026-04-11', { type: 'other', value: 'TRG RDW 09:00-17:00', _ts: 1, _manual: true }],
    ]));
    s = getRosterSuggestion(period('2026-04-11'), fixedMember);
    assert.deepEqual(s.defaulted8h, { rdw: false, bhOt: false });
    // Untimed default routed to a BANK HOLIDAY → the estimate flag must follow it to bhOt
    // (previously the global flag mis-badged the rdw row, or vanished when rdwCount was 0).
    _addBhDateForTest(2026, '2026-04-11');
    try {
      _setOverridesForTest(new Map([
        ['2026-04-11', { type: 'other', value: 'TRG RDW', _ts: 1, _manual: true }],
      ]));
      s = getRosterSuggestion(period('2026-04-11'), fixedMember);
      assert.deepEqual(s.defaulted8h, { rdw: false, bhOt: true });
      assert.equal(s.bhOtH, 8);
    } finally {
      _removeBhDateForTest(2026, '2026-04-11');
    }
  });

  test('TRG RDW on a BANK HOLIDAY → bhOt bucket (mirrors a plain rdw override on a BH)', () => {
    // Inject a BH on 2026-04-11 (Sat, Q. Fixedexample base RD) via the test hook.
    _addBhDateForTest(2026, '2026-04-11');
    try {
      const s = suggestOn('2026-04-11', fixedMember, rec('other', 'TRG RDW'));
      assertFields(s, { bhOtCount: 1, bhOtH: 8, rdwCount: 0 });
    } finally {
      _removeBhDateForTest(2026, '2026-04-11');
    }
  });

  test('training in a SPARE week → null (one of the four contracted days; basic pay covers it)', () => {
    // 2026-01-24 Sat — S. Boyexample base SPARE (verified date). Not a rest day, so NOT rdw.
    assert.strictEqual(suggestOn('2026-01-24', sBoyexample, rec('other', 'TRG')), null);
  });

});

// Absence = full pay (owner decision)
// A sick/absent day (incl. HA hospital appointments and OD long-term-sick markings)
// pays exactly as the day underneath: premium days keep their premium at base hours;
// a base REST day contributes nothing (the overpay guard for blanket Mon–Fri OD weeks).
// AL is deliberately unchanged (suppresses — leave pay is payroll's own mechanism).

describe('getRosterSuggestion — absence pays as the day underneath (full pay)', () => {

  test('absence on a rostered SATURDAY → sat bucket at base hours (premium kept)', () => {
    // L. Spexample base Sat 2026-04-04 = 13:30-21:00 (7h30).
    const s = suggestOn('2026-04-04', lSpexample, rec('sick', 'SICK'));
    assert.ok(s, 'full-pay absence must keep the Saturday premium');
    assertFields(s, { satCount: 1, satH: 7, satM: 30 });
    assert.equal(s.rdwCount + s.otCount, 0);
    // The hours are the ROSTER'S, not a recorded time, so the row must not be badged "Recorded change"
    // (_confBadge reads this flag). Treating the absence as an ordinary override moved no money and left
    // this file green.
    assert.equal(s.satFromOv, false, 'an absence is paid from the roster, not from a recorded shift');
  });

  test('absence on a rostered BANK HOLIDAY → bh bucket at base hours', () => {
    // Easter Monday 2026 — Q. Fixedexample base 12:00-19:00 (7h).
    const s = suggestOn('2026-04-06', fixedMember, rec('sick', 'SICK'));
    assertFields(s, { bhCount: 1, bhH: 7 });
    assert.equal(s.bhFromOv, false, 'an absence is paid from the roster, not from a recorded shift');
  });

  test('absence on a plain weekday → null (basic pay already covers it)', () => {
    assert.strictEqual(suggestOn('2026-04-08', fixedMember, rec('sick', 'SICK')), null);
  });

  test('OVERPAY GUARD: absence on a base REST day contributes nothing', () => {
    // The blanket Mon–Fri "OD" marking on a long-term sick member must not pay for
    // days their base roster had as rest. Q. Fixedexample base Sat 2026-04-11 = RD.
    assert.strictEqual(suggestOn('2026-04-11', fixedMember, rec('sick', 'SICK')), null);
  });

  test('absence on a SWAPPED-IN rest day (contracted replacedType) → nothing, because its times were never kept', () => {
    // The calendar shows this day as Absent, and it pays as the day underneath — but
    // `replacedType` carries only the TYPE of that day, so there are no hours to credit and none are
    // invented (paycalc.md invariant 1). Q. Fixedexample base Sat 2026-04-11 = RD.
    _setOverridesForTest(new Map([
      ['2026-04-11', { type: 'sick', value: 'SICK', replacedType: 'shift', _ts: 1, _manual: true }],
    ]));
    assert.strictEqual(getRosterSuggestion(period('2026-04-11'), fixedMember), null);
  });

});

// fetchOverridesForPeriod — priority

describe('fetchOverridesForPeriod — override priority', () => {

  test('docs for other members are ignored', async () => {
    const date = '2026-04-11';
    _mockGetDocs = async () => mockSnap([
      { date, memberName: 'G. Miller', type: 'shift', value: '08:00-16:00', source: 'manual', createdAt: { toMillis: () => 1000 } },
    ]);
    resetOverrides('checking');
    await fetchOverridesForPeriod(period(date), 'Q. Fixedexample');
    // No override for Q. Fixedexample → base Sat=RD → null
    assert.strictEqual(getRosterSuggestion(period(date), fixedMember), null);
  });

  test('the query asks for THIS member\'s records over the WHOLE period, first day and last included', async () => {
    /** @type {any} */ let asked = null;
    _mockGetDocs = async (q) => { asked = q; return mockSnap([]); };
    resetOverrides('checking');
    await fetchOverridesForPeriod(period('2026-04-05', '2026-05-02'), 'Q. Fixedexample');
    assert.deepEqual(asked, { collection: 'overrides', wheres: [
      ['memberName', '==', 'Q. Fixedexample'], ['date', '>=', '2026-04-05'], ['date', '<=', '2026-05-02'],
    ] });
  });

  test('getDocs failure → returns base-only, cache remains empty', async () => {
    const date = '2026-04-11';
    // The PREVIOUS payslip's recorded changes are still in the cache when the next one is opened — a
    // shift on this Saturday, which would suggest 9h of Saturday hours. This test used to empty the cache itself
    // before asserting, so it could not see a leak: deleting the clear in
    // resetOverrides left the whole file green, and a failed fetch would then have shown one payslip
    // the other's hours.
    _setOverridesForTest(new Map([
      [date, { type: 'shift', value: '10:00-19:00', _ts: 1, _manual: true }],
    ]));
    assert.equal(getRosterSuggestion(period(date), fixedMember)?.satH, 9, 'premise: the stale override would be suggested');
    _mockGetDocs = async () => { throw new Error('network error'); };
    resetOverrides('checking');
    const result = await fetchOverridesForPeriod(period(date), 'Q. Fixedexample');
    assert.equal(result, 'base-only');
    assert.equal(getOverridesFetchState(), 'base-only', 'the badge must say the recorded changes are not included');
    // Nothing cached → the base roster alone → Q. Fixedexample's base Saturday is a rest day → nothing to suggest.
    assert.strictEqual(getRosterSuggestion(period(date), fixedMember), null, 'a failed fetch must not leave the last payslip\'s changes in place');
  });

  // AN ANSWER FROM THIS DEVICE'S CACHE IS NOT THE SERVER'S. With the persistent
  // local cache on, an OFFLINE getDocs does not throw — it resolves from IndexedDB, which may hold
  // nothing for a period never fetched. Reported as 'loaded', that told the year fill "no recorded
  // changes" (base-only fills written and marked entered), and told the single Fill to CLEAR hours
  // the calendar merely could not see. So it is its own answer, and the state stays base-only.
  test('a snapshot served from the local cache → "cached", state base-only, nothing applied', async () => {
    const date = '2026-04-11';
    _mockGetDocs = async () => ({ ...mockSnap([
      { date, memberName: 'Q. Fixedexample', type: 'shift', value: '10:00-19:00', source: 'manual', createdAt: { toMillis: () => 1 } },
    ]), metadata: { fromCache: true } });
    resetOverrides('checking');
    const result = await fetchOverridesForPeriod(period(date), 'Q. Fixedexample');
    assert.equal(result, 'cached');
    assert.equal(getOverridesFetchState(), 'base-only', 'the badge must not claim recorded changes are included');
    assert.strictEqual(getRosterSuggestion(period(date), fixedMember), null, 'an unconfirmed cache answer is not applied');
  });

  test('CONTROL: a server snapshot (fromCache false) is still "loaded"', async () => {
    const date = '2026-04-11';
    _mockGetDocs = async () => ({ ...mockSnap([]), metadata: { fromCache: false } });
    resetOverrides('checking');
    assert.equal(await fetchOverridesForPeriod(period(date), 'Q. Fixedexample'), 'loaded');
    assert.equal(getOverridesFetchState(), 'loaded');
  });

});

// EACH PAYSLIP KEEPS ITS OWN RECORDED CHANGES (the paycalc-2-8 lead)
// The year fill fetches payslip after payslip into this module while the payslip on screen stays
// put. With one map and one "loaded", that payslip read 'loaded' and priced itself from the last
// payslip the fill had reached — its recorded Saturday back to nothing — and its Replace cleared
// what the other payslip's map called zero. Each answer is kept under the payslip it is for.
describe('getRosterSuggestion — each payslip reads its own recorded changes', () => {
  // Q. Fixedexample's Saturdays are rest days, so a recorded shift on one is 9h of Saturday hours (a moved
  // day, since 19 Nov 2026), and without it nothing.
  const onScreen  = period('2026-04-11');
  const elsewhere = period('2026-05-16');
  const recordedSat = () => mockSnap([{ date: '2026-04-11', memberName: 'Q. Fixedexample', type: 'shift',
    value: '10:00-19:00', source: 'manual', createdAt: { toMillis: () => 1 } }]);

  test("a later fetch for another payslip leaves this one its own changes, and its own 'loaded'", async () => {
    resetOverrides('checking');
    _mockGetDocs = async () => recordedSat();
    await fetchOverridesForPeriod(onScreen, 'Q. Fixedexample');
    _mockGetDocs = async () => mockSnap([]);
    // …and the year fill moves on to its next period:
    await fetchOverridesForPeriod(elsewhere, 'Q. Fixedexample');
    assert.equal(getRosterSuggestion(onScreen, fixedMember)?.satH, 9,
      'the payslip on screen was priced from the last payslip fetched, without its own recorded change');
    assert.equal(getOverridesFetchState(onScreen), 'loaded');
  });

  test("a payslip with no answer of its own is not 'loaded' because another payslip is", async () => {
    resetOverrides('checking');
    _mockGetDocs = async () => mockSnap([]);
    await fetchOverridesForPeriod(elsewhere, 'Q. Fixedexample');
    assert.equal(getOverridesFetchState(onScreen), 'checking', "another payslip's answer stood in for this one's");
    assert.equal(getOverridesFetchState(elsewhere), 'loaded');
  });

  test('a payslip whose own fetch failed, or came from the device cache, says so while another stays loaded', async () => {
    resetOverrides('checking');
    _mockGetDocs = async () => recordedSat();
    await fetchOverridesForPeriod(onScreen, 'Q. Fixedexample');
    _mockGetDocs = async () => { throw new Error('network error'); };
    await fetchOverridesForPeriod(elsewhere, 'Q. Fixedexample');
    assert.equal(getOverridesFetchState(elsewhere), 'base-only', 'a failed fetch must be named for its payslip');
    _mockGetDocs = async () => ({ ...mockSnap([]), metadata: { fromCache: true } });
    const third = period('2026-06-13');
    await fetchOverridesForPeriod(third, 'Q. Fixedexample');
    assert.equal(getOverridesFetchState(third), 'base-only', 'a cache answer must be named for its payslip');
    assert.equal(getOverridesFetchState(onScreen), 'loaded', '…and neither touches the payslip that did load');
    assert.equal(getRosterSuggestion(onScreen, fixedMember)?.satH, 9);
  });

  test('read again with no answer, a payslip keeps the changes it has', async () => {
    resetOverrides('checking');
    _mockGetDocs = async () => recordedSat();
    await fetchOverridesForPeriod(onScreen, 'Q. Fixedexample');
    for (const again of [async () => { throw new Error('network error'); }, async () => ({ ...mockSnap([]), metadata: { fromCache: true } })]) {
      _mockGetDocs = /** @type {any} */ (again);
      assert.notEqual(await fetchOverridesForPeriod(onScreen, 'Q. Fixedexample'), 'loaded', 'a Fill must still not clear on it');
      assert.deepEqual([getOverridesFetchState(onScreen), getRosterSuggestion(onScreen, fixedMember)?.satH], ['loaded', 9]);
    }
  });

  test('a reset forgets every payslip, so a period change can never inherit an earlier answer', async () => {
    resetOverrides('checking');
    _mockGetDocs = async () => recordedSat();
    await fetchOverridesForPeriod(onScreen, 'Q. Fixedexample');
    resetOverrides('checking');
    assert.equal(getOverridesFetchState(onScreen), 'checking');
    assert.strictEqual(getRosterSuggestion(onScreen, fixedMember), null, "the last period's recorded change outlived the reset");
  });

  test('CONTROL: with no payslip named, the state is whatever the last fetch left, as before', async () => {
    resetOverrides('checking');
    _mockGetDocs = async () => recordedSat();
    await fetchOverridesForPeriod(onScreen, 'Q. Fixedexample');
    _mockGetDocs = async () => { throw new Error('network error'); };
    await fetchOverridesForPeriod(elsewhere, 'Q. Fixedexample');
    assert.equal(getOverridesFetchState(), 'base-only');
  });
});

// ONLY 26 DECEMBER IS BOXING DAY (17 Nov 2026)
// The bank-holiday list drops 26 December alone (it is priced at 3× on its own) — a `month === 11 &&
// date === 26` whose `&&` could become `||` with this file green, taking Christmas Day, the substitute
// bank holiday and any 26th out of the bank holidays (their hours lost). An Other-family rest day is
// never 3×: on 25/26 December it is priced as the day underneath, and on any other day it is RDW. An invented member on fixed pattern 1 (Mon–Fri 12:00-19:00,
// weekends at rest), so the base shifts are the pattern's own.
describe('getRosterSuggestion — only 26 December is Boxing Day', () => {
  const A_PERSON = { name: 'A. Person', currentWeek: 1, rosterType: 'fixed', role: 'CEA' };
  test('the bank-holiday list keeps Christmas Day, the substitute day and any other 26th', () => {
    const y26 = bhsForYear(2026).map(formatISO), y25 = bhsForYear(2025).map(formatISO);
    assert.ok(y26.includes('2026-12-25'), 'Christmas Day is a bank holiday');
    assert.ok(y26.includes('2026-12-28'), 'Mon 28 Dec 2026, the substitute for a Saturday Boxing Day, is a bank holiday');
    assert.ok(y25.includes('2025-05-26'), 'the Spring bank holiday on Mon 26 May 2025 is a bank holiday');
    assert.ok(!y25.includes('2025-12-26'), 'Boxing Day itself is priced on its own, at 3×');
  });

  test('a rostered shift on the substitute day is Bank Holiday Rostered', () => {
    const s = suggestOn('2026-12-28', A_PERSON);   // Mon, base 12:00-19:00
    assert.ok(s, 'the substitute bank holiday must not read as an ordinary Monday');
    assert.deepEqual([s.bhCount, s.bhH, s.bhM, s.boxCount], [1, 7, 0, 0]);
  });

  test('a rostered shift on a bank holiday that falls on a 26th is Bank Holiday Rostered', () => {
    const s = suggestOn('2025-05-26', A_PERSON);   // Spring bank holiday, base 12:00-19:00
    assert.ok(s);
    assert.deepEqual([s.bhCount, s.bhH, s.boxCount], [1, 7, 0]);
  });

  test('a rest day worked on Christmas Day is Bank Holiday Overtime', () => {
    const s = suggestOn('2026-12-25', A_PERSON, rec('rdw', '09:00-17:00'));   // base RD (Christmas)
    assert.ok(s);
    assert.deepEqual([s.bhOtCount, s.bhOtH, s.rdwCount, s.boxCount], [1, 8, 0, 0]);
  });

  test('a training rest day in December, or on another month\'s 26th, is Rest Day Working — not 3×', () => {
    for (const day of ['2026-12-19', '2026-09-26']) {                // both Saturdays, base RD
      _setOverridesForTest(new Map([[day, { type: 'other', value: 'TRG RDW', _ts: 1, _manual: true }]]));
      const s = getRosterSuggestion(period(day), A_PERSON);
      assert.ok(s, day);
      assert.deepEqual([s.rdwCount, s.rdwH, s.boxCount], [1, 8, 0], `${day} is not Boxing Day`);
    }
  });
});

// A BANK HOLIDAY THAT IS A SATURDAY goes in the bank holiday's row, not Saturday's. Both pay 1.25×, so only the row could be wrong. Christmas Day 2027 is the next one.
describe('getRosterSuggestion — a bank holiday on a Saturday', () => {
  test('a shift worked on it is Bank Holiday Rostered, and no Saturday', () => {
    _addBhDateForTest(2026, '2026-06-06');
    try {
      const s = suggestOn('2026-06-06', fixedMember, rec('shift', '10:00-18:00'));
      assert.ok(s, 'expected a suggestion');
      assert.deepEqual([s.bhCount, s.bhH, s.satCount], [1, 8, 0]);
    } finally { _removeBhDateForTest(2026, '2026-06-06'); }
  });
});

// A DAY'S BANK HOLIDAYS ARE ITS OWN YEAR'S (1 Jan 2027). One payslip holds December and January, and nothing here had a New Year's Day: read off the year
// before, it was an ordinary Friday and every test passed.
describe('getRosterSuggestion — New Year\'s Day, on the payslip that crosses the year', () => {
  const A_PERSON = { name: 'A. Person', currentWeek: 1, rosterType: 'fixed', role: 'CEA' };
  test('rostered, it is Bank Holiday Rostered; a rest day worked, Bank Holiday Overtime; and the day after is neither', () => {
    assertFields(suggestOn('2027-01-01', A_PERSON), { bhCount: 1, bhH: 7, bhM: 0, bhOtCount: 0 });   // Friday, base 12:00-19:00
    assertFields(suggestOn('2027-01-01', A_PERSON, rec('rdw', '09:00-17:00')), { bhOtCount: 1, bhOtH: 8, rdwCount: 0 });
    assertFields(suggestOn('2027-01-02', A_PERSON, rec('rdw', '09:00-17:00')), { rdwCount: 1, rdwH: 8, bhOtCount: 0 });
  });
  test('the whole payslip, 13 December to 9 January, holds each of its four once', () => {
    _setOverridesForTest(new Map([['2026-12-25', rec('rdw', '09:00-17:00')], ['2026-12-26', rec('rdw', '09:00-17:00')]]));
    const days = getRosterSuggestion({ start: parseISODate('2026-12-13'), cutoff: parseISODate('2027-01-09') }, A_PERSON);
    assertFields(days, { bhCount: 2, bhH: 14, bhOtCount: 1, bhOtH: 8, boxCount: 1, boxH: 8 });   // 28 Dec and 1 Jan rostered; Christmas Day; Boxing Day
  });
});

// Sunday-on-BH payroll rule
describe('getRosterSuggestion — Sunday-on-BH payroll rule', () => {

  test('Sunday-on-BH: Sunday wins (sun bucket at 1.5×, not bh bucket)', () => {
    // Chiltern rule: Sunday always pays at 1.5×, regardless of whether it is also
    // a bank holiday. The dow===0 check is before isBH in the suggestion engine.
    // 2026-06-07 is a Sunday. Inject it as a BH to verify the ordering.
    _addBhDateForTest(2026, '2026-06-07');
    try {
      const s = suggestOn('2026-06-07', fixedMember, rec('shift', '10:00-18:00'));
      assert.ok(s, 'expected a suggestion for the Sunday override');
      assert.equal(s.sunCount, 1, 'Sunday-on-BH must go to sun bucket, not bh bucket');
      assert.equal(s.bhCount,  0, 'Sunday-on-BH must not go to bh bucket');
    } finally {
      _removeBhDateForTest(2026, '2026-06-07');   // a failure here must not leave a bank holiday for later cases
    }
  });

});

// A SHIFT CHANGE ON A WEEKDAY REST DAY IS NEVER INFERRED (invariant 11; contracts-b-5)
// The first half of paycalc.md invariant 11 — swap shifts and rest-day weekday changes are never
// inferred — rests on ONE condition in `dayParts`, `rostered !== null`: a rest-day base has no rostered
// shift, so without it the whole shift is "excess" and is offered as Overtime 1.25, which
// "Fill from calendar" then saves. Every weekday fixture above sits on a worked base, so deleting
// it left this file green.
describe('getRosterSuggestion — a shift change on a weekday rest day', () => {
  const RD_TUE = '2026-06-09';

  test('the fixture is a weekday rest day', async () => {
    const { getBaseShift } = await import('../roster-data.js');
    assert.equal(getBaseShift(lSpexample, parseISODate(RD_TUE)), 'RD');
  });

  test('a plain shift recorded there suggests no overtime — a swap pays in ways the app cannot predict', () => {
    _setOverridesForTest(new Map([[RD_TUE, { type: 'shift', value: '09:00-17:00', _ts: 1, _manual: true }]]));
    assert.equal(getRosterSuggestion(period(RD_TUE), lSpexample), null, 'the whole shift was offered as Overtime 1.25');
  });

  test('CONTROL: a rest day worked recorded there is Rest Day Working', () => {
    _setOverridesForTest(new Map([[RD_TUE, { type: 'rdw', value: '09:00-17:00', _ts: 1, _manual: true }]]));
    const s = getRosterSuggestion(period(RD_TUE), lSpexample);
    assert.equal(s?.rdwH, 8);
    assert.equal(s?.otH, 0);
  });
});

// A RECORD DATED BEFORE THE MEMBER STARTED (paycalc-3-6)
// Every display layer suppresses a recorded change dated before a member's start date
// (`isBeforeMemberStart`, override-utils.js: "Always call this helper"), so the Calendar shows a rest
// day there. The suggestion engine did not ask, and counted the record — then the page applied it to
// the estimate on view: pay for a day the app itself says came before they started.
describe('getRosterSuggestion — a record dated before the member\'s start date', () => {
  const joiner = { ...fixedMember, startDate: new Date(2026, 3, 13) };   // starts Mon 13 Apr 2026

  test('suggests nothing for a bank holiday or a Saturday worked before the start date', () => {
    _setOverridesForTest(new Map([
      ['2026-04-06', { type: 'shift', value: '12:00-21:00', _ts: 1, _manual: true }],   // Easter Monday
      ['2026-04-11', { type: 'shift', value: '10:00-18:00', _ts: 1, _manual: true }],   // a Saturday
    ]));
    assert.equal(getRosterSuggestion(period('2026-04-05', '2026-04-12'), joiner), null,
      'the Calendar shows rest days there, and the pay suggestion counted the records anyway');
  });

  test('CONTROL: the same kind of record from the start date on is counted', () => {
    _setOverridesForTest(new Map([['2026-04-18', { type: 'shift', value: '10:00-18:00', _ts: 1, _manual: true }]]));
    assert.equal(getRosterSuggestion(period('2026-04-13', '2026-04-19'), joiner)?.satH, 8);
  });
});

// A TRAINING DAY FROM THE PATTERN ON A BANK HOLIDAY (owner decision)
// Fixed pattern 3 is a bare TRG Monday to Friday — no times — and the engine prices only a timed
// day, so a bank holiday inside a trainee's weeks suggested no "Bank Holiday Rostered" hours at all,
// where the 09:00-16:00 line it stands for suggests 7. The owner's answer: suggest the 7 hours,
// flagged as a default the member checks.
describe('getRosterSuggestion — a bare Training day from the pattern on a bank holiday', () => {
  const trainee = inventedRow({ name: 'M. Caexample', rosterType: 'fixed', currentWeek: 3 });
  const BH = '2026-10-14';   // a Wednesday inside her training weeks, made a bank holiday for the test

  test('the fixture is a Training day with no times', async () => {
    const { getBaseShift } = await import('../roster-data.js');
    assert.equal(getBaseShift(trainee, parseISODate(BH)), 'TRG');
  });

  test('suggests the 7-hour day as Bank Holiday Rostered, flagged as a default', () => {
    _addBhDateForTest(2026, BH);
    try {
      _setOverridesForTest(new Map());
      const s = getRosterSuggestion(period(BH), trainee);
      assert.ok(s, 'a suggestion, not nothing');
      assertFields(s, { bhH: 7, bhM: 0, bhCount: 1 });
      assert.deepEqual(s.defaulted7h, { bh: true });
      assert.equal(s.days.find(d => d.type === 'bh')?.shift, '7h default — adjust to actual');
      assert.equal(s.days.find(d => d.type === 'bh')?.guessed, true, 'the payslip check would send them to look for it (paycalc-check.js → calendarWeeks)');
    } finally {
      _removeBhDateForTest(2026, BH);
    }
  });

  test('an absence on it still pays as the day underneath — the same 7 hours', () => {
    _addBhDateForTest(2026, BH);
    try {
      _setOverridesForTest(new Map([[BH, { type: 'sick', value: 'SICK', _ts: 1, _manual: true }]]));
      assert.equal(getRosterSuggestion(period(BH), trainee)?.bhH, 7);
    } finally {
      _removeBhDateForTest(2026, BH);
    }
  });

  // THE BUCKET, NOT ONLY THE SUM (paycalc-3-4). This case used to assert `bhH + bhOtH === 8`, which
  // stayed true while all eight hours sat in Bank Holiday OVERTIME: a record with times found no
  // rostered shift to cap against (the base has none), so the branch for a bank holiday worked on a
  // REST day took the whole day. Overtime is paid on top of contracted hours; rostered hours only
  // carry the premium — so a seven-hour day was over-suggested by a day's basic pay. The rostered day
  // on a bank holiday is the 7-hour day, with or without times on record.
  /** Suggest the bank holiday with this one record on it. */
  function withRecord(/** @type {any} */ ov) {
    _addBhDateForTest(2026, BH);
    try {
      _setOverridesForTest(new Map([[BH, { _ts: 1, _manual: true, ...ov }]]));
      return /** @type {any} */ (getRosterSuggestion(period(BH), trainee));
    } finally {
      _removeBhDateForTest(2026, BH);
    }
  }

  test('recorded times replace the default — the rostered 7 hours, the excess as overtime', () => {
    const s = withRecord({ type: 'other', value: 'TRG 09:00-17:00' });
    assert.equal(s.bhH, 7, 'the rostered day went to Bank Holiday Overtime');
    assert.equal(s.bhOtH, 1, 'only the hour past the 7-hour day is overtime');
    assert.deepEqual(s.defaulted7h, { bh: false }, 'the eight hours are on record');
  });

  test('a 7-hour Training day, or a plain shift, is all Bank Holiday Rostered', () => {
    for (const ov of [{ type: 'other', value: 'TRG 09:00-16:00' }, { type: 'shift', value: '09:00-16:00' }]) {
      const s = withRecord(ov);
      assert.equal(s.bhH, 7, `${ov.value}: the rostered day was paid as overtime`);
      assert.equal(s.bhOtH, 0, ov.value);
      assert.equal(s.bhOtCount, 0, ov.value);
    }
  });

  test('a Training day that ran short still pays the 7-hour day — flagged, because the 7 is not on record', () => {
    const s = withRecord({ type: 'other', value: 'TRG 09:00-14:00' });
    assert.equal(s.bhH, 7, 'never paid less than the rostered day (OTHER_DAYS.md decision 5)');
    assert.equal(s.bhOtH, 0);
    assert.deepEqual(s.defaulted7h, { bh: true });
  });

  test('a plain shift recorded short is the shift recorded — a shift replaces the day', () => {
    const s = withRecord({ type: 'shift', value: '09:00-14:00' });
    assert.equal(s.bhH, 5);
    assert.equal(s.bhOtH, 0);
    assert.deepEqual(s.defaulted7h, { bh: false });
  });

  test('a rest day worked recorded on top adds to the rostered day, as on any rostered bank holiday', () => {
    const s = withRecord({ type: 'rdw', value: '18:00-20:00' });
    assert.equal(s.bhH, 7, 'the rostered day was dropped');
    assert.equal(s.bhOtH, 2);
    assert.deepEqual(s.defaulted7h, { bh: true }, 'the 7 rostered hours here are the default');
  });

  test('on an ordinary weekday it suggests nothing — the day is contracted basic pay', () => {
    _setOverridesForTest(new Map());
    assert.equal(getRosterSuggestion(period(BH), trainee), null);
  });

  test('…even with long times recorded: the 7-hour day is a bank-holiday decision, not a weekday one', () => {
    // Splitting a long weekday Training day into overtime would infer a category nobody decided
    // (invariant 11) — the owner's 7 hours answer the bank holiday only.
    _setOverridesForTest(new Map([[BH, { type: 'other', value: 'TRG 09:00-18:00', _ts: 1, _manual: true }]]));
    assert.equal(getRosterSuggestion(period(BH), trainee), null);
  });
});

// PAY FOLLOWS WHAT THE CALENDAR SHOWS (owner decision)
// The Calendar does not draw leave on a Sunday (`isOverrideDisplaySuppressed`, display layer 5): a legacy
// record there shows the base, so a rostered Sunday reads as worked. The engine restated the Sunday and
// Christmas rules inline for Other days and absence only, and priced that Sunday as leave — nothing — while
// the Calendar drew 1.5× hours. It now asks the Calendar's own rule.
describe('getRosterSuggestion — a record the Calendar does not draw is priced as the day underneath', () => {
  test('legacy annual leave on a rostered Sunday pays as the worked Sunday the Calendar shows', () => {
    const sun = '2026-05-10';   // L. Spexample's base: 14:30-23:25
    _setOverridesForTest(new Map([[sun, { type: 'annual_leave', value: 'AL', _ts: 1, _manual: true }]]));
    const s = getRosterSuggestion(period(sun), lSpexample);
    assert.ok(s, 'the Sunday the Calendar draws as worked was priced as leave: nothing');
    assert.equal(s.sunH * 60 + s.sunM, 8 * 60 + 55);
    assert.equal(s.sunFromOv, false, 'the hours are the roster\'s, not a recorded change\'s');
    assert.equal(s.days[0].source, 'base');
  });

  test('CONTROL: annual leave on a rostered Saturday is still leave — AL is not resolved to the day underneath', () => {
    const sat = '2026-05-09';   // L. Spexample's base: 14:30-22:00
    _setOverridesForTest(new Map([[sat, { type: 'annual_leave', value: 'AL', _ts: 1, _manual: true }]]));
    assert.strictEqual(getRosterSuggestion(period(sat), lSpexample), null);
  });

  test('a legacy Other day on a rostered Sunday still pays as the base Sunday, through the same rule', () => {
    const sun = '2026-05-17';   // L. Spexample's base: 07:15-15:45
    _setOverridesForTest(new Map([[sun, { type: 'other', value: 'TRG 09:00-12:00', _ts: 1, _manual: true }]]));
    const s = getRosterSuggestion(period(sun), lSpexample);
    assert.equal(s?.sunH * 60 + s?.sunM, 8 * 60 + 30);
    assert.equal(s?.sunFromOv, false);
  });
});

// A WHOLE PAYSLIP, FIRST DAY TO CUT-OFF DAY (test audit, 22 Dec 2026)
// Every case above asks about ONE day, so a category never held two days and a period never had a first
// and a last. With every `+=` in the day loop turned into `=` (each category keeping its LAST day only),
// and with the loop stopping the day before the cut-off, the whole Node pay suite stayed green — and a
// payslip's Saturday figure is exactly a sum over four Saturdays, the last of them the cut-off day.
//
// The payslip is the real one paid Fri 8 May 2026: Sun 5 April to Sat 2 May. L. Spexample (main, week 1)
// is rostered, by the pattern alone:
//   Mon  6 Apr  11:00-19:30   8h30   Easter Monday — a bank holiday
//   Sat 11 Apr  RD
//   Sat 18 Apr  14:45-23:55   9h10
//   Sat 25 Apr  06:20-14:50   8h30
//   Sat  2 May  SPARE                the cut-off day: rostered, no times, so nothing to count
//   Sun 5, 12, 19 Apr RD · Sun 26 Apr SPARE
describe('getRosterSuggestion — a whole payslip adds every day of a category, first day to cut-off day', () => {
  const PAYSLIP = period('2026-04-05', '2026-05-02');
  const PATTERN = /** @type {const} */ ([
    ['2026-04-05', 'RD'], ['2026-04-06', '11:00-19:30'], ['2026-04-07', '11:00-19:30'], ['2026-04-11', 'RD'],
    ['2026-04-12', 'RD'], ['2026-04-13', 'RD'], ['2026-04-18', '14:45-23:55'], ['2026-04-19', 'RD'],
    ['2026-04-20', '08:00-16:30'], ['2026-04-22', 'RD'], ['2026-04-25', '06:20-14:50'], ['2026-04-26', 'SPARE'],
    ['2026-05-02', 'SPARE'],
  ]);
  /** The working below is only right while the pattern is what the comment says it is. */
  const assertPattern = () => {
    for (const [iso, shift] of PATTERN) assert.equal(getBaseShift(lSpexample, parseISODate(iso)), shift, `premise: the pattern on ${iso}`);
    assert.equal(formatISO(PAYSLIP.start), '2026-04-05');
    assert.equal(formatISO(PAYSLIP.cutoff), '2026-05-02');
  };

  test('the usual pattern alone: two rostered Saturdays add up, and the bank holiday is counted once', () => {
    assertPattern();
    _setOverridesForTest(new Map());
    const s = getRosterSuggestion(PAYSLIP, lSpexample);
    // Saturday: 9h10 (18 Apr) + 8h30 (25 Apr) = 17h40.   Bank holiday: 8h30 (6 Apr).
    assertFields(s, { satCount: 2, satH: 17, satM: 40, bhCount: 1, bhH: 8, bhM: 30,
      sunCount: 0, rdwCount: 0, otCount: 0, bhOtCount: 0, boxCount: 0 });
  });

  test('with recorded changes on the first day, the cut-off day and between: every category is the sum of its days', () => {
    assertPattern();
    _setOverridesForTest(new Map([
      // SUNDAYS worked as rest days — "RDW Sun 1.5" on the payslip (paycalc.md, the payslip-line table),
      // so the Sunday row at 1.5×, never the Rest Day Working row at 1.25×. The first is the payslip's FIRST day.
      ['2026-04-05', rec('rdw', '07:00-15:00')],     // 8h00
      ['2026-04-19', rec('rdw', '08:00-14:15')],     // 6h15            → Sunday 14h15
      // SATURDAYS off, with a working day moved onto each (a plain shift: PAYCALC_REFERENCE.md → "Chiltern
      // Saturday payroll"). The second is the CUT-OFF day, whose pattern is SPARE: no shift to cap against.
      ['2026-04-11', rec('shift', '09:00-17:00')],   // 8h00
      ['2026-05-02', rec('shift', '06:00-13:30')],   // 7h30            → Saturday 9h10 + 8h30 + 8h00 + 7h30 = 33h10
      // WEEKDAY rest days worked.
      ['2026-04-13', rec('rdw', '07:00-15:00')],     // 8h00
      ['2026-04-22', rec('rdw', '14:00-18:45')],     // 4h45            → Rest Day Working 12h45
      // Rostered weekdays that ran over: only the excess is overtime.
      ['2026-04-07', rec('shift', '11:00-21:00')],   // 10h00 against 8h30 → 1h30
      ['2026-04-20', rec('shift', '08:00-18:45')],   // 10h45 against 8h30 → 2h15   → Overtime 3h45
    ]));
    const s = getRosterSuggestion(PAYSLIP, lSpexample);
    assertFields(s, {
      sunCount: 2, sunH: 14, sunM: 15,
      satCount: 4, satH: 33, satM: 10,
      rdwCount: 2, rdwH: 12, rdwM: 45,
      otCount: 2, otH: 3, otM: 45,
      bhCount: 1, bhH: 8, bhM: 30,       // Easter Monday, untouched
      bhOtCount: 0, boxCount: 0,
    });
    // The day list the card shows: the first day and the cut-off day are both in it.
    const listed = s.days.map((/** @type {any} */ d) => `${formatISO(d.date)} ${d.type}`);
    assert.equal(listed[0], '2026-04-05 sun', 'the payslip\'s first day');
    assert.equal(listed[listed.length - 1], '2026-05-02 sat', 'the cut-off day');
    assert.equal(listed.length, 11, 'one line a day: 2 Sundays, 4 Saturdays, 2 rest days worked, 2 overtime, 1 bank holiday');
    assert.deepEqual(s.days.filter((/** @type {any} */ d) => d.type === 'ot').map((/** @type {any} */ d) => d.shift), ['+1h 30m', '+2h 15m'], 'what each ran over by');
  });

  test('a Sunday worked as a rest day is the Sunday row alone — nothing in Rest Day Working', () => {
    // Q. Fixedexample: Sunday 12 April 2026 is a rest day. 10:00-18:00 = 8h.
    const s = suggestOn('2026-04-12', fixedMember, rec('rdw', '10:00-18:00'));
    assertFields(s, { sunCount: 1, sunH: 8, sunM: 0, rdwCount: 0, rdwH: 0, rdwM: 0 });
  });
});

// THE FETCH LOOP RANKS TWO RECORDS FOR ONE DAY (periods audit G1, G2)
describe('fetchOverridesForPeriod — which record a day keeps, and a fetch the reset outdated', () => {
  const date = '2026-04-11';   // Q. Fixedexample: a Saturday rest day, so a recorded shift is Saturday hours
  const manual = { date, memberName: 'Q. Fixedexample', type: 'shift', value: '10:00-19:00', source: 'manual', createdAt: { toMillis: () => 1000 } };
  const imported = { date, memberName: 'Q. Fixedexample', type: 'shift', value: '10:00-14:00', source: 'roster_import', createdAt: { toMillis: () => 2000 } };

  // Each pair in BOTH arrival orders: a rule that let the last (or the first) document win passes one order only.
  const newer = { ...manual, value: '10:00-15:00', createdAt: { toMillis: () => 3000 } };
  for (const [what, docs, satH] of /** @type {const} */ ([
    ['a hand-made change outranks a LATER roster import of the same day', [manual, imported], 9],
    ['…and does so whichever arrives first', [imported, manual], 9],
    ['between two hand-made changes the newer wins', [manual, newer], 5],
    ['…even when the OLDER one arrives last', [newer, manual], 5],
  ])) {
    test(`${what}, in the fetch itself`, async () => {
      _mockGetDocs = async () => mockSnap([...docs]);
      resetOverrides('checking');
      assert.equal(await fetchOverridesForPeriod(period(date), 'Q. Fixedexample'), 'loaded');
      assert.equal(getRosterSuggestion(period(date), fixedMember)?.satH, satH, 'the wrong record of the day was priced');
    });
  }

  test('a fetch that SUCCEEDS after a reset says "cancelled" and writes nothing', async () => {
    /** @type {(v: any) => void} */ let answer = () => {};
    _mockGetDocs = () => new Promise(r => { answer = r; });
    resetOverrides('checking');
    const late = fetchOverridesForPeriod(period(date), 'Q. Fixedexample');
    resetOverrides('checking');              // the member moved on, or the year fill started
    answer(mockSnap([manual]));
    assert.equal(await late, 'cancelled', 'the year card relies on a superseded fetch saying so');
    assert.equal(getOverridesFetchState(period(date)), 'checking', 'a superseded answer was taken as this payslip\'s');
    assert.strictEqual(getRosterSuggestion(period(date), fixedMember), null, '…and its recorded change was priced');
  });

  test('a fetch that FAILS after a reset says "cancelled" too, and marks nothing as the usual pattern only', async () => {
    // The failure path has the same stale check as the success path, and nothing asked it: a slow fetch
    // of the LAST payslip, failing after the member moved on, wrote "base-only" over the state the reset
    // had just set — the ⚠ badge on a payslip whose own fetch had not answered yet.
    /** @type {(e: Error) => void} */ let fail = () => {};
    _mockGetDocs = () => new Promise((_resolve, reject) => { fail = reject; });
    resetOverrides('checking');
    const late = fetchOverridesForPeriod(period(date), 'Q. Fixedexample');
    resetOverrides('checking');              // the member moved on
    fail(new Error('network error'));
    assert.equal(await late, 'cancelled', 'a superseded failure was reported as this visit\'s');
    assert.equal(getOverridesFetchState(), 'checking', 'the page\'s state was overwritten by a fetch nobody is waiting for');
    assert.equal(getOverridesFetchState(period(date)), 'checking', '…and the payslip marked as the usual pattern only');
  });
});
