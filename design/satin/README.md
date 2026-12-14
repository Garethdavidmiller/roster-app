# design/satin — the new design's live sources

Satin is drawn over today's design by the dress modules (`satin-dress-*.js`, at the root) and these stylesheets. The
**served** files are the root `*-satin.css`; they are **written** by `join-satin.py` from the sources here and never
edited by hand (`test/satin-join-fresh.test.mjs` fails if one drifts):

    python3 -I design/satin/join-satin.py      (from the repository root)

**One folder per served sheet**, named after it, so the folder a change belongs in is the sheet the page loads:

| Folder | Served as | Holds |
|---|---|---|
| `shared/` | `shared-satin.css` (every app page) | `overlays` (pop-ups), `nav` (the menu), `cards` (the card pages' recipe), `desk` (computers), `emoji`; `print-masthead`, `print-notice` |
| `admin/` | inside `shared-satin.css`, straight after `shared/cards` (Admin is the only card page with no sheet of its own) | `screen`: Admin's own parts — the week, the day grid, the bulk bar, the leave and absence pickers, the saved changes |
| `index/` | `index-satin.css` (the Calendar and the Links Selector) | `calendar`, `team`, `day`, `leave`, `onwith`; `print` (the month and Team week on paper) |
| `paycalc/` | `<folder>-satin.css` | `screen`, and `print` where the page has Satin paper. A page that has moved to Satin only (Settings, the Links Selector, New CEA Link, Trains, Operations, the Link Designer — `docs/SATIN_ONLY_PLAN.md`) has no folder here: its rules are its own stylesheet's |
| `guide/` | `guide-satin.css` (the five guides) | `screen`, `print` (and `shared/emoji`) |

Each source is commented: the comments are the design's reasoning, and the join leaves them behind. The rules every
page shares and the reasons for them are `SATIN_DESIGN_LANGUAGE.md`, here.

**How it leaves** (`docs/SATIN_ONLY_PLAN.md`, Part 2): a page's move takes its folder's rules into the page's own
stylesheet, without the `body.satin*` prefix, deletes the folder and its row in `join-satin.py`, and deletes the page's
`satin-dress-<page>.js`. `shared/` goes at step 10, `index/` with the Calendar at step 11, and the rest of this folder
in Part 3.

The prototypes and probes that led here stay in `experiments/livery/`; they are not served, and nothing here reads them.
