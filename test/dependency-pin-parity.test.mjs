// @ts-check
// @lane hygiene
/**
 * dependency-pin-parity.test.mjs — a library the app loads TWICE must be the same version twice.
 * Run: node scripts/run-tests.mjs test/dependency-pin-parity.test.mjs   (part of `npm run test:hygiene`)
 *
 * Two libraries in this repo are pinned in more than one place, in files that cannot read one
 * another, and until the v24.28 review nothing made the copies agree:
 *
 *  - MAMMOTH converts a Word Huddle to HTML on BOTH sides of the network. `ingestHuddle`
 *    (functions/documents.js) converts the Power Automate upload with the npm package; the admin's
 *    manual upload converts in the browser with the jsdelivr build `huddle.js` injects. One
 *    document, two converters: a version gap means the same .docx renders differently depending
 *    on which door it came through, and a security fix applied to one side leaves the other open
 *    (1.12.2's prototype-pollution fix was exactly that shape). The CDN URL is also written in
 *    `generate-sri.mjs`, which computes the SRI hash — a URL bumped in huddle.js alone keeps the
 *    OLD hash, and the browser then refuses the script.
 *  - PDFJS-DIST reads the roster grid in the Cloud Function and in the root test/tooling tree.
 *    The root copy was a caret range while the function's was exact, so a fresh root install
 *    could test the geometry code against a pdf.js the deploy never runs.
 *
 * Reads source text and package manifests only — no install, no network. The lockfiles are
 * checked too: a manifest bumped without its lockfile installs the old version in CI (`npm ci`
 * refuses the mismatch outright), which is a red build rather than a silent one, but the message
 * here says which file was forgotten.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { servedFiles } from '../scripts/app-pages.mjs';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const read = (/** @type {string} */ f) => readFileSync(new URL(f, REPO_ROOT_URL), 'utf8');
const json = (/** @type {string} */ f) => JSON.parse(read(f));

const ROOT_PKG = json('./package.json');
const FN_PKG   = json('./functions/package.json');
const ROOT_LOCK = json('./package-lock.json');
const FN_LOCK   = json('./functions/package-lock.json');

const EXACT = /^\d+\.\d+\.\d+$/;

/**
 * Every `mammoth@X.Y.Z/` CDN version written in a source file.
 * @param {string} f
 */
function cdnVersions(f) {
    return [...read(f).matchAll(/cdn\.jsdelivr\.net\/npm\/mammoth@([^/'"\s]+)\//g)].map(m => m[1]);
}

describe('mammoth — one converter version on both sides of the network', () => {
    const server = FN_PKG.dependencies?.mammoth;

    test('the Cloud Function pins mammoth exactly', () => {
        assert.match(String(server), EXACT,
            `functions/package.json mammoth is "${server}" — pin it exactly, or the two converters can drift on a fresh install`);
    });

    test('huddle.js loads the same mammoth version the Cloud Function runs', () => {
        const browser = cdnVersions('./huddle.js');
        assert.equal(browser.length, 1, `expected one mammoth CDN URL in huddle.js, found ${browser.length}`);
        assert.equal(browser[0], server,
            `huddle.js loads mammoth@${browser[0]} but functions/package.json runs ${server} — bump both, then run \`node generate-sri.mjs --apply\``);
    });

    test('generate-sri.mjs hashes the URL huddle.js actually loads', () => {
        const sri = cdnVersions('./generate-sri.mjs');
        assert.equal(sri.length, 1, `expected one mammoth CDN URL in generate-sri.mjs, found ${sri.length}`);
        assert.equal(sri[0], server,
            `generate-sri.mjs hashes mammoth@${sri[0]} but the app uses ${server} — the SRI in huddle.js is for the wrong file`);
    });

    test('the functions lockfile resolves the pinned version', () => {
        assert.equal(FN_LOCK.packages?.['node_modules/mammoth']?.version, server,
            'functions/package-lock.json is stale — run `npm install --package-lock-only` in functions/');
    });

    // THE CONTENT SECURITY POLICY NAMES THE VERSION TOO (review, 17 Nov 2026). `script-src` allows the
    // converter's own folder on jsdelivr, `…/npm/mammoth@<version>/`, not the whole CDN, which serves any
    // file of any package or repository to anyone. So a version moved in huddle.js and not in the policy
    // is REFUSED by the browser, and the Huddle's conversion failing is deliberately non-fatal: the Word
    // file would upload download-only, with nothing on screen to say why. The header is checked here,
    // and every served page's <meta> copy, which is the only policy the Pages mirror applies.
    test('the CSP allows exactly the mammoth version huddle.js loads, on Firebase and on every page', () => {
        const browser = cdnVersions('./huddle.js');
        const fb = json('./firebase.json');
        const header = (fb.hosting?.headers ?? []).flatMap((/** @type {any} */ h) => h.headers ?? [])
            .find((/** @type {any} */ kv) => kv.key === 'Content-Security-Policy')?.value ?? '';
        const scriptSrc = (/** @type {string} */ csp) => (/(?:^|;)\s*script-src\s([^;]*)/.exec(csp) ?? [])[1] ?? '';
        const allowed = (/** @type {string} */ csp) => [...scriptSrc(csp).matchAll(/cdn\.jsdelivr\.net\/npm\/mammoth@([^/\s]+)\//g)].map(m => m[1]);
        assert.ok(scriptSrc(header), 'no script-src found in firebase.json — this check is reading nothing');
        assert.deepEqual(allowed(header), browser,
            `firebase.json's script-src allows mammoth@${allowed(header).join(', ') || '(none)'} but huddle.js loads mammoth@${browser.join(', ')} — move them together`);
        for (const page of servedFiles()) {
            const meta = (/<meta\s+http-equiv=["']Content-Security-Policy["']\s+content="([^"]+)"/i.exec(read(`./${page}`)) ?? [])[1] ?? '';
            assert.deepEqual(allowed(meta), browser,
                `${page}'s <meta> CSP allows mammoth@${allowed(meta).join(', ') || '(none)'} but huddle.js loads mammoth@${browser.join(', ')}`);
        }
    });
});

describe('pdfjs-dist — the geometry reader is tested on the version it runs on', () => {
    const server = FN_PKG.dependencies?.['pdfjs-dist'];
    const root   = ROOT_PKG.devDependencies?.['pdfjs-dist'];

    test('both manifests pin pdfjs-dist exactly, to the same version', () => {
        assert.match(String(server), EXACT, `functions/package.json pdfjs-dist is "${server}" — pin it exactly`);
        assert.match(String(root), EXACT, `package.json pdfjs-dist is "${root}" — pin it exactly (a caret lets the root drift ahead)`);
        assert.equal(root, server, `package.json pins pdfjs-dist ${root}, functions/package.json ${server}`);
    });

    test('both lockfiles resolve that version', () => {
        assert.equal(ROOT_LOCK.packages?.['node_modules/pdfjs-dist']?.version, root, 'package-lock.json is stale for pdfjs-dist');
        assert.equal(FN_LOCK.packages?.['node_modules/pdfjs-dist']?.version, server, 'functions/package-lock.json is stale for pdfjs-dist');
    });
});

describe('pdfjs-dist — the copy the PDF viewer loads is the version it declares, and its worker agrees', () => {
    // The in-app PDF viewer (pdf-viewer.js, v25.67) loads PDF.js from pdfjs/<version>/ — the legacy build, VENDORED, so no
    // package manager sees it. From v25.91 it stayed on 5.7.284, the newest legacy build that reached iOS 16.4, while the
    // server read rosters on PDF.js 6; on 2 Dec 2026 the owner moved it to 6.5.438, the server's version, knowing that 6's
    // legacy build targets Safari 18. An iPhone on iOS 16.4–17 is told so before the library loads (`libraryCanRun`,
    // pdf-viewer-core.js) and pointed to the file another way; the rest of the app still supports 16.4 (DECISIONS.md →
    // "The New link pack's PDFs open in the app"). VIEWER is that decision, written once. It is not tied to the server's
    // pin: the two may part again, by decision.
    // Change it only by RE-VENDORING INTO A NEW FOLDER: `npm pack pdfjs-dist@<ver>` (check its integrity against
    // `npm view pdfjs-dist@<ver> dist.integrity`), copy legacy/build/pdf.min.mjs and pdf.worker.min.mjs, with the package's
    // LICENSE, into pdfjs/<ver>/, and wasm/jbig2_nowasm_fallback.js and wasm/openjpeg_nowasm_fallback.js, with their four
    // LICENSE_* files, into pdfjs/<ver>/wasm/ — never over the old files — then point PDFJS_DIR in pdf-viewer.js at it, set
    // VIEWER, delete the old folder, and RE-CHECK `libraryCanRun`'s list against the new build: grep its unminified
    // legacy/build/pdf.mjs and pdf.worker.mjs for calls newer than the oldest iOS the app supports that the build carries no
    // core-js stand-in for (6.5.438: `Promise.withResolvers`, `ArrayBuffer.prototype.transferToFixedLength`). Then run the
    // viewer's e2e (e2e/newlink.spec.js) in both engines. Why a new
    // folder: the service worker keeps these files by ADDRESS, from any version's cache, and fetches a miss through the
    // HTTP cache, so new bytes under an old name can reach a phone as a new library beside an old worker (pdf-viewer.js's
    // header). Its two files must agree with EACH OTHER — PDF.js refuses a worker of another version outright, so a library
    // updated alone opens no file at all.
    const VIEWER = '6.5.438';
    const DIR = `./pdfjs/${VIEWER}/`;
    const found = (/** @type {string} */ f, /** @type {RegExp} */ re) => [...new Set([...read(f).matchAll(re)].map(m => m[1]))];

    test('the viewer loads its library and worker from the folder named for the version', () => {
        const dirs = found('./pdf-viewer.js', /const PDFJS_DIR = '([^']*)';/g);
        assert.deepEqual(dirs, [DIR], `pdf-viewer.js loads PDF.js from ${dirs.join(', ') || '(no PDFJS_DIR found)'}, not ${DIR}`);
        assert.match(read('./pdf-viewer.js'), /new URL\(`\$\{PDFJS_DIR\}pdf\.min\.mjs`, import\.meta\.url\)/, 'the library is not loaded from PDFJS_DIR');
        assert.match(read('./pdf-viewer.js'), /new URL\(`\$\{PDFJS_DIR\}pdf\.worker\.min\.mjs`, import\.meta\.url\)/, 'the worker is not loaded from PDFJS_DIR');
    });

    test('pdfjs/ holds that one folder and nothing loose — a re-vendor never writes over a name a phone has kept', () => {
        const entries = readdirSync(new URL('./pdfjs/', REPO_ROOT_URL)).sort();
        assert.deepEqual(entries, [VIEWER],
            `pdfjs/ holds ${entries.join(', ')}. Each PDF.js build lives in pdfjs/<version>/ alone: copy a new one into a NEW `
            + 'folder, point pdf-viewer.js at it, and delete the old one (the comment above has the steps)');
    });

    test(`pdfjs/${VIEWER}/pdf.min.mjs is the version the folder and the viewer name`, () => {
        const lib = found(`${DIR}pdf.min.mjs`, /apiVersion:"(\d+\.\d+\.\d+)"/g);
        assert.deepEqual(lib, [VIEWER], `${DIR}pdf.min.mjs is PDF.js ${lib.join(', ') || '(no version found)'}, the folder and the viewer say ${VIEWER}`);
    });

    test(`pdfjs/${VIEWER}/pdf.worker.min.mjs is the same version — or the library refuses it`, () => {
        const worker = found(`${DIR}pdf.worker.min.mjs`, /apiVersion:\w+\}=\w+,\w+="(\d+\.\d+\.\d+)"/g);
        assert.deepEqual(worker, [VIEWER],
            `${DIR}pdf.worker.min.mjs is PDF.js ${worker.join(', ') || '(no version found — a new build may write it differently; read the file and adjust the pattern)'}, the viewer declares ${VIEWER}`);
    });

    test('the build carries its licence', () => {
        assert.match(read(`${DIR}LICENSE`), /Apache License/, `${DIR}LICENSE is missing or is not PDF.js's Apache licence`);
    });

    test('the viewer asks for no WebAssembly, and names the folder holding the JavaScript decoders that replace it', () => {
        // The CSP has no 'wasm-unsafe-eval' (on purpose), so PDF.js's WebAssembly decoders would be refused. With
        // `useWasm: false` it imports the JavaScript JPEG 2000 and JBIG2 decoders from `wasmUrl` instead; without that
        // folder a scanned sheet opens with its images missing (pdf-viewer.js's header, 3).
        const src = read('./pdf-viewer.js');
        assert.match(src, /getDocument\(\{[^}]*\buseWasm: false\b/, 'pdf-viewer.js no longer passes useWasm: false to getDocument');
        assert.match(src, /getDocument\(\{[^}]*\bwasmUrl: DECODERS_URL\b/, 'pdf-viewer.js no longer passes the decoders\' folder as wasmUrl');
        assert.match(src, /const DECODERS_URL = new URL\(`\$\{PDFJS_DIR\}wasm\/`, import\.meta\.url\)\.href;/,
            'DECODERS_URL is not the wasm/ folder of PDFJS_DIR, with the trailing slash PDF.js requires');
        assert.doesNotMatch(src, /getDocument\(\{[^}]*isEvalSupported/,'isEvalSupported is ignored since PDF.js 5.7; passing it implies a protection that is not there');
        // From PDF.js 6 each decoder is one generated module whose default export is a function (5.x named it JBig2 / OpenJPEG).
        for (const [file, name] of [['jbig2_nowasm_fallback.js', 'JBIG2'], ['openjpeg_nowasm_fallback.js', 'OpenJPEG']]) {
            assert.match(read(`${DIR}wasm/${file}`), /^\/\* THIS FILE IS GENERATED - DO NOT EDIT \*\/\nexport default function\b/,
                `${DIR}wasm/${file} is missing or not the generated ${name} decoder`);
        }
        for (const lic of ['LICENSE_JBIG2', 'LICENSE_PDFJS_JBIG2', 'LICENSE_OPENJPEG', 'LICENSE_PDFJS_OPENJPEG']) {
            assert.ok(read(`${DIR}wasm/${lic}`).length > 0, `${DIR}wasm/${lic} is missing — the decoders carry their own licences`);
        }
    });

    test('the viewer\'s header names the version it loads, what it costs, and what an older phone gets', () => {
        // The reason lives in pdf-viewer.js's header, where an editor about to "bring it into line" is already looking.
        const header = read('./pdf-viewer.js');
        assert.match(header, new RegExp(`PDF\\.js ${VIEWER.replace(/\./g, '\\.')}\\b`), `pdf-viewer.js no longer names PDF.js ${VIEWER}`);
        assert.match(header, /Safari 18/, 'pdf-viewer.js no longer says what PDF.js 6 costs (its legacy build targets Safari 18)');
        assert.match(header, /libraryCanRun/, 'pdf-viewer.js no longer says how a phone too old for the build is told');
    });
});

describe('firebase — the rules tests run the SDK the app loads', () => {
    // The app loads the Firebase web SDK from gstatic (firebase-client.js), which no package manager
    // sees; the rules tests drive the emulator with the npm `firebase` package, pinned exactly in
    // v25.34 so it would not drift to a release the app had not adopted. Dependabot's weekly bundle
    // was still free to move it (6 Nov 2026 review) and nothing compared the two, so the rules could
    // be proved against one SDK while staff ran another. dependabot.yml now leaves it alone, and this
    // fails the moment either copy moves without the other.
    const root = ROOT_PKG.devDependencies?.firebase;
    const gstatic = [...new Set([...read('./firebase-client.js').matchAll(/gstatic\.com\/firebasejs\/(\d+\.\d+\.\d+)\//g)].map(m => m[1]))];

    test('firebase-client.js loads ONE SDK version, and package.json pins the same one exactly', () => {
        assert.equal(gstatic.length, 1, `firebase-client.js loads ${gstatic.length} SDK versions (${gstatic.join(', ')})`);
        assert.match(String(root), EXACT, `package.json firebase is "${root}" — pin it exactly, or a fresh install tests the rules on a newer SDK`);
        assert.equal(root, gstatic[0],
            `package.json pins firebase ${root} but firebase-client.js loads ${gstatic[0]} — move both together (and FIREBASE_SDK_VERSION in service-worker.js)`);
    });

    test('the lockfile resolves that version', () => {
        assert.equal(ROOT_LOCK.packages?.['node_modules/firebase']?.version, root, 'package-lock.json is stale for firebase');
    });

    test('dependabot leaves it alone, as it does the other hand-moved pins', () => {
        assert.match(read('./.github/dependabot.yml'), /^\s*- dependency-name: "firebase"\s*$/m,
            '.github/dependabot.yml must ignore firebase: a bot bump would move the test SDK off the app\'s');
    });

    test('the type-checker reads the same package for the URLs, and names no version of its own', () => {
        // scripts/firebase-sdk.d.ts maps each gstatic URL to the npm package's module, so the app is
        // type-checked against the package pinned above. A version written there would be a second copy
        // to move by hand; the wildcard means an SDK bump has nothing there to miss.
        const dts = read('./scripts/firebase-sdk.d.ts');
        const declared = [...dts.matchAll(/^declare module '([^']+)'/gm)].map(m => m[1]);
        assert.ok(declared.length >= 3, `scripts/firebase-sdk.d.ts declares ${declared.length} SDK URLs — the reading is wrong`);
        for (const url of declared)
            assert.match(url, /^https:\/\/www\.gstatic\.com\/firebasejs\/\*\/firebase-[a-z]+\.js$/,
                `scripts/firebase-sdk.d.ts declares ${url} — keep the version a wildcard`);
    });
});

describe('DOMPurify — the vendored sanitiser is the release it says it is', () => {
    // The sanitiser between a converted Word Huddle and `innerHTML` (calendar-huddle-viewer.js), and
    // the one third-party runtime library nothing pinned: its version is written by hand in four
    // places and its bytes were checked by nothing, so an upgrade that missed one, a format-on-save
    // pass over the bundle or a stray edit left every suite green (whole-app check, 10 November 2026).
    // Upgrading is the recipe in generate-sri.mjs's header; it ends by recording both values here.
    const PURIFY = {
        version: '3.4.18',
        sha256: '3257c96178288c9cc4afc6692a6a36535c4c5da7c869cef6f4f3d9c3cd020f7d',
    };
    const src = read('./purify.es.mjs');
    const v = PURIFY.version.replace(/\./g, '\\.');

    test('the banner, the version property, the viewer and the file index all name one version', () => {
        const [first, banner] = src.split('\n');
        assert.match(first, /^\/\/ @ts-nocheck/, 'the local first line is gone — put it back (generate-sri.mjs says why)');
        assert.match(banner, new RegExp(`@license DOMPurify ${v} `), 'the bundle\'s banner names another version');
        assert.match(src, new RegExp(`DOMPurify\\.version = "${v}";`), 'DOMPurify.version names another version');
        assert.match(read('./calendar-huddle-viewer.js'), new RegExp(`purify\\.es\\.mjs \\(v${v}\\)`),
            'calendar-huddle-viewer.js names another DOMPurify version');
        assert.ok(read('./docs/FILE_INDEX.md').includes(`DOMPurify v${PURIFY.version}`),
            'docs/FILE_INDEX.md names another DOMPurify version');
    });

    test('and its bytes are exactly the recorded release', () => {
        const sha = createHash('sha256').update(readFileSync(new URL('./purify.es.mjs', REPO_ROOT_URL))).digest('hex');
        assert.equal(sha, PURIFY.sha256,
            'purify.es.mjs is not the file recorded here. If this is an UPGRADE, follow generate-sri.mjs\'s '
            + 'recipe and record the new version and sha256 above; if it is not, the sanitiser was edited.');
    });
});
