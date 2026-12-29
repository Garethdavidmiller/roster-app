// @lane hygiene
/**
 * The pay-cutoff cycle, answered on both sides of the ESM/CommonJS boundary:
 *   - browser:   getPaydaysAndCutoffs() / isCutoffDate() in special-days.js, from its FIRST_PAYDAY and
 *                PAYDAY_INTERVAL_DAYS
 *   - functions: isPayCutoffDay() in functions/pay-cycle.js, for the scheduled pay-reminder push.
 * If the two drift, the reminder goes out on the WRONG Saturday and nothing else says so:
 *   1. The anchor is GENERATED, not copied (25 Nov 2026) — `npm run generate:roster-members` writes
 *      that anchor and interval into functions/roster-members.json (`payCycle`), and the function
 *      reads them there. This file pins that it reads them and that they are the app's; until then it
 *      compared two hand-kept literals.
 *   2. Behavioural — isPayCutoffDay() must recognise every cutoff the app marks. It does not model a
 *      bank holiday moving a payday; the last test holds that none in the app's years does.
 *
 * Pure — no Firebase, no network. Run: node scripts/run-tests.mjs test/payday-cutoff-parity.test.mjs
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'module';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const require = createRequire(REPO_ROOT_URL);
const { isPayCutoffDay } = require('./functions/pay-cycle.js');
const { CONFIG } = await import('../roster-data.js');
const { getPaydaysAndCutoffs, FIRST_PAYDAY: fp, PAYDAY_INTERVAL_DAYS } = await import('../special-days.js');

const DAY = 86_400_000;
const at = (/** @type {string} */ iso) => new Date(iso + 'T12:00:00'); // local-noon, matches the callers

describe('pay-cutoff cycle — browser ↔ functions parity', () => {
    test('the server takes its cycle from the generated roster-members.json, never a literal of its own', () => {
        // The anchor and interval are GENERATED into functions/roster-members.json (`payCycle`). An anchor written back into
        // the source is a hand-kept copy again, so the real module is loaded on ANOTHER cycle and must follow it.
        const helpers = require.resolve('./functions/pay-cycle.js'), members = require.resolve('./functions/roster-members.json');
        const real = require(members);
        const onCycle = (/** @type {{ firstPayday: string, intervalDays: number }} */ payCycle) => {
            const [cachedHelpers, cachedMembers] = [require.cache[helpers], require.cache[members]];
            delete require.cache[helpers];
            require.cache[members] = /** @type {any} */ ({ ...cachedMembers, exports: { ...real, payCycle } });
            try { return require(helpers).isPayCutoffDay; }
            finally { require.cache[helpers] = cachedHelpers; require.cache[members] = cachedMembers; }
        };
        const laterAnchor = onCycle({ ...real.payCycle, firstPayday: '2026-02-20' });
        assert.deepEqual([laterAnchor(at('2026-02-14')), laterAnchor(at('2026-02-07'))], [true, false], 'isPayCutoffDay does not take its anchor from roster-members.json');
        const fortnightly = onCycle({ ...real.payCycle, intervalDays: 14 });
        assert.deepEqual([fortnightly(at('2026-02-07')), fortnightly(at('2026-02-21'))], [true, true], 'isPayCutoffDay does not take its interval from roster-members.json');
        assert.equal(isPayCutoffDay(at('2026-02-21')), false, 'premise: on the real cycle that Saturday is not a cut-off');
        // And the generated values ARE the app's, read here without the generator.
        const { payCycle } = require('./functions/roster-members.json');
        const iso = `${fp.getFullYear()}-${String(fp.getMonth() + 1).padStart(2, '0')}-${String(fp.getDate()).padStart(2, '0')}`;
        assert.deepEqual(payCycle, { firstPayday: iso, intervalDays: PAYDAY_INTERVAL_DAYS },
            'functions/roster-members.json payCycle is not special-days.js\'s — run npm run generate:roster-members');
    });

    test('recognises the anchor cutoff and its ±28-day neighbours, rejects adjacent days', () => {
        // Anchor payday 13 Feb 2026 (Fri) → cutoff Sat 7 Feb 2026.
        assert.equal(isPayCutoffDay(at('2026-02-07')), true, 'anchor cutoff (7 Feb 2026)');
        assert.equal(isPayCutoffDay(at('2026-03-07')), true, 'anchor + 28 days');
        assert.equal(isPayCutoffDay(at('2026-01-10')), true, 'anchor − 28 days (the negative-diff cycle the fix restored)');
        assert.equal(isPayCutoffDay(at('2026-02-06')), false, 'day before the cutoff is not a cutoff');
        assert.equal(isPayCutoffDay(at('2026-02-08')), false, 'day after the cutoff is not a cutoff');
        assert.equal(isPayCutoffDay(at('2026-02-13')), false, 'the payday itself is not a cutoff');
        assert.equal(isPayCutoffDay(at('2026-02-14')), false, 'nor is the Saturday after it');
    });

    test('isPayCutoffDay recognises every cutoff the app marks (2026–2027)', () => {
        let checked = 0;
        for (const year of [2026, 2027]) {
            const { paydays, cutoffs } = getPaydaysAndCutoffs(year);
            // Every cut-off, none skipped: no payday these years is moved by a bank holiday, which the next test holds.
            cutoffs.forEach((/** @type {Date} */ cutoff, /** @type {number} */ i) => {
                const payday = paydays[i];
                checked++;
                assert.equal(isPayCutoffDay(cutoff), true,
                    `isPayCutoffDay missed a cutoff ${cutoff.toDateString()} (payday ${payday.toDateString()}) ` +
                    `— the functions anchor/interval no longer matches the app's cycle.`);
            });
        }
        assert.ok(checked >= 20, `expected to exercise ≥20 cutoffs across two years, only checked ${checked}`);
    });

    test('no payday the app covers is moved by a bank holiday — the day one is, the reminder needs the rule (review, Nov 2026)', () => {
        // The scheduled reminder fires on a cut-off Saturday and names the Friday six days on
        // (sendPayReminderNotification, functions/documents.js). getPaydaysAndCutoffs moves a payday
        // that falls on a bank holiday back a day, and the server does not, so in such a week the
        // reminder would name the bank holiday and deep-link to a payday the calculator does not list.
        // Today none of these years has one, so the two agree everywhere the app goes. A one-off bank
        // holiday on a payday Friday (as 8 May 2020 was), or a wider year range, fails this — replicate
        // the rule on the server first.
        /** @type {string[]} */
        const moved = [];
        for (let year = CONFIG.MIN_YEAR; year <= CONFIG.MAX_YEAR; year++) {
            const { paydays, cutoffs } = getPaydaysAndCutoffs(year);
            paydays.forEach((/** @type {Date} */ payday, /** @type {number} */ i) => {
                if (payday.getDay() !== 5 || Math.round((+payday - +cutoffs[i]) / DAY) !== 6) moved.push(payday.toDateString());
            });
        }
        assert.deepEqual(moved, [],
            'a bank holiday now moves a payday the server\'s pay reminder still names as the Friday — '
            + 'teach isPayCutoffDay and sendPayReminderNotification the bank-holiday rule before this ships');
    });
});
