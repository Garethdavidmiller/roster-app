// @ts-check
/**
 * storage-keys.js — single source for the CROSS-FILE storage keys. Per-module keys stay in their file (the paycalc
 * namespace is built by `pcPrefix()` in paycalc-migrations.js — do NOT add those here). A one-character key typo
 * silently loses staff data with no error, so ONE spelling per shared key is a safety property.
 *
 * localStorage, read and written via ls.js, with ONE deliberate sessionStorage exception (`SW_UPDATE_RELOAD`).
 */

/** The member selected in the roster view, shared by the Calendar and Admin so the two stay in sync. Whoever signs in
 *  next starts without it, and without `TEAM_VIEW` (session.js → `saveSession`). */
export const SELECTED_MEMBER = 'myb_roster_selected_member';

/**
 * Is the Calendar in TEAM WEEK VIEW? Written by calendar-team-view.js, read at boot by calendar-app.js. A drifted
 * spelling silently boots a Team View member into the month grid.
 */
export const TEAM_VIEW = 'myb_team_view';

/**
 * The member's OWN roster, kept so the Calendar opens instantly (calendar-snapshot.js). DELETED by session.js
 * `clearSession()` — a typo here would leave a member's shifts on a shared device.
 */
export const CALENDAR_SNAPSHOT = 'myb_cal_snapshot';

/**
 * The one-off notification prompt has been answered on this device: by its own "Not now", or a turn-on answered
 * anywhere (calendar-notif-prompt.js, notif.js).
 */
export const NOTIF_PROMPT_DONE = 'myb_notif_prompt_done';

/**
 * Prefix (+ member name) of the one-shot "a real sign-in just happened" marker for the forced set-password overlay
 * (AUTH_AND_SESSIONS.md → "The forced password overlay"). WRITTEN by login-core.js (`holdPasswordMarker`),
 * CONSUMED by password-force.js. It says `'1'`, or `PW_FORCE_ASK` (auth-identity.js) for a sign-in on the surname.
 */
export const PW_FORCE_PENDING_PREFIX = 'myb_pw_force_pending_';

/**
 * The one-shot "this load followed a release" marker — a `Date.now()` stamp WRITTEN by sw-register.js as it commits
 * an update reload, CONSUMED by perf-reporter.js on the next load (`readyUpdate`).
 *
 * **sessionStorage, deliberately**: it describes ONE tab's journey and must die with the tab. So it is read and
 * written directly (in a try/catch — iOS private mode throws), NOT through ls.js. A drifted spelling conceals itself:
 * App Speed would read as "no release has ever reloaded anybody".
 */
export const SW_UPDATE_RELOAD = 'myb_perf_sw_reload';

/**
 * The Links Selector's two keys, here although one module writes them: the browser specs spell them too, and cannot
 * import a page module.
 * `SELECTOR_CHOICE` — the week this device last chose ({ line }), nothing about the person.
 * `SELECTOR_WELCOME_SEEN` — the ? panel has opened by itself on a first visit, so it does not again.
 */
export const SELECTOR_CHOICE = 'myb_links_selector_choice';
export const SELECTOR_WELCOME_SEEN = 'myb_links_selector_welcome_seen';

/** The Holiday Pay Premium notice's seen-flag, which the Pay page's notice and the Calendar's shorter one both answer. In
 *  paycalc-migrations.js → `_ACTIVE_DEVICE_KEYS` too: undeclared there, it reads as pay data with no owner. */
export const NOTICE_HPP_KEY = 'myb_pc_hpp_notice_2526_5_shown';

/**
 * A copy of the Pay Calculator's figures was kept ('1'), or only begun ('started': a download, or text copied), AT THE
 * OLD ADDRESS: written there by old-address.js, read there by mirror-gate.js (a classic script, its copy held equal by
 * mirror-gate.test.mjs).
 */
export const OLD_PAY_SAVED = 'myb_old_pay_saved';
