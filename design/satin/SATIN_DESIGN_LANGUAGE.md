# Satin — the design language

*Written 6 December 2026, revised 10 December 2026 (§0, the builder's map: styles, components, worked examples, the definition of done — after the coverage review), and 9 December 2026 (one head, one section title and one helper on every card page — §4.2,
§5, §6.2, §7.3; the launch — §6.8; no paper with nothing on it — §7.3, §10; Operations — §6.9), from the Satin prototypes in `experiments/livery/` and every decision the owner made on
them. Satin is the app's only design (`docs/SATIN_ONLY_PLAN.md`): where `.claude/rules/css-tokens.md` describes a base
recipe Satin overrides, this file wins.*

**What this file is for.** Satin is now about thirty screens and states. They read as one design because a small
number of rules were applied the same way every time, and because they were **measured**, not judged by eye. This
file is those rules, in the order you need them, so that the next screen is built the same way — by a person or by
a future session — and so that "is it cohesive?" can be answered with numbers.

**How to use it.** Building something? Start with **§0, the map**: which token, class or helper to use, which component to reuse, two worked examples, the definition of done, and what to do when nothing fits. Then read §1 and §2 before touching anything. Build with §3–§8. Before showing anyone, run §10 and §0.4. If a
screen needs something this file does not cover, decide it, write it here, and apply it everywhere it already
appears in the same change — a rule kept in one screen is a seam waiting to be found.

The decisions log, with dates and the owner's words, is `experiments/livery/README.md` → "Decisions so far". This file is the rules;
that table is the history.

---

## 0. Building with Satin — the map (read this before you write any UI)

**For anyone adding or changing a screen, including a future Claude Code session.** §1–§13 say what Satin *is*; this
section says what to *type*: which token, class or helper carries each role, which component to reuse, two worked
examples, how to prove the result, and what to do when nothing here fits. Every path, token, class and helper below was
checked against the repository on 10 December 2026; if one has moved, fix this section in the same change.

**How Satin reaches a page — one layer, one markup.** You write ordinary app markup with the **shared classes** below,
and the page's stylesheets draw it in Satin: every page draws itself in Satin since its move to Satin only
(`docs/SATIN_ONLY_PLAN.md` Part 2, the Calendar last, at 2.11). Each page's markup carries its body classes (`satinpage`
on the Calendar and Links Selector, `satinadmin satinmast` plus `satinpay`, `satinsettings`, `satinops`, `satintrains`,
`satinnewlink` on the card pages; `satinday`, `satinal` for the day and leave sheets), and its rules are its own sheet's:
the Calendar's close `index-loading.css`, the layer every page shares (the pop-ups, the menu, the sign-in screens, the
card recipe) closes `shared-cards.css`. Edit them there like any other rule. The classes keep their names until Part 3.

**Themes.** The app has **one theme, light**. There is no dark mode to support. The screen design is wrapped in
`@media screen` in each sheet; paper has its own block, after it (§6.12). The colour meanings below are therefore one set, used everywhere.

### 0.1 Which style do I use?

**Never write a literal where a token exists** (`css-hex-parity.test.mjs` refuses hex; `.claude/rules/css-tokens.md`
owns the live tokens). Tokens are in `:root` in [`shared.css`](../../shared.css) unless named otherwise.

**Type** — the scale is tokens, and on a computer the whole scale steps up one notch by itself (`shared.css`, the
large-screen block), so a size written as a token is right on both.

| Role | Token / rule | Size, weight | Where it is decided |
|---|---|---|---|
| A pop-up's title (dialog, sheet, picker, notice) | `.dialog-title` / the shared title rule | `--type-large` 18px / 700, navy | `shared-cards.css` (Satin's block) (the title list); §6.1 |
| A card page's name | the page's own markup (`.sp-page-head`), on every card page since its move to Satin only | 18px / 700 | §6.2 |
| A section's title on a card page | the card's `h2` in `.card-header-toggle` | `--type-body` 14px / 700, navy | §5 |
| A heading inside a section | a box's own title | 13px / 700 | §5 |
| Body prose, a dialog's message | `.dialog-message`, `.notice-body`, `p` | `--type-body` 14px / 400, `--text-dark`, line height 1.4 | §5 "one reading rhythm" |
| The quiet line under a sheet's title (who, when: "G. Miller · CEA Week 6") | the sheet's own sub-line | 13px / 600, `--text-mid` | §6.1 "Head". **A dialog has no quiet line**: what it asks is its message |
| A section's opening line | `.card-explainer` | `--type-label` 13px / 400 | §5 |
| **A field's name** | **`label.field-eyebrow`** | `--type-label` 13px / 600, `--text-mid` | `shared-cards.css` (Satin's block) → `body.satinadmin .field-eyebrow` and the page labels beside it |
| A hint or field note | `.hint`, a note under a field | `--type-small` 12px | §5 |
| A pill (a state, a datum) | `.card-year-chip` | 12px / 700, 18px tall | `shared-cards.css` (Satin's block) → `body.satinadmin .card-header-toggle .card-year-chip` |
| A chip on a dense row | the row's own chip class | `--type-badge` 11px / 700 | §5 — **nothing under 11px** |
| A page's act | `.btn-action` | `--type-button` 15px / 600 | §5 |
| **A pop-up's act** | `.dialog-btn` | `--type-body` **14px** / 600 | §6.1 "Acts" |
| A figure that is the point | the figure's own class, `tabular-nums` | 24–30px / 700 (`--type-xl` 24) | §5 |

Only three weights exist: 400, 600, 700. `<strong>` is 700 and navy in a pop-up.

**Spacing and padding** — the app has a card rhythm, not a general scale: `--space-2` 8, `--space-3` 12, `--space-4` 16,
`--space-5` 24 (`shared.css`). The measured rules a developer meets:

| Between / inside | Value | Set by |
|---|---|---|
| A pop-up's edge and its content | 20px top, 18px sides and foot | `.dialog-lb-content` (`shared-cards.css` (Satin's block)) |
| A sheet's sides (phone) | **20px**, the grab handle spanning the same | `--sheet-pad-x` |
| The parts of a dialog (title, message, field, actions) | 12px | `.dialog-lb-content { gap: 12px }` (`shared-overlays.css`) |
| **A label and its field** | **4px** | `.field-eyebrow { margin-bottom: 4px }`; `label.field-eyebrow` is a block so it lands (`shared-cards.css`). Operations' own labels are 6px — a known 2px drift, so copy §0.3 A, not that page |
| One field and the next | 12px | the dialog's gap — wrap each label and field in one `<div>` |
| The last field (or the message) and the actions | 28px: the dialog's 12px gap and the actions' 16px | `.dialog-actions { margin-top: 16px }` (Satin) |
| A card's inside | 4px top, 16px sides, 18px foot | `.card-body` (`shared-cards.css` (Satin's block)); today's `.card-collapsible-body` is `--space-3 --space-4` |
| A section's description and the first thing under it | 12–14px | `shared-cards.css` (Satin's block) → `.card-header-toggle + .card-explainer` (§7.3) |
| A section and the next | a hairline, the title 14px under it | §7.3 |
| Circles in a row / pills in rows | 8px / 12px | §7.1 |
| **Dense rows may be tighter — and only these** | a month cell 70px min, an Admin day row 52px, a list or picker row 48px, chips on a 7px corner at 11px | §7.2. A form or a settings section never borrows a dense row's spacing |

**Colour** — meanings, not decoration (§3). The tokens a developer reaches for:

| Role | Token |
|---|---|
| Ground / a card / a sunken track or field | `--surface` / `white` / `--surface-sunken` (`--field-bg`) |
| Text: main, label, quiet | `--text-dark` / `--text-mid` / `--text-light` — never lighter than `--text-light` for words |
| Hairlines / a field's edge | `--border-light` / `--border-mid` (`--field-border`, 2px, is a page's text field; a pop-up's field and every other edge is an inset 1px shadow) |
| An action | `--primary-blue` (navy) |
| Now, where you are | `--accent-gold` — **only** now |
| Chosen | a breath of navy: `color-mix(in oklab, var(--primary-blue) 4–8%, white)` (§3.4 table) |
| The kinds of day | `--k` / `--ink` pairs in §3.2: Early `--orange`, Late `--blue-sky`, Night `--night`, Spare `--purple`, RDW `--rdw`, AL `--al`, Absent `--absence`, Other `--other` — the same pair on every surface that draws a day |
| Pay's own, and money that is yours | `--green` / `--success-text` |
| Error, destroys / warning / good news | `--error-red` (`--error-bg`, `--error-text`) / `--orange-text` ink with ⚠ / `--success-text` on a green quiet tint |

**Corners and elevation** — `--radius-button` and `--radius-field` 12px (a button, a field); a card 14px; a sheet or pop-up
`--radius-panel` 24px; a pill `--radius-pill`; a tile 10px; a chip 7px (§4.2 is the full list — a value not there is a
bug). Shadows: `--shadow-1` a chosen segment or chip, `--shadow-2` a card or sticky bar, `--shadow-3` a pop-up,
`--shadow-up` a bar fixed to the foot, `--shadow-stuck` a bar stuck at the top (§6.10). Edges are `box-shadow: inset 0 0 0 1px …`,
never `border` — but a page's text field, which keeps `--field-border`'s 2px edge (§3.3).

**Focus** — `--focus-outline` (navy) on paper and every white pop-up, `--focus-outline-light` on navy, `--focus-ring` round
a field. A surface you recolour takes its ring with it (§6).

### 0.2 Which component do I reuse?

Links are relative to this file. "Today" below means the retired legacy design, measured before each page's move.

| Component | Purpose | Use exactly | A good working example |
|---|---|---|---|
| **Any pop-up** | a panel over the page | `.lb-overlay` > `.lb-content`, opened with **`createLightbox()`** — focus save and return, Escape, Android Back, the Tab trap, scroll lock. Never a hand-written lifecycle | [`calendar-month-jump.js`](../../calendar-month-jump.js) with `#monthJumpOverlay` in [`index.html`](../../index.html) |
| **A question** | yes / no, one sentence | **`confirmDialog({ title, message, confirmLabel, danger })`** ([`overlay.js`](../../overlay.js)) — builds `.dialog-lb-content`, resolves `true`/`false` | [`settings-app.js`](../../settings-app.js) → "Remove your work email?" |
| A question with one option | yes / no and one tick box | **`confirmWithOption({ …, option: { label, hint } })`** | [`operations-accounts.js`](../../operations-accounts.js) → `doReset`, words in [`operations-reset.js`](../../operations-reset.js) |
| A one-line answer | a name, a label | **`promptDialog({ title, message, defaultValue, maxLength, confirmLabel })`** | [`link-designer-app.js`](../../link-designer-app.js) (the Link Designer is paused; the helper is live) |
| **A form of several fields** | edit a few related values | static markup from the shared dialog parts + `createLightbox()` — the recipe in §0.3 A | `experiments/livery/form-dialog.spec.mjs` renders it in Satin |
| A sheet on a phone | a picker or a form from the foot | add `lb-sheet` to the overlay and `<button class="lb-sheet-grab" tabindex="-1" aria-hidden="true">`, then **`wireSheetDrag({ handle, panel, close })`** ([`sheet-drag.js`](../../sheet-drag.js)) | `#monthJumpOverlay` |
| The close ✕ | leave an information pop-up | `<button class="lb-close" type="button" aria-label="Close">✕</button>`, the panel's first child. **A dialog that asks has no ✕**: Cancel is its way out | any notice in `index.html` |
| **A dropdown** | choose one of a list | a `<select>` as the value holder + **`enhanceSelect(select, { title, placeholder, createLightbox })`** or **`initSelectSheets([{ id, title }], { createLightbox })`** ([`select-sheet.js`](../../select-sheet.js)). The select is hidden behind a `button.fieldpick` that takes the select's own classes (so `.dialog-input` carries over) and its label. The OS's popup is never shown (CLAUDE.md) | [`calendar-app.js`](../../calendar-app.js) (the name picker); [`operations-app.js`](../../operations-app.js) (`rosterType`) |
| A list without a `<select>` | the same sheet from code | **`openOptionSheet(opts)`** (`select-sheet.js`) | [`link-designer-grid.js`](../../link-designer-grid.js) (paused page; the helper is live) |
| **A date** | pick a day or a week | `<input type="date">` + **`initDatePickers([ids])`** — it hides the input behind a `button.date-trigger`, a compact pill with 📅 that keeps its own width, and titles the picker "Choose a date" — or **`openDatePicker(input, { title, week })`** from your own trigger for a title of your own ([`date-picker.js`](../../date-picker.js)) | [`operations-app.js`](../../operations-app.js) (the Huddle date); [`admin-app.js`](../../admin-app.js) ("Jump to a week") |
| A file | upload a document | `<label class="huddle-file-label" for="…">Choose file</label>` (the quiet act) over `<input type="file" class="visually-hidden-file" aria-label="…">`, and a `.huddle-filename` line the page fills with the name and marks `.visible`, inside a `.huddle-file-chosen` row beside its `.huddle-filename-hint` ("Choose again to change it", `aria-hidden`) — Satin draws the row: a 32px 📄 tile, the name 14/600, the hint under it. **What a tap opens is the phone's own file chooser: drawn by Android or iOS, never by the page, so it cannot be Satin** | [`operations.html`](../../operations.html) → `#huddleUploadCard`; [`operations-doc-uploads.js`](../../operations-doc-uploads.js) |
| A time | a shift's start or end | a text box shaped by [`clock-input.js`](../../clock-input.js) → `shapeClockBoxInPlace`, read by `readClockBox` | Admin's week editor |
| A page's buttons | the main act; a quiet second | `.btn-action.btn-primary` / `.btn-action.btn-secondary` (`shared-cards.css`); Admin's Save is `.btn-save` | [`settings.html`](../../settings.html) → `#workEmailSaveBtn` |
| **A pop-up's buttons** | its act and its way out | `.dialog-actions` > `.dialog-btn.dialog-btn-cancel` + `.dialog-btn.dialog-btn-confirm` (`.danger` when it destroys) | built by `overlay.js` → `_openDialog` |
| **A section of a card page** | one task on a page | `.card` > `.card-header.card-header-toggle` (`h2` with its emoji in `span[aria-hidden]`, `.hint`, `.card-header-actions`) + `.card-collapsible-body` > `.card-body` (`.card-explainer` first) | [`settings.html`](../../settings.html) → `#contactCard` |
| The section's ? | its tips | `.btn-card-tips` `data-card="…"`, wired by **`initTipsLightbox`** ([`tips-lightbox.js`](../../tips-lightbox.js)) | every card page |
| The section's open/close | fold it | `.collapse-chevron` in `.card-header-actions` | `#contactChevron` |
| A field and its name | one value | `<label class="field-eyebrow" for="…">` over the field. In a pop-up the field is `.dialog-input`; on a page, the page's field class | `#workEmailInput` (Settings) |
| A tick box / radio | on or off | a plain `<input type="checkbox">` — `shared-base.css` draws it. In a dialog, `.dialog-option` | `confirmWithOption` |
| A one-line choice (tabs) | two to four answers | the **compact segment** — no shared class yet: copy Pay's `#tyTabs` rules (Satin's part of `paycalc-fields.css`) | Pay `#tyTabs`, Trains `.tr-tabs--seg`, New CEA Link `#nlWeeksTabs` |
| A pill | a state or datum beside a title | `.card-year-chip` | `#contactStatusChip` |
| A folded section's status | where it stands | `.card-year-chip.ops-status-chip`, words from [`operations-status-chips.js`](../../operations-status-chips.js) | Operations |
| A note or banner | something to know | `.note-box` (+ `--gold`, `--amber`, `--error`) (`shared-cards.css`) | [`settings.html`](../../settings.html) → `#passwordNudge` |
| A message after an edit, and the toast | "Saved", a failure | **`createFeedback`** ([`admin-feedback.js`](../../admin-feedback.js)) and `#saveToast` — **Admin only today**; elsewhere a `role="status"` line under the act | Admin's Change a Shift |
| A one-time notice | tell staff once | the `/new-notice` skill's template, opened by **`openNoticeIfClear`** | [`calendar-notices.js`](../../calendar-notices.js) |
| The page head, menu, About | every page | the page's own `.sp-page-head` markup; `startSatinPage` ([`satin-dress-cards.js`](../../satin-dress-cards.js)); `initNavPanel` ([`nav-panel.js`](../../nav-panel.js)); `initAboutLightbox` ([`about-lightbox.js`](../../about-lightbox.js)) | any card page |

**Legacy and one-off implementations — present, working, but don't copy them:**

| Don't copy | Why | Use instead |
|---|---|---|
| `.month-jump-actions button` (`index-viewers.css`) | the month jump's own buttons, from before the dialog parts; Satin dresses them by id to match | `.dialog-actions` + `.dialog-btn` |
| `.panel-btn-cancel` / `.panel-btn-confirm` | older names for the dialog's buttons (the Link Designer's import) | `.dialog-btn-cancel` / `.dialog-btn-confirm` |
| `.contact-label`, `.tr-label`, `.li-paste-label`, `.pt-paste-label`, `.al-sheet-paste-label`, Pay's `.field > label` | each page's own label class; the one-label rule dresses them all alike | `label.field-eyebrow` |
| `.time-error-msg` + `.input-error` (Admin), `.val-warn` (Pay) | each page's own field error | the pattern in §0.3 A until a shared one exists |
| Pay's `.field` wrapper and the three `style="…"` spacings in `paycalc.html` | Pay's own layout | a `<div>` per field in the dialog's gap |
| A hand-written lightbox lifecycle | three deliberate exceptions only (`createLightbox`'s JSDoc) | `createLightbox()` |
| A native `<select>` popup, a `title` tooltip, `alert` / `confirm` / `prompt` | CLAUDE.md forbids each | `enhanceSelect`, words on the page, `confirmDialog` / `promptDialog` |
| The Christmas and New Year notices' look | an owner exception (§10) | the ordinary notice |

### 0.3 How do I put the pieces together?

**A — A form dialog with a primary and a secondary action.** The app's live example is Operations' password reset: one
question, one option, a destroying act. The caller only states the words and acts on the answer:

```js
// operations-accounts.js → doReset (the words are operations-reset.js → resetQuestion)
const { confirmed, option: lostDevice } = await confirmWithOption({
    title: 'Reset password?',
    message: `Reset ${name}’s password to their surname default …`,
    confirmLabel: 'Reset password',
    danger: true,                                   // red: it destroys; otherwise navy
    option: { label: 'Their phone was lost or stolen', hint: 'Sends them no notice, and forgets that phone’s notifications.' },
});
if (!confirmed) return;                             // Cancel, Escape, Back and the backdrop all land here
```

A form of **several fields** has no helper, so it is built from the same parts. The markup goes in the page's HTML beside
its other `.lb-overlay` elements (never built from a string at runtime, and never an inline script — the CSP refuses it);
the page's module wires it. [`form-dialog.spec.mjs`](../../experiments/livery/form-dialog.spec.mjs) renders exactly this dialog in Satin on the
Calendar and Admin, phone and computer, and holds it to the measures in this section — width, title, label, gaps, acts —
and to the focus rules below, with the dropdown and the date picker each opened over it:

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
- **One act is navy, and it is last** — on the right side by side, on top when a phone stacks them
  (`.dialog-actions` wraps in reverse). Cancel is the quiet tint. Red only when the act destroys. Never two navy acts.
- **No ✕ on a dialog that asks**: Cancel is the way out, and Escape, Android Back and the backdrop do what Cancel does.
- **Focus** opens on the first field (`initialFocus`; for an enhanced dropdown, its `.fieldpick` trigger) and **returns to
  whatever opened the dialog** on every close path — `createLightbox` saves it at open. A dropdown's sheet or the date
  picker opens **over** the dialog and hands focus back to its own field when it closes, the dialog still open
  (`form-dialog.spec.mjs` checks both). If your action re-draws the opener, move focus to its replacement once the close
  has landed — `await dialog.close()` resolves then (or use `createLightbox`'s `afterClose`) — as `doReset` does for the
  row's button and `calendar-month-jump.js` for the re-drawn month heading.
- **A dismissal is Cancel**: Escape, Android Back and the backdrop close it and nothing is saved. A form long enough that
  losing it would hurt is not a dialog — it is a section on a page (§6.2).
- **Its width is set**: `.dialog-lb-content` takes `--modal-wide` (380px, capped at 90% of a phone). Don't set one.
- **Validation is said where the fault is** (§6, Error). On a **field**: its edge in the error's colour
  (`box-shadow: inset 0 0 0 1.5px var(--error-red)`, as Admin's `.time-input.input-error` in `admin.css`)
  and `aria-invalid="true"`. A whole **row or box** at fault takes the error's tint as well (`--error-bg`). Under the
  field, one line in `--error-text` at `--type-small`, starting "⚠ ", tied to it by `aria-describedby`. Keep that line
  in the markup, **empty** (`:empty { display: none }` — an empty slot takes no room, §7.3), with `role="status"`, and
  write its words with **`setStatus(el, '⚠ …')`** ([`status-text.js`](../../status-text.js), which keeps the ⚠ from being
  read aloud): a region that is already there is announced when its words change; one un-hidden at that moment may not be.
  Say it when the person **leaves** the field or presses Save, never on each keystroke (Pay's tax code holds its warning
  back while the box has focus, [`paycalc-inputs.js`](../../paycalc-inputs.js) → `paintTaxCodeWarning`). On Save with an
  error: keep the dialog open, focus the first field at fault, keep Save enabled. **There is no shared error class
  yet**: style the line and the edge in the page's own stylesheet from those tokens (Admin's is `admin-grid.css` →
  `.time-error-msg`).
- **A dialog or a sheet?** A question or a short form is the centred dialog (`.dialog-lb-content`; `--modal-wide` 380px on a
  computer, 90% of a phone). A picker, or a form that fills the lower half of a phone, is a sheet (`lb-sheet`, as the month
  jump) — and on a computer every sheet becomes a centred pop-up at one of the three widths (the day sheet's 360px is the one exception, by decision).

**B — A compact operational view: the Calendar's day.** A month cell is built in JavaScript
([`calendar-renderer.js`](../../calendar-renderer.js)), its Satin face with it (`cellFace`, `drawCellFace`). The decisions are
in what each line chooses:

```js
// calendar-renderer.js — the day's kind is a CLASS, so every surface that draws a day takes the same --k / --ink
const dayCell = document.createElement('div');
dayCell.className = `calendar-day ${shiftClass}`;            // early-shift, late-shift, annual-leave, …
dayCell.setAttribute('role', 'button');
dayCell.setAttribute('aria-label', dayCellName({ weekday, day, badgeWord, timeShown, fullWords, markers, monthYear }));
dayCell.dataset.detailShift = ttShift;                        // what the day sheet reads; never re-parsed from words
if (isToday) dayCell.classList.add('today');                  // gold = now, and nothing else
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
  insets because seven columns must fit 320px and the week must read straight across (§7.2); a form beside it may not.
- **The cell's spoken name says everything the eye sees** (`dayCellName`: the weekday and date, the kind, its times, the day's markers); Satin's extra words
  are drawn, not written, so the name and the screen can never disagree (WCAG 2.5.3).
- **The colour is the shift's, never the state's**: a changed day keeps its kind's tint and gains the "Changed" tag (§6).
- **Pay's breakdown** follows the same rule for figures: `tabular-nums`, the money that is yours in `--success-text`,
  everything else navy or `--text-dark` (§6.7).

### 0.4 Definition of done for a UI change

A change is done when **all** of these hold, and not before:

1. **Run it with test data, never production.** Seed a session the way the e2e suite does (`e2e/helpers.js` →
   `seedMemberSession`, `seedCalendarMember`, `seedSession`; stubbed reads), at a fixed clock. Never sign in to the live
   site or call a live Cloud Function.
2. **Open everything you added** — the dialog, the dropdown *expanded*, the date picker, the sheet — and photograph it.
   Add each new control to [`coverage.spec.mjs`](../../experiments/livery/coverage.spec.mjs)'s `ITEMS` (a name, the words for what opens it, the
   opener) and each new page state to [`states.spec.mjs`](../../experiments/livery/states.spec.mjs); then
   An `ITEMS` entry is `[name, what opens it, opener]`, for example
   `['settings-confirm', 'Settings: Remove your work email? (its confirm)', async p => { await settings(p); … }]` — the
   file's own helpers (`calendar`, `admin`, `settings`, `pay`, `trains`, `ops`, `tap`, `show`, `dialog`) seed the test
   data and open the page. Then, from the repository root:
   ```
   # every pop-up open, phone 390×844 @2× and computer 1366×900 @1×, light theme, fixed clock, fixture roster
   PHASE=after LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
     --config=experiments/livery/playwright.config.mjs --trace off --workers=1 coverage.spec.mjs
   PHASE=after DESK=1 LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
     --config=experiments/livery/playwright.config.mjs --trace off --workers=1 coverage.spec.mjs
   # every panel at one scale, captioned with its measures → out/coverage/after-<phone|desk>-sheet.png
   node experiments/livery/coverage-sheet.mjs after phone
   node experiments/livery/coverage-sheet.mjs after desk
   # the same measures as a table, to read your row against its neighbours
   python3 -I experiments/livery/coverage-compare.py after phone
   python3 -I experiments/livery/coverage-compare.py after desk
   # the form dialog (§0.3 A) with its dropdown and date picker open → out/coverage/form-dialog/
   LIVERY_CHROMIUM=/opt/pw-browsers/chromium npx playwright test \
     --config=experiments/livery/playwright.config.mjs --trace off form-dialog.spec.mjs
   ```
3. **Compare it with its nearest existing Satin example, at the same scale** — your panel in the sheet beside its group,
   your numbers in the table beside theirs. The references (all reproduced by the commands above; the images are
   gitignored because they show colleagues' names, so regenerate rather than look for them in git):

   | You built | Compare with (`coverage.spec.mjs` item) | Must match |
   |---|---|---|
   | a form dialog | `form-dialog.spec.mjs` (fields, dropdown open, date picker open); `ops-reset-choice` | width `min(--modal-wide, 90%)`: 380 on a computer, 351 on a 390px phone · 20/18/18 padding · title 18/700 · label 13/600 4px over its field · no ✕ · acts 14/600, 44px |
   | a question | `settings-confirm`, `pay-restore-confirm` | the same, with no fields |
   | an information pop-up | `about-calendar`, `tips-admin`, `calendar-notice-std` | ✕ 14px in from the corner · title 18/700 |
   | a sheet or picker | `calendar-month-jump`, `calendar-name-sheet`, `admin-week-picker` | 20px sides · handle · rows 48px |
   | a section on a card page | the `states.spec.mjs` state of the closest page (`settings`, `pay`, `ops-all-open`) | §5 sizes, §7.3 gaps |

4. **Check the states that hide faults**: keyboard focus (Tab through — a ring on every stop, focus back on the opener when
   it closes), a validation error showing, a dropdown expanded, long words at Android's larger text (`SATIN_TEXT=1.3`), a
   320px phone, and the computer layout. There is one theme; there is nothing else to switch.
5. **Check the space, not only the fit** (owner, 20 Dec 2026: "There is a lot of white space on the trains page now. The two
   sets of polish should have caught that"). Steps 3–4 ask whether a thing FITS. A screen can fit everywhere and still be
   loose: two Trains polish passes passed every check above while "Find a train" stood on a band of its own and a third stop
   name wrapped every row to three lines, so the owner's phone showed four trains. So, on **the reference phone — 412×915,
   at 1×, Android's "Large" (1.15×) and "Larger" (1.3×) text** (`scaleText` in `e2e/helpers.js`; it is the owner's phone),
   photograph the first screen of every page you touched, before and after, and answer each of these with a number:
   - **The page head is one band**: its name, its one line, and its act beside the name wherever the width allows — never a
     band of its own for a button when the name's line has room (Trains' head: 152 → 105px at 1.3×). **An act beside
     the name never moves the name**: every page's name stands 14px under the masthead (`satin-pages.spec.js`, "every
     card page opens the same way"), so a button there is drawn 36px with a 44px reach and centred on the name's line —
     a 44px one centred there pushed Trains' name to 25px, and top-aligned it left a 22px gap under the name.
   - **The first screen shows the page's answer**: write down how many of its rows, or how much of its first card, the
     first 915px hold, and say why if a change lowers it. Where a page has a budget below, it is a test.
   - **No row spends a line on a lone word**: a row's line that wraps to put one word, or a number, alone on its last
     line is re-worded or held together (`\u00a0`), and a row that wraps to three lines at 1.15× is asked whether it
     needs to (Trains named three stops; two tell one train from another, and every stop is a tap away).
   - **Count what each band costs**: a band, a margin or a line that holds nothing a reader needs is cut, not balanced.
   - **No act stands alone on a band**: a button narrower than its row, with nothing beside it, spends a whole band on one
     word. Put it beside its neighbour — "Change station" now shares the line tags' row on the station card.
     A full-width button is a choice, not a gap.
   - **A sub-line adds; it never repeats its title**: "Birmingham Moor Street" over "Sundays · London Marylebone →
     Birmingham Moor Street" spent a second line saying the name again. It now reads "Sundays · from London
     Marylebone", and the full journey stays where a screen reader needs it.
   - **A table's labels fit their column**: a row label that wraps beside one-line figures spends a line on the label
     alone. The figures are usually short, so widen the label column or shorten the label ("Daytime, leaves
     Birmingham Moor Street at" took three lines; "Daytime, leaves at" takes one, and the note under the table names the
     station).

   **Every state you touch, not only the first screen** (owner, 20 Dec 2026, a second Trains photo: "Still looks like a
   lot of unnecessary white space?" — the station card, once a station was chosen). The first screen is where a page
   OPENS; a member spends their time in a card that is open, with a choice made and an answer showing. Photograph that
   too: each card open, each tab or direction chosen, an answer on screen, a long name in it (Birmingham Moor Street is
   the longest station name). The survey (`experiments/livery/states.spec.mjs` with `REF=1`) prints each of the faults
   above for every state it opens, so a new state belongs in its list.

   `e2e/satin-space.js` finds paper with NOTHING on it (padding, empty bands); this step is the other half — space
   spent on something that did not need it. `e2e/satin-lone.js` finds it: a lone word (`loneSurvey`), an act alone on a
   band (`loneActs`), a sub-line repeating its title (`repeatedTitles`) and a label wrapping beside one-line figures
   (`wrappedLabels`). `e2e/satin-density.spec.js` holds the budgets:

   | Page, on the reference phone | Budget (a test) |
   |---|---|
   | Trains at 1.15× and 1.3× | "Find a train" on the page name's line; the page head ≤ 110px; all six of Next out's trains on the first screen |
   | Every card page at 1.3× (Admin, Settings, Pay, Trains, New link, Operations, the Links Selector) | the page head ≤ 125px |
   | Trains' station card in use, at 1.15× and 1.3×, both directions, Birmingham Moor Street | no act alone on a band, no sub-line repeating its title, no label wrapping beside one-line figures (one argued exception, named in the test); the card from its name to the foot of its table ≤ 610px at 1.3× (669 → 602) |

   A new budget is a row here **and** a test there, in the same change. Put the before and after numbers in the PR.
6. **Run the checks**: `npm run check`; the e2e set for the pages you touched plus `e2e/satin-pages.spec.js` (its pop-up
   test reads every pop-up on the Calendar and Pay for today's marks, a ✕ out of its corner and words lighter than their
   paper — **add your page to its loop if your pop-up lives elsewhere**); `experiments/livery/a11y.spec.mjs` for a new
   surface's colours; `states.spec.mjs` with `FONTS=1` and `type-audit.py` for type.
7. **Write it down**: a new or changed shared convention goes into this guide **in the same change** (§0.5).

### 0.5 What if Satin doesn't cover it?

1. **Name the job, then find its nearest neighbour** in §0.2 — the component that does the *same job*, not the one that
   looks alike. An overtime form is a form dialog; a "choose a week" is the date picker; a status beside a title is the pill.
2. **Use it as it is** if the difference is only words or content. A new pop-up, a new section, a new field: zero new CSS.
3. **Extend the shared part** when the need will recur — a second page wants it, or it is a variant of an existing role (a
   dialog that validates; a sheet with two fields). Change the shared rule (`shared*.css`, the sheet
   that owns the role), check every page that inherits it (photograph each), and add a guard where it can fail silently.
4. **A genuinely new pattern** — a role no row of §0.1 or §0.2 covers — is a decision: build it once, photograph it beside
   today's and the nearest Satin pattern, and ask the owner before it spreads. When it is accepted, it gets a row in §0.2,
   its rules in §3–§7, and a test.
5. **Never a page-specific override** to make one screen look like the shared part: fix the shared part, or use it.

**Worked check — "Edit overtime availability".** (Overtime itself is archived; the scenario tests the map.) Using this
section alone: it is a form of several fields → §0.2 "A form of several fields" → §0.3 A's markup, in the page's HTML;
the title is `.dialog-title` (18/700, §0.1), no quiet line; each label is `label.field-eyebrow` 4px over its field,
fields 12px apart in one `<div>` each, 28px down to the acts; a day choice is a `<select>` with `enhanceSelect`, a date
`initDatePickers`; Save is the one navy act on the right, Cancel the quiet tint, no ✕, nothing red; focus opens on the
dropdown's trigger and returns to the opener, a picker opening over it hands focus back to its field; errors per §0.3 A
with `setStatus`; the reference is `form-dialog.spec.mjs`, which renders this exact dialog
(a sample titled "Example form", not a screen in the app) with both pickers open, phone and computer. Which page opens it is the feature's own decision.

---

## 1. The idea, in one sentence

**One light sheet under one navy frame; a colour always means something; a shape always says what a thing is.**

Everything else follows from those three clauses:

| Clause | What it rules out |
|---|---|
| *One light sheet under one navy frame* | cards floating on navy; a page that is a stack of separate boxes |
| *A colour always means something* | colour for decoration; two meanings for one colour; one meaning in two colours |
| *A shape always says what a thing is* | a round thing that is not a button; a pill that is not a state; a square button |

## 2. The standards every screen is held to

These came from the owner, one review at a time. Each one has caught a real fault.

1. **Cohesive and highly polished, down to the smallest detail.** Not "looks right" — every corner, circle, type size
   and height comes from the short lists below, and the checker (§10) proves it.
2. **Never taller than today without a written reason.** Satin's first day sheet was taller than the live one, and
   the owner noticed before anyone measured. Every box is now measured against today's (`SATIN_HEIGHTS`). A box may
   be taller only where the reason is written in its stylesheet — a 44px touch target, say — and the screen as a
   whole is no taller.
3. **Every control reaches 44px.** The *visible* control can be smaller (a 36px circle); its *reach* is 44
   (§7.1).
4. **Larger text never cuts anything off.** Android's font size enlarges text and leaves the screen alone. A cell
   grows; a name wraps; nothing ellipses that a person needs to read (§8).
5. **Both phones, equally.** Android and iPhone; 375px is the design width, 320px must still work, and a short
   phone (iPhone SE, 667px tall) must show the whole month.
6. **Words that teach** stay the app's (`.claude/rules/staff-copy.md`). Satin changes how things look; it changes
   words only where the old words described the old colours (§9).
7. **Change for change's sake is rejected.** The Matt month was merged and reverted the same day for exactly this
   (owner, 6 Dec 2026). Every Satin change has to be better, not only different, and the comparison sheets exist to
   show it.
8. **Never less colour than today, where the colour meant something** (owner, 9 Dec 2026: "What happened to the use
   of colour on the operations page. We don't seem to be learning from previous mistakes"). §3's rules say how colour
   may be used; they are **never a reason to leave it out**. A screen whose things have meanings — a kind of day, a
   status, a page — shows them, and the share of the screen in colour is measured against today's, state by state
   (`experiments/livery/colour-share.mjs`, §10). Satin less colourful than today is a fault to fix, not a style.
9. **Every state, every bar, every helper is Satin's.** A thing no Satin rule names keeps today's look, and nothing
   fails: the ? and the open/close went back to today's outline and caret, and the owner saw it before any check did.
   So the screen is read for the marks only today draws (`e2e/satin-residue.js`, §10), and every bar that stays on
   screen is photographed stuck (§6.10).

---

## 3. Colour

### 3.1 What each colour means

| Colour | Means | Never means |
|---|---|---|
| **A tint** (a kind's colour, lightly) | *a meaning* — a kind of day (Early, Late, AL…), or a page (Pay, Trains…) | decoration, or "selected" |
| **Solid navy** `--primary-blue` | *an action* — a button that does something; the arrows | a chosen option; a heading's background |
| **Gold** `--accent-gold` | *now / where you are* — today, the current page, "This week" | "ready to save", a chosen option, an action |
| **Paper** `--surface` | *nothing* — the ground everything sits on | — |
| **A breath of navy** (4–12% navy in white) | *chosen* — a ticked day, the row you picked, the chosen week | an action |
| **Error red** | *it failed, or it destroys* — errors, "Delete selected" | a warning |
| **Orange ink / tile** | *a warning* — think before you go on | a kind of day (except Early's own orange) |
| **Green** | *good news* — saved, done | a page (except Pay's identity) |

The single most important line in that table: **gold is now, and only now.** Today's app uses gold for "ready to
save", for the chosen week in the date picker, for the chosen member in a list and for the Admin page badge. Satin
moved every one of those to the colour that means what they are (§6).

### 3.2 The kinds of day

One `--k` (the kind's colour) and one `--ink` (its colour as text on its own tint), used by every surface that
draws a day — the month's cell, Team's chip, the day sheet's tile, Admin's base-shift chip, the type pills, Saved
Changes' chips.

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
| Rest Day (Admin's correction) | `--orange` | `--orange-text` (solid state: `--orange-deep`) |
| Rest | — | **outlined grey, no fill** (owner) |

### 3.3 The four recipes

Mix in **OKLAB**, never OKLCH: OKLCH swung the tints' hues (salmon, magenta) and Admin's gold to cyan.

| Recipe | Fill | Edge (inset 1px shadow) | Used for |
|---|---|---|---|
| **Tile** | `color-mix(in oklab, var(--k) 16%, white)` | `color-mix(in oklab, var(--k) 46%, white)` | a day, a chip, a page tile — on paper **and on navy** (the masthead, the bar, the menu, a navy act's tile) |
| **Quiet tint** | `--k` 10% | `--k` 34–46% | a pill at rest, the year's leave card, a receipt |
| **Solid** | `var(--k)` | none | a chosen meaning (an AL pill when picked) — ink white |

**There is no "on navy" recipe any more** (owner, 8 Dec 2026: "the colour fill in the top right page pills looks muddy on
each page"). A page's colour mixed 30% into navy came out murky for every page — raspberry plum, gold khaki, indigo ink —
so a page tile is the Tile recipe wherever it sits, the menu's already was. A guide's tile, which has no page colour, is
the paper's breath of navy. **The masthead carries no page tile** (owner, 10 Dec 2026, from a phone: "We have the page icon
twice here, guessing the top right ones are now superfluous"): every card page and guide opens on its head, the same tile
a hand below, so the masthead is the Calendar's on every page — the menu (or back), the app's icon and its name. Where you
are is the menu's current row, and the rail's "You are here" on a computer.

Edges are `box-shadow: inset 0 0 0 1px …`, never `border`, so an edge never changes a box's size. **The one exception is a
page's text field** (Pay's hours, Admin's times, the menu's and a picker's search): it keeps `--field-border`'s 2px edge, the
app's field wherever it is typed into on a page (§6.7); a pop-up's `.dialog-input` takes the inset edge.

**The quiet navy has one strength per job** (the colour pass, 10 Dec 2026: the census found 6% and 7% side by side for
the same job, and status pills in two recipes). `color-mix(in oklab, var(--primary-blue) N%, white)`:

| N | Job |
|---|---|
| 4% | a selected row; a neutral box that only frames |
| 5% | an information box (a page's note, the New CEA Link lead); a navy tile's fill |
| **7%** | **a quiet act or control circle** — a secondary button, the `?`, the ▾, the ✕, the bell, the guide's PDF. Was 6% on the circles |
| 8% | a disabled act; a chosen row or column (Team's own row, Compare's chosen column) |

**A status pill** is its tone at **10%** with an edge — green 38%, orange 40% — whatever page it is on (Operations'
password pills and the Link Designer's were 12–14% with no edge). **A segmented control** is `--surface-sunken` with
the `--border-light` edge, the chosen segment white with `--shadow-1` (Admin's two sat on navy). **Good news writes in
`--success-text`**, never today's lighter `--success-green` (Operations' "all done", Pay's ✓). **A guide's words are the
app's**: `--text` and `--light` are re-pointed with `--mid` (they were the guides' own `#1a1a2e` and `#6b6b6b`).

### 3.4 The colour register — one meaning per colour, on every page

(Owner, 8 Dec 2026: "write the register".) The Calendar's charm is that **every repeated thing wears the colour of
what it means**, and a colour means the same on every page: peach is an early wherever you meet it. The card pages
were near-colourless (1–2% of the screen against the Calendar's 20%), and a first prototype gave them colour by
borrowing — Birmingham trains in Late's blue, Password in gold — which taught the reader the wrong thing. This register
is the cure: **a colour is a meaning, and a meaning has one colour.**

| Family | Colours | Means — and only this | Where it is drawn |
|---|---|---|---|
| **Kinds of day** | §3.2's `--k` per kind; Rest outlined | a shift, a day, or a choice *about* that kind of day (Prefer lates is Late's blue; Work Sundays is RDW's) | the month, Team, the day and leave sheets, Admin's week rows, the leave picker, Saved Changes, the type pills, New CEA Link's weeks and its "What it means if you…" choices, the Selector's month, **the roster review's days (each wears what the roster writes)** |
| **Status** | green · orange · error red | done, more, new, **money that is yours** — needs doing, fewer, moved — failed, gone, destroys | Settings' and **Operations'** section tiles (from each section's own status), Trains' changes and answers, a guide's verdicts, receipts and errors, Pay's take-home, Holiday Pay Premium and back pay |
| **Now** | gold | today, this week, the page you are on | today's ring and disc, "This week", You are here |
| **A route** (Trains only) | Birmingham blue 243° · Oxford teal 192° · Aylesbury via High Wycombe violet 290° · via Amersham plum 326° · stopping trains slate · "Main line" navy — `--route-*`, `trains.css` (Satin's part) | the line a train runs on, or the lines that call at a station | the grid's columns (a 3px bar, a 13% head, a 6% stripe, the dots), each answer's train (a dot, its time, the answer's 8% breath) and its stops drawn as the line, the tags under a change and a station's name. **Which route** is `trainRoute` (`trains-routes.js`), from the far end and route code, never typed per train |
| **A page** | the page's own colour | that page, as a destination or as itself | the menu's tiles, a page's head, a notice's badge, **a page's bar in Operations' Usage** (it counts that page) — **never a meaning inside a page** |
| **Structure** | navy, a breath of navy, paper | an action; a chosen item; nothing | buttons, chosen rows, the ground |

**The rules**

1. **A repeated thing wears colour only when it has one of these meanings.** With none, it stays paper or a breath of
   navy. A new meaning — a train's route, a proposal's identity — gets a new family agreed with the owner, or no colour:
   it never borrows one. (8 Dec 2026: routes and proposals take no colour. **10 Dec 2026, reversed for routes on Trains
   only** — "Trains needs a highly designed, polished and cohesive rework with more colour"; asked, "Yes, route colours":
   the **route** family above. Its hues keep clear of status, gold, navy and Trains' raspberry, so a route never reads
   as good news, a cost, now or the page. Proposals still take none.)
2. **One strength for a thing that *is*:** the Tile recipe, 16% fill, 46% edge. The Quiet tint stays for a pill at rest,
   a chip and a receipt. No other strengths, and **no gradients**.
3. **A state is told by a sign, never by more tint.** A day being changed takes its NEW kind's tile with a **2px edge**
   in that kind and its box ticked; a saved change keeps its kind's tile and the navy **Saved** tag; something **outside
   what the page shows** — your days before a proposal starts — is its kind's **dashed edge, no fill** (§6: dashed is
   "not part of this"). The one dashed edge that is not: Pay's **gold dashed edge** on a figure from your calendar that
   is yours to keep and not yet kept (§6 "Yours, not yet kept"; owner's call 1, 19 Dec 2026) — gold and filled, so it
   never reads as a grey "cannot be chosen".
4. **Solid colour is for a chosen meaning and for actions**, and white words go only on a solid colour that holds 4.5:1
   for them — never on Early's orange or on gold; those take their ink.
5. **A page's colour stays at the door.** Inside a page, its colour is its head's tile and nothing else, so a page's
   own content can wear its meanings without competing with the page.
6. **Colour is never the only sign.** Every coloured thing also says what it is, in its words or its emoji.
7. **A section is a tile only where it shows a status** (owner, 9 Dec 2026: "Do your suggestions"). Settings,
   Operations and Pay are the card pages whose sections say where they stand, so their sections lead with a 28px tile
   in that status — a section on such a page with no status of its own takes the breath of navy, so the column reads as
   one; every other card page's section leads with a bare emoji, which a tile would colour with nothing to say. A section
   that gains a status gains the tile; none gains one for looks. Pay joined on 11 Dec 2026 (owner: "some of the pay cards
   such as year to date have not been redesigned in satin"): Year to Date's chip says whether the figures sharpen this
   payslip, so its tile is the warning's orange ("not in use") or the good-news green ("in use"), and Pay was the last
   card page whose sections led with a bare emoji. `e2e/satin-pages.spec.js` → "every Pay section leads with its tile".
8. **Where a thing has a meaning, it shows it** (owner, 9 Dec 2026). Rules 1–7 say what colour may not do. Read alone
   they made the safe answer "no colour", and Operations' first Satin was greyer than today's (0.7% of the screen to
   today's 1.0%; its roster review 2.5% to 4.6%). So, before a screen is done: every repeated thing with a meaning in
   this register wears it, and the screen's colour share is at least today's (§2 standard 8).

**Where this guide misled, and what changed** (owner, 9 Dec 2026: "Is the design guide misdirecting you?"). Yes, in
three places. Its colour rules were all restrictions — "a colour always means something", "never decoration", "a
page's colour stays at the door" — with no rule that a meaning must be SHOWN, so each design pass removed colour and
none put it back; the Admin rows' lesson (1.5% → 15.9%, the charm prototype) was recorded as a build, not as a rule.
Its 28px ring was written down as "the outline today's ? is", so the guide itself specified a legacy mark. And its
checks measured values and space, never colour or a stuck bar. Rule 8, standards 8 and 9, the helper key (§4.2), the
stuck bar (§6.10) and the two new checks (§10) are the corrections.

**Built (v28.49):** Admin's week rows wear their day at rest; its leave and absence pickers carry each day's kind
(`dayKindOn`, christmas-leave.js — what the Calendar draws, a record on the day included); Saved Changes wear their
kind (`data-type`); Settings' tiles read their card's status chip; New CEA Link's choices wear the kind they are about;
Trains' changes lead with a status tile (`chipWordsHtml`); the Links Selector's days before the link carry your roster,
dashed (`mine`). Held by `e2e/satin-pages.spec.js` → "the colour register", each piece mutation-checked.

---

## 4. Shape

### 4.1 What each shape says

| Shape | Says | Examples |
|---|---|---|
| **Circle** | *a control* — press it | menu, arrows, ✕, ?, open/close, edit, delete, the bell |
| **Pill** | *a state* — this is how things are | "This week" date pill, "Changed", "Saved", "2027: 30 left", type pills, "All staff" |
| **Rounded square** | *a thing* — a day, a page, a card | the month's cells, page tiles, the year card, a saved change |

**Consequence that bit twice:** a pill given a 44px minimum width becomes a circle when its word is short ("AL") —
and then it reads as a control. Type pills are at least **52px** wide.

**A day's corner says one thing** (owner, 8 Dec 2026). The date stands alone at the top left. The top right holds what
the day IS or PAYS when it is something you would otherwise miss — ⭐ a bank holiday, 🐣 Easter, 💷 payday, ✂️ the
cut-off — and otherwise the shift's emoji, which the day's word already says. Christmas Day's mark is the tree at its
foot, its bank holiday included, and is never repeated in the corner. The day sheet lists every marker.

### 4.2 The sizes — the only ones there are

**Corners**

| Corner | For |
|---|---|
| **7px** | a chip in a list (Team's cells, a base shift, Saved Changes' kind, "Who's on with me" shifts) |
| **10px** | a tile (a month cell, a day row, a page tile, a saved change, a list row, a segment); a segmented track's corner is a button's 12 — Pay's tax years, New CEA Link's proposals, Team's grades (Team's were pills until 9 Dec 2026: a pill says a state, and these are a choice) |
| **12px** | a button or a field (`--radius-button` / `--radius-field`) |
| **14px** | a card (the year card, the bulk card, the day sheet's shift tile) |
| **24px** | a sheet (`--radius-panel`) — every sheet, the page's sheet, the bars |
| 6px · 4px | the app's own tick box · the key's tiny swatch (inherited, left alone) |

**Circles**

| Size | For |
|---|---|
| **36px** | every control circle that ACTS — the arrows, a sheet's ✕, the bell, edit and delete, the pin to today — filled |
| **28px** | a section's ? and open/close — **the helper key**: a breath of navy (7%, the quiet act's), no edge, its ? navy 700, its open/close a **drawn chevron** (two 2px strokes, turned with the section). Smaller than the 36px circles that act, which outweighed a 14px title (owner, 9 Dec 2026); filled, because the 1.5px ring it replaced was today's outlined ? and read as legacy (owner, 9 Dec 2026). The Links Selector's ? and Team's are the same key. Reach 44 (§7.1) |
| **40px** | the masthead's menu, the one control on the navy frame |
| 26px | the member's initials in the menu (an avatar, not a control) |

**Tiles** — a square on the 10px corner holding one emoji, **the emoji half the tile** (measured on every page by
`audit.spec.mjs`, 8 Dec 2026)

| Size | For |
|---|---|
| **48px** | the door's head (sign in) — the whole screen is about that page |
| **40px** | a card page's head on its sheet (§6.2), a guide's head (since 9 Dec 2026, the card pages' exactly); a pop-up's head (§6.1) — a notice, the leave sheet, a page tile in a pop-up |
| **36px** | a menu row's tile; a navy action's tile (the leave sheet's Record leave, Leave dates) |
| **34px** | the app's icon on the navy masthead |
| **32px** | a row's icon in a list — the menu's Latest rows, Tips' lessons, About's links, a pack file, the onward rows that join the Links Selector and New CEA Link |
| **28px** | a section's tile, on a page whose sections show a status — Settings, Operations, Pay (§3.4 rule 7) |

**Today's date** is a navy disc behind the gold figure, sized to the figure it holds: 11px in a month's cell, 13px in
Admin's day row. A marker, not a control — so not a circle size above.

**Nine stray corners and four stray circle sizes were found by measuring, not by looking.** If a value is not in
these tables, it is a bug.

---

## 5. Type

Inter, the app's only typeface. **Three weights: 400, 600, 700.** Figures that line up are `tabular-nums`.

**Every size drawn is one of the sizes below — 11, 12, 13, 14, 15, 16, 18, 20 and 24, and 24–30 only for a figure that
is the point — and a role is drawn at ITS size on every page** (owner, 20 Dec 2026: "deviating from consistent font
sizes"). Write a size through its `--type-*` token where one exists. A new size, or a role at a new size, is a row in this
table first and a reason beside it; `e2e/satin-pages.spec.js` → "the type audit" reads what every card page draws and
fails a size between the rows (a 17, a 19, a 22).

| Size | Role |
|---|---|
| **20px** / 700 | the Calendar's and the Links Selector's heading — the month ("February 2027"); the door's "Sign in" |
| **18px** / 700 | **a card page's name** ("Settings", "Pay Calculator", "Admin"); a sheet's title, the masthead name; a heading between arrows on a card page (the payslip, Admin's week) |
| **15px** | names in rows you go down or tap through (a day's name, the menu's rows, the breakdown's lines), buttons |
| **14px** / 700 | a long name on a row — a saved change's date ("26 December 2026"): at 15 a list of them read a size above the week's rows (owner, 10 Dec 2026: "Large font on this") |
| **14px** / 700 | **a section's title on a card page**, navy — today's card-title size (owner, 9 Dec 2026: "the page header and section headers still look huge compared to what they replaced"; 20/16 then 18/14, mocked beside today's). Bold and navy is what makes it a title over prose's 14/400 |
| **14px** / 600 | a field group's name (Pay's rates, "Rostered Saturday"); the facts under a heading (Pay's hours worked) |
| **14px** / 400 | prose — a sheet's or a pop-up's body text, a banner's message (the app's `--type-body`) |
| **13px** / 400 | a section's opening line on a card page (`.card-explainer`) — today's size for it (settings.css); field notes under a field 12px |
| **13px** / 700 | **a heading inside a section** — a box's title (Pay's "From your calendar", Admin's "Apply to multiple days"), a subhead (New CEA Link's proposals, its weeks' captions, "What everyone gains"). Never as big as the section's title above it |
| 16px / 700 | the menu's own name, beside its tile and the ✕ — measured: at 18 "Marylebone Roster" takes two lines in the 288px menu (8 Dec 2026) |
| 16px / 700 | the masthead name on a phone under 360px wide (Admin, Settings, the Selector, New CEA Link; a guide from 340px) — at 18 it did not fit beside the page tile the masthead carried until 10 Dec 2026; the menu stays the 40px circle and the masthead 56px |
| **13px** / 600 | the quiet line under a heading ("G. Miller · CEA Week 15"), labels — **a field's name is one label on every card page**, 13px / 600 in the mid grey (it was 12 and 13px in three greys; Operations' paste box 12/400) |
| **12px** | hints and notes (the app's card-hint size) |
| **12px** / 700 | **a pill** — 18px tall, 7px either side, whatever it says (a section's datum, a state, "P40", "✓ Checked · Nov 2026"); its neutral is `--surface-sunken`. One pill on every page (the aesthetic audit, 9 Dec 2026: they were 15, 18, 21 and 24px tall, 11 and 12px, 600 and 700, in two greys) |
| **11px** / 700 | a chip on a row (the 7px corner: a rate, "Scheduled", a guide's tag), column heads |
| 24–30px / 700 | a figure that is the point (the day sheet's times, the year's leave) |

Titles carry `letter-spacing: -0.02em` (a section's 14px title, -0.01em). Sentence case everywhere; **shift badge codes
keep their capitals** (owner).

**One reading rhythm: words that run to a second line run at 1.4** — a section's opening line, a hint, a note, a pop-up's
body, a list, the page head's line. Headings, buttons, badges and pills keep their own. Operations' descriptions ran at
1.3 and the other pages' explanations at 1.45–1.6, so one page read tight and the rest loose (owner, 10 Dec 2026:
"Operations still seems more compact than anything else in satin" — and, asked which way, "meet in the middle"). Rows
were already one rhythm (12px above a section's title, 9 below) and stay so. `e2e/satin-pages.spec.js` → "one reading
rhythm" measures every card page's wrapped words.

**Nothing under 11px, and three weights only** (the type audit, 10 Dec 2026: Operations' usage notes and Trains' grid
captions were today's 10px; a bold word inside a bold line was drawn `bolder`, 900). **A control is one size on every
page** — the main and plain buttons 15px/600, a section's opening line 13px, a choice row 14px — where Pay had its own.
`e2e/satin-type.js` reads every visible word on a screen; `experiments/livery/type-audit.py` reads every state of every
page against this table (run the states walk with `FONTS=1`); `e2e/satin-pages.spec.js` → "the type audit" holds the
card pages to the floor, the weights and the gap below. The floor holds on a PHONE too, where the dense tools used
today's `--type-micro` (10px): the Link Designer lifts its micro step to 11px (one token, so every mark rises together)
and Pay's "Show days" list reads at a list's 12px (11 Dec 2026; "nothing under 11px on a phone").

**Nothing inside a section is bigger than the section's title.** Five headings broke this when sections came down to
14px (9 Dec 2026); `e2e/satin-pages.spec.js` → "every card page opens the same way" now holds each page's.

**A page's quiet line wraps plainly, never `balance`, its last two words held together.** `balance` evens two lines by
breaking the first early, so Trains' line filled 58% of the width and left a white band on the right (owner, 9 Dec 2026).
`pretty` was next, but Safari's moves more than one word down (CI's iPhone run: Pay's line filled 73%); plain wrapping
fills each line in every engine, and a no-break space between the last two words keeps a last word from standing
alone (a `&nbsp;` in the page's markup). Titles may still balance: they are one or two words.

---

## 6. States — how each one looks, everywhere

| State | Look | Not |
|---|---|---|
| **Today / now** | the **gold ring**; its date number in the **navy pill with gold digits** | a gold fill |
| **Where you are** (current page) | the page tile's **gold ring**; "You are here" in the menu | a solid pill |
| **Chosen** (one of several) | **raised paper in a sunken track** (tabs, the year chips, quick ticks) — or **a breath of navy + a navy ✓** in a list | gold; the page's colour |
| **Ticked, nothing chosen yet** | a breath of navy on the row | gold |
| **Becoming something** (a day being changed, a range being chosen) | **the Tile of what it will become, with a 2px edge** — leave's teal, absence's grey — and its box ticked (§3.4 rule 3: a sign, not more tint) | gold "ready to save" (a gold dashed edge is Pay's "yours, not yet kept", below — a figure, not a day being changed) |
| **Yours, not yet kept** (Pay only: a figure from your calendar, counted in the estimate, not saved) | the figure's **gold tint with a dashed gold edge**, and the save line counts it (owner's call 1, 19 Dec 2026). It differs from "cannot be chosen" on purpose: that dash is **grey on no fill** — not part of this — and this one is **gold on gold**: yours, waiting only to be kept | a grey dash; a warning colour (nothing is wrong) |
| **Changed** (saved, differs from roster) | its kind's Tile and the navy **"Changed"** / "Saved" tag; the old value struck through | a box of its own colour |
| **Cannot be chosen** | **dashed outline, struck word, no fill** — grey, never gold (gold dashed is "yours, not yet kept") | faded (a fade fails contrast) |
| **Error** | the error's **tint + edge** on the thing at fault, its words in error ink with ⚠ | a red box inside a box |
| **Warning** | ⚠ and the orange ink in a quiet line; in a question sheet, an **orange warning tile** | a yellow banner |
| **Good news** | a **green quiet-tint tile** with success ink | — |
| **Destroys** | error red **fill** for the act; a two-tap **"Delete?" pill** in the error tint | navy |
| **Saved (toast)** | a navy pill at the foot | — |

**The focus ring follows the surface it is drawn on** (8 Dec 2026, the accessibility audit): navy
(`--focus-outline`) on paper and on every white pop-up and the menu; the light ring (`--focus-outline-light`)
inside a button on the navy bars; gold only where Satin keeps a navy surface. Satin repainted three surfaces and
kept the old ring on each — navy on the Calendar's navy bar, gold on the white menu and pop-ups, white on a guide's
light PDF button — so **a surface Satin recolours takes its rings with it, in the same change**. Each ring reaches
3:1 against what is behind it: `e2e/satin-pages.spec.js` → "every focus ring stands out from its surface".

**Chosen is shown by shape, weight and lift, not by colour alone** (owner, 8 Dec 2026: no navy edge). The chosen item
in a track is white paper raised on a sunken grey track, its words bolder, with a soft shadow — the fill alone is
about 1.1:1, under the 3:1 WCAG 1.4.11 asks of a state's colour, and the owner chose this look over adding an edge.
Every chosen item also says so to a screen reader (`aria-pressed`, `aria-selected` or `aria-current`), and that
part is not optional. `a11y.spec.mjs` reports these as "says … fill 1.1:1 · weight, lift": that is this decision.

**No box inside a tinted thing.** A note, a warning or a question inside a day row (already tinted with what it is
becoming) is a quiet line under a hairline, never a third coloured layer.

### 6.0 The messages an edit gives — the states above, applied

Every box Admin shows while you change something, in the words of the table above (`adminstates.spec.mjs` photographs
each beside today's; the rules open `admin.css` since Admin's move to Satin only, their reasoning in git history: `design/satin/admin/screen.css` → "THE EDITING MESSAGES").

| Message | Today | Satin |
|---|---|---|
| A saved day **being changed** | grey row, navy "Updating" tag | the tint of what it becomes; the navy tag |
| A saved day **being removed** (its pill un-pressed) | grey row, orange "⚠ Removing" tag | **paper, edged in the error's colour**: it destroys a record; the tag stays |
| A time the save refuses | red box round the row | the error's tint + edge on the row, ⚠ in error ink under its hairline |
| A save that **failed** | red banner under Save | the error's quiet-tint tile, under Save |
| A save that **worked** | green banner, a receipt to open | the green tile; the receipt opens inside it |
| An Other day **paid as RDW** | amber block | ⚠ and the warning ink, a quiet line in the row |
| A range's **preview** ("2 days of Annual Leave…") | teal / grey box | leave's (absence's) quiet-tint tile, its words in that kind's ink |
| The year **running low** / **over the allowance** | amber / red figure; a red strip "3 over allowance" | the figure in the warning / error ink; the note the **error pill**; the folded section's datum the same pill colours |
| A change **deleted** from the list | green line hard against the card's edges | the green tile, 16px in from the card's edges like every receipt |

**Nothing new was invented for these** — every one is a row of the table above. A message that needs a look this
table does not have is the signal to stop and ask, not to add a colour.

**The year's leave** (Record Annual Leave) is the leave panel's card: four EQUAL figures in the panel's order —
Taken · Booked · Remaining · Allowance — Remaining in leave's ink, at 22px, each word on one line (the columns sized to
their words), hairline dividers short of the edges. 63px, today's height. A headline Remaining with a bar beneath was
tried and dropped (owner, 7 Dec 2026: "lacks clarity") — the same verdict as the leave panel's "hero" figure on 5 Dec.

### 6.1 Every pop-up is one recipe

Today the app's pop-ups are four families — navy glass (the day sheet), solid navy (About, notices, App Notices),
white dialogs (Tips, questions) and white sheets (the pickers) — with four title sizes. In Satin they are **one
recipe, in one file, `shared-cards.css` (Satin's block), loaded by every Satin page**: a pop-up cannot drift from its
siblings because it has no rules of its own.

| Part | The rule |
|---|---|
| **Ground** | the page under it dimmed to 45% navy; no blur |
| **Shell** | paper (`--surface`), 24px corners (a phone's sheet: top only), the sheet shadow |
| **Head** | the title 18px/700, left, starting at the panel's side (no step in); **one** quiet line under it (13px/600); the ✕ the quiet 36px circle **14px in from the panel's corner** — whatever the panel lays its rows out in: a grid panel's ✕ measured from its grid area and stood 32–34px in (the coverage review, 10 Dec 2026; `satin-pages.spec.js` measures every pop-up's) |
| **A page's pop-up** | the page's **tile** (40px, the page's colour) leads the head — a notice: tile + "Trains · Posted 16 November 2026", then the title full width beneath; About: the app's tile and name, then **the page you are on as the menu draws it** (its tile, the gold ring, "You are here") |
| **Body** | prose 14px dark, bold in navy; a section is a quiet 12px label with a hairline above it; a list of things is rows whose icon sits in a **32px tile** (the menu's Latest rows, Tips' lessons, About's links) |
| **A list to choose from** | 48px rows; the group label carries a **count pill** ("CEA 25"); the one you have is a breath of navy and a navy ✓ |
| **A month to choose from** | headed like the month: the title between the 36px navy circles; today the navy date pill; the chosen week a navy band |
| **Acts** | 44px, 12px corners, **14px / 600** — a pop-up's act is a size under a page's 15 (the day sheet's and the leave sheet's were 15, every dialog's and notice's 14): navy for the act, a quiet navy tint for "Cancel"/"Not now", red for a destroying act; full width, stacked, in a notice |
| **Sides** | a sheet 20px either side, its handle spanning the same (`--sheet-pad-x`) — the month jump's were 16 and the day sheet's 24; a centred pop-up 18. On a computer every pop-up takes one of the three widths (`--modal-standard`/`--modal-wide`; the day sheet's 360 by decision): the month jump had shrunk to its pickers, 260 |
| **"More below"** | the fade reaches the panel's edge (with an 18px foot it must be moved down by 18px) |

**The rest of the pop-ups, the same recipe** (`viewers.spec.mjs` photographs each beside today's):

| Pop-up | Today | Satin |
|---|---|---|
| **Sign in, and its family** — the form, the Calendar's "sign in again", "Set your own password", a page's "not for your login" | four centred cards floating on navy, each repeating the app's 72px icon and name; on a page the header hidden; a field not yet usable a grey box | **a page, not a box**: the masthead stays (the menu not offered until signed in, and leaving no gap), and ONE sheet from under it, 3px from the edges with the 24px corner. **The door's head** is what everything ABOUT a page wears: the page's tile in its colour (📅 gold, 📝 Admin), "Sign in" at 20px, the page's name as the quiet line (🔒 for setting a password, a step, not a page). Then the page's own words as prose, the app's fields (one not yet usable is "cannot be chosen": dashed, no fill), the navy act full width; under a hairline across the sheet, "Can't get in?" as a second section with its quiet act; the way back a navy word, full width. Nothing repeats the masthead. "Show" a 7px chip; a refusal the error's tile with ⚠ |
| **The Daily Huddle** | a full-screen navy bar over a white page, navy table heading | a SHEET from the foot over the dimmed page, as every Satin pop-up on a phone — 24px corners on top, a little of the page left showing; a line and a button is a short sheet. Its head: the document's tile, "Daily Huddle", the day it is for as the quiet line, the ✕ circle, a hairline; section titles navy with a hairline above; the table a rounded thing with a sunken heading row; read at today's 15px, and today's table mechanics (it scrolls inside itself, never squeezes, the job column stays put) kept exactly |
| **The Huddle's other states** | centred line + a button | left, as every pop-up: a line, then the navy act full width; couldn't be read, the error's tile and "Try again" |
| **The Circular, the Newsletter** | centred white dialog, the title centred | a notice's head: tile, name, the issue's date; the one navy act full width; none yet, a quiet line |
| **A photo, whole** | white words on a dark ground | on paper: the photo inset 10px with a 14px corner (24 − 10), its credit the quiet line, the ✕ a paper disc over the photo's corner (it must read on any picture) |

**Controls that say what they do** (owner, 10 Dec 2026: "I'm worried that Satin has a worse ux when actually using
it"). Measured in the hand on a 375px phone against today's design: every Satin control reached 44px, and the page bar's
56px tiles in the thumb's reach beat today's 40px pills at the top — but two things read worse. **The colleague picker**
(Calendar, Admin) was navy words and a chevron, where today's is a box; it is now the quiet pill — `--surface-sunken`, a
`--border-mid` hairline, navy words, its chevron inside, still 28px with a 44px reach. **Pay's Earlier and Later** were
bare ‹ › circles; full-width navy pills in words read as today's design ("look very dated design"), so they are the
circles beside the payslip again (each had its word beneath it until the payslip block's redesign, 10 Dec 2026, drew them
bare, as Admin's week and the Calendar's month are). The month and the week stay
words and a chevron: they title the sheet, and the arrows either side are a convention everyone reads.

**Scanned at a glance** (owner, 10 Dec 2026: "What can we do to make it easier to scan at a glance", then "Only do A
and B"). Every page gave every line the same weight — a head, then each section's icon, title, a grey sentence, ? and
▾ — so the eye had nowhere to land. Two rules came of it. **No sentence that says what the head has just said**: Admin's
Change a Shift lost "Record what actually happened on a day…" under a head that says "Record annual leave, absences
and shift changes"; Operations' head is "The admin's tools." where it listed the sections named straight under it.
**A folded section says where it stands**: on Operations a folded row keeps its description (dropping it, for an hour,
read as a page that had lost them — owner: "Bring them all back and keep the chips") and shows where it stands — the latest Huddle, Circular and Newsletter by date (the Huddle
green when it is for today), Staff Login Accounts "All set up" or what is outstanding, the reset requests and errors
their counts. A state is shown only when the page KNOWS it: the dates are this load's read of the server or this page's
own upload (`operations-status-chips.js`), never the device's older copy, and a section with nothing to read — the
Weekly Roster, the Annual Leave sheet — shows none.

**What you chose is raised paper, in every list and calendar** (the picker pass, owner, 10 Dec 2026: "Plain names, and
include the date picker"). A picker's chosen row is a white card with a navy edge at 3:1, its name bold and its navy ✓; a date
picker's chosen week a white band with a navy edge across its row, a chosen day ringed in a 2px navy line — a line, never a
navy fill, which is a button that acts; today inside the chosen week keeps its gold ring. All of them
were breaths of navy that read as grey on a phone — Satin's rest-day colour — so what you had picked looked like the
least of the list. Today in a date picker stays the Calendar's own: the navy disc with gold digits. Rows sit under inset
hairlines; the search is the app's field with a magnifier. The names stay plain: coloured initials were tried and refused
— a colour from the letters of a name means nothing, and the initials repeated the name beside them.

**The date picker's quick choices** (same pass): "This week" and "Next week" on a week jump, "Today" and "Yesterday" on a
date field, the one that is now with its gold dot — Satin only (`date-picker.js → _renderQuick`). A field whose own rule
picks its date opts out with `data-dp-quick="none"`: the roster's week ending, whose default follows the Thursday release.

**All set is one slim line** (owner, 10 Dec 2026: "This 'you're all set' box appears a lot throughout the app and is quite
thickly padded"). Settings' "You're all set" and Operations' "Nothing needs your attention" wore the to-do box's 12px
above and below one line. With nothing to list, the all-clear is a band: 7px above and below, 13px words, a 10px corner —
32px in all. The to-do box keeps its room, because it holds rows to tap.

**Pay's rates are tiles; its results sit on the sheet** (owner, 10 Dec 2026: Pay "has big blocks of white. It doesn't
feel cohesive with admin or calendar"). Each rate row is the Tile recipe in its rate's hue (8% fill, 34% edge) — the hue
its chip already wears, as Admin's days and the Calendar's shifts wear theirs; a row with no rate keeps the neutral edge.
Its description runs the tile's full width under the boxes, not a narrow column beside them. The hours boxes stay the
app's sunken field (a white box was tried and refused by the cohesion test: Admin's times are the field on a tint too).
The take-home has no paper card round it: the green answer tile is the edge, and under 1024px the results take the
cards' own 16px gutter, which `.pc-side` (`display: contents` there) never gave them.

**Today's pill is a date's width** (owner, 10 Dec 2026: "Is the AL emoji blending into the 10?"). 3px a side, its ink
where any date's is: at 5px a two-digit today ran into the corner's emoji on a 360px phone.

**A one-line choice is the compact segment** (owner, 10 Dec 2026: "Do the year buttons need to be this padded?"). Team's
grade switch is the recipe: a 32px segment in its sunken track, a 44px reach by an invisible pseudo-element, growing
only if larger text wraps it. Pay's tax years (50px of track), Trains' days (52) and New CEA Link's proposals (58) now
wear it. An icon-over-word choice (Trains' views, the Selector's bar) keeps its height: it holds two lines by design — except the
floating bar on a short screen (§8, "A short screen slims the floating bar").

**Sign-in's two choices — approved by the owner (6 Dec 2026),** and refined the same day: the family's head leads
with the page's tile (📅, 📝) — the 🔑 it replaced said "sign in" twice — and 🔒 for setting a password. And a page's masthead shows
while signed out, its menu button kept in place but not offered until sign-in — today a page hides its header until
then (admin.css, `body:not(.auth-ready) .app-header`), so the release that ships Satin's sign-in changes that.

**The Calendar's front door says what signing in gives you — approved by the owner (10 Dec 2026, "Add it", after a
prototype beside today's):** "Your shifts, rest days and leave for any month, and who you’re on with each day." — one
quiet sentence under the door's head (`.sp-door-lead`, satin-common.js → `dressDoorHeads`), on the front door only.
Still awaiting the owner: Admin's footnote, "On a shared screen, sign out from the menu when you finish."

**The date line a build must supply — approved by the owner (6 Dec 2026).** The Huddle's, the Circular's and the
Newsletter's quiet line is the issue's date, from the record the viewer already holds; today's viewers do not show it,
so the release that ships Satin's viewers adds it (the Huddle as "Wednesday 10 February 2027", the others as
"8 February 2027").

**Exempt, by reason:** a photograph's credit links are inline text links (WCAG's inline exception, as today); the
⤢ on a photograph is the rows' 32px icon tile, not a circle — the whole photo is the control.

---

### 6.2 A card page is Admin's recipe

Settings was the second card page in Satin, and it is not given a recipe of its own: every card page takes the shared
recipe at the end of `shared-cards.css`, so the masthead, the one sheet, the sections divided by hairlines, the
folded headers (14px title, the quiet line, the datum as a pill on it, the ? and the open/close as quiet circles), the
fields and the acts are the same rules, not copies. What a page adds is only what it alone has — for Settings: its ⚙️ tile in its head; the answer at the top
as a tile in its meaning's tint (orange to finish, green all set) with each thing to finish a 44px row and its ›; the
three groups as quiet labels on the sheet; its chips in Satin's colours; the install steps numbered in 7px chips.

**A card page opens on its name** (owner, 9 Dec 2026: "There is no actual title saying pay calculator"). Satin's
masthead carries no page name, so the sheet opens on the door's head (§6.1): the page's tile at 40px, the name at
18px, one quiet line — the first clause of the page's own sign-in words (in each page's markup since its move to Satin only), a hairline under
it. Settings, Trains, New CEA Link, Pay — and Admin (owner, 9 Dec 2026, "Do your suggestions": it had kept its name in the
masthead, approved 6 Dec, and was the one card page that did not open on it; its line is its own "What it does"). It
waits while the sign-in door is open or the page turns somebody away, whose own head names the page.

**Every card page opens the same way** (owner, 9 Dec 2026: "We need Satin to be coherent and consistent across pages").
The head's tile **40px**, its name **18px**, its line wrapping full, its last two words together (§5); every section's title **14px / 700**; every
heading inside a section **13px**; the ? and open/close **28px helper keys**. One rule in `shared-cards.css` serves all five pages,
and one test measures all five together, so no page can drift from the others.

**The name in one place** (owner, 9 Dec 2026: "The other headings sit in different positions compared to the
masthead?"). They stood 14–26px under the masthead, because each page's sheet kept its own top padding (0, 4, 6, 12)
and the head centred its words against the tile. The head is the sheet's first thing with nothing above it, the tile
and the name share a top, so every page's name — the Links Selector's too — stands **14px** under the masthead.

**A section as tall as today's** (owner, the same day: "excluding the page header the height of the cards should be
similar to the legacy design"). Measured section by section, Satin's stood 86–105px folded against today's 70–91, and
Settings' open sections 26–47px taller. Three causes, three fixes: the header's rhythm (padding 12 / 9, 5px under the
title row, the hint's line 1.3 — the helper keys and the status tiles overhang the title row rather than set its height); the
**datum beside its title**, as today's has it, wherever every title on the page still fits on one line
(`chipsBesideTitles`) — at the head of the hint's line it pushed a one-line hint onto two; and Settings' opening lines
and field notes at today's sizes (§5). Every section was within 5% and 10px of today's when measured (9 Dec 2026).

**Settings' insides** (owner, 11 Dec 2026, approving the prototypes). **Notifications names each
kind as a chip** — 📋 Huddle, 📰 Circular, 💷 Pay day and the rest, 28px pills drawn from the kind's `data-kind` and
`data-e`, so the words `notif-card.js` writes stay as they are for a screen reader — where today runs one long sentence.
**Password holds its fields in one tile**: the three boxes, their notes and Show passwords on a sunken tile, the Save and
Cancel outside it, as every form's acts are. The work email's address and its `@chilternrailways.co.uk` are **one
field** from 381px up (one edge, one fill), and the line that explains it is a note tile. On a phone the chips make
Notifications 80px taller than today's (measured, by decision); the password tile fits today's height.

**The second pass** (owner, 11 Dec 2026: "highly designed highly polished cohesive"), each from a screenshot: a password's
help line stands **6px under its own field and 16px over the next one's name** (it stood 20 and 12, so it read as the
next field's); the email's `@chilternrailways.co.uk` is set in the address's own size and weight, not as a bold label; on
a computer the **things to finish are pills to tap** — paper ringed in the summary's orange, 36px, each with its › — after
their count, where they ran together as one line of words split by hairlines; the warning and the password tile stand
10px apart.

### 6.3 The guides: the same values, through their own names

The guides load no app stylesheet, so Satin reaches them at the end of `guide-shell.css`, the guides' own since v29.24 (body.satinguide, screen only —
their paper is recoloured, never re-spaced, §6.12): their palette names (`--amber-bg`, `--green-bg`, `--info-bg` …) re-pointed to Satin's meanings and
mixes, so all five change together; the pinned bar the app's masthead (back a quiet circle, the app's tile and name — no
guide tile, its head carries it), the sheet opening on the guide's head (a card page's: 40px tile, 18px title 14px under the masthead; the question it answers, PDF a quiet
circle) with the page under it one sheet whose 24px corners are drawn under the pinned header; the section chips
grey, the one you are at a breath of navy (gold is only "now"); section titles 18px under a hairline; cards paper at
14px; boxes and callouts quiet-tint tiles at 10px. **A card that carried its kind as a coloured left bar takes a tint
of that kind** (the Railcard's green, orange, red and navy; the Rangers' green and orange) — tint = meaning, said
once. The glossary is the shared Tips panel and was already Satin (§6.1).

### 6.4 The Links Selector is the Calendar's sister

It draws a proposal in the Calendar's own cells, so it takes the Satin Calendar whole — the sheet, the month heading
with its arrow circles, the cells, the key, the bar along the foot — with the sub-pages' masthead, Team Week View's tiles for its tables and the shared pop-ups (`links-selector.css`, its own since the move to Satin only, v29.19;
`selectorsatin.spec.mjs`, 14 states). **It opens on its name** like a card page (§6.2 — owner, 9 Dec 2026: "Selector
doesn't even have a heading"): today's names it in the masthead's badge, Satin's masthead carries only the tile, so the
sheet leads with the head — 🗓️, "Links Selector", "The new CEA link, month by month, as the Calendar shows your
roster." What only it has: the note is a **breath of navy** (what the page is, never a
warning), its first words its title, the ? a circle in its corner, the way to New CEA Link a row with that page's
tile and ›; **the choice is two rows, a label and its answer** (the proposal; the week you start on) — side by side,
"Week 1 · cover week" was cut at 375px; the bar is **Start, a hairline, then the four views**, the one you are on the
raised rung (Start is an act and the views a choice; neither is gold); a day before the link is a **dashed outline
on paper**; a month's totals are **figure tiles** in their kinds' tints; in a table the chosen proposal's column is a
breath of navy and your own roster's is ringed in gold (where you are today); a link that named nothing here is the
orange tile.


**Compare all and With my roster at larger text** (the Links Selector pass, 8 Dec 2026). A proposal's name wraps in
its column head; a time too wide for its column stands start over end, as a day in the month does — never broken at
its dash. Whether it stacks is a container query in em, so at the normal size on a 375px phone every time keeps its
one line. "Your roster today" keeps its gold ring: gold is now, and your roster today is the now beside the proposals.

**On a computer the bar is a row in the page** (owner, 10 Dec 2026: "Do it", approving the prototype). From 1024px the
same five controls move out of the floating bar into the sheet, straight under the proposal and week pickers and above
the grid (`placeSelectorBar`, links-selector-app.js; back again if the window narrows). Laid over the grid, the bar covered the
week beneath it; in the page, the duties have the screen to themselves (346px of a 1366 × 768 screen against 310px).
**"🚩 17 Jan" is the quiet act**, on its own at the left: it jumps, it is not a view. **The four views are the segmented
track** at the right — Team's grades, Admin's leave years: a sunken track, the chosen one raised white — one group a
screen reader names "View"; on a computer their tiles go and the words carry them. One row, 40px, the act and the track
the same height. A phone keeps the floating bar, where the thumb is. Held by `e2e/satin-pages.spec.js` → "on a computer
the Links Selector's controls are a row under the pickers".
### 6.5 New CEA Link is a card page

It takes Admin's recipe whole (§6.2) — the masthead, the head's tile (🔁, the page's teal), the one sheet,
the sections under hairlines with their 14px titles and helper keys — and `newlink.css`'s Satin part (its own since v29.20) adds only what it
alone has (`newlinksatin.spec.mjs`, 14 states, today's beside Satin's). **Approved by the owner, 8 Dec 2026 ("Do your
suggestions"):**

| Part | Satin |
|---|---|
| The note at the top ("Nothing is decided") | a **breath of navy** — what the page is, as the Links Selector's note |
| The three proposals | **one card**: the names side by side, each "See its weeks ›"; across its foot the way to the Links Selector, led by **that page's tile** (the Selector's note ends in the same row pointing back) |
| What is better | a **green** quiet-tint card — good news |
| What is worse, what it costs | an **orange** quiet-tint card — a warning, think before you go on (not grey: a cost is to be weighed, not a plain fact) |
| The persona tiles, the proposal tabs | one **sunken track** each, the chosen one **raised paper** — today's solid teal read as "the new link" |
| The figures | the head a **sunken row**; Today's column in **gold ink** (gold is now), its figures quiet; the best a **green pill** |
| "A proposal — not your roster" | a **navy pill without the ⚠️** — what the grid is, never a warning (today: red, dashed) |
| The 26 weeks | Team Week View's **7px chips**; a rest day outlined, no fill; a cover week Spare's purple; **no dashed outline** (a grey dash is "cannot be chosen"); on a narrow grid (a container query in em, under 22em) the times a step smaller |
| The pack | **one card of rows** per group, the icon in the 32px tile, the format and length the quiet line, › |
| Once the vote is in: "Chosen" | a **navy pill with ✓**, a breath of navy — as every chosen thing; the page's teal stays the page's tile |
| A pack file opened (the PDF viewer) | a **sheet from the foot** over the dimmed page, as the Daily Huddle (§6.1): the name at 18px, its details the quiet line, the ✕ and the zoom quiet 36px circles (the ✕ above the +), the pages on the sunken ground with a hairline |
| Signed out, or not for you | the door's head with **this page's tile and name** (🔁, New CEA Link) — it said "Calendar" until the door knew the page |

Every state photographed (`newlinksatin.spec.mjs`): open, the six short answers, a way of working, Everything, each tab,
the ? panels, signed out, not for you, a file open, the start come with nothing chosen, and the winner before and after the
start (served as a winner PR serves it).

Measured at 375 and 320px and ×1.3: nothing breaks (today's masthead name is cut at ×1.3); every control reaches 44px but
the inline "Have your say" (a link in a sentence, as the guides' credits); the page **50px shorter** than today's, each
section a few pixels taller for its 18px title (as measured on 8 Dec; titles are 14px since 9 Dec).

**The finishing pass (owner, 8 Dec 2026, "Do all"):**

| Part | Satin |
|---|---|
| The tabs once stuck under the header | the strip goes **edge to edge on the sheet's paper** with a hairline beneath, and the sunken track is **drawn behind the tabs** (each tab in its own column), so the track runs the sheet's width rather than shrinking to its first tab |
| Once the vote is in: the winner | the winner's name in **full navy on green** (the status family, 9% in, its edge 34% — owner, 10 Dec 2026: the breath of navy read as greyed out), its **✓ Chosen** pill green ink on paper; the other two names step back to quiet ink at 600 — what was chosen leads, nothing is faded |
| The three names | **level**: each title holds two lines' height and centres its words, so a one-line name and a two-line name stand on one line |

**Checked by machine, not by eye** (`e2e/satin-pages.spec.js`): a Tab walk of the open page, the stuck tabs and a file
open meets **every stop with a ring** (37; removing one ring fails it), axe finds nothing in those three states, the names'
centres agree within 1px, and the stuck strip spans the sheet with its track wider than 300px — each guard mutation-proven.
The engines: Chromium here; iPhone WebKit runs on every branch in CI. **Not yet checked: a real screen reader** — VoiceOver
and TalkBack are a person's job, on a phone.

### 6.6 Trains is a card page

Admin's recipe whole (§6.2) — the masthead, the head's tile (🚆, the page's raspberry), the one sheet, the
sections under hairlines with their 14px titles and helper keys — and `trains.css`'s Satin part (its own since v29.21) adds only what Trains
alone has (`trainssatin.spec.mjs`, 23 states, today's beside Satin's). **Owner, 8 Dec 2026: "highly and cohesively design
and polish the trains page".**

| Part | Satin |
|---|---|
| The countdown ("5 days to go", "Now running") | the **grey chip** — a plain fact, not good news — leading the overview's hint by the grid. **Never moved into the hint**, as Admin's datum is: `trains-cards.js` rewrites that hint on every redraw and took a moved chip with it |
| The three views, the day | inside the sheet, **one sunken track each, the chosen one raised paper** with navy words — New CEA Link's track and tiles exactly (14px corner, 4px in and between, the soft navy lift); the views icon (20px) over word (13px), a long word on two balanced lines; raspberry stays the page's tile. Today: raspberry tiles on the navy |
| Going there / coming back, the grid's Now / From | the same track, 44px, inside their section |
| What's changing | **one card of rows** (§6.5's pack): a hairline between, the kind a 48px status tile (green more, red fewer, orange moved), the lead 15px navy, the › navy; **under the words, the place's route tags** (§3.4's route family: the quiet tint, a 7px dot, the line's words; three or more lines read "Main line"). Today: a bordered box each |
| Show more, Change station | the **quiet act** (§6.1 "Acts": 44px, 12px corner, a quiet navy tint, navy words) — never a dashed box (a grey dash is "cannot be chosen"; a gold one is Pay's "yours, not yet kept") |
| Find a train's answer | the first train **in its route's breath** (8%, edge 30%), its time 24px in the route's ink after the route's dot; the next two are rows under hairlines, each led by its route's dot; "Where it stops" opens **as the line** — a 3px rule in the route's colour through a ring at each station, the station asked about filled (borders, so a forced-colours theme keeps it). "The 17:15" compared keeps the note's breath of navy (5%, edge 13%); "Scheduled" a 7px chip |
| Next out's stops | **Find a train's line exactly** — the 3px rule through an 11px ring, the time 700 in a 3.1em column, the last stop filled (polish pass 1, 19 Dec 2026: it had drawn a second, thinner line). Its "Show fewer" turns its ▾ over, as every fold does |
| "Or did you mean", the stations to choose | quiet acts; a station you picked edged in navy with a navy ✓ (chosen in a list) |
| A station's answer | New CEA Link's gains and costs (9%, edge 34%): **more green, fewer or moved orange** (a cost to weigh), not known grey; no coloured edge |
| The figures, the trains, the last trains | Admin's **sunken head row**; Train by train a folded white card |
| Train by train's "What changed" | **one language** (polish pass 2, 19 Dec 2026): every change a chip in its status — green a train gained, red one lost, orange one **moved** (its time here, where it ends or starts, or when it gets there); plain quiet words only for what is not a change worth finding, "No change" and a time that may be leaf fall. It drew a navy chip for a new end (navy is an act) and plain words for a later arrival |
| Where they stop | **each column wears its route**: a 3px bar on its head, the head 13% and its words in the route's ink, a 6% stripe down the column, whole and half dots in the route's colour; new and gone keep their green and red (status), and a forced-colours theme keeps today's CanvasText marks. The chosen column is its stripe at 12%, the head 24% |
| Trains a day | **four tiles in their status** (9%, edge 34%): the day over its figure, the change in the corner — more green, fewer orange, the same grey |
| A station | its **route tags** on the header's third row, under the hint |
| Signed out | the door's head with **🚆 and Trains** |
| Find a train, from the top | the **quiet act** in the page head — under its line on a phone, at its right from 600px. It opens the card, folded or not, and puts the cursor in the box (v29.32, after an outside review: the box sat a screenful down) |

**The cohesion pass** (owner, 8 Dec 2026: "compare to the design guide and other satin pages"): each part measured
against the same part on New CEA Link and the sign-in screen, and given the same recipe — the table above is the result.

Measured at 375 and 320px and ×1.3: nothing breaks; every control reaches 44px; every corner, circle and size on the
lists. The page is 9–37px taller than today's on three views (its 18px section titles, 8 Dec; 14px since 9 Dec) and 51px
shorter on the lookup.

### 6.7 Pay is a card page

Admin's recipe whole, its head "Pay Calculator" (§6.2), and `paycalc-fields.css`'s Satin part (the page's own since v29.34) for what only Pay has
(`paysatin.spec.mjs`, 14 states, today's beside Satin's). **Owner, 9 Dec 2026: "Do all your recommendations based on a
highly designed cohesive version of satin. Remember some colour."**

| Part | Satin |
|---|---|
| The take-home | **the green Tile** (16%, edge 46%) inset in a paper card, the figure at 30px navy, its label in success ink — the money that is yours is green wherever it appears: this tile, the take-home's row (success ink), its share of the bar, the Holiday Pay Premium and the back pay (whose own words say "look for the green note") |
| The payslip | the month's heading: "● Paid 20 November 2026" between the navy arrow circles, its ● a gold dot in a navy hairline (the payslip being paid now; gold text ink read as brown at that size); "· P36" dropped from the shown face only — the grey chip below says it, and with it the title took two lines |
| The tax years | one sunken track, the chosen year raised paper — never green |
| The hours | each group one card of rows; a rate a 7px chip in its **kind's** tint — RDW raspberry for Rest Day Working, a worked Sunday and Boxing Day; Overtime the shift change's indigo; Peer Training Other's green; a Saturday today's orange and a bank holiday today's teal (grey read as a rest day — the owner, 9 Dec 2026); the hours and minutes the app's field (sunken, the 2px field edge, 16px ink — Admin's times, Trains' lookup); **gold = came from your calendar**: a figure the calendar gave is a gold tint with a deeper gold edge, saved or not (owner, 16 Dec 2026, the one gold that is not "now"; the ? panel and the guide say "filled fields turn gold"), and **one not yet saved takes a dashed edge on the same gold** (owner's call 1, 19 Dec 2026: viewing saves nothing, so a suggestion counted in the £ looked exactly like a figure kept; `.roster-unsaved`, one derivation, `paycalc-calendar-figures.js`; the dash survives High Contrast; paper prints the figure bare). **From your calendar**: a kind whose hours match the calendar and are saved a green tile, one that differs an orange tile, one shown and not saved a gold tile with the dashed edge, "Suggested, not saved" (call 1's fourth tile), one not yet filled a plain row (the owner, 9 Dec 2026) — and the save line counts the figures not saved and names the act that keeps them. **Its rows are one table** (polish pass 2, 19 Dec 2026, the owner's 15 Jan 2027 screenshot): each row a subgrid of the list, so the names, the hours and the day counts each start at one place. The box's width in em (its em grows with larger text) picks the shape, the same for every row: from 32em one line; below it the name has its line and the hours and day count go under it, where "Suggested, not saved" wraps to a line of its own when the two do not fit; under 22em (a 360px phone, or any phone at 1.5×) the day count always has its own line. Nothing is ever cut: the → keeps 1em of the row's own size, and "16h 30m entered" lets "entered" wrap. "Show days" wraps the same way: under 20em each day is two lines, the chip under the date. "Show days" under Fill is the page's one disclosure recipe, drawn **white** on the box's breath of navy, where the 7% tint would not show — a quiet act on a tinted surface takes white, as Operations' "Clear" on its orange list |
| What your calendar says | the note's breath of navy, its kinds rows under hairlines, the ✓ green |
| The breakdown | rows under hairlines; a deduction a minus in plain ink (red is failed or destroys); the share of pay one bar, a colour for each part — tax navy, NI sky blue, pension teal (never gold: gold is now), student loan purple — the take-home green (owner, 10 Dec 2026, option C of three prototypes) |
| Notes, choices, acts | every note a tile in its meaning, no side rule (gold-ruled ones a breath of navy); the chosen source a breath of navy; Copy and Restore quiet acts, Download the navy one; Clear all entries in the error's ink |
| The bar at the foot | navy, the figure white at 18px; its words wrap at larger text, never cut, and the £ drops under them when a word and the £ cannot share a line; the page's foot reserves the bar's measured height (16 Dec 2026) |
| **Every state, reviewed** (9 Dec 2026, 23 states photographed, `zz-paystates`) | the calendar card's days are chips in their kind's tint, as the rates (they were solid orange and blue — Early's and Late's); the ● is a span of gold ink in the title and in the picker's list (a `::first-letter` turned the P of "Paid" gold on every other payslip); paged away, the 📍 back to today's payslip is a quiet circle on the quiet line, not alone under the arrow; Clear armed is the error-tint "Delete?" pill; the payslip check's verdict is a tile in its meaning (green matches, orange differs), not a paragraph of bold amber; every disclosure the same full-width quiet act; an open section drops its datum, as Admin's; the save line quiet when nothing is saved, green only when saved; Add a quiet circle, and set to deduct the error's tint (owner, 16 Dec 2026: it decides whether money is added or taken off); Peer Training's circles 8px apart. |
| **The sizes** (owner, 9 Dec 2026: "Prototype E on pay again with the changes") | the card pages' head and sections (§6.2); a rate's name and the hours worked 14px / 600, under the sections' 14px / 700 ("Rostered Saturday" took two lines at 15); "From your calendar" and the other box titles 13px; "This tax year so far" a section's 14px. The payslip's two acts on the save line ("Clear all entries", the calendar link) are 30px boxes reaching 50 through today's own invisible reach — each a 44px box had left two 45px bands of white around the payslip's facts; the line under the payslip is 36px only while it holds the pin back to today's. The page is now shorter than today's |
| The payslip's dates | short months — "● Paid 18 Dec 2026", "Hours worked 15 Nov – 12 Dec 2026" — as every heading between arrows ("7–13 Feb"); each on one line at 352px, where in full they took two (owner, 9 Dec 2026); the list keeps them whole |
| **Cohesion with the other card pages** (9 Dec 2026, owner: "a deep comparison to the rest of the satin pages") | measured: every text, box and control style on Pay against Admin, Settings, Trains, New CEA Link and the Calendar, and each SHARED role brought to the one the others wear — the hours' boxes the app's field; every quiet act §6.1's (the 7% navy tint, 14px / 600, as the pop-ups' "Not now", the sign-in's and Trains'; New CEA Link's "back" was 15 and came to 14 too); the navy act 600, as Admin's Save and Settings'; the tax years' choices 44px, as Trains' and New CEA Link's; a group's label Settings' 13px / 600; column heads untracked, as Admin's; every datum pill 7px either side; nothing under 11px and no weight but 400, 600, 700 (the share's percentages rendered at 900). What stays Pay's own is what only Pay has: the take-home, the breakdown, the share bar, the stepper. |

**At 1.5× and 2× text, and under High Contrast** (Release 10 of the Pay plan, 19 Dec 2026; `e2e/paycalc-larger.spec.js`,
`e2e/forced-colors.spec.js` → "Pay's states keep their edges"): an emoji in a fixed box grows the box with it (`max(28px,
1.75em)` for a card head's tile, a `min-width` for a row's icon), a £ before a figure leaves room in `em`, a figure ("≈
£1,176.52") never breaks, and a column that would leave a word a line gives way — the welcome's list stacks by a container
query in `em`, a premium source's figure drops under its words. Under a forced-colours theme every tile and chip Satin draws
as a tint in an inset shadow takes a 1px `CanvasText` edge, and the three kinds of hours box keep three edges: typed solid,
the calendar's and kept double, the calendar's not saved dashed.

Measured at 375 and 320px and ×1.3: nothing breaks (today cuts three things at 320 × 1.3); every control reaches 44px but
two links inside a sentence; axe finds nothing (today: one target-size); the page 54px shorter, less its head.

**The cards, designed** (owner, 10 Dec 2026: "that whole area needs much more clarity … The rest of the cards on pay need
some satin design work"; the prototype approved: "Do the redesign you mentioned"):

| Part | Satin |
|---|---|
| Under the payslip | one line: "● This pay period", or paged away "Back to this pay period" — no word under either arrow (Admin's week and the Calendar's month have none), and how often Chiltern pays is a fact on the card below, not a second line here |
| The payslip's facts | ONE white card, a sheet's list of facts: the dates worked across the top; the tax year "· paid every 4 weeks" with the P-number beside it; what is saved and Clear all entries; then the calendar as a row — the 📅 on a sunken tile, its words, a › — where it was a loose underlined line |
| Where a figure comes from | one white list (the picker's, §6.1): a row each, hairlines between, the chosen row a breath of navy with its words navy 600 — the Holiday Pay Premium's three sources and the back pay's two were each a card of their own |
| Move Your Pay Data | its two jobs each a titled part under a hairline; Download and Copy side by side |
| Sizes | the shared scale (§5): explainers 13px, the plain act 15px, the navy act 600, field notes 12px — Pay's own sheet had restated today's |

### 6.8 The launch — the splash and the loading skeleton

(Owner, 9 Dec 2026: "the splash and loading screens need giving the highly designed cohesive satin design".)
**The splash is the frame's own pieces at a launch's size**: on the navy, the masthead's framed tile at 64px (14px
corner, a home-screen icon's proportion; the masthead's 1px edge and drop), the app's name in its two weights at 20px
(the place white, the tool `--on-navy-muted`), and a 72px hairline of progress — white on the frame's hairline track,
never gold, because gold is now (§3.4). The group sits a little above the middle. It is up from the first frame, before
any module runs: since 2.11 the Calendar's own markup and rules draw it.

**The skeleton is the sheet about to arrive**, measured off the real month at 375 and 320px: one paper sheet under the
masthead, its 24px corners; the month's two arrow circles and its heading, the name row under it, the seven day
letters, and 70px cells 4px apart (3px under 360px). Its ghosts are a breath of navy (7%) in the paper, pulsing as
today's do. The month lands where the skeleton drew it (`e2e/satin-calendar.spec.js` → "the Satin skeleton is the
sheet about to arrive").

**A month the Calendar cannot show yet is drawn, withheld** (owner, 11 Dec 2026, approving the prototypes). While it
checks the member's access ("Checking…"), or when it could not ("Couldn't check"), the grid is not an empty box: it is
the month's own shape — the seven day letters and as many 70px tiles as the month has weeks, the days outside the
month quieter — as ghosts (3.5% navy in a 9% edge), and over its middle a 300px card holding the message, its emoji in a
48px tile. Checking, a short bar travels along the card's foot; could not, the tiles and the emoji's tile turn the
sunken grey and "Try again" is the full-width navy act. The ghost is `aria-hidden` and holds no day, so nothing can be
read or pressed through it (`calendar-renderer.js` → `buildGhostMonth`). Today's design draws none of it.

**Every card page waits behind its sheet, never today's design** (10 Dec 2026: the check found Admin, Pay, Trains,
Settings, Operations, New CEA Link, the Link Designer and the Links Selector showing today's page for 1–2.7s on a slow
phone before Satin dressed it). Each loads `satin-early.js` with `data-satin-wait` on its script tag, so `<html>` carries
`satin-early satin-wait` before the first paint; until Satin's first class reaches `<body>`, the page is hidden behind
the sheet about to arrive — the navy frame, one paper sheet at 72px, the page's tile, its name and two sections as
ghosts (7% navy), still. **It can never strand anyone**: the wait is CSS alone and ends itself after 3s, so a module
that failed to load shows today's page, not a blank one. Pinned by `e2e/satin-pages.spec.js` → "a card page waits
behind Satin's loading sheet" (each part mutation-checked, the 3s end included).

**Satin does not wait for the page's own script** (owner, 10 Dec 2026: "Can we fix this?"). It used to be started by each
page's app module — after that page's whole script and Firebase, 13–16 seconds on a slow phone — so the sheet gave up at
3s and today's design showed first. The tag names its page (`data-satin-wait="pay"`) and, on a Satin device only,
`satin-early.js` adds `satin-boot.js` and asks for its few files first; Satin is on the page before its first paint. And
`satin-early.js` is the **first thing in every head**, straight after the CSP `<meta>`: placed after Pay's 121 module
preloads it held the first paint back to 16 seconds instead of 6, for everybody (`test/satin-early.test.mjs` holds the
order). Two rules follow for anything Satin dresses: **never take out a control the page has not yet found by id** (the
Links Selector's month arrows waited for its first month; since v29.19 they wait, hidden, in its markup — `.sp-arrow-park`), and **a page head follows a line the page sets later**
(each page's `.sp-page-head` markup).

**Nothing moves once the page is shown** (the speed audit, 10 Dec 2026). The audit measured every page as it loads and
found three ways a Satin page jumped under the reader's thumb. Each now has a rule:
- **The starter imports its dress directly, never with `import()`:** an `import()` is answered only after the page's
  own script has run, and on Pay that put its first content 0.7s later. (The Calendar had a starter of its own until it
  drew itself in Satin, 2.11: with `import()`, its splash outlasted the member's instant copy of their month, which was
  then never seen, 0 of 7 return visits.) `test/satin-early.test.mjs` holds it.
- **A dress lands in the same frame as what it dresses, once the page is shown.** After the page has loaded, `watch()`
  (satin-common.js) re-dresses inside the MutationObserver callback, before the paint: a frame later, the reader sees
  today's row for one frame and then it moves. While the page is still loading it dresses once a frame instead —
  behind the splash or the loading sheet nobody sees that frame, and dressing after every small step cost Trains and Pay
  about 0.15s each.
- **The Calendar's splash waited for its dress** until 2.11, when the page began to draw itself in Satin: its month, the
  stored copy included, is drawn in Satin by the render code, so the splash lifts on it with nothing to wait for
  (`e2e/satin-pages.spec.js` → "the Calendar's instant copy is seen on a Satin phone").
- **A card page's sheet waits until the page has drawn, not only until Satin has dressed it** (v28.77). Satin's first
  class came at 0.5s on a first visit, but the page's own script waits behind the Firebase download: the sheet lifted
  over bare section headings and the page filled in at 1.9s, everything below the first section moving down at once
  (New CEA Link 0.81, Pay 0.23, Settings 0.79). Now the sheet stays until `<html>` carries `page-drawn`
  (perf-reporter.js → `markPageDrawn`): `startPage` sets it once its decision has drawn the page, the sign-in card or
  the refusal, and `markPageReady` with a page's content. The same 3s still ends it. **The cost, accepted:** on a
  return visit the first thing seen comes ~0.4s later (New CEA Link 0.32 → 0.83s), the page whole instead of its
  headings; the time it can be used is unchanged. `e2e/satin-pages.spec.js` → "does not move once it is shown" and
  "a card page's sign-in card shows at once".
  **What a hidden page cannot do** (found when Satin became the default): a control under the sheet takes no focus, so
  the sign-in card asks again once the page is drawn (`whenPageDrawn`); and once it is drawn the dress runs before the
  paint, not a frame later (satin-common.js → `watch`), or Pay's payslip title showed once unshortened and moved the
  page 24px.
- **All of this is transitional.** The starter and the dress timing exist only because Satin was dressed over today's
  design. Every page now draws itself in Satin (owner, 10 Dec 2026: it replaces today's); what is left of them goes in
  Part 3 of `docs/SATIN_ONLY_PLAN.md`.
- **A panel holds its place while its data loads.** Hide a panel until its data arrives and everything under it jumps
  down when it does: Admin's many-days panel did that, by its own height (~320px on a phone; a layout shift of 0.55).
  Show it while it waits, but **inert** — on screen, but no tap, Tab or screen reader reaches it — and hide it only when
  the load failed.

Measure a change with `experiments/perf/journeys.mjs`: layout shift under 0.1 on every page, and none that a person
sees (shifts in the frame the splash lifts on were made under it, and do not count). Pass `--trace 1` to name what
moved. One jump is by design and stays: **Settings opens a card that needs attention** — work email, password,
notifications — once that member's data arrives, and the cards under it move down. A member with nothing outstanding
sees no movement.

**Many days at once opens folded, on every screen** (owner, 10 Dec 2026: "Fold on computers"; then phones too, 20 Dec
2026, the space check — open, it took 290px of the reference phone's first screen): one 48px row, its title a button
with a ▾, one press either way, and **a day ticked in the week opens it**, because the tick is its first step. Folded in
the MARKUP, so a phone's week does not jump when the script folds it. Satin only.

### 6.9 Operations is a card page

(Owner, 9 Dec 2026: "start satin design work in operations please. It must be highly designed. Cohesive. Consistent
and polished… Check all of the page, states and buttons".) Admin's recipe, loaded (§6.2), and nothing invented: every
part of Operations takes a part another Satin page already has. Its own Satin rules (the end of `operations-reports.css`,
the page's own since v29.22) are only what Operations draws.

| Operations' part | Is Satin's |
|---|---|
| its head's tile | every card page's (§6.2): 🔧, its orange; none in the masthead |
| the groups — Publish, Roster & accounts, Monitoring | Settings' quiet labels under a hairline (today's were white words on the navy, invisible on the paper) |
| Needs attention | Settings' summary: the orange tile, its things to do 44px rows with the count's pill and a ›; all clear the green tile |
| Upload, Read roster, Check against the app, Save | the navy act; waiting for a file, the resting act (a breath of navy, mid words), as Admin's Save |
| Choose file, Try again, Upload a different file | the quiet act |
| Reset, Set email, Clear, Skip all, Copy details, Resolve | the row's small quiet act — a rounded square's corner (a word, not a circle), reaching 44 |
| Account status | one list, a member a row under a hairline (today's was a box a member); Default the warning's pill, their own password the green one |
| a reset request, an unresolved error, a roster day to decide, a day nobody could read, the leave sheet's days to ask about | **one decision colour**, the warning's orange tile and ink — today's said it in cream, brown, gold and green; the page's `--conflict-strong` and `--al-confirm-bg` are re-pointed once |
| the review's answers (Keep saved / Use new roster, a reading, Skip) | the track: the answers on a sunken track, the chosen one raised paper in bold — Skip too, so nothing on paper says "saved" before it is |
| the review's tick | the app's navy tick, not the success green |
| the review's shifts, the hand entry's types | Admin's kind tiles and Admin's type pills, type by type (`page-identity-parity.test.mjs` still holds the colours) |
| This month / Last month | Pay's year track |
| the figures, the empty speed readings | quiet tiles on the sheet; a speed's verdict in its meaning's tint |
| each section's emoji | **Settings' status tile** (§3.4 rule 7): Password Reset Requests, Staff Login Accounts and the Error Log green when they have looked and found nothing, orange when something waits, red when they could not look; the rest a breath of navy |
| the roster review's days | **Admin's week rows**: each day wears the kind the roster writes (an early peach, leave teal, Rest outlined), its chips paper edged in their kind; a decision stays the orange tile, a day set aside sunken |
| the review's answers | side by side, two to a row as today's — the track's column floor is 10em at the badge's size (at Satin's larger type every pair stacked, and four answers took four rows) |
| Page popularity's bars | each page's **menu colour** (§3.4, "A page"): it counts that page; a document or guide keeps the navy |
| the Error Log (v28.79) | **one row a fault**, read like an inbox: the page's tile in its menu colour (as Page popularity), the message as the title in the body's ink — never red, every row is an error — then where and when, who, and chips for what changes the diagnosis (how often, devices, the address, the design, the installed app, start-up); everything else folded under Details. Waiting the warning's tint, resolved the sunken paper, a slow-save diagnostic a breath of navy. One left edge for the words, the chips, the fold and the acts; the row's grid column is `minmax(0, 1fr)` so an open stack scrolls in its own box |

| **the reports' redesign (v28.81)** — owner, 11 Dec 2026: "None of the cards in operations have been redesigned in satin… Avoid too much white space" | Usage and App Speed keep every settled word and heading; how they are drawn changed. A section heading leads with the 26px quiet tile; a **figure** is a paper tile lifted off the sheet (shadow-1, Pay's result figure); a **speed verdict** is its meaning's tile with its bar drawn inside its foot, the % in its tone's ink; every list (By page, A closer look, Page popularity, the addresses) is rows under hairlines, a page led by its menu tile; the legend three chips; "two ways of timing" an information box |
| the reports' folded rows | a chip each, as the uploads have: Usage this month's member-devices (a plain fact), App Speed this month's Usable quick share — green when its verdict is good, orange when slow, none when the month has no Usable timings |
| an upload (Huddle, Circular, Newsletter, Weekly Roster) | **one small form**: the day (and grade) and the file side by side on the sunken well, Choose file a paper row with its 📎 tile, the chosen file's row under them, the navy act across the foot |
| Password Reset Requests | one list on the decision colour, as Needs attention is — a request a row under a hairline, not a box a request |
| Account status on a phone | two lines a member: the name and the password pill, then the email with Reset beside Set email (each keeps its own 44 across) — 73px a member, from 94 |
| Staff Login Accounts' answer | a status line on its tone's quiet tint: all set green, something to fix orange, could not check the sunken paper (today's neutral voice for it) |

Measured: every state clear of dead space (§7.3), every control reaching 44 (a stack of answers stands 40 with 4
between, so one reach ends where the next begins), nothing off the lists but the masthead glyph every page shares,
axe clean, every section within the height rule of today's. Held by `e2e/satin-pages.spec.js` → "Operations wears it"
and "Operations' sign-in names the page…", and Operations joins "opens the same way", "one look"
and "no paper with nothing on it".

### 6.10 A bar that stays put — one recipe, photographed stuck

(Owner, 9 Dec 2026: "Have the sticky bars been designed for Satin?") A bar that holds its place while the page moves
under it is **paper, a hairline under it, and the soft navy shadow** — `--shadow-stuck` (`shared.css`: a hairline and
`0 6px 12px -8px` navy at 25%; `--shadow-stuck-up` for the Link Designer's save row at the foot; `--shadow-stuck-side` for a column stuck at the left while the rest swipes under it, Team's names on a phone) — never today's grey card shadow; a bar at the foot is the **navy frame's** (Pay's take-home, Admin's
unsaved changes), white words on navy, its act white. A bar's look while it is stuck is a state like any other (§6), so
each is photographed doing its job, Satin and today's side by side: `experiments/livery/states.spec.mjs` → "stuck"
(Admin's week and its unsaved bar, Pay's take-home, Trains' grid heads, Team's names, New CEA Link's tabs, a guide's
chips, a long Tips sheet).

| Bar | Where it holds | Satin's |
|---|---|---|
| Admin's week, the name in it | the top, while Change a Shift scrolls | paper, hairline and the navy shadow while stuck (`.is-stuck`) |
| Admin's unsaved changes | the foot | the navy frame: the count, Discard the quiet act on navy, Save the white act |
| Pay's take-home | the foot, while the figure is off screen | the navy frame: the figure white, its date muted |
| Trains' grid heads | the top, while the table scrolls | paper, hairline and the navy shadow |
| New CEA Link's tabs | the top | paper, hairline and the navy shadow while stuck |
| Team's names and day heads | the table's left and top | the sheet's paper, the gold ring on today's column |

### 6.11 The Link Designer is a card page

(Owner, 9 Dec 2026: "apply the highly designed, highly polished satin design to the links designer including every state
and button. It must be an obvious improvement on the legacy links designer… use colour the way the rest of the satin
design does, eliminate unnecessary padding particularly white padding… Presumably we will need to update the style of
the output sheets".) Admin's recipe, loaded (§6.2); its own Satin rules (the end of `link-designer.css`, the page's own since v29.23) are
only what the Link Designer draws, and its printout is Satin's too — the first page whose print was (the `@media print`
block after that `@media screen`).

| The Link Designer's part | Is Satin's |
|---|---|
| its head's tile | every card page's (§6.2): 📐, its purple; none in the masthead |
| the design's masthead (which design, whose, saved?) | a line in its section under a hairline — today's was a box inside the section with a gold dashed rule. Its name 14px navy (nothing inside a section is bigger than the section, §5), its status the one pill (saved green, not saved orange, a proposal navy), Save the navy act, ··· and ▾ the helper keys; the person's avatar keeps its colour |
| the cells | Admin's kind tiles — an early peach, a late blue, a night grey, a spare purple, Rest paper and outlined — 3px apart, radius 7 |
| the Paint bar | the same kind tiles; the armed brush solid, ringed |
| the cell's picker | the sheet (§6.1), its times as kind chips by the group they sit in |
| the stuck save row | §6.10's bar: who saved last BESIDE Save and Print in small type; the figures the one pill in their status; a build's report two lines (the whole of it is in the generator's green tile, and the live region reads every word). It stood 330px after a build and 220px at rest; it is 206px and 188px |
| Design checks | status tiles with no stripe (§3.4); a fatigue factor present the warning's orange, never red; the factors with nothing to report a sunken tile |
| Build a link | its options rows under hairlines in a white tile (today's were navy 2px boxes); the set buttons the row's small quiet acts; Build the navy act; its report the green tile |
| Compare | the picker a white tile of choices, the chosen design the page's purple; the summary the navy breath with navy figures; the analysis open under a hairline; each grid's name a tile in its colour — A navy, B the late blue — where today's was an underlined label |
| no design yet, a section with nothing to show | Satin's quiet note: the breath of navy with its emoji in a tile; the one act navy, the two other ways in quiet acts side by side |
| the bin, import, rename, More | the pop-up recipe (§6.1); import's form ends at its buttons |
| the printout | open sections under a hairline, the design's name over a purple underline, the cells as kind tiles at radius 5, the checks as status tiles |

Measured: every state (`experiments/livery/ldsatin.spec.mjs`, twenty of them, print among them) clear of today's marks;
its only empty band is the stuck bar's own slot, which the bar is drawn over at rest. Held by `e2e/satin-pages.spec.js` →
"the Link Designer wears it" and "the Link Designer's stuck bar keeps to two rows".

### 6.12 Paper — every printout one family

(Owner, 11 Dec 2026: "Do all your recommendations", approving the print prototype — inventory, before-and-after PDFs and
the family sheet were the approval pack; `experiments/print/capture.spec.mjs` draws them again.) Satin changes how a
printout LOOKS, never WHAT prints: each page's own print stylesheet still decides what is hidden, where it breaks and the
paper. Every rule is `@media print` under a Satin body class (all eighteen documents compared before the move). The masthead every printout opens with, and the note Admin, Settings and
Operations print, end `shared-cards.css` (Satin's block, since 2.10; their sources were `design/satin/shared/print-masthead.css`
and `print-notice.css`); the Calendar's paper (the month and Team week, the Links Selector's month with them) is the end of
`index-loading.css` since 2.11; every other page's paper is the end of its own sheet (the Pay Calculator's
`paycalc-fields.css` since v29.34, the guides' `guide-shell.css` since v29.24, the Links Selector's `links-selector.css`
since v29.19, New CEA Link's `newlink.css` since v29.20, Trains' `trains.css` since v29.21).

| On paper | Is |
|---|---|
| The ground | white paper; nothing from the screen's frame — no navy canvas, rounded cards, shadows, bars, menu, `?`, ▾, "Show more" or empty field |
| The masthead (every app printout) | `satin-common.js → startPrintMast`: "Marylebone Roster · <tool>" and the printed time; the title (the member, the week, "Pay estimate", the proposal) 18pt navy; the context line (roster weeks, grade, pay period, proposal code) 10pt; a 2pt navy rule. Every word is one the page already stamps for its printout. Built at load and kept current, because AirPrint fires no `beforeprint`. The page's own printed header steps aside for it |
| A section | 11pt/700 navy over a hairline; no filled bar |
| A table | navy column heads over a navy rule; hairline rows (86% grey — the 93% border vanished on a laser printer); figures tabular, right-aligned |
| A kind of day | its tile (14% tint, 58% edge, its ink) AND its written name, so greyscale keeps the meaning; Rest paper, outlined; today the 2.5pt gold ring |
| The month | the whole A4 sheet: 34mm days (six weeks and the key fit), the times 13pt, start over finish; the member the title, the month heading the grid |
| Team week | one landscape sheet, rows 6mm; today's column a gold head and gold rules |
| The pay estimate | a ledger: the take-home in Pay's green tile at 28pt; then every earnings line, Total pay under a navy rule, the deductions (minus signs, error ink), the take-home under a double rule; under the earnings, one quiet "Left empty: …" line naming the Hours rows the payslip offered that hold nothing (print only — the ledger omits a £0 line, and the sheet kept beside the payslip must say what was left out); settings a record; the hours one row each, never split across sheets. Its fullest case printed four sheets and is two; `e2e/paycalc-print.spec.js` reads the A4 PDF back (inside the printable area, every £, no screen control) |
| Trains · New CEA Link | sections under a hairline; Trains prints the changes on screen and no unasked Find box; a heading never ends a sheet |
| The guides | colour only — their sheets are measured to the pixel (the Staff Guide's two): the banner navy words on white over a navy rule, navy heading marks (gold is "now"), table heads navy words over a navy rule with no fill, a tip the navy information box |
| The Links Selector | the totals in the key's recipe (a figure in its kind's ink, no pill); the year view's names over a navy rule and its days as tiles; the comparison's week heads navy words over a navy rule, its totals figures in their ink. The masthead names the view ("Every proposal side by side", the year) and the context line the rest |
| Admin · Settings · Operations | they are worked, not read, so they print a NOTE, not the page: under the masthead (the page's name), one card — the page's icon on its accent tile, "This is an interactive page", what the page is for, and, on Admin, where to print your shifts instead. Ctrl+P / ⌘P there opens the same words as a dialog (`print-notice.js`); Admin's offers the Calendar. The browser's own Print menu still prints the note — it cannot be refused |
| Every edge | a real border (on the guides an inset shadow, which takes no room); every fill forced, so "Background graphics" off prints the same |

Held by `e2e/print.spec.js` → "satin paper" (six tests, each mutation-checked): the masthead and the header it replaces,
a six-week month on one sheet, Team week one landscape sheet, the ledger's order and two sheets, Trains' controls, the
Staff Guide's two sheets; since v28.93 also the Selector's masthead words and each
note on one sheet, under the masthead, with Ctrl+P answered by the note's words.

## 7. Size, touch and height

### 7.1 Touch: a 44px reach

- A control's reach is **44px** in both directions. A smaller visible control gets an invisible `::before`
  (`position: absolute; inset: -4px` on a 36px circle).
- Two neighbouring controls each reach **half the gap** towards the other — never over it. Circles in a row stand
  **8px apart** with 4px of reach each; a section's two 28px rings stand **16px apart** with 8px each. Two rows of pills
  stand **12px** apart.
- **Words that act reach 44 without standing 44.** A link or a word-button in a line of text ("Clear all entries", "←
  View these dates…") keeps a box no taller than its words need (30px) and gets its reach from an invisible area — the
  app's own `::after` on a phone (`pointer: coarse`) already gives today's. A 44px box around 13px words stands a band of
  white above and below them (Pay's payslip, 9 Dec 2026: two 45px bands).
- A control against a sheet's edge reaches **away** from the edge (a sheet's ✕ reaches down).
- An element already positioned (a pinned ✕) needs **no** `position: relative` — adding one unpins it.
- Today's own expanders can be larger than Satin's circles (the open/close arrow's 12px `::after`): reset them, or
  they reach over their neighbours.

### 7.2 Heights

**No box taller than today's without a reason written beside it.** The measured state, 6 Dec 2026, 375px:

| Box | Today | Satin |
|---|---|---|
| Masthead | 50–56 | **56** (one height on every page) |
| Admin day row | 69 | **52** |
| Day sheet | 295 | 282 |
| Leave sheet | 497 | 385 |
| Who's on with me | 598 | 530 |
| A folded section, every card page | 55–91 | 61–93 since 9 Dec 2026 (86–105 before) — within 5% and 10px of today's, every section (measured 9 Dec 2026) |
| "Recorded … dates" row | 36 | 44 — *reason: a thumb's height* |
| The month (page) | 826 | 812 |

Heights to build to: buttons **44**; list and picker rows **48**; day rows **52**; month cells **70** minimum,
growing with their text.


### 7.3 Spacing

(Owner, 9 Dec 2026: "lots of white space"; measured on every card page, every gap of 26px or more between one line of
words and the next.) The rhythm every card page keeps — today's own, which a Satin page must not exceed without a
reason written beside it:

| Between | Space |
|---|---|
| a section's description and the first thing under it | **12–14px**, on every card page: the heading's own 9–11px and 3px more (owner, 10 Dec 2026: "Shouldn't gaps under section headings be consistent?" — they were 13px on Admin to 33px on New CEA Link). Written once, above every page's own (`shared-cards.css` (Satin's block) → `.card-header-toggle + .card-explainer`); a box or a control counts from its edge, words from their top |
| one section and the next | a hairline, the title 14px under it |
| lines that belong together (a heading and its facts, a fact and its act) | 2–12px |
| a note box and the words around it | its own 10px padding inside the 26 — so a box reads 36px from the hint above it, which is the box, not a gap |

**A message slot that is empty takes no room** (9 Dec 2026). A hint under a button, a "Saved" waiting for a save:
today's pages hold their line open so nothing moves when the words arrive, and with nothing in it that is 24px of
blank paper under the act every time. In Satin an empty slot is `display: none`; its words arrive in the same place,
after the press that brings them. **A control's 44px is its reach, never its height** where words sit beside it — a
picker or a "Where it stops" that stands 44px tall centres its words in a box nobody sees, and the space shows as
padding (§7.1: the reach is the `::before`).

**A gap over 30px inside a section is a defect until it is explained.** The survey that found Pay's 45px bands also
cleared Settings' (39px, the password note's own padding) and Trains' (34px, the end of a section): both are the rhythm
above, as today's.
---

## 8. Larger text and small screens

- **Content is in the flow.** A cell's words and times are never `position: absolute` — absolutely placed content
  does not count towards height, so larger text gets clipped ("16:3("). Today's month grows; Satin's must too.
- **A name never ellipses in the masthead.** "Marylebone" and "Roster" each hold together, and "Roster" takes a
  second line when the first is full.
- **A layout that must change for larger text asks a container query in `em`**, with its threshold set **below what
  a 320px phone measures at the normal size**, so the normal page never changes.
- **A line of parts that must not wrap half-way is MEASURED, not guessed** — a threshold in em cannot know how long a
  name is. The month's name line runs the sheet's full width under the month (it had only the 255px between the
  arrows, and a long name took the weeks onto a line of their own with the "·" left hanging — the owner, 9 Dec 2026);
  `stackNameLines` (`calendar-month-head.js`) compares the parts' widths with the line's on every draw and resize, and only
  where they cannot fit (a 320px phone, the longest name) the weeks stand under the name, centred, without the "·".
- **Columns of names grow in `em`**, not px, and hold a name on ONE line — except Team's, which is today's 88px with
  12px names, a longer name ending in "…" (the one exception to "nothing ends in …", the owner's decision, 9 Dec
  2026). **Team's table fits as many days as today's**: it runs to the sheet's edge, its times in proportional
  figures, 0.02em tighter — Satin needs 357px for the names and three days where today needs 355 (the owner: "Look at how it
  fits three days in"). Taking the longest name whole cut Monday off beside Sunday; wrapping it onto two lines was
  rejected ("squished onto two lines"). **"Who's on with me" is the other way round** (owner, 16 Dec 2026, the
  Calendar drawing audit): its job is to name who you are on with, so a name too long for its row takes a second
  line and never ends in "…" (`index-team.css` → `.tv-onwith-name`).
- **A bar of words and buttons wraps when it runs out of room** (Admin's Unsaved bar: the words keep an `8em`
  floor, so at the normal size it is one line, and at large text the buttons drop beneath the words).
- **Check 320px, 375px, ×1.3 text and a 667px-tall screen** before calling anything done — and **2x text**, Android's
  largest, through `a11y.spec.mjs`.

### Larger screens (v28.63; owner, 9 Dec 2026: "create the app for larger screen sizes … a huge improvement")

`shared-cards.css` (Satin's block, A COMPUTER). **A phone is untouched**: every rule is inside a `min-width`
query. Three widths, each answering one fault the desktop report (9 Dec 2026) photographed in today's design:
- **600px wide (and 500px tall) and up — THE ROOM.** A tablet either way up and every laptop; a phone on its side
  is under 500px tall, so it keeps its bar. The navy is a room and the sheet stands centred in it (today's pages stopped at 1100px
  stuck to the LEFT edge). The Calendar's five buttons gather into a **dock**: the bar's own navy and buttons, a capsule
  under the month, never covering the month or its key.
- **1200px and up — THE RAIL.** The menu stands down the left, always there: the drawer's own sheet, with the same
  corners as the page's, announced as the page's navigation and never `aria-hidden` (`nav-rail.js`). The masthead is
  the rail's head, so the navy strip above the sheet goes. The reading sizes rise, the FLOOR most (`shared.css`, the one
  home of the scale): a hint 12 → 14px, a label 13 → 15, the body 14 → 16 — the owner, 9 Dec 2026: "the font size on
  operations looks better than the rest of the app", which was so because almost none of its words were under 13px.
- **1024px and up — THE MONTH IS AS TALL AS ITS DAYS.** Today's computer layout stretched the month to the window's
  height, and a day became a 190 × 155px box with a few words in it ("the boxes are huge for the day"). Satin's days are
  landscape tiles (16 : 10), the month at most 1040px wide, and what a day is centred in its tile. The dock KEEPS ONE
  PLACE in Month and Team: the window's foot where the page fits, sticking 24px up where it is taller (owner, 16 Dec 2026).
  It used to follow the month, and Team's card is a different height, so the five moved 101px as the view changed and
  📅 Month was no longer under the pointer that pressed 👥 Team (`e2e/calendar-desktop.spec.js` → CAL2).
  A window narrowed under the line gets the drawer back, as a dialog.
- **A TALL WINDOW GROWS THE MONTH** (v28.76; owner, 10 Dec 2026: "it could fill the page a little better"). Held to
  1040px, a 1920 × 1080 monitor left a third of its height empty. The month is now as wide as its TALLEST form — six
  weeks — can be with its key and dock still on one screen (`186.67vh − 547px`, the arithmetic in
  shared-cards.css (Satin's block)), never narrower than 1040px nor wider than 1320px. A tile ~180px wide (from 1600 × 1000) takes
  its words a step up: a big tile with small words is the "huge box" again. **Size a month for six weeks, always** — a
  five-week month that fits proves nothing (the short laptop's six-week key sat behind the dock until v28.76).
- **1600px and up — THE BAND WIDENS** to 1320px, so the sheet stands beside its menu rather than adrift in navy.
- **A TALL PORTRAIT SCREEN GROWS THE DAYS, NOT THE MONTH** (device audit, 20 Dec 2026): from 1024px wide, upright and
  1200px tall (an iPad Pro held upright), the days are square and their words a step up; the window is the month's width,
  so 16:10 days left half the screen navy. On a tall tablet under 1024px, Team's card is as tall as its table, as the month is.
- **The app's name stands beside ☰ at every width.** Nothing centres it on a tablet; the rail replaces the masthead.
- **A page's head spans the sheet, first.** Two columns (Admin, Settings, Operations, Pay) placed it in column one, or
  at the very bottom of the sheet; the head names the whole page.
- **A mouse gets hover** — the thing's own colour a shade deeper, never a new one.
- **The laptop audit's rules (10 Dec 2026)** — each a fault the 1280 × 650 laptop showed, each guarded in
  `satin-pages.spec.js`:
  - **Centred from 600px wide, at any height.** A window too short for the room keeps the phone's layout, but its
    sheet stands in the middle, never against the left edge.
  - **A sign-in is a form's width** — 440px, centred, the width it was drawn at on a phone. A password box never
    runs the width of the room.
  - **The short laptop's month fits with its key and its dock.** Under 800px tall the days are 2 : 1, not 16 : 10;
    nothing the month is read by stands behind the dock. Under 720px a SIX-week month's days are flatter still
    (9 : 4), its times at the body's size, set close.
- **An empty column is a layout fault, not a margin** (v28.76; owner's photos, 10 Dec 2026). Three pages left half a
  card blank on a computer, each fixed by putting what was stacked beside, not by widening anything:
  - **Trains — Find a train**: until a question is asked its answer column is empty, so the busiest stations stand in
    it; the answer takes it back once there is one (514 → 232px of card at 1920).
  - **New CEA Link — the 26 weeks' key** is a row across the card from 1024px, not a list a line each.
  - **Settings — two equal columns**, Your data under Your account (settings-app.js → `yourDataUnderAccount`; today's
    design keeps its order). The narrow side column was chosen so the short device sections would not read as
    unfinished beside the forms; equal halves bring the forms to a reading width instead, and a set-up account's
    folded sections stand even (263 / 186px).
  - **A computer's Team shows names whole.** The phone's "…" is the phone's, kept so three days fit.
  - **What follows the page lines up with the page, not the window.** Beside the rail, Pay's total bar takes the
    sheet's width and centre; anything fixed to the window's foot must do the same.
- **Windows draws the app's emoji in Noto Color Emoji** (`shared-cards.css` (Satin's block), `html.sp-win`, `emojiOnWindows` in
  windows-emoji.js): Segoe UI Emoji's flat outlines looked nothing like a phone's. Cut to the ~200 emoji the app uses, ten
  files; OFL, its licence beside the files. The rules, each one a decision (owner, 10 Dec 2026):
  - **Asked of the PLATFORM, never the width.** `isWindows` reads `userAgentData.platform`, else the user-agent string.
    A Mac, an iPhone, a Samsung or a Chromebook keeps its own maker's set at every width; a narrow Windows window
    still gets Noto. Never a media query for this.
  - **It works offline.** The browser fetches a piece of the set only when a page draws one of ITS emoji, and the
    service worker keeps a font only once something has asked for it — so `warmEmojiFont` asks for all ten once the
    page is idle, Windows only, never while the browser says it is offline or the person asked to save data. A phone
    never downloads the 208 KB.
  - **The system's set is the fallback**, in the `@font-face` stack: a piece that has not arrived draws Segoe, never a box.
  - **A new emoji in the app means a new cut of the set** — the subsetting is by the code points the app uses; one
    outside it draws in Segoe on Windows, beside Noto ones.
- **Zoom is a narrower window.** Browser zoom shrinks the CSS width by its factor: a 1280 × 650 laptop at 125% is
  1024 × 520 to the page, at 150% 853 × 433, at 200% 640 × 325 — under the rail's line and, at 200%, under THE ROOM's
  500px height, so it gets the phone's bar. Nothing asks for zoom; every band is a width, so zoom is covered by the
  widths — check them at the zoomed sizes, not only the window's.
- **A short screen slims the floating bar** (owner, 20 Dec 2026: "slim the Links Selector bar"). Wider than tall and under
  560px high — a laptop at 150% (853 × 533, 911 × 512), a phone on its side — the bar's tiles over their words took 70px, a
  sixth of the screen, over the month and the Selector's "You start on". There each button is its tile BESIDE its word on one
  44px line: 70 → 52px, and the page keeps that much less room under its last row. The Calendar's dock is the same bar and
  slims with it; the Selector's row in the page (from 1024px) is not floating and is left alone; an upright phone never
  matches. `shared-cards.css`; `satin-pages.spec.js` → "a short screen slims the floating bar".
- **The short laptop is the test, not the big monitor.** 1280 × 650 is a 14-inch laptop with its browser's bars: what
  a page is FOR (the month, the week to change, the pay result, the save) must be on that first screen, and a pop-up's
  title and acts both in it.
- **Check 1024, 1366 and 1920** (`desk.spec.mjs`, `MODE=satin`), every pop-up at 1366 (`popups.spec.mjs`, `DESK=1`),
  and the laptop walk (`laptop-audit.spec.mjs`: four windows, three zooms, the band edges ±1px, real tasks, the keys).

---

## 9. Words

Satin keeps the app's staff copy rules and changes words only where the old words name the old colours.

**Approved by the owner, 6 December 2026** — Admin → Change a Shift → Tips. These ship **in the same release as
Satin's colours, never before**: until then the live rows really are gold and cream, and the live words are right.

| Says today | Says in Satin (approved) |
|---|---|
| "Tick a day, then choose its type (…). The row turns **gold**, with a gold edge, to show it is ready to save; select **Save changes** when you have finished." | "Tick a day, then choose its type (…). The row takes the colour of what it will become — teal for leave, and so on — to show it is ready to save; select **Save changes** when you have finished." |
| "A ticked day with no type yet has the gold edge only, and saves nothing until it has one." | "A ticked day with no type yet is shaded lightly, and saves nothing until it has one." |
| "A row already carrying a change is **cream**. Saving over one replaces what was there, so check the cream rows before you save." | "A row already carrying a change shows **Saved** beside its date. Saving over one replaces what was there, so check those rows before you save." |

**Shipped with Admin's move to Satin only** (`docs/SATIN_ONLY_PLAN.md` 2.9): `admin-tips.js` holds Satin's words, with
"📍 Back to this week returns you to the current week." for the way back, and `e2e/admin-layout.spec.js` quotes them.
Until then the dress swapped them in at run time (`satin-dress-admin.js`, deleted).

Before shipping, search every Tips panel, guide page and notice for **gold, yellow, cream, amber, blue band, gold
edge** and check each still describes what the screen shows.

**Approved by the owner, 8 December 2026** — the Links Selector ("Make all three word changes"). Shipped with the
selector's Satin; since its move to Satin only (v29.19) they are the page's own words, written in links-selector.html (the
bar, the labels, About's tips), links-selector-tips.js (the ? panel) and links-selector-app.js (the tip that names the
new link).

| Says today | Says in Satin (approved) | Why |
|---|---|---|
| bar: "Compare all", "With my roster" | "Compare", "With mine" — spoken "Compare all", "With mine: my roster beside the proposal" | every label on one line; what is spoken starts with what is shown (WCAG 2.5.3) |
| "The week you start on" | "You start on" | shorter beside "Week 7"; and the picker's spoken name, "Which week do you start on?", now holds the words shown |
| "Swipe, or use ← Prev and Next →, or tap…" | "Swipe, or use the ‹ › arrows beside the month, or tap…" | Satin's arrows carry no words |

The ? panel and About's Tips name the two views as the bar shows them ("Compare", "With mine").

---

## 10. The checks — run them, don't eyeball

**The census — how one thing sits against the next** (owner, 9 Dec 2026: "Why isn't this type of thing getting picked
up", of Settings' "3 things to finish" sitting hard on the line above it). Every check below measures a value; none
measured a RELATION — a box against the line above it, its words against its own edges, one page's pill against
another's. So the aesthetic audit photographs every page and state, catalogues every repeated element (solid and quiet
acts, links, circles, fields, pills, notes) by its exact look, and lays each kind side by side: a near-duplicate is a
second row in the table, not a judgement. `e2e/satin-pages.spec.js` → "one look" holds what it found on every page —
no tinted box sitting on a line, every pill the one pill, every ? the same glyph ("as tall as today's" held every
section's height against today's until 2.9). **Anything that relates two things is measured both ways before it is called done.**

**Paper with nothing on it — every state, measured** (owner, 9 Dec 2026: "We need to be more careful with unnecessary
white padding in the app"). The census compares a page's parts with each other; it did not see space that ADDS UP —
a margin, a padding and an empty message slot, each on the lists, together a 42px band under a button. So
`e2e/satin-space.js` reads what the reader sees: for every painted box, the space between its edges and the nearest
thing drawn inside it, and every band inside it with nothing across it. The limits are §7.3's: a box's space above and
below its content within 6px of each other, no small box padded past 18px, no empty band over 30px.
`experiments/livery/states.spec.mjs` runs it on **43 states of every Satin page** (signed out, sections open, pickers,
sheets, an edit, an error, an answer) and photographs each; `e2e/satin-pages.spec.js` → "no paper with nothing on it"
holds the pages and the states where faults were found. **An empty message slot takes no room** — the commonest cause
it found (§7.3).

**Today's marks, still on a Satin screen** (owner, 9 Dec 2026: "Some elements seem still to be stuck with legacy
design"). `e2e/satin-residue.js` reads the screen for what only today draws, whatever class carries it: a box edged by a
CSS border on three or four sides (Satin edges with an inset hairline; fields are exempt), a 3px stripe down one side,
today's cream, gold-wash and flat-grey fills, today's amber ink, and a button filled in the brand gold (today's act;
Satin's is navy). `states.spec.mjs` prints it for every state beside the dead space; a finding is fixed, or written here
as a decision.

**Every pop-up, not only the ones a walk reaches** (owner, 9 Dec 2026: "an audit of any page, screen, state or button
that has not been prepared"). `experiments/livery/popups.spec.mjs` opens every `.lb-overlay` on every Satin page — 76,
most of them notices a device sees once — and the three document viewers, and reads each the same two ways. It found
Pay's two notice-style questions still in today's gold and a title cut under its ✕; `e2e/satin-pages.spec.js` → "every
pop-up on the Calendar and Pay" holds them. **THE ONE EXCEPTION: an occasion notice keeps
today's design in Satin** (owner, 9 and 10 Dec 2026: "I would like this to remain the occasion app notice design in Satin,
as an exception. Including dark background"). Christmas and the New Year wear their own card (`.notice-lb-content--christmas`,
`--newyear`) on today's dark, blurred backdrop, never Satin's paper card or its light tint: every Satin notice rule
excludes them, and "the season's two cards are today's" compares the card, each part and the backdrop with Satin off. A
future occasion notice joins the exception the same way — its own modifier class, added to each `:not(…)` and to that test.

**Colour, measured against today's** (§2 standard 8). `experiments/livery/colour-share.mjs` photographs a screen and
counts the share of its pixels in colour (chroma at least 40, the navy frame excluded), by hue. Run it on today's and
Satin's of the same state; Satin's is at least today's wherever today's colour meant something.

**Every page on three iPhones** (the iPhone audit, 10 Dec 2026). `e2e/iphone-audit.spec.js` opens all 14 pages
at an iPhone SE's, an iPhone 15's and an iPhone 15 Pro Max's width (the Calendar, Team View, Pay and Admin on
their side as well), as the person each is for, and opens the drawer and each page's sheet. It fails on a sideways
scroll, words cut off with no ellipsis, a tap target under 24px, a field under 16px (Safari zooms on it), and a sheet
or its close off the screen. It measures what the finger hits: a tick box's label, and a card's whole header for its ▾.
It runs on WebKit in CI's mobile-safari lane on every branch. **What it cannot see needs a phone:** the on-screen
keyboard, the home indicator's inset, Safari's toolbars, the home-screen app and VoiceOver.

`experiments/livery/satin-checks.mjs` runs inside any livery spec that calls `satinChecks(page, name)`. Every check
is **off unless asked**:

| Variable | Measures | Passing means |
|---|---|---|
| `SATIN_CHECK=1` | every control's hit area, walked out from its centre with `elementFromPoint` | nothing under 44 except: the tick box (its label is the target), 320px month cells (seven columns), drag handles (pointer-only), anything cut by the screen's edge |
| `SATIN_TEXT=1.3` | Android-style text scaling: sideways scroll, ellipses, past-the-edge | "nothing breaks" — and no worse than today at the same size |
| `SATIN_VH=667` | a short phone (set before the page opens) | the month fits above the bar; every sheet fits |
| `SATIN_STYLE=1` | every corner, circle and type size on screen | only the values in §4.2 and §5 |
| `SATIN_HEIGHTS='a\|b'` | each listed box's height | no taller than today's without a written reason (§7.2) |
| `SATIN_PROBE='a,b'` | what `elementFromPoint` finds round a control | — a debugging aid: names the element covering a reach |
| `SATIN_EVAL='js'` | any expression | — a debugging aid |

Run one screen:

```
SATIN_CHECK=1 SATIN_STYLE=1 LIVERY_CHROMIUM=/opt/pw-browsers/chromium \
  npx playwright test --config=experiments/livery/playwright.config.mjs --trace off \
  experiments/livery/admin.spec.mjs -g "admin satin" --reporter=line
```

**The accessibility audit** is `a11y.spec.mjs`: the real app, 37 states at 375px — axe at
WCAG 2.2 AA, the text axe cannot decide measured from the pixels, what a screen reader announces, chosen states (said
and seen), targets, a Tab walk (ring contrast, hidden focus, the pop-up trap), reduce motion and 2x text. A survey:
it fails nothing, so read its output after any change to a surface's colour.

Specs that compare today's and Satin's: `satinpage` (the month), `calstates` (the Calendar's other states),
`teamsatin`, `daysatin`, `alsatin`, `onwith`, `navpanel`, `overlays` and `viewers` (the pop-ups and the document
viewers), `admin` (rest, editing, sections), `adminstates` (sixteen pickers and states), `settingssatin`,
`selectorsatin` (the Links Selector), `newlinksatin` (New CEA Link), `trainssatin` (Trains), `paysatin` (Pay) and `opssatin` (Operations: 21 states, each with its dead space).
The real app is held by `e2e/satin-calendar.spec.js` and `e2e/satin-pages.spec.js`,
which run in CI in Chromium and in iPhone WebKit. Screenshots go to
`out/` — **gitignored, because they show colleagues' names**.

---

## 11. Adding a screen in Satin — the checklist

For a whole new screen. A new control on an existing screen needs only §0 (the parts) and §0.4 (done).

1. **Photograph today's** screen first, in a spec, the same way you will photograph Satin's.
2. **Frame and sheet**: navy masthead (56px), one paper sheet (24px corners), nothing floating on navy.
3. **Heading**: a card page opens on its head (§6.2: 40px tile, 18px name, a full line); sections 14px / 700, a
   heading inside one 13px. A heading that pages through time sits between 36px navy arrow circles — 20px on the
   Calendar and the Selector, 18px on a card page. A sheet: 18px title, left; quiet line; ✕ circle.
4. **Colour by meaning only** (§3). Ask of each colour: *what does it mean?* If the answer is "nothing", it is paper.
5. **Shape by role only** (§4). Ask of each round thing: *is it a button?*
6. **States from §6**, never new ones. A new state is a decision: write it into §6 first. **A pop-up takes the
   recipe in §6.1 by loading `shared-cards.css` (Satin's block) — it has no rules of its own.**
7. **No box inside a tinted thing.**
8. **Run the five checks** (§10) at 375px and 320px, ×1 and ×1.3, and 667px tall. Fix, re-run.
9. **Compare** today's and Satin's side by side, the whole screen and the box heights, **the colour share**
   (`colour-share.mjs`), **every bar stuck** (§6.10) and **the residue survey** (`satin-residue.js`) — and **Satin must
   be the obvious improvement** (the owner, 9 Dec 2026). Measured both ways, per state: no colour that MEANT something gone
   grey (a Saturday's rate, a matched row), no information gone (a status chip), as many days or rows in view, no
   target smaller, no new "…", and axe no worse — a failure today's has is one Satin fixes, not inherits. A page
   longer than today's says what the length buys (Settings: the page's name and the answer at the top, and every
   control reaching 44px where today's 24px ? fails WCAG's target size).
10. **Dress, never rewrite what the page writes.** Satin moves a page's elements; a page that later rewrites one with
   `textContent` deletes whatever Satin put inside it. So nothing goes INSIDE an element the page writes words into:
   a section's datum chips are the hint's neighbours in one line element (`.sp-hintline`, in the markup), never its children —
   inside it, Settings' "✓ Saved" was deleted the moment the saved address was written.
11. **Write** the decision into `experiments/livery/README.md`'s table and any new rule into this file, in the same commit.

---

## 12. Decided against — don't reopen without the owner

| Idea | Why not |
|---|---|
| The Matt finish | "isn't any better… change for changes sake" — merged and reverted, 6 Dec 2026 |
| Words that jump around a cell | the owner reads a week's kinds straight across: one line for every kind's word |
| The member's name in the masthead | "the name in the masthead is bad" |
| A floating Today button / Today as the bar's loudest | the least-used button was the most prominent; Today is a pin, first in the bar |
| A date line under the app's name | today's ring on the month already says it |
| Stretching the sheet down to the bar on a short month | "not a good idea" |
| A hero figure for Remaining leave | four equal figures, as today |
| A tile behind a card's emoji | owner decision (live and Satin): only a *page* is a tile — **except** a section that shows a status, whose tile is that status (Settings, Operations and Pay; §3.4 rule 7, owner 9 Dec 2026) |
| An outlined ring for the ? and the open/close | today's mark — it read as legacy on a Satin page (owner, 9 Dec 2026); the helper key is filled (§4.2) |
| Gold for "ready to save" | gold is now; a changing day takes its new kind's tint |
| OKLCH colour mixing | it swung hues; OKLAB keeps them |
| A page tile in the Calendar's masthead | owner, 8 Dec 2026: "the calendar's header should not get a page tile" — the Calendar is home; its logo opens About |

---

## 13. Not yet designed

So nobody assumes it is:
- **Pages:** none left: Operations (§6.9) and the Link Designer (§6.11) were designed on 9 Dec 2026.
- **Print, checked by machine only:** Satin's paper (§6.12) was measured as Chromium PDFs; Safari's print and an iPhone's
  AirPrint have not been tried, nor a real station printer (greyscale was rendered, not printed).
  (Desktop was here until v28.63: §8, Larger screens.)
- **A computer, checked by machine only:** the large-screen layout (§8) is photographed at 1024, 1366 and 1920 and its
  pop-ups read for residue and dead space (`popups.spec.mjs` with `DESK=1`); nobody has used it on a real Windows PC,
  where the emoji set (§8) is the part a Linux browser cannot show.
- **Checked by machine only:** iPhone Safari's engine runs the real-app Satin tests on every branch in CI, but nobody
  has looked at Satin on a real iPhone; VoiceOver and TalkBack are unchecked.
- **Real people doing real tasks** — the recommended next check.
