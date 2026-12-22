// @ts-check
/**
 * paycalc-inventory.js — what a stored pay key IS, and what a set of them adds up to.
 *
 * Owns: the classification of every `pcPrefix()` key into a KIND, and the member-facing inventory built from
 * that (payslips, tax years, which features have figures saved).
 * Does NOT own: the key BUILDERS (paycalc-migrations.js / paycalc-settings.js / paycalc-roster-hint.js), the
 * backup format (paycalc-transfer.js), or any DOM (paycalc-transfer-card.js).
 * Edit here for: a new key kind, or how an inventory is worded.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * A hand-written list of key types silently under-counts (a backup "holding 1 tax year" when it holds two):
 * **a hand-maintained list restating a fact that lives somewhere else**. So there is a single classifier
 * plus a parity test that drives the REAL key builders (`periodKey`, `hppActualKey`, `settingsKey`,
 * `snapKey`, …) and asserts every key they produce lands on a known kind. A key type added later fails that
 * test instead of quietly falling out of a count.
 *
 * ── THE THREE RULES ────────────────────────────────────────────────────────────────────────────
 *
 * 1. **An unrecognised key is `unknown`, never dropped and never guessed.** A backup from a later app version
 *    carries kinds this one has never heard of, and they must survive the round trip untouched.
 *    Classification is for DESCRIBING, never for filtering: nothing here decides what is carried.
 *
 * 2. **Only a kind declared `structured` is ever JSON-parsed.** `code` holds a tax code (`1257L`) and `rate`
 *    holds `21.49`; parsing them to test for damage would report every healthy device as corrupt.
 *
 * 3. **A tax year is anchored `\d{4}_\d{2}` at the END of the tail.** `setup_years_migrated` is a `setup_*`
 *    key that is not a year, and `ytd_pay` (member-level, pre-per-year) is a prefix of `ytd_pay_2026_27`.
 *    Longest-match-first ordering plus the anchor keeps those three apart.
 */

import { pensionTimelineReadable } from './paycalc-pension.js';
import { isDataEmpty, hasSavedComparison } from './paycalc-format.js';

/**
 * The kinds, in the order a member would want them read back. Each entry declares:
 *   `test`       — a predicate on the key TAIL (the part after `pcPrefix()`)
 *   `label`      — how the group is named on screen, already plural-neutral
 *   `structured` — true when the stored value is a JSON blob, so the damage preflight may parse it; or a
 *                  PREDICATE on the tail for a mixed kind (`pension`: an amount, a retired boolean and the
 *                  JSON `pension_timeline`; `hpp`: three figures and the JSON `hpp_mode_<year>`), which
 *                  keeps the exceptions in this one table rather than in a second list beside it.
 *
 * Order matters: the first match wins, so the per-year forms sit above their member-level namesakes
 * (`ytd_pay_2026_27` before `ytd_pay`). The pre-per-year keys stay readable on a device that has not run
 * their migration, and a backup taken there carries them. There is no `perYear` flag: `taxYearOf` answers
 * that from the tail, and a second declaration of the same fact is the shape of the bug this module exists to
 * end.
 *
 * @type {{ id: string, label: string, test: (tail: string) => boolean,
 *          structured?: boolean | ((tail: string) => boolean) }[]}
 */
export const KEY_KINDS = [
    { id: 'payslip',  label: 'payslip figures',          structured: true, test: t => /^p\d+$/.test(t) },
    { id: 'snapshot', label: 'figures filled from your calendar', structured: true, test: t => /^snap_\d+$/.test(t) },
    { id: 'hpp',      label: 'Holiday Pay Premium', structured: t => t.startsWith('hpp_mode_'),
                                                                           test: t => /^hpp_(est|actual|inc|mode)_\d{4}_\d{2}$/.test(t) },
    { id: 'backpay',  label: 'back pay',                 structured: true, test: t => /^bp_state(_\d{4}_\d{2})?$/.test(t) },
    { id: 'ytd',      label: 'Year to Date figures',                       test: t => /^ytd_(pay|tax|src)_\d{4}_\d{2}$/.test(t) || /^ytd_(pay|tax)$/.test(t) },
    { id: 'yearSetup',label: 'tax year setup',                             test: t => /^setup_\d{4}_\d{2}$/.test(t) },
    { id: 'pension',  label: 'pension', structured: t => t === 'pension_timeline',
                                                                           test: t => /^pension(_optout|_timeline)?$/.test(t) },
    { id: 'actuals',  label: 'payslip comparison',       structured: true, test: t => t === 'actuals' },
    { id: 'settings', label: 'your settings',                              test: t => /^(rate|rates|grade|grade_from|grade_kept|grade_note|code|sl|pg_loan|sl_paid_off|setup|setup_years_migrated)$/.test(t) },
];

/** Resolve a kind's `structured` flag, which may be a predicate on the tail. */
function isStructured(/** @type {any} */ hit, /** @type {string} */ tail) {
    if (!hit || !hit.structured) return false;
    return typeof hit.structured === 'function' ? hit.structured(tail) : true;
}

/**
 * Is this parsed value the SHAPE of a saved payslip period? One plain object of fields — never an array, a
 * string, a number or `null`, every one of which is valid JSON. The ONE check, asked by the Pay screen's
 * reader (`parseSavedPeriod`, paycalc-migrations.js) and by the damage preflight below, so the two cannot
 * disagree about a period (a `[]` once passed both as "nothing saved"). Scoped to the period record: other
 * structured kinds may legitimately hold a list.
 * @param {unknown} value the result of `JSON.parse` on a stored period
 * @returns {boolean}
 */
export function isSavedPeriodShape(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** `bp_state_2026_27` → `2026/27`. Returns '' when the tail carries no year. */
function taxYearOf(/** @type {string} */ tail) {
    const m = /_(\d{4})_(\d{2})$/.exec(tail);
    return m ? `${m[1]}/${m[2]}` : '';
}

/**
 * Classify one key tail. The single authority — `summarise`, the inventory and the damage
 * preflight all ask this, so they can never disagree about what a key is.
 *
 * @param {string} tail the key with `pcPrefix()` already removed
 * @returns {{ kind: string, label: string, taxYear: string, period: number|null, structured: boolean }}
 */
export function classifyPayKey(tail) {
    const hit = KEY_KINDS.find(k => k.test(tail));
    const period = /^(?:p|snap_)(\d+)$/.exec(tail);
    return {
        kind: hit ? hit.id : 'unknown',
        label: hit ? hit.label : 'something this version does not recognise',
        taxYear: taxYearOf(tail),
        period: period ? Number(period[1]) : null,
        structured: isStructured(hit, tail),
    };
}

/**
 * Name ONE entry the way a message about it should read — "payslip 16", "back pay 2026/27" — rather than by
 * its storage key. The payslip number is the app's internal period number, not the printed P-number, so it is
 * only the FALLBACK for a payslip: a member reads it as a P-number and cannot find it, so a message about one
 * the period grid holds names it by payday (paycalc-transfer.js → `nameOfEntry`, which comes here otherwise),
 * a grid this module has no business holding.
 *
 * @param {string} tail
 * @returns {string}
 */
export function describePayKey(tail) {
    const c = classifyPayKey(tail);
    if (c.kind === 'payslip')  return `payslip ${c.period}`;
    if (c.kind === 'snapshot') return `figures filled from your calendar for payslip ${c.period}`;
    if (tail === 'pension_timeline') return 'your pension history';
    return c.taxYear ? `${c.label} ${c.taxYear}` : c.label;
}

/**
 * The keys worth telling a member about: those that hold something. Saving Your Settings writes its empty boxes too ("" for
 * a Year to Date figure, "[]" for a pension never changed), and counted they were listed as figures nobody had entered;
 * so is a payslip saved with nothing in it (its entries cleared again). A DAMAGED payslip counts: it held something.
 * For the WORDS only — a backup still carries every key.
 * @param {string[]} keys @param {string} prefix `pcPrefix()` @param {(key: string) => string|null} read
 */
export const keysWithFigures = (keys, prefix, read) => keys.filter(k => {
    const raw = read(k);
    return !['', '[]', null, undefined].includes(raw)
        && !(classifyPayKey(k.slice(prefix.length)).kind === 'payslip' && _savedEmpty(/** @type {string} */ (raw)));
});

/** A readable payslip record with no entries, no pension of its own and no payslip figures. @param {string} raw */
function _savedEmpty(raw) {
    let d;
    try { d = JSON.parse(raw); } catch { return false; }
    return isSavedPeriodShape(d) && isDataEmpty(d) && !hasSavedComparison(d) && d.pension == null;
}

/**
 * What a set of keys adds up to, in the terms the card speaks. `taxYears` is a sorted LIST, not a count:
 * naming 2025/26 and 2026/27 answers "is my old year in here?" — the reason somebody opens this card before
 * switching phones.
 *
 * @param {string[]} keys full keys, all under `prefix`
 * @param {string} prefix `pcPrefix()`
 * @returns {{ periods: number, taxYears: string[], groups: {id:string,label:string,count:number}[],
 *             unknown: number, keys: number }}
 */
export function inventoryOf(keys, prefix) {
    /** @type {Map<string,{id:string,label:string,count:number}>} */
    const groups = new Map();
    const years = new Set();
    let periods = 0, unknown = 0;

    for (const k of keys) {
        const c = classifyPayKey(k.slice(prefix.length));
        if (c.kind === 'payslip') periods++;
        if (c.kind === 'unknown') unknown++;
        if (c.taxYear) years.add(c.taxYear);
        const g = groups.get(c.kind) || { id: c.kind, label: c.label, count: 0 };
        g.count++;
        groups.set(c.kind, g);
    }

    // Group order follows KEY_KINDS, so the reading order is stable between devices and runs.
    const order = KEY_KINDS.map(k => k.id).concat('unknown');
    return {
        periods,
        taxYears: [...years].sort(),
        groups: [...groups.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)),
        unknown,
        keys: keys.length,
    };
}

/**
 * Which of the STRUCTURED entries will not parse into the object (or list) their reader expects. Parsing
 * alone is not enough: `null` and a bare number are valid JSON, and an object-reader cannot use either
 * (`JSON.parse('null').mode` throws).
 *
 * ── WHY THIS REPORTS RATHER THAN REFUSES ───────────────────────────────────────────────────────
 *
 * A backup is often the member's ONLY copy — a new phone, a cleared browser, a changed web address — so
 * refusing the whole file over one unparseable payslip hands them nothing, while the damage is recoverable
 * and VISIBLE once restored (`parseSavedPeriod` surfaces a corrupt period rather than dropping it). So the
 * member is told which figures did not survive, and decides. A structurally wrong FILE is still refused
 * outright by `validateBackup`: unreadable JSON, a foreign format, a non-string value, a key that is not
 * ours.
 *
 * @param {Record<string,string>} entries
 * @param {string} prefix the entries' OWN prefix (the source namespace, pre-rekeying)
 * @returns {{ key: string, tail: string, label: string }[]}
 */
export function damagedEntries(entries, prefix) {
    /** @type {{ key: string, tail: string, label: string }[]} */
    const bad = [];
    for (const [k, v] of Object.entries(entries)) {
        const tail = k.slice(prefix.length);
        const c = classifyPayKey(tail);
        if (!c.structured) continue;
        let usable = false;
        try {
            const parsed = JSON.parse(v);
            // A payslip period is an OBJECT, never a list (isSavedPeriodShape), and a pension timeline is what its
            // own reader takes whole — unusable, it restored as "always in the scheme". Other kinds may be either.
            usable = c.kind === 'payslip' ? isSavedPeriodShape(parsed)
                : tail === 'pension_timeline' ? pensionTimelineReadable(v) : parsed !== null && typeof parsed === 'object';
        } catch { /* unreadable */ }
        if (!usable) bad.push({ key: k, tail, label: describePayKey(tail) });
    }
    return bad;
}

/**
 * The inventory as lines a member reads. Pure so the wording is testable without a DOM.
 *
 * @param {ReturnType<typeof inventoryOf>} inv
 * @returns {string[]}
 */
export function inventoryLines(inv) {
    /** @type {string[]} */
    const lines = [];
    if (inv.periods) lines.push(`${plural(inv.periods, 'payslip')} of entered figures`);
    if (inv.taxYears.length) lines.push(capitalise(taxYearsPhrase(inv.taxYears)));
    for (const g of otherGroups(inv)) {
        lines.push(g.id === 'unknown'
            ? `${unknownPhrase(g.count)} (they will be carried across unchanged)`
            : capitalise(g.label));
    }
    return lines;
}

/**
 * The same inventory in ONE line and a chip — Settings' Pay Calculator Data card. It reads every kind, in the
 * phrases `inventoryLines` shares, so the two cards cannot describe one device differently: counting payslips
 * and tax years alone told a member holding only pension history or back pay "None saved", and hid the
 * Install card's "copy your figures first" step from the one person it was for.
 *
 * @param {ReturnType<typeof inventoryOf>} inv
 * @returns {{ any: boolean, line: string, chip: string }} `any` — is anything stored at all (an
 *   unrecognised key counts: a backup carries it); `line` — what is stored, "" when nothing is;
 *   `chip` — the one datum for the collapsed header.
 */
export function inventorySummary(inv) {
    const parts = [];
    if (inv.periods) parts.push(plural(inv.periods, 'payslip'));
    if (inv.taxYears.length) parts.push(taxYearsPhrase(inv.taxYears));
    for (const g of otherGroups(inv)) parts.push(g.id === 'unknown' ? unknownPhrase(g.count) : g.label);
    const any = inv.keys > 0;
    const chip = inv.periods ? plural(inv.periods, 'payslip')
        : inv.taxYears.length ? plural(inv.taxYears.length, 'tax year')
        : any ? 'Saved' : 'None saved';
    return { any, line: capitalise(parts.join(' · ')), chip };
}

// ── The phrases both readings share ────────────────────────────────────────────────────────────
/** "1 payslip", "2 payslips". @param {number} n @param {string} w */
function plural(n, w) { return `${n} ${w}${n === 1 ? '' : 's'}`; }
/** @param {string} s */
function capitalise(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
/** "a", "a and b", "a, b and c" — a bare join reads as "2025/26 and 2026/27 and 2027/28" the moment a
 *  third tax year exists, which it will every April. @param {string[]} xs */
function list(xs) { return xs.length < 2 ? (xs[0] || '') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`; }
/** "tax year 2026/27", "tax years 2025/26 and 2026/27". @param {string[]} years */
function taxYearsPhrase(years) { return `tax ${years.length === 1 ? 'year' : 'years'} ${list(years)}`; }
/** @param {number} n */
function unknownPhrase(n) { return `${plural(n, 'item')} this version does not recognise`; }
/**
 * The kinds named by their own label. Payslips and tax years are stated in their own terms first;
 * naming their key counts again would be the card talking about storage instead of about pay.
 * @param {ReturnType<typeof inventoryOf>} inv
 */
function otherGroups(inv) { return inv.groups.filter(g => g.id !== 'payslip' && g.id !== 'yearSetup'); }
