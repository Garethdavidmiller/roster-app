#!/usr/bin/env node
// @ts-check
/**
 * update-ratchets.mjs — `npm run ratchets:update` — lowers the six ratchet tests' figures to what each
 * test's own rule allows, and never raises one unless told which and why (`--raise`).
 *
 * ── WHAT IT WRITES ─────────────────────────────────────────────────────────────────────────────
 *
 * The figures live in the tests, edited IN PLACE: only the number changes (its padding adjusted so the
 * column it sat in, and any comment after it, stay where they were), and every comment is kept.
 *
 *   coordinator-ratchet  CAPS                lowered to `lineCapFor(lines)` when above it; a gone file's
 *   stylesheet-ratchet   CAPS                entry is deleted (the test fails on a missing file).
 *   any-ratchet          ANY_CEILINGS,       lowered to the file's exact count; a figure that reaches 0
 *                        OPT_OUT_CEILINGS    is deleted ("a file not in the table holds none"), as is one
 *                                            naming a file that is no longer served.
 *   doc-size-ratchet     CAPS                lowered to `docCapFor(chars)` once the test would call it
 *                                            generous (past DOC_SLACK — the test lets a document shrink a
 *                                            sentence without touching its cap); a NEW document is given
 *                                            its cap by the rule, as the test asks; a gone one's is deleted.
 *   test-size-ratchet    CAPS                lowered to `suiteCapFor(lines)` when above it.
 *   comment-size-ratchet CAPS                lowered to `commentCapFor(lines)` when above it.
 *
 * How a file is measured, which files each test covers and each rounding rule come from
 * scripts/ratchet-rules.mjs, which the six tests import too — so this and they cannot disagree.
 *
 * ── WHAT IT REFUSES ────────────────────────────────────────────────────────────────────────────
 *
 * A file OVER its figure is printed as an error naming the file, the figure and the measured value, and
 * its entry is left exactly as it was; the run exits non-zero. Raising a figure is a deliberate act with a
 * written reason, one entry at a time (`--raise`, below), never something done on the way past a red
 * test. For the same reason it does not ADD a figure where a test says a new entry is a
 * decision: a module or stylesheet newly over LARGE_THRESHOLD, or a served script with an `{any}` and no
 * figure (a split moves its source's figure across by hand), is an error too. Other entries in the same
 * run are still written.
 *
 * A deleted entry takes its own line and the comment continuation lines aligned under it; a comment
 * ABOVE it is left in place and named in the output, because it may be about the entries around it too.
 *
 * ── RUNNING IT ─────────────────────────────────────────────────────────────────────────────────
 *
 *   npm run ratchets:update               write every change, name each one; exit 1 on any refusal
 *   npm run ratchets:update -- --check    write nothing; exit 1 if anything would change or is refused
 *   ... -- --raise '<entry>' --why '<reason>'
 *                                         raise ONE document's or total's figure to its rule, its reason beside it
 *   ... -- --root <dir>                   run over another tree (test/update-ratchets.test.mjs does)
 *
 * ── WHY A RAISE IS WRITTEN HERE TOO (27 Dec 2026) ───────────────────────────────────────────────
 *
 * By hand, a figure was raised to exactly what the change needed, so the next change met it again: the two
 * suites 41 times, the comments 27 and the documents 32 in 85 releases, each on a line two sessions both edit.
 * So a raise gives the room the rule gives a new figure. The newest reason replaces the last: git keeps those. The
 * modules' and stylesheets' figures are not raised here (once each in the same time): there, look for what to move.
 *
 * Importing this module writes nothing; only running it as a script does.
 */
import { writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import {
    REPO_ROOT_URL, readRepoFile, countLines, LARGE_THRESHOLD, lineCapFor, coordinatorModules, stylesheets,
    servedScripts, countAny, countOptOuts, countChars, docCapFor, docCapTooGenerous, cappedDocuments,
    TEST_SUITES, suiteLines, suiteCapFor, COMMENT_SCOPES, scopeCommentLines, commentCapFor,
} from './ratchet-rules.mjs';

/**
 * @typedef {{ key: string, value: number, literal: string, line: number }} Entry  one `'key': N,` row
 * @typedef {{ type: 'lower', key: string, from: number, to: number, measured: number }
 *         | { type: 'remove', key: string, why: string }
 *         | { type: 'add', key: string, to: number, measured: number }} Change
 * @typedef {{ changes: Change[], errors: string[] }} Plan
 * @typedef {{ test: string, table: string, align: 'left' | 'right', unit: string,
 *             plan: (entries: Entry[], root: URL) => Plan,
 *             rule?: (key: string, root: URL) => number }} Table  `rule`: what a raise writes, where one may be made here
 */

// ── READING A TABLE ──────────────────────────────────────────────────────────────────────────────

/** A figure's row: indent, quoted key, colon, padding, a number (`_` separators allowed), a comma, and
 *  optionally padding and a comment. Anything else inside the table is left untouched. */
const ENTRY = /^(\s+)'([^']+)':(\s+)([0-9][0-9_]*),(\s*)(.*)$/;

/**
 * The lines of `const <table> = {` … `};` in a test's source, and each figure in it.
 * @param {string[]} lines @param {string} table
 * @returns {{ open: number, close: number, entries: Entry[] }}
 */
export function readTable(lines, table) {
    const open = lines.findIndex(l => l.startsWith(`const ${table} = {`));
    if (open === -1) throw new Error(`no \`const ${table} = {\` found`);
    const close = lines.findIndex((l, i) => i > open && /^\};/.test(l));
    if (close === -1) throw new Error(`\`const ${table} = {\` is never closed by a \`};\` line`);
    /** @type {Entry[]} */ const entries = [];
    for (let i = open + 1; i < close; i++) {
        const m = ENTRY.exec(lines[i]);
        if (m) entries.push({ key: m[2], literal: m[4], value: Number(m[4].replace(/_/g, '')), line: i });
    }
    return { open, close, entries };
}

// ── THE RULES ───────────────────────────────────────────────────────────────────────────────

/** Read a file the way the test does, or `null` when it is gone. @param {URL} root @param {string} f */
const readOrNull = (root, f) => (existsSync(new URL(f, root)) ? readRepoFile(f, root) : null);

/**
 * A line ratchet (coordinator, stylesheet): a cap above `lineCapFor(n)` comes down to it, a file over its
 * cap is refused, a gone file's entry goes, and a large file with no entry is a decision for a person.
 * @param {(root: URL) => string[]} candidates @param {string} what
 * @returns {Table['plan']}
 */
const linePlan = (candidates, what) => (entries, root) => {
    /** @type {Plan} */ const plan = { changes: [], errors: [] };
    const capped = new Set(entries.map(e => e.key));
    for (const { key, value: cap } of entries) {
        const src = readOrNull(root, key);
        if (src === null) { plan.changes.push({ type: 'remove', key, why: 'the file is gone' }); continue; }
        const n = countLines(src);
        // THE NEVER-RAISE GUARD: over its figure, the entry is refused and left exactly as it is.
        if (n > cap) { plan.errors.push(`${key} is ${n} lines, over its figure of ${cap}`); continue; }
        const to = Math.min(cap, lineCapFor(n));
        if (to < cap) plan.changes.push({ type: 'lower', key, from: cap, to, measured: n });
    }
    for (const f of candidates(root)) {
        if (capped.has(f)) continue;
        const n = countLines(readRepoFile(f, root));
        if (n > LARGE_THRESHOLD) {
            plan.errors.push(`${f} is ${n} lines, over LARGE_THRESHOLD (${LARGE_THRESHOLD}) with no figure — `
                + `a new large ${what} is a decision: add its entry by hand, with its reason`);
        }
    }
    return plan;
};

/**
 * The `{any}` ratchet: every figure is its file's exact count, a file without one holds none.
 * @param {(src: string) => number} count @param {string} what
 * @returns {Table['plan']}
 */
const exactPlan = (count, what) => (entries, root) => {
    /** @type {Plan} */ const plan = { changes: [], errors: [] };
    const scanned = servedScripts(root);
    const figures = new Map(entries.map(e => [e.key, e.value]));
    for (const f of scanned) {
        const n = count(readRepoFile(f, root));
        const cap = figures.get(f) ?? 0;
        // THE NEVER-RAISE GUARD: over its figure (0 when it has none), the entry is refused and left as it is.
        if (n > cap) {
            plan.errors.push(`${f} holds ${n} ${what}, over its figure of ${cap}${figures.has(f) ? '' : ' (it has none)'}`);
            continue;
        }
        if (n < cap) {
            plan.changes.push(n === 0
                ? { type: 'remove', key: f, why: `its count is 0, and a file not in the table holds none` }
                : { type: 'lower', key: f, from: cap, to: n, measured: n });
        }
    }
    for (const { key } of entries) {
        if (!scanned.includes(key)) plan.changes.push({ type: 'remove', key, why: 'it is no longer a served script' });
    }
    return plan;
};

/**
 * The document ratchet: a cap the test would call generous comes down to `docCapFor(n)`, a new document
 * is given its cap, a gone one's is deleted.
 * @returns {Table['plan']}
 */
const docPlan = () => (entries, root) => {
    /** @type {Plan} */ const plan = { changes: [], errors: [] };
    const docs = cappedDocuments(root);
    const capped = new Set(entries.map(e => e.key));
    for (const { key, value: cap } of entries) {
        if (!docs.includes(key)) { plan.changes.push({ type: 'remove', key, why: 'the document is gone' }); continue; }
        const n = countChars(readRepoFile(key, root));
        // THE NEVER-RAISE GUARD: over its figure, the entry is refused and left exactly as it is.
        if (n > cap) { plan.errors.push(`${key} is ${n} characters, over its figure of ${cap}`); continue; }
        if (docCapTooGenerous(n, cap)) plan.changes.push({ type: 'lower', key, from: cap, to: docCapFor(n), measured: n });
    }
    for (const f of docs) {
        if (capped.has(f)) continue;
        const n = countChars(readRepoFile(f, root));
        plan.changes.push({ type: 'add', key: f, to: docCapFor(n), measured: n });
    }
    return plan;
};

/**
 * A TOTAL's ratchet (a whole test suite's lines, the served code's comments): a cap above its rule comes down to
 * it, a total over its cap is refused, and the table holds exactly the names given — a new one is added at its
 * rule, a gone one removed.
 * @param {{ names: string[], measure: (name: string, root: URL) => number, capFor: (n: number) => number, what: string, unit: string }} a
 * @returns {Table['plan']}
 */
const totalPlan = ({ names, measure, capFor, what, unit }) => (entries, root) => {
    /** @type {Plan} */ const plan = { changes: [], errors: [] };
    const capped = new Set(entries.map(e => e.key));
    for (const { key, value: cap } of entries) {
        if (!names.includes(key)) { plan.changes.push({ type: 'remove', key, why: `it is no longer a ${what}` }); continue; }
        const n = measure(key, root);
        // THE NEVER-RAISE GUARD: over its figure, the entry is refused and left exactly as it is.
        if (n > cap) { plan.errors.push(`${key} holds ${n} ${unit}, over its figure of ${cap}`); continue; }
        const to = Math.min(cap, capFor(n));
        if (to < cap) plan.changes.push({ type: 'lower', key, from: cap, to, measured: n });
    }
    for (const key of names.filter(k => !capped.has(k))) {
        const n = measure(key, root);
        plan.changes.push({ type: 'add', key, to: capFor(n), measured: n });
    }
    return plan;
};

/** The ratchet tests' tables, and the rule each is held to. @type {Table[]} */
export const TABLES = [
    { test: 'test/coordinator-ratchet.test.mjs', table: 'CAPS', align: 'left', unit: 'lines',
        plan: linePlan(coordinatorModules, 'module') },
    { test: 'test/stylesheet-ratchet.test.mjs', table: 'CAPS', align: 'left', unit: 'lines',
        plan: linePlan(stylesheets, 'stylesheet') },
    { test: 'test/any-ratchet.test.mjs', table: 'ANY_CEILINGS', align: 'left', unit: '{any}',
        plan: exactPlan(countAny, '`{any}`') },
    { test: 'test/any-ratchet.test.mjs', table: 'OPT_OUT_CEILINGS', align: 'left', unit: 'opt-outs',
        plan: exactPlan(countOptOuts, 'checker opt-outs') },
    { test: 'test/doc-size-ratchet.test.mjs', table: 'CAPS', align: 'right', unit: 'characters',
        plan: docPlan(), rule: (f, root) => docCapFor(countChars(readRepoFile(f, root))) },
    { test: 'test/test-size-ratchet.test.mjs', table: 'CAPS', align: 'left', unit: 'lines',
        plan: totalPlan({ names: Object.keys(TEST_SUITES), measure: suiteLines, capFor: suiteCapFor, what: 'test suite', unit: 'lines' }),
        rule: (suite, root) => suiteCapFor(suiteLines(suite, root)) },
    { test: 'test/comment-size-ratchet.test.mjs', table: 'CAPS', align: 'left', unit: 'comment lines',
        plan: totalPlan({ names: Object.keys(COMMENT_SCOPES), measure: scopeCommentLines, capFor: commentCapFor, what: 'comment scope', unit: 'comment lines' }),
        rule: (scope, root) => commentCapFor(scopeCommentLines(scope, root)) },
];

// ── WRITING A TABLE ──────────────────────────────────────────────────────────────────────────────

/** A number in the style of the literal it replaces: `_` thousands separators when it had them.
 *  @param {number} n @param {boolean} grouped */
const formatFigure = (n, grouped) => (grouped ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '_') : String(n));

/**
 * The row with a new number, its padding adjusted so the layout holds: in a LEFT-aligned table the
 * number starts where it did and a trailing comment keeps its column; in a RIGHT-aligned one the number
 * ends where it did. Padding never drops below one space.
 * @param {string} line @param {number} to @param {'left' | 'right'} align
 */
export function rewriteFigure(line, to, align) {
    const m = ENTRY.exec(line);
    if (!m) throw new Error(`not a figure's row: ${line}`);
    const [, indent, key, before, literal, after, rest] = m;
    const next = formatFigure(to, literal.includes('_'));
    const delta = literal.length - next.length;
    const pad = (/** @type {string} */ ws, /** @type {number} */ by) => ' '.repeat(Math.max(1, ws.length + by));
    const lead = align === 'right' ? pad(before, delta) : before;
    const trail = rest && align === 'left' ? pad(after, delta) : after;
    return `${indent}'${key}':${lead}${next},${trail}${rest}`;
}

/**
 * A new row, placed before the first key that sorts after it by code unit (so `README.md` before `docs/`, as the real
 * table has it), padded to its neighbour's column.
 * @param {string[]} lines @param {{ open: number, close: number, entries: Entry[] }} t
 * @param {string} key @param {number} to @param {'left' | 'right'} align
 */
function insertFigure(lines, t, key, to, align) {
    const after = t.entries.find(e => e.key > key);
    const at = after ? after.line : (t.entries.length ? t.entries[t.entries.length - 1].line + 1 : t.close);
    const model = t.entries.length ? lines[(after ?? t.entries[t.entries.length - 1]).line] : null;
    const m = model ? ENTRY.exec(model) : null;
    const indent = m ? m[1] : '    ';
    const grouped = m ? m[4].includes('_') : false;
    const figure = formatFigure(to, grouped);
    const head = `${indent}'${key}':`;
    // Right-aligned: end where the model's number ends. Left-aligned: start where it starts.
    const column = m ? (align === 'right' ? m[1].length + m[2].length + 3 + m[3].length + m[4].length - figure.length
        : m[1].length + m[2].length + 3 + m[3].length) : head.length + 1;
    lines.splice(at, 0, `${head}${' '.repeat(Math.max(1, column - head.length))}${figure},`);
}

/**
 * Apply one table's changes to a test's lines. A lowered figure that is not lower is a bug in this
 * script, and it throws rather than write it: the second, independent half of the never-raise rule.
 * @param {string[]} lines @param {Table} table @param {Change[]} changes
 * @returns {string[]} notes for the reader (a comment left above a deleted entry)
 */
export function applyChanges(lines, table, changes) {
    /** @type {string[]} */ const notes = [];
    const t = readTable(lines, table.table);
    const byKey = new Map(t.entries.map(e => [e.key, e]));
    // Bottom-up, so each change's line numbers are still true when it is made.
    const located = changes.filter(c => c.type !== 'add')
        .map(c => ({ c, e: /** @type {Entry} */ (byKey.get(c.key)) }))
        .sort((a, b) => b.e.line - a.e.line);
    for (const { c, e } of located) {
        if (c.type === 'lower') {
            if (!(c.to < e.value)) throw new Error(`refusing to write ${c.key}: ${e.value} → ${c.to} is not a lowering`);
            lines[e.line] = rewriteFigure(lines[e.line], c.to, table.align);
        } else if (c.type === 'remove') {
            const end = endOfEntry(lines, e);
            lines.splice(e.line, end - e.line);
            const above = lines[e.line - 1] ?? '';
            if (/^\s+\/\//.test(above) && e.line - 1 > t.open) {
                notes.push(`${table.test} ${table.table}: the comment above '${c.key}' was kept — delete it by hand if it was about that entry alone`);
            }
        }
    }
    for (const c of changes) {
        if (c.type === 'add') insertFigure(lines, readTable(lines, table.table), c.key, c.to, table.align);
    }
    return notes;
}

/** One line for the reader. @param {Table} table @param {Change} c */
function describe(table, c) {
    const where = `${table.test} ${table.table}`;
    if (c.type === 'lower') return `${where}: ${c.key} ${c.from} → ${c.to} (measured ${c.measured} ${table.unit})`;
    if (c.type === 'add') return `${where}: ${c.key} added at ${c.to} (measured ${c.measured} ${table.unit})`;
    return `${where}: ${c.key} removed — ${c.why}`;
}

/** The row after a figure's own and its reason's continuation lines (deeper than the row, each a `//`).
 *  @param {string[]} lines @param {Entry} e */
function endOfEntry(lines, e) {
    const m = /** @type {RegExpExecArray} */ (ENTRY.exec(lines[e.line]));
    const indentOf = (/** @type {string} */ l) => l.length - l.trimStart().length;
    let end = e.line + 1;
    if (m[6].startsWith('//')) while (/^\s+\/\//.test(lines[end] ?? '') && indentOf(lines[end]) > m[1].length) end++;
    return end;
}

/**
 * RAISE ONE FIGURE to its rule, with the reason beside it in place of the last one's.
 * @param {{ key: string, why: string, root?: URL, now?: Date }} a
 * @returns {{ from: number, to: number, test: string }}
 */
export function raiseFigure({ key, why, root = REPO_ROOT_URL, now = new Date() }) {
    if (!why.trim() || /[\r\n]/.test(why)) throw new Error('a raise needs its reason, on one line: --why \'what the new lines guard\'');
    for (const table of TABLES) {
        const lines = readRepoFile(table.test, root).split('\n');
        const e = readTable(lines, table.table).entries.find(x => x.key === key);
        if (!e) continue;
        if (!table.rule) throw new Error(`${key} is not raised here: ${table.test}'s header says what to do first`);
        const to = table.rule(key, root);
        if (!(to > e.value)) throw new Error(`${key} already has its room: ${e.value}, and its rule gives ${to}`);
        const end = endOfEntry(lines, e);
        const row = rewriteFigure(lines[e.line], to, table.align);
        const date = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        lines.splice(e.line, end - e.line, `${row.slice(0, row.indexOf(',') + 1)}   // ${date}: ${why.trim()}`);
        writeFileSync(new URL(table.test, root), lines.join('\n'));
        return { from: e.value, to, test: table.test };
    }
    throw new Error(`no figure named '${key}' in any ratchet`);
}

// ── THE RUN ──────────────────────────────────────────────────────────────────────────────────────

/**
 * Plan every table, then write each changed test unless `check`. Errors are collected, never thrown past
 * the caller: a refused entry does not stop the other entries being lowered.
 * @param {{ root?: URL, check?: boolean, log?: (s: string) => void, warn?: (s: string) => void }} [opts]
 * @returns {{ exitCode: number, changes: string[], errors: string[], notes: string[] }}
 */
export function updateRatchets({ root = REPO_ROOT_URL, check = false, log = console.log, warn = console.error } = {}) {
    /** @type {string[]} */ const changes = [];
    /** @type {string[]} */ const errors = [];
    /** @type {string[]} */ const notes = [];
    /** @type {Map<string, string[]>} */ const sources = new Map();
    for (const table of TABLES) {
        if (!sources.has(table.test)) sources.set(table.test, readRepoFile(table.test, root).split('\n'));
        const lines = /** @type {string[]} */ (sources.get(table.test));
        const plan = table.plan(readTable(lines, table.table).entries, root);
        for (const e of plan.errors) errors.push(`${table.test} ${table.table}: ${e}`);
        for (const c of plan.changes) changes.push(describe(table, c));
        if (plan.changes.length) notes.push(...applyChanges(lines, table, plan.changes));
    }
    if (!check) {
        for (const [test, lines] of sources) {
            const text = lines.join('\n');
            if (text !== readRepoFile(test, root)) writeFileSync(new URL(test, root), text);
        }
    }
    for (const c of changes) log(`${check ? 'would change' : 'changed'}  ${c}`);
    for (const n of notes) log(`note  ${n}`);
    for (const e of errors) {
        warn(`ERROR  ${e}. Left as it is: a raise is a deliberate act with a reason beside it `
            + '(the test\'s header says how, and what to try first).');
    }
    if (!changes.length && !errors.length) log('ratchets: every figure is already where its rule puts it — nothing to change.');
    const exitCode = errors.length || (check && changes.length) ? 1 : 0;
    return { exitCode, changes, errors, notes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    const args = process.argv.slice(2);
    /** The word after a flag, taken out of the list; `undefined` when the flag is not there. @param {string} flag */
    const take = (flag) => { const at = args.indexOf(flag); return at === -1 ? undefined : args.splice(at, 2)[1] ?? ''; };
    const dir = take('--root'), key = take('--raise'), why = take('--why');
    const check = args.includes('--check');
    if (args.some(a => a !== '--check') || dir === '' || key === '' || (key === undefined) !== (why === undefined) || (check && key)) {
        console.error('usage: node scripts/update-ratchets.mjs [--check] [--root <dir>]\n'
            + '       node scripts/update-ratchets.mjs --raise <entry> --why <reason> [--root <dir>]');
        process.exit(2);
    }
    const root = dir === undefined ? REPO_ROOT_URL : pathToFileURL(resolve(dir) + '/');
    if (key === undefined) process.exitCode = updateRatchets({ root, check }).exitCode;
    else {
        try {
            const { from, to, test } = raiseFigure({ key, why: why ?? '', root });
            console.log(`raised  ${test}: ${key} ${from} → ${to}`);
        } catch (err) { console.error(`ERROR  ${/** @type {Error} */ (err).message}`); process.exitCode = 1; }
    }
}
