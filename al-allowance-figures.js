// @ts-check
/**
 * al-allowance-figures.js — the year's leave allowances taken from the clerks' sheet (Firestore
 * `alAllowances`), as this page has read them. Pure and import-free: a reader hands the figures in, and
 * `getALEntitlement` (al-contract.js) asks for them.
 *
 * Owns: the figures held, the shape a stored figure must have, its document id, and how the leave sheet's log
 *   names one a Save set and what its Undo does with it (`allowanceEntry`, `undoAllowanceStep`).
 * Does NOT own: reading them (al-allowance-read.js; operations-al-sheet.js and operations-al-save.js for the
 *   leave sheet), or what a figure means (al-contract.js applies it, al-entitlement.js explains it).
 *
 * ── A HELD SET, NOT AN ARGUMENT (owner decision) ──
 * The allowance is asked for in a chain back to the first Christmas the rules apply to (al-entitlement.js →
 * `boxingDayLieuYear`). Passed as an argument, one forgotten call would quietly read the code's figure. With
 * nothing loaded (offline, a failed read, a test) every answer is exactly the code's.
 *
 * ── A FIGURE THAT IS NOT WHOLE IS NO FIGURE ──
 * `allowanceRow` takes only what firestore.rules → alAllowances lets in; anything else (a test's override row,
 * a hand-edited document) is ignored, so it can never become somebody's allowance.
 */

/** The years the app reads and sets a figure for, inside the rules' wider bounds (`isLeaveYear`, 2020–2100). */
export const ALLOWANCE_YEARS = Object.freeze({ first: 2025, last: 2035 });
/** The most days a stored figure may hold — firestore.rules' bound. */
export const ALLOWANCE_MAX = 60;

/** @type {Map<string, number>} "<year>_<name>" → whole days */
let _figures = new Map();

/** The document id: "<year>_<memberName>", as the rules require.
 * @param {number|string} year @param {string} name @returns {string} */
export const allowanceDocId = (year, name) => `${Number(year)}_${name}`;

/** The `source` of every stored allowance: the clerks' leave sheet, its one writer. (firestore.rules holds the word again.) */
export const LEAVE_SHEET = 'leave_sheet';

/**
 * A stored figure as the rules accept it, or null for anything else (header).
 * @param {any} row @returns {{ memberName: string, year: number, allowance: number }|null}
 */
export function allowanceRow(row) {
    if (!row || typeof row.memberName !== 'string' || row.memberName.length < 3) return null;
    const { year, allowance } = row;
    if (!Number.isInteger(year) || year < ALLOWANCE_YEARS.first || year > ALLOWANCE_YEARS.last) return null;
    if (!Number.isInteger(allowance) || allowance < 0 || allowance > ALLOWANCE_MAX) return null;
    if (row.source !== LEAVE_SHEET) return null;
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
 * Take what a read found as the whole answer for `scope`: figures held within it go and the rows found take
 * their place, so one removed since (an Undo) is not kept. Rows outside the scope or misshapen are ignored.
 * @param {any[]} rows @param {{ names?: string[], years?: number[] }} scope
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
 * Run `fn` as if `name` held `allowance` for `year` (null: none), then put the held figures back: how the
 * leave sheet's Save shows a person's figures AFTER it sets their allowance. Synchronous only.
 * @template T @param {string} name @param {number} year @param {number|null} allowance @param {() => T} fn @returns {T}
 */
export function withStoredAllowance(name, year, allowance, fn) {
    const was = _figures;
    _figures = new Map(_figures);
    if (allowance === null) _figures.delete(allowanceDocId(year, name));
    else _figures.set(allowanceDocId(year, name), allowance);
    try { return fn(); } finally { _figures = was; }
}

/** A Save's allowance as its log keeps it: "Name|YYYY|<old>|<new>", <old> empty where none was stored.
 * @param {string} name @param {{ year: number, old: number|null, next: number }} a @returns {string} */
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
 * What an Undo does with one allowance its Save set, given the document as the server holds it now (null: none):
 *   'put-back' — it still holds this Save's figure, file and author: write the old figure back, or remove the
 *                document where there was none;
 *   'already'  — it already holds what the Undo would leave (an earlier press cut short): counts as put back;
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
