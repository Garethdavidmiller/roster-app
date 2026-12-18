// @ts-check
// admin-al-week-save.js — what a week-grid save does about the ANNUAL LEAVE in it: which leave it writes,
// which days it leaves alone, and whether the year is over-booked. No DOM, no Firestore, no state (the DOM
// half is admin-app.js; what a date MEANS is admin-al-projection.js).
//
// TWO ORDERINGS THAT ARE LOAD-BEARING:
//   1. THE DROPS COME BEFORE THE AFTER PICTURE: the over-allowance check counts the year from the overrides as
//      they will stand (`overridesAfterSave` of the batch that is WRITTEN), so a day answered "rest day — free",
//      unanswered or changed under its answer is out of the batch first — counted, it would charge leave the
//      save never writes.
//   2. THE OVERAGE READS THE PROJECTION'S `consuming`, not the batch: a rest day just declared swapped is not
//      yet a `shift` anywhere, so re-deriving would let a member with one day left book two.
// Today's one caller refuses a save with `changedUnder` days before it reads `overage` (admin-week-save-flow.js),
// so the changed-under exclusion in ordering 1 is not reachable from the page: it is this function's CONTRACT,
// held by its own test, so a second caller cannot be handed an overage that costs days it will never write.
// Days left alone are RETURNED, never silently dropped — the receipt names them.
//
// FROM 30 NOV 2026 THE GRID ASKS NOTHING "FREE" (owner): the warning has one answer, "Use a leave day", so a
// rest day is accepted (written, counting) or unanswered (withheld, named). The "free" path remains for 25/26
// December (dropped unasked) and a caller's `false`. The grid's rest days are `restDayLeaveDates`
// (`askRecordedRest`).
//
// "LEFT ALONE" IS TWO DIFFERENT DAYS: a day answered free may already HOLD leave (old records without
// `replacedType`) — answering is not an instruction to delete, so the Calendar still shows 🏖️. `keptLeave`
// is that SUBSET of `skipped`, so the receipt can say which is which.

import { projectAlBooking, projectAlOverage, overridesAfterSave } from './admin-al-projection.js';

/**
 * Decide what a week-grid save writes about annual leave: the LEAVE half of `planAlWeekSave`, with no
 * over-allowance check. The Change a Shift preview asks only this (`previewChanges`, admin-day-change.js): it
 * holds no year of records to cost against, so an overage worked out there would be a guess, and it redraws on
 * every keystroke.
 *
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member the team-member object; without it nothing can be judged
 * @param {any[]} args.toSave the batch as collected from the grid — every type, not only leave
 * @param {string[]} [args.toDelete] Firestore ids this save also deletes
 * @param {Map<string, any>|null} [args.ovByDate] the member's overrides in play, keyed by date
 * @param {Map<string, boolean>|null} [args.swapAnswers] THIS SAVE's answers: date → swapped?
 * @returns {{toSave: any[], skipped: string[], keptLeave: string[], unanswered: string[], changedUnder: string[], consuming: string[]}}
 *   `toSave` is the batch to write — the SAME array when nothing was dropped. `unanswered` are the
 *   rest days whose question has not been answered: they are WITHHELD from the batch and the caller
 *   must refuse the save and name them (see the block beside the filter below). `changedUnder` are the
 *   days answered about a record that has changed since — withheld too, and refused (the block after
 *   it). `skipped` are the dates deliberately left alone, in date order. `keptLeave` is the SUBSET of
 *   those that still hold a leave record afterwards, so the receipt can avoid telling a manager a day is
 *   clear when the Calendar is about to show leave on it. `consuming` are the days the written leave
 *   charges (ordering 2 in the header).
 */
export function planAlLeave({ member, toSave, toDelete = [], ovByDate = null, swapAnswers = null }) {
    let alInBatch = toSave.filter(e => e.type === 'annual_leave');
    if (!alInBatch.length) return { toSave, skipped: [], keptLeave: [], unanswered: [], changedUnder: [], consuming: [] };

    // The grid's rest days are `restDayLeaveDates` (owner, 30 Nov 2026): a rest day recorded on the day is
    // warned about too, and an accepted warning (`swapAnswers` true) writes leave that counts.
    const proj = projectAlBooking({ member, dates: alInBatch.map(e => e.date), ovByDate, swapAnswers, askRecordedRest: true });

    /** @type {string[]} */
    let skipped = [];
    /** @type {string[]} */
    let keptLeave = [];
    let batch = toSave;
    if (proj.answeredFree.length) {
        const free = new Set(proj.answeredFree);
        // Only the LEAVE on those dates is dropped. A save can carry more than one row for a date
        // — a Sunday RD correction beside it, say — and none of that was answered "free".
        batch     = toSave.filter(e => !(e.type === 'annual_leave' && free.has(e.date)));
        alInBatch = alInBatch.filter(e => !free.has(e.date));
        skipped   = proj.answeredFree;
        // Which of them the reader will still see leave on. Read from the record in play rather
        // than from the batch: the batch is what this save proposed, and what survives the save is
        // what was already there. A date being DELETED in the same save is not kept.
        keptLeave = skipped.filter(date => {
            const held = ovByDate?.get(date);
            return !!held && held.type === 'annual_leave' && !toDelete.includes(held.id);
        });
    }

    // AN UNANSWERED REST DAY IS NEVER WRITTEN (`projectAlBooking`: it "blocks the save"); written, the leave
    // cost nothing. The coordinator's per-row check usually names it first, but its input can be STALE
    // (`row.dataset.alSwapAsk` is written once per render, while a colleague's delete can turn a row into an
    // asked one with no question on screen). So the decision lives HERE beside the projection. Withholding is
    // the safe direction: a day not recorded is visible; free leave is not until somebody counts.
    if (proj.unanswered.length) {
        const open = new Set(proj.unanswered);
        batch = batch.filter(e => !(e.type === 'annual_leave' && open.has(e.date)));
    }

    // ── AND AN ANSWER THE RECORD NO LONGER ASKS FOR IS NEVER APPLIED ─────────────────────────────────
    //
    // The mirror of the block above: the row asked about its rest day and was answered, and a read landing
    // since put a record on the day that SETTLES the question — an imported shift, a colleague's RDW. Reading
    // the fresh map, the projection stops asking and drops the answer, so the answered day would be written
    // at a cost nobody agreed, or a stale "Yes, swapped" would record `replacedType: 'shift'` (the `swapped`
    // flag, admin-overrides.js) while the allowance check counted the day free. The answer was given about a
    // day that has changed under it, so the day is withheld as an unanswered one is, and the caller refuses
    // the save and says the day has changed. (The commit's own check would refuse a colleague's save of the
    // day; an import, at its own id, it does not see.)
    const askedNow = new Set(proj.asked);
    const stale = [...new Set(alInBatch.filter(e => swapAnswers?.has?.(e.date) && !askedNow.has(e.date)).map(e => e.date))].sort();
    if (stale.length) {
        const changed = new Set(stale);
        batch = batch.filter(e => !(e.type === 'annual_leave' && changed.has(e.date)));
    }

    return {
        toSave: batch,
        skipped,
        keptLeave,
        unanswered: proj.unanswered,
        changedUnder: stale,
        consuming: proj.consuming.filter(d => !stale.includes(d)),
    };
}

/**
 * Decide what a week-grid save writes about annual leave, and whether it leaves a year over-booked.
 *
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member the team-member object; without it nothing can be judged
 * @param {string} args.memberName the name the overage message is written about
 * @param {any[]} args.toSave the batch as collected from the grid — every type, not only leave
 * @param {string[]} [args.toDelete] Firestore ids this save also deletes
 * @param {Map<string, any>|null} [args.ovByDate] the member's overrides in play, keyed by date
 * @param {Map<string, boolean>|null} [args.swapAnswers] THIS SAVE's answers: date → swapped?
 * @param {any[]} [args.overrides] every override on record, for the year's existing leave
 * @param {boolean} [args.figuresUnchecked] the clerks' allowances are not known: a save that takes from a year
 *        warns rather than passing in silence (`projectAlOverage`)
 * @param {boolean} [args.figuresLastChecked] with it: the figures held are the clerks' as last checked, and the warning says so
 * @returns {{toSave: any[], skipped: string[], keptLeave: string[], unanswered: string[], changedUnder: string[], overage: any}}
 *   `planAlLeave`'s answer, and `overage`: the confirmation message, or `null`.
 */
export function planAlWeekSave({ member, memberName, toSave, toDelete = [],
                                ovByDate = null, swapAnswers = null, overrides = [], figuresUnchecked = false, figuresLastChecked = false }) {
    const { consuming, ...plan } = planAlLeave({ member, toSave, toDelete, ovByDate, swapAnswers });
    // The allowance AFTER this save (6 Nov 2026 review): recording or removing a worked Boxing Day
    // gives or takes its day in lieu, so the batch is costed against what the allowance will be.
    // Ordering 1 (header): it is built from the SURVIVING batch, so a day left alone is counted as it
    // stands, not as leave this save never writes. With no leave in the batch it spends nothing, and can
    // still leave the member over — deleting a worked Boxing Day at their limit takes back the day in lieu.
    // Only a year whose allowance FALLS, or whose counted leave rises, is checked (`projectAlOverage`), so an
    // unrelated save never raises the bar.
    const after = overridesAfterSave(overrides, { memberName,
        // A declared swap is the entry's `swapped`, or this save's answer for the day: either way the
        // writer records contracted work under the leave, so the after picture must too.
        writes: plan.toSave.map(e => ({ date: e.date, type: e.type, value: e.value,
            swapped: e.swapped === true || (e.type === 'annual_leave' && swapAnswers?.get?.(e.date) === true) })), deleteIds: toDelete });
    return { ...plan, overage: projectAlOverage({ member, memberName, overrides, consuming, after, figuresUnchecked, figuresLastChecked }) };
}

/**
 * The over-allowance question a DELETE owes — Saved Changes' ✕ and Delete selected, and the Recorded dates
 * lists' ✕ (`deletePeriodOverrides`, admin-app.js). Deleting a worked Boxing Day takes back the day in lieu
 * its work earned, which can leave somebody over. This is the planner's own delete-only path
 * (`planAlWeekSave` with nothing to save), so the two cannot disagree, asked per member whose records
 * `isRead` says have been read: a question asked of records that have not been is a guess
 * (admin-range-booking.js refuses a save on them for the same reason).
 * Asked on the clerks' figures as the week grid's save is (`figuresUnchecked`, `figuresLastChecked`): a delete
 * that takes back a day in lieu while they are unread warns that the sheet could not be checked.
 * @param {{ rows: any[], members: any[], overrides: any[], isRead: (name: string) => boolean,
 *           figuresUnchecked?: boolean, figuresLastChecked?: boolean }} args
 *   `rows` the records being deleted, as shown (an id where the page holds no record is skipped)
 * @returns {{ headline: string, detail: string }|null} the first overage found, or null
 */
export function planAlDelete({ rows, members, overrides, isRead, figuresUnchecked = false, figuresLastChecked = false }) {
    /** @type {Map<string, string[]>} */ const byMember = new Map();
    for (const r of rows) if (r?.memberName) byMember.set(r.memberName, [...(byMember.get(r.memberName) ?? []), r.id]);
    for (const [memberName, toDelete] of byMember) {
        const member = members.find(m => m.name === memberName);
        if (!member || !isRead(memberName)) continue;
        const { overage } = planAlWeekSave({ member, memberName, toSave: [], toDelete, overrides, figuresUnchecked, figuresLastChecked });
        if (overage) return overage;
    }
    return null;
}
