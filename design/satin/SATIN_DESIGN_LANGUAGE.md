# Satin — the design language

Satin is the app's design, and this is **Satin 1.1** (owner, 22 Dec 2026). This file is its rules, and it says what is true **now**; where
`.claude/rules/css-tokens.md` describes a base recipe that Satin overrides, this file wins. How a rule came about is in git history
(`docs/archive/README.md`). What only ONE page has is in [PAGES.md](PAGES.md).

**What comes first** (owner, 21 Dec 2026). When two rules pull in different directions, the screen that is **cleaner,
more cohesive and more compact** wins: one recipe for each role, nothing on screen that is not doing a job, and no space
that holds nothing. Only a reader's need beats it — a touch target, a line they must read, larger text that has to fit —
and then the reason is written beside the rule.

**Which part do I need?**

| You are… | Read |
|---|---|
| adding or changing a control, a pop-up, a section | §0, **its colour plan first**, and finish with §0.4 |
| **changing one small thing** (a word, a button, a size) | §0.6: what to read, what to skip, how to prove it |
| changing something only one page has | [PAGES.md](PAGES.md), then the row above for how big it is |
| building a whole new screen | §0, its colour plan first, then §11, which points at the rest |
| choosing a colour | §3 — by meaning, never by eye |
| making a screen less grey, or asked "can it have more colour?" | §3.5 |
| choosing a shape, a corner, a circle, a tile | §4 |
| choosing a type size | §5 |
| drawing a state: chosen, today, not saved, changed, an error | §6 |
| **drawing it waiting, empty, unreadable, or busy** | §6.14 |
| making something move | §6.15 |
| **drawing a list of things**, or a table, a bar, a chart | §6.16 |
| saying something went right or wrong | §6.0, and §0.3 A inside a pop-up |
| putting something in front of the page, or fixing it to an edge | §6.10 |
| sizing a button, or asked "why all this padding?" | §0.1, **Acts** |
| spacing something, or asked "why the white space?" | §7.3, then §0.4 step 5 |
| asked "why is this grey?", or "what does that colour mean?" | §3.4, then §0.4 step 6 |
| writing or changing words | §9, and `.claude/rules/staff-copy.md` |
| checking larger text, a small phone, a computer | §8 |
| changing a printout, or an email staff are sent | §6.12, §6.13 |
| proving it | §0.4 and §10 |
| about to suggest something clever | §12 first |
| planning the next Satin | §14 |

**How it is laid out** — in layers, each standing on the one before. The parts are grouped by what they are for, so their numbers do not run in order.

| Layer | Its sections |
|---|---|
| **What Satin is** | §1 the idea · §2 the standards |
| **The foundations** | §3 colour · §4 shape · §5 type · §7 size, touch, height and space · §8 larger text, small and larger screens · §9 words |
| **The parts** | how things stand: §6, §6.0, §6.14 · in front of the page: §6.1, §6.10 · on the page: §6.2, §6.3, §6.16 · arriving and moving: §6.8, §6.15 · off the screen: §6.12, §6.13 |
| **Building with it** | §0 the map · §11 a whole new screen |
| **Proving it, and growing it** | §10 the checks · §12 decided against · §13 not yet designed · §14 its versions |

**Keeping it true.** A screen that needs something this file does not cover is a decision: decide it, write it here, and
apply it everywhere it already appears, in the same change (§0.5). Section numbers are cited from the code, so they never
change; a retired section keeps its number. `test/satin-guide.test.mjs` fails when a file, token, class, test or section
named here, or cited from the code, does not exist. **The words are the rule; a picture only shows it.** The pictures are photographs of the app,
drawn again when a recipe in one changes (§10).

---

## 0. Building with Satin — the map (read this before you write any UI)

§1–§14 say what Satin *is*; this section says what to *type*, how to prove the result, and what to do when nothing fits.

**THE COLOUR PLAN COMES FIRST — before any markup** (owner, 26 Dec 2026: "that's how it should have been built from the start"). A screen
built in navy and grey stays grey: colour left to the end is not added. So, before the first line:

1. **List everything the screen will show more than once, and its one big figure.**
2. **Give each its meaning in §3.4's words**: a kind of day or pay, how something stands, now, a page, an action, or *nothing*.
3. **Find where the app already draws that meaning, and take that colour and that shape** — the rest of the same page first.
4. **Say how strongly**: the subject the strongest; a row in its tint, or a chip in it on a plain row; never both (§3.5).

An example, the plan of Pay's "Check Your Payslip", a folded card that asks about a payslip line by line:

| The thing | What it means | Its colour | Taken from |
|---|---|---|---|
| Credited to Bank, the Holiday Pay Premium | money that is yours | green: its tile, its figure in success ink | Pay's take-home tile and row |
| Overtime, RDW, Saturday, bank holiday lines | that rate of pay | the rate's hue: a chip on its row, the tile when it is the one asked | the Hours card's rows |
| Tax, NI, pension, student loan | that part of the pay | its colour in the share bar | the bar above it |
| Basic Pay, London Allowance, the totals, which kind of payslip it is | nothing | paper, a breath of navy when asked | — |
| Same · Different · matches · ask Resources or your manager | done · needs you · good news · a warning | green ✓ · orange ! · green tile · orange tile | §3.4, Status |
| The folded card itself | to do, on the days there is one · done | its tile orange · green, as Your Settings' | §3.4, rule 7 |

**Yours goes in the PR** (its template asks). "Nothing" is an answer; a row left out is
not. `e2e/satin-colour.js` then fails the build on any kind of day or pay whose row wears none of its colour, in every state (§10).

**AND ASK HOW OFTEN IT IS USED, AND WHEN — that decides where it goes** (owner, 26 Dec 2026).

| Used | Where it goes |
|---|---|
| most visits | open, where the eye lands first |
| now and then, on no particular day | a folded card (§6.2), in the order people need them. The Calendar has no cards, and its bar and its key are settled (§12): ask the owner where |
| **on a day you can name** | a folded card **on a phone's first screen** while that day lasts, its tile orange until it is done — and **not on the page at all** the rest of the time |

Then open the page as somebody would **on that day**, at 360px, and look for it. How often a thing is used decides its room; how much it is wanted
that day decides its place.

**One markup, one layer of styling.** Write ordinary app markup with the shared classes below; the stylesheets draw it. A selector is written plainly
(`.card-header`, never behind a page's class), and a thing is styled in ONE rule: to change how it looks, change that rule, never add a second after
it. What only one page draws is in that page's own sheet ([PAGES.md](PAGES.md) lists them). What the pages share is in seven, each thing whole
in one of them (its look, its states, its larger screens, its paper):

| Sheet | Holds |
|---|---|
| `shared.css` | every token: colours, sizes, corners, shadows, times, layers |
| `shared-cards.css` | a card, its header, a section, an act, a note, a field, the status strip; the heading on paper |
| `shared-overlays.css` | every pop-up, sheet, dialog, picker and notice |
| `shared-base.css` | tick boxes, radios, field faults, the keyboard's ring; a page's tile, the press, the loading sheet |
| `shared-header.css` · `shared-nav.css` · `shared-login.css` | the masthead and the kinds of day · the menu and its rail · sign-in |

A page's `<body>` says which KIND of page it is, for the few things the two kinds draw differently. Reach for these only
when a plain class cannot say it; a single page's own exception uses `body[data-app-page="…"]`, which every app page carries.

| Body class | Worn by |
|---|---|
| `roster-page` | the Calendar and the Links Selector: a month of days |
| `card-page` | every page made of cards: Admin, the Pay Calculator, Operations, Settings, New CEA Link |
| `page-waits` | every app page but the Calendar: it waits behind the loading sheet until it is drawn (§6.8) |

**One theme, light.** There is no dark mode. The screen design is wrapped in `@media screen`; paper has its own block
after it (§6.12).

### 0.1 Which style do I use?

**Never write a literal where a token exists** (`css-hex-parity.test.mjs` refuses hex; `.claude/rules/css-tokens.md`
owns the live tokens). Tokens are in `:root` in [`shared.css`](../../shared.css).

**Type** — a role has one size on every page, and a class that gives it: **§5's table**. A size written as its token is right on a computer too,
where the reading sizes step up by themselves (§8).

**Acts** — which button, and **how wide** (owner, 26 Dec 2026). **Full width belongs to the foot**: the
navy act that finishes a thing, and the quiet one stacked right under it. **Every other act is as wide as its words.** Words that
do nothing never wear a button's box.

| The act | Class | Drawn | Width | Words |
|---|---|---|---|---|
| **Finishes** a form, a card, an upload | `.btn-action.btn-primary` (Admin's `.btn-save`) | 44px, navy | **full**, at the foot of what it finishes | `--type-button` 15px / 600 |
| The quiet second, **right under it** ("Cancel", "Upload a different file") | `.btn-action.btn-secondary` | 44px | full too: they are a pair | 15px / 600 |
| **Any other act on a page** ("Try again", "Add another"), and **a link standing on its own**: it finishes nothing | `.btn-action.btn-secondary` | 44px, navy words on the quiet tint | **its words'** | 15px / 600 |
| **Only opens more** of its own card ("Show days ▾") | the page's own (`paycalc-result.css`) | 30px, reaching 44 | **its words'** | 13px / 600 |
| On **one thing in a list** — a person, a fault, a day | add **`.btn-small`** | 30px, reaching 44, the same quiet tint | **its words'**, on one line beside its neighbours | `--type-label` 13px / 600 |
| **A pop-up's** | `.dialog-btn` | 44px | the pop-up's: side by side, or stacked at one width (§6.1). The sign-in card's stack too, at a page's 15px | `--type-body` **14px** / 600 |
| One of several **answers** | the segment (§6.1) | 30–34px, reaching 44 | its share of the track | 13px / 600 |
| **A question with two answers**, neither chosen yet (Same / Different; which is right?) | two equal white acts, 8px apart, on the question's breath of navy; the one given takes the navy edge. An answer that does something says what on a 12px line under it (Pay's `.pck-seg`, `.pck-pair`). Equal and wide because they are tapped line after line; asked once, in passing ("Is it 1257L?"), each is as wide as its words | 40px, reaching 44; 44 with the line | half each; one above the other at large text | 15px / 600 |
| **Words** in a line that act ("Clear all entries") | the page's own | a 30px box, reaching 44 (§7.1) | its words' | its line's |
| **Several links or acts together**, none of them finishing anything (who to call, where to book, which form) | never a button each: a white card of rows, §0.2's list of other websites (a guide's is `.act-list`). Six in the FIP guide stood as four buttons and two loose links, six widths and six gaps (owner's picture, 27 Dec 2026) | 48px rows | the card's | 15px / 600 over 12px |
| **A link in a sentence** | a plain `<a>`; `.card-explainer` and Tips draw it | navy 600, underlined, no box and no 44px: it is read before it is tapped, and its line is its height | its words' | its line's |

A bar across a card is as loud as Save, mostly empty: `stretchedActs` (`e2e/satin-lone.js`) fails on 24px of nothing each side of an act no row here
lets stretch. **One act may stretch without finishing a form: the only one on a screen that is waiting for it** (a month that would not load, no
connection at sign-in). An act in a page's head: §6.2.

**Colour** — by meaning, never by eye: **§3.1's table** gives each colour's meaning and its token, §3.3 how strongly.

**Spacing** — the card rhythm: `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 24. **§7.3's table** has every gap, and what sets it.

**Corners and elevation** — the corners are §4.2's list. Shadows: `--shadow-chosen` the chosen one
of a track, `--shadow-1` a chip, `--shadow-2` a card or sticky bar, `--shadow-3` a pop-up, `--shadow-up` a bar fixed to the foot,
`--shadow-stuck` a bar stuck at the top (§6.10).

**Focus** — `--focus-outline` (navy) on paper and every white pop-up, `--focus-outline-light` on navy, `--focus-ring`
round a field. A surface you recolour takes its ring with it (§6).

### 0.2 Which component do I reuse?

| Component | Purpose | Use exactly | A good working example |
|---|---|---|---|
| **Any pop-up** | a panel over the page | `.lb-overlay` > `.lb-content`, opened with **`createLightbox()`** — focus save and return, Escape, Android Back, the Tab trap, scroll lock. Never a hand-written lifecycle. **Its LOOK is a second step**: a question or a form takes it by wearing `.dialog-lb-content`; anything else joins the shared lists — search `shared-overlays.css` for `#travelSheetContent` and put the new panel's id beside it each time | [`calendar-month-jump.js`](../../calendar-month-jump.js) with `#monthJumpOverlay` in [`index.html`](../../index.html) |
| **A question** | yes / no, one sentence | **`confirmDialog({ title, message, confirmLabel, danger })`** ([`overlay.js`](../../overlay.js)) — builds `.dialog-lb-content`, resolves `true`/`false` | [`settings-email-card.js`](../../settings-email-card.js) → "Remove your work email?" |
| A question with one option | yes / no and one tick box; `other: { label }` adds a quieter way to do the job, under the buttons | **`confirmWithOption({ …, option: { label, hint } })`** | [`operations-accounts.js`](../../operations-accounts.js) → `giveCode`, words in [`operations-code.js`](../../operations-code.js) |
| A one-line answer | a name, a label | **`promptDialog({ title, message, defaultValue, maxLength, confirmLabel })`** | no page asks one today; the helper is kept and tested (`overlay.test.mjs`) |
| **A form of several fields** | edit a few related values | static markup from the shared dialog parts + `createLightbox()` — §0.3 A | `e2e/satin-form.spec.js` runs it |
| A sheet on a phone | a picker or a form from the foot | add `lb-sheet` to the overlay and `<button class="lb-sheet-grab" tabindex="-1" aria-hidden="true">`, then **`wireSheetDrag({ handle, panel, close })`** ([`sheet-drag.js`](../../sheet-drag.js)) | `#monthJumpOverlay` |
| The close ✕ | leave an information pop-up | `<button class="lb-close" type="button" aria-label="Close">✕</button>`, the panel's first child. **A dialog that asks has no ✕**: Cancel is its way out | any notice ([`notice-card.js`](../../notice-card.js)) |
| **A dropdown** | choose one of a list | a `<select>` as the value holder + **`enhanceSelect(select, { title, placeholder, createLightbox })`** or **`initSelectSheets([{ id, title }], { createLightbox })`** ([`select-sheet.js`](../../select-sheet.js)). The select is hidden behind a `button.fieldpick` that takes the select's own classes (so `.dialog-input` carries over) and its label. A first "Choose a …" option is `hidden`, or the list offers it; `things: ['key', 'keys']` makes its count "6 keys", not "6 options". The OS's popup is never shown (CLAUDE.md) | [`calendar-app.js`](../../calendar-app.js) (the name picker); [`operations-app.js`](../../operations-app.js) (`rosterType`) |
| A list without a `<select>` | the same sheet from code | **`openOptionSheet(opts)`** (`select-sheet.js`) | no page opens one today; the helper is kept and tested (`select-sheet.test.mjs`) |
| **A date** | pick a day or a week | `<input type="date">` + **`initDatePickers([ids])`** — it hides the input behind a `button.date-trigger` with 📅, called by the field's own label (or `aria-label`), as the picker is: in a pop-up it wears the field's look, on a page yours — or **`openDatePicker(input, { title, week })`** from your own trigger for a title of your own ([`date-picker.js`](../../date-picker.js)) | [`operations-app.js`](../../operations-app.js) (the Huddle date); [`admin-app.js`](../../admin-app.js) ("Jump to a week") |
| **A month** | jump to one, in one tap | the date picker's card (`.dp-content`, `.dp-nav`, `.dp-quick`), with `.month-jump-grid` where the days go: a year with ‹ › over its twelve months, the one on screen outlined, today's with a gold dot | [`calendar-month-jump.js`](../../calendar-month-jump.js), `#monthJumpOverlay` |
| A file | upload a document | `<label class="huddle-file-label" for="…">Choose file</label>` (the quiet act) over `<input type="file" class="visually-hidden-file" aria-label="…">`, and a `.huddle-filename` line **`nameChosenFile(line, name)`** ([`file-drop.js`](../../file-drop.js)) fills and marks `.visible`, inside a `.huddle-file-chosen` row beside its `.huddle-filename-hint` ("Choose again to change it", `aria-hidden`): a 32px 📄 tile, the name 14/600, the hint under it. **What a tap opens is the phone's own file chooser**, drawn by Android or iOS, so it cannot be Satin | [`operations.html`](../../operations.html) → `#huddleUploadCard`; [`operations-doc-uploads.js`](../../operations-doc-uploads.js) |
| A time | a shift's start or end | a text box shaped by [`clock-input.js`](../../clock-input.js) → `shapeClockBoxInPlace`, read by `readClockBox` | Admin's week editor |
| A page's buttons | the main act; a quiet one; one on a list's row | `.btn-action.btn-primary` / `.btn-action.btn-secondary` / with `.btn-small` (`shared-cards.css`); which, and how wide: §0.1, **Acts** | [`settings.html`](../../settings.html) → `#workEmailSaveBtn` |
| **A pop-up's buttons** | its act and its way out | `.dialog-actions` > `.dialog-btn.dialog-btn-cancel` + `.dialog-btn.dialog-btn-confirm` (`.danger` when it destroys) | built by `overlay.js` → `_openDialog` |
| **A section of a card page** | one task on a page | `.card` > `.card-header.card-header-toggle` (`h2` with its emoji in `span[aria-hidden]`, `.hint`, `.card-header-actions`) + `.card-collapsible-body` > `.card-body` (`.card-explainer` first) | [`settings.html`](../../settings.html) → `#contactCard` |
| The section's ? | its tips | `.btn-card-tips` `data-card="…"`, wired by **`initTipsLightbox`** ([`tips-lightbox.js`](../../tips-lightbox.js)) | every card page |
| The section's open/close | fold it | `.collapse-chevron` in `.card-header-actions` | `#contactChevron` |
| Something smaller that opens | show more | `.disclosure-arrow` in a button, or `<details class="fold">` | `#rosterDaysToggle` |
| A field and its name | one value | `<label class="field-eyebrow" for="…">` over the field. In a pop-up the field is `.dialog-input`; on a page, the page's field class | `#workEmailInput` (Settings) |
| On or off, one of a few | a tick box, radios | a plain `<input type="checkbox">` or `radio` — `shared-base.css` draws it. In a dialog, `.dialog-option`. **There is no switch** | `confirmWithOption` |
| A box for pasted text | long text nobody types | `<textarea rows="3">` in the field's look, 16px, its name above it | `#ptPaste` (Pay) |
| A search | find one in a long list | the field with a magnifier inside, 44px, no clear button; the sheet keeps its height while it filters | the name picker (`.picker-search`, `shared-overlays.css`) |
| **A row that opens something** | go to a page, a card, a file | the whole row is the control, 44px or more, ending in a quiet **›**; **↗** where it leaves the app; ▾ where it unfolds in place. **A pop-up whose acts only LEAD somewhere is one white list of these rows** under its card, never a stack of navy buttons: navy finishes a thing, and these finish nothing | Settings' to-do rows, the Travel sheet, the day and leave panels' `.day-detail-actions`, `.al-lb-actions` ([`index-panels.css`](../../index-panels.css)); the whole box: §6.1 |
| A one-line choice (tabs) | two to four answers | the **compact segment** (§6.1) — no shared class yet: copy Pay's `.ty-tabs` and `.ty-tab` (`paycalc-panels.css`) | Pay `#tyTabs`, New CEA Link `#nlWeeksTabs` |
| A pill | a state or datum beside a title | `.card-year-chip` | `#contactStatusChip` |
| A folded section's status | where it stands | `.card-year-chip.ops-status-chip`, words from [`operations-status-chips.js`](../../operations-status-chips.js) | Operations |
| A note or banner | something to know | `.note-box` (`shared-cards.css`): plain or `--gold` is a breath of navy (the name is older than the look), `--amber` a warning, `--error` a failure | [`settings.html`](../../settings.html) → `#passwordNudge` |
| A message after an edit, and the toast | "Saved", a failure | on Admin, **`createFeedback`** ([`admin-feedback.js`](../../admin-feedback.js)) and `#saveToast`; elsewhere a `role="status"` line under the act | Admin's Change a Shift |
| A one-time notice | tell staff once | a row in the list (the `/new-notice` skill); its card is `notice-card.js`'s. One idea, one act; where it asks for something on paper, draw the paper and mark the line (`.payslip-peek`) rather than describe it | [`calendar-notice-list.js`](../../calendar-notice-list.js) |
| The way back to now | a view that can move away from today | on the heading's quiet line, **under the date it changes**: "● This week" in the quiet ink, its ● gold, or, away, "📍 Back to this week" — `--type-label` 600, navy, no box, 22 to 28px tall and reaching 44. **Never a pill floating over the page** (§12) | Admin's `#thisWeekBtn`, Pay's `#todayPeriodBtn`, the Calendar's `.back-now` ([`index.css`](../../index.css)) |
| A list of other websites | links that leave the app | one white card of 48px rows, each a tinted tile, the name 15/600 over a 12px line, and the **↗ at the row's end** in navy, never beside the name; `target="_blank"` and "(opens another website)" read out; a choice closes the sheet | the Travel sheet, [`travel-sheet.js`](../../travel-sheet.js) |
| A link out of a pop-up | go to a page that says more | an act (§0.1) through **`followLinkOutOf(lightbox, click)`** ([`overlay.js`](../../overlay.js)), or Back lands on a closed pop-up; the page's tile leads it, `.sp-ptile` with `data-page` | the leave panel's Pay link ([`calendar-al-lightbox.js`](../../calendar-al-lightbox.js)) |
| **A count of one kind** ("7 Early") | how many, among several | the kind's Tile (§3.3): its emoji and the figure, 18px / 700 in its ink, over its word at 12px; Rest is an outline; nought keeps its tile | the Links Selector's totals, `.sel-total` ([`links-selector.css`](../../links-selector.css)) |
| **A list of things** | people, uploads, saved changes | §6.16 | Operations' accounts, `.acct-status-list` |
| A page's one line at the top | is anything waiting here? | `.status-strip` with `data-tone` `todo` or `all-set` ([`shared-cards.css`](../../shared-cards.css)) | Settings' summary |
| A table, a bar | figures compared | §6.16 | New CEA Link's `.nl-fig`, Usage's `.usage-bar-row` |
| The page head, menu, About | every page | the page's own `.sp-page-head` markup; [`page-shell.js`](../../page-shell.js), which starts itself from `<body data-app-page="…">`; `initNavPanel` ([`nav-panel.js`](../../nav-panel.js)); `initAboutLightbox` ([`about-lightbox.js`](../../about-lightbox.js)) | any card page |

**There is none, on purpose:** a switch (a tick box says it) · a count badge on an icon (the count is a pill beside its words, or the row says it) · a
"required" mark (a field that can be left empty says "(optional)") · a tooltip · a floating button · a carousel · a progress bar for a person's own task.

**Present and working, but don't copy them:**

| Don't copy | Why | Use instead |
|---|---|---|
| `.contact-label`, `.pt-paste-label`, `.al-sheet-paste-label`, Pay's `.field > label` | each page's own label class; one rule draws them all alike | `label.field-eyebrow` |
| `.time-error-msg` (Admin), `.val-warn` (Pay) | each page's own error LINE | `.field-error` (§0.3 A) |
| Pay's `.field` wrapper | Pay's own layout | a `<div>` per field in the dialog's gap |
| A native `<select>` popup, a `title` tooltip, `alert` / `confirm` / `prompt` | CLAUDE.md forbids each | `enhanceSelect`, words on the page, `confirmDialog` / `promptDialog` |
| An occasion notice's look | an owner exception (§6.1) | the ordinary notice |

### 0.3 How do I put the pieces together?

**A — A form dialog with a primary and a secondary action.** The app's live example is Operations' one-time code: one
question, one option, one act. The caller only states the words and acts on the answer:

```js
// operations-accounts.js → giveCode (the words are operations-code.js → codeQuestion)
const { confirmed, option: lostDevice } = await confirmWithOption({
    title: `Give ${name} a one-time code?`,
    message: 'They type it on the sign-in card …',
    confirmLabel: 'Give a code',                    // navy; `danger: true` is red, for what destroys
    option: { label: 'Their phone is lost or stolen', hint: 'Their password stops …' },
});
if (!confirmed) return;                             // Cancel, Escape, Back and the backdrop all land here
```

A form of **several fields** has no helper, so it is built from the same parts. The markup goes in the page's HTML beside
its other `.lb-overlay` elements (never built from a string at runtime, and never an inline script — the CSP refuses it);
the page's module wires it. **The two blocks below are run as they stand**, on the Calendar, Admin and Settings, by
[`satin-form.spec.js`](../../e2e/satin-form.spec.js): copy them, and change the fields.

```html
<div id="exampleOverlay" class="lb-overlay" role="dialog" aria-modal="true" aria-labelledby="exampleTitle">
  <div id="exampleContent" class="lb-content dialog-lb-content">
    <h2 class="dialog-title" id="exampleTitle">Example form</h2>
    <p class="dialog-message">A sample built from this guide’s recipe, not a screen in the app.</p>
    <div>
      <label class="field-eyebrow" for="exampleDays">Days</label>
      <select id="exampleDays" class="dialog-input">
        <option value="" hidden>Choose the days</option>  <!-- hidden, or the list offers it as an answer -->
        <option>Weekdays</option><option>Weekends</option><option>Any day</option>
      </select>
      <p id="exampleDaysError" class="field-error" role="status"></p>  <!-- empty until a fault -->
    </div>
    <div>
      <label class="field-eyebrow" for="exampleFrom">From</label>
      <input type="date" id="exampleFrom" class="dialog-input">
      <p id="exampleFromError" class="field-error" role="status"></p>
    </div>
    <div>
      <label class="field-eyebrow" for="exampleNote">Note (optional)</label>
      <input id="exampleNote" class="dialog-input" type="text" maxlength="120">
    </div>
    <p id="exampleFailed" class="note-box note-box--error" role="alert" hidden></p>  <!-- a save that failed -->
    <div class="dialog-actions">
      <button type="button" class="dialog-btn dialog-btn-cancel" id="exampleCancel">Cancel</button>
      <button type="button" class="dialog-btn dialog-btn-confirm" id="exampleSave">Save</button>
    </div>
  </div>
</div>
```

```js
import { createLightbox } from './overlay.js';
import { enhanceSelect } from './select-sheet.js';
import { initDatePickers } from './date-picker.js';
import { markFault, setStatus } from './status-text.js';
const $ = id => document.getElementById(id);
const days = $('exampleDays'), from = $('exampleFrom'), save = $('exampleSave'), failed = $('exampleFailed');
// The pickers first: each stands a BUTTON in front of its field. That is what a person sees, so it is what a fault marks.
enhanceSelect(days, { title: 'Days', createLightbox });
initDatePickers(['exampleFrom']);
const daysBox = $('exampleContent').querySelector('.fieldpick'), fromBox = $('exampleContent').querySelector('.date-trigger');
const dialog = createLightbox({
    overlay: $('exampleOverlay'), content: $('exampleContent'),
    initialFocus: () => daysBox,   // the first thing to answer, never the act
});
/** Say what is wrong under the box, and mark it; no words clears both. */
const check = (box, line, words) => {
    setStatus($(line), words && `⚠ ${words}`);
    markFault([box], line, words ? box : null);
    return words ? box : null;
};
const checkDays = () => check(daysBox, 'exampleDaysError', days.value ? '' : 'Choose the days.');
const checkFrom = () => check(fromBox, 'exampleFromError', from.value ? '' : 'Choose a date.');
days.addEventListener('change', checkDays);
from.addEventListener('change', checkFrom);
save.addEventListener('click', async () => {
    const atFault = [checkDays(), checkFrom()].find(Boolean);
    if (atFault) return atFault.focus();
    save.disabled = true; save.textContent = 'Saving…'; failed.hidden = true;   // before the first await
    const saved = await saveExample({ days: days.value, from: from.value, note: $('exampleNote').value }).then(() => true, () => false);
    save.disabled = false; save.textContent = 'Save';
    if (saved) return dialog.close();
    failed.hidden = false; setStatus(failed, '⚠ Couldn’t save. Check your connection and try again.');
    save.focus();   // a disabled button drops the focus
});
$('exampleCancel').addEventListener('click', () => dialog.close());
// The button on the page that opens it; focus returns to it on every close path.
$('exampleOpenBtn').addEventListener('click', () => dialog.open());
```

What the classes cannot tell you:
- **One act is navy, and it is last** — on the right side by side, on top when a phone stacks them (`.dialog-actions`
  wraps in reverse). Cancel is the quiet tint. Red only when the act destroys. Never two navy acts.
- **A test that means "the question that is open" says `.dialog-overlay .dialog-btn-confirm`** on a page with a form like this one: `confirmDialog` builds
  its own buttons with the same classes, and `.dialog-overlay` is worn by nothing else.
- **A dismissal is Cancel**: there is no ✕; Escape, Android Back and the backdrop close it and nothing is saved. A form long
  enough that losing it would hurt is not a dialog — it is a section on a page (§6.2).
- **Focus** opens on the first field (`initialFocus`; for an enhanced dropdown, its `.fieldpick` trigger) and **returns to
  whatever opened the dialog** on every close path — `createLightbox` saves it at open. A dropdown's sheet or the date
  picker opens **over** the dialog and hands focus back to its own field when it closes. If your action re-draws the
  opener, move focus to its replacement once the close has landed — `await dialog.close()` resolves then (or use
  `createLightbox`'s `afterClose`) — as `doReset` and `calendar-month-jump.js` do.
- **Its width is set**: `.dialog-lb-content` takes `--modal-wide` (380px, 460 beside the rail; capped at 90% of a phone). Don't set one.
- **Validation is said where the fault is** (§6, Error).
  - The **box** at fault: **`markFault`** (`status-text.js`) sets `aria-invalid="true"`, which draws the red edge and tint on every page
    (`shared-base.css`), and ties the message to it. Never colour one by hand. A dropdown's or a date's box is its button.
  - **One line under it**, `.field-error`, starting "⚠ ". Keep it in the markup, **empty**, with `role="status"`, and write its words
    with **`setStatus(el, '⚠ …')`** ([`status-text.js`](../../status-text.js), which keeps the ⚠ from being read aloud): a region
    already there is announced when its words change; one un-hidden at that moment may not be.
  - **When**: as the person **leaves** the field or presses Save, never on each keystroke. On Save with an error, keep the
    dialog open, focus the first field at fault, and keep Save enabled.
  - Words that only ask for a **check** (the figure was used) are orange, and the field is not marked.
- **A save that fails is said above the acts**, in the error's box, and the dialog stays open with everything typed still in it.
- **About four fields is the limit.** More, or anything long to type, is a section on a page.
- **What may open over what**: a picker, a photo or a question may open over a pop-up. Nothing else may, and never a third.
- **A dialog or a sheet?** A question or a short form is the centred dialog. A picker, or a form that fills the lower half
  of a phone, is a sheet (`lb-sheet`) — and on a computer every sheet becomes a centred pop-up at one of the set widths
  (§6.1, "Sides").

**B — A dense view: the Calendar's day.** `calendar-renderer.js` builds a cell and its face (`cellFace`, `drawCellFace`). What the code cannot tell you:
- **The day's kind is a CLASS** (`early-shift`, `annual-leave`), so every surface that draws a day takes the same `--k` and `--ink`. The colour is
  the shift's, never the state's: a changed day keeps its kind's tint and gains the "Changed" tag (§6).
- **Density is earned by the row, not chosen by the screen.** A month cell may use 11px chips, a 7px corner and tight insets because seven columns
  must fit 320px and the week must read straight across; a form beside it may not.
- **The cell's spoken name says everything the eye sees** (`dayCellName`: the weekday and date, the kind, its times, the day's markers). The drawn
  words are painted from `data-t` and hidden from a screen reader, so the name and the screen cannot disagree (WCAG 2.5.3).
- **A day that has passed looks like any other**: it is still what you worked. Today's ring says where you are.

### 0.4 Definition of done for a UI change

A change is done when **all** of these hold, and not before:

1. **Run it with test data, never production.** Seed a session the way the e2e suite does (`e2e/helpers.js` →
   `seedMemberSession`, `seedCalendarMember`, `seedSession`; stubbed reads), at a fixed clock. Never sign in to the live
   site or call a live Cloud Function.
2. **Open everything you added** — the dialog, the dropdown *expanded*, the date picker, the sheet — and photograph it, on
   the page **as it was before your change and after it**.
   - Each new **page state** joins `STATES` in [`e2e/satin-states.js`](../../e2e/satin-states.js), which §10's blocking walk reads.
   - Each new **control or pop-up** joins `ITEMS` in [`coverage-items.mjs`](../../experiments/livery/coverage-items.mjs): an
     entry is `[name, what opens it, opener]`, for example `['settings-confirm', 'Settings: Remove your work email? (its
     confirm)', async p => { await settings(p); … }]`. The helpers it imports from `openers.mjs` (`calendar`, `admin`,
     `settings`, `pay`, `ops`) seed the test data and open the page; its own (`tap`, `show`, `dialog`) open the control.

   Then, from the repository root:
   ```
   export LIVERY_CHROMIUM=/opt/pw-browsers/chromium PHASE=after
   LIVERY="npx playwright test --config=experiments/livery/playwright.config.mjs --trace off --workers=1"
   # every pop-up open: phone 390×844 @2×, then computer 1366×900 @1×; fixed clock, fixture roster
   $LIVERY coverage.spec.mjs && DESK=1 $LIVERY coverage.spec.mjs
   # every panel at one scale, captioned with its measures → out/coverage/after-<phone|desk>-sheet.png
   node experiments/livery/coverage-sheet.mjs after phone && node experiments/livery/coverage-sheet.mjs after desk
   # the same measures as a table, to read your row against its neighbours
   python3 -I experiments/livery/coverage-compare.py after phone && python3 -I experiments/livery/coverage-compare.py after desk
   ```
3. **Compare it with its nearest existing example, at the same scale** — your panel in the sheet beside its group, your
   numbers in the table beside theirs. The images are gitignored (§10), so regenerate them.

   | You built | Compare with (`coverage.spec.mjs` item) | Must match |
   |---|---|---|
   | a form dialog | §0.3 A's, as `satin-form.spec.js` opens it; `ops-reset-choice` | width `min(--modal-wide, 90%)`: 460 beside the rail, 351 on a 390px phone · 20/18/18 padding · title 18/700 · label 13/600 4px over its field · no ✕ · acts 14/600, 44px |
   | a question | `settings-confirm`, `pay-restore-confirm` | the same, with no fields |
   | an information pop-up | `about-calendar`, `tips-admin`, `calendar-notice-std` | ✕ 14px in from the corner · title 18/700 · 20px inside, all round |
   | a sheet or picker | `calendar-month-jump`, `calendar-name-sheet`, `admin-week-picker` | 20px sides · handle · rows 48px |
   | a button, a row of a list | the `states.spec.mjs` states `hard-accounts`, `ops-line-move-saved`, `pay` | §0.1's Acts: width, height, words |
   | a section on a card page | the `states.spec.mjs` state of the closest page (`settings`, `pay`, `ops-all-open`) | §5 sizes, §7.3 gaps |

4. **Check the states that hide faults**: keyboard focus (Tab through — a ring on every stop, focus back on the opener when
   it closes), a validation error showing, a dropdown expanded, long words at Android's larger text (`SATIN_TEXT=1.3` with
   `states.spec.mjs`), a 320px phone, and the computer layout.
5. **Check the space, not only the fit** (owner, 20 Dec 2026). A screen can fit everywhere and still be loose. On **the
   reference phone — 360×780, at 1×, 1.15× and 1.3× text** (`REF=1`; `scaleText` in `e2e/helpers.js`; the owner's, read off their
   screenshots) — photograph the first screen of every page you touched, **and every state you touched**: each card open, each tab
   chosen, an answer on screen, a long name in it, **and each at its EMPTIEST and FULLEST**. Answer each with a number:
   - **With the least it can hold, does the card end where its content ends?** The shortest tab, nothing recorded, a failed read.
   - **With the most, can every word be reached?** Both states join `STATES`.
   - **The page head is one band**: its name, its one line, and its act beside the name wherever the width allows. An act
     there never moves the name: it is drawn 36px with a 44px reach, centred on the name's line.
   - **The first screen shows the page's answer**: write down how many of its rows, or how much of its first card, the first
     780px hold, and say why if a change lowers it.
   - **No row spends a line on a lone word**: re-word it, or hold the last words together (`\u00a0`).
   - **No act is wider than its job** (§0.1, Acts), and **none stands alone on a band** with room for it beside its neighbour.
   - **A sub-line adds; it never repeats its title.** Where a screen reader needs the full form, it keeps it.
   - **Nothing is left hanging, cut or grey on grey**: a time range or an arrow split across two lines, a box too narrow for its figure, a
     quiet act the colour of its tinted paper (it takes white), a "show more" over 36px (`e2e/satin-words.js`).
   - **An act that would change nothing is not there** (Pay's "Replace with calendar values").
   - **A table's labels fit their column**: none wraps beside one-line figures.

   - **It matches its own KIND, not only its screen.** Set the part beside every other of its kind in the app (each picker by each
     picker, each year switch by each year switch), not beside what is around it: an old month chooser on a tidy screen passed every
     look for months (owner, 27 Dec 2026). A list of agreed exceptions is re-read then too: two of them were hiding old designs.

   `oddOnesOut` (`satin-kinds.js`), `deadSpace` (`satin-space.js`), `stretchedActs` (`satin-lone.js`) and `wordFaults` (`satin-words.js`) **fail the build**
   (§10); `loneSurvey` and `loneActs`, space spent on what did not need it, are a survey. **None sees** space BESIDE a thing, or a state nobody added to `STATES`: the
   photographs do. `e2e/satin-density.spec.js` holds the budgets:

   | Page, on the reference phone | Budget (a test) |
   |---|---|
   | Every card page at 1.3× (Admin, Settings, Pay, New CEA Link, Operations, the Links Selector) | the page head ≤ 125px |
   | Admin at 1.15×, from "Change a Shift" to the first day | no gap past 14px |

   A new budget is a row here **and** a test there, in the same change. Put the before and after numbers in the PR.
6. **Check the colour against its plan** (§0's first step; owner, 22 and 26 Dec 2026). Admin reads at a glance because everything on it
   that repeats wears what it means. On every state you photographed, **and in every email sent**:
   - **List what repeats, and what each MEANS in §3.4's words.** `states.spec.mjs` with `REF=1` writes the list for you
     (`<state>.colours.txt`: each repeated thing, its words, and the Satin colour of its fill, edge and ink). "Nothing" stays
     paper; anything else in grey is a fault, but for one: **"couldn't check" is grey**, because it is not a verdict.
   - **What does each colour already mean elsewhere?** Teal is annual leave on every page, so a tile teal for another reason is a fault too.
   - **A day being changed wears what it BECOMES** (§3.4 rule 3). **A count of a kind of day wears that kind** (Sunday shifts are Rest
     Day Working's; a weekend off, Rest's outline); any other count is plain.
   - **Orange is a warning, never advice**: a guide's tip is the plain box, and only "think before you go on" is `.info.warn`.
   - **A save that FAILED and an act that deletes are red**, a quiet button too (`.btn-destroys`). Work simply not saved YET is
     not a failure: orange, or Pay's dashed gold (§6).
   - **Compare the number, before and after**: the same run prints `COLOUR` (`colour-share.mjs`, `colour-census.mjs`), the share of the screen that is tinted and its hues.
     A hue that has gone, or a share that has fallen, is explained in the PR or put back. What to do about a low one: §3.5.

   Then the meaning joins "the colour register" in `e2e/satin-pages.spec.js`, which reads the paint.
7. **Run the checks**: `npm run check`; the e2e set for the pages you touched plus `e2e/satin-pages.spec.js` (its pop-up test
   reads every pop-up on the Calendar and Pay — **add your page to its loop if your pop-up lives elsewhere**); then §10's
   surveys for what you changed.
8. **Write it down**: a new or changed shared convention goes into this guide **in the same change** (§0.5).

### 0.5 What if Satin doesn't cover it?

1. **Name the job, then find its nearest neighbour** in §0.2 — the component that does the *same job*, not the one that
   looks alike. An overtime form is a form dialog; a "choose a week" is the date picker; a status beside a title is the pill.
2. **Use it as it is** if the difference is only words or content. A new pop-up, a new section, a new field: zero new CSS.
3. **Extend the shared part** when the need will recur — a second page wants it, or it is a variant of an existing role.
   Change the shared rule (`shared*.css`), check every page that inherits it (photograph each), and add a guard where it can
   fail silently.
   **Write it where the next screen will look**: a rule that would hold on a second page goes in §0 to §7, never only in one
   page's section.
4. **A genuinely new pattern** — a role no row of §0.1 or §0.2 covers — is a decision: build it once, photograph it beside
   the nearest Satin pattern, and ask the owner before it spreads. When it is accepted, it gets a row in §0.2, its rules in
   §3–§7, and a test.
5. **Never a page-specific override** to make one screen look like the shared part: fix the shared part, or use it.

### 0.6 A small change — how much of this do I need?

§0 whole is for something new. For less, this is enough, and **the last column is never skipped**.

| Your change | Read | Prove it |
|---|---|---|
| **Words only** | §9 and `.claude/rules/staff-copy.md` | the page on the reference phone at 1.3× if they grew: no lone word, nothing cut. Tips, guides and notices that quote the old words |
| **One more button, field, pill or row** on a card that exists | its row in §0.1 or §0.2, then §7.1 | the card before and after at 1× and 1.3×, how much taller it is, a Tab to the new thing and back, the page's own e2e tests |
| **A colour, a size, a corner** | its table: §3.4, §5, §4.2 | every page that inherits the rule, not only the one you were asked about; §0.4 step 6 for a colour |
| **A state that was missing** | §6, §6.14 | the state joins `STATES` in the same change |
| **A new card, tab or pop-up** | all of §0 | all of §0.4 |
| **A new page** | §0, §11. It earns one when it is a job of its own that somebody would look for by name in the menu; otherwise it is a card on the page that has the job | all of §0.4, and `scripts/app-pages.mjs` |

---

## 1. The idea, in one sentence

**One light sheet under one navy frame; a colour always means something; a shape always says what a thing is; no
space is spent on nothing; and one thing on each screen is the loudest: what you came for.**

![A page of the app with its frame, its sheet, its head, an open section and its folded list named](pictures/page.png)

Everything else follows from those five clauses:

| Clause | What it rules out |
|---|---|
| *One light sheet under one navy frame* | cards floating on navy; a page that is a stack of separate boxes |
| *A colour always means something* | colour for decoration; two meanings for one colour; one meaning in two colours |
| *A shape always says what a thing is* | a round thing that is not a button; a pill that is not a state; a square button |
| *No space is spent on nothing* | a card taller than what is in it; a band for one button beside room for it; an empty message line held open; a control drawn taller or wider than its job (§0.1, Acts); a gap left to "balance" a layout |
| *One thing is the loudest* | an arrow as solid as Save; every section explaining itself before anyone asks; a page's name smaller than the month beside it |

## 2. The standards every screen is held to

1. **Clean and cohesive first, down to the smallest detail.** Every screen is built from the same few recipes — one card,
   one row, one pill, one field, one pop-up (§0.2) — so that any two pages read as one app. Every corner, circle, type size,
   height and gap comes from the short lists below, and the checks (§10) prove it. Clean means nothing on screen that is not
   doing a job: no second edge round a box that is already a box, no tint behind a thing that means nothing, no line that says
   the line above again.
2. **Compact: no unnecessary white space, inside a button included** (owner, 9, 20, 21 and 26 Dec 2026). Space separates groups and gives a control
   its reach; it is never filler (§7.3).
3. **Never taller without a written reason**, beside the rule that makes it so (§7.2).
4. **Every control reaches 44px**, however small it is drawn (§7.1).
5. **Larger text never cuts anything off**: a cell grows, a name wraps (§8). The one exception is Team View's names, the owner's choice (§12).
6. **Both phones, equally.** Android and iPhone; 375px is the design width, 320px must still work, and a short phone (iPhone
   SE, 667px tall) must show the whole month.
7. **Words that teach** are the app's (`.claude/rules/staff-copy.md`); how design changes touch them is §9.
8. **Change for change's sake is rejected** (owner, 6 Dec 2026). A change has to be better, not only different, and the
   before-and-after pictures exist to show it.
9. **Colour that means something is shown** (owner, 9 Dec 2026). The rules on colour are **never a reason to leave it out** (§3.4 rule 8).
10. **Every state, every bar, every helper is Satin's.** What no rule names goes unstyled and nothing fails, so every state is
    photographed (§0.4), every bar that stays on screen is photographed stuck (§6.10), and `e2e/satin-residue.js` reads the
    screen for marks no Satin recipe draws (§10).

---

## 3. Colour

Colour's one home: what each means, and its token (§3.1); the kinds of day (§3.2); how strongly (§3.3); the rules (§3.4); adding more (§3.5).

![The kinds of day, how something stands, now, a page and an action, each in its colour](pictures/colour.png)

### 3.1 What each colour means

| Colour | Means | Never means | Token |
|---|---|---|---|
| **A tint** (a kind's colour, lightly) | *a meaning* — a kind of day (Early, Late, AL…), or a page (Pay, Settings…) | decoration, or "selected" | the `--k` / `--ink` pairs of §3.2; a page's own |
| **Solid navy** | *an action* — a button that does something (never the arrows: §4.2) | a chosen option; a heading's background | `--primary-blue` |
| **Gold** | *now / where you are* — today, the current page, "This week" | "ready to save", a chosen option, an action | `--accent-gold` |
| **Paper** | *nothing* — the ground everything sits on | — | the ground `--surface`; a card `white`; a sunken track or field `--surface-sunken` (`--field-bg`) |
| **A breath of navy** (4–8% navy in white) | *marked* — a ticked day, your own row, the row that is open; and the quiet acts. A thing CHOSEN is raised paper (§6) | a colour with a meaning | `color-mix(in oklab, var(--primary-blue) 4–8%, white)`; which N, §3.3 |
| **Error red** | *it failed, or it destroys* — a save or a tap that failed, "Delete selected" | a warning; a part the page could not read (grey, §6.14) | `--error-red` (`--error-bg`, `--error-text`) |
| **Orange ink / tile** | *a warning* — think before you go on | a kind of day (except Early's own orange) | `--orange-text` ink with ⚠ |
| **Green** | *good news* — saved, done; money that is yours | a page (except Pay's identity) | `--success-text` on a green quiet tint; Pay's own `--green` |

**Words** are `--text-dark` (main), `--text-mid` (a label) and `--text-light` (quiet), and never lighter than `--text-light`. **Hairlines** are
`--border-light`. **A field's edge** is `--border-control`, 3:1 on every ground: `--field-border`, 1.5px, for a page's text field, and an inset 1px
shadow of it for a pop-up's. Every other edge is an inset 1px shadow of the hairline.

The most important line in that table: **gold is now, and only now.** Its one exception is Pay's: a figure that came from
your calendar is a gold tint (§6.7).

### 3.2 The kinds of day

One `--k` (the kind's colour) and one `--ink` (its words on its own tint), written **once**, for screen and paper,
in `shared-header.css` → "THE KINDS OF DAY". A surface that draws a day joins its kind's list there, never restating the pair.

| Kind | `--k` | `--ink` |
|---|---|---|
| Early | `--orange` | `--orange-text` |
| Late | `--blue-sky` | `color-mix(in oklab, var(--blue-sky) 78%, var(--primary-blue))` — darkened: on its tile plain sky is only just readable (4.6:1) |
| Night | `--night` | `--night` |
| Spare | `--purple` | `--purple` |
| RDW | `--rdw` | `--rdw-text` |
| AL | `--al` | `--al-text` |
| Absent | `--absence` | `--absence-text` |
| Other (Training, etc.) | `--other` | `--other-text` |
| A shift change (Admin's "Shift") | `--ot` | `--ot-text` |
| Rest, and Admin's and the roster review's **Rest Day** | — | **outlined grey, no fill** (owner). Its pill, chosen, is white with a 2px navy edge: it has no fill to turn solid |

### 3.3 The recipes

Mix in **OKLAB**, never OKLCH, which swings a tint's hue on the way between two colours. (Older rules still say `in oklch` with pure white or black:
those have no hue to swing, so both give the same colour, and there is nothing to change.)

| Recipe | Fill | Edge (inset 1px shadow) | Used for |
|---|---|---|---|
| **Tile** | `color-mix(in oklab, var(--k) 16%, white)` | `color-mix(in oklab, var(--k) 46%, white)` | a day, a chip, a page tile — on paper **and on navy** (the bar, the menu, a navy act's tile) |
| **Quiet tint** | `--k` 10% | `--k` 34–46% | a pill at rest, the year's leave card, a receipt, a **status pill** (its edge: green 38%, orange 40%) |
| **Solid** | `var(--k)` | none | a chosen meaning (an AL pill when picked) — ink white |

**Edges are `box-shadow: inset 0 0 0 1px …`, not `border`**, so an edge never changes a box's size. Exceptions: a page's
text field (Pay's hours, Admin's times, the menu's and a picker's search) keeps `--field-border`'s 1.5px edge; every dashed edge;
the month's cell; the leave sheet's year card. A pop-up's `.dialog-input` takes the inset edge.

**The quiet navy has one strength per job** — `color-mix(in oklab, var(--primary-blue) N%, white)`:

| N | Job |
|---|---|
| 4% | a ticked or open row; a neutral box that only frames |
| 5% | an information box (a page's note, the New CEA Link lead); a navy tile's fill |
| **7%** | **a quiet act or control circle** — a secondary button, the `?`, the ▾, the ✕, the bell, the guide's PDF |
| 8% | an act that cannot be used yet; a row or column marked as yours (Team's own row, the new link's column in With mine) |
| 12% | a quiet act or control circle under the pointer (hover); the arrows 14% (§4.2) |
| 13% | the **edge** of a 4% or 5% box |

**On a tinted surface a quiet act is white**: its own 7% would vanish there (Pay's "Show days", New CEA Link's rows).

**A segmented control** is `--surface-sunken` with the `--border-light` edge, the chosen segment white with `--shadow-chosen`.
**Good news writes in `--success-text`**, never the lighter `--success-green`. **A page tile sits in the page's head, never in the masthead** (owner,
10 Dec 2026): the masthead is the same on every page — the menu (or back), the app's icon and its name — and where you are is
the menu's current row.

### 3.4 The colour register — one meaning per colour, on every page

**Every repeated thing wears the colour of what it means**, and a colour means the same on every page: peach is an early
wherever you meet it (owner, 8 Dec 2026).

| Family | Colours | Means — and only this | Where it is drawn |
|---|---|---|---|
| **Kinds of day** | §3.2's `--k` per kind; Rest outlined | a shift, a day, or a choice *about* that kind of day (Prefer lates is Late's blue; Work Sundays is RDW's) | the month, Team, the day and leave sheets, Admin's week rows, the leave picker, Saved Changes, the type pills, Pay's rate tiles, New CEA Link's weeks and its "What it means if you…" choices, the Selector's month, the roster review's days (each wears what the roster writes) |
| **Status** | green · orange · error red | done, more, new, **money that is yours** — needs doing, fewer, moved — failed, gone, destroys | Settings', Operations' and Pay's section tiles, a guide's verdicts, receipts and errors, Pay's take-home, Holiday Pay Premium and back pay |
| **Now** | gold | today, this week, the page you are on | today's ring and disc, "This week", You are here |
| **A page** | the page's own colour | that page, as a destination or as itself | the menu's tiles, a page's head, a notice's badge, a page's bar in Operations' Usage (it counts that page) — **never a meaning inside a page** |
| **Structure** | navy, a breath of navy, paper | an action; a chosen item; nothing | buttons, chosen rows, the ground |

**The rules**

1. **A repeated thing wears colour only when it has one of these meanings.** With none, it stays paper or a breath of navy. A
   new meaning gets a new family agreed with the owner, or no colour: it never borrows one. (A proposal's identity, for one,
   takes no colour.)
2. **One strength for a thing that *is*:** the Tile recipe. The Quiet tint is for a pill at rest, a chip and a receipt. No
   other strengths, and **no gradients**.
3. **A state is told by a sign, never by more tint.** A day being changed takes its NEW kind's tile with a **2px edge** in that
   kind and its box ticked; a saved change keeps its kind's tile and the navy **Saved** tag, orange **⚠ Updating** while Save would write over it, red **⚠ Removing** while Save would delete it; something **outside what the page
   shows** — your days before a proposal starts — is its kind's **dashed edge, no fill**: dashed is "not part of this". The one
   dashed edge that is not: Pay's **gold dashed edge** on a figure not yet kept (§6), gold and filled, so it never reads as a
   grey "cannot be chosen".
4. **Solid colour is for a chosen meaning, for actions, and for a bar's parts** (§6.16), and white words go only on a solid colour that holds 4.5:1 for
   them — never on Early's orange or on gold; those take their ink.
5. **A page's colour stays at the door.** Inside a page, its colour is its head's tile and nothing else, so a page's own
   content can wear its meanings without competing with the page.
6. **Colour is never the only sign.** Every coloured thing also says what it is, in its words or its emoji.
7. **A section is a tile only where it shows a status** (owner, 9 Dec 2026). Settings, Operations and Pay are the card pages
   whose sections say where they stand, so theirs lead with a 28px tile in that status, and a section there with no status of
   its own takes the breath of navy, so the column reads as one. Every other card page's section leads with a bare emoji. A
   section that gains a status gains the tile; none gains one for looks. Held by `e2e/satin-pages.spec.js` → "every Pay section
   leads with its tile".
8. **Where a thing has a meaning, it shows it** (owner, 9 Dec 2026). Rules 1–7 say what colour may not do; read alone, they make
   "no colour" the safe answer. So, before a screen is done: every repeated thing with a meaning in this register wears it, and
   no change makes a meaning greyer than it was. Held by `e2e/satin-pages.spec.js` → "the colour register", and
   by `e2e/satin-colour.js` on every state.

### 3.5 Adding colour — how to make a dull screen better

§3.4 says what a colour means; this is how to use more of it well (owner, 23 Dec 2026). **Colour is added by finding a
meaning that is shown in grey, never by choosing something to brighten.**

**The steps, in order. Stop at the first that fits.**

1. **Do the colour plan on the screen as it stands** (§0, its four steps): what repeats, and what each means.
2. **What means nothing stays paper**, and that is the right answer.
3. **Colour the biggest thing that carries the meaning, once.** A whole row in its tint reads from a metre away; a dot in the same
   row does not. Then nothing inside it is tinted again: a chip on a tinted row is white, or only its edge.
   A note inside a tinted card too: white, with its colour in its edge and its first words (the Railcard and Rangers guides).
4. **Let the subject be the strongest** (§1). One solid colour on a screen, on the act or the chosen thing; tints for what things
   are; quiet tints for what supports them. Where everything is tinted alike, fade the supporting parts rather than deepen the
   subject.
5. **Look at it in grey, then at arm's length.** With the colour gone it still says everything (rule 6), and from a distance the
   first thing seen is the one the screen is for.

**How much is enough.** The share of the first screen that is tinted, measured on the reference phone (`REF=1`, `COLOUR`; 25 Dec 2026).
It is a comparison, not a target: a screen well under its kind is a reason to do step 1 again. **A pop-up's share counts the dimmed page
behind it** (the leave sheet reads 51%; the sheet itself is 10), so compare a pop-up only with itself.

| Kind of screen | Tinted | Measured |
|---|---|---|
| Made of days: the month, a week | 24–30% | the month 24, Admin's week 27–30, Team 28, the roster review 28 |
| Figures and settings | 12–22% | the pay estimate 16, its breakdown 22, Settings open 13 |
| Reading, and folded sections | 2–6% | Operations folded 2, open 5.5, the Staff Guide 5 |

**Tints that look alike.** Six pairs are near enough to be one colour as a tint, for everybody: **Late, a shift change and Settings'
indigo**; **Other's green and good news**; **AL's teal and good news**; **Early's orange, a warning and gold**. To a colour-blind
reader RDW and Absent, and AL and Absent, join them. So two of a pair never sit side by side told apart by the tint alone: each keeps its word
or emoji, and in a chart its label.

**The words on a tint.** `--ink` on its own tint is 5.9:1 or better for every kind, and `--text-dark` is 8.7:1 or better on all of them, so a long
line on a tint is `--text-dark` and only the short word that names the thing takes `--ink`. Error red is the exception: `--error-red` on its tint is
4.0:1, so words there are `--error-text`. White on a solid holds for every kind but **Early's orange (2.2:1) and gold (1.6:1)**, which take their ink.

**A tint is quiet on paper**: 1.0–1.4:1, so the inset edge is part of the recipe, not a decoration. A tint without its edge disappears in
sunlight on a phone.

**A new colour is a new meaning, so it is the owner's decision** (rule 1). Bring them: the meaning in one sentence; why none of §3.4's families
says it; its tint beside every colour in the list above; and its ink at 4.5:1 on that tint. Then it is a token in `shared.css`, a row in §3.4,
and a case in "the colour register".

---

## 4. Shape

![A circle is a control, a pill is a state, a rounded square is a thing, and the corners in use](pictures/shape.png)

### 4.1 What each shape says

| Shape | Says | Examples |
|---|---|---|
| **Circle** | *a control* — press it | menu, arrows, ✕, ?, open/close, edit, delete, the bell |
| **Pill** | *a state* — this is how things are | "This week" date pill, "Changed", "Saved", "2027: 30 left", type pills, "All staff" |
| **Rounded square** | *a thing* — a day, a page, a card | the month's cells, page tiles, the year card, a saved change |

**A pill is wider than it is tall**, or its short word ("AL") makes it a circle, and a circle is a control. A type pill is 34px tall, for
a thumb too (its 44 is reach, §7.1), and 52px wide at least; on a narrow phone the bulk bar's are 48, and a day's six 40 to 44, so they share one line.

**A day's corner says one thing** (owner, 8 Dec 2026). The date stands alone at the top left. The top right holds what the day
IS or PAYS when it is something you would otherwise miss — ⭐ a bank holiday, 🐣 Easter, 💷 payday, ✂️ the cut-off — and
otherwise the shift's emoji, which the day's word already says. Christmas Day's mark is the tree at its foot, its bank holiday
included, and is never repeated in the corner. The day sheet lists every marker.

### 4.2 The sizes — the only ones there are

**If a value is not in these tables, it is a bug.**

**Corners**

| Corner | For |
|---|---|
| **7px** | a chip in a list (Team's cells, a base shift, Saved Changes' kind, "Who's on with me" shifts); a segment inside a 10px track |
| **10px** | a tile (a month cell, a day row, a page tile, a saved change, a list row, a segment) |
| **12px** | a button, a field (`--radius-button` / `--radius-field`), a segmented track |
| **14px** | a card (the year card, the bulk card, the day sheet's shift tile, a list of rows) |
| **24px** | a sheet (`--radius-panel`) — every sheet, the page's sheet, the bars |
| `--radius-pill` | a pill |
| 6px · 4px | the app's own tick box · the key's tiny swatch |
| 8px · 12px | a tile of 28px or less · the withheld month's 48px tile: a corner grows with its square |

**Circles**

| Size | For |
|---|---|
| **40px** | the masthead's menu, the one control on the navy frame |
| **36px** | every control circle that MOVES or CLOSES — the arrows, a sheet's ✕, the bell, edit and delete — **quiet**: a breath of navy (7%), its mark navy; under a pointer 14% for the arrows, 12% for the rest; switched off, a hairline with no fill and light ink. **Solid navy is for the act** (Save, Sign in, Fill from calendar), so the arrows are never the darkest thing on the screen |
| **28px** | a section's ? and open/close — **the helper key**: filled with a breath of navy (7%), no edge, its ? navy 700, its open/close a **drawn chevron** (two 2px strokes, turned with the section), bare on a folded row. Smaller than the other circles, so it never outweighs a section's title (owner, 9 Dec 2026). Reach 44 (§7.1) |
| 26px | the member's initials in the menu (an avatar, not a control) |

**Tiles** — a square on the 10px corner holding one emoji, **the emoji half the tile**. **It grows with the reader's text**: `width: max(40px, 1.3em)`, the height the same, in an `auto` column — a fixed one let the emoji hide it at 2× (`crowdedText`, `e2e/helpers.js`)

| Size | For |
|---|---|
| **48px** | the door's head (sign in) — the whole screen is about that page |
| **40px** | a card page's head (§6.2), a guide's head, a pop-up's head (§6.1; About's is 44) |
| **36px** | a menu row's tile, an Error Log row's |
| **34px** | the app's icon on the navy masthead |
| **32px** | the Calendar's bar and the Links Selector's; a row's icon in a list — the menu's Latest rows, Tips' lessons, About's links, a pack file, the day and leave panels' ways on (Leave dates), New CEA Link's row to the Links Selector |
| **28px** | a section's tile, on a page whose sections show a status (§3.4 rule 7); a menu row on a short laptop |
| **26px · 24px** | a report's heading inside a card (Usage, App Speed) · a small figure's emoji inside a row |

**The menu keeps ONE left edge and ONE column of names**, drawer and rail alike (25 Dec 2026): the app's icon, every tile, heading and
field on the edge; every name `--nav-col` in; a row's fill passes both by 8px and moves neither. A row's quiet line is one line, about 30
characters. Sign out is a quiet navy button, never red (`e2e/nav-drawer-look.spec.js`).

**Today's date** is a navy disc behind the gold figure, sized to the figure it holds: 11px in a month's cell (3px a side, so a
two-digit today clears the corner's emoji on a 360px phone), 13px in Admin's day row. A marker, not a control — so not a circle
size above.

---

## 5. Type

Inter, the app's only typeface. **Three weights: 400, 600, 700.** Figures that line up are `tabular-nums`.

**Every size drawn is one of the sizes below, and a role is drawn at ITS size on every page** (owner, 20 Dec 2026). Write a size
through its `--type-*` token where one exists. A new size, or a role at a new size, is a row in this table first, with its
reason; `e2e/satin-pages.spec.js` → "the type audit" reads what every card page draws and fails a size between the rows.

| Size | Role | Its class |
|---|---|---|
| **24–30px** / 700 | a figure that is the point (the day sheet's times, the year's leave), and nothing else | its own, `tabular-nums` |
| **20px** / 700 (`--type-title`) | the Calendar's month (and the Selector's), the door's "Sign in" | — |
| **18px** / 700 (`--type-large`), navy | **what a card page is about**: its name, Admin's week, Pay's payslip, a guide's name. Also a pop-up's title, and the masthead name, so a page's name is never louder than the app's | `.sp-page-head` (a page); `.dialog-title` (a pop-up) |
| **16px** / 700 | the menu's own name (at 18 it takes two lines in the 288px menu); the masthead name on a phone under 360px wide | — |
| **15px** / 600 (`--type-button`) | names in rows you go down or tap through, inside a section too (a day's name, the menu's rows, the breakdown's lines), a page's buttons | `.btn-action` |
| **14px** / 700 (`--type-body`) | **a section's title on a card page**, navy (16px beside the rail); a long name on a row (a saved change's date); a card's own title inside a section ("This tax year so far") | the `h2` in `.card-header-toggle` |
| **14px** / 600 | a field group's name (Pay's rates, "Rostered Saturday"); the facts under a heading (Pay's hours worked); a pop-up's act, and one that opens more | `.dialog-btn` |
| **14px** / 400, `--text-dark` | prose — a sheet's or a pop-up's body text, a banner's message | `p`, `.dialog-message`, `.notice-body` |
| **13px** / 700 | **a heading inside a section** — a box's title (Pay's "From your calendar", Admin's "Apply to multiple days"), a subhead | the box's own |
| **13px** / 600 (`--type-label`), `--text-mid` | the quiet line under a heading ("G. Miller · CEA Week 15"; a dialog has none: what it asks is its message); **a field's name**; a small act on a list's row | `label.field-eyebrow`; `.btn-small` |
| **13px** / 400 | a section's opening line | `.card-explainer` |
| **12px** / 700 | **a pill** — 18px tall, 7px either side, whatever it says; its neutral is `--surface-sunken` | `.card-year-chip` |
| **12px** / 400 (`--type-small`) | hints, notes under a field | `.hint` |
| **11px** / 700 (`--type-badge`) | a chip on a row (7px corners: a rate, "Scheduled", a guide's tag), column heads | the row's own |

- **Nothing under 11px**, on a phone too.
- **No heading inside a section is bigger than the section's title**; the names in its rows are 15, lighter than it. Held by `e2e/satin-pages.spec.js` → "every card page opens the
  same way".
- **A card page has three title sizes, and no others: 18, 14, 13** (owner, 22 Dec 2026). What the page is about, a section, a heading
  inside one. A guide is a document, so its sections stay at 18: its cards' own names, inside them, are 15.
- **Titles** carry `letter-spacing: -0.02em` (a section's title, -0.01em). Sentence case, but for a section named after a thing ("Work Email", "Saved Changes"); **shift badge codes keep
  their capitals** (owner).
- **One reading rhythm: words that run to a second line run at 1.4** (owner, 10 Dec 2026) — a section's opening line, a hint, a
  note, a pop-up's body, a list, the page head's line. Headings, buttons, badges and pills keep their own. Held by
  `e2e/satin-pages.spec.js` → "one reading rhythm".
- **A page's quiet line wraps plainly, never `balance` or `pretty`**: `balance` breaks the first line early and leaves a white band
  on the right, and Safari's `pretty` moves more than one word down. A `&nbsp;` between its last two words keeps a last word from
  standing alone. Titles may balance: they are one or two words. **A pop-up's sentence never balances either** (`--wrap-prose`), and **two
  dates in one sentence are two rows**, words left, dates right (owner, 27 Dec 2026: the day panel's cut-off, `.day-detail-cutoff`).

---

## 6. States — how each one looks, everywhere

![Twelve states: today, chosen, marked, being changed, changed, not yet kept, cannot be chosen, refused, a warning, good news, destroys, empty](pictures/states.png)

| State | Look | Not |
|---|---|---|
| **Today / now** | the **gold ring**; its date number in the **navy pill with gold digits** | a gold fill |
| **Where you are** (current page) | the page tile's **gold ring**; "You are here" in the menu | a solid pill |
| **Chosen**: the one answer of several | **raised paper.** On a sunken track (tabs, year chips, quick ticks) its lift says it; in a list or calendar you pick from, a **navy edge** and a navy ✓ (§6.1) | gold; the page's colour; a navy fill, which is a button |
| **Marked**: ticked, yours, or open while you work | **a breath of navy on the row** | raised paper, which is an answer |
| **Becoming something** (a day being changed, a range being chosen) | **the Tile of what it will become, with a 2px edge** — leave's teal, absence's grey — and its box ticked (§3.4 rule 3) | gold "ready to save" |
| **Yours, not yet kept** (Pay only: a figure from your calendar, counted in the estimate, not saved) | the figure's **gold tint with a dashed gold edge**, and the save line counts it (owner, 19 Dec 2026) | a grey dash (that is "cannot be chosen"); a warning colour (nothing is wrong) |
| **Changed** (saved, differs from roster) | its kind's Tile and the navy **"Changed"** / "Saved" tag; the old value struck through. The day panel has no tag: its words beside the struck shift say it | a box of its own colour |
| **Cannot be chosen**: an ANSWER this day or grade does not have | **dashed grey outline, struck word, no fill** | faded (a fade fails contrast) |
| **Error**: something the reader did was refused or failed | the error's **tint + edge** on the thing at fault, its words in error ink with ⚠ | a red box inside a box |
| **Warning** | ⚠ and the orange ink in a quiet line; in a question sheet, an **orange warning tile** | a yellow banner |
| **Good news** | a **green quiet-tint tile** with success ink | — |
| **Destroys** | error red **fill** for the act; beside a navy act, the quiet tint in the error's colour (`.btn-destroys`), never a grey button; a two-tap **"Delete?" pill** in the error tint | navy |
| **Waiting · empty · couldn't be read · working · an ACT not usable yet** | §6.14: a quiet line, never a colour or a box | a spinner alone; an empty card |
| **Under the pointer** (a mouse) | the thing's own colour a shade deeper | a new colour |
| **Saved** | the green receipt under the act that saved it. Where the save redraws what you were looking at (Admin's week), a **navy bar at the foot** says it too: its ✓ in a tile, the words, and after a save or a delete **Undo** in the bottom corner, white as the Unsaved bar's Save. One box and one place whatever it says (owner, 28 Dec 2026) | a toast alone: it is gone before a slow reader finds it |
| **An estimate** | "≈" before the figure, a space between | "approx.", "~" |
| **An absence** | the 🪑 and the word "Absent", in its grey | a reason, anywhere (CLAUDE.md) |

**The focus ring follows the surface it is drawn on**: navy (`--focus-outline`) on paper, every white pop-up and the menu; the
light ring (`--focus-outline-light`) inside a button on the navy bars; gold only on a surface that stays navy. Each reaches 3:1
against what is behind it, and **a surface you recolour takes its rings with it, in the same change**. Held by
`e2e/satin-pages.spec.js` → "every focus ring stands out from its surface".

**Chosen is shown by shape, weight and lift, not by colour alone** (owner, 8 Dec 2026: no navy edge in a track). Raised paper is about 1.1:1 against
its track, under the 3:1 WCAG 1.4.11 asks of a state; the owner chose it over an edge, so its bolder words and shadow carry it. **It is always said to
a screen reader too**: a button that stays pressed `aria-pressed`, one of a set of tabs `aria-selected`, the page or date you are on `aria-current`.

**No box inside a tinted thing.** A note, a warning or a question inside a day row (already tinted with what it is becoming) is a
quiet line under a hairline, never a third coloured layer.

### 6.0 The messages an edit gives — the states above, applied

Every box Admin shows while you change something (`admin-grid.css`):

| Message | Looks like |
|---|---|
| A saved day **being changed** | the tint of what it becomes; the navy tag |
| A saved day **being removed** (its pill un-pressed) | **paper, edged in the error's colour**: it destroys a record; the "⚠ Removing" tag |
| A time the save refuses | the error's tint + edge on the row, ⚠ in error ink under its hairline |
| A save that **failed** | the error's quiet-tint tile, under Save; in a pop-up, above the acts (§0.3 A) |
| A save that **worked** | the green tile; the receipt opens inside it |
| An Other day **paid as RDW** | ⚠ and the warning ink, a quiet line in the row |
| A range's **preview** ("2 days of Annual Leave…") | leave's (absence's) quiet-tint tile, its words in that kind's ink |
| The year **running low** / **over the allowance** | the figure in the warning / error ink; the note the **error pill**; the folded section's datum the same colours |
| A change **deleted** from the list | the green tile, 16px in from the card's edges like every receipt |

**A row in a list answers in its own place.** It worked: the row becomes its own green line where it stood, and takes the focus the act had.
It failed: the row takes the error's tint, the words go under a hairline inside it, and the act stays to be pressed again.

**Nothing is invented for these** — every one is a row of the table above. A message that needs a look this table does not have
is the signal to stop and ask, not to add a colour.

### 6.14 Waiting, empty, failed, working — the other states of every part

A part of a page that reads something has four states besides the full one, and each is what somebody sees on a bad signal at 22:00. **Design them
with the full one, and photograph each** (they join `STATES`, §10). None of them takes a colour, a box or a picture of its own.

| State | Looks like | Says | Built with |
|---|---|---|---|
| **The page is waiting** | the loading sheet, never one of your own (§6.8) | — | `page-waits` |
| **A part is waiting** | one quiet line where the content will stand, 13px `--text-mid`; a list of equal rows may show three `.skeleton-row` shapes instead, the app's one moving gradient | "Loading…", "Checking…" | `aria-busy="true"` on the content, taken off on **every** way out, a failure's included |
| **Empty** | one quiet line in the same place. Where empty is good news, "✓" first | what will be here, and what puts it there: "No recorded changes yet. Leave, absences and shift changes show here once recorded." | — |
| **Couldn't be read** | a quiet line in `--text-mid`: grey, because it is not a verdict on anybody. The quiet act 10px under it, its words' width | "Couldn't load the usage figures — check your connection." and "Try again" | `.btn-action.btn-secondary.card-retry-btn`: `cardLoadError` ([`operations-reports.js`](../../operations-reports.js)), `retryButtonHtml` ([`admin-period-dates.js`](../../admin-period-dates.js)) |
| **Working**: an act has been pressed | the act stays where it is, at the width it had, and its words change; nothing else moves | "Saving…", "Sending…" | disabled before the first `await`, so a second tap cannot send twice; past 8 seconds, at once with no signal, [`slow-save.js`](../../slow-save.js) says why |
| **An act that cannot be used yet** | on paper, 8% navy with `--text-mid` words; on the navy bars, faded to about half | the reason, in a quiet line beside it, unless the empty field above says it | `:disabled`, drawn for every card page in `shared-cards.css` |

- **It failed, or it couldn't be read?** Something the reader pressed and did not get — a save, an upload, a document they tapped — **failed**: the error's
  red (§6). Something the page went to fetch by itself **couldn't be read**: grey, and never a tile.
- **Failed is never drawn as empty.** "Nothing recorded" is a fact about the person; "couldn't load" is a fact about the signal. A reader acts on the
  first and tries again on the second.
- **Keep the room.** A part that grows from one line to ten pushes the thing being read off the screen: put it last, or hold its height.
- **Keep the reader's place.** A redraw, a retry or an act that goes quiet must not drop the keyboard's focus on nothing: a disabled button lets go of it, so give it back when the act fails (`cardLoadError` moves it).

## In front of the page

### 6.1 Every pop-up is one recipe

It lives in one list in `shared-overlays.css`, and a pop-up has no rules of its own: that is why it cannot drift from its siblings.

![A box that answers, then leads on, with each of its parts named](pictures/pop-up.png)

| Part | The rule |
|---|---|
| **Ground** | the page under it dimmed to 45% navy; no blur |
| **Shell** | paper (`--surface`), 24px corners (a phone's sheet: top only), the sheet shadow |
| **Head** | the title 18px/700, left, starting at the panel's side; **one** quiet line under it (13px/600); the ✕ the quiet 36px circle, **14px in from the panel's corner** — whatever the panel lays its rows out in |
| **A page's pop-up** | the page's **tile** (40px, the page's colour) leads the head — a notice: tile + its page's name and "Posted 16 November 2026", then the title full width beneath; About: the app's tile and name, then **the page you are on as its badge**, beside "Up to date" (none on the Calendar's month) |
| **Body** | prose 14px dark, bold in navy; a section is a quiet 12px label with a hairline above it; a list of things is rows whose icon sits in a **32px tile** |
| **A list to choose from** | 48px rows under inset hairlines; the group label carries a **count pill** ("CEA 25"); the one you have is **a white card with a navy edge at 3:1, its name bold, its navy ✓**; the search is the app's field with a magnifier. Names stay plain: no coloured initials (§12) |
| **A month to choose from** | headed like the month: the title between the 36px quiet arrow circles; today the navy disc with gold digits; the chosen week a white band with a navy edge across its row, a chosen day ringed in a 2px navy line — a line, never a navy fill; today inside the chosen week keeps its gold ring |
| **Acts** | 44px, 12px corners, **14px / 600** — a size under a page's 15: navy for the act, a quiet navy tint for "Cancel"/"Not now", red for a destroying act; full width, stacked, in a notice |
| **Sides** | a sheet 20px, a centred pop-up 18 (§7.3). On a computer a pop-up takes a set width: `--modal-standard` (400) or `--modal-wide` (460). Its own width: the day and leave sheets (the standard, never under 360), the Daily Huddle 760, a photo up to 960 |
| **"More below"** | the fade reaches the panel's edge (with an 18px foot it is moved down by 18px) |
| **Its height** | what it holds, each time: a sheet whose choice brings a shorter answer gets shorter, and its tabs move with it. Holding the tallest leaves bare paper. On a short laptop (1280 × 650) its title and its acts are both on screen (§8) |
| **Waiting, empty, unread** | the head and any tabs stay; only the body changes (§6.14). Rows that are coming keep their height |

**The pop-ups that are more than a list or a question:**

| Pop-up | How it wears the recipe |
|---|---|
| **Sign in, and its family** — the form, the Calendar's "sign in again", "Set your own password", a page's "not for your login" | below |
| **A document's short answer** — the Circular, the Newsletter, the Huddle with nothing to read, the menu's info panel | ONE card whichever it is and wherever it was asked for: a short sheet from a phone's foot, the standard pop-up (400) on a computer (`.lb-foot`). Its head: the document's navy-tinted tile, its name, the issue's date if it has one, the ✕; no hairline. Then one 14px line, and the navy act full width where there is one. None yet says who puts it there or when; one you tapped and could not have is the error's tile and "Try again" (§6: something you did failed). Held to the pixel (`calendar-documents.spec.js`) |
| **An address with no page** (`404.html`) | the launch's navy with one card, as "We've moved" has: the app's icon, its name, "That page isn't here", one sentence, one navy act. No menu: nothing of the app has run |
| **A box that answers, then leads on** — the day, your leave, Travel (the owner's pattern for the next one, 27 Dec 2026) | A sheet from a phone's foot, a centred pop-up on a computer. From the top: **the head**; **the answer**, one card with 14px corners tinted in its subject's colour (the day in its kind's, today ringed in gold; your leave in teal); **where you can go**, one white card with 14px corners, 48px rows and an inset hairline between, each row a 32px tile in the colour of the place it opens, 15/600 words, and its mark at the far end: › in the app, ↗ out of it. The whole row presses, sinks under a mouse, and wears the navy ring from the keyboard, its hairline standing down. No navy button: nothing here is finished. A box that only leads, as Travel does, has no answer card. Copy `.day-detail-actions` ([`index-panels.css`](../../index-panels.css)) |
| **A ? beside a card** (Tips) | the card's own emoji on the page's 40px tile, then the card's name. The lessons are rows on white cards with 14px corners, one card to a heading: a 32px tile, a name in bold where the lesson has one, then its sentence. **The tile is grey unless the lesson is about a kind of day or pay, and then it wears that kind's colour** (`kind`, [`tips-render.js`](../../tips-render.js)). No run of words passes 45 (`tips-render.test.mjs`): a longer lesson is a sentence and its points. A page's own ends with a row to its guide (`guide`) |
| **The Glossary** | the same panel, the app's search field under its head and still while the words move. A word wears its colour from the Calendar. Typing keeps the panel's top where it is and shortens its foot. Opened from a card, "‹ Back to …" stands under the title |
| **About's rows** | the "where you can go" of a box that leads on (above): a 32px tile in the colour of the place it opens, name, ›. A row that opens nothing in the app (Print, Report a bug) keeps a grey tile and no › |
| **A photo, whole** | on paper: the photo inset 10px with a 14px corner (24 − 10), its credit the quiet line, the ✕ a paper disc over the photo's corner. **Exempt, by reason:** the credit's links are inline text links (WCAG's inline exception), and the ⤢ on a photograph is the rows' 32px tile, not a circle — the whole photo is the control |

**Sign in is a page, not a box.** The masthead stays (its ☰ only where the page underneath can be used signed out: the Calendar), and ONE sheet starts
where the page's own will, 3px from the edges with the 24px corner. From the top:

1. **The door's head**: the page's tile in its colour (📅 gold, 📝 Admin; 🔒 for setting a password), "Sign in" at 20px, the page's name as the quiet line.
2. **The page's own words** as prose, then the app's fields. One not yet usable is "cannot be chosen"; "Show" is a 7px chip.
3. **The navy act**, full width. A refusal is the error's tile with ⚠.
4. Under a hairline, **"Can't get in?"**, a second section with two quiet acts of one width: ask the admin, and "I have a code from the admin", which turns
   the same card to its code (the head says "Sign in with your code"; the code, then the new password twice).
5. **The way back**, a navy word, full width.

**THE ONE EXCEPTION: an occasion notice keeps its own dark card** (owner, 9 and 10 Dec 2026). Christmas, the New Year and
Valentine's Day wear `.notice-lb-content--season`, each with its own three colours, on a dark, blurred backdrop, never Satin's
paper: every Satin notice rule excludes them, and `e2e/satin-pages.spec.js` → "the occasion cards keep their own dark look" holds
them. A future occasion joins the same way: `/new-notice` → "Is it a notice at all?".

**Rules the pop-ups and the pages share**

- **A control says what it does.** The colleague picker (Calendar, Admin) is the quiet pill — `--surface-sunken`, a
  `--border-mid` hairline, navy words, its chevron inside, 28px with a 44px reach — because bare words did not read as a control
  (owner, 10 Dec 2026). The month and the week stay words and a chevron between arrows: that convention everyone reads.
- **No sentence says what the head has just said** (owner, 10 Dec 2026). A line of help earns its place by adding something.
- **A one-line choice is the compact segment**: a 30–34px segment in its sunken track, a 44px reach by an invisible pseudo-element,
  growing only if larger text wraps it (Team's grades, Pay's tax years, New CEA Link's proposals). An icon-over-word choice (the
  Selector's bar) keeps its height: it holds two lines by design, except on a short screen (§8).
- **Every calendar starts on Sunday**, the date picker's included, because the roster's week does (`date-picker.js` → `monthCells`).
- **The date picker's quick choices**: "This week" and "Next week" on a week jump, "Today" and "Yesterday" on a date field, but
  "Today" and "Tomorrow" on one that may go past today (its `max`), as the Huddle's does; the one that is now has its gold dot (`date-picker.js` → `_renderQuick`). A
  field whose own rule picks its date opts out with `data-dp-quick="none"`: the roster's week ending.

### 6.10 A bar that stays put — one recipe, photographed stuck

A bar that holds its place while the page moves under it is **paper, a hairline under it, and the soft navy shadow**: `--shadow-stuck`
(`--shadow-stuck-side` for a column stuck at the left, Team's names on a phone). A bar of the app's own at the foot is the **navy frame's**: white words on navy, its act white. A bar's look while it is stuck is a state like
any other, so each is photographed doing its job (`states.spec.mjs` with `-g stuck`).

| Bar | Where it holds | Looks like |
|---|---|---|
| Admin's week, the name in it | the top, while Change a Shift scrolls | paper, hairline and the navy shadow while stuck (`.is-stuck`) |
| Admin's unsaved changes | the foot | the navy frame: the count, Discard the quiet act on navy, Save the white act |
| Pay's take-home | the foot, while the figure is off screen | the navy frame: the figure white, its date muted |
| New CEA Link's tabs | the top | paper, hairline and the navy shadow while stuck |
| Team's names and day heads | the table's left and top | the sheet's paper, the gold ring on today's column |

**What stands in front of what** is a token, never a number (`shared.css`), lowest first: `--z-unsaved` (Admin's bar) · `--z-toast` · `--z-question` ·
`--z-drawer` (the menu) · `--z-lightbox` (every pop-up) · `--z-notice` (the document viewers, a photo) · `--z-login` · `--z-picker` (a list or a date,
opened over any of them). `createLightbox` gives a pop-up its layer; a new fixed bar takes `--z-unsaved`.

## On the page

### 6.2 A card page is Admin's recipe

Every card page takes the shared recipe — the masthead, the one sheet, the open sections divided by hairlines, the folded rows, the
fields and the acts are the same rules, not copies. What a page adds is only what it alone has.

**Every card page opens the same way** (owner, 9 Dec 2026), and `e2e/satin-pages.spec.js` → "every card page opens the same way"
measures them all together:

| Part | The rule |
|---|---|
| **The head** | the sheet opens on its name, because the masthead carries none: the page's tile at 40px, the name at 18px, one quiet line, a hairline under it. The head is the sheet's first thing, with nothing above it; tile and name share a top, so every page's name stands **14px** under the masthead |
| **An act in the head** | beside the name, 36px with a 44px reach, centred on the name's line: it never moves the name. **A ? for the whole page** is the 28px helper key there (Pay, the Links Selector) |
| **Signed out** | the head waits: the sign-in door has a head of its own that names the page (§6.1) |
| **An open section** | its title **14px / 700**; its header 12px above and 9px below, 5px under the title row; its datum a pill **beside its title** wherever every title on the page still fits on one line (`chipsBesideTitles`), else on the hint's line. Where the title leads with a tile, every line of the hint starts at the title's WORDS, never under the tile |
| **A folded section** | **a row of one white list** (owner, 22 Dec 2026): its tile, its name, its state as a pill, a bare chevron, and **its line under the name** (owner: "Folded sections shouldn't hide their descriptions"). The pill leads the line, on every section of the page, where one would not fit beside its name. Folded sections together share 14px corners and a hairline between, under their group's quiet label. Only its **?** waits for it to open |
| **Inside a section** | headings **13px**; the ? and open/close **28px helper keys**, which overhang the title row rather than set its height |

- **A folded section says where it stands** — a chip beside its title: the latest Huddle by date, "All set up", a count of what
  waits. It keeps its description too. A state is shown only when the page KNOWS it: this load's read of the server or this
  page's own upload, never the device's older copy, and a section with nothing to read shows none.
- **All set is one slim line**: 7px above and below, 13px words, a 10px corner, 32px in all (Settings' "You're all set",
  Operations' "Nothing needs your attention"). The to-do box keeps its room, because it holds rows to tap.

**A section whose thing is always there keeps its place**, and only its colour changes on the day it needs you; §0's "not on the page at all" is for
a card that is about nothing on every other day. **Where it goes** on Settings and Operations is the page's own groups ([PAGES.md](PAGES.md)).

### 6.3 The guides: the same values, through their own names

The guides load no app stylesheet, so Satin reaches them through `guide-shell.css` (their
paper is recoloured, never re-spaced, §6.12): their palette names (`--amber-bg`, `--green-bg`, `--info-bg`, `--text` …) point at Satin's
meanings and mixes, so all of them change together. The recipe — masthead, head, chips, headings, cards and their tints — is
`.claude/rules/guide-pages.md` → "Unified guide shell". The glossary is the shared Tips panel (§6.1).

### 6.16 Lists, tables, bars and charts

**Things you have, a row each** — people, uploads, saved changes — are ONE white list inside the section, as the folded sections are one:

| Part | Is |
|---|---|
| The list | white, 14px corners, a hairline between rows; never a box round each |
| A row | 8px over and under, 12px each side, 48px or more. Its name 15 / 600 in `--text-dark`; its facts under it, 12px, across the whole width |
| Its act | one `.btn-small` at the right of the name, named for what it does ("Hand back"); two or more, and the row opens to show them |
| One that needs you | the whole row is its Tile (§3.4), edge to edge in place of its hairlines, its act white; ⚠ and the words in orange ink |
| Its own answer | in the row (§6.0) |
| "Add another" | under the list, quiet, its words' width; beside the words when the list is empty |

Copy Operations' accounts, `.acct-status-list` ([`operations-accounts.css`](../../operations-accounts.css)). Waiting, empty and unreadable: §6.14.

**Ask first whether it is one.** Two columns of a name and a figure are **rows under hairlines** (Pay's breakdown), which read better on a phone. A
table is for figures compared ACROSS as well as down.

| Part | Is |
|---|---|
| A table's head | a sunken row, 11px / 700 navy, never navy-filled; "today" in it takes gold ink (New CEA Link's figures) |
| Its cells | 14px, `tabular-nums`, figures to the right (a comparison's, centred) and words to the left; hairline rows, no stripes, no column lines |
| On a phone | it scrolls sideways inside its own box, never the page's, with its name column held; it is never squeezed until figures wrap |
| A bar (a share, a comparison) | one line of colour on the sunken track, 8px tall, round-ended, **its figure beside it in words**: a bar is never read alone |
| Its colour | what the thing means (§3.4): a page its menu colour, a kind of day its own, a verdict its tone. Bars that only compare sizes are all navy |
| One bar in parts (how a whole divides) | the parts solid, 2px apart, in the order of the key under it; Rest is an outline; a part of nought is left out of the bar and kept in the key. The key is the count tiles, or rows (Pay's) |
| Several bars | one scale, from nought, the longest filling the track; every bar's name and figure start in one line down the page |
| A chart with axes | the app has none. Where rows of bars can say it, they say it better at 360px. One is §0.5 step 4: ask the owner |
| Beside another colour that looks like it | each keeps its word: §3.5's pairs |

### The numbers that moved

The code still cites these, so they still lead somewhere. What only one page has is in [PAGES.md](PAGES.md).

| Number | Now |
|---|---|
| 6.4 | [PAGES.md](PAGES.md) → "Links Selector": the Calendar's sister, a card page's head over the Calendar's own month |
| 6.5 | [PAGES.md](PAGES.md) → "New CEA Link" |
| 6.7 | [PAGES.md](PAGES.md) → "Pay Calculator" |
| 6.9 | [PAGES.md](PAGES.md) → "Operations" |
| 6.6 | retired with Trains, 20 Dec 2026 (`docs/DECISIONS.md` → "The Trains page retired") |
| 6.11 | retired with the Link Designer, which left the app on 23 Dec 2026 (`docs/DECISIONS.md`) |

## Arriving and moving

### 6.8 The launch — the splash and the loading skeleton

**The splash is the frame's own pieces at a launch's size** (owner, 9 Dec 2026): on the navy, the masthead's framed tile at 64px (14px
corner), the app's name in its two weights at 20px (the place white, the tool `--on-navy-muted`), and a 72px hairline of progress — white on
the frame's hairline track, never gold, because gold is now. The group sits a little above the middle. The Calendar's own markup and rules draw
it, so it is up from the first frame.

**The Calendar draws its own wait**, its month as ghosts, and a month it cannot show yet: [PAGES.md](PAGES.md) → "Calendar".

**A card page waits behind its own sheet.** It is CSS alone: until the page has drawn, `<body class="page-waits">` hides it behind
the navy frame, one paper sheet at 72px, and the page's tile, name and two sections as still ghosts, from the first paint and with no script. The sheet lifts when `<html>` carries `page-drawn` (`perf-reporter.js` →
`markPageDrawn`), so the reader sees the page whole, not its headings first. **It can never strand anyone**: the wait ends itself
after 3s. Held by `e2e/satin-pages.spec.js` → "waits behind the loading sheet from its first paint" and "the loading sheet goes the moment the page says it is drawn".

**Nothing moves once the page is shown.** Layout shift stays under 0.1 on every page, and none that a person sees
(`e2e/satin-pages.spec.js` → "does not move once it is shown"). What that asks of a change:

- **A panel holds its place while its data loads.** Show it while it waits, but **inert** — no tap, Tab or screen reader reaches it. Hidden until its
  data arrives, it pushes everything under it down. Failed, it says so (§6.14); only a panel the page is whole without is hidden instead.
- **Nothing is fitted after the paint.** What a script does to a drawn row (shortening a title, moving a control) happens before the paint, in the
  same frame (`page-shell.js` → `watch`).
- **A control under the sheet takes no focus**, so ask for it again once the page is drawn (`whenPageDrawn`).
- **Never take out a control the page has not yet found by id**: leave it hidden in the markup, as the Links Selector's month arrows are
  (`.sp-arrow-park`).
- **One jump is by design**: Settings opens a card that needs attention once that member's data arrives. A member with nothing outstanding sees no
  movement.

**What every app page shares round its own content is `page-shell.js`**: its header says what, and how. A rule only one page needs goes in that page's
own module, which may use `watch`.

### 6.15 Movement

Satin moves little. **A movement shows where something came from, or that a tap was felt**; it never decorates, and nobody ever waits for one to
finish. The tokens are in `shared.css`; never a literal time or curve.

| What moves | How | Time and curve |
|---|---|---|
| A thing pressed | steps back to 72%; an act shrinks to 97% as well (§7.1) | `scale(var(--press-scale))`, `--dur-fast` |
| A colour changing: under the pointer, chosen, ticked | fades | `--dur-fast`, `--dur-med` |
| A pop-up | fades in and settles to its size | the fade `--dur-base`, the settling `--dur-slow` and `--ease-spring` (`.lb-content` has both) |
| A sheet, and the menu | slides in from its own edge, and follows a finger that drags it | `--dur-slow`; a sheet `--ease-emphasized` (`.lb-sheet`), the menu `--ease-standard` |
| An arrow turning as its part opens | turns | `--dur-base` |
| A part unfolding inside a section (Pay's "Show breakdown") | opens downward. **A whole section opens at once** | `--dur-slower` |
| The page going to something off the screen | scrolls to it | `scrollIntoView({ behavior: scrollMotion() })` ([`card-collapse.js`](../../card-collapse.js)) |
| Waiting | a ring turning, a soft shimmer: the **only** things that move by themselves and keep moving | — |

- **An answer changes at once**: a new tab's figures and rows are simply there. Only a drawing whose parts stay the same may slide to its new sizes (Pay's
  share bar, `--dur-slower`).
- **Move `transform`, `opacity` and colour.** Moving a width, a margin or a `top` makes the phone lay the page out again at every step.
- **Not in Satin:** figures counting up, rows arriving one after another, a shake for a mistake, anything that loops to be noticed. Today's gold glow runs
  once, and is the only thing allowed to ask for a look.
- **Reduced motion is already handled** for what `shared-base.css` can reach: every movement becomes instant, and `--press-scale` becomes 1. **Two things
  are yours**: a scroll from a script (`scrollMotion()` above), and an `animation` that repeats, which needs its own still look in a
  `prefers-reduced-motion` block, or a waiting ring freezes half-turned.

## Off the screen

### 6.12 Paper — every printout one family

Satin decides how a printout LOOKS; each page's own print stylesheet decides what is hidden, where it breaks and the paper
(owner, 11 Dec 2026). Every rule is `@media print` under a body class (§0). The masthead, and the note three pages print, are in `shared-cards.css`;
each page's paper closes its own sheet (the Calendar's `index-print.css`, Pay's `paycalc-paper.css`, the guides' `guide-shell.css`).

| On paper | Is |
|---|---|
| The ground | white paper; nothing from the screen's frame — no navy canvas, rounded cards, shadows, bars, menu, `?`, ▾, "Show more" or empty field |
| The masthead (every printout, the guides' too: owner, 28 Dec 2026) | `print-masthead.js`, started by `page-shell.js`; a guide's is its markup, dated by `guide-print.js`: "Marylebone Roster · <tool>" and the printed time; the title (the member, the week, "Pay estimate", the proposal) 18pt navy; the context line (roster weeks, grade, pay period, proposal code) 10pt; a 2pt navy rule. Every word is the page's own. Built at load and kept current: AirPrint fires no `beforeprint` |
| A section | 11pt/700 navy over a hairline; no filled bar |
| A table | navy column heads over a navy rule; hairline rows (86% grey: lighter vanishes on a laser printer); figures tabular, right-aligned |
| A kind of day | its tile (14% tint, 58% edge, its ink) AND its written name, so greyscale keeps the meaning; Rest paper, outlined; today the 2.5pt gold ring |
| The month | the whole A4 sheet: 34mm days (six weeks and the key fit), the times 13pt, start over finish; the member the title, the month heading the grid |
| Team week | one landscape sheet; today's column a gold head and gold rules |
| The pay estimate | a ledger: the take-home in Pay's green tile at 28pt; then every earnings line, Total pay under a navy rule, the deductions (minus signs, error ink), the take-home under a double rule; under the earnings, one quiet "Left empty: …" line naming the Hours rows the payslip offered that hold nothing; settings a record, the grade the one THIS payslip is priced at; the hours one row each, never split across sheets. Its fullest case is two sheets (`e2e/paycalc-print.spec.js` reads the A4 PDF back) |
| New CEA Link | three sheets: what the link is and its weeks, in two halves, on the first; the tinted cards as on screen. The files never print (a row to press), nor the two proposals not chosen unless their card was opened |
| The guides | colour only from the shared sheet — each guide sets its own spacing, measured to the pixel (the Staff Guide's two sheets, the Rangers guide's whole cards), and the shift badges are the screen's tints: navy heading marks (gold is "now"), table heads navy words over a navy rule with no fill, a tip the navy information box |
| The Links Selector | the totals in the key's recipe (a figure in its kind's ink, no pill); the year view's names over a navy rule and its days as tiles; the comparison's week heads navy words over a navy rule. The masthead names the view and the context line the rest |
| Admin · Settings · Operations | worked, not read, so they print a NOTE, signed out too: under the masthead, one card — the page's icon on its accent tile, "This is an interactive page", what the page is for, and, on Admin, where to print your shifts. Ctrl+P / ⌘P there opens the same words as a dialog (`print-notice.js`). The browser's Print menu cannot be refused |
| A pop-up | prints nothing (`shared-overlays.css`): what somebody would keep on paper belongs on a page |
| The sheet itself | **full, and whole**: no sheet half empty because one card would not break, no card or heading cut from its words, nothing on it only a finger could use (a row to press, an unticked box, "pick one"). Two columns FLOW (`columns: 2`), or the last sheet is one column's leftovers. Print it and count the sheets |
| Every edge | a real border (on the guides an inset shadow, which takes no room), 1px in from the sheet's right: a printer clips the last part-pixel |
| Every fill | forced, so "Background graphics" off prints the same: for the guides once, on `html` (`guide-shell.css`) |

Held by `e2e/print.spec.js` → "satin paper".

### 6.13 Emails — a guide, sent

The emails staff are sent are the welcome emails (`.claude/skills/new-starter/welcome-email.html`, and the four copies
`npm run generate:copies` writes from it). A mail app reads no stylesheet and draws no `color-mix`, so each value below is typed as
hex or px, on tables: **when a token or a recipe here changes, the emails change in the same commit**.

| Part | Is |
|---|---|
| The frame | navy, the sheet the full width of a phone and at most 600px; its top corners 24px. The masthead is the name at 18/700 and one 12px line saying who it is from. No app icon: most mail apps hide pictures until asked |
| The words | **15px / 400 at 1.4** — one file is read on a phone (the app's 14) and a computer (its 16), and a pasted email cannot ask which. A note is 14, a caption 12 or 13. A key word is navy 700, wherever it is |
| A section | a hairline, 12px, a 32px page tile and its name at 18/700, as a guide's. The tile is the page's own colour because it names that page; a section about no page takes the navy information tile |
| An example week | the month's cells (§3.2), a hairline each, today a 2px gold ring; at large text it wraps to a second row |
| What is in it | rows in one card, each a 32px tile in the colour the bar or menu gives that thing: gold the calendar, teal AL, blue Team, navy a document |
| The act | **one navy button, 44px, 15/600 — the loudest thing in the email.** Its hairline ring is for a phone in dark mode, which darkens the sheet round it |
| Steps | 22px chips on the 7px corner, a breath of navy, as Settings' install steps. Never navy circles: a circle is a control, and three of them were as loud as the button |
| The password | 24/700 in a breath of navy tile, as Settings draws the tile a password is changed on. Never Settings' indigo: a page's colour is for the page (§3.4 rule 5) |
| A note · a warning · good news | the information box; the orange box, its first words in orange ink after ⚠; the green box, after ✓ |
| Space | 20px at the sheet's sides, 16px under a section, 12px between its parts, 8px between two cards alike |

Held by `test/welcome-email-parity.test.mjs` → "every colour, size, corner and line height is Satin's" and "every coloured thing wears the colour of what it means".

---

## 7. Size, touch, height and space

### 7.1 Touch: a 44px reach

- A control's reach is **44px** in both directions. A smaller visible control gets an invisible `::before`
  (`position: absolute; inset: -4px` on a 36px circle).
- Two neighbouring controls each reach **half the gap** towards the other — never over it. Circles in a row stand **8px apart** with
  4px of reach each; a section's two 28px helper keys stand **16px apart** with 8px each. Two rows of pills stand **12px** apart.
- **Words that act reach 44 without standing 44.** A link or a word-button in a line of text ("Clear all entries") keeps a box no
  taller than its words need (30px) and gets its reach from an invisible area. A 44px box around 13px words stands a band of white
  above and below them.
- **A press answers, on everything** (22 Dec 2026): while it is held, a control steps back to 72% — a row, an arrow, a day, a word that is a link —
  and an act also moves in (`--press-scale`). One rule by what a thing is (`shared-base.css`, `guide-shell.css` → A PRESS ANSWERS), so a new
  control has it already: never write one a press of its own. The browser's own tap flash is off, so without this a finger is told nothing.
  Held by `e2e/press.spec.js`.
- **A mouse gets hover**: the thing's own colour a shade deeper (a quiet act 7 → 12%, an arrow 14%: §3.3), never a new one.
- A control against a sheet's edge reaches **away** from the edge (a sheet's ✕ reaches down).
- An element already positioned (a pinned ✕) needs **no** `position: relative` — adding one unpins it.
- **Look for a reach the control already has** before adding one: the shared sheets give some controls an `::after` on a phone
  (`pointer: coarse`), and two add up and cover a neighbour.

### 7.2 Heights

| Box | Height |
|---|---|
| Masthead | **56**, on a phone and until the rail stands beside the page (§8) |
| Acts | **44**, 36, 30: §0.1's table says which |
| List and picker rows | **48** |
| Admin's day rows | **52** |
| Month cells | **70** at least, growing with their text |
| A folded section, a card page | **about 78** on a phone with a two-line description, 62 with one line; at least 52 |

**A card is as tall as what it holds**; it never fills the screen for the look of it. Where a long list scrolls inside, the UNPAINTED
area round the card takes the room, and the card shrinks but never grows (`flex: 0 1 auto`; `index-team.css`, `#calendarDisplay`).
**Anything opened above that list ends it**: the page scrolls instead, or the card is cut short (“On with”).
One exception: a picker with a search box keeps its height while it filters, or the box would slide under the keyboard.

**Never taller without a reason written beside the rule.** Measure each box you touch before and after, on the reference phone (§0.4
step 5), and put both numbers in the PR. The month fits above its bar on an upright 667px phone (its key may end under it); whatever a page is
FOR is on its first screen.

### 7.3 Spacing

![A form's gaps: 20 over the title, 18 at the sides, 12 between parts, 4 from a name to its field, 28 over the acts](pictures/space.png)

**How space is spent — in this order** (§2 standard 2; owner, 21 Dec 2026):

1. **Space separates groups; it never decorates.** Ask of every gap: *which two things does it keep apart?* If the answer is "nothing",
   it goes.
2. **The table below is a ceiling.** Tighter is fine where the words still read at 1.3×; looser needs its reason beside the rule.
3. **Nothing holds room for words that are not there.** A hint under a button, a "Saved" waiting for a save: an empty slot is
   `display: none`, and its words arrive in the same place, after the press that brings them.
4. **A control's 44px is a reach, not a height** (§7.1). A picker that stands 44px tall beside words centres them in a box nobody sees,
   and the space shows as padding.
5. **No box sits on a line**: a tinted row's own edge takes its hairline's place. **No band for one thing**: a button, a chip or a word alone on a band moves up beside its neighbour, where there is room.
6. **Space adds up — measure the sum, not the parts**: a margin, a padding and an empty slot, each within the lists, still make a 42px
   band under a button. **A bar that sticks carries its own padding, so its margins give that much up** (Admin's week, 23 Dec 2026).
7. **Over 30px of nothing inside a card is a defect until it is explained** — between two things, over the first or under the LAST —
   and so is a box whose space above and below its content differ by more than 6px, a small box padded past 18px, or a section break
   looser than the table's. `e2e/satin-space.js` measures them all from the words themselves, so beside a hairline it allows the
   loosest figure below and 6px for the lines' leading: 24px over, 18 under.

| Between, or inside | Space | Set by |
|---|---|---|
| a section's description and the first thing under it | **12–14px**, on every card page (owner, 10 Dec 2026); a box or a control counts from its edge, words from their top | `.card-collapsible-body` (`shared-cards.css`) |
| one section and the next | a hairline: **12px** over it (a guide's section 16; a section that never folds 18) and the title **12px** under it | the section's own foot and head |
| lines that belong together (a heading and its facts, a fact and its act) | 2–12px | — |
| a note box and the words around it | its own 10px padding on top of the gap above — which is the box, not a gap | `.note-box` |
| a section's inside | 3px top, 16px sides, 12px foot; one that never folds 4/16/18 | `.card-collapsible-body`; `.card-body` |
| a pop-up's edge and its content | 20px top, 18px sides and foot | `.dialog-lb-content` (`shared-overlays.css`) |
| a sheet's sides (phone), its handle spanning the same | 20px | `--sheet-pad-x` |
| the parts of a dialog, and one field and the next | 12px — wrap each label and field in one `<div>` | `.dialog-lb-content { gap: 12px }` (`shared-overlays.css`) |
| **a label and its field** | **4px** | `label.field-eyebrow` (`shared-cards.css`) |
| the last field (or the message) and the acts | 28px: the gap's 12 and the acts' 16 | `.dialog-actions` |
| two acts side by side, in a pop-up or on a page | 8px | `.dialog-actions` |
| circles in a row / pills in rows | 8px / 12px | §7.1 |

**Dense rows may be tighter, and only these**: a month cell (70px at least), an Admin day row (52px), a list or picker row
(48px). A form or a settings section never borrows a dense row's spacing.

Held by `e2e/satin-states.spec.js` → "no paper with nothing on it": every state in
`STATES`, at three sizes (§10). The guides': `e2e/guides.spec.js` → "no paper with nothing on it".

---

## 8. Larger text and small screens

- **Content is in the flow.** A cell's words and times are never `position: absolute`: absolutely placed content does not count
  towards height, so larger text gets clipped.
- **A name never ellipses in the masthead.** "Roster" takes a second line when the first is full.
- **A layout that must change for larger text asks a container query in `em`**, with its threshold set **below what a 320px phone
  measures at the normal size**, so the normal page never changes.
- **A line of parts that must not wrap half-way is MEASURED, not guessed** — a threshold in em cannot know how long a name is. `stackNameLines`
  (`calendar-month-head.js`) compares the month line's parts with its width on every draw and resize, and only where they cannot fit do the
  weeks stand under the name, without the "·".
- **Columns of names grow in `em`**, not px, and hold a name on ONE line. **Team's is the exception** (owner, 9 Dec 2026): 88px with 12px
  names on one line, a longer one ending in "…", so three days fit beside it on a phone; from 800px every name stands whole (§12: ask
  before changing it). **"Who's on with me" is the other way
  round** (owner, 16 Dec 2026; `index-team.css` → `.tv-onwith-name`): its job is to name them, so a long name takes a second line.
- **A bar of words and buttons wraps when it runs out of room** (Admin's Unsaved bar: a `6em` floor under the words, so one
  line on a 360px phone, two at large text).
- **Which screen answers which question**: 375 × 667 whether it FITS (the design width, the shortest phone), 320px the narrowest, and
  **360 × 780 what it SPENDS** (§0.4 step 5); ×1.3 text on each, and **2× text**, Android's largest, through `a11y.spec.mjs`.

### 8.1 Larger screens

Every rule is inside a `min-width` query, so **a phone is untouched** (owner, 9 Dec 2026).

| From | What changes |
|---|---|
| **600px wide and 500px tall — THE ROOM** | A tablet either way up and every laptop; a phone on its side is under 500px tall, so it keeps its bar. The navy is a room and the sheet stands centred in it. The Calendar's five buttons gather into a **dock**: the bar's own navy and buttons, a 480px capsule under the month, never covering the month or its key; at large text it grows to hold its five |
| **1024px — THE MONTH IS AS TALL AS ITS DAYS** | Days are landscape tiles (16 : 10), the month at most 1040px wide, and what a day is centred in its tile. The dock KEEPS ONE PLACE in Month and Team (owner, 16 Dec 2026): the window's foot where the page fits, sticking 24px up where it is taller. Held by `e2e/calendar-desktop.spec.js` |
| **1200px — THE RAIL** | The menu stands down the left, always there: the drawer's own sheet, announced as the page's navigation and never `aria-hidden` (`nav-rail.js`). The masthead is the rail's head. The reading sizes rise, the floor most (`shared.css`): a hint 12 → 14px, a label 13 → 15, the body 14 → 16. Narrower: the drawer, a dialog |
| **1600px — THE BAND WIDENS** | to 1320px, so the sheet stands beside its menu rather than adrift in navy |

**The month and the week turn the same way**: Team View's arrows stand where the month's do, at the sheet's two edges, at every width. **The key** is the
kinds of day, then the marks (today and the corner's emoji), which on a phone take lines of their own.

**The month's size**
- **A tall window grows it** (owner, 10 Dec 2026): as wide as its TALLEST form — six weeks — can be with its key and dock still on one screen
  (`186.67vh − 547px`), never narrower than 1040px nor wider than 1320px. A tile ~180px wide (from 1600 × 1000) takes its words a step up.
  **Size a month for six weeks, always**: a five-week month that fits proves nothing.
- **A tall portrait screen grows the days, not the month**: from 1024px wide, upright and 1200px tall (an iPad Pro), the days are square and
  their words a step up. On a tall tablet under 1024px, Team's card is as tall as its table, as the month is.
- **The short laptop's month fits with its key and its dock.** Under 800px tall the days are 2 : 1; under 720px a SIX-week month's are flatter
  still (56px tall: at 9 : 4 a wide laptop's days pushed the key under the dock), its times at the body's size, set close. Under the masthead (1024 to 1199px wide, an iPad Air on its side) a six-week month takes 2 : 1
  to 899px tall.

**Which computer to test**
- **The short laptop is the test, not the big monitor.** On a 14-inch laptop's 1280 × 650, what a page is FOR (the month, the week to change, the
  pay result) is on the first screen, and a pop-up's title and acts both in it.
- **Zoom is a narrower window.** 1280 × 650 is 1024 × 520 at 125%, 853 × 433 at 150%, 640 × 325 at 200%: check those too.
- **A short screen slims the floating bar** (owner, 20 Dec 2026): wider than tall and under 560px high — a laptop at 150%, a phone on its side — each
  button is its tile BESIDE its word on one 44px line, 70 → 52px (`e2e/satin-pages.spec.js`).
- **A scroll bar never moves the page**: Windows' takes 10px, so every page always keeps that room (`shared-base.css`). A page meant to fit fits
  1366 × 641 (a 1366 × 768 laptop) exactly: half a pixel over is a bar that scrolls nothing.

**Width and columns**
- **Centred from 600px wide, at any height.** Too short for the room: the phone's layout, centred.
- **A sign-in is a form's width** — 440px, centred; on a computer under 640px tall 560px, and under 500px tall 600px with Grade and Your name on one line, so Sign in is on screen. A password box never runs the width of the room.
- **Beside the rail the page is 352px narrower than its window**, so 1200px is the TIGHTEST page, 848px, not 1024. Columns and Team View's week must fit that,
  and a part inside one asks its CARD's width (`@container`), never the window's. Held by
  `e2e/large-screens.spec.js`.
- **A page's head spans the sheet**, above any columns. The app's name stands beside ☰ until the rail takes both (1200px): its head carries them.
- **Words are read at 64 to 72 characters a line** (`max-width: 64ch`, on the paragraph, never its box), **at every width, never from a breakpoint**: a
  window beside another (960px, one column) is the widest card there is, and ran to 113 while the cap waited for 1024px.
- **The column a job is done in is the wide one** (Operations: the lists and reviews, not the upload cards), and the narrow one keeps only what its
  buttons need.
- **An empty column is a layout fault, not a margin** (owner, 10 Dec 2026): put what is stacked beside it, never widen something to fill it. New CEA
  Link's key is a row across the card; Settings is two equal columns, Your data under Your account (`settings-app.js` →
  `yourDataUnderAccount`).
- **Columns on a screen are a grid the page fills, never `column-count`**: Safari keeps the columns' old height when a window widens, and leaves a gap
  under them. The page shares the groups out itself (Team View's "On with", `secondColumnFrom`). Paper may use it.
- **What is fixed to the window's foot lines up with the page, not the window** (Pay's total bar, the save's toast, the "Waiting for signal" note: beside
  the rail, and on half a screen).

**Using it**
- **What a press opens never moves the pressed thing.** A panel opening ABOVE it pushes it down (Admin's many-days panel moved the ticked day 252px): measure
  where it stands first, and `scrollBy` the difference in the press's own frame. Then `scrollIntoView({ block: 'nearest' })`: it moves only
  when what opened is under a bar.
- **A Save pressed from the keyboard hands the keyboard to its receipt.** Disabled while it runs, the pressed button drops the focus to the top of the page.
  What is drawn at the window's foot follows `<main>`, never comes before it, so its Undo is a few Tabs on.
- **A redraw never moves the page under the reader**: a list, a week or a report rebuilt after a save or a delete goes through `redrawInPlace`
  (`card-collapse.js`). Safari throws a reader near the foot up the screen without it, and Chromium hides the fault.
- **A mouse may drag and a keyboard may walk.** A file held over an upload card lights it, a dashed navy edge on 7% navy (`.is-drop-target`); a list
  the app draws takes ↑ ↓ Home End and a letter, as the computer's own does.

**Windows draws the app's emoji in Noto Color Emoji** (owner, 10 Dec 2026), because its own set looks nothing like a phone's; every other device keeps its
maker's. How: `windows-emoji.js`. **A new emoji in the app means a new cut of the set**: it holds only the emoji the app uses.

---

## 9. Words

The staff copy rules are `.claude/rules/staff-copy.md`. What a DESIGN change adds to them:

- **Words describe what the screen shows.** A Tips panel, guide page or notice that names a colour or a shape is part of the design. Before shipping a
  change to either, search them all for **gold, yellow, cream, amber, blue band, edge, dashed, shaded** and check each still describes what the reader
  sees. Better still, describe the meaning ("shows **Saved** beside its date") rather than the paint.
- **Every label in a bar stays on one line, and what is spoken starts with what is shown** (WCAG 2.5.3): "With mine", spoken "With mine: my roster beside
  the new link". Every place that names the control uses the word on it.
- **Say it once, in two lines at most.** A section's line is one sentence that fits two lines at 375px; what is longer goes behind the
  **?**, and a line that repeats the title goes. A caution, and Pay's Holiday Pay Premium and Pay Rise Back Pay lines, are never cut to fit. Held by
  `e2e/satin-pages.spec.js` → "a section's line is two lines at most".
- **A date on a row is "Tue 29 Dec"**: no year unless it is not this one, and held on one line (`\u00a0`). The long form belongs in a head or a sentence.
- **No two sections of a page share an emoji**, and a section's own is the one its notice and its Tips wear.
- **A label says the least that is clear beside its answer**: "You start on", beside "Week 7".
- **Don't name a control by words it does not carry**: arrows drawn ‹ › are "the ‹ › arrows beside the month", not "Prev and Next".

---

## 10. The checks — run them, don't eyeball

**What fails the build.** These run in CI on every branch, the browser ones in Chromium and iPhone WebKit; a change is not done while one is red.

| Test | Holds |
|---|---|
| `e2e/satin-pages.spec.js`, `e2e/satin-calendar.spec.js` | the design on the real app. The ones to know: "the type audit" (sizes, weights), "every card page opens the same way", "one look" (one pill, one ?, no box sitting on a line), "the colour register", "every focus ring stands out from its surface", "every pop-up on the Calendar and Pay", "nothing on a Satin page is still drawn today's way" (the residue reader) |
| `e2e/satin-states.spec.js` | "no paper with nothing on it" (§7.3), no act wider than its job (§0.1), nothing cut short, split or grey on grey (`e2e/satin-words.js`), **no kind of day or pay shown in grey** (`e2e/satin-colour.js`; §3.4 rule 8), **no part unlike its own kind** (`e2e/satin-kinds.js`: an arrow at its end, a chosen tab, a link in a sentence, a turned ›, a corner off §4.2), on **every state of every page**: the reference phone, a larger one at 1.3× text, and a computer |
| `e2e/satin-density.spec.js` | the page heads' height budgets (§0.4 step 5) |
| `e2e/iphone-audit.spec.js` | every page at three iPhone widths, some on their side: no sideways scroll, no words cut without an ellipsis, no target under 24px, no field under 16px, no sheet or its close off the screen |
| `test/satin-guide.test.mjs` | this guide: every file, token, class, test and section it names exists |
| the tests named beside their rules | a press (§7.1) · paper (§6.12) · emails (§6.13) · Pay at 2× text and High Contrast (§6.7) · computers (§8) · the owner's decisions (§12) |

**What surveys, and fails nothing.** Each opens the real app with test data, prints what it found, and photographs what it opened into
`experiments/livery/out/` (**gitignored, because the pictures show colleagues' names**). Read the output: a finding is fixed, or written here as a decision.

| Survey (`experiments/livery/`) | Reads | Run it when |
|---|---|---|
| `states.spec.mjs` | every state of every page: empty bands and loose boxes (`e2e/satin-space.js`), marks no recipe draws (`e2e/satin-residue.js`). `REF=1` the reference phone, and lone words and lone acts; `SATIN_TEXT=1.3` larger text; `DESK=1` a computer; `FONTS=1` writes the sizes for `type-audit.py`, which reads them against §5; `STATES=<name>,<name>` only those | you touched a page's state |
| `popups.spec.mjs` | every `.lb-overlay` on every page, the notices included, and the document viewers. `PG=<part of a url>` one page; `DESK=1` a computer | you touched a pop-up |
| `coverage.spec.mjs` | pop-ups at one scale, measured beside each other (§0.4 step 2) | you added a control |
| `audit.spec.mjs` | every page side by side at 375 and 320px: reach under 44px, any corner, circle or type size not in §4.2 and §5, axe, then 1.3× text | you changed a shared rule |
| `a11y.spec.mjs` | what a person would meet: axe at WCAG 2.2 AA, contrast measured from the pixels, what a screen reader announces, chosen states said and seen, targets, a Tab walk, reduced motion, 2× text | you changed a surface's colour |
| `android.spec.mjs` | 360 and 412px, larger text, the system Back | a layout change |
| `laptop-audit.spec.mjs` | four windows, three zooms, the band edges ±1px, real tasks, the keys | a computer layout change |
| `sizes.spec.mjs` | every state and pop-up, resized through tablets, split views, laptops, zoom and monitors | a layout change on any screen |
| `experiments/print/capture.spec.mjs` | every printout, as a PDF | you changed paper (§6.12) |
| `guide-pictures.spec.mjs` | nothing: it draws this guide's six pictures again, into `design/satin/pictures/` | you changed a recipe one of them shows |

Run one:

```
LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
  --config=experiments/livery/playwright.config.mjs --trace off --reporter=line states.spec.mjs -g settings
```

**Measure a relation, not only a value.** A box can have the right corner, size and padding and still sit hard on the line above it. Anything that relates
two things — a box to its neighbour, its words to its own edges, one page's pill to another's — is measured both ways before it is called done.

**What the build's checks leave out, so look:** a control's height, a table's cells, whether the biggest thing is the right one, and any state not in
`STATES`. A clean run says nothing was found where it looked: open the screen too.

**What no machine here can see:** the on-screen keyboard, the home indicator's inset, Safari's toolbars, the installed app, VoiceOver and TalkBack (§13).

---

## 11. Adding a screen in Satin — the checklist

For a whole new screen. A new control on an existing screen needs only §0.

1. **Say what the screen is FOR**, in one sentence. That thing is on the first screen of the reference phone and of a short laptop.
2. **Photograph its nearest neighbour** first — the page yours should look like a sibling of — the same way you will photograph yours.
3. **Frame and sheet**: the navy masthead, one paper sheet, nothing floating on navy. Its `<body>` classes are §0's.
4. **Heading**: a card page opens on its head (§6.2). A heading that pages through time sits between two quiet 36px arrow circles, on every page.
5. **Colour by meaning** (§3): *what does it mean?* "Nothing" is paper. And of each repeated thing: *has it a meaning it isn't showing?*
6. **Shape by role** (§4): *is that round thing a button?*
7. **States** from §6, all of §6.14's drawn with the full one; movement from §6.15; acts from §0.1; pop-ups from §6.1.
8. **Space** (§7.3): cut every band that holds nothing a reader needs, on the first screen and an open card.
9. **Put nothing inside an element a script writes words into.** `textContent` deletes whatever is there: a section's datum chips are the hint's
   neighbours in one line element (`.sp-hintline`), never its children.
10. **Add it to the checks**: its states, emptiest and fullest, to `STATES` (`e2e/satin-states.js`), its pop-ups to the pop-up test's loop, its head to the card pages'
    tests, a budget to `e2e/satin-density.spec.js`. Then §0.4, whole.
11. **Set it beside its neighbour.** Anything that differs is either in this guide as that page's own, or a fault.
12. **Write** any new rule here in the same commit, with "(owner, date)" where it is the owner's.

---

## 12. Decided against — don't reopen without the owner

**Ask the owner first, by name, every time** — an audit, a standard, a test or a row deleted from this list is not their answer. The ones a
stylesheet could undo quietly are held by `test/owner-decisions.test.mjs`.

| Idea | Why not |
|---|---|
| The Matt finish | "isn't any better… change for changes sake" — merged and reverted, 6 Dec 2026 |
| Words that jump around a cell | the owner reads a week's kinds straight across: one line for every kind's word |
| Team's long names on two lines | "Looks terrible on team view squished onto two lines" (9 Dec 2026). Wrapped by an accessibility audit on 22 Dec and **put back by the owner on 23 Dec**: ask them first |
| The member's name in the masthead | "the name in the masthead is bad" |
| A Today button in the bar, or a pill floating over it | the least-used button was the most prominent; a gold pill, shown only while away, covered the key and lasted a day. The way back is the heading's 📍 line, as on Admin (§0.2; owner, 21 Dec 2026) |
| A date line under the app's name | today's ring on the month already says it |
| Stretching the sheet down to the bar on a short month | "not a good idea" |
| A hero figure, or a bar, for Remaining leave | "lacks clarity": four equal figures |
| A tile behind a card's emoji | only a *page* is a tile — **except** a section that shows a status, whose tile is that status (§3.4 rule 7) |
| An outlined ring for the ? and the open/close | it read as the old design; the helper key is filled (§4.2) |
| Gold for "ready to save" | gold is now; a changing day takes its new kind's tint |
| OKLCH colour mixing | it swung hues; OKLAB keeps them |
| A page tile in the masthead | the page's head carries it, a hand below; and the Calendar is home, so its logo opens About |
| A page's colour mixed into navy | "muddy": a tile is the Tile recipe wherever it sits (§3.3) |
| Coloured initials in the name picker | a colour from the letters of a name means nothing, and the initials repeat the name beside them |
| Full-width navy pills for Pay's Earlier and Later | "very dated": they are the arrow circles |
| Solid navy arrow circles | as loud as Save, on every page that has a date (1.1; §4.2) |
| Admin's week as one joined card, or with fewer outlines inside a day | "Leave Admin as it is for now" (28 Dec 2026), after three prototypes: each day's own box says which day is being changed, the outlines make the type pills look like buttons, and their colours find a type without reading |

---

## 13. Not yet designed, or not yet seen by a person

So nobody assumes it is:

- **On a real iPhone:** Safari's engine runs the design's tests on every branch in CI, but nobody has reviewed Satin on one.
- **With a screen reader:** VoiceOver and TalkBack are a person's job, on a phone.
- **On a real Windows PC**, where the emoji set (§8) is the part a Linux browser cannot show.
- **On real paper** (§6.12): measured as Chromium PDFs; Safari's print, an iPhone's AirPrint and a station printer have not been tried.
- **A shared class** for the compact segment (§6.1): each page still has its own.
- **Real people doing real tasks** — the recommended next check.

---

## 14. How Satin grows — its versions

**A step at a time, as Google's Material Design has** (owner, 28 Dec 2026): the foundations stay, and each version refines what stands on them.

| Version | Since | What it is about |
|---|---|---|
| **Satin** | 11 Dec 2026 (v28.77), after four days on the Calendar behind a switch | one light sheet under one navy frame, colour that always means something, one recipe for each role |
| **Satin 1.1** | 22 Dec 2026 (v30.50) | *what is seen first*: quiet arrows, so solid navy is the act; folded sections as one white list; three title sizes; help of two lines at most; a press that answers on everything |

| | A small step (1.2) | A new version (2) |
|---|---|---|
| It changes | how strong, how big, how close; a part drawn again | a foundation: what a colour or a shape means (§3, §4), the frame and its sheet (§1), the typeface (§5) |
| The owner sees first | before-and-after pictures of the pages it touches | the whole app, behind a switch, beside the Satin it would replace |
| It arrives | on every page in one release | page by page behind the switch; then the old one leaves whole |

**Between versions a rule is still added or improved any day** (§0.5). It is a new version when a screen built to the old rules would look out of place.

1. **Say what it is about in one sentence**, as 1.1's is. Without one it is change for change's sake (§2 standard 8).
2. **Read §12 and §13 first**: what the owner has refused, and what is still owed.
3. **The owner says yes to pictures, not to a description.**
4. **Change the recipe, never a page, and reach everything that wears it**: the pickers, the guides, the paper, the emails. 1.1 missed the emails, the
   guides and the pickers, and each was found later, by eye.
5. **It gets its row above**, and its number at the top of this file.
