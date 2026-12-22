// @lane hygiene
// Deployment-hygiene checks:
//  1. Every root JS module is referenced in service-worker.js — catches the
//     "added a new module but forgot to list it in the SW" mistake.
//  2. APP_VERSION matches in its 2 runtime locations (roster-data.js, service-worker.js) — catches a
//     partial version bump, which would serve staff a stale cached asset.
//  3. every version-stamped doc is current to the latest 0.10 milestone — makes the
//     "update docs every 0.10 version" policy (CLAUDE.md) self-enforcing
//     instead of relying on someone remembering to do the sweep.
//     And nothing else writes a release number: no comment stamp, no ?v= cache-buster.
//  4. functions/roster-members.json matches what scripts/generate-roster-members.mjs would write,
//     field by field — catches the "changed roster-data.js but forgot to regenerate" mistake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { APP_PAGES as APP_PAGE_ENTRIES, GUIDE_PAGES as GUIDE_PAGE_ENTRIES, REDIRECT_PAGES, NOTICE_PAGES, sheetFiles } from '../scripts/app-pages.mjs';
import { pausedModules, pausedPages } from '../scripts/generate-copies.mjs';
import { staleStamps } from '../scripts/doc-stamps.mjs';
import { blockCommentsOut } from './lib/source-scan.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = fileURLToPath(REPO_ROOT_URL);

/** COMMENTS ARE NOT ENTRIES (test audit, 7 Nov 2026). Every membership check below read the raw
 *  text of an array, so an entry that had been COMMENTED OUT still counted as listed: commenting
 *  `"./calendar-app.js"` out of CORE_ASSETS, or `'calendar-state.js'` out of MANAGED_FILES,
 *  left all 511 tests in the 18 suites that read the worker green. The second is a mixed-version
 *  page — the module would fall through to the cache-first branch, whose `caches.match` prefers
 *  the OLDEST cache. The strip storage-key-parity.test.mjs uses (a test file cannot be imported
 *  without running its suite, so it is copied); the `[^:]` keeps the `//` of a URL. */
function stripComments(/** @type {string} */ src) {
    return src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
}

/** The LIVE body of `const <name> = [ … ];` in the worker's source — its comments removed, and the generated
 *  `APP_FILES` (npm run generate:copies) written out where a list spreads it, in the form that list holds:
 *  `...APP_FILES` as bare names, `...APP_FILES.map(…)` as `./` paths. Read as text alone, a spread would
 *  hide every module from every check here. */
function swArray(/** @type {string} */ sw, /** @type {string} */ name) {
    const m = sw.match(new RegExp(`const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`));
    if (!m) return '';
    const body = stripComments(m[1]);
    if (name === 'APP_FILES' || !body.includes('...APP_FILES')) return body;
    const modules = [...swArray(sw, 'APP_FILES').matchAll(/'([^']+)'/g)].map(x => x[1]);
    return body
        .replace(/\.\.\.APP_FILES\.map\([^\n]*\),/, modules.map(f => `"./${f}",`).join('\n'))
        .replace(/\.\.\.APP_FILES,/, modules.map(f => `'${f}',`).join('\n'));
}

test('every root JS module is in BOTH the SW network-first list and a precache list', () => {
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');

    // All root .js files except the SW itself, dev config files, and test files.
    const SW_EXCLUDED = new Set(['service-worker.js', 'eslint.config.js']);
    const rootModules = readdirSync(ROOT).filter(
        f => f.endsWith('.js') && !SW_EXCLUDED.has(f) && !f.includes('.test.')
    );

    // Extract a named array-literal's contents from the SW source so we can check
    // membership of each list SEPARATELY. The old check only required a module to
    // appear *somewhere* in the file, so a module that was network-first but never
    // precached (or vice-versa) passed silently — exactly the half-listed-module gap.
    const arrayOf = (name) => swArray(sw, name);
    const networkFirst = arrayOf('MANAGED_FILES');
    // A module is "precached" if it is in CORE_ASSETS (core app) or SUPPLEMENTARY_ASSETS
    // (the guides, cached individually). Both are required to be offline-available.
    const precache     = arrayOf('CORE_ASSETS') + arrayOf('SUPPLEMENTARY_ASSETS');

    const inList = (list, f) =>
        list.includes(`'${f}'`)   || list.includes(`"${f}"`) ||
        list.includes(`'./${f}'`) || list.includes(`"./${f}"`);

    // A PAUSED page's workspace is the one deliberate exception (scripts/generate-copies.mjs → `pausedModules`): while its
    // switch is off nothing loads it, so no device downloads it. Every module left out must be one of those, and they
    // come back the moment the switch is turned on and the copies are written again (generated-copies.test.mjs).
    const paused = new Set(pausedModules((f) => readFileSync(join(ROOT, f), 'utf8')));
    const missingNetworkFirst = rootModules.filter(f => !inList(networkFirst, f) && !paused.has(f));
    const missingPrecache     = rootModules.filter(f => !inList(precache, f) && !paused.has(f));
    for (const f of paused) assert.ok(!inList(precache, f), `${f} is a paused page's alone, yet the warm-up still downloads it`);

    assert.deepEqual(
        missingNetworkFirst, [],
        `Root JS modules missing from MANAGED_FILES:\n  ${missingNetworkFirst.join('\n  ')}`
    );
    assert.deepEqual(
        missingPrecache, [],
        `Root JS modules missing from a precache list (CORE_ASSETS / SUPPLEMENTARY_ASSETS):\n  ${missingPrecache.join('\n  ')}`
    );
});

test('every root .html and .css file is precached (offline availability, non-JS assets)', () => {
    // The JS test above only covered .js modules — the precache existence check was `.js`-only, so a
    // new HTML page or stylesheet forgotten from the SW lists would silently lose offline availability
    // with green CI (cross-file review E1 / fragile-lists A-2). The guides live in SUPPLEMENTARY_ASSETS;
    // every other html/css lives in CORE_ASSETS. All root html/css are currently precached.
    //
    // IMPORTANT: the precache set is CORE_ASSETS + SUPPLEMENTARY_ASSETS ONLY — deliberately NOT
    // MANAGED_FILES. The warm-up (warmCacheAndSweepOld) fetches CORE/SUPPLEMENTARY/FONT/ICON/SDK
    // but NEVER MANAGED_FILES (which is purely a MATCH set: the managed files served from the
    // version's cache and never re-fetched once there — the name is history). A file
    // listed only in MANAGED_FILES is served-from-cache-if-present but never PRECACHED, so it is
    // unavailable on a device that installs and goes offline before ever visiting it. Including
    // MANAGED_FILES here (the pre-fix bug) made that regression pass CI. (Mirrors the JS test's
    // precache set above, which was already correct.)
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const arrayOf = (name) => swArray(sw, name);
    const precache = arrayOf('CORE_ASSETS') + arrayOf('SUPPLEMENTARY_ASSETS');
    const inList = (f) => precache.includes(`'${f}'`) || precache.includes(`"${f}"`) || precache.includes(`'./${f}'`) || precache.includes(`"./${f}"`);
    // An old address's stub is the exception (21 Dec 2026): the worker redirects it before any cache (RETIRED_ADDRESSES),
    // so warming it only stored a second copy of the page it leads to — sw-fetch-doc.test.mjs holds that it is NOT warmed.
    const assets  = readdirSync(ROOT).filter(f => (f.endsWith('.html') || f.endsWith('.css')) && !f.includes('.test.') && !LEGACY_REDIRECTS.has(f));
    const missing = assets.filter(f => !inList(f));
    assert.deepEqual(missing, [], `Root HTML/CSS files not in a SW precache list (would lose offline availability):\n  ${missing.join('\n  ')}`);
});

test('purify.es.mjs is network-first AND precached (the .mjs runtime asset the .js/.css tests miss)', () => {
    // DOMPurify is vendored as purify.es.mjs — a .mjs, so the JS-module test (filters .endsWith('.js'))
    // and the HTML/CSS test both skip it, and the ghost-entry test only checks listed→exists (not the
    // reverse). So dropping it from a SW list would pass CI while breaking offline Huddle-DOCX
    // sanitising. Assert its membership explicitly. (Broadening the .js glob to .mjs is wrong — the
    // dev-only playwright.*.mjs are NOT runtime assets and must not be SW-listed.)
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const arrayOf = (name) => swArray(sw, name);
    const inList = (list, f) => list.includes(`'${f}'`) || list.includes(`"${f}"`) || list.includes(`'./${f}'`) || list.includes(`"./${f}"`);
    const F = 'purify.es.mjs';
    assert.ok(inList(arrayOf('MANAGED_FILES'), F), 'purify.es.mjs must be in MANAGED_FILES (served from the version cache, never re-fetched once there)');
    assert.ok(inList(arrayOf('CORE_ASSETS') + arrayOf('SUPPLEMENTARY_ASSETS'), F), 'purify.es.mjs must be precached (offline DOCX sanitising)');
});

test('every kind of code file the app serves is sent no-cache — .mjs as well as .js', () => {
    // Cache freshness is `Cache-Control: no-cache` in firebase.json plus the version-named cache
    // (CLAUDE.md). The vendored .mjs files — purify.es.mjs, and PDF.js in pdfjs/<version>/, which the
    // worker does not precache and fetches on a miss in the browser's default mode — had no rule of
    // their own, so Firebase Hosting sent them with its default hour of max-age (review, 17 Nov 2026):
    // a copy up to an hour old could be stored for the rest of a release. Read as Hosting reads it,
    // by `source`, not by searching the text.
    const fb = JSON.parse(readFileSync(join(ROOT, 'firebase.json'), 'utf8'));
    const cacheFor = (/** @type {string} */ source) => (fb.hosting?.headers ?? [])
        .find((/** @type {any} */ h) => h.source === source)?.headers
        ?.find((/** @type {any} */ kv) => kv.key === 'Cache-Control')?.value;
    for (const source of ['**/*.js', '**/*.mjs', '**/*.css', '**/*.html']) {
        assert.equal(cacheFor(source), 'no-cache',
            `firebase.json sends ${source} with ${cacheFor(source) ?? 'no Cache-Control rule'} — every code file the app serves must be no-cache`);
    }
    assert.ok(readdirSync(join(ROOT, 'pdfjs')).length > 0 && existsSync(join(ROOT, 'purify.es.mjs')),
        'the .mjs files this rule is for have moved — re-point the test rather than dropping the rule');
});

test('every NOTIFICATION_FEATURES hashPath page is in the SW SAFE_NOTIFICATION_PAGES allowlist', () => {
    // Cross-boundary seam (cross-file review E3): buildPushPayload (Cloud Function) sets each
    // notification's deep-link path from NOTIFICATION_FEATURES.hashPath; the SW re-bases the tap only
    // onto pages in SAFE_NOTIFICATION_PAGES. They live in different deploy units, so a feature
    // deep-linking to a NEW page forgotten from the allowlist silently falls back to the app root. This
    // asserts every hashPath's PAGE component is allowlisted. (The pay feature has no hashPath — its url
    // is passed at call time — so 'paycalc.html' is asserted explicitly.)
    // The table's home since v26.04 (it left roster-parse-helpers.js, which no longer re-exports it). Read where it
    // IS: a scan of the old home found no hashPath at all and passed, checking nothing — hence the floor.
    const helpers = readFileSync(join(ROOT, 'functions', 'push-notices.js'), 'utf8');
    const sw      = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const safe = (sw.match(/const SAFE_NOTIFICATION_PAGES\s*=\s*\[([^\]]*)\]/)?.[1] ?? '')
        .split(',').map(s => s.trim().replace(/^['"]|['"]$/g, ''));
    const hashPaths = [...helpers.matchAll(/hashPath:\s*'([^']+)'/g)].map(m => m[1]);
    assert.ok(hashPaths.length >= 3, `found ${hashPaths.length} hashPath(s) in functions/push-notices.js — has NOTIFICATION_FEATURES moved again?`);
    const missing = hashPaths
        .map(hp => ({ hp, page: hp.split('#')[0].replace(/^\.?\//, '') }))   // '/#huddle' → '' ; '/x.html#y' → 'x.html'
        .filter(({ page }) => !safe.includes(page));
    assert.deepEqual(missing.map(x => `${x.hp} → page '${x.page}'`), [],
        'NOTIFICATION_FEATURES hashPaths whose page is not in SW SAFE_NOTIFICATION_PAGES');
    assert.ok(safe.includes('paycalc.html'), 'the pay reminder deep-links to paycalc.html — must stay in SAFE_NOTIFICATION_PAGES');

    // The hashPath scan above only covers features that DECLARE a default path. An event feature
    // passes its `url` at CALL time instead (pay, reset request), so its landing page was invisible
    // to this check — 'paycalc.html' was pinned by a hand-written line that had to be remembered for
    // each new feature, and a forgotten one fails SILENTLY (the SW drops an unlisted page and opens
    // the app root, so the notification appears to work). Scan the call sites too. (v18.95)
    // Across EVERY functions/*.js (v20.55) — the domain split moved the pay call site into
    // documents.js and the reset-request one into auth-endpoints.js, and a scan pinned to index.js
    // would have kept passing while covering neither.
    const fnFiles = readdirSync(join(ROOT, 'functions')).filter(f => f.endsWith('.js'));
    const callSiteUrls = fnFiles.flatMap(f => {
        const src = readFileSync(join(ROOT, 'functions', f), 'utf8');
        return [...src.matchAll(/url:\s*`\$\{STAFF_SITE_URL\}\/([^`]*)`/g)].map(m => ({ f, u: m[1] }));
    });
    assert.ok(callSiteUrls.length > 0, 'expected at least one ${STAFF_SITE_URL} notification url in functions/*.js');
    const missingCallSites = callSiteUrls
        .map(({ f, u }) => ({ f, u, page: u.split('#')[0].split('?')[0] }))
        .filter(({ page }) => !safe.includes(page));
    assert.deepEqual(missingCallSites.map(x => `functions/${x.f}: ${x.u} → page '${x.page}'`), [],
        'notification deep-link urls in functions/*.js whose page is not in SW SAFE_NOTIFICATION_PAGES');
});

test('SAFE_NOTIFICATION_PAGES matches the documented deep links ENTRY FOR ENTRY', () => {
    // `.claude/rules/notifications.md` → "Deep link": "This list and SAFE_NOTIFICATION_PAGES must match,
    // entry for entry. A security allowlist is audited against its documentation, so an allowlisted page
    // this list does not explain is the wrong way round." The test above covers one direction (every
    // sender's page is allowed); this is the other — nothing allowed that the document does not explain.
    // `index.html` was exactly that, on the list unexplained, until Nov 2026.
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const safe = (sw.match(/const SAFE_NOTIFICATION_PAGES\s*=\s*\[([^\]]*)\]/)?.[1] ?? '')
        .split(',').map(s => s.trim().replace(/^['"]|['"]$/g, ''));
    const doc = readFileSync(join(ROOT, '.claude', 'rules', 'notifications.md'), 'utf8');
    const section = doc.split(/^## Deep link\s*$/m)[1]?.split(/^## /m)[0] ?? '';
    const documented = section.split('\n').filter(l => /^- .*→/.test(l))
        .map(l => /`([^`]+)`/.exec(l.slice(l.indexOf('→')))?.[1] ?? '?')
        .map(link => link.split(/[?#]/)[0]);
    assert.ok(documented.length >= 5, `the "Deep link" list was not read (${documented.length} entries) — this checks nothing`);
    assert.deepEqual([...new Set(safe)].sort(), [...new Set(documented)].sort(),
        'SAFE_NOTIFICATION_PAGES and the documented deep links differ — allow only what the document explains');
});

test('the push notification names the BADGE asset, the ICON asset, and re-bases both onto SW scope', () => {
    // THE ONE APP SURFACE NOBODY CAN SEE FROM A TEST, AND THE ONE WITH NO GUARD ON IT.
    //
    // `.claude/rules/notifications.md` states two rules about `showNotification`'s image options, in
    // bold, with the reason beside each — and until this test nothing enforced either. Both fail the
    // same way: the push is delivered, the tap works, every suite stays green, and the notification
    // is simply WRONG on the phone. There is no console to read and no page to screenshot, because
    // the surface is drawn by the OS.
    //
    //   1 · THE BADGE MUST NOT BE THE APP ICON. Android masks the badge to a single colour in the
    //       status bar, so feeding it the full-colour `icon-192.png` produces a muddy blob. The rule
    //       reads "Never use icon-192.png as the badge"; `icon-badge.png` is the white-on-transparent
    //       silhouette that exists for it. The obvious "tidy-up" — one constant for both, since they
    //       are both the app's icon — is exactly the edit this refuses.
    //
    //   2 · BOTH MUST RESOLVE AGAINST `registration.scope`, NOT THE BARE ORIGIN. On the GitHub Pages
    //       install the app is served from `/roster-app/`, and the bare origin is a DIFFERENT, empty
    //       site that 404s. A root-relative `/icon-192.png` therefore resolves to nothing for the
    //       staff on the mirror — which is still where a large share of them open the app — and iOS
    //       falls back to a generic globe glyph in the Notification Centre. `scope` ends in '/'.
    //
    // WHAT THIS DOES NOT PROVE: that `icon-badge.png` is actually monochrome. Asserting that needs a
    // PNG decoder for one fact, which is the trade `pageCount` in print-visual.spec.js already
    // refuses. It proves the badge is a SEPARATE, PRECACHED asset from the app icon — which is the
    // documented failure, stated exactly.
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');

    // Comments FIRST. Both options are documented in-place with comments that themselves mention
    // `icon-192.png` (the badge's comment says what it must NOT be), so a scan of the raw source
    // reads the counter-example as the value and passes on code that is wrong.
    const code = sw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
    const at = code.indexOf('showNotification(');
    assert.ok(at !== -1, 'showNotification( not found in service-worker.js — re-point this guard rather than deleting it');
    const opts = code.slice(at, at + 600);

    // Guard the guard: prove the window is the options object and not 600 characters of something
    // else, or every assertion below passes by finding nothing.
    assert.ok(/body:/.test(opts) && /tag/.test(opts),
        'the showNotification window does not look like the options object — the guard has slipped');

    const valueOf = (key) => opts.match(new RegExp(`${key}:\\s*\`([^\`]*)\``))?.[1];
    const icon  = valueOf('icon');
    const badge = valueOf('badge');
    assert.ok(icon,  'no `icon:` template literal in the showNotification options');
    assert.ok(badge, 'no `badge:` template literal in the showNotification options');

    assert.ok(badge.includes('icon-v2-badge.png'),
        `the notification badge must be icon-v2-badge.png, got '${badge}'. Android masks the badge to one `
        + 'colour in the status bar; the full-colour app icon becomes a muddy blob (notifications.md).');
    assert.ok(!/icon-(v2-)?192/.test(badge),
        'the badge is the APP ICON. notifications.md: "Never use icon-v2-192.png as the badge" — it is '
        + 'masked to a single colour by Android and renders as a blob. Use icon-v2-badge.png.');
    assert.ok(icon.includes('icon-v2-192.png'),
        `the notification icon must be the app icon icon-v2-192.png, got '${icon}'`);

    for (const [name, v] of [['icon', icon], ['badge', badge]]) {
        assert.ok(v.startsWith('${self.registration.scope}'),
            `notification ${name} is '${v}' — it must resolve against self.registration.scope, not the `
            + 'bare origin. On the /roster-app/ GitHub Pages install the bare origin is a different, '
            + 'empty site, so a root-relative path 404s for every member on the mirror.');
    }

    // Both must be PRECACHED, or the mirror and an offline device fetch them over a network that may
    // not be there — and a notification arrives at precisely the moment the app is NOT open.
    //
    // The corpus is DERIVED from the warm-up calls rather than from a list of array names typed here.
    // Naming them is how this check goes quietly blind: the icons are in ICON_ASSETS, not CORE_ASSETS
    // (this test asserted the wrong pair on its first run and failed, which is the only reason that is
    // written down rather than shipped), and an array dropping OUT of the warm-up is exactly the
    // regression worth catching — a hardcoded name would keep reading a list nothing precaches.
    const arrayOf = (n) => swArray(sw, n);
    // To the CALLBACK ARROW, not to the first comma: one warm-up call passes a spread of two arrays
    // (`[...FONT_ASSETS, ...ICON_ASSETS]`), and stopping at the first comma silently captured only
    // the first of them — so the icons this test is ABOUT were the one pair it could not see.
    const warmed = [...sw.matchAll(/fetchInBatches\(([\s\S]*?),\s*\w+\s*=>/g)]
        .flatMap(m => [...m[1].matchAll(/([A-Z_]+_ASSETS)/g)].map(x => x[1]));
    assert.ok(warmed.length >= 2,
        `only ${warmed.length} asset arrays found in the warm-up — the fetchInBatches scan has stopped matching`);
    const precache = warmed.map(arrayOf).join('\n');
    for (const f of ['icon-v2-192.png', 'icon-v2-badge.png']) {
        assert.ok(precache.includes(`"./${f}"`) || precache.includes(`'./${f}'`),
            `${f} is used by the push handler and must be precached — it is not in any array the `
            + `post-activation warm-up fetches (${[...new Set(warmed)].join(', ')})`);
    }

    // And they must be two different files on disk. A badge that is a copy of the app icon satisfies
    // every assertion above by NAME while producing the exact blob the rule exists to prevent.
    const bytes = (f) => readFileSync(join(ROOT, f));
    assert.ok(!bytes('icon-v2-badge.png').equals(bytes('icon-v2-192.png')),
        'icon-v2-badge.png is byte-identical to icon-v2-192.png — the badge is the app icon under another name');
});

test('firestore.rules staffContact work-email domain matches CONFIG.WORK_EMAIL_DOMAIN', () => {
    // The Chiltern work-email domain is duplicated: CONFIG.WORK_EMAIL_DOMAIN (roster-data.js, the client
    // isChilternWorkEmail check) AND the firestore.rules staffContact validation. The comment says "keep
    // in sync" but nothing enforced it (cross-file review E2). Assert the rule references the CONFIG value
    // (backslashes stripped, since the rule escapes the dots as `\\.`).
    const rd    = readFileSync(join(ROOT, 'roster-data.js'), 'utf8');
    const rules = readFileSync(join(ROOT, 'firestore.rules'), 'utf8');
    const m = rd.match(/WORK_EMAIL_DOMAIN:\s*'([^']+)'/);
    assert.ok(m, 'CONFIG.WORK_EMAIL_DOMAIN not found in roster-data.js');
    const domain = m[1];
    assert.ok(rules.replace(/\\/g, '').includes('@' + domain),
        `firestore.rules staffContact workEmail validation must match CONFIG.WORK_EMAIL_DOMAIN ('${domain}') — the two drifted.`);
});

test('the VAPID public key is identical in functions/index.js and notif.js', () => {
    // The 87-char VAPID public key is a hardcoded literal on BOTH sides of the push system:
    //   functions/index.js — passed to setVapidDetails(), so it SIGNS every push we send
    //   notif.js           — passed to pushManager.subscribe(), so it is what each device subscribes WITH
    // A subscription is only valid for the key it was created with, so if these two ever drift, every
    // send is rejected.
    //
    // Why this needs a test rather than a comment: the failure is SILENT AND PERMANENT. `fanOutPush`
    // deliberately deletes a subscription only on 410/404 — a 401 (which is exactly what a key mismatch
    // produces) is logged and the doc is KEPT, precisely so a VAPID misconfiguration cannot wipe the
    // whole collection (v16.15). So staff simply stop receiving Huddle notifications while
    // `pushSubscriptions` still looks healthy and nothing surfaces it.
    //
    // Worse, the client's own migration path cannot rescue it either: notif.js re-subscribes when
    // `VAPID_FINGERPRINT` (the first 12 chars of ITS OWN copy) changes — so a server-side-only edit
    // moves nothing on the devices. The two literals have to be equal, and only a check like this says so.
    const fnSrc    = readFileSync(join(ROOT, 'functions/index.js'), 'utf8');
    const notifSrc = readFileSync(join(ROOT, 'notif.js'), 'utf8');
    const grab = (/** @type {string} */ src, /** @type {string} */ where) => {
        const m = src.match(/VAPID_PUBLIC_KEY\s*=\s*'([^']+)'/);
        assert.ok(m, `VAPID_PUBLIC_KEY literal not found in ${where} — re-point this guard rather than deleting it`);
        return m[1];
    };
    const server = grab(fnSrc, 'functions/index.js');
    const client = grab(notifSrc, 'notif.js');
    assert.equal(client, server,
        'VAPID public key drift: functions/index.js signs pushes with one key while notif.js subscribes ' +
        'devices with another. Every send would 401, the subscriptions would NOT be cleaned up (401 is ' +
        'deliberately non-deleting), and notifications would stop with no error anywhere.');
    // A VAPID P-256 public key is 65 raw bytes → 87 base64url chars, no padding. A truncated or
    // re-wrapped key would still be "equal on both sides" and still break every send.
    assert.match(server, /^[A-Za-z0-9_-]{87}$/,
        `VAPID public key is not a valid 87-char base64url P-256 key (got ${server.length} chars)`);
});

test('every served page carries the noindex meta, matching the X-Robots-Tag header', () => {
    // Same contract as the mirrored CSP (csp-meta-parity.test.mjs), applied to a second header: the
    // X-Robots-Tag in firebase.json only reaches Firebase Hosting, so the GitHub Pages staff mirror —
    // which cannot serve headers — would keep every page indexable if the meta were ever dropped or a
    // NEW page shipped without it. robots.txt cannot cover the mirror either (it is only honoured at an
    // ORIGIN root, and the mirror lives under /roster-app/), so this meta is that origin's ONLY signal.
    const header = readFileSync(join(ROOT, 'firebase.json'), 'utf8').match(
        /"key":\s*"X-Robots-Tag",\s*"value":\s*"([^"]+)"/);
    assert.ok(header, 'X-Robots-Tag header missing from firebase.json — the Firebase Hosting half of the contract');
    assert.match(header[1], /\bnoindex\b/, 'X-Robots-Tag must assert noindex');

    const pages   = readdirSync(ROOT).filter(f => f.endsWith('.html')).sort();
    assert.ok(pages.length >= 10, `expected the app pages and the guides, found ${pages.length}`);
    const missing = pages.filter(f => !/<meta\s+name="robots"\s+content="[^"]*\bnoindex\b/
        .test(readFileSync(join(ROOT, f), 'utf8')));
    assert.deepEqual(missing, [],
        'served pages with no noindex meta — these stay indexable on the GitHub Pages mirror, which gets no headers');
});

test('every photo a page shows from images/ is precached, so it shows offline (owner, 4 Dec 2026)', () => {
    // The Balcombe Street notice's photo was shown only once it had loaded online: a notice first opened offline had
    // only its words. Every page's `<img src="./images/…">` must be in IMAGE_ASSETS, which the warm-up fetches.
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const listed = swArray(sw, 'IMAGE_ASSETS');
    const pages = readdirSync(ROOT).filter(f => f.endsWith('.html'));
    const shown = pages.flatMap(p => [...readFileSync(join(ROOT, p), 'utf8').matchAll(/<img\b[^>]*\bsrc="(\.\/images\/[^"]+)"/g)]
        .map(m => ({ page: p, src: m[1] })));
    assert.ok(shown.length > 0, 'premise: a page shows a photo from images/ (the Balcombe Street notice)');
    const missing = shown.filter(x => !listed.includes(`"${x.src}"`) && !listed.includes(`'${x.src}'`)).map(x => `${x.page}: ${x.src}`);
    assert.deepEqual(missing, [], `photos shown but not precached, so missing offline:\n  ${missing.join('\n  ')}`);
    assert.match(sw, /fetchInBatches\(IMAGE_ASSETS, a => precache\(a, true\)\)/, 'the warm-up must fetch IMAGE_ASSETS, revalidated');
});

test('every SW-listed asset actually exists on disk (no ghost entries)', () => {
    // The membership check above is one-directional: it proves every module is LISTED, but not
    // that every LISTED path exists. A file rename that leaves a stale entry makes the warm-up
    // fetch 404 → allOk stays false → the __precache-complete marker is never written → old-version
    // caches are NEVER swept and the warm-up retries on every SW wake, silently and forever.
    // This closes that gap by asserting the reverse direction. (v16.81 debt sweep.)
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const arrayOf = (name) => swArray(sw, name);
    const LISTS = ['MANAGED_FILES', 'CORE_ASSETS', 'SUPPLEMENTARY_ASSETS', 'FONT_ASSETS', 'ICON_ASSETS', 'IMAGE_ASSETS'];
    const ghosts = [];
    for (const name of LISTS) {
        const body = arrayOf(name);
        // Every quoted string literal in the array body.
        for (const m of body.matchAll(/['"]([^'"]+)['"]/g)) {
            const raw = m[1];
            if (raw.startsWith('http')) continue;          // CDN/gstatic URLs — not local files
            const rel = raw.replace(/^\.\//, '');           // strip leading ./
            if (!existsSync(join(ROOT, rel))) ghosts.push(`${name}: ${raw}`);
        }
    }
    assert.deepEqual(
        ghosts, [],
        `SW asset lists reference files that don't exist on disk (a ghost entry disables cache sweeping):\n  ${ghosts.join('\n  ')}`
    );
});

test('APP_VERSION matches in the 2 runtime bump locations', () => {
    // roster-data.js is the authoritative source (per CLAUDE.md); the SW const names the
    // cache. The old 7 pure-comment stamps (SW line 1 + six HTML line-2) were dropped in the
    // v16.81 debt sweep — they had no runtime effect and only added per-commit diff noise.
    const rosterData = readFileSync(join(ROOT, 'roster-data.js'), 'utf8');
    const match = rosterData.match(/export const APP_VERSION = '([\d.]+)'/);
    assert.ok(match, "APP_VERSION declaration not found in roster-data.js");
    const version = match[1];

    // The DECLARATION, read whole-line: a substring check passed with the const one release behind and the
    // right number left in a comment beside it (mutation audit, 21 Dec 2026).
    const sw = readFileSync(join(ROOT, 'service-worker.js'), 'utf8');
    const declared = [...sw.matchAll(/^const APP_VERSION\s*=\s*'([^']+)';/gm)].map(m => m[1]);
    assert.deepEqual(declared, [version], `service-worker.js must declare APP_VERSION once, as '${version}'`);
});

// NO VERSION COMMENT STAMPS AND NO ?v= STRINGS (CLAUDE.md → Version bumping; hygiene audit, 20 Dec 2026).
// The two runtime locations above are the ONLY places a release number is written. A comment stamp atop a
// file (`// v30.18`, `<!-- MYB Roster v30.18 -->`) does nothing at runtime, goes stale at the next bump and
// puts every release's number into a diff; a `?v=` cache-buster is the freshness scheme this app replaced
// with `Cache-Control: no-cache` and the version-named cache — and a query string is a different cache key,
// which the worker's lists would miss. Both were dropped (v16.81) and nothing stopped either coming back:
// `// v30.18` typed atop service-worker.js stayed green everywhere, and `?v=` was caught only by accident,
// on a page's boot shim. A HISTORY note that names a release ("the old address (v27.10)", "retired v19.36")
// is not a stamp: a stamp is a WHOLE-LINE comment of a few words that ENDS on the number.
/** Every file the app serves or deploys as code: the root's .js, .css and .html, and the Cloud Functions. */
const SERVED_CODE = [
    ...readdirSync(ROOT).filter(f => /\.(js|css|html)$/.test(f) && !f.includes('.test.')),
    ...readdirSync(join(ROOT, 'functions')).filter(f => f.endsWith('.js')).map(f => `functions/${f}`),
];
/** A version stamp: a whole-line comment, up to five words, ending on a release number — or, inside a block
 *  comment, a ` * ` line that is the number alone (a longer one there is the tail of a sentence). */
const VERSION_STAMP = /^[ \t]*(?:(?:\/\/|\/\*|<!--)[ \t]*(?:[^\s()]+[ \t]+){0,5}?|\*(?!\/)[ \t]*)(?:v|version[ \t]*:?[ \t]*)?\d{1,2}\.\d{2}[ \t]*(?:\*\/|-->)?[ \t]*$/gim;
/** A cache-busting query: `?v=` or `&v=` carrying a value — a number, a `${…}` or a `' + …` join. */
const VERSION_QUERY = /[?&]v=(?:\d|\$\{|['"`]\s*\+)/g;

/** Every stamp and cache-buster in one source, as "line  text". @param {string} src */
function versionMarks(src) {
    const lineOf = (/** @type {number} */ i) => src.slice(0, i).split('\n').length;
    const code = blockCommentsOut(src, c => c.replace(/[^\n]/g, ' ')).replace(/<!--[\s\S]*?-->/g, c => c.replace(/[^\n]/g, ' '))   // a page by its own reader
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1 ');
    return [
        ...[...src.matchAll(VERSION_STAMP)].map(m => `${lineOf(m.index)}  ${m[0].trim()}`),
        ...[...code.matchAll(VERSION_QUERY)].map(m => `${lineOf(m.index)}  ${m[0]}`),
    ];
}

test('no served file carries a version comment stamp or a ?v= cache-buster', () => {
    // Guard the guard: each shape refused, and a history note, a query that is not a version, and this
    // rule written in a comment left alone.
    for (const s of ['// v30.18', '/* v30.18 */', '<!-- v30.18 -->', '// MYB Roster — Service Worker v30.18', '  // Version: 30.18',
        ' * v30.18', '<!-- MYB Roster v30.18 -->', '<script src="./page-boot.js?v=30.18">', "import('./x.js?v=' + APP_VERSION)",
        'const u = `./x.css?a=1&v=${APP_VERSION}`;']) {
        assert.equal(versionMarks(s).length, 1, `the check misses ${JSON.stringify(s)}`);
    }
    for (const s of ['x(); // retired v19.36', ' *   nobody has saved since v22.18', '// A MODULE since v24.61 (it was',
        '/* subtle lift (v18.80) */', '// No ?v= query strings: HTTP freshness is', "fetch('/api?view=1&verbose=2')",
        "const APP_VERSION = '30.18';"]) {
        assert.deepEqual(versionMarks(s), [], `the check wrongly flags ${JSON.stringify(s)}`);
    }
    // …and on a PAGE, behind the CSP line and in front of somebody's comment (test audit, 22 Dec 2026).
    assert.equal(versionMarks('<!DOCTYPE html><meta content="connect-src https://*.googleapis.com">\n<script type="module" src="./ls.js?v=3"></script>\n<style>/* a note */</style>').length, 1,
        'a page is not read past its CSP line');
    assert.ok(SERVED_CODE.includes('service-worker.js') && APP_PAGE_ENTRIES.every(p => SERVED_CODE.includes(p.file)) && SERVED_CODE.includes('functions/index.js')
        && SERVED_CODE.length > 300, `premise: the served files were found (${SERVED_CODE.length})`);

    const found = SERVED_CODE.flatMap(f => versionMarks(readFileSync(join(ROOT, f), 'utf8')).map(m => `${f}:${m}`));
    assert.deepEqual(found, [], 'the release number lives in APP_VERSION alone (roster-data.js and service-worker.js, '
        + 'written by `npm run bump`): no comment stamp, no ?v= — freshness is Cache-Control: no-cache plus the '
        + `version-named cache (CLAUDE.md → Version bumping):\n  ${found.join('\n  ')}`);
});

// EXACTLY TWO DECIMALS (tooling-4, whole-app review, Nov 2026). The worker orders its caches by integer
// segment (`isOlderVersion`, `_appCacheVersion`: 25.7 is 25.07) and CI's version job by hundredths (25.7 is
// 25.70; scripts/version-claims.mjs `hundredths` now refuses it outright). They agree on every NN.NN and on nothing else — and the bump script
// accepts any digits.digits, so `25.7` after 25.69 would have each half read it differently: the 25.69
// worker would think the new release OLDER and could sweep its cache. A release must not carry one.
const isReleaseVersion = (/** @type {string} */ v) => /^\d+\.\d{2}$/.test(v);
test('APP_VERSION is NN.NN — the one shape the worker and CI order alike', () => {
    for (const [v, ok] of [['25.64', true], ['26.00', true], ['25.7', false], ['25.640', false], ['25', false]]) {
        assert.equal(isReleaseVersion(v), ok, `the shape check is wrong about ${v}`);
    }
    const version = readFileSync(join(ROOT, 'roster-data.js'), 'utf8').match(/export const APP_VERSION = '([^']+)'/)?.[1] ?? '';
    assert.ok(isReleaseVersion(version),
        `APP_VERSION '${version}' is not two decimals (NN.NN). The service worker orders versions by integer `
        + 'segment and CI by hundredths, and the two agree only on NN.NN — bump to the next NN.NN instead.');
});

// The cross-version fallback (the NEWEST older cache, never the oldest-first caches.match) is pinned at
// RUNTIME, with two older caches so oldest and newest differ: the document branch in sw-lifecycle.test.mjs,
// JS/CSS and the cache-first branch (and their broken-storage backstops) in sw-fetch-doc.test.mjs. The text
// check that stood here could not tell which branch a string belonged to, so a revert of one stayed green.

// Every .md doc that carries a version stamp must be current to the latest 0.10 milestone (CLAUDE.md →
// "Documentation update policy"). The documents and how each stamp is found are ONE table,
// scripts/doc-stamps.mjs, which githooks/pre-commit reads too — so the hook and CI cannot check different
// documents, or the same document by different lines (18 Dec 2026; pre-commit-parity held two copies equal).
test('every versioned .md doc is current to the latest 0.10 milestone', () => {
    const app = readFileSync(join(ROOT, 'roster-data.js'), 'utf8').match(/export const APP_VERSION = '([\d.]+)'/)?.[1];
    assert.ok(app, 'APP_VERSION declaration not found in roster-data.js');
    const { milestone, stale } = staleStamps(f => (existsSync(join(ROOT, f)) ? readFileSync(join(ROOT, f), 'utf8') : null), app);
    assert.deepEqual(stale, [],
        `These docs are behind the ${milestone} 0.10 checkpoint (APP_VERSION v${app}). `
        + `Review each, apply any needed updates, then bump its version stamp:\n  ${stale.join('\n  ')}`);
});

test('every functions module only destructures symbols functions/push.js actually exports', () => {
    // The push TRANSPORT moved out of index.js at v20.52. A CommonJS require resolves at RUNTIME, so
    // a renamed or dropped export does not fail the build, the unit tests or the parse check — it
    // fails when the function first runs, which for a push sender means a notification silently not
    // being sent. Cheap to check statically; expensive to notice any other way.
    //
    // Scans EVERY functions/*.js (v20.55 — was index.js only). The domain split moved the require
    // sites into documents.js and auth-endpoints.js; a guard pinned to the old home would have gone
    // quietly vacuous, which is the exact failure mode it exists to catch in the code.
    const push = readFileSync(join(ROOT, 'functions', 'push.js'), 'utf8');
    const exp  = push.match(/module\.exports\s*=\s*\{([^}]+)\}/);
    assert.ok(exp, 'functions/push.js has no module.exports object literal');
    const exported = new Set(exp[1].split(',').map(s => s.trim().split(':')[0].trim()).filter(Boolean));

    const requireSites = [];
    for (const f of readdirSync(join(ROOT, 'functions')).filter(f => f.endsWith('.js') && f !== 'push.js')) {
        const src = readFileSync(join(ROOT, 'functions', f), 'utf8');
        const req = src.match(/const\s*\{([^}]+)\}\s*=\s*require\('\.\/push'\)/);
        if (!req) continue;
        const wanted = req[1].split(',').map(s => s.trim()).filter(Boolean);
        assert.ok(wanted.length > 0, `${f} destructured nothing from ./push`);
        requireSites.push(f);
        const missing = wanted.filter(w => !exported.has(w));
        assert.deepEqual(missing, [],
            `functions/${f} requires these from ./push but push.js does not export them: ${missing.join(', ')}`);
    }
    assert.ok(requireSites.length > 0,
        'no functions module requires ./push any more — if the transport was folded back in, delete this test');
});

test('functions/roster-members.json matches active staff in roster-data.js', async () => {
    // Dynamic import so we get the live teamMembers array without module mocks.
    const { teamMembers, CONFIG, signInMembers } = await import('../roster-data.js');
    const json = JSON.parse(readFileSync(join(ROOT, 'functions', 'roster-members.json'), 'utf8'));

    const expected = {
        cea:        teamMembers.filter(m => m.role === 'CEA'        && !m.hidden && !m.managerOnly).map(m => m.name).sort(),
        ces:        teamMembers.filter(m => m.role === 'CES'        && !m.hidden && !m.managerOnly).map(m => m.name).sort(),
        dispatcher: teamMembers.filter(m => m.role === 'Dispatcher' && !m.hidden && !m.managerOnly).map(m => m.name).sort(),
    };

    for (const grade of ['cea', 'ces', 'dispatcher']) {
        assert.deepEqual(
            [...(json[grade] ?? [])].sort(), expected[grade],
            `functions/roster-members.json ${grade} list is out of sync with roster-data.js.\n`
            + `Run: npm run generate:roster-members`
        );
    }

    // B4: the server-owned member + role lists that setupRosterAuth trusts must match roster-data.js
    // EXACTLY — drift could disable a real account or leave a claim tier client-editable. activeMembers
    // is every sign-in group in CONFIG.GRADE_ORDER, order preserved (signInMembers, roster-data.js —
    // the one list the generator and Operations both read). It used to spell out four groups here, so
    // it went on passing when "Other Staff" became a fifth, until the first row on it.
    const expectedActive = signInMembers().map(m => m.name);
    for (const grade of CONFIG.GRADE_ORDER) {
        for (const m of teamMembers.filter(t => t.role === grade && !t.hidden)) {
            assert.ok(json.activeMembers.includes(m.name), `${m.name} (${grade}) is on the roster but has no login in roster-members.json`);
        }
    }
    assert.deepEqual(
        json.activeMembers, expectedActive,
        'functions/roster-members.json activeMembers is out of sync with roster-data.js.\nRun: npm run generate:roster-members'
    );
    assert.deepEqual(json.roles?.admin,    CONFIG.ADMIN_NAMES,     'roster-members.json roles.admin != CONFIG.ADMIN_NAMES — run npm run generate:roster-members');
    assert.deepEqual(json.roles?.manager,  CONFIG.MANAGER_NAMES,   'roster-members.json roles.manager != CONFIG.MANAGER_NAMES — run npm run generate:roster-members');
    assert.deepEqual(json.roles?.designer, CONFIG.LINKS_DESIGNERS, 'roster-members.json roles.designer != CONFIG.LINKS_DESIGNERS — run npm run generate:roster-members');
    // A non-empty admin list is load-bearing: setupRosterAuth fails closed on an empty one, but catch
    // it here too so a bad edit never even deploys.
    assert.ok(Array.isArray(json.roles?.admin) && json.roles.admin.length > 0, 'roster-members.json roles.admin must be non-empty (admin lockout guard)');
    // Byte-for-byte currency against the generator — every field, including one added after this test was
    // written — is generated-copies.test.mjs's (roster-members, 18 Dec 2026). This test is the INDEPENDENT
    // reading of the rules the lists follow, so a bug in the generator cannot pass for a current file.
});

test('no unused CSS custom properties defined in :root', () => {
    const cssFiles = readdirSync(ROOT).filter(f => f.endsWith('.css'));
    const cssText = Object.fromEntries(cssFiles.map(f => [f, readFileSync(join(ROOT, f), 'utf8')]));

    // A token is only "used" if var(--token) appears in a stylesheet that is LINKED TOGETHER
    // with the defining file on some page. Checking one concatenated blob (the pre-v17.58
    // behaviour) let a dead guide-local token hide behind a SAME-NAMED token in another file
    // (the guides deliberately run their own palettes, so names like --green/--light/--bg
    // repeat across them). Link groups mirror the pages' actual <link> sets:
    const APP_GROUP = ['shared.css', 'index.css', 'admin.css', 'paycalc.css',
        'operations.css', 'settings.css', 'link-designer.css', 'newlink.css', 'links-selector.css'].flatMap(sheetFiles);   // a split sheet's every file
    const LINK_GROUPS = [
        APP_GROUP,
        ['guide-shell.css', 'guide-doc.css', 'staff-guide.css'],
        ['guide-shell.css', 'guide-doc.css', 'paycalc-guide.css'],
        ['guide-shell.css', 'railcard-guide.css'],
        ['guide-shell.css', 'rangers-guide.css'],   // missing until Nov 2026: it fell back to the app group
        ['guide-shell.css', 'fip-guide.css'],
    ];
    // Any css file not named in a group (a future addition) falls back to the app group,
    // so a brand-new stylesheet can never silently dodge the check.
    const groupsFor = (file) => {
        const gs = LINK_GROUPS.filter(g => g.includes(file));
        return gs.length ? gs : [APP_GROUP.concat(file)];
    };

    // Walk :root { } blocks PER FILE and collect (file, token) definitions.
    // :root bodies never contain nested { } (they are flat property lists).
    /** @type {Array<{file: string, token: string}>} */
    const defined = [];
    for (const f of cssFiles) {
        const css = cssText[f];
        let idx = 0;
        while (idx < css.length) {
            const rootPos = css.indexOf(':root', idx);
            if (rootPos === -1) break;
            const openBrace = css.indexOf('{', rootPos);
            if (openBrace === -1) break;
            const closeBrace = css.indexOf('}', openBrace);
            if (closeBrace === -1) break;
            const block = css.slice(openBrace + 1, closeBrace);
            const propRe = /(--[\w-]+)\s*:/g;
            let m;
            while ((m = propRe.exec(block)) !== null) defined.push({ file: f, token: m[1] });
            idx = closeBrace + 1;
        }
    }

    // Tokens intentionally defined but not yet referenced via var() in CSS — none today. An entry
    // needs a documented reason beside it, and must still be declared and still unused (checked
    // below), so the list cannot go stale: by 18 Dec 2026 four of its six had become used or gone
    // (whole-app check), and the other two were deleted.
    /** @type {Set<string>} */
    const ALLOWED_DEAD_TOKENS = new Set([]);
    const stale = [...ALLOWED_DEAD_TOKENS].filter(token => !defined.some(d => d.token === token)
        || Object.values(cssText).some(css => css && css.includes(`var(${token})`)));
    assert.deepEqual(stale, [], 'ALLOWED_DEAD_TOKENS names a token that is no longer declared, or is now used — take it off the list');

    // Every (file, token) definition must appear in a var() call within a stylesheet it is
    // actually linked with. Same-named tokens in unlinked files no longer count as usage.
    const dead = defined
        .filter(({ file, token }) => {
            if (ALLOWED_DEAD_TOKENS.has(token)) return false;
            const linked = new Set(groupsFor(file).flat());
            return ![...linked].some(f => cssText[f] && cssText[f].includes(`var(${token})`));
        })
        .map(({ file, token }) => `${token} (${file})`);
    assert.deepEqual(
        dead, [],
        `CSS custom properties defined in :root but never referenced via var() in any linked stylesheet:\n  ${dead.join('\n  ')}`
    );
});

test('Firestore collections in firebase-client.js all have firestore.rules entries', () => {
    const client = readFileSync(join(ROOT, 'firebase-client.js'), 'utf8');
    const rules  = readFileSync(join(ROOT, 'firestore.rules'), 'utf8');

    // Collection names from the COLLECTIONS constant object exported by firebase-client.js.
    // The code uses COLLECTIONS.name rather than bare string literals, so we parse the
    // object declaration instead of looking for collection(db, 'literal') calls.
    const clientCollections = new Set();
    const collectionsBlock = client.match(/export const COLLECTIONS\s*=\s*\{([^}]+)\}/);
    if (collectionsBlock) {
        const valueRe = /:\s*'(\w+)'/g;
        let m;
        while ((m = valueRe.exec(collectionsBlock[1])) !== null) clientCollections.add(m[1]);
    }

    // Sanity: the regex must have found at least one collection.
    // If COLLECTIONS is refactored, update the regex above rather than silently passing.
    assert.ok(
        clientCollections.size > 0,
        'Firestore collections test found zero collections — check the COLLECTIONS regex in sw-asset-check.test.mjs'
    );

    // Explicit match blocks from rules: match /name/{...}
    const ruleCollections = new Set();
    const rulesRe = /match\s+\/(\w+)\s*\/\{/g;
    let m;
    while ((m = rulesRe.exec(rules)) !== null) ruleCollections.add(m[1]);

    // 'databases' is the Firestore path root, not a collection name.
    const FIRESTORE_PATH_SEGMENTS = new Set(['databases']);
    const missing = [...clientCollections]
        .filter(c => !FIRESTORE_PATH_SEGMENTS.has(c) && !ruleCollections.has(c));

    assert.deepEqual(
        missing, [],
        `Collections in COLLECTIONS constant but missing from firestore.rules:\n  ${missing.join('\n  ')}`
    );
});

// ──────────────────────────────────────────────────────────────────────────────
// The <link rel="modulepreload"> hints are GENERATED (25 Nov 2026): `npm run generate:copies`
// writes each app page's SDK tags and, for the deepest graphs, the whole local static graph
// (scripts/generate-copies.mjs → module-preloads; which pages: `preloads` in scripts/app-pages.mjs),
// and generated-copies.test.mjs fails a page that is not what it would write. Until then the lists
// were kept by hand and this file held each one to the real graph, which is now how they are made.
// What stays here is checked WITHOUT the generator, so a bug in it cannot pass for a current page.
// ──────────────────────────────────────────────────────────────────────────────

/** The gstatic Firebase SDK modules firebase-client.js imports STATICALLY (excludes dynamic
 *  import() like firebase-storage, which is intentionally lazy and must NOT be preloaded). These
 *  are exactly the SDK modules a page's <head> must modulepreload to flatten the load waterfall. */
function requiredGstaticModules() {
    const client = readFileSync(join(ROOT, 'firebase-client.js'), 'utf8');
    // `from '…'` = a static import; a dynamic `import('…')` has no `from`, so it's excluded.
    return [...client.matchAll(/\bfrom\s*['"]https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+)\.js['"]/g)]
        .map(x => x[1]);
}

// A SHALLOW reading of the graph, independent of the generator's walker: a preloading page preloads
// the module its HTML loads (or what its boot shim imports) and everything that module imports directly.
// A walker that stopped short — a regex that missed a multi-line import, say — fails here first.
for (const p of APP_PAGE_ENTRIES.filter(e => e.preloads)) {
    test(`${p.file} preloads its coordinator and every module the coordinator imports directly`, () => {
        const html = readFileSync(join(ROOT, p.file), 'utf8');
        const preloaded = new Set([...html.matchAll(/<link rel="modulepreload" href="\.\/([^"]+)"/g)].map(x => x[1]));
        // Paused (`pausedBy`), the page is its boot and the paused card: the coordinator is never loaded, so not preloaded.
        const paused = pausedPages((f) => readFileSync(join(ROOT, f), 'utf8')).has(p.file);
        const entry = paused ? /** @type {string} */ (p.boot) : p.coordinator;
        const src = stripComments(readFileSync(join(ROOT, entry), 'utf8'));
        const direct = [...src.matchAll(/\bfrom\s*["']\.\/([^"']+\.js)["']/g)].map(x => x[1]);
        assert.ok(direct.length >= (paused ? 2 : 4), `${entry}: read ${direct.length} direct imports — the reading is wrong`);
        const missing = [...(paused ? [] : [p.coordinator]), ...direct].filter(f => !preloaded.has(f));
        if (paused) assert.ok(!preloaded.has(p.coordinator), `${p.file} is paused yet preloads ${p.coordinator}`);
        assert.deepEqual(missing, [], `${p.file} does not preload ${missing.join(', ')} — run npm run generate:copies`);
    });
}

/** Every served APP page (the guides load no modules and no SDK). Read from the filesystem
 *  rather than listed, so a page added later joins these checks by existing — the same reason
 *  page-contract-parity.test.mjs enumerates rather than lists. */
const GUIDE_PAGES = new Set(GUIDE_PAGE_ENTRIES.map(p => p.file));   // scripts/app-pages.mjs (v24.52)
/** Served pages that are only a redirect to a renamed one — no scripts, so no SDK to preload.
 *  Why they exist, and the contract they DO owe: page-contract-parity.test.mjs → LEGACY_REDIRECTS. */
const LEGACY_REDIRECTS = new Set(REDIRECT_PAGES.map(p => p.file));
/** Pages that are a message, not the app (moved.html): one classic script, no module, so no SDK either. */
const NOTICE_ONLY = new Set(NOTICE_PAGES.map(p => p.file));
const APP_PAGES = readdirSync(ROOT)
    .filter(f => f.endsWith('.html') && !GUIDE_PAGES.has(f) && !LEGACY_REDIRECTS.has(f) && !NOTICE_ONLY.has(f))
    .sort();

/** The ONE pinned SDK version firebase-client.js imports. */
function pinnedSdkVersion() {
    const client = readFileSync(join(ROOT, 'firebase-client.js'), 'utf8');
    const versions = new Set(
        [...client.matchAll(/gstatic\.com\/firebasejs\/([\d.]+)\//g)].map(x => x[1])
    );
    assert.equal(versions.size, 1, `firebase-client.js references multiple SDK versions: ${[...versions].join(', ')}`);
    return [...versions][0];
}

// ── EVERY app page must preload the Firebase SDK (v21.76) ──────────────────────────────────────
//
// This was checked per page, by three near-identical copies covering index/paycalc/links, so the
// four pages that carry SDK hints alone would have joined none of them — a page can now only opt
// out of the check by not existing. The measurement that made the hints mandatory: modules are
// discovered in a WATERFALL, the SDK sits five levels down, and a page without the hint does not
// START fetching it for 1.4-2.4s. Nothing on the page can finish before the SDK does, so
// DOMContentLoaded moves with it, one for one.
for (const page of APP_PAGES) {
  test(`${page} preloads the gstatic Firebase SDK at the version firebase-client.js pins`, () => {
    const version = pinnedSdkVersion();
    const html = readFileSync(join(ROOT, page), 'utf8');
    const preloadedSdk = [...html.matchAll(
        /<link rel="modulepreload" href="https:\/\/www\.gstatic\.com\/firebasejs\/([\d.]+)\/(firebase-[a-z]+)\.js" crossorigin>/g
    )];

    for (const [, v, mod] of preloadedSdk) {
        assert.equal(v, version, `${page} preloads ${mod} at ${v} but firebase-client.js uses ${version}`);
    }
    const preloadedMods = new Set(preloadedSdk.map(x => x[2]));
    for (const mod of requiredGstaticModules()) {
        assert.ok(preloadedMods.has(mod),
            `${page} is missing a modulepreload for ${mod}.js (firebase-client.js imports it statically). ` +
            `Without it the SDK is not discovered until the module chain reaches firebase-client.js.`);
    }
  });
}

// ──────────────────────────────────────────────────────────────────────────────
// Privacy guard: real payslip figures (the payslip actuals must live ONLY in the test
// fixture (the gitignored test-fixtures/payslip-actuals.local.js), never
// exported from served production JS. Moved out of roster-data.js at v14.68; this
// asserts it can't creep back in.
// ──────────────────────────────────────────────────────────────────────────────
test('roster-data.js does not export the payslip actuals (they stay in the test fixture)', () => {
    const src = readFileSync(join(ROOT, 'roster-data.js'), 'utf8');
    // ANY `*_ACTUALS` EXPORT, not one spelling (v23.96). What this guard defends against is a
    // REVERT — somebody restoring the pre-v23.71 block out of git history, which carries the export
    // name used then, off a colleague's surname. Matching only the current name would have let that
    // through, so the rename would have quietly disarmed the guard. Naming the old spelling here
    // would work and would also put that surname back into public source beside the words "payslip
    // figures", which is the thing being removed. A wildcard closes both: it catches the old name,
    // any future one, and spells none of them.
    const NAMES = String.raw`[A-Z][A-Z0-9_]*_ACTUALS`;
    const exportsDecl = new RegExp(String.raw`export\s+(?:const|let|var|function)\s+${NAMES}\b`).test(src);
    const exportsList = new RegExp(String.raw`export\s*\{[^}]*\b${NAMES}\b[^}]*\}`).test(src);
    assert.ok(
        !exportsDecl && !exportsList,
        'Real payslip figures must NOT be exported from roster-data.js — they belong only in the ' +
        'gitignored test-fixtures/payslip-actuals.local.js, never in served production JS.',
    );
});

// THE GITIGNORE IS THE PROTECTION NOW, SO THE GITIGNORE IS WHAT HAS TO BE GUARDED (v23.71).
//
// `firebase.json`'s `test-fixtures/**` exclusion governs Firebase Hosting and cannot express a
// decision for the GitHub Pages mirror, which publishes the repository root with no ignore list —
// so while the payslip fixture was committed it was served there, measured at HTTP 200 against a
// 404 on the canonical origin. Keeping the bytes out of the repository is the only rule BOTH
// origins obey, and a deleted line in `.gitignore` would silently re-open it the next time
// somebody ran `git add -A` on a machine that has the file.
//
// This cannot see whether a real fixture exists (it does not, on any checkout but the owner's).
// What it can assert is that the rule protecting it is still written down.
test('.gitignore still excludes the real payslip fixture', () => {
    const gi = readFileSync(join(ROOT, '.gitignore'), 'utf8');
    assert.ok(/^\*\.local\.js\s*$/m.test(gi),
        'the `*.local.js` rule is gone from .gitignore. It is what keeps real payslip figures out of\n'
        + 'the repository — and therefore off the GitHub Pages mirror, which serves the repo root and\n'
        + 'obeys no ignore list. Restore it before committing anything from test-fixtures/.');
    assert.ok(!existsSync(join(ROOT, 'test-fixtures', 'payslip-actuals.js')),
        'test-fixtures/payslip-actuals.js is back. The real payslip figures left the tree at v23.71;\n'
        + 'the local copy belongs at test-fixtures/payslip-actuals.local.js, which is gitignored.');
});
