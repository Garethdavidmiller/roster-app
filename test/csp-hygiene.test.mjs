// @ts-check
// @lane hygiene
/**
 * csp-hygiene.test.mjs (v16.81) — keep firebase.json's CSP in step with what the app actually
 * loads. The installed PWA masks CSP breakage, and a stale directive is invisible until an outage:
 *   - a MISSING origin silently breaks the feature that needs it (the exact class as the v16.80
 *     `connect-src` gstatic fix, where the SW SDK warm-up was blocked);
 *   - a STALE origin (e.g. the `*.firebaseio.com` Realtime-DB entries removed at v16.80, never used)
 *     widens the policy for no reason and misleads the next reader about what the app talks to.
 *
 * This is a STATIC check (no browser) — it can't prove runtime enforcement, but it catches drift
 * in both directions against the code, which is where the historical incidents came from.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { APP_PAGES } from '../scripts/app-pages.mjs';
import { blockCommentsOut } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);

/** Hosts the app contacts DYNAMICALLY (the URL is built at runtime, e.g. Storage download URLs
 *  from getDownloadURL()), so they never appear as a source literal. They are legitimate CSP
 *  entries even though the grep below can't find them — list them here so "no stale" doesn't
 *  false-positive. Keep this list tight: a host belongs here only if it's genuinely used but
 *  unfindable in source. */
const DYNAMIC_HOSTS = ['firebasestorage.googleapis.com'];
// apis.google.com and the myb-roster.firebaseapp.com frame left this list, and the policy, in Oct
// 2026: they were the popup/redirect helper's script and iframe, which `initializeAuth` without a
// popup resolver never loads (firebase-client.test.mjs pins that). The test below now REFUSES them.

test('the Google sign-in helper hosts stay out of the policy', () => {
    const csp = cspValue();
    assert.doesNotMatch(csp, /apis\.google\.com/, 'the popup helper script is never loaded — nothing to allow');
    assert.match(csp, /frame-src 'none';/, 'the app opens no frame, that iframe included (owner, 27 Dec 2026)');
});

// THE OWNER DECLINED ADMITTING `blob:` HERE (roster-review-table.js → "The original roster"): it would have let one button
// open the roster PDF in a tab, by loosening every page for good. The button downloads the file instead. Ask Gareth first.
test('no page may embed a plugin document, a blob: PDF included (the owner declined it)', () => {
    assert.deepEqual(cspValue().match(/(?<![-\w])object-src [^;]*/g), ["object-src 'none'"]);
});

// ── NO GOOGLE FONTS: Inter is self-hosted, and `font-src 'self'` is the policy (hygiene audit, 20 Dec 2026) ──
// CLAUDE.md → "Self-hosted Inter is the app's ONLY text typeface" and css-tokens.md say "Do not re-add a
// Google Fonts <link>": the CDN would loosen `style-src` and `font-src`, add a third-party request on every
// open and a font that is missing offline. Re-adding one to admin.html was caught only by accident
// (generated-copies and css-var-parity, for reasons of their own). So: no served page, stylesheet or module
// names either Google Fonts host — a `<link>`, an `@import`, a `url()` or a string — and the policy names neither.
const GOOGLE_FONTS = /fonts\.(?:googleapis|gstatic)\.com/gi;

/** Comments blanked, keeping line breaks, so a note may name what it forbids. The `//` rule spares `https://`. */
const withoutComments = (/** @type {string} */ src) => blockCommentsOut(src, c => c.replace(/[^\n]/g, ' '))   // a page by its own reader: lib/source-scan.mjs
    .replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\'"])\/\/[^\n]*/g, '$1 ');

test('no served page, stylesheet or module loads Google Fonts, and the CSP allows neither host', () => {
    // Guard the guard: each way back in is seen, and a comment naming the rule is not a load.
    for (const s of ['<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto">',
        "@import url('https://fonts.googleapis.com/css2?family=Inter');", 'src: url(https://fonts.gstatic.com/s/inter/v1.woff2)',
        "link.href = 'https://FONTS.GOOGLEAPIS.COM/css2';"]) {
        assert.equal([...withoutComments(s).matchAll(GOOGLE_FONTS)].length, 1, `the check misses ${JSON.stringify(s)}`);
    }
    // …and on a PAGE, behind the CSP line and in front of somebody's comment (test audit, 22 Dec 2026: the bare pattern
    // read `https://*.googleapis.com` as a comment opening, and this link went unseen).
    const page = '<!DOCTYPE html><meta content="connect-src https://*.googleapis.com">\n<link href="https://fonts.googleapis.com/css2?family=Roboto">\n<style>/* a note */</style>';
    assert.equal([...withoutComments(page).matchAll(GOOGLE_FONTS)].length, 1, 'a page is not read past its CSP line');
    assert.deepEqual([...withoutComments('/* never fonts.googleapis.com */ <!-- nor fonts.gstatic.com --> // fonts.googleapis.com')
        .matchAll(GOOGLE_FONTS)], [], 'a comment that names the rule is not a load');

    const served = readdirSync(ROOT).filter(f => /\.(html|css|js)$/.test(f) && !f.includes('.test.'));
    assert.ok(APP_PAGES.every(p => served.includes(p.file)) && served.includes('guide-shell.css') && served.length > 300,
        `premise: the served files were found (${served.length})`);
    const found = served.flatMap(f => {
        const src = withoutComments(readFileSync(join(ROOT, f), 'utf8'));
        return [...src.matchAll(GOOGLE_FONTS)].map(m => `${f}:${src.slice(0, m.index).split('\n').length}  ${m[0]}`);
    });
    assert.deepEqual(found, [], 'Inter is self-hosted (fonts/inter-latin.woff2, font-src \'self\'): do not re-add a '
        + `Google Fonts <link> or @import (CLAUDE.md → Architecture decisions):\n  ${found.join('\n  ')}`);
    assert.doesNotMatch(cspValue(), new RegExp(GOOGLE_FONTS.source, 'i'), 'the CSP allows a Google Fonts host — the app loads no font from it');
});

/** The runtime source files whose network calls the CSP must permit. */
// Every app page from scripts/app-pages.mjs (v24.52). The hand-kept copy listed six of the seven and
// never overtime.html, so that page's own network origins were never held to the CSP.
// newlink-config.js joined at v25.67: it holds PACK_BASE, the address the in-app PDF viewer reads the pack from (Firebase's
// second address since 20 Dec 2026).
const APP_SOURCES = ['firebase-client.js', 'service-worker.js', 'huddle.js', 'notif.js', 'newlink-config.js', ...APP_PAGES.map(p => p.file)]
    .map(f => readFileSync(join(ROOT, f), 'utf8')).join('\n');

/** The same sources WITHOUT each page's mirrored `<meta>` CSP (test audit, 7 Nov 2026). That meta
 *  restates every origin the header names (csp-meta-parity.test.mjs keeps it so), so searching the
 *  pages with it left in found every CSP origin in the CSP itself and the stale check could never
 *  fail: removing huddle.js's only Mammoth URL left `cdn.jsdelivr.net` in both policies with both
 *  CSP suites green. The self-cancelling shape the must-cover test below fixed in itself at v18.31. */
const APP_SOURCES_WITHOUT_CSP = APP_SOURCES
    .replace(/<meta\s[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi, '');

/** Extract the CSP header value from firebase.json. */
function cspValue() {
    const fb = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8'));
    for (const h of fb.hosting?.headers ?? [])
        for (const kv of h.headers ?? [])
            if (kv.key === 'Content-Security-Policy') return kv.value;
    throw new Error('Content-Security-Policy header not found in firebase.json');
}

// ── SCRIPT-SRC NAMES THE FOLDERS THE APP LOADS FROM, NEVER A WHOLE CDN (review, 17 Nov 2026) ──────
// The policy allowed all of https://www.gstatic.com and https://cdn.jsdelivr.net. Both serve far more
// than the app's two libraries — jsdelivr any npm package or GitHub file, gstatic other Google
// products' scripts — so one HTML injection anywhere (a single unescaped string into innerHTML) could
// add an <iframe srcdoc>, which inherits the policy, and run a script from either. Measured in
// Chromium with the header and with the <meta> copy: it ran under the whole-host policy, and under the
// folder-narrowed one it was not even fetched, while the Firebase SDK's module chain and the
// SRI-pinned Mammoth still loaded. A source with a path ending in `/` allows that folder alone (a
// browser matches the host only after a redirect, which neither library's address makes).
// npm run generate:copies writes the Mammoth folder's version from huddle.js's (generate-copies.mjs → mammoth-version).
test('script-src allows remote scripts from named folders only, never a whole host', () => {
    const scriptSrc = (/(?:^|;)\s*script-src\s([^;]*)/.exec(cspValue()) ?? [])[1] ?? '';
    const remote = scriptSrc.trim().split(/\s+/).filter(s => /^(?:https?:|\*|\w+:\/\/)/.test(s) || s.includes('.'));
    assert.ok(remote.length >= 2, `expected the Firebase SDK and Mammoth folders in script-src, found: ${scriptSrc}`);
    const wholeHost = remote.filter(s => !/^https:\/\/[a-z0-9.-]+\/\S+\/$/.test(s));
    assert.deepEqual(wholeHost, [],
        `script-src allows ${wholeHost.join(', ')} — a whole host (or a source without a folder path). Name the folder the `
        + 'app loads from, ending in "/" (https://www.gstatic.com/firebasejs/, https://cdn.jsdelivr.net/npm/mammoth@<version>/)');
    assert.ok(remote.includes('https://www.gstatic.com/firebasejs/'), 'the Firebase SDK folder is missing from script-src');
});

test('every remote origin in the CSP is actually referenced by app code (no stale directives)', () => {
    const csp = cspValue();
    // All concrete https/wss hosts named in the CSP (ignores 'self'/'none'/data:/scheme-only).
    const origins = [...csp.matchAll(/(?:https|wss):\/\/[^\s;]+/g)].map(m => m[0]);
    // A CSP host may be a wildcard (https://*.googleapis.com); reduce to the registrable suffix so
    // we can look for it in code that names a concrete sub-host (firestore.googleapis.com, etc.).
    const suffixOf = (o) => o.replace(/^(?:https|wss):\/\//, '').replace(/^\*\./, '');
    // The strip must have found the policy on every page, or the search below is back to reading it.
    const metas = (APP_SOURCES.match(/<meta\s[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi) ?? []).length;
    assert.equal(metas, APP_PAGES.length,
        'expected one <meta> CSP per app page to strip before searching — one is written differently, '
        + 'and the stale check would find its origins in the policy itself');
    const stale = origins.filter(o => {
        const h = suffixOf(o);
        return !APP_SOURCES_WITHOUT_CSP.includes(h) && !DYNAMIC_HOSTS.includes(h);
    });
    assert.deepEqual(
        stale, [],
        `CSP names origins that NO app source references — stale directives (remove them):\n  ${stale.join('\n  ')}`
    );
});

test('every remote origin the app loads is permitted by the CSP', () => {
    const csp = cspValue();
    // The concrete cross-origin hosts the app is KNOWN to contact, each with the DIRECTIVE that must allow it
    // (verbatim or via a *.suffix wildcard). Add a host here when the app starts talking to it. By directive, because
    // the policy as a whole is the wrong place to look: gstatic taken out of `connect-src` — the outage this file was
    // written after — passed while `script-src` still named it.
    const REQUIRED = [
        'script-src www.gstatic.com',                  // Firebase SDK modules
        'connect-src www.gstatic.com',                 // …and the service worker's fetch of them
        'script-src cdn.jsdelivr.net',                 // Mammoth
        'connect-src firestore.googleapis.com',
        'connect-src identitytoolkit.googleapis.com',  // Auth
        'connect-src securetoken.googleapis.com',      // Auth token refresh
        'connect-src firebasestorage.googleapis.com',  // Storage downloads
        'img-src firebasestorage.googleapis.com',      // …and the ones drawn as pictures
        'connect-src europe-west2-myb-roster.cloudfunctions.net',
        'connect-src myb-roster.firebaseapp.com',      // the New link pack's PDFs, fetched by the in-app viewer (pdf-viewer.js)
    ];
    const covered = (/** @type {string} */ need) => {
        const [directive, host] = need.split(' ');
        const allows = csp.split(';').map(d => d.trim()).find(d => d.startsWith(`${directive} `)) ?? '';
        return allows.includes(`//${host}`) || allows.includes(`//*.${host.replace(/^[^.]+\./, '')}`);
    };
    // REQUIRED is, by definition, the set of hosts the app IS known to contact — so every one must
    // be covered UNCONDITIONALLY. A former `APP_SOURCES.includes(h) &&` guard here was self-neutering
    // (v18.31 fix): the `*.googleapis.com` hosts (Auth/Firestore/Storage) never appear as literals in
    // the JS that reaches them — the Firebase SDK builds those URLs internally — they show up in
    // APP_SOURCES ONLY because each page's mirrored <meta> CSP echoes the header. That made
    // `APP_SOURCES.includes(h)` ≈ `covered(h)`, so `includes(h) && !covered(h)` could never be true
    // for precisely the hosts whose omission silently breaks sign-in. Dropping the gate makes this a
    // real must-cover allowlist: remove a host from BOTH CSPs and the test now fails (as it should).
    const missing = REQUIRED.filter(h => !covered(h));
    assert.deepEqual(
        missing, [],
        `App contacts these hosts but the CSP does not permit them (sign-ins/loads will silently fail):\n  ${missing.join('\n  ')}`
    );
});

// ── THE OTHER HEADERS, AND THE ONE DATABASE INDEX (audit, 24 Dec 2026) ──────────────────────────
// Each of these could be switched off with every lane green, and none shows on a screen.
test('the security headers beside the CSP, and the service worker never held in a cache', () => {
    /** @type {Array<{ source: string, headers: Array<{ key: string, value: string }> }>} */
    const rows = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8')).hosting.headers;
    const of = (/** @type {string} */ source) => Object.fromEntries((rows.find(r => r.source === source)?.headers ?? []).map(h => [h.key, h.value]));
    const all = of('**');
    assert.deepEqual([all['Strict-Transport-Security'], all['X-Frame-Options'], all['X-Content-Type-Options'], all['Referrer-Policy']],
        ['max-age=31536000; includeSubDomains', 'DENY', 'nosniff', 'strict-origin-when-cross-origin']);
    // A held service worker is an app that cannot be updated: every release depends on this one file being asked for afresh.
    assert.match(of('/service-worker.js')['Cache-Control'] ?? '', /no-store/);
});

// The browser tests' pretend database, the unit fakes and the emulator all answer a query with no index, and the real one refuses it on every phone.
test('every question that asks for one value and a range of another has its database index declared', () => {
    const { indexes, fieldOverrides } = JSON.parse(readFileSync(join(ROOT, 'firestore.indexes.json'), 'utf8'));
    assert.deepEqual(indexes.map((/** @type {any} */ i) => [i.collectionGroup, i.fields.map((/** @type {any} */ f) => f.fieldPath)]), [['overrides', ['memberName', 'date']]]);
    /** @type {string[]} */ const asks = [];
    for (const f of readdirSync(ROOT).filter(n => n.endsWith('.js'))) {
        const src = readFileSync(join(ROOT, f), 'utf8');
        for (const m of src.matchAll(/\bquery\(/g)) {
            let end = m.index + m[0].length;
            for (let depth = 1; depth > 0 && end < src.length; end++) depth += src[end] === '(' ? 1 : src[end] === ')' ? -1 : 0;
            const call = src.slice(m.index, end), fields = (/** @type {RegExp} */ re) => [...new Set([...call.matchAll(re)].map(w => w[1]))];
            const same = fields(/where\('(\w+)', '(?:==|in)'/g), range = fields(/where\('(\w+)', '[<>]=?'/g).filter(r => !same.includes(r));
            if (same.length && range.length) asks.push(`${f}: ${/COLLECTIONS\.(\w+)/.exec(call)?.[1]} ${[...same, ...range].join(',')}`);
        }
    }
    assert.deepEqual(asks.sort(), ['calendar-al-lightbox.js', 'calendar-period-sheet.js', 'paycalc-roster-suggestions.js'].map(f => `${f}: overrides memberName,date`),
        'a new question of this shape needs its index in firestore.indexes.json, and a line here');
    assert.deepEqual(fieldOverrides.map((/** @type {any} */ o) => [o.collectionGroup, o.fieldPath, o.indexes]), [['analytics', 'samples', []]], 'App Speed\'s samples stay out of the indexes');
});
