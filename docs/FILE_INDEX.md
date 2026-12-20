# File index — what every file in the repo IS, and which one a task needs

*Not version-stamped; not a runtime asset.*

**This is THE file catalogue** — the one document that answers *which file do I open?*, kept out of
`CLAUDE.md` so a session pays only for the part it needs. Four parts, in this order:

1. **Which file for a task** — a task → file table, hand-written: the way in when you know the job and not the name.
2. **Notes on files that work as a group** — the few entries a one-line row cannot hold.
3. **The tree** — one hand-curated row per file: what it IS, what it owns, where its reasoning lives
   (nearly always its own header) and the tests that guard it.
4. **Every module's exports** — GENERATED from the code. Never edit a line of it by hand.

Rows are capped and may not accumulate release history (`doc-parity.test.mjs`); the rules behind that
are `CLAUDE.md` → "Current file structure", beside the three-homes table. An argument a row starts to
need goes into the file's header first, and the row keeps the pointer. Only the four documents on the
`CLAUDE.md · docs/OPERATIONS_REFERENCE.md · …` row are version-stamped, and no `.md` is a runtime
asset, so the document rows do not say so one by one.

**When you add, remove or rename a module, or change what one exports, run `npm run generate:file-index`
and commit what it writes, in the same commit.** It writes a new module's row from the opening line of
its header, among the rows it shares a name with; takes out the row of a module that has gone; and
rewrites the export list from the code. Improve a written row's words by hand like any other — it is
never rewritten. `githooks/pre-commit` and `doc-parity.test.mjs` refuse a module with no row and a
stale export line. A task that needs a file nobody would guess gets a line in the task table, by hand.

## Which file for a task

| Task | Primary file(s) |
|------|----------------|
| Roster logic, team members, bank holidays, pay periods | `roster-data.js` |
| Raw roster cycle patterns | `roster-cycle-data.js` |
| The roster's people (`teamMembers`) | `roster-member-data.js` (re-exported by `roster-data.js`) |
| Calendar coordinator — event wiring, month navigation, the access hooks | `calendar-app.js` |
| Calendar display month and year, and the browsed month kept across a reload | `calendar-state.js` |
| Calendar swipe carousel | `calendar-swipe.js` |
| Calendar annual-leave panel and day-detail panel | `calendar-al-lightbox.js` |
| The phone bottom sheets (day, leave and month panels, dropdown lists, date picker): the drag to close | `sheet-drag.js` (the shape: `shared.css`, `.lb-sheet`) |
| The tapped day kept above the day sheet | `calendar-day-sheet.js` |
| Calendar first three-month read and the sync chip | `calendar-initial-fetch.js` |
| Calendar keyboard navigation, the page shortcuts and hover tooltip | `calendar-keyboard.js` |
| Calendar month/year jump picker (from the month heading) | `calendar-month-jump.js` |
| The month heading's real ‹ › and name picker in the month on screen, copies beside it, the name's line stacking | `calendar-month-head.js` |
| Calendar month controls' rules, swipe hint, stale-name banner and first-run prompt, About, first grant | `calendar-month-nav.js` · `calendar-swipe-hint.js` · `calendar-member-messages.js` · `calendar-about.js` · `calendar-first-grant.js` |
| Calendar override cache | `calendar-overrides.js` |
| What the Calendar knows about each month, and so what it may show | `calendar-data-state.js` |
| The Calendar's access gate, the cards that stand in for it, and its pure rules | `calendar-access.js` · `calendar-lock-cards.js` · `calendar-lock-slot.js` · `calendar-access-core.js` |
| The member's own roster kept on the device, shown labelled before the sign-in check finishes | `calendar-snapshot.js` · `calendar-own-copy.js` (when it is shown and kept) |
| The Calendar page's one-time notices (which are live: the new-notice skill → "Current notices") | `calendar-notices.js` |
| Calendar member selection | `calendar-member.js` |
| The phone's text scale, measured rather than asked, for the Calendar's control rows | `text-scale.js` |
| Calendar rendering — the grid, the header and the day cells, and what a month shows (`monthOnScreen`) | `calendar-renderer.js` |
| The month legend — which keys apply, and whether it shows at all | `calendar-legend.js` |
| The document gate on the Calendar — may the Huddle, Circular and Newsletter be read (opened on the grant, shut on access lost) | `calendar-doc-access.js` |
| Whether Calendar access is HELD right now — the one copy the roster gate and the document gate both read | `calendar-access-state.js` |
| WHEN the Calendar page may draw — the start-up stage, the one wait for a swipe, the focus owed to the next grid | `calendar-redraw.js` |
| The Calendar's menu — built for the saved session, and rebuilt in place for whoever signs in | `calendar-drawer.js` |
| The notification prompt strip (never on the GitHub Pages mirror) and silent renewal on the Calendar | `calendar-notif-prompt.js` |
| The install strip on the Calendar, and the route the install notice asks of it | `install-prompt.js` |
| The Pages mirror sending every device to “We’ve moved” instead of the app — the gate, the page, its look / the main address | `mirror-gate.js` · `moved.html` · `mirror-moved.css` / `mirror-move-words.js` — tested by `mirror-gate.test.mjs` and `e2e/mirror-gate.spec.js` |
| Daily Huddle viewer — the `#huddle` hash, the subscription, the two render paths, the per-table scroll boxes (wrapTables) | `calendar-huddle-viewer.js` |
| Which Huddle cells are physically in column 1 (`firstColumnMask`), for the sticky job column | `huddle-table-grid.js` |
| Circular/Newsletter in-app viewer (#circular/#newsletter notification deep link) | `calendar-doc-viewer.js` |
| Team Week View, and which week it opens on | `calendar-team-view.js` · `calendar-team-week.js` · its chrome `calendar-team-chrome.js` |
| "Who’s on with me": the overlap card, and the overlap arithmetic | `calendar-team-onwith.js` · `team-overlap.js` |
| Override priority, member start, rest shifts, the shared display ladder (`resolveEffectiveShift`), the Sunday rule, the training value grammar and its pay resolver | `override-utils.js` (the grammar and its pay resolver: `other-day.js`, re-exported) |
| Body scroll lock, overlay history, focus trap, the lightbox lifecycle, the in-app dialogs, card collapse | `overlay.js` (the Back stack: `overlay-history.js`; the Tab trap: `overlay-focus.js`; the scroll fade and pinned ✕: `overlay-panel-scroll.js`) |
| About panel content (version, update status, bug link, print button) | `about-lightbox.js` |
| Per-card ? tips lightbox lifecycle/renderer (content data stays per page) | `tips-lightbox.js` |
| The roster words, one line each ("Glossary"), and which ? panels link to them | `glossary.js` (shown by `tips-lightbox.js`) |
| Service worker registration + update lifecycle (every app page) | `sw-register.js` |
| Auth/session helpers — the local session and re-establishing Firebase on load | `session.js` |
| Admin portal UI, login, AL, sick, overrides, module wiring | `admin-app.js` (+ `admin-boot.js`) + `admin.html`; the AL banner `admin-al-banner.js`; one press of Save `admin-week-save-flow.js` |
| Settings page — Password, Work email, Notifications, Install, Pay Calculator data | `settings-app.js` + `settings.html` (Password: `settings-password-card.js`; Install: `settings-install-card.js`; `?` panels: `settings-tips.js`) |
| Nav-panel footer initials badge | `nav-panel-markup.js` + `avatarInitials`/`avatarHue` in `roster-data.js` |
| Operations page — its wiring; Account status and reset requests | `operations-app.js` + `operations.html` (Circular and Newsletter cards: `operations-doc-uploads.js`; accounts: `operations-accounts.js`) |
| Error Log card (ops page) — uncaught error capture, the card, Copy for Claude | `error-reporter.js`, `last-error.js` (the bug report's line), `firebase-client.js`, `client-errors.js` (ordering/retention policy), `operations-errors.js`, `operations.css` · the admin's phone told of new entries: `functions/error-log-notify.js` (the rules: `functions/error-log-notice.js`) |
| Usage card (ops page) — anonymous page popularity + active-account counts | `usage-reporter.js`, `firebase-client.js`, `usage-stats.js` (date/aggregation maths), `operations-usage.js`, `operations.css`, `firestore.rules` (`analytics`) |
| Document links card (ops page) — a new key for every stored Huddle, Circular and Newsletter file, so every old copy of a link stops working | `operations-doc-links.js` (the card) · `functions/documents.js` (`rotateDocumentLinks`, the endpoint) · `functions/doc-link-rotation.js` (the rules) |
| Annual Leave sheet card (ops page) — the clerks' workbook against the app, day by day, and a Save per confirmed person | `operations-al-sheet.js` (the card) · `operations-al-save.js` (answers, confirmations, receipt, Undo) · `al-leave-file.js` (the file and its seal) · `al-leave-compare.js` (each day, by the app's rules) · `al-leave-plan.js` (what a Save writes) · `al-leave-log.js` (its upload log and Undo) · `al-leave-save.js` (Save, log and Undo against Firestore) · `al-leave-words.js` (every sentence) · the file from `scripts/make-leave-file.mjs` · decisions `docs/DECISIONS.md` → The annual leave uploader |
| Link Designer design workspace — the rotation design grid (`ROTATING_LINES` lines), paint mode, hourly coverage heat map, design checks, the generator (Build a link) | `link-designer-app.js` + `link-designer.html` + `link-designer.css`; the grid `link-designer-grid.js`, the paint bar `link-designer-brush-bar.js`, the window editor `link-designer-window-editor.js`, the Build press `link-designer-build-button.js`, the paused page `link-designer-paused.js`, About and orientation `link-designer-orientation.js`, the actions' words `link-designer-action-words.js`, the print masthead `link-designer-print-masthead.js`, the status lines `link-designer-save-row.js`, the working state `link-designer-working-state.js` |
| Links Selector — the new link (the chosen design alone) and a start week as the Calendar's months, with its swipe; Year and With mine, never the opening view (open to New CEA Link's audience, `PAGE_POLICIES.selector` in auth-policy.js; the two pages lead to each other); its refusal is `role-card.js` | the rules `links-selector-core.js` (`tableRows`, `rosterDayOn`); the month and the side-by-side table `links-selector-render.js` (the Calendar's own cells, Team Week View's); the `?` panel and first-visit orientation `links-selector-tips.js`; the page `links-selector-app.js` + `links-selector.html` + `links-selector.css` (with `index.css`); the swipe is `calendar-swipe.js`'s `months` option |
| Link-design maths — shift classification, custom-time validation, coverage counting (per-type + hour-by-hour), the rest between two duties, design quality checks | `link-designer-design.js` (pure — no DOM/Firebase, imports nothing; tested by `link-designer-design.test.mjs`) |
| The link generator — the two constructions, the contract gate, the minimum-rest repair | `link-designer-generate.js` (pure; imports its constants from `link-designer-design.js`; tested by `link-designer-design.test.mjs` and `link-designer-contract.test.mjs`) |
| Annual Leave Booking section | `admin-al.js` |
| Which AL days consume entitlement, and a member's taken/booked/remaining position | `al-entitlement.js` (pure — no DOM/Firebase; tested by `al-entitlement.test.mjs`) · what a page knows of the clerks' allowances `al-allowance-state.js` |
| CHRISTMAS LEAVE — who is shown on leave on 25/26 December, never counted, and the Boxing Day day in lieu | `christmas-leave.js` (pure; `christmas-leave.test.mjs`) · the whole allowance `entitlementFor` in `al-entitlement.js` |
| WHICH YEAR'S ALLOWANCE a day of annual leave comes out of — a January day may be moved to the year before | `leave-year.js` (pure, no imports; `leave-year.test.mjs`) · Admin panel `admin-leave-year.js` · its save `admin-leave-year-save.js` |
| WHICH YEAR the Admin AL figures describe, when four surfaces each imply one | `admin-al-year.js` (pure — no DOM/Firebase; tested by `admin-al-year.test.mjs`) |
| The recorded-DATES list on Admin, and which year of it is shown | `admin-booked-periods.js` (tested by `admin-booked-periods.test.mjs`) |
| Sick Days Recording section | `admin-sick.js` |
| Huddle upload (admin-only, operations page) | `huddle.js` → `initHuddleUpload` |
| Push notifications card (all staff, settings page) — its wiring / its words | `notif-card.js` → `initNotificationsCard` / `notif-card-core.js` |
| Staff Firebase Auth account setup card | `operations-account-setup.js` |
| Change a Shift — week grid, override entry, bulk bar, save logic | `admin-week-editor.js` (week grid) · `admin-bulk-bar.js` (bulk bar) · `admin-day-change.js` (the preview beside Save) · `admin-shift-types.js` (`PILL_TYPES`) · `admin-week-collect.js` (what a Save asks to write) · `admin-overrides.js` (save logic) |
| An Admin save or delete must not overwrite a colleague's newer edit — the checked commit, and what counts as changed | `admin-override-store.js` · `override-compare.js` · `admin-week-row-state.js` (what each row showed) · `admin-own-write.js` (the page's OWN write is not a colleague's: the rows it touched follow it) · the weekly roster import's Save: `roster-import-save.js` (`saveRosterWrites`) |
| Inline date-range calendar widget (AL and Sick date pickers) | `admin-rangepicker.js` |
| Roster PDF upload, review pipeline, cell state logic | `operations-roster-upload.js` |
| Roster PDF parsing (Cloud Function) | `functions/index.js` (`parseRosterPDF`) + `functions/roster-parse-helpers.js` + `functions/roster-prompt.js` |
| Pay calculator coordinator — autosave, HPP, back-pay; the price-and-paint pass, calculate() | `paycalc-app.js` + `paycalc.html`; `paycalc-calculate.js`; the money cards' inputs `paycalc-card-inputs.js` |
| Pay calculator lightboxes — About, the `?` panels' wiring, the Holiday Pay Premium notice, decimal converter | `paycalc-lightboxes.js` |
| Pay calculator period arithmetic, select UI, nav | `paycalc-periods.js` |
| Pay calculator grade helpers, settings save/load | `paycalc-settings.js` |
| Roster-assist hint bar UI, fill logic, snap persistence | `paycalc-roster-hint.js` |
| Holiday Pay Premium — one figure per tax year (`hppFigureFor`), its one writer, the lead year, each block's source | `paycalc-hpp.js` |
| Holiday Pay Premium arithmetic and reads — variable pay, the hours estimate, shared period decode helpers | `paycalc-hpp-reads.js` |
| Holiday Pay Premium card — what it shows: which premium next, how much, the sources and the fill, the year after | `paycalc-hpp-card.js` |
| Holiday Pay Premium card — "When your payslip arrives": the confirmed figure, and the estimate kept beside it | `paycalc-hpp-confirm.js` |
| Pay calculator payslip header — Prev / Next, meta row, chips, tax-year tabs, print line | `paycalc-payslip-header.js` |
| Back-pay lump sum calculator | `paycalc-backpay.js` |
| Back-pay card — "When your payslip arrives": the estimate kept beside the payslip's figure, and the tax sentence | `paycalc-backpay-ledger.js` |
| Shared date/currency formatters (pure) | `paycalc-format.js` |
| Result-card HTML builders (pure) — summary + breakdown | `paycalc-breakdown.js` |
| Pay calculator `?` panel text | `paycalc-help.js` |
| Pay calculator localStorage keys and data migrations | `paycalc-migrations.js` |
| Every write of Pay data, refused while anything is unread | `paycalc-store.js` |
| Pay maths — tax, NI, gross, thresholds, student loan | `paycalc-calc.js` |
| Pre-fill suggestion engine, override fetch, BH detection | `paycalc-roster-suggestions.js` |
| Navigation panel — burger menu, slide-out drawer, Information links, footer bell | `nav-panel.js` (what it lists: `nav-destinations.js`; its HTML: `nav-panel-markup.js`; its two lightboxes: `nav-drawer-lightboxes.js`; the document rows: `nav-latest-doc.js`; the bell: `nav-bell.js`; the Reference fold: `nav-guide-fold.js`) |
| Whether the ☰ menu offers the Marylebone Newsletter — only while its latest issue is under six weeks old | `newsletter-recency.js` (the Calendar asks once a load; the drawer reads the answer this device keeps) |
| Push notification subscribe/unsubscribe, VAPID key, notification state (shared) | `notif.js` |
| Firestore security rules — write isolation, field validation, admin bypass | `firestore.rules` |
| Shared CSS — colours, typography, badges, layout | `shared.css` and its six files (below) |
| Service worker — caching strategy, version bump | `service-worker.js` |
| Firebase init and Firestore helpers | `firebase-client.js` |
| localStorage wrappers | `ls.js` |
| Cross-file localStorage key constants | `storage-keys.js` |
| Cloud Functions — the composition root (`functions/index.js`); documents (`functions/documents.js`), the Huddle ingest (`functions/huddle-ingest.js`), the Huddle's retention (`functions/huddle-retention.js`); accounts (`functions/auth-endpoints.js` with `functions/account-lifecycle.js` and the account rules `functions/account-rules.js`, the reset-request doorbell `functions/reset-request.js` and its rules `functions/reset-request-rules.js`); push (`functions/push.js`, its transport guards `functions/push-guards.js`, and what every payload looks like, `functions/push-notices.js`); the deploy region (`functions/region.js`, and the browser's address of every function, `function-url.js`); the pay reminder's audience (`functions/pay-reminder.js`) and the admin's Error Log notification (`functions/error-log-notify.js`, its rules `functions/error-log-notice.js`) | `functions/index.js` |
| Railcard at-work reference — cards, GroupSave, season tickets, gateline checks | `railcard-guide.html` + `railcard-guide.css` |
| Print button for every guide, and the FIP per-country print buttons | `guide-print.js` |
| Guide back-arrow retarget (`?from=` → the page you came from, every guide) | `guide-back.js` |
| The "Jump to section" chip bar — jump, scrollspy, sticky offsets, a deep link landing below them (all five guides) | `guide-chips.js` |
| An old address (`links.html`, `overtime.html`) keeping its `#fragment` and `?query` where no redirect is served | `legacy-redirect.js` |
| Shared guide chrome — header, back/PDF buttons, print banner (every guide) | `guide-shell.css` |
| Page-specific styles for staff-guide.html | `staff-guide.css` |
| Page-specific styles for paycalc-guide.html | `paycalc-guide.css` |
| FIP travel guide — country reference; jump links open the target section | `fip-guide.html` + `fip-guide.js` + `fip-guide.css` |
| HTML sanitisation for Huddle viewer (self-hosted) | `purify.es.mjs` |

## Notes on files that work as a group

Each is capped by `doc-parity.test.mjs`, like a row: what the group is and where its rules live, never its history.

### The reset-request queue
Not a module — the pieces a locked-out member's "ask the admin" request passes through, listed together because the design only makes sense whole: AUTH_AND_SESSIONS.md → "The reset-request queue".
- `firebase-client.js` — `requestPasswordReset` (no auth token; its caller cannot sign in), `getResetRequests`, `clearResetRequest`.
- `login-overlay.js` — the request button; `CONFIG.PASSWORD_RESET_REQUESTS` is its kill switch.
- `operations-accounts.js` — the reset requests card (its `#reset-requests` deep link: `operations-app.js`).
- `functions/reset-request.js` — the public endpoint, which resets nothing and pushes to the admin's devices only; its bounds are argued in its header.

### `rangers-guide.css`
The Rangers & Rovers guide's stylesheet: the ranger and rover area passes staff accept or refuse at the gateline, drawn as a dialect of the Railcard guide. A static page with no app modules; its chip bar is `guide-chips.js` and its ⤓ PDF button `guide-print.js`. The page's rules are `.claude/rules/guide-pages.md` → "Rangers & Rovers guide"; each product's evidence is a `GUIDE_SOURCES.md` row, held to the page by `guide-sources.test.mjs`.

### `firestore.rules`
The server-side Firestore security rules, and the authority on access (what the fields mean is `docs/DATA_MODEL.md`). Every access asks a CLAIM, never a bare session — `AUTH_AND_SESSIONS.md` 9, held by `rules-claim-gate.test.mjs` — and the header says how the file is swept: re-read every rule whenever an identity or a claim is added, and restamp its "Last swept" line. Deployed by `deploy-rules.yml`; a field a client starts writing ships rules-first (CLAUDE.md → Workflows). Verify with `npm run test:rules` and `firestore-contract-parity.test.mjs`.

### `storage.rules`
The Firebase Storage rules for the three document folders — `huddles/`, `circulars/`, `newsletters/` — admin-only to read, write and delete, at most 20 MB (`MAX_FILE_BYTES` in `functions/index.js` must match) and PDF or Word only; every other path is denied. Staff never open a file through these rules: the short-lived signed url and the stored url both bypass them. Verify with `npm run test:rules`.

### `index.css` / `admin.css` / `paycalc.css` / `operations.css` / `settings.css` / `link-designer.css` / `trains.css` / `newlink.css` / `links-selector.css`
Each app page's own stylesheet, linked after `shared.css`: a visual change specific to one page goes here, and anything two pages share goes in `shared.css`. The Links Selector also loads `index.css`, so a change to the Calendar's grid reaches it too. `index.css` and `admin.css` are seven files each, and `operations.css` and `paycalc.css` six (`index-*.css`, `admin-*.css`, `operations-*.css` and `paycalc-*.css`, the same list).

### `guide-shell.css`
The shared chrome of the five guide pages, linked first on each: the sticky header, the chip bar, the section heading and link style, the footer, the print rules, the Inter `@font-face` and the guides' palette tokens. Change guide chrome here once. The guides do not load `shared.css`, so a rule added only there never reaches them. Full specification: `.claude/rules/guide-pages.md`.

### `guide-doc.css`
The shared styles of the two document-style guides (`staff-guide.html`, `paycalc-guide.html`), loaded between `guide-shell.css` and each page's own CSS: the content wrapper, the two-column print layout, the boxes, numbered steps and tables. A change reaches both guides, so check both in print preview.

### `staff-guide.css` / `paycalc-guide.css` / `railcard-guide.css` / `fip-guide.css` / `rangers-guide.css`
Each guide page's own stylesheet, linked after `guide-shell.css` (and after `guide-doc.css` on the two document guides). A visual change specific to one guide goes here; the rules per guide are `.claude/rules/guide-pages.md`.

### `shared.css`
The CSS every app page shares (the guides load none of it): the `:root` tokens — colours, surfaces, motion, the type scale, and `--font-sans` with the self-hosted Inter — and the shared components, from `.app-header` and the drawer to the lightboxes, buttons, pills, `.touch-only` and the shared `@media print` rules. Never hardcode a hex colour (`css-hex-parity.test.mjs`). Tokens, surfaces, motion, the header and the control recipes: `.claude/rules/css-tokens.md`. Served as seven files, one component each, linked in the order that is the cascade (`STYLESHEET_PARTS`, `scripts/app-pages.mjs`); each file's header says what it holds.

## The tree

```
roster-app/
├── index.html              ← main PWA app (HTML only)
├── admin.html              ← staff self-service portal: AL booking, absence, override list
├── operations.html         ← admin-only Operations page: the Needs-attention strip, the document upload cards and links, the Roster upload, the Annual Leave sheet, reset requests, account status, Staff Login Accounts, Error Log, Usage and App Speed
├── settings.html          ← the Settings STATUS page: Your account, This device, Your data — cards open by their state; what each state means is settings-status.js
├── paycalc.html            ← pay calculator (HTML only)
├── calendar-app.js         ← coordinator for index.html: event wiring, the Prev/Next/Today buttons, the access hooks, notification wiring. See also calendar-loading.spec.js, calendar-redraw.test.mjs.
├── calendar-state.js       ← display month/year state for index.html (getters/setters + persistViewedMonth). See also calendar-state.test.mjs.
├── calendar-swipe.js       ← Pointer Events swipe carousel for index.html: initSwipeHandler, isSwipeCooldown, and a press letting go of a finger not yet swiping (`abandonPendingGesture`). Tested by calendar-swipe.test.mjs; see also calendar-swipe-redraw.spec.js.
├── calendar-swipe-hint.js ← the Calendar's one-time swipe hint on a touch screen (`initSwipeHint`, `dismissSwipeHint`). Tested by calendar-swipe-hint.test.mjs; see also calendar-swipe-redraw.spec.js.
├── calendar-al-lightbox.js ← the Calendar's annual-leave panel and day-detail panel (`initCalendarLightboxes`), every badge from the grid's own authorities. Tested by calendar-al-lightbox.test.mjs. See also lightbox-transform-parity.test.mjs, day-detail-explains.test.mjs.
├── calendar-day-sheet.js ← the tapped day kept above the phone day sheet (`liftDayAboveSheet`), and the sheet's tint from the day tapped (`daySheetKind`). Tested by calendar-day-sheet.test.mjs and satin-day-kind.test.mjs.
├── calendar-initial-fetch.js ← the Calendar's initial three-month override read and the sync chip: two-phase, cache first then the server (AUTH_AND_SESSIONS.md → "The two-phase load (E1)"). See also calendar-initial-fetch.test.mjs.
├── calendar-keyboard.js    ← keyboard navigation, the page shortcuts (`initCalendarShortcuts`: they press the page's own buttons) and the hover tooltip for index.html. See also calendar-keyboard.test.mjs, calendar-swipe-redraw.spec.js, calendar-day-detail.spec.js.
├── calendar-month-jump.js  ← the month/year jump picker opened from the month heading (`initMonthJump`). Tested by calendar-month-jump.test.mjs. See also calendar-access.spec.js.
├── calendar-month-head.js  ← what the month's heading decides as the page lives: the real ‹ › and name picker in the month on screen, inert copies in every other panel, the name's line stacked when it cannot fit (the page's own since SATIN_ONLY_PLAN.md 2.11); the Links Selector's too. Tested by calendar-month-head.test.mjs; see also satin-calendar.spec.js
├── calendar-month-nav.js ← where Prev/Next stop (`monthAtBoundary`), the date 📝 Admin opens on (`adminDateFor`), today's pulse and the month announcement. Tested by calendar-month-nav.test.mjs.
├── calendar-access.js ← the Calendar's ACCESS GATE: the front door or come-back card, `calendarAccessReady`; only a named member is granted. **Read its header first.** Tested by calendar-access.test.mjs. See also AUTH_AND_SESSIONS.md, calendar-access.spec.js.
├── calendar-lock-slot.js ← the ONE place a card can stand in for the Calendar grid, and the workspace it hides; at most one card, no decisions. Exercised through calendar-access.test.mjs and e2e/calendar-access.spec.js
├── calendar-lock-cards.js ← the cards that can stand where the Calendar goes (sign-in, its can't-load fallback, no connection, come-back): it DRAWS, `calendar-access.js` DECIDES. Its header
├── calendar-access-core.js ← the PURE rules behind the gate: the viewer identity (for the teardown), `decideAccess`, notice audiences (members only). **No client file shapes, sends or compares a PIN.** Tested by calendar-access-core.test.mjs. See also CALENDAR_DATA.md.
├── calendar-snapshot.js ← the member's OWN roster kept on this device so the Calendar opens instantly while sign-in is checked; bounded, deleted on any refusal. Tested by calendar-snapshot.test.mjs and e2e/calendar-access.spec.js
├── calendar-own-copy.js ← WHEN the Calendar shows and keeps that copy: the paint before the grant, the save after a render, what is kept (`ownMonthsToStore`). Tested by calendar-own-copy.test.mjs and e2e/calendar-access.spec.js
├── calendar-data-state.js  ← what the Calendar KNOWS about a month's overrides, and so what it may SHOW. Pure; the four states: its header. Tested by calendar-data-state.test.mjs. See also CALENDAR_DATA.md.
├── calendar-legend.js ← the month legend: which keys apply and whether a legend applies at all. Reasoning: its header. Tested by calendar-legend.test.mjs
├── calendar-overrides.js   ← the Calendar's Firestore override cache: range fetches, the phase-1 cache read, the access gate, the read ticket and the write ordering — each rule argued beside its code. See also calendar-overrides.test.mjs.
├── calendar-notices.js     ← the Calendar page's one-time notices (`initCalendarNotices`); new index.html notices land here. Live ones: the new-notice skill
├── calendar-member.js      ← team member selection for index.html (dropdown, current member, stale-name handling). See also calendar-member.test.mjs.
├── calendar-member-messages.js ← the stale-member banner's words (`staleMemberLine`) and the first-run "Choose your name" prompt; WHEN each shows is calendar-app.js's. Tested by calendar-member-messages.test.mjs.
├── calendar-renderer.js    ← the Calendar's cells and grid in Satin's shape (each day's face, `cellFace`; the heading's places for its controls), and what a month shows (`monthOnScreen`, which the legend asks too). See also calendar-renderer.test.mjs, calendar-day-detail.spec.js.
├── shift-words.js          ← the words for a day, one ladder for every surface. Pure. Tested by day-detail-explains.test.mjs
├── calendar-huddle-viewer.js    ← the Huddle viewer overlay (`#huddle`), including the per-table scroll boxes. See also calendar-huddle-viewer.test.mjs.
├── huddle-table-grid.js ← which Huddle cells are really in COLUMN 1, walking the grid as the browser does. Pure. Tested by huddle-table-grid.test.mjs. See also pages.spec.js.
├── calendar-doc-viewer.js  ← the Circular/Newsletter in-app viewer (`#circular` / `#newsletter`), separate from the Huddle viewer. See also calendar-doc-viewer.test.mjs.
├── doc-viewer-common.js    ← the two document viewers' shared parts: the saved-copy pill, the carried tap, the tap's history step.
├── nav-panel.js            ← the shared nav drawer's COORDINATOR: open/close, its one history entry, the delegated click, the Tab trap, sign-out, the reset; wires the modules below and drawer-drag.js. See also nav-panel.test.mjs, coordinator-ratchet.test.mjs.
├── nav-panel-markup.js     ← the drawer's HTML, drawn from what nav-destinations.js lists. See also nav-panel.test.mjs, firestore-contract-parity.test.mjs.
├── nav-drawer-lightboxes.js ← the drawer's info panel and App Notices, and the one lifecycle they share (never createLightbox). See also nav-panel.test.mjs.
├── nav-latest-doc.js       ← the drawer's Circular and Newsletter rows: open the latest issue in one tap. See also nav-panel.test.mjs.
├── nav-bell.js             ← the drawer footer's notification bell; the push logic is notif.js's. See also nav-bell.test.mjs.
├── nav-guide-fold.js       ← the drawer's Reference fold and the guide search's lazy load. See also nav-guide-fold.test.mjs, guide-index-parity.test.mjs.
├── nav-rail.js             ← the drawer standing as a RAIL beside the page (the new design on a wide screen): its role, never hidden. See also nav-rail.test.mjs, satin-pages.spec.js.
├── nav-destinations.js     ← the drawer's destinations and pill gates as DATA; imports nothing
├── admin-day-change.js     ← Change a Shift's before → after for each staged day, beside Save and in the receipt, by the save's own leave plan. See also admin-saves.spec.js.
├── doc-dates.js            ← the ☰ menu's date beside the Daily Huddle, Circular and Newsletter (what the Calendar last heard). See also doc-dates.test.mjs.
├── newsletter-recency.js   ← whether the ☰ menu offers the Marylebone Newsletter (latest issue under six weeks old). See also calendar-documents.spec.js, operations.spec.js.
├── notice-archive.js       ← the App Notices archive's rules and its never-throwing read. See also notice-archive.test.mjs.
├── notice-photo-viewer.js  ← a notice's photo, whole: one viewer a tap on any notice photo fills and opens over its notice. See also notice-photo-viewer.test.mjs.
├── guide-search.js         ← the PURE rules of cross-guide search, including the one tokeniser shared with the index generator. Tested by guide-search.test.mjs
├── guide-index.js          ← GENERATED cross-guide search index — do NOT hand-edit; `npm run generate:guide-index` with any guide-content change. Pinned by guide-index-parity.test.mjs
├── nav-guide-search.js     ← the drawer's guide search box, lazy-loaded with the index on first focus
├── install-prompt.js ← the one-off "add to home screen" strip on the Calendar, plus `installRoute`; never shown with the notification prompt. Its header. See also install-route.test.mjs.
├── mirror-move-words.js ← the main address (`MAIN_ADDRESS`), held equal to mirror-gate.js's copy by mirror-gate.test.mjs; no imports
├── mirror-gate.js ← CLASSIC script: at the GitHub Pages mirror every device is sent to moved.html, which it then fills. Tested by mirror-gate.test.mjs
├── calendar-notif-prompt.js ← the Calendar's one-off notification prompt and the silent subscription renewal; for a member signed in by name only. Its header. Tested by calendar-notif-prompt.test.mjs
├── calendar-doc-access.js ← whether this Calendar may read the DOCUMENTS (Huddle, Circular, Newsletter): the gate their viewers and drawer links consult, read from `calendar-access-state.js`. Its header. Tested by calendar-doc-access.test.mjs
├── calendar-access-state.js ← whether Calendar access is HELD right now — the one copy, with one write, read by both the roster gate and the document gate. Its header. Tested by calendar-access-state.test.mjs
├── calendar-about.js ← the Calendar's About panel from its header logo, its "Calendar shown" report line (`calendarShownLine`), and Team View's ? panel. Tested by calendar-about.test.mjs.
├── calendar-redraw.js ← WHEN the Calendar page may draw and what its next draw owes (start-up stages, the swipe wait, owed focus); draws nothing. Its header. Tested by calendar-redraw.test.mjs. See also calendar-swipe-redraw.spec.js.
├── calendar-drawer.js ← the Calendar's menu for the saved session, and its rebuild after an in-place sign-in. Its header. Tested by calendar-drawer.test.mjs and e2e/calendar-access.spec.js
├── text-scale.js ← how much larger the phone draws text than the stylesheet asks, and the tier the Calendar's rows key on (`data-text-scale`). Its header. Tested by text-scale.test.mjs. See also calendar-phone-layout.spec.js.
├── notif.js                ← shared Web Push: support and state, enable/disable, sign-out release, the Pages mirror read. See also notif.test.mjs.
├── display-mode.js         ← the platform reads: an installed app (`isStandalone`) and iOS (`isIOS`). Tested by display-mode.test.mjs
├── select-sheet.js ← the app's OWN dropdown; the native `<select>` stays as the value holder. What an edit can break: its header, select-sheet-parity.test.mjs. Tested by select-sheet.test.mjs, select-sheet-pick.test.mjs. See also calendar-member-picker.spec.js.
├── overlay.js              ← the overlay layer's front door: `createLightbox`, the scroll lock, `openNoticeIfClear` and the in-app confirm/prompt dialogs; re-exports the four below, so every import comes from here. See also overlay.test.mjs, overlay-history.test.mjs.
├── overlay-history.js      ← the Android Back stack, `whenHistorySettled` and `followLinkOutOf`; re-exported by overlay.js. Tested by overlay-history.test.mjs
├── overlay-focus.js        ← the Tab trap and the guard for focus moves no key reports; re-exported by overlay.js. See also overlay.test.mjs.
├── overlay-panel-scroll.js ← a scrolling panel's "more below" fade and its pinned ✕; re-exported by overlay.js. See also overlay.test.mjs.
├── overlay-fade.js         ← an overlay's fade out, the one copy: `dismissOverlay` and the drawer's two lightboxes finish through it
├── sheet-drag.js ← the five phone BOTTOM SHEETS' one handle drag (`wireSheetDrag`); their shape is shared.css's `.lb-sheet`. Tested by sheet-drag.test.mjs. See also picker-sheets.spec.js.
├── drawer-drag.js ← the menu drawer's swipe left to close (`wireDrawerDrag`), with the sheets' own close rule on its side; its slide is shared-nav.css's `--drawer-drag`. Tested by drawer-drag.test.mjs and nav-drawer-swipe.spec.js
├── card-collapse.js        ← a card's collapsible header and the deep link that opens a collapsed card by name; re-exported by overlay.js
├── date-picker.js          ← the brand-styled single-date picker over a hidden native `<input type="date">`. **Its CSS is in `shared.css`**
├── date-format.js          ← the app's OWN date vocabulary and month/day tables, and the ISO day (`formatISO`, `parseISODate`). Pure. Tested by date-format.test.mjs and month-vocabulary-parity.test.mjs
├── about-lightbox.js       ← the shared About panel, plus `wireHeaderLogo` — the only wiring of a sub-page's header logo. Used by every app page
├── role-card.js            ← the `.role-card` refusal a page draws at run time (New CEA Link, Links Selector)
├── tips-lightbox.js        ← the shared per-card Tips panel. See also tips-content.test.mjs.
├── timetable-notice-words.js ← the App Notices records of the Calendar's three retired notices about the new timetable (calendar-notices.js corrects them on every load).
├── glossary.js            ← "Glossary": the roster words, one line each, and which `?` panels link to them; shown in the page's Tips panel. See also glossary.test.mjs, e2e/glossary.spec.js.
├── login-overlay.js        ← the shared in-place sign-in overlay for every page that signs in, as a modal or inline (the Calendar's front door). Its header. See also auth.spec.js, calendar-access.spec.js.
├── login-core.js           ← the sign-in card's DOM-free rules, including the 30-second typed sign-in deadline (`SIGN_IN_GIVE_UP_MS`) and the set-password marker's hold; login-overlay.js re-exports them. Tested by login-overlay.test.mjs
├── login-markup.js ← the sign-in card's markup, and nothing else: no imports, no DOM, no state. The unit suites draw it in a real DOM (test/fake-dom.mjs), so their card is the card
├── password-force.js ← the MANDATORY "set your own password" overlay (AUTH_AND_SESSIONS.md → "The forced password overlay"). **It FAILS OPEN** — its header says why. Tested by password-force.test.mjs and password-force-wiring.test.mjs. See also page-contract-parity.test.mjs.
├── session.js              ← shared auth/session: re-establishing the Firebase session, the pre-warm, the local session, and the named-vs-anonymous identity signals. See also coordinator-ratchet.test.mjs.
├── silent-sign-in.js      ← the RULES of the sign-in nobody typed (pure); session.js keeps the memory. Its header. Tested by session.test.mjs. See also AUTH_AND_SESSIONS.md.
├── auth-state-core.js      ← the PURE identity state machine (AUTH_AND_SESSIONS.md → Architecture). Tested by auth-state-core.test.mjs
├── auth-state.js           ← the auth STORE over that reducer; session.js feeds it. AUTH_AND_SESSIONS.md → Architecture. See also auth-state.test.mjs, session.test.mjs.
├── auth-policy.js          ← page AUTHORISATION: the page policies and the drawer's pill gates. CLIENT UX only — the server rules are the boundary. See also AUTH_AND_SESSIONS.md, auth-policy.test.mjs, page-contract-parity.test.mjs.
├── sw-register.js          ← shared service-worker registration and update lifecycle. Reasoning beside each rule. Tested by sw-register.test.mjs
├── splash-watchdog.js      ← CLASSIC (non-module) recovery script for index.html, so it runs even when the module graph fails: one guarded reload, then a Reload / Reset-cache panel. Tested by splash-watchdog.test.mjs
├── festive.js ← Christmas 2026; festive.test.mjs.
├── error-reporter.js       ← the shared uncaught-error reporter, writing to Firestore `clientErrors`; its header has the three call shapes, the start-up hold and the per-load limit. See also error-reporter.test.mjs, error-reporter-startup.test.mjs.
├── last-error.js           ← the last real error this page caught, quoted by the bug-report email (no imports, so About works without Firebase).
├── fetch-timeout.js ← the time bound on every Cloud Function call, and on a file read by silence. **A timed-out WRITE is never reported as not having happened.** Tested by fetch-timeout.test.mjs
├── usage-reporter.js ← the shared anonymous usage recorder (no identity stored). Tested by usage-reporter.test.mjs
├── usage-stats.js          ← pure usage maths behind the Usage card
├── perf-reporter.js        ← the shared anonymous latency recorder behind the App Speed card; only time somebody spent waiting is counted. See also perf-reporter.test.mjs.
├── perf-stats.js           ← pure latency maths behind the App Speed card
├── calendar-team-view.js        ← Team Week View; its overrides come from the SHARED month fetch, with no Firestore read of its own. See also CALENDAR_DATA.md, calendar-team-view.spec.js.
├── calendar-team-week.js        ← PURE: Team View's week — the Sunday it opens on and moves to, its dates, its label. Tested by team-week-start.test.mjs
├── calendar-team-chrome.js      ← what changes around the grid as Team View opens or closes: the Team button, the legend, the landscape page
├── calendar-team-onwith.js      ← Team View's "On with" card: the colleagues whose duties overlap a member's shift, by role, today onwards, above the week grid. See also team-overlap.js, calendar-team-onwith.test.mjs, calendar-team-view.spec.js.
├── team-overlap.js              ← PURE: which shifts overlap and for how long, across midnight and the days either side. Tested by team-overlap.test.mjs
├── calendar-tips.js             ← CARD_TIPS for Team Week View's `?`, in the shared Tips panel (tips-lightbox.js). See also tips-content.test.mjs.
├── calendar-first-grant.js ← the first grant's member-only steps — the claim sweep and the forced set-password step — and the promise the notices wait on (`createFirstGrant`). Tested by calendar-first-grant.test.mjs. See also auth.spec.js.
├── al-contract.js ← a member's CONTRACT leave allowance for a year (a Dispatcher's `lieuDays` too; a figure stored from the clerks' sheet replaces it); read it through `entitlementFor`. Pure; tested by al-entitlement.test.mjs
├── al-allowance-figures.js ← the allowances stored from the clerks' sheet (`alAllowances`) that this page has read, which `getALEntitlement` asks. Pure; tested by al-allowance-figures.test.mjs
├── al-allowance-read.js ← reads those stored allowances in, never holding a surface up; failed or slow, the code's figures are drawn, said to be unchecked. Tested by al-allowance-figures.test.mjs
├── al-allowance-state.js ← what a page knows of those allowances (loaded, checking, stale, unchecked) per scope, and the line for each — one account for Admin's banner and the Calendar's leave panel. Tested by al-allowance-state.test.mjs
├── al-entitlement.js ← which annual-leave days consume entitlement and where that leaves a member — the ONE answer every surface asks. Its header. Pure; tested by al-entitlement.test.mjs
├── al-leave-file.js ← THE LEAVE FILE: the sealed contract between the session that reads the clerks' workbook and the Operations card. Pure; tested by al-leave-file.test.mjs
├── al-leave-compare.js ← the leave sheet beside the app, person by person and day by day, judged by the app's own rules; writes nothing. Pure; tested by al-leave-compare.test.mjs. See also operations.spec.js.
├── al-leave-plan.js ← what one Save of the Annual Leave sheet writes, person by person. Pure; tested by al-leave-plan.test.mjs
├── al-leave-log.js ← that Save's upload log, and what its Undo takes back. Pure; tested by al-leave-plan.test.mjs
├── al-leave-save.js ← the Annual Leave sheet's Save against Firestore, the upload log and the Undo. Tested by al-leave-save.test.mjs
├── al-leave-words.js ← every sentence the Annual Leave sheet card says. Pure; tested by al-leave-words.test.mjs
├── christmas-leave.js ← Christmas Day and Boxing Day leave and the Boxing Day lieu day, derived, never stored; `resolveDayShift` is what every surface calls. Its header. Pure; tested by christmas-leave.test.mjs. See also CALENDAR_DATA.md, calendar-leave-panel.spec.js, admin-leave-records.spec.js.
├── leave-year.js ← WHICH YEAR'S ALLOWANCE a day of leave comes out of (a January day may carry `leaveYear`). Pure; tested by leave-year.test.mjs
├── admin-leave-year.js ← the Admin AL card's "Which year's allowance" panel; draws, decides nothing. Tested by admin-leave-year.test.mjs
├── admin-leave-year-save.js ← the save behind that panel, in one checked transaction. Tested in admin-overrides.test.mjs
├── admin-al-year.js ← WHICH YEAR the Admin AL figures describe. Pure; tested by admin-al-year.test.mjs
├── admin-al-banner.js ← the AL card's allowance banner and its header chip. Tested by admin-al-banner.test.mjs
├── admin-al-projection.js ← WHAT AN AL BOOKING WILL DO, decided once for preview, warning and write. Its header. Tested by admin-al-projection.test.mjs. See also admin-overrides.test.mjs.
├── admin-week-row-state.js ← what a week-grid row looks like in each state, and a week's staged rows as draft data; works from the row element alone. See also admin-week-editor.test.mjs, admin-own-write.test.mjs, admin-overrides.test.mjs.
├── admin-day-pills.js ← which changes one week-grid day takes, refused at its pills (layer 1 of the Sunday rule). Its header. See also admin-day-pills.test.mjs.
├── admin-own-write.js ← what the page's own write does to the week on screen: only the touched days redraw. Its header
├── admin-bulk-apply.js ← what the week card's bulk Apply is waiting for, and the days it left alone; not a layer of the Sunday rule
├── admin-bulk-bar.js ← the week card's bulk bar: its type, count, tick buttons and the Apply press (layer 2 of the Sunday rule). Its header. See also admin-week-grid.spec.js.
├── admin-time-inputs.js ← the Admin week grid's time boxes. Its re-entry guard is load-bearing on iOS — the header says why. See also admin-week-grid.spec.js.
├── admin-week-collect.js ← what one press of the week grid's Save asks to write (Sunday rule layer 6). Its header. Tested by override-utils.test.mjs
├── admin-week-save-flow.js ← one press of the week grid's Save: collect, refuse, wait, plan, commit. Tested by admin-week-save-flow.test.mjs; see also admin-saves.spec.js
├── admin-al-week-save.js ← what one week-grid save does about its annual leave, and the same for a Saved Changes delete. Its header. Pure; tested by admin-al-week-save.test.mjs
├── al-swapped-days.js ← which rest days a leave booking must settle, and which an absence range leaves alone. Pure; tested by al-swapped-days.test.mjs
├── admin-al-spare-note.js ← the one sentence the AL booking preview says about Spare days. Pure; tested by admin-al-spare-note.test.mjs and e2e/admin-leave-spare.spec.js
├── admin-period-dates.js ← what a run of booked dates is and how it reads. **A gap is not a day off.** Pure; tested by admin-period-dates.test.mjs
├── admin-booked-periods.js ← the recorded-dates list on admin.html and which year of it is shown. Its header. Tested by admin-booked-periods.test.mjs
├── admin-period-delete.js ← a Recorded-dates row's ✕: what one period delete does, in order, every dependency injected. Its header. Tested by admin-period-delete.test.mjs
├── admin-confirm-bar.js ← the over-allowance question's bar on admin.html: whose question it is, what Save anyway does, asking it again. Its header. Tested by admin-confirm-bar.test.mjs
├── two-tap.js ← the two-tap destructive control (arm, then confirm), shared by Admin's lists and Operations. Its header. Tested by two-tap.test.mjs
├── feedback-line.js ← a feedback line's one fade, cancelled by every later write to it. Tested by two-tap.test.mjs
├── print-guard.js      ← can `window.print()` work here (not in an iOS home-screen app); every print control uses `printOrExplain`. Tested by print-guard.test.mjs
├── print-notice.js     ← Ctrl+P where a page prints a note: the note, as a dialog. Tested by print-notice.test.mjs
├── clock-input.js      ← the rules of a TEXT clock box, shared by every page with one, and each box's memory of whether its digits are an EDIT. Tested by clock-input.test.mjs
├── override-utils.js   ← override, member-start and shift helpers, including `resolveEffectiveShift` (the override→display ladder); re-exports other-day.js. See also coordinator-ratchet.test.mjs.
├── other-day.js        ← the Other-day value grammar (`OTHER_FLAVOURS`, parse/compose) and how one pays (`resolveOtherPay`); `isRestShift`. Pure; tested by override-utils.test.mjs. See also firestore-contract-parity.test.mjs.
├── admin-app.js            ← coordinator for admin.html; its body is an exported `init()` run by admin-boot.js. See also coordinator-ratchet.test.mjs.
├── admin-tips.js           ← CARD_TIPS for admin.html's `?` panels. Pure data
├── admin-boot.js           ← two-line bootstrap for admin.html (CSP blocks inline module scripts)
├── operations-app.js       ← coordinator for operations.html: session guard and card wiring; body is `init()`, run by operations-boot.js. See also coordinator-ratchet.test.mjs.
├── operations-accounts.js  ← Account status (work emails, Reset) and the reset-request queue. See also operations.spec.js.
├── operations-account-row.js ← ONE Account status row, drawn from the ledger of what is busy and what the last answer said, so a redraw never forgets either. Tested by operations-accounts.test.mjs
├── operations-reports.js   ← what the Operations reporting cards SHARE; owns no card, and is not a re-export barrel (its header says why)
├── operations-errors.js    ← the Error Log card, with a no-silent-caps banner and a bug-report copy
├── operations-usage.js     ← the Usage card: page and document opens, active accounts, the exact sign-in figures
├── operations-speed.js     ← the App Speed card; the rules every figure keeps: its header
├── operations-attention.js ← the "Needs attention" strip: an index of exceptional card states; no reads, no navigation. Tested by operations-attention.test.mjs
├── operations-reset.js     ← what Account status's Reset asks (incl. the lost-phone box) and every sentence about its answer. Pure; tested by operations-reset.test.mjs and e2e/operations.spec.js
├── operations-doc-links.js ← the Document links card (Check, then Replace) and the words of every outcome; the work is functions/doc-link-rotation.js. Tested by operations-doc-links.test.mjs and e2e/operations.spec.js
├── operations-al-sheet.js ← the Annual Leave sheet card: a leave file in, each member's records read whole, every difference drawn as text; nothing kept. Driven by e2e/operations.spec.js
├── operations-al-save.js ← that card's Save: per-person confirmations, the receipt and the Undo. Driven by e2e/operations.spec.js
├── operations-doc-uploads.js ← the Circular and Newsletter upload cards' configuration; the card itself is doc-upload.js
├── operations-status-chips.js ← Satin: each folded section's state on its row (the documents' latest dates, login accounts)
├── operations-tips.js      ← CARD_TIPS for operations.html's `?` panels. Pure data. See also operations.spec.js.
├── operations-boot.js      ← two-line bootstrap for operations.html (CSP blocks inline module scripts)
├── settings-status.js ← what the Settings cards' states MEAN and which open; runs no reads. **Silence is not success.** Pure; tested by settings-status.test.mjs. See also settings.spec.js.
├── settings-app.js         ← coordinator for settings.html; body is `init()`, run by settings-boot.js; driven by e2e/settings.spec.js
├── settings-tips.js        ← CARD_TIPS for settings.html's `?` panels. Pure data. See also tips-content.test.mjs, settings-status.test.mjs.
├── settings-password-card.js ← the Settings Password card: migration status and the change-password form; `passwordSaving()` holds the reload and sign-out. Driven by e2e/settings.spec.js
├── settings-install-card.js ← the Settings Install card, and the hold on the browser's install offer from page start. Driven by e2e/settings.spec.js
├── settings-boot.js        ← two-line bootstrap for settings.html (CSP blocks inline module scripts)
├── satin-flag.js           ← whether a page wears Satin ("the new design"): yes on every device since 2.0, no only where the browser suite asks (`legacyForTests`, `satinWanted`). Goes in Part 3. Tested by satin-flag.test.mjs
├── windows-emoji.js        ← the app's own emoji (Noto) on a Windows computer: `html.sp-win`, and the whole set fetched for offline. Every page (satin-common.js) and every guide (guide-print.js). Tested by windows-emoji.test.mjs
├── satin-common.js         ← what every Satin page shares at run time: the menu, the pop-ups, the sign-in cards, the sub-pages' masthead, Satin's paper masthead, and the watcher that keeps them dressed. Driven by e2e/satin-calendar.spec.js and e2e/satin-pages.spec.js
├── satin-dress-cards.js    ← Satin at run time on every app page (the Calendar's coordinator imports it statically since 2.11; each card page's, and satin-boot.js, on a Satin device): what every page shares, started by the page's key. Driven by e2e/satin-pages.spec.js
├── satin-early.js          ← CLASSIC (non-module) script, FIRST in the head of every card page (not the Calendar's since 2.11, nor the guides'): puts `satin-early` on <html> before the first paint on a device that will wear Satin, and adds the page's starter, satin-boot.js. It must give satin-flag.js's answer: tested by satin-early.test.mjs
├── satin-boot.js           ← starts THE NEW DESIGN (Satin) on a card page WITHOUT waiting for the page's own script (added by satin-early.js on a Satin device only); it imports satin-dress-cards.js statically, never with import()
├── huddle.js               ← the Daily Huddle manual upload card on Operations. See also dependency-pin-parity.test.mjs.
├── notif-card.js           ← the Settings Notifications card's wiring. Tested by notif-card.test.mjs. See also settings.spec.js.
├── notif-card-core.js      ← what that card SAYS for each device and state. Pure; tested by notif-card-core.test.mjs
├── doc-upload.js           ← the shared Operations upload-card skeleton (Huddle, Circular, Newsletter): pick, validate, optional transform, upload, feedback. See also doc-upload.test.mjs.
├── operations-account-setup.js ← Staff Login Accounts: the provisioning button and the read-only audit above it. Its header. Tested by operations-account-setup.test.mjs
├── admin-al.js             ← the Annual Leave Booking card: a config wrapper over admin-range-booking.js. See also admin-range-booking.test.mjs, admin-al-projection.test.mjs.
├── admin-sick.js           ← the Record Absence card: a config wrapper over admin-range-booking.js. See also admin-leave-booking.spec.js.
├── admin-range-booking.js  ← the shared skeleton of the two date-range booking cards. See also admin-range-booking.test.mjs.
├── admin-save-receipt.js ← what a save actually DID, day by day; a removed day is named, not omitted. Pure; tested by admin-save-receipt.test.mjs
├── slow-save.js ← the one line shown while a save waits for the server; never says "saved" (its header says why). Tested by slow-save.test.mjs and e2e/admin-saves.spec.js
├── typed-since.js ← has the person typed something new into a box while its write was out? Then the answer does not redraw it (Settings' work email). Tested by typed-since.test.mjs and e2e/settings.spec.js
├── admin-shift-types.js ← the shift-type table Change a Shift speaks. **`PILL_TYPES` is the ONE declaration of which pills exist and in what order.** Tested by admin-shift-types.test.mjs
├── admin-week-editor.js ← the seven-day grid, its pills and everything staged but not saved (the bulk bar is admin-bulk-bar.js). Its header. See also admin-week-editor.test.mjs, admin-week-grid.spec.js.
├── admin-saved-changes.js ← the Saved Changes list and both delete paths; it may not claim completeness it does not have. Its header. See also admin-saved-changes.test.mjs, admin-leave-records.spec.js, admin-saves.spec.js.
├── admin-saved-changes-render.js ← PURE: the Saved Changes list's words and markup.
├── admin-override-store.js ← the Admin override cache, its staged reads and their on-screen states, and whether the allowances are known. Its header
├── override-id.js ← the ONE document id a manual override for a member and date is written to. Pure; its header. See also override-utils.test.mjs, admin-overrides.test.mjs.
├── override-compare.js ← whether the server's copy of a day is still the record the page showed. Pure; its header. See also admin-override-store.test.mjs, operations-roster-upload.test.mjs, admin-overrides.test.mjs, signed-in.spec.js.
├── admin-override-coverage.js ← what the Admin override cache KNOWS: authority comes from what was REQUESTED, never from the data. Pure; tested by admin-override-coverage.test.mjs
├── admin-shift-rules.js    ← shift-length, rest and day rules for Change a Shift; it decides, the caller paints. Its header. Tested by admin-shift-rules.test.mjs
├── admin-overrides.js      ← Change a Shift COORDINATION: the write paths, rule validation and the section wiring. See also admin-overrides.test.mjs.
├── admin-week-head.js ← what the week's heading decides as the page lives: the hairline while it is stuck, the name and "This week" on one line, Many days at once folded on a computer (the page's own since Admin's move, SATIN_ONLY_PLAN.md 2.9). Covered by e2e/satin-pages.spec.js
├── admin-week-swipe.js ← the week-grid SWIPE on admin.html (Pointer Events; not shared with calendar-swipe.js). Covered by e2e/admin-week-grid.spec.js
├── admin-rangepicker.js    ← the inline date-range calendar. See also admin-rangepicker.test.mjs.
├── admin-deep-link.js ← where a hash on admin.html LANDS, including nested targets. Tested by admin-deep-link.test.mjs. See also admin-leave-booking.spec.js.
├── admin-feedback.js ← Change a Shift's feedback: the line under the week editor and the toast at the foot of the page.
├── roster-alignment.js ← whether a roster read is trustworthy or a day out, judged against the member's own base pattern; and which week the form offers first. Its header. Tested by operations-roster-upload.test.mjs. See also operations.spec.js.
├── roster-cell-rules.js ← what a parsed roster cell MEANS as an override; every path producing a review value goes through it. Tested by roster-cell-rules.test.mjs
├── roster-entry-control.js ← answering an unreadable roster cell in place. Its header. Tested by roster-entry-control.test.mjs. See also operations-roster-upload.test.mjs, operations.spec.js.
├── roster-review-states.js ← the state of each roster-review cell, whether it is ticked, and what a Save writes. **Never "write it" where anything is in doubt.** Its header. See also operations-roster-upload.test.mjs.
├── roster-review-rows.js ← one roster review row's markup per cell state; draws `chosen`, never decides it. Pure; its header. Tested by operations-roster-upload.test.mjs
├── operations-roster-upload.js  ← Weekly Roster Upload COORDINATION: the review table, the file pick, the parse call and a refused Save. Tested by operations-roster-upload-wiring.test.mjs. See also coordinator-ratchet.test.mjs.
├── roster-import-save.js   ← what one Save of the roster review writes, and its refusal line
├── paycalc-app.js          ← coordinator for paycalc.html (wiring, autosave, the result card); body is `init()`, run by paycalc-boot.js. See also the paycalc-*.spec.js files.
├── paycalc-boot.js         ← two-line bootstrap for paycalc.html (CSP blocks inline module scripts)
├── paycalc-sticky-total.js ← the bar that keeps the take-home figure on screen; every guard fixes a reported iOS behaviour (its header). See also paycalc-sticky-total.test.mjs, paycalc-hours-entry.spec.js, paycalc-layout.spec.js.
├── paycalc-role-card.js ← what the calculator says to somebody it will not price; who is refused is pay-audience.js. See also paycalc-role-card.test.mjs, paycalc-grades.spec.js.
├── paycalc-result-headline.js ← which figure is the pay result's headline and what it is called. **An actual is never called an estimate.** Tested by paycalc-result-headline.test.mjs
├── paycalc-ytd-card.js     ← the Year to Date card on the page; owns no rule. Tested by paycalc-ytd-card.test.mjs
├── paycalc-ytd-payoff.js   ← what the Year to Date figures changed, under Income Tax. Tested by paycalc-ytd-payoff.test.mjs
├── paycalc-check-evidence.js ← what the typed payslip lines PROVE for the payslip check’s verdict: the pension, to the penny (call 3). **The tax code is always named.** Tested by paycalc-check-evidence.test.mjs
├── paycalc-ytd-in-place.js ← a year's Taxable Pay typed in the premium card, into an EMPTY Year to Date pair only (call 8). Tested by paycalc-ytd-in-place.test.mjs
├── paycalc-disclosures.js  ← the Pay page's button-and-panel disclosures. Tested by paycalc-disclosures.test.mjs
├── paycalc-payslip-header.js ← how the page names the payslip on screen; labels only. Tested by paycalc-payslip-header.test.mjs
├── paycalc-clear-confirm.js ← the two-tap "Clear all entries": the arm, the countdown and which tap confirms. Tested by paycalc-clear-confirm.test.mjs. See also paycalc-entries.spec.js.
├── paycalc-calendar-figures.js ← the calendar's figures not saved yet: the one derivation, the dashed edge, the Fill receipt. Tested by paycalc-calendar-figures.test.mjs
├── paycalc-save-line.js    ← the "not saved" line: its words and its Retry are one failure's, "saved" only for what storage kept, and who hears it change; and the status line's words for a payslip. Tested by paycalc-save-line.test.mjs. See also paycalc-saving.spec.js.
├── paycalc-unread.js       ← a payslip, its January premium, the back-pay card or the settings that could not be read: says so, no estimate, no writes until Try again. Tested by paycalc-unread.test.mjs
├── paycalc-store.js        ← the write gate: every pay-data write, refused while anything is unread. Tested by paycalc-store.test.mjs
├── paycalc-money-banner.js ← the two opt-in money banners and their ticks and links; "Includes" only when the sum is in the figure. Tested by paycalc-money-banner.test.mjs. See also paycalc-backpay.spec.js.
├── paycalc-lightboxes.js   ← lightbox and About initialisation for paycalc.html. See also paycalc-layout.spec.js.
├── paycalc-lumps-coming.js ← the result card's "Coming up" rows, and the lump the Year to Date line names. Tested by paycalc-lumps-coming.test.mjs
├── paycalc-welcome.js      ← the first-visit welcome's list of the settings the estimate starts from, and its "Mine match — save them". Tested by paycalc-welcome.test.mjs. See also paycalc-welcome.spec.js.
├── paycalc-periods.js      ← period arithmetic and the period select, and the Year to Date source rules. See also paycalc-periods.test.mjs.
├── paycalc-settings.js     ← each payslip's rate, contracted hours, the pension controls and settings persistence. See also paycalc-settings.test.mjs.
├── paycalc-grade-setting.js ← the member's grade setting on this device, whether a payslip can be priced, and what the page says about it. See also paycalc-grade-setting.test.mjs, paycalc-grade-wiring.test.mjs, paycalc-grades.spec.js.
├── paycalc-grade.js        ← which grade each of a payslip's days was worked under, and its words. Pure. See also paycalc-grade.test.mjs.
├── paycalc-roster-hint.js  ← the roster-assist hint bar and its fills. See also paycalc-roster-hint.test.mjs.
├── paycalc-hpp.js          ← the Holiday Pay Premium: one figure per tax year, its one writer, the lead year. See also paycalc-hpp.test.mjs.
├── paycalc-hpp-reads.js    ← the premium's arithmetic and checked reads; writes nothing. Tested by paycalc-hpp.test.mjs
├── paycalc-hpp-schedule.js ← the PURE payslip ↔ tax-year relation for Holiday Pay Premium. Tested by paycalc-hpp-schedule.test.mjs
├── paycalc-hpp-confirm.js ← the premium card's part 4: the January payslip's figure, with the estimate and the difference beside it. Tested by paycalc-hpp.test.mjs
├── paycalc-hpp-card.js    ← what the premium card shows for a year: which premium next, how much, the sources, the year after. Tested by paycalc-hpp.test.mjs
├── paycalc-fill-year.js ← "Fill this tax year from your calendar" and the seven rules that make it safe (its header). Tested by paycalc-fill-year.test.mjs
├── paycalc-year-card.js ← the "This tax year so far" block and its fill control. Its header. Tested by paycalc-year-card.test.mjs
├── paycalc-year-summary.js ← the "This tax year so far" figures. Tested by paycalc-year-summary.test.mjs
├── paycalc-backpay.js      ← the back-pay lump-sum card. See also paycalc-backpay.test.mjs.
├── paycalc-backpay-accrual.js ← what a pay award owes, period by period, and over its whole window (the ONE accrual, invariant 14). Pure. Tested through paycalc-backpay.test.mjs and paycalc-hpp.test.mjs
├── paycalc-backpay-ledger.js ← the back-pay card's part 4: the payslip's figure with the estimate and the difference beside it, and the tax sentence. Tested by paycalc-backpay.test.mjs
├── paycalc-backpay-state.js ← which figure ends up in which back-pay box, and which the member may change. Its header. Tested by paycalc-backpay-state.test.mjs
├── paycalc-pension.js ← WHEN a member was in the pension scheme; an empty timeline means contributing. Its header. Pure; tested by paycalc-pension.test.mjs
├── paycalc-format.js       ← shared pure paycalc formatters and time-input helpers. See also paycalc-format.test.mjs.
├── paycalc-breakdown.js    ← the PURE HTML builders for the pay-result card. Tested by paycalc-breakdown.test.mjs
├── paycalc-form-data.js ← the per-period form ↔ saved-data ROUND TRIP. Tested by paycalc-form-data.test.mjs
├── paycalc-period-merge.js ← what a payslip's save may write when another tab saved it too: the three-way merge and the question it asks. Pure; tested by paycalc-period-merge.test.mjs and paycalc-saving.spec.js
├── paycalc-inputs.js       ← the pay form's input helpers, free of coordinator state so they test against a fake `document`. Tested by paycalc-inputs.test.mjs
├── paycalc-inventory.js ← what a stored pay key IS and what a set of them adds up to — the one authority behind the backup summary and the damage preflight. Tested by paycalc-inventory.test.mjs
├── paycalc-transfer.js ← the pay-data BACKUP FORMAT and import rules; `validateBackup` is the TRUST BOUNDARY. Tested by paycalc-transfer.test.mjs. See also paycalc-key-parity.test.mjs.
├── paycalc-transfer-card.js ← the DOM half of the "Move Your Pay Data" card; restore REPLACES, never merges (its header says why)
├── paycalc-calc.js         ← pure pay maths: tax, NI, student loan, gross, the grades and tax years. See also paycalc-current-year.test.mjs.
├── paycalc-calculate.js ← the ONE price-and-paint pass for the payslip on screen (`createCalculate`); applies no rule of its own. Its hand-offs are pinned by paycalc.test.mjs and paycalc-money-banner.test.mjs.
├── paycalc-card-inputs.js ← what each control on the back-pay and Holiday Pay Premium cards re-runs (`wireBackPayInputs`, `wireHppInputs`). See also paycalc-backpay.spec.js, paycalc-cards.spec.js.
├── paycalc-help.js         ← the Pay Calculator's `?` panel text. Pure data
├── paycalc-migrations.js   ← the paycalc storage keys, the migrations and the saved-period decoder (a corrupt period is surfaced, never dropped)
├── paycalc-roster-suggestions.js ← the roster pre-fill engine. See also paycalc-roster-suggestions.test.mjs.
├── roster-data.js          ← shared: `APP_VERSION`, `CONFIG`, the roster data and its utilities; `signInMembers()` is the one list of who can sign in. See also CALENDAR_DATA.md.
├── html-utils.js           ← `escapeHtml`. Pure. Tested by html-utils.test.mjs
├── number-utils.js         ← a typed number: smart minus, £, thousands or decimal commas. Pure; a figure is read whole or not at all. Tested by number-utils.test.mjs
├── email-utils.js          ← what a work email may be: shape, the Chiltern domain, the Other Staff exception. Tested by email-utils.test.mjs
├── roster-cycle-data.js    ← raw roster cycle arrays, imported by roster-data.js only
├── roster-member-data.js ← the roster's PEOPLE (`teamMembers`), no logic; re-exported by roster-data.js. **World-readable** — the field-by-field argument is on `teamMembers`
├── pay-audience.js        ← WHO the Pay Calculator is for, by the role at the time; and who is SENT the pay reminder (`sentPayReminder`, the server's rule). Pure. Tested by pay-audience.test.mjs
├── roster-roles.js        ← a member's GRADE ON A DAY, from `role` and `roleHistory`. Pure, no imports. See also roster-data.test.mjs.
├── firebase-client.js      ← shared: Firebase init, `db` and the Firestore helpers. See also AUTH_AND_SESSIONS.md, firebase-client.test.mjs, calendar-viewer-parity.test.mjs.
├── auth-identity.js        ← pure account-identity helpers (`normaliseSurname`, the account email, password validation); surname-parity.test.mjs holds the functions copy to this file. See also auth-identity.test.mjs.
├── storage-utils.js        ← pure Storage helpers, including the download-URL allowlist (a security control); re-exported by firebase-client.js. See also storage-utils.test.mjs, calendar-doc-viewer.test.mjs.
├── document-url.js         ← asks `getDocumentUrl` for a SHORT-LIVED document URL; null means "use the stored URL". Never throws. See also document-url.test.mjs.
├── function-url.js         ← the ONE address of the Cloud Functions, `functionUrl(name)`; every name passed is checked against the deployed list (functions-surface.test.mjs). Pure
├── client-errors.js        ← the pure RULES of the client error log. **A filter too broad silently swallows real errors.**. One row a fault (`groupClientErrors`) and the words a record's context and device are read in. See also error-reporter.test.mjs, client-errors-group.test.mjs.
├── claim-retry.js          ← what a `permission-denied` means: one retry after a token refresh, or a refusal; what any failed write SAYS (`writeFailureLine`); re-exports write-gate.js and own-writes.js. Tested by claim-retry.test.mjs
├── write-gate.js           ← a write of unknown outcome stops the next; background writes
├── warm-connections.js ← open the connections a sign-in is about to use, while the member is still typing.
├── own-writes.js           ← the wait for this device's own queued writes
├── page-session.js         ← how a signed-in page LEAVES a session and what it does when the session leaves it, including the late-identity reload guard (`lateReloadAllowed`). Its header. Tested by page-session.test.mjs and page-contract-parity.test.mjs
├── unsaved-work.js         ← what leaving a page would LOSE: each card reports its own (`reportWork`); the page asks `workAtRisk`
├── page-start.js           ← the ONE start-up every card-opening page goes through (`startPage`, the Template Method): the Back guard, the decision at load AND after an in-place sign-in, the refusal, the session step. Its header. Tested by page-start.test.mjs and page-contract-parity.test.mjs
├── unsaved-draft.js        ← unsaved work kept for a page that goes without asking; offered on the next load, never applied silently. Its header. Tested in page-session.test.mjs
├── ls.js                   ← iOS-safe localStorage wrappers, including the two that refuse to leave a half state. See also ls-persist.test.mjs.
├── storage-keys.js         ← the single source for the CROSS-FILE storage keys. Pinned by storage-key-parity.test.mjs
├── status-text.js ← the leading glyph on a transient status message, and when a new live region speaks. Tested by status-text.test.mjs; kept by status-glyph-parity.test.mjs
├── upload-commit.js ← what an AMBIGUOUS Firestore commit means after a document upload — resolved by READING. Pure; tested by upload-commit.test.mjs
├── documents-client.js ← the date-keyed document collections and their upload sequence. **A live document must never point at a file that is not there.** Tested by documents-client.test.mjs. See also rules/pwa.md.
├── own-password.js ← re-authenticating with, and changing, the member's OWN password, and both surfaces' save sequence. Its header. Tested by firebase-client.test.mjs, password-force.test.mjs
├── account-calls.js ← the browser's side of three account endpoints; re-exported by firebase-client.js. Tested by firebase-client.test.mjs
├── analytics-client.js ← the Firestore I/O of the error log and the usage and speed counters; the decisions are elsewhere. Tested by analytics-client.test.mjs
├── doc-retention.js ← the six-month sweep behind Circular and Newsletter uploads — the browser's only destructive operation on shared data. Tested by doc-retention.test.mjs
├── index.css / admin.css / paycalc.css / operations.css / settings.css ← page-specific CSS
├── index-layouts.css / index-team.css / index-print.css / index-panels.css / index-viewers.css / index-loading.css ← the rest of index.css, linked after it in this order; index-loading.css ends with the Calendar's Satin rules (and the Links Selector's month), its only design since 2.11
├── admin-bulk.css / admin-grid.css / admin-saved.css / admin-leave.css / admin-layouts.css / admin-staged.css ← the rest of admin.css, linked after it in this order
├── operations-roster.css / operations-review.css / operations-accounts.css / operations-leave.css / operations-reports.css ← the rest of operations.css, linked after it in this order
├── paycalc-result.css / paycalc-hours.css / paycalc-layouts.css / paycalc-panels.css / paycalc-fields.css ← the rest of paycalc.css, linked after it in this order
├── trains.html             ← Trains: what changes at Marylebone with the December 2026 timetable, for signed-in members. Reads no network — the timetables are a generated module
├── trains.css              ← CSS for trains.html; the grid's scroll box must stay `position: relative`
├── trains-app.js           ← coordinator for trains.html: the gate, session wiring and page state; body is `init()`, run by trains-boot.js
├── trains-cards.js         ← writes each card of trains.html from the page state; decides nothing. Proven by e2e/trains.spec.js and trains-cards.test.mjs
├── trains-boot.js          ← 2-line bootstrap for trains.html (CSP blocks inline module scripts)
├── trains-change.js        ← PURE: which December train is "the same train", the time lookup and the page's words by date. Its header. Tested by trains-change.test.mjs
├── trains-render.js        ← the Trains page's HTML as strings. Pure; escapes every name. Tested by trains-stations.test.mjs
├── trains-render-journey.js ← Find a train's answer as HTML strings. Pure; escapes every name. Tested by trains-journey.test.mjs
├── trains-routes.js ← which ROUTE a train runs and which routes call at a station, so each Chiltern route can be drawn in its own colour (trains.css --route-*). Pure
├── trains-grid-mirror.js   ← the Trains grid's column heads kept in view (a fixed, aria-hidden mirror). Proven by e2e/trains.spec.js and trains-grid-mirror.test.mjs
├── trains-status.js       ← what a screen reader is told on trains.html: one short line per press. Proven by e2e/trains.spec.js
├── overflow-hint.js        ← a "swipe the table" line shown only while its table really scrolls sideways
├── trains-data.js          ← GENERATED by docs/timetable-dec26/tooling/build.py: both timetables and the issue's dates. **PUBLIC** — only what Chiltern prints for passengers
├── trains-stations.js      ← PURE: the timetable seen from a station. Tested by trains-stations.test.mjs
├── trains-station-search.js ← PURE: a station found from what is typed ("wyc", "bham", the code), and a town's stations ("bicester"); shared by the station box and Find a train. Tested by trains-stations.test.mjs
├── trains-weekdays.js      ← PURE: which weekdays a figure is true of. Tested by trains-stations.test.mjs
├── trains-verdict.js       ← PURE: a station's change in words. Tested by trains-stations.test.mjs
├── trains-headlines.js     ← PURE: the "what's changing" headlines. Tested by trains-stations.test.mjs
├── trains-journey.js       ← PURE: the trains that answer a Find a train question, on one date — first, last, by, after, and the railway day. Tested by trains-journey.test.mjs
├── trains-question.js      ← PURE: the line typed into Find a train, read — station, direction, time and what it means; asks when unclear. Tested by trains-questions.test.mjs and trains-questions-generated.test.mjs
├── trains-tips.js          ← CARD_TIPS for trains.html's `?` panels, with the page's caveats and sources
├── trains-next.js          ← PURE: "Next out" — the next trains to leave Marylebone from the clock, by the page's own rules (railway day, the timetable a date runs on, Christmas, the books' end). Tested by trains-next.test.mjs
├── trains-service-day.js   ← PURE: what a timetabled departure IS, decided once for every Trains card: a holiday, the date it leaves on, whether its time is only a reference
├── trains-next-card.js     ← draws Next out, the first card on trains.html: timetabled times, live running handed to Realtime Trains. Proven by e2e/trains.spec.js and trains-next-card.test.mjs
├── newlink.html            ← the new link page: the new CEA link (from January 2027) leading, the other two shortlisted beside it as the record, and the pack. Signed-in only
├── newlink.css             ← CSS for newlink.html
├── newlink-app.js          ← coordinator for newlink.html: the gate (`requirePage('newlink')`), session wiring and the two choices; decides nothing
├── newlink-boot.js         ← 2-line bootstrap for newlink.html (CSP blocks inline module scripts)
├── newlink-config.js       ← the new link page's SETTINGS, one decision a line, including `PACK_BASE` — the pack PDFs are served from newlink-pack/ on Firebase's second address (myb-roster.firebaseapp.com)
├── newlink-data.js         ← the figures and pack list the new link page shows: frozen at the vote (8 Dec 2026), generated by docs/links-26/tooling/newlink-data.mjs; pinned by digest in newlink-data.test.mjs
├── newlink-render.js       ← the new link page's HTML as strings, ordering the proposals A to Z itself. Pure; escapes everything
├── newlink-tips.js         ← CARD_TIPS for newlink.html's `?` panels. Pure data. See also tips-content.test.mjs
├── newlink-pack/           ← the eight pack PDFs the new link page opens: byte-for-byte copies of docs/links-26/'s, which Firebase does not serve; newlink-config.test.mjs holds them equal (20 Dec 2026)
├── links-selector.html     ← the Links Selector: the new link and a start line, drawn month by month as the Calendar draws a month, with its swipe. Open to New CEA Link's audience (`PAGE_POLICIES.selector`, auth-policy.js). Loads index.css (`alsoCss`)
├── links-selector.css      ← the page's own sheet on top of the Calendar's: the views' layout, its Satin dress on screen and paper, and its High Contrast marks
├── links-selector-app.js   ← coordinator for links-selector.html: the gate (`requirePage('selector')`), the week picker, the views, months, swipe and day panel; decides nothing
├── links-selector-boot.js  ← 2-line bootstrap for links-selector.html (CSP blocks inline module scripts)
├── links-selector-core.js  ← the Links Selector's RULES: which line a date falls on, blank before `STARTS`, Christmas, what the address and device keep. Pure; links-selector-core.test.mjs
├── links-selector-render.js ← one month of the new link from the Calendar's own cell builders (calendar-renderer.js); why not `buildCalendarContainer` is its header
├── links-selector-tips.js  ← CARD_TIPS for the Links Selector's one `?` panel — what it is and how to read it — which is also its first-visit orientation
├── pdf-viewer.js           ← the in-app PDF viewer (`#pdfViewer`, newlink.html), drawing with PDF.js; why it exists is pdf-viewer-core.js's header. See also newlink.spec.js.
├── pdf-viewer-core.js      ← the PDF viewer's pure rules, including never offering to open a file inside an installed app's scope, and what a phone too old for PDF.js is told
├── link-designer.html              ← the link design workspace (visible to `CONFIG.LINKS_DESIGNERS` only)
├── link-designer.css               ← CSS for link-designer.html, part 1 of 5: the frame, the summary bar, coverage
├── link-designer-grid.css / link-designer-tools.css / link-designer-panels.css / link-designer-satin.css ← the rest of link-designer.css, linked after it in this order (split 19 Dec 2026)
├── link-designer-app.js            ← coordinator for link-designer.html: the working copy and `dirty`, the save conversation and the wiring; no Firestore I/O of its own. Body is `init()`, run by link-designer-boot.js. See also coordinator-ratchet.test.mjs.
├── link-designer-boot.js           ← bootstrap for link-designer.html: paused, the card alone; live, the workspace by dynamic import
├── link-designer-design-library.js ← the design library's panels: import and the Recently deleted bin. Its header. See also link-designer-design-library.test.mjs.
├── link-designer-design-store.js ← the design collection's persistence lifecycle and concurrency protocol; the six rules it makes unwritable: its header. Tested by link-designer-design-store.test.mjs
├── link-designer-queued-saves.js ← the Link Designer saves only this browser's queue holds until the server answers. Pure; the seven rules are its header
├── link-designer-concurrency.js    ← the PURE co-editing rules for the Link Designer. Tested by link-designer-concurrency.test.mjs. See also link-designer-design-store.test.mjs.
├── link-designer-fatigue.js ← the ORR fatigue factors assessed against a design. **It reports factors PRESENT and never passes or fails a design.** Tested by link-designer-fatigue.test.mjs
├── link-designer-limits.js ← the HARD limits a design meets or does not — kept apart from link-designer-fatigue.js on purpose (its header). Tested by link-designer-limits.test.mjs
├── link-designer-adjacency.js ← the ORDER the lines sit in, and its scoring. Its header. Tested by link-designer-adjacency.test.mjs
├── link-designer-demand.js ← the service a design has to cover (trains per hour at Marylebone); never scores a design. Tested by link-designer-demand.test.mjs. See also link-designer.spec.js.
├── link-designer-window.js ← the OPERATING WINDOW of a design, stored per design. Tested by link-designer-window.test.mjs. See also link-designer.spec.js.
├── link-designer-window-editor.js ← the staffed-window editor on the Coverage card; an edit goes back to the coordinator, which marks it dirty. Tested by link-designer-window-editor.test.mjs and e2e/link-designer.spec.js
├── link-designer-working-state.js ← the Link Designer's working copy, `dirty`, ids, baseline and `activation`, and every transition of them. Pure; the orderings its callers depend on are its header
├── link-designer-deletion.js ← the PURE rules behind "Recently deleted". **The bin is PERMANENT** (owner decision; its header). Tested by link-designer-deletion.test.mjs. See also doc-parity.test.mjs.
├── link-designer-generator-targets.js ← the generator's target table on screen, its memory and provenance. Rule 4 in its header. Tested by link-designer-generator-targets.test.mjs. See also link-designer.spec.js.
├── link-designer-design.js ← pure link-design maths, including `ROTATING_LINES` — the ONE declaration of the rotation length, and `restBetween`, the one reading of a turnaround. Imports nothing. **Read its header before touching the hours maths.** Tested by link-designer-design.test.mjs
├── link-designer-generate.js ← the link GENERATOR: `generateLink`, its two constructions, the contract gate and the minimum-rest repair; imports its constants from link-designer-design.js. **Read its header before touching the generator.** Tested by link-designer-design.test.mjs and link-designer-contract.test.mjs
├── link-designer-design-doc.js ← the SHAPE of a link design in memory and in Firestore, and every conversion between them. Its header. Tested by link-designer-design-doc.test.mjs
├── link-designer-design-load.js ← PURE: what a read of the design collection means, for the page load and the list refresh. Tested by link-designer-design-load.test.mjs
├── link-designer-design-naming.js ← what a design or staffing setup may be CALLED; a name clash is refused, never renamed silently. Tested by link-designer-design-naming.test.mjs
├── link-designer-proposals.js ← the SHORTLISTED designs, built in as read-only proposals, copied cell for cell from docs/links-26/30-days-off/ (and its balanced/ subfolder). Tested by link-designer-proposals.test.mjs
├── link-designer-shortlist.js ← "Keep only the shortlist": the admin's one-off bin of every older design. Pure; tested by link-designer-shortlist.test.mjs and e2e/link-designer-shortlist.spec.js
├── link-designer-design-header.js ← the design MASTHEAD on link-designer.html. Its header. Tested by link-designer-design-header.test.mjs
├── link-designer-seed.js ← the generator's ROSTER SEED: it MEASURES, `link-designer-default-targets.js` DESIGNS. Tested by link-designer-seed.test.mjs
├── link-designer-save-row.js ← paints the save row's line (its ONE writer), the empty state's line and "Last saved by". See also link-designer.spec.js.
├── link-designer-target-sets.js ← SAVED SETS of generator targets; a corrupt document is refused whole. Tested by link-designer-target-sets.test.mjs and firestore.rules.test.mjs. See also link-designer.spec.js.
├── link-designer-target-sets-store.js ← the Firestore half of the saved staffing sets. **A read that FAILS is not an empty collection.** Tested by link-designer-target-sets-store.test.mjs
├── link-designer-target-hours.js ← whether a generator target table pays the contract. Tested by link-designer-target-hours.test.mjs
├── link-designer-default-targets.js ← the table the generator STARTS from, against the December 2026 service. Its header. Tested by link-designer-default-targets.test.mjs
├── link-designer-import.js ← turning somebody else's roster proposal into a design — a TRUST BOUNDARY: a design or a refusal, never a half-design. Tested by link-designer-import.test.mjs
├── link-designer-analysis.js ← link-designer.html's read-only analysis panels. Tested by link-designer-analysis.test.mjs
├── link-designer-compare-analysis.js ← compare mode's analysis for two designs. Pure; rendered by link-designer-compare.js. See also link-designer-compare.test.mjs.
├── link-designer-compare.js        ← link-designer.html compare mode; single source of truth for the compare state. Tested by link-designer-compare.test.mjs
├── link-designer-grid-input.js ← how the design grid is operated (keyboard, mouse strokes); what a cell means is link-designer-grid.js's. Tested by link-designer-grid-input.test.mjs and e2e/link-designer.spec.js
├── link-designer-print.js ← preparing the Link Designer for paper and putting it back (iOS sends no `afterprint`). Tested by link-designer-print.test.mjs
├── link-designer-paused.js ← the page while `CONFIG.LINK_DESIGNER_ENABLED` is off: its whole start-up (`startPaused`), the `PAUSED` refusal and the one card (`renderPaused`). Tested by link-designer-paused.test.mjs and paused-link-designer.spec.js.
├── link-designer-print-masthead.js ← the printed sheet's masthead — which version, the window, when printed; unsaved edits SAID on paper (`printMastheadHtml`). Pure. Tested by link-designer-print-masthead.test.mjs.
├── link-designer-analyse.js ← ONE reading of a Link Designer design for every panel that reports on it. Pure; tested by link-designer-analyse.test.mjs
├── link-designer-action-words.js ← what the design actions SAY: the save conversation's three questions, the queued and refused save lines, and the lines a create, copy, delete and the old-length bin leave. Pure. Tested by link-designer-action-words.test.mjs.
├── link-designer-grid-cells.js ← what one cell of a Link Designer grid SAYS, and the cell markup. Pure; tested by link-designer-grid-cells.test.mjs
├── link-designer-grid.js ← the design grid on screen: drawing it or its empty state, what a cell press MEANS, the totals and the Cover footer. Tested by link-designer-grid.test.mjs and e2e/link-designer.spec.js
├── link-designer-brush-bar.js ← the paint bar and the armed brush: its chips are the design's own times. Tested by link-designer-brush-bar.test.mjs and e2e/link-designer.spec.js
├── link-designer-today.js ← what the Link Designer reads from today's roster. Pure; tested by link-designer-today.test.mjs
├── link-designer-build-press.js ← what the "Build the link" press says and remembers. Pure; tested by link-designer-build-press.test.mjs
├── link-designer-build-button.js ← the "Build the link" press end to end: generate, reorder, hand the design to the coordinator, hold the button still. Tested by link-designer-build-button.test.mjs and e2e/link-designer.spec.js
├── link-designer-tips.js ← CARD_TIPS for link-designer.html's `?` panels; its "The default table" section has to change with `link-designer-default-targets.js`'s header
├── link-designer-orientation.js ← About for this page, the header logo's leave, and the orientation panel that never expires (`initLinksAbout`, `initLinksWelcome`). See also link-designer.spec.js.
├── shared.css              ← CSS shared by every app page — NOT the guides
├── shared-base.css / shared-overlays.css / shared-header.css / shared-nav.css / shared-login.css / shared-cards.css ← the rest of shared.css, linked after it in this order; shared-cards.css ends with Satin's shared layer (the pop-ups, the menu, the sign-in screens, the card recipe, the paper's masthead)
├── guide-shell.css         ← shared chrome for every guide page, including the Inter @font-face and `--font-sans`; its end is the guides' Satin, their only design
├── guide-doc.css           ← shared styles for the two document-style guides (staff-guide.html, paycalc-guide.html)
├── staff-guide.css / paycalc-guide.css / fip-guide.css ← page-specific guide CSS
├── purify.es.mjs           ← self-hosted DOMPurify v3.5.1. Upgrade: `npm pack dompurify@<ver>`, extract purify.es.mjs
├── pdfjs/                  ← PDF.js 6.5.438, the legacy build, vendored for pdf-viewer.js in a folder named for its version; an upgrade is a NEW folder. dependency-pin-parity.test.mjs has the steps
├── service-worker.js       ← the single service worker for all pages; the cache name includes `APP_VERSION`. See also coordinator-ratchet.test.mjs.
├── manifest.json           ← PWA manifest for all pages
├── links.html · overtime.html ← LEGACY URLs as redirect stubs (→ link-designer.html, → the Calendar). guide.html and fip.html are 301s alone (`RETIRED_REDIRECTS`)
├── moved.html · mirror-moved.css ← the page the Pages mirror shows instead of the app (NOTICE_PAGES); filled by mirror-gate.js
├── legacy-redirect.js      ← the one script those stubs carry, keeping the #fragment and ?query. See also page-contract-parity.test.mjs, guides.spec.js.
├── staff-guide.html / paycalc-guide.html / railcard-guide.html / fip-guide.html / rangers-guide.html ← printable guides (via nav panel)
├── rangers-guide.css ← the Rangers & Rovers guide's stylesheet. **Neither validity attribute may be inferred from the other.** `.claude/rules/guide-pages.md`; evidence: GUIDE_SOURCES.md
├── railcard-guide.css      ← the Railcard guide's stylesheet. **The Network area ends at Banbury — do not "correct" it.** `.claude/rules/guide-pages.md`
├── guide-chips.js          ← the "Jump to section" chip bar on all five guides (classic script). See also page-contract-parity.test.mjs.
├── fip-guide.js                  ← JS for fip-guide.html: the country finder and print preparation (iOS fires no `beforeprint` for AirPrint)
├── guide-print.js          ← the shared ⤓ PDF button on every guide page, through print-guard.js
├── guide-back.js           ← the guides' back-arrow retarget; `from` must be one of the app's own pages
├── icon-v2-*.png           ← the app icon, 6 sizes (120–512) · icon-v2-badge.png (monochrome badge, 96px); the old icon-*.png stay served, never redrawn
├── images/notices/         ← photos shown in a one-time notice, served from the app's own origin (the CSP's img-src) and precached (`IMAGE_ASSETS`, service-worker.js), so a notice opened first offline still shows it · `CREDITS.md` names each one's source, author and licence. A changed photo takes a NEW file name
├── fonts/
│   ├── inter-latin.woff2   ← self-hosted Inter variable font (latin, wght 100–900)
│   └── noto-emoji/          ← Noto Color Emoji in ten subsets + OFL.txt, used only on Windows (windows-emoji.js)
├── CLAUDE.md · docs/OPERATIONS_REFERENCE.md · docs/KNOWN_LIMITATIONS.md · docs/ROADMAP.md ← the four VERSION-STAMPED docs (re-stamped every 0.10 milestone; enforced by `sw-asset-check.test.mjs`)
├── README.md ← the FRONT DOOR: which commands need nothing installed and which lanes need an install. States no counts; checked by doc-parity.test.mjs
├── docs/ ← every document except README.md, CLAUDE.md, design/satin/'s and images/notices/CREDITS.md. `docs/**` is excluded from Firebase Hosting; the Pages mirror still serves it. `ARCHITECTURE.md` is the index; start there
│   ├── links-26/ ← the new CEA link, **26 lines**, from January 2027: `RULES.md`, `30-days-off/` (the shortlist's designs), `proposals/`, `presentations/` and `tooling/`; README.md is the current state, HISTORY.md the record. The New link page opens COPIES of its eight pack PDFs, in newlink-pack/ (`PACK_BASE`, newlink-config.js)
│   ├── links-bilingual/ ← a shorter bilingual link: the 6-line options sheet (PDF), `RULES.md`, and `tooling/` (`options.json` the rosters; `check.mjs` checks them, `search.mjs` finds them, `sheet.mjs` builds the PDF). A discussion draft; served publicly by the Pages mirror, so it never names a colleague
│   ├── timetable-dec26/ ← `tooling/` builds `trains-data.js` (the Trains page) from Chiltern's public December 2026 timetable PDFs, which are never committed; its README has the inputs and the method
│   ├── archive/ ← never the authority: only files a live reader still needs (Overtime's and the paused Link Designer's references, LATENCY's readings, the coordinator-ratchet history, the legacy design). Not kept current, stamped or capped; finished stories are deleted (git keeps them); its README names each file's reader
│   ├── DECISIONS.md ← what has already been DECIDED, and why, so it is not re-argued. A closed decision whose trigger fires MOVES back to ROADMAP.md
│   ├── ARCHITECTURE.md ← the INDEX: which document is authoritative for each subject, the `EXC-*` table of current production exceptions, and the four status words
│   ├── MAINTENANCE_CALENDAR.md ← work with a DEADLINE whether or not anyone plans it, each with a warning point
│   ├── OWNER_GUIDE.md          ← the owner's plain-English guide to running the app: after a release, when something is wrong, the weekly, monthly and dated jobs, and where each answer lives
│   ├── LATENCY.md ← sign-in and Calendar START latency: what shipped, what was measured, and the decision rule — CLOSED
│   ├── VALIDATION_REGISTER.md ← what the app ALREADY ASSERTS on evidence nobody has checked, each row with a stable `VAL-*` id
│   ├── DATA_MODEL.md ← the FIRESTORE COLLECTIONS and what every field means; `firestore.rules` is the authority on access
│   ├── AL_WORKBOOK.md ← the roster clerks' annual-leave quota spreadsheet — a WORK IN PROGRESS. **Read §0 first**: `AL over depot quota` days are real leave, invisible in the calendar grid
│   ├── CALENDAR_DATA.md ← the Calendar's feature CONTRACT: what may be shown and when, each invariant routed to its module header
│   ├── AUTH_AND_SESSIONS.md ← the authentication feature CONTRACT: session, identity and claim, the invariants across them, the architecture (two pure layers and a store), and the shipped design decisions ("Why it is this way"); what is still to do lives in SECURITY_RELEASE_PLAN.md
│   ├── SECURITY_RELEASE_PLAN.md ← the security tracks' status: **the CANONICAL TRACK STATUS table** (update a stage there and nowhere else; `auth-plan-parity.test.mjs`), and the design and order of the security work NOT yet built (C6, F, C2, C5 and its **OPEN owner decision**, App Check, the rest of Track E)
│   ├── RECOVERY_RUNBOOK.md      ← the "break glass" backup, rollback and disaster-recovery runbook, and the deploy identity (Workload Identity Federation)
│   ├── LINK_DESIGNER_REFERENCE.md ← a stub while the Link Designer is paused: what is off and how to bring it and its full reference (in archive/) back. The invariants are `.claude/rules/link-designer.md`
│   ├── PAYCALC_REFERENCE.md ← the Pay Calculator in full: the pay FIGURES (their one home), the payroll mechanics, state and layout. The invariants are `.claude/rules/paycalc.md`
│   ├── PAYCALC_BACKPAY.md ← how a pay award reaches the Pay Calculator: the back-pay card, the mid-year rate step, the back-pay assembly. The figures stay in PAYCALC_REFERENCE.md
│   ├── BRASS_PLAN.md ← modelling BRASS (the RPS pension top-up) in the pay calculator; nothing ships until its owner questions are answered
│   ├── SATIN_ONLY_PLAN.md ← moving every page to Satin only: Part 2 (done, 2.0–2.11), the settling window, Part 3 (removing the machinery)
│   ├── OTHER_DAYS.md            ← the "Other" day family: the numbered design decisions cited from code, and the Phase B checklist
│   ├── GUIDE_SOURCES.md         ← the source register for the operational guides; enforced by guide-sources.test.mjs
│   ├── A11Y_BASELINE.md         ← the accessibility gate's record (e2e/axe.spec.js): fixes, waivers and known items
│   ├── ANDROID_RELEASE_CHECKLIST.md ← the Android release pass no test here can run, on a real phone
│   └── IPHONE_RELEASE_CHECKLIST.md ← the iPhone release pass no test here can run, on real devices
├── design/
│   └── satin/ ← THE NEW DESIGN's guide, `SATIN_DESIGN_LANGUAGE.md`, and its README. Its sources, one folder per served sheet, and `join-satin.py` that joined them, went page by page in Part 2 of SATIN_ONLY_PLAN.md (the last, `index/`, at 2.11). Not served by Hosting (`design/**`)
├── experiments/
│   ├── firestore-offline-proof/ ← the proof AUTH_AND_SESSIONS.md → "The local cache does not ask the rules" asked for: the local Firestore cache serves reads the rules would deny. Not a CI gate
│   ├── auth-firestore-split-proof/ ← does taking Firestore off the auth path speed a saved sign-in? **No** — the wall is network. Not a CI gate
│   ├── roster-pdf-geometry/ ← does the roster PDF already contain the grid the AI reconstructs? **Yes**. Not a CI gate; needs `pdfjs-dist` pinned to v4
│   └── viewer-persistence-proof/ ← did the retired PIN's Calendar viewer die with the browser session? It did not; proven in real Chromium. Historical since the PIN's cleanup release; not a CI gate
├── test-fixtures/
│   ├── e2e-firebase-stub.js ← the Firebase SDK as the BROWSER suites see it: e2e/fixtures.js serves it for every gstatic URL, steered by `window.__E2E`. Runs in the page; linted and type-checked
│   ├── memory-storage.mjs ← a real `Storage` in memory, so a unit test runs the REAL ls.js over it (seeded, inspected, refusing by key) instead of mocking ls.js
│   ├── firebase-sdk/ ← a RECORDING fake of the three Firebase SDK modules and the resolve hook that answers the CDN URLs with them; `state.mjs` records every write
│   ├── link-designer-designs/ ← real Link Designer grids kept UNCHANGED as fixtures for the compare tests, because the asserted figures are theirs
│   ├── xlsx-write.mjs ← a real .xlsx built at test time for the leave file's session script. Invented people only
│   ├── vendor/ ← test-only libraries kept in the tree, unchanged and licensed in their headers, so `npm test` needs nothing installed: linkedom (test/fake-dom.mjs). Never served to staff, never linted
│   ├── roster-pdf.mjs ← a real roster PDF built by hand, shared by roster-geometry.test.mjs and index-endpoints.test.mjs (its header says why one)
│   └── payslip-actuals.example.js ← the SHAPE of the pay-maths regression fixture, invented figures, never imported (a fallback would turn a skip into a green run)
├── .github/ ← `workflows/` (each says what it gates in its header), `actions/` and the PR template
├── .claude/ ← session tooling, never served: `rules/`, `skills/`, `hooks/` and `settings.json`
├── githooks/
│   └── pre-commit          ← the enforced pre-commit hook — see CLAUDE.md → "Same-commit rule"
├── robots.txt              ← staff-only and deliberately ALLOWS crawling (the control is `noindex`). **Do not change it to Disallow** — its comments say why
├── .nojekyll               ← empty marker that makes a branch-built GitHub Pages site skip Jekyll; see CLAUDE.md → Workflows
├── test/                   ← the Node unit suites (`npm test` and its lanes; `README.md` → "The test lanes"). Run from the repo root: `node [flags] scripts/run-tests.mjs test/<file>`. Each file addresses the repo through `REPO_ROOT_URL`, never its own folder. A file's LANE is its own `// @lane` line (scripts/test-lanes.mjs) — never restated in a row here
│   ├── lib/source-scan.mjs ← the shared loop of the "never in the source" parity tests: read every served module, apply the test's own stripper and patterns, check its exemptions are still used. A helper, not a suite
│   ├── lib/roster-rows.mjs ← the roster rows the Pay Calculator's tests sign in as, chosen by shape (a grade, a change of grade), never by name. Shared with e2e/paycalc-helpers.js
│   ├── e2e-firebase-stub.test.mjs ← the browser suites' Firebase stub answers as the SDK does where the app branches (an empty collection is `empty`)
│   ├── nav-gates.test.mjs      ← the pills drawn against the pages `requirePage` admits, for every roster name and nobody
│   ├── notice-archive.test.mjs ← the archive's rules and what the App Notices panel reads back
│   ├── card-collapse.test.mjs  ← the deep link's behaviour and overlay.js's re-exports
│   ├── admin-day-pills.test.mjs ← each day's pills and chips over a fake row, and the grid's call
│   ├── admin-own-write.test.mjs ← the rule, the words and the sync over a fake grid
│   ├── admin-bulk-apply.test.mjs ← each reason, read off `SUNDAY_FORBIDDEN_TYPES` and `PILL_TYPES`
│   ├── admin-bulk-bar.test.mjs ← the bar over a fake grid: arming a type, the count and Apply's reason, a press staging only what it may
│   ├── overflow-hint.test.mjs  ← the overflow rule, the re-measure after a resize, and the no-ResizeObserver path
│   ├── link-designer-design-doc.test.mjs ← the design-shape invariants, across every producer
│   ├── link-designer-design-load.test.mjs ← the two design readers in sequence, the legacy grid read past, and which design opens
│   ├── link-designer-compare-analysis.test.mjs ← compare analysis on two real proposal sheets
│   ├── link-designer-grid-input.test.mjs ← the grid's keyboard rule and a mouse stroke's bookkeeping
│   ├── link-designer-grid.test.mjs / link-designer-brush-bar.test.mjs / link-designer-build-button.test.mjs / link-designer-window-editor.test.mjs / link-designer-grid-wiring.test.mjs ← the grid's shift list, totals and footer; the paint bar's times and its Custom… arming; the Build press's box reading; the window editor through its listeners; the grid's sheet and the Build press when the design is replaced under them
│   ├── operations-accounts.test.mjs ← Account status as the card runs it — an answer kept for a row the filter hid, what is out drawn as out — and the reset-request queue
│   ├── unsaved-work.test.mjs ← the page's registry of work leaving would lose: asked fresh, replaced by name, a throw counts
│   ├── operations-attention.test.mjs ← the strip's pure decision, against claiming too little or too much
│   ├── operations-doc-links.test.mjs ← what Document links says and sends
│   ├── operations-reset.test.mjs ← every sentence Account status's Reset says, held to what the answer reports
│   ├── operations-status-chips.test.mjs ← Operations' folded rows: a date only this load heard, the Huddle green for today, the accounts' words
│   ├── guide-search.test.mjs ← the pure search rules: laundered doubt, an unfindable answer, a doubled one
│   ├── guide-index-parity.test.mjs ← the generated index is TRUE of the guide pages, and its wiring
│   ├── override-utils.test.mjs            ← tests for override-utils.js
│   ├── print-guard.test.mjs               ← print-guard.js on every home-screen launch on an iPhone or iPad
│   ├── print-notice.test.mjs              ← print-notice.js
│   ├── clock-input.test.mjs               ← the clock-box guard and shaper
│   ├── roster-data.test.mjs    ← tests for roster-data.js
│   ├── paycalc.test.mjs        ← tests for paycalc-calc.js
│   ├── paycalc-payslips-2627.test.mjs ← the calculator against real 2026/27 payslips (gitignored payslip-actuals-2627.local.js; absent → skip)
│   ├── paycalc-roster-suggestions.test.mjs ← (--experimental-test-module-mocks)
│   ├── roster-parse-helpers.test.mjs / link-designer-design.test.mjs / admin-rangepicker.test.mjs / client-errors.test.mjs / usage-stats.test.mjs / usage-staff-pages.test.mjs / perf-stats.test.mjs
│   ├── functions-surface.test.mjs ← pins functions/index.js's exports (the DEPLOY surface — a dropped re-export deletes a function)
│   ├── fetch-timeout.test.mjs ← the Cloud Function call bound, including somebody else's abort
│   ├── error-reporter.test.mjs ← the Error Log noise filters, each pinned from both sides
│   ├── error-reporter-wiring.test.mjs ← the reporter's WIRING through the real `initErrorReporter`
│   ├── ls-persist.test.mjs ← the durable-storage request and its gate
│   ├── storage-utils.test.mjs ← the pure Storage helpers, including the URL allowlist
│   ├── document-url.test.mjs  ← what a server answer means for a member opening a document
│   ├── auth-identity.test.mjs ← the account email derivation
│   ├── notif.test.mjs         ← notif.js (--experimental-test-module-mocks)
│   ├── notif-card-core.test.mjs ← the Notifications card's words for every device
│   ├── notif-card.test.mjs    ← the Notifications card's wiring through the real `initNotificationsCard`
│   ├── surname-parity.test.mjs ← the account identifier derivation stays in sync across the ESM/CommonJS boundary
│   ├── payday-cutoff-parity.test.mjs ← the server's cut-off rule reads the GENERATED cycle and agrees with roster-data.js's paydays
│   ├── import-graph.test.mjs   ← circular imports across all root ES modules
│   ├── slow-save.test.mjs ← the slow-save watcher; the wording never says saved
│   ├── typed-since.test.mjs ← a correction typed while a write was out is kept; retyping the same value is not news
│   ├── fake-dom.mjs ← THE stand-in for the browser's DOM in unit tests: a real parser and selector engine (linkedom, vendored in test-fixtures/vendor/), drawn from the page's own markup where it can be
│   ├── fake-dom-ratchet.test.mjs ← the hand-built selector fakes left in the unit suites, capped; the cap only falls
│   ├── admin-day-change.test.mjs ← a staged day's before → after, and the change that leaves a day as it was
│   ├── admin-save-receipt.test.mjs ← a receipt that leaves something out or lists days out of order
│   ├── christmas-leave.test.mjs ← the Christmas rules against the real roster, and that only al-entitlement.js may call `getALEntitlement`
│   ├── al-leave-file.test.mjs ← a leave file refused for each way it can be wrong, and the seal. Invented people only
│   ├── al-leave-compare.test.mjs ← the sheet beside the app over invented people on real patterns
│   ├── leave-file-script.test.mjs ← the leave-file session script on a workbook built at test time. Invented people only
│   ├── leave-file-privacy.test.mjs ← A LEAVE FILE NEVER ENTERS THE TREE, by any route or name
│   ├── al-allowance-figures.test.mjs ← a stored allowance through getALEntitlement, entitlementFor, the notes and the reader, offline included
│   ├── al-leave-plan.test.mjs ← what an Annual Leave sheet Save writes, over invented people and the real comparison
│   ├── al-leave-save.test.mjs ← the Save, its log and its Undo on a transaction-faithful fake Firestore
│   ├── al-leave-words.test.mjs ← every sentence the Annual Leave sheet card says, and that every code and state has words of its own
│   ├── al-entitlement.test.mjs ← a wrong AL figure in both directions, and the two answers agreeing
│   ├── leave-year.test.mjs ← which year's allowance a day comes out of, and the switch's shipped value
│   ├── admin-leave-year.test.mjs ← the Admin leave-year panel's markup and wiring
│   ├── admin-al-year.test.mjs ← which year the Admin AL figures state
│   ├── admin-al-banner.test.mjs ← the AL banner draws alPosition's figures or nothing
│   ├── admin-booked-periods.test.mjs ← the booked-periods year selector and its precedence
│   ├── two-tap.test.mjs ← the two-tap control and a feedback line's fade, driven directly
│   ├── admin-confirm-bar.test.mjs ← the over-allowance bar: a card may hide only its own question
│   ├── admin-week-editor.test.mjs ← the week grid's three silent failures and the Save button agreeing with staged edits (--experimental-test-module-mocks)
│   ├── admin-saved-changes.test.mjs ← the Saved Changes controls, executed (--experimental-test-module-mocks)
│   ├── admin-feedback.test.mjs ← Change a Shift's feedback line and toast: a success fades, a receipt never does, an error stays
│   ├── admin-saved-changes-render.test.mjs ← the Saved Changes list's cards, count and empty states: escaped, named in words, never "no changes" when unread
│   ├── admin-period-delete.test.mjs ← a Recorded-dates delete through the real function, every dependency injected (--experimental-test-module-mocks)
│   ├── admin-range-booking.test.mjs ← the shared save path behind both booking cards
│   ├── admin-card-config.test.mjs ← what each booking card hands the shared factory
│   ├── paycalc-roster-hint.test.mjs ← "Fill from calendar" across its await: a payslip switched mid-fetch is written nothing
│   ├── paycalc-year-card.test.mjs ← the "This tax year so far" block and its bulk fill on a completed tax year
│   ├── paycalc-role-card.test.mjs ← the Pay page's refusal and sign-in wording
│   ├── paycalc-sticky-total.test.mjs ← the take-home bar's state machine against a hand-built DOM
│   ├── admin-override-store.test.mjs ← the Admin override store executed — the order its reads write the cache in (--experimental-test-module-mocks)
│   ├── admin-period-dates.test.mjs ← booked-date runs: merging across a worked day and splitting a real run
│   ├── admin-override-coverage.test.mjs ← the cache's authority answer, wrong in either direction
│   ├── touch-gate-parity.test.mjs ← **a touch-only test must run on every touch engine** (a skip is green)
│   ├── hidden-member-visibility.test.mjs ← **a leaver is off the roster everywhere it is listed**, and every copy agrees
│   ├── team-week-start.test.mjs ← which week the team grid opens on
│   ├── team-overlap.test.mjs ← "Who's on with me": midnight, the overnights either side, touching ends, the order, the words for a stretch together
│   ├── calendar-day-sheet.test.mjs ← the day sheet's lift
│   ├── sheet-drag.test.mjs ← every phone sheet: the drag, its wiring, each `.lb-sheet` whole, one breakpoint
│   ├── drawer-drag.test.mjs ← the drawer's swipe: which moves are its, and the release rule, held equal to the sheets'
│   ├── nav-panel-markup.test.mjs ← what the drawer draws, for a member and for nobody
│   ├── calendar-team-onwith.test.mjs ← the "On with" card executed: a section per role, who is listed, in what order, who never is, no past date, and its wait
│   ├── calendar-team-view.test.mjs ← Team Week View executed: start dates, the years' bounds, escaped names, Home/End
│   ├── admin-deep-link.test.mjs ← where an admin.html hash lands, and never throwing on a malformed one
│   ├── admin-shift-rules.test.mjs ← the maximum-length and minimum-rest checks at their boundaries
│   ├── admin-week-save-flow.test.mjs ← one press of Save through the real handler: the week held still through its waits (--experimental-test-module-mocks)
│   ├── operations-account-setup.test.mjs ← the provisioning audit as the card runs it: never a false all-clear
│   ├── admin-overrides.test.mjs ← Change a Shift's helpers and the two Sunday rules in `recordRangeOverrides` (--experimental-test-module-mocks)
│   ├── operations-roster-upload.test.mjs ← the parsed-value → override type mapping and the stale-claim batch retry (--experimental-test-module-mocks)
│   ├── operations-roster-upload-wiring.test.mjs ← the Weekly Roster card in a real DOM, from Read roster to what Save writes
│   ├── roster-entry-control.test.mjs ← the unreadable cell's entry control: what it draws, promises and commits
│   ├── doc-dates.test.mjs ← the ☰ menu's document dates: the Huddle's "for", another year's date, a date never heard, the Circular check
│   ├── newsletter-recency.test.mjs ← the Newsletter's six-week rule, the device's answer and the Calendar's check
│   ├── nav-panel.test.mjs      ← the drawer: guards, sign-out order, its lightboxes, Back, the document open (--experimental-test-module-mocks)
│   ├── nav-bell.test.mjs      ← the drawer's notification bell under racing answers
│   ├── nav-guide-fold.test.mjs ← the guide list following the Reference fold
│   ├── about-markup-parity.test.mjs ← every app page's About markup carries every id about-lightbox.js looks up
│   ├── header-badge-fit.test.mjs ← the sub-page header re-measured once Inter has swapped in, so the app's name is never left cut
│   ├── about-lightbox.test.mjs ← About's update line, bug report, Print and the header logo
│   ├── sw-register.test.mjs    ← the service-worker registration and update reloads
│   ├── status-text.test.mjs ← the decorative-glyph rule from both sides
│   ├── status-glyph-parity.test.mjs ← the decorative-glyph rule across the tree
│   ├── storage-key-parity.test.mjs ← a cross-file storage key has ONE spelling
│   ├── settings-status.test.mjs ← the Settings summary: never false reassurance, never a false alarm
│   ├── roster-cell-rules.test.mjs ← the guards between "the PDF said X" and "we wrote Y"
│   ├── huddle-table-grid.test.mjs ← the physical-column walk
│   ├── upload-commit.test.mjs ← the ambiguous-commit verdict
│   ├── documents-client.test.mjs ← the document upload sequence executed against fakes
│   ├── analytics-client.test.mjs ← the error log and counters executed against a fake Firestore
│   ├── doc-retention.test.mjs ← the six-month sweep with a competing writer slipped in
│   ├── sw-internals.test.mjs   ← service-worker.js's pure helpers, evaluated from the worker's own source
│   ├── sw-notification-tap.test.mjs   ← the worker's `notificationclick`, run as the real script
│   ├── sw-fetch-doc.test.mjs   ← the worker's document and JS/CSS fetch branches
│   ├── sw-lifecycle.test.mjs ← the worker's install and activate steps
│   ├── splash-watchdog.test.mjs ← the splash watchdog's recovery condition, from its real source
│   ├── satin-day-kind.test.mjs ← the day sheet's tint is the tapped cell's kind (calendar-day-sheet.js → daySheetKind)
│   ├── satin-early.test.mjs ← satin-early.js run against a fake page, held to satin-flag.js's answer on every device
│   ├── windows-emoji.test.mjs ← only Windows takes the app's emoji, the whole set is warmed for offline, and nothing of Satin's machinery is asked
│   ├── satin-badge-kinds.test.mjs ← every Satin family that dresses shift badges by kind dresses every kind shared-header.css defines
│   ├── satin-dress-cards.test.mjs ← one Satin dress module per card page: every one on disk imported, shaped as the dispatcher reads it, and its page name one list with satin-boot.js and the app modules
│   ├── warm-connections.test.mjs ← the sign-in form re-opens its connections to Google while the member types
│   ├── satin-join-fresh.test.mjs ← every served stylesheet parses as rules: no prose escaped from a comment (it held the joined Satin sheets to their sources until the join went, 2.11)
│   ├── admin-week-head.test.mjs ← Admin's week heading on its real markup: the quiet line's order and names, the bulk bar folding on a computer
│   ├── satin-admin-rules.test.mjs ← the card pages' shared Satin recipe holds no rule that styles only Admin's parts (those open admin.css since Admin's move to Satin only)
│   ├── satin-move-marks.test.mjs ← every rule in today's stylesheets that exists only because of Satin is tagged SATIN-MOVE, listed by the page whose move must delete or keep it
│   ├── session.test.mjs        ← session.js: the local session, the sign-in lifecycle and claim refresh (--experimental-test-module-mocks)
│   ├── login-overlay.test.mjs  ← the sign-in core commits the local session only after auth resolves (--experimental-test-module-mocks)
│   ├── login-overlay-card.test.mjs ← the sign-in card: modal or inline, the three-strike lock, the reset request
│   ├── password-force-overlay.test.mjs ← the forced set-password overlay: the escape, the trap, failing open
│   ├── auth-state-core.test.mjs ← the pure identity state machine
│   ├── auth-state.test.mjs     ← the auth store
│   ├── auth-policy.test.mjs    ← the page × status × role decision matrix, fail-closed on an unknown page
│   ├── select-sheet-pick.test.mjs ← WHEN a dropdown pick is applied
│   ├── select-sheet.test.mjs ← the app's own dropdown never shows a list that is not the select's
│   ├── select-sheet-parity.test.mjs ← **every `<select>` is enhanced, or native BY NAME with a reason**, and what an enhancement breaks
│   ├── native-surface-parity.test.mjs ← **the OS draws nothing the app can draw itself**
│   ├── disclosure-arrow-parity.test.mjs ← **one arrow for opening and closing**: the ▾ `.disclosure-arrow`, turned over by `aria-expanded`
│   ├── overlay.test.mjs        ← the overlay helpers
│   ├── date-picker.test.mjs    ← the date picker's pure month grid
│   ├── date-format.test.mjs    ← the date composers against literal strings
│   ├── month-vocabulary-parity.test.mjs ← no shipped module asks a formatter for a month NAME
│   ├── overlay-parity.test.mjs ← the lightbox rules across every page
│   ├── overlay-history.test.mjs ← the Android-Back overlay history stack
│   ├── calendar-state.test.mjs / calendar-member.test.mjs / calendar-overrides.test.mjs ← the Calendar's state, member and override modules, including bounded reads (--experimental-test-module-mocks)
│   ├── calendar-renderer.test.mjs   ← the Calendar's cells and grid with the roster rules real (--experimental-test-module-mocks), each day's face included
│   ├── calendar-swipe.test.mjs   ← the month swipe driven through its real pointer handlers (--experimental-test-module-mocks)
│   ├── calendar-month-head.test.mjs ← the month heading on index.html's own controls: copies in every waiting panel, the real controls in the month on screen
│   ├── calendar-initial-fetch.test.mjs ← the initial fetch, the sync chip and the two-phase load
│   ├── calendar-initial-fetch-midload.test.mjs ← back in view while the first load is out: a locked Calendar draws nothing (--experimental-test-module-mocks)
│   ├── paycalc-periods.test.mjs ← the pay periods and their helpers (--experimental-test-module-mocks)
│   ├── paycalc-hpp.test.mjs    ← the Holiday Pay Premium module (--experimental-test-module-mocks)
│   ├── paycalc-fill-year.test.mjs ← the bulk fill, by what it can destroy
│   ├── paycalc-hpp-schedule.test.mjs ← the Holiday Pay Premium payslip ↔ tax-year relation and its inverse
│   ├── paycalc-migrations.test.mjs ← the paycalc namespace and its one-shot migration (--experimental-test-module-mocks)
│   ├── paycalc-format.test.mjs ← the paycalc formatters, including the 60→next-hour guard
│   ├── paycalc-copy-parity.test.mjs ← the copy that decides where a member types a number. **The payslip prints a worked Sunday as "RDW Sun 1.5"** — Sunday Working, not Rest Day Working
│   ├── paycalc-result-headline.test.mjs ← never calling an estimate an actual
│   ├── paycalc-ytd-card.test.mjs ← the Year to Date card's note, chip and source anchor (--experimental-test-module-mocks)
│   ├── paycalc-ytd-payoff.test.mjs ← its words, and `taxStandalone`
│   ├── paycalc-check-evidence.test.mjs ← the pension proven only to the penny; empty and non-numeric prove nothing
│   ├── paycalc-ytd-in-place.test.mjs ← the per-year writer: an empty pair only, the Year to Date card's bytes, the last payslip's stamp
│   ├── paycalc-lumps-coming.test.mjs ← every gate of the "Coming up" rows
│   ├── paycalc-welcome.test.mjs ← the welcome's four lines, never a figure it does not have, and the button's receipt and focus
│   ├── paycalc-money-boxes.test.mjs ← every money box is in MONEY_BOXES, and its "needs a number" line under it
│   ├── paycalc-disclosures.test.mjs ← every disclosure's `aria-expanded` and arrow in step with its panel
│   ├── paycalc-payslip-header.test.mjs ← Prev / Next at the ends, the rate notice on today's payslip only, the print line
│   ├── pay-audience.test.mjs ← who the Pay Calculator admits, by the role at the time, and who is sent the pay reminder
│   ├── paycalc-money-banner.test.mjs ← the two money banners never overstating, and the take-home's lump rules behind them
│   ├── paycalc-clear-confirm.test.mjs ← the two-tap Clear: no delete nobody confirmed
│   ├── paycalc-calendar-figures.test.mjs ← "saved and gold says nothing unsaved"; an emptied box never counted; the receipt's £
│   ├── paycalc-save-line.test.mjs ← the "not saved" line: no Retry the words do not name, no "saved" over a refused setting
│   ├── paycalc-unread.test.mjs ← unread is never "nothing saved"
│   ├── paycalc-store.test.mjs ← the write gate refuses while unread
│   ├── paycalc-store-parity.test.mjs ← no pay-data write goes around the gate
│   ├── paycalc-breakdown.test.mjs ← the pay-result card builders
│   ├── paycalc-form-data.test.mjs ← the paycalc form round trip, a case per historical defect (--experimental-test-module-mocks)
│   ├── paycalc-period-merge.test.mjs ← two tabs on one payslip: the merge rule, a clear made elsewhere, and the question
│   ├── paycalc-backpay-state.test.mjs ← the back-pay boxes, a case per historical defect
│   ├── paycalc-backpay.test.mjs ← the back-pay lump sum assembled end to end, figures derived from the tax-year table
│   ├── paycalc-grade.test.mjs ← which grade a payslip's days were worked under
│   ├── paycalc-pension.test.mjs ← the pension timeline and its parse boundary
│   ├── paycalc-inventory.test.mjs ← the pay-key inventory in both directions, against every key builder in the tree
│   ├── paycalc-transfer.test.mjs ← the pay-data backup's trust boundary and round trip
│   ├── typecheck-scope.test.mjs ← what `npm run typecheck` covers, and the trigger for revisiting its gaps
│   ├── lint-scope.test.mjs ← each file linted in the environment it runs in. Skips without ESLint
│   ├── paycalc-notice-order.test.mjs ← the Pay page's notice opens last, through `openNoticeIfClear`
│   ├── paycalc-current-year.test.mjs ← **the tax year staff are actually being paid in**; fails loudly when a new tax year arrives, on purpose
│   ├── paycalc-key-parity.test.mjs ← localStorage key SHAPE, so the pay-data transfer stays complete
│   ├── link-designer-design-library.test.mjs ← the Link Designer import panel and bin through their listeners
│   ├── link-designer-design-store.test.mjs ← the design store's concurrency protocol with a competing writer
│   ├── link-designer-queued-saves.test.mjs ← which copy of a queued Link Designer save is kept
│   ├── link-designer-working-state.test.mjs ← the working state's transitions: a save that lands late, a rename, a restored draft
│   ├── link-designer-design-header.test.mjs ← the Link Designer masthead: never "saved" over unseen edits
│   ├── link-designer-import.test.mjs ← the design importer: a wrong claim is refused, never quietly shrunk
│   ├── link-designer-contract.test.mjs ← the generator never produces a link that UNDERPAYS
│   ├── link-designer-default-targets.test.mjs ← the default target table's literal against every claim made about it
│   ├── link-designer-generator-targets.test.mjs ← the generator card's target table through its real listeners
│   ├── link-designer-target-sets-store.test.mjs ← the saved sets' Firestore half: a failed read is never an empty collection
│   ├── link-designer-target-sets.test.mjs ← saved target sets refused whole when corrupt, and the ownership answer; twins in firestore.rules.test.mjs
│   ├── link-designer-target-hours.test.mjs ← the generator card's verdict, too kind or too harsh
│   ├── link-designer-rotation-parity.test.mjs ← the rotation LENGTH is declared once and stated nowhere
│   ├── roster-prompt-parity.test.mjs ← the roster-parse PROMPT checked as code
│   ├── paycalc-inputs.test.mjs ← the pay form's input helpers
│   ├── paycalc-settings.test.mjs ← the money-critical rate and pension wrappers delegate correctly (--experimental-test-module-mocks)
│   ├── paycalc-grade-setting.test.mjs ← the grade setting loaded and saved through its real entry points (--experimental-test-module-mocks)
│   ├── paycalc-grade-wiring.test.mjs ← the dated grade through the settings module and the real period table (--experimental-test-module-mocks)
│   ├── usage-reporter.test.mjs ← the usage recorder's exclusions, gating and dedup (--experimental-test-module-mocks)
│   ├── perf-reporter.test.mjs ← the latency recorder's exclusions and the login marker (--experimental-test-module-mocks)
│   ├── doc-upload.test.mjs ← the upload card's type gate and flow with the real documents client (--experimental-test-module-mocks)
│   ├── operations-errors.test.mjs ← the Error Log card: overlapping reads paint only the newest; a cut list with no counted error leaves the chip blank; one row's Resolve says it in the row's words and hands the focus on (--experimental-test-module-mocks)
│   ├── operations-app.test.mjs ← the Operations coordinator's wiring: every way off the page asks about the leave sheet AND roster work, an update waits for roster work, and a return to the tab re-reads the Error Log and the date chips (--experimental-test-module-mocks)
│   ├── operations-reports.test.mjs ← the reporting cards' shared pieces: a heading's rank and text, a table's own entries, guide rows read from the drawer, the month label, and Try again keeping the focus on the card
│   ├── firestore.rules.test.mjs ← the Firestore security rules over every collection, under the emulators (`npm run test:rules`); gates every PR and the rules deploy
│   ├── storage.rules.test.mjs  ← the Storage security rules, with `npm run test:rules`
│   ├── storage-rules-static.test.mjs ← the no-emulator tripwire: Storage admits only the three document folders, and only the admin
│   ├── rules-claim-gate.test.mjs ← every rule that asks for a session also requires a claim (AUTH_AND_SESSIONS 9)
│   ├── upload-cap-parity.test.mjs ← the document-upload cap, declared in three languages, held equal
│   ├── dependency-pin-parity.test.mjs ← a library pinned in more than one place is ONE version (Mammoth, PDF.js)
│   ├── sw-asset-check.test.mjs ← deployment hygiene: the SW asset lists, `APP_VERSION`, roster-members.json, the VAPID key in both places, the docs' stamps
│   ├── csp-hygiene.test.mjs    ← firebase.json's CSP permits every host the app contacts; its required host list is hand-maintained
│   ├── hosting-ignore-parity.test.mjs ← **tooling is not part of the served app**: the dot-directories in firebase.json's ignore list
│   ├── immutable-assets.test.mjs ← **a new picture takes a new name**: every `.png` and `.woff2` (served immutable) held to its bytes in `immutable-assets.json`
│   ├── csp-meta-parity.test.mjs ← the RULE every page's generated `<meta>` CSP follows: the firebase.json header minus what a meta cannot carry
│   ├── generated-copies.test.mjs ← everything `npm run generate:copies` writes is committed as it would write it now
│   ├── file-index-generator.test.mjs ← `npm run generate:file-index` adds and removes module rows and touches nothing else; the real index needs nothing
│   ├── guide-sources.test.mjs ← GUIDE_SOURCES.md's structure and its two-way contract with the pages
│   ├── app-name-parity.test.mjs ← **"MYB" may name the STATION, never the SOFTWARE** ("Marylebone Roster")
│   ├── staff-wording-parity.test.mjs ← **the app speaks UK English** (its word list: its header), **day-first dates, 24-hour times, no exclamation marks**, and **RDW has one name on screen: "Rest Day Working"**
│   ├── welcome-email-parity.test.mjs ← the rules the welcome email's generated copies follow (grade, Pay Calculator section, phone fit)
│   ├── al-copy-parity.test.mjs ← the Annual Leave help teaches the rule the save follows
│   ├── admin-al-week-save.test.mjs ← a week-grid save's annual leave
│   ├── card-header-parity.test.mjs ← the card-header conventions
│   ├── page-identity-parity.test.mjs ← page colour through `--page-accent`
│   ├── coordinator-ratchet.test.mjs ← **coordinators coordinate; domain modules decide** — a size RATCHET; each cap's history is in git (`git show efaaad32e:docs/archive/COORDINATOR_RATCHET.md`)
│   ├── any-ratchet.test.mjs ← a served script may not hold more `{any}` (or checker opt-outs) than it does today — a RATCHET, not a ban, and why
│   ├── stylesheet-ratchet.test.mjs ← the stylesheet size ratchet
│   ├── test-size-ratchet.test.mjs ← the test-suite size ratchet: `test/` and `e2e/` may not quietly grow; a raise is argued beside its figure
│   ├── comment-size-ratchet.test.mjs ← the comment ratchet: the served code's comment lines may not quietly grow
│   ├── doc-size-ratchet.test.mjs ← every document's size ceiling in characters, so a document cannot quietly grow
│   ├── update-ratchets.test.mjs ← `scripts/update-ratchets.mjs`, run on a scratch tree: it lowers, never raises, keeps every comment
│   ├── public-data-classification.test.mjs ← **`roster-data.js` is served to anyone who asks**: every field needs a classification
│   ├── payroll-anonymity.test.mjs ← no roster NAME on the same line as a payroll term anywhere in the tracked tree (the mirror serves it). Its header
│   ├── doc-parity.test.mjs ← the documentation is CHECKED: routing, wiring, symbols, counts, and this tree's caps
│   ├── module-coverage-parity.test.mjs ← **is there a module nobody thought about at all?**
│   ├── mutate-script.test.mjs ← `scripts/mutate.mjs`, run
│   ├── mutation-sweep-script.test.mjs ← `scripts/mutation-sweep.mjs`, run on scratch manifests, and the real manifest's `--check-only`: a stale entry fails here
│   ├── run-tests-script.test.mjs ← `scripts/run-tests.mjs`, run on scratch suites
│   ├── bump-version-script.test.mjs ← `scripts/bump-version.mjs`, run on a scratch copy and in a scratch repository with a remote
│   ├── version-claims.test.mjs ← `scripts/version-claims.mjs`'s rule
│   ├── shift-clock.test.mjs ← `scripts/shift-clock.mjs`, run in a child Node at a fixed `TEST_NOW`
│   ├── refresh-visual-script.test.mjs ← `scripts/refresh-visual-baselines.mjs`, run in a scratch repository
│   ├── audit-deps-script.test.mjs ← `scripts/audit-functions-deps.sh`, run with a fake `npm`
│   ├── server-identity.test.mjs ← a Playwright run never tests another checkout's server
│   ├── runner-parity.test.mjs ← **an opt-in spec must not run in the behavioural lanes**
│   ├── flaky-reporter.test.mjs ← a retry-only pass fails a PR's run
│   ├── click-once.test.mjs ← that, on a fake page
│   ├── firebase-client.test.mjs ← the Firestore and Auth I/O layer through the real module against the recording fake SDK
│   ├── auth-endpoints.test.mjs ← the account-and-credential handlers through the real code against fakes
│   ├── account-lifecycle.test.mjs ← functions/account-lifecycle.js's pure rules at their edges
│   ├── documents-endpoints.test.mjs ← the document domain's handlers executed: no double push, no silent non-push
│   ├── push-transport.test.mjs ← the two push senders: **too wide is a leak, miscounted is a lie**
│   ├── push-notices.test.mjs ← every push PAYLOAD (`buildPushPayload`) and the push guards
│   ├── error-log-notify.test.mjs ← the Error Log notification's sender executed: the admin's devices only, once an hour
│   ├── index-endpoints.test.mjs ← the composition root's handler executed: `parseRosterPDF`'s admin guard, its request and its answer
│   ├── page-visibility-parity.test.mjs ← **`hidden` must actually hide** (an author `display:` out-specifies it)
│   ├── pre-commit-parity.test.mjs ← the pre-commit hook can READ what it checks
│   ├── page-start.test.mjs   ← the start-up's ORDER: Back guard before any decision, the re-decision after an in-place sign-in, the reload with no session
│   ├── page-session.test.mjs ← the shared sign-out and session-loss routines, asserted as an ORDER, and the back/forward-cache guard
│   ├── page-contract-parity.test.mjs ← **a new app page joins EVERY contract, or fails here**
│   ├── trains-assemble.test.mjs ← the timetable builder (`assemble.py`) joins a continued train only to its ONE continuation, run on synthetic books. Skipped without python3
│   ├── trains-change.test.mjs ← what the Trains page says changes, against hand-checked facts from the printed books
│   ├── module-namespace-parity.test.mjs ← a name read off a module object (`rd.x`, in a browser test too) is one it exports
│   ├── trains-change-parity.test.mjs ← the railway day has one start: no Trains module compares an hour with its own 3
│   ├── trains-journey.test.mjs ← the Trains lookup box: the reader, the station found, the trains that answer, on the real timetables
│   ├── trains-next.test.mjs ← Next out: the next six, the railway day, the book a date runs on, the morning's trains marked, Christmas, the books' end
│   ├── trains-next-card.test.mjs ← Next out as drawn: "Usual", not a countdown, on or just after a holiday, the journey planner where the list stops, and what a redraw keeps — the rows, the focus when a train leaves or Show fewer goes
│   ├── trains-cards.test.mjs ← Find a train as the page keeps it: the answer left up minute by minute is the answer asked now (one rule for the redraw and the key), and opened stops and focus survive the minute
│   ├── trains-grid-mirror.test.mjs ← the grid's heads kept in view: the iOS rubber-band clamp, the copy kept for an unchanged grid, and every listener gone at teardown
│   ├── trains-tips.test.mjs ← the Trains `?` panels held to the page: one live source by its on-screen name, "5.15" as the box reads it, the Day row where the panel says
│   ├── trains-timetable-notice-words.test.mjs ← the retired timetable notices' three App Notices records: three titles, words that stay true
│   ├── trains-questions.test.mjs ← every question in `trains-questions.mjs` (data: one line a typed question and its reading; its header says how to add one) through `parseQuestion`, and each reading answered
│   ├── trains-questions-generated.test.mjs ← Find a train asked thousands of questions built from parts (seeded, fixed seeds): each read as its parts mean or said unread, unchanged by case, spaces or a trailing "?", the same time for the same words, and kept through a station chip
│   ├── trains-stations.test.mjs ← the Trains page from a station, and its words
│   ├── trains-routes.test.mjs ← which route a train runs and which lines call at a station — the new design's route colours
│   ├── newlink-data.test.mjs ← the new link page says what the pack says (the frozen record's digest, and the shape)
│   ├── newlink-config.test.mjs ← the new link page's settings: the chosen design, the start, and the gate held to its audience
│   ├── newlink-render.test.mjs ← every surface the new link page can show: evenly, the chosen one named, not your roster, taught in place
│   ├── newlink-boundary.test.mjs ← a proposal never reaches a roster surface, by the real import graph — the Links Selector's modules included
│   ├── links-selector-core.test.mjs ← the Links Selector's rules: the rotation against every proposal's grid, blank before the start, Christmas, a clock change, and a choice that names nothing
│   ├── links-selector-render.test.mjs ← the Links Selector's drawing on a parsed page: the days before the start, a month's cells, With mine's heading, a fixed shift kind, the Year, and every word escaped
│   ├── pdf-viewer-core.test.mjs ← the PDF viewer's rules; the wiring is e2e/newlink.spec.js
│   ├── member-identity.test.mjs ← the server's name binding
│   ├── doc-url-core.test.mjs ← the short-lived document URL's rules, read against firestore.rules itself
│   ├── doc-link-rotation.test.mjs ← the document link rotation against write-logging fakes
│   ├── error-log-notice.test.mjs ← the Error Log notification's rules and words
│   ├── london-clock.test.mjs ← london-clock.js's extraction
│   ├── text-scale.test.mjs ← the compact-row decision both ways, and the probe's fallbacks
│   ├── calendar-controls-parity.test.mjs ← four static contracts on index.css's control rows
│   ├── day-detail-explains.test.mjs ← **if a symbol can appear in a CELL, the day panel explains it in FULL WORDS**
│   ├── calendar-snapshot.test.mjs ← every refusal of the own-roster copy
│   ├── calendar-own-copy.test.mjs ← which records the own-roster copy keeps, and when the Calendar offers it
│   ├── calendar-data-state.test.mjs ← showing too much or too little, which is why `cached` is its own state
│   ├── calendar-legend.test.mjs ← the legend by cost: never speaking for a month we have not got
│   ├── calendar-access-state.test.mjs ← the one copy of whether Calendar access is held, and that both gates agree
│   ├── calendar-sequences.test.mjs ← the Calendar's access, reads and redraws through thousands of seeded random event ORDERS; `CALENDAR_SEQUENCE_SEED` replays a failure (--experimental-test-module-mocks)
│   ├── calendar-redraw.test.mjs ← the four rules of when the Calendar may draw, against a test-owned clock
│   ├── calendar-drawer.test.mjs ← the Calendar's menu built and rebuilt for the session saved at the time
│   ├── calendar-doc-access.test.mjs ← the document gate defaults SHUT
│   ├── calendar-access-core.test.mjs ← the Calendar access decision as states the app can really be in
│   ├── calendar-access.test.mjs ← the gate's decision, cards, grant and loss, asserting ORDER; an identity with no session is never granted (--experimental-test-module-mocks)
│   ├── calendar-access-gate.test.mjs ← **no access, no override data** — the cache never consults the rules (--experimental-test-module-mocks)
│   ├── calendar-viewer-parity.test.mjs ← the retired PIN stays retired: no grant in the rules, no exchange, secret or account guard on the server, one boot persistence path, nothing in the client that mints or recognises a PIN session, and the PIN never in the repository
│   ├── calendar-notices.test.mjs ← who a Calendar notice is addressed to, and whether it asks (--experimental-test-module-mocks)
│   ├── install-route.test.mjs ← the install notice's route through the real `installRoute()`
│   ├── calendar-doc-viewer.test.mjs ← the Circular/Newsletter in-app viewer (--experimental-test-module-mocks)
│   ├── calendar-huddle-viewer.test.mjs ← the Daily Huddle viewer and the document gate
│   ├── calendar-keyboard.test.mjs ← the Calendar's keyboard grammar and page shortcuts
│   ├── calendar-month-jump.test.mjs ← the month/year jump picker, and a lost grant stopping it
│   ├── calendar-notif-prompt.test.mjs ← the notification strip's two access rules
│   ├── page-css-parity.test.mjs ← a page may only use classes its OWN stylesheets define
│   ├── unused-css.test.mjs ← every class and id a stylesheet styles is one its own pages emit; the kept-unused few are named
│   ├── css-var-parity.test.mjs ← every `var(--x)` a page can reach is declared on that page
│   ├── css-hex-parity.test.mjs ← the "never hardcode hex" rule; the exemptions: its header
│   ├── firestore-contract-parity.test.mjs ← the client's lists match the literals `firestore.rules` restates
│   ├── ios-floor-parity.test.mjs ← nothing the app serves calls a browser API newer than the oldest supported iPhone (iOS 16.4)
│   ├── focus-ring-parity.test.mjs ← the focus ring: tokens only, and an indicator wherever the outline is removed
│   ├── css-scale-parity.test.mjs ← the design scales: `--type-*` sizes and 16px fields, `--radius-*` corners, the dialog corner off chips, the box-shadow count only down, error words in `--error-text`
│   ├── lightbox-transform-parity.test.mjs ← **the lightbox entry animation must not be frozen by SPECIFICITY**
│   ├── auth-plan-parity.test.mjs ← the security plan written once: SECURITY_RELEASE_PLAN.md's Track E phase list whole and agreeing with its status table, the canonical rollout line, C5's unadopted second route marked in both places, the invariants for unbuilt work routed to the plan, and the folded sign-in documents kept gone
│   ├── tips-content.test.mjs ← every page's tips and HELP_CONTENT in the shape their renderers require
│   ├── glossary.test.mjs ← the glossary's words, one line each, and the test that decides which panels link to it
│   ├── workflow-hygiene.test.mjs ← the CI workflows: pins, timeouts, concurrency and the job list
│   ├── guide-app-parity.test.mjs ← the Staff & Admin Guide against the app's own lists
│   ├── guide-colour-parity.test.mjs ← the guide palettes' contract with the app
│   ├── guide-door-parity.test.mjs ← each guide's door (its tile, title and question) is the menu's own row, and its masthead the app's
│   ├── guide-back.test.mjs ← a guide's ‹ steps back to the page it came from, by the drawer's `?from=` or a page's own link, and otherwise links where it says
│   ├── module-parse.test.mjs   ← every root JS module parses as an ES module (`node --check` misses ES-module syntax errors)
├── e2e/                    ← the Playwright smoke suite (`npm run test:e2e`): every page in headless Chromium with the Firebase SDK stubbed. NOT part of `npm test`; CSP header violations need `npm run test:csp`
│   ├── calendar-day-detail.spec.js ← the Calendar's day-detail panel: what a day is, what it changed from, its personal actions, one Back out
│   ├── calendar-documents.spec.js ← the Huddle, Circular and Newsletter buttons, drawer entries and viewers
│   ├── calendar-leave-panel.spec.js ← the Calendar's leave panel: its balance, year, links and Christmas leave
│   ├── calendar-team-view.spec.js ← Team Week View: the week it opens on, the week jump, its table and swipe hint
│   ├── calendar-loading.spec.js ← a month withheld until its records are known: the retry, the sync chip, the saved copy, the month kept across a reload
│   ├── calendar-swipe-redraw.spec.js ← the month swipe and the `redraw:` tests; focus kept across a rebuilt grid
│   ├── calendar-notices.spec.js ← the install strip and the Calendar's one-time notices, and their order
│   ├── calendar-drawer-guides.spec.js ← the drawer, guide links and guide search, the telemetry identity, the bug report
│   ├── nav-drawer-swipe.spec.js ← the drawer slides closed under a real finger (its Back entry with it); a short, vertical or pill-started swipe does no harm
│   ├── calendar-member-picker.spec.js ← the name picker, a member gone from the list, and the iPhone focus and touch checks
│   ├── picker-sheets.spec.js ← the month picker, dropdowns and date picker as phone sheets, each against the day sheet
│   ├── calendar-phone-layout.spec.js ← the Calendar at phone widths and under text scaling
│   ├── calendar-desktop.spec.js ← the Calendar's desktop audit (CAL1–CAL12) and its header from 768px
│   ├── calendar-helpers.js ← what more than one calendar-*.spec.js needs (not a spec)
│   ├── calendar-access.spec.js ← the Calendar's access gate in a real browser: no roster data in a locked DOM, and the sign-in card is the only way in. Its header
│   ├── auth.spec.js        ← the sign-in overlay and named-session enforcement on every authenticated page
│   ├── paycalc-page.spec.js ← the Pay Calculator's sign-in, period selector and picker, privacy note and desktop workspace
│   ├── paycalc-calendar-fill.spec.js ← figures from the calendar: the gold highlight, Fill this tax year, Fill and Replace
│   ├── paycalc-entries.spec.js ← entered hours and settings: what a settings change may save, the loan line, Clear all entries
│   ├── paycalc-saving.spec.js ← what "Entries saved" promises: two tabs on one payslip, a write that did not land, a clear that did not clear
│   ├── paycalc-unread.spec.js ← a payslip that could not be read, and Try again
│   ├── paycalc-ytd.spec.js ← the payslip check and the Year to Date figures
│   ├── paycalc-ytd-payoff.spec.js ← Year to Date's two jobs (Release 3)
│   ├── paycalc-check.spec.js ← the payslip check under the take-home tile, the bar's words, the verdict spoken only on `change` (Release 7)
│   ├── paycalc-ytd-in-place.spec.js ← last year's Taxable Pay typed in the premium card: the same storage as the Year to Date card (Release 5)
│   ├── paycalc-lumps-coming.spec.js ← the "Coming up" rows and the cross-links (Release 4)
│   ├── paycalc-welcome.spec.js ← the welcome names the settings, follows them, and saves what Save settings saves (Release 8)
│   ├── paycalc-money-boxes.spec.js ← "12abc" and "1e6" in every money box price and store nothing, and say why
│   ├── paycalc-print.spec.js ← the estimate on A4, read back from the PDF: inside the sheet, every £, "Left empty: …", no screen control (Release 10)
│   ├── paycalc-larger.spec.js ← 1.5× and 2× text at 375, 1366 and 1440: no emoji or £ into its words, no word-a-line column (Release 10)
│   ├── paycalc-notices.spec.js ← the Pay notices and the Holiday Pay Premium, a joiner's included
│   ├── paycalc-backup.spec.js ← backup and restore, the share sheet, a browser that will not save
│   ├── paycalc-pension.spec.js ← the pension opt-out
│   ├── paycalc-backpay.spec.js ← the back-pay and premium lumps, the take-home £ and the loan rows
│   ├── paycalc-grades.spec.js ← grades and roles: the unsupported-role card, a manager, a promotion, a grade chosen by hand
│   ├── paycalc-layout.spec.js ← how the Pay page is drawn, and its desktop audit (PAY1–PAY12)
│   ├── paycalc-hours-entry.spec.js ← typing hours: decimal commas and minutes, the iPhone keypad, the Saturday hours
│   ├── paycalc-helpers.js ← what more than one paycalc-*.spec.js needs, the roster rows chosen by shape included (not a spec)
│   ├── paycalc-cards.spec.js ← the Pay Calculator's occasional cards against the rest of the page
│   ├── paycalc-premium.spec.js ← the Holiday Pay Premium card: the year it leads with, the sources and the fill in place, the estimate kept beside the payslip's figure (Release 1)
│   ├── paycalc-backpay-parts.spec.js ← the back-pay card's four parts: April's days, the lines to add, the estimate kept beside the payslip's figure (Release 2)
│   ├── paycalc-same-pounds.spec.js ← the same-£ guard: every £ the page shows, keyed by its `data-row` role, in each premium, back-pay and Year to Date state, against `fixtures/paycalc-same-pounds.json` (re-recorded only in a reviewed commit for a real rate, threshold, award or owner-decided figure change). Its header says what holds each figure still and how a re-record is made
│   ├── pages.spec.js       ← the browser tests that SPAN pages: every-page sweeps, the drawer, dialogs, the select sheet, large text. The `@a11y` `KNOWN_SMALL` baseline only shrinks
│   ├── every-page.spec.js  ← the release gate's iPhone check (deploy-hosting.yml's `safari` job): every page opens, every guide draws, every old address lands. Pages from scripts/app-pages.mjs
│   ├── admin-unsaved-work.spec.js ← Admin's staged work: leaving or signing out with edits, the kept draft, the week read again on return
│   ├── admin-leave-booking.spec.js ← booking leave and absence: the AL banner, the leave year, the leave picker, the preview
│   ├── admin-leave-spare.spec.js ← leave in a Spare week and what it costs
│   ├── admin-rest-day-swap.spec.js ← leave on a rest day: the swap question and what each answer writes
│   ├── admin-leave-records.spec.js ← the Recorded dates list by year, its deletes, and focus after one
│   ├── admin-saves.spec.js ← Admin's saves: the receipt, a slow or revoked save, a colleague's change refused, the page's own write
│   ├── admin-week-grid.spec.js ← the week grid: time boxes, the Sunday and Christmas rules, the bulk bar, its columns, the swipe and week jump
│   ├── admin-layout.spec.js ← how Admin is drawn: readable chips, the Unsaved bar, the desktop audit
│   ├── admin-helpers.js ← what more than one admin-*.spec.js needs (not a spec)
│   ├── clock-box-properties.spec.js ← a real text clock box under seeded random edit sequences: never a time nobody typed, never a caret thrown past a digit. Desktop projects only; its header
│   ├── link-designer.spec.js       ← the Link Designer in a real browser (the shortlist's own row is link-designer-shortlist.spec.js)
│   ├── paused-link-designer.spec.js ← the paused Link Designer card; its name keeps it out of the nightly-only `link-designer*`
│   ├── operations.spec.js  ← Operations in a real browser
│   ├── operations-drawing.spec.js ← how Operations is DRAWN: a mouse's hover on every control, larger text on a phone, the fold arrows' names (High Contrast is forced-colors.spec.js's)
│   ├── al-sheet-fixture.js ← a sealed leave file built at test time; members chosen BY RULE, never typed by name
│   ├── settings.spec.js    ← Settings in a real browser
│   ├── guides.spec.js      ← the guide pages in a real browser
│   ├── glossary.spec.js    ← the glossary from the drawer and from a `?` panel's foot, in the page's own panel
│   ├── trains.spec.js ← the Trains page through its real coordinator — the wiring half of the trains-change and trains-stations tests
│   ├── newlink.spec.js ← the new link page through its real coordinator, including who is sent back
│   ├── links-selector.spec.js ← the Links Selector through its real coordinator: the month, the week picker, the address and device memory, Next/Prev/swipe, the day panel, Christmas, and who is refused
│   ├── link-designer-shortlist.spec.js ← the Link Designer "Keep only the shortlist" row pressed for real
│   ├── responsive.spec.js  ← desktop geometry at 1024–1440px, no horizontal overflow
│   ├── iphone-audit.spec.js ← every page on an iPhone SE, 15 and 15 Pro Max, the busiest also in landscape, the drawer and each page's sheet open: no sideways scroll, no cut-off words, nothing under 24px, no field that makes Safari zoom. Real WebKit in branch CI's mobile-safari lane
│   ├── axe.spec.js         ← the accessibility gate (axe-core, WCAG A/AA), tagged `@a11y`, BLOCKING inside `npm run test:e2e`; baseline in A11Y_BASELINE.md
│   ├── screen-reader.spec.js ← what a screen reader reads on every page, phone and rail: one <h1> and a banner each, no emoji or stray marks read as words, nothing tabbable in a clipped header
│   ├── csp.spec.js         ← the deployed-CSP proof (`npm run test:csp`): the Hosting emulator serves the real header and any violation fails. Excluded from the smoke run
│   ├── visual.spec.js ← visual-regression baselines (`npm run test:visual`). **Report-only in branch CI** — run it before merging a CSS change. Its header
│   ├── print.spec.js ← **paper as a product surface**: the only spec that sees the print stylesheet. Its header
│   ├── print-visual.spec.js ← **a picture of PAPER**: the real PDF's page 1 rasterised with poppler. Report-only visual lane; Chromium only
│   ├── visual-harness.js ← the determinism levers shared by the pixel specs, in one copy
│   ├── visual-webkit.spec.js ← **a small baseline set under Safari's engine** (the mobile month grid is deliberately absent — its header)
│   ├── live.spec.js ← **the DEPLOYMENT HEALTH CHECK** (`npm run test:live`, and `live-health.yml`): the real site on both origins. Gates nothing; playwright.live.mjs says why service workers are blocked
│   ├── forced-colors.spec.js ← **Windows High Contrast**, read from the painted PNG. Chromium only
│   ├── chosen-colour.spec.js ← a choice is PAINTED in the colour its rule names, on screen
│   ├── offline.spec.js     ← the offline-first paths with the network cut (`npm run test:offline` only)
│   ├── signed-in.spec.js ← **the app's REAL Firebase SDK, signed in** (`npm run test:signed-in` only): journeys on Android Chrome and iPhone Safari through the real rules and Functions on the emulators
│   ├── signed-in-fixtures.js ← that lane's page fixture: the real SDK against the emulators, every other Google request refused. Its header
│   ├── signed-in-env.mjs ← where that lane's emulators live, in one place
│   ├── signed-in-setup.mjs ← that lane's accounts, made through the real `setupRosterAuth`
│   ├── playwright.signed-in.mjs ← that lane's config, kept in e2e/ so it is not served (its header)
│   ├── notice-photos.spec.js ← **every notice card photographed** at phone size (`npm run notice:photos`, not a test lane): the cards are found in the pages, written to e2e/notice-photos/ with a contact sheet
│   ├── playwright.notice-photos.mjs ← that run's config, kept in e2e/ so it is not served (its header)
│   ├── visual-baselines/   ← committed baseline PNGs for visual.spec.js
│   ├── dev-server.mjs ← which static server a Playwright run talks to, and when reusing one is safe. Its header
│   ├── server-identity.mjs ← that `globalSetup`: a reused server must prove it is this checkout's, or the run stops
│   ├── flaky-reporter.mjs ← names each CI retry-only pass; fails a PR's run on one
│   ├── touch-projects.js ← `TOUCH_PROJECTS`, in a file that imports nothing (its header says why)
│   ├── click-once.js ← `clickInView`'s fallback never clicks twice
│   ├── helpers.js          ← shared spec helpers, the session seeders among them
│   ├── satin-density.spec.js ← the space a screen spends on the reference phone (412×915, 1.15× and 1.3× text): each page's budget from SATIN_DESIGN_LANGUAGE.md §0.4 step 5
│   ├── satin-lone.js       ← space spent on something that did not need it: a line holding one lone word, a page head's act on a band of its own. Used by experiments/livery/states.spec.mjs (REF=1)
│   ├── satin-space.js      ← where a Satin screen has paper with nothing on it: every box padded past the guide or unbalanced, and every empty band over 30px. Used by satin-pages.spec.js and experiments/livery/states.spec.mjs
│   ├── satin-residue.js    ← what on a Satin screen is still drawn today's way: a grey-bordered box, a stripe down one side, today's cream, gold-wash and flat greys, today's amber ink. Used by satin-pages.spec.js and experiments/livery/states.spec.mjs
│   ├── satin-type.js       ← the type census run inside a page (size, weight, case and face of every visible word; each section's heading gap). Used by satin-pages.spec.js → "the type audit"
│   ├── pdf-sheets.js       ← what the print suites read off a `page.pdf()`: sheet count, page box, the text drawn. Shared by print.spec.js and print-visual.spec.js
│   ├── notice-flags.js     ← every one-time notice the seeders mark done, in ONE list (calendar-notices.test.mjs checks it against the notices)
│   └── fixtures.js         ← hermetic Firebase: serves test-fixtures/e2e-firebase-stub.js for the SDK, plus the suite's routes and CONFIG overrides
├── playwright.config.mjs   ← Playwright config: the chromium and mobile-chrome smoke projects; its `testIgnore` is written by `npm run generate:copies` from the opt-in configs
├── playwright.csp.mjs      ← config for the deployed-CSP proof against the Hosting emulator
├── playwright.visual.mjs   ← config for the Chromium visual baselines (the report-only `visual` job)
├── playwright.visual-webkit.mjs ← config for the WebKit baseline set
├── playwright.live.mjs ← config for the deployment health check — no webServer; its header says why `serviceWorkers: 'block'` and `retries: 0`
├── playwright.offline.mjs  ← config for the offline proof; weekly, non-blocking, via `offline.yml`
├── playwright.webkit.mjs   ← the smoke suite under Safari's engine (`npm run test:webkit`), sharded in branch CI. The engine, not an iPhone: its header
├── package.json            ← dev dependencies only
├── .firebaserc · .gitignore · package-lock.json ← config: the default Firebase project, what must never be committed, and the root lockfile
├── eslint.config.js        ← flat ESLint config, each file linted in the environment it runs in (lint-scope.test.mjs)
├── scripts/
│   ├── app-pages.mjs             ← THE ONE LIST OF THE APP'S PAGES for the tests and tools; page-contract-parity.test.mjs checks the app's own lists against it
│   ├── run-tests.mjs             ← every `node --test` script runs through this, because a `describe` that throws while being built **exits 0**
│   ├── bump-version.mjs          ← `npm run bump next` (or `<version>`) — takes the next number no branch holds and writes `APP_VERSION` in both runtime locations, refusing a number another branch holds; mid-merge, resolves a conflict on the version alone (`version-conflict.mjs`)
│   ├── version-claims.mjs        ← the rule the bump uses: which numbers other branches hold, and the next free one (pure)
│   ├── version-conflict.mjs      ← the rule the bump uses mid-merge: resolve a conflict block only where the version or generated lines alone differ (pure)
│   ├── generate-copies.mjs         ← `npm run generate:copies`, THE one generator: every fact kept in two files, from where it is edited (its header lists them)
│   ├── generate-roster-members.mjs / generate-guide-index.mjs ← build functions/roster-members.json and guide-index.js, for it
│   ├── guide-index-lib.mjs         ← how the guide-search index is read out of the guides; THE provisional-marker table
│   ├── generate-file-index.mjs     ← builds this file for it: a row per module, the export lines; other rows untouched
│   ├── ci-shards.mjs               ← THE shard weights of every browser lane, and which workflow runs each project (`laneFor`)
│   ├── generate-sri.mjs            ← after a Mammoth move: the CDN build's SRI hash (`--apply` patches huddle.js)
│   ├── classic-scripts.mjs / doc-stamps.mjs ← the classic page scripts, read from the pages; THE stamped documents and their 0.10 check
│   ├── module-exports.mjs          ← what each module exports, read from its code, and the format of this file's generated export list
│   ├── update-ratchets.mjs       ← `npm run ratchets:update` — lowers the five ratchet tests' figures in place; never raises one
│   ├── ratchet-rules.mjs         ← how those ratchets measure a file and round a figure, shared by the tests and that tool
│   ├── complexity-caps.mjs       ← how tangled one served function may be: a ceiling, and the files already past it held to their worst (read by eslint.config.js)
│   ├── check-complexity-caps.mjs ← run by `npm run lint`: each complexity cap is its file's worst function today, so a simpler function gives its room back
│   ├── audit-functions-deps.sh ← the Cloud Functions' production-dependency audit, for the deploy gate and the weekly monitor. Its header
│   ├── signed-in.mjs             ← `npm run test:signed-in`: a throwaway Firebase project, the emulators and the accounts, then Playwright. Writes nothing into the checkout
│   ├── test-lanes.mjs            ← which lane each Node suite runs in, read from its own `// @lane` line; `run-tests.mjs --lane` and `test-nodeps.mjs` ask it
│   ├── shift-clock.mjs           ← with `TEST_NOW`, Node runs as if at a later date (`date-ahead.yml`); what it does not move: its header
│   ├── test-nodeps.mjs           ← `npm run test:nodeps` — every suite that needs nothing installed; its exclusions are the `functions` and `rules` lanes
│   ├── hosting-upload-check.mjs  ← refuses to publish anything to Hosting that git does not track (run by deploy-hosting.yml)
│   ├── make-leave-file.mjs       ← STAGE 1 of the leave uploader, run in a session on the clerks' workbook (DECISIONS.md → The annual leave uploader). Never run on a real workbook in CI
│   ├── xlsx-read.mjs             ← just enough .xlsx reading for that script; the workbook is untrusted
│   ├── mutate.mjs                ← break ONE line on purpose, run a command, put the file back — the tool CLAUDE.md requires before claiming a guard. Its header
│   ├── mutation-sweep.mjs        ← `npm run test:mutation`: every manifest entry through mutate.mjs, one table; fails on a survivor or a stale entry. Weekly in `mutation.yml`. Its header
│   ├── mutation-manifest.mjs     ← the WIRING lines that sweep breaks — money, access, naming — each with its narrowest test and what it would break. Its header
│   ├── refresh-visual-baselines.mjs ← `npm run test:visual:refresh` — updates only the failed visual baselines, or copies CI's render from the artifact. Its header
│   ├── refresh-baselines-from-pr.mjs ← `npm run test:visual:from-pr <PR>`: fetch a PR's visual-diff artifacts and refresh the failed baselines
│   ├── typecheck.mjs             ← `npm run typecheck`; with no local compiler it REFUSES rather than run an unpinned `npx tsc`
│   ├── jsconfig.sw.json          ← the service worker's own strict type-check, against the WebWorker lib (`npm run typecheck` runs it)
│   ├── firebase-sdk.d.ts         ← each gstatic Firebase SDK URL firebase-client.js imports, declared as the npm `firebase` package's module (any version: it names none), for the root type-check
│   ├── sw-globals.d.ts           ← the service worker's scope and events, merged onto the WebWorker lib's for that check; read only by the type-checker
│   ├── jsconfig.helpers.json     ← the shared test helpers' strict type-check (every e2e/ module that is not a spec, the test-fixtures modules), DOM and Node (`npm run typecheck` runs it)
│   └── test-helper-globals.d.ts  ← the page globals those helpers write (`window.__E2E`), for that check; read only by the type-checker
├── jsconfig.json               ← TypeScript config for `// @ts-check`; its `exclude` list is pinned by `typecheck-scope.test.mjs`
├── firebase.json           ← Firebase Hosting config: CSP headers, cache rules, redirects, emulator ports. **Change the CSP header, then `npm run generate:copies`** — it writes every page's `<meta>`
├── firestore.rules         ← Firestore security rules (deploy-rules.yml, gated by firestore.rules.test.mjs)
├── storage.rules / firestore.indexes.json ← Firebase Storage rules + Firestore composite indexes
└── functions/
    ├── index.js                  ← the COMPOSITION ROOT of the Cloud Functions: shared infrastructure, `parseRosterPDF`, and re-exports of the domain endpoints. **The exports ARE the deploy surface** (the deploy runs `--force`, so a dropped export is a deleted function); `functions-surface.test.mjs` pins them
    ├── documents.js               ← the DOCUMENT-AND-NOTIFICATION domain: the Huddle ingest, `getDocumentUrl`, `rotateDocumentLinks`, the create triggers and the schedules; a factory, so index.js keeps the shared literals
    ├── pay-reminder.js            ← WHO the pay reminder reaches (CEA and CES members), as a targeted send that fails closed; documents.js decides WHEN
    ├── error-log-notify.js        ← the admin's Error Log notification, SENT to the admin's own devices only. Tested by error-log-notify.test.mjs
    ├── error-log-notice.js        ← the RULES of that notification, no I/O; the words are counts only. Tested by error-log-notice.test.mjs
    ├── huddle-ingest.js           ← the Power Automate Huddle upload: checks, the Storage write, new-arrival vs re-send, and whether to announce. Tested by documents-endpoints.test.mjs
    ├── huddle-retention.js        ← how long a Daily Huddle is kept and what its clean-up may delete. Tested through documents-endpoints.test.mjs
    ├── auth-endpoints.js          ← the ACCOUNT-AND-CREDENTIAL domain: setupRosterAuth, resetMemberPassword and the account reads
    ├── account-reads.js           ← the account domain's two admin READS, built by auth-endpoints.js. Tested by auth-endpoints.test.mjs
    ├── account-lifecycle.js       ← the pure rules at the edges of an account's life (Set up accounts, the admin reset). Tested by account-lifecycle.test.mjs and auth-endpoints.test.mjs
    ├── account-rules.js           ← the pure ACCOUNT rules: claim tiers, leaver orphans, the provisioning audit, the sign-in counts. Its header. Tested by roster-parse-helpers.test.mjs and auth-endpoints.test.mjs
    ├── reset-request.js           ← `requestPasswordReset`, the public doorbell a locked-out member rings: records a request, pushes to the admin's devices only. Tested by auth-endpoints.test.mjs
    ├── reset-request-rules.js     ← the reset-request queue's RULES: the throttle, the one-push-per-burst window, the notice's words. Pure. Tested by roster-parse-helpers.test.mjs and auth-endpoints.test.mjs
    ├── admin-recipients.js        ← WHO a notice for the admin may reach — one rule for every admin notice. See also auth-endpoints.test.mjs, documents-endpoints.test.mjs.
    ├── push.js                    ← the web-push TRANSPORT: `fanOutPush` and `sendTargetedPush` (**fails closed, never falls back to everyone**); never what a payload says. See also push-transport.test.mjs.
    ├── push-guards.js             ← the push TRANSPORT guards: only to a real push service, and delete only a dead subscription. Pure. Tested by push-notices.test.mjs and push-transport.test.mjs
    ├── push-notices.js            ← the push DESIGN LANGUAGE and `buildPushPayload`, the one builder (`.claude/rules/notifications.md`). Pure. Tested by push-notices.test.mjs
    ├── roster-parse-helpers.js   ← pure roster-parse helpers, and the one server copy of the name → account derivation (`nameToEmail`, `nameToPassword`)
    ├── roster-geometry.js        ← what the roster PDF's OWN GRID says about where each cell is — the import's only witness that is not the model. Tested by roster-geometry.test.mjs
    ├── roster-sunday-repair.js   ← layer 1 of the day-drift defence: the Sunday-anchored repair. Tested by roster-parse-helpers.test.mjs + index-endpoints.test.mjs
    ├── roster-week-heading.js   ← the week the roster SAYS it is for, read from its printed heading; a sheet for another week is refused. Tested by roster-geometry.test.mjs + index-endpoints.test.mjs
    ├── roster-prompt.js          ← the two roster-parse prompts and the ONE code table they share. Tested by roster-cell-read.test.mjs + roster-prompt-parity.test.mjs
    ├── cell-day-rules.js   ← what a roster cell means given WHICH DAY it is in, one function per rule. See also roster-parse-helpers.test.mjs, index-endpoints.test.mjs.
    ├── roster-other-days.js   ← what a roster cell reads as when it names an Other-family day. Tested by roster-parse-helpers.test.mjs + index-endpoints.test.mjs
    ├── member-identity.js         ← which member a verified ID token speaks for, or none — the server twin of `isMember()`. See also member-identity.test.mjs.
    ├── request-helpers.js         ← the request plumbing every endpoint shares, in one copy. See also doc-url-core.test.mjs.
    ├── caught.js                  ← the fields a `catch` reads off a thrown value, typed for the `unknown` it is (`fieldsOf`). Requires nothing
    ├── region.js                  ← `REGION`, the one region every function deploys to; function-url.js is the browser's half. Requires nothing
    ├── web-push.d.ts              ← types for the part of `web-push` push.js calls (the package ships none); read only by the type-checker
    ├── jsconfig.json              ← the Functions' own strict type-check (`npm run typecheck` runs it beside the root one)
    ├── doc-url-core.js            ← who may be handed a document URL, for which document and for how long — a door that MIRRORS firestore.rules, taking a KIND, never a path. Design: AUTH_AND_SESSIONS.md → "The document files (E6)"
    ├── doc-link-rotation.js       ← a new key for the permanent link of every stored document file, so old copies stop opening it (ARCHITECTURE.md EXC-007). Its header. See also doc-link-rotation.test.mjs.
    ├── london-clock.js            ← an ISO date and the instant it names in London. **Requires nothing**. Tested by london-clock.test.mjs
    ├── roster-members.json       ← generated from roster-data.js — do NOT hand-edit; `npm run generate:roster-members`. The server-owned name and role lists. CI-locked by sw-asset-check.test.mjs
    └── package.json
```

## Every module's exports

What each module exports, one line each — root modules, then `functions/`. **Generated** from the code by
`npm run generate:file-index` (`scripts/module-exports.mjs` owns the format); `doc-parity.test.mjs` fails a
stale line. What a module IS is its row in the tree above; its reasoning is its own header and JSDoc.

<!-- exports:start — written by `npm run generate:file-index` from the code; never edit by hand -->
- `about-lightbox.js` — `UPDATE_STATUS` · `showUpdateStatus` · `initAboutLightbox` · `wireHeaderLogo`
- `account-calls.js` — `RESET_NOT_SENT` · `buildAccountCalls`
- `admin-al-banner.js` — `createAlBanner`
- `admin-al-projection.js` — `projectAlBooking` · `yearShiftWords` · `bookingTally` · `rangeSkippedDays` · `rangeSundayCorrections` · `projectAbsenceRange` · `lieuGoesWords` · `alsoNote` · `sundayShiftWords` · `overridesAfterSave` · `projectAlOverage` · `bookingOverage`
- `admin-al-spare-note.js` — `spareShiftNote` · `spareDaysOf` · `spareWeekDaysOf`
- `admin-al-week-save.js` — `planAlLeave` · `planAlWeekSave` · `planAlDelete`
- `admin-al-year.js` — `alFigureYear`
- `admin-al.js` — `triggerConfirmedALSave` · `initALSection`
- `admin-app.js` — `init`
- `admin-booked-periods.js` — `periodDelete` · `splitAtYearEnd` · `bookedYears` · `pickBookedYear` · `createBookedPeriods`
- `admin-boot.js` — none
- `admin-bulk-apply.js` — `bulkApplyWaitingFor` · `bulkSkippedLine`
- `admin-bulk-bar.js` — `updateBulkSelCount` · `bulkWorkOnScreen` · `resetBulkPills` · `initBulkBar`
- `admin-confirm-bar.js` — `createConfirmBar`
- `admin-day-change.js` — `shownValue` · `nowShows` · `stagedDayChanges` · `previewChanges` · `stagedCountWords` · `gridPreviewHtml`
- `admin-day-pills.js` — `restrictDayPills`
- `admin-deep-link.js` — `NESTED_DEEP_LINKS` · `resolveDeepLink` · `CARD_SCROLL_IN_FLIGHT_MS` · `createDeepLinkLanding`
- `admin-feedback.js` — `createFeedback`
- `admin-leave-year-save.js` — `setLeaveYear`
- `admin-leave-year.js` — `leftWords` · `leaveYearPanelHtml` · `initLeaveYearPanel`
- `admin-override-coverage.js` — `emptyCoverage` · `withMember` · `withAll` · `hasAuthorityFor` · `coversEveryone` · `replaceMemberSlice` · `mergeCappedRead`
- `admin-override-store.js` — `allowanceFiguresState` · `allowanceFiguresHeld` · `whenAllowanceFigures` · `onAllowanceFiguresSettled` · `initOverrideStore` · `whenOverridesReady` · `isOverrideCacheLoaded` · `hasOverrideAuthorityFor` · `OVERRIDES_QUERY_CAP` · `getAllOverrides` · `mutateCache` · `coversAllStaff` · `loadFailedFor` · `isTruncated` · `setAllOverrides` · `idsReplacedBy` · `withManualDuplicates` · `deleteChunks` · `removeFromCache` · `whenLoadSettled` · `loadOverrides` · `CHANGED_ELSEWHERE_LINE` · `UNCHECKED_DELETE_LINE` · `staleDeleteVerdict` · `DELETE_REFUSED` · `deleteFailureLine` · `asShown` · `commitIfUnchanged` · `deleteIfUnchanged` · `commitChecked` · `LEAVE_YEAR_CHANGED_LINE` · `ensureMemberLoaded`
- `admin-overrides.js` — `TYPES` · `PILL_TYPES` · `renderTable` · `resetTableMemberFilter` · `renderWeekGrid` · `buildWeekGridInto` · `updateWeekNavLabel` · `updateSaveBtn` · `resetBulkPills` · `_hasStagedEdits` · `setSaveInFlight` · `isSaveInFlight` · `sendingDays` · `NOT_ON_ROSTER_LINE` · `initOverrideStore` · `getAllOverrides` · `setAllOverrides` · `removeFromCache` · `whenOverridesReady` · `whenLoadSettled` · `hasOverrideAuthorityFor` · `loadOverrides` · `ensureMemberLoaded` · `buildMemberDateMap` · `isWorkingDate` · `initOverrides` · `refusedLine` · `executeSave` · `getEffectiveShift` · `validateShiftRules` · `recordRangeOverrides` · `formatDisplay`
- `admin-own-write.js` — `initOwnWrite` · `ownWriteRowAction` · `syncWeekAfterOwnWrite` · `clearedDaysLine` · `withClearedDays`
- `admin-period-dates.js` — `addDays` · `isRestGap` · `fmtPeriodDate` · `fmtPeriodRange` · `formatDisplay` · `namedDays` · `keepWholeParts` · `keepWholeHtml` · `retryButtonHtml` · `receiptListNode`
- `admin-period-delete.js` — `createPeriodDelete`
- `admin-range-booking.js` — `createRangeBookingSection`
- `admin-rangepicker.js` — `getDateRange` · `buildRangePicker`
- `admin-save-receipt.js` — `dayWords` · `changeWords` · `hiddenAbsenceWords` · `leftAloneWords` · `buildSaveReceipt`
- `admin-saved-changes-render.js` — `savedChangeCardHtml` · `unreadListHtml` · `emptyListHtml` · `listCountText` · `monthLabel`
- `admin-saved-changes.js` — `initSavedChanges` · `resetTableMemberFilter` · `renderTable`
- `admin-shift-rules.js` — `parseMinutes` · `effectiveEndMins` · `constrainingTime` · `checkShiftRules` · `weekStepTarget` · `weekStepAllowed` · `linkableDate` · `weekSunday` · `sameWeek` · `checkDayRules`
- `admin-shift-types.js` — `TYPES` · `PILL_TYPES` · `pillName` · `typePillHtml` · `WORKED_OVERRIDE_TYPES` · `rowValueText`
- `admin-sick.js` — `initSickSection`
- `admin-time-inputs.js` — `initTimeInputs`
- `admin-tips.js` — `CARD_TIPS`
- `admin-week-collect.js` — `USE_A_LEAVE_DAY` · `restDayWarning` · `REST_DAY_WAITING` · `restDayRefusal` · `collectWeekRows`
- `admin-week-editor.js` — `NOT_ON_ROSTER_LINE` · `initWeekEditor` · `_hasStagedEdits` · `resetStagedRows` · `shortWeekLabel` · `updateWeekNavLabel` · `buildWeekGridInto` · `renderWeekGrid` · `setSaveInFlight` · `isSaveInFlight` · `sendingDays` · `updateSaveBtn`
- `admin-week-head.js` — `initWeekHead` · `foldBulkBar`
- `admin-week-row-state.js` — `drawnRecords` · `drawnDays` · `rosteredWords` · `_syncOtherRdwWarn` · `_syncOtherSpareMode` · `_activateRow` · `_syncAlSwap` · `_syncOverwriteBadge` · `prefillRow` · `_deactivateRow` · `isStagedRow` · `readRowDraft` · `applyRowDraft` · `readWeekDraft` · `sendingEntries` · `keptWeekDraft` · `unsavedWeekDraft` · `applyWeekDraft`
- `admin-week-save-flow.js` — `createWeekSave`
- `admin-week-swipe.js` — `initAdminWeekSwipe`
- `al-allowance-figures.js` — `ALLOWANCE_YEARS` · `ALLOWANCE_MAX` · `allowanceDocId` · `allowanceRow` · `storedAllowance` · `setAllowanceFigures` · `withStoredAllowance` · `allowanceEntry` · `parseAllowanceEntry` · `undoAllowanceStep` · `clearAllowanceFigures`
- `al-allowance-read.js` — `ADMIN_YEARS` · `ALLOWANCES_CACHED` · `readAllowanceRows` · `loadAllowanceFigures`
- `al-allowance-state.js` — `ALLOWANCE_SAVE_WAIT_MS` · `scopeKey` · `createAllowanceKnowledge` · `allowanceState` · `allowanceHeld` · `readAllowances` · `whenAllowanceKnown` · `onAllowanceSettled` · `resetAllowanceKnowledge` · `allowanceSheetLine`
- `al-contract.js` — `allowanceRole` · `dispatcherBaseAL` · `dispatcherLieuDays` · `gradeAllowance` · `getALEntitlement`
- `al-entitlement.js` — `entitlementFor` · `allowanceSource` · `boxingDayLieuYear` · `boxingDayLieuIn` · `allowanceYearsReached` · `lowersAllowance` · `consumesEntitlement` · `SPARE_WEEK_MAX_DAYS` · `spareUnderneath` · `rosteredSpareDay` · `spareWeekDays` · `costsWithoutSpareCap` · `countedAlDates` · `alPosition` · `balanceFace` · `leaveYearChoices` · `dispatcherBreakdown` · `entitlementNote` · `winningEntriesOfType` · `isWorkingDate`
- `al-leave-compare.js` — `DAY_STATES` · `NEEDS_A_LOOK` · `COUNT_KEYS` · `REMOVAL_VERDICTS` · `TIMED_SHIFT` · `leaveRecordability` · `removalVerdict` · `comparePerson` · `compareLeaveFile`
- `al-leave-file.js` — `LEAVE_FILE_FORMAT` · `LEAVE_FILE_VERSION` · `LEAVE_FILE_MAX_AGE_DAYS` · `LEAVE_FILE_MAX_BYTES` · `GRADES` · `FOUND_IN` · `NOT_IMPORTED_REASONS` · `canonicalJson` · `leaveFileDigest` · `sealLeaveFile` · `isRealIsoDate` · `isSundayIso` · `isChristmasIso` · `leaveFileAgeDays` · `londonDayOf` · `usedRow` · `personSums` · `readLeaveFile` · `validateLeaveFile` · `describeRefusal`
- `al-leave-log.js` — `LOG_MAX_DAYS` · `LOG_MAX_ALLOWANCES` · `HELD_STATES` · `uploadLogYears` · `oldestKeptLogYear` · `logBegan` · `judgeUploads` · `logCounts` · `changedDays` · `logLists` · `landedAllowances` · `landedWrites` · `logFields` · `planUndo`
- `al-leave-plan.js` — `oldestSaveableYear` · `ANSWERS` · `ABSENCE_ANSWERS` · `SHIFT_ANSWERS` · `REPLACED_ANSWERS` · `ANSWERS_BY_KIND` · `LEAVE_TYPE` · `SHIFT_TYPE` · `dayKey` · `parseDayKey` · `writableDate` · `removableDate` · `questionsFor` · `questionKinds` · `carryAnswers` · `isReplacedQuestion` · `isAbsenceQuestion` · `isShiftQuestion` · `planPerson` · `writesFor` · `saveParts` · `saveTotals` · `recordsAfter` · `saveRefusal`
- `al-leave-save.js` — `CACHED_READ` · `readMemberRecords` · `readUploadLogs` · `STORE_UNLOADED` · `LOG_UNREAD` · `preloadSaveStore` · `saveLeavePlans` · `newUploadLogId` · `writeUploadLog` · `pruneUploadLogs` · `undoUpload`
- `al-leave-words.js` — `dayLabel` · `sheetWords` · `patternWords` · `drawnWords` · `appWords` · `figuresLine` · `personNotes` · `chipsFor` · `totalsEntries` · `reasonWords` · `CARD_WORDS` · `REMOVAL_WORDS` · `ROSTER_WEEK_ASKED` · `removalNote` · `REMOVAL_CHECK_ONLY` · `ASKED_CHECK_ONLY` · `SWAP_CHECK_ONLY` · `NEWER_NOT_ASKED` · `REPLACED_CHECK_ONLY` · `beyondHeadWords` · `checkedWords` · `overallWords` · `oldWords` · `unplacedWords` · `appOnlyWords` · `moreDaysWords` · `notComparedWords` · `ageWords` · `SAVE_WORDS` · `questionWords` · `absenceQuestionWords` · `shiftQuestionWords` · `replacedQuestionWords` · `confirmWords` · `afterWords` · `stillDiffersWords` · `unansweredWords` · `saveButtonWords` · `allowanceSetWords` · `answeredNoWords` · `savingWords` · `refusalWords` · `savedCounts` · `receiptWords` · `saveReceipt` · `leftFreeWords` · `keptAbsenceWords` · `keptShiftWords` · `keptReplacedWords` · `lastSaveWords` · `undoConfirmWords` · `undoneWords`
- `al-swapped-days.js` — `swapDecisionDates` · `restDayLeaveDates` · `replacedTypeForSwap` · `replacedTypeOnWrite` · `absenceHiddenDates` · `rangeWriteDates`
- `analytics-client.js` — `refuseCachedRead` · `buildAnalyticsClient`
- `auth-identity.js` — `normaliseSurname` · `nameToEmail` · `surnamePassword` · `credentialCandidatesFor` · `isPasswordMigrated` · `MIN_PASSWORD_LENGTH` · `validateNewPassword` · `newPasswordProblemField` · `passwordChangeFailure` · `isCredentialRejection` · `sessionPredatesReset` · `resetAtFromRestDoc` · `isRestThrottled` · `isRestCredentialRejection`
- `auth-policy.js` — `DECISIONS` · `PAGE_POLICIES` · `requirePageAuth` · `rolesFor` · `canOpenNewlink` · `canOpenSelector` · `navGatesFor` · `linkDesignerEnabled` · `requirePage`
- `auth-state-core.js` — `AUTH_STATUSES` · `INITIAL_STATE` · `reduceAuthState`
- `auth-state.js` — `getAuthSnapshot` · `dispatchAuth` · `_resetAuthStateForTest`
- `calendar-about.js` — `calendarShownLine` · `initCalendarAbout` · `initTeamTips`
- `calendar-access-core.js` — `noticeAudienceAllows` · `personalActionsAllowed` · `decideAccess` · `heldLockReason` · `noAnswerKind`
- `calendar-access-state.js` — `hasCalendarAccess` · `grantNumber` · `setCalendarAccess` · `onCalendarAccess`
- `calendar-access.js` — `calendarAccessReady` · `calendarAuthReady` · `_resetPageForTest` · `getAccessType` · `finishSignIn` · `handleAccessLost` · `initCalendarAccess`
- `calendar-al-lightbox.js` — `initCalendarLightboxes`
- `calendar-app.js` — none
- `calendar-data-state.js` — `noteKnowledge` · `noteCheckFailed` · `STALE_MONTH_MS` · `forget` · `knowledgeOf` · `worstKnowledge` · `decideDisplay` · `showsRoster`
- `calendar-day-sheet.js` — `SHEET_GAP_PX` · `liftFor` · `liftDayAboveSheet` · `daySheetKind`
- `calendar-doc-access.js` — `hasDocumentAccess` · `onDocumentAccess` · `documentAccess` · `_clearDocumentSubscribersForTests`
- `calendar-doc-viewer.js` — `initDocViewer`
- `calendar-drawer.js` — `calendarDrawerOptions` · `wireCalendarDrawer` · `rewireCalendarDrawer`
- `calendar-first-grant.js` — `createFirstGrant`
- `calendar-huddle-viewer.js` — `wrapTables` · `initHuddleViewer`
- `calendar-initial-fetch.js` — `initInitialFetch`
- `calendar-keyboard.js` — `initCalendarTooltip` · `initCalendarKeyboard` · `initCalendarShortcuts`
- `calendar-legend.js` — `legendVisibility` · `onDispatcherRosterIn` · `legendShown` · `createLegend`
- `calendar-lock-cards.js` — `initLockCards` · `hideLockPanel` · `signInInFlight` · `afterSignInSettles` · `dismissSignInForm` · `showSignInPanel` · `SIGN_IN_UNAVAILABLE_LINE` · `NO_CONNECTION_TITLE` · `NO_CONNECTION_LINE` · `STILL_NO_CONNECTION_TITLE` · `STILL_NO_CONNECTION_LINE` · `STILL_CONNECTING_TITLE` · `STILL_CONNECTING_LINE` · `STILL_CONNECTING_AGAIN_LINE` · `noConnectionWords` · `NO_CONNECTION_RETRY_MS` · `showNoConnectionPanel` · `showMemberPanel`
- `calendar-lock-slot.js` — `mountLockCard` · `unmountLockCard` · `snapshotInSlot` · `lockCardId` · `armSkeleton` · `showBootSkeleton` · `setWorkspaceHidden`
- `calendar-member-messages.js` — `staleMemberLine` · `showStaleMemberBanner` · `showFirstRunPrompt`
- `calendar-member.js` — `takeStaleMemberName` · `getDefaultMemberIndex` · `isFirstRun` · `getSelectedMemberIndex` · `rebaseSelectionOnSignIn` · `_resetSelectionFallbackForTest` · `saveSelectedMember` · `populateTeamMemberDropdown` · `getCurrentMember` · `validateTeamMembers`
- `calendar-month-head.js` — `ghost` · `fillHeading` · `placeMonthControls` · `nameTheCopy` · `stackNameLines` · `initMonthHeads`
- `calendar-month-jump.js` — `initMonthJump`
- `calendar-month-nav.js` — `monthAtBoundary` · `adminDateFor` · `updateNavButtonState` · `paintEndButton` · `pulseToday` · `announceMonthChange`
- `calendar-notices.js` — `readNoticeAgain` · `SEASON_NOTICES` · `HISTORY_NOTICES` · `initCalendarNotices`
- `calendar-notif-prompt.js` — `initNotifPrompt`
- `calendar-overrides.js` — `SERVED_FROM_CACHE` · `READ_SUPERSEDED` · `rosterOverridesCache` · `hasOverrideAccess` · `setOverrideAccessLostHandler` · `_initialFetchInProgress` · `setInitialFetchInProgress` · `addFetchedMonths` · `clearFetchedMonth` · `releaseFirstLoadMonths` · `monthAnsweredAt` · `releaseStaleMonths` · `oweRecheck` · `monthKey` · `issueReadTicket` · `answerStillWanted` · `_monthSlices` · `fetchOverridesForRange` · `fetchOverridesForRangeFromCache` · `ensureOverridesCached` · `getShiftTypesInMonth`
- `calendar-own-copy.js` — `ownCopyWindow` · `ownMonthsToStore` · `createOwnCopy`
- `calendar-redraw.js` — `GESTURE_POLL_MS` · `START_STAGES` · `createRedrawScheduler`
- `calendar-renderer.js` — `dayMarkers` · `weekContext` · `createCalendarHeader` · `dayCellParts` · `dayCellName` · `createDayCell` · `cellFace` · `drawCellFace` · `getSwipeDirection` · `RENDER_FAILED_WORDS` · `buildRenderErrorPanel` · `setSnapshotSource` · `monthOnScreen` · `buildCalendarContainer` · `rovingCellFor`
- `calendar-snapshot.js` — `MAX_AGE_MS` · `MONTHS_BEFORE` · `MONTHS_AFTER` · `inWindow` · `clearSnapshot` · `readSnapshot` · `readLeaveBalance` · `saveLeaveBalance` · `sweepRetiredLeaveKeys` · `snapshotMonth` · `saveSnapshotMonths`
- `calendar-state.js` — `BROWSED_MONTH_KEPT_MS` · `getDisplayMonth` · `getDisplayYear` · `setDisplayMonth` · `setDisplayYear` · `changeDisplay` · `addMonths` · `watchLocalDate` · `persistViewedMonth`
- `calendar-swipe-hint.js` — `initSwipeHint` · `dismissSwipeHint`
- `calendar-swipe.js` — `isSwipeCooldown` · `isSwipeGestureActive` · `abandonPendingGesture` · `initSwipeHandler`
- `calendar-team-chrome.js` — `applyTeamViewChrome`
- `calendar-team-onwith.js` — `dayOf` · `cardDate` · `isPastDay` · `ONWITH_WEEKS_AHEAD` · `lastOfferedDay` · `onWithOffered` · `colleaguesOf` · `rolesInOrder` · `noOverlapWords` · `buildOnWithCard`
- `calendar-team-view.js` — `initTeamView`
- `calendar-team-week.js` — `getSunday` · `weekStartForMonth` · `weekAfterDateChange` · `getTeamWeekDates` · `formatTeamWeekLabel`
- `calendar-tips.js` — `CARD_TIPS`
- `card-collapse.js` — `initCardCollapse` · `openCard` · `openCardNamedByHash`
- `christmas-leave.js` — `CHRISTMAS_LEAVE_FROM_YEAR` · `isChristmasLeaveDay` · `isChristmasDueByPattern` · `isChristmasClosureDate` · `isUncountedChristmasLeave` · `allowanceForBoxingDay` · `boxingDayForAllowance` · `allowanceYearsOf` · `boxingDayLieuDays` · `resolveDayShift` · `dayKindOn` · `christmasLeaveDates` · `christmasLeaveByYear` · `christmasDueLine` · `christmasLeaveLine`
- `claim-retry.js` — `isClaimRetryable` · `isAccessFailure` · `runWithClaimRetry` · `* from ./write-gate.js` · `* from ./own-writes.js` · `NO_SERVER_CODES` · `saveFailureMessage` · `failureAdvice` · `writeFailureLine` · `abandonOnSignOut` · `runWatchedClaimRetry` · `watchIdentityLoss`
- `client-errors.js` — `shouldReport` · `CLIENT_ERROR_RETENTION_MS` · `isResolvedErrorExpired` · `expiredResolvedIds` · `orderClientErrors` · `DIAGNOSTIC_PREFIX` · `isDiagnosticEntry` · `capUnresolvedErrors` · `groupClientErrors` · `groupSeenLine` · `isMidLoadUpdateError` · `errorContext` · `parseErrorContext` · `errorPageId` · `deviceLabel`
- `clock-input.js` — `isClockTime` · `formatClockInput` · `finaliseClockInput` · `noteClockBoxBefore` · `shapeClockBox` · `shapeClockBoxInPlace` · `settleClockBox` · `clockTextStatus` · `readClockBox` · `timePairError` · `composeTimedValue`
- `date-format.js` — `DAY_NAMES` · `DAY_NAMES_FULL` · `MONTH_ABB` · `MONTH_NAMES` · `NO_DATE` · `formatDayMonth` · `formatDayMonthYear` · `formatWeekdayDate` · `printedStamp` · `londonClock` · `formatClock` · `londonDate` · `formatISO` · `parseISODate` · `isSunday` · `isSameDay`
- `date-picker.js` — `monthCells` · `openDatePicker` · `initDatePickers`
- `display-mode.js` — `isStandalone` · `isIOS`
- `doc-dates.js` — `DOC_DATE_KEYS` · `recordDocDate` · `noteUploaded` · `HUDDLE_NEXT_DAY_FROM_HOUR` · `HUDDLE_FLOW_UPLOADER` · `huddleForDate` · `huddleReplaceQuestion` · `docDate` · `HUDDLE_FORM_KEY` · `recordHuddleForm` · `huddleOpensAsFile` · `docDateLabel` · `checkLatest`
- `doc-retention.js` — `pruneOldDocs`
- `doc-upload.js` — `MAX_UPLOAD_MB` · `docUploadInFlight` · `isPdfFile` · `isDocxFile` · `initDocUploadCard`
- `doc-viewer-common.js` — `SAVED_COPY_WORDS` · `savedCopyNote` · `takeCarriedTap` · `carryTapAcrossUnload` · `consumeHashEntry`
- `document-url.js` — `DOCUMENT_URL_ENDPOINT` · `DOCUMENT_URL_TIMEOUT_MS` · `requestSignedDocumentUrl`
- `documents-client.js` — `assertFileSignature` · `buildDocumentClient`
- `drawer-drag.js` — `DRAWER_SLOP_PX` · `drawerGesture` · `drawerDragOutcome` · `wireDrawerDrag`
- `email-utils.js` — `isValidEmail` · `CONTACT_EMAIL_MAX` · `isChilternWorkEmail` · `emailMayBeAnyDomain` · `contactEmailProblem` · `workEmailLocalPart` · `workEmailFrom`
- `error-reporter.js` — `MAX_ERRORS_PER_LOAD` · `ERROR_LIMIT_MESSAGE` · `initErrorReporter` · `_resetReporterForTest`
- `feedback-line.js` — `holdFeedback` · `fadeFeedback`
- `festive.js` — `FESTIVE_FROM` · `FESTIVE_UNTIL` · `londonDayKey` · `isFestive` · `markFestive`
- `fetch-timeout.js` — `FETCH_TIMEOUT_CODE` · `FETCH_ABORTED_CODE` · `DEFAULT_FETCH_TIMEOUT_MS` · `fetchWithTimeout` · `fetchBytesWhileArriving` · `isFetchTimeout` · `isFetchAborted` · `serverRefusal`
- `fip-guide.js` — none
- `firebase-client.js` — `db` · `collection` · `query` · `where` · `orderBy` · `limit` · `getDocs` · `getDocsFromCache` · `getDoc` · `getDocFromCache` · `onSnapshot` · `addDoc` · `setDoc` · `deleteDoc` · `doc` · `serverTimestamp` · `writeBatch` · `runTransaction` · `deleteField` · `COLLECTIONS` · `isSafeStorageUrl` · `resolveDocumentOpenUrl` · `auth` · `authBootstrap` · `authReady` · `currentUserAfterBoot` · `signInWithEmailAndPassword` · `signOut` · `onAuthStateChanged` · `withClaimRetry` · `writeWithClaimRetry` · `whenOwnWritesSent` · `whenOwnWritesSentFor` · `normaliseSurname` · `nameToEmail` · `uploadHuddle` · `uploadCircular` · `uploadNewsletter` · `getLatestCircular` · `getLatestNewsletter` · `getLatestHuddle` · `getHuddleFiledOn` · `subscribeToLatestHuddle` · `currentAuthUid` · `savePushSubscription` · `deletePushSubscription` · `getStaffContact` · `saveStaffContact` · `deleteStaffContact` · `getAllStaffContacts` · `getPasswordStatus` · `probeResetAtMs` · `savePasswordSetAt` · `getAllPasswordStatus` · `reauthenticateWithPassword` · `changeOwnPassword` · `resetMemberPassword` · `getAccountSetupGaps` · `requestPasswordReset` · `fetchSignedDocumentUrl` · `getSignInStats` · `getResetRequests` · `clearResetRequest` · `logClientError` · `getClientErrors` · `resolveClientError` · `recordPageView` · `recordActiveAccount` · `recordPerfSample` · `getPerfStats` · `getUsageStats`
- `function-url.js` — `FUNCTIONS_BASE` · `functionUrl`
- `glossary.js` — `GLOSSARY_GROUPS` · `GLOSSARY` · `glossaryLabel` · `GLOSSARY_TITLE` · `mentionsGlossaryTerm`
- `guide-back.js` — none
- `guide-chips.js` — none
- `guide-index.js` — `GUIDE_INDEX`
- `guide-print.js` — none
- `guide-search.js` — `foldWords` · `tokeniseText` · `searchGuideIndex`
- `html-utils.js` — `escapeHtml`
- `huddle-table-grid.js` — `firstColumnMask`
- `huddle.js` — `initHuddleUpload`
- `install-prompt.js` — `installRoute` · `promptInstall` · `yieldToInstallNotice` · `releaseInstallNoticeYield` · `retireInstallStrip` · `installNoticeHasTheVisit` · `initInstallPrompt`
- `last-error.js` — `noteLastError` · `lastErrorLine` · `_resetLastErrorForTest`
- `leave-year.js` — `LEAVE_YEAR_CHOICE` · `LEAVE_YEAR_FROM` · `leaveYearChoiceEnabled` · `isValidLeaveYear` · `carriedFrom` · `leaveYearOf` · `nextLeaveYear` · `canChooseLeaveYear` · `offeredJanuaries` · `carryLine`
- `legacy-redirect.js` — none
- `link-designer-action-words.js` — `QUEUED_SAVE` · `REFUSED_SAVE` · `LOAD_FAILED_NO_MAKE` · `stillMakingLine` · `madeNotOpenedLine` · `proposalInPlaceLine` · `oldLengthBinLine` · `overwriteQuestion` · `deletedElsewhereQuestion` · `keepBothQuestion` · `UPDATE_RELOAD_QUESTION` · `saveCopyQuestion` · `deleteQuestion` · `underWayLine` · `stillSavingLine` · `notDeletedLine` · `editedWhileDeletedLine` · `stillOnScreenLine` · `NOT_SAVED_STILL_HERE` · `savedButLaterLine` · `notSavedMovedOnLine` · `queuedRefusedNotOpenLine` · `nameFirstSavePrompt`
- `link-designer-adjacency.js` — `OBJECTIVES` · `GENTLE_THRESHOLD_MINUTES` · `DEFAULT_BLOCK_TARGET` · `lineStartProfile` · `weekStep` · `breakLength` · `boundaryRest` · `blockRuns` · `blockExcess` · `spareSpread` · `longestRunFor` · `runExcess` · `scoreOrder` · `cost` · `reorderLines` · `applyOrder`
- `link-designer-analyse.js` — `readAgainstService` · `analyse`
- `link-designer-analysis.js` — `initLinksAnalysis`
- `link-designer-app.js` — `init`
- `link-designer-boot.js` — none
- `link-designer-brush-bar.js` — `brushTimes` · `brushSig` · `createBrushBar`
- `link-designer-build-button.js` — `STILL_LOADING` · `CHANGED_UNDER_QUESTION` · `BUILD_THREW` · `boxFigure` · `initBuildButton`
- `link-designer-build-press.js` — `overCapacityLine` · `refusalLine` · `buildConfirm` · `withSurplusLines` · `createBuildCounter` · `builtStatusLine`
- `link-designer-compare-analysis.js` — `compareDesigns`
- `link-designer-compare.js` — `COMPARE_ACTIVE_FALLBACK` · `compareChipsHtml` · `initLinksCompare`
- `link-designer-concurrency.js` — `conflictOf` · `baselineAfterWrite` · `baselineAfterCommit` · `baselineFromEntry` · `nextRevision` · `canAdvanceBaseline` · `listRowSig` · `mergeListAnswer`
- `link-designer-default-targets.js` — `DEFAULT_COVER_WEEKS` · `OPENING_TURNS` · `CLOSING_TURNS` · `EVENING_TURNS_FROM_22` · `SATURDAY_CLOSING_TURNS` · `SATURDAY_TURNS` · `SUNDAY_TURNS` · `TARGET_DAYS_PER_WEEK` · `DEFAULT_SHIFT_TIMES` · `sameTargetTable` · `isSupersededMemory` · `buildDefaultTargets`
- `link-designer-deletion.js` — `isDeleted` · `deletedLabel` · `sortByDeleted` · `deleteOutcomeLine` · `renameRefusedLine`
- `link-designer-demand.js` — `DEC_2026_SOURCE` · `DEC_2026_MOVEMENTS` · `DEC_2026_DEMAND` · `demandAt` · `peakCars` · `demandBucket` · `peakHours` · `DAY_CLASSES` · `movementsOutside` · `dutySpans` · `summariseDemand` · `describeHours` · `describeMovements`
- `link-designer-design-doc.js` — `timeMs` · `saveWhenWords` · `LINK_26_FROM` · `PREVIOUS_LINK_LENGTH` · `isPre26Design` · `deepCopyPatterns` · `designFromDoc` · `binEntryFromDoc` · `docPayload` · `workingCopy` · `binEntryFrom` · `liveEntryFrom` · `recordSave` · `lastSavedLabel`
- `link-designer-design-header.js` — `toDate` · `lastSaveTime` · `groupDesigns` · `saveButtonLabel` · `statusCopy` · `whoCopy` · `proposeNewDesignName` · `createDesignHeader`
- `link-designer-design-library.js` — `createDesignLibrary`
- `link-designer-design-load.js` — `splitDesignDocs` · `binOldOnLoad` · `binOldOnRefresh` · `readCannotAnswer` · `byDesignName` · `designToOpen` · `emptyStateFor`
- `link-designer-design-naming.js` — `MAX_DESIGN_NAME` · `nameKey` · `nameConflict` · `checkName` · `checkDesignName` · `proposeCopyName`
- `link-designer-design-store.js` — `isOfflineFailure` · `createDesignStore`
- `link-designer-design.js` — `DAYS` · `DAY_SHORT` · `DAY_LONG` · `ROTATING_LINES` · `MIN_REST_MINUTES` · `SPARE_WORKED_DAYS` · `isCoverWeek` · `spareDrawsOnFour` · `DEFAULT_MAX_RUN` · `WEEKENDS_OFF_AIM_PCT` · `worstCaseWorkedRun` · `runLengthsWhere` · `isRest` · `highestStoredLine` · `workedRunLengths` · `classifyShift` · `normaliseCustomShift` · `canonicaliseShift` · `normalisePatterns` · `startMinutes` · `endMinutes` · `endMinutesAbs` · `dutyMinutes` · `CONTRACTED_HOURS_PER_WEEK` · `hmFromHours` · `hoursFigure` · `weeklyHours` · `lineTotals` · `calcCoverage` · `dayClass` · `DAY_CLASS_NAME` · `calcHourlyCoverage` · `restBetween` · `runDesignChecks`
- `link-designer-fatigue.js` — `isRest` · `isWorked` · `dutyMinutes` · `isEarlyStart` · `isVeryEarlyStart` · `coversNightWindow` · `toSequence` · `longestRunBetween48hBreaks` · `longestWorkedRun` · `longestRunOf` · `earlyBlocksWithShortRecovery` · `maxHoursInAny7Days` · `COVER_DUTY_MINUTES` · `NIGHT_FAMILY` · `COVER_DUTY_WORDS` · `worstHoursInAny7Days` · `startTimeJumps` · `rotationDirection` · `assessFatigue`
- `link-designer-generate.js` — `generatePatterns` · `WAVE_SPAN_MINUTES` · `targetExSundayMinutes` · `slotExSundayMinutes` · `groupIntoWaves` · `repairShortRest` · `generateLink`
- `link-designer-generator-targets.js` — `CUSTOM_SHIFT_PROMPT` · `customShiftRefusal` · `createTargetPanel`
- `link-designer-grid-cells.js` — `DAY_LABELS` · `shiftLabel` · `cellName` · `emptyPattern` · `isUnfilledPattern` · `cellAriaName` · `editCellHtml` · `compareCellHtml` · `coverCellsHtml`
- `link-designer-grid-input.js` — `cellAfterKey` · `createGridInput` · `trackPaintBarHeight`
- `link-designer-grid.js` — `CHANGED_UNDER_SHEET` · `GRID_HINTS` · `shiftOptionsHtml` · `totalCellsHtml` · `coverFootHtml` · `createDesignGrid`
- `link-designer-import.js` — `parseCell` · `parseGrid` · `parseDesignImport` · `summariseImport`
- `link-designer-limits.js` — `MAX_CONSECUTIVE_WORKED_DAYS` · `POLICY_SOURCE_CONFIRMED` · `LIMIT_CLAIM` · `CONTRACTED_DAYS_CEILING` · `contractedDaysPerYear` · `contractedDaysFromCounts` · `assessHardLimits`
- `link-designer-orientation.js` — `LINKS_APP_LABEL` · `initLinksAbout` · `initLinksWelcome`
- `link-designer-paused.js` — `PAUSED` · `startPaused` · `renderPaused`
- `link-designer-print-masthead.js` — `printMastheadHtml`
- `link-designer-print.js` — `createPrintPrep`
- `link-designer-proposals.js` — `PROPOSAL_PREFIX` · `PROPOSALS` · `proposalDisplayName` · `proposalsAtoZ` · `PROPOSAL_NAMES` · `isProposalId` · `proposalById` · `proposalCopyName`
- `link-designer-queued-saves.js` — `createQueuedSaves` · `refusedMakeLine` · `stillUnsaved`
- `link-designer-save-row.js` — `saveRowStatus` · `saveRowSays` · `emptyStateStatus` · `paintLastSaved`
- `link-designer-seed.js` — `rosterSeedLines` · `buildRosterTargets`
- `link-designer-shortlist.js` — `OLDER_BEFORE` · `LISTED_IN_DIALOG` · `isOlderDesign` · `olderDesigns` · `canKeepOnlyShortlist` · `keepOnlyShortlistMessage` · `keptOnlyShortlistLine`
- `link-designer-target-hours.js` — `assessTargetHours` · `targetHoursLines` · `targetProvenanceNote`
- `link-designer-target-sets-store.js` — `createTargetSetStore`
- `link-designer-target-sets.js` — `MAX_SET_NAME` · `MAX_SET_SLOTS` · `SPARE_WEEKS_CAP` · `targetSetProblem` · `isSetupShiftTime` · `targetSetFromDoc` · `targetSetPayload` · `canOverwriteTargetSet` · `describeSetState` · `sortTargetSets` · `describeSetList`
- `link-designer-tips.js` — `DEFAULT_TABLE_FIGURES` · `CARD_TIPS`
- `link-designer-today.js` — `shiftOptionLists` · `currentLinkBaseline`
- `link-designer-window-editor.js` — `createWindowEditor`
- `link-designer-window.js` — `DEFAULT_WINDOW` · `WINDOW_ROWS` · `windowMinutes` · `rowMinutes` · `canonicaliseWindowTime` · `isValidWindowRow` · `windowEditRefusal` · `normaliseWindow` · `windowForDay` · `isHourStaffed` · `heatSpan` · `formatWindow` · `windowsDiffer` · `isDefaultWindow`
- `link-designer-working-state.js` — `createWorkingState`
- `links-selector-app.js` — `init`
- `links-selector-boot.js` — none
- `links-selector-core.js` — `STARTS` · `FIRST_MONTH` · `LAST_MONTH` · `startDate` · `lineOn` · `dayOn` · `rosterDayOn` · `isCoverLine` · `lineOptions` · `monthLines` · `shiftTypesInMonth` · `tableRows` · `shiftTypesInYear` · `countedDates` · `dayKind` · `dayTotals` · `totalsWords` · `totalsRows` · `hasBlankDays` · `inRange` · `openingMonth` · `initialChoice` · `ignoredWords` · `refusalWords` · `VIEW_PARAM` · `MONTH_VIEW` · `YEAR_VIEW` · `MINE_VIEW` · `MONTH_PARAM` · `monthParam` · `parseMonthParam` · `choiceQuery`
- `links-selector-render.js` — `buildSelectorMonth` · `buildSelectorTable` · `buildSelectorYear`
- `links-selector-tips.js` — `CARD_TIPS`
- `login-core.js` — `SIGN_IN_GIVE_UP_MS` · `runNamedSignIn` · `isAboutLinkAllowed` · `resetRequestFailureLine` · `holdPasswordMarker` · `releasePasswordMarker` · `SHARED_SCREEN` · `signInAboutFor`
- `login-markup.js` — `RESET_BTN_LABEL` · `overlayHtml`
- `login-overlay.js` — `runNamedSignIn` · `isAboutLinkAllowed` · `resetRequestFailureLine` · `signInDeps` · `dismissLoginOverlay` · `initLoginOverlay`
- `ls.js` — `lsGet` · `lsSet` · `lsDel` · `lsSetVerified` · `lsMove` · `lsDelVerified` · `lsGetChecked` · `lsSetBothVerified` · `lsAvailable` · `lsKeys` · `lsKeysChecked` · `requestPersistentStorage`
- `mirror-gate.js` — none
- `mirror-move-words.js` — `MAIN_ADDRESS`
- `nav-bell.js` — `wireNavBell`
- `nav-destinations.js` — `NAV_PAGES` · `pageName` · `NAV_INFORMATION` · `NAV_LIVE_TRAINS` · `NAV_GUIDES` · `SECTION_MODS` · `PILL_GATES` · `visiblePills`
- `nav-drawer-lightboxes.js` — `FOCUS_DELAY_MS` · `createDrawerLightboxes`
- `nav-guide-fold.js` — `wireGuideFold`
- `nav-guide-search.js` — `searchStatusText` · `initGuideSearch`
- `nav-latest-doc.js` — `createLatestDocOpener`
- `nav-panel-markup.js` — `injectNavPanel`
- `nav-panel.js` — `resetNavPanel` · `initNavPanel`
- `nav-rail.js` — `isNavRail` · `setNavRail`
- `newlink-app.js` — `init`
- `newlink-boot.js` — none
- `newlink-config.js` — `START_DAY` · `START_DAY_CONFIRMED` · `STARTS` · `startQualifier` · `TIMETABLE_STARTS` · `CONTACT` · `CONTACT_ROLE` · `CHOSEN` · `pageLine` · `FOR_WHOM` · `chosenProposal` · `AUDIENCE` · `audienceNames` · `PACK_BASE`
- `newlink-data.js` — `COLUMNS` · `GAINS` · `COSTS` · `DIFFERS` · `DIFFER_RULE` · `PERSONAS` · `NOTES` · `PACK`
- `newlink-render.js` — `SELECTOR_URL` · `selectorHref` · `designName` · `aToZ` · `FOR_ALL_THREE` · `startsWords` · `linkStarted` · `weeksHint` · `renderStatus` · `renderList` · `renderCommon` · `renderDiffers` · `ifYou` · `renderFigures` · `figuresKey` · `renderPersonas` · `renderPersonaChips` · `dutyKind` · `renderWeeks` · `renderAllWeeks` · `renderWeeksKey` · `renderWeeksTabs` · `fileRow` · `renderPack` · `glanceFile` · `personaStatus` · `weeksStatus` · `weeksTitle`
- `newlink-tips.js` — `CARD_TIPS`
- `newsletter-recency.js` — `NEWSLETTER_RECENT_DAYS` · `NEWSLETTER_LATEST_KEY` · `isRecentIssue` · `latestNewsletterDate` · `newsletterInMenu` · `recordLatestNewsletter` · `DOC_DATES_CHANGED` · `announceDocDates`
- `notice-archive.js` — `noticeDateInFull` · `isNoticeExpired` · `archiveNotice` · `reviseArchivedNotice` · `readArchivedNotices` · `READ_AGAIN_IDS` · `noticeReadsAgain` · `READ_AGAIN_PARAM` · `readAgainHref`
- `notice-photo-viewer.js` — `initNoticePhotoViewer`
- `notif-card-core.js` — `homeScreenLabel` · `punctuateKinds` · `STILL_ASKING_LINE` · `ENABLE_FAILED_LINE` · `MIRROR_OFF_LINE` · `notifCardWords`
- `notif-card.js` — `initNotificationsCard`
- `notif.js` — `notifOffByChoice` · `isIOS` · `isStandalonePWA` · `onPagesMirror` · `notifSupported` · `getNotifState` · `peekNotifState` · `enableNotifications` · `disableNotifications` · `releaseDevicePush`
- `number-utils.js` — `parseSmartFloat` · `moneyTextReads` · `moneyTextComplete` · `parseSmartFloatOrNull`
- `operations-account-row.js` — `createRowLedger` · `say` · `sayEmail` · `sayReset` · `sayRemove` · `paintReset` · `paintRemove` · `buildAccountRow`
- `operations-account-setup.js` — `initAuthSetup`
- `operations-accounts.js` — `initAccountStatus` · `createResetRequests`
- `operations-al-save.js` — `alSaveWorking` · `alSaveUnsaved` · `forgetReview` · `el` · `finishPendingLog` · `createReview`
- `operations-al-sheet.js` — `sheetAllowanceYears` · `alSheetBusy` · `alSheetUnsaved` · `initAlSheetCard`
- `operations-app.js` — `init`
- `operations-attention.js` — `ATTENTION_CATALOGUE` · `attentionBadge` · `buildAttentionItems` · `allClear` · `reportLoginAccounts` · `withdrawLoginAccounts` · `createAttentionStrip`
- `operations-boot.js` — none
- `operations-doc-links.js` — `ROTATE_LINKS_URL` · `docLinksRequestInFlight` · `requestLinkRotation` · `describePreview` · `describeResult` · `checkFailure` · `runFailure` · `initDocLinksCard`
- `operations-doc-uploads.js` — `initDocumentUploadCards`
- `operations-errors.js` — `initErrorLog` · `errorChipText` · `resolvedLine`
- `operations-reports.js` — `PRIVACY_FOOTER` · `PAGE_META` · `OPEN_META` · `metaFor` · `reportHeading` · `staffPageIds` · `popularityRows` · `cardLoadError` · `monthToggle` · `monthLabel` · `relativeTime`
- `operations-reset.js` — `LOST_PHONE` · `resetQuestion` · `isMarkup` · `endpointSentence` · `resetFailure` · `resetOutcome`
- `operations-roster-upload.js` — `shiftValueToOverrideType` · `isZeroLengthRange` · `computeCellStates` · `rosterUploadWork` · `MAX_ROSTER_PDF_MB` · `PARSE_ABORT_MS` · `PARSE_EXPECTED_MS` · `parseFailureLine` · `statusFailureLine` · `shiftDisplay` · `manualShiftDisplay` · `_saveOverrideBatches` · `fetchOverridesForWeek` · `initRosterUpload`
- `operations-speed.js` — `initPageSpeedCard`
- `operations-status-chips.js` — `DOC_CHIP_IDS` · `ACCOUNTS_CHIP_ID` · `circularWeekStart` · `docChip` · `accountsChip` · `initStatusChips`
- `operations-tips.js` — `NEWSLETTER_CARD` · `CARD_TIPS`
- `operations-usage.js` — `initUsageCard`
- `other-day.js` — `isRestShift` · `OTHER_FLAVOURS` · `OTHER_RDW_DEFAULT_MINS` · `OTHER_DAY_KINDS` · `isOtherValue` · `parseOtherValue` · `composeOtherValue` · `resolveOtherPay`
- `overflow-hint.js` — `watchOverflowHint`
- `overlay-fade.js` — `fadeOutOverlay`
- `overlay-focus.js` — `trapFocus` · `_zOf` · `_highestOpenLayer` · `_guardFocus`
- `overlay-history.js` — `_pushOverlayState` · `_isTopOverlay` · `_clearOverlayHistory` · `registerPopInterceptor` · `suppressNextPop` · `whenHistorySettled` · `followLinkOutOf`
- `overlay-panel-scroll.js` — `watchScrollFade` · `pinCloseButton`
- `overlay.js` — `initCardCollapse` · `openCardNamedByHash` · `_pushOverlayState` · `_isTopOverlay` · `_clearOverlayHistory` · `registerPopInterceptor` · `suppressNextPop` · `whenHistorySettled` · `followLinkOutOf` · `trapFocus` · `watchScrollFade` · `pinCloseButton` · `lockBodyScroll` · `unlockBodyScroll` · `openNoticeIfClear` · `dismissOverlay` · `closeOnBackdropTap` · `createLightbox` · `confirmDialog` · `confirmWithOption` · `promptDialog`
- `override-compare.js` — `sameOverrideRecord` · `keptRecord` · `sameKeptRecord` · `overrideFromSnapshot`
- `override-id.js` — `manualOverrideId`
- `override-utils.js` — `nextLeaveYear` · `isRestShift` · `OTHER_FLAVOURS` · `OTHER_RDW_DEFAULT_MINS` · `OTHER_DAY_KINDS` · `isOtherValue` · `parseOtherValue` · `composeOtherValue` · `resolveOtherPay` · `LEGACY_OVERRIDE_TYPES` · `CONTRACTED_WORK_TYPES` · `VOLUNTARY_WORK_TYPES` · `isContractedWorkOverride` · `contractEvidence` · `isOverrideDisplaySuppressed` · `isChristmasOrBoxingDay` · `christmasDayName` · `mergeBookedPeriods` · `tsToMillis` · `isBeforeMemberStart` · `toOverrideRecord` · `collectOverrideRecords` · `buildOverrideWrite` · `buildOverrideCacheRecord` · `nextReplacedType` · `shouldReplaceOverride` · `winnersByDate` · `withOutrankedManualCopies` · `reconcileRangeIntoCache` · `computePeriodDeleteIds` · `isTimeRange` · `findTimeRange` · `resolveEffectiveShift` · `hoursSlotTime` · `SUNDAY_FORBIDDEN_TYPES` · `isForbiddenOnSunday` · `manualCellValue` · `sundaySafeValue` · `chunkByWrites`
- `own-password.js` — `buildPasswordClient` · `SAVE_TIMEOUT_MS` · `withTimeout` · `settleOrTimeout` · `runPasswordSave`
- `own-writes.js` — `OWN_WRITES_WAIT_MS` · `ownWritesSent` · `recordsClearOfOwnWrites` · `ownWritesSentFor` · `watchOwnWritesWaits`
- `page-session.js` — `LEAVE_QUESTION` · `DISCARD_QUESTION` · `warnOnUnload` · `askBeforeLeavingByDrawer` · `leaveAfterAsking` · `reloadKeepingDraft` · `LEAVE_ANSWERED` · `keepDraftWhenHidden` · `onReturnToPage` · `askBeforeSignOut` · `signOutAndLeave` · `reloadIfRestoredForSomeoneElse` · `rebaseRestoreGuard` · `lateReloadAllowed` · `LATE_IDENTITY_NOTICE` · `LATE_RELOAD_GAP_MS` · `SIGNED_OUT_NOTICE` · `NO_CONNECTION_NOTICE` · `guardNamedSession`
- `page-start.js` — `startPage`
- `password-force.js` — `shouldForcePasswordSet` · `passwordStepMayBeDue` · `initPasswordForce`
- `pay-audience.js` — `pricedGradeOn` · `heldPricedGrade` · `payCalculatorPrices` · `sentPayReminder`
- `paycalc-app.js` — `init`
- `paycalc-backpay-accrual.js` — `paidInPeriodNum` · `awardWindow` · `_awardBackdateDate` · `awardWindowDays` · `awardWindowFactor` · `_accrueBackPayPeriod` · `accrueAwardWindow` · `awardLumpNonPremium`
- `paycalc-backpay-ledger.js` — `bpDifference` · `ledgerEstimate` · `renderBpLedger` · `bpTaxLineHtml` · `wireBpYtdLink`
- `paycalc-backpay-state.js` — `BP_FIELDS` · `readBpFields` · `bpFieldWrites` · `resolveAuthoritativeRates` · `blobFitsGrade` · `allRatesOnRecord` · `resolvePaidInPeriod` · `newerSaveAction`
- `paycalc-backpay.js` — `viewedAwardTaxYear` · `applyBpMode` · `prefillBackPay` · `restoreBpState` · `raiseByPercent` · `bpStoryHtml` · `calcBackPay` · `bpState` · `onBackPayChange` · `runCalcBackPay` · `applyBpRisePct` · `refreshBackPayCard` · `syncBackPayForViewedYear`
- `paycalc-boot.js` — none
- `paycalc-breakdown.js` — `taxCodeNotRecognised` · `fmtHrsMins` · `buildSummaryRows` · `buildLoanLines` · `ytdMisfitNote` · `buildBreakdownRows` · `notEnteredNames` · `notEnteredRow` · `breakdownRoundingNote` · `buildActualCheck` · `buildActualComparison` · `buildProvChips` · `buildBreakBar`
- `paycalc-calc.js` — `P_YR` · `RATE_125` · `RATE_150` · `RATE_300` · `TAX_YEARS` · `TAX_BY_YEAR` · `NI_BY_YEAR` · `SL_BY_YEAR` · `SCOTTISH_TAX_BY_YEAR` · `PENSION_STEPS` · `AWARD_RATES` · `GRADES` · `awardRatesFor` · `awardFromForYear` · `isPreAwardPeriod` · `getRateForPeriod` · `HPP_FRACTION` · `HPP_PERCENT` · `takeHomePay` · `calcBandedTax` · `ANCHOR_PNUM` · `offsetOf` · `pNumAt` · `firstPNumOf` · `lastPNumOf` · `getTaxYearForOffset` · `taxYearForPeriod` · `periodInTaxYear` · `getThresholds` · `getLondonAllowanceForPeriod` · `getPensionForPeriod` · `calcProRateFactor` · `proRateDays` · `capHours` · `computeGross` · `payslipGross` · `readTaxCode` · `YTD_FIT_TOLERANCE` · `computeTax` · `computeNI` · `computeSL` · `pricePayslip` · `takeHomeInputs`
- `paycalc-calculate.js` — `createCalculate`
- `paycalc-calendar-figures.js` — `UNSAVED_CLASS` · `unsavedCalendarFigures` · `unsavedCalendarCats` · `markUnsavedCalendarFigures` · `fillReceiptWords`
- `paycalc-card-inputs.js` — `wireBackPayInputs` · `wireHppInputs`
- `paycalc-check-evidence.js` — `checkEvidence`
- `paycalc-clear-confirm.js` — `createClearConfirm`
- `paycalc-disclosures.js` — `setDisclosure` · `toggleDisclosure` · `toggleHoursExtra` · `toggleHppNote` · `toggleBD` · `toggleBpBreakdown` · `toggleActualMore` · `toggleDisclaimer`
- `paycalc-fill-year.js` — `FETCH_TIMEOUT_MS` · `answerWithin` · `fillablePeriods` · `fillYearFromCalendar` · `fillYearReceipt`
- `paycalc-form-data.js` — `emptyPeriodData` · `syncNoSpecialTick` · `pensionToStore` · `readOtherAdj` · `readFormData` · `settingFieldsWrite` · `planSettingWrite` · `writeFormData`
- `paycalc-format.js` — `fdShort` · `fdLong` · `fdRange` · `estimated` · `fmt` · `fmtRate` · `fdList` · `clampMinute` · `minutesFieldText` · `decimalToHM` · `HM_PAIRS` · `HOURS_LABELS` · `hasSavedComparison` · `isDataEmpty`
- `paycalc-grade-setting.js` — `getGradeSetting` · `gradeSettingRead` · `gradeDaysFor` · `isPeriodPriced` · `unpricedLineFor` · `getContr` · `getLoggedMember` · `gradeToOffer` · `renderGradePrompt` · `saveGradeSetting` · `loadGradeSetting`
- `paycalc-grade.js` — `FROM_ROSTER` · `gradeDays` · `payslipPriced` · `byDays` · `settingFromLegacy` · `windowGrade` · `gradeSplitLine` · `rosterStretches` · `unpricedPayslipLine` · `rosterGradeLine` · `gradeChangeNote`
- `paycalc-help.js` — `HELP_CONTENT`
- `paycalc-hpp-card.js` — `HPP_BLOCKS` · `setHppFillReceipt` · `hppWorkSpan` · `hppWhenHtml` · `hppTileReading` · `renderHppLead` · `renderHppNext` · `toggleHppNext`
- `paycalc-hpp-confirm.js` — `commitHppActual` · `hppDifference` · `renderHppConfirm`
- `paycalc-hpp-reads.js` — `resolveHppForPeriod` · `readPayslipHpp` · `_decodeHours` · `savedPeriodPension` · `_varPayForPeriod` · `readHppState` · `_hoursEstimate` · `estimateToStore` · `priorHppToStore` · `premiumStillToEstimate` · `_typedByMember` · `_sourceOf`
- `paycalc-hpp-schedule.js` — `periodsInTaxYear` · `januaryPayslipInTaxYear` · `hppPayslipForTaxYear` · `hppTaxYearForPayslip` · `hppPaidInTaxYear` · `HPP_LEAD_HOLD_PAYSLIPS` · `hppLeadTaxYear`
- `paycalc-hpp.js` — `hppFromYtdTaxable` · `knownYtdLumps` · `hppFigureFor` · `keepYearFigure` · `hppLeadYear` · `hppBlockYear` · `applyHppMode` · `saveHppState` · `restoreHppState` · `calcHPP`
- `paycalc-inputs.js` — `numVal` · `pctVal` · `intVal` · `hoursTextReads` · `HOURS_UNREADABLE` · `hoursTextToHM` · `hmPair` · `hhmmDec` · `clampMins` · `_decHintEl` · `decimalHoursText` · `decPreview` · `paintTaxCodeWarning` · `paintHoursWarning` · `MONEY_BOXES` · `MONEY_UNREADABLE` · `MONEY_LEFT_ATTR` · `moneyBoxUnread` · `wireMoneyBoxesLeft` · `paintMoneyWarning` · `commitFocusedField` · `wireIosTap`
- `paycalc-inventory.js` — `KEY_KINDS` · `isSavedPeriodShape` · `classifyPayKey` · `describePayKey` · `inventoryOf` · `damagedEntries` · `inventoryLines` · `inventorySummary`
- `paycalc-lightboxes.js` — `initPaycalcAbout` · `initPaycalcLightboxes`
- `paycalc-lumps-coming.js` — `COMING_BEFORE` · `COMING_LABEL` · `lumpsComing` · `comingRowsHtml` · `ytdNudgeLump`
- `paycalc-migrations.js` — `PAY_DATA_GENERATION` · `memberSlug` · `keyOwnerSlug` · `pcPrefix` · `SK` · `setPaycalcNamespace` · `periodKey` · `parseSavedPeriod` · `readSavedPeriod` · `hppEstKey` · `hppActualKey` · `hppIncKey` · `hppModeKey` · `bpKey` · `ytdPayKey` · `ytdSrcKey` · `ytdTaxKey` · `NOTICE_HPP_KEY` · `isActualsDev` · `readPayslipActuals` · `writePayslipActuals` · `clearPayslipActuals` · `DEVICE_KEYS` · `RETIRED_DEVICE_KEYS` · `hasPendingLegacyMigration` · `resolveLegacyMigration` · `runMigrations`
- `paycalc-money-banner.js` — `backPayBannerCopy` · `hppBannerCopy` · `paintBanner` · `paintComing` · `wireBannerTicks`
- `paycalc-payslip-header.js` — `paintPayslipHeader` · `buildTyTabs` · `stampPaycalcPrintLine` · `periodFace` · `drawNowDot`
- `paycalc-pension.js` — `parsePensionTimeline` · `serialisePensionTimeline` · `isOptedOutAt` · `withPensionChange` · `withOptOutStartAt` · `withRejoinAt` · `optOutStartsAt` · `migrateLegacyOptOut`
- `paycalc-period-merge.js` — `PERIOD_UNITS` · `planPeriodSave` · `formChangedSince` · `fieldsOfUnits` · `unitValueText` · `periodSaveQuestion`
- `paycalc-periods.js` — `CONFIG` · `getPeriods` · `periodByNum` · `payslipPeriodNum` · `computeEarliestVisiblePNum` · `payslipsShownTo` · `setEarliestVisiblePeriod` · `getEarliestVisiblePNum` · `visiblePeriods` · `isTaxYearVisible` · `todaysPeriodNum` · `currentPeriodNum` · `viewedPeriod` · `hasBoxingDay` · `bhsForYear` · `hasBankHoliday` · `CONDITIONAL_ROWS` · `updateBhRows` · `_setSelectPeriod` · `appendPayslipOptions` · `offerRecordedPayslip` · `periodLinkMissNote` · `periodPaidInMonth` · `buildPeriodSelect` · `payslipMayBeInHand` · `ytdSourceOffered` · `ytdAutoSource` · `ytdSourceToStamp` · `YTD_SRC_EARLY` · `ytdSourceAfterRetype` · `ytdAnchorStatus` · `buildYtdSourceSelect` · `buildBackPayPeriodSelect` · `updateTyTabs` · `taxYearTabTarget` · `todaysVisiblePeriodNum` · `jumpToTaxYear` · `prevPeriod` · `nextPeriod` · `ytdUpdateFrom`
- `paycalc-result-headline.js` — `headlineLabels` · `renderResultHeadline` · `renderUnpricedPayslip` · `renderActualCheck` · `wireActualCheckSpeech` · `renderYtdLine` · `wireYtdLine`
- `paycalc-role-card.js` — `PAYCALC_GUIDE_URL` · `unsupportedRoleCopy` · `paintRoleCard` · `PAYCALC_SIGN_IN_ABOUT`
- `paycalc-roster-hint.js` — `_confBadge` · `snapKey` · `recordCalendarFigures` · `_restoreRosterSuggested` · `updateRosterHint` · `updateJoinerNotice` · `toggleRosterDays` · `clearRosterSuggestedAll` · `_applyRosterSuggestion` · `fillCategoryFromRoster` · `refreshFromCalendarInBackground` · `fillFromRoster`
- `paycalc-roster-suggestions.js` — `_setOverridesForTest` · `_addBhDateForTest` · `_removeBhDateForTest` · `resetOverrides` · `getOverridesFetchState` · `fetchOverridesForPeriod` · `getRosterSuggestion`
- `paycalc-save-line.js` — `saveStatusWords` · `settingsReread` · `createSaveLine`
- `paycalc-settings.js` — `getLoggedMember` · `isPeriodPriced` · `unpricedLineFor` · `getEffectiveContr` · `getProRateFactor` · `isPensionOptedOut` · `applyPensionOptOutUI` · `buildPensionFromSelect` · `joinerDefaultPension` · `periodDefaultPension` · `wirePensionControls` · `getPensionDefault` · `settledRate` · `settledRateFor` · `awardGrade` · `periodRate` · `settingsSummary` · `updateRateForPeriod` · `updateYtdForTaxYear` · `settingsKey` · `saveSettings` · `confirmSettings` · `paintSettingsHint` · `paintSettingsForYear` · `paintWelcomeFor` · `wireSettingsCard` · `settingsRead` · `loadSettings`
- `paycalc-sticky-total.js` — `stickyBarShows` · `scrollToClearBar` · `initPaycalcStickyTotal`
- `paycalc-store.js` — `setUnread` · `unreadNow` · `paySet` · `payDel` · `paySetVerified` · `payDelVerified` · `paySetBothVerified`
- `paycalc-transfer-card.js` — `initTransferCard`
- `paycalc-transfer.js` — `BACKUP_FORMAT` · `BACKUP_VERSION` · `KEY_RE` · `selectBackupKeys` · `collectBackupEntries` · `unreadableBackupLine` · `summarise` · `buildBackup` · `validateBackup` · `rekeyEntries` · `restoredLine` · `backupFilename` · `applyRestore`
- `paycalc-unread.js` — `UNREAD_LINE` · `SETTINGS_UNREAD_LINE` · `HPP_UNREAD_LINE` · `unreadPart` · `unreadLine` · `unreadNote` · `notSavedWhileUnread` · `skippedAdvice` · `UNREAD_INERT` · `UNREAD_DISABLED` · `paintUnread`
- `paycalc-welcome.js` — `WELCOME_GLOSS` · `welcomeDefaults` · `readWelcomeSettings` · `paintWelcomeDefaults` · `confirmFromWelcome` · `clearWelcomeWarning` · `clearWelcomeLine`
- `paycalc-year-card.js` — `initYearCard` · `renderYearCard` · `runFillForYear`
- `paycalc-year-summary.js` — `computeYearSoFar`
- `paycalc-ytd-card.js` — `ytdHasFigures` · `refreshYtdSrc` · `updateYtdNote` · `wireYtdCard`
- `paycalc-ytd-in-place.js` — `ytdPairFor` · `writeYtdPayFor` · `commitYtdPayInPlace`
- `paycalc-ytd-payoff.js` — `ytdPayoff`
- `pdf-viewer-core.js` — `ZOOM_STEPS` · `MAX_DEVICE_PIXEL_RATIO` · `MAX_CANVAS_PIXELS` · `MAX_FIT_WIDTH` · `zoomAfter` · `zoomLabel` · `pageLayout` · `canOpenOutside` · `isPlainClick` · `classifyFailure` · `FAILURE_TEXT` · `failureAction` · `libraryCanRun` · `unsupportedText` · `PAGE_FAILURE_TEXT` · `pageLabel` · `pagesLabel`
- `pdf-viewer.js` — `initPdfViewer`
- `perf-reporter.js` — `markLoginStart` · `clearLoginStart` · `loadFollowedRelease` · `markAwaitingInput` · `markMilestone` · `markPageDrawn` · `PAGE_DRAWN_EVENT` · `whenPageDrawn` · `markPageReady` · `recordPageLatency` · `NO_DOC_TIMING` · `startDocTiming`
- `perf-stats.js` — `bucketDuration` · `perfSampleKey` · `parsePerfSampleKey` · `deviceClass` · `SPEED_GROUPS` · `summarisePerf` · `PERF_DIMENSIONS` · `summarisePerfBy` · `EARLY_ROSTER` · `summariseEarlyRoster` · `EARLY_ROSTER_FROM` · `shareLabel` · `compactPct` · `earlyRosterShareLabel` · `UPDATE_OPENS` · `UPDATE_OPENS_FROM` · `summariseUpdateOpens` · `LEFT_AND_DOCS_FROM` · `summariseLeftBeforeReady` · `DOC_KINDS` · `summariseDocOpens` · `CLEAN_TIMINGS_FROM` · `perfRecordFullness` · `THIN_SAMPLE` · `perfVerdict` · `LOGIN_MAX_MS` · `loginDurationBucket` · `createPerfBatcher`
- `print-guard.js` — `PRINT_UNAVAILABLE_TEXT` · `OPEN_IN_SAFARI_LABEL` · `printIsBlocked` · `openInSafari` · `printOrExplain` · `explainNoPrint`
- `print-notice.js` — `isPrintKey` · `noticeWords` · `refusePrintKey`
- `role-card.js` — `roleCard`
- `roster-alignment.js` — `memberOnReview` · `defaultWeekEnding` · `detectShiftedRow` · `ALIGNMENT_BLOCK_THRESHOLD` · `assessRosterAlignment` · `geometryCopy` · `driftCopy` · `stopCopy`
- `roster-cell-rules.js` — `RDW_PREFIX` · `isRdwEncoded` · `stripRdw` · `UNKNOWN_PREFIX` · `isUnknownEncoded` · `stripUnknown` · `isTimeRange` · `findTimeRange` · `normRest` · `normaliseCellValue` · `shiftValueToOverrideType` · `isZeroLengthRange`
- `roster-cycle-data.js` — `weeklyRoster` · `bilingualRoster` · `fixedRoster` · `FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS` · `cesRoster` · `dispatcherRoster`
- `roster-data.js` — `APP_VERSION` · `CONFIG` · `teamMembers` · `isWorkedShift` · `gradeForRole` · `projectAnnualLeaveOverage` · `weeklyRoster` · `bilingualRoster` · `fixedRoster` · `cesRoster` · `dispatcherRoster` · `FIXED_PATTERNS_RESTING_ON_BANK_HOLIDAYS` · `DAY_NAMES` · `MONTH_ABB` · `MONTH_NAMES` · `TEAM_GRADES` · `hasTeamGradeLine` · `SWIPE_THRESHOLD` · `SWIPE_VELOCITY` · `computeEaster` · `getBankHolidays` · `isBankHoliday` · `isChristmasDay` · `isEasterSunday` · `getPaydaysAndCutoffs` · `paydayForCutoff` · `isPayday` · `isCutoffDate` · `getSpecialDayBadges` · `validateRosterPatterns` · `SHIFT_TIME_REGEX` · `isChristmasRD` · `isEarlyShift` · `isNightShift` · `getShiftKind` · `SHIFT_KIND_LABELS` · `getShiftClass` · `shiftBadgeParts` · `getShiftBadge` · `resolveMemberRoster` · `getWeekNumberForDate` · `getRosterForMember` · `getBaseShift` · `getPatternShift` · `avatarInitials` · `avatarHue` · `getMembersForGrade` · `signInMembers` · `isOtherStaff`
- `roster-entry-control.js` — `unreadableTag` · `entryControlHtml` · `redrawEntry` · `toggleEntry` · `patchEntryRow` · `paintUnreadableRow` · `entryClick` · `commitEntry` · `entryLeftAsRest`
- `roster-import-save.js` — `IMPORT_CHANGED_CODE` · `UNSENT_SAVES_DETAIL` · `importReplacedType` · `saveRosterWrites` · `refusalLine`
- `roster-member-data.js` — `teamMembers`
- `roster-review-rows.js` — `reviewRow`
- `roster-review-states.js` — `CHRISTMAS_NOTE` · `RDW_PREFIX` · `isRdwEncoded` · `stripRdw` · `UNKNOWN_PREFIX` · `isUnknownEncoded` · `stripUnknown` · `alignmentOf` · `computeCellStates` · `guardCopy` · `swapQuestionApplies` · `guardedWriteValue` · `replacedFromState` · `guardedWrites` · `restOverRest` · `answerIsBase` · `collectRosterWrites` · `reviewOutcome` · `outcomeHtml` · `personSummary` · `guardedRowHtml` · `unreadableTagClass` · `carryReviewAnswers` · `pressTick` · `skipRow` · `answerSwap` · `pickReading` · `toggleEntryOpen` · `pickConflict` · `unsavedWork`
- `roster-roles.js` — `roleOn` · `rolesInRange`
- `satin-boot.js` — `BOOT_PAGES` · `bootPage`
- `satin-common.js` — `RAIL_MIN_WIDTH` · `railWhenWide` · `el` · `hide` · `watch` · `PAGE_DRAWN_EVENT` · `dressSubMasthead` · `chipsBesideTitles` · `chipsBesideTitlesOnResize` · `dressShared` · `refreshPrintMast` · `startPrintMast`
- `satin-dress-cards.js` — `startSatinPage`
- `satin-early.js` — none
- `satin-flag.js` — `legacyForTests` · `satinWanted` · `startWhenParsed`
- `select-sheet.js` — `readGroups` · `triggerLabel` · `widestOptionLabel` · `shouldOfferSearch` · `searchLabelFor` · `optionMatches` · `filterGroups` · `enhanceSelect` · `openOptionSheet` · `initSelectSheets`
- `service-worker.js` — none
- `session.js` — `terminalAuthEvent` · `AUTH_KEY` · `SESSION_MS` · `SESSION_VER` · `sessionReady` · `resolveSession` · `getFirebaseIdentity` · `firebaseSessionIsNamed` · `signedInAs` · `getFirebaseAuthError` · `AUTH_RESTORE_TIMEOUT_MS` · `restoreFirstAuthUser` · `primeAuth` · `ensureFirebaseSession` · `isTransientAuthError` · `ensureNamedSession` · `refreshClaimsIfStale` · `getSession` · `saveSession` · `clearSession` · `reconcileExpiredIdentity` · `renewWhenServerVouches` · `renewInstalledSession` · `releasePushForEndingHold` · `ACCESS_DECISION_BUDGET_MS`
- `settings-app.js` — `init`
- `settings-boot.js` — none
- `settings-install-card.js` — `captureInstallOffer` · `initDeviceCard`
- `settings-password-card.js` — `passwordSaving` · `initPasswordCard`
- `settings-status.js` — `CARD_ORDER` · `shouldOpen` · `installNeed` · `summarise`
- `settings-tips.js` — `CARD_TIPS` · `cardTipsFor`
- `sheet-drag.js` — `SHEET_CLOSE_FRACTION` · `FLICK_PX_PER_MS` · `FLICK_MIN_PX` · `isSheet` · `dragOutcome` · `wireSheetDrag`
- `shift-words.js` — `shiftWords` · `shiftExplanation` · `splitShiftLine` · `COVER_WEEK_WORDS` · `SUNDAY_OVERTIME_WORDS` · `CHRISTMAS_LEAVE_WORDS`
- `silent-sign-in.js` — `AUTH_RESTORE_TIMEOUT_MS` · `noDefaultKey` · `RESET_RECHECK_MS` · `planSilentAttempt` · `afterRecheck` · `remembersRefusal` · `SIGN_IN_CLOCK_SKEW_MS` · `sessionStartMs` · `RENEW_STEP_MS` · `renewedExpiry`
- `slow-save.js` — `SLOW_SAVE_MS` · `SLOW_SAVE_TEXT` · `SLOW_SAVE_TEXT_BATCHED` · `SLOW_SAVE_TEXT_ONLINE` · `SLOW_SAVE_TEXT_BATCHED_ONLINE` · `SLOW_SAVE_TEXT_UNHELD` · `SLOW_SAVE_TEXT_UNHELD_ONLINE` · `slowSaveText` · `SLOW_SAVE_EVENT` · `watchSlowCommit` · `trackHiddenTime` · `trackOwnWritesWaits` · `writesInFlight` · `withSlowSaveNotice`
- `splash-watchdog.js` — none
- `status-text.js` — `STATUS_GLYPHS` · `splitStatusGlyph` · `setStatus` · `speakAfterMount`
- `storage-keys.js` — `SELECTED_MEMBER` · `TEAM_VIEW` · `CALENDAR_SNAPSHOT` · `NOTIF_PROMPT_DONE` · `PW_FORCE_PENDING_PREFIX` · `SW_UPDATE_RELOAD` · `SELECTOR_CHOICE` · `SELECTOR_WELCOME_SEEN`
- `storage-utils.js` — `isSafeStorageUrl` · `isDocxUpload` · `officeViewerUrl` · `SIGNED_URL_MARGIN_MS` · `resolveDocumentOpenUrl` · `sixMonthCutoffISO` · `legacyDocPath` · `versionedDocPath` · `uploadMimeType`
- `sw-register.js` — `_resetForTest` · `hasPendingUpdate` · `lazyImport` · `reloadWhileHidden` · `reloadWhenNotBusy` · `reloadForUpdate` · `registerServiceWorker`
- `team-overlap.js` — `DAY_MINUTES` · `MAX_DUTY_MINUTES` · `shiftSpan` · `workedTimes` · `clockAt` · `whoIsOnWith` · `togetherWords`
- `text-scale.js` — `LARGE_FROM` · `COMPACT_FROM` · `tierFor` · `measureTextScale` · `applyTextScale`
- `timetable-notice-words.js` — `TIMETABLE_SOON_RECORD` · `TIMETABLE_COUNTDOWN_RECORD` · `TIMETABLE_LAUNCH_RECORD`
- `tips-lightbox.js` — `GLOSSARY_KEY` · `openGlossary` · `initTipsLightbox`
- `trains-app.js` — `init`
- `trains-boot.js` — none
- `trains-cards.js` — `DEC_STOPS_KNOWN` · `phase` · `LAST_STATION_KEY` · `renderOverview` · `renderChanges` · `renderJump` · `renderPattern` · `renderStationPicks` · `renderLast` · `renderStationCard` · `amPmPending` · `renderLookup` · `lookupAnswer` · `followsClock` · `lookupFollowsClock` · `chooseJourneyStation` · `askJourney` · `focusAnswer` · `setText` · `el`
- `trains-change.js` — `MAX_SHIFT_MIN` · `RAILWAY_DAY_START_HOUR` · `RAILWAY_DAY_START` · `RAILWAY_DAY_LAST` · `inSmallHours` · `smallHoursNow` · `LINES` · `lineDepth` · `PATTERN_HOURS` · `serviceMinutes` · `routeKey` · `alignTimes` · `foldWeekdayVariants` · `restatePair` · `foldVariantsAt` · `compareRoutes` · `NEAR_WINDOW_MIN` · `trainsNear` · `parseTypedTime` · `clockOf` · `londonNow` · `railwayToday` · `daysUntil` · `minsWords` · `changeLabel` · `timetablePhase` · `dateWords` · `monthWords` · `holidaysWithin` · `daysLabel` · `routeName` · `viaWords` · `JOURNEY_PLANNER_URL`
- `trains-data.js` — `CHANGE_DATE` · `FURTHER_CHANGES_UNTIL` · `DEC_VALID_UNTIL` · `TIMETABLE_DATES` · `LEAF_FALL` · `STATIONS` · `STATION_ORDER` · `TIMETABLES`
- `trains-grid-mirror.js` — `sideways` · `syncGridMirror`
- `trains-headlines.js` — `headlineChanges`
- `trains-journey.js` — `dayDate` · `dayKindOf` · `railwayDateAsked` · `rowsOn` · `dayKindAsked` · `isoDate` · `addDays` · `journeyDate` · `christmasTrain` · `runsIntoChristmas` · `nightEnd` · `deadlineMinutes` · `journeyDateAt` · `dayWord` · `timetableOn` · `legs` · `viaMatters` · `JOURNEY_TRAINS` · `journey`
- `trains-next-card.js` — `renderNext`
- `trains-next.js` — `NEXT_COUNT` · `nextOut` · `countdownWords`
- `trains-question.js` — `NAMED_DAYS` · `DATE_TYPED` · `parseQuestion` · `questionText` · `findStation`
- `trains-render-journey.js` — `NO_TRAINS_CHRISTMAS` · `BOXING_DAY_LINE` · `CHRISTMAS_NONE` · `CHRISTMAS_ANSWER` · `pastBooksAnswer` · `holidayNote` · `DAY_WORDS` · `unreadNote` · `timeHint` · `MARYLEBONE_HINT` · `JOURNEY_HINT` · `journeyHint` · `renderJourney` · `renderChoice` · `renderWhichStation` · `renderNoStation`
- `trains-render.js` — `DAY_NAMES` · `wholeNameHtml` · `wholeNamesHtml` · `DAYTIME` · `changesTitle` · `HEADLINES_SHOWN` · `showMoreWords` · `partialStopsNote` · `leadWords` · `renderFurtherChanges` · `furtherChangesShort` · `signInAbout` · `chipWordsHtml` · `renderHeadlines` · `endWords` · `renderStation` · `renderGrid` · `renderTotals` · `renderPicks` · `renderLookup` · `renderLastTrains`
- `trains-routes.js` — `ROUTES` · `trainRoute` · `stationRoutes` · `routeTag` · `routesAt` · `routeTagsHtml`
- `trains-service-day.js` — `holidayOf` · `departsOn` · `referenceOf`
- `trains-station-search.js` — `busiestStations` · `nameWords` · `matchStations` · `townStations` · `searchOrder`
- `trains-stations.js` — `boardingTime` · `parseStops` · `stopsKnown` · `callsOf` · `lineOf` · `callingAt` · `endingAt` · `knowableWithoutStops` · `decemberKnown` · `summarise` · `stationView` · `stationTrains` · `stopChanges` · `stationBands` · `stoppingGrid` · `orderStations` · `pairColumns` · `lastTrains`
- `trains-status.js` — `sayLookup` · `lookupLine` · `announce` · `statusLine` · `matchesLine`
- `trains-tips.js` — `CARD_TIPS` · `tipsOn`
- `trains-verdict.js` — `EDGE_SHIFT_MIN` · `JOURNEY_SHIFT_MIN` · `verdictFor` · `balanceFacts` · `hourChanged` · `hourCount` · `rateWords` · `minutesMoved` · `hourWords` · `hourNote` · `minutesWords` · `andList`
- `trains-weekdays.js` — `WEEKDAYS` · `REAL_DAY` · `runsOn` · `daysCode` · `aRealDay` · `onWeekday` · `weekdayGroups` · `weekdayWords` · `onWeekdayWords`
- `two-tap.js` — `TWO_TAP_MIN_MS` · `twoTap` · `disarmConfirm` · `focusStillWith`
- `typed-since.js` — `watchTyping`
- `unsaved-draft.js` — `DRAFT_PREFIX` · `DRAFT_MAX_AGE_MS` · `draftKey` · `encodeDraft` · `decodeDraft` · `restoreQuestion` · `draftBaseline` · `weekRestoredLine` · `createDraftSlot`
- `unsaved-work.js` — `reportWork` · `workHeld` · `workAtRisk` · `_resetUnsavedWorkForTest`
- `upload-commit.js` — `resolveUploadCommit`
- `usage-reporter.js` — `recordUsage` · `recordOpen`
- `usage-stats.js` — `ROLLING_WINDOW_DAYS` · `DAILY_RETENTION_DAYS` · `storedCount` · `monthKey` · `prevMonthKey` · `dayKey` · `shouldCountMonth` · `rollingMove` · `recentDayKeys` · `sumDailyWindow` · `orderPageCounts` · `staleDailyKeys` · `originLabel`
- `warm-connections.js` — `SIGN_IN_HOSTS` · `WARM_EVERY_MS` · `warmSignInConnections` · `_resetWarmForTests`
- `windows-emoji.js` — `isWindows` · `emojiOnWindows` · `NOTO_EMOJI_SUBSETS` · `notoEmojiUrls` · `warmEmojiFont`
- `write-gate.js` — `SIGNED_OUT_CODE` · `signedOutLine` · `UNCONFIRMED_CODE` · `UNCONFIRMED_LINE` · `hasUnconfirmedWrite` · `_resetUnconfirmedWrites` · `trackBackgroundWrite` · `backgroundWritesInFlight` · `runGatedWrite` · `isUnknownOutcome` · `unconfirmedWriteLine`
- `functions/account-lifecycle.js` — `passwordWriteRefused` · `unwrittenResetAnswer` · `elevatedClaimsLost` · `ELEVATED_CLAIMS` · `disabledLeaverUids` · `sweepAgainstPreview`
- `functions/account-reads.js` — `buildAccountReadEndpoints` · `listAllUsers`
- `functions/account-rules.js` — `parseSetupActionFlags` · `resolveRosterAuthConfig` · `claimsForTier` · `summariseSignIns` · `summarisePushDevices` · `computeOrphanLabels` · `summariseAccountGaps`
- `functions/admin-recipients.js` — `enabledAdminUids` · `isMembersOwnAccount`
- `functions/auth-endpoints.js` — `buildAuthEndpoints`
- `functions/caught.js` — `fieldsOf`
- `functions/cell-day-rules.js` — `DAY_LABELS` · `valuesByDayKey` · `BLANK_CELL_TOKEN` · `LONE_DASHES` · `BLANK_READINGS` · `NOT_AVAILABLE_TOKENS` · `NOT_AVAILABLE_SUNDAY_TOKENS` · `SUNDAY` · `isBlankReading` · `isLoneDash` · `isPhysicallyBlank` · `printsNothing` · `isNotAvailable` · `isNotAvailableSunday` · `blankCellMeaning`
- `functions/doc-link-rotation.js` — `rotateDocumentLinks` · `downloadUrl` · `pathOfDownloadUrl` · `keysOf` · `TOKEN_KEY` · `UNLINKED_MIN_AGE_MS`
- `functions/doc-url-core.js` — `DOC_KINDS` · `kindFromBody` · `SIGNED_URL_TTL_MS` · `mayReceiveDocumentUrl` · `resolveKind` · `signedUrlExpiry` · `isSignablePathForKind`
- `functions/documents.js` — `buildDocumentEndpoints`
- `functions/error-log-notice.js` — `DIAGNOSTIC_PREFIX` · `NOTICE_GAP_MS` · `NOTICE_SCAN_LIMIT` · `isSlowSave` · `noticeDue` · `summariseNewEntries` · `noticeWords`
- `functions/error-log-notify.js` — `notifyAdminOfErrorLog`
- `functions/huddle-ingest.js` — `buildIngestHuddle`
- `functions/huddle-retention.js` — `pruneOldHuddles` · `sweepHuddleOrphans` · `huddleCutoffISO` · `HUDDLE_ORPHAN_MIN_AGE_MS`
- `functions/index.js` — `parseRosterPDF` · and every endpoint `buildDocumentEndpoints`, `buildAuthEndpoints` returns
- `functions/london-clock.js` — `londonOffsetMinutes` · `londonTimestamp` · `londonIsoDate` · `isValidIsoDate` · `isoDayOfWeek` · `addDays`
- `functions/member-identity.js` — `memberNameFromClaims` · `mustReclaim` · `claimedByAnotherMember` · `unlinkOtherProviders`
- `functions/pay-reminder.js` — `PAY_REMINDER_GRADES` · `sendPayReminder`
- `functions/push-guards.js` — `shouldDeleteSubscription` · `isAllowedPushEndpoint`
- `functions/push-notices.js` — `NOTIFICATION_FEATURES` · `PASSWORD_RESET_BODY` · `buildPushPayload`
- `functions/push.js` — `getWebPush` · `setupWebPush` · `sendTargetedPush` · `fanOutPush` · `releasePushForOwner` · `pushSendOptions`
- `functions/region.js` — `REGION`
- `functions/request-helpers.js` — `jsonBodyOf` · `readJsonBody` · `headerText` · `bearerToken` · `requireAdmin` · `readRawBody`
- `functions/reset-request-rules.js` — `shouldRecordResetRequest` · `shouldNotifyAdmin` · `buildResetRequestNotice`
- `functions/reset-request.js` — `buildResetRequestEndpoint`
- `functions/roster-geometry.js` — `settledGeometry` · `GEOMETRY_WAIT_BUDGET_MS` · `GEOMETRY_WORK_BUDGET_MS` · `awaitGeometryWithin` · `GRID_COLUMNS` · `rulesFromOperatorList` · `assignRunsToGrid` · `readGridPage` · `extractRosterGeometry` · `matchGeometryRow` · `geometryCoverage` · `applyGeometryWitness` · `_isClaim` · `_nameTokens` · `_PATH_OP`
- `functions/roster-other-days.js` — `OTHER_DAY_ALIASES` · `readOtherDayCell` · `namesOtherDay`
- `functions/roster-parse-helpers.js` — `normaliseShift` · `fileSignatureMatches` · `buildWeekDates` · `extractAIJson` · `HEADER_TO_INDEX` · `headerToDayIndex` · `mapColumnHeadersToDates` · `memberRows` · `buildSafeEntries` · `applyColumnScanCrossCheck` · `normaliseScanValue` · `reviewLabel` · `parseStrictIsoDate` · `isPayCutoffDay` · `nameToEmail` · `nameToPassword` · `surnameCore`
- `functions/roster-prompt.js` — `buildPdfPrompt` · `SHIFT_VOCABULARY` · `buildCellTable` · `renderCellTable` · `buildCellPrompt` · `reviewBlankReadsOfFilledCells` · `reviewRestReadsOfEmptyCells` · `repeatedMembers` · `MODEL_REQUEST` · `DECLINED_ERROR`
- `functions/roster-sunday-repair.js` — `applySundayScanCorrections` · `settleDisputedSundays`
- `functions/roster-week-heading.js` — `weekEndingsOnPage` · `checkSheetWeek`
<!-- exports:end -->
