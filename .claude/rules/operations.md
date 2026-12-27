---
paths:
  - "operations.html"
  - "operations.css"
  - "operations-*.css"
  - "operations-*.js"
  - "doc-upload.js"
  - "huddle.js"
  - "test/operations-*.test.mjs"
  - "al-leave-*.js"
  - "al-line-move*.js"
  - "test/al-l*.test.mjs"
  - "test/leave-file-*.test.mjs"
  - "e2e/operations*.spec.js"
---
# Operations page — area decisions

The Operations page is `operations.html`, `operations.css` and the `operations-*.js` modules, plus the
leave sheet's and booked-leave cards' pure modules (`al-leave-*.js`, `al-line-move*.js`). It is the ADMIN's page: everything on it is an app
or account matter, so its copy says "the admin" (CLAUDE.md → Staff-facing wording conventions). The modules'
headers keep the reasoning; this routes to it. Procedures (a reset, a leave sheet):
`docs/OPERATIONS_REFERENCE.md`, link rotation `OPERATIONS_RARE.md`, a new line `NEW_LINK_START.md`; the leave sheet's design decisions are `docs/DECISIONS.md` → The annual
leave uploader; reading the clerks' workbook is `docs/AL_WORKBOOK.md` (`/al-workbook`). Rules binding
more than this page are in CLAUDE.md; a member joins by `/new-starter` and leaves by `/leaver`.

| Decision | Rule |
|----------|------|
| Who opens it | The admin claim only. Signed out, the page shows the shared in-place sign-in; signed in as anybody else it sends them to `admin.html` (`operations-app.js` header). Hiding the drawer pill (`adminOnly`) is not the boundary — the page guards itself and the server refuses the rest (`.claude/rules/nav-drawer.md`). |
| The "Needs attention" strip | An INDEX OF EXCEPTIONAL STATES with three refusals: it runs no reads (each card reports its own count through `report()`), it says one "Nothing needs your attention" only once EVERY item has answered with a zero (owner, 27 Nov 2026; `allClear`), on the shared status strip Settings wears too — green when clear, amber when not (owner, 29 Nov 2026) and is absent until then, and it owns no navigation (plain hash anchors into `DEEP_LINK_CARDS`). One exception: an unreadable reset queue says "couldn't check" (`unchecked()`). A card that failed reports NOTHING, never a reassuring zero. `operations-attention.js` header. |
| An answer the server did not give is UNKNOWN, never "none" | A check that could not answer reports NOTHING and withdraws what an earlier answer reported (`onWithdraw` in `operations-account-setup.js`, `withdrawLoginAccounts` in `operations-attention.js`), and a reply missing a list the endpoint always sends is unreadable, not clean (`operations-account-setup.js`, `loadGaps`). The same rule as the strip's: the Functions and the page deploy in parallel, so a missing field is normal for minutes. |
| Account status → Give a code | A person's row OPENS to its small buttons: "Give a code" the main act, the older reset the quieter choice in its question (owner, 26 Dec 2026). An answer opens its row, and an address being typed keeps it open. The code is shown ONCE, kept nowhere; its words are `operations-code.js`. The Account status and reset-request cards are `operations-accounts.js`; Set up accounts is `operations-account-setup.js`, the Weekly Roster card `operations-roster-upload.js` (its contract is `.claude/rules/roster-import.md`). The reset to the surname default: what it ASKS and every sentence it says about the answer live in `operations-reset.js`; the member is told on their own devices only (`sendTargetedPush`, never `fanOutPush`, never with the password), except for a lost or stolen phone (CLAUDE.md → Cloud Function URLs; `.claude/rules/notifications.md`). |
| Document links | Rotation is the SERVER's work (`rotateDocumentLinks`); the card asks and reports its three outcomes (`operations-doc-links.js`; ARCHITECTURE.md EXC-007). |
| Upload cards | The Huddle, Circular and Newsletter cards share one mechanism (`doc-upload.js`); each is configured in `operations-doc-uploads.js` (the Huddle in `huddle.js`). The Huddle button says "Choose file", not "Choose PDF" (CLAUDE.md → Do-not-change UI labels). Every upload card's date writes the SHORT month and sits beside its file button from 360px (`operations.css` → `.huddle-row`). **The Weekly Roster card is one of the set** (owner, 24 Nov 2026): its file button also says "Choose file" (the hint says "PDF only"), its roster-type menu is a 44px regular-weight field like the date, and the week and its button wrap together (`.roster-upload-row`) — one line with the menu on a wide card, under it on a phone. |
| The Annual Leave sheet | Reads a sealed LEAVE FILE made in a Claude session from the clerks' workbook (`al-leave-file.js` — refused by name, never defaulted), compares it with the app (`al-leave-compare.js`, which decides nothing and writes nothing), and, per person confirmed, adds leave the app is missing and REMOVES leave it holds that the sheet lacks, where the sheet could have held it (the sheet is the highest authority, owner 29 Nov 2026; the verdicts are `al-leave-compare.js` → "App-only leave") (`al-leave-plan.js` decides, `al-leave-log.js` logs and undoes, `al-leave-save.js` sends; every sentence is `al-leave-words.js`). **A leave file names colleagues: it never enters the tree** (`leave-file-privacy.test.mjs`). **Its file picker's `accept` is wide on purpose** (`.json`, `text/plain`, `application/octet-stream`): Android greys out a `.json` it takes for plain text, and the paste box is the fallback. Tests set the file directly and skip the phone's picker, so a change to either is checked by hand on a real iPhone and a real Android phone. The design decisions, numbered as the code cites them: `docs/DECISIONS.md` → The annual leave uploader. |
| Booked leave on a new line | What a dated move does to leave already booked, put right one person at a time, the leave and its Undo's record in ONE transaction (`al-line-move.js` decides, `al-line-move-save.js` sends, `al-line-move-words.js` says, `operations-line-move.js` draws). Hidden while nobody is moving; never defaults a swapped day, and only NAMES a rest day just outside a holiday (owner, 22 Dec 2026). Days can be left as they are, not asked again (owner, 23 Dec 2026). |
| Reporting cards | Error Log, Usage and App Speed share one failure/retry helper (`operations-reports.js`); each card reads its own data. |
| Look | The hand-entry type pills wear ADMIN's type colours, type by type (`page-identity-parity.test.mjs`, "Operations' type pills…"). The two-column layout's void is accepted (`.claude/rules/css-tokens.md` → Desktop layout). |
