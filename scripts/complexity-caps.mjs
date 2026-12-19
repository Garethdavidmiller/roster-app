// @ts-check
/**
 * complexity-caps.mjs — how tangled one function may be: a CEILING for every function, and a RATCHET for the few
 * already past it. Read by eslint.config.js (the `complexity` rule); `npm run lint` then runs
 * scripts/check-complexity-caps.mjs, which keeps each cap at its file's worst figure. DATA ONLY: the config imports
 * this, and a checker here would deadlock (ESLint loading the config that imports the module still running it).
 *
 * ── WHAT IS MEASURED ────────────────────────────────────────────────────────────────────────────
 *
 * ESLint's `complexity`: one, plus one for each branch a function can take (`if`, `?:`, `&&`, `||`, `??`, each
 * `case`, each loop, each `catch`). It counts paths a reader must hold in their head and a test must reach, which
 * is the cost this guards. Served code only — the root's modules and the Cloud Functions; tests and scripts are not
 * held to it.
 *
 * ── THE RULE ─────────────────────────────────────────────────────────────────────────────────────
 *
 * No function past CEILING (30, set 18 Dec 2026 from an outside audit of v29.65: 59 of 7,991 functions were over it).
 * The files that already hold one carry a CAP, their worst function's figure on the day it was measured, and may not
 * pass it. ESLint caps a FILE, not a function, so a cap also lets another function in that file grow up to it: the
 * cap is a ceiling on the file's worst, never permission. A new function there is held to CEILING by review, as
 * everywhere.
 *
 * ⚠️ THESE MAY ONLY GO DOWN, and they must: the check fails on a cap above its file's worst figure, naming the figure
 * to write, so a function made simpler gives its room back at once. A raise is a decision argued in its commit —
 * the usual answer is to split the function, as `parseQuestion` (trains-question.js) was in v29.71: 221 to 50, by phase,
 * each move checked against the old reader on every captured question.
 */

/** No served function may branch more than this. */
export const CEILING = 30;

/** The files whose worst function was over CEILING when measured — that worst figure, which it may not pass. */
export const CAPS = {
    'admin-al-spare-note.js':            40,
    'admin-booked-periods.js':           49,
    'admin-range-booking.js':            61,
    'admin-rangepicker.js':              39,
    'admin-saved-changes.js':            43,
    'admin-week-collect.js':             31,
    'admin-week-editor.js':              58,
    'al-leave-compare.js':               74,
    'al-leave-file.js':                  105,
    'al-leave-log.js':                   57,
    'al-leave-plan.js':                  44,
    'al-leave-save.js':                  36,
    'calendar-al-lightbox.js':           88,
    'calendar-keyboard.js':              34,
    'calendar-member.js':                39,
    'calendar-renderer.js':              74,
    'calendar-team-view.js':             39,
    'clock-input.js':                    34,
    'functions/auth-endpoints.js':       53,
    'functions/huddle-ingest.js':        51,
    'functions/index.js':                64,
    'functions/roster-parse-helpers.js': 44,
    'link-designer-analysis.js':         96,
    'link-designer-app.js':              38,
    'link-designer-build-button.js':     32,
    'link-designer-design-header.js':    86,
    'link-designer-fatigue.js':          60,
    'link-designer-import.js':           36,
    'links-selector-render.js':          39,
    'login-overlay.js':                  40,
    'mirror-gate.js':                    36,
    'nav-panel.js':                      38,
    'operations-account-setup.js':       38,
    'operations-al-sheet.js':            36,
    'operations-errors.js':              50,
    'paycalc-backpay.js':                101,
    'paycalc-calculate.js':              60,
    'paycalc-hpp-prior.js':              55,
    'paycalc-hpp.js':                    36,
    'paycalc-roster-hint.js':            31,
    'paycalc-roster-suggestions.js':     79,
    'paycalc-transfer.js':               31,
    'roster-review-rows.js':             52,
    'roster-review-states.js':           119,
    'session.js':                        49,
    'trains-app.js':                     37,
    'trains-cards.js':                    83,
    'trains-change.js':                  44,
    'trains-journey.js':                 39,
    'trains-next-card.js':               68,
    'trains-question.js':                50,
    'trains-render-journey.js':          119,
    'trains-render.js':                  58,
    'trains-stations.js':                40,
};

/** The served code this holds: what `npm run lint` lints and a device or the Functions runtime runs. */
export const SCOPE = ['*.js', 'functions/*.js'];
