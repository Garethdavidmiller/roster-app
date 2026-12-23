// @ts-check
/**
 * al-leave-file.js — the LEAVE FILE: what a valid one is, and how to tell it is the one that was made.
 *
 * ── WHY THERE IS A FILE BETWEEN THE WORKBOOK AND THE APP ────────────────────────────────────────
 *
 * The clerks' annual-leave workbook is a quota grid, not a leave register (docs/AL_WORKBOOK.md §1),
 * and every rule for reading it was learnt by getting it wrong once: the 2021 decoy sheet, comments
 * merged across 23 sheets, duplicate rows, misspelt names, Sunday tags in four spellings. So the app
 * never reads the workbook. A session reads it, following AL_WORKBOOK.md (scripts/make-leave-file.mjs,
 * "Stage 1"), and writes this file; the Operations card reads the FILE (operations-al-sheet.js,
 * "Stage 2"). This module is the contract between the two, and both import it, so they cannot
 * disagree about what a valid file is or how its seal is worked out (docs/DECISIONS.md → The annual leave uploader).
 *
 * ── WHAT THE FILE PROMISES, AND HOW THE APP CHECKS IT RATHER THAN TRUSTING IT ───────────────────
 *
 *   · Names are the APP's, never the sheet's. Every sheet row a person has is listed (`sheetRows`),
 *     with which one was used and why, because the sheet holds the same person twice (§8 defect 1).
 *   · Every day says where it was found and whether the sheet's own total counts it (`foundIn`,
 *     `countedBySheet`), so a misspelt day or an over-quota day with a blank count is still that
 *     person's leave (owner decision) and is not mistaken for one the sheet charged.
 *   · The sheet's own printed figures travel with it, and `personSums` re-adds every person's days
 *     against them. A day THE SHEET COUNTS — a grid day its own COUNTIF finds, a plain-name Sunday, an
 *     over-quota day dated in column E — that was dropped while the file was made then fails HERE: it
 *     does not pass because the stage that made the file marked its own work. A day the sheet does
 *     NOT count (a misspelt grid name, a dated comment beside a blank count, a person with no totals
 *     row) has no printed figure to fail against: `corrected` is worked out from those same days, so a
 *     dropped one moves both sides and still agrees. Those are checked only by Stage 1's own tests.
 *   · A person's grade is the grade of the row their figures come from, and the two must agree.
 *   · A RULING the owner has made on a workbook defect is recorded on the person it was applied to
 *     (`rulings`, version 2), so a reader of the file sees it and the next run carries it
 *     (scripts/make-leave-file.mjs → THE RULINGS). Each is a difference the sums ACCEPT, by exactly its
 *     size and only on the row it names: a Used TYPED over its COUNTIF (AL_WORKBOOK.md §8 defect 10;
 *     owner decision) is checked against the days counted from the grid in its place, and one name
 *     in two slots on one date (defect 13; owner decision) lets the printed Used be one more than
 *     the days, for that date, which must be one of the person's grid days. A ruling the days do not
 *     bear out fails the sum it excuses — it is never a free pass.
 *   · A SEAL (`digest`): SHA-256 over one canonical form of everything else, every string in Unicode
 *     NFC. A file edited by hand is refused, never half-trusted (owner decision) — a
 *     correction goes back through a session, which is the only place the method lives. A copy that
 *     only changed form is the same file: re-indented, its keys reordered, a byte-order mark added (a
 *     `Blob.text()` drops one, Node's `readFileSync` keeps it), or its accents decomposed (`ö` as `o`
 *     and U+0308, which some copies make). Each of those once read as "changed since made" in one of
 *     the two stages and not the other.
 *
 * ── REFUSALS ARE RETURNED, NEVER THROWN ─────────────────────────────────────────────────────────
 *
 * The file names people against their dates of leave. A thrown error reaches the Error Log with its
 * message (error-reporter.js keeps 300 characters of any uncaught one), and `JSON.parse`'s message
 * quotes the text it failed on. So every way a file can be wrong comes back as a coded refusal, and
 * the parse error's own message is never read, kept or shown.
 *
 * Pure: no DOM, no Firebase, no app module. It must load in Node (Stage 1) and in the browser alike.
 */

export const LEAVE_FILE_FORMAT = 'myb-annual-leave';
/**
 * Version 2 adds a person's `rulings`. A version 1 file is still READ — it is a version 2
 * file with no rulings, and may not carry any — so a file made before stays readable; an app copy older
 * than version 2 refuses a new file as "made by a newer method", never as a malformed one.
 * Version 3 adds column E's `countedTwice`: a comment date the grid already counts, so the sheet takes that
 * day off twice and the corrected figure gives it back (AL_WORKBOOK.md §5), rather than an undated day.
 * Version 4 adds leave named only in a COMMENT on a slot the clerks closed (`slot-comment`, and the name map's
 * `slots`). No figure on the sheet counts it. In the sheet's own January it is leave the YEAR BEFORE pays for,
 * and its `leaveYear` says so (AL_WORKBOOK.md §5); the card lets the admin choose again (al-leave-plan.js).
 * The script writes the LOWEST version that holds what a file carries, so a copy of the app not yet reloaded still
 * reads a file that needs nothing newer.
 */
export const LEAVE_FILE_VERSION = 4;
/** Every version this copy reads. */
const VERSIONS_READ = Object.freeze([1, 2, 3, 4]);
/** How old the clerks' copy may be before the card warns that it needs a fresh one (owner decision). */
export const LEAVE_FILE_MAX_AGE_DAYS = 14;
/**
 * The real 2026 file is about 200 KB; a file ten times that is not one. Measured two ways, on purpose: the
 * card refuses a chosen file by its size in BYTES before reading it (`File.size`, operations-al-sheet.js),
 * and `readLeaveFile` refuses text longer than this many CHARACTERS (UTF-16 code units — pasted text has no
 * byte size). A file is never fewer bytes than characters, so a file the card lets through always passes
 * here; only pasted text with many accented letters can be a little over in bytes and still be read.
 */
export const LEAVE_FILE_MAX_BYTES = 2_000_000;

export const GRADES = Object.freeze(['CEA', 'CES', 'DISP']);
const DAY_KINDS = Object.freeze(['leave', 'sunday-tag', 'sunday-counted']);

/**
 * Where a day was found, which kinds of day it may be, and whether the sheet's own total counts it.
 * Fixed per place, so `countedBySheet` can be checked rather than believed.
 * @type {Readonly<Record<string, { kinds: string[], counted: boolean }>>}
 */
export const FOUND_IN = Object.freeze({
    'grid':               { kinds: ['leave', 'sunday-counted'], counted: true },   // the row's own COUNTIF finds it
    'grid-misspelt':      { kinds: ['leave'], counted: false },   // their name, spelt another way (§8 defect 9)
    'column-e':           { kinds: ['leave'], counted: true },    // over quota, dated in column E's comment (§5)
    'column-e-uncounted': { kinds: ['leave'], counted: false },   // dated in the comment, the count left blank (defect 7)
    'no-totals-row':      { kinds: ['leave'], counted: false },   // in the grid, and no totals row counts it (defect 10)
    'slot-comment':       { kinds: ['leave'], counted: false },   // named in the comment on an `N/A` slot, from version 4 (above)
    'grid-tag':           { kinds: ['sunday-tag'], counted: false },   // `N/A <name>` on a Sunday — never leave (§4)
});

/** Why a sheet row was NOT the one used for a person. */
const ROW_WHY = Object.freeze(['duplicate-identical', 'duplicate-stale', 'duplicate-missing-column-e', 'duplicate-chosen']);
/** Why somebody on the sheet is not in the file's people. Codes, so there is no free text to render. */
export const NOT_IMPORTED_REASONS = Object.freeze(['leaver', 'manager', 'no-allowance', 'not-in-app']);
/** Why a person's corrected remaining differs from the sheet's printed one. */
const CORRECTED_BECAUSE = Object.freeze(['grid-misspelt', 'slot-comment', 'column-e-blank', 'sunday-counted', 'used-typed', 'double-slot', 'column-e-twice']);
/**
 * The rulings a person may carry, and each one's fields (header). `key` is what the next run matches
 * on: the grade block and the row's spelling (`<grade>|<spelling>`, the spelling in NFC lower case with
 * single spaces), and for a double slot the date too — never a row number, which moves between copies.
 */
const RULING_FIELDS = /** @type {Readonly<Record<string, string[]>>} */ (Object.freeze({
    'typed-used':  ['kind', 'key', 'spelt', 'row', 'typed', 'counted'],
    'double-slot': ['kind', 'key', 'spelt', 'row', 'date'],
}));
/** A spelling as a ruling's key holds it — the same form as the script's `normaliseKey`. @param {string} s */
const keySpelling = s => s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

const TOP_FIELDS = ['format', 'version', 'year', 'source', 'made', 'nameMap', 'people', 'days',
    'absentFromWorkbook', 'notImported', 'unplacedSundayTags', 'digest'];
const MAX_REFUSALS = 25;
const NAME_MAX = 80;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const HEX64 = /^[0-9a-f]{64}$/;
const SEAL = /^sha256:[0-9a-f]{64}$/;

/**
 * @typedef {{ carriedForward: number, allowance: number, used: number, columnE: number, remaining: number }} Printed
 * @typedef {{ row: number, spelt: string, grade: string, used: boolean, why?: string, printed: Printed }} SheetRow
 * @typedef {{ datedDays: number, joinerReduction: number, lump: number, unexplained: number, countedTwice?: number }} ColumnE
 *   countedTwice — from version 3, only when above 0: days column E counts that the row's grid count already does
 * @typedef {{ kind: 'typed-used', key: string, spelt: string, row: number, typed: number, counted: number }
 *          | { kind: 'double-slot', key: string, spelt: string, row: number, date: string }} Ruling
 *   `typed-used`: the row's Used is the figure `typed`, not a COUNTIF; its days were counted from the grid
 *   in its place, `counted` of them. `double-slot`: the person's name is in two slots of the row's block on
 *   `date`, one day of leave, and the printed Used counts it twice.
 * @typedef {{ name: string, grade: string, sheetRows: SheetRow[], columnE: ColumnE|null,
 *             corrected: { remaining: number, because: string[] }|null, rulings?: Ruling[] }} LeavePerson
 * @typedef {{ name: string, date: string, kind: string, foundIn: string, countedBySheet: boolean, leaveYear?: number }} LeaveDay
 * @typedef {{ code: string, name?: string, date?: string, field?: string }} Refusal
 * @typedef {{ format: string, version: number, digest: string, year: number,
 *             source: { sha256: string, firstDate: string, lastDate: string, clerksLastSaved: string|null, lastSavedByClerk: boolean|null },
 *             made: { on: string, script: string, appVersion: string },
 *             nameMap: { rows: Record<string, string|null>, cells: Record<string, string|null>, tags: Record<string, string|null>, slots?: Record<string, string|null> },
 *             unplacedSundayTags: number, people: LeavePerson[], days: LeaveDay[],
 *             notImported: Array<{ name: string, reason: string }>, absentFromWorkbook: string[] }} LeaveFile
 *   a file `readLeaveFile` has VERIFIED — sealed, and every field as `validateLeaveFile` requires it
 */

// ── The canonical form and the seal ─────────────────────────────────────────────────────────────

/**
 * One JSON text for a value: object keys sorted (JavaScript's default string order), no whitespace,
 * arrays in their own order, every scalar exactly as `JSON.stringify` writes it. Both stages seal
 * and check through this one function, and al-leave-file.test.mjs pins it to a fixed vector, so a
 * change here is a change of format, not a refactor.
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalJson(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
    if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
    const obj = /** @type {Record<string, unknown>} */ (value);
    const keys = Object.keys(obj).filter(k => obj[k] !== undefined).sort();
    return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
}

/** @param {string} text @returns {Promise<string>} lowercase hex */
async function sha256Hex(text) {
    const bytes = new TextEncoder().encode(text);
    const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The same value with every string in it — keys too — in Unicode NFC. The workbook and the roster
 * write NFC, so this changes nothing in a file as Stage 1 makes it, and a file sealed before it was
 * added still verifies; what it changes is a COPY that was decomposed on the way (`ö` as `o` + U+0308),
 * which is the file that was made, not an edited one. Built with `Object.fromEntries`, so a key named
 * `__proto__` stays a key and never becomes a prototype.
 * @param {unknown} value
 * @returns {any}
 */
function inNfc(value) {
    if (typeof value === 'string') return value.normalize('NFC');
    if (Array.isArray(value)) return value.map(inNfc);
    if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k.normalize('NFC'), inNfc(v)]));
    }
    return value;
}

/**
 * The seal a file should carry: SHA-256 over the canonical form of every field but `digest`, every
 * string in NFC first (header). Normalised BEFORE the canonical form is made, never after: the form
 * sorts keys, and decomposing a key can move it past another (`o` + U+0308 sorts before `p`, `ö` after).
 * @param {Record<string, unknown>} file
 * @returns {Promise<string>} `sha256:<hex>`
 */
export async function leaveFileDigest(file) {
    const { digest: _ignored, ...rest } = file;
    return 'sha256:' + await sha256Hex(canonicalJson(inNfc(rest)));
}

/**
 * The file with its seal set — what Stage 1 writes.
 * @template {Record<string, unknown>} T
 * @param {T} file
 * @returns {Promise<T & { digest: string }>}
 */
export async function sealLeaveFile(file) {
    return { ...file, digest: await leaveFileDigest(file) };
}

// ── Small pure date helpers (no app import: this module loads in Node without the roster) ─────────

/** @param {unknown} s @returns {s is string} a real calendar date, `YYYY-MM-DD` */
export function isRealIsoDate(s) {
    if (typeof s !== 'string' || !ISO_DATE.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** @param {string} iso a real date @returns {boolean} */
export function isSundayIso(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

/** @param {string} iso @returns {boolean} 25 or 26 December */
export function isChristmasIso(iso) {
    return iso.endsWith('-12-25') || iso.endsWith('-12-26');
}

/**
 * Whole days from the clerks' last save to `todayStr`, or null when the file does not know it. The
 * save time is stored in UTC and counted from the clerks' LONDON day (`londonDayOf`), so a save in the
 * hour after midnight on a summer night is not read as the day before.
 * @param {{ source?: { clerksLastSaved?: string|null } }} file
 * @param {string} todayStr `YYYY-MM-DD`
 * @returns {number|null}
 */
export function leaveFileAgeDays(file, todayStr) {
    const saved = file?.source?.clerksLastSaved;
    if (typeof saved !== 'string' || !ISO_INSTANT.test(saved) || !isRealIsoDate(todayStr)) return null;
    const day = londonDayOf(saved);
    if (!day) return null;
    const ms = Date.parse(`${todayStr}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`);
    return Math.round(ms / 86_400_000);
}

/**
 * The LONDON calendar day an instant falls on, as 'YYYY-MM-DD', or null for one that is not an instant. The
 * clerks' save time is stored in UTC, and its first ten characters are the UTC day: a save made at 00:30 on a
 * summer night would read as the day before. Through `Intl`, not an app module, because this one loads in
 * Node as well as the browser (header).
 * @param {string} iso
 * @returns {string|null}
 */
export function londonDayOf(iso) {
    const d = new Date(iso);
    if (typeof iso !== 'string' || Number.isNaN(d.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' })
        .formatToParts(d);
    const get = (/** @type {string} */ type) => parts.find(p => p.type === type)?.value;
    return `${get('year')}-${get('month')}-${get('day')}`;
}

// ── The sums the sheet's own figures must agree with ────────────────────────────────────────────

/**
 * Is this a day of the sheet's own January that the YEAR BEFORE pays for (version 4)? A next-January day's
 * `leaveYear` is the sheet's own year, so only a comment on a closed slot can be one.
 * @param {{ foundIn: string, date: string, leaveYear?: number }} d @returns {boolean}
 */
export const paidByYearBefore = d => d.foundIn === 'slot-comment' && d.leaveYear === Number(d.date.slice(0, 4)) - 1
    && d.date.slice(5, 7) === '01';

/** The name map's parts a file may hold: `slots` from version 4, and only when it is there. @param {{ version: number, nameMap?: { slots?: unknown } }} file @returns {string[]} */
const nameMapKeys = file => ['rows', 'cells', 'tags', ...(file.version >= 4 && file.nameMap?.slots !== undefined ? ['slots'] : [])];

/**
 * Is a day's kind one its place can hold, counted as that place is, in a version that has the place?
 * An own entry only: `FOUND_IN.constructor` is Object, and its missing `kinds` threw.
 * @param {{ kind?: unknown, foundIn?: unknown, countedBySheet?: unknown }} d @param {number} version @returns {boolean}
 */
function placeOk(d, version) {
    const rule = typeof d.foundIn === 'string' && Object.hasOwn(FOUND_IN, d.foundIn) ? FOUND_IN[d.foundIn] : undefined;
    const kind = String(d.kind);
    return DAY_KINDS.includes(kind) && !!rule && rule.kinds.includes(kind) && d.countedBySheet === rule.counted
        && (d.foundIn !== 'slot-comment' || version >= 4);
}

/**
 * The `leaveYear` a day must carry. A day in NEXT January on this year's sheet comes out of this year's
 * allowance, and says so; one named only on a closed slot of the sheet's own January comes out of the year
 * before's (version 4); any other day carries none.
 * @param {LeaveDay} d @param {number} year the sheet's @returns {number|undefined}
 */
function leaveYearDue(d, year) {
    if (d.kind === 'leave' && d.date.startsWith(`${year + 1}-`)) return year;
    return d.foundIn === 'slot-comment' && d.date.startsWith(`${year}-01-`) ? year - 1 : undefined;
}

/** @param {LeavePerson} person @returns {SheetRow|null} the row the person's figures come from */
export function usedRow(person) {
    return Array.isArray(person?.sheetRows) ? (person.sheetRows.find(r => r && r.used === true) ?? null) : null;
}

/**
 * Which of the four sums fail for one person, given their days. Empty means the file agrees with the
 * sheet's printed figures:
 *   used       — days the row's own count finds (the grid, a plain-name Sunday) = the printed Used;
 *   column-e   — dated over-quota days + the undated parts = the printed column E;
 *   remaining  — every row: carried forward + allowance − (Used + column E) = the printed Remaining,
 *                which is the sheet's own formula (AL_WORKBOOK.md §3), so a misread figure shows;
 *   corrected  — the corrected remaining = the printed one, less the leave the sheet's total misses,
 *                plus a Sunday it charges, plus what the used row's rulings say its Used overstates,
 *                and `because` names exactly those.
 * A ruling on the used row (header) moves the `used` sum by exactly its size: a typed Used must be the
 * printed one, and the days the grid gives must be the `counted` the ruling says; a double slot lets the
 * printed Used be one more than the days. A ruling on another of the person's rows moves nothing.
 * A person with no totals row has no figures: every leave day must then be `no-totals-row` or `slot-comment`.
 * A `slot-comment` day the year before pays for moves nothing here; one of this year's own is leave the total misses.
 * @param {LeavePerson} person
 * @param {LeaveDay[]} days that person's days
 * @returns {string[]}
 */
export function personSums(person, days) {
    const out = [];
    const rows = Array.isArray(person.sheetRows) ? person.sheetRows : [];
    const row = usedRow(person);
    const count = (/** @type {(d: LeaveDay) => boolean} */ f) => days.filter(f).length;
    if (!row) {
        if (rows.length || person.columnE !== null || person.corrected !== null
            || count(d => d.kind !== 'sunday-tag' && d.foundIn !== 'no-totals-row' && d.foundIn !== 'slot-comment')) out.push('no-row');
        return out;
    }
    if (count(d => d.foundIn === 'no-totals-row')) out.push('no-row');
    const ruled = (Array.isArray(person.rulings) ? person.rulings : []).filter(r => r && r.row === row.row);
    const typed = ruled.filter(r => r.kind === 'typed-used');
    const doubles = ruled.filter(r => r.kind === 'double-slot').length;
    // What the printed Used overstates the days by: the typed figure over the grid's count, and one per
    // date a name is in two slots.
    const typedOver = typed.reduce((n, r) => n + (r.kind === 'typed-used' ? r.typed - r.counted : 0), 0);
    // (That a typed figure is the one its row prints, and no ruling is there twice, is the validator's.)
    if (count(d => d.foundIn === 'grid') + typedOver + doubles !== row.printed.used) out.push('used');
    const e = person.columnE;
    const dated = count(d => d.foundIn === 'column-e');
    const twice = e?.countedTwice ?? 0;   // column E's days the grid already counts: taken off twice, given back
    // A day counted twice is one the row's own count finds: never more of them than the grid gives this person.
    if (!e || e.datedDays !== dated || twice > count(d => d.foundIn === 'grid')
        || dated + e.joinerReduction + e.lump + e.unexplained + twice !== row.printed.columnE) out.push('column-e');
    for (const r of rows) {
        const p = r.printed;
        if (p.carriedForward + p.allowance - (p.used + p.columnE) !== p.remaining) { out.push('remaining'); break; }
    }
    const misspelt = count(d => d.foundIn === 'grid-misspelt');
    const blankE = count(d => d.foundIn === 'column-e-uncounted');
    const sundays = count(d => d.kind === 'sunday-counted');
    const slots = count(d => d.foundIn === 'slot-comment' && !paidByYearBefore(d));
    const because = [misspelt && 'grid-misspelt', slots && 'slot-comment', blankE && 'column-e-blank', sundays && 'sunday-counted',
        typedOver && 'used-typed', doubles && 'double-slot', twice && 'column-e-twice'].filter(Boolean).sort();
    const c = person.corrected;
    if (!c || c.remaining !== row.printed.remaining - misspelt - slots - blankE + sundays + typedOver + doubles + twice
        || canonicalJson([...c.because].sort()) !== canonicalJson(because)) out.push('corrected');
    return out;
}

// ── Reading a file ──────────────────────────────────────────────────────────────────────────────

/**
 * Read a leave file from its text: refused by name, never defaulted. Order matters — the seal is
 * checked before the structure, because a file that is not what was made is refused as such
 * whatever else is wrong with it, and a sealed file that still fails is a fault in Stage 1.
 *
 * Both stages read through this, so they agree on what a file is: a leading byte-order mark is not
 * part of it (the card's `Blob.text()` drops one; Stage 1's `readFileSync` kept it, and `--previous`
 * was refused as "not JSON"), and the file handed back is its NFC form (header), so its names match
 * the roster's however the copy spelt its accents.
 * @param {string} text
 * @returns {Promise<{ ok: true, file: LeaveFile } | { ok: false, refusals: Refusal[] }>}
 */
export async function readLeaveFile(text) {
    if (typeof text !== 'string') return { ok: false, refusals: [{ code: 'empty' }] };
    const body = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    if (!body.trim()) return { ok: false, refusals: [{ code: 'empty' }] };
    if (body.length > LEAVE_FILE_MAX_BYTES) return { ok: false, refusals: [{ code: 'too-large' }] };
    /** @type {any} */ let raw;
    // The parse error is DISCARDED, not reported: its message quotes the file (header).
    try { raw = JSON.parse(body); } catch { return { ok: false, refusals: [{ code: 'not-json' }] }; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.format !== LEAVE_FILE_FORMAT) {
        return { ok: false, refusals: [{ code: 'not-a-leave-file' }] };
    }
    if (!VERSIONS_READ.includes(raw.version)) {
        const newer = Number.isInteger(raw.version) && raw.version > LEAVE_FILE_VERSION;
        return { ok: false, refusals: [{ code: newer ? 'newer-version' : 'unknown-version' }] };
    }
    if (typeof raw.digest !== 'string' || !SEAL.test(raw.digest)) return { ok: false, refusals: [{ code: 'not-sealed' }] };
    const file = inNfc(raw);
    // `crypto.subtle` exists only in a secure context. The app is always served over HTTPS, but a
    // page without it must still refuse rather than throw (header).
    /** @type {string} */ let seal;
    try { seal = await leaveFileDigest(file); } catch { return { ok: false, refusals: [{ code: 'cannot-check-seal' }] }; }
    // A file sealed before the seal was worked out over NFC was hashed as its text stood. Stage 1 wrote
    // NFC then too, so the two agree for every such file; this is for one whose sheet spellings were
    // not, which must still read as the file that was made.
    if (seal !== raw.digest) {
        const { digest: _ignored, ...rest } = raw;
        /** @type {string} */ let asWritten;
        try { asWritten = 'sha256:' + await sha256Hex(canonicalJson(rest)); } catch { return { ok: false, refusals: [{ code: 'cannot-check-seal' }] }; }
        if (asWritten !== raw.digest) return { ok: false, refusals: [{ code: 'changed-since-made' }] };
    }
    // A sealed file the validator did not foresee must still be REFUSED, never thrown: the error's
    // message would reach the Error Log, and the file names people (header).
    /** @type {Refusal[]} */ let refusals;
    try { refusals = validateLeaveFile(file); } catch { return { ok: false, refusals: [{ code: 'bad-field' }] }; }
    return refusals.length ? { ok: false, refusals } : { ok: true, file };
}

// ── What each part of a file must be ────────────────────────────────────────────────────────────

/** @typedef {Record<string, any>} Loose  an object of the file nobody has checked yet: what the rules below are for */

const isObj = (/** @type {unknown} */ v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isName = (/** @type {unknown} */ v) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= NAME_MAX;
const isCount = (/** @type {unknown} */ v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000;
/** Text no longer than `max`. @param {unknown} v @param {number} max */
const isText = (v, max) => typeof v === 'string' && v.length <= max;
/** An object with no field but these. @param {Loose} o @param {string[]} keys */
const holdsOnly = (o, keys) => isObj(o) && Object.keys(o).every(k => keys.includes(k));

/** @param {Loose} s @param {number} year */
const sourceOk = (s, year) => holdsOnly(s, ['sha256', 'firstDate', 'lastDate', 'clerksLastSaved', 'lastSavedByClerk'])
    && typeof s.sha256 === 'string' && HEX64.test(s.sha256)
    && s.firstDate === `${year}-01-01` && isRealIsoDate(s.lastDate) && s.lastDate >= `${year}-12-31` && s.lastDate <= `${year + 1}-01-31`
    && (s.clerksLastSaved === null || (typeof s.clerksLastSaved === 'string' && ISO_INSTANT.test(s.clerksLastSaved)))
    && (s.lastSavedByClerk === null || typeof s.lastSavedByClerk === 'boolean');

/** @param {Loose} m */
const madeOk = m => holdsOnly(m, ['on', 'script', 'appVersion']) && isRealIsoDate(m.on) && isText(m.script, 64) && isText(m.appVersion, 16);

/** Carried for the NEXT run (scripts/make-leave-file.mjs → IT ASKS, NEVER GUESSES); the app never renders it.
 *  @param {Loose & { version: number }} file */
function nameMapOk(file) {
    const maps = nameMapKeys(file);
    return holdsOnly(file.nameMap, maps) && maps.every(k => isObj(file.nameMap[k]) && Object.entries(file.nameMap[k]).every(
        ([key, v]) => key.length > 0 && key.length <= 120 && (v === null || isName(v))));
}

/** One of the rows the sheet has for a person. @param {Loose} r */
const sheetRowOk = r => holdsOnly(r, ['row', 'spelt', 'grade', 'used', 'why', 'printed'])
    && Number.isInteger(r.row) && r.row >= 1 && r.row <= 100_000 && isName(r.spelt) && GRADES.includes(r.grade)
    && typeof r.used === 'boolean' && (r.used ? r.why === undefined : ROW_WHY.includes(r.why))
    && holdsOnly(r.printed, ['carriedForward', 'allowance', 'used', 'columnE', 'remaining'])
    && ['carriedForward', 'allowance', 'used', 'columnE'].every(k => isCount(r.printed[k]))
    && Number.isInteger(r.printed.remaining) && Math.abs(r.printed.remaining) <= 1000;

/** @param {Loose} e @param {number} version */
const columnEOk = (e, version) => holdsOnly(e, ['datedDays', 'joinerReduction', 'lump', 'unexplained', 'countedTwice'])
    && ['datedDays', 'joinerReduction', 'lump', 'unexplained'].every(k => isCount(e[k]))
    // Present only from version 3, and only above 0 (header).
    && (e.countedTwice === undefined || (version >= 3 && isCount(e.countedTwice) && e.countedTwice > 0));

/** @param {Loose} c */
const correctedOk = c => holdsOnly(c, ['remaining', 'because']) && Number.isInteger(c.remaining)
    && Array.isArray(c.because) && c.because.every((/** @type {string} */ b) => CORRECTED_BECAUSE.includes(b));

/**
 * A person's figures: none without a row. A person's grade is the grade of the row their figures come from (header): the
 * card draws the grade beside figures that were read from that row's block, and the two must say the same.
 * @param {Loose} p @param {number} version
 */
function figuresOk(p, version) {
    if (!p.sheetRows.length) return p.columnE === null && p.corrected === null;
    const usedRows = p.sheetRows.filter((/** @type {Loose} */ r) => r && r.used === true);
    return usedRows.length === 1 && usedRows[0].grade === p.grade && columnEOk(p.columnE, version) && correctedOk(p.corrected);
}

/**
 * A person's rulings (header): absent, or — from version 2 — a non-empty list, each on one of the person's own rows, in that
 * row's grade and spelling, its key made from them, no ruling twice. A typed Used names the figure that row prints.
 * @param {{ rulings?: unknown, sheetRows: SheetRow[] }} p a person whose rows have passed
 * @param {{ version: number, source: LeaveFile['source'] }} file
 */
function rulingsOk(p, { version, source }) {
    if (p.rulings === undefined) return true;
    if (version < 2 || !Array.isArray(p.rulings) || !p.rulings.length || p.rulings.length > 50) return false;
    const seen = new Set();
    return p.rulings.every(r => {
        if (!isObj(r) || typeof r.kind !== 'string' || !Object.hasOwn(RULING_FIELDS, r.kind)
            || !RULING_FIELDS[r.kind].every(k => Object.hasOwn(r, k)) || !holdsOnly(r, RULING_FIELDS[r.kind])) return false;
        const row = p.sheetRows.find(x => x.row === r.row);
        if (!row || !isName(r.spelt) || keySpelling(r.spelt) !== keySpelling(row.spelt)) return false;
        const base = `${row.grade}|${keySpelling(r.spelt)}`;
        const ok = r.kind === 'typed-used'
            ? r.key === base && isCount(r.typed) && isCount(r.counted) && r.typed === row.printed.used
            : isRealIsoDate(r.date) && r.date >= source.firstDate && r.date <= source.lastDate && r.key === `${base}|${r.date}`;
        const id = `${r.kind}|${r.key}|${r.row}`;
        if (!ok || seen.has(id)) return false;
        seen.add(id);
        return true;
    });
}

/** A person's own entry, whose name has passed. @param {Loose & { sheetRows: SheetRow[] }} p @param {LeaveFile} file */
const personOk = (p, file) => holdsOnly(p, ['name', 'grade', 'sheetRows', 'columnE', 'corrected', 'rulings'])
    && GRADES.includes(p.grade) && Array.isArray(p.sheetRows) && p.sheetRows.length <= 6
    && p.sheetRows.every(sheetRowOk) && figuresOk(p, file.version) && rulingsOk(p, file);

/**
 * Why a day, whose person and date have passed, is not one the app can hold; null when it is. In this order: the first that
 * applies is the one said.
 * @param {LeaveDay} d @param {LeaveFile} file @returns {string|null}
 */
function dayRefusal(d, file) {
    if (d.date < file.source.firstDate || d.date > file.source.lastDate) return 'outside-sheet';
    const sunday = isSundayIso(d.date);
    if (d.kind !== 'leave') return sunday ? wrongYear() : 'bad-day';
    if (sunday) return 'sunday-leave';
    return isChristmasIso(d.date) ? 'christmas-leave' : wrongYear();
    function wrongYear() { return d.leaveYear !== leaveYearDue(d, file.year) ? 'bad-leave-year' : null; }
}

/**
 * Every structural rule and every sum, for a file already parsed. The seal is NOT checked here
 * (`readLeaveFile` does, and Stage 1 runs this before sealing). At most MAX_REFUSALS are returned,
 * the last of them saying how many more there were.
 * @param {any} file
 * @returns {Refusal[]}
 */
export function validateLeaveFile(file) {
    /** @type {Refusal[]} */ const out = [];
    let more = 0;
    /** @param {Refusal} r */
    const refuse = r => { if (out.length < MAX_REFUSALS) out.push(r); else more++; };
    /** @param {string} field */
    const bad = field => refuse({ code: 'bad-field', field });
    const finish = () => (more ? [...out, { code: 'more', field: String(more) }] : out);

    if (!isObj(file)) return [{ code: 'not-a-leave-file' }];
    for (const k of Object.keys(file)) if (!TOP_FIELDS.includes(k)) bad(k);
    if (file.format !== LEAVE_FILE_FORMAT) return [{ code: 'not-a-leave-file' }];
    if (!VERSIONS_READ.includes(file.version)) return [{ code: 'unknown-version' }];
    if (!Number.isInteger(file.year) || file.year < 2020 || file.year > 2100) return [{ code: 'bad-field', field: 'year' }];

    if (!sourceOk(file.source, file.year)) { bad('source'); return finish(); }
    if (!madeOk(file.made)) bad('made');
    if (!nameMapOk(file)) bad('nameMap');
    if (!isCount(file.unplacedSundayTags)) bad('unplacedSundayTags');

    if (!Array.isArray(file.people) || file.people.length > 500) { bad('people'); return finish(); }
    const { people, malformed } = readPeople(file, refuse);
    if (!Array.isArray(file.days) || file.days.length > 20_000) { bad('days'); return finish(); }
    const daysOf = readDays(file, people, malformed, refuse);

    // A double slot's date must be one of the person's grid days: the slot kept is the day of leave.
    for (const p of people.values()) {
        const grid = new Set(daysOf(p.name).filter(d => d.foundIn === 'grid').map(d => d.date));
        if ((p.rulings ?? []).some(r => r.kind === 'double-slot' && !grid.has(r.date))) bad(`people:${p.name}`);
    }
    // the sums, person by person — the file must agree with the sheet's own printed figures
    for (const p of people.values()) for (const sum of personSums(p, daysOf(p.name))) refuse({ code: `sum-${sum}`, name: p.name });

    refuseListedTwice(file, new Set(people.keys()), refuse);
    return finish();
}

/**
 * The people whose own entries pass, by name, and the names whose entry was refused: such a person is not refused AGAIN for
 * each of their days.
 * @param {LeaveFile} file @param {(r: Refusal) => void} refuse
 */
function readPeople(file, refuse) {
    /** @type {Map<string, LeavePerson>} */ const people = new Map();
    /** @type {Set<string>} */ const malformed = new Set();
    for (const p of file.people) {
        if (!isObj(p) || !isName(p.name)) refuse({ code: 'bad-field', field: 'people' });
        else if (people.has(p.name)) refuse({ code: 'duplicate-person', name: p.name });
        else if (personOk(p, file)) people.set(p.name, p);
        else { malformed.add(p.name); refuse({ code: 'bad-field', field: `people:${p.name}` }); }
    }
    return { people, malformed };
}

/**
 * The days that pass, by person.
 * @param {LeaveFile} file @param {Map<string, LeavePerson>} people @param {Set<string>} malformed @param {(r: Refusal) => void} refuse
 * @returns {(name: string) => LeaveDay[]}
 */
function readDays(file, people, malformed, refuse) {
    /** @type {Map<string, LeaveDay[]>} */ const byName = new Map();
    const seen = new Set();
    for (const d of file.days) {
        if (!holdsOnly(d, ['name', 'date', 'kind', 'foundIn', 'countedBySheet', 'leaveYear']) || !isName(d.name)) { refuse({ code: 'bad-field', field: 'days' }); continue; }
        if (malformed.has(d.name)) continue;
        const where = { name: d.name, date: typeof d.date === 'string' ? d.date : '' };
        if (!isRealIsoDate(d.date)) { refuse({ code: 'bad-date', ...where }); continue; }
        if (!people.has(d.name)) { refuse({ code: 'unknown-person', name: d.name }); continue; }
        if (!placeOk(d, file.version)) { refuse({ code: 'bad-day', ...where }); continue; }
        const key = `${d.name}|${d.date}`;
        if (seen.has(key)) { refuse({ code: 'duplicate-day', ...where }); continue; }
        seen.add(key);
        const code = dayRefusal(d, file);
        if (code) { refuse({ code, ...where }); continue; }
        byName.set(d.name, (byName.get(d.name) ?? []).concat(d));
    }
    return name => byName.get(name) ?? [];
}

/** Who is not in the file, and why: nobody is in two of its lists. @param {Loose} file @param {Set<string>} listed @param {(r: Refusal) => void} refuse */
function refuseListedTwice(file, listed, refuse) {
    /** @param {string} field @param {(v: any) => boolean} ok @param {(v: any) => string} nameOf */
    const list = (field, ok, nameOf) => {
        if (!Array.isArray(file[field]) || !file[field].every(ok)) { refuse({ code: 'bad-field', field }); return; }
        for (const name of file[field].map(nameOf)) {
            if (listed.has(name)) refuse({ code: 'duplicate-person', name });
            listed.add(name);
        }
    };
    list('notImported', n => holdsOnly(n, ['name', 'reason']) && isName(n.name) && NOT_IMPORTED_REASONS.includes(n.reason), n => n.name);
    list('absentFromWorkbook', isName, n => n);
}

// ── What a refusal says ─────────────────────────────────────────────────────────────────────────

const SUM_WORDS = /** @type {Record<string, string>} */ ({
    'sum-used': 'the days in the grid do not add up to the sheet’s own Used figure',
    'sum-column-e': 'the over-quota days do not add up to the sheet’s own column E',
    'sum-remaining': 'the sheet’s own figures do not add up (carried forward + allowance − used − over quota)',
    'sum-corrected': 'the corrected figure does not follow from the days',
    'sum-no-row': 'the days do not match whether the sheet has a totals row',
});

const REFUSAL_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const REFUSAL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
    'October', 'November', 'December'];
/**
 * A refusal's date in the words the leave card uses for a day ("Tue 24 February 2026", as `dayLabel` in
 * al-leave-words.js) — spelt here because this module imports no app module. A date that is not a real one is
 * quoted as it stands: it is what the refusal is about.
 * @param {string} s
 */
function refusalDay(s) {
    if (!isRealIsoDate(s)) return s;
    const [y, m, d] = s.split('-').map(Number);
    return `${REFUSAL_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${REFUSAL_MONTHS[m - 1]} ${y}`;
}

/**
 * The sentence for a refusal — plain text, for `textContent` and for the Stage 1 script's output.
 * @param {Refusal} r
 * @returns {string}
 */
export function describeRefusal(r) {
    const who = r.name ? `${r.name}: ` : '';
    const on = r.date ? ` (${refusalDay(r.date)})` : '';
    switch (r.code) {
    case 'empty': return 'Nothing was chosen or pasted.';
    case 'too-large': return 'This file is too large to be a leave file.';
    case 'not-json':
    case 'not-a-leave-file': return 'This is not a leave file. Choose the .json file a session made from the clerks’ workbook.';
    case 'newer-version': return 'This leave file was made by a newer method than this copy of the app knows. Reload the app to update it, then try again.';
    case 'unknown-version': return 'This leave file’s version is not one the app knows.';
    case 'not-sealed':
    case 'changed-since-made': return 'This leave file has been changed since it was made, so it is not used. Ask a session for a fresh one: corrections go back through the session, never into the file.';
    case 'duplicate-person': return `${who}listed twice.`;
    case 'unknown-person': return `${who}has days in the file but no entry of their own.`;
    case 'bad-date': return `${who}a date that is not a real date${on}.`;
    case 'bad-day': return `${who}a day that is not in the expected form${on}.`;
    case 'duplicate-day': return `${who}the same date twice${on}.`;
    case 'outside-sheet': return `${who}a date outside the sheet’s own dates${on}.`;
    case 'sunday-leave': return `${who}leave on a Sunday${on}. The app never records leave on a Sunday.`;
    case 'christmas-leave': return `${who}leave on Christmas Day or Boxing Day${on}, which the sheet marks closed.`;
    case 'bad-leave-year': return `${who}a day charged to the wrong year’s allowance${on}.`;
    case 'cannot-check-seal': return 'This browser cannot check the file’s seal, so it is not used. Open Operations over https and try again.';
    case 'more': return `And ${r.field} more.`;
    case 'bad-field': return `Part of the file is not in the expected form${r.field ? ` (${r.field})` : ''}.`;
    default: return typeof r.code === 'string' && Object.hasOwn(SUM_WORDS, r.code) ? `${who}${SUM_WORDS[r.code]}.` : 'The file could not be read.';
    }
}
