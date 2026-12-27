// THE STOP FOR EVERY SCRIPT THAT DREW THE PACK (the whole-app check, Dec 2026). The pack is the record of the vote (Balanced V6,
// 8 Dec 2026): what was handed out must stay what was handed out. The README said the sheets could not be redrawn, but nothing
// held it: given a browser, five of these scripts wrote a new PDF, dated today, over the one staff were given, and without one
// they failed on Playwright's advice to install it. So each imports this file FIRST, and importing it is the stop: nothing is
// read, worked out or written. record.py is the same for the presentations' scripts, and pack.py has its own.
// What only reads still runs: newlink-data.mjs --check, regenerate.mjs --check, check.mjs, deck-check.mjs, league.mjs.
// test/newlink-data.test.mjs runs each of them and holds the stop.
import { basename } from 'node:path';

console.error(`${basename(process.argv[1] ?? 'this script')}: the pack is the record of the vote (Balanced V6, 8 Dec 2026) and is not redrawn. `
  + 'New sheets and presentations are made in the Linksdesigner repository — see docs/links-26/README.md, "Rebuilding the pack".');
process.exit(1);
