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

/** The sentences a file can show: a page's text, or a script's quoted strings of two words or more. Comments, scripts,
 *  styles and tags are left out. @param {string} file @param {string} src @returns {string[]} */
export function sentencesOf(file, src) {
    const text = (/** @type {string} */ s) => s.replace(/<[^>]*>/g, ' ').replace(/&mdash;|&ndash;/g, '–').replace(/&[lr]squo;/g, '’')
        .replace(/&(?:[a-z]+|#\d+);|\\[nu'"`][\da-f]*/gi, ' ').replace(/\s+/g, ' ').trim();
    if (file.endsWith('.html')) return src.replace(/<!--[^]*?-->|<(script|style|svg)\b[^]*?<\/\1>/g, ' ')
        .split(/<\/?(?:p|div|li|h[1-6]|t[dhr]|label|button|summary|section|option|a)\b[^>]*>/).map(text).filter(s => s.includes(' '));
    const code = src.replace(/^\s*(?:\/\/|\/?\*).*$/gm, '').replace(/\s\/\/ .*$/gm, '');
    return [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)]
        .map(m => text((m[1] ?? m[2] ?? m[3]).replace(/\$\{[^}]*\}/g, '…'))).filter(s => /[a-z]{2,} [\w“‘(]/i.test(s));
}

/** A sentence's words and figures, plurals folded. @param {string} s */
const wordsOf = (s) => (s.toLowerCase().match(/£?\d[\d:.,/]*\d%?|£?\d+%?|\p{L}[\p{L}’'-]*\p{L}/gu) ?? []).map(w => w.replace(/(?:[’']s|s)$/, ''));

/** The words in `before` that are nowhere in `after`, each with the first sentence that held it.
 *  @param {string[]} before @param {string[]} after @returns {Map<string, string>} */
export function lostWords(before, after) {
    const kept = new Set(after.flatMap(wordsOf));
    /** @type {Map<string, string>} */ const lost = new Map();
    for (const s of before) for (const w of wordsOf(s)) if (!kept.has(w) && !lost.has(w)) lost.set(w, s);
    return lost;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const git = (/** @type {string[]} */ ...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 });
    const base = process.argv[2] ?? git('merge-base', 'origin/main', 'HEAD').trim();
    const files = git('diff', '--name-only', base).split('\n').filter(f => /^(?:functions\/)?[\w-]+\.(?:html|js)$/.test(f) && f !== 'guide-index.js');
    let n = 0;
    for (const f of files) {
        if (!git('ls-tree', base, '--', f)) continue;   // a new file lost nothing
        const old = git('show', `${base}:${f}`);
        const lost = lostWords(sentencesOf(f, old), existsSync(f) ? sentencesOf(f, readFileSync(f, 'utf8')) : []);
        /** @type {Map<string, string[]>} */ const by = new Map();
        for (const [w, s] of lost) by.set(s, [...(by.get(s) ?? []), w]);
        for (const [s, ws] of by) { n += ws.length; console.log(`${f}: ${ws.join(', ')}\n    was: ${s.slice(0, 300)}`); }
    }
    console.log(n ? `\n${n} words gone from their page since ${base.slice(0, 9)}. Put back each railway word and each fact.` : 'No word has gone from any page.');
}
