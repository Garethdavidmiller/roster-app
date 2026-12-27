// @lane hygiene
/**
 * status-glyph-parity.test.mjs — a decorative glyph stays out of the announcement (v21.85).
 *
 * `status-text.js` exists so that `✓ Settings saved` is READ as "Settings saved". The old way, `el.textContent = '✓ Saved'`,
 * is shorter and looks identical, and neither axe, a picture nor a `textContent` assertion can tell the two apart. So the
 * three shapes that break it are looked for: a glyph baked into a live region's markup; one anywhere in the right-hand side
 * of a `.textContent =` (a ternary is how "offline, or something else" is written); and one leading an `innerHTML`
 * template, past one opening tag (`<span aria-hidden` is the fix, so it passes).
 *
 * BUTTONS ARE EXEMPT, BY NAME (`btn`/`button`/`chip`): `✓ Resolve` is a stable accessible name, announced once on focus. A
 * live region called `feedbackBtn` would slip through; accepted, since no static test can resolve a variable to an element.
 *
 * WHAT IT CANNOT SEE, both in the app today: a glyph that lives in the DATA a clean template prints
 * (operations-account-setup.js), and a pure builder that returns markup somebody else assigns (`checkHtml`,
 * paycalc-check-html.js, into the live `#payCheckBody`), kept right by hand.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { STATUS_GLYPHS } from '../status-text.js';

// Tests live in test/ but address files from the repository root (moved 24 Nov 2026).
const REPO_ROOT_URL = new URL('../', import.meta.url);

const ROOT = new URL('./', REPO_ROOT_URL);
const read = (f) => readFileSync(new URL(f, ROOT), 'utf8');
const GLYPH_CLASS = STATUS_GLYPHS.map((g) => g.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

/** Comments are stripped first: a long comment quoting a status line must not fail the guard. */
const stripComments = (src) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const HTML = readdirSync(new URL('./', ROOT))
    .filter((f) => f.endsWith('.html'));
const JS = readdirSync(new URL('./', ROOT))
    .filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && f !== 'purify.es.mjs');

// Each block below makes one test PER FILE, so a list that came back empty — this file moved once already, 24 Nov 2026 —
// would run nothing and pass (test audit, 22 Dec 2026).
test('there are pages and modules to read — or every check below checks nothing', () => {
    assert.ok(HTML.includes('operations.html') && HTML.includes('index.html'), `the pages were not found: ${HTML.join(', ')}`);
    assert.ok(JS.includes('status-text.js') && JS.length > 50, `only ${JS.length} modules were found`);
});

describe('served markup never bakes a glyph into a live region', () => {
    // The two that were found this way (`#pensionWarn`, `#satWarn`) had been in paycalc.html since
    // before the a11y gate existed, and every automated pass over the app read straight past them:
    // they are correct HTML, they are correctly marked as alerts, and the glyph is real text.
    const LIVE_OPEN = new RegExp(
        `<[^>]*(?:aria-live=|role="(?:status|alert|alertdialog)")[^>]*>\\s*(?:${GLYPH_CLASS})\\s`,
        'g');

    test('the pattern has teeth: a baked glyph is seen, a wrapped one is not', () => {
        const seen = (/** @type {string} */ s) => [...s.matchAll(LIVE_OPEN)].length;
        assert.deepEqual([seen('<p role="status">✓ Saved</p>'), seen('<p aria-live="polite">\n  ⚠️ Check</p>'), seen('<p role="status"><span aria-hidden="true">✓</span> Saved</p>')], [1, 1, 0]);
    });

    for (const file of HTML) {
        test(file, () => {
            const hits = [...read(file).matchAll(LIVE_OPEN)].map((m) => m[0].slice(0, 110));
            assert.deepEqual(hits, [],
                `wrap the glyph: <span aria-hidden="true">✓</span> — it is decoration, and the text beside it already says what happened`);
        });
    }
});

describe('a status line goes through setStatus, not straight to textContent', () => {
    // The whole right-hand side, up to the statement's `;` — NOT just the token after the `=`.
    // Anchoring on the `=` is what let every ternary through (see the header). `innerText` writes the
    // same text node and was not read (test audit, 7 Nov 2026): `el.innerText = '✓ ' + msg` passed.
    const ASSIGN = new RegExp(
        `([A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*)\\.(?:textContent|innerText)\\s*=\\s*([^;]{0,600});`, 'gs');
    const LEADING = new RegExp(`(['"\`])\\s?(?:${GLYPH_CLASS})\\s`);
    const BUTTONISH = /btn|button|chip/i;
    const offendersIn = (/** @type {string} */ src) => [...stripComments(src).matchAll(ASSIGN)]
        .filter((m) => LEADING.test(m[2])).map((m) => m[1]).filter((target) => !BUTTONISH.test(target));

    test('the pattern has teeth: plain, through a ternary, by innerText — never a button, nor a glyph further in', () => {
        assert.deepEqual(offendersIn("a.textContent = '✓ Saved'; b.textContent = ok ? 'Saved' : '⚠️ Not saved'; c.innerText = '✗ ' + why;"
            + " saveBtn.textContent = '✓ Resolve'; d.textContent = 'Week 3 ✓ done';\n// e.textContent = '✓ no';"), ['a', 'b', 'c']);
    });

    for (const file of JS) {
        test(file, () => {
            assert.deepEqual(offendersIn(read(file)), [],
                `use setStatus(el, '…') from status-text.js so the leading glyph is not announced`);
        });
    }
});

describe('an innerHTML template wraps its leading glyph', () => {
    // `setStatus` cannot help here — these templates carry markup of their own — so the span is
    // written by hand, and this is what checks it was.
    // Past ONE opening tag, because a glyph is rarely the very first character of a template —
    // `'<p class="…">✓ …'` was the shape that got through. `<span aria-hidden` is skipped: that
    // opener IS the fix, so a template beginning with it must pass.
    const TEMPLATE = new RegExp(
        `\\.innerHTML\\s*\\+?=\\s*(['"\`])((?:\\\\.|(?!\\1)[\\s\\S]){0,200})`, 'g');
    const LEADS_WITH_GLYPH = new RegExp(`^(?:\\s*<(?!span\\s+aria-hidden)[^>]*>\\s*)?\\s?(?:${GLYPH_CLASS})\\s`);

    const hitsIn = (/** @type {string} */ src) => [...stripComments(src).matchAll(TEMPLATE)]
        .filter((m) => LEADS_WITH_GLYPH.test(m[2])).map((m) => m[0].slice(0, 110));

    test('the pattern has teeth: at the front, and one tag in — never a wrapped one', () => {
        assert.equal(hitsIn("a.innerHTML = '✓ Done'; b.innerHTML += `<p class=\"x\">⚠ Check</p>`;").length, 2);
        assert.deepEqual(hitsIn("a.innerHTML = '<span aria-hidden=\"true\">✓</span> Done';"), []);
    });

    for (const file of JS) {
        test(file, () => {
            assert.deepEqual(hitsIn(read(file)), [],
                'lead with <span aria-hidden="true">…</span> instead of the bare glyph');
        });
    }
});

// A module calling setStatus without importing it is not checked here: ESLint's no-undef refuses it in
// `npm run check`, and the module's own suite throws at the call (admin-bulk-bar.test.mjs did, mutated).
