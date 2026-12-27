// @ts-check
/**
 * test/lib/source-scan.mjs — THE SHARED HALF OF THE "NEVER IN THE SOURCE" TESTS (16 Dec 2026).
 *
 * Many parity tests have one shape: read every served module, strip its comments, and fail on a pattern that must not
 * be there, except where an exemption names the file and says why. Each wrote the loop, the listing and the exemption
 * check again, and the copies drifted: one checked that its exemptions were still used and another did not, so an
 * exemption could outlive the code it excused and quietly excuse the next offender.
 *
 * WHAT STAYS IN EACH TEST, ON PURPOSE: its own comment stripper (they differ, and each difference is argued: whether a
 * `//` inside a string or a URL is code), its patterns, its messages and its reasons. Those are the test's argument;
 * this file only runs it. A test that moves here must keep every assertion and every message it had.
 *
 * A helper here, not a test: the lane runner reads `*.test.mjs`, and this file has none.
 */
import { readFileSync, readdirSync } from 'node:fs';

/** The repository root, as a URL. */
export const ROOT = new URL('../../', import.meta.url);

/** A file at a repository-relative path. @param {string} file @returns {string} */
export const read = (file) => readFileSync(new URL(file, ROOT), 'utf8');

// A PAGE'S BLOCK COMMENTS ARE ONLY INSIDE ITS <style> AND <script> (test audit, 22 Dec 2026). Every page's CSP <meta>
// names `https://*.googleapis.com`, and a bare block-comment pattern takes that slash-star for an opening: with a
// comment's close anywhere further down the page, everything between the two went unread. No app page had one, so
// only the three redirect stubs lost lines; the first inline comment on a page would have hidden most of it from
// every scan that strips comments before it looks (proved in eight files: a refused line, then a comment after it, and
// the test stayed green). ONE reader, here, so the ninth scan cannot be written with the bare pattern by copying.
/** A served page opens with its doctype; a stylesheet or a module does not. */
export const IS_PAGE = /^\s*<!DOCTYPE html>/i;
/** A PAGE with the block comments of its `<style>` and `<script>` bodies passed through `blank` (default: removed).
 *  @param {string} html @param {(c: string) => string} [blank] @returns {string} */
export const pageBlockComments = (html, blank = () => '') => html
    .replace(/(<(style|script)\b[^>]*>)([\s\S]*?)(?=<\/\2>)/gi, (_m, open, _tag, body) => open + body.replace(/\/\*[\s\S]*?\*\//g, blank));
/** Any served source with its block comments passed through `blank`: a page by `pageBlockComments`, anything else whole.
 *  @param {string} src @param {(c: string) => string} [blank] @returns {string} */
export const blockCommentsOut = (src, blank = () => '') => (IS_PAGE.test(src) ? pageBlockComments(src, blank) : src.replace(/\/\*[\s\S]*?\*\//g, blank));

// A SLASH-STAR INSIDE A STRING OPENS NO COMMENT (test audit, 22 Dec 2026). The bare pattern takes the glob in
// `page.route('https://identitytoolkit.googleapis.com/**', …)` for an opening, and everything from it to the next
// comment's close goes unread: about 170 lines across six browser specs were. So the source is read token by token: a
// block comment goes, and a line comment, a string, a template (with one more inside its `${}`) or a regular expression is
// stepped over whole, whatever it holds. Counting the quotes before it on its line, as this once did, took the apostrophe
// of `// don't route 'https://a/**'` for a string's end, and lost the code after it.
// `blockCommentsOut` above was not simply switched over: fourteen served modules have such a line, and each scan would
// need looking at. FOR A SCAN OF THE BROWSER SPECS, THE SCRIPTS OR eslint.config.js, USE THIS ONE: those are the files with globs.
const COMMENT = String.raw`\/\*[\s\S]*?\*\/`, SINGLE = String.raw`'(?:[^'\\\n]|\\[\s\S])*'`, DOUBLE = String.raw`"(?:[^"\\\n]|\\[\s\S])*"`;
const INSIDE = '`(?:[^`\\\\]|\\\\[\\s\\S])*`';   // a template inside another's `${}`
const HOLE = String.raw`\$\{(?:${COMMENT}|${SINGLE}|${DOUBLE}|${INSIDE}|\{[^{}]*\}|[^{}])*?\}`;
const TOKEN = new RegExp([COMMENT, SINGLE, DOUBLE, `\`(?:[^\`\\\\$]|\\\\[\\s\\S]|\\$(?!\\{)|${HOLE})*\``,
    String.raw`(?<!:)\/\/[^\n]*`,   // not a URL's
    String.raw`(?<=(?:^|[(,=:[!&|?{};+*%~^<>-]|\b(?:return|typeof|case|in|of))[ \t]*)\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*`,
].join('|'), 'gm'), HOLES = new RegExp(HOLE, 'g');
/** @param {string} s @returns {string} */
export const blockCommentsOutsideStrings = (s) => s.replace(TOKEN, t => (t.startsWith('/*') ? ''
    : t[0] === '`' ? t.replace(HOLES, hole => '${' + blockCommentsOutsideStrings(hole.slice(2))) : t));

/** What follows the member's prefix in every key `src` builds on `pcPrefix()` (paycalc-migrations.js): called in place, or held
 *  in a variable first, under whatever name it is imported by. Each runs to the end of its template, `${…}` holes included.
 *  @param {string} src @returns {string[]} */
export function payKeyTails(src) {
    const call = `${/\bpcPrefix\s+as\s+([\w$]+)/.exec(src)?.[1] ?? 'pcPrefix'}\\(\\s*\\)`;
    const held = [...src.matchAll(new RegExp(`([\\w$]+)\\s*=\\s*${call}`, 'g'))].map(m => m[1]);
    return [...src.matchAll(new RegExp(`\\$\\{\\s*(?:${[call, ...held].join('|')})\\s*\\}([^\`]*)`, 'g'))].map(m => m[1]);
}

/** What `src` calls `name`, something it imports: the name after `as`, or the export's own.
 *  @param {string} src @param {string} name @returns {string} */
export const localName = (src, name) => new RegExp(`\\b${name}\\s+as\\s+([\\w$]+)`).exec(src)?.[1] ?? name;

/** `src` with every import read by the name its module EXPORTS, whatever this one calls it, so a scan for an exported
 *  function finds each use and a rename inside a module fails nothing. @param {string} src @returns {string} */
export const publicNames = (src) => [...src.matchAll(/([\w$]+)\s+as\s+([\w$]+)(?=[^{}]*\}\s*from\b)/g)]
    .reduce((s, [, name, local]) => s.replace(new RegExp(`(?<![\\w$]|(?<!\\.\\.)\\.)${local.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'), () => name), src)
    .replace(/\b([\w$]+) as \1(?![\w$])/g, '$1');

/**
 * The served browser modules: every root `.js` but the tool configs. Derived from the directory, so a module is
 * covered the day it lands. @returns {string[]}
 */
export const servedModules = () => readdirSync(ROOT)
    .filter(f => f.endsWith('.js') && !/^(eslint\.config|playwright|pw-)/.test(f));

/**
 * @typedef {{ re: RegExp, label: string }} Refusal  a pattern that must not be in the code, and what to call it
 */

/**
 * Scan files for refused patterns. An exemption is keyed `<file>:<label>`, says how many `uses` it excuses and carries its
 * `why`: one more in that file is found like any other, and one that excuses fewer than it says is reported as STALE, so it
 * can neither cover the next offender nor outlive the code it was written for. Each use comes back with the text it
 * matched, so a test words its own message as it always has.
 * @param {{ files: string[], code: (file: string) => string, refusals: Refusal[], allow?: Record<string, { uses: number, why: string }> }} scan
 * @returns {{ found: Array<{ file: string, label: string, matches: string[] }>, stale: string[] }}
 */
export function refusedUses({ files, code, refusals, allow = {} }) {
    /** @type {Array<{ file: string, label: string, matches: string[] }>} */ const found = [];
    /** @type {Record<string, number>} */ const used = {};
    for (const file of files) {
        const src = code(file);
        for (const { re, label } of refusals) {
            const matches = [...src.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))].map(m => m[0]);
            const excused = allow[`${file}:${label}`]?.uses ?? 0;
            used[`${file}:${label}`] = matches.length;
            if (matches.length > excused) found.push({ file, label, matches: matches.slice(excused) });
        }
    }
    return { found, stale: Object.keys(allow).filter(k => (used[k] ?? 0) < allow[k].uses) };
}

/**
 * THE PATTERN STILL HAS TEETH: every shipped form it was written against is caught, and every lookalike is not. A
 * regex edit that stopped matching would otherwise leave its test green while guarding nothing.
 * @param {RegExp} re  @param {{ caught: string[], passed?: string[] }} samples
 * @returns {string[]}  each sample the pattern answers wrongly
 */
export function teethProblems(re, { caught, passed = [] }) {
    const once = new RegExp(re.source, re.flags.replace('g', ''));
    return [...caught.filter(s => !once.test(s)).map(s => `no longer caught: ${s}`),
            ...passed.filter(s => once.test(s)).map(s => `wrongly flagged: ${s}`)];
}
