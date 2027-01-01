// @ts-check
/**
 * test/lib/london-clock.mjs — this machine's clock is London's, for a suite that writes its times as a reader at Marylebone
 * sees them ("23:59 on the 30th"). IMPORTED FIRST: a module's own dates (special-days.js) are made as it loads.
 * Another zone's day is date-format.test.mjs's and e2e/time-zone.spec.js's: CI runs this lane in Los Angeles's too.
 */
import process from 'node:process';
process.env.TZ = 'Europe/London';
