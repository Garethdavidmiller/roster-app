// @lane hygiene
/**
 * unused-css.test.mjs — every class and id a stylesheet styles is one its pages can actually emit.
 * Run: node scripts/run-tests.mjs test/unused-css.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────────────────────────
 *
 * `page-css-parity.test.mjs` checks one direction — a page uses only classes its own stylesheets
 * define. Nothing checked the other: a rule whose class nothing emits any more. Such a rule costs
 * nothing at runtime and fails nothing, so it stays, and the next editor reads it as live — they keep
 * it in step, measure around it, and `stylesheet-ratchet.test.mjs` counts its lines against the sheet.
 * Every past sweep of these sheets was done by hand (v25.20, the November trims); this holds the result.
 *
 * ── WHAT COUNTS AS A USE ────────────────────────────────────────────────────────────────────────
 *
 * Per stylesheet, the SERVED files that can reach it: every root HTML page that links the sheet, and
 * every module those pages load — their `<script src>` and everything those import, statically or by
 * `import()`. So a rule left in admin.css for a class only Operations emits is dead, as it is in the
 * browser. `e2e/` and `test/` never count — a selector only a test reaches is dead in the app, and the
 * test should follow it out. A name counts as emitted when:
 *
 *   1. it is written whole in an HTML attribute value or a JS STRING (`class="a b"`, `'.a > .b'`,
 *      `classList.toggle(x ? 'a' : 'b')`, `{ cls: 'a' }`) — not in a comment, and not as a bare JS
 *      identifier: a variable called `nw` is not the class `.nw`;
 *   2. or the JS BUILDS it: a template chunk ending at `${` (`` `shift-${kind}` ``), or a quoted
 *      string followed by `+` (`'cell-' + type`), gives a PREFIX; a chunk starting after `}` or a string
 *      after `+` gives a SUFFIX (`${id}Trigger`); a chunk between two holes is an INFIX
 *      (`` `${base}--${tone}` ``). The built name counts when the rest of it is a word the same code
 *      contains somewhere — an identifier, an object key, a string — or a number (`heat-b${n}`).
 *
 * Rule 2 is deliberately generous: it cannot prove `kind` ever holds `night`, only that the page builds
 * `shift-…` names and says `night` somewhere. That is the honest limit of reading source text. An affix
 * must look like part of a class (a `-` or `_` in it), so a sentence's "Paid ${…}" builds nothing.
 * A class and an id share one namespace here: `:not(#lb-sheet)` passes because `lb-sheet` is a class.
 *
 * ── WHEN THIS FAILS ─────────────────────────────────────────────────────────────────────────────
 *
 * Grep the bare name across every served file. If nothing emits it, delete the rule (and lower the
 * sheet's cap in stylesheet-ratchet.test.mjs). If something does, in a way the rules above cannot
 * read — or the rule is kept, unused, by a decision written down beside it — add it to ALLOWED with a
 * one-line reason and the file that sets it or holds the decision. Keep that list short.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const REPO_ROOT_URL = new URL('../', import.meta.url);
const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');
const rootFiles = readdirSync(REPO_ROOT_URL);

/** Every served stylesheet and page at the root. */
const STYLESHEETS = rootFiles.filter(f => f.endsWith('.css')).sort();
const PAGES       = rootFiles.filter(f => f.endsWith('.html')).sort();

/**
 * Selectors no page emits today, kept by a decision written beside them. Each: why, and where.
 * @type {Record<string, { why: string, in: string }>}
 */
const ALLOWED = {
    '.notice-badge--settings': { in: '.claude/skills/new-notice/SKILL.md', why: 'the notice template\'s page palette; the next Settings notice wears it' },
    '.notice-badge--ops':      { in: '.claude/skills/new-notice/SKILL.md', why: 'the notice template\'s page palette; the next Operations notice wears it' },
    '.notice-badge--trains':   { in: '.claude/skills/new-notice/SKILL.md', why: 'the notice template\'s page palette; worn by the timetable notices retired on 20 Dec 2026, and the next Trains notice wears it' },
    '.rc-transition':          { in: 'railcard-guide.css', why: 'a dated rule change\'s callout, kept for the next one announced ahead of its date' },
    '.rr-card--draft':         { in: 'rangers-guide.html', why: 'the source-check states (guide-sources.test.mjs); a card is marked by hand when its source lapses' },
    '.pill-draft':             { in: 'rangers-guide.html', why: 'the unconfirmed pill of the same source-check states, paired with `.pill-conflict`' },
    '.myb-status--unconfirmed': { in: 'rangers-guide.html', why: 'the unconfirmed status badge of the source-check states (guide-index-parity.test.mjs)' },
    '.ch-status--unconfirmed': { in: 'rangers-guide.html', why: 'the unconfirmed status badge of the source-check states (guide-index-parity.test.mjs)' },
    '.myb-status--conflict':   { in: 'rangers-guide.html', why: 'the conflict badge of the same states; `.ch-status--conflict` is worn today' },
};

/** @param {string} s */ const stripCss  = s => s.replace(/\/\*[\s\S]*?\*\//g, ' ');
/** @param {string} s */ const stripHtml = s => s.replace(/<!--[\s\S]*?-->/g, ' ');
/** A word as a class or an id can spell it. */
const WORD = /[A-Za-z_][\w-]*/g;
/**
 * The name fragment a string ENDS with, when it can start a built class (`'cell-'`, `` `heat-b${` ``) — or ''.
 * It must hold a letter and a `-` or `_`: the end of a sentence ("Paid ${…}", "\n${…}") builds no class,
 * and counting it would let every name starting with a letter pass.
 * @param {string} s
 */
const prefixOf = s => { const t = (s.match(/[\w-]+$/) || [''])[0]; return /[A-Za-z]/.test(t) && /[-_]/.test(t) ? t : ''; };
/**
 * The name fragment a string STARTS with, when it can end a built name (`'-day'`, `` `}Trigger` ``) — or ''.
 * A letter and a `-`/`_`, or a capitalised word of four letters or more (an id built by camel case).
 * @param {string} s
 */
const suffixOf = s => { const h = (s.match(/^[\w-]+/) || [''])[0]; return /[A-Za-z]/.test(h) && (/[-_]/.test(h) || /^[A-Z][a-z]{3,}/.test(h)) ? h : ''; };
/** A whole chunk between two holes (`` `${base}--${tone}` ``), when it can join a built name — or ''. A bare
 *  `-` is not one: dates and times are built that way all over the app. @param {string} s */
const infixOf = s => /^[\w-]+$/.test(s) && /[-_]/.test(s) && s !== '-' && s !== '_' ? s : '';
/** @param {Set<string>} set @param {string} v */
const addIf = (set, v) => { if (v) set.add(v); };

/**
 * Every class and id a stylesheet's SELECTORS name — inside media and container queries too, and in
 * `:not()`/`:has()`. At-rule preludes (`@media (…)`) and declaration values are never read.
 * @param {string} css
 * @returns {Set<string>}  `.name` and `#name`
 */
function selectorNames(css) {
    const out = new Set();
    for (const m of stripCss(css).matchAll(/([^{};]*)\{/g)) {
        const sel = m[1].trim();
        if (!sel || sel.startsWith('@')) continue;
        for (const c of sel.matchAll(/([.#])(-?[_a-zA-Z][\w-]*)/g)) out.add(c[1] + c[2]);
    }
    return out;
}

/**
 * Reads one JS source: its string contents (template chunks included), every word of its code, and the
 * prefixes, suffixes and infixes it builds names from. A small scanner, not a regex, so a `//` inside
 * a string, a quote inside a regex literal and a template nested in `${}` are each read for what they are.
 * @param {string} src
 * @param {{ strings: string[], code: string[], prefixes: Set<string>, suffixes: Set<string>, infixes: Set<string> }} acc
 */
function scanJs(src, acc) {
    const n = src.length;
    /** brace depth at which each open `${` began */
    const holes = [];
    let depth = 0, i = 0, last = '', lastWord = '', code = '';
    const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void', 'throw', 'else', 'do', 'yield', 'await']);
    const regexAllowed = () => last === '' || /[(,=:[!&|?{};+\-*%<>~^]/.test(last) || (/[\w$]/.test(last) && REGEX_AFTER_WORD.has(lastWord));
    const nextSig = (/** @type {number} */ j) => { while (j < n && /\s/.test(src[j])) j++; return src[j] ?? ''; };

    /** Reads template text from `i` to the closing backtick or the next `${`. @param {boolean} afterHole */
    const templateChunk = (afterHole) => {
        let s = '';
        while (i < n) {
            const c = src[i];
            if (c === '\\') { s += ' '; i += 2; continue; }
            if (c === '`') { i++; acc.strings.push(s); if (afterHole) addIf(acc.suffixes, suffixOf(s)); last = '`'; return; }
            if (c === '$' && src[i + 1] === '{') {
                i += 2; acc.strings.push(s);
                if (afterHole && /^[\w-]+$/.test(s)) addIf(acc.infixes, infixOf(s));
                else {
                    addIf(acc.prefixes, prefixOf(s));
                    if (afterHole) addIf(acc.suffixes, suffixOf(s));
                }
                holes.push(depth); depth++; last = '{'; return;
            }
            s += c; i++;
        }
    };

    while (i < n) {
        const c = src[i];
        if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
        if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
        if (c === '\'' || c === '"') {
            let s = ''; i++;
            while (i < n && src[i] !== c && src[i] !== '\n') { if (src[i] === '\\') { s += ' '; i += 2; } else s += src[i++]; }
            i++;
            acc.strings.push(s);
            if (nextSig(i) === '+') addIf(acc.prefixes, prefixOf(s));
            if (last === '+') addIf(acc.suffixes, suffixOf(s));
            last = c; code += ' ';
            continue;
        }
        if (c === '`') { i++; templateChunk(false); code += ' '; continue; }
        if (c === '/' && regexAllowed()) {
            i++; let cls = false;
            while (i < n && src[i] !== '\n') {
                if (src[i] === '\\') { i += 2; continue; }
                if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false; else if (src[i] === '/' && !cls) break;
                i++;
            }
            i++; while (/[a-z]/.test(src[i] ?? '')) i++;
            last = '/x'; lastWord = ''; code += ' ';
            continue;
        }
        if (c === '{') depth++;
        if (c === '}') {
            depth--;
            if (holes.length && holes[holes.length - 1] === depth) { holes.pop(); i++; templateChunk(true); code += ' '; continue; }
        }
        code += c;
        if (!/\s/.test(c)) {
            last = c;
            if (/[\w$]/.test(c)) { lastWord = /[\w$]/.test(src[i - 1] ?? '') ? lastWord + c : c; }
        }
        i++;
    }
    acc.code.push(code);
}

/** @typedef {{ strings: string[], code: string[], prefixes: Set<string>, suffixes: Set<string>, infixes: Set<string> }} Scan */

/** One scan per file, shared by every sheet that reaches it. @type {Map<string, Scan>} */
const SCANS = new Map();
/** @param {string} f @returns {Scan} */
function scanOf(f) {
    let s = SCANS.get(f);
    if (!s) {
        s = { strings: [], code: [], prefixes: new Set(), suffixes: new Set(), infixes: new Set() };
        if (f.endsWith('.html')) {
            for (const m of stripHtml(read(f)).matchAll(/=\s*(?:"([^"]*)"|'([^']*)')/g)) s.strings.push(m[1] ?? m[2]);
        } else scanJs(read(f), s);
        SCANS.set(f, s);
    }
    return s;
}

/** The modules a page loads: its `<script src>` and, transitively, every `./x.js` they import. @param {string} page */
function modulesOf(page) {
    const seen = new Set();
    const queue = [...stripHtml(read(page)).matchAll(/<script\b[^>]*\bsrc="\.?\/?([\w.-]+\.js)"/g)].map(m => m[1]);
    while (queue.length) {
        const f = /** @type {string} */ (queue.pop());
        if (seen.has(f) || !rootFiles.includes(f)) continue;
        seen.add(f);
        for (const m of read(f).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)['"]\.\/([\w.-]+\.js)['"]/g)) queue.push(m[1]);
    }
    return [...seen];
}

/** The pages that link each stylesheet. @type {Record<string, string[]>} */
const LINKED_BY = {};
for (const page of PAGES) {
    for (const m of stripHtml(read(page)).matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="\.?\/?([\w.-]+\.css)"/g)) {
        (LINKED_BY[m[1]] ??= []).push(page);
    }
}

/**
 * What a set of served files can put into the DOM.
 * @param {string[]} files
 */
function corpus(files) {
    const scans = files.map(scanOf);
    /** whole words written in a string or an attribute — rule 1 */
    const written = new Set(scans.flatMap(s => s.strings.flatMap(t => t.match(WORD) || [])));
    /** every word anywhere in that code — what a built name's dynamic part may be (rule 2) */
    const anyWord = new Set([...written, ...scans.flatMap(s => s.code.flatMap(t => t.match(WORD) || []))]);
    const all = (/** @type {'prefixes'|'suffixes'|'infixes'} */ k) => [...new Set(scans.flatMap(s => [...s[k]]))];
    return { files, written, anyWord, prefixes: all('prefixes'), suffixes: all('suffixes'), infixes: all('infixes') };
}

/** Each stylesheet's reach: the pages linking it and every module they load. */
const REACH = Object.fromEntries(STYLESHEETS.map(sheet => {
    const pages = LINKED_BY[sheet] ?? [];
    return [sheet, corpus([...new Set([...pages, ...pages.flatMap(modulesOf)])])];
}));

/**
 * Whether a corpus emits this name.
 * @param {ReturnType<typeof corpus>} C
 * @param {string} name  without its `.` or `#`
 * @returns {string|null}  how it is emitted, or null
 */
function emittedAs(C, name) {
    const isPart = (/** @type {string} */ rest) => rest !== '' && (C.anyWord.has(rest) || /^\d+$/.test(rest));
    if (C.written.has(name)) return 'written';
    for (const p of C.prefixes) if (name.startsWith(p) && isPart(name.slice(p.length))) return `built from '${p}'`;
    for (const s of C.suffixes) if (name.endsWith(s) && isPart(name.slice(0, -s.length))) return `built onto '${s}'`;
    for (const x of C.infixes) {
        for (let at = name.indexOf(x); at > 0; at = name.indexOf(x, at + 1)) {
            if (isPart(name.slice(0, at)) && isPart(name.slice(at + x.length))) return `built around '${x}'`;
        }
    }
    return null;
}

/** @type {Record<string, Set<string>>} */
const DEFINED = Object.fromEntries(STYLESHEETS.map(f => [f, selectorNames(read(f))]));

test('every class and id a stylesheet styles is one its own pages emit', () => {
    const problems = [];
    for (const [sheet, names] of Object.entries(DEFINED)) {
        const C = REACH[sheet];
        for (const sel of names) {
            if (sel in ALLOWED || emittedAs(C, sel.slice(1))) continue;
            problems.push(`${sheet}: "${sel}" — no page linking ${sheet}, nor any module it loads, emits it. `
                + 'Delete the rule, or add it to ALLOWED with the reason it stays.');
        }
    }
    assert.deepEqual(problems, [], '\n' + problems.join('\n'));
});

test('every ALLOWED entry is still needed, and names a sheet that styles it', () => {
    for (const [sel, { why, in: file }] of Object.entries(ALLOWED)) {
        assert.ok(why.length > 20 && file, `${sel} needs a one-line reason and the file that holds it`);
        const sheets = STYLESHEETS.filter(s => DEFINED[s].has(sel));
        assert.ok(sheets.length, `${sel} is allowed but no stylesheet styles it any more — remove the entry`);
        for (const s of sheets) {
            assert.equal(emittedAs(REACH[s], sel.slice(1)), null, `${sel} is allowed but ${s}'s pages now emit it — remove the entry`);
        }
    }
    assert.ok(Object.keys(ALLOWED).length <= 10, 'the allowlist is meant to stay short — read the header first');
});

// GUARD THE GUARD. An empty reach would make everything look dead (loud), but an over-generous one —
// every code word counted as written, every module counted for every sheet, or an affix of '' — would
// make everything look alive (silent).
test('the scan reads what it claims to', () => {
    assert.ok(STYLESHEETS.length >= 15 && PAGES.length >= 15, 'the served file lists look short');
    assert.ok(Object.values(DEFINED).reduce((n, s) => n + s.size, 0) > 2000, 'too few selector names — the CSS scan is broken');
    for (const sheet of STYLESHEETS) assert.ok(LINKED_BY[sheet]?.length, `no page links ${sheet} — every rule in it is dead`);
    // The reach follows the import graph, and stops at the page.
    const calendar = REACH['index.css'].files, admin = REACH['admin.css'].files;
    assert.ok(calendar.includes('calendar-app.js') && calendar.includes('overlay.js') && calendar.length > 60,
        'the Calendar\'s module graph looks short — the import scan is broken');
    assert.ok(!admin.includes('calendar-app.js') && !admin.includes('fip-guide.js'), 'admin.css reaches another page\'s modules');
    assert.ok(REACH['shared.css'].files.length > REACH['admin.css'].files.length, 'shared.css should reach every app page');
    const C = REACH['shared.css'];
    // Rule 1, and its limit: a string is a use; a bare identifier is not, nor is a comment.
    assert.equal(emittedAs(C, 'lb-overlay'), 'written');
    assert.ok(C.anyWord.has('registration') && !C.written.has('registration'), 'a code identifier must not count as a written name');
    assert.equal(emittedAs(C, 'a-class-nothing-emits'), null);
    // Rule 2: names the JS only builds, each from a different shape.
    assert.match(String(emittedAs(REACH['admin-saved.css'], 'lpill-shift')), /^built/, 'a `${…}` modifier is not being read');
    // alMemberTrigger: built by select-sheet.js and written nowhere (fieldMemberTrigger is now also WRITTEN, by satin-dress-cards.js).
    assert.match(String(emittedAs(REACH['admin.css'], 'alMemberTrigger')), /^built onto 'Trigger'/, 'a built suffix is not being read');
    assert.ok(!C.prefixes.includes('') && !C.suffixes.includes('') && !C.infixes.includes('-'), 'an affix that matches every name');
    // A selector list, a pseudo-class argument and a media query are read as a browser reads them.
    const probe = selectorNames('@media (min-width: 40.5em) { .a, .b:not(.c) > #d { color: red } } .e{}');
    assert.deepEqual([...probe].sort(), ['#d', '.a', '.b', '.c', '.e']);
});
