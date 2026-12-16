// @ts-check
/**
 * admin-week-save-flow.js — what one press of Change a Shift's Save does: collect the week's rows, refuse
 * what may not be written and say why, wait for the reads the checks need, plan the leave (the over-allowance
 * question, the rest-day refusal, a day changed under the page) and then commit.
 *
 * It decides none of it: what the rows ask is admin-week-collect.js's, the days that take no change
 * admin-shift-rules.js's, the leave admin-al-week-save.js's, and the write admin-overrides.js's. What stays
 * here is the order they run in and the DOM half — the rows marked, the refusal said, the question asked.
 *
 * THE ORDER IS THE CONTRACT. The rest-gap and the allowance checks read the cache, so Save is set IN FLIGHT
 * before the waits, not merely disabled, or a keystroke re-arms it during them — and with the week grid held
 * still (`grid`), as the commit holds it, because the batch is collected BEFORE the waits; the `finally`
 * restores both on every exit. And nothing is planned for a member whose records were not read: an unread member reads as an
 * empty week, a rest gap missed and no leave taken.
 */

import { teamMembers } from './roster-data.js';
import { executeSave, validateShiftRules, formatDisplay, setSaveInFlight, whenOverridesReady, hasOverrideAuthorityFor,
    buildMemberDateMap, getAllOverrides, refusedLine } from './admin-overrides.js';
import { allowanceFiguresState, allowanceFiguresHeld, whenAllowanceFigures } from './admin-override-store.js';
import { _syncAlSwap } from './admin-week-row-state.js';
import { checkDayRules } from './admin-shift-rules.js';
import { collectWeekRows, restDayRefusal } from './admin-week-collect.js';
import { planAlWeekSave } from './admin-al-week-save.js';

/**
 * The Save button's handler, over the page's handles.
 * @param {{ doc: Document, weekGrid: HTMLElement, fieldMember: HTMLSelectElement, showError: (msg: string) => void,
 *           hideFeedback: () => void,
 *           askOverAllowance: (o: { msg: string, sub: string, batch: { toSave: any[], toDelete: any[], skipped: any, kept: any },
 *                                    recheck: () => ({ headline: string, detail: string }|null) }) => void }} deps
 *   `askOverAllowance`: the over-allowance bar's `show` (admin-confirm-bar.js), which holds the batch while it asks
 * @returns {() => Promise<void>}
 */
export function createWeekSave({ doc, weekGrid, fieldMember, showError, hideFeedback, askOverAllowance }) {
    return async () => {
        try {
        hideFeedback();
        const memberName = fieldMember.value;
        if (!memberName) return showError('Select a staff member at the top first.');

        // Clear any previous row-level errors
        weekGrid.querySelectorAll('.day-row.row-error').forEach(r => r.classList.remove('row-error'));

        // What the rows ask to write, and why any cannot be (admin-week-collect.js).
        const collected = collectWeekRows({ rows: /** @type {NodeListOf<HTMLElement>} */ (weekGrid.querySelectorAll('.day-row')),
            memberName, formatDate: formatDisplay });
        let toSave = collected.toSave;
        const { toDelete, errors, swapAnswers } = collected;

        if (errors.length)                    return showError("Can’t save — " + errors.join(' · '));
        // DAYS THAT TAKE NO CHANGE (admin-shift-rules.js): before the start date; an Other day, a Spare
        // turn or an absence on Christmas Day or Boxing Day. Here, after the collector: it reads the member.
        const dayRules = checkDayRules({ toSave, member: teamMembers.find(m => m.name === memberName), formatDate: formatDisplay });
        dayRules.failedDates.forEach(d => weekGrid.querySelector(`.day-row[data-date="${d}"]`)?.classList.add('row-error'));
        if (dayRules.errors.length)           return showError("Can’t save — " + dayRules.errors.join(' · '));
        if (!toSave.length && !toDelete.length) return showError('No changes to save.');

        // The rest-gap check (adjacent days) and the entitlement check read the cache, so wait for the
        // load — Save IN FLIGHT first, not merely disabled, or a keystroke re-arms it during the wait.
        // The finally restores it on every exit. `grid`: the WEEK held still too. The batch above was
        // collected before these waits (the allowance one can take seconds), and the save that lands
        // redraws every row, so a day unpicked or edited meanwhile would be written as collected, or lost.
        setSaveInFlight(true, { grid: true });
        await whenOverridesReady();
        await whenAllowanceFigures();   // the allowance check below must not run on figures still on their way (bounded)
        // …and refuse unless THIS MEMBER's records were read: an unread member reads as an empty week,
        // a rest gap missed and no leave taken.
        if (!hasOverrideAuthorityFor(fieldMember?.value)) return showError(globalThis.navigator?.onLine === false
            ? "You’re offline, so this member’s saved changes can’t be checked — reconnect, then save."
            : "Still loading this member’s saved changes — try again in a moment.");

        // THE 12-HOUR RULES — the longest shift and the shortest rest between two (admin-shift-rules.js). The
        // refusal is pinned through this handler (admin-week-save-flow.test.mjs), not only in the rule's suite.
        const ruleErrors = validateShiftRules(toSave, memberName, toDelete);
        if (ruleErrors.length) return showError(ruleErrors.join(' · '));

        // ANNUAL LEAVE: what this save writes, leaves alone and over-books is `admin-al-week-save.js`'s (pure).
        // `buildMemberDateMap` makes a SWAPPED-IN day on record cost a day: its `shift` override is still
        // there, the leave not yet written. What stays here is the DOM half — the bar, or the commit.
        const asked = toSave;   // the batch as collected: a re-check plans it again from the same rows
        const planNow = () => planAlWeekSave({
            member: /** @type {import('./roster-data.js').TeamMember} */ (teamMembers.find(m => m.name === memberName)),
            memberName, toSave: asked, toDelete,
            ovByDate: buildMemberDateMap(memberName), swapAnswers, overrides: getAllOverrides(),
            figuresUnchecked: allowanceFiguresState() !== 'loaded',   // 'stale' included: a refresh that failed is not a check
            figuresLastChecked: allowanceFiguresHeld(),
        });
        const alPlan = planNow();
        // The planner decides; this names the days. Ordinarily the per-row check above has already
        // refused and this never fires — it is reached when that check's input was stale (the
        // planner's own block explains). The rest-day warning is PUT on each row: the row was drawn before
        // the record that settled it went, so the refusal would otherwise name a warning nobody could see.
        if (alPlan.unanswered.length) {
            alPlan.unanswered.forEach(d => {
                const row = /** @type {HTMLElement|null} */ (doc.querySelector(`.day-row[data-date="${d}"]`));
                if (!row) return;
                row.classList.add('row-error');
                row.dataset.alSwapAsk = '1';
                _syncAlSwap(row);
            });
            return showError(alPlan.unanswered.map(d => restDayRefusal(formatDisplay(d))).join(' · '));
        }
        // …and a day answered about a record that has changed since, which the planner withholds too: refused
        // in the words the commit's own check uses for a day changed under the page (admin-overrides.js).
        if (alPlan.changedUnder.length) {
            alPlan.changedUnder.forEach(d => weekGrid.querySelector(`.day-row[data-date="${d}"]`)?.classList.add('row-error'));
            return showError(refusedLine(alPlan.changedUnder));
        }
        toSave = alPlan.toSave;
        // The receipt names the days the plan leaves alone — never a silent drop — and which of them the reader
        // will still see leave on; held with the batch while the bar asks (admin-confirm-bar.js).
        const skipped = alPlan.skipped, kept = alPlan.keptLeave;
        if (alPlan.overage) {
            askOverAllowance({ msg: alPlan.overage.headline, sub: alPlan.overage.detail, batch: { toSave, toDelete, skipped, kept },
                recheck: () => planNow().overage });   // asked again when the clerks' allowances land (admin-confirm-bar.js)
            return;
        }

        await executeSave(toSave, toDelete, skipped, kept);
        } catch (err) {
            console.error('[Admin] Save handler error:', err);
            showError('Something went wrong — reload the page and try again.');
        } finally {
            // Restore the Save button on every exit path, recomputed from the grid.
            setSaveInFlight(false);
        }
    };
}
