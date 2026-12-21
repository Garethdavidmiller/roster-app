// @lane hygiene
/**
 * Static (text-level) guards for storage.rules.
 *
 * The emulator suite (storage.rules.test.mjs) proves what the rules DO, the 20 MB cap at its
 * boundary included; this is the tripwire that runs in `npm test` (test:hygiene) with no emulator,
 * on every branch, for the slips that would open the bucket.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const __dirname = fileURLToPath(REPO_ROOT_URL);
const rules = readFileSync(join(__dirname, 'storage.rules'), 'utf8');

test('the document block admits exactly the three folders, and only the admin reads them', () => {
    // ONE block since 18 Dec 2026 (it was three identical copies, which needed a test to hold them
    // equal); the emulator suite proves its behaviour, cap included. This is the no-emulator tripwire
    // for the two things a slip would open. The only DIRECT Storage reader is the admin upload
    // (getDownloadURL on the object it has just written); staff open a URL minted elsewhere. A read
    // open to `request.auth != null` let any session — an anonymous sign-in included — list the
    // bucket and fetch every file's permanent download token, walking round the v23.18 decision.
    const folders = rules.match(/function isDocFolder\(folder\)\s*\{\s*return folder in \[([^\]]*)\];/);
    assert.ok(folders, 'isDocFolder() was not found in storage.rules');
    assert.deepEqual(folders[1].split(',').map(f => f.trim().replace(/'/g, '')), ['huddles', 'circulars', 'newsletters']);
    const admin = rules.match(/function isAdmin\(\)\s*\{([^}]*)\}/)?.[1] ?? '';
    assert.match(admin, /token\.get\('admin', false\) == true/, 'isAdmin() asks for the admin claim');
    assert.match(admin, /&& request\.auth\.token\.get\('email', ''\)\.matches\('\[\^@\]\+@myb-roster\[\.\]local'\)/, 'isAdmin() asks for a roster sign-in address');
    const block = rules.split('match /{folder}/{fileName}')[1]?.split(/\n {4}\}/)[0] ?? '';
    const allows = [...block.matchAll(/allow ([a-z, ]+?)\s*:\s*if ([^;]+);/g)];
    assert.equal(allows.length, 3, `expected read, create/update and delete in the document block, found ${allows.length}`);
    for (const [, ops, cond] of allows) {
        assert.match(cond, /^isDocFolder\(folder\)/, `"allow ${ops}" does not first ask isDocFolder(folder) — it would apply to every folder`);
        assert.match(cond, /&&\s*isAdmin\(\)/, `"allow ${ops}" must require the admin claim — got: ${cond.trim()}`);
    }
});
