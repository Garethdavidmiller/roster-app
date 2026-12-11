# experiments/print — Satin's paper, drawn as PDFs

`capture.spec.mjs` prints every document staff can print, through the page's own print entry point (About → Print,
the P key, a guide's ⤓ PDF; the browser's Print for Trains and New CEA Link), with fixed test data, and saves each as an
A4 PDF twice — background graphics on and off. It drew the approval pack for Satin's paper (11 December 2026); the design
is `experiments/livery/SATIN_DESIGN_LANGUAGE.md` §6.12, and what CI holds is `e2e/print.spec.js` → "satin paper".

```
OUT=/tmp/print/satin npx playwright test --config=experiments/print/playwright.config.mjs capture
SATIN=0 OUT=/tmp/print/today npx playwright test --config=experiments/print/playwright.config.mjs capture
```

Render a sheet with `pdftoppm -png -r 80 <pdf> <prefix>`, and greyscale with `-gray`. Judge pagination from the PDF,
never from a screenshot with print media emulated: emulation applies the print stylesheet but does not paginate.
