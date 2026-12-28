# A11Y_BASELINE.md — accessibility gate baseline

*Not version-stamped; not a runtime asset. Every finding recorded here is fixed: this is the gate's baseline and the rule
each finding left behind. Each fix's story is in git.*

`e2e/axe.spec.js` runs the [axe-core](https://github.com/dequelabs/axe-core) engine against the fully-rendered states of
every page (WCAG 2.0 to 2.2, A + AA). Run it with **`npm run test:a11y`** (chromium). It is also part of
`npm run test:e2e`, so the `smoke` job in `.github/workflows/e2e.yml` runs it on every branch and pull request, on Desktop
Chrome and Pixel 5: **green and blocking** — a new WCAG A/AA violation fails.

**It is a floor.** axe catches the machine-checkable third of real issues (labels, names, contrast, ARIA, duplicate ids).
**A green scan is a statement about the state that was scanned, not about the page.** A surface that appears only under a
condition — a bank holiday, an error, a populated list, an armed button, a phone width — is unscanned until a test drives it
there. So drive the conditional state, and suppress a notice by its real key: axe does not flag what sits behind an open
dialog.

## Still open — a manual screen-reader pass

Somebody driving the app with VoiceOver or TalkBack and listening to it: reading ORDER, whether announcements arrive at a
useful moment, whether a live region interrupts something, whether the app is usable by ear at all. It needs a person and a
device.

**What it must listen for, by name.** A live region held at `display: none` is not in the accessibility tree, and screen
readers differ on whether it speaks when it is switched on. axe cannot tell.

- **The sign-in and set-password error boxes.** `.login-error` stays hidden until it gains `.visible`, so the live region is
  its always-rendered parent, and the box is shown before its words are written (`showError` in `login-overlay.js`, `setError`
  in `password-force.js`). On an iPhone and on an Android phone, type a wrong password and confirm that "Password not
  recognised…" is read out.
- **Admin's and Operations' status lines.** `.feedback`, `.list-feedback` and `.huddle-filename` are live regions held at
  `display: none` until a class shows them. Listen for one of each: a Change a Shift save, a deletion from Saved Changes and a
  chosen upload file.

## The rules each finding left behind

### 1. `nested-interactive`

A collapsible card's header may hold a real `?` button, so `initCardCollapse` (card-collapse.js) makes the **chevron/arrow**
the focusable toggle (`role="button"` + `aria-expanded`/`aria-controls` + an `aria-label` from the card heading) and leaves the
header **non-interactive**, with a mouse-only click convenience that ignores clicks on any nested control. With no chevron, the
header is the toggle.

### 2. `color-contrast`

- **Darken the token just enough to clear AA while keeping the hue**; where white text cannot clear, use a darker text token on
  the tint (`--orange-text`, `--al-text`, `--rdw-text` in `shared.css`; the Pay Calculator's bank holiday rate badges and
  Admin's leave banner use `--al-text`) and let the tint and border keep the badge's identity.
- **Never `opacity`** to mute text — it cannot meet AA. When a badge fails, look for an **ancestor `opacity`** before
  recolouring it: axe composites it, and no colour choice survives.
- **Documented exclusion:** the calendar's faint **other-month day numbers** are `aria-hidden` decorative context (the "not this month" cue), so they are `.exclude('.other-month')`d in the calendar
  scan. The **Links Selector**'s scans take the same one.
- A focus ring inside an `overflow: hidden` pill is drawn inside the button (`outline-offset: -2px`), or it is clipped.

### Fades the scan cannot see — the roster review table

axe reports nothing for a row plainly washed out by `opacity`, so `faded()` in `e2e/axe.spec.js` checks the MECHANISM: no element
in the roster review may sit under a fractional opacity, bar two exemptions that are both WCAG 1.4.3's inactive-component case — a
natively `disabled` control (exempted by that property, not by selector) and `.roster-blocked .roster-tick`, which **stays at
`opacity: .35`** because clicks on a refused section's tick are returned early. **A SKIPPED row gets no exemption**: its content is
what the admin re-reads before changing their mind. The dims
note an editor needs is in `operations-roster.css`.

### Emoji and screen readers

**The convention:** an emoji that duplicates adjacent text is `aria-hidden` (shift badges wrap the glyph); an emoji that is the sole
label of a control or marker carries an accessible name (every emoji-only button has an `aria-label`; the calendar day cell's
`aria-label` carries payday/cut-off, so the CSS `::before` markers are decorative). A marker conveyed by emoji + `title` alone is not
announced reliably: the Change a Shift per-day badge (`renderWeekGrid`, `admin-week-editor.js`) is
`role="img" aria-label="<title>"`.

**Transient status glyphs** go through `setStatus(el, '✓ Settings saved')` (`status-text.js`), which puts the glyph in an
`aria-hidden` span, so the announcement is the sentence and nothing else. axe has no rule for a decorative glyph that was not hidden,
so `status-glyph-parity.test.mjs` holds it in the three shapes it can break (markup, `textContent`, `innerHTML`). **Buttons are
deliberately excluded:** `✓ Resolve` is a stable accessible NAME, announced once on focus; if it is taken on, it is its own pass with
its own test surface.

**An arrow that only points the way** ("Sign in →") is drawn, never read: `setArrowLabel` (status-text.js), or an `aria-hidden` span.
**☰ in running words** is `role="img" aria-label="Menu"`, or it is read as "trigram for heaven" (`e2e/screen-reader.spec.js`).

### `label-content-name-mismatch` — WCAG 2.5.3, *Label in Name*

A control whose accessible name does not contain its visible text fails somebody driving a phone by voice, who says what they see. The
owner chose fixing over a waiver (3 Nov 2026).

**axe matches WORDS, in order and side by side.** It splits both strings into words (case folded, emoji and punctuation dropped, a
bracketed aside removed) and passes only when the visible words are one unbroken run inside the name's. So "Prev" is not in "Previous
month". Three ways to fix one; reach for the first:

- **Build the name from the strings the control shows** (`dayCellParts` feeds both the calendar cell and `dayCellName`).
- **Let the name come from the content**, and put what only an icon said in a visually hidden phrase at the end (the Pay Calculator's
  calendar rows).
- **Lead with the visible word** where the name is a fixed string: "AL — view annual leave balance", "Confirm delete 2
  selected changes".

**Check the MARKUP, not only the name.** Adjacent spans with no space between them read as one word ("Leave3 days") that no name can
contain; a space between spans in a flex row is not rendered and makes the text say what the screen does. Ask axe's own functions inside
the page when reading the rule says it should already pass.

The scan sees four kinds of calendar day; `calendar-renderer.test.mjs` → "a day cell's name contains what it shows" walks every badge.

### `scrollable-region-focusable`

`#gradeTabPanel` (Team view) scrolls sideways below desktop width, so it is a tab stop (`tabindex="0"`) with an inset focus ring, and the
page's arrow shortcut leaves the focused panel's ← → alone (`e2e/calendar-team-view.spec.js` → "→ on the focused team week table scrolls
it").

### What the audit of 22 Dec 2026 found that axe cannot see

Held by `e2e/accessibility.spec.js` unless said:

- **A text box's edge** is 3:1: `--field-border` is `--border-control` (1.4.11).
- **A two-tap delete waits until answered or left**, and is spoken — never a few seconds' timeout (`two-tap.js`; 2.2.1;
  `two-tap.test.mjs`).
- **A refused box says why** when a reader comes back to it: `markFault` (status-text.js; 3.3.1).
- **Headings**: a card's title sits under its page's own title and its group (`aria-level="3"`, `card-header-parity.test.mjs`); signed out,
  one top-level `main`.
- **At 400% zoom** pinned bars may not fill the window, and a pinned row may not cover the focused control (1.4.10, 2.4.11).
- **A press shows on an iPhone** too (`shared-cards.css`; `e2e/press.spec.js`).

**Kept, by the owner's choice: Team Week View's long names end in "…" on a phone** (below 768px; 1.4.12). An audit wrapped them and the
owner put them back (23 Dec 2026): do not reopen it without asking them. A screen reader hears the whole name. Also kept: a chosen state's
pale fill on a card is under 3:1, and always carries a second mark (SATIN_DESIGN_LANGUAGE.md).

### What the audit of 28 Dec 2026 found that axe cannot see

- **The page behind an open dialog** is `inert` (`.claude/rules/nav-drawer.md`), or a swipe past the dialog's end reads it.
- **An arrow that turns the page says where it got to**: Admin's week, Pay's payslip (4.1.3; `e2e/screen-reader.spec.js`).
- **One save, said once**: the place holding Undo speaks, the other is `aria-live="off"` (admin-feedback.js).
- **A name on a plain `<span>` is ignored**: hidden WORDS instead (`getShiftBadge`). **A table says what it is a table of.**

## Guarded by convention, not by the gate

**`aria-expanded` must follow a programmatically-opened card.** A coordinator that opens a collapsible card or disclosure by adding `.open`
directly must update the control's ARIA state too, or it reports `aria-expanded="false"` until its first manual toggle. The paths:
`admin-app.js` via `openCollapsibleCard(body, chevron)`, `paycalc-settings.js setSettingsCardOpen`, and `setDisclosure(btnId, bodyId, open,
…)` in `paycalc-disclosures.js`.

## Waived rules

No blanket rule waivers, and one element exclusion (`.other-month`, #2). When accepting anything else, add a `GLOBAL_WAIVERS` entry or a
page `exclude` in `axe.spec.js` **with a one-line reason**, and record it here.
