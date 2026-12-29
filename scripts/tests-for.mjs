#!/usr/bin/env node
// @ts-check
/**
 * tests-for.mjs — WHICH TESTS DOES THIS CHANGE NEED? `npm run test:for`.
 *
 * GitHub runs everything, in about 19 minutes; the same run is an hour on one machine. So the browser tests to run before a
 * push were chosen by hand, and a third of the pull requests of late December 2026 met a red run first. The last was a
 * change to two of the Calendar's stylesheets, tested at a computer's size, whose fault only a phone test saw. This reads
 * the answer out of the code, so nobody keeps a list: a changed file → the pages that load it → the specs that open them.
 *
 *     npm run test:for                     what this branch changed since main, work not yet committed included
 *     npm run test:for -- index-team.css   for these files instead
 *     npm run -s test:for -- --first       only the commands to run first, one a line, for a script
 *
 * FIRST, AND THEN THE REST. Most releases touch a file every page loads, and "run it all" is no answer. FIRST is what has
 * caught such faults: every SWEEP (a spec that walks five pages or more, looking for one kind of fault) and the dozen specs
 * that name most of what is in the changed lines. `E2E_PAGES` then stops a sweep opening the pages the change cannot reach
 * (e2e/changed-pages.js). Over the last 50 failed runs it held 59 of the 77 specs that failed, in half the time of the whole
 * suite; 11 of the other 18 failed in Safari alone. THE REST is every other spec that opens one of those pages. GitHub still
 * runs every test, so a wrong answer here costs one red run.
 *
 * IT ERRS TOWARDS MORE. A spec counts as opening each page its code, or a helper it calls, names (its test fails for a spec
 * that names none). A served file no page can be seen to load asks for everything. Three changes ask for nothing: a file no
 * test and no page reads; the version number alone, which every release writes into two files every page loads; and comments
 * alone, which are taken out of what is published (strip-comments.mjs).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APP_PAGES, GUIDE_PAGES, NOTICE_PAGES, REDIRECT_PAGES } from './app-pages.mjs';
import { stripFile, stripHtml } from './strip-comments.mjs';
import { filesInLane } from './test-lanes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

/** The lists a spec can loop over, and the pages each holds. */
const LISTS = { APP_PAGES, cardPageFiles: APP_PAGES, GUIDE_PAGES, cardGuides: GUIDE_PAGES, NAV_GUIDES: GUIDE_PAGES, REDIRECT_PAGES };
const PAGES = [...APP_PAGES, ...GUIDE_PAGES, ...NOTICE_PAGES, ...REDIRECT_PAGES].map(p => p.file);

/** The lanes with a setup of their own, and what asks for each. A rule file's `paths:` is the area's own list. */
const EXTRA = [
    { run: 'test:csp', spec: 'e2e/csp.spec.js', when: (/** @type {string} */ f) => f === 'firebase.json' || PAGES.includes(f) },
    { run: 'test:offline', spec: 'e2e/offline.spec.js', rule: '.claude/rules/pwa.md' },
    { run: 'test:signed-in', spec: 'e2e/signed-in.spec.js', rule: '.claude/rules/sessions.md' },
];
/** Changing one of these changes every browser test. */
const EVERYTHING = /^(?:playwright\.config\.mjs|package-lock\.json|e2e\/(?:dev-server|server-identity)\.mjs)$/;

/** A spec that opens this many pages is a sweep. */
const SWEEP = 5;
/** A word more specs than this use says nothing about any of them. */
const COMMON = 10;
/** How many of the specs that name what changed come first: those naming most of it, rarest words counting most. */
const NAMED = 12;

/** `ask`, each answer worked out once. @template T @param {(key: string) => T} ask @returns {(key: string) => T} */
const once = ask => {
    /** @type {Map<string, T>} */ const held = new Map();
    return key => { if (!held.has(key)) held.set(key, ask(key)); return /** @type {T} */ (held.get(key)); };
};
/** @param {string} src */
const code = src => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1');

/**
 * What the files on disk say, read once: `read`, and the questions built on it.
 * @param {string} [root]
 */
export function reader(root = ROOT) {
    const has = once(f => existsSync(root + f)), read = once(f => (has(f) ? readFileSync(root + f, 'utf8') : '')), text = once(f => code(f.endsWith('.html') ? stripHtml(read(f)) : read(f)));

    /** The local files `file` imports or requires. Inside a browser test `./x.js` may be the page's own, at the root. */
    const imports = once(file => [...text(file).matchAll(/\b(?:from|import|require)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)].map(m => {
        const near = posix.join(posix.dirname(file), m[1]);
        return has(near) ? near : has(`${near}.js`) ? `${near}.js` : posix.normalize(m[1].replace(/^\.\.?\//, ''));
    }).filter(has));

    /** Every local file reached from `files`, themselves included. @param {string[]} files */
    const reach = files => {
        const seen = new Set(files);
        for (const f of seen) if (/\.m?js$/.test(f)) for (const dep of imports(f)) seen.add(dep);
        return seen;
    };

    /** @type {Map<string, Set<string>>} */ const loads = new Map();
    for (const page of PAGES) {
        const tags = [...read(page).matchAll(/\b(?:src|href|content)="(?:\.?\/)?([^"?#:]+)(?:[?#][^"]*)?"/g)].map(m => m[1]).filter(has);
        const files = reach([page, ...tags]);
        // …and what those name without importing: a font in a stylesheet, a picture, a worker's file.
        const all = [...files].filter(f => /\.(?:html|css|m?js|json)$/.test(f)).map(text).join('\n');
        for (const m of all.matchAll(/[\w.-]+(?:\/[\w.-]+)*\.(?:woff2|png|svg|jpg|webp|mp4|vtt|m?js)\b/g)) if (has(m[0]) && m[0] !== 'service-worker.js') files.add(m[0]);
        loads.set(page, files);
    }

    /** A module's top-level pieces: each name declared at its margin, and the text that goes with it. */
    const pieces = once(file => {
        /** @type {Map<string, string>} */ const out = new Map();
        for (const part of text(file).split(/\n(?=[^\s})\]/*])/)) {
            const name = /^(?:export )?(?:async )?(?:const|let|function\*?|class)\s+([\w$]+)/.exec(part)?.[1];
            if (name) out.set(name, part);
        }
        return out;
    });

    /** The pages `text` names, and those of every helper it calls, followed as far as they go.
     *  @param {string} file @param {string} body @param {Set<string>} seen @param {Set<string>} pages */
    const named = (file, body, seen, pages) => {
        for (const page of PAGES) if (body.includes(page)) pages.add(page);
        if (/["'`]\/(?=["'`?#])/.test(body)) pages.add('index.html');
        const words = new Set(body.match(/[\w$]+/g));
        for (const [list, of] of Object.entries(LISTS)) if (words.has(list)) for (const p of of) pages.add(p.file);
        /** @type {Array<[string, string, string]>} */ const next = [];
        for (const [name, part] of pieces(file)) if (words.has(name)) next.push([file, name, part]);
        for (const m of text(file).matchAll(/import\s*\{([^}]*)\}\s*from\s*["'](\.\/[^"']+)["']/g)) {
            const from = posix.join(posix.dirname(file), m[2]), theirs = pieces(from);
            for (const [, name, as] of m[1].matchAll(/([\w$]+)(?:\s+as\s+([\w$]+))?/g)) {
                // `test` is every spec's: what the fixture does for each of them opens no page.
                if (name !== 'test' && words.has(as ?? name) && theirs.has(name)) next.push([from, name, /** @type {string} */ (theirs.get(name))]);
            }
        }
        for (const [where, name, part] of next) {
            if (seen.has(`${where} ${name}`)) continue;
            seen.add(`${where} ${name}`);
            named(where, part, seen, pages);
        }
        return pages;
    };

    const extra = new Set([...EXTRA.map(e => e.spec), 'e2e/live.spec.js', 'e2e/visual.spec.js', 'e2e/visual-webkit.spec.js', 'e2e/print-visual.spec.js', 'e2e/notice-photos.spec.js']);
    const specs = readdirSync(`${root}e2e`).filter(f => f.endsWith('.spec.js')).map(f => `e2e/${f}`).filter(f => !extra.has(f)).sort();
    return {
        has, read, text, reach, specs,
        /** Every local file one file reaches, itself included. */
        reaches: once(file => reach([file])),
        /** The names a spec's code holds. */
        uses: once(file => names(text(file))),
        /** The pages that load `file`. @param {string} file */
        pagesLoading: file => PAGES.filter(p => loads.get(p)?.has(file)),
        /** The pages a browser spec opens, as far as its code can say. @param {string} spec */
        pagesOpened: once(spec => named(spec, text(spec), new Set(), new Set())),
        /** Everything the tests of a lane read. */
        laneReads: once(lane => reach(filesInLane(root, lane))),
    };
}

/** The names in some code a spec could also use: a class, an id, a key. Never a plain word. @param {string} text */
const names = text => new Set((text.match(/[A-Za-z][\w-]{3,}/g) ?? []).filter(w => /[-_]|[a-z][A-Z]/.test(w)));

/** Does a rule file's `paths:` list name `file`? @param {string} rule its text @param {string} file */
export function areaHolds(rule, file) {
    const globs = [.../^---\n([\s\S]*?)\n---/.exec(rule)?.[1].matchAll(/^\s+- "([^"]+)"$/gm) ?? []].map(m => m[1]);
    return globs.some(g => new RegExp(`^${g.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}$`).test(file));
}

/**
 * The tests a change needs.
 * @param {Map<string, string>} changed each path from the root, and its changed lines with those around them
 * @param {ReturnType<typeof reader>} [app]
 * @returns {{ own: string[], first: string[], rest: string[], pages: string[], lanes: Map<string, string> }} `own`: specs the
 *   change itself edits; `pages`: those it can reach; `lanes`: each further npm script, and the file asking
 */
export function testsFor(changed, app = reader()) {
    /** @type {Set<string>} */ const pages = new Set(), words = new Set(), held = new Set();
    /** @type {Map<string, string>} */ const lanes = new Map();
    let all = false;
    for (const [f, lines] of changed) {
        const on = app.pagesLoading(f), base = posix.basename(f);
        const served = !f.includes('/') && /\.(?:css|js|html)$/.test(f) && f !== 'service-worker.js' && !/\.config\.js$/.test(f);
        for (const p of on) pages.add(p);
        if (on.length) for (const w of names(code(lines))) words.add(w);
        for (const s of app.specs) if (!on.length && (app.reaches(s).has(f) || app.text(s).includes(base))) held.add(s);
        if (EVERYTHING.test(f) || (f.startsWith('test-fixtures/') && [...app.reaches('e2e/fixtures.js')].some(x => app.text(x).includes(base))) || (served && app.has(f) && !on.length)) all = true;
        for (const e of EXTRA) if (f === e.spec || (e.when ? e.when(f) : areaHolds(app.read(e.rule), f))) if (!lanes.has(e.run)) lanes.set(e.run, f);
        for (const lane of ['functions', 'rules']) {
            if (app.laneReads(lane).has(f) || (lane === 'functions' && f.startsWith('functions/')) || (lane === 'rules' && /\.rules$/.test(f))) if (!lanes.has(`test:${lane}`)) lanes.set(`test:${lane}`, f);
        }
    }
    const common = new Map();
    for (const s of app.specs) for (const w of app.uses(s)) common.set(w, (common.get(w) ?? 0) + 1);
    const shared = (/** @type {string} */ s) => [...app.uses(s)].reduce((sum, w) => sum + (words.has(w) && common.get(w) <= COMMON ? 1 / common.get(w) : 0), 0);
    const own = app.specs.filter(s => changed.has(s)), opens = app.pagesOpened;
    const near = app.specs.filter(s => !changed.has(s) && (all || [...opens(s)].some(p => pages.has(p))));
    const sweeps = near.filter(s => opens(s).size >= SWEEP), named = near.filter(s => !sweeps.includes(s) && shared(s) > 0).sort((a, b) => shared(b) - shared(a)).slice(0, NAMED);
    const first = app.specs.filter(s => sweeps.includes(s) || named.includes(s));
    const rest = app.specs.filter(s => !changed.has(s) && !first.includes(s) && (near.includes(s) || held.has(s)));
    return { own, first, rest, lanes, pages: PAGES.filter(p => all || pages.has(p)) };
}

/** Is the version number all that a diff changes? @param {string} diff */
export function versionOnly(diff) {
    const lines = diff.split('\n').filter(l => /^[+-](?![+-]{2} )/.test(l));
    return lines.length > 0 && lines.every(l => /const APP_VERSION = '/.test(l));
}

/** Are its comments all that differs between two copies of a served file? @param {string} file @param {string} was @param {string} now
 *  @param {import('./strip-comments.mjs').Parse} parse acorn's: handed in, so this loads with nothing installed */
export function commentsOnly(file, was, now, parse) {
    const said = (/** @type {string} */ src) => stripFile(file, src, parse).replace(/^\s*\n/gm, '');
    return was !== now && said(was) === said(now);
}

/** What the branch changed since main, or `given`: each file, with its changed lines (a file with none is given whole).
 *  @param {string[]} given @param {import('./strip-comments.mjs').Parse} parse
 *  @returns {{ changed: Map<string, string>, version: string[], comments: string[] }} */
function changes(given, parse) {
    const git = (/** @type {string[]} */ ...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    let base = 'HEAD';
    try { base = git('merge-base', 'origin/main', 'HEAD').trim(); } catch { console.error('No origin/main here: only work not yet committed is counted.'); }
    const files = given.length ? given : [...new Set([...git('diff', '--name-only', '-z', base).split('\0'), ...git('ls-files', '-z', '--others', '--exclude-standard').split('\0')])].filter(Boolean).sort();
    /** @type {Map<string, string>} */ const changed = new Map(), version = [], comments = [];
    const before = new Set(git('ls-tree', '--name-only', '-z', base).split('\0'));   // the root alone, where what is served lives
    for (const f of files) {
        const diff = git('diff', base, '--', f);
        if (!given.length && /^(?:app-version|service-worker)\.js$/.test(f) && versionOnly(diff)) version.push(f);
        else if (!given.length && before.has(f) && existsSync(ROOT + f) && /\.(?:css|js|html)$/.test(f) && commentsOnly(f, git('show', `${base}:${f}`), readFileSync(ROOT + f, 'utf8'), parse)) comments.push(f);
        else changed.set(f, diff ? diff.slice(diff.indexOf('\n@@')).replace(/^@@.*$/gm, '').replace(/^[-+ ]/gm, '') : existsSync(ROOT + f) ? readFileSync(ROOT + f, 'utf8') : '');
    }
    return { changed, version, comments };
}

/** @param {string[]} argv */
async function main(argv) {
    const given = argv.filter(a => !a.startsWith('--')), missing = given.filter(f => !existsSync(ROOT + f));
    if (missing.length) { console.error(`Not in this repository: ${missing.join(', ')}. Give each file's path from its root.`); process.exit(2); }
    const { changed, version, comments } = changes(given, (await import('acorn')).parse);
    const { own, first, rest, lanes, pages } = testsFor(changed), command = (/** @type {string[]} */ specs, near = pages) => `${near.length && near.length < PAGES.length ? `E2E_PAGES=${near.join(',')} ` : ''}npx playwright test ${specs.join(' ')}`;
    // With nothing first, the rest is what there is to run: a script told nothing would run nothing, and call it a pass.
    if (argv.includes('--first')) { const next = first.length ? first : rest; if (own.length) console.log(command(own, [])); if (next.length) console.log(command(next)); return; }
    console.log(`${changed.size} file${changed.size === 1 ? '' : 's'} changed${version.length ? `, and the version number in ${version.join(' and ')}` : ''}${comments.length ? `, and comments alone in ${comments.join(', ')}` : ''}.\n`);
    console.log('Always:   npm run check');
    for (const [run, why] of lanes) console.log(`Also:     npm run ${run}   (${why})`);
    if (own.length) console.log(`Changed:  ${command(own, [])}`);
    if (first.length) console.log(`First:    ${command(first)}`);
    if (rest.length) console.log(`${first.length ? 'The rest:' : 'Browser: '} ${command(rest)}`);
    if (!own.length && !first.length && !rest.length) { console.log('No browser test: no page loads what changed, and none reads it.'); return; }
    console.log(`\nEach command runs at a computer's size AND a phone's: keep both.${pages.length ? ` The change reaches ${pages.length < PAGES.length ? pages.join(', ') : 'every page'}.` : ''}\nSafari's engine is on GitHub alone, which runs every test.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
