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
// comment's close goes unread: about 170 lines across six browser specs were. An opener with an ODD number of one kind
// of quote before it on its line is inside a string, and stays. Wrong only in the loud direction: a comment kept by
// mistake (an apostrophe earlier on its line) is read as code, never the reverse — which is also why `blockCommentsOut`
// above was not simply switched over: fourteen served modules have such a line, and each scan would need looking at.
// FOR A SCAN OF THE BROWSER SPECS, THE SCRIPTS OR eslint.config.js, USE THIS ONE: those are the files with globs.
/** @param {string} s @returns {string} */
export function blockCommentsOutsideStrings(s) {
    /** @type {string[]} */ const out = [];
    // `line`: what has been KEPT of the current line — so a comment already taken out lends the next one no quote
    // (`/* the reader's */ .a {} /* next */`), and a stylesheet reads exactly as the bare pattern read it.
    let i = 0, line = '';
    const keep = (/** @type {string} */ text) => { out.push(text); const nl = text.lastIndexOf('\n'); line = nl === -1 ? line + text : text.slice(nl + 1); };
    while (i < s.length) {
        const at = s.indexOf('/*', i);
        if (at === -1) { keep(s.slice(i)); break; }
        keep(s.slice(i, at));
        if (['\'', '"', '`'].some(q => (line.split(q).length - 1) % 2 === 1)) { keep('/*'); i = at + 2; continue; }
        const end = s.indexOf('*/', at + 2);
        if (end === -1) { keep(s.slice(at)); break; }
        i = end + 2;
    }
    return out.join('');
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
 * Scan files for refused patterns. An exemption is keyed `<file>:<label>` and carries its reason; one that excuses
 * nothing any more is reported as STALE, so it cannot outlive the code it was written for. Each use comes back with
 * the text it matched, so a test words its own message as it always has.
 * @param {{ files: string[], code: (file: string) => string, refusals: Refusal[], allow?: Record<string, string> }} scan
 * @returns {{ found: Array<{ file: string, label: string, matches: string[] }>, stale: string[] }}
 */
export function refusedUses({ files, code, refusals, allow = {} }) {
    /** @type {Array<{ file: string, label: string, matches: string[] }>} */ const found = [];
    const used = new Set();
    for (const file of files) {
        const src = code(file);
        for (const { re, label } of refusals) {
            const matches = [...src.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))].map(m => m[0]);
            if (!matches.length) continue;
            const key = `${file}:${label}`;
            if (key in allow) used.add(key); else found.push({ file, label, matches });
        }
    }
    return { found, stale: Object.keys(allow).filter(k => !used.has(k)) };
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
