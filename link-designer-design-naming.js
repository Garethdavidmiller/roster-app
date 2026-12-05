// @ts-check
/**
 * link-designer-design-naming.js — what a design or a staffing setup may be CALLED.
 *
 * One owner for a real invariant: four naming flows — new, import, duplicate, rename — plus the saved setups must reach
 * the same answer.
 *
 * THE RULE. Two designs called "Option A" are distinct to Firestore (keyed on a document id) and indistinguishable to a
 * person offered a NAME in a dropdown. Once the list drives Compare, Delete and shared setups — all acting on the row
 * you point at, by reading — the failure is quiet and it is somebody else's work: you compare against, or delete, the
 * wrong "Option A".
 *
 * IT REFUSES RATHER THAN DISAMBIGUATING SILENTLY: auto-renaming to "Option A — copy" unsaid leaves a designer certain
 * they saved "Option A" and unable to find it. `proposeCopyName` is for the ONE flow where a new name is the point —
 * Duplicate, whose pre-filled suggestion the designer sees and can edit.
 *
 * WHAT IT GUARANTEES IS NARROWER THAN "NO DUPLICATES EXIST": it checks the list this browser loaded, so two designers
 * can each create "Option B" before either sees the other's (random ids, both writes succeed). Closing that needs a
 * server-owned uniqueness key, deliberately not built; KNOWN_LIMITATIONS.md records it.
 *
 * CASE- AND SPACE-INSENSITIVE, because the collision is what a reader's eye makes of two rows: "Option A", "option a"
 * and "Option A" are one name in a dropdown.
 *
 * Pure — no DOM, no Firebase — so designs and setups can both use it, testable in Node
 * (link-designer-design-naming.test.mjs).
 */

/** The Firestore rule (v17.02) rejects a `name` longer than this; the client caps it so an
 *  over-long name is a message rather than a silent `catch { console.error }`. */
export const MAX_DESIGN_NAME = 100;

/**
 * The form a name is COMPARED in. Never stored — what the designer typed is what is saved.
 * @param {string|null|undefined} name
 */
export function nameKey(name) {
    return String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * The existing entry this name would be confused with, or null. `exceptId` is load-bearing on RENAME: an entry never
 * collides with itself, or correcting your own design's capitalisation would refuse.
 * @param {string} name
 * @param {Array<{id?: string, name?: string}>} existing
 * @param {string|null} [exceptId]
 * @returns {{id?: string, name?: string}|null}
 */
export function nameConflict(name, existing = [], exceptId = null) {
    const key = nameKey(name);
    if (!key) return null;
    return existing.find(e => e && e.id !== exceptId && nameKey(e.name) === key) || null;
}

/**
 * Decide a typed name, for every flow — one answer, so the four prompts cannot drift. Returns `{ ok }` plus the
 * MESSAGE; the caller owns where it appears, the only part that differs.
 * @param {string} name
 * @param {{ existing?: Array<{id?: string, name?: string}>, exceptId?: string|null, noun?: string }} [ctx]
 * @returns {{ ok: boolean, reason?: 'empty'|'too-long'|'duplicate', message?: string }}
 */
export function checkName(name, ctx = {}) {
    const { existing = [], exceptId = null, noun = 'design' } = ctx;
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return { ok: false, reason: 'empty', message: `Give the ${noun} a name first.` };
    if (trimmed.length > MAX_DESIGN_NAME) {
        return { ok: false, reason: 'too-long',
                 message: `That name is too long. A name can be up to ${MAX_DESIGN_NAME} characters.` };
    }
    const clash = nameConflict(trimmed, existing, exceptId);
    if (clash) {
        // Names the EXISTING one back, because "already used" on its own invites the designer to
        // assume they mis-clicked. Quoting it is what makes the refusal checkable against the list.
        return { ok: false, reason: 'duplicate',
                 message: `There is already a ${noun} called “${clash.name}”. Pick a different name — two with the same name cannot be told apart in the list.` };
    }
    return { ok: true };
}

/**
 * Decide a typed DESIGN name: `checkName` against the saved designs, then the shortlisted proposals — they share the
 * picker and Compare chips, where two of one name cannot be told apart, and a proposal cannot be renamed. One answer
 * for New, Save as…, Save a copy as…, Rename and Import. Proposal names are passed IN: importing
 * link-designer-proposals.js here would be a cycle.
 * @param {string} name
 * @param {{ designs?: Array<{id?: string, name?: string}>, proposalNames?: Iterable<{id?: string, name?: string}>, exceptId?: string|null }} [ctx]  `proposalNames`: `PROPOSAL_NAMES`, every name each proposal is shown under
 */
export function checkDesignName(name, { designs = [], proposalNames = [], exceptId = null } = {}) {
    const asDesign = checkName(name, { existing: designs, exceptId, noun: 'design' });
    if (!asDesign.ok) return asDesign;
    return checkName(name, { existing: [...proposalNames], noun: 'shortlisted proposal' });
}

/**
 * A free name for a copy: "X — copy", then "X — copy 2", "X — copy 3"… — unnumbered first, as a person writes it. Bounded,
 * returning the last candidate if every one is taken; the caller still runs `checkName`, so exhaustion is an ordinary
 * refusal, not a loop.
 *
 * **THE ROOM FOR THE SUFFIX IS RESERVED BEFORE THE CANDIDATE IS BUILT.** Trimming to `MAX_DESIGN_NAME` afterwards cuts
 * the suffix — the only part that makes the name new:
 *
 *   · at exactly `MAX_DESIGN_NAME` it removed the whole " copy" and proposed the SOURCE NAME BACK, which `checkName`
 *   then refused — the app arguing with its own suggestion;
 *   · between `MAX_DESIGN_NAME - 4` and `- 1` it removed PART of the suffix ("…BBBB c"), which conflicts with nothing
 *   and is silently ACCEPTED — the worse of the two.
 *
 * So the stem is cut per candidate to fit the suffix about to be added (" — copy" and " — copy 99" differ). `trimEnd`,
 * so a cut on a space does not put two before the dash. One suffix for every copy the page names, a proposal's too
 * (link-designer-proposals.js → `proposalCopyName`).
 * @param {string} base @param {Array<{id?: string, name?: string}>} existing
 */
export function proposeCopyName(base, existing = []) {
    const stem = String(base ?? '').trim() || 'Design';
    const fit = (/** @type {string} */ suffix) =>
        `${stem.slice(0, Math.max(1, MAX_DESIGN_NAME - suffix.length)).trimEnd()}${suffix}`;
    let candidate = fit(' — copy');
    for (let n = 2; n <= 99 && nameConflict(candidate, existing); n++) candidate = fit(` — copy ${n}`);
    return candidate;
}
