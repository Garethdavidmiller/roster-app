# design/satin — the new design's guide

`SATIN_DESIGN_LANGUAGE.md`, here, is the design: the rules every page shares and the reasons for them.

Every page draws itself in Satin since its move to Satin only (`docs/SATIN_ONLY_PLAN.md`, Part 2): Settings, the Links
Selector, New CEA Link, Trains, Operations, the Link Designer, the five guides, the Pay Calculator, Admin, the layer every
page shares (the Satin block that closes `shared-cards.css`, step 10) and, last, the Calendar (the end of
`index-loading.css`, step 11). Each page's Satin rules are its own stylesheet's, edited there like any other rule.

Until each page moved, its rules were written here, one folder per served sheet, and `join-satin.py` joined them into a
served `*-satin.css`. Each source was commented with the design's reasoning, which the join left behind: a moved page's
reasoning is in git history, before the step that moved it (the Calendar's, `index/`, before 2.11). The join went with the
last folder. The rest of this folder goes in Part 3, when the guide moves to `docs/`.

The prototypes and probes that led here stay in `experiments/livery/`; they are not served, and nothing here reads them.
