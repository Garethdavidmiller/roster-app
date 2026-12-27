# Satin — the design language

Satin is the app's design. This file is its rules; where `.claude/rules/css-tokens.md` describes a base recipe that
Satin overrides, this file wins. It says what is true **now**. Why a rule came about and what was tried first
are in git history (`docs/archive/README.md`). **This is Satin 1.1** (owner, 22 Dec
2026): 1.0's parts, colours and shapes, and one rule it never had — what is seen first (§1).

**What comes first** (owner, 21 Dec 2026). When two rules pull in different directions, the screen that is **cleaner,
more cohesive and more compact** wins: one recipe for each role, nothing on screen that is not doing a job, and no space
that holds nothing. Only a reader's need beats it — a touch target, a line they must read, larger text that has to fit —
and then the reason is written beside the rule.

**Which part do I need?**

| You are… | Read |
|---|---|
| adding or changing a control, a pop-up, a section | §0, **its colour plan first**, and finish with §0.4 |
| building a whole new screen | §0, its colour plan first, then §11, which points at the rest |
| choosing a colour | §3 — by meaning, never by eye |
| making a screen less grey, or asked "can it have more colour?" | §3.5 |
| choosing a shape, a corner, a circle, a tile | §4 |
| choosing a type size | §5 |
| drawing a state: chosen, error, today, not saved | §6 |
| sizing a button, or asked "why all this padding?" | §0.1, **Acts** |
| spacing something, or asked "why the white space?" | §7.3, then §0.4 step 5 |
| asked "why is this grey?", or "what does that colour mean?" | §3.4, then §0.4 step 6 |
| checking larger text, a small phone, a computer | §8 |
| changing a printout | §6.12 |
| changing an email staff are sent | §6.13 |
| proving it | §0.4 and §10 |
| about to suggest something clever | §12 first |

**Keeping it true.** A screen that needs something this file does not cover is a decision: decide it, write it here, and
apply it everywhere it already appears, in the same change (§0.5). Section numbers are cited from the code, so they never
change; a retired section keeps its number. `test/satin-guide.test.mjs` fails when a file, token, class, test or section
named here, or cited from the code, does not exist.

---

## 0. Building with Satin — the map (read this before you write any UI)

§1–§13 say what Satin *is*; this section says what to *type*: which token, class or helper carries each role, which
component to reuse, two worked examples, how to prove the result, and what to do when nothing fits.

**THE COLOUR PLAN COMES FIRST — before any markup** (owner, 26 Dec 2026: "that's how it should have been built from the start"). Build
in navy and grey and add colour at the end, and it is not added: the payslip check passed every test on its space, its sizes and its
buttons with overtime, Rest Day Working and Saturdays all grey, on a page that draws each in a colour of its own. So, before the first line:

1. **List everything the screen will show more than once, and its one big figure.**
2. **Give each its meaning in §3.4's words**: a kind of day or pay, how something stands, now, a page, an action, or *nothing*.
3. **Find where the app already draws that meaning, and take that colour and that shape** — the rest of the same page first.
4. **Say how strongly**: the subject the strongest; a row in its tint, or a chip in it on a plain row; never both (§3.5).

| The thing | What it means | Its colour | Taken from |
|---|---|---|---|
| Credited to Bank | money that is yours | green: its tile, its figure in success ink | Pay's take-home tile and row |
| Overtime, RDW, Saturday, bank holiday lines | that rate of pay | the rate's hue: a chip on its row, the tile when it is the one asked | the Hours card's rows |
| Tax, NI, pension, student loan | that part of the pay | its colour in the share bar | the bar above it |
| Basic Pay, London Allowance, the totals | nothing | paper, a breath of navy when asked | — |
| Same · Different · matches · ask your manager | done · needs you · good news · a warning | green ✓ · orange ! · green tile · orange tile | §3.4, Status |
| The folded card itself | to do, on the days there is one · done | its tile orange · green, as Your Settings' | §3.4, rule 7 |

That is the payslip check's plan. **Yours goes in the PR** (its template asks). "Nothing" is an answer; a row left out is
not. `e2e/satin-colour.js` then fails the build on any kind of day or pay whose row wears none of its colour, in every state (§10).

**AND ASK HOW OFTEN IT IS USED, AND WHEN — that decides where it goes** (owner, 26 Dec 2026, of the same check: "used one day a month, but
very useful on that day").

| Used | Where it goes |
|---|---|
| most visits | open, where the eye lands first |
| now and then, on no particular day | a folded card (§6.2), in the order people need them |
| **on a day you can name** | a folded card **on a phone's first screen** while that day lasts, its tile orange until it is done — and **not on the page at all** the rest of the time |

Then open the page as somebody would **on that day**, at 360px: the check stood two and a half screens down, and from midday on payday was not on
the page that opened. How often a thing is used decides its room; how much it is wanted that day decides its place.

**One markup, one layer of styling.** Write ordinary app markup with the shared classes below; the stylesheets draw it.
A selector is written plainly (`.card-header`, never behind a page's class), and a thing is styled in ONE rule: to change
how it looks, change that rule — do not add a second one after it. What every page shares — the pop-ups, the menu, the
sign-in screens, the card recipe — is in `shared-cards.css`; "the shared Satin block" below means that. What only one page
draws is in that page's own sheet (the Calendar's is `index-loading.css`).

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

**Type** — on a computer the reading sizes step up by themselves (§8), so a size written as a token is right on both.

| Role | Token / rule | Size, weight |
|---|---|---|
| A pop-up's title (dialog, sheet, picker, notice) | `.dialog-title` / the shared title rule | `--type-large` 18px / 700, navy |
| A card page's name | the page's own markup (`.sp-page-head`) | `--type-large` 18px / 700 |
| A section's title on a card page | the card's `h2` in `.card-header-toggle` | `--type-body` 14px / 700, navy |
| A heading inside a section | a box's own title | 13px / 700 |
| Body prose, a dialog's message | `.dialog-message`, `.notice-body`, `p` | `--type-body` 14px / 400, `--text-dark`, line height 1.4 |
| The quiet line under a sheet's title ("G. Miller · CEA Week 6") | the sheet's own sub-line. **A dialog has none**: what it asks is its message | 13px / 600, `--text-mid` |
| A section's opening line | `.card-explainer` | `--type-label` 13px / 400 |
| **A field's name** | **`label.field-eyebrow`** | `--type-label` 13px / 600, `--text-mid` |
| A hint or field note | `.hint`, a note under a field | `--type-small` 12px |
| A pill (a state, a datum) | `.card-year-chip` | 12px / 700, 18px tall |
| A chip on a dense row | the row's own chip class | `--type-badge` 11px / 700 — **nothing under 11px** |
| A figure that is the point | the figure's own class, `tabular-nums` | 24–30px / 700 (`--type-xl` 24) |

The full scale, and its three weights, is §5.

**Acts** — which button, and **how wide** (owner, 26 Dec 2026). **Full width belongs to the foot**: the
navy act that finishes a thing, and the quiet one stacked right under it. **Every other act is as wide as its words.** Words that
do nothing never wear a button's box.

| The act | Class | Drawn | Width | Words |
|---|---|---|---|---|
| **Finishes** a form, a card, an upload | `.btn-action.btn-primary` (Admin's `.btn-save`) | 44px, navy | **full**, at the foot of what it finishes | `--type-button` 15px / 600 |
| The quiet second, **right under it** ("Cancel", "Upload a different file") | `.btn-action.btn-secondary` | 44px | full too: they are a pair | 15px / 600 |
| **Any other act on a page** ("Try again"), and **every link, navy too**: it finishes nothing | `.btn-action.btn-secondary` | 44px | **its words'** | 15px / 600 |
| **Only opens more** of its own card ("Show days ▾") | the page's own (`paycalc-satin.css`) | 30px, reaching 44 | **its words'** | 13px / 600 |
| On **one thing in a list** — a person, a fault, a day | add **`.btn-small`** | 30px, reaching 44 | **its words'**, navy too, on one line beside its neighbours | `--type-label` 13px / 600 |
| **A pop-up's** | `.dialog-btn` | 44px | the pop-up's: side by side, or stacked at one width (§6.1). The sign-in card's stack too, at a page's 15px | `--type-body` **14px** / 600 |
| One of several **answers** | the segment (§6.1) | 30–34px, reaching 44 | its share of the track | 13px / 600 |
| **A question with two answers**, neither chosen yet (Same / Different; which is right?) | two equal white acts, 8px apart, on the question's breath of navy; the one given takes the navy edge. An answer that does something says what on a 12px line under it (Pay's `.pck-seg`, `.pck-pair`). Equal and wide because they are tapped line after line; asked once, in passing ("Is it 1257L?"), each is as wide as its words | 40px, reaching 44; 44 with the line | half each; one above the other at large text | 15px / 600 |
| **Words** in a line that act | the page's own | a 30px box, reaching 44 (§7.1) | its words' | its line's |

A bar across a card is as loud as Save, mostly empty: `stretchedActs` (`e2e/satin-lone.js`) fails on 24px of
nothing each side of an act no row here lets stretch. An act in a page's head: §6.2.

**Spacing** — the card rhythm: `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 24. **§7.3 is the one home of
how space is spent**; these are the values you type most:

| Between / inside | Value | Set by |
|---|---|---|
| A pop-up's edge and its content | 20px top, 18px sides and foot | `.dialog-lb-content` (the shared Satin block) |
| A sheet's sides (phone), its handle spanning the same | 20px | `--sheet-pad-x` |
| The parts of a dialog, and one field and the next | 12px — wrap each label and field in one `<div>` | `.dialog-lb-content { gap: 12px }` (`shared-overlays.css`) |
| **A label and its field** | **4px** | `label.field-eyebrow` (`shared-cards.css`) |
| The last field (or the message) and the acts | 28px: the gap's 12 and the acts' 16 | `.dialog-actions` |
| A section's inside | 3px top, 16px sides, 12px foot | `.card-collapsible-body`; one that never folds is 4/16/18, on its `.card-body` |
| Circles in a row / pills in rows | 8px / 12px | §7.1 |

**Dense rows may be tighter, and only these**: a month cell (70px at least), an Admin day row (52px), a list or picker row
(48px). A form or a settings section never borrows a dense row's spacing.

**Colour** — meanings, not decoration (§3):

| Role | Token |
|---|---|
| Ground / a card / a sunken track or field | `--surface` / `white` / `--surface-sunken` (`--field-bg`) |
| Text: main, label, quiet | `--text-dark` / `--text-mid` / `--text-light` — never lighter than `--text-light` for words |
| Hairlines / a field's edge | `--border-light` / **`--border-control`, 3:1 on every ground** (`--field-border`, 1.5px, for a page's text field; a pop-up's is an inset 1px shadow of it); every other edge is an inset 1px shadow of the hairline |
| An action | `--primary-blue` (navy) |
| Now, where you are | `--accent-gold` — **only** now |
| Chosen | a breath of navy: `color-mix(in oklab, var(--primary-blue) 4–8%, white)` (§3.3) |
| The kinds of day | the `--k` / `--ink` pairs of §3.2 |
| Pay's own, and money that is yours | `--green` / `--success-text` |
| Error, destroys / warning / good news | `--error-red` (`--error-bg`, `--error-text`) / `--orange-text` ink with ⚠ / `--success-text` on a green quiet tint |

**Corners and elevation** — the corners are §4.2's list. Shadows: `--shadow-1` a chosen
segment or chip, `--shadow-2` a card or sticky bar, `--shadow-3` a pop-up, `--shadow-up` a bar fixed to the foot,
`--shadow-stuck` a bar stuck at the top (§6.10).

**Focus** — `--focus-outline` (navy) on paper and every white pop-up, `--focus-outline-light` on navy, `--focus-ring`
round a field. A surface you recolour takes its ring with it (§6).

### 0.2 Which component do I reuse?

| Component | Purpose | Use exactly | A good working example |
|---|---|---|---|
| **Any pop-up** | a panel over the page | `.lb-overlay` > `.lb-content`, opened with **`createLightbox()`** — focus save and return, Escape, Android Back, the Tab trap, scroll lock. Never a hand-written lifecycle | [`calendar-month-jump.js`](../../calendar-month-jump.js) with `#monthJumpOverlay` in [`index.html`](../../index.html) |
| **A question** | yes / no, one sentence | **`confirmDialog({ title, message, confirmLabel, danger })`** ([`overlay.js`](../../overlay.js)) — builds `.dialog-lb-content`, resolves `true`/`false` | [`settings-email-card.js`](../../settings-email-card.js) → "Remove your work email?" |
| A question with one option | yes / no and one tick box; `other: { label }` adds a quieter way to do the job, under the buttons | **`confirmWithOption({ …, option: { label, hint } })`** | [`operations-accounts.js`](../../operations-accounts.js) → `giveCode`, words in [`operations-code.js`](../../operations-code.js) |
| A one-line answer | a name, a label | **`promptDialog({ title, message, defaultValue, maxLength, confirmLabel })`** | no page asks one today; the helper is kept and tested (`overlay.test.mjs`) |
| **A form of several fields** | edit a few related values | static markup from the shared dialog parts + `createLightbox()` — §0.3 A | `experiments/livery/form-dialog.spec.mjs` renders it |
| A sheet on a phone | a picker or a form from the foot | add `lb-sheet` to the overlay and `<button class="lb-sheet-grab" tabindex="-1" aria-hidden="true">`, then **`wireSheetDrag({ handle, panel, close })`** ([`sheet-drag.js`](../../sheet-drag.js)) | `#monthJumpOverlay` |
| The close ✕ | leave an information pop-up | `<button class="lb-close" type="button" aria-label="Close">✕</button>`, the panel's first child. **A dialog that asks has no ✕**: Cancel is its way out | any notice ([`notice-card.js`](../../notice-card.js)) |
| **A dropdown** | choose one of a list | a `<select>` as the value holder + **`enhanceSelect(select, { title, placeholder, createLightbox })`** or **`initSelectSheets([{ id, title }], { createLightbox })`** ([`select-sheet.js`](../../select-sheet.js)). The select is hidden behind a `button.fieldpick` that takes the select's own classes (so `.dialog-input` carries over) and its label. The OS's popup is never shown (CLAUDE.md) | [`calendar-app.js`](../../calendar-app.js) (the name picker); [`operations-app.js`](../../operations-app.js) (`rosterType`) |
| A list without a `<select>` | the same sheet from code | **`openOptionSheet(opts)`** (`select-sheet.js`) | no page opens one today; the helper is kept and tested (`select-sheet.test.mjs`) |
| **A date** | pick a day or a week | `<input type="date">` + **`initDatePickers([ids])`** — it hides the input behind a `button.date-trigger`, a compact pill with 📅 that keeps its own width, and titles the picker "Choose a date" — or **`openDatePicker(input, { title, week })`** from your own trigger for a title of your own ([`date-picker.js`](../../date-picker.js)) | [`operations-app.js`](../../operations-app.js) (the Huddle date); [`admin-app.js`](../../admin-app.js) ("Jump to a week") |
| A file | upload a document | `<label class="huddle-file-label" for="…">Choose file</label>` (the quiet act) over `<input type="file" class="visually-hidden-file" aria-label="…">`, and a `.huddle-filename` line the page fills with the name and marks `.visible`, inside a `.huddle-file-chosen` row beside its `.huddle-filename-hint` ("Choose again to change it", `aria-hidden`): a 32px 📄 tile, the name 14/600, the hint under it. **What a tap opens is the phone's own file chooser**, drawn by Android or iOS, so it cannot be Satin | [`operations.html`](../../operations.html) → `#huddleUploadCard`; [`operations-doc-uploads.js`](../../operations-doc-uploads.js) |
| A time | a shift's start or end | a text box shaped by [`clock-input.js`](../../clock-input.js) → `shapeClockBoxInPlace`, read by `readClockBox` | Admin's week editor |
| A page's buttons | the main act; a quiet one; one on a list's row | `.btn-action.btn-primary` / `.btn-action.btn-secondary` / with `.btn-small` (`shared-cards.css`); which, and how wide: §0.1, **Acts** | [`settings.html`](../../settings.html) → `#workEmailSaveBtn` |
| **A pop-up's buttons** | its act and its way out | `.dialog-actions` > `.dialog-btn.dialog-btn-cancel` + `.dialog-btn.dialog-btn-confirm` (`.danger` when it destroys) | built by `overlay.js` → `_openDialog` |
| **A section of a card page** | one task on a page | `.card` > `.card-header.card-header-toggle` (`h2` with its emoji in `span[aria-hidden]`, `.hint`, `.card-header-actions`) + `.card-collapsible-body` > `.card-body` (`.card-explainer` first) | [`settings.html`](../../settings.html) → `#contactCard` |
| The section's ? | its tips | `.btn-card-tips` `data-card="…"`, wired by **`initTipsLightbox`** ([`tips-lightbox.js`](../../tips-lightbox.js)) | every card page |
| The section's open/close | fold it | `.collapse-chevron` in `.card-header-actions` | `#contactChevron` |
| Something smaller that opens | show more | `.disclosure-arrow` in a button, or `<details class="fold">` | `#rosterDaysToggle` |
| A field and its name | one value | `<label class="field-eyebrow" for="…">` over the field. In a pop-up the field is `.dialog-input`; on a page, the page's field class | `#workEmailInput` (Settings) |
| A tick box / radio | on or off | a plain `<input type="checkbox">` — `shared-base.css` draws it. In a dialog, `.dialog-option` | `confirmWithOption` |
| A one-line choice (tabs) | two to four answers | the **compact segment** (§6.1) — no shared class yet: copy Pay's `#tyTabs` rules (`paycalc-satin.css`) | Pay `#tyTabs`, New CEA Link `#nlWeeksTabs` |
| A pill | a state or datum beside a title | `.card-year-chip` | `#contactStatusChip` |
| A folded section's status | where it stands | `.card-year-chip.ops-status-chip`, words from [`operations-status-chips.js`](../../operations-status-chips.js) | Operations |
| A note or banner | something to know | `.note-box` (+ `--gold`, `--amber`, `--error`) (`shared-cards.css`) | [`settings.html`](../../settings.html) → `#passwordNudge` |
| A message after an edit, and the toast | "Saved", a failure | on Admin, **`createFeedback`** ([`admin-feedback.js`](../../admin-feedback.js)) and `#saveToast`; elsewhere a `role="status"` line under the act | Admin's Change a Shift |
| A one-time notice | tell staff once | a row in the list (the `/new-notice` skill); its card is `notice-card.js`'s. One idea, one act; where it asks for something on paper, draw the paper and mark the line (`.payslip-peek`) rather than describe it | [`calendar-notice-list.js`](../../calendar-notice-list.js) |
| The way back to now | a view that can move away from today | on the heading's quiet line, **under the date it changes**: "● This week", or away "📍 Back to this week" — 28px, `--type-label` 600, navy, no box, 44px reached. **Never a pill floating over the page** (§12) | Admin's `#thisWeekBtn`, Pay's `#todayPeriodBtn`, the Calendar's `.back-now` ([`index-loading.css`](../../index-loading.css)) |
| A list of other websites | links that leave the app | a sheet of 48px rows, each a tinted tile, the name 15/600 with a quiet ↗, a 12px line under it, `target="_blank"` and "(opens another website)" read out; a choice closes the sheet | the Travel sheet, [`travel-sheet.js`](../../travel-sheet.js) |
| The page head, menu, About | every page | the page's own `.sp-page-head` markup; [`page-shell.js`](../../page-shell.js), which starts itself from `<body data-app-page="…">`; `initNavPanel` ([`nav-panel.js`](../../nav-panel.js)); `initAboutLightbox` ([`about-lightbox.js`](../../about-lightbox.js)) | any card page |

**Present and working, but don't copy them:**

| Don't copy | Why | Use instead |
|---|---|---|
| `.month-jump-actions button` (`index-viewers.css`) | the month jump's own buttons, older than the dialog parts | `.dialog-actions` + `.dialog-btn` |
| `.contact-label`, `.pt-paste-label`, `.al-sheet-paste-label`, Pay's `.field > label` | each page's own label class; one rule draws them all alike | `label.field-eyebrow` |
| `.time-error-msg` (Admin), `.val-warn` (Pay) | each page's own error LINE | §0.3 A; the field's look is shared |
| Pay's `.field` wrapper | Pay's own layout | a `<div>` per field in the dialog's gap |
| A hand-written lightbox lifecycle | three deliberate exceptions only (`createLightbox`'s JSDoc) | `createLightbox()` |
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
the page's module wires it. [`form-dialog.spec.mjs`](../../experiments/livery/form-dialog.spec.mjs) renders exactly this
dialog on the Calendar and Admin, phone and computer, and holds it to the measures and focus rules in this section, with
the dropdown and the date picker each opened over it:

```html
<div id="exampleOverlay" class="lb-overlay" role="dialog" aria-modal="true" aria-labelledby="exampleTitle">
  <div id="exampleContent" class="lb-content dialog-lb-content">
    <h2 class="dialog-title" id="exampleTitle">Example form</h2>
    <p class="dialog-message">A sample built from this guide’s recipe — not a screen in the app.</p>
    <div>
      <label class="field-eyebrow" for="exampleDays">Days</label>
      <select id="exampleDays" class="dialog-input">…</select>      <!-- enhanceSelect(…) it: no OS popup -->
    </div>
    <div>
      <label class="field-eyebrow" for="exampleFrom">From</label>
      <input type="date" id="exampleFrom" class="dialog-input" value="2026-12-14">  <!-- initDatePickers(…) it -->
    </div>
    <div>
      <label class="field-eyebrow" for="exampleNote">A note</label>
      <input id="exampleNote" class="dialog-input" type="text" maxlength="120" aria-describedby="exampleNoteError">
      <p id="exampleNoteError" class="example-field-error" role="status"></p>  <!-- empty until an error; see below -->
    </div>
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
// The pickers first: each replaces its field with the control a person actually uses.
enhanceSelect(document.getElementById('exampleDays'), { title: 'Days', createLightbox });
initDatePickers(['exampleFrom']);
const dialog = createLightbox({
    overlay: document.getElementById('exampleOverlay'),
    content: document.getElementById('exampleContent'),
    // The first thing to answer — the dropdown's TRIGGER, not the hidden <select> — never the act.
    initialFocus: () => document.querySelector('#exampleContent .fieldpick'),
});
document.getElementById('exampleCancel').addEventListener('click', () => dialog.close());
// The button on the page that opens it; focus returns to it on every close path.
document.getElementById('exampleOpenBtn').addEventListener('click', () => dialog.open());
```

What the classes cannot tell you:
- **One act is navy, and it is last** — on the right side by side, on top when a phone stacks them (`.dialog-actions`
  wraps in reverse). Cancel is the quiet tint. Red only when the act destroys. Never two navy acts.
- **A dismissal is Cancel**: there is no ✕; Escape, Android Back and the backdrop close it and nothing is saved. A form long
  enough that losing it would hurt is not a dialog — it is a section on a page (§6.2).
- **Focus** opens on the first field (`initialFocus`; for an enhanced dropdown, its `.fieldpick` trigger) and **returns to
  whatever opened the dialog** on every close path — `createLightbox` saves it at open. A dropdown's sheet or the date
  picker opens **over** the dialog and hands focus back to its own field when it closes. If your action re-draws the
  opener, move focus to its replacement once the close has landed — `await dialog.close()` resolves then (or use
  `createLightbox`'s `afterClose`) — as `doReset` and `calendar-month-jump.js` do.
- **Its width is set**: `.dialog-lb-content` takes `--modal-wide` (380px, 460 beside the rail; capped at 90% of a phone). Don't set one.
- **Validation is said where the fault is** (§6, Error).
  - The **field** at fault: `aria-invalid="true"`, which draws the red edge and tint on every page (`shared-base.css`). A form's
    boxes go through **`markFault`** (`status-text.js`), which ties the message to the box. Never colour one by hand.
  - **One line under it** in `--error-text` at `--type-small`, starting "⚠ ", tied to the field by `aria-describedby`. Keep
    that line in the markup, **empty** (`:empty { display: none }`), with `role="status"`, and write its words with
    **`setStatus(el, '⚠ …')`** ([`status-text.js`](../../status-text.js), which keeps the ⚠ from being read aloud): a region
    already there is announced when its words change; one un-hidden at that moment may not be.
  - **When**: as the person **leaves** the field or presses Save, never on each keystroke. On Save with an error, keep the
    dialog open, focus the first field at fault, and keep Save enabled.
  - Words that only ask for a **check** (the figure was used) are orange, and the field is not marked.
- **A dialog or a sheet?** A question or a short form is the centred dialog. A picker, or a form that fills the lower half
  of a phone, is a sheet (`lb-sheet`) — and on a computer every sheet becomes a centred pop-up at one of the set widths
  (§6.1, "Sides").

**B — A compact operational view: the Calendar's day.** A month cell is built in JavaScript
([`calendar-renderer.js`](../../calendar-renderer.js)), its face with it (`cellFace`, `drawCellFace`). The decisions are in
what each line chooses:

```js
// calendar-renderer.js — the day's kind is a CLASS, so every surface that draws a day takes the same --k / --ink
const cell = document.createElement('div');
cell.className = `calendar-day ${shiftClass}`;               // early-shift, late-shift, annual-leave, …
cell.setAttribute('role', 'button');
cell.setAttribute('aria-label', dayCellName({ weekday, day, badgeWord, timeShown, fullWords, markers, monthYear }));
cell.dataset.detailShift = said;                              // what the day sheet reads; never re-parsed from words
if (isToday) cell.classList.add('today');                     // gold = now, and nothing else
```

```js
// calendar-renderer.js → drawCellFace — an aria-hidden body that DRAWS the words, it writes none
const body = document.createElement('div');
body.className = 'sf-body';
body.setAttribute('aria-hidden', 'true');
for (const [cls, t] of face.words) { const w = span(cls); w.dataset.t = t; body.appendChild(w); }   // painted from data-t by CSS
```

What the code cannot tell you:
- **Density is earned by the row, not chosen by the screen.** A month cell may use 11px chips, a 7px corner and tight
  insets because seven columns must fit 320px and the week must read straight across; a form beside it may not.
- **The cell's spoken name says everything the eye sees** (`dayCellName`: the weekday and date, the kind, its times, the
  day's markers); the words drawn on it are not written in the page, so the name and the screen cannot disagree
  (WCAG 2.5.3).
- **The colour is the shift's, never the state's**: a changed day keeps its kind's tint and gains the "Changed" tag (§6).
- **Figures** follow the same rule in Pay's breakdown: `tabular-nums`, the money that is yours in `--success-text`,
  everything else navy or `--text-dark` (§6.7).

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
   # the form dialog (§0.3 A) with its dropdown and date picker open → out/coverage/form-dialog/
   $LIVERY form-dialog.spec.mjs
   ```
3. **Compare it with its nearest existing example, at the same scale** — your panel in the sheet beside its group, your
   numbers in the table beside theirs. The images are gitignored (§10), so regenerate them.

   | You built | Compare with (`coverage.spec.mjs` item) | Must match |
   |---|---|---|
   | a form dialog | `form-dialog.spec.mjs`; `ops-reset-choice` | width `min(--modal-wide, 90%)`: 460 beside the rail, 351 on a 390px phone · 20/18/18 padding · title 18/700 · label 13/600 4px over its field · no ✕ · acts 14/600, 44px |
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
     Team View stood 424px empty under CES's eight names (owner, 26 Dec 2026).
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

   Three scripts help: `e2e/satin-space.js` (paper with NOTHING on it), `e2e/satin-lone.js` (space spent on what did not need it) and
   `e2e/satin-words.js`. `deadSpace`, `stretchedActs` and `wordFaults` **fail the build** (§10);
   `loneSurvey` and `loneActs` are a survey. **None sees** space BESIDE a thing, or a state nobody added to `STATES`: the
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
   - **Compare the number, before and after**: the same run prints `COLOUR`, the share of the screen that is tinted and its hues.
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
   page's section. The small act was described in Operations' alone, and the next list was built with the wrong button.
4. **A genuinely new pattern** — a role no row of §0.1 or §0.2 covers — is a decision: build it once, photograph it beside
   the nearest Satin pattern, and ask the owner before it spreads. When it is accepted, it gets a row in §0.2, its rules in
   §3–§7, and a test.
5. **Never a page-specific override** to make one screen look like the shared part: fix the shared part, or use it.

**Worked check — "Edit overtime availability".** Step 1: a form of several fields is the form dialog (§0.2). Step 2: it differs
only in its words, so it is §0.3 A's markup as it stands, in the page's HTML — a day choice a `<select>` with `enhanceSelect`, a date
`initDatePickers`, Save the one navy act, Cancel, no ✕ — and steps 3 to 5 never arise. Its reference is `form-dialog.spec.mjs`. No new
CSS but the error line.

---

## 1. The idea, in one sentence

**One light sheet under one navy frame; a colour always means something; a shape always says what a thing is; no
space is spent on nothing; and one thing on each screen is the loudest: what you came for.**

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
2. **Compact: no unnecessary white space, inside a button included** (owner, 9, 20, 21 and 26 Dec 2026). Space separates one group from the next and gives
   a control its reach; it is never decoration and never filler. How it is spent is §7.3, whose table is a **ceiling, not a
   target**.
3. **Never taller without a written reason.** A change leaves no box, and no screen, taller than it was (§7.2). Where one must
   grow — a 44px touch target, a line a reader needs — the reason is written in its stylesheet.
4. **Every control reaches 44px.** The *visible* control can be smaller (a 36px circle); its *reach* is 44 (§7.1).
5. **Larger text never cuts anything off.** Android's font size enlarges text and leaves the screen alone. A cell grows; a
   name wraps; nothing that a person needs to read ends in "…" (§8). The one exception is Team View's names, the owner's choice (§12).
6. **Both phones, equally.** Android and iPhone; 375px is the design width, 320px must still work, and a short phone (iPhone
   SE, 667px tall) must show the whole month.
7. **Words that teach** are the app's (`.claude/rules/staff-copy.md`); how design changes touch them is §9.
8. **Change for change's sake is rejected** (owner, 6 Dec 2026). A change has to be better, not only different, and the
   before-and-after pictures exist to show it.
9. **Colour that means something is shown** (owner, 9 Dec 2026). §3's rules say how colour may be used; they are **never a
   reason to leave it out**. A screen whose things have meanings — a kind of day, a status, a page — shows them, and a change
   never takes a meaning's colour away (§3.4 rule 8).
10. **Every state, every bar, every helper is Satin's.** What no rule names goes unstyled and nothing fails, so every state is
    photographed (§0.4), every bar that stays on screen is photographed stuck (§6.10), and `e2e/satin-residue.js` reads the
    screen for marks no Satin recipe draws (§10).

---

## 3. Colour

### 3.1 What each colour means

| Colour | Means | Never means |
|---|---|---|
| **A tint** (a kind's colour, lightly) | *a meaning* — a kind of day (Early, Late, AL…), or a page (Pay, Settings…) | decoration, or "selected" |
| **Solid navy** `--primary-blue` | *an action* — a button that does something (never the arrows: §4.2) | a chosen option; a heading's background |
| **Gold** `--accent-gold` | *now / where you are* — today, the current page, "This week" | "ready to save", a chosen option, an action |
| **Paper** `--surface` | *nothing* — the ground everything sits on | — |
| **A breath of navy** (4–8% navy in white) | *chosen* — a ticked day, the row you picked, the chosen week | an action |
| **Error red** | *it failed, or it destroys* — errors, "Delete selected" | a warning |
| **Orange ink / tile** | *a warning* — think before you go on | a kind of day (except Early's own orange) |
| **Green** | *good news* — saved, done | a page (except Pay's identity) |

The most important line in that table: **gold is now, and only now.** Its one exception is Pay's: a figure that came from
your calendar is a gold tint (§6.7).

### 3.2 The kinds of day

One `--k` (the kind's colour) and one `--ink` (its words on its own tint), written **once**, for screen and paper,
in `shared-header.css` → "THE KINDS OF DAY". A surface that draws a day joins its kind's list there, never restating the pair.

| Kind | `--k` | `--ink` |
|---|---|---|
| Early | `--orange` | `--orange-text` |
| Late | `--blue-sky` | `color-mix(in oklab, var(--blue-sky) 78%, var(--primary-blue))` — darkened, or Late's ink fails on its tint |
| Night | `--night` | `--night` |
| Spare | `--purple` | `--purple` |
| RDW | `--rdw` | `--rdw-text` |
| AL | `--al` | `--al-text` |
| Absent | `--absence` | `--absence-text` |
| Other (Training, etc.) | `--other` | `--other-text` |
| A shift change (Admin's "Shift") | `--ot` | `--ot-text` |
| Rest, and Admin's and the roster review's **Rest Day** | — | **outlined grey, no fill** (owner). Its pill, chosen, is white with a 2px navy edge: it has no fill to turn solid |

### 3.3 The recipes

Mix in **OKLAB**, never OKLCH: OKLCH swings the tints' hues.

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
| 4% | a selected row; a neutral box that only frames |
| 5% | an information box (a page's note, the New CEA Link lead); a navy tile's fill |
| **7%** | **a quiet act or control circle** — a secondary button, the `?`, the ▾, the ✕, the bell, the guide's PDF |
| 8% | a disabled act; a chosen row or column (Team's own row, the new link's column in With mine) |
| 12% | a quiet act or control circle under the pointer (hover); the arrows 14% (§4.2) |
| 13% | the **edge** of a 4% or 5% box |

**A segmented control** is `--surface-sunken` with the `--border-light` edge, the chosen segment white with `--shadow-1`.
**Good news writes in `--success-text`**, never the lighter `--success-green`. **A page tile sits in the page's head, never in the masthead** (owner,
10 Dec 2026): the masthead is the same on every page — the menu (or back), the app's icon and its name — and where you are is
the menu's current row.

### 3.4 The colour register — one meaning per colour, on every page

**Every repeated thing wears the colour of what it means**, and a colour means the same on every page: peach is an early
wherever you meet it (owner, 8 Dec 2026).

| Family | Colours | Means — and only this | Where it is drawn |
|---|---|---|---|
| **Kinds of day** | §3.2's `--k` per kind; Rest outlined | a shift, a day, or a choice *about* that kind of day (Prefer lates is Late's blue; Work Sundays is RDW's) | the month, Team, the day and leave sheets, Admin's week rows, the leave picker, Saved Changes, the type pills, New CEA Link's weeks and its "What it means if you…" choices, the Selector's month, the roster review's days (each wears what the roster writes) |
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
4. **Solid colour is for a chosen meaning and for actions**, and white words go only on a solid colour that holds 4.5:1 for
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

1. **List what repeats** on the screen: rows, tiles, figures, chips, dots. One-off things rarely need colour.
2. **For each, ask the four questions.** Is it about a **kind of day**? §3.2's tint. Does it say how something **stands** — done,
   needs you, failed? Green, orange, red. Is it **now**? Gold. Does it **name another page**? That page's tile. None of
   them: it stays paper, and that is the right answer.
3. **Colour the biggest thing that carries the meaning, once.** A whole row in its tint reads from a metre away; a dot in the same
   row does not. Then nothing inside it is tinted again: a chip on a tinted row is white, or only its edge.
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
4.0:1, so words there are `--error-text`. White on a solid holds for every kind but **Early's orange and gold (about 2:1)**, which take their ink.

**A tint is quiet on paper**: 1.0–1.4:1, so the inset edge is part of the recipe, not a decoration. A tint without its edge disappears in
sunlight on a phone.

**A new colour is a new meaning, so it is the owner's decision** (rule 1). Bring them: the meaning in one sentence; why none of §3.4's families
says it; its tint beside every colour in the list above; and its ink at 4.5:1 on that tint. Then it is a token in `shared.css`, a row in §3.4,
and a case in "the colour register".

**What this has looked like**: Admin's week rows wear the shift they become; Pay's rate tiles wear the kind of day they pay; New CEA
Link's weeks are drawn in their shifts' tints. Each replaced grey, and none added a colour the app did not have.

---

## 4. Shape

### 4.1 What each shape says

| Shape | Says | Examples |
|---|---|---|
| **Circle** | *a control* — press it | menu, arrows, ✕, ?, open/close, edit, delete, the bell |
| **Pill** | *a state* — this is how things are | "This week" date pill, "Changed", "Saved", "2027: 30 left", type pills, "All staff" |
| **Rounded square** | *a thing* — a day, a page, a card | the month's cells, page tiles, the year card, a saved change |

**A type pill is at least 52px wide**: at a 44px minimum, one whose word is short ("AL") becomes a circle, and then reads as a
control.

**A day's corner says one thing** (owner, 8 Dec 2026). The date stands alone at the top left. The top right holds what the day
IS or PAYS when it is something you would otherwise miss — ⭐ a bank holiday, 🐣 Easter, 💷 payday, ✂️ the cut-off — and
otherwise the shift's emoji, which the day's word already says. Christmas Day's mark is the tree at its foot, its bank holiday
included, and is never repeated in the corner. The day sheet lists every marker.

### 4.2 The sizes — the only ones there are

**If a value is not in these tables, it is a bug.**

**Corners**

| Corner | For |
|---|---|
| **7px** | a chip in a list (Team's cells, a base shift, Saved Changes' kind, "Who's on with me" shifts) |
| **10px** | a tile (a month cell, a day row, a page tile, a saved change, a list row, a segment) |
| **12px** | a button, a field (`--radius-button` / `--radius-field`), a segmented track |
| **14px** | a card (the year card, the bulk card, the day sheet's shift tile) |
| **24px** | a sheet (`--radius-panel`) — every sheet, the page's sheet, the bars |
| `--radius-pill` | a pill |
| 6px · 4px | the app's own tick box · the key's tiny swatch |

**Circles**

| Size | For |
|---|---|
| **40px** | the masthead's menu, the one control on the navy frame |
| **36px** | every control circle that MOVES or CLOSES — the arrows, a sheet's ✕, the bell, edit and delete — **quiet**: a breath of navy (7%), its mark navy; under a pointer 14% for the arrows, 12% for the rest; switched off, a hairline with no fill and light ink. **Solid navy is for the act** (Save, Sign in, Fill from calendar), so the arrows are never the darkest thing on the screen |
| **28px** | a section's ? and open/close — **the helper key**: filled with a breath of navy (7%), no edge, its ? navy 700, its open/close a **drawn chevron** (two 2px strokes, turned with the section), bare on a folded row. Smaller than the other circles, so it never outweighs a section's title (owner, 9 Dec 2026). Reach 44 (§7.1) |
| 26px | the member's initials in the menu (an avatar, not a control) |

**Tiles** — a square on the 10px corner holding one emoji, **the emoji half the tile**

| Size | For |
|---|---|
| **48px** | the door's head (sign in) — the whole screen is about that page |
| **40px** | a card page's head (§6.2), a guide's head, a pop-up's head (§6.1; About's is 44) |
| **36px** | a menu row's tile, an Error Log row's |
| **34px** | the app's icon on the navy masthead |
| **32px** | a row's icon in a list — the menu's Latest rows, Tips' lessons, About's links, a pack file, a navy action's tile (the leave sheet's Record leave, Leave dates), New CEA Link's row to the Links Selector |
| **28px** | a section's tile, on a page whose sections show a status (§3.4 rule 7) |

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

| Size | Role |
|---|---|
| **24–30px** / 700 | a figure that is the point (the day sheet's times, the year's leave), and nothing else |
| **20px** / 700 (`--type-title`) | the Calendar's month (and the Selector's), the door's "Sign in" |
| **18px** / 700 (`--type-large`) | **what a card page is about**: its name, Admin's week, Pay's payslip, a guide's name. Also a sheet's title and the masthead name, so a page's name is never louder than the app's |
| **16px** / 700 | the menu's own name (at 18 it takes two lines in the 288px menu); the masthead name on a phone under 360px wide |
| **15px** / 600 | names in rows you go down or tap through (a day's name, the menu's rows, the breakdown's lines), buttons |
| **14px** / 700 (`--type-body`) | **a section's title on a card page**, navy (16px beside the rail) |
| **14px** / 700 | a long name on a row (a saved change's date); a card's own title inside a section ("This tax year so far") |
| **14px** / 600 | a field group's name (Pay's rates, "Rostered Saturday"); the facts under a heading (Pay's hours worked); a pop-up's act, and one that opens more |
| **14px** / 400 | prose — a sheet's or a pop-up's body text, a banner's message |
| **13px** / 700 | **a heading inside a section** — a box's title (Pay's "From your calendar", Admin's "Apply to multiple days"), a subhead |
| **13px** / 600 | the quiet line under a heading ("G. Miller · CEA Week 15"); **a field's name**, in the mid grey, on every card page; a small act on a list's row |
| **13px** / 400 | a section's opening line (`.card-explainer`) |
| **12px** / 700 | **a pill** — 18px tall, 7px either side, whatever it says; its neutral is `--surface-sunken` |
| **12px** / 400 | hints, notes under a field |
| **11px** / 700 | a chip on a row (the 7px corner: a rate, "Scheduled", a guide's tag), column heads |

- **Nothing under 11px**, on a phone too.
- **Nothing inside a section is bigger than the section's title.** Held by `e2e/satin-pages.spec.js` → "every card page opens the
  same way".
- **A card page has three title sizes, and no others: 18, 14, 13** (owner, 22 Dec 2026). What the page is about, a section, a heading
  inside one. At 20 a page's name out-sized the app's own in the masthead, and 15 for a section lasted a day: the owner put both back. A guide is a document, so its sections stay at 18: its cards' own names, inside them, are 15.
- **Titles** carry `letter-spacing: -0.02em` (a section's title, -0.01em). Sentence case everywhere; **shift badge codes keep
  their capitals** (owner).
- **One reading rhythm: words that run to a second line run at 1.4** (owner, 10 Dec 2026) — a section's opening line, a hint, a
  note, a pop-up's body, a list, the page head's line. Headings, buttons, badges and pills keep their own. Held by
  `e2e/satin-pages.spec.js` → "one reading rhythm".
- **A page's quiet line wraps plainly, never `balance` or `pretty`**: `balance` breaks the first line early and leaves a white band
  on the right, and Safari's `pretty` moves more than one word down. A `&nbsp;` between its last two words keeps a last word from
  standing alone. Titles may balance: they are one or two words.

---

## 6. States — how each one looks, everywhere

| State | Look | Not |
|---|---|---|
| **Today / now** | the **gold ring**; its date number in the **navy pill with gold digits** | a gold fill |
| **Where you are** (current page) | the page tile's **gold ring**; "You are here" in the menu | a solid pill |
| **Chosen** (one of several) | in a track (tabs, the year chips, quick ticks), **raised paper on the sunken track**; in a list or a calendar, **raised paper with a navy edge** and a navy ✓ (§6.1) | gold; the page's colour; a navy fill, which is a button |
| **Ticked, nothing chosen yet** | a breath of navy on the row | gold |
| **Becoming something** (a day being changed, a range being chosen) | **the Tile of what it will become, with a 2px edge** — leave's teal, absence's grey — and its box ticked (§3.4 rule 3) | gold "ready to save" |
| **Yours, not yet kept** (Pay only: a figure from your calendar, counted in the estimate, not saved) | the figure's **gold tint with a dashed gold edge**, and the save line counts it (owner, 19 Dec 2026) | a grey dash (that is "cannot be chosen"); a warning colour (nothing is wrong) |
| **Changed** (saved, differs from roster) | its kind's Tile and the navy **"Changed"** / "Saved" tag; the old value struck through | a box of its own colour |
| **Cannot be chosen** | **dashed grey outline, struck word, no fill** | faded (a fade fails contrast) |
| **Error** | the error's **tint + edge** on the thing at fault, its words in error ink with ⚠ | a red box inside a box |
| **Warning** | ⚠ and the orange ink in a quiet line; in a question sheet, an **orange warning tile** | a yellow banner |
| **Good news** | a **green quiet-tint tile** with success ink | — |
| **Destroys** | error red **fill** for the act; beside a navy act, the quiet tint in the error's colour (`.btn-destroys`), never a grey button; a two-tap **"Delete?" pill** in the error tint | navy |
| **Under the pointer** (a mouse) | the thing's own colour a shade deeper | a new colour |
| **Saved (toast)** | a navy pill at the foot | — |

**The focus ring follows the surface it is drawn on**: navy (`--focus-outline`) on paper, every white pop-up and the menu; the
light ring (`--focus-outline-light`) inside a button on the navy bars; gold only on a surface that stays navy. Each reaches 3:1
against what is behind it, and **a surface you recolour takes its rings with it, in the same change**. Held by
`e2e/satin-pages.spec.js` → "every focus ring stands out from its surface".

**Chosen is shown by shape, weight and lift, not by colour alone** (owner, 8 Dec 2026: no navy edge in a track). The raised
paper alone is about 1.1:1, under the 3:1 WCAG 1.4.11 asks of a state's colour; the owner chose this look over adding an edge, so
its bolder words and shadow carry it. Every chosen item also says so to a screen reader (`aria-pressed`, `aria-selected` or
`aria-current`), and that part is not optional. `a11y.spec.mjs` reports these as "says … fill 1.1:1 · weight, lift": that is this
decision.

**No box inside a tinted thing.** A note, a warning or a question inside a day row (already tinted with what it is becoming) is a
quiet line under a hairline, never a third coloured layer.

### 6.0 The messages an edit gives — the states above, applied

Every box Admin shows while you change something (the rules open `admin.css`):

| Message | Looks like |
|---|---|
| A saved day **being changed** | the tint of what it becomes; the navy tag |
| A saved day **being removed** (its pill un-pressed) | **paper, edged in the error's colour**: it destroys a record; the "⚠ Removing" tag |
| A time the save refuses | the error's tint + edge on the row, ⚠ in error ink under its hairline |
| A save that **failed** | the error's quiet-tint tile, under Save |
| A save that **worked** | the green tile; the receipt opens inside it |
| An Other day **paid as RDW** | ⚠ and the warning ink, a quiet line in the row |
| A range's **preview** ("2 days of Annual Leave…") | leave's (absence's) quiet-tint tile, its words in that kind's ink |
| The year **running low** / **over the allowance** | the figure in the warning / error ink; the note the **error pill**; the folded section's datum the same colours |
| A change **deleted** from the list | the green tile, 16px in from the card's edges like every receipt |

**Nothing is invented for these** — every one is a row of the table above. A message that needs a look this table does not have
is the signal to stop and ask, not to add a colour.

**The year's leave** (Record Annual Leave) is the leave panel's card: four EQUAL figures in the panel's order — Taken · Booked ·
Remaining · Allowance — Remaining in leave's ink, at 24px, each word on one line, hairline dividers short of the edges, 63px tall.
No headline figure and no bar (§12).

### 6.1 Every pop-up is one recipe

It lives in the shared Satin block, and a pop-up has no rules of its own: that is why it cannot drift from its siblings.

| Part | The rule |
|---|---|
| **Ground** | the page under it dimmed to 45% navy; no blur |
| **Shell** | paper (`--surface`), 24px corners (a phone's sheet: top only), the sheet shadow |
| **Head** | the title 18px/700, left, starting at the panel's side; **one** quiet line under it (13px/600); the ✕ the quiet 36px circle, **14px in from the panel's corner** — whatever the panel lays its rows out in |
| **A page's pop-up** | the page's **tile** (40px, the page's colour) leads the head — a notice: tile + its page's name and "Posted 16 November 2026", then the title full width beneath; About: the app's tile and name, then **the page you are on as the menu draws it** (its tile, the gold ring, "You are here") |
| **Body** | prose 14px dark, bold in navy; a section is a quiet 12px label with a hairline above it; a list of things is rows whose icon sits in a **32px tile** |
| **A list to choose from** | 48px rows under inset hairlines; the group label carries a **count pill** ("CEA 25"); the one you have is **a white card with a navy edge at 3:1, its name bold, its navy ✓**; the search is the app's field with a magnifier. Names stay plain: no coloured initials (§12) |
| **A month to choose from** | headed like the month: the title between the 36px quiet arrow circles; today the navy disc with gold digits; the chosen week a white band with a navy edge across its row, a chosen day ringed in a 2px navy line — a line, never a navy fill; today inside the chosen week keeps its gold ring |
| **Acts** | 44px, 12px corners, **14px / 600** — a size under a page's 15: navy for the act, a quiet navy tint for "Cancel"/"Not now", red for a destroying act; full width, stacked, in a notice |
| **Sides** | §0.1's: a sheet 20px, a centred pop-up 18. On a computer every pop-up takes one of the set widths: `--modal-standard` (400), `--modal-wide` (460), or the day sheet's 360 by decision |
| **"More below"** | the fade reaches the panel's edge (with an 18px foot it is moved down by 18px) |

**The pop-ups that are more than a list or a question:**

| Pop-up | How it wears the recipe |
|---|---|
| **Sign in, and its family** — the form, the Calendar's "sign in again", "Set your own password", a page's "not for your login" | **a page, not a box**: the masthead stays (its ☰ only where the page underneath can be used signed out: the Calendar), and ONE sheet from its foot, where the page's own sheet will start, 3px from the edges with the 24px corner. **The door's head** is the page's tile in its colour (📅 gold, 📝 Admin; 🔒 for setting a password), "Sign in" at 20px, the page's name as the quiet line. Then the page's own words as prose, the app's fields (one not yet usable is "cannot be chosen"), the navy act full width; under a hairline, "Can't get in?" as a second section with its two quiet acts, one width: ask the admin, and "I have a code from the admin", which turns the same card to its code (the head says "Sign in with your code"; the code, then the new password twice); the way back a navy word, full width. "Show" a 7px chip; a refusal the error's tile with ⚠ |
| **The Calendar with nobody chosen** (Other Staff) | the door's sheet: the 👋 tile, the question, then the name field that answers it, a form's width on a computer |
| **The Calendar's front door** | the same, and one quiet sentence under its head saying what signing in gives you (`.sp-door-lead`; owner, 10 Dec 2026). No other page's door has it |
| **The Daily Huddle** | a SHEET from the foot over the dimmed page, a little of the page left showing; a line and a button is a short sheet. Its head: the document's tile, "Daily Huddle", the day it is for as the quiet line ("Wednesday 10 February 2027"), the ✕ circle, a hairline. Section titles navy with a hairline above; the table a rounded thing with a sunken heading row, read at 14px; it scrolls inside itself, never squeezes, and its job column stays put |
| **The Huddle's other states** | left, as every pop-up: a line, then the navy act full width; couldn't be read, the error's tile and "Try again" |
| **The Circular, the Newsletter** | a notice's head: tile, name, the issue's date ("8 February 2027"); the one navy act full width; none yet, a quiet line |
| **A photo, whole** | on paper: the photo inset 10px with a 14px corner (24 − 10), its credit the quiet line, the ✕ a paper disc over the photo's corner. **Exempt, by reason:** the credit's links are inline text links (WCAG's inline exception), and the ⤢ on a photograph is the rows' 32px tile, not a circle — the whole photo is the control |

**THE ONE EXCEPTION: an occasion notice keeps its own dark card** (owner, 9 and 10 Dec 2026). Christmas, the New Year and
Valentine's Day wear `.notice-lb-content--season`, each with its own three colours, on a dark, blurred backdrop, never Satin's
paper: every Satin notice rule excludes them, and `e2e/satin-pages.spec.js` → "the occasion cards keep their own dark look" holds
them. A future occasion joins the same way: `/new-notice` → "Is it a notice at all?".

**Rules the pop-ups and the pages share**

- **A control says what it does.** The colleague picker (Calendar, Admin) is the quiet pill — `--surface-sunken`, a
  `--border-mid` hairline, navy words, its chevron inside, 28px with a 44px reach — because bare words did not read as a control
  (owner, 10 Dec 2026). The month and the week stay words and a chevron between arrows: that convention everyone reads.
- **No sentence says what the head has just said** (owner, 10 Dec 2026). A line of help earns its place by adding something.
- **A folded section says where it stands** — a chip beside its title: the latest Huddle by date, "All set up", a count of what
  waits. It keeps its description too. A state is shown only when the page KNOWS it: this load's read of the server or this
  page's own upload, never the device's older copy, and a section with nothing to read shows none.
- **All set is one slim line**: 7px above and below, 13px words, a 10px corner, 32px in all (Settings' "You're all set",
  Operations' "Nothing needs your attention"). The to-do box keeps its room, because it holds rows to tap.
- **A one-line choice is the compact segment**: a 30–34px segment in its sunken track, a 44px reach by an invisible pseudo-element,
  growing only if larger text wraps it (Team's grades, Pay's tax years, New CEA Link's proposals). An icon-over-word choice (the
  Selector's bar) keeps its height: it holds two lines by design, except on a short screen (§8).
- **Every calendar starts on Sunday**, the date picker's included, because the roster's week does (`date-picker.js` → `monthCells`).
- **The date picker's quick choices**: "This week" and "Next week" on a week jump, "Today" and "Yesterday" on a date field, but
  "Today" and "Tomorrow" on the Huddle's, the plan for the day ahead; the one that is now has its gold dot (`date-picker.js` → `_renderQuick`). A
  field whose own rule picks its date opts out with `data-dp-quick="none"`: the roster's week ending.

### 6.2 A card page is Admin's recipe

Every card page takes the shared recipe — the masthead, the one sheet, the open sections divided by hairlines, the folded rows, the
fields and the acts are the same rules, not copies. What a page adds is only what it alone has.

**Every card page opens the same way** (owner, 9 Dec 2026), and `e2e/satin-pages.spec.js` → "every card page opens the same way"
measures them all together:

| Part | The rule |
|---|---|
| **The head** | the sheet opens on its name, because the masthead carries none: the page's tile at 40px, the name at 18px, one quiet line, a hairline under it. The head is the sheet's first thing, with nothing above it; tile and name share a top, so every page's name stands **14px** under the masthead |
| **An act in the head** | beside the name, 36px with a 44px reach, centred on the name's line: it never moves the name |
| **Signed out** | the head waits: the sign-in door has a head of its own that names the page (§6.1) |
| **An open section** | its title **14px / 700**; its header 12px above and 9px below, 5px under the title row; its datum a pill **beside its title** wherever every title on the page still fits on one line (`chipsBesideTitles`), else on the hint's line. Where the title leads with a tile, every line of the hint starts at the title's WORDS, never under the tile |
| **A folded section** | **a row of one white list** (owner, 22 Dec 2026): its tile, its name, its state as a pill, a bare chevron, and **its line under the name** (owner: "Folded sections shouldn't hide their descriptions"). The pill leads the line, on every section of the page, where one would not fit beside its name. Folded sections together share 14px corners and a hairline between, under their group's quiet label. Only its **?** waits for it to open |
| **Inside a section** | headings **13px**; the ? and open/close **28px helper keys**, which overhang the title row rather than set its height |

**Settings' own parts.** The answer at the top is a tile in its meaning's tint (orange to finish, green all set) with each thing to
finish a 44px row and its ›; on a computer those are 36px pills after their count, paper ringed in the summary's orange. Three groups
are quiet labels on the sheet; the install steps are numbered in 7px chips. **Notifications names each kind as a chip** — 📋 Daily
Huddle, 💷 Pay reminder and the rest, 28px pills drawn from the kind's `data-kind` and `data-e`, so the words `notif-card.js` writes
stay as they are for a screen reader. **Password holds its three boxes, their notes and Show passwords in one sunken tile**, the Save
and Cancel outside it, as every form's acts are; a help line stands **6px under its own field and 16px over the next one's name**.
The work email's address and its `@chilternrailways.co.uk` are **one field** wherever both fit (a 390px phone, not 384), in one weight, and the line
that explains it is a note tile.

**Admin's many-days panel opens folded, on every screen** (owner, 20 Dec 2026): one 48px row, its title a button with a ▾, one press
either way, and **a day ticked in the week opens it**, because the tick is its first step. It is folded in the MARKUP, so a phone's
week does not jump when the script folds it.

### 6.3 The guides: the same values, through their own names

The guides load no app stylesheet, so Satin reaches them at the end of `guide-shell.css` (screen only — their
paper is recoloured, never re-spaced, §6.12): their palette names (`--amber-bg`, `--green-bg`, `--info-bg`, `--text` …) point at Satin's
meanings and mixes, so all of them change together. The recipe — masthead, head, chips, headings, cards and their tints — is
`.claude/rules/guide-pages.md` → "Unified guide shell". The glossary is the shared Tips panel (§6.1).

### 6.4 The Links Selector is the Calendar's sister

It draws a proposal in the Calendar's own cells, so it takes the Calendar whole — the sheet, the month heading with its arrow
circles, the cells, the key, the bar along the foot — with a card page's head (🗓️, "Links Selector"), Team Week View's tiles for its
tables and the shared pop-ups. Its own rules are `links-selector.css`. What only it has:

- **The calendar comes first** (owner, 22 Dec 2026): four whole weeks on a 375 × 667 phone, the whole month on a 1366 × 768 laptop.
  What the page is, is said ONCE, in the page head's line — the new link's name, the day it starts, "Not on your roster yet" — with
  the ? at the head's end. Nothing repeats it below.
- **The choice is one row, straight above the month** (with a hint of two lines at most under it: why the week matters, and who to tell): the week you start on, a white field with its name over its answer, and beside
  it the way to New CEA Link, a quiet act led by that page's tile. The closed field says "Week 21 · cover"; its list and its spoken
  name say "cover week". Where the row is under 20em — 320px, or larger text — the two stack. That who starts on which week is decided
  later is said in the week's own list, where the choice is made.
- **The bar** is Start, a hairline, then the three views (Month, Year, With mine), the one you are on the raised rung. Start is an act and the views a choice;
  neither is gold.
- **A day before the link** is a dashed outline on paper; a month's totals are figure tiles in their kinds' tints; a link that named
  nothing here is the orange tile.
- **In With mine** the new link's column is a breath of navy. "Your roster today" is ringed in gold, the now beside it;
  "Your old roster" is not.
- **At larger text** (With mine) the new link's name wraps in its column head, and a time too wide for its column stands start
  over end, as a day in the month does — never broken at its dash. Whether it stacks is a container query in em, so at the normal size
  on a 375px phone every time keeps its one line.
- **On a computer the bar joins that row** (owner, 10 and 22 Dec 2026): from 1024px the same controls move into the sheet, beside the
  week picker and above the grid (`placeSelectorBar`; back again if the window narrows), because laid over the grid the bar covers the
  week beneath it. "🚩 17 Jan" is the quiet act on its own; the views are the segmented track at the right, words without tiles, one
  group a screen reader names "View". One row, 44px. Held by `e2e/satin-pages.spec.js` → "on a computer the Links Selector's controls
  share the week picker's row".

### 6.5 New CEA Link is a card page

Admin's recipe whole (§6.2); its own rules are in `newlink.css`. **Approved by the owner, 8 Dec 2026:**

| Part | Satin |
|---|---|
| The film (owner, 24 Dec 2026) | **leads**, its parts **stops on a line**, filled once reached. Here alone: ask before another |
| The note at the top (when it starts) | a **breath of navy** — what the page is |
| What the link is | **three count tiles** in a row: the figure at 24px over its words; cover weeks in Spare's purple |
| What changes | **rows, not sentences**: the thing on the left, `today → new` on the right, today quiet and the new figure bold in its card's ink, what can undo it a quiet line beneath. Better is a **green** quiet tint, harder an **orange** one (a cost is to be weighed, not a plain fact), the same a breath of navy. A gain never stands without its cost beside it |
| The persona tiles, the proposal tabs | one **sunken track** each, the chosen one **raised paper** |
| The tabs once stuck under the header | the strip goes **edge to edge on the sheet's paper** with a hairline beneath, the sunken track drawn behind the tabs at the sheet's width |
| The figures | one row a measure; the head a **sunken row**, Today's column in **gold ink** (gold is now), its figures quiet, the new link's bold |
| "The new link — not on your roster yet" | a **navy pill without a ⚠️** — what the grid is, never a warning |
| The 26 weeks | Team Week View's **7px chips**; a rest day outlined, no fill; a cover week Spare's purple. **Two halves side by side** where the card holds both, one column on a phone, where the days of the week follow the reader down. Its key is a row across the card from 1024px |
| The pack | **one card of rows**, the icon in the 32px tile, the format and length the quiet line, › |
| The shortlist, now decided | **one folded card**: the three compared A to Z in the same shape, then the other two's weeks and files. A record is kept whole, and out of the way |
| A pack file opened (the PDF viewer) | a **sheet from the foot**, as the Daily Huddle (§6.1): the name at 18px, its details the quiet line, the ✕ and the zoom quiet 36px circles (the ✕ above the +), the pages on the sunken ground with a hairline |
| Signed out, or not for you | the door's head with **this page's tile and name** (🔁, New CEA Link) |

Held by `e2e/satin-pages.spec.js` → "New CEA Link": every stop has a ring, axe finds nothing in its states, and the stuck strip spans
the sheet; and by `e2e/newlink.spec.js` → "the weeks" and "the days of the week follow".

### 6.6 Trains (retired)

The Trains page retired on 20 Dec 2026 (`docs/DECISIONS.md` → "The Trains page retired"). The number stays.

### 6.7 Pay is a card page

Admin's recipe whole, its head "Pay Calculator" (§6.2); what only Pay has is in `paycalc-satin.css` (owner, 9, 10 and 19 Dec 2026).

**The payslip and its answer**

| Part | Satin |
|---|---|
| The payslip | the month's heading: "● Paid 18 Dec 2026" between the arrow circles, its ● a gold dot in a navy hairline (the payslip being paid now). Short months, each heading on one line at 352px; the picker's list keeps them whole. No words under the arrows. Under it one line: "● This pay period", or, paged away, "Back to this pay period" |
| The payslip's facts | ONE white card, a sheet's list of facts: the dates worked across the top; the tax year "· paid every 4 weeks" with the P-number beside it; what is saved, and Clear all entries; then the calendar as a row — the 📅 on a sunken tile, its words, a › |
| The take-home | **the green Tile**, the pills under its figure saying what is in it: money added green on white, hours from your calendar gold, a method paper; the figure at 30px navy, its label in success ink. It is its own edge: no paper card round it, and under 1024px the results take the cards' 16px gutter. Money that is yours is green wherever it appears: this tile, the take-home's row, its share of the bar, the Holiday Pay Premium and the back pay |
| The breakdown | rows under hairlines; a deduction a minus in plain ink (red is failed or destroys); the share of pay one bar, a colour for each part — tax navy, NI sky blue, pension teal, student loan purple, never gold — the take-home green |
| The bar at the foot | navy, the figure white at 18px; its words wrap at larger text, never cut, and the £ drops under them when a word and the £ cannot share a line; the page's foot reserves the bar's measured height |

**The hours**

- **Each rate row is a tile in its rate's hue** (8% fill, 34% edge); a row with no rate keeps the neutral edge. Its description runs the
  tile's full width under the boxes. The rate is a 7px chip in its **kind's** tint: RDW raspberry for Rest Day Working, a worked Sunday and
  Boxing Day; Overtime the shift change's indigo; Peer Training Other's green; a Saturday orange; a bank holiday teal.
- **The hours and minutes boxes** are the app's field: sunken, the 1.5px edge, 16px ink.
- **Gold means it came from your calendar** — the one gold that is not "now" (owner, 16 Dec 2026). A figure the calendar gave is a gold
  tint with a deeper gold edge, saved or not; **one not yet saved takes a dashed edge on the same gold** (§6; `.roster-unsaved`, one
  derivation, `paycalc-calendar-figures.js`). The dash survives High Contrast; paper prints the figure bare.
- **From your calendar** is one table, each row's emoji on a tile in its rate's hue: a kind whose hours match and are saved a green tile, one that differs an orange tile, one shown and
  not saved a gold tile with the dashed edge ("Suggested, not saved"), one not yet filled a plain row; the save line counts the figures not
  saved and names the act that keeps them. Each row is a subgrid of the list, so names, hours and day counts each start at one place. The
  box's width in em picks the shape, the same for every row: from 32em one line; below it the hours and day count go under the name; under
  22em the day count has its own line. Nothing is ever cut.
- **"Show days"** is the page's one disclosure recipe, drawn **white** on the box's breath of navy, where the 7% tint would not show: a quiet
  act on a tinted surface takes white. It shares "Fill from calendar"'s row where both fit. Its days are chips in their kind's tint; under 20em each is two lines.

**Everything else**

- **Shared roles are the other pages'**: every quiet act the 7% navy tint, the navy act 600, the tax years the compact segment (§6.1), notes
  tiles in their meaning with no side rule. What stays Pay's own is what only Pay has: the take-home, the breakdown, the share bar, the stepper.
- **Where a figure comes from** is one white list: a row each, hairlines between, the chosen row a breath of navy with its words navy 600.
- **Your Settings' tile is its status**: green once checked for this payslip's tax year, orange until then, no status on a year that is over.
- **States**: the save line is quiet when nothing is saved, green only when saved; Clear armed is the error-tint pill; the payslip
  check's lines are rows under hairlines, the one asked about a tile with white acts, each in the colour §0's plan gives it (green the same, orange differs, never red); an open section drops its datum, as Admin's; Add is a quiet
  circle, and set to deduct it takes the error's tint (it decides whether money is added or taken off).
- **Words that act on a line of facts** ("Clear all entries", the calendar link) are 30px boxes with a 44px reach (§7.1).
- **Move Your Pay Data**: two jobs, each a titled part under a hairline; one navy act (Send, Download, or Restore where nothing is saved); the paste box folded.

**At 1.5× and 2× text, and under High Contrast** (`e2e/paycalc-larger.spec.js`; `e2e/forced-colors.spec.js` → "Pay's states keep
their edges"): an emoji in a fixed box grows the box with it (`max(28px, 1.75em)` for a card head's tile), a £ before a figure leaves room
in `em`, a figure ("≈ £1,176.52") never breaks, and a column that would leave a word a line gives way. Under a forced-colours theme every
tile and chip drawn as a tint in an inset shadow takes a 1px `CanvasText` edge, and the three kinds of hours box keep three edges: typed
solid, the calendar's and kept double, the calendar's not saved dashed.

### 6.8 The launch — the splash and the loading skeleton

**The splash is the frame's own pieces at a launch's size** (owner, 9 Dec 2026): on the navy, the masthead's framed tile at 64px (14px
corner), the app's name in its two weights at 20px (the place white, the tool `--on-navy-muted`), and a 72px hairline of progress — white on
the frame's hairline track, never gold, because gold is now. The group sits a little above the middle. The Calendar's own markup and rules draw
it, so it is up from the first frame.

**The skeleton is the sheet about to arrive**: one paper sheet under the masthead with its 24px corners; the month's two arrow circles and its
heading, the name row, the seven day letters, and 70px cells 4px apart (3px under 360px). Its ghosts are a breath of navy (7%), pulsing. The
month lands where the skeleton drew it: `e2e/satin-calendar.spec.js` → "the Satin skeleton is the sheet about to arrive".

**A month the Calendar cannot show yet is drawn, withheld** (owner, 11 Dec 2026). While it checks the member's access ("Checking…"), or when it
could not ("Couldn't check"), the grid is the month's own shape as ghosts (3.5% navy in a 9% edge), the days outside the month quieter, and over
its middle a 300px card holding the message, its emoji in a 48px tile. Checking, a short bar travels along the card's foot; could not, the tiles
turn the sunken grey and "Try again" is the full-width navy act. The ghost is `aria-hidden` and holds no day, so nothing can be read or pressed
through it (`calendar-renderer.js` → `buildGhostMonth`). **Team View's week waits and fails on the same card**, over a line for everybody in
the grade (25 Dec 2026; `withheldWords`, `calendar-data-state.js`).

**A card page waits behind its own sheet.** It is CSS alone: until the page has drawn, `<body class="page-waits">` hides it behind
the navy frame, one paper sheet at 72px, and the page's tile, name and two sections as still ghosts, from the first paint and with no script. The sheet lifts when `<html>` carries `page-drawn` (`perf-reporter.js` →
`markPageDrawn`), so the reader sees the page whole, not its headings first. **It can never strand anyone**: the wait ends itself
after 3s. Held by `e2e/satin-pages.spec.js` → "waits behind the loading sheet from its first paint" and "the loading sheet goes the moment the page says it is drawn".

**Nothing moves once the page is shown.** Layout shift stays under 0.1 on every page, and none that a person sees
(`e2e/satin-pages.spec.js` → "does not move once it is shown"). What that asks of a change:

- **A panel holds its place while its data loads.** Show it while it waits, but **inert** — no tap, Tab or screen reader reaches it — and hide it
  only when the load failed. Hidden until its data arrives, it pushes everything under it down.
- **Nothing is fitted after the paint.** What a script does to a drawn row (shortening a title, moving a control) happens before the paint, in the
  same frame (`page-shell.js` → `watch`).
- **A control under the sheet takes no focus**, so ask for it again once the page is drawn (`whenPageDrawn`).
- **Never take out a control the page has not yet found by id**: leave it hidden in the markup, as the Links Selector's month arrows are
  (`.sp-arrow-park`).
- **One jump is by design**: Settings opens a card that needs attention once that member's data arrives. A member with nothing outstanding sees no
  movement.

**What every app page shares round its own content is `page-shell.js`**: the menu, the pop-ups' heads, the sign-in cards, the sub-pages' masthead and the
pills beside section titles. It starts before the page's own script, moves and annotates the page's own elements and never replaces one, and nothing
calls it. A rule only one page needs goes in that page's own module, which may use `watch`.

### 6.9 Operations is a card page

Admin's recipe (§6.2), and nothing invented: every part of Operations takes a part another page already has (owner, 9 and 11 Dec 2026). Its own rules
close `operations-reports.css`.

| Operations' part | Is |
|---|---|
| the groups — Publish, Roster & accounts, Monitoring | Settings' quiet labels under a hairline |
| Needs attention; Password Reset Requests | Settings' summary: the orange tile, its things to do 44px rows under hairlines with the count's pill and a ›; all clear the slim green line |
| each section's emoji | **Settings' status tile** (§3.4 rule 7): Password Reset Requests, Staff Login Accounts and the Error Log green when they have looked and found nothing, orange when something waits, sunken grey when they could not look; the rest a breath of navy |
| the folded rows | a chip each: an upload's latest date, Usage this month's member-devices, App Speed this month's Usable quick share in its verdict's tone — none when the month has no Usable timings |
| an upload (Huddle, Circular, Newsletter, Weekly Roster) | **one small form**: the day (and grade) and the file side by side on the sunken well, Choose file a paper row with its 📎 tile, the chosen file's row under them, the navy act across the foot |
| Upload, Read roster, Check against the app, Save | the navy act; waiting for a file, the resting act (Admin's Save); its answer shown, the quiet tint |
| Choose file, Try again, Check again, Copy the list, Clear the check | the quiet act, its words' width; Upload a different file, under Save, the pair's (§0.1, Acts) |
| Clear, Skip all, Copy details, Resolve, Undo, Enter the shift | the small act (§0.1), on the 10px corner: a word, not a circle |
| Account status | one white list, a member a row that OPENS (`details.fold`): the name, Default the warning's pill or their own password the green one, the email under them — beside the name on a card of 40em. Open, a breath of navy, its small acts on one line: Give a code navy, Remove red |
| Staff Login Accounts' answer | a status line on its tone's quiet tint: all set green, something to fix orange, could not check the sunken paper |
| anything that waits for a decision (a reset request, an unresolved error, a roster day nobody could read, the leave sheet's days to ask about) | **one decision colour**, the warning's orange tile and ink (`--conflict-strong`, `--al-confirm-bg`) |
| the roster review's days | **Admin's week rows**: each day wears the kind the roster writes, its chips paper edged in their kind; a decision the orange tile, a day set aside sunken |
| Booked leave on a new line | each day in what it BECOMES: a day to add leave's teal, a day given back Rest's outline; one to ask about the decision orange, one only to mention sunken |
| the review's answers (Keep saved / Use new roster, a reading, Skip) | the track: side by side, two to a row (its column floor 10em), the chosen one raised paper in bold — Skip too, so nothing on paper says "saved" before it is |
| the review's tick; its hand entry's types | the app's navy tick; Admin's type pills, type by type (`page-identity-parity.test.mjs` holds the colours) |
| This month / Last month | the compact segment (§6.1) |
| the reports (Usage, App Speed) | a section heading leads with the 26px quiet tile; a **figure** is a paper tile lifted off the sheet (`--shadow-1`); a **speed verdict** is its meaning's tile with its bar inside its foot, the % in its tone's ink; every list is rows under hairlines, a page led by its menu tile; the legend three chips |
| Page popularity's bars | each page's **menu colour** (§3.4, "A page"); a document or guide keeps the navy |
| the Error Log | **one row a fault**, read like an inbox: the page's tile in its menu colour, the message as the title in the body's ink — never red, every row is an error — then where and when, who, and chips for what changes the diagnosis; everything else folded under Details. Waiting the warning's tint, resolved the sunken paper, a slow-save diagnostic a breath of navy. One left edge for the words, the chips, the fold and the acts; the row's grid column is `minmax(0, 1fr)`, so an open stack scrolls in its own box |

Answers stand 32px in rows 12 apart, so one reach ends where the next begins. Held by `e2e/satin-pages.spec.js` → "Operations wears
it" and the tests beside it.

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

### 6.11 Retired

The Link Designer's own parts. The page left the app on 23 Dec 2026 (`docs/DECISIONS.md`). The number stays.

### 6.12 Paper — every printout one family

Satin decides how a printout LOOKS; each page's own print stylesheet decides what is hidden, where it breaks and the paper
(owner, 11 Dec 2026). Every rule is `@media print` under a body class (§0). The masthead, and the note three pages print, are in the shared Satin
block; each page's paper closes its own sheet (the Calendar's `index-loading.css`, Pay's `paycalc-paper.css`, the guides' `guide-shell.css`).

| On paper | Is |
|---|---|
| The ground | white paper; nothing from the screen's frame — no navy canvas, rounded cards, shadows, bars, menu, `?`, ▾, "Show more" or empty field |
| The masthead (every app printout) | `print-masthead.js` → `startPrintMasthead`, started by `page-shell.js`: "Marylebone Roster · <tool>" and the printed time; the title (the member, the week, "Pay estimate", the proposal) 18pt navy; the context line (roster weeks, grade, pay period, proposal code) 10pt; a 2pt navy rule. Every word is the page's own. Built at load and kept current: AirPrint fires no `beforeprint` |
| A section | 11pt/700 navy over a hairline; no filled bar |
| A table | navy column heads over a navy rule; hairline rows (86% grey: lighter vanishes on a laser printer); figures tabular, right-aligned |
| A kind of day | its tile (14% tint, 58% edge, its ink) AND its written name, so greyscale keeps the meaning; Rest paper, outlined; today the 2.5pt gold ring |
| The month | the whole A4 sheet: 34mm days (six weeks and the key fit), the times 13pt, start over finish; the member the title, the month heading the grid |
| Team week | one landscape sheet, rows 6mm; today's column a gold head and gold rules |
| The pay estimate | a ledger: the take-home in Pay's green tile at 28pt; then every earnings line, Total pay under a navy rule, the deductions (minus signs, error ink), the take-home under a double rule; under the earnings, one quiet "Left empty: …" line naming the Hours rows the payslip offered that hold nothing; settings a record, the grade the one THIS payslip is priced at; the hours one row each, never split across sheets. Its fullest case is two sheets (`e2e/paycalc-print.spec.js` reads the A4 PDF back) |
| New CEA Link | three sheets: what the link is and its weeks, in two halves, on the first; the tinted cards as on screen. The files never print (a row to press), nor the two proposals not chosen unless their card was opened |
| The guides | colour only from the shared sheet — each guide sets its own spacing, measured to the pixel (the Staff Guide's two sheets, the Rangers guide's whole cards), and the shift badges are the screen's tints: the banner navy words on white over a navy rule, navy heading marks (gold is "now"), table heads navy words over a navy rule with no fill, a tip the navy information box |
| The Links Selector | the totals in the key's recipe (a figure in its kind's ink, no pill); the year view's names over a navy rule and its days as tiles; the comparison's week heads navy words over a navy rule. The masthead names the view and the context line the rest |
| Admin · Settings · Operations | worked, not read, so they print a NOTE, signed out too: under the masthead, one card — the page's icon on its accent tile, "This is an interactive page", what the page is for, and, on Admin, where to print your shifts. Ctrl+P / ⌘P there opens the same words as a dialog (`print-notice.js`). The browser's Print menu cannot be refused |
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

## 7. Size, touch and height

### 7.1 Touch: a 44px reach

- A control's reach is **44px** in both directions. A smaller visible control gets an invisible `::before`
  (`position: absolute; inset: -4px` on a 36px circle).
- Two neighbouring controls each reach **half the gap** towards the other — never over it. Circles in a row stand **8px apart** with
  4px of reach each; a section's two 28px helper keys stand **16px apart** with 8px each. Two rows of pills stand **12px** apart.
- **Words that act reach 44 without standing 44.** A link or a word-button in a line of text ("Clear all entries") keeps a box no
  taller than its words need (30px) and gets its reach from an invisible area. A 44px box around 13px words stands a band of white
  above and below them.
- **A press answers, on everything** (22 Dec 2026): while it is held, a control steps back to 72% — a row, an arrow, a day, a word that is a link —
  and an act also moves in (`--press-scale`). One rule by what a thing is (`shared-cards.css`, `guide-shell.css` → A PRESS ANSWERS), so a new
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
| Masthead | **56** on every page |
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
step 5), and put both numbers in the PR. The month, its key and its bar fit an upright 667px phone; whatever a page is FOR is on its
first screen.

### 7.3 Spacing

**How space is spent — in this order** (§2 standard 2; owner, 21 Dec 2026):

1. **Space separates groups; it never decorates.** Ask of every gap: *which two things does it keep apart?* If the answer is "nothing",
   it goes.
2. **The table below is a ceiling.** Tighter is fine where the words still read at 1.3×; looser needs its reason beside the rule.
3. **Nothing holds room for words that are not there.** A hint under a button, a "Saved" waiting for a save: an empty slot is
   `display: none`, and its words arrive in the same place, after the press that brings them.
4. **A control's 44px is a reach, not a height** (§7.1). A picker that stands 44px tall beside words centres them in a box nobody sees,
   and the space shows as padding.
5. **No band for one thing**: a button, a chip or a word alone on a band moves up beside its neighbour, where there is room.
6. **Space adds up — measure the sum, not the parts**: a margin, a padding and an empty slot, each within the lists, still make a 42px
   band under a button. **A bar that sticks carries its own padding, so its margins give that much up** (Admin's week, 23 Dec 2026).
7. **Over 30px of nothing inside a card is a defect until it is explained** — between two things, over the first or under the LAST —
   and so is a box whose space above and below its content differ by more than 6px, a small box padded past 18px, or a section break
   looser than the table's. `e2e/satin-space.js` measures them all from the words themselves, so beside a hairline it allows the
   loosest figure below and 6px for the lines' leading: 24px over, 18 under.

| Between | Space |
|---|---|
| a section's description and the first thing under it | **12–14px**, on every card page (owner, 10 Dec 2026). Written once (`.card-header-toggle + .card-explainer`); a box or a control counts from its edge, words from their top |
| one section and the next | a hairline: **12px** over it (a guide's section 16; a section that never folds 18, §0.1) and the title **12px** under it |
| lines that belong together (a heading and its facts, a fact and its act) | 2–12px |
| a note box and the words around it | its own 10px padding on top of the gap above — which is the box, not a gap |

What a dialog, a label or a card's inside takes is §0.1. Held by `e2e/satin-states.spec.js` → "no paper with nothing on it": every state in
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
- **A bar of words and buttons wraps when it runs out of room** (Admin's Unsaved bar: the words keep an `8em` floor, so only at
  large text do the buttons drop beneath them).
- **Which screen answers which question**: 375 × 667 whether it FITS (the design width, the shortest phone), 320px the narrowest, and
  **360 × 780 what it SPENDS** (§0.4 step 5); ×1.3 text on each, and **2× text**, Android's largest, through `a11y.spec.mjs`.

### Larger screens

Every rule is inside a `min-width` query, so **a phone is untouched** (owner, 9 Dec 2026).

| From | What changes |
|---|---|
| **600px wide and 500px tall — THE ROOM** | A tablet either way up and every laptop; a phone on its side is under 500px tall, so it keeps its bar. The navy is a room and the sheet stands centred in it. The Calendar's five buttons gather into a **dock**: the bar's own navy and buttons, a capsule under the month, never covering the month or its key |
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
- **The short laptop's month fits with its key and its dock.** Under 800px tall the days are 2 : 1; under 720px a SIX-week month's are 9 : 4,
  its times at the body's size, set close. Under the masthead (1024 to 1199px wide, an iPad Air on its side) a six-week month takes 2 : 1
  to 899px tall.

**Every page**
- **The short laptop is the test, not the big monitor.** On a 14-inch laptop's 1280 × 650, what a page is FOR (the month, the week to change, the
  pay result, the save) is on the first screen, and a pop-up's title and acts both in it.
- **Centred from 600px wide, at any height.** Too short for the room: the phone's layout, centred.
- **A sign-in is a form's width** — 440px, centred; under 500px tall 600px, with Grade and Your name on one line, so Sign in is on screen. A password box never runs the width of the room.
- **Beside the rail the page is 328px narrower than its window**, so 1200px is the TIGHTEST two-column page, 848px, not 1024. Columns must fit that,
  and a part inside one asks its CARD's width (`@container`), never the window's (`e2e/large-screens.spec.js`).
- **A page's head spans the sheet, first**, above any columns. The app's name stands beside ☰ at every width.
- **An empty column is a layout fault, not a margin** (owner, 10 Dec 2026): put what is stacked beside it, never widen something to fill it. New CEA
  Link's key is a row across the card; Settings is two equal columns, Your data under Your account (`settings-app.js` →
  `yourDataUnderAccount`).
- **What is fixed to the window's foot lines up with the page, not the window** (Pay's total bar: beside the rail, and on half a screen).
- **A scroll bar never moves the page**: Windows' takes 10px, so every page always keeps that room (`shared-base.css`). A page meant to fit fits
  1366 × 641 (a 1366 × 768 laptop) exactly: half a pixel over is a bar that scrolls nothing.
- **A mouse may drag and a keyboard may walk.** A file held over an upload card lights it, a dashed navy edge on 7% navy (`.is-drop-target`); a list
  the app draws takes ↑ ↓ Home End and a letter, as the computer's own does.
- **A short screen slims the floating bar** (owner, 20 Dec 2026): wider than tall and under 560px high — a laptop at 150%, a phone on its side — each
  button is its tile BESIDE its word on one 44px line, 70 → 52px (`e2e/satin-pages.spec.js`).
- **Zoom is a narrower window.** 1280 × 650 is 1024 × 520 at 125%, 853 × 433 at 150%, 640 × 325 at 200%: check those too.

**Windows draws the app's emoji in Noto Color Emoji** (`emojiOnWindows`, `windows-emoji.js`; owner, 10 Dec 2026): its own set looks nothing like a phone's:
- **Asked of the PLATFORM, never the width** (`isWindows`). A Mac, an iPhone, a Samsung or a Chromebook keeps its own maker's set.
- **It works offline**: `warmEmojiFont` asks for all ten pieces once the page is idle, on Windows only, never offline or with data saving on. A phone
  never downloads them. A piece not yet here draws in the system's set.
- **A new emoji in the app means a new cut of the set**: it holds only the emoji the app uses, and one outside it draws in Windows' own beside Noto's.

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
- **A label says the least that is clear beside its answer**: "You start on", beside "Week 7".
- **Don't name a control by words it does not carry**: arrows drawn ‹ › are "the ‹ › arrows beside the month", not "Prev and Next".

---

## 10. The checks — run them, don't eyeball

**What fails the build.** These run in CI on every push, the browser ones in Chromium and in iPhone WebKit; a change is not done while one is red.

| Test | Holds |
|---|---|
| `e2e/satin-pages.spec.js`, `e2e/satin-calendar.spec.js` | the design on the real app. The ones to know: "the type audit" (sizes, weights), "every card page opens the same way", "one look" (one pill, one ?, no box sitting on a line), "no paper with nothing on it", "the colour register", "every focus ring stands out from its surface", "every pop-up on the Calendar and Pay", "nothing on a Satin page is still drawn today's way" (the residue reader) |
| `e2e/satin-states.spec.js` | "no paper with nothing on it" (§7.3), no act wider than its job (§0.1), nothing cut short, split or grey on grey (`e2e/satin-words.js`), **no kind of day or pay shown in grey** (`e2e/satin-colour.js`; §3.4 rule 8), on **every state of every page**: the reference phone, a larger one at 1.3× text, and a computer |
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
| `coverage.spec.mjs`, `form-dialog.spec.mjs` | pop-ups at one scale, measured beside each other (§0.4 step 2) | you added a control |
| `audit.spec.mjs` | every page side by side at 375 and 320px: reach under 44px, any corner, circle or type size not in §4.2 and §5, axe, then 1.3× text | you changed a shared rule |
| `a11y.spec.mjs` | what a person would meet: axe at WCAG 2.2 AA, contrast measured from the pixels, what a screen reader announces, chosen states said and seen, targets, a Tab walk, reduced motion, 2× text | you changed a surface's colour |
| `android.spec.mjs` | 360 and 412px, larger text, the system Back | a layout change |
| `laptop-audit.spec.mjs` | four windows, three zooms, the band edges ±1px, real tasks, the keys | a computer layout change |
| `sizes.spec.mjs` | every state and pop-up, resized through tablets, split views, laptops, zoom and monitors | a layout change on any screen |
| `experiments/print/capture.spec.mjs` | every printout, as a PDF | you changed paper (§6.12) |

Run one:

```
LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
  --config=experiments/livery/playwright.config.mjs --trace off --reporter=line states.spec.mjs -g settings
```

**Measure a relation, not only a value.** A box can have the right corner, size and padding and still sit hard on the line above it. Anything that relates
two things — a box to its neighbour, its words to its own edges, one page's pill to another's — is measured both ways before it is called done.

**Colour**, where a change could grey something: §0.4 step 6 (`colour-share.mjs` and `colour-census.mjs`, run by `states.spec.mjs`).

**What the build's checks leave out, so look:** a control's height, a table's cells, whether the biggest thing is the right one, and any state not in
`STATES`. A clean run says nothing was found where it looked: open the screen too.

**What no machine here can see:** the on-screen keyboard, the home indicator's inset, Safari's toolbars, the installed app, VoiceOver and TalkBack (§13).

---

## 11. Adding a screen in Satin — the checklist

For a whole new screen. A new control on an existing screen needs only §0.

1. **Say what the screen is FOR**, in one sentence. That thing is on the first screen of the reference phone and of a short laptop.
2. **Photograph its nearest neighbour** first — the page yours should look like a sibling of — the same way you will photograph yours.
3. **Frame and sheet**: navy masthead (56px), one paper sheet (24px corners), nothing floating on navy. Its `<body>` classes are §0's.
4. **Heading**: a card page opens on its head (§6.2). A heading that pages through time sits between two quiet 36px arrow circles, on every page: the Calendar's month at 20px, a card page's week or payslip at 18.
5. **Colour by meaning** (§3). Ask of each colour: *what does it mean?* If the answer is "nothing", it is paper. Ask of each repeated thing: *has it a
   meaning it isn't showing?*
6. **Shape by role** (§4). Ask of each round thing: *is it a button?*
7. **States from §6**, never new ones; acts from §0.1's table, never a width of their own; pop-ups from §6.1, with no rules of their own. **No box inside a tinted thing.**
8. **Spend no space on nothing** (§7.3): photograph the first screen and an open card on the reference phone at 1× and 1.3×, and cut every band that
   holds nothing a reader needs.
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

---

## 13. Not yet designed, or not yet seen by a person

So nobody assumes it is:

- **On a real iPhone:** Safari's engine runs the design's tests on every branch in CI, but nobody has reviewed Satin on one.
- **With a screen reader:** VoiceOver and TalkBack are a person's job, on a phone.
- **On a real Windows PC**, where the emoji set (§8) is the part a Linux browser cannot show.
- **On real paper** (§6.12): measured as Chromium PDFs; Safari's print, an iPhone's AirPrint and a station printer have not been tried.
- **A shared class** for the compact segment (§6.1): each page still has its own.
- **Real people doing real tasks** — the recommended next check.
