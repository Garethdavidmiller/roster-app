// @ts-check
/**
 * link-designer-target-sets.js — the SAVED SETS of generator targets, and who may overwrite each one.
 *
 * ── WHY THIS EXISTS ────────────────────────────────────────────────────────────────────────────
 *
 * Owner, Aug 2026: "I want others to be able to mess about but not lose my shift times set." The per-design working
 * copy in localStorage is per-DEVICE and per-DESIGN — invisible to other designers. So named sets live in a shared
 * Firestore collection (`linkTargetSets`) with ONE server-enforced rule: anyone may save a NEW set; only its creator —
 * or the admin — may overwrite or delete it. A colleague gets a working copy to change freely and keeps their version
 * AS THEIR OWN set; `firestore.rules` refuses the write, not merely "please don't".
 *
 * ── WHERE EACH PIECE OF THE RULE LIVES ─────────────────────────────────────────────────────────
 *
 * `canOverwriteTargetSet` is the CLIENT's copy of the ownership rule, for the button, not security: it decides whether
 * "Save changes" is offered, because a button that permission-denies after a tap is worse than one saying up front
 * whose set this is. The app RELIES on `firestore.rules` (creator or admin; `createdBy` immutable on update, pinned to
 * the writer's own `name` claim on create, so ownership cannot be forged or transferred). If they drift, the server
 * wins and the button lies — which is why the rules test asserts the server side of every case this module's test
 * asserts.
 *
 * ── `targetSetFromDoc` IS A TRUST BOUNDARY, like `validateBackup` and `parseDesignImport` ──────
 *
 * A set is a document three designers can write, feeding the table the generator builds from. A corrupt one becomes a
 * REFUSAL (null — the picker skips it), never a half-set: three rows missing looks like a lighter week, and every
 * downstream panel reports confidently about it. A count must be one the generator accepts (`bad-target`), and a time
 * must be a CEA shift as the Custom… box would write it (`isSetupShiftTime`): the generator reads a night or wrapping
 * time without complaint, and the rules check nothing inside `slots`, so this is where "no night time is offered
 * anywhere" is kept for a setup (generator audit, 16 Dec 2026). `targetSetProblem` refuses the same times before a
 * save, so nothing this reader would skip is ever written.
 *
 * Pure — no DOM, no Firebase. The caller injects the timestamp (`serverTimestamp()`), the seam
 * `link-designer-design-doc.js` uses, so this is testable in Node without mocks.
 */

import { ROTATING_LINES, normaliseCustomShift } from './link-designer-design.js';

/** The longest a set name may be — the bound `firestore.rules` puts on a set's name (a design's is 100). */
export const MAX_SET_NAME = 60;

/** The most rows a set may carry — far above any real table, the default included. */
export const MAX_SET_SLOTS = 60;

/** The most spare lines a set may carry — the rules refuse `spareLines >= 30` (v24.38). */
export const SPARE_WEEKS_CAP = 29;

/**
 * Why this table cannot be saved as a set, in words for the designer, or null when it can. The rules refuse a set with
 * no rows or too many spare lines, and reaching them reported "check you're signed in" — true of nothing.
 * @param {{ slots: any[], spareLines: number }} table
 * @returns {string|null}
 */
export function targetSetProblem(table) {
    if (!table.slots.length) return 'Add at least one shift row before saving a staffing setup.';
    if (table.slots.length > MAX_SET_SLOTS) return `A staffing setup can hold at most ${MAX_SET_SLOTS} rows.`;
    // The rules' cap is above the rotation, so the designer is told the card's own limit — one line short of the
    // rotation, the box's `max` — not a number no link of this length can have.
    const cap = Math.min(SPARE_WEEKS_CAP, ROTATING_LINES - 1);
    if (table.spareLines > cap) return `Cover weeks can be at most ${cap} — a staffing setup needs at least one working line.`;
    const night = table.slots.find(s => !isSetupShiftTime(s?.time));
    if (night) {
        const shown = String(night?.time ?? '').trim();
        return `${shown ? `“${shown}”` : 'A row with no shift time'} can't go in a staffing setup — a shift has to start between 04:00 and 20:59 and finish the same day.`;
    }
    return null;
}

/**
 * A time a setup may hold: exactly what `normaliseCustomShift` would write — a CEA shift in canonical form. Not merely
 * its SHAPE: "22:00-06:00" has the shape and is a night (see the header). Also the reader of a table remembered on
 * this device (`link-designer-generator-targets.js`).
 * @param {unknown} time
 */
export function isSetupShiftTime(time) {
    return typeof time === 'string' && normaliseCustomShift(time) === time;
}

/** A usable headcount: a non-negative integer (the generator refuses anything else as bad-target). */
const okCount = (/** @type {any} */ n) => Number.isInteger(n) && n >= 0;

/**
 * A saved set read from a Firestore document — or null, never a half-set.
 *
 * @param {string} id
 * @param {any} data
 * @returns {{ id: string, name: string, slots: Array<{time: string, weekday: number, sat: number, sun: number}>,
 *            spareLines: number, createdBy: string, updatedBy: string, updatedAt: any }|null}
 */
export function targetSetFromDoc(id, data) {
    if (!data || typeof data !== 'object') return null;
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if (!name || name.length > MAX_SET_NAME) return null;
    // `createdBy` is the ownership key — a set without one cannot be protected, so it cannot be
    // a set. (The rules make it unwritable-without, so this refuses only hand-made corruption.)
    if (typeof data.createdBy !== 'string' || !data.createdBy) return null;
    if (!Array.isArray(data.slots) || data.slots.length === 0 || data.slots.length > MAX_SET_SLOTS) return null;
    if (!Number.isInteger(data.spareLines) || data.spareLines < 0) return null;
    const slots = [];
    for (const s of data.slots) {
        if (!s || !isSetupShiftTime(s.time)) return null;
        if (!okCount(s.weekday) || !okCount(s.sat) || !okCount(s.sun)) return null;
        slots.push({ time: s.time, weekday: s.weekday, sat: s.sat, sun: s.sun });
    }
    return {
        id, name, slots,
        spareLines: data.spareLines,
        createdBy:  data.createdBy,
        updatedBy:  typeof data.updatedBy === 'string' ? data.updatedBy : data.createdBy,
        updatedAt:  data.updatedAt ?? null,
    };
}

/**
 * The document payload for saving a set — fresh copies throughout, so the working table (edited in place by the
 * generator) and the saved snapshot never share objects.
 *
 * `createdBy` on CREATE must be the writer's own name (the rules refuse anything else). On OVERWRITE the caller passes
 * the existing `createdBy` unchanged: the rules refuse an update that moves it.
 * @param {{ name: string, slots: Array<{time: string, weekday: number, sat: number, sun: number}>, spareLines: number }} table
 * @param {string} createdBy  the owner this document records
 * @param {string} updatedBy  whoever is writing now
 * @param {any} now           serverTimestamp() from the caller — injected so this stays pure
 */
export function targetSetPayload(table, createdBy, updatedBy, now) {
    return {
        name: String(table.name).trim().slice(0, MAX_SET_NAME),
        slots: table.slots.map(s => ({ time: s.time, weekday: s.weekday, sat: s.sat, sun: s.sun })),
        spareLines: table.spareLines,
        createdBy,
        updatedBy,
        updatedAt: now,
    };
}

/**
 * May this user overwrite (or delete) this set? The creator or the admin — nobody else. The client half of the server
 * rule (see the header).
 * @param {{ createdBy: string }} set
 * @param {string|null|undefined} userName
 * @param {boolean} [isAdmin]
 */
export function canOverwriteTargetSet(set, userName, isAdmin = false) {
    if (isAdmin === true) return true;
    return !!userName && set.createdBy === userName;
}

/**
 * What the sets row should SAY and OFFER about the picked set. Its own function because every defect here was a wrong
 * SENTENCE, not wrong data ("yours to change…" said to the admin over somebody else's set, false on both halves);
 * pinned case by case in `link-designer-target-sets.test.mjs`.
 *
 * Two INDEPENDENT questions, joined (collapsing them into one is what kept going wrong):
 *
 *   · WHOSE is it — ownership, deciding what the buttons may offer. Being ALLOWED to overwrite (the admin) is not
 *   OWNING, and the sentence must not claim the second from the first.
 *   · WHERE IS THE TABLE relative to it — not loaded, loaded and matching, or loaded and since changed — so "Save
 *   changes" is not a leap of faith about whether the screen is the set or your own work about to overwrite it.
 * @param {{ name: string, createdBy: string }|null} set   the picked set, or null for none
 * @param {{ userName?: string|null, isAdmin?: boolean, isLoaded?: boolean, changed?: boolean }} ctx
 * @returns {{ owned: boolean, canWrite: boolean, canDelete: boolean, text: string }}
 */
export function describeSetState(set, ctx = {}) {
    const { userName = null, isAdmin = false, isLoaded = false, changed = false } = ctx;
    if (!set) {
        return {
            owned: false, canWrite: false, canDelete: false,
            text: 'Save these staffing numbers so you or another designer can use them again.',
        };
    }
    const owned    = !!userName && set.createdBy === userName;
    const canWrite = canOverwriteTargetSet(set, userName, isAdmin);
    // Deleting and overwriting are the same rule in `firestore.rules`, so the same answer here — a separate field
    // because they are different BUTTONS, so a future rule separating them needs no call-site change.
    const canDelete = canWrite;

    // Short sentences, and no dash inside a clause: the name is already joined to the rest with one,
    // and a second inside the ownership clause made the line read as a list of fragments.
    const whose = owned
        ? 'yours to change.'
        : canWrite
            ? `saved by ${set.createdBy}. You can overwrite it as the admin.`
            : `saved by ${set.createdBy}. Only they or the admin can change it.`;

    const where = !isLoaded
        ? 'Press Use setup to bring these shift times into the table.'
        : !changed
            ? 'Loaded — the table above still matches it.'
            : canWrite
                ? 'You have changed the table since loading it — Save changes updates the setup, Save as new keeps both.'
                : 'You have changed the table since loading it — Save as new keeps your version, theirs untouched.';

    return { owned, canWrite, canDelete, text: `${set.name} — ${whose} ${where}` };
}

/**
 * Picker order: name, case-insensitively, ties by id so the order is total and stable.
 * @param {Array<{name: string, id: string}>} sets
 */
export function sortTargetSets(sets) {
    return [...sets].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id));
}

/**
 * What the saved-set picker may SAY about a list it might not have. An empty array renders "No saved sets yet", so a
 * dropped connection, a rules refusal and a genuinely empty account were one sentence — wrong twice over, because the
 * sets are SHARED: a designer whose Wi-Fi dropped is told colleagues' sets do not exist, reading as deletion. (Awaiting
 * `sessionReady` removed one CAUSE of that sentence; these states remove the failure mode.)
 *
 * Four states, because absence and ignorance are different answers — the rule behind the calendar's knowledge states.
 * `usable` is the load-bearing field: false whenever the list is not known complete, so no control may act against it.
 * @param {'loading'|'ready'|'error'} status
 * @param {Array<any>} [sets] the rows, when there are any to show
 * @returns {{ placeholder: string|null, hint: string|null, canRetry: boolean, usable: boolean }}
 */
export function describeSetList(status, sets = []) {
    if (status === 'loading') {
        return { placeholder: 'Loading staffing setups…', hint: 'Looking for saved staffing setups…', canRetry: false, usable: false };
    }
    if (status === 'error') {
        return {
            placeholder: 'Staffing setups unavailable',
            // Says what is NOT known, without guessing the cause: offline, signed out and a rules refusal are
            // indistinguishable here, and naming the wrong one sends the designer to fix what is not broken.
            //
            // AND IT MAY NOT REASSURE BEYOND WHAT IT KNOWS: "Your sets have not been deleted" claims something about
            // the SETS, which a failed read knows nothing of. It speaks about the ERROR instead — the one thing we can
            // vouch for — carrying the reassurance a designer needs: this screen is not evidence of loss.
            hint: 'Couldn’t load the saved staffing setups, so this list is not showing them. This error does not mean they were deleted — check your connection and try again.',
            canRetry: true,
            usable: false,
        };
    }
    if (!sets.length) {
        return { placeholder: 'No staffing setups saved yet', hint: null, canRetry: false, usable: true };
    }
    return { placeholder: null, hint: null, canRetry: false, usable: true };
}
