// @ts-check
// @lane hygiene
/**
 * immutable-assets.test.mjs — A FILE SERVED "IMMUTABLE" NEVER CHANGES UNDER ITS NAME.
 *
 * `firebase.json` serves every `.png` and `.woff2` with `Cache-Control: public, max-age=31536000, immutable`: a
 * browser that has the file keeps it for a year and never asks again. The service worker's warm-up fetches them
 * THROUGH that cache too (service-worker.js → `precache(…, false)`), so a new version's cache is filled from it.
 *
 * ── THE INCIDENT (11 Dec 2026) ───────────────────────────────────────────────────────────────────
 *
 * v28.90 drew the new app icon over `icon-192.png` and its siblings, keeping the names. The site served the new
 * picture; no phone that had ever opened the app saw it. Each one's new version cached the OLD icon from its HTTP
 * cache, so the old one stayed in the app and on the home screen (the owner, on a Samsung). v28.92 gave the new
 * picture new names (`icon-v2-*`), which no cache holds.
 *
 * So this holds the bytes of every such file. A changed picture under an existing name fails here, and the message
 * says what to do instead: copy it to a NEW name and point the pages, the manifest and the service worker at that
 * (.claude/rules/pwa.md → "A new picture takes a NEW NAME"). A NEW file only needs its line added.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RECORD = 'test/immutable-assets.json';
/** Not served, or not the app's: the tests' own pictures, the prototypes, the documents, the design guide's, dependencies. */
const SKIP = /^(e2e|experiments|docs|design|test|functions|node_modules|test-results|playwright-report)\/|(^|\/)\./;

/** Every `.png` and `.woff2` the site would serve, as repo-relative paths. @returns {string[]} */
function served() {
    return /** @type {string[]} */ (readdirSync(ROOT, { recursive: true }))
        .map(p => p.split('\\').join('/'))
        .filter(p => /\.(png|woff2)$/.test(p) && !SKIP.test(p))
        .sort();
}

/** @param {string} f @returns {string} */
const fingerprint = f => createHash('sha256').update(readFileSync(join(ROOT, f))).digest('hex').slice(0, 16);

test('the record covers the same kinds of file firebase.json serves immutable — png and woff2, nothing more or less', () => {
    const hosting = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8')).hosting;
    const immutable = hosting.headers
        .filter((/** @type {any} */ h) => h.headers.some((/** @type {any} */ x) => /immutable/.test(x.value)))
        .map((/** @type {any} */ h) => h.source).sort();
    assert.deepEqual(immutable, ['**/*.png', '**/*.woff2'],
        'firebase.json serves a different set of files immutable: widen `served()` in this test to match it');
});

test('no immutable file has changed under its name — a new picture takes a new name', () => {
    /** @type {Record<string, string>} */
    const record = JSON.parse(readFileSync(join(ROOT, RECORD), 'utf8'));
    const files = served();
    assert.ok(files.length >= 10, `premise: only ${files.length} png/woff2 files found — the walk has stopped seeing them`);
    for (const f of files) {
        assert.ok(f in record, `${f} is new: add its line to ${RECORD} — "${f}": "${fingerprint(f)}"`);
        assert.equal(fingerprint(f), record[f],
            `${f} has CHANGED under its own name. It is served immutable for a year, so no phone that has it will `
            + 'fetch it again — the service worker caches the old one too. Copy the new picture to a NEW name, point '
            + 'the pages, manifest.json and service-worker.js at it, and leave this file as it was '
            + '(.claude/rules/pwa.md → "A new picture takes a NEW NAME").');
    }
    for (const f of Object.keys(record)) {
        assert.ok(files.includes(f), `${f} is in ${RECORD} but no longer in the tree: remove its line — and keep serving it `
            + 'if a cached page or manifest may still ask for it');
    }
});
