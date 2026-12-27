#!/usr/bin/env node
// @ts-check
// break-report.mjs — WHICH TESTS CATCH WHICH DELIBERATE FAULT, for one script or several.
//
// WHY THIS EXISTS
//
// The tests are about twice the app's lines, and a line count cannot say which of them protect anything (test audit,
// 25 Dec 2026). This can: it makes every simple fault a script can hold (scripts/break-mutants.mjs), one at a time,
// runs the script's own tests on each, and records which TESTS failed. So a test earns its place by catching a fault
// no other test catches, a change to the tests is judged by `--compare`, and a fault nothing catches is a thin spot
// with a line number. scripts/mutation-sweep.mjs asks the other question — does the hand-picked WIRING list still
// hold — weekly; this one is run by a person, before and after they reshape tests.
//
// WHAT IT REFUSES
//
//   · THE WORKING TREE IS NEVER EDITED. Each worker has its own COPY of the repository outside it, and a fault is
//     written into the copy. So faults run in parallel, an interrupted run leaves the tree as it was, and a test that
//     reads its script's SOURCE (a source guard) sees the fault as surely as one that runs it.
//   · A TEST FILE THAT FAILS UNCHANGED IS NO WITNESS. Every file is run once on the unchanged copy: one of the script's
//     own that fails there stops the run, and another test file that fails there is left out, by name.
//   · A FILE THAT BREAKS AS A WHOLE STILL COUNTS, APART. A fault that stops a test file loading, or hangs it, is caught
//     — but by no test in particular, so it argues for keeping none of them. It is recorded under `whole`.
//   · `--compare` FAILS ON ANY FAULT LOST, not on a lower score: a run that catches two new faults and loses one has
//     still stopped catching something, and says which.
//   · ONE RUN AT A TIME ON A MACHINE. A test run that outlasts ten times its honest length is taken for a fault that
//     never ends, and on a machine busy with a second run an honest one can take that long.
//
// WHAT "CAUGHT BY NOTHING" DOES NOT MEAN — it is a lead, never a finding (the first eight rule files read, 25 Dec 2026)
//
//   · `--elsewhere` ASKS ONLY THE TEST FILES THAT NAME THE SCRIPT. A rule reached through another module is tested
//     where that module is: the Sunday line of `isWorkingDate` (al-entitlement.js) read as unguarded, and deleting it
//     fails a dozen tests in test/admin-overrides.test.mjs, which never names that file.
//   · IT RUNS IN THE MACHINE'S TIME ZONE. A fault only a clock change shows (the week rotation counted with `floor`
//     for `round`) passes in UTC and fails in London.
//   · MANY CHANGE NOTHING A PERSON COULD SEE: a guard no caller reaches, a bound no navigable year meets.
//   So try each one with scripts/mutate.mjs against the tests of the pages that USE the rule before writing a test.
//
// USE
//
//   npm run test:break -- paycalc-calc.js                    # its own tests: test/paycalc-calc.test.mjs
//   npm run test:break -- override-utils.js --elsewhere      # and, for what those miss, every other file naming it
//   npm run test:break -- override-utils.js --others test/a.test.mjs,test/b.test.mjs   # …or only the files named
//   npm run test:break -- override-utils.js --elsewhere --from test-results/break-report --out /tmp/wider
//                                # the same question without the wait: what the earlier report's own tests said is taken as read
//   npm run test:break -- al-contract.js --tests test/al-contract.test.mjs,test/al-entitlement.test.mjs
//   npm run test:break -- paycalc-calc.js --compare <a folder of earlier results>
//   … --out <folder> (default test-results/break-report) · --jobs 4 · --classes logic,guard · --max 100
//   … --list (the faults, and nothing run) · --missed (print each fault nothing caught)
//
// It needs `npm ci` (acorn reads the script) and takes minutes for one script. The numbers it prints are measurements
// of THIS list of faults: a test that catches none of them may still guard a figure in a table or a line of wiring.

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAULT_CLASSES, applyFault, enoughTests, faultsOf, lostFaults, spread } from './break-mutants.mjs';
import { repoFiles } from './repo-files.mjs';
import { laneTags, testFiles } from './test-lanes.mjs';

/** @typedef {import('./break-mutants.mjs').Fault} Fault */
/** @typedef {{ id: string, file: string, line: number, name: string }} Case one test, by where it is written */
/** @typedef {Fault & { status: 'own' | 'elsewhere' | 'missed', by: string[], whole: string[], elsewhere: string[] }} Verdict
 *  `by`: its own tests that failed; `whole`: its own test files that failed with no test to name; `elsewhere`: asked only
 *  of a fault its own tests missed — the tests of other files that failed (a file's name, where it failed as a whole). */
/** @typedef {{ script: string, sha: string, tests: string[], cases: Case[], faults: Verdict[] }} Report `sha`: the script's text, hashed */

const argv = process.argv.slice(2);
const VALUED = ['--tests', '--others', '--from', '--out', '--compare', '--jobs', '--classes', '--max', '--root'];
const FLAGS = ['--elsewhere', '--list', '--missed'];
const scripts = argv.filter((a, i) => !a.startsWith('--') && !VALUED.includes(argv[i - 1]));
const unknown = argv.filter(a => a.startsWith('--') && !VALUED.includes(a) && !FLAGS.includes(a));
const value = (/** @type {string} */ name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
if (unknown.length || !scripts.length) {
    console.error(unknown.length ? `break-report: unknown argument ${unknown.join(' ')}` : 'break-report: name at least one script, e.g. paycalc-calc.js');
    console.error('  use: <script.js …> [--tests a,b] [--elsewhere | --others a,b] [--from folder] [--compare folder] [--out folder] [--jobs n] [--classes logic,guard,pattern,statement,text] [--max n] [--list] [--missed]');
    process.exit(2);
}

const { parse } = await import('acorn').catch(() => { console.error('break-report: acorn is not installed — run npm ci first'); process.exit(2); });
const ROOT = resolve(value('--root') ?? fileURLToPath(new URL('../', import.meta.url)));
const OUT = resolve(ROOT, value('--out') ?? 'test-results/break-report');
const JOBS = Math.max(1, Number(value('--jobs')) || Math.min(4, availableParallelism()));
const CLASSES = (value('--classes') ?? FAULT_CLASSES.join(',')).split(',');
const MAX = Number(value('--max')) || 0;
const ELSEWHERE = argv.includes('--elsewhere') || Boolean(value('--others'));
const badClass = CLASSES.filter(c => !FAULT_CLASSES.includes(/** @type {any} */ (c)));
if (badClass.length) { console.error(`break-report: no fault class "${badClass.join(', ')}" — the classes are ${FAULT_CLASSES.join(', ')}`); process.exit(2); }
if (value('--compare') && resolve(ROOT, /** @type {string} */ (value('--compare'))) === OUT) { console.error('break-report: --compare names the folder this run writes to — it would be compared with itself; give --out another folder'); process.exit(2); }
if (value('--tests') && scripts.length > 1) { console.error('break-report: --tests names ONE script\'s tests — run one script at a time with it'); process.exit(2); }

// The reporter each test run prints through: one JSON line per TEST (never a suite), with the line it is written on.
const REPORTER = `export default async function* (source) {
    for await (const e of source) {
        if (e.type !== 'test:pass' && e.type !== 'test:fail') continue;
        const d = e.data;
        if (d.details?.type === 'suite' || d.skip !== undefined || d.todo !== undefined) continue;
        yield JSON.stringify({ ok: e.type === 'test:pass', name: d.name, line: d.line ?? 0, file: d.file ?? '' }) + '\\n';
    }
}
`;

// Without NODE_TEST_CONTEXT: run from inside a test (this script's own), a `node --test` that inherits it reports
// to its parent in the runner's private format, and this would read no tests at all.
/** @type {NodeJS.ProcessEnv} */ const CHILD_ENV = { ...process.env, NODE_NO_WARNINGS: '1' };
delete CHILD_ENV.NODE_TEST_CONTEXT;

/** @type {Set<import('node:child_process').ChildProcess>} every test run still going */
const live = new Set();
/** @param {import('node:child_process').ChildProcess} child */
function killGroup(child) {
    try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

/** The flags a test file's lane runs it with (package.json's test scripts). @param {string} file `test/…` */
function nodeFlags(file) {
    const lanes = laneTags(readFileSync(join(ROOT, file), 'utf8'));
    if (lanes.includes('rules')) throw new Error(`${file} is in the rules lane, which needs the emulator — it cannot be a witness here`);
    return [...(lanes.includes('unit') || lanes.includes('payslip-local') ? ['--experimental-test-module-mocks'] : []),
        ...(lanes.includes('parse') ? ['--experimental-vm-modules'] : [])];
}

/**
 * One test file, run in one copy. @param {string} dir the copy @param {string} file @param {string} reporter @param {number} limitMs
 * @returns {Promise<{ code: number, timedOut: boolean, ms: number, cases: (Case & { ok: boolean })[] }>}
 */
function runFile(dir, file, reporter, limitMs) {
    return new Promise((done) => {
        const started = Date.now();
        // Its own process GROUP: `node --test` runs the file in a child of its own, and a fault that never ends
        // (a loop's step removed) would otherwise outlive the kill and spin for good.
        const child = spawn(process.execPath, [...nodeFlags(file), '--test', `--test-reporter=${reporter}`, '--test-reporter-destination=stdout', file],
            { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], detached: true, env: CHILD_ENV });
        live.add(child);
        let out = '', timedOut = false;
        const timer = setTimeout(() => { timedOut = true; killGroup(child); }, limitMs);
        child.stdout.on('data', (b) => { out += b; });
        child.on('close', (code) => {
            clearTimeout(timer);
            live.delete(child);
            /** @type {(Case & { ok: boolean })[]} */ const cases = [];
            /** @type {Map<string, number>} */ const seen = new Map();
            for (const l of out.split('\n')) {
                if (!l.startsWith('{')) continue;
                try {
                    const c = JSON.parse(l);
                    if (c.name === file || String(c.name).endsWith(`/${file}`)) continue;   // the file itself, when it did not load
                    const plain = `${file}:${c.line} ${c.name}`;
                    const nth = (seen.get(plain) ?? 0) + 1;   // a table of cases written on one line with one name: told apart by order
                    seen.set(plain, nth);
                    cases.push({ id: nth > 1 ? `${plain} #${nth}` : plain, file, line: c.line, name: c.name, ok: c.ok });
                } catch { /* not a line of ours */ }
            }
            done({ code: code ?? 1, timedOut, ms: Date.now() - started, cases });
        });
    });
}

/**
 * A copy of the repository's files in `dest`, with the installed packages linked in. Only a real file is copied: a second
 * working copy keeps `node_modules` as a LINK to the first one's, which git lists as a file (the ignore rule names a
 * folder) and which cannot be copied as one. The loop below links the packages in either way. @param {string} dest
 */
function copyTree(dest) {
    for (const f of repoFiles(ROOT, { untracked: true })) {
        if (!lstatSync(join(ROOT, f)).isFile()) continue;
        const to = join(dest, f);
        mkdirSync(dirname(to), { recursive: true });
        copyFileSync(join(ROOT, f), to);
    }
    for (const mods of ['node_modules', 'functions/node_modules']) {
        if (existsSync(join(ROOT, mods)) && existsSync(join(dest, dirname(mods)))) symlinkSync(join(ROOT, mods), join(dest, mods), 'dir');
    }
}

/** Every other Node test file that names `script`, the way an import or a source read would. @param {string} script @param {string[]} own */
function otherFilesNaming(script, own) {
    const base = script.split('/').pop() ?? script;
    return testFiles(ROOT).filter(f => !own.includes(f)).filter((f) => {
        const src = readFileSync(join(ROOT, f), 'utf8');
        return !laneTags(src).some(l => l === 'rules' || l === 'payslip-local') && new RegExp(`[/'"\`]${base.replace(/[.]/g, '[.]')}['"\`]`).test(src);
    });
}

/** @param {Verdict[]} faults @param {Case[]} cases */
function summarise(faults, cases) {
    /** @type {Map<string, Set<string>>} */ const caughtBy = new Map(cases.map(c => [c.id, new Set()]));
    for (const f of faults) for (const id of f.by) caughtBy.get(id)?.add(f.id);
    const reacting = [...caughtBy.values()].filter(s => s.size).length;
    const count = (/** @type {(f: Verdict) => boolean} */ is) => faults.filter(is).length;
    return { made: faults.length, own: count(f => f.status === 'own'), elsewhere: count(f => f.status === 'elsewhere'), missed: count(f => f.status === 'missed'),
        whole: count(f => f.status === 'own' && !f.by.length), tests: cases.length, reacting, enough: enoughTests(caughtBy).length };
}

/** @param {string} script @param {string} base the scratch folder @param {string[]} copies @param {string} reporter @returns {Promise<Report>} */
async function reportOn(script, base, copies, reporter) {
    if (!existsSync(join(ROOT, script))) throw new Error(`no such script: ${script}`);
    const own = value('--tests')?.split(',') ?? [`test/${(script.split('/').pop() ?? script).replace(/[.]m?js$/, '')}.test.mjs`];
    for (const f of own) if (!existsSync(join(ROOT, f))) throw new Error(`${script}: no test file ${f} — name its tests with --tests`);
    const source = readFileSync(join(ROOT, script), 'utf8');
    const faults = spread(faultsOf(source, parse).filter(f => CLASSES.includes(f.cls)), MAX);
    if (argv.includes('--list')) {
        for (const f of faults) console.log(`${script}:${f.id}   ${f.text}`);
        return { script, sha: '', tests: own, cases: [], faults: [] };
    }

    // Unchanged first: who is a witness, and how long an honest run takes.
    /** @type {Case[]} */ const cases = [];
    /** @type {Record<string, number>} */ const limit = {};
    for (const f of own) {
        const r = await runFile(copies[0], f, reporter, 120_000);
        const failed = r.cases.filter(c => !c.ok);
        if (r.code !== 0 || failed.length || !r.cases.length) {
            throw new Error(`${f} does not pass on the UNCHANGED copy (exit ${r.code}, ${r.cases.length} tests, ${failed.length} failing${failed[0] ? `: ${failed[0].name}` : ''}) — it can say nothing about a fault`);
        }
        limit[f] = Math.max(30_000, r.ms * 10);
        cases.push(...r.cases.map(({ id, file, line, name }) => ({ id, file, line, name })));
    }
    /** @type {string[]} */ const others = [];
    if (ELSEWHERE) {
        for (const f of value('--others')?.split(',').filter(x => !own.includes(x)) ?? otherFilesNaming(script, own)) {
            if (!existsSync(join(ROOT, f))) throw new Error(`${script}: no test file ${f}`);
            const r = await runFile(copies[0], f, reporter, 120_000);
            if (r.code === 0 && r.cases.length && r.cases.every(c => c.ok)) { others.push(f); limit[f] = Math.max(30_000, r.ms * 10); }
            else console.log(`  left out, it fails unchanged: ${f}`);
        }
    }
    const known = new Set(cases.map(c => c.id));
    // --from: an earlier report of THIS text against THESE tests has already asked them; only what they missed is tried again.
    /** @type {Map<string, Verdict> | null} */ let asked = null;
    if (value('--from')) {
        const file = join(resolve(ROOT, /** @type {string} */ (value('--from'))), `${script.replaceAll('/', '__')}.json`);
        if (!existsSync(file)) throw new Error(`${script}: --from has no report of it: ${file}`);
        const was = /** @type {Report} */ (JSON.parse(readFileSync(file, 'utf8')));
        if (was.sha !== createHash('sha256').update(source).digest('hex') || was.tests.join() !== own.join() || was.cases.map(c => c.id).join() !== cases.map(c => c.id).join()) {
            throw new Error(`${script}: the report in --from is of another text of it, or of other tests — it cannot be taken as read`);
        }
        asked = new Map(was.faults.map(f => [f.id, f]));
    }
    console.log(`${script}: ${faults.length} faults, against ${cases.length} tests in ${own.join(', ')}${others.length ? ` (then ${others.length} other files)` : ''}`);

    /** @type {Verdict[]} */ const verdicts = [];
    let next = 0, finished = 0;
    const worker = async (/** @type {string} */ dir) => {
        for (;;) {
            const fault = faults[next++];
            if (!fault) return;
            /** @type {Verdict} */ const v = { ...fault, status: 'missed', by: [], whole: [], elsewhere: [] };
            writeFileSync(join(dir, script), applyFault(source, fault));
            try {
                const before = asked?.get(fault.id);
                if (before) { v.by.push(...before.by); v.whole.push(...before.whole); }
                else for (const f of own) {
                    const r = await runFile(dir, f, reporter, limit[f]);
                    const failed = r.cases.filter(c => !c.ok && known.has(c.id)).map(c => c.id);
                    v.by.push(...failed);
                    if (!failed.length && (r.timedOut || r.code !== 0)) v.whole.push(f);
                }
                if (v.by.length || v.whole.length) v.status = 'own';
                else for (const f of others) {   // every one of them, not the first to fail: WHICH tests is the answer
                    const r = await runFile(dir, f, reporter, limit[f]);
                    const failed = r.cases.filter(c => !c.ok).map(c => c.id);
                    v.elsewhere.push(...(failed.length || !(r.timedOut || r.code !== 0) ? failed : [f]));
                }
                if (v.elsewhere.length) v.status = 'elsewhere';
            } finally {
                writeFileSync(join(dir, script), source);
            }
            verdicts.push(v);
            if (++finished % 50 === 0) console.log(`  ${finished} of ${faults.length}`);
        }
    };
    await Promise.all(copies.map(worker));
    verdicts.sort((a, b) => a.start - b.start || a.end - b.end || a.to.localeCompare(b.to));
    return { script, sha: createHash('sha256').update(source).digest('hex'), tests: own, cases, faults: verdicts };
}

const base = mkdtempSync(join(tmpdir(), 'break-report-'));
if (!relative(ROOT, base).startsWith('..')) { rmSync(base, { recursive: true, force: true }); console.error(`break-report: the scratch folder ${base} is inside the repository — set TMPDIR to a folder outside it`); process.exit(2); }
for (const signal of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
    process.on(signal, () => { for (const child of live) killGroup(child); rmSync(base, { recursive: true, force: true }); process.exit(130); });
}
let failed = false;
try {
    const reporter = join(base, 'reporter.mjs');
    writeFileSync(reporter, REPORTER);
    /** @type {string[]} */ const copies = [];
    if (!argv.includes('--list')) {
        for (let i = 0; i < JOBS; i++) { const dir = join(base, `copy${i}`); copyTree(dir); copies.push(dir); }
    }
    for (const script of scripts) {
        // One script that cannot be measured (no test file, a test failing unchanged) fails the run, and the rest are still measured.
        const report = await reportOn(script, base, copies, reporter).catch((e) => { console.error(`break-report: ${/** @type {Error} */ (e).message}`); failed = true; return null; });
        if (!report || argv.includes('--list')) continue;
        const file = join(OUT, `${script.replaceAll('/', '__')}.json`);
        mkdirSync(OUT, { recursive: true });
        writeFileSync(file, JSON.stringify(report, null, 1));
        const s = summarise(report.faults, report.cases);
        console.log(`  faults made ${s.made} · caught by its own tests ${s.own} (${s.whole} only by a whole file failing)`
            + `${ELSEWHERE ? ` · only by another test file ${s.elsewhere}` : ''} · caught by ${ELSEWHERE ? 'nothing' : 'none of its own'} ${s.missed}`);
        console.log(`  tests ${s.tests} · caught at least one fault ${s.reacting} · enough to catch all of those ${s.enough}`);
        for (const cls of FAULT_CLASSES) {
            const of = report.faults.filter(f => f.cls === cls);
            if (of.length) console.log(`    ${cls.padEnd(9)} ${String(of.filter(f => f.status === 'own').length).padStart(4)} of ${of.length}`);
        }
        if (argv.includes('--missed')) for (const f of report.faults.filter(x => x.status === 'missed')) console.log(`    missed ${script}:${f.id}   ${f.text}`);
        console.log(`  written: ${relative(ROOT, file).startsWith('..') ? file : relative(ROOT, file)}`);
        const earlier = value('--compare') && join(resolve(ROOT, /** @type {string} */ (value('--compare'))), `${script.replaceAll('/', '__')}.json`);
        if (earlier) {
            if (!existsSync(earlier)) { console.error(`  ✗ nothing to compare with: ${earlier}`); failed = true; continue; }
            const before = /** @type {Report} */ (JSON.parse(readFileSync(earlier, 'utf8')));
            if (before.sha !== report.sha) { console.error(`  ✗ ${script} itself has changed since ${earlier} was written — its faults are different ones, so the two cannot be compared`); failed = true; continue; }
            const was = new Map(before.faults.map(f => [f.id, f.status]));
            const all = lostFaults(before, report);
            const lost = all.filter(id => was.get(id) === 'own'), witness = all.filter(id => was.get(id) !== 'own');
            const s = (/** @type {string[]} */ list) => `${list.length} fault${list.length === 1 ? '' : 's'}`;
            if (lost.length) {
                failed = true;
                console.error(`  ✗ ${s(lost)} its own tests caught before and do not catch now:`);
                for (const id of lost) console.error(`      ${script}:${id}`);
            } else console.log(`  ✓ every fault its own tests caught before is still caught${ELSEWHERE ? ', and every one only another file caught' : ''}`);
            // A run that asked no other file cannot say what became of those: it says so, and judges only its own.
            if (witness.length && !ELSEWHERE) console.log(`  ${s(witness)} only another file caught before ${witness.length === 1 ? 'was' : 'were'} not asked about (--others, --elsewhere)`);
            else if (witness.length) {
                failed = true;
                console.error(`  ✗ ${s(witness)} only another file's tests caught before, and nothing catches now:`);
                for (const id of witness) console.error(`      ${script}:${id}`);
            }
        }
    }
} catch (e) {
    console.error(`break-report: ${/** @type {Error} */ (e).message}`);
    failed = true;
} finally {
    rmSync(base, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
