// @ts-check
/**
 * admin-tips.js — CARD_TIPS for admin.html's `?` panels.
 *
 * Data, no DOM, in the shape `tips-lightbox.js` renders and `tips-content.test.mjs` pins. An item or section marked
 * `adminOnly` shows to the admin and managers, `staffOnly` to a self-service member. The Huddle, roster and
 * staff-login tips are in operations-tips.js, `notifications` in Settings'. `al-copy-parity.test.mjs` reads the
 * Annual Leave entry from here.
 */

import { CONFIG } from './roster-data.js';
import { LIMIT_WORDS } from './admin-shift-rules.js';

/** Beside the save and beside the delete, the same words (owner, 28 Dec 2026). "Before you do anything else": it undoes the last
 *  change only, and its bar goes at the next press (admin-undo.js, admin-feedback.js). */
const UNDO = { icon: '↩️', html: 'Saved or deleted by mistake? Select <strong>Undo</strong> in the navy bar at the foot of the page, before you do anything else.' };

/** Keyed by the `data-card` attribute on each `.btn-card-tips` button. */
export const CARD_TIPS = {
    'change-shift': {
        title: 'Change a Shift',
        sections: [
            { heading: 'One shift', items: [
                { icon: '1️⃣', html: 'Choose a <strong>name</strong> and a <strong>week</strong> at the top.', adminOnly: true },
                { icon: '1️⃣', html: 'Select the <strong>week</strong> at the top, using the arrows or the date picker.', staffOnly: true },
                // THE WORDS DESCRIBE WHAT THE SCREEN DRAWS (owner decision): a reader compares them with the row.
                { icon: '2️⃣', html: 'Tick a day, then choose its type (a day with a saved change shows its types already). The row takes the colour of what it will become (teal for leave), to show it is ready to save.' },
                { icon: '3️⃣', html: 'Select <strong>Save changes</strong> when you have finished.' },
                UNDO,
                { icon: '🔁', html: '<strong>Base roster</strong> — the usual pattern for that day, before any change. A changed day keeps showing it on the right, so you can compare the two.' },
                { icon: '☑️', html: 'A ticked day with no type yet is shaded lightly, and saves nothing until it has one.' },
                // Three of the six pills are off on a Sunday, and Other offers Spare alone there; 25 and 26 December
                // have no Other pill (admin-day-pills.js). admin-day-pills.test.mjs holds these words to the row.
                { icon: '🗓️', html: 'A <strong>Sunday</strong> offers only <strong>RDW</strong>, <strong>Rest Day</strong> and, under <strong>Other</strong>, <strong>Spare</strong>. Sundays are not contracted, so leave and absence cannot be recorded on one and a worked Sunday is always RDW.' },
                { icon: '🎄', html: '<strong>Christmas Day</strong> and <strong>Boxing Day</strong> can’t be an Other day (training, meetings and the rest) or a Spare turn.' },
                { icon: '🎨', html: 'A row already carrying a change shows <strong>Saved</strong> beside its date. Saving over one replaces what was there, so check those rows before you save.' },
                { icon: '⏰', html: 'A change is not saved if it:<ul><li>leaves less than <strong>' + LIMIT_WORDS.rest + '</strong> between two shifts,</li><li>puts somebody at work more than <strong>' + LIMIT_WORDS.run + '</strong>, or</li><li>makes a night longer than <strong>' + LIMIT_WORDS.shift + '</strong> because the clocks go back in October.</li></ul>Spare days with no shift yet are not counted.' },
                // Owner decision: only the master admin may override (admin-week-save-flow.js).
                { icon: '⚠️', html: 'If a change like that is right, only ' + CONFIG.MASTER_ADMIN + ' can save it, with <strong>Override and save</strong>: anybody else needs to ask. A shift longer than <strong>' + LIMIT_WORDS.shift + '</strong> by the clock can’t be saved by anybody.' },
                // Owner decision: a tick chooses a day for Apply, and never removes anything.
                { icon: '🗑️', html: 'To remove a saved change, select its type again — the day reads <strong>⚠ Removing</strong> — then <strong>Save changes</strong>. A tick only chooses a day for <strong>Apply</strong>.' },
                // Both ways, for both pointers: a mouse cannot swipe.
                { icon: '↔️', html: 'Move between weeks with <strong>‹</strong> and <strong>›</strong>, or swipe the week sideways on a phone. <strong>📍 Back to this week</strong> returns you to the current week.' },
            ]},
            { heading: 'Several days at once', items: [
                { icon: '1️⃣', html: 'Open <strong>Apply to multiple days at once</strong>, above the days. Then use <strong>Mon–Fri</strong>, <strong>Working days</strong> or <strong>All 7</strong> — or tick the days you want individually.' },
                { icon: '2️⃣', html: 'Pick a type, and add a start and end time if it needs one.' },
                // The button names the type's full LABEL (admin-bulk-bar.js), never "AL".
                { icon: '3️⃣', html: 'Select the <strong>Apply</strong> button under the pills, which names the type (<em>Apply “Annual Leave” to ticked days</em>), then <strong>Save changes</strong>.' },
                { icon: 'ℹ️', html: 'Until a day is ticked and a type is chosen, <strong>Apply</strong> is greyed out, and the line under it says which is still missing.' },
                { icon: '🏖️', kind: 'al', html: 'For a run of annual leave or absence, use the two cards beside this one (below it on a phone): each records a whole date range in one go.' },
            ]},
            { heading: 'What each type means', items: [
                { icon: '🏖️', kind: 'al', html: '<strong>AL</strong> — annual leave.' },
                { icon: '🪑', kind: 'sick', html: '<strong>Absent</strong> — away for any reason; only the dates are saved, never the reason.' },
                // Owner decision: one warning, one accept, and an unaccepted day is not saved: Save refuses the week until it is settled.
                { icon: '⚠️', html: '<strong>AL on a rest day</strong> — the row warns that leave there uses a leave day. Select <strong>Use a leave day</strong> to record it, or another type; until you do, nothing in the week is saved.' },
                { icon: '📅', html: '<strong>Shift</strong> — a confirmed working shift. Use it to confirm a Spare week, change shift times, or record an agreed swap with a colleague.' },
                { icon: '💼', kind: 'rdw', html: '<strong>RDW</strong> — Rest Day Working. Use it when somebody works a full shift on their rest day.' },
                { icon: '🏠', html: '<strong>Rest Day</strong> — puts a working day back to a rest day.' },
                // All six flavours and Spare: one left out is one nobody knows exists.
                { icon: '🏷️', kind: 'other', html: '<strong>Other</strong> — open the pill to choose: training, induction, assessment, team day, union, meeting, or <strong>Spare</strong> (a Spare day: on standby, shift not yet assigned).' },
                { icon: '⏱️', kind: 'other', html: '<strong>How an Other day pays</strong> — as the day underneath, unless <strong>Pay as Rest Day Working (RDW)</strong> is ticked.<ul><li>On a rest day it is always ticked, and cannot be unticked.</li><li>On a day they were rostered to work, tick it yourself to pay the day as Rest Day Working.</li><li>Add times if you know them. Left blank, it pays as the day underneath, or eight hours on a rest day.</li></ul>' },
            ]},
        ],
    },
    'annual-leave': {
        title: 'Record Annual Leave',
        sections: [
            { items: [
                // Recording is not asking (ROADMAP.md → "Formal AL management"): the words a newcomer needs first.
                { icon: '🤝', html: 'This records leave that has <strong>already been agreed</strong>. It does not ask for it.', adminOnly: true },
                { icon: '🤝', html: 'Agree the leave with <strong>your manager</strong> first, as usual. This records it and keeps your balance. It does not ask for it.', staffOnly: true },
                // Owner decision: the range skips every rest day and asks nothing; leave on one is Change a Shift's.
                { icon: '🏖️', html: 'Choose the <strong>name at the top of the page</strong>, then a date range.<ul><li>Sundays never use a leave day.</li><li>A <strong>rest day</strong> in the range is skipped: nothing is recorded there.</li><li>If the member swapped a working day onto a rest day and is on leave on it, record that day in <strong>Change a Shift</strong>.</li></ul>', adminOnly: true },
                { icon: '🏖️', html: 'Select a date range.<ul><li>Sundays never use a leave day.</li><li>A <strong>rest day</strong> in the range is skipped: nothing is recorded there.</li><li>If you swapped a working day onto a rest day and are on leave on it, record that day in <strong>Change a Shift</strong>.</li></ul>', staffOnly: true },
                // The preview is a COUNT and a span: never invite a check of what is not on screen.
                { icon: '👀', html: 'Before you save you are told <strong>how many days of leave</strong> the range uses and the dates it spans. Sundays and rest days are never in that count, and each rest day skipped is named.' },
                // `rangeSundayCorrections` and `rangeWorkedSundays` (admin-al-projection.js), named on the preview.
                { icon: '📅', html: 'If the base roster has a shift or a <strong>Spare</strong> day on a Sunday in the range, that Sunday is set as a rest day, and you are told. One already saved as worked stays as it is.' },
                // Owner decision: a Spare week (CEA and CES) uses at most four days of leave (SPARE_WEEK_MAX_DAYS,
                // al-entitlement.js), counted on the week as rostered, so days since given shifts are in the four
                // too.
                { icon: '📋', kind: 'spare', html: 'A <strong>Spare</strong> day — on standby, shift not yet assigned — uses one day of leave.<ul><li><strong>CEA and CES:</strong> a Spare week never uses more than <strong>4</strong>. A whole Spare week off uses 4 days, not 6, even when the roster has since given some of its days a shift.</li><li><strong>Dispatchers:</strong> Spare days use one each.</li></ul>' },
                { icon: '⚠️', html: 'If the booking would take somebody past their allowance for the year you are told, and asked to confirm. It does not stop you.' },
                { icon: '🗓️', html: 'Leave in <strong>January</strong> comes out of that year’s allowance. Once some is booked, <strong>Which year’s allowance</strong> appears under the Record button: a day can come out of the year before instead, while that year still has days left.' },
                // The range skips both days UNLESS work is recorded there: `isWorkingDate` counts a saved RDW or
                // Shift, and leave over it is written. A member due at work is shown on leave at no cost from 2026
                // (christmas-leave.js); a Spare week's are rest days; a worked Boxing Day earns a day in lieu, taken
                // from 27 December where that December needs it and otherwise in the NEXT year's allowance (owner
                // decision; boxingDayLieuYear, al-entitlement.js), and leave over that day takes it back.
                { icon: '🎄', kind: 'al', html: '<strong>Christmas Day</strong> and <strong>Boxing Day</strong> are skipped, because the station is closed, unless work is recorded on the day.<ul><li>From 2026, unless the day is a Sunday, which is never contracted, somebody whose pattern has them at work on either day is shown on leave there automatically, and it costs nothing.</li><li>In a Spare week both are rest days.</li></ul>' },
                { icon: '➕', kind: 'al', html: 'Working <strong>Boxing Day</strong> when the pattern had them at work earns one day of leave in lieu, unless the day is a Sunday.<ul><li>It can be taken from <strong>27 December</strong>: leave later that December that the year’s allowance cannot cover uses it.</li><li>Otherwise it is added to the <strong>next</strong> year’s allowance.</li><li>Leave booked over that worked day takes the day back.</li></ul>' },
            ]},
        ],
    },
    'sick-days': {
        title: 'Record Absence',
        sections: [
            { heading: 'What to use it for', items: [
                // Who is told depends on the absence (owner, 26 Dec 2026). "Unwell", never "sickness" (staff-copy.md).
                { icon: '📣', html: 'Recording an absence here does <strong>not</strong> report it, so do that first.<ul><li>If you’re unwell, or need domestic or emergency leave, report it to the <strong>absence line</strong>.</li><li>For a hospital appointment, ask <strong>your manager</strong>.</li></ul>', staffOnly: true },
                { icon: '📣', html: 'Recording an absence here does <strong>not</strong> report it.<ul><li>Being unwell, domestic leave and emergency leave go to the <strong>absence line</strong>.</li><li>A hospital appointment is granted by a <strong>manager</strong>.</li></ul>', adminOnly: true },
                { icon: '🗓️', html: '<strong>Any kind of absence</strong>, for up to a year at a time.' },
                { icon: '👨‍👩‍👧', html: 'Being unwell, a hospital appointment, a family or domestic emergency, caring for a relative — it is all the same entry here.' },
                { icon: '🪑', kind: 'sick', html: 'You never say why. Only the dates are saved; the reason is not recorded anywhere in the app.' },
            ]},
            { heading: 'Good to know', items: [
                // admin-sick.js + admin-al-projection.js: a Sunday is skipped only where the roster already rests it;
                // one with a shift or a Spare day is set as a rest day. A rest day holding RDW or leave is left as it is, except
                // leave that replaced contracted work (`replacedType: 'shift'`), where the absence shows. A
                // worked Boxing Day goes back to leave or rest (`isChristmasWorkRecord`; owner). The preview names
                // each.
                { icon: '📅', html: 'Pick a start and end date. Rest days, <strong>Christmas Day</strong> and <strong>Boxing Day</strong>, and any day before the person joined (their start date) are skipped for you.' },
                { icon: '🗓️', html: 'A Sunday is never recorded as absence.<ul><li>Where the base roster has a shift or a Spare day on a Sunday in the range, that Sunday is set as a rest day instead.</li><li>A Sunday already saved as worked, by hand or from the weekly roster, stays as it is: change it in <strong>Change a Shift</strong> if it won’t be worked.</li></ul>' },
                { icon: '💼', kind: 'rdw', html: 'A rest day already holding Rest Day Working or leave is usually left as it is: an absence there would not show on the calendar. Leave on a rest day that used a leave day does become absent.' },
                { icon: '🎄', kind: 'al', html: 'Somebody down to work <strong>Boxing Day</strong> who can’t come in: record the absence.<ul><li>The day goes back to Annual Leave, or to a rest day if they weren’t due in.</li><li>Any day of leave in lieu they earned by working it is taken back.</li></ul>' },
                { icon: '👀', html: 'Before you save, the preview counts the days it skips and names any that need a look.' },
                // Never "everybody": the Calendar needs a sign-in.
                { icon: '👁️', html: 'An absence shows on the calendar as 🪑 <strong>Absent</strong> and every colleague can see it, the same as annual leave. What they cannot see is why.' },
            ]},
        ],
    },
    'saved-changes': {
        title: 'Saved Changes',
        sections: [
            { heading: 'Viewing', items: [
                { icon: '🔍', html: 'The list follows the <strong>name chosen at the top of the page</strong>. Select <strong>All staff</strong> above the list for everyone’s changes, and <strong>This person only</strong> to come back.', adminOnly: true },
                { icon: '🔍', html: 'Every day of yours that has been changed from your <strong>base roster</strong>, your usual pattern: leave, absences and shift changes. You see only your own.', staffOnly: true },
                { icon: '📋', html: 'A day marked <strong>Weekly roster</strong> came from the roster the admin uploads each week. You did not record it, but you can still edit or delete it.', staffOnly: true },
                { icon: '📅', html: 'The <strong>month filter</strong> narrows it to one month. It starts on this month, or on <strong>All months</strong> when there is nothing in this one.', adminOnly: true },
                // Staff default to All months on purpose (admin-saved-changes.js).
                { icon: '📅', html: 'The <strong>month filter</strong> narrows it to one month. It starts on <strong>All months</strong>, so leave you have booked for later in the year is not hidden behind it.', staffOnly: true },
            ]},
            { heading: 'Editing and deleting', items: [
                // handleEdit (admin-app.js) moves Change a Shift to that member and week.
                { icon: '✏️', html: 'Select <strong>✎</strong> (Edit) to open that day’s week in <strong>Change a Shift</strong>, change its type or time there, then select <strong>Save changes</strong>.' },
                // Deleting a hand-entered change leaves a roster PDF upload's entry for the day standing
                // (withManualDuplicates takes only older hand-entered copies), so "back to the roster" means that
                // entry where there is one.
                { icon: '🗑️', html: 'Select <strong>✕</strong> (Delete), then again to confirm. That day then goes back to its <strong>Weekly roster</strong> entry if it has one, otherwise to the usual pattern.' },
                UNDO,
                // admin-undo.js, WHOLE OR NOT OFFERED: an import's record is the admin's to write, so nobody else can put it back.
                { icon: '📋', html: 'Only the admin can undo the delete of a <strong>Weekly roster</strong> entry.' },
            ]},
            { heading: 'Where a change came from', adminOnly: true, items: [
                { icon: '📋', html: '<strong>Weekly roster</strong> — from a roster PDF the admin uploaded. A later upload of the same week replaces it, because the PDF is the source for those days: in the admin’s review they arrive already ticked.' },
                { icon: '✍️', html: 'Everything else was saved here by hand, or by the admin in Operations (leave from the clerks’ sheet, or moved to a new line).<ul><li>A later upload never replaces one of those by itself: where they disagree it is flagged in the review, for the admin to decide.</li></ul>' },
            ]},
        ],
    },
};
