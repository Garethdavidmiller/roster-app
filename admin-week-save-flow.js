// @ts-check
/**
 * admin-week-save-flow.js — what one press of Change a Shift's Save does: collect the week's rows, refuse what may
 * not be written and say why, wait for the reads the checks need, plan the leave, then commit.
 *
 * It decides none of it: the rows are admin-week-collect.js's, what they come to admin-week-plan.js's (the SAME plan the
 * preview beside Save reads, so the two cannot disagree), the write admin-overrides.js's. Here are the order and the DOM half.
 *
 * THE ORDER IS THE CONTRACT. The rest-gap and allowance checks read the cache, so Save is set IN FLIGHT before the
 * waits, not merely disabled, or a keystroke re-arms it; and the week grid is held still (`grid`), because the batch
 * is collected BEFORE the waits and the landing save redraws every row, so a day edited meanwhile would be written as
 * collected, or lost. The `finally` restores both on every exit. Nothing is planned for a member whose records were
 * not read: they read as an empty week, a rest gap missed and no leave taken.
 *
 * ONLY THE MASTER ADMIN MAY OVERRIDE the shortest rest, the most days in a row and October's 13-hour night (owner; `canOverride`,
 * admin-shift-rules.js). The page's bar asks, with the usual sentences and an "Override and save" button.
 *
 * NOTHING IS HELD BEHIND A QUESTION, that one or leave over the allowance: the press runs the WHOLE save again, handed the sentences that were read, and one
 * that is not among them asks again. The saved records can change while it is up, in Saved Changes beside it: a batch held for the allowance question was
 * written past a rest rule its own line above Save was naming (2 Jan 2027).
 */

import { CONFIG } from './roster-data.js';
import { executeSave, formatDisplay, setSaveInFlight, whenOverridesReady, hasOverrideAuthorityFor,
    buildMemberDateMap, getAllOverrides, refusedLine } from './admin-overrides.js';
import { allowanceFiguresState, allowanceFiguresHeld, whenAllowanceFigures, loadFailedFor, withManualDuplicates } from './admin-override-store.js';
import { unreadLine } from './admin-override-coverage.js';
import { drawnDays, warnRestDay } from './admin-week-row-state.js';
import { canOverride, overrideHeadline, ifItIsRight } from './admin-shift-rules.js';
import { collectWeekRows, restDayRefusal } from './admin-week-collect.js';
import { weekPlan } from './admin-week-plan.js';
import { figuresTrust } from './admin-al-projection.js';
import { asksReload } from './status-text.js';

/** What the allowance question says, to tell whether it is the one that was answered. @param {{ headline: string, detail: string }|null|undefined} o */
const _overageSaid = o => (o ? `${o.headline}\n${o.detail}` : '');

/**
 * The Save button's handler, over the page's handles.
 * @param {{ doc: Document, weekGrid: HTMLElement, fieldMember: HTMLSelectElement, showError: (msg: string) => void,
 *           hideFeedback: () => void,
 *           askOverAllowance: (o: { msg: string, sub: string, resume: () => Promise<void>, recheck: () => ({ headline: string, detail: string }|null) }) => void,
 *           mayOverride: () => boolean,
 *           askOverride: (o: { msg: string, sub: string, resume: () => Promise<void>, onCancel: () => void }) => void,
 *           whose?: () => 'their'|'your' }} deps
 *   `askOverAllowance`: the over-allowance bar's `show` (admin-confirm-bar.js)
 *   `mayOverride`: is this the master admin, asked at each press; `askOverride`: the same bar, for a rule they may override; `whose`: to the reader
 * @returns {() => Promise<void>}
 */
export function createWeekSave({ doc, weekGrid, fieldMember, showError, hideFeedback, askOverAllowance, mayOverride, askOverride, whose = () => 'their' }) {
    /** @param {string[]} read the rule sentences the master admin has read and overridden @param {string} [agreed] what the allowance question said, answered yes
     *  @returns {Promise<void>} */
    const save = async (read, agreed = '') => {
        try {
        hideFeedback();
        const memberName = fieldMember.value;
        if (!memberName) return showError('Choose a name at the top first.');

        weekGrid.querySelectorAll('.day-row.row-error').forEach(r => r.classList.remove('row-error'));

        const collected = collectWeekRows({ rows: /** @type {NodeListOf<HTMLElement>} */ (weekGrid.querySelectorAll('.day-row')),
            memberName, formatDate: formatDisplay });
        const { toSave, toDelete, errors } = collected;

        if (errors.length)                    return showError("Can’t save — " + errors.join(' · '));
        if (!toSave.length && !toDelete.length) return showError('No changes to save.');

        // IN FLIGHT and the week held, before the waits (header).
        setSaveInFlight(true, { grid: true });
        await whenOverridesReady();
        if (!agreed) await whenAllowanceFigures();   // bounded; the allowance check must not run on figures still on their way. Answered, it has been waited for
        // …and refuse unless THIS MEMBER's records were read (header).
        if (!hasOverrideAuthorityFor(memberName)) return showError(unreadLine(loadFailedFor(memberName), { act: 'save', whose: whose() }));

        // Before the start date; an Other day, a Spare turn or an absence on Christmas Day or Boxing Day
        // (admin-shift-rules.js). Here, because an absence there turns on the saved records.
        const judge = () => weekPlan({ asked: collected, memberName, formatDate: formatDisplay, ovByDate: buildMemberDateMap(memberName), overrides: getAllOverrides(), drawn: drawnDays(weekGrid),
            removed: [...withManualDuplicates(toDelete)], whose: whose(), figures: figuresTrust({ state: allowanceFiguresState, held: allowanceFiguresHeld }) });
        const mark = (/** @type {string} */ d) => weekGrid.querySelector(`.day-row[data-date="${d}"]`)?.classList.add('row-error');
        const plan = judge();
        // A day somebody else has changed since its row was drawn, or its question answered: in the words of the commit's own check.
        if (plan.changed.length) { plan.changed.forEach(mark); return showError(refusedLine(plan.changed)); }
        plan.days.failedDates.forEach(mark);
        if (plan.days.errors.length)          return showError("Can’t save — " + plan.days.errors.join(' · '));

        // THE SHIFT RULES: the longest shift, the shortest rest between two, the most days in a row (admin-shift-rules.js).
        const { rules } = plan;
        rules.failedDates.forEach(mark);
        if (rules.errors.some(e => !read.includes(e))) {
            const words = rules.errors.join(' · ');
            if (!canOverride(rules.broken)) return showError(words);
            if (!mayOverride()) return showError(`${words}. ${ifItIsRight(CONFIG.MASTER_ADMIN)}`);
            // A line each: the bar keeps the breaks (admin-grid.css).
            return askOverride({ msg: overrideHeadline(memberName, rules.broken), sub: rules.errors.map(e => (rules.errors.length > 1 ? `• ${e}` : e)).join('\n'),
                resume: () => save(rules.errors, agreed),
                // Or the days stay marked with nothing saying why. Asked again: it can have been put right beside the question.
                onCancel: () => { const now = judge().rules.errors; if (now.length) showError(now.join(' · ')); } });
        }
        // Overridden: the days are no longer refused.
        if (rules.errors.length) weekGrid.querySelectorAll('.day-row.row-error').forEach(r => r.classList.remove('row-error'));

        // ANNUAL LEAVE (admin-al-week-save.js). The day map makes a SWAPPED-IN day on record cost a day: its `shift` override is
        // still there, the leave not yet written.
        const alPlan = plan.leave;
        // Ordinarily the collector has already refused; this is reached when its input was stale.
        if (alPlan.unanswered.length) {
            alPlan.unanswered.forEach(d => {
                const row = /** @type {HTMLElement|null} */ (doc.querySelector(`.day-row[data-date="${d}"]`));
                if (!row) return;
                row.classList.add('row-error');
                warnRestDay(row);
            });
            return showError(alPlan.unanswered.map(d => restDayRefusal(formatDisplay(d))).join(' · '));
        }
        const { overage } = alPlan;
        let said = _overageSaid(overage);
        if (overage && said !== agreed) {
            return askOverAllowance({ msg: overage.headline, sub: overage.detail, resume: () => save(rules.errors, said),
                recheck: () => { const now = judge().leave.overage; said = _overageSaid(now); return now; } });   // asked again when the allowances land, or the leave changes
        }

        // The receipt names the days the plan leaves alone, never a silent drop, and which of them still show leave.
        await executeSave(alPlan.toSave, toDelete, alPlan.skipped, alPlan.keptLeave);
        } catch (err) {
            console.error('[Admin] Save handler error:', err);
            showError(asksReload('Something went wrong — reload the page and try again.'));
        } finally {
            // On every exit path, recomputed from the grid.
            setSaveInFlight(false);
        }
    };
    return () => save([]);
}
