// @ts-check
/**
 * al-allowance-read.js — reads the allowances stored from the clerks' sheet (Firestore `alAllowances`) into
 * al-allowance-figures.js, where `getALEntitlement` finds them. The Calendar's leave panel reads a member's
 * own; Admin reads everybody's (`ADMIN_YEARS`), because its leave cards can be pointed at anybody. The two leave
 * cards on Operations WRITE against the figures, so each refuses to go on without them: the leave sheet calls
 * `readAllowanceRows` itself, and the new-line card `requireAllowanceFigures`.
 *
 * ── FIRESTORE IS AN ENHANCEMENT HERE TOO ──
 * `loadAllowanceFigures` never throws, and waits at most `waitMs` before letting the surface draw with what it
 * holds (at first, the code's `lieuDays` and `proRatedAL`). A read that fails, or is answered from this device's
 * cache (which can be partial or empty), changes nothing. One that settles after the wait calls `onLate`.
 *
 * ── BUT THE SURFACE MUST NOT CALL THE CODE'S FIGURE CHECKED ──
 * Anything but 'loaded' is a figure NOT checked against the sheet, and the surface must say so
 * (calendar-al-lightbox.js; admin-override-store.js → `allowanceFiguresState`) until a later 'loaded'. Unflagged,
 * the Calendar would save the code's figure over the copy holding the clerks', and Admin would check a booking
 * against it where a stored LOWER figure should raise the over-allowance bar.
 *
 * The figures live in memory for the visit, never in storage; the Calendar's saved balance holds the computed
 * allowance (calendar-snapshot.js).
 */
import { db, collection, query, where, getDocs, COLLECTIONS } from './firebase-client.js';
import { setAllowanceFigures, ALLOWANCE_YEARS } from './al-allowance-figures.js';

/** The years Admin reads: every year a stored figure may hold (firestore.rules), one query. */
export const ADMIN_YEARS = Object.freeze(Array.from({ length: ALLOWANCE_YEARS.last - ALLOWANCE_YEARS.first + 1 },
    (_, i) => ALLOWANCE_YEARS.first + i));
/** The code a read answered from this device's cache throws with. */
export const ALLOWANCES_CACHED = 'allowances/cached';

/**
 * Read the stored figures: a member's, or a set of years' for everybody. Throws `{ code }`, never with a name
 * in it, on a failure and on an answer from this device's cache.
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
 * Read and use everybody's stored figures, or throw as `readAllowanceRows` does: for a card about to write leave against
 * them, which has no "not checked" to show.
 * @returns {Promise<void>}
 */
export async function requireAllowanceFigures() {
    setAllowanceFigures(await readAllowanceRows({ years: [...ADMIN_YEARS] }), { years: [...ADMIN_YEARS] });
}

/**
 * Load the stored figures for `scope`, waiting at most `waitMs` (header). Never rejects.
 * @param {{ name?: string, years?: number[] }} scope
 * @param {{ waitMs?: number, onLate?: (state: 'loaded'|'failed') => void, superseded?: () => boolean }} [opts]
 *   `onLate`: the read settled after the wait; called whether or not a figure changed, so a surface that said
 *   "still checking" can say how it ended. `superseded`: asked as the read lands — true when a read started
 *   LATER has already landed, whose rows then stand (al-allowance-state.js keeps the order)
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
        // The code only, never a name.
        console.warn('[AL] the stored allowances were not read:', err?.code ?? err?.name ?? 'unknown');
        if (waited) onLate?.('failed');
        return /** @type {'failed'} */ ('failed');
    });
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    const slow = new Promise(resolve => { timer = setTimeout(() => { waited = true; resolve('slow'); }, waitMs); });
    return Promise.race([read, slow]).finally(() => clearTimeout(timer));
}
