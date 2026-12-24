// @ts-check
/**
 * unsaved-draft.js — a copy of unsaved work, kept on this device for the moments a page goes away without asking: iOS
 * never shows "Leave page?" (`beforeunload`) and discards background pages, and a swipe back asks nothing on any
 * phone. (The exits the app draws itself ask in the page.)
 *
 * When the page becomes hidden WITH unsaved work, a copy goes into localStorage (`keepDraftWhenHidden`,
 * page-session.js), and the next load by the SAME signed-in member asks "Restore your unsaved changes from 14:20?"
 * before anything is put back.
 *
 * ── THE RULES ──
 *   1. NEVER APPLIED SILENTLY. Only Restore puts a draft back; Discard deletes it. Putting the question away
 *      unanswered (a tap outside it, Escape, Android Back) is neither: it arrives a moment after the page, so a tap
 *      meant for the page can land on its backdrop. The draft waits and is asked about next load.
 *   2. NEVER ACROSS MEMBERS. One slot per page per signed-in member: the key carries the name, and a read refuses a
 *      draft whose stored name is not the reader's. An ANSWERED sign-out or leave keeps nothing either.
 *   3. IT MIRRORS THE UNSAVED STATE AT THE LAST HIDE. Hidden while dirty writes it; hidden while clean, or a save,
 *      deletes it. Restore and Discard delete only the copy they answered, as another tab may have kept a newer one
 *      while the question waited (`dropIfStill`). A clean hide may NOT delete a draft an EARLIER page life left
 *      unanswered (the page can be hidden while still loading the data its offer waits for), or one ANOTHER TAB kept,
 *      of work that exists nowhere else: each page life marks what it keeps (`life`), and `forget` deletes only its
 *      own, or one with no mark.
 *   4. A DAY, THEN GONE. A draft older than `DRAFT_MAX_AGE_MS`, or dated in the future, is not offered, and is
 *      deleted when read. Every page that keeps drafts also sweeps such drafts away for EVERY member when it opens,
 *      or a colleague's staged week would stay in a shared PC's storage for good.
 *   5. A DRAFT IS WORK, NOT A DECISION. What it puts back is unsaved again, and saving it asks the page's own
 *      questions. Admin puts back only the rows whose saved record is still the one the row was DRAWN from, compared
 *      whole by the rule a save uses (`keptRecord` / `sameKeptRecord`, override-compare.js), and names the days it
 *      left alone.
 *   6. WORK A SAVE HAS SINCE LANDED IS NOT UNSAVED. A page hidden while a save was still waiting keeps that save's
 *      rows, rightly: a save held only in memory (a second tab, where the IndexedDB lease is single-tab) or a waiting
 *      transaction is lost with the page. But a queued save usually lands, and the next load must not ask about
 *      changes that WERE saved. So `offer` takes `unsaved`: the draft's data with what has since landed taken out, or
 *      null when that is all of it, which deletes the draft without a question. Admin judges it from what the save
 *      was SENDING when the page went (`sendingDays`, admin-week-editor.js) against what each day holds now
 *      (`unsavedWeekDraft`, admin-week-row-state.js) — the outcome, never a guess about which queue the save was in.
 *
 * Storage goes through ls.js, so a browser whose storage throws loses only this safety net. Otherwise pure. Tests:
 * page-session.test.mjs.
 */

import { lsGet, lsSet, lsDel, lsKeys } from './ls.js';
import { formatClock } from './date-format.js';

/**
 * Every draft key starts here (`draftKey`). Only `myb_pc_` keys are the Pay Calculator's member data, so these never
 * meet its ownership prompt.
 */
export const DRAFT_PREFIX = 'myb_draft_';

export const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * How far in the future a stored time may be before the draft's age is unknowable: a device clock nudged back by a
 * sync.
 */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

/** The stored shape's version. A draft in any other shape is not offered. */
const DRAFT_VERSION = 1;

/**
 * One page's draft for one signed-in member. The name is URI-encoded, so two names can never share a key.
 * @param {string} page @param {string} by
 * @returns {string}
 */
export function draftKey(page, by) {
    return `${DRAFT_PREFIX}${page}_${encodeURIComponent(by)}`;
}

/**
 * @typedef {{ page: string, by: string, scope: Record<string, any>, data: Record<string, any>,
 *             savedAt: number }} Draft
 */

/**
 * A draft as it is stored. `life` names the page life that kept it (rule 3); it is never read back as part of the
 * draft.
 * @param {Draft & { life?: string }} draft
 * @returns {string}
 */
export function encodeDraft({ page, by, scope, data, savedAt, life }) {
    return JSON.stringify({ v: DRAFT_VERSION, page, by, scope, data, savedAt, ...(life ? { life } : {}) });
}

/**
 * A stored draft as it may be OFFERED, or null — malformed, another version, page or member (rule 2), or too old or
 * too new to judge (rule 4).
 * @param {string|null} raw
 * @param {{ page: string, by: string, now: number }} reader
 * @returns {Draft|null}
 */
export function decodeDraft(raw, { page, by, now }) {
    /** @type {any} */ let d;
    try { d = JSON.parse(raw ?? ''); } catch { return null; }
    if (!d || typeof d !== 'object' || d.v !== DRAFT_VERSION) return null;
    if (!by || d.page !== page || d.by !== by) return null;
    if (typeof d.savedAt !== 'number' || !Number.isFinite(d.savedAt)) return null;
    const age = now - d.savedAt;
    if (age > DRAFT_MAX_AGE_MS || age < -CLOCK_SKEW_MS) return null;
    if (!d.scope || typeof d.scope !== 'object' || !d.data || typeof d.data !== 'object') return null;
    return { page: d.page, by: d.by, scope: d.scope, data: d.data, savedAt: d.savedAt };
}

/**
 * The question. "yesterday" is said, because "from 23:50" read at 07:00 is otherwise this morning's.
 * @param {number} savedAt @param {number} now
 * @returns {string}
 */
export function restoreQuestion(savedAt, now) {
    const at = new Date(savedAt);
    const yesterday = at.toDateString() !== new Date(now).toDateString();
    return `Restore your unsaved changes from ${formatClock(at)}${yesterday ? ' yesterday' : ''}?`;
}

/**
 * What Admin says once a week's draft is back: how to finish, and which days it left as saved (rule 5).
 * @param {number} put   rows put back
 * @param {string[]} left  the days not put back, already worded
 * @returns {string}
 */
export function weekRestoredLine(put, left) {
    const one = left.length === 1, days = left.join(', ');
    if (!put) return left.length ? `Your unsaved changes were not put back: ${days} ${one ? 'has' : 'have'} changed since.`
        : 'There were no unsaved changes to put back.';
    return 'Your unsaved changes are back — check them, then select Save changes.' + (left.length
        ? ` ${days} ${one ? 'was' : 'were'} left as saved, because ${one ? 'it has' : 'they have'} changed since.` : '');
}

/**
 * Delete every draft no reader will ever be offered — past its day, dated beyond the clock skew, or unreadable —
 * whosever it is (rule 4). The age is all that is read, so a shape a newer page writes is judged the same way.
 * @param {number} now
 */
function sweepStaleDrafts(now) {
    for (const key of lsKeys()) {
        if (!key.startsWith(DRAFT_PREFIX)) continue;
        /** @type {any} */ let d = null;
        try { d = JSON.parse(lsGet(key) ?? ''); } catch { /* unreadable: no page can offer it */ }
        const age = typeof d?.savedAt === 'number' && Number.isFinite(d.savedAt) ? now - d.savedAt : NaN;
        if (!(age <= DRAFT_MAX_AGE_MS && age >= -CLOCK_SKEW_MS)) lsDel(key);
    }
}

/**
 * One page's draft slot for the signed-in member. `peek` reads what may be offered; `keep` writes this page's unsaved
 * work; `forget` deletes it (rule 3); `offer` asks once, through the page's own `confirmDialog` (rules 1 and 6). A
 * draft `apply` could not put back (it returned false, or threw) stays for the next load.
 *
 * `usable(data)` is the page's own test of a draft it could put back WHOLE: one that fails it is neither offered nor
 * kept.
 * @param {{ page: string, by: string, now?: () => number, usable?: (data: Record<string, any>) => boolean }} opts
 */
export function createDraftSlot({ page, by, now = Date.now, usable = () => true }) {
    sweepStaleDrafts(now());
    const key = draftKey(page, by);
    /**
     * Delete the stored copy only while it is still `raw`, the exact copy this page read. Two tabs share the slot:
     * going to one to answer its question hides the other, which keeps a NEWER copy, the only one of that work.
     * @param {string|null} raw
     */
    const dropIfStill = (raw) => { if (raw !== null && lsGet(key) === raw) lsDel(key); };
    /** The slot read once: the stored copy exactly, and what of it may be offered. */
    const read = () => {
        const raw = lsGet(key);
        if (raw === null) return { raw, draft: null };
        const draft = decodeDraft(raw, { page, by, now: now() });
        let offerable = false;
        try { offerable = !!draft && usable(draft.data); } catch { /* a test that cannot read it has its answer */ }
        if (!offerable) dropIfStill(raw);   // too old, unreadable, unusable or not this member's: never offered, so not kept
        return { raw, draft: offerable ? draft : null };
    };
    /** @returns {Draft|null} */
    const peek = () => read().draft;
    // An earlier page life's draft, still waiting for its question (rule 3).
    let waiting = !!peek();
    // What THIS page life marks its own copy with (rule 3). Unique enough for two tabs opened in the same
    // millisecond.
    const life = `${now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    /** Was the stored draft kept by another page life? One with no mark is not. */
    const anotherLifes = () => {
        /** @type {any} */ let stored = null;
        try { stored = JSON.parse(lsGet(key) ?? ''); } catch { /* unreadable: nobody's, so it may go */ }
        return typeof stored?.life === 'string' && stored.life !== life;
    };
    return {
        peek,
        /** @param {Record<string, any>} scope @param {Record<string, any>} data */
        keep(scope, data) {
            if (!by) return;
            // AN UNUSABLE COPY NEVER REPLACES A USABLE ONE: keeping an empty week would delete the last week that
            // could be put back. A page that means to throw its draft away calls `forget`.
            let restorable = false;
            try { restorable = !!usable(data); } catch { /* a test that cannot read it has its answer */ }
            if (!restorable) return;
            lsSet(key, encodeDraft({ page, by, scope, data, savedAt: now(), life }));
            waiting = false;   // what is stored now is this page's own work
        },
        forget() { if (!waiting && !anotherLifes()) lsDel(key); },
        /**
         * `ask` is the page's `confirmDialog`, which resolves `dismissResult` — null — when put away without an
         * answer. `unsaved(draft)` is rule 6's; a hook that throws is no answer, so the whole draft is asked about.
         * @param {{ ask: (o: { title: string, message: string, confirmLabel: string, cancelLabel: string, dismissResult: null }) => Promise<boolean|null>,
         *           apply: (draft: Draft) => any,
         *           unsaved?: (draft: Draft) => Record<string, any>|null }} o
         * @returns {Promise<'none'|'saved'|'discarded'|'restored'|'kept'|'unanswered'>}
         */
        async offer({ ask, apply, unsaved }) {
            // Every delete below is of THIS copy, never of whatever the slot holds by then.
            const { raw, draft: read0 } = read();
            let draft = read0;
            if (!draft) { waiting = false; return 'none'; }
            if (unsaved) {
                /** @type {Record<string, any>|null} */ let left = draft.data;
                try { left = unsaved(draft); } catch (err) { console.error('[unsaved-draft] could not tell what has since saved:', err); }
                if (!left) { waiting = false; dropIfStill(raw); return 'saved'; }   // all of it landed: nothing to ask about
                draft = { ...draft, data: left };
            }
            const restore = await ask({ title: 'Unsaved changes', message: restoreQuestion(draft.savedAt, now()),
                confirmLabel: 'Restore', cancelLabel: 'Discard', dismissResult: null });
            // Only an explicit Discard deletes (rule 1); `waiting` stays as it was, so a clean hide keeps it (rule 3).
            if (restore === null || restore === undefined) return 'unanswered';
            if (!restore) { waiting = false; dropIfStill(raw); return 'discarded'; }
            try {
                if (await apply(draft) === false) return 'kept';
            } catch (err) {
                console.error('[unsaved-draft] a kept draft could not be put back:', err);
                return 'kept';
            }
            waiting = false;
            dropIfStill(raw);
            return 'restored';
        },
    };
}
