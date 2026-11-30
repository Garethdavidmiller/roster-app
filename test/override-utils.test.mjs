// @lane unit
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { PILL_TYPES, TYPES } from '../admin-shift-types.js';
import { manualOverrideId } from '../override-id.js';
import { sameOverrideRecord, overrideFromSnapshot, keptRecord, sameKeptRecord } from '../override-compare.js';
import { isClockTime } from '../clock-input.js';
import { isSunday, TIME_RE, teamMembers } from '../roster-data.js';
import { tsToMillis, shouldReplaceOverride, reconcileRangeIntoCache, isBeforeMemberStart, isRestShift, computePeriodDeleteIds,
         OTHER_FLAVOURS, OTHER_RDW_DEFAULT_MINS, isOtherValue, parseOtherValue, composeOtherValue, resolveOtherPay,
         isOverrideDisplaySuppressed, mergeBookedPeriods, resolveEffectiveShift, toOverrideRecord,
         buildOverrideWrite, buildOverrideCacheRecord, collectOverrideRecords, SUNDAY_FORBIDDEN_TYPES, isForbiddenOnSunday, sundaySafeValue,
         CONTRACTED_WORK_TYPES, VOLUNTARY_WORK_TYPES, isContractedWorkOverride, nextReplacedType, manualCellValue,
         LEGACY_OVERRIDE_TYPES, contractEvidence, chunkByWrites,
} from '../override-utils.js';
import { WORKED_OVERRIDE_TYPES } from '../admin-shift-types.js';
import { collectWeekRows } from '../admin-week-collect.js';
import { composeTimedValue } from '../clock-input.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

/** Build a fake Firestore QuerySnapshot from an array of {id, ...data} rows. */
function fakeSnapshot(rows) {
    return { forEach: (/** @type {any} */ cb) => rows.forEach(r => cb({ id: r.id, data: () => r.data })) };
}

// ── collectOverrideRecords (shared cache-feeder collector) ─────────────────────

// ── THE CACHE'S SHAPE IS A CONTRACT WITH ITS CONSUMERS (v22.69) ─────────────────────────────────
//
// `toOverrideRecord` fixes which fields survive into the calendar's cache. The day panel names who
// changed a shift, and it read `source` (carried) and `changedBy` (NOT carried) — so the
// roster-upload case worked perfectly and the person's name silently never appeared. A shape that
// is ALMOST right is exactly how that goes unnoticed: nothing throws, and half the feature works.
it('toOverrideRecord carries the fields the day panel names a change from', () => {
    const rec = toOverrideRecord({
        value: '07:00-16:00', type: 'shift', note: '', source: 'manual', changedBy: 'S. Silva',
    });
    assert.equal(rec.source, 'manual');
    assert.equal(rec.changedBy, 'S. Silva',
        'changedBy is dropped on the way into the cache, so the day panel cannot name who changed '
        + 'a shift — and it fails SILENTLY, because `source` still arrives and the roster-upload '
        + 'half of the feature goes on working');
});

it('an absent changedBy leaves no key, rather than an undefined one', () => {
    const rec = toOverrideRecord({ value: 'AL', type: 'annual_leave', note: '', source: 'manual' });
    assert.ok(!('changedBy' in rec),
        'key presence is the convention here (same as replacedType and the write builders) — an '
        + 'explicit undefined reads as "we know it is nobody"');
});

describe('collectOverrideRecords', () => {
    it('maps valid docs to {memberName, date, record} with toOverrideRecord defaults', () => {
        const recs = collectOverrideRecords(fakeSnapshot([
            { id: 'a', data: { memberName: 'G. Miller', date: '2026-06-01', value: 'AL', type: 'annual_leave', source: 'manual', createdAt: { seconds: 1 } } },
        ]));
        assert.equal(recs.length, 1);
        assert.deepEqual(recs[0], {
            memberName: 'G. Miller', date: '2026-06-01',
            record: { value: 'AL', note: '', type: 'annual_leave', source: 'manual', createdAt: { seconds: 1 } },
        });
    });

    it('skips docs missing memberName, date, or value', () => {
        const recs = collectOverrideRecords(fakeSnapshot([
            { id: 'noMember', data: { date: '2026-06-01', value: 'AL' } },
            { id: 'noDate',   data: { memberName: 'A', value: 'AL' } },
            { id: 'noValue',  data: { memberName: 'A', date: '2026-06-01' } },
            { id: 'ok',       data: { memberName: 'A', date: '2026-06-02', value: 'RD', type: 'correction' } },
        ]));
        assert.equal(recs.length, 1);
        assert.equal(recs[0].date, '2026-06-02');
    });

    it('returns an empty array for an empty snapshot', () => {
        assert.deepEqual(collectOverrideRecords(fakeSnapshot([])), []);
    });
});

// ── isBeforeMemberStart ───────────────────────────────────────────────────────

describe('isBeforeMemberStart', () => {
    it('returns false when member has no startDate', () => {
        assert.equal(isBeforeMemberStart({}, new Date(2026, 4, 1)), false);
    });

    it('returns true for a date strictly before startDate', () => {
        const member = { startDate: new Date(2026, 3, 20) }; // Apr 20
        assert.equal(isBeforeMemberStart(member, new Date(2026, 3, 19)), true);
    });

    it('returns false on the startDate itself (midnight)', () => {
        const member = { startDate: new Date(2026, 3, 20) };
        assert.equal(isBeforeMemberStart(member, new Date(2026, 3, 20)), false);
    });

    it('returns false for a date after startDate', () => {
        const member = { startDate: new Date(2026, 3, 20) };
        assert.equal(isBeforeMemberStart(member, new Date(2026, 4, 1)), false);
    });
});

// ── tsToMillis ────────────────────────────────────────────────────────────────

describe('tsToMillis', () => {
    it('returns 0 for null', () => {
        assert.equal(tsToMillis(null), 0);
    });

    it('calls .toMillis() on a Firestore Timestamp object', () => {
        const ts = { toMillis: () => 1_700_000_000_000 };
        assert.equal(tsToMillis(ts), 1_700_000_000_000);
    });

    it('converts plain {seconds} object to milliseconds', () => {
        assert.equal(tsToMillis({ seconds: 1_700_000 }), 1_700_000_000);
    });

    it('returns 0 for an unrecognised shape', () => {
        assert.equal(tsToMillis({ nanoseconds: 123 }), 0);
    });

    it('prefers .toMillis() over .seconds when both are present', () => {
        const ts = { toMillis: () => 999, seconds: 1_000_000 };
        assert.equal(tsToMillis(ts), 999);
    });
});

// ── shouldReplaceOverride ─────────────────────────────────────────────────────

describe('manualOverrideId — one document per member and date (v24.48)', () => {
    it('is fixed: the same member and date always name the same document', () => {
        assert.equal(manualOverrideId('G. Miller', '2026-06-16'), 'm_2026-06-16_G.%20Miller');
        assert.equal(manualOverrideId('G. Miller', '2026-06-16'), manualOverrideId('G. Miller', '2026-06-16'));
    });
    it('never meets another member or another date on one id, and never holds a slash', () => {
        const names = ['G. Miller', 'G Miller', 'G.Miller', "M. O'Brien", 'A/B', 'A%2FB', 'Ä. Ölund'];
        const ids = names.map(n => manualOverrideId(n, '2026-06-16'));
        assert.equal(new Set(ids).size, names.length);
        for (const id of ids) assert.ok(!id.includes('/'), id);
        assert.notEqual(manualOverrideId('G. Miller', '2026-06-16'), manualOverrideId('G. Miller', '2026-06-17'));
    });
    it('every roster name encodes exactly as firestore.rules re-derives it (spaces → %20, nothing else)', () => {
        // Rules have no encodeURIComponent, so the overrides rule rebuilds the id with
        // replace(' ', '%20'). A name with an accent or other encoded character would have every
        // manual save of it refused — add such a name and this fails before the rules do.
        for (const { name } of teamMembers) {
            assert.equal(manualOverrideId(name, '2026-06-16'), `m_2026-06-16_${name.replace(/ /g, '%20')}`, name);
        }
    });
});

describe('shouldReplaceOverride', () => {
    it('returns true when there is no existing entry', () => {
        assert.equal(shouldReplaceOverride(undefined, { source: 'roster_import' }), true);
        assert.equal(shouldReplaceOverride(null,      {}), true);
    });

    it('manual incoming always beats roster_import existing', () => {
        const existing = { source: 'roster_import', createdAt: { seconds: 2000 } };
        const incoming = { source: '',              createdAt: { seconds: 1000 } }; // older but manual
        assert.equal(shouldReplaceOverride(existing, incoming), true);
    });

    it('roster_import incoming cannot beat manual existing', () => {
        const existing = { source: '',              createdAt: { seconds: 1000 } };
        const incoming = { source: 'roster_import', createdAt: { seconds: 9999 } }; // newer but import
        assert.equal(shouldReplaceOverride(existing, incoming), false);
    });

    it('among two roster_import entries, newer createdAt wins', () => {
        const existing = { source: 'roster_import', createdAt: { seconds: 1000 } };
        const newer    = { source: 'roster_import', createdAt: { seconds: 2000 } };
        const older    = { source: 'roster_import', createdAt: { seconds:  500 } };
        assert.equal(shouldReplaceOverride(existing, newer), true);
        assert.equal(shouldReplaceOverride(existing, older), false);
    });

    it('equal timestamps — incoming replaces existing (>= rule)', () => {
        const ts = { toMillis: () => 1_000 };
        const existing = { source: '', createdAt: ts };
        const incoming = { source: '', createdAt: ts };
        assert.equal(shouldReplaceOverride(existing, incoming), true);
    });

    it('handles null createdAt gracefully (treated as 0)', () => {
        const existing = { source: 'roster_import', createdAt: null };
        const incoming = { source: 'roster_import', createdAt: null };
        // both 0 → equal → incoming wins via >= rule
        assert.equal(shouldReplaceOverride(existing, incoming), true);
    });

    it('handles missing createdAt gracefully', () => {
        const existing = { source: 'roster_import' };
        const incoming = { source: 'roster_import', createdAt: { seconds: 1000 } };
        assert.equal(shouldReplaceOverride(existing, incoming), true);
    });

    it('uses .toMillis() on Firestore Timestamp objects for comparison', () => {
        const existing = { source: '', createdAt: { toMillis: () => 5000 } };
        const incoming = { source: '', createdAt: { toMillis: () => 6000 } };
        assert.equal(shouldReplaceOverride(existing, incoming), true);
    });
});

// ── reconcileRangeIntoCache (authoritative range refresh — Finding #1) ─────────

describe('reconcileRangeIntoCache', () => {
    const rec = (value, source, seconds, extra = {}) =>
        ({ type: 'shift', value, note: '', source, createdAt: { seconds }, ...extra });
    const row = (memberName, date, r) => ({ memberName, date, record: r });

    it('a cached MANUAL deleted in Firestore, snapshot has only a lower-priority import → import wins', () => {
        // The exact Finding #1 bug: the old merge kept the deleted manual (import can't out-rank it),
        // yet the key was "seen" so the deletion pass skipped it. Reconcile rebuilds from the snapshot.
        const cache = new Map([['G. Miller|2026-08-10', rec('06:00-14:00', '', 100)]]);
        const importRec = rec('07:00-15:00', 'roster_import', 200);
        const changed = reconcileRangeIntoCache(cache, [row('G. Miller', '2026-08-10', importRec)],
            '2026-08-10', '2026-08-16');
        assert.equal(cache.get('G. Miller|2026-08-10'), importRec, 'the import is now authoritative');
        assert.equal(changed, true, 'the visible shift changed');
    });

    // ── authoritative:false — the E1 cache-phase contract (AUTH_AND_SESSIONS.md → "The two-phase load (E1)") ──
    // A local-cache read returns a possibly-stale SUBSET, so it must merge but never evict. If it
    // evicted, it would be a second authoritative reconciler racing the server read on the same
    // range — the v18.76 Team View bug, where the staler snapshot wiped the grid to base roster.

    it('authoritative:false does NOT evict an in-range key the snapshot omits', () => {
        const live = rec('06:00-14:00', '', 100);
        const cache = new Map([
            ['G. Miller|2026-08-10', live],                            // omitted by the snapshot
            ['S. Silva|2026-08-11',  rec('07:00-15:00', '', 100)],     // also omitted
        ]);
        const changed = reconcileRangeIntoCache(cache, [], '2026-08-10', '2026-08-16',
            { authoritative: false });
        assert.equal(cache.get('G. Miller|2026-08-10'), live, 'a stale cache subset must not delete live data');
        assert.equal(cache.size, 2, 'nothing evicted');
        assert.equal(changed, false, 'no display change to report');
    });

    it('authoritative:false still MERGES what the snapshot does carry', () => {
        const cache = new Map();
        const r = rec('06:00-14:00', '', 100);
        const changed = reconcileRangeIntoCache(cache, [row('G. Miller', '2026-08-10', r)],
            '2026-08-10', '2026-08-16', { authoritative: false });
        assert.equal(cache.get('G. Miller|2026-08-10'), r, 'the additive half still applies');
        assert.equal(changed, true);
    });

    it('the default is authoritative — omitting opts still evicts (the server-read contract)', () => {
        const cache = new Map([['G. Miller|2026-08-10', rec('06:00-14:00', '', 100)]]);
        const changed = reconcileRangeIntoCache(cache, [], '2026-08-10', '2026-08-16');
        assert.equal(cache.size, 0, 'a server snapshot omitting a key IS a delete');
        assert.equal(changed, true);
    });

    it('a cached NEWER import gone, snapshot has only an OLDER import → the older import wins', () => {
        const cache = new Map([['G. Miller|2026-08-11', rec('07:00-15:00', 'roster_import', 500)]]);
        const older = rec('08:00-16:00', 'roster_import', 100);
        reconcileRangeIntoCache(cache, [row('G. Miller', '2026-08-11', older)], '2026-08-10', '2026-08-16');
        assert.equal(cache.get('G. Miller|2026-08-11'), older, 'the snapshot is authoritative, not the newer cached copy');
    });

    it('a snapshot with manual + import duplicates for one date → manual wins regardless of order', () => {
        const manual = rec('06:00-14:00', '', 50);
        const importA = rec('06:00-14:00', 'roster_import', 100);
        const importB = rec('06:00-14:00', 'roster_import', 200);
        for (const order of [[importA, manual, importB], [importB, importA, manual], [manual, importA, importB]]) {
            const cache = new Map();
            reconcileRangeIntoCache(cache, order.map(r => row('G. Miller', '2026-08-21', r)),
                '2026-08-20', '2026-08-26');
            assert.equal(cache.get('G. Miller|2026-08-21'), manual, `manual wins for order ${order.map(r => r.source || 'manual')}`);
        }
    });

    it('entries OUTSIDE the queried range are left untouched', () => {
        const outside = rec('06:00-14:00', '', 100);
        const cache = new Map([['G. Miller|2026-07-01', outside]]);
        reconcileRangeIntoCache(cache, [], '2026-08-10', '2026-08-16');
        assert.equal(cache.get('G. Miller|2026-07-01'), outside, 'a date before the range survives an empty snapshot');
    });

    it('an in-range key the snapshot omits entirely is evicted (a genuine delete)', () => {
        const cache = new Map([['G. Miller|2026-08-12', rec('06:00-14:00', '', 100)]]);
        const changed = reconcileRangeIntoCache(cache, [], '2026-08-10', '2026-08-16');
        assert.equal(cache.has('G. Miller|2026-08-12'), false);
        assert.equal(changed, true);
    });

    it('the range is INCLUSIVE at both ends: a deleted record on its first or last day goes, the day either side stays', () => {
        // A key ON the last day is as much the snapshot's as one inside it. Treated as outside, a record
        // deleted on that day would go on being drawn until the page was reloaded.
        const P = 'A. Person';
        const before = rec('06:00-14:00', '', 100);
        const after = rec('07:00-15:00', '', 100);
        const cache = new Map([
            [`${P}|2026-08-09`, before],
            [`${P}|2026-08-10`, rec('06:00-14:00', '', 100)],
            [`${P}|2026-08-16`, rec('06:00-14:00', '', 100)],
            [`${P}|2026-08-17`, after],
        ]);
        const changed = reconcileRangeIntoCache(cache, [], '2026-08-10', '2026-08-16');
        assert.equal(cache.has(`${P}|2026-08-10`), false, 'the first day of the range is the snapshot\'s');
        assert.equal(cache.has(`${P}|2026-08-16`), false, 'the LAST day of the range is the snapshot\'s too');
        assert.equal(cache.get(`${P}|2026-08-09`), before, 'the day before the range is not this snapshot\'s to delete');
        assert.equal(cache.get(`${P}|2026-08-17`), after, 'nor the day after');
        assert.equal(changed, true);
    });

    // THIS TEST CHANGED ITS ANSWER AT v22.71, AND THE REASON IS THE POINT. It asserted `false` on
    // the reasoning that "the visible shift is identical" — true when it was written, because the
    // shift was the only thing on screen that came from an override. v22.69 put a PROVENANCE line on
    // the day panel, and `roster_import` → manual is precisely the swap that changes it: "From the
    // weekly roster" becomes "Last saved by …", or nothing. So the same input is now a display change,
    // and the old expectation was not a rule this function owes anybody — it was a description of
    // what the app happened to render at the time. It went on passing because the comparison had not
    // been updated either; the test and the code were out of date together, which is the shape that
    // makes a suite quietly stop guarding a thing.
    it('a same-VALUE winner whose PROVENANCE differs is a display change (the panel renders it)', () => {
        const cache = new Map([['G. Miller|2026-08-13', rec('06:00-14:00', 'roster_import', 100)]]);
        const manual = rec('06:00-14:00', '', 50);
        const changed = reconcileRangeIntoCache(cache, [row('G. Miller', '2026-08-13', manual)],
            '2026-08-10', '2026-08-16');
        assert.equal(cache.get('G. Miller|2026-08-13'), manual, 'winner metadata is stored');
        assert.equal(changed, true, 'the provenance line the day panel renders is different');
    });

    // The half of the original claim that IS still a rule: storing a higher-priority winner is not
    // by itself a display change. Same value, same provenance, higher priority → the cache moves and
    // the screen does not.
    it('a same-VALUE, same-PROVENANCE higher-priority winner still reports no display change', () => {
        const cache = new Map([['G. Miller|2026-08-13', rec('06:00-14:00', 'manual', 100, { changedBy: 'S. Silva' })]]);
        const higher = rec('06:00-14:00', 'manual', 50, { changedBy: 'S. Silva' });
        const changed = reconcileRangeIntoCache(cache, [row('G. Miller', '2026-08-13', higher)],
            '2026-08-10', '2026-08-16');
        assert.equal(cache.get('G. Miller|2026-08-13'), higher, 'winner metadata is stored');
        assert.equal(changed, false, 'nothing on screen differs → no repaint');
    });

    it('an unchanged in-range record reports no display change', () => {
        const same = rec('06:00-14:00', '', 100);
        const cache = new Map([['G. Miller|2026-08-14', same]]);
        const changed = reconcileRangeIntoCache(cache, [row('G. Miller', '2026-08-14', rec('06:00-14:00', '', 100))],
            '2026-08-10', '2026-08-16');
        assert.equal(changed, false);
    });

    // ── WHAT COUNTS AS A DISPLAY CHANGE MUST TRACK WHAT IS DISPLAYED (v22.71) ────────────────
    //
    // The return value is the caller's ONLY signal to repaint, and the cost of the two wrong
    // answers is not symmetrical. Reporting `false` when something visible moved is SILENT: the
    // cache is already correct (step 3 stores unconditionally), so nothing is inconsistent to find
    // — the screen simply keeps the old text until an unrelated render happens to replace it.
    // Reporting `true` when nothing moved costs one wasted repaint.
    //
    // This shipped wrong at v22.69. The comparison was type/value/note, written when a note was the
    // only metadata on screen; that release removed the note's display paths and put a provenance
    // line built from `source` and `changedBy` on the day panel — leaving the check tracking the one
    // field nothing renders and missing the two that now do.
    describe('the provenance the day panel renders (v22.71)', () => {
        const at = (date) => `G. Miller|${date}`;
        const seed = (r) => new Map([[at('2026-08-14'), r]]);
        const run = (cache, r) => reconcileRangeIntoCache(
            cache, [row('G. Miller', '2026-08-14', r)], '2026-08-10', '2026-08-16');

        it('a same-value re-save by a DIFFERENT person is a display change', () => {
            const cache = seed(rec('07:00-16:00', 'manual', 100, { changedBy: 'S. Silva' }));
            const changed = run(cache, rec('07:00-16:00', 'manual', 100, { changedBy: 'M. Robson' }));
            assert.equal(changed, true,
                'the panel says "Last saved by S. Silva" and would keep saying it — the value is '
                + 'identical, so nothing else in this function would ever flag the repaint');
            assert.equal(cache.get(at('2026-08-14')).changedBy, 'M. Robson');
        });

        it('a change of SOURCE is a display change, even at the same value and person', () => {
            // roster_import and manual produce different sentences from `changeProvenance` —
            // "From the weekly roster" against "Last saved by …" — so the line is wrong, not stale.
            const cache = seed(rec('07:00-16:00', 'roster_import', 100, { changedBy: 'S. Silva' }));
            assert.equal(run(cache, rec('07:00-16:00', 'manual', 100, { changedBy: 'S. Silva' })), true);
        });

        it('an override that GAINS a changedBy is a display change', () => {
            // The field is only carried when present, so this is undefined → a name, which is the
            // shape a strict comparison gets wrong if it reaches for a falsy check instead.
            const cache = seed(rec('07:00-16:00', 'manual', 100));
            assert.equal(run(cache, rec('07:00-16:00', 'manual', 100, { changedBy: 'S. Silva' })), true);
        });

        it('genuinely nothing moved → still false, so the fix did not just make it always true', () => {
            const cache = seed(rec('07:00-16:00', 'manual', 100, { changedBy: 'S. Silva' }));
            assert.equal(run(cache, rec('07:00-16:00', 'manual', 100, { changedBy: 'S. Silva' })), false);
        });

        // Two more fields a display path reads were never added to the comparison (whole-app review,
        // 10 Nov 2026): `leaveYear`, which the day panel turns into "comes out of last year's
        // allowance", and an absence's `replacedType`, which decides whether it shows on a rest day.
        it('a January leave day moved to the previous year is a display change', () => {
            const leave = { type: 'annual_leave', value: 'AL', note: '', source: 'manual', createdAt: { seconds: 100 } };
            const cache = new Map([[at('2027-01-05'), leave]]);
            const changed = reconcileRangeIntoCache(cache, [row('G. Miller', '2027-01-05', { ...leave, leaveYear: 2026 })],
                '2027-01-01', '2027-01-31');
            assert.equal(changed, true, 'the panel would go on saying nothing about the year it comes out of');
        });

        it('an absence gaining the swap it replaced is a display change — it now shows on a rest day', () => {
            const sick = { type: 'sick', value: 'SICK', note: '', source: 'manual', createdAt: { seconds: 100 } };
            const cache = seed(sick);
            assert.equal(run(cache, { ...sick, replacedType: 'shift' }), true);
        });
    });

    // The two fields EVERY renderer draws were in the list from the start, and nothing pinned them
    // (18 Nov 2026): each test above moves a later field, so taking 'value' or 'type' out of the list
    // left the whole suite green — and a colleague's changed times would not repaint from the local
    // cache until the server read landed. Same source, same person, same instant: only the shift moves.
    describe('the shift itself — its value and its type', () => {
        const KEY = 'Q. Example|2026-08-14';
        const run = (cache, r) => reconcileRangeIntoCache(
            cache, [row('Q. Example', '2026-08-14', r)], '2026-08-10', '2026-08-16');
        const saved = () => rec('07:00-15:00', 'manual', 100, { changedBy: 'A. Person' });

        it('new TIMES are a display change', () => {
            const cache = new Map([[KEY, saved()]]);
            assert.equal(run(cache, { ...saved(), value: '09:00-17:00' }), true,
                'the cell would go on showing 07:00-15:00 until an unrelated render replaced it');
            assert.equal(cache.get(KEY).value, '09:00-17:00');
        });

        it('a new TYPE at the same times is a display change', () => {
            // The same hours recorded as Rest Day Working instead of a shift change: the cell's badge
            // becomes 💼 RDW (resolveEffectiveShift), and the value alone cannot say so.
            const cache = new Map([[KEY, saved()]]);
            assert.equal(run(cache, { ...saved(), type: 'rdw' }), true);
            assert.equal(cache.get(KEY).type, 'rdw');
        });
    });
});

// The HH:MM rule has two homes: `isClockTime` (clock-input.js), which this module now uses for the
// Other day's times, and the exported `TIME_RE` (roster-data.js) that Admin's boxes test with. A
// RegExp cannot be derived from a function, so the second copy stays — held to the first here, over
// every four-digit time, so the two cannot drift apart (whole-app review, 10 Nov 2026).
describe('TIME_RE and isClockTime are one rule', () => {
    it('agree on every HH:MM from 00:00 to 99:99, and on the shapes around it', () => {
        const disagree = [];
        for (let h = 0; h < 100; h++) {
            for (let m = 0; m < 100; m++) {
                const v = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                if (TIME_RE.test(v) !== isClockTime(v)) disagree.push(v);
            }
        }
        for (const v of ['8:00', '08:0', '0800', ' 08:00', '08:00 ', '', '08:00-16:00']) {
            if (TIME_RE.test(v) !== isClockTime(v)) disagree.push(JSON.stringify(v));
        }
        assert.deepEqual(disagree, []);
    });
});

// ── isRestShift ───────────────────────────────────────────────────────────────

describe('isRestShift', () => {
    it('returns true for RD', () => {
        assert.equal(isRestShift('RD'), true);
    });

    it('returns true for OFF (bilingual rest)', () => {
        assert.equal(isRestShift('OFF'), true);
    });

    it('returns false for a worked shift', () => {
        assert.equal(isRestShift('09:00-17:00'), false);
    });

    it('returns false for SPARE', () => {
        assert.equal(isRestShift('SPARE'), false);
    });

    it('returns false for AL', () => {
        assert.equal(isRestShift('AL'), false);
    });

    it('returns false for SICK', () => {
        assert.equal(isRestShift('SICK'), false);
    });

    it('returns false for RDW', () => {
        assert.equal(isRestShift('RDW'), false);
    });

    it('returns false for empty string', () => {
        assert.equal(isRestShift(''), false);
    });
});

// ── isOverrideDisplaySuppressed ───────────────────────────────────────────────

describe('isOverrideDisplaySuppressed', () => {
    // sick: suppressed on a rest-day base OR any Sunday
    it('suppresses sick on a rest-day base (RD), any weekday', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick' }, 'RD', false), true);
    });
    it('suppresses sick on an OFF base', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick' }, 'OFF', false), true);
    });
    it('suppresses sick on ANY Sunday even with a worked base', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick' }, '09:00-17:00', true), true);
    });
    it('does NOT suppress sick on a worked weekday base', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick' }, '09:00-17:00', false), false);
    });

    // annual_leave + other: suppressed on any Sunday only
    it('suppresses annual_leave on a Sunday (legacy backstop)', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'annual_leave' }, 'RD', true), true);
    });
    it('does NOT suppress annual_leave on a weekday', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'annual_leave' }, '09:00-17:00', false), false);
    });
    it('suppresses Other-family on a Sunday', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'other' }, '09:00-17:00', true), true);
    });
    it('does NOT suppress Other-family on a weekday', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'other' }, 'RD', false, false), false);
    });
    // …but on 25 or 26 December it is hidden, as a Spare there is (owner, 24 Nov 2026): the days cannot be Other days,
    // so a record from before Save refused one shows the day as it would be without it.
    it('suppresses Other-family on Christmas Day or Boxing Day, whatever the weekday', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'other' }, '09:00-17:00', false, true), true);
        assert.equal(isOverrideDisplaySuppressed({ type: 'other' }, 'RD', false, true), true);
        assert.equal(isOverrideDisplaySuppressed({ type: 'rdw' }, 'RD', false, true), false, 'Rest Day Working on Boxing Day still shows');
    });

    // An absence on a SWAPPED-IN working day is a real absence (review A3). The swap is recorded
    // only in `replacedType`, so reading the base roster alone called the day Rest in the Calendar,
    // Team Week View and the legend — hiding a correctly-recorded absence.
    it('does NOT suppress sick on a rest-day base when it replaced contracted work (a swap)', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick', replacedType: 'shift' }, 'RD', false), false);
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick', replacedType: 'spare_shift' }, 'OFF', false), false);
    });
    it('still suppresses sick on a rest-day base that replaced VOLUNTARY work or nothing contracted', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick', replacedType: 'rdw' }, 'RD', false), true);
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick', replacedType: 'annual_leave' }, 'RD', false), true);
    });
    it('still suppresses sick on a Sunday even when it replaced contracted work', () => {
        assert.equal(isOverrideDisplaySuppressed({ type: 'sick', replacedType: 'shift' }, '09:00-17:00', true), true);
    });

    // never suppressed
    for (const type of ['rdw', 'correction', 'spare_shift', 'shift']) {
        it(`never suppresses ${type} (even on a Sunday rest-day base)`, () => {
            assert.equal(isOverrideDisplaySuppressed({ type }, 'RD', true), false);
        });
    }
});

// ── mergeBookedPeriods ────────────────────────────────────────────────────────

describe('mergeBookedPeriods', () => {
    // Local-component +1 day (midday anchor → TZ-safe), matching admin-app's _addDays/formatISO.
    const addDay = (/** @type {string} */ d) => {
        const dt = new Date(d + 'T12:00:00'); dt.setDate(dt.getDate() + 1);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
    };
    const noGaps = () => false;

    it('empty list → []', () => {
        assert.deepEqual(mergeBookedPeriods([], noGaps, addDay), []);
    });

    it('single date → one period, count 1', () => {
        assert.deepEqual(mergeBookedPeriods(['2026-06-15'], noGaps, addDay),
            [{ start: '2026-06-15', end: '2026-06-15', count: 1 }]);
    });

    it('consecutive days merge into one period', () => {
        assert.deepEqual(mergeBookedPeriods(['2026-06-15', '2026-06-16', '2026-06-17'], noGaps, addDay),
            [{ start: '2026-06-15', end: '2026-06-17', count: 3 }]);
    });

    it('a rest-gap between two dates merges them (Fri + Mon across a weekend)', () => {
        const rest = new Set(['2026-06-20', '2026-06-21']);   // Sat + Sun
        assert.deepEqual(mergeBookedPeriods(['2026-06-19', '2026-06-22'], d => rest.has(d), addDay),
            [{ start: '2026-06-19', end: '2026-06-22', count: 2 }]);
    });

    it('a NON-rest (worked) day in the gap splits into two periods', () => {
        assert.deepEqual(mergeBookedPeriods(['2026-06-15', '2026-06-17'], noGaps, addDay),
            [{ start: '2026-06-15', end: '2026-06-15', count: 1 },
             { start: '2026-06-17', end: '2026-06-17', count: 1 }]);
    });

    it('mixed: a merged pair then a split single', () => {
        assert.deepEqual(mergeBookedPeriods(['2026-06-15', '2026-06-16', '2026-06-18'], noGaps, addDay),
            [{ start: '2026-06-15', end: '2026-06-16', count: 2 },
             { start: '2026-06-18', end: '2026-06-18', count: 1 }]);
    });
});

// ── computePeriodDeleteIds ────────────────────────────────────────────────────

describe('computePeriodDeleteIds', () => {
    const M = 'G. Miller';
    // 2026-06-21 is a Sunday (2026-06-28 is the known Sunday in this roster cycle);
    // 2026-06-20 is the Saturday before, 2026-06-22 the Monday after.
    const range1AL = [
        { id: 'a15', memberName: M, date: '2026-06-15', type: 'annual_leave', value: 'AL' },
        { id: 'a16', memberName: M, date: '2026-06-16', type: 'annual_leave', value: 'AL' },
        { id: 'a20', memberName: M, date: '2026-06-20', type: 'annual_leave', value: 'AL' },
    ];
    const sunCorrection = { id: 'c21', memberName: M, date: '2026-06-21', type: 'correction', value: 'RD' };
    const params = { type: 'annual_leave', memberName: M, start: '2026-06-15', end: '2026-06-21' };

    it('non-overlap: deletes the leave days AND the Sunday correction', () => {
        const ids = computePeriodDeleteIds([...range1AL, sunCorrection], params);
        assert.deepEqual(new Set(ids), new Set(['a15', 'a16', 'a20', 'c21']));
    });

    it('overlapping same-type ranges keep the shared Sunday correction', () => {
        // A second AL range [Sun 21 .. Fri 26] leaves AL on Mon 22 — adjacent to the Sunday.
        const range2AL = [
            { id: 'b22', memberName: M, date: '2026-06-22', type: 'annual_leave', value: 'AL' },
            { id: 'b23', memberName: M, date: '2026-06-23', type: 'annual_leave', value: 'AL' },
        ];
        const ids = computePeriodDeleteIds([...range1AL, sunCorrection, ...range2AL], params);
        assert.ok(!ids.includes('c21'), 'shared Sunday correction must be kept for the remaining range');
        assert.deepEqual(new Set(ids), new Set(['a15', 'a16', 'a20']));
    });

    it('overlapping cross-type (AL + adjacent sick) keeps the shared Sunday correction', () => {
        const sickAdjacent = { id: 's22', memberName: M, date: '2026-06-22', type: 'sick', value: 'SICK' };
        const ids = computePeriodDeleteIds([...range1AL, sunCorrection, sickAdjacent], params);
        assert.ok(!ids.includes('c21'), 'correction kept because an adjacent sick override remains');
    });

    it('keeps the shared Sunday correction when the surviving range reaches it only via Friday (Saturday is base-RD)', () => {
        // Delete range A = [Sun 21 .. Wed 24] (leave Mon–Wed). A surviving range B ends on the same
        // Sunday but its Saturday (20th) is a base rest day, so B's nearest surviving leave is Fri 19
        // — two days before the Sunday. A ±1 check would miss it and wrongly delete the shared
        // correction, resurrecting the worked Sunday shift mid-leave.
        const rangeA = [
            { id: 'a22', memberName: M, date: '2026-06-22', type: 'annual_leave', value: 'AL' },
            { id: 'a23', memberName: M, date: '2026-06-23', type: 'annual_leave', value: 'AL' },
            { id: 'a24', memberName: M, date: '2026-06-24', type: 'annual_leave', value: 'AL' },
        ];
        const rangeBFriday = [
            { id: 'b18', memberName: M, date: '2026-06-18', type: 'annual_leave', value: 'AL' },
            { id: 'b19', memberName: M, date: '2026-06-19', type: 'annual_leave', value: 'AL' }, // Fri — Sat 20 is base-RD, no leave
        ];
        const ids = computePeriodDeleteIds(
            [...rangeA, ...rangeBFriday, sunCorrection],
            { type: 'annual_leave', memberName: M, start: '2026-06-21', end: '2026-06-24' });
        assert.ok(!ids.includes('c21'), 'shared Sunday correction must survive — range B still spans it via Friday');
        assert.deepEqual(new Set(ids), new Set(['a22', 'a23', 'a24']));
    });

    // ── THE WINDOW IS FOUR DAYS, AND EACH IS ITS OWN NUMBER ────────────────────────────────────
    // "Still spans the Sunday" is a surviving leave day within two days either side. The tests above
    // reach it through Monday, and through Friday with Thursday beside it, so any one of the four
    // offsets could be lost — the Saturday's, say — or the window moved a day outward, with all of
    // them still green. Here the period being deleted holds only the Sunday's correction, so a single
    // surviving day decides, one day at a time, and the third day out on each side must not count.
    it('one surviving leave day on any of the two days either side keeps the correction; the third day out does not', () => {
        const P = 'A. Person';
        const SUN = '2026-06-21';
        const correction = { id: 'cS', memberName: P, date: SUN, type: 'correction', value: 'RD' };
        const range = { type: 'annual_leave', memberName: P, start: SUN, end: SUN };
        const leave = (/** @type {string} */ date) => ({ id: `al${date.slice(8)}`, memberName: P, date, type: 'annual_leave', value: 'AL' });
        for (const [date, kept, day] of /** @type {[string, boolean, string][]} */ ([
            ['2026-06-18', false, 'Thursday'], ['2026-06-19', true, 'Friday'], ['2026-06-20', true, 'Saturday'],
            ['2026-06-22', true, 'Monday'], ['2026-06-23', true, 'Tuesday'], ['2026-06-24', false, 'Wednesday'],
        ])) {
            const ids = computePeriodDeleteIds([correction, leave(date)], range);
            assert.equal(!ids.includes('cS'), kept,
                `leave on the ${day} alone ${kept ? 'still spans the Sunday — the correction must stay' : 'is not beside the Sunday — the correction must go'}`);
        }
    });

    // ── THE EDGE SUNDAY (review A1) ────────────────────────────────────────────────────────────
    // The Recorded-dates list never shows a Sunday, so a booking that ENDS (or starts) on one is
    // listed — and its ✕ deletes — a range that stops short of it. The correction written on that
    // Sunday was then left behind, and the worked Sunday read as Rest in the Calendar for good.
    // Synthetic weeks: Mon 21 … Sat 26 Sep 2026, Sundays 20 and 27.
    // Every doc one range write commits shares its batch's server timestamp — that is how an edge
    // Sunday's correction is known to be the booking's own (re-review R-A2). `BOOKED` is that stamp.
    const E = 'X. Edge';
    const BOOKED = { seconds: 1790000000, nanoseconds: 0 };
    const alDays = (/** @type {string[]} */ days) =>
        days.map(d => ({ id: 'al' + d.slice(8), memberName: E, date: d, type: 'annual_leave', value: 'AL', createdAt: BOOKED }));
    const corr = (/** @type {string} */ d, /** @type {any} */ createdAt = BOOKED) =>
        ({ id: 'c' + d.slice(8), memberName: E, date: d, type: 'correction', value: 'RD', createdAt });
    const monToSat = ['2026-09-21', '2026-09-22', '2026-09-23', '2026-09-24', '2026-09-25', '2026-09-26'];

    it('deletes the correction on the Sunday straight after a listed period (a Mon–Sun booking)', () => {
        const ids = computePeriodDeleteIds([...alDays(monToSat), corr('2026-09-27')],
            { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-26' });
        assert.ok(ids.includes('c27'), 'the booking reached Sunday 27th, so its correction goes with it');
    });

    it('reaches the edge Sunday across a base rest day, but only when told the day is one', () => {
        const all = [...alDays(monToSat.slice(0, 5)), corr('2026-09-27')];   // Sat 26 carries no leave
        const range = { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-25' };
        assert.ok(computePeriodDeleteIds(all, { ...range, isRestGap: d => d === '2026-09-26' }).includes('c27'),
            'Saturday is a rest day, so a Mon–Sun booking ended its leave on the Friday');
        assert.ok(!computePeriodDeleteIds(all, { ...range, isRestGap: () => false }).includes('c27'),
            'Saturday is a WORKING day nobody booked — the booking never reached that Sunday');
        assert.ok(!computePeriodDeleteIds(all, range).includes('c27'),
            'with no rest-day knowledge only the adjacent Sunday is an edge');
    });

    it('deletes the correction on the Sunday straight before a listed period', () => {
        const ids = computePeriodDeleteIds([corr('2026-09-20'), ...alDays(monToSat)],
            { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-26' });
        assert.ok(ids.includes('c20'));
    });

    it('keeps an edge-Sunday correction another booking still spans', () => {
        const next = { id: 'n28', memberName: E, date: '2026-09-28', type: 'annual_leave', value: 'AL' };
        const ids = computePeriodDeleteIds([...alDays(monToSat), corr('2026-09-27'), next],
            { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-26' });
        assert.ok(!ids.includes('c27'), 'Monday 28th still holds leave, so Sunday 27th is still covered');
    });

    // ── R-A2: an edge Sunday is only the booking's when the booking WROTE it ─────────────────
    // A manager's own Change-a-Shift "Rest Day" on the Sunday beside a leave period is not part of
    // that booking, and deleting the period must not take it. Interior Sundays are unchanged.
    it('keeps a MANUAL Rest Day on the edge Sunday — a different save, a different stamp', () => {
        const manual = corr('2026-09-27', { seconds: 1790500000, nanoseconds: 0 });
        const ids = computePeriodDeleteIds([...alDays(monToSat), manual],
            { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-26' });
        assert.ok(!ids.includes('c27'), 'a Change-a-Shift Rest Day is not the booking\'s to delete');
        assert.equal(ids.length, 6, 'the six leave days still go');
    });

    it('keeps an edge-Sunday correction with no timestamp — unproven is not the booking\'s', () => {
        const ids = computePeriodDeleteIds([...alDays(monToSat), corr('2026-09-27', null)],
            { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-26' });
        assert.ok(!ids.includes('c27'));
    });

    it('matches the optimistic cache stamp (a Date) as well as a Firestore Timestamp', () => {
        const at = new Date(1790000000000);
        const all = [...alDays(monToSat).map(o => ({ ...o, createdAt: at })), corr('2026-09-27', at)];
        assert.ok(computePeriodDeleteIds(all, { type: 'annual_leave', memberName: E, start: '2026-09-21', end: '2026-09-26' })
            .includes('c27'));
    });

    it('an INTERIOR Sunday correction is still deleted whatever its stamp (unchanged behaviour)', () => {
        const all = [...alDays(['2026-09-25', '2026-09-26', '2026-09-28']), corr('2026-09-27', { seconds: 1, nanoseconds: 0 })];
        assert.ok(computePeriodDeleteIds(all, { type: 'annual_leave', memberName: E, start: '2026-09-25', end: '2026-09-28' })
            .includes('c27'));
    });

    it('ignores other members and out-of-range dates', () => {
        const all = [
            ...range1AL,
            { id: 'x', memberName: 'S. Silva', date: '2026-06-16', type: 'annual_leave', value: 'AL' },
            { id: 'y', memberName: M, date: '2026-07-01', type: 'annual_leave', value: 'AL' },
        ];
        const ids = computePeriodDeleteIds(all, params);
        assert.ok(!ids.includes('x') && !ids.includes('y'));
        assert.deepEqual(new Set(ids), new Set(['a15', 'a16', 'a20']));
    });

    it('returns empty when nothing matches', () => {
        assert.deepEqual(computePeriodDeleteIds([sunCorrection], { type: 'annual_leave', memberName: 'Nobody', start: '2026-06-15', end: '2026-06-21' }), []);
    });
});

// ── Training grammar + pay resolution (OTHER_DAYS.md) ─────────────────────

describe('isOtherValue / parseOtherValue — value grammar', () => {
    it('accepts every flavour, bare', () => {
        for (const f of ['TRG', 'IND', 'ASSESS', 'TEAM', 'UNION', 'MEET']) {
            assert.equal(isOtherValue(f), true, f);
            assert.deepEqual(parseOtherValue(f), { flavour: f, rdw: false, time: null });
        }
    });

    it('accepts the RDW marker', () => {
        assert.deepEqual(parseOtherValue('TRG RDW'),    { flavour: 'TRG',    rdw: true, time: null });
        assert.deepEqual(parseOtherValue('ASSESS RDW'), { flavour: 'ASSESS', rdw: true, time: null });
        assert.deepEqual(parseOtherValue('TEAM RDW'),   { flavour: 'TEAM',   rdw: true, time: null });
        assert.deepEqual(parseOtherValue('UNION RDW'),  { flavour: 'UNION',  rdw: true, time: null });
    });

    it('accepts actual times, with and without RDW', () => {
        assert.deepEqual(parseOtherValue('IND 08:00-16:00'),     { flavour: 'IND', rdw: false, time: '08:00-16:00' });
        assert.deepEqual(parseOtherValue('TRG RDW 08:00-16:00'), { flavour: 'TRG', rdw: true,  time: '08:00-16:00' });
    });

    it('rejects non-training values, malformed grammar, and impossible times', () => {
        // 'TEAM DAY' is the ROSTER label; the stored value is always the single-token 'TEAM'
        // (the parser converts "Team Day" → "TEAM"), so 'TEAM DAY' is not a valid stored value.
        for (const v of ['RD', 'SPARE', 'AL', 'SICK', 'RDW', '06:00-14:00', 'RDW TRG',
                         'TRAINING', 'trg', 'TRG BAD', 'TRGRDW', 'TRG  RDW', 'ASS', 'TEAM DAY',
                         'TRG 25:00-30:00', 'TRG RDW 08:00', '', null, undefined, 42]) {
            assert.equal(isOtherValue(v), false, String(v));
            assert.equal(parseOtherValue(v), null, String(v));
        }
    });

    it('flavour labels carry both the badge word and the full tap word', () => {
        assert.equal(OTHER_FLAVOURS.TRG.badge,    'Train');
        assert.equal(OTHER_FLAVOURS.TRG.full,     'Training');
        assert.equal(OTHER_FLAVOURS.IND.badge,    'Ind');
        assert.equal(OTHER_FLAVOURS.IND.full,     'Induction');
        assert.equal(OTHER_FLAVOURS.ASSESS.badge, 'Assess');
        assert.equal(OTHER_FLAVOURS.ASSESS.full,  'Assessment');
        assert.equal(OTHER_FLAVOURS.TEAM.badge,   'Team');
        assert.equal(OTHER_FLAVOURS.TEAM.full,    'Team Day');
        assert.equal(OTHER_FLAVOURS.UNION.badge,  'Union');
        assert.equal(OTHER_FLAVOURS.UNION.full,   'Union');
    });
});

describe('resolveOtherPay — the pay mapping (single source)', () => {
    const parse = (v) => {
        const p = parseOtherValue(v);
        assert.ok(p, `expected training value: ${v}`);
        return p;
    };

    it('rostered day, no times → as-base (pays exactly as the base shift, never less)', () => {
        assert.deepEqual(resolveOtherPay(parse('TRG'), '06:00-14:00'), { mode: 'as-base' });
        assert.deepEqual(resolveOtherPay(parse('ASSESS'), '12:00-19:00'), { mode: 'as-base' });
        // A union course pays exactly like the day underneath, same as every Other flavour.
        assert.deepEqual(resolveOtherPay(parse('UNION'), '09:00-16:00'), { mode: 'as-base' });
    });

    it('rostered day, actual times → timed (engine applies the base-cap + excess→OT split)', () => {
        assert.deepEqual(resolveOtherPay(parse('TRG 08:00-18:00'), '06:00-14:00'),
            { mode: 'timed', time: '08:00-18:00' });
    });

    it('explicit RDW, no times → rdw with the 8h default', () => {
        assert.deepEqual(resolveOtherPay(parse('TRG RDW'), 'RD'),
            { mode: 'rdw', mins: OTHER_RDW_DEFAULT_MINS });
        assert.equal(OTHER_RDW_DEFAULT_MINS, 480, 'default is 8 hours (confirmed by Gareth)');
    });

    it('explicit RDW with actual times → rdw with the actual duration (never split into OT)', () => {
        assert.deepEqual(resolveOtherPay(parse('TRG RDW 08:00-18:00'), 'RD'),
            { mode: 'rdw', mins: 600 });
    });

    it('RDW duration wraps overnight ranges', () => {
        assert.deepEqual(resolveOtherPay(parse('TRG RDW 22:00-06:00'), 'RD'),
            { mode: 'rdw', mins: 480 });
    });

    it('RDW duration counts the MINUTES at both ends, by day and across midnight', () => {
        // Every case above starts and ends on the hour, so the minutes could be dropped or subtracted
        // and nothing noticed: 09:15–17:45 would pay as 7 hours or 9 instead of 8½.
        assert.deepEqual(resolveOtherPay(parse('TRG RDW 09:15-17:45'), 'RD'), { mode: 'rdw', mins: 510 });
        assert.deepEqual(resolveOtherPay(parse('IND RDW 21:45-06:15'), 'RD'), { mode: 'rdw', mins: 510 });
    });

    it('belt-and-braces: base is a rest day but the RDW flag is missing → still rdw', () => {
        // The roster marks rest-day training explicitly ("TRG RDW"), but if the flag is
        // ever missing while the base is RD/OFF, as-base would pay ZERO hours — so the
        // resolver derives rdw-ness from the base as a defensive layer.
        assert.deepEqual(resolveOtherPay(parse('TRG'), 'RD'),
            { mode: 'rdw', mins: OTHER_RDW_DEFAULT_MINS });
        assert.deepEqual(resolveOtherPay(parse('IND'), 'OFF'),
            { mode: 'rdw', mins: OTHER_RDW_DEFAULT_MINS });
    });

    it('spare-week training is NOT rdw — SPARE is not a rest day (contracted day, as-base)', () => {
        assert.deepEqual(resolveOtherPay(parse('TRG'), 'SPARE'), { mode: 'as-base' });
    });
});

describe('resolveEffectiveShift — the shared display ladder (single source for 3 consumers)', () => {
    it('no override → keeps the base shift, no rdwTime/derivedRdw', () => {
        assert.deepEqual(resolveEffectiveShift(null, '06:00-14:00', false),
            { shift: '06:00-14:00', rdwTime: '', derivedRdw: false });
    });

    it('suppressed overrides keep the base (sick on rest/Sunday, AL/Other on Sunday)', () => {
        assert.equal(resolveEffectiveShift({ type: 'sick', value: 'SICK' }, 'RD', false).shift, 'RD');
        assert.equal(resolveEffectiveShift({ type: 'sick', value: 'SICK' }, '06:00-14:00', true).shift, '06:00-14:00');
        assert.equal(resolveEffectiveShift({ type: 'annual_leave', value: 'AL' }, '06:00-14:00', true).shift, '06:00-14:00');
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'TRG' }, '06:00-14:00', true).shift, '06:00-14:00');
    });

    it('sick on a WORKED weekday is NOT suppressed → resolves to SICK', () => {
        assert.equal(resolveEffectiveShift({ type: 'sick', value: 'SICK' }, '06:00-14:00', false).shift, 'SICK');
    });

    it('rdw → shift "RDW" with the time carried in rdwTime (not the pipe form)', () => {
        assert.deepEqual(resolveEffectiveShift({ type: 'rdw', value: '09:00-17:00' }, 'RD', false),
            { shift: 'RDW', rdwTime: '09:00-17:00', derivedRdw: false });
    });

    it('a TIMED `shift` override on a SUNDAY displays as RDW, not a plain shift (older-data coercion)', () => {
        // A worked Sunday is always RDW (Sundays are uncontracted); new creation is blocked at every
        // write path, but an older `shift` doc on a Sunday must still DISPLAY as RDW — matching the
        // creation invariant and the 1.5× pay routing.
        assert.deepEqual(resolveEffectiveShift({ type: 'shift', value: '09:00-17:00' }, 'RD', true),
            { shift: 'RDW', rdwTime: '09:00-17:00', derivedRdw: true });
    });

    it('the same worked-type override on a NON-Sunday keeps its plain shift value (no coercion off-Sunday)', () => {
        assert.equal(resolveEffectiveShift({ type: 'shift', value: '09:00-17:00' }, 'RD', false).shift, '09:00-17:00');
    });

    it('a NON-timed worked-type override on a Sunday is NOT coerced (falls through to its raw value)', () => {
        assert.equal(resolveEffectiveShift({ type: 'shift', value: 'SPARE' }, 'RD', true).shift, 'SPARE');
    });

    it('annual_leave / correction / spare_shift resolve via their value', () => {
        assert.equal(resolveEffectiveShift({ type: 'annual_leave', value: 'AL' }, '06:00-14:00', false).shift, 'AL');
        assert.equal(resolveEffectiveShift({ type: 'correction', value: 'RD' }, '06:00-14:00', false).shift, 'RD');
        assert.equal(resolveEffectiveShift({ type: 'spare_shift', value: 'SPARE' }, 'RD', false).shift, 'SPARE');
    });

    it('Other on a rostered day, no times → derived-RDW false, hours slot shows the base shift time', () => {
        const r = resolveEffectiveShift({ type: 'other', value: 'TRG' }, '06:00-14:00', false);
        assert.equal(r.shift, 'TRG');
        assert.equal(r.derivedRdw, false);
        assert.equal(r.rdwTime, '06:00-14:00');
    });

    it('Other on a REST-day base (no flag) → derived-RDW true, hours slot "RDW"', () => {
        const r = resolveEffectiveShift({ type: 'other', value: 'TRG' }, 'RD', false);
        assert.equal(r.derivedRdw, true);
        assert.equal(r.rdwTime, 'RDW');
    });

    it('Other with the explicit RDW flag → derived-RDW true even on a worked base', () => {
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'TRG RDW' }, '06:00-14:00', false).derivedRdw, true);
    });

    it('Other with actual times → hours slot shows the actual times (highest priority)', () => {
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'TRG 08:00-18:00' }, '06:00-14:00', false).rdwTime, '08:00-18:00');
    });

    it('Other with an UNparseable value falls through to its raw value (no rdwTime)', () => {
        assert.deepEqual(resolveEffectiveShift({ type: 'other', value: 'GIBBERISH' }, 'RD', false),
            { shift: 'GIBBERISH', rdwTime: '', derivedRdw: false });
    });

    // Meetings + Union duties (hideBaseTime): attend-an-event days → NO base-time fallback.
    it('MEET/UNION on a rostered day, no times → hours slot is empty (badge only, NOT the base time)', () => {
        for (const f of ['MEET', 'UNION']) {
            const r = resolveEffectiveShift({ type: 'other', value: f }, '06:00-14:00', false);
            assert.equal(r.shift, f);
            assert.equal(r.derivedRdw, false);
            assert.equal(r.rdwTime, '', `${f} should show no base time`);
        }
    });

    it('MEET/UNION with actual times still show them (a roster/manual time always wins)', () => {
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'MEET 09:00-10:00' }, '06:00-14:00', false).rdwTime, '09:00-10:00');
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'UNION 13:00-14:00' }, 'RD', false).rdwTime, '13:00-14:00');
    });

    it('MEET/UNION on a rest-day base or with the RDW flag → still derived-RDW "RDW" (8h default is a pay concern)', () => {
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'MEET' }, 'RD', false).rdwTime, 'RDW');
        assert.equal(resolveEffectiveShift({ type: 'other', value: 'UNION RDW' }, '06:00-14:00', false).derivedRdw, true);
    });
});

describe('toOverrideRecord — the shared cache-record shape (2 writers must not drift)', () => {
    it('copies value and defaults note/type to "" and source/createdAt to null', () => {
        assert.deepEqual(toOverrideRecord({ memberName: 'X', date: '2026-05-01', value: 'AL' }),
            { value: 'AL', note: '', type: '', source: null, createdAt: null });
    });
    it('preserves provided fields (does not clobber real note/type/source/createdAt)', () => {
        const ts = { seconds: 1 };
        assert.deepEqual(
            toOverrideRecord({ value: '09:00-17:00', note: 'ot', type: 'rdw', source: 'manual', createdAt: ts }),
            { value: '09:00-17:00', note: 'ot', type: 'rdw', source: 'manual', createdAt: ts });
    });
    it('does NOT carry memberName/date through (only the display-relevant fields)', () => {
        const rec = toOverrideRecord({ memberName: 'X', date: '2026-05-01', value: 'SICK' });
        assert.equal('memberName' in rec, false);
        assert.equal('date' in rec, false);
    });
});

// ── buildOverrideWrite / buildOverrideCacheRecord (shared save-doc shape) ──────

describe('buildOverrideWrite', () => {
    const ts = { __serverTimestamp: true };
    it('assembles the exact rules-required field set with the injected createdAt', () => {
        const doc = buildOverrideWrite(
            { memberName: 'G. Miller', date: '2026-05-01', type: 'rdw', value: '09:00-17:00', note: 'x', source: 'manual', changedBy: 'G. Miller' }, ts);
        assert.deepEqual(doc, {
            memberName: 'G. Miller', date: '2026-05-01', type: 'rdw', value: '09:00-17:00',
            note: 'x', source: 'manual', createdAt: ts, changedBy: 'G. Miller',
        });
    });
    it('defaults a missing note to "" (the rules require the field present)', () => {
        const doc = buildOverrideWrite({ memberName: 'A', date: '2026-05-01', type: 'shift', value: 'V', source: 'roster_import', changedBy: 'A' }, ts);
        assert.equal(doc.note, '');
    });
    it('drops any extra field on the input (shape is enforced)', () => {
        const doc = buildOverrideWrite(/** @type {any} */ ({ memberName: 'A', date: '2026-05-01', type: 'shift', value: 'V', source: 'manual', changedBy: 'A', existingId: 'evil', foo: 1 }), ts);
        assert.equal('existingId' in doc, false);
        assert.equal('foo' in doc, false);
        assert.deepEqual(Object.keys(doc).sort(), ['changedBy', 'createdAt', 'date', 'memberName', 'note', 'source', 'type', 'value']);
    });
});

// ── uploadId (v26.14): the leave sheet Save's mark, from its own argument alone ─────────────────
// The Undo of a leave sheet Save trusts a record carrying the Save's log id as that Save's own write,
// which holds only while every other save drops the id. A save that builds its fields from a record it
// read would carry the mark forward if the builder took it from there (override-utils.js says why).
describe('uploadId in the builder', () => {
    const ts = { __serverTimestamp: true };
    const ID = 'Ab3dEf6hIj9kLm2nOp5q';
    const leave = { memberName: 'A. Member', date: '2026-03-03', type: 'annual_leave', value: 'AL', source: 'manual', changedBy: 'X' };
    it('the third argument writes it', () => {
        assert.equal(buildOverrideWrite(leave, ts, { uploadId: ID }).uploadId, ID);
    });
    it('a mark on the fields themselves is DROPPED — a copied record cannot carry it into another save', () => {
        const copied = /** @type {any} */ ({ ...leave, uploadId: ID });
        assert.ok(!('uploadId' in buildOverrideWrite(copied, ts)));
        assert.ok(!('uploadId' in buildOverrideWrite(copied, ts, {})));
    });
    it('no mark, or an empty one, leaves the key ABSENT — the rules refuse a null', () => {
        for (const uploadId of [undefined, null, '']) {
            assert.ok(!('uploadId' in buildOverrideWrite(leave, ts, { uploadId })), String(uploadId));
        }
        assert.deepEqual(Object.keys(buildOverrideWrite(leave, ts)).sort(),
            ['changedBy', 'createdAt', 'date', 'memberName', 'note', 'source', 'type', 'value']);
    });
    // ONE WRITER MARKS A RECORD. The mark means "the leave sheet's Save wrote this, and nobody has rewritten
    // it since" (al-leave-plan.js), which is true only while every other writer builds its record without
    // it: a writer that passed one on would make its own rewrite look like the Save's, and the Save's Undo
    // would take that rewrite back.
    it('only the leave sheet’s Save hands the builder a third argument; every other writer passes two', () => {
        const root = new URL('./', REPO_ROOT_URL);
        /** @type {Map<string, number[]>} */ const calls = new Map();
        for (const f of readdirSync(root).filter(n => n.endsWith('.js') && !n.includes('.test.'))) {
            const src = readFileSync(new URL(f, root), 'utf8');
            for (const m of src.matchAll(/\bbuildOverrideWrite\(/g)) {
                if (/function\s+$/.test(src.slice(Math.max(0, m.index - 9), m.index))) continue;   // the definition
                calls.set(f, [...(calls.get(f) ?? []), argCount(src, m.index + m[0].length)]);
            }
        }
        // In order: the Save's write, marked; then its Undo putting back a day the Save removed — marked
        // with the SAME log's id, so a press after an Undo cut short knows the day for its own restore
        // rather than a change since (al-leave-plan.js → planUndo's `already`). It is never taken back as
        // the Save's: a removed day is never in the log's `added`, and a log is undone once.
        assert.deepEqual(calls.get('al-leave-save.js'), [3, 3], 'the Save marks every record it writes, and its Undo’s put-back with the same log’s id');
        const others = [...calls].filter(([f]) => f !== 'al-leave-save.js');
        assert.ok(others.flatMap(([, n]) => n).length >= 4, `the scan found the other writers' calls: ${others.map(([f]) => f).join(', ')}`);
        for (const [f, counts] of others) assert.ok(counts.every(n => n === 2), `${f} passes ${counts.join(', ')} arguments`);
    });
});

/**
 * How many arguments a call passes, read from just inside its "(": top-level commas, with strings and
 * comments skipped, which is all a writer's call holds. @param {string} src @param {number} i @returns {number}
 */
function argCount(src, i) {
    let depth = 0;
    let commas = 0;
    for (; i < src.length; i++) {
        const c = src[i];
        if (c === '"' || c === "'" || c === '`') {
            for (i++; i < src.length && src[i] !== c; i++) if (src[i] === '\\') i++;
        } else if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i);
        else if (c === '/' && src[i + 1] === '*') i = src.indexOf('*/', i) + 1;
        else if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) { if (depth === 0) return commas + 1; depth--; }
        else if (c === ',' && depth === 0) commas++;
    }
    throw new Error('a call to the builder never closes');
}

// ── leaveYear (v25.18): which year's allowance a January leave day comes out of ────────────────
// The builders send it ONLY when the rules would accept it — January leave, the year before — because
// a field the rules refuse permission-denies the WHOLE write, not just the field. Anything else is
// dropped, so a bad value costs the choice rather than the save.
describe('leaveYear in the builders and the calendar mirror', () => {
    const base = { memberName: 'A. Member', date: '2027-01-05', type: 'annual_leave', value: 'AL', source: 'manual', changedBy: 'X' };
    it('a valid choice is written, and mirrored in the optimistic cache record', () => {
        assert.equal(buildOverrideWrite({ ...base, leaveYear: 2026 }, new Date()).leaveYear, 2026);
        assert.equal(buildOverrideCacheRecord('id1', { ...base, leaveYear: 2026 }, new Date()).leaveYear, 2026);
    });
    it('no choice, or one the rules would refuse, leaves the key ABSENT', () => {
        for (const leaveYear of [null, undefined, 2027, 2025, '2026', 2026.5]) {
            assert.ok(!('leaveYear' in buildOverrideWrite({ ...base, leaveYear: /** @type {any} */ (leaveYear) }, new Date())), String(leaveYear));
            assert.ok(!('leaveYear' in buildOverrideCacheRecord('id1', { ...base, leaveYear: /** @type {any} */ (leaveYear) }, new Date())), String(leaveYear));
        }
    });
    it('outside January, or on anything but leave, it is dropped — the day keeps its save', () => {
        assert.ok(!('leaveYear' in buildOverrideWrite({ ...base, date: '2027-02-01', leaveYear: 2026 }, new Date())));
        assert.ok(!('leaveYear' in buildOverrideWrite({ ...base, type: 'sick', value: 'SICK', leaveYear: 2026 }, new Date())));
    });
    it('the calendar cache carries it, so the day panel can say so; absent stays absent', () => {
        assert.equal(toOverrideRecord({ value: 'AL', type: 'annual_leave', leaveYear: 2026 }).leaveYear, 2026);
        assert.ok(!('leaveYear' in toOverrideRecord({ value: 'AL', type: 'annual_leave' })));
        assert.ok(!('leaveYear' in toOverrideRecord({ value: 'AL', type: 'annual_leave', leaveYear: '2026' })));
    });
});

describe('buildOverrideCacheRecord', () => {
    it('mirrors the write MINUS changedBy, PLUS id, with the given Date createdAt', () => {
        const when = new Date(2026, 4, 1, 12);
        const rec = buildOverrideCacheRecord('doc123',
            { memberName: 'G. Miller', date: '2026-05-01', type: 'rdw', value: '09:00-17:00', note: '', source: 'manual', changedBy: 'ignored' }, when);
        assert.deepEqual(rec, {
            id: 'doc123', memberName: 'G. Miller', date: '2026-05-01', type: 'rdw', value: '09:00-17:00',
            note: '', source: 'manual', createdAt: when,
        });
        assert.equal('changedBy' in rec, false, 'the optimistic cache record does not carry changedBy');
    });
});

// ── composeOtherValue — the WRITER half of the grammar (v18.85) ────────────────────────────────
// Extracted from admin-app.js's save handler, where it was inline and untested: the parser was
// single-sourced and pinned here while the composer that PRODUCES the stored strings was not — the
// wrong way round for a format persisted to Firestore (a compose bug writes bad data permanently).

describe('composeOtherValue', () => {
    it('composes a bare flavour when nothing else is set', () => {
        for (const f of Object.keys(OTHER_FLAVOURS)) {
            assert.deepEqual(composeOtherValue({ flavour: f }), { value: f });
        }
    });

    // The guard that binds the two halves of the grammar. Asserting only the composed STRING (above)
    // left the reader and writer free to drift: the writer accepts any OTHER_FLAVOURS key, so a new
    // flavour added there alone would compose a value isOtherValue rejects — unparseable data,
    // permanently, in Firestore. Every flavour the writer accepts, the reader must read back.
    it('every flavour the writer accepts, the reader parses back — for all four value shapes', () => {
        for (const f of Object.keys(OTHER_FLAVOURS)) {
            for (const opts of [
                { flavour: f },
                { flavour: f, rdwTicked: true },
                { flavour: f, start: '09:00', end: '17:00' },
                { flavour: f, rdwTicked: true, start: '09:00', end: '17:00' },
            ]) {
                const { value, error } = composeOtherValue(opts);
                assert.equal(error, undefined, `${f}: composer rejected its own flavour`);
                assert.ok(isOtherValue(value), `${f}: composed "${value}" but isOtherValue() says no`);
                assert.equal(parseOtherValue(value)?.flavour, f, `${f}: parsed back to the wrong flavour`);
            }
        }
    });

    it('adds the RDW marker from the tick', () => {
        assert.deepEqual(composeOtherValue({ flavour: 'TRG', rdwTicked: true }), { value: 'TRG RDW' });
    });

    it('a rest-day base FORCES the RDW marker even when the tick is off', () => {
        // Both display layers and the pay engine derive RDW-ness from a rest-day base anyway, so a
        // bare 'TRG' would make the stored value lie about the behaviour the app honours.
        assert.deepEqual(composeOtherValue({ flavour: 'TEAM', rdwTicked: false, baseIsRd: true }),
            { value: 'TEAM RDW' });
    });

    it('appends times when both are given, and trims them', () => {
        assert.deepEqual(composeOtherValue({ flavour: 'IND', start: '08:00', end: '16:00' }),
            { value: 'IND 08:00-16:00' });
        assert.deepEqual(composeOtherValue({ flavour: 'IND', start: ' 08:00 ', end: ' 16:00 ' }),
            { value: 'IND 08:00-16:00' }, 'whitespace must not reach the stored value');
        assert.deepEqual(composeOtherValue({ flavour: 'TRG', rdwTicked: true, start: '09:00', end: '17:30' }),
            { value: 'TRG RDW 09:00-17:30' }, 'marker and times together, in that order');
    });

    it('rejects a missing or unknown flavour rather than defaulting to Training', () => {
        for (const bad of [undefined, null, '', 'SPARE', 'NOPE', 'trg']) {
            const r = composeOtherValue({ flavour: /** @type {any} */ (bad) });
            assert.equal(r.value, undefined, `${String(bad)} must not compose`);
            assert.match(r.error, /choose the type of Other day/);
        }
    });

    it('rejects a half-filled time pair (never silently drops one)', () => {
        assert.match(composeOtherValue({ flavour: 'TRG', start: '08:00' }).error, /fill in both times/);
        assert.match(composeOtherValue({ flavour: 'TRG', end: '16:00' }).error,   /fill in both times/);
    });

    it('rejects malformed or impossible times', () => {
        for (const [s, e] of [['8:00', '16:00'], ['08:00', '16:0'], ['24:00', '16:00'], ['08:60', '16:00'], ['abc', 'def']]) {
            assert.match(composeOtherValue({ flavour: 'TRG', start: s, end: e }).error,
                /times must be in HH:MM format/, `${s}-${e} must be rejected`);
        }
    });

    it('rejects equal start and end (0h by validation, 24h by the pay maths)', () => {
        assert.match(composeOtherValue({ flavour: 'TRG', start: '08:00', end: '08:00' }).error,
            /start and end times are the same/);
    });

    it('every composed value round-trips through the parser', () => {
        // THE invariant the split risked: writer and reader must agree on the same grammar.
        const cases = [
            { flavour: 'TRG' }, { flavour: 'MEET', rdwTicked: true },
            { flavour: 'ASSESS', start: '06:15', end: '14:45' },
            { flavour: 'UNION', baseIsRd: true, start: '00:00', end: '23:59' },
        ];
        for (const c of cases) {
            const { value } = composeOtherValue(c);
            assert.ok(isOtherValue(value), `${value} must be recognised by isOtherValue`);
            const back = parseOtherValue(value);
            assert.equal(back.flavour, c.flavour);
            assert.equal(back.rdw, !!(c.rdwTicked || c.baseIsRd));
            assert.equal(back.time, c.start ? `${c.start}-${c.end}` : null);
        }
    });
});

// ── The Sunday policy ──────────────────────────────────────────────────────────────────────────
//
// Enforced at several points on purpose, and that stays — the failure it prevents is annual leave
// written against a day nobody was contracted to work. What is new is that the policy is DECLARED
// once instead of restated in each site's own vocabulary. These tests pin the declaration; the last
// two pin the sites that keep a bespoke copy for a reason (per-pill wording; three different
// outcomes for four types), so a fifth forbidden type fails HERE rather than being writable there.

import { readFileSync, readdirSync } from 'node:fs';
const readSrc = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/**
 * The source between an anchor comment and the first line past the block it marks.
 *
 * Asserts the anchor was FOUND rather than inferring it from the slice length — a rename that keeps
 * the anchor as a prefix ("write guard" → "write guardian") passes a substring test AND a length
 * test, so both guards below reported healthy against a marker that no longer meant anything. Found
 * by mutation, which is the only way that one shows up.
 */
function blockAfter(/** @type {string} */ src, /** @type {string} */ anchor, /** @type {string} */ end) {
    const from = src.indexOf(anchor);
    assert.notEqual(from, -1, `the "${anchor}" anchor has gone — re-anchor this test on the real code`);
    const rest = src.slice(from + anchor.length);
    const to   = rest.indexOf(end);
    assert.notEqual(to, -1, `no "${end}" after the "${anchor}" anchor — the block has been restructured`);
    return rest.slice(0, to);
}

describe('what may not be recorded on a Sunday', () => {
    it('RDW is NOT forbidden — Sunday work is the one thing that belongs there', () => {
        // The single most important entry in this list is the one that is absent. Sundays are
        // uncontracted, so any Sunday work is overtime; forbidding `rdw` would make a real,
        // payable shift unrecordable.
        assert.equal(isForbiddenOnSunday('rdw'), false);
        assert.ok(!SUNDAY_FORBIDDEN_TYPES.includes('rdw'));
    });

    it('leave, absence, an Other day and a plain shift are all forbidden', () => {
        for (const t of ['annual_leave', 'sick', 'other', 'shift']) {
            assert.equal(isForbiddenOnSunday(t), true, `${t} must be forbidden on a Sunday`);
        }
    });

    it('a type nobody has heard of is not silently forbidden', () => {
        // Fail OPEN here, deliberately: the seven enforcement layers each also test for a Sunday, and
        // an unknown type reaching this predicate means a new override type has been added without
        // a decision about Sundays. Refusing it by default would make that new type mysteriously
        // unwritable on one day a week; allowing it makes the omission visible at review.
        assert.equal(isForbiddenOnSunday('correction'), false);
        assert.equal(isForbiddenOnSunday('spare_shift'), false);
    });

    it('the import NORMALISES rather than refusing — AL, Absent and Other become RD', () => {
        // A PDF is a statement about the past, and rejecting a whole week over one cell would lose
        // the other six.
        assert.equal(sundaySafeValue('AL'), 'RD');
        assert.equal(sundaySafeValue('SICK'), 'RD');
        assert.equal(sundaySafeValue('TRG'), 'RD');
    });

    it('an Other day WITH TIMES keeps them: Sunday work, not a rest day (6 Nov 2026 review)', () => {
        assert.equal(sundaySafeValue('MEET 10:00-14:00'), '10:00-14:00');
        assert.equal(sundaySafeValue('UNION RDW 09:00-17:00'), '09:00-17:00');
        assert.equal(sundaySafeValue('MEET RDW'), 'RD', 'no times, nothing to keep');
    });

    it('and it leaves everything else alone, so a caller can use it unconditionally', () => {
        for (const v of ['RD', 'RDW', 'SPARE', '07:00-14:00']) {
            assert.equal(sundaySafeValue(v), v, `${v} must pass through untouched`);
        }
    });

    it('the single-row SAVE answers for every forbidden type — it keeps its own copy too', () => {
        // The write path for the "Change a Shift" week grid, and the one this list matters most to:
        // the pills only decide what can be PRESSED, and the bulk bar only what a sweep touches.
        // This is where a manual row actually becomes a Firestore document.
        //
        // It cannot consume the list directly, because the four types get three different answers —
        // `shift` is promoted to `rdw`, `other` is refused unless the flavour is Spare, leave and
        // absence are refused outright. So this asserts each type is ANSWERED here at all. Without
        // it, a fifth forbidden type would be blocked by the pills, skipped by the bulk bar and
        // normalised by the import, and then written anyway by the one path that does the writing.
        const scope = blockAfter(readSrc('./admin-week-collect.js'),
            'Sunday write guard — the list is `SUNDAY_FORBIDDEN_TYPES`', 'const typeMeta');
        for (const t of SUNDAY_FORBIDDEN_TYPES) {
            assert.ok(scope.includes(`type === '${t}'`),
                `the single-row save has no Sunday answer for ${t} — it would be written`);
        }
    });

    // ── LAYER 6, EXECUTED: what the save actually WRITES on a Sunday ───────────────────────────
    //
    // The pin above asks whether the save has an ANSWER for each forbidden type. It cannot ask what
    // the answer is, and for `shift` the answer is the interesting part: the row is not refused, it
    // is PROMOTED to `rdw`. Nothing was executing that. Deleting the promotion line left every
    // suite green, and the consequence is a worked Sunday stored as an ordinary shift — it draws a
    // plain badge instead of 💼 RDW, and the pay calculator's Sunday-overtime pre-fill does not see
    // it, so the member is paid 1.5× only if they notice and type it in themselves.
    //
    // The collector was a click handler inside admin-app.js's `init()`, so this used to SLICE it out of
    // the source and evaluate it. Since 21 Nov 2026 it is its own module, `admin-week-collect.js`, and
    // these tests import the real thing.
    describe('LAYER 6 EXECUTED — the single-row save on a Sunday', () => {
        /** A week-grid row as the editor stages it — only the fields the collector reads. */
        function makeRow({ date, type, start = '', end = '', flavour = null, rdwTicked = false,
                           baseIsRd = false, existingId = null, prefilled = false }) {
            const classes = new Set(prefilled ? ['day-row', 'prefilled-existing'] : ['day-row']);
            return {
                dataset: {
                    ...(type ? { type } : {}),
                    date,
                    ...(existingId ? { existingId } : {}),
                    baseIsRd: baseIsRd ? '1' : '0',
                },
                classList: {
                    add:      (/** @type {string} */ c) => classes.add(c),
                    remove:   (/** @type {string} */ c) => classes.delete(c),
                    contains: (/** @type {string} */ c) => classes.has(c),
                },
                querySelector(/** @type {string} */ sel) {
                    if (sel === '.day-start')    return { value: start };
                    if (sel === '.day-end')      return { value: end };
                    if (sel === '.other-rdw-cb') return { checked: rdwTicked };
                    if (sel === '.other-flavour-btn.active') return flavour ? { dataset: { flavour } } : null;
                    return null;
                },
            };
        }

        /** Runs the real collector over `rows`. */
        function save(/** @type {any[]} */ rows, memberName = 'G. Miller') {
            // formatDate is the only stand-in: it formats a date for an error message and decides nothing.
            return collectWeekRows({ rows, memberName, formatDate: (/** @type {string} */ iso) => iso });
        }

        const SUNDAY = '2026-09-06';
        const MONDAY = '2026-09-07';

        // The rest of the collector, now that it can be imported (review, 21 Nov 2026).
        it('a timed day: both times needed, a real clock, never equal — the same rule as an Other day\'s', () => {
            const one = (/** @type {string} */ start, /** @type {string} */ end) =>
                save([makeRow({ date: MONDAY, type: 'shift', start, end })]).errors[0] ?? null;
            assert.equal(one('07:00', '15:00'), null);
            assert.equal(one('07:00', ''), `${MONDAY}: fill in the start and end time`);
            assert.equal(one('7:00', '15:00'), `${MONDAY}: times must be in HH:MM format (e.g. 07:00)`);
            assert.equal(one('24:00', '15:00'), `${MONDAY}: times must be in HH:MM format (e.g. 07:00)`);
            assert.equal(one('07:00', '07:00'), `${MONDAY}: start and end times are the same`);
            assert.deepEqual(composeOtherValue({ flavour: 'TRG', start: '07:00', end: '07:00' }), composeTimedValue({ start: '07:00', end: '07:00' }),
                'one rule: an Other day refuses equal times in the same words');
        });

        // Owner, 30 Nov 2026: the question became a WARNING with one answer, "Use a leave day" (`alSwap` 'yes').
        it('a rest day booked as leave is refused until its warning is accepted, and the acceptance is returned', () => {
            const asked = makeRow({ date: MONDAY, type: 'annual_leave' });
            asked.dataset.alSwapAsk = '1';
            const r1 = save([asked]);
            assert.deepEqual([r1.toSave.length, r1.errors], [0, [`${MONDAY}: this is a rest day — select “Use a leave day” to record leave on it`]]);
            assert.ok(asked.classList.contains('row-error'), 'the refused row is marked');
            // The retired "no" (a draft kept before 30 Nov 2026) is no answer: refused the same way, never written free.
            asked.dataset.alSwap = 'no';
            const old = save([asked]);
            assert.deepEqual([old.toSave.length, old.errors.length, old.swapAnswers.size], [0, 1, 0]);
            asked.dataset.alSwap = 'yes';
            const r2 = save([asked]);
            assert.deepEqual(r2.errors, []);
            assert.equal(r2.swapAnswers.get(MONDAY), true);
            assert.equal(r2.toSave[0].swapped, true, 'the write carries the declared swap');
        });

        it('a saved day unset in the grid is a delete, and an untouched saved day is left alone', () => {
            const r = save([makeRow({ date: MONDAY, type: '', existingId: 'gone' }),
                            makeRow({ date: SUNDAY, type: 'rdw', start: '07:00', end: '15:00', existingId: 'kept', prefilled: true })]);
            assert.deepEqual([r.toDelete, r.toSave], [['gone'], []]);
        });

        it('precondition: the sample dates really are a Sunday and a Monday', () => {
            assert.equal(isSunday(SUNDAY), true);
            assert.equal(isSunday(MONDAY), false);
        });

        it('a plain SHIFT staged on a Sunday is WRITTEN as rdw', () => {
            const { toSave, errors } = save([makeRow({ date: SUNDAY, type: 'shift', start: '07:00', end: '15:00' })]);
            assert.deepEqual(errors, [], 'the row must not be refused — a worked Sunday is recordable');
            assert.equal(toSave.length, 1);
            assert.equal(toSave[0].type, 'rdw',
                'a worked Sunday is overtime. Stored as a plain shift it draws an ordinary badge and '
                + "the pay calculator's Sunday pre-fill misses it — the member is underpaid quietly");
            assert.equal(toSave[0].value, '07:00-15:00', 'the promotion must not touch the times');
            assert.equal(toSave[0].date, SUNDAY);
            assert.equal(toSave[0].memberName, 'G. Miller');
        });

        it('the SAME row on a Monday stays a shift — the promotion is the Sunday rule, not a rewrite', () => {
            const { toSave } = save([makeRow({ date: MONDAY, type: 'shift', start: '07:00', end: '15:00' })]);
            assert.equal(toSave[0].type, 'shift',
                'promoting every shift to rdw would pay ordinary weekday work at overtime rates');
        });

        it('an rdw already staged on a Sunday is written unchanged', () => {
            const { toSave } = save([makeRow({ date: SUNDAY, type: 'rdw', start: '10:00', end: '18:00' })]);
            assert.equal(toSave[0].type, 'rdw');
            assert.equal(toSave[0].value, '10:00-18:00');
        });

        it('ANNUAL LEAVE on a Sunday is refused, and the refusal costs the WHOLE batch', () => {
            // The cost of losing the earlier layers, measured rather than assumed: the save does not
            // drop the Sunday row and carry on — `errors` is non-empty, so the handler returns before
            // anything is written and the legitimate changes staged beside it go with it. That is why
            // layers 1 and 2 stop the row being staged at all.
            const rows = [
                makeRow({ date: SUNDAY, type: 'annual_leave' }),
                makeRow({ date: MONDAY, type: 'shift', start: '07:00', end: '15:00' }),
            ];
            const { toSave, errors } = save(rows);
            assert.deepEqual(errors, ['2026-09-06: annual leave cannot be recorded on a Sunday']);
            // `showError("Can't save — " + errors.join(' · '))` — the sentence the manager reads.
            assert.equal("⚠ Can't save — " + errors.join(' · '),
                "⚠ Can't save — 2026-09-06: annual leave cannot be recorded on a Sunday");
            assert.equal(toSave.length, 1,
                'the collector still collects the Monday row — what is lost is the SAVE, which the '
                + 'handler abandons the moment errors is non-empty');
        });

        it('ABSENCE on a Sunday is refused too, and says absence rather than sick', () => {
            const { errors } = save([makeRow({ date: SUNDAY, type: 'sick' })]);
            assert.deepEqual(errors, ['2026-09-06: absence cannot be recorded on a Sunday']);
        });

        it('an "Other" day on a Sunday is refused — unless it is Spare', () => {
            const refused = save([makeRow({ date: SUNDAY, type: 'other', flavour: 'TRG' })]);
            assert.deepEqual(refused.errors, ['2026-09-06: an "Other" day cannot be recorded on a Sunday']);

            // Spare is its own override type and IS legal on a Sunday (v18.91). Refusing it used to
            // abort every other staged change in the week with a message wrong on its face.
            const spare = save([makeRow({ date: SUNDAY, type: 'other', flavour: 'SPARE' })]);
            assert.deepEqual(spare.errors, []);
            assert.equal(spare.toSave[0].type, 'spare_shift');
            assert.equal(spare.toSave[0].value, 'SPARE');
        });

        it('every type SUNDAY_FORBIDDEN_TYPES names is answered here, and none is written as itself', () => {
            // The declaration is the list; this is what the write path does with each member of it.
            // A fifth forbidden type added to the declaration and not to this handler fails here with
            // the value it would have written, rather than being written.
            for (const t of SUNDAY_FORBIDDEN_TYPES) {
                const row = t === 'other'
                    ? makeRow({ date: SUNDAY, type: t, flavour: 'TRG' })
                    : makeRow({ date: SUNDAY, type: t, start: '07:00', end: '15:00' });
                const { toSave, errors } = save([row]);
                const written = toSave.map((/** @type {any} */ e) => e.type);
                assert.ok(!written.includes(t),
                    `${t} was written to a Sunday as itself — it is in SUNDAY_FORBIDDEN_TYPES`);
                assert.ok(errors.length > 0 || written.length > 0,
                    `${t} was neither refused nor rewritten on a Sunday — the row vanished silently`);
            }
        });

        it('a deactivated row is deleted, and a prefilled untouched row is left alone', () => {
            // Guard on the guard: without this the harness could be feeding rows the collector
            // ignores, and every assertion above would pass over an effectively empty grid.
            const { toSave, toDelete } = save([
                makeRow({ date: MONDAY, type: '', existingId: 'abc' }),
                makeRow({ date: MONDAY, type: 'shift', start: '07:00', end: '15:00', prefilled: true }),
            ]);
            assert.deepEqual(toDelete, ['abc']);
            assert.deepEqual(toSave, []);
        });
    });

    it('LAYER 1 disables a pill for every forbidden type — it keeps its own copy', () => {
        // The week-grid pills carry bespoke wording per pill ("Annual Leave cannot be recorded on a
        // Sunday…"), which is right — a shared message would be vaguer than any of them. So that
        // layer cannot consume the list directly, and this is what keeps it honest instead: a fifth
        // forbidden type added to the declaration and not to the grid would leave a pill a member
        // can press on a day the write path will silently drop.
        // Anchored on admin-week-editor.js since v21.38 — the week grid moved there in the Admin
        // split. The re-anchor was forced by this assertion failing, which is the guard doing its
        // job: it refuses to pass when it cannot find the code it claims to be checking.
        // Re-anchored on admin-day-pills.js (Nov 2026), where the pills' refusals left the week grid.
        // `other` is refused differently there, and deliberately (owner, Nov 2026): its PILL stays,
        // because it is also the door to Spare — its own type, which a Sunday takes — and what is
        // refused is every Other-family chip behind it. So for `other` the block must turn the chips off.
        const scope = blockAfter(readSrc('./admin-day-pills.js'),
            'layer 1: disable pills in week grid', '\n}');
        for (const t of SUNDAY_FORBIDDEN_TYPES) {
            if (t === 'other') {
                assert.match(scope, /\.other-flavour-btn:not\(\[data-flavour="SPARE"\]\)'\)\.forEach\(b =>\s*off\(b,/,
                    'no Sunday-disable for the Other-day chips — the declaration and the grid have drifted');
                continue;
            }
            assert.match(scope, new RegExp(`off\\(row\\.querySelector\\('\\.pill-${t}'\\)`),
                `no Sunday-disable for the ${t} pill — the declaration and the grid have drifted`);
        }
    });
});

/**
 * ── SWAP vs OVERTIME (v21.55) ───────────────────────────────────────────────────────────────────
 *
 * `WORKED_OVERRIDE_TYPES` answers "is somebody at work?" and for that `shift` and `rdw` are the
 * same. For ANNUAL LEAVE they are opposites: a `shift` on a base rest day is a swap, so leave
 * there spends a day; an `rdw` is overtime the member volunteered for, so it does not. These two
 * sets must therefore stay DISJOINT — a type in both would be the bug, not a tidy-up.
 */
describe('contracted work vs volunteered work', () => {
    it('the two sets are disjoint — no type can be both', () => {
        for (const t of CONTRACTED_WORK_TYPES) {
            assert.ok(!VOLUNTARY_WORK_TYPES.has(t), `${t} is in both sets`);
        }
    });

    it('rdw is voluntary and shift is contracted — the distinction the whole rule rests on', () => {
        assert.equal(isContractedWorkOverride({ type: 'shift', value: '07:00-15:00' }), true);
        assert.equal(isContractedWorkOverride({ type: 'rdw',   value: '07:00-15:00' }), false);
    });

    it('a rest VALUE is not work whatever its type — the other half of a swap', () => {
        assert.equal(isContractedWorkOverride({ type: 'correction', value: 'RD' }), false);
        assert.equal(isContractedWorkOverride({ type: 'shift', value: 'OFF' }), false,
            'the value is checked first, deliberately: it is the stronger statement');
    });

    it('a correction classifies from the TYPE alone — the value is pinned to RD by the rules', () => {
        // This is the reconstructed-from-replacedType path, where no value exists: without the
        // type-level answer, AL over a swapped-OUT day was charged the moment the correction doc
        // was destroyed (v21.56 — the first cut read a replacedValue nothing has ever written).
        assert.equal(isContractedWorkOverride({ type: 'correction' }), false);
    });

    it('an ABSENCE answers UNKNOWN, never false', () => {
        // false would mean "not contracted", which would quietly stop leave over a sick day on an
        // ordinary working date from costing anything. null sends the caller to the base roster.
        assert.equal(isContractedWorkOverride({ type: 'sick', value: 'SICK' }), null);
        assert.equal(isContractedWorkOverride({ type: 'annual_leave', value: 'AL' }), null);
        assert.equal(isContractedWorkOverride(null), null);
        assert.equal(isContractedWorkOverride({ value: 'RD' }), null, 'no type ⇒ no information');
    });

    it('the retired type names, still read as a historic replacedType, split the same way as today\'s', () => {
        assert.equal(isContractedWorkOverride({ type: 'swap',      value: '07:00-15:00' }), true);
        assert.equal(isContractedWorkOverride({ type: 'allocated', value: '07:00-15:00' }), true);
        assert.equal(isContractedWorkOverride({ type: 'overtime',  value: '07:00-15:00' }), false);
    });

    // The owner's answer to the review's question (10 Nov 2026): "Free, like plain RDW." On a base REST
    // day an Other day or a Spare turn is rest-day working, so leave over it costs nothing. Only the
    // TYPE survives leave, so the answer needs the day's base — which only the leave paths pass.
    it('an Other day or a Spare turn is contracted on a ROSTERED day, and not on a base REST day', () => {
        for (const ov of [{ type: 'other', value: 'TRG RDW' }, { type: 'other' }, { type: 'spare_shift', value: 'SPARE' }]) {
            assert.equal(isContractedWorkOverride(ov, 'RD'), false, `${ov.type} on a rest day is rest-day working`);
            assert.equal(isContractedWorkOverride(ov, 'OFF'), false);
            assert.equal(isContractedWorkOverride(ov, '06:20-14:20'), true, `${ov.type} on a rostered day is the contract`);
            assert.equal(isContractedWorkOverride(ov), true, 'no base given (display, the review): the answer is unchanged');
        }
    });

    it('a recorded swap stays contracted on a rest day — the one way leave reaches one (VAL-AL-001)', () => {
        assert.equal(isContractedWorkOverride({ type: 'shift' }, 'RD'), true);
        assert.equal(isContractedWorkOverride({ type: 'swap' }, 'RD'), true);
        assert.equal(isContractedWorkOverride({ type: 'rdw' }, '06:20-14:20'), false, 'RDW is never contracted');
        assert.equal(isContractedWorkOverride({ type: 'sick' }, 'RD'), null, 'an absence still asks the base');
    });
});

describe('nextReplacedType — what a write must remember about the doc it deletes', () => {
    it('records the type it replaced', () => {
        assert.equal(nextReplacedType({ type: 'shift' }, 'annual_leave'), 'shift');
        assert.equal(nextReplacedType({ type: 'rdw' },   'annual_leave'), 'rdw');
    });

    it('INHERITS when the type is unchanged, so a re-save cannot erase the context', () => {
        // Re-saving a range is ordinary. Writing 'annual_leave' as what an AL doc replaced would
        // make a swapped-in day cost a day until somebody pressed Save twice, then stop.
        assert.equal(
            nextReplacedType({ type: 'annual_leave', replacedType: 'shift' }, 'annual_leave'),
            'shift');
    });

    it('CHAINS THROUGH an absence on a type change — swap → sick → AL keeps the shift (v21.56)', () => {
        // Reclassifying sickness as leave is routine; recording 'sick' as what the AL replaced
        // would discard the shift underneath and the swapped day would go free.
        assert.equal(nextReplacedType({ type: 'sick', replacedType: 'shift' }, 'annual_leave'), 'shift');
        assert.equal(nextReplacedType({ type: 'annual_leave', replacedType: 'shift' }, 'sick'), 'shift');
        // …but an INFORMATIVE type is itself the fact, and still wins over whatever it replaced:
        // if the roster office corrected the day to rest, the day IS rest, whatever came before.
        assert.equal(nextReplacedType({ type: 'correction', replacedType: 'shift' }, 'annual_leave'),
            'correction');
        assert.equal(nextReplacedType({ type: 'shift', replacedType: 'sick' }, 'annual_leave'), 'shift');
    });

    it('is null when there was nothing to replace, so the key is simply absent', () => {
        // The Firestore rules validate replacedType only when present; null must not be written.
        assert.equal(nextReplacedType(null, 'annual_leave'), null);
        assert.equal(nextReplacedType({ type: 'annual_leave' }, 'annual_leave'), null);
    });

    it('the calendar cache record carries replacedType like every other mirror', () => {
        assert.equal(toOverrideRecord({ value: 'AL', type: 'annual_leave', replacedType: 'shift' }).replacedType, 'shift');
        assert.ok(!('replacedType' in toOverrideRecord({ value: 'AL', type: 'annual_leave' })),
            'and absent stays absent — same key-presence convention as the write builders');
    });

    it('the builders omit the key entirely rather than writing a null', () => {
        const base = { memberName: 'A. Member', date: '2026-09-09', type: 'annual_leave', value: 'AL', source: 'manual', changedBy: 'X' };
        assert.ok(!('replacedType' in buildOverrideWrite({ ...base, replacedType: null }, new Date())));
        assert.equal(buildOverrideWrite({ ...base, replacedType: 'shift' }, new Date()).replacedType, 'shift');
        assert.ok(!('replacedType' in buildOverrideCacheRecord('id1', { ...base, replacedType: null }, new Date())));
        assert.equal(buildOverrideCacheRecord('id1', { ...base, replacedType: 'shift' }, new Date()).replacedType, 'shift');
    });
});


// ── manualCellValue — the roster review's in-place answer to an unreadable cell (v22.17) ────────
//
// ORGANISED BY WHAT A WRONG ANSWER COSTS. This function turns a pill press into a value that goes
// straight into an override write, so the two directions are:
//
//   PRODUCING A VALUE FROM AN INCOMPLETE ENTRY writes a shift the admin never finished typing —
//     silently, because a half-entered time still looks like a time. That is the dangerous one.
//   REFUSING A COMPLETE ENTRY is a control that appears to do nothing, which is visible and
//     annoying but corrects itself the moment somebody reports it.

describe('manualCellValue', () => {
    it('maps each fixed type to the value the parsed path uses', () => {
        // These are the parsed-roster VALUES, not the override TYPE ids — the two vocabularies the
        // module header keeps apart. Getting this mapping wrong writes a valid-looking wrong day.
        assert.equal(manualCellValue('correction'), 'RD');
        assert.equal(manualCellValue('annual_leave'), 'AL');
        assert.equal(manualCellValue('sick'), 'SICK');
        assert.equal(manualCellValue('spare_shift'), 'SPARE');
    });

    it('composes a timed shift, and marks an RDW so the type survives', () => {
        assert.equal(manualCellValue('shift', '06:00', '14:00'), '06:00-14:00');
        // The RDW| marker is what makes shiftValueToOverrideType write `rdw` rather than `shift`.
        // Without it a rest-day-worked entry would be saved as an ordinary shift and paid as one.
        assert.equal(manualCellValue('rdw', '06:00', '14:00'), 'RDW|06:00-14:00');
    });

    it('refuses an incomplete or malformed time rather than guessing', () => {
        for (const [from, to] of [['', ''], ['06:00', ''], ['', '14:00'], ['6:00', '14:00'],
                                  ['0600', '1400'], ['06:0', '14:00'], ['abc', 'def']]) {
            assert.equal(manualCellValue('shift', from, to), null, `${from}-${to} must not compose`);
            assert.equal(manualCellValue('rdw', from, to), null);
        }
    });

    it('refuses `other`, because its grammar needs controls this surface does not have', () => {
        // FLAVOUR[" RDW"][" HH:MM-HH:MM"] is composed from a flavour chip, a rest-day tick and
        // optional times. A second partial implementation is where a wrong value would come from,
        // so this refuses, and the review composes an Other day through composeOtherValue instead
        // (roster-entry-control.js).
        assert.equal(manualCellValue('other'), null);
        assert.equal(manualCellValue('other', '06:00', '14:00'), null);
    });

    it('refuses a type it does not know, rather than falling through to a shift', () => {
        for (const t of ['', 'nonsense', 'allocated', 'overtime', 'swap']) {
            assert.equal(manualCellValue(t, '06:00', '14:00'), null);
        }
    });

    it('every PILL_TYPES entry either composes or is refused for a stated reason', () => {
        // The pills are generated from PILL_TYPES, so a type added there arrives on this control
        // whether or not anybody taught this function about it. `other` is the one deliberate
        // refusal; anything else silently unsupported would render a pill that does nothing.
        const KNOWN_REFUSALS = new Set(['other']);
        for (const t of PILL_TYPES) {
            const v = manualCellValue(t, '06:00', '14:00');
            if (KNOWN_REFUSALS.has(t)) assert.equal(v, null, `${t} is a stated refusal`);
            else assert.ok(v, `${t} is offered as a pill but composes nothing — teach manualCellValue or exclude it`);
        }
    });
});
describe('manualCellValue — a real clock time, not the shape of one', () => {
    // The entry boxes are TEXT (roster-entry-control.js's header measures why), so nothing in the
    // browser rejects an impossible time. The first cut tested only `\d{2}:\d{2}`, which let
    // `29:00` and `99:99` compose a shift that every duration and classification helper downstream
    // reads as nonsense — silently, because a shift-shaped string is what they all expect.
    // Organised by cost: ACCEPTING an impossible time writes bad roster data; REFUSING a real one
    // makes a legitimate entry impossible to record.

    it('an impossible hour or minute produces no entry at all', () => {
        for (const [f, t] of [['99:99', '06:00'], ['25:00', '26:00'], ['24:00', '06:00'],
                              ['06:60', '14:00'], ['06:00', '24:00']]) {
            assert.equal(manualCellValue('shift', f, t), null, `${f}-${t} must not compose`);
        }
    });

    it('and the shape is still required — a half-typed time writes nothing', () => {
        for (const [f, t] of [['6:00', '14:00'], ['06:00', ''], ['', '14:00'], ['0600', '1400']]) {
            assert.equal(manualCellValue('shift', f, t), null);
        }
    });

    it('every real time the roster actually uses is accepted', () => {
        // Including the two boundaries: a midnight FINISH is written `00:00` on the real Supervisor
        // sheet (`15:00-00:00`), never `24:00`, and an overnight range is end < start, which is
        // ordinary here and must not be mistaken for an error.
        assert.equal(manualCellValue('shift', '00:00', '23:59'), '00:00-23:59');
        assert.equal(manualCellValue('shift', '15:00', '00:00'), '15:00-00:00');
        assert.equal(manualCellValue('shift', '06:20', '14:20'), '06:20-14:20');
        assert.equal(manualCellValue('rdw',   '22:30', '07:00'), 'RDW|22:30-07:00');
    });
});

// ── The retired override types: no longer TYPES, still historic replacedType values (v25.32) ─────
// `allocated`, `overtime` and `swap` records were all converted on 4 Nov 2026 and the code that read
// them as types went. The names survive only as `replacedType` on leave and absence records written
// before then, where they decide whether the leave cost a day — so the classification and the rules'
// acceptance of them are what this block holds, and nothing else.
describe('LEGACY_OVERRIDE_TYPES', () => {
    it('names the three retired types, frozen', () => {
        assert.deepEqual([...LEGACY_OVERRIDE_TYPES].sort(), ['allocated', 'overtime', 'swap']);
        assert.ok(Object.isFrozen(LEGACY_OVERRIDE_TYPES));
    });
    it('classifies each one EXACTLY once — contracted or volunteered, never both and never neither', () => {
        for (const t of LEGACY_OVERRIDE_TYPES) {
            const n = Number(CONTRACTED_WORK_TYPES.has(t)) + Number(VOLUNTARY_WORK_TYPES.has(t));
            assert.equal(n, 1, `${t} is in ${n} of the two classifying sets — leave would be charged wrongly for it`);
        }
    });
    it('leave recorded over one of them is still charged, or not, as it was before the conversion', () => {
        // The production path: a leave record carries what it replaced, and that decides the charge.
        assert.equal(isContractedWorkOverride(contractEvidence({ type: 'annual_leave', value: 'AL', replacedType: 'swap' })), true);
        assert.equal(isContractedWorkOverride(contractEvidence({ type: 'annual_leave', value: 'AL', replacedType: 'allocated' })), true);
        assert.equal(isContractedWorkOverride(contractEvidence({ type: 'annual_leave', value: 'AL', replacedType: 'overtime' })), false);
    });
    it('the rules still accept each one as a replacedType — re-saving such a day carries it forward', () => {
        const rules = readFileSync(new URL('./firestore.rules', REPO_ROOT_URL), 'utf8');
        const list = rules.match(/request\.resource\.data\.replacedType in \[([^\]]*)\]/);
        assert.ok(list, 'the replacedType allowlist was not found in firestore.rules — this guard is blind');
        for (const t of LEGACY_OVERRIDE_TYPES) {
            assert.match(list[1], new RegExp(`'${t}'`), `firestore.rules no longer accepts replacedType '${t}' — re-saving leave over a converted day would be refused`);
        }
    });
    it('is no longer a type: no row in Admin\'s type table, and not a worked day there', () => {
        // No record is of these types (owner, 7 Nov 2026: Operations' count after the conversion
        // read none left), so a defence for a survivor guards nothing and is not kept.
        for (const t of LEGACY_OVERRIDE_TYPES) {
            assert.equal(TYPES[t], undefined, `${t} is back in admin-shift-types.js TYPES`);
            assert.equal(WORKED_OVERRIDE_TYPES.has(t), false, `${t} is back in WORKED_OVERRIDE_TYPES`);
        }
    });
});

// ── chunkByWrites — batches Firestore will accept (its cap is 500 writes a batch) ───────────────
describe('chunkByWrites', () => {
    const items = (/** @type {number[]} */ ws) => ws.map((w, i) => ({ i, w, type: 'annual_leave' }));
    const sizes = (/** @type {any[][]} */ chunks) => chunks.map(c => c.reduce((n, it) => n + it.w, 0));

    it('counts WRITES, not items: 200 days of three writes is two batches, not one of 600', () => {
        // The range booking used to take 200 DATES a batch on the assumption of two writes a date. A
        // date carrying two older manual duplicates is three, and 200 of them is 600 > 500.
        const chunks = chunkByWrites(items(Array(200).fill(3)), it => it.w);
        assert.ok(chunks.length >= 2, 'one batch of 600 writes is what Firestore rejects');
        for (const n of sizes(chunks)) assert.ok(n <= 450, `a batch of ${n} writes is over the headroom`);
    });

    it('keeps order and every item exactly once', () => {
        const all = items([1, 3, 2, 2, 1, 3, 3, 1]);
        const flat = chunkByWrites(all, it => it.w, { max: 4 }).flat();
        assert.deepEqual(flat.map(it => it.i), all.map(it => it.i));
    });

    it('a Sunday correction never starts a batch — it shares the stamp of the day before it', () => {
        // 225 leave days of two writes fill a batch to exactly 450; the correction that follows would
        // start the next batch alone, and an edge Sunday on a stamp of its own is not the booking's
        // when the period is deleted (computePeriodDeleteIds).
        const ops = [...items(Array(225).fill(2)), { i: 225, w: 2, type: 'correction' }, ...items([2]).map(o => ({ ...o, i: 226 }))];
        const keep = (/** @type {any} */ it) => it.type === 'correction';
        const chunks = chunkByWrites(ops, it => it.w, { keepWithPrevious: keep });
        const at = chunks.findIndex(c => c.some(it => it.type === 'correction'));
        assert.notEqual(chunks[at][0].type, 'correction', 'the correction opened a batch of its own');
        assert.ok(sizes(chunks).every(n => n <= 500), 'keeping it there may not cross the hard cap');
        // …and without the rule it WOULD have started one, so the assertion above is not vacuous.
        const plain = chunkByWrites(ops, it => it.w);
        assert.equal(plain.find(c => c.some(it => it.type === 'correction'))?.[0].type, 'correction');
    });

    it('the hard cap still wins over keeping a correction with its neighbour', () => {
        // A batch already at 450 cannot take an item of 60 writes, correction or not: 510 is a
        // batch Firestore rejects whole.
        const ops = [...items(Array(225).fill(2)), { i: 225, w: 60, type: 'correction' }];
        const chunks = chunkByWrites(ops, it => it.w, { keepWithPrevious: it => it.type === 'correction' });
        assert.deepEqual(sizes(chunks), [450, 60]);
    });

    it('nothing in, nothing out', () => {
        assert.deepEqual(chunkByWrites([], () => 1), []);
    });
});


// ── sameOverrideRecord — what "unchanged since the page showed it" means (v25.89) ────────────────────
// Every guarded Admin delete and the leave-year move ask this inside their transaction. It compared
// value, type and member until an external review (Nov 2026) moved a January day to the other year's
// allowance — the same AL, the same value — and watched the delete approve it.
describe('sameOverrideRecord', () => {
    const shown = { id: 'm_2027-01-05_G.%20Miller', memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave',
        value: 'AL', note: '', source: 'manual', changedBy: 'G. Miller', createdAt: { toMillis: () => 1_000 } };
    const server = (/** @type {any} */ over = {}) => { const { id: _id, ...data } = { ...shown, ...over }; return data; };

    it('the same record is the same', () => {
        assert.equal(sameOverrideRecord(shown, server()), true);
    });

    it('every field that says what the day is, what it cost or whose it is counts', () => {
        for (const [k, v] of Object.entries({ memberName: 'S. Silva', date: '2027-01-06', type: 'shift', value: 'X',
            note: 'a note', source: 'roster_import', replacedType: 'shift', leaveYear: 2026, changedBy: 'S. Manager' })) {
            assert.equal(sameOverrideRecord(shown, server({ [k]: v })), false, `a change of ${k} went unseen`);
        }
    });

    it('the allowance alone moving — the same AL, the same value — is a change (the review\'s case)', () => {
        assert.equal(sameOverrideRecord(shown, server({ leaveYear: 2026 })), false);
        assert.equal(sameOverrideRecord({ ...shown, leaveYear: 2026 }, server()), false, 'and moving it back');
    });

    it('a re-save with the very same values is a change: the revision moved', () => {
        assert.equal(sameOverrideRecord(shown, server({ createdAt: { toMillis: () => 2_000 } })), false);
    });

    it('an absent field equals an empty one — the writes leave them out rather than null', () => {
        const { note: _n, ...noNote } = server();
        assert.equal(sameOverrideRecord(shown, noNote), true, "note absent ≡ ''");
        assert.equal(sameOverrideRecord({ ...shown, replacedType: null, leaveYear: null }, server()), true);
    });

    it("this page's OWN optimistic copy is matched on its fields: its stamp is the device's clock, never the server's", () => {
        // buildOverrideCacheRecord stamps `new Date()` and drops changedBy; the server's copy has its own.
        const { changedBy: _c, ...ownCopy } = { ...shown, createdAt: new Date(999) };
        assert.equal(sameOverrideRecord(ownCopy, server({ createdAt: { toMillis: () => 123_456 } })), true);
        assert.equal(sameOverrideRecord(ownCopy, server({ createdAt: { toMillis: () => 123_456 }, leaveYear: 2026 })), false);
    });

    it('a stamp the browser-test stub hands back as a number reads like a Timestamp', () => {
        assert.equal(sameOverrideRecord({ ...shown, createdAt: 1_700_000_000_000 },
            server({ createdAt: { toMillis: () => 1_700_000_000_000 } })), true);
    });

    it('nothing to compare is never "the same"', () => {
        assert.equal(sameOverrideRecord(null, server()), false);
        assert.equal(sameOverrideRecord(shown, null), false);
    });
});

// ── keptRecord / sameKeptRecord — the same rule, for a record kept in an unsaved-work draft (v26.08) ──
// A draft kept only `id|type|value`, so a leave year moved, a note or a fresh save of the same value
// since read as unchanged, and Restore put the old edit back with no "changed since" (external review,
// 14 Nov 2026). Every assertion here goes through JSON, as localStorage does: what is compared is what
// a draft can actually carry.
describe('keptRecord / sameKeptRecord', () => {
    const drawn = { id: 'm_2027-01-05_G.%20Miller', memberName: 'G. Miller', date: '2027-01-05', type: 'annual_leave',
        value: 'AL', note: '', source: 'manual', leaveYear: 2026, changedBy: 'G. Miller', createdAt: { toMillis: () => 1_000 } };
    /** What a day holds now. @param {any} [over] */
    const nowHolds = (over = {}) => ({ ...drawn, ...over });
    /** A record as a draft carries it: kept, then through storage. @param {any} rec */
    const throughStorage = (rec) => JSON.parse(JSON.stringify(keptRecord(rec)));

    it('the record a row was drawn from, kept and read back, is still the same record', () => {
        assert.equal(sameKeptRecord(throughStorage(drawn), nowHolds()), true);
    });

    it('every field a save compares counts here too, the review\'s three among them', () => {
        for (const [k, v] of Object.entries({ leaveYear: 2027, note: 'swapped with S. Silva', createdAt: { toMillis: () => 2_000 },
            type: 'sick', value: 'SICK', source: 'roster_import', replacedType: 'shift', changedBy: 'S. Manager',
            memberName: 'S. Silva', date: '2027-01-06', id: 'm_other' })) {
            assert.equal(sameKeptRecord(throughStorage(drawn), nowHolds({ [k]: v })), false, `a change of ${k} went unseen`);
        }
    });

    it('a day with no record then and none now is unchanged; a record that came or went is a change', () => {
        assert.equal(keptRecord(null), null);
        assert.equal(sameKeptRecord(throughStorage(null), null), true);
        assert.equal(sameKeptRecord(throughStorage(null), nowHolds()), false, 'a colleague booked the empty day');
        assert.equal(sameKeptRecord(throughStorage(drawn), null), false, 'a colleague deleted the record');
    });

    it("this page's own optimistic copy is matched on its fields, as a save matches it — its stamp is the device's clock", () => {
        const { changedBy: _c, ...ownCopy } = { ...drawn, createdAt: new Date(999) };
        const kept = throughStorage(ownCopy);
        assert.equal(kept.own, true);
        assert.equal(sameKeptRecord(kept, nowHolds({ createdAt: { toMillis: () => 123_456 } })), true);
        assert.equal(sameKeptRecord(kept, nowHolds({ createdAt: { toMillis: () => 123_456 }, leaveYear: 2027 })), false);
    });

    it('a stamp kept as milliseconds still matches the Timestamp it came from', () => {
        const kept = throughStorage({ ...drawn, createdAt: { seconds: 1_700_000_000, toMillis: () => 1_700_000_000_000 } });
        assert.equal(kept.createdAt, 1_700_000_000_000);
        assert.equal(sameKeptRecord(kept, nowHolds({ createdAt: { toMillis: () => 1_700_000_000_000 } })), true);
    });

    it('a stamp the browser-test stub hands back as a number is kept as that number', () => {
        const kept = throughStorage({ ...drawn, createdAt: 1_700_000_000_000 });
        assert.equal(kept.createdAt, 1_700_000_000_000);
        assert.equal(sameKeptRecord(kept, nowHolds({ createdAt: 1_700_000_000_000 })), true);
        assert.equal(sameKeptRecord(kept, nowHolds({ createdAt: 1_700_000_000_001 })), false);
    });

    it('absent fields kept and read back equal empty ones, as they do for a save', () => {
        const { note: _n, leaveYear: _l, ...bare } = drawn;
        assert.equal(sameKeptRecord(throughStorage(bare), nowHolds({ note: '', leaveYear: null })), true);
    });
});

// ── overrideFromSnapshot — a record this device has not sent yet is the page's own copy (v25.96) ────
// Found by the signed-in lane on the real SDK: a list read just after the signal returned held a save
// still in this device's queue, which the SDK reads with no stamp. Once the save landed, the delete
// compared that stampless copy with the server's and refused the member's own record as somebody
// else's change.
describe('overrideFromSnapshot', () => {
    const fields = { memberName: 'G. Miller', date: '2026-06-16', type: 'annual_leave', value: 'AL', note: '',
        source: 'manual', changedBy: 'G. Miller' };
    const landed = { ...fields, createdAt: { toMillis: () => 9_000 } };   // the save, with the server's stamp
    const written = new Date('2026-06-01T09:30:00Z');
    /** A document as the SDK hands it over. @param {any} data @param {any} [metadata] @param {any} [estimate] */
    const docOf = (data, metadata, estimate) => ({ id: 'm1', metadata,
        data: (/** @type {any} */ o) => (o?.serverTimestamps === 'estimate' && estimate !== undefined ? { ...data, createdAt: estimate } : data) });

    it('a settled document is returned as it was read', () => {
        assert.deepEqual(overrideFromSnapshot(docOf(landed, { hasPendingWrites: false })), { id: 'm1', ...landed });
    });

    it('one read without metadata (a stub, a test double) is returned as it was read', () => {
        assert.deepEqual(overrideFromSnapshot(docOf(landed)), { id: 'm1', ...landed });
    });

    it('this device\'s unsent save is stamped as the page\'s own copy, and matches the save once it lands', () => {
        const r = overrideFromSnapshot(docOf({ ...fields, createdAt: null }, { hasPendingWrites: true }, { toDate: () => written }));
        assert.ok(r.createdAt instanceof Date, 'still stampless: the server\'s copy can never match it');
        assert.equal(r.createdAt.getTime(), written.getTime(), 'the SDK\'s own estimate of when it was written');
        assert.equal(sameOverrideRecord(r, landed), true, 'the member\'s own record was refused as somebody else\'s change');
        assert.equal(sameOverrideRecord({ id: 'm1', ...fields, createdAt: null }, landed), false,
            'as the SDK hands it over, the record never matches — which is why it is mapped');
    });

    it('with no estimate to hand it is still the page\'s own copy', () => {
        const r = overrideFromSnapshot(docOf({ ...fields, createdAt: null }, { hasPendingWrites: true }));
        assert.ok(r.createdAt instanceof Date);
        assert.equal(sameOverrideRecord(r, landed), true);
    });

    it('a pending document whose stamp is already the server\'s keeps that stamp', () => {
        const stamp = { toMillis: () => 7_000 };
        assert.equal(overrideFromSnapshot(docOf({ ...fields, createdAt: stamp }, { hasPendingWrites: true })).createdAt, stamp);
    });

    it('its own copy still tells a different record apart: a colleague\'s change is refused', () => {
        const r = overrideFromSnapshot(docOf({ ...fields, createdAt: null }, { hasPendingWrites: true }, { toDate: () => written }));
        assert.equal(sameOverrideRecord(r, { ...landed, type: 'sick', value: 'SICK', changedBy: 'S. Manager' }), false);
    });
});
