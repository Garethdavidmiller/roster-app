// @ts-check
/**
 * link-designer-import.js — turning somebody ELSE's roster proposal into a design this app can hold.
 *
 * Pure: no DOM, no Firebase, no imports beyond `link-designer-design.js`'s pure helpers and the name limit in
 * `link-designer-design-naming.js`. The UI half is `link-designer-design-library.js`; tests in
 * link-designer-import.test.mjs.
 *
 * ── WHY THIS EXISTS ─────────────────────────────────────────────────────────────────────────────
 *
 * Proposals arrive as a photograph of a handwritten sheet, a Word table or a spreadsheet column, and a tap for every
 * cell of the rotation is enough friction that a colleague's idea never gets compared. The failure this removes is not
 * typing effort but proposals that are never assessed.
 *
 * ── IT IS A TRUST BOUNDARY, AND THAT IS THE WHOLE JOB ───────────────────────────────────────────
 *
 * As `paycalc-transfer.js`'s `validateBackup`: pasted text is not data yet but a claim about data, turned into a design
 * or a refusal, **never a half-design**. The hazards, in the order they bite:
 *
 *   · A cell nobody can read: refused BY NAME with its week and day, never dropped or defaulted to a rest day — an
 *   import "succeeding" four duties light looks lighter than it is, and the hours panel reports a comfortable average
 *   for a week nobody proposed.
 *   · A row of the wrong width: seven days or nothing. A six-column row is a paste that lost a column, and guessing
 *   WHICH is guessing at somebody's rest days.
 *   · A week number outside the rotation, or the same week twice: the paste and rotation disagree, and keeping the last
 *   silently wins an argument the reader did not know was happening.
 *
 * ── WARNINGS ARE NOT ERRORS ─────────────────────────────────────────────────────────────────────
 *
 * A refusal means "this text does not describe a design"; a warning means "it does, and here is what I decided for you"
 * (a short rotation, a token with no exact home). Warnings show BEFORE the save: a decision reported after the write is
 * a notification, not a choice.
 *
 * ── WHAT IT DELIBERATELY DOES NOT DO ────────────────────────────────────────────────────────────
 *
 * No hours, no coverage, no verdict. The workspace's own panels assess the design as they assess a generated one — an
 * importer scoring its input would be a second opinion competing with `runDesignChecks`, and nobody would know which to
 * believe.
 */

import { DAYS, canonicaliseShift, ROTATING_LINES, normaliseCustomShift, isRest } from './link-designer-design.js';
import { MAX_DESIGN_NAME } from './link-designer-design-naming.js';

/** How long a pasted design name may be — the picker's own limit, read from where it is set. */
const MAX_IMPORT_NAME = MAX_DESIGN_NAME;

/**
 * Tokens meaning "not working that day", mapped to the app's one non-worked value, `RD`. `NA` is why the map exists:
 * Marylebone's Sundays are non-contracted, so a paper roster often writes `NA` for "no Sunday duty" and `RD` for a
 * contracted-week rest day. The app has ONE non-worked state, so the distinction cannot survive — and a warning says so
 * rather than leave a grid quietly disagreeing with its sheet.
 *
 * `OFF` and `O` FOLD INTO `RD` TOO (16 Dec 2026). They were stored as `OFF`: the grid draws that as "RD", but Compare
 * read the raw value, so an imported design against the same design painted `RD` was outlined as different on cells
 * that both read "RD". Nothing on the page offers `OFF`, so the import was the only way one got in.
 */
const REST_TOKENS = new Map([
    ['RD', 'RD'], ['R', 'RD'], ['REST', 'RD'], ['REST DAY', 'RD'],
    ['OFF', 'RD'], ['O', 'RD'],
    ['NA', 'RD'], ['N/A', 'RD'], ['-', 'RD'], ['–', 'RD'], ['—', 'RD'],
]);

/** Tokens that mean a spare (cover) day. */
const SPARE_TOKENS = new Set(['SP', 'SPARE', 'S', 'COVER']);

/** A duty time in any of the shapes a person actually types or a spreadsheet exports. */
const TIME_RE = /^(\d{1,2})[:.](\d{2})\s*(?:-|–|—|to)\s*(\d{1,2})[:.](\d{2})$/i;

/**
 * One cell → the value the design stores, or null when it cannot be read. Returns `{ value }` or `{ error }`, never a
 * bare string: "" and "RD" are both legitimate, and telling them from a failure by falsiness gets the empty cell — the
 * commonest — wrong.
 * @param {string} raw
 * @returns {{ value: string, assumed?: string } | { error: string }}
 */
export function parseCell(raw) {
    const t = String(raw ?? '').trim();
    // An EMPTY cell is a rest day — the one silent default, safe in the direction that matters: a blank means nothing
    // is worked, and the mistake it could hide (a duty never written down) is not one the importer can invent.
    if (!t) return { value: 'RD' };

    const upper = t.toUpperCase().replace(/\s+/g, ' ');
    if (SPARE_TOKENS.has(upper)) return { value: 'SPARE' };
    const rest = REST_TOKENS.get(upper);
    // The assumption is reported for anything that is not literally the value stored — `NA` becomes
    // a rest day and the reader has to be told, because their sheet drew a distinction we cannot.
    if (rest) return upper === rest ? { value: rest } : { value: rest, assumed: `“${t}” read as ${rest}` };

    const m = TIME_RE.exec(t);
    if (!m) return { error: `“${t}” is not a time, a rest day or a spare day` };
    const [, h1, m1, h2, m2] = m;
    // BOTH halves of both times: `canonicaliseShift` only pads and re-spells, so `07:75-15:99` once became a duty,
    // counted by the heat map and the hours maths as an ordinary shift.
    if (+h1 > 23 || +h2 > 23 || +m1 > 59 || +m2 > 59) return { error: `“${t}” is not a real time` };
    // Through the app's own canonicaliser, so an imported time is byte-identical to a painted one — two spellings of
    // one duty defeat every comparison.
    const value = canonicaliseShift(`${h1.padStart(2, '0')}:${m1}-${h2.padStart(2, '0')}:${m2}`);
    return typeof value === 'string' && /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(value)
        ? { value }
        : { error: `“${t}” is not a real time` };
}

/** Split one line into cells: tabs first, then commas, then runs of two-or-more spaces.
 * @param {string} line */
function splitRow(line) {
    if (line.includes('\t')) return line.split('\t');
    if (line.includes(',')) return line.split(',');
    return line.split(/ {2,}/);
}

/** True for a header row — the day names, in any order or casing.
 * @param {string[]} cells */
function isHeaderRow(cells) {
    const names = new Set(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat',
        'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']);
    return cells.filter(c => names.has(String(c).trim().toLowerCase())).length >= 4;
}

/**
 * Parse a pasted grid: one line per rotation week, seven day cells, optionally led by a week number and trailed by an
 * hours total.
 *
 * ── WHY THE WEEK NUMBER IS OPTIONAL BUT HONOURED ────────────────────────────────────────────────
 *
 * A pasted spreadsheet column has no numbers, and its order IS the rotation. Where numbers exist they are the author's
 * statement of which line is which, so they win over position. Mixing the two is refused, not reconciled: any rule for
 * placing the silent rows is the importer inventing a rotation.
 *
 * A trailing HOURS column is DISCARDED, without a warning: the workspace computes hours from the duties, and a second
 * figure beside the first is two numbers for one fact.
 * @param {string} text
 * @param {{ lines?: number }} [opts]
 * @returns {{ ok: true, patterns: Record<string, Record<string, string>>, warnings: string[] }
 *          | { ok: false, error: string }}
 */
export function parseGrid(text, { lines = ROTATING_LINES } = {}) {
    // The LINE is not trimmed before splitting, only each cell: trimming eats trailing tabs, and a week ending in two
    // rest days exports as exactly that — a valid row refused as five columns.
    //
    // A line with NO CELLS (empty or spaces) goes. A line of nothing but SEPARATORS is how a spreadsheet copies an
    // all-empty row — a week not yet drawn — and dropping it moved every later unnumbered week up a line (invariant 6).
    // Only a separator can say so: an aligned-columns paste has none.
    const all = String(text ?? '').split(/\r?\n/)
        .filter(l => l.trim() !== '' || /[\t,]/.test(l))
        .map(l => splitRow(l).map((/** @type {string} */ c) => String(c).trim()))
        .map(cells => ({ cells, blank: cells.every(c => c === ''), header: isHeaderRow(cells) }));
    // …but an empty row is a WEEK only where the weeks around it pin its place. One after the last week (a selection
    // run past the end) moves nothing, and the short-rotation warning still counts it; one only leading up to a row of
    // day names is a spacer. Both go, with the day names.
    /** @type {Array<{cells: string[], blank: boolean}>} */
    const table = [];
    for (let i = 0; i < all.length; i++) {
        if (all[i].header) continue;
        if (all[i].blank) {
            let next = i + 1;
            while (next < all.length && all[next].blank) next++;
            if (next === all.length || all[next].header) continue;
        }
        table.push(all[i]);
    }
    if (!table.length) return { ok: false, error: 'There is nothing to import.' };

    // Numbering is decided over the WHOLE paste before any cell is read: counted row by row, a duplicate-week refusal
    // fired first and pointed at the wrong problem when only some rows were numbered. An empty row carries no number
    // and is not counted.
    const looksNumbered = (/** @type {string[]} */ cells) => cells.length > 7 && /^\d{1,3}$/.test(cells[0]);
    const content = table.filter(r => !r.blank);
    const numbered = content.filter(r => looksNumbered(r.cells)).length;
    if (numbered && numbered !== content.length) {
        return { ok: false, error: `${numbered} of ${content.length} rows are numbered. `
            + 'Either number every row or none of them — otherwise the unnumbered ones have no place in the rotation.' };
    }
    // A numbered row places itself, so an empty one between them says nothing at all. Unnumbered, the
    // ORDER is the rotation, and the empty row keeps its place in it.
    const rows = numbered ? content : table;

    /** @type {Record<string, Record<string, string>>} */
    const patterns = {};
    /** @type {string[]} */
    const warnings = [];
    /** @type {Set<string>} */
    const assumptions = new Set();
    /** Lines that arrived as a row of empty cells — named before the save, so a stray empty row in
     *  the selection is seen while it can still be taken out. @type {number[]} */
    const emptyLines = [];

    for (let i = 0; i < rows.length; i++) {
        // Seven empty cells, whatever its width: with every cell empty, a lost or extra separator
        // cannot have moved a duty, which is all the width check below protects.
        let cells = rows[i].blank ? Array(7).fill('') : rows[i].cells;
        if (rows[i].blank) emptyLines.push(i + 1);
        const at = `Row ${i + 1}`;
        // A leading integer is a week number; a trailing one is an hours total. Both are stripped
        // before the width check, so the seven-day rule below is about DAYS and nothing else.
        let week = null;
        if (looksNumbered(cells)) { week = Number(cells[0]); cells = cells.slice(1); }
        if (cells.length === 8 && /^\d{1,3}(\.\d+)?$/.test(cells[7])) cells = cells.slice(0, 7);

        if (cells.length !== 7) {
            return { ok: false, error: `${at} has ${cells.length} day columns, not 7. `
                + 'Each row needs Sunday to Saturday — check for a missing or extra separator.' };
        }
        const pos = String(week ?? (i + 1));
        if (week !== null && (week < 1 || week > lines)) {
            return { ok: false, error: `${at} is numbered ${week}, which is outside the ${lines}-line rotation.` };
        }
        if (patterns[pos]) return { ok: false, error: `Line ${pos} appears twice.` };

        /** @type {Record<string, string>} */
        const row = {};
        for (let d = 0; d < 7; d++) {
            const res = parseCell(cells[d]);
            if ('error' in res) {
                return { ok: false, error: `${at}, ${DAYS[d].toUpperCase()}: ${res.error}.` };
            }
            row[DAYS[d]] = res.value;
            if (res.assumed) assumptions.add(res.assumed);
        }
        patterns[pos] = row;
    }

    const count = Object.keys(patterns).length;
    if (count > lines) {
        return { ok: false, error: `That is ${count} rows, and the rotation is ${lines} lines.` };
    }
    // SHORT is a warning, not a refusal: a half-drafted proposal is worth having, and the design panels report an
    // unfilled line better. The count is `summariseImport`'s: an empty week keeps its place as a key, so counting keys
    // contradicted the summary.
    if (count < lines) {
        warnings.push(`Only ${summariseImport(patterns).filled} of ${lines} lines are filled — the rest stay empty, and the `
            + 'design checks will flag them.');
    }
    if (emptyLines.length === 1) {
        warnings.push(`Line ${emptyLines[0]} is empty in the paste, so it stays empty — the design checks will flag it.`);
    } else if (emptyLines.length > 1) {
        const list = `${emptyLines.slice(0, -1).join(', ')} and ${emptyLines.at(-1)}`;
        warnings.push(`Lines ${list} are empty in the paste, so they stay empty — the design checks will flag them.`);
    }
    for (const a of assumptions) warnings.push(a);
    const night = nightDutyWarning(patterns);
    if (night) warnings.push(night);
    return { ok: true, patterns, warnings };
}

/**
 * A WARNING for a duty no CEA works — a night start, or a finish past midnight. Typed entry refuses both
 * (`normaliseCustomShift`) and the paint bar never offers one, but an import accepted them silently and the bar painted
 * a night duty as an "early" chip. A warning, not a refusal: the designer should see it before Save rather than lose
 * the import over it.
 * @param {Record<string, Record<string, string>>} patterns
 * @returns {string|null}
 */
function nightDutyWarning(patterns) {
    const found = new Set();
    for (const row of Object.values(patterns)) {
        for (const s of Object.values(row)) {
            if (s && s !== 'RD' && s !== 'SPARE' && !normaliseCustomShift(s)) found.add(s);
        }
    }
    if (!found.size) return null;
    const list = [...found].sort().join(', ');
    return found.size === 1
        ? `One duty starts at night or finishes after midnight (${list}). Customer Experience Ambassadors (CEAs) do not work nights — check it before you save.`
        : `${found.size} duties start at night or finish after midnight (${list}). Customer Experience Ambassadors (CEAs) do not work nights — check them before you save.`;
}

/**
 * Parse a pasted design in EITHER shape — the app's own JSON, or a grid. JSON is tried only when the text looks like an
 * object, so a brace-shaped scribble still gets a grid-shaped error. A JSON payload with no `patterns` is refused
 * rather than falling through to the grid parser, whose "not a time" about a line of JSON sends the reader to the wrong
 * place.
 * @param {string} text
 * @param {{ lines?: number }} [opts]
 * @returns {{ ok: true, name: string, patterns: Record<string, Record<string, string>>, warnings: string[] }
 *          | { ok: false, error: string }}
 */
export function parseDesignImport(text, { lines = ROTATING_LINES } = {}) {
    const text_ = String(text ?? '');
    // Trimmed ONLY to decide "is there anything here" and "is it JSON". The grid parser gets the ORIGINAL: a trim eats
    // the last line's trailing tabs, and the last week is as likely as any to end in two rest days.
    const raw = text_.trim();
    if (!raw) return { ok: false, error: 'Paste a design first.' };

    if (raw.startsWith('{')) {
        let obj;
        try { obj = JSON.parse(raw); } catch { return { ok: false, error: 'That looks like JSON but it is not valid.' }; }
        const src = obj && typeof obj === 'object' && obj.patterns && typeof obj.patterns === 'object'
            ? obj.patterns : null;
        if (!src) return { ok: false, error: 'That JSON has no “patterns” in it.' };

        /** @type {Record<string, Record<string, string>>} */
        const patterns = {};
        /** @type {Set<string>} */
        const assumptions = new Set();
        for (const [key, row] of Object.entries(src)) {
            if (!/^\d{1,3}$/.test(key)) return { ok: false, error: `“${key}” is not a line number.` };
            // Stored under the CANONICAL key — "01" would sit under a key nothing reads, and the preview count a line
            // the grid never shows. Two spellings of one line are the grid path's "appears twice", not a silent
            // last-one-wins.
            const pos = String(Number(key));
            if (+pos < 1 || +pos > lines) return { ok: false, error: `Line ${pos} is outside the ${lines}-line rotation.` };
            if (patterns[pos]) return { ok: false, error: `Line ${pos} appears twice.` };
            if (!row || typeof row !== 'object') return { ok: false, error: `Line ${pos} is not a week.` };
            /** @type {Record<string, string>} */
            const out = {};
            for (const d of DAYS) {
                // A MISSING day is refused, never read as an empty cell: an absent key reached `parseCell(undefined)`
                // and became RD — a duty lost with nothing said (invariant 6).
                if (typeof (/** @type {any} */ (row)[d]) !== 'string') {
                    return { ok: false, error: `Line ${pos}, ${d.toUpperCase()}: the day is missing.` };
                }
                const res = parseCell(/** @type {any} */ (row)[d]);
                if ('error' in res) return { ok: false, error: `Line ${pos}, ${d.toUpperCase()}: ${res.error}.` };
                out[d] = res.value;
                if (res.assumed) assumptions.add(res.assumed);
            }
            patterns[pos] = out;
        }
        const count = Object.keys(patterns).length;
        const warnings = count < lines   // the summary's count, as for a grid: a week of rest days is a key, not a filled line
            ? [`Only ${summariseImport(patterns).filled} of ${lines} lines are filled — the rest stay empty, and the design checks will flag them.`]
            : [];
        for (const a of assumptions) warnings.push(a);
        const night = nightDutyWarning(patterns);
        if (night) warnings.push(night);
        return { ok: true, name: importName(obj.name), patterns, warnings };
    }

    const grid = parseGrid(text_, { lines });
    return grid.ok ? { ok: true, name: '', patterns: grid.patterns, warnings: grid.warnings } : grid;
}

/** A pasted name, trimmed to the picker's limit. Never trusted for length; never used unescaped.
 * @param {any} v */
function importName(v) {
    return typeof v === 'string' ? v.trim().slice(0, MAX_IMPORT_NAME) : '';
}

/**
 * A one-line description of what is about to be saved, for the confirm step. Counts only — no hours, no verdict (see
 * the header: a second opinion here would compete with the workspace's panels).
 * @param {Record<string, Record<string, string>>} patterns
 * @param {number} [lines]
 */
export function summariseImport(patterns, lines = ROTATING_LINES) {
    let worked = 0, spare = 0, rest = 0, filled = 0;
    for (const row of Object.values(patterns || {})) {
        // A line is FILLED when it holds a day of work or cover — the reading of the Design checks' "Lines not yet
        // designed". An empty week keeps its place (invariant 6), so counting keys called every line filled above "Line
        // 5 is empty in the paste".
        let holds = false;
        for (const d of DAYS) {
            const s = row[d];
            if (s === 'SPARE') { spare++; holds = true; }
            else if (isRest(s)) rest++;
            else { worked++; holds = true; }
        }
        if (holds) filled++;
    }
    return { filled, lines, worked, spare, rest };
}
