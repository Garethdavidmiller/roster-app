// @lane hygiene
/**
 * coordinator-ratchet.test.mjs — an already-large module may not get larger.
 * Run: node scripts/run-tests.mjs test/coordinator-ratchet.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── THE RULE THIS ENFORCES ──────────────────────────────────────────────────────────────────────
 *
 * **Coordinators coordinate; domain modules decide.** A coordinator reads the UI, calls a domain
 * function, renders the result and arranges persistence. The RULE — the thing that would be wrong
 * if it were wrong — belongs in a module of its own, where it can be tested without a DOM.
 *
 * The app is already good at this: `link-designer-design.js`, `overtime-core.js`, `paycalc-calc.js`,
 * `calendar-data-state.js` and a dozen others exist because reasoning was pulled out of a
 * coordinator. But extraction has been an ACT OF WILL each time, and nothing stopped the next
 * feature going straight back into the big file. `link-designer-app.js` stood at 3,200 lines when this was
 * written; its cap below says what it is held to now.
 *
 * ── WHY A RATCHET AND NOT A LIMIT ───────────────────────────────────────────────────────────────
 *
 * A limit ("no file over 800 lines") would fail on the day it landed and would be waived by
 * lunchtime. A ratchet asks only that things do not get WORSE: each already-large module carries the
 * size it had when it was measured, and may not exceed it. Shrinking one is free — lower its cap in
 * the same commit and the new figure becomes the ceiling.
 *
 * ── THE HEADROOM IS DELIBERATE, AND SO IS ITS SIZE ──────────────────────────────────────────────
 *
 * A cap is SET at the measured size PLUS 50, rounded up to the next 50 — so a file carries 50–99
 * lines of room on the day its cap is set. Enough to fix a bug, add a comment or re-wire a call;
 * nowhere near enough for a business rule. Line count is a PROXY for the rule at the top of this
 * file, and the proxy is only honest if it leaves room for the work that does NOT violate the rule.
 *
 * That room is then SPENT, and nothing gives it back: a file can sit at its cap, and two do as of
 * Oct 2026 (the whole-app review counted them — this paragraph used to say "every file carries
 * 50–99 lines of room", which stopped being true the first time one grew). At the cap, even a
 * comment fails here. That is the moment the section below is for — not a reason to restore the
 * margin by raising the cap in passing.
 *
 * The first cut rounded to the next 50 with no addition, which gave `operations-roster-upload.js` — 1,200
 * lines exactly — a cap of 1,200 and zero headroom. A guard that fails on a one-line fix is a guard
 * that gets waived, and a waived guard is worse than none.
 *
 * ── WHAT A GOOD RESPONSE LOOKS LIKE WHEN THIS FAILS ────────────────────────────────────────────
 *
 * Written down because the caps are now nearly all tight — eleven of thirteen modules sit within a
 * hundred lines — so this guard has stopped being an occasional event and become a routine one. The
 * risk that creates is not over-extraction. It is that raising a cap becomes the quickest way past a
 * red test, and the ratchet quietly turns into a log of the sizes files happened to reach.
 *
 * Three responses, and the failure names which one it is:
 *
 *   EXTRACT  — the growth is a RULE: something that would be WRONG if it were wrong, that a test
 *              could pin without a DOM. This is the default and it is what the guard is for. The
 *              tell is that you can state the thing in a sentence beginning "it must…".
 *   SPLIT    — the growth is COORDINATION, and the file is doing several unrelated jobs. No rule
 *              comes out; the file becomes two or three that each have one subject.
 *   RAISE    — neither. The file has one subject, the growth is wiring or the argument for it, and
 *              there is nothing a Node test could hold. Legitimate, and it must be DELIBERATE:
 *              lower the cap again the moment the file shrinks, and say why in the commit.
 *
 * A cap that goes up must not go up quietly, and one that could come down should. When code leaves
 * a file, bring its ceiling with it — a cap left where it was banks the saving as future headroom,
 * which is this mechanism loosening while appearing to hold.
 * **The figures are written by `npm run ratchets:update`**, which lowers each cap to the rule above
 * for its file's size and never raises one: a raise stays the deliberate, argued edit described here.
 *
 * ── AND A NEW LARGE FILE IS A DELIBERATE ACT ────────────────────────────────────────────────────
 *
 * Anything crossing LARGE_THRESHOLD that is not in the table fails this test. That is the point: a
 * module becoming large should be a decision somebody makes and records, not something noticed two
 * years later. Adding a line to `CAPS` is cheap — it just cannot happen by accident.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    REPO_ROOT_URL, readRepoFile, countLines, LARGE_THRESHOLD, coordinatorModules,
} from '../scripts/ratchet-rules.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026). HOW a file is
// measured, where this guard looks (the root AND functions/, and why) and the threshold are
// scripts/ratchet-rules.mjs's, shared with `npm run ratchets:update` so the two cannot disagree.
/** Newline COUNT — what `wc -l` reports (`countLines`). */
const lines = (/** @type {string} */ f) => countLines(readRepoFile(f, REPO_ROOT_URL));

/**
 * Measured size + 50, rounded up to the next 50 (August 2026, at v21.28).
 *
 * ⚠️ THESE MAY ONLY GO DOWN. If a number here needs raising, the change underneath it is the thing
 * to reconsider — that is the whole mechanism.
 */
const CAPS = {
    // 3200 → 3150 at v21.87. The design collection's PERSISTENCE LIFECYCLE left for
    // link-designer-design-store.js — 3,197 measured lines down to 3,076 — and the ceiling comes down with
    // it. Leaving it at 3,200 would bank the whole saving as future headroom, which is the ratchet
    // quietly loosening rather than tightening; the same reasoning as the v21.31 cut above.
    //
    // The rest of the reduction is deliberately NOT claimed. This file is still a workspace holding
    // a grid, a paint tool, a generator, a compare mode, an importer and a bin, and the next
    // genuine seam (target-set persistence) is a smaller version of the one just taken.
    // 3150 → 3175 at v22.18, deliberately and after extracting first. The revision identity's RULES
    // all went to link-designer-concurrency.js — `conflictOf` path 0, `baselineAfterCommit`, `nextRevision`
    // and `baselineFromEntry`, which exists precisely because arming a baseline from a loaded entry
    // was about to be restated at two call sites here. What stayed is one more piece of state
    // threaded through the save, rename and select paths that already carried the old one, which is
    // coordination. Raised by 25 rather than the usual 50: banking the round number as headroom is
    // the loosening the v21.87 note above refuses.
    // 3175 → 3185 at v22.36, and stated because a raised cap should never pass unnoticed. The
    // external review's already-restored finding put a THIRD store outcome on the restore path, and
    // the reaction to it is UI: drop the stale bin row, repaint, say what happened. The RULE — write
    // nothing when the design is already live — went into link-designer-design-store.js, which is where the
    // ratchet wants rules to go, so this is the coordinator doing its actual job. Extraction was
    // tried first and mostly worked; the last 3 lines are reasoning, and deleting reasoning to
    // satisfy a number is the trade this file exists to prevent, not the one it asks for.
    //
    // 3185 → 3150 in the same release, from the other direction: the `?`-panel content left for
    // link-designer-tips.js, which took the file below where it stood before the raise. Help text is not
    // coordination, and it went because the generator card's prose was moving into the same panel.
    // The ceiling comes down with it rather than being banked as headroom — the v21.87 reasoning
    // above — so the raise of ten lines survives on its merits and the saving of seventy-six is
    // not quietly spent.
    // 2370 → 2372 at v25.09, a RAISE, said so. The file stood at exactly its cap, so "Keep only the
    // shortlist" could not add a single line here — and it did what the note below asks: the RULES
    // went into link-designer-shortlist.js and the press, with its ··· More row, into link-designer-design-library.js
    // beside import and the bin. What is left is the one hook the press needs from the coordinator,
    // because only the coordinator owns the live list and the open design. The cap is the measured
    // size, so the next addition is a raise too.
    // 2371 → 2399 on 7 Nov 2026 (iPhone audit), a RAISE: the unsaved-work draft's wiring — keep the open design and its baseline on a hide, offer and restore them; the rules went to unsaved-draft.js.
    // 2399 → 2380 the same day (desktop audit), brought DOWN with the code that left: the grid's input — its clicks, the keyboard's one Tab stop and a mouse's paint stroke — went to link-designer-grid-input.js.
    // 2380 → 2750 in the whole-app fix (Nov 2026), a RAISE, said so: measured at 2654, plus 50, to the next 50. What it
    // bought is COORDINATION the page alone can do, because only it holds the working copy: a create, copy or delete that
    // lands late re-checks whether the page has moved on before it opens anything; nothing makes a design until the list
    // is in; the Build press says it is building; and the wiring the
    // store, the header and the library asked for (the cache's own read, `activeId`, the queued pill, the gone design's
    // bin row). About half is the argument beside each. The rules went out: the wording of a delete or rename that found
    // the design gone to link-designer-deletion.js, a create's bound to link-designer-design-store.js, the pill's words to
    // link-designer-design-header.js. The next Link Designer rule still goes in a domain module.
    // 2750 → 2773 in the second whole-app check (Nov 2026), a RAISE, said so, after extracting first: the RULE — a list read
    // answered after the page changed it is applied around those changes — went to link-designer-concurrency.js (`mergeListAnswer`,
    // unit-tested). What stayed is wiring only this page can do (a refused save re-reads the list, and the save row follows;
    // a delete that lands after a switch keeps the comparison; two spans stamped from SPARE_WORKED_DAYS) and the reason
    // beside each. Set at the measured size: no room is banked.
    // 2773 → 2750 on 18 Nov 2026, brought DOWN with what left (external review: make the next debt change small, one
    // job): what a READ of the design collection means — the split both readers made, their two bin rules, the cached
    // and legacy gates, the list's one order, which design opens — went to link-designer-design-load.js, 2,773 measured lines
    // to 2,744. The formula gives 2800, a raise, so it is clamped to the round number below the old cap, as admin-app.js
    // was at v23.54: six lines of room. The save conversation in `saveChanges` is the next seam.
    // 2750 → 2550: brought DOWN with what left (Nov 2026): the Build press's words and bookkeeping (link-designer-build-press.js) and what the page reads from today's roster (link-designer-today.js), 2,744 measured lines to 2,483; the measured size plus 50, rounded up.
    // 2550 → 2400: brought DOWN again (Nov 2026): the grid's cells (link-designer-grid-cells.js), the one working-copy setter, one read of the collection and the print net (link-designer-print.js), 2,483 measured lines to 2,348; the measured size plus 50, rounded.
    // 2400 → 1950: brought DOWN (Nov 2026), by cutting comments to their reasons: the changelog went — git log keeps it — and every why an edit could break stayed, 2,348 measured lines to 1,860; the measured size plus 50, rounded up. The next Link Designer rule still goes in a domain module.
    // 1950 → 1450 on 25 Nov 2026, brought DOWN with what left (the maintainability split): the grid and what a cell press means (link-designer-grid.js), the paint bar and its brush (link-designer-brush-bar.js), the staffed-window editor (link-designer-window-editor.js) and the Build press (link-designer-build-button.js), 1,872 measured lines to 1,356; the measured size plus 50, rounded up.
    // 1450 → 1300 on 1 Dec 2026, brought DOWN with what left (1,365 measured lines to 1,216): the paused page
    // (link-designer-paused.js), About and the orientation panel (link-designer-orientation.js), the actions' words and
    // the save conversation's three questions (link-designer-action-words.js, now unit-tested), the print masthead
    // (link-designer-print-masthead.js, now unit-tested) and the status lines' painters (link-designer-save-row.js).
    // What is left is the working copy and every path that replaces it — one state, read and written by the save,
    // rename, delete, load and list paths alike — so the next seam is that state itself, not another block of it.
    // 1300 → 1250 on 1 Dec 2026: that state got its one owner (link-designer-working-state.js — the copy, `dirty`, the
    // ids, the baseline and `activation`, each transition a named operation, unit-tested and mutated), 1,216 measured
    // lines to 1,168; the measured size plus 50, rounded up. The paths stayed: each still reads and writes the design
    // LIST (`designs`), the queued saves and the bin, so the next seam is the list, the same shape as this one.
    'link-designer-app.js':            1250,   // ← 1 Dec 2026, the working state (1300 earlier that day)
    // 2600 → 2650 at v23.33, and the reason is the ZERO-HEADROOM state this suite's own header
    // calls out: the file stood at exactly 2,600 of 2,600, so ANY one-line fix to the Link Designer
    // coordinator failed here — a guard that fires on a bug fix teaches people to raise the cap
    // without reading it. What it is spent on is two of those: the ··· sheet's Rename row is now
    // handed to the masthead for its disabled state, and a declined design switch now re-renders
    // the picker. Five lines, both wiring, neither a rule — the rules and their reasoning went
    // into link-designer-design-header.js, which is where the three-homes discipline puts them. The room
    // is the header's own 50-line allowance so the next small fix is not blocked in turn.
    // 2000 → 1900 at v21.89. The sticky take-home bar left for paycalc-sticky-total.js — 1,988
    // measured lines down to 1,888. Of everything in this coordinator it was the piece whose
    // removal cannot affect a figure a member reads: a scroll-position widget that touches no
    // money, no period and no storage.
    // 1900 → 1880 at v22.56, and the saving is smaller than it looks for a reason worth recording.
    // The file was at 1,900 of 1,900 — the zero-headroom state this suite's own header calls the
    // case that gets a guard waived — and the external review of v22.55 said the next change here
    // must be an extraction. Two went: the RESULT HEADLINE (paycalc-result-headline.js) and the two
    // OPT-IN MONEY BANNERS (paycalc-money-banner.js), 1,900 measured lines down to 1,828. Neither
    // was chosen for its size. Both were two parallel branches writing the same targets — an actual
    // against an estimate, a sum included against a sum merely available — which is the one shape
    // whose failure is silent, and both now carry the invariant plus the tests that hold it.
    // 1880 → 1884 at v25.47, a RAISE, said so. The file stood at exactly its cap, so the Year to
    // Date line under the take-home £ (owner, 7 Nov 2026) could not add a line here. Its RULE went
    // into `ytdUpdateFrom` (paycalc-periods.js) and its DOM writes and button into
    // paycalc-result-headline.js, beside the other words under the figure. What is left is the hook:
    // one call that hands calculate()'s own facts (the period, whether the cumulative method ran,
    // the tax code it read) to the rule, a comment, and the button's wiring at init. The cap is the
    // measured size, so the next addition is a raise too.
    // 1884 → 1600 on 8 Nov 2026, brought DOWN with what left (1,882 measured lines to 1,539): the loan
    // rows and the share-of-pay bar (paycalc-breakdown.js), the Year to Date card's note, chip and
    // load-time stamp and the one payslip-list builder (paycalc-periods.js), one rate for the field
    // and the Settings summary (paycalc-settings.js), the stored prior-year HPP (paycalc-hpp.js) — and
    // the comments that had become a changelog, each cut to the reason it left behind.
    // 1600 → 1550 on 16 Nov 2026, an EXTRACT: the file stood at 1,600 of 1,600 when pricing by the role
    // AT THE TIME (pay-audience.js) needed its gate and a refused payslip in calculate(). Out went the
    // page's disclosures (paycalc-disclosures.js), the Year to Date card's anchor, note and chip
    // (paycalc-ytd-card.js) and "Check against your payslip" (paycalc-result-headline.js →
    // renderActualCheck) — none closing over coordinator state. 1,483 measured lines + 50, rounded up.
    // 1550 → 1450 (Nov 2026 debt pass), brought DOWN with what left (1,500 measured lines to 1,400):
    // the payslip pricing (pricePayslip, paycalc-calc.js), the background calendar refresh
    // (paycalc-roster-hint.js) and the back-pay card's state and re-pricing (paycalc-backpay.js).
    // 1450 → 1310 on 25 Nov 2026, brought DOWN with what left (1,439 measured lines to 1,279): the rules
    // that decide what the payslip on screen is priced on (takeHomeInputs, paycalc-calc.js — tested by
    // calling it, where the guards had read this file's source), what the Settings card says for a tax
    // year (paycalc-settings.js), the Year to Date card's wiring (paycalc-ytd-card.js), the banners'
    // ticks and links (paycalc-money-banner.js) and the two-tap Clear (paycalc-clear-confirm.js). The
    // room is about 30 lines, not the usual 50–99: the next change here should extract first.
    // 1310 → 1290 on 28 Nov 2026, brought DOWN with what left (1,288 to 1,263 measured): the "not saved" line's
    // rules and its words (paycalc-save-line.js, `saveStatusWords`) and the setting write's merge base
    // (`planSettingWrite`, paycalc-form-data.js). The same ~30 lines of room.
    // 1290 → 1250 (29 Nov 2026): reset after a comment trim (1,200 measured), measured + 50, rounded up.
    // 1250 → 1200 (30 Nov 2026), brought DOWN with what left (1,227 to 1,130 measured): the payslip's header,
    // its tax-year tabs and the print line (paycalc-payslip-header.js) and two disclosures
    // (paycalc-disclosures.js) — none closing over coordinator state. Measured + 50, rounded up.
    // 1200 → 1000 on 1 Dec 2026, brought DOWN with what left (1,185 measured lines to 909): calculate(), the ONE
    // price-and-paint pass, moved whole to paycalc-calculate.js and is handed the three pieces of state only this file
    // holds; the back-pay and HPP cards' listeners went to paycalc-card-inputs.js. The static guards that read
    // calculate()'s hand-offs read the new file, each mutation-checked. Measured + 50, rounded up.
    'paycalc-app.js':          1000,
    // 1727 → 486 (v21.38): the store, the week editor, the Saved Changes list and the shift-type
    // table all moved out. Re-set to its new size plus the usual room — a cap left at 1800 over a
    // 486-line file is the "quietly generous" case this suite's own last check refuses.
    // NEW TO THE TABLE at v23.81, which is the deliberate act this suite asks for rather than a
    // silent crossing. The member's availability form reached 922 lines when it gained the
    // Sunday-release control; the RULE that control needs went into `overtime-sunday-release.js`
    // (which is where its reasoning lives too), so what grew here is wiring — a render branch, a
    // change handler and a focus helper — and there is no second rule left to pull out. Bring this
    // down the moment anything else leaves the file.
    'overtime-form.js':        900,
    // 560 → 550 on 16 Nov 2026 (tidy-up), brought DOWN: changelog comments cut to their reasons (559 measured lines to 480).
    'admin-overrides.js':      550,
    // NEW TO THE TABLE on 24 Nov 2026 (external review of v26.67), at 922 — the deliberate act this suite asks for. The
    // card's DOM-free rules already left for login-core.js (Nov 2026); what grew is the card's own state, a late answer
    // HELD while the colleague's retry is in flight (`_heldLateSignIn`), which lives where `_attempting` does. Bring this
    // down the moment anything else leaves the file.
    'login-overlay.js':        900,
    // **950 IS ABSOLUTE, AND THE FILE IS AT IT** (external review of v23.92, 16 Sep 2026). Zero
    // headroom is not a coincidence to be relieved with a bigger number — it is the signal this
    // ratchet exists to produce. The reviewer's instruction, adopted: *the next meaningful
    // week-editor responsibility triggers an extraction; do not raise this ceiling because the next
    // feature needs twenty lines.* v23.91 is the worked example — the AL save decision left for
    // `admin-al-week-save.js` and `admin-app.js` went DOWN rather than up. Raising this costs the
    // repo the one mechanism that has actually been shrinking Admin.
    // 950 -> 830 at v23.98. The ratchet only ever comes DOWN, and it came down here because the
    // file was AT its cap with zero headroom — which makes the next change to the Admin week grid
    // pay for an extraction before it can start, under a hard stop, where the cheapest cut wins.
    // `admin-week-row-state.js` took the cluster that needed no injected dependencies at all.
    // HELD at 830 at v24.64, not lowered: the file stood at 829 (external review, Oct 2026: "no
    // headroom"), the time boxes left for admin-time-inputs.js, and the ~40 lines that freed are
    // the headroom the review asked for — lowering the cap to the new size would hand the next
    // week-grid change the same zero it had. The ceiling still only falls.
    // 830 -> 810 in Nov 2026, an EXTRACT: the file stood at 830/830 again, and a rule — which changes a
    // day takes at its pills (the Sunday rule's layer 1, Boxing Day, before the start date, and Spare
    // alone on a Sunday or Boxing Day) — left for admin-day-pills.js, 830 down to 796. Lowered by 20,
    // not to 796, for the v24.64 reason: the rest is the next week-grid change's headroom.
    // 810 → 800 on 16 Nov 2026 (tidy-up): changelog comments cut to their reasons, 796 measured lines to 720 — the
    // setting rule's figure, which leaves 80 lines for the next week-grid change.
    // 800 → 610 on 28 Nov 2026, an EXTRACT at 800 of 800: the bulk bar left for admin-bulk-bar.js (told four things,
    // not the seven of v23.98 — the row functions it needs are importable now) and the preview's markup for
    // admin-day-change.js (`gridPreviewHtml`), 800 measured lines to 582. Measured + ~30, so the room is not banked.
    'admin-week-editor.js':    610,
    // 460 → 450 on 16 Nov 2026 (tidy-up): changelog comments cut to their reasons, 457 measured lines to 397.
    // 450 → 440 on 4 Dec 2026, a SPLIT at 447 of 450: the list's words and markup left for admin-saved-changes-render.js
    // (pure, tested on its own), 447 measured lines to 409. Measured + ~30.
    'admin-saved-changes.js':  440,
    // 1800 → 1700 at v21.89. The week-grid swipe left for admin-week-swipe.js — 1,783 down to
    // 1,638 — taking a pointer state machine with no business rule in it. What a week change MEANS
    // to Admin stayed here, as two callbacks. The e2e covering it was written BEFORE the move and
    // mutation-verified, because the gesture had no behavioural coverage at all.
    // 1710 → 1720 at v23.09, and this one IS the extraction the v23.08 entry said was due. That
    // entry raised the cap by ten for a two-line bug fix, left two lines of headroom, and named
    // `_renderBookedPeriods` as the candidate — so the very next change to this file had to take
    // it out, and did. The recorded-dates list is now admin-booked-periods.js, 1,708 measured lines
    // down to 1,667, and it went because it grew a RULE: which year of somebody's leave you are
    // looking at is precedence, and precedence has to be testable with no DOM. What stayed here is
    // the wiring — the handles the renderer is given, and clearing a pinned year when the member
    // changes. Re-set to the new size plus the usual room rather than left at 1710, which would
    // have been a cap tuned to the fix before it rather than the file after it.
    // 1720 → 1700 at v23.54. The four pure answers behind the booked-date lists — `addDays`,
    // `isRestGap` and the two formatters — left for admin-period-dates.js. They were nested in a
    // 1,600-line `init()` and were ALREADY being handed out of it as named collaborators to
    // admin-booked-periods.js, so the closure was the only thing keeping them un-testable.
    // The next-50 formula would give 1750 here, which is a RAISE, and a cap may only fall — so it
    // is clamped to the round number below the old one. 26 lines of room rather than the usual
    // 50–99, which is the honest cost of shrinking a file by less than the band is wide.
    // 1700 → 1731 on 7 Nov 2026 (iPhone audit), a RAISE: the week draft's wiring and the re-read on return; the rules went to unsaved-draft.js, admin-week-row-state.js and page-session.js.
    // 1731 → 1744 on 11 Nov 2026 (v25.78), a RAISE: the sign-in card's explanation, `ADMIN_SIGN_IN_ABOUT` — words
    // handed to login-overlay.js, with no rule in them to extract, and no module of Admin's about its sign-in to hold
    // them (Pay's sit beside its role card). Set at the measured size: the room was 2 lines, and stays spent.
    // 1744 → 1500 on 16 Nov 2026 (tidy-up), brought DOWN (1,744 measured lines to 1,429): the `?` panels' content left for
    // admin-tips.js — content, not coordination, as Operations' did — and the comments that had become a
    // changelog were cut to their reasons. Measured + 50, rounded up.
    // 1500 → 1285 on 25 Nov 2026, brought DOWN (1,393 measured lines to 1,253): the over-allowance bar left for
    // admin-confirm-bar.js and the Recorded-dates delete for admin-period-delete.js — each a rule a test can now run
    // without a page — and the refresh lists became one `refreshLeaveViews`. Measured + ~30, as the extraction asked.
    // 1285 → 1210 on 28 Nov 2026, brought DOWN to the file: it stood at 1,181 lines, so the cap had banked 104 lines of
    // headroom nothing needed. Measured + ~30.
    // 1210 → 1200 (29 Nov 2026): reset after a comment trim (1,150 measured), measured + 50, rounded up.
    // 1200 → 1015 on 30 Nov 2026, brought DOWN (1,166 measured lines to 986), a SPLIT: the allowance banner left for
    // admin-al-banner.js and the Save button's handler for admin-week-save-flow.js, each moved verbatim with its handles
    // handed in. Measured + ~30, so the saving is not banked as headroom.
    // 1015 → 970 on 4 Dec 2026, a SPLIT at 996 of 1,015: the feedback line and the toast left for admin-feedback.js,
    // moved verbatim with its handles handed in, 996 measured lines to 940. Measured + 30.
    'admin-app.js':            970,
    // 1500 → 1503 in the second whole-app check (Nov 2026), a RAISE, said so: two RULES grew where rules belong — the rest
    // repair tries the earlier duty of a short turnaround when no swap of the later one works, and the shift balance counts a
    // cover week as its duties — each pinned in link-designer-design.test.mjs. Nothing in it is coordination. At the measured size.
    // 1503 → 1513 (Nov 2026), a RAISE, said so: two rules where rules belong — `lineTotals` counts a lone spare day as a
    // floor (`loneSpare`), and `hoursFigure` is the one way a weeklyHours average is stated ("(partial)" included), both
    // pinned in link-designer-design.test.mjs. Nothing in it is coordination. At the measured size.
    // 1513 → 870 (25 Nov 2026, at 1511 of 1513): the generator left for link-designer-generate.js, its comments with it, and the
    // turnaround formula's second copy became a call to `restBetween`. The ceiling comes down to the new size plus room.
    'link-designer-design.js':          650,   // a DOMAIN module: large is less alarming here, but still capped
    // NEW 25 Nov 2026: the generator moved out of link-designer-design.js whole (`generateLink`, the two constructions, the rest
    // repair), its long argued comments included. A pure DOMAIN module, so capped at the measured size plus room.
    'link-designer-generate.js':        600,
    // NEW at v25.48, a decision rather than a discovery: `chunkByWrites` (the range booking's batches,
    // counted in writes so none crosses Firestore's 500) took it from 900 to 928. It joined the other
    // override WRITE helpers (`buildOverrideWrite`, `buildOverrideCacheRecord`) because it is the same
    // kind of rule, pure and shared by every save path that wants it; admin-overrides.js, the caller,
    // is at its own cap. A pure DOMAIN module like link-designer-design.js, so capped where it stands.
    // 928 → 900 (16 Nov 2026, at 928 of 928): changelog narrative in its comments cut to the rule and
    // its reason (git log keeps the history), 928 lines down to 847 — the ceiling comes down with them.
    // 900 → 775 (25 Nov 2026, at 745 of 899): the Other-day grammar and its pay resolver left for other-day.js,
    // re-exported here so no importer changed. Measured plus about 30.
    'override-utils.js':        700,
    // 1350 → 1100 at v21.90. The three date-keyed document collections left for
    // documents-client.js — 1,308 measured lines down to 1,033 — taking the upload SEQUENCE with
    // them: signature check, versioned path, and what a failed or ambiguous commit does to the
    // file. That sequence had been sitting between the auth bootstrap, the push writers, the
    // password timestamps, the analytics counters and the error log, in the one module that cannot
    // load in Node, so none of it could be tested. Injecting the Firebase handles fixed both.
    // 1100 → 900 at v24.64 (external review, Oct 2026: "no headroom"). The error log and the usage/
    // speed counters left for analytics-client.js — 1,099 measured lines down to ~855 — the one block
    // here with no tie to authentication, and the same injected-handles shape documents-client.js
    // took at v21.90, so it now runs in Node against a fake Firestore.
    // 900 → 851 in Nov 2026 (sign-in audit, track C), an EXTRACT at 899 of 900: re-authentication and the
    // password change — the member's OWN credential, with the rule that a password change acts only on the
    // page member's account coming next — left for own-password.js, the same injected-handles shape.
    // 851 → 810 in Nov 2026 (review fixes), an EXTRACT at 851 of 851: the callers of three account
    // endpoints — the admin's Reset and provisioning audit, the locked-out member's reset request — left
    // for account-calls.js, the same injected-handle shape, 851 measured lines down to 760.
    'firebase-client.js':       750,
    // NEW at v24.84, a decision rather than a discovery: the station PIN reads the Trains page, and
    // the two viewer transitions that took (`holdsStaffPin`, `signOutStaffPin`) carried session.js
    // from 874 lines to 925. They sit beside `reconcileExpiredIdentity` and `shedCalendarViewer` on
    // purpose — when the PIN is kept and when it is shed must be answered in ONE module, because a
    // second home is a second place a bypass could be introduced. Measured 925, plus the headroom.
    // 1000 → 1002 on 11 Nov 2026 (v25.78), a RAISE of wiring only: the sign-in fixes (v25.77) had
    // filled the file to its cap, and the staff-PIN notice's RULE was EXTRACTED to staff-pin-ended.js
    // rather than added here. What stays is its import and the one call made once the sign-out of
    // the viewer has landed — which can only be made where that sign-out is.
    // 1002 → 970 in Nov 2026 (sign-in audit, track C), an EXTRACT: the silent sign-in's RULES — the
    // surname memory, its six-hourly reset recheck and the unanswered-recheck guard — left for the pure
    // silent-sign-in.js, 1,002 lines down to 966. The four above that are the room the same track's next
    // two fixes take (the session's start on the server's clock, the PIN's push record), not headroom.
    // 970 → 960 in Nov 2026 (review fixes), an EXTRACT at 970 of 970: the viewer → member hand-over's
    // ordering, `shedCalendarViewer`, left whole for viewer-shed.js (session.js re-exports it), 970
    // measured lines down to 909 with the reset refusal's own error code added.
    // 960 → 900 on 23 Nov 2026, a LOWER: the staff PIN left the client (owner) — `holdsStaffPin`, the late-viewer
    // watcher, `signOutStaffPin` and the teardown's preserve flag went, 852 measured lines.
    'session.js':               750,
    // 1300 → 1350 at v21.29, deliberately and after extracting first. The page-ready fix added the
    // surface-selection logic, the cache-first-paint race and their reasoning; the RULE it carried
    // ("is a roster on screen?") went to calendar-data-state.js as `showsRoster`, beside the four
    // states it reads. What is left is coordination and the argument for it, which is what this
    // file is for. The guard did its job: it made the extraction happen before the raise.
    // 1350 → 1320 at v23.16. The file stood at 1,346 — four lines of room — and an external review
    // said the next Calendar concern should extract rather than raise. It did, BEFORE the concern:
    // the notification prompt strip and silent renewal (an IIFE that closed over nothing the
    // coordinator owns) left for calendar-notif-prompt.js, 1,346 down to 1,267. The ceiling comes
    // down with it rather than banking eighty lines as headroom, per the header's rule.
    // 1310 → 1190 on 25 Nov 2026, an EXTRACT: the member's own-roster copy (calendar-own-copy.js, its
    // record rule now pure and tested), the month-jump picker (calendar-month-jump.js) and the page's
    // keyboard shortcuts (calendar-keyboard.js → `initCalendarShortcuts`) left, and the legend's two
    // copies of "what this month shows" became the renderer's `monthOnScreen` — 1,277 measured lines
    // down to 1,158. The ceiling comes down with them, with thirty lines of room, not the saving.
    // 1190 → 950 on 1 Dec 2026, brought DOWN with what left (1,068 measured lines to 853): the month controls' rules
    // and effects (calendar-month-nav.js — `monthAtBoundary`, `adminDateFor`, now unit-tested), the stale-member
    // banner's words and the first-run prompt (calendar-member-messages.js), the swipe hint (calendar-swipe-hint.js),
    // the About and Team-help panels (calendar-about.js) and the first grant's password step (calendar-first-grant.js).
    // WHEN each runs stayed here. Measured + 50, rounded up.
    'calendar-app.js':         850,
    // NEW at v28.12 (4 Dec 2026), when the fourth history notice (Watkin's Tower) took it from 893 to 946. A RAISE,
    // argued: the file has one subject, the Calendar's one-time notices, and what crossed the line is one more notice
    // in the same shape — markup ids, dates, a record, the one gate — with no rule a Node test could hold that
    // calendar-notices.test.mjs does not already. It SHRINKS by itself: the monthly clean-up removes each notice 180
    // days after posting. The way to bring it down for good, if the history notices keep coming, is one table-driven
    // builder for them (their four IIFEs differ only in ids, dates and links), which means reworking how the test
    // finds each notice in the source. Measured + 50, rounded to the next 50.
    'calendar-notices.js':     1000,
                                       //   ← 1320 until v23.69, when the month LEGEND left for calendar-legend.js (1264 then)
    'roster-data.js':          1050,   // mostly data, not logic
    // 1250 → 1200 on 16 Nov 2026 (v26.2x), an EXTRACT at 1250 of 1250: the seam the v22.50 note below names,
    // taken. The leave allowance — `getALEntitlement`, `dispatcherBaseAL` and the bank-holiday count it could
    // not leave without — went to al-contract.js, where the owner's "role at the time" rule then landed. Measured
    // 1,131 after; the setting rule puts the cap at 1200, and the ceiling comes down with the code.
    // 1253 for a day (14 Nov 2026): CONFIG.NEWSLETTER_IN_MENU, the switch that hid the Newsletter's ☰ button, went
    // when the button began to follow its latest issue (newsletter-recency.js), and the ceiling came back down with it.
    // 1360 → 1250 at v23.31, and this is the entry below FINISHING rather than another raise. That
    // note said the file's length "tracks HEADCOUNT, so it will cross again on a future starter,
    // and that is not drift" — a correct diagnosis that leaves the guard unable to do its job: a
    // cap that has to be raised on hiring cannot also be watching for complexity, and each raise
    // makes the next one obviously fine. So the rows left, to `roster-member-data.js`, exactly as
    // the week patterns did to `roster-cycle-data.js`; `teamMembers` is re-exported from here so
    // no consumer moved. The ceiling comes down with the 123 lines rather than banking them as
    // headroom, per the header's rule, and what it now measures is the BEHAVIOUR around the table.
    // A new starter no longer touches this file at all.
    // 1350 → 1360 at v23.26, and this raise is a DIFFERENT KIND from the two below it. Those were
    // rules that had grown into a data file, and each was answered by asking whether the rule could
    // leave first. This one is a PERSON: a new starter (I. Melikian) is one `teamMembers` entry plus
    // the traps specific to it, and there is nowhere else a roster row can live. The file's length
    // tracks HEADCOUNT, so it will cross again on a future starter, and that is not drift.
    // Ten lines, not fifty — enough for the entry that caused it and no bank of headroom. The
    // comment was cut to what is unique to that entry first (nine lines of it restated the shared
    // fixedRoster warning and the AL history, both of which already live elsewhere), which is the
    // three-homes rule doing the work the ratchet usually gets credit for.
    // This argument licenses DATA only. A business rule arriving here still has to leave.
    // 1300 → 1350 at v22.50, and the extraction was CHECKED FOR FIRST rather than waved away. The
    // change underneath is a leave-entitlement correction — a Dispatcher's earned lieu days were
    // being discarded by their joining year's pro-rata — which is a business rule, exactly the kind
    // of thing this ratchet exists to push out of a large file.
    //
    // So: could `getALEntitlement` leave? It is a RULE living in a DATA module, `al-entitlement.js`
    // already owns "where a member's entitlement leaves them", and it already imports this function,
    // so the dependency would invert cleanly and roster-data would drop ~25 lines below the old cap.
    // Everything about that says do it.
    //
    // It cannot. `countDispatcherBankHolidaysWorked` is module-private here and reads the base
    // roster; taking the rule out means either exporting that helper or dragging it along, and a
    // roster-reading helper belongs with the roster data. The move would trade a rule in the wrong
    // module for a data-reader in the wrong module, which is not a payment, it is a swap.
    //
    // Recorded because the header warns that raising a cap becomes the quickest way past a red test.
    // The seam is real and stays available the day the bank-holiday count is worth extracting on its
    // own terms; it is not worth inventing to fit twelve lines through a gate.
    // 1250 → 1300 at v22.16, deliberately and AFTER extracting first — which is the whole point of
    // the ratchet and it worked exactly as designed here. Failing closed on a shifted roster read
    // took the file to 1385, and the 135 lines were not all coordination: the drift detector, the
    // block threshold and the batch-signature verdict are a RULE about whether a read can be
    // trusted, so they left for roster-alignment.js. A second payoff the ratchet did not promise —
    // that module imports no Firebase, so the detector now loads in Node and a test can build a
    // shifted-week fixture from the real roster instead of hard-coding names that go stale.
    // What remains above the old cap is review UI: the refusal banner, the inert ticks, the
    // outcome branch, and the control that reaches the original PDF. That is what this file is for.
    // 1150 → 1200 at v24.61 — a RAISE, said so. The keypad shaping (one line and its comment) landed
    // on a file two lines under its cap, which is the zero-headroom state the header warns about and
    // the one this file has now reached twice. The seam named above is still the way down.
    // Stays at 1200 at v25.46. The import's abort timer became a named constant (+10, which took
    // the file OVER its cap), and the Save collector then left for roster-review-states.js
    // (`collectRosterWrites`, -47): pure, Firebase-free, and the only form of it a test can run.
    // 37 lines of room again. The setting rule would put a fresh cap at 1250, so it does not move.
    // Stays at 1200 at v25.92: the Save left for roster-import-save.js (1176 → 1120, its refusal
    // handling staying here). The setting rule puts a fresh cap for 1120 at 1200, so it does not move.
    // 1200 → 1040 on 25 Nov 2026, brought DOWN (1,139 measured lines to 1,006): the review rows' markup left for
    // roster-review-rows.js and the person-section rule for `personSummary` (roster-review-states.js). Measured + ~30.
    'operations-roster-upload.js':  1040,
    // 1300 → 1150 at v23.52 — a cap coming DOWN, which is the direction this mechanism is for and
    // the one it had not yet demonstrated. `computeCellStates` left for roster-review-states.js:
    // ~206 lines that touch no DOM, hold no state, and decide what a Save writes. It was the second
    // time this file stood at EXACTLY its cap with zero headroom, and the fix the first time was to
    // raise it; the seam was there on both occasions. The ceiling travels with the code — a cap
    // left at 1300 would have banked 216 lines as future headroom, which is this guard loosening
    // while appearing to hold.
    // 1250 → 1300 at v23.41, and this is the SECOND cap raised on one branch — which is worth
    // saying rather than burying, because a ratchet raised twice quietly is a ratchet nobody
    // believes. Both are the same shape: a file sitting EXACTLY on its cap, and a change that is a
    // fix rather than a feature. Here it is ~17 lines, almost all of it the reasoning for two
    // defects the nav review found — an access refusal reported as a bad signal, and a re-expanded
    // Reference section un-hiding the list a search had filtered.
    // **The seam is named, and it is a good one:** the App Notices ARCHIVE — `archiveNotice`,
    // `isNoticeExpired`, `_parseNoticeDate`, `NOTICES_KEY`, `ARCHIVE_EXPIRY_DAYS` and the rendering
    // in `_openNotices` — is ~120 lines of RULE (what the archive holds, how long, how a legacy
    // record migrates) living in a drawer coordinator. Both of those functions are already exported
    // and imported by page modules that never touch the drawer's DOM, and both are already tested;
    // they would move to a pure module and load in Node. Deliberately NOT done in a bug-fix pass on
    // the nav panel, where a rename touching seven pages is the regression the pass exists to avoid.
    // 1300 → 1350 at v24.61 — a RAISE, said so. The iOS audit's B5 added fourteen lines of wiring to
    // `_openLatestDoc` (no tab came back → the in-app viewer, not the storage origin) to a file that
    // stood at EXACTLY its cap. Nothing in those lines is a rule a Node test could hold, and the
    // extraction named above is the way DOWN — it is still the right one, and still not for a pass
    // whose subject is somewhere else. Lower this again when the notices archive leaves.
    // 1350 → 1352 at v25.33 — a RAISE of two lines: the New link pill's own gate (S. Silva may preview the page), one
    // filter in the chain and its parameter's type. page-contract-parity derives the gates FROM that chain, so the
    // filter cannot fold into another line without hiding the gate from the check that keeps it honest.
    // 1352 → 1300 (Nov 2026, at 1,248) — the extraction named above, done: the App Notices archive's rules left for
    // notice-archive.js (re-exported, so no page's import moved), and the drawer's thrice-told history became one telling.
    // 1300 → 1250 (16 Nov 2026, at 1,299): comments that had become a changelog cut to their reasons — the header's
    // four rules and their measurements kept — 1,299 lines down to 1,153.
    // 1250 → 1150 (21 Nov 2026, at 1,099), a LOWER: the drawer's destinations and the pill filter left for
    // nav-destinations.js (imported by the tests rather than read as text), its two lightboxes became one
    // lifecycle (`_drawerLightbox`), the archive re-export and the dead `comingSoon` extension point went.
    // 1150 → 530 (25 Nov 2026, at 499 of 1,100), a SPLIT: the drawer's HTML left for nav-panel-markup.js, its two
    // lightboxes and their one lifecycle for nav-drawer-lightboxes.js, the document rows' open for nav-latest-doc.js,
    // the bell for nav-bell.js and the Reference fold for nav-guide-fold.js. What stays is the coordinator — open and
    // close, the one history entry, the delegated click, the Tab trap, sign-out and the reset. Measured plus about 30,
    // so the next part of the drawer brings its own module rather than a raise.
    'nav-panel.js':             530,
    // overlay.js crossed 900 on 18 Nov 2026, 892 → 953: `followLinkOutOf`, the rule for a link that leaves the page
    // from inside an open lightbox, and the argument for it. One subject (the overlay layer's history), and the rule
    // needs the PRIVATE handler stack, so it cannot leave without exporting that; it is held without a DOM in
    // overlay-history.test.mjs. 953 measured, plus 50, to the next 50.
    // 1050 → 690 (25 Nov 2026, at 654 of 1,016), a SPLIT that did what the note above said needed an export: the
    // Back stack and `followLinkOutOf` left for overlay-history.js, the Tab trap and focus guard for overlay-focus.js,
    // the scroll fade and pinned ✕ for overlay-panel-scroll.js — all re-exported, so no import moved. The scroll lock,
    // createLightbox and the dialogs built on it stay (overlay.js's header says why the dialogs cannot leave). Measured
    // plus about 35.
    'overlay.js':               650,
    // settings-app.js crossed 900 on 18 Nov 2026, 900 → 908: the Work Email card's slow-load branch now marks the card
    // saved as an ordinary load does. Wiring, not a rule. 908 measured, plus 50, to the next 50.
    // 1000 → 580 (25 Nov 2026, at 552 of 1,000), a SPLIT at the cap: the `?` panels' content left for
    // settings-tips.js, the Password card for settings-password-card.js and the Install card for
    // settings-install-card.js; the coordinator wires them. Measured plus about 30, so the next card brings its
    // own module rather than a raise.
    'settings-app.js':          580,
    // 750 → 320 on 1 Dec 2026, a SPLIT, brought DOWN (about 700 measured lines to 284): the Account status card and the
    // reset-request queue — the seam this note had named as overdue since v23.40 — left for operations-accounts.js.
    // The coordinator now only wires the cards, the deep links and the strip's feeds; the next card brings its own
    // module, as the Annual Leave sheet and the Circular and Newsletter cards did. Measured plus about 30.
    'operations-app.js':        320,
    // Crossed the 900 uncapped-file threshold at v22.03 (914 measured): the Needs-attention strip
    // added ~14 lines of pure WIRING — the strip module owns every rule, the coordinator only
    // creates it and feeds it from the loads the cards already run. Capped as the ratchet asks
    // (a decision, not a discovery), with the standard fix-sized headroom. The next real feature
    // on this page should extract a card, not raise this number.
    // 1250 → 750 at v21.88. The REVIEWER's workspace left for overtime-review-controller.js —
    // 1,246 measured lines down to 698 — and it took all eight pieces of reviewer state with it.
    // A cap left at 1250 would bank 550 lines as headroom on the file the note below calls the one
    // that matters most, which is the ratchet loosening in the place it was tightest.
    //
    // The page still holds BOTH surfaces deliberately (overtime.html). What is left here is the
    // member's side plus the page's own chrome, and if it grows again the next seam is the member
    // controller — but only once the member path warrants one, not to make a number smaller.
    // 750 → 762 on 7 Nov 2026 (desktop audit), a deliberate RAISE: the tab strip is this file's own declared subject, and the
    // growth is its WIRING — the panels are tabpanels and Tab stops only while the strip shows — which no Node test could hold
    // (e2e/overtime.spec.js does), plus the paused card's own title.
    'overtime-app.js':          700,   // the young one — this is the cap that matters most
    // NEW at v24.71 with the page, at its measured size plus the standard fix-sized headroom. Every
    // judgement about the timetables is trains-change.js; growth here should be rendering only.
    // 330 → 400 at v24.84, a deliberate RAISE: the station PIN reads the page now, and what that
    // added here is wiring — a second way into `start`, and the member-only steps it skips. The RULE
    // (keep the PIN, shed any other stale identity, a member outranks it) went to session.js as
    // `holdsStaffPin`, where session.test.mjs holds it; measured 350, plus the standard headroom.
    // 400 → 450 at v24.92, the measured UX pass, after a SPLIT: the fixed copy of the grid's column
    // heads — DOM measuring, no coordinator state — left for trains-grid-mirror.js, and what stayed
    // is wiring (the picker folding away, a grid column pressed, the overview folding from the
    // second visit) whose every judgement is in trains-render.js or trains-stations.js. Measured
    // 410 with the mirror gone — ten lines over, which is the headroom the v24.84 raise left
    // having been spent by two releases of wiring. Measured + 50, rounded to the next 50.
    // 450 → 400 in the Nov 2026 tidy-up, a SPLIT at 450 of 450: the card painters — each card read from
    // the timetables and written to the page, with the caches and setHTML's no-repeat write — left for
    // trains-cards.js; the state, the access gate and the wiring stayed. 326 measured, plus 50, to the next 50.
    'trains-app.js':            400,
    // NEW at v24.92: crossed LARGE_THRESHOLD (929) when the headlines gained their lead, detail and
    // chip and the grid its two line bands (`stationBands`). Pure and tested throughout, so the size
    // is the domain's, not a coordinator's — but the seam is plain if it grows again: the headline
    // builder (`headlineChanges` and `foldSameTrains`, ~230 lines) is a module of its own waiting to
    // be cut, the same shape as trains-change.js. Measured + 50, rounded to the next 50.
    // 1000 → 850 in the Nov 2026 tidy-up: that seam was cut. The headline builder (`headlineChanges`,
    // `foldSameTrains` and the chip's words) left for trains-headlines.js, pure and tested beside the
    // rest; 767 measured, plus 50, to the next 50. Kept in the table, so crossing 900 again is a decision.
    // 850 → 750 on 18 Nov 2026, an EXTRACT: naming the weekdays a figure is true of, and saying the rest of what
    // changed (external review), took the file to 986 with two RULES, and both left. Which weekdays a figure is true
    // of went to trains-weekdays.js; the verdict, its balance and the phrases it shares with the figures table went to
    // trains-verdict.js. 664 measured, plus 50, to the next 50.
    // 750 → 700 on 4 Dec 2026, an EXTRACT at 736 of 750: finding a station from what is typed (`matchStations`,
    // `townStations`, `busiestStations`, `searchOrder`) left for trains-station-search.js, which Find a train's reader
    // and the station box share. 601 measured, plus 50, to the next 50.
    'trains-stations.js':       700,
    // NEW at v21.93, and the ratchet asking for a decision is exactly why it is here rather than
    // discovered later. The member form's three rules — completeness, the timed-out-submit verdict,
    // and whose write a 409 refuses — moved out of `overtime-form.js`, where they sat inside a
    // closure that no Node test can reach (the form needs a real DOM, and adding a DOM library to
    // this repo is a dependency decision, not a testing one).
    //
    // They landed HERE rather than in a fourth Overtime module because ownership, not line count,
    // is the split rule: `submitDisposition` and `clockOffset` already live in this file and are
    // the same kind of statement — a pure decision the client makes about a submission. A new
    // 100-line module that every consumer imports alongside this one would be a split for the sake
    // of a number, which the note at the top of this file says the ratchet must not become.
    //
    // The cap is 1050 against 955 measured. If this file needs raising again, the seam to take
    // first is the WORDS — `phaseCopy`, `rowStateCopy`, `countsCopy`, `submitFailureCopy` and the
    // rest are a coherent subject and the largest single one in here.
    // +20 at v23.31 for `printedLabel`. The note below said the WORDS are the seam if this ever
    // needs raising, and this raise is the words: a printed availability sheet needed its own
    // timestamp shape (with a year, which a deadline must not carry), and a module whose whole job
    // is putting Overtime into words is where that belongs. Twelve lines of room, no bank.
    // 1030 → 950 at the v24.28 review: measured 888, so the old ceiling had banked 142 lines of
    // headroom the file never needed — the loosening the v21.87 note above refuses.
    // 950 → 800 (26 Nov 2026): comments trimmed; measured 747, plus 50, rounded up to the next 50.
    'overtime-format.js':       700,   // ← 1070 until v23.69, when the CLOCK left for overtime-clock.js.
                                       //   The words are the seam if this needs raising again
    // 1200 → 1250 at v21.54, and this one is a RAISE rather than an extraction, which the note
    // above says must be argued rather than assumed. The growth is the same-week read guard from
    // the external review — a generation ticket around one `await`, so that a slow earlier read
    // cannot paint beneath a faster later one's "as at" time — plus the paragraph explaining it.
    // There is no "it must…" to lift out: the property is an ORDERING between two async calls in a
    // coordinator, and what pins it is an e2e mutation test, not a Node one. The only genuine
    // extraction candidate, the create/confirm bar, closes over six coordinator locals, so moving
    // it would thread dependencies rather than separate subjects. Headroom is deliberately 44
    // lines and not the usual 50–99: this file is under active development and the next raise
    // should be visibly a THIRD one.
    // 1150 → 200 at v21.32. It was one edit from refusing, and the response was SPLIT: no rule was
    // in there to extract (the maths is in perf-stats/usage-stats/client-errors), just three
    // unrelated cards sharing a file. What is left is the shared helpers and nothing else — there
    // is deliberately NO re-export barrel; the first cut had one and import-graph.test.mjs refused
    // it as a cycle, so operations-app.js imports each card from its own file.
    'operations-reports.js':    200,
    // 1000 → 1050 at v22.94, and the response word is RAISE. The growth is a message handler that
    // answers `perf-reporter.js` with the number of background revalidations this worker has
    // started — wiring, plus the two rules an edit must not break (a COUNT never a URL, and
    // read-only). There was no third response available: the RULE half, the count bands, is already
    // extracted into `perf-stats.js` and tested there, and `_revalidationCount()` was pulled out
    // and named precisely so `sw-internals.test.mjs` could run the worker's own code — which it now
    // does, after a mutation to a constant survived everything else.
    // Headroom is deliberately 45 and not the usual 50–99: this is the highest-outage-risk file in
    // the repo, and its previous cap left five lines, which was a tighter statement than the
    // convention on purpose. Bring it back down the moment anything leaves this file.
    // 1050 → 1100 at v24.61 — a RAISE, said so. The iOS audit's B3 (a document cache-miss races the
    // cache only when a cached fallback EXISTS; the offline page gains a "Try again" link) and B4
    // (`pushsubscriptionchange`) are fetch-handler logic and an event handler in a CLASSIC worker,
    // which can import nothing, so there is nowhere for them to go; the prose that could leave was
    // moved to AI_MAP and notifications.md before this number moved. Headroom stays below the
    // convention, as the paragraph above asks.
    // 1100 → 1095 in Oct 2026, a LOWER, as asked: the App Speed review retired the revalidation
    // count and its message reply (the count was the worker process's, not one page's), and 13 lines
    // left. The cap follows them down rather than keeping their room for the next addition.
    // 1095 → 1096 at v25.50, a RAISE of exactly one line: the precache entry for
    // `paycalc-role-card.js`. Every module the app serves must be in CORE_ASSETS or it is missing
    // offline, the list is one entry per line, and nothing else in the worker grew — so there is no
    // logic to extract and no room kept for the next addition.
    // 1096 → 1097 at v25.67, a RAISE of exactly one line: the comment on the docs/ pass-through. The rule itself rides on
    // the same-origin line; the New link pack's PDFs, which the in-app viewer reads, must reach the network rather than
    // sit in the release's cache, and nothing else in the worker grew.
    // 1097 → 1094 in Nov 2026, the cap coming down with the file. Release C's merge with v25.67 dropped C's own docs/
    // block, four lines that main's same-origin line now carries, and release D added one: the precache entry for
    // `legacy-redirect.js`, the one script the two legacy guide stubs carry (owner, 10 Nov 2026), whose reasoning
    // lives in its own header. Left at 1097 the cap would bank three lines as headroom.
    // 1094 → 1095 at v25.92, a RAISE of exactly one line, as at v25.50: the precache entry for
    // `roster-import-save.js`, the weekly import's Save, which left operations-roster-upload.js for a module
    // of its own. Every module the app serves must be in CORE_ASSETS, one entry per line, and nothing
    // else in the worker grew.
    // 1095 → 1050 (16 Nov 2026, at 1095 of 1095): comments only — version-by-version history cut to each
    // rule and its reason, every do-not-revert warning kept, no code and no precache line touched —
    // 1,095 lines down to 973.
    // 1050 → 1052 (26 Nov 2026), a RAISE of exactly two lines: the generated precache entries for `glossary.js` and
    // `newlink-tips.js` (APP_FILES, written by generate:copies). Every module the app serves is one line there.
    // 1052 → 1065 (26 Nov 2026), a RAISE of thirteen lines, all generated: the nine app pages and their
    // stylesheets joined APP_FILES, one per line like every module, and the three hand-written lines that
    // listed them in each of MANAGED_FILES and CORE_ASSETS went. No logic moved and none was added.
    // 1065 → 1066 (26 Nov 2026), a RAISE of exactly one generated line: the precache entry for
    // `paycalc-period-merge.js`, the two-tab merge rule that went into a module of its own rather than
    // into paycalc-app.js. Nothing else in the worker grew.
    // 1066 → 1068 (27 Nov 2026), two generated precache lines: `mirror-move.js` and `mirror-move-words.js`.
    // 1068 → 1070 (27 Nov 2026), two generated precache lines: `doc-dates.js` and `admin-day-change.js`.
    // 1070 → 1077 (27 Nov 2026), the Links Selector: six generated precache lines (its page, its sheet and its four
    // modules) and its one offline-fallback row beside every other page's. No logic moved and none was added.
    // 1077 → 1080 (27 Nov 2026), three generated precache lines: `team-overlap.js` and `calendar-team-onwith.js`,
    // the "Who’s on with me" card's arithmetic and markup, kept out of calendar-team-view.js; and `trains-journey.js`,
    // the Trains page's one lookup ("Aylesbury, after 17:15"), a pure module of its own. Nothing else grew.
    // 1080 → 1081 (28 Nov 2026), one generated precache line: `links-selector-tips.js`, the Links Selector's ? panel.
    // 1081 → 1082 (28 Nov 2026), one generated precache line: `paycalc-save-line.js`, the "not saved" line's
    // rules, which left paycalc-app.js for a module of its own. Nothing else in the worker grew.
    // 1082 → 1083 (28 Nov 2026), one generated precache line: `admin-bulk-bar.js`, the week card's bulk bar, which left
    // admin-week-editor.js for a module of its own. Nothing else in the worker grew.
    // 1083 → 1084 (29 Nov 2026), one generated precache line: `sheet-drag.js`, the phone sheets' one drag, which left
    // calendar-day-sheet.js when the pickers became sheets too. Nothing else in the worker grew.
    // 1084 → 1050 (29 Nov 2026): reset after a comment trim (994 measured), measured + 50, rounded up.
    // 1050 → 750 (4 Dec 2026): the generated precache list is no longer counted (`countLines`, ratchet-rules.mjs) —
    // it grew twelve lines when shared.css and index.css became seven files each, with no line written by hand.
    // 676 hand-written lines measured, plus 50, rounded up.
    'service-worker.js':       750,
    // Crossed 900 at v21.62 (measured 910), when the silent re-establishment moved from behind the
    // member card to behind the boot skeleton — the growth is the boot ORDERING and the argument
    // for it, which is this module's one subject: what to show while access is being decided. The
    // RULES the file consults already live in calendar-access-core.js (pure, tested); what remains
    // is the gate's stagecraft, and a Node test cannot hold an ordering between paints. If this
    // grows again, the candidate to extract is the panel-building trio (lock card / member card /
    // skeleton) as a presentation module — they share only `_panel` and the host lookup.
    // RAISED at v22.97 (measured 1006) for the provisional paint — the owner-approved cached-roster
    // fast path. A raise and not an extraction, deliberately: the extraction named above is a real
    // refactor of the highest-outage-risk boot path in the app, and doing it in the same commit as
    // a change to what the Calendar may SHOW would put two independent risks behind one review. The
    // candidate stands and is now overdue. What landed here is wiring only — the decision, the
    // preconditions and the whole safety argument are in calendar-access-core.js, tested in Node.
    // 1055 → 850 at v23.54. The three CARDS this gate can put where the Calendar goes —
    // the member sign-in front door, the staff PIN behind it, and the member's come-back card —
    // left for calendar-lock-cards.js with `hideLockPanel` and the unlock form's backoff, 1,053
    // measured lines down to 756. A SPLIT, not an extraction: no rule came out, because the rules
    // were never in the cards. This file's own header already said "Does NOT own: ... any
    // rendering" while about a third of it was card markup, so the seam was one the module had
    // already described and nobody had cut. The security properties did NOT move — the persistence
    // order and the claim verification are still here — and the ceiling comes down with the code.
    // 850 → 750 on 26 Sep 2026: the provisional paint the v22.97 raise was for was RETIRED (owner
    // decision), taking ~100 lines of wiring with it (measured 667 after).
    // 750 → 746 in Nov 2026 (sign-in audit, track C), at 750 of 750: WHETHER the PIN card was asked for
    // first — read once, removed whatever the decision — left for calendar-lock-cards.js (`takePinFirst`),
    // which owns which card follows which, 750 lines down to 745. The one above is the next fix's.
    // 746 → 730 on 16 Nov 2026, at 746 of 746: the workspace switch (`setWorkspaceHidden` and the ids it
    // hides) left for calendar-lock-slot.js, which owns the slot a card takes in the workspace's place —
    // the two halves of "a card OR the Calendar" now sit together. 746 lines down to 720. The ceiling
    // comes down with the code, less ten lines kept as room for a fix, because a file at its cap fails on
    // a one-line comment (this file's header) and the gate's next fix should not have to extract first.
    // 730 → 700 (16 Nov 2026): comments that had become a changelog cut to their reasons, 720 lines down to 640.
    // 700 → 500 on 23 Nov 2026, a LOWER: the staff PIN left the client (owner) — the unlock exchange, the Lock,
    // the late viewer grant and the PIN-first boot went, 700 lines of cap over 465 measured. 465, plus the room.
    'calendar-access.js':      450,
    // Crossed 900 at v21.85 on a ONE-LINE import — `setStatus`, so the four back-pay notices stop
    // announcing their leading glyph. It had been sitting at exactly 900 since v21.82, when the
    // response to the same pressure was to trim a comment of my own rather than raise the ceiling;
    // there is nothing left to trim that a reader would not miss. Headroom is 49 lines and not the
    // usual 50–99 deliberately: nothing in this file has grown for a reason of its own in three
    // releases, so the next raise should have to argue for itself. The extraction candidate is
    // `bpStoryHtml` — a pure HTML builder with no coordinator state, and the same shape as the
    // split that produced paycalc-breakdown.js.
    // 949 → 1000 (Nov 2026 debt pass), a RAISE, said so, paid for by paycalc-app.js's cap falling
    // 100: the card's own state (bpState) and the wrappers that re-price from it — 77 lines of
    // wiring that lived in the coordinator only because the state did — moved here, beside the
    // calcBackPay and prefillBackPay they wrap (892 measured lines to 969). Nothing in it is a rule;
    // the room is held to 31 lines for the same reason as before, and bpStoryHtml is still the
    // extraction the next raise should make instead.
    'paycalc-backpay.js':      950,

    // ── functions/ — capped for the FIRST TIME at v23.54, at their measured sizes ───────────────
    //
    // See SCANNED_DIRS above for why they were never here. Each is the size it was on the day the
    // scan first reached it, plus the usual room; none is an accusation, and the two domain files
    // are large because the domains are.
    // 1400 → 990 on 25 Nov 2026, a SPLIT at 1,386 of 1,400: the file did three jobs besides the parse.
    // The account rules left for functions/account-rules.js, the reset-request queue's rules for
    // functions/reset-request-rules.js and the push transport guards for functions/push-guards.js
    // (962 measured after). Brought down with the code, measured + ~30 rather than the usual round
    // fifty, so the room the split made is not banked as headroom for the next rule to land here.
    'functions/roster-parse-helpers.js':  800,   // ← 1,351 when capped (1,312 in Nov 2026), named "helpers", and the
                                                 //   day-drift defence is among them. The clearest
                                                 //   candidate in this block for a rule to leave.
    // 1400 → 1250 (26 Nov 2026): comments trimmed; measured 1,199, plus 50, rounded up to the next 50.
    'functions/overtime.js':             1250,   // the Overtime endpoints + Firestore orchestration
    // SPLIT at v24.14, at 1,150 of 1,150 — the ZERO-HEADROOM state this file's own header names as
    // the point where a guard stops being read and starts being raised. The London clock and the
    // ISO-date algebra left for functions/london-clock.js: 1,150 measured lines down to 1,076.
    //
    // The classification is SPLIT, not EXTRACT. No new rule came out — the file was doing two
    // unrelated jobs, and only one of them is Overtime's. "What is the UTC offset in London at this
    // instant" is the same answer for anybody who asks and would still be true if this feature were
    // deleted. What stayed is every hour this depot CHOSE: noon for a deadline, midnight for
    // retention, 05:00 for the scheduler, and the Sunday→Saturday roster week.
    //
    // THE CAP DOES NOT MOVE, and that is the formula rather than an oversight: measured + 50 rounded
    // up to the next 50 is 1,150 for a 1,076-line file. The point of the split was never the number.
    // It was the headroom, which goes from 0 to 74 — back inside the 50–99 band this file's header
    // says every capped module is owed, so the next one-line Overtime fix no longer fails here.
    // 1150 → 1000 (26 Nov 2026): comments trimmed; measured 950, plus 50, rounded up to the next 50.
    'functions/overtime-core.js':        900,   // every Overtime RULE, already pure and tested
    // Stays at 1100 in Nov 2026 (review fixes), measured 1,048 from 1,097: the throttle sweep left for
    // functions/pin-lockout.js with the PIN lockout's alert, and the streamed body reader for
    // request-helpers.js, so the alert's hook landed with headroom to spare rather than a raise.
    // 1100 → 900 in the staff PIN's server release (Nov 2026): `unlockCalendarViewer` went, and with it
    // a quarter of the file (806 measured after). Brought down with the code — measured + 50, to the
    // next 50 — and kept rather than dropped, so crossing LARGE_THRESHOLD again is still a decision.
    'functions/index.js':                 600,   // the composition root; its exports ARE the deploy surface
    // NEW at the v24.28 review, three lines under LARGE_THRESHOLD (897): the auth endpoints — the
    // password reset, account set-up — are the security-sensitive half of the
    // Functions, and a module that close to the line would otherwise cross it with nobody deciding
    // anything. Capped now so crossing is a decision. Measured + 50, rounded to the next 50.
    // 950 → 750 in Nov 2026, at 949 of 950 with the sign-in audit's account fixes still to land: the
    // public reset-request doorbell — its constants, its throttle, its admin push — left whole for
    // functions/reset-request.js (659 measured after). A SPLIT: the file did two jobs, and the
    // doorbell shared nothing with the account handlers but the roster and the transport. The
    // ceiling comes down with the code, measured + 50 rounded to the next 50.
    // 750 → 660 in Nov 2026 (review fixes), a SPLIT at 743 of 750 with a field still to add: the two
    // admin READS — getSignInStats and getAccountSetupGaps, which change nothing — left for
    // functions/account-reads.js with the account-list loop the file wrote out three times. 607 after.
    'functions/auth-endpoints.js':        650,
    // NEW at v25.88, when the document-link rotation's door joined (885 → 937). Its RULES left for
    // functions/doc-link-rotation.js before they arrived — pure, and tested in the no-install lane —
    // so what crossed the line is an endpoint: method, admin check, body, the 503, one log line. The
    // documents domain hosts its doors, as auth-endpoints.js hosts the account ones. Measured + 50,
    // rounded to the next 50.
    // 1000 → 950 at v25.89: the Huddle retention — the 3-month prune and what it may delete — left for
    // functions/huddle-retention.js (861 measured, so back under LARGE_THRESHOLD). Brought down with the
    // code, as the rule above asks; kept rather than dropped, so crossing 900 again is still a decision.
    // 950 → 600 in the Nov 2026 tidy-up, a SPLIT: ingestHuddle — the Power Automate upload, its auth,
    // validation, Storage write, metadata transaction and announce decision — left whole for
    // functions/huddle-ingest.js, built here so index.js's exports are unchanged; and the comments that
    // had become a changelog were cut to their reasons. 550 measured, plus 50, to the next 50.
    'functions/documents.js':             600,

};

describe('an already-large module may not get larger', () => {
    for (const [file, cap] of Object.entries(CAPS)) {
        test(`${file} stays within ${cap} lines`, () => {
            const n = lines(file);
            assert.ok(n <= cap,
                `${file} is ${n} lines, over its ${cap}-line cap.\n\n`
                + 'Coordinators coordinate; domain modules decide. If this growth is a business RULE,\n'
                + 'it belongs in a module of its own where it can be tested without a DOM. If it is\n'
                + 'genuinely coordination, and the file has earned the room, raise the cap deliberately\n'
                + 'and say why in the commit.');
        });
    }

    test('every large module is IN the table — a new one is a decision, not an accident', () => {
        const untracked = coordinatorModules()
            .filter(f => !(f in CAPS))
            .filter(f => lines(f) > LARGE_THRESHOLD);
        assert.deepEqual(untracked, [],
            `these modules have crossed ${LARGE_THRESHOLD} lines and are not capped:\n  `
            + untracked.map(f => `${f} (${lines(f)})`).join('\n  ')
            + '\n\nAdd them to CAPS if that is intended — but a module becoming large should be a\n'
            + 'decision somebody makes, not something discovered later.');
    });

    test('and the caps are not quietly generous', () => {
        // GUARD THE GUARD. A cap far above the file it governs enforces nothing, and would let this
        // whole suite pass while the thing it exists to prevent happened. 200 lines of slack is well
        // beyond the next-50 rounding, so it can only mean a cap was raised and the file then shrank
        // — in which case the cap should have come down with it.
        const slack = Object.entries(CAPS)
            .map(([f, cap]) => [f, cap - lines(f)])
            .filter(([, gap]) => Number(gap) > 200)
            .map(([f, gap]) => `${f} has ${gap} lines of slack`);
        assert.deepEqual(slack, [], 'a cap has drifted above its file:\n  ' + slack.join('\n  '));
    });
});
