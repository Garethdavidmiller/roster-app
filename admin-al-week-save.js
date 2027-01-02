// @ts-check
// admin-al-week-save.js — what a week-grid save does about the ANNUAL LEAVE in it: which leave it writes, which days
// it leaves alone, and whether the year is over-booked. No DOM, no Firestore, no state. What a date MEANS is
// admin-al-projection.js.
//
// TWO ORDERINGS THAT ARE LOAD-BEARING:
//   1. THE DROPS COME BEFORE THE AFTER PICTURE. The over-allowance check counts the batch that is WRITTEN, so a day
//     answered free, unanswered or changed under its answer leaves the batch first, or it would charge leave the save
//     never writes.
//   2. THE OVERAGE READS THE PROJECTION'S `consuming`, not the batch: a rest day just declared swapped is not yet a
//     `shift` anywhere, so re-deriving would let a member with one day left book two.
// The page refuses a save with `changedUnder` days before it reads `overage` (admin-week-save-flow.js), so leaving
// them out of the overage is this function's own CONTRACT, held by its test for a second caller.
// Days left alone are RETURNED, never silently dropped: the receipt names them.
//
// THE GRID ASKS NOTHING "FREE" (owner decision): the warning has one answer, "Use a leave day", so a rest day is
// accepted (written, counting) or unanswered (withheld, named). The "free" path remains for 25/26 December (dropped
// unasked) and a caller's `false`.
//
// "LEFT ALONE" IS TWO DIFFERENT DAYS: a day answered free may already HOLD leave, and answering is not an instruction
// to delete it. `keptLeave` is that SUBSET of `skipped`, so the receipt can say which is which.

import { projectAlBooking, projectAlOverage, overridesAfterSave, leaveYearWords } from './admin-al-projection.js';

/**
 * The LEAVE half of `planAlWeekSave`, with no over-allowance check. The Change a Shift preview asks only this (through
 * admin-week-plan.js): the clerks' figures may still be on their way, so an overage there would be a guess.
 *
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member without it nothing can be judged
 * @param {any[]} args.toSave the batch from the grid — every type, not only leave
 * @param {string[]} [args.toDelete] Firestore ids this save also deletes
 * @param {Map<string, any>|null} [args.ovByDate] the member's overrides in play, keyed by date
 * @param {Map<string, boolean>|null} [args.swapAnswers] THIS SAVE's answers: date → swapped?
 * @returns {{toSave: any[], skipped: string[], keptLeave: string[], unanswered: string[], changedUnder: string[],
 *   consuming: string[]}}
 *   `toSave` the batch to write, the SAME array when nothing was dropped. `unanswered` (no answer yet) and
 *     `changedUnder` (the record changed since the answer) are WITHHELD, and the caller must refuse the save and name
 *     them. `skipped` the dates left alone, in order; `keptLeave` those of them that still hold leave. `consuming`
 *     the days the written leave charges.
 */
export function planAlLeave({ member, toSave, toDelete = [], ovByDate = null, swapAnswers = null }) {
    let alInBatch = toSave.filter(e => e.type === 'annual_leave');
    if (!alInBatch.length) return { toSave, skipped: [], keptLeave: [], unanswered: [], changedUnder: [], consuming: [] };

    const proj = projectAlBooking({ member, dates: alInBatch.map(e => e.date), ovByDate, swapAnswers, askRecordedRest: true });

    /** @type {string[]} */
    let skipped = [];
    /** @type {string[]} */
    let keptLeave = [];
    let batch = toSave;
    if (proj.answeredFree.length) {
        const free = new Set(proj.answeredFree);
        // Only the LEAVE on those dates: a save can carry another row for a date, a Sunday RD correction say.
        batch     = toSave.filter(e => !(e.type === 'annual_leave' && free.has(e.date)));
        alInBatch = alInBatch.filter(e => !free.has(e.date));
        skipped   = proj.answeredFree;
        // Read from the record in play, not the batch, which is only what this save proposed.
        keptLeave = skipped.filter(date => {
            const held = ovByDate?.get(date);
            return !!held && held.type === 'annual_leave' && !toDelete.includes(held.id);
        });
    }

    // AN UNANSWERED REST DAY IS NEVER WRITTEN: the leave would cost nothing. The per-row check usually names it
    // first, but its input can be STALE (`row.dataset.alSwapAsk` is written once per render, while a colleague's
    // delete can turn a row into an asked one), so it is decided here. Withholding is the safe direction: a missing
    // day is visible, free leave is not.
    if (proj.unanswered.length) {
        const open = new Set(proj.unanswered);
        batch = batch.filter(e => !(e.type === 'annual_leave' && open.has(e.date)));
    }

    // AND AN ANSWER THE RECORD NO LONGER ASKS FOR IS NEVER APPLIED. A read landing since the answer can settle the
    // question (an imported shift, a colleague's RDW); the day would then be written at a cost nobody agreed, or as
    // `replacedType: 'shift'` while the check counted it free. So it is withheld and the caller says it has changed.
    // The commit's own check does not see an import, which has its own id.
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

/** @typedef {{ overrides: any[], memberName: string, toSave: any[], toDelete?: string[], swapAnswers?: Map<string, boolean>|null }} WeekBatch  `toSave` as it will be written, `toDelete` every id that goes */
/** The records as a week's save leaves them. Either way of declaring a swap: the writer records contracted work under the leave, so this must too.
 *  @param {WeekBatch} a */
const recordsAfterWeek = ({ overrides, memberName, toSave, toDelete = [], swapAnswers = null }) => overridesAfterSave(overrides, { memberName,
    writes: toSave.map(e => ({ date: e.date, type: e.type, value: e.value,
        swapped: e.swapped === true || (e.type === 'annual_leave' && swapAnswers?.get?.(e.date) === true) })), deleteIds: toDelete });

/** What a week's save does to each year's leave, as every delete says it (`leaveYearWords`): the preview's words and the receipt's.
 *  @param {WeekBatch & { member: import('./roster-data.js').TeamMember|null|undefined }} a @returns {string} */
export function weekYearWords({ member, ...batch }) {
    const gone = new Set(batch.toDelete), dates = [...batch.toSave.map(e => e.date), ...batch.overrides.filter(o => gone.has(o?.id)).map(o => o.date)];
    return leaveYearWords({ member, overrides: batch.overrides, after: recordsAfterWeek(batch), dates });
}

/**
 * What a week-grid save writes about annual leave, and whether it leaves a year over-booked.
 *
 * @param {object} args
 * @param {import('./roster-data.js').TeamMember|null|undefined} args.member without it nothing can be judged
 * @param {string} args.memberName the name the overage message is about
 * @param {any[]} args.toSave as `planAlLeave`
 * @param {string[]} [args.toDelete] as `planAlLeave`
 * @param {Map<string, any>|null} [args.ovByDate] as `planAlLeave`
 * @param {Map<string, boolean>|null} [args.swapAnswers] as `planAlLeave`
 * @param {any[]} [args.overrides] every override on record, for the year's existing leave
 * @param {boolean} [args.figuresUnchecked] as `projectAlOverage`
 * @param {boolean} [args.figuresLastChecked] as `projectAlOverage`
 * @returns {{toSave: any[], skipped: string[], keptLeave: string[], unanswered: string[], changedUnder: string[], overage: any}}
 *   `planAlLeave`'s answer, and `overage`: the confirmation message, or `null`.
 */
export function planAlWeekSave({ member, memberName, toSave, toDelete = [],
                                ovByDate = null, swapAnswers = null, overrides = [], figuresUnchecked = false, figuresLastChecked = false }) {
    const { consuming, ...plan } = planAlLeave({ member, toSave, toDelete, ovByDate, swapAnswers });
    // Built from the SURVIVING batch (ordering 1). With no leave in it the save spends nothing and can still leave
    // the member over: deleting a worked Boxing Day at their limit takes back its day in lieu.
    const after = recordsAfterWeek({ overrides, memberName, toSave: plan.toSave, toDelete, swapAnswers });
    return { ...plan, overage: projectAlOverage({ member, memberName, overrides, consuming, after, figuresUnchecked, figuresLastChecked }) };
}

/**
 * The over-allowance question a DELETE owes — Saved Changes and the Recorded dates lists — because deleting a worked
 * Boxing Day takes back its day in lieu. The planner's own path with nothing to save, so the two cannot disagree.
 * Asked only of members whose records `isRead` says have been read: otherwise it is a guess.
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
