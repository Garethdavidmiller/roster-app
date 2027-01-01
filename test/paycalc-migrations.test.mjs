// @lane unit
// @ts-nocheck
/**
 * paycalc-migrations.test.mjs — per-member localStorage namespacing (v14.11).
 *
 * Covers:
 *   - pcPrefix / setPaycalcNamespace / SK rebuild and the per-key helpers
 *   - runMigrations' one-shot namespace migration: member-financial keys move into
 *     the member segment, device-level keys stay put, guard flag is set, and the
 *     migration is idempotent across reloads.
 *
 * Uses a Map-backed localStorage stub (length/key(i) enumeration) so lsKeys() and
 * the migration behave exactly as in the browser. No DOM, no Firebase.
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
    pcPrefix, setPaycalcNamespace, SK, memberSlug,
    periodKey, hppEstKey, hppActualKey, hppIncKey, hppModeKey, bpKey, ytdPayKey, ytdSrcKey, ytdTaxKey,
    runMigrations, hasPendingLegacyMigration, resolveLegacyMigration,
    parseSavedPeriod, readSavedPeriod, keyOwnerSlug,
    writePayslipActuals, clearPayslipActuals, readPayslipActuals, DEVICE_KEYS,
} from '../paycalc-migrations.js';
import { teamMembers } from '../roster-data.js';


// Every member has a namespace of their own (test audit, 7 Nov 2026)
// memberSlug's own comment says unique names mean unique slugs. They do not: punctuation and case
// are dropped, so 'Q. Example' and 'Q Example' are the same slug. Two members sharing one would share
// every key on a shared device and pass each other's backup identity check, and nothing checked the
// roster for it. Hidden members count: a leaver's data can still be on a shared device.
describe('memberSlug — one namespace per member', () => {
    test('punctuation and case are not part of a slug, so the ROSTER is what keeps them apart', () => {
        assert.equal(memberSlug('Q. Example'), memberSlug('Q Example'));
        assert.equal(memberSlug('Q. Example'), memberSlug('q.example'));
    });

    test('no two roster names share a slug, and none is empty', () => {
        /** @type {Map<string, string>} */
        const seen = new Map();
        for (const m of teamMembers) {
            const s = memberSlug(m.name);
            assert.ok(s, `${m.name} has an empty slug`);
            assert.ok(!seen.has(s), `${m.name} and ${seen.get(s)} would share the namespace myb_pc_${s}_`);
            seen.set(s, m.name);
        }
    });

    // A member whose slug were `ytd`, `hpp`, `bp`, `sl`, … would OWN every legacy key starting with that word
    // (keyOwnerSlug): left out of the ownership question, and deleted by that member's restore's replace
    // (storage audit D5, 16 Dec 2026). Improbable with real names; one assertion keeps it impossible.
    test('no roster slug is the first word of a key the app writes unnamespaced', () => {
        setPaycalcNamespace(undefined);
        const ty = { label: '2026/27' };
        const legacy = [...Object.values(SK), periodKey(43), hppEstKey(ty), hppActualKey(ty), hppIncKey(ty), hppModeKey(ty),
            bpKey(ty), ytdPayKey(ty), ytdSrcKey(ty), ytdTaxKey(ty), 'myb_pc_actuals', 'myb_pc_snap_55',
            'myb_pc_setup_2025_26', 'myb_pc_setup_years_migrated', 'myb_pc_bp_state'];
        const firstWords = new Set(legacy.map(k => k.slice('myb_pc_'.length).split('_')[0]));
        assert.ok(firstWords.has('ytd') && firstWords.has('hpp'), 'premise: the list is the real key builders');
        for (const m of teamMembers) {
            assert.ok(!firstWords.has(memberSlug(m.name)), `${m.name}'s slug would own every legacy key starting "${memberSlug(m.name)}_"`);
        }
    });
});

/** THE ONE STORAGE THIS FILE FAKES. Every write that lands is logged in `writes`, and reads, writes, removals and
 *  enumeration can each be made to fail by predicate: `ctl.get(k, present)` throws a read; `ctl.set` throws a write;
 *  `ctl.silentSet` and `ctl.silentDel` drop one without a word; `ctl.del` throws a removal; `ctl.enumerate()` throws
 *  `length`/`key()`. */
function makeLocalStorage(initial = {}) {
    const store = new Map(Object.entries(initial));
    /** @type {string[]} */ const writes = [];
    const never = () => false;
    const ctl = { get: never, set: never, silentSet: never, del: never, silentDel: never, enumerate: never };
    const boom = (/** @type {string} */ what) => { const e = new Error(`${what} refused`); e.name = 'SecurityError'; throw e; };
    return {
        ctl, writes,
        getItem(k)    { if (ctl.get(k, store.has(k))) boom('read'); return store.has(k) ? store.get(k) : null; },
        setItem(k, v) { if (ctl.set(k)) boom('write'); if (!ctl.silentSet(k)) { writes.push(k); store.set(k, String(v)); } },
        removeItem(k) { if (ctl.del(k)) boom('removal'); if (!ctl.silentDel(k)) store.delete(k); },
        key(i)        { if (ctl.enumerate()) boom('key'); return Array.from(store.keys())[i] ?? null; },
        get length()  { if (ctl.enumerate()) boom('length'); return store.size; },
        dump()        { return Object.fromEntries(store); },
    };
}

// Deps for runMigrations. No periods (so the legacy cea/pension per-period loops are
// empty); a single CEA member with no startDate (so no joiner pension patch).
const MEMBER = { name: 'G. Miller', role: 'CEA', currentWeek: 3, rosterType: 'main' };
function deps(member) {
    return {
        getPeriods: () => [],
        getLoggedMember: () => member,
        getPensionDefault: () => 147.36,
    };
}

beforeEach(() => {
    setPaycalcNamespace(undefined);   // reset module namespace state to unnamespaced
    global.localStorage = makeLocalStorage();
});
afterEach(() => { delete global.localStorage; });

// pure key helpers
describe('pcPrefix / setPaycalcNamespace', () => {
    test('defaults to the legacy unnamespaced prefix', () => {
        assert.equal(pcPrefix(), 'myb_pc_');
        assert.equal(SK.rate, 'myb_pc_rate');
        assert.equal(periodKey(43), 'myb_pc_p43');
        assert.equal(hppEstKey({ label: '2025/26' }), 'myb_pc_hpp_est_2025_26');
        assert.equal(ytdPayKey({ label: '2026/27' }), 'myb_pc_ytd_pay_2026_27');
    });

    test('a member name slugs into the prefix and rebuilds SK + key helpers', () => {
        setPaycalcNamespace('G. Miller');
        assert.equal(pcPrefix(), 'myb_pc_gmiller_');
        assert.equal(SK.rate, 'myb_pc_gmiller_rate');
        assert.equal(SK.grade, 'myb_pc_gmiller_grade');
        assert.equal(periodKey(43), 'myb_pc_gmiller_p43');
        assert.equal(hppActualKey({ label: '2025/26' }), 'myb_pc_gmiller_hpp_actual_2025_26');
        assert.equal(ytdTaxKey({ label: '2025/26' }), 'myb_pc_gmiller_ytd_tax_2025_26');
    });

    test('strips punctuation/spaces consistently and is reversible to unnamespaced', () => {
        setPaycalcNamespace('C. Frexample-Chexample');
        assert.equal(pcPrefix(), 'myb_pc_cfrexamplechexample_');
        setPaycalcNamespace('');           // back to legacy
        assert.equal(pcPrefix(), 'myb_pc_');
        assert.equal(SK.rate, 'myb_pc_rate');
    });
});

// per-member namespace ownership (v14.25 prompt)
describe('per-member namespace ownership', () => {
    // Seed shared (unnamespaced) member data plus device-level flags. Pre-set the
    // cea/pension guards so only the namespace logic is exercised.
    function seedShared() {
        global.localStorage = makeLocalStorage({
            'myb_pc_rate':            '20.74',
            'myb_pc_p43':             '{"std":140}',
            'myb_pc_setup_2025_26':   '1',
            'myb_pc_snap_43':         'a,b,c',
            'myb_pc_ytd_notice_shown':  '1',   // device-level — must stay
            'myb_pc_cea_migrated':      '1',
            'myb_pc_pension_v882_migrated': '1',
        });
    }

    test('runMigrations only ACTIVATES the namespace — it does NOT silently claim shared data', () => {
        seedShared();
        runMigrations(deps(MEMBER));
        const ls = global.localStorage;
        assert.equal(pcPrefix(), 'myb_pc_gmiller_');            // namespace active
        assert.equal(ls.getItem('myb_pc_rate'), '20.74');       // shared data left in place
        assert.equal(ls.getItem('myb_pc_gmiller_rate'), null);  // NOT moved
        assert.equal(ls.getItem('myb_pc_ns_migrated'), null);   // guard NOT set — prompt still pending
    });

    test('hasPendingLegacyMigration: true with shared data + a member; false with no member', () => {
        seedShared();
        assert.equal(hasPendingLegacyMigration('G. Miller'), true);
        assert.equal(hasPendingLegacyMigration(undefined), false);
        assert.equal(hasPendingLegacyMigration(''), false);
    });

    test('a RETIRED device flag never re-triggers the ownership prompt (v19.37 regression)', () => {
        // The bug v19.36 shipped. `myb_pc_pay_welcome_shown` was dropped from DEVICE_KEYS when the
        // welcome lightbox was retired — but the flag still SITS on every device that ever dismissed
        // it. With the declaration gone it stopped being a device flag and started looking like
        // unnamespaced member data, so `hasPendingLegacyMigration` said true and the "Is this your
        // pay data?" prompt fired at people who have no legacy data at all.
        //
        // Worst hit: anyone who first used paycalc AFTER v14.11 namespacing. Their data was
        // namespaced from the start, so the ownership prompt never ran, so `ns_migrated` — the guard
        // that short-circuits this — was never set. Nothing protected them.
        global.localStorage = makeLocalStorage({
            'myb_pc_pay_welcome_shown': '1',      // retired flag, still present in the wild
            'myb_pc_ytd_notice_shown':  '1',
            'myb_pc_gmiller_rate':      '21.49',  // their data — correctly namespaced already
            'myb_pc_gmiller_p16':       '{"std":140}',
            // deliberately NO myb_pc_ns_migrated: the prompt never ran for this member
        });
        assert.equal(hasPendingLegacyMigration('G. Miller'), false,
            'a retired device flag is still a DEVICE flag — it must never read as claimable pay data');
    });

    test('hasPendingLegacyMigration: false on a clean device (only device-level keys)', () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_ytd_notice_shown': '1',
            'myb_pc_cea_migrated': '1',
        });
        assert.equal(hasPendingLegacyMigration('G. Miller'), false);
    });

    test("'mine' moves shared data into the member's namespace, keeps device keys, sets guard", () => {
        seedShared();
        resolveLegacyMigration('G. Miller', 'mine');
        const ls = global.localStorage;
        assert.equal(pcPrefix(), 'myb_pc_gmiller_');
        assert.equal(ls.getItem('myb_pc_gmiller_rate'), '20.74');
        assert.equal(ls.getItem('myb_pc_gmiller_p43'), '{"std":140}');
        assert.equal(ls.getItem('myb_pc_gmiller_snap_43'), 'a,b,c');
        assert.equal(ls.getItem('myb_pc_rate'), null);                  // shared original removed
        assert.equal(ls.getItem('myb_pc_ytd_notice_shown'), '1');       // device-level kept
        assert.equal(ls.getItem('myb_pc_gmiller_ytd_notice_shown'), null); // not namespaced
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');            // guard set
        assert.equal(hasPendingLegacyMigration('G. Miller'), false);
    });

    test("'fresh' discards shared data, keeps device keys, sets guard", () => {
        seedShared();
        resolveLegacyMigration('G. Miller', 'fresh');
        const ls = global.localStorage;
        assert.equal(ls.getItem('myb_pc_rate'), null);
        assert.equal(ls.getItem('myb_pc_p43'), null);
        assert.equal(ls.getItem('myb_pc_snap_43'), null);
        assert.equal(ls.getItem('myb_pc_gmiller_rate'), null);          // not moved either
        assert.equal(ls.getItem('myb_pc_ytd_notice_shown'), '1');       // device-level kept
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');            // guard set
        assert.equal(hasPendingLegacyMigration('G. Miller'), false);
    });

    test('once resolved, a different member on the same device is not prompted', () => {
        seedShared();
        resolveLegacyMigration('G. Miller', 'mine');
        assert.equal(hasPendingLegacyMigration('S. Siexample'), false); // guard short-circuits
    });

    test('with no logged-in member, runMigrations leaves data shared and the namespace legacy', () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_rate': '20.74',
            'myb_pc_cea_migrated': '1',
            'myb_pc_pension_v882_migrated': '1',
        });
        runMigrations(deps(null));
        assert.equal(pcPrefix(), 'myb_pc_');
        assert.equal(global.localStorage.getItem('myb_pc_rate'), '20.74');
        assert.equal(global.localStorage.getItem('myb_pc_ns_migrated'), null);
    });

    // Regression: must never touch ANOTHER member's namespaced data (v14.27 review)
    // G. Miller and COLLEAGUE are both real teamMembers, so their slugs are recognised
    // and their namespaced keys are never mistaken for unclaimed legacy data. The colleague is
    // chosen by shape, not written down: the keys below hold a pay rate, and the
    // repository is public (payroll-anonymity.test.mjs).
    const COLLEAGUE = /** @type {string} */ (teamMembers.find(m => !m.hidden && !m.managerOnly && m.name !== 'G. Miller')?.name);
    const COLLEAGUE_RATE = `myb_pc_${memberSlug(COLLEAGUE)}_rate`;

    test("another member's namespaced data does NOT trigger the prompt", () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_gmiller_rate': '20.74',      // G. Miller's own namespaced data
            'myb_pc_gmiller_p43':  '{"std":140}',
            'myb_pc_cea_migrated': '1',
            'myb_pc_pension_v882_migrated': '1',
        });
        // The colleague opens the calc on the same device — must NOT be asked to claim it.
        assert.equal(hasPendingLegacyMigration(COLLEAGUE), false);
    });

    test("'fresh' never deletes another member's namespaced data", () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_gmiller_rate': '20.74',      // belongs to G. Miller
            'myb_pc_rate':         '99',         // genuine unnamespaced legacy
        });
        resolveLegacyMigration(COLLEAGUE, 'fresh');
        assert.equal(global.localStorage.getItem('myb_pc_gmiller_rate'), '20.74'); // preserved
        assert.equal(global.localStorage.getItem('myb_pc_rate'), null);            // legacy cleared
    });

    test("'mine' moves only genuine legacy, never another member's namespaced data", () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_gmiller_rate': '20.74',      // belongs to G. Miller
            'myb_pc_rate':         '99',         // genuine legacy
        });
        resolveLegacyMigration(COLLEAGUE, 'mine');
        assert.equal(global.localStorage.getItem(COLLEAGUE_RATE), '99');   // legacy → the colleague
        assert.equal(global.localStorage.getItem('myb_pc_gmiller_rate'), '20.74'); // Miller untouched
        assert.equal(global.localStorage.getItem('myb_pc_rate'), null);
    });

    test('a device with multiple member namespaces stays intact (no false prompt)', () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_gmiller_rate':  '20.74',
            [COLLEAGUE_RATE]: '21.81',
        });
        assert.equal(hasPendingLegacyMigration('G. Miller'), false);
        assert.equal(hasPendingLegacyMigration(COLLEAGUE), false);
    });
});

// Leavers are kept in teamMembers with hidden: true (never hard-deleted). Their slug
// therefore stays in the known-member set, so their namespaced paycalc data on a shared
// device is still recognised as OWNED — never offered to the next person as claimable
// "legacy" data. This pins the one migration edge case surfaced in the v14.36 review:
// hard-deleting a member from teamMembers would silently reclassify their data as legacy.
describe('hidden (leaver) member data is never treated as claimable legacy', () => {
    test("a hidden member's namespaced key is recognised as owned, not legacy", () => {
        const hidden = teamMembers.find(m => m.hidden);
        assert.ok(hidden, 'expected at least one hidden member in teamMembers');
        global.localStorage = makeLocalStorage({
            [`myb_pc_${memberSlug(hidden.name)}_rate`]: '20.74',   // owned by a hidden leaver
        });
        // No genuinely-unnamespaced data exists, so no member should be prompted.
        assert.equal(hasPendingLegacyMigration('G. Miller'), false);
    });

    test('genuinely unnamespaced data still triggers the prompt (contrast)', () => {
        global.localStorage = makeLocalStorage({ 'myb_pc_rate': '20.74' }); // no owner slug
        assert.equal(hasPendingLegacyMigration('G. Miller'), true);
    });
});

// A NAMESPACE THE ROSTER NO LONGER NAMES (paycalc-3-5)
// The block above relies on leavers staying on the roster as `hidden`. A RENAMED member (or a row
// removed outright) leaves their pay data under a slug the roster no longer holds, and it was classed
// as legacy: offered to whoever signed in next, re-keyed by "Yes, it's mine" to `myb_pc_<new>_<old>_…`
// — keys nothing reads, so the calculator opened empty and the question never came back — and
// deleted outright by another member's "No — delete it". It is somebody's namespaced data: its
// remainder is a key this app writes, while the whole tail is not one. So it is never claimable, and
// it stays where it is until a rename has a carry-over of its own.
describe('a member namespace the roster no longer names is never claimable', () => {
    const OLD = 'aoldname';   // synthetic: nobody on the roster
    const FORMER = {
        [`myb_pc_${OLD}_code`]: 'CODE-X',
        [`myb_pc_${OLD}_p55`]: JSON.stringify({ satH: 8 }),
        [`myb_pc_${OLD}_ytd_pay_2026_27`]: 'YTD-X',
        [`myb_pc_${OLD}_setup`]: '1',
    };

    test('premise: the slug is nobody on the roster', () => {
        assert.ok(!teamMembers.some(m => memberSlug(m.name) === OLD));
    });

    test('it is owned, not legacy — so nobody is asked to claim it', () => {
        // …a kind this version has never heard of among them, which no owner can be read off.
        global.localStorage = makeLocalStorage({ ...FORMER, [`myb_pc_${OLD}_newkind_1`]: 'X' });
        for (const k of Object.keys(FORMER)) assert.equal(keyOwnerSlug(k), OLD, k);
        assert.equal(hasPendingLegacyMigration('G. Miller'), false, 'a former member\'s pay data was offered to somebody else');
    });

    test('"Yes, it\'s mine" never re-keys it, and "No — delete it" never deletes it', () => {
        global.localStorage = makeLocalStorage({ ...FORMER, 'myb_pc_rate': '99' });   // genuine legacy alongside
        resolveLegacyMigration('G. Miller', 'mine');
        const moved = global.localStorage.dump();
        assert.equal(moved['myb_pc_gmiller_rate'], '99', 'premise: genuine legacy data still moves');
        for (const [k, v] of Object.entries(FORMER)) assert.equal(moved[k], v, `${k} was moved`);
        assert.ok(!Object.keys(moved).some(k => k.startsWith(`myb_pc_gmiller_${OLD}_`)), 're-keyed with the old slug left in');

        global.localStorage = makeLocalStorage({ ...FORMER, 'myb_pc_rate': '99' });
        resolveLegacyMigration('A. Paexample', 'fresh');
        const kept = global.localStorage.dump();
        assert.equal(kept['myb_pc_rate'], undefined, 'premise: genuine legacy data is still cleared');
        for (const [k, v] of Object.entries(FORMER)) assert.equal(kept[k], v, `${k} was deleted by somebody else's "No — delete it"`);
    });

    test('CONTROL: every genuine legacy key shape is still legacy', () => {
        for (const k of ['myb_pc_rate', 'myb_pc_code', 'myb_pc_p43', 'myb_pc_ytd_pay', 'myb_pc_ytd_pay_2026_27',
            'myb_pc_setup_2025_26', 'myb_pc_setup_years_migrated', 'myb_pc_hpp_est_2025_26', 'myb_pc_hpp_actual',
            'myb_pc_bp_state', 'myb_pc_bp_state_2026_27', 'myb_pc_pension_timeline', 'myb_pc_pension_optout',
            'myb_pc_sl_paid_off', 'myb_pc_pg_loan', 'myb_pc_snap_55', 'myb_pc_actuals']) {
            assert.equal(keyOwnerSlug(k), null, `${k} is unnamespaced legacy data`);
        }
    });
});

// parseSavedPeriod — the shared saved-period decoder (back-pay + HPP)

// THE RATE IS NEVER STORED, SO NOTHING BUILDS ONE (invariant 8; contracts-b-6, paycalc-3-15)
// `runMigrations` still turned a legacy single `rate` into a per-tax-year `rates` key on every
// device that had one — a key nothing has read since the rate became fixed by grade (v17.87), and one
// every backup then carried as "your settings". A stale rate in storage is the failure class
// invariant 8 exists to end; the app must not be manufacturing more of it.
describe('the retired rate keys', () => {
    test('a legacy rate is left alone: no per-year rates key is built from it', () => {
        global.localStorage = makeLocalStorage({ 'myb_pc_rate': '19.99' });
        runMigrations(deps(MEMBER));
        assert.equal(global.localStorage.getItem('myb_pc_rates'), null, 'a stale rate was copied into a new key');
    });
});

describe('parseSavedPeriod', () => {
    test('treats null / empty raw as "never saved", not an error', () => {
        assert.deepEqual(parseSavedPeriod(null),      { data: null, error: false });
        assert.deepEqual(parseSavedPeriod(undefined), { data: null, error: false });
        assert.deepEqual(parseSavedPeriod(''),        { data: null, error: false });
    });

    test('parses valid JSON into data with no error', () => {
        assert.deepEqual(parseSavedPeriod('{"sat":5,"rdw":8}'), { data: { sat: 5, rdw: 8 }, error: false });
        assert.deepEqual(parseSavedPeriod('{}'),                { data: {}, error: false });
    });

    test('flags malformed JSON as an error (never throws, never silently drops)', () => {
        assert.deepEqual(parseSavedPeriod('{bad json'),   { data: null, error: true });
        assert.deepEqual(parseSavedPeriod('not json'),    { data: null, error: true });
        assert.deepEqual(parseSavedPeriod('{"a":1,,}'),   { data: null, error: true });
    });

    test('valid JSON of the wrong SHAPE is damaged, never an empty payslip', () => {
        // `[]` read as a saved period with nothing in it, so the Pay screen showed the ordinary empty
        // state over it. A period is an object of fields; the shape check is shared with the backup's
        // damage preflight (isSavedPeriodShape, paycalc-inventory.js).
        for (const raw of ['[]', '[1,2]', '"text"', 'null', '42', 'true']) {
            assert.deepEqual(parseSavedPeriod(raw), { data: null, error: true }, `a period holding ${raw}`);
        }
    });

    test('through the real reader: a damaged period is reported, and left exactly as it is', () => {
        global.localStorage = makeLocalStorage({ myb_pc_p16: '[]', myb_pc_p17: '{"satH":8}' });
        assert.deepEqual(readSavedPeriod(16), { data: null, error: true });
        assert.deepEqual(readSavedPeriod(17), { data: { satH: 8 }, error: false });
        assert.deepEqual(readSavedPeriod(18), { data: null, error: false }, 'a period never saved is not damaged');
        assert.equal(global.localStorage.getItem('myb_pc_p16'), '[]', 'reading it rewrote or removed it');
    });

    test('a read storage REFUSED is "could not read", never a payslip with nothing saved', () => {
        // The year's fill wrote calendar hours over a payslip whose one read failed, because an unread
        // period answered exactly as an empty one (review of v27.61). Every caller refuses an `error`.
        const ls = makeLocalStorage({ myb_pc_p17: '{"satH":3}' });
        global.localStorage = { ...ls, getItem(k) { if (k === 'myb_pc_p17') throw new DOMException('busy', 'UnknownError'); return ls.getItem(k); } };
        assert.deepEqual(readSavedPeriod(17), { data: null, error: true, unread: true }, 'unread, and said to be: its entries are intact');
        assert.deepEqual(readSavedPeriod(18), { data: null, error: false }, 'a read that worked and found nothing is still nothing');
    });
});

describe('back-pay per-year migration (v17.86)', () => {
    test('moves the single bp_state blob to its award-year key, preserving the tick', () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_gmiller_bp_state': JSON.stringify({ year: '2026/27', inc: '1', oldR: '20.74', newR: '21.49' }),
            'myb_pc_cea_migrated': '1',
            'myb_pc_pension_v882_migrated': '1',
        });
        runMigrations(deps(MEMBER));
        const ls = global.localStorage;
        assert.equal(ls.getItem('myb_pc_gmiller_bp_state'), null, 'old single-blob key removed');
        const moved = JSON.parse(ls.getItem('myb_pc_gmiller_bp_state_2026_27') || 'null');
        assert.ok(moved, 'blob re-homed under the award-year key');
        assert.equal(moved.inc, '1', 'include-tick preserved');
        assert.equal(moved.newR, '21.49', 'entered rate preserved');
    });

    test('no old blob → no-op (does not throw, creates nothing)', () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_cea_migrated': '1', 'myb_pc_pension_v882_migrated': '1',
        });
        runMigrations(deps(MEMBER));
        assert.equal(global.localStorage.getItem('myb_pc_gmiller_bp_state'), null);
    });

    test('a year-key blob already present is not overwritten', () => {
        global.localStorage = makeLocalStorage({
            'myb_pc_gmiller_bp_state': JSON.stringify({ year: '2026/27', newR: '99.99' }),
            'myb_pc_gmiller_bp_state_2026_27': JSON.stringify({ year: '2026/27', newR: '21.49' }),
            'myb_pc_cea_migrated': '1', 'myb_pc_pension_v882_migrated': '1',
        });
        runMigrations(deps(MEMBER));
        const kept = JSON.parse(global.localStorage.getItem('myb_pc_gmiller_bp_state_2026_27'));
        assert.equal(kept.newR, '21.49', 'existing year-key blob preserved');
        assert.equal(global.localStorage.getItem('myb_pc_gmiller_bp_state'), null, 'old key still cleaned up');
    });

    // It was deleted outright: a restore of an old backup said "Restored", and the reload took the figures away.
    test('a blob that names no tax year, or will not read, is kept, and nothing is made of it', () => {
        for (const blob of [JSON.stringify({ newR: '21.49', inc: '1' }), JSON.stringify({ year: 'soon', newR: '21.49' }), '{not json', 'null']) {
            global.localStorage = makeLocalStorage({ 'myb_pc_gmiller_bp_state': blob, 'myb_pc_cea_migrated': '1', 'myb_pc_pension_v882_migrated': '1' });
            runMigrations(deps(MEMBER));
            const after = global.localStorage.dump();
            assert.equal(after.myb_pc_gmiller_bp_state, blob, `deleted: ${blob}`);
            assert.deepEqual(Object.keys(after).filter(k => k.startsWith('myb_pc_gmiller_bp_state_')), [], blob);
        }
    });
});

// FAULT-INJECTED STORAGE: a migration must never delete what it could not move
// Added v21.86, after an external audit REPRODUCED permanent data loss here. The mechanism is not
// exotic and it is not rare: `lsSet` swallows a storage exception on purpose (iOS private mode, a
// full quota, a locked-down browser), so a write that failed looked exactly like one that worked.
// The migration then deleted the source and wrote its completion marker, which guaranteed it would
// never be retried. Old key gone, new key absent, question closed.
//
// These cases inject that failure directly, because it cannot be reached any other way: every
// happy-path browser test and every ordinary run has working storage, so the destructive branch is
// invisible right up until somebody's tax code disappears.
//
// Two failure SHAPES, deliberately, because they are not the same bug:
//   · setItem THROWS — quota exceeded, private mode.
//   · setItem silently does nothing — the shape a read-back catches and a try/catch does not.

/** Writes to keys matching `failOn` fail in the given way. */
function makeFailingStorage(initial = {}, failOn = () => false, mode = 'throw') {
    const ls = makeLocalStorage(initial);
    ls.ctl[mode === 'throw' ? 'set' : 'silentSet'] = failOn;
    return ls;
}

describe('a migration that cannot write does not delete', () => {
    // `SK` is REBUILT when the namespace changes, and runMigrations activates the member's
    // namespace as its last step — so reading `SK.code` afterwards names a different key from the
    // one the migration wrote. The first draft of these tests did exactly that and two assertions
    // passed for the wrong reason: they checked a member-namespaced key that had never existed in
    // any run, failing or not. Capture the unnamespaced names BEFORE running.
    const legacyNames = () => {
        setPaycalcNamespace(undefined);
        return { code: SK.code, ytdPay: SK.ytdPay, ytdTax: SK.ytdTax };
    };

    for (const mode of ['throw', 'silent']) {
        test(`CEA key migration keeps the old key when the new one fails (${mode})`, () => {
            // The audit's exact reproduction: a tax code, and a write that does not land.
            const KEY = legacyNames().code;
            global.localStorage = makeFailingStorage(
                { cea_code: '1257L' }, (k) => k === KEY, mode);
            runMigrations(deps(MEMBER));

            const after = global.localStorage.dump();
            assert.equal(after.cea_code, '1257L', 'the source survives — it is the only copy');
            assert.equal(after[KEY], undefined, 'and the destination genuinely did not take it');
            assert.equal(after.myb_pc_cea_migrated, undefined,
                'so the migration is NOT recorded as done, and runs again next load');
        });

        test(`namespace migration keeps the legacy key when the member key fails (${mode})`, () => {
            const memberKey = `myb_pc_${memberSlug(MEMBER.name)}_code`;
            global.localStorage = makeFailingStorage(
                { myb_pc_code: '1257L' }, (k) => k === memberKey, mode);
            setPaycalcNamespace(undefined);

            assert.equal(hasPendingLegacyMigration(MEMBER.name), true, 'precondition: it would ask');
            resolveLegacyMigration(MEMBER.name, 'mine');

            const after = global.localStorage.dump();
            assert.equal(after.myb_pc_code, '1257L', 'the legacy value is still there');
            assert.equal(after[memberKey], undefined);
            assert.equal(after.myb_pc_ns_migrated, undefined,
                'and the one-shot guard is withheld, so the member is asked again');
        });
    }

    test('the Year to Date figures are not lost half-way', () => {
        // Two independent values sharing one migration. The tax half failing must not take the pay
        // half's source with it, and vice versa — they are deleted separately for that reason.
        // Built from the REAL legacy year, via the real key helper — a hand-written slug
        // here would pass while the production key moved somewhere else entirely.
        const L = legacyNames();
        const payKey = ytdPayKey({ label: '2025/26' });   // the legacy year, by label (LEGACY_TAX_YEAR)
        const taxKey = ytdTaxKey({ label: '2025/26' });
        global.localStorage = makeFailingStorage(
            { [L.ytdPay]: '12345.67', [L.ytdTax]: '2345.67', myb_pc_cea_migrated: '1' },
            (k) => k === taxKey);
        runMigrations(deps(MEMBER));

        const after = global.localStorage.dump();
        assert.equal(after[payKey], '12345.67', 'the half that worked moved');
        assert.equal(after[L.ytdPay], undefined, 'and its source was cleaned up');
        assert.equal(after[L.ytdTax], '2345.67', 'the half that failed kept its source');
    });

    test('with working storage every one of them still migrates', () => {
        // The other direction. A guard that is too cautious would leave a healthy device stuck on
        // legacy keys for ever, which is a slower version of the same problem.
        const KEY = legacyNames().code;
        global.localStorage = makeFailingStorage({ cea_code: '1257L', cea_grade: 'CEA' });
        runMigrations(deps(MEMBER));

        const after = global.localStorage.dump();
        assert.equal(after.cea_code, undefined, 'source removed');
        assert.equal(after[KEY], '1257L', 'destination populated');
        assert.equal(after.myb_pc_cea_migrated, '1', 'and the migration is recorded as done');
    });
    // THE PAYSLIPS THEMSELVES, and a year's figures: with the loop that moves them deleted every test passed (1 Jan 2027), and a phone not opened
    // since would have shown an empty calculator.
    test('every payslip and each tax year\'s figures are moved too, and the running totals from before years were kept apart go to 2025/26', () => {
        const moved = (/** @type {Record<string, string>} */ old) => {
            global.localStorage = makeFailingStorage(old);
            runMigrations({ ...deps(null), getPeriods: () => /** @type {any} */ ([{ num: 50 }]) });
            const after = global.localStorage.dump();
            assert.deepEqual(Object.keys(after).filter(k => k.startsWith('cea_')), [], 'left behind');
            return after;
        };
        const each = { cea_p50: '{"satH":7}', cea_ytd_pay_2025_26: '30000', cea_ytd_tax_2025_26: '4000', cea_hpp_est_2025_26: '500', cea_hpp_actual_2025_26: '480', cea_setup_2025_26: '1',
            cea_rate: '20.74', cea_rates: '{"rate":20.74}', cea_code: '1257L', cea_sl: '2', cea_pension: '154.77', cea_setup: '1', cea_grade: 'cea' };
        const after = moved(each);
        for (const [key, value] of Object.entries(each)) assert.equal(after[key.replace(/^cea_/, 'myb_pc_')], value, key);
        const totals = moved({ cea_ytd_pay: '12000', cea_ytd_tax: '1800' });
        assert.deepEqual([totals.myb_pc_ytd_pay_2025_26, totals.myb_pc_ytd_tax_2025_26], ['12000', '1800']);
        assert.equal(moved({ cea_hpp_actual: '480' }).myb_pc_hpp_actual_2025_26, '480', 'the confirmed premium from before years were kept apart');
    });
    // THE OTHER HALF: THE COPY LANDS, THE SOURCE WILL NOT GO (external audit of v26.92). Nothing is
    // lost — both copies are there. The copy is DONE, so the flag is set and names the source still
    // to go; the next load only removes it (review of v26.95 — waiting re-ran the copy).
    test('a source that will not be removed is LISTED, not retried — and the tidy never writes over a NEWER destination', () => {
        const KEY = legacyNames().code;
        const storage = makeFailingStorage({ cea_code: '1257L' });
        const realRemove = storage.removeItem;
        storage.removeItem = () => {};                    // removals silently refused
        global.localStorage = storage;
        runMigrations(deps(MEMBER));
        let after = global.localStorage.dump();
        assert.equal(after.cea_code, '1257L', 'the source is still there');
        assert.equal(after[KEY], '1257L', 'and so is the copy');
        assert.deepEqual(JSON.parse(after.myb_pc_cea_migrated), ['cea_code'],
            'so the copy is recorded as done, with the source listed for removal');

        // Between loads the member changes their code; then storage lets removals through again.
        storage.setItem(KEY, '1263L');
        storage.removeItem = realRemove;
        setPaycalcNamespace(undefined);
        runMigrations(deps(MEMBER));
        after = global.localStorage.dump();
        assert.equal(after[KEY], '1263L', 'the tidy kept the newer code — it never wrote the old one back over it');
        assert.equal(after.cea_code, undefined, 'the source is gone now');
        assert.equal(after.myb_pc_cea_migrated, '1', 'and nothing is left to tidy');
    });
});

// A SOURCE THAT WILL NOT GO, LOAD AFTER LOAD (review of v26.95)
// v26.95 made a move whose source would not be removed count as unfinished, so the one-shot flags
// waited — and both migrations then re-ran over data that had ALREADY been copied:
//   · on a shared phone, member B was asked "Is this your pay data?" about the tax code member A had
//     just claimed, and "Yes" copied it into B's namespace (invariant 3);
//   · the CEA rename copied `cea_code` back into `myb_pc_code` after the member's "No — delete it",
//     where, with the ownership question closed, nothing would ever offer or clear it again.
// The one test that reached a retry turned removal back ON before it, so neither branch was ever run
// with the refusal still in force. These keep it refused across loads, and record every write.

/** A storage no key can be removed from, until `ctl.silentDel` says otherwise. */
function makeStubbornStorage(initial = {}) {
    const ls = makeLocalStorage(initial);
    ls.ctl.silentDel = () => true;
    return ls;
}

/** One page load: a fresh module namespace, then the real migrations. */
function load(member) {
    setPaycalcNamespace(undefined);
    runMigrations(deps(member));
}

describe('a legacy source that will not be removed, load after load', () => {
    const A = MEMBER;
    const B = { name: /** @type {string} */ (teamMembers.find(m => !m.hidden && !m.managerOnly && m.name !== A.name)?.name), role: 'CEA' };
    const nsOf = (/** @type {{name:string}} */ m) => `myb_pc_${memberSlug(m.name)}_`;
    const FLAGS = { myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1' };
    const LEGACY = { myb_pc_code: '1257L', myb_pc_p43: '{"std":140}' };

    // Two starting points: a first claim, and a phone v26.95–v26.98 left with BOTH copies and no flag
    // (the copy landed, the source stayed, the flag waited) — which takes the "already there" branch.
    const SEEDS = {
        'a first claim': () => ({ ...FLAGS, ...LEGACY }),
        'a v26.95 phone holding both copies': () => ({ ...FLAGS, ...LEGACY,
            [`${nsOf(A)}code`]: '1257L', [`${nsOf(A)}p43`]: '{"std":140}' }),
    };

    for (const [label, seed] of Object.entries(SEEDS)) {
        test(`shared phone (${label}): after A claims, B is never asked and never receives A's figures; A is not re-asked`, () => {
            const ls = makeStubbornStorage(seed());
            global.localStorage = ls;
            load(A);
            assert.equal(hasPendingLegacyMigration(A.name), true, 'premise: A is asked');
            resolveLegacyMigration(A.name, 'mine');
            assert.equal(ls.getItem(`${nsOf(A)}code`), '1257L', 'premise: A has the tax code');
            assert.equal(ls.getItem('myb_pc_code'), '1257L', 'premise: the legacy source would not go');

            load(A);
            assert.equal(hasPendingLegacyMigration(A.name), false, 'A was asked again about data already claimed');
            load(B);
            assert.equal(hasPendingLegacyMigration(B.name), false, "B was asked about A's pay data");
            resolveLegacyMigration(B.name, 'mine');   // a stale prompt, or any caller that did not ask first
            load(B);
            const bKeys = Object.keys(ls.dump()).filter(k => k.startsWith(nsOf(B)));
            assert.deepEqual(bKeys, [], "A's figures reached B's namespace");
            assert.equal(ls.getItem(`${nsOf(A)}code`), '1257L', "A's own copy is untouched");
        });

        test(`CEA rename (${label === 'a first claim' ? 'a first copy' : 'a v26.95 phone holding both copies'}) then "No — delete it": the deleted figure never comes back`, () => {
            const initial = label === 'a first claim'
                ? { cea_code: '1257L' }
                : { cea_code: '1257L', myb_pc_code: '1257L' };   // copied by v26.95, flag withheld
            const ls = makeStubbornStorage(initial);
            ls.ctl.silentDel = k => k.startsWith('cea_');           // only the CEA source is stuck
            global.localStorage = ls;
            load(A);
            assert.equal(hasPendingLegacyMigration(A.name), true, 'premise: the renamed code is offered');
            resolveLegacyMigration(A.name, 'fresh');
            assert.equal(ls.getItem('myb_pc_code'), null, 'premise: "No — delete it" deleted it');

            for (let i = 0; i < 3; i++) {
                const wrote = ls.writes.length;
                load(A);
                assert.equal(ls.getItem('myb_pc_code'), null, `load ${i + 2}: the deleted tax code was copied back`);
                assert.equal(ls.writes.length, wrote, `load ${i + 2}: a tidy that removed nothing still rewrote storage`);
                assert.equal(hasPendingLegacyMigration(A.name), false);
            }
            assert.ok(!ls.writes.slice(ls.writes.indexOf('myb_pc_ns_migrated')).includes('myb_pc_code'),
                'nothing wrote the tax code after the answer');
            assert.equal(ls.getItem('cea_code'), '1257L', 'premise: the source is still refused');
        });
    }

    for (const [label, initial] of Object.entries({
        'a first copy': { cea_code: '1257L', myb_pc_p43: '{"std":140}' },
        // v26.95 already copied both, so each takes the "already there" branch
        'a v26.95 phone holding both copies': { cea_code: '1257L', myb_pc_code: '1257L',
            myb_pc_p43: '{"std":140}', [`${nsOf(A)}p43`]: '{"std":140}' },
    })) test(`removal starts working (${label}): the leftovers go, and nothing is copied a second time`, () => {
        const ls = makeStubbornStorage(initial);
        global.localStorage = ls;
        load(A);
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`${nsOf(A)}code`), '1257L', 'premise: the code reached A');
        assert.equal(ls.getItem(`${nsOf(A)}p43`), '{"std":140}', 'premise: the payslip reached A');
        ls.setItem(`${nsOf(A)}code`, '1263L');               // A corrects the code before the next load

        const before = ls.writes.length;
        ls.ctl.silentDel = () => false;                         // storage behaves again
        load(A);
        const after = ls.dump();
        for (const k of ['cea_code', 'myb_pc_code', 'myb_pc_p43']) assert.equal(after[k], undefined, `${k} was not tidied`);
        assert.equal(after[`${nsOf(A)}code`], '1263L', "A's newer code was overwritten");
        assert.equal(after.myb_pc_cea_migrated, '1');
        assert.equal(after.myb_pc_ns_migrated, '1');
        assert.deepEqual(ls.writes.slice(before).sort(), ['myb_pc_cea_migrated', 'myb_pc_ns_migrated'],
            'the tidy wrote something other than its own flags');

        const settled = ls.writes.length;
        load(A);
        assert.deepEqual(ls.writes.slice(settled), [], 'a settled device still writes on every load');
        assert.equal(hasPendingLegacyMigration(B.name), false);
    });

    test('"No — delete it" over legacy keys that will not go: nobody is asked again, and a later load clears them', () => {
        const ls = makeStubbornStorage({ ...FLAGS, ...LEGACY });
        global.localStorage = ls;
        load(A);
        resolveLegacyMigration(A.name, 'fresh');
        assert.equal(ls.getItem('myb_pc_code'), '1257L', 'premise: the delete was refused');
        load(B);
        assert.equal(hasPendingLegacyMigration(B.name), false, 'B was offered data A said to delete');

        ls.ctl.silentDel = () => false;
        load(B);
        assert.equal(ls.getItem('myb_pc_code'), null, 'the refused delete was never tried again');
        assert.equal(ls.getItem('myb_pc_p43'), null);
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    test('a COPY that fails still withholds the flag and loses nothing — even beside a source that will not go', () => {
        const ls = makeStubbornStorage({ ...FLAGS, ...LEGACY });
        ls.ctl.set = k => k === `${nsOf(A)}code`;        // quota: the tax code cannot be written
        global.localStorage = ls;
        load(A);
        resolveLegacyMigration(A.name, 'mine');
        let after = ls.dump();
        assert.equal(after.myb_pc_ns_migrated, undefined, 'the question was closed over a value that never arrived');
        assert.equal(after.myb_pc_code, '1257L', 'the tax code was lost');
        assert.equal(after.myb_pc_p43, '{"std":140}', 'the payslip that DID copy kept its source too');
        // A answered: A is not asked again — the copy is carried forward on A's next load instead.
        assert.equal(hasPendingLegacyMigration(A.name), false, 'A was asked a question A had already answered');
        ls.ctl.set = () => false;
        ls.ctl.silentDel = () => false;
        load(A);
        assert.equal(ls.getItem(`${nsOf(A)}code`), '1257L', "A's next load finishes the copy");
        assert.equal(ls.getItem('myb_pc_code'), null, 'and removes the source');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1', 'and only then closes the question');

        // CEA: one copy fails, another lands beside a source that will not go — still deferred.
        const cea = makeStubbornStorage({ cea_code: '1257L', cea_grade: 'cea' });
        cea.ctl.set = k => k === 'myb_pc_code';
        global.localStorage = cea;
        load(A);
        after = cea.dump();
        assert.equal(after.myb_pc_cea_migrated, undefined, 'the CEA rename was recorded as done with a value missing');
        assert.equal(after.cea_code, '1257L', 'the tax code was lost');
        cea.ctl.set = () => false;
        load(A);
        assert.equal(cea.getItem('myb_pc_code'), '1257L', 'the retry copies what did not land');
        assert.ok(cea.getItem('myb_pc_cea_migrated'), 'and only then is it recorded');
    });

    test('a tidy removes only what it listed, and only while it is still a legacy source', () => {
        const ls = makeStubbornStorage({
            myb_pc_cea_migrated: JSON.stringify(['cea_code', `${nsOf(A)}code`]),
            myb_pc_ns_migrated:  JSON.stringify(['myb_pc_p43', `${nsOf(B)}code`, 'myb_pc_cea_migrated']),
            cea_code: 'x', myb_pc_p43: 'y', myb_pc_p44: 'later',
            [`${nsOf(A)}code`]: 'A', [`${nsOf(B)}code`]: 'B', myb_pc_pension_v882_migrated: '1',
        });
        ls.ctl.silentDel = () => false;
        global.localStorage = ls;
        load(A);
        const after = ls.dump();
        assert.equal(after.cea_code, undefined);
        assert.equal(after.myb_pc_p43, undefined);
        assert.equal(after.myb_pc_p44, 'later', 'a legacy key nobody listed was swept up');
        assert.equal(after[`${nsOf(A)}code`], 'A', "a member's own key was deleted from a list");
        assert.equal(after[`${nsOf(B)}code`], 'B', "another member's key was deleted from a list");
        assert.equal(after.myb_pc_cea_migrated, '1');
        assert.equal(after.myb_pc_ns_migrated, '1');
    });
});

// A "MINE" THAT DOES NOT FINISH STAYS THE CLAIMANT'S (invariant 3)
// Member A answered "mine"; one copy landed beside a source that would not go, another copy failed.
// The withheld flag then read exactly like an unanswered question: once storage recovered, member B
// was asked, and B's "mine" copied A's tax code and loan setting into B's namespace. The claim is
// now recorded first — who answered, and what is left — and these drive every step of that story.
//
// And a READ that failed is not an ABSENT value: one transient failure deleted the only copy,
// overwrote a newer value with an older one, or closed the question over keys nothing enumerated.

/** A predicate that answers true the first time `pred` does, and never again. */
const once = (/** @type {(...a: any[]) => boolean} */ pred) => {
    let fired = false;
    return (/** @type {any[]} */ ...a) => (!fired && pred(...a) ? (fired = true) : false);
};

describe('a "mine" that does not finish stays the claimant\'s', () => {
    const A = MEMBER;
    const B = { name: /** @type {string} */ (teamMembers.find(m => !m.hidden && !m.managerOnly && m.name !== A.name)?.name), role: 'CEA' };
    const nsOf = (/** @type {{name:string}} */ m) => `myb_pc_${memberSlug(m.name)}_`;
    const FLAGS = { myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1' };
    const bKeys = (/** @type {any} */ ls) => Object.keys(ls.dump()).filter(k => k.startsWith(nsOf(B)));

    test('the claim record is a device key, never somebody\'s pay data', () => {
        assert.ok(DEVICE_KEYS.has('myb_pc_ns_claim'));
    });

    test('A → a partial failure → B → A: B is never asked and never receives A\'s figures; A finishes without being asked', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_code: 'A-code', myb_pc_sl: 'A-loan' });
        global.localStorage = ls;
        load(A);
        assert.equal(hasPendingLegacyMigration(A.name), true, 'premise: A is asked');

        // The copy of the loan setting throws; the tax code copies but its source will not go.
        ls.ctl.set = k => k === `${nsOf(A)}sl`;
        ls.ctl.del = k => k === 'myb_pc_code';
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code', 'premise: the tax code reached A');
        assert.equal(ls.getItem(`${nsOf(A)}sl`), null, 'premise: the loan setting did not');
        assert.equal(ls.getItem('myb_pc_sl'), 'A-loan', 'the loan setting was lost');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), null, 'the question was closed over a value that never arrived');
        assert.equal(JSON.parse(/** @type {string} */ (ls.getItem('myb_pc_ns_claim'))).by, memberSlug(A.name), 'the claim names A');
        assert.equal(hasPendingLegacyMigration(A.name), false, 'A was asked again after answering');
        assert.equal(hasPendingLegacyMigration(B.name), false, "B was asked about A's pay data");

        // Storage recovers. B signs in on the same phone.
        ls.ctl.set = () => false;
        ls.ctl.del = () => false;
        const before = ls.dump();
        load(B);
        assert.deepEqual(ls.dump(), before, "B's load carried A's claim forward — only A's own load may");
        assert.equal(hasPendingLegacyMigration(B.name), false, "B was asked about A's pay data once storage recovered");
        resolveLegacyMigration(B.name, 'mine');   // a stale prompt, or any caller that did not ask first
        assert.deepEqual(ls.dump(), before, "B's \"mine\" changed storage during A's claim");
        resolveLegacyMigration(B.name, 'fresh');
        assert.deepEqual(ls.dump(), before, "B's \"No — delete it\" changed storage during A's claim");
        load(B);
        assert.deepEqual(bKeys(ls), [], "A's figures reached B's namespace");
        assert.deepEqual(ls.dump(), before, "B's load carried A's claim forward");

        // A signs in again: the copy finishes, without a question.
        load(A);
        assert.equal(hasPendingLegacyMigration(A.name), false, 'A was asked again');
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code');
        assert.equal(ls.getItem(`${nsOf(A)}sl`), 'A-loan', "A's next load did not finish the copy");
        assert.equal(ls.getItem('myb_pc_code'), null);
        assert.equal(ls.getItem('myb_pc_sl'), null);
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1', 'and the question is closed');
        assert.equal(ls.getItem('myb_pc_ns_claim'), null, 'and the claim is cleared');

        load(B);
        assert.equal(hasPendingLegacyMigration(B.name), false);
        assert.deepEqual(bKeys(ls), [], "A's figures reached B's namespace after all");
    });

    test('a legacy key made AFTER the answer (the Year to Date re-home) joins the claim, never left behind', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_code: 'A-code' });
        global.localStorage = ls;
        load(A);
        ls.ctl.set = k => k === `${nsOf(A)}code`;              // the copy fails: the claim stands
        resolveLegacyMigration(A.name, 'mine');
        assert.deepEqual(JSON.parse(/** @type {string} */ (ls.getItem('myb_pc_ns_claim'))).keys, ['myb_pc_code'], 'premise: the claim lists one key');
        ls.ctl.set = () => false;
        ls.setItem('myb_pc_ytd_pay_2025_26', '12345');          // what a later load's re-home writes, unnamespaced
        load(A);
        assert.equal(ls.getItem(`${nsOf(A)}ytd_pay_2025_26`), '12345', "the re-homed figure did not reach A's namespace");
        assert.equal(ls.getItem('myb_pc_ytd_pay_2025_26'), null, 'and it was left unnamespaced');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    test('the claim outlives a closing flag that did not land, so B is still never asked', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_code: 'A-code' });
        global.localStorage = ls;
        load(A);
        ls.ctl.silentSet = k => k === 'myb_pc_ns_migrated';   // the copy works; the answer will not stay
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code', 'premise: the copy landed');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), null, 'premise: the flag did not');
        assert.notEqual(ls.getItem('myb_pc_ns_claim'), null, 'the claim went before the flag held');
        load(B);
        assert.equal(hasPendingLegacyMigration(B.name), false);
        ls.ctl.silentSet = () => false;
        load(A);
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
        assert.equal(ls.getItem('myb_pc_ns_claim'), null);
    });

    for (const [label, arm] of Object.entries({
        'the write throws':     (/** @type {any} */ ls) => { ls.ctl.set = (/** @type {string} */ k) => k === 'myb_pc_ns_claim'; },
        'the write is dropped': (/** @type {any} */ ls) => { ls.ctl.silentSet = (/** @type {string} */ k) => k === 'myb_pc_ns_claim'; },
        'the read-back fails':  (/** @type {any} */ ls) => { ls.ctl.get = once((/** @type {string} */ k, /** @type {boolean} */ present) => k === 'myb_pc_ns_claim' && present); },
    })) test(`a claim that cannot be recorded (${label}) changes nothing, and A is asked again`, () => {
        const seed = { ...FLAGS, myb_pc_code: 'A-code', myb_pc_sl: 'A-loan' };
        const ls = makeLocalStorage(seed);
        global.localStorage = ls;
        load(A);
        arm(ls);
        resolveLegacyMigration(A.name, 'mine');
        assert.deepEqual(ls.dump(), seed, 'something changed without a claim on record');
        ls.ctl.set = ls.ctl.silentSet = ls.ctl.get = () => false;
        assert.equal(hasPendingLegacyMigration(A.name), true, 'the question was closed, or claimed, without a record');
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code', 'with storage working the answer goes through');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    test('a claim record that cannot be READ asks nobody and moves nothing; once it can be read, A finishes', () => {
        const seed = { ...FLAGS, myb_pc_code: 'A-code', myb_pc_ns_claim: JSON.stringify({ by: memberSlug(A.name), keys: ['myb_pc_code'] }) };
        const ls = makeLocalStorage(seed);
        ls.ctl.get = k => k === 'myb_pc_ns_claim';
        global.localStorage = ls;
        load(B);
        assert.equal(hasPendingLegacyMigration(B.name), false, 'an unreadable claim was taken for no claim');
        resolveLegacyMigration(B.name, 'mine');
        load(A);
        assert.deepEqual(ls.dump(), seed, 'something moved while the claim could not be read');
        ls.ctl.get = () => false;
        load(A);
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    test('a claim record that will not parse blocks everybody and resumes for nobody', () => {
        const seed = { ...FLAGS, myb_pc_code: 'A-code', myb_pc_ns_claim: '{not json' };
        const ls = makeLocalStorage(seed);
        global.localStorage = ls;
        for (const m of [A, B]) {
            load(m);
            assert.equal(hasPendingLegacyMigration(m.name), false, `${m === A ? 'A' : 'B'} was asked over a damaged claim`);
            resolveLegacyMigration(m.name, 'mine');
        }
        assert.deepEqual(ls.dump(), seed);
    });

    test('a claim left beside a closed question is tidied away, and copies nothing', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_ns_migrated: '1', myb_pc_code: 'later',
            myb_pc_ns_claim: JSON.stringify({ by: memberSlug(A.name), keys: ['myb_pc_code'] }) });
        global.localStorage = ls;
        load(A);
        assert.equal(ls.getItem('myb_pc_ns_claim'), null);
        assert.equal(ls.getItem(`${nsOf(A)}code`), null, 'a stale claim copied data into A');
        assert.equal(ls.getItem('myb_pc_code'), 'later');
    });

    // an unreadable value is not an absent one
    test('a source read that fails once: the only copy is kept, and the question is not closed', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_code: '1257L' });
        global.localStorage = ls;
        load(A);
        ls.ctl.get = once(k => k === 'myb_pc_code');
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem('myb_pc_code'), '1257L', 'one failed read deleted the only copy');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), null, 'and recorded the migration finished');
        load(A);
        assert.equal(ls.getItem(`${nsOf(A)}code`), '1257L', "A's next load finishes it");
        assert.equal(ls.getItem('myb_pc_code'), null);
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    test('a destination read that fails once: the member\'s newer value is never overwritten', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_code: 'OLD', [`${nsOf(A)}code`]: 'NEWER' });
        global.localStorage = ls;
        load(A);
        ls.ctl.get = once(k => k === `${nsOf(A)}code`);
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'NEWER', 'the older legacy value overwrote the newer one');
        assert.equal(ls.getItem('myb_pc_code'), 'OLD', 'both are left as they were');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), null);
        load(A);
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'NEWER');
        assert.equal(ls.getItem('myb_pc_code'), null);
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    for (const choice of /** @type {const} */ (['mine', 'fresh'])) {
        test(`an enumeration that fails ("${choice}"): nothing changes and the question stays open`, () => {
            const seed = { ...FLAGS, myb_pc_code: '1257L' };
            const ls = makeLocalStorage(seed);
            global.localStorage = ls;
            load(A);
            ls.ctl.enumerate = once(() => true);
            resolveLegacyMigration(A.name, choice);
            assert.deepEqual(ls.dump(), seed, 'the question was closed over keys nothing listed');
            assert.equal(hasPendingLegacyMigration(A.name), true);
        });
    }

    test('an answered question that cannot be read is not reopened for anybody', () => {
        const seed = { ...FLAGS, myb_pc_ns_migrated: JSON.stringify(['myb_pc_code']), myb_pc_code: 'A-code', [`${nsOf(A)}code`]: 'A-code' };
        const ls = makeLocalStorage(seed);
        ls.ctl.get = k => k === 'myb_pc_ns_migrated';
        global.localStorage = ls;
        load(B);
        assert.equal(hasPendingLegacyMigration(B.name), false, 'an unreadable answer was taken for no answer');
        resolveLegacyMigration(B.name, 'mine');
        assert.deepEqual(bKeys(ls), [], "A's leftover reached B");
    });
});

describe('the other migrations: a read that fails decides nothing', () => {
    const legacy = () => { setPaycalcNamespace(undefined); return { code: SK.code, ytdPay: SK.ytdPay, ytdTax: SK.ytdTax }; };

    test('CEA rename: an unreadable source or destination waits — nothing lost, nothing overwritten', () => {
        const L = legacy();
        let ls = makeLocalStorage({ cea_code: '1257L' });
        ls.ctl.get = once(k => k === 'cea_code');
        global.localStorage = ls;
        load(MEMBER);
        assert.equal(ls.getItem('cea_code'), '1257L');
        assert.equal(ls.getItem('myb_pc_cea_migrated'), null, 'the rename closed over a value it never read');

        ls = makeLocalStorage({ cea_code: 'OLD', [L.code]: 'NEWER' });
        ls.ctl.get = once(k => k === L.code);
        global.localStorage = ls;
        load(MEMBER);
        assert.equal(ls.getItem(L.code), 'NEWER', 'the older CEA value overwrote the newer one');
        assert.equal(ls.getItem('myb_pc_cea_migrated'), null);
        load(MEMBER);
        assert.equal(ls.getItem(L.code), 'NEWER');
        assert.equal(ls.getItem('cea_code'), null);
        assert.equal(ls.getItem('myb_pc_cea_migrated'), '1');
    });

    test('Year to Date and the premium: an unreadable per-year key is never written over', () => {
        const L = legacy();
        const payKey = ytdPayKey({ label: '2025/26' });
        const hppKey = hppActualKey({ label: '2025/26' });
        const ls = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1',
            [L.ytdPay]: '100.00', [payKey]: '9999.00', cea_hpp_actual: '12.00', [hppKey]: '345.00' });
        ls.ctl.get = (k) => k === payKey || k === hppKey;
        global.localStorage = ls;
        load(MEMBER);
        ls.ctl.get = () => false;
        assert.equal(ls.getItem(payKey), '9999.00', 'an older Year to Date figure overwrote the newer one');
        assert.equal(ls.getItem(L.ytdPay), '100.00', 'and its source was removed');
        assert.equal(ls.getItem(hppKey), '345.00', 'an older premium overwrote the newer one');
        assert.equal(ls.getItem('cea_hpp_actual'), '12.00');

        ls.ctl.get = once(k => k === L.ytdPay);
        load(MEMBER);
        assert.equal(ls.getItem(L.ytdPay), '100.00', 'an unreadable source was acted on');
        load(MEMBER);
        assert.equal(ls.getItem(L.ytdPay), null, 'with reads working the source goes');
        assert.equal(ls.getItem(payKey), '9999.00');
        assert.equal(ls.getItem(hppKey), '345.00');
    });

    test('Year to Date: one figure unreadable beside the other is never taken for an absent one', () => {
        // With Tax Paid present the migration runs, and an unreadable Taxable Pay read as absent wrote
        // '' into its per-year key and removed the legacy figure — the only copy.
        const L = legacy();
        const payKey = ytdPayKey({ label: '2025/26' });
        const taxKey = ytdTaxKey({ label: '2025/26' });
        const ls = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1',
            [L.ytdPay]: '12345.67', [L.ytdTax]: '2345.67' });
        ls.ctl.get = once(k => k === L.ytdPay);
        global.localStorage = ls;
        load(MEMBER);
        assert.equal(ls.getItem(L.ytdPay), '12345.67', 'the only copy of Taxable Pay was removed');
        assert.equal(ls.getItem(payKey), null, 'an empty figure was written in its place');
        load(MEMBER);
        assert.equal(ls.getItem(payKey), '12345.67');
        assert.equal(ls.getItem(taxKey), '2345.67');
        assert.equal(ls.getItem(L.ytdPay), null);
    });

    test('pension patch: a payslip that could not be read keeps the marker waiting', () => {
        const P = { num: 60, payday: new Date(2026, 5, 5), start: new Date(2026, 4, 1), cutoff: new Date(2026, 4, 28) };
        const ls = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_ns_migrated: '1', myb_pc_p60: '{"pension":154.77}' });
        ls.ctl.get = once(k => k === 'myb_pc_p60');
        global.localStorage = ls;
        const d = { getPeriods: () => [P], getLoggedMember: () => null, getPensionDefault: () => 147.36 };
        setPaycalcNamespace(undefined); runMigrations(d);
        assert.equal(ls.getItem('myb_pc_pension_v882_migrated'), null, 'the marker was stamped over a payslip never read');
        setPaycalcNamespace(undefined); runMigrations(d);
        assert.equal(JSON.parse(/** @type {string} */ (ls.getItem('myb_pc_p60'))).pension, 147.36);
        assert.equal(ls.getItem('myb_pc_pension_v882_migrated'), '1');
    });

    test('back pay: an unreadable year key is never written over by the old blob', () => {
        const ns = `myb_pc_${memberSlug(MEMBER.name)}_`;
        const old = JSON.stringify({ year: '2026/27', newR: 'OLD' });
        const ls = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1', myb_pc_ns_migrated: '1',
            [`${ns}bp_state`]: old, [`${ns}bp_state_2026_27`]: JSON.stringify({ year: '2026/27', newR: 'NEWER' }) });
        ls.ctl.get = once(k => k === `${ns}bp_state_2026_27`);
        global.localStorage = ls;
        load(MEMBER);
        assert.equal(JSON.parse(/** @type {string} */ (ls.getItem(`${ns}bp_state_2026_27`))).newR, 'NEWER');
        assert.equal(ls.getItem(`${ns}bp_state`), old, 'the old blob was dropped without its year key being read');
        load(MEMBER);
        assert.equal(JSON.parse(/** @type {string} */ (ls.getItem(`${ns}bp_state_2026_27`))).newR, 'NEWER');
        assert.equal(ls.getItem(`${ns}bp_state`), null);
    });
});

// THE PAYSLIP ACTUALS IMPORT: success is what storage reads back
describe('payslip actuals — saved and cleared only when storage confirms it', () => {
    const MAP = { '2025-04-11': { gross: 1, tax: 2, ni: 3, net: 4 } };
    test('a write that reads back is a save; a clear that reads back empty is a clear', () => {
        const ls = makeLocalStorage();
        global.localStorage = ls;
        assert.equal(writePayslipActuals(MAP), true);
        assert.deepEqual(readPayslipActuals(), MAP);
        ls.ctl.del = () => true;
        assert.equal(clearPayslipActuals(), false, 'a refused removal was reported as cleared');
        assert.deepEqual(readPayslipActuals(), MAP);
        ls.ctl.del = () => false;
        assert.equal(clearPayslipActuals(), true);
        assert.deepEqual(readPayslipActuals(), {});
        // Stored text that parses to no map is {} too: calculate() indexes the answer, and null[payday] threw.
        for (const raw of ['null', '5']) { ls.setItem(`${pcPrefix()}actuals`, raw); assert.deepEqual(readPayslipActuals(), {}, raw); }
    });
});

// STORAGE AUDIT, 16 DEC 2026 — the Year to Date re-home and the claim's own guards
const { validateBackup, rekeyEntries, applyRestore } = await import('../paycalc-transfer.js');
const { lsGetChecked } = await import('../ls.js');

describe('a backup from before per-member keys brings its Year to Date figures to the card (storage audit B1)', () => {
    const LEGACY_YEAR = { label: '2025/26' };
    /** Restore a legacy (ownerless) backup the way the transfer card does, then reload: the real path. */
    function restoreLegacy(data, existing = {}) {
        global.localStorage = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1',
            myb_pc_ns_migrated: '1', ...existing });
        const res = validateBackup(JSON.stringify({ format: 'myb-paycalc-backup', version: 1, data }),
            { currentSlug: memberSlug(MEMBER.name) });
        assert.equal(res.ok, true, 'premise: an ownerless backup is accepted (after its confirm)');
        assert.equal(res.unnamespaced, true);
        const out = applyRestore({ read: lsGetChecked,
            set: (k, v) => global.localStorage.setItem(k, v), del: k => global.localStorage.removeItem(k),
            existing: Object.keys(existing), entries: rekeyEntries(res.blob.data, res.srcSlug, memberSlug(MEMBER.name)) });
        assert.equal(out.ok, true, 'premise: the restore landed');
        load(MEMBER);
    }

    test('Taxable Pay and Tax Paid reach the per-year keys the Year to Date card reads', () => {
        restoreLegacy({ myb_pc_ytd_pay: '12000.00', myb_pc_ytd_tax: '1500.00', myb_pc_code: '1257L' });
        assert.equal(pcPrefix(), `myb_pc_${memberSlug(MEMBER.name)}_`, 'premise: the namespace is the member\'s');
        assert.equal(global.localStorage.getItem(ytdPayKey(LEGACY_YEAR)), '12000.00', 'Taxable Pay was stranded');
        assert.equal(global.localStorage.getItem(ytdTaxKey(LEGACY_YEAR)), '1500.00', 'Tax Paid was stranded');
        assert.equal(global.localStorage.getItem(SK.ytdPay), null, 'the member-level key was left behind');
        assert.equal(global.localStorage.getItem(SK.ytdTax), null);
    });

    test('it never writes over a per-year figure already there, and a lone figure makes no empty partner', () => {
        const me = `myb_pc_${memberSlug(MEMBER.name)}_`;
        global.localStorage = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1',
            myb_pc_ns_migrated: '1', [`${me}ytd_pay`]: '100.00', [`${me}ytd_pay_2025_26`]: '9999.00' });
        load(MEMBER);
        assert.equal(global.localStorage.getItem(`${me}ytd_pay_2025_26`), '9999.00', 'an older figure overwrote a newer one');
        assert.equal(global.localStorage.getItem(`${me}ytd_pay`), null, 'the older source stays once the year key holds one');
        assert.equal(global.localStorage.getItem(`${me}ytd_tax_2025_26`), null, 'an empty Tax Paid was made from nothing');
        const before = JSON.stringify(global.localStorage.dump());
        load(MEMBER);
        assert.equal(JSON.stringify(global.localStorage.dump()), before, 'a second load changed something');
    });

    test('unnamespaced: a lone legacy figure makes no empty partner either (storage audit D3)', () => {
        global.localStorage = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1',
            myb_pc_ytd_pay: '100.00' });
        load(null);
        assert.equal(global.localStorage.getItem('myb_pc_ytd_pay_2025_26'), '100.00');
        assert.equal(global.localStorage.getItem('myb_pc_ytd_tax_2025_26'), null, 'a phantom legacy key was written');
    });
});

describe('"No — delete it" keeps its promise when a delete fails (storage audit B2)', () => {
    const A = MEMBER;
    const FLAGS = { myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1' };

    test('a listed Year to Date figure is never copied to a new name — while removal is refused, and after', () => {
        const ls = makeStubbornStorage({ ...FLAGS, myb_pc_ytd_pay: '9999.99' });
        ls.ctl.silentDel = k => k === 'myb_pc_ytd_pay';
        global.localStorage = ls;
        setPaycalcNamespace(undefined);
        resolveLegacyMigration(A.name, 'fresh');
        assert.deepEqual(JSON.parse(/** @type {string} */ (ls.getItem('myb_pc_ns_migrated'))), ['myb_pc_ytd_pay'],
            'premise: the refused delete is listed for a later load');

        load(A);                                   // still refused
        assert.equal(ls.getItem('myb_pc_ytd_pay_2025_26'), null, 'the discarded figure was copied to a per-year key');
        assert.equal(ls.getItem(`myb_pc_${memberSlug(A.name)}_ytd_pay_2025_26`), null);
        assert.equal(hasPendingLegacyMigration(A.name), false);

        ls.ctl.silentDel = () => false;               // storage behaves again
        load(A);
        assert.equal(ls.getItem('myb_pc_ytd_pay'), null, 'the listed figure was not removed');
        assert.equal(ls.getItem('myb_pc_ytd_pay_2025_26'), null, 'the discarded figure survived under a new name');
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
    });

    test('an answered question that cannot be read moves no Year to Date figure this load', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_ns_migrated: JSON.stringify(['myb_pc_ytd_pay']), myb_pc_ytd_pay: '9999.99' });
        ls.ctl.get = once(k => k === 'myb_pc_ns_migrated');
        global.localStorage = ls;
        load(A);
        assert.equal(ls.getItem('myb_pc_ytd_pay_2025_26'), null, 'an unread list was taken for an empty one');
        load(A);
        assert.equal(ls.getItem('myb_pc_ytd_pay'), null, 'with the list readable the leftover goes');
        assert.equal(ls.getItem('myb_pc_ytd_pay_2025_26'), null);
    });
});

describe('the question answered while a first-name (`cea_`) figure is still waiting to be renamed', () => {
    const A = MEMBER;
    /** Nearly full: one figure will not copy to its new name on this load, and the rest do. */
    const waiting = () => {
        const ls = makeLocalStorage({ cea_code: '1257L', cea_rate: '20.74' });
        ls.ctl.set = k => k === 'myb_pc_rate';
        global.localStorage = ls;
        load(A);
        assert.equal(ls.getItem('cea_rate'), '20.74', 'premise: the rename did not finish');
        assert.equal(hasPendingLegacyMigration(A.name), true, 'premise: the member is asked');
        return ls;
    };
    const unowned = (/** @type {any} */ ls) => Object.keys(ls.dump()).filter(k => /^cea_|^myb_pc_(code|rate)$/.test(k));

    test('"mine": it reaches the member once there is room, and is not left under a name nobody owns', () => {
        const ls = waiting();
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`myb_pc_${memberSlug(A.name)}_code`), '1257L', 'what was renamed moves at once');
        ls.ctl.set = () => false;
        load(A);
        assert.equal(ls.getItem(`myb_pc_${memberSlug(A.name)}_rate`), '20.74', 'the figure was stranded');
        assert.deepEqual(unowned(ls), []);
        assert.equal(ls.getItem('myb_pc_ns_migrated'), '1');
        assert.equal(ls.getItem('myb_pc_ns_claim'), null, 'nothing is waiting, so the claim closes');
    });

    test('"No — delete it" deletes that too, at once or when the delete works', () => {
        for (const refused of [false, true]) {
            const ls = waiting();
            ls.ctl.set = () => false;
            ls.ctl.del = k => refused && k === 'cea_rate';
            resolveLegacyMigration(A.name, 'fresh');
            assert.equal(ls.getItem('cea_rate'), refused ? '20.74' : null);
            ls.setItem('myb_pc_cea_migrated', '1');   // the rename is done with: only the answer's own list can remove it
            ls.ctl.del = () => false;
            load(A);
            assert.deepEqual(unowned(ls), [], 'a figure the member said to delete is still on the device');
        }
    });
});

describe('a claim moves only what is legacy, and keeps its list short (storage audit T6, T7)', () => {
    const A = MEMBER;
    const B = { name: /** @type {string} */ (teamMembers.find(m => !m.hidden && !m.managerOnly && m.name !== A.name)?.name), role: 'CEA' };
    const nsOf = (/** @type {{name:string}} */ m) => `myb_pc_${memberSlug(m.name)}_`;
    const FLAGS = { myb_pc_cea_migrated: '1', myb_pc_pension_v882_migrated: '1' };

    test('a claim record naming a device flag or another member\'s key moves neither', () => {
        const claim = { by: memberSlug(A.name), keys: ['myb_pc_code', 'myb_pc_ytd_notice_2_shown', `${nsOf(B)}code`] };
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_ns_claim: JSON.stringify(claim), myb_pc_code: 'A-code',
            myb_pc_ytd_notice_2_shown: '1', [`${nsOf(B)}code`]: 'B-code' });
        global.localStorage = ls;
        load(A);
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code', 'premise: the legacy key moved');
        assert.equal(ls.getItem('myb_pc_ytd_notice_2_shown'), '1', 'a device flag was moved into a member\'s namespace');
        assert.equal(ls.getItem(`${nsOf(A)}ytd_notice_2_shown`), null);
        assert.equal(ls.getItem(`${nsOf(B)}code`), 'B-code', 'another member\'s tax code was moved');
        assert.equal(ls.getItem(`${nsOf(A)}${nsOf(B).slice('myb_pc_'.length)}code`), null);
    });

    test('a part-finished claim is rewritten to list only what is still to move', () => {
        const ls = makeLocalStorage({ ...FLAGS, myb_pc_code: 'A-code', myb_pc_sl: 'A-loan' });
        global.localStorage = ls;
        load(A);
        ls.ctl.set = k => k === `${nsOf(A)}sl`;                // the loan setting cannot be written
        resolveLegacyMigration(A.name, 'mine');
        assert.equal(ls.getItem(`${nsOf(A)}code`), 'A-code', 'premise: the tax code moved');
        assert.deepEqual(JSON.parse(/** @type {string} */ (ls.getItem('myb_pc_ns_claim'))).keys, ['myb_pc_sl'],
            'the claim still lists a key that has finished');
    });
});

describe('the v8.82 pension patch: a payslip that will not parse keeps the marker waiting (storage audit T8)', () => {
    test('an unparseable payslip is not "done", and the readable ones are still corrected', () => {
        const P = (num) => ({ num, payday: new Date(2026, 5, 5), start: new Date(2026, 4, 1), cutoff: new Date(2026, 4, 28) });
        global.localStorage = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_ns_migrated: '1',
            myb_pc_p60: '{not json', myb_pc_p61: '{"pension":154.77}' });
        const d = { getPeriods: () => [P(60), P(61)], getLoggedMember: () => null, getPensionDefault: () => 147.36 };
        setPaycalcNamespace(undefined); runMigrations(d);
        assert.equal(JSON.parse(/** @type {string} */ (global.localStorage.getItem('myb_pc_p61'))).pension, 147.36, 'premise: the readable payslip is corrected');
        assert.equal(global.localStorage.getItem('myb_pc_pension_v882_migrated'), null, 'the marker was stamped over a payslip it could not read');
        assert.equal(global.localStorage.getItem('myb_pc_p60'), '{not json', 'the damaged payslip was rewritten');
        // A stored `null` holds no figure to correct, so it is no reason to scan every payslip again on every load.
        global.localStorage = makeLocalStorage({ myb_pc_cea_migrated: '1', myb_pc_ns_migrated: '1', myb_pc_p60: 'null', myb_pc_p61: '{"pension":154.77}' });
        setPaycalcNamespace(undefined); runMigrations(d);
        assert.equal(global.localStorage.getItem('myb_pc_pension_v882_migrated'), '1');
    });
});

// WHICH PAYSLIPS, AND WHICH FIGURES, THE v8.82 PENSION PATCH REWRITES (test audit, 22 Dec 2026)
// The two tests of this patch above are about its MARKER, and both store £154.77 on a payslip paid 5 June
// 2026 — the one case every version of the rule agrees on. What the patch must NOT touch had no test: with
// the cut-over date dropped (every £154.77 rewritten, back through the months it was the right figure),
// with "exactly £154.77" widened to any pension at all (a member's own figure replaced), and with the
// joining-period half removed or widened the same way, the whole Node pay suite stayed green. The patch
// stamps a marker and never runs again, so a payslip it wrongly rewrites is wrong for good.
//
// Payslips are the real grid's (docs/PAYCALC_REFERENCE.md): paid Fri 10 April 2026 (8 Mar – 4 Apr), paid
// Fri 8 May 2026 (5 Apr – 2 May) — the first at the new figure — and paid Fri 5 June 2026 (3 May – 30 May).
describe('the v8.82 pension patch rewrites only the payslips, and only the figures, it names', () => {
    const noon = (/** @type {number} */ y, /** @type {number} */ m, /** @type {number} */ d) => new Date(y, m - 1, d, 12);
    const APR10 = { num: 50, start: noon(2026, 3, 8), cutoff: noon(2026, 4, 4), payday: noon(2026, 4, 10) };
    const MAY8 = { num: 51, start: noon(2026, 4, 5), cutoff: noon(2026, 5, 2), payday: noon(2026, 5, 8) };
    const JUN5 = { num: 52, start: noon(2026, 5, 3), cutoff: noon(2026, 5, 30), payday: noon(2026, 6, 5) };
    const FLAGS = { myb_pc_cea_migrated: '1', myb_pc_ns_migrated: '1' };
    /** Run the migrations over these stored payslips as `member`; answer each payslip's pension afterwards. */
    function patched(/** @type {Record<string, string>} */ stored, /** @type {any} */ member = null) {
        global.localStorage = makeLocalStorage({ ...FLAGS, ...stored });
        setPaycalcNamespace(undefined);
        runMigrations({ getPeriods: () => [APR10, MAY8, JUN5], getLoggedMember: () => member, getPensionDefault: () => 147.36 });
        assert.equal(global.localStorage.getItem('myb_pc_pension_v882_migrated'), '1', 'premise: the patch ran to its end');
        return Object.fromEntries(Object.keys(stored).map(k => [k, JSON.parse(/** @type {string} */ (global.localStorage.getItem(k))).pension]));
    }

    test('the old default is replaced from the payslip paid 8 May 2026 — and left on every payslip before it', () => {
        const after = patched({ myb_pc_p50: '{"pension":154.77}', myb_pc_p51: '{"pension":154.77}', myb_pc_p52: '{"pension":154.77}' });
        assert.equal(after.myb_pc_p50, 154.77, 'the payslip paid 10 April WAS paid at £154.77 — rewriting it takes £7.41 off its pension');
        assert.equal(after.myb_pc_p51, 147.36, 'the 8 May payslip is the first at the new figure');
        assert.equal(after.myb_pc_p52, 147.36);
    });

    test('a correction the device would not keep is not "done": the next load makes it', () => {
        global.localStorage = makeFailingStorage({ ...FLAGS, myb_pc_p51: '{"pension":154.77}' }, k => k === 'myb_pc_p51', 'silent');
        setPaycalcNamespace(undefined);
        runMigrations({ getPeriods: () => [MAY8], getLoggedMember: () => null, getPensionDefault: () => 147.36 });
        assert.equal(global.localStorage.dump().myb_pc_pension_v882_migrated, undefined);
    });

    test('a figure the member typed is never replaced, whenever the payslip was paid', () => {
        const after = patched({ myb_pc_p51: '{"pension":160}', myb_pc_p52: '{"pension":0}', myb_pc_p50: '{"otH":3,"otM":0}' });
        assert.equal(after.myb_pc_p51, 160, 'a member\'s own contribution was replaced by the scheme\'s');
        assert.equal(after.myb_pc_p52, 0, 'a typed £0 — out of the scheme on that payslip — was replaced');
        assert.equal(after.myb_pc_p50, undefined, 'a payslip with no pension of its own was given one');
    });

    // THE JOINING PAYSLIP. A member who started Mon 20 April 2026 is paid 14 of the 28 days of the 8 May
    // payslip (calcProRateFactor's own worked example), so the default is £147.36 × 14/28 = £73.68. The three
    // figures an earlier version auto-saved there are fingerprints nobody would type: £71.86, £68.42, £77.39.
    const JOINER = { name: 'T. Joinexample', role: 'CEA', currentWeek: 1, rosterType: 'main', startDate: new Date(2026, 3, 20) };

    for (const stale of [71.86, 68.42, 77.39]) {
        test(`the joining payslip's auto-saved £${stale} becomes the pro-rated £73.68`, () => {
            assert.equal(patched({ myb_pc_p51: JSON.stringify({ pension: stale }) }, JOINER).myb_pc_p51, 73.68);
        });
    }

    test('…but only there, only those figures, and only for a member who joined part-way', () => {
        const after = patched({ myb_pc_p51: '{"pension":80}', myb_pc_p52: '{"pension":71.86}' }, JOINER);
        assert.equal(after.myb_pc_p51, 80, 'the joiner\'s own figure on the joining payslip was replaced');
        assert.equal(after.myb_pc_p52, 71.86, 'a later payslip is not the joining one');
        assert.equal(patched({ myb_pc_p51: '{"pension":71.86}' }, { ...JOINER, startDate: undefined }).myb_pc_p51, 71.86,
            'a member with no start date has no joining payslip');
    });
});
