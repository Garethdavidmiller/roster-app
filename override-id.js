// @ts-check
/**
 * override-id.js — the ONE document id a manual override for a member on a date is written to.
 *
 * ── WHY ────────────────────────────────────────────────────────────────────────────────────────
 *
 * With a random id per write, two editors who loaded the same day both delete the same old document —
 * Firestore accepts deleting what is gone — and each creates its own new one, so two records survive for one
 * member and date (reproduced). The display picks the newest and hides the other until the newest is removed;
 * and anything that COUNTS — leave taken, booked, the entitlement a manager books against — counts both.
 *
 * A fixed id makes that impossible rather than unlikely: Firestore holds one document per id, so two saves of
 * one day land on the SAME document and the later one wins — exactly what two saves made one after the other
 * already did. It is server-enforced identity with no rules change and no read.
 *
 * ── WHAT IT DELIBERATELY DOES NOT COVER ────────────────────────────────────────────────────────
 *
 * Roster IMPORTS keep random ids: a manual record and an import for the same day coexist by design (the
 * manual one wins, `shouldReplaceOverride` in override-utils.js), so they must never share one. Nor does it
 * WARN the second editor: that is the save's own check, which reads each day it writes in the same
 * transaction (`commitChecked`, admin-override-store.js) — KNOWN_LIMITATIONS.md → "Two editors on one day"
 * for what it still leaves offline.
 *
 * Its own module, and not override-utils.js: that file is the rules a day is judged by, and an id is how a
 * record is NAMED — one pure function with no rule in it.
 */

/**
 * `encodeURIComponent` because it is injective — two names can never meet on one id — and never
 * emits `/`, the one character a Firestore id cannot hold.
 * @param {string} memberName @param {string} date YYYY-MM-DD @returns {string}
 */
export function manualOverrideId(memberName, date) {
    return `m_${date}_${encodeURIComponent(memberName)}`;
}
