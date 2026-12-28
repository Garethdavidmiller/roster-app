// @ts-check
// @lane hygiene
/**
 * satin-guide.test.mjs — the design guide names only things that exist, and the code cites only sections it has.
 *
 * `design/satin/SATIN_DESIGN_LANGUAGE.md`, and `PAGES.md` beside it (what only one page has), are read by whoever builds the next screen, and believed. By 21 Dec 2026 it sent
 * them to five deleted files and to a table of measuring switches whose every host read a deleted stylesheet, and nothing
 * failed. So each KIND of name it uses is checked against the repository: links, files, colour and size tokens, classes and
 * ids, functions, and the tests it says hold a rule. The other direction too: a comment that cites "Satin §6.12" is a dead
 * end the day that section is renumbered. It cannot check that a rule is TRUE: the tests the guide names are for that.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repoFiles } from '../scripts/repo-files.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const GUIDE = 'design/satin/SATIN_DESIGN_LANGUAGE.md', PAGES = 'design/satin/PAGES.md';
const read = (/** @type {string} */ f) => readFileSync(join(ROOT, f), 'utf8');
const guide = read(GUIDE), pages = read(PAGES);
/** Both files without their code samples: those hold made-up ids and shell flags. */
const prose = `${guide}\n${pages}`.replace(/^ *```[\s\S]*?^ *```/gm, '');

const tracked = repoFiles(ROOT);
const names = new Set(tracked.map(f => basename(f)));
const textOf = (/** @type {RegExp} */ re) => tracked.filter(f => re.test(f)).map(read).join('\n');
const css = textOf(/^[^/]+\.css$/);
const app = css + textOf(/^[^/]+\.(js|html)$/);
const anyCode = app + textOf(/^(e2e|experiments\/livery|scripts)\/.*\.(js|mjs)$/);

/** Every `code span` in the prose, once each. */
const spans = [...new Set([...prose.matchAll(/`([^`\n]+)`/g)].map(m => m[1]))];

/** The section numbers the guide has: "0.4", "6", "6.12" …, and those its table of moved numbers still answers for ("| 6.4 | …"). */
const sections = new Set([...guide.matchAll(/^(?:#{2,3} (\d+(?:\.\d+)?)\.? |\| (6\.\d+) \| )/gm)].map(m => m[1] ?? m[2]));

/** A section's own text. @param {string} n */
function sectionText(n) {
    const start = guide.search(new RegExp(`^#{2,3} ${n.replace('.', '\\.')}\\.? `, 'm'));
    const rest = guide.slice(start + 3);
    const end = rest.search(n.includes('.') ? /^#{2,3} /m : /^## /m);
    return end < 0 ? rest : rest.slice(0, end);
}

/** What is wrong with the § references in a piece of text: a missing section, or a missing numbered rule in it.
 *  @param {string} text @returns {string[]} */
function deadReferences(text) {
    const dead = [];
    for (const m of text.matchAll(/§(\d+(?:\.\d+)?)(?: (?:step|rule|standard)s? (\d+))?/g)) {
        if (!sections.has(m[1])) dead.push(`§${m[1]}`);
        else if (m[2] && !new RegExp(`^${m[2]}\\. `, 'm').test(sectionText(m[1]))) dead.push(m[0]);
    }
    return dead;
}

test('the scan reads the guide: sections, code spans and tests are all found', () => {
    assert.ok(sections.size >= 35, `only ${sections.size} sections found`);
    assert.ok(spans.length > 200, `only ${spans.length} code spans found`);
    assert.deepEqual(deadReferences('§3.4 rule 8, §0.4 step 5, §2 standard 10, §6.12'), []);
    assert.deepEqual(deadReferences('§3.4 rule 99, §6.99 and §99'), ['§3.4 rule 99', '§6.99', '§99']);
    for (const moved of ['6.4', '6.7', '6.11']) assert.ok(sections.has(moved), `§${moved} moved, and nothing says where to`);
});

test('every link goes somewhere, and every file named exists', () => {
    const dead = [...prose.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)].map(m => m[1])
        .filter(l => !/^https?:/.test(l) && !existsSync(join(ROOT, 'design/satin', l)));
    for (const s of spans) {
        // "file.js" or "folder/file.js"; a glob (`shared*.css`) names a family, not a file.
        const m = /^((?:[\w.-]+\/)*[\w.-]+\.(?:js|mjs|css|html|md|py))(?: →|$)/.exec(s);
        if (m && !(m[1].includes('/') ? existsSync(join(ROOT, m[1])) : names.has(m[1]))) dead.push(m[1]);
    }
    assert.deepEqual(dead, [], 'the guide names files that are not there');
});

test('every picture in the folder is in the guide, with words for somebody who cannot see it', () => {
    const shown = [...prose.matchAll(/!\[([^\]]*)\]\(pictures\/([^)]+)\)/g)];
    const kept = tracked.filter(f => f.startsWith('design/satin/pictures/')).map(f => basename(f)).sort();
    assert.ok(kept.length, 'the scan found no pictures');
    assert.deepEqual(shown.map(m => m[2]).sort(), kept);
    assert.deepEqual(shown.filter(m => m[1].length < 40).map(m => m[2]), [], 'a picture with no description');
});

test('every token, class, id and function named is in the code', () => {
    /** @type {string[]} */
    const dead = [];
    for (const s of spans) {
        for (const [, t] of s.matchAll(/(?<![\w-])(--[a-z][\w-]+)/g)) {
            // A token is declared (`--type-*` names the family); `--gold` beside `.note-box` is a class's modifier.
            if (!css.includes(t.endsWith('-') ? t : `${t}:`) && !css.includes(`note-box${t}`) && !css.includes(`content${t}`)) dead.push(t);
        }
        if (/^[.#]|^[\w.]*[a-z] ?> ?\./.test(s)) {
            for (const [, c] of s.replace(/\{.*$/, '').matchAll(/[.#]([a-zA-Z][\w-]+)/g)) if (!app.includes(c)) dead.push(`.${c}`);
        }
        if (/^(?:card|roster)-page$|^page-waits$/.test(s) && !css.includes(`.${s}`)) dead.push(s);   // the classes a page's <body> wears
        const fn = /^(_?[a-z]+[A-Z]\w*)(?:\(.*\))?$/.exec(s);
        if (fn && !new RegExp(`\\b${fn[1]}\\b`).test(anyCode)) dead.push(fn[1]);
    }
    assert.deepEqual(dead, [], 'the guide names things the code does not have');
});

test('every test the guide says holds a rule exists, by the words it quotes', () => {
    /** @type {string[]} */
    const dead = [];
    let checked = 0;
    /** @param {string} files @param {string} quoted */
    const check = (files, quoted) => {
        const src = [...files.matchAll(/(?:e2e|test)\/[\w-]+\.(?:spec\.js|test\.mjs)/g)].map(m => read(m[0])).join('\n').replace(/\\'/g, "'");
        // A title is what follows `test(` or `test.describe(`, wherever a loop puts it on the line.
        const titles = src.split('\n').filter(l => /\btest(?:\.describe)?\(/.test(l) && !/^\s*(?:\/\/|\*)/.test(l)).join('\n');
        for (const [, q] of quoted.matchAll(/"([^"]+)"/g)) { checked++; if (!titles.includes(q)) dead.push(`"${q}" in ${files}`); }
    };
    const flat = prose.replace(/\n(?!\n|\||[-#\d])\s*/g, ' ');
    for (const m of flat.matchAll(/(`(?:e2e|test)\/[\w-]+\.(?:spec\.js|test\.mjs)`) → ("[^"]+"(?: and "[^"]+")*)/g)) check(m[1], m[2]);
    // §10's table: the files in its first cell, the tests worth knowing in its second.
    for (const m of prose.matchAll(/^\| ((?:`(?:e2e|test)\/[^`]+`(?:, )?)+) \| (.*) \|$/gm)) check(m[1], m[2]);
    assert.ok(checked >= 25, `only ${checked} quoted tests were read`);
    assert.deepEqual(dead, [], 'the guide says these tests hold a rule, and no test has that title');
});

test('§7.3 quotes the limits beside a hairline that the white-space tool enforces', () => {
    const [, over, under] = /const OVER = (\d+), UNDER = (\d+);/.exec(read('e2e/satin-space.js')) ?? [];
    assert.ok(over && sectionText('7.3').includes(`${over}px over, ${under} under`), `§7.3 must say "${over}px over, ${under} under": e2e/satin-space.js enforces those`);
});

test('every section cited exists — inside the guide, and from the code that cites it', () => {
    const dead = [[GUIDE, guide], [PAGES, pages]].flatMap(([f, text]) => deadReferences(text).map(d => `${f}: ${d}`));
    let cited = 0;
    for (const f of tracked) {
        if (f === GUIDE || f === PAGES || f.includes('archive/') || !/\.(js|mjs|css|html|md)$/.test(f) || f === 'test/satin-guide.test.mjs') continue;
        for (const line of read(f).split('\n')) {
            // In a stylesheet every § is this guide's; elsewhere, one that follows its name on the line.
            const at = /\.css$/.test(f) ? 0 : line.search(/SATIN_DESIGN_LANGUAGE|\bSatin §/);
            if (at < 0 || !line.includes('§', at)) continue;
            cited++;
            for (const d of deadReferences(line.slice(at))) dead.push(`${f}: ${d}`);
        }
    }
    assert.ok(cited > 40, `only ${cited} citations found`);
    assert.deepEqual(dead, [], 'a cited section is not in the guide');
});

test('the two files point at each other: a page’s own part is where its section says it went', () => {
    const parts = new Set([...pages.matchAll(/^## (.+)$/gm)].map(m => m[1]));
    const sent = [...guide.matchAll(/\[PAGES\.md\]\(PAGES\.md\) → "([^"]+)"/g)].map(m => m[1]);
    assert.ok(sent.length >= 4, `only ${sent.length} sections point at PAGES.md`);
    assert.deepEqual(sent.filter(s => !parts.has(s)), [], 'a section points at a part PAGES.md does not have');
    assert.ok(pages.includes('](SATIN_DESIGN_LANGUAGE.md)'), 'PAGES.md does not say where the rest is');
});
