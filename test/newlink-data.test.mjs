// @ts-check
// @lane hygiene
/**
 * newlink-data.test.mjs — the new link page says what the pack said at the vote.
 * Run: node scripts/run-tests.mjs test/newlink-data.test.mjs   (part of `npm run test:hygiene`)
 *
 * `newlink-data.js` is a RECORD, frozen at the vote: generated from the pack's figures by
 * docs/links-26/tooling/newlink-data.mjs, and never recomputed by the app, so no change to today's rosters or rates may
 * move it. The first test pins it by its digest: any change to the record (a figure, a sentence, a pack file) fails there and
 * names how to make it on purpose. The rest are what a record made again must still be, for the page that reads it.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COLUMNS, DIFFERS, DIFFER_RULE, PERSONAS, NOTES, PACK } from '../newlink-data.js';
import { PROPOSALS, proposalDisplayName, ROTATING_LINES } from '../newlink-proposals.js';
import { assessFatigue } from '../docs/links-26/maths/link-designer-fatigue.js';

const REPO_ROOT_URL = new URL('../', import.meta.url);

// fileURLToPath, never `.pathname`: a checkout whose path holds a space reads as %20 and the generator is not found
const here = (/** @type {string} */ f) => fileURLToPath(new URL(f, REPO_ROOT_URL));

// The digest of every export, as frozen at the vote. Change it only with the record itself, on purpose: regenerate with
// `node docs/links-26/tooling/newlink-data.mjs` (its inputs from the app are frozen in frozen-inputs.json beside it).
const FROZEN_DIGEST = 'bfff20c8f3a6174a05bbcdb6baa616925b6c1b8d3edb2dc9100fc0e832d26190';

test('newlink-data.js is the record frozen at the vote, unchanged', () => {
    const digest = createHash('sha256').update(JSON.stringify({ COLUMNS, DIFFERS, DIFFER_RULE, PERSONAS, NOTES, PACK })).digest('hex');
    assert.equal(digest, FROZEN_DIGEST, 'newlink-data.js is a record of what was voted on, and its data have changed. If that '
        + 'was meant, regenerate it with docs/links-26/tooling/newlink-data.mjs and put the new digest here in the same commit');
});

test('its columns are today and the built-in proposals, A to Z', () => {
    const names = PROPOSALS.map(proposalDisplayName);
    assert.deepEqual([...COLUMNS], ['Today', ...[...names].sort((a, b) => a.localeCompare(b, 'en-GB'))]);
});

test('six ways of working, each a sentence and rows of one figure per column', () => {
    assert.equal(PERSONAS.length, 6);
    assert.equal(new Set(PERSONAS.map(p => p.id)).size, 6, 'persona ids are unique (they become element ids)');
    for (const p of PERSONAS) {
        assert.match(p.who, /^…/, `${p.id}: "who" finishes the sentence "What it means if you…"`);
        assert.ok(p.gist.length > 20 && p.icon && p.chip, `${p.id}: a sentence, an emoji and a label`);
        assert.ok(p.rows.length >= 2, `${p.id}: has figures`);
        for (const r of p.rows) {
            assert.equal(r.cells.length, COLUMNS.length, `${p.id} / ${r.label}: one figure per column`);
            assert.ok(r.cells.every(c => c.text.trim()), `${p.id} / ${r.label}: no empty figure`);
        }
    }
});

test('a figure counted cover weeks aside says so wherever a sentence quotes it', () => {
    // The set shifts' figures leave the cover weeks out, because where a cover week's shifts fall is the roster clerk's to
    // decide, and a bare figure is kindest to whichever design a badly placed cover week hurts most.
    const QUOTES = /days (at work )?in a row|between shifts|fatigue warning|weeks of earlies|runs of earlies/;
    const SAYS = /cover weeks? aside|not counting cover weeks|set shifts|cover week falls badly|however a cover week falls/i;
    // Sentence by sentence: one sentence's basis must not stand in for the next one's.
    const lines = DIFFERS.flatMap(d => [...d.better, ...d.worse])
        .flatMap(s => s.replace(/\u00a0/g, ' ').split(/(?<=\.)\s+(?=[A-Z])/)).filter(s => QUOTES.test(s));
    assert.ok(lines.length >= 3, `premise: the page's sentences quote the set shifts' figures (found ${lines.length})`);
    for (const s of lines) assert.match(s, SAYS, `"${s}" quotes a figure counted cover weeks aside, and does not say so`);
});

test('nothing in it names a recommendation (owner decision)', () => {
    assert.doesNotMatch(JSON.stringify({ COLUMNS, DIFFERS, DIFFER_RULE, PERSONAS, NOTES, PACK }), /recommend/i);
});

test('where they differ: each of the three, with something better AND something worse, and a rule that is not a score', () => {
    // Only good news, or only bad, would read as a ranking.
    assert.deepEqual(DIFFERS.map(d => d.design), COLUMNS.slice(1), 'the shortlist, A to Z, each once');
    for (const d of DIFFERS) {
        assert.ok(d.better.length >= 1 && d.worse.length >= 1, `${d.design}: something better AND something worse`);
        for (const s of [...d.better, ...d.worse]) assert.ok(s.trim().length > 20 && /[.]$/.test(s), `${d.design}: "${s}" is a sentence`);
    }
    const rule = DIFFER_RULE.replace(/\u00a0/g, ' ');
    assert.match(rule, /more than \d+% better, or worse, than both of the others/, 'the rule names its margin');
    assert.match(rule, /not a score/, 'and says the number of points is not a score');
});

test('Links\' Design checks count what this page counts, for the same rotas', () => {
    // The page states each proposal's avoidable fatigue warnings "if a cover week falls badly", the 55-hour week among them:
    // every count stated here must be Link Designer's, or one rota has two.
    const nb = (/** @type {string} */ s) => s.replace(/\u00a0/g, ' ');
    let stated = 0;
    for (const d of DIFFERS) {
        const p = PROPOSALS.find(x => proposalDisplayName(x) === d.design);
        assert.ok(p, `${d.design} is a built-in proposal`);
        const fat = assessFatigue(p.patterns, ROTATING_LINES);
        const row55 = fat.results.find(r => r.title.includes('55 hours'));
        for (const line of [...d.better, ...d.worse].map(nb)) {
            const most = /avoidable fatigue warnings \((\d+)\)/.exec(line);
            if (most) { stated++; assert.equal(fat.present, +most[1], `${d.design}: this page says ${most[1]}, Link Designer's Design checks ${fat.present}`); }
            if (/no avoidable fatigue warnings/.test(line) && /however a cover week falls/i.test(line)) {
                stated++; assert.equal(fat.present, 0, `${d.design}: this page says none however a cover week falls, Link Designer's Design checks ${fat.present}`);
            }
            if (/never more than 55 hours in any seven days/.test(line)) {
                stated++; assert.equal(row55?.status, 'clear', `${d.design}: this page says never more than 55 hours, Link Designer's row says ${row55?.value}`);
            }
        }
    }
    assert.ok(stated >= 2, `premise: this page states a cover week's worst for at least two designs (found ${stated})`);
});

test('every pack file is a PDF the repository holds, under docs/links-26', () => {
    assert.ok(PACK.length >= 4);
    for (const f of PACK) {
        // up to two folders deep, and no segment that could climb out: letters, digits, hyphens or underscores
        assert.match(f.path, /^[\w-]+(\/[\w-]+){0,2}\.pdf$/, `${f.path}: a relative path, no climbing out of docs/links-26`);
        assert.ok(existsSync(here(`./docs/links-26/${f.path}`)), `${f.path} is not in docs/links-26`);
        assert.ok(f.pages > 0, `${f.path}: its pages are counted`);
    }
    // What a colleague is handed and nothing more: not the two-page shortlist sheet, the managers' deck or the What it means
    // sheet. The one-page comparison is on it, by the owner's word.
    assert.ok(PACK.every(f => !/(^|\/)links-26-shortlist\.pdf$|for-managers|what-it-means/.test(f.path)), 'the pack the page offers is the colleague pack');
});

test('the files card names presentations only while the pack lists one, and the comparison is on the pack', () => {
    // newlink.html's hint is typed; the list beneath it is generated.
    const html = readFileSync(here('./newlink.html'), 'utf8');
    const hint = html.match(/id="nlPackToggleHeader"[\s\S]*?<span class="hint">([^<]*)<\/span>/)?.[1];
    assert.ok(hint, 'the full pack card keeps its hint');
    const decks = PACK.some(f => f.path.startsWith('presentations/'));
    assert.equal(/presentation/i.test(hint), decks,
        `the hint "${hint}" ${decks ? 'leaves out the presentations the list holds' : 'promises presentations the list does not hold'}`);
    // The page offers the comparison with the record of the three, so the files card's hint does not name it.
    const glance = PACK.filter(f => f.path === 'links-26-shortlist-at-a-glance.pdf');
    assert.equal(glance.length, 1, 'the shortlist at a glance is on the pack list, once');
    assert.equal(glance[0].design, null, 'for all three, not under one design');
    assert.equal(glance[0].pages, 1, 'it is one page');
    assert.doesNotMatch(hint, /comparison/i, 'the files card promises a comparison it does not hold');
});

test('no script here redraws the pack that was voted on (the whole-app check, 27 Dec 2026)', () => {
    // The README said the sheets could not be redrawn, and five of these scripts redrew them: given a browser, each wrote a new
    // PDF, dated that day, over the one staff were handed, two of them the originals of files the app serves; the presentations'
    // scripts rewrote theirs. Each now stops at record.mjs / record.py before it reads anything. RUN, not read: a stop that is
    // imported too late, or only for some arguments, is no stop. The names come from the folder, so a new one is covered. But
    // each is READ first, and not run unless the stop is its first line of code, and the two stops themselves are run before
    // the scripts that lean on them: a test that failed by redrawing the record would be the fault it is here to catch.
    const dir = here('./docs/links-26/tooling/');
    const all = readdirSync(dir);
    const sheets = all.filter(f => /-sheet\.mjs$/.test(f)), decks = all.filter(f => /^deck-.*\.py$|-decks\.py$/.test(f));
    assert.ok(sheets.length >= 5 && decks.length >= 5, `premise: the scripts are there (${sheets.length} sheets', ${decks.length} presentations')`);
    for (const f of [...sheets, 'supplied.mjs', ...decks]) {
        const first = readFileSync(dir + f, 'utf8').split('\n').find(l => l.trim() && !/^(\/\/|#)/.test(l)) ?? '';
        assert.match(first, f.endsWith('.py') ? /^if __name__ == '__main__': import record\b/ : /^import '\.\/record\.mjs';/, `${f} does not stop before anything else: add the line its neighbours have`);
    }
    const python = ['python3', 'python'].find(c => spawnSync(c, ['--version']).status === 0);   // absent on some machines: the rest still runs
    const runs = [...['record.mjs', ...sheets, 'supplied.mjs', 'regenerate.mjs'].map(f => [process.execPath, f]), ...(python ? ['record.py', ...decks, 'pack.py'].map(f => [python, f]) : [])];
    for (const [command, file] of runs) {
        const r = spawnSync(command, [file], { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
        assert.equal(r.status, 1, `${file} ran on (status ${r.status}): ${r.stdout}${r.stderr}`);
        assert.equal(r.stdout, '', `${file} did something before it stopped`);
        assert.match(r.stderr, /^[\w.-]+: [^\n]*\bvote\b[^\n]*"Rebuilding the pack"/, `${file} stopped without saying why: ${r.stderr.slice(0, 300)}`);
    }
});
