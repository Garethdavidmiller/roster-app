# Where each decision is made

*Not version-stamped; not a runtime asset. Checked by `test/decision-map.test.mjs`.*

**Changing how the app decides something? Find the question here first.** One row each, and the test holds every
row to the code. “Its header” is the comment at the top of that file, or by the function.

- **Change the rule in its owner, never at a caller.** A caller that needs a different answer has a new question: give it its own function.
- **"Asked by" is where to look next**, not always all of it.
- **A new decision joins when a second file starts asking it**, or when getting it wrong costs somebody money, leave or a wrong shift.

## What a day is

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| What shift has somebody on a date, before any change? | `roster-data.js` → `getBaseShift` | every page: `calendar-renderer.js`, `paycalc-roster-suggestions.js` and more | `roster-data` | `.claude/rules/roster-data.md` |
| What does a day show, with changes and Christmas leave? | `christmas-leave.js` → `dayShown`, on `resolveDayShift` (asked alone for a week being edited) | `calendar-renderer.js`, `calendar-team-view.js`, `admin-week-editor.js` | `christmas-leave`, `calendar-team-view` | `CALENDAR_DATA.md` 19 |
| Which record wins, when a day has two? | `override-utils.js` → `shouldReplaceOverride`, `winnersByDate` | `al-entitlement.js`, `al-leave-compare.js`, `admin-overrides.js`, `roster-review-states.js` | `override-utils` | its header |
| What may a Sunday not hold? | `override-utils.js` → `SUNDAY_FORBIDDEN_TYPES`, `isOverrideDisplaySuppressed` | `paycalc-roster-suggestions.js`, `al-swapped-days.js`, `christmas-leave.js`, and the seven layers in `CLAUDE.md` | `override-utils`, `admin-bulk-apply` | `CLAUDE.md` |
| Is a shift early, late or night, and what is it called? | `roster-data.js` → `getShiftKind`, `shiftBadgeParts` | `calendar-team-view.js`, `shift-words.js` | `roster-data` | `.claude/rules/roster-data.md` |
| Which days are paydays and cut-offs? | `special-days.js` → `getPaydaysAndCutoffs`, `isPayday`, `isCutoffDate` | `calendar-renderer.js`; the next row's copy, held equal | `special-days`, `payday-cutoff-parity` | `PAYCALC_REFERENCE.md` |
| Which morning does the pay reminder go? | `functions/pay-cycle.js` → `isPayCutoffDay` | `functions/documents.js` (to whom: pay-reminder.js, beside it); settings-tips.js tells staff the day | `payday-cutoff-parity` | its header |
| Which days are bank holidays? | `special-days.js` → `getBankHolidays`, `isBankHoliday` | `calendar-renderer.js`, `paycalc-periods.js` | `special-days` | `MAINTENANCE_CALENDAR.md` |
| What is an Other day, and what does it pay? | `other-day.js` → `OTHER_FLAVOURS`, `resolveOtherPay` | `shift-words.js`, `admin-week-editor.js`, `paycalc-roster-suggestions.js` | `override-utils`, `paycalc-roster-suggestions` | `OTHER_DAYS.md` Phase B |
| What time did somebody type? | `clock-input.js` → `readClockBox` | `admin-time-inputs.js`, `roster-review-table.js` | `clock-input` | its header |

## What the Calendar may show

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| May this month be drawn yet? | `calendar-data-state.js` → `decideDisplay` | `calendar-renderer.js`, `calendar-team-view.js`, `calendar-team-onwith.js` | `calendar-data-state`, `calendar-sequences` | `CALENDAR_DATA.md` 1, 2, 16, 18 |
| Is Calendar access open? | `calendar-access-state.js` → `setCalendarAccess` | `calendar-access.js`, `calendar-overrides.js` | `calendar-access-state`, `calendar-overrides` | `CALENDAR_DATA.md` 3, 4, 21 |
| Is this the reader's own calendar? | `calendar-access-core.js` → `personalActionsAllowed` | `calendar-al-lightbox.js`, `calendar-app.js` | `calendar-access-core` | `CALENDAR_DATA.md` 14 |

## Leave

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| How many days may somebody take? | `al-entitlement.js` → `entitlementFor` | `admin-al-projection.js`, `al-leave-compare.js`, `admin-notice.js` | `al-entitlement`, `christmas-leave` | `CLAUDE.md` |
| Does this day of leave cost one (a Spare week stops at four)? | `al-entitlement.js` → `consumesEntitlement` | `admin-al-projection.js`, `al-leave-compare.js`, `admin-app.js`, `calendar-period-numbers.js` | `al-entitlement` | `.claude/rules/admin.md` |
| May an absence go on 25 or 26 December? | `christmas-leave.js` → `isChristmasWorkRecord` | `admin-shift-rules.js`, `admin-bulk-bar.js`, `al-swapped-days.js` | `admin-shift-rules`, `al-swapped-days` | `DECISIONS.md` |
| Does a save pass the allowance, and are the clerks' figures known? | `admin-al-projection.js` → `projectAlOverage`, `figuresTrust` | `admin-al-week-save.js`, `admin-al.js`, `admin-saved-changes.js` | `admin-al-projection`, `admin-period-delete` | its header |
| Which days does a range of leave write, and which does it ask about? | `al-swapped-days.js` → `rangeWriteDates`, `swapDecisionDates` | `admin-overrides.js`, `admin-al-projection.js` | `al-swapped-days` | its header |
| Which year does a January day come out of? | `leave-year.js` → `leaveYearOf`, `nextLeaveYear` | `admin-al-projection.js`, `admin-overrides.js`, `al-entitlement.js` | `leave-year` | its header |
| What does the clerks' sheet write? | `al-leave-plan.js` → `planPerson`, `saveRefusal` | `operations-al-save.js` | `al-leave-plan` | its header |
| What happens to booked leave on a new line? | `al-line-move.js` → `lineMoveFor` | `operations-line-move.js` | `al-line-move`, `operations-line-move-wiring` | `NEW_LINK_START.md` |

## Saving a change

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| Did the save happen, fail, or is it unknown, and what is then said? | `write-gate.js` → `runGatedWrite`, `isUnknownOutcome`, `unconfirmedWriteLine` | every write, through `firebase-client.js`; a small button's, `small-save.js` | `claim-retry` | `AUTH_AND_SESSIONS.md` 22 |
| Has the day changed since it was shown? | `override-compare.js` → `sameOverrideRecord`, `dayChangedSince` | `admin-override-store.js`, `admin-week-plan.js`, `roster-import-save.js` | `override-utils`, `admin-week-plan` | its header |
| Have this member's saved changes been read? | `admin-override-coverage.js` → `hasAuthorityFor`, `unreadLine` | `admin-override-store.js`, `admin-range-booking.js`, `admin-week-save-flow.js` | `admin-override-coverage` | its header |
| Is a shift too long, a rest too short, a run too long? | `admin-shift-rules.js` → `checkShiftRules`, `checkDaysInARow` | `admin-week-plan.js` | `admin-shift-rules` | its header |
| Which may the master admin override? | `admin-shift-rules.js` → `canOverride` | `admin-week-plan.js`, `admin-week-save-flow.js` | `admin-week-plan` | its header |
| What does a printed roster cell mean? | `functions/roster-parse-helpers.js` → `normaliseShift`, `readPrintedCell` | `functions/roster-grid-read.js` | `roster-parse-helpers`, `roster-prompt-parity` | `.claude/rules/roster-import.md` |
| What does the import offer for a day? | `roster-review-states.js` → `computeCellStates` | `operations-roster-upload.js` | `operations-roster-upload` | `.claude/rules/roster-import.md` |

## Pay

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| What is a payslip's gross, and what comes off it? | `paycalc-calc.js` → `payslipGross`, `pricePayslip` | `paycalc-price-and-paint.js`, `paycalc-year-summary.js` | `paycalc-calc` | `PAYCALC_REFERENCE.md` |
| Which rate was this payslip paid at? | `paycalc-settings.js` → `periodRate` | `paycalc-price-and-paint.js`, `paycalc-year-summary.js`, `paycalc-hpp-rough.js` | `paycalc-grade-wiring`, `paycalc-settings` | `.claude/rules/paycalc.md` 1, 13, 17 |
| What is a year's Holiday Pay Premium? | `paycalc-hpp.js` → `hppFigureFor`, `keepYearFigure` | the premium card, January's payslip, the year | `paycalc-hpp` | `.claude/rules/paycalc.md` 4 |
| Which payslips does a pay award cover, and which one pays it? | `paycalc-backpay-accrual.js` → `awardWindow`, `paidInPeriodNum` | `paycalc-backpay.js`, `paycalc-hpp-rough.js` | `paycalc-backpay` | `PAYCALC_BACKPAY.md` |
| Is an hours figure the calendar's or the member's? | `paycalc-row-owner.js` | the fills, the save | `paycalc-row-owner` | its header |
| What is stored when two tabs have one payslip open? | `paycalc-period-merge.js` → `planPeriodSave` | `paycalc-payslip-saving.js` | `paycalc-period-merge` | its header |
| Does the calculator price this person at all? | `pay-audience.js` → `payCalculatorPrices` | `paycalc-app.js`, `settings-pay-data-card.js`, `calendar-notices.js` | `pay-audience` | its header |

## Who may do what

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| Who may open a page, and which pills are drawn? | `auth-policy.js` → `PAGE_POLICIES`, `requirePage`, `navGatesFor` | `page-start.js`, `page-session.js` and every page | `auth-policy`, `nav-gates` | `AUTH_AND_SESSIONS.md` 9, 19 |
| Is somebody signed in on this device, and for how long? | `session.js` → `getSession`, `SESSION_MS` | every page: `page-start.js`, `calendar-access.js` and more | `session` | `AUTH_AND_SESSIONS.md` 1, 2 |
| Which account is a name's? | `auth-identity.js` → `nameToEmail` | `session.js`, `firebase-client.js`; the server and the rules have copies, held equal | `session`, `surname-parity` | `AUTH_AND_SESSIONS.md` |
| Is this caller an admin, on the server? | `functions/request-helpers.js` → `requireAdmin` | `functions/auth-endpoints.js`, `functions/recovery-codes.js`, `functions/account-reads.js`, `functions/documents.js` | `auth-endpoints`, `index-endpoints` | `AUTH_AND_SESSIONS.md` 3 |
| Which leavers' logins does a sweep close? | `functions/account-lifecycle.js` → `sweepAgainstPreview` | `functions/auth-endpoints.js` | `account-lifecycle`, `auth-endpoints` | its header |

## Updates, notices and clean-ups

| Question | Decided in | Asked by | Caught by | Why |
|---|---|---|---|---|
| When may a page reload for a new version? | `sw-register.js` → `reloadWhenNotBusy`, `reloadWhileHidden` | `admin-app.js`, `operations-app.js`, `paycalc-app.js`, `calendar-app.js` | `sw-register` | `.claude/rules/pwa.md` |
| Who gets a notification? | `functions/push.js` → `sendTargetedPush`, `fanOutPush` | `functions/pay-reminder.js`, `functions/reset-request.js`, `functions/documents.js` | `push-transport` | `.claude/rules/notifications.md` |
| What does a notification say, and how long may it wait? | `functions/push-notices.js` → `buildPushPayload` | `functions/pay-reminder.js`, `functions/reset-request.js`, `functions/documents.js` | `push-notices` | `.claude/rules/notifications.md` |
| May a notice open now? | `overlay.js` → `openNoticeIfClear` | `calendar-notices.js`, `admin-notice.js`, `paycalc-notice.js` | `overlay-history`, `notice-engine` | `.claude/rules/nav-drawer.md` |
| Which clock says a record is old enough to delete? | `firebase-client.js` → `trustedNow` | `analytics-client.js`, `al-leave-save.js` (`clearBefore`) | `al-leave-save`, `analytics-client` | its header |
| Has the new CEA link started? | `newlink-config.js` → `linkStarted` | `newlink-app.js`, `newlink-render.js`, `links-selector-app.js` | `newlink-render`, `newlink-config` | `NEW_LINK_START.md` |

## Pairs that sound alike and are not

| These two | The difference |
|---|---|
| `isWorkedShift` (`roster-data.js`) and `consumesEntitlement` (`al-entitlement.js`) | Is somebody at work, against does leave that day cost one. A Spare day is not worked, and does cost one. |
| `getALEntitlement` (`al-contract.js`) and `entitlementFor` (`al-entitlement.js`) | The contract's figure, against the whole allowance: the clerks' figure and a worked Boxing Day's day in lieu. Only the second is ever shown. |
| `resolveEffectiveShift` (`override-utils.js`) and `resolveDayShift` (`christmas-leave.js`) | One record over the pattern, against that and Christmas leave on top: `dayShown` asks it for a screen. |
| `planPerson` (`al-leave-plan.js`) and `lineMoveFor` (`al-line-move.js`) | Match the clerks' sheet, against keep the same leave after the pattern changed. |
| An admin (`CONFIG.ADMIN_NAMES`) and the master admin (`CONFIG.MASTER_ADMIN`) | Every admin tool, against three things on top: saving past a rest or days limit, the Error Log notice, and never being counted. Changing either: `OPERATIONS_REFERENCE.md`. |
| A write refused and a write unknown | Refused: nothing changed, try again. Unknown: it may have landed, so look before trying again. |
