// @ts-check
/**
 * paycalc-migrations.js — localStorage storage keys and data migrations for the Pay Calculator.
 *
 * The key constants (SK, periodKey, …) and runMigrations(), called once at startup before loadSettings().
 * Pure localStorage — no DOM, no Firebase.
 * @module paycalc-migrations
 */

import { TAX_YEARS, calcProRateFactor } from './paycalc-calc.js';
import { teamMembers } from './roster-data.js';
import { lsGet, lsSet, lsDel, lsMove, lsSetVerified, lsDelVerified, lsGetChecked, lsKeysChecked } from './ls.js';
import { paySetVerified, payDelVerified } from './paycalc-store.js';
import { classifyPayKey, isSavedPeriodShape } from './paycalc-inventory.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── STORAGE KEYS ── Prefix myb_pc_ (formerly cea_, migrated by _migrateCeaKeys).
//
// PER-MEMBER NAMESPACING: on a shared device two staff must not read each other's pay data, so every
// per-member key carries a member segment after the prefix (`myb_pc_gmiller_rate`), set once by
// setPaycalcNamespace() (from runMigrations) and read at call time via pcPrefix(). Device-level keys
// (migration guards, "seen" flags) stay unnamespaced — DEVICE_KEYS — because they describe the browser. With
// no member (tests) the segment is empty and keys are the legacy `myb_pc_*` names.

/**
 * The GENERATION of the stored pay data — what SHAPE the values are in. Not `BACKUP_VERSION`
 * (paycalc-transfer.js), the FILE's shape: a file format can change without a value moving, and every
 * migration below changed values without touching it. A backup carries this so a restore knows which
 * migrations its values have been through; the device's one-shot flags cannot say, as they are excluded from
 * every backup.
 *
 *   1  `cea_*` keys                                          (pre-`myb_pc_`)
 *   2  `myb_pc_*`, single shared namespace                   (_migrateCeaKeys)
 *   3  per-member namespace `myb_pc_<slug>_*`                (v14.11)
 *   4  `sl: 'postgrad'` split into plan + separate PGL flag  (v17.17)
 *      back-pay `bp_state` split per tax year                (v17.86)
 *   5  pension opt-out boolean replaced by a timeline        (v21.78)
 *
 * BUMP IT when a migration changes the meaning of a value a backup can carry — not for a new key. Nothing
 * consumes it yet, deliberately: every live migration over backed-up keys is DATA-gated, so it re-runs
 * correctly over restored values — the member-level Year to Date pair included, which is re-homed a second
 * time under the namespace for exactly that reason. It is the honest anchor
 * for the first migration that is not.
 *
 * ONE EXCEPTION, and why it is safe: the v8.88 pension patch is gated by a DEVICE marker and reads only
 * unnamespaced payslips, so it never re-runs over a restore. Backups began at v19.17, long
 * after that patch had corrected every readable payslip on the device that made them, so no backup can carry
 * a value it would change — short of a device whose patch is still waiting on a payslip it cannot read.
 */
export const PAY_DATA_GENERATION = 5;

/** Active member segment, e.g. 'gmiller_' or '' (unnamespaced). @type {string} */
let _nsSeg = '';

/**
 * A localStorage-safe slug: lowercase alphanumerics ('G. Miller' → 'gmiller'). Two names CAN share one ('Q.
 * Example', 'Q Example'), so the roster keeps namespaces apart — paycalc-migrations.test.mjs checks every
 * row.
 */
export function memberSlug(/** @type {string=} */ name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Slugs of every known member — used to tell a member's namespaced key
 *  (`myb_pc_<slug>_…`) apart from genuinely unnamespaced legacy data. */
const _MEMBER_SLUGS = new Set(teamMembers.map(m => memberSlug(m.name)));

/**
 * The member slug that OWNS a paycalc key, or null for genuinely unnamespaced legacy data (`myb_pc_rate`,
 * `myb_pc_p43`, `myb_pc_ytd_pay_2026_27`, …). This is what stops the ownership prompt treating ANOTHER
 * member's data as claimable legacy, and a backup with its `slug` stripped passing as legacy
 * (paycalc-transfer).
 *
 * A slug the roster NO LONGER names owns its keys too (a renamed or removed member) — else its
 * data was offered to the next person to sign in. It is told apart from legacy by what the key IS
 * (`classifyPayKey`, the one authority — invariant 15): the remainder after the slug is a pay key this app
 * writes, which no legacy key's remainder is (paycalc-migrations.test.mjs runs every legacy shape).
 *
 * The first segment is read IN EITHER CASE, though `memberSlug` writes only lower case: a backup file can
 * carry `myb_pc_ZZformer_p50`, and this is the ONE rule that says such a key has an owner.
 *  @param {string} key @returns {string|null}
 */
export function keyOwnerSlug(key) {
    const m = key.match(/^myb_pc_([A-Za-z0-9]+)_/);
    if (!m) return null;
    if (_MEMBER_SLUGS.has(m[1])) return m[1];
    return classifyPayKey(key.slice(m[0].length)).kind !== 'unknown' ? m[1] : null;
}

/** The active per-member key prefix. Every per-member paycalc key starts with this. */
export function pcPrefix() { return `myb_pc_${_nsSeg}`; }

/** Per-member storage keys. Rebuilt in place (object mutated, binding kept) whenever
 *  the namespace changes, so every module that imported SK sees the new key names. */
/** @type {{ rate:string, rates:string, code:string, sl:string, pgLoan:string, slPaidOff:string, pension:string, pensionOptOut:string, pensionTimeline:string, setup:string, ytdPay:string, ytdTax:string, grade:string, gradeFrom:string, gradeKept:string, gradeNote:string }} */
export const SK = {
    rate: '', rates: '', code: '', sl: '', pgLoan: '', slPaidOff: '', pension: '', pensionOptOut: '', pensionTimeline: '', setup: '', ytdPay: '', ytdTax: '', grade: '', gradeFrom: '', gradeKept: '', gradeNote: '',
};

/** Recompute the SK key strings from the active namespace. */
function _rebuildSK() {
    const p = pcPrefix();
    // RETIRED, still declared: `rate` and `rates` are never read (the rate is fixed by grade —
    // invariant 8) or written; legacy copies sit on devices, so the names stay for the cea_ rename.
    SK.rate    = `${p}rate`;
    SK.rates   = `${p}rates`;
    SK.code    = `${p}code`;
    SK.sl      = `${p}sl`;      // undergraduate plan: 'none'|'plan1'|'plan2'|'plan4'|'plan5'
    SK.pgLoan  = `${p}pg_loan`; // separate Postgraduate Loan flag ('1' | absent) — repayable ALONGSIDE a plan
    SK.slPaidOff = `${p}sl_paid_off`; // loan fully repaid: p.num of the FIRST payslip with no deduction ('' = still repaying). Once-ever fact → member-level, not per-tax-year
    // RETIRED, still declared: a member-level pension default that nothing read — each
    // payslip keeps its own figure, and one with none takes its period default.
    SK.pension = `${p}pension`;
    // NOT in the pension scheme at all: '1' | absent. A SEPARATE flag from the amount, deliberately:
    // overloading £0 would collide with the round trip's rule that a value equal to the period default stores
    // as null, so an opted-out 0 would erase itself. `getPensionDefault` reads it, so every downstream site
    // inherits it.
    // RETIRED (generation 5) but still DECLARED: nothing writes it; `loadSettings` reads it once to build a
    // timeline. Deleting the declaration would strand a device that still has it.
    SK.pensionOptOut = `${p}pension_optout`;
    // WHEN the member was in the pension scheme, as a list of changes (paycalc-pension.js). Not a flag,
    // because the flag rewrote history: it made the default £0 for every past payslip, and most stored
    // `null`, so had nothing of their own to defend them.
    SK.pensionTimeline = `${p}pension_timeline`;
    SK.setup   = `${p}setup`;
    SK.ytdPay  = `${p}ytd_pay`;
    SK.ytdTax  = `${p}ytd_tax`;
    // 'roster' (the roster's dated grades — the default) or a chosen 'cea'|'ces', covering whole payslips
    // from `gradeFrom` on (paycalc-grade.js). A grade saved before dates existed is converted once
    // (settingFromLegacy).
    SK.grade   = `${p}grade`;
    SK.gradeFrom = `${p}grade_from`;   // p.num of the first payslip a CHOSEN grade covers ('' / absent with 'roster')
    // The roster grade the member chose NOT to switch to when the grade prompt asked ('cea'|'ces',
    // absent = never declined) — paycalc-grade-setting.js → gradeToOffer. Member-level, like the grade.
    SK.gradeKept = `${p}grade_kept`;
    // The roster change of grade this device has shown its one-time note for — the change's first day,
    // YYYY-MM-DD (paycalc-grade.js → gradeChangeNote). A later change is a different day, so it shows.
    SK.gradeNote = `${p}grade_note`;
}
_rebuildSK(); // initialise to the unnamespaced (legacy) key names at module load

/** Activate the per-member namespace. Pass the logged-in member's name, or a
 *  falsy value for unnamespaced (legacy) keys. Idempotent. */
export function setPaycalcNamespace(/** @type {string=} */ memberName) {
    _nsSeg = memberName ? `${memberSlug(memberName)}_` : '';
    _rebuildSK();
}

/**
 * A FIRST Save is not a legacy set-up. `setup` with no tax year marked is how `loadSettings` (paycalc-settings.js)
 * knows a member from before the per-year marks, and a first Save made while looking at a year that has not begun marks none: the next visit then took
 * every year already begun as checked, though nobody had. So the first Save says the conversion is done.
 */
export function markNotLegacy() {
  const setup = lsGetChecked(SK.setup);
  if (setup.ok && !setup.value) paySetVerified(`${pcPrefix()}setup_years_migrated`, '1');
}

/** @param {number} pNum @returns {string} */
export function periodKey(pNum)   { return `${pcPrefix()}p${pNum}`; }

/**
 * Parse a raw saved-period JSON string into `{ data, error }`. PURE, so the corrupt-data path is testable and
 * back pay / HPP share one decoder:
 *   • null/empty raw → `{ data: null, error: false }` (never saved — not an error)
 *   • a period object → `{ data, error: false }`
 *   • malformed JSON or the wrong SHAPE (`isSavedPeriodShape`) → `{ data: null, error: true }` — the caller SURFACES it,
 *     never drops it silently from an estimate nor shows an empty payslip. Nothing here rewrites or deletes it.
 * @param {string|null|undefined} raw
 * @returns {{ data: any, error: boolean }}
 */
export function parseSavedPeriod(raw) {
    if (!raw) return { data: null, error: false };
    /** @type {unknown} */
    let data;
    try { data = JSON.parse(raw); } catch { return { data: null, error: true }; }
    return isSavedPeriodShape(data) ? { data, error: false } : { data: null, error: true };
}

/**
 * Read + decode a saved period (a CHECKED read). A refused read is `error: true` — "something may be here" —
 * never the empty `{ data: null, error: false }`: the year's fill wrote over a payslip whose read failed, and
 * the totals counted it as empty. `unread` tells a refused read from a damaged record (`skippedAdvice`).
 * @param {number} pNum @returns {{ data:any, error:boolean, unread?: boolean }}
 */
export function readSavedPeriod(pNum) {
    const read = lsGetChecked(periodKey(pNum));
    return read.ok ? parseSavedPeriod(read.value) : { data: null, error: true, unread: true };
}
/** A tax year's part of a storage key: '2026/27' → '2026_27'. @param {string} label */
export const taxYearSlug = label => label.replace('/', '_');
/** @param {{ label:string }} ty @returns {string} */
export function hppEstKey(ty)     { return `${pcPrefix()}hpp_est_${taxYearSlug(ty.label)}`; }
/** @param {{ label:string }} ty @returns {string} */
export function hppActualKey(ty)  { return `${pcPrefix()}hpp_actual_${taxYearSlug(ty.label)}`; }
/** Per-tax-year opt-in flag ('1' = the member ticked "add my HPP to the January take-home"). @param {{ label:string }} ty @returns {string} */
export function hppIncKey(ty)     { return `${pcPrefix()}hpp_inc_${taxYearSlug(ty.label)}`; }
/**
 * HPP amount-source state `{ mode, exact }` (saveHppState), PER TAX YEAR: estimate from hours (default), a
 * rough figure from Taxable Pay, or the member's own figure. @param {{ label:string }} ty @returns {string}
 */
export function hppModeKey(ty)    { return `${pcPrefix()}hpp_mode_${taxYearSlug(ty.label)}`; }
/** Back-pay card state (rates/%/paid-in/mode/manual, one JSON blob) — PER TAX YEAR since v17.86 (the
 *  card follows the viewed payslip's award year), keyed like hppIncKey. @param {{ label:string }} ty @returns {string} */
export function bpKey(ty)          { return `${pcPrefix()}bp_state_${taxYearSlug(ty.label)}`; }
/** @param {{ label:string }} ty @returns {string} */
export function ytdPayKey(ty)     { return `${pcPrefix()}ytd_pay_${taxYearSlug(ty.label)}`; }
/**
 * The payslip the year's Year to Date figures were copied from (internal period num). The cumulative method
 * engages only on the payslip straight after it. @param {{ label:string }} ty @returns {string}
 */
export function ytdSrcKey(ty)     { return `${pcPrefix()}ytd_src_${taxYearSlug(ty.label)}`; }
/** @param {{ label:string }} ty @returns {string} */
export function ytdTaxKey(ty)     { return `${pcPrefix()}ytd_tax_${taxYearSlug(ty.label)}`; }

/**
 * The Holiday Pay Premium notice's seen-flag (`hpp_2526`), set by every way of answering it and silently once
 * it has ended. Device-level, so declared in `_ACTIVE_DEVICE_KEYS`: an undeclared `myb_pc_` key reads as
 * unnamespaced pay data and fires the ownership prompt.
 */
export const NOTICE_HPP_KEY = 'myb_pc_hpp_notice_2526_4_shown';

// ── DEVICE-LOCAL PAYSLIP ACTUALS ── A member's own real payslip figures by ISO payday, for the
// actual-vs-estimate comparison. Stored ONLY in their own browser (namespaced) — never in a served file.
// Seeded via the owner-only import in paycalc.html.
/** The active member's payslip-actuals storage key (namespaced → per-member). */
function payslipActualsKey() { return `${pcPrefix()}actuals`; }

/**
 * The developer account with a device-local payslip-actuals overlay (dev-only gate) — the one copy of the
 * name literal.
 *  @param {{name?:string}|null|undefined} member
 */
export function isActualsDev(member) { return member?.name === 'G. Miller'; }

/** Read the active member's device-local payslip actuals. Returns {} when none are stored, the stored JSON is
 *  unparseable, or it parses to something that is no map ("null", a number): calculate() indexes the answer.
 *  @returns {Record<string, any>} */
export function readPayslipActuals() {
    try { const map = JSON.parse(lsGet(payslipActualsKey()) || '{}'); return map && typeof map === 'object' ? map : {}; }
    catch { return {}; }
}

/**
 * Persist a payslip-actuals map (ISO payday → { gross, tax, ni, sl, net, varPay }). The answer is the
 * READ-BACK, never the caller's count: the import once reported success over a write `lsSet` had silently
 * dropped.
 *  @param {Record<string, any>} map @returns {boolean} true only when stored and read back identical
 */
export function writePayslipActuals(map) {
    return paySetVerified(payslipActualsKey(), JSON.stringify(map || {}));
}

/** Delete the active member's device-local payslip actuals.
 *  @returns {boolean} true only when a read afterwards finds nothing (lsDelVerified) */
export function clearPayslipActuals() { return payDelVerified(payslipActualsKey()); }

/**
 * Device-level `myb_pc_*` keys that must NOT be namespaced: migration guards and per-device "seen" flags.
 * Everything else under the prefix is member data.
 */
/**
 * Never carried by a backup either (paycalc-transfer.js): importing `ns_migrated` onto a fresh device would
 * suppress an ownership prompt it needs.
 */
const _ACTIVE_DEVICE_KEYS = [
    'myb_pc_cea_migrated',
    'myb_pc_pension_v882_migrated',
    'myb_pc_hpp_notice_2526_4_shown',   // the Holiday Pay Premium notice, run 4: 24 Dec 2026 – 15 Jan 2027
    'myb_pc_ns_migrated',
    'myb_pc_ns_claim',                // who answered "mine" while their copy is unfinished (NS_CLAIM_KEY)
];

/**
 * Device keys the app NO LONGER WRITES but which still sit on devices that set them; they stay device-level
 * for as long as they can exist. Deleting one was a live bug: an undeclared `myb_pc_pay_welcome_shown` read
 * as unnamespaced member data and fired the "Is this your pay data?" prompt at members who had none.
 *
 * RULE: retiring a feature that owned a device flag means MOVING its key here, never deleting it. Removing an
 * entry is a data-classification change, not a tidy-up. `paycalc-key-parity.test.mjs` exempts these from its
 * no-ghosts check — no writer is what "retired" MEANS.
 */
const _RETIRED_DEVICE_KEYS = [
    'myb_pc_pay_welcome_shown',   // the retired welcome lightbox
    'myb_pc_ytd_notice_shown',    // the retired Year to Date notice, run 1
    'myb_pc_ytd_notice_2_shown',  // the retired Year to Date notice, run 2 — a new key, not a new date, because
                                  // run 1's expiry branch had flagged every later device unseen
    'myb_pc_hpp_notice_2526_shown',   // the Holiday Pay Premium notice, run 1 (16 Nov – 23 Dec 2026)
    'myb_pc_hpp_notice_2526_2_shown', // run 2, the morning of 23 Dec 2026
    'myb_pc_hpp_notice_2526_3_shown', // and run 3, from that afternoon to the 24th
];

export const DEVICE_KEYS = new Set([..._ACTIVE_DEVICE_KEYS, ..._RETIRED_DEVICE_KEYS]);

/** The retired subset, for the parity guard (which must not demand a writer for these). */
export const RETIRED_DEVICE_KEYS = new Set(_RETIRED_DEVICE_KEYS);

// ── LEFTOVER SOURCES — a copy that landed beside a source that would not go ── A copy that did not land
// means the data is not yet where it belongs: the flag waits and the migration runs again. A copy that LANDED
// beside a stuck source is done; withholding the flag then re-ran the migration, re-asking the ownership
// question on a shared device and re-copying data the member had since deleted.
//
// So a flag records the leftover SOURCES: '1' is done, a JSON list is "done, these keys still to remove".
// Readers only ask whether it is SET. A later load retries each listed key and NEVER copies; an empty list
// becomes '1'. Exact keys, so data arriving later under a legacy name is never swept up.

/** A one-shot migration flag's value once nothing is left to tidy. */
const _FLAG_DONE = '1';

/**
 * Record a migration as finished: '1', or the list of sources that would not be removed.
 * @param {string} flagKey
 * @param {string[]} leftovers source keys whose value is safely elsewhere but which are still present
 * @returns {boolean} true when the flag reads back — the namespace claim is cleared only then
 */
function _settleFlag(flagKey, leftovers) {
    return lsSetVerified(flagKey, leftovers.length ? JSON.stringify(leftovers) : _FLAG_DONE);
}

/**
 * Retry removing a finished migration's listed leftovers. Removes only — never copies or writes beyond the
 * flag. A key `mayRemove` refuses is dropped from the list untouched. '1', absent or unreadable flags are
 * left alone.
 * @param {string} flagKey
 * @param {(key: string) => boolean} mayRemove
 * @returns {string[]|null} the listed keys STILL present after this pass (empty when nothing is listed), or
 *   null when the flag could not be READ — "could not read" is never "nothing listed", so a caller that must
 *   not touch a listed key does nothing this load
 */
function _tidyLeftovers(flagKey, mayRemove) {
    const read = lsGetChecked(flagKey);
    if (!read.ok) return null;
    const raw = read.value;
    if (!raw || raw === _FLAG_DONE) return [];
    /** @type {unknown} */
    let listed;
    try { listed = JSON.parse(raw); } catch { return []; }
    if (!Array.isArray(listed)) return [];
    const still = listed.filter(k => typeof k === 'string' && mayRemove(k) && !lsDelVerified(k));
    if (still.length !== listed.length) _settleFlag(flagKey, still);   // unchanged → no write
    return still;
}

// ── KEY MIGRATION ── Renames every cea_ key to myb_pc_. The myb_pc_cea_migrated flag: COPIES once per
// device; later loads only tidy leftovers (always safe — nothing writes cea_ any more).
/** @param {{ getPeriods: Function }} deps */
function _migrateCeaKeys({ getPeriods }) {
    // A flag that cannot be READ is not an absent flag: re-running the copy would put back a value
    // the member has since deleted (see the end of this function). Unreadable: nothing this load.
    const done = lsGetChecked('myb_pc_cea_migrated');
    if (!done.ok) return;
    if (done.value) { _tidyLeftovers('myb_pc_cea_migrated', k => k.startsWith('cea_')); return; }

    // Every failed copy is counted and the flag withheld if any: `lsSet` swallows a storage error, so a bare
    // `lsSet; lsDel` would destroy the only copy and flag it done.
    // `lsMove` deletes only after reading the destination back.
    let _failed = 0;
    /** @type {string[]} */
    const _leftovers = [];
    const migrate = (/** @type {string} */ oldKey, /** @type {string} */ newKey) => {
        // CHECKED READS: "could not read" is never "absent" — either way it counts as a failed copy, nothing
        // is touched, and the flag waits.
        const src = lsGetChecked(oldKey);
        if (!src.ok) { _failed++; return; }
        const val = src.value;
        if (val === null) return;                                  // nothing here to move
        const dst = lsGetChecked(newKey);
        if (!dst.ok) { _failed++; return; }
        // Destination already holds a value (an older copy): never written over. Only the source is
        // removed, and one that will not go is a leftover, not a failure.
        if (dst.value !== null) { if (!lsDelVerified(oldKey)) _leftovers.push(oldKey); return; }
        if (lsMove(oldKey, newKey, val)) return;
        // lsMove keeps BOTH sides when it cannot finish; which half failed decides what happens next.
        if (lsGet(newKey) === val) _leftovers.push(oldKey);       // copy landed; the source would not go
        else _failed++;                                            // copy did not land: retry next load
    };

    // Fixed single keys
    migrate('cea_rate',    SK.rate);
    migrate('cea_rates',   SK.rates);
    migrate('cea_code',    SK.code);
    migrate('cea_sl',      SK.sl);
    migrate('cea_pension', SK.pension);
    migrate('cea_setup',   SK.setup);
    migrate('cea_ytd_pay', SK.ytdPay);
    migrate('cea_ytd_tax', SK.ytdTax);
    migrate('cea_grade',   SK.grade);
    migrate('cea_pension_v882_migrated', 'myb_pc_pension_v882_migrated');

    // Per-period keys: cea_p{N} → myb_pc_p{N}
    getPeriods().forEach((/** @type {Period} */ p) => migrate(`cea_p${p.num}`, periodKey(p.num)));

    // Per-tax-year keys
    TAX_YEARS.forEach(ty => {
        const slug = taxYearSlug(ty.label);
        migrate(`cea_setup_${slug}`,      `myb_pc_setup_${slug}`);
        migrate(`cea_hpp_est_${slug}`,    `myb_pc_hpp_est_${slug}`);
        migrate(`cea_hpp_actual_${slug}`, `myb_pc_hpp_actual_${slug}`);
        migrate(`cea_ytd_pay_${slug}`,    `myb_pc_ytd_pay_${slug}`);
        migrate(`cea_ytd_tax_${slug}`,    `myb_pc_ytd_tax_${slug}`);
    });

    // Done only if every value arrived: a device that could not write retries next load with its data intact
    // — the difference between a deferred migration and a lost tax code. A stuck source is listed, NOT copied
    // again: a re-run would restore a value the member has since deleted.
    if (_failed === 0) _settleFlag('myb_pc_cea_migrated', _leftovers);
    else console.warn(`[paycalc] CEA key migration deferred — ${_failed} value(s) could not be stored; nothing was deleted`);
}

// ── PER-MEMBER NAMESPACE MIGRATION ── Device-level, one-shot. Legacy unnamespaced data must NOT be silently
// assigned to whoever loads first — on a shared device it could be another member's. runMigrations only
// ACTIVATES the namespace; the member resolves ownership via resolveLegacyMigration ('mine' → move it in;
// 'fresh' → discard). myb_pc_ns_migrated is set once every value has REACHED the namespace, so the prompt
// appears at most once; stuck sources are listed and tidied (_tidyLeftovers), never offered again.
//
// THE CLAIM COMES FIRST. A "mine" whose copy failed part-way must not read like an unanswered question, else
// the next member's "mine" copies the first member's tax code (invariant 3). So "mine" records WHO answered and
// the keys claimed in NS_CLAIM_KEY before changing anything (verified, or nothing changes). While a claim
// stands nobody is asked and nothing moves for anybody else; the claimant's later loads finish the copy.
// Cleared only once myb_pc_ns_migrated reads back. A claimant who never returns leaves the data unoffered:
// the safe direction for somebody else's pay.
//
// "COULD NOT READ" IS NEVER "ABSENT": every read that decides a write, delete or flag is checked
// (lsGetChecked / lsKeysChecked). On any uncertainty both values are left and nothing advances.

/** Device key: the pending "mine" — `{ by: <slug>, keys: [<legacy keys still to finish>] }`. */
const NS_CLAIM_KEY = 'myb_pc_ns_claim';
/** Device key: the ownership question is answered (`_settleFlag` — '1', or leftovers to tidy). */
const NS_DONE_KEY = 'myb_pc_ns_migrated';

/**
 * A genuinely-unnamespaced legacy paycalc key (no member slug, not a device key). Another member's namespaced
 * data is NOT legacy, so it is never offered, moved or cleared.
 *  @param {string} k @returns {boolean}
 */
function _isLegacyPayKey(k) {
    return k.startsWith('myb_pc_') && !DEVICE_KEYS.has(k) && keyOwnerSlug(k) === null;
}

/** True when the device holds genuinely-unnamespaced legacy paycalc data (_isLegacyPayKey). An
 *  enumeration that fails answers false: nobody is asked about data nothing could list. */
function _hasUnnamespacedPaycalcData() {
    return lsKeysChecked().keys.some(_isLegacyPayKey);
}

/**
 * Where the ownership question stands, by checked reads. `ok` false: every caller changes nothing and asks
 * nobody.
 * @returns {{ ok: boolean, done: boolean, claim: { by: string, keys: string[] } | null }}
 *   `done` the question is closed; `claim` an outstanding "mine" (a record that will not parse is a
 *   claim by nobody: it blocks every member and resumes for none, the safe reading of somebody's data)
 */
function _ownershipState() {
    const done = lsGetChecked(NS_DONE_KEY);
    if (!done.ok) return { ok: false, done: false, claim: null };
    if (done.value) return { ok: true, done: true, claim: null };
    const raw = lsGetChecked(NS_CLAIM_KEY);
    if (!raw.ok) return { ok: false, done: false, claim: null };
    if (raw.value === null) return { ok: true, done: false, claim: null };
    /** @type {any} */
    let c = null;
    try { c = JSON.parse(raw.value); } catch { /* unparseable — a claim by nobody, below */ }
    const valid = c && typeof c.by === 'string' && Array.isArray(c.keys);
    return { ok: true, done: false,
        claim: valid ? { by: c.by, keys: c.keys.filter((/** @type {unknown} */ k) => typeof k === 'string') } : { by: '', keys: [] } };
}

/**
 * Move the listed legacy keys into member slug `seg`'s namespace; member-owned and device keys are untouched.
 * Idempotent (used by 'mine' and its resumption): a moved key is skipped, a populated destination never
 * written over.
 * A key that cannot be moved is LEFT WHERE IT IS and the caller told — an unconditional delete once cost a
 * member's tax code.
 * A COPY THAT LANDED is not a failure even if its source would not go: `ok` stays true and the source returns
 * as a leftover.
 * A READ THAT FAILED is not an absence: an unreadable source may be the only copy, an unreadable destination
 * may hold a newer value — both sides are left, counted unfinished.
 *  @param {string} seg the claimant's member slug
 *  @param {string[]} keys the legacy keys to move
 *  @returns {{ ok: boolean, leftovers: string[], remaining: string[] }} `ok` true only if every
 *    value reached the namespace; `leftovers` the sources still present beside a copy that did;
 *    `remaining` every listed source that may still be present (the claim's new list)
 */
function _moveLegacyToNamespace(seg, keys) {
    /** @type {string[]} */
    const leftovers = [];
    /** @type {string[]} */
    const remaining = [];
    const nsPrefix = `myb_pc_${seg}_`;
    let ok = true;
    const unfinished = (/** @type {string} */ k) => { ok = false; remaining.push(k); };
    keys.forEach(k => {
        if (!_isLegacyPayKey(k)) return;          // a device key, or a member's — never move it
        const newKey = nsPrefix + k.slice('myb_pc_'.length);
        const src = lsGetChecked(k);
        if (!src.ok) { unfinished(k); return; }
        const val = src.value;
        if (val === null) return;                              // gone already — nothing to move
        const dst = lsGetChecked(newKey);
        if (!dst.ok) { unfinished(k); return; }
        if (dst.value !== null) {                              // populated: only the source goes
            if (!lsDelVerified(k)) { leftovers.push(k); remaining.push(k); }
            return;
        }
        if (lsMove(k, newKey, val)) return;
        const after = lsGetChecked(newKey);
        if (after.ok && after.value === val) { leftovers.push(k); remaining.push(k); }   // copy landed; the source would not go
        else unfinished(k);                                    // copy did not land — BOTH sides kept
    });
    return { ok, leftovers, remaining };
}

/**
 * Carry an outstanding claim forward: move what is left, then close the question or keep the claim. Never
 * asks anybody; never touches an unlisted key.
 * @param {{ by: string, keys: string[] }} claim
 */
function _continueClaim(claim) {
    if (!claim.by) return;                        // a claim by nobody — nothing to resume
    // The keys listed at the answer AND any legacy key the load's earlier steps have made since (the Year to
    // Date re-home writes `…_2025_26`) — else such a key is stranded unnamespaced.
    // Only the claimant's data can be unnamespaced while a claim stands.
    const now = lsKeysChecked();
    const keys = now.ok ? [...new Set([...claim.keys, ...now.keys.filter(_isLegacyPayKey)])] : claim.keys;
    claim = { ...claim, keys };
    const { ok, leftovers, remaining } = _moveLegacyToNamespace(claim.by, claim.keys);
    if (ok) {
        // The claim goes only once the closed question READS BACK: a flag that did not land beside a
        // claim that had gone would reopen the question for the next member — the hole this closes.
        if (_settleFlag(NS_DONE_KEY, leftovers)) lsDelVerified(NS_CLAIM_KEY);
        return;
    }
    // A shorter list is written when one is due; if that write fails the longer one stands, which
    // only means a later load re-checks a key already finished — every step above is idempotent.
    if (remaining.length !== claim.keys.length) lsSetVerified(NS_CLAIM_KEY, JSON.stringify({ by: claim.by, keys: remaining }));
    console.warn('[paycalc] namespace migration deferred — some values could not be stored; nothing was deleted');
}

/**
 * Should this member be asked whether the device's shared paycalc data is theirs? Only when it exists and is
 * neither resolved nor CLAIMED by anybody. Storage that will not say asks nobody.
 *  @param {string|undefined} memberName @returns {boolean}
 */
export function hasPendingLegacyMigration(memberName) {
    if (!memberSlug(memberName)) return false;
    const state = _ownershipState();
    if (!state.ok || state.done || state.claim) return false;
    return _hasUnnamespacedPaycalcData();
}

/**
 * Resolve the ownership prompt: 'mine' records the claim then moves the data; 'fresh' discards it. Either way
 * the namespace is (re)activated and the guard set once the work is done. After that — or while ANOTHER
 * member's claim stands — a call only activates the namespace; the claimant's own call carries their claim
 * forward.
 *  @param {string|undefined} memberName @param {'mine'|'fresh'} choice
 */
export function resolveLegacyMigration(memberName, choice) {
    if (choice !== 'mine' && choice !== 'fresh') return;   // unknown choice — leave undecided
    const seg = memberSlug(memberName);
    setPaycalcNamespace(memberName);
    // ANSWERED ONCE, FOR THE DEVICE: a stale tab's prompt, or a caller that skipped
    // hasPendingLegacyMigration, must not move already-claimed data into a second namespace.
    const state = _ownershipState();
    if (!state.ok || state.done) return;
    if (state.claim) {                            // the first answer stands, whatever this one says
        if (seg && state.claim.by === seg) _continueClaim(state.claim);
        return;
    }
    // The keys the answer is ABOUT, enumerated with a check: a list that could not be read is not
    // an empty one, and closing the question over it would leave unseen data claimed by nobody.
    const listed = lsKeysChecked();
    if (!listed.ok) return;
    const keys = listed.keys.filter(_isLegacyPayKey);
    if (choice === 'fresh') {
        // 'fresh' sets the guard even when a delete fails: that leaves the data there, the safe
        // direction, and the flag lists it for a later load to remove without asking (_tidyLeftovers).
        _settleFlag(NS_DONE_KEY, keys.filter(k => !lsDelVerified(k)));
        return;
    }
    if (!seg) return;                             // nobody to claim it for
    // THE CLAIM BEFORE ANY CHANGE, verified; if it will not hold nothing moves and the question stays open. A
    // claim whose read-back failed is removed again where storage allows.
    if (!lsSetVerified(NS_CLAIM_KEY, JSON.stringify({ by: seg, keys }))) {
        lsDelVerified(NS_CLAIM_KEY);
        console.warn('[paycalc] namespace migration not started — the claim could not be recorded; nothing was changed');
        return;
    }
    _continueClaim({ by: seg, keys });
}

/**
 * On the claimant's own load, carry an outstanding "mine" forward without asking. A claim beside a closed
 * question is tidied; anybody else's load leaves it.
 * @param {string|undefined} memberName the member signed in on this load
 */
function _resumeLegacyClaim(memberName) {
    const state = _ownershipState();
    if (!state.ok) return;
    if (state.done) { if (lsGetChecked(NS_CLAIM_KEY).value !== null) lsDelVerified(NS_CLAIM_KEY); return; }
    const seg = memberSlug(memberName);
    if (state.claim && seg && state.claim.by === seg) _continueClaim(state.claim);
}

// ── ALL DATA MIGRATIONS ── Once at startup before loadSettings(). The key prefix migration runs first so the
// rest read the new names.

/**
 * The tax year pre-per-year Year to Date and premium values belong to, by LABEL — never TAX_YEARS[0], so
 * adding or retiring a year cannot move where legacy figures land.
 */
const LEGACY_TAX_YEAR = Object.freeze({ label: '2025/26' });

/**
 * Re-home one legacy value under its per-year key: written only where the destination holds nothing, the
 * source removed only once the destination holds a value. The destination is read CHECKED (an unreadable one
 * read as empty let an older figure overwrite a newer); on a failed read both are left for a later load.
 * @param {string} srcKey the legacy key
 * @param {string} dstKey the per-year key
 * @param {string} value what to write when the destination is empty
 */
function _rehomeLegacyValue(srcKey, dstKey, value) {
    const dst = lsGetChecked(dstKey);
    if (!dst.ok) return;
    if (dst.value !== null || lsSetVerified(dstKey, value)) lsDel(srcKey);
}

/**
 * Re-home the MEMBER-LEVEL Year to Date pair (`SK.ytdPay` / `SK.ytdTax`, from before the figures were kept per
 * tax year) under whichever namespace `SK` names now. Checked reads: one figure unreadable beside the other is
 * never taken for an absent one, so neither moves this load (no flag here, so waiting costs nothing). Each
 * half is moved only when ITS OWN source exists — writing `''` for an absent half makes a phantom legacy key,
 * enough on its own to raise the ownership question. Data-gated and
 * idempotent, so it runs twice per load (see runMigrations).
 * @param {Set<string>} skip sources listed as an answered question's leftovers — removed, never copied
 */
function _rehomeMemberLevelYtd(skip) {
    const pay = lsGetChecked(SK.ytdPay);
    const tax = lsGetChecked(SK.ytdTax);
    if (!pay.ok || !tax.ok) return;
    // Each half deletes only its OWN source, and only once the destination reads back: losing these figures
    // to a swallowed storage error shows only as a wrong take-home.
    if (pay.value !== null && !skip.has(SK.ytdPay)) _rehomeLegacyValue(SK.ytdPay, ytdPayKey(LEGACY_TAX_YEAR), pay.value);
    if (tax.value !== null && !skip.has(SK.ytdTax)) _rehomeLegacyValue(SK.ytdTax, ytdTaxKey(LEGACY_TAX_YEAR), tax.value);
}

/**
 * Passed in rather than imported: getPensionDefault and getLoggedMember live in modules that import this one
 * (a cycle).
 * @param {{ getPeriods: Function, getLoggedMember: Function, getPensionDefault: Function }} deps
 */
export function runMigrations({ getPeriods, getLoggedMember, getPensionDefault }) {
    _migrateCeaKeys({ getPeriods });

    // (The legacy rate → per-year `rates` migration is retired: the rate is fixed by grade and
    // never read from storage — invariant 8.)

    // The ownership question's leftovers are tidied BEFORE the legacy re-homes below, not after them. A key
    // that "No — delete it" could not remove is listed for a later load to remove; re-homed first, it would be
    // copied to a per-year name the list does not name, so the figure the member chose to discard would survive,
    // unowned and never offered again. A listed key that STILL will not go
    // is skipped by the re-home, and a flag that cannot be read skips it this load.
    const _nsLeftovers = _tidyLeftovers(NS_DONE_KEY, _isLegacyPayKey);

    // Migration: legacy global YTD values (myb_pc_ytd_pay / ytd_tax) to per-year keys.
    if (_nsLeftovers) _rehomeMemberLevelYtd(new Set(_nsLeftovers));

    // Migration: legacy global hppActual (cea_hpp_actual) to per-year key
    const legacyHppActual = lsGetChecked('cea_hpp_actual');
    if (legacyHppActual.ok && legacyHppActual.value) {
        _rehomeLegacyValue('cea_hpp_actual', hppActualKey(LEGACY_TAX_YEAR), legacyHppActual.value);
    }

    // Migration (v8.88): two-part pension cleanup.
    // Part A — rate cut-over: a period with payday ≥ 8 May 2026 and exactly the old default £154.77 becomes
    // £147.36; custom values untouched.
    // Part B — joining-period anchor: ANCHOR_DATE was midnight, breaking the calcProRateFactor half-day
    // invariant (13/28 not 14/28), so auto-saved pensions of £71.86 or £68.42 (and the stale £77.39) become
    // £73.68 — fingerprint values no one would type.
    const _v882Marker = lsGetChecked('myb_pc_pension_v882_migrated');
    if (_v882Marker.ok && !_v882Marker.value) {
        const _pensionCutover = new Date(2026, 4, 8);
        const _member = getLoggedMember();
        const _joiningP = _member?.startDate
            ? getPeriods().find((/** @type {Period} */ p) => _member.startDate > p.start && _member.startDate <= p.cutoff)
            : null;

        // A MARKER IS A PROMISE THAT THE WORK IS DONE: it stamps once, so anything it failed to write would
        // be wrong for ever. It waits for every intended mutation to be VERIFIED (`lsSet` swallows failures;
        // a period that will not parse is not done). Re-running is safe: every branch is a fingerprint match
        // on a specific stale value.
        let _v882Complete = true;
        getPeriods().forEach((/** @type {Period} */ p) => {
            // CHECKED: a period that could not be read is not a period never saved. Taking it for
            // absent stamped the marker over a figure the patch never saw.
            const read = lsGetChecked(periodKey(p.num));
            if (!read.ok) { _v882Complete = false; return; }
            const raw = read.value;
            if (!raw) return;
            try {
                const d = JSON.parse(raw);
                let changed = false;
                if (p.payday >= _pensionCutover && d.pension === 154.77) {
                    d.pension = 147.36;
                    changed = true;
                }
                if (_joiningP && p.num === _joiningP.num && !changed) {
                    const _correctPension = parseFloat(
                        (getPensionDefault(p) * calcProRateFactor(_member.startDate, p.start, p.cutoff)).toFixed(2)
                    );
                    const _stale = new Set([71.86, 68.42, 77.39]);
                    if (_stale.has(d.pension) && d.pension !== _correctPension) {
                        d.pension = _correctPension;
                        changed = true;
                    }
                }
                if (changed && !lsSetVerified(periodKey(p.num), JSON.stringify(d))) _v882Complete = false;
            } catch(e) {
                // A period we could not read is a period we could not correct. It may hold the very
                // figure this patch exists to fix, so it must not count as done.
                _v882Complete = false;
                console.warn('[paycalc-migrations] pension patch failed for period', p.num, e);
            }
        });
        if (_v882Complete) lsSet('myb_pc_pension_v882_migrated', '1');
    }

    // Per-member namespacing — runs LAST, after the legacy migrations normalised the unnamespaced data. Only
    // ACTIVATES the namespace; shared data is NOT silently claimed. paycalc-app.js then asks via
    // hasPendingLegacyMigration()/resolveLegacyMigration(). Leftovers of an answered question are only
    // removed — never offered or copied — by the tidy at the top of this function (_tidyLeftovers).
    const _nsMember = getLoggedMember();
    // A "mine" whose copy did not finish is carried forward here — on the claimant's load only, and
    // without asking them again (they answered). On anybody else's load it is left alone.
    _resumeLegacyClaim(_nsMember?.name);
    setPaycalcNamespace(_nsMember?.name);

    // The member-level Year to Date pair again, now UNDER THE NAMESPACE. A
    // restored backup that predates per-member keys carries `myb_pc_ytd_pay`, which the restore re-keys to
    // `myb_pc_<me>_ytd_pay` — a key nothing reads, so the Year to Date card would open blank with the figures
    // stranded. So does a "mine" that moved a pair the unnamespaced pass could not read. Data-gated and
    // idempotent: with nothing there it does nothing, and it never writes over a per-year figure.
    if (memberSlug(_nsMember?.name)) _rehomeMemberLevelYtd(new Set());

    // Migration (v17.86): the single back-pay blob (myb_pc_<slug>_bp_state) → per-tax-year keys
    // (bp_state_<year>). Runs AFTER namespace activation (the blob is namespaced). Idempotent; the blob
    // carries its award-year label, so it re-homes with no loss.
    try {
        const _oldBp = lsGet(`${pcPrefix()}bp_state`);
        if (_oldBp) {
            const _parsed = JSON.parse(_oldBp);
            const _yr = _parsed && typeof _parsed.year === 'string' ? _parsed.year : null;
            if (_yr) {
                const _yk = `${pcPrefix()}bp_state_${taxYearSlug(_yr)}`;
                // Re-homed only once the year key holds it — the blob can carry a hand-entered rate (money
                // the member typed). The year key is read checked: unreadable is never written over.
                _rehomeLegacyValue(`${pcPrefix()}bp_state`, _yk, _oldBp);
            } else {
                lsDel(`${pcPrefix()}bp_state`);   // no year label — nowhere to re-home it to
            }
        }
    } catch { try { lsDel(`${pcPrefix()}bp_state`); } catch { /* storage unavailable */ } }
}
