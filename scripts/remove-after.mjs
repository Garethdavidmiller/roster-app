// @ts-check
/**
 * remove-after.mjs — code that is meant to be TEMPORARY says so, with a date, and CI holds it to that date.
 *
 * ── WHY ────────────────────────────────────────────────────────────────────────────────────────
 * The app keeps gaining code with an end: a seasonal notice, a festive background, a clean-up that runs until
 * the last of some data has gone. Each was remembered by a sentence somewhere ("delete after 31 December"), and a
 * sentence reminds nobody. So temporary code carries one line where it will be deleted:
 *
 *     // @removeAfter 2027-01-04 festive.js, its CSS rule and festive.test.mjs — Christmas 2026 only
 *
 * and `test/remove-after.test.mjs` fails `npm test` from the day AFTER that date (London's calendar), naming the
 * file, the line and the reason. The answer is to delete what the line describes, or, when it is still needed,
 * to move the date and say why in the same line. Never delete only the tag.
 *
 * ── THE RULES ──────────────────────────────────────────────────────────────────────────────────
 * · The date is ISO (YYYY-MM-DD) and a real day; the reason after it says WHAT goes, in a few words. A tag
 *   without either is refused, so a typo cannot hide a tag from the check.
 * · Any tracked code file may carry one, opening a comment in its own style (`//`, `/*`, ` *`, `<!--`, `#`).
 *   Markdown is not scanned: the documents describe the tag, and the code it guards is where it goes.
 * · It is a fact about that place in that file — no list elsewhere names it (the same rule as `// @lane`,
 *   scripts/test-lanes.mjs).
 * · `npm run expiries` lists every tag, soonest first, so what is coming due can be seen before it fails.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The tag, as it is written: at the start of a comment (`//`, `/*`, ` *`, `<!--`, `#`). Anything after it is read, so a
 *  malformed date is SEEN and refused; a sentence that merely mentions the tag is not a comment opening with it. */
const TAG = /^\s*(?:\/\/|\/\*+|\*|<!--|#)\s*@removeAfter\b(.*)$/;
/** A well-formed tag: an ISO date, then at least a few words of reason. */
const WELL_FORMED = /^\s+(\d{4}-\d{2}-\d{2})\s+(\S.{4,})$/;
/** Files never scanned: vendored code, binaries, Markdown (it DESCRIBES the tag; code carries it), and this scanner. */
const SKIP = /^(node_modules|pdfjs|fonts|emoji|experiments)\/|\.(md|png|jpe?g|gif|webp|ico|woff2?|pdf|docx|xlsx|zip)$/i;
const SELF = new Set(['scripts/remove-after.mjs', 'test/remove-after.test.mjs']);

/**
 * @typedef {{ file: string, line: number, date: string | null, reason: string, problem: string | null }} Tag
 */

/** Every tag in one file's text. PURE. @param {string} file @param {string} src @returns {Tag[]} */
export function tagsIn(file, src) {
    /** @type {Tag[]} */
    const out = [];
    src.split('\n').forEach((text, i) => {
        const m = TAG.exec(text);
        if (!m) return;
        // A tag's own comment closer is not part of its reason.
        const rest = m[1].replace(/\s*(\*\/|-->)\s*$/, '');
        const w = WELL_FORMED.exec(rest);
        const date = w ? w[1] : null;
        const problem = !w ? 'is not "@removeAfter YYYY-MM-DD what goes"'
            : !isRealDay(w[1]) ? `${w[1]} is not a real day`
            : null;
        out.push({ file, line: i + 1, date, reason: w ? w[2].trim() : rest.trim(), problem });
    });
    return out;
}

/** @param {string} iso */
function isRealDay(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Today in London, as YYYY-MM-DD — the app's calendar, not the machine's. @param {Date} [now] */
export function londonToday(now = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** The tags whose day has passed: due on the day AFTER the date. PURE. @param {Tag[]} tags @param {string} today */
export function overdue(tags, today) {
    return tags.filter(t => t.date !== null && t.problem === null && today > t.date);
}

/** Every tag in every tracked text file, sorted by date. @param {string} root @returns {Tag[]} */
export function findTags(root) {
    const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 })
        .split('\n').filter(f => f && !SKIP.test(f) && !SELF.has(f));
    /** @type {Tag[]} */
    const tags = [];
    for (const f of files) {
        let src;
        try { src = readFileSync(join(root, f), 'utf8'); } catch { continue; }   // a tracked file deleted in the working tree
        if (src.includes('@removeAfter')) tags.push(...tagsIn(f, src));
    }
    return tags.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.file.localeCompare(b.file));
}

// `npm run expiries`: what is coming due, soonest first.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const root = fileURLToPath(new URL('..', import.meta.url));
    const today = londonToday();
    const tags = findTags(root);
    if (!tags.length) console.log('No @removeAfter tags.');
    for (const t of tags) {
        const state = t.problem ? `✗ ${t.problem}` : today > /** @type {string} */ (t.date) ? '✗ OVERDUE' : '';
        console.log(`${t.date ?? '??????????'}  ${t.file}:${t.line}  ${t.reason}${state ? `  ${state}` : ''}`);
    }
}
