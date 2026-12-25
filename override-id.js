// @ts-check
/**
 * override-id.js — the ONE document id a manual override for a member on a date is written to.
 *
 * ── WHY ──
 * With a random id per write, two editors who loaded the same day both delete the same old document (Firestore accepts
 * deleting what is gone) and each creates a new one, so two records survive for one member and date. The display picks
 * the newest; anything that COUNTS, leave above all, counts both. With a fixed id two saves of one day land on the SAME
 * document and the later one wins, with no read. firestore.rules holds an `m_` id to the name and date in its body, so
 * a change to its shape goes to the rules first, in their own push.
 *
 * ── WHAT IT DELIBERATELY DOES NOT COVER ──
 * Roster IMPORTS keep random ids: a manual record and an import for the same day coexist by design (the manual one
 * wins, `shouldReplaceOverride`), so they must never share one. Nor does it WARN the second editor: that is the save's
 * own check (`commitChecked`, admin-override-store.js); KNOWN_LIMITATIONS.md → "Two editors on one day" says what is
 * left.
 */

/**
 * `encodeURIComponent` because it is injective (two names can never meet on one id) and never emits `/`, the one
 * character a Firestore id cannot hold.
 * @param {string} memberName @param {string} date YYYY-MM-DD @returns {string}
 */
export function manualOverrideId(memberName, date) {
    return `m_${date}_${encodeURIComponent(memberName)}`;
}
