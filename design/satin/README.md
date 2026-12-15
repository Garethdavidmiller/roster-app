# design/satin — the new design's live sources

Satin is drawn over today's Calendar by its dress module (`satin-dress-calendar.js`, at the root) and this stylesheet. The
**served** file is the root `index-satin.css`; it is **written** by `join-satin.py` from the sources here and never
edited by hand (`test/satin-join-fresh.test.mjs` fails if it drifts):

    python3 -I design/satin/join-satin.py      (from the repository root)

**One folder per served sheet**, named after it, so the folder a change belongs in is the sheet the page loads:

| Folder | Served as | Holds |
|---|---|---|
| `index/` | `index-satin.css` (the Calendar and the Links Selector) | `calendar`, `team`, `day`, `leave`, `onwith`; `print` (the month and Team week on paper) |

A page that has moved to Satin only (Settings, the Links Selector, New CEA Link, Trains, Operations, the Link Designer,
the five guides, the Pay Calculator, Admin — `docs/SATIN_ONLY_PLAN.md`) has no folder here: its rules are its own stylesheet's.
Nor has the layer every page shares (the pop-ups, the menu, the sign-in screens, the card recipe, Satin's paper masthead):
since step 10 its rules are the Satin block that closes `shared-cards.css`. What is left is the Calendar's (`index/`, step 11).

Each source is commented: the comments are the design's reasoning, and the join leaves them behind (a moved folder's
reasoning is in git history, before the step that moved it). The rules every page shares and the reasons for them are
`SATIN_DESIGN_LANGUAGE.md`, here.

**How it leaves** (`docs/SATIN_ONLY_PLAN.md`, Part 2): a page's move takes its folder's rules into the page's own
stylesheet, deletes the folder and its row in `join-satin.py`, and deletes the page's `satin-dress-<page>.js`. `index/`
goes with the Calendar at step 11, and the rest of this folder in Part 3.

The prototypes and probes that led here stay in `experiments/livery/`; they are not served, and nothing here reads them.
