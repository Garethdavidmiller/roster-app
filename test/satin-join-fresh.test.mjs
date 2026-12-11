// @lane hygiene
/**
 * satin-join-fresh.test.mjs — every served Satin stylesheet is what its sources join to today.
 * Run: node scripts/run-tests.mjs test/satin-join-fresh.test.mjs   (part of `npm run test:hygiene`)
 *
 * The Satin design is written in experiments/livery/livery-*-satin.css, and experiments/livery/join-satin.py writes the
 * served sheets from them (shared-satin.css, index-satin.css and the rest at the root). The served files are never
 * edited by hand. Nothing held the two together until the Satin check of 11 December 2026: a source edited and not
 * joined again ships nothing, and a served sheet edited by hand is lost at the next join — both silently, because each
 * file is valid CSS on its own.
 *
 * So the join runs again here, into a scratch folder, reading the repository's own sources, and every sheet it writes
 * must equal the one served, byte for byte. A failure names the sheet. The fix is always the same: run the join from
 * the repository root and commit what it writes —
 *
 *     python3 -I experiments/livery/join-satin.py
 *
 * Needs python3 (every CI runner and this repository's container have it). Without one, the test is skipped and says
 * so; it is never passed.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const python = spawnSync('python3', ['--version'], { encoding: 'utf8' });

test('every served Satin sheet is what join-satin.py writes from its sources', { skip: python.status !== 0 && 'python3 is not installed' }, () => {
    const scratch = mkdtempSync(join(tmpdir(), 'satin-join-'));
    try {
        // The join reads experiments/livery/ and writes at its working folder's root: the sources are linked in,
        // read-only in effect, so the repository's own served sheets are never touched.
        mkdirSync(join(scratch, 'experiments'));
        symlinkSync(join(ROOT, 'experiments', 'livery'), join(scratch, 'experiments', 'livery'), 'dir');
        const run = spawnSync('python3', ['-I', join(ROOT, 'experiments', 'livery', 'join-satin.py')], { cwd: scratch, encoding: 'utf8' });
        assert.equal(run.status, 0, `the join failed:\n${run.stderr}`);
        const written = [...run.stdout.matchAll(/^(\S+\.css): \d+ lines$/gm)].map(m => m[1]);
        assert.ok(written.length >= 10, `premise: the join reported its sheets (${written.length}): ${run.stdout}`);
        const stale = written.filter(f => readFileSync(join(scratch, f), 'utf8') !== readFileSync(join(ROOT, f), 'utf8'));
        assert.deepEqual(stale, [], 'these served sheets differ from what their sources join to — run '
            + '`python3 -I experiments/livery/join-satin.py` from the repository root and commit what it writes');
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
});
