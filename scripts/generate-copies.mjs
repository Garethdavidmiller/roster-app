#!/usr/bin/env node
// @ts-check
/**
 * generate-copies.mjs — `npm run generate:copies` — WRITE the facts this repo keeps in more than one
 * file, from the one place each is edited.
 *
 * ── WHY ────────────────────────────────────────────────────────────────────────────────────────
 *
 * The app has no build step (CLAUDE.md → "No bundler"), so a fact two files need is written in both,
 * and a "parity" test used to fail when somebody edited one and forgot the other. That catches the
 * drift after the fact and still leaves a human to make every copy by hand. Where a script can write
 * the second copy, it now does: the copy cannot drift, and there is one place to edit. The output is
 * COMMITTED, nothing runs at deploy or in the browser, and a test fails, naming this command, when the
 * committed output is not what this script would write now. ONE command writes every copy: the roster
 * members, the guide search index and the file index had commands of their own, each with its own
 * currency test and hook step, until 18 Dec 2026 — `generate:roster-members`, `generate:guide-index` and
 * `generate:file-index` are kept as other names for this one, so no instruction that names them is wrong.
 *
 * ── WHAT IT WRITES, AND FROM WHERE ─────────────────────────────────────────────────────────────
 *
 * Each entry in COPIES below is one fact. Its function is handed `read(path)` — the file as it is
 * now — and returns every file it owns with its whole new content. Most own a REGION of a
 * hand-written file, and leave everything else in that file byte-for-byte alone.
 *
 *   mammoth-version
 *              the URL huddle.js loads Mammoth from, and the folder the firebase.json CSP `script-src`
 *              allows (`…/npm/mammoth@<version>/`), from the Cloud Function's exact pin in
 *              functions/package.json — ONE pin for the converter on both sides of the network (18 Dec
 *              2026; huddle.js was a second, held to it by dependency-pin-parity.test.mjs). A version moved
 *              in one place alone was refused by the browser, and the Word Huddle uploaded download-only.
 *              Runs before csp-meta, so every page's <meta> follows the header it writes. After a move, run
 *              `node scripts/generate-sri.mjs --apply` for the new file's integrity (it needs the network);
 *              functions-surface.test.mjs fails until it has been.
 *
 *   csp-meta   every served page's <meta http-equiv="Content-Security-Policy">, from the
 *              Content-Security-Policy HEADER in firebase.json, minus the directives a <meta> CSP
 *              cannot carry. The GitHub Pages mirror serves no headers, so the <meta> is the only
 *              policy it applies (csp-meta-parity.test.mjs said why; now this file does).
 *
 *   module-preloads
 *              every app page's <link rel="modulepreload"> tags, between its GENERATED markers: the
 *              Firebase SDK modules firebase-client.js imports statically, at the version it pins
 *              and then the page's whole local static import graph. Without the hints the browser
 *              discovers modules in a waterfall, one level at a time. Measured on 25 Dec 2026, a first visit
 *              with nothing kept: at a phone's 120 ms a page is usable 0.3 to 0.6 s sooner (Settings 1.09 s to
 *              0.67 s at 30 Mbps), and still 0.6 s sooner on a 1.6 Mbps line. They were hand-kept lists of
 *              up to ninety lines, on four pages, until the generator wrote them. THEY STAND BELOW THE
 *              STYLESHEETS on every page (sw-asset-check.test.mjs): nothing is painted before the styles are
 *              in, and asked for after a hundred modules they came at 3.7 s, not 1.6 s, at 1.6 Mbps.
 *
 *   sdk-version
 *              every `firebasejs/<version>/` URL firebase-client.js imports, and `FIREBASE_SDK_VERSION` in
 *              service-worker.js — the name of the worker's SDK cache — from package.json's exact
 *              `firebase` pin, the npm package the rules tests drive the emulator with and the type-checker
 *              reads: ONE pin, so the rules are proved on the SDK staff run (18 Dec 2026; the copies were
 *              held equal by dependency-pin-parity.test.mjs and the hook). A worker on the old name would warm
 *              the old SDK's files while every page imports the new one's. Runs before module-preloads.
 *
 *   sw-app-files
 *              `APP_FILES` in service-worker.js — every app page, the stylesheets it links, and every
 *              local module it can load: its static imports, its `import('./…')` calls and its
 *              <script src>, walked from each scripts/app-pages.mjs entry — minus what
 *              SUPPLEMENTARY_ASSETS lists (the guides' files and DOMPurify, warmed after the core).
 *              Both the network-first match set and the core precache spread it. The modules were
 *              two hand-kept lists until 25 Nov 2026, and every merge of two branches that each added
 *              one conflicted in them; the pages and their stylesheets joined on 26 Nov 2026. One file
 *              per line, sorted within each group, so two such branches seldom touch the same line.
 *
 *   sw-retired
 *              `RETIRED_ADDRESSES` in service-worker.js — every old address a page has moved from (REDIRECT_PAGES
 *              and RETIRED_REDIRECTS in scripts/app-pages.mjs) and where it now lives. The worker answers a visit
 *              to one with a redirect before it looks in any cache (21 Dec 2026): before, it warmed each old address
 *              and Firebase's 301 stored a whole second copy of the page it leads to (two of the Calendar and one
 *              of the Link Designer, ~286 KB on every device, every release).
 *
 *   rules-page-ids
 *              the first line of `pvCountIds()` in firestore.rules — one analytics id per app page,
 *              each page's `id` in scripts/app-pages.mjs. A page missing there counted nothing, and
 *              the refused write was silent. The document and guide ids on the lines below it stay
 *              hand-written: firestore-contract-parity.test.mjs holds them to NAV_GUIDES and the openers,
 *              and every id, page or not, to its hand-written `is int` line in the pv_ rule.
 *
 *   rules-other-flavours
 *              the flavour alternation `(TRG|IND|…)( RDW)?` the firestore.rules `other` override value
 *              must match, from `OTHER_FLAVOURS` in other-day.js — the documented single source, from
 *              which the client builds its own grammar. A flavour added there alone composed a value
 *              the rules refused, as a permission error (firestore-contract-parity.test.mjs compared them).
 *
 *   rules-other-staff
 *              the list in `otherStaffNames()` in firestore.rules — every `otherStaff: true` row of
 *              teamMembers, by name. Only those records may save an email on a domain other than
 *              Chiltern's (owner, 12 Dec 2026), and the rules cannot read the member table, so they
 *              carry this copy of it. An Other Staff login added without it would be refused their
 *              own address, as a permission error.
 *
 *   guide-back
 *              `DESTINATIONS` in guide-back.js — the pages a guide's ← may return to, each page's file
 *              from scripts/app-pages.mjs and its name from the drawer (`pageName`, nav-destinations.js).
 *              Still a FIXED list in the file, because it is the allowlist that stops `?from=` naming
 *              somewhere else; written here, it can no longer fall a page behind, as it did Overtime.
 *
 *   page-badges
 *              every app page's About badge (`.lightbox-badge` in #iconLightbox — the drawer pill's
 *              emoji and words), from the page's pill in NAV_PAGES (nav-destinations.js): a page is one
 *              emoji and one name wherever it is named (css-tokens.md). Not the Calendar, whose header is the logo and whose About
 *              badge names Team Week View. page-identity-parity.test.mjs compared them until 3 Dec 2026.
 *
 *   playwright-ignore
 *              `testIgnore` in playwright.config.mjs — every spec an opt-in config owns (its top-level
 *              `testMatch`, at the root or in e2e/), so the default run, and playwright.webkit.mjs which
 *              spreads it, never runs another lane's spec. visual-webkit.spec.js once leaked into three
 *              lanes that way. runner-parity.test.mjs compared the two until 4 Dec 2026. Not served.
 *
 *   early-start
 *              the tags that start page-shell.js and preload its imports, between their GENERATED markers, on every
 *              page with a boot shim (`earlyStart`).
 *
 *   stylesheets
 *              every app page's <link rel="stylesheet"> tags, between its GENERATED markers: shared.css,
 *              then the page's `alsoCss`, then its own `css`, each sheet as the files STYLESHEET_PARTS
 *              lists for it (scripts/app-pages.mjs). The link order IS the cascade, so a sheet split into
 *              parts is linked whole and in order on every page by construction (16 Dec 2026; nine
 *              hand-kept blocks before, which page-contract-parity.test.mjs compared). Served: a bump.
 *
 *   upload-cap
 *              the document upload cap — the `request.resource.size` check in storage.rules' one document block and
 *              `MAX_FILE_BYTES` in functions/index.js — from `MAX_UPLOAD_MB` in doc-upload.js, where the
 *              browser refuses the file at the picker. A browser cap above Storage's lets the admin wait out
 *              a whole upload refused on its last byte; a Function cap apart from both refuses Power Automate's
 *              Huddle alone (upload-cap-parity.test.mjs compared the five until 18 Dec 2026). Every sentence
 *              naming the limit is built from the constant in its own file. Served and deployed: a bump, and
 *              the Functions and Storage rules deploy.
 *
 *   hosting-skips
 *              deploy-hosting.yml's `paths-ignore` — what a change alone does not deploy — and e2e.yml's
 *              version-job exclusion — what a change alone needs no version for — from firebase.json's
 *              `hosting.ignore` (`hostingSkips`, `STILL_BUMPS` below). Three hand-kept lists until 18 Dec
 *              2026, which hosting-ignore-parity and workflow-hygiene held to one another. Not served.
 *
 *   ci-shards
 *              every browser lane's `{ project, shard, shards, weights }` matrix — e2e.yml's smoke and webkit
 *              jobs, deploy-hosting.yml's smoke and webkit-nightly.yml — from each
 *              Playwright config's projects and scripts/ci-shards.mjs (the weights, and `laneFor`: which
 *              workflow runs which project). Hand-kept lists until 18 Dec 2026, held to the configs and to one
 *              another by about twenty workflow-hygiene tests. Not served.
 *
 *   e2e-md-reads
 *              `E2E_MD_READS` in e2e.yml's guard — every `.md` a browser spec or helper reads, which a
 *              documentation-only pull request must not skip the browsers for — from the specs themselves.
 *              Hand-kept until 18 Dec 2026, held to the specs by workflow-hygiene.test.mjs. Not served.
 *
 *   welcome-emails
 *              the four ready-made welcome emails in .claude/skills/new-starter/ (one per grade a
 *              colleague signs in under), below each one's own hand-written header, from the general
 *              template welcome-email.html with that grade's either/or choices made. Not served.
 *              welcome-email-parity.test.mjs holds the RULES the copies follow.
 *
 *   roster-members
 *              functions/roster-members.json — the SERVER's copy of the roster and its claim tiers —
 *              from teamMembers and CONFIG (scripts/generate-roster-members.mjs says what each list is for).
 *
 *   guide-index
 *              guide-index.js, the drawer's cross-guide search index, from the guide pages
 *              (scripts/generate-guide-index.mjs; guide-index-parity.test.mjs holds what it must be true of).
 *
 *   file-index
 *              docs/FILE_INDEX.md: a row for every root and Functions module that has none, none for one
 *              that has gone, and the export lines rewritten from the code (scripts/generate-file-index.mjs).
 *              Every hand-written row is left as written. Last, because it reads every module.
 *
 * ── RUNNING IT ─────────────────────────────────────────────────────────────────────────────────
 *
 *   npm run generate:copies     writes whatever is out of date, and names each file it wrote
 *
 * A changed SERVED file (an .html, .js or .css the app serves) still needs a version bump, exactly
 * as a hand edit would (CLAUDE.md → "Version bumping").
 *
 * Checked by generated-copies.test.mjs (CI) and by githooks/pre-commit (the commit, as staged).
 * Importing this module writes nothing; only running it as a script does.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { APP_PAGES, REDIRECT_PAGES, RETIRED_REDIRECTS, servedFiles, sheetFiles } from './app-pages.mjs';
import { gradeForRole, teamMembers, isOtherStaff } from '../roster-data.js';
import { NAV_PAGES, pageName } from '../nav-destinations.js';
import { OTHER_FLAVOURS } from '../other-day.js';
import { buildRosterMembers } from './generate-roster-members.mjs';
import { guideIndexSource } from './generate-guide-index.mjs';
import { INDEX, diskOf, planFileIndex, untrackedModules } from './generate-file-index.mjs';
import { SHARD_WEIGHTS, LANE_JOBS, laneFor } from './ci-shards.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** @typedef {(path: string) => string} Reader */
/** @typedef {Array<[file: string, content: string]>} Owned */

/**
 * Replace the ONE match of `re` in `src`, or throw saying which file has changed shape. A pattern
 * that matched nothing would leave the copy unwritten and the check green, so a miss is an error.
 * @param {string} src @param {RegExp} re @param {(m: RegExpMatchArray) => string} by @param {string} file @param {string} what
 */
function replaceOne(src, re, by, file, what) {
    const all = [...src.matchAll(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'))];
    if (all.length !== 1) {
        throw new Error(`${file}: expected ONE ${what}, found ${all.length} — generate-copies.mjs cannot place the copy`);
    }
    const m = all[0];
    const at = /** @type {number} */ (m.index);
    return src.slice(0, at) + by(m) + src.slice(at + m[0].length);
}

// ── mammoth-version ─────────────────────────────────────────────────────────────────────────────

/** An exact `X.Y.Z` pin from a manifest, or a refusal naming it. @param {Reader} read @param {string} file
 *  @param {'dependencies'|'devDependencies'} field @param {string} name @returns {string} */
function exactPin(read, file, field, name) {
    const v = JSON.parse(read(file))[field]?.[name];
    if (!/^\d+\.\d+\.\d+$/.test(String(v))) throw new Error(`${file} pins ${name} as "${v}" — pin an exact version: generate-copies.mjs writes it into the app`);
    return v;
}

/** THE Mammoth version: the Cloud Function's exact pin (functions/package.json). One document converts on both sides of
 *  the network, so the browser's copy follows the server's. @param {Reader} read @returns {string} */
export const mammothVersion = (read) => exactPin(read, 'functions/package.json', 'dependencies', 'mammoth');

/** @param {Reader} read @returns {Owned} */
function mammothPins(read) {
    const version = mammothVersion(read);
    const huddle = replaceOne(read('huddle.js'), /(https:\/\/cdn\.jsdelivr\.net\/npm\/mammoth@)[^/'"\s]+\//,
        m => `${m[1]}${version}/`, 'huddle.js', 'Mammoth CDN URL');
    const csp = replaceOne(read('firebase.json'), /(https:\/\/cdn\.jsdelivr\.net\/npm\/mammoth@)[^/"\s]+\//,
        m => `${m[1]}${version}/`, 'firebase.json', 'Mammoth folder in the CSP');
    return [['huddle.js', huddle], ['firebase.json', csp]];
}

// ── csp-meta ────────────────────────────────────────────────────────────────────────────────────

/** Directives a <meta http-equiv="Content-Security-Policy"> cannot express: browsers ignore them
 *  there, so writing them would imply a protection the mirror does not get. */
export const META_INCOMPATIBLE = Object.freeze(['frame-ancestors', 'report-uri', 'report-to', 'sandbox']);

/** The firebase.json Content-Security-Policy header value. @param {Reader} read */
export function headerCsp(read) {
    const fb = JSON.parse(read('firebase.json'));
    for (const h of fb.hosting?.headers ?? [])
        for (const kv of h.headers ?? [])
            if (kv.key === 'Content-Security-Policy') return String(kv.value);
    throw new Error('firebase.json: no Content-Security-Policy header to copy');
}

/** The header with the meta-incompatible directives taken out, every other byte kept.
 *  @param {string} header */
export function metaCspFor(header) {
    if (header.includes('"')) throw new Error('firebase.json: the CSP header holds a double quote, which would end the <meta> attribute');
    return header.split(';').map(s => s.trim()).filter(Boolean)
        .filter(d => !META_INCOMPATIBLE.includes(d.split(/\s+/)[0].toLowerCase()))
        .map(d => `${d};`).join(' ');
}

const CSP_COMMENT = '<!-- CSP mirrors the firebase.json header so the GitHub Pages mirror (which cannot serve HTTP headers) '
    + 'gets the same policy, and the CSP travels with the HTML through the SW cache. GENERATED: edit the header in '
    + 'firebase.json and run npm run generate:copies, never this line. -->';

/** @param {Reader} read @returns {Owned} */
function cspMeta(read) {
    const meta = metaCspFor(headerCsp(read));
    return servedFiles().map(file => {
        const src = read(file);
        const count = (src.match(/http-equiv=["']Content-Security-Policy["']/gi) || []).length;
        if (count !== 1) throw new Error(`${file}: carries ${count} CSP <meta> tags, not one`);
        // The comment line above the tag is part of the copy: it is what tells an editor not to edit.
        const out = replaceOne(src,
            /^([ \t]*)<!-- CSP mirrors the firebase\.json header[^\n]*-->\n([ \t]*)<meta http-equiv="Content-Security-Policy" content="[^"]*">/m,
            m => `${m[1]}${CSP_COMMENT}\n${m[2]}<meta http-equiv="Content-Security-Policy" content="${meta}">`,
            file, 'CSP comment line followed by its <meta> tag');
        return /** @type {[string, string]} */ ([file, out]);
    });
}

// ── module-preloads and sdk-version ─────────────────────────────────────────────────────────────

/**
 * The ONE Firebase SDK version (package.json's pin, which firebase-client.js must already import — `sdkVersion`
 * writes it there first), and the SDK modules firebase-client.js imports STATICALLY
 * (`from '…'`). A dynamic `import('…')` — firebase-storage, lazy on purpose — has no `from`, so it is
 * never preloaded. Sorted, so the tags do not move when an import line does.
 * @param {Reader} read @returns {{ version: string, modules: string[] }}
 */
export function firebaseSdk(read) {
    const client = read('firebase-client.js');
    const version = exactPin(read, 'package.json', 'devDependencies', 'firebase');
    const versions = [...new Set([...client.matchAll(/gstatic\.com\/firebasejs\/([\d.]+)\//g)].map(m => m[1]))];
    if (versions.join() !== version) throw new Error(`firebase-client.js imports Firebase SDK ${versions.join(', ') || '(none)'}, not package.json's ${version} — run npm run generate:copies`);
    const modules = [...new Set([...client.matchAll(/\bfrom\s*['"]https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/(firebase-[a-z]+)\.js['"]/g)].map(m => m[1]))].sort();
    if (!modules.length) throw new Error('firebase-client.js imports no Firebase SDK module statically — the reading is wrong');
    return { version, modules };
}

/**
 * The LOCAL (`./…js`/`.mjs`) modules one file asks for: static `import … from` / `export … from`
 * (multi-line too) and side-effect imports always; `import('./…')` calls only when `dynamic` is set.
 * Comments are stripped first: a path written in a JSDoc ("re-exported from './foo.js'") would
 * otherwise add a phantom module. `://` is kept so a URL is not mangled. Patterns, not a parser, because
 * this runs with nothing installed; generated-copies.test.mjs holds it to a real parser over every file.
 * @param {string} src @param {boolean} [dynamic] @returns {string[]}
 */
export function localImports(src, dynamic = false) {
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    return [
        ...[...code.matchAll(/\bfrom\s*["']([^"']+)["']/g)].map(m => m[1]),
        ...[...code.matchAll(/^\s*import\s*["']([^"']+)["']/gm)].map(m => m[1]),
        ...(dynamic ? [...code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)].map(m => m[1]) : []),
    ].filter(p => p.startsWith('./') && /\.m?js$/.test(p)).map(p => p.slice(2));
}

/**
 * THE ONE IMPORT WALKER: every local module reachable from `entries` (`localImports`), the entries
 * included. A file that cannot be read is a module that does not exist, so it is left out, and the
 * page's own import of it fails louder than this would.
 * @param {Reader} read @param {string[]} entries @param {{ dynamic?: boolean, skip?: Set<string> }} [opts] @returns {Set<string>}
 */
function localModuleGraph(read, entries, { dynamic = false, skip = new Set() } = {}) {
    const seen = new Set();
    /** @param {string} file */
    const walk = (file) => {
        if (seen.has(file) || skip.has(file)) return;
        let src;
        try { src = read(file); } catch { return; }
        seen.add(file);
        for (const dep of localImports(src, dynamic)) walk(dep);
    };
    for (const entry of entries) walk(entry);
    return seen;
}

/** The static local module graph from one entry (`localModuleGraph`, no dynamic imports).
 *  @param {Reader} read @param {string} entry @returns {Set<string>} */
export function staticLocalGraph(read, entry) {
    return localModuleGraph(read, [entry]);
}

/** The local modules a page preloads: its graph from the module the HTML loads, minus a boot shim
 *  (the script tag itself, already being fetched), `.js` only. Sorted.
 *  @param {Reader} read @param {import('./app-pages.mjs').AppPage} page */
export function localPreloads(read, page) {
    const graph = localModuleGraph(read, [page.boot ?? page.coordinator]);
    if (page.boot) graph.delete(page.boot);
    return [...graph].filter(f => f.endsWith('.js')).sort();
}

const PRELOADS_BEGIN = '<!-- GENERATED module preloads: npm run generate:copies writes every line down to the END marker, '
    + 'from firebase-client.js and this page\'s imports. Never edit them by hand. -->';
const PRELOADS_END = '<!-- END GENERATED module preloads -->';

const EARLY_BEGIN = '<!-- GENERATED early start: npm run generate:copies writes every line down to the END marker, from '
    + 'page-shell.js and its imports. What every page shares starts here, before this page\'s own script and Firebase '
    + '(page-shell.js says why). Never edit them by hand. -->';
const EARLY_END = '<!-- END GENERATED early start -->';

/**
 * THE EARLY START (page-shell.js): the script tag and a preload for each module it imports, all at high priority, or the
 * browser would find those only once page-shell.js had arrived, behind everything else the head asks for. Every page
 * with a boot shim has one; the Calendar's coordinator imports the shell itself.
 * @param {Reader} read @param {import('./app-pages.mjs').AppPage} page @returns {string[]} the tags, or none
 */
export function earlyStart(read, page) {
    if (!page.boot) return [];
    const graph = [...staticLocalGraph(read, 'page-shell.js')].filter(f => f !== 'page-shell.js').sort();
    return ['<script type="module" async src="./page-shell.js" fetchpriority="high"></script>',
        ...graph.map(f => `<link rel="modulepreload" href="./${f}" fetchpriority="high">`)];
}

/** @param {Reader} read @returns {Owned} */
function earlyStarts(read) {
    return APP_PAGES.filter(page => page.boot).map(page => [page.file, replaceOne(read(page.file),
        /^([ \t]*)<!-- GENERATED early start[^\n]*-->\n[\s\S]*?^[ \t]*<!-- END GENERATED early start -->/m,
        m => [EARLY_BEGIN, ...earlyStart(read, page), EARLY_END].map(l => m[1] + l).join('\n'),
        page.file, 'GENERATED early start region')]);
}

/** @param {Reader} read @returns {Owned} */
function modulePreloads(read) {
    const { version, modules } = firebaseSdk(read);
    const sdk = modules.map(m => `<link rel="modulepreload" href="https://www.gstatic.com/firebasejs/${version}/${m}.js" crossorigin>`);
    return APP_PAGES.map(page => {
        // Not one the early start hints already.
        const early = earlyStart(read, page).join('\n');
        const local = localPreloads(read, page).filter(f => !early.includes(`href="./${f}"`));
        const tags = [...sdk, ...local.map(f => `<link rel="modulepreload" href="./${f}">`)];
        const out = replaceOne(read(page.file),
            /^([ \t]*)<!-- GENERATED module preloads[^\n]*-->\n[\s\S]*?^[ \t]*<!-- END GENERATED module preloads -->/m,
            m => [PRELOADS_BEGIN, ...tags, PRELOADS_END].map(l => m[1] + l).join('\n'),
            page.file, 'GENERATED module preloads region');
        // A hint outside the two generated regions is a hand-kept list again, checked by nothing.
        const all = (out.match(/rel="modulepreload"/g) || []).length - earlyStart(read, page).filter(t => t.startsWith('<link')).length;
        if (all !== tags.length) {
            throw new Error(`${page.file}: ${all - tags.length} <link rel="modulepreload"> outside its GENERATED region — `
                + 'delete it: the generator writes every one the page needs');
        }
        return /** @type {[string, string]} */ ([page.file, out]);
    });
}

const SHEETS_BEGIN = '<!-- GENERATED stylesheets: npm run generate:copies writes every line down to the END marker, from '
    + 'scripts/app-pages.mjs (shared.css, the page\'s alsoCss, its own sheet, each as STYLESHEET_PARTS lists it). '
    + 'The order is the cascade. Never edit them by hand. -->';
const SHEETS_END = '<!-- END GENERATED stylesheets -->';

/** The stylesheet FILES an app page links, in cascade order: shared.css's parts, then each `alsoCss` sheet's, then
 *  its own sheet's. @param {import('./app-pages.mjs').AppPage} page @returns {string[]} */
export const pageSheetLinks = (page) => ['shared.css', ...(page.alsoCss ?? []), page.css].flatMap(sheetFiles);

/** @param {Reader} read @returns {Owned} */
function stylesheets(read) {
    return APP_PAGES.map(page => {
        const tags = pageSheetLinks(page).map(f => `<link rel="stylesheet" href="./${f}">`);
        const out = replaceOne(read(page.file),
            /^([ \t]*)<!-- GENERATED stylesheets[^\n]*-->\n[\s\S]*?^[ \t]*<!-- END GENERATED stylesheets -->/m,
            m => [SHEETS_BEGIN, ...tags, SHEETS_END].map(l => m[1] + l).join('\n'),
            page.file, 'GENERATED stylesheets region');
        // A stylesheet outside the markers is a hand-kept list again — and a cascade nothing orders.
        const all = (out.match(/rel="stylesheet"/g) || []).length;
        if (all !== tags.length) {
            throw new Error(`${page.file}: ${all - tags.length} <link rel="stylesheet"> outside its GENERATED region — `
                + 'delete it, or name the sheet in the page\'s entry in scripts/app-pages.mjs (`css`, `alsoCss`, STYLESHEET_PARTS)');
        }
        return /** @type {[string, string]} */ ([page.file, out]);
    });
}

/** @param {Reader} read @returns {Owned} */
function sdkVersion(read) {
    const version = exactPin(read, 'package.json', 'devDependencies', 'firebase');
    const client = read('firebase-client.js');
    const urls = client.match(/(https:\/\/www\.gstatic\.com\/firebasejs\/)[\d.]+\//g) || [];
    if (urls.length < 3) throw new Error(`firebase-client.js names ${urls.length} Firebase SDK URLs — generate-copies.mjs cannot read its imports`);
    const pinned = client.replace(/(https:\/\/www\.gstatic\.com\/firebasejs\/)[\d.]+\//g, `$1${version}/`);
    const out = replaceOne(read('service-worker.js'), /^const FIREBASE_SDK_VERSION = '[^']*';[^\n]*$/m,
        () => `const FIREBASE_SDK_VERSION = '${version}'; // GENERATED from package.json's firebase pin by npm run generate:copies`,
        'service-worker.js', 'FIREBASE_SDK_VERSION declaration');
    return [['firebase-client.js', pinned], ['service-worker.js', out]];
}

// ── sw-app-files ────────────────────────────────────────────────────────────────────────────────

/** The LIVE body of `const <name> = [ … ];` in the worker, comments removed. @param {string} sw @param {string} name */
function workerArray(sw, name) {
    const m = new RegExp(`const ${name}\\s*=\\s*\\[([\\s\\S]*?)\\];`).exec(sw);
    if (!m) throw new Error(`service-worker.js has no \`const ${name} = [ … ];\` — the reading is wrong`);
    return m[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * Every local module an app page can load, sorted: the static graph (`staticLocalGraph`) widened to
 * `import('./…')` calls and to the page's own <script src>. A computed `import(url)` cannot be read — PDF.js's folder and the Firebase Storage
 * SDK are the two, and neither is an app module.
 * @param {Reader} read @returns {string[]}
 */
export function appModules(read) {
    const entries = APP_PAGES.flatMap(page => [
        page.coordinator,
        ...(page.boot ? [page.boot] : []),
        ...[...read(page.file).matchAll(/<script[^>]*\bsrc="\.\/([^"]+\.m?js)"/g)].map(m => m[1]),
    ]);
    return [...localModuleGraph(read, entries, { dynamic: true })].sort();
}

/**
 * Every app page, the stylesheets it links and every local module it can load: pages, then stylesheets,
 * then modules, each group sorted.
 * @param {Reader} read @returns {string[]}
 */
export function appFiles(read) {
    const pages = APP_PAGES.map(p => p.file);
    const sheets = new Set();
    for (const page of APP_PAGES) {
        for (const m of read(page.file).matchAll(/<link rel="stylesheet" href="(?:\.\/)?([^"]+\.css)"/g)) sheets.add(m[1]);
    }
    // Pages first, then their stylesheets, then the modules: the warm-up precaches in this order, so a
    // warm-up cut short (the worker stopped, the app closed) has every page and its look before any module.
    const modules = appModules(read).filter(f => !pages.includes(f) && !sheets.has(f)).sort();
    return [...new Set([...pages, ...[...sheets].sort(), ...modules])];
}

const SW_FILES_BEGIN = '// GENERATED app files: npm run generate:copies writes every line down to the END marker, from each '
    + 'app page, its stylesheets and its imports (scripts/app-pages.mjs). Never edit them by hand.';
const SW_FILES_END = '// END GENERATED app files';

/** @param {Reader} read @returns {Owned} */
function swAppFiles(read) {
    const sw = read('service-worker.js');
    const later = new Set([...workerArray(sw, 'SUPPLEMENTARY_ASSETS').matchAll(/["']\.\/([^"']+)["']/g)].map(m => m[1]));
    const files = appFiles(read).filter(f => !later.has(f));
    const out = replaceOne(sw,
        /^\/\/ GENERATED app (?:modules|files)[^\n]*\n[\s\S]*?^\/\/ END GENERATED app (?:modules|files)$/m,
        () => [SW_FILES_BEGIN, 'const APP_FILES = [', ...files.map(f => `    '${f}',`), '];', SW_FILES_END].join('\n'),
        'service-worker.js', 'GENERATED app files region');
    return [['service-worker.js', out]];
}

// ── sw-retired ──────────────────────────────────────────────────────────────────────────────────

const SW_RETIRED_BEGIN = '// GENERATED retired addresses: npm run generate:copies writes every line down to the END marker, from '
    + 'REDIRECT_PAGES and RETIRED_REDIRECTS (scripts/app-pages.mjs). Never edit them by hand.';
const SW_RETIRED_END = '// END GENERATED retired addresses';

/** Every retired address → where it now lives, relative to the worker's scope (so the Pages mirror's sub-path holds).
 *  @returns {Array<[string, string]>} */
export function retiredAddresses() {
    const rel = (/** @type {string} */ to) => (to.startsWith('./') ? to : `.${to.startsWith('/') ? '' : '/'}${to}`);
    return [...REDIRECT_PAGES, ...RETIRED_REDIRECTS].map(({ file, to }) => [file, rel(to)]);
}

/** @param {Reader} read @returns {Owned} */
function swRetired(read) {
    const out = replaceOne(read('service-worker.js'),
        /^\/\/ GENERATED retired addresses[^\n]*\n[\s\S]*?^\/\/ END GENERATED retired addresses$/m,
        () => [SW_RETIRED_BEGIN, '/** @type {Readonly<Record<string, string>>} */', 'const RETIRED_ADDRESSES = Object.freeze({',
            ...retiredAddresses().map(([file, to]) => `    '${file}': '${to}',`), '});', SW_RETIRED_END].join('\n'),
        'service-worker.js', 'GENERATED retired addresses region');
    return [['service-worker.js', out]];
}

// ── rules-page-ids ──────────────────────────────────────────────────────────────────────────────

/** @param {Reader} read @returns {Owned} */
function rulesPageIds(read) {
    const rules = read('firestore.rules');
    const out = replaceOne(rules, /(function pvCountIds\(\) \{\n\s*return \[)[^\n]*\n/,
        (m) => `${m[1]}${APP_PAGES.map(p => `'${p.id}'`).join(', ')},\n`,
        'firestore.rules', 'the first line of pvCountIds()');
    return [['firestore.rules', out]];
}

// ── rules-other-flavours ────────────────────────────────────────────────────────────────────────

/** @param {Reader} read @returns {Owned} */
function rulesOtherFlavours(read) {
    const flavours = Object.keys(OTHER_FLAVOURS);
    // Written into a rules regex unescaped, so a key must be plain capitals, as every one is.
    const odd = flavours.filter(f => !/^[A-Z]+$/.test(f));
    if (odd.length) throw new Error(`OTHER_FLAVOURS has keys a firestore.rules pattern cannot carry as written: ${odd.join(', ')}`);
    const out = replaceOne(read('firestore.rules'), /(\.matches\('\()(?:[A-Z]+\|)+[A-Z]+(\)\( RDW\)\?)/,
        m => `${m[1]}${flavours.join('|')}${m[2]}`, 'firestore.rules', 'Other-family flavour alternation');
    return [['firestore.rules', out]];
}

// ── rules-other-staff ───────────────────────────────────────────────────────────────────────────

/** @param {Reader} read @returns {Owned} */
function rulesOtherStaff(read) {
    const names = teamMembers.filter(isOtherStaff).map(m => m.name);
    // Written into a rules string literal as it is, so a name must carry no quote or backslash.
    const odd = names.filter(n => /['\\\n]/.test(n));
    if (odd.length) throw new Error(`Other Staff names a firestore.rules list cannot carry as written: ${odd.join(', ')}`);
    const out = replaceOne(read('firestore.rules'), /(function otherStaffNames\(\) \{\n\s*return \[)[^\]\n]*(\];)/,
        m => `${m[1]}${names.map(n => `'${n}'`).join(', ')}${m[2]}`, 'firestore.rules', 'the list in otherStaffNames()');
    return [['firestore.rules', out]];
}

// ── upload-cap ──────────────────────────────────────────────────────────────────────────────────

/** @param {Reader} read @returns {Owned} */
function uploadCap(read) {
    const declared = read('doc-upload.js').match(/^export const MAX_UPLOAD_MB = (\d+);$/m);
    if (!declared) throw new Error('doc-upload.js: expected `export const MAX_UPLOAD_MB = <whole number>;` — generate-copies.mjs cannot read the upload cap');
    const mb = declared[1];
    // The roster card stops lower, for a phone's memory, and must never stop HIGHER: it would accept a file the
    // Function refuses after the whole upload. Checked here, beside the cap it is measured against.
    const roster = read('operations-roster-upload.js').match(/^export const MAX_ROSTER_PDF_MB = (\d+);$/m);
    if (!roster) throw new Error('operations-roster-upload.js: expected `export const MAX_ROSTER_PDF_MB = <whole number>;`');
    if (Number(roster[1]) > Number(mb)) throw new Error(`operations-roster-upload.js: MAX_ROSTER_PDF_MB (${roster[1]}) is above the server's upload cap, MAX_UPLOAD_MB (${mb}) — a file the card accepts would be refused after its upload`);
    const rules = read('storage.rules');
    const cap = /(request\.resource\.size <= )\d+( \* 1024 \* 1024)/g;
    const found = [...rules.matchAll(cap)].length;
    if (found !== 1) throw new Error(`storage.rules: expected the size cap once, in the one document block (huddles, circulars, newsletters), found ${found}`);
    const fn = replaceOne(read('functions/index.js'), /(const MAX_FILE_BYTES\s*=\s*)\d+( \* 1024 \* 1024;)/,
        m => `${m[1]}${mb}${m[2]}`, 'functions/index.js', 'MAX_FILE_BYTES declaration');
    return [['storage.rules', rules.replace(cap, `$1${mb}$2`)], ['functions/index.js', fn]];
}

// ── guide-back ──────────────────────────────────────────────────────────────────────────────────

/**
 * The back arrow's words for one page: "Back to <name>" — the Calendar lower-case, as the guides have
 * always called it ("Back to calendar").
 * @param {string} id @returns {string}
 */
export function backLabel(id) {
    const nav = NAV_PAGES.find(p => p.id === id);
    if (!nav) throw new Error(`guide-back: app page '${id}' has no NAV_PAGES entry to take its name from`);
    return `Back to ${id === 'calendar' ? 'calendar' : pageName(nav)}`;
}

/** @param {Reader} read @returns {Owned} */
function guideBack(read) {
    const src = read('guide-back.js');
    const rows = APP_PAGES.map(p => `        ${`'${p.file}':`.padEnd(18)} { href: ${`'.${p.url === '/' ? '/' : p.url}',`.padEnd(20)} label: '${backLabel(p.id)}' },`);
    const out = replaceOne(src, /(var DESTINATIONS = \{\n)[\s\S]*?(\n {4}\};)/,
        (m) => `${m[1]}${rows.join('\n')}${m[2]}`, 'guide-back.js', 'DESTINATIONS');
    return [['guide-back.js', out]];
}

// ── page-badges ─────────────────────────────────────────────────────────────────────────────────

/** @param {string} s */
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** @param {Reader} read @returns {Owned} */
function pageBadges(read) {
    return APP_PAGES.filter(p => p.id !== 'calendar').map(page => {
        const nav = NAV_PAGES.find(n => n.id === page.id);
        if (!nav) throw new Error(`page-badges: app page '${page.id}' has no NAV_PAGES entry to take its badge from`);
        const at = nav.label.indexOf(' ');
        const glyph = nav.label.slice(0, at), name = nav.label.slice(at + 1).trim();
        if (at < 1 || !name) throw new Error(`page-badges: the '${page.id}' pill label "${nav.label}" is not an emoji, a space and a name`);
        const glyphSpan = `<span class="badge-glyph" aria-hidden="true">${escapeHtml(glyph)}</span>`;
        let html = read(page.file);
        const panel = html.indexOf('id="iconLightbox"');
        if (panel < 0) throw new Error(`${page.file}: no #iconLightbox to carry the About badge`);
        html = replaceOne(html, /<div class="lightbox-badge">[^\n]*?<\/div>/,
            m => {
                if (/** @type {number} */ (m.index) < panel) throw new Error(`${page.file}: its About badge is not inside #iconLightbox`);
                return `<div class="lightbox-badge">${glyphSpan} ${escapeHtml(name)}</div>`;
            }, page.file, 'About badge (<div class="lightbox-badge">)');
        return /** @type {[string, string]} */ ([page.file, html]);
    });
}

// ── playwright-ignore ───────────────────────────────────────────────────────────────────────────

/** The base Playwright config, whose `testIgnore` this writes. */
export const PLAYWRIGHT_BASE = 'playwright.config.mjs';

/** Every string in a `testMatch:` / `testIgnore:` declaration, whether it is one literal or an array
 *  of them, or null when there is none. A regex rather than an import: the configs pull in
 *  `@playwright/test` and the dev server, and the check runs in the lane that needs nothing installed.
 *  @param {string} src @param {string} key @returns {string[]|null} */
export function specList(src, key) {
    const m = new RegExp(`${key}:\\s*(\\[[^\\]]*\\]|'[^']*')`).exec(src);
    if (!m) return null;
    return [...m[1].matchAll(/'([^']+\.spec\.js)'/g)].map(x => x[1]);
}

/** A LANE's own specs are the `testMatch` at its config's TOP level. One inside `projects:` only
 *  narrows which of the lane's specs a project runs, and read as a lane's, it would take those specs out of the
 *  default run, which is the DEPLOY gate's. So the read stops where the projects begin.
 *  @param {string} src @returns {string} */
export function laneHead(src) {
    const at = src.search(/^\s*projects:\s*\[/m);
    return at === -1 ? src : src.slice(0, at);
}

/** The opt-in configs: every `playwright.*.mjs` but the base, at the root or in e2e/ (where the
 *  signed-in lane's lives, because a new ROOT file would be served). Sorted, so the list is stable.
 *  The one listing this script makes: `read` takes a path, and a new config has no path to give it.
 *  githooks/pre-commit copies `e2e/playwright.*.mjs` out of the index so this works on its tree too.
 *  @param {string} [root] @returns {string[]} */
export function optInConfigs(root = ROOT) {
    const isConfig = (/** @type {string} */ f) => /^playwright\..*\.mjs$/.test(f);
    return [
        ...readdirSync(root).filter(f => isConfig(f) && f !== PLAYWRIGHT_BASE).sort(),
        ...readdirSync(join(root, 'e2e')).filter(isConfig).sort().map(f => `e2e/${f}`),
    ];
}

/** @param {Reader} read @returns {Owned} */
function playwrightIgnore(read) {
    const configs = optInConfigs();
    const owned = configs.flatMap(file => {
        const head = laneHead(read(file));
        const specs = specList(head, 'testMatch');
        // A top-level testMatch this cannot read (a constant, a glob) would leave its specs running
        // in the default lane with this check green, so it is an error, never an empty list.
        if (/^\s*testMatch\s*:/m.test(head) && !specs?.length) {
            throw new Error(`${file}: its top-level testMatch is not a '….spec.js' literal or an array of them — generate-copies.mjs cannot read which specs it owns`);
        }
        return specs ?? [];
    });
    if (owned.length < 4) throw new Error(`only ${owned.length} opt-in specs read from ${configs.join(', ')} — the reading is wrong`);
    const out = replaceOne(read(PLAYWRIGHT_BASE), /^([ \t]*)testIgnore:[^\n]*$/m,
        m => `${m[1]}testIgnore: [${[...new Set(owned)].map(s => `'${s}'`).join(', ')}], // GENERATED by npm run generate:copies`,
        PLAYWRIGHT_BASE, 'testIgnore line');
    return [[PLAYWRIGHT_BASE, out]];
}

// ── welcome-emails ──────────────────────────────────────────────────────────────────────────────

/** Where the welcome emails live: the general template and its ready-made copies. */
export const WELCOME_DIR = '.claude/skills/new-starter/';
export const WELCOME_TEMPLATE = 'welcome-email.html';
/** Each ready-made copy, and the grade it is for: the label the sign-in list shows. */
export const WELCOME_COPIES = Object.freeze({
    'welcome-email-cea.html':         'CEA',
    'welcome-email-ces.html':         'CES',
    'welcome-email-dispatcher.html':  'Dispatcher',
    'welcome-email-other-staff.html': 'Other Staff',
});
/** The grade whose login has no roster of its own (roster-member-data.js → `otherStaff`). */
export const OTHER_STAFF = 'Other Staff';

/**
 * Replace the ONE match of `re`, or throw saying the general template has changed shape, which is a
 * change to this script as much as to the template.
 * @param {string} html @param {RegExp} re @param {string} by @param {string} what
 */
function templateOnce(html, re, by, what) {
    const found = html.match(new RegExp(re.source, 'g')) || [];
    if (found.length !== 1) {
        throw new Error(`${WELCOME_TEMPLATE} should have ONE ${what} in the form generate-copies.mjs reads, and has `
            + `${found.length}. If its either/or blocks were reworked, update chooseWelcomeEmail to match.`);
    }
    return html.replace(re, by);
}

/**
 * The general template with one grade's choices made: the opening for somebody already working at
 * Marylebone, the grade, What it does, and the Pay Calculator section the app says that grade gets
 * — none at all for Other Staff, whose menu has no calculator. Which section a grade gets is
 * `gradeForRole` (roster-data.js), the question the Pay Calculator asks before it shows a figure, so
 * the day Dispatcher rates are added the Dispatcher email stops telling them to ignore it.
 * Comments are left in: welcomeBody takes out the template's own.
 * @param {string} template @param {string} grade @param {(role: string) => unknown} gradeForRole
 */
export function chooseWelcomeEmail(template, grade, gradeForRole) {
    let html = template;
    const other = grade === OTHER_STAFF;
    // The opening: the new starter's paragraph goes (everything from its marker to the next one's),
    // and the chosen one, written inside a comment, comes out of it; the third goes whole.
    html = templateOnce(html, /<!-- OPENING A — NEW STARTER -->[\s\S]*?(?=<!-- OPENING B — EXISTING STAFF)/, '',
        'OPENING A (new starter) block');
    html = templateOnce(html, /<!-- OPENING B — EXISTING STAFF\s*([\s\S]*?)\s*-->/, other ? '' : '$1',
        'OPENING B (existing staff) block');
    html = templateOnce(html, /<!-- OPENING C — OTHER STAFF[^\n]*\s*([\s\S]*?)\s*-->/, other ? '$1' : '',
        'OPENING C (Other Staff) block');
    // What it does: a member's own roster (A, written live), or the station's (B, inside a comment).
    if (other) {
        html = templateOnce(html, /<!-- WHAT IT DOES A — WITH A ROSTER[\s\S]*?(?=<!-- WHAT IT DOES B — OTHER STAFF)/, '',
            'WHAT IT DOES A (with a roster) block');
        html = templateOnce(html, /<!-- WHAT IT DOES B — OTHER STAFF[^\n]*\s*([\s\S]*?)\s*-->/, '$1',
            'WHAT IT DOES B (Other Staff) block');
        // Section 4, heading and both variants: the Pay Calculator is not in their menu.
        html = templateOnce(html, /<!-- ── 4\. PAY CALCULATOR[\s\S]*?(?=<!-- ── SIGN OFF)/, '',
            'section 4 (the Pay Calculator), heading to sign-off');
        return html.replaceAll('{{GRADE}}', grade);
    }
    html = templateOnce(html, /<!-- WHAT IT DOES B — OTHER STAFF[\s\S]*?-->/, '',
        'WHAT IT DOES B (Other Staff) block');
    if (gradeForRole(grade)) {
        html = templateOnce(html, /<!-- VARIANT B — DISPATCHER[\s\S]*?-->/, '',
            'Pay Calculator VARIANT B (it will not work for you) block');
    } else {
        html = templateOnce(html, /<!-- VARIANT A — CEA and CES -->[\s\S]*?(?=<!-- VARIANT B — DISPATCHER)/, '',
            'Pay Calculator VARIANT A (it works for you) block');
        html = templateOnce(html, /<!-- VARIANT B — DISPATCHER\s*([\s\S]*?)\s*-->/, '$1',
            'Pay Calculator VARIANT B (it will not work for you) block');
    }
    return html.replaceAll('{{GRADE}}', grade);
}

/**
 * What a ready-made copy carries below its own header: the chosen email, with the template's header
 * and its either/or signposts ("KEEP ONE, DELETE THE OTHERS", the A/B/C markers) taken out — a
 * sender of a ready-made copy has nothing to choose — and the blank lines a removed block leaves
 * closed up. Section headings, the Outlook wrapper and the password-box note stay.
 * @param {string} template @param {string} grade @param {(role: string) => unknown} gradeForRole
 */
export function welcomeBody(template, grade, gradeForRole) {
    return chooseWelcomeEmail(template, grade, gradeForRole)
        .replace(/^<!--[\s\S]*?-->\n/, '')                                      // the template's own header
        .replace(/^[ \t]*<!-- ══[\s\S]*?-->[ \t]*\n/gm, '')                    // KEEP ONE, DELETE THE OTHER(S)
        .replace(/^[ \t]*<!-- (?:OPENING|WHAT IT DOES|VARIANT) [A-C] —[^\n]*-->[ \t]*\n/gm, '')
        .replace(/\n(?:[ \t]*\n){2,}/g, '\n\n');                               // one blank line at most
}

const WELCOME_MARK = (/** @type {string} */ grade) => `<!-- GENERATED below this line by npm run generate:copies from `
    + `${WELCOME_TEMPLATE}, with the ${grade} choices made. Edit the wording there, never here. -->`;

/** @param {Reader} read @returns {Owned} */
function welcomeEmails(read) {
    const template = read(WELCOME_DIR + WELCOME_TEMPLATE);
    return Object.entries(WELCOME_COPIES).map(([name, grade]) => {
        const file = WELCOME_DIR + name;
        const src = read(file);
        // The copy's own header is hand-written (who it is for, and why it exists): everything above
        // the GENERATED line, or — the first time — the file's first comment.
        const at = src.indexOf('\n<!-- GENERATED below this line by npm run generate:copies');
        const header = at >= 0 ? src.slice(0, at + 1) : (src.match(/^<!--[\s\S]*?-->\n/) || [''])[0];
        if (!header) throw new Error(`${file}: no header comment above the email — generate-copies.mjs keeps each copy's own`);
        return /** @type {[string, string]} */ ([file, header + WELCOME_MARK(grade) + '\n' + welcomeBody(template, grade, gradeForRole)]);
    });
}

// ── hosting-skips ───────────────────────────────────────────────────────────────────────────────

/**
 * The three pattern shapes GitHub's path filter and Firebase's ignore list read the same way: a directory's
 * contents (`docs/**`), a plain path (`package.json`) and a file type at any depth (`**\/*.md`). The skip list
 * takes only these. Anything else is a bet on how GitHub reads a glob, which nothing here can test — and
 * `**\/.*`, the obvious one to copy across, loses that bet badly if GitHub's `**\/` swallows the slash: it
 * would then match every file with a dot in its name, index.html included, and no push would deploy again.
 */
export const SAME_TO_BOTH = /^(?:[\w.-]+(?:\/[\w.-]+)*\/\*\*|[\w.-]+(?:\/[\w.-]+)*|\*\*\/\*(?:\.[\w-]+)+)$/;

/** The one file the bundle leaves out that must ALWAYS deploy: it is the hosting config itself — the CSP, the
 *  headers, the redirects and the exclusion list. */
export const ALWAYS_DEPLOYS = 'firebase.json';

/**
 * What the Hosting deploy skips: every `hosting.ignore` entry GitHub reads as Firebase does, bar firebase.json.
 * A no-op deploy is not free — deploy-hosting.yml QUEUES, so one lands in front of the next real release (#1625,
 * 23 Oct 2026: an 18-minute run republished v24.91 byte for byte) — and a WRONG skip costs a release: a served
 * file's change would merge and never deploy. Derived, the two lists cannot disagree in either direction.
 * @param {string[]} ignore firebase.json's hosting.ignore @returns {string[]}
 */
export const hostingSkips = (ignore) => ignore.filter(e => e !== ALWAYS_DEPLOYS && SAME_TO_BOTH.test(e));

/**
 * What a change alone does NOT need a version for (e2e.yml's version job): whatever the deploy skips, but these,
 * where a stale copy can still reach a device or the change is policy. The criterion: can a stale copy of this
 * file reach a member's device? Only what the service worker caches can, plus what carries policy at the edge.
 */
export const STILL_BUMPS = Object.freeze({
    'functions/**': 'a Functions change is versioned (CLAUDE.md → Version bumping)',
    'firestore.rules': 'security rules are versioned (CLAUDE.md → Version bumping)',
    'storage.rules': 'security rules are versioned (CLAUDE.md → Version bumping)',
    'firestore.indexes.json': 'left for the owner to decide (10 Nov 2026 review); it demands a bump until then',
    '**/*.jpg': 'the Pages mirror serves the whole tree, and the service worker keeps what the app opens',
    '**/*.jpeg': 'the Pages mirror serves the whole tree, and the service worker keeps what the app opens',
    '**/*.zip': 'the Pages mirror serves the whole tree, and the service worker keeps what the app opens',
});

/** A skip-list pattern as a regular expression over a repository path. @param {string} glob */
const globRegex = (glob) => {
    const lit = (/** @type {string} */ t) => t.replace(/\./g, '[.]');
    if (glob.startsWith('**/*')) return `${lit(glob.slice(4))}$`;
    if (glob.endsWith('/**')) return `^${lit(glob.slice(0, -2))}`;
    return `^${lit(glob)}$`;
};

/**
 * The version job's exclusion: every pattern the deploy skips but STILL_BUMPS, and a root dot-file NAME (`.gitignore`,
 * `.nojekyll`: tooling the app never fetches), which firebase.json's `**\/.*` says and a skip list cannot. Only a
 * NAME: a file inside a dot-directory is served (hosting-ignore-parity.test.mjs measured it).
 * @param {string[]} skips @returns {string}
 */
export const versionExemptRegex = (skips) =>
    [...skips.filter(p => !(p in STILL_BUMPS)).map(globRegex), '^[.][^/]+$'].join('|');

const SKIPS_BEGIN = '# GENERATED by npm run generate:copies from firebase.json\'s hosting.ignore (hostingSkips, '
    + 'scripts/generate-copies.mjs). Never edit these lines by hand.';
const SKIPS_END = '# END GENERATED paths-ignore';

/** @param {Reader} read @returns {Owned} */
function hostingSkipCopies(read) {
    const skips = hostingSkips(JSON.parse(read('firebase.json')).hosting?.ignore ?? []);
    if (skips.length < 20) throw new Error(`only ${skips.length} skip patterns read from firebase.json's hosting.ignore — the reading is wrong`);
    for (const p of Object.keys(STILL_BUMPS)) {
        if (!skips.includes(p)) throw new Error(`STILL_BUMPS names ${p}, which the deploy no longer skips — drop it from generate-copies.mjs`);
    }
    const hosting = replaceOne(read('.github/workflows/deploy-hosting.yml'),
        /^( {6})# GENERATED by npm run generate:copies from firebase\.json's hosting\.ignore[^\n]*\n[\s\S]*?^ {6}# END GENERATED paths-ignore$/m,
        m => [SKIPS_BEGIN, ...skips.map(p => `- '${p}'`), SKIPS_END].map(l => m[1] + l).join('\n'),
        '.github/workflows/deploy-hosting.yml', 'GENERATED paths-ignore region');
    const e2e = replaceOne(read('.github/workflows/e2e.yml'),
        /(\| grep -zvE ")[^"]*(" *\) *# GENERATED: the version job's exclusion[^\n]*)$/m,
        m => `${m[1]}${versionExemptRegex(skips)}${m[2]}`, '.github/workflows/e2e.yml', 'version job exclusion');
    return [['.github/workflows/deploy-hosting.yml', hosting], ['.github/workflows/e2e.yml', e2e]];
}

// ── ci-shards ───────────────────────────────────────────────────────────────────────────────────

/** The project names a Playwright config's top-level `projects: [ … ]` declares, in order. A regex, not an import:
 *  the configs pull in `@playwright/test`, and this runs in the lane that needs nothing installed.
 *  @param {string} src @returns {string[]} */
export function configProjects(src) {
    const block = src.slice(src.search(/^\s*projects:\s*\[/m));
    return [...block.slice(0, block.search(/^\s*\],?\s*$/m)).matchAll(/name:\s*'([^']+)'/g)].map(m => m[1]);
}

/**
 * Every CI shard job, by the workflow job that runs it: each config project's shards 1..N of N with its weights
 * (scripts/ci-shards.mjs), in the lane `laneFor` gives it. Refuses a project with no weights, weights for a project
 * the configs lack, and a lane left with nothing to run (GitHub refuses an empty matrix).
 * @param {Reader} read @returns {Map<string, string[]>} `file job` → its matrix entry lines
 */
export function shardEntries(read) {
    const projects = [
        ...configProjects(read(PLAYWRIGHT_BASE)).map(p => ({ project: p, engine: /** @type {const} */ ('chromium') })),
        ...configProjects(read('playwright.webkit.mjs')).map(p => ({ project: p, engine: /** @type {const} */ ('webkit') })),
    ];
    if (projects.length < 4) throw new Error(`only ${projects.length} Playwright projects read from the configs — the reading is wrong`);
    const names = projects.map(p => p.project);
    const unweighted = names.filter(p => !Object.hasOwn(SHARD_WEIGHTS, p));
    if (unweighted.length) throw new Error(`scripts/ci-shards.mjs has no SHARD_WEIGHTS for ${unweighted.join(', ')} — a project with no shards never runs in CI`);
    const stale = Object.keys(SHARD_WEIGHTS).filter(p => !names.includes(p));
    if (stale.length) throw new Error(`scripts/ci-shards.mjs weighs ${stale.join(', ')}, which no Playwright config defines — drop the entry`);
    /** @type {Map<string, string[]>} */
    const out = new Map();
    for (const [lane, jobs] of Object.entries(LANE_JOBS)) {
        const mine = projects.filter(p => laneFor(p.project, { engine: p.engine }) === lane);
        if (!mine.length) throw new Error(`no project runs in the ${lane} lane — remove its job, or the matrix is empty and GitHub refuses the workflow`);
        const lines = mine.flatMap(({ project }) => {
            const w = SHARD_WEIGHTS[project];
            if (!w.length || !w.every(n => Number.isInteger(n) && n > 0)) {
                throw new Error(`${project}: every shard weight must be a whole number above 0 — a 0 gives its shard no tests, and it goes green having run nothing`);
            }
            return w.map((_, i) => `- { project: ${project}, shard: ${i + 1}, shards: ${w.length}, weights: '${w.join(':')}' }`);
        });
        for (const { file, job } of jobs) out.set(`${file} ${job}`, lines);
    }
    return out;
}

const SHARDS_BEGIN = '# GENERATED by npm run generate:copies from scripts/ci-shards.mjs and the Playwright configs\' projects. Never edit by hand.';
const SHARDS_END = '# END GENERATED shards';

/** @param {Reader} read @returns {Owned} */
function ciShards(read) {
    /** @type {Map<string, string>} */
    const files = new Map();
    for (const [key, lines] of shardEntries(read)) {
        const [file, job] = key.split(' ');
        const src = files.get(file) ?? read(file);
        const start = src.search(new RegExp(`^ {2}${job}:[ \\t]*$`, 'm'));
        if (start === -1) throw new Error(`${file}: no \`${job}:\` job to write its shards into`);
        const rest = src.slice(start + 1);
        const next = rest.search(/^ {2}[A-Za-z_][\w-]*:[ \t]*$/m);
        const end = next === -1 ? src.length : start + 1 + next;
        const block = replaceOne(src.slice(start, end),
            /^( {10})# GENERATED by npm run generate:copies from scripts\/ci-shards\.mjs[^\n]*\n[\s\S]*?^ {10}# END GENERATED shards$/m,
            m => [SHARDS_BEGIN, ...lines, SHARDS_END].map(l => m[1] + l).join('\n'), `${file} (${job})`, 'GENERATED shards region');
        files.set(file, src.slice(0, start) + block + src.slice(end));
    }
    return [...files];
}

// ── e2e-md-reads ────────────────────────────────────────────────────────────────────────────────

/**
 * Every `.md` file a browser test reads, repository-relative, sorted: a path climbing out of e2e/ (`'../x.md'`)
 * in a spec or helper's code. Such a document is a test input, so a pull request changing only it must not skip
 * the browser jobs that read it (e2e.yml's guard). `guides.spec.js` reads docs/GUIDE_SOURCES.md.
 * @param {Reader} read @returns {string[]}
 */
export function e2eMdReads(read) {
    /** @param {string} dir @returns {string[]} */
    const walk = (dir) => readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(d =>
        d.isDirectory() ? walk(`${dir}/${d.name}`) : /\.m?js$/.test(d.name) ? [`${dir}/${d.name}`] : []);
    const found = new Set();
    for (const f of walk('e2e')) {
        const src = read(f).split('\n').filter(l => !/^\s*(?:\/\/|\*)/.test(l)).join('\n');
        for (const m of src.matchAll(/['"`](?:\.\.\/)+((?:[\w.-]+\/)*[\w.-]+\.md)['"`]/g)) found.add(m[1]);
    }
    if (!found.size) throw new Error('no browser test reads a .md file — expected at least guides.spec.js\'s GUIDE_SOURCES.md; the scan is wrong');
    return [...found].sort();
}

/** @param {Reader} read @returns {Owned} */
function e2eMdReadsCopy(read) {
    const out = replaceOne(read('.github/workflows/e2e.yml'), /^( +E2E_MD_READS: )[^\n]*?( # GENERATED[^\n]*)$/m,
        m => `${m[1]}${e2eMdReads(read).join(' ')}${m[2]}`, '.github/workflows/e2e.yml', 'E2E_MD_READS line');
    return [['.github/workflows/e2e.yml', out]];
}

// ── roster-members, guide-index and file-index: the generators that had commands of their own ──────

/** @param {Reader} _read @returns {Owned} */
const rosterMembers = (_read) => [['functions/roster-members.json', JSON.stringify(buildRosterMembers(), null, 4) + '\n']];

/** @param {Reader} read @returns {Owned} */
const guideIndex = (read) => [['guide-index.js', guideIndexSource(read)]];

/** The modules are read through `read`, so the index describes them as the copies before it left them. LAST.
 *  @param {Reader} read @returns {Owned} */
const fileIndex = (read) => [[INDEX, planFileIndex(read(INDEX), { ...diskOf(ROOT), read }).text]];

// ── the list ────────────────────────────────────────────────────────────────────────────────────

/** Every generated fact: its name, and the function that writes it. */
export const COPIES = Object.freeze(/** @type {Array<[string, (read: Reader) => Owned]>} */ ([
    ['mammoth-version', mammothPins],   // before csp-meta, which copies the header it writes
    ['csp-meta', cspMeta],
    ['sdk-version', sdkVersion],         // before module-preloads, which reads the version it writes
    ['early-start', earlyStarts],
    ['module-preloads', modulePreloads],
    ['stylesheets', stylesheets],
    ['sw-app-files', swAppFiles],
    ['sw-retired', swRetired],
    ['rules-page-ids', rulesPageIds],
    ['rules-other-flavours', rulesOtherFlavours],
    ['rules-other-staff', rulesOtherStaff],
    ['guide-back', guideBack],
    ['page-badges', pageBadges],
    ['playwright-ignore', playwrightIgnore],
    ['upload-cap', uploadCap],
    ['hosting-skips', hostingSkipCopies],
    ['ci-shards', ciShards],
    ['e2e-md-reads', e2eMdReadsCopy],
    ['welcome-emails', welcomeEmails],
    ['roster-members', rosterMembers],
    ['guide-index', guideIndex],
    ['file-index', fileIndex],         // last: it reads every module, the generated guide-index.js among them
]));

/**
 * Every file this script owns, ONCE, with the content it would write now. The copies run in order,
 * and each reads the files as the ones before it left them: a page carries both its CSP <meta> and
 * its preloads, and building each from the file on disk would let the second undo the first.
 * @param {Reader} read  the file at a repository-relative path, as it is now
 * @returns {Array<{ copy: string, file: string, content: string }>}  `copy` names every fact in the file
 */
export function buildCopies(read) {
    /** @type {Map<string, { copies: string[], content: string }>} */
    const out = new Map();
    const current = (/** @type {string} */ p) => out.get(p)?.content ?? read(p);
    for (const [copy, fn] of COPIES) {
        for (const [file, content] of fn(current)) {
            out.set(file, { copies: [...(out.get(file)?.copies ?? []), copy], content });
        }
    }
    // Two branches that each added a module conflict in FILE_INDEX.md: written round its markers, they went into the commit unseen.
    for (const [file, { content }] of out) {
        const at = content.split('\n').findIndex(l => l.startsWith('<<<<<<< '));
        if (at >= 0) throw new Error(`${file}: line ${at + 1} is an unfinished merge. Keep what each side needs, take the <<<<<<<, ======= and >>>>>>> lines out, then run this again`);
    }
    return [...out].map(([file, { copies, content }]) => ({ copy: copies.join(' + '), file, content }));
}

/** The line where two texts first differ, for a failure message. @param {string} have @param {string} want */
export function firstDifference(have, want) {
    const a = have.split('\n'), b = want.split('\n');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i++;
    // A generated line can be long (a whole CSP), so show it from just before the first differing column.
    const x = a[i] ?? '', y = b[i] ?? '';
    let c = 0;
    while (c < x.length && c < y.length && x[c] === y[c]) c++;
    const from = Math.max(0, c - 60);
    const clip = (/** @type {string|undefined} */ s) => (s === undefined ? '(end of file)'
        : (from ? '…' : '') + s.slice(from, from + 140) + (s.length > from + 140 ? '…' : ''));
    return `line ${i + 1}, column ${c + 1}\n    committed: ${clip(a[i])}\n    generated: ${clip(b[i])}`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
    if (process.argv.length > 2) {   // `--check` is another script's word: taken in silence here, it wrote the files it was asked only to check
        console.error(`generate-copies takes no arguments (it was given ${process.argv.slice(2).join(' ')}): it WRITES every generated copy. To check them, run test/generated-copies.test.mjs.`);
        process.exit(2);
    }
    const read = (/** @type {string} */ p) => readFileSync(join(ROOT, p), 'utf8');
    const written = [];
    for (const { copy, file, content } of buildCopies(read)) {
        if (read(file) === content) continue;
        writeFileSync(join(ROOT, file), content);
        written.push(`  ${file}  (${copy})`);
    }
    console.log(written.length ? `Written:\n${written.join('\n')}` : 'Every generated copy is already current.');
    const loose = untrackedModules(ROOT);
    if (loose.length) console.log(`Not in the file index, because git does not track them yet: ${loose.join(', ')}. Run git add, then this again.`);
}
