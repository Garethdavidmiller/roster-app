# The maths behind the pack

The checks the app's Link Designer page made of a link: coverage, rest, runs, fatigue, the hard limits and the trains. The page was removed on
23 December 2026 (`docs/DECISIONS.md` → "The Link Designer page removed"); these are its own modules, unedited but for the paths they import. They are
here because two things still use them:

- this pack's tools (`../tooling/`), and
- the tests that hold **New CEA Link's** figures to a fresh calculation (`test/newlink-data.test.mjs`, `test/newlink-guide.test.mjs`).

**Nothing here is served to staff, and nothing here is developed.** New design work is done in the `Linksdesigner` repository, whose `engine/` is the copy
to change. This folder goes with the rest of `docs/links-26` once Balanced V6 is live; those two tests go or change with it.
