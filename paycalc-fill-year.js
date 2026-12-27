// @ts-check
/**
 * paycalc-fill-year.js — "Fill this tax year from your calendar": the bulk form of the single-period roster pre-fill,
 * and the rules that make a bulk write safe against pay data.
 *
 * It runs the SAME conservative engine (getRosterSuggestion) across every period listed under "Not entered yet", and no
 * others. Eight rules, each the difference between a convenience and a data-loss bug; 5 to 8 are argued where they
 * bite, in the loop below:
 *
 *  1. NEVER A PERIOD WITH ENTERED DATA. Eligibility is the EXACT test the "Not entered yet" list uses (priced + paid +
 *     employed + isDataEmpty), so the button fills precisely what that line names. PRICED too: a payslip under a role
 *     with no rates must not be filled when no surface will ever price it.
 *  2. A CORRUPT PERIOD IS NEVER WRITTEN: overwriting it destroys whatever it held. It is skipped and counted.
 *  3. NO BASE-ONLY FILLS. The single fill may fall back to the base roster because its result lands under the member's
 *     eyes with a badge saying so; a bulk fill lands in periods nobody is looking at. A period whose recorded-changes
 *     fetch fails is SKIPPED and named.
 *  4. FILLS ARE MARKED: every written period also gets the roster snapshot, so it opens gold like the single fill.
 *  5. Keep what the calendar does not own. 6. A receipt counts only a verified write. 7. Re-ask eligibility after the
 *     await. 8. Never under figures typed but not yet stored.
 *
 * A QUIET PAYSLIP IS AN ANSWER. On the calendar's COMPLETE answer a payslip with no special-rate day is written CHECKED
 * (`noSpecialHours`, which counts as entered), or it would stay "Not entered yet" for good. Same rules as a fill, with
 * a snapshot holding the calendar's "none".
 *
 * Pure orchestration over INJECTED deps, so every rule runs in Node. The button and the refresh are
 * paycalc-year-card.js's. Tests: paycalc-fill-year.test.mjs.
 */

import { HM_PAIRS, isDataEmpty } from './paycalc-format.js';
import { emptyPeriodData } from './paycalc-form-data.js';

/** How long one period's fetch may hold the fill before it is named unreached: a connection that is up but not
 *  answering would otherwise leave the button on "Filling…". */
export const FETCH_TIMEOUT_MS = 15000;

/**
 * A fetch's answer, or 'timeout' once `ms` pass without one. EVERY fetch a fill waits on goes through this, the card's
 * re-fetch afterwards and the single Fill's retry included. A rejection is passed on to the caller.
 * @template T @param {Promise<T>} promise @param {number} ms @returns {Promise<T|'timeout'>}
 */
export async function answerWithin(promise, ms) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    try {
        return await Promise.race([promise, new Promise(r => { timer = setTimeout(() => r('timeout'), ms); })]);
    } finally { clearTimeout(timer); }
}

/**
 * Which of the year's periods this action may touch, and which it must leave alone.
 *
 * @param {{ periods: any[], now: Date, proRateFactor: (p: any) => number,
 *   priced: (p: any) => boolean,
 *   readSaved: (pNum: number) => {data: any, error?: any} }} arg
 *   priced — can the page price this payslip?
 * @returns {{ fillable: any[], corrupt: any[] }}
 */
export function fillablePeriods({ periods, now, proRateFactor, priced, readSaved }) {
    const fillable = [], corrupt = [];
    for (const p of periods) {
        if (!(p.payday <= now) || !(proRateFactor(p) > 0)) continue;   // unpaid, or pre-start
        if (!priced(p)) continue;                                      // rule 1
        const parsed = readSaved(p.num);
        if (parsed.error) { corrupt.push(p); continue; }               // rule 2
        if (parsed.data && !isDataEmpty(parsed.data)) continue;        // rule 1
        fillable.push(p);
    }
    return { fillable, corrupt };
}

/**
 * Run the fill. Sequential on purpose, so a slow answer never lands while another period is being priced. The year card
 * resets the module after the loop (`resetOverrides` forgets every payslip's answer), so the CALLER must re-fetch the
 * on-screen period afterwards, or its card is left on "haven’t loaded yet".
 *
 * @param {{ periods: any[], member: any, now: Date,
 *   deps: {
 *     proRateFactor: (p: any) => number,
 *     priced: (p: any) => boolean,
 *     readSaved: (pNum: number) => {data: any, error?: any},
 *     fetchOverrides: (p: any, memberName: string) => Promise<string>,
 *     timeoutMs?: number,
 *     unsaved?: (pNum: number) => boolean,
 *     suggest: (p: any, member: any) => import('./paycalc-roster-suggestions.js').RosterSuggestion|null,
 *     write: (pNum: number, data: Record<string, any>, snap: Record<string, any>) => boolean,
 *   } }} arg
 * @returns {Promise<{ filled: any[], unreached: any[], checked: any[], corrupt: any[], unsaved: any[], typed: any[] }>}
 *   filled — written AND verified; unreached — skipped (rule 3); checked — the calendar's none, written AND verified;
 *   corrupt — skipped unreadable (rule 2); unsaved — the write did not persist (rule 6); typed — skipped (rule 8).
 */
export async function fillYearFromCalendar({ periods, member, now, deps }) {
    const { fillable, corrupt } = fillablePeriods({ periods, now, proRateFactor: deps.proRateFactor, priced: deps.priced,
        readSaved: deps.readSaved });
    const filled = [], unreached = [], checked = [], unsaved = [], typed = [];
    const timeoutMs = deps.timeoutMs ?? FETCH_TIMEOUT_MS;
    for (const p of fillable) {
        let state = 'base-only';
        // 'cancelled': the member opened another payslip, which forgets every answer. Nothing failed, so it is asked again.
        try { for (let n = 0; n < 4 && (n === 0 || state === 'cancelled'); n++) state = await answerWithin(deps.fetchOverrides(p, member?.name), timeoutMs); } catch { /* skip below */ }
        // Rule 3: only 'loaded' is the server's answer. 'cached' (the device answering offline), 'base-only' and
        // 'timeout' are all unreached.
        if (state !== 'loaded') { unreached.push(p); continue; }
        // RULE 7 — RE-ASK ELIGIBILITY AFTER THE AWAIT. The member can type into a payslip while the fill waits, and the
        // write below would replace that with the calendar's guess.
        // RULE 8 — THE STORED PAYSLIP IS NOT ALL THERE IS. Figures the device refused, or behind an open question, are on
        // the form alone: storage reads empty, and a fill would replace them.
        if (deps.unsaved?.(p.num)) { typed.push(p); continue; }
        const fresh = deps.readSaved(p.num);
        if (fresh?.error) { corrupt.push(p); continue; }
        if (fresh?.data && !isDataEmpty(fresh.data)) continue;         // now entered: theirs, not ours
        // No suggestion on this complete answer is the calendar saying NONE (the header).
        const s = deps.suggest(p, member);
        // RULE 5 — PRESERVE WHAT THE CALENDAR DOES NOT OWN. `isDataEmpty` means "has no CALCULATION INPUTS", not "holds
        // nothing worth keeping": payslip actuals and a custom pension are invisible to it. So: the empty schema
        // underneath (no key may be MISSING), the saved period on top, and only then the calendar's own fields. Do not
        // widen `isDataEmpty` instead: its other callers need the narrower meaning.
        const savedData = fresh?.data;
        const data = /** @type {Record<string, any>} */ ({ ...emptyPeriodData(), ...(savedData || {}) });
        const snap = /** @type {Record<string, any>} */ ({});
        const byId = /** @type {Record<string, number>|null} */ (/** @type {unknown} */ (s));   // a figure by its field id
        for (const { hId, mId } of HM_PAIRS) {
            data[hId] = byId?.[hId] ?? 0;
            data[mId] = byId?.[mId] ?? 0;
            snap[hId] = byId ? byId[hId] : 0; snap[mId] = byId ? byId[mId] : 0;   // rule 4: _saveRosterSnap's shape
        }
        if (!s) data.noSpecialHours = true;                            // the calendar's none, checked
        // RULE 6 — A RECEIPT ONLY COUNTS A VERIFIED WRITE. `lsSet` deliberately swallows a failed write (iOS private
        // mode, a full quota), and that silence must not read as success, so `write` returns a boolean.
        if (!deps.write(p.num, data, snap)) unsaved.push(p);
        else if (s) filled.push(p);
        else checked.push(p);
    }
    return { filled, unreached, checked, corrupt, unsaved, typed };
}

/**
 * The receipt, in words, naming each payslip: a count cannot answer "which ones?" or "why not that one?".
 * @param {{ filled: any[], unreached: any[], checked: any[], corrupt: any[], unsaved?: any[], held?: any[], typed?: any[] }} r
 *   typed — left alone: what was typed there is not saved yet; held — not saved because the payslip on screen went unread meanwhile (paycalc-store.js)
 * @param {(d: Date) => string} fd  short date formatter
 * @returns {string[]} lines
 */
export function fillYearReceipt(r, fd) {
    const list = (/** @type {any[]} */ ps) => ps.map(p => fd(p.payday)).join(', ');
    const lines = [];
    if (r.filled.length) {
        lines.push(`Filled ${r.filled.length} payslip${r.filled.length === 1 ? '' : 's'} from your calendar — ${list(r.filled)}. `
            + 'Review the suggested hours (shown in gold) before relying on them.');
    }
    // The tick it set is on each payslip, so say what to do if the calendar is wrong.
    if (r.checked.length) {
        const one = r.checked.length === 1;
        lines.push(`No special-rate hours on your calendar for ${list(r.checked)}, so ${one ? 'that payslip now counts' : 'those payslips now count'} `
            + `as entered. If you did work extra hours on ${one ? 'it' : 'one'}, type them in on that payslip.`);
    }
    // Singular for one payslip, or the list reads as though some were left out.
    if (r.unreached.length) {
        lines.push(`Couldn’t check your recorded shift changes for ${list(r.unreached)} — `
            + `open ${r.unreached.length === 1 ? 'that payslip' : 'each of those payslips'} and use “Fill from calendar” there.`);
    }
    if (r.unsaved?.length) {
        lines.push(`Couldn’t save ${list(r.unsaved)} — this device refused to store ${r.unsaved.length === 1 ? 'it' : 'them'} `
            + '(private browsing, or storage is full). Nothing was lost; try again after freeing space.');
    }
    // Refused by the write gate, not the device: the next step is Try again, then the fill.
    if (r.held?.length) {
        lines.push(`Not saved: ${list(r.held)} — the payslip on screen couldn’t be loaded, so nothing was written. `
            + 'Select Try again, then fill these again.');
    }
    if (r.typed?.length) lines.push(`Left alone: ${list(r.typed)} — what you typed there isn’t saved yet.`);
    if (r.corrupt.length) lines.push(`${r.corrupt.length} saved payslip${r.corrupt.length === 1 ? '' : 's'} couldn’t be read and ${r.corrupt.length === 1 ? 'was' : 'were'} left untouched.`);
    if (!lines.length) lines.push('Every paid payslip already has entries — nothing to fill.');
    return lines;
}
