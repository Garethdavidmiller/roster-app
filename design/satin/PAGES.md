# Satin, page by page — what only one page has

The other half of [the design guide](SATIN_DESIGN_LANGUAGE.md). **Read it when you change one of these pages**: the parts below are drawn there and nowhere
else. Everything a page shares with the rest (its frame, head, sections, acts, pop-ups, states, sizes) is the guide's, and every § here is a section
of the guide. A part a second page wants is no longer one page's: its rule moves to the guide.

| Page | Its own style sheets | Guide |
|---|---|---|
| Calendar | `index*.css` | below (its loading with it), §4.1 (a day's corner), §6.8 (the launch), §8 (computers) |
| Links Selector | `links-selector.css`, over the Calendar's | §6.4 |
| Admin | `admin*.css` | §6.0, §6.2 |
| Pay Calculator | `paycalc*.css` | §6.7 |
| Operations | `operations*.css` | §6.9 |
| Settings | `settings.css` | §6.2 |
| New CEA Link | `newlink.css` | §6.5 |
| the guides | `guide-shell.css` and one each | §6.3 |

## Calendar

**"Your Period in Numbers"** (`calendar-period-sheet.js`; its place is the owner's, 27 Dec 2026) is one sheet of numbers, in reading order:

- **The answer**, straight on the sheet with no box: what the hours are, then the hours at 30px navy with the days they are over beside them, and
  on the payslip being worked now a line for what is behind you.
- **One bar in parts** (§6.16), 10px, and the **count tiles** that are its key (§3.3), only for the kinds there were, each as wide as its word.
- **What the hours leave out** in one quiet line under the tiles, and Christmas leave the same way.
- **A row a week**, or a payslip in the tax year: a table of days and hours, "This week" in gold beside its dates.
- **The tabs** over it are paydays, never "this" and "last"; it opens on the payslip of the day tapped.

**The skeleton is the sheet about to arrive**: one paper sheet under the masthead with its 24px corners; the month's two arrow circles and its
heading, the name row, the seven day letters, and 70px cells 4px apart (3px under 360px). Its ghosts are a breath of navy (7%), pulsing. The
month lands where the skeleton drew it: `e2e/satin-calendar.spec.js` → "the Satin skeleton is the sheet about to arrive".

**A month the Calendar cannot show yet is drawn, withheld** (owner, 11 Dec 2026). While it checks the member's access ("Checking…"), or when it
could not ("Couldn't check"), the grid is the month's own shape as ghosts (3.5% navy in a 9% edge), the days outside the month quieter, and over
its middle a 300px card holding the message, its emoji in a 48px tile. Checking, a short bar travels along the card's foot; could not, the tiles
turn the sunken grey and "Try again" is the full-width navy act: the whole screen waits on it (§0.1). The ghost is `aria-hidden` and holds no day, so
nothing can be read or pressed through it (`calendar-renderer.js` → `buildGhostMonth`). **Team View's week waits and fails on the same card**,
over a line for everybody in the grade (25 Dec 2026; `withheldWords`, `calendar-data-state.js`).

**The Daily Huddle** is a sheet from the foot over the dimmed page, a little of the page left showing; a line and a button is a short sheet. Its head:
the document's tile, "Daily Huddle", the day it is for as the quiet line ("Wednesday 10 February 2027"), the ✕ circle, a hairline. Section titles navy
with a hairline above; the table a rounded thing with a sunken heading row, read at 14px; it scrolls inside itself, never squeezes, and its job column
stays put.

**Its front door** is the sign-in door (§6.1), and one quiet sentence under its head saying what signing in gives you (`.sp-door-lead`; owner, 10 Dec
2026). No other page's door has it. **With nobody chosen** (Other Staff) it is the door's sheet: the 👋 tile, the question, then the name field that
answers it, a form's width on a computer.

## Settings

**A new section joins three places, or the page never speaks for it**: `settings-status.js` (its place in `CARD_ORDER`, its words in
`TODO_LABEL`, and what each state means), its card's module, which tells the page how it stands through **`reportSetting(id, state, chip, tone)`**
(`settings-app.js`), and one of the groups: *Your account* follows you to every phone, *Your data* is what this browser holds, *This device* is this
phone alone. The `tone` colours the pill **and** the section's tile; nobody colours either by hand.

The answer at the top is a tile in its meaning's tint (orange to finish, green all set) with each thing to
finish a 44px row and its ›; on a computer those are 36px pills after their count, paper ringed in the summary's orange. Three groups
are quiet labels on the sheet; the install steps are numbered in 7px chips. **Notifications names each kind in plain words**, 13px, one after
another, its emoji drawn from the kind's `data-e` (owner, 27 Dec 2026: not pills, which looked like switches). **Password holds its three boxes, their notes and Show passwords in one sunken tile**, the Save
and Cancel outside it, as every form's acts are; a help line stands **6px under its own field and 16px over the next one's name**.
The work email's address and its `@chilternrailways.co.uk` are **one field** wherever both fit (a 390px phone, not 384), in one weight, and the line
that explains it is a note tile.

## Admin

**Admin's many-days panel opens folded, on every screen** (owner, 20 Dec 2026): one 48px row, its title a button with a ▾, one press
either way, and **a day ticked in the week opens it**, because the tick is its first step; the ticked day stays under the finger. It is folded in the MARKUP, so a phone's
week does not jump when the script folds it.

**The year's leave** (Record Annual Leave) is the leave panel's card: four EQUAL figures in the panel's order — Taken · Booked ·
Remaining · Allowance — Remaining in leave's ink, at 24px, each word on one line, hairline dividers short of the edges, 63px tall.
No headline figure and no bar (§12).

**Leaving a week with changes not saved** asks the question every page asks (§0.2), never a bar: "Keep editing" first and focused, "Discard changes"
red. While a save is on its way it says "Still saving" and moves on by itself.

## Links Selector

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

## New CEA Link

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
| A pack file opened (the PDF viewer) | a **sheet from the foot**, as the Daily Huddle (Calendar, above): the name at 18px, its details the quiet line, the ✕ and the zoom quiet 36px circles (the ✕ above the +), the pages on the sunken ground with a hairline |
| Signed out, or not for you | the door's head with **this page's tile and name** (🔁, New CEA Link) |

Held by `e2e/satin-pages.spec.js` → "New CEA Link": every stop has a ring, axe finds nothing in its states, and the stuck strip spans
the sheet; and by `e2e/newlink.spec.js` → "the weeks" and "the days of the week follow".

## Pay Calculator

Admin's recipe whole, its head "Pay Calculator" (§6.2); what only Pay has is in its own files (owner, 9, 10 and 19 Dec 2026).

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

## Operations

Admin's recipe (§6.2), and nothing invented: every part of Operations takes a part another page already has (owner, 9 and 11 Dec 2026). Each part is
drawn whole in the file named for it (`operations.css` names the six).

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
