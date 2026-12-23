// @ts-check
/**
 * paycalc-fill-year.js — "Fill this tax year from your calendar": the bulk form of the single-period roster
 * pre-fill, and the rules that make a bulk write safe against pay data.
 *
 * One action runs the SAME conservative engine (getRosterSuggestion — premium categories only, no guessed
 * weekday hours) across every period the year-so-far block lists under "Not entered yet", and no others, so
 * the HPP estimate, the back-pay accrual and the year so far can sharpen without visiting thirteen periods by
 * hand.
 *
 * Seven rules, each the difference between a convenience and a data-loss bug. The first four decide WHICH
 * periods may be written and how a fill is marked; 5, 6 and 7 are numbered where they bite, in the loop below
 * (5 — keep what the calendar does not own; 6 — a receipt counts only a verified write; 7 — re-ask
 * eligibility after the await):
 *
 *  1. NEVER A PERIOD WITH ENTERED DATA. Eligibility is the EXACT test the "Not entered yet" list
 *     uses (priced + paid + employed + isDataEmpty), so the button fills precisely what that line
 *     names. PRICED too: a payslip worked under a role with no rates is not in that list, and must
 *     not be filled and named in the receipt when no surface of the page will ever price it.
 *  2. A CORRUPT PERIOD IS NEVER WRITTEN. readSavedPeriod's error state means "something is here
 *     we could not read" — overwriting it destroys whatever it held. It is skipped and counted.
 *  3. NO BASE-ONLY FILLS. The single fill may fall back to the base roster because its result
 *     lands on screen under the member's eyes with a badge saying so; a bulk fill lands in
 *     periods nobody is looking at. A period whose recorded-changes fetch fails is SKIPPED and
 *     named — refuse rather than half-know.
 *  4. FILLS ARE MARKED. Every written period also gets the roster snapshot (the same shape
 *     _saveRosterSnap writes), so opening it shows the gold roster-suggested state and the
 *     result card's provenance chip, exactly like the single fill.
 *
 * A QUIET PAYSLIP IS AN ANSWER. On the calendar's COMPLETE answer (rule 3) a payslip with no special-rate day
 * has no special-rate hours, and left alone it stayed "Not entered yet" for good. It is written CHECKED
 * (`noSpecialHours`, which counts as entered — isDataEmpty), under the same rules as a fill: never on a
 * cached, base-only or late answer, a verified write, and a snapshot holding the calendar's "none".
 *
 * Pure orchestration over INJECTED deps (fetch, suggest, read, write), so the interleavings and all seven
 * rules run in Node — paycalc-fill-year.test.mjs, a describe block per rule. The DOM button and the post-fill
 * refresh live in paycalc-year-card.js.
 */

import { HM_PAIRS, isDataEmpty } from './paycalc-format.js';
import { emptyPeriodData } from './paycalc-form-data.js';

/** How long one period's recorded-changes fetch may hold the fill before it is named unreached. A
 *  connection that is up but not answering could otherwise leave the button on "Filling…". */
export const FETCH_TIMEOUT_MS = 15000;

/**
 * A fetch's answer, or 'timeout' once `ms` pass without one. EVERY fetch a fill waits on goes through this —
 * the loop's, the card's re-fetch of the payslip on screen afterwards, which could otherwise hold the
 * fill for ever after the loop had finished, and the single Fill's retry. A rejection is the fetch's own, passed on to the caller.
 * @template T @param {Promise<T>} promise @param {number} ms @returns {Promise<T|'timeout'>}
 */
export async function answerWithin(promise, ms) {
    /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
    try {
        return await Promise.race([promise, new Promise(r => { timer = setTimeout(() => r('timeout'), ms); })]);
    } finally { clearTimeout(timer); }
}

/**
 * Which of the year's periods this action may touch — and what it must leave alone.
 *
 * @param {{ periods: any[], now: Date, proRateFactor: (p: any) => number,
 *   priced: (p: any) => boolean,
 *   readSaved: (pNum: number) => {data: any, error?: any} }} arg
 *   priced — can the page price this payslip (paycalc-settings.js → isPeriodPriced)?
 * @returns {{ fillable: any[], corrupt: any[] }}
 */
export function fillablePeriods({ periods, now, proRateFactor, priced, readSaved }) {
    const fillable = [], corrupt = [];
    for (const p of periods) {
        if (!(p.payday <= now) || !(proRateFactor(p) > 0)) continue;   // unpaid, or pre-start
        if (!priced(p)) continue;                                      // a role with no rates (rule 1)
        const parsed = readSaved(p.num);
        if (parsed.error) { corrupt.push(p); continue; }               // rule 2
        if (parsed.data && !isDataEmpty(parsed.data)) continue;        // rule 1
        fillable.push(p);
    }
    return { fillable, corrupt };
}

/**
 * Run the fill. Sequential on purpose: each period's recorded changes are fetched, then read, before the
 * next is asked for, so one slow answer never lands while another period is being priced. Each answer is
 * kept under the payslip it is for (`_byPayslip`, paycalc-roster-suggestions.js), so the loop cannot price
 * the payslip on screen from another's changes; but the year card resets the module after the loop
 * (`resetOverrides`, which forgets every payslip's answer), so the CALLER must re-fetch the on-screen
 * period afterwards, or its card is left on "haven’t loaded yet".
 *
 * @param {{ periods: any[], member: any, now: Date,
 *   deps: {
 *     proRateFactor: (p: any) => number,
 *     priced: (p: any) => boolean,
 *     readSaved: (pNum: number) => {data: any, error?: any},
 *     fetchOverrides: (p: any, memberName: string) => Promise<string>,
 *     timeoutMs?: number,
 *     suggest: (p: any, member: any) => import('./paycalc-roster-suggestions.js').RosterSuggestion|null,
 *     write: (pNum: number, data: Record<string, any>, snap: Record<string, any>) => boolean,
 *   } }} arg
 * @returns {Promise<{ filled: any[], unreached: any[], checked: any[], corrupt: any[], unsaved: any[] }>}
 *   filled — written AND verified; unreached — skipped, recorded changes could not be loaded
 *   (rule 3); checked — no special-rate hours on the calendar's complete answer, written AND verified
 *   as checked (see the header); corrupt — skipped unreadable (rule 2); unsaved — the write was
 *   attempted and did not persist (rule 6).
 */
export async function fillYearFromCalendar({ periods, member, now, deps }) {
    const { fillable, corrupt } = fillablePeriods({ periods, now, proRateFactor: deps.proRateFactor, priced: deps.priced,
        readSaved: deps.readSaved });
    const filled = [], unreached = [], checked = [], unsaved = [];
    const timeoutMs = deps.timeoutMs ?? FETCH_TIMEOUT_MS;
    for (const p of fillable) {
        let state = 'base-only';
        try { state = await answerWithin(deps.fetchOverrides(p, member?.name), timeoutMs); } catch { /* skip below */ }
        // rule 3 — never half-know. Only 'loaded' is the server's answer: 'cached' (the device's
        // persistent cache answering offline), 'base-only' and 'timeout' are all unreached.
        if (state !== 'loaded') { unreached.push(p); continue; }
        // RULE 7 — RE-ASK ELIGIBILITY AFTER THE AWAIT. The member can type into a payslip while the fill
        // waits on the network; eligibility decided before the loop is then stale, and the write below would
        // replace what they typed with the calendar's guess.
        const fresh = deps.readSaved(p.num);
        if (fresh?.error) { corrupt.push(p); continue; }
        if (fresh?.data && !isDataEmpty(fresh.data)) continue;         // now entered — theirs, not ours
        // No suggestion on this complete answer is the calendar saying NONE: the payslip is written as
        // checked rather than left out (the header — a quiet payslip is an answer).
        const s = deps.suggest(p, member);
        // RULE 5 — PRESERVE WHAT THE CALENDAR DOES NOT OWN. `isDataEmpty` means "has no CALCULATION INPUTS" —
        // right for eligibility (a period holding only a payslip figure cannot produce an estimate, so
        // filling it IS correct), but not "holds nothing worth keeping": actual gross/net/tax/NI and a custom
        // pension are invisible to it, and a fresh object overwrote them with no message. So: the empty
        // schema underneath (no key may be MISSING, or a later read sees a hole), the saved period on top,
        // and only then the calendar's own fields. Do not widen `isDataEmpty` instead — its other callers
        // need the narrower meaning.
        const savedData = fresh?.data;
        const data = /** @type {Record<string, any>} */ ({ ...emptyPeriodData(), ...(savedData || {}) });
        const snap = /** @type {Record<string, any>} */ ({});
        const byId = /** @type {Record<string, number>|null} */ (/** @type {unknown} */ (s));   // a figure by its field id
        for (const { hId, mId } of HM_PAIRS) {
            data[hId] = byId?.[hId] ?? 0;
            data[mId] = byId?.[mId] ?? 0;
            snap[hId] = byId ? byId[hId] : 0; snap[mId] = byId ? byId[mId] : 0;   // rule 4 — same shape as _saveRosterSnap
        }
        if (!s) data.noSpecialHours = true;                            // the calendar's none, checked
        // RULE 6 — A RECEIPT ONLY COUNTS A VERIFIED WRITE. `lsSet` deliberately swallows a failed write (iOS
        // private mode, a full quota, a locked-down browser), and a bulk write onto pay data would read that
        // silence as success and say "Filled 5 payslips" when some were not saved. `write` therefore returns
        // a boolean, and only a true lands in `filled` (or, for the calendar's none, in `checked`).
        if (!deps.write(p.num, data, snap)) unsaved.push(p);
        else if (s) filled.push(p);
        else checked.push(p);
    }
    return { filled, unreached, checked, corrupt, unsaved };
}

/**
 * The receipt, in words — a count cannot answer "which ones?", and the commonest follow-up
 * question ("why not that one?") gets its answer by NAME.
 * @param {{ filled: any[], unreached: any[], checked: any[], corrupt: any[], unsaved?: any[], held?: any[] }} r
 *   held — payslips not saved because the payslip on screen went unread meanwhile (paycalc-store.js)
 * @param {(d: Date) => string} fd  short date formatter
 * @returns {string[]} lines; empty when there was nothing eligible at all
 */
export function fillYearReceipt(r, fd) {
    const list = (/** @type {any[]} */ ps) => ps.map(p => fd(p.payday)).join(', ');
    const lines = [];
    if (r.filled.length) {
        lines.push(`Filled ${r.filled.length} payslip${r.filled.length === 1 ? '' : 's'} from your calendar — ${list(r.filled)}. `
            + 'Review the suggested hours (shown in gold) before relying on them.');
    }
    // What was done, and what to do if the calendar is wrong: the tick it set is on each payslip.
    if (r.checked.length) {
        const one = r.checked.length === 1;
        lines.push(`No special-rate hours on your calendar for ${list(r.checked)}, so ${one ? 'that payslip now counts' : 'those payslips now count'} `
            + `as entered. If you did work extra hours on ${one ? 'it' : 'one'}, type them in on that payslip.`);
    }
    // Singular for one payslip: a receipt naming "15 Jan" and then "each of those payslips" reads as
    // though some were left out of the list (paycalc-fill-year.test.mjs).
    if (r.unreached.length) {
        lines.push(`Couldn’t check your recorded shift changes for ${list(r.unreached)} — `
            + `open ${r.unreached.length === 1 ? 'that payslip' : 'each of those payslips'} and use “Fill from calendar” there.`);
    }
    if (r.unsaved?.length) {
        lines.push(`Couldn’t save ${list(r.unsaved)} — this device refused to store ${r.unsaved.length === 1 ? 'it' : 'them'} `
            + '(private browsing, or storage is full). Nothing was lost; try again after freeing space.');
    }
    // Refused by the write gate, not by the device: the member's next step is Try again, then the fill.
    if (r.held?.length) {
        lines.push(`Not saved: ${list(r.held)} — the payslip on screen couldn’t be loaded, so nothing was written. `
            + 'Select Try again, then fill these again.');
    }
    if (r.corrupt.length) lines.push(`${r.corrupt.length} saved payslip${r.corrupt.length === 1 ? '' : 's'} couldn’t be read and ${r.corrupt.length === 1 ? 'was' : 'were'} left untouched.`);
    if (!lines.length) lines.push('Every paid payslip this year already has entries — nothing to fill.');
    return lines;
}
