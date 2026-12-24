// @ts-check
// @lane hygiene
/**
 * upload-cap-parity.test.mjs — the Huddle's HTML cap, which two conversion paths in two languages must keep alike.
 *
 * Until 18 Dec 2026 this file also compared the 20 MB document upload cap across doc-upload.js, functions/index.js
 * and storage.rules, and the sentences naming it. That cap is now declared ONCE (`MAX_UPLOAD_MB`,
 * doc-upload.js): `npm run generate:copies` writes the other copies (generate-copies.mjs → upload-cap, held by
 * generated-copies.test.mjs), and every "maximum N MB" sentence is built from the constant in its own file, so no
 * copy can disagree. The roster card's lower cap is checked against it by the same generator.
 * storage.rules has had one document block since 18 Dec 2026; `storage.rules.test.mjs` proves its cap by behaviour.
 *
 * Reads source text only: no install, no emulator. Part of test:hygiene.
 */
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const __dirname = fileURLToPath(REPO_ROOT_URL);
const read = (/** @type {string} */ rel) => readFileSync(join(__dirname, rel), 'utf8');

const FUNCTION = read('functions/index.js');

/**
 * Evaluate a byte expression written as a product of integers ("20 * 1024 * 1024", "20971520").
 * Deliberately not `eval` and deliberately not a hardcoded 20971520 on this side — a parity test
 * that restates the number it is checking has nothing to compare.
 * @param {string} expr
 * @returns {number}
 */
function bytes(expr) {
    const parts = expr.replace(/_/g, '').split('*').map(s => s.trim());
    assert.ok(parts.every(p => /^\d+$/.test(p)), `unparseable byte expression: ${expr}`);
    return parts.reduce((n, p) => n * Number(p), 1);
}

/** The number `const name = …` declares in `src`. @param {string} src @param {string} name @param {string} where */
function declared(src, name, where) {
    const m = new RegExp(`const\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*([\\d_\\s*]+);`).exec(src);
    assert.ok(m, `${where} does not declare ${name} as a number — this guard is blind`);
    return bytes(m[1]);
}
/** What `src` calls the setting handed between the function modules as `key`: `{ key }`, or `{ key: local }`.
 *  @param {string} src @param {string} key */
const handedAs = (src, key) => new RegExp(`\\b${key}: ([\\w$]+)`).exec(src)?.[1] ?? key;

describe('the Huddle HTML cap — one number on both conversion paths', () => {
    // A Word Huddle is converted in TWO places: ingestHuddle (Power Automate) and the browser on a
    // manual upload. Both then keep the inline HTML only up to a size, and until the v24.28 review
    // the two disagreed at the boundary — the server kept `length <= 200000` and the browser
    // `length < 200_000` — so a document of exactly the cap rendered inline through one door and
    // download-only through the other. Both must also sit inside the firestore.rules ceiling, or
    // the browser write that follows is refused outright.
    // Each cap is found by what it DOES — the comparison that keeps or discards — and then read where it is declared,
    // so a constant may be called anything.
    const HUDDLE = read('huddle.js');
    const INGEST = read('functions/huddle-ingest.js');
    const COMPARED = 'the comparison this guard reads is not there';

    /** The browser keeps HTML up to this many characters. */
    const browserChars = () => {
        const name = /\.length\s*<=\s*([\w$]+)/.exec(HUDDLE)?.[1];
        assert.ok(name, `huddle.js must keep \`length <= the cap\` — the server's boundary, not \`<\`: ${COMPARED}`);
        return declared(HUDDLE, name, 'huddle.js');
    };
    /** …and the Cloud Function: index.js declares it and hands it down as `MAX_HUDDLE_HTML_CHARS`. */
    const functionChars = () => declared(FUNCTION, handedAs(FUNCTION, 'MAX_HUDDLE_HTML_CHARS'), 'functions/index.js');

    test('the browser and the Cloud Function keep the same size of HTML', () => {
        assert.equal(browserChars(), functionChars());
    });

    test('and both KEEP a document of exactly the cap (the server discards only `> MAX`)', () => {
        const cap = handedAs(INGEST, 'MAX_HUDDLE_HTML_CHARS');
        assert.match(INGEST, new RegExp(`\\.length\\s*>\\s*${cap.replace(/\$/g, '\\$')}(?![\\w$])`), `functions/huddle-ingest.js no longer discards on \`> the cap\`: ${COMPARED}`);
        assert.ok(browserChars() > 0);   // reads `<=`, or fails saying so
    });

    // …AND THE SAME LARGEST WORD FILE IS CONVERTED. The server stops converting above MAX_DOCX_CONVERT_BYTES; the
    // browser converted anything up to the 20 MB upload cap, at a cost of hundreds of megabytes on a phone, for HTML
    // that the cap above then threw away.
    test('the browser and the Cloud Function convert the same largest Word file', () => {
        const inBrowser = /\.size\s*>\s*([\w$]+)\)\s*return\s*\{\s*extraArgs:\s*\[null\]/.exec(HUDDLE)?.[1];
        assert.ok(inBrowser, `huddle.js must skip the conversion above the cap, uploading the file as a file: ${COMPARED}`);
        // The server compares the file's length with a cap of its own, declared beside the conversion.
        const onServer = [...INGEST.matchAll(/\.length\s*>\s*([\w$]+)/g)].map(m => m[1])
            .filter(name => new RegExp(`const\\s+${name.replace(/\$/g, '\\$')}\\s*=\\s*\\d`).test(INGEST));
        assert.equal(onServer.length, 1, `functions/huddle-ingest.js compares a length with ${onServer.length} caps of its own: ${COMPARED}`);
        assert.equal(declared(HUDDLE, inBrowser, 'huddle.js'), declared(INGEST, onServer[0], 'functions/huddle-ingest.js'));
    });

    test('and both fit under the firestore.rules htmlContent ceiling', () => {
        const rules = read('firestore.rules').match(/htmlContent\.size\(\)\s*<=\s*(\d+)/);
        assert.ok(rules, 'firestore.rules no longer caps htmlContent — this guard is blind');
        assert.ok(browserChars() <= Number(rules[1]), `huddle.js keeps HTML up to ${browserChars()} chars, above the rules' ${rules[1]}`);
    });
});

// THE REQUEST BODY HOLDS A FILE AT THE CAP. Base64 is four bytes for three; a body cap typed on its own (28 MB) held exactly
// 21 MB of file, so raising MAX_UPLOAD_MB past that would have refused the automatic Huddle and nothing would have said why.
test('the request-body cap is worked out from the file cap', () => {
    const from = /const MAX_RAW_BODY_BYTES\s*=\s*Math\.ceil\(MAX_FILE_BYTES \/ 3\) \* 4 \+ ([\d *]+);/.exec(FUNCTION);
    assert.ok(from, 'functions/index.js types MAX_RAW_BODY_BYTES instead of deriving it from MAX_FILE_BYTES');
    assert.ok(bytes(from[1]) >= 1024 * 1024, 'room for the JSON round the file');
});
