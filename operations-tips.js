// @ts-check
/**
 * operations-tips.js — CARD_TIPS for operations.html's `?` panels: data, no DOM, in the shape `tips-lightbox.js`
 * renders and `tips-content.test.mjs` pins.
 */
import { CONFIG } from './roster-data.js';
import { isRecentIssue } from './newsletter-recency.js';
import { LEAVE_FILE_MAX_AGE_DAYS } from './al-leave-file.js';
import { SAVE_WORDS } from './al-leave-words.js';

/**
 * The Newsletter card's receipt words. The ☰ button offers an issue for six weeks from its date
 * (newsletter-recency.js, owner decision), so the receipt and the sign-out line ask THAT rule of the date just
 * uploaded: an older issue is filed, but no ☰ button will offer it, and the admin is told so. Its sign-out line never
 * sends the admin to "#newsletter", which opens the NEWEST issue; uploading again is the check that always works. The
 * header hint (operations.html) and the `?` panel below state the same rule.
 */
export const NEWSLETTER_CARD = {
    /** @param {string} iso */
    told: iso => (isRecentIssue(iso)
        ? 'staff can open it from ☰ →\u00a0Marylebone Newsletter'
        : 'it is six weeks old or more by its date, so the ☰ menu won’t offer it'),
    /** @param {string} iso */
    whereToCheck: iso => (isRecentIssue(iso) ? '☰ →\u00a0Marylebone Newsletter'
        : 'whether it saved — the ☰ menu won’t offer an issue that old, so upload it again if you are not sure'),
};

/** @type {Record<string, { title: string, sections: Array<{ heading?: string, items: Array<{ icon: string, html: string, kind?: string }> }> }>} */
export const CARD_TIPS = {
    'daily-huddle': {
        title: 'Daily Huddle',
        sections: [{ items: [
            // The three documents need a sign-in (owner decision; calendar-doc-access.js).
            { icon: '📋', html: 'Upload the day’s Huddle briefing. Staff open it from <span role="img" aria-label="Menu">☰</span> →&nbsp;<strong>Daily Huddle</strong>, once they have signed in.' },
            { icon: '📅', html: 'Set the date to the day the Huddle is <strong>for</strong> — tomorrow’s, for one sent the evening before.' },
            { icon: '📄', html: 'How it opens:<ul><li><strong>PDF</strong> — in the browser.</li><li><strong>Word (.docx)</strong> — inside the app; one too large to convert, or uploaded while the converter couldn’t be reached, opens in Microsoft’s Word viewer instead.</li></ul>' },
            // functions/documents.js: a hand upload notifies on CREATE only, and only when its date is the latest.
            { icon: '🔄', html: 'Uploading a new file for the same date replaces the previous one, and does not notify staff again. When a Huddle is already there, the card asks before replacing it.' },
            { icon: '🔔', html: 'The first upload for a date notifies staff only if it is the newest; an older date is filed quietly.' },
            { icon: '🤖', html: 'The Huddle email uploads automatically each day, under the date it arrives — so one that arrives after midday is the next day’s plan, filed under today. Use this card if you need to upload it manually.' },
        ]}],
    },
    'weekly-circular': {
        title: 'Weekly Retail Circular',
        sections: [{ items: [
            { icon: '📰', html: 'Upload the Weekly Retail Circular (PDF or Word) — staff open it from <strong><span role="img" aria-label="Menu">☰</span> →&nbsp;Weekly Retail Circular</strong>, once they have signed in.' },
            { icon: '🔄', html: 'Uploading a new file for the same date replaces the previous one, and does not notify staff again. The first upload for a date notifies staff only if it is the newest; an older date is filed quietly.' },
            { icon: '📅', html: 'Set the date to <strong>the day it was issued</strong> — usually a Friday. The picker will not accept a future date, so a circular covering next week is still filed under the day it arrived.' },
        ]}],
    },
    'newsletter': {
        title: 'Marylebone Newsletter',
        sections: [{ items: [
            { icon: '🗞️', html: 'Upload the latest Marylebone Newsletter (PDF or Word) — staff open it from <strong><span role="img" aria-label="Menu">☰</span> →&nbsp;Marylebone Newsletter</strong>, once they have signed in.' },
            { icon: '⏳', html: 'The <span role="img" aria-label="Menu">☰</span> button offers each issue for <strong>six weeks</strong> from its date, then hides until the next upload, so an old issue is never offered as the latest.' },
            { icon: '🔄', html: 'Uploading a new file for the same date replaces the previous one, and does not notify staff again. The first upload for a date notifies staff only if it is the newest; an older date is filed quietly.' },
            { icon: '📅', html: 'Set the date to the issue date of the newsletter — the six weeks are counted from it.' },
        ]}],
    },
    'weekly-roster': {
        title: 'Weekly Roster',
        sections: [
            { heading: 'How it works', items: [
                { icon: '🗓️', html: 'Upload each week’s roster when it comes out, usually on a <strong>Thursday</strong>, one PDF for each roster type. From Thursday the form offers next week’s date for you.' },
                { icon: '1️⃣', html: 'Choose the <strong>roster type</strong> (CEA / Bilingual, CES, or Dispatchers) and the <strong>week ending date</strong> — always a Saturday, and a date that is not one is moved forward to the next Saturday for you.' },
                { icon: '2️⃣', html: 'Choose the PDF roster file and select <strong>Read roster</strong> — the app reads the shifts. It usually takes a few seconds, sometimes half a minute: keep this screen open while the spinner turns.' },
                // The review has a per-day ✓ tick, on by default, and Skip all / Restore per person; no per-day Save
                // or Skip on a changed day (roster-review-table.js).
                { icon: '3️⃣', html: 'Review each person’s days.<ul><li>A day the new roster changes has a <strong>✓</strong> tick and will be saved; select the tick to leave that day as it is.</li><li><strong>Skip all</strong> leaves a whole person as they are, and <strong>Restore</strong> brings them back.</li></ul>' },
                { icon: '4️⃣', html: 'Select <strong>Save</strong>, under the list, to write the ticked days to the roster. The button says how many changes it will save.' },
            ]},
            { heading: 'Conflicts', items: [
                { icon: '⚠️', html: 'If a day already has a <strong>recorded change</strong> that differs from the PDF, both are shown. It starts on <strong>Keep saved</strong>; choose <strong>Use new roster</strong> to take the PDF’s instead.' },
                // Two readings to pick from offer Skip and "Neither — enter it"; no reading at all offers "Enter the
                // shift".
                { icon: '❓', html: 'A day the app <strong>couldn’t read</strong> saves nothing until you answer it:<ul><li>pick one of the readings it offers, or</li><li><strong>Neither — enter it</strong> to type it in. Where it has no reading to offer, <strong>Enter the shift</strong> does the same.</li></ul>' },
                { icon: '🔄', html: 'Old roster uploads are replaced automatically — only a change made by hand shows a warning if the new PDF disagrees.' },
            ]},
        ],
    },
    'staff-login': {
        title: 'Staff Login Accounts',
        sections: [{ items: [
            { icon: '🔐', html: 'Gives everybody on the roster a login, so the app knows who is saving changes.' },
            { icon: '🔎', html: 'The card checks first.<ul><li><strong>“members are not set up”</strong> names anyone with no login, or whose login can’t do what their job needs (wrong permissions).</li><li><strong>“leavers can still sign in”</strong> names anyone who has left and still has a working login.</li><li><strong>✓ Everyone on the roster has a login</strong> means there is nothing to do.</li></ul>' },
            { icon: '✅', html: 'Safe to run any time: a login that works keeps its password. A new starter’s first password is their surname, and the app asks them to choose their own.' },
            { icon: '🔁', html: 'It <strong>resets</strong> two kinds of login to the person’s surname and signs them out:<ul><li>one that is <strong>disabled</strong> (switched off), and</li><li>one with <strong>no permissions</strong> (made outside the app).</li></ul>The card names them before you press, and the result names them again — tell them their password is their surname.' },
            // The server reads the DEPLOYED roster-members.json, so a press before the starter's release is live
            // creates nothing.
            { icon: '👤', html: 'Run this when someone <strong>joins</strong> — once the app update that adds them to the roster has gone live. That update is made by whoever looks after the app’s code; before it there is no login for this to make.' },
            { icon: '🚪', html: 'When someone <strong>leaves</strong>:<ul><li>Tick <strong>“Disable accounts for anyone no longer on the roster”</strong>, then select <strong>Set up accounts</strong>. Nobody is switched off yet: it names who would be.</li><li>Check the names, then select <strong>Confirm</strong>, and their account is disabled so they can no longer sign in.</li></ul>' },
        ]}],
    },
    'document-links': {
        title: 'Document links',
        sections: [{ items: [
            { icon: '🔗', html: 'Each Huddle, Circular and Newsletter file has a <strong>permanent link</strong>. Whoever has a copy can open the file without signing in — from their browser history, a forwarded message, or Microsoft’s Word viewer.' },
            { icon: '👀', html: '<strong>Check the links</strong> only counts. Nothing changes until you select <strong>Replace the links</strong> and confirm.' },
            { icon: '🔄', html: '<strong>Replace the links</strong> gives every file in use a new link, and old copies stop working straight away. An older file the app no longer uses just loses its link.' },
            { icon: '🙂', html: 'Staff notice nothing: the app opens documents with short-lived links of its own.' },
            { icon: '🚨', html: 'Use it if a document link has been shared somewhere it shouldn’t be. Running it again is always safe.' },
        ]}],
    },
    'line-move': {
        title: 'Booked leave on a new line',
        sections: [
            { heading: 'What it does', items: [
                { icon: '🔁', html: 'Leave is booked for a date, but which dates are rest days depends on the <strong>line</strong> (the row of the roster somebody works). When they move to a new line, this finds the booked leave the move upsets.' },
                { icon: '↩️', html: '<strong>To give back</strong> — a booked day that is a rest day on the new line. The leave comes off that day.' },
                { icon: '🏖️', kind: 'al', html: '<strong>To add</strong> — a day inside a holiday that was a rest day and is now a shift.<ul><li>It becomes leave, so the holiday stays whole. The figures under their name say what that does to the leave they have left.</li><li><strong>Untick</strong> a day they mean to work: somebody who booked after hearing their new line may have left it out on purpose.</li></ul>' },
                { icon: '❓', html: '<strong>To ask about</strong> — leave recorded over a swapped or changed shift. The app can’t tell whether that swap still stands on the new line, so it stays leave unless you tick it.' },
                { icon: '👌', html: '<strong>Left as it is</strong> — a day you chose not to change. The card remembers, so it won’t ask about that day again. <strong>Undo</strong> brings the question back.' },
                { icon: '💬', html: '<strong>To mention</strong> — a day the card never changes. Tell the person.<ul><li>A rest day right next to a holiday that is now a shift.</li><li>A day with something else recorded on it.</li><li>Leave that cost nothing on the old line and costs a day on the new one.</li></ul>' },
            ]},
            { heading: 'Putting it right', items: [
                { icon: '👤', html: 'One person at a time: open them, read the days, then select the button, which says what it will do. If anything changed since the check, nothing is saved and the card says which day.' },
                { icon: '↺', html: '<strong>Undo</strong> puts that person’s leave back as it was. A day somebody has changed since is left alone.' },
                { icon: '📒', html: 'The clerks keep their own sheet. <strong>Copy the list</strong> gives you each day to write in or take off, for everybody you have put right.' },
            ]},
        ],
    },
    'annual-leave-sheet': {
        title: 'Annual Leave sheet',
        sections: [
            { heading: 'What it does', items: [
                { icon: '📒', html: 'The clerks keep everybody’s annual leave in a workbook of their own. This card sets that sheet beside what the app holds, <strong>person by person and day by day</strong>, and shows each place they differ, and why.' },
                { icon: '🔒', html: 'Nothing is kept on this device, and <strong>Clear the check</strong> takes it off the screen. Nothing is saved until you <strong>confirm a person</strong> and select <strong>Save</strong>.' },
            ]},
            { heading: 'Getting a leave file', items: [
                { icon: '🧾', html: 'The app can’t read the workbook itself. <strong>Whoever looks after the app’s code</strong> makes a leave file from it, in a Claude session: ask them for one.' },
                { icon: '❓', html: 'Where the sheet is unclear — a misspelt name, a date with no year — they will ask rather than guess.' },
                { icon: '🔏', html: 'The file is <strong>sealed</strong>: change a single character by hand and this card refuses it. Ask for a new file instead.' },
                { icon: '🗓️', html: `The card says when the clerks last saved their sheet. A copy more than ${LEAVE_FILE_MAX_AGE_DAYS} days old carries a warning, because anything booked since then shows as <strong>only in the app</strong>.` },
            ]},
            { heading: 'Reading the answer', items: [
                { icon: '➖', html: '<strong>Not in the app</strong> — leave on the sheet that the app does not hold, on a day the person was due to work.' },
                { icon: '❓', html: '<strong>Rest day to ask about</strong>, or <strong>costs nothing in the app</strong> — leave on a day their pattern has them resting. It costs a day only if they swapped a working day onto it, which only the person who booked it knows.' },
                // The chips' own words (al-leave-words.js → CHIP_WORDS, TOTAL_WORDS).
                { icon: '🔀', html: '<strong>From another year’s allowance</strong> — the app charges that day to a different year’s allowance (a January day counted in the year before).' },
                { icon: '🗓️', html: '<strong>January leave</strong> — somebody who saved days from last year usually spends them in January, and the sheet doesn’t say which.<ul><li>Open the person and tick each January day last year is paying for, then confirm them.</li><li>A January day the app already has is moved on the Admin page, under <strong>Which year’s allowance</strong>.</li></ul>' },
                { icon: '↔️', html: '<strong>Differs</strong> — the app has a shift, an absence or a rest day recorded there instead.' },
                { icon: '💼', kind: 'rdw', html: '<strong>With work recorded</strong> — the app has Rest Day Working (RDW), an Other day or a Spare turn there. That is pay evidence: never overwrite it just to make the two agree.' },
                { icon: '➕', html: '<strong>Only in the app</strong> — leave the app holds that the sheet does not. Often it was booked after the clerks last saved; the line under each day says whether a Save removes it.' },
                { icon: '📋', kind: 'spare', html: '<strong>Past the first 4 days of leave in a Spare week</strong> — leave on a Spare day after that week’s first four. It costs nothing in the app, but the sheet may still charge it, so tell the clerks.' },
                { icon: '🧮', html: '<strong>Allowance differs</strong>, or <strong>figures differ</strong> — the two disagree on the person’s totals, not on one day.' },
                { icon: '📌', html: 'Days only one side can place:<ul><li><strong>Before their start date</strong> — leave on the sheet before the person’s start date in the app.</li><li><strong>After the sheet ends</strong> — leave in the app after the sheet’s last date.</li><li><strong>Undated over quota</strong> — over-quota days the sheet lists with no date.</li></ul>' },
                { icon: '📅', html: 'The clerks mark some <strong>Sundays</strong> with a tag. A Sunday is never contracted, so it is never leave on either side; each one is listed with what the app has that day.' },
            ]},
            { heading: 'Saving', items: [
                { icon: '✅', html: 'The Save <strong>adds</strong> leave the app is missing, and only for the people you tick.<ul><li>It never writes over work recorded there — RDW, an Other day or a Spare turn — and it asks before writing over a shift or an absence (below).</li><li>Any other day is changed in Admin, with <strong>Change a Shift</strong>.</li></ul>' },
                // Owner decision: the clerks’ figure is stored (`allowanceSet`); allowanceSetWords says it, and where it will not.
                { icon: '🧮', html: 'Where the sheet’s <strong>allowance</strong> for a person differs from the app’s, the Save also sets the app’s figure to the sheet’s. Open the person first: the card gives both figures, and says if it can’t set one.' },
                { icon: '➖', html: 'The clerks’ sheet is the authority, so the Save also <strong>removes</strong> leave the app holds that the sheet doesn’t — where the line under the day says so. It keeps:<ul><li>leave booked after the clerks saved their copy,</li><li>leave charged to another year,</li><li>leave from the weekly roster in a week not yet worked, and</li><li>every day of a person whose sheet has no row of totals, or has over-quota days with no dates.</li></ul>' },
                { icon: '🔁', html: `Leave the sheet doesn’t have that was recorded over a <strong>swapped or changed day</strong> is asked about, because the sheet can’t show the swap.<ul><li><strong>${SAVE_WORDS.removeReplaced}</strong> removes it, and the day goes back to what the roster has for it (a roster PDF’s entry if there is one, otherwise the usual pattern).</li><li><strong>${SAVE_WORDS.keepReplaced}</strong> leaves it.</li><li>Unanswered, nothing is removed. An Undo puts it back with the swap.</li></ul>` },
                { icon: '❓', html: `Leave on a <strong>rest day</strong> is asked about.<ul><li><strong>${SAVE_WORDS.swapped}</strong> books it as a day of leave.</li><li><strong>${SAVE_WORDS.free}</strong> leaves it.</li><li>Unanswered, it is not saved.</li></ul>` },
                { icon: '🪑', kind: 'sick', html: `Leave on a day the app shows as an <strong>absence</strong> is asked about too, because only the person who recorded it knows which is right.<ul><li><strong>${SAVE_WORDS.leave}</strong> writes leave over the absence.</li><li><strong>${SAVE_WORDS.absence}</strong> leaves it.</li><li>Unanswered, it is not saved. An Undo puts the absence back.</li></ul>` },
                { icon: '🕘', html: `Leave on a day the app shows as a <strong>shift</strong> is asked the same way.<ul><li><strong>${SAVE_WORDS.leave}</strong> writes leave over the shift.</li><li><strong>${SAVE_WORDS.keepShift}</strong> leaves it.</li><li>Unanswered, it is not saved. An Undo puts the shift back.</li><li>A shift from the weekly roster in a week not yet worked is not asked about: change it with <strong>Change a Shift</strong>.</li></ul>` },
                { icon: '🛡️', html: 'Each day is checked again as it is written. If somebody changed it after your check, nothing is saved for that person, your answers are kept, and the card shows what changed.' },
                { icon: '↩️', html: `<strong>Undo this Save</strong> takes back the leave a Save added, and puts back what it removed and any allowance it set, except what has changed since.` },
                { icon: '🗓️', html: `A copy older than one already saved, or more than ${LEAVE_FILE_MAX_AGE_DAYS} days old, can be checked but not saved.` },
            ]},
            { heading: 'Who is left out', items: [
                { icon: '👋', html: 'Leavers, managers and anybody with no leave allowance in the app are listed under <strong>On the sheet, not compared</strong>. Anybody in the app that the sheet does not list comes last.' },
            ]},
        ],
    },
    'reset-requests': {
        title: 'Password Reset Requests',   // no emoji: no other Operations panel's title wears one
        sections: [{ items: [
            { icon: '🔑', html: 'Staff who select <strong>“Can’t get in? Ask the admin to reset your password”</strong> on the sign-in card appear here. Nothing happens by itself: <strong>you</strong> give them a <strong>one-time code</strong>, from Account status below.' },
            { icon: '⚠️', html: '<strong>Speak to the person before you give a code.</strong> The sign-in card can’t prove who is asking, so anybody could send a request in someone else’s name, and whoever has the code can sign in as them.' },
            { icon: '🛑', html: 'A row that says <strong>their code was stopped</strong> means five wrong codes were typed for them, so that code no longer works. It may have been a slip, or somebody else trying. Speak to them, then give another.' },
            { icon: '🆕', html: 'A row saying <strong>“No account yet”</strong> means there is no account for them yet, so a code has nothing to open. Run <strong>Set up accounts</strong> instead.' },
            { icon: '🚫', html: 'A row saying <strong>“Account disabled”</strong> means the account is switched off, so a code would not let them in. Run <strong>Set up accounts</strong> instead: it switches the account back on with their surname as the password, and signs them out.' },
            { icon: '🧹', html: 'Giving a code takes the row away by itself. <strong>Clear</strong> is for one you have dealt with another way. If they ask again it comes back, with the count showing how many times.' },
        ]}],
    },
    'account-status': {
        title: 'Account status',
        sections: [
            { heading: 'What it shows', items: [
                { icon: '📧', html: 'Each person’s <strong>work email</strong> — the address if they’ve added one, or “No work email” if not. It is for <strong>account recovery</strong>. Self-service recovery isn’t available yet, so nothing uses it today.' },
                { icon: '🔑', html: 'Their <strong>password</strong> — either <strong>✓ Own</strong> (they’ve set their own in <span role="img" aria-label="Menu">☰</span> →&nbsp;Settings →&nbsp;Password) or <strong>Default</strong> (still the first one, their surname, which anybody could guess).' },
                { icon: '👆', html: 'Select a <strong>name</strong> to open that person’s buttons. Select it again to close them.' },
                { icon: '🔒', html: 'Each person sees only their <strong>own</strong> email; as admin you see everyone’s. Use the <strong>grade filter</strong> to track each grade.' },
            ]},
            { heading: 'Work email', items: [
                // Settings is open to ANY named user (`auth-policy.js`: `requireNamed`, no role), Management
                // included.
                { icon: '⚙️', html: 'Anyone who can sign in can add their own email in <span role="img" aria-label="Menu">☰</span> →&nbsp;<strong>Settings →&nbsp;Work Email</strong> — the Management grade included.' },
                { icon: '📝', html: 'You can do it on anyone’s behalf here — <strong>Set email</strong> or <strong>Edit email</strong> to enter one, and a separate <strong>Remove email</strong> button to clear it.' },
            ]},
            { heading: 'When somebody can’t get in', items: [
                { icon: '🎟️', html: '<strong>Give a code</strong> makes a <strong>one-time code</strong>: ten letters and numbers that let that one person choose a new password.<ul><li>Read it to them in person or on the phone.</li><li>On the sign-in card they choose their name, then <strong>“I have a code from the admin”</strong>.</li></ul>' },
                { icon: '⏳', html: 'A code works <strong>once</strong> and lasts <strong>24 hours</strong>, so give it when they are ready to use it.<ul><li>You see it only once. If it goes astray, give another: only the newest one works.</li><li>Their current password carries on working until they use the code.</li></ul>' },
                { icon: '🛑', html: 'After <strong>five wrong tries</strong> a code stops, and their name appears under Password Reset Requests. Speak to them, then give another.' },
                { icon: '📵', html: 'If their phone is <strong>lost or stolen</strong>, tick the box when you give the code.<ul><li>Their old password stops at once, they are signed out everywhere, and their notifications stop on every device.</li><li>Their row reads <strong>Default</strong> until they choose a new password.</li><li>Tell them the code yourself, never on the lost phone.</li></ul>' },
                { icon: '↩️', html: '<strong>Reset to their surname instead</strong>, under the same question, is the older way. Use it only if a code can’t be used.<ul><li>The password goes back to their <strong>surname</strong>, which is easy to guess.</li><li>They are signed out on every device, and the app asks them to choose a new one as they sign in.</li></ul>' },
            ]},
        ],
    },
    'usage': {
        title: 'Usage',
        sections: [
            { heading: 'People using the app', items: [
                { icon: '👥', html: 'How many staff accounts were in use in the <strong>last 7</strong> and <strong>last 30 days</strong>. Each person counts <strong>once</strong>, however many devices they use, and simply opening the app counts.' },
                { icon: '\u{1F423}', html: '<strong>Never signed in</strong> is the one to act on: accounts set up that have never been used — staff who may not know the app exists.' },
                { icon: '\u{1F514}', html: '<strong>Notifications on</strong> — how many devices will receive the Daily Huddle and other notifications.<ul><li><strong>On Apple devices</strong> are iPhones and iPads with the app on the Home Screen (an iPhone can only get notifications there), and Macs using Safari.</li></ul>' + CONFIG.MASTER_ADMIN + '’s devices are left out.' },
            ]},
            { heading: 'Devices in use', items: [
                { icon: '📱', html: 'The same question as a <strong>trend</strong>: how many <strong>devices</strong> people opened the app on this month, with last month’s full figure beside it, and in the last 30 days. It keeps a month-by-month history; the figures above do not.' },
                { icon: '🧮', html: 'Read it for the direction of travel, not as a headcount.<ul><li>One person on a phone <em>and</em> a laptop counts <strong>twice</strong>, and two people who share one computer count as two.</li><li><strong>Installing on an iPhone</strong> counts again too — the Home Screen app does not share Safari’s storage — and so does clearing a browser’s data.</li></ul>' },
            ]},
            { heading: 'Page popularity', items: [
                { icon: '👀', html: 'How many times each page was opened, and each document, guide and Travel link. <strong>This month / Last month</strong> switches the window.<ul><li>A page counts when it <strong>loads</strong>: going back to the app while it is still open does not count again.</li><li>Guides count when opened from the <strong><span aria-hidden="true">☰</span> menu</strong>.</li></ul>' },
            ]},
            { heading: 'What is never counted', items: [
                { icon: '🚫', html: '<strong>' + CONFIG.MASTER_ADMIN + '’s own visits</strong>, another admin’s visits to <strong>Operations</strong>, a device nobody has signed in on, and the <strong>reload the app does by itself</strong> after an update.' },
                { icon: '🔒', html: 'Completely <strong>anonymous</strong> — the card counts <em>how many</em> people, devices and page opens, never <em>who</em> did what. No names and no per-person history are stored.' },
            ]},
        ],
    },
    'page-speed': {
        title: 'App Speed',
        sections: [
            { heading: 'What it shows', items: [
                { icon: '⚡', html: 'How long pages took to <strong>open</strong> for staff, with a <strong>This month / Last month</strong> switch.<ul><li>They are grouped into <strong>Quick</strong> (under 1s), <strong>A moment</strong> (1–3s) and <strong>Slow</strong> (over 3s).</li><li>The big number on each panel is the share that was <strong>quick</strong>, with last month’s beside it.</li></ul>' },
                { icon: '📄', html: '<strong>Usable</strong> — when the page’s own content is on screen. It is the one to read as how fast the app is.<ul><li>The table under it adds, for each page, when it <strong>first appears</strong> and when its <strong>code has loaded</strong>, which help tell a slow connection from a slow page.</li></ul>' },
                { icon: '🚪', html: '<strong>Left before usable</strong>, under Usable, counts the opens somebody gave up on: the page was hidden or closed before it was ready.<ul><li>Usable cannot see these, so a page slow enough to be abandoned would otherwise look no worse.</li><li>It says how many had waited <strong>over 3s</strong> (gave up on a slow page, rather than tapped away at once) and which page was left most.</li><li>Opens that stopped to ask for a sign-in are not counted.</li></ul>' },
                { icon: '🔑', html: '<strong>Signing in</strong> is timed from pressing Sign in until the page is usable, and counts only <strong>fresh sign-ins</strong> — normally far fewer than the people on the Usage card, because most staff open the app on a saved session.' },
                { icon: '📋', html: '<strong>Opening documents</strong> times the Daily Huddle, Retail Circular and Newsletter.<ul><li>It runs from the tap — or from the notification that opened the app — until the document is on screen, or its Open button is ready. One that opens as a file straight from the ☰ menu isn’t timed.</li><li>Underneath, how many <strong>couldn’t load</strong> and how many were <strong>closed before they appeared</strong>.</li></ul>' },
            ]},
            { heading: 'A closer look', items: [
                { icon: '🔍', html: 'The <strong>busiest page</strong> — usually the Calendar — in more detail.' },
                { icon: '📱', html: '<strong>Before the sign-in check</strong>: how soon a signed-in member saw their own roster, from the copy kept on their phone.' },
                { icon: '🔄', html: '<strong>After a release</strong>: how long somebody waited for a page an update had just reloaded.' },
                { icon: '📱', html: '<strong>By device</strong>: the Usable figure for iPhones and iPads, Android phones and computers.' },
                { icon: '🏷️', html: '<strong>By how it was opened</strong> — installed app against browser tab.' },
                { icon: '🏷️', html: '<strong>By app version</strong> — newest releases first, with older ones added together.' },
            ]},
            { heading: 'How to read it', items: [
                { icon: '🟢', html: '<strong>Compare with last month</strong> rather than reading the colour alone.<ul><li>The Calendar is rarely usable in under a second: it checks the sign-in with the server first.</li><li>A page is usually slower on a <strong>weak phone signal</strong>, or right after an <strong>app update</strong>, when the first open downloads the new version.</li></ul>' },
                { icon: '🔴', html: 'A drop of several points against last month, across many opens, is worth raising — it’s not just one person on a bad connection. Slow bars are <strong>striped</strong> as well as red.' },
                { icon: '⏱️', html: 'Only time somebody spent <strong>waiting</strong> is counted. A page loading while nobody looked at it, and time spent typing a password, are left out.' },
            ]},
            { heading: 'Privacy', items: [
                { icon: '🔒', html: 'Completely <strong>anonymous</strong> — it records <em>how fast</em> pages opened, and only the <em>kind</em> of device (iPhone or iPad, Android, computer), never <em>who</em> opened them. No names are stored.' },
            ]},
        ],
    },
    'error-log': {
        title: 'Error Log',
        sections: [
            { heading: 'What it captures', items: [
                { icon: '🐛', html: 'Errors the app ran into on <strong>any of its pages</strong> — every page but the guides — across all staff, not just you.' },
                { icon: '🐢', html: '<strong>Slow save (diagnostic)</strong> entries are not errors: each records a save that waited a long time for the server. They are listed for you to read, and left out of the count on the card.' },
                // `groupClientErrors` (client-errors.js; owner decision).
                { icon: '🗂️', html: 'The same error happening again, to one person or several, is <strong>one row</strong>. It says how many times and to how many people, and its button resolves them together, such as <strong>✓&nbsp;Resolve all 3</strong>.' },
                { icon: '⎘', html: 'Use <strong>⎘ Copy details</strong> on any error to copy what is needed to find its cause — the message, the page, the app version, the device and the time — and send it to whoever looks after the app’s code.<ul><li>It leaves out <strong>the name of the member it happened to</strong>.</li><li>This card shows the name: unlike the Usage and App Speed cards, it is not anonymous.</li></ul>' },
            ]},
            { heading: 'Resolving errors', items: [
                { icon: '✓', html: '<strong>Resolve</strong> marks an error as reviewed. It stays in the list, dimmed, so you can see what you have been through (up to 30), and moves below the unresolved ones the next time the card loads.' },
                // The toolbar button re-reads and pulls the next batch; a single row's Resolve does not.
                { icon: '☑️', html: '<strong>✓ Resolve all shown</strong> resolves every entry in the list at once, then loads the next batch — useful once an update has fixed them.' },
                { icon: '🔄', html: 'There is nothing to tidy up: a resolved error is deleted by itself after 90 days.' },
                // `errorChipText`: a cut list with no counted error shown has no count (never "0+").
                { icon: '➕', html: 'A count ending in <strong>+</strong> means more than 100 entries are unresolved, so not all of them have loaded.<ul><li>If none of those shown is an error, the card shows no count until the rest load.</li><li><strong>✓ Resolve all shown</strong> loads the rest; resolving one at a time does not.</li></ul>' },
            ]},
            { heading: 'What to act on', items: [
                { icon: '⚠️', html: '<strong>Worth investigating:</strong> the same error from several people, or new errors straight after an app update. Copy the details and send them to whoever looks after the app’s code.' },
                { icon: '🔕', html: '<strong>Usually safe to resolve:</strong> an error that happened once, a lost connection, or one caused by a browser extension (an add-on somebody has put in their browser; <strong>Details</strong> names it).' },
            ]},
        ],
    },
};
