#!/usr/bin/env node
// @ts-check
/**
 * generate-sri.mjs — fetch the Mammoth CDN build huddle.js loads, and compute its SRI hash.
 *
 * Usage:
 *   node scripts/generate-sri.mjs           # print hash and snippet, change nothing
 *   node scripts/generate-sri.mjs --apply   # also patch huddle.js in-place
 *
 * Run after upgrading Mammoth. Commit the updated huddle.js alongside the version bump. It was a ROOT
 * file until 18 Dec 2026, special-cased in about fifteen lists (the linter's, the type-checker's, the
 * hosting ignore, the version guard…); in scripts/ every one of those rules already covers it.
 *
 * DOMPurify is self-hosted at ./purify.es.mjs — it is NOT managed here.
 * To upgrade DOMPurify: `npm pack dompurify@<ver>`, extract
 * package/dist/purify.es.mjs over ./purify.es.mjs, put back its first line
 * (the local comment that turns the type-checker off for it), update the version in calendar-huddle-viewer.js and
 * docs/FILE_INDEX.md, then record the new version and sha256 in PURIFY in
 * dependency-pin-parity.test.mjs — which fails until all of them agree.
 *
 * Requires Node 18+ (global fetch, node:crypto).
 *
 * Files patched by --apply:
 *   huddle.js  — the mammoth loader's `.integrity` line.
 *
 * THE ONE PIN is functions/package.json's `mammoth` (the Cloud Function converts the same documents).
 * After moving it (and its lockfile), run `npm run generate:copies` BEFORE this script: it writes the
 * version into huddle.js's URL, firebase.json's CSP header (`script-src` allows the converter's own
 * versioned folder on jsdelivr, never the whole CDN) and every page's <meta> copy
 * (scripts/generate-copies.mjs → mammoth-version). This script then hashes the URL huddle.js names.
 */

import { createHash }        from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join }              from 'node:path';
import { fileURLToPath }     from 'node:url';

const ROOT  = fileURLToPath(new URL('../', import.meta.url));
const APPLY = process.argv.includes('--apply');

// ── The CDN resource to hash: the ONE Mammoth URL huddle.js loads ─────────────
const HUDDLE = readFileSync(join(ROOT, 'huddle.js'), 'utf8');
const URLS = HUDDLE.match(/https:\/\/cdn\.jsdelivr\.net\/npm\/mammoth@[^'"\s]+/g) || [];
if (URLS.length !== 1) {
    console.error(`✗  huddle.js names ${URLS.length} Mammoth CDN URLs, not one — nothing hashed`);
    process.exit(1);
}
const CDN = [{ key: 'mammoth', url: URLS[0], type: 'script', usedIn: 'huddle.js' }];

// ── Fetch + hash ──────────────────────────────────────────────────────────────
/** @param {string} url */
async function fetchSRI(url) {
    const res = await fetch(url, { redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    const buf  = Buffer.from(await res.arrayBuffer());
    const hash = createHash('sha384').update(buf).digest('base64');
    return { hash: `sha384-${hash}`, resolvedUrl: res.url };
}

/** @type {Record<string, { url: string, hash: string, resolvedUrl: string }>} */
const results = {};
for (const item of CDN) {
    process.stdout.write(`Fetching ${item.url} ... `);
    try {
        const { hash, resolvedUrl } = await fetchSRI(item.url);
        results[item.key] = { ...item, hash, resolvedUrl };
        console.log('✓');
    } catch (e) {
        console.error(`✗  ${/** @type {Error} */ (e).message}`);
        process.exit(1);
    }
}

const { mammoth: mm } = results;

// ── Print summary ─────────────────────────────────────────────────────────────
console.log('\n── mammoth ────────────────────────────────────────────────────────');
console.log(`URL  : ${mm.resolvedUrl}`);
console.log(`Hash : ${mm.hash}`);
console.log('\nAdd to huddle.js mammoth script injection (`_loadMammoth`, whose element is `sc`):');
console.log(`  sc.integrity   = '${mm.hash}';`);

if (!APPLY) {
    console.log('\nRun with --apply to update source files automatically.');
    process.exit(0);
}

// ── Patch source files ────────────────────────────────────────────────────────
console.log('\nPatching source files...');

// huddle.js — set the integrity on the mammoth script injection
{
    const path = join(ROOT, 'huddle.js');
    let src = readFileSync(path, 'utf8');

    // The loader's element is `sc`, not `s`: until the v24.28 review this matched `s.integrity`
    // only, so --apply printed "inserted", changed nothing, and left the OLD hash beside a NEW url —
    // a load the browser refuses. Match any identifier, and fail loudly if nothing was replaced.
    const INTEGRITY = /(\b\w+\.integrity\s*=\s*)'sha384-[^']*'/;
    if (!INTEGRITY.test(src)) {
        console.error('✗  huddle.js — no `<el>.integrity = \'sha384-…\'` line found; nothing patched');
        process.exit(1);
    }
    src = src.replace(INTEGRITY, `$1'${mm.hash}'`);
    console.log('✓  huddle.js — mammoth integrity updated');
    writeFileSync(path, src);
}

console.log('\nDone. Review changes with `git diff` before committing.');
