// @ts-check
/**
 * al-leave-file.js — the LEAVE FILE: what a valid one is, and how to tell it is the one that was made.
 *
 * ── WHY THERE IS A FILE BETWEEN THE WORKBOOK AND THE APP ──
 * The clerks' annual-leave workbook is a quota grid, not a leave register (docs/AL_WORKBOOK.md §1), full of traps
 * for a reader. So the app never reads it: a session does, following AL_WORKBOOK.md (scripts/make-leave-file.mjs,
 * "Stage 1"), and writes this file; the Operations card reads the FILE (operations-al-sheet.js, "Stage 2"). Both
 * import this module, so they cannot disagree about what is valid or how the seal is worked out
 * (docs/DECISIONS.md → The annual leave uploader).
 *
 * ── WHAT THE FILE PROMISES, AND HOW THE APP CHECKS IT RATHER THAN TRUSTING IT ──
 *   · Names are the APP's, never the sheet's. Every sheet row a person has is listed (`sheetRows`), with which was
 *     used and why, because the sheet can hold one person twice (§8 defect 1).
 *   · Every day says where it was found and whether the sheet's own total counts it (`foundIn`, `countedBySheet`),
 *     so a misspelt day, or an over-quota day with a blank count, is still that person's leave (owner decision)
 *     and is not mistaken for one the sheet charged.
 *   · The sheet's printed figures travel with it, and `personSums` re-adds every person's days against them, so a
 *     day THE SHEET COUNTS that was dropped while the file was made fails HERE. A day it does NOT count (a misspelt
 *     grid name, a dated comment beside a blank count, a person with no totals row) has no printed figure to fail
 *     against: `corrected` is worked out from those same days. Only Stage 1's own tests check those.
 *   · A person's grade is the grade of the row their figures come from.
 *   · A RULING the owner has made on a workbook defect is recorded on the person (`rulings`), so a reader sees it
 *     and the next run carries it (scripts/make-leave-file.mjs → THE RULINGS). The sums ACCEPT each by exactly its
 *     size, only on the row it names: a Used TYPED over its COUNTIF (AL_WORKBOOK.md §8 defect 10; owner decision)
 *     is checked against the days counted from the grid instead, and one name in two slots on one date (defect 13;
 *     owner decision) lets the printed Used be one more than the days, for that date, which must be one of the
 *     person's grid days. A ruling the days do not bear out fails the sum it excuses.
 *   · A SEAL (`digest`): SHA-256 over one canonical form of everything else, every string in Unicode NFC. A file
 *     edited by hand is refused, never half-trusted (owner decision): a correction goes back through a session, the
 *     only place the method lives. A copy that only changed form (re-indented, keys reordered, a byte-order mark,
 *     decomposed accents) is the same file.
 *
 * ── REFUSALS ARE RETURNED, NEVER THROWN ──
 * The file names people against their dates of leave. A thrown error reaches the Error Log with its message, and
 * `JSON.parse`'s quotes the text it failed on. So every way a file can be wrong comes back as a coded refusal, and
 * the parse error's own message is never read, kept or shown.
 *
 * Pure: no DOM, no Firebase, no app module. It must load in Node (Stage 1) and in the browser alike.
 */

export const LEAVE_FILE_FORMAT = 'myb-annual-leave';
/**
 * Every version is still READ, so an older file stays usable; an app copy older than the file refuses it as "made
 * by a newer method". The script writes the LOWEST version that holds what a file carries.
 *   2 — a person's `rulings`; a version 1 file may not carry any.
 *   3 — column E's `countedTwice`: a comment date the grid already counts, so the sheet takes that day off twice
 *       and the corrected figure gives it back (AL_WORKBOOK.md §5).
 *   4 — leave named only in a COMMENT on a slot the clerks closed (`slot-comment`, and the name map's `slots`). No
 *       figure on the sheet counts it. In the sheet's own January the YEAR BEFORE pays for it, and its `leaveYear`
 *       says so (AL_WORKBOOK.md §5); the card lets the admin choose again (al-leave-plan.js).
 */
export const LEAVE_FILE_VERSION = 4;
/** Every version this copy reads. */
const VERSIONS_READ = Object.freeze([1, 2, 3, 4]);
/** How old the clerks' copy may be before the card warns that it needs a fresh one (owner decision). */
export const LEAVE_FILE_MAX_AGE_DAYS = 14;
/**
 * About ten times a real file. Measured two ways on purpose: the card refuses a file by its size in BYTES before
 * reading it (`File.size`, operations-al-sheet.js), and `readLeaveFile` refuses text longer than this many
 * CHARACTERS (pasted text has no byte size). A file is never fewer bytes than characters, so one the card lets
 * through always passes here.
 */
export const LEAVE_FILE_MAX_BYTES = 2_000_000;

export const GRADES = Object.freeze(['CEA', 'CES', 'DISP']);
const DAY_KINDS = Object.freeze(['leave', 'sunday-tag', 'sunday-counted']);

/**
 * Where a day was found, which kinds of day it may be, and whether the sheet's own total counts it. Fixed per
 * place, so `countedBySheet` is checked rather than believed.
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
/** Why somebody on the sheet is not in the file's people. Codes, so no free text is rendered. */
export const NOT_IMPORTED_REASONS = Object.freeze(['leaver', 'manager', 'no-allowance', 'not-in-app']);
/** Why a person's corrected remaining differs from the sheet's printed one. */
const CORRECTED_BECAUSE = Object.freeze(['grid-misspelt', 'slot-comment', 'column-e-blank', 'sunday-counted', 'used-typed', 'double-slot', 'column-e-twice']);
/**
 * The rulings a person may carry, and each one's fields (header). `key` is what the next run matches on:
 * `<grade>|<spelling>` (`keySpelling`), plus the date for a double slot. Never a row number: rows move between copies.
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
  *   countedTwice — from version 3, only when above 0
 * @typedef {{ kind: 'typed-used', key: string, spelt: string, row: number, typed: number, counted: number }
 *          | { kind: 'double-slot', key: string, spelt: string, row: number, date: string }} Ruling
  *   `typed-used`: the row's Used is the typed figure, not a COUNTIF; the grid gave `counted` days in its place.
  *   `double-slot`: the name is in two slots on `date`, one day of leave the printed Used counts twice.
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
  *   a file `readLeaveFile` has VERIFIED: sealed, and every field as `validateLeaveFile` requires it
  */

// ── The canonical form and the seal ──

/**
 * One JSON text for a value: object keys sorted (JavaScript's default string order), no whitespace, arrays in
 * their own order, every scalar as `JSON.stringify` writes it. Both stages seal and check through it, and the test
 * pins it to a fixed vector: a change here is a change of FORMAT, not a refactor.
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
 * The same value with every string in it, keys too, in Unicode NFC, so a COPY decomposed on the way (`ö` as `o` +
 * U+0308) is still the file that was made. Built with `Object.fromEntries`, so a key named `__proto__` stays a key
 * and never becomes a prototype.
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
 * The seal a file should carry (header). Normalised BEFORE the canonical form is made, never after: the form sorts
 * keys, and decomposing a key can move it past another (`o` + U+0308 sorts before `p`, `ö` after).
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

// ── Small pure date helpers (no app import: this module loads in Node without the roster) ──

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
 * Whole days from the clerks' last save (its LONDON day) to `todayStr`, below 0 when that day is still to come, or null
 * when the file does not know it.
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
 * The LONDON calendar day an instant falls on, or null for one that is not an instant. The save time is stored in
 * UTC, whose first ten characters would put a save at 00:30 on a summer night on the day before.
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

// ── The sums the sheet's own figures must agree with ──

/**
 * Is this a day of the sheet's OWN January that the YEAR BEFORE pays for: one named only in a comment on a closed slot?
 * Asked of the date and the sheet's year, never of `leaveYear`: the sheet runs into next January, whose `leaveYear` is
 * the sheet's own.
 * @param {{ foundIn: string, date: string }} d @param {number} year the sheet's @returns {boolean}
 */
export const paidByYearBefore = (d, year) => d.foundIn === 'slot-comment' && d.date.startsWith(`${year}-01-`);

/** The name map's parts a file may hold: `slots` from version 4.
 *  @param {{ version: number, nameMap?: { slots?: unknown } }} file @returns {string[]} */
const nameMapKeys = file => ['rows', 'cells', 'tags', ...(file.version >= 4 && file.nameMap?.slots !== undefined ? ['slots'] : [])];

/**
 * Is a day's kind one its place can hold, counted as that place is, in a version that has the place?
 * An own entry only: `FOUND_IN.constructor` is Object, and its missing `kinds` would throw.
 * @param {{ kind?: unknown, foundIn?: unknown, countedBySheet?: unknown }} d @param {number} version @returns {boolean}
 */
function placeOk(d, version) {
    const rule = typeof d.foundIn === 'string' && Object.hasOwn(FOUND_IN, d.foundIn) ? FOUND_IN[d.foundIn] : undefined;
    const kind = String(d.kind);
    return DAY_KINDS.includes(kind) && !!rule && rule.kinds.includes(kind) && d.countedBySheet === rule.counted
        && (d.foundIn !== 'slot-comment' || version >= 4);
}

/**
 * The `leaveYear` a day must carry, which Stage 1 writes and `validateLeaveFile` holds it to: NEXT January comes out of
 * this year's allowance; a day the year before pays for (`paidByYearBefore`), out of that year's; any other carries none.
 * @param {{ kind: string, foundIn: string, date: string }} d @param {number} year the sheet's @returns {number|undefined}
 */
export function leaveYearDue(d, year) {
    if (d.kind === 'leave' && d.date.startsWith(`${year + 1}-`)) return year;
    return paidByYearBefore(d, year) ? year - 1 : undefined;
}

/** @param {LeavePerson} person @returns {SheetRow|null} the row the person's figures come from */
export function usedRow(person) {
    return Array.isArray(person?.sheetRows) ? (person.sheetRows.find(r => r && r.used === true) ?? null) : null;
}

/**
 * Which of the sums fail for one person, given their days. Empty means the file agrees with the sheet:
 *   used       — days the row's own count finds (the grid, a plain-name Sunday) = the printed Used;
 *   column-e   — dated over-quota days + the undated parts = the printed column E;
 *   remaining  — every row: carried forward + allowance − (Used + column E) = the printed Remaining, the sheet's
 *                own formula (AL_WORKBOOK.md §3), so a misread figure shows;
 *   corrected  — the corrected remaining = the printed one, less the leave the sheet's total misses, plus a Sunday
 *                it charges, plus what the used row's rulings say its Used overstates; `because` names exactly those.
 * A ruling on the used row moves the `used` sum by exactly its size (header); one on another row moves nothing.
 * A person with no totals row has no figures: every leave day must then be `no-totals-row` or `slot-comment`.
 * A `slot-comment` day the year before pays for moves nothing here; one of this year's own is leave the total misses.
 * @param {LeavePerson} person
 * @param {LeaveDay[]} days that person's days
 * @param {number} year the sheet's
 * @returns {string[]}
 */
export function personSums(person, days, year) {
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
    // What the printed Used overstates the days by.
    const typedOver = typed.reduce((n, r) => n + (r.kind === 'typed-used' ? r.typed - r.counted : 0), 0);
    // (That a typed figure is the one its row prints, and that no ruling is there twice, the validator checks.)
    if (count(d => d.foundIn === 'grid') + typedOver + doubles !== row.printed.used) out.push('used');
    const e = person.columnE;
    const dated = count(d => d.foundIn === 'column-e');
    const twice = e?.countedTwice ?? 0;   // column E's days the grid already counts: taken off twice, given back
    // Never more days counted twice than the grid gives this person.
    if (!e || e.datedDays !== dated || twice > count(d => d.foundIn === 'grid')
        || dated + e.joinerReduction + e.lump + e.unexplained + twice !== row.printed.columnE) out.push('column-e');
    for (const r of rows) {
        const p = r.printed;
        if (p.carriedForward + p.allowance - (p.used + p.columnE) !== p.remaining) { out.push('remaining'); break; }
    }
    const misspelt = count(d => d.foundIn === 'grid-misspelt');
    const blankE = count(d => d.foundIn === 'column-e-uncounted');
    const sundays = count(d => d.kind === 'sunday-counted');
    const slots = count(d => d.foundIn === 'slot-comment' && !paidByYearBefore(d, year));
    const because = [misspelt && 'grid-misspelt', slots && 'slot-comment', blankE && 'column-e-blank', sundays && 'sunday-counted',
        typedOver && 'used-typed', doubles && 'double-slot', twice && 'column-e-twice'].filter(Boolean).sort();
    const c = person.corrected;
    if (!c || c.remaining !== row.printed.remaining - misspelt - slots - blankE + sundays + typedOver + doubles + twice
        || canonicalJson([...c.because].sort()) !== canonicalJson(because)) out.push('corrected');
    return out;
}

// ── Reading a file ──

/**
 * Read a leave file from its text: refused by name, never defaulted. The seal is checked before the structure: a
 * file that is not what was made is refused as such whatever else is wrong with it, and a sealed file that still
 * fails is a fault in Stage 1.
 *
 * A leading byte-order mark is not part of the file (`Blob.text()` drops one, Node's `readFileSync` keeps it), and
 * the file handed back is its NFC form, so its names match the roster's however the copy spelt its accents.
 * @param {string} text
 * @returns {Promise<{ ok: true, file: LeaveFile } | { ok: false, refusals: Refusal[] }>}
 */
export async function readLeaveFile(text) {
    if (typeof text !== 'string') return { ok: false, refusals: [{ code: 'empty' }] };
    const body = text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
    if (!body.trim()) return { ok: false, refusals: [{ code: 'empty' }] };
    if (body.length > LEAVE_FILE_MAX_BYTES) return { ok: false, refusals: [{ code: 'too-large' }] };
    /** @type {any} */ let raw;
    // The parse error is DISCARDED: its message quotes the file (header).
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
    // `crypto.subtle` exists only in a secure context; a page without it must refuse, not throw (header).
    /** @type {string} */ let seal;
    try { seal = await leaveFileDigest(file); } catch { return { ok: false, refusals: [{ code: 'cannot-check-seal' }] }; }
    // A file sealed over its text as it stood, before the seal was worked out over NFC, must still read as the file
    // that was made.
    if (seal !== raw.digest) {
        const { digest: _ignored, ...rest } = raw;
        /** @type {string} */ let asWritten;
        try { asWritten = 'sha256:' + await sha256Hex(canonicalJson(rest)); } catch { return { ok: false, refusals: [{ code: 'cannot-check-seal' }] }; }
        if (asWritten !== raw.digest) return { ok: false, refusals: [{ code: 'changed-since-made' }] };
    }
    // A sealed file the validator did not foresee must be REFUSED, never thrown (header).
    /** @type {Refusal[]} */ let refusals;
    try { refusals = validateLeaveFile(file); } catch { return { ok: false, refusals: [{ code: 'bad-field' }] }; }
    return refusals.length ? { ok: false, refusals } : { ok: true, file };
}

// ── What each part of a file must be ──

/** @typedef {Record<string, any>} Loose  an object of the file nobody has checked yet */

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
    // Present only from version 3, and only above 0.
    && (e.countedTwice === undefined || (version >= 3 && isCount(e.countedTwice) && e.countedTwice > 0));

/** @param {Loose} c */
const correctedOk = c => holdsOnly(c, ['remaining', 'because']) && Number.isInteger(c.remaining)
    && Array.isArray(c.because) && c.because.every((/** @type {string} */ b) => CORRECTED_BECAUSE.includes(b));

/**
 * A person's figures: none without a row, and their grade is that row's (header).
 * @param {Loose} p @param {number} version
 */
function figuresOk(p, version) {
    if (!p.sheetRows.length) return p.columnE === null && p.corrected === null;
    const usedRows = p.sheetRows.filter((/** @type {Loose} */ r) => r && r.used === true);
    return usedRows.length === 1 && usedRows[0].grade === p.grade && columnEOk(p.columnE, version) && correctedOk(p.corrected);
}

/**
 * A person's rulings (header): absent, or (from version 2) a non-empty list, each on one of the person's own rows,
 * in that row's grade and spelling, its key made from them, none twice. A typed Used names the figure that row prints.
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
 * Why a day, whose person and date have passed, is not one the app can hold (the first that applies); null when it is.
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
 * Every structural rule and every sum, for a file already parsed. The seal is NOT checked here (`readLeaveFile`
 * does, and Stage 1 runs this before sealing). At most MAX_REFUSALS, the last saying how many more there were.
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
    // The file must agree with the sheet's own printed figures.
    for (const p of people.values()) for (const sum of personSums(p, daysOf(p.name), file.year)) refuse({ code: `sum-${sum}`, name: p.name });

    refuseListedTwice(file, new Set(people.keys()), refuse);
    return finish();
}

/**
 * The people whose own entries pass, by name, and the names refused, so they are not refused AGAIN for each day.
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

/** Nobody is in two of the file's lists. @param {Loose} file @param {Set<string>} listed @param {(r: Refusal) => void} refuse */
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

// ── What a refusal says ──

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
 * A refusal's date as the leave card writes a day ("Tue 24 February 2026", `dayLabel` in al-leave-words.js), spelt
 * here because this module imports no app module. One that is not a real date is quoted as it stands.
 * @param {string} s
 */
function refusalDay(s) {
    if (!isRealIsoDate(s)) return s;
    const [y, m, d] = s.split('-').map(Number);
    return `${REFUSAL_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${REFUSAL_MONTHS[m - 1]} ${y}`;
}

/**
 * The sentence for a refusal: plain text, for `textContent` and for Stage 1's output.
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
    default: return typeof r.code === 'string' && Object.hasOwn(SUM_WORDS, r.code) ? `${who}${SUM_WORDS[r.code]}.` : 'The file couldn’t be read.';
    }
}
