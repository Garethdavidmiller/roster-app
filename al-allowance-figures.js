// @ts-check
/**
 * al-allowance-figures.js — the year's leave allowances taken from the clerks' sheet (Firestore
 * `alAllowances`), as this page has read them. Pure and import-free: what it holds is handed in by a
 * reader (al-allowance-read.js on the Calendar and Admin, the leave sheet's check on Operations), and
 * `getALEntitlement` (al-contract.js) asks it, so no surface needs a figure passed through it by hand.
 *
 * Owns: the figures this page holds, the shape a stored figure must have, its document id, and how the
 *   leave sheet's log names one a Save set and what its Undo does with it (`allowanceEntry`, `undoAllowanceStep`).
 * Does NOT own: reading them (al-allowance-read.js; al-leave-save.js for the leave sheet's check), or
 *   what a figure means — al-contract.js applies it, al-entitlement.js explains it.
 *
 * ── WHY A HELD SET, NOT AN ARGUMENT (owner, 30 Nov 2026) ────────────────────────────────────────
 *
 * The allowance is asked for in a chain: a year's figure decides whether the Boxing Day before was
 * spent that December, and so back to the first Christmas the rules apply to (al-entitlement.js →
 * `boxingDayLieuYear`). Threading a lookup through every call of `entitlementFor` would touch every
 * surface that draws a balance, and one forgotten argument would quietly read the code's figure. So the
 * one function that decides a contract figure asks this module, and every surface gets the stored
 * figure by loading it, not by passing it. Loaded nothing — offline, a failed read, a test — and every
 * answer is exactly the code's, as before.
 *
 * ── A FIGURE THAT IS NOT WHOLE IS NO FIGURE ─────────────────────────────────────────────────────
 *
 * `allowanceRow` takes only what the rules let in (firestore.rules → alAllowances): a member's name, a
 * year 2025–2035, a whole number of days 0–60, `source: 'leave_sheet'`. Anything else — a test's seeded
 * override row, a hand-edited document — is ignored, so it can never become somebody's allowance.
 */

/** The years a stored figure may be for — firestore.rules' bounds. */
export const ALLOWANCE_YEARS = Object.freeze({ first: 2025, last: 2035 });
/** The most days a stored figure may hold — firestore.rules' bound. */
export const ALLOWANCE_MAX = 60;

/** @type {Map<string, number>} "<year>_<name>" → whole days */
let _figures = new Map();

/**
 * The document id of a member's figure for a year: "<year>_<memberName>", as the rules require.
 * @param {number|string} year @param {string} name @returns {string}
 */
export const allowanceDocId = (year, name) => `${Number(year)}_${name}`;

/**
 * A stored figure as the rules accept it, or null for anything else (header).
 * @param {any} row @returns {{ memberName: string, year: number, allowance: number }|null}
 */
export function allowanceRow(row) {
    if (!row || typeof row.memberName !== 'string' || row.memberName.length < 3) return null;
    const { year, allowance } = row;
    if (!Number.isInteger(year) || year < ALLOWANCE_YEARS.first || year > ALLOWANCE_YEARS.last) return null;
    if (!Number.isInteger(allowance) || allowance < 0 || allowance > ALLOWANCE_MAX) return null;
    if (row.source !== 'leave_sheet') return null;
    return { memberName: row.memberName, year, allowance };
}

/**
 * The stored figure for a member and year, or null when this page holds none.
 * @param {string|undefined} name @param {number|string} year @returns {number|null}
 */
export function storedAllowance(name, year) {
    if (!name) return null;
    const v = _figures.get(allowanceDocId(year, name));
    return Number.isInteger(v) ? /** @type {number} */ (v) : null;
}

/**
 * Take what a read found, as the answer for what it asked about: every figure this page held within
 * `scope` goes, and the rows found take their place — so a figure removed since (an Undo) is not kept.
 * A row outside the scope, or not shaped as a stored figure, is ignored.
 * @param {any[]} rows @param {{ names?: string[], years?: number[] }} scope  a member's figures, or a set of years'
 * @returns {boolean} whether any figure this page holds changed
 */
export function setAllowanceFigures(rows, scope) {
    const names = scope.names ? new Set(scope.names) : null;
    const years = scope.years ? new Set(scope.years.map(Number)) : null;
    const inScope = (/** @type {string} */ name, /** @type {number} */ year) =>
        (!names || names.has(name)) && (!years || years.has(year)) && !!(names || years);
    const next = new Map([..._figures].filter(([key]) => {
        const at = key.indexOf('_');
        return !inScope(key.slice(at + 1), Number(key.slice(0, at)));
    }));
    for (const r of rows || []) {
        const ok = allowanceRow(r);
        if (ok && inScope(ok.memberName, ok.year)) next.set(allowanceDocId(ok.year, ok.memberName), ok.allowance);
    }
    const changed = next.size !== _figures.size || [...next].some(([k, v]) => _figures.get(k) !== v);
    _figures = next;
    return changed;
}

/**
 * Run `fn` as if `name` held `allowance` for `year` (null: as if none), then put the held figures back —
 * how the leave sheet's Save shows a person's figures AFTER it sets their allowance. Synchronous only.
 * @template T @param {string} name @param {number} year @param {number|null} allowance @param {() => T} fn @returns {T}
 */
export function withStoredAllowance(name, year, allowance, fn) {
    const was = _figures;
    _figures = new Map(_figures);
    if (allowance === null) _figures.delete(allowanceDocId(year, name));
    else _figures.set(allowanceDocId(year, name), allowance);
    try { return fn(); } finally { _figures = was; }
}

/**
 * A Save's allowance as its log keeps it: "Name|YYYY|<old>|<new>", <old> empty where none was stored (al-leave-plan.js header).
 * @param {string} name @param {{ year: number, old: number|null, next: number }} a @returns {string}
 */
export const allowanceEntry = (name, a) => `${name}|${a.year}|${a.old ?? ''}|${a.next}`;

/**
 * An allowance entry of a log, or null for one that does not parse — which an Undo leaves alone.
 * @param {unknown} entry @returns {{ name: string, year: number, old: number|null, next: number }|null}
 */
export function parseAllowanceEntry(entry) {
    const m = /^(.+)\|(\d{4})\|(\d{0,2})\|(\d{1,2})$/.exec(typeof entry === 'string' ? entry : '');
    return m ? { name: m[1], year: Number(m[2]), old: m[3] === '' ? null : Number(m[3]), next: Number(m[4]) } : null;
}

/**
 * What an Undo does with one allowance its Save set (al-leave-save.js header), given the document as the server holds it
 * now (null: none):
 *   'put-back' — it still holds the Save's figure, from the Save's file, set by the Save's author: the old
 *                figure is written back, or the document removed where there was none;
 *   'already'  — it already holds what the Undo would leave (the old figure, or nothing): an earlier press
 *                cut short, or somebody, put it back, and it counts as put back;
 *   'kept'     — anything else: somebody has set it since, and it is theirs.
 * @param {{ old: number|null, next: number }} entry @param {any} current @param {{ fileDigest?: string, savedBy?: string }} log
 * @returns {'put-back'|'already'|'kept'}
 */
export function undoAllowanceStep(entry, current, log) {
    if (current && current.allowance === entry.next && current.fileDigest === log.fileDigest && current.setBy === log.savedBy) return 'put-back';
    if (entry.old === null ? !current : current?.allowance === entry.old) return 'already';
    return 'kept';
}

/** Forget every figure: a test's clean slate, and a page that must not keep them. */
export function clearAllowanceFigures() { _figures = new Map(); }
