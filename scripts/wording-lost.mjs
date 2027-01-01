#!/usr/bin/env node
// @ts-check
/**
 * wording-lost.mjs — `npm run wording:lost [ref]`: every word a wording change took off a page altogether, with the
 * sentence it was in. Run it before a plain-English pass merges (.claude/rules/staff-copy.md): each line is a railway word
 * or a fact to put back, or one meant to go. It compares this branch with where it left main, or with the commit named.
 *
 * A FLOOR, NOT A PROOF: a word still used elsewhere on the page is not listed, nor is a sentence that kept its words and
 * lost its meaning. Read the old text beside the new as well.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Text as read on the page. @param {string} s */
const text = (s) => s.replace(/<[^>]*>/g, ' ').replace(/&mdash;|&ndash;/g, '–').replace(/&[lr]squo;/g, '’')
    .replace(/&(?:[a-z]+|#\d+);|\\[nu'"`][\da-f]*/gi, ' ').replace(/\s+/g, ' ').trim();

/**
 * A script's quoted strings, comments left out. A template's `${…}` reads as `…`, and the strings INSIDE it are read too:
 * `${late ? 'after the cut-off' : ''}` is words on the page.
 * @param {string} src @returns {string[]}
 */
function stringsOf(src) {
    /** @type {string[]} */ const out = [];
    /** Code from `i` to its unmatched `}` (a template's `${`), or to the end. @param {number} i @returns {number} where it stopped */
    const code = (i) => {
        for (let depth = 0; i < src.length; i++) {
            const c = src[i];
            if (c === '{') depth++;
            else if (c === '}' && depth-- === 0) return i;
            else if (c === "'" || c === '"') { const from = i + 1; while (++i < src.length && src[i] !== c && src[i] !== '\n') if (src[i] === '\\') i++; out.push(src.slice(from, i)); }
            else if (c === '`') i = template(i + 1);
            else if (c === '/' && src[i + 1] === '/') { while (i + 1 < src.length && src[i + 1] !== '\n') i++; }
            else if (c === '/' && src[i + 1] === '*') i = (src.indexOf('*/', i + 2) + 1 || src.length);
            // A regular expression can hold a quote. One starts where a value can; anywhere else `/` divides.
            else if (c === '/' && /(?:^|[(,=:[!&|?{};>]|\breturn)\s*$/.test(src.slice(Math.max(0, i - 40), i))) i += (/^\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\//.exec(src.slice(i, i + 2000))?.[0].length ?? 1) - 1;
        }
        return i;
    };
    /** @param {number} i just inside the backtick @returns {number} its closing one */
    const template = (i) => {
        let said = '';
        for (; i < src.length && src[i] !== '`'; i++) {
            if (src[i] === '\\') said += src[i++] + (src[i] ?? '');
            else if (src[i] === '$' && src[i + 1] === '{') { i = code(i + 2); said += '…'; }
            else said += src[i];
        }
        out.push(said);
        return i;
    };
    code(0);
    return out;
}

const HIDDEN = /<!--[^]*?-->|<(script|style|svg)\b[^]*?<\/\1>/g;

/** The sentences a file can show: a page's text, or a script's quoted strings of two words or more, and its one-word
 *  labels (`'Gateline'`: a capital, so not an id or a class). @param {string} file @param {string} src @returns {string[]} */
function sentencesOf(file, src) {
    if (file.endsWith('.html')) return src.replace(HIDDEN, ' ')
        .split(/<\/?(?:p|div|li|h[1-6]|t[dhr]|label|button|summary|section|option|a)\b[^>]*>/).map(text).filter(s => /[\p{L}\d]/u.test(s));
    return stringsOf(src).map(text).filter(s => /[a-z]{2,} [\w“‘(…]/i.test(s) || /^[A-Z][a-z’-]{2,}[.,:…?]?$/.test(s));
}

/** What a file says only to a screen reader or in an empty box: `aria-label`, `placeholder`, `alt`. @param {string} file @param {string} src @returns {string[]} */
function labelsOf(file, src) {
    return (file.endsWith('.html') ? [src.replace(HIDDEN, ' ')] : stringsOf(src))
        .flatMap(s => [...s.matchAll(/\b(?:aria-label|placeholder|alt)=\\?"([^"\\]*)/g)].map(m => text(m[1]))).filter(Boolean);
}

/** A sentence's words and figures, plurals folded. @param {string} s */
const wordsOf = (s) => (s.toLowerCase().match(/£?\d[\d:.,/]*\d%?|£?\d+%?|\p{L}[\p{L}’'-]*\p{L}/gu) ?? []).map(w => w.replace(/(?:[’']s|s)$/, ''));

/** The words in `before` that are nowhere in `after`, each with the first sentence that held it.
 *  @param {string[]} before @param {string[]} after @returns {Map<string, string>} */
function lostWords(before, after) {
    const kept = new Set(after.flatMap(wordsOf));
    /** @type {Map<string, string>} */ const lost = new Map();
    for (const s of before) for (const w of wordsOf(s)) if (!kept.has(w) && !lost.has(w)) lost.set(w, s);
    return lost;
}

/** The words a file no longer says. A word that has left the page is lost even where a label keeps it.
 *  @param {string} file @param {string} before @param {string} after its source, before and after */
export function lostFrom(file, before, after) {
    const said = sentencesOf(file, after);
    return new Map([...lostWords(labelsOf(file, before), [...said, ...labelsOf(file, after)]), ...lostWords(sentencesOf(file, before), said)]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const git = (/** @type {string[]} */ ...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
    const base = process.argv[2] ?? git('merge-base', 'origin/main', 'HEAD').trim();
    const files = git('diff', '--name-only', '--no-renames', base)   // a renamed file lists its old name too, whose words are the ones lost
        .split('\n').filter(f => /^(?:functions\/)?[\w-]+\.(?:html|js)$/.test(f) && f !== 'guide-index.js');
    let n = 0;
    for (const f of files) {
        if (!git('ls-tree', base, '--', f)) continue;   // a new file lost nothing
        const old = git('show', `${base}:${f}`);
        const lost = lostFrom(f, old, existsSync(f) ? readFileSync(f, 'utf8') : '');
        /** @type {Map<string, string[]>} */ const by = new Map();
        for (const [w, s] of lost) by.set(s, [...(by.get(s) ?? []), w]);
        for (const [s, ws] of by) { n += ws.length; console.log(`${f}: ${ws.join(', ')}\n    was: ${s.slice(0, 300)}`); }
    }
    console.log(n ? `\n${n} words gone from their page since ${base.slice(0, 9)}. Put back each railway word and each fact.` : 'No word has gone from any page.');
}
