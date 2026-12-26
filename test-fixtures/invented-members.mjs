// @ts-check
/**
 * invented-members.mjs — colleagues who exist only in a test, for the unit suites and the browser specs alike.
 *
 * A test that needs a member of some grade, line or role, and not one particular colleague, uses one of these, never a
 * name from the roster: a test that names a colleague prints that name in its output, and breaks the day they leave
 * (the leaver checklist removes their row, and with it every test that looked them up). Invented surnames are built
 * from "example", "sample" or "exam", so none can be mistaken for a colleague's or collide with one.
 *
 * THE ROW IS SERVED, NOT ASSUMED. A module that looks a name up (`teamMembers`, the server's roster-members.json) must
 * find the invented member there, so each helper below puts the row where the code under test reads it, and gives
 * back the way to take it out again:
 *   · `inventedRow`        — a client `teamMembers` row (roster-member-data.js shape), a main-line CEA by default;
 *   · `inventedAtWorkOn`    — such a row, in the week of the main line that is due at work on a given day;
 *   · `serveInventedRows`  — pushes rows onto the live `teamMembers` array a unit test imported, and answers the undo
 *     (a suite that serves its colleagues for its whole run, before the modules that read the roster load, keeps them:
 *     each test file runs in a process of its own);
 *   · `withInventedOnRoster` — a copy of the server roster (functions/roster-members.json shape) with names added to
 *     the lists the endpoints read.
 * The browser specs serve rows into the page's roster file through e2e/fixtures.js → `withInventedMember`, which builds
 * its row here.
 */

/** The default invented colleague's name. */
export const INVENTED_NAME = 'Q. Example';

/**
 * A client roster row for an invented colleague: a main-line CEA in week 1 unless `fields` says otherwise.
 * @param {Record<string, unknown>} [fields] any other properties of the row: `name`, `role`, `rosterType`, `currentWeek`…
 * @returns {{ name: string, currentWeek: number, rosterType: string, role: string, [k: string]: unknown }}
 */
export function inventedRow(fields = {}) {
    return { name: INVENTED_NAME, currentWeek: 1, rosterType: 'main', role: 'CEA', ...fields };
}

/**
 * An invented main-line CEA whose own pattern has them at work on `day`, in the first week of the line that does.
 * For a test that needs such a pattern: searching the live rows for one stops finding anybody the day everyone on
 * the line is given a dated move onto another (the new CEA link), and a loop that then fills up on "their" working
 * days never ends.
 * @param {{ getPatternShift: Function, isWorkedShift: Function, CONFIG: any }} roster roster-data.js, or those three of it
 * @param {Date} day
 * @param {Record<string, unknown>} [fields] any other properties of the row
 */
export function inventedAtWorkOn({ getPatternShift, isWorkedShift, CONFIG }, day, fields = {}) {
    for (let currentWeek = 1; currentWeek <= CONFIG.MAIN_ROSTER_WEEKS; currentWeek++) {
        const row = inventedRow({ ...fields, currentWeek });
        if (isWorkedShift(getPatternShift(row, day))) return row;
    }
    throw new Error(`no week of the main line is at work on ${day.toDateString()}`);
}

/**
 * Add rows to the `teamMembers` array a unit test imported from roster-data.js, which every module that looks a
 * member up reads live. Answers the undo; call it in a `finally` or an `after`.
 * @param {any[]} teamMembers the live array
 * @param {Array<Record<string, unknown>>} rows each a whole row (see `inventedRow`)
 * @returns {() => void}
 */
export function serveInventedRows(teamMembers, rows) {
    teamMembers.push(...rows);
    return () => {
        for (const row of rows) {
            const at = teamMembers.indexOf(row);
            if (at !== -1) teamMembers.splice(at, 1);
        }
    };
}

/**
 * A copy of a server roster (functions/roster-members.json) with invented names added: each to `activeMembers`, and
 * to every list `where` names — a grade (`cea`, `ces`, `dispatcher`) or a role (`manager`, `designer`, `admin`).
 * @param {any} roster the server roster, as read
 * @param {Record<string, string[]>} where list → the names to add to it
 * @returns {any}
 */
export function withInventedOnRoster(roster, where) {
    const out = { ...roster, roles: { ...roster.roles } };
    const added = new Set(Object.values(where).flat());
    out.activeMembers = [...roster.activeMembers, ...[...added].filter(n => !roster.activeMembers.includes(n))];
    for (const [list, names] of Object.entries(where)) {
        if (list in out.roles) out.roles[list] = [...out.roles[list], ...names];
        else out[list] = [...(roster[list] ?? []), ...names];
    }
    return out;
}
