// @ts-check
/**
 * al-sheet-fixture.js — a sealed leave file for the Annual Leave sheet card (operations-al-sheet.js),
 * built at test time and never written to disk. Used by the Operations, Operations drawing, axe, signed-in and
 * visual specs.
 *
 * ── WHO IS IN IT, AND WHY NOBODY IS NAMED HERE ──────────────────────────────────────────────────
 *
 * The card compares a file with the roster the app holds, so the file's people have to be members it
 * can record leave for — invented names would all land under "not compared". So two members are taken
 * from the roster AS IT STANDS, by rule (main-line CEAs with no start date, both recordable), and
 * never by name: a roster name typed here beside its leave is exactly what
 * payroll-anonymity.test.mjs exists to stop. Every DATE is found from that member's own pattern, so
 * a pattern edit moves a date rather than turning a working day into a rest day under the test.
 *
 *   member A — a day that matches, a day the app lacks, a day on a rest day, and a day only in the app
 *   member B — a day that matches, so one person needs a look and one agrees
 *
 * And one invented name, on the sheet but not in the app, for the "not compared" list. On request, a
 * member who has LEFT since the file was made — on the roster, hidden, also taken by rule — whose
 * records the card must not read.
 */
import { teamMembers, getBaseShift, isBankHoliday } from '../roster-data.js';
import { parseISODate, isSunday } from '../date-format.js';
import { leaveRecordability } from '../al-leave-compare.js';
import { entitlementFor } from '../al-entitlement.js';
import { sealLeaveFile, LEAVE_FILE_FORMAT, LEAVE_FILE_VERSION } from '../al-leave-file.js';

const DAY_MS = 86_400_000;
/** @param {string} d */
const nextDay = d => new Date(Date.parse(`${d}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);
/** @param {string} s */
export const isTimed = s => /^\d\d:\d\d-\d\d:\d\d$/.test(s);
/** @param {string} s */
const isResting = s => s === 'RD' || s === 'OFF';

/**
 * The first date from `from` — never a Sunday, a bank holiday or one already used — whose pattern
 * shift passes `want`.
 * @param {import('../roster-data.js').TeamMember} m @param {string} from @param {(shift: string) => boolean} want @param {string[]} [not]
 */
export function findDay(m, from, want, not = []) {
    for (let d = from, i = 0; i < 300; d = nextDay(d), i++) {
        if (isSunday(d) || isBankHoliday(parseISODate(d)) || not.includes(d)) continue;
        if (want(getBaseShift(m, parseISODate(d)))) return d;
    }
    throw new Error(`no such day from ${from}`);
}

/** A grid day of leave, as Stage 1 writes it. @param {string} name @param {string} date */
const gridDay = (name, date) => ({ name, date, kind: 'leave', foundIn: 'grid', countedBySheet: true });
/** An override as Firestore holds it, last written at `createdAt` (ms). @param {string} name @param {string} date @param {number} [createdAt] */
const alRecord = (name, date, createdAt = 1_770_000_000_000) => ({ id: `${name}|${date}`, memberName: name, date, type: 'annual_leave', value: 'AL',
    note: '', source: 'manual', createdAt });

/**
 * A person whose figures agree with their own grid days, and whose allowance is the app's own — or
 * `off` days more than it, for the case of an allowance the two sides disagree about — with `lump`
 * days over quota in column E and no date, which no record can be checked against.
 * @param {number} year @param {import('../roster-data.js').TeamMember} m @param {number} used @param {number} [off] @param {number} [lump]
 */
function person(year, m, used, off = 0, lump = 0) {
    const allowance = (entitlementFor(m, year) ?? 32) + off;
    const printed = { carriedForward: 0, allowance, used, columnE: lump, remaining: allowance - used - lump };
    return {
        name: m.name, grade: 'CEA',
        sheetRows: [{ row: 10, spelt: 'Sheet spelling', grade: 'CEA', used: true, printed }],
        columnE: { datedDays: 0, joinerReduction: 0, lump, unexplained: 0 },
        corrected: { remaining: printed.remaining, because: [] },
    };
}

/**
 * The file, its text, the records the app holds, and the dates each case landed on.
 * @param {{ savedDaysAgo?: number|null, bAllowanceOff?: number, withLeaver?: boolean, bMissing?: boolean,
 *           bUndatedOnly?: number, today?: Date, year?: number, appOnlyRemovable?: boolean }} [o]
 *        how long before today the clerks last saved the sheet (null: the file does not say), how many
 *        days more than the app's figure the sheet allows member B, whether the file holds a member who
 *        has left since it was made, whether B too has a day the app lacks — so a Save can write for
 *        two people, one of whom a colleague's change stops — and, instead of B's days, how many days
 *        over quota the sheet takes off B with no date: leave on the sheet that no day of it shows.
 *        `today`: the day the file is made, and its save date counted back from — the real today unless
 *        a test fixes the page's clock (the visual baselines do: a file made on the day the baseline was
 *        drawn would read a day older every day after it)
 *        `year`: the leave year the file is for — TODAY's year unless a test says (test audit, 24 Nov 2026). It
 *        was a fixed 2026, and a Save refuses a file older than last year (`oldestSaveableYear`), so every
 *        Save journey built on it would have failed from 1 January 2028.
 *        `appOnlyRemovable`: whether A's leave the sheet lacks was booked BEFORE the clerks saved their
 *        copy, so a Save removes it (owner, 29 Nov 2026). By default it was booked on the day the file was
 *        made, after their save — the sheet may not have it yet — so it is kept, and a Save of A adds
 *        only what the journeys written before removal expect.
 */
export async function alSheetFixture({ savedDaysAgo = 2, bAllowanceOff = 0, withLeaver = false, bMissing = false, bUndatedOnly = 0,
    today = new Date(), year = today.getFullYear(), appOnlyRemovable = false } = {}) {
    const [A, B] = teamMembers.filter(m => m.role === 'CEA' && m.rosterType === 'main' && !m.startDate
        && leaveRecordability(m, year) === null);
    if (!A || !B) throw new Error('the roster no longer has two recordable main-line CEAs');
    const L = withLeaver ? teamMembers.find(m => leaveRecordability(m, year) === 'leaver') : null;
    if (withLeaver && !L) throw new Error('the roster has no leaver to stand for one');

    const match = findDay(A, `${year}-03-02`, isTimed);
    const missing = findDay(A, `${year}-03-02`, isTimed, [match]);
    const restDay = findDay(A, `${year}-03-02`, isResting);
    const appOnly = findDay(A, `${year}-04-06`, isTimed, [match, missing]);
    const bMatch = findDay(B, `${year}-05-04`, isTimed);
    const bLacks = bMissing ? findDay(B, `${year}-05-04`, isTimed, [bMatch]) : null;

    const saved = savedDaysAgo === null ? null
        : new Date(today.getTime() - savedDaysAgo * DAY_MS).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const file = await sealLeaveFile({
        format: LEAVE_FILE_FORMAT, version: LEAVE_FILE_VERSION, year,
        source: { sha256: 'e'.repeat(64), firstDate: `${year}-01-01`, lastDate: `${year + 1}-01-02`,
                  clerksLastSaved: saved, lastSavedByClerk: true },
        made: { on: today.toISOString().slice(0, 10), script: 'e2e fixture', appVersion: 'e2e' },
        nameMap: { rows: {}, cells: {}, tags: {} },
        // In code-unit order by name, as Stage 1 writes them.
        people: [person(year, A, 3), bUndatedOnly ? person(year, B, 0, bAllowanceOff, bUndatedOnly) : person(year, B, bLacks ? 2 : 1, bAllowanceOff),
            ...(L ? [person(year, L, 0)] : [])]
            .sort((p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : 0)),
        days: [gridDay(A.name, match), gridDay(A.name, missing), gridDay(A.name, restDay),
            ...(bUndatedOnly ? [] : [gridDay(B.name, bMatch)]), ...(bLacks ? [gridDay(B.name, bLacks)] : [])],
        absentFromWorkbook: [],
        notImported: [{ name: 'Z. Example', reason: 'not-in-app' }],
        unplacedSundayTags: 0,
    });
    return {
        text: JSON.stringify(file), file, A, B, L, year,
        dates: { match, missing, restDay, appOnly, bMatch, bMissing: bLacks },
        records: [alRecord(A.name, match), alRecord(A.name, appOnly, appOnlyRemovable ? undefined : today.getTime()),
            ...(bUndatedOnly ? [] : [alRecord(B.name, bMatch)])],
    };
}
