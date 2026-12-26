// @ts-check
/**
 * paycalc-inventory.js — what a stored pay key IS, and what a set of them adds up to.
 *
 * Owns: the classification of every `pcPrefix()` key into a KIND, whether it is only the app's own, and the member-facing
 *   inventory built from it.
 * Does NOT own: the key BUILDERS (paycalc-migrations.js / paycalc-settings.js / paycalc-roster-hint.js), the backup
 * format (paycalc-transfer.js), or any DOM (paycalc-transfer-card.js).
 *
 * One classifier, because a second hand-written list of key types under-counts. A parity test drives the REAL key
 * builders and fails when a key they produce lands on no known kind.
 *
 * THE THREE RULES
 * 1. **An unrecognised key is `unknown`, never dropped and never guessed.** A backup from a later version carries kinds
 *    this one has never heard of, and they must survive the round trip untouched. Classification DESCRIBES, never
 *    filters.
 * 2. **Only a kind declared `structured` is ever JSON-parsed.** `code` holds `1257L` and `rate` holds `21.49`; parsing
 *    them to test for damage would report every healthy device as corrupt.
 * 3. **A tax year is anchored `\d{4}_\d{2}` at the END of the tail.** `SETUP_YEARS_MARKED` is a `setup_*` key that is
 *    not a year, and `ytd_pay` is a prefix of `ytd_pay_2026_27`.
 */

import { pensionTimelineReadable } from './paycalc-pension.js';
import { isDataEmpty, hasSavedComparison, listWords, plural } from './paycalc-format.js';

/** The tail of the mark that a member's tax years were stamped "checked", once (paycalc-migrations.js → setupYearsKey). */
export const SETUP_YEARS_MARKED = 'setup_years_migrated';

/**
 * The kinds, in the order a member would want them read back. Each entry declares:
 *   `test`       — a predicate on the key TAIL (the part after `pcPrefix()`)
 *   `label`      — how the group is named on screen, already plural-neutral
 *   `structured` — true when the value is a JSON blob, so the damage preflight may parse it; or a PREDICATE on the tail
 *                  for a mixed kind (`pension`, `hpp`), which keeps the exceptions in this one table.
 *
 * The first match wins, so the per-year forms sit above their member-level namesakes. The pre-per-year keys stay
 * readable: a device that has not run their migration, and a backup taken there, still carry them.
 *
 * @type {{ id: string, label: string, test: (tail: string) => boolean,
 *          structured?: boolean | ((tail: string) => boolean) }[]}
 */
export const KEY_KINDS = [
    { id: 'payslip',  label: 'payslip figures',          structured: true, test: t => /^p\d+$/.test(t) },
    { id: 'snapshot', label: 'figures filled from your calendar', structured: true, test: t => /^snap_\d+$/.test(t) },
    { id: 'hpp',      label: 'Holiday Pay Premium', structured: t => t.startsWith('hpp_mode_'),
                                                                           test: t => /^hpp_(est|actual|inc|mode)_\d{4}_\d{2}$/.test(t) || t === 'hpp_actual' },
    { id: 'backpay',  label: 'back pay',                 structured: true, test: t => /^bp_state(_\d{4}_\d{2})?$/.test(t) },
    { id: 'ytd',      label: 'Year to Date figures',                       test: t => /^ytd_(pay|tax|src)_\d{4}_\d{2}$/.test(t) || /^ytd_(pay|tax)$/.test(t) },
    { id: 'yearSetup',label: 'tax year setup',                             test: t => /^setup_\d{4}_\d{2}$/.test(t) },
    { id: 'pension',  label: 'pension', structured: t => t === 'pension_timeline',
                                                                           test: t => /^pension(_optout|_timeline)?$/.test(t) },
    { id: 'actuals',  label: 'payslip comparison',       structured: true, test: t => t === 'actuals' },
    { id: 'settings', label: 'your settings',                              test: t => /^(rate|rates|grade|grade_from|grade_kept|grade_note|code|sl|pg_loan|sl_paid_off|setup)$/.test(t) || t === SETUP_YEARS_MARKED },
];

/** Resolve a kind's `structured` flag, which may be a predicate on the tail. */
function isStructured(/** @type {any} */ hit, /** @type {string} */ tail) {
    if (!hit || !hit.structured) return false;
    return typeof hit.structured === 'function' ? hit.structured(tail) : true;
}

/**
 * Is this parsed value the SHAPE of a saved payslip period? One plain object, never an array, a string, a number or
 * `null`, all valid JSON. The ONE check, asked by the Pay screen's reader (`parseSavedPeriod`) and the damage preflight
 * below, so the two cannot disagree. Periods only: other structured kinds may hold a list.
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
 * Classify one key tail. The single authority, so no two readers can disagree about what a key is.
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

/** The app's own marks and workings, the premium it works out (`keepYearFigure`) among them: losing one loses nothing
 *  anybody entered. Not a DATE a member picks, though the app can fill it first: the payslip a grade starts from, or the
 *  one the Year to Date figures came from. Losing either re-prices payslips. A NEW KEY JOINS THIS OR DOES NOT BY DECISION: the test names every one the app builds. */
const APPS_OWN = /^(setup.*|snap_\d+|hpp_est_.*|grade_(kept|note))$/;

/**
 * Is this entry only the app's own? A premium's choice is, until it is not the default or holds a typed figure.
 * @param {string} tail @param {string} value @returns {boolean}
 */
export function isAppsOwn(tail, value) {
    if (!tail.startsWith('hpp_mode_')) return APPS_OWN.test(tail);
    try { const s = JSON.parse(value); return !s.exact && (s.mode ?? 'hours') === 'hours'; } catch { return false; }
}

/** Does the page write this again by itself on its next load? Then a difference in it is none between two copies.
 *  @param {string} tail @returns {boolean} */
export const isRewritten = tail => tail === SETUP_YEARS_MARKED || tail.startsWith('hpp_est_');

/**
 * Name ONE entry the way a message about it should read ("payslip 16", "back pay 2026/27"). The number is the app's
 * internal period number, which a member would misread as a P-number, so it is only the FALLBACK: paycalc-transfer.js →
 * `nameOfEntry` names a payslip by payday where it can.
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
 * The keys worth telling a member about: those that hold something. Saving Your Settings writes its empty boxes too
 * ("", "[]"), and a payslip can be saved with nothing in it. A DAMAGED payslip counts: it held something.
 * For the WORDS only: a backup still carries every key.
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
 * What a set of keys adds up to. `taxYears` is a sorted LIST, not a count: naming the years answers "is my old year in
 * here?", the reason somebody opens this card before switching phones.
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

    // Group order follows KEY_KINDS, so it is stable between devices.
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
 * Which of the STRUCTURED entries will not parse into the object (or list) their reader expects. Parsing alone is not
 * enough: `null` and a bare number are valid JSON that an object-reader cannot use.
 *
 * REPORTS RATHER THAN REFUSES: a backup is often the member's ONLY copy, and damage is visible once restored, so the
 * member is told which figures did not survive, and decides. A structurally wrong FILE is still refused by
 * `validateBackup`.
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
            // A period is an OBJECT, never a list, and a pension timeline is what its own reader takes whole: unusable,
            // it would restore as "always in the scheme". Other kinds may be either.
            usable = c.kind === 'payslip' ? isSavedPeriodShape(parsed)
                : tail === 'pension_timeline' ? pensionTimelineReadable(v) : parsed !== null && typeof parsed === 'object';
        } catch { /* unreadable */ }
        if (!usable) bad.push({ key: k, tail, label: describePayKey(tail) });
    }
    return bad;
}

/**
 * The inventory as lines a member reads. Pure.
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
 * The same inventory in ONE line and a chip, for Settings' Pay Calculator Data card. It reads EVERY kind, in the
 * phrases `inventoryLines` shares: a member holding only pension history or back pay must never read "None saved".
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

// ── The phrases both readings share ──
/** @param {string} s */
function capitalise(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
/** "tax year 2026/27", "tax years 2025/26 and 2026/27". @param {string[]} years */
function taxYearsPhrase(years) { return `tax ${years.length === 1 ? 'year' : 'years'} ${listWords(years)}`; }
/** @param {number} n */
function unknownPhrase(n) { return `${plural(n, 'item')} this version does not recognise`; }
/**
 * The kinds named by their own label: payslips and tax years are already stated in their own terms.
 * @param {ReturnType<typeof inventoryOf>} inv
 */
function otherGroups(inv) { return inv.groups.filter(g => g.id !== 'payslip' && g.id !== 'yearSetup'); }
