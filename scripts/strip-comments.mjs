#!/usr/bin/env node
// @ts-check
/**
 * scripts/strip-comments.mjs — take the comments out of the files Hosting is about to publish.
 *
 * ── WHY ────────────────────────────────────────────────────────────────────────────────────────
 *
 * This app keeps its reasoning beside its code, and the browser downloaded all of it: about two thirds of the app's own
 * bytes on a first visit were comments, some 550KB compressed, and three of the ten seconds the Calendar took to load on
 * a slow 4G signal (measured over HTTP/2, 21 Dec 2026; docs/LATENCY.md → Downloads). Nothing reads them there.
 *
 * ── WHAT IT IS NOT: A BUILD STEP ───────────────────────────────────────────────────────────────
 *
 * The repository is still what runs: the same files, names, modules and lines of code, with no bundling, renaming or
 * minifying, and a checkout still serves as it stands. This only leaves words out on the way to the server, in the
 * deploy's own throwaway checkout, and the app works identically without it (DECISIONS.md → "Comments are stripped as
 * the site is published").
 *
 * ── WHY IT IS SAFE ─────────────────────────────────────────────────────────────────────────────
 *
 *   · A SCRIPT IS PROVED UNCHANGED: each .js file is parsed before and after, and the two syntax trees must be equal.
 *     A comment that contains a line break leaves one behind, since JavaScript can end a statement there.
 *   · ONE BAD FILE STOPS THE DEPLOY. Nothing is written until every file has passed.
 *   · WHAT IS TESTED IS WHAT IS PUBLISHED: every browser job runs this same command first (e2e.yml, deploy-hosting.yml;
 *     strip-comments.test.mjs holds each to it), so a fault here fails a test, not a colleague's phone.
 *
 * Vendored files (DOMPurify, PDF.js) are left as they came, licence and all; a comment starting `!` is kept anywhere.
 *
 *     node scripts/strip-comments.mjs            says what it would save; writes nothing
 *     node scripts/strip-comments.mjs --write    rewrites the files IN PLACE — on CI only, never in your own checkout
 *     node scripts/strip-comments.mjs --line calendar-app.js:120    the published line an Error Log entry names, and those
 *                                                round it, from this checkout: be on the release that logged it
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { brotliCompressSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

/** A served file is one at the repository's root; this one is there and is not served. */
const LEFT_ALONE = new Set(['eslint.config.js']);

/** The app's own scripts, stylesheets and pages, from the list of files git tracks. @param {string[]} tracked */
export const servedSources = (tracked) => tracked.filter(f => /^[^/]+\.(?:js|css|html)$/.test(f) && !LEFT_ALONE.has(f));

/**
 * `text` without the given comments. One alone on its line (or lines) goes with the line; one at the end of a line goes
 * with the space before it; one between two pieces of code leaves whatever still has to part them.
 * @param {string} text  @param {{ start: number, end: number }[]} comments in order
 * @param {(comment: string, before: string, after: string) => string} between what a comment in mid-line leaves behind
 */
function without(text, comments, between) {
    let out = '', at = 0;
    for (const { start, end } of comments) {
        const lineStart = text.lastIndexOf('\n', start - 1) + 1;
        const lead = /[ \t]*$/.exec(text.slice(Math.max(lineStart, at), start))?.[0].length ?? 0;
        const rest = /^[ \t]*(?:\r?\n|$)/.exec(text.slice(end));
        out += text.slice(at, rest ? start - lead : start);
        at = end;
        if (!rest) { out += between(text.slice(start, end), text[start - 1] ?? '', text[end] ?? ''); continue; }
        const alone = out === '' || out.endsWith('\n');
        at = end + (alone ? rest[0].length : rest[0].length - (/(?:\r?\n)?$/.exec(rest[0])?.[0].length ?? 0));
    }
    return out + text.slice(at);
}

/** A syntax tree without the positions, which are all a comment may move. @param {any} node @returns {any} */
function shape(node) {
    if (Array.isArray(node)) return node.map(shape);
    if (!node || typeof node !== 'object' || node instanceof RegExp || typeof node === 'bigint') return node;
    return Object.fromEntries(Object.entries(node).filter(([k]) => k !== 'start' && k !== 'end').map(([k, v]) => [k, shape(v)]));
}

/** A parser of JavaScript: acorn's `parse`, handed in so the CSS and HTML halves load with nothing installed.
 *  @typedef {(code: string, options: any) => unknown} Parse */

/** @param {string} code @param {Parse} parse @param {string} [name] @returns {string} */
export function stripJs(code, parse, name = 'script') {
    /** @type {{ block: boolean, text: string, start: number, end: number }[]} */ const comments = [];
    // The scripts a page loads without type="module" parse as modules too; a module's `import` needs it.
    const read = (/** @type {string} */ src, /** @type {any} */ onComment) => parse(src, { ecmaVersion: 'latest', sourceType: 'module', onComment });
    const before = read(code, (/** @type {boolean} */ block, /** @type {string} */ text, /** @type {number} */ start, /** @type {number} */ end) => { comments.push({ block, text, start, end }); });
    const out = without(code, comments.filter(c => !c.text.startsWith('!')),
        (comment, a, b) => (comment.includes('\n') ? '\n' : /\s/.test(a) || /\s/.test(b) ? '' : ' '));
    if (!isDeepStrictEqual(shape(before), shape(read(out, undefined)))) throw new Error(`${name}: the code is not the same without its comments`);
    return out;
}

/** Where a stylesheet's comments are, never inside a string or an unquoted url(). @param {string} css */
function cssComments(css) {
    /** @type {{ start: number, end: number }[]} */ const found = [];
    for (const m of css.matchAll(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\(\s*[^"')\s][^)]*\)|\/\*[\s\S]*?\*\//g)) {
        if (m[0].startsWith('/*') && !m[0].startsWith('/*!')) found.push({ start: m.index, end: m.index + m[0].length });
    }
    return found;
}

/** @param {string} css @returns {string} */
export const stripCss = (css) => without(css, cssComments(css),
    // `.a/**/.b` is `.a.b` and `1/**/px` is two tokens: a space would change the first and nothing the second, so where
    // no space stands beside it an empty comment stays.
    (_comment, a, b) => (/\s/.test(a) || /\s/.test(b) ? '' : '/**/'));

/** A page's own comments; a script's, a style's or a text box's contents are not HTML. @param {string} html */
export function stripHtml(html) {
    /** @type {{ start: number, end: number }[]} */ const found = [];
    for (const m of html.matchAll(/<(script|style|textarea)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi)) {
        if (m[0].startsWith('<!--')) found.push({ start: m.index, end: m.index + m[0].length });
    }
    return without(html, found, () => '');
}

/** @param {string} name @param {string} text @param {Parse} parse */
export const stripFile = (name, text, parse) => (name.endsWith('.js') ? stripJs(text, parse, name) : name.endsWith('.css') ? stripCss(text) : stripHtml(text));

/** `--line`: the published lines round the one an Error Log entry names. @param {string} asked @param {Parse} parse */
function showLine(asked, parse) {
    const m = /^([^/]+\.js):(\d+)/.exec(asked);
    if (!m) { console.error('strip-comments: --line wants a script and a line, as in --line calendar-app.js:120'); process.exit(1); }
    const at = Number(m[2]);
    const lines = stripJs(readFileSync(m[1], 'utf8'), parse, m[1]).split('\n');
    if (at < 1 || at > lines.length) { console.error(`strip-comments: ${m[1]} is published with ${lines.length} lines, so it has no line ${at}`); process.exit(1); }
    lines.forEach((line, i) => { if (Math.abs(i + 1 - at) <= 3) console.log(`${i + 1 === at ? '>' : ' '} ${i + 1}  ${line}`); });
}

async function main() {
    const write = process.argv.includes('--write');
    if (write && !process.env.CI) {
        console.error('strip-comments: --write rewrites the files where they stand, so it runs on CI only. In your own checkout it would delete the reasoning from every file.');
        process.exit(1);
    }
    const { parse } = await import('acorn');
    const line = process.argv.indexOf('--line');
    if (line > 0) { showLine(process.argv[line + 1] ?? '', parse); return; }
    const names = servedSources(execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0'));
    if (names.length < 100) { console.error(`::error::strip-comments found only ${names.length} files to publish — it is looking in the wrong place.`); process.exit(1); }
    const sent = (/** @type {string} */ t) => brotliCompressSync(t, { params: { 1: 5 } }).length;   // 1 = quality; near what Hosting sends
    let was = 0, now = 0;
    // Every file first, then the writing: one that fails leaves the tree as it was.
    const done = names.map(name => { const text = readFileSync(name, 'utf8'); const out = stripFile(name, text, parse); was += sent(text); now += sent(out); return /** @type {const} */ ([name, out]); });
    if (write) for (const [name, out] of done) writeFileSync(name, out);
    console.log(`${write ? 'Stripped' : 'Would strip'} ${names.length} files: ${Math.round(was / 1024)}KB compressed becomes ${Math.round(now / 1024)}KB.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
