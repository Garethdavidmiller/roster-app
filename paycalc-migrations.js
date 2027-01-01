// @ts-check
/**
 * paycalc-migrations.js — localStorage keys and data migrations for the Pay Calculator. runMigrations() runs
 * once at startup, before loadSettings(). No DOM, no Firebase.
 * @module paycalc-migrations
 */

import { TAX_YEARS, calcProRateFactor } from './paycalc-calc.js';
import { teamMembers } from './roster-data.js';
import { lsGet, lsSet, lsDel, lsMove, lsSetVerified, lsDelVerified, lsGetChecked, lsKeysChecked } from './ls.js';
import { paySetVerified, payDelVerified } from './paycalc-store.js';
import { classifyPayKey, isSavedPeriodShape, SETUP_YEARS_MARKED } from './paycalc-inventory.js';
import { NOTICE_HPP_KEY } from './storage-keys.js';
/** @typedef {import('./paycalc-periods.js').Period} Period */

// ── STORAGE KEYS ── Prefix myb_pc_ (formerly cea_, renamed by _migrateCeaKeys).
//
// PER-MEMBER NAMESPACING: two staff on one device must not read each other's pay data, so every per-member key
// carries a member segment (`myb_pc_gmiller_rate`), set by setPaycalcNamespace() and read at call time via
// pcPrefix(). Device-level keys (DEVICE_KEYS) describe the browser, so stay unnamespaced. With no member
// (tests) the segment is empty: the legacy `myb_pc_*` names.

/**
 * The GENERATION of the stored pay data — what SHAPE the values are in. Not `BACKUP_VERSION`
 * (paycalc-transfer.js), the FILE's shape: either can change without the other. A backup carries this so a
 * restore knows which migrations its values have been through; the device's one-shot flags are in no backup.
 *
 *   1  `cea_*` keys
 *   2  `myb_pc_*`, one shared namespace                      (_migrateCeaKeys)
 *   3  per-member namespace `myb_pc_<slug>_*`
 *   4  `sl: 'postgrad'` split into plan + separate PGL flag; back-pay `bp_state` split per tax year
 *   5  pension opt-out boolean replaced by a timeline
 *
 * BUMP IT when a migration changes the meaning of a value a backup can carry — not for a new key. A backup from
 * a NEWER generation than this app's is refused (paycalc-transfer.js). No migration reads it: every live one over backed-up keys is
 * DATA-gated, so it re-runs correctly over restored values.
 *
 * ONE EXCEPTION: the pension patch is gated by a DEVICE marker and reads only unnamespaced payslips, so it
 * never re-runs over a restore. Safe because backups are newer than the patch — short of a device whose patch
 * is still waiting on a payslip it cannot read.
 */
export const PAY_DATA_GENERATION = 5;

/** Active member segment, e.g. 'gmiller_' or '' (unnamespaced). @type {string} */
let _nsSeg = '';

/**
 * A localStorage-safe slug: 'G. Miller' → 'gmiller'. Two names CAN share one ('Q. Example', 'Q Example'), so
 * the roster must keep them apart — paycalc-migrations.test.mjs checks every row.
 */
export function memberSlug(/** @type {string=} */ name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Every known member's slug — tells a namespaced key from genuinely unnamespaced legacy data. */
const _MEMBER_SLUGS = new Set(teamMembers.map(m => memberSlug(m.name)));

/**
 * The member slug that OWNS a paycalc key, or null for genuinely unnamespaced legacy data (`myb_pc_rate`, `myb_pc_p43`,
 * …). It stops the ownership prompt offering ANOTHER member's data as claimable, and a backup with its `slug` stripped
 * passing as legacy (paycalc-transfer).
 * A slug the roster NO LONGER names (a renamed or removed member) owns its keys too. It is told from legacy by what the
 * key IS: the remainder after the slug is a pay key this app writes (`classifyPayKey`), which no legacy key's is. Read
 * IN EITHER CASE, though `memberSlug` writes only lower: a backup file can carry `myb_pc_ZZformer_p50`.
 *  @param {string} key @returns {string|null}
 */
export function keyOwnerSlug(key) {
    const m = key.match(/^myb_pc_([A-Za-z0-9]+)_/);
    if (!m) return null;
    if (_MEMBER_SLUGS.has(m[1])) return m[1];
    return classifyPayKey(key.slice(m[0].length)).kind !== 'unknown' ? m[1] : null;
}

/** The active per-member key prefix. */
export function pcPrefix() { return `myb_pc_${_nsSeg}`; }

/** Per-member storage keys. MUTATED IN PLACE when the namespace changes, so every importer sees the new names. */
/** @type {{ rate:string, rates:string, code:string, sl:string, pgLoan:string, slPaidOff:string, pension:string, pensionOptOut:string, pensionTimeline:string, setup:string, ytdPay:string, ytdTax:string, grade:string, gradeFrom:string, gradeKept:string, gradeNote:string }} */
export const SK = {
    rate: '', rates: '', code: '', sl: '', pgLoan: '', slPaidOff: '', pension: '', pensionOptOut: '', pensionTimeline: '', setup: '', ytdPay: '', ytdTax: '', grade: '', gradeFrom: '', gradeKept: '', gradeNote: '',
};

/** Recompute the SK key strings from the active namespace. */
function _rebuildSK() {
    const p = pcPrefix();
    // RETIRED, still declared: `rate` and `rates` are never read (the rate is fixed by grade — invariant 8)
    // or written; legacy copies sit on devices, so the cea_ rename needs the names.
    SK.rate    = `${p}rate`;
    SK.rates   = `${p}rates`;
    SK.code    = `${p}code`;
    SK.sl      = `${p}sl`;      // undergraduate plan: 'none'|'plan1'|'plan2'|'plan4'|'plan5'
    SK.pgLoan  = `${p}pg_loan`; // separate Postgraduate Loan flag ('1' | absent) — repayable ALONGSIDE a plan
    SK.slPaidOff = `${p}sl_paid_off`; // the loans' stop: p.num of the FIRST payslip with no deduction ('' = still deducted). Not "repaid": a loan moved to direct debit stops too. Member-level, not per-tax-year
    // RETIRED, still declared: a member-level default nothing reads — each payslip keeps its own figure, else
    // takes its period default.
    SK.pension = `${p}pension`;
    // RETIRED, still DECLARED: '1' = not in the pension scheme. Nothing writes it; it is read as the spell it meant
    // until the timeline is kept, so deleting the declaration would strand a device that still has it. (Never an amount
    // of £0: a value equal to the period default stores as null, so it would erase itself.)
    SK.pensionOptOut = `${p}pension_optout`;
    // WHEN the member was in the pension scheme, as a list of changes (paycalc-pension.js). Not a flag: that
    // made the default £0 for every past payslip too.
    SK.pensionTimeline = `${p}pension_timeline`;
    SK.setup   = `${p}setup`;
    SK.ytdPay  = `${p}ytd_pay`;
    SK.ytdTax  = `${p}ytd_tax`;
    // 'roster' (the roster's dated grades — the default) or a chosen 'cea'|'ces', covering whole payslips from
    // `gradeFrom` on (paycalc-grade.js). A grade saved before dates existed is converted once (settingFromLegacy).
    SK.grade   = `${p}grade`;
    SK.gradeFrom = `${p}grade_from`;   // p.num of the first payslip a CHOSEN grade covers ('' / absent with 'roster')
    // The roster grade the member chose NOT to switch to when asked ('cea'|'ces', absent = never declined) —
    // paycalc-grade-setting.js → gradeToOffer.
    SK.gradeKept = `${p}grade_kept`;
    // The change of grade this device has shown its one-time note for: the change's first day, YYYY-MM-DD
    // (paycalc-grade.js → gradeChangeNote). A later change is a different day, so it shows.
    SK.gradeNote = `${p}grade_note`;
}
_rebuildSK(); // initialise to the unnamespaced (legacy) key names at module load

/** Activate the member's namespace (falsy name → the legacy keys). Idempotent. */
export function setPaycalcNamespace(/** @type {string=} */ memberName) {
    _nsSeg = memberName ? `${memberSlug(memberName)}_` : '';
    _rebuildSK();
}

/**
 * A FIRST Save is not a legacy set-up. `loadSettings` reads `setup` with no tax year marked as a member from
 * before the per-year marks, and takes every year already begun as checked. A first Save made while viewing a
 * year not yet begun marks none, so it must say here that the conversion is done.
 */
export function markNotLegacy() {
  const setup = lsGetChecked(SK.setup);
  if (setup.ok && !setup.value) paySetVerified(setupYearsKey(), '1');
}

/** The mark that `loadSettings` has stamped this member's tax years "checked" once. */
export function setupYearsKey() { return `${pcPrefix()}${SETUP_YEARS_MARKED}`; }

/** @param {number} pNum @returns {string} */
export function periodKey(pNum)   { return `${pcPrefix()}p${pNum}`; }

/**
 * Parse a raw saved-period JSON string. The one decoder:
 *   • null/empty → `{ data: null, error: false }` (never saved)
 *   • a period object → `{ data, error: false }`
 *   • malformed JSON or the wrong SHAPE → `{ data: null, error: true }` — the caller SURFACES it, never drops it
 *     silently from an estimate nor shows an empty payslip. Nothing here rewrites or deletes it.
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
 * Read + decode a saved period. A refused read is `error: true` ("something may be here"), never the empty
 * answer: otherwise the year's fill writes over that payslip and the totals count it as empty. `unread` tells a
 * refused read from a damaged record (`skippedAdvice`).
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
/** Opt-in flag: '1' = "add my HPP to the January take-home". @param {{ label:string }} ty @returns {string} */
export function hppIncKey(ty)     { return `${pcPrefix()}hpp_inc_${taxYearSlug(ty.label)}`; }
/**
 * HPP amount-source state `{ mode, exact }` (saveHppState): estimate from hours (default), a rough figure from
 * Taxable Pay, or the member's own figure. @param {{ label:string }} ty @returns {string}
 */
export function hppModeKey(ty)    { return `${pcPrefix()}hpp_mode_${taxYearSlug(ty.label)}`; }
/** Back-pay card state (one JSON blob), per tax year: the card follows the viewed payslip's award year.
 *  @param {{ label:string }} ty @returns {string} */
export function bpKey(ty)          { return `${pcPrefix()}bp_state_${taxYearSlug(ty.label)}`; }
/** @param {{ label:string }} ty @returns {string} */
export function ytdPayKey(ty)     { return `${pcPrefix()}ytd_pay_${taxYearSlug(ty.label)}`; }
/**
 * The payslip (internal period num) the year's Year to Date figures were copied from. The cumulative method
 * engages only on the payslip straight after it. @param {{ label:string }} ty @returns {string}
 */
export function ytdSrcKey(ty)     { return `${pcPrefix()}ytd_src_${taxYearSlug(ty.label)}`; }
/** @param {{ label:string }} ty @returns {string} */
export function ytdTaxKey(ty)     { return `${pcPrefix()}ytd_tax_${taxYearSlug(ty.label)}`; }

export { NOTICE_HPP_KEY };   // the Calendar's notice answers it too (storage-keys.js)

// ── DEVICE-LOCAL PAYSLIP ACTUALS ── The member's own real payslip figures by ISO payday, for the
// actual-vs-estimate comparison. ONLY in their own browser, never in a served file; seeded by the owner-only
// import in paycalc.html.
/** The active member's payslip-actuals storage key (namespaced → per-member). */
function payslipActualsKey() { return `${pcPrefix()}actuals`; }

/** The one developer account with the payslip-actuals overlay. @param {{name?:string}|null|undefined} member */
export function isActualsDev(member) { return member?.name === 'G. Miller'; }

/** The active member's payslip actuals. {} when none are stored, the JSON will not parse, or it is no map
 *  ("null", a number): calculate() indexes the answer.
 *  @returns {Record<string, any>} */
export function readPayslipActuals() {
    try { const map = JSON.parse(lsGet(payslipActualsKey()) || '{}'); return map && typeof map === 'object' ? map : {}; }
    catch { return {}; }
}

/**
 * Persist a payslip-actuals map (ISO payday → { gross, tax, ni, sl, net, varPay }). The answer is the
 * READ-BACK: `lsSet` drops a failed write silently.
 *  @param {Record<string, any>} map @returns {boolean} true only when stored and read back identical
 */
export function writePayslipActuals(map) {
    return paySetVerified(payslipActualsKey(), JSON.stringify(map || {}));
}

/** Delete the active member's payslip actuals. @returns {boolean} true only when a read afterwards finds nothing */
export function clearPayslipActuals() { return payDelVerified(payslipActualsKey()); }

// The migrations' own flags (`_settleFlag`: '1', or a list of leftovers to tidy).
const CEA_DONE_KEY = 'myb_pc_cea_migrated';                  // the `cea_` rename
const PENSION_PATCH_KEY = 'myb_pc_pension_v882_migrated';    // the v8.82 pension patch
const NS_DONE_KEY = 'myb_pc_ns_migrated';                    // the ownership question
const NS_CLAIM_KEY = 'myb_pc_ns_claim';                      // a pending "mine": { by: <slug>, keys: [<still to finish>] }

/**
 * Device-level `myb_pc_*` keys that must NOT be namespaced: migration guards and "seen" flags. Everything else
 * under the prefix is member data. Never carried by a backup either (paycalc-transfer.js): importing
 * `ns_migrated` onto a fresh device would suppress an ownership prompt it needs.
 */
const _ACTIVE_DEVICE_KEYS = [CEA_DONE_KEY, PENSION_PATCH_KEY, NOTICE_HPP_KEY, NS_DONE_KEY, NS_CLAIM_KEY];

/**
 * Device keys the app NO LONGER WRITES but which still sit on devices.
 *
 * RULE: retiring a feature that owned a device flag means MOVING its key here, never deleting it: an undeclared
 * key reads as unnamespaced member data and fires the "Is this your pay data?" prompt at members who have none.
 * `paycalc-key-parity.test.mjs` exempts these from its no-ghosts check.
 */
const _RETIRED_DEVICE_KEYS = [
    'myb_pc_pay_welcome_shown',   // the welcome lightbox
    'myb_pc_ytd_notice_shown',    // the Year to Date notice, run 1
    'myb_pc_ytd_notice_2_shown',  // and run 2
    'myb_pc_hpp_notice_2526_shown',   // the Holiday Pay Premium notice, run 1
    'myb_pc_hpp_notice_2526_2_shown', // run 2
    'myb_pc_hpp_notice_2526_3_shown', // run 3
    'myb_pc_hpp_notice_2526_4_shown', // and run 4
];

export const DEVICE_KEYS = new Set([..._ACTIVE_DEVICE_KEYS, ..._RETIRED_DEVICE_KEYS]);

/** The retired subset, for the parity guard. */
export const RETIRED_DEVICE_KEYS = new Set(_RETIRED_DEVICE_KEYS);

// ── LEFTOVER SOURCES — a copy that landed beside a source that would not go ── A copy that did not land leaves
// the flag unset and the migration runs again. A copy that LANDED beside a stuck source is done: withholding the
// flag would re-ask the ownership question and re-copy data the member has since deleted.
//
// So a flag is '1' (done) or a JSON list ("done, these keys still to remove"); readers only ask whether it is
// SET. A later load retries each listed key and NEVER copies. Exact keys, so data arriving later under a legacy
// name is never swept up.

/** A one-shot migration flag's value once nothing is left to tidy. */
const _FLAG_DONE = '1';

/**
 * Record a migration as finished.
 * @param {string} flagKey
 * @param {string[]} leftovers source keys whose value is safely elsewhere but which are still present
 * @returns {boolean} true when the flag reads back — the namespace claim is cleared only then
 */
function _settleFlag(flagKey, leftovers) {
    return lsSetVerified(flagKey, leftovers.length ? JSON.stringify(leftovers) : _FLAG_DONE);
}

/**
 * Retry removing a finished migration's listed leftovers. Removes only, never copies. A key `mayRemove` refuses
 * is dropped from the list untouched.
 * @param {string} flagKey
 * @param {(key: string) => boolean} mayRemove
 * @returns {string[]|null} the listed keys STILL present (empty when nothing is listed), or null when the flag
 *   could not be READ — never "nothing listed", so a caller that must not touch a listed key does nothing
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

// ── KEY MIGRATION ── Renames every cea_ key to myb_pc_. COPIES once per device; later loads only tidy leftovers.
/** @param {{ getPeriods: Function }} deps */
function _migrateCeaKeys({ getPeriods }) {
    // A flag that cannot be READ is not an absent flag: re-running the copy would restore a value the member has
    // since deleted. Do nothing this load.
    const done = lsGetChecked(CEA_DONE_KEY);
    if (!done.ok) return;
    if (done.value) { _tidyLeftovers(CEA_DONE_KEY, k => k.startsWith('cea_')); return; }

    // Every failed copy is counted and withholds the flag: `lsSet` swallows a storage error, so a bare
    // `lsSet; lsDel` would destroy the only copy. `lsMove` deletes only after reading the destination back.
    let _failed = 0;
    /** @type {string[]} */
    const _leftovers = [];
    const migrate = (/** @type {string} */ oldKey, /** @type {string} */ newKey) => {
        // "Could not read" is never "absent": it counts as a failed copy and nothing is touched.
        const src = lsGetChecked(oldKey);
        if (!src.ok) { _failed++; return; }
        const val = src.value;
        if (val === null) return;                                  // nothing here to move
        const dst = lsGetChecked(newKey);
        if (!dst.ok) { _failed++; return; }
        // The destination already holds a value: never written over. A source that will not go is a leftover,
        // not a failure.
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
    migrate('cea_pension_v882_migrated', PENSION_PATCH_KEY);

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

    // Done only if every value arrived: a device that could not write retries next load, its data intact.
    if (_failed === 0) _settleFlag(CEA_DONE_KEY, _leftovers);
    else console.warn(`[paycalc] CEA key migration deferred — ${_failed} value(s) could not be stored; nothing was deleted`);
}

// ── PER-MEMBER NAMESPACE MIGRATION ── Device-level, one-shot. Legacy unnamespaced data must NOT be silently
// assigned to whoever loads first: on a shared device it could be another member's. runMigrations only ACTIVATES
// the namespace; the member answers through resolveLegacyMigration ('mine' → move it in; 'fresh' → discard).
// NS_DONE_KEY is set once every value has REACHED the namespace, so the prompt appears at most once.
//
// THE CLAIM COMES FIRST. A "mine" whose copy failed part-way must not read like an unanswered question, or the
// next member's "mine" copies the first member's tax code (invariant 3). So "mine" records WHO answered and the
// keys claimed in NS_CLAIM_KEY, verified, before changing anything. While a claim stands nobody is asked and
// nothing moves for anybody else; the claimant's later loads finish the copy. It is cleared only once
// NS_DONE_KEY reads back. A claimant who never returns leaves the data unoffered: the safe direction.
//
// "COULD NOT READ" IS NEVER "ABSENT": every read that decides a write, delete or flag is checked
// (lsGetChecked / lsKeysChecked). On any uncertainty both values are left and nothing advances.

/**
 * A genuinely unnamespaced legacy pay key. Another member's namespaced data is NOT legacy, so it is never
 * offered, moved or cleared; nor is a kind this version does not know, which may be a former member's, written by a
 * later version. Every kind written before namespacing is known.
 *  @param {string} k @returns {boolean}
 */
function _isLegacyPayKey(k) {
    return k.startsWith('myb_pc_') && !DEVICE_KEYS.has(k) && keyOwnerSlug(k) === null
        && classifyPayKey(k.slice('myb_pc_'.length)).kind !== 'unknown';
}

/** A figure still under its first name, which `_migrateCeaKeys` could not finish renaming. @param {string} k */
const _isUnrenamed = (k) => k.startsWith('cea_');

/** Does the device hold legacy pay data? A failed enumeration answers false: nobody is asked about data
 *  nothing could list. */
function _hasUnnamespacedPaycalcData() {
    return lsKeysChecked().keys.some(_isLegacyPayKey);
}

/**
 * Where the ownership question stands. `ok` false: every caller changes nothing and asks nobody.
 * @returns {{ ok: boolean, done: boolean, claim: { by: string, keys: string[] } | null }}
 *   `done` the question is closed; `claim` an outstanding "mine" (an unparseable record is a claim by nobody:
 *   it blocks every member and resumes for none, the safe reading of somebody's data)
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
 * Move the listed legacy keys into member slug `seg`'s namespace. Idempotent: a moved key is skipped, a
 * populated destination never written over.
 * A key that cannot be moved, or a side that cannot be READ (it may be the only copy, or a newer value), is LEFT
 * and counted unfinished. A COPY THAT LANDED is not a failure even if its source would not go: that is a leftover.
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
 * Carry an outstanding claim forward: move what is left, then close the question or keep the claim. Asks nobody.
 * @param {{ by: string, keys: string[] }} claim
 */
function _continueClaim(claim) {
    if (!claim.by) return;                        // a claim by nobody — nothing to resume
    // The keys listed at the answer AND any legacy key this load's earlier steps have made (the Year to Date
    // re-home writes `…_2025_26`), else it is stranded unnamespaced. Only the claimant's data can be
    // unnamespaced while a claim stands.
    const now = lsKeysChecked();
    const keys = now.ok ? [...new Set([...claim.keys, ...now.keys.filter(_isLegacyPayKey)])] : claim.keys;
    claim = { ...claim, keys };
    const { ok, leftovers, remaining } = _moveLegacyToNamespace(claim.by, claim.keys);
    // A figure still under its `cea_` name (a rename that did not finish) is renamed on a later load: closed now, the
    // question would leave it under a name nobody owns. So the claim stands, and takes it then.
    if (ok && (!now.ok || now.keys.some(_isUnrenamed))) return;
    if (ok) {
        // The claim goes only once the closed question READS BACK, or the question reopens for the next member.
        if (_settleFlag(NS_DONE_KEY, leftovers)) lsDelVerified(NS_CLAIM_KEY);
        return;
    }
    // If this write fails the longer list stands: a later load re-checks finished keys, which is idempotent.
    if (remaining.length !== claim.keys.length) lsSetVerified(NS_CLAIM_KEY, JSON.stringify({ by: claim.by, keys: remaining }));
    console.warn('[paycalc] namespace migration deferred — some values could not be stored; nothing was deleted');
}

/**
 * Should this member be asked whether the device's shared pay data is theirs? Only when it exists and is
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
 * the namespace is activated. Once answered — or while ANOTHER member's claim stands — a call only activates the
 * namespace; the claimant's own call carries their claim forward.
 *  @param {string|undefined} memberName @param {'mine'|'fresh'} choice
 */
export function resolveLegacyMigration(memberName, choice) {
    if (choice !== 'mine' && choice !== 'fresh') return;   // unknown choice — leave undecided
    const seg = memberSlug(memberName);
    setPaycalcNamespace(memberName);
    // ANSWERED ONCE, FOR THE DEVICE: a stale tab's prompt, or a caller that skipped hasPendingLegacyMigration,
    // must not move claimed data into a second namespace.
    const state = _ownershipState();
    if (!state.ok || state.done) return;
    if (state.claim) {                            // the first answer stands, whatever this one says
        if (seg && state.claim.by === seg) _continueClaim(state.claim);
        return;
    }
    // A list that could not be read is not an empty one: closing the question over it would leave unseen data
    // claimed by nobody.
    const listed = lsKeysChecked();
    if (!listed.ok) return;
    const keys = listed.keys.filter(k => _isLegacyPayKey(k) || (choice === 'fresh' && _isUnrenamed(k)));   // "delete it" is all of it
    if (choice === 'fresh') {
        // The guard is set even when a delete fails: the data stays, the safe direction, and the flag lists it
        // for a later load to remove without asking (_tidyLeftovers).
        _settleFlag(NS_DONE_KEY, keys.filter(k => !lsDelVerified(k)));
        return;
    }
    if (!seg) return;                             // nobody to claim it for
    // THE CLAIM BEFORE ANY CHANGE, verified; if it will not hold, nothing moves and the question stays open.
    if (!lsSetVerified(NS_CLAIM_KEY, JSON.stringify({ by: seg, keys }))) {
        lsDelVerified(NS_CLAIM_KEY);
        console.warn('[paycalc] namespace migration not started — the claim could not be recorded; nothing was changed');
        return;
    }
    _continueClaim({ by: seg, keys });
}

/**
 * On the claimant's own load, carry an outstanding "mine" forward without asking; anybody else's load leaves it.
 * A claim beside a closed question is tidied.
 * @param {string|undefined} memberName the member signed in on this load
 */
function _resumeLegacyClaim(memberName) {
    const state = _ownershipState();
    if (!state.ok) return;
    if (state.done) { if (lsGetChecked(NS_CLAIM_KEY).value !== null) lsDelVerified(NS_CLAIM_KEY); return; }
    const seg = memberSlug(memberName);
    if (state.claim && seg && state.claim.by === seg) _continueClaim(state.claim);
}

// ── ALL DATA MIGRATIONS ── The key prefix migration runs first, so the rest read the new names.

/**
 * The tax year pre-per-year figures belong to, by LABEL — never TAX_YEARS[0], so adding or retiring a year
 * cannot move where they land.
 */
const LEGACY_TAX_YEAR = Object.freeze({ label: '2025/26' });

/**
 * Re-home one legacy value under its per-year key: written only where the destination is empty, the source
 * removed only once the destination holds a value. The destination is read CHECKED: an unreadable one taken as
 * empty lets an older figure overwrite a newer, so both are left for a later load.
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
 * Re-home the MEMBER-LEVEL Year to Date pair (`SK.ytdPay` / `SK.ytdTax`, from before figures were kept per tax
 * year) under whichever namespace `SK` names now. One half unreadable: neither moves this load. Each half moves
 * only when ITS OWN source exists: writing `''` for an absent half makes a phantom legacy key, enough on its own
 * to raise the ownership question. Data-gated and idempotent; it runs twice per load (see runMigrations).
 * @param {Set<string>} skip sources listed as an answered question's leftovers — removed, never copied
 */
function _rehomeMemberLevelYtd(skip) {
    const pay = lsGetChecked(SK.ytdPay);
    const tax = lsGetChecked(SK.ytdTax);
    if (!pay.ok || !tax.ok) return;
    // Each source goes only once its destination reads back: a figure lost to a swallowed storage error shows
    // only as a wrong take-home.
    if (pay.value !== null && !skip.has(SK.ytdPay)) _rehomeLegacyValue(SK.ytdPay, ytdPayKey(LEGACY_TAX_YEAR), pay.value);
    if (tax.value !== null && !skip.has(SK.ytdTax)) _rehomeLegacyValue(SK.ytdTax, ytdTaxKey(LEGACY_TAX_YEAR), tax.value);
}

/**
 * getPensionDefault and getLoggedMember are passed in because their modules import this one (a cycle).
 * @param {{ getPeriods: Function, getLoggedMember: Function, getPensionDefault: Function }} deps
 */
export function runMigrations({ getPeriods, getLoggedMember, getPensionDefault }) {
    _migrateCeaKeys({ getPeriods });

    // The ownership question's leftovers are tidied BEFORE the re-homes below. A key that "No — delete it" could
    // not remove would otherwise be re-homed to a per-year name the list does not hold, so a figure the member
    // chose to discard would survive, unowned. A listed key that STILL will not go is skipped by the re-home, and
    // a flag that cannot be read skips it this load.
    const _nsLeftovers = _tidyLeftovers(NS_DONE_KEY, k => _isLegacyPayKey(k) || _isUnrenamed(k));

    // Legacy global Year to Date values → per-year keys.
    if (_nsLeftovers) _rehomeMemberLevelYtd(new Set(_nsLeftovers));

    // Legacy global hppActual → its per-year key.
    const legacyHppActual = lsGetChecked('cea_hpp_actual');
    if (legacyHppActual.ok && legacyHppActual.value) {
        _rehomeLegacyValue('cea_hpp_actual', hppActualKey(LEGACY_TAX_YEAR), legacyHppActual.value);
    }

    // Two-part pension patch.
    // Part A — rate cut-over: a period with payday ≥ 8 May 2026 and exactly the old default £154.77 becomes
    // £147.36; custom values untouched.
    // Part B — joining period: a midnight ANCHOR_DATE once pro-rated 13/28, not 14/28, so the auto-saved £71.86,
    // £68.42 and £77.39 become £73.68 — fingerprint values no one would type.
    const _v882Marker = lsGetChecked(PENSION_PATCH_KEY);
    if (_v882Marker.ok && !_v882Marker.value) {
        const _pensionCutover = new Date(2026, 4, 8);
        const _member = getLoggedMember();
        const _joiningP = _member?.startDate
            ? getPeriods().find((/** @type {Period} */ p) => _member.startDate > p.start && _member.startDate <= p.cutoff)
            : null;

        // A MARKER IS A PROMISE THAT THE WORK IS DONE: it stamps once, so it waits for every intended write to be
        // VERIFIED (`lsSet` swallows failures) and every period to be read. Re-running is safe: every branch
        // matches a specific stale value.
        let _v882Complete = true;
        getPeriods().forEach((/** @type {Period} */ p) => {
            // CHECKED: a period that could not be read is not a period never saved.
            const read = lsGetChecked(periodKey(p.num));
            if (!read.ok) { _v882Complete = false; return; }
            const raw = read.value;
            if (!raw) return;
            try {
                const d = JSON.parse(raw);
                if (!isSavedPeriodShape(d)) return;   // a stored `null` or list holds no pension to correct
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
                // It may hold the very figure this patch exists to fix, so it must not count as done.
                _v882Complete = false;
                console.warn('[paycalc-migrations] pension patch failed for period', p.num, e);
            }
        });
        if (_v882Complete) lsSet(PENSION_PATCH_KEY, '1');
    }

    // Per-member namespacing runs LAST, after the legacy data is normalised. It only ACTIVATES the namespace:
    // paycalc-app.js then asks (hasPendingLegacyMigration / resolveLegacyMigration).
    const _nsMember = getLoggedMember();
    // A "mine" whose copy did not finish is carried forward, on the claimant's load only, without asking again.
    _resumeLegacyClaim(_nsMember?.name);
    setPaycalcNamespace(_nsMember?.name);

    // The member-level Year to Date pair again, now UNDER THE NAMESPACE: an old backup carries `myb_pc_ytd_pay`,
    // which the restore re-keys to `myb_pc_<me>_ytd_pay`, a key nothing reads — the card would open blank. So does
    // a "mine" that moved a pair the first pass could not read. It never writes over a per-year figure.
    if (memberSlug(_nsMember?.name)) _rehomeMemberLevelYtd(new Set());

    // The single back-pay blob (myb_pc_<slug>_bp_state) → its award year's key, after the namespace is active. It can
    // carry a rate the member typed: one that names no year, or will not read, is KEPT where it is.
    const _oldBpKey = `${pcPrefix()}bp_state`;
    const _oldBp = lsGetChecked(_oldBpKey).value;
    let _bpYear;
    try { _bpYear = JSON.parse(_oldBp ?? 'null')?.year; } catch { /* unreadable: kept */ }
    if (_oldBp && /^\d{4}\/\d{2}$/.test(_bpYear)) _rehomeLegacyValue(_oldBpKey, bpKey({ label: _bpYear }), _oldBp);
}
