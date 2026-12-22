// @lane hygiene
/**
 * coordinator-ratchet.test.mjs — an already-large module may not get larger.
 * Run: node scripts/run-tests.mjs test/coordinator-ratchet.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── THE RULE THIS ENFORCES ──────────────────────────────────────────────────────────────────────
 *
 * **Coordinators coordinate; domain modules decide.** A coordinator reads the UI, calls a domain
 * function, renders the result and arranges persistence. The RULE — the thing that would be wrong
 * if it were wrong — belongs in a module of its own, where it can be tested without a DOM.
 *
 * The app is already good at this: `link-designer-design.js`, `london-clock.js`, `paycalc-calc.js`,
 * `calendar-data-state.js` and a dozen others exist because reasoning was pulled out of a
 * coordinator. But extraction has been an ACT OF WILL each time, and nothing stopped the next
 * feature going straight back into the big file. `link-designer-app.js` stood at 3,200 lines when this was
 * written; its cap below says what it is held to now.
 *
 * ── WHY A RATCHET AND NOT A LIMIT ───────────────────────────────────────────────────────────────
 *
 * A limit ("no file over 800 lines") would fail on the day it landed and would be waived by
 * lunchtime. A ratchet asks only that things do not get WORSE: each already-large module carries the
 * size it had when it was measured, and may not exceed it. Shrinking one is free — lower its cap in
 * the same commit and the new figure becomes the ceiling.
 *
 * ── THE HEADROOM IS DELIBERATE, AND SO IS ITS SIZE ──────────────────────────────────────────────
 *
 * A cap is SET at the measured size PLUS 50, rounded up to the next 50 — so a file carries 50–99
 * lines of room on the day its cap is set. Enough to fix a bug, add a comment or re-wire a call;
 * nowhere near enough for a business rule. Line count is a PROXY for the rule at the top of this
 * file, and the proxy is only honest if it leaves room for the work that does NOT violate the rule.
 *
 * That room is then SPENT, and nothing gives it back: a file can sit at its cap, and two do as of
 * Oct 2026 (the whole-app review counted them — this paragraph used to say "every file carries
 * 50–99 lines of room", which stopped being true the first time one grew). At the cap, even a
 * comment fails here. That is the moment the section below is for — not a reason to restore the
 * margin by raising the cap in passing.
 *
 * The first cut rounded to the next 50 with no addition, which gave `operations-roster-upload.js` — 1,200
 * lines exactly — a cap of 1,200 and zero headroom. A guard that fails on a one-line fix is a guard
 * that gets waived, and a waived guard is worse than none.
 *
 * ── WHAT A GOOD RESPONSE LOOKS LIKE WHEN THIS FAILS ────────────────────────────────────────────
 *
 * Written down because the caps are now nearly all tight — most modules sit within a hundred lines
 * of theirs — so this guard has stopped being an occasional event and become a routine one. The
 * risk that creates is not over-extraction. It is that raising a cap becomes the quickest way past a
 * red test, and the ratchet quietly turns into a log of the sizes files happened to reach.
 *
 * Three responses, and the failure names which one it is:
 *
 *   EXTRACT  — the growth is a RULE: something that would be WRONG if it were wrong, that a test
 *              could pin without a DOM. This is the default and it is what the guard is for. The
 *              tell is that you can state the thing in a sentence beginning "it must…".
 *   SPLIT    — the growth is COORDINATION, and the file is doing several unrelated jobs. No rule
 *              comes out; the file becomes two or three that each have one subject.
 *   RAISE    — neither. The file has one subject, the growth is wiring or the argument for it, and
 *              there is nothing a Node test could hold. Legitimate, and it must be DELIBERATE:
 *              lower the cap again the moment the file shrinks, and say why in the commit.
 *
 * A cap that goes up must not go up quietly, and one that could come down should. When code leaves
 * a file, bring its ceiling with it — a cap left where it was banks the saving as future headroom,
 * which is this mechanism loosening while appearing to hold.
 * **The figures are written by `npm run ratchets:update`**, which lowers each cap to the rule above
 * for its file's size and never raises one: a raise stays the deliberate, argued edit described here.
 *
 * **Where the argument goes.** A raise is argued in its commit and in a short comment beside its cap,
 * saying what stayed and why it is coordination. The arguments made up to 18 Dec 2026 — every raise and cut
 * since August, as they stood beside each cap — are in git, not in a copy: `git show efaaad32e:docs/archive/COORDINATOR_RATCHET.md`
 * (the archive copy went on 19 Dec 2026: history is git's, and a second home drifts). So the table here stays a table: when a comment beside a cap
 * stops being the reason it is where it is, delete it — git keeps it.
 *
 * ── AND A NEW LARGE FILE IS A DELIBERATE ACT ────────────────────────────────────────────────────
 *
 * Anything crossing LARGE_THRESHOLD that is not in the table fails this test. That is the point: a
 * module becoming large should be a decision somebody makes and records, not something noticed two
 * years later. Adding a line to `CAPS` is cheap — it just cannot happen by accident.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    REPO_ROOT_URL, readRepoFile, countLines, LARGE_THRESHOLD, coordinatorModules,
} from '../scripts/ratchet-rules.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026). HOW a file is
// measured, where this guard looks (the root AND functions/, and why) and the threshold are
// scripts/ratchet-rules.mjs's, shared with `npm run ratchets:update` so the two cannot disagree.
/** Newline COUNT — what `wc -l` reports (`countLines`). */
const lines = (/** @type {string} */ f) => countLines(readRepoFile(f, REPO_ROOT_URL));

/**
 * Measured size + 50, rounded up to the next 50 (August 2026, at v21.28).
 *
 * ⚠️ THESE MAY ONLY GO DOWN. If a number here needs raising, the change underneath it is the thing
 * to reconsider — that is the whole mechanism.
 */
const CAPS = {
    'link-designer-app.js':            1250,   // ← 1 Dec 2026, the working state (1300 earlier that day)
    'paycalc-app.js':           900,   // ← 22 Dec 2026: the Hours and Settings cards' wiring left for paycalc-hours-inputs.js and paycalc-settings-inputs.js
    'admin-overrides.js':      550,
    'login-overlay.js':        850,
    'admin-week-editor.js':    610,
    'admin-saved-changes.js':  444,   // the whole-app audit: a delete that stops part way names what is left
    'admin-app.js':            972,
    'link-designer-design.js':          650,   // a DOMAIN module: large is less alarming here, but still capped
    'link-designer-generate.js':        600,
    'override-utils.js':        700,
    'firebase-client.js':       750,
    'session.js':               750,
    'calendar-app.js':         850,
    'calendar-notices.js':     900,    // ← 20 Dec 2026, when the three timetable notices were retired (1150 before)
    'roster-data.js':          830,   // mostly data, not logic
    'operations-roster-upload.js':  1040,
    'nav-panel.js':             550,   // ← 20 Dec 2026, raised: the Travel links' tap counter, a listener of its own (wiring — when to count is recordOpen's and the rules')
    'overlay.js':               650,
    'settings-app.js':          575,   // the whole-app audit: typed work holds back an update; the keyboard is handed back
    'operations-app.js':        320,
    'operations-reports.js':    221,   // the whole-app audit: a run's report survives an update
    'service-worker.js':       750,
    'calendar-access.js':      450,
    'paycalc-backpay.js':      950,

    'functions/roster-parse-helpers.js':  800,   // ← 1,351 when capped (1,312 in Nov 2026), named "helpers", and the
                                                 //   day-drift defence is among them. The clearest
                                                 //   candidate in this block for a rule to leave.
    'functions/index.js':                 600,   // the composition root; its exports ARE the deploy surface
    'functions/auth-endpoints.js':        650,
    'functions/documents.js':             550,
};

describe('an already-large module may not get larger', () => {
    for (const [file, cap] of Object.entries(CAPS)) {
        test(`${file} stays within ${cap} lines`, () => {
            const n = lines(file);
            assert.ok(n <= cap,
                `${file} is ${n} lines, over its ${cap}-line cap.\n\n`
                + 'Coordinators coordinate; domain modules decide. If this growth is a business RULE,\n'
                + 'it belongs in a module of its own where it can be tested without a DOM. If it is\n'
                + 'genuinely coordination, and the file has earned the room, raise the cap deliberately\n'
                + 'and say why in the commit.');
        });
    }

    test('every large module is IN the table — a new one is a decision, not an accident', () => {
        // Guard the guard (test audit, 22 Dec 2026): a scan that finds no module finds no large one, and one that
        // spells a path differently from the table watches none of the table's files.
        const scanned = coordinatorModules();
        assert.deepEqual(Object.keys(CAPS).filter(f => !scanned.includes(f)), [],
            'premise: the scan lists every capped module under the table\'s own spelling — one it misses is one this test has stopped watching');
        const untracked = scanned
            .filter(f => !(f in CAPS))
            .filter(f => lines(f) > LARGE_THRESHOLD);
        assert.deepEqual(untracked, [],
            `these modules have crossed ${LARGE_THRESHOLD} lines and are not capped:\n  `
            + untracked.map(f => `${f} (${lines(f)})`).join('\n  ')
            + '\n\nAdd them to CAPS if that is intended — but a module becoming large should be a\n'
            + 'decision somebody makes, not something discovered later.');
    });

    test('and the caps are not quietly generous', () => {
        // GUARD THE GUARD. A cap far above the file it governs enforces nothing, and would let this
        // whole suite pass while the thing it exists to prevent happened. 200 lines of slack is well
        // beyond the next-50 rounding, so it can only mean a cap was raised and the file then shrank
        // — in which case the cap should have come down with it.
        const slack = Object.entries(CAPS)
            .map(([f, cap]) => [f, cap - lines(f)])
            .filter(([, gap]) => Number(gap) > 200)
            .map(([f, gap]) => `${f} has ${gap} lines of slack`);
        assert.deepEqual(slack, [], 'a cap has drifted above its file:\n  ' + slack.join('\n  '));
    });
});
