// @ts-check
// @lane hygiene
/**
 * storage-key-parity.test.mjs — a cross-file storage key has ONE spelling, and it is in
 * `storage-keys.js` (v23.46).
 *
 * `storage-keys.js` has stated its rule since v16.81 — *"Only keys shared by more than one module
 * live here … a one-character key typo silently loses staff data with no error, so every shared key
 * having ONE spelling is a real safety property, not just tidiness"* — and nothing checked it. Two
 * keys were in breach when this was written, both found by reading rather than by a failure:
 * `myb_team_view` was three bare literals in three modules, `myb_notif_prompt_done` four in two.
 * Neither had drifted. That is the whole problem with catching this by eye: the state a reviewer
 * sees is the state before the bug, and the bug is a rename in one file.
 *
 * **The failure is silent in both directions, and the second one is worse than lost data.**
 * `lsGet` on a key nobody writes returns `null`; `null === '1'` is `false`; so a drifted reader does
 * not throw, it answers NO. For `myb_team_view` the reader is `calendar-app.js`, which decides at
 * boot whether to build Team View; a rename in the writer would silently return every Team View
 * member to the month grid on their next open.
 *
 * THREE CONTRACTS:
 *   1. a key literal in two or more source modules is declared in `storage-keys.js`
 *   2. a key `storage-keys.js` declares appears as a bare literal in no other module
 *   3. a key declared there is genuinely cross-file — it earns its place
 *
 * Contract 2 is not implied by contract 1: the half-migration (two modules import the constant, a
 * third keeps its literal) satisfies 1 and is exactly the state `myb_notif_prompt_done` was in.
 *
 * **SCOPE, and why the exclusions are deliberate rather than convenient.**
 *   · The paycalc namespace is exempt BY THE FILE'S OWN INSTRUCTION — every `myb_pc_…` key is built
 *     by `pcPrefix()` in paycalc-migrations.js, which is already a single source, and storage-keys.js
 *     says in as many words: *"do NOT add those here"*.
 *   · Tests and e2e specs are exempt, and this is the load-bearing exclusion. The e2e specs
 *     hardcode `'myb_team_view'`, and they SHOULD: a test that imported the constant would follow a
 *     rename and stay green through it, which is the drift it exists to catch. An independent
 *     restatement in a test is a pin, not a copy.
 *   · Comments are stripped first. Half the matches in this tree are prose ABOUT a key — including
 *     three that name a declared key correctly — and a guard that fired on them would acquire an
 *     exemption list and stop guarding, the failure mode `hosting-ignore-parity` and
 *     `app-name-parity` both record.
 *   · `functions/` is out of scope: no localStorage on a server.
 *
 * Part of `npm run test:hygiene`. Teeth-verified — see the guard-the-guard test at the foot.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Tests live in test/ but address files from the repository root, whatever the working directory.
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const KEYS_FILE = 'storage-keys.js';

/** The app's own prefix. A key without it is not one of ours. */
const KEY_PATTERN = /myb_[a-z0-9_]*/g;

/** Built by `pcPrefix()` in paycalc-migrations.js — storage-keys.js excludes these by name. */
const NAMESPACED = 'myb_pc_';

/** Declared but read by ONE module, with the reason. Contract 3 asks for a reason, not for zero
 *  exceptions — a read-only legacy fallback is a real shape and refusing it would only move the
 *  key back to a bare literal, which is worse. */
const SINGLE_CONSUMER_OK = {
    // One module writes these, and the BROWSER SPECS read and seed them (e2e/notice-flags.js, links-selector.spec.js
    // and others): a page module cannot be imported outside a page, so before 18 Dec 2026 each spec spelt them by
    // hand, and a renamed key would have left them seeding a key nothing reads (storage-keys.js says so).
    SELECTOR_CHOICE: 'the Links Selector\'s kept week — read by its specs',
    SELECTOR_WELCOME_SEEN: 'the Links Selector\'s first-visit flag — seeded by every browser seeder',
    OLD_PAY_SAVED: 'its reader is mirror-gate.js, a classic script (CLASSIC_COPIES)',
};

/** A CLASSIC script cannot import, so it spells its key out; the test named here holds that copy equal. */
const CLASSIC_COPIES = /** @type {Record<string, string>} */ ({ OLD_PAY_SAVED: 'mirror-gate.js', NOTICE_HPP_KEY: 'mirror-gate.js' });   // mirror-gate.test.mjs

/** Comments are documentation, not use. Both forms, and the `//` case guards the `://` in a URL. */
function stripComments(src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

/** Every root-level source module but the declarations, as absolute paths. */
function sourceModules() {
    return readdirSync(ROOT)
        .filter(f => f.endsWith('.js') && !f.endsWith('.test.js') && f !== KEYS_FILE)
        .sort()
        .map(f => join(ROOT, f));
}

/** key → the modules (by name) whose CODE contains it. @param {string[]} files */
function literalsByKey(files) {
    const found = new Map();
    for (const file of files) {
        const code = stripComments(readFileSync(file, 'utf8'));
        for (const [key] of code.matchAll(KEY_PATTERN)) {
            if (key.startsWith(NAMESPACED)) continue;
            if (!found.has(key)) found.set(key, new Set());
            found.get(key).add(basename(file));
        }
    }
    return found;
}

/** The declarations, as `{ constant, key }`. */
function declaredKeys() {
    const src = readFileSync(join(ROOT, KEYS_FILE), 'utf8');
    return [...src.matchAll(/export const (\w+)\s*=\s*'([^']+)'/g)]
        .map(m => ({ constant: m[1], key: m[2] }));
}

/**
 * Contract 2's reader: each place a DECLARED key is spelled out in code.
 * @param {string[]} files @param {{ constant: string, key: string }[]} declared
 */
function bareLiterals(files, declared) {
    const offenders = [];
    for (const { constant, key } of declared) {
        for (const file of files) {
            if (CLASSIC_COPIES[constant] === basename(file)) continue;
            if (stripComments(readFileSync(file, 'utf8')).includes(key)) {
                offenders.push(`  ${basename(file)} spells out '${key}' — import ${constant} from ./storage-keys.js`);
            }
        }
    }
    return offenders;
}

/**
 * Contract 3's reader: the modules whose CODE names a declared constant. Comments are stripped here as they are for
 * the other two contracts: a module that has stopped using a shared key and says so in a comment is not a user of it.
 * @param {string[]} files @param {string} constant
 */
function constantUsers(files, constant) {
    const named = new RegExp(`\\b${constant}\\b`);
    return files.filter(f => named.test(stripComments(readFileSync(f, 'utf8'))));
}

// THE READERS CAN SEE. Every contract below is "this list is empty", and each is empty on a tree its reader cannot
// read: a declaration written in a form `declaredKeys` does not match drops out of all three at once, and a scan that
// found no modules finds no offenders. So what the readers were given is counted first.
test('premise: every declaration in storage-keys.js is read, and the scan covers the app\'s modules', () => {
    const src = stripComments(readFileSync(join(ROOT, KEYS_FILE), 'utf8'));
    const exported = [...src.matchAll(/^export\s+(?:const|let|var|function)\s+(\w+)/gm)].map(m => m[1]);
    const declared = declaredKeys();
    assert.ok(exported.length >= 8, `expected the shared keys, found ${exported.length} exports`);
    assert.deepEqual(declared.map(d => d.constant), exported,
        'storage-keys.js exports something this guard cannot read as a key — write it as: export const NAME = \'myb_…\';');
    for (const { constant, key } of declared) assert.match(key, /^myb_[a-z0-9_]+$/, `${constant} is not one of the app's keys`);

    const modules = sourceModules().map(f => basename(f));
    assert.ok(modules.length > 100, `expected the app's modules, found ${modules.length}`);
    for (const known of ['session.js', 'calendar-app.js', 'login-core.js', 'paycalc-app.js']) {
        assert.ok(modules.includes(known), `${known} is not being scanned`);
    }
    assert.ok(literalsByKey(sourceModules()).size > 10, 'the scan reads no key literals out of the app at all');
});

test('a storage key used by two or more modules is declared in storage-keys.js', () => {
    const declared = new Set(declaredKeys().map(d => d.key));
    const shared = [...literalsByKey(sourceModules())]
        .filter(([key, files]) => files.size > 1 && !declared.has(key))
        .map(([key, files]) => `  ${key} — ${[...files].sort().join(', ')}`);

    assert.deepEqual(shared, [],
        'these keys are spelled out in more than one module and declared nowhere.\n' +
        'Move each to storage-keys.js and import it — a rename in one writer is silent:\n' +
        shared.join('\n'));
});

test('a key storage-keys.js declares is written out longhand nowhere else', () => {
    const offenders = bareLiterals(sourceModules(), declaredKeys());
    assert.deepEqual(offenders, [],
        'a declared key is ALSO a bare literal, which is the half-migration:\n' + offenders.join('\n'));
});

test('every key in storage-keys.js is genuinely cross-file', () => {
    const files = sourceModules();
    const stranded = [];
    for (const { constant } of declaredKeys()) {
        if (constant in SINGLE_CONSUMER_OK) continue;
        const users = constantUsers(files, constant);
        if (users.length < 2) {
            stranded.push(`  ${constant} — read by ${users.length === 0 ? 'nothing' : basename(users[0])}`);
        }
    }
    assert.deepEqual(stranded, [],
        'storage-keys.js holds only keys shared by more than one module. These are not:\n' +
        stranded.join('\n') +
        '\nEither move the key back into its one module, or name it in SINGLE_CONSUMER_OK with why.');
});

// …and an exemption that stops being needed goes, or it hides the day its key is stranded for real.
test('every name in SINGLE_CONSUMER_OK is still declared, and still has one user', () => {
    const files = sourceModules();
    const declared = new Set(declaredKeys().map(d => d.constant));
    for (const constant of Object.keys(SINGLE_CONSUMER_OK)) {
        assert.ok(declared.has(constant), `${constant} is exempted but storage-keys.js no longer declares it`);
        assert.equal(constantUsers(files, constant).length, 1, `${constant} no longer needs its exemption`);
    }
});

// ── guard the guard ──────────────────────────────────────────────────────────
//
// The two defects this was written for are FIXED, so the contracts above pass on a tree that has
// nothing to find — which is the state in which a guard with no teeth is indistinguishable from a
// guard that works. So the fixtures reconstruct both, and the same functions must reject them.
//
// Its first cut did not: `stripComments` ran on the SCANNED file but the fixtures were passed as
// raw strings, so a fixture reproducing a comment mention would have been caught while the real
// defect (code) went through the same path untested. The fixtures now go through the real reader,
// against files written to a temp directory, for the reason CLAUDE.md gives under "the rule tested,
// the wiring not" — a perfect helper called with the wrong argument.

test('the guard catches the two defects that motivated it — guard the guard', async (t) => {
    const { mkdtempSync, writeFileSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');

    const dir = mkdtempSync(join(tmpdir(), 'storage-key-parity-'));
    // Removed however the test ends: every run used to leave one of these behind (test audit, 7 Nov 2026).
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const write = (name, body) => { writeFileSync(join(dir, name), body); return join(dir, name); };

    // The real v23.45 state of myb_team_view: three modules, three literals, no declaration.
    const teamView = [
        write('a.js', `export const x = lsGet('myb_team_view') === '1';`),
        write('b.js', `lsSet('myb_team_view', on ? '1' : '');`),
        write('c.js', `const t = lsGet('myb_team_view');`),
    ];
    const found = literalsByKey(teamView);
    assert.equal(found.get('myb_team_view')?.size, 3,
        'the reader no longer sees a key repeated across three modules — contract 1 has no teeth');

    // The half-migration: two modules import the constant, one keeps the literal. Contract 1 is
    // satisfied here (the key IS declared), which is why contract 2 exists.
    const half = [write('d.js', `import { NOTIF_PROMPT_DONE } from './storage-keys.js';`),
                  write('e.js', `lsSet('myb_notif_prompt_done', '1');`)];
    const stillBare = bareLiterals(half, [{ constant: 'NOTIF_PROMPT_DONE', key: 'myb_notif_prompt_done' }]);
    assert.equal(stillBare.length, 1, 'a declared key left as a bare literal in one module is no longer seen — contract 2 has no teeth');
    assert.match(stillBare[0], /^ {2}e\.js /, 'contract 2 named the wrong module');

    // And the exclusions do exclude: a comment naming a key, and the paycalc namespace.
    const excluded = [write('f.js', `// myb_team_view is read at boot\nconst k = \`\${pcPrefix()}myb_pc_rate\`;`)];
    assert.deepEqual([...literalsByKey(excluded).keys()], [],
        'the guard now fires on prose or on the paycalc namespace — it will acquire exemptions and stop guarding');

    // Contract 3: a module that only TALKS about a constant is not one of its users. One writer, and a second module
    // that moved to a key of its own and left the old name in a comment, is a declared key read by one module.
    const users = [
        write('g.js', `import { TEAM_VIEW } from './storage-keys.js';\nlsSet(TEAM_VIEW, '1');`),
        write('h.js', `const OWN = 'myb_own_view';   // was TEAM_VIEW\n/* TEAM_VIEW is read at boot */\nlsGet(OWN);`),
        write('i.js', `const NOT_TEAM_VIEW_AT_ALL = 1;`),
    ];
    assert.deepEqual(constantUsers(users, 'TEAM_VIEW').map(f => basename(f)), ['g.js'],
        'a comment, or a longer name containing it, was counted as a use — contract 3 has no teeth');
});
