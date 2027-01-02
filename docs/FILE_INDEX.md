# File index — what every file in the repo IS, and which one a task needs

*Not version-stamped; not a runtime asset.*

**This is THE file catalogue**: it answers *which file do I open?*, and does not explain. Four parts:

1. **Which file for a task**: the way in when you know the job and not the name. Hand-written.
2. **Notes on files that work as a group**: the few entries a one-line row cannot hold.
3. **The tree**: one hand-written row per file, saying what it IS and any trap to know before opening it.
4. **Every module's exports**: GENERATED. Never edit a line of it by hand.

A row says at most about 20 words, and no history: reasoning goes in the file's own header, release history in git
(`CLAUDE.md` → "Current file structure"; `doc-parity.test.mjs` caps both).

**When you add, remove or rename a module, or change what one exports, run `npm run generate:copies` and commit what it
writes, in the same commit.** It adds a new module's row from the opening line of its header, removes a gone module's row,
and rewrites the export list. Improve a written row by hand like any other: it is never rewritten. Tests, specs, scripts,
documents and stylesheets are rowed by hand, and so is a task whose file nobody would guess.

## Which file for a task

| Task | Primary file(s) |
|------|----------------|
| Roster logic | `roster-data.js` (the cycles: `roster-cycle-data.js`; the people: `roster-member-data.js`) |
| Bank holidays, Easter, paydays and cut-offs; the years the app shows | `special-days.js` |
| The Calendar: wiring and month navigation | `calendar-app.js` |
| The Calendar's month on screen, kept across a reload | `calendar-state.js` |
| The Calendar's grid, heading and day cells; what a month shows | `calendar-renderer.js` |
| The Calendar's swipe | `calendar-swipe.js` |
| The annual-leave panel and the day panel | `calendar-al-lightbox.js` · the day kept above the sheet `calendar-day-sheet.js` |
| "Your Period in Numbers" | `calendar-period-sheet.js` · its sums `calendar-period-numbers.js` |
| The phone bottom sheets: the drag to close | `sheet-drag.js` (their shape: `.lb-sheet`, `shared-overlays.css`) |
| The first three-month read and the sync chip | `calendar-initial-fetch.js` |
| Keyboard navigation, page shortcuts, the hover tooltip | `calendar-keyboard.js` |
| The month/year jump | `calendar-month-jump.js` |
| "📍 Back to this month / week" | `calendar-renderer.js` (`isAwayFromNow`) · `calendar-month-head.js` · `calendar-team-view.js` |
| The month heading's ‹ › and name picker | `calendar-month-head.js` |
| The 🚆 Travel sheet | `travel-sheet.js` |
| The Calendar's small pieces: boundaries, swipe hint, stale-name banner, About, first grant | `calendar-month-nav.js` · `calendar-swipe-hint.js` · `calendar-member-messages.js` · `calendar-about.js` · `calendar-first-grant.js` |
| The Calendar's override cache | `calendar-overrides.js` |
| What the Calendar knows about a month, and so may show | `calendar-data-state.js` |
| The Calendar's access gate | `calendar-access.js` · its rules `calendar-access-core.js` · its cards `calendar-lock-cards.js`, `calendar-lock-slot.js` · is access held `calendar-access-state.js` |
| May the Calendar read the Huddle, Circular and Newsletter | `calendar-doc-access.js` |
| The member's own roster kept on the device | `calendar-snapshot.js` · when it is shown `calendar-own-copy.js` |
| WHEN the Calendar may draw | `calendar-redraw.js` |
| Whose calendar is shown | `calendar-member.js` |
| The month legend | `calendar-legend.js` |
| The Calendar's menu | `calendar-drawer.js` |
| A one-time notice: add, change or retire | `calendar-notice-list.js` (how: the new-notice skill; what is live: `npm run notices`) |
| The notification prompt and silent renewal | `calendar-notif-prompt.js` |
| The install strip | `install-prompt.js` |
| The Huddle viewer | `calendar-huddle-viewer.js` · its tap `calendar-doc-tap.js` · its sticky first column `huddle-table-grid.js` |
| The Circular and Newsletter viewer | `calendar-doc-viewer.js` · its tap `calendar-doc-tap.js` |
| Team Week View | `calendar-team-view.js` · its week `calendar-team-week.js` · around the grid `calendar-team-chrome.js` |
| "Who’s on with me" | `calendar-team-onwith.js` · the overlap arithmetic `team-overlap.js` |
| Override priority, member start, the display ladder, the Sunday rule | `override-utils.js` |
| The "Other" days: how they are stored and how they pay | `other-day.js` |
| Lightboxes, scroll lock, dialogs | `overlay.js` (Back: `overlay-history.js`; the page behind and the Tab trap: `overlay-focus.js`; scroll fade and ✕: `overlay-panel-scroll.js`; double taps and the backdrop: `overlay-tap.js`; card collapse: `card-collapse.js`) |
| The About panel | `about-lightbox.js` |
| The `?` Tips panel | `tips-lightbox.js` (each page's words: its `*-tips.js`; Pay's: `paycalc-help.js`) |
| The Glossary | `glossary.js` |
| Service worker: caching / registration and updates | `service-worker.js` / `sw-register.js` |
| The session: local, and re-established on load | `session.js` |
| Firebase init and the Firestore helpers | `firebase-client.js` |
| Admin: wiring, sign-in | `admin-app.js` + `admin.html` |
| Change a Shift | `admin-week-editor.js` (the grid) · `admin-bulk-bar.js` · `admin-shift-types.js` (`PILL_TYPES`) · `admin-day-change.js` (before → after) |
| One press of Save on Change a Shift | `admin-week-save-flow.js` (the order) · `admin-week-collect.js` (what is asked) · `admin-week-plan.js` (what it comes to, the preview's answer too) · `admin-overrides.js` (the write) |
| A save or delete must not overwrite a colleague's newer edit | `admin-override-store.js` (`commitIfUnchanged`) · `override-compare.js` · `admin-week-row-state.js` · `admin-own-write.js` · the roster import's: `roster-import-save.js` |
| Booking annual leave / absence | `admin-al.js` / `admin-sick.js`, over `admin-range-booking.js` · the dates `admin-rangepicker.js` · the AL banner `admin-al-banner.js` |
| Which leave days count (a Spare week's four days too), and what is left | `al-entitlement.js` (the whole allowance: `entitlementFor`; the Spare week: `pastSpareWeekCap`) · the clerks' figures `al-allowance-state.js` |
| Christmas leave and the Boxing Day lieu day | `christmas-leave.js` |
| WHICH YEAR'S ALLOWANCE a leave day spends | `leave-year.js` · Admin's panel `admin-leave-year.js`, its save `admin-leave-year-save.js` |
| WHICH YEAR the Admin AL figures describe | `admin-al-year.js` |
| Admin's recorded-dates list | `admin-booked-periods.js` |
| Settings | `settings-app.js` + `settings.html` (Work Email: `settings-email-card.js`; Password: `settings-password-card.js`; Install: `settings-install-card.js`; Pay Calculator Data: `settings-pay-data-card.js`; what a state means: `settings-status.js`) |
| The Notifications card | `notif-card.js` · its words `notif-card-core.js` |
| Push: subscribe, unsubscribe, VAPID key | `notif.js` |
| The drawer's initials badge | `nav-panel-markup.js` (`avatarInitials`, `avatarHue`: `roster-data.js`) |
| Operations: wiring | `operations-app.js` + `operations.html` |
| Account status and reset requests | `operations-accounts.js` · `operations-email-form.js` |
| Staff Login Accounts | `operations-account-setup.js` |
| Uploading a Huddle / a Circular or Newsletter | `huddle.js` / `operations-doc-uploads.js`, both over `doc-upload.js` |
| The Error Log | capture `error-reporter.js` · rules `client-errors.js` · card `operations-errors.js` · the master admin's notification `functions/error-log-notify.js`, `functions/error-log-notice.js` |
| Usage and App Speed | `usage-reporter.js`, `usage-stats.js`, `operations-usage.js` · `perf-reporter.js`, `perf-stats.js`, `operations-speed.js` · `firestore.rules` (`analytics`) |
| Document links: stop every old copy working | `operations-doc-links.js` · `functions/documents.js` (`rotateDocumentLinks`) · `functions/doc-link-rotation.js` |
| The Annual Leave sheet card | `operations-al-sheet.js` (check) · `operations-al-save.js` (Save) · `al-leave-file.js` (the file) · `al-leave-compare.js` · `al-leave-plan.js` · `al-leave-log.js` · `al-leave-save.js` · `al-leave-words.js` · the file is made by `scripts/make-leave-file.mjs` · decisions: `docs/DECISIONS.md` → The annual leave uploader |
| Booked leave when somebody moves to a new line | `operations-line-move.js` · `al-line-move.js` · `al-line-move-save.js` · `al-line-move-words.js` |
| The weekly roster upload: card and review | `operations-roster-upload.js` · `roster-review-table.js` · `roster-review-states.js` · `roster-import-save.js` |
| Reading the roster PDF | `functions/index.js` (`parseRosterPDF`) · `functions/roster-grid-read.js` (its own cells) · `functions/roster-prompt.js` (the AI) · `functions/roster-parse-helpers.js` |
| The Links Selector | `links-selector-app.js` + `links-selector.html` · rules `links-selector-core.js` · drawing `links-selector-render.js` · who may open it: `PAGE_POLICIES.selector` in `auth-policy.js` |
| New CEA Link | `newlink-app.js` + `newlink.html` · settings `newlink-config.js` · the designs `newlink-proposals.js` |
| The Pay Calculator: wiring · autosave | `paycalc-app.js` + `paycalc.html` · `paycalc-payslip-saving.js` |
| Pricing and painting a payslip | `paycalc-price-and-paint.js` |
| Pay maths: tax, NI, gross, student loan | `paycalc-calc.js` |
| Pay periods, the period select · the Year to Date source | `paycalc-periods.js` · `paycalc-ytd-source.js` |
| The rate, the grade, the pension, Pay settings | `paycalc-settings.js` · `paycalc-grade-setting.js` · `paycalc-grade.js` · `paycalc-pension-setting.js` |
| What each Pay control re-runs | `paycalc-hours-inputs.js` · `paycalc-settings-inputs.js` · `paycalc-card-inputs.js` |
| Fill from calendar | `paycalc-roster-hint.js` · the Hours rows `paycalc-hours-rows.js` · its own rows `paycalc-roster-rows.js` · the engine `paycalc-roster-suggestions.js` |
| Holiday Pay Premium | the figure `paycalc-hpp.js` · arithmetic `paycalc-hpp-reads.js` · from Year to Date pay `paycalc-hpp-rough.js` · what the card says `paycalc-hpp-view.js` · painted by `paycalc-hpp-card.js`, `paycalc-hpp-confirm.js` |
| Back pay | `paycalc-backpay.js` · drawn by `paycalc-backpay-draw.js` · the accrual `paycalc-backpay-accrual.js` · the payslip's figure `paycalc-backpay-ledger.js` |
| Check Your Payslip | rules `paycalc-check.js` · words `paycalc-check-html.js`, `paycalc-check-parts.js` · on the page `paycalc-check-card.js` · what it remembers `paycalc-check-owed.js`, its words `paycalc-check-owed-html.js`, the stored payslips `paycalc-check-saved.js` · another grade's rate `paycalc-check-rate.js` · which student loan `paycalc-check-loan.js` |
| The payslip header: Prev / Next, tax-year tabs, print line | `paycalc-payslip-header.js` |
| The result card's HTML / pay formatters | `paycalc-breakdown.js` / `paycalc-format.js` |
| Pay's storage keys and migrations / every write | `paycalc-migrations.js` / `paycalc-store.js` |
| Pay's About, `?` wiring, decimal converter | `paycalc-lightboxes.js` |
| The menu drawer | `nav-panel.js` · what it lists `nav-destinations.js` · its HTML `nav-panel-markup.js` · its lightboxes `nav-drawer-lightboxes.js` · document rows `nav-latest-doc.js` · the bell `nav-bell.js` · the Reference fold `nav-guide-fold.js` |
| The menu's search: what it finds / how it matches / how it looks | `nav-places.js` (a new card is one entry) / `nav-search-match.js`, and `guide-search.js` for the guides / `nav-search.js` |
| Whether the ☰ menu offers the Newsletter | `newsletter-recency.js` |
| Who may read and write what | `firestore.rules` · `storage.rules` |
| Shared CSS | `shared.css` and its parts |
| localStorage: wrappers / cross-file keys | `ls.js` / `storage-keys.js` |
| Cloud Functions: what is deployed | `functions/index.js` |
| Cloud Functions: documents and the Huddle | `functions/documents.js` · `functions/huddle-ingest.js` · `functions/huddle-retention.js` |
| Cloud Functions: accounts and resets | `functions/auth-endpoints.js` · `functions/account-lifecycle.js` · `functions/account-rules.js` · `functions/recovery-codes.js` · `functions/member-account.js` · `functions/recovery-code-rules.js` · `functions/reset-request.js` · `functions/reset-request-rules.js` |
| Cloud Functions: push | `functions/push.js` · `functions/push-guards.js` · `functions/push-notices.js` (every payload) · `functions/pay-reminder.js` |
| The Functions' region / their address in the browser | `functions/region.js` / `function-url.js` |
| A guide page | its `.html` and `.css` · shared chrome `guide-shell.css` · FIP's script `fip-guide.js` |
| Every guide's PDF button / back arrow / section bar | `guide-print.js` / `guide-back.js` / `guide-chips.js` |
| An old address, sent on with its `#fragment` and `?query` | `firebase.json`’s 301s · `RETIRED_REDIRECTS` in `scripts/app-pages.mjs` |
| HTML sanitising for the Huddle | `purify.es.mjs` |

## Notes on files that work as a group

Each is capped by `doc-parity.test.mjs`: what the group is and where its rules live, never its history.

### The reset-request queue
The pieces a locked-out member's "ask the admin" request passes through. The design: AUTH_AND_SESSIONS.md → "The reset-request queue".
- `login-overlay.js`: the request button; `CONFIG.PASSWORD_RESET_REQUESTS` is its kill switch.
- `account-calls.js`: `requestPasswordReset`, with no auth token, because its caller cannot sign in.
- `functions/reset-request.js`: the public endpoint. It resets nothing, and pushes to the admin's devices only.
- `operations-accounts.js`: the card (its `#reset-requests` deep link: `operations-app.js`), over `getResetRequests` and `clearResetRequest` in `firebase-client.js`.

### `firestore.rules`
The authority on access; what the fields mean is `docs/DATA_MODEL.md`. Its header says how the file is swept, and when. A field a client starts writing ships rules-first (CLAUDE.md → Workflows). Verify with `npm run test:rules` and `firestore-contract-parity.test.mjs`.

### `storage.rules`
The three document folders: admin only, PDF or Word, at most 20 MB, which `MAX_FILE_BYTES` in `functions/index.js` must match. Every other path is denied. Staff never open a file through these rules: the short-lived and the stored url both bypass them. Verify with `npm run test:rules`.

### Each app page's stylesheet
Linked after `shared.css`. A change to one page goes in its own sheet; anything two pages share goes in `shared.css`. **The Links Selector also loads `index.css`**, so a change to the Calendar's grid reaches it too. A sheet served as several files is one cascade in link order (`STYLESHEET_PARTS`, `scripts/app-pages.mjs`), and each part's opening line says what it holds.

### `shared.css`
Every app page's tokens and shared components, in seven files. **The guides load none of it.** Tokens, surfaces and control recipes: `.claude/rules/css-tokens.md`.

### The guides' stylesheets
`guide-shell.css` first on all five guides (chrome, palette, `@font-face`), then `guide-doc.css` on the two document guides (`staff-guide.html`, `paycalc-guide.html`: check both in print preview), then each page's own. The rules: `.claude/rules/guide-pages.md`.

## The tree

A module's own suite is `test/<module>.test.mjs`; `git grep -l <module> test e2e` finds the others. **Read a file's header before editing it: the reasoning is there.** Run a unit suite that mocks a module with `--experimental-test-module-mocks`, as `npm run test:unit` does. A `*-boot.js` is a two-line bootstrap, because the CSP blocks inline module scripts.

```
roster-app/
├── index.html ← the Calendar, the main page
├── admin.html ← staff self-service: shift changes, leave, absence, saved changes
├── operations.html ← the admin-only Operations page: uploads, accounts, reports, leave checks
├── settings.html ← Settings: account, device and data cards
├── paycalc.html ← the Pay Calculator
├── calendar-app.js ← coordinator for index.html
├── calendar-state.js ← which month the Calendar shows, and when it moves by itself
├── calendar-swipe.js ← the month swipe (Pointer Events)
├── calendar-swipe-hint.js ← the one-time swipe hint on touch screens
├── calendar-al-lightbox.js ← the annual-leave panel and the day-detail panel
├── calendar-period-sheet.js ← "Your Period in Numbers": hours and days of each kind on a payslip's dates
├── calendar-period-numbers.js ← the sums and words behind it, pure
├── calendar-day-sheet.js ← the tapped day kept above the phone day sheet, and the sheet's tint
├── calendar-initial-fetch.js ← the first three-month override read and the sync chip
├── calendar-keyboard.js ← keyboard navigation, page shortcuts, the hover tooltip
├── travel-sheet.js ← the 🚆 Travel sheet, on every page with the drawer
├── calendar-month-jump.js ← the month/year picker opened from the month heading
├── calendar-month-head.js ← the heading's live ‹ › and name picker, copies in waiting panels; the Links Selector's too
├── calendar-month-nav.js ← where Prev/Next stop, today's pulse, the date Admin opens on
├── calendar-access.js ← the Calendar's ACCESS GATE; only a named member is granted. **Read its header first**
├── calendar-lock-slot.js ← the ONE place a card can stand in for the grid
├── calendar-lock-cards.js ← those cards (sign-in, come back, no connection): it draws, calendar-access.js decides
├── calendar-access-core.js ← the gate's pure rules. **No client file shapes, sends or compares a PIN**
├── calendar-snapshot.js ← the member's OWN roster stored on the device; deleted on any refusal
├── calendar-own-copy.js ← when that stored copy is shown and what it keeps
├── calendar-data-state.js ← what the Calendar KNOWS about a month, and so what it may SHOW
├── calendar-legend.js ← which keys the month legend shows, or none
├── calendar-overrides.js ← the override cache: reads, access gate, write ordering
├── calendar-notice-list.js ← the Calendar's one-time notices, one row each: a new one goes here. Data only
├── calendar-notices.js ← that queue: when each may open, and for whom
├── notice-card.js ← what a notice's row may say, and the one card it becomes
├── notice-engine.js ← when any notice is due and what answers it
├── install-notice.js ← the words of "Put the roster on your home screen"
├── calendar-member.js ← whose calendar is shown: selection, picker, stale names
├── calendar-member-messages.js ← the stale-name banner and the "Choose your name" prompt
├── calendar-renderer.js ← the month's heading, cells and grid, and what a month shows (`monthOnScreen`)
├── shift-words.js ← the words for a day, one ladder for every surface
├── calendar-huddle-viewer.js ← the Huddle viewer (`#huddle`)
├── huddle-table-grid.js ← which Huddle cells are really in column 1
├── calendar-doc-viewer.js ← the Circular and Newsletter viewer (`#circular`, `#newsletter`)
├── calendar-doc-tap.js ← one tap on any document: held, carried, given up
├── doc-viewer-common.js ← what those two viewers share
├── nav-panel.js ← the drawer's coordinator: open and close, history, clicks, sign-out
├── nav-panel-markup.js ← the drawer's HTML
├── nav-places.js ← where the menu's search can take you, as data: each card, its page and the everyday words for it
├── nav-drawer-lightboxes.js ← the drawer's info panel and App Notices. **Never createLightbox**
├── nav-latest-doc.js ← the drawer's document rows: open the latest issue in one tap
├── nav-bell.js ← the drawer footer's notification bell
├── nav-guide-fold.js ← the drawer's Reference fold, and the search's lazy load
├── nav-rail.js ← the drawer as a RAIL beside a wide page
├── nav-destinations.js ← the drawer's destinations and pill gates, as data
├── nav-search-match.js ← what a typed word leads to: the menu search's pure rules
├── nav-search.js ← the menu's search, drawn: a screen, a guide, or the answer itself
├── admin-day-change.js ← each staged day's before → after, beside Save and in the receipt
├── doc-dates.js ← the ☰ menu's date beside each document
├── newsletter-recency.js ← whether the ☰ menu offers the Newsletter (issue under six weeks old)
├── notice-archive.js ← the App Notices archive's rules
├── notice-photo-viewer.js ← a notice's photo, whole, on a tap
├── guide-search.js ← the guides' half of the menu's search, and the one tokeniser
├── guide-index.js ← GENERATED search index: `npm run generate:copies` with any guide-content change
├── install-prompt.js ← the "add to home screen" strip, and `installRoute`
├── old-address.js ← who arrived through the closed Pages address
├── calendar-notif-prompt.js ← the one-off notification prompt and silent subscription renewal
├── calendar-doc-access.js ← may this Calendar read the Huddle, Circular and Newsletter
├── calendar-access-state.js ← whether Calendar access is HELD now: one copy, one writer
├── calendar-about.js ← the Calendar's About panel and Team View's `?`
├── calendar-redraw.js ← WHEN the Calendar may draw, and what its next draw owes
├── calendar-drawer.js ← the Calendar's menu, rebuilt after an in-place sign-in
├── notif.js ← Web Push state, subscribe and unsubscribe; the client's VAPID key
├── display-mode.js ← is this an installed app; is it iOS
├── select-sheet.js ← the app's OWN dropdown; the native `<select>` stays as the value holder
├── overlay.js ← the overlay layer's front door: `createLightbox`, scroll lock, dialogs. Import overlay-history, -focus, -panel-scroll, -tap and card-collapse from here
├── overlay-history.js ← the Android Back stack and `followLinkOutOf`
├── overlay-focus.js ← what can be reached while a dialog is open: the page behind it `inert`, the Tab trap, the focus guard
├── overlay-panel-scroll.js ← a scrolling panel's "more below" fade and pinned ✕
├── overlay-fade.js ← an overlay's fade out, the one copy
├── overlay-tap.js ← which taps close a lightbox (`closeOnBackdropTap`), and which were never aimed at it
├── sheet-drag.js ← the phone bottom sheets' handle drag
├── drawer-drag.js ← the drawer's swipe to close
├── card-collapse.js ← a card's collapsible header, and the deep link that opens it
├── date-picker.js ← the app's date picker. **Its CSS is in the shared.css files**
├── date-format.js ← the app's ONE date vocabulary, and the ISO day
├── about-lightbox.js ← the About panel, and `wireHeaderLogo`
├── role-card.js ← the "not for you" card a page draws at run time
├── tips-lightbox.js ← the shared `?` Tips panel; each page keeps its words
├── tips-render.js ← what a `?` panel is made of, as HTML: a section is one white card, a tip one row of it.
├── glossary.js ← the Glossary's roster words, and which `?` panels link to them
├── login-overlay.js ← the shared in-place sign-in, modal or inline
├── login-core.js ← the sign-in card's DOM-free rules
├── login-code.js ← signing in with a ONE-TIME CODE on the sign-in card, and the new password with it (`redeemRecoveryCode`; AUTH_AND_SESSIONS.md 27).
├── login-markup.js ← the sign-in card's markup alone
├── password-force.js ← the MANDATORY "set your own password" overlay. **It FAILS OPEN**
├── session.js ← the local session and re-establishing the Firebase one
├── silent-sign-in.js ← the rules of the sign-in nobody typed
├── auth-state-core.js ← the pure identity state machine
├── auth-state.js ← the store over it; session.js alone feeds it
├── auth-policy.js ← which pages an identity may open. CLIENT UX only: the server rules are the boundary
├── sw-register.js ← service-worker registration and update lifecycle
├── splash-watchdog.js ← CLASSIC recovery script for every app page, for when its modules fail
├── error-reporter.js ← uncaught errors → `clientErrors`. **Never call it bare**
├── last-error.js ← the last error caught, for the bug-report email
├── fetch-timeout.js ← the time bound on every Cloud Function call. **Never say a timed-out WRITE failed: it may have landed**
├── usage-reporter.js ← the anonymous usage recorder
├── usage-stats.js ← the Usage card's maths
├── perf-reporter.js ← the anonymous latency recorder
├── perf-stats.js ← the App Speed card's maths
├── calendar-team-view.js ← Team Week View, on the shared month fetch
├── calendar-team-week.js ← which week it opens on, its dates and label
├── calendar-team-chrome.js ← what changes around the grid as Team View opens or closes
├── calendar-team-onwith.js ← Team View's "On with" card
├── team-overlap.js ← which shifts overlap, and for how long
├── calendar-tips.js ← Team Week View's `?` words
├── calendar-first-grant.js ← the first grant's member-only steps, and the promise notices wait on
├── al-contract.js ← a member's CONTRACT allowance. **Read it only through `entitlementFor`**
├── al-allowance-figures.js ← the clerks' stored allowances (`alAllowances`) this page has read
├── al-allowance-read.js ← reads them in, never holding a surface up
├── al-allowance-state.js ← how fresh they are (loaded, checking, stale, unchecked), and the line for each
├── al-entitlement.js ← which leave days count and where that leaves a member: the ONE answer
├── al-leave-file.js ← THE LEAVE FILE's format and seal
├── al-leave-compare.js ← the leave sheet beside the app, day by day; writes nothing
├── al-leave-plan.js ← what one Save of the Annual Leave sheet writes
├── al-leave-log.js ← that Save's upload log, and what Undo takes back
├── al-leave-save.js ← that Save, log and Undo against Firestore
├── al-leave-words.js ← every sentence the Annual Leave sheet card says
├── al-line-move.js ← what moving to a new line does to booked leave
├── al-line-move-save.js ← one person's booked leave put right, with its Undo
├── al-line-move-words.js ← that card's sentences, and the clerks' list
├── christmas-leave.js ← 25/26 December leave and the lieu day, derived; every surface draws a day through `dayShown`
├── leave-year.js ← WHICH YEAR'S ALLOWANCE a day of leave spends
├── admin-leave-year.js ← the Admin "Which year's allowance" panel; decides nothing
├── admin-leave-year-save.js ← that panel's save
├── admin-al-year.js ← WHICH YEAR the Admin AL figures describe
├── admin-al-banner.js ← the AL card's allowance banner and chip
├── admin-al-projection.js ← WHAT AN AL BOOKING WILL DO: one answer for preview, warning and write
├── admin-week-row-state.js ← how a week-grid row looks in each state, and its staged draft
├── admin-day-pills.js ← which changes one day takes, refused at its pills (Sunday layer 1)
├── admin-own-write.js ← what the page's own write does to the week on screen
├── admin-bulk-apply.js ← what the bulk Apply is waiting for
├── admin-bulk-bar.js ← the week card's bulk bar (Sunday layer 2)
├── admin-time-inputs.js ← the week grid's time boxes. Its re-entry guard is load-bearing on iOS
├── admin-week-collect.js ← what one press of the week grid's Save asks to write (Sunday layer 6)
├── admin-week-plan.js    ← what one press of Save would do, decided once: read by Save and by the preview beside it
├── admin-week-save-flow.js ← that press, in order: collect, refuse, wait, plan, commit
├── admin-al-week-save.js ← what a week-grid save or delete does about annual leave
├── al-swapped-days.js ← which rest days a leave booking must settle
├── admin-al-spare-note.js ← the AL preview's one sentence about Spare days
├── admin-period-dates.js ← what a run of booked dates is, and how it reads
├── admin-booked-periods.js ← the recorded-dates list, by year
├── admin-period-delete.js ← what one recorded period's ✕ does, in order
├── admin-confirm-bar.js ← the bar that asks: over the allowance, or past a shift rule
├── two-tap.js ← the two-tap destructive control
├── feedback-line.js ← a feedback line's one fade
├── print-guard.js ← can `window.print()` work here; print through `printOrExplain`
├── print-notice.js ← Ctrl+P on a page that prints a note
├── clock-input.js ← the rules of a TEXT clock box
├── override-utils.js ← override priority, Sunday rule, `resolveEffectiveShift`; re-exports other-day.js
├── other-day.js ← the Other-day value grammar, and how one pays
├── admin-app.js ← coordinator for admin.html
├── admin-tips.js ← Admin's `?` words
├── admin-boot.js ← bootstrap for admin.html
├── operations-app.js ← coordinator for operations.html
├── operations-accounts.js ← the Account status and reset-request cards
├── operations-email-form.js ← the small form that sets a colleague's work email
├── operations-account-row.js ← ONE Account status row, and the ledger behind it
├── operations-reports.js ← what the reporting cards share; not a re-export barrel
├── operations-errors.js ← the Error Log card
├── operations-usage.js ← the Usage card
├── operations-speed.js ← the App Speed card
├── operations-attention.js ← the "Needs attention" strip; it runs no reads
├── operations-reset.js ← what a Reset asks, and every sentence about its answer
├── operations-doc-links.js ← the Document links card
├── operations-al-sheet.js ← the Annual Leave sheet card: the check
├── operations-al-save.js ← that card's Save, receipt and Undo
├── operations-line-move.js ← the "Booked leave on a new line" card
├── operations-doc-uploads.js ← the Circular and Newsletter upload cards' configuration
├── operations-status-chips.js ← each folded section's state on its row
├── operations-tips.js ← Operations' `?` words
├── operations-boot.js ← bootstrap for operations.html
├── settings-status.js ← what each Settings card's state MEANS, and which open
├── settings-app.js ← coordinator for settings.html
├── settings-tips.js ← Settings' `?` words
├── settings-password-card.js ← the Password card
├── settings-pay-data-card.js ← the Pay Calculator Data card: who is shown it, and what this device holds
├── settings-install-card.js ← the Install card, and the hold on the browser's install offer
├── settings-boot.js ← bootstrap for settings.html
├── settings-email-card.js ← the Work Email card
├── windows-emoji.js ← the app's own emoji on a Windows computer
├── huddle.js ← the Huddle's manual upload card, with its DOCX→HTML
├── notif-card.js ← the Notifications card's wiring
├── notif-card-core.js ← what that card says in each state
├── doc-upload.js ← the shared document upload card
├── operations-account-setup.js ← the Staff Login Accounts card
├── admin-al.js ← the Annual Leave Booking card, over admin-range-booking.js
├── admin-sick.js ← the Record Absence card, over admin-range-booking.js
├── admin-range-booking.js ← the shared skeleton of those two cards
├── admin-save-receipt.js ← what a save actually DID, day by day
├── slow-save.js ← the line shown while a save waits for signal
├── typed-since.js ← has the box been retyped while its write was out
├── admin-shift-types.js ← the shift-type table. **`PILL_TYPES` is the ONE list of pills and their order**
├── admin-week-editor.js ← the seven-day grid and everything staged but not saved
├── admin-saved-changes.js ← the Saved Changes list and its deletes
├── admin-saved-changes-render.js ← that list's words and markup
├── admin-override-store.js ← the Admin override cache and its reads
├── override-id.js ← the ONE document id a manual override is written to
├── override-compare.js ← is the server's day still the one the page showed
├── admin-override-coverage.js ← what the Admin cache KNOWS: authority comes from what was REQUESTED
├── admin-shift-rules.js ← shift-length, rest and day rules; decides, never paints
├── admin-overrides.js ← Change a Shift's save paths
├── admin-week-head.js ← the week heading's run-time decisions
├── admin-notice.js ← Admin's one notice (2027 leave)
├── admin-week-swipe.js ← the week-grid swipe; not shared with calendar-swipe.js
├── admin-rangepicker.js ← the inline date-range calendar
├── admin-deep-link.js ← where a hash on admin.html LANDS
├── admin-discard-question.js ← Admin's "Discard your unsaved changes?", asked before a move WITHIN the page: another week, member or date.
├── admin-feedback.js ← Change a Shift's feedback line and toast
├── admin-undo.js ← UNDO: put back what this page's LAST save or delete changed.
├── roster-alignment.js ← is a roster read trustworthy, or a day out
├── roster-cell-rules.js ← what a parsed roster cell MEANS as an override
├── roster-entry-control.js ← answering an unreadable roster cell in place
├── roster-review-states.js ← each review cell's state and tick, and what a Save writes
├── roster-review-table.js ← the review on the page: drawn, pressed, and what Save says
├── roster-review-rows.js ← one review row's markup
├── operations-roster-upload.js ← the Weekly Roster card's coordinator
├── operations-code.js ← what "Give a code" asks, every sentence about its answer, and the pop-up that shows the code.
├── roster-import-save.js ← what one roster Save writes, and its check before deleting
├── paycalc-app.js ← coordinator for paycalc.html
├── paycalc-boot.js ← bootstrap for paycalc.html
├── paycalc-sticky-total.js ← the take-home bar; every guard fixes a reported iOS behaviour
├── paycalc-role-card.js ← what is said to somebody it will not price (who: pay-audience.js)
├── paycalc-result-headline.js ← which figure is the headline, and its name
├── paycalc-ytd-card.js ← the Year to Date card
├── paycalc-ytd-payoff.js ← what the Year to Date figures changed, in words
├── paycalc-ytd-in-place.js ← Taxable Pay typed in the premium card, into an EMPTY pair only
├── paycalc-ytd-source.js ← which payslip a Year to Date pair came from
├── paycalc-disclosures.js ← the page's button-and-panel disclosures
├── paycalc-payslip-header.js ← how the payslip on screen is named, and Prev / Next
├── paycalc-payslip-saving.js ← the payslip on screen: loaded, saved, cleared
├── paycalc-clear-confirm.js ← the two-tap "Clear all entries"
├── paycalc-calendar-figures.js ← the calendar's figures not saved yet, and the Fill receipt
├── paycalc-save-line.js ← the "not saved" line and its Retry
├── paycalc-unread.js ← what the page says and locks when pay data could not be read
├── paycalc-store.js ← THE WRITE GATE: every pay-data write, refused while anything is unread
├── paycalc-money-banner.js ← the back-pay and premium banners and their ticks
├── paycalc-notice.js ← the Pay page's one notice
├── paycalc-lightboxes.js ← the page's lightboxes and About
├── paycalc-lumps-coming.js ← the "Coming up" rows
├── paycalc-welcome.js ← the first-visit list of settings, and its save
├── paycalc-periods.js ← period arithmetic, the period select
├── paycalc-settings.js ← each payslip's rate, the saved settings
├── paycalc-grade-setting.js ← the grade setting on this device
├── paycalc-grade.js ← which grade each of a payslip's days was worked under
├── paycalc-roster-hint.js ← the roster-assist bar and its fills
├── paycalc-hpp.js ← the Holiday Pay Premium: one figure per tax year, ONE writer
├── paycalc-hpp-reads.js ← its arithmetic and reads; writes nothing
├── paycalc-hpp-rough.js ← the Holiday Pay Premium worked ROUGHLY from a year's Year to Date pay, and which source is used when nobody has chosen
├── paycalc-hpp-schedule.js ← which payslip carries which year's premium
├── paycalc-hpp-confirm.js ← the premium card's payslip figure beside the estimate
├── paycalc-hpp-card.js ← paints the premium card
├── paycalc-hpp-view.js ← THE ONE PLACE that decides what the premium card says
├── paycalc-fill-year.js ← "Fill this tax year from your calendar", and its safety rules
├── paycalc-year-card.js ← the "This tax year so far" block
├── paycalc-year-summary.js ← that block's figures
├── paycalc-backpay.js ← the back-pay card
├── paycalc-backpay-accrual.js ← what a pay award owes: the ONE accrual
├── paycalc-backpay-ledger.js ← the back-pay card's payslip figure beside the estimate
├── paycalc-backpay-state.js ← which figure sits in which back-pay box
├── paycalc-backpay-draw.js ← the back-pay card, drawn
├── paycalc-pension.js ← WHEN a member was in the pension scheme; an empty timeline means contributing
├── paycalc-pension-setting.js ← the pension setting on this device, and its controls
├── paycalc-format.js ← pay formatters and time-input helpers
├── paycalc-breakdown.js ← the result card's HTML
├── paycalc-form-data.js ← the form ↔ saved-data ROUND TRIP
├── paycalc-period-merge.js ← what a save may write when another tab saved too
├── paycalc-inputs.js ← what a box's text comes to; the money boxes
├── paycalc-inventory.js ← what a stored pay key IS
├── paycalc-transfer.js ← the BACKUP FORMAT; `validateBackup` is the TRUST BOUNDARY
├── paycalc-transfer-card.js ← the "Move Your Pay Data" card. Restore REPLACES, never merges
├── paycalc-restore-note.js ← what a restore leaves for the next page: its receipt, and the undo
├── paycalc-calc.js ← the pay maths: tax, NI, loans, gross, grades, tax years
├── paycalc-price-and-paint.js ← the ONE price-and-paint pass (`createCalculate`)
├── paycalc-card-inputs.js ← what each back-pay and premium control re-runs
├── paycalc-check-card.js ← "Check Your Payslip" on the page: its taps and drawing
├── paycalc-check-html.js ← "Check Your Payslip": its words and markup
├── paycalc-check-names.js ← "Check Your Payslip", the two payslips staff can download: what each calls a line, where it prints it, and what the line is.
├── paycalc-check-owed-html.js ← "Check Your Payslip", the words for what an EARLIER payslip got wrong, from the question to its own end
├── paycalc-check-owed.js ← "Check Your Payslip", what it REMEMBERS: hours an earlier payslip was said to be short of, asked about on the next one
├── paycalc-check-parts.js ← "Check Your Payslip", the pieces its two files of words share: a button, a box, a question's tile, an hours line put to the payroll
├── paycalc-check-saved.js ← "Check Your Payslip", the STORED payslips' checks: what is still owed, what was put right, and the last one to check
├── paycalc-check-rate.js ← "Check Your Payslip", a payslip PAID AT ANOTHER GRADE'S RATE: the rule that knows it, and its words.
├── paycalc-check-loan.js ← "Check Your Payslip", the STUDENT LOAN: which plan the payslip took, and its words.
├── paycalc-check.js ← "Check Your Payslip": its rules
├── paycalc-hours-inputs.js ← what listens to the Hours card's boxes
├── paycalc-settings-inputs.js ← what changing a Settings box re-runs
├── paycalc-help.js ← the Pay Calculator's `?` words
├── paycalc-migrations.js ← the pay storage keys, migrations, saved-period decoder (a corrupt period is surfaced, never dropped)
├── paycalc-roster-suggestions.js ← the roster pre-fill engine
├── paycalc-roster-rows.js ← the "From your calendar" rows and days, drawn
├── paycalc-hours-rows.js ← the Hours rows: what each holds, and whose. NOTHING ELSE touches their boxes
├── app-version.js ← the release number, alone: `npm run bump next` writes it here and in service-worker.js
├── roster-data.js ← `CONFIG` and base shifts; every page imports it
├── special-days.js ← the days the app marks (bank holidays, Easter, paydays, cut-offs) and their badges; the years it shows
├── html-utils.js ← `escapeHtml`
├── number-utils.js ← reading a typed number
├── email-utils.js ← what a work email may be
├── roster-cycle-data.js ← the roster cycles, imported by roster-data.js only
├── roster-member-data.js ← the roster's PEOPLE (`teamMembers`). **World-readable**
├── pay-audience.js ← WHO the Pay Calculator is for, and who gets the pay reminder
├── roster-roles.js ← a member's GRADE ON A DAY
├── firebase-client.js ← Firebase init, `db` and the Firestore helpers
├── auth-identity.js ← name → account email and password. **functions/ keeps a second copy**
├── storage-utils.js ← Storage helpers, with the download-URL allowlist (a security control)
├── document-url.js ← asks for a SHORT-LIVED document URL; null means "use the stored one"
├── function-url.js ← the ONE address of the Cloud Functions
├── client-errors.js ← the error log's rules. **A filter too broad swallows real errors**
├── claim-retry.js ← one retry after `permission-denied`, and what a failed write SAYS
├── write-gate.js ← a write of unknown outcome stops the next
├── warm-connections.js ← opens sign-in's connections while the member types
├── own-writes.js ← the wait for this device's own queued writes
├── page-session.js ← how a page LEAVES a session, or loses one
├── page-shell.js ← what every app page shares around its content
├── unsaved-work.js ← what leaving the page would LOSE; each card reports its own
├── page-start.js ← the ONE start-up for every sign-in page (`startPage`)
├── print-masthead.js ← the heading on every app printout
├── unsaved-draft.js ← unsaved work kept, offered on the next load, never applied silently
├── ls.js ← iOS-safe localStorage wrappers
├── storage-keys.js ← the CROSS-FILE storage keys
├── status-text.js ← the glyph on a status message, and who hears it
├── upload-commit.js ← what an AMBIGUOUS commit means after a document upload
├── documents-client.js ← the document collections and their upload sequence
├── own-password.js ← re-authenticating with, and changing, one's OWN password
├── account-calls.js ← the browser's side of the account endpoints: codes, resets, the audit
├── analytics-client.js ← Firestore I/O for the error log and counters
├── doc-retention.js ← the six-month document sweep: the browser's only destructive act on shared data
├── index.css / admin.css / paycalc.css / operations.css / settings.css ← each page's stylesheet; its header names its parts
├── index-layouts.css / index-team.css / index-print.css / index-panels.css / index-viewers.css / index-loading.css ← the rest of index.css, in link order
├── admin-bulk.css / admin-grid.css / admin-saved.css / admin-leave.css / admin-layouts.css / admin-staged.css ← the rest of admin.css, in link order
├── operations-roster.css / operations-review.css / operations-accounts.css / operations-leave.css / operations-reports.css ← the rest of operations.css, in link order
├── paycalc-result.css / paycalc-cards.css / paycalc-hours.css / paycalc-layouts.css / paycalc-panels.css / paycalc-fields.css / paycalc-paper.css ← the rest of paycalc.css, in link order
├── overflow-hint.js ← a "swipe the table" line, only while its table scrolls
├── newlink.html ← New CEA Link: the guide to the link from January 2027, its pack and the record. Signed-in only
├── newlink.css ← its stylesheet
├── newlink-app.js ← its coordinator; decides nothing
├── newlink-boot.js ← bootstrap for newlink.html
├── newlink-config.js ← its settings, one decision a line, `PACK_BASE` included
├── newlink-data.js ← its figures, FROZEN at the vote: never edit by hand
├── newlink-guide.js ← what the new link changes, in words and figures
├── newlink-render.js ← its HTML
├── newlink-tips.js ← its `?` words
├── newlink-proposals.js ← the three shortlisted designs. **The new link enters the roster from here**
├── newlink-pack/ ← the eight PDFs it opens, exactly as staff were handed them at the vote; and the Balanced V6 film, its captions and its credit (`CREDITS.md`), kept in the Linksdesigner repository too
├── links-selector.html ← the Links Selector: the new link from a chosen line, drawn as Calendar months
├── links-selector.css ← its sheet, on top of index.css
├── links-selector-app.js ← its coordinator; decides nothing
├── links-selector-boot.js ← bootstrap for links-selector.html
├── links-selector-core.js ← its rules: which line a date falls on
├── links-selector-render.js ← its months, from the Calendar's own cell builders
├── links-selector-tips.js ← its one `?` panel, also the first-visit orientation
├── pdf-viewer.js ← the in-app PDF viewer (newlink.html), on PDF.js
├── pdf-viewer-core.js ← its rules, and why it exists
├── shared.css ← CSS shared by every app page, NOT the guides
├── shared-base.css / shared-overlays.css / shared-header.css / shared-nav.css / shared-login.css / shared-cards.css ← the rest of shared.css, in link order
├── guide-shell.css ← every guide page's shared chrome
├── guide-doc.css ← the two document-style guides' shared styles
├── staff-guide.css / paycalc-guide.css / fip-guide.css ← each guide's own CSS
├── purify.es.mjs ← self-hosted DOMPurify v3.5.2; how to upgrade: scripts/generate-sri.mjs
├── pdfjs/ ← vendored PDF.js, in a folder named for its version; an upgrade is a NEW folder (steps: dependency-pin-parity.test.mjs)
├── service-worker.js ← the one service worker for all pages
├── small-save.js ← one button, one save: the steps every small form and list button shares.
├── manifest.json ← the PWA manifest
├── dark-check/ ← TEMPORARY: three pages asking a real Samsung phone which label stops its Dark mode (KNOWN_LIMITATIONS.md)
├── 404.html · not-found.css ← what the main address answers with where there is no such page (Firebase Hosting serves it, at any depth)
├── staff-guide.html / paycalc-guide.html / railcard-guide.html / fip-guide.html / rangers-guide.html ← the printable guides
├── rangers-guide.css ← its guide's CSS. **Neither validity attribute may be inferred from the other**
├── railcard-guide.css ← its guide's CSS. **The Network area ends at Banbury: do not "correct" it**
├── guide-chips.js ← the guides' "Jump to section" bar (classic script)
├── fip-guide.js ← the FIP guide's country finder and print preparation
├── file-drop.js ← a file DRAGGED onto an upload card is chosen, as if by its button; dropped anywhere else it does nothing.
├── guide-print.js ← the guides' ⤓ PDF button
├── guide-back.js ← the guides' back arrow, to the page you came from
├── icon-v2-*.png ← the app icon in six sizes, and icon-v2-badge.png; the old icon-*.png stay served, never redrawn
├── images/notices/ ← photos in the notices, sourced in `CREDITS.md`. A changed photo takes a NEW file name
├── fonts/
│   ├── inter-latin.woff2 ← self-hosted Inter, the app's only text face; its licence is OFL-inter.txt
│   └── noto-emoji/ ← Noto Color Emoji, used only on Windows
├── CLAUDE.md · docs/OPERATIONS_REFERENCE.md · docs/KNOWN_LIMITATIONS.md · docs/ROADMAP.md ← the four VERSION-STAMPED docs
├── README.md ← the FRONT DOOR: commands and test lanes
├── docs/ ← every other document; `ARCHITECTURE.md` is the index. Hosting leaves it out
│   ├── archive/ ← its README alone: where each deleted document is in git, and how to read one
│   ├── DECISIONS.md ← what is already DECIDED, and why; a reopened one MOVES back to ROADMAP.md
│   ├── DECISION_MAP.md ← where each decision is made, who asks it, which test catches it. START HERE to change a rule
│   ├── ARCHITECTURE.md ← the INDEX: which document is authoritative, the `EXC-*` table, the four status words
│   ├── MAINTENANCE_CALENDAR.md ← work with a DEADLINE, each with a warning point
│   ├── OWNER_GUIDE.md ← the owner's plain-English guide to running the app
│   ├── UPLOADS_REFERENCE.md ← how the Huddle, the roster PDF, the Circular and the Newsletter get in
│   ├── OPERATIONS_RARE.md ← jobs needed now and then, or once
│   ├── NEW_LINK_START.md ← the new CEA link: its page, and bringing it into the roster
│   ├── LATENCY.md ← sign-in and start-up latency: the verdict and what still binds
│   ├── VALIDATION_REGISTER.md ← what the app asserts on evidence nobody has checked (`VAL-*`)
│   ├── DATA_MODEL.md ← the FIRESTORE COLLECTIONS, field by field; `firestore.rules` decides access
│   ├── AL_WORKBOOK.md ← the clerks' annual-leave spreadsheet. **Read §0 first**: `AL over depot quota` days are real leave, invisible in its calendar grid
│   ├── CALENDAR_DATA.md ← the Calendar's CONTRACT: what may be shown, and when
│   ├── AUTH_AND_SESSIONS.md ← the authentication CONTRACT: session, identity, claim
│   ├── SECURITY_RELEASE_PLAN.md ← **the CANONICAL TRACK STATUS table** (a stage is updated there and nowhere else), and the security work not yet built
│   ├── RECOVERY_RUNBOOK.md ← "break glass": backup, rollback, recovery, the deploy identity
│   ├── PAYCALC_REFERENCE.md ← the pay FIGURES' one home, payroll mechanics, state and layout
│   ├── PAYCALC_BACKPAY.md ← how a pay award reaches the Pay Calculator
│   ├── BRASS_PLAN.md ← modelling BRASS, the pension top-up; nothing ships until the owner answers
│   ├── OTHER_DAYS.md ← the "Other" day family: design decisions and the Phase B checklist
│   ├── GUIDE_SOURCES.md ← the operational guides' source register
│   ├── A11Y_BASELINE.md ← the accessibility gate's fixes, waivers and known items
│   └── PHONE_RELEASE_CHECKLIST.md ← the release pass on real phones that no test can run
├── design/
│   └── satin/ ← THE DESIGN's guide; `PAGES.md`, what only one page has; `pictures/`, drawn from the app. Not served by Hosting
├── experiments/
│   ├── livery/ ← scripts that photograph and measure every page and pop-up. Not a CI gate
│   └── print/ ← every printable document drawn as an A4 PDF. Not a CI gate
├── test-fixtures/
│   ├── e2e-firebase-stub.js ← the Firebase SDK as the BROWSER suites see it, steered by `window.__E2E`
│   ├── memory-storage.mjs ← a real `Storage` in memory, so unit tests run the real ls.js
│   ├── invented-members.mjs ← colleagues who exist only in tests; never a roster name
│   ├── firebase-sdk/ ← a RECORDING fake of the Firebase SDK, for unit tests
│   ├── firebase-in-node.mjs ← lets an app module that reaches the Firebase SDK load in Node
│   ├── newlink-vote.json ← what the new link's vote was decided on: its figures, today's link as it stood and the PDFs' fingerprints. A record, never recomputed
│   ├── notice-page.mjs ← a page for the notice tests
│   ├── new-link-start.mjs ← newlink-config.js with an EXAMPLE start day, so moving the real one breaks no test
│   ├── premium-situations.mjs ← EVERY SITUATION the Holiday Pay Premium card can be in
│   ├── xlsx-write.mjs ← an .xlsx built at test time. Invented people only
│   ├── vendor/ ← test-only libraries kept in the tree (linkedom); never served
│   ├── roster-pdf.mjs ← a real roster PDF built by hand
│   └── payslip-actuals.example.js ← the SHAPE of the payslip fixture, invented figures. **Never import it**: a fallback would turn a skip into a pass
├── .github/ ← `workflows/` (each header says what it gates), `actions/` and the PR template
├── .claude/ ← session tooling, never served
├── githooks/
│   ├── pre-commit ← the enforced hook: CLAUDE.md → "Same-commit rule"
│   └── pre-merge-commit ← the same checks, for a merge git completes by itself
├── robots.txt ← ALLOWS crawling on purpose, so `noindex` is seen. **Do not change it to Disallow**
├── test/ ← the Node unit suites. Run one from the repo root: `node [flags] scripts/run-tests.mjs test/<file>`; each names its own lane (`// @lane`) and reaches the repo through `REPO_ROOT_URL`
│   ├── lib/source-scan.mjs ← the shared loop of the "never in the source" parity tests; a helper
│   ├── lib/fake-select.mjs ← a `<select>` without a page, for the Pay Calculator's Grade and Settings boxes; a helper
│   ├── lib/workflows.mjs ← a workflow file as its jobs RUN it, the shared browser set-up's steps written in; a helper
│   ├── lib/roster-rows.mjs ← the roster rows the pay tests sign in as, chosen by shape, never by name; a helper
│   ├── lib/fake-session.mjs ← ONE pretend sign-in (`fakeSession`, every call kept in order) and one empty database (`quietFirebase`) for the unit suites: the real module's own export names, strict where there is no answer; a helper
│   ├── lib/fake-firestore.mjs ← the ONE pretend Firestore the unit tests share: it records every read and write, and refuses a call the test did not ask for; a helper
│   ├── e2e-firebase-stub.test.mjs ← the browser suites' Firebase stub answers as the SDK does
│   ├── nav-gates.test.mjs ← the pills drawn against the pages `requirePage` admits, for every roster name
│   ├── notice-archive.test.mjs ← the archive's rules, and what App Notices reads back
│   ├── card-collapse.test.mjs ← the deep link, and overlay.js's re-exports
│   ├── admin-day-pills.test.mjs ← each day's pills and chips
│   ├── admin-own-write.test.mjs ← the rule, the words and the sync
│   ├── admin-bulk-apply.test.mjs ← each reason, from `SUNDAY_FORBIDDEN_TYPES` and `PILL_TYPES`
│   ├── admin-bulk-bar.test.mjs ← a press stages only what it may
│   ├── overflow-hint.test.mjs ← the overflow rule and its re-measure
│   ├── operations-accounts.test.mjs / operations-accounts-wiring.test.mjs ← the two account cards
│   ├── unsaved-work.test.mjs ← asked fresh, replaced by name, a throw counts
│   ├── operations-attention.test.mjs ← claiming too little or too much
│   ├── operations-doc-links.test.mjs ← what the card says and sends
│   ├── operations-reset.test.mjs ← every sentence, held to the answer
│   ├── one-time-code.test.mjs ← what both ends of a one-time code say, and claim
│   ├── operations-status-chips.test.mjs ← only a date this load heard
│   ├── guide-search.test.mjs ← the search rules: laundered doubt, an unfindable answer
│   ├── guide-index-parity.test.mjs ← the generated search index is TRUE of the guides
│   ├── override-utils.test.mjs ← override-utils.js and other-day.js
│   ├── print-guard.test.mjs ← every home-screen launch on an iPhone or iPad
│   ├── print-notice.test.mjs ← print-notice.js
│   ├── clock-input.test.mjs ← the clock-box guard and shaper
│   ├── roster-data.test.mjs ← roster-data.js and roster-roles.js
│   ├── special-days.test.mjs ← special-days.js
│   ├── paycalc-calc.test.mjs ← the pay maths
│   ├── paycalc-check-card.test.mjs ← the payslip check on the page
│   ├── paycalc-check.test.mjs ← the payslip check's rules and words
│   ├── paycalc-check-owed.test.mjs ← what it remembers, and what later payslips put right
│   ├── paycalc-payslips-2627.test.mjs ← the calculator against real 2026/27 payslips (gitignored fixture; absent → skip)
│   ├── paycalc-roster-suggestions.test.mjs ← the pre-fill engine
│   ├── roster-parse-helpers.test.mjs / admin-rangepicker.test.mjs / client-errors.test.mjs / usage-stats.test.mjs / perf-stats.test.mjs ← the modules of those names
│   ├── functions-surface.test.mjs ← **pins functions/index.js's exports, the deploy surface**
│   ├── fetch-timeout.test.mjs ← the bound, including somebody else's abort
│   ├── error-reporter.test.mjs ← the noise filters, from both sides
│   ├── error-reporter-wiring.test.mjs ← the reporter's WIRING through `initErrorReporter`
│   ├── error-reporter-startup.test.mjs ← what the reporter does before it starts, and its per-load limit
│   ├── ls-persist.test.mjs ← the durable-storage request in ls.js
│   ├── storage-utils.test.mjs ← the Storage helpers and URL allowlist
│   ├── document-url.test.mjs ← what each server answer means
│   ├── auth-identity.test.mjs ← the account email derivation
│   ├── notif.test.mjs ← notif.js
│   ├── notif-card-core.test.mjs ← the card's words for every device
│   ├── notif-card.test.mjs ← its wiring
│   ├── surname-parity.test.mjs ← the name → account derivation, the same in both copies
│   ├── payday-cutoff-parity.test.mjs ← the server's cut-off rule agrees with special-days.js
│   ├── import-graph.test.mjs ← no circular imports among the root modules
│   ├── slow-save.test.mjs ← the wording never says saved
│   ├── small-save.test.mjs ← a small button's save: held, ended, and the keyboard given back
│   ├── typed-since.test.mjs ← a correction typed mid-write is kept
│   ├── fake-dom.mjs ← THE stand-in DOM for unit tests, drawn from the page's own markup; a helper
│   ├── fake-dom-ratchet.test.mjs ← the hand-built DOM fakes left, capped; the cap only falls
│   ├── stand-in-ratchet.test.mjs ← the test files still writing their own pretend database or sign-in, capped; the cap only falls
│   ├── admin-day-change.test.mjs ← a staged day's before → after
│   ├── admin-save-receipt.test.mjs ← a receipt that omits something, or is out of order
│   ├── christmas-leave.test.mjs ← the rules on the real roster; only al-entitlement.js calls `getALEntitlement`
│   ├── al-leave-file.test.mjs ← a file refused for each way it can be wrong
│   ├── al-leave-compare.test.mjs ← invented people on real patterns
│   ├── leave-file-script.test.mjs ← scripts/make-leave-file.mjs, on an invented workbook
│   ├── leave-file-privacy.test.mjs ← **A LEAVE FILE NEVER ENTERS THE TREE**
│   ├── al-allowance-figures.test.mjs ← a stored allowance through every reader, offline included
│   ├── al-leave-plan.test.mjs ← what a Save writes, and its Undo
│   ├── al-leave-save.test.mjs ← Save, log and Undo on a faithful fake Firestore; al-line-move-save.js too
│   ├── al-leave-words.test.mjs ← every code and state has words
│   ├── al-line-move-words.test.mjs ← the card's words and the clerks' list
│   ├── al-entitlement.test.mjs ← a wrong AL figure, in both directions
│   ├── leave-year.test.mjs ← the rule, and the switch's shipped value
│   ├── admin-leave-year.test.mjs ← the panel's markup and wiring
│   ├── admin-al-year.test.mjs ← which year the figures state
│   ├── admin-al-banner.test.mjs ← it draws alPosition's figures or nothing
│   ├── admin-booked-periods.test.mjs ← the year selector and its precedence
│   ├── two-tap.test.mjs ← two-tap.js and feedback-line.js
│   ├── admin-confirm-bar.test.mjs ← a card may hide only its own question
│   ├── admin-discard-question.test.mjs ← which move the discard question makes, when, and what it says while a save is out
│   ├── admin-week-editor.test.mjs ← silent failures, and Save agreeing with staged edits
│   ├── admin-saved-changes.test.mjs ← the list's controls
│   ├── admin-feedback.test.mjs ← a success fades, a receipt and an error never do
│   ├── admin-saved-changes-render.test.mjs ← never "no changes" when unread
│   ├── admin-period-delete.test.mjs ← a delete through the real function
│   ├── admin-undo.test.mjs ← what an Undo puts back, and when there is none
│   ├── admin-range-booking.test.mjs ← the save path behind both booking cards
│   ├── admin-card-config.test.mjs ← what each booking card hands the shared factory
│   ├── paycalc-roster-hint.test.mjs ← a payslip switched mid-fetch is written nothing
│   ├── paycalc-hours-rows.test.mjs ← the Hours rows; no other file touches their boxes
│   ├── paycalc-year-card.test.mjs ← the block, and its bulk fill
│   ├── paycalc-role-card.test.mjs ← the refusal and sign-in wording
│   ├── paycalc-sticky-total.test.mjs ← the take-home bar's state machine
│   ├── admin-override-store.test.mjs ← the order its reads write the cache in
│   ├── admin-period-dates.test.mjs ← merging and splitting a run
│   ├── admin-override-coverage.test.mjs ← the cache's authority, wrong either way
│   ├── touch-gate-parity.test.mjs ← **a touch-only test must run on every touch engine** (a skip is green)
│   ├── hidden-member-visibility.test.mjs ← **a hidden row is on no list of staff, on any page**
│   ├── team-week-start.test.mjs ← which week the team grid opens on
│   ├── team-overlap.test.mjs ← midnight, overnights, touching ends
│   ├── calendar-day-sheet.test.mjs ← the day sheet's lift
│   ├── sheet-drag.test.mjs ← every phone sheet's drag, on one breakpoint
│   ├── drawer-drag.test.mjs ← the drawer's swipe and release rule
│   ├── nav-panel-markup.test.mjs ← what is drawn, for a member and for nobody
│   ├── calendar-team-onwith.test.mjs ← who is listed, and who never is
│   ├── calendar-team-view.test.mjs ← start dates, year bounds, escaped names
│   ├── admin-deep-link.test.mjs ← where a hash lands; never throws
│   ├── admin-shift-rules.test.mjs ← both checks at their boundaries
│   ├── admin-week-collect.test.mjs ← what one Save would write
│   ├── admin-week-plan.test.mjs ← what one press of Save would do, and which days stop it
│   ├── admin-week-save-flow.test.mjs ← one press through the real handler
│   ├── operations-account-setup.test.mjs ← never a false all-clear
│   ├── admin-overrides.test.mjs ← its helpers and Sunday rules; admin-leave-year-save.js too
│   ├── operations-roster-upload.test.mjs ← value → override type, and the import's review modules
│   ├── operations-line-move-wiring.test.mjs ← the Booked leave on a new line card, from Check to Save and Undo
│   ├── operations-roster-upload-wiring.test.mjs ← the Weekly Roster card, from Read roster to Save
│   ├── roster-entry-control.test.mjs ← what it draws, promises and commits
│   ├── doc-dates.test.mjs ← each document's date, and one never heard
│   ├── newsletter-recency.test.mjs ← the six-week rule
│   ├── nav-panel.test.mjs ← the drawer and its lightboxes, sign-out order, Back
│   ├── nav-bell.test.mjs ← the bell under racing answers
│   ├── nav-guide-fold.test.mjs ← the list follows the fold; the search loads on the box's first focus
│   ├── nav-places.test.mjs ← every place the menu's search offers is real, and every card has one
│   ├── nav-search-match.test.mjs ← everyday phrases, and where each must lead
│   ├── place-landing.test.mjs ← arriving at a place: opened, pressed or brought, never shut
│   ├── about-markup-parity.test.mjs ← every page's About markup carries the ids about-lightbox.js reads
│   ├── about-lightbox.test.mjs ← the update line, bug report, Print, header logo
│   ├── sw-register.test.mjs ← registration and update reloads
│   ├── status-text.test.mjs ← the decorative-glyph rule, from both sides
│   ├── status-glyph-parity.test.mjs ← the decorative-glyph rule across the tree
│   ├── strip-comments.test.mjs ← only comments leave the published files
│   ├── storage-key-parity.test.mjs ← a cross-file storage key has ONE spelling
│   ├── settings-status.test.mjs ← never false reassurance, never a false alarm
│   ├── roster-cell-rules.test.mjs ← the guards between "the PDF said X" and "we wrote Y"
│   ├── huddle-table-grid.test.mjs ← the physical-column walk
│   ├── upload-commit.test.mjs ← the ambiguous-commit verdict
│   ├── documents-client.test.mjs ← the upload sequence, on fakes
│   ├── analytics-client.test.mjs ← the log and counters, on a fake Firestore
│   ├── doc-retention.test.mjs ← the sweep with a competing writer
│   ├── sw-internals.test.mjs ← the service worker's pure helpers
│   ├── sw-notification-tap.test.mjs ← the worker's `notificationclick`
│   ├── sw-fetch-doc.test.mjs ← the worker's document, JS and CSS fetches
│   ├── sw-lifecycle.test.mjs ← the worker's install and activate
│   ├── splash-watchdog.test.mjs ← its recovery condition
│   ├── satin-day-kind.test.mjs ← the day sheet's tint is the tapped cell's kind
│   ├── windows-emoji.test.mjs ← only Windows takes the emoji, and all of it offline
│   ├── satin-badge-kinds.test.mjs ← every shift kind is dressed by every Satin badge family
│   ├── one-layer-parity.test.mjs ← each page's styles and the shared ones are drawn once, and hold nothing only Admin has
│   ├── warm-connections.test.mjs ← connections re-opened while typing
│   ├── satin-join-fresh.test.mjs ← every stylesheet parses: no prose escaped from a comment
│   ├── admin-week-head.test.mjs ← the heading on its real markup
│   ├── session.test.mjs ← session.js and silent-sign-in.js
│   ├── login-overlay.test.mjs ← the local session commits only after auth resolves
│   ├── login-overlay-card.test.mjs ← the sign-in card: modal or inline, the three-strike lock
│   ├── password-force-overlay.test.mjs ← the forced overlay on screen: the trap, the escape, failing open
│   ├── password-force-wiring.test.mjs ← the forced overlay's Enter key
│   ├── auth-state-core.test.mjs ← the identity state machine
│   ├── auth-state.test.mjs ← the auth store
│   ├── auth-policy.test.mjs ← page × status × role; fails closed on an unknown page
│   ├── select-sheet-pick.test.mjs ← WHEN a dropdown pick is applied
│   ├── select-sheet.test.mjs ← never a list that is not the select's
│   ├── select-sheet-parity.test.mjs ← **every `<select>` is enhanced, or native BY NAME with a reason**
│   ├── native-surface-parity.test.mjs ← **the OS draws nothing the app can draw**
│   ├── disclosure-arrow-parity.test.mjs ← **one arrow for opening and closing**
│   ├── overlay.test.mjs ← the overlay helpers
│   ├── overlay-focus.test.mjs ← the page behind an open dialog is out of reach, and always comes back
│   ├── date-picker.test.mjs ← the month grid
│   ├── date-format.test.mjs ← the date composers, against literal strings
│   ├── month-vocabulary-parity.test.mjs ← no module asks a formatter for a month NAME
│   ├── overlay-parity.test.mjs ← the lightbox rules across every page
│   ├── overlay-history.test.mjs ← the Android Back stack
│   ├── overlay-tap.test.mjs ← a double tap is one gesture; a notice takes no taps as it arrives
│   ├── calendar-state.test.mjs / calendar-member.test.mjs / calendar-overrides.test.mjs ← the modules of those names
│   ├── calendar-renderer.test.mjs ← cells and grid, with the roster rules real
│   ├── calendar-swipe.test.mjs ← the swipe through its real handlers
│   ├── calendar-month-head.test.mjs ← real controls on screen, copies in waiting panels
│   ├── calendar-initial-fetch.test.mjs ← the fetch, sync chip and two-phase load
│   ├── calendar-initial-fetch-midload.test.mjs ← back in view mid-load: a locked Calendar draws nothing
│   ├── paycalc-periods.test.mjs ← the pay periods
│   ├── paycalc-hpp.test.mjs ← the Holiday Pay Premium's modules
│   ├── paycalc-fill-year.test.mjs ← the bulk fill, by what it can destroy
│   ├── paycalc-hpp-schedule.test.mjs ← the relation and its inverse
│   ├── paycalc-migrations.test.mjs ← the pay namespace and its migration
│   ├── paycalc-format.test.mjs ← the formatters, and the 60 → next-hour guard
│   ├── paycalc-copy-parity.test.mjs ← the words that decide where a number is typed. **A payslip prints a worked Sunday as "RDW Sun 1.5"**: Sunday Working, not Rest Day Working
│   ├── paycalc-result-headline.test.mjs ← never calling an estimate an actual
│   ├── paycalc-ytd-card.test.mjs ← the note, chip and source anchor
│   ├── paycalc-hours-inputs.test.mjs ← the Hours and Settings boxes through their real listeners
│   ├── paycalc-ytd-payoff.test.mjs ← its words, and `taxStandalone`
│   ├── paycalc-ytd-in-place.test.mjs ← an empty pair only
│   ├── paycalc-card-inputs.test.mjs ← the premium's Taxable Pay box, saved before a repaint
│   ├── paycalc-payslip-saving.test.mjs ← the payslip on screen, kept: storage refusing, a second tab, a question answered
│   ├── paycalc-price-and-paint.test.mjs ← a refused store makes the page unread, never priced
│   ├── paycalc-lumps-coming.test.mjs ← every gate of those rows
│   ├── paycalc-welcome.test.mjs ← never a figure it does not have
│   ├── paycalc-money-boxes.test.mjs ← every money box is in MONEY_BOXES, with its "needs a number" line
│   ├── paycalc-disclosures.test.mjs ← `aria-expanded` in step with each panel
│   ├── paycalc-payslip-header.test.mjs ← Prev / Next at the ends, the print line
│   ├── pay-audience.test.mjs ← who is admitted, and who is sent the reminder
│   ├── paycalc-money-banner.test.mjs ← the banners never overstate
│   ├── paycalc-clear-confirm.test.mjs ← no delete nobody confirmed
│   ├── paycalc-calendar-figures.test.mjs ← saved gold says nothing unsaved
│   ├── paycalc-save-line.test.mjs ← no "saved" over a refused setting
│   ├── paycalc-unread.test.mjs ← unread is never "nothing saved"
│   ├── paycalc-store.test.mjs ← the gate refuses while unread
│   ├── paycalc-store-parity.test.mjs ← no pay-data write goes around the gate
│   ├── paycalc-breakdown.test.mjs ← the result card builders
│   ├── paycalc-form-data.test.mjs ← the round trip, a case per past defect
│   ├── paycalc-period-merge.test.mjs ← two tabs on one payslip
│   ├── paycalc-backpay-state.test.mjs ← the boxes, a case per past defect
│   ├── paycalc-backpay.test.mjs ← the back-pay lump, end to end
│   ├── paycalc-grade.test.mjs ← which grade each day was worked under
│   ├── paycalc-pension.test.mjs ← the timeline and its parse boundary
│   ├── paycalc-inventory.test.mjs ← every key builder in the tree, both ways
│   ├── paycalc-restore-note.test.mjs ← a restore's receipt and undo: one member's, one tab's
│   ├── paycalc-transfer.test.mjs ← the backup's trust boundary and round trip
│   ├── typecheck-scope.test.mjs ← what `npm run typecheck` covers
│   ├── typecheck-gate.test.mjs ← …and that it fails closed
│   ├── lint-scope.test.mjs ← each file linted in its own environment; skips without ESLint
│   ├── paycalc-notice-order.test.mjs ← the Pay page's notice opens last
│   ├── paycalc-current-year.test.mjs ← **the tax year staff are paid in now**; fails on purpose when a new one arrives
│   ├── paycalc-key-parity.test.mjs ← storage key SHAPE, so the pay-data transfer stays complete
│   ├── roster-prompt-parity.test.mjs ← the roster-parse PROMPT, checked as code
│   ├── paycalc-inputs.test.mjs ← the pay form's helpers
│   ├── paycalc-settings.test.mjs ← the rate and pension wrappers
│   ├── paycalc-grade-setting.test.mjs ← the setting loaded and saved
│   ├── paycalc-grade-wiring.test.mjs ← the dated grade through the real settings and period table
│   ├── usage-reporter.test.mjs ← exclusions, gating, dedup
│   ├── usage-staff-pages.test.mjs ← the Usage card lists every staff page, at 0 where nobody has opened it
│   ├── perf-reporter.test.mjs ← exclusions and the login marker
│   ├── doc-upload.test.mjs ← the type gate and flow
│   ├── operations-errors.test.mjs ← overlapping reads, a cut list, one row's Resolve
│   ├── operations-app.test.mjs ← every way off the page asks about unsaved work
│   ├── operations-reports.test.mjs ← the reporting cards' shared pieces
│   ├── firestore.rules.test.mjs ← the Firestore rules under the emulator; gates every PR and the rules deploy
│   ├── storage.rules.test.mjs ← the Storage rules, in the same lane
│   ├── storage-rules-static.test.mjs ← the Storage rules' tripwire that needs no emulator
│   ├── rules-claim-gate.test.mjs ← every rule that asks for a session also asks for a claim
│   ├── upload-cap-parity.test.mjs ← the upload cap, equal in three languages
│   ├── dependency-pin-parity.test.mjs ← a library pinned twice is ONE version; how to upgrade each
│   ├── sw-asset-check.test.mjs ← deployment hygiene: SW asset lists, `APP_VERSION`, the VAPID key, doc stamps
│   ├── decision-map.test.mjs ← every row of DECISION_MAP.md is true of the code: the function, who asks it, the test
│   ├── csp-hygiene.test.mjs ← the CSP permits every host the app contacts (its host list is kept by hand), the other headers, the database index
│   ├── hosting-ignore-parity.test.mjs ← **tooling is not part of the served app**
│   ├── immutable-assets.test.mjs ← **a new picture takes a new name**: pinned in `immutable-assets.json`
│   ├── csp-meta-parity.test.mjs ← every page's `<meta>` CSP follows the header
│   ├── generated-copies.test.mjs ← everything `npm run generate:copies` writes is committed
│   ├── file-index-generator.test.mjs ← this file's generator touches module rows and nothing else
│   ├── guide-sources.test.mjs ← GUIDE_SOURCES.md against the guide pages, both ways
│   ├── app-name-parity.test.mjs ← **"MYB" names the STATION, never the SOFTWARE**
│   ├── staff-wording-parity.test.mjs ← **UK English, day-first dates, 24-hour times, no exclamation marks, "Rest Day Working"**
│   ├── welcome-email-parity.test.mjs ← the welcome email's copied rules
│   ├── al-copy-parity.test.mjs ← the leave help teaches the rule the save follows
│   ├── admin-al-week-save.test.mjs ← a week-grid save's annual leave
│   ├── card-header-parity.test.mjs ← the card-header conventions
│   ├── page-identity-parity.test.mjs ← page colour through `--page-accent`
│   ├── coordinator-ratchet.test.mjs ← **coordinators coordinate; domain modules decide**: a size RATCHET
│   ├── any-ratchet.test.mjs ← no more `{any}` in a served script than today
│   ├── stylesheet-ratchet.test.mjs ← stylesheet sizes
│   ├── test-size-ratchet.test.mjs ← `test/` and `e2e/` sizes
│   ├── comment-size-ratchet.test.mjs ← the served code's and the tests' comment lines
│   ├── doc-size-ratchet.test.mjs ← every document's size
│   ├── update-ratchets.test.mjs ← scripts/update-ratchets.mjs: it never raises
│   ├── public-data-classification.test.mjs ← **the member table is served to anyone**: every field needs a classification
│   ├── payroll-anonymity.test.mjs ← no roster NAME beside a payroll term, anywhere in the tree
│   ├── doc-parity.test.mjs ← the documents are CHECKED: routing, symbols, counts, caps
│   ├── module-coverage-parity.test.mjs ← **is there a module nobody thought about at all?**
│   ├── mutate-script.test.mjs ← scripts/mutate.mjs
│   ├── mutation-sweep-script.test.mjs ← scripts/mutation-sweep.mjs; a stale manifest entry fails here
│   ├── break-report-script.test.mjs ← scripts/break-report.mjs and break-mutants.mjs, run on a made-up repository
│   ├── owner-decisions.test.mjs ← the owner's decisions, in their words: "ask Gareth" when an edit would undo one
│   ├── satin-guide.test.mjs ← the design guide names only what exists
│   ├── remove-after.test.mjs ← temporary code is gone by its `@removeAfter` date
│   ├── run-tests-script.test.mjs ← scripts/run-tests.mjs
│   ├── bump-version-script.test.mjs ← scripts/bump-version.mjs, in a scratch repository
│   ├── version-claims.test.mjs ← scripts/version-claims.mjs
│   ├── shift-clock.test.mjs ← scripts/shift-clock.mjs
│   ├── refresh-visual-script.test.mjs ← scripts/refresh-visual-baselines.mjs
│   ├── refresh-from-pr-script.test.mjs ← scripts/refresh-baselines-from-pr.mjs: only the pictures are committed
│   ├── audit-deps-script.test.mjs ← scripts/audit-functions-deps.sh, on a fake `npm`
│   ├── server-identity.test.mjs ← a Playwright run never tests another checkout's server
│   ├── runner-parity.test.mjs ← **an opt-in spec must not run in the behavioural lanes**
│   ├── flaky-reporter.test.mjs ← e2e/flaky-reporter.mjs
│   ├── click-once.test.mjs ← e2e/click-once.js
│   ├── client-errors-group.test.mjs ← the Error Log's one row a fault
│   ├── firebase-client.test.mjs ← the real module on the recording fake SDK
│   ├── auth-endpoints.test.mjs ← the account handlers, on fakes
│   ├── account-lifecycle.test.mjs ← the rules at their edges
│   ├── recovery-code-rules.test.mjs ← a one-time code's rules, and the password rule held to the browser's
│   ├── documents-endpoints.test.mjs ← functions/documents.js's handlers: no double push, no silent non-push
│   ├── push-transport.test.mjs ← the two push senders: **too wide is a leak, miscounted is a lie**
│   ├── push-notices.test.mjs ← every push PAYLOAD, and the push guards
│   ├── error-log-notify.test.mjs ← the master admin's devices only, once an hour
│   ├── site-watch.test.mjs ← the half-hourly look at the website: every way it stops loading, who is told, and how often
│   ├── index-endpoints.test.mjs ← `parseRosterPDF` executed
│   ├── page-visibility-parity.test.mjs ← **`hidden` must actually hide**
│   ├── pre-commit-parity.test.mjs ← the pre-commit hook can READ what it checks
│   ├── pre-commit-run.test.mjs ← the hook, run by real commits in a scratch copy
│   ├── page-start.test.mjs ← the start-up's ORDER
│   ├── page-session.test.mjs ← sign-out and session loss, as an ORDER
│   ├── page-shell.test.mjs ← every page starts it early; nothing it imports reaches Firebase
│   ├── page-contract-parity.test.mjs ← **a new app page joins EVERY contract, or fails here**
│   ├── module-namespace-parity.test.mjs ← a name read off a module object is one it exports
│   ├── newlink-data.test.mjs ← the frozen record's digest and shape
│   ├── newlink-config.test.mjs ← the settings, and the gate's audience
│   ├── newlink-guide.test.mjs ← every figure, worked out again from the rotas
│   ├── newlink-render.test.mjs ← a cost beside every gain
│   ├── newlink-boundary.test.mjs ← a proposal never reaches a roster surface
│   ├── newlink-proposals.test.mjs ← the three designs by digest, legal and on contract
│   ├── links-selector-core.test.mjs ← the rotation against every proposal's grid
│   ├── links-selector-render.test.mjs ← the drawing, on a parsed page
│   ├── pdf-viewer-core.test.mjs ← the PDF viewer's rules
│   ├── member-identity.test.mjs ← the server's name binding
│   ├── doc-url-core.test.mjs ← its rules, read against firestore.rules
│   ├── doc-link-rotation.test.mjs ← the rotation, on write-logging fakes
│   ├── error-log-notice.test.mjs ← the rules and words
│   ├── london-clock.test.mjs ← the minute either side of a clock change
│   ├── calendar-controls-parity.test.mjs ← static contracts on index.css's control rows
│   ├── calendar-period-numbers.test.mjs ← "Your Period in Numbers": the sums and the sentences
│   ├── day-detail-explains.test.mjs ← **a symbol a CELL can show, the day panel explains in FULL WORDS**
│   ├── calendar-snapshot.test.mjs ← every refusal of the stored copy
│   ├── calendar-own-copy.test.mjs ← what it keeps, and when it is offered
│   ├── calendar-data-state.test.mjs ← showing too much, or too little
│   ├── calendar-legend.test.mjs ← never speaking for a month not held
│   ├── calendar-access-state.test.mjs ← both gates agree
│   ├── calendar-sequences.test.mjs ← the Calendar through random event ORDERS; `CALENDAR_SEQUENCE_SEED` replays one
│   ├── calendar-redraw.test.mjs ← when it may draw, on a test-owned clock
│   ├── calendar-drawer.test.mjs ← built and rebuilt for the session saved then
│   ├── calendar-doc-access.test.mjs ← the document gate defaults SHUT
│   ├── calendar-access-core.test.mjs ← the decision, over every real state
│   ├── calendar-access.test.mjs ← the gate in ORDER; no session, never granted
│   ├── calendar-access-gate.test.mjs ← **no access, no override data**: the cache never consults the rules
│   ├── calendar-viewer-parity.test.mjs ← **the retired PIN stays retired**
│   ├── calendar-notices.test.mjs ← the queue: when, whose, and what it waits for
│   ├── notice-engine.test.mjs ← when a notice is due; Admin's and Pay's too
│   ├── notice-words.test.mjs ← what every notice says: house rules and facts
│   ├── install-route.test.mjs ← the install notice's `installRoute()`
│   ├── calendar-doc-viewer.test.mjs ← the Circular and Newsletter viewer
│   ├── calendar-doc-tap.test.mjs ← a tap on a document, open and while shut
│   ├── calendar-huddle-viewer.test.mjs ← the Huddle viewer and the document gate
│   ├── calendar-keyboard.test.mjs ← the keyboard grammar and shortcuts
│   ├── calendar-month-jump.test.mjs ← the picker, stopped by a lost grant
│   ├── travel-sheet.test.mjs ← the sites, the counts, offline
│   ├── calendar-notif-prompt.test.mjs ← the strip's two access rules
│   ├── page-css-parity.test.mjs ← a page uses only classes its OWN stylesheets define
│   ├── unused-css.test.mjs ← every styled class and id is one its pages emit
│   ├── css-var-parity.test.mjs ← every `var(--x)` is declared on its page
│   ├── css-hex-parity.test.mjs ← never hardcode hex; its header argues each exemption
│   ├── firestore-contract-parity.test.mjs ← the client's lists match firestore.rules
│   ├── ios-floor-parity.test.mjs ← no browser API newer than iOS 16.4
│   ├── focus-ring-parity.test.mjs ← the focus ring, on everything that loses its outline
│   ├── css-scale-parity.test.mjs ← the type, radius, shadow and error-text scales
│   ├── lightbox-transform-parity.test.mjs ← **the lightbox animation must not be frozen by SPECIFICITY**
│   ├── auth-plan-parity.test.mjs ← the security plan written once, its table and phase list agreeing
│   ├── tips-content.test.mjs ← every page's tips in the shape their renderer needs
│   ├── tips-render.test.mjs ← how a tip becomes a row, and no run of words over 45
│   ├── glossary.test.mjs ← the words, and which panels link to them
│   ├── changed-specs.test.mjs ← which browser tests a pull request changed (scripts/changed-specs.mjs)
│   ├── tests-for.test.mjs ← `npm run test:for` reads the right tests, pages and lanes out of the code
│   ├── workflow-hygiene.test.mjs ← the CI workflows: pins, timeouts, permissions
│   ├── guide-app-parity.test.mjs ← the Staff & Admin Guide against the app's lists
│   ├── guide-colour-parity.test.mjs ← the guide palettes against the app's
│   ├── guide-door-parity.test.mjs ← each guide's door is the menu's own row
│   ├── guide-back.test.mjs ← where a guide's ‹ goes
│   ├── module-parse.test.mjs ← every root module parses as an ES module
│   ├── admin-al-projection.test.mjs / admin-al-spare-note.test.mjs / admin-shift-types.test.mjs / al-allowance-state.test.mjs / al-line-move.test.mjs / al-swapped-days.test.mjs / calendar-about.test.mjs / calendar-al-lightbox.test.mjs / calendar-first-grant.test.mjs / calendar-member-messages.test.mjs / calendar-month-nav.test.mjs / calendar-swipe-hint.test.mjs ← the modules of those names
│   └── claim-retry.test.mjs / display-mode.test.mjs / email-utils.test.mjs / html-utils.test.mjs / nav-rail.test.mjs / notice-photo-viewer.test.mjs / number-utils.test.mjs / old-address.test.mjs / password-force.test.mjs / paycalc-hpp-view.test.mjs / paycalc-year-summary.test.mjs / roster-geometry.test.mjs / roster-grid-read.test.mjs ← the modules of those names
├── e2e/ ← the Playwright suites, with Firebase stubbed unless a row says otherwise. NOT part of `npm test`
│   ├── calendar-day-detail.spec.js ← the day panel: what a day is, its actions, one Back out
│   ├── calendar-documents.spec.js ← the document buttons, drawer rows and viewers
│   ├── calendar-leave-panel.spec.js ← the leave panel, and Christmas leave
│   ├── calendar-team-view.spec.js ← Team Week View and "On with"
│   ├── calendar-loading.spec.js ← a month withheld until its records are known, and the saved copy
│   ├── calendar-swipe-redraw.spec.js ← the swipe, redraws, and focus across a rebuilt grid
│   ├── calendar-notices.spec.js ← the install strip and one-time notices, in order
│   ├── calendar-drawer-guides.spec.js ← the drawer, guide links and search, the bug report
│   ├── menu-search.spec.js ← the menu's search used: landing, unsaved work, Back, the keyboard, who is offered what
│   ├── nav-drawer-look.spec.js ← the menu's one left edge, one column of names, and its row while a document opens
│   ├── nav-drawer-swipe.spec.js ← the drawer slid closed by a finger
│   ├── one-file-rule.spec.js ← the one-file rule broken on purpose, so the watcher is known to be awake
│   ├── calendar-member-picker.spec.js ← the name picker, and iPhone focus and touch
│   ├── picker-sheets.spec.js ← the month picker, dropdowns and date picker as phone sheets
│   ├── calendar-phone-layout.spec.js ← phone widths and text scaling
│   ├── calendar-desktop.spec.js ← the desktop audit (CAL1–CAL12)
│   ├── calendar-period.spec.js ← "Your Period in Numbers": its way in, counted against the grid, what may be shown and when
│   ├── calendar-travel-bar.spec.js ← the Calendar's bar, its Travel sheet and the way back to now
│   ├── double-tap.spec.js ← somebody who double-taps everything; a reload with the menu open
│   ├── satin-calendar.spec.js ← Satin on the Calendar
│   ├── calendar-helpers.js ← shared by the calendar specs
│   ├── calendar-access.spec.js ← the access gate: no roster data in a locked DOM
│   ├── auth.spec.js ← the sign-in overlay on every authenticated page
│   ├── auth-code.spec.js ← signing in with a one-time code from the admin
│   ├── paycalc-page.spec.js ← sign-in, the period picker, desktop workspace
│   ├── paycalc-calendar-fill.spec.js ← figures from the calendar: gold, Fill, Replace
│   ├── paycalc-entries.spec.js ← entered hours, settings, Clear all entries
│   ├── paycalc-random-steps.spec.js ← steps nobody chose: every row stays whose it is, and a payslip opened again pays the same
│   ├── paycalc-saving.spec.js ← what "Entries saved" promises; two tabs
│   ├── paycalc-unread.spec.js ← a payslip that could not be read, and Try again
│   ├── paycalc-ytd.spec.js ← the payslip check and Year to Date
│   ├── paycalc-ytd-payoff.spec.js ← what Year to Date changed
│   ├── paycalc-check.spec.js ← the payslip check, through real taps; the take-home bar
│   ├── paycalc-check-owed.spec.js ← what it remembers, from one payslip to the next
│   ├── paycalc-ytd-in-place.spec.js ← Taxable Pay typed in the premium card
│   ├── paycalc-lumps-coming.spec.js ← the "Coming up" rows and cross-links
│   ├── paycalc-welcome.spec.js ← the first-visit welcome
│   ├── paycalc-money-boxes.spec.js ← "12abc" in a money box prices and stores nothing
│   ├── paycalc-print.spec.js ← the estimate on A4, read from the PDF
│   ├── paycalc-larger.spec.js ← 1.5× and 2× text
│   ├── paycalc-notices.spec.js ← the Pay notices, a joiner's included
│   ├── paycalc-backup.spec.js ← backup, restore, a browser that will not save
│   ├── paycalc-pension.spec.js ← the pension opt-out
│   ├── paycalc-backpay.spec.js ← the lumps in the take-home, and the loan rows
│   ├── paycalc-grades.spec.js ← refused roles, a manager, a promotion, a chosen grade
│   ├── paycalc-layout.spec.js ← how Pay is drawn; the desktop audit (PAY1–PAY12)
│   ├── paycalc-hours-entry.spec.js ← typing hours: commas, minutes, the iPhone keypad
│   ├── paycalc-helpers.js ← shared by the paycalc specs
│   ├── paycalc-cards.spec.js ← the occasional cards against the rest of the page
│   ├── paycalc-premium.spec.js ← the Holiday Pay Premium card
│   ├── paycalc-backpay-parts.spec.js ← the back-pay card's four parts
│   ├── paycalc-same-pounds.spec.js ← THE SAME-£ GUARD: every £ against `fixtures/paycalc-same-pounds.json`, re-recorded only for a reviewed figure change (its header)
│   ├── satin-pages.spec.js ← Satin on every other page, the menu, pop-ups, sign-in and guides
│   ├── satin-states.spec.js ← every state: no paper with nothing on it
│   ├── satin-form.spec.js ← the design guide's sample form, as printed
│   ├── pages.spec.js ← tests that SPAN pages; the `@a11y` `KNOWN_SMALL` baseline only shrinks
│   ├── harness.spec.js ← the browser suite's own tools: what counts as an error, the knobs, a second tab, London time
│   ├── every-page.spec.js ← the release gate's iPhone check: every page, guide and old address opens
│   ├── admin-unsaved-work.spec.js ← leaving Admin with edits, and the kept draft
│   ├── admin-leave-booking.spec.js ← booking leave and absence
│   ├── admin-leave-notice.spec.js ← Admin's 2027 leave notice
│   ├── admin-leave-spare.spec.js ← leave in a Spare week
│   ├── admin-rest-day-swap.spec.js ← leave on a rest day: the swap question
│   ├── admin-leave-records.spec.js ← the Recorded dates list and its deletes
│   ├── admin-saves.spec.js ← saves: slow, revoked, or against a colleague's change
│   ├── admin-undo.spec.js ← Undo after a save or a delete, pressed on the page
│   ├── admin-week-grid.spec.js ← the week grid, Sunday and Christmas rules, bulk bar
│   ├── admin-layout.spec.js ← how Admin is drawn
│   ├── admin-random-steps.spec.js ← steps nobody chose: Save writes what each day showed and nothing else, and unsaved work is never lost without a word
│   ├── admin-helpers.js ← shared by the admin specs
│   ├── clock-box-properties.spec.js ← a clock box under seeded random edits; desktop only
│   ├── operations.spec.js ← who may open Operations, upload cards, attention strip, offline
│   ├── operations-documents.spec.js ← document uploads, Document links
│   ├── operations-reports.spec.js ← App Speed and Usage
│   ├── operations-accounts.spec.js ← Account status, Reset, reset requests, login accounts
│   ├── operations-error-log.spec.js ← the Error Log
│   ├── operations-roster.spec.js ← the weekly roster upload, read to Save
│   ├── operations-roster-random-steps.spec.js ← steps nobody chose in that review: Save writes what each row showed, and never over what changed since
│   ├── operations-al-sheet.spec.js ← the Annual Leave sheet's check
│   ├── operations-al-save.spec.js ← its Save and Undo
│   ├── operations-helpers.js ← shared by the two leave-sheet specs
│   ├── operations-line-move.spec.js ← "Booked leave on a new line"
│   ├── operations-drawing.spec.js ← how Operations is DRAWN: hover, larger text, fold arrows
│   ├── hover.spec.js ← a mouse's hover, page by page
│   ├── press.spec.js ← a press answers, on every control
│   ├── hover-faults.js ← how a hover is read as painted
│   ├── al-sheet-fixture.js ← a sealed leave file built at test time, on invented people served onto the page’s roster
│   ├── line-move-fixture.js ← three invented colleagues moving to a new line
│   ├── settings.spec.js ← Settings
│   ├── time-zone.spec.js ← a phone on another time zone: London's day, and its midday on payday
│   ├── guides.spec.js ← the guide pages
│   ├── glossary.spec.js ← the glossary, from the drawer and a `?` panel
│   ├── newlink.spec.js ← New CEA Link, including who is sent back
│   ├── links-selector.spec.js ← the Links Selector, including who is refused
│   ├── larger-text.spec.js ← every page, guide and pop-up at Android's largest text: nothing cut, off the side or overlapping
│   ├── large-screens.spec.js ← layout faults found on laptops and tablets
│   ├── state-styles.spec.js ← the look of states no other test puts on a page, one row a state
│   ├── responsive.spec.js ← desktop geometry at 1024–1440px
│   ├── iphone-audit.spec.js ← every page on three iPhones, the drawer and sheets open
│   ├── axe.spec.js ← the BLOCKING accessibility gate (`@a11y`)
│   ├── accessibility.spec.js ← what the accessibility audit found that axe cannot see
│   ├── screen-reader.spec.js ← what a screen reader reads on every page
│   ├── csp.spec.js ← the deployed-CSP proof (`npm run test:csp`)
│   ├── visual.spec.js ← visual baselines (`npm run test:visual`). **Report-only in CI: run it before merging a CSS change**
│   ├── print.spec.js ← **paper**: what the print stylesheet does
│   ├── print-visual.spec.js ← a picture of PAPER; report-only
│   ├── visual-harness.js ← the pixel specs' determinism levers
│   ├── visual-webkit.spec.js ← a small baseline set under Safari's engine
│   ├── live.spec.js ← **the DEPLOYMENT HEALTH CHECK** (`npm run test:live`); gates nothing
│   ├── forced-colors.spec.js ← **Windows High Contrast**, from the painted PNG
│   ├── forced-dark.spec.js ← a browser that darkens pages by itself leaves ours alone
│   ├── chosen-colour.spec.js ← a choice is PAINTED in its rule's colour
│   ├── offline.spec.js ← the offline-first paths (`npm run test:offline` only)
│   ├── signed-in.spec.js ← **the REAL Firebase SDK, signed in**, on the emulators (`npm run test:signed-in` only)
│   ├── signed-in-fixtures.js ← that lane's page fixture
│   ├── signed-in-env.mjs ← where its emulators live
│   ├── signed-in-setup.mjs ← its accounts, through the real `setupRosterAuth`
│   ├── playwright.signed-in.mjs ← its config, here so it is not served
│   ├── notice-photos.spec.js ← every notice card photographed (`npm run notice:photos`), not a test lane
│   ├── playwright.notice-photos.mjs ← that run's config, here so it is not served
│   ├── visual-baselines/ ← the committed baseline PNGs
│   ├── dev-server.mjs ← which static server a run uses, and when reusing one is safe
│   ├── server-identity.mjs ← a reused server must prove it is this checkout's
│   ├── flaky-reporter.mjs ← names retry-only passes; fails a PR's run on one
│   ├── touch-projects.js ← `TOUCH_PROJECTS`; imports nothing
│   ├── changed-pages.js ← `E2E_PAGES`: a run told which pages changed opens no others
│   ├── one-file-rule.js ← asked of every browser test: which file took hold of Pay's hours boxes
│   ├── click-once.js ← `clickInView`'s fallback never clicks twice
│   ├── helpers.js ← shared helpers, the session seeders among them
│   ├── satin-density.spec.js ← the space a phone screen spends
│   ├── satin-colour.js ← finds a kind of day or pay shown in grey
│   ├── satin-kinds.js ← finds a part drawn unlike every other of its kind
│   ├── satin-lone.js ← finds a lone word on a line, and a button wider than its words
│   ├── satin-space.js ← finds bare paper
│   ├── satin-words.js ← finds words split, cut off or greyed out
│   ├── satin-states.js ← `STATES`: every state of every page, one opener each
│   ├── satin-residue.js ← finds what a Satin screen still draws the old way
│   ├── satin-type.js ← the type census of a page
│   ├── pdf-sheets.js ← what the print suites read off a PDF
│   ├── notice-flags.js ← every notice the seeders mark done, in ONE list
│   ├── screens.js ← `SCREENS`: every screen a member can be on (the pages, Team View, the guides) in ONE list, with what shows each has drawn; `showScreen` opens one
│   ├── fixtures/ ← recorded figures: paycalc-same-pounds.json
│   └── fixtures.js ← hermetic Firebase for every spec, with CONFIG overrides
├── playwright.config.mjs ← the smoke suite's config; `npm run generate:copies` writes its `testIgnore`
├── playwright.csp.mjs ← config: the deployed-CSP proof
├── playwright.visual.mjs ← config: the Chromium visual baselines
├── playwright.visual-webkit.mjs ← config: the WebKit baselines
├── playwright.live.mjs ← config: the deployment health check
├── playwright.offline.mjs ← config: the offline proof
├── playwright.webkit.mjs ← config: the smoke suite under Safari's engine, not an iPhone
├── package.json ← the npm scripts and dev dependencies
├── .firebaserc · .gitignore · package-lock.json ← the default Firebase project, what is never committed, the root lockfile
├── eslint.config.js ← ESLint, each file in the environment it runs in
├── scripts/
│   ├── app-pages.mjs ← THE ONE LIST OF THE APP'S PAGES, for tests and tools
│   ├── run-tests.mjs ← runs every `node --test` suite: a `describe` that throws while being built **exits 0** without it
│   ├── bump-version.mjs ← `npm run bump next`: takes the next free number and writes `APP_VERSION` in both places
│   ├── version-claims.mjs ← which numbers other branches hold
│   ├── version-conflict.mjs ← the bump's mid-merge conflict rule
│   ├── generate-copies.mjs ← `npm run generate:copies`, THE one generator; its header lists what it writes
│   ├── generate-roster-members.mjs / generate-guide-index.mjs ← build functions/roster-members.json and guide-index.js, for it
│   ├── guide-index-lib.mjs ← how the guides are indexed; THE provisional-marker table
│   ├── generate-file-index.mjs ← this file's module rows and export lines, for it
│   ├── ci-shards.mjs ← THE shard weights of every browser lane
│   ├── generate-sri.mjs ← the Mammoth build's SRI hash (`--apply` patches huddle.js)
│   ├── classic-scripts.mjs / doc-stamps.mjs ← the classic page scripts; the stamped documents and their check
│   ├── module-exports.mjs ← what each module exports, and this file's export format
│   ├── update-ratchets.mjs ← `npm run ratchets:update`: lowers the ratchet tests' figures; `--raise` one, by its rule and with a reason
│   ├── ratchet-rules.mjs ← how those ratchets measure and round
│   ├── audit-functions-deps.sh ← the Functions' production-dependency audit
│   ├── signed-in.mjs ← `npm run test:signed-in`: emulators and accounts, then Playwright
│   ├── test-lanes.mjs ← which lane each suite runs in, from its `// @lane` line
│   ├── shift-clock.mjs ← with `TEST_NOW`, Node runs as if at a later date
│   ├── test-nodeps.mjs ← `npm run test:nodeps`: every suite that needs nothing installed
│   ├── strip-comments.mjs ← takes the comments out of what Hosting publishes (`--line file.js:n` reads an Error Log line)
│   ├── hosting-upload-check.mjs ← refuses to publish anything git does not track
│   ├── make-leave-file.mjs ← STAGE 1 of the leave uploader, run in a session. **Never on a real workbook in CI**
│   ├── xlsx-read.mjs ← just enough .xlsx reading for it; the workbook is untrusted
│   ├── mutate.mjs ← break ONE line, run a command, put it back: required before claiming a guard
│   ├── mutation-sweep.mjs ← `npm run test:mutation`: every manifest entry through mutate.mjs
│   ├── mutation-manifest.mjs ← the WIRING lines that sweep breaks: money, access, naming
│   ├── mutation-guards.mjs ← which test guards each entry, from its `// @guards <id>` line
│   ├── break-report.mjs ← `npm run test:break -- <script>`: which TESTS catch which deliberate fault, in copies outside the tree; `--compare` judges a change to tests
│   ├── break-mutants.mjs ← every simple fault a script can hold, and the report's sums
│   ├── notices.mjs ← `npm run notices`: every one-time notice, and which are live
│   ├── wording-lost.mjs ← `npm run wording:lost`: every word a wording change took off a page; run before a plain-English pass merges
│   ├── repo-files.mjs ← THE ONE LISTING of the repository's files, for a check that reads them all
│   ├── changed-specs.mjs ← the browser tests a pull request changed, for computer Safari
│   ├── tests-for.mjs ← THE answer to “which tests does this change need?” (`npm run test:for`)
│   ├── remove-after.mjs ← `npm run expiries`: every `@removeAfter` tag, soonest first
│   ├── refresh-visual-baselines.mjs ← `npm run test:visual:refresh`: only the failed baselines
│   ├── refresh-baselines-from-pr.mjs ← `npm run test:visual:from-pr <PR>`: the same, from a PR's artifacts
│   ├── typecheck.mjs ← `npm run typecheck`; with no local compiler it REFUSES
│   ├── jsconfig.sw.json ← the service worker's strict type-check
│   ├── firebase-sdk.d.ts ← types for the Firebase SDK's CDN URLs
│   ├── sw-globals.d.ts ← types for the service worker's scope
│   ├── jsconfig.helpers.json ← the shared test helpers' strict type-check
│   └── test-helper-globals.d.ts ← types for the page globals those helpers write
├── jsconfig.json ← the root type-check; its `exclude` list is pinned by typecheck-scope.test.mjs
├── firebase.json ← Hosting: CSP, caching, redirects, emulator ports. **Change the CSP, then `npm run generate:copies`**
├── firestore.rules ← the Firestore security rules
├── storage.rules / firestore.indexes.json ← the Storage rules, and Firestore's composite indexes
└── functions/
    ├── index.js ← the COMPOSITION ROOT, and `parseRosterPDF`. **Its exports ARE the deploy surface: a dropped export is a deleted function**
    ├── documents.js ← the DOCUMENT-AND-NOTIFICATION domain: `getDocumentUrl`, link rotation, create triggers, schedules
    ├── pay-reminder.js ← WHO the pay reminder reaches; documents.js sends it on the cut-off
    ├── pay-cycle.js ← which day IS the pay cut-off
    ├── error-log-notify.js ← sends the Error Log notification, to the master admin's devices only
    ├── error-log-notice.js ← that notification's rules and words
    ├── huddle-ingest.js ← the Power Automate Huddle upload
    ├── huddle-retention.js ← how long a Huddle is kept, and what may be deleted
    ├── auth-endpoints.js ← the ACCOUNT domain: `setupRosterAuth` and `resetMemberPassword`
    ├── account-reads.js ← its two admin READS
    ├── account-lifecycle.js ← the pure rules at the edges of an account's life
    ├── account-rules.js ← claim tiers, leaver orphans, the provisioning audit, sign-in counts
    ├── recovery-codes.js ← one-time codes: the admin gives one, the member sets their own password with it
    ├── member-account.js ← finding one member's account to change, and the bounded steps that follow a change
    ├── recovery-code-rules.js ← what a code is, how it is kept, and when it still works
    ├── reset-request.js ← `requestPasswordReset`, the public doorbell: it resets nothing
    ├── reset-request-rules.js ← its throttle, push window and words
    ├── admin-recipients.js ← WHO a notice for the admin may reach
    ├── push.js ← the web-push TRANSPORT. `sendTargetedPush` **fails closed, never falls back to everyone**
    ├── push-guards.js ← push only to a real push service; delete only a dead subscription
    ├── push-notices.js ← `buildPushPayload`, the ONE payload builder
    ├── roster-parse-helpers.js ← what a roster cell reads as, and every check of the AI's rows and columns
    ├── roster-geometry.js ← where the PDF's OWN GRID says each cell is
    ├── roster-sunday-repair.js ← the Sunday-anchored repair, layer 1 against day drift
    ├── roster-sheet-grade.js ← refuses a roster sheet for another grade than the one chosen
    ├── roster-week-heading.js ← the week the roster SAYS it is for; another week is refused
    ├── roster-grid-read.js ← the week read from the PDF's cells by rule, no AI
    ├── roster-prompt.js ← how the AI reads a roster the grid cannot place
    ├── cell-day-rules.js ← what a roster cell means given WHICH DAY it is in
    ├── roster-other-days.js ← what a cell naming an Other-family day reads as
    ├── auth-identity.js ← a member's NAME → their account's email and default password: the twin of the browser's
    ├── member-identity.js ← which member an ID token speaks for: the server twin of `isMember()`
    ├── request-helpers.js ← the request plumbing every endpoint shares
    ├── caught.js ← the fields a `catch` reads off a thrown value
    ├── region.js ← `REGION`, every function's one region; function-url.js is the browser's half
    ├── web-push.d.ts ← types for `web-push`
    ├── jsconfig.json ← the Functions' strict type-check
    ├── doc-url-core.js ← who may be handed a document URL. It MIRRORS firestore.rules and takes a KIND, never a path
    ├── doc-link-rotation.js ← new keys for every stored document's link (EXC-007)
    ├── london-clock.js ← the London day of an instant, and whole-day sums on ISO dates. **Requires nothing**
    ├── site-watch.js ← tell the MASTER ADMIN's devices when the app's website stops loading, and when it loads again.
    ├── roster-members.json ← GENERATED server-owned names and roles: `npm run generate:copies`
    └── package.json
```

## Every module's exports

What each module exports, one line each — root modules, then `functions/`. **Generated** from the code by
`npm run generate:copies` (`scripts/module-exports.mjs` owns the format); `doc-parity.test.mjs` fails a
stale line. What a module IS is its row in the tree above; its reasoning is its own header and JSDoc.

<!-- exports:start — written by `npm run generate:copies` from the code; never edit by hand -->
- `about-lightbox.js` — `UPDATE_STATUS` · `showUpdateStatus` · `initAboutLightbox` · `wireHeaderLogo`
- `account-calls.js` — `RESET_NOT_SENT` · `buildAccountCalls`
- `admin-al-banner.js` — `createAlBanner`
- `admin-al-projection.js` — `projectAlBooking` · `yearShiftWords` · `leaveYearWords` · `deleteYearWords` · `deleteYearsSaid` · `bookingTally` · `rangeSkippedDays` · `replacedWords` · `rangeSundayCorrections` · `rangeWorkedSundays` · `workedSundayWords` · `workedSundayLine` · `projectAbsenceRange` · `lieuGoesWords` · `alsoNote` · `sundayShiftWords` · `overridesAfterSave` · `figuresTrust` · `projectAlOverage` · `bookingOverage`
- `admin-al-spare-note.js` — `spareShiftNote` · `spareDaysOf` · `spareWeekDaysOf`
- `admin-al-week-save.js` — `planAlLeave` · `weekYearWords` · `planAlWeekSave` · `planAlDelete`
- `admin-al-year.js` — `alFigureYear`
- `admin-al.js` — `initALSection`
- `admin-app.js` — `init`
- `admin-booked-periods.js` — `periodDelete` · `splitAtYearEnd` · `bookedYears` · `pickBookedYear` · `createBookedPeriods`
- `admin-boot.js` — none
- `admin-bulk-apply.js` — `bulkApplyWaitingFor` · `bulkAppliedLine`
- `admin-bulk-bar.js` — `updateBulkSelCount` · `bulkWorkOnScreen` · `resetBulkPills` · `initBulkBar`
- `admin-confirm-bar.js` — `DELETE_ANYWAY` · `createConfirmBar`
- `admin-day-change.js` — `shownValue` · `nowShows` · `stagedDayChanges` · `previewChanges` · `stagedCountWords` · `gridPreviewHtml` · `stagedWords` · `hushWhileTyping`
- `admin-day-pills.js` — `restrictDayPills`
- `admin-deep-link.js` — `NESTED_DEEP_LINKS` · `resolveDeepLink` · `createDayArrival` · `CARD_SCROLL_IN_FLIGHT_MS` · `createDeepLinkLanding`
- `admin-discard-question.js` — `createDiscardQuestion`
- `admin-feedback.js` — `createFeedback`
- `admin-leave-year-save.js` — `setLeaveYear`
- `admin-leave-year.js` — `leftWords` · `leaveYearPanelHtml` · `initLeaveYearPanel`
- `admin-notice.js` — `LEAVE_NOTICE` · `showLeaveNotice`
- `admin-override-coverage.js` — `emptyCoverage` · `withMember` · `withAll` · `hasAuthorityFor` · `coversEveryone` · `replaceMemberSlice` · `mergeCappedRead` · `unreadLine`
- `admin-override-store.js` — `allowanceFiguresState` · `allowanceFiguresHeld` · `whenAllowanceFigures` · `onAllowanceFiguresSettled` · `initOverrideStore` · `whenOverridesReady` · `isOverrideCacheLoaded` · `hasOverrideAuthorityFor` · `OVERRIDES_QUERY_CAP` · `getAllOverrides` · `landWrite` · `coversAllStaff` · `loadFailedFor` · `isTruncated` · `setAllOverrides` · `idsReplacedBy` · `withManualDuplicates` · `deleteChunks` · `whenLoadSettled` · `loadOverrides` · `CHANGED_ELSEWHERE_LINE` · `UNCHECKED_DELETE_LINE` · `staleDeleteVerdict` · `DELETE_REFUSED` · `deleteFailureLine` · `asShown` · `commitIfUnchanged` · `deleteIfUnchanged` · `commitChecked` · `LEAVE_YEAR_CHANGED_LINE` · `ensureMemberLoaded`
- `admin-overrides.js` — `PILL_TYPES` · `renderTable` · `resetTableMemberFilter` · `renderWeekGrid` · `updateWeekNavLabel` · `updateSaveBtn` · `resetBulkPills` · `_hasStagedEdits` · `setSaveInFlight` · `isSaveInFlight` · `sendAlone` · `sendingDays` · `getAllOverrides` · `whenOverridesReady` · `hasOverrideAuthorityFor` · `loadOverrides` · `ensureMemberLoaded` · `buildMemberDateMap` · `initOverrides` · `writeBlock` · `refusedLine` · `executeSave` · `recordRangeOverrides` · `formatDisplay`
- `admin-own-write.js` — `initOwnWrite` · `ownWriteRowAction` · `syncWeekAfterOwnWrite` · `clearedDaysLine` · `withClearedDays`
- `admin-period-dates.js` — `addDays` · `isRestGap` · `fmtPeriodDate` · `fmtPeriodRange` · `formatDisplay` · `namedDays` · `keepWholeParts` · `keepWholeHtml` · `tuckStops` · `retryButtonHtml` · `receiptListNode`
- `admin-period-delete.js` — `createPeriodDelete`
- `admin-range-booking.js` — `createRangeBookingSection`
- `admin-rangepicker.js` — `getDateRange` · `buildRangePicker`
- `admin-save-receipt.js` — `dayWords` · `changeWords` · `hiddenAbsenceWords` · `leftAloneWords` · `leaveYearsSaid` · `buildSaveReceipt`
- `admin-saved-changes-render.js` — `savedChangeCardHtml` · `unreadListHtml` · `staleListHtml` · `emptyListHtml` · `nobodyChosenHtml` · `listCountText` · `monthLabel`
- `admin-saved-changes.js` — `initSavedChanges` · `resetTableMemberFilter` · `renderTable`
- `admin-shift-rules.js` — `MAX_SHIFT_MINS` · `LIMIT_WORDS` · `canOverride` · `parseMinutes` · `effectiveEndMins` · `constrainingTime` · `checkShiftRules` · `checkDaysInARow` · `overrideHeadline` · `ifItIsRight` · `weekStepTarget` · `weekStepAllowed` · `weekSunday` · `sameWeek` · `checkDayRules`
- `admin-shift-types.js` — `TYPES` · `PILL_TYPES` · `pillName` · `typePillHtml` · `WORKED_OVERRIDE_TYPES` · `rowValueText`
- `admin-sick.js` — `initSickSection`
- `admin-time-inputs.js` — `initTimeInputs`
- `admin-tips.js` — `CARD_TIPS`
- `admin-undo.js` — `undoPlan` · `undoneWords` · `undoFailure` · `createUndo`
- `admin-week-collect.js` — `USE_A_LEAVE_DAY` · `restDayWarning` · `REST_DAY_WAITING` · `restDayRefusal` · `collectWeekRows`
- `admin-week-editor.js` — `initWeekEditor` · `_hasStagedEdits` · `openAskedDay` · `shortWeekLabel` · `updateWeekNavLabel` · `buildWeekGridInto` · `renderWeekGrid` · `setSaveInFlight` · `keepSending` · `isSaveInFlight` · `sendAlone` · `sendingDays` · `updateSaveBtn`
- `admin-week-head.js` — `initWeekHead` · `foldBulkBar`
- `admin-week-plan.js` — `shiftsAround` · `weekPlan`
- `admin-week-row-state.js` — `drawnDays` · `rosteredWords` · `_syncOtherRdwWarn` · `_syncOtherSpareMode` · `_activateRow` · `warnRestDay` · `_syncOverwriteBadge` · `prefillRow` · `askRow` · `_deactivateRow` · `isStagedRow` · `readRowDraft` · `applyRowDraft` · `readWeekDraft` · `sendingEntries` · `keptWeekDraft` · `unsavedWeekDraft` · `applyWeekDraft`
- `admin-week-save-flow.js` — `createWeekSave`
- `admin-week-swipe.js` — `initAdminWeekSwipe`
- `al-allowance-figures.js` — `ALLOWANCE_YEARS` · `ALLOWANCE_MAX` · `allowanceDocId` · `LEAVE_SHEET` · `allowanceRow` · `storedAllowance` · `setAllowanceFigures` · `withStoredAllowance` · `allowanceEntry` · `parseAllowanceEntry` · `undoAllowanceStep` · `clearAllowanceFigures`
- `al-allowance-read.js` — `ADMIN_YEARS` · `ALLOWANCES_CACHED` · `readAllowanceRows` · `requireAllowanceFigures` · `loadAllowanceFigures`
- `al-allowance-state.js` — `scopeKey` · `createAllowanceKnowledge` · `allowanceState` · `allowanceHeld` · `readAllowances` · `whenAllowanceKnown` · `onAllowanceSettled` · `resetAllowanceKnowledge` · `allowanceSheetLine`
- `al-contract.js` — `allowanceRole` · `dispatcherBaseAL` · `dispatcherLieuDays` · `gradeAllowance` · `getALEntitlement`
- `al-entitlement.js` — `entitlementFor` · `allowanceSource` · `boxingDayLieuYear` · `boxingDayLieuIn` · `allowanceYearsReached` · `lowersAllowance` · `consumesEntitlement` · `SPARE_WEEK_MAX_DAYS` · `spareUnderneath` · `rosteredSpareDay` · `spareWeekDays` · `costsWithoutSpareCap` · `countedAlDates` · `alPosition` · `balanceFace` · `leaveYearChoices` · `dispatcherBreakdown` · `entitlementNote` · `winningEntriesOfType` · `isWorkingDate`
- `al-leave-compare.js` — `DAY_STATES` · `NEEDS_A_LOOK` · `COUNT_KEYS` · `REMOVAL_VERDICTS` · `TIMED_SHIFT` · `leaveRecordability` · `removalVerdict` · `comparePerson` · `compareLeaveFile`
- `al-leave-file.js` — `LEAVE_FILE_FORMAT` · `LEAVE_FILE_VERSION` · `LEAVE_FILE_MAX_AGE_DAYS` · `LEAVE_FILE_MAX_BYTES` · `GRADES` · `FOUND_IN` · `NOT_IMPORTED_REASONS` · `canonicalJson` · `leaveFileDigest` · `sealLeaveFile` · `isRealIsoDate` · `isSundayIso` · `isChristmasIso` · `leaveFileAgeDays` · `londonDayOf` · `paidByYearBefore` · `leaveYearDue` · `usedRow` · `personSums` · `readLeaveFile` · `validateLeaveFile` · `describeRefusal`
- `al-leave-log.js` — `LOG_MAX_DAYS` · `LOG_MAX_ALLOWANCES` · `HELD_STATES` · `uploadLogYears` · `oldestKeptLogYear` · `logBegan` · `saveStart` · `judgeUploads` · `logCounts` · `changedDays` · `logLists` · `landedAllowances` · `landedWrites` · `logFields` · `planUndo`
- `al-leave-plan.js` — `oldestSaveableYear` · `ANSWERS` · `ABSENCE_ANSWERS` · `SHIFT_ANSWERS` · `REPLACED_ANSWERS` · `WRITING_ANSWERS` · `ANSWERS_BY_KIND` · `LEAVE_TYPE` · `SHIFT_TYPE` · `dayKey` · `parseDayKey` · `writableDate` · `removableDate` · `questionsFor` · `questionKinds` · `carryAnswers` · `isReplacedQuestion` · `isAbsenceQuestion` · `isShiftQuestion` · `planPerson` · `removeFor` · `writeFor` · `writesFor` · `saveParts` · `saveTotals` · `recordsAfter` · `withinLastYear` · `januaryDays` · `saveRefusal`
- `al-leave-save.js` — `CACHED_READ` · `refuseCached` · `readMemberRecords` · `readUploadLogs` · `STORE_UNLOADED` · `LOG_UNREAD` · `adminStore` · `preloadSaveStore` · `mayHaveLanded` · `saveLeavePlans` · `newUploadLogId` · `writeUploadLog` · `clearBefore` · `pruneUploadLogs` · `undoUpload`
- `al-leave-words.js` — `dayLabel` · `sheetWords` · `patternWords` · `drawnWords` · `appWords` · `leftWords` · `figuresLine` · `personNotes` · `chipsFor` · `totalsEntries` · `reasonWords` · `CARD_WORDS` · `REMOVAL_WORDS` · `ROSTER_WEEK_ASKED` · `removalNote` · `REMOVAL_CHECK_ONLY` · `ASKED_CHECK_ONLY` · `SWAP_CHECK_ONLY` · `NEWER_NOT_ASKED` · `REPLACED_CHECK_ONLY` · `beyondHeadWords` · `checkedWords` · `overallWords` · `oldWords` · `unplacedWords` · `appOnlyWords` · `moreDaysWords` · `notComparedWords` · `ageWords` · `SAVE_WORDS` · `januaryWords` · `questionWords` · `absenceQuestionWords` · `shiftQuestionWords` · `replacedQuestionWords` · `confirmWords` · `afterWords` · `stillDiffersWords` · `unansweredWords` · `saveButtonWords` · `allowanceSetWords` · `answeredNoWords` · `savingWords` · `refusalWords` · `savedCounts` · `receiptWords` · `saveReceipt` · `leftFreeWords` · `keptAbsenceWords` · `keptShiftWords` · `keptReplacedWords` · `lastSaveWords` · `undoConfirmWords` · `undoneWords`
- `al-line-move-save.js` — `planMove` · `readMoveRecords` · `saveMove` · `undoMove`
- `al-line-move-words.js` — `MOVE_WORDS` · `KIND_WORDS` · `tileDates` · `movingWords` · `rowWords` · `headline` · `holidayWords` · `allowanceWords` · `movePills` · `saveWords` · `savedWords` · `keptWords` · `undoAsk` · `undoneWords` · `changedWords` · `clerksList`
- `al-line-move.js` — `lineMovesToCheck` · `withoutMove` · `lineMoveFor`
- `al-swapped-days.js` — `swapDecisionDates` · `restDayLeaveDates` · `replacedTypeForSwap` · `replacedTypeOnWrite` · `ABSENT` · `absenceHiddenDates` · `rangeWriteDates`
- `analytics-client.js` — `refuseCachedRead` · `buildAnalyticsClient`
- `app-version.js` — `APP_VERSION`
- `auth-identity.js` — `normaliseSurname` · `nameToEmail` · `surnamePassword` · `credentialCandidatesFor` · `isPasswordMigrated` · `PW_FORCE_ASK` · `MIN_PASSWORD_LENGTH` · `validateNewPassword` · `newPasswordProblemField` · `PASSWORD_UNCONFIRMED` · `passwordChangeFailure` · `isCredentialRejection` · `sessionPredatesReset` · `resetAtFromRestDoc` · `isRestThrottled` · `isRestCredentialRejection`
- `auth-policy.js` — `DECISIONS` · `PAGE_POLICIES` · `requirePageAuth` · `rolesFor` · `isNormalCeaContract` · `canOpenNewlink` · `canOpenSelector` · `navGatesFor` · `requirePage`
- `auth-state-core.js` — `AUTH_STATUSES` · `INITIAL_STATE` · `reduceAuthState`
- `auth-state.js` — `getAuthSnapshot` · `dispatchAuth` · `_resetAuthStateForTest`
- `calendar-about.js` — `calendarShownLine` · `initCalendarAbout` · `initTeamTips`
- `calendar-access-core.js` — `noticeAudienceAllows` · `personalActionsAllowed` · `decideAccess` · `heldLockReason` · `noAnswerKind`
- `calendar-access-state.js` — `hasCalendarAccess` · `grantNumber` · `setCalendarAccess` · `onCalendarAccess`
- `calendar-access.js` — `calendarAccessReady` · `calendarAuthReady` · `_resetPageForTest` · `getAccessType` · `finishSignIn` · `handleAccessLost` · `initCalendarAccess`
- `calendar-al-lightbox.js` — `initCalendarLightboxes`
- `calendar-app.js` — none
- `calendar-data-state.js` — `SAVED_COPY_WORDS` · `withheldWords` · `monthKey` · `noteKnowledge` · `noteCheckFailed` · `STALE_MONTH_MS` · `forget` · `knowledgeOf` · `worstKnowledge` · `decideDisplay` · `showsRoster`
- `calendar-day-sheet.js` — `SHEET_GAP_PX` · `liftFor` · `liftDayAboveSheet` · `daySheetKind` · `refocusDay` · `sayToday`
- `calendar-doc-access.js` — `hasDocumentAccess` · `onDocumentAccess` · `documentAccess` · `_clearDocumentSubscribersForTests`
- `calendar-doc-tap.js` — `followDocTaps`
- `calendar-doc-viewer.js` — `initDocViewer`
- `calendar-drawer.js` — `calendarDrawerOptions` · `wireCalendarDrawer` · `rewireCalendarDrawer`
- `calendar-first-grant.js` — `createFirstGrant`
- `calendar-huddle-viewer.js` — `wrapTables` · `initHuddleViewer`
- `calendar-initial-fetch.js` — `initInitialFetch`
- `calendar-keyboard.js` — `initCalendarTooltip` · `initCalendarKeyboard` · `initCalendarShortcuts`
- `calendar-legend.js` — `legendVisibility` · `onDispatcherRosterIn` · `legendShown` · `createLegend`
- `calendar-lock-cards.js` — `initLockCards` · `signInInFlight` · `afterSignInSettles` · `dismissSignInForm` · `showSignInPanel` · `SIGN_IN_UNAVAILABLE_LINE` · `NO_CONNECTION_RETRY_MS` · `showNoConnectionPanel` · `showMemberPanel`
- `calendar-lock-slot.js` — `mountLockCard` · `unmountLockCard` · `snapshotInSlot` · `lockCardId` · `armSkeleton` · `showBootSkeleton` · `setWorkspaceHidden`
- `calendar-member-messages.js` — `staleMemberLine` · `showStaleMemberBanner` · `showFirstRunPrompt`
- `calendar-member.js` — `takeStaleMemberName` · `getDefaultMemberIndex` · `isFirstRun` · `getSelectedMemberIndex` · `rebaseSelectionOnSignIn` · `_resetSelectionFallbackForTest` · `saveSelectedMember` · `populateTeamMemberDropdown` · `getCurrentMember` · `validateTeamMembers`
- `calendar-month-head.js` — `ghost` · `placeMonthControls` · `initMonthHeads`
- `calendar-month-jump.js` — `initMonthJump`
- `calendar-month-nav.js` — `monthPageTitle` · `monthAtBoundary` · `adminDateFor` · `payMonthFor` · `updateNavButtonState` · `paintEndButton` · `pulseToday` · `announceMonthChange`
- `calendar-notice-list.js` — `CALENDAR_NOTICES` · `REVISED_RECORDS`
- `calendar-notices.js` — `readNoticeAgain` · `initCalendarNotices`
- `calendar-notif-prompt.js` — `initNotifPrompt`
- `calendar-overrides.js` — `SERVED_FROM_CACHE` · `READ_SUPERSEDED` · `rosterOverridesCache` · `hasOverrideAccess` · `setOverrideAccessLostHandler` · `_initialFetchInProgress` · `setInitialFetchInProgress` · `firstLoadHolds` · `addFetchedMonths` · `clearFetchedMonth` · `releaseFirstLoadMonths` · `monthAnsweredAt` · `releaseStaleMonths` · `oweRecheck` · `issueReadTicket` · `answerStillWanted` · `_monthSlices` · `fetchOverridesForRange` · `fetchOverridesForRangeFromCache` · `ensureOverridesCached` · `getShiftTypesInMonth`
- `calendar-own-copy.js` — `ownCopyWindow` · `ownMonthsToStore` · `createOwnCopy`
- `calendar-period-numbers.js` — `KINDS` · `payslipsAt` · `sumDays` · `whenIs` · `weeksOf` · `periodNumbers` · `yearNumbers` · `hoursText` · `hoursSaid` · `daysText` · `heroLabel` · `soFarLine` · `untimedLine` · `christmasLine` · `freeLeaveLine`
- `calendar-period-sheet.js` — `openPeriodSheet`
- `calendar-redraw.js` — `GESTURE_POLL_MS` · `START_STAGES` · `createRedrawScheduler`
- `calendar-renderer.js` — `dayMarkers` · `markDay` · `weekContext` · `isAwayFromNow` · `createCalendarHeader` · `dayCellParts` · `dayCellName` · `createDayCell` · `cellFace` · `drawCellFace` · `getSwipeDirection` · `RENDER_FAILED_WORDS` · `buildRenderErrorPanel` · `setSnapshotSource` · `monthOnScreen` · `buildCalendarContainer` · `rovingCellFor`
- `calendar-snapshot.js` — `MAX_AGE_MS` · `MONTHS_BEFORE` · `MONTHS_AFTER` · `inWindow` · `clearSnapshot` · `readSnapshot` · `readLeaveBalance` · `saveLeaveBalance` · `sweepRetiredLeaveKeys` · `snapshotMonth` · `saveSnapshotMonths`
- `calendar-state.js` — `BROWSED_MONTH_KEPT_MS` · `getDisplayMonth` · `getDisplayYear` · `getLinkedDate` · `setDisplayMonth` · `setDisplayYear` · `rebaseMonthOnSignIn` · `changeDisplay` · `addMonths` · `watchLocalDate` · `persistViewedMonth`
- `calendar-swipe-hint.js` — `initSwipeHint` · `dismissSwipeHint`
- `calendar-swipe.js` — `isSwipeCooldown` · `isSwipeGestureActive` · `abandonPendingGesture` · `initSwipeHandler`
- `calendar-team-chrome.js` — `applyTeamViewChrome`
- `calendar-team-onwith.js` — `dayOf` · `cardDate` · `isPastDay` · `ONWITH_WEEKS_AHEAD` · `lastOfferedDay` · `onWithOffered` · `colleaguesOf` · `rolesInOrder` · `noOverlapWords` · `secondColumnFrom` · `buildOnWithCard`
- `calendar-team-view.js` — `initTeamView`
- `calendar-team-week.js` — `getSunday` · `weekStartForMonth` · `weekAfterDateChange` · `getTeamWeekDates` · `teamWeekLabelPieces` · `formatTeamWeekLabel`
- `calendar-tips.js` — `CARD_TIPS`
- `card-collapse.js` — `scrollMotion` · `redrawInPlace` · `goToAnswer` · `initCardCollapse` · `markFoldedRows` · `goToCard` · `openCard` · `placeOnPage` · `bringsPlace` · `hasPlace` · `openPlaceHere` · `landOnPlace` · `openCardNamedByHash`
- `christmas-leave.js` — `CHRISTMAS_LEAVE_FROM_YEAR` · `isChristmasLeaveDay` · `isChristmasDueByPattern` · `isChristmasClosureDate` · `isUncountedChristmasLeave` · `isChristmasWorkRecord` · `allowanceForBoxingDay` · `boxingDayForAllowance` · `allowanceYearsOf` · `boxingDayLieuDays` · `dayShown` · `resolveDayShift` · `dayKindOn` · `christmasLeaveDates` · `christmasLeaveByYear` · `christmasDueLine` · `boxingDayWorkedLine` · `christmasLeaveLine`
- `claim-retry.js` — `isClaimRetryable` · `isAccessFailure` · `runWithClaimRetry` · `* from ./write-gate.js` · `* from ./own-writes.js` · `NO_SERVER_CODES` · `saveFailureMessage` · `failureAdvice` · `writeFailureLine` · `abandonOnSignOut` · `runWatchedClaimRetry` · `watchIdentityLoss`
- `client-errors.js` — `ERROR_CAPS` · `shouldReport` · `CLIENT_ERROR_RETENTION_MS` · `isResolvedErrorExpired` · `expiredResolvedIds` · `orderClientErrors` · `DIAGNOSTIC_PREFIX` · `isDiagnosticEntry` · `capUnresolvedErrors` · `groupClientErrors` · `groupSeenLine` · `isMidLoadUpdateError` · `errorContext` · `parseErrorContext` · `errorPageId` · `deviceLabel`
- `clock-input.js` — `isClockTime` · `formatClockInput` · `finaliseClockInput` · `noteClockBoxBefore` · `shapeClockBox` · `shapeClockBoxInPlace` · `settleClockBox` · `clockTextStatus` · `readClockBox` · `timePairError` · `composeTimedValue`
- `date-format.js` — `DAY_NAMES` · `DAY_NAMES_FULL` · `MONTH_ABB` · `MONTH_NAMES` · `NO_DATE` · `formatDayMonth` · `formatDayMonthYear` · `formatWeekdayDate` · `printedStamp` · `londonClock` · `formatClock` · `printedNow` · `londonDate` · `londonNow` · `formatISO` · `parseISODate` · `isSunday` · `sundayOf` · `msToNewDay` · `isSameDay`
- `date-picker.js` — `monthCells` · `openDatePicker` · `initDatePickers`
- `display-mode.js` — `isStandalone` · `isIOS` · `canInstall`
- `doc-dates.js` — `DOC_DATE_KEYS` · `recordDocDate` · `noteUploaded` · `HUDDLE_NEXT_DAY_FROM_HOUR` · `HUDDLE_FLOW_UPLOADER` · `huddleForDate` · `huddleReplaceQuestion` · `docDate` · `HUDDLE_FORM_KEY` · `recordHuddleForm` · `huddleOpensAsFile` · `docDateLabel` · `checkLatest`
- `doc-retention.js` — `pruneOldDocs`
- `doc-upload.js` — `MAX_UPLOAD_MB` · `docUploadInFlight` · `isPdfFile` · `initDocUploadCard`
- `doc-viewer-common.js` — `docWords` · `openDocFile` · `savedCopyNote` · `signInButton` · `takeCarriedTap` · `carryTapAcrossUnload` · `consumeHashEntry`
- `document-url.js` — `DOCUMENT_URL_ENDPOINT` · `DOCUMENT_URL_TIMEOUT_MS` · `requestSignedDocumentUrl`
- `documents-client.js` — `assertFileSignature` · `buildDocumentClient`
- `drawer-drag.js` — `DRAWER_SLOP_PX` · `drawerGesture` · `drawerDragOutcome` · `wireDrawerDrag`
- `email-utils.js` — `isValidEmail` · `CONTACT_EMAIL_MAX` · `isChilternWorkEmail` · `emailMayBeAnyDomain` · `contactEmailProblem` · `contactEmailProblemWords` · `workEmailLocalPart` · `workEmailFrom`
- `error-reporter.js` — `MAX_ERRORS_PER_LOAD` · `ERROR_LIMIT_MESSAGE` · `initErrorReporter` · `_resetReporterForTest`
- `feedback-line.js` — `holdFeedback` · `fadeFeedback`
- `fetch-timeout.js` — `FETCH_TIMEOUT_CODE` · `FETCH_ABORTED_CODE` · `DEFAULT_FETCH_TIMEOUT_MS` · `fetchWithTimeout` · `fetchBytesWhileArriving` · `isFetchTimeout` · `serverError` · `serverAnswer` · `serverRefusal`
- `file-drop.js` — `nameChosenFile` · `acceptFileDrops`
- `fip-guide.js` — none
- `firebase-client.js` — `db` · `collection` · `query` · `where` · `orderBy` · `limit` · `getDocs` · `getDocsFromCache` · `getDoc` · `onSnapshot` · `setDoc` · `deleteDoc` · `doc` · `serverTimestamp` · `writeBatch` · `runTransaction` · `COLLECTIONS` · `isSafeStorageUrl` · `resolveDocumentOpenUrl` · `auth` · `authBootstrap` · `authReady` · `currentUserAfterBoot` · `signInWithEmailAndPassword` · `signOut` · `onAuthStateChanged` · `withClaimRetry` · `writeWithClaimRetry` · `whenOwnWritesSent` · `whenOwnWritesSentFor` · `normaliseSurname` · `nameToEmail` · `uploadHuddle` · `uploadCircular` · `uploadNewsletter` · `getLatestCircular` · `getLatestNewsletter` · `getLatestHuddle` · `getHuddleFiledOn` · `subscribeToLatestHuddle` · `currentAuthUid` · `savePushSubscription` · `deletePushSubscription` · `getStaffContact` · `saveStaffContact` · `deleteStaffContact` · `getAllStaffContacts` · `getPasswordStatus` · `probeResetAtMs` · `savePasswordSetAt` · `getAllPasswordStatus` · `reauthenticateWithPassword` · `changeOwnPassword` · `resetMemberPassword` · `issueRecoveryCode` · `redeemRecoveryCode` · `getAccountSetupGaps` · `requestPasswordReset` · `fetchSignedDocumentUrl` · `getSignInStats` · `getResetRequests` · `clearResetRequest` · `trustedNow` · `logClientError` · `getClientErrors` · `resolveClientError` · `recordPageView` · `recordActiveAccount` · `recordPerfSample` · `getPerfStats` · `getUsageStats`
- `function-url.js` — `FUNCTIONS_BASE` · `functionUrl`
- `glossary.js` — `GLOSSARY_GROUPS` · `GLOSSARY` · `glossaryLabel` · `stem` · `findInGlossary` · `GLOSSARY_TITLE` · `mentionsGlossaryTerm`
- `guide-back.js` — none
- `guide-chips.js` — none
- `guide-index.js` — `GUIDE_INDEX`
- `guide-print.js` — none
- `guide-search.js` — `foldWords` · `tokeniseText` · `ALSO_MEANS` · `searchGuideIndex`
- `html-utils.js` — `escapeHtml`
- `huddle-table-grid.js` — `firstColumnMask`
- `huddle.js` — `initHuddleUpload`
- `install-notice.js` — `installNoticeFor`
- `install-prompt.js` — `installRoute` · `promptInstall` · `yieldToInstallNotice` · `releaseInstallNoticeYield` · `retireInstallStrip` · `installNoticeHasTheVisit` · `initInstallPrompt`
- `last-error.js` — `noteLastError` · `lastErrorLine` · `_resetLastErrorForTest`
- `leave-year.js` — `LEAVE_YEAR_CHOICE` · `LEAVE_YEAR_FROM` · `leaveYearChoiceEnabled` · `isValidLeaveYear` · `carriedFrom` · `leaveYearOf` · `nextLeaveYear` · `canChooseLeaveYear` · `offeredJanuaries` · `carryLine`
- `links-selector-app.js` — `init`
- `links-selector-boot.js` — none
- `links-selector-core.js` — `FIRST_MONTH` · `LAST_MONTH` · `startDate` · `lineOn` · `dayOn` · `movedOn` · `mineName` · `rosterDayOn` · `isCoverLine` · `lineOptions` · `monthLines` · `shiftTypesInMonth` · `tableRows` · `shiftTypesInYear` · `countedDates` · `dayTotals` · `totalsWords` · `totalsRows` · `hasBlankDays` · `inRange` · `stepMonth` · `openingMonth` · `initialChoice` · `ignoredWords` · `VIEW_PARAM` · `MONTH_VIEW` · `YEAR_VIEW` · `MINE_VIEW` · `MONTH_PARAM` · `monthParam` · `parseMonthParam` · `choiceQuery` · `WEEK_WHY` · `preferenceAsk`
- `links-selector-render.js` — `buildSelectorMonth` · `buildSelectorTable` · `buildSelectorYear`
- `links-selector-tips.js` — `CARD_TIPS`
- `login-code.js` — `codeProblem` · `codeRefusal` · `wireCodeMode`
- `login-core.js` — `SIGN_IN_GIVE_UP_MS` · `runNamedSignIn` · `isAboutLinkAllowed` · `resetRequestFailureLine` · `holdPasswordMarker` · `releasePasswordMarker` · `SHARED_SCREEN` · `signInAboutFor`
- `login-markup.js` — `RESET_BTN_LABEL` · `HAVE_CODE_LABEL` · `overlayHtml`
- `login-overlay.js` — `runNamedSignIn` · `isAboutLinkAllowed` · `resetRequestFailureLine` · `signInDeps` · `dismissLoginOverlay` · `initLoginOverlay`
- `ls.js` — `lsGet` · `lsSet` · `lsDel` · `lsSetVerified` · `lsMove` · `lsDelVerified` · `lsGetChecked` · `lsSetBothVerified` · `lsAvailable` · `lsKeys` · `lsKeysChecked` · `requestPersistentStorage`
- `nav-bell.js` — `wireNavBell`
- `nav-destinations.js` — `NAV_PAGES` · `pageName` · `NAV_INFORMATION` · `NAV_TRAVEL_SITES` · `NAV_GUIDES` · `SECTION_MODS` · `PILL_GATES` · `visiblePills`
- `nav-drawer-lightboxes.js` — `FOCUS_DELAY_MS` · `createDrawerLightboxes`
- `nav-guide-fold.js` — `wireGuideFold` · `wireSearchBox`
- `nav-latest-doc.js` — `createLatestDocOpener`
- `nav-panel-markup.js` — `injectNavPanel`
- `nav-panel.js` — `resetNavPanel` · `initNavPanel`
- `nav-places.js` — `PAGE_WORDS` · `NAV_PLACES` · `MENU_ROWS` · `MENU_BUTTONS` · `placesFor` · `inOrder`
- `nav-rail.js` — `isNavRail` · `menuStands` · `setNavRail`
- `nav-search-match.js` — `FILLER` · `readQuery` · `matchPlaces` · `matchGlossary` · `slipsApart` · `searchApp` · `searchStatusText`
- `nav-search.js` — `initNavSearch`
- `newlink-app.js` — `init`
- `newlink-boot.js` — none
- `newlink-config.js` — `START_DAY` · `START_DAY_CONFIRMED` · `STARTS` · `linkStarted` · `startQualifier` · `weekToStart` · `weeksDecided` · `TIMETABLE_STARTS` · `CONTACT` · `CONTACT_ROLE` · `PREFERENCE_TO` · `PREFERENCE_LAST_DAY` · `CHOSEN` · `pageLine` · `FOR_WHOM` · `refusalWords` · `chosenProposal` · `PACK_BASE` · `FILM`
- `newlink-data.js` — `COLUMNS` · `DIFFERS` · `DIFFER_RULE` · `PERSONAS` · `NOTES` · `PACK`
- `newlink-guide.js` — `GUIDE_FOR` · `CHANGES` · `GUIDE_GISTS` · `guidePersonas` · `newShiftTimes` · `TODAY_TIMES`
- `newlink-proposals.js` — `DAYS` · `DAY_SHORT` · `DAY_LONG` · `ROTATING_LINES` · `isCoverWeek` · `startMinutes` · `classifyShift` · `PROPOSALS` · `proposalDisplayName` · `proposalsAtoZ`
- `newlink-render.js` — `SELECTOR_URL` · `selectorHref` · `designName` · `aToZ` · `FOR_ALL_THREE` · `startsWords` · `renderStatus` · `renderChanges` · `renderList` · `renderDiffers` · `ifYou` · `renderFigures` · `figuresKey` · `renderPersonas` · `renderPersonaChips` · `dutyKind` · `renderWeeks` · `renderAllWeeks` · `renderWeeksKey` · `renderSheetNote` · `renderWeeksTabs` · `renderDays` · `fileRow` · `renderFilmParts` · `filmRow` · `renderPack` · `glanceFile` · `personaStatus` · `weeksStatus` · `weeksTitle`
- `newlink-tips.js` — `CARD_TIPS`
- `newsletter-recency.js` — `NEWSLETTER_RECENT_DAYS` · `NEWSLETTER_LATEST_KEY` · `isoDayNumber` · `isRecentIssue` · `latestNewsletterDate` · `newsletterInMenu` · `recordLatestNewsletter` · `DOC_DATES_CHANGED` · `announceDocDates`
- `notice-archive.js` — `noticeDateInFull` · `dayHasPassed` · `archiveNotice` · `reviseArchivedNotice` · `readArchivedNotices` · `READ_AGAIN_IDS` · `noticeReadsAgain` · `READ_AGAIN_PARAM` · `readAgainHref`
- `notice-card.js` — `runsOf` · `noticeCardHtml` · `mountNoticeCard`
- `notice-engine.js` — `currentRun` · `noticeIsDue` · `noticeCard` · `afterTheClose`
- `notice-photo-viewer.js` — `initNoticePhotoViewer`
- `notif-card-core.js` — `homeScreenLabel` · `punctuateKinds` · `STILL_ASKING_LINE` · `ENABLE_FAILED_LINE` · `DISABLE_FAILED_LINE` · `notifCardWords`
- `notif-card.js` — `initNotificationsCard`
- `notif.js` — `notifOffByChoice` · `notifSupported` · `getNotifState` · `peekNotifState` · `enableNotifications` · `disableNotifications` · `releaseDevicePush`
- `number-utils.js` — `parseSmartFloat` · `moneyTextReads` · `moneyTextComplete` · `parseSmartFloatOrNull` · `parseAmountOrNull`
- `old-address.js` — `cameFromOldAddress` · `payFiguresArrived` · `answeredOldAddress`
- `operations-account-row.js` — `createRowLedger` · `say` · `sayEmail` · `REMOVE_WORDS` · `nextAct` · `paintCode` · `paintRemove` · `buildAccountRow`
- `operations-account-setup.js` — `initAuthSetup`
- `operations-accounts.js` — `initAccountStatus` · `requestRemedy` · `createResetRequests`
- `operations-al-save.js` — `alSaveWorking` · `alSaveUnsaved` · `forgetReview` · `el` · `finishPendingLog` · `createReview`
- `operations-al-sheet.js` — `alSheetBusy` · `alSheetUnsaved` · `initAlSheetCard`
- `operations-app.js` — `init`
- `operations-attention.js` — `ATTENTION_CATALOGUE` · `attentionBadge` · `buildAttentionItems` · `allClear` · `reportLoginAccounts` · `withdrawLoginAccounts` · `createAttentionStrip`
- `operations-boot.js` — none
- `operations-code.js` — `codeQuestion` · `codeFailure` · `codeGiven` · `showCode`
- `operations-doc-links.js` — `ROTATE_LINKS_URL` · `docLinksRequestInFlight` · `requestLinkRotation` · `describePreview` · `describeResult` · `checkFailure` · `runFailure` · `initDocLinksCard`
- `operations-doc-uploads.js` — `initDocumentUploadCards`
- `operations-email-form.js` — `focusWasHere` · `formState` · `unsavedIn` · `createEmailForm`
- `operations-errors.js` — `initErrorLog` · `errorChipText` · `resolvedLine`
- `operations-line-move.js` — `lineMoveBusy` · `lineMoveUnsaved` · `initLineMoveCard`
- `operations-reports.js` — `keepPlace` · `PRIVACY_FOOTER` · `PAGE_META` · `OPEN_META` · `metaFor` · `reportHeading` · `STAFF_PAGE_IDS` · `popularityRows` · `cardLoadError` · `retryIfFailed` · `monthToggle` · `monthLabel` · `relativeTime`
- `operations-reset.js` — `LOST_PHONE` · `resetQuestion` · `isMarkup` · `endpointSentence` · `isSignInRefusal` · `answeredLine` · `resetFailure` · `resetOutcome`
- `operations-roster-upload.js` — `rosterUploadWork` · `MAX_ROSTER_PDF_MB` · `PARSE_ABORT_MS` · `PARSE_EXPECTED_MS` · `parseFailureLine` · `statusFailureLine` · `fetchOverridesForWeek` · `initRosterUpload`
- `operations-speed.js` — `initPageSpeedCard`
- `operations-status-chips.js` — `DOC_CHIP_IDS` · `ACCOUNTS_CHIP_ID` · `circularWeekStart` · `docChip` · `accountsChip` · `initStatusChips`
- `operations-tips.js` — `NEWSLETTER_CARD` · `CARD_TIPS`
- `operations-usage.js` — `initUsageCard`
- `other-day.js` — `isRestShift` · `OTHER_FLAVOURS` · `OTHER_RDW_DEFAULT_MINS` · `OTHER_DAY_KINDS` · `CLOCK_RANGE` · `isOtherValue` · `parseOtherValue` · `composeOtherValue` · `resolveOtherPay`
- `overflow-hint.js` — `watchOverflowHint`
- `overlay-fade.js` — `fadeOutOverlay`
- `overlay-focus.js` — `trapFocus` · `_zOf` · `_highestOpenLayer` · `_guardFocus` · `letGoOfTheGone` · `holdPageBehind`
- `overlay-history.js` — `pushEntry` · `_pushOverlayState` · `_isTopOverlay` · `_clearOverlayHistory` · `registerPopInterceptor` · `suppressNextPop` · `whenHistorySettled` · `followLinkOutOf`
- `overlay-panel-scroll.js` — `watchScrollFade` · `pinCloseButton`
- `overlay-tap.js` — `ONE_GESTURE_MS` · `noteOpened` · `notePress` · `isSameGesture` · `dropHeldEnter` · `isPlainClick` · `arriving` · `closeOnBackdropTap`
- `overlay.js` — `initCardCollapse` · `openCardNamedByHash` · `openPlaceHere` · `placeOnPage` · `hasPlace` · `bringsPlace` · `landOnPlace` · `pushEntry` · `_pushOverlayState` · `_isTopOverlay` · `_clearOverlayHistory` · `registerPopInterceptor` · `suppressNextPop` · `whenHistorySettled` · `followLinkOutOf` · `trapFocus` · `holdPageBehind` · `letGoOfTheGone` · `closeOnBackdropTap` · `noteOpened` · `arriving` · `isPlainClick` · `watchScrollFade` · `pinCloseButton` · `lockBodyScroll` · `unlockBodyScroll` · `openNoticeIfClear` · `dismissOverlay` · `createLightbox` · `confirmDialog` · `confirmWithOption` · `promptDialog`
- `override-compare.js` — `sameOverrideRecord` · `dayChangedSince` · `keptRecord` · `sameKeptRecord` · `overrideFromSnapshot`
- `override-id.js` — `manualOverrideId`
- `override-utils.js` — `nextLeaveYear` · `isRestShift` · `OTHER_FLAVOURS` · `OTHER_RDW_DEFAULT_MINS` · `OTHER_DAY_KINDS` · `isOtherValue` · `parseOtherValue` · `composeOtherValue` · `resolveOtherPay` · `CLOCK_RANGE` · `LEGACY_OVERRIDE_TYPES` · `CONTRACTED_WORK_TYPES` · `VOLUNTARY_WORK_TYPES` · `isContractedWorkOverride` · `contractEvidence` · `isOverrideDisplaySuppressed` · `isChristmasOrBoxingDay` · `christmasDayName` · `mergeBookedPeriods` · `tsToMillis` · `isBeforeMemberStart` · `toOverrideRecord` · `collectOverrideRecords` · `buildOverrideWrite` · `buildOverrideCacheRecord` · `nextReplacedType` · `ROSTER_IMPORT` · `isRosterImport` · `shouldReplaceOverride` · `winnersByDate` · `withOutrankedManualCopies` · `withoutOutrankedImports` · `reconcileRangeIntoCache` · `shiftISODate` · `computePeriodDeleteIds` · `isTimeRange` · `findTimeRange` · `resolveEffectiveShift` · `hoursSlotTime` · `SUNDAY_FORBIDDEN_TYPES` · `isForbiddenOnSunday` · `RDW_PREFIX` · `manualCellValue` · `sundaySafeValue` · `chunkByWrites`
- `own-password.js` — `buildPasswordClient` · `SAVE_TIMEOUT_MS` · `withTimeout` · `settleOrTimeout` · `runPasswordSave`
- `own-writes.js` — `OWN_WRITES_WAIT_MS` · `ownWritesSent` · `recordsClearOfOwnWrites` · `ownWritesSentFor` · `watchOwnWritesWaits`
- `page-session.js` — `reloadForIdentity` · `LEAVE_QUESTION` · `DISCARD_QUESTION` · `warnOnUnload` · `askBeforeLeavingByLink` · `leaveAfterAsking` · `LEAVE_ANSWERED` · `keepDraftWhenHidden` · `onReturnToPage` · `onNewDay` · `askBeforeSignOut` · `signOutAndLeave` · `reloadIfRestoredForSomeoneElse` · `rebaseRestoreGuard` · `lateReloadAllowed` · `LATE_IDENTITY_NOTICE` · `LATE_RELOAD_GAP_MS` · `SIGNED_OUT_NOTICE` · `NO_CONNECTION_NOTICE` · `SIGN_IN_AGAIN_NOTICE` · `guardNamedSession`
- `page-shell.js` — `RAIL_MIN_WIDTH` · `watch` · `PAGE_DRAWN_EVENT` · `PAGE_DOOR` · `startWhenParsed`
- `page-start.js` — `startPage`
- `password-force.js` — `shouldForcePasswordSet` · `passwordStepMayBeDue` · `initPasswordForce`
- `pay-audience.js` — `pricedGradeOn` · `heldPricedGrade` · `payCalculatorPrices` · `sentPayReminder`
- `paycalc-app.js` — `init`
- `paycalc-backpay-accrual.js` — `paidInPeriodNum` · `awardWindow` · `_awardBackdateDate` · `awardWindowDays` · `awardWindowFactor` · `_accrueBackPayPeriod` · `accrueAwardWindow` · `awardLumpNonPremium`
- `paycalc-backpay-draw.js` — `_box` · `_display` · `bpStoryHtml` · `noLump` · `typedLump` · `workedOutLump`
- `paycalc-backpay-ledger.js` — `bpDifference` · `ledgerEstimate` · `renderBpLedger` · `bpTaxLineHtml` · `wireBpYtdLink`
- `paycalc-backpay-state.js` — `BP_FIELDS` · `readBpFields` · `bpFieldWrites` · `resolveAuthoritativeRates` · `blobFitsGrade` · `allRatesOnRecord` · `resolvePaidInPeriod` · `newerSaveAction`
- `paycalc-backpay.js` — `awardMayLandOn` · `viewedAwardTaxYear` · `applyBpMode` · `prefillBackPay` · `restoreBpState` · `raiseByPercent` · `calcBackPay` · `bpState` · `onBackPayChange` · `runCalcBackPay` · `applyBpRisePct` · `refreshBackPayCard` · `syncBackPayForViewedYear`
- `paycalc-boot.js` — none
- `paycalc-breakdown.js` — `plainTaxCode` · `shownTaxCode` · `taxCodeNotRecognised` · `fmtHrsMins` · `buildSummaryRows` · `scottishStandIn` · `buildLoanLines` · `ytdMisfitNote` · `buildBreakdownRows` · `notEnteredNames` · `notEnteredRow` · `breakdownRoundingNote` · `buildProvChips` · `buildBreakBar`
- `paycalc-calc.js` — `P_YR` · `RATE_125` · `RATE_150` · `RATE_300` · `TAX_YEARS` · `TAX_BY_YEAR` · `NI_BY_YEAR` · `SL_BY_YEAR` · `SCOTTISH_TAX_BY_YEAR` · `PENSION_STEPS` · `AWARD_RATES` · `GRADES` · `awardRatesFor` · `awardFromForYear` · `isPreAwardPeriod` · `getRateForPeriod` · `HPP_FRACTION` · `HPP_PERCENT` · `shownPennies` · `calcBandedTax` · `offsetOf` · `pNumAt` · `firstPNumOf` · `lastPNumOf` · `getTaxYearForOffset` · `taxYearForPeriod` · `periodInTaxYear` · `getThresholds` · `getLondonAllowanceForPeriod` · `getPensionForPeriod` · `calcProRateFactor` · `proRateDays` · `capHours` · `computeGross` · `countedHours` · `payslipGross` · `readTaxCode` · `freePayWeek` · `YTD_FIT_TOLERANCE` · `computeTax` · `computeNI` · `computeSL` · `loanThreshold` · `pricePayslip` · `takeHomeInputs`
- `paycalc-calendar-figures.js` — `unsavedCalendarFigures` · `unsavedCalendarCats` · `markUnsavedCalendarFigures` · `fillReceiptWords`
- `paycalc-card-inputs.js` — `wireBackPayInputs` · `wireHppInputs`
- `paycalc-check-card.js` — `createPayslipCheck`
- `paycalc-check-html.js` — `basicUnsure` · `askName` · `noteText` · `EXTRA_LINE` · `lumpAdded` · `headOf` · `headOfLast` · `checkHtml` · `moveBy` · `minsOf` · `unreadHtml` · `missingWhich` · `whichHtml` · `peerDaysIn`
- `paycalc-check-loan.js` — `loanKey` · `loanOf` · `loanSaid` · `loansTaking` · `loanHtml` · `loanWhich` · `loanAsk`
- `paycalc-check-names.js` — `nameOf` · `fullNameOf` · `PLACE` · `placeSaid` · `codePlace` · `isWeekly` · `whatOf`
- `paycalc-check-owed-html.js` — `lookLine` · `owedHtml` · `owedLinks` · `rightedWords` · `whyMore` · `owingHtml` · `owingNotes` · `sinceWords` · `settledHtml` · `settledLine`
- `paycalc-check-owed.js` — `toAsk` · `lateBy` · `stillOwed` · `putRight` · `dropLate` · `allOf` · `shareOut` · `owedView`
- `paycalc-check-parts.js` — `nb` · `said` · `dec` · `act` · `acts` · `next` · `pair` · `link` · `lead` · `had` · `hads` · `box` · `WHY` · `why` · `face` · `row` · `minsIn` · `agrees` · `daysOn` · `WHO` · `LUMP` · `claimWords`
- `paycalc-check-rate.js` — `paidAt` · `gradeAt` · `rateHtml` · `sameHoursHtml` · `rateAsk` · `rateNote`
- `paycalc-check-saved.js` — `checkKey` · `payslipName` · `nextToAsk` · `otherPayslips` · `lastToCheck` · `agreeWithPayslip`
- `paycalc-check.js` — `LINES` · `lineOf` · `KEPT_FIELD` · `MATCH_FIELD` · `matchText` · `readMatch` · `ASK_FIELD` · `askText` · `readAsk` · `PENCE` · `movedOut` · `checkFigures` · `newCheck` · `answersNow` · `clearNote` · `checkFrom` · `answerFor` · `minsOn` · `dropStale` · `asShown` · `checkView` · `calendarWeeks` · `hoursFields` · `hoursAsSlip`
- `paycalc-clear-confirm.js` — `createClearConfirm`
- `paycalc-disclosures.js` — `setDisclosure` · `toggleHoursExtra` · `toggleHppNote` · `toggleBD` · `toggleBpBreakdown` · `toggleDisclaimer`
- `paycalc-fill-year.js` — `FETCH_TIMEOUT_MS` · `answerWithin` · `fillablePeriods` · `fillYearFromCalendar` · `fillYearReceipt`
- `paycalc-form-data.js` — `emptyPeriodData` · `syncNoSpecialTick` · `readOtherAdj` · `readFormData` · `settingFieldsWrite` · `planSettingWrite` · `showPeerDays` · `writeFormData`
- `paycalc-format.js` — `fdShort` · `fdLong` · `fdRange` · `estimated` · `lumpsIncluded` · `listWords` · `plural` · `fmt` · `gapInWords` · `moneyFieldText` · `unpricedLeftOut` · `fmtRate` · `fdList` · `clampMinute` · `minutesFieldText` · `decimalToHM` · `HM_PAIRS` · `HOURS_LABELS` · `hasSavedComparison` · `isDataEmpty`
- `paycalc-grade-setting.js` — `getGradeSetting` · `gradeSettingRead` · `gradeDaysFor` · `isPeriodPriced` · `unpricedLineFor` · `getContr` · `getEffectiveContr` · `getProRateFactor` · `asSignedInMember` · `holdPageMember` · `getLoggedMember` · `gradeToOffer` · `payslipWords` · `_forgetGradeForTest` · `gradeChangedElsewhere` · `saveGradeSetting` · `loadGradeSetting`
- `paycalc-grade.js` — `FROM_ROSTER` · `chosenGrade` · `chooseAnotherGrade` · `gradeFromText` · `parseGradeFrom` · `earlierGradeLine` · `otherGradeLine` · `printedGrade` · `gradeDays` · `payslipPriced` · `byDays` · `settingFromLegacy` · `windowGrade` · `dayAfter` · `gradeSplitLine` · `rosterStretches` · `unpricedPayslipLine` · `rosterGradeLine` · `gradeChangeNote`
- `paycalc-help.js` — `HELP_CONTENT`
- `paycalc-hours-inputs.js` — `createAdjSign` · `takeDownSatWarn` · `wireHoursInputs` · `wirePayslipExtras`
- `paycalc-hours-rows.js` — `rowText` · `rowFigure` · `rowHours` · `rowHasText` · `rowSaysNone` · `anyRowHours` · `giveRow` · `isCalendars` · `isTouched` · `ownersNow` · `putOwners` · `forgetOwners` · `edgeRows` · `fillRow` · `noneFromCalendar` · `showRow` · `capRow` · `typeRow` · `enterBox` · `leaveBox` · `typedInBox` · `holdMinutes` · `splitRow` · `previewSplit` · `paintRowWarnings` · `snapKey` · `noteSavedOwners` · `readOwners`
- `paycalc-hpp-card.js` — `showTypedFigure` · `HPP_BLOCKS` · `setHppFillReceipt` · `renderHppLead` · `renderHppNext` · `toggleHppNext`
- `paycalc-hpp-confirm.js` — `commitHppActual` · `renderHppConfirm`
- `paycalc-hpp-reads.js` — `resolveHppForPeriod` · `readPayslipHpp` · `savedRowHours` · `_decodeHours` · `savedPeriodPension` · `_varPayForPeriod` · `readHppState` · `_hoursEstimate` · `estimateToStore` · `priorHppToStore`
- `paycalc-hpp-rough.js` — `hppFromYtdTaxable` · `knownYtdLumps` · `ytdRoughHpp` · `premiumStillToEstimate` · `premiumSource`
- `paycalc-hpp-schedule.js` — `periodsInTaxYear` · `januaryPayslipInTaxYear` · `hppPayslipForTaxYear` · `hppTaxYearForPayslip` · `hppPaidInTaxYear` · `yearBefore` · `hppLeadTaxYear`
- `paycalc-hpp-view.js` — `premiumNoteHtml` · `hppTileReading` · `premiumView` · `hppDifference` · `confirmView`
- `paycalc-hpp.js` — `hppFigureFor` · `keepYearFigure` · `hppLeadYear` · `hppBlockYear` · `applyHppMode` · `saveHppState` · `restoreHppState` · `calcHPP`
- `paycalc-inputs.js` — `$` · `setText` · `setHtml` · `markRow` · `isFormField` · `numVal` · `pctVal` · `hoursTextReads` · `HOURS_UNREADABLE` · `TOO_MANY_HOURS` · `tooManyHoursWords` · `minutesTextReads` · `MINUTES_UNREADABLE` · `hoursTextToHM` · `decimalHoursText` · `paintTaxCodeWarning` · `paintBoxWarning` · `MONEY_BOXES` · `MONEY_UNREADABLE` · `MONEY_NO_MINUS` · `MONEY_LEFT_ATTR` · `markMoneyKept` · `notKeptLine` · `wireMoneyBoxesLeft` · `paintMoneyWarning` · `commitFocusedField` · `wireIosTap`
- `paycalc-inventory.js` — `SETUP_YEARS_MARKED` · `KEY_KINDS` · `isSavedPeriodShape` · `classifyPayKey` · `isAppsOwn` · `isRewritten` · `describePayKey` · `keysWithFigures` · `inventoryOf` · `damagedEntries` · `inventoryLines` · `inventorySummary`
- `paycalc-lightboxes.js` — `initPaycalcAbout` · `initPaycalcLightboxes`
- `paycalc-lumps-coming.js` — `COMING_BEFORE` · `COMING_LABEL` · `lumpsComing` · `comingRowsHtml` · `ytdNudgeLump`
- `paycalc-migrations.js` — `PAY_DATA_GENERATION` · `memberSlug` · `keyOwnerSlug` · `pcPrefix` · `SK` · `setPaycalcNamespace` · `markNotLegacy` · `setupYearsKey` · `periodKey` · `parseSavedPeriod` · `readSavedPeriod` · `taxYearSlug` · `hppEstKey` · `hppActualKey` · `hppIncKey` · `hppModeKey` · `bpKey` · `ytdPayKey` · `ytdSrcKey` · `ytdTaxKey` · `NOTICE_HPP_KEY` · `isActualsDev` · `readPayslipActuals` · `writePayslipActuals` · `clearPayslipActuals` · `DEVICE_KEYS` · `RETIRED_DEVICE_KEYS` · `hasPendingLegacyMigration` · `resolveLegacyMigration` · `runMigrations`
- `paycalc-money-banner.js` — `backPayBannerCopy` · `hppBannerCopy` · `paintBanner` · `paintComing` · `premiumBoxWaiting` · `showPremiumCard` · `wireBannerTicks`
- `paycalc-notice.js` — `PREMIUM_NOTICE` · `showPremiumNotice`
- `paycalc-payslip-header.js` — `paintPayslipHeader` · `buildTyTabs` · `stampPaycalcPrintLine` · `periodFace` · `drawNowDot`
- `paycalc-payslip-saving.js` — `createPayslipSaving`
- `paycalc-pension-setting.js` — `timelineFrom` · `getPensionTimeline` · `savePensionTimeline` · `isPensionOptedOut` · `applyPensionOptOutUI` · `buildPensionFromSelect` · `joinerDefaultPension` · `periodDefaultPension` · `wirePensionControls` · `getPensionDefault`
- `paycalc-pension.js` — `parsePensionTimeline` · `pensionTimelineReadable` · `serialisePensionTimeline` · `isOptedOutAt` · `withPensionChange` · `withOptOutStartAt` · `optOutStartRefusedBy` · `withRejoinAt` · `optOutStartsAt` · `migrateLegacyOptOut`
- `paycalc-period-merge.js` — `PERIOD_UNITS` · `planPeriodSave` · `formChangedSince` · `fieldsOfUnits` · `unitValueText` · `periodSaveQuestion`
- `paycalc-periods.js` — `CONFIG` · `getPeriods` · `periodByNum` · `payslipPeriodNum` · `computeEarliestVisiblePNum` · `payslipsShownTo` · `setEarliestVisiblePeriod` · `_firstEmployed` · `getEarliestVisiblePNum` · `visiblePeriods` · `isTaxYearVisible` · `todaysPeriodNum` · `currentTaxYear` · `taxYearBegun` · `currentPeriodNum` · `viewedPeriod` · `hasBoxingDay` · `bhsForYear` · `hasBankHoliday` · `updateBhRows` · `_setSelectPeriod` · `appendPayslipOptions` · `offerRecordedPayslip` · `_populatePeriodSelect` · `periodLinkMissNote` · `periodPaidInMonth` · `buildPeriodSelect` · `_todayAt` · `payslipMayBeInHand` · `payslipCanBeChecked` · `lastPayslip` · `putRightOn` · `payslipToCheck` · `buildBackPayPeriodSelect` · `updateTyTabs` · `taxYearTabTarget` · `todaysVisiblePeriodNum` · `jumpToTaxYear` · `prevPeriod` · `nextPeriod`
- `paycalc-price-and-paint.js` — `createCalculate`
- `paycalc-restore-note.js` — `dropHeld` · `holdBefore` · `noteRestored` · `restoreNoteFor`
- `paycalc-result-headline.js` — `headlineLabels` · `renderResultHeadline` · `renderUnpricedPayslip` · `renderYtdLine` · `wireYtdLine`
- `paycalc-role-card.js` — `PAYCALC_GUIDE_URL` · `unsupportedRoleCopy` · `paintRoleCard` · `PAYCALC_SIGN_IN_ABOUT`
- `paycalc-roster-hint.js` — `updateRosterHint` · `updateJoinerNotice` · `_applyRosterSuggestion` · `fillCategoryFromRoster` · `refreshFromCalendarInBackground` · `fillFromRoster`
- `paycalc-roster-rows.js` — `_confBadge` · `renderRosterDayList` · `MATCHED` · `showStateBadge` · `hintRows` · `estimateHours` · `rowLook` · `rowHtml` · `redrawRows` · `toggleRosterDays`
- `paycalc-roster-suggestions.js` — `_setOverridesForTest` · `_addBhDateForTest` · `_removeBhDateForTest` · `resetOverrides` · `getOverridesFetchState` · `fetchOverridesForPeriod` · `getRosterSuggestion`
- `paycalc-save-line.js` — `saveStatusWords` · `settingsReread` · `createSaveLine`
- `paycalc-settings-inputs.js` — `wireSettingsInputs`
- `paycalc-settings.js` — `getLoggedMember` · `holdPageMember` · `isPeriodPriced` · `unpricedLineFor` · `getEffectiveContr` · `getProRateFactor` · `isPensionOptedOut` · `applyPensionOptOutUI` · `joinerDefaultPension` · `periodDefaultPension` · `getPensionDefault` · `wirePensionControls` · `settledRate` · `settledRateFor` · `awardGradeSpan` · `awardGrade` · `periodRate` · `gradeRates` · `settingsSummary` · `updateRateForPeriod` · `updateYtdForTaxYear` · `settingsKey` · `_forgetSettingsForTest` · `saveSettings` · `confirmSettings` · `paintSettingsHint` · `paintSettingsForYear` · `paintWelcomeFor` · `wireSettingsCard` · `settingsRead` · `loadSettings`
- `paycalc-sticky-total.js` — `stickyBarShows` · `scrollToClearBar` · `initPaycalcStickyTotal`
- `paycalc-store.js` — `setUnread` · `unreadNow` · `paySet` · `payDel` · `paySetVerified` · `payDelVerified` · `paySetBothVerified`
- `paycalc-transfer-card.js` — `initTransferCard`
- `paycalc-transfer.js` — `BACKUP_FORMAT` · `FILE_STEM` · `BACKUP_VERSION` · `KEY_RE` · `selectBackupKeys` · `collectBackupEntries` · `unreadableBackupLine` · `summarise` · `buildBackup` · `validateBackup` · `rekeyEntries` · `restoreChanges` · `replaceQuestion` · `receiptLine` · `restoredLine` · `backupFilename` · `applyRestore`
- `paycalc-unread.js` — `UNREAD_LINE` · `SETTINGS_UNREAD_LINE` · `HPP_UNREAD_LINE` · `unreadPart` · `unreadLine` · `unreadNote` · `notSavedWhileUnread` · `skippedAdvice` · `UNREAD_INERT` · `UNREAD_DISABLED` · `paintUnread`
- `paycalc-welcome.js` — `WELCOME_GLOSS` · `welcomeDefaults` · `readWelcomeSettings` · `paintWelcomeDefaults` · `confirmFromWelcome` · `clearWelcomeWarning` · `clearWelcomeLine`
- `paycalc-year-card.js` — `initYearCard` · `renderYearCard` · `runFillForYear`
- `paycalc-year-summary.js` — `computeYearSoFar`
- `paycalc-ytd-card.js` — `ytdHasFigures` · `refreshYtdSrc` · `updateYtdNote` · `wireYtdCard`
- `paycalc-ytd-in-place.js` — `ytdPairFor` · `writeYtdPayFor` · `commitYtdPayInPlace`
- `paycalc-ytd-payoff.js` — `ytdPayoff`
- `paycalc-ytd-source.js` — `ytdSourceOffered` · `ytdAutoSource` · `ytdSourceToStamp` · `YTD_SRC_EARLY` · `ytdSourceAfterRetype` · `ytdAnchorStatus` · `buildYtdSourceSelect` · `ytdHelpsNextPayslip` · `taxIsRough` · `ytdUpdateFrom`
- `pdf-viewer-core.js` — `ZOOM_STEPS` · `MAX_DEVICE_PIXEL_RATIO` · `MAX_CANVAS_PIXELS` · `MAX_FIT_WIDTH` · `zoomAfter` · `zoomLabel` · `pageLayout` · `canOpenOutside` · `classifyFailure` · `FAILURE_TEXT` · `failureAction` · `libraryCanRun` · `unsupportedText` · `PAGE_FAILURE_TEXT` · `pageLabel` · `pagesLabel`
- `pdf-viewer.js` — `initPdfViewer`
- `perf-reporter.js` — `markLoginStart` · `clearLoginStart` · `loadFollowedRelease` · `markAwaitingInput` · `markMilestone` · `markPageDrawn` · `PAGE_DRAWN_EVENT` · `whenPageDrawn` · `markPageReady` · `recordPageLatency` · `NO_DOC_TIMING` · `startDocTiming`
- `perf-stats.js` — `bucketDuration` · `perfSampleKey` · `parsePerfSampleKey` · `deviceClass` · `SPEED_GROUPS` · `withPct` · `summarisePerf` · `PERF_DIMENSIONS` · `summarisePerfBy` · `EARLY_ROSTER` · `summariseEarlyRoster` · `versionNumber` · `shareLabel` · `compactPct` · `earlyRosterShareLabel` · `UPDATE_OPENS` · `summariseUpdateOpens` · `summariseLeftBeforeReady` · `DOC_KINDS` · `summariseDocOpens` · `perfRecordFullness` · `THIN_SAMPLE` · `perfVerdict` · `LOGIN_MAX_MS` · `loginDurationBucket` · `createPerfBatcher`
- `print-guard.js` — `PRINT_UNAVAILABLE_TEXT` · `OPEN_IN_SAFARI_LABEL` · `printIsBlocked` · `openInSafari` · `printOrExplain` · `explainNoPrint`
- `print-masthead.js` — `words` · `refreshPrintMasthead` · `startPrintMasthead`
- `print-notice.js` — `isPrintKey` · `noticeWords` · `refusePrintKey`
- `role-card.js` — `roleCard`
- `roster-alignment.js` — `memberOnReview` · `defaultWeekEnding` · `detectShiftedRow` · `ALIGNMENT_BLOCK_THRESHOLD` · `assessRosterAlignment` · `geometryCopy` · `driftCopy` · `stopCopy`
- `roster-cell-rules.js` — `RDW_PREFIX` · `isRdwEncoded` · `stripRdw` · `UNKNOWN_PREFIX` · `isUnknownEncoded` · `stripUnknown` · `isTimeRange` · `findTimeRange` · `normRest` · `cellOf` · `normaliseCellValue` · `shiftValueToOverrideType` · `isZeroLengthRange`
- `roster-cycle-data.js` — `weeklyRoster` · `cea2027Roster` · `bilingualRoster` · `fixedRoster` · `FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS` · `cesRoster` · `dispatcherRoster`
- `roster-data.js` — `CONFIG` · `teamMembers` · `isWorkedShift` · `gradeForRole` · `projectAnnualLeaveOverage` · `weeklyRoster` · `cea2027Roster` · `bilingualRoster` · `fixedRoster` · `cesRoster` · `dispatcherRoster` · `FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS` · `DAY_NAMES` · `MONTH_ABB` · `MONTH_NAMES` · `TEAM_GRADES` · `hasTeamGradeLine` · `SWIPE_THRESHOLD` · `SWIPE_VELOCITY` · `linkableDate` · `validateRosterPatterns` · `SHIFT_TIME_REGEX` · `isChristmasRD` · `isEarlyShift` · `isNightShift` · `getShiftKind` · `SHIFT_KIND_LABELS` · `getShiftClass` · `shiftBadgeParts` · `getShiftBadge` · `ROSTER_TYPES` · `resolveMemberRoster` · `getWeekNumberForDate` · `getRosterForMember` · `getBaseShift` · `getPatternShift` · `avatarInitials` · `avatarHue` · `byName` · `getMembersForGrade` · `signInMembers` · `isOtherStaff`
- `roster-entry-control.js` — `unreadableTag` · `unreadNote` · `entryControlHtml` · `redrawEntry` · `toggleEntry` · `paintUnreadableRow` · `entryClick` · `commitEntry` · `entryLeftAsRest`
- `roster-import-save.js` — `IMPORT_CHANGED_CODE` · `UNSENT_SAVES_DETAIL` · `importReplacedType` · `refuseIfUploadedSince` · `saveRosterWrites` · `refusalLine`
- `roster-member-data.js` — `teamMembers`
- `roster-review-rows.js` — `reviewRow` · `guardedRowHtml`
- `roster-review-states.js` — `CHRISTMAS_DECIDES` · `CHRISTMAS_NOTE` · `RDW_PREFIX` · `isRdwEncoded` · `stripRdw` · `UNKNOWN_PREFIX` · `isUnknownEncoded` · `stripUnknown` · `alignmentOf` · `computeCellStates` · `guardCopy` · `swapQuestionApplies` · `guardedWriteValue` · `replacedFromState` · `heldByHand` · `restClearsUpload` · `guardedWrites` · `restOverRest` · `answerIsBase` · `collectRosterWrites` · `reviewOutcome` · `outcomeHtml` · `personSummary` · `carryReviewAnswers` · `pressTick` · `skipRow` · `answerSwap` · `pickReading` · `toggleEntryOpen` · `pickConflict` · `reviewAnswered` · `unsavedWork`
- `roster-review-table.js` — `shiftDisplay` · `savedShiftDisplay` · `placedByTable` · `createReviewTable`
- `roster-roles.js` — `dayNumber` · `daysInclusive` · `roleOn` · `rolesInRange`
- `select-sheet.js` — `readGroups` · `countChoices` · `triggerLabel` · `widestOptionLabel` · `shouldOfferSearch` · `searchLabelFor` · `optionMatches` · `filterGroups` · `enhanceSelect` · `openOptionSheet` · `initSelectSheets`
- `service-worker.js` — none
- `session.js` — `terminalAuthEvent` · `AUTH_KEY` · `SESSION_MS` · `SESSION_VER` · `sessionReady` · `resolveSession` · `getFirebaseIdentity` · `firebaseSessionIsNamed` · `signedInAs` · `getFirebaseAuthError` · `AUTH_RESTORE_TIMEOUT_MS` · `restoreFirstAuthUser` · `primeAuth` · `ensureFirebaseSession` · `isTransientAuthError` · `ensureNamedSession` · `refreshClaimsIfStale` · `getSession` · `saveSession` · `forgetSession` · `clearSession` · `reconcileExpiredIdentity` · `renewWhenServerVouches` · `renewInstalledSession` · `releasePushForEndingHold` · `ACCESS_DECISION_BUDGET_MS`
- `settings-app.js` — `init`
- `settings-boot.js` — none
- `settings-email-card.js` — `initEmailCard`
- `settings-install-card.js` — `captureInstallOffer` · `initDeviceCard`
- `settings-password-card.js` — `passwordTyped` · `initPasswordCard`
- `settings-pay-data-card.js` — `seesPayData` · `initPayDataCard`
- `settings-status.js` — `CARD_ORDER` · `shouldOpen` · `installNeed` · `summarise`
- `settings-tips.js` — `CARD_TIPS` · `cardTipsFor`
- `sheet-drag.js` — `SHEET_CLOSE_FRACTION` · `FLICK_PX_PER_MS` · `FLICK_MIN_PX` · `isSheet` · `dragOutcome` · `dragTrail` · `wireSheetDrag`
- `shift-words.js` — `shiftWords` · `shiftExplanation` · `splitShiftLine` · `COVER_WEEK_WORDS` · `SUNDAY_OVERTIME_WORDS` · `CHRISTMAS_LEAVE_WORDS`
- `silent-sign-in.js` — `AUTH_RESTORE_TIMEOUT_MS` · `noDefaultKey` · `RESET_RECHECK_MS` · `throttledNote` · `planSilentAttempt` · `afterRecheck` · `remembersRefusal` · `SIGN_IN_CLOCK_SKEW_MS` · `sessionStartMs` · `RENEW_STEP_MS` · `renewedExpiry`
- `slow-save.js` — `STILL_SAVING_LINE` · `SLOW_SAVE_MS` · `OFFLINE_SAVE_MS` · `SLOW_SAVE_TEXT` · `SLOW_SAVE_TEXT_BATCHED` · `SLOW_SAVE_TEXT_ONLINE` · `SLOW_SAVE_TEXT_BATCHED_ONLINE` · `SLOW_SAVE_TEXT_UNHELD` · `SLOW_SAVE_TEXT_UNHELD_ONLINE` · `slowSaveText` · `SLOW_SAVE_EVENT` · `watchSlowCommit` · `trackHiddenTime` · `trackOwnWritesWaits` · `writesInFlight` · `redrawSlowSaveNotice` · `withSlowSaveNotice`
- `small-save.js` — `sendSave` · `pressSave` · `sendEach`
- `special-days.js` — `MIN_YEAR` · `MAX_YEAR` · `FIRST_PAYDAY` · `PAYDAY_INTERVAL_DAYS` · `computeEaster` · `getBankHolidays` · `isBankHoliday` · `isChristmasDay` · `isEasterSunday` · `getPaydaysAndCutoffs` · `paydayForCutoff` · `isPayday` · `isCutoffDate` · `getSpecialDayBadges`
- `splash-watchdog.js` — none
- `status-text.js` — `STATUS_GLYPHS` · `splitStatusGlyph` · `setStatus` · `asksReload` · `offerReload` · `speakAfterMount` · `andList` · `markFault` · `setArrowLabel`
- `storage-keys.js` — `SELECTED_MEMBER` · `TEAM_VIEW` · `VIEWED_MONTH_AT` · `CALENDAR_SNAPSHOT` · `NOTIF_PROMPT_DONE` · `PW_FORCE_PENDING_PREFIX` · `SW_UPDATE_RELOAD` · `SELECTOR_CHOICE` · `SELECTOR_WELCOME_SEEN` · `NOTICE_HPP_KEY`
- `storage-utils.js` — `isSafeStorageUrl` · `isDocxUpload` · `officeViewerUrl` · `SIGNED_URL_MARGIN_MS` · `resolveDocumentOpenUrl` · `sixMonthCutoffISO` · `legacyDocPath` · `versionedDocPath` · `uploadMimeType`
- `sw-register.js` — `_resetForTest` · `hasPendingUpdate` · `lazyImport` · `reloadWhileHidden` · `reloadWhenNotBusy` · `loadStartEpoch` · `updateCausedLoad` · `registerServiceWorker`
- `team-overlap.js` — `DAY_MINUTES` · `shiftSpan` · `workedTimes` · `clockAt` · `whoIsOnWith` · `togetherWords`
- `tips-lightbox.js` — `openGlossary` · `initTipsLightbox`
- `tips-render.js` — `nameOfTip` · `tipsHtml`
- `travel-sheet.js` — `TRAVEL_SHEET_OPEN_ID` · `openTravelSheet` · `initTravelSheet` · `_resetTravelSheetForTest`
- `two-tap.js` — `whenLeft` · `sayArmed` · `TWO_TAP_MIN_MS` · `twoTap` · `disarmConfirm` · `focusStillWith`
- `typed-since.js` — `watchTyping`
- `unsaved-draft.js` — `DRAFT_PREFIX` · `DRAFT_MAX_AGE_MS` · `draftKey` · `encodeDraft` · `decodeDraft` · `restoreQuestion` · `weekRestoredLine` · `createDraftSlot`
- `unsaved-work.js` — `reportWork` · `workHeld` · `workAtRisk` · `serverAtWork` · `signInUnderWay` · `_resetUnsavedWorkForTest`
- `upload-commit.js` — `resolveUploadCommit`
- `usage-reporter.js` — `recordUsage` · `recordOpen`
- `usage-stats.js` — `leftOutOfCounts` · `ROLLING_WINDOW_DAYS` · `storedCount` · `monthKey` · `prevMonthKey` · `dayKey` · `shouldCountMonth` · `rollingMove` · `recentDayKeys` · `sumDailyWindow` · `orderPageCounts` · `staleDailyKeys` · `originLabel`
- `warm-connections.js` — `SIGN_IN_HOSTS` · `WARM_EVERY_MS` · `warmSignInConnections` · `_resetWarmForTests`
- `windows-emoji.js` — `isWindows` · `emojiOnWindows` · `NOTO_EMOJI_SUBSETS` · `notoEmojiUrls` · `warmEmojiFont`
- `write-gate.js` — `SIGNED_OUT_CODE` · `SIGNED_OUT_LINE` · `signedOutLine` · `UNCONFIRMED_CODE` · `UNCONFIRMED_LINE` · `hasUnconfirmedWrite` · `_resetUnconfirmedWrites` · `trackBackgroundWrite` · `backgroundWritesInFlight` · `runGatedWrite` · `isUnknownOutcome` · `unconfirmedWriteLine`
- `functions/account-lifecycle.js` — `passwordWriteRefused` · `unwrittenResetAnswer` · `elevatedClaimsLost` · `ELEVATED_CLAIMS` · `disabledLeaverUids` · `sweepAgainstPreview`
- `functions/account-reads.js` — `buildAccountReadEndpoints` · `listAllUsers`
- `functions/account-rules.js` — `parseSetupActionFlags` · `resolveRosterAuthConfig` · `claimsForTier` · `summariseSignIns` · `summarisePushDevices` · `computeOrphanLabels` · `summariseAccountGaps`
- `functions/admin-recipients.js` — `enabledAdminUids` · `isMembersOwnAccount`
- `functions/auth-endpoints.js` — `buildAuthEndpoints`
- `functions/auth-identity.js` — `surnameCore` · `nameToEmail` · `nameToPassword`
- `functions/caught.js` — `fieldsOf`
- `functions/cell-day-rules.js` — `NAMES_A_STATUS` · `isRestDayWithDuty` · `DAY_LABELS` · `valuesByDayKey` · `BLANK_CELL_TOKEN` · `BLANK_READINGS` · `NOT_AVAILABLE_TOKENS` · `NOT_AVAILABLE_SUNDAY_TOKENS` · `SUNDAY` · `isBlankReading` · `isLoneDash` · `isPhysicallyBlank` · `printsNothing` · `isNotAvailable` · `isNotAvailableSunday` · `blankCellMeaning`
- `functions/doc-link-rotation.js` — `rotateDocumentLinks` · `downloadUrl` · `pathOfDownloadUrl` · `keysOf` · `TOKEN_KEY` · `UNLINKED_MIN_AGE_MS`
- `functions/doc-url-core.js` — `DOC_KINDS` · `kindFromBody` · `SIGNED_URL_TTL_MS` · `mayReceiveDocumentUrl` · `resolveKind` · `signedUrlExpiry` · `isSignablePathForKind`
- `functions/documents.js` — `buildDocumentEndpoints`
- `functions/error-log-notice.js` — `DIAGNOSTIC_PREFIX` · `NOTICE_SCAN_LIMIT` · `isSlowSave` · `noticeDue` · `summariseNewEntries` · `noticeWords`
- `functions/error-log-notify.js` — `notifyAdminOfErrorLog`
- `functions/huddle-ingest.js` — `buildIngestHuddle` · `FLOW_UPLOADER`
- `functions/huddle-retention.js` — `pruneOldHuddles` · `isFileOfDate` · `huddleCutoffISO`
- `functions/index.js` — `parseRosterPDF` · and every endpoint `buildDocumentEndpoints`, `buildAuthEndpoints` returns
- `functions/london-clock.js` — `londonIsoDate` · `isValidIsoDate` · `isoDayOfWeek` · `addDays`
- `functions/member-account.js` — `findAccount` · `stage` · `STAGE_TIMEOUT_MS`
- `functions/member-identity.js` — `isRosterAddress` · `holdsRole` · `memberNameFromClaims` · `mustReclaim` · `claimedByAnotherMember` · `accountState` · `unlinkOtherProviders`
- `functions/pay-cycle.js` — `isPayCutoffDay`
- `functions/pay-reminder.js` — `PAY_REMINDER_GRADES` · `sendPayReminder`
- `functions/push-guards.js` — `shouldDeleteSubscription` · `isAllowedPushEndpoint`
- `functions/push-notices.js` — `NOTIFICATION_FEATURES` · `PASSWORD_RESET_BODY` · `PASSWORD_CHANGED` · `buildPushPayload`
- `functions/push.js` — `getWebPush` · `setupWebPush` · `sendTargetedPush` · `fanOutPush` · `releasePushForOwner` · `pushSendOptions`
- `functions/recovery-code-rules.js` — `CODE_ALPHABET` · `CODE_LIFE_MS` · `CODE_TRIES` · `MIN_PASSWORD_LENGTH` · `newCode` · `groupCode` · `unknownPassword` · `readCode` · `sealCode` · `codeMatches` · `overtaken` · `liveCode` · `newPasswordProblem`
- `functions/recovery-codes.js` — `buildRecoveryCodeEndpoints`
- `functions/region.js` — `REGION`
- `functions/request-helpers.js` — `jsonBodyOf` · `readJsonBody` · `headerText` · `bearerToken` · `requireAdmin` · `readRawBody` · `fileSignatureMatches` · `refuseBrokenRoster`
- `functions/reset-request-rules.js` — `shouldRecordResetRequest` · `shouldNotifyAdmin` · `buildResetRequestNotice`
- `functions/reset-request.js` — `buildResetRequestEndpoint`
- `functions/roster-geometry.js` — `settledGeometry` · `GEOMETRY_WAIT_BUDGET_MS` · `GEOMETRY_WORK_BUDGET_MS` · `awaitGeometryWithin` · `GRID_COLUMNS` · `rulesFromOperatorList` · `readGridPage` · `extractRosterGeometry` · `isOnSheet` · `printsSurname` · `matchGeometryRow` · `geometryCoverage` · `applyGeometryWitness` · `_isClaim` · `_nameTokens` · `_PATH_OP`
- `functions/roster-grid-read.js` — `buildCellTable` · `readGridWeek`
- `functions/roster-other-days.js` — `OTHER_DAY_ALIASES` · `OTHER_DAY_NAMES` · `readOtherDayCell` · `namesOtherDay`
- `functions/roster-parse-helpers.js` — `normaliseShift` · `readPrintedCell` · `ACROSS_DAYS` · `buildWeekDates` · `extractAIJson` · `HEADER_TO_INDEX` · `headerToDayIndex` · `mapColumnHeadersToDates` · `memberRows` · `buildSafeEntries` · `applyColumnScanCrossCheck` · `normaliseScanValue` · `reviewLabel` · `parseStrictIsoDate`
- `functions/roster-prompt.js` — `buildPdfPrompt` · `SHIFT_VOCABULARY` · `repeatedMembers` · `MODEL_REQUEST` · `DECLINED_ERROR`
- `functions/roster-sheet-grade.js` — `ROSTER_GRADES` · `wrongGradeMessage`
- `functions/roster-sunday-repair.js` — `applySundayScanCorrections` · `settleDisputedSundays`
- `functions/roster-week-heading.js` — `weekEndingsOnPage` · `checkSheetWeek`
- `functions/site-watch.js` — `checkSite` · `siteWatchWords`
<!-- exports:end -->
