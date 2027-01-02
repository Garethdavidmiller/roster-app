// @ts-check
/**
 * admin-period-delete.js — a Recorded-dates row's ✕: delete one booked period of leave or absence.
 *
 * Owns: the ORDER a period delete runs in: which records go (`periodDelete`), the over-allowance question it owes,
 * the one checked transaction, and what the page is told afterwards.
 * Does NOT own: the list and its two-tap, which records a period holds and the line's words
 * (admin-booked-periods.js), the transaction or the failure wording (admin-override-store.js).
 * Every page handle and Firebase call is handed in by admin-app.js. Tests: admin-period-delete.test.mjs.
 *
 * ── THE ROWS AS SHOWN ──
 * The records compared with the server are the ones the row listed at the FIRST tap. "Save anyway" hands them back
 * (`atPress`), so the answer deletes what it was asked about and a colleague's change since is still refused.
 *
 * ── THE OVER-ALLOWANCE QUESTION A DELETE OWES ──
 * As Saved Changes' deletes ask it (`planAlDelete`): deleting December leave in a Spare week over New Year moves its
 * four onto January's days, and deleting a worked day's record can take back a day in lieu; either can leave a year
 * over. Unread figures warn, and are asked again when they arrive (admin-confirm-bar.js).
 *
 * ── IN FLIGHT FROM THE CONFIRMING TAP, BEFORE ANYTHING IS AWAITED ──
 * Marked only after the session wait, another tap during it would start a second delete of the same days. The
 * `finally` gives the control back on every path.
 *
 * ── THE SESSION WAIT ──
 * `auth.currentUser` is briefly null while a returning session restores, and a delete then would report a false
 * failure.
 */

import { periodDelete } from './admin-booked-periods.js';
import { planAlDelete } from './admin-al-week-save.js';
import { figuresTrust, deleteYearWords } from './admin-al-projection.js';
import { leaveYearsSaid } from './admin-save-receipt.js';
import { withClearedDays } from './admin-own-write.js';
import { DELETE_ANYWAY } from './admin-confirm-bar.js';
import { deleteFailureLine } from './admin-override-store.js';
import { holdFeedback, fadeFeedback } from './feedback-line.js';
import { setStatus, offerReload } from './status-text.js';
import { SIGNED_OUT_LINE } from './claim-retry.js';
import { scrollMotion } from './card-collapse.js';

/**
 * Build the Recorded-dates delete.
 * @param {{
 *   getOverrides: () => any[],
 *   members: any[],
 *   isRestGap: (iso: string, memberObj: any) => boolean,
 *   isRead: (memberName: string) => boolean,
 *   allowance: { state: () => string, held: () => boolean },
 *   showConfirm: (q: { msg: string, sub: string, yes?: string, resume: () => void, owner: 'al'|'sick',
 *                 recheck: () => ({ headline: string, detail: string }|null) }) => void,
 *   sessionReady: Promise<any>,
 *   signedIn: () => boolean,
 *   commit: (shown: any[]) => Promise<Set<string>>,
 *   landDelete: (ids: Set<string>, draw: () => void) => void,
 *   afterDelete: () => void,
 *   syncWeek: (rows: any[]) => string[],
 *   offerUndo: (line: HTMLElement|null, landed: import('./admin-undo.js').Landed, said: string) => void,
 * }} deps
 *   `allowance` — what the page knows of the clerks' allowances; `commit` — the checked transaction, sent alone (`sendAlone`),
 *     with its claim retry and slow-save notice, answering the ids somebody else had already deleted (`deleteIfUnchanged`); `landDelete` — `landWrite` (admin-override-store.js), given what to draw; `afterDelete` —
 *     redraws Saved Changes and every view of leave and absence; `syncWeek` — admin-own-write.js;
 *     `offerUndo` — says it at the foot of the page, with its Undo (admin-undo.js).
 * @returns {(type: string, memberName: string, start: string, end: string, feedbackEl: HTMLElement|null,
 *            btn: HTMLButtonElement, listedCount?: number,
 *            ask?: { resume?: (atPress: any) => void, atPress?: { shown: any[], said: string } }) => Promise<void|'asked'>}
 *   the list's `onDelete`: 'asked' when the question is up and nothing was deleted
 */
export function createPeriodDelete(deps) {
    /** The card's line. An earlier delete's fade must not take this one down. An error has to be READ, so it is brought into
     *  view: the control can be a screen below it. @param {HTMLElement|null} el @param {'success'|'error'} kind
     *  @param {string} text @param {boolean} [atFootToo] the foot says the same words, so they are heard from there */
    const say = (el, kind, text, atFootToo = false) => {
        if (!el) return;
        holdFeedback(el);
        el.setAttribute('aria-live', atFootToo ? 'off' : 'polite');
        setStatus(el, text);
        offerReload(el);
        el.className = `feedback ${kind}`;
        if (kind === 'error') el.scrollIntoView?.({ block: 'nearest', behavior: scrollMotion() });
    };
    return async function deletePeriodOverrides(type, memberName, start, end, feedbackEl, btn, listedCount, ask = {}) {
        // `periodDelete` keeps a Sunday RD correction another range still needs and a stored Christmas day, and
        // counts the DAYS the row listed, not documents.
        const allForDelete = deps.getOverrides();
        const memberObj = deps.members.find(m => m.name === memberName);
        const fresh = ask.atPress ? null : periodDelete({ overrides: allForDelete, type, memberName, start, end,
            isRestGap: d => deps.isRestGap(d, memberObj), listedCount,
            moved: ids => {
                const words = deleteYearWords({ rows: allForDelete.filter(o => ids.includes(o.id)), members: deps.members, overrides: allForDelete, isRead: deps.isRead })[0]?.words ?? '';
                return words && type !== 'annual_leave' ? leaveYearsSaid(words) : words;   // an absence's own count is not leave
            } });
        const listed = new Set(fresh?.ids ?? []);
        const shown = ask.atPress?.shown ?? allForDelete.filter(o => listed.has(o.id));
        const said = ask.atPress?.said ?? fresh?.said ?? '';
        // The button's idle state is admin-booked-periods.js's to restore.
        if (!shown.length) return;
        // On the figures held NOW, so the same question is the bar's re-check.
        const overageNow = () => planAlDelete({ rows: shown, members: deps.members, overrides: deps.getOverrides(), isRead: deps.isRead,
            ...figuresTrust(deps.allowance) });
        const overage = ask.atPress || !ask.resume ? null : overageNow();
        if (overage && ask.resume) {
            const resume = ask.resume, atPress = { shown, said };
            btn.focus?.();   // what the bar's Cancel goes back to
            deps.showConfirm({ msg: overage.headline, sub: overage.detail, yes: DELETE_ANYWAY, resume: () => resume(atPress), owner: type === 'sick' ? 'sick' : 'al', recheck: overageNow });
            return 'asked';
        }
        const idSet = new Set(shown.map(o => o.id));
        // Before anything is awaited (header).
        btn.disabled    = true;
        btn.textContent = '…';
        try {
            await deps.sessionReady;
            if (!deps.signedIn()) {
                say(feedbackEl, 'error', `⚠ ${SIGNED_OUT_LINE}`);
                return;
            }
            const goneFirst = await deps.commit(shown);
            /** A change staged on a deleted day is cleared, and named below. @type {string[]} */
            const cleared = [];
            // `afterDelete` draws the previews too: a range already picked was drawn over the deleted days.
            deps.landDelete(idSet, () => { deps.afterDelete(); cleared.push(...deps.syncWeek(shown)); });
            say(feedbackEl, 'success', withClearedDays(said, cleared), !cleared.length);
            if (!cleared.length) fadeFeedback(feedbackEl, 'feedback', 6000);   // one naming a cleared change stays
            // The inline line can be a screen above the deleted row.
            deps.offerUndo(feedbackEl, { removed: shown.filter(o => !goneFirst.has(o.id)) }, said);
        } catch (err) {
            console.error('[Admin] Period delete failed:', err);
            // Never blamed on the connection when it was a refusal, and never "Couldn't save" (`deleteFailureLine`).
            say(feedbackEl, 'error', deleteFailureLine(err, 'Couldn’t delete', memberName));
        } finally {
            btn.disabled = false;
        }
    };
}
