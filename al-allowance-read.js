// @ts-check
/**
 * al-allowance-read.js — reading the allowances stored from the clerks' sheet (Firestore `alAllowances`) into
 * al-allowance-figures.js, where `getALEntitlement` finds them. The Calendar's leave panel reads a member's
 * own; Admin reads every member's (`ADMIN_YEARS`), because its leave cards can be pointed at anybody; the
 * leave sheet on Operations reads a sheet's years through `readAllowanceRows` itself, as part of its check
 * (operations-al-sheet.js).
 *
 * ── FIRESTORE IS AN ENHANCEMENT HERE TOO (CLAUDE.md → Key rules) ────────────────────────────────
 *
 * `loadAllowanceFigures` never throws and never holds a surface up for long: it waits at most `waitMs` and
 * then lets the surface draw with whatever it holds — on a page that has read nothing yet, the figures in the
 * code (`lieuDays`, `proRatedAL`). A read that fails, or is answered from this device's cache (which can be
 * partial or empty: the rule every Firestore read here follows), changes nothing. One that settles AFTER the
 * wait — landing or failing — calls `onLate` with how it went, so the surface can draw again if it is still
 * showing.
 *
 * ── BUT THE SURFACE MUST NOT CALL THE CODE'S FIGURE CHECKED ─────────────────────────────────────
 *
 * Drawing with the code's figure is the offline-first half; saying nothing about it is the defect. Unflagged,
 * the Calendar would label the code's figure a confirmed balance and save it over the copy that held the
 * clerks' figure, and Admin would check a booking against it where a stored LOWER figure should raise the
 * over-allowance bar. So the answer ('loaded', 'failed' or 'slow') is the surface's to act on: anything but
 * 'loaded' is a figure NOT checked against the sheet, said as such (calendar-al-lightbox.js;
 * admin-override-store.js → `allowanceFiguresState`), and a later 'loaded' clears it.
 *
 * Nothing here is written to storage: the figures live in memory for the visit. The Calendar's saved copy of
 * a member's own balance stores the computed allowance (calendar-snapshot.js), so a stored figure reaches it
 * through the balance it saves.
 */
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { setAllowanceFigures, ALLOWANCE_YEARS } from './al-allowance-figures.js';

/** The years Admin reads: every year a stored figure may hold (firestore.rules), one query. */
export const ADMIN_YEARS = Object.freeze(Array.from({ length: ALLOWANCE_YEARS.last - ALLOWANCE_YEARS.first + 1 },
    (_, i) => ALLOWANCE_YEARS.first + i));
/** The code a read answered from this device's cache throws with. */
export const ALLOWANCES_CACHED = 'allowances/cached';

/**
 * Read the stored figures — a member's, or a set of years' for everybody. Throws `{ code }` on a failure,
 * and on an answer from this device's cache (header). Never with a name in it.
 * @param {{ name?: string, years?: number[] }} scope
 * @returns {Promise<any[]>}
 */
export async function readAllowanceRows(scope) {
    const ref = collection(db, COLLECTIONS.alAllowances);
    const snap = await getDocs(scope.name ? query(ref, where('memberName', '==', scope.name))
        : query(ref, where('year', 'in', [...(scope.years ?? [])])));
    if (snap?.metadata?.fromCache) throw Object.assign(new Error('allowances read served from the offline cache'), { code: ALLOWANCES_CACHED });
    /** @type {any[]} */ const rows = [];
    snap.forEach(/** @param {import('firebase/firestore').QueryDocumentSnapshot} d */ d => rows.push({ ...d.data(), id: d.id }));
    return rows;
}

/**
 * Load the stored figures for `scope` into al-allowance-figures.js, waiting at most `waitMs` (header).
 * Resolves 'loaded', 'failed' or 'slow'; never rejects.
 * @param {{ name?: string, years?: number[] }} scope
 * @param {{ waitMs?: number, onLate?: (state: 'loaded'|'failed') => void, superseded?: () => boolean }} [opts]
 *   `onLate`: the read settled after the wait, landing or failing — called whether or not a figure changed, so a
 *   surface that said its figure was still being checked can say how that ended. `superseded`: asked as the read
 *   lands — true when a read of the same scope started LATER has already landed, whose rows then stand: reads
 *   settle out of order, and the older answer must not replace the newer (al-allowance-state.js keeps the order)
 * @returns {Promise<'loaded'|'failed'|'slow'>}
 */
export function loadAllowanceFigures(scope, { waitMs = 3000, onLate, superseded } = {}) {
    if (!scope.name && !scope.years?.length) return Promise.resolve('failed');
    let waited = false;
    const read = readAllowanceRows(scope).then(rows => {
        if (!superseded?.()) setAllowanceFigures(rows, scope.name ? { names: [scope.name] } : { years: scope.years });
        if (waited) onLate?.('loaded');
        return /** @type {'loaded'} */ ('loaded');
    }, (/** @type {any} */ err) => {
        // The code's figures stand, and the surface says they are unchecked (header). The code only, never a name.
        console.warn('[AL] the stored allowances were not read:', err?.code ?? err?.name ?? 'unknown');
        if (waited) onLate?.('failed');
        return /** @type {'failed'} */ ('failed');
    });
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const slow = new Promise(resolve => { timer = setTimeout(() => { waited = true; resolve('slow'); }, waitMs); });
    return Promise.race([read, slow]).finally(() => clearTimeout(timer));
}
