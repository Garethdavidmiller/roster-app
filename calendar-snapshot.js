// @ts-check
/**
 * calendar-snapshot.js — the member's OWN roster, kept on this device so the Calendar can show it the moment
 * it opens, while the sign-in check is still running (owner decision).
 *
 * Owns: the stored copy (one member, a few months of their own leave, absences and shift changes), every rule
 * about when it may be READ, and its deletion.
 * Does NOT own: when to paint it or how (calendar-own-copy.js), the access decision (calendar-access.js), or
 * the live override cache (calendar-overrides.js) — which this module never writes to.
 *
 * ── WHY IT EXISTS ───────────────────────────────────────────────────────────────────────────────
 * Every Calendar open waits on the network round trip Firebase makes to confirm a stored sign-in
 * (`accounts:lookup`), and the roster is withheld until it answers (CALENDAR_DATA.md 3, 10). The Firestore
 * cache cannot help: its reads queue behind that same round trip (the retired provisional paint fired on
 * about one open in eight hundred). DECISIONS.md named the only shape that can beat it — an APP-OWNED copy,
 * read from plain storage, not through Firestore — and the owner approved it: "The roster is not private
 * information. It is available to the whole business."
 *
 * ── THE RULES IT KEEPS (each one is a reason to refuse a read) ──────────────────────────────────
 *   ONE MEMBER, AND ONLY THEIR OWN ROWS. Written only from a confirmed named grant, for the member
 *     signed in, from records naming that member. A read for anybody else returns nothing and
 *     deletes the copy — a different member signing in on a shared device ends it.
 *   NEVER A SOURCE OF TRUTH. It is painted LABELLED ("Checking for changes…") and handed over the
 *     moment the live read settles. It is never written into `rosterOverridesCache` and never marks
 *     a month known (`noteKnowledge`), so nothing that decides access or counts leave can see it.
 *   IT DIES WITH THE SESSION. `clearSession()` deletes it (every sign-out goes through there), and
 *     so does a failed, refused, lost or not-`named` grant, and a member mismatch.
 *   IT AGES OUT. A month older than MAX_AGE_MS is dropped on read; an empty copy is deleted. Its age is
 *     the SERVER's answer's, not the save's: the page hands in when each month was answered (`stamps`).
 *   IT IS BOUNDED. Only months near today are kept (MONTHS_BEFORE / MONTHS_AFTER), so it cannot grow
 *     into a history of somebody's leave.
 *
 * ── THE LEAVE BALANCE RIDES IN THE SAME COPY ──────────────────────────────────────
 * The Annual Leave panel paints the last balance it confirmed while it checks again
 * (calendar-al-lightbox.js). It is the copy's `leave` field, not a key of its own per member and year
 * (`myb_al_stats_<name>|<year>`, which nothing deleted: a shared phone kept every balance anybody had opened,
 * past every sign-out), so it keeps every rule above BY CONSTRUCTION: written only for the member signed in,
 * on their own calendar; one member, so a different member's write replaces it; deleted wherever the copy is
 * — `clearSession()`, a grant that is not `named`, a lost grant; aged by MAX_AGE_MS; and bounded to
 * LEAVE_YEARS_AROUND years either side of today's. A copy holding only a balance (no month in its window) is
 * still a copy, and is kept. The old keys are swept on every Calendar load (`sweepRetiredLeaveKeys`) — keep
 * that sweep until every device has opened the Calendar once since.
 *
 * Everything here is synchronous and storage-only on purpose: the paint it feeds has to happen before the
 * first await of the access decision, or it is not instant.
 */

import { lsGet, lsSet, lsDel, lsKeys } from './ls.js';
import { CALENDAR_SNAPSHOT } from './storage-keys.js';

/** Bumped when the stored shape changes; an older copy is discarded, never migrated. */
const SNAPSHOT_VERSION = 1;
/** How long a stored month may be shown for. Owner decision: 14 days. */
export const MAX_AGE_MS = 14 * 86_400_000;
/** The window kept around today, in months. */
export const MONTHS_BEFORE = 1;
export const MONTHS_AFTER  = 3;
/** A month whose content has not changed is re-stamped once a NEWER answer is this much newer than the
 *  stored one, so it does not age out while the member keeps opening the app — and is not rewritten on
 *  every render between. */
const RESTAMP_AFTER_MS = 86_400_000;

/** The leave years kept either side of today's: the panel steps a year at a time, and the year
 *  either side of now is as far as a member planning leave usually looks. */
const LEAVE_YEARS_AROUND = 1;
/** The retired per-member, per-year balance keys. Swept, never read. */
const RETIRED_LEAVE_PREFIX = 'myb_al_stats_';

/**
 * @typedef {{ type: string, value: string, source?: string, changedBy?: string, replacedType?: string, leaveYear?: number }} SnapshotRecord
 * @typedef {{ savedAt: number, days: Record<string, SnapshotRecord> }} SnapshotMonth
 * @typedef {{ taken: number, booked: number, entitlement: number, breakdown?: string|null, carry?: string|null, christmas?: string|null }} LeaveStats
 * @typedef {{ savedAt: number, stats: LeaveStats }} SnapshotLeave
 * @typedef {{ v: number, member: string, months: Record<string, SnapshotMonth>, leave?: Record<string, SnapshotLeave> }} Snapshot
 */

/** `YYYY-MM` for a year and 0-indexed month — the same key `calendar-overrides.js` uses. */
function monthKeyOf(/** @type {number} */ year, /** @type {number} */ month) {
    return `${year}-${String(month + 1).padStart(2, '0')}`;
}

/** Whether a `YYYY-MM` key lies inside the kept window around `now`. */
export function inWindow(/** @type {string} */ key, /** @type {number} */ now) {
    const d = new Date(now);
    const here = d.getFullYear() * 12 + d.getMonth();
    const [y, m] = key.split('-').map(Number);
    const there = y * 12 + (m - 1);
    return Number.isFinite(there) && there >= here - MONTHS_BEFORE && there <= here + MONTHS_AFTER;
}

/**
 * The fields of a cache record a paint needs, and no more. `replacedType` IS one: an absence on a day swapped
 * in from a rest day is shown only because it carries it (`isOverrideDisplaySuppressed`), so without it the
 * stored copy painted Rest over a real absence.
 * @param {any} r @returns {SnapshotRecord}
 */
function trim(r) {
    /** @type {SnapshotRecord} */
    const out = { type: String(r.type), value: String(r.value) };
    if (r.source) out.source = String(r.source);
    if (r.changedBy) out.changedBy = String(r.changedBy);
    if (r.replacedType) out.replacedType = String(r.replacedType);
    // The day panel names the allowance a moved January leave day comes out of, so the
    // stored copy carries it too — or a launch from it would drop the line until the read settled.
    if (Number.isInteger(r.leaveYear)) out.leaveYear = r.leaveYear;
    return out;
}

/** The stored copy, parsed, or null. Never throws. @returns {Snapshot|null} */
function load() {
    try {
        const raw = lsGet(CALENDAR_SNAPSHOT);
        if (!raw) return null;
        const s = JSON.parse(raw);
        if (!s || s.v !== SNAPSHOT_VERSION || typeof s.member !== 'string' || !s.months || typeof s.months !== 'object') return null;
        return s;
    } catch { return null; }
}

/** Delete the stored copy — the months and the leave balance with them. Every route that ends a
 *  member's hold on this device calls this. */
export function clearSnapshot() { lsDel(CALENDAR_SNAPSHOT); }

/** Is a stored month, or balance, stamped at `savedAt` still young enough to show at `now`? A stamp
 *  in the future is refused: a clock set back cannot stretch MAX_AGE_MS. */
const fresh = (/** @type {any} */ savedAt, /** @type {number} */ now) =>
    typeof savedAt === 'number' && now - savedAt <= MAX_AGE_MS && now >= savedAt - 60_000;

/** Whether a leave year lies within LEAVE_YEARS_AROUND of `now`'s year. */
const leaveYearKept = (/** @type {string|number} */ year, /** @type {number} */ now) =>
    Math.abs(Number(year) - new Date(now).getFullYear()) <= LEAVE_YEARS_AROUND;

/** The balances still fresh and in bounds, or {} — never throws on a malformed field.
 *  @param {Snapshot|null} s @param {number} now @returns {Record<string, SnapshotLeave>} */
function keptLeave(s, now) {
    /** @type {Record<string, SnapshotLeave>} */
    const out = {};
    const leave = s?.leave;
    if (!leave || typeof leave !== 'object') return out;
    for (const [year, l] of Object.entries(leave)) {
        if (l && fresh(l.savedAt, now) && leaveYearKept(year, now) && l.stats && typeof l.stats === 'object') out[year] = l;
    }
    return out;
}

/**
 * The stored copy for THIS member, with aged and out-of-window months dropped — or null, in which
 * case nothing may be painted. A copy for anybody else is deleted, not merely ignored.
 * @param {string} memberName @param {number} [now]
 * @returns {Snapshot|null}
 */
export function readSnapshot(memberName, now = Date.now()) {
    const s = load();
    if (!s) { if (lsGet(CALENDAR_SNAPSHOT)) clearSnapshot(); return null; }   // unreadable: gone
    if (!memberName || s.member !== memberName) { clearSnapshot(); return null; }
    /** @type {Record<string, SnapshotMonth>} */
    const months = {};
    for (const [key, m] of Object.entries(s.months)) {
        if (m && fresh(m.savedAt, now) && inWindow(key, now) && m.days && typeof m.days === 'object') months[key] = m;
    }
    const leave = keptLeave(s, now);
    if (!Object.keys(months).length && !Object.keys(leave).length) { clearSnapshot(); return null; }
    return { v: s.v, member: s.member, months, leave };
}

/**
 * The member's last confirmed leave balance for `year`, or null — only ever their OWN: the panel asks
 * for the member signed in, and a copy belonging to anybody else is deleted on the way (`readSnapshot`).
 * @param {string} memberName @param {number} year @param {number} [now]
 * @returns {LeaveStats|null}
 */
export function readLeaveBalance(memberName, year, now = Date.now()) {
    return readSnapshot(memberName, now)?.leave?.[String(year)]?.stats ?? null;
}

/**
 * Keep the balance a read has just confirmed for the member signed in, on their own calendar. A copy
 * held for a different member is REPLACED, months and all — one member, as for the months. A year
 * outside LEAVE_YEARS_AROUND is not kept, and every balance already held is re-bounded on the way.
 * @param {string} memberName @param {number} year @param {LeaveStats} stats @param {number} [now]
 */
export function saveLeaveBalance(memberName, year, stats, now = Date.now()) {
    if (!memberName || !leaveYearKept(year, now)) return;
    const prior = load();
    const mine = prior && prior.member === memberName ? prior : null;
    /** @type {Snapshot} */
    const next = { v: SNAPSHOT_VERSION, member: memberName, months: mine ? mine.months : {}, leave: keptLeave(mine, now) };
    /** @type {Record<string, SnapshotLeave>} */ (next.leave)[String(year)] = { savedAt: now, stats };
    lsSet(CALENDAR_SNAPSHOT, JSON.stringify(next));
}

/** Delete the retired `myb_al_stats_<name>|<year>` balances (above) — run once per Calendar load. */
export function sweepRetiredLeaveKeys() {
    for (const k of lsKeys()) if (k.startsWith(RETIRED_LEAVE_PREFIX)) lsDel(k);
}

/**
 * One month of a member's stored copy, as the renderer reads overrides: a Map of `YYYY-MM-DD` to
 * record. Null when that month is not held.
 * @param {string} memberName @param {number} year @param {number} month 0-indexed @param {number} [now]
 * @returns {Map<string, SnapshotRecord>|null}
 */
export function snapshotMonth(memberName, year, month, now = Date.now()) {
    const s = readSnapshot(memberName, now);
    const m = s?.months[monthKeyOf(year, month)];
    return m ? new Map(Object.entries(m.days)) : null;
}

/**
 * Store the months the live read has just SETTLED for this member. Called only from a confirmed
 * named grant on the member's own calendar. `months` maps `YYYY-MM` to that member's winning records
 * for the month (an empty array is a real answer: a month with nothing changed). Months outside the
 * window are ignored; the write is skipped when nothing would change, so it can run on every render.
 * @param {string} memberName
 * @param {Record<string, any[]>} months
 * @param {number} [now]
 * @param {Record<string, number>} [stamps]  when the SERVER answered each month — its `savedAt`, which
 *   MAX_AGE_MS is counted from. Given, a month without one is not kept; a stamp after `now` is taken as
 *   `now`. Omitted, every month is stamped `now`.
 */
export function saveSnapshotMonths(memberName, months, now = Date.now(), stamps) {
    if (!memberName) return;
    const prior = load();
    /** @type {Snapshot} */
    const next = { v: SNAPSHOT_VERSION, member: memberName, months: {} };
    if (prior && prior.member === memberName) {
        for (const [key, m] of Object.entries(prior.months)) if (inWindow(key, now)) next.months[key] = m;
        // The member's leave balance rides along — this write is about months — though only what is still
        // fresh and in bounds: an aged-out balance would keep an otherwise empty copy written.
        const leave = keptLeave(prior, now);
        if (Object.keys(leave).length) next.leave = leave;
    }
    let changed = !prior || prior.member !== memberName;
    for (const [key, records] of Object.entries(months)) {
        if (!inWindow(key, now)) continue;
        const stamp = stamps ? stamps[key] : now;
        if (typeof stamp !== 'number') continue;
        const savedAt = Math.min(stamp, now);
        /** @type {Record<string, SnapshotRecord>} */
        const days = {};
        for (const r of records) if (r && r.memberName === memberName && typeof r.date === 'string') days[r.date] = trim(r);
        const old = next.months[key];
        // Another tab's NEWER answer is never put back to this one's older (a stamp ahead of the clock is no answer).
        if (old && savedAt < old.savedAt && old.savedAt <= now) continue;
        const same = old && JSON.stringify(old.days) === JSON.stringify(days);
        if (same && savedAt - old.savedAt < RESTAMP_AFTER_MS) continue;
        next.months[key] = { savedAt, days };
        changed = true;
    }
    // Nothing left in the window, and no balance either: no copy at all, rather than an empty one.
    if (!Object.keys(next.months).length && !Object.keys(next.leave ?? {}).length) { if (prior) clearSnapshot(); return; }
    if (prior && Object.keys(prior.months).length !== Object.keys(next.months).length) changed = true;
    if (changed) lsSet(CALENDAR_SNAPSHOT, JSON.stringify(next));
}
