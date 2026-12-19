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
    const parts = expr.split('*').map(s => s.trim());
    assert.ok(parts.every(p => /^\d+$/.test(p)), `unparseable byte expression: ${expr}`);
    return parts.reduce((n, p) => n * Number(p), 1);
}

describe('the Huddle HTML cap — one number on both conversion paths', () => {
    // A Word Huddle is converted in TWO places: ingestHuddle (Power Automate) and the browser on a
    // manual upload. Both then keep the inline HTML only up to a size, and until the v24.28 review
    // the two disagreed at the boundary — the server kept `length <= 200000` and the browser
    // `length < 200_000` — so a document of exactly the cap rendered inline through one door and
    // download-only through the other. Both must also sit inside the firestore.rules ceiling, or
    // the browser write that follows is refused outright.
    const chars = (/** @type {string} */ src, /** @type {string} */ where) => {
        const m = src.match(/const\s+MAX_HUDDLE_HTML_CHARS\s*=\s*([\d_]+)\s*;/);
        assert.ok(m, `${where} no longer declares MAX_HUDDLE_HTML_CHARS — this guard is blind`);
        return Number(m[1].replace(/_/g, ''));
    };
    const HUDDLE = read('huddle.js');

    test('the browser and the Cloud Function keep the same size of HTML', () => {
        assert.equal(chars(HUDDLE, 'huddle.js'), chars(FUNCTION, 'functions/index.js'));
    });

    test('and both KEEP a document of exactly the cap (the server discards only `> MAX`)', () => {
        assert.match(read('functions/huddle-ingest.js'), /htmlContent\.length\s*>\s*MAX_HUDDLE_HTML_CHARS/,
            'functions/huddle-ingest.js no longer discards on `> MAX_HUDDLE_HTML_CHARS`');
        assert.match(HUDDLE, /\.length\s*<=\s*MAX_HUDDLE_HTML_CHARS/,
            'huddle.js must keep `length <= MAX_HUDDLE_HTML_CHARS` — the server\'s boundary, not `<`');
    });

    // …AND THE SAME LARGEST WORD FILE IS CONVERTED. The server stops converting above MAX_DOCX_CONVERT_BYTES; the
    // browser converted anything up to the 20 MB upload cap, at a cost of hundreds of megabytes on a phone, for HTML
    // that the cap above then threw away.
    test('the browser and the Cloud Function convert the same largest Word file', () => {
        const cap = (/** @type {string} */ src, /** @type {string} */ where) => {
            const m = src.match(/const\s+MAX_DOCX_CONVERT_BYTES\s*=\s*([\d\s*]+);/);
            assert.ok(m, `${where} no longer declares MAX_DOCX_CONVERT_BYTES — this guard is blind`);
            return bytes(m[1]);
        };
        assert.equal(cap(HUDDLE, 'huddle.js'), cap(read('functions/huddle-ingest.js'), 'functions/huddle-ingest.js'));
        assert.match(HUDDLE, /file\.size\s*>\s*MAX_DOCX_CONVERT_BYTES\)\s*return\s*\{\s*extraArgs:\s*\[null\]/,
            'huddle.js must skip the conversion above MAX_DOCX_CONVERT_BYTES, uploading the file as a file');
    });

    test('and both fit under the firestore.rules htmlContent ceiling', () => {
        const rules = read('firestore.rules').match(/htmlContent\.size\(\)\s*<=\s*(\d+)/);
        assert.ok(rules, 'firestore.rules no longer caps htmlContent — this guard is blind');
        assert.ok(chars(HUDDLE, 'huddle.js') <= Number(rules[1]),
            `huddle.js keeps HTML up to ${chars(HUDDLE, 'huddle.js')} chars, above the rules' ${rules[1]}`);
    });
});
