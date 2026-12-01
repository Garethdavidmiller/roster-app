// @lane hygiene
/**
 * any-ratchet.test.mjs — a served file may not hold more `{any}` than it does today.
 * Run: node scripts/run-tests.mjs test/any-ratchet.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHAT IT COUNTS ──────────────────────────────────────────────────────────────────────────────
 *
 * Every `{any}` in a SERVED script — each root `*.js` the app ships (not `eslint.config.js`) and each
 * `functions/*.js` — and every directive that switches the checker off (`@ts-ignore`,
 * `@ts-expect-error`, `@ts-nocheck`). The app is type-checked through JSDoc under `strict`
 * (`npm run typecheck`, three projects: `typecheck-scope.test.mjs`), and `{any}` is the one place that
 * check stops looking: a parameter typed `any` accepts a wrong argument, and everything read from it
 * is unchecked in turn. On 1 Dec 2026 the root files held 1,201 and the Functions 80; a round of
 * typing — the member row (`TeamMember`, roster-data.js), a pay period (`Period`), a tax year, an
 * override, the leave file, an Overtime answer, Firestore's own snapshot and transaction types —
 * brought them to the figures below.
 *
 * ── WHY A RATCHET AND NOT A BAN ─────────────────────────────────────────────────────────────────
 *
 * Some of what is left is honest. A parsed JSON body before it is validated, a model's reply, a
 * Firebase SDK the browser loads from a URL the checker cannot follow, an error that is whatever was
 * thrown, a test double's shape: `any` (or `unknown` with a check, where the code narrows) is what
 * those ARE, and inventing a type for them would be a claim the data does not support — worse than
 * the gap, because it reads as checked. A ban would force exactly that, or a pile of waivers. So the
 * rule is the coordinator ratchet's (`coordinator-ratchet.test.mjs`): nothing gets WORSE without a
 * decision. Each file carries the count it has; a new `{any}` fails here, and the answer is the real
 * type — or, where there honestly is none, a one-line reason beside it and a deliberate raise.
 *
 * ── THE FIGURES ONLY GO DOWN, AND EXACTLY ───────────────────────────────────────────────────────
 *
 * A count BELOW its figure fails too, until the figure is lowered to match in the same commit: a
 * ceiling left above the count banks the saving as headroom, and the next `any` would spend it
 * silently. A file not in the table holds none. A NEW module that takes code from a listed one (a
 * split) carries its `{any}` with it: move the figure across, so the total does not rise.
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

// Tests live in test/ but address files from the repository root.
const REPO_ROOT = new URL('../', import.meta.url);

/** Root scripts that are tooling, not shipped (Firebase Hosting's ignore list). */
const NOT_SERVED = new Set(['eslint.config.js']);

/** Each served script's `{any}` count, 1 Dec 2026. A file not listed holds none. */
const ANY_CEILINGS = {
    'admin-al-projection.js':             5,
    'admin-al.js':                        1,
    'admin-app.js':                       9,
    'admin-booked-periods.js':            3,
    'admin-confirm-bar.js':               1,
    'admin-day-change.js':                2,
    'admin-leave-year-save.js':           2,
    'admin-override-store.js':            9,
    'admin-range-booking.js':             1,
    'admin-rangepicker.js':               3,
    'admin-saved-changes.js':             4,
    'admin-sick.js':                      2,
    'admin-week-row-state.js':            8,
    'admin-week-swipe.js':                3,
    'al-allowance-figures.js':            2,
    'al-allowance-read.js':               1,
    'al-leave-compare.js':                2,
    'al-leave-file.js':                   8,
    'al-leave-log.js':                    3,
    'al-leave-save.js':                   1,
    'al-leave-words.js':                  1,
    'al-swapped-days.js':                 2,
    'auth-identity.js':                   3,
    'auth-policy.js':                     2,
    'calendar-al-lightbox.js':            3,
    'calendar-app.js':                    11,
    'calendar-doc-viewer.js':             2,
    'calendar-huddle-viewer.js':          14,
    'calendar-initial-fetch.js':          4,
    'calendar-lock-cards.js':             1,
    'calendar-member.js':                 3,
    'calendar-overrides.js':              1,
    'calendar-renderer.js':               2,
    'calendar-snapshot.js':               2,
    'calendar-state.js':                  1,
    'calendar-team-view.js':              1,
    'card-collapse.js':                   2,
    'christmas-leave.js':                 1,
    'claim-retry.js':                     4,
    'client-errors.js':                   5,
    'display-mode.js':                    3,
    'doc-dates.js':                       1,
    'doc-retention.js':                   2,
    'doc-upload.js':                      1,
    'documents-client.js':                4,
    'error-reporter.js':                  1,
    'fetch-timeout.js':                   7,
    'firebase-client.js':                 1,
    'huddle.js':                          2,
    'install-prompt.js':                  1,
    'leave-year.js':                      1,
    'link-designer-analysis.js':          3,
    'link-designer-app.js':               32,
    'link-designer-brush-bar.js':         1,
    'link-designer-compare-analysis.js':  1,
    'link-designer-compare.js':           3,
    'link-designer-concurrency.js':       2,
    'link-designer-default-targets.js':   1,
    'link-designer-deletion.js':          4,
    'link-designer-demand.js':            4,
    'link-designer-design-doc.js':        2,
    'link-designer-design-header.js':     5,
    'link-designer-design-library.js':    7,
    'link-designer-design-store.js':      6,
    'link-designer-design.js':            5,
    'link-designer-generate.js':          2,
    'link-designer-generator-targets.js': 8,
    'link-designer-grid-input.js':        1,
    'link-designer-grid.js':              1,
    'link-designer-import.js':            3,
    'link-designer-queued-saves.js':      1,
    'link-designer-shortlist.js':         1,
    'link-designer-target-sets-store.js': 6,
    'link-designer-target-sets.js':       3,
    'link-designer-today.js':             2,
    'link-designer-window.js':            3,
    'links-selector-app.js':              3,
    'login-core.js':                      1,
    'ls.js':                              4,
    'nav-bell.js':                        1,
    'nav-destinations.js':                1,
    'nav-drawer-lightboxes.js':           2,
    'nav-latest-doc.js':                  3,
    'nav-panel.js':                       3,
    'notice-archive.js':                  2,
    'operations-account-setup.js':        5,
    'operations-accounts.js':             8,
    'operations-al-save.js':              4,
    'operations-app.js':                  1,
    'operations-doc-links.js':            7,
    'operations-errors.js':               2,
    'operations-reset.js':                2,
    'operations-roster-upload.js':        6,
    'operations-speed.js':                3,
    'overlay-focus.js':                   4,
    'overlay-history.js':                 2,
    'overlay.js':                         7,
    'override-compare.js':                6,
    'override-utils.js':                  2,
    'overtime-app.js':                    21,
    'overtime-data.js':                   2,
    'overtime-form.js':                   10,
    'overtime-format.js':                 3,
    'overtime-manager.js':                8,
    'overtime-review-controller.js':      10,
    'own-password.js':                    5,
    'page-start.js':                      1,
    'password-force.js':                  3,
    'paycalc-app.js':                     5,
    'paycalc-backpay.js':                 1,
    'paycalc-calc.js':                    3,
    'paycalc-form-data.js':               3,
    'paycalc-format.js':                  2,
    'paycalc-grade-setting.js':           1,
    'paycalc-hpp-reads.js':               1,
    'paycalc-inputs.js':                  1,
    'paycalc-inventory.js':               1,
    'paycalc-migrations.js':              1,
    'paycalc-period-merge.js':            2,
    'paycalc-result-headline.js':         2,
    'paycalc-roster-hint.js':             8,
    'paycalc-store.js':                   2,
    'paycalc-transfer.js':                1,
    'paycalc-year-card.js':               4,
    'paycalc-ytd-card.js':                1,
    'pdf-viewer.js':                      5,
    'perf-reporter.js':                   6,
    'perf-stats.js':                      1,
    'print-guard.js':                     1,
    'roster-cell-rules.js':               3,
    'roster-entry-control.js':            20,
    'roster-import-save.js':              2,
    'roster-review-rows.js':              1,
    'roster-review-states.js':            11,
    'select-sheet.js':                    5,
    'session.js':                         1,
    'settings-app.js':                    2,
    'settings-install-card.js':           1,
    'settings-password-card.js':          1,
    'slow-save.js':                       1,
    'sw-register.js':                     2,
    'text-scale.js':                      1,
    'tips-lightbox.js':                   2,
    'trains-app.js':                      2,
    'trains-render.js':                   2,
    'trains-stations.js':                 1,
    'two-tap.js':                         2,
    'unsaved-draft.js':                   4,
    'write-gate.js':                      1,
    'functions/account-lifecycle.js':     3,
    'functions/account-rules.js':         3,
    'functions/doc-link-rotation.js':     1,
    'functions/doc-url-core.js':          3,
    'functions/error-log-notify.js':      2,
    'functions/index.js':                 2,
    'functions/member-identity.js':       1,
    'functions/overtime-core.js':         6,
    'functions/overtime.js':              4,
    'functions/request-helpers.js':       2,
    'functions/reset-request.js':         2,
    'functions/roster-geometry.js':       4,
    'functions/roster-parse-helpers.js':  4,
    'functions/roster-prompt.js':         1,
    'functions/roster-sunday-repair.js':  1,
};

/**
 * The served scripts' opt-outs. Each is a URL import the checker cannot resolve (the Firebase SDK from
 * gstatic, in firebase-client.js) or a library put on `window` at run time (Mammoth, in huddle.js). The
 * vendored `purify.es.mjs` is not ours to annotate, and `.mjs` is not counted. Ratcheted like `{any}`.
 */
const OPT_OUT_CEILINGS = {
    'firebase-client.js': 4,
    'huddle.js':          1,
};

const SCANNED = [
    ...readdirSync(REPO_ROOT).filter(f => f.endsWith('.js') && !NOT_SERVED.has(f)),
    ...readdirSync(new URL('functions/', REPO_ROOT)).filter(f => f.endsWith('.js')).map(f => `functions/${f}`),
].sort();

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT), 'utf8');
const countAny = (/** @type {string} */ src) => src.split('{any}').length - 1;
/** A directive opens its comment; a line that only MENTIONS one (calendar-huddle-viewer.js names purify's) is prose. */
const countOptOuts = (/** @type {string} */ src) => (src.match(/^\s*(\/\/|\/\*+)\s*@ts-(ignore|expect-error|nocheck)\b/gm) || []).length;

/**
 * Every file whose count differs from its figure, and every figure naming a file that is gone.
 * @param {Record<string, number>} ceilings @param {(src: string) => number} count
 */
function drift(ceilings, count) {
    /** @type {string[]} */ const rose = [];
    /** @type {string[]} */ const fell = [];
    for (const f of SCANNED) {
        const n = count(read(f));
        const cap = ceilings[f] ?? 0;
        if (n > cap) rose.push(`${f}: ${n} (its figure is ${cap})`);
        else if (n < cap) fell.push(`${f}: ${n} — lower its figure from ${cap} to ${n}`);
    }
    const gone = Object.keys(ceilings).filter(f => !SCANNED.includes(f));
    return { rose, fell, gone };
}

describe('`{any}` in a served file only goes down', () => {
    test('the scan finds the app and the Functions', () => {
        // A scan that reads nothing would pass every assertion below.
        assert.ok(SCANNED.length > 300, `only ${SCANNED.length} served scripts found — the scan is wrong`);
        assert.ok(SCANNED.includes('roster-data.js') && SCANNED.includes('functions/index.js')
            && SCANNED.includes('service-worker.js'), 'the scan misses a served script it must read');
    });

    test('no file holds more `{any}` than its figure', () => {
        const { rose } = drift(ANY_CEILINGS, countAny);
        assert.deepEqual(rose, [],
            'these hold more `{any}` than they did — give the value its real type (a typedef in the module '
            + 'that owns the shape, an `import(...)` type, a DOM type), or `unknown` with a check; where '
            + 'there honestly is none, a one-line reason beside it and a raised figure:\n  ' + rose.join('\n  '));
    });

    test('no figure is above its file’s count, and none names a file that is gone', () => {
        const { fell, gone } = drift(ANY_CEILINGS, countAny);
        assert.deepEqual(fell, [], 'the ratchet turns one way — bring each figure down with its file:\n  ' + fell.join('\n  '));
        assert.deepEqual(gone, [], `these figures name files that no longer exist: ${gone.join(', ')}`);
    });

    test('the checker is switched off nowhere new', () => {
        const { rose, fell, gone } = drift(OPT_OUT_CEILINGS, countOptOuts);
        assert.deepEqual([...rose, ...fell, ...gone], [],
            '`@ts-ignore` / `@ts-expect-error` / `@ts-nocheck` in a served script moved from the figures here:\n  '
            + [...rose, ...fell, ...gone].join('\n  '));
    });
});
