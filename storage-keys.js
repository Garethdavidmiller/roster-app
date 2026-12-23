// @ts-check
/**
 * storage-keys.js — single source for the CROSS-FILE storage keys.
 *
 * localStorage, with ONE deliberate sessionStorage exception (`SW_UPDATE_RELOAD`), whose comment says why it
 * is here and why it does not go through `ls.js`.
 *
 * Only keys shared by more than one module live here; per-module keys stay in their file (the paycalc
 * namespace is built by `pcPrefix()` in paycalc-migrations.js — do NOT add those here). A one-character key
 * typo silently loses staff data with no error, so ONE spelling per shared key is a real safety property, not
 * tidiness.
 *
 * Always read/write these via `lsGet`/`lsSet`/`lsDel` from ls.js — never `localStorage` directly.
 */

/**
 * The member selected in the roster view — shared by the calendar member selector (calendar-member.js) and
 * admin's member context bar (admin-app.js), so the two pages stay in sync.
 */
export const SELECTED_MEMBER = 'myb_roster_selected_member';

/**
 * Whether the Calendar is in TEAM WEEK VIEW — written by calendar-team-view.js on every toggle, read at boot
 * by calendar-app.js (which surface to build). A drifted spelling would make `lsGet` return null and a Team
 * View member silently boot into the month grid.
 */
export const TEAM_VIEW = 'myb_team_view';

/**
 * The member's OWN roster, kept so the Calendar opens instantly. Written and read only by
 * calendar-snapshot.js; DELETED by session.js `clearSession()` (every sign-out) — a typo here would leave a
 * member's shifts on a shared device.
 */
export const CALENDAR_SNAPSHOT = 'myb_cal_snapshot';

/**
 * The one-off notification prompt has been answered on this device, so it is not asked again: set by its own "Not now"
 * and by a turn-on answered anywhere (calendar-notif-prompt.js, notif.js), read by calendar-notif-prompt.js alone.
 */
export const NOTIF_PROMPT_DONE = 'myb_notif_prompt_done';

/**
 * Prefix (+ member name) of the one-shot "a real sign-in just happened" marker that triggers the forced
 * set-password overlay — AUTH_AND_SESSIONS.md → "The forced password overlay". WRITTEN by login-core.js
 * (`holdPasswordMarker`, as a typed attempt starts; login-overlay.js's `opened` writes it again) and CONSUMED
 * by password-force.js. The marker keeps the overlay to real sign-ins only: without it the compel would
 * ambush a member on an ordinary page load.
 */
export const PW_FORCE_PENDING_PREFIX = 'myb_pw_force_pending_';

/**
 * The one-shot "this load followed a release" marker — a `Date.now()` stamp WRITTEN by sw-register.js as it
 * commits an update reload, CONSUMED by perf-reporter.js on the next load (`readyUpdate`). The writer and
 * reader are different pages of the same visit.
 *
 * **It is sessionStorage, not localStorage**, deliberately: it describes ONE tab's journey and must die with
 * the tab. So it is read and written directly (in a try/catch — iOS private mode throws), NOT through the
 * localStorage-only `ls.js` wrappers. It is here for a single spelling: a drifted one is silent AND
 * self-concealing — `readyUpdate` never records, and the App Speed block does not render, which reads as "no
 * release has ever reloaded anybody".
 */
export const SW_UPDATE_RELOAD = 'myb_perf_sw_reload';

/**
 * The Links Selector's two keys, here although one module writes them (links-selector-app.js): the browser specs spell
 * them too (seeding a first visit, reading what this device kept), and a page module cannot be imported outside a page.
 * One spelling, so a renamed key fails the specs rather than leaving them seeding a key nothing reads.
 * `SELECTOR_CHOICE` — the week this device last chose ({ line }), nothing about the person.
 * `SELECTOR_WELCOME_SEEN` — the ? panel has opened by itself on a first visit, so it does not open by itself again.
 */
export const SELECTOR_CHOICE = 'myb_links_selector_choice';
export const SELECTOR_WELCOME_SEEN = 'myb_links_selector_welcome_seen';

/*
 * `NOTICE_PW_OWN_DONE` is gone on purpose: the replacement notice is addressed to the SIGNED-OUT
 * (`calendar-access-core.js` → `noticeAudienceAllows`), so no second page has to retire it. Devices still
 * hold the old `myb_notice_pw_own_2026_done` string — an inert orphan: nothing reads it, and unlike the
 * paycalc device flags (see RETIRED_DEVICE_KEYS) no code path reclassifies an unknown notice key.
 */

/**
 * A copy of the Pay Calculator's figures was made ('1') or a download of one started ('started') AT THE OLD ADDRESS — written there by old-address.js, read there by
 * mirror-gate.js (a classic script, so its copy is held equal by mirror-gate.test.mjs): “We’ve moved” then asks less.
 */
export const OLD_PAY_SAVED = 'myb_old_pay_saved';
