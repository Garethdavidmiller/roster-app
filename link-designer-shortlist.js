// @ts-check
/**
 * link-designer-shortlist.js — "Keep only the shortlist": the admin's one-off clear-out of the OLDER saved designs
 * (owner, 2 Nov 2026).
 *
 * ── WHAT THE OWNER ASKED FOR ───────────────────────────────────────────────────────────────────
 *
 * "Put the new shortlist proposals as the saved options in the links designer. Remove the older ones." — and then: "The
 * shortlist should be read only." So the shortlist is NOT touched: the built-in designs (`link-designer-proposals.js`)
 * stay read-only at the top of the picker (owner, 3 Oct 2026), and what goes is everything saved before them. The
 * dialog names the shortlist from that list, so it says the right three whichever they are.
 *
 * ── WHY ONE DELIBERATE PRESS, AND NOT A MOVE ON PAGE OPEN ──────────────────────────────────────
 *
 * Unlike the old-length designs' automatic move (`isPre26Design`):
 *
 *  1. "Older" means EVERY design saved before the shortlist was settled, whoever saved it — not a shape a rule can
 *     recognise. Automatically, it would run on the first device to open the page, and the bin would name that person
 *     as having deleted three people's work.
 *  2. Only the owner can see which designs that is. One press, behind a dialog LISTING them by name and last saver,
 *     shows exactly what will move before anything does — and can be cancelled.
 *  3. A move on open would act on every page load meeting an old design — the whole Link Designer test suite included,
 *     which seeds old designs.
 *
 * Nothing is destroyed: a moved design keeps its patterns in Recently deleted. A RESTORE stamps a new `updatedAt`, so a
 * restored design is no longer "older" and is never offered again.
 *
 * ── WHAT "OLDER" MEANS ─────────────────────────────────────────────────────────────────────────
 *
 * **Last saved before `OLDER_BEFORE`** — the start of 2 Nov 2026, the day the owner asked. A FIXED date, not "before
 * this press": a design saved after the release is new work and must never be swept up later. It also makes the row go
 * away by itself once nothing matches, with no flag stored anywhere. An unreadable save time is left alone: not knowing
 * is not "older".
 *
 * Pure — no DOM, no Firebase. The move is the store's `binIfStill`, which asks `isOlderDesign` again INSIDE its
 * transaction, so a design a colleague saved after the dialog opened is spared; the press is
 * `link-designer-design-library.js`.
 */

import { PROPOSALS, proposalDisplayName } from './link-designer-proposals.js';

/** The start of 2 Nov 2026 (UTC): a design last saved before this is one of the "older ones". */
export const OLDER_BEFORE = Date.UTC(2026, 10, 2);

/** The most designs the confirm dialog names one by one; the rest are counted. */
export const LISTED_IN_DIALOG = 12;

/**
 * When a design was last saved, in ms — from a Firestore Timestamp, a Date or a number — or null.
 * @param {any} v
 */
function savedMs(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.getTime();
    const ms = typeof v?.toMillis === 'function' ? v.toMillis() : null;
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
}

/**
 * Is this one of the older designs — last saved before `OLDER_BEFORE`? Takes a design entry or a
 * raw Firestore document; an unreadable save time is NOT older.
 * @param {{ updatedAt?: any } | null | undefined} entry
 */
export function isOlderDesign(entry) {
    const ms = savedMs(entry?.updatedAt);
    return ms !== null && ms < OLDER_BEFORE;
}

/**
 * The live designs a press would move, in the order given.
 * @template {{ updatedAt?: any }} T
 * @param {T[]} designs
 * @returns {T[]}
 */
export function olderDesigns(designs) {
    return designs.filter(isOlderDesign);
}

/**
 * Is "Keep only the shortlist" offered? To the admin, while there is something older to move — so it disappears by
 * itself once used.
 * @param {{ isAdmin: boolean, designs: Array<{ updatedAt?: any }> }} o
 */
export function canKeepOnlyShortlist({ isAdmin, designs }) {
    return isAdmin && olderDesigns(designs).length > 0;
}

/**
 * The confirm dialog's message — that the shortlist stays as it is, every design that will move and
 * who last saved it, and the unsaved work that would be lost. `confirmDialog` keeps the line breaks.
 * @param {Array<{ name?: string, updatedBy?: string }>} older
 * @param {{ currentUser: string, dirty: boolean }} o
 */
export function keepOnlyShortlistMessage(older, { currentUser, dirty }) {
    const n = older.length;
    const who = (/** @type {{ updatedBy?: string }} */ d) => d.updatedBy === currentUser ? 'you' : d.updatedBy || 'nobody named';
    const rows = older.slice(0, LISTED_IN_DIALOG).map(d => `• ${(d.name || '').trim() || 'Untitled design'} (last saved by ${who(d)})`);
    if (n > LISTED_IN_DIALOG) rows.push(`• and ${n - LISTED_IN_DIALOG} more`);
    const kept = PROPOSALS.map(proposalDisplayName);   // the shortlist, in the picker's order, as the picker names it
    const keptWords = kept.length > 1 ? `${kept.slice(0, -1).join(', ')} and ${kept[kept.length - 1]}` : kept.join('');
    const parts = [
        `${keptWords} stay in the list as they are now — built in and read-only.`,
        `${n === 1 ? 'This older design moves' : `These ${n} older designs move`} to Recently deleted, where anyone can restore ${n === 1 ? 'it' : 'them'}:\n${rows.join('\n')}`,
    ];
    if (dirty) parts.push('Your unsaved changes to the open design will be lost.');
    return parts.join('\n\n');
}

/**
 * The status line once the moves have settled. `moved` is what the transactions actually moved (a design a colleague
 * saved or deleted meanwhile is not counted); `failed` could not be moved at all, so the reader knows to press again.
 * @param {number} moved @param {number} failed
 */
export function keptOnlyShortlistLine(moved, failed) {
    const done = moved
        ? `${moved === 1 ? 'The older design is' : `The ${moved} older designs are`} in Recently deleted, so the shortlist is what is left — restore from there if you still need ${moved === 1 ? 'it' : 'one'}.`
        : 'Nothing was moved — the older designs had already changed or gone.';
    if (!failed) return done;
    return `${moved ? done + ' ' : ''}${failed === 1 ? 'One design' : `${failed} designs`} could not be moved — check your connection and choose Keep only the shortlist again.`;
}
