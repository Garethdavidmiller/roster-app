// @ts-check
/**
 * al-allowance-state.js — what a page knows of the clerks' allowance figures, kept one way for every surface
 * (Admin's leave banner, the Calendar's leave panel). A refresh that FAILS after an earlier one landed is not
 * the same as never having read: the figure held is the clerks' as last checked, not their figure now.
 *
 * ── FOUR STATES, PER SCOPE ──
 *   'loaded'    — the LATEST read to settle landed: the figures held are the server's;
 *   'checking'  — none has landed since the last failure (or ever), and one is out; `held` says whether an
 *                 earlier figure is held meanwhile;
 *   'stale'     — the latest read failed, but an earlier one this visit landed: its figures, as last checked;
 *   'unchecked' — none has landed: the code's figures.
 *
 * Only 'loaded' may be trusted — by a save, by a saved copy of a balance, by the plain "from the clerks'
 * leave sheet" — and it never LATCHES: it is the latest read's answer.
 *
 * A SCOPE is what a read asked for (`scopeKey`): everybody's years on Admin, one member's on the Calendar. A
 * read for one member says nothing about another's, so each scope keeps its own account, in memory for the visit.
 *
 * `allowanceSheetLine` words each state here too, so two screens cannot describe one state differently.
 *
 * Tests: `al-allowance-state.test.mjs`, `admin-override-store.test.mjs`, `calendar-al-lightbox.test.mjs`.
 */
import { loadAllowanceFigures } from './al-allowance-read.js';

/** @typedef {'loaded'|'checking'|'stale'|'unchecked'} AllowanceState */
/** @typedef {{ name?: string, years?: number[] }} AllowanceScope */

/** How long a save waits for an allowances read still out before it checks without it. */
const ALLOWANCE_SAVE_WAIT_MS = 5000;

/** The key one scope's account is kept under. @param {AllowanceScope} scope */
export const scopeKey = (scope) => scope.name ? `name:${scope.name}` : `years:${[...(scope.years ?? [])].join(',')}`;

/**
 * A fresh account of what is known. The page uses the shared one below; a test builds its own.
 * @param {{ load?: typeof loadAllowanceFigures }} [deps]
 */
export function createAllowanceKnowledge({ load = loadAllowanceFigures } = {}) {
    /** `issued`: reads started for the scope; `landedSeq`: the latest-started one that has landed (`settle`).
     *  @type {Map<string, { landed: boolean, latest: 'loaded'|'failed'|null, inFlight: number, issued: number, landedSeq: number }>} */
    let known = new Map();
    /** @type {Set<() => void>} */ const waiters = new Set();
    /** @type {Array<(key: string) => void>} */ const listeners = [];

    /** @param {string} key */
    const entry = (key) => {
        let e = known.get(key);
        if (!e) { e = { landed: false, latest: null, inFlight: 0, issued: 0, landedSeq: 0 }; known.set(key, e); }
        return e;
    };

    /** What is known of `scope`'s figures (header). @param {AllowanceScope} scope @returns {AllowanceState} */
    function state(scope) {
        const e = known.get(scopeKey(scope));
        if (!e) return 'unchecked';
        if (e.latest === 'loaded') return 'loaded';
        if (e.inFlight > 0) return 'checking';
        return e.landed ? 'stale' : 'unchecked';
    }

    /** Does the page hold figures a read landed this visit, whatever came since? @param {AllowanceScope} scope */
    const held = (scope) => known.get(scopeKey(scope))?.landed ?? false;

    /**
     * One read has settled. A LANDING is always the server's figures, whenever it arrives. A FAILURE counts only
     * for a read started after the latest that landed: reads settle out of order, and an older read's failure
     * must not turn 'loaded' into 'stale'.
     * @param {string} key @param {'loaded'|'failed'} how @param {number} seq the read's place in issue order
     */
    function settle(key, how, seq) {
        const e = entry(key);
        e.inFlight = Math.max(0, e.inFlight - 1);
        if (how === 'loaded') { e.latest = how; e.landedSeq = Math.max(e.landedSeq, seq); }
        else if (seq > e.landedSeq) e.latest = how;
        if (how === 'loaded') e.landed = true;
        for (const w of [...waiters]) w();
        for (const fn of listeners) { try { fn(key); } catch (err) { console.error('[AL] allowance listener failed:', err); } }
    }

    /**
     * Read `scope`'s figures, keeping the account. Resolves as `load` does, but only once the account is updated,
     * so `state` asked straight after agrees with the answer.
     * @param {AllowanceScope} scope
     * @param {{ waitMs?: number, onLate?: (how: 'loaded'|'failed') => void }} [opts]
     * @returns {Promise<'loaded'|'failed'|'slow'>}
     */
    function read(scope, { waitMs, onLate } = {}) {
        const key = scopeKey(scope);
        const e = entry(key);
        e.inFlight++;
        const seq = ++e.issued;
        return load(scope, {
            ...(waitMs === undefined ? {} : { waitMs }),
            onLate: (how) => { settle(key, how, seq); onLate?.(how); },
            // A read started later has landed already: its rows are the newer answer.
            superseded: () => entry(key).landedSeq > seq,
        }).then(how => { if (how !== 'slow') settle(key, how, seq); return how; });
    }

    /**
     * Wait for a read still out, at most `maxMs`, and answer what is known then; at once unless 'checking'.
     * Never rejects.
     * @param {AllowanceScope} scope @param {number} [maxMs] @returns {Promise<AllowanceState>}
     */
    function whenKnown(scope, maxMs = ALLOWANCE_SAVE_WAIT_MS) {
        if (state(scope) !== 'checking') return Promise.resolve(state(scope));
        return new Promise(resolve => {
            const finish = () => { clearTimeout(timer); waiters.delete(settled); resolve(state(scope)); };
            // One read settling while another is still out answers nothing yet: wait for the last.
            const settled = () => { if (state(scope) !== 'checking') finish(); };
            const timer = setTimeout(finish, maxMs);
            waiters.add(settled);
        });
    }

    /** Call `fn` each time a read settles, landed or failed, with the scope's key. @param {(key: string) => void} fn */
    const onSettled = (fn) => { listeners.push(fn); };

    /** Forget everything known, beside `clearAllowanceFigures`. For tests. */
    const reset = () => { known = new Map(); };

    return { state, held, read, whenKnown, onSettled, reset };
}

/** The page's one account (header). */
const _shared = createAllowanceKnowledge();
export const allowanceState     = _shared.state;
export const allowanceHeld      = _shared.held;
export const readAllowances     = _shared.read;
export const whenAllowanceKnown = _shared.whenKnown;
export const onAllowanceSettled = _shared.onSettled;
export const resetAllowanceKnowledge = _shared.reset;

/**
 * The line shown under the figures about the clerks' sheet, or null once the latest read landed. Stale keeps the
 * figure on screen but names it as last checked, never as current.
 * @param {{ state: AllowanceState, held: boolean, entitlement: number }} known
 * @returns {string|null}
 */
export function allowanceSheetLine({ state, held, entitlement }) {
    if (state === 'loaded') return null;
    if (state === 'checking') return held ? 'Checking the allowance on the clerks’ leave sheet again…' : 'Checking the allowance on the clerks’ leave sheet…';
    if (state === 'stale') return `Couldn’t check the clerks’ leave sheet again — allowance when last checked: ${entitlement} ${entitlement === 1 ? 'day' : 'days'}`;
    return 'Couldn’t check the allowance on the clerks’ leave sheet';
}
