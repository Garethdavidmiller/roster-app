// @lane hygiene
/**
 * doc-parity.test.mjs — the documentation is checked, not merely reviewed.
 * Run: node scripts/run-tests.mjs test/doc-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * ── WHY A REVIEW IS NOT ENOUGH ──────────────────────────────────────────────────────────────────
 *
 * The version stamps force a look at each stamped document every 0.10; they verify nothing, and looking has not been
 * enough: a drawer entry was described wrongly for ten versions, "22 lines" stood in six comments after the rotation
 * moved to 24, and a panel promised a 30-day countdown ten versions after it was switched off. They are one bug: **prose
 * restating a fact that lives somewhere else.** "The docs describe the code correctly" cannot be tested; these are the
 * mechanical properties that have actually failed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { NAV_GUIDES } from '../nav-destinations.js';
import { repoFiles as filesOf } from '../scripts/repo-files.mjs';
import { EXPORT_LINE, EXPORTS_START, EXPORTS_END } from '../scripts/module-exports.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');

/** The repository's files, whatever folder the test was started from (scripts/repo-files.mjs). @param {{ untracked?: boolean }} [o] */
const repoFiles = o => filesOf(fileURLToPath(REPO_ROOT_URL), o);
const CLAUDE = read('./CLAUDE.md');
const FILE_INDEX = read('./docs/FILE_INDEX.md');
// THE ROUTING CORPUS. The one-line-per-file catalogue moved to `docs/FILE_INDEX.md` on 11 Sep 2026
// (it was 64% of a document loaded into every session). Every contract below that asks "is this file
// ROUTED anywhere?" must read BOTH, or the split would silently un-route ~430 files — which is the
// one way this move could have gone wrong and left every suite green.
const ROUTING = CLAUDE + '\n' + FILE_INDEX;

/** Strip fenced code, so a figure inside an example is not read as a claim. Inline code stays. */
const prose = (/** @type {string} */ s) => s.replace(/```[\s\S]*?```/g, ' ');

/**
 * Whether `text` names the file `name` WHOLE — not as the tail of a longer name. These checks were
 * `text.includes(name)`, which any longer name satisfies: `ls.js` was "listed" by `override-utils.js`. The boundary is
 * githooks/pre-commit's.
 * @param {string} text @param {string} name
 */
const listed = (text, name) =>
    new RegExp(`(^|[^A-Za-z0-9_.-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_-])`, 'm').test(text);

test('a file counts as listed only by its WHOLE name — guard the guard', () => {
    assert.equal(listed('- `date-picker.js` — the date picker', 'picker.js'), false, 'a longer name satisfied a shorter one');
    assert.equal(listed('test:unit runs page-session.test.mjs', 'session.test.mjs'), false);
    assert.equal(listed('docs/SECURITY_RELEASE_PLAN.md', 'PLAN.md'), false);
    for (const [text, name] of [['### `ls.js`', 'ls.js'], ['├── ls.js ← wrappers', 'ls.js'], ["import from './ls.js'", 'ls.js'],
        ['a.test.mjs session.test.mjs b.test.mjs', 'session.test.mjs'], ['[DATA_MODEL.md](DATA_MODEL.md)', 'DATA_MODEL.md']]) {
        assert.equal(listed(text, name), true, `a genuine listing was missed: ${text}`);
    }
});

// ── CONTRACT 1: every module and test file is LISTED in both routing docs ──────────────────────
//
// The pre-commit hook enforces this for modules on a STAGED commit; it does not look at tests. Checked over the whole file
// rather than the tree, because several test files share one line.

/** Files that are deliberately not routed: tooling that no session needs to find. */
const NOT_ROUTED = new Set([
    'eslint.config.js',      // flat ESLint config; named in the tree under scripts/tooling prose
    'purify.es.mjs',         // vendored third party
]);

// The files git tracks (`repoFiles`): a scratch config left in somebody's checkout is not the repository's to route.
const rootFiles = repoFiles()
    .filter(f => !f.includes('/') && (f.endsWith('.js') || f.endsWith('.mjs')) && !NOT_ROUTED.has(f));
// `playwright.*.mjs` are test-runner CONFIG, routed from the tree. The export list is a list of MODULES
// and correctly does not carry them — requiring it would be asking it to describe the harness.
const modules = rootFiles.filter(f => !f.includes('.test.') && !f.startsWith('playwright.'));
// The unit suites live in test/ since 24 Nov 2026; nothing named *.test.* is left at the root.
const tests = readdirSync(new URL('./test/', REPO_ROOT_URL)).filter(f => f.endsWith('.test.mjs'));

// MODULES have a row AND an export line (contracts 1c, 1d and 1e); TESTS are routed only. That asymmetry
// is the real convention, not a concession: a module's row hangs a test off the module it covers
// ("Tested by x.test.mjs"), which the cross-cutting parity suites have no module to hang from. Requiring
// them on the export list would force a fictional owner for each, which is worse than not listing them.

// ── KNOWN_LIMITATIONS.md STATES WHAT IS STILL TRUE ─────────────────────────────────────────────
//
// A reader must be able to take every heading as "this is still the case". Once about a fifth of the file was closed
// items, and a file like that stops being believed. So a closed one is deleted, as ARCHITECTURE.md does with `EXC-*`.
//
// A heading may legitimately read as closed (the cache window is "mitigated, not fully closed (accepted)"), so there are
// exemptions, each BY NAME and with its reason; one whose reason stops being true comes OUT.
const CLOSED_WORDS = /\b(CLOSED|FIXED|SUPERSEDED|RESOLVED|no longer a limitation|RESTORED)\b/i;
const CLOSED_HEADING_EXEMPT = [
    // "mitigated, not fully closed (accepted)" — the word is there to say it is NOT closed.
    'Mixed-version cache window',
];
test('KNOWN_LIMITATIONS.md headings state what is still true', () => {
    const doc = read('./docs/KNOWN_LIMITATIONS.md');
    const offenders = doc.split('\n')
        .filter(l => /^#{2,3} /.test(l))
        .filter(l => CLOSED_WORDS.test(l) || l.includes('~~'))
        .filter(l => !CLOSED_HEADING_EXEMPT.some(e => l.includes(e)));
    assert.deepEqual(offenders, [],
        'these headings read as closed, so a reader cannot take the file at its word. Move the\n' +
        'section out (git holds it), keep any durable lesson in the contract\n' +
        'or module header that owns it, and add a NAMED exemption here only if the heading is\n' +
        'genuinely still live:\n  ' + offenders.join('\n  '));
});

// Every root MODULE has a row of its own in FILE_INDEX.md: generated-copies.test.mjs since 18 Dec 2026 — the index is
// one of the copies `npm run generate:copies` writes, and it writes a row for any module without one, so a module
// with no row is a stale copy. (This test asked only for a MENTION, which is weaker.)

test('every runner config is listed in a routing doc: CLAUDE.md or docs/FILE_INDEX.md', () => {
    const missing = rootFiles.filter(f => f.startsWith('playwright.') && !listed(ROUTING, f));
    assert.deepEqual(missing, [], 'unlisted runner configs: ' + missing.join(', '));
});

test('and no dev-only root file is DEPLOYED — the hosting ignore list is hand-maintained too', () => {
    // `firebase.json`'s `ignore` is a denylist, so anything new at the root ships to the live site by
    // DEFAULT. Nothing announces that: the file is simply there, publicly fetchable, and the app
    // works exactly as before. `playwright.webkit.mjs` shipped that way at v21.28 while its four
    // siblings were correctly excluded — found by reading the list, which is not a control.
    //
    // Scoped to the two classes that are unambiguously dev-only. Test FILES were already covered by
    // the `**/*.test.mjs` glob; runner configs are named one by one, which is exactly where a new
    // one gets missed.
    const hosting = JSON.parse(readFileSync(new URL('./firebase.json', REPO_ROOT_URL), 'utf8'));
    const ignore  = new Set(hosting.hosting.ignore);
    const served  = rootFiles
        .filter(f => f.startsWith('playwright.') || f.includes('.test.'))
        .filter(f => !ignore.has(f) && !(f.includes('.test.') && ignore.has('**/*.test.mjs')));
    assert.deepEqual(served, [],
        'these dev-only files are missing from firebase.json → hosting.ignore, so they are served '
        + 'from the live site:\n  ' + served.join('\n  '));
});

test('every test file is listed in a routing doc: CLAUDE.md or docs/FILE_INDEX.md', () => {
    const missing = tests.filter(f => !listed(ROUTING, f));
    assert.deepEqual(missing, [],
        'these test files exist but neither CLAUDE.md nor docs/FILE_INDEX.md lists them:\n  ' + missing.join('\n  '));
});

// The same rule for the BROWSER suite. (Whether a spec is RUN is not a question here: Playwright finds specs by folder.)
test('every e2e spec is routed: CLAUDE.md or docs/FILE_INDEX.md', () => {
    let specs = [];
    try {
        specs = readdirSync(new URL('./e2e/', REPO_ROOT_URL))
            .filter(f => f.endsWith('.spec.js')).sort();
    } catch { /* no e2e directory in this checkout */ }
    assert.ok(specs.length > 0, 'no e2e specs found — the guard would pass vacuously');
    const missing = specs.filter(f => !listed(ROUTING, f));
    assert.deepEqual(missing, [],
        'these e2e specs exist but neither CLAUDE.md nor docs/FILE_INDEX.md lists them:\n  ' + missing.join('\n  '));
});

// A test file that is LISTED and never RUN is worse than one that is neither, because the listing is what a reader checks:
// one shipped as the gate on a money rule and sat green for two releases by not being in the runner. Each file names its
// own lane (`// @lane <lane>`, scripts/test-lanes.mjs), so it is RUN when it names a lane that exists and that lane's npm
// script asks for it. There are no exemptions.
test('every test file is actually RUN by one of the npm scripts', async () => {
    const { LANES, laneTags } = await import('../scripts/test-lanes.mjs');
    const scripts = JSON.parse(read('./package.json')).scripts;
    const unrun = [];
    for (const f of tests) {
        const tags = laneTags(read(`./test/${f}`));
        if (!tags.length) unrun.push(`${f} — no \`// @lane\` line`);
        for (const t of tags) {
            if (!Object.hasOwn(LANES, t)) unrun.push(`${f} — names lane "${t}", which does not exist`);
        }
    }
    for (const [lane, script] of Object.entries(LANES)) {
        if (!new RegExp(`--lane ${lane}(?![\\w-])`).test(scripts[script] ?? '')) unrun.push(`npm run ${script} does not run --lane ${lane}`);
    }
    assert.deepEqual(unrun, [],
        'these test files exist but no npm script runs them — they pass by never executing:\n  ' +
        unrun.join('\n  '));
});

test('the file list itself is non-empty — guard the guard', () => {
    // Every assertion above passes vacuously if the directory read returns nothing.
    assert.ok(modules.length > 60, `expected >60 modules, saw ${modules.length}`);
    assert.ok(tests.length > 60, `expected >60 test files, saw ${tests.length}`);
    // STRUCTURE, not size (v24.51, external review). This was `length > 50_000` for each document,
    // which catches an empty read and would equally fail a document somebody had successfully
    // SHORTENED — the one change these files most need. What a vacuous pass actually requires is a
    // read that returned the wrong thing, so ask for the shape each one must have.
    assert.match(CLAUDE, /^## Project identity/m, 'CLAUDE.md came back without its identity section');
    assert.ok((FILE_INDEX.match(/^├── /gm) || []).length > 60, 'FILE_INDEX.md came back with almost no file rows');
    assert.ok(FILE_INDEX.split('\n').filter(l => EXPORT_LINE.test(l)).length > 60, 'FILE_INDEX.md came back with almost no export lines');
});

// ── CONTRACT 1d: every module has its OWN EXPORT LINE, not merely a mention ─────────────────────
//
// The list is generated (contract 1c), so a module could only lack a line if the generator's idea of "a module" drifted
// from this test's. This reads the folders itself, rather than asking the generator, so that drift fails here.
test('every module has its own export line in FILE_INDEX.md, not just a mention', () => {
    const lines = FILE_INDEX.split('\n');
    const region = lines.slice(lines.indexOf(EXPORTS_START) + 1, lines.indexOf(EXPORTS_END));
    const lined = new Set(region.filter(l => EXPORT_LINE.test(l)).map(l => /^- `([^`]+)`/.exec(l)?.[1]));
    assert.ok(lined.size > 100, `only ${lined.size} export lines — the region scan is wrong`);

    const modules = [
        ...readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => f.endsWith('.js') && !NOT_ROUTED.has(f)),
        ...readdirSync(new URL('./functions/', REPO_ROOT_URL)).filter(f => f.endsWith('.js') && !f.endsWith('.test.js')).map(f => `functions/${f}`),
    ];
    assert.ok(modules.length > 100, `only ${modules.length} modules found — the scan is wrong`);

    const noLine = modules.filter(m => !lined.has(m)).sort();
    assert.deepEqual(noLine, [],
        'these modules have no export line in docs/FILE_INDEX.md, so a reader looking up what one exports ' +
        'finds nothing:\n  ' + noLine.join('\n  ') + '\nRun `npm run generate:file-index` and commit what it writes.');
});

// ── A GROUP NOTE IS A ROUTING CARD, NOT A HISTORY ───────────────────────────────────────────────
//
// FILE_INDEX's "Notes on files that work as a group" are the few entries a one-line row cannot hold: the group's purpose
// and where its rules live. The reasoning is the files' own headers, the history is git log. The cap is the largest that
// survived the last pass, rounded up, so it can only come DOWN; an entry that needs more room belongs in a header.
const GROUP_NOTE_CAP = 750;
test('no group note outgrows a routing card', () => {
    const entries = [];
    let cur = null;
    for (const line of FILE_INDEX.split('\n')) {
        if (line.startsWith('### ')) {
            if (cur) entries.push(cur);
            cur = { head: line.slice(4), text: line + '\n' };
        } else if (line.startsWith('## ')) {
            if (cur) entries.push(cur);
            cur = null;
        } else if (cur) {
            cur.text += line + '\n';
        }
    }
    if (cur) entries.push(cur);
    assert.ok(entries.length > 5, `only ${entries.length} group notes read — the splitter is broken`);
    const over = entries
        .map(e => ({ head: e.head, size: [...e.text].length }))
        .filter(e => e.size > GROUP_NOTE_CAP)
        .map(e => `${e.head.slice(0, 80)} — ${e.size} characters`);
    assert.deepEqual(over, [],
        `these group notes are over the ${GROUP_NOTE_CAP}-character cap:\n  ${over.join('\n  ')}\n` +
        'Move the reasoning into the module header and leave a pointer; drop version stamps and ' +
        'release history (git log holds it). Do not raise the cap to fit.');
});

// ── CONTRACT 1e: FILE_INDEX gives every module its OWN ROW, not merely a mention ───────────────
//
// Contract 1 reads FILE_INDEX as one string, so a module whose row was deleted or renamed still passes while any OTHER
// row names it. "Its own row" means the FIRST file a tree row names. Test files share rows by convention, which is why
// contract 1 checks them as a mention.
test('every module has its own FILE_INDEX row, not just a mention', () => {
    const rowed = new Set();
    for (const line of FILE_INDEX.split('\n')) {
        const row = line.match(/^[│ ]*[├└]── (.+?)(?:\s+←|\s*$)/);
        const first = row?.[1].match(/([A-Za-z0-9_./-]+\.m?js)\b/);
        if (first) rowed.add(first[1].split('/').pop());
    }
    assert.ok(rowed.size > 100, `only ${rowed.size} module rows found — the row scan is wrong`);

    const functionsModules = readdirSync(new URL('./functions/', REPO_ROOT_URL))
        .filter(f => f.endsWith('.js') && !f.includes('.test.'));
    const noRow = [...modules, ...functionsModules].filter(m => !rowed.has(m)).sort();
    assert.deepEqual(noRow, [],
        'these modules are MENTIONED in docs/FILE_INDEX.md but have no row of their own, so a ' +
        'reader looking one up lands in another file\'s description:\n  ' + noRow.join('\n  '));
});


// ── CONTRACT 2: no doc restates a count that a constant owns ───────────────────────────────────
//
// `link-designer-rotation-parity.test.mjs` proved this works for ONE number, after the rotation length was
// found restated in ~15 places. The failure generalises: a count written into prose renders
// perfectly while describing something that no longer exists, and nothing anywhere reads prose for
// a number.
//
// Scoped to counts a CONSTANT owns, and phrased as "the doc must not state the figure", not "the
// doc must not mention the subject" — a doc may say "the rotation length" freely; what it may not
// do is write the number.

/** `[constant, the file that owns it, a regex for the prose form that restates it, why]`. */
const OWNED_COUNTS = [
    // Scoped tightly: a pattern that matched any "N-day" figure once flagged three unrelated windows with three owners, and
    // a guard that cries wolf gets an exemption list, which is how a guard stops guarding.
    ['MAX_CONSECUTIVE_WORKED_DAYS', 'docs/links-26/maths/link-designer-limits.js',
        /\blimit of (\d+) consecutive\b/gi,
        'the consecutive-day limit is owned by link-designer-limits.js'],
    ['CONTRACTED_HOURS_PER_WEEK', 'docs/links-26/maths/link-designer-design.js',
        /\bcontracted (?:week|hours) of (\d+)\b/gi,
        'the contracted week is owned by link-designer-design.js'],
];

/** The docs a staff member or a session actually reads. Plans record history and are exempt. */
const LIVE_DOCS = ['./CLAUDE.md', './docs/ROADMAP.md', './docs/KNOWN_LIMITATIONS.md',
    // DATA_MODEL.md joined on the day it was split out of CLAUDE.md. Material does not stop being
    // live because it moved to a quieter file, and a schema document is exactly where a hardcoded
    // count would go unread for longest — it is consulted a field at a time, so nobody reads far
    // enough to notice the total is wrong. It passed the rule on arrival, which is the moment to
    // adopt one rather than after it has drifted.
    './docs/DATA_MODEL.md',
    // OPERATIONS_REFERENCE's three companions joined 24 Dec 2026, the day they were split out of it.
    './docs/OPERATIONS_REFERENCE.md', './docs/OPERATIONS_RARE.md', './docs/UPLOADS_REFERENCE.md', './docs/NEW_LINK_START.md',
    './.claude/rules/css-tokens.md',
    // README.md is the only one of these written for somebody who has never seen the repo, which
    // makes it the one most likely to be believed and the least likely to be reread. It joined at
    // v22.32, when it was written to tell an external reviewer which lanes run with nothing
    // installed — a claim that is worthless the moment it is out of date.
    './README.md',
    // THE FEATURE CONTRACTS, added 6 Sep 2026 by the document sweep. They were the docs with the
    // best claim to this guard and the only live ones without it: a contract is nothing but a table
    // of symbol names pointing at module headers, so a rename turns every row into a dead end — and
    // CLAUDE.md's own rule is that "a contract nobody updates is worse than none, because it is
    // believed". They passed on the day they were added, which is the moment to adopt a guard
    // rather than after it has drifted. `ARCHITECTURE.md` joins for the same reason: it is the
    // index, so a name it gets wrong misroutes every reader who starts there.
    './docs/CALENDAR_DATA.md', './docs/AUTH_AND_SESSIONS.md', './docs/ARCHITECTURE.md',
    // DECISIONS.md joined on the day it was split out of ROADMAP.md (8 Sep 2026), for the reason
    // DATA_MODEL.md did: material does not stop being live because it moved to a quieter file, and
    // every line in it was under this guard yesterday as part of ROADMAP.md. A split that silently
    // drops a guard is how the estate loses coverage without anything failing.
    './docs/DECISIONS.md',
    // FILE_INDEX.md and the REMAINING FOUR rule files joined 19 Sep 2026, by the same argument and
    // for the same reason it keeps having to be made. FILE_INDEX is the file catalogue — it WAS
    // CLAUDE.md's tree until 11 Sep, so every line in it was under this guard, and moving it out
    // dropped the coverage exactly as splitting DECISIONS.md nearly did. Only two of the six
    // `.claude/rules/*.md` were listed, which is a list that grew by whoever remembered.
    //
    // The gap was not theoretical: a line-by-line read found `~5,000 tests` in FILE_INDEX and
    // `~3,000 tests` in notifications.md — two figures for one suite, neither right (5,727), and
    // both exactly the shape CONTRACT 2b was written to forbid. Adding the files is the fix; the
    // figures were removed rather than corrected, which is that contract's own rule.
    './docs/FILE_INDEX.md',
    // The REFERENCE halves of the two largest rule files joined 26 Nov 2026, on the day they were split
    // out: every line in them was under this guard yesterday as part of link-designer.md and paycalc.md.
    './docs/PAYCALC_REFERENCE.md',
    // PAYCALC_BACKPAY.md joined 29 Nov 2026, the day its sections were split out of PAYCALC_REFERENCE.md.
    './docs/PAYCALC_BACKPAY.md',
    // What the owner reads away from the code, monthly or once a year, so a dead name there is met by nobody in passing
    // (audit, 24 Dec 2026), and the skills. Out on purpose: SECURITY_RELEASE_PLAN names functions not written yet, and the
    // two links folders are kept as they were.
    ...['OWNER_GUIDE', 'MAINTENANCE_CALENDAR', 'RECOVERY_RUNBOOK', 'VALIDATION_REGISTER', 'OTHER_DAYS', 'PHONE_RELEASE_CHECKLIST',
        'A11Y_BASELINE', 'BRASS_PLAN', 'LATENCY', 'AL_WORKBOOK', 'GUIDE_SOURCES'].map(n => `./docs/${n}.md`),
    ...['al-workbook', 'leaver', 'new-notice', 'new-starter'].map(n => `./.claude/skills/${n}/SKILL.md`),
    // EVERY `.claude/rules/*.md`, READ FROM THE FOLDER (24 Nov 2026). The list was written out by hand, and
    // grew by whoever remembered — "a list that grew by whoever remembered" is the line above. Read from the
    // folder, a new rule file (operations.md, that day) is under this guard the moment it exists.
    ...readdirSync(new URL('./.claude/rules/', REPO_ROOT_URL)).filter(f => f.endsWith('.md')).sort().map(f => `./.claude/rules/${f}`)];

// Read bare by the scans below, so a renamed or deleted document must fail here and not drop out of every guard silently.
test('every LIVE_DOCS entry exists — a missing document is never silently skipped', () => {
    const missing = LIVE_DOCS.filter(doc => !existsSync(new URL(doc, REPO_ROOT_URL)));
    assert.deepEqual(missing, [],
        'these LIVE_DOCS entries name no file — re-point each at the document\'s new home, or remove ' +
        'it if the document was retired:\n  ' + missing.join('\n  '));
});

// ── CONTRACT 1c: the export lines are generated ────────────────────────────────────────────────
//
// That they are CURRENT is generated-copies.test.mjs's. This is the guard on the guard: a renderer that silently wrote
// nothing would be "current" too.
test('FILE_INDEX carries its generated export lines', () => {
    assert.ok(FILE_INDEX.split('\n').filter(l => EXPORT_LINE.test(l)).length > 250, 'FILE_INDEX has almost no generated export lines');
});

// ── CONTRACT 1f: the task table sends a reader to files that EXIST ──────────────────────────────
//
// "Which file for a task" is hand-written, so nothing regenerates it when a file is renamed or deleted:
// a row naming a file that has gone is a route to nowhere that reads exactly like a good one. Every
// backticked file name in the table must be on disk — at the path it gives, or, named bare, at the
// root or under `functions/`, `scripts/`, `docs/`, `test/`, `e2e/` or `.claude/rules/`.
test('every file the task table names exists', () => {
    const lines = FILE_INDEX.split('\n');
    const at = lines.indexOf('## Which file for a task');
    assert.ok(at >= 0, 'the task table\'s heading was not found');
    const rows = [];
    for (let i = at + 1; i < lines.length && !lines[i].startsWith('## '); i++) if (lines[i].startsWith('| ')) rows.push(lines[i]);
    assert.ok(rows.length > 80, `only ${rows.length} task-table rows read — the table scan is wrong`);
    const named = rows.flatMap(r => [...r.matchAll(/`([\w./-]+\.(?:m?js|html|css|md|json|rules))`/g)].map(m => m[1]));
    assert.ok(named.length > 150, `only ${named.length} file names read from the task table — the pattern is wrong`);
    const here = (/** @type {string} */ p) => existsSync(new URL(p, REPO_ROOT_URL));
    const gone = [...new Set(named)].filter(f => (f.includes('/') ? !here(f) : !['', 'functions/', 'scripts/', 'docs/', 'test/', 'e2e/', '.claude/rules/'].some(d => here(d + f))));
    assert.deepEqual(gone, [], 'the task table names files that are not on disk — re-point or remove each row:\n  ' + gone.join('\n  '));
});

// ── CONTRACT 1b: no live doc NAMES a symbol the code does not have ─────────────────────────────
//
// Two documents once agreed with each other about a variable the code had not had for thirty releases, and another
// described a function that never existed. Neither is catchable by reading: both sentences were plausible. Both are
// catchable by asking whether the string appears in the source at all.
//
// IT JUDGES THE SENTENCE, NOT THE NAME. A doc must be able to say "`link-designer-legal.js` until v19.91" or "do not add
// back `initFromRosters`". So a name is a problem only when its line makes no claim about it being gone, which needs no
// exemption list; and an exemption list is how a guard stops guarding.

/** A line that marks a name as historical, absent or unwanted may name it freely. "old" and "former" match as WORDS:
 *  bare, "old " excused every line that said "hold", "told" or "threshold", in contract 10 as well (`GONE_FILE`). */
const HISTORICAL = new RegExp([
    'never existed', 'no longer', 'used to', 'was named', 'renamed', 'until v', 'pre-v', 'before v',
    'removed', 'retired', 'dropped', 'deleted', 'do not add back', "don't add back", 'not needed',
    'is not', '\\bformer', '\\bold\\b', 'replaced', 'superseded', 'instead of', 'rather than', 'gone',
    'this described', 'has never', 'survived', 'stale', 'no such',
    // "no `X` needed" / "no `X` required" — naming a thing precisely to say it is absent.
    'no `[^`]+` (?:needed|required)',
].join('|'), 'i');

/**
 * Words that look like identifiers and belong to somebody else's vocabulary — a Firebase SDK call,
 * an npm term, a hosting-platform filename.
 *
 * NOT an exemption list, and the difference decides whether this guard survives. An exemption list
 * holds OUR names that the guard would rightly flag, and it grows every time somebody would rather
 * silence the test than fix the doc — which is how a guard stops guarding (see OWNED_COUNTS). This
 * holds names that were never ours to have, so it grows only when the docs start discussing a new
 * third party. If you find yourself adding one of our own symbols here, the doc is wrong.
 */
const EXTERNAL_VOCAB = new Set([
    'getBlob',        // a Firebase Storage SDK call, discussed as an option we did not take
    'devDependency',  // npm
    '_headers',       // the Netlify/Cloudflare convention, named when comparing hosting platforms
    'auth_time',      // a Firebase ID-token claim the server reads; ours to consume, never to define
    'principalSet',   // Google Cloud's word for who a deploy identity admits
]);

test('no live doc names a symbol the source does not contain', () => {
    // Every file a doc could legitimately be naming something from.
    const here = new URL('.', REPO_ROOT_URL);
    const dirs = [['.', /\.(?:js|mjs|css|html|json|rules)$/], ['functions', /\.js$/],
        ['e2e', /\.js$/], ['scripts', /\.mjs$/], ['test', /\.mjs$/]];
    let corpus = '';
    for (const [dir, re] of dirs) {
        /** @type {string[]} */ let names;
        try { names = readdirSync(new URL(dir, here)); } catch { continue; }
        for (const n of names.filter(f => re.test(f))) {
            // THIS FILE IS NOT PART OF THE CORPUS: its fixtures below quote the very names it exists to catch. Any file
            // whose job is to QUOTE names rather than use them belongs out here.
            if (n === 'doc-parity.test.mjs') continue;
            try { corpus += read(`./${dir === '.' ? '' : dir + '/'}${n}`) + '\n'; } catch { /* unreadable */ }
        }
    }

    // camelCase or _private, 5+ chars — long enough to be a real identifier rather than a word.
    const IDENT = /`(_?[a-z][A-Za-z0-9_]{4,})`/g;
    // SPEED: a name that stands as a whole word in the corpus is one of its tokens. Only a miss falls back to
    // includes(), which still finds a name inside a longer word.
    const tokens = new Set(corpus.match(/[A-Za-z0-9_$]+/g));
    const inSource = (/** @type {string} */ name) => tokens.has(name) || corpus.includes(name);
    const problems = [];
    for (const doc of LIVE_DOCS) {
        const lines = read(doc).split('\n');
        lines.forEach((line, i) => {
            // The PREVIOUS line counts too. Markdown prose wraps, so "the names ... / survived" puts
            // the marker one line above the identifier — which flagged a correct historical note in
            // link-designer.md on the first run.
            const context = `${lines[i - 1] || ''} ${line}`;
            if (HISTORICAL.test(context)) return;
            for (const m of line.matchAll(IDENT)) {
                if (EXTERNAL_VOCAB.has(m[1]) || inSource(m[1])) continue;
                problems.push(`${doc}: \`${m[1]}\` is named as current and appears nowhere in the source`);
            }
        });
    }
    assert.deepEqual(problems, [],
        'a name restated in prose reads perfectly while describing something that moved:\n  '
        + problems.join('\n  '));
});

test('the symbol guard would catch the two defects that motivated it — guard the guard', () => {
    // Without this the test above passes forever if IDENT or HISTORICAL breaks. The fixtures are
    // the real sentences, verbatim from the docs as they stood before v21.17.
    const IDENT = /`(_?[a-z][A-Za-z0-9_]{4,})`/g;
    const shouldFlag = [
        '- **First-install guard (v16.09):** `hadController` is captured before registering; the controllerchange fired by the first install is swallowed.',
        '- **Coming-soon lightbox (v10.69):** `_csReturnFocus` captures `document.activeElement` before opening.',
    ];
    const shouldPass = [
        '| `link-designer-limits.js` | the HARD limits (v19.80; named `link-designer-legal.js` until v19.91) |',
        '**Do not add back** `buildDefaultDesign` — that path was removed at v12.43.',
        'deferred past sign-in so it renders once — no `refreshNavIdentity` needed.',
        'This is also why `minInstances` (a standing cost) is not needed.',
    ];
    for (const line of shouldFlag) {
        assert.ok(!HISTORICAL.test(line), `a live claim must not read as historical: ${line.slice(0, 60)}`);
        assert.ok([...line.matchAll(IDENT)].length > 0, `the identifier pattern must match: ${line.slice(0, 60)}`);
    }
    // Ordinary words that merely CONTAIN one of the markers say nothing about a name being gone.
    for (const line of ['the cards that hold `noSuchThing`', 'the page is told `noSuchThing`', 'over the threshold `noSuchThing` sets',
        'a performer of `noSuchThing`']) {
        assert.ok(!HISTORICAL.test(line), `read as historical on part of a word: ${line}`);
    }
    assert.ok(HISTORICAL.test('the old `noSuchThing`') && HISTORICAL.test('the former `noSuchThing`'));
    for (const line of shouldPass) {
        assert.ok(HISTORICAL.test(line), `a historical mention must be allowed: ${line.slice(0, 70)}`);
    }
    // And the vocabulary list stays what it says it is. A name that IS in our source has no business
    // here — it would mean somebody silenced the guard rather than fixing the doc.
    const ours = read('./firebase-client.js') + read('./roster-data.js') + read('./session.js');
    for (const w of EXTERNAL_VOCAB) {
        assert.ok(!new RegExp(`\\b${w}\\b`).test(ours),
            `${w} is one of ours — EXTERNAL_VOCAB is for other people's vocabulary, not an exemption list`);
    }
});

// ── CONTRACT 1g: a symbol is WHERE the doc says it is ──────────────────────────────────────────
//
// 1b asks whether a name exists in the source AT ALL; this, whether it is in the FILE the sentence names. A split moves a
// symbol and silently invalidates every sentence that named its old home: one did that to a break-glass instruction for
// stopping Huddle pushes, where being wrong costs most at exactly the moment it is read.
//
// IT READS THE PHRASE, NOT THE LINE: a symbol, a SHORT gap that crosses no clause boundary, then the filename, and the
// negation test reads only the same clause. Both bounds are measured. Judging the whole LINE skipped 29 of 65 real claims
// (a "never" three clauses away is about something else); letting the gap cross a full stop or an "and" flagged prose that
// was correct. It runs over EVERY markdown file except those whose job is the past: a plan document is where a location
// claim goes stale longest, because nobody reads it end to end.

/** Docs whose subject is the past may name an old home freely. A statement of SCOPE: none does today. */
const PAST_DOCS = /experiments\/|^docs\/archive\//;

/** leading-underscore · lowerCamel with an inner capital · UPPER_SNAKE. */
const LOCATABLE = String.raw`_[A-Za-z][A-Za-z0-9_]{3,}|[a-z][a-z0-9]*[A-Z][A-Za-z0-9_]*|[A-Z][A-Z0-9]*_[A-Z0-9_]+`;
/** A gap that crosses no clause boundary. It may carry one backticked token ("is `true` in"). */
const SAME_CLAUSE = String.raw`[^,;().!?—·|\n]{0,40}?`;
const LOCATION_CLAIM = new RegExp(
    '`(' + LOCATABLE + ')(?:\\(\\))?`(' + SAME_CLAUSE + ')\\bin `([a-z0-9-]+/)?([A-Za-z0-9._-]+\\.(?:js|mjs|css|rules|json))`', 'g');

/** The same clause saying the symbol is NOT there — a prohibition, an absence, a move. */
const NOT_A_LOCATION_CLAIM = /\b(never|not|no|don't|cannot|can't|nothing|instead|rather|without|moved|used to|removed|retired|unlike)\b/i;

/** Where a bare filename in a doc could live. */
const SOURCE_ROOTS = ['', 'functions/', 'e2e/', 'scripts/', 'test-fixtures/', 'test/'];

/** Every markdown file that is not about the past. */
function locatableDocs(dir = '.', out = []) {
    const here = new URL('.', REPO_ROOT_URL);
    /** @type {import("node:fs").Dirent[]} */ let entries;
    try { entries = readdirSync(new URL(dir, here), { withFileTypes: true }); } catch { return out; }
    for (const e of entries) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const p = dir === '.' ? e.name : `${dir}/${e.name}`;
        // Agent worktrees (gitignored) are whole other checkouts, each with its own docs at its own
        // point in history: read here, every stale copy failed this checkout (10 Nov 2026).
        if (p === '.claude/worktrees') continue;
        if (e.isDirectory()) locatableDocs(p, out);
        else if (e.name.endsWith('.md') && !PAST_DOCS.test(p)) out.push(p);
    }
    return out;
}

/**
 * Every location claim a doc makes, as {doc, line, sym, path} — or null where the sentence does not
 * claim a location, or names a file this repo does not have (another project's, an illustration).
 */
function locationClaims(/** @type {string} */ doc, /** @type {string} */ text) {
    const out = [];
    // A claim may wrap onto the next line; a new list item, table row, heading or paragraph is another sentence.
    const flat = text.replace(/\n(?![\n|#>-]|\* )/g, ' ');
    LOCATION_CLAIM.lastIndex = 0;
    for (let m; (m = LOCATION_CLAIM.exec(flat));) {
        LOCATION_CLAIM.lastIndex = m.index + 1;                 // "`a` and `b` in `x.js`" is a claim about `b` too
        const [, sym, gap, dir, file] = m;
        if (/\b(and|or|but)\b/i.test(gap)) continue;          // the name binds to the other clause
        const lead = (flat.slice(Math.max(0, m.index - 34), m.index).split(/[.!?—·|\n]/).pop());
        if (NOT_A_LOCATION_CLAIM.test(lead + gap)) continue;
        let path = null;
        if (dir) { if (existsSync(new URL(dir + file, REPO_ROOT_URL))) path = dir + file; }
        else for (const r of SOURCE_ROOTS) {
            if (existsSync(new URL(r + file, REPO_ROOT_URL))) { path = r + file; break; }
        }
        if (path) out.push({ doc, line: text.slice(0, m.index).split('\n').length, sym, path });
    }
    return out;
}

test('a symbol is in the file the doc says it is in', () => {
    const problems = [];
    for (const doc of locatableDocs()) {
        let text;
        try { text = read('./' + doc); } catch { continue; }
        for (const c of locationClaims(doc, text)) {
            if (read('./' + c.path).includes(c.sym)) continue;
            problems.push(`${c.doc}:${c.line}  \`${c.sym}\` is named as living in ${c.path} — it is not there`);
        }
    }
    assert.deepEqual(problems, [],
        'one refactor moves a symbol and every sentence naming its old home is quietly wrong:\n  '
        + problems.join('\n  '));
});

test('the location guard catches the domain-split defects that motivated it — guard the guard', () => {
    // Verbatim from the three docs as they stood before v23.44. Without this the test above passes
    // for ever if LOCATION_CLAIM stops matching — and its first cut DID: `()` inside the backticks
    // and a backticked word in the gap meant it caught none of the three it was written for.
    const shipped = [
        ['docs/OPERATIONS_REFERENCE.md', '**Push notifications paused?** If `HUDDLE_PUSH_PAUSED` is `true` in `functions/index.js`, Huddle ingestion succeeds but no push is sent.'],
        ['docs/DATA_MODEL.md', 'Auto-prunes: docs older than **3 months** (Firestore doc + Storage file) are deleted by `pruneOldHuddles()` in `functions/index.js`, awaited at the end of every `ingestHuddle` run.'],
        ['docs/PASSWORD_DESIGN.md', 'the public function stayed callable. `RESET_REQUESTS_ENABLED` in `functions/index.js` now closes it with a 503.'],
    ];
    for (const [doc, line] of shipped) {
        const claims = locationClaims(doc, line);
        assert.equal(claims.length, 1, `the shipped defect must be read as one location claim: ${line.slice(0, 70)}`);
        assert.equal(claims[0].path, 'functions/index.js');
        assert.ok(!read('./functions/index.js').includes(claims[0].sym),
            `${claims[0].sym} has returned to index.js — re-point this fixture at a defect that is still a defect`);
    }

    // The second name of a pair, and a claim that wraps, are claims too.
    assert.deepEqual(locationClaims('x.md', 'over `getResetRequests` and `noSuchName` in\n`firebase-client.js`').map(c => c.sym), ['noSuchName']);
    assert.deepEqual(locationClaims('x.md', '- one about `someName`\n- another in `session.js`'), [], 'two list items are two sentences');

    // And the sentences that must NOT be read as location claims. Each is real prose from the docs
    // that an earlier cut of this guard flagged, and each fails for a different reason.
    const notClaims = [
        // a PROHIBITION — the symbol is named precisely because it must not be there
        ['CLAUDE.md', '**Never call `localStorage` directly** in `calendar-app.js`, `admin-app.js`, or `paycalc-app.js`.'],
        // a CONJUNCTION — the name belongs to the first clause, the file to the second
        ['docs/AI_MAP.md', 'single source for paycalc `numVal()` and the HPP rate read in `paycalc-hpp.js`'],
        // a SENTENCE BOUNDARY — two true statements, read as one false one
        ['CLAUDE.md', '`linksDesignerOnly: true` in `NAV_PAGES`. Add name to `CONFIG.LINKS_DESIGNERS` in `roster-data.js` to grant access'],
    ];
    for (const [doc, line] of notClaims) {
        const bad = locationClaims(doc, line).filter(c => !read('./' + c.path).includes(c.sym));
        assert.deepEqual(bad, [], `correct prose must not be flagged: ${line.slice(0, 72)}`);
    }

    // The guard must actually be looking at something. A pattern that silently stops matching reads
    // exactly like a clean estate — the failure mode this whole file exists to close.
    let total = 0;
    for (const doc of locatableDocs()) {
        try { total += locationClaims(doc, read('./' + doc)).length; } catch { /* unreadable */ }
    }
    assert.ok(total > 50, `only ${total} location claims found — the pattern has stopped reading the docs`);
});

test('no live doc restates a count that a constant owns', () => {
    const problems = [];
    for (const [name, home, re] of OWNED_COUNTS) {
        for (const doc of LIVE_DOCS) {
            const text = prose(read(doc));
            for (const m of text.matchAll(re)) {
                // A doc stating the RULE has to be able to name the number it forbids. Judged on
                // the sentence, so "Do not describe a 30-day window" passes and a bare promise of
                // one does not.
                const start = text.lastIndexOf('.', m.index) + 1;
                const sentence = text.slice(start, text.indexOf('.', m.index + m[0].length) + 1);
                if (/\b(?:do not|don't|never|must not|no longer|dormant|suspended|stopped|switched off)\b/i.test(sentence)) continue;
                problems.push(`${doc}: "${m[0].trim()}" writes down a figure ${name} owns (${home})`);
            }
        }
    }
    assert.deepEqual(problems, [],
        'a count restated in prose renders perfectly while describing something that no longer ' +
        'exists, and nothing reads prose for a number:\n  ' + problems.join('\n  '));
});

test('every command README.md tells a reviewer to run actually exists', () => {
    // README.md's whole purpose is to hand a stranger a command that works first time. A command
    // that has been renamed makes the page worse than absent: it reads as authoritative, fails,
    // and confirms the belief it was written to correct — that this repo cannot be run without a
    // full install. Nothing else checks it, because npm scripts are strings and prose is prose.
    const readme = read('./README.md');
    const pkg = JSON.parse(read('./package.json'));
    const problems = [];

    const scripts = [...readme.matchAll(/`?\bnpm run ([a-z0-9:-]+)/g)].map(m => m[1]);
    for (const s of new Set(scripts)) {
        if (!(s in (pkg.scripts ?? {}))) problems.push(`npm run ${s} — no such script in package.json`);
    }
    // `npm test` is the headline claim of the page; it is a script too.
    if (/`npm test`|npm test\b/.test(readme) && !('test' in (pkg.scripts ?? {}))) {
        problems.push('npm test — no such script in package.json');
    }
    const files = [...readme.matchAll(/`?\bnode (scripts\/[\w.-]+)/g)].map(m => m[1]);
    for (const f of new Set(files)) {
        if (!existsSync(new URL('./' + f, REPO_ROOT_URL))) problems.push(`node ${f} — no such file`);
    }
    assert.deepEqual(problems, [],
        'README.md names a command that does not exist:\n  ' + problems.join('\n  '));
});

test('and the README command reader still finds them — guard the guard', () => {
    // If the extraction above silently stopped matching, the contract would pass for ever while
    // the page rotted. Pin that it sees the two commands the page is built around.
    const readme = read('./README.md');
    const found = [...readme.matchAll(/`?\bnpm run ([a-z0-9:-]+)/g)].map(m => m[1]);
    assert.ok(found.length >= 3, `only ${found.length} npm scripts read out of README.md`);
    assert.match(readme, /node scripts\/test-nodeps\.mjs/,
        'the no-install lane is the point of the page — if it is gone, so is the reason for it');
});

test('the count patterns still match something somewhere — guard the guard', () => {
    // If every pattern silently stopped matching, the test above would pass forever. The patterns
    // are checked against text that SHOULD trip them, so a regex broken by an edit fails here
    // rather than going quiet.
    const fixtures = [
        'against a limit of 13 consecutive worked days',
        'a contracted week of 35 hours',
    ];
    OWNED_COUNTS.forEach(([name, , re], i) => {
        re.lastIndex = 0;
        assert.ok(re.test(fixtures[i]),
            `the pattern for ${name} no longer matches its own example — it has stopped guarding anything`);
    });
});

// ── CONTRACT 2b: no live doc states a SUITE SIZE ───────────────────────────────────────────────
//
// A test count has no owner to check against, and goes stale on every commit that adds a test. Nobody decides anything
// from one, so the fix is to stop writing them, not to update them: that every test file is routed is contract 1's.
// Deliberately narrow: a number attached to TESTS or TEST FILES, not any number near the word "test".
/** What a suite size looks like: a count of tests, of test files, of specs or suites. */
const SUITE_SIZE = [
    /(?<![.\d])\b(?:~|approx\.?\s*|about\s+)?[\d,]{2,}\s*(?:passing\s+)?tests?\b/gi,
    /\b[\d,]{2,}\s*(?:root\s+)?test\s+files?\b/gi,
    /\b[\d,]{2,}\s*(?:spec|suite)s?\b/gi,
];
test('no live doc states how many tests or test files exist', () => {
    const problems = [];
    for (const doc of LIVE_DOCS) {
        // RAW, not prose(): a suite size inside a code fence is still a suite size.
        const text = read(doc);
        for (const re of SUITE_SIZE) {
            re.lastIndex = 0;
            for (const m of text.matchAll(re)) {
                // Same sentence-scoped escape as CONTRACT 2: a doc stating the RULE must be able to
                // name the shape it forbids.
                const start = text.lastIndexOf('.', m.index) + 1;
                const sentence = text.slice(start, text.indexOf('.', m.index + m[0].length) + 1);
                if (/\b(?:do not|don't|never|must not|no longer|stop writing)\b/i.test(sentence)) continue;
                problems.push(`${doc}: "${m[0].trim()}" — a suite size goes stale on the next commit that adds a test`);
            }
        }
    }
    assert.deepEqual(problems, [],
        'remove the figure rather than updating it; CONTRACT 1 already guarantees every test file ' +
        'is routed, which is the part a reader can act on:\n  ' + problems.join('\n  '));
});

test('the suite-size patterns still match their own examples — guard the guard', () => {
    // Without this, a regex broken by an edit would leave CONTRACT 2b passing for ever. The
    // fixtures are the two forms that actually shipped and rotted.
    const shipped = ['~2310 tests across 92 root test files', '76 root test files, ~1926 tests'];
    // And the false positive the first draft produced: a VERSION is not a count. "the v18.95 tests
    // missed" matched as "95 tests", which is how a guard earns an exemption list and stops guarding.
    const notCounts = ['the v18.95 tests missed', 'fixed in v20.35 tests'];
    for (const fixture of shipped) {
        const hit = SUITE_SIZE.some(re => { re.lastIndex = 0; return re.test(fixture); });
        assert.ok(hit, `the suite-size patterns no longer match "${fixture}" — they have stopped guarding`);
    }
    for (const fixture of notCounts) {
        const hit = SUITE_SIZE.some(re => { re.lastIndex = 0; return re.test(fixture); });
        assert.equal(hit, false, `"${fixture}" is a VERSION, not a suite size — the pattern must not fire`);
    }
});

// ── CONTRACT 2c: no doc miscounts the GUIDE PAGES ──────────────────────────────────────────────
//
// The same failure with a list as its owner: half a year after the fifth guide shipped, seven places still said four.
// SCOPED TO TOTALS BY REQUIRING THE WORD "all": "the two document-style guides" is a true subset, and a bare "N guides"
// pattern would fire on it. The truth is NAV_GUIDES, which the drawer renders.
/** How many guides the app actually has: the list the drawer renders (nav-destinations.js), imported. */
function guideCount() {
    return NAV_GUIDES.filter(g => /^\.\/[^/]+\.html$/.test(g.url)).length;
}

const NUMBER_WORD = {
    two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

test('no doc states a guide-page total that disagrees with NAV_GUIDES', () => {
    const real = guideCount();
    assert.ok(real >= 4, `expected at least 4 guides, read ${real} from NAV_GUIDES`);

    // `guide-pages.md`, the rules file for these pages, carried two of the seven: it is in LIVE_DOCS with every rule file.
    assert.ok(LIVE_DOCS.includes('./.claude/rules/guide-pages.md'), 'the guide pages\' own rules are no longer read');
    const RE = /\ball\s+(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:app\s+)?guides?(?:\s+pages?)?\b/gi;

    const problems = [];
    for (const doc of LIVE_DOCS) {
        const text = read(doc);
        for (const m of text.matchAll(RE)) {
            const n = NUMBER_WORD[m[1].toLowerCase()] ?? Number(m[1]);
            if (n === real) continue;
            // A doc recording what USED to be true is not making a claim about today. Judged on the
            // sentence, like CONTRACT 2 — so "it said four until v20.32" passes and a live
            // "all four guides share this" does not.
            const start = text.lastIndexOf('.', m.index) + 1;
            const sentence = text.slice(start, text.indexOf('.', m.index + m[0].length) + 1);
            if (/\b(?:until|used to|previously|at the time|was written|no longer|do not|don't|never|must not)\b/i.test(sentence)) continue;
            problems.push(`${doc}: "${m[0].trim()}" — there are ${real}`);
        }
    }
    assert.deepEqual(problems, [],
        `NAV_GUIDES has ${real} entries. A doc that miscounts them describes a file every guide ` +
        'loads, and reads as correct:\n  ' + problems.join('\n  '));
});

test('the guide-count guard still matches the form that shipped — guard the guard', () => {
    // The exact strings that were live at v20.54, one per file they came from. If the pattern is
    // ever loosened or tightened past these, it has stopped covering the bug it was written for.
    const RE = /\ball\s+(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:app\s+)?guides?(?:\s+pages?)?\b/gi;
    for (const shipped of [
        'shared chrome for all 4 guide pages (header + gold brand rule',
        'the page you came from, all 4 guides) | `guide-back.js` |',
        'All four guide pages share one chrome for consistent behaviour',
        'all six app pages + all four guides — the guides do not',
    ]) {
        RE.lastIndex = 0;
        assert.ok(RE.test(shipped), `the pattern no longer matches "${shipped}"`);
    }
    // And the subset claims it must NOT fire on — these are true and must stay sayable.
    for (const fine of [
        'the two document-style guides additionally load `guide-doc.css`',
        'guide-print.js, shared by three of the guides',
    ]) {
        RE.lastIndex = 0;
        assert.equal(RE.test(fine), false, `"${fine}" is a subset, not a total — the pattern must not fire`);
    }
});

// ── CONTRACT 3: the tree ROUTES, it does not explain ───────────────────────────────────────────
//
// A rule with no gate is how the tree reached 136k characters and 208 version references. Two limits, neither a style
// opinion, each a RATCHET: shrinking is free, and RAISING one is a decision somebody makes and defends.
//   · no single entry may exceed the cap below, which sits just above the longest: past that it is not a pointer;
const TREE_ENTRY_CAP = 455;
//   · it may not accumulate release history. The one version reference left is a library's pin (DOMPurify's).
const TREE_STAMP_CEILING = 2;
test('the FILE_INDEX.md file tree stays a routing table', () => {
    const tree = (FILE_INDEX.match(/```[\s\S]*?```/) || [''])[0];
    assert.ok(tree.length > 10_000, 'the file tree was not found — this test is checking nothing');

    const entries = tree.split('\n').filter(l => /^[│├└]/.test(l) && l.includes('←'));
    assert.ok(entries.length > 150, `expected >150 routed entries, found ${entries.length}`);

    const tooLong = entries
        .filter(l => l.length > TREE_ENTRY_CAP)
        .map(l => `${l.replace(/^[│├└─\s]+/, '').split('←')[0].trim()} (${l.length} chars)`);
    assert.deepEqual(tooLong, [],
        'these entries have stopped being pointers. Move the reasoning into the module header and ' +
        'leave a routing line:\n  ' + tooLong.join('\n  '));

    // ONE ENTRY PER FILE. Two sessions in parallel each added a row for one test file, both merged, and nothing saw it: a
    // file with two rows has two descriptions that will drift.
    const names = entries
        .map(l => l.replace(/^[│├└─\s]+/, '').split('←')[0].trim())
        .filter(n => n && !n.endsWith('/'));          // a directory may legitimately recur
    const seen = new Map();
    for (const n of names) seen.set(n, (seen.get(n) || 0) + 1);
    const doubled = [...seen].filter(([, c]) => c > 1).map(([n, c]) => `${n} (${c} entries)`);
    assert.deepEqual(doubled, [],
        'these files are routed more than once. Merge them into a single entry — two rows for one ' +
        'file is two descriptions that will drift:\n  ' + doubled.join('\n  '));

    const stamps = (tree.match(/v\d+\.\d+/g) || []).length;
    assert.ok(stamps < TREE_STAMP_CEILING,
        `the tree carries ${stamps} version references against a ceiling of ${TREE_STAMP_CEILING - 1} ` +
        '(the DOMPurify pin) — it was 208 before v20.11 and 89 before 7 Nov 2026, which is a ' +
        'changelog living in a routing table. Release history belongs in git and the plan docs.');
});

// ── CONTRACT 3b: the ARCHITECTURE TABLE is held to the tree's own limits ───────────────────────
//
// With only the tree capped, the pressure went next door: rows of 5,100 characters restating invariants the contracts own.
// A row states a decision; past this it has become a retrospective, whose argument belongs in the module header. A
// ratchet, just above the longest row: a cap with slack is a cap nobody meets.
const ARCH_ROW_CAP = 650;
//   · and it may not accumulate release history, the tree's second limit. No row carries a version reference today.
const ARCH_STAMP_CEILING = 1;
test('the CLAUDE.md architecture table states decisions, not retrospectives', () => {
    const lines = CLAUDE.split('\n');
    const start = lines.findIndex(l => l.includes('Architecture decisions — never change'));
    assert.ok(start > 0, 'the architecture table was not found — this test is checking nothing');
    const end = lines.findIndex((l, i) => i > start + 3 && l.startsWith('## '));
    const rows = lines.slice(start, end).filter(l => l.startsWith('|'));
    // This floor proves the table was READ; it is not a quota for rows to stay.
    assert.ok(rows.length > 20, `expected the full table, found ${rows.length} rows`);

    const tooLong = rows
        .filter(l => l.length > ARCH_ROW_CAP)
        .map(l => `${(l.split('|')[1] || '').replace(/\*/g, '').trim().slice(0, 60)} (${l.length} chars)`);
    assert.deepEqual(tooLong, [],
        'these rows have stopped stating a decision and become design retrospectives. Move the\n' +
        'reasoning into the module header (that is what the v20.11 tree sweep did) and leave the\n' +
        'rule:\n  ' + tooLong.join('\n  '));

    const stamps = (rows.join('\n').match(/v\d+\.\d+/g) || []).length;
    assert.ok(stamps < ARCH_STAMP_CEILING,
        `the architecture table carries ${stamps} version references against a ceiling of ${ARCH_STAMP_CEILING - 1}. ` +
        'That is how a changelog starts in a rules table loaded into every session. Release history ' +
        'belongs in git; a decision that needs a date takes the date.');
});

// ── CONTRACT 3bb: CLAUDE.md has a TOTAL size ───────────────────────────────────────────────────
//
// It is loaded into every session whatever the task, so its total is the number that turns into a cost. Caps on entries
// do not bound it: once the tree grew 36% with every entry inside its cap. So the whole file has a ratchet, set just above
// where it stands. RAISING it is a decision defended in the commit that raises it, by answering: what does a reader gain,
// on every task, for what they now pay on every task?
//
// The remedy when it fails is never to trim prose evenly. Find the reasoning that has drifted back in from a module
// header, a rule file or another document, move it BACK, and leave the pointer. It has come down from 320,000 that way
// (11 Sep 2026); leaving a cap high after a pass banks the saving as permission to spend it again.
const CLAUDE_MD_CAP = 40_500;
test('CLAUDE.md stays affordable — it is loaded into every session', () => {
    const chars = CLAUDE.length;
    assert.ok(chars > 30_000, 'CLAUDE.md was not read — this test is checking nothing');
    assert.ok(chars <= CLAUDE_MD_CAP,
        `CLAUDE.md is ${chars.toLocaleString()} characters, over the ${CLAUDE_MD_CAP.toLocaleString()} ratchet.\n` +
        'This file is loaded into EVERY session, so this is a cost paid on every task regardless of\n' +
        'relevance. Do not trim evenly: find reasoning that has drifted back in from a module header,\n' +
        'move it back beside the code, and leave the routing line (the v20.11 discipline). If the\n' +
        'growth is genuinely new routing, raise the ratchet IN THE SAME COMMIT and say in the message\n' +
        'what a reader gains on every task for what they now pay on every task.');
});

// ── CONTRACT 3c: the repo-derived counts are COUNTED, never written down ────────────────────────
//
// Nobody declares these, and they grow silently with the repo. The row that weighs the bundler decision held five of them,
// every one wrong and every one understating the cost. So it states no figures and this test derives them: its failure
// message prints them, current.
test('no doc writes down a repo-derived count that grows with the repo', () => {
    const root = readdirSync(new URL('.', REPO_ROOT_URL));
    const js = root.filter(f => /\.js$/.test(f) && !f.includes('.test.'));
    const sw = read('./service-worker.js');
    const listLen = (name) => {
        const block = (sw.match(new RegExp(`${name} = \\[([\\s\\S]*?)\\];`)) || ['', ''])[1];
        // A list that spreads the generated APP_FILES as paths counts each of them too.
        const spread = /\.\.\.APP_FILES\.map\(/.test(block)
            ? ((sw.match(/APP_FILES = \[([\s\S]*?)\];/) || ['', ''])[1].match(/'[^']+'/g) || []).length : 0;
        return (block.match(/"\.\//g) || []).length + spread;
    };
    const actual = {
        bootShims:  root.filter(f => /-boot\.js$/.test(f)).length,
        precache:   ['CORE_ASSETS', 'SUPPLEMENTARY_ASSETS', 'FONT_ASSETS', 'ICON_ASSETS', 'IMAGE_ASSETS']
            .reduce((n, name) => n + listLen(name), 0),
        modules:    js.length,
        tsChecked:  js.filter(f => read('./' + f).includes('@ts-check')).length,
    };
    // Guard the guard: a derivation that silently returned 0 would make this test vacuous.
    for (const [k, v] of Object.entries(actual)) assert.ok(v > 0, `${k} derived as ${v} — the counter is broken`);

    // The build-threshold row may describe the COST, but may not state its SIZE.
    const row = CLAUDE.split('\n').find(l => l.includes('When a build step earns its keep')) || '';
    assert.ok(row, 'the build-threshold row was not found — this test is checking nothing');
    const figures = row.match(/[~]?\d{2,4}(?=[- ]?(?:entry|entries|files?|modules?|shims?|KB))/g) || [];
    assert.deepEqual(figures, [],
        `the build-threshold row states ${figures.join(', ')} — these grow with the repo and were ` +
        'all wrong at v21.62. Let this test derive them instead. Current values: ' +
        JSON.stringify(actual));

    // ── AND THE PRECACHE SIZE ANYWHERE ELSE IN CLAUDE.md OR pwa.md ─────────────────────────────
    //
    // Matched as a COUNT PHRASE near the word, not as "a number somewhere in the sentence": "(v15.41; hardened v15.46)" is
    // not a claim about its size.
    const COUNT_PHRASE = /(?<![.\d])~?\d{2,4}\s+(?:of them\b|(?:precached\s+)?assets?\b)/gi;
    const precacheClaims = [CLAUDE, read('./.claude/rules/pwa.md')].flatMap(doc => [...doc.matchAll(COUNT_PHRASE)]
        .filter(m => /precach/i.test(doc.slice(Math.max(0, m.index - 120), m.index + 120)))
        .map(m => m[0].trim()));
    assert.deepEqual(precacheClaims, [],
        `CLAUDE.md or pwa.md states the precache size (${precacheClaims.join(' | ')}). It grows with every ` +
        `module and has been wrong twice. It is ${actual.precache} today; derive it, do not write it.`);
});

// ── CONTRACT 3d: a doc may not write down the SIZE of a roster-owned list ──────────────────────
//
// After a seventh manager was added, nine sentences still said six, one of them a chase-list for accounts on the default
// password: worked from it, the job would have been reported complete with one account missed. The code's copy of the list
// cannot drift; the prose did, and prose is what a person doing an access review acts on. Narrow on purpose: only the
// phrasings that appeared, and only where the number is the size of a list this repo declares.
test('no doc writes down the size of a roster-owned list', () => {
    const members = JSON.parse(read('./functions/roster-members.json'));
    const actual = {
        manager:  members.roles.manager.length,
        admin:    members.roles.admin.length,
        designer: members.roles.designer.length,
        active:   members.activeMembers.length,
        served:   readdirSync(new URL('.', REPO_ROOT_URL)).filter(f => /\.html$/.test(f)).length,
    };
    for (const [k, v] of Object.entries(actual)) assert.ok(v > 0, `${k} derived as ${v} — the counter is broken`);
    actual.privileged = actual.admin + actual.manager;

    /** [regex, the key it must equal, what the number is]. Capture group 1 is the figure. */
    const CLAIMS = [
        [/(\d+)\s+managers\b/gi,                                   'manager',    'the manager tier'],
        [/(\d+)\s+management accounts\b/gi,                        'manager',    'the manager tier'],
        [/MANAGER_NAMES`?\s*\((\d+)\s+names\)/gi,                'manager',    'the manager tier'],
        [/(\d+)\s+PRIVILEGED accounts\b/gi,                        'privileged', 'admin + managers'],
        [/concentrated in (\d+) of the \d+ active accounts/gi,      'privileged', 'admin + managers'],
        [/concentrated in \d+ of the (\d+) active accounts/gi,      'active',     'the active roster'],
        [/all (?:ten|eleven|twelve|\d+) served pages/gi,             'served',     'the served HTML pages'],
        [/all (?:ten|eleven|twelve|\d+) `<meta>` CSPs/gi,            'served',     'the served HTML pages'],
    ];
    const WORD = { ten: 10, eleven: 11, twelve: 12 };
    const wrong = [];
    for (const doc of ['./CLAUDE.md', './docs/KNOWN_LIMITATIONS.md', './docs/OPERATIONS_REFERENCE.md',
                       './docs/OPERATIONS_RARE.md', './docs/UPLOADS_REFERENCE.md', './docs/NEW_LINK_START.md',
                       './docs/SECURITY_RELEASE_PLAN.md', './docs/AUTH_AND_SESSIONS.md', './docs/RECOVERY_RUNBOOK.md',
                       './docs/ARCHITECTURE.md', './.claude/rules/paycalc.md', './docs/PAYCALC_REFERENCE.md']) {
        const lines = read(doc).split('\n');
        lines.forEach((line, i) => {
            for (const [re, key, what] of CLAIMS) {
                for (const m of line.matchAll(re)) {
                    const said = WORD[(m[1] || m[0].match(/ten|eleven|twelve/i)?.[0] || '').toLowerCase()]
                        ?? Number(m[1] ?? (m[0].match(/\d+/) || [])[0]);
                    if (!Number.isFinite(said) || said === actual[key]) continue;
                    wrong.push(`${doc.replace('./', '')}:${i + 1} says ${said} for ${what} — it is ${actual[key]}`);
                }
            }
        });
    }
    assert.deepEqual(wrong, [],
        'a doc states the size of a list this repo declares, and the list has moved:\n  ' +
        wrong.join('\n  ') +
        '\nThese are read by somebody doing an access review or working a chase-list. Derive the ' +
        'number or drop it; do not re-write it.');
});

// ── CONTRACT 5: the register IDs resolve, and the index knows every document ────────────────────
//
// `VAL-*` (VALIDATION_REGISTER.md) and `EXC-*` (ARCHITECTURE.md §3) exist so a doubt is written down ONCE and cited
// everywhere else. A citation that matches nothing is worse than the paragraph it replaced, because it LOOKS like a
// reference; and a row can be closed while three documents still point at it. The index gets the same treatment, its list
// of documents read from the folder, since a hand-kept check of a hand-kept index is two lists that drift together.

const REGISTER = read('./docs/VALIDATION_REGISTER.md');
const INDEX = read('./docs/ARCHITECTURE.md');

/** The one document deliberately not in the index: the index itself. */
const INDEX_EXEMPT = new Set(['ARCHITECTURE.md']);

const declaredIds = (/** @type {string} */ src, /** @type {RegExp} */ re) =>
    [...src.matchAll(re)].map(m => m[1]);

test('every VAL-* and EXC-* id cited anywhere resolves to a declared row', () => {
    // Declared = the row's own leading cell in its register, `| **VAL-PAY-001** |`.
    const declared = new Set([
        ...declaredIds(REGISTER, /\|\s*\*\*(VAL-[A-Z]+-\d{3})\*\*\s*\|/g),
        ...declaredIds(INDEX, /\|\s*\*\*(EXC-\d{3})\*\*\s*\|/g),
    ]);
    assert.ok(declared.size >= 10,
        `only ${declared.size} ids declared — the row pattern has changed and this test is ` +
        'checking nothing');

    // ANYWHERE: every document, module, rule and test, not a list of documents kept by hand — the runbook, the release
    // plan and the code's own comments cite these too. `docs/archive/` is the past.
    const files = repoFiles({ untracked: true }).filter(f => /\.(?:md|m?js|html|css|rules|ya?ml)$/.test(f) && !f.startsWith('docs/archive/'));
    let cited = 0;
    /** @type {string[]} */ const dangling = [];
    for (const f of files) {
        for (const [, id] of read(`./${f}`).matchAll(/\b((?:VAL-[A-Z]+|EXC)-\d{3})\b/g)) {
            cited++;
            if (!declared.has(id)) dangling.push(`${f} cites ${id}`);
        }
    }
    assert.ok(cited > 40, `only ${cited} citations read — the scan is wrong`);
    assert.deepEqual([...new Set(dangling)].sort(), [],
        'these citations resolve to nothing. Either the row was closed and its citations were not ' +
        'followed, or the id was mistyped:\n  ' + [...new Set(dangling)].join('\n  '));
});

test('no id is declared twice — an ambiguous citation is not a citation', () => {
    const all = [
        ...declaredIds(REGISTER, /\|\s*\*\*(VAL-[A-Z]+-\d{3})\*\*\s*\|/g),
        ...declaredIds(INDEX, /\|\s*\*\*(EXC-\d{3})\*\*\s*\|/g),
    ];
    const dupes = all.filter((id, i) => all.indexOf(id) !== i);
    assert.deepEqual([...new Set(dupes)], [],
        `declared more than once: ${[...new Set(dupes)].join(', ')}. Ids are never reused — a ` +
        'closed row keeps its id and moves to Closed.');
});

test('every doc is routed from ARCHITECTURE.md — the index cannot fall behind', () => {
    // `*.local.md` is GITIGNORED: a private log that must not ship. Routing it would point every reader of a fresh checkout
    // at a file that is not there.
    const mdFiles = readdirSync(new URL('./docs/', REPO_ROOT_URL))
        .filter(f => f.endsWith('.md') && !f.endsWith('.local.md') && !INDEX_EXEMPT.has(f));
    assert.ok(mdFiles.length > 15, `found only ${mdFiles.length} docs — the scan is wrong`);

    const missing = mdFiles.filter(f => !listed(INDEX, f));
    assert.deepEqual(missing, [],
        'these documents exist and the index does not mention them, so nothing sends a reader to ' +
        'them:\n  ' + missing.join('\n  '));
});

test('every roadmap Status leads with a word from the roadmap\'s own key', () => {
    // ARCHITECTURE.md §4: a ROADMAP.md entry's Status says where a PLAN stands, from that file's own key, READ from its
    // table row here so the two cannot drift. Detail after the word is fine ("Blocked on an owner decision").
    const roadmap = read('./docs/ROADMAP.md');
    const keyRow = roadmap.match(/^\| \*\*Status\*\* \| (.+?) \|[ \t]*$/m);
    assert.ok(keyRow, 'the roadmap has lost its Status key (How to read an entry)');
    const KEY = keyRow[1].split('·').map(w => w.trim()).filter(Boolean);
    assert.ok(KEY.length >= 4, `read only ${KEY.length} words from the key — the parse is wrong`);
    const statuses = [...roadmap.matchAll(/^\*\*Status:\*\*[ \t]*(.+)$/gm)].map(m => m[1]);
    assert.ok(statuses.length > 10, `found only ${statuses.length} Status lines — the scan is wrong`);
    const off = statuses.filter(s => !KEY.some(w => s.startsWith(w) && !/\w/.test(s.charAt(w.length))));
    assert.deepEqual(off, [],
        `these roadmap Status lines lead with a word outside the key (${KEY.join(' · ')}) — lead ` +
        'with one of those and put the detail after it:\n  ' + off.join('\n  '));
});

test('the index still carries its exceptions table and its vocabulary — guard the guard', () => {
    // Both are the point of the file. An index that lost either would still pass every test above,
    // because those only check that it NAMES things.
    assert.match(INDEX, /##\s*3\s*·\s*Current production exceptions/,
        'the EXC table is gone — that is the section that says what is actually deployed');
    for (const label of ['CURRENT', 'TEMPORARY', 'VALIDATION', 'DEFERRED']) {
        assert.ok(new RegExp(`\\*\\*${label}\\*\\*`).test(INDEX),
            `the status vocabulary no longer defines ${label}`);
    }
});


// ── AN API EXAMPLE IS A CLAIM ABOUT THE API ────────────────────────────────────────────────────

test('the roster-parse example obeys the week contract it illustrates', () => {
    // The example once gave a week ending on a Sunday over dates that did not end on it, and it is what a reader checks
    // their own answer against. Held to `buildWeekDates`, so it cannot drift from the builder.
    const require = createRequire(REPO_ROOT_URL);
    const { buildWeekDates } = require('./functions/roster-parse-helpers.js');

    const doc = read('./docs/UPLOADS_REFERENCE.md');
    const block = doc.match(/```json\n(\{[\s\S]*?"weekEnding"[\s\S]*?)\n```/);
    assert.ok(block, 'the parseRosterPDF response example has moved or lost its json fence');
    const example = JSON.parse(block[1]);

    assert.deepEqual(example.dates, buildWeekDates(example.weekEnding),
        'the example\u2019s dates are not the seven the builder produces for its own weekEnding');
    assert.equal(new Date(example.weekEnding + 'T12:00:00Z').getUTCDay(), 6,
        `weekEnding ${example.weekEnding} is not a Saturday`);
    for (const date of Object.keys(example.parsed?.[0]?.shifts || {})) {
        assert.ok(example.dates.includes(date), `${date} is not one of the week's own dates`);
    }
});

// ── CONTRACT 8: every rule file's `paths:` globs match files that exist ─────────────────────────
// A rule file loads only when a file its `paths:` names is opened, so a glob that names a file that has moved silently
// stops the rules loading. Four had.
test('every .claude/rules file names a paths: list, and every glob in it matches a file in the tree', () => {
    // The tracked files (`repoFiles` says what a copy with no git index reads instead).
    const tracked = repoFiles();
    const path = createRequire(REPO_ROOT_URL)('node:path');
    const dead = [];
    for (const f of readdirSync(new URL('./.claude/rules/', REPO_ROOT_URL)).filter(n => n.endsWith('.md'))) {
        const front = /^---\n([\s\S]*?)\n---/.exec(read(`./.claude/rules/${f}`))?.[1] ?? '';
        const globs = [...front.matchAll(/^\s*-\s*"([^"]+)"/gm)].map(m => m[1]);
        assert.ok(globs.length > 0, `${f} has no paths: globs, so it never loads`);
        for (const g of globs) if (!tracked.some(t => path.matchesGlob(t, g))) dead.push(`${f}: "${g}"`);
    }
    assert.deepEqual(dead, [], `globs that match nothing — the rules never load for them:\n${dead.join('\n')}`);
});

// …AND EVERY SERVER FILE AND RULES FILE LOADS ONE, OR IS LISTED AS NEEDING NONE (audit, 24 Dec 2026): the file that decides
// who is a leaver, and the admin gate itself, opened with no rule file at all.
const NO_AREA_RULES = ['caught', 'doc-link-rotation', 'doc-url-core', 'huddle-retention', 'london-clock', 'region'];
test('every functions/ module and both security rules files load an area rule file, or are listed as needing none', () => {
    const path = createRequire(REPO_ROOT_URL)('node:path');
    const globs = readdirSync(new URL('./.claude/rules/', REPO_ROOT_URL)).filter(n => n.endsWith('.md'))
        .flatMap(f => [...(/^---\n([\s\S]*?)\n---/.exec(read(`./.claude/rules/${f}`))?.[1] ?? '').matchAll(/^\s*-\s*"([^"]+)"/gm)].map(m => m[1]));
    const bare = repoFiles().filter(f => /^functions\/[^/]+\.js$|^(?:firestore|storage)\.rules$/.test(f)).filter(f => !globs.some(g => path.matchesGlob(f, g)));
    assert.deepEqual(bare.sort(), NO_AREA_RULES.map(n => `functions/${n}.js`), 'give it a line in the `paths:` of the rule file for its area (.claude/rules), or list it here');
});

// ── CONTRACT 9: every `X.md → "Heading"` pointer lands on text that exists ──────────────────────
//
// Comments, tests, rule files and documents cite a section by its words, and a section moved without its stub strands a
// reader — in a SERVED file, which cannot be edited without a version bump. So every quoted pointer must name a markdown
// file that exists and quote words it contains (a heading, a bold rule, a table cell). A section that leaves a live
// document either stays as a one-line stub under the same heading or has every pointer to it updated.
// `git show <sha>:path → "…"` names an old commit, so it is not checked; nor are pointers INSIDE a record of the past.

/** Files whose own pointers are not checked: records of the past, and this file's examples. */
const POINTERS_AS_WRITTEN = /^docs\/archive\/|(?:^|\/)HISTORY\.md$|^test\/doc-parity\.test\.mjs$/;

/**
 * A record DELETED from a folder whose own files still cite it by name, with the README that says where git keeps
 * it. Only that folder's files may, and only while the README names the commit.
 */
const IN_GIT = [{ folder: 'docs/links-26/', name: 'HISTORY.md', saidIn: 'docs/links-26/README.md' }];
const keptInGit = (/** @type {string} */ from, /** @type {string} */ name) => IN_GIT.some(g =>
    g.name === name && from.startsWith(g.folder) && new RegExp(`git show [0-9a-f]{7,40}:${g.folder}${name}`).test(read(g.saidIn)));

/** Text compared the way a reader would: no markdown emphasis, one kind of quote, one space. */
const pointerText = (/** @type {string} */ s) => s
    .replace(/^[ \t]*(?:>|\/\/|\*(?!\*)|#)[ \t]?/gm, ' ')
    .replace(/[`*_]/g, '')
    .replace(/[‘’“”"]/g, "'")
    .replace(/\s+/g, ' ')
    .trim().toLowerCase();

/** What the app serves: a root page, script or stylesheet, the rules, and the Cloud Functions. */
const SERVED = /^(?:[^/]+\.(?:m?js|html|css)|(?:firestore|storage)\.rules|functions\/.+)$/;

/** `name.md → "quoted words"`, the form every pointer in this repository takes. */
const POINTER = /([A-Za-z0-9_./-]+\.md)`?\*{0,2}\s*(?:→|->)\s*\*{0,2}"([^"\n]{2,160})"/g;

/** Every quoted pointer in `text`, as { file, quote }, leaving out the ones into git history. */
function pointersIn(/** @type {string} */ text) {
    const out = [];
    for (const m of text.matchAll(POINTER)) {
        if (/git show\s+[0-9a-f]{7,40}:$/.test(text.slice(Math.max(0, m.index - 60), m.index))) continue;
        out.push({ file: m[1], quote: m[2].replace(/(?:…|\.\.\.)\s*$/, '') });
    }
    return out;
}

test('every X.md → "Heading" pointer names words that file still holds — live or archived', () => {
    const tracked = repoFiles({ untracked: true });
    /** @type {Map<string, string[]>} every markdown file, by the name a pointer uses */
    const byName = new Map();
    for (const f of tracked.filter(t => t.endsWith('.md'))) {
        const name = f.slice(f.lastIndexOf('/') + 1);
        byName.set(name, [...(byName.get(name) ?? []), f]);
    }
    assert.ok(byName.has('LATENCY.md') && (byName.get('README.md') ?? []).length > 2,
        'LATENCY.md, or the folders\' READMEs, are not found — the scan is wrong');
    /** @type {Map<string, string>} */ const contents = new Map();
    const holds = (/** @type {string} */ f) => {
        if (!contents.has(f)) contents.set(f, pointerText(read(f)));
        return /** @type {string} */ (contents.get(f));
    };
    let seen = 0;
    /** @type {string[]} */ const dangling = [];
    for (const f of tracked.filter(t => /\.(?:md|m?js|html|css|rules|ya?ml|json)$|^githooks\//.test(t) && !POINTERS_AS_WRITTEN.test(t))) {
        for (const { file, quote } of pointersIn(read(f))) {
            seen++;
            const name = file.slice(file.lastIndexOf('/') + 1);
            const homes = byName.get(name) ?? [];
            if (!homes.length && keptInGit(f, name)) continue;
            if (!homes.length) { dangling.push(`${f}: ${file} → "${quote}" — no such document`); continue; }
            // A SERVED file must land on a LIVE document: it cannot be re-pointed without a version bump, and the
            // archive is not the authority, so a section it cites keeps a stub under its heading when it moves.
            const allowed = SERVED.test(f) ? homes.filter(h => !h.startsWith('docs/archive/')) : homes;
            if (!allowed.some(h => holds(h).includes(pointerText(quote)))) dangling.push(`${f}: ${file} → "${quote}"` + (allowed.length < homes.length ? ' (a served file: only a live document counts)' : ''));
        }
    }
    assert.ok(seen > 200, `only ${seen} pointers found — the pointer pattern has stopped matching`);
    assert.deepEqual(dangling, [],
        'these pointers name words their document no longer holds. If the section moved to docs/archive/, leave a ' +
        'one-line stub under the same heading in the live document (a SERVED file cannot be edited without a bump) ' +
        'or point the citation at the archive:\n  ' + dangling.join('\n  '));
});

test('the pointer reader finds what it is meant to, and skips git history — guard the guard', () => {
    assert.deepEqual(pointersIn('see `DECISIONS.md` → "No build step".'), [{ file: 'DECISIONS.md', quote: 'No build step' }]);
    assert.deepEqual(pointersIn('css-tokens.md → "A grid track is only as narrow…"'), [{ file: 'css-tokens.md', quote: 'A grid track is only as narrow' }]);
    assert.deepEqual(pointersIn('`git show 28b217d0:docs/ROADMAP_HISTORY.md` → "Removed features"'), []);
    assert.ok(SERVED.test('calendar-access-core.js') && SERVED.test('functions/doc-url-core.js') && SERVED.test('firestore.rules'));
    assert.ok(!SERVED.test('test/doc-parity.test.mjs') && !SERVED.test('docs/DECISIONS.md') && !SERVED.test('e2e/a.spec.js'));
    assert.deepEqual(pointersIn('`git show\n  28b217d0:docs/ROADMAP_HISTORY.md` → "Removed features"'), []);
    assert.equal(pointerText("No 'sign out everywhere'"), pointerText('No "sign out everywhere"'));
    assert.ok(pointerText('## **The `provisional` paint**\n> retired').includes(pointerText('The provisional paint retired')));
});

// ── CONTRACT 10: every file a routed document names in backticks exists ────────────────────────────
//
// A split or a renamed document leaves a sentence that reads perfectly and sends the reader to a file that is not there.
// The routed documents are the ones a session or a reviewer starts from (the top level, docs/ itself, .claude/); a
// project's own folder under docs/ keeps working notes whose inputs are deliberately not here.
//
// Not a problem: a name whose line, or the line before it, says it has gone (`HISTORICAL`, plus "absorbed" and
// "archive"); a template (`<name>`, `YYYY`); one gitignored by the `*.local.*` convention; another party's
// (`OTHERS_FILES`). A glob must match a file, and in "calendar-renderer/-swipe.js" each name must exist.

/** Files that belong to somebody else, named to say where something comes from. Never one of ours: if a name
 *  of ours would need adding here, the document is wrong. */
const OTHERS_FILES = new Set([
    'firebase-auth.js',          // the Firebase Auth SDK's own script, named as it appears in a stack trace
    '/rst/faqs.html',            // pages on the railway staff travel site, cited as a guide's source
    '/rst/europe-and-fip.html',
]);
const NAMED_FILE = /`(\.{0,2}\/?[\w*{}<>./-]*[\w*}>]\.(?:m?js|css|html|md|json|rules|ya?ml|webp|png|svg|woff2|txt|sh|pdf))`/g;
const GONE_FILE = new RegExp(`${HISTORICAL.source}|absorbed|archive`, 'i');

/**
 * The files a document names that are not in the tree.
 * @param {string} doc  its path, for relative names
 * @param {string} text
 * @param {string[]} tracked  every file in the tree
 * @returns {{ named: number, missing: string[] }}
 */
function namedFilesMissing(doc, text, tracked) {
    const path = createRequire(REPO_ROOT_URL)('node:path');
    const bases = new Set(tracked.map(f => f.slice(f.lastIndexOf('/') + 1)));
    const exists = (/** @type {string} */ t) => t.includes('*') ? tracked.some(f => path.matchesGlob(f, t) || path.matchesGlob(f, `**/${t}`))
        : t.includes('/') ? tracked.includes(t) || tracked.some(f => f.endsWith(`/${t}`)) : bases.has(t);
    let named = 0;
    /** @type {string[]} */ const missing = [];
    const lines = text.split('\n');
    lines.forEach((line, i) => {
        for (const [, token] of line.matchAll(NAMED_FILE)) {
            named++;
            if (OTHERS_FILES.has(token) || /\{[^}]*\}|<[^>]*>|YYYY/.test(token) || /\.local\.\w+$/.test(token)) continue;
            let t = token.startsWith('../') ? path.posix.normalize(path.posix.join(path.posix.dirname(doc), token)) : token.replace(/^\.?\//, '');
            // "calendar-renderer/-swipe.js": the first name, then each "-x" on the stem before its last hyphen.
            const parts = t.split('/-');
            const ext = t.slice(t.lastIndexOf('.'));
            const stem = parts[0].slice(0, parts[0].lastIndexOf('-') + 1);
            const each = parts.length > 1 ? [parts[0] + (parts[0].endsWith(ext) ? '' : ext), ...parts.slice(1).map(p => stem + (p.endsWith(ext) ? p : p + ext))] : [t];
            if (each.every(exists)) continue;
            // Judged on the sentence, the names masked: "trains-gone.js" says nothing has gone.
            if (GONE_FILE.test(`${lines[i - 1] ?? ''} ${line}`.replace(/`[^`]*`/g, '`x`'))) continue;
            missing.push(`${doc}:${i + 1}: \`${token}\``);
        }
    });
    return { named, missing };
}

test('every file a routed document names in backticks exists', () => {
    const tracked = repoFiles({ untracked: true });
    const routed = tracked.filter(f => f.endsWith('.md') && !f.endsWith('.local.md')
        && (!f.includes('/') || /^docs\/[^/]+$/.test(f) || (f.startsWith('.claude/') && !f.startsWith('.claude/worktrees/'))));
    assert.ok(routed.length > 30 && routed.includes('CLAUDE.md') && routed.includes('.claude/rules/pwa.md'), `only ${routed.length} routed documents found — the scan is wrong`);
    let named = 0;
    /** @type {string[]} */ const missing = [];
    for (const doc of routed) {
        const r = namedFilesMissing(doc, read(`./${doc}`), tracked);
        named += r.named;
        missing.push(...r.missing);
    }
    assert.ok(named > 1500, `only ${named} file names read — the pattern has stopped matching`);
    assert.deepEqual(missing, [], 'these documents name files that are not in the tree. Re-point each to the file that now ' +
        'holds it, or say on the line that it has gone:\n  ' + missing.join('\n  '));
});

test('the file-name reader catches a missing file and passes the forms that are not — guard the guard', () => {
    const tracked = ['calendar-renderer.js', 'calendar-swipe.js', 'index-base.css', 'docs/DECISIONS.md', 'functions/index.js'];
    const miss = (/** @type {string} */ s) => namedFilesMissing('docs/X.md', s, tracked).missing.length;
    assert.equal(miss('see `trains-gone.js` for the rule'), 1);
    assert.equal(miss('see `functions/nope.js`'), 1);
    assert.equal(miss('`calendar-renderer/-nope.js` draws it'), 1);
    assert.equal(miss('`index-*.css` and `nope-*.css`'), 1);
    assert.equal(miss('`calendar-renderer/-swipe.js`, `index-*.css`, `DECISIONS.md`, `functions/index.js`, `./calendar-swipe.js`'), 0);
    assert.equal(miss('this file absorbed `OLD_PLAN.md` on 26 November'), 0);
    assert.equal(miss('`huddles/YYYY-MM-DD-{uploadId}.pdf` and `payslip-actuals.local.js` and `firebase-auth.js`'), 0);
    assert.equal(miss('`../DECISIONS.md`'), 0);
});
