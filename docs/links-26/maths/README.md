# The maths behind the pack

The checks the app's Link Designer page made of a link: coverage, rest, runs, fatigue, the hard limits and the trains. The page was removed on
23 December 2026 (`docs/DECISIONS.md` → "The Link Designer page removed"); these are its own modules, unedited but for the paths they import. They are
here because these still use them:

- this pack's tools (`../tooling/`), and the bilingual link's (`../../links-bilingual/tooling/rules.mjs`); and
- four tests: `newlink-data`, `newlink-guide` and `newlink-proposals` (with `newlink-config`, which reads the pack beside it).

The pack's PDFs can't be redrawn here: their stylesheet went with the page. Sheets are made in `Linksdesigner`.

**Nothing here is served to staff, and nothing here is developed.** New design work is done in the `Linksdesigner` repository, whose `engine/` is the copy
to change. This folder goes with the rest of `docs/links-26` once Balanced V6 is live; those tests go or change with it.
