# Livery — the design surveys

Scripts that open the real app with test data, photograph every page and pop-up, and measure what they find. Nothing here
is served, and nothing here fails a build. **What each one reads, when to run it and how**: the table in
[`SATIN_DESIGN_LANGUAGE.md`](../../design/satin/SATIN_DESIGN_LANGUAGE.md) §10, and each script's own header.

- A new page state joins `e2e/satin-states.js`, where `e2e/satin-states.spec.js` holds it to "no paper with nothing on it"; a new control or pop-up joins `coverage-items.mjs` (the guide's §0.4).
- `guide-pictures.spec.mjs` alone writes outside this folder: the design guide's pictures, in `design/satin/pictures/`.
- `out/`, where the rest write, is gitignored: the pictures show colleagues' names beside their shifts. `anonymise.mjs` hides
  them in a picture that has to leave this machine.

**How the design was found** — the prototypes, the finishes decided against and the owner's words from 5 to 10 December
2026 — is in git: `git show 01ec1a5be2:experiments/livery/README.md`. What was decided against, and must not be reopened
without the owner, is the guide's §12.
