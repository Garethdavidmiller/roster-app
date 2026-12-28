// @ts-check
/**
 * admin-week-save-flow.js — what one press of Change a Shift's Save does: collect the week's rows, refuse what may
 * not be written and say why, wait for the reads the checks need, plan the leave, then commit.
 *
 * It decides none of it: the rows are admin-week-collect.js's, the days that take no change admin-shift-rules.js's,
 * the leave admin-al-week-save.js's, the write admin-overrides.js's. Here are the order they run in and the DOM half.
 *
 * THE ORDER IS THE CONTRACT. The rest-gap and allowance checks read the cache, so Save is set IN FLIGHT before the
 * waits, not merely disabled, or a keystroke re-arms it; and the week grid is held still (`grid`), because the batch
 * is collected BEFORE the waits and the landing save redraws every row, so a day edited meanwhile would be written as
 * collected, or lost. The `finally` restores both on every exit. Nothing is planned for a member whose records were
 * not read: they read as an empty week, a rest gap missed and no leave taken.
 *
 * ONLY THE MASTER ADMIN MAY OVERRIDE the shortest rest, the most days in a row and October's 13-hour night (owner; `canOverride`,
 * admin-shift-rules.js). The page's bar asks, with the usual sentences and an "Override and save" button, and nothing is
 * held behind it: the press runs the WHOLE save again, handed the sentences that were read. A sentence that is not one of
 * those asks again, so nothing unread is ever overridden, and leave over the allowance is still its own question.
 */

import { teamMembers, CONFIG } from './roster-data.js';
import { executeSave, validateShiftRules, formatDisplay, setSaveInFlight, whenOverridesReady, hasOverrideAuthorityFor,
    buildMemberDateMap, getAllOverrides, refusedLine } from './admin-overrides.js';
import { allowanceFiguresState, allowanceFiguresHeld, whenAllowanceFigures, loadFailedFor, withManualDuplicates } from './admin-override-store.js';
import { unreadLine } from './admin-override-coverage.js';
import { _syncAlSwap } from './admin-week-row-state.js';
import { checkDayRules, canOverride, overrideHeadline } from './admin-shift-rules.js';
import { collectWeekRows, restDayRefusal } from './admin-week-collect.js';
import { planAlWeekSave } from './admin-al-week-save.js';
import { figuresTrust } from './admin-al-projection.js';
import { asksReload } from './status-text.js';

/**
 * The Save button's handler, over the page's handles.
 * @param {{ doc: Document, weekGrid: HTMLElement, fieldMember: HTMLSelectElement, showError: (msg: string) => void,
 *           hideFeedback: () => void,
 *           askOverAllowance: (o: { msg: string, sub: string, batch: { toSave: any[], toDelete: any[], skipped: any, kept: any },
 *                                    recheck: () => ({ headline: string, detail: string }|null) }) => void,
 *           mayOverride: () => boolean,
 *           askOverride: (o: { msg: string, sub: string, resume: () => Promise<void>, onCancel: () => void }) => void,
 *           whose?: () => 'their'|'your' }} deps
 *   `askOverAllowance`: the over-allowance bar's `show` (admin-confirm-bar.js), which holds the batch while it asks
 *   `mayOverride`: is this the master admin, asked at each press; `askOverride`: the same bar, for a rule they may override; `whose`: to the reader
 * @returns {() => Promise<void>}
 */
export function createWeekSave({ doc, weekGrid, fieldMember, showError, hideFeedback, askOverAllowance, mayOverride, askOverride, whose = () => 'their' }) {
    /** @param {string[]} read the rule sentences the master admin has read and overridden @returns {Promise<void>} */
    const save = async (read) => {
        try {
        hideFeedback();
        const memberName = fieldMember.value;
        if (!memberName) return showError('Choose a name at the top first.');

        weekGrid.querySelectorAll('.day-row.row-error').forEach(r => r.classList.remove('row-error'));

        const collected = collectWeekRows({ rows: /** @type {NodeListOf<HTMLElement>} */ (weekGrid.querySelectorAll('.day-row')),
            memberName, formatDate: formatDisplay });
        let toSave = collected.toSave;
        const { toDelete, errors, swapAnswers } = collected;

        if (errors.length)                    return showError("Can’t save — " + errors.join(' · '));
        if (!toSave.length && !toDelete.length) return showError('No changes to save.');

        // IN FLIGHT and the week held, before the waits (header).
        setSaveInFlight(true, { grid: true });
        await whenOverridesReady();
        await whenAllowanceFigures();   // bounded; the allowance check must not run on figures still on their way
        // …and refuse unless THIS MEMBER's records were read (header).
        if (!hasOverrideAuthorityFor(memberName)) return showError(unreadLine(loadFailedFor(memberName), { act: 'save', whose: whose() }));

        // Before the start date; an Other day, a Spare turn or an absence on Christmas Day or Boxing Day
        // (admin-shift-rules.js). Here, because an absence there turns on the saved records.
        const dayRules = checkDayRules({ toSave, member: teamMembers.find(m => m.name === memberName), formatDate: formatDisplay,
            ovByDate: buildMemberDateMap(memberName), whose: whose() });
        dayRules.failedDates.forEach(d => weekGrid.querySelector(`.day-row[data-date="${d}"]`)?.classList.add('row-error'));
        if (dayRules.errors.length)           return showError("Can’t save — " + dayRules.errors.join(' · '));

        // THE SHIFT RULES: the longest shift, the shortest rest between two, the most days in a row (admin-shift-rules.js).
        // A removed day's older hand-made copies go with it (executeSave), so neither check may read one as what it still holds.
        const removed = () => [...withManualDuplicates(toDelete)];
        const rules = validateShiftRules(toSave, memberName, removed());
        if (rules.errors.some(e => !read.includes(e))) {
            const words = rules.errors.join(' · ');
            if (!canOverride(rules.broken)) return showError(words);
            if (!mayOverride()) return showError(`${words}. If it’s right, ask ${CONFIG.MASTER_ADMIN} to save it.`);
            // A line each: the bar keeps the breaks (admin-grid.css).
            return askOverride({ msg: overrideHeadline(memberName, rules.broken), sub: rules.errors.map(e => (rules.errors.length > 1 ? `• ${e}` : e)).join('\n'),
                resume: () => save(rules.errors),
                onCancel: () => showError(words) });   // or the days stay marked with nothing saying why
        }
        // Overridden: the days are no longer refused.
        if (rules.errors.length) weekGrid.querySelectorAll('.day-row.row-error').forEach(r => r.classList.remove('row-error'));

        // ANNUAL LEAVE (admin-al-week-save.js). `buildMemberDateMap` makes a SWAPPED-IN day on record cost a day: its
        // `shift` override is still there, the leave not yet written.
        const asked = toSave;   // a re-check plans it again from the same rows
        const planNow = () => planAlWeekSave({
            member: /** @type {import('./roster-data.js').TeamMember} */ (teamMembers.find(m => m.name === memberName)),
            memberName, toSave: asked, toDelete: removed(),
            ovByDate: buildMemberDateMap(memberName), swapAnswers, overrides: getAllOverrides(),
            ...figuresTrust({ state: allowanceFiguresState, held: allowanceFiguresHeld }),
        });
        const alPlan = planNow();
        // Ordinarily the collector has already refused; this is reached when its input was stale. The rest-day
        // warning is PUT on each row: it was drawn before the record that settled it went, so the refusal would name
        // a warning nobody could see.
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
        // …and a day answered about a record that has changed since, refused in the words of the commit's own check.
        if (alPlan.changedUnder.length) {
            alPlan.changedUnder.forEach(d => weekGrid.querySelector(`.day-row[data-date="${d}"]`)?.classList.add('row-error'));
            return showError(refusedLine(alPlan.changedUnder));
        }
        toSave = alPlan.toSave;
        // The receipt names the days the plan leaves alone, never a silent drop, and which of them still show leave;
        // held with the batch while the bar asks.
        const skipped = alPlan.skipped, kept = alPlan.keptLeave;
        if (alPlan.overage) {
            askOverAllowance({ msg: alPlan.overage.headline, sub: alPlan.overage.detail, batch: { toSave, toDelete, skipped, kept },
                recheck: () => planNow().overage });   // asked again when the clerks' allowances land
            return;
        }

        await executeSave(toSave, toDelete, skipped, kept);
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
