// @ts-check
/**
 * admin-tips.js — CARD_TIPS for admin.html's `?` panels.
 *
 * Data, no DOM, in the shape `tips-lightbox.js` renders and `tips-content.test.mjs` pins — the split
 * Operations, Link Designer, Overtime and Trains had already made. Content is not coordination, so it left
 * `admin-app.js`, which only hands it to `initTipsLightbox`. An item or section marked `adminOnly`
 * shows to the admin and managers (who pick members exactly as the admin does), `staffOnly` to a
 * self-service member. The Huddle, roster and staff-login tips are Operations' (operations-tips.js),
 * `notifications` is Settings'. `al-copy-parity.test.mjs` reads the Annual Leave entry from here.
 */

/** Tips content keyed by the `data-card` attribute on each `.btn-card-tips` button. */
export const CARD_TIPS = {
    'change-shift': {
        title: 'Change a Shift',
        sections: [
            { heading: 'One shift', items: [
                { icon: '1️⃣', html: 'Select a <strong>staff member</strong> and <strong>week</strong> at the top.', adminOnly: true },
                { icon: '1️⃣', html: 'Select the <strong>week</strong> at the top, using the arrows or the date picker.', staffOnly: true },
                // THE WORDS DESCRIBE WHAT THE SCREEN DRAWS (owner, 6 Dec 2026: "Approve the Tips wording changes"): a reader
                // compares them with the row, and admin.css draws it — a day takes the tint of what it will become. Satin's
                // words since Admin's move to Satin only (docs/SATIN_ONLY_PLAN.md 2.9); until then its dress swapped them in.
                { icon: '2️⃣', html: 'Tick a day, then choose its type (a day with a saved change shows its types already). The row takes the colour of what it will become — teal for leave, and so on — to show it is ready to save; select <strong>Save changes</strong> when you have finished.' },
                { icon: '☑️', html: 'A ticked day with no type yet is shaded lightly, and saves nothing until it has one.' },
                // Three of the six pills are off on a Sunday, and Other offers Spare alone there; 25 and 26 December have no Other pill
                // (admin-day-pills.js), so "any day" needs this. admin-day-pills.test.mjs holds these words to the row.
                { icon: '🗓️', html: 'A <strong>Sunday</strong> offers only <strong>RDW</strong>, <strong>Rest Day</strong> and, under <strong>Other</strong>, <strong>Spare</strong>. Sundays are not contracted, so leave and absence cannot be recorded on one and a worked Sunday is always RDW. <strong>Christmas Day</strong> and <strong>Boxing Day</strong> can’t be an Other day (training, meetings and the rest) or a Spare turn.' },
                { icon: '🎨', html: 'A row already carrying a change shows <strong>Saved</strong> beside its date. Saving over one replaces what was there, so check those rows before you save.' },
                // Owner, 10 Nov 2026: a tick chooses a day for Apply, and never removes anything.
                { icon: '🗑️', html: 'To remove a saved change, select its type again — the day reads <strong>⚠ Removing</strong> — then <strong>Save changes</strong>. A tick only chooses a day for <strong>Apply</strong>.' },
                // Both ways, for both pointers: a mouse cannot swipe. The button is named by what it does, as admin.css writes it.
                { icon: '↔️', html: 'Move between weeks with <strong>‹</strong> and <strong>›</strong>, or swipe the week sideways on a phone. <strong>📍 Back to this week</strong> returns you to the current week.' },
            ]},
            { heading: 'Several days at once', items: [
                { icon: '1️⃣', html: 'Use <strong>Mon–Fri</strong>, <strong>Working days</strong> or <strong>All 7</strong> — or tick the days you want individually.' },
                { icon: '2️⃣', html: 'Pick a type, and add a start and end time if it needs one.' },
                // It names the type's full LABEL (admin-week-editor.js) — this said “AL”, which the button never reads.
                { icon: '3️⃣', html: 'Select the <strong>Apply</strong> button under the pills — once you have picked a type it names it, so it reads <em>Apply “Annual Leave” to ticked days</em> — then <strong>Save changes</strong>.' },
                { icon: 'ℹ️', html: 'Until a day is ticked and a type is chosen, <strong>Apply</strong> is greyed out, and the line under it says which is still missing.' },
                { icon: '🏖️', html: 'For a run of annual leave or absence, use the two cards beside this one (below it on a phone). They record a whole date range in one go, so you do not have to tick days here.' },
            ]},
            { heading: 'What each type means', items: [
                { icon: '🏖️', html: '<strong>AL</strong> — annual leave. <strong>Absent</strong> — away for any reason; only the dates are saved, never the reason.' },
                // Owner, 30 Nov 2026: one warning, one accept — and an unaccepted day is not saved (admin-week-collect.js).
                { icon: '⚠️', html: '<strong>AL on a rest day</strong> — the row warns that leave there uses a leave day. Select <strong>Use a leave day</strong> to record it; until you do, that day is not saved.' },
                { icon: '📅', html: '<strong>Shift</strong> — a confirmed working shift. Use it to confirm a Spare week, change shift times, or record a swap with a colleague.' },
                { icon: '💼', html: '<strong>RDW</strong> — Rest Day Working. Use it when somebody works a full shift on their rest day.' },
                { icon: '✏️', html: '<strong>Rest Day</strong> — puts a working day back to a rest day.' },
                // All six flavours and Spare: a flavour left out of this list is one nobody knows exists.
                { icon: '🏷️', html: '<strong>Other</strong> — open the pill to choose: training, induction, assessment, team day, union, meeting, or <strong>Spare</strong> (a Spare day: on standby, shift not yet assigned).' },
                { icon: '⏱️', html: 'On an <strong>Other</strong> day that falls on a rest day, <strong>Pay as Rest Day Working (RDW)</strong> is always ticked and cannot be unticked. On a day they were rostered to work, tick it yourself to pay the day as Rest Day Working. Add times if you know them; leave them blank and it pays as the day underneath, or eight hours on a rest day.' },
            ]},
        ],
    },
    'annual-leave': {
        title: 'Record Annual Leave',
        sections: [
            { items: [
                // Owner, 30 Nov 2026: the range skips every rest day and asks nothing; one rest day of leave is Change a Shift's.
                { icon: '🏖️', html: 'Choose the <strong>staff member at the top of the page</strong>, then a date range. Sundays never use a leave day. A <strong>rest day</strong> in the range is skipped: nothing is recorded there. If the member swapped a working day onto a rest day and is on leave on it, record that day in <strong>Change a Shift</strong>.', adminOnly: true },
                { icon: '🏖️', html: 'Select a date range. Sundays never use a leave day. A <strong>rest day</strong> in the range is skipped: nothing is recorded there. If you swapped a working day onto a rest day and are on leave on it, record that day in <strong>Change a Shift</strong>.', staffOnly: true },
                // The preview is a COUNT and a span, not a list of days: never invite a check of what is not on screen.
                { icon: '👀', html: 'Before you save you are told <strong>how many days of leave</strong> the range uses and the dates it spans. Sundays and rest days are never in that count, and each rest day skipped is named. Check the number against what you meant to book.' },
                // Owner, 21 Nov 2026: a Spare week (CEA and CES) uses at most four days of leave (SPARE_WEEK_MAX_DAYS,
                // al-entitlement.js) — a whole week, and a part week past its fourth day, alike — and owner, 22 Nov
                // 2026: the week as rostered, so days the roster upload has given shifts are in the four too.
                { icon: '📋', html: 'A <strong>Spare</strong> day — on standby, shift not yet assigned — uses one day of leave. For a CEA or CES a Spare week never uses more than <strong>4</strong>: a whole Spare week off uses 4 days, not 6, and a fifth or sixth day in that week uses none — even when the roster has since given some of its days a shift. A Dispatcher’s Spare days use one each.' },
                { icon: '⚠️', html: 'If the booking would take somebody past their entitlement for the year you are told, and asked to confirm. It does not stop you — sometimes that is the right answer.' },
                { icon: '🗓️', html: 'Leave in <strong>January</strong> comes out of that year’s allowance. When some is booked, a <strong>Which year’s allowance</strong> panel appears under the Record button, and a day can come out of the year before instead, while that year still has days left.' },
                // christmas-leave.js: both days are skipped by the range (admin-al.js names them in the preview) UNLESS work is
                // recorded there — `isWorkingDate` (al-entitlement.js) counts a saved RDW or Shift, and leave over it is written
                // (admin-al-projection.js; corrected 19 Dec 2026, the tip said always) — a member
                // due at work there is shown on leave at no cost from 2026, a Spare week's are rest days, and a worked
                // Boxing Day earns a day in lieu, taken from 27 December where that December needs it and otherwise in the
                // NEXT year's allowance (owner, 25 Nov 2026; boxingDayLieuYear, al-entitlement.js); leave over that day takes it back.
                { icon: '🎄', html: '<strong>Christmas Day</strong> and <strong>Boxing Day</strong> are skipped, because the station is closed, unless work is recorded on the day. From 2026, somebody whose pattern has them at work on either day is shown on leave there automatically, and it costs nothing. In a Spare week both are rest days.' },
                { icon: '➕', html: 'Working <strong>Boxing Day</strong> when the pattern had them at work earns one day of leave in lieu. It can be taken from <strong>27 December</strong>: leave later that December that the year’s allowance cannot cover uses it, and otherwise it is added to the <strong>next</strong> year’s allowance. Leave booked over that worked day takes the day back.' },
            ]},
        ],
    },
    'sick-days': {
        title: 'Record Absence',
        sections: [
            { heading: 'What to use it for', items: [
                { icon: '🗓️', html: '<strong>Any kind of absence</strong>, for up to a year at a time.' },
                { icon: '👨‍👩‍👧', html: 'Being unwell, a family or domestic emergency, caring for a relative — it is all the same entry here.' },
                { icon: '🪑', html: 'You never say why. Only the dates are saved; the reason is not recorded anywhere in the app.' },
            ]},
            { heading: 'Good to know', items: [
                // admin-sick.js + admin-al-projection.js: a Sunday is skipped only where the roster already rests it — one with
                // a shift gets a rest-day correction (`rangeSundayCorrections`); 25/26 December and days before the start date
                // are skipped too; a rest day holding RDW or leave is left as it is (`absenceHiddenDates`) — except leave that
                // replaced contracted work (`replacedType: 'shift'`, where the absence shows) and work that earned a day in lieu,
                // a worked Boxing Day, which the absence takes back (`lowersAllowance`). The preview names each.
                { icon: '📅', html: 'Pick a start and end date. Rest days, <strong>Christmas Day</strong> and <strong>Boxing Day</strong>, and any day before the member’s start date are skipped automatically. A Sunday is never recorded as absence: where the roster has a shift on a Sunday in the range, that Sunday is set as a rest day instead. A rest day already holding Rest Day Working or leave is usually left as it is, because an absence there would not show on the calendar. Two kinds are recorded as absent all the same: leave on a rest day that used a leave day, and Rest Day Working that earned a day of leave in lieu (a worked Boxing Day), which the absence takes back. The preview names each of these days before you save.' },
                // The Calendar needs a sign-in, so "everybody" overstated who can see it.
                { icon: '👁️', html: 'An absence shows on the calendar as 🪑 <strong>Absent</strong> and every colleague can see it, the same as annual leave. What they cannot see is why.' },
            ]},
        ],
    },
    'saved-changes': {
        title: 'Saved Changes',
        sections: [
            { heading: 'Viewing', items: [
                { icon: '🔍', html: 'The list follows the <strong>member selected at the top of the page</strong>. Select <strong>All staff</strong> above the table for everyone’s changes, and <strong>This member only</strong> to come back.', adminOnly: true },
                { icon: '🔍', html: 'This list shows your own saved changes only.', staffOnly: true },
                { icon: '📅', html: 'The <strong>month filter</strong> narrows it to one month. It starts on this month.', adminOnly: true },
                // Staff default to All months on purpose — see admin-saved-changes.js.
                { icon: '📅', html: 'The <strong>month filter</strong> narrows it to one month. It starts on <strong>All months</strong>, so leave you have booked for later in the year is not hidden behind it.', staffOnly: true },
            ]},
            { heading: 'Editing and deleting', items: [
                // handleEdit (admin-app.js) moves Change a Shift to that member and week and scrolls to it.
                { icon: '✏️', html: 'Select <strong>✎</strong> (Edit) to open that day’s week in <strong>Change a Shift</strong>, change its type or time there, then select <strong>Save changes</strong>.' },
                // Deleting a hand-entered change leaves a roster PDF upload's entry for the day standing (withManualDuplicates
                // takes only older hand-entered copies), so "back to the roster" means that entry where there is one.
                { icon: '🗑️', html: 'Select <strong>✕</strong> (Delete), then again to confirm. That day then shows what the roster has for it: the entry from a roster PDF upload, if the day has one, otherwise the usual pattern.' },
            ]},
            { heading: 'Where a change came from', adminOnly: true, items: [
                { icon: '📋', html: 'Entries marked <strong>PDF upload</strong> came in from a roster PDF. A later upload of the same week replaces them — they arrive in the review already ticked rather than flagged for a decision, because the PDF is the source for those days.' },
                { icon: '✍️', html: 'Everything else was entered by hand. If a later upload disagrees with one of those, it is flagged for you to decide rather than replaced.' },
            ]},
        ],
    },
};
