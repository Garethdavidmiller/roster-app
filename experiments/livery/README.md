# Livery — a design direction for the Calendar

*A prototype, not the app.* Started 5 December 2026 at the owner's request ("A and B together, with a
high amount of aesthetic polish and aesthetic consistency"). Nothing here is served: `experiments/` is
outside Firebase Hosting, ESLint and the type-check. It is refined gradually, and **any part of it reaches
staff only as an ordinary release, on the owner's word.**

A livery is a train's colour scheme. This one gives the roster its own.

> **Satin's rules are in [`SATIN_DESIGN_LANGUAGE.md`](SATIN_DESIGN_LANGUAGE.md)** — colour, shape, type, states, touch,
> heights, larger text, words, the checks, and what was decided against. Read it before changing any Satin screen;
> the table below is the history of how each rule was reached.

## Run it

```bash
npx playwright test --config=experiments/livery/playwright.config.mjs --trace off
# LIVERY_CHROMIUM=/path/to/chromium if Playwright cannot find its own browser
```

It boots the real Calendar on the dev server, as the e2e suite does (stubbed Firebase, a fixed member,
the clock at Wednesday 10 February 2027), lays the three stylesheets over it, and writes into `out/`:

- `ab-month-{today,ab}-375.png`, `ab-team-{today,ab}-375.png`: the Calendar and Team Week View, as
  they are and as Livery
- `measurements.json`: the figures the analysis below quotes

`out/` is gitignored: the pictures show colleagues' names beside their shifts. **Days 22–27 February
are EXAMPLE days**, rewritten in the page so every colour shows. Everything else is the real roster.

| File | What it is |
|---|---|
| `livery-month.css` | **A**, "Colour is the shift": the month grid (`body.shiftfill`); the **Gloss** finish |
| `livery-team.css` | Team Week View (`body.team2`) |
| `livery-craft.css` | **B**, the material: canvas, cards, enamel on every filled control (`body.craft`) |
| `livery-pages.css` | Livery across the other pages: Admin, Pay, Settings, Trains, Operations (`body.livery`) |
| `render.spec.mjs` | Boots the Calendar, rebuilds the cells' insides as Livery would, measures, screenshots |
| `livery-month-satin.css`, `livery-month-matt.css` | The two quieter month finishes (below) |
| `finishes.spec.mjs` | The month in all four looks, side by side |
| `pages.spec.mjs` | Each other page, as it is and as Livery (`out/page-<name>-{today,livery}.png`); `LIVERY_PAGES` and `LIVERY_MODES` narrow it |

The spec rebuilds each cell in the browser (`dress`, `teamTiles`). A real build would emit that markup
from `calendar-renderer.js` and `calendar-team-view.js` instead.

## The design, in four rules

1. **Colour is the shift.** A day is filled with its shift's colour: Early the bright amber with navy
   words (the one LIGHT fill, the day's start), Late blue, Night near-black, so the colours darken with
   the day. Spare purple, Rest Day Working raspberry, leave teal, Absent grey, Other green: every one an
   existing app token, so the colour meanings are unchanged. **Rest is plain paper**: the working days
   are the pattern, and rest is the space between them.
2. **The times are the cell.** Start over finish, equal-width digits. A day with no times names itself
   ("Spare", "AL", "Absent", "Train"). The shift's emoji survives as a small corner mark, as the
   cue that needs no colour.
3. **The same colours, at two volumes.** The month is all yours, so it is solid. Team Week View is
   mostly other people, so they are SOFT tints and only **your row** is solid, with a gold dot by your
   name. Today is a gold ring in the month and a gold band down the Team column.
4. **One material.** Every filled thing (a day, a button, a tab, the today pill) wears the same enamel:
   a faint light at the top, a darker foot, a fine highlight. Cards sit on a lit navy canvas like card
   stock. Tokens only, Inter only, nothing moves position.

## Three finishes for the month: Gloss, Satin, Matt

A livery is paint, so the month's variations are named after paint finishes. All three share the
page's material (`livery-craft.css`); only the day cells differ. `finishes.spec.mjs` draws the four
side by side (`out/finishes.png`), quietest to boldest:

| Finish | File | The cell |
|---|---|---|
| **Matt** | `livery-month-matt.css` (`body.matt`) | **The current cell**, with its tint, badge, capital word and two-line time, and only the three FAULTS fixed: today keeps its shift colour inside a gold ring (no gold fill), a rest day is quiet paper with an outlined badge (no black pill), and today's date is a navy pill. |
| **Satin** | `livery-month-satin.css` (`body.satin`) | **Soft tints with dark words, and the words back.** The kind of day in its own colour ("Early", "Late"), the start time in navy and the finish beneath; rest says "Rest" small and light; today as Gloss. Made after the first colleague feedback. |
| **Gloss Refined** | `livery-month-refined.css` (`body.glossr`) | **Gloss kept bold, made calm** (6 Dec 2026, after Matt was reverted as "change for change's sake"): one paint card (every colour the token with a share of navy, mixed in OKLAB; Early a honey amber), a lacquer instead of a shine, the words back, every kind of day's word on ONE line under the date ("Early", "Rest", "AL": owner, so a week reads straight across as today's badges do), even 13px semibold times. Lowest text contrast 5.4:1. |
| **Gloss** | `livery-month.css` (`body.shiftfill`) | **Solid colour, white times**, the words gone: the first Livery month. Judged "too in my face" by the first colleague who saw it. |

**Even** is a modifier on Satin or Gloss (`livery-month-even.css`, `body.even`): the start and the
finish at ONE size, weight and colour, so a day reads as one span ("06:20 to 13:35") rather than a
headline with a footnote. **Satin Even** sets both at 12px, **Gloss Even** at 13px, all bold. Asked for
on 6 Dec 2026; `out/finishes-even.png` sets each beside its original.

Every finish keeps the colour meanings and today's gold ring. They differ only in how LOUD the month is.

### Choosing a finish: measured, 6 Dec 2026 (`finishes.spec.mjs` logs it)

| At 375px | Current / Matt | Satin | Satin Even | Gloss | Gloss Even |
|---|---|---|---|---|---|
| The day's word | **7px** (the badge) | 10px | 10px | none | none |
| Start / finish | 11 / 11px | 13 / 11px | 12 / 12px | 14 / 11px | 13 / 13px |
| Lowest text contrast | AA | **4.63** (a coloured word on its tint, likely Late) | 4.63 | 5.17 | 5.17 |

The same run writes `cvd-<deutan|protan|tritan>-<finish>.png` through the standard simulation
matrices. Under red-green colour blindness Gloss's leave, Spare and Late fills become similar blues, and
with no words only the corner emoji tells them apart. Satin's tints fade, but its WORDS carry the day.

**The recommendation, not yet tested on staff:** **Satin Even** as the destination (calm, the words back
and larger than today's 7px, both times clear, safe for colour-blind readers, matching Team Week View's
tints), with **Matt** as a first, stylesheet-only step (today keeps its shift inside a gold ring; rest
is quiet). Gloss is the most striking, but the wrong default: loudest in daily use, weakest for
colour-blind readers, and already declined once. **Before building Satin:** darken Late's word ink for
contrast, and test it on four or five colleagues of mixed ages, on their own phones, early in the
morning. **Matt changes the gold-filled today cell, a long-standing convention: the owner's call.**

**Team Week View with Matt** needs nothing more: it already keeps today's shift colours (gold BORDERS down
the column) and draws rest as a quiet "–". The one optional detail (`livery-team-matt.css`,
`teammatt.spec.mjs`): today's heading becomes a navy band like its neighbours, with the date in a pill. On
the navy heading the pill is GOLD with navy digits (a navy pill would vanish there): the month's
navy-and-gold pill, reversed for its ground.

## Livery across the app

The other pages are mostly forms, so they take no new layout and no new content. They take the same
four things the Calendar does, and nothing more. **A page never needs a design of its own; it inherits
these.**

1. **The material.** The lit canvas; every card as card stock (a fine light along its top, a hairline
   edge, a soft floating shadow); a card's header a shade warmer than its body, like a lid; every
   enabled filled control in the enamel (Save, Set password, Upload, the week arrows, a chosen tab, the
   page badge, Pay's take-home bar). A **disabled** control stays flat: it is not a thing you can press.
2. **The livery stripe.** A 4px band of the PAGE'S OWN COLOUR along the top of every card, tapering
   into its corners: Admin gold, Pay green, Settings indigo, Trains raspberry, Operations orange. The
   colours already exist (`--page-accent`, declared once per page) and until now showed only on a
   chosen control. A train's livery says which service you are on; so does this.
3. **Colour is meaning, everywhere.** A shift anywhere in the app is the month's colour: Admin's
   base-roster badges become small tiles, Early in amber with navy words, a rest day as paper. Today is
   gold ROUND, never gold filled: Admin's today row keeps its ground and wears the ring.
4. **One hierarchy.** A group's name on the navy is a gold eyebrow with a hairline running to the edge
   (Settings' "Your account", Operations' "Publish"): the month card's week eyebrow, on the canvas.

**Open:** the stripe uses the page colour as decoration as well as for a choice. The current rule says
the page colour goes on "what you have CHOSEN" (css-tokens.md), and the owner declined a coloured tile
behind card emoji. The stripe is a new use of it, to be decided on its own.

## Decisions so far

| Date | Decision |
|---|---|
| 5 Dec 2026 | The hero-number treatment (a 64px "days left") was **rejected**: "looks weird and the card very tall". |
| 5 Dec 2026 | Of three dramatic directions (A colour, B craft, C a week timeline), **A** was prototyped first, then **A + B together**. C is not pursued. |
| 5 Dec 2026 | Team Week View: the first, all-solid version was **too tall** and then judged **less clear than today's**. It was rethought as calm tints, your row solid, stripes across, today a band. |
| 5 Dec 2026 | Team tiles: start and finish **balanced** at 11 and 10px (were 11 and 9) without raising the row. |
| 6 Dec 2026 | The "Today · Wednesday…" line at the top of the page and the masthead's short gold rule were **removed**. |
| 6 Dec 2026 | **First colleague feedback on the month** (shown the prototype): prefers the current look; does not like "the writing" on the new one; the colours are "too in my face". It confirms two risks this README names: solid amber is loud, and the words are gone. Next: a quieter month (tinted cells with dark text, as Team Week View's colleagues, and the words back), keeping today's ring, the quiet rest days and the aligned times. Colleague not named, per the repo's rule. |
| 6 Dec 2026 | **Matt shipped to the real app (v28.29)**, with Team Week View's one Matt detail: rest days are quiet paper with an outlined badge; today keeps its shift colour, wears a gold ring and a navy date pill; Team Week View's today heading is a navy band with a gold date pill. Stylesheet only (`index.css`, `index-layouts.css`, `index-team.css`, `index-print.css`). `realapp.spec.mjs` renders the real app for comparison. |
| 6 Dec 2026 | **Matt polished (same release)**: today's gold ring is never wider than the gap between days (2px on a phone, 3px elsewhere), because a wider one painted over its neighbours' edges; today's own edge turns to a hairline of the card instead of a second shadow. Rest loses its outlined chip (it read as a ghost button) and its 🏠 goes grey; the word REST stays. Keyboard focus sits outside the ring. `polish.spec.mjs` holds the variants compared. |
| 6 Dec 2026 | **Matt REVERTED (v28.30), the same day it went live.** Owner, seeing it in the real app: "It isn't any better than what we had. Change for change's sake." The month and Team Week View are back to v28.28 exactly; the Matt stylesheets and specs stay here as a record. Lesson: a finish that only QUIETENS the current design does not earn a change on its own. The next candidate (Satin) has to be thought through for what it makes BETTER for the reader, not only how it looks. |
| 6 Dec 2026 | Satin judged a sideways step (pale tints lose the pattern the current month already shows). Owner: **"Livery is a design leap forward. It may just need refinement"** — Matt and Satin were half-steps, and only Gloss changes what the month IS. So the direction is **Gloss Refined**, answering the two things said of Gloss (too loud; the writing gone) without diluting it. Next: show it to the colleague who disliked Gloss, and three or four more, on their own phones. |
| 6 Dec 2026 | **Three colleagues preferred Satin.** The owner's worry: how it sits on the page, and how the whole design language would evolve with it. So the CALENDAR PAGE was rethought in Satin's language (`livery-page-satin.css`, `satinpage.spec.mjs`): ONE light sheet under the navy header instead of three floating cards; four colour rules — a TINT is a meaning (a kind of day, a page to go to), solid NAVY is an action (the month arrows, now beside the month), GOLD is now (Today, today's ring), blank PAPER is nothing (rest: no fill, but a day's grey outline — owner, "rest days should have an outline like the other days"); your name as the page's title with Today beside it; the four pages as tiles in their own colours. At 375px the whole month AND its key fit the first screen. Late's word darkened (5.94:1 lowest). |
| 6 Dec 2026 | **The masthead joins the sheet** (owner: rethink the burger, the masthead, the logo if need be — "unmistakably one continuous design"). Three shapes, one meaning each, top to bottom: a CIRCLE is a control (the menu in a glass circle; the month arrows), a PILL is a state (Today), a rounded SQUARE is a thing (the logo tile; the days). The name moves left, beside the menu, so one edge runs from the app's name to yours to the month; "Marylebone" in white, "Roster" a step back. (A date line under it, with the gold dot of now, was tried and dropped: owner, "doesn't need today's date when we can see it highlighted on the calendar".) The ☰ character is replaced by a drawn mark (it rendered at a different weight per platform). The logo is KEPT — the app's home-screen icon — and framed as a tile instead of ringed. Under 360px the day emoji give way (the word names the day) before anything touches an edge. |
| 6 Dec 2026 | **The bottom bar** (owner: "the name dropdown is in the hardest place to reach with one hand"). The FREQUENT controls move, not the name: Team, AL, Today, Admin and Pay sit in a navy bar along the foot (`body.spbar`), so the light sheet is held between two navy frames; Today is a raised gold circle in the middle, the spot a right and a left thumb reach equally. The name stays at the top as the page's title — read every time, changed rarely. Open question for the owner: how often do ordinary staff switch names? If often, the picker joins the bar. |
| 6 Dec 2026 | **The name moves into the month's heading** (`body.spsub`; owner: "a lot of white space to the right of the name picker… what about the masthead?"). Tried first and DROPPED: the name in the masthead (owner: "the name in the masthead is bad") and the sheet's paper stretched down to the bar ("not a good idea"). Now the month's subtitle reads "G. Miller ▾ · CEA Weeks 14–18": the name a tinted chip sized to the name, beside the week it belongs to; the masthead stays "Marylebone Roster"; the sheet opens on the month; the month arrows a size down and flat (swiping is the main way); the sheet ends with the key. |
| 6 Dec 2026 | **The drawer in Satin's language** (`livery-nav-satin.css`, `navpanel.spec.mjs`; owner: "how would the nav panel look in this format"). Today's drawer is nine full-width SOLID pills in nine colours on navy, the loudest thing in the app. Satin makes it a light sheet over the dimmed page, rounded on its open edge; each page a row whose TILE wears its tint (the colour kept, the shout gone); where you are ringed in gold with "You are here" (gold = now, as today's day); the close button and the bell quiet circles (a circle = a control); hairlines between the zones. The footer's initials keep each person's own colour (the existing rule). `satin-dress.mjs` now builds the Satin Calendar for both specs. |
| 6 Dec 2026 | **Today only when away** (owner: the raised gold Today "is the most prominent button despite it probably being the least used"). The bar is four equal buttons (Team, AL, Admin, Pay); on today's month there is no Today button (the ring shows today); once you browse away, a small gold "Back to today" pill floats just above the bar, in the middle — in thumb reach, moving nothing. (Its first place, under the month heading, pushed the month down: owner, "I don't like the positioning".) A build shows or hides it as the month changes. Also: the drawer's document dates ("for Thu 11 Feb") were only missing because the test app holds no documents; the prototype fills sample dates and styles them quietly under each name. |
| 6 Dec 2026 | **Team Week View in Satin's language** (`livery-team-satin.css`, `teamsatin.spec.mjs`; owner: "show the team view in the satin format"). The same sheet, masthead and bar (Team's button reads "Month" there, as it does today). No navy band across the table's head; each shift the month's tint tile, small; rest a quiet outlined tile with its dash; today's date the navy pill with gold digits and two thin gold lines down its column (gold edges on every cell made a gold stripe); the week arrows the month's navy circles; the grades one segmented control (the chosen tab raised paper in a sunken track, so gold stays for now and navy for actions); your row's name in navy on a navy tint. Density then tuned (owner: "doesn't show as much on the screen"): 11px tile text as today's cells, tighter rows, one-line day heads ("Wed 10") and week title, the sheet running to the bar — now 24 people on the first screen at 375px against 21 today. |
| 6 Dec 2026 | **Today is a pin again** (owner: "still unsure about the today button, could just be a pin like now"). After a raised gold circle, a pill under the heading and a floating pill: 📍 Today is the first of five equal buttons in the bar, always there as now, its word in gold (gold = now), no larger than its neighbours. |
| 6 Dec 2026 | **One language: the seams closed** (owner: "needs to be a really polished cohesive design"). Side by side, the three screens disagreed in four places; each now has one rule (`livery-page-satin.css` → "ONE LANGUAGE"). SELECTED: a gold ring is where you are (today, this page); raised paper in a sunken track is the option you picked (grade tabs). HEADINGS: the month and the week are one structure — title at 20px between the navy arrow circles, a quiet line beneath. PICKERS: navy text and a chevron (your name lost its chip). PAGES: a page is a tile in its colour wherever it is named, in the menu on paper and in the bar on navy. Both sheets end rounded above the frame. |
| 6 Dec 2026 | **The day sheet in Satin's language** (`livery-day-satin.css`, `daysatin.spec.mjs`; owner: "how are the day detail cards now going to look?"). The page's paper rising from the foot instead of navy glass; read down one LEFT edge, as the drawer and masthead are (a centred date between two ✕-wide margins wrapped); the date the title, one quiet line beneath ("CEA Week 15 · G. Miller"); the tapped day's own TILE, large — its tint, edge and word, the times at 28px — wearing today's gold ring when it is today; "Today" a gold-ringed pill, payday and the rest grey pills; each action a NAVY button led by the tile of the page it opens, so "Who's on with me" is no longer a gold slab (gold = now); the ✕ a quiet circle. The sheet takes its kind from its own words, never the grid cell. A CHANGED day: a small navy "Changed" tag on the big tile, and under it the eyebrow and the pair — what it was (struck through) → what it is — as two small tiles of the month's kinds. Then COMPACTED (owner: "seems to be taking up more space than the existing day detail screen"), measured at 375px: "As rostered" and the pills share one line; a tighter tile (times 24px); the navy sheet's hairline and padding gone; 44px actions; a changed day shows ONE line — "Changed from the base roster" and what it WAS, struck through — since the tile already says what it is now (the hidden sentence still reads the whole change). Every Satin sheet is now no taller than today's: 282/275/259/214px against 295/288/295/217. |
| 6 Dec 2026 | **"Who's on with me" in Satin's language** (`livery-onwith-satin.css`, `onwith.spec.mjs`; owner: "a highly polished cohesive who's on with me satin screen"). No longer a recessed grey box inside the card: the HEAD of Team Week View's sheet. "On with G. Miller" is the title at 20px, the date its quiet line with your shift's tile beside it; each role a quiet label with a count pill; each colleague a row — name, their shift as the month's small tile (tint, edge, emoji, times), how long you overlap said quietly; rows spaced, not ruled, one hairline closing the card; "Hide" the sheet's quiet ✕ circle, its spoken name unchanged. 530px at 375px against today's 598 (a first draft, with a separate "Your shift" tile, stood 669 and was compacted). |
| 6 Dec 2026 | **The leave (AL) sheet in Satin's language** (`livery-al-satin.css`, `alsatin.spec.mjs`; owner: "the cohesive highly polished satin AL panel"). The day sheet's sibling: paper, read down the left edge, the ✕ a quiet circle; the heading the page's TILE (AL's teal, as in the bar and the menu) beside "Annual Leave", the name its quiet line; the year a CARD OF LEAVE'S TINT, its year between two small navy arrow circles, then the four figures equal, as now (no hero figure — dropped 5 Dec), Remaining in leave's ink and the low/none colours kept as ink; the Christmas line a quiet full-width line; "Record leave" and "Leave dates" navy buttons led by their pages' tiles (Admin's, leave's). 384px against today's 497. |
| 6 Dec 2026 | **The last seams** (owner: "are they all cohesive and highly polished?" — checked by laying all seven screens side by side, not asserted). Four disagreements, each now one rule: the heading's quiet line reads NAME then week everywhere ("G. Miller · CEA Week 15"); every sheet's title is 18px, left; THREE CORNERS only — 7px a chip in a list, 10px a tile, 14px a card (nine had crept in); every arrow is the 36px navy circle (the leave sheet's year arrows were 32). Open, by decision: the Calendar's sheet ends above the frame on a short month (stretching it was rejected). |
| 6 Dec 2026 | **Admin in Satin** (`livery-admin-satin.css`, `admin.spec.mjs`; owner: "a cohesive highly polished satin version of the admin page"). The Calendar's grammar, applied rather than adapted: the same masthead with Admin's TILE where the badge was (its word dropped at 375px, where it ellipsed the app's name; still the badge's name for a screen reader); ONE sheet, the four cards its sections under hairlines, titles 18px; the member as the sheet's first line, a picker in navy text; the week as the month's heading (20px between the 36px navy circles, "This week" in gold beneath, or "📍 Back to this week"); every day a 10px tile, its base shift the month's 7px chip, Rest outlined, today the gold ring; a day being changed takes the TINT OF WHAT IT IS BECOMING (gold no longer means "ready to save"), ticked-but-untyped a breath of navy; the type pills each their meaning's tint, solid when chosen (Admin's MEANING colours kept); Apply and Save the navy acts; the bulk bar's quick ticks one sunken track; no step number in a circle. Card emojis stay bare (owner: no tile behind a card emoji). 1,650px against 1,721 at 375px. |
| 6 Dec 2026 | **Admin: the cohesion pass** (owner: "it needs to be cohesive with the rest of the satin design and highly polished" — checked by laying Admin beside the month, Team and the day sheet). Seven seams closed: WHO moved into the week's quiet line as the month's name did ("G. Miller ▾ ● This week"; the sticky "Staff member" strip went — the preview above Save still names the member); TODAY drawn as everywhere else (gold ring, the date in the navy pill with gold digits; the word kept for a screen reader); Admin's masthead tile wears the menu's gold "you are here" ring; the frame measured to the Calendar's (the sheet had sat 18px lower and 12px narrower); "many days at once" a raised paper card, not a grey well, Apply full width as Save is; a saved day's tag the day sheet's navy "Changed" pill; column heads and shift times at Team's weights. At 320px the masthead tightens (16px name, 36px menu) rather than cutting the app's name. 1,586px against 1,721. |
| 6 Dec 2026 | **The UX pass** (owner: "is the UX good across Satin?", then "do the first step"). Measured with `satin-checks.mjs` (SATIN_CHECK: every control's hit area by elementFromPoint; SATIN_TEXT: Android-style text scaling, against today's app; SATIN_VH: a short phone). **Touch**: fourteen controls Satin had made smaller than 44px now reach 44 (logos, arrows, the month/week/name pickers, the grade tabs, the ✕s, Admin's quick ticks, Apply, the clock boxes); left as today by reason: Admin's 22px tick box (the day's name is the same target), the month's 40px-wide cells at 320px (seven columns), the sheets' drag handles (pointer-only, beside the ✕). **Managers**: Admin's week heading — dates, arrows, name — stays on screen while you scroll the week, only where the name can be changed (it needed `overflow: clip`, not `hidden`, on the card). **Larger text (×1.3)**: the month's cells now grow as today's do (times had been cut off — the words sat absolutely); the app's name wraps instead of ellipsing; Team's name column grows with its text (3 names cut, today 5); On-with's "how long together" drops under the name when narrow; the month's name line stacks and drops its dot. The normal-size month is byte-identical before and after. **Short phone (375×667)**: the whole month fits above the bar (today's needs a scroll); the sheets fit. |
| 6 Dec 2026 | **Admin's folded sections, and the detail pass** (owner: "the saved changes screen on admin, is that cohesive?" — it was not; nor were Leave and Absence). The three open sections now speak Satin: "Recording for" a quiet line, not a gold box; the year's leave the leave sheet's year card; a chosen range takes the colour of what it will become (leave's teal, absence's grey — each section re-points the picker's page colour); the picker's month headed between the navy circles, today the navy date pill; a saved change a 10px tile with its kind as a 7px chip and edit/delete as control circles; the list's month a picker, "All staff" a pill. Then **every corner, circle and type size on every Satin screen measured** (`SATIN_STYLE`): the ladder is now 7px chip · 10px tile · 12px button or field · 14px card · 24px sheet (plus the app's 6px tick box and 4px legend swatch); every control circle 36px, the masthead's menu 40. Fixed on the way: the ✕s and the bell (44px circles), two 9px tiles, the menu's 12px rows, the leave sheet's 16px year arrows and 32px action tiles, Admin's 700-weight arrows, and short type pills that a 44px minimum had turned into circles. |
| 6 Dec 2026 | **The height pass** (owner: "are some boxes overly tall? Like the issue we had in day detail?" — `SATIN_HEIGHTS`, every box against today's at 375px). Taller and fixed: the masthead (68px → 56, today's sub-page height, on every Satin page); Admin's folded sections (104–116px → 90–92, today 70–76: the hint now runs the full width under the title and its datum leads the hint's line instead of taking its own; the circles overhang the title row); the year's leave on Admin (88 → 65, today 63); Save (48 → 44); the menu's rows (48 → 44) and head (77 → 71); the key (75 → 65). Kept taller on purpose: Admin's folded headers by 14–16px (Satin's 18px titles and 36px controls — the page as a whole is 181px shorter than today's); "Recorded … dates" at 44px (today 36: a thumb's height); the Calendar's masthead 56 against today's 50 (every page's masthead is one height; today's Calendar then spends 120px on two rows of controls Satin does not have). Shorter than today already: the day, leave and On-with sheets, Admin's day rows (52/69), the bulk card, the month (812/826), Team's rows. |
| 6 Dec 2026 | **Admin's pickers and less common states** (owner: "do the pickers and less common states in admin… highly polished cohesive satin"; `adminstates.spec.mjs`, 16 scenes, today's and Satin's). Every sheet that opens is the day sheet's paper with an 18px title and the 36px ✕ circle; a list's chosen row is a breath of navy with a navy ✓ (gold is only now); the week picker is headed like the month, today the navy date pill, the chosen week a navy band; no box inside a tinted row — notes are quiet lines under a hairline, a warning carries ⚠ and the warning ink, the answer to a question is a pill in its meaning's colour; a pill that cannot be chosen is dashed and struck, never faded; an error is the error's tint, edge and ink; the receipt a green tile; the over-allowance question a sheet from the foot with an orange warning tile and a navy act; the unsaved question the frame's navy from the top; the recorded-leave year a segmented track. Two states are shown by the page's own class/style (over-allowance, unsaved) because reaching them needs a real overrun or a navigation. Touch: every control reaches 44 (the ✕ reaches down, Other's rows stand 12px apart). Known word debt: the Tips panel still says "the row turns gold" and "cream rows" — SATIN_DESIGN_LANGUAGE.md → Words. |
| 6 Dec 2026 | **The Tips words, approved** (owner: "Approve the Tips wording changes"). Change a Shift's three Tips lines that named today's colours (gold row, gold edge, cream rows) now say what Satin shows: the row takes the colour of what it will become; a ticked day is shaded lightly; a saved row shows **Saved** beside its date. They ship with Satin's colours, not before — the live words stay right for the live app. The prototype serves them through `admin-dress.mjs` → `SATIN_TIPS` (each replacement must find its line). SATIN_DESIGN_LANGUAGE.md → Words lists what the shipping release changes with them. |
| 6 Dec 2026 | **One recipe for every pop-up** (owner: "some of the pop up boxes look like legacy design and not satin… have you made a design for them?" — honestly, not yet: the Admin pass had given the pickers Satin's paper, title and ✕ and left their insides, and the Calendar's About, App Notices, notices, month jump, name list and questions were untouched). `livery-overlays-satin.css`, loaded by both pages, makes them one family (SATIN_DESIGN_LANGUAGE.md §6.1): paper over a 45% navy dim, the 18px title and one quiet line, the ✕ circle; a page's pop-up led by its tile (a notice: tile + "Trains · Posted …", the title full width beneath; About: the app's tile, then the page you are on as the menu draws it); lessons and links as rows with 32px icon tiles; a list's group label with a count pill; navy acts, quiet Cancel, red Delete. `overlays.spec.mjs` photographs eight pop-ups in both designs; Admin's picker/Tips rules moved into the shared file. Measured: no pop-up taller than today's except App Notices by 11px ("Read in full" is now a 36px button with a 44 reach, not a 20px text link); every control reaches 44; corners and circles only from the ladder (the photo's ⤢ became a tile). |
| 6 Dec 2026 | **The editing messages** (owner: "what about various error or change boxes when editing in admin?"). Eleven more states photographed in both designs (`adminstates.spec.mjs`: updating, removing, save-error, receipt-open, bulk-applied, other-rdw, leave-preview, leave-recorded, over-allowance card and folded, deleted). Five were already Satin from earlier passes; six were today's look and now take a row of §6's table (SATIN_DESIGN_LANGUAGE.md §6.0): a day being removed is paper edged in the error colour; "paid as RDW" is a ⚠ quiet line, not an amber block; a range's preview is its kind's quiet-tint tile; low/over-allowance figures and the "N over allowance" note take the warning/error inks and pill; the deleted receipt sits 16px in. A fault found on the way: the over-allowance note's `display` overrode its `hidden`, so it showed on every year — fixed with `:not([hidden])`. The leave stub needed 50 weekdays to go over (leave on a rest day costs nothing). Touch and style checks: only the known exemptions (tick boxes, the week label when stuck). |
| 6 Dec 2026 | **Sign-in and the viewers** (owner: "make sure everything is highly polished and cohesive with the rest of satin, then do the same with what remains among pop-ups: the sign-in screen, and the Huddle, Circular, Newsletter and photo viewers"). Twelve states photographed in both designs (`viewers.spec.mjs`: sign-in on the Calendar and on a page, filled, refused; the Huddle read in the app, offered as a file, none yet, could not be read; the Circular, the Newsletter, none yet; a photo whole). Each now takes the pop-up recipe and nothing of its own (SATIN_DESIGN_LANGUAGE.md §6.1, "The rest of the pop-ups"); the Huddle keeps today's table mechanics exactly (scrolls inside itself, never squeezes, an opaque job column). Measured: every one shorter than today's (sign-in 613→564px, refused 935→805, the Circular 162→138) except the photo, +7px for its paper frame; every control reaches 44 but the photo's two credit links (the inline exception, as today); corners and circles only from the ladder; nothing breaks at 1.3× text. `satinPopupMarkup` moved into `satin-dress.mjs`, shared by both specs. A build must add one thing the viewers do not show today: the issue's date as the head's quiet line — approved by the owner the same day. |
| 6 Dec 2026 | **Sign in is a page** (owner: "some screens, particularly the sign on screen still need highly polished design work, consistency work and to feel a cohesive look across the app"). The first pass had made sign-in a pop-up — a card floating on navy, repeating the icon and name the masthead shows, and on a page hiding the masthead altogether — so the first screen a colleague meets looked like no other. Now it is what Admin and the month are: the masthead (with the page's gold-ringed tile; the menu not offered until signed in), then one sheet holding a section ("🔑 Sign in", the page's words, the fields, the navy act; "Can't get in?" its own section under a hairline). The whole family wears it — the Calendar's "sign in again", "Set your own password" and a page's "not for your login" (three more scenes in `viewers.spec.mjs`). Measured, every one shorter than today's: sign-in 613→541px, on a page 850→663, refused 935→751, sign in again 334→195, set password 580→403, not for you 525→355. The Huddle is now a sheet from the foot, short when it holds a line and a button. Found on the way and fixed: Admin's logo reached 44×42 (its brand box clipped the picture; `overflow: clip` with a 4px margin) — on the signed-in page too; the Calendar's bottom bar showed while locked. The owner approved both choices the same day: the titles' 🔑 and 🔒, and the masthead shown while signed out with its menu not offered. |
| 6 Dec 2026 | **Sign-in, a step forward** (owner: "do highly polished satin coherent versions until you are happy you have improved on the legacy versions"). The honest gaps after the last pass were the Calendar's front door — consistent but plain beside today's centred icon — and a hole in the signed-out masthead. Now: the door's head is the page's tile in its colour (📅 gold on the Calendar, 📝 on Admin), "Sign in" at 20px and the page's name as the quiet line, so it says where it leads without repeating the app; the Calendar gains a line of its own words (proposed, awaiting the owner) and the shared-screen footnote Admin has; the menu leaves no gap; "— Select grade first —" is Satin's "cannot be chosen" (dashed, no fill), not a grey box that reads as filled. Fixed on the way: the Calendar's card showed "Back to calendar" (`display` beat its `hidden`), and the reset act's words touched its edges at 1.3× text. Measured: the Calendar's door the same height as today's (613px) while saying more; on a page 850→713, refused 935→801, sign in again 334→201, set password 580→469, not for you 525→424; every control reaches 44; nothing breaks at 1.3×. |
| 6 Dec 2026 | **Settings in Satin, and an audit of every Satin screen** (owner: "check every satin page for being highly polished satin style, coherent, consistent, good ux, a solid improvement on the current version", then "do a highly polished coherent satin prototype of settings"). THE AUDIT: all 77 Satin scenes re-photographed and measured (touch, corners, type); three real faults, fixed — the day and leave sheets' ✕ reached 44×40 (the drag handle lay over its top: the ✕ now stands above it), and Settings' signed-out masthead rule had caught the signed-in page (now only while a sign-in is up); the rest were known exemptions (tick boxes, 320px cells, inline credits, drag handles) or controls partly off-screen in the shot. SETTINGS (`settingssatin.spec.mjs`, eight states): Admin's recipe, loaded, not copied (SATIN_DESIGN_LANGUAGE.md §6.2), plus what only Settings has — the ⚙️ tile ringed in gold; the summary as an orange or green tile whose things to finish are 44px rows (today: 18px underlined links); the groups as quiet labels on the sheet; chips green / orange / grey; the surname warning the orange tile with ⚠ (today gold, which Satin keeps for "now"); Remove saved email the error's ink. Measured: every control reaches 44 (today 6–10 under it on each screen: the ?, the open/close, the logo); nothing breaks at 1.3×. Taller than today by 24–129px (the page with everything open, 1,640→1,727): Admin's folded headers (+14–16 a section, its 18px title and 44px circles), the summary's 44px rows, and 14px prose where today has 13 — each written down as the reason. |
| 6 Dec 2026 | **The guides, the glossary, and the Calendar's missed states** (owner: "also do the guides and glossary at the same time please. Any calendar/nav panel states we have missed?"). THE GUIDES (`guidessatin.spec.mjs`, all five, top and inside): SATIN_DESIGN_LANGUAGE.md §6.3 — the palette re-pointed through the guides' own names, the masthead and one sheet, grey chips with the current one in a breath of navy, 18px section titles under a hairline, coloured left bars become tints of their kind; print untouched; every control reaches 44 (the back circle given its reach, the chips a 44px minimum). THE GLOSSARY was already Satin (the shared Tips panel). THE MISSED STATES (`calstates.spec.mjs`, eight): two were broken by Satin's own layout and are fixed — the sync chip fell into the 40px arrow column and wrapped a letter a line (now a pill under the name line, navy breath while updating, the error's tint and a 44px reach when it failed), and the menu search's field kept the navy drawer's gold ring on paper (now navy); three were today's look — the notification and install strips' gold buttons (now white on the on-navy tile, as the unsaved bar's), the red banner over the masthead (now the error's tint), search results without their tiles. Team View on another grade and "no matches" were already right. |
| 7 Dec 2026 | **The guides' headers, done properly** (owner: "the headers to the guides — is that Satin highly polished design or legacy design?" — honestly, legacy: today's bar, recoloured). Now each guide opens as every Satin page does: the pinned bar is the app's MASTHEAD (back as a quiet circle, the app's tile and its name in two weights, the guide's own tile ringed in gold — where you are), and the sheet opens on THE GUIDE'S HEAD — its tile at 48px, the title at the 20px page-heading size, the question it answers as the quiet line (the menu's own line for that guide, NAV_GUIDES `sub`), PDF a quiet circle. The head scrolls away; the chips stay pinned under the masthead. A build moves the title into the sheet and reads the question from nav-destinations.js. |
| 7 Dec 2026 | **The Links Selector** (owner: "a highly polished coherent satin design for the links selector and all of its states"). Fourteen states in both designs (`selectorsatin.spec.mjs`: before the link, a full month, December's cover week and Christmas, the Year, Compare all, With my roster, the day sheet, the month jump, both pickers, the first visit, the ? panel, a link to nothing, and the refusal). It is the Satin Calendar's sister: ONE SHEET between the masthead and a bar; the note a breath of navy with its title, the ? in its corner and the way to New CEA Link as a row; the proposal and the week as two labelled rows; the arrows beside the month; Start and the four views in the bar, the view you are on the raised rung. Measured: every control reaches 44px (the sheet handles and one off-screen row are the known exemptions), nothing breaks at 1.3× text, the month starts 32px higher than today's; the totals stand 171px against 117, the figures now read at a glance. **For the owner:** the bar's short labels "Compare" and "With mine" (the buttons keep their full names for a screen reader), the choice's label "You start on" (today hidden: "The week you start on"), and the ? panel's words "← Prev and Next →" would read "‹ and ›". |
| 7 Dec 2026 | **The year's leave, four equal figures** (owner: "the annual leave total bar seems taller than the older one and not well designed"; then, of a redraw with Remaining as a large headline and a bar beneath, "the new box seems to lack clarity"). The headline repeated a mistake already decided against — the leave panel's four figures stay EQUAL (owner, 5 Dec) — so the box is the panel's card again, in its order, Taken · Booked · Remaining · Allowance. What made the first Satin box heavy and cramped is what changed: figures 22px not 30, every word on one line (columns sized to their words; "2027 allowance" had 76px of the 88 it needs), hairline dividers short of the edges, no bar. 63px, today's height; nothing breaks at 1.3× text. |
| 7 Dec 2026 | **The admin's test switch: Satin on the real Calendar** (owner: "a toggle in settings that for now only I will see … starting with only the calendar page"; "build it on the device"). Settings → This device → 🎨 Satin design (test), shown to the admin alone (`satin-flag.js`); its box turns Satin on for the Calendar on that device only. With it on, `satin-calendar.js` adds the body classes and moves the page's OWN controls into Satin's layout, re-placing them after every redraw and swipe; off, or for anybody else, it is never even downloaded. The design is these prototype files JOINED into `index-satin.css` and `index-satin-overlays.css` by `join-satin.py`, keeping only what the Calendar can show — **so a change to Satin is made here and joined again; the served files are never edited by hand.** Joining it put the prototype under the app's CSS checks, which changed it in three ways: every size a named token; the About badge keeps today's colours; and the picked row or date, Satin's breath of navy, stays a pale tint (owner: grey "would be very boring, and it isn't even a solid blue") while the repo's rule is narrowed to refuse SOLID navy only. Today inside a picked week is a gold ring. |
| 7 Dec 2026 | **Every designed page behind the same switch** (owner: "make the rest of the currently designed work live"). The switch is the device's, on a phone (`satinWanted`), so a page's sign-in screen wears it too. `join-satin.py` now writes one part per stylesheet a Satin page loads: `shared-satin.css` (the pop-ups, menu, sign-in cards and the card pages' recipe, a part of `shared.css`), `index-satin.css` (Calendar and Links Selector), `settings-satin.css`, `links-selector-satin.css`, and `guide-satin.css` for the guides (`guide-satin.js`). Admin, Settings and the Selector start through `satin-page.js`; the shared dressing is `satin-common.js`. Three repo checks changed the prototype: the edited row's Saved badge and today inside a chosen leave range no longer use solid navy (a breath of navy, and the gold ring the week picker already had); Settings' masthead tile moved beside Admin's in the shared recipe, reading the page's own colour; and an unclosed comment in `livery-selector-satin.css` that had swallowed the totals' last four rules was closed. |
| 8 Dec 2026 | **The audit's fixes** (from the audit of every Satin surface: axe at WCAG 2.2 AA, the 44px reach, larger text, every corner, circle and type size). A day's drawn words are painted, not written, so its spoken name is the one read out; a guide's moved title is a named section; the menu's initials keep the member's colour with white letters; Team Week View's names never end in "…"; the sub-page masthead is one recipe (`body.satinmast`); the off-list sizes brought back to §4–§5. Pinned in `e2e/satin-pages.spec.js`, each mutation-checked. |
| 8 Dec 2026 | **The Calendar's offers are the sheet's first row** (owner: "Do A"). The notification and install offers were a raised card on the navy, above the sheet; now paper under the sheet's corners, a hairline before the month, "Not now" the quiet tint and "Turn on" navy. Option B, a flat line in the masthead, not kept. |
| 8 Dec 2026 | **The bar's tiles one size, on one line** (owner: "are the emoji buttons at the bottom the same size? They don't seem it"). Today stood 2px low and the Selector's two-line word squeezed its tile; every button now laid out from the top, a tile never shrinks, and a wrapped word sits beneath it. |
| 8 Dec 2026 | **A day's corner says one thing** (owner: the bank holiday's star and the shift's indicator were "fighting for the same position", and Christmas Day's tree was duplicated). The date stands alone; the corner holds the day's mark if it has one, else the shift's emoji; Christmas's tree stays at its foot only. |
| 8 Dec 2026 | **The menu's pop-ups are About's width** (owner: App Notices "doesn't seem to be the same size as other pop outs. It is particularly narrow"). App Notices and Coming Soon take the standard width, as About; their pale lines, still in the navy panel's ink, now read on paper. |
| 8 Dec 2026 | **The Links Selector pass, and the owner's shorter words** (owner: "Make all three word changes"). In Compare all at larger text a proposal's name wraps and a too-wide time stands start over end (a container query in em). The bar reads "Compare" and "With mine"; the week's label "You start on"; the ? panel names the ‹ › arrows Satin draws. Satin only; today's page keeps today's words. |
| 8 Dec 2026 | **Team Week View's gold edges pass under the names** (owner, with a photo: "the two gold lines scroll through the names when you scroll the days"). Today's column's edges now sit beneath the sticky name column. |
| 8 Dec 2026 | **New CEA Link in Satin** (owner: "start highly designed and polished satin design work on the new cea link page"; "Prototype first"; then "Do your suggestions"). Admin's card-page recipe whole; what is worse an orange quiet tint, not grey; the proposal flag a navy pill without the ⚠️; Short Run's card and "What's changed since Short Run was shown" removed (owner). Design language §6.5. |
| 8 Dec 2026 | **New CEA Link's finishing pass** (owner: "Do all"). The stuck tabs run edge to edge with their track drawn behind them; once the vote is in the winner leads and the other two step back; the three names stand level. A Tab walk, axe in three states and the geometry pinned in e2e. |
| 8 Dec 2026 | **The guide put in order, and a cross-page audit** (owner, asked whether any Satin work was incomplete: "Do both"). This log had stopped on 7 Dec with three rows outside the table; §6.4–§6.5 sat after §12; §10's spec list and §13 were stale. All corrected. Then `audit.spec.mjs`: the real app with the switch on, 15 surfaces at 375 and 320px and 1.3x text. Clean: nothing breaks at 1.3x; axe finds only the Calendar's and Selector's inert filler dates, excluded in the live app too (`A11Y_BASELINE.md`). Seams found, not yet fixed: at 320px Admin, Settings and New CEA Link shrink the masthead to 52px and its menu to a 36px circle (§4.2 says 40), where the Selector keeps 56/40; the sign-in masthead is 50px, so the name moves 3px on signing in; a guide's masthead is 64px with a 34px app tile where every page's is 44; the Selector's onward tile is 30px where New CEA Link's, pointing back, is 32 (§6.1: a row's tile is 32); the leave sheet's glyph is 21px in its 40px tile (every other tile's glyph is half); the Tips panel's head tile is 32px where a pop-up's is 40; the Railcard guide's "Marylebone" tag is 10px (chips are 11); Settings' group labels are 12px/600 (labels are 13px/600). The guide lists no tile sizes beyond 40 and 32, and not today's date disc (11px in the month, 13px in Admin's row). |
| 8 Dec 2026 | **The audit's seams fixed** (owner: "Yes, fix all seven"). Two of the seven were the audit's own mistakes, checked before fixing: the guide's app tile is 34px drawn in a 44px reach, as every page's; the Tips panel's 32px tile is each lesson's row tile, where 32 is right. Fixed: every masthead 56px with the 40px menu circle — at 320px (the name takes 16px, written into §5), signed out, and on a guide; the Selector's onward tile 32px, as New CEA Link's; the leave sheet's glyph half its tile; the guide's "Marylebone" tag 11px; Settings' group labels 13px/600. §4.2 gains the tile sizes (48 · 40 · 36 · 34 · 32, the emoji half) and today's date disc. Pinned: `e2e/satin-pages.spec.js` → "every masthead is 56px…", each of its three seams mutation-checked. |

## The plan compared with what we have

Measured at 375px unless stated (`out/measurements.json`; Team Week View on the real CEA week of
7 February 2027, 25 people).

### What changes, surface by surface

| Surface | Today | Livery |
|---|---|---|
| **Month: a working day** | Pale tint, a pill badge with an emoji and a capital word, a two-line time | Solid shift colour; the time IS the cell; a corner emoji |
| **Month: a rest day** | White cell with a black "REST" pill | Plain paper with only the date |
| **Month: today** | Gold fill, which hides the shift underneath | Keeps its shift colour, with a gold ring and a navy date pill |
| **Month: height** | Card 544px | Card 447px (**18% shorter**) |
| **Month: the date** | 12px on a phone (20px on desktop) | 11px on every width (desktop not yet designed) |
| **Team: days on screen** | 3 at 375px, 2 at 360px; swipe for the rest | **All 7**, at 375 and 360 |
| **Team: row height** | 25px | 25px (unchanged; table 623px against 625px) |
| **Team: your row** | Navy name, bolder | The one solid row, with a gold dot by your name |
| **Team: today** | Gold header, gold side borders | A continuous gold band from heading to foot |
| **Page** | Flat navy; cards with a plain shadow; flat buttons | A lit canvas; card stock; enamel on every filled control; the week note as a gold eyebrow above the month |

### Contrast: every pair passes AA, measured off the tokens

| Pair | Ratio |
|---|---|
| Month: white on Late, Night, Spare, RDW, Absent, Other | 5.75 / 17.06 / 8.20 / 5.87 / 6.19 / 6.80 |
| Month: white on AL (the lowest) | **5.17** |
| Month: navy on Early's amber | 7.79 |
| Team: navy start time on any tint | 12.04 to 14.84 |
| Team: grey finish time on any tint | 5.35 (Night) to 6.59 (Early) |
| Navy today pill, gold digits | 10.51 |
| The gold week eyebrow on the card | 6.80 |

AA is 4.5:1 for small text. The enamel's darker foot only ever darkens the ground under white text, so
these are floors.

### What Livery does better

- **Your pattern reads before you read a word.** A fortnight of earlies is a block of amber, and the
  gaps are your rest days.
- **Today shows what today is.** The current gold fill hides the shift on the one day you most want it.
- **The whole team week without a swipe.** That is a functional gain, not a visual one: "who is on
  with me on Friday?" becomes a glance.
- **You stand out in Team Week View.** The current view gives you a navy name among 25.
- **The page looks like one thing**, because every filled surface is the same material.

### What today's version does better, and the risks

- **The words.** "EARLY", "LATE" and "REST" read without the legend. A new starter in Livery leans on
  the colours and the corner emoji until they are learned. If colleagues miss them, a small word under
  the times can come back without losing the look.
- **A month of solid earlies is a lot of amber.** It is tested on a mixed month only.
- **Colour blindness in Team Week View.** The month keeps its corner emoji. Team tiles carry only a
  tint and the times, so there is no cue that needs no colour. **This must be solved before Team is
  built.**
- **Not yet designed:** desktop and tablet widths, print, larger text (the Calendar's text-scale
  tiers), Windows High Contrast (forced colours paints every fill as `Canvas`, so the month would lose
  its colour; the emoji would remain), and the day panel's look beside the new cells.
- **The Links Selector draws the same day cells** (`calendar-renderer.js`; CLAUDE.md → Change
  impact), so it changes with the month.
- **Familiarity.** This is the screen every colleague opens every day. A change there is felt, and
  some will dislike it simply because it moved.

### What a build would touch

- **Month:** the cell markup in `calendar-renderer.js` (the badge pill becomes the corner mark and the
  time block); `index.css`, `index-layouts.css` and `index-print.css`; the legend; the Links Selector;
  every e2e that reads `.shift-badge` in a cell; the visual baselines.
- **Team:** the cell markup in `calendar-team-view.js`; `index-team.css`; the "the table fills its card"
  and swipe-hint tests (the week now fits, so the hint never shows on a phone); the visual baselines.
- **Craft:** `shared*.css` (one enamel recipe as tokens, the canvas, the card edge). It reaches every
  page, so it goes last and alone.

### Recommended order

1. **Team Week View first**, with a non-colour cue added. It is the smaller release, plainly better
   in function, and it introduces the colours gently.
2. **Show the month to three or four colleagues** before building it: "can you tell me your next rest
   day in five seconds?" and "what is missing?".
3. **The month**, with whatever that test says (perhaps the small word back).
4. **The craft layer**, page by page, once both views have settled.

## Open questions for the owner

- The non-colour cue for Team tiles: a tiny corner emoji like the month's, or a shape difference
  (night tiles darker-edged, for instance)?
- Does the month keep its words?
- Desktop: the same design scaled up, or the current desktop month kept for now? *For now, answered: Satin is phones only (7 Dec 2026); a computer with the switch on keeps today's design.*
